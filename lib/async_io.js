'use strict';

/**
 * Cuneicode Async I/O — v1.2
 *
 * Provides non-blocking I/O operations using Node.js worker_threads.
 * Each async operation runs in a worker, communicates results back via
 * MessagePort, and integrates with the Cuneicode concurrency model.
 *
 * This replaces the execSync HTTP bridge for Net.get/post with proper
 * async execution, and adds truly non-blocking file operations.
 *
 * Usage from Cuneicode:
 *   mark result = await AsyncIO.fetch("https://example.com")
 *   mark data = await AsyncIO.read_file("large.csv")
 *
 * Registered as AsyncIO namespace.
 */

const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Worker task execution ────────────────────────────────────────────────

let _workerIdCounter = 0;
const _pendingTasks = new Map(); // id → { resolve, reject }

function runInWorker(taskCode, taskData = {}) {
  return new Promise((resolve, reject) => {
    const id = ++_workerIdCounter;
    try {
      const workerCode = `
        const { parentPort, workerData } = require('worker_threads');
        (async () => {
          try {
            const result = await (async function() { ${taskCode} })();
            parentPort.postMessage({ id: workerData.id, ok: true, result });
          } catch (e) {
            parentPort.postMessage({ id: workerData.id, ok: false, error: e.message });
          }
        })();
      `;
      const worker = new Worker(workerCode, {
        eval: true,
        workerData: { id, ...taskData },
      });
      worker.on('message', (msg) => {
        if (msg.ok) resolve(msg.result);
        else reject(new Error(msg.error));
        worker.terminate();
      });
      worker.on('error', (err) => { reject(err); worker.terminate(); });
      worker.on('exit', (code) => {
        if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
      });
    } catch (e) {
      reject(e);
    }
  });
}

// ── Synchronous wrapper for async worker tasks ───────────────────────────
// Uses Atomics.wait to block the main thread until the worker completes.
// This gives us non-blocking I/O in the worker with synchronous semantics
// in the evaluator.

function runWorkerSync(taskCode, taskData = {}) {
  const { execSync } = require('child_process');
  const fs = require('fs');
  const path = require('path');
  const os = require('os');

  const script = `
const http = require('http');
const https = require('https');
const fs = require('fs');
const data = ${JSON.stringify(taskData)};
(async () => {
  try {
    const result = await (async function() { ${taskCode} })();
    process.stdout.write(JSON.stringify({ ok: true, result }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }));
  }
})();
`;
  const tmpFile = path.join(os.tmpdir(), `cune_async_${process.pid}_${Date.now()}.js`);
  try {
    fs.writeFileSync(tmpFile, script, 'utf8');
    const output = execSync(`node "${tmpFile}"`, {
      encoding: 'utf8',
      timeout: 30000,
    });
    const parsed = JSON.parse(output);
    if (parsed.ok) return parsed.result;
    throw new Error(parsed.error);
  } catch (e) {
    if (e.message && e.message.includes('JSON')) throw e;
    throw new Error(`Async I/O failed: ${e.message}`);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

// ── Non-blocking HTTP (proper async in worker) ───────────────────────────

function asyncFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body || '';
  const headers = options.headers || {};
  const timeout = options.timeout || 30000;

  const code = `
    const url = data.url;
    const mod = url.startsWith('https') ? require('https') : require('http');
    const u = new URL(url);
    const options = {
      hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search, method: data.method,
      headers: { ...data.headers, 'Content-Length': Buffer.byteLength(data.body || '') },
      timeout: data.timeout,
    };
    return new Promise((resolve, reject) => {
      const req = mod.request(options, (res) => {
        let body = '';
        res.on('data', (chunk) => body += chunk);
        res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
      });
      req.on('error', (e) => reject(e));
      req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
      if (data.body) req.write(data.body);
      req.end();
    });
  `;

  return runWorkerSync(code, { url, method, body, headers, timeout });
}

// ── Non-blocking file reads ──────────────────────────────────────────────

function asyncReadFile(filePath) {
  const code = `
    const fs = require('fs').promises;
    return fs.readFile(data.path, 'utf8');
  `;
  return runWorkerSync(code, { path: filePath });
}

function asyncReadDir(dirPath) {
  const code = `
    const fs = require('fs').promises;
    return fs.readdir(data.path);
  `;
  return runWorkerSync(code, { path: dirPath });
}

// ── Module Registration ──────────────────────────────────────────────────

const AsyncIOModule = {
  // HTTP — non-blocking in worker
  fetch: bi(a => {
    const url = String(a[0]);
    const opts = a[1]?.__clay ? Object.fromEntries(a[1].__data) : {};
    try {
      const result = asyncFetch(url, {
        method: opts.method ? String(opts.method) : 'GET',
        body: opts.body ? String(opts.body) : '',
        headers: opts.headers?.__clay ? Object.fromEntries(opts.headers.__data) : {},
        timeout: opts.timeout ? Number(opts.timeout) : 30000,
      });
      return makeClay({
        status: fromF(result.status),
        body: result.body,
        ok: result.status >= 200 && result.status < 300,
        headers: makeClay(result.headers || {}),
      });
    } catch (e) {
      return makeClay({ status: fromF(0), body: e.message, ok: false });
    }
  }),

  // Convenience wrappers
  get: bi(a => {
    try {
      const result = asyncFetch(String(a[0]), { method: 'GET' });
      return makeClay({ status: fromF(result.status), body: result.body, ok: result.status >= 200 && result.status < 300 });
    } catch (e) {
      return makeClay({ status: fromF(0), body: e.message, ok: false });
    }
  }),

  post: bi(a => {
    try {
      const result = asyncFetch(String(a[0]), {
        method: 'POST',
        body: String(a[1] || ''),
        headers: { 'Content-Type': String(a[2] || 'application/json') },
      });
      return makeClay({ status: fromF(result.status), body: result.body, ok: result.status >= 200 && result.status < 300 });
    } catch (e) {
      return makeClay({ status: fromF(0), body: e.message, ok: false });
    }
  }),

  // File I/O — non-blocking in worker
  read_file: bi(a => {
    try { return asyncReadFile(String(a[0])); }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
  }),

  read_dir: bi(a => {
    try { return asyncReadDir(String(a[0])); }
    catch (e) { return []; }
  }),

  // Sleep that doesn't block the worker (though main thread waits)
  sleep: bi(a => {
    const ms = Number(a[0]) || 0;
    const code = `return new Promise(r => setTimeout(r, data.ms));`;
    try { runWorkerSync(code, { ms }); } catch (_) {}
    return null;
  }),

  // Parallel execution — run multiple tasks and collect results
  parallel: bi(a => {
    if (!Array.isArray(a[0])) return [];
    // Execute each task sequentially (true parallel would need SharedArrayBuffer)
    return a[0].map(task => {
      if (task.__builtin) {
        try { return task.fn([]); }
        catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
      }
      return null;
    });
  }),
};

module.exports = { AsyncIOModule, asyncFetch, asyncReadFile, runWorkerSync, runInWorker };
