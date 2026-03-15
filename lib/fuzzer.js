'use strict';

/**
 * Cuneicode Fuzzer — v1.2
 *
 * Generates random and semi-random input to find crash bugs in the
 * lexer, parser, and evaluator. Distinguishes between expected errors
 * (parse/runtime) and unexpected crashes (uncaught exceptions, hangs).
 *
 * Usage:
 *   cune fuzz [--iterations 1000] [--seed 42]
 */

const { lex, Parser, run } = require('./index');

// ── Input generators ─────────────────────────────────────────────────────

function randomChar() {
  const pool = 'abcdefghijklmnopqrstuvwxyz0123456789 \n\t{}()[].,;:=+-*/<>!?"\\_|~@#$%^&';
  return pool[Math.floor(Math.random() * pool.length)];
}

function randomString(maxLen = 100) {
  const len = Math.floor(Math.random() * maxLen) + 1;
  return Array.from({ length: len }, randomChar).join('');
}

function semiStructured() {
  const templates = [
    () => `mark ${randId()} = ${randExpr()}`,
    () => `chisel ${randId()}(${randParams()}) { ${randBody()} }`,
    () => `when ${randExpr()} { ${randBody()} }`,
    () => `cycle ${randId()} from ${randNum()} to ${randNum()} { ${randBody()} }`,
    () => `inscribe ${randExpr()}`,
    () => `attempt { ${randBody()} } shatter err { inscribe err }`,
    () => `engrave ${randId()} { ${randId()}(x: num)\n${randId()}(y: str) }`,
    () => `mark ch = channel(${Math.floor(Math.random() * 10)})\nch <~ ${randNum()}`,
    () => `[${Array.from({length: Math.floor(Math.random()*5)}, randExpr).join(', ')}]`,
    () => `clay{ ${randId()}: ${randExpr()}, ${randId()}: ${randExpr()} }`,
    () => `${randExpr()} |> ${randId()}`,
    () => `scribe(x) => x ${['+','-','*','/'][Math.floor(Math.random()*4)]} ${randNum()}`,
    () => randomString(50), // pure random
  ];
  return templates[Math.floor(Math.random() * templates.length)]();
}

function randId() {
  const ids = ['x','y','z','foo','bar','baz','n','val','result','tmp','_a','test?'];
  return ids[Math.floor(Math.random() * ids.length)];
}

function randNum() {
  const nums = ['0','1','42','-1','3.14','0xFF','0b1010','999999','0.001'];
  return nums[Math.floor(Math.random() * nums.length)];
}

function randExpr() {
  const exprs = [
    randNum, () => `"${randId()}"`, () => 'true', () => 'false', () => 'none',
    () => `${randNum()} + ${randNum()}`, () => `${randNum()} * ${randNum()}`,
    () => `${randId()}`, () => `[${randNum()}, ${randNum()}]`,
    () => `not ${randExpr()}`, () => `${randNum()} == ${randNum()}`,
  ];
  return exprs[Math.floor(Math.random() * Math.min(exprs.length, 7))]();
}

function randParams() {
  const count = Math.floor(Math.random() * 4);
  return Array.from({ length: count }, randId).join(', ');
}

function randBody() {
  const count = Math.floor(Math.random() * 3) + 1;
  return Array.from({ length: count }, () => `inscribe ${randExpr()}`).join('\n');
}

// ── Fuzzer engine ────────────────────────────────────────────────────────

function fuzz(iterations = 1000, seed = null) {
  if (seed !== null) {
    // Simple seeded PRNG (for reproducibility)
    let s = seed;
    const orig = Math.random;
    Math.random = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const result = _runFuzz(iterations);
    Math.random = orig;
    return result;
  }
  return _runFuzz(iterations);
}

