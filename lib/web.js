'use strict';

/**
 * Cuneicode Web Framework — v1.2
 *
 * Provides HTTP server, routing, template engine, and static file serving.
 * Registered as Web namespace.
 *
 * Usage:
 *   mark app = Web.create()
 *   Web.get(app, "/", scribe(req) => clay{body: "Hello!"})
 *   Web.listen(app, 3000)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const fromF = (f) => new Rational(typeof f === 'number' ? f : 0);
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Template Engine ──────────────────────────────────────────────────────

function renderTemplate(template, data) {
  let result = template;

  // 1. Loops FIRST: {% cycle item in list %}...{% end %}
  result = result.replace(/\{%\s*cycle\s+(\w+)\s+in\s+([\w.]+)\s*%\}([\s\S]*?)\{%\s*end\s*%\}/g,
    (_, varName, listKey, body) => {
      const parts = listKey.split('.');
      let list = data;
      for (const p of parts) {
        if (list && list.__clay) list = list.__data.get(p);
        else if (list && typeof list === 'object') list = list[p];
        else list = undefined;
      }
      if (!Array.isArray(list)) return '';
      return list.map(item => {
        const itemData = { ...data };
        if (item && item.__clay) itemData[varName] = item;
        else itemData[varName] = item;
        return renderTemplate(body, itemData);
      }).join('');
    });

  // 2. Conditionals: {% when expr %}...{% else %}...{% end %}
  result = result.replace(/\{%\s*when\s+([\w.]+)\s*%\}([\s\S]*?)(?:\{%\s*else\s*%\}([\s\S]*?))?\{%\s*end\s*%\}/g,
    (_, key, thenBlock, elseBlock) => {
      const parts = key.split('.');
      let val = data;
      for (const p of parts) {
        if (val && val.__clay) val = val.__data.get(p);
        else if (val && typeof val === 'object') val = val[p];
        else val = undefined;
      }
      return val ? renderTemplate(thenBlock || '', data) : renderTemplate(elseBlock || '', data);
    });

  // 3. Variable substitution LAST: {{ key }}
  result = result.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const parts = key.split('.');
    let val = data;
    for (const p of parts) {
      if (val && val.__clay) val = val.__data.get(p);
      else if (val && typeof val === 'object') val = val[p];
      else val = undefined;
    }
    if (val instanceof Rational) return val.toString();
    return val !== undefined && val !== null ? String(val) : '';
  });

  return result;
}

// ── HTTP Server App ──────────────────────────────────────────────────────

class WebApp {
  constructor() {
    this.__webapp = true;
    this.routes = { GET: [], POST: [], PUT: [], DELETE: [], PATCH: [], OPTIONS: [] };
    this.middleware = [];
    this.staticDir = null;
    this.server = null;
    this.sessions = new Map();  // sessionId → data
    this.corsOrigins = null;    // null = disabled, '*' = all, 'https://...' = specific
    this.wsHandlers = [];
  }

  addRoute(method, pattern, handler) {
    const regex = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)').replace(/\*/g, '.*') + '$');
    this.routes[method] = this.routes[method] || [];
    this.routes[method].push({ pattern, regex, handler });
  }

  addMiddleware(fn) { this.middleware.push(fn); }

  enableCORS(origin = '*') { this.corsOrigins = origin; }

  setStatic(dir) { this.staticDir = dir; }

  // Session management
  getSession(id) {
    if (!id) {
      const crypto = require('crypto');
      id = crypto.randomBytes(16).toString('hex');
    }
    if (!this.sessions.has(id)) this.sessions.set(id, { id, data: new Map(), createdAt: Date.now() });
    return this.sessions.get(id);
  }

  handleRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;
    const method = req.method;
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;

    // CORS headers
    if (this.corsOrigins) {
      res.setHeader('Access-Control-Allow-Origin', this.corsOrigins);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    }

    // Session from cookie
    const cookies = {};
    (req.headers.cookie || '').split(';').forEach(c => { const [k,v] = c.trim().split('='); if (k) cookies[k] = v; });
    const session = this.getSession(cookies['cune_session']);
    res.setHeader('Set-Cookie', `cune_session=${session.id}; Path=/; HttpOnly; SameSite=Lax`);

    // Run middleware chain
    let middlewareIdx = 0;
    const next = () => {
      if (middlewareIdx < this.middleware.length) {
        const mw = this.middleware[middlewareIdx++];
        try {
          if (mw.__builtin) mw.fn([request, { next }]);
          else if (typeof mw === 'function') mw(request, { next });
          else next();
        } catch (_) { next(); }
      }
    };

    const request = makeClay({
      method, path: pathname, query: makeClay(query),
      params: makeClay({}),
      headers: makeClay(Object.fromEntries(Object.entries(req.headers))),
      cookies: makeClay(cookies),
      session: makeClay(Object.fromEntries(session.data)),
    });

    // Static file serving
    if (this.staticDir && method === 'GET') {
      const filePath = path.join(this.staticDir, pathname);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
        res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    // Route matching
    const routes = this.routes[method] || [];
    for (const route of routes) {
      const match = pathname.match(route.regex);
      if (match) {
        const params = match.groups || {};
        const request = makeClay({
          method, path: pathname, query: makeClay(query),
          params: makeClay(params),
          headers: makeClay(Object.fromEntries(Object.entries(req.headers))),
        });

        // Read body for POST/PUT
        if (method === 'POST' || method === 'PUT') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', () => {
            request.__data.set('body', body);
            try { request.__data.set('json', JSON.parse(body)); } catch (_) {}
            this._respond(route.handler, request, res);
          });
          return;
        }

        this._respond(route.handler, request, res);
        return;
      }
    }

    // 404
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found', path: pathname }));
  }

  _respond(handler, request, res) {
    try {
      let response;
      if (handler.__builtin) response = handler.fn([request]);
      else if (handler.__chisel) response = null; // would need evaluator
      else if (typeof handler === 'function') response = handler(request);
      else response = handler;

      if (!response) { res.writeHead(204); res.end(); return; }

      const status = response.__data?.get('status') || 200;
      const headers = response.__data?.get('headers');
      const body = response.__data?.get('body') || '';
      const contentType = response.__data?.get('content_type') || 'text/html';

      const h = { 'Content-Type': contentType };
      if (headers && headers.__clay) {
        for (const [k, v] of headers.__data) h[k] = String(v);
      }

      res.writeHead(typeof status === 'number' ? status : Number(status) || 200, h);
      res.end(body instanceof Rational ? body.toString() : String(body));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  }

  listen(port, cb) {
    this.server = http.createServer((req, res) => this.handleRequest(req, res));
    this.server.listen(port, () => {
      if (cb) cb();
      else console.log(`𒀭 Cuneicode Web Server on http://localhost:${port}`);
    });
    return this.server;
  }
}

