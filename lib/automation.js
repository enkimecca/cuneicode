'use strict';

/**
 * Cuneicode Automation Library — v1.2
 *
 * Task runner, glob pattern matching, file watching, and shell integration.
 * Registered as Auto namespace.
 */

const fs = require('fs');
const path = require('path');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const toF = (v) => v instanceof Rational ? v.toFloat() : Number(v) || 0;
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Glob Pattern Matching ────────────────────────────────────────────────

function globToRegex(pattern) {
  let regex = pattern
    .replace(/\./g, '\\.')
    .replace(/\*\*/g, '§GLOBSTAR§')
    .replace(/\*/g, '[^/]*')
    .replace(/§GLOBSTAR§/g, '.*')
    .replace(/\?/g, '[^/]');
  return new RegExp('^' + regex + '$');
}

function glob(pattern, baseDir = '.') {
  const regex = globToRegex(pattern);
  const results = [];
  function walk(dir, rel) {
    let entries;
    try { entries = fs.readdirSync(dir); } catch (_) { return; }
    for (const entry of entries) {
      if (entry.startsWith('.')) continue;
      const fullPath = path.join(dir, entry);
      const relPath = path.join(rel, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          if (regex.test(relPath + '/')) results.push(relPath);
          walk(fullPath, relPath);
        } else if (regex.test(relPath)) {
          results.push(relPath);
        }
      } catch (_) {}
    }
  }
  walk(path.resolve(baseDir), '');
  return results;
}

// ── Task Runner ──────────────────────────────────────────────────────────

class TaskRunner {
  constructor() {
    this.__taskrunner = true;
    this.tasks = {};
    this.results = [];
  }

  define(name, deps, fn) {
    this.tasks[name] = { name, deps: deps || [], fn, ran: false, result: null };
  }

  run(name) {
    const task = this.tasks[name];
    if (!task) return { ok: false, error: `Task '${name}' not found` };
    if (task.ran) return { ok: true, result: task.result, cached: true };

    // Run dependencies first
    for (const dep of task.deps) {
      const depResult = this.run(dep);
      if (!depResult.ok) return { ok: false, error: `Dependency '${dep}' failed: ${depResult.error}` };
    }

    const start = Date.now();
    try {
      if (task.fn && task.fn.__builtin) task.result = task.fn.fn([]);
      else if (typeof task.fn === 'function') task.result = task.fn();
      else task.result = null;
      task.ran = true;
      const time = Date.now() - start;
      this.results.push({ name, ok: true, time });
      return { ok: true, result: task.result, time };
    } catch (e) {
      this.results.push({ name, ok: false, error: e.message });
      return { ok: false, error: e.message };
    }
  }

  list() { return Object.keys(this.tasks); }
  reset() { for (const t of Object.values(this.tasks)) { t.ran = false; t.result = null; } this.results = []; }
}

// ── File Watcher ─────────────────────────────────────────────────────────

function watchFiles(patterns, callback, baseDir = '.') {
  const files = new Map(); // path → mtime
  const resolvedBase = path.resolve(baseDir);

  function scan() {
    for (const pattern of patterns) {
      const matched = glob(pattern, resolvedBase);
      for (const rel of matched) {
        const full = path.join(resolvedBase, rel);
        try {
          const mtime = fs.statSync(full).mtimeMs;
          const prev = files.get(full);
          if (prev === undefined) {
            files.set(full, mtime);
          } else if (mtime > prev) {
            files.set(full, mtime);
            if (callback.__builtin) callback.fn([rel, 'changed']);
            else if (typeof callback === 'function') callback(rel, 'changed');
          }
        } catch (_) {}
      }
    }
  }

  scan(); // initial scan
  const interval = setInterval(scan, 1000);
  return { stop: () => clearInterval(interval), __watcher: true };
}

// ── Shell Integration ────────────────────────────────────────────────────

function shell(cmd, opts = {}) {
  const { execSync } = require('child_process');
  try {
    const result = execSync(cmd, {
      encoding: 'utf8',
      timeout: opts.timeout || 30000,
      cwd: opts.cwd || process.cwd(),
      env: { ...process.env, ...(opts.env || {}) },
    });
    return makeClay({ ok: true, output: result.trim(), code: fromF(0) });
  } catch (e) {
    return makeClay({ ok: false, output: e.stdout || '', error: e.stderr || e.message, code: fromF(e.status || 1) });
  }
}

// ── Module ───────────────────────────────────────────────────────────────

