'use strict';

/**
 * Cuneicode Verification API — v1.2
 *
 * REST API for exact arithmetic verification. This is the SaaS product:
 * POST expressions, GET verified exact results.
 *
 * Endpoints:
 *   POST /verify          Evaluate Cuneicode expression, return exact result
 *   POST /verify/batch    Evaluate multiple expressions
 *   POST /compare         Compare two expressions for exact equality
 *   POST /quantum/verify  Verify quantum gate identity
 *   POST /financial/calc  Financial calculation with exact arithmetic
 *   GET  /health          Health check
 *   GET  /stats           Usage statistics
 *
 * Usage:
 *   node api/server.js [--port 3001]
 *
 * Example:
 *   curl -X POST http://localhost:3001/verify \
 *     -H "Content-Type: application/json" \
 *     -d '{"expr": "0.1 + 0.2 == 0.3"}'
 *   → {"ok": true, "result": "true", "exact": true, "ms": 2}
 */

const http = require('http');
const { run } = require('../lib');

let requestCount = 0;
let errorCount = 0;
let startTime = Date.now();

// ── v2.0: API Key Authentication ─────────────────────────────────────────
const API_KEYS = new Map(); // key → { tier, name, created, requestCount, lastUsed }
const MASTER_KEY = process.env.CUNEICODE_MASTER_KEY || null;

function generateApiKey() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let key = 'cune_';
  for (let i = 0; i < 32; i++) key += chars[Math.floor(Math.random() * chars.length)];
  return key;
}

function createApiKey(name, tier = 'free') {
  const key = generateApiKey();
  API_KEYS.set(key, { tier, name, created: Date.now(), requestCount: 0, lastUsed: 0 });
  return key;
}

// Seed a demo key
const DEMO_KEY = createApiKey('demo', 'free');

function authenticateRequest(req) {
  const authHeader = req.headers['authorization'];
  const queryKey = new URL(req.url, `http://${req.headers.host}`).searchParams.get('api_key');
  const key = authHeader ? authHeader.replace('Bearer ', '') : queryKey;

  // No auth required for health/stats/free tier
  if (!key) return { tier: 'anonymous', limit: 100 };

  if (MASTER_KEY && key === MASTER_KEY) return { tier: 'admin', limit: Infinity };

  const record = API_KEYS.get(key);
  if (!record) return null; // Invalid key

  record.lastUsed = Date.now();
  record.requestCount++;

  const limits = { free: 100, pro: 10000, enterprise: Infinity };
  return { tier: record.tier, limit: limits[record.tier] || 100, name: record.name };
}

// ── v2.0: Rate Limiting ──────────────────────────────────────────────────
const rateLimits = new Map(); // ip → { count, windowStart }
const RATE_WINDOW = 3600000; // 1 hour

function checkRateLimit(ip, limit) {
  const now = Date.now();
  let record = rateLimits.get(ip);
  if (!record || now - record.windowStart > RATE_WINDOW) {
    record = { count: 0, windowStart: now };
    rateLimits.set(ip, record);
  }
  record.count++;
  if (record.count > limit) return { allowed: false, remaining: 0, reset: Math.ceil((record.windowStart + RATE_WINDOW - now) / 1000) };
  return { allowed: true, remaining: limit - record.count, reset: Math.ceil((record.windowStart + RATE_WINDOW - now) / 1000) };
}

// ── v2.0: Usage Analytics ────────────────────────────────────────────────
const analytics = { byEndpoint: {}, byTier: {}, byHour: {}, totalMs: 0 };

function trackUsage(endpoint, tier, ms) {
  analytics.byEndpoint[endpoint] = (analytics.byEndpoint[endpoint] || 0) + 1;
  analytics.byTier[tier] = (analytics.byTier[tier] || 0) + 1;
  const hour = new Date().toISOString().slice(0, 13);
  analytics.byHour[hour] = (analytics.byHour[hour] || 0) + 1;
  analytics.totalMs += ms;
}

// ── v2.0: Stripe Billing Stub ────────────────────────────────────────────
// When ready: replace with real Stripe SDK calls
const billing = {
  createCheckoutSession(tier, email) {
    const prices = { pro: 'price_pro_49', enterprise: 'price_enterprise_499' };
    return {
      url: `https://checkout.stripe.com/pay/${prices[tier] || 'price_pro_49'}?email=${encodeURIComponent(email)}`,
      priceId: prices[tier],
      tier,
      // In production: const session = await stripe.checkout.sessions.create({...})
    };
  },
  webhookHandler(event) {
    // In production: verify stripe signature, handle checkout.session.completed
    if (event.type === 'checkout.session.completed') {
      const email = event.data?.object?.customer_email;
      const key = createApiKey(email, 'pro');
      return { ok: true, api_key: key };
    }
    return { ok: false };
  },
};

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1e6) reject(new Error('Body too large')); });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(new Error('Invalid JSON')); } });
  });
}

