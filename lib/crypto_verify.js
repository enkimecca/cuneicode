'use strict';

/**
 * Cuneicode Crypto Verification Library — v1.2
 *
 * Provides exact modular arithmetic, prime testing, elliptic curve point
 * operations, and protocol verification primitives — all using Cuneicode's
 * exact rational/BigInt arithmetic with zero floating-point drift.
 *
 * Registered as CryptoVerify namespace.
 */

const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const toBI = (v) => {
  if (typeof v === 'bigint') return v;
  if (v instanceof Rational) return v.n / v.d; // integer rationals
  return BigInt(Math.floor(Number(v) || 0));
};
const fromBI = (n) => new Rational(n, 1n);
const makeClay = (obj) => {
  const m = new Map();
  for (const [k, v] of Object.entries(obj)) m.set(k, v);
  return { __clay: true, __data: m };
};

// ── Modular Arithmetic (exact BigInt) ────────────────────────────────────

function modpow(base, exp, mod) {
  base = ((base % mod) + mod) % mod;
  let result = 1n;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
    exp >>= 1n;
  }
  return result;
}

function modinv(a, m) {
  let [old_r, r] = [a, m];
  let [old_s, s] = [1n, 0n];
  while (r !== 0n) {
    const q = old_r / r;
    [old_r, r] = [r, old_r - q * r];
    [old_s, s] = [s, old_s - q * s];
  }
  if (old_r !== 1n) return null; // not invertible
  return ((old_s % m) + m) % m;
}

function gcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b > 0n) { const t = a % b; a = b; b = t; } return a; }

// ── Primality Testing ────────────────────────────────────────────────────

function millerRabin(n, k = 20) {
  if (n < 2n) return false;
  if (n === 2n || n === 3n) return true;
  if (n % 2n === 0n) return false;

  let d = n - 1n, r = 0n;
  while (d % 2n === 0n) { d /= 2n; r++; }

  for (let i = 0; i < k; i++) {
    // Deterministic witnesses for n < 3,317,044,064,679,887,385,961,981
    const witnesses = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
    const a = witnesses[i % witnesses.length];
    if (a >= n) continue;

    let x = modpow(a, d, n);
    if (x === 1n || x === n - 1n) continue;

    let cont = false;
    for (let j = 0n; j < r - 1n; j++) {
      x = (x * x) % n;
      if (x === n - 1n) { cont = true; break; }
    }
    if (!cont) return false;
  }
  return true;
}

function nextPrime(n) {
  if (n < 2n) return 2n;
  let candidate = n % 2n === 0n ? n + 1n : n + 2n;
  while (!millerRabin(candidate)) candidate += 2n;
  return candidate;
}

// ── Elliptic Curve Operations (Weierstrass y²=x³+ax+b mod p) ────────────

function ecAdd(P, Q, a, p) {
  if (!P) return Q;
  if (!Q) return P;
  const [px, py] = P, [qx, qy] = Q;
  if (px === qx && py === ((p - qy) % p)) return null; // point at infinity

  let lam;
  if (px === qx && py === qy) {
    // Point doubling
    const num = (3n * px * px + a) % p;
    const den = modinv((2n * py) % p, p);
    if (den === null) return null;
    lam = (num * den) % p;
  } else {
    const num = ((qy - py) % p + p) % p;
    const den = modinv(((qx - px) % p + p) % p, p);
    if (den === null) return null;
    lam = (num * den) % p;
  }

  const rx = ((lam * lam - px - qx) % p + p) % p;
  const ry = ((lam * (px - rx) - py) % p + p) % p;
  return [rx, ry];
}

function ecMul(k, P, a, p) {
  let result = null;
  let addend = P;
  while (k > 0n) {
    if (k & 1n) result = ecAdd(result, addend, a, p);
    addend = ecAdd(addend, addend, a, p);
    k >>= 1n;
  }
  return result;
}

function ecOnCurve(P, a, b, p) {
  if (!P) return true; // point at infinity
  const [x, y] = P;
  const lhs = (y * y) % p;
  const rhs = ((x * x * x + a * x + b) % p + p) % p;
  return lhs === rhs;
}

// ── Hash Chain Verification ──────────────────────────────────────────────

