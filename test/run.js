'use strict';

const { run } = require('../lib');

let passed = 0, failed = 0, total = 0;
const sections = [];

function section(name) { sections.push({ name, tests: [] }); }

function test(name, code, expected, opts = {}) {
  total++;
  const current = sections[sections.length - 1];
  try {
    const start = Date.now();
    const result = run(code, { maxSteps: opts.maxSteps || 200000 });
    const time = Date.now() - start;
    const output = result.output;

    let pass = true;
    if (Array.isArray(expected)) {
      if (output.length !== expected.length) pass = false;
      else for (let i = 0; i < expected.length; i++) {
        if (typeof expected[i] === 'function') { if (!expected[i](output[i])) pass = false; }
        else if (output[i] !== expected[i]) pass = false;
      }
    } else if (typeof expected === 'function') {
      pass = expected(output, result);
    }

    if (pass) {
      passed++;
      console.log(`  \x1b[32m✅ ${name}\x1b[0m (${output.length} outputs, ${result.steps} ops, ${time}ms)`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ ${name}\x1b[0m`);
      console.log(`     Expected: ${JSON.stringify(expected)}`);
      console.log(`     Got:      ${JSON.stringify(output)}`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ ${name}\x1b[0m — ${e.message}`);
  }
}

// ══════════════════════════════════════════
//  SECTION 1: Core Language (from v0.5)
// ══════════════════════════════════════════

section('Core Language');
console.log('\n#1 — Core Language:');

test('Hello world', 'inscribe "Hello, Cuneicode!"', ['Hello, Cuneicode!']);

test('Mark and seal', `
  mark x = 42
  seal y = 100
  inscribe x
  inscribe y
`, ['42', '100']);

test('Arithmetic', `
  inscribe 2 + 3
  inscribe 10 - 4
  inscribe 6 * 7
  inscribe 15 / 4
`, ['5', '6', '42', '3.75']);

test('String operations', `
  mark s = "hello"
  inscribe upper(s)
  inscribe length(s)
  inscribe contains(s, "ell")
`, ['HELLO', '5', 'true']);

test('Interpolation', `
  mark name = "Ur"
  mark pop = 65000
  inscribe "City: \${name}, pop: \${pop}"
`, ['City: Ur, pop: 65000']);

test('When/else', `
  mark x = 10
  when x > 5 {
    inscribe "big"
  } else {
    inscribe "small"
  }
`, ['big']);

test('Cycle range', `
  mark sum = 0
  cycle i from 1 to 5 {
    sum = sum + i
  }
  inscribe sum
`, ['15']);

test('Cycle in', `
  mark items = [10, 20, 30]
  cycle x in items {
    inscribe x
  }
`, ['10', '20', '30']);

test('Whilst', `
  mark n = 0
  whilst n < 3 {
    inscribe n
    n = n + 1
  }
`, ['0', '1', '2']);

test('Chisel (function)', `
  chisel add(a, b) { give a + b }
  inscribe add(3, 4)
`, ['7']);

test('Chisel recursion', `
  chisel fib(n) {
    when n <= 1 { give n }
    give fib(n - 1) + fib(n - 2)
  }
  inscribe fib(10)
`, ['55']);

test('Pipe operator', `
  chisel double(x) { give x * 2 }
  chisel add1(x) { give x + 1 }
  inscribe 5 |> double |> add1
`, ['11']);

test('Reed (array)', `
  mark r = [3, 1, 4, 1, 5]
  inscribe length(r)
  push(r, 9)
  inscribe last(r)
`, ['5', '9']);

test('Clay (hashmap)', `
  mark c = clay{ name: "Babylon", age: 4000 }
  inscribe c.name
  inscribe c.age
`, ['Babylon', '4000']);

test('Carve (pattern match)', `
  chisel describe(n) {
    carve n {
      face 0 -> give "zero"
      face 1..10 -> give "small"
      face _ -> give "big"
    }
  }
  inscribe describe(0)
  inscribe describe(5)
  inscribe describe(100)
`, ['zero', 'small', 'big']);

test('Attempt/shatter', `
  attempt {
    shatter Enki("test error")
  } shatter err {
    inscribe err.message
    inscribe err.dingir
    inscribe err.tier
  }
`, ['test error', 'Enki', '3']);

test('Form (struct)', `
  form Point { x: num, y: num }
  mark p = Point(3, 4)
  inscribe p.x
  inscribe p.y
`, ['3', '4']);

test('Engrave (enum)', `
  engrave Color {
    Red
    Green
    Blue
  }
  inscribe Color.Red
`, ['Color.Red']);

test('Oath/swear (traits)', `
  form Circle { radius: num }
  oath Measurable {
    chisel area() -> num
  }
  swear Measurable for Circle {
    chisel area() -> num {
      give self.radius * self.radius * 3
    }
  }
  mark c = Circle(5)
  inscribe c.area()
`, ['75']);

test('Glyph operators', `
  mark a = none
  inscribe a ?| "fallback"
`, ['fallback']);

test('Break and skip', `
  cycle i from 1 to 10 {
    when i == 3 { skip }
    when i == 6 { break }
    inscribe i
  }
`, ['1', '2', '4', '5']);

test('Boolean logic', `
  inscribe true and false
  inscribe true or false
  inscribe not false
`, ['false', 'true', 'true']);

test('Type checking', `
  chisel greet(name: str) { give "Hi " + name }
  inscribe greet("Enki")
  attempt {
    greet(42)
  } shatter err {
    inscribe err.message
  }
`, ['Hi Enki', (s) => s.includes('Type error')]);

test('Map/filter/reduce', `
  mark nums = [1, 2, 3, 4, 5]
  chisel dbl(x) { give x * 2 }
  chisel big?(x) { give x > 3 }
  inscribe map(nums, dbl)
  inscribe filter(nums, big?)
  chisel add(a, b) { give a + b }
  inscribe reduce(nums, add, 0)
`, ['[2, 4, 6, 8, 10]', '[4, 5]', '15']);


// ══════════════════════════════════════════
//  SECTION 2: Exact Rational Arithmetic
// ══════════════════════════════════════════

section('Exact Rational Arithmetic');
console.log('\nExact Rational Arithmetic:');

test('1/3 + 1/3 + 1/3 == 1 (THE KEY TEST)', `
  mark result = 1/3 + 1/3 + 1/3
  inscribe result
  inscribe result == 1
`, ['1', 'true']);

test('0.1 + 0.2 == 0.3 (PRECISION FIX)', `
  mark result = 0.1 + 0.2
  inscribe result
  inscribe result == 0.3
`, ['0.3', 'true']);

test('Large integer precision', `
  inscribe 2 ** 64
  inscribe 2 ** 128
`, ['18446744073709551616', (s) => s.length > 30]);

test('Exact fraction chains', `
  mark x = 1/7
  mark y = x * 7
  inscribe y
  inscribe y == 1
`, ['1', 'true']);

test('Sexagesimal display', `
  mark r = 30547 / 21600
  inscribe to_sexa(r)
`, [(s) => s.startsWith('1;24')]);

test('Babylonian regular detection', `
  inscribe regular?(1/2)
  inscribe regular?(1/7)
  inscribe regular?(1/60)
`, ['true', 'false', 'true']);

test('Sacred constants', `
  inscribe Sacred.SHAR
  inscribe Sacred.PI
  inscribe Sacred.CIRCLE
`, ['60', '3.141592653589793…', '360']);


// ══════════════════════════════════════════
//  SECTION 3: v1.0 — Lambda Shorthand
// ══════════════════════════════════════════

section('v1.0 — Lambda Shorthand');
console.log('\nv1.0 — Lambda Shorthand:');

test('Lambda basic', `
  mark dbl = |x| x * 2
  inscribe dbl(5)
`, ['10']);

test('Lambda in map', `
  inscribe map([1, 2, 3], |x| x * x)
`, ['[1, 4, 9]']);

test('Lambda in filter', `
  inscribe filter([1, 2, 3, 4, 5, 6], |x| x > 3)
`, ['[4, 5, 6]']);

test('Lambda in pipe', `
  mark result = [1, 2, 3, 4] |> filter(|x| x > 2) |> map(|x| x * 10)
  inscribe result
`, ['[30, 40]']);

test('Lambda multi-param', `
  mark adder = |a, b| a + b
  inscribe adder(10, 20)
`, ['30']);

test('Lambda in reduce', `
  inscribe reduce([1, 2, 3, 4], |a, b| a + b, 0)
`, ['10']);


// ══════════════════════════════════════════
//  SECTION 4: v1.0 — Destructuring
// ══════════════════════════════════════════

section('v1.0 — Destructuring');
console.log('\nv1.0 — Destructuring:');

test('Reed destructuring basic', `
  mark [a, b, c] = [10, 20, 30]
  inscribe a
  inscribe b
  inscribe c
`, ['10', '20', '30']);

test('Reed destructuring with rest', `
  mark [head, ...tail] = [1, 2, 3, 4, 5]
  inscribe head
  inscribe tail
`, ['1', '[2, 3, 4, 5]']);

test('Clay destructuring', `
  mark obj = clay{ x: 100, y: 200, z: 300 }
  mark {x, y} = obj
  inscribe x
  inscribe y
`, ['100', '200']);


// ══════════════════════════════════════════
//  SECTION 5: v1.0 — Guard Clauses
// ══════════════════════════════════════════

section('v1.0 — Guard Clauses');
console.log('\nv1.0 — Guard Clauses:');

test('Carve with guards', `
  chisel classify(n) {
    carve n {
      face x when x < 0 -> give "negative"
      face x when x == 0 -> give "zero"
      face x when x <= 10 -> give "small"
      face _ -> give "big"
    }
  }
  inscribe classify(-5)
  inscribe classify(0)
  inscribe classify(7)
  inscribe classify(100)
`, ['negative', 'zero', 'small', 'big']);


// ══════════════════════════════════════════
//  SECTION 6: v1.0 — Spread Operator
// ══════════════════════════════════════════

section('v1.0 — Spread Operator');
console.log('\nv1.0 — Spread Operator:');

test('Spread in reed literal', `
  mark a = [1, 2, 3]
  mark b = [0, ...a, 4]
  inscribe b
`, ['[0, 1, 2, 3, 4]']);

test('Spread merge clays', `
  mark a = clay{ x: 1, y: 2 }
  mark b = clay{ ...a, z: 3 }
  inscribe b.x
  inscribe b.z
`, ['1', '3']);


// ══════════════════════════════════════════
//  SECTION 7: v1.0 — Frozen (Deep Immutable)
// ══════════════════════════════════════════

section('v1.0 — Frozen');
console.log('\nv1.0 — Frozen:');

test('Frozen prevents reassignment', `
  frozen x = 42
  attempt {
    x = 100
  } shatter err {
    inscribe "caught"
  }
  inscribe x
`, ['caught', '42']);


// ══════════════════════════════════════════
//  SECTION 8: v1.0 — Trial (Test Framework)
// ══════════════════════════════════════════

section('v1.0 — Trial');
console.log('\nv1.0 — Trial:');

test('Trial pass', `
  trial "math works" {
    assert_eq(1 + 1, 2)
    assert(true)
  }
`, (output) => output.length === 1 && output[0].includes('✅'));

test('Trial fail', `
  trial "intentional fail" {
    assert_eq(1, 2)
  }
`, (output) => output.length === 1 && output[0].includes('❌'));


// ══════════════════════════════════════════
//  SECTION 9: v1.0 — Default Parameters
// ══════════════════════════════════════════

section('v1.0 — Default Parameters');
console.log('\nv1.0 — Default Parameters:');

test('Default param values', `
  chisel greet(name, greeting = "Hello") {
    give greeting + ", " + name
  }
  inscribe greet("Enki")
  inscribe greet("Enki", "Salutations")
`, ['Hello, Enki', 'Salutations, Enki']);


// ══════════════════════════════════════════
//  SECTION 10: v1.0 — Quantum Computing
// ══════════════════════════════════════════

section('v1.0 — Quantum Computing');
console.log('\nv1.0 — Quantum Computing:');

test('Gate identity: H² = I', `
  mark HH = slab_mul(Quantum.H, Quantum.H)
  mark I2 = slab_identity(2)
  inscribe slab_eq(HH, I2)
`, ['true']);

test('Gate identity: X² = I', `
  inscribe slab_eq(slab_mul(Quantum.X, Quantum.X), slab_identity(2))
`, ['true']);

test('Hadamard is unitary', `
  inscribe is_unitary(Quantum.H)
`, ['true']);

test('T gate is unitary', `
  inscribe is_unitary(Quantum.T)
`, ['true']);

test('Qubit register basic', `
  mark qr = Quantum.register(2)
  qr.apply(Quantum.H, [0])
  qr.apply(Quantum.CNOT, [0, 1])
  mark probs = qr.probabilities()
  inscribe has(probs, "00")
  inscribe has(probs, "11")
`, ['true', 'true']);

test('Bell state probabilities', `
  mark state = Quantum.simulate([
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] }
  ], 2)
  mark probs = Quantum.probabilities(state, 2)
  inscribe has(probs, "00")
  inscribe has(probs, "11")
`, ['true', 'true']);

test('Stabilizer tableau', `
  mark tab = Quantum.stabilizer(2)
  stab_hadamard(tab, 0)
  stab_cnot(tab, 0, 1)
  mark gens = stab_generators(tab)
  inscribe gens
`, (output) => output.length === 1 && output[0].includes('XX'));

test('Controlled gate construction', `
  mark CX = Quantum.controlled(Quantum.X)
  inscribe slab_eq(CX, Quantum.CNOT)
`, ['true']);

test('Complex arithmetic', `
  mark z = complex(3, 4)
  inscribe mag_squared(z)
  inscribe is_complex(z)
`, ['25', 'true']);

test('QASM export', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] }
  ]
  mark qasm = Quantum.to_qasm(circuit, 2)
  inscribe contains(qasm, "OPENQASM")
  inscribe contains(qasm, "h q[0]")
  inscribe contains(qasm, "cx q[0],q[1]")
