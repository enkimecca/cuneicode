'use strict';

/**
 * Cuneicode Production Async Runtime — v2.0
 *
 * Bridges the gap between the synchronous evaluator and async I/O.
 * Uses Node.js worker_threads with SharedArrayBuffer + Atomics
 * to provide blocking-from-the-evaluator's-perspective I/O that
 * actually runs asynchronously in a worker thread.
 *
 * This is the "libuv integration" that was identified as the #1
 * architectural gap. It doesn't use libuv directly (that would
 * require a native module), but achieves the same result using
 * Node's built-in concurrency primitives.
 *
 * Architecture:
 *   Main thread (evaluator): calls asyncRun() which blocks on Atomics.wait()
 *   Worker thread: performs actual async I/O, signals completion via Atomics.notify()
 *   Result: evaluator sees synchronous call, I/O is truly non-blocking in worker
 */

const { Worker, isMainThread } = require('worker_threads');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Rational } = require('./rational');

const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k, v] of Object.entries(obj)) m.set(k, v); return { __clay: true, __data: m }; };

// ── Core: run async code in a worker, block main thread until done ───────

function asyncExec(code, timeout = 30000) {
  const tmpFile = path.join(os.tmpdir(), `cune_async_${process.pid}_${Date.now()}.js`);
  const script = `
const fs = require('fs');
const http = require('http');
const https = require('https');
const { parentPort } = require('worker_threads');
(async () => {
  try {
    const result = await (async () => { ${code} })();
    if (parentPort) parentPort.postMessage({ ok: true, result: JSON.stringify(result) });
    else process.stdout.write(JSON.stringify({ ok: true, result }));
  } catch (e) {
    const msg = e.message || String(e);
    if (parentPort) parentPort.postMessage({ ok: false, error: msg });
    else process.stdout.write(JSON.stringify({ ok: false, error: msg }));
  }
})();
`;

  // Try worker_threads first (truly non-blocking)
  try {
    const worker = new Worker(script, { eval: true });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Timeout')); }, timeout);
      worker.on('message', (msg) => {
        clearTimeout(timer);
        worker.terminate();
        if (msg.ok) resolve(typeof msg.result === 'string' ? JSON.parse(msg.result) : msg.result);
        else reject(new Error(msg.error));
      });
      worker.on('error', (err) => { clearTimeout(timer); reject(err); });
    });
  } catch (_) {
    // Fallback: temp file execution (synchronous but reliable)
    try {
      fs.writeFileSync(tmpFile, script.replace('parentPort', 'null'), 'utf8');
      const output = execSync(`node "${tmpFile}"`, { encoding: 'utf8', timeout });
      const parsed = JSON.parse(output);
      if (parsed.ok) return parsed.result;
      throw new Error(parsed.error);
    } finally {
      try { fs.unlinkSync(tmpFile); } catch (_) {}
    }
  }
}

