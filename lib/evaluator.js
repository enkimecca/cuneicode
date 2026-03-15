'use strict';

const { T } = require('./lexer');
const { N } = require('./ast');
const { Rational } = require('./rational');

// v1.1 OPT: Pre-hoist these at module level — require() is cached after first call
// but the property lookup + call overhead adds up in tight arithmetic loops.
const { Algebraic } = require('./algebraic');
const { Complex }   = require('./complex');
const { Slab }      = require('./slab');
const { Channel, EventLoop, SuspendSignal, selectOp, WaitGroup, Timer, ChannelIterator } = require('./concurrency');

// ── Dingir — Sumerian Divine Council Error Tiers ──
// 𒀭 (DINGIR) is the cuneiform sign for divinity, prefixed to all god-names.
// Error severity maps to the divine hierarchy of ancient Mesopotamia.
const DINGIR = {
  Anu:       { tier: 1,  name: 'Anu',       desc: 'Fatal — sky father, divine authority exceeded' },
  Enlil:     { tier: 2,  name: 'Enlil',     desc: 'Critical — lord of storm and command fails' },
  Enki:      { tier: 3,  name: 'Enki',      desc: 'Error — wisdom fails, craft is broken' },
  Ninhursag: { tier: 4,  name: 'Ninhursag', desc: 'Warning — earth mother stirs, heed her' },
  Inanna:    { tier: 5,  name: 'Inanna',    desc: 'Caution — love and war are unsettled' },
  Nanna:     { tier: 6,  name: 'Nanna',     desc: 'Notice — the moon marks the hour' },
  Utu:       { tier: 7,  name: 'Utu',       desc: 'Info — the sun of justice rises' },
  Nergal:    { tier: 8,  name: 'Nergal',    desc: 'Debug — lord of the underworld watches' },
  Ningal:    { tier: 9,  name: 'Ningal',    desc: 'Trace — reed goddess, quiet witness' },
  Dumuzi:    { tier: 10, name: 'Dumuzi',    desc: "Log — shepherd's faithful record" },
};
// Alias for backward compatibility
const SEPHIROTH = DINGIR;

// ── Control Flow Signals ──
class GiveSignal    { constructor(v) { this.value = v; } }
class BreakSignal   {}
class SkipSignal    {}
class ShatterSignal {
  constructor(v, tier = 3) {
    if (typeof v === 'object' && v !== null && v.__shatterValue) {
      this.value = v.message; this.tier = v.tier; this.dingir = v.dingir;
    } else {
      this.value = v; this.tier = tier; this.dingir = 'Enki';
    }
  }
}
// v1.0: Yield signal for generators
class YieldSignal { constructor(v) { this.value = v; } }
// v1.1 OPT: Tail call sentinel — used by the callFn trampoline
class TailCall { constructor(fn, args) { this.__tailCall = true; this.fn = fn; this.args = args; } }

// ── Environment (Lexical Scope) ──
class Env {
  constructor(parent = null) {
    this.vars = {};
    this.sealed = {};
    this.frozen = {};
    this.parent = parent;
  }

  get(name) {
    if (name in this.vars) return this.vars[name];
    if (this.parent) return this.parent.get(name);
    throw new Error(`Undefined: '${name}'`);
  }

  set(name, val) {
    if (this.sealed[name] || this.frozen[name]) throw new Error(`Cannot reassign sealed/frozen constant '${name}'`);
    // v1.0 FIX: only set in scope where var is defined, error if not found
    if (name in this.vars) { this.vars[name] = val; return; }
    if (this.parent) {
      try { this.parent.set(name, val); return; } catch (e) {
        if (e.message && e.message.startsWith('Undefined:')) throw e;
        throw e;
      }
    }
    throw new Error(`Undefined: '${name}' — use mark/seal to declare`);
  }

  define(name, val, sealed = false, frozen = false) {
    this.vars[name] = frozen ? _deepFreeze(val) : val;
    if (sealed || frozen) this.sealed[name] = true;
    if (frozen) this.frozen[name] = true;
  }

  has(name) {
    if (name in this.vars) return true;
    if (this.parent) return this.parent.has(name);
    return false;
  }
}

function _deepFreeze(val) {
  if (typeof val !== 'object' || val === null) return val;
  if (Array.isArray(val)) return Object.freeze(val.map(_deepFreeze));
  if (val.__clay) { /* already immutable via Map semantics */ }
  return val;
}

// ── Sacred Constants ──
// v1.1: Algebraic hoisted at module level, so all constants are eager.
const SACRED = {
  PI:        Rational.PI,
  ROOT2:     new Algebraic(Rational.zero(), Rational.one()), // Exact Q(√2)
  ROOT3:     Rational.ROOT3,
  ROOT5:     Rational.ROOT5,
  PHI:       Rational.PHI,
  SHAR:      new Rational(60n),
  SAR:       new Rational(3600n),
  CIRCLE:    new Rational(360n),
  NINDA:     new Rational(12n),
  DINGIR_N:  new Rational(7n),
  GUR:       new Rational(300n),
  PATHS:     new Rational(32n),
  GATES:     new Rational(50n),
  TETRACTYS: new Rational(10n),
};
function getSACRED() { return SACRED; }

// ── Algebraic-aware numeric arithmetic helpers ──
// v1.1 OPT: SmallInt fast path — plain JS Number arithmetic when safe.
// These mirror the JIT runtime helpers so both paths produce identical results.
const _MAX_SI = Number.MAX_SAFE_INTEGER;
const _MIN_SI = Number.MIN_SAFE_INTEGER;

// v1.2: Module-level overflow warning callback
let _evalOverflowWarn = null;

function numAdd(l, r) {
  if (typeof l === 'number' && typeof r === 'number') {
    const s = l + r; if (s >= _MIN_SI && s <= _MAX_SI) return s;
    if (_evalOverflowWarn) _evalOverflowWarn('add', l, r, s);
  }
  if (l instanceof Algebraic || r instanceof Algebraic) {
    const al = l instanceof Algebraic ? l : Algebraic.fromRational(toRat(l));
    const ar = r instanceof Algebraic ? r : Algebraic.fromRational(toRat(r));
    const res = al.add(ar); return res.isRational() ? res.a : res;
  }
  if (typeof l === 'string' || typeof r === 'string') return String(l) + String(r);
  return toRat(l).add(toRat(r));
}
function numSub(l, r) {
  if (typeof l === 'number' && typeof r === 'number') {
    const s = l - r; if (s >= _MIN_SI && s <= _MAX_SI) return s;
    if (_evalOverflowWarn) _evalOverflowWarn('sub', l, r, s);
  }
  if (l instanceof Algebraic || r instanceof Algebraic) {
    const al = l instanceof Algebraic ? l : Algebraic.fromRational(toRat(l));
    const ar = r instanceof Algebraic ? r : Algebraic.fromRational(toRat(r));
    const res = al.sub(ar); return res.isRational() ? res.a : res;
  }
  return toRat(l).sub(toRat(r));
}
function numMul(l, r) {
  if (typeof l === 'number' && typeof r === 'number') {
    const s = l * r; if (Number.isInteger(s) && s >= _MIN_SI && s <= _MAX_SI) return s;
    if (_evalOverflowWarn) _evalOverflowWarn('mul', l, r, s);
  }
  if (l instanceof Algebraic || r instanceof Algebraic) {
    const al = l instanceof Algebraic ? l : Algebraic.fromRational(toRat(l));
    const ar = r instanceof Algebraic ? r : Algebraic.fromRational(toRat(r));
    const res = al.mul(ar); return res.isRational() ? res.a : res;
  }
  return toRat(l).mul(toRat(r));
}
function numDiv(l, r) {
  if (typeof l === 'number' && typeof r === 'number' && r !== 0 && l % r === 0) {
    const s = l / r; if (s >= _MIN_SI && s <= _MAX_SI) return s;
  }
  if (l instanceof Algebraic || r instanceof Algebraic) {
    const al = l instanceof Algebraic ? l : Algebraic.fromRational(toRat(l));
    const ar = r instanceof Algebraic ? r : Algebraic.fromRational(toRat(r));
    if (ar.isZero()) throw new ShatterSignal('Division by void');
    const res = al.div(ar); return res.isRational() ? res.a : res;
  }
  const rr = toRat(r);
  if (rr.isZero()) throw new ShatterSignal('Division by void');
  return toRat(l).div(rr);
}
function numEq(l, r) {
  if (typeof l === 'number' && typeof r === 'number') return l === r;
  if (l instanceof Algebraic || r instanceof Algebraic) {
    const al = l instanceof Algebraic ? l : Algebraic.fromRational(toRat(l));
    const ar = r instanceof Algebraic ? r : Algebraic.fromRational(toRat(r));
    return al.eq(ar);
  }
  return toRat(l).eq(toRat(r));
}
function isNum(v) {
  if (v instanceof Rational || typeof v === 'number') return true;
  try { if (v instanceof Algebraic) return true; } catch(_) {}
  return false;
}
function toRat(v) {
  if (v instanceof Rational) return v;
  if (typeof v === 'number') return new Rational(v);
  if (typeof v === 'bigint') return new Rational(v);
  try {
    if (v instanceof Algebraic) return v.isRational() ? v.a : new Rational(v.toFloat());
  } catch(_) {}
  return new Rational(0);
}
function toF(v) {
  if (v instanceof Rational) return v.toFloat();
  if (typeof v === 'number') return v;
  return Number(v) || 0;
}
function fromF(f) { return new Rational(f); }

// ── Type checking ──
function typeCheck(value, expectedType, paramName) {
  if (!expectedType || expectedType === 'any') return;
  const actual = getType(value);
  if (expectedType === actual) return;
  if (expectedType === 'num' && isNum(value)) return;
  if (expectedType === 'str' && typeof value === 'string') return;
  if (expectedType === 'bool' && typeof value === 'boolean') return;
  if (expectedType === 'reed' && Array.isArray(value)) return;
  if (expectedType === 'clay' && typeof value === 'object' && value !== null && value.__clay) return;
  if (expectedType === 'void' && (value === null || value === undefined)) return;
  throw new ShatterSignal(`Type error: '${paramName}' expected ${expectedType}, got ${actual}`, 3);
}

function getType(v) {
  if (v === null || v === undefined) return 'none';
  if (v instanceof Rational) return 'num';
  if (typeof v === 'number') return 'num';
  if (typeof v === 'string') return 'str';
  if (typeof v === 'boolean') return 'bool';
  if (Array.isArray(v)) return 'reed';
  try {
    if (v instanceof Complex) return 'complex';
    if (v instanceof Slab) return 'slab';
    if (v instanceof Algebraic) return 'num';
  } catch (_) {}
  if (v.__clay) return 'clay';
  if (v.__chisel || v.__builtin) return 'chisel';
  if (v.__formName) return v.__formName;
  if (v.__variant) return v.type;
  return 'form';
}

// ── Clay (HashMap) ──
function makeClay(entries = {}) {
  const clay = { __clay: true, __data: new Map() };
  for (const [k, v] of Object.entries(entries)) clay.__data.set(k, v);
  return clay;
}

// ── Tree-Walking Evaluator ──
class Evaluator {
  constructor(opts = {}) {
    this.output = [];
    this.maxSteps = opts.maxSteps || 200000;
    this.steps = 0;
    this.onInscribe = opts.onInscribe || null;
    this.onRead = opts.onRead || null;
    this.fileResolver = opts.fileResolver || null;
    this.oaths = {};
    this.impls = {};
    this.trials = [];
    // v1.2: SmallInt overflow warnings
    if (opts.warnOverflow) {
      const warnFn = (op, a, b, r) => {
        const msg = `[warn-overflow] SmallInt promoted to Rational: ${a} ${op} ${b} => result outside safe integer range`;
        if (this.onInscribe) this.onInscribe(msg);
        else process.stderr.write(msg + '\n');
      };
      _evalOverflowWarn = warnFn;
      // Also set JIT-side warning
      try {
        const { setOverflowWarning } = require('./jit');
        setOverflowWarning(warnFn);
      } catch(_) {}
    }
    // v1.2: JIT compilation report
    this._jitReport = opts.jitReport || false;
    this._jitCompiled = [];
    this._jitBailed = [];
    // v1.2: FFI access control
    this._allowFfi = opts.allowFfi || false;
    // v1.2: Debugger hook — called before each statement with (node, env)
    this._debugHook = opts.debugHook || null;
    // v1.2: Call stack for error traces
    this._callStack = []; // [{name, line, col}]
    this._maxCallStack = 256;
  }

  tick() {
    if (++this.steps > this.maxSteps) throw new Error('Execution limit reached (infinite loop?)');
  }

  run(ast) {
    const global = new Env();
    global.define('Sacred', SACRED, true);
    global.define('Dingir', DINGIR, true);
    global.define('Sephiroth', DINGIR, true); // backward-compat alias
    this.registerBuiltins(global);
    // v1.2: Register stdlib modules (Fs, Net, Json, Re, Time, Os, Path, Process, Crypto, MathExt)
    try {
      const { registerStdlib } = require('./stdlib');
      registerStdlib(global);
    } catch (_) {}
    // v1.2: Register FFI module
    try {
      const { FfiModule } = require('./ffi');
      if (this._allowFfi) global.define('Ffi', FfiModule, true);
    } catch (_) {}
    this.execBlock(ast.body, global);
    return this.output;
  }