function hashChainVerify(chain) {
  // Verify that each element is the hash of the previous
  const crypto = require('crypto');
  for (let i = 1; i < chain.length; i++) {
    const expected = crypto.createHash('sha256').update(String(chain[i - 1])).digest('hex');
    if (chain[i] !== expected) return { valid: false, broken_at: i, expected, got: chain[i] };
  }
  return { valid: true, length: chain.length };
}

// ── Shamir's Secret Sharing (exact over finite field) ────────────────────

function shamirSplit(secret, n, k, prime) {
  // Generate random polynomial of degree k-1 with constant term = secret
  const coeffs = [secret];
  for (let i = 1; i < k; i++) {
    // Random coefficient in [1, prime-1]
    const bytes = require('crypto').randomBytes(8);
    const rand = BigInt('0x' + bytes.toString('hex')) % (prime - 1n) + 1n;
    coeffs.push(rand);
  }

  const shares = [];
  for (let x = 1n; x <= BigInt(n); x++) {
    let y = 0n;
    for (let i = 0; i < coeffs.length; i++) {
      y = (y + coeffs[i] * modpow(x, BigInt(i), prime)) % prime;
    }
    shares.push([x, y]);
  }
  return shares;
}

function shamirReconstruct(shares, prime) {
  let secret = 0n;
  const k = shares.length;
  for (let i = 0; i < k; i++) {
    let num = 1n, den = 1n;
    for (let j = 0; j < k; j++) {
      if (i === j) continue;
      num = (num * (-shares[j][0]) % prime + prime) % prime;
      den = (den * ((shares[i][0] - shares[j][0]) % prime + prime)) % prime;
    }
    const lagrange = (num * modinv(den, prime)) % prime;
    secret = (secret + shares[i][1] * lagrange) % prime;
  }
  return (secret + prime) % prime;
}

// ── Module Registration ──────────────────────────────────────────────────

