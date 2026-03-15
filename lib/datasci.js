'use strict';

/**
 * Cuneicode Data Science Library — v1.2
 *
 * Provides DataFrame operations, tensor math, statistical functions,
 * and data export — all using exact rational arithmetic.
 *
 * Registered as DataSci namespace.
 */

const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const toF = (v) => v instanceof Rational ? v.toFloat() : Number(v) || 0;
const toR = (v) => v instanceof Rational ? v : new Rational(typeof v === 'number' ? v : 0);
const fromF = (f) => new Rational(f);
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── DataFrame ────────────────────────────────────────────────────────────

class DataFrame {
  constructor(columns = {}) {
    this.__dataframe = true;
    this.columns = {}; // name → array of values
    this.colNames = [];
    for (const [name, values] of Object.entries(columns)) {
      this.columns[name] = Array.isArray(values) ? values : [values];
      this.colNames.push(name);
    }
    this.rowCount = this.colNames.length > 0 ? this.columns[this.colNames[0]].length : 0;
  }

  col(name) { return this.columns[name] || []; }
  row(i) {
    const r = {};
    for (const name of this.colNames) r[name] = this.columns[name][i] ?? null;
    return makeClay(r);
  }

  select(...names) {
    const cols = {};
    for (const n of names) if (this.columns[n]) cols[n] = [...this.columns[n]];
    return new DataFrame(cols);
  }

  filter(colName, predFn) {
    const col = this.columns[colName];
    if (!col) return this;
    const indices = [];
    for (let i = 0; i < col.length; i++) {
      if (predFn(col[i])) indices.push(i);
    }
    const cols = {};
    for (const n of this.colNames) cols[n] = indices.map(i => this.columns[n][i]);
    return new DataFrame(cols);
  }

  sortBy(colName, ascending = true) {
    const col = this.columns[colName];
    if (!col) return this;
    const indices = col.map((_, i) => i);
    indices.sort((a, b) => {
      const va = toF(col[a]), vb = toF(col[b]);
      return ascending ? va - vb : vb - va;
    });
    const cols = {};
    for (const n of this.colNames) cols[n] = indices.map(i => this.columns[n][i]);
    return new DataFrame(cols);
  }

  addColumn(name, values) {
    const cols = { ...this.columns };
    cols[name] = Array.isArray(values) ? values : Array(this.rowCount).fill(values);
    return new DataFrame(cols);
  }

  groupBy(colName) {
    const groups = {};
    const col = this.columns[colName];
    if (!col) return {};
    for (let i = 0; i < col.length; i++) {
      const key = String(col[i] instanceof Rational ? col[i].toString() : col[i]);
      if (!groups[key]) groups[key] = [];
      groups[key].push(i);
    }
    const result = {};
    for (const [key, indices] of Object.entries(groups)) {
      const cols = {};
      for (const n of this.colNames) cols[n] = indices.map(j => this.columns[n][j]);
      result[key] = new DataFrame(cols);
    }
    return result;
  }

  describe(colName) {
    const col = (this.columns[colName] || []).map(toF);
    if (col.length === 0) return makeClay({});
    const sorted = [...col].sort((a, b) => a - b);
    const sum = col.reduce((a, b) => a + b, 0);
    const mean = sum / col.length;
    const variance = col.reduce((a, b) => a + (b - mean) ** 2, 0) / col.length;
    return makeClay({
      count: fromF(col.length), mean: fromF(mean), std: fromF(Math.sqrt(variance)),
      min: fromF(sorted[0]), max: fromF(sorted[sorted.length - 1]),
      q25: fromF(sorted[Math.floor(sorted.length * 0.25)]),
      q50: fromF(sorted[Math.floor(sorted.length * 0.5)]),
      q75: fromF(sorted[Math.floor(sorted.length * 0.75)]),
    });
  }