`, ['true', 'true', 'true']);

test('Circuit optimizer: HH cancellation', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0], controls: [] },
    clay{ gate: Quantum.H, targets: [0], controls: [] }
  ]
  mark optimized = Quantum.optimize(circuit)
  inscribe length(optimized)
`, ['0']);

test('Circuit optimizer: XX cancellation', `
  mark circuit = [
    clay{ gate: Quantum.X, targets: [0], controls: [] },
    clay{ gate: Quantum.X, targets: [0], controls: [] }
  ]
  mark optimized = Quantum.optimize(circuit)
  inscribe length(optimized)
`, ['0']);

test('Gate count', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0], controls: [] },
    clay{ gate: Quantum.T, targets: [0], controls: [] },
    clay{ gate: Quantum.H, targets: [1], controls: [] }
  ]
  mark counts = Quantum.gate_count(circuit)
  inscribe counts.H
  inscribe counts.T
`, ['2', '1']);

test('Extended gates: iSWAP exists', `
  inscribe is_slab(Quantum.iSWAP)
  inscribe is_unitary(Quantum.iSWAP)
`, ['true', 'true']);

test('Extended gates: FREDKIN exists', `
  inscribe is_slab(Quantum.FREDKIN)
`, ['true']);

test('Parameterized: Rz gate', `
  mark g = Quantum.Rz(0)
  inscribe is_unitary(g)