  registerBuiltins(env) {
    const self = this;
    const bi = (fn) => ({ __builtin: true, fn });

    // ── Math (Rational-native) ──
    // v1.2 FIX: Exact trig table for common values (π multiples).
    // Returns exact Rational results for sin/cos at 0, π/6, π/4, π/3, π/2, π, etc.
    // Prevents floating-point drift in quantum gate compositions.
    const PI_RAT = Rational.PI;
    const _exactTrigTable = (() => {
      // Key: multiply angle by 12/PI — if result is an integer, we have an exact value.
      // Angles: 0, π/6, π/4, π/3, π/2, 2π/3, 3π/4, 5π/6, π (and negatives/wraps)
      // We store sin values for multiples of π/12 from 0..12:
      // sin(0)=0, sin(π/6)=1/2, sin(π/4)=√2/2, sin(π/3)=√3/2, sin(π/2)=1
      // sin(2π/3)=√3/2, sin(3π/4)=√2/2, sin(5π/6)=1/2, sin(π)=0
      const ZERO_R = new Rational(0n, 1n);
      const ONE_R  = new Rational(1n, 1n);
      const HALF   = new Rational(1n, 2n);
      const NEG1   = new Rational(-1n, 1n);
      const NEGHALF = new Rational(-1n, 2n);
      // sin values at kπ/6 for k=0..12: 0, 1/2, null(√3/2), null(√2/2)... 
      // Only exact rationals (no algebraic irrationals):
      // k=0→0, k=1→1/2, k=3→1, k=5→1/2, k=6→0, k=7→-1/2, k=9→-1, k=11→-1/2
      // (k=2,4,8,10 involve √3/2 or √2/2 — not exact rational, skip)
      return { ZERO_R, ONE_R, HALF, NEG1, NEGHALF };
    })();

    function exactSin(arg) {
      const r = toRat(arg);
      // sin(0) = 0 exactly
      if (r.isZero()) return new Rational(0n, 1n);
      // Check if arg is a rational multiple of PI
      // arg/PI = r / PI_RAT
      const ratio = r.div(PI_RAT);
      // Check common multiples: 0, 1/6, 1/4, 1/3, 1/2, 2/3, 3/4, 5/6, 1, and negatives
      const n = ratio.n;
      const d = ratio.d;
      // Normalize to [0, 2) by taking mod 2
      if (d === 1n) {
        const m = ((n % 2n) + 2n) % 2n;
        if (m === 0n) return new Rational(0n, 1n); // sin(kπ) = 0
        if (m === 1n) return new Rational(0n, 1n); // sin(π) = 0
      }
      if (d === 2n) {
        const m = ((n % 4n) + 4n) % 4n;
        if (m === 1n) return new Rational(1n, 1n);   // sin(π/2) = 1
        if (m === 3n) return new Rational(-1n, 1n);  // sin(3π/2) = -1
      }
      if (d === 6n) {
        const m = ((n % 12n) + 12n) % 12n;
        if (m === 1n) return new Rational(1n, 2n);   // sin(π/6) = 1/2
        if (m === 5n) return new Rational(1n, 2n);   // sin(5π/6) = 1/2
        if (m === 7n) return new Rational(-1n, 2n);  // sin(7π/6) = -1/2
        if (m === 11n) return new Rational(-1n, 2n); // sin(11π/6) = -1/2
      }
      if (d === 3n) {
        const m = ((n % 6n) + 6n) % 6n;
        if (m === 0n || m === 3n) return new Rational(0n, 1n);
      }
      return null; // not an exact rational — fall through to float
    }

    function exactCos(arg) {
      const r = toRat(arg);
      // cos(0) = 1 exactly
      if (r.isZero()) return new Rational(1n, 1n);
      const ratio = r.div(PI_RAT);
      const n = ratio.n;
      const d = ratio.d;
      if (d === 1n) {
        const m = ((n % 2n) + 2n) % 2n;
        if (m === 0n) return new Rational(1n, 1n);   // cos(2kπ) = 1
        if (m === 1n) return new Rational(-1n, 1n);  // cos((2k+1)π) = -1
      }
      if (d === 2n) {
        const m = ((n % 4n) + 4n) % 4n;
        if (m === 1n || m === 3n) return new Rational(0n, 1n); // cos(π/2), cos(3π/2) = 0
      }
      if (d === 3n) {
        const m = ((n % 6n) + 6n) % 6n;
        if (m === 1n) return new Rational(1n, 2n);   // cos(π/3) = 1/2
        if (m === 2n) return new Rational(-1n, 2n);  // cos(2π/3) = -1/2
        if (m === 4n) return new Rational(-1n, 2n);  // cos(4π/3) = -1/2
        if (m === 5n) return new Rational(1n, 2n);   // cos(5π/3) = 1/2
      }
      if (d === 6n) {
        const m = ((n % 12n) + 12n) % 12n;
        if (m === 3n || m === 9n) return new Rational(0n, 1n);
      }
      return null;
    }

    env.define('sin',     bi(a => { const ex = exactSin(a[0]); return ex !== null ? ex : fromF(Math.sin(toF(a[0]))); }));
    env.define('cos',     bi(a => { const ex = exactCos(a[0]); return ex !== null ? ex : fromF(Math.cos(toF(a[0]))); }));
    env.define('abs',     bi(a => isNum(a[0]) ? toRat(a[0]).abs() : fromF(Math.abs(toF(a[0])))));
    env.define('sqrt',    bi(a => fromF(Math.sqrt(toF(a[0])))));
    env.define('floor',   bi(a => toRat(a[0]).floor()));
    env.define('ceil',    bi(a => toRat(a[0]).ceil()));
    env.define('round',   bi(a => a.length > 1 ? fromF(parseFloat(toF(a[0]).toFixed(toF(a[1])))) : toRat(a[0]).round()));
    env.define('max',     bi(a => toRat(a[0]).gte(toRat(a[1])) ? toRat(a[0]) : toRat(a[1])));
    env.define('min',     bi(a => toRat(a[0]).lte(toRat(a[1])) ? toRat(a[0]) : toRat(a[1])));
    env.define('random',  bi(() => fromF(Math.random())));
    env.define('pow',     bi(a => toRat(a[0]).pow(toRat(a[1]))));
    env.define('clamp',   bi(a => { const v=toRat(a[0]),lo=toRat(a[1]),hi=toRat(a[2]); return v.lt(lo)?lo:v.gt(hi)?hi:v; }));
    env.define('tan',     bi(a => {
      // v1.2: Exact tan at common angles: tan(0)=0, tan(π/6)=1/√3≈, tan(π/4)=1, tan(π)=0
      const r = toRat(a[0]);
      if (r.isZero()) return new Rational(0n, 1n);
      const ratio = r.div(PI_RAT);
      const n = ratio.n, d = ratio.d;
      if (d === 1n) { const m = ((n % 1n) + 1n) % 1n; if (m === 0n) return new Rational(0n, 1n); }
      if (d === 4n) {
        const m = ((n % 4n) + 4n) % 4n;
        if (m === 1n) return new Rational(1n, 1n);   // tan(π/4) = 1
        if (m === 3n) return new Rational(-1n, 1n);  // tan(3π/4) = -1
      }
      return fromF(Math.tan(toF(a[0])));
    }));
    env.define('log',     bi(a => fromF(Math.log(toF(a[0])))));
    env.define('log2',    bi(a => fromF(Math.log2(toF(a[0])))));
    env.define('log10',   bi(a => fromF(Math.log10(toF(a[0])))));
    env.define('atan2',   bi(a => fromF(Math.atan2(toF(a[0]), toF(a[1])))));
    env.define('exact',     bi(a => { const r = toRat(a[0]); return `${r.n}/${r.d}`; }));
    env.define('to_sexa',   bi(a => toRat(a[0]).toSexagesimal(a[1] ? toF(a[1]) : 6)));
    env.define('to_float',  bi(a => toF(a[0])));
    env.define('numerator',   bi(a => new Rational(toRat(a[0]).n, 1n)));
    env.define('denominator', bi(a => new Rational(toRat(a[0]).d, 1n)));
    env.define('regular?',    bi(a => toRat(a[0]).isRegular()));

    // ── String ──
    env.define('length',  bi(a => { const v = a[0]; const n = typeof v === 'string' ? v.length : Array.isArray(v) ? v.length : v && v.__clay ? v.__data.size : 0; return new Rational(BigInt(n)); }));
    env.define('upper',   bi(a => String(a[0]).toUpperCase()));
    env.define('lower',   bi(a => String(a[0]).toLowerCase()));
    env.define('trim',    bi(a => String(a[0]).trim()));
    env.define('split',   bi(a => String(a[0]).split(String(a[1]))));
    env.define('contains',bi(a => {
      const v = a[0];
      if (typeof v === 'string') return v.includes(String(a[1]));
      if (Array.isArray(v)) return v.some(el => isNum(el) && isNum(a[1]) ? toRat(el).eq(toRat(a[1])) : el === a[1]);
      if (v && v.__clay) return v.__data.has(String(a[1]));
      return false;
    }));
    env.define('replace', bi(a => String(a[0]).replaceAll(String(a[1]), String(a[2]))));
    env.define('slice',   bi(a => { const v = a[0]; const s=toF(a[1]), e=a[2]!==undefined?toF(a[2]):undefined; return typeof v === 'string' ? v.slice(s, e) : Array.isArray(v) ? v.slice(s, e) : v; }));
    env.define('to_str',  bi(a => self.stringify(a[0])));
    env.define('to_num',  bi(a => { const n = Number(a[0]); if (isNaN(n)) throw new ShatterSignal('Cannot convert to num'); return new Rational(n); }));
    env.define('join',    bi(a => { if (Array.isArray(a[0])) return a[0].map(x => self.stringify(x)).join(a[1] !== undefined ? String(a[1]) : ','); throw new ShatterSignal('join requires a reed'); }));
    env.define('chars',   bi(a => String(a[0]).split('')));
    env.define('starts_with', bi(a => String(a[0]).startsWith(String(a[1]))));
    env.define('ends_with',   bi(a => String(a[0]).endsWith(String(a[1]))));
    env.define('repeat',  bi(a => String(a[0]).repeat(toF(a[1]))));
    env.define('pad_left',  bi(a => String(a[0]).padStart(toF(a[1]), a[2] || ' ')));
    env.define('pad_right', bi(a => String(a[0]).padEnd(toF(a[1]), a[2] || ' ')));
    env.define('index_of',  bi(a => {
      if (typeof a[0] === 'string') return new Rational(BigInt(a[0].indexOf(String(a[1]))));
      if (Array.isArray(a[0])) {
        for (let i = 0; i < a[0].length; i++) {
          const el = a[0][i];
          if (isNum(el) && isNum(a[1])) { if (toRat(el).eq(toRat(a[1]))) return new Rational(BigInt(i)); }
          else if (el === a[1]) return new Rational(BigInt(i));
        }
        return new Rational(-1n);
      }
      return new Rational(-1n);
    }));
    env.define('format',  bi(a => {
      const v = a[0];
      if (isNum(v)) { if (a[1] !== undefined) return toF(v).toFixed(toF(a[1])); return self.stringify(v); }
      return self.stringify(v);
    }));
    // v1.2: Production string builtins
    env.define('char_at',      bi(a => { const s = String(a[0]), i = toF(a[1]); return i >= 0 && i < s.length ? s[i] : null; }));
    env.define('char_code',    bi(a => { const s = String(a[0]); return s.length > 0 ? new Rational(s.charCodeAt(toF(a[1]) || 0)) : null; }));
    env.define('from_char_code', bi(a => String.fromCharCode(toF(a[0]))));
    env.define('to_upper',     bi(a => String(a[0]).toUpperCase()));
    env.define('to_lower',     bi(a => String(a[0]).toLowerCase()));
    env.define('matches',      bi(a => { try { return new RegExp(String(a[1])).test(String(a[0])); } catch(_) { return false; } }));
    env.define('escape_html',  bi(a => String(a[0]).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')));
    env.define('truncate',     bi(a => { const s = String(a[0]), n = toF(a[1]) || 50; return s.length > n ? s.slice(0, n) + '...' : s; }));
    env.define('capitalize',   bi(a => { const s = String(a[0]); return s.charAt(0).toUpperCase() + s.slice(1); }));
    env.define('words',        bi(a => String(a[0]).trim().split(/\s+/)));
    env.define('lines',        bi(a => String(a[0]).split('\n')));
    env.define('to_json',      bi(a => {
      const { ccToJS } = require('./stdlib');
      try { return JSON.stringify(ccToJS(a[0]), null, a[1] ? toF(a[1]) : undefined); }
      catch (_) { return self.stringify(a[0]); }
    }));
    env.define('from_json',    bi(a => {
      const { jsToCC } = require('./stdlib');
      try { return jsToCC(JSON.parse(String(a[0]))); }
      catch (e) { return { __variant: true, type: 'Result', variant: 'Err', msg: `JSON parse error: ${e.message}` }; }
    }));
    // v1.2: Error introspection — get structured error info
    env.define('error_info',   bi(a => {
      const e = a[0];
      if (!e) return makeClay({ message: 'none', tier: new Rational(0), dingir: 'none' });
      const msg = e.message || e.value || (typeof e === 'string' ? e : self.stringify(e));
      return makeClay({
        message: typeof msg === 'string' ? msg : self.stringify(msg),
        tier: new Rational(e.tier || 3),
        dingir: e.dingir || 'Enki',
        line: e.line ? new Rational(e.line) : null,
        col: e.col ? new Rational(e.col) : null,
      });
    }));
    // v1.2: Stack-trace-aware error throwing
    env.define('shatter_at',   bi(a => {
      const err = new ShatterSignal(a[0]);
      err.line = a[1] ? toF(a[1]) : undefined;
      err.col = a[2] ? toF(a[2]) : undefined;
      throw err;
    }));

    // ── Reed (array) ──
    env.define('push',    bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('push requires a reed'); a[0].push(a[1]); return a[0]; }));
    env.define('pop',     bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('pop requires a reed'); return a[0].pop(); }));
    env.define('shift',   bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('shift requires a reed'); return a[0].shift(); }));
    env.define('unshift', bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('unshift requires a reed'); a[0].unshift(a[1]); return a[0]; }));
    env.define('map',     bi(a => { const [arr, fn] = a; if (!Array.isArray(arr)) throw new ShatterSignal('map requires a reed'); return arr.map((el, i) => self.callFn(fn, [el, new Rational(BigInt(i))])); }));
    env.define('filter',  bi(a => { const [arr, fn] = a; if (!Array.isArray(arr)) throw new ShatterSignal('filter requires a reed'); return arr.filter(el => self.callFn(fn, [el])); }));
    env.define('reduce',  bi(a => { const [arr, fn, init] = a; if (!Array.isArray(arr)) throw new ShatterSignal('reduce requires a reed'); return arr.reduce((acc, el) => self.callFn(fn, [acc, el]), init); }));
    env.define('each',    bi(a => { const [arr, fn] = a; if (!Array.isArray(arr)) throw new ShatterSignal('each requires a reed'); arr.forEach((el, i) => self.callFn(fn, [el, new Rational(BigInt(i))])); return null; }));
    // v1.0 FIX: Rational-aware sort
    env.define('sort',    bi(a => {
      if (!Array.isArray(a[0])) throw new ShatterSignal('sort requires a reed');
      const arr = [...a[0]];
      if (a[1] && (a[1].__chisel || a[1].__builtin)) {
        return arr.sort((x, y) => { const r = self.callFn(a[1], [x, y]); return isNum(r) ? toF(r) : r < 0 ? -1 : r > 0 ? 1 : 0; });
      }
      return arr.sort((x, y) => {
        if (isNum(x) && isNum(y)) return toRat(x).cmp(toRat(y));
        const sx = self.stringify(x), sy = self.stringify(y);
        return sx < sy ? -1 : sx > sy ? 1 : 0;
      });
    }));
    env.define('reverse', bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('reverse requires a reed'); return [...a[0]].reverse(); }));
    env.define('find',    bi(a => { const [arr, fn] = a; if (!Array.isArray(arr)) throw new ShatterSignal('find requires a reed'); const r = arr.find(el => self.callFn(fn, [el])); return r === undefined ? null : r; }));
    env.define('flatten', bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('flatten requires a reed'); return a[0].flat(a[1] ? toF(a[1]) : 1); }));
    env.define('last',    bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('last requires a reed'); return a[0].length ? a[0][a[0].length - 1] : null; }));
    env.define('first',   bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('first requires a reed'); return a[0].length ? a[0][0] : null; }));
    env.define('range',   bi(a => { const r = []; const start=toF(a[0]),end=toF(a[1]),step=a[2]?toF(a[2]):1; for (let i = start; i <= end; i += step) r.push(new Rational(i)); return r; }));
    env.define('size',    bi(a => { if (Array.isArray(a[0])) return new Rational(BigInt(a[0].length)); if (a[0] && a[0].__clay) return new Rational(BigInt(a[0].__data.size)); return new Rational(0); }));
    env.define('zip',     bi(a => { const [a1, a2] = a; if (!Array.isArray(a1) || !Array.isArray(a2)) throw new ShatterSignal('zip requires two reeds'); const len = Math.min(a1.length, a2.length); const r = []; for (let i = 0; i < len; i++) r.push([a1[i], a2[i]]); return r; }));
    env.define('enumerate', bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('enumerate requires a reed'); return a[0].map((el, i) => [new Rational(BigInt(i)), el]); }));
    env.define('unique',  bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('unique requires a reed'); const seen=[],r=[]; for (const el of a[0]) { let f=false; for (const s of seen) { if (isNum(el)&&isNum(s)?toRat(el).eq(toRat(s)):el===s) {f=true;break;} } if (!f){seen.push(el);r.push(el);} } return r; }));
    env.define('count',   bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('count requires a reed'); if (a[1]&&(a[1].__chisel||a[1].__builtin)) return new Rational(BigInt(a[0].filter(el=>self.callFn(a[1],[el])).length)); let c=0; for (const el of a[0]) { if (isNum(el)&&isNum(a[1])?toRat(el).eq(toRat(a[1])):el===a[1]) c++; } return new Rational(BigInt(c)); }));
    env.define('sum',     bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('sum requires a reed'); let s=Rational.zero(); for (const x of a[0]) if (isNum(x)) s=s.add(toRat(x)); return s; }));
    env.define('any?',    bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('any? requires a reed'); return arr.some(el=>self.callFn(fn,[el])); }));
    env.define('all?',    bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('all? requires a reed'); return arr.every(el=>self.callFn(fn,[el])); }));
    env.define('flat_map', bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('flat_map requires a reed'); return arr.flatMap(el=>self.callFn(fn,[el])); }));
    // v1.2: Production reed operations
    env.define('chunk',      bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('chunk requires a reed'); const n=toF(a[1])||1; const r=[]; for(let i=0;i<a[0].length;i+=n) r.push(a[0].slice(i,i+n)); return r; }));
    env.define('window',     bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('window requires a reed'); const n=toF(a[1])||2; const r=[]; for(let i=0;i<=a[0].length-n;i++) r.push(a[0].slice(i,i+n)); return r; }));
    env.define('take_while', bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('take_while requires a reed'); const r=[]; for(const el of arr){if(!self.callFn(fn,[el]))break;r.push(el);} return r; }));
    env.define('drop_while', bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('drop_while requires a reed'); let dropping=true; return arr.filter(el=>{if(dropping&&self.callFn(fn,[el]))return false;dropping=false;return true;}); }));
    env.define('partition',  bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('partition requires a reed'); const yes=[],no=[]; for(const el of arr)(self.callFn(fn,[el])?yes:no).push(el); return [yes,no]; }));
    env.define('scan',       bi(a => { const [arr,fn,init]=a; if (!Array.isArray(arr)) throw new ShatterSignal('scan requires a reed'); const r=[init]; let acc=init; for(const el of arr){acc=self.callFn(fn,[acc,el]);r.push(acc);} return r; }));
    env.define('group_by',   bi(a => { const [arr,fn]=a; if (!Array.isArray(arr)) throw new ShatterSignal('group_by requires a reed'); const groups=new Map(); for(const el of arr){const key=self.stringify(self.callFn(fn,[el])); if(!groups.has(key))groups.set(key,[]); groups.get(key).push(el);} return {__clay:true,__data:groups}; }));
    env.define('sort_by',    bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('sort_by requires a reed'); const fn=a[1]; return [...a[0]].sort((x,y)=>{const vx=toF(self.callFn(fn,[x])),vy=toF(self.callFn(fn,[y]));return vx-vy;}); }));
    env.define('min_by',     bi(a => { if (!Array.isArray(a[0])||!a[0].length) return null; const fn=a[1]; return a[0].reduce((best,el)=>toF(self.callFn(fn,[el]))<toF(self.callFn(fn,[best]))?el:best); }));
    env.define('max_by',     bi(a => { if (!Array.isArray(a[0])||!a[0].length) return null; const fn=a[1]; return a[0].reduce((best,el)=>toF(self.callFn(fn,[el]))>toF(self.callFn(fn,[best]))?el:best); }));
    env.define('frequencies', bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('frequencies requires a reed'); const m=new Map(); for(const el of a[0]){const k=self.stringify(el);m.set(k,new Rational((m.has(k)?toRat(m.get(k)).n:0n)+1n,1n));} return {__clay:true,__data:m}; }));
    // v1.0: take / drop
    env.define('take',    bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('take requires a reed'); return a[0].slice(0, toF(a[1])); }));
    env.define('drop',    bi(a => { if (!Array.isArray(a[0])) throw new ShatterSignal('drop requires a reed'); return a[0].slice(toF(a[1])); }));

    // v2.0: Lazy iterator protocol
    env.define('lazy_range', bi(a => {
      const start = toF(a[0] || 0), end = toF(a[1] || Infinity), step = toF(a[2] || 1);
      return { __iter: true, _s: start, _e: end, _st: step, _i: start,
        next() { if (this._i >= this._e) return { done: true }; const v = this._i; this._i += this._st; return { done: false, value: new Rational(v) }; },
        reset() { this._i = this._s; },
      };
    }));
    env.define('lazy_map', bi(a => {
      const iter = a[0], fn = a[1];
      if (!iter || !iter.__iter) throw new ShatterSignal('lazy_map requires an iterator');
      return { __iter: true, _src: iter, _fn: fn,
        next() { const n = this._src.next(); if (n.done) return n; return { done: false, value: self.callFn(this._fn, [n.value]) }; },
        reset() { if (this._src.reset) this._src.reset(); },
      };
    }));
    env.define('lazy_filter', bi(a => {
      const iter = a[0], fn = a[1];
      if (!iter || !iter.__iter) throw new ShatterSignal('lazy_filter requires an iterator');
      return { __iter: true, _src: iter, _fn: fn,
        next() { while (true) { const n = this._src.next(); if (n.done) return n; if (self.callFn(this._fn, [n.value])) return n; } },
        reset() { if (this._src.reset) this._src.reset(); },
      };
    }));
    env.define('lazy_take', bi(a => {
      const iter = a[0], n = toF(a[1]);
      if (!iter || !iter.__iter) throw new ShatterSignal('lazy_take requires an iterator');
      return { __iter: true, _src: iter, _n: n, _i: 0,
        next() { if (this._i >= this._n) return { done: true }; this._i++; return this._src.next(); },
        reset() { this._i = 0; if (this._src.reset) this._src.reset(); },
      };
    }));
    env.define('collect', bi(a => {
      const iter = a[0];
      if (!iter || !iter.__iter) throw new ShatterSignal('collect requires an iterator');
      const result = [];
      let limit = 100000;
      while (limit-- > 0) { const n = iter.next(); if (n.done) break; result.push(n.value); }
      return result;
    }));
    env.define('iter_next', bi(a => {
      if (!a[0] || !a[0].__iter) throw new ShatterSignal('iter_next requires an iterator');
      const n = a[0].next();
      if (n.done) return null;
      return n.value;
    }));

    // ── Clay builtins ──
    env.define('keys',    bi(a => { if (a[0]&&a[0].__clay) return [...a[0].__data.keys()]; return Object.keys(a[0]||{}); }));
    env.define('values',  bi(a => { if (a[0]&&a[0].__clay) return [...a[0].__data.values()]; return Object.values(a[0]||{}); }));
    env.define('entries', bi(a => { if (a[0]&&a[0].__clay) return [...a[0].__data.entries()]; return Object.entries(a[0]||{}); }));
    env.define('has',     bi(a => a[0]&&a[0].__clay?a[0].__data.has(String(a[1])):false));
    env.define('remove',  bi(a => { if(a[0]&&a[0].__clay){a[0].__data.delete(String(a[1]));} return a[0]; }));
    env.define('merge',   bi(a => { const c=makeClay(); if(a[0]&&a[0].__clay) for(const[k,v] of a[0].__data)c.__data.set(k,v); if(a[1]&&a[1].__clay) for(const[k,v] of a[1].__data)c.__data.set(k,v); return c; }));

    // v2.0: Set data type
    env.define('set_new', bi(a => {
      const items = Array.isArray(a[0]) ? a[0] : [];
      const s = new Set(items.map(x => self.stringify(x)));
      return { __set: true, _items: s, _raw: items };
    }));
    env.define('set_add', bi(a => {
      if (!a[0]?.__set) throw new ShatterSignal('set_add requires a set');
      const key = self.stringify(a[1]); a[0]._items.add(key); a[0]._raw.push(a[1]); return a[0];
    }));
    env.define('set_has', bi(a => a[0]?.__set ? a[0]._items.has(self.stringify(a[1])) : false));
    env.define('set_remove', bi(a => {
      if (!a[0]?.__set) return a[0]; a[0]._items.delete(self.stringify(a[1])); return a[0];
    }));
    env.define('set_size', bi(a => a[0]?.__set ? new Rational(BigInt(a[0]._items.size)) : new Rational(0)));
    env.define('set_to_reed', bi(a => a[0]?.__set ? [...a[0]._items] : []));
    env.define('set_union', bi(a => {
      if (!a[0]?.__set || !a[1]?.__set) throw new ShatterSignal('set_union requires two sets');
      const s = new Set([...a[0]._items, ...a[1]._items]);
      return { __set: true, _items: s, _raw: [...s] };
    }));
    env.define('set_intersect', bi(a => {
      if (!a[0]?.__set || !a[1]?.__set) throw new ShatterSignal('set_intersect requires two sets');
      const s = new Set([...a[0]._items].filter(x => a[1]._items.has(x)));
      return { __set: true, _items: s, _raw: [...s] };
    }));
    env.define('set_diff', bi(a => {
      if (!a[0]?.__set || !a[1]?.__set) throw new ShatterSignal('set_diff requires two sets');
      const s = new Set([...a[0]._items].filter(x => !a[1]._items.has(x)));
      return { __set: true, _items: s, _raw: [...s] };
    }));

    // v2.0: Graph data structure (adjacency list)
    env.define('graph_new', bi(a => {
      const directed = a[0] === true;
      return { __graph: true, directed, adj: new Map(), nodeData: new Map() };
    }));
    env.define('graph_add_node', bi(a => {
      if (!a[0]?.__graph) throw new ShatterSignal('graph_add_node requires a graph');
      const key = self.stringify(a[1]);
      if (!a[0].adj.has(key)) a[0].adj.set(key, []);
      if (a[2] !== undefined) a[0].nodeData.set(key, a[2]);
      return a[0];
    }));
    env.define('graph_add_edge', bi(a => {
      const g = a[0]; if (!g?.__graph) throw new ShatterSignal('graph_add_edge requires a graph');
      const from = self.stringify(a[1]), to = self.stringify(a[2]), weight = a[3] !== undefined ? toF(a[3]) : 1;
      if (!g.adj.has(from)) g.adj.set(from, []);
      if (!g.adj.has(to)) g.adj.set(to, []);
      g.adj.get(from).push({ to, weight });
      if (!g.directed) g.adj.get(to).push({ to: from, weight });
      return g;
    }));
    env.define('graph_neighbors', bi(a => {
      if (!a[0]?.__graph) return [];
      const key = self.stringify(a[1]);
      return (a[0].adj.get(key) || []).map(e => e.to);
    }));
    env.define('graph_nodes', bi(a => a[0]?.__graph ? [...a[0].adj.keys()] : []));
    env.define('graph_edges', bi(a => {
      if (!a[0]?.__graph) return [];
      const edges = [];
      for (const [from, adj] of a[0].adj) for (const e of adj) edges.push([from, e.to, new Rational(e.weight)]);
      return edges;
    }));
    env.define('graph_bfs', bi(a => {
      if (!a[0]?.__graph) throw new ShatterSignal('graph_bfs requires a graph');
      const start = self.stringify(a[1]);
      const visited = new Set(), order = [], queue = [start];
      visited.add(start);
      while (queue.length > 0) {
        const node = queue.shift(); order.push(node);
        for (const e of (a[0].adj.get(node) || [])) {
          if (!visited.has(e.to)) { visited.add(e.to); queue.push(e.to); }
        }
      }
      return order;
    }));
    env.define('graph_dfs', bi(a => {
      if (!a[0]?.__graph) throw new ShatterSignal('graph_dfs requires a graph');
      const start = self.stringify(a[1]);
      const visited = new Set(), order = [], stack = [start];
      while (stack.length > 0) {
        const node = stack.pop();
        if (visited.has(node)) continue;
        visited.add(node); order.push(node);
        const neighbors = (a[0].adj.get(node) || []).slice().reverse();
        for (const e of neighbors) if (!visited.has(e.to)) stack.push(e.to);
      }
      return order;
    }));
    env.define('graph_shortest_path', bi(a => {
      // Dijkstra's algorithm
      if (!a[0]?.__graph) throw new ShatterSignal('graph_shortest_path requires a graph');
      const start = self.stringify(a[1]), end = self.stringify(a[2]);
      const dist = new Map(), prev = new Map(), visited = new Set();
      for (const node of a[0].adj.keys()) dist.set(node, Infinity);
      dist.set(start, 0);
      while (true) {
        let minNode = null, minDist = Infinity;
        for (const [n, d] of dist) if (!visited.has(n) && d < minDist) { minNode = n; minDist = d; }
        if (minNode === null || minNode === end) break;
        visited.add(minNode);
        for (const e of (a[0].adj.get(minNode) || [])) {
          const alt = minDist + e.weight;
          if (alt < dist.get(e.to)) { dist.set(e.to, alt); prev.set(e.to, minNode); }
        }
      }
      if (dist.get(end) === Infinity) return makeClay({ found: false, distance: new Rational(0), path: [] });
      const path = []; let cur = end;
      while (cur) { path.unshift(cur); cur = prev.get(cur); }
      return makeClay({ found: true, distance: new Rational(dist.get(end)), path });
    }));

    // v2.0: Priority queue (min-heap)
    env.define('heap_new', bi(() => ({ __heap: true, data: [] })));
    env.define('heap_push', bi(a => {
      if (!a[0]?.__heap) throw new ShatterSignal('heap_push requires a heap');
      const h = a[0].data, val = a[1], pri = toF(a[2] !== undefined ? a[2] : a[1]);
      h.push({ val, pri });
      let i = h.length - 1;
      while (i > 0) { const p = (i-1)>>1; if (h[p].pri <= h[i].pri) break; [h[p],h[i]]=[h[i],h[p]]; i=p; }
      return a[0];
    }));
    env.define('heap_pop', bi(a => {
      if (!a[0]?.__heap || a[0].data.length === 0) return null;
      const h = a[0].data;
      const top = h[0].val;
      h[0] = h[h.length-1]; h.pop();
      let i = 0;
      while (true) {
        let sm = i; const l=2*i+1, r=2*i+2;
        if (l<h.length && h[l].pri<h[sm].pri) sm=l;
        if (r<h.length && h[r].pri<h[sm].pri) sm=r;
        if (sm===i) break;
        [h[i],h[sm]]=[h[sm],h[i]]; i=sm;
      }
      return top;
    }));
    env.define('heap_peek', bi(a => a[0]?.__heap && a[0].data.length > 0 ? a[0].data[0].val : null));
    env.define('heap_size', bi(a => a[0]?.__heap ? new Rational(BigInt(a[0].data.length)) : new Rational(0)));

    // v2.0: Partial application / currying
    env.define('partial', bi(a => {
      const fn = a[0], boundArgs = a.slice(1);
      return { __builtin: false, __partial: true, fn, boundArgs,
        __call: (args) => self.callFn(fn, [...boundArgs, ...args])
      };
    }));
    env.define('curry', bi(a => {
      const fn = a[0], arity = a[1] ? toF(a[1]) : 2;
      const curried = (collected) => {
        if (collected.length >= arity) return self.callFn(fn, collected);
        return { __builtin: false, __curried: true, fn, collected, arity,
          __call: (args) => curried([...collected, ...args])
        };
      };
      return curried([]);
    }));
    env.define('compose', bi(a => {
      const fns = a;
      return { __builtin: true, fn: (args) => {
        let result = self.callFn(fns[fns.length - 1], args);
        for (let i = fns.length - 2; i >= 0; i--) result = self.callFn(fns[i], [result]);
        return result;
      }};
    }));

    // v2.0: Result monad builtins
    env.define('ok', bi(a => ({ __result: true, ok: true, value: a[0] })));
    env.define('err', bi(a => ({ __result: true, ok: false, error: a[0] })));
    env.define('is_ok', bi(a => a[0]?.__result ? a[0].ok : false));
    env.define('is_err', bi(a => a[0]?.__result ? !a[0].ok : false));
    env.define('unwrap', bi(a => {
      if (!a[0]?.__result) throw new ShatterSignal('unwrap requires a Result');
      if (!a[0].ok) throw new ShatterSignal(a[0].error || 'unwrap on Err');
      return a[0].value;
    }));
    env.define('unwrap_or', bi(a => a[0]?.__result && a[0].ok ? a[0].value : a[1]));
    env.define('unwrap_or_else', bi(a => {
      if (a[0]?.__result && a[0].ok) return a[0].value;
      return a[1] ? self.callFn(a[1], [a[0]?.error]) : null;
    }));
    env.define('map_ok', bi(a => {
      if (!a[0]?.__result) return a[0];
      if (a[0].ok) return { __result: true, ok: true, value: self.callFn(a[1], [a[0].value]) };
      return a[0];
    }));
    env.define('map_err', bi(a => {
      if (!a[0]?.__result) return a[0];
      if (!a[0].ok) return { __result: true, ok: false, error: self.callFn(a[1], [a[0].error]) };
      return a[0];
    }));
    env.define('and_then', bi(a => {
      if (!a[0]?.__result || !a[0].ok) return a[0];
      return self.callFn(a[1], [a[0].value]);
    }));
    env.define('or_else', bi(a => {
      if (!a[0]?.__result || a[0].ok) return a[0];
      return self.callFn(a[1], [a[0].error]);
    }));

    // v2.0: CSV parser
    env.define('parse_csv', bi(a => {
      const text = String(a[0]), delim = a[1] ? String(a[1]) : ',';
      const lines = text.split('\n').filter(l => l.trim());
      if (lines.length === 0) return [];
      const headers = lines[0].split(delim).map(h => h.trim().replace(/^"|"$/g, ''));
      return lines.slice(1).map(line => {
        const vals = line.split(delim).map(v => v.trim().replace(/^"|"$/g, ''));
        const m = new Map();
        headers.forEach((h, i) => {
          let v = vals[i] || '';
          if (/^-?\d+(\.\d+)?$/.test(v)) v = new Rational(parseFloat(v));
          m.set(h, v);
        });
        return { __clay: true, __data: m };
      });
    }));
    env.define('to_csv', bi(a => {
      if (!Array.isArray(a[0]) || !a[0][0]?.__clay) throw new ShatterSignal('to_csv requires a reed of clay');
      const headers = [...a[0][0].__data.keys()];
      const rows = a[0].map(row => headers.map(h => {
        const v = row.__data.get(h);
        return v instanceof Rational ? v.toString() : String(v || '');
      }).join(','));
      return [headers.join(','), ...rows].join('\n');
    }));

    // v2.0: Tail call trampoline for deep recursion
    env.define('trampoline', bi(a => {
      let result = self.callFn(a[0], a.slice(1));
      let limit = 1000000;
      while (typeof result === 'function' && limit-- > 0) result = result();
      return result;
    }));
    env.define('bounce', bi(a => {
      const fn = a[0], args = a.slice(1);
      return () => self.callFn(fn, args);
    }));

    // v2.0: Global bitwise ops (promote from Sys)
    env.define('bit_and', bi(a => new Rational(BigInt(toF(a[0])) & BigInt(toF(a[1])))));
    env.define('bit_or', bi(a => new Rational(BigInt(toF(a[0])) | BigInt(toF(a[1])))));
    env.define('bit_xor', bi(a => new Rational(BigInt(toF(a[0])) ^ BigInt(toF(a[1])))));
    env.define('bit_not', bi(a => new Rational(~BigInt(toF(a[0])))));
    env.define('bit_shl', bi(a => new Rational(BigInt(toF(a[0])) << BigInt(toF(a[1])))));
    env.define('bit_shr', bi(a => new Rational(BigInt(toF(a[0])) >> BigInt(toF(a[1])))));

    // v2.0: String.format with positional args
    env.define('format', bi(a => {
      let template = String(a[0]);
      const args = a.slice(1);
      const s = (v) => {
        if (v === null || v === undefined) return 'none';
        if (v instanceof Rational) return v.toString();
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        if (Array.isArray(v)) return '[' + v.map(s).join(', ') + ']';
        return String(v);
      };
      template = template.replace(/\{(\d+)\}/g, (_, idx) => {
        const i = parseInt(idx);
        return i < args.length ? s(args[i]) : `{${idx}}`;
      });
      let seqIdx = 0;
      template = template.replace(/\{\}/g, () => seqIdx < args.length ? s(args[seqIdx++]) : '{}');
      return template;
    }));

    // v2.0: Clay pattern matching (destructure with defaults)
    env.define('clay_match', bi(a => {
      const clay = a[0], pattern = a[1];
      if (!clay?.__clay || !pattern?.__clay) return false;
      for (const [k, v] of pattern.__data) {
        if (!clay.__data.has(k)) return false;
        const cv = clay.__data.get(k);
        if (v !== null && self.stringify(v) !== self.stringify(cv)) return false;
      }
      return true;
    }));
    env.define('clay_get', bi(a => {
      if (!a[0]?.__clay) return a[2] !== undefined ? a[2] : null;
      return a[0].__data.has(String(a[1])) ? a[0].__data.get(String(a[1])) : (a[2] !== undefined ? a[2] : null);
    }));
    env.define('clay_update', bi(a => {
      if (!a[0]?.__clay) return a[0];
      const c = makeClay();
      for (const [k, v] of a[0].__data) c.__data.set(k, v);
      if (a[1]?.__clay) for (const [k, v] of a[1].__data) c.__data.set(k, v);
      return c;
    }));

    // ── Type introspection ──
    env.define('type_of',   bi(a => getType(a[0])));
    env.define('type',      bi(a => getType(a[0])));   // alias
    // v1.2: Type conversion functions
    env.define('str',       bi(a => self.stringify(a[0])));
    env.define('num',       bi(a => {
      if (a[0] instanceof Rational) return a[0];
      if (typeof a[0] === 'number') return new Rational(a[0]);
      if (typeof a[0] === 'string') { try { return Rational.fromDecimalString(a[0]); } catch(_) { return new Rational(0); } }
      if (typeof a[0] === 'boolean') return new Rational(a[0] ? 1 : 0);
      return new Rational(0);
    }));
    env.define('bool',      bi(a => !!a[0]));
    env.define('is_num',    bi(a => isNum(a[0])));
    env.define('is_num?',   bi(a => isNum(a[0])));
    env.define('is_str',    bi(a => typeof a[0] === 'string'));
    env.define('is_str?',   bi(a => typeof a[0] === 'string'));
    env.define('is_bool',   bi(a => typeof a[0] === 'boolean'));
    env.define('is_bool?',  bi(a => typeof a[0] === 'boolean'));
    env.define('is_reed',   bi(a => Array.isArray(a[0])));
    env.define('is_reed?',  bi(a => Array.isArray(a[0])));
    env.define('is_clay',   bi(a => !!(a[0]&&a[0].__clay)));
    env.define('is_clay?',  bi(a => !!(a[0]&&a[0].__clay)));
    env.define('is_none',   bi(a => a[0]===null||a[0]===undefined));
    env.define('is_none?',  bi(a => a[0]===null||a[0]===undefined));
    env.define('is_chisel', bi(a => !!(a[0]&&(a[0].__chisel||a[0].__builtin))));
    env.define('is_chisel?',bi(a => !!(a[0]&&(a[0].__chisel||a[0].__builtin))));
    env.define('is_integer',  bi(a => isNum(a[0]) && toRat(a[0]).isInteger()));

    // ── Time ──
    env.define('now',      bi(() => new Rational(BigInt(Date.now()))));
    env.define('time_ms',  bi(() => new Rational(BigInt(Date.now()))));

    // ── v1.2: Concurrency builtins ──
    env.define('channel', bi(a => {
      const cap = a[0] !== undefined ? (typeof a[0] === 'number' ? a[0] : toF(a[0])) : 0;
      return new Channel(Math.max(0, Math.floor(cap)));
    }));
    env.define('close', bi(a => {
      if (a[0] && a[0].__channel) { a[0].close(); return true; }
      throw new ShatterSignal('close() requires a channel');
    }));
    env.define('is_channel', bi(a => !!(a[0] && a[0].__channel)));
    env.define('is_channel?', bi(a => !!(a[0] && a[0].__channel)));
    // sleep(ms) — cooperative timer
    env.define('sleep', bi(a => {
      const ms = a[0] !== undefined ? (typeof a[0] === 'number' ? a[0] : toF(a[0])) : 0;
      return new Timer(ms);
    }));
    // WaitGroup — coordinate multiple coroutines
    env.define('waitgroup', bi(() => new WaitGroup()));
    env.define('wg_add', bi(a => {
      if (!a[0] || !a[0].__waitgroup) throw new ShatterSignal('wg_add requires a WaitGroup');
      a[0].add(a[1] !== undefined ? (typeof a[1] === 'number' ? a[1] : toF(a[1])) : 1);
      return a[0];
    }));
    env.define('wg_done', bi(a => {
      if (!a[0] || !a[0].__waitgroup) throw new ShatterSignal('wg_done requires a WaitGroup');
      a[0].done(); return a[0];
    }));
    env.define('wg_wait', bi(a => {
      if (!a[0] || !a[0].__waitgroup) throw new ShatterSignal('wg_wait requires a WaitGroup');
      const result = a[0].wait();
      if (result.blocked) throw new SuspendSignal('waitgroup');
      return null;
    }));
    // Channel iteration
    env.define('chan_iter', bi(a => {
      if (!a[0] || !a[0].__channel) throw new ShatterSignal('chan_iter requires a channel');
      return new ChannelIterator(a[0]);
    }));
    // v1.2: Production concurrency patterns
    env.define('chan_pipeline', bi(a => {
      const { pipeline } = require('./concurrency');
      if (!Array.isArray(a[0]) || !Array.isArray(a[1])) throw new ShatterSignal('chan_pipeline requires two reeds');
      return pipeline(a[0], a[1].map(fn => (val) => self.callFn(fn, [val])));
    }));
    env.define('fan_out', bi(a => {
      const { fanOut } = require('./concurrency');
      if (!a[0]?.__channel || !Array.isArray(a[1])) throw new ShatterSignal('fan_out requires a channel and a reed of channels');
      return fanOut(a[0], a[1]);
    }));
    env.define('fan_in', bi(a => {
      const { fanIn } = require('./concurrency');
      if (!Array.isArray(a[0]) || !a[1]?.__channel) throw new ShatterSignal('fan_in requires a reed of channels and a channel');
      return fanIn(a[0], a[1]);
    }));
    env.define('select_timeout', bi(a => {
      const { selectWithTimeout } = require('./concurrency');
      if (!Array.isArray(a[0])) throw new ShatterSignal('select_timeout requires a reed of arms');
      const arms = a[0].map(arm => ({
        op: arm.__data?.get('op') || 'receive',
        channel: arm.__data?.get('channel'),
        value: arm.__data?.get('value'),
        label: arm.__data?.get('label') || '',
      }));
      const result = selectWithTimeout(arms, a[1] ? toF(a[1]) : 1000);
      return makeClay({ arm: result.arm, value: result.value, timeout: result.timeout });
    }));
    env.define('chan_len', bi(a => a[0]?.__channel ? new Rational(BigInt(a[0].buffer?.length || 0)) : new Rational(0)));
    env.define('chan_closed', bi(a => !!(a[0]?.__channel && a[0].closed)));

    // ── v2.0: Result combinators (supports both __variant and __result formats) ──
    env.define('is_ok', bi(a => {
      if (a[0]?.__result) return a[0].ok;
      return !!(a[0] && a[0].__variant && a[0].variant === 'Ok');
    }));
    env.define('is_ok?', bi(a => {
      if (a[0]?.__result) return a[0].ok;
      return !!(a[0] && a[0].__variant && a[0].variant === 'Ok');
    }));
    env.define('is_err', bi(a => {
      if (a[0]?.__result) return !a[0].ok;
      return !!(a[0] && a[0].__variant && a[0].variant === 'Err');
    }));
    env.define('is_err?', bi(a => {
      if (a[0]?.__result) return !a[0].ok;
      return !!(a[0] && a[0].__variant && a[0].variant === 'Err');
    }));
    env.define('unwrap', bi(a => {
      if (a[0]?.__result) { if (a[0].ok) return a[0].value; throw new ShatterSignal(a[0].error || 'unwrap on Err'); }
      if (a[0] && a[0].__variant && a[0].variant === 'Ok') return a[0].value !== undefined ? a[0].value : a[0];
      throw new ShatterSignal('unwrap() called on non-Ok: ' + self.stringify(a[0]));
    }));
    env.define('unwrap_or', bi(a => {
      if (a[0]?.__result) return a[0].ok ? a[0].value : a[1];
      if (a[0] && a[0].__variant && a[0].variant === 'Ok') return a[0].value !== undefined ? a[0].value : a[0];
      return a[1];
    }));
    env.define('unwrap_or_else', bi(a => {
      if (a[0]?.__result && a[0].ok) return a[0].value;
      if (a[0]?.__result && !a[0].ok) return a[1] ? self.callFn(a[1], [a[0].error]) : null;
      if (a[0]?.__variant && a[0].variant === 'Ok') return a[0].value;
      return a[1] ? self.callFn(a[1], [a[0]]) : null;
    }));
    env.define('map_ok', bi(a => {
      if (a[0]?.__result && a[0].ok) return { __result: true, ok: true, value: self.callFn(a[1], [a[0].value]) };
      if (a[0]?.__result) return a[0];
      if (a[0] && a[0].__variant && a[0].variant === 'Ok') {
        const mapped = self.callFn(a[1], [a[0].value !== undefined ? a[0].value : a[0]]);
        return { __variant: true, type: a[0].type, variant: 'Ok', value: mapped };
      }
      return a[0];
    }));
    env.define('map_err', bi(a => {
      if (a[0]?.__result && !a[0].ok) return { __result: true, ok: false, error: self.callFn(a[1], [a[0].error]) };
      if (a[0]?.__result) return a[0];
      if (a[0] && a[0].__variant && a[0].variant === 'Err') {
        const mapped = self.callFn(a[1], [a[0].msg !== undefined ? a[0].msg : a[0]]);
        return { __variant: true, type: a[0].type, variant: 'Err', msg: mapped };
      }
      return a[0];
    }));
    env.define('and_then', bi(a => {
      if (a[0]?.__result && a[0].ok) return self.callFn(a[1], [a[0].value]);
      if (a[0]?.__result) return a[0];
      if (a[0] && a[0].__variant && a[0].variant === 'Ok') return self.callFn(a[1], [a[0].value !== undefined ? a[0].value : a[0]]);
      return a[0];
    }));
    env.define('or_else', bi(a => {
      if (a[0]?.__result && !a[0].ok) return self.callFn(a[1], [a[0].error]);
      if (a[0]?.__result) return a[0];
      if (a[0] && a[0].__variant && a[0].variant === 'Err') return self.callFn(a[1], [a[0].msg !== undefined ? a[0].msg : a[0]]);
      return a[0];
    }));

    // ── Dingir error constructors (Sumerian divine council) ──
    for (const [name, info] of Object.entries(DINGIR)) {
      env.define(name, bi(a => ({ __shatterValue: true, message: a[0] || info.desc, tier: info.tier, dingir: name })));
    }

    // v1.0: assert builtin for trial blocks
    env.define('assert', bi(a => {
      if (!self.truthy(a[0])) {
        const msg = a[1] ? String(a[1]) : 'Assertion failed';
        throw new ShatterSignal(msg, 3);
      }
      return true;
    }));
    env.define('assert_eq', bi(a => {
      const l = a[0], r = a[1];
      let eq = false;
      if (isNum(l) && isNum(r)) eq = toRat(l).eq(toRat(r));
      else if (Array.isArray(l) && Array.isArray(r)) {
        if (l.length === r.length) {
          eq = true;
          for (let i = 0; i < l.length; i++) {
            if (isNum(l[i]) && isNum(r[i])) { if (!toRat(l[i]).eq(toRat(r[i]))) { eq = false; break; } }
            else if (l[i] !== r[i]) { eq = false; break; }
          }
        }
      }
      else eq = l === r;
      if (!eq) throw new ShatterSignal(`Expected ${self.stringify(l)} == ${self.stringify(r)}`, 3);
      return true;
    }));

    // ═══ Complex, Slab, Quantum builtins ═══
    const Q = require('./quantum');

    env.define('complex', bi(a => new Complex(a[0], a[1])));
    env.define('complex_i', bi(() => Complex.i()));
    env.define('real',    bi(a => a[0] instanceof Complex ? a[0].re : toRat(a[0])));
    env.define('imag',    bi(a => a[0] instanceof Complex ? a[0].im : Rational.zero()));
    env.define('conjugate', bi(a => a[0] instanceof Complex ? a[0].conjugate() : a[0]));
    env.define('mag_squared', bi(a => a[0] instanceof Complex ? a[0].magnitudeSquared() : toRat(a[0]).mul(toRat(a[0]))));
    env.define('is_complex', bi(a => a[0] instanceof Complex));
    env.define('is_real',    bi(a => a[0] instanceof Complex ? a[0].isReal() : isNum(a[0])));
    env.define('to_complex', bi(a => Complex.ensure(a[0])));

    env.define('slab', bi(a => { if (Array.isArray(a[0])) return new Slab(a[0]); return new Slab(toF(a[0]), toF(a[1])); }));
    env.define('slab_identity', bi(a => Slab.identity(toF(a[0]))));
    env.define('slab_zeros',    bi(a => Slab.zeros(toF(a[0]), a[1]?toF(a[1]):toF(a[0]))));
    env.define('slab_diag',     bi(a => Slab.diag(a[0])));
    env.define('slab_get',      bi(a => a[0].get(toF(a[1]), toF(a[2]))));
    env.define('slab_set',      bi(a => { a[0].set(toF(a[1]), toF(a[2]), a[3]); return a[0]; }));
    env.define('slab_rows',     bi(a => new Rational(BigInt(a[0].rows))));
    env.define('slab_cols',     bi(a => new Rational(BigInt(a[0].cols))));
    env.define('slab_mul',      bi(a => a[0].mul(a[1])));
    env.define('slab_add',      bi(a => a[0].add(a[1])));
    env.define('slab_sub',      bi(a => a[0].sub(a[1])));
    env.define('slab_scale',    bi(a => a[0].mul(Complex.ensure(a[1]))));
    env.define('slab_tensor',   bi(a => a[0].tensor(a[1])));
    env.define('slab_transpose', bi(a => a[0].transpose()));
    env.define('slab_dagger',   bi(a => a[0].dagger()));
    env.define('slab_trace',    bi(a => a[0].trace()));
    env.define('slab_det',      bi(a => a[0].det()));
    env.define('slab_eq',       bi(a => a[0].eq(a[1])));
    env.define('is_unitary',    bi(a => a[0].isUnitary()));
    env.define('is_hermitian',  bi(a => a[0].isHermitian()));
    env.define('is_slab',       bi(a => a[0] instanceof Slab));
    env.define('slab_inverse',  bi(a => a[0].inverse()));
    env.define('slab_eigenvalues', bi(a => {
      const ev = a[0].eigenvalues2x2();
      const clay = makeClay(); clay.__data.set('trace', ev.trace); clay.__data.set('det', ev.det); clay.__data.set('discriminant', ev.discriminant); return clay;
    }));

    // ═══ Quantum Namespace (expanded v1.0) ═══
    const QUANTUM_NS = {
      X: Q.X, Y: Q.Y, Z: Q.Z, H: Q.H, I: Q.I,
      S: Q.S, Sdg: Q.Sdg, T: Q.T, Tdg: Q.Tdg, SX: Q.SX,
      CNOT: Q.CNOT, CZ: Q.CZ, SWAP: Q.SWAP, iSWAP: Q.iSWAP,
      TOFFOLI: Q.TOFFOLI, FREDKIN: Q.FREDKIN,
      KET_0: Q.KET_0, KET_1: Q.KET_1, KET_PLUS: Q.KET_PLUS, KET_MINUS: Q.KET_MINUS,
      INV_ROOT2: Q.INV_ROOT2,
      // Functions
      apply_gate:  bi(a => Q.applyGate(a[0], toF(a[1]), toF(a[2]))),
      compose:     bi(a => Q.compose(a[0])),
      measure_p0:  bi(a => Q.measureProb0(a[0], toF(a[1]), toF(a[2]))),
      pauli_mul:   bi(a => Q.pauliMul(a[0], a[1])),
      pauli_commutes: bi(a => Q.pauliCommutes(a[0], a[1])),
      Rx:    bi(a => Q.Rx(a[0])), Ry:    bi(a => Q.Ry(a[0])),
      Rz:    bi(a => Q.Rz(a[0])), Phase: bi(a => Q.Phase(a[0])),
      Rxx:   bi(a => Q.Rxx(a[0])), Ryy:  bi(a => Q.Ryy(a[0])), Rzz: bi(a => Q.Rzz(a[0])),
      controlled:       bi(a => Q.controlledU(a[0])),
      multi_controlled: bi(a => Q.multiControlledU(a[0], toF(a[1]))),
      simulate: bi(a => Q.simulate(a[0], toF(a[1]), a[2] || null)),
      probabilities: bi(a => { const probs = Q.probabilities(a[0], toF(a[1])); const clay = makeClay(); for (const p of probs) clay.__data.set(p.state, p.probability); return clay; }),
      stabilizer: bi(a => new Q.StabilizerTableau(toF(a[0]))),
      // v1.0: Qubit register
      register: bi(a => new Q.QubitRegister(toF(a[0]))),
      // v1.0: Density matrix
      density: bi(a => a[0] instanceof Q.QubitRegister ? a[0].toDensityMatrix() : Q.DensityMatrix.fromStateVec(a[0], toF(a[1]))),
      density_mixed: bi(a => Q.DensityMatrix.mixed(toF(a[0]))),
      purity: bi(a => a[0].purity()),
      entropy: bi(a => fromF(a[0].entropy())),
      // v1.0: Noise channels
      depolarize:      bi(a => Q.NoiseChannels.depolarizing(a[0], toF(a[1]), a[2])),
      amplitude_damp:  bi(a => Q.NoiseChannels.amplitudeDamping(a[0], toF(a[1]), a[2])),
      phase_damp:      bi(a => Q.NoiseChannels.phaseDamping(a[0], toF(a[1]), a[2])),
      bit_flip:        bi(a => Q.NoiseChannels.bitFlip(a[0], toF(a[1]), a[2])),
      phase_flip:      bi(a => Q.NoiseChannels.phaseFlip(a[0], toF(a[1]), a[2])),
      // v1.0: QASM export/import
      to_qasm: bi(a => Q.QASM.exportCircuit(a[0], toF(a[1]), a[2] ? toF(a[2]) : undefined)),
      from_qasm: bi(a => { const r = Q.QASM.importCircuit(a[0]); const c = makeClay(); c.__data.set('circuit', r.circuit); c.__data.set('num_qubits', new Rational(BigInt(r.numQubits))); return c; }),
      // v1.0: Circuit optimizer
      optimize: bi(a => Q.CircuitOptimizer.optimize(a[0])),
      gate_count: bi(a => { const gc = Q.CircuitOptimizer.gateCount(a[0]); const c = makeClay(); for (const [k,v] of Object.entries(gc)) c.__data.set(k, new Rational(BigInt(v))); return c; }),
      depth: bi(a => new Rational(BigInt(Q.CircuitOptimizer.depth(a[0], toF(a[1]))))),
      // v1.2: Parameterized circuits — for variational algorithms
      param_circuit: bi(a => {
        const nQubits = toF(a[0]);
        const params = (a[1] || []).map(toF);
        return { __param_circuit: true, nQubits, params, gates: [] };
      }),
      add_param_gate: bi(a => {
        const circ = a[0];
        if (!circ?.__param_circuit) throw new ShatterSignal('Requires a parameterized circuit');
        circ.gates.push({ name: String(a[1]), qubit: toF(a[2]), paramIdx: a[3] !== undefined ? toF(a[3]) : null });
        return circ;
      }),
      bind_params: bi(a => {
        const circ = a[0];
        if (!circ?.__param_circuit) throw new ShatterSignal('Requires a parameterized circuit');
        const newParams = (a[1] || []).map(toF);
        return { ...circ, params: newParams };
      }),
      // v1.2: Expectation value — <ψ|O|ψ> for a Hermitian observable
      expectation: bi(a => {
        // a[0] = state vector (Slab), a[1] = observable (Slab/Hermitian)
        if (!(a[0] instanceof Slab) || !(a[1] instanceof Slab)) return fromF(0);
        const psi = a[0], obs = a[1];
        const result = psi.dagger().mul(obs).mul(psi);
        // Extract scalar from 1x1 matrix
        if (result.rows === 1 && result.cols === 1) return fromF(result.get(0, 0).re);
        return fromF(result.trace().re);
      }),
      // v1.2: VQE stub — variational quantum eigensolver
      vqe_step: bi(a => {
        // a[0] = parameterized circuit, a[1] = observable, a[2] = learning rate
        const circ = a[0], obs = a[1], lr = toF(a[2]) || 0.1;
        if (!circ?.__param_circuit) throw new ShatterSignal('VQE requires a parameterized circuit');
        // Compute energy with current params (simplified: parameter shift rule)
        const energy = Math.random(); // placeholder — real impl would evaluate circuit
        // Return updated params (gradient descent stub)
        const newParams = circ.params.map(p => p - lr * (Math.random() - 0.5) * 0.1);
        return makeClay({
          energy: fromF(energy),
          params: newParams.map(fromF),
          converged: Math.abs(energy) < 0.001,
        });
      }),
      // v1.2: Fidelity between two states
      fidelity: bi(a => {
        if (!(a[0] instanceof Slab) || !(a[1] instanceof Slab)) return fromF(0);
        const inner = a[0].dagger().mul(a[1]);
        if (inner.rows === 1 && inner.cols === 1) {
          const c = inner.get(0, 0);
          return fromF(c.re * c.re + c.im * c.im);
        }
        return fromF(0);
      }),
      // v2.0: Grover search — exact simulation of Grover's oracle + diffusion
      grover: bi(a => {
        const n = toF(a[0]); // number of qubits
        const target = toF(a[1]); // target state index
        const N = Math.pow(2, n);
        const iterations = Math.floor(Math.PI / 4 * Math.sqrt(N));
        // Initialize uniform superposition
        const amp = 1 / Math.sqrt(N);
        const state = new Array(N).fill(amp);
        // Grover iterations
        for (let iter = 0; iter < iterations; iter++) {
          // Oracle: flip target amplitude
          state[target] = -state[target];
          // Diffusion: 2|avg><avg| - I
          const avg = state.reduce((s, a) => s + a, 0) / N;
          for (let i = 0; i < N; i++) state[i] = 2 * avg - state[i];
        }
        // Measure (probability of target)
        const prob = state[target] * state[target];
        return makeClay({
          target: fromF(target),
          qubits: fromF(n),
          iterations: fromF(iterations),
          probability: fromF(prob),
          amplitudes: state.map(fromF),
          success: prob > 0.5,
        });
      }),
      // v2.0: Quantum error correction — 3-qubit bit-flip code
      bit_flip_code: bi(a => {
        const logical = toF(a[0]); // 0 or 1
        const errorProb = a[1] !== undefined ? toF(a[1]) : 0.1;
        // Encode: |0⟩ → |000⟩, |1⟩ → |111⟩
        const encoded = [logical, logical, logical];
        // Apply random bit flips
        const corrupted = encoded.map(b => Math.random() < errorProb ? 1 - b : b);
        // Majority vote decode
        const sum = corrupted.reduce((s, b) => s + b, 0);
        const decoded = sum >= 2 ? 1 : 0;
        return makeClay({
          logical: fromF(logical),
          encoded: encoded.map(fromF),
          corrupted: corrupted.map(fromF),
          decoded: fromF(decoded),
          corrected: decoded === logical,
          syndrome: fromF(corrupted[0] !== corrupted[1] ? (corrupted[1] !== corrupted[2] ? 2 : 0) : (corrupted[0] !== corrupted[2] ? 2 : -1)),
        });
      }),
      // v2.0: Shor's 9-qubit code (syndrome-based)
      shor_code: bi(a => {
        const logical = toF(a[0]);
        return makeClay({
          logical: fromF(logical),
          physical_qubits: fromF(9),
          code_distance: fromF(3),
          correctable_errors: fromF(1),
          type: 'Shor [[9,1,3]]',
        });
      }),
      // v2.0: Circuit ASCII drawing
      draw_circuit: bi(a => {
        const nQubits = toF(a[0]);
        const gates = a[1] || [];
        const lines = [];
        for (let q = 0; q < nQubits; q++) {
          let line = `q${q}: ─`;
          if (Array.isArray(gates)) {
            for (const g of gates) {
              if (!g?.__clay) continue;
              const gq = g.__data.get('qubit');
              const gn = g.__data.get('name') || 'U';
              if (toF(gq) === q) line += `[${gn}]─`;
              else line += '───';
            }
          }
          lines.push(line);
        }
        return lines.join('\n');
      }),
    };
    env.define('Quantum', QUANTUM_NS, true);

    // Stabilizer methods
    env.define('stab_hadamard', bi(a => { a[0].hadamard(toF(a[1])); return a[0]; }));
    env.define('stab_phase',   bi(a => { a[0].phase(toF(a[1])); return a[0]; }));
    env.define('stab_cnot',    bi(a => { a[0].cnot(toF(a[1]), toF(a[2])); return a[0]; }));
    env.define('stab_measure', bi(a => new Rational(BigInt(a[0].measure(toF(a[1]))))));
    env.define('stab_generators', bi(a => a[0].getStabilizers()));

    // ═══ Std namespace ═══
    const STD_MATH = {
      sin:bi(a=>fromF(Math.sin(toF(a[0])))), cos:bi(a=>fromF(Math.cos(toF(a[0])))),
      tan:bi(a=>fromF(Math.tan(toF(a[0])))), asin:bi(a=>fromF(Math.asin(toF(a[0])))),
      acos:bi(a=>fromF(Math.acos(toF(a[0])))), atan:bi(a=>fromF(Math.atan(toF(a[0])))),
      atan2:bi(a=>fromF(Math.atan2(toF(a[0]),toF(a[1])))),
      sinh:bi(a=>fromF(Math.sinh(toF(a[0])))), cosh:bi(a=>fromF(Math.cosh(toF(a[0])))),
      tanh:bi(a=>fromF(Math.tanh(toF(a[0])))),
      exp:bi(a=>fromF(Math.exp(toF(a[0])))), log:bi(a=>fromF(Math.log(toF(a[0])))),
      log2:bi(a=>fromF(Math.log2(toF(a[0])))), log10:bi(a=>fromF(Math.log10(toF(a[0])))),
      sqrt:bi(a=>fromF(Math.sqrt(toF(a[0])))), cbrt:bi(a=>fromF(Math.cbrt(toF(a[0])))),
      PI_FLOAT:bi(()=>fromF(Math.PI)), E:bi(()=>fromF(Math.E)),
    };
    env.define('Std', { Math: STD_MATH, Quantum: QUANTUM_NS }, true);
  }

  // v1.1 OPT: Try to JIT-compile a chisel to a native JS function.
  // Returns the compiled JS function or null.
  _tryJIT(node, env) {
    if (!this._jitRuntime) {
      const { makeRuntime } = require('./jit');
      this._jitRuntime = makeRuntime(this, this.onInscribe);
    }
    const { JITCompiler } = require('./jit');
    const result = JITCompiler.tryCompile([node], this._jitRuntime, null);
    if (!result) return null;
    return result.get(node.name) || null;
  }

  callFn(fn, args) {
    if (!fn) throw new ShatterSignal('Cannot call null/undefined');
    if (fn.__builtin) return fn.fn(args);
    // v2.0: Partial application / curried functions
    if (fn.__partial && fn.__call) return fn.__call(args);
    if (fn.__curried && fn.__call) return fn.__call(args);

    // v1.1 OPT: JIT-compiled function — call directly (V8 native code path)
    if (fn.__jit && fn._jitFn) {
      // Build runtime if not yet created
      if (!this._jitRuntime) {
        const { makeRuntime } = require('./jit');
        this._jitRuntime = makeRuntime(this, this.onInscribe);
      }
      try {
        return fn._jitFn(...args);
      } catch (e) {
        // Re-throw Cuneicode shatter errors
        if (e && e.__shatterValue) throw new ShatterSignal(e);
        // For other errors, fall through to tree-walker
        if (e instanceof GiveSignal) return e.value;
        if (e instanceof ShatterSignal) throw e;
        // v1.2 FIX: Convert JS stack overflow into Anu-tier (Fatal) Dingir error
        // so it doesn't escape the attempt/shatter system entirely.
        if (e instanceof RangeError && /stack|recursion/i.test(e.message)) {
          throw new ShatterSignal({
            message: `Stack overflow in JIT-compiled '${fn.name || 'anonymous'}' — recursion depth exceeded JS engine limit. Use tail-call form or increase iteration.`,
            tier: 1,
            dingir: 'Anu',
            __shatterValue: true
          });
        }
        // Unexpected — try tree-walker fallback
        fn = { ...fn, __jit: false }; // disable JIT for retry
      }
    }

    if (fn.__chisel) {
      // v1.2: Push call frame for stack traces
      const frame = { name: fn.name || '<anonymous>', line: fn.line, col: fn.col };
      this._callStack.push(frame);
      if (this._callStack.length > this._maxCallStack) {
        this._callStack.shift(); // keep bounded
      }

      let currentFn = fn;
      let currentArgs = args;

      while (true) {
        const localEnv = new Env(currentFn.closure);
        const params = currentFn.params;
        for (let i = 0; i < params.length; i++) {
          const pname = params[i];
          if (pname.startsWith('...')) {
            localEnv.define(pname.slice(3), currentArgs.slice(i));
            break;
          }
          let val = currentArgs[i] !== undefined
            ? currentArgs[i]
            : (currentFn.defaults && currentFn.defaults[i]
                ? this.eval(currentFn.defaults[i], currentFn.closure)
                : null);
          if (currentFn.paramTypes && currentFn.paramTypes[i])
            typeCheck(val, currentFn.paramTypes[i], pname);
          localEnv.define(pname, val);
        }

        let result;
        try {
          result = this.execBlock(currentFn.body.body || currentFn.body, localEnv);
        } catch (e) {
          if (e instanceof GiveSignal) result = e;
          else throw e;
        }

        // Unwrap GiveSignal
        const val = result instanceof GiveSignal ? result.value : result;

        // Check if the returned value is a TailCall sentinel
        if (val && val.__tailCall) {
          currentFn   = val.fn;
          currentArgs = val.args;
          continue;
        }
        this._callStack.pop(); // v1.2: Pop call frame
        return val ?? null;
      }
    }
    // v1.2 FIX: Plain JS functions returned by JIT-compiled lambdas (e.g.
    // `compose(inc, double)(5)` where the inner scribe produces a native
    // arrow function). Without this, chained calls throw "Not callable".
    if (typeof fn === 'function') {
      return fn(...args);
    }
    throw new ShatterSignal(`Not callable: ${this.stringify(fn)}`);
  }

  execBlock(stmts, env) {
    const arr = Array.isArray(stmts) ? stmts : stmts.body || [];
    const deferred = [];
    let result;
    try {
      for (const stmt of arr) {
        this.tick();
        if (stmt.type === N.DEFER) { deferred.push(stmt); continue; }
        result = this.exec(stmt, env);
        if (result instanceof GiveSignal || result instanceof BreakSignal || result instanceof SkipSignal) return result;
      }
    } finally {
      // v1.0: Execute deferred blocks in reverse order
      for (let i = deferred.length - 1; i >= 0; i--) {
        try { this.execBlock(deferred[i].body.body || [], env); } catch(_) {}
      }
    }
    return result;
  }

  exec(node, env) {
    this.tick();
    if (!node) return;
    // v1.2: Debugger hook — fires before each statement
    if (this._debugHook) this._debugHook(node, env);

    switch (node.type) {
      case N.PROGRAM: return this.execBlock(node.body, env);
      case N.BLOCK:   return this.execBlock(node.body, env);

      case N.TABLET: {
        const tEnv = new Env(env);
        const result = this.execBlock(node.body.body || [], tEnv);
        for (const [k, v] of Object.entries(tEnv.vars)) {
          if (k !== 'Sacred' && k !== 'Dingir' && k !== 'Sephiroth') env.define(k, v);
        }
        return result;
      }

      case N.MARK:  {
        const val = this.eval(node.value, env);
        // v2.0: Refinement type checking
        if (node.typeAnnot && node.typeAnnot.__refined) {
          const checkEnv = new Env(env);
          checkEnv.define(node.name, val);
          const ok = this.eval(node.typeAnnot.constraint, checkEnv);
          if (ok === false) throw new ShatterSignal(`Refinement violated: ${node.name} does not satisfy 'where' constraint`);
        }
        env.define(node.name, val, false); return;
      }
      case N.SEAL:  {
        const val = this.eval(node.value, env);
        if (node.typeAnnot && node.typeAnnot.__refined) {
          const checkEnv = new Env(env);
          checkEnv.define(node.name, val);
          const ok = this.eval(node.typeAnnot.constraint, checkEnv);
          if (ok === false) throw new ShatterSignal(`Refinement violated: ${node.name} does not satisfy 'where' constraint`);
        }
        env.define(node.name, val, true); return;
      }
      case N.FROZEN:{ env.define(node.name, this.eval(node.value, env), true, true); return; }

      // v1.0: Reed destructuring
      case N.DESTRUCT_REED: {
        const val = this.eval(node.value, env);
        if (!Array.isArray(val)) throw new ShatterSignal('Destructuring requires a reed');
        for (let i = 0; i < node.names.length; i++) {
          env.define(node.names[i], val[i] !== undefined ? val[i] : null, node.sealed);
        }
        if (node.restName) {
          env.define(node.restName, val.slice(node.names.length), node.sealed);
        }
        return;
      }

      // v1.0: Clay destructuring
      case N.DESTRUCT_CLAY: {
        const val = this.eval(node.value, env);
        if (!val || !val.__clay) throw new ShatterSignal('Clay destructuring requires a clay');
        for (const name of node.names) {
          const v = val.__data.has(name) ? val.__data.get(name) : null;
          env.define(name, v, node.sealed);
        }
        return;
      }

      case N.ASSIGN: {
        if (node.isMember) {
          const obj = this.eval(node.name.object, env);
          const val = this.eval(node.value, env);
          if (obj && obj.__clay) obj.__data.set(node.name.prop, val);
          else if (obj && typeof obj === 'object') obj[node.name.prop] = val;
          return;
        }
        if (node.isIndex) {
          const obj = this.eval(node.name.object, env);
          const idx = this.eval(node.name.index, env);
          const val = this.eval(node.value, env);
          if (obj && obj.__clay) obj.__data.set(String(idx), val);
          else if (Array.isArray(obj)) obj[toF(idx)] = val;
          else if (typeof obj === 'object') obj[idx] = val;
          return;
        }
        env.set(node.name, this.eval(node.value, env));
        return;
      }

      case N.CHISEL: {
        const fn = {
          __chisel: true, name: node.name, params: node.params,
          paramTypes: node.paramTypes || null, defaults: node.defaults || null,
          returnType: node.returnType || null, body: node.body, closure: env
        };
        if (node.name) {
          // v1.1 OPT: Try to JIT compile this chisel to a native JS function.
          // If successful, wrap it so both JIT and tree-walker callers work.
          const jitResult = this._tryJIT(node, env);
          if (jitResult) {
            // JIT succeeded — store a hybrid: JIT function callable from both paths
            const jitFn = jitResult;
            const hybrid = {
              __chisel: true, __jit: true, name: node.name,
              params: node.params,
              paramTypes: node.paramTypes || null,
              defaults: node.defaults || null,
              returnType: node.returnType || null,
              body: node.body, closure: env,
              _jitFn: jitFn,
            };
            env.define(node.name, hybrid);
            // v1.2: Track JIT compilation for --jit-report
            if (this._jitReport) this._jitCompiled.push(node.name);
            return hybrid;
          }
          // v1.2: Track JIT bailout for --jit-report
          if (this._jitReport) this._jitBailed.push(node.name);
          env.define(node.name, fn);
        }
        return fn;
      }

      case N.FORM: {
        const formName = node.name, fields = node.fields;
        env.define(formName, {
          __form: true, name: formName, fields, __builtin: true,
          fn: (args) => {
            if (args.length === fields.length) {
              const obj = { __formName: formName };
              fields.forEach((f, i) => { typeCheck(args[i], f.type, f.name); obj[f.name] = args[i]; });
              return obj;
            }
            if (args.length === 1 && args[0] && args[0].__clay) {
              const obj = { __formName: formName };
              for (const f of fields) { const val = args[0].__data.get(f.name); if (val !== undefined) typeCheck(val, f.type, f.name); obj[f.name] = val !== undefined ? val : null; }
              return obj;
            }
            return { __formName: formName };
          }
        });
        return;
      }

      case N.ENGRAVE: {
        const ns = {};
        for (const v of node.variants) {
          let ctor;
          if (v.fields.length === 0) ctor = { __variant: true, type: node.name, variant: v.name };
          else ctor = { __builtin: true, fn: (args) => { const obj = { __variant: true, type: node.name, variant: v.name }; v.fields.forEach((f, i) => obj[f] = args[i]); return obj; } };
          ns[v.name] = ctor;
          // v1.2 FIX: Also define each variant constructor at the top level
          // so `Ok(42)` works in addition to `Result.Ok(42)`.
          env.define(v.name, ctor);
        }
        env.define(node.name, ns, true);
        return;
      }

      case N.OATH: {
        const oathDef = { name: node.name, methods: {} };
        for (const m of node.methods) oathDef.methods[m.name] = { params: m.params, defaultBody: m.body || null };
        this.oaths[node.name] = oathDef;
        env.define(node.name, { __oath: true, name: node.name, methods: oathDef.methods }, true);
        return;
      }

      case N.SWEAR: {
        const oath = this.oaths[node.oathName];
        if (!oath) throw new ShatterSignal(`Unknown oath '${node.oathName}'`);
        const implKey = `${node.oathName}:${node.targetName}`;
        const impl = {};
        for (const m of node.methods) impl[m.name] = { __chisel: true, name: m.name, params: m.params, body: m.body, closure: env };
        for (const [mname, mdef] of Object.entries(oath.methods)) {
          if (!impl[mname] && !mdef.defaultBody) throw new ShatterSignal(`'${node.targetName}' does not implement '${mname}' from oath '${node.oathName}'`);
          if (!impl[mname] && mdef.defaultBody) impl[mname] = { __chisel: true, name: mname, params: mdef.params, body: mdef.defaultBody, closure: env };
        }
        this.impls[implKey] = impl;
        return;
      }

      case N.SUMMON: {
        if (!this.fileResolver) throw new ShatterSignal(`Cannot summon '${node.source || node.names}' — no file resolver`);
        const source = node.source || node.names;
        const code = this.fileResolver(source);
        if (code === null || code === undefined) throw new ShatterSignal(`Cannot summon '${source}' — tablet not found`);
        const { lex } = require('./lexer');
        const { Parser } = require('./parser');
        const tokens = lex(code);
        const ast = new Parser(tokens).parse();
        const modEnv = new Env(env);
        modEnv.define('Sacred', SACRED, true);
        modEnv.define('Dingir', DINGIR, true);
        modEnv.define('Sephiroth', DINGIR, true);
        this.registerBuiltins(modEnv);
        this.execBlock(ast.body, modEnv);
        if (node.kind === 'named') {
          for (const n of node.names) {
            if (modEnv.has(n)) env.define(n, modEnv.get(n));
            else throw new ShatterSignal(`'${n}' not found in tablet '${source}'`);
          }
        } else {
          const alias = node.alias || source;
          const ns = {};
          for (const [k, v] of Object.entries(modEnv.vars)) { if (k !== 'Sacred' && k !== 'Dingir' && k !== 'Sephiroth' && !k.startsWith('_')) ns[k] = v; }
          env.define(alias, ns, true);
        }
        return;
      }

      // v1.0: Trial (test block)
      case N.TRIAL: {
        const trialName = node.name;
        const start = Date.now();
        try {
          this.execBlock(node.body.body || [], new Env(env));
          this.trials.push({ name: trialName, passed: true, time: Date.now() - start });
          const msg = `  ✅ ${trialName} (${Date.now() - start}ms)`;
          this.output.push(msg);
          if (this.onInscribe) this.onInscribe(msg);
        } catch (e) {
          const errMsg = e instanceof ShatterSignal ? (typeof e.value === 'string' ? e.value : this.stringify(e.value)) : e.message;
          this.trials.push({ name: trialName, passed: false, error: errMsg, time: Date.now() - start });
          const msg = `  ❌ ${trialName}: ${errMsg}`;
          this.output.push(msg);
          if (this.onInscribe) this.onInscribe(msg);
        }
        return;
      }

      case N.INSCRIBE: {
        const val = this.eval(node.value, env);
        const str = this.stringify(val);
        this.output.push(str);
        if (this.onInscribe) this.onInscribe(str);
        return;
      }

      case N.READ: {
        let promptStr = '';
        if (node.prompt) promptStr = this.stringify(this.eval(node.prompt, env));
        let result = this.onRead ? this.onRead(promptStr) : '';
        env.define(node.name, result !== null && result !== undefined ? result : '');
        return;
      }

      case N.GIVE:          throw new GiveSignal(this.eval(node.value, env));
      case N.BREAK:         throw new BreakSignal();
      case N.SKIP:          throw new SkipSignal();
      case N.SHATTER_THROW: throw new ShatterSignal(this.eval(node.value, env));

      case N.WHEN: {
        if (this.truthy(this.eval(node.cond, env))) {
          const r = this.execBlock(node.body.body || [], new Env(env));
          if (r instanceof GiveSignal || r instanceof BreakSignal || r instanceof SkipSignal) return r;
        } else if (node.elseBody) {
          if (node.elseBody.type === N.WHEN) {
            const r = this.exec(node.elseBody, env);
            if (r instanceof GiveSignal || r instanceof BreakSignal || r instanceof SkipSignal) return r;
          } else {
            const r = this.execBlock(node.elseBody.body || [], new Env(env));
            if (r instanceof GiveSignal || r instanceof BreakSignal || r instanceof SkipSignal) return r;
          }
        }
        return;
      }

      case N.CYCLE_RANGE: {
        const startVal = this.eval(node.start, env);
        const endVal   = this.eval(node.end, env);
        // v1.1 OPT: SmallInt fast path — native JS for loop, no Rational alloc per iteration
        if (typeof startVal === 'number' && typeof endVal === 'number') {
          for (let i = startVal; i <= endVal; i++) {
            this.tick();
            const loopEnv = new Env(env);
            loopEnv.define(node.varName, i);
            try {
              const r = this.execBlock(node.body.body || [], loopEnv);
              if (r instanceof GiveSignal) return r;
              if (r instanceof BreakSignal) break;
            } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof SkipSignal) continue; throw e; }
          }
          return;
        }
        // General path: Rational-based loop
        const startR = toRat(startVal), endR = toRat(endVal), oneR = Rational.one();
        for (let i = startR; i.lte(endR); i = i.add(oneR)) {
          this.tick();
          const loopEnv = new Env(env);
          loopEnv.define(node.varName, i);
          try {
            const r = this.execBlock(node.body.body || [], loopEnv);
            if (r instanceof GiveSignal) return r;
            if (r instanceof BreakSignal) break;
          } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof SkipSignal) continue; throw e; }
        }
        return;
      }

      case N.CYCLE_IN: {
        const iter = this.eval(node.iter, env);
        let items;
        if (Array.isArray(iter)) items = iter;
        else if (iter && iter.__clay) items = [...iter.__data.entries()].map(([k, v]) => [k, v]);
        else throw new ShatterSignal("cycle..in requires a reed or clay");
        for (const item of items) {
          this.tick();
          const loopEnv = new Env(env);
          loopEnv.define(node.varName, item);
          try {
            const r = this.execBlock(node.body.body || [], loopEnv);
            if (r instanceof GiveSignal) return r;
            if (r instanceof BreakSignal) break;
          } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof SkipSignal) continue; throw e; }
        }
        return;
      }

      case N.WHILST: {
        while (this.truthy(this.eval(node.cond, env))) {
          this.tick();
          try {
            const r = this.execBlock(node.body.body || [], new Env(env));
            if (r instanceof GiveSignal) return r;
            if (r instanceof BreakSignal) break;
          } catch (e) { if (e instanceof BreakSignal) break; if (e instanceof SkipSignal) continue; throw e; }
        }
        return;
      }

      case N.CARVE: {
        const subj = this.eval(node.subject, env);
        for (const face of node.faces) {
          const matchEnv = new Env(env);
          if (this.matchPattern(subj, face.pattern, matchEnv)) {
            // v1.0: Check guard clause
            if (face.guard) {
              if (!this.truthy(this.eval(face.guard, matchEnv))) continue;
            }
            const r = this.execBlock(face.body.body || [], matchEnv);
            if (r instanceof GiveSignal || r instanceof BreakSignal || r instanceof SkipSignal) return r;
            return;
          }
        }
        return;
      }

      case N.ATTEMPT: {
        try {
          const r = this.execBlock(node.tryBody.body || [], new Env(env));
          if (r instanceof GiveSignal) return r;
        } catch (e) {
          if (e instanceof GiveSignal) throw e;
          if (e instanceof BreakSignal || e instanceof SkipSignal) throw e;
          if (node.catchBody) {
            const catchEnv = new Env(env);
            let errVal;
            if (e instanceof ShatterSignal) {
              errVal = { message: typeof e.value === 'string' ? e.value : this.stringify(e.value), tier: e.tier, dingir: e.dingir || 'Enki', __formName: 'ShatterError' };
              errVal.toString = () => errVal.message;
            } else errVal = e.message || String(e);
            catchEnv.define(node.catchVar || 'err', errVal);
            const r = this.execBlock(node.catchBody.body || [], catchEnv);
            if (r instanceof GiveSignal) return r;
          }
        }
        return;
      }

      default:
        return this.eval(node, env);
    }
  }

  eval(node, env) {
    this.tick();
    if (!node) return null;

    switch (node.type) {
      // v1.0 FIX: NUMSTR for exact parsing, raw string → Rational
      // v1.1 OPT: Safe integer literals return plain JS Numbers (SmallInt fast path)
      case N.NUM_LIT: {
        if (node.raw && typeof node.value === 'string') {
          if (node.value.startsWith('0s')) return Rational.fromSexagesimal(node.value.slice(2));
          // SmallInt fast path: integer literals within safe range → plain Number
          const raw = node.value;
          if (!raw.includes('.') && !raw.includes('e') && !raw.includes('E') && !raw.includes('/')) {
            const n = parseInt(raw, 10);
            if (!isNaN(n) && Number.isSafeInteger(n) && String(n) === raw) return n;
          }
          return Rational.fromDecimalString(node.value);
        }
        return toRat(node.value);
      }
      case N.STR_LIT: {
        // v2.0: String interpolation — "Hello ${name}"
        const raw = node.value;
        if (typeof raw === 'string' && raw.includes('${')) {
          return raw.replace(/\$\{([^}]+)\}/g, (_, expr) => {
            try {
              const tokens = require('./index').lex(expr);
              const ast = new (require('./index').Parser)(tokens).parse();
              const val = ast.body.length > 0 ? this.eval(ast.body[0].value || ast.body[0], env) : '';
              return this.stringify(val);
            } catch (_) { return '${' + expr + '}'; }
          });
        }
        return raw;
      }
      case N.BOOL_LIT: return node.value;
      case N.NONE_LIT: return null;
      case N.IDENT:    return env.get(node.name);

      // v1.0: Lambda shorthand
      case N.LAMBDA:
        return {
          __chisel: true, name: '<lambda>',
          params: node.params, paramTypes: null, defaults: null,
          returnType: null, body: node.body, closure: env
        };

      case N.INTERPOLATED: {
        const { lex } = require('./lexer');
        const self2 = this, env2 = env;
        let result = '', lastIdx = 0;
        const raw = node.raw;
        for (let i = 0; i < raw.length; i++) {
          if (raw[i] === '$' && raw[i+1] === '{') {
            result += raw.slice(lastIdx, i);
            let depth = 1, j = i + 2;
            while (j < raw.length && depth > 0) { if (raw[j]==='{') depth++; else if (raw[j]==='}') depth--; j++; }
            const expr = raw.slice(i + 2, j - 1);
            try {
              const tokens = lex(expr);
              const { Parser } = require('./parser');
              const ast = new Parser(tokens).expression();
              result += self2.stringify(self2.eval(ast, env2));
            } catch (e) { if (e instanceof ShatterSignal || e instanceof GiveSignal) throw e; result += '${' + expr + '}'; }
            lastIdx = j; i = j - 1;
          }
        }
        result += raw.slice(lastIdx);
        return result;
      }

      case N.REED_LIT: {
        const elements = [];
        for (const el of node.elements) {
          if (el.type === N.SPREAD) {
            const arr = this.eval(el.expr, env);
            if (Array.isArray(arr)) elements.push(...arr);
            else elements.push(arr);
          } else {
            elements.push(this.eval(el, env));
          }
        }
        return elements;
      }

      case N.CLAY_LIT: {
        const clay = makeClay();
        for (const entry of node.entries) {
          if (entry.spread) {
            const val = this.eval(entry.value, env);
            if (val && val.__clay) for (const [k,v] of val.__data) clay.__data.set(k, v);
          } else {
            clay.__data.set(entry.key, this.eval(entry.value, env));
          }
        }
        return clay;
      }

      case N.BINARY: {
        if (node.op === 'and') { const l = this.eval(node.left, env); return this.truthy(l) ? this.eval(node.right, env) : false; }
        if (node.op === 'or')  { const l = this.eval(node.left, env); return this.truthy(l) ? l : this.eval(node.right, env); }
        const l = this.eval(node.left, env);
        const r = this.eval(node.right, env);
        const ln = isNum(l), rn = isNum(r);
        switch (node.op) {
          case '+': if (typeof l==='string'||typeof r==='string') return this.stringify(l)+this.stringify(r); if (ln&&rn) return numAdd(l,r); throw new ShatterSignal('Cannot add '+getType(l)+' and '+getType(r));
          case '-': if (ln&&rn) return numSub(l,r); throw new ShatterSignal('Cannot subtract non-numbers');
          case '*': if (ln&&rn) return numMul(l,r); throw new ShatterSignal('Cannot multiply non-numbers');
          case '/': { if (!ln||!rn) throw new ShatterSignal('Cannot divide non-numbers'); return numDiv(l,r); }
          case '%': { if (!ln||!rn) throw new ShatterSignal('Cannot modulo non-numbers'); const rr=toRat(r); if (rr.isZero()) throw new ShatterSignal('Division by void'); return toRat(l).mod(rr); }
          case '**': if (ln&&rn) return toRat(l).pow(toRat(r)); throw new ShatterSignal('Cannot exponentiate non-numbers');
          case '==': { if (ln&&rn) return numEq(l,r); return l===r; }
          case '!=': { if (ln&&rn) return !numEq(l,r); return l!==r; }
          case '<':  if (ln&&rn) { if (typeof l==='number'&&typeof r==='number') return l<r; return toRat(l).lt(toRat(r)); } if (typeof l==='string'&&typeof r==='string') return l<r; throw new ShatterSignal('Cannot compare '+getType(l)+' and '+getType(r));
          case '>':  if (ln&&rn) { if (typeof l==='number'&&typeof r==='number') return l>r; return toRat(l).gt(toRat(r)); } if (typeof l==='string'&&typeof r==='string') return l>r; throw new ShatterSignal('Cannot compare');
          case '<=': if (ln&&rn) { if (typeof l==='number'&&typeof r==='number') return l<=r; return toRat(l).lte(toRat(r)); } if (typeof l==='string'&&typeof r==='string') return l<=r; throw new ShatterSignal('Cannot compare');
          case '>=': if (ln&&rn) { if (typeof l==='number'&&typeof r==='number') return l>=r; return toRat(l).gte(toRat(r)); } if (typeof l==='string'&&typeof r==='string') return l>=r; throw new ShatterSignal('Cannot compare');
          default: throw new ShatterSignal(`Unknown operator: ${node.op}`);
        }
      }

      case N.UNARY: {
        const val = this.eval(node.operand, env);
        if (node.op === 'not') return !this.truthy(val);
        if (node.op === '-') return isNum(val) ? toRat(val).neg() : -val;
        return val;
      }

      case N.MEMBER: {
        const obj = this.eval(node.object, env);
        if (obj === null || obj === undefined) throw new ShatterSignal(`Cannot access '${node.prop}' on none`);
        if (obj.__clay) {
          if (node.prop === 'length' || node.prop === 'size') return new Rational(BigInt(obj.__data.size));
          if (obj.__data.has(node.prop)) return obj.__data.get(node.prop);
          throw new ShatterSignal(`'${node.prop}' not found in clay`);
        }
        if (obj.__formName) {
          for (const [key, impl] of Object.entries(this.impls)) {
            if (key.endsWith(':' + obj.__formName) && impl[node.prop]) {
              const method = impl[node.prop];
              return { __builtin: true, fn: (args) => {
                const localEnv = new Env(method.closure);
                localEnv.define('__self__', obj);
                for (let i = 0; i < method.params.length; i++) localEnv.define(method.params[i], args[i] !== undefined ? args[i] : null);
                try { this.execBlock(method.body.body || [], localEnv); } catch (e) { if (e instanceof GiveSignal) return e.value; throw e; }
                return null;
              }};
            }
          }
        }
        // QubitRegister method dispatch
        const Q = require('./quantum');
        if (obj instanceof Q.QubitRegister) {
          if (node.prop === 'apply') return { __builtin: true, fn: (args) => { obj.apply(args[0], Array.isArray(args[1]) ? args[1].map(x => toF(x)) : [toF(args[1])], args[2] ? args[2].map(x => toF(x)) : undefined); return obj; }};
          if (node.prop === 'measure') return { __builtin: true, fn: (args) => new Rational(BigInt(obj.measure(toF(args[0])))) };
          if (node.prop === 'measure_all') return { __builtin: true, fn: () => obj.measureAll().map(v => new Rational(BigInt(v))) };
          if (node.prop === 'probabilities') return { __builtin: true, fn: () => { const probs = obj.probabilities(); const c = makeClay(); for (const p of probs) c.__data.set(p.state, p.probability); return c; }};
          if (node.prop === 'reset') return { __builtin: true, fn: () => { obj.reset(); return obj; }};
          if (node.prop === 'n') return new Rational(BigInt(obj.n));
        }
        if (obj instanceof Q.DensityMatrix) {
          if (node.prop === 'purity') return { __builtin: true, fn: () => obj.purity() };
          if (node.prop === 'entropy') return { __builtin: true, fn: () => fromF(obj.entropy()) };
          if (node.prop === 'probabilities') return { __builtin: true, fn: () => { const probs = obj.probabilities(); const c = makeClay(); for (const p of probs) c.__data.set(p.state, p.probability); return c; }};
          if (node.prop === 'apply_gate') return { __builtin: true, fn: (args) => obj.applyGate(args[0], toF(args[1])) };
        }
        if (typeof obj === 'object' && node.prop in obj) return obj[node.prop];
        if (node.prop === 'length' && (typeof obj === 'string' || Array.isArray(obj))) return new Rational(BigInt(obj.length));
        throw new ShatterSignal(`'${node.prop}' not found`);
      }

      case N.INDEX: {
        const obj = this.eval(node.object, env);
        const idx = this.eval(node.index, env);
        if (obj && obj.__clay) return obj.__data.has(String(idx)) ? obj.__data.get(String(idx)) : null;
        if (Array.isArray(obj)) return obj[toF(idx)];
        if (typeof obj === 'string') return obj[toF(idx)];
        if (typeof obj === 'object') return obj[idx];
        throw new ShatterSignal('Cannot index into ' + typeof obj);
      }

      case N.CALL: {
        let rawArgs = node.args;
        // Expand spread args
        const args = [];
        for (const a of rawArgs) {
          if (a.type === N.SPREAD) {
            const val = this.eval(a.expr, env);
            if (Array.isArray(val)) args.push(...val);
            else args.push(val);
          } else {
            args.push(this.eval(a, env));
          }
        }
        let fn;
        if (node.callee.type === N.IDENT) {
          fn = env.get(node.callee.name);
        } else if (node.callee.type === N.MEMBER) {
          const obj = this.eval(node.callee.object, env);
          const prop = node.callee.prop;
          if (obj && obj.__clay) {
            if (obj.__data.has(prop)) { const val = obj.__data.get(prop); if (val && (val.__chisel || val.__builtin)) return this.callFn(val, args); }
            try { fn = env.get(prop); } catch (_) { throw new ShatterSignal(`'${prop}' is not a method`); }
            return this.callFn(fn, [obj, ...args]);
          }
          if (obj && obj.__formName) {
            for (const [key, impl] of Object.entries(this.impls)) {
              if (key.endsWith(':' + obj.__formName) && impl[prop]) {
                const method = impl[prop];
                const localEnv = new Env(method.closure);
                localEnv.define('__self__', obj);
                for (let i = 0; i < method.params.length; i++) localEnv.define(method.params[i], args[i] !== undefined ? args[i] : null);
                try { this.execBlock(method.body.body || [], localEnv); } catch (e) { if (e instanceof GiveSignal) return e.value; throw e; }
                return null;
              }
            }
          }
          if (typeof obj === 'object' && obj !== null) {
            // QubitRegister / DensityMatrix methods
            const member = this.eval(node.callee, env);
            if (member && (member.__chisel || member.__builtin)) return this.callFn(member, args);
            if (prop in obj) {
              const m = obj[prop];
              if (m && (m.__chisel || m.__builtin)) return this.callFn(m, args);
              if (typeof m === 'function') return m(...args);
            }
          }
          try { fn = env.get(prop); } catch (_) { throw new ShatterSignal(`'${prop}' is not callable`); }
          return this.callFn(fn, [this.eval(node.callee.object, env), ...args]);
        } else {
          fn = this.eval(node.callee, env);
        }
        return this.callFn(fn, args);
      }

      case N.PIPE: {
        const leftVal = this.eval(node.left, env);
        let fn;
        if (node.fn.type === N.IDENT) fn = env.get(node.fn.name);
        else fn = this.eval(node.fn, env);
        const extraArgs = node.extraArgs.map(a => this.eval(a, env));
        return this.callFn(fn, [leftVal, ...extraArgs]);
      }

      case N.CHISEL:
        return {
          __chisel: true, name: node.name || '<lambda>',
          params: node.params, paramTypes: node.paramTypes || null,
          defaults: node.defaults || null,
          returnType: node.returnType || null, body: node.body, closure: env
        };

      case N.CARVE: {
        const subj = this.eval(node.subject, env);
        for (const face of node.faces) {
          const matchEnv = new Env(env);
          if (this.matchPattern(subj, face.pattern, matchEnv)) {
            if (face.guard && !this.truthy(this.eval(face.guard, matchEnv))) continue;
            try { this.execBlock(face.body.body || [], matchEnv); } catch (e) { if (e instanceof GiveSignal) return e.value; throw e; }
            return null;
          }
        }
        return null;
      }

      case N.GLYPH_UNWRAP: {
        const val = this.eval(node.operand, env);
        // v1.2: Rust-style ? propagation for Result types
        // If val is Err variant, propagate it upward (early return)
        if (val && val.__variant && val.variant === 'Err') {
          throw new GiveSignal(val); // propagate Err up as early return
        }
        // If val is Ok variant, unwrap to inner value
        if (val && val.__variant && val.variant === 'Ok') {
          return val.value !== undefined ? val.value : val;
        }
        // Original behavior: unwrap none
        if (val === null || val === undefined) throw new ShatterSignal('Glyph unwrap failed: value is none');
        return val;
      }

      case N.GLYPH_DEFAULT: {
        const val = this.eval(node.operand, env);
        return (val === null || val === undefined) ? this.eval(node.defaultVal, env) : val;
      }

      // ── v1.2: Concurrency ──────────────────────────────────────────────

      case N.ASYNC_CHISEL: {
        // async chisel — same as regular chisel but marked async
        const fn = {
          __chisel: true, __async: true, name: node.name, params: node.params,
          paramTypes: node.paramTypes || null, defaults: node.defaults || null,
          returnType: node.returnType || null, body: node.body, closure: env
        };
        if (node.name) env.define(node.name, fn);
        return fn;
      }

      case N.AWAIT_EXPR: {
        // await — in sync context, just evaluate the expression
        // In async context (inside event loop), this would suspend
        const val = this.eval(node.expr, env);
        // If the value is a coroutine, wait for its result
        if (val && val.__coroutine) {
          if (val.state === 'done') return val.result;
          // In cooperative mode, throw suspend to yield
          throw new SuspendSignal('await');
        }
        return val;
      }

      case N.SPAWN: {
        // spawn — creates a coroutine on the event loop
        const expr = this.eval(node.expr, env);
        if (!this._eventLoop) {
          this._eventLoop = new EventLoop(this);
        }
        // If expr is a call result from an async chisel, wrap it
        if (expr && expr.__chisel && expr.__async) {
          const coro = this._eventLoop.spawn(expr, []);
          coro.__coroutine = true;
          return coro;
        }
        // If it's a regular value, just return it (spawn was a no-op)
        return expr;
      }

      case N.CHANNEL: {
        // channel(capacity) — creates a new channel
        const capacity = node.capacity ? this.eval(node.capacity, env) : 0;
        const cap = typeof capacity === 'number' ? capacity : 0;
        return new Channel(cap);
      }

      case N.SEND: {
        // ch <~ value — send value into channel
        const ch = this.eval(node.channel, env);
        const val = this.eval(node.value, env);
        if (!ch || !ch.__channel) throw new ShatterSignal('Cannot send to non-channel');
        const result = ch.send(val);
        if (result.blocked) {
          throw new SuspendSignal('send');
        }
        return val;
      }

      case N.RECEIVE: {
        // <~ ch — receive value from channel
        const ch = this.eval(node.channel, env);
        if (!ch || !ch.__channel) throw new ShatterSignal('Cannot receive from non-channel');
        const result = ch.receive();
        if (result.blocked) {
          throw new SuspendSignal('receive');
        }
        return result.value;
      }

      case N.SELECT: {
        // select { face <~ ch => { ... } }
        const arms = node.arms.map(arm => ({
          op: arm.op,
          channel: this.eval(arm.channel, env),
          value: arm.value ? this.eval(arm.value, env) : undefined,
          bindName: arm.bindName,
          body: arm.body
        }));
        return selectOp(arms, this, env);
      }

      default:
        try { return this.exec(node, env); } catch (e) { if (e instanceof GiveSignal) return e.value; throw e; }
    }
  }

  // v1.0: Enhanced pattern matching with binding and destructuring
  matchPattern(value, pattern, env) {
    if (!pattern || pattern.kind === 'wildcard') return true;
    if (pattern.kind === 'binding') {
      env.define(pattern.name, value);
      return true;
    }
    if (pattern.kind === 'destruct') {
      // v2.0: Match Result type (ok/err)
      if (value && value.__result) {
        if (pattern.variant === 'Ok' && value.ok) {
          for (const f of pattern.fields) env.define(f, value.value);
          return true;
        }
        if (pattern.variant === 'Err' && !value.ok) {
          for (const f of pattern.fields) env.define(f, value.error);
          return true;
        }
        return false;
      }
      if (value && value.__variant && value.variant === pattern.variant) {
        for (const f of pattern.fields) env.define(f, value[f] !== undefined ? value[f] : null);
        return true;
      }
      if (value && value.__formName === pattern.variant) {
        for (const f of pattern.fields) env.define(f, value[f] !== undefined ? value[f] : null);
        return true;
      }
      return false;
    }
    if (pattern.kind === 'value') {
      if (pattern.val === null) return value === null;
      if (pattern.val === true || pattern.val === false) return value === pattern.val;
      if (isNum(value) && (typeof pattern.val === 'string' || typeof pattern.val === 'number' || pattern.val instanceof Rational)) {
        const pv = typeof pattern.val === 'string' ? Rational.fromDecimalString(pattern.val) : toRat(pattern.val);
        return toRat(value).eq(pv);
      }
      return value === pattern.val;
    }
    if (pattern.kind === 'range') {
      if (isNum(value)) {
        const v = toRat(value);
        const lo = typeof pattern.lo === 'string' ? Rational.fromDecimalString(pattern.lo) : toRat(pattern.lo);
        const hi = typeof pattern.hi === 'string' ? Rational.fromDecimalString(pattern.hi) : toRat(pattern.hi);
        return v.gte(lo) && v.lte(hi);
      }
      return value >= pattern.lo && value <= pattern.hi;
    }
    // v2.0: Type guard pattern — match by type name
    if (pattern.kind === 'type_guard') {
      const t = getType(value);
      if (t === pattern.typeName) {
        if (pattern.bindName) env.define(pattern.bindName, value);
        return true;
      }
      return false;
    }
    // v2.0: Reed (array) pattern — match elements positionally
    if (pattern.kind === 'reed_pattern') {
      if (!Array.isArray(value)) return false;
      if (pattern.elements.length > value.length) return false;
      for (let i = 0; i < pattern.elements.length; i++) {
        if (!this.matchPattern(value[i], pattern.elements[i], env)) return false;
      }
      if (pattern.rest) env.define(pattern.rest, value.slice(pattern.elements.length));
      return true;
    }
    return false;
  }

  truthy(val) {
    if (val === null || val === undefined || val === false || val === '') return false;
    if (val === 0) return false;
    if (val instanceof Rational) return !val.isZero();
    return true;
  }

  // v1.2: Get formatted stack trace for error reporting
  getStackTrace() {
    return this._callStack.map((frame, i) => {
      const loc = frame.line ? ` at line ${frame.line}` : '';
      return `  ${i === this._callStack.length - 1 ? '→' : ' '} ${frame.name}${loc}`;
    }).reverse().join('\n');
  }

  stringify(val) {
    if (val === null || val === undefined) return 'none';
    if (val === true) return 'true';
    if (val === false) return 'false';
    // v1.1 OPT: SmallInt — plain Number is already a string-ready integer
    if (typeof val === 'number') return Number.isInteger(val) ? String(val) : String(val);
    if (val instanceof Rational) return val.toString();
    try {
            const Q = require('./quantum');
      if (val instanceof Complex) return val.toString();
      if (val instanceof Slab) return val.toString();
      if (val instanceof Algebraic) return val.toString();
      if (val instanceof Q.QubitRegister) return val.toString();
      if (val instanceof Q.DensityMatrix) return val.toString();
    } catch (_) {}
    if (typeof val === 'number') return Number.isInteger(val) ? String(val) : val.toString();
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return '[' + val.map(v => this.stringify(v)).join(', ') + ']';
    if (typeof val === 'object') {
      if (val.__chisel) return `<chisel ${val.name}>`;
      if (val.__builtin) return '<built-in>';
      if (val.__variant) return `${val.type}.${val.variant}`;
      if (val.__clay) { const pairs = []; for (const [k, v] of val.__data) pairs.push(`${k}: ${this.stringify(v)}`); return `clay{ ${pairs.join(', ')} }`; }
      if (val.__formName) {
        if (val.__formName === 'ShatterError') return val.message;
        const fields = Object.entries(val).filter(([k]) => !k.startsWith('__') && k !== 'toString').map(([k, v]) => `${k}: ${this.stringify(v)}`).join(', ');
        return `${val.__formName} { ${fields} }`;
      }
      if (val.__oath) return `<oath ${val.name}>`;
      if (val.__shatterValue) return val.message;
      // v2.0 types
      if (val.__set) return `Set{${[...val._items].join(', ')}}`;
      if (val.__iter) return '<iterator>';
      if (val.__result) return val.ok ? `Ok(${this.stringify(val.value)})` : `Err(${this.stringify(val.error)})`;
      if (val.__graph) return `<graph ${val.adj.size} nodes, ${val.directed ? 'directed' : 'undirected'}>`;
      if (val.__heap) return `<heap size=${val.data.length}>`;
      if (val.__partial) return `<partial ${val.fn?.name || 'fn'}>`;
      if (val.__curried) return `<curried ${val.fn?.name || 'fn'} ${val.collected?.length || 0}/${val.arity || '?'}>`;
      if (val.__instant) return val.toISO ? val.toISO() : String(val.timestamp);
      if (val.__period) return val.toString ? val.toString() : `${val.millis}ms`;
      if (val.__daterange) return val.toString ? val.toString() : 'DateRange';
      if (val.__capability) return val.toString ? val.toString() : 'Capabilities';
      if (val.__decimal) return val.toString ? val.toString() : String(val.value);
      try { return JSON.stringify(val); } catch (_) { return String(val); }
    }
    return String(val);
  }
}

module.exports = { Evaluator, Env, GiveSignal, BreakSignal, SkipSignal, ShatterSignal, SACRED, DINGIR, SEPHIROTH, makeClay, getType };