const CryptoVerifyModule = {
  // Modular arithmetic
  modpow: bi(a => fromBI(modpow(toBI(a[0]), toBI(a[1]), toBI(a[2])))),
  modinv: bi(a => { const r = modinv(toBI(a[0]), toBI(a[1])); return r !== null ? fromBI(r) : null; }),
  gcd: bi(a => fromBI(gcd(toBI(a[0]), toBI(a[1])))),

  // Primality
  is_prime: bi(a => millerRabin(toBI(a[0]))),
  next_prime: bi(a => fromBI(nextPrime(toBI(a[0])))),

  // Elliptic curves
  ec_add: bi(a => {
    const P = a[0] ? [toBI(a[0][0] || a[0].__data?.get('x')), toBI(a[0][1] || a[0].__data?.get('y'))] : null;
    const Q = a[1] ? [toBI(a[1][0] || a[1].__data?.get('x')), toBI(a[1][1] || a[1].__data?.get('y'))] : null;
    const curve_a = toBI(a[2]), p = toBI(a[3]);
    const R = ecAdd(P, Q, curve_a, p);
    return R ? makeClay({ x: fromBI(R[0]), y: fromBI(R[1]) }) : null;
  }),
  ec_mul: bi(a => {
    const k = toBI(a[0]);
    const P = a[1] ? [toBI(a[1][0] || a[1].__data?.get('x')), toBI(a[1][1] || a[1].__data?.get('y'))] : null;
    const curve_a = toBI(a[2]), p = toBI(a[3]);
    const R = ecMul(k, P, curve_a, p);
    return R ? makeClay({ x: fromBI(R[0]), y: fromBI(R[1]) }) : null;
  }),
  ec_on_curve: bi(a => {
    const P = a[0] ? [toBI(a[0][0] || a[0].__data?.get('x')), toBI(a[0][1] || a[0].__data?.get('y'))] : null;
    return ecOnCurve(P, toBI(a[1]), toBI(a[2]), toBI(a[3]));
  }),

  // Hash chains
  hash_chain: bi(a => {
    const crypto = require('crypto');
    const seed = String(a[0]);
    const length = Number(a[1]) || 10;
    const chain = [seed];
    for (let i = 1; i < length; i++) {
      chain.push(crypto.createHash('sha256').update(chain[i - 1]).digest('hex'));
    }
    return chain;
  }),
  verify_chain: bi(a => {
    if (!Array.isArray(a[0])) return makeClay({ valid: false, error: 'not an array' });
    const result = hashChainVerify(a[0]);
    return makeClay({ valid: result.valid, length: fromBI(BigInt(result.length || 0)) });
  }),

  // Shamir's Secret Sharing
  shamir_split: bi(a => {
    const secret = toBI(a[0]), n = Number(a[1]) || 5, k = Number(a[2]) || 3;
    const prime = a[3] ? toBI(a[3]) : nextPrime(secret * 1000n);
    const shares = shamirSplit(secret, n, k, prime);
    return shares.map(([x, y]) => makeClay({ x: fromBI(x), y: fromBI(y) }));
  }),
  shamir_reconstruct: bi(a => {
    if (!Array.isArray(a[0])) return null;
    const shares = a[0].map(s => [toBI(s.__data?.get('x') || s[0]), toBI(s.__data?.get('y') || s[1])]);
    const prime = toBI(a[1]);
    return fromBI(shamirReconstruct(shares, prime));
  }),

  // Commitment scheme (hash-based)
  commit: bi(a => {
    const crypto = require('crypto');
    const value = String(a[0]);
    const nonce = a[1] ? String(a[1]) : crypto.randomBytes(32).toString('hex');
    const commitment = crypto.createHash('sha256').update(value + ':' + nonce).digest('hex');
    return makeClay({ commitment, nonce, value });
  }),
  verify_commit: bi(a => {
    const crypto = require('crypto');
    const commitment = String(a[0]);
    const value = String(a[1]);
    const nonce = String(a[2]);
    const expected = crypto.createHash('sha256').update(value + ':' + nonce).digest('hex');
    return commitment === expected;
  }),

  // Zero-knowledge proof stub (Schnorr protocol)
  schnorr_prove: bi(a => {
    const x = toBI(a[0]); // secret
    const g = toBI(a[1]); // generator
    const p = toBI(a[2]); // prime
    const crypto = require('crypto');
    const r = BigInt('0x' + crypto.randomBytes(32).toString('hex')) % (p - 1n);
    const t = modpow(g, r, p);
    const y = modpow(g, x, p); // public key
    // Challenge (Fiat-Shamir heuristic)
    const c = BigInt('0x' + crypto.createHash('sha256').update(t.toString() + y.toString()).digest('hex').slice(0, 16)) % (p - 1n);
    const s = (r + c * x) % (p - 1n);
    return makeClay({ y: fromBI(y), t: fromBI(t), c: fromBI(c), s: fromBI(s) });
  }),
  schnorr_verify: bi(a => {
    const proof = a[0].__data || new Map();
    const g = toBI(a[1]), p = toBI(a[2]);
    const y = toBI(proof.get('y')), t = toBI(proof.get('t'));
    const c = toBI(proof.get('c')), s = toBI(proof.get('s'));
    const lhs = modpow(g, s, p);
    const rhs = (t * modpow(y, c, p)) % p;
    return lhs === rhs;
  }),

  // ── Standard Elliptic Curve Parameters ──
  secp256k1: bi(() => makeClay({
    name: 'secp256k1',
    p: fromBI(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2Fn),
    a: fromBI(0n),
    b: fromBI(7n),
    Gx: fromBI(0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n),
    Gy: fromBI(0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n),
    n: fromBI(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n),
    h: fromBI(1n),
  })),
  p256: bi(() => makeClay({
    name: 'P-256',
    p: fromBI(0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFFn),
    a: fromBI(0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFCn),
    b: fromBI(0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604Bn),
    Gx: fromBI(0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296n),
    Gy: fromBI(0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5n),
    n: fromBI(0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551n),
    h: fromBI(1n),
  })),
  ed25519: bi(() => makeClay({
    name: 'Ed25519',
    p: fromBI(2n**255n - 19n),
    a: fromBI(-1n),
    d: fromBI(0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3n),
    Bx: fromBI(0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51an),
    By: fromBI(0x6666666666666666666666666666666666666666666666666666666666666658n),
    n: fromBI(2n**252n + 27742317777372353535851937790883648493n),
    h: fromBI(8n),
  })),
};

module.exports = { CryptoVerifyModule, modpow, modinv, millerRabin, ecAdd, ecMul, shamirSplit, shamirReconstruct };