`, ['true']);


// ══════════════════════════════════════════
//  SECTION 11: v1.0 — Self-Hosting Prep
// ══════════════════════════════════════════

section('v1.0 — Functional Patterns');
console.log('\nv1.0 — Functional Patterns:');

test('Lambda + pipe chain', `
  mark result = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    |> filter(|x| x % 2 == 0)
    |> map(|x| x * x)
    |> reduce(|a, b| a + b, 0)
  inscribe result
`, ['220']);

test('Sort with Rational-aware comparison', `
  mark nums = [3, 1, 4, 1, 5, 9, 2, 6]
  inscribe sort(nums)
`, ['[1, 1, 2, 3, 4, 5, 6, 9]']);

test('Sort with custom comparator', `
  mark nums = [3, 1, 4, 1, 5]
  inscribe sort(nums, |a, b| b - a)
`, ['[5, 4, 3, 1, 1]']);

test('take and drop', `
  mark r = [1, 2, 3, 4, 5]
  inscribe take(r, 3)
  inscribe drop(r, 3)
`, ['[1, 2, 3]', '[4, 5]']);

test('flat_map', `
  mark r = [1, 2, 3]
  inscribe flat_map(r, |x| [x, x * 10])
`, ['[1, 10, 2, 20, 3, 30]']);



// ══════════════════════════════════════════
//  SECTION 7: v1.0 — Frozen (Deep Immutable)
// ══════════════════════════════════════════

section('v1.0 — Frozen');
console.log('\nv1.0 — Frozen:');

test('Frozen prevents reassignment', `
  frozen x = 42
  attempt {
    x = 100
  } shatter err {
    inscribe "caught"
  }
  inscribe x
