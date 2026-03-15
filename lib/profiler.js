'use strict';

/**
 * Cuneicode Profiler — v1.2
 *
 * Tracks execution time per function, call counts, and generates
 * flame-graph-compatible output for performance analysis.
 *
 * Usage:
 *   cune profile <file.cune>         Run with profiling
 *   cune profile --flamegraph <file>  Output collapsed stacks format
 */

class Profiler {
  constructor() {
    this.callStack = [];      // current call stack [{name, startTime}]
    this.functions = new Map();  // name → {calls, totalMs, selfMs, maxMs, minMs}
    this.samples = [];        // collapsed stack samples for flame graph
    this.enabled = true;
    this.sampleInterval = 1;  // sample every N calls
    this.callCount = 0;
  }

  enter(name) {
    if (!this.enabled) return;
    this.callCount++;
    const now = process.hrtime.bigint();
    this.callStack.push({ name, startTime: now, childTime: 0n });

    // Sample for flame graph
    if (this.callCount % this.sampleInterval === 0) {
      const stack = this.callStack.map(f => f.name).join(';');
      this.samples.push(stack);
    }
  }

  exit(name) {
    if (!this.enabled || this.callStack.length === 0) return;
    const frame = this.callStack.pop();
    if (frame.name !== name) return; // mismatched — skip

    const elapsed = process.hrtime.bigint() - frame.startTime;
    const elapsedMs = Number(elapsed) / 1e6;
    const selfMs = Number(elapsed - frame.childTime) / 1e6;

    // Track in parent's child time
    if (this.callStack.length > 0) {
      this.callStack[this.callStack.length - 1].childTime += elapsed;
    }

    // Accumulate stats
    if (!this.functions.has(name)) {
      this.functions.set(name, { calls: 0, totalMs: 0, selfMs: 0, maxMs: 0, minMs: Infinity });
    }
    const stats = this.functions.get(name);
    stats.calls++;
    stats.totalMs += elapsedMs;
    stats.selfMs += selfMs;
    if (elapsedMs > stats.maxMs) stats.maxMs = elapsedMs;
    if (elapsedMs < stats.minMs) stats.minMs = elapsedMs;
  }

  // Create a debug hook for the evaluator
  createHook() {
    const profiler = this;
    let lastNode = null;
    return (node, env) => {
      // Track chisel calls
      if (node.type === 'Chisel' && node.name) {
        profiler.enter(node.name);
      }
      // Track chisel exits (approximate — when we see a new statement after a chisel)
      if (lastNode && lastNode.type === 'Give') {
        // The give statement means we're about to exit the current function
        if (profiler.callStack.length > 0) {
          profiler.exit(profiler.callStack[profiler.callStack.length - 1].name);
        }
      }
      lastNode = node;
    };
  }

  // ── Reports ────────────────────────────────────────────────────────────

  report() {
    const sorted = [...this.functions.entries()]
      .sort((a, b) => b[1].selfMs - a[1].selfMs);

    console.log('\n𒀭 Cuneicode Profiler Report');
    console.log('─'.repeat(70));
    console.log(`  ${'Function'.padEnd(25)} ${'Calls'.padStart(8)} ${'Self ms'.padStart(10)} ${'Total ms'.padStart(10)} ${'Avg ms'.padStart(10)}`);
    console.log('─'.repeat(70));

    for (const [name, stats] of sorted) {
      const avg = stats.calls > 0 ? (stats.totalMs / stats.calls).toFixed(2) : '0.00';
      console.log(`  ${name.padEnd(25)} ${String(stats.calls).padStart(8)} ${stats.selfMs.toFixed(2).padStart(10)} ${stats.totalMs.toFixed(2).padStart(10)} ${avg.padStart(10)}`);
    }
    console.log('─'.repeat(70));
    console.log(`  Total sampled calls: ${this.callCount}`);
  }

  // Flame graph output (collapsed stacks format — compatible with FlameGraph tools)
  flameGraph() {
    const counts = new Map();
    for (const stack of this.samples) {
      counts.set(stack, (counts.get(stack) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([stack, count]) => `${stack} ${count}`)
      .join('\n');
  }

  // Hot functions — sorted by self time
  hotFunctions(limit = 10) {
    return [...this.functions.entries()]
      .sort((a, b) => b[1].selfMs - a[1].selfMs)
      .slice(0, limit)
      .map(([name, stats]) => ({
        name, calls: stats.calls,
        selfMs: Math.round(stats.selfMs * 100) / 100,
        totalMs: Math.round(stats.totalMs * 100) / 100,
        avgMs: stats.calls > 0 ? Math.round(stats.totalMs / stats.calls * 100) / 100 : 0,
      }));
  }

  reset() {
    this.callStack = [];
    this.functions.clear();
    this.samples = [];
    this.callCount = 0;
  }
}

module.exports = { Profiler };
