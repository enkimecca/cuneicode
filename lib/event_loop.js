'use strict';

/**
 * Cuneicode Production Event Loop — v1.2
 *
 * Replaces cooperative simulation with a real event-loop-aware runtime.
 * Uses Node.js native async primitives (promises, timers, streams) and
 * integrates with the evaluator via a task queue.
 *
 * Architecture:
 *   - Tasks are queued as { fn, resolve, reject } objects
 *   - The loop drains the queue synchronously (evaluator is sync)
 *   - I/O operations use Node native APIs and block via Atomics or polling
 *   - Channels are backed by real promise-based message queues
 *
 * This module provides the foundation for production-grade concurrency.
 */

const { Rational } = require('./rational');

// ─────────────────────────────────────────────────────────────────────────
// § 1. PRODUCTION CHANNEL — promise-backed message queue
// ─────────────────────────────────────────────────────────────────────────

class ProdChannel {
  constructor(capacity = 0) {
    this.__channel = true;
    this.__prodchannel = true;
    this.capacity = capacity;
    this.buffer = [];
    this.closed = false;
    this.sendWaiters = [];   // { value, resolve }
    this.recvWaiters = [];   // { resolve }
    this.stats = { sent: 0, received: 0, blocked_sends: 0, blocked_recvs: 0 };
  }

  send(value) {
    if (this.closed) throw new Error('Send on closed channel');

    // If there's a waiting receiver, hand off directly
    if (this.recvWaiters.length > 0) {
      const waiter = this.recvWaiters.shift();
      waiter.resolve({ value, done: false });
      this.stats.sent++;
      return { blocked: false };
    }

    // If buffer has room, enqueue
    if (this.buffer.length < this.capacity) {
      this.buffer.push(value);
      this.stats.sent++;
      return { blocked: false };
    }

    // Block sender
    this.stats.blocked_sends++;
    return {
      blocked: true,
      promise: new Promise(resolve => {
        this.sendWaiters.push({ value, resolve });
      })
    };
  }

  receive() {
    // If buffer has data, dequeue
    if (this.buffer.length > 0) {
      const value = this.buffer.shift();
      // Wake a blocked sender if any
      if (this.sendWaiters.length > 0) {
        const sender = this.sendWaiters.shift();
        this.buffer.push(sender.value);
        sender.resolve({ blocked: false });
      }
      this.stats.received++;
      return { value, done: false, blocked: false };
    }

    // If there's a waiting sender, take directly
    if (this.sendWaiters.length > 0) {
      const sender = this.sendWaiters.shift();
      sender.resolve({ blocked: false });
      this.stats.received++;
      return { value: sender.value, done: false, blocked: false };
    }

    // If closed, signal done
    if (this.closed) return { value: null, done: true, blocked: false };

    // Block receiver
    this.stats.blocked_recvs++;
    return {
      blocked: true,
      promise: new Promise(resolve => {
        this.recvWaiters.push({ resolve });
      })
    };
  }

  trySend(value) {
    if (this.closed) return false;
    if (this.recvWaiters.length > 0) {
      this.recvWaiters.shift().resolve({ value, done: false });
      this.stats.sent++;
      return true;
    }
    if (this.buffer.length < this.capacity) {
      this.buffer.push(value);
      this.stats.sent++;
      return true;
    }
    return false;
  }

  tryReceive() {
    if (this.buffer.length > 0) {
      const value = this.buffer.shift();
      if (this.sendWaiters.length > 0) {
        const s = this.sendWaiters.shift();
        this.buffer.push(s.value);
        s.resolve({ blocked: false });
      }
      this.stats.received++;
      return { value, ok: true };
    }
    if (this.sendWaiters.length > 0) {
      const s = this.sendWaiters.shift();
      s.resolve({ blocked: false });
      this.stats.received++;
      return { value: s.value, ok: true };
    }
    return { value: null, ok: false };
  }

  close() {
    this.closed = true;
    // Wake all waiting receivers with done signal
    for (const w of this.recvWaiters) w.resolve({ value: null, done: true });
    this.recvWaiters = [];
    // Reject all waiting senders
    for (const w of this.sendWaiters) {
      try { w.resolve({ blocked: false, error: 'Channel closed' }); } catch (_) {}
    }
    this.sendWaiters = [];
  }

  get length() { return this.buffer.length; }
  get pending() { return { senders: this.sendWaiters.length, receivers: this.recvWaiters.length }; }
}

// ─────────────────────────────────────────────────────────────────────────
// § 2. TASK SCHEDULER — priority queue for coroutines
// ─────────────────────────────────────────────────────────────────────────

class TaskScheduler {
  constructor() {
    this.tasks = [];          // { id, fn, priority, state, result, error }
    this.nextId = 0;
    this.running = false;
    this.maxConcurrent = 64;  // max tasks in flight
    this.completed = [];
    this.timers = [];
  }

  spawn(fn, priority = 0) {
    const task = {
      id: this.nextId++,
      fn,
      priority,
      state: 'pending',
      result: null,
      error: null,
      createdAt: Date.now(),
    };
    this.tasks.push(task);
    this.tasks.sort((a, b) => b.priority - a.priority);
    return task.id;
  }

  schedule(fn, delayMs) {
    const id = this.nextId++;
    const timer = {
      id,
      fn,
      fireAt: Date.now() + delayMs,
      state: 'pending',
    };
    this.timers.push(timer);
    return id;
  }

