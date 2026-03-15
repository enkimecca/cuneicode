'use strict';

const { Rational } = require('./rational');
const { Complex } = require('./complex');

/**
 * Slab — Exact matrix arithmetic for quantum gate composition.
 *
 * A Slab is an m×n matrix of Complex[Rational] entries.
 * All operations preserve exactness: multiply two gates, the result is exact.
 * Tensor (Kronecker) product composes multi-qubit gates.
 *
 * Named after the Mesopotamian clay slabs inscribed with numerical tables.
 */
class Slab {
  constructor(rows, cols, data) {
    if (Array.isArray(rows) && !cols) {
      // Construct from 2D array
      this.rows = rows.length;
      this.cols = rows[0] ? rows[0].length : 0;
      this.data = [];
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          this.data.push(Complex.ensure(rows[r][c]));
        }
      }
    } else {
      this.rows = rows;
      this.cols = cols;
      this.data = data || new Array(rows * cols).fill(null).map(() => Complex.zero());
    }
  }

  // ── Access ──
  get(r, c)    { return this.data[r * this.cols + c]; }
  set(r, c, v) { this.data[r * this.cols + c] = Complex.ensure(v); }

  // ── Factories ──
  static identity(n) {
    const s = new Slab(n, n);
    for (let i = 0; i < n; i++) s.set(i, i, Complex.one());
    return s;
  }

  static zeros(r, c) { return new Slab(r, c || r); }

  static fromRows(rows) { return new Slab(rows); }

  static diag(entries) {
    const n = entries.length;
    const s = new Slab(n, n);
    for (let i = 0; i < n; i++) s.set(i, i, Complex.ensure(entries[i]));
    return s;
  }

  // ── Arithmetic ──
  add(other) {
    this._checkDims(other);
    const result = new Slab(this.rows, this.cols);
    for (let i = 0; i < this.data.length; i++) {
      result.data[i] = this.data[i].add(other.data[i]);
    }
    return result;
  }

  sub(other) {
    this._checkDims(other);
    const result = new Slab(this.rows, this.cols);
    for (let i = 0; i < this.data.length; i++) {
      result.data[i] = this.data[i].sub(other.data[i]);
    }
    return result;
  }

  mul(other) {
    if (other instanceof Complex || other instanceof Rational || typeof other === 'number') {
      const scalar = Complex.ensure(other);
      const result = new Slab(this.rows, this.cols);
      for (let i = 0; i < this.data.length; i++) {
        result.data[i] = this.data[i].mul(scalar);
      }
      return result;
    }
    // Matrix multiplication
    if (this.cols !== other.rows) {
      throw new Error(`Slab multiply: ${this.rows}×${this.cols} * ${other.rows}×${other.cols} — dimensions incompatible`);
    }
    const result = new Slab(this.rows, other.cols);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < other.cols; c++) {
        let sum = Complex.zero();
        for (let k = 0; k < this.cols; k++) {
          sum = sum.add(this.get(r, k).mul(other.get(k, c)));
        }
        result.set(r, c, sum);
      }
    }
    return result;
  }

  // ── Tensor (Kronecker) product: A ⊗ B ──
  tensor(other) {
    const rr = this.rows * other.rows;
    const cc = this.cols * other.cols;
    const result = new Slab(rr, cc);
    for (let r1 = 0; r1 < this.rows; r1++) {
      for (let c1 = 0; c1 < this.cols; c1++) {
        const a = this.get(r1, c1);
        for (let r2 = 0; r2 < other.rows; r2++) {
          for (let c2 = 0; c2 < other.cols; c2++) {
            result.set(
              r1 * other.rows + r2,
              c1 * other.cols + c2,
              a.mul(other.get(r2, c2))
            );
          }
        }
      }
    }
    return result;
  }

  // ── Transpose ──
  transpose() {
    const result = new Slab(this.cols, this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        result.set(c, r, this.get(r, c));
      }
    }
    return result;
  }

  // ── Conjugate transpose (dagger / †) ──
  dagger() {
    const result = new Slab(this.cols, this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        result.set(c, r, this.get(r, c).conjugate());
      }
    }
    return result;
  }

  // ── Trace ──
  trace() {
    const n = Math.min(this.rows, this.cols);
    let sum = Complex.zero();
    for (let i = 0; i < n; i++) sum = sum.add(this.get(i, i));
    return sum;
  }

  // ── Determinant (for 2×2 and general via cofactor expansion) ──
  det() {
    if (this.rows !== this.cols) throw new Error('Determinant requires square slab');
    const n = this.rows;
    if (n === 1) return this.get(0, 0);
    if (n === 2) {
      return this.get(0, 0).mul(this.get(1, 1)).sub(this.get(0, 1).mul(this.get(1, 0)));
    }
    // Cofactor expansion along first row
    let result = Complex.zero();
    for (let c = 0; c < n; c++) {
      const minor = this._minor(0, c);
      const cofactor = (c % 2 === 0) ? this.get(0, c) : this.get(0, c).neg();
      result = result.add(cofactor.mul(minor.det()));
    }
    return result;
  }

  _minor(skipRow, skipCol) {
    const n = this.rows - 1;
    const result = new Slab(n, n);
    let ri = 0;
    for (let r = 0; r < this.rows; r++) {
      if (r === skipRow) continue;
      let ci = 0;
      for (let c = 0; c < this.cols; c++) {
        if (c === skipCol) continue;
        result.set(ri, ci, this.get(r, c));
        ci++;
      }
      ri++;
    }
    return result;
  }

  // ── Equality ──
  eq(other) {
    if (this.rows !== other.rows || this.cols !== other.cols) return false;
    for (let i = 0; i < this.data.length; i++) {
      if (this.data[i].neq(other.data[i])) return false;
    }
    return true;
  }

  // ── Predicates ──
  isUnitary() {
    if (this.rows !== this.cols) return false;
    const product = this.mul(this.dagger());
    return product.eq(Slab.identity(this.rows));
  }

  isHermitian() {
    return this.eq(this.dagger());
  }

  // ── Display ──
  toString() {
    const lines = [];
    for (let r = 0; r < this.rows; r++) {
      const row = [];
      for (let c = 0; c < this.cols; c++) {
        row.push(this.get(r, c).toString());
      }
      lines.push('  [' + row.join(', ') + ']');
    }
    return 'slab[\n' + lines.join('\n') + '\n]';
  }

  display() { return this.toString(); }

  _checkDims(other) {
    if (this.rows !== other.rows || this.cols !== other.cols) {
      throw new Error(`Slab dimension mismatch: ${this.rows}×${this.cols} vs ${other.rows}×${other.cols}`);
    }
  }
}

module.exports = { Slab };