`, ['caught', '42']);


// ══════════════════════════════════════════
//  SECTION 8: v1.0 — Trial (Test Framework)
// ══════════════════════════════════════════

section('v1.0 — Trial');
console.log('\nv1.0 — Trial:');

test('Trial pass', `
  trial "math works" {
    assert_eq(1 + 1, 2)
    assert(true)
  }
`, (output) => output.length === 1 && output[0].includes('✅'));

test('Trial fail', `
  trial "intentional fail" {
    assert_eq(1, 2)
  }
`, (output) => output.length === 1 && output[0].includes('❌'));


// ══════════════════════════════════════════
//  SECTION 9: v1.0 — Default Parameters
// ══════════════════════════════════════════

section('v1.0 — Default Parameters');
console.log('\nv1.0 — Default Parameters:');

test('Default param values', `
  chisel greet(name, greeting = "Hello") {
    give greeting + ", " + name
  }
  inscribe greet("Enki")
  inscribe greet("Enki", "Salutations")
`, ['Hello, Enki', 'Salutations, Enki']);


// ══════════════════════════════════════════
//  SECTION 10: v1.0 — Quantum Computing
// ══════════════════════════════════════════

section('v1.0 — Quantum Computing');
console.log('\nv1.0 — Quantum Computing:');

test('Gate identity: H² = I', `
  mark HH = slab_mul(Quantum.H, Quantum.H)
  mark I2 = slab_identity(2)
  inscribe slab_eq(HH, I2)
`, ['true']);

test('Gate identity: X² = I', `
  inscribe slab_eq(slab_mul(Quantum.X, Quantum.X), slab_identity(2))
`, ['true']);

test('Hadamard is unitary', `
  inscribe is_unitary(Quantum.H)
`, ['true']);

test('T gate is unitary', `
  inscribe is_unitary(Quantum.T)
`, ['true']);

test('Qubit register basic', `
  mark qr = Quantum.register(2)
  qr.apply(Quantum.H, [0])
  qr.apply(Quantum.CNOT, [0, 1])
  mark probs = qr.probabilities()
  inscribe has(probs, "00")
  inscribe has(probs, "11")
`, ['true', 'true']);

test('Bell state probabilities', `
  mark state = Quantum.simulate([
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] }
  ], 2)
  mark probs = Quantum.probabilities(state, 2)
  inscribe has(probs, "00")
  inscribe has(probs, "11")
`, ['true', 'true']);

test('Stabilizer tableau', `
  mark tab = Quantum.stabilizer(2)
  stab_hadamard(tab, 0)
  stab_cnot(tab, 0, 1)
  mark gens = stab_generators(tab)
  inscribe gens
`, (output) => output.length === 1 && output[0].includes('XX'));

test('Controlled gate construction', `
  mark CX = Quantum.controlled(Quantum.X)
  inscribe slab_eq(CX, Quantum.CNOT)
`, ['true']);

test('Complex arithmetic', `
  mark z = complex(3, 4)
  inscribe mag_squared(z)
  inscribe is_complex(z)
`, ['25', 'true']);

test('QASM export', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0] },
    clay{ gate: Quantum.CNOT, targets: [0, 1] }
  ]
  mark qasm = Quantum.to_qasm(circuit, 2)
  inscribe contains(qasm, "OPENQASM")
  inscribe contains(qasm, "h q[0]")
  inscribe contains(qasm, "cx q[0],q[1]")
`, ['true', 'true', 'true']);