  toCSV() {
    const lines = [this.colNames.join(',')];
    for (let i = 0; i < this.rowCount; i++) {
      lines.push(this.colNames.map(n => {
        const v = this.columns[n][i];
        return v instanceof Rational ? v.toString() : String(v ?? '');
      }).join(','));
    }
    return lines.join('\n');
  }

  toJSON() {
    const rows = [];
    for (let i = 0; i < this.rowCount; i++) {
      const row = {};
      for (const n of this.colNames) {
        const v = this.columns[n][i];
        row[n] = v instanceof Rational ? v.toFloat() : v;
      }
      rows.push(row);
    }
    return JSON.stringify(rows, null, 2);
  }

  head(n = 5) { return this._slice(0, n); }
  tail(n = 5) { return this._slice(Math.max(0, this.rowCount - n), this.rowCount); }
  _slice(start, end) {
    const cols = {};
    for (const n of this.colNames) cols[n] = this.columns[n].slice(start, end);
    return new DataFrame(cols);
  }

  shape() { return makeClay({ rows: fromF(this.rowCount), cols: fromF(this.colNames.length) }); }
}

// ── Tensor Operations (2D matrix with exact Rational) ────────────────────

function tensorCreate(rows, cols, fill = 0) {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => toR(fill)));
}

function tensorFromArray(arr) {
  return arr.map(row => row.map(toR));
}

function tensorAdd(A, B) {
  return A.map((row, i) => row.map((v, j) => v instanceof Rational ? v.add(toR(B[i][j])) : toR(v).add(toR(B[i][j]))));
}

function tensorMul(A, B) {
  const m = A.length, n = B[0].length, p = B.length;
  const C = tensorCreate(m, n);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++)
      for (let k = 0; k < p; k++)
        C[i][j] = C[i][j].add(toR(A[i][k]).mul(toR(B[k][j])));
  return C;
}

function tensorTranspose(A) {
  if (A.length === 0) return [];
  return A[0].map((_, j) => A.map(row => row[j]));
}

function tensorDot(a, b) {
  let sum = new Rational(0);
  for (let i = 0; i < a.length; i++) sum = sum.add(toR(a[i]).mul(toR(b[i])));
  return sum;
}

// ── Statistics ───────────────────────────────────────────────────────────

function correlation(x, y) {
  const n = Math.min(x.length, y.length);
  const xf = x.slice(0, n).map(toF), yf = y.slice(0, n).map(toF);
  const mx = xf.reduce((a, b) => a + b) / n, my = yf.reduce((a, b) => a + b) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xf[i] - mx) * (yf[i] - my);
    dx += (xf[i] - mx) ** 2;
    dy += (yf[i] - my) ** 2;
  }
  return dx * dy === 0 ? 0 : num / Math.sqrt(dx * dy);
}

function linreg(x, y) {
  const n = Math.min(x.length, y.length);
  const xf = x.slice(0, n).map(toF), yf = y.slice(0, n).map(toF);
  const mx = xf.reduce((a, b) => a + b) / n, my = yf.reduce((a, b) => a + b) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xf[i] - mx) * (yf[i] - my); den += (xf[i] - mx) ** 2; }
  const slope = den === 0 ? 0 : num / den;
  const intercept = my - slope * mx;
  const r = correlation(x, y);
  return makeClay({ slope: fromF(slope), intercept: fromF(intercept), r_squared: fromF(r * r) });
}

// ── Module Registration ──────────────────────────────────────────────────

