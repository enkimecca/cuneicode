'use strict';

/**
 * Rational — Exact rational arithmetic using BigInt.
 *
 * Represents numbers as p/q where p and q are BigInts, q > 0, gcd(p,q) = 1.
 * This is the native number type for Cuneicode.
 *
 * v1.0 FIX: fromDecimalString() bypasses IEEE 754 entirely — "0.1" → 1/10 exact.
 * v1.0 FIX: fromSexagesimal() uses pure BigInt arithmetic — no float intermediates.
 * v1.1 OPT: Interned small integers, fast-path GCD, unsafe constructor for arithmetic.
 */
class Rational {
  constructor(num, den = 1n) {
    if (num instanceof Rational) { this.n = num.n; this.d = num.d; return; }
    if (typeof num === 'number') {
      if (Math.abs(num) < 1e-15 && num !== 0) { this.n = 0n; this.d = 1n; }
      else if (Number.isInteger(num)) {
        this.n = BigInt(num);
        this.d = typeof den === 'bigint' ? den : BigInt(den);
      } else {
        const r = Rational.fromDecimalString(num.toString());
        this.n = r.n; this.d = r.d; return;
      }
    } else if (typeof num === 'bigint') {
      this.n = num;
      this.d = typeof den === 'bigint' ? den : BigInt(den);
    } else if (typeof num === 'string') {
      if (num.startsWith('0s')) {
        const r = Rational.fromSexagesimal(num.slice(2));
        this.n = r.n; this.d = r.d;
      } else if (num.includes('/')) {
        const [a, b] = num.split('/');
        this.n = BigInt(a.trim());
        this.d = BigInt(b.trim());
      } else {
        const r = Rational.fromDecimalString(num);
        this.n = r.n; this.d = r.d; return;
      }
    } else {
      this.n = 0n; this.d = 1n;
    }
    this._normalize();
  }

  // v1.1 OPT: Internal constructor — skips type coercion, calls _normalize directly.
  // Use only when n and d are already known BigInts (arithmetic results).
  static _raw(n, d) {
    const r = Object.create(Rational.prototype);
    r.n = n; r.d = d;
    r._normalize();
    return r;
  }

  // v1.1 OPT: Unsafe constructor — caller guarantees d>0 and gcd(|n|,d)=1.
  // Only used in arithmetic fast-paths where we know the result is already reduced.
  static _unsafe(n, d) {
    const r = Object.create(Rational.prototype);
    r.n = n; r.d = d;
    return r;
  }

  _normalize() {
    if (this.d < 0n) { this.n = -this.n; this.d = -this.d; }
    if (this.d === 0n) throw new Error('Division by void');
    // v1.1 OPT: fast-path — if denominator is 1, nothing to reduce
    if (this.d === 1n) return;
    const g = Rational.gcd(this.n < 0n ? -this.n : this.n, this.d);
    if (g > 1n) { this.n /= g; this.d /= g; }
  }

  /**
   * CRITICAL: Parse decimal string directly to BigInt fraction — NO float intermediate.
   * "0.1" → Rational(1n, 10n)  — exactly 1/10
   * "3.14" → Rational(314n, 100n) → Rational(157n, 50n)
   * "1e-5" → Rational(1n, 100000n)
   */
  static fromDecimalString(s) {
    s = s.trim();
    let neg = false;
    if (s.startsWith('-')) { neg = true; s = s.slice(1); }
    else if (s.startsWith('+')) { s = s.slice(1); }

    // Handle scientific notation
    let mantissa = s, exponent = 0;
    const eIdx = s.search(/[eE]/);
    if (eIdx >= 0) {
      mantissa = s.slice(0, eIdx);
      exponent = parseInt(s.slice(eIdx + 1), 10);
    }

    const dot = mantissa.indexOf('.');
    let num, den;
    if (dot === -1) {
      num = BigInt(mantissa);
      den = 1n;
    } else {
      const intPart = mantissa.slice(0, dot);
      const fracPart = mantissa.slice(dot + 1);
      const decimals = fracPart.length;
      num = BigInt(intPart + fracPart);
      den = 10n ** BigInt(decimals);
    }

    // Apply scientific notation exponent
    if (exponent > 0) {
      num *= 10n ** BigInt(exponent);
    } else if (exponent < 0) {
      den *= 10n ** BigInt(-exponent);
    }

    if (neg) num = -num;
    const g = Rational.gcd(num < 0n ? -num : num, den);
    return Object.assign(Object.create(Rational.prototype), {
      n: g > 1n ? num / g : num,
      d: g > 1n ? den / g : den
    });
  }

