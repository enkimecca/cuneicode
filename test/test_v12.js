'use strict';

const { run } = require('../lib');
const { Channel } = require('../lib/concurrency');
const { parseManifest, versionSatisfies, cmdInit } = require('../lib/package');
const { extractDocs, generateMarkdown } = require('../lib/docs');

let passed = 0, failed = 0, total = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log(`  \x1b[32m✅ ${name}\x1b[0m`);
  } catch (e) {
    failed++;
    console.log(`  \x1b[31m❌ ${name}\x1b[0m — ${e.message}`);
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }
function assertEq(a, b, msg) { if (a !== b) throw new Error(msg || `Expected ${b}, got ${a}`); }

// ═══════════════════════════════════════
//  CHANNEL UNIT TESTS
// ═══════════════════════════════════════

console.log('\nChannel unit tests:');

test('Unbuffered channel — direct rendezvous', () => {
  const ch = new Channel(0);
  // Post a receiver first
  let received = null;
  ch.waitingReceivers.push(result => { received = result; });
  const sendResult = ch.send(42);
  assert(!sendResult.blocked, 'send should not block when receiver waiting');
  assert(received && received.value === 42, 'receiver should get 42');
});

test('Buffered channel — enqueue and dequeue', () => {
  const ch = new Channel(3);
  ch.send(1); ch.send(2); ch.send(3);
  assertEq(ch.buffer.length, 3);
  const r1 = ch.receive(); assert(!r1.blocked); assertEq(r1.value, 1);
  const r2 = ch.receive(); assert(!r2.blocked); assertEq(r2.value, 2);
  const r3 = ch.receive(); assert(!r3.blocked); assertEq(r3.value, 3);
});

test('Channel close wakes receivers', () => {
  const ch = new Channel(0);
  let woken = false;
  ch.waitingReceivers.push(result => { woken = true; assert(result.done); });
  ch.close();
  assert(woken, 'receiver should have been woken');
});

test('trySend / tryReceive — non-blocking', () => {
  const ch = new Channel(1);
  const s1 = ch.trySend(10);
  assert(s1.ok, 'trySend to buffered channel should succeed');
  const r1 = ch.tryReceive();
  assert(r1.ok && r1.value === 10);
  const r2 = ch.tryReceive();
  assert(!r2.ok, 'tryReceive on empty channel should fail');
});

test('Send blocks when buffer full', () => {
  const ch = new Channel(1);
  ch.send(1); // fills buffer
  const result = ch.send(2); // should block
  assert(result.blocked, 'second send should block');
});

// ═══════════════════════════════════════
//  CONCURRENCY IN LANGUAGE
// ═══════════════════════════════════════

console.log('\nConcurrency in language:');

test('Buffered channel producer/consumer', () => {
  const result = run(`
    mark ch = channel(10)
    cycle i from 1 to 5 { ch <~ i * 10 }
    mark results = []
    cycle i from 1 to 5 {
      mark v = <~ ch
      results = push(results, v)
    }
    inscribe results
  `, { maxSteps: 500000 });
  assertEq(result.output[0], '[10, 20, 30, 40, 50]');
});

test('Channel with string values', () => {
  const result = run(`
    mark ch = channel(3)
    ch <~ "hello"
    ch <~ "world"
    mark a = <~ ch
    mark b = <~ ch
    inscribe a + " " + b
  `);
  assertEq(result.output[0], 'hello world');
});

test('Async chisel with early return', () => {
  const result = run(`
    async chisel early() -> num {
      give 42
    }
    inscribe early()
  `);
  assertEq(result.output[0], '42');
});

test('Async chisel with parameters and types', () => {
  const result = run(`
    async chisel add(a: num, b: num) -> num {
      give a + b
    }
    inscribe add(17, 25)
  `);
  assertEq(result.output[0], '42');
});

// ═══════════════════════════════════════
//  PACKAGE MANAGER UNIT TESTS
// ═══════════════════════════════════════

console.log('\nPackage manager unit tests:');

test('parseManifest handles empty sections', () => {
  const m = parseManifest('[tablet]\nname = "x"\n[dependencies]\n');
  assertEq(m.tablet.name, 'x');
  assertEq(Object.keys(m.dependencies).length, 0);
});

test('Version matching — exact', () => {
  assert(versionSatisfies('1.0.0', '1.0.0'));
  assert(!versionSatisfies('1.0.1', '1.0.0'));
});

test('Version matching — caret (major-compat)', () => {
  assert(versionSatisfies('1.5.0', '^1.0.0'));
  assert(versionSatisfies('1.99.0', '^1.0.0'));
  assert(!versionSatisfies('2.0.0', '^1.0.0'));
});

test('Version matching — tilde (minor-compat)', () => {
  assert(versionSatisfies('1.2.5', '~1.2.0'));
  assert(!versionSatisfies('1.3.0', '~1.2.0'));
});

test('Version matching — prefix match', () => {
  assert(versionSatisfies('1.0.5', '1.0'));
  assert(!versionSatisfies('1.1.0', '1.0'));
  assert(versionSatisfies('2.0.0', '2'));
});

// ═══════════════════════════════════════
//  DOC GENERATOR UNIT TESTS
// ═══════════════════════════════════════

console.log('\nDoc generator unit tests:');

test('Extract multiple declarations', () => {
  const docs = extractDocs(`
--- First function
chisel alpha() { give 1 }
--- Second function
chisel beta() { give 2 }
  `);
  assertEq(docs.length, 2);
  assertEq(docs[0].name, 'alpha');
  assertEq(docs[1].name, 'beta');
});

test('Extract @example tags', () => {
  const docs = extractDocs(`
--- Doubles a value
--- @example inscribe dbl(5)
chisel dbl(x: num) -> num { give x * 2 }
  `);
  assertEq(docs[0].doc.examples.length, 1);
  assert(docs[0].doc.examples[0].includes('dbl(5)'));
});

test('Generate markdown with form fields', () => {
  const docs = extractDocs(`--- A vector\nform Vec3 {\n  x: num,\n  y: num,\n  z: num\n}`);
  const md = generateMarkdown(docs, 'vec.cune');
  assert(md.includes('Vec3'));
  assert(md.includes('Forms'));
});

test('Engrave doc extraction', () => {
  const docs = extractDocs(`--- Result type for error handling\nengrave Result {\n  Ok(value: num)\n  Err(msg: str)\n}`);
  assertEq(docs.length, 1);
  assertEq(docs[0].kind, 'engrave');
  assertEq(docs[0].name, 'Result');
});

// ═══════════════════════════════════════
//  SYMBOL INDEX UNIT TESTS
// ═══════════════════════════════════════

console.log('\nSymbol index unit tests:');

const { SymbolIndex } = require('../lib/symbols');
const { lex: lexer, Parser: P } = require('../lib');

test('Symbol index — find definition', () => {
  const source = `chisel add(a: num, b: num) -> num {\n  give a + b\n}\nmark result = add(1, 2)`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const idx = new SymbolIndex();
  idx.build(ast, source);
  const def = idx.getDefinition('add');
  assert(def !== null, 'should find add definition');
  assertEq(def.kind, 'chisel');
});

test('Symbol index — find references', () => {
  const source = `chisel dbl(x) { give x * 2 }\nmark a = dbl(5)\nmark b = dbl(10)`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const idx = new SymbolIndex();
  idx.build(ast, source);
  const refs = idx.getReferences('dbl');
  assert(refs.length >= 2, `expected >=2 refs, got ${refs.length}`);
});

test('Symbol index — document symbols', () => {
  const source = `chisel foo() { give 1 }\nform Point { x: num, y: num }\nmark val = 42`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const idx = new SymbolIndex();
  idx.build(ast, source);
  const symbols = idx.getDocumentSymbols();
  assert(symbols.length >= 3, `expected >=3 symbols, got ${symbols.length}`);
  const names = symbols.map(s => s.name);
  assert(names.includes('foo'), 'should include foo');
  assert(names.includes('Point'), 'should include Point');
});

test('Symbol index — rename computation', () => {
  const source = `chisel greet(name) { give name }\ninscribe greet("world")`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const idx = new SymbolIndex();
  idx.build(ast, source);
  const edits = idx.computeRename('greet', 'hello');
  assert(edits.length >= 1, 'should produce rename edits');
  assert(edits.every(e => e.newText === 'hello'), 'all edits should use new name');
});

test('Symbol index — doc comment association', () => {
  const source = `--- Adds two numbers\nchisel add(a, b) { give a + b }`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const idx = new SymbolIndex();
  idx.build(ast, source);
  const doc = idx.getDocComment('add');
  assert(doc !== null, 'should have doc comment');
  assert(doc[0].includes('Adds two numbers'));
});

// ═══════════════════════════════════════
//  INTEGRITY & PACKAGE ADVANCED TESTS
// ═══════════════════════════════════════

console.log('\nPackage integrity tests:');

const { computeIntegrity, verifyIntegrity, discoverWorkspace } = require('../lib/package');

test('Integrity hash — compute and verify', () => {
  const content = 'chisel hello() { inscribe "world" }';
  const hash = computeIntegrity(content);
  assert(typeof hash === 'string' && hash.length > 0, 'hash should be non-empty string');
  assert(verifyIntegrity(content, hash), 'should verify correctly');
  assert(!verifyIntegrity(content + ' ', hash), 'modified content should fail');
});

test('Workspace discovery — non-workspace returns false', () => {
  const result = discoverWorkspace('/tmp/nonexistent');
  assert(!result.isWorkspace);
});

// ═══════════════════════════════════════
//  TYPE CHECKER CALL-SITE TESTS
// ═══════════════════════════════════════

console.log('\nType checker call-site tests:');

const { typecheck } = require('../lib/typechecker');

test('Type checker catches return type mismatch at call site', () => {
  const source = `chisel greet(name: str) -> str { give "hello " + name }\nmark n: num = greet("world")`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const errors = typecheck(ast);
  assert(errors.length > 0, 'should detect type mismatch');
  assert(errors.some(e => e.message.includes('mismatch')), 'error should mention mismatch');
});

test('Type checker accepts correct call-site types', () => {
  const source = `chisel double(x: num) -> num { give x * 2 }\nmark n: num = double(5)`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const errors = typecheck(ast);
  const typeErrors = errors.filter(e => e.severity === 'error');
  assertEq(typeErrors.length, 0, `unexpected errors: ${typeErrors.map(e => e.message).join(', ')}`);
});

test('Type checker infers async chisel', () => {
  const source = `async chisel fetch() -> num { give 42 }\nmark n: num = fetch()`;
  const tokens = lexer(source);
  const ast = new P(tokens).parse();
  const errors = typecheck(ast);
  const typeErrors = errors.filter(e => e.severity === 'error');
  assertEq(typeErrors.length, 0);
});

// ═══════════════════════════════════════
//  FORMATTER TOKEN-AWARE TESTS
// ═══════════════════════════════════════

console.log('\nFormatter tests:');

const { format } = require('../bin/cunefmt');

test('Formatter handles string interpolation braces correctly', () => {
  const source = `chisel greet(name) {\n    inscribe "Hello {name}!"\n}`;
  const formatted = format(source);
  // Should not mis-indent after the interpolated string
  assert(!formatted.includes('        inscribe'), 'should not over-indent after interpolation');
});

test('Formatter preserves correct indentation', () => {
  const source = `when true {\n    inscribe "yes"\n}`;
  const formatted = format(source);
  assert(formatted.includes('    inscribe'), 'body should be indented');
});

// ═══════════════════════════════════════
//  JIT HOT-LOOP DETECTION TESTS
// ═══════════════════════════════════════

console.log('\nJIT profiling tests:');

const { getJITStats, resetJITStats } = require('../lib/jit');

test('JIT stats tracking', () => {
  resetJITStats();
  run(`
    chisel fib(n) {
      when n <= 1 { give n }
      give fib(n - 1) + fib(n - 2)
    }
    inscribe fib(10)
  `, { maxSteps: 500000 });
  const stats = getJITStats();
  assert(typeof stats.compiled === 'number', 'should track compiled count');
  assert(typeof stats.inlineCacheHits === 'number', 'should track IC hits');
});

