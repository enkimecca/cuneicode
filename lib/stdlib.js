'use strict';

/**
 * Cuneicode Standard Library Modules — v1.2
 *
 * Provides real I/O and system access as importable namespaces.
 * Each module is registered as a builtin namespace accessible via:
 *   summon Fs        — file system operations
 *   summon Net       — HTTP client
 *   summon Json      — JSON parse/stringify
 *   summon Re        — regular expressions
 *   summon Time      — date/time operations
 *   summon Os        — operating system info
 *   summon Path      — path manipulation
 *   summon Process   — process execution, env vars, args
 *   summon Crypto    — hashing, random bytes, HMAC
 *   summon MathExt   — extended math (gamma, erf, bessel stubs)
 */

const fs = require('fs');
const path = require('path');
const { Rational } = require('./rational');

function toF(v) {
  if (v instanceof Rational) return v.toFloat();
  if (typeof v === 'number') return v;
  return Number(v) || 0;
}
function fromF(f) { return new Rational(f); }
function toR(v) { return v instanceof Rational ? v : new Rational(typeof v === 'number' ? v : 0); }
function bi(fn) { return { __builtin: true, fn }; }
function makeClay(obj) {
  const m = new Map();
  for (const [k, v] of Object.entries(obj)) m.set(k, v);
  return { __clay: true, __data: m };
}

// ─────────────────────────────────────────────────────────────────────────────
// § 1. FILE SYSTEM (Fs)
// ─────────────────────────────────────────────────────────────────────────────

const FsModule = {
  read: bi(a => {
    const p = String(a[0]);
    try { return fs.readFileSync(p, 'utf8'); }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
  }),
  read_bytes: bi(a => {
    const p = String(a[0]);
    try { const buf = fs.readFileSync(p); return Array.from(buf).map(b => new Rational(b)); }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
  }),
  write: bi(a => {
    try { fs.writeFileSync(String(a[0]), String(a[1]), 'utf8'); return true; }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
  }),
  append: bi(a => {
    try { fs.appendFileSync(String(a[0]), String(a[1]), 'utf8'); return true; }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: e.message }; }
  }),
  exists: bi(a => fs.existsSync(String(a[0]))),
  remove: bi(a => {
    try { fs.unlinkSync(String(a[0])); return true; }
    catch (e) { return false; }
  }),
  mkdir: bi(a => {
    try { fs.mkdirSync(String(a[0]), { recursive: true }); return true; }
    catch (e) { return false; }
  }),
  readdir: bi(a => {
    try { return fs.readdirSync(String(a[0])); }
    catch (e) { return []; }
  }),
  stat: bi(a => {
    try {
      const s = fs.statSync(String(a[0]));
      return makeClay({
        size: new Rational(BigInt(s.size)),
        is_file: s.isFile(),
        is_dir: s.isDirectory(),
        modified: new Rational(BigInt(s.mtimeMs)),
        created: new Rational(BigInt(s.birthtimeMs)),
      });
    } catch (e) { return null; }
  }),
  copy: bi(a => {
    try { fs.copyFileSync(String(a[0]), String(a[1])); return true; }
    catch (e) { return false; }
  }),
  rename: bi(a => {
    try { fs.renameSync(String(a[0]), String(a[1])); return true; }
    catch (e) { return false; }
  }),
  temp_dir: bi(() => require('os').tmpdir()),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 2. NETWORKING (Net)
// ─────────────────────────────────────────────────────────────────────────────