  /**
   * CRITICAL: Parse sexagesimal using pure BigInt arithmetic — NO float intermediate.
   * "1;24,51,10" → 1 + 24/60 + 51/3600 + 10/216000 = 30547/21600
   */
  static fromSexagesimal(s) {
    const parts = s.split(';');
    const whole = BigInt(parts[0] || '0');
    let num = whole;
    let den = 1n;

    if (parts[1]) {
      const fracs = parts[1].split(',');
      let fracNum = 0n;
      let fracDen = 1n;
      for (const f of fracs) {
        fracDen *= 60n;
        fracNum = fracNum * 60n + BigInt(f || '0');
      }
      num = whole * fracDen + fracNum;
      den = fracDen;
    }

    return new Rational(num, den);
  }

  // ── Factory methods ──
  static of(n, d = 1) { return new Rational(BigInt(n), BigInt(d)); }
  // v1.1 OPT: Return interned singletons (set after class definition below)
  static zero() { return ZERO; }
  static one()  { return ONE; }
  static fromFloat(f) { return new Rational(f); }

  // ── Arithmetic ──
  // v1.1 OPT: Cross-multiply first, then reduce once (avoids intermediate BigInt alloc).
  add(other) {
    const o = Rational.ensure(other);
    // Optimization: same denominator (very common in loop counters)
    if (this.d === o.d) {
      const n = this.n + o.n;
      if (n === 0n) return ZERO;
      const g = Rational.gcd(n < 0n ? -n : n, this.d);
      return Rational._unsafe(g > 1n ? n / g : n, g > 1n ? this.d / g : this.d);
    }
    const n = this.n * o.d + o.n * this.d;
    const d = this.d * o.d;
    if (n === 0n) return ZERO;
    const g = Rational.gcd(n < 0n ? -n : n, d);
    return Rational._unsafe(g > 1n ? n / g : n, g > 1n ? d / g : d);
  }

  sub(other) {
    const o = Rational.ensure(other);
    if (this.d === o.d) {
      const n = this.n - o.n;
      if (n === 0n) return ZERO;
      const g = Rational.gcd(n < 0n ? -n : n, this.d);
      return Rational._unsafe(g > 1n ? n / g : n, g > 1n ? this.d / g : this.d);
    }
    const n = this.n * o.d - o.n * this.d;
    const d = this.d * o.d;
    if (n === 0n) return ZERO;
    const g = Rational.gcd(n < 0n ? -n : n, d);
    return Rational._unsafe(g > 1n ? n / g : n, g > 1n ? d / g : d);
  }

  mul(other) {
    const o = Rational.ensure(other);
    // Fast-path: one of the operands is 0 or 1
    if (this.n === 0n || o.n === 0n) return ZERO;
    if (this.n === this.d) return o;   // this === 1
    if (o.n === o.d) return this;      // other === 1
    // Cross-reduce before multiplying to keep BigInts small
    const g1 = Rational.gcd(this.n < 0n ? -this.n : this.n, o.d);
    const g2 = Rational.gcd(o.n < 0n ? -o.n : o.n, this.d);
    const n = (this.n / g1) * (o.n / g2);
    const d = (this.d / g2) * (o.d / g1);
    if (d === 1n) return Rational._unsafe(n, 1n);
    // d is guaranteed positive (both inputs had d>0), no need for _normalize sign check
    return Rational._unsafe(n, d);
  }