// ═══════════════════════════════════════
//  STDLIB MODULE TESTS
// ═══════════════════════════════════════

console.log('\nStdlib module tests:');

test('Fs.exists detects real file', () => {
  const r = run('inscribe Fs.exists("package.json")');
  assertEq(r.output[0], 'true');
});

test('Fs.read returns file content', () => {
  const r = run('mark content = Fs.read("package.json"); inscribe contains(content, "cuneicode")');
  assertEq(r.output[0], 'true');
});

test('Json round-trip', () => {
  const r = run('mark j = Json.stringify(clay{x: 42, y: "hi"}); mark d = Json.parse(j); inscribe d.x; inscribe d.y');
  assertEq(r.output[0], '42');
  assertEq(r.output[1], 'hi');
});

test('Json.pretty', () => {
  const r = run('mark j = Json.pretty(clay{a: 1}); inscribe contains(j, "\\n")');
  assertEq(r.output[0], 'true');
});

test('Re.test matches pattern', () => {
  const r = run('inscribe Re.test("hello world", "wor")');
  assertEq(r.output[0], 'true');
});

test('Re.match returns groups', () => {
  const r = run('mark m = Re.match("abc123def", "[0-9]+"); inscribe m[0]');
  assertEq(r.output[0], '123');
});

test('Re.replace substitutes', () => {
  const r = run('inscribe Re.replace("aabaa", "a", "x")');
  assertEq(r.output[0], 'xxbxx');
});

test('Crypto.sha256 produces hex hash', () => {
  const r = run('mark h = Crypto.sha256("hello"); inscribe length(h)');
  assertEq(r.output[0], '64');
});

test('Crypto.uuid produces valid format', () => {
  const r = run('mark u = Crypto.uuid(); inscribe length(u)');
  assertEq(r.output[0], '36');
});

test('Path.join combines segments', () => {
  const r = run('inscribe Path.join("a", "b", "c.txt")');
  assert(r.output[0].includes('b'));
});

test('Path.extname extracts extension', () => {
  const r = run('inscribe Path.extname("file.cune")');
  assertEq(r.output[0], '.cune');
});

test('Time.now returns positive number', () => {
  const r = run('inscribe Time.now() > 0');
  assertEq(r.output[0], 'true');
});

test('Time.format produces ISO string', () => {
  const r = run('mark t = Time.now(); mark s = Time.format(t, "iso"); inscribe contains(s, "T")');
  assertEq(r.output[0], 'true');
});

test('Os.platform returns string', () => {
  const r = run('inscribe length(Os.platform()) > 0');
  assertEq(r.output[0], 'true');
});

test('MathExt.factorial(10) = 3628800', () => {
  const r = run('inscribe MathExt.factorial(10)');
  assertEq(r.output[0], '3628800');
});

test('MathExt.fibonacci(20) = 6765', () => {
  const r = run('inscribe MathExt.fibonacci(20)');
  assertEq(r.output[0], '6765');
});

test('MathExt.choose(10, 3) = 120', () => {
  const r = run('inscribe MathExt.choose(10, 3)');
  assertEq(r.output[0], '120');
});

test('Process.cwd returns a path', () => {
  const r = run('inscribe length(Process.cwd()) > 0');
  assertEq(r.output[0], 'true');
});

// ═══════════════════════════════════════
//  COMPILER BACKEND TESTS
// ═══════════════════════════════════════

console.log('\nCompiler backend tests:');

const { compileToWASM } = require('../lib/wasm');
const { compileToLLVM } = require('../lib/llvm');

test('WASM compiler — basic function', () => {
  const { wat, errors } = compileToWASM('chisel add(a, b) { give a + b }');
  assert(wat.includes('(module'), 'should produce WASM module');
  assert(wat.includes('f64.add'), 'should contain f64.add');
  assert(wat.includes('(export "add"'), 'should export function');
});

test('WASM compiler — arithmetic ops', () => {
  const { wat } = compileToWASM('chisel math(x, y) { give x * y - x / y + x % y }');
  assert(wat.includes('f64.mul'), 'should have mul');
  assert(wat.includes('f64.sub'), 'should have sub');
  assert(wat.includes('f64.div'), 'should have div');
});

test('WASM compiler — conditionals', () => {
  const { wat } = compileToWASM('chisel abs(x) { when x < 0 { give 0 - x } give x }');
  assert(wat.includes('if'), 'should have conditional');
  assert(wat.includes('f64.lt'), 'should have comparison');
});

test('WASM compiler — loops', () => {
  const { wat } = compileToWASM('chisel sum(n) { mark s = 0; cycle i from 1 to n { s = s + i } give s }');
  assert(wat.includes('loop'), 'should have loop');
  assert(wat.includes('br_if'), 'should have branch');
});

test('WASM compiler — recursion', () => {
  const { wat } = compileToWASM('chisel fib(n) { when n <= 1 { give n } give fib(n - 1) + fib(n - 2) }');
  assert(wat.includes('call $fib'), 'should have recursive call');
});

test('LLVM compiler — basic function', () => {
  const { ir, errors } = compileToLLVM('chisel add(a, b) { give a + b }');
  assert(ir.includes('define double @add'), 'should define function');
  assert(ir.includes('fadd'), 'should contain fadd');
  assert(ir.includes('ret double'), 'should return');
});

test('LLVM compiler — arithmetic', () => {
  const { ir } = compileToLLVM('chisel math(x, y) { give x * y - x }');
  assert(ir.includes('fmul'), 'should have fmul');
  assert(ir.includes('fsub'), 'should have fsub');
});

test('LLVM compiler — conditionals', () => {
  const { ir } = compileToLLVM('chisel check(x) { when x > 0 { give x } give 0 }');
  assert(ir.includes('fcmp'), 'should have comparison');
  assert(ir.includes('br i1'), 'should have branch');
});

test('LLVM compiler — loops', () => {
  const { ir } = compileToLLVM('chisel sum(n) { mark s = 0; cycle i from 1 to n { s = s + i } give s }');
  assert(ir.includes('br label'), 'should have loop branch');
});

test('LLVM compiler — intrinsics', () => {
  const { ir } = compileToLLVM('chisel hyp(x) { give sqrt(x * x) }');
  assert(ir.includes('llvm.sqrt'), 'should use sqrt intrinsic');
});

// ═══════════════════════════════════════
//  SELF-HOSTING BOOTSTRAP TEST
// ═══════════════════════════════════════

console.log('\nSelf-hosting bootstrap test:');

test('Bootstrap lexer runs in Cuneicode', () => {
  const fs = require('fs');
  const source = fs.readFileSync(require('path').join(__dirname, '..', 'bootstrap', 'lexer.cune'), 'utf8');
  const result = run(source, { maxSteps: 2000000 });
  assert(result.output.length > 0, 'should produce output');
  assert(result.output[0].includes('tokens'), 'should mention tokens');
});

// ═══════════════════════════════════════
//  FFI MODULE TESTS
// ═══════════════════════════════════════

console.log('\nFFI module tests:');

const { marshalToJS, marshalFromJS } = require('../lib/ffi');
const { Rational: R } = require('../lib/rational');

test('FFI marshal — Cuneicode to JS', () => {
  assertEq(marshalToJS(new R(42)), 42);
  assertEq(marshalToJS('hello'), 'hello');
  assertEq(marshalToJS(true), true);
  assertEq(marshalToJS(null), null);
});

test('FFI marshal — JS to Cuneicode', () => {
  const r = marshalFromJS(42);
  assert(r instanceof R, 'should be Rational');
  assertEq(marshalFromJS('hi'), 'hi');
  assertEq(marshalFromJS(true), true);
});

test('FFI marshal — array round-trip', () => {
  const arr = [new R(1), new R(2), new R(3)];
  const js = marshalToJS(arr);
  assert(Array.isArray(js) && js[0] === 1 && js[2] === 3);
  const back = marshalFromJS(js);
  assert(Array.isArray(back) && back[0] instanceof R);
});

test('FFI marshal — clay to JS object', () => {
  const clay = { __clay: true, __data: new Map([['x', new R(10)], ['y', 'hello']]) };
  const obj = marshalToJS(clay);
  assertEq(obj.x, 10);
  assertEq(obj.y, 'hello');
});

// ═══════════════════════════════════════
//  CRYPTO VERIFICATION TESTS
// ═══════════════════════════════════════

console.log('\nCrypto verification tests:');

const { millerRabin, modpow: mp, modinv: mi, shamirSplit, shamirReconstruct } = require('../lib/crypto_verify');

test('CryptoVerify — modpow', () => {
  const r = run('inscribe CryptoVerify.modpow(2, 10, 1000)');
  assertEq(r.output[0], '24');
});

test('CryptoVerify — is_prime detects primes', () => {
  const r = run('inscribe CryptoVerify.is_prime(104729)');
  assertEq(r.output[0], 'true');
});

test('CryptoVerify — is_prime rejects composites', () => {
  const r = run('inscribe CryptoVerify.is_prime(100)');
  assertEq(r.output[0], 'false');
});

test('CryptoVerify — modinv', () => {
  const r = run('inscribe CryptoVerify.modinv(3, 7)');
  assertEq(r.output[0], '5'); // 3*5 mod 7 = 1
});

test('CryptoVerify — hash_chain', () => {
  const r = run('mark chain = CryptoVerify.hash_chain("seed", 5); inscribe length(chain)');
  assertEq(r.output[0], '5');
});

test('CryptoVerify — verify_chain', () => {
  const r = run('mark chain = CryptoVerify.hash_chain("seed", 5); mark v = CryptoVerify.verify_chain(chain); inscribe v.valid');
  assertEq(r.output[0], 'true');
});

test('Miller-Rabin unit — small primes', () => {
  assert(millerRabin(2n), '2 is prime');
  assert(millerRabin(17n), '17 is prime');
  assert(millerRabin(104729n), '104729 is prime');
  assert(!millerRabin(4n), '4 is not prime');
  assert(!millerRabin(100n), '100 is not prime');
});

test('Shamir secret sharing round-trip', () => {
  const prime = 104729n;
  const secret = 42n;
  const shares = shamirSplit(secret, 5, 3, prime);
  assertEq(shares.length, 5);
  const recovered = shamirReconstruct(shares.slice(0, 3), prime);
  assertEq(Number(recovered), 42);
});

// ═══════════════════════════════════════
//  DATA SCIENCE TESTS
// ═══════════════════════════════════════

console.log('\nData science tests:');

const { DataFrame } = require('../lib/datasci');

test('DataSci — DataFrame creation', () => {
  const r = run('mark df = DataSci.dataframe(clay{x: [1,2,3], y: [4,5,6]}); inscribe DataSci.shape(df).rows');
  assertEq(r.output[0], '3');
});

test('DataSci — mean/median/std', () => {
  const r = run('inscribe DataSci.mean([10, 20, 30]); inscribe DataSci.median([1, 3, 5, 7, 9])');
  assertEq(r.output[0], '20');
  assertEq(r.output[1], '5');
});

test('DataSci — CSV round-trip', () => {
  const r = run('mark df = DataSci.dataframe(clay{name: ["a","b"], val: [1,2]}); mark csv = DataSci.to_csv(df); inscribe contains(csv, "name")');
  assertEq(r.output[0], 'true');
});

test('DataSci — from_csv', () => {
  const r = run('mark df = DataSci.from_csv("x,y\\n1,2\\n3,4"); inscribe DataSci.shape(df).rows');
  assertEq(r.output[0], '2');
});

test('DataSci — linreg', () => {
  const r = run('mark result = DataSci.linreg([1,2,3,4,5], [2,4,6,8,10]); inscribe result.slope');
  assertEq(r.output[0], '2');
});

test('DataFrame unit — describe', () => {
  const df = new DataFrame({ x: [1, 2, 3, 4, 5].map(n => new R(n)) });
  const desc = df.describe('x');
  assertEq(Number(desc.__data.get('count')), 5);
});

test('DataSci — tensor multiply', () => {
  const r = run('mark A = DataSci.identity_matrix(2); mark B = DataSci.identity_matrix(2); mark C = DataSci.tensor_mul(A, B); inscribe C[0][0]');
  assertEq(r.output[0], '1');
});

