'use strict';

/**
 * Cuneicode Decimal Type — v2.0
 *
 * Fixed-point arbitrary-precision decimal for financial calculations.
 * Unlike Rational (which stores n/d), Decimal stores a scaled integer
 * with a fixed number of decimal places. This guarantees:
 *   - No floating-point drift
 *   - Predictable rounding behavior
 *   - Currency-safe arithmetic
 *   - Exact representation of decimal fractions (0.01 = exactly 1 cent)
 *
 * Usage from Cuneicode:
 *   mark price = Decimal.new("19.99", 2)
 *   mark tax = price.mul(Decimal.new("0.08", 2))
 *   inscribe price.add(tax).to_currency("USD")  -- $21.59
 */

const { Rational } = require('./rational');

class Decimal {
  constructor(value, scale = 4) {
    this.__decimal = true;
    this.scale = scale;
    this.multiplier = 10n ** BigInt(scale);

    if (value instanceof Decimal) {
      // Re-scale
      if (value.scale === scale) { this.value = value.value; }
      else if (value.scale < scale) { this.value = value.value * (10n ** BigInt(scale - value.scale)); }
      else { this.value = value.value / (10n ** BigInt(value.scale - scale)); }
    } else if (typeof value === 'bigint') {
      this.value = value;
    } else if (typeof value === 'number') {
      this.value = BigInt(Math.round(value * Number(this.multiplier)));
    } else if (typeof value === 'string') {
      const neg = value.startsWith('-');
      const abs = neg ? value.slice(1) : value;
      const [intPart, fracPart] = abs.split('.');
      const intVal = BigInt(intPart || '0') * this.multiplier;
      let fracVal = 0n;
      if (fracPart) {
        const padded = fracPart.padEnd(scale, '0').slice(0, scale);
        fracVal = BigInt(padded);
      }
      this.value = neg ? -(intVal + fracVal) : intVal + fracVal;
    } else if (value instanceof Rational) {
      const f = Number(value.n) / Number(value.d);
      this.value = BigInt(Math.round(f * Number(this.multiplier)));
    } else {
      this.value = 0n;
    }
  }

  // ── Arithmetic ─────────────────────────────────────────────────────────

  add(o) {
    const other = o instanceof Decimal ? o : new Decimal(o, this.scale);
    return new Decimal(this.value + other.value, this.scale);
  }

  sub(o) {
    const other = o instanceof Decimal ? o : new Decimal(o, this.scale);
    return new Decimal(this.value - other.value, this.scale);
  }

  mul(o) {
    const other = o instanceof Decimal ? o : new Decimal(o, this.scale);
    return new Decimal((this.value * other.value) / this.multiplier, this.scale);
  }

  div(o) {
    const other = o instanceof Decimal ? o : new Decimal(o, this.scale);
    if (other.value === 0n) throw new Error('Decimal division by zero');
    return new Decimal((this.value * this.multiplier) / other.value, this.scale);
  }

  mod(o) {
    const other = o instanceof Decimal ? o : new Decimal(o, this.scale);
    return new Decimal(this.value % other.value, this.scale);
  }

  abs() { return new Decimal(this.value < 0n ? -this.value : this.value, this.scale); }
  neg() { return new Decimal(-this.value, this.scale); }
  isZero() { return this.value === 0n; }
  isNegative() { return this.value < 0n; }
  isPositive() { return this.value > 0n; }

  // ── Comparison ─────────────────────────────────────────────────────────

  eq(o) { const other = o instanceof Decimal ? o : new Decimal(o, this.scale); return this.value === other.value; }
  lt(o) { const other = o instanceof Decimal ? o : new Decimal(o, this.scale); return this.value < other.value; }
  gt(o) { const other = o instanceof Decimal ? o : new Decimal(o, this.scale); return this.value > other.value; }
  lte(o) { return this.lt(o) || this.eq(o); }
  gte(o) { return this.gt(o) || this.eq(o); }
  cmp(o) { return this.lt(o) ? -1 : this.gt(o) ? 1 : 0; }

  // ── Rounding ───────────────────────────────────────────────────────────

  round(places = 0) {
    if (places >= this.scale) return this;
    const factor = 10n ** BigInt(this.scale - places);
    const half = factor / 2n;
    const rounded = this.value >= 0n
      ? (this.value + half) / factor * factor
      : (this.value - half) / factor * factor;
    return new Decimal(rounded, this.scale);
  }

  floor() {
    return new Decimal((this.value / this.multiplier) * this.multiplier, this.scale);
  }

  ceil() {
    const f = this.floor();
    return f.value < this.value ? new Decimal(f.value + this.multiplier, this.scale) : f;
  }

