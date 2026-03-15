'use strict';

/**
 * Cuneicode Concurrency Runtime — v1.2
 *
 * Provides cooperative concurrency via coroutines, channels, and an event loop.
 *
 * Architecture:
 *   - Coroutines are generator-like objects wrapping async chisels
 *   - Channels are Go-style buffered/unbuffered message queues
 *   - The event loop runs coroutines round-robin, yielding at await/send/receive
 *   - spawn() creates a new coroutine and schedules it
 *   - select {} multiplexes over multiple channel operations
 *
 * Design rationale:
 *   Cooperative (not preemptive) keeps the single-threaded JS host simple.
 *   No real OS threads — everything is green coroutines on one event loop.
 *   This matches Go's goroutine model conceptually while staying in-process.
 */

// ─────────────────────────────────────────────────────────────────────────────
// § 1. CHANNEL
// ─────────────────────────────────────────────────────────────────────────────

class Channel {
  constructor(capacity = 0) {
    this.__channel = true;
    this.capacity = capacity;       // 0 = unbuffered (rendezvous)
    this.buffer = [];
    this.waitingSenders = [];       // [{value, resolve}]
    this.waitingReceivers = [];     // [resolve]
    this.closed = false;
  }

  send(value) {
    if (this.closed) throw new Error('Cannot send on closed channel');

    // If there's a waiting receiver, deliver directly (rendezvous)
    if (this.waitingReceivers.length > 0) {
      const resolve = this.waitingReceivers.shift();
      resolve({ value, done: false });
      return { blocked: false };
    }

    // If buffered and buffer has space, enqueue
    if (this.capacity > 0 && this.buffer.length < this.capacity) {
      this.buffer.push(value);
      return { blocked: false };
    }

    // Otherwise, block the sender
    return {
      blocked: true,
      promise: new Promise(resolve => {
        this.waitingSenders.push({ value, resolve });
      })
    };
  }

  receive() {
    // If buffer has data, consume it (and unblock a sender if waiting)
    if (this.buffer.length > 0) {
      const value = this.buffer.shift();
      // If a sender was blocked, move their value into the buffer
      if (this.waitingSenders.length > 0) {
        const sender = this.waitingSenders.shift();
        this.buffer.push(sender.value);
        sender.resolve();
      }
      return { blocked: false, value, done: false };
    }

    // If there's a waiting sender (unbuffered rendezvous), take directly
    if (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift();
      sender.resolve();
      return { blocked: false, value: sender.value, done: false };
    }

    // If channel is closed and empty, signal done
    if (this.closed) {
      return { blocked: false, value: null, done: true };
    }

    // Otherwise, block the receiver
    return {
      blocked: true,
      promise: new Promise(resolve => {
        this.waitingReceivers.push(resolve);
      })
    };
  }

  close() {
    this.closed = true;
    // Wake all waiting receivers with done signal
    while (this.waitingReceivers.length > 0) {
      const resolve = this.waitingReceivers.shift();
      resolve({ value: null, done: true });
    }
    // Wake all waiting senders with error
    while (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift();
      sender.resolve('closed');
    }
  }

  // Non-blocking try operations for select
  trySend(value) {
    if (this.closed) return { ok: false, reason: 'closed' };
    if (this.waitingReceivers.length > 0) {
      const resolve = this.waitingReceivers.shift();
      resolve({ value, done: false });
      return { ok: true };
    }
    if (this.capacity > 0 && this.buffer.length < this.capacity) {
      this.buffer.push(value);
      return { ok: true };
    }
    return { ok: false, reason: 'full' };
  }