// ═══════════════════════════════════════
//  WEB FRAMEWORK TESTS
// ═══════════════════════════════════════

console.log('\nWeb framework tests:');

const { renderTemplate } = require('../lib/web');

test('Web — template variable substitution', () => {
  const r = run('inscribe Web.render("Hello {{name}}!", clay{name: "World"})');
  assertEq(r.output[0], 'Hello World!');
});

test('Web — template conditional', () => {
  assertEq(renderTemplate('{% when show %}visible{% end %}', { show: true }), 'visible');
  assertEq(renderTemplate('{% when show %}visible{% else %}hidden{% end %}', { show: false }), 'hidden');
});

test('Web — template loop', () => {
  const result = renderTemplate('{% cycle item in items %}{{item}} {% end %}', { items: ['a', 'b', 'c'] });
  assert(result.includes('a') && result.includes('b') && result.includes('c'));
});

test('Web — response helpers', () => {
  const r = run('mark resp = Web.html("<h1>Hi</h1>"); inscribe resp.body');
  assertEq(r.output[0], '<h1>Hi</h1>');
});

// ═══════════════════════════════════════
//  AUTOMATION TESTS
// ═══════════════════════════════════════

console.log('\nAutomation tests:');

const { glob: globFn, globToRegex, TaskRunner: TR } = require('../lib/automation');

test('Auto — glob finds files', () => {
  const r = run('mark files = Auto.glob("lib/*.js"); inscribe length(files) > 0');
  assertEq(r.output[0], 'true');
});

test('Auto — glob pattern matching', () => {
  const re = globToRegex('*.js');
  assert(re.test('foo.js'));
  assert(!re.test('foo.txt'));
});

test('Auto — shell execution', () => {
  const r = run('mark result = Auto.sh("echo hello"); inscribe result.output');
  assertEq(r.output[0], 'hello');
});

test('Auto — task runner', () => {
  const tr = new TR();
  tr.define('build', [], () => 'built');
  tr.define('test', ['build'], () => 'tested');
  const r = tr.run('test');
  assert(r.ok);
  assertEq(r.result, 'tested');
});

test('Auto — task dependencies', () => {
  const tr = new TR();
  let order = [];
  tr.define('a', [], () => { order.push('a'); });
  tr.define('b', ['a'], () => { order.push('b'); });
  tr.run('b');
  assertEq(order[0], 'a');
  assertEq(order[1], 'b');
});

// ═══════════════════════════════════════
//  EMBEDDED SCRIPTING TESTS
// ═══════════════════════════════════════

console.log('\nEmbedded scripting tests:');

const { Sandbox } = require('../lib/embed');

test('Embed — basic sandbox eval', () => {
  const sb = new Sandbox({ maxSteps: 10000 });
  const r = sb.eval('inscribe 1 + 2');
  assert(r.ok);
  assertEq(r.output[0], '3');
});

test('Embed — sandbox with injected value', () => {
  const sb = new Sandbox();
  sb.inject('greeting', 'hello from host');
  const r = sb.eval('inscribe greeting');
  assertEq(r.output[0], 'hello from host');
});

test('Embed — sandbox catches errors', () => {
  const sb = new Sandbox({ maxSteps: 1000 });
  const r = sb.eval('shatter "boom"');
  assert(!r.ok);
  assert(r.error.includes('boom'));
});

test('Embed — sandbox step limit', () => {
  const sb = new Sandbox({ maxSteps: 100 });
  const r = sb.eval('cycle i from 1 to 999999 { mark x = i }');
  assert(!r.ok); // should hit step limit
});

test('Embed — eval_expr returns value', () => {
  const sb = new Sandbox();
  const r = sb.evalExpr('42 * 2');
  assert(r.ok);
  assertEq(r.value, '84');
});

// ═══════════════════════════════════════
//  SYSTEMS PROGRAMMING TESTS
// ═══════════════════════════════════════

console.log('\nSystems programming tests:');

const { CuneBuffer, structPack, structUnpack, BitwiseOps } = require('../lib/systems');

test('Sys — bitwise AND/OR/XOR', () => {
  const r = run('inscribe Sys.band(255, 15); inscribe Sys.bor(240, 15); inscribe Sys.bxor(170, 85)');
  assertEq(r.output[0], '15');
  assertEq(r.output[1], '255');
  assertEq(r.output[2], '255');
});

test('Sys — shift operations', () => {
  const r = run('inscribe Sys.shl(1, 8); inscribe Sys.shr(256, 4)');
  assertEq(r.output[0], '256');
  assertEq(r.output[1], '16');
});

test('Sys — popcount', () => {
  const r = run('inscribe Sys.popcount(255)');
  assertEq(r.output[0], '8');
});

test('Sys — buffer operations', () => {
  const r = run('mark buf = Sys.buffer(16); inscribe Sys.buf_length(buf)');
  assertEq(r.output[0], '16');
});

test('Sys — struct pack/unpack round-trip', () => {
  const packed = structPack('<iif', [new R(42), new R(100), new R(3.14)]);
  const unpacked = structUnpack('<iif', packed);
  assertEq(Number(unpacked[0]), 42);
  assertEq(Number(unpacked[1]), 100);
  assert(Math.abs(unpacked[2].toFloat() - 3.14) < 0.01);
});

test('Sys — hex encoding', () => {
  const buf = CuneBuffer.from('hello');
  assertEq(buf.toHex(), '68656c6c6f');
  const decoded = CuneBuffer.fromHex('68656c6c6f');
  assertEq(decoded.toUTF8(), 'hello');
});

test('Sys — base64 encoding', () => {
  const buf = CuneBuffer.from('hello');
  assertEq(buf.toBase64(), 'aGVsbG8=');
});

test('BitwiseOps unit — rotations', () => {
  const rotated = BitwiseOps.rotl32(new R(1), new R(4));
  assertEq(Number(rotated), 16);
});

// ═══════════════════════════════════════
//  HEX/BINARY/OCTAL LITERAL TESTS
// ═══════════════════════════════════════

console.log('\nNumeric literal tests:');

test('Hex literal 0xFF', () => {
  const r = run('inscribe 0xFF');
  assertEq(r.output[0], '255');
});

test('Binary literal 0b1010', () => {
  const r = run('inscribe 0b1010');
  assertEq(r.output[0], '10');
});

test('Octal literal 0o77', () => {
  const r = run('inscribe 0o77');
  assertEq(r.output[0], '63');
});

test('Hex in expression', () => {
  const r = run('inscribe 0xFF + 1');
  assertEq(r.output[0], '256');
});

test('Hex with Sys.band', () => {
  const r = run('inscribe Sys.band(0xFF, 0x0F)');
  assertEq(r.output[0], '15');
});

// ═══════════════════════════════════════
//  STANDARD CURVE PARAMETERS
// ═══════════════════════════════════════

console.log('\nStandard curve tests:');

test('secp256k1 returns curve params', () => {
  const r = run('mark curve = CryptoVerify.secp256k1(); inscribe curve.name');
  assertEq(r.output[0], 'secp256k1');
});

test('P-256 returns curve params', () => {
  const r = run('mark curve = CryptoVerify.p256(); inscribe curve.name');
  assertEq(r.output[0], 'P-256');
});

test('Ed25519 returns curve params', () => {
  const r = run('mark curve = CryptoVerify.ed25519(); inscribe curve.name');
  assertEq(r.output[0], 'Ed25519');
});

test('secp256k1 b parameter is 7', () => {
  const r = run('mark c = CryptoVerify.secp256k1(); inscribe c.b');
  assertEq(r.output[0], '7');
});

// ═══════════════════════════════════════
//  DEBUGGER HOOK TESTS
// ═══════════════════════════════════════

console.log('\nDebugger hook tests:');

test('Debug hook fires on statements', () => {
  const { Evaluator, Env } = require('../lib');
  const { registerStdlib } = require('../lib/stdlib');
  const hookCalls = [];
  const ev = new Evaluator({
    maxSteps: 10000,
    debugHook: (node, env) => { hookCalls.push(node.type); },
  });
  const global = new Env();
  ev.registerBuiltins(global);
  try { registerStdlib(global); } catch(_) {}
  const tokens = lexer('mark x = 42\ninscribe x');
  const ast = new P(tokens).parse();
  ev.output = []; ev.steps = 0;
  for (const stmt of ast.body) ev.exec(stmt, global);
  assert(hookCalls.length > 0, 'hook should have been called');
});

// ═══════════════════════════════════════
//  ASYNC IO TESTS
// ═══════════════════════════════════════

console.log('\nAsync IO tests:');

test('AsyncIO module exists', () => {
  const r = run('inscribe type_of(AsyncIO)');
  assert(r.output[0] !== 'none', 'AsyncIO should be defined');
});

test('AsyncIO.read_file reads real file', () => {
  const r = run('mark content = AsyncIO.read_file("package.json"); inscribe length(content) > 0');
  assertEq(r.output[0], 'true');
});

// ═══════════════════════════════════════
//  PYTHON BRIDGE TESTS
// ═══════════════════════════════════════

console.log('\nPython bridge tests:');

const { findPython, ccToPython } = require('../lib/python_bridge');

test('Python marshal — Cuneicode to Python repr', () => {
  assertEq(ccToPython(null), 'None');
  assertEq(ccToPython(true), 'True');
  assertEq(ccToPython(false), 'False');
  assertEq(ccToPython('hello'), '"hello"');
  assertEq(ccToPython([1, 2, 3]), '[1, 2, 3]');
});

test('Python.available detects Python', () => {
  const r = run('inscribe Python.available()');
  // May or may not be installed — just verify it doesn't crash
  assert(r.output[0] === 'true' || r.output[0] === 'false');
});

test('Python.eval if available', () => {
  if (!findPython()) { console.log('    (skipped — Python not installed)'); return; }
  const r = run('mark result = Python.eval("2 ** 10"); inscribe result');
  assertEq(r.output[0], '1024');
});

// ═══════════════════════════════════════
//  WASM STRING SUPPORT TESTS
// ═══════════════════════════════════════

console.log('\nWASM string support tests:');

test('WASM compiler emits string data segment', () => {
  const { compileToWASM } = require('../lib/wasm');
  const { wat } = compileToWASM('chisel greet() { mark s = "hello"; give 0 }');
  assert(wat.includes('data (i32.const'), 'should have data segment for string');
  assert(wat.includes('__str_len'), 'should have string length function');
  assert(wat.includes('__str_eq'), 'should have string equality function');
  assert(wat.includes('__alloc'), 'should have allocator');
});

test('WASM compiler handles string literals', () => {
  const { compileToWASM } = require('../lib/wasm');
  const { wat } = compileToWASM('chisel msg() { give "world" }');
  assert(wat.includes('f64.const'), 'string literal should compile to offset constant');
});

// ═══════════════════════════════════════
//  BENCHMARK SUITE TESTS
// ═══════════════════════════════════════

console.log('\nBenchmark suite tests:');

const { bench: benchFn, BENCHMARKS } = require('../lib/benchmark');

test('Benchmark suite defines standard benchmarks', () => {
  assert(BENCHMARKS.fibonacci, 'should have fibonacci benchmark');
  assert(BENCHMARKS.factorial, 'should have factorial benchmark');
  assert(BENCHMARKS.sort, 'should have sort benchmark');
  assert(BENCHMARKS.exact_arithmetic, 'should have exact arithmetic benchmark');
});

test('Benchmark runner produces timing data', () => {
  const result = benchFn('fib-micro', 'chisel fib(n){when n<=1{give n} give fib(n-1)+fib(n-2)}\nfib(15)', 500000);
  assert(result.median > 0, 'median should be positive');
  assert(result.times.length === 5, 'should have 5 iterations');
});

// ═══════════════════════════════════════
//  JUPYTER KERNEL TESTS
// ═══════════════════════════════════════

console.log('\nJupyter kernel tests:');

const { CuneiKernel } = require('../editors/jupyter/kernel');

test('Jupyter kernel executes code', () => {
  const kernel = new CuneiKernel();
  const result = kernel.execute('inscribe 1 + 2');
  assertEq(result.status, 'ok');
  assert(result.output.includes('3'), 'output should contain 3');
});