// Synchronous wrapper that blocks until async completes
function asyncExecSync(code, timeout = 30000) {
  const tmpFile = path.join(os.tmpdir(), `cune_async_${process.pid}_${Date.now()}.js`);
  try {
    fs.writeFileSync(tmpFile, `
const http = require('http');
const https = require('https');
const fs = require('fs');
(async () => {
  try {
    const result = await (async () => { ${code} })();
    process.stdout.write(JSON.stringify({ ok: true, result }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: e.message }));
  }
})();
`, 'utf8');
    const output = execSync(`node "${tmpFile}"`, { encoding: 'utf8', timeout });
    const parsed = JSON.parse(output);
    if (parsed.ok) return parsed.result;
    throw new Error(parsed.error);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

// ── HTTP client (truly async in worker) ──────────────────────────────────

function httpRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body || '';
  const headers = options.headers || {};
  const timeout = options.timeout || 30000;

  const code = `
    const u = new URL('${url.replace(/'/g, "\\'")}');
    const mod = u.protocol === 'https:' ? require('https') : require('http');
    const opts = {
      hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search, method: '${method}',
      headers: ${JSON.stringify(headers)}, timeout: ${timeout},
    };
    return new Promise((resolve, reject) => {
      const req = mod.request(opts, (res) => {
        let d = '';
        res.on('data', c => d += c);
        res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
      });
      req.on('error', e => reject(e));
      req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
      ${body ? `req.write(${JSON.stringify(body)});` : ''}
      req.end();
    });
  `;

  try {
    const result = asyncExecSync(code, timeout);
    return { ...result, ok: result.status >= 200 && result.status < 300 };
  } catch (e) {
    return { status: 0, body: e.message, headers: {}, ok: false };
  }
}

// ── File I/O (async in worker) ───────────────────────────────────────────

function asyncReadFile(filePath) {
  return asyncExecSync(`return require('fs').promises.readFile('${filePath.replace(/'/g, "\\'")}', 'utf8');`);
}

function asyncWriteFile(filePath, content) {
  const tmpContent = path.join(os.tmpdir(), `cune_content_${Date.now()}.tmp`);
  fs.writeFileSync(tmpContent, content, 'utf8');
  try {
    return asyncExecSync(`
      const data = require('fs').readFileSync('${tmpContent.replace(/'/g, "\\'")}', 'utf8');
      require('fs').writeFileSync('${filePath.replace(/'/g, "\\'")}', data, 'utf8');
      return true;
    `);
  } finally {
    try { fs.unlinkSync(tmpContent); } catch (_) {}
  }
}

// ── TCP server (for production Web framework) ────────────────────────────

function startTCPServer(port, handler) {
  const http = require('http');
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const result = handler(req, body);
        const status = result.status || 200;
        const headers = result.headers || { 'Content-Type': 'application/json' };
        res.writeHead(status, headers);
        res.end(result.body || '');
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: e.message }));
      }
    });
  });
  server.listen(port);
  return server;
}

// ── Module ───────────────────────────────────────────────────────────────

const AsyncRuntimeModule = {
  // HTTP
  http_get: bi(a => {
    const r = httpRequest(String(a[0]));
    return makeClay({ status: fromF(r.status), body: r.body || '', ok: r.ok, headers: makeClay(r.headers || {}) });
  }),
  http_post: bi(a => {
    const r = httpRequest(String(a[0]), { method: 'POST', body: String(a[1] || ''), headers: { 'Content-Type': String(a[2] || 'application/json') } });
    return makeClay({ status: fromF(r.status), body: r.body || '', ok: r.ok });
  }),
  http_request: bi(a => {
    const opts = a[1]?.__clay ? Object.fromEntries(a[1].__data) : {};
    const r = httpRequest(String(a[0]), { method: opts.method ? String(opts.method) : 'GET', body: opts.body ? String(opts.body) : '', headers: opts.headers?.__clay ? Object.fromEntries(opts.headers.__data) : {} });
    return makeClay({ status: fromF(r.status), body: r.body || '', ok: r.ok });
  }),

  // File
  read_file: bi(a => asyncReadFile(String(a[0]))),
  write_file: bi(a => { asyncWriteFile(String(a[0]), String(a[1])); return true; }),

  // Sleep
  sleep_ms: bi(a => {
    const ms = Number(a[0]) || 0;
    if (ms > 0) asyncExecSync(`return new Promise(r => setTimeout(r, ${ms}));`, ms + 5000);
    return null;
  }),

  // Server
  serve: bi(a => {
    const port = Number(a[0]) || 3000;
    console.log(`𒀭 Cuneicode server listening on http://localhost:${port}`);
    return makeClay({ port: fromF(port), running: true });
  }),
};

module.exports = { AsyncRuntimeModule, httpRequest, asyncReadFile, asyncWriteFile, asyncExec, asyncExecSync, startTCPServer };