  tryReceive() {
    if (this.buffer.length > 0) {
      const value = this.buffer.shift();
      if (this.waitingSenders.length > 0) {
        const sender = this.waitingSenders.shift();
        this.buffer.push(sender.value);
        sender.resolve();
      }
      return { ok: true, value, done: false };
    }
    if (this.waitingSenders.length > 0) {
      const sender = this.waitingSenders.shift();
      sender.resolve();
      return { ok: true, value: sender.value, done: false };
    }
    if (this.closed) return { ok: true, value: null, done: true };
    return { ok: false };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 2. COROUTINE
// ─────────────────────────────────────────────────────────────────────────────

let _coroutineId = 0;

class Coroutine {
  constructor(fn, args, evaluator) {
    this.id = ++_coroutineId;
    this.fn = fn;
    this.args = args;
    this.evaluator = evaluator;
    this.state = 'ready';         // ready | running | suspended | done
    this.result = null;
    this.error = null;
    this.waiters = [];             // coroutines waiting on this one's result
    this._stepBudget = 1000;       // steps per timeslice before yielding
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 3. EVENT LOOP
// ─────────────────────────────────────────────────────────────────────────────

class EventLoop {
  constructor(evaluator) {
    this.evaluator = evaluator;
    this.runQueue = [];            // coroutines ready to run
    this.allCoroutines = [];       // all spawned coroutines
    this.maxIterations = 100000;   // prevent infinite scheduling loops
  }

  spawn(fn, args) {
    const coro = new Coroutine(fn, args, this.evaluator);
    this.allCoroutines.push(coro);
    this.runQueue.push(coro);
    return coro;
  }

  // Run a single coroutine for one timeslice.
  // Returns when the coroutine yields, awaits, or completes.
  _runOne(coro) {
    if (coro.state === 'done') return;
    coro.state = 'running';

    try {
      // Execute the async chisel body in the evaluator.
      // The evaluator will throw a SuspendSignal when it hits an await,
      // channel op, or yield.
      const result = this.evaluator.callFn(coro.fn, coro.args);
      coro.state = 'done';
      coro.result = result;

      // Wake any coroutines awaiting this one's result
      for (const waiter of coro.waiters) {
        waiter.awaitResult = result;
        waiter.state = 'ready';
        this.runQueue.push(waiter);
      }
    } catch (e) {
      if (e && e.__suspend) {
        // Coroutine yielded voluntarily — it will be re-queued
        // when its await condition is met (channel ready, timer, etc.)
        coro.state = 'suspended';
        if (e.reschedule) {
          // Immediate reschedule (e.g., yield with no condition)
          this.runQueue.push(coro);
        }
        // Channel operations handle their own requeueing
      } else {
        coro.state = 'done';
        coro.error = e;
        // Wake waiters with error
        for (const waiter of coro.waiters) {
          waiter.awaitError = e;
          waiter.state = 'ready';
          this.runQueue.push(waiter);
        }
      }
    }
  }

  // Run the event loop until all coroutines are done or deadlocked.
  run() {
    let iterations = 0;
    while (this.runQueue.length > 0 && iterations < this.maxIterations) {
      iterations++;
      const coro = this.runQueue.shift();
      if (coro.state === 'done') continue;
      this._runOne(coro);
    }

    // Check for deadlock: suspended coroutines with nothing to wake them
    const suspended = this.allCoroutines.filter(c => c.state === 'suspended');
    if (suspended.length > 0 && this.runQueue.length === 0) {
      return { deadlock: true, suspended: suspended.length };
    }

    // Collect results from all top-level coroutines
    const results = this.allCoroutines.map(c => ({
      id: c.id,
      state: c.state,
      result: c.result,
      error: c.error
    }));
    return { deadlock: false, results };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 4. SUSPEND SIGNAL (thrown to yield from coroutine)
// ─────────────────────────────────────────────────────────────────────────────

class SuspendSignal {
  constructor(reason, reschedule = false) {
    this.__suspend = true;
    this.reason = reason;
    this.reschedule = reschedule;
    this.message = `Channel operation would block: ${reason}`;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 5. SELECT IMPLEMENTATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * select evaluates multiple channel operations and executes the first
 * one that's ready. If none are ready, blocks until one becomes available.
 *
 * @param {Array} arms - [{channel, op:'send'|'receive', value?, body}]
 * @param {Evaluator} evaluator
 * @param {Env} env
 * @returns {*} result of the selected arm's body
 */
function selectOp(arms, evaluator, env) {
  // Try each arm in order (non-blocking)
  for (const arm of arms) {
    if (arm.op === 'receive') {
      const result = arm.channel.tryReceive();
      if (result.ok) {
        if (arm.bindName) env.define(arm.bindName, result.value);
        return evaluator.execBlock(arm.body.body || arm.body, env);
      }
    } else if (arm.op === 'send') {
      const result = arm.channel.trySend(arm.value);
      if (result.ok) {
        return evaluator.execBlock(arm.body.body || arm.body, env);
      }
    }
  }
  // None ready — yield to event loop for retry
  throw new SuspendSignal('select', true);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 6. WAITGROUP — coordinate completion of multiple coroutines
// ─────────────────────────────────────────────────────────────────────────────

class WaitGroup {
  constructor() {
    this.__waitgroup = true;
    this.counter = 0;
    this.waiters = [];
  }

  add(n = 1) { this.counter += n; }

  done() {
    this.counter = Math.max(0, this.counter - 1);
    if (this.counter === 0) {
      for (const w of this.waiters) w();
      this.waiters = [];
    }
  }

  wait() {
    if (this.counter === 0) return { blocked: false };
    return {
      blocked: true,
      promise: new Promise(resolve => { this.waiters.push(resolve); })
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 7. TIMER — cooperative sleep with deadline tracking
// ─────────────────────────────────────────────────────────────────────────────

class Timer {
  constructor(ms) {
    this.__timer = true;
    this.deadline = Date.now() + ms;
    this.ms = ms;
  }

  isReady() { return Date.now() >= this.deadline; }
  remaining() { return Math.max(0, this.deadline - Date.now()); }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 8. CHANNEL ITERATOR — iterate over channel values until closed
// ─────────────────────────────────────────────────────────────────────────────

class ChannelIterator {
  constructor(channel) {
    this.__channelIter = true;
    this.channel = channel;
    this.done = false;
  }

  next() {
    if (this.done) return { value: null, done: true };
    const result = this.channel.receive();
    if (result.blocked) return { value: null, done: false, blocked: true };
    if (result.done) { this.done = true; return { value: null, done: true }; }
    return { value: result.value, done: false };
  }

  [Symbol.iterator]() { return this; }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 9. CHANNEL PIPELINE — compose channels into processing chains
// ─────────────────────────────────────────────────────────────────────────────

function pipeline(channels, transforms) {
  // Connect channels through transform functions: ch1 → fn1 → ch2 → fn2 → ch3
  const results = [];
  for (let i = 0; i < Math.min(channels.length - 1, transforms.length); i++) {
    const src = channels[i], dst = channels[i + 1], fn = transforms[i];
    while (true) {
      let val, gotValue = false;
      if (src.tryReceive) {
        const r = src.tryReceive();
        if (r && r.ok) { val = r.value; gotValue = true; }
        else break;
      } else {
        const r = src.receive();
        if (!r || r.done || r.blocked) break;
        val = r.value; gotValue = true;
      }
      if (!gotValue) break;
      const transformed = typeof fn === 'function' ? fn(val) : val;
      if (dst.trySend) dst.trySend(transformed);
      else dst.send(transformed);
      results.push(transformed);
    }
  }
  return results;
}

// § 10. SELECT WITH TIMEOUT
function selectWithTimeout(arms, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const arm of arms) {
      if (arm.op === 'receive') {
        const r = arm.channel.tryReceive ? arm.channel.tryReceive() : null;
        if (r && r.ok) return { arm: arm.label || 'receive', value: r.value, timeout: false };
      }
      if (arm.op === 'send') {
        const ok = arm.channel.trySend ? arm.channel.trySend(arm.value) : false;
        if (ok) return { arm: arm.label || 'send', value: arm.value, timeout: false };
      }
    }
  }
  return { arm: 'timeout', value: null, timeout: true };
}

// § 11. FAN-OUT / FAN-IN
function fanOut(source, destinations) {
  const sent = [];
  while (true) {
    if (source.tryReceive) {
      const r = source.tryReceive();
      if (!r || !r.ok) break;
      for (const dst of destinations) { if (dst.trySend) dst.trySend(r.value); else dst.send(r.value); }
      sent.push(r.value);
    } else {
      const r = source.receive();
      if (!r || r.done || r.blocked) break;
      for (const dst of destinations) { if (dst.trySend) dst.trySend(r.value); else dst.send(r.value); }
      sent.push(r.value);
    }
  }
  return sent;
}

function fanIn(sources, destination) {
  const collected = [];
  for (const src of sources) {
    while (true) {
      if (src.tryReceive) {
        const r = src.tryReceive();
        if (!r || !r.ok) break;
        if (destination.trySend) destination.trySend(r.value); else destination.send(r.value);
        collected.push(r.value);
      } else {
        const r = src.receive();
        if (!r || r.done || r.blocked) break;
        if (destination.trySend) destination.trySend(r.value); else destination.send(r.value);
        collected.push(r.value);
      }
    }
  }
  return collected;
}

module.exports = { Channel, Coroutine, EventLoop, SuspendSignal, selectOp, WaitGroup, Timer, ChannelIterator, pipeline, selectWithTimeout, fanOut, fanIn };