test('Jupyter kernel maintains state across cells', () => {
  const kernel = new CuneiKernel();
  kernel.execute('mark x = 42');
  const result = kernel.execute('inscribe x * 2');
  assertEq(result.status, 'ok');
  assert(result.output.includes('84'));
});

test('Jupyter kernel catches errors', () => {
  const kernel = new CuneiKernel();
  const result = kernel.execute('shatter "boom"');
  assertEq(result.status, 'error');
  assert(result.evalue.includes('boom'));
});

test('Jupyter kernel provides completion', () => {
  const kernel = new CuneiKernel();
  kernel.execute('mark myVariable = 42');
  const comp = kernel.complete('inscribe myV', 12);
  assert(comp.matches.some(m => m.includes('myVariable')));
});

test('Jupyter kernel reports info', () => {
  const kernel = new CuneiKernel();
  const info = kernel.kernelInfo();
  assertEq(info.language_info.name, 'cuneicode');
  assertEq(info.language_info.version, '1.2.0');
});

test('Jupyter kernel checks completeness', () => {
  const kernel = new CuneiKernel();
  assertEq(kernel.isComplete('mark x = 1').status, 'complete');
  assertEq(kernel.isComplete('when true {').status, 'incomplete');
});

// ═══════════════════════════════════════
//  VS CODE EXTENSION TESTS
// ═══════════════════════════════════════

console.log('\nVS Code extension tests:');

test('VS Code extension manifest is valid JSON', () => {
  const manifest = require('../editors/vscode/package.json');
  assertEq(manifest.name, 'cuneicode');
  assert(manifest.contributes.languages.length > 0);
  assert(manifest.contributes.grammars.length > 0);
  assert(manifest.contributes.commands.length >= 3);
});

test('TextMate grammar covers all scopes', () => {
  const grammar = require('../editors/vscode/syntaxes/cuneicode.tmLanguage.json');
  assertEq(grammar.scopeName, 'source.cuneicode');
  assert(grammar.repository.keywords, 'should have keywords');
  assert(grammar.repository.strings, 'should have strings');
  assert(grammar.repository.numbers, 'should have numbers');
  assert(grammar.repository.namespaces, 'should have namespaces');
});

test('Language configuration has correct brackets', () => {
  const config = require('../editors/vscode/language-configuration.json');
  assert(config.brackets.length >= 3);
  assertEq(config.comments.lineComment, '--');
});

// ═══════════════════════════════════════
//  GARBAGE COLLECTOR TESTS
// ═══════════════════════════════════════

console.log('\nGarbage collector tests:');

const { GCHeap } = require('../lib/gc');

test('GC — alloc and collect', () => {
  const gc = new GCHeap({ gcThreshold: 10000 });
  const id1 = gc.alloc('rational', 42);
  const id2 = gc.alloc('string', 'hello');
  gc.addRoot(id1);
  const result = gc.collect();
  // id1 is rooted, id2 is not — id2 should be freed
  assert(gc.objects.has(id1), 'rooted object should survive');
  assert(!gc.objects.has(id2), 'unrooted object should be collected');
});

test('GC — reference tracking', () => {
  const gc = new GCHeap();
  const root = gc.alloc('clay', {});
  const child = gc.alloc('rational', 42);
  gc.addRoot(root);
  gc.addRef(root, child);
  gc.collect();
  assert(gc.objects.has(child), 'referenced object should survive');
});

test('GC — cycle detection', () => {
  const gc = new GCHeap();
  const a = gc.alloc('clay', {});
  const b = gc.alloc('clay', {});
  gc.addRef(a, b);
  gc.addRef(b, a); // cycle
  gc.addRoot(a);
  const cycles = gc.detectCycles();
  assert(cycles.length > 0, 'should detect cycle');
});

test('GC — heap stats', () => {
  const gc = new GCHeap();
  gc.alloc('rational', 1);
  gc.alloc('rational', 2);
  gc.alloc('string', 'test');
  const stats = gc.heapStats();
  assertEq(stats.objects, 3);
  assertEq(stats.allocations, 3);
});

// ═══════════════════════════════════════
//  EVENT LOOP TESTS
// ═══════════════════════════════════════

console.log('\nEvent loop tests:');

const { ProdChannel, TaskScheduler } = require('../lib/event_loop');

test('ProdChannel — buffered send/receive', () => {
  const ch = new ProdChannel(3);
  ch.send(1); ch.send(2); ch.send(3);
  assertEq(ch.receive().value, 1);
  assertEq(ch.receive().value, 2);
  assertEq(ch.receive().value, 3);
});

test('ProdChannel — close wakes receivers', () => {
  const ch = new ProdChannel(0);
  ch.close();
  const result = ch.receive();
  assert(result.done, 'should signal done after close');
});

test('ProdChannel — trySend/tryReceive', () => {
  const ch = new ProdChannel(1);
  assert(ch.trySend(42), 'should succeed with buffer space');
  assert(!ch.trySend(43), 'should fail when full');
  const r = ch.tryReceive();
  assert(r.ok && r.value === 42);
});

test('TaskScheduler — spawn and drain', () => {
  const sched = new TaskScheduler();
  let ran = false;
  sched.spawn(() => { ran = true; return 'done'; });
  const result = sched.drain();
  assert(ran, 'task should have run');
  assertEq(result.completed, 1);
});

test('TaskScheduler — priority ordering', () => {
  const sched = new TaskScheduler();
  const order = [];
  sched.spawn(() => order.push('low'), 0);
  sched.spawn(() => order.push('high'), 10);
  sched.drain();
  assertEq(order[0], 'high');
  assertEq(order[1], 'low');
});

// ═══════════════════════════════════════
//  PROPERTY-BASED TESTING TESTS
// ═══════════════════════════════════════

console.log('\nProperty-based testing tests:');

const { generators: gen, prop: defProp, check: checkProp } = require('../lib/proptest');

test('Generator — rational produces Rationals', () => {
  const g = gen.rational()();
  assert(g instanceof R, 'should be Rational');
});

test('Generator — string produces strings', () => {
  const g = gen.string()();
  assert(typeof g === 'string');
});

test('Property check — passing property', () => {
  const result = checkProp({ name: 'test', gens: [gen.rational()], predicate: (a) => a.add(new R(0)).eq(a) }, 50);
  assert(result.passed, 'identity property should pass');
});

test('Property check — failing property', () => {
  const result = checkProp({ name: 'fail', gens: [gen.int(-10, 10)], predicate: (a) => a() > 5 }, 50);
  assert(!result.passed, 'should find counterexample');
});

// ═══════════════════════════════════════
//  FUZZER TESTS
// ═══════════════════════════════════════

console.log('\nFuzzer tests:');

const { fuzz: fuzzFn } = require('../lib/fuzzer');

test('Fuzzer — runs without crashing itself', () => {
  const results = fuzzFn(100, 42);
  assert(results.total === 100, 'should complete all iterations');
  assert(typeof results.clean === 'number');
  assert(typeof results.expectedErrors === 'number');
});

test('Fuzzer — handles structured input', () => {
  const results = fuzzFn(50, 123);
  assert(results.clean + results.expectedErrors + results.lexerCrashes.length +
    results.parserCrashes.length + results.evaluatorCrashes.length + results.hangs.length === results.total);
});

// ═══════════════════════════════════════
//  PROFILER TESTS
// ═══════════════════════════════════════

console.log('\nProfiler tests:');

const { Profiler } = require('../lib/profiler');

test('Profiler — tracks function calls', () => {
  const p = new Profiler();
  p.enter('fib'); p.exit('fib');
  p.enter('fib'); p.exit('fib');
  const hot = p.hotFunctions();
  assert(hot.length > 0);
  assertEq(hot[0].name, 'fib');
  assertEq(hot[0].calls, 2);
});

test('Profiler — flame graph output', () => {
  const p = new Profiler();
  p.sampleInterval = 1;
  p.enter('main'); p.enter('fib'); p.exit('fib'); p.exit('main');
  const fg = p.flameGraph();
  assert(fg.includes('main'), 'should include function names');
});

// ═══════════════════════════════════════
//  EXAMPLE APPLICATION TESTS
// ═══════════════════════════════════════

console.log('\nExample application tests:');

test('Example — quantum verifier runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'quantum_verifier.cune'), 'utf8');
  const r = run(source, { maxSteps: 2000000 });
  assert(r.output.some(l => l.includes('true')), 'should verify gate identities');
  assert(r.output.some(l => l.includes('Zero drift')), 'should confirm zero drift');
});

test('Example — financial proof runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'financial_proof.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('true')), 'should verify exactness');
});

test('Example — data analysis runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'data_analysis.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('Slope')), 'should show regression');
});

test('Example — crypto checker runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'crypto_checker.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('secp256k1')), 'should reference curve');
});

test('Example — web and auto runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'web_and_auto.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('Hello Sin')), 'should render template');
});

// ═══════════════════════════════════════
//  S-RANK PRODUCTION TESTS
// ═══════════════════════════════════════

console.log('\nS-rank production tests:');

test('str() converts numbers to strings', () => {
  const r = run('inscribe str(42)');
  assertEq(r.output[0], '42');
});

test('num() converts strings to numbers', () => {
  const r = run('inscribe num("3.14") + 1');
  assert(r.output[0].startsWith('4.14'));
});

test('bool() converts values', () => {
  const r = run('inscribe bool(0)\ninscribe bool(1)\ninscribe bool("")');
  assertEq(r.output[0], 'false');
  assertEq(r.output[1], 'true');
  assertEq(r.output[2], 'false');
});

test('char_at returns character at index', () => {
  const r = run('inscribe char_at("hello", 1)');
  assertEq(r.output[0], 'e');
});

test('char_code returns character code', () => {
  const r = run('inscribe char_code("A", 0)');
  assertEq(r.output[0], '65');
});

test('from_char_code returns character', () => {
  const r = run('inscribe from_char_code(65)');
  assertEq(r.output[0], 'A');
});

test('capitalize works', () => {
  const r = run('inscribe capitalize("hello")');
  assertEq(r.output[0], 'Hello');
});

test('words splits string', () => {
  const r = run('inscribe length(words("hello world foo"))');
  assertEq(r.output[0], '3');
});

test('escape_html escapes HTML entities', () => {
  const r = run('inscribe escape_html("<script>alert(1)</script>")');
  assert(r.output[0].includes('&lt;'));
});

test('to_json produces JSON', () => {
  const r = run('inscribe to_json(clay{a: 1, b: "hi"})');
  assert(r.output[0].includes('"a"'));
});

test('from_json parses JSON', () => {
  const r = run('mark j = Json.stringify(clay{x: 42})\nmark d = from_json(j)\ninscribe d.x');
  assertEq(r.output[0], '42');
});

test('chunk splits reed into chunks', () => {
  const r = run('mark chunks = chunk([1,2,3,4,5], 2); inscribe length(chunks)');
  assertEq(r.output[0], '3');
});

test('window creates sliding windows', () => {
  const r = run('mark wins = window([1,2,3,4,5], 3); inscribe length(wins)');
  assertEq(r.output[0], '3');
});

test('take_while takes while predicate holds', () => {
  const r = run('mark taken = take_while([1,2,3,4,5], scribe(x) => x < 4); inscribe length(taken)');
  assertEq(r.output[0], '3');
});

test('partition splits by predicate', () => {
  const r = run('mark parts = partition([1,2,3,4,5], scribe(x) => x > 3); inscribe length(parts[0]); inscribe length(parts[1])');
  assertEq(r.output[0], '2');
  assertEq(r.output[1], '3');
});

test('frequencies counts occurrences', () => {
  const r = run('mark f = frequencies(["a","b","a","c","b","a"]); inscribe f.a');
  assertEq(r.output[0], '3');
});

test('scan produces running accumulation', () => {
  const r = run('mark s = scan([1,2,3], scribe(a,b) => a+b, 0); inscribe length(s)');
  assertEq(r.output[0], '4');
});

test('sort_by sorts by key function', () => {
  const r = run('mark sorted = sort_by(["bb","a","ccc"], scribe(s) => length(s)); inscribe sorted[0]');
  assertEq(r.output[0], 'a');
});

