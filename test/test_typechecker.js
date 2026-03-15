'use strict';

/**
 * test_typechecker.js — Cuneicode v1.1 type inference tests
 *
 * Tests the Hindley-Milner type checker across:
 *   - Literal and annotation checking
 *   - Polymorphic function inference
 *   - Reed/Clay generic types
 *   - Function call arity and type matching
 *   - Control flow and recursive definitions
 *   - Form (struct) and Engrave (enum) types
 */

const { lex, Parser } = require('../lib');
const { typecheck, inferTypes } = require('../lib/typechecker');

let passed = 0, failed = 0;

function check(code) {
  const tokens = lex(code);
  const ast = new Parser(tokens).parse();
  return typecheck(ast);
}

function types(code) {
  const tokens = lex(code);
  const ast = new Parser(tokens).parse();
  return inferTypes(ast);
}

function assertNoErrors(name, code) {
  const errs = check(code).filter(e => e.severity === 'error');
  if (errs.length === 0) {
    console.log(`  \x1b[32m✅\x1b[0m ${name}`);
    passed++;
  } else {
    console.log(`  \x1b[31m❌\x1b[0m ${name} — unexpected error: ${errs[0].message}`);
    failed++;
  }
}

function assertError(name, code, fragment = null) {
  const errs = check(code).filter(e => e.severity === 'error');
  if (errs.length > 0) {
    if (fragment && !errs.some(e => e.message.includes(fragment))) {
      console.log(`  \x1b[31m❌\x1b[0m ${name} — wrong error: ${errs[0].message} (expected to contain "${fragment}")`);
      failed++;
    } else {
      console.log(`  \x1b[32m✅\x1b[0m ${name} — caught: ${errs[0].message}`);
      passed++;
    }
  } else {
    console.log(`  \x1b[31m❌\x1b[0m ${name} — type error not detected`);
    failed++;
  }
}

function assertType(name, code, binding, expected) {
  const t = types(code);
  const got = t.get(binding);
  if (got === expected) {
    console.log(`  \x1b[32m✅\x1b[0m ${name} — ${binding} : ${got}`);
    passed++;
  } else {
    console.log(`  \x1b[31m❌\x1b[0m ${name} — ${binding} : expected ${expected}, got ${got || 'NOT FOUND'}`);
    failed++;
  }
}

function section(name) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
}

// ─────────────────────────────────────────────────────────────────────────────
section('Literal types');
// ─────────────────────────────────────────────────────────────────────────────

assertType('num literal', 'mark x = 42', 'x', 'num');
assertType('str literal', 'mark s = "hello"', 's', 'str');
assertType('bool literal true', 'mark b = true', 'b', 'bool');
assertType('bool literal false', 'mark b = false', 'b', 'bool');
assertNoErrors('none literal', 'mark n = none');

// ─────────────────────────────────────────────────────────────────────────────
section('Type annotations');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('correct num annotation', 'mark x: num = 10');
assertNoErrors('correct str annotation', 'mark s: str = "hi"');
assertNoErrors('correct bool annotation', 'mark b: bool = true');
assertError('wrong annotation num as str', 'mark s: str = 42', 'mismatch');
assertError('wrong annotation str as num', 'mark n: num = "hello"', 'mismatch');
assertNoErrors('seal correct annotation', 'seal PI: num = 355/113');
assertError('seal wrong annotation', 'seal PI: bool = 355/113', 'mismatch');
assertNoErrors('frozen correct annotation', 'frozen LIMIT: num = 100');

// ─────────────────────────────────────────────────────────────────────────────
section('Function types');
// ─────────────────────────────────────────────────────────────────────────────

assertType('simple chisel', `
chisel double(n: num) -> num { give n * 2 }
`, 'double', '(num) -> num');

assertType('chisel two params', `
chisel add(a: num, b: num) -> num { give a + b }
`, 'add', '(num, num) -> num');

assertType('chisel str return', `
chisel greet(name: str) -> str { give "Hello, {name}" }
`, 'greet', '(str) -> str');

assertNoErrors('chisel return type correct', `
chisel sq(n: num) -> num { give n * n }
`);

assertError('chisel return type wrong', `
chisel bad(n: num) -> str { give n * 2 }
`, 'mismatch');

assertNoErrors('recursive chisel (fib)', `
chisel fib(n: num) -> num {
    when n <= 1 { give n }
    give fib(n - 1) + fib(n - 2)
}
`);