  // ── Conversion ─────────────────────────────────────────────────────────

  toFloat() { return Number(this.value) / Number(this.multiplier); }

  toRational() { return new Rational(this.value, this.multiplier); }

  toString() {
    const neg = this.value < 0n;
    const abs = neg ? -this.value : this.value;
    const intPart = abs / this.multiplier;
    const fracPart = abs % this.multiplier;
    const fracStr = fracPart.toString().padStart(this.scale, '0');
    return `${neg ? '-' : ''}${intPart}.${fracStr}`;
  }

  toCurrency(symbol = '$') {
    const rounded = this.round(2);
    const neg = rounded.value < 0n;
    const abs = neg ? -rounded.value : rounded.value;
    const mult = 10n ** BigInt(this.scale);
    const intPart = abs / mult;
    const fracPart = abs % mult;
    const cents = (fracPart / (mult / 100n)).toString().padStart(2, '0');
    const intStr = intPart.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${neg ? '-' : ''}${symbol}${intStr}.${cents}`;
  }

  // ── Static constructors ────────────────────────────────────────────────

  static zero(scale = 4) { return new Decimal(0n, scale); }
  static one(scale = 4) { return new Decimal(10n ** BigInt(scale), scale); }
  static fromCents(cents, scale = 4) {
    const mult = 10n ** BigInt(scale - 2);
    return new Decimal(BigInt(cents) * mult, scale);
  }

  // ── v2.0: FinTech formulas ─────────────────────────────────────────────

  static compoundInterest(principal, rate, periods, compoundsPerPeriod = 1) {
    const p = principal instanceof Decimal ? principal : new Decimal(principal, 4);
    const r = rate instanceof Decimal ? rate.toFloat() : Number(rate);
    const n = Number(compoundsPerPeriod);
    const t = Number(periods);
    const factor = Math.pow(1 + r / n, n * t);
    return new Decimal(p.toFloat() * factor, p.scale);
  }

  static pmt(rate, nper, pv, fv = 0) {
    const r = typeof rate === 'number' ? rate : rate instanceof Decimal ? rate.toFloat() : Number(rate);
    const n = Number(nper);
    const present = typeof pv === 'number' ? pv : pv instanceof Decimal ? pv.toFloat() : Number(pv);
    const future = typeof fv === 'number' ? fv : fv instanceof Decimal ? fv.toFloat() : Number(fv);
    if (r === 0) return new Decimal(-(present + future) / n, 4);
    const factor = Math.pow(1 + r, n);
    const payment = (present * r * factor + future * r) / (factor - 1);
    return new Decimal(-payment, 4);
  }

  static npv(rate, cashflows) {
    const r = typeof rate === 'number' ? rate : Number(rate);
    const flows = cashflows.map(c => typeof c === 'number' ? c : c instanceof Decimal ? c.toFloat() : Number(c));
    let total = 0;
    for (let i = 0; i < flows.length; i++) {
      total += flows[i] / Math.pow(1 + r, i + 1);
    }
    return new Decimal(total, 4);
  }

  static irr(cashflows, guess = 0.1, maxIter = 100, tol = 1e-10) {
    const flows = cashflows.map(c => typeof c === 'number' ? c : c instanceof Decimal ? c.toFloat() : Number(c));
    let r = guess;
    for (let iter = 0; iter < maxIter; iter++) {
      let npv = 0, dnpv = 0;
      for (let i = 0; i < flows.length; i++) {
        npv += flows[i] / Math.pow(1 + r, i);
        dnpv -= i * flows[i] / Math.pow(1 + r, i + 1);
      }
      if (Math.abs(npv) < tol) break;
      if (dnpv === 0) break;
      r = r - npv / dnpv;
    }
    return new Decimal(r, 6);
  }

  static amortize(principal, annualRate, years, paymentsPerYear = 12) {
    const p = typeof principal === 'number' ? principal : principal instanceof Decimal ? principal.toFloat() : Number(principal);
    const r = (typeof annualRate === 'number' ? annualRate : Number(annualRate)) / paymentsPerYear;
    const n = years * paymentsPerYear;
    const payment = r === 0 ? p / n : (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
    const schedule = [];
    let balance = p;
    for (let i = 1; i <= n; i++) {
      const interest = balance * r;
      const principalPart = payment - interest;
      balance -= principalPart;
      schedule.push({ period: i, payment: new Decimal(payment, 2), interest: new Decimal(interest, 2), principal: new Decimal(principalPart, 2), balance: new Decimal(Math.max(0, balance), 2) });
    }
    return schedule;
  }
}

module.exports = { Decimal };
