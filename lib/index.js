'use strict';

const { lex, T } = require('./lexer');
const { Parser } = require('./parser');
const { N } = require('./ast');
const { Evaluator, Env, GiveSignal, BreakSignal, SkipSignal, ShatterSignal, SACRED, DINGIR, SEPHIROTH, makeClay, getType } = require('./evaluator');
const { Rational } = require('./rational');
const { Channel, EventLoop } = require('./concurrency');

function run(source, opts = {}) {
  const start = Date.now();
  const tokens = lex(source);
  const parser = new Parser(tokens);
  const ast = parser.parse();
  const evaluator = new Evaluator(opts);
  const output = evaluator.run(ast);
  const result = {
    output,
    steps: evaluator.steps,
    time: Date.now() - start,
    trials: evaluator.trials
  };
  // v1.2: JIT compilation report
  if (opts.jitReport) {
    result.jitCompiled = evaluator._jitCompiled;
    result.jitBailed = evaluator._jitBailed;
  }
  return result;
}

module.exports = {
  run, lex, T, Parser, N,
  Evaluator, Env, GiveSignal, BreakSignal, SkipSignal, ShatterSignal,
  SACRED, DINGIR, SEPHIROTH, makeClay, getType, Rational,
  Channel, EventLoop
};
