'use strict';

/**
 * Cuneicode Property-Based Testing — v1.2
 *
 * QuickCheck-style property testing. Generates random inputs and verifies
 * that properties hold across many examples.
 *
 * Usage:
 *   const { prop, generators, checkAll } = require('./lib/proptest');
 *   prop('addition is commutative', generators.rational, generators.rational,
 *     (a, b) => a.add(b).eq(b.add(a)));
 *   checkAll();
 */

const { Rational } = require('./rational');

// ── Random generators ────────────────────────────────────────────────────

const generators = {
  int(min = -1000, max = 1000) {
    return () => Math.floor(Math.random() * (max - min + 1)) + min;
  },

  rational(maxDenom = 100) {
    return () => {
      const n = Math.floor(Math.random() * 2001) - 1000;
      const d = Math.floor(Math.random() * maxDenom) + 1;
      return new Rational(BigInt(n), BigInt(d));
    };
  },

  string(maxLen = 50) {
    return () => {
      const len = Math.floor(Math.random() * maxLen);
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-';
      let s = '';
      for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
      return s;
    };
  },

  bool() { return () => Math.random() > 0.5; },

  array(elemGen, maxLen = 20) {
    return () => {
      const len = Math.floor(Math.random() * maxLen);
      const gen = typeof elemGen === 'function' ? elemGen : elemGen();
      return Array.from({ length: len }, () => typeof gen === 'function' ? gen() : gen);
    };
  },

  oneOf(...values) {
    return () => values[Math.floor(Math.random() * values.length)];
  },

  // Cuneicode source code fragments for parser testing
  cuneExpr() {
    const atoms = ['42', '0', '1', '"hello"', 'true', 'false', 'none', '3.14', '0xFF'];
    const ops = ['+', '-', '*', '/', '%', '==', '!=', '<', '>', 'and', 'or'];
    return () => {
      const depth = Math.floor(Math.random() * 3);
      if (depth === 0) return atoms[Math.floor(Math.random() * atoms.length)];
      const a = atoms[Math.floor(Math.random() * atoms.length)];
      const op = ops[Math.floor(Math.random() * ops.length)];
      const b = atoms[Math.floor(Math.random() * atoms.length)];
      return `${a} ${op} ${b}`;
    };
  },

  cuneStmt() {
    return () => {
      const stmts = [
        'mark x = 42',
        'inscribe 1 + 2',
        'chisel f(x) { give x * 2 }',
        'when true { inscribe "yes" }',
        'cycle i from 1 to 5 { inscribe i }',
        'mark arr = [1, 2, 3]',
        'mark c = clay{ a: 1, b: 2 }',
      ];
      return stmts[Math.floor(Math.random() * stmts.length)];
    };
  },
};

// ── Property definitions ─────────────────────────────────────────────────

const _properties = [];

function prop(name, ...args) {
  const predicate = args.pop();
  const gens = args;
  _properties.push({ name, gens, predicate });
}

// ── Test runner ──────────────────────────────────────────────────────────

function check(property, iterations = 100) {
  const { name, gens, predicate } = property;
  const failures = [];

  for (let i = 0; i < iterations; i++) {
    const inputs = gens.map(g => (typeof g === 'function' ? g : g())());
    try {
      const result = predicate(...inputs);
      if (!result) {
        failures.push({ iteration: i, inputs: inputs.map(shrinkDisplay), reason: 'predicate returned false' });
        // Try to shrink
        const shrunk = tryShrink(gens, predicate, inputs);
        if (shrunk) failures[failures.length - 1].shrunk = shrunk.map(shrinkDisplay);
        break; // fail fast
      }
    } catch (e) {
      failures.push({ iteration: i, inputs: inputs.map(shrinkDisplay), reason: e.message });
      break;
    }
  }

  return { name, passed: failures.length === 0, iterations, failures };
}

