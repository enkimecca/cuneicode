'use strict';

const { Rational } = require('./rational');
const { Algebraic } = require('./algebraic');

/**
 * Complex — Exact complex arithmetic for quantum computing.
 *
 * Components can be Rational OR Algebraic (a + b√2).
 * This enables exactly unitary Clifford+T gates:
 *   H entry: 1/√2 = Algebraic(0, 1/2) — EXACT
 *   T entry: (1+i)/√2 — EXACT
 *
 * |z|² = re² + im² — exact (Rational or Algebraic), no sqrt needed.
 */
class Complex {
  constructor(re, im) {
    if (re instanceof Complex) { this.re = re.re; this.im = re.im; return; }
    this.re = Complex._coerce(re);
    this.im = im !== undefined ? Complex._coerce(im) : Complex._zero();
  }

  static _coerce(v) {
    if (v instanceof Algebraic) return v;
    if (v instanceof Rational) return Algebraic.fromRational(v);
    if (typeof v === 'number') return Algebraic.fromRational(new Rational(v));
    if (typeof v === 'bigint') return Algebraic.fromRational(new Rational(v, 1n));
    return Algebraic.zero();
  }

  static _zero() { return Algebraic.zero(); }

  // ── Factories ──
  static of(re, im) { return new Complex(re, im); }
  static zero() { return new Complex(Algebraic.zero(), Algebraic.zero()); }
  static one()  { return new Complex(Algebraic.one(), Algebraic.zero()); }
  static i()    { return new Complex(Algebraic.zero(), Algebraic.one()); }
  static fromRational(r) { return new Complex(Algebraic.fromRational(r)); }

  /** 1/√2 = √2/2 — exact */
  static invSqrt2() { return new Complex(Algebraic.invSqrt2(), Algebraic.zero()); }

  /** e^(iπ/4) = (1+i)/√2 — exact in Q(√2)[i] */
  static omega8() {
    const s = Algebraic.invSqrt2();
    return new Complex(s, s);
  }

  // ── Arithmetic ──
  add(other) {
    const o = Complex.ensure(other);
    return new Complex(this.re.add(o.re), this.im.add(o.im));
  }

  sub(other) {
    const o = Complex.ensure(other);
    return new Complex(this.re.sub(o.re), this.im.sub(o.im));
  }

  mul(other) {
    const o = Complex.ensure(other);
    return new Complex(
      this.re.mul(o.re).sub(this.im.mul(o.im)),
      this.re.mul(o.im).add(this.im.mul(o.re))
    );
  }

  div(other) {
    const o = Complex.ensure(other);
    const denom = o.re.mul(o.re).add(o.im.mul(o.im));
    if (denom.isZero()) throw new Error('Division by void (complex)');
    return new Complex(
      this.re.mul(o.re).add(this.im.mul(o.im)).div(denom),
      this.im.mul(o.re).sub(this.re.mul(o.im)).div(denom)
    );
  }

  scale(r) {
    const s = Complex._coerce(r);
    return new Complex(this.re.mul(s), this.im.mul(s));
  }

  neg()       { return new Complex(this.re.neg(), this.im.neg()); }
  conjugate() { return new Complex(this.re, this.im.neg()); }

  /** |z|² = re² + im² — exact Algebraic (or Rational if components are rational) */
  magnitudeSquared() {
    return this.re.mul(this.re).add(this.im.mul(this.im));
  }

  magnitude() { return Math.sqrt(this.magnitudeSquared().toFloat()); }
  phase()     { return Math.atan2(this.im.toFloat(), this.re.toFloat()); }

  // ── Predicates ──
  isZero() { return this.re.isZero() && this.im.isZero(); }
  isReal() { return this.im.isZero(); }
  isImag() { return this.re.isZero() && !this.im.isZero(); }

  eq(other) {
    const o = Complex.ensure(other);
    return this.re.eq(o.re) && this.im.eq(o.im);
  }
  neq(other) { return !this.eq(other); }

  // ── Display ──
  toString() {
    const reStr = this.re.toString();
    const imStr = this.im.toString();
    if (this.im.isZero()) return reStr;
    if (this.re.isZero()) {
      if (this.im.eq(Algebraic.one())) return 'i';
      if (this.im.eq(Algebraic.one().neg())) return '-i';
      return imStr + 'i';
    }
    const sign = this.im.toFloat() < 0 ? '' : '+';
    return reStr + sign + imStr + 'i';
  }

  display() { return this.toString(); }

  /** Convert to float-based display for readability */
  toFloatString(decimals) {
    const r = this.re.toFloat();
    const i = this.im.toFloat();
    const d = decimals || 6;
    if (Math.abs(i) < 1e-15) return r.toFixed(d);
    if (Math.abs(r) < 1e-15) return i.toFixed(d) + 'i';
    const sign = i >= 0 ? '+' : '';
    return r.toFixed(d) + sign + i.toFixed(d) + 'i';
  }

  static ensure(v) {
    if (v instanceof Complex) return v;
    if (v instanceof Algebraic) return new Complex(v, Algebraic.zero());
    if (v instanceof Rational) return Complex.fromRational(v);
    if (typeof v === 'number' || typeof v === 'bigint') return new Complex(v);
    return Complex.zero();
  }

  // Quantum constants
  static get INV_ROOT2() { return Complex.invSqrt2(); }
  static get OMEGA8()    { return Complex.omega8(); }
  static get PHASE_I()   { return Complex.i(); }
  static get PHASE_NEG1(){ return new Complex(Algebraic.one().neg()); }
}

module.exports = { Complex };