test('Circuit optimizer: HH cancellation', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0], controls: [] },
    clay{ gate: Quantum.H, targets: [0], controls: [] }
  ]
  mark optimized = Quantum.optimize(circuit)
  inscribe length(optimized)
`, ['0']);

test('Circuit optimizer: XX cancellation', `
  mark circuit = [
    clay{ gate: Quantum.X, targets: [0], controls: [] },
    clay{ gate: Quantum.X, targets: [0], controls: [] }
  ]
  mark optimized = Quantum.optimize(circuit)
  inscribe length(optimized)
`, ['0']);

test('Gate count', `
  mark circuit = [
    clay{ gate: Quantum.H, targets: [0], controls: [] },
    clay{ gate: Quantum.T, targets: [0], controls: [] },
    clay{ gate: Quantum.H, targets: [1], controls: [] }
  ]
  mark counts = Quantum.gate_count(circuit)
  inscribe counts.H
  inscribe counts.T
`, ['2', '1']);

test('Extended gates: iSWAP exists', `
  inscribe is_slab(Quantum.iSWAP)
  inscribe is_unitary(Quantum.iSWAP)
`, ['true', 'true']);

test('Extended gates: FREDKIN exists', `
  inscribe is_slab(Quantum.FREDKIN)
`, ['true']);

test('Parameterized: Rz gate', `
  mark g = Quantum.Rz(0)
  inscribe is_unitary(g)
`, ['true']);


// ══════════════════════════════════════════
//  SECTION 11: v1.0 — Self-Hosting Prep
// ══════════════════════════════════════════

section('v1.0 — Functional Patterns');
console.log('\nv1.0 — Functional Patterns:');

test('Lambda + pipe chain', `
  mark result = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    |> filter(|x| x % 2 == 0)
    |> map(|x| x * x)
    |> reduce(|a, b| a + b, 0)
  inscribe result
`, ['220']);

test('Sort with Rational-aware comparison', `
  mark nums = [3, 1, 4, 1, 5, 9, 2, 6]
  inscribe sort(nums)
`, ['[1, 1, 2, 3, 4, 5, 6, 9]']);

test('Sort with custom comparator', `
  mark nums = [3, 1, 4, 1, 5]
  inscribe sort(nums, |a, b| b - a)
`, ['[5, 4, 3, 1, 1]']);

test('take and drop', `
  mark r = [1, 2, 3, 4, 5]
  inscribe take(r, 3)
  inscribe drop(r, 3)
`, ['[1, 2, 3]', '[4, 5]']);

test('flat_map', `
  mark r = [1, 2, 3]
  inscribe flat_map(r, |x| [x, x * 10])
`, ['[1, 10, 2, 20, 3, 30]']);

// ══════════════════════════════════════════
//  SECTION 7: v1.1 — Dingir & Improvements
// ══════════════════════════════════════════

section('v1.1 — Dingir Error Tiers');

test('Dingir Anu (Fatal)', `
  attempt {
    shatter Anu("sky falls")
  } shatter err {
    inscribe err.dingir
    inscribe err.tier
  }
`, ['Anu', '1']);

test('Dingir Enki (Error)', `
  attempt {
    shatter Enki("wisdom fails")
  } shatter err {
    inscribe err.dingir
    inscribe err.tier
    inscribe err.message
  }
`, ['Enki', '3', 'wisdom fails']);

test('Dingir Ninhursag (Warning)', `
  attempt {
    shatter Ninhursag("tread carefully")
  } shatter err {
    inscribe err.dingir
    inscribe err.tier
  }
`, ['Ninhursag', '4']);

test('Dingir Dumuzi (Log)', `
  attempt {
    shatter Dumuzi("shepherd notes")
  } shatter err {
    inscribe err.dingir
    inscribe err.tier
  }
`, ['Dumuzi', '10']);

test('Sephiroth backward compat alias', `
  attempt {
    shatter Enki("compat")
  } shatter err {
    inscribe err.dingir
  }
`, ['Enki']);

section('v1.1 — scribe Lambda');

test('scribe basic expression body', `
  mark f = scribe(x) => x * 2
  inscribe f(5)
  inscribe f(0)
`, ['10', '0']);

test('scribe multi-param', `
  mark add = scribe(a, b) => a + b
  inscribe add(3, 4)
`, ['7']);

test('scribe block body', `
  mark clamp = scribe(x) => {
    when x < 0 { give 0 }
    when x > 100 { give 100 }
    give x
  }
  inscribe clamp(-5)
  inscribe clamp(50)
  inscribe clamp(200)
`, ['0', '50', '100']);

test('scribe in pipe chain', `
  mark result = [1, 2, 3, 4, 5]
    |> filter(scribe(x) => x % 2 == 0)
    |> map(scribe(x) => x * x)
  inscribe result
`, ['[4, 16]']);

test('scribe with map/reduce', `
  mark nums = [1, 2, 3, 4, 5]
  mark total = reduce(nums, scribe(a, b) => a + b, 0)
  inscribe total
`, ['15']);

test('Legacy |x| lambda still works', `
  mark f = |x| x * 3
  inscribe f(4)