const NetModule = {
  get: bi(a => {
    const url = String(a[0]);
    try {
      const mod = url.startsWith('https') ? require('https') : require('http');
      // Synchronous HTTP via child_process (Node doesn't have sync http)
      const { execSync } = require('child_process');
      const result = execSync(`node -e "
        const mod = '${url}'.startsWith('https') ? require('https') : require('http');
        mod.get('${url.replace(/'/g, "\\'")}', r => {
          let d = '';
          r.on('data', c => d += c);
          r.on('end', () => { process.stdout.write(JSON.stringify({status:r.statusCode,body:d})); });
        }).on('error', e => process.stdout.write(JSON.stringify({status:0,body:e.message})));
      "`, { timeout: 30000, encoding: 'utf8' });
      const parsed = JSON.parse(result);
      return makeClay({
        status: new Rational(parsed.status),
        body: parsed.body,
        ok: parsed.status >= 200 && parsed.status < 300,
      });
    } catch (e) {
      return makeClay({ status: new Rational(0), body: e.message, ok: false });
    }
  }),
  post: bi(a => {
    const url = String(a[0]);
    const body = String(a[1] || '');
    const contentType = String(a[2] || 'application/json');
    try {
      const { execSync } = require('child_process');
      const escaped = body.replace(/'/g, "\\'").replace(/"/g, '\\"');
      const result = execSync(`node -e "
        const url = '${url.replace(/'/g, "\\'")}';
        const data = '${escaped}';
        const u = new URL(url);
        const mod = u.protocol === 'https:' ? require('https') : require('http');
        const req = mod.request({hostname:u.hostname,port:u.port,path:u.pathname+u.search,method:'POST',headers:{'Content-Type':'${contentType}','Content-Length':Buffer.byteLength(data)}}, r => {
          let d = '';
          r.on('data', c => d += c);
          r.on('end', () => process.stdout.write(JSON.stringify({status:r.statusCode,body:d})));
        });
        req.on('error', e => process.stdout.write(JSON.stringify({status:0,body:e.message})));
        req.write(data);
        req.end();
      "`, { timeout: 30000, encoding: 'utf8' });
      const parsed = JSON.parse(result);
      return makeClay({ status: new Rational(parsed.status), body: parsed.body, ok: parsed.status >= 200 && parsed.status < 300 });
    } catch (e) {
      return makeClay({ status: new Rational(0), body: e.message, ok: false });
    }
  }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 3. JSON (Json)
// ─────────────────────────────────────────────────────────────────────────────

function jsToCC(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return new Rational(val);
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(jsToCC);
  if (typeof val === 'object') {
    const m = new Map();
    for (const [k, v] of Object.entries(val)) m.set(k, jsToCC(v));
    return { __clay: true, __data: m };
  }
  return String(val);
}

function ccToJS(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Rational) return val.toFloat();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(ccToJS);
  if (val && val.__clay) {
    const obj = {};
    for (const [k, v] of val.__data) obj[k] = ccToJS(v);
    return obj;
  }
  if (val && val.__variant) {
    return { _type: val.type, _variant: val.variant, ...Object.fromEntries(Object.entries(val).filter(([k]) => !k.startsWith('__'))) };
  }
  return String(val);
}

const JsonModule = {
  parse: bi(a => {
    try { return jsToCC(JSON.parse(String(a[0]))); }
    catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: `JSON parse error: ${e.message}` }; }
  }),
  stringify: bi(a => {
    const indent = a[1] !== undefined ? toF(a[1]) : 0;
    try { return JSON.stringify(ccToJS(a[0]), null, indent || undefined); }
    catch (e) { return `{"error":"${e.message}"}` }
  }),
  pretty: bi(a => {
    try { return JSON.stringify(ccToJS(a[0]), null, 2); }
    catch (e) { return `{"error":"${e.message}"}` }
  }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 4. REGEX (Re)
// ─────────────────────────────────────────────────────────────────────────────

const ReModule = {
  match: bi(a => {
    const str = String(a[0]), pat = String(a[1]);
    try {
      const m = str.match(new RegExp(pat));
      return m ? Array.from(m) : null;
    } catch (e) { return null; }
  }),
  match_all: bi(a => {
    const str = String(a[0]), pat = String(a[1]);
    try {
      const matches = [...str.matchAll(new RegExp(pat, 'g'))];
      return matches.map(m => Array.from(m));
    } catch (e) { return []; }
  }),
  test: bi(a => {
    try { return new RegExp(String(a[1])).test(String(a[0])); }
    catch (e) { return false; }
  }),
  replace: bi(a => {
    try { return String(a[0]).replace(new RegExp(String(a[1]), 'g'), String(a[2])); }
    catch (e) { return String(a[0]); }
  }),
  split: bi(a => {
    try { return String(a[0]).split(new RegExp(String(a[1]))); }
    catch (e) { return [String(a[0])]; }
  }),
  capture: bi(a => {
    const str = String(a[0]), pat = String(a[1]);
    try {
      const m = str.match(new RegExp(pat));
      if (!m) return null;
      return makeClay({ full: m[0], groups: m.slice(1), index: new Rational(m.index) });
    } catch (e) { return null; }
  }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 5. TIME (Time)
// ─────────────────────────────────────────────────────────────────────────────

const TimeModule = {
  now: bi(() => new Rational(BigInt(Date.now()))),
  now_secs: bi(() => fromF(Date.now() / 1000)),
  format: bi(a => {
    const ms = toF(a[0]);
    const fmt = String(a[1] || 'iso');
    const d = new Date(ms);
    if (fmt === 'iso') return d.toISOString();
    if (fmt === 'date') return d.toISOString().split('T')[0];
    if (fmt === 'time') return d.toISOString().split('T')[1].replace('Z', '');
    if (fmt === 'unix') return String(Math.floor(ms / 1000));
    return d.toLocaleString();
  }),
  parse: bi(a => {
    const d = new Date(String(a[0]));
    return isNaN(d.getTime()) ? null : new Rational(BigInt(d.getTime()));
  }),
  elapsed: bi(a => fromF(Date.now() - toF(a[0]))),
  sleep_sync: bi(a => {
    const ms = toF(a[0]);
    const end = Date.now() + ms;
    while (Date.now() < end) { /* busy wait — sync sleep */ }
    return null;
  }),
  year:   bi(a => new Rational(new Date(toF(a[0])).getFullYear())),
  month:  bi(a => new Rational(new Date(toF(a[0])).getMonth() + 1)),
  day:    bi(a => new Rational(new Date(toF(a[0])).getDate())),
  hour:   bi(a => new Rational(new Date(toF(a[0])).getHours())),
  minute: bi(a => new Rational(new Date(toF(a[0])).getMinutes())),
  second: bi(a => new Rational(new Date(toF(a[0])).getSeconds())),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 6. OS (Os)
// ─────────────────────────────────────────────────────────────────────────────

const OsModule = {
  platform: bi(() => process.platform),
  arch: bi(() => process.arch),
  cpus: bi(() => new Rational(require('os').cpus().length)),
  hostname: bi(() => require('os').hostname()),
  homedir: bi(() => require('os').homedir()),
  tmpdir: bi(() => require('os').tmpdir()),
  totalmem: bi(() => new Rational(BigInt(require('os').totalmem()))),
  freemem: bi(() => new Rational(BigInt(require('os').freemem()))),
  uptime: bi(() => fromF(require('os').uptime())),
  eol: bi(() => require('os').EOL),
  env: bi(a => {
    if (a[0]) return process.env[String(a[0])] || null;
    return makeClay(Object.fromEntries(Object.entries(process.env).map(([k,v]) => [k, v || ''])));
  }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 7. PATH (Path)
// ─────────────────────────────────────────────────────────────────────────────

const PathModule = {
  join: bi(a => path.join(...a.map(String))),
  resolve: bi(a => path.resolve(...a.map(String))),
  dirname: bi(a => path.dirname(String(a[0]))),
  basename: bi(a => path.basename(String(a[0]), a[1] ? String(a[1]) : undefined)),
  extname: bi(a => path.extname(String(a[0]))),
  is_absolute: bi(a => path.isAbsolute(String(a[0]))),
  normalize: bi(a => path.normalize(String(a[0]))),
  relative: bi(a => path.relative(String(a[0]), String(a[1]))),
  parse: bi(a => {
    const p = path.parse(String(a[0]));
    return makeClay({ root: p.root, dir: p.dir, base: p.base, name: p.name, ext: p.ext });
  }),
  sep: bi(() => path.sep),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 8. PROCESS (Process)
// ─────────────────────────────────────────────────────────────────────────────

const ProcessModule = {
  exec: bi(a => {
    try {
      const { execSync } = require('child_process');
      const result = execSync(String(a[0]), {
        encoding: 'utf8',
        timeout: a[1] ? toF(a[1]) : 30000,
        cwd: a[2] ? String(a[2]) : undefined,
      });
      return makeClay({ ok: true, stdout: result.trim(), code: new Rational(0) });
    } catch (e) {
      return makeClay({ ok: false, stdout: e.stdout || '', stderr: e.stderr || e.message, code: new Rational(e.status || 1) });
    }
  }),
  argv: bi(() => process.argv.slice(2)),
  cwd: bi(() => process.cwd()),
  pid: bi(() => new Rational(process.pid)),
  exit: bi(a => { process.exit(a[0] ? toF(a[0]) : 0); }),
  env_get: bi(a => process.env[String(a[0])] || null),
  env_set: bi(a => { process.env[String(a[0])] = String(a[1]); return true; }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 9. CRYPTO (Crypto)
// ─────────────────────────────────────────────────────────────────────────────

const CryptoModule = {
  sha256: bi(a => {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(String(a[0])).digest('hex');
  }),
  sha512: bi(a => {
    const crypto = require('crypto');
    return crypto.createHash('sha512').update(String(a[0])).digest('hex');
  }),
  md5: bi(a => {
    const crypto = require('crypto');
    return crypto.createHash('md5').update(String(a[0])).digest('hex');
  }),
  hmac: bi(a => {
    const crypto = require('crypto');
    return crypto.createHmac(String(a[2] || 'sha256'), String(a[1])).update(String(a[0])).digest('hex');
  }),
  random_bytes: bi(a => {
    const crypto = require('crypto');
    const n = toF(a[0]) || 16;
    return crypto.randomBytes(n).toString('hex');
  }),
  uuid: bi(() => {
    const crypto = require('crypto');
    return crypto.randomUUID();
  }),
  random_int: bi(a => {
    const crypto = require('crypto');
    const min = toF(a[0]) || 0;
    const max = toF(a[1]) || 2147483647;
    return new Rational(crypto.randomInt(min, max));
  }),
};

// ─────────────────────────────────────────────────────────────────────────────
// § 10. EXTENDED MATH (MathExt)
// ─────────────────────────────────────────────────────────────────────────────

const MathExtModule = {
  // Gamma function approximation (Stirling)
  gamma: bi(a => {
    const x = toF(a[0]);
    if (x <= 0 && Number.isInteger(x)) return fromF(Infinity);
    // Lanczos approximation
    const g = 7;
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    let xx = x;
    if (xx < 0.5) {
      return fromF(Math.PI / (Math.sin(Math.PI * xx) * toF(MathExtModule.gamma.fn([fromF(1 - xx)]))));
    }
    xx -= 1;
    let a_val = c[0];
    const t = xx + g + 0.5;
    for (let i = 1; i < g + 2; i++) a_val += c[i] / (xx + i);
    return fromF(Math.sqrt(2 * Math.PI) * Math.pow(t, xx + 0.5) * Math.exp(-t) * a_val);
  }),
  // Error function approximation
  erf: bi(a => {
    const x = toF(a[0]);
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return fromF(sign * y);
  }),
  // Factorial (exact via BigInt for integers)
  factorial: bi(a => {
    const n = toF(a[0]);
    if (!Number.isInteger(n) || n < 0) return null;
    if (n > 170) return fromF(Infinity);
    let result = 1n;
    for (let i = 2n; i <= BigInt(n); i++) result *= i;
    return new Rational(result, 1n);
  }),
  // Binomial coefficient
  choose: bi(a => {
    const n = toF(a[0]), k = toF(a[1]);
    if (k < 0 || k > n) return new Rational(0);
    let result = 1n;
    const bn = BigInt(n), bk = BigInt(Math.min(k, n - k));
    for (let i = 0n; i < bk; i++) {
      result = result * (bn - i) / (i + 1n);
    }
    return new Rational(result, 1n);
  }),
  // Fibonacci (exact, fast doubling)
  fibonacci: bi(a => {
    const n = toF(a[0]);
    if (n <= 0) return new Rational(0);
    if (n <= 2) return new Rational(1);
    let a0 = 0n, b0 = 1n;
    const bits = [];
    let m = BigInt(n);
    while (m > 0n) { bits.push(m & 1n); m >>= 1n; }
    for (let i = bits.length - 1; i >= 0; i--) {
      const c = a0 * (2n * b0 - a0);
      const d = a0 * a0 + b0 * b0;
      if (bits[i] === 0n) { a0 = c; b0 = d; }
      else { a0 = d; b0 = c + d; }
    }
    return new Rational(a0, 1n);
  }),
  // GCD (already exists but extended to multiple args)
  gcd_multi: bi(a => {
    if (!Array.isArray(a[0])) return toR(a[0]);
    let result = 0n;
    for (const v of a[0]) {
      const r = toR(v);
      if (!r.isInteger()) return null;
      result = bigGcd(result < 0n ? -result : result, r.n < 0n ? -r.n : r.n);
    }
    return new Rational(result, 1n);
  }),
  // LCM of multiple values
  lcm_multi: bi(a => {
    if (!Array.isArray(a[0])) return toR(a[0]);
    let result = 1n;
    for (const v of a[0]) {
      const r = toR(v);
      if (!r.isInteger() || r.n === 0n) return new Rational(0);
      const g = bigGcd(result < 0n ? -result : result, r.n < 0n ? -r.n : r.n);
      result = (result / g) * r.n;
    }
    return new Rational(result < 0n ? -result : result, 1n);
  }),
  lerp: bi(a => fromF(toF(a[0]) + (toF(a[1]) - toF(a[0])) * toF(a[2]))),
  clamp01: bi(a => fromF(Math.max(0, Math.min(1, toF(a[0]))))),
  deg_to_rad: bi(a => toR(a[0]).mul(Rational.PI).div(new Rational(180))),
  rad_to_deg: bi(a => toR(a[0]).mul(new Rational(180)).div(Rational.PI)),
};

function bigGcd(a, b) { while (b > 0n) { const t = a % b; a = b; b = t; } return a; }

// ─────────────────────────────────────────────────────────────────────────────
// § 11. MODULE REGISTRY — register all stdlib modules in evaluator
// ─────────────────────────────────────────────────────────────────────────────

function registerStdlib(env) {
  env.define('Fs',       FsModule,       true);
  env.define('Net',      NetModule,      true);
  env.define('Json',     JsonModule,     true);
  env.define('Re',       ReModule,       true);
  env.define('Time',     TimeModule,     true);
  env.define('Os',       OsModule,       true);
  env.define('Path',     PathModule,     true);
  env.define('Process',  ProcessModule,  true);
  env.define('Crypto',   CryptoModule,   true);
  env.define('MathExt',  MathExtModule,  true);
  // v1.2: Extended modules
  try { const { CryptoVerifyModule } = require('./crypto_verify'); env.define('CryptoVerify', CryptoVerifyModule, true); } catch(_) {}
  try { const { DataSciModule } = require('./datasci'); env.define('DataSci', DataSciModule, true); } catch(_) {}
  try { const { WebModule } = require('./web'); env.define('Web', WebModule, true); } catch(_) {}
  try {
    const { AutoModule, CronScheduler, retry, parallelTasks } = require('./automation');
    const bi2 = (fn) => ({ __builtin: true, fn });
    AutoModule.cron = bi2(a => {
      const sched = new CronScheduler();
      return { __clay: true, __data: new Map([['__cron', sched], ['add', bi2(a2 => { sched.add(String(a2[0]), String(a2[1]), a2[2]?.fn || (() => {})); return null; })], ['start', bi2(() => { sched.start(); return true; })], ['stop', bi2(() => { sched.stop(); return true; })], ['status', bi2(() => sched.status().map(j => { const m = new Map(); m.set('name', j.name); m.set('expr', j.expr); m.set('runs', new Rational(BigInt(j.runCount))); return { __clay: true, __data: m }; }))]]) };
    });
    AutoModule.retry = bi2(a => {
      const fn = a[0], max = a[1] ? Number(a[1]) : 3;
      return retry(() => { const self = require('./evaluator'); /* call fn */ return fn; }, max);
    });
    AutoModule.parallel = bi2(a => {
      if (!Array.isArray(a[0])) return null;
      const results = a[0].map(fn => { try { return typeof fn === 'function' ? fn() : fn; } catch(e) { return null; } });
      return results;
    });
    env.define('Auto', AutoModule, true);
  } catch(_) {}
  try { const { EmbedModule } = require('./embed'); env.define('Embed', EmbedModule, true); } catch(_) {}
  try { const { SysModule } = require('./systems'); env.define('Sys', SysModule, true); } catch(_) {}
  try { const { AsyncIOModule } = require('./async_io'); env.define('AsyncIO', AsyncIOModule, true); } catch(_) {}
  try { const { PythonModule } = require('./python_bridge'); env.define('Python', PythonModule, true); } catch(_) {}
  // v2.0: Decimal and Temporal types
  try {
    const { Decimal } = require('./decimal');
    const bi = (fn) => ({ __builtin: true, fn });
    const DecimalModule = {
      new: bi(a => new Decimal(String(a[0]), a[1] ? Number(a[1]) : 4)),
      zero: bi(a => Decimal.zero(a[0] ? Number(a[0]) : 4)),
      one: bi(a => Decimal.one(a[0] ? Number(a[0]) : 4)),
      from_cents: bi(a => Decimal.fromCents(Number(a[0]), a[1] ? Number(a[1]) : 4)),
      add: bi(a => a[0] instanceof Decimal ? a[0].add(a[1]) : null),
      sub: bi(a => a[0] instanceof Decimal ? a[0].sub(a[1]) : null),
      mul: bi(a => a[0] instanceof Decimal ? a[0].mul(a[1]) : null),
      div: bi(a => a[0] instanceof Decimal ? a[0].div(a[1]) : null),
      round: bi(a => a[0] instanceof Decimal ? a[0].round(a[1] ? Number(a[1]) : 2) : null),
      to_currency: bi(a => a[0] instanceof Decimal ? a[0].toCurrency(a[1] ? String(a[1]) : '$') : ''),
      to_float: bi(a => a[0] instanceof Decimal ? new Rational(Math.round(a[0].toFloat() * 1e10), 1e10) : new Rational(0)),
      eq: bi(a => a[0] instanceof Decimal ? a[0].eq(a[1]) : false),
      lt: bi(a => a[0] instanceof Decimal ? a[0].lt(a[1]) : false),
      gt: bi(a => a[0] instanceof Decimal ? a[0].gt(a[1]) : false),
      abs: bi(a => a[0] instanceof Decimal ? a[0].abs() : null),
      is_zero: bi(a => a[0] instanceof Decimal ? a[0].isZero() : true),
      scale: bi(a => a[0] instanceof Decimal ? new Rational(BigInt(a[0].scale)) : new Rational(0)),
      // v2.0: FinTech formulas
      compound: bi(a => Decimal.compoundInterest(a[0], a[1], a[2], a[3] ? Number(a[3]) : 1)),
      pmt: bi(a => Decimal.pmt(a[0], a[1], a[2], a[3] || 0)),
      npv: bi(a => Decimal.npv(a[0], a[1])),
      irr: bi(a => Decimal.irr(a[0])),
      amortize: bi(a => {
        const sched = Decimal.amortize(a[0], a[1], a[2], a[3] ? Number(a[3]) : 12);
        return sched.map(row => {
          const m = new Map();
          m.set('period', new Rational(BigInt(row.period)));
          m.set('payment', row.payment.toString());
          m.set('interest', row.interest.toString());
          m.set('principal', row.principal.toString());
          m.set('balance', row.balance.toString());
          return { __clay: true, __data: m };
        });
      }),
    };
    env.define('Decimal', DecimalModule, true);
  } catch(_) {}
  try {
    const { TemporalModule } = require('./temporal');
    env.define('Temporal', TemporalModule, true);
  } catch(_) {}
  try {
    const { CapabilityModule } = require('./capability');
    env.define('Capability', CapabilityModule, true);
  } catch(_) {}
  try {
    const { AsyncRuntimeModule } = require('./async_runtime');
    env.define('Async', AsyncRuntimeModule, true);
  } catch(_) {}
}

module.exports = {
  FsModule, NetModule, JsonModule, ReModule, TimeModule,
  OsModule, PathModule, ProcessModule, CryptoModule, MathExtModule,
  registerStdlib, jsToCC, ccToJS
};