const DataSciModule = {
  // DataFrame
  dataframe: bi(a => {
    if (a[0] && a[0].__clay) {
      const cols = {};
      for (const [k, v] of a[0].__data) cols[k] = Array.isArray(v) ? v : [v];
      return new DataFrame(cols);
    }
    return new DataFrame({});
  }),
  from_csv: bi(a => {
    const lines = String(a[0]).trim().split('\n');
    if (lines.length < 2) return new DataFrame({});
    const headers = lines[0].split(',').map(h => h.trim());
    const cols = {};
    for (const h of headers) cols[h] = [];
    for (let i = 1; i < lines.length; i++) {
      const vals = lines[i].split(',');
      for (let j = 0; j < headers.length; j++) {
        const v = (vals[j] || '').trim();
        const num = Number(v);
        cols[headers[j]].push(isNaN(num) ? v : new Rational(num));
      }
    }
    return new DataFrame(cols);
  }),
  shape: bi(a => a[0]?.__dataframe ? a[0].shape() : null),
  col: bi(a => a[0]?.__dataframe ? a[0].col(String(a[1])) : []),
  row: bi(a => a[0]?.__dataframe ? a[0].row(Number(a[1]) || 0) : null),
  head: bi(a => a[0]?.__dataframe ? a[0].head(a[1] ? toF(a[1]) : 5) : null),
  tail: bi(a => a[0]?.__dataframe ? a[0].tail(a[1] ? toF(a[1]) : 5) : null),
  select: bi(a => a[0]?.__dataframe ? a[0].select(...(a.slice(1).map(String))) : null),
  sort_by: bi(a => a[0]?.__dataframe ? a[0].sortBy(String(a[1]), a[2] !== false) : null),
  add_col: bi(a => a[0]?.__dataframe ? a[0].addColumn(String(a[1]), a[2]) : null),
  describe: bi(a => a[0]?.__dataframe ? a[0].describe(String(a[1])) : null),
  to_csv: bi(a => a[0]?.__dataframe ? a[0].toCSV() : ''),
  to_json: bi(a => a[0]?.__dataframe ? a[0].toJSON() : '[]'),

  // Tensor
  tensor: bi(a => tensorFromArray(a[0] || [])),
  tensor_add: bi(a => tensorAdd(a[0], a[1])),
  tensor_mul: bi(a => tensorMul(a[0], a[1])),
  tensor_transpose: bi(a => tensorTranspose(a[0])),
  tensor_dot: bi(a => tensorDot(a[0], a[1])),
  zeros: bi(a => tensorCreate(toF(a[0]), toF(a[1]), 0)),
  ones: bi(a => tensorCreate(toF(a[0]), toF(a[1]), 1)),
  identity_matrix: bi(a => { const n = toF(a[0]); return Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>new Rational(i===j?1:0))); }),

  // Statistics
  mean: bi(a => { const arr = (a[0]||[]).map(toF); return fromF(arr.reduce((s,v)=>s+v,0)/arr.length); }),
  median: bi(a => { const s = (a[0]||[]).map(toF).sort((x,y)=>x-y); return fromF(s.length%2?s[Math.floor(s.length/2)]:(s[s.length/2-1]+s[s.length/2])/2); }),
  std: bi(a => { const arr=(a[0]||[]).map(toF); const m=arr.reduce((s,v)=>s+v,0)/arr.length; return fromF(Math.sqrt(arr.reduce((s,v)=>s+(v-m)**2,0)/arr.length)); }),
  variance: bi(a => { const arr=(a[0]||[]).map(toF); const m=arr.reduce((s,v)=>s+v,0)/arr.length; return fromF(arr.reduce((s,v)=>s+(v-m)**2,0)/arr.length); }),
  correlation: bi(a => fromF(correlation(a[0]||[], a[1]||[]))),
  linreg: bi(a => linreg(a[0]||[], a[1]||[])),
  percentile: bi(a => { const s=(a[0]||[]).map(toF).sort((x,y)=>x-y); const p=toF(a[1])/100; return fromF(s[Math.floor(s.length*p)]||0); }),
  histogram: bi(a => { const arr=(a[0]||[]).map(toF); const bins=toF(a[1])||10; const min=Math.min(...arr),max=Math.max(...arr),w=(max-min)/bins; const h=Array(bins).fill(0); for(const v of arr){const b=Math.min(Math.floor((v-min)/w),bins-1);h[b]++;} return h.map(fromF); }),
  normalize: bi(a => { const arr=(a[0]||[]).map(toF); const min=Math.min(...arr),max=Math.max(...arr),r=max-min||1; return arr.map(v=>fromF((v-min)/r)); }),
  // v1.2: Production DataFrame operations
  merge: bi(a => {
    if (!a[0]?.__dataframe || !a[1]?.__dataframe) return null;
    const left = a[0], right = a[1], on = String(a[2] || 'id');
    const cols = {};
    for (const n of [...new Set([...left.colNames, ...right.colNames])]) cols[n] = [];
    for (let i = 0; i < left.rowCount; i++) {
      const key = left.columns[on]?.[i];
      for (let j = 0; j < right.rowCount; j++) {
        const rkey = right.columns[on]?.[j];
        const match = (key instanceof Rational && rkey instanceof Rational) ? key.eq(rkey) : key === rkey;
        if (match) {
          for (const n of left.colNames) cols[n].push(left.columns[n][i]);
          for (const n of right.colNames) if (!left.colNames.includes(n)) cols[n].push(right.columns[n][j]);
        }
      }
    }
    return new DataFrame(cols);
  }),
  rename: bi(a => {
    if (!a[0]?.__dataframe) return null;
    const cols = {};
    for (const n of a[0].colNames) {
      const newName = a[1]?.__clay ? (a[1].__data.get(n) || n) : n;
      cols[String(newName)] = [...a[0].columns[n]];
    }
    return new DataFrame(cols);
  }),
  apply: bi(a => {
    if (!a[0]?.__dataframe) return null;
    const colName = String(a[1]), fn = a[2];
    const col = a[0].columns[colName];
    if (!col) return a[0];
    const newCol = col.map(v => { try { return fn.__builtin ? fn.fn([v]) : v; } catch(_) { return v; } });
    return a[0].addColumn(colName, newCol);
  }),
  drop_col: bi(a => {
    if (!a[0]?.__dataframe) return null;
    const name = String(a[1]);
    const cols = {};
    for (const n of a[0].colNames) if (n !== name) cols[n] = [...a[0].columns[n]];
    return new DataFrame(cols);
  }),
  sample: bi(a => {
    if (!a[0]?.__dataframe) return null;
    const n = Math.min(toF(a[1]) || 5, a[0].rowCount);
    const indices = [];
    const used = new Set();
    while (indices.length < n) { const i = Math.floor(Math.random() * a[0].rowCount); if (!used.has(i)) { used.add(i); indices.push(i); } }
    const cols = {};
    for (const name of a[0].colNames) cols[name] = indices.map(i => a[0].columns[name][i]);
    return new DataFrame(cols);
  }),
  value_counts: bi(a => {
    if (!a[0]?.__dataframe) return null;
    const col = a[0].columns[String(a[1])];
    if (!col) return makeClay({});
    const counts = new Map();
    for (const v of col) { const k = v instanceof Rational ? v.toString() : String(v); counts.set(k, (counts.get(k) || 0) + 1); }
    const m = new Map();
    for (const [k,v] of counts) m.set(k, fromF(v));
    return { __clay: true, __data: m };
  }),
  // Covariance matrix
  cov: bi(a => {
    const cols = (a[0] || []).map(col => (col || []).map(toF));
    const n = cols.length;
    if (n === 0) return [];
    const len = cols[0].length;
    const means = cols.map(c => c.reduce((s,v)=>s+v,0)/len);
    return cols.map((ci,i) => cols.map((cj,j) => {
      let sum = 0;
      for (let k = 0; k < len; k++) sum += (ci[k]-means[i]) * (cj[k]-means[j]);
      return fromF(sum / len);
    }));
  }),

  // v2.0: Matrix determinant (exact for small matrices)
  det: bi(a => {
    const mat = a[0];
    if (!Array.isArray(mat) || !Array.isArray(mat[0])) throw new Error('det requires a 2D matrix');
    const n = mat.length;
    const m = mat.map(row => row.map(toF));
    if (n === 1) return fromF(m[0][0]);
    if (n === 2) return fromF(m[0][0]*m[1][1] - m[0][1]*m[1][0]);
    if (n === 3) return fromF(
      m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1]) -
      m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0]) +
      m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0])
    );
    // LU decomposition for larger
    const lu = m.map(r => [...r]);
    let det = 1;
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i+1; k < n; k++) if (Math.abs(lu[k][i]) > Math.abs(lu[maxRow][i])) maxRow = k;
      if (maxRow !== i) { [lu[i], lu[maxRow]] = [lu[maxRow], lu[i]]; det *= -1; }
      if (Math.abs(lu[i][i]) < 1e-15) return fromF(0);
      det *= lu[i][i];
      for (let k = i+1; k < n; k++) {
        const factor = lu[k][i] / lu[i][i];
        for (let j = i; j < n; j++) lu[k][j] -= factor * lu[i][j];
      }
    }
    return fromF(det);
  }),

  // v2.0: Matrix inverse (Gauss-Jordan)
  mat_inverse: bi(a => {
    const mat = a[0];
    if (!Array.isArray(mat)) throw new Error('mat_inverse requires a 2D matrix');
    const n = mat.length;
    const aug = mat.map((row, i) => [...row.map(toF), ...Array(n).fill(0).map((_, j) => i === j ? 1 : 0)]);
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i+1; k < n; k++) if (Math.abs(aug[k][i]) > Math.abs(aug[maxRow][i])) maxRow = k;
      [aug[i], aug[maxRow]] = [aug[maxRow], aug[i]];
      if (Math.abs(aug[i][i]) < 1e-15) throw new Error('Matrix is singular');
      const pivot = aug[i][i];
      for (let j = 0; j < 2*n; j++) aug[i][j] /= pivot;
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const factor = aug[k][i];
        for (let j = 0; j < 2*n; j++) aug[k][j] -= factor * aug[i][j];
      }
    }
    return aug.map(row => row.slice(n).map(fromF));
  }),

  // v2.0: Matrix multiply
  mat_mul: bi(a => {
    const A = a[0], B = a[1];
    if (!Array.isArray(A) || !Array.isArray(B)) throw new Error('mat_mul requires two 2D matrices');
    const m = A.length, n = B[0].length, p = B.length;
    const result = Array.from({length: m}, () => Array(n).fill(0));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < n; j++)
        for (let k = 0; k < p; k++)
          result[i][j] += toF(A[i][k]) * toF(B[k][j]);
    return result.map(row => row.map(fromF));
  }),

  // v2.0: Eigenvalue approximation (power iteration for dominant eigenvalue)
  eigenvalue: bi(a => {
    const mat = a[0];
    if (!Array.isArray(mat)) throw new Error('eigenvalue requires a 2D matrix');
    const n = mat.length;
    const m = mat.map(r => r.map(toF));
    let v = Array(n).fill(1);
    let eigenval = 0;
    for (let iter = 0; iter < 100; iter++) {
      const mv = v.map((_, i) => m[i].reduce((s, val, j) => s + val * v[j], 0));
      const norm = Math.sqrt(mv.reduce((s, x) => s + x*x, 0));
      if (norm < 1e-15) break;
      v = mv.map(x => x / norm);
      eigenval = v.reduce((s, vi, i) => s + vi * m[i].reduce((s2, val, j) => s2 + val * v[j], 0), 0);
    }
    return fromF(eigenval);
  }),

  // v2.0: Matrix trace
  mat_trace: bi(a => {
    const mat = a[0];
    if (!Array.isArray(mat)) throw new Error('mat_trace requires a 2D matrix');
    let sum = 0;
    for (let i = 0; i < Math.min(mat.length, mat[0]?.length || 0); i++) sum += toF(mat[i][i]);
    return fromF(sum);
  }),

  // v2.0: Matrix transpose
  mat_transpose: bi(a => {
    const mat = a[0];
    if (!Array.isArray(mat) || !Array.isArray(mat[0])) throw new Error('mat_transpose requires a 2D matrix');
    return mat[0].map((_, j) => mat.map(row => row[j]));
  }),

  // v2.0: K-means clustering
  kmeans: bi(a => {
    const data = a[0]; // reed of reeds (points)
    const k = toF(a[1]) || 3;
    const maxIter = toF(a[2]) || 100;
    if (!Array.isArray(data) || data.length === 0) throw new Error('kmeans requires non-empty data');
    const dim = Array.isArray(data[0]) ? data[0].length : 1;
    const pts = data.map(p => Array.isArray(p) ? p.map(toF) : [toF(p)]);

    // Initialize centroids randomly
    const centroids = [];
    const used = new Set();
    for (let i = 0; i < k; i++) {
      let idx;
      do { idx = Math.floor(Math.random() * pts.length); } while (used.has(idx) && used.size < pts.length);
      used.add(idx);
      centroids.push([...pts[idx]]);
    }

    let assignments = new Array(pts.length).fill(0);
    for (let iter = 0; iter < maxIter; iter++) {
      // Assign points to nearest centroid
      const newAssign = pts.map(p => {
        let bestK = 0, bestDist = Infinity;
        for (let ci = 0; ci < k; ci++) {
          let d = 0;
          for (let di = 0; di < dim; di++) d += (p[di] - centroids[ci][di]) ** 2;
          if (d < bestDist) { bestDist = d; bestK = ci; }
        }
        return bestK;
      });

      // Check convergence
      if (newAssign.every((v, i) => v === assignments[i])) break;
      assignments = newAssign;

      // Update centroids
      for (let ci = 0; ci < k; ci++) {
        const members = pts.filter((_, i) => assignments[i] === ci);
        if (members.length === 0) continue;
        for (let di = 0; di < dim; di++) {
          centroids[ci][di] = members.reduce((s, p) => s + p[di], 0) / members.length;
        }
      }
    }

    return {
      __clay: true,
      __data: new Map([
        ['centroids', centroids.map(c => c.map(fromF))],
        ['assignments', assignments.map(a => fromF(a))],
        ['k', fromF(k)],
      ])
    };
  }),

  // v2.0: PCA (principal component analysis) — returns top component
  pca: bi(a => {
    const data = a[0];
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('pca requires 2D data');
    const n = data.length, d = data[0].length;
    const pts = data.map(r => r.map(toF));

    // Center data
    const means = Array(d).fill(0);
    for (const p of pts) for (let i = 0; i < d; i++) means[i] += p[i] / n;
    const centered = pts.map(p => p.map((v, i) => v - means[i]));

    // Covariance matrix
    const cov = Array.from({length: d}, () => Array(d).fill(0));
    for (const p of centered) for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) cov[i][j] += p[i] * p[j] / n;

    // Power iteration for first principal component
    let v = Array(d).fill(1);
    for (let iter = 0; iter < 100; iter++) {
      const mv = v.map((_, i) => cov[i].reduce((s, val, j) => s + val * v[j], 0));
      const norm = Math.sqrt(mv.reduce((s, x) => s + x*x, 0));
      if (norm < 1e-15) break;
      v = mv.map(x => x / norm);
    }

    // Project data onto first component
    const projected = centered.map(p => p.reduce((s, val, i) => s + val * v[i], 0));

    return {
      __clay: true,
      __data: new Map([
        ['component', v.map(fromF)],
        ['projected', projected.map(fromF)],
        ['explained_variance', fromF(v.reduce((s, vi, i) => s + vi * cov[i].reduce((s2, val, j) => s2 + val * v[j], 0), 0))],
      ])
    };
  }),
};

module.exports = { DataSciModule, DataFrame };