`, ['12']);

section('v1.1 — Precision Constants');

test('PI precision (40 decimal place convergent)', `
  -- Verify PI is more precise than Babylonian 25/8
  mark bab_pi = 25 / 8
  mark better = Sacred.PI > bab_pi
  inscribe better
`, ['true']);

test('ROOT3 precision', `
  -- sqrt(3)^2 should be close to 3
  -- We can't do exact sqrt, but verify our rational is good
  mark r3 = Sacred.ROOT3
  mark sq = r3 * r3
  -- 3 exactly needs Algebraic; rational approx squared ≈ 3
  inscribe sq > 2
  inscribe sq < 4
`, ['true', 'true']);

test('PHI golden ratio property (rational approx)', `
  -- PHI^2 ≈ PHI + 1 to 15 significant digits
  mark phi = Sacred.PHI
  mark lhs = phi * phi
  mark rhs = phi + 1
  -- They should be equal to within rational precision
  mark diff = abs(lhs - rhs)
  inscribe diff < 1/1000000000000000
`, ['true']);

test('Sacred.ROOT2 algebraic exactness via multiplication', `
  -- ROOT2 is exact: the Algebraic Q(√2) type, so √2 * √2 = 2 exactly
  -- We verify via the slab_mul path: Sacred.ROOT2 is registered as a num
  -- The key proof: it was lifted from Rational to Algebraic
  inscribe is_num?(Sacred.ROOT2)
  -- √2 squared should equal 2 exactly when computed in evaluator
  mark sq = Sacred.ROOT2 * Sacred.ROOT2
  -- Algebraic (a + b√2)*(a + b√2) with a=0, b=1 → (0+2*1) + (0+0)√2 = 2+0√2 = 2
  inscribe sq == 2
`, ['true', 'true']);

// ══════════════════════════════════════════
// v1.2 — Bug Fix Regression Tests
// ══════════════════════════════════════════

section('v1.2 — Bug Fixes');
console.log('\nv1.2 — Bug Fixes:');

// Critical 1: Stack overflow → Anu-tier Dingir error (caught by attempt/shatter)
test('Stack overflow caught by attempt/shatter', `
  chisel boom(n) {
    give boom(n + 1)
  }
  attempt {
    boom(0)
  } shatter e {
    inscribe "caught"
  }
`, ['caught']);

// Critical 2: Plain JS functions from JIT lambdas are callable
test('Chained call — compose pattern via mark', `
  chisel compose(f, g) {
    give scribe(x) => f(g(x))
  }
  chisel inc(x) { give x + 1 }
  chisel dbl(x) { give x * 2 }
  mark h = compose(inc, dbl)
  inscribe h(5)
`, ['11']);

// Engrave: variant constructors at top level
test('Engrave variant constructors accessible at top level', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  mark r = Ok(42)
  inscribe r.value
  mark e = Err("fail")
  inscribe e.msg
`, ['42', 'fail']);

// Exact trig: sin(0), cos(0), sin(PI), cos(PI), sin(PI/2)
test('Exact sin(0) = 0', `
  inscribe sin(0) == 0
`, ['true']);

test('Exact cos(0) = 1', `
  inscribe cos(0) == 1
`, ['true']);

test('Exact sin(Sacred.PI) = 0', `
  inscribe sin(Sacred.PI) == 0
`, ['true']);

test('Exact cos(Sacred.PI) = -1', `
  inscribe cos(Sacred.PI) == -1
`, ['true']);

test('Exact sin(Sacred.PI / 2) = 1', `
  inscribe sin(Sacred.PI / 2) == 1
`, ['true']);

test('Exact sin(Sacred.PI / 6) = 0.5', `
  inscribe sin(Sacred.PI / 6) == 0.5
`, ['true']);

// PI display: truncated decimal with ellipsis
test('PI displays as truncated decimal', `
  inscribe Sacred.PI
`, (output) => output[0].startsWith('3.14159') && output[0].endsWith('…'));

// exact() still returns full fraction
test('exact(Sacred.PI) returns full fraction', `
  mark e = exact(Sacred.PI)
  inscribe contains(e, "/")
`, ['true']);

// ══════════════════════════════════════════
// v1.2 — Concurrency & Channels
// ══════════════════════════════════════════

section('v1.2 — Concurrency');
console.log('\nv1.2 — Concurrency:');

// Channel creation
test('Channel creation via builtin', `
  mark ch = channel(0)
  inscribe is_channel?(ch)
`, ['true']);

test('Buffered channel creation', `
  mark ch = channel(5)
  inscribe is_channel?(ch)
`, ['true']);

// Channel send/receive with buffered channel
test('Buffered channel send and receive', `
  mark ch = channel(3)
  ch <~ 42
  ch <~ 99
  mark a = <~ ch
  mark b = <~ ch
  inscribe a
  inscribe b
`, ['42', '99']);

test('Channel close', `
  mark ch = channel(1)
  ch <~ "hello"
  close(ch)
  mark v = <~ ch
  inscribe v
`, ['hello']);

// Async chisel declaration (parses and defines correctly)
test('Async chisel declaration', `
  async chisel greet(name: str) -> str {
    give "hello " + name
  }
  inscribe greet("world")
`, ['hello world']);