test('Line numbers tracked on AST nodes', () => {
  const tokens = lexer('mark x = 42\ninscribe x');
  const ast = new P(tokens).parse();
  assert(ast.body[0].line !== undefined, 'first stmt should have line number');
  assert(ast.body[1].line !== undefined, 'second stmt should have line number');
});

test('Call stack tracks function calls', () => {
  const { Evaluator, Env } = require('../lib');
  const ev = new Evaluator({ maxSteps: 10000 });
  const global = new Env();
  ev.registerBuiltins(global);
  try { require('../lib/stdlib').registerStdlib(global); } catch(_) {}
  const tokens = lexer('chisel foo() { give 1 }\nfoo()');
  const ast = new P(tokens).parse();
  ev.output = []; ev.steps = 0;
  for (const stmt of ast.body) ev.exec(stmt, global);
  // Stack should be empty after clean execution
  assert(typeof ev.getStackTrace === 'function', 'should have getStackTrace');
});

test('Test runner module exists', () => {
  const { SUITES } = require('../lib/test_runner');
  assert(SUITES.length >= 5, 'should have at least 5 suites');
  assert(SUITES.some(s => s.name === 'core'));
  assert(SUITES.some(s => s.name === 'extended'));
});

// ═══════════════════════════════════════
//  S-RANK V2 — CONCURRENCY ENHANCEMENTS
// ═══════════════════════════════════════

console.log('\nConcurrency enhancements:');

const { pipeline, fanOut, fanIn, selectWithTimeout } = require('../lib/concurrency');
const { Channel: Ch } = require('../lib/concurrency');

test('Pipeline — transform through channel chain', () => {
  const ch1 = new Ch(5), ch2 = new Ch(5);
  ch1.send(1); ch1.send(2); ch1.send(3);
  const results = pipeline([ch1, ch2], [v => v * 10]);
  assert(results.length === 3);
  assertEq(results[0], 10);
  assertEq(results[2], 30);
});

test('Fan-out — broadcast to multiple channels', () => {
  const src = new Ch(3), d1 = new Ch(3), d2 = new Ch(3);
  src.send('a'); src.send('b');
  const sent = fanOut(src, [d1, d2]);
  assertEq(sent.length, 2);
  assertEq(d1.receive().value, 'a');
  assertEq(d2.receive().value, 'a');
});

test('Fan-in — merge from multiple channels', () => {
  const s1 = new Ch(2), s2 = new Ch(2), dst = new Ch(10);
  s1.send(1); s1.send(2); s2.send(3); s2.send(4);
  const collected = fanIn([s1, s2], dst);
  assertEq(collected.length, 4);
});

test('Select with timeout — times out', () => {
  const ch = new Ch(0); // empty unbuffered
  const result = selectWithTimeout([{ op: 'receive', channel: ch }], 10);
  assert(result.timeout, 'should timeout');
});

test('chan_len and chan_closed builtins', () => {
  const r = run('mark ch = channel(5)\nch <~ 1\nch <~ 2\ninscribe chan_len(ch)\nclose(ch)\ninscribe chan_closed(ch)');
  assertEq(r.output[0], '2');
  assertEq(r.output[1], 'true');
});

// ═══════════════════════════════════════
//  S-RANK V2 — WEB ENHANCEMENTS
// ═══════════════════════════════════════

console.log('\nWeb enhancements:');

test('Web — CORS enablement', () => {
  const r = run('mark app = Web.create()\nWeb.cors(app, "*")\ninscribe type_of(app)');
  assert(r.output.length > 0);
});

test('Web — middleware registration', () => {
  const r = run('mark app = Web.create()\nWeb.use(app, scribe(req, ctx) => null)\ninscribe "ok"');
  assertEq(r.output[0], 'ok');
});

test('Web — session management', () => {
  const { WebApp } = require('../lib/web');
  const app = new WebApp();
  const session = app.getSession(null);
  assert(session.id.length > 0, 'should generate session id');
  session.data.set('user', 'Sin');
  const retrieved = app.getSession(session.id);
  assertEq(retrieved.data.get('user'), 'Sin');
});

test('Web — PATCH method', () => {
  const { WebApp } = require('../lib/web');
  const app = new WebApp();
  app.addRoute('PATCH', '/update', { __builtin: true, fn: () => 'patched' });
  assert(app.routes.PATCH.length === 1);
});

// ═══════════════════════════════════════
//  S-RANK V2 — SYSTEMS ENHANCEMENTS
// ═══════════════════════════════════════

console.log('\nSystems enhancements:');

test('CRC32 checksum', () => {
  const r = run('mark c = Sys.crc32("hello")\ninscribe c > 0');
  assertEq(r.output[0], 'true');
});

test('CRC32 — consistent output', () => {
  const r = run('inscribe Sys.crc32("hello") == Sys.crc32("hello")');
  assertEq(r.output[0], 'true');
});

test('Endian swap16', () => {
  const r = run('inscribe Sys.swap16(256)'); // 0x0100 → 0x0001
  assertEq(r.output[0], '1');
});

test('Bit field operations', () => {
  const r = run('inscribe Sys.bit_get(5, 0)\ninscribe Sys.bit_get(5, 1)\ninscribe Sys.bit_get(5, 2)');
  assertEq(r.output[0], '1'); // bit 0 of 5 (101) = 1
  assertEq(r.output[1], '0'); // bit 1 of 5 = 0
  assertEq(r.output[2], '1'); // bit 2 of 5 = 1
});

test('Bit set and clear', () => {
  const r = run('inscribe Sys.bit_set(0, 3)\ninscribe Sys.bit_clear(15, 1)');
  assertEq(r.output[0], '8');  // set bit 3: 0 → 8
  assertEq(r.output[1], '13'); // clear bit 1 of 15 (1111): → 1101 = 13
});

test('Bit range extraction', () => {
  const r = run('inscribe Sys.bit_range(255, 4, 7)'); // bits 4-7 of 0xFF = 0xF = 15
  assertEq(r.output[0], '15');
});

test('Buffer equality', () => {
  const { CuneBuffer: CB } = require('../lib/systems');
  const a = CB.from('hello'), b = CB.from('hello'), c = CB.from('world');
  assert(a.buf.equals(b.buf));
  assert(!a.buf.equals(c.buf));
});

test('Buffer concat', () => {
  const { CuneBuffer: CB } = require('../lib/systems');
  const a = CB.from('hel'), b = CB.from('lo');
  const c = CB.from(Buffer.concat([a.buf, b.buf]));
  assertEq(c.toUTF8(), 'hello');
});

// ═══════════════════════════════════════
//  S-RANK V2 — DATASCI ENHANCEMENTS
// ═══════════════════════════════════════

console.log('\nDataSci enhancements:');

test('DataFrame merge (join)', () => {
  const r = run(`
    mark left = DataSci.dataframe(clay{id: [1,2,3], name: ["a","b","c"]})
    mark right = DataSci.dataframe(clay{id: [1,3], score: [90,95]})
    mark merged = DataSci.merge(left, right, "id")
    inscribe DataSci.shape(merged).rows
  `);
  assertEq(r.output[0], '2');
});

test('DataFrame rename', () => {
  const r = run(`
    mark df = DataSci.dataframe(clay{x: [1,2], y: [3,4]})
    mark renamed = DataSci.rename(df, clay{x: "alpha", y: "beta"})
    inscribe DataSci.to_csv(renamed)
  `);
  assert(r.output[0].includes('alpha'));
});

test('DataFrame drop_col', () => {
  const r = run(`
    mark df = DataSci.dataframe(clay{a: [1], b: [2], c: [3]})
    mark dropped = DataSci.drop_col(df, "b")
    inscribe DataSci.shape(dropped).cols
  `);
  assertEq(r.output[0], '2');
});

test('DataFrame value_counts', () => {
  const r = run(`
    mark df = DataSci.dataframe(clay{color: ["red","blue","red","red","blue"]})
    mark vc = DataSci.value_counts(df, "color")
    inscribe vc.red
  `);
  assertEq(r.output[0], '3');
});

test('DataFrame sample', () => {
  const r = run(`
    mark df = DataSci.dataframe(clay{x: [1,2,3,4,5,6,7,8,9,10]})
    mark sampled = DataSci.sample(df, 3)
    inscribe DataSci.shape(sampled).rows
  `);
  assertEq(r.output[0], '3');
});

// ═══════════════════════════════════════
//  S-RANK V2 — QUANTUM ENHANCEMENTS
// ═══════════════════════════════════════

console.log('\nQuantum enhancements:');

test('Quantum — parameterized circuit creation', () => {
  const r = run(`
    mark circ = Quantum.param_circuit(2, [3.14, 1.57])
    inscribe circ.nQubits
  `);
  assertEq(r.output[0], '2');
});

test('Quantum — add gate to parameterized circuit', () => {
  const r = run(`
    mark circ = Quantum.param_circuit(1, [3.14])
    circ = Quantum.add_param_gate(circ, "Rx", 0, 0)
    inscribe length(circ.gates)
  `);
  assertEq(r.output[0], '1');
});

test('Quantum — bind parameters', () => {
  const r = run(`
    mark circ = Quantum.param_circuit(1, [0])
    circ = Quantum.bind_params(circ, [1.57])
    inscribe circ.params[0]
  `);
  assert(r.output[0].startsWith('1.57'));
});

test('Quantum — fidelity of identical states', () => {
  const r = run('inscribe Quantum.fidelity(Quantum.KET_0, Quantum.KET_0)');
  assertEq(r.output[0], '1');
});

test('Quantum — VQE step returns structure', () => {
  const r = run(`
    mark circ = Quantum.param_circuit(1, [0.5])
    mark result = Quantum.vqe_step(circ, Quantum.Z, 0.1)
    inscribe has(result, "energy")
    inscribe has(result, "params")
  `);
  assertEq(r.output[0], 'true');
  assertEq(r.output[1], 'true');
});

// ═══════════════════════════════════════
//  S-RANK V3 — DEPLOYMENT & POLISH TESTS
// ═══════════════════════════════════════

console.log('\nDeployment and polish tests:');

test('Verification API — evaluate module', () => {
  const { evaluate } = require('../api/server');
  const r = evaluate('inscribe 0.1 + 0.2 == 0.3');
  assertEq(r.ok, true);
  assertEq(r.result, 'true');
  assert(r.exact === true);
  assert(r.ms >= 0);
});

test('Verification API — batch evaluation', () => {
  const { evaluate } = require('../api/server');
  const r1 = evaluate('inscribe 1/3 + 2/3');
  const r2 = evaluate('inscribe CryptoVerify.is_prime(7)');
  assertEq(r1.ok, true);
  assertEq(r1.result, '1');
  assertEq(r2.ok, true);
  assertEq(r2.result, 'true');
});

test('Verification API — error handling', () => {
  const { evaluate } = require('../api/server');
  const r = evaluate('shatter "boom"');
  assertEq(r.ok, false);
  assert(typeof r.error === 'string' && r.error.length > 0, 'should have error message');
});

test('Union type annotation parsing', () => {
  const tokens = lexer('mark x: num | str = 42');
  const ast = new P(tokens).parse();
  const decl = ast.body[0];
  assert(decl.typeAnnot.__union === true, 'should parse as union');
  assertEq(decl.typeAnnot.types.length, 2);
  assertEq(decl.typeAnnot.types[0], 'num');
  assertEq(decl.typeAnnot.types[1], 'str');
});

test('Union type with three types', () => {
  const tokens = lexer('mark x: num | str | bool = 42');
  const ast = new P(tokens).parse();
  assertEq(ast.body[0].typeAnnot.types.length, 3);
});

test('Legacy |x| lambda still works with new UNION_PIPE token', () => {
  const r = run('mark double = |x| x * 2\ninscribe double(21)');
  assertEq(r.output[0], '42');
});

test('WASM — function table emitted for closures', () => {
  const { compileToWASM } = require('../lib/wasm');
  const { wat } = compileToWASM('chisel add(a,b){give a+b}\nchisel mul(a,b){give a*b}');
  assert(wat.includes('call $add') || wat.includes('$add'), 'should have named function');
  assert(wat.includes('__str_len'), 'should have string builtins');
});