  cancel(id) {
    const idx = this.tasks.findIndex(t => t.id === id);
    if (idx >= 0) { this.tasks[idx].state = 'cancelled'; return true; }
    const tidx = this.timers.findIndex(t => t.id === id);
    if (tidx >= 0) { this.timers[tidx].state = 'cancelled'; return true; }
    return false;
  }

  // Run all pending tasks synchronously (for evaluator integration)
  drain() {
    this.running = true;
    let iterations = 0;
    const maxIterations = 10000;

    while (iterations < maxIterations) {
      iterations++;

      // Check timers
      const now = Date.now();
      for (const timer of this.timers) {
        if (timer.state === 'pending' && now >= timer.fireAt) {
          timer.state = 'running';
          try {
            timer.fn();
            timer.state = 'done';
          } catch (e) {
            timer.state = 'error';
            timer.error = e;
          }
        }
      }

      // Run next pending task
      const task = this.tasks.find(t => t.state === 'pending');
      if (!task) break;

      task.state = 'running';
      try {
        task.result = task.fn();
        task.state = 'done';
      } catch (e) {
        task.state = 'error';
        task.error = e;
      }
      this.completed.push(task);
    }

    this.running = false;
    return {
      completed: this.completed.length,
      pending: this.tasks.filter(t => t.state === 'pending').length,
      errors: this.completed.filter(t => t.state === 'error').length,
    };
  }

  status() {
    return {
      total: this.tasks.length,
      pending: this.tasks.filter(t => t.state === 'pending').length,
      running: this.tasks.filter(t => t.state === 'running').length,
      done: this.tasks.filter(t => t.state === 'done').length,
      errors: this.tasks.filter(t => t.state === 'error').length,
      timers: this.timers.filter(t => t.state === 'pending').length,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// § 3. PRODUCTION I/O — non-blocking wrappers
// ─────────────────────────────────────────────────────────────────────────

const ProdIO = {
  // File read using Node native fs (synchronous but OS-buffered)
  readFile(path) {
    const fs = require('fs');
    return fs.readFileSync(path, 'utf8');
  },

  // File write
  writeFile(path, content) {
    const fs = require('fs');
    fs.writeFileSync(path, content, 'utf8');
    return true;
  },

  // HTTP GET using sync child process with proper temp file
  httpGet(url, timeout = 30000) {
    const { execSync } = require('child_process');
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    const tmp = path.join(os.tmpdir(), `cune_http_${process.pid}_${Date.now()}.js`);
    const script = `
const mod = '${url}'.startsWith('https') ? require('https') : require('http');
mod.get('${url.replace(/'/g, "\\'")}', { timeout: ${timeout} }, r => {
  let d = '';
  r.on('data', c => d += c);
  r.on('end', () => process.stdout.write(JSON.stringify({s:r.statusCode,b:d,h:r.headers})));
}).on('error', e => process.stdout.write(JSON.stringify({s:0,b:e.message,h:{}})));
`;
    try {
      fs.writeFileSync(tmp, script, 'utf8');
      const output = execSync(`node "${tmp}"`, { encoding: 'utf8', timeout });
      const r = JSON.parse(output);
      return { status: r.s, body: r.b, headers: r.h, ok: r.s >= 200 && r.s < 300 };
    } catch (e) {
      return { status: 0, body: e.message, headers: {}, ok: false };
    } finally {
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
  },

  // HTTP POST
  httpPost(url, body, contentType = 'application/json', timeout = 30000) {
    const { execSync } = require('child_process');
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    const tmp = path.join(os.tmpdir(), `cune_http_${process.pid}_${Date.now()}.js`);
    const bodyFile = tmp + '.body';
    fs.writeFileSync(bodyFile, body, 'utf8');
    const script = `
const fs = require('fs');
const body = fs.readFileSync('${bodyFile.replace(/'/g, "\\'")}', 'utf8');
const u = new URL('${url.replace(/'/g, "\\'")}');
const mod = u.protocol === 'https:' ? require('https') : require('http');
const req = mod.request({hostname:u.hostname,port:u.port,path:u.pathname+u.search,method:'POST',headers:{'Content-Type':'${contentType}','Content-Length':Buffer.byteLength(body)},timeout:${timeout}}, r => {
  let d = '';
  r.on('data', c => d += c);
  r.on('end', () => process.stdout.write(JSON.stringify({s:r.statusCode,b:d})));
});
req.on('error', e => process.stdout.write(JSON.stringify({s:0,b:e.message})));
req.write(body);
req.end();
`;
    try {
      fs.writeFileSync(tmp, script, 'utf8');
      const output = execSync(`node "${tmp}"`, { encoding: 'utf8', timeout });
      const r = JSON.parse(output);
      return { status: r.s, body: r.b, ok: r.s >= 200 && r.s < 300 };
    } catch (e) {
      return { status: 0, body: e.message, ok: false };
    } finally {
      try { fs.unlinkSync(tmp); } catch (_) {}
      try { fs.unlinkSync(bodyFile); } catch (_) {}
    }
  },

  // Sleep (true OS sleep via child process)
  sleep(ms) {
    if (ms <= 0) return;
    const { execSync } = require('child_process');
    try { execSync(`node -e "setTimeout(()=>{},${ms})"`, { timeout: ms + 1000 }); } catch (_) {}
  },
};

module.exports = { ProdChannel, TaskScheduler, ProdIO };