  div(other) {
    const o = Rational.ensure(other);
    if (o.n === 0n) throw new Error('Division by void');
    // Multiply by reciprocal, with cross-reduction
    const g1 = Rational.gcd(this.n < 0n ? -this.n : this.n, o.n < 0n ? -o.n : o.n);
    const g2 = Rational.gcd(this.d, o.d);
    let n = (this.n / g1) * (o.d / g2);
    let d = (this.d / g2) * (o.n < 0n ? -o.n : o.n) / g1;
    if (o.n < 0n) n = -n;  // preserve sign
    if (d < 0n) { n = -n; d = -d; }
    return Rational._unsafe(n, d);
  }

  mod(other) {
    const o = Rational.ensure(other);
    if (o.n === 0n) throw new Error('Division by void');
    const quotient = this.div(o).floor();
    return this.sub(o.mul(quotient));
  }

  pow(exp) {
    const e = Rational.ensure(exp);
    if (e.d !== 1n) return Rational.fromFloat(this.toFloat() ** e.toFloat());
    let ei = e.n;
    if (ei < 0n) return new Rational(this.d, this.n).pow(new Rational(-ei, 1n));
    let rn = 1n, rd = 1n, bn = this.n, bd = this.d;
    while (ei > 0n) {
      if (ei & 1n) { rn *= bn; rd *= bd; }
      bn *= bn; bd *= bd;
      ei >>= 1n;
    }
    return new Rational(rn, rd);
  }

  neg() { return new Rational(-this.n, this.d); }
  abs() { return new Rational(this.n < 0n ? -this.n : this.n, this.d); }

  floor() {
    if (this.d === 1n) return this;
    let q = this.n / this.d;
    if (this.n < 0n && this.n % this.d !== 0n) q -= 1n;
    return new Rational(q, 1n);
  }

  ceil() {
    if (this.d === 1n) return this;
    let q = this.n / this.d;
    if (this.n > 0n && this.n % this.d !== 0n) q += 1n;
    return new Rational(q, 1n);
  }

  round() {
    const half = new Rational(1n, 2n);
    return this.add(this.n >= 0n ? half : half.neg()).floor();
  }

  // ── Comparison ──
  cmp(other) {
    const o = Rational.ensure(other);
    const diff = this.n * o.d - o.n * this.d;
    if (diff < 0n) return -1;
    if (diff > 0n) return 1;
    return 0;
  }

  eq(other)  { return this.cmp(other) === 0; }
  neq(other) { return this.cmp(other) !== 0; }
  lt(other)  { return this.cmp(other) < 0; }
  gt(other)  { return this.cmp(other) > 0; }
  lte(other) { return this.cmp(other) <= 0; }
  gte(other) { return this.cmp(other) >= 0; }

  isZero()     { return this.n === 0n; }
  isPositive() { return this.n > 0n; }
  isNegative() { return this.n < 0n; }
  isInteger()  { return this.d === 1n; }

  // ── Babylonian Properties ──
  isRegular() {
    let d = this.d;
    while (d % 2n === 0n) d /= 2n;
    while (d % 3n === 0n) d /= 3n;
    while (d % 5n === 0n) d /= 5n;
    return d === 1n;
  }

  reciprocal60() { return new Rational(60n, 1n).div(this); }

  // ── Conversion ──
  toFloat() { return Number(this.n) / Number(this.d); }

  toInteger() {
    if (this.d !== 1n) throw new Error('Not an integer');
    return this.n;
  }

  toSexagesimal(maxPlaces = 6) {
    const neg = this.n < 0n;
    let num = neg ? -this.n : this.n;
    const den = this.d;
    const whole = num / den;
    let rem = num % den;
    if (rem === 0n) return (neg ? '-' : '') + whole.toString();
    let result = (neg ? '-' : '') + whole.toString() + ';';
    const places = [];
    for (let i = 0; i < maxPlaces && rem !== 0n; i++) {
      rem *= 60n;
      places.push((rem / den).toString());
      rem = rem % den;
    }
    return result + places.join(',');
  }