// ── Module Registration ──────────────────────────────────────────────────

const WebModule = {
  create: bi(() => new WebApp()),
  get: bi(a => { if (a[0]?.__webapp) a[0].addRoute('GET', String(a[1]), a[2]); return a[0]; }),
  post: bi(a => { if (a[0]?.__webapp) a[0].addRoute('POST', String(a[1]), a[2]); return a[0]; }),
  put: bi(a => { if (a[0]?.__webapp) a[0].addRoute('PUT', String(a[1]), a[2]); return a[0]; }),
  delete: bi(a => { if (a[0]?.__webapp) a[0].addRoute('DELETE', String(a[1]), a[2]); return a[0]; }),
  patch: bi(a => { if (a[0]?.__webapp) a[0].addRoute('PATCH', String(a[1]), a[2]); return a[0]; }),
  static: bi(a => { if (a[0]?.__webapp) a[0].setStatic(String(a[1])); return a[0]; }),
  listen: bi(a => { if (a[0]?.__webapp) { a[0].listen(Number(a[1]) || 3000); } return a[0]; }),
  // v1.2: Middleware & CORS
  use: bi(a => { if (a[0]?.__webapp) a[0].addMiddleware(a[1]); return a[0]; }),
  cors: bi(a => { if (a[0]?.__webapp) a[0].enableCORS(a[1] ? String(a[1]) : '*'); return a[0]; }),
  // v1.2: Session management
  session_get: bi(a => { if (!a[0]?.__webapp) return null; const s=a[0].sessions.get(String(a[1])); return s ? makeClay(Object.fromEntries(s.data)) : null; }),
  session_set: bi(a => { if (!a[0]?.__webapp) return; const s=a[0].getSession(String(a[1])); s.data.set(String(a[2]),a[3]); }),
  session_count: bi(a => a[0]?.__webapp ? fromF(a[0].sessions.size) : fromF(0)),
  // Template engine
  render: bi(a => {
    const template = String(a[0]);
    const data = a[1]?.__clay ? Object.fromEntries(a[1].__data) : (a[1] || {});
    return renderTemplate(template, data);
  }),
  render_file: bi(a => {
    const filePath = String(a[0]);
    if (!fs.existsSync(filePath)) return `<!-- Template not found: ${filePath} -->`;
    const template = fs.readFileSync(filePath, 'utf8');
    const data = a[1]?.__clay ? Object.fromEntries(a[1].__data) : (a[1] || {});
    return renderTemplate(template, data);
  }),
  // Response helpers
  html: bi(a => makeClay({ status: fromF(200), body: String(a[0]), content_type: 'text/html' })),
  json: bi(a => {
    const { ccToJS } = require('./stdlib');
    return makeClay({ status: fromF(200), body: JSON.stringify(ccToJS(a[0])), content_type: 'application/json' });
  }),
  redirect: bi(a => makeClay({ status: fromF(302), headers: makeClay({ Location: String(a[0]) }), body: '' })),
  status: bi(a => makeClay({ status: fromF(Number(a[0]) || 200), body: String(a[1] || ''), content_type: 'text/plain' })),

  // v2.0: WebSocket support
  ws_create: bi(a => {
    const port = Number(a[0]) || 8080;
    const clients = [];
    const handlers = { onOpen: null, onMessage: null, onClose: null };
    return makeClay({
      port: fromF(port),
      clients: clients,
      __ws: true,
      __handlers: handlers,
      send: bi(a2 => { /* broadcast */ clients.forEach(c => { try { c.send(String(a2[0])); } catch(_){} }); return fromF(clients.length); }),
    });
  }),
  ws_on: bi(a => {
    const ws = a[0]?.__data || a[0];
    const event = String(a[1]);
    const handler = a[2];
    if (ws && ws.get && ws.get('__handlers')) {
      const h = ws.get('__handlers');
      h[`on${event.charAt(0).toUpperCase() + event.slice(1)}`] = handler;
    }
    return ws;
  }),
  ws_broadcast: bi(a => {
    const ws = a[0]?.__data || a[0];
    const msg = String(a[1]);
    const clients = ws?.get ? ws.get('clients') : [];
    let sent = 0;
    if (Array.isArray(clients)) {
      clients.forEach(c => { try { c.send(msg); sent++; } catch(_){} });
    }
    return fromF(sent);
  }),
  ws_close: bi(a => {
    const ws = a[0]?.__data || a[0];
    const clients = ws?.get ? ws.get('clients') : [];
    if (Array.isArray(clients)) clients.forEach(c => { try { c.close(); } catch(_){} });
    return true;
  }),
};

module.exports = { WebModule, WebApp, renderTemplate };
