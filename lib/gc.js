'use strict';

/**
 * Cuneicode Garbage Collector — v1.2
 *
 * A mark-and-sweep GC for Cuneicode's managed heap. Required for native
 * compilation (LLVM/WASM) where JavaScript's GC isn't available.
 *
 * In the interpreter, this serves as a memory tracker and cycle detector.
 * In compiled output, this would be the actual memory manager.
 *
 * Heap objects: Rational, String, Reed (array), Clay (map), Chisel (closure)
 */

class GCHeap {
  constructor(opts = {}) {
    this.objects = new Map();   // id → { type, value, marked, refs, size }
    this.nextId = 0;
    this.totalSize = 0;
    this.gcThreshold = opts.gcThreshold || 1024 * 1024; // 1MB default
    this.gcCount = 0;
    this.totalFreed = 0;
    this.roots = new Set();    // root object IDs (globals, stack frames)
    this.stats = { allocations: 0, collections: 0, bytesFreed: 0, peakSize: 0 };
  }

  // ── Allocation ─────────────────────────────────────────────────────────

  alloc(type, value, size = 0) {
    const id = this.nextId++;
    const estimatedSize = size || this._estimateSize(type, value);
    this.objects.set(id, {
      id, type, value,
      marked: false,
      refs: [],        // IDs of objects this references
      size: estimatedSize,
      generation: this.gcCount,
    });
    this.totalSize += estimatedSize;
    this.stats.allocations++;
    if (this.totalSize > this.stats.peakSize) this.stats.peakSize = this.totalSize;

    // Trigger GC if over threshold
    if (this.totalSize > this.gcThreshold) this.collect();

    return id;
  }

  // Add a reference from one object to another
  addRef(fromId, toId) {
    const obj = this.objects.get(fromId);
    if (obj && !obj.refs.includes(toId)) obj.refs.push(toId);
  }

  // Remove a reference
  removeRef(fromId, toId) {
    const obj = this.objects.get(fromId);
    if (obj) obj.refs = obj.refs.filter(r => r !== toId);
  }

  // Register a root (global variable, stack frame)
  addRoot(id) { this.roots.add(id); }
  removeRoot(id) { this.roots.delete(id); }

  // ── Mark phase ─────────────────────────────────────────────────────────

  _mark() {
    // Clear all marks
    for (const obj of this.objects.values()) obj.marked = false;

    // Mark from roots using iterative DFS (avoids stack overflow)
    const stack = [...this.roots];
    while (stack.length > 0) {
      const id = stack.pop();
      const obj = this.objects.get(id);
      if (!obj || obj.marked) continue;
      obj.marked = true;
      for (const ref of obj.refs) {
        if (this.objects.has(ref) && !this.objects.get(ref).marked) {
          stack.push(ref);
        }
      }
    }
  }

  // ── Sweep phase ────────────────────────────────────────────────────────

  _sweep() {
    let freed = 0;
    const toDelete = [];
    for (const [id, obj] of this.objects) {
      if (!obj.marked) {
        toDelete.push(id);
        freed += obj.size;
      }
    }
    for (const id of toDelete) this.objects.delete(id);
    this.totalSize -= freed;
    this.totalFreed += freed;
    this.stats.bytesFreed += freed;
    return { freed, count: toDelete.length };
  }

  // ── Collection ─────────────────────────────────────────────────────────

  collect() {
    this.gcCount++;
    this.stats.collections++;
    this._mark();
    const result = this._sweep();
    return {
      collection: this.gcCount,
      freed: result.freed,
      freedCount: result.count,
      remaining: this.objects.size,
      heapSize: this.totalSize,
    };
  }

  // Force a full collection
  fullGC() { return this.collect(); }

  // ── Introspection ──────────────────────────────────────────────────────

  heapStats() {
    const types = {};
    for (const obj of this.objects.values()) {
      types[obj.type] = (types[obj.type] || 0) + 1;
    }
    return {
      objects: this.objects.size,
      totalSize: this.totalSize,
      peakSize: this.stats.peakSize,
      allocations: this.stats.allocations,
      collections: this.stats.collections,
      bytesFreed: this.stats.bytesFreed,
      roots: this.roots.size,
      types,
    };
  }

  // Detect reference cycles
  detectCycles() {
    const visited = new Set();
    const inStack = new Set();
    const cycles = [];

    const dfs = (id, path) => {
      if (inStack.has(id)) {
        const cycleStart = path.indexOf(id);
        cycles.push(path.slice(cycleStart));
        return;
      }
      if (visited.has(id)) return;
      visited.add(id);
      inStack.add(id);
      const obj = this.objects.get(id);
      if (obj) {
        for (const ref of obj.refs) dfs(ref, [...path, id]);
      }
      inStack.delete(id);
    };

    for (const id of this.objects.keys()) {
      if (!visited.has(id)) dfs(id, []);
    }
    return cycles;
  }

  // ── Size estimation ────────────────────────────────────────────────────

  _estimateSize(type, value) {
    switch (type) {
      case 'rational': return 64;   // two BigInts ~32 bytes each
      case 'string': return 40 + (typeof value === 'string' ? value.length * 2 : 0);
      case 'reed': return 40 + (Array.isArray(value) ? value.length * 8 : 0);
      case 'clay': return 80 + (value && value.size ? value.size * 40 : 0);
      case 'chisel': return 120;    // closure: env + params + body ref
      case 'channel': return 200;
      case 'buffer': return 40 + (value && value.length ? value.length : 0);
      default: return 32;
    }
  }
}

// ── Weak reference pool (for caching without preventing GC) ──────────────

class WeakPool {
  constructor(gc) {
    this.gc = gc;
    this.entries = new Map(); // key → gcId
  }

  set(key, gcId) { this.entries.set(key, gcId); }
  get(key) {
    const id = this.entries.get(key);
    if (id === undefined) return null;
    if (!this.gc.objects.has(id)) { this.entries.delete(key); return null; }
    return id;
  }
  has(key) { return this.get(key) !== null; }
}

module.exports = { GCHeap, WeakPool };