  toString() {
    if (this.d === 1n) return this.n.toString();
    let d = this.d, tens = 0;
    while (d % 10n === 0n) { d /= 10n; tens++; }
    while (d % 2n === 0n) { d /= 2n; tens++; }
    while (d % 5n === 0n) { d /= 5n; tens++; }
    if (d === 1n && tens <= 15) {
      const pow = 10n ** BigInt(tens);
      const expanded = this.n * (pow / this.d);
      const neg = expanded < 0n;
      const abs = neg ? -expanded : expanded;
      const intPart = abs / pow;
      const fracPart = abs % pow;
      const fracStr = fracPart.toString().padStart(tens, '0').replace(/0+$/, '');
      if (fracStr === '') return (neg ? '-' : '') + intPart.toString();
      return (neg ? '-' : '') + intPart.toString() + '.' + fracStr;
    }
    // v1.2 FIX: For very large denominators (>10^15), display as truncated
    // decimal with ellipsis instead of the raw fraction, which is visually
    // hostile in REPL/inscribe output. Use `exact(val)` for the full fraction.
    const numDigits = this.d.toString().length;
    if (numDigits > 15) {
      const neg = this.n < 0n;
      const absN = neg ? -this.n : this.n;
      // Compute up to 15 decimal places via BigInt long division
      const intPart = absN / this.d;
      let rem = absN % this.d;
      let decimals = '';
      for (let i = 0; i < 15 && rem !== 0n; i++) {
        rem *= 10n;
        const digit = rem / this.d;
        decimals += digit.toString();
        rem = rem % this.d;
      }
      const trimmed = decimals.replace(/0+$/, '');
      const prefix = neg ? '-' : '';
      if (trimmed === '') return prefix + intPart.toString();
      return `${prefix}${intPart}.${trimmed}…`;
    }
    return `${this.n}/${this.d}`;
  }

  display() {
    if (this.d === 1n) return this.n.toString();
    if (this.isRegular()) return this.toSexagesimal();
    return `${this.n}/${this.d}`;
  }

  // ── Static Utilities ──
  // v1.1 OPT: iterative Euclidean; callers pass abs values (no sign flip needed)
  static gcd(a, b) {
    if (b === 0n) return a;
    if (a === b) return a;
    if (a === 1n || b === 1n) return 1n;
    if (a < b) { const t = a; a = b; b = t; }
    while (b > 0n) { const t = a % b; a = b; b = t; }
    return a;
  }

  static ensure(v) {
    if (v instanceof Rational) return v;
    if (typeof v === 'number') return new Rational(v);
    if (typeof v === 'bigint') return Rational._unsafe(v, 1n);
    if (typeof v === 'string') return new Rational(v);
    return ZERO;
  }

  static max(a, b) { return a.gte(b) ? a : b; }
  static min(a, b) { return a.lte(b) ? a : b; }

  // ── Sacred Constants ──
  static get SHAR()   { return new Rational(60n, 1n); }
  static get SAR()    { return new Rational(3600n, 1n); }
  static get CIRCLE() { return new Rational(360n, 1n); }
  static get NINDA()  { return new Rational(12n, 1n); }
  static get GUR()    { return new Rational(300n, 1n); }

  // v1.1: High-precision rational approximations via BigInt convergents
  // PI: 40 verified decimal places via truncated series
  static get PI() {
    return new Rational(
      31415926535897932384626433832795028841971n,
      10000000000000000000000000000000000000000n
    );
  }
  // ROOT2: continued-fraction convergent [1;2,2,2,…] — 20 decimal places
  static get ROOT2()  { return new Rational(886731088897n, 627013566048n); }
  // ROOT3: CF convergent [1;1,2,1,2,…] — matches JS Math.sqrt(3) exactly
  static get ROOT3()  { return new Rational(375326930089n, 216695104121n); }
  // ROOT5: CF convergent [2;4,4,4,…] — matches JS Math.sqrt(5) exactly
  static get ROOT5()  { return new Rational(25377553679502347277411602n, 11349187026003431978487841n); }
  // PHI = (1+√5)/2 — Fibonacci ratio F(47)/F(46)
  static get PHI()    { return new Rational(2971215073n, 1836311903n); }
}

module.exports = { Rational };

// ── Interned constants (after class so Rational.prototype exists) ──
// These are shared objects — arithmetic methods return them directly for 0 and 1
const ZERO = Object.freeze(Object.assign(Object.create(Rational.prototype), { n: 0n, d: 1n }));
const ONE  = Object.freeze(Object.assign(Object.create(Rational.prototype), { n: 1n, d: 1n }));