assertNoErrors('chisel with default param', `
chisel connect(host: str, port: num = 8080) -> str {
    give "{host}:{port}"
}
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Lambda / scribe types');
// ─────────────────────────────────────────────────────────────────────────────

assertType('scribe num->num (x*2 forces param to num)', `
mark double = scribe(x) => x * 2
`, 'double', '(num) -> num');

assertType('scribe used in map (type propagated)', `
mark xs = [1,2,3]
mark doubled = map(xs, scribe(x) => x * 2)
`, 'doubled', 'reed[num]');

assertNoErrors('scribe chained in pipe', `
mark result = [1,2,3,4,5]
    |> filter(scribe(x) => x > 2)
    |> map(scribe(x) => x * x)
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Reed generics');
// ─────────────────────────────────────────────────────────────────────────────

assertType('reed[num]', 'mark xs = [1,2,3]', 'xs', 'reed[num]');
assertType('reed[str]', 'mark ss = ["a","b","c"]', 'ss', 'reed[str]');
assertType('map num->num', `
mark xs = [1,2,3]
mark ys = map(xs, scribe(x) => x * 2)
`, 'ys', 'reed[num]');
assertType('filter preserves type', `
mark xs = [1,2,3,4]
mark evens = filter(xs, scribe(x) => x % 2 == 0)
`, 'evens', 'reed[num]');
assertType('reduce num reed to num', `
mark xs = [1,2,3]
mark total = reduce(xs, scribe(a,b) => a + b, 0)
`, 'total', 'num');
assertNoErrors('sort preserves element type', `
mark xs = [3,1,4,1,5]
mark sorted = sort(xs)
`);
assertType('take and drop', `
mark xs = [1,2,3,4,5]
mark first3 = take(xs, 3)
`, 'first3', 'reed[num]');

// ─────────────────────────────────────────────────────────────────────────────
section('Clay generics');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('clay literal', `
mark m = clay{ name: "Gilgamesh", age: 26 }
`);
assertNoErrors('clay keys', `
mark m = clay{ x: 1, y: 2 }
mark ks = keys(m)
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Arithmetic inference');
// ─────────────────────────────────────────────────────────────────────────────

assertType('num + num = num', 'mark x = 1 + 2', 'x', 'num');
assertType('num * num = num', 'mark x = 3 * 4', 'x', 'num');
assertType('comparison = bool', 'mark b = 3 > 2', 'b', 'bool');
assertType('equality = bool', 'mark b = 1 == 1', 'b', 'bool');
assertType('logic = bool', 'mark b = true and false', 'b', 'bool');

assertError('adding str to num', `
chisel bad(s: str, n: num) -> num { give s + n }
`, 'mismatch');

// ─────────────────────────────────────────────────────────────────────────────
section('Control flow');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('when with bool condition', `
mark x = 5
when x > 3 {
    inscribe "big"
}
`);

assertNoErrors('whilst with bool condition', `
mark i = 0
whilst i < 10 {
    i = i + 1
}
`);

assertNoErrors('cycle range with num bounds', `
cycle i from 0 to 10 {
    inscribe i
}
`);

assertNoErrors('cycle in with reed', `
mark xs = [1,2,3]
cycle x in xs {
    inscribe x
}
`);

assertNoErrors('attempt/shatter', `
attempt {
    shatter Enki("oops")
} shatter err {
    inscribe err
}
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Form (struct) types');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('form declaration and instantiation', `
form Point { x: num, y: num }
mark p = Point(3, 4)
`);

assertType('form type name propagated', `
form Point { x: num, y: num }
mark p = Point(1, 2)
`, 'p', 'Point');

assertNoErrors('form field access', `
form Point { x: num, y: num }
mark p = Point(3, 4)
mark px = p.x
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Polymorphic generalization');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('polymorphic identity used at two types', `
chisel id(x) { give x }
mark n = id(42)
mark s = id("hello")
`);

assertNoErrors('polymorphic map at str and num', `
mark nums = [1,2,3]
mark strs = ["a","b","c"]
mark n2 = map(nums, scribe(x) => x * 2)
mark s2 = map(strs, scribe(s) => upper(s))
`);

// ─────────────────────────────────────────────────────────────────────────────
section('Function call errors');
// ─────────────────────────────────────────────────────────────────────────────

assertError('passing str where num expected', `
chisel sq(n: num) -> num { give n * n }
mark bad = sq("hello")
`, 'mismatch');

assertError('passing bool where str expected', `
chisel greet(name: str) -> str { give "hi " }
mark bad = greet(true)
`, 'mismatch');

// ─────────────────────────────────────────────────────────────────────────────
section('Sacred constants typed as num');
// ─────────────────────────────────────────────────────────────────────────────

assertNoErrors('Sacred.PI is num', `
mark x: num = Sacred.PI
`);
assertNoErrors('Sacred.PHI arithmetic', `
mark y: num = Sacred.PHI * Sacred.PHI
`);

// ─────────────────────────────────────────────────────────────────────────────

console.log(`\n${'═'.repeat(44)}`);
console.log(`\x1b[1mType checker results:\x1b[0m \x1b[32m${passed} passed\x1b[0m, \x1b[${failed > 0 ? '31' : '90'}m${failed} failed\x1b[0m / ${passed + failed} total`);
console.log('═'.repeat(44));
process.exit(failed > 0 ? 1 : 0);