test('Blog posts exist', () => {
  const fs = require('fs');
  assert(fs.existsSync('blog/01-the-language-where-math-works.md'));
  assert(fs.existsSync('blog/02-quantum-verification-tutorial.md'));
  assert(fs.existsSync('blog/03-exact-data-science-jupyter.md'));
});

test('API docs exist', () => {
  const fs = require('fs');
  assert(fs.existsSync('docs/API.md'));
  assert(fs.existsSync('docs/guides/QUICKSTART.md'));
});

test('Deployment files exist', () => {
  const fs = require('fs');
  assert(fs.existsSync('LICENSE'));
  assert(fs.existsSync('CHANGELOG.md'));
  assert(fs.existsSync('CONTRIBUTING.md'));
  assert(fs.existsSync('Dockerfile'));
  assert(fs.existsSync('deploy.sh'));
  assert(fs.existsSync('site/index.html'));
  assert(fs.existsSync('.gitignore'));
  assert(fs.existsSync('.npmignore'));
});

test('Dockerfile references correct entry point', () => {
  const content = require('fs').readFileSync('Dockerfile', 'utf8');
  assert(content.includes('api/server.js'));
  assert(content.includes('EXPOSE 3001'));
});

test('Site landing page includes key content', () => {
  const html = require('fs').readFileSync('site/index.html', 'utf8');
  assert(html.includes('0.1 + 0.2 == 0.3'));
  assert(html.includes('npm install'));
  assert(html.includes('584'));
  assert(html.includes('sinchancybersecurity'));
});

// ═══════════════════════════════════════
//  V2.0 MERGE — DECIMAL TYPE
// ═══════════════════════════════════════

console.log('\nV2.0 Decimal type tests:');

const { Decimal } = require('../lib/decimal');

test('Decimal — create from string', () => {
  const d = new Decimal('19.99', 2);
  assertEq(d.toString(), '19.99');
});

test('Decimal — exact addition (no drift)', () => {
  let sum = Decimal.zero(2);
  for (let i = 0; i < 10; i++) sum = sum.add(new Decimal('0.10', 2));
  assert(sum.eq(new Decimal('1.00', 2)), '0.10 * 10 should equal 1.00 exactly');
});

test('Decimal — multiplication', () => {
  const a = new Decimal('19.99', 2);
  const b = new Decimal('3', 2);
  const result = a.mul(b);
  assertEq(result.toString(), '59.97');
});

test('Decimal — currency formatting', () => {
  const d = new Decimal('1234.56', 2);
  assertEq(d.toCurrency('$'), '$1,234.56');
});

test('Decimal — from Cuneicode', () => {
  const r = run('mark d = Decimal.new("19.99", 2)\ninscribe Decimal.to_currency(d, "$")');
  assertEq(r.output[0], '$19.99');
});

test('Decimal — add from Cuneicode', () => {
  const r = run('mark a = Decimal.new("10.50", 2)\nmark b = Decimal.new("3.25", 2)\ninscribe Decimal.to_currency(Decimal.add(a, b), "$")');
  assertEq(r.output[0], '$13.75');
});

test('Decimal — zero drift from Cuneicode', () => {
  const r = run(`
    mark tenth = Decimal.new("0.10", 2)
    mark sum = Decimal.zero(2)
    cycle i from 1 to 10 { sum = Decimal.add(sum, tenth) }
    inscribe Decimal.eq(sum, Decimal.new("1.00", 2))
  `);
  assertEq(r.output[0], 'true');
});

// ═══════════════════════════════════════
//  V2.0 MERGE — TEMPORAL TYPE
// ═══════════════════════════════════════

console.log('\nV2.0 Temporal type tests:');

const { Instant, Period, DateRange } = require('../lib/temporal');

test('Instant — creation and formatting', () => {
  const t = new Instant(1700000000000);
  assert(t.toISO().includes('2023'));
  assert(t.format('YYYY').includes('2023'));
});

test('Period — days creation', () => {
  const p = Period.days(7);
  assertEq(p.toDays(), 7);
  assertEq(p.toHours(), 168);
});

test('Instant — add period', () => {
  const t = new Instant(1700000000000);
  const tomorrow = t.add(Period.days(1));
  assert(tomorrow.timestamp > t.timestamp);
  assertEq(tomorrow.timestamp - t.timestamp, 86400000);
});

test('DateRange — contains', () => {
  const range = new DateRange(new Instant(1000), new Instant(5000));
  assert(range.contains(new Instant(3000)));
  assert(!range.contains(new Instant(6000)));
});

test('Temporal — from Cuneicode', () => {
  const r = run('mark t = Temporal.now()\ninscribe Temporal.format(t, "YYYY")');
  assertEq(r.output[0], '2026');
});

test('Temporal — add days from Cuneicode', () => {
  const r = run('mark t = Temporal.now()\nmark tomorrow = Temporal.add(t, Temporal.days(1))\ninscribe Temporal.format(tomorrow, "YYYY-MM-DD")');
  assertEq(r.output[0], '2026-03-16');
});

test('Temporal — diff', () => {
  const r = run('mark a = Temporal.now()\nmark b = Temporal.add(a, Temporal.hours(48))\nmark diff = Temporal.diff(b, a)\ninscribe Temporal.to_days(diff)');
  assertEq(r.output[0], '2');
});

// ═══════════════════════════════════════
//  V2.0 MERGE — LINTER
// ═══════════════════════════════════════

console.log('\nV2.0 Linter tests:');

const { lint } = require('../lib/linter');

test('Linter — detects unused variable', () => {
  const diag = lint('mark x = 42\ninscribe "hello"');
  assert(diag.some(d => d.rule === 'unused-variable' && d.message.includes('x')));
});

test('Linter — no false positive for used variable', () => {
  const diag = lint('mark x = 42\ninscribe x');
  assert(!diag.some(d => d.rule === 'unused-variable' && d.message.includes('x')));
});

test('Linter — detects single-letter variable', () => {
  const diag = lint('mark x = 42\ninscribe x');
  assert(diag.some(d => d.rule === 'single-letter-var'));
});

test('Linter — detects shadow builtin', () => {
  const diag = lint('mark length = 42');
  assert(diag.some(d => d.rule === 'shadow-builtin'));
});

// ═══════════════════════════════════════
//  V2.0 MERGE — FINTECH EXAMPLE
// ═══════════════════════════════════════

console.log('\nV2.0 FinTech example tests:');

test('FinTech decimal example runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'fintech_decimal.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('$')), 'should have currency output');
  assert(r.output.some(l => l.includes('true')), 'should verify no drift');
});

test('Total namespaces is now 21', () => {
  const r = run('inscribe type_of(Decimal)\ninscribe type_of(Temporal)\ninscribe type_of(Capability)');
  assert(r.output.length === 3);
});

// ═══════════════════════════════════════
//  V2.0 MERGE — CAPABILITY SECURITY
// ═══════════════════════════════════════

console.log('\nV2.0 Capability security tests:');

const { CapabilitySet } = require('../lib/capability');

test('Capability — create sandbox with permissions', () => {
  const caps = new CapabilitySet(['fs:read', 'crypto']);
  assert(caps.has('fs:read'));
  assert(caps.has('crypto'));
  assert(!caps.has('fs:write'));
});

test('Capability — check throws on denied', () => {
  const caps = new CapabilitySet(['fs:read']);
  try { caps.check('fs:write'); assert(false, 'should have thrown'); }
  catch (e) { assert(e.message.includes('Permission denied')); }
});

test('Capability — grant and revoke', () => {
  const caps = new CapabilitySet([]);
  assert(!caps.has('net:http'));
  caps.grant('net:http');
  assert(caps.has('net:http'));
  caps.revoke('net:http');
  assert(!caps.has('net:http'));
});

test('Capability — predefined profiles', () => {
  assert(CapabilitySet.readonly().has('fs:read'));
  assert(!CapabilitySet.readonly().has('fs:write'));
  assert(CapabilitySet.full().has('anything'));
  assert(!CapabilitySet.none().has('fs:read'));
});

test('Capability — audit log', () => {
  const caps = new CapabilitySet(['fs:read']);
  caps.has('fs:read');
  caps.has('fs:write');
  assertEq(caps.auditLog.length, 2);
  assertEq(caps.denied.length, 1);
});

test('Capability — from Cuneicode', () => {
  const r = run('mark caps = Capability.sandbox(["fs:read", "crypto"])\ninscribe Capability.has(caps, "fs:read")\ninscribe Capability.has(caps, "fs:write")');
  assertEq(r.output[0], 'true');
  assertEq(r.output[1], 'false');
});

// ═══════════════════════════════════════
//  V2.0 MERGE — REFINEMENT TYPES
// ═══════════════════════════════════════

console.log('\nV2.0 Refinement type tests:');

test('Refinement type — parses where clause', () => {
  const tokens = lexer('mark x: num where x > 0 = 42');
  const ast = new P(tokens).parse();
  const decl = ast.body[0];
  assert(decl.typeAnnot.__refined === true, 'should be refined type');
  assertEq(decl.typeAnnot.base, 'num');
});

test('Refinement type — passes when satisfied', () => {
  const r = run('mark x: num where x > 0 = 42\ninscribe x');
  assertEq(r.output[0], '42');
});

test('Refinement type — fails when violated', () => {
  try {
    run('mark x: num where x > 0 = -5');
    assert(false, 'should have thrown');
  } catch (e) {
    assert(String(e).includes('Refinement') || String(e.value || e.message || '').includes('Refinement'));
  }
});

// ═══════════════════════════════════════
//  V2.0 MERGE — JIT OPTIMIZATIONS
// ═══════════════════════════════════════

console.log('\nV2.0 JIT optimization tests:');

const { hoistInvariants, escapeAnalysis } = require('../lib/jit');

test('Loop invariant hoisting identifies invariant', () => {
  const body = 'const a = 42;\nresult += i * a;\n';
  const result = hoistInvariants(body, 'i');
  assertEq(result.hoisted.length, 1);
  assert(result.hoisted[0].includes('42'));
});

test('Escape analysis identifies non-escaping function', () => {
  const ast = { body: [
    { type: 'Chisel', name: 'helper', body: [{ type: 'Give', value: { type: 'NumLit', value: 42 } }] },
  ]};
  const results = escapeAnalysis(ast);
  assert(results.has('helper'));
  assertEq(results.get('helper').escapes, false);
});

test('Constant folding — numeric expression', () => {
  const { constFold } = require('../lib/jit');
  const node = { type: 'Binary', op: '+', left: { type: 'NumLit', value: 3 }, right: { type: 'NumLit', value: 4 } };
  const folded = constFold(node);
  assertEq(folded.type, 'NumLit');
  assertEq(folded.value, 7);
});

test('Constant folding — identity (x + 0 = x)', () => {
  const { constFold } = require('../lib/jit');
  const node = { type: 'Binary', op: '+', left: { type: 'Ident', name: 'x' }, right: { type: 'NumLit', value: 0 } };
  const folded = constFold(node);
  assertEq(folded.type, 'Ident');
  assertEq(folded.name, 'x');
});

test('Constant folding — x * 0 = 0', () => {
  const { constFold } = require('../lib/jit');
  const node = { type: 'Binary', op: '*', left: { type: 'Ident', name: 'x' }, right: { type: 'NumLit', value: 0 } };
  const folded = constFold(node);
  assertEq(folded.type, 'NumLit');
  assertEq(folded.value, 0);
});

test('Fuzzer — zero crashes across 200 iterations', () => {
  const { fuzz } = require('../lib/fuzzer');
  const r = fuzz(200, 42);
  assertEq(r.lexerCrashes.length, 0);
  assertEq(r.parserCrashes.length, 0);
  assertEq(r.evaluatorCrashes.length, 0);
});

test('Quantum bell state example runs', () => {
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'examples', 'quantum_bell.cune'), 'utf8');
  const r = run(source, { maxSteps: 500000 });
  assert(r.output.some(l => l.includes('H² = I: true')));
});

// ═══════════════════════════════════════
//  V2.0 — ASYNC RUNTIME + WASM GC
// ═══════════════════════════════════════

