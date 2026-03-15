'use strict';

const { Rational } = require('./rational');

/**
 * num.js — Number abstraction for Cuneicode.
 * 
 * All numbers in Cuneicode are Rational (exact p/q BigInt fractions).
 * This module provides the bridge between JS-world values and Cuneicode numerics.
 * 
 * For quantum computing: exact arithmetic means zero accumulation error
 * in gate composition, syndrome computation, and stabilizer simulation.
 * 1/3 + 1/3 + 1/3 === 1, always.
 */

// ── Coerce any value to Rational ──
function toR(v) {
  if (v instanceof Rational) return v;
  if (typeof v === 'number') return new Rational(v);
  if (typeof v === 'bigint') return new Rational(v, 1n);
  if (typeof v === 'string') {
    const n = Number(v);
    if (!isNaN(n)) return new Rational(n);
  }
  return new Rational(0n, 1n);
}

// ── Check if value is a Cuneicode number ──
function isNum(v) {
  return v instanceof Rational;
}

// ── Convert Rational to JS number (for interop with Math.*) ──
function toFloat(v) {
  if (v instanceof Rational) return v.toFloat();
  if (typeof v === 'number') return v;
  return Number(v);
}

// ── Arithmetic (all return Rational) ──
function add(a, b) { return toR(a).add(toR(b)); }
function sub(a, b) { return toR(a).sub(toR(b)); }
function mul(a, b) { return toR(a).mul(toR(b)); }
function div(a, b) {
  const br = toR(b);
  if (br.isZero()) throw new Error('Division by void');
  return toR(a).div(br);
}
function mod(a, b) {
  const br = toR(b);
  if (br.isZero()) throw new Error('Division by void');
  return toR(a).mod(br);
}
function pow(a, b) { return toR(a).pow(toR(b)); }
function neg(a) { return toR(a).neg(); }

// ── Comparison (return boolean) ──
function eq(a, b) { return toR(a).eq(toR(b)); }
function neq(a, b) { return toR(a).neq(toR(b)); }
function lt(a, b) { return toR(a).lt(toR(b)); }
function gt(a, b) { return toR(a).gt(toR(b)); }
function lte(a, b) { return toR(a).lte(toR(b)); }
function gte(a, b) { return toR(a).gte(toR(b)); }

// ── Properties ──
function isZero(a) { return toR(a).isZero(); }
function isInteger(a) { return toR(a).isInteger(); }
function isRegular(a) { return toR(a).isRegular(); }

// ── Display ──
function stringify(v) {
  if (v instanceof Rational) return v.toString();
  return String(v);
}

function display(v) {
  if (v instanceof Rational) return v.display();
  return String(v);
}

// ── Truthiness: 0 is falsy, everything else truthy ──
function isTruthy(v) {
  if (v instanceof Rational) return !v.isZero();
  return true; // non-Rational values shouldn't hit this, but safe default
}

// ── Math wrappers (return Rational where possible, float-backed for transcendentals) ──
function rAbs(a) { return toR(a).abs(); }
function rFloor(a) { return toR(a).floor(); }
function rCeil(a) { return toR(a).ceil(); }
function rRound(a) { return toR(a).round(); }
function rMax(a, b) { return Rational.max(toR(a), toR(b)); }
function rMin(a, b) { return Rational.min(toR(a), toR(b)); }

// Transcendentals — return float-backed Rationals (best-effort exactness)
function rSqrt(a) { return Rational.fromFloat(Math.sqrt(toFloat(a))); }
function rSin(a) { return Rational.fromFloat(Math.sin(toFloat(a))); }
function rCos(a) { return Rational.fromFloat(Math.cos(toFloat(a))); }
function rTan(a) { return Rational.fromFloat(Math.tan(toFloat(a))); }
function rLog(a) { return Rational.fromFloat(Math.log(toFloat(a))); }
function rLog2(a) { return Rational.fromFloat(Math.log2(toFloat(a))); }
function rLog10(a) { return Rational.fromFloat(Math.log10(toFloat(a))); }
function rAtan2(a, b) { return Rational.fromFloat(Math.atan2(toFloat(a), toFloat(b))); }
function rRandom() { return Rational.fromFloat(Math.random()); }

// Clamp: exact
function rClamp(v, lo, hi) {
  const vr = toR(v), lor = toR(lo), hir = toR(hi);
  if (vr.lt(lor)) return lor;
  if (vr.gt(hir)) return hir;
  return vr;
}

// ── Sacred Constants as Rationals ──
const SACRED_RATIONAL = {
  PI: Rational.PI,
  PHI: new Rational(1618033988749895n, 1000000000000000n), // best rational approx
  ROOT2: Rational.ROOT2,
  ROOT3: Rational.ROOT3,
  ROOT5: Rational.ROOT5,
  SHAR: Rational.SHAR,
  SAR: Rational.SAR,
  CIRCLE: Rational.CIRCLE,
  NINDA: Rational.NINDA,
  DINGIR: Rational.DINGIR,
  GUR: Rational.GUR,
  PATHS: new Rational(32n, 1n),
  GATES: new Rational(50n, 1n),
  TETRACTYS: new Rational(10n, 1n),
};

// Convenience: Rational constants
const ZERO = Rational.zero();
const ONE = Rational.one();

module.exports = {
  Rational, toR, isNum, toFloat,
  add, sub, mul, div, mod, pow, neg,
  eq, neq, lt, gt, lte, gte,
  isZero, isInteger, isRegular,
  stringify, display, isTruthy,
  rAbs, rFloor, rCeil, rRound, rMax, rMin,
  rSqrt, rSin, rCos, rTan, rLog, rLog2, rLog10, rAtan2, rRandom, rClamp,
  SACRED_RATIONAL, ZERO, ONE,
};