const AutoModule = {
  // Glob
  glob: bi(a => glob(String(a[0]), a[1] ? String(a[1]) : '.')),

  // Task runner
  tasks: bi(() => new TaskRunner()),
  define: bi(a => { if (a[0]?.__taskrunner) a[0].define(String(a[1]), a[2] || [], a[3]); return a[0]; }),
  run_task: bi(a => {
    if (!a[0]?.__taskrunner) return makeClay({ ok: false, error: 'not a task runner' });
    const r = a[0].run(String(a[1]));
    return makeClay({ ok: r.ok, error: r.error || '', time: fromF(r.time || 0) });
  }),
  list_tasks: bi(a => a[0]?.__taskrunner ? a[0].list() : []),

  // File watching
  watch: bi(a => {
    const patterns = Array.isArray(a[0]) ? a[0].map(String) : [String(a[0])];
    return watchFiles(patterns, a[1], a[2] ? String(a[2]) : '.');
  }),
  stop_watch: bi(a => { if (a[0]?.__watcher) a[0].stop(); return true; }),

  // Shell
  sh: bi(a => shell(String(a[0]), a[1]?.__clay ? Object.fromEntries(a[1].__data) : {})),
  pipe: bi(a => {
    // Chain multiple shell commands
    const cmds = Array.isArray(a[0]) ? a[0].map(String) : [String(a[0])];
    let lastOutput = '';
    for (const cmd of cmds) {
      const r = shell(cmd);
      if (!r.__data.get('ok')) return r;
      lastOutput = r.__data.get('output');
    }
    return makeClay({ ok: true, output: lastOutput });
  }),

  // Environment
  env: bi(a => a[0] ? (process.env[String(a[0])] || null) : makeClay(Object.fromEntries(Object.entries(process.env)))),
  set_env: bi(a => { process.env[String(a[0])] = String(a[1]); return true; }),
};

module.exports = { AutoModule, TaskRunner, glob, globToRegex, watchFiles };

// ── v2.0: Cron Scheduler ─────────────────────────────────────────────────

class CronScheduler {
  constructor() { this.jobs = []; this.timers = []; this.running = false; }

  add(name, cronExpr, fn) {
    this.jobs.push({ name, expr: cronExpr, fn, lastRun: 0, runCount: 0 });
    return this;
  }

  // Parse simplified cron: "*/5 * * * *" (every 5 min), "0 */2 * * *" (every 2 hours), etc.
  _matchesCron(expr, now) {
    const parts = expr.split(/\s+/);
    if (parts.length < 5) return false;
    const [minE, hourE, domE, monE, dowE] = parts;
    const d = new Date(now);
    const checks = [
      [minE, d.getMinutes()], [hourE, d.getHours()],
      [domE, d.getDate()], [monE, d.getMonth() + 1], [dowE, d.getDay()],
    ];
    return checks.every(([expr, val]) => {
      if (expr === '*') return true;
      if (expr.startsWith('*/')) return val % parseInt(expr.slice(2)) === 0;
      return parseInt(expr) === val;
    });
  }

  start(intervalMs = 60000) {
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      const now = Date.now();
      for (const job of this.jobs) {
        if (this._matchesCron(job.expr, now) && now - job.lastRun > 55000) {
          try { job.fn(); job.lastRun = now; job.runCount++; }
          catch (e) { /* log error */ }
        }
      }
    };
    this.timers.push(setInterval(tick, intervalMs));
    tick();
    return this;
  }

  stop() { this.running = false; this.timers.forEach(clearInterval); this.timers = []; return this; }
  status() { return this.jobs.map(j => ({ name: j.name, expr: j.expr, runCount: j.runCount, lastRun: j.lastRun })); }
}

// ── v2.0: Retry with backoff ─────────────────────────────────────────────

function retry(fn, maxAttempts = 3, baseDelayMs = 100) {
  let attempts = 0;
  while (attempts < maxAttempts) {
    try { return fn(); }
    catch (e) {
      attempts++;
      if (attempts >= maxAttempts) throw e;
      const delay = baseDelayMs * Math.pow(2, attempts - 1);
      const start = Date.now();
      while (Date.now() - start < delay) { /* busy wait — sync context */ }
    }
  }
}

// ── v2.0: Parallel task runner ───────────────────────────────────────────

function parallelTasks(tasks, concurrency = 4) {
  const results = new Array(tasks.length).fill(null);
  const errors = [];
  let index = 0;
  const running = new Set();

  function runNext() {
    while (running.size < concurrency && index < tasks.length) {
      const i = index++;
      running.add(i);
      try {
        results[i] = tasks[i]();
      } catch (e) {
        errors.push({ index: i, error: e.message || String(e) });
      }
      running.delete(i);
    }
  }
  runNext();
  return { results, errors, total: tasks.length, succeeded: tasks.length - errors.length };
}

module.exports = { AutoModule, TaskRunner, CronScheduler, retry, parallelTasks, glob, globToRegex, watchFiles };