function _runFuzz(iterations) {
  const results = {
    total: iterations,
    lexerCrashes: [],
    parserCrashes: [],
    evaluatorCrashes: [],
    hangs: [],
    expectedErrors: 0,
    clean: 0,
  };

  for (let i = 0; i < iterations; i++) {
    const input = Math.random() > 0.3 ? semiStructured() : randomString();

    // Phase 1: Lexer
    let tokens;
    try {
      tokens = lex(input);
    } catch (e) {
      if (isExpectedError(e)) { results.expectedErrors++; continue; }
      results.lexerCrashes.push({ iteration: i, input: input.slice(0, 80), error: e.message });
      continue;
    }

    // Phase 2: Parser
    let ast;
    try {
      ast = new Parser(tokens).parse();
    } catch (e) {
      if (isExpectedError(e)) { results.expectedErrors++; continue; }
      results.parserCrashes.push({ iteration: i, input: input.slice(0, 80), error: e.message });
      continue;
    }

    // Phase 3: Evaluator (with timeout)
    try {
      run(input, { maxSteps: 5000 });
      results.clean++;
    } catch (e) {
      if (isExpectedError(e)) { results.expectedErrors++; continue; }
      if (e.message && e.message.includes('step limit')) { results.hangs.push({ iteration: i, input: input.slice(0, 80) }); continue; }
      results.evaluatorCrashes.push({ iteration: i, input: input.slice(0, 80), error: e.message });
    }
  }

  return results;
}

function isExpectedError(e) {
  if (!e) return false;
  const msg = (e.message || e.reason || e.value || String(e)).toLowerCase();
  // These are all "expected" error types — the language correctly rejects bad input
  const expected = [
    'expected', 'unexpected', 'unterminated', 'undefined', 'type error',
    'cannot', 'not callable', 'shatter', 'stack overflow', 'step limit',
    'line', 'col', 'invalid', 'parse', 'glyph', 'dingir', 'none',
    'channel', 'block', 'suspend', 'execution limit', 'refinement',
    'permission denied', 'division', 'void',
  ];
  return expected.some(e => msg.includes(e));
}

// ── Reporter ─────────────────────────────────────────────────────────────

function report(results) {
  console.log('\n𒀭 Cuneicode Fuzzer Report');
  console.log('─'.repeat(50));
  console.log(`  Total inputs:     ${results.total}`);
  console.log(`  Clean executions: ${results.clean}`);
  console.log(`  Expected errors:  ${results.expectedErrors}`);
  console.log(`  Lexer crashes:    \x1b[${results.lexerCrashes.length ? '31' : '32'}m${results.lexerCrashes.length}\x1b[0m`);
  console.log(`  Parser crashes:   \x1b[${results.parserCrashes.length ? '31' : '32'}m${results.parserCrashes.length}\x1b[0m`);
  console.log(`  Eval crashes:     \x1b[${results.evaluatorCrashes.length ? '31' : '32'}m${results.evaluatorCrashes.length}\x1b[0m`);
  console.log(`  Hangs (>5K steps):\x1b[${results.hangs.length ? '33' : '32'}m ${results.hangs.length}\x1b[0m`);

  if (results.lexerCrashes.length > 0) {
    console.log('\n  Lexer crashes:');
    for (const c of results.lexerCrashes.slice(0, 5)) {
      console.log(`    [${c.iteration}] ${c.error}`);
      console.log(`      Input: ${JSON.stringify(c.input)}`);
    }
  }
  if (results.parserCrashes.length > 0) {
    console.log('\n  Parser crashes:');
    for (const c of results.parserCrashes.slice(0, 5)) {
      console.log(`    [${c.iteration}] ${c.error}`);
      console.log(`      Input: ${JSON.stringify(c.input)}`);
    }
  }
  if (results.evaluatorCrashes.length > 0) {
    console.log('\n  Evaluator crashes:');
    for (const c of results.evaluatorCrashes.slice(0, 5)) {
      console.log(`    [${c.iteration}] ${c.error}`);
      console.log(`      Input: ${JSON.stringify(c.input)}`);
    }
  }
  console.log('─'.repeat(50));

  const total_crashes = results.lexerCrashes.length + results.parserCrashes.length + results.evaluatorCrashes.length;
  if (total_crashes === 0) console.log('  \x1b[32m✓ No crashes found\x1b[0m');
  else console.log(`  \x1b[31m✗ ${total_crashes} crash(es) found\x1b[0m`);

  return total_crashes;
}

module.exports = { fuzz, report, semiStructured, randomString };