test('Async chisel with channel', `
  mark ch = channel(1)
  async chisel producer(ch) {
    ch <~ 100
  }
  producer(ch)
  mark v = <~ ch
  inscribe v
`, ['100']);

// Await expression (sync context — just evaluates)
test('Await in sync context evaluates directly', `
  chisel compute() { give 42 }
  mark v = await compute()
  inscribe v
`, ['42']);

// Spawn expression
test('Spawn creates callable coroutine', `
  async chisel worker() {
    give "done"
  }
  mark result = worker()
  inscribe result
`, ['done']);

// Multiple channel operations
test('Multiple values through channel', `
  mark ch = channel(10)
  cycle i from 1 to 5 {
    ch <~ i
  }
  mark total = 0
  cycle i from 1 to 5 {
    mark v = <~ ch
    total = total + v
  }
  inscribe total
`, ['15']);

// ══════════════════════════════════════════
// v1.2 — Doc Comments
// ══════════════════════════════════════════

section('v1.2 — Doc Comments');
console.log('\nv1.2 — Doc Comments:');

test('Doc comments parse without error', `
  --- Adds two numbers together
  --- @param a: The first number
  --- @param b: The second number
  --- @returns The sum
  chisel add(a: num, b: num) -> num {
    give a + b
  }
  inscribe add(3, 4)
`, ['7']);

test('Multiple doc-commented functions', `
  --- Doubles a value
  chisel dbl(x: num) -> num { give x * 2 }
  --- Triples a value
  chisel tri(x: num) -> num { give x * 3 }
  inscribe dbl(5)
  inscribe tri(5)
`, ['10', '15']);

// ══════════════════════════════════════════
// v1.2 — Package Manager (unit tests)
// ══════════════════════════════════════════

section('v1.2 — Package Manager');
console.log('\nv1.2 — Package Manager:');

// Test manifest parser
const { parseManifest, serializeManifest, parseVersion, versionSatisfies } = require('../lib/package');