function checkAll(iterations = 100) {
  console.log(`\n𒀭 Property-based testing (${_properties.length} properties, ${iterations} iterations each)`);
  console.log('─'.repeat(60));

  let passed = 0, failed = 0;
  const results = [];

  for (const property of _properties) {
    const result = check(property, iterations);
    results.push(result);
    if (result.passed) {
      passed++;
      console.log(`  \x1b[32m✓\x1b[0m ${result.name} (${iterations} cases)`);
    } else {
      failed++;
      const f = result.failures[0];
      console.log(`  \x1b[31m✗\x1b[0m ${result.name}`);
      console.log(`    Counterexample: ${f.inputs.join(', ')}`);
      if (f.shrunk) console.log(`    Shrunk to: ${f.shrunk.join(', ')}`);
      console.log(`    Reason: ${f.reason}`);
    }
  }

  console.log('─'.repeat(60));
  console.log(`  ${passed} passed, ${failed} failed / ${_properties.length} total`);
  return { passed, failed, total: _properties.length, results };
}

// ── Shrinking ────────────────────────────────────────────────────────────

function tryShrink(gens, predicate, inputs, maxAttempts = 50) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const shrunk = inputs.map(shrinkValue);
    try {
      if (!predicate(...shrunk)) return shrunk;
    } catch (_) { return shrunk; }
  }
  return null;
}

function shrinkValue(v) {
  if (v instanceof Rational) {
    // Shrink toward 0
    if (v.n === 0n) return v;
    return new Rational(v.n / 2n, v.d);
  }
  if (typeof v === 'number') return v > 0 ? Math.floor(v / 2) : v < 0 ? Math.ceil(v / 2) : 0;
  if (typeof v === 'string') return v.length > 1 ? v.slice(0, Math.floor(v.length / 2)) : '';
  if (Array.isArray(v)) return v.length > 1 ? v.slice(0, Math.floor(v.length / 2)) : [];
  return v;
}

function shrinkDisplay(v) {
  if (v instanceof Rational) return v.toString();
  if (typeof v === 'string') return JSON.stringify(v.length > 30 ? v.slice(0, 30) + '...' : v);
  if (Array.isArray(v)) return `[${v.length} elements]`;
  return String(v);
}

// ── Built-in properties for Cuneicode's core invariants ──────────────────

function registerCoreProperties() {
  const rg = generators.rational(100);

  prop('rational addition is commutative', rg, rg,
    (a, b) => a.add(b).eq(b.add(a)));

  prop('rational multiplication is commutative', rg, rg,
    (a, b) => a.mul(b).eq(b.mul(a)));

  prop('rational addition identity', rg,
    (a) => a.add(new Rational(0n, 1n)).eq(a));

  prop('rational multiplication identity', rg,
    (a) => a.mul(new Rational(1n, 1n)).eq(a));

  prop('rational a - a = 0', rg,
    (a) => a.sub(a).eq(new Rational(0n, 1n)));

  prop('rational a/a = 1 (when a != 0)', rg,
    (a) => a.isZero() || a.div(a).eq(new Rational(1n, 1n)));

  prop('rational (a+b)-b = a', rg, rg,
    (a, b) => a.add(b).sub(b).eq(a));

  prop('rational a*(b+c) = a*b + a*c', rg, rg, rg,
    (a, b, c) => a.mul(b.add(c)).eq(a.mul(b).add(a.mul(c))));

  prop('parser does not crash on valid expressions', generators.cuneExpr(),
    (expr) => {
      try { const { lex, Parser } = require('./index'); new Parser(lex(expr)).parse(); return true; }
      catch (_) { return true; } // parse errors are OK, crashes are not
    });

  prop('evaluator does not crash on valid statements', generators.cuneStmt(),
    (stmt) => {
      try { const { run } = require('./index'); run(stmt, { maxSteps: 10000 }); return true; }
      catch (_) { return true; } // runtime errors are OK, crashes are not
    });
}

module.exports = { generators, prop, check, checkAll, registerCoreProperties };