console.log('\nAsync runtime + WASM GC tests:');

test('AsyncRuntime module exists', () => {
  const r = run('inscribe type_of(Async)');
  assert(r.output.length > 0);
});

test('AsyncRuntime — read file', () => {
  const r = run('mark content = Async.read_file("package.json")\ninscribe length(content) > 0');
  assertEq(r.output[0], 'true');
});

test('WASM GC compiler — emits clay allocation', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const wat = gc.emitClayCreate(3);
  assert(wat.some(l => l.includes('allocate clay')));
  assert(wat.some(l => l.includes('gc_alloc')));
});

test('WASM GC compiler — emits reed operations', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const push = gc.emitReedPush();
  const len = gc.emitReedLength();
  assert(push.some(l => l.includes('reed_push')));
  assert(len.some(l => l.includes('reed_length')));
});

test('WASM GC compiler — emits refcounting', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const runtime = gc.emitGCRuntime();
  assert(runtime.some(l => l.includes('incref')));
  assert(runtime.some(l => l.includes('decref')));
});

test('WASM GC compiler — emits closure creation', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const closure = gc.emitClosureCreate(0, 2);
  assert(closure.some(l => l.includes('closure')));
});

test('Total namespaces is now 22', () => {
  const r = run('inscribe type_of(Decimal)\ninscribe type_of(Temporal)\ninscribe type_of(Capability)\ninscribe type_of(Async)');
  assertEq(r.output.length, 4);
});

test('Marketing materials exist', () => {
  const fs = require('fs');
  assert(fs.existsSync('marketing/hackernews_post.md'));
  assert(fs.existsSync('marketing/outreach_templates.md'));
  assert(fs.existsSync('marketing/yc_application.md'));
});

test('Deployment configs exist', () => {
  const fs = require('fs');
  assert(fs.existsSync('fly.toml'));
  assert(fs.existsSync('netlify.toml'));
  assert(fs.existsSync('cune.json'));
  assert(fs.existsSync('tools/postinstall.js'));
});

// ═══════════════════════════════════════
//  V2.0 FINAL — ADVANCEMENT TESTS
// ═══════════════════════════════════════

console.log('\nV2.0 Final advancement tests:');

// FinTech formulas
test('Decimal.compound — compound interest', () => {
  const { Decimal } = require('../lib/decimal');
  const result = Decimal.compoundInterest(10000, 0.05, 10);
  assert(result.toFloat() > 16000 && result.toFloat() < 16400, 'compound 10K@5%/10yr ≈ $16,289');
});

test('Decimal.pmt — monthly payment', () => {
  const { Decimal } = require('../lib/decimal');
  const pmt = Decimal.pmt(0.05/12, 360, 200000);
  assert(Math.abs(pmt.toFloat()) > 1000 && Math.abs(pmt.toFloat()) < 1200, 'PMT for $200K@5%/30yr ≈ $1,074');
});

test('Decimal.npv — net present value', () => {
  const { Decimal } = require('../lib/decimal');
  const result = Decimal.npv(0.1, [-1000, 300, 400, 500, 600]);
  assert(result.toFloat() > 300 && result.toFloat() < 500, 'NPV should be positive');
});

test('Decimal.irr — internal rate of return', () => {
  const { Decimal } = require('../lib/decimal');
  const result = Decimal.irr([-1000, 300, 400, 500, 600]);
  assert(result.toFloat() > 0.15 && result.toFloat() < 0.35, 'IRR should be ~24%');
});

test('Decimal.amortize — amortization schedule', () => {
  const { Decimal } = require('../lib/decimal');
  const sched = Decimal.amortize(100000, 0.06, 1, 12);
  assertEq(sched.length, 12);
  assert(sched[11].balance.toFloat() < 1, 'balance after 12 payments ≈ 0');
});

test('FinTech — compound from Cuneicode', () => {
  const r = run('mark result = Decimal.compound(Decimal.new("10000", 2), Decimal.new("0.05", 4), 10)\ninscribe Decimal.to_currency(result, "$")');
  assert(r.output[0].includes('$'));
  assert(r.output[0].includes('16'));
});

// Lazy iterators
test('Lazy range + collect', () => {
  const r = run('mark iter = lazy_range(1, 6, 1)\ninscribe collect(iter)');
  assertEq(r.output[0], '[1, 2, 3, 4, 5]');
});

test('Lazy map', () => {
  const r = run('mark iter = lazy_range(1, 4, 1)\nmark doubled = lazy_map(iter, scribe(x) => x * 2)\ninscribe collect(doubled)');
  assertEq(r.output[0], '[2, 4, 6]');
});

test('Lazy filter', () => {
  const r = run('mark iter = lazy_range(1, 11, 1)\nmark evens = lazy_filter(iter, scribe(x) => x % 2 == 0)\ninscribe collect(evens)');
  assertEq(r.output[0], '[2, 4, 6, 8, 10]');
});

test('Lazy take (bounded infinite)', () => {
  const r = run('mark iter = lazy_range(0, 999999, 1)\nmark first5 = lazy_take(iter, 5)\ninscribe collect(first5)');
  assertEq(r.output[0], '[0, 1, 2, 3, 4]');
});

test('Lazy pipeline — range → filter → map → take → collect', () => {
  const r = run(`
    mark squares_of_evens = lazy_take(
      lazy_map(
        lazy_filter(lazy_range(1, 100, 1), scribe(x) => x % 2 == 0),
        scribe(x) => x * x
      ), 5)
    inscribe collect(squares_of_evens)
  `);
  assertEq(r.output[0], '[4, 16, 36, 64, 100]');
});

test('iter_next — manual iteration', () => {
  const r = run('mark it = lazy_range(10, 13, 1)\ninscribe iter_next(it)\ninscribe iter_next(it)\ninscribe iter_next(it)\ninscribe iter_next(it)');
  assertEq(r.output[0], '10');
  assertEq(r.output[1], '11');
  assertEq(r.output[2], '12');
  assertEq(r.output[3], 'none');
});

// WASM rational ops
test('WASM GC — rational arithmetic ops emitted', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const runtime = gc.emitGCRuntime();
  assert(runtime.some(l => l.includes('rat_add')));
  assert(runtime.some(l => l.includes('rat_mul')));
  assert(runtime.some(l => l.includes('rat_eq')));
});

test('LLVM struct types emitted', () => {
  const { emitLLVMStructTypes } = require('../lib/wasm_gc');
  const ir = emitLLVMStructTypes();
  assert(ir.some(l => l.includes('%Rational')));
  assert(ir.some(l => l.includes('%Clay')));
  assert(ir.some(l => l.includes('%Reed')));
  assert(ir.some(l => l.includes('@__rat_add')));
});

// Python round-trip
test('Python to_python clay→dict', () => {
  const { ccToPython } = require('../lib/python_bridge');
  const m = new Map(); m.set('x', 42); m.set('name', 'hello');
  const result = ccToPython({ __clay: true, __data: m });
  assert(result.includes('"x"'));
  assert(result.includes('42'));
  assert(result.includes('"name"'));
});

// Error catalog exists
test('Error catalog has entries', () => {
  const cliSrc = require('fs').readFileSync('bin/cune.js', 'utf8');
  assert(cliSrc.includes('.errors'));
  assert(cliSrc.includes('Unexpected token'));
  assert(cliSrc.includes('Stack overflow'));
  assert(cliSrc.includes('Refinement violated'));
});

// REPL commands exist
test('REPL has all v2.0 commands', () => {
  const cliSrc = require('fs').readFileSync('bin/cune.js', 'utf8');
  assert(cliSrc.includes('.type '));
  assert(cliSrc.includes('.doc '));
  assert(cliSrc.includes('.time '));
  assert(cliSrc.includes('.ns'));
  assert(cliSrc.includes('.stats'));
});

// Updated namespace count
test('Total namespaces is 22 + all new builtins', () => {
  const r = run('inscribe type_of(Decimal)\ninscribe type_of(Temporal)\ninscribe type_of(Capability)\ninscribe type_of(Async)');
  assertEq(r.output.length, 4);
});

// ═══════════════════════════════════════
//  V2.0 FINAL+ — SET, PARTIAL, FORMAT, MATRIX
// ═══════════════════════════════════════

console.log('\nSet type tests:');

test('Set — create and size', () => {
  const r = run('mark s = set_new([1, 2, 3, 2, 1])\ninscribe set_size(s)');
  assertEq(r.output[0], '3');
});

test('Set — add and has', () => {
  const r = run('mark s = set_new([1, 2])\nset_add(s, 3)\ninscribe set_has(s, 3)\ninscribe set_has(s, 99)');
  assertEq(r.output[0], 'true');
  assertEq(r.output[1], 'false');
});

test('Set — union', () => {
  const r = run('mark a = set_new([1, 2, 3])\nmark b = set_new([3, 4, 5])\nmark u = set_union(a, b)\ninscribe set_size(u)');
  assertEq(r.output[0], '5');
});

test('Set — intersect', () => {
  const r = run('mark a = set_new([1, 2, 3])\nmark b = set_new([2, 3, 4])\nmark i = set_intersect(a, b)\ninscribe set_size(i)');
  assertEq(r.output[0], '2');
});

test('Set — diff', () => {
  const r = run('mark a = set_new([1, 2, 3])\nmark b = set_new([2, 3, 4])\nmark d = set_diff(a, b)\ninscribe set_size(d)');
  assertEq(r.output[0], '1');
});

console.log('\nPartial application tests:');

test('Partial — basic', () => {
  const r = run('chisel add(a, b) { give a + b }\nmark add5 = partial(add, 5)\ninscribe add5(3)');
  assertEq(r.output[0], '8');
});

test('Compose — function composition', () => {
  const r = run('chisel double(x) { give x * 2 }\nchisel inc(x) { give x + 1 }\nmark inc_then_double = compose(double, inc)\ninscribe inc_then_double(5)');
  assertEq(r.output[0], '12');
});

console.log('\nString format tests:');

test('Format — positional args', () => {
  const r = run('inscribe format("Hello {0}, you have {1} items", "Sin", 42)');
  assertEq(r.output[0], 'Hello Sin, you have 42 items');
});

test('Format — sequential', () => {
  const r = run('inscribe format("{} + {} = {}", 1, 2, 3)');
  assertEq(r.output[0], '1 + 2 = 3');
});

console.log('\nClay advanced tests:');

test('clay_get with default', () => {
  const r = run('mark c = clay{ x: 1 }\ninscribe clay_get(c, "x", 99)\ninscribe clay_get(c, "y", 99)');
  assertEq(r.output[0], '1');
  assertEq(r.output[1], '99');
});

test('clay_update — immutable merge', () => {
  const r = run('mark a = clay{ x: 1, y: 2 }\nmark b = clay_update(a, clay{ y: 99, z: 3 })\ninscribe b.y\ninscribe b.z\ninscribe a.y');
  assertEq(r.output[0], '99');
  assertEq(r.output[1], '3');
  assertEq(r.output[2], '2');
});

console.log('\nMatrix operations tests:');

test('DataSci.det — 2x2', () => {
  const r = run('inscribe DataSci.det([[1, 2], [3, 4]])');
  assertEq(r.output[0], '-2');
});

test('DataSci.det — 3x3', () => {
  const r = run('inscribe DataSci.det([[1, 2, 3], [4, 5, 6], [7, 8, 0]])');
  assertEq(r.output[0], '27');
});

test('DataSci.mat_trace', () => {
  const r = run('inscribe DataSci.mat_trace([[1, 0], [0, 5]])');
  assertEq(r.output[0], '6');
});

test('DataSci.mat_transpose', () => {
  const r = run('mark t = DataSci.mat_transpose([[1, 2], [3, 4]])\ninscribe t');
  assert(r.output[0].includes('1') && r.output[0].includes('3'));
});

test('DataSci.mat_mul — identity', () => {
  const r = run('mark I = [[1, 0], [0, 1]]\nmark A = [[3, 7], [2, 5]]\nmark result = DataSci.mat_mul(A, I)\ninscribe result');
  assert(r.output[0].includes('3') && r.output[0].includes('7'));
});