function evaluate(code, maxSteps = 500000) {
  const start = Date.now();
  try {
    const result = run(code, { maxSteps });
    return {
      ok: true,
      result: result.output.join('\n'),
      output: result.output,
      exact: true,
      ms: Date.now() - start,
    };
  } catch (e) {
    return {
      ok: false,
      error: (typeof e.value === 'string' ? e.value : e.message) || String(e),
      exact: false,
      ms: Date.now() - start,
    };
  }
}

function jsonResp(res, status, data, rateInfo) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'X-Powered-By': 'Cuneicode/2.0.0',
  };
  if (rateInfo) {
    headers['X-RateLimit-Remaining'] = String(rateInfo.remaining);
    headers['X-RateLimit-Reset'] = String(rateInfo.reset);
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

async function handleRequest(req, res) {
  requestCount++;
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';

  // CORS preflight
  if (req.method === 'OPTIONS') { jsonResp(res, 204, {}); return; }

  // Health check (no auth)
  if (path === '/health' && req.method === 'GET') {
    jsonResp(res, 200, { status: 'ok', version: '2.0.0', uptime: Math.round((Date.now() - startTime) / 1000) });
    return;
  }

  // Stats (no auth)
  if (path === '/stats' && req.method === 'GET') {
    jsonResp(res, 200, {
      requests: requestCount, errors: errorCount,
      uptime: Math.round((Date.now() - startTime) / 1000),
      version: '2.0.0', analytics,
    });
    return;
  }

  // v2.0: Pricing page
  if (path === '/pricing' && req.method === 'GET') {
    jsonResp(res, 200, {
      tiers: [
        { name: 'Free', price: '$0/mo', limit: '100 verifications/day', features: ['All endpoints', 'Community support'] },
        { name: 'Pro', price: '$49/mo', limit: '10,000 verifications/day', features: ['All endpoints', 'Priority support', 'Batch API', 'Webhook notifications'] },
        { name: 'Enterprise', price: '$499/mo', limit: 'Unlimited', features: ['All endpoints', 'Dedicated support', 'SLA', 'On-prem deployment', 'Audit logs'] },
      ],
    });
    return;
  }

  // v2.0: Generate API key
  if (path === '/api-key' && req.method === 'POST') {
    let body; try { body = await parseBody(req); } catch (e) { jsonResp(res, 400, { error: e.message }); return; }
    const key = createApiKey(body.name || 'unnamed', body.tier || 'free');
    jsonResp(res, 201, { api_key: key, tier: body.tier || 'free', message: 'Store this key securely. It cannot be retrieved.' });
    return;
  }

  // v2.0: Billing checkout stub
  if (path === '/billing/checkout' && req.method === 'POST') {
    let body; try { body = await parseBody(req); } catch (e) { jsonResp(res, 400, { error: e.message }); return; }
    const session = billing.createCheckoutSession(body.tier || 'pro', body.email || '');
    jsonResp(res, 200, session);
    return;
  }

  // v2.0: Billing webhook stub
  if (path === '/billing/webhook' && req.method === 'POST') {
    let body; try { body = await parseBody(req); } catch (e) { jsonResp(res, 400, { error: e.message }); return; }
    const result = billing.webhookHandler(body);
    jsonResp(res, 200, result);
    return;
  }

  // ── Authentication ─────────────────────────────────────────────────────
  const auth = authenticateRequest(req);
  if (auth === null) {
    errorCount++;
    jsonResp(res, 401, { error: 'Invalid API key. Get one at POST /api-key' });
    return;
  }

  // ── Rate limiting ──────────────────────────────────────────────────────
  const rateInfo = checkRateLimit(ip, auth.limit);
  if (!rateInfo.allowed) {
    errorCount++;
    jsonResp(res, 429, { error: 'Rate limit exceeded', remaining: 0, reset: rateInfo.reset, tier: auth.tier, upgrade: 'POST /billing/checkout with tier=pro' }, rateInfo);
    return;
  }

  // POST endpoints
  if (req.method !== 'POST') {
    jsonResp(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  let body;
  try { body = await parseBody(req); }
  catch (e) { errorCount++; jsonResp(res, 400, { error: e.message }); return; }

  // ── /verify — single expression ──
  if (path === '/verify') {
    if (!body.expr && !body.code) {
      jsonResp(res, 400, { error: 'Missing "expr" or "code" field' }, rateInfo);
      return;
    }
    const code = body.code || `inscribe ${body.expr}`;
    const result = evaluate(code, body.maxSteps || 500000);
    trackUsage('/verify', auth.tier, result.ms);
    jsonResp(res, result.ok ? 200 : 422, { ...result, tier: auth.tier }, rateInfo);
    return;
  }

  // ── /verify/batch — multiple expressions ──
  if (path === '/verify/batch') {
    if (!Array.isArray(body.expressions)) {
      jsonResp(res, 400, { error: 'Missing "expressions" array' });
      return;
    }
    const results = body.expressions.map(expr => {
      const code = typeof expr === 'string' ? `inscribe ${expr}` : expr.code || `inscribe ${expr.expr}`;
      return { expr: typeof expr === 'string' ? expr : (expr.expr || expr.code), ...evaluate(code) };
    });
    jsonResp(res, 200, { ok: true, results, count: results.length });
    return;
  }

  // ── /compare — compare two expressions ──
  if (path === '/compare') {
    if (!body.a || !body.b) {
      jsonResp(res, 400, { error: 'Missing "a" and "b" fields' });
      return;
    }
    const code = `inscribe (${body.a}) == (${body.b})`;
    const result = evaluate(code);
    jsonResp(res, 200, {
      ok: result.ok,
      equal: result.result === 'true',
      a: body.a,
      b: body.b,
      exact: true,
      ms: result.ms,
    });
    return;
  }

  // ── /quantum/verify — verify quantum gate identity ──
  if (path === '/quantum/verify') {
    const gate = body.gate || 'H';
    const expected = body.expected || 'I';
    let code;
    if (expected === 'I') {
      code = `inscribe slab_eq(slab_mul(Quantum.${gate}, Quantum.${gate}), slab_identity(2))`;
    } else {
      code = `inscribe slab_eq(slab_mul(Quantum.${gate}, Quantum.${gate}), Quantum.${expected})`;
    }
    const result = evaluate(code);
    jsonResp(res, 200, {
      ok: result.ok,
      verified: result.result === 'true',
      identity: `${gate}² = ${expected}`,
      exact: true,
      ms: result.ms,
    });
    return;
  }

  // ── /financial/calc — financial calculation ──
  if (path === '/financial/calc') {
    if (!body.code && !body.expr) {
      jsonResp(res, 400, { error: 'Missing "code" or "expr" field' });
      return;
    }
    const code = body.code || `inscribe ${body.expr}`;
    const result = evaluate(code, body.maxSteps || 1000000);
    jsonResp(res, result.ok ? 200 : 422, {
      ...result,
      disclaimer: 'Results are mathematically exact rational numbers. Not financial advice.',
    });
    return;
  }

  // ── /crypto/verify — crypto verification ──
  if (path === '/crypto/verify') {
    const code = body.code || `inscribe CryptoVerify.is_prime(${body.number || 104729})`;
    const result = evaluate(code);
    jsonResp(res, 200, { ...result, exact_bigint: true });
    return;
  }

  // Unknown endpoint
  jsonResp(res, 404, {
    error: 'Not found',
    endpoints: ['/verify', '/verify/batch', '/compare', '/quantum/verify', '/financial/calc', '/crypto/verify', '/health', '/stats', '/pricing', '/api-key', '/billing/checkout'],
  });
}

function startServer(port = 3001) {
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch(e => {
      errorCount++;
      jsonResp(res, 500, { error: 'Internal error', message: e.message });
    });
  });
  server.listen(port, () => {
    console.log(`𒀭 Cuneicode Verification API v1.2.0`);
    console.log(`  Listening on http://localhost:${port}`);
    console.log(`  Endpoints: /verify, /verify/batch, /compare, /quantum/verify, /financial/calc, /crypto/verify`);
    console.log(`  Health: http://localhost:${port}/health`);
  });
  return server;
}

if (require.main === module) {
  const port = parseInt(process.argv.find(a => /^\d+$/.test(a))) || 3001;
  startServer(port);
}

module.exports = { startServer, evaluate, createApiKey, authenticateRequest, checkRateLimit, billing, analytics };
