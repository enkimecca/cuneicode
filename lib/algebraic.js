'use strict';

const { Rational } = require('./rational');

/**
 * Algebraic — Exact a + b√2 arithmetic using Rational coefficients.
 * Represents elements of Q(√2) = { a + b√2 : a, b ∈ Q }.
 *
 * v1.0: Added ensure() coercion, improved display, sqrt2Inverse shorthand.
 */
class Algebraic {
  constructor(a, b) {
    this.a = Algebraic._toRat(a);
    this.b = Algebraic._toRat(b || 0);
  }

  static _toRat(v) {
    if (v instanceof Rational) return v;
    if (v instanceof Algebraic) return v.a;
    if (typeof v === 'number') return new Rational(v);
    if (typeof v === 'bigint') return new Rational(v, 1n);
    return Rational.zero();
  }

  static of(a, b)    { return new Algebraic(a, b); }
  static zero()      { return new Algebraic(Rational.zero(), Rational.zero()); }
  static one()       { return new Algebraic(Rational.one(), Rational.zero()); }
  static sqrt2()     { return new Algebraic(Rational.zero(), Rational.one()); }
  static invSqrt2()  { return new Algebraic(Rational.zero(), new Rational(1n, 2n)); }
  static fromRational(r) { return new Algebraic(r, Rational.zero()); }

  add(other) {
    const o = Algebraic.ensure(other);
    return new Algebraic(this.a.add(o.a), this.b.add(o.b));
  }

  sub(other) {
    const o = Algebraic.ensure(other);
    return new Algebraic(this.a.sub(o.a), this.b.sub(o.b));
  }

  mul(other) {
    const o = Algebraic.ensure(other);
    // (a + b√2)(c + d√2) = (ac + 2bd) + (ad + bc)√2
    const TWO = new Rational(2n, 1n);
    return new Algebraic(
      this.a.mul(o.a).add(TWO.mul(this.b).mul(o.b)),
      this.a.mul(o.b).add(this.b.mul(o.a))
    );
  }

  div(other) {
    const o = Algebraic.ensure(other);
    const normVal = o.norm();
    if (normVal.isZero()) throw new Error('Division by zero in Algebraic');
    const conj = o.conjugate();
    const num = this.mul(conj);
    return new Algebraic(num.a.div(normVal), num.b.div(normVal));
  }

  neg()       { return new Algebraic(this.a.neg(), this.b.neg()); }
  conjugate() { return new Algebraic(this.a, this.b.neg()); }
  norm()      { return this.a.mul(this.a).sub(new Rational(2n, 1n).mul(this.b).mul(this.b)); }

  isZero()     { return this.a.isZero() && this.b.isZero(); }
  isRational() { return this.b.isZero(); }

  eq(other) {
    const o = Algebraic.ensure(other);
    return this.a.eq(o.a) && this.b.eq(o.b);
  }
  neq(other) { return !this.eq(other); }

  toFloat() { return this.a.toFloat() + this.b.toFloat() * Math.SQRT2; }

  toString() {
    if (this.b.isZero()) return this.a.toString();
    if (this.a.isZero()) {
      if (this.b.eq(Rational.one())) return '√2';
      if (this.b.eq(Rational.one().neg())) return '-√2';
      return `${this.b}√2`;
    }
    const sign = this.b.isPositive() ? '+' : '';
    return `${this.a}${sign}${this.b}√2`;
  }

  display() { return this.toString(); }

  static ensure(v) {
    if (v instanceof Algebraic) return v;
    if (v instanceof Rational) return Algebraic.fromRational(v);
    if (typeof v === 'number') return Algebraic.fromRational(new Rational(v));
    if (typeof v === 'bigint') return Algebraic.fromRational(new Rational(v, 1n));
    return Algebraic.zero();
  }
}

module.exports = { Algebraic };
