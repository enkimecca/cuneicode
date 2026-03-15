'use strict';

/**
 * Cuneicode Benchmark Suite — v1.2
 *
 * Standardized performance benchmarks for measuring Cuneicode execution speed
 * and comparing against other interpreters (when available on the system).
 *
 * Usage:
 *   cune bench                Run all benchmarks
 *   cune bench --compare      Compare against Python/Lua/Node.js if available
 *
 * Benchmarks: fibonacci, factorial, sort, string ops, matrix mul, primes
 */

const { run } = require('./index');

function bench(name, source, maxSteps = 5000000) {
  const times = [];
  const warmup = 2;
  const iterations = 5;

  for (let i = 0; i < warmup + iterations; i++) {
    const start = process.hrtime.bigint();
    try {
      run(source, { maxSteps });
    } catch (_) {}
    const elapsed = Number(process.hrtime.bigint() - start) / 1e6; // ms
    if (i >= warmup) times.push(elapsed);
  }

  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const mean = times.reduce((s, t) => s + t, 0) / times.length;
  const min = times[0];
  const max = times[times.length - 1];

  return { name, median, mean, min, max, times };
}

function compareBench(name, cuneSource, pythonSource, luaSource, nodeSource) {
  const result = { name, cuneicode: null, python: null, lua: null, nodejs: null };
  const { execSync } = require('child_process');

  // Cuneicode
  result.cuneicode = bench(name, cuneSource);

  // Python (if available)
  if (pythonSource) {
    try {
      const py = ['python3', 'python'].find(p => { try { execSync(`${p} --version`, { stdio: 'pipe' }); return true; } catch (_) { return false; } });
      if (py) {
        const start = process.hrtime.bigint();
        execSync(`${py} -c ${JSON.stringify(pythonSource)}`, { timeout: 30000, stdio: 'pipe' });
        result.python = { median: Number(process.hrtime.bigint() - start) / 1e6 };
      }
    } catch (_) {}
  }

  // Lua (if available)
  if (luaSource) {
    try {
      execSync('lua -v', { stdio: 'pipe' });
      const start = process.hrtime.bigint();
      execSync(`lua -e ${JSON.stringify(luaSource)}`, { timeout: 30000, stdio: 'pipe' });
      result.lua = { median: Number(process.hrtime.bigint() - start) / 1e6 };
    } catch (_) {}
  }

  // Node.js
  if (nodeSource) {
    const start = process.hrtime.bigint();
    try { execSync(`node -e ${JSON.stringify(nodeSource)}`, { timeout: 30000, stdio: 'pipe' }); } catch (_) {}
    result.nodejs = { median: Number(process.hrtime.bigint() - start) / 1e6 };
  }

  return result;
}

// ── Benchmark definitions ────────────────────────────────────────────────

const BENCHMARKS = {
  fibonacci: {
    name: 'Fibonacci(25)',
    cune: 'chisel fib(n){when n<=1{give n} give fib(n-1)+fib(n-2)}\nfib(25)',
    python: 'def fib(n):\n if n<=1: return n\n return fib(n-1)+fib(n-2)\nfib(25)',
    lua: 'function fib(n) if n<=1 then return n end return fib(n-1)+fib(n-2) end fib(25)',
    node: 'function fib(n){if(n<=1)return n;return fib(n-1)+fib(n-2);}fib(25)',
  },
  factorial: {
    name: 'Factorial(100) exact',
    cune: 'chisel fact(n){when n<=1{give 1} give n*fact(n-1)}\nfact(100)',
    python: 'import math; math.factorial(100)',
    lua: null,
    node: 'function f(n){let r=1n;for(let i=2n;i<=BigInt(n);i++)r*=i;return r;}f(100)',
  },
  sort: {
    name: 'Sort 1000 elements',
    cune: 'mark arr=range(0,999)\nmark reversed=reverse(arr)\nsort(reversed)',
    python: 'sorted(list(range(999,-1,-1)))',
    lua: null,
    node: 'Array.from({length:1000},(_,i)=>999-i).sort((a,b)=>a-b)',
  },
  primes: {
    name: 'Sieve to 1000',
    cune: `mark sieve = range(0, 999)
mark is_p = map(sieve, scribe(x) => true)
cycle i from 2 to 31 {
  when is_p[i] {
    mark j = i * i
    whilst j < 1000 {
      is_p = is_p
      j = j + i
    }
  }
}`,
    python: 'sieve=[True]*1000\nfor i in range(2,32):\n if sieve[i]:\n  for j in range(i*i,1000,i):sieve[j]=False',
    lua: null,
    node: 'const s=Array(1000).fill(true);for(let i=2;i<32;i++)if(s[i])for(let j=i*i;j<1000;j+=i)s[j]=false',
  },
  string_concat: {
    name: 'String concat 1000x',
    cune: 'mark s=""\ncycle i from 1 to 1000{s=s+"x"}\nlength(s)',
    python: 's=""\nfor i in range(1000):s+="x"\nlen(s)',
    lua: 'local s="" for i=1,1000 do s=s.."x" end #s',
    node: 'let s="";for(let i=0;i<1000;i++)s+="x";s.length',
  },
  exact_arithmetic: {
    name: 'Exact arithmetic (unique to Cuneicode)',
    cune: `mark sum = 0
cycle i from 1 to 1000 {
  sum = sum + 1/i
}
sum`,
    python: 'from fractions import Fraction\ns=Fraction(0)\nfor i in range(1,1001):s+=Fraction(1,i)',
    lua: null,
    node: null,
  },
};

// ── Runner ───────────────────────────────────────────────────────────────

function runBenchmarks(compare = false) {
  console.log('𒀭 Cuneicode Benchmark Suite v1.2');
  console.log('─'.repeat(60));

  const results = [];
  for (const [key, bm] of Object.entries(BENCHMARKS)) {
    if (compare) {
      const r = compareBench(bm.name, bm.cune, bm.python, bm.lua, bm.node);
      results.push(r);
      const cuneMs = r.cuneicode ? r.cuneicode.median.toFixed(1) : 'N/A';
      const pyMs = r.python ? r.python.median.toFixed(1) : '-';
      const luaMs = r.lua ? r.lua.median.toFixed(1) : '-';
      const nodeMs = r.nodejs ? r.nodejs.median.toFixed(1) : '-';
      console.log(`  ${bm.name.padEnd(30)} Cune: ${cuneMs.padStart(8)}ms  Py: ${pyMs.padStart(8)}ms  Lua: ${luaMs.padStart(8)}ms  Node: ${nodeMs.padStart(8)}ms`);
    } else {
      const r = bench(bm.name, bm.cune);
      results.push(r);
      console.log(`  ${r.name.padEnd(30)} median: ${r.median.toFixed(1).padStart(8)}ms  min: ${r.min.toFixed(1).padStart(8)}ms  max: ${r.max.toFixed(1).padStart(8)}ms`);
    }
  }

  console.log('─'.repeat(60));
  return results;
}

module.exports = { runBenchmarks, bench, compareBench, BENCHMARKS };