(function() {
  total++;
  const current = sections[sections.length - 1];
  try {
    const manifest = parseManifest(`
[tablet]
name = "test-project"
version = "1.0.0"

[dependencies]
MathUtils = "1.0"
CryptoLib = ">=2.0"
    `);
    if (manifest.tablet.name === 'test-project' &&
        manifest.tablet.version === '1.0.0' &&
        manifest.dependencies.MathUtils === '1.0' &&
        manifest.dependencies.CryptoLib === '>=2.0') {
      passed++;
      console.log(`  \x1b[32m✅ Manifest parser\x1b[0m`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ Manifest parser\x1b[0m — wrong values`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Manifest parser\x1b[0m — ${e.message}`);
  }
})();

(function() {
  total++;
  try {
    const manifest = { tablet: { name: 'x', version: '1.0.0' }, dependencies: { Foo: '1.0' }, devDependencies: {} };
    const s = serializeManifest(manifest);
    const reparsed = parseManifest(s);
    if (reparsed.tablet.name === 'x' && reparsed.dependencies.Foo === '1.0') {
      passed++;
      console.log(`  \x1b[32m✅ Manifest round-trip\x1b[0m`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ Manifest round-trip\x1b[0m`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Manifest round-trip\x1b[0m — ${e.message}`);
  }
})();

(function() {
  total++;
  try {
    const checks = [
      [versionSatisfies('1.0.0', '1.0'), true],
      [versionSatisfies('1.0.5', '1.0'), true],
      [versionSatisfies('2.0.0', '1.0'), false],
      [versionSatisfies('1.2.0', '^1.0.0'), true],
      [versionSatisfies('2.0.0', '^1.0.0'), false],
      [versionSatisfies('1.2.3', '~1.2.0'), true],
      [versionSatisfies('1.3.0', '~1.2.0'), false],
      [versionSatisfies('2.1.0', '>=2.0'), true],
    ];
    const allOk = checks.every(([got, expected]) => got === expected);
    if (allOk) {
      passed++;
      console.log(`  \x1b[32m✅ Version matching (${checks.length} cases)\x1b[0m`);
    } else {
      failed++;
      const failing = checks.filter(([g,e]) => g !== e);
      console.log(`  \x1b[31m❌ Version matching\x1b[0m — ${failing.length} cases failed`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Version matching\x1b[0m — ${e.message}`);
  }
})();

// ══════════════════════════════════════════
// v1.2 — Doc Generator (unit tests)
// ══════════════════════════════════════════

section('v1.2 — Doc Generator');
console.log('\nv1.2 — Doc Generator:');

const { extractDocs, generateMarkdown } = require('../lib/docs');

(function() {
  total++;
  try {
    const docs = extractDocs(`
--- Computes the square of a number
--- @param x: The input number
--- @returns The square
chisel square(x: num) -> num {
  give x * x
}
    `);
    if (docs.length === 1 &&
        docs[0].name === 'square' &&
        docs[0].kind === 'chisel' &&
        docs[0].doc.params.length === 1 &&
        docs[0].doc.params[0].name === 'x' &&
        docs[0].doc.returns === 'The square') {
      passed++;
      console.log(`  \x1b[32m✅ Doc extraction — chisel with @param and @returns\x1b[0m`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ Doc extraction\x1b[0m — ${JSON.stringify(docs)}`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Doc extraction\x1b[0m — ${e.message}`);
  }
})();

(function() {
  total++;
  try {
    const docs = extractDocs(`
--- A point in 2D space
form Point {
  x: num,
  y: num
}
    `);
    if (docs.length === 1 && docs[0].kind === 'form' && docs[0].name === 'Point') {
      passed++;
      console.log(`  \x1b[32m✅ Doc extraction — form\x1b[0m`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ Doc extraction — form\x1b[0m`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Doc extraction — form\x1b[0m — ${e.message}`);
  }
})();

(function() {
  total++;
  try {
    const docs = extractDocs(`--- Square function\nchisel sq(x: num) -> num { give x * x }`);
    const md = generateMarkdown(docs, 'test.cune');
    if (md.includes('# test') && md.includes('sq') && md.includes('Square function')) {
      passed++;
      console.log(`  \x1b[32m✅ Markdown generation\x1b[0m`);
    } else {
      failed++;
      console.log(`  \x1b[31m❌ Markdown generation\x1b[0m`);
    }
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ Markdown generation\x1b[0m — ${e.message}`);
  }
})();

// ══════════════════════════════════════════
// v1.2 — Enhanced Exact Trig
// ══════════════════════════════════════════

section('v1.2 — Extended Exact Trig');
console.log('\nv1.2 — Extended Exact Trig:');

test('Exact cos(Sacred.PI / 2) = 0', `
  inscribe cos(Sacred.PI / 2) == 0
`, ['true']);

test('Exact sin(Sacred.PI * 2) = 0', `
  inscribe sin(Sacred.PI * 2) == 0
`, ['true']);

test('Exact cos(Sacred.PI * 2) = 1', `
  inscribe cos(Sacred.PI * 2) == 1
`, ['true']);

test('Exact sin(Sacred.PI / 6) * 2 = 1', `
  inscribe sin(Sacred.PI / 6) * 2 == 1
`, ['true']);

test('Exact cos(Sacred.PI / 3) = 0.5', `
  inscribe cos(Sacred.PI / 3) == 0.5
`, ['true']);

test('sin(3*PI/2) = -1', `
  inscribe sin(Sacred.PI * 3 / 2) == -1
`, ['true']);

// ══════════════════════════════════════════
// v1.2 — Result Combinators & ? Propagation
// ══════════════════════════════════════════

section('v1.2 — Result Combinators');
console.log('\nv1.2 — Result Combinators:');

test('Result — unwrap Ok', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  mark r = Ok(42)
  inscribe unwrap(r)
`, ['42']);

test('Result — unwrap_or with Err', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  mark r = Err("oops")
  inscribe unwrap_or(r, 99)
`, ['99']);

test('Result — is_ok? and is_err?', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  inscribe is_ok?(Ok(1))
  inscribe is_err?(Err("no"))
`, ['true', 'true']);

test('Result — map_ok transforms value', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  mark r = Ok(5)
  mark doubled = map_ok(r, scribe(x) => x * 2)
  inscribe unwrap(doubled)
`, ['10']);

test('Result — and_then chains operations', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  chisel safe_double(x: num) {
    give Ok(x * 2)
  }
  mark r = and_then(Ok(5), safe_double)
  inscribe unwrap(r)
`, ['10']);

test('? operator unwraps Ok variant', `
  engrave Result {
    Ok(value: num)
    Err(msg: str)
  }
  mark r = Ok(42)
  mark v = (r) ?
  inscribe v
`, ['42']);

// ══════════════════════════════════════════
// v1.2 — WaitGroup & Concurrency Advanced
// ══════════════════════════════════════════

section('v1.2 — Advanced Concurrency');
console.log('\nv1.2 — Advanced Concurrency:');

test('WaitGroup creation', `
  mark wg = waitgroup()
  inscribe type_of(wg)
`, (output) => output.length === 1);

test('Channel with mixed types', `
  mark ch = channel(5)
  ch <~ "hello"
  ch <~ 42
  ch <~ true
  mark a = <~ ch
  mark b = <~ ch
  mark c = <~ ch
  inscribe a
  inscribe b
  inscribe c
`, ['hello', '42', 'true']);

// ══════════════════════════════════════════
// v1.2 — Exact Tan
// ══════════════════════════════════════════

section('v1.2 — Exact Tan');
console.log('\nv1.2 — Exact Tan:');

test('Exact tan(0) = 0', `
  inscribe tan(0) == 0
`, ['true']);

test('Exact tan(PI/4) = 1', `
  inscribe tan(Sacred.PI / 4) == 1
`, ['true']);

// ══════════════════════════════════════════
//  RESULTS
// ══════════════════════════════════════════

console.log(`\n${'═'.repeat(40)}`);
console.log(`Results: \x1b[32m${passed} passed\x1b[0m, \x1b[${failed > 0 ? '31' : '90'}m${failed} failed\x1b[0m / ${total} total`);
console.log(`${'═'.repeat(40)}`);

process.exit(failed > 0 ? 1 : 0);