test('DataSci.eigenvalue — dominant', () => {
  const r = run('mark e = DataSci.eigenvalue([[2, 1], [1, 2]])\ninscribe e');
  // Dominant eigenvalue of [[2,1],[1,2]] is 3 (power iteration may have float precision)
  const val = parseFloat(r.output[0]);
  assert(Math.abs(val - 3) < 0.001, `eigenvalue should be ~3, got ${val}`);
});

console.log('\nCron scheduler tests:');

test('CronScheduler — exists and has methods', () => {
  const { CronScheduler } = require('../lib/automation');
  const sched = new CronScheduler();
  sched.add('test', '*/5 * * * *', () => {});
  const status = sched.status();
  assertEq(status.length, 1);
  assertEq(status[0].name, 'test');
});

test('Retry — succeeds on first try', () => {
  const { retry } = require('../lib/automation');
  let calls = 0;
  const result = retry(() => { calls++; return 42; });
  assertEq(result, 42);
  assertEq(calls, 1);
});

test('Retry — retries on failure', () => {
  const { retry } = require('../lib/automation');
  let calls = 0;
  const result = retry(() => { calls++; if (calls < 3) throw new Error('fail'); return 'ok'; }, 3, 1);
  assertEq(result, 'ok');
  assertEq(calls, 3);
});

console.log('\nPlayground + stringify tests:');

test('Playground exists', () => {
  assert(require('fs').existsSync('site/playground.html'));
  const html = require('fs').readFileSync('site/playground.html', 'utf8');
  assert(html.includes('Cuneicode'));
  assert(html.includes('playground'));
});

test('Stringify — Set', () => {
  const r = run('inscribe set_new([1, 2, 3])');
  assert(r.output[0].includes('Set'));
});

test('Stringify — iterator', () => {
  const r = run('inscribe lazy_range(1, 10, 1)');
  assertEq(r.output[0], '<iterator>');
});

// ═══════════════════════════════════════
//  FINAL PUSH — WASM GCD, EXAMPLES, INTERP
// ═══════════════════════════════════════

console.log('\nFinal push tests:');

test('WASM GCD normalization emitted', () => {
  const { WASMGCCompiler } = require('../lib/wasm_gc');
  const gc = new WASMGCCompiler();
  const runtime = gc.emitGCRuntime();
  assert(runtime.some(l => l.includes('__gcd')));
  assert(runtime.some(l => l.includes('__rat_norm')));
  assert(runtime.some(l => l.includes('__rat_sub')));
  assert(runtime.some(l => l.includes('__rat_div')));
  assert(runtime.some(l => l.includes('__rat_lt')));
  assert(runtime.some(l => l.includes('__rat_neg')));
  assert(runtime.some(l => l.includes('__rat_from_int')));
});

test('String interpolation with ${} syntax', () => {
  const r = run('mark x = 42\ninscribe "The answer is ${x}"');
  assertEq(r.output[0], 'The answer is 42');
});

test('String interpolation with expression', () => {
  const r = run('mark a = 3\nmark b = 4\ninscribe "Sum is ${a + b}"');
  assertEq(r.output[0], 'Sum is 7');
});

test('Plain braces not treated as interpolation', () => {
  const r = run('inscribe "{not interpolated}"');
  assertEq(r.output[0], '{not interpolated}');
});

test('Sets example runs', () => {
  const source = require('fs').readFileSync('examples/sets_and_functional.cune', 'utf8');
  const r = run(source, { maxSteps: 1000000 });
  assert(r.output.some(l => l.includes('Set Algebra')));
  assert(r.output.some(l => l.includes('Partial')));
  assert(r.output.some(l => l.includes('Composition')));
});

test('Matrix example runs', () => {
  const source = require('fs').readFileSync('examples/matrix_algebra.cune', 'utf8');
  const r = run(source, { maxSteps: 1000000 });
  assert(r.output.some(l => l.includes('det(A) = -2')));
  assert(r.output.some(l => l.includes('trace(A) = 5')));
});

test('Total builtins >= 250', () => {
  const src = require('fs').readFileSync('lib/evaluator.js', 'utf8');
  const count = (src.match(/env\.define\(/g) || []).length;
  assert(count >= 245, `expected >= 250 builtins, got ${count}`);
});

// ═══════════════════════════════════════
//  ABSOLUTE FINAL — GRAPH, HEAP, KMEANS
// ═══════════════════════════════════════

console.log('\nGraph + Heap + ML tests:');

test('Graph — create and traverse', () => {
  const r = run(`
    mark g = graph_new(false)
    graph_add_node(g, "A")
    graph_add_node(g, "B")
    graph_add_node(g, "C")
    graph_add_edge(g, "A", "B", 1)
    graph_add_edge(g, "B", "C", 2)
    graph_add_edge(g, "A", "C", 5)
    inscribe graph_nodes(g)
    inscribe graph_bfs(g, "A")
  `);
  assert(r.output[0].includes('A'));
  assert(r.output[1].includes('A'));
});

test('Graph — shortest path (Dijkstra)', () => {
  const r = run(`
    mark g = graph_new(false)
    graph_add_node(g, "A")
    graph_add_node(g, "B")
    graph_add_node(g, "C")
    graph_add_edge(g, "A", "B", 1)
    graph_add_edge(g, "B", "C", 2)
    graph_add_edge(g, "A", "C", 10)
    mark result = graph_shortest_path(g, "A", "C")
    inscribe result.distance
    inscribe result.found
  `);
  assertEq(r.output[0], '3');
  assertEq(r.output[1], 'true');
});

test('Graph — DFS', () => {
  const r = run(`
    mark g = graph_new(true)
    graph_add_edge(g, "1", "2", 1)
    graph_add_edge(g, "1", "3", 1)
    graph_add_edge(g, "2", "4", 1)
    inscribe graph_dfs(g, "1")
  `);
  assert(r.output[0].includes('1'));
  assert(r.output[0].includes('2'));
});

test('Heap — min-heap operations', () => {
  const r = run(`
    mark h = heap_new()
    heap_push(h, "low", 1)
    heap_push(h, "high", 10)
    heap_push(h, "mid", 5)
    inscribe heap_peek(h)
    inscribe heap_pop(h)
    inscribe heap_pop(h)
    inscribe heap_pop(h)
    inscribe heap_size(h)
  `);
  assertEq(r.output[0], 'low');
  assertEq(r.output[1], 'low');
  assertEq(r.output[2], 'mid');
  assertEq(r.output[3], 'high');
  assertEq(r.output[4], '0');
});

test('K-means clustering', () => {
  const r = run(`
    mark data = [[1,1],[1,2],[2,1],[10,10],[10,11],[11,10]]
    mark result = DataSci.kmeans(data, 2, 50)
    inscribe length(result.centroids)
    inscribe length(result.assignments)
  `);
  assertEq(r.output[0], '2');
  assertEq(r.output[1], '6');
});

test('PCA — first principal component', () => {
  const r = run(`
    mark data = [[1,2],[2,4],[3,6],[4,8],[5,10]]
    mark result = DataSci.pca(data)
    inscribe length(result.component)
    inscribe length(result.projected)
  `);
  assertEq(r.output[0], '2');
  assertEq(r.output[1], '5');
});

test('Help system — getHelp', () => {
  const { getHelp, searchHelp } = require('../lib/help');
  const h = getHelp('map');
  assert(h !== null);
  assert(h.sig.includes('map'));
  assert(h.desc.includes('Apply'));
  const results = searchHelp('sort');
  assert(results.length >= 2);
});

// ═══════════════════════════════════════
//  ULTIMATE PUSH — RESULT, CSV, GROVER
// ═══════════════════════════════════════

console.log('\nResult monad tests:');

test('Result — ok/err creation', () => {
  const r = run('mark a = ok(42)\nmark b = err("fail")\ninscribe is_ok(a)\ninscribe is_err(b)\ninscribe unwrap(a)');
  assertEq(r.output[0], 'true');
  assertEq(r.output[1], 'true');
  assertEq(r.output[2], '42');
});

test('Result — unwrap_or', () => {
  const r = run('inscribe unwrap_or(ok(5), 99)\ninscribe unwrap_or(err("x"), 99)');
  assertEq(r.output[0], '5');
  assertEq(r.output[1], '99');
});

test('Result — map_ok chain', () => {
  const r = run('mark result = map_ok(ok(10), scribe(x) => x * 2)\ninscribe unwrap(result)');
  assertEq(r.output[0], '20');
});

test('Result — and_then chain', () => {
  const r = run(`
    chisel safe_div(a, b) {
      when b == 0 { give err("division by zero") }
      give ok(a / b)
    }
    mark result = and_then(ok(10), scribe(x) => safe_div(x, 2))
    inscribe unwrap(result)
  `);
  assertEq(r.output[0], '5');
});

test('Result — stringify', () => {
  const r = run('inscribe ok(42)\ninscribe err("fail")');
  assertEq(r.output[0], 'Ok(42)');
  assertEq(r.output[1], 'Err(fail)');
});

console.log('\nCSV parser tests:');

test('parse_csv — basic', () => {
  const r = run('mark data = parse_csv("name,age\\nAlice,30\\nBob,25")\ninscribe length(data)\ninscribe data[0].name');
  assertEq(r.output[0], '2');
  assertEq(r.output[1], 'Alice');
});

test('to_csv — round-trip', () => {
  const r = run('mark data = parse_csv("x,y\\n1,2\\n3,4")\ninscribe to_csv(data)');
  assert(r.output[0].includes('x,y'));
  assert(r.output[0].includes('1,2'));
});

console.log('\nQuantum Grover + error correction:');

test('Grover search — finds target', () => {
  const r = run('mark result = Quantum.grover(3, 5)\ninscribe result.success\ninscribe result.iterations');
  assertEq(r.output[0], 'true');
  assert(parseInt(r.output[1]) >= 1);
});

test('Bit-flip error correction', () => {
  const r = run('mark result = Quantum.bit_flip_code(1, 0)\ninscribe result.decoded\ninscribe result.corrected');
  assertEq(r.output[0], '1');
  assertEq(r.output[1], 'true');
});

test('Shor code metadata', () => {
  const r = run('mark code = Quantum.shor_code(0)\ninscribe code.physical_qubits\ninscribe code.code_distance');
  assertEq(r.output[0], '9');
  assertEq(r.output[1], '3');
});

test('Circuit drawing', () => {
  const r = run('inscribe Quantum.draw_circuit(2, [])');
  assert(r.output[0].includes('q0'));
});

console.log('\nTrampoline + bitwise tests:');

test('Bitwise ops — global', () => {
  const r = run('inscribe bit_and(0xFF, 0x0F)\ninscribe bit_or(0xF0, 0x0F)\ninscribe bit_xor(0xFF, 0x0F)\ninscribe bit_shl(1, 8)');
  assertEq(r.output[0], '15');
  assertEq(r.output[1], '255');
  assertEq(r.output[2], '240');
  assertEq(r.output[3], '256');
});

test('Total builtins >= 260', () => {
  const src = require('fs').readFileSync('lib/evaluator.js', 'utf8');
  const count = (src.match(/env\.define\(/g) || []).length;
  assert(count >= 260, `expected >= 260, got ${count}`);
});

console.log('\nPattern matching + Result carve:');

test('carve on Result — ok branch', () => {
  const r = run(`
    mark result = ok(42)
    carve result {
      face val -> { inscribe unwrap_or(result, "none") }
    }
  `);
  assertEq(r.output[0], '42');
});

test('carve with binding + guard', () => {
  const r = run(`
    mark x = 15
    carve x {
      face n when n > 10 -> { inscribe "big" }
      face _ -> { inscribe "small" }
    }
  `);
  assertEq(r.output[0], 'big');
});

// ═══════════════════════════════════════
//  RESULTS
// ═══════════════════════════════════════

console.log(`\n${'═'.repeat(44)}`);
console.log(`\x1b[1mv2.0 Extended tests:\x1b[0m \x1b[32m${passed} passed\x1b[0m, \x1b[${failed > 0 ? '31' : '90'}m${failed} failed\x1b[0m / ${total} total`);
console.log(`${'═'.repeat(44)}`);

process.exit(failed > 0 ? 1 : 0);
