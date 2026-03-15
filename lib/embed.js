'use strict';

/**
 * Cuneicode Embedding API — v1.2
 *
 * Provides a sandboxed evaluation environment for embedding Cuneicode
 * as a scripting engine inside other applications.
 *
 * Usage from Node.js host:
 *   const { Sandbox } = require('cuneicode/lib/embed');
 *   const sandbox = new Sandbox({ maxSteps: 10000, allowFs: false });
 *   const result = sandbox.eval('inscribe 1 + 2');
 *   // result.output === ['3']
 *
 * Registered as Embed namespace for introspection from Cuneicode code.
 */

const { run, Evaluator, Env, lex, Parser, SACRED, DINGIR } = require('./index');
const { Rational } = require('./rational');
const bi = (fn) => ({ __builtin: true, fn });
const makeClay = (obj) => { const m = new Map(); for (const [k,v] of Object.entries(obj)) m.set(k,v); return { __clay: true, __data: m }; };

// ── Sandbox ──────────────────────────────────────────────────────────────

class Sandbox {
  constructor(opts = {}) {
    this.__sandbox = true;
    this.maxSteps = opts.maxSteps || 100000;
    this.allowFs = opts.allowFs || false;
    this.allowNet = opts.allowNet || false;
    this.allowProcess = opts.allowProcess || false;
    this.allowFfi = opts.allowFfi || false;
    this.globals = {}; // user-injected globals
    this.output = [];
    this.errors = [];
  }

  // Inject a value into the sandbox's global scope
  inject(name, value) {
    this.globals[name] = value;
    return this;
  }

  // Inject a function from the host
  injectFn(name, fn) {
    this.globals[name] = { __builtin: true, fn: (args) => {
      const result = fn(...args.map(marshalOut));
      return marshalIn(result);
    }};
    return this;
  }

  // Evaluate Cuneicode source in the sandbox
  eval(source) {
    this.output = [];
    this.errors = [];

    try {
      const tokens = lex(source);
      const ast = new Parser(tokens).parse();
      const evaluator = new Evaluator({
        maxSteps: this.maxSteps,
        onInscribe: (line) => this.output.push(line),
      });

      const global = new Env();
      global.define('Sacred', SACRED, true);
      global.define('Dingir', DINGIR, true);
      evaluator.registerBuiltins(global);

      // Register allowed stdlib modules
      try {
        const { registerStdlib } = require('./stdlib');
        if (this.allowFs || this.allowNet) {
          // Selective registration
          const { FsModule, NetModule, JsonModule, ReModule, TimeModule, OsModule, PathModule, CryptoModule, MathExtModule } = require('./stdlib');
          if (this.allowFs) global.define('Fs', FsModule, true);
          if (this.allowNet) global.define('Net', NetModule, true);
          global.define('Json', JsonModule, true);
          global.define('Re', ReModule, true);
          global.define('Time', TimeModule, true);
          global.define('Os', OsModule, true);
          global.define('Path', PathModule, true);
          global.define('Crypto', CryptoModule, true);
          global.define('MathExt', MathExtModule, true);
        } else {
          // Minimal: only safe modules
          const { JsonModule, ReModule, TimeModule, CryptoModule, MathExtModule } = require('./stdlib');
          global.define('Json', JsonModule, true);
          global.define('Re', ReModule, true);
          global.define('Time', TimeModule, true);
          global.define('Crypto', CryptoModule, true);
          global.define('MathExt', MathExtModule, true);
        }
      } catch (_) {}

      // Inject user globals
      for (const [name, value] of Object.entries(this.globals)) {
        global.define(name, value);
      }

      evaluator.execBlock(ast.body, global);

      return {
        ok: true,
        output: this.output,
        steps: evaluator.steps,
      };
    } catch (e) {
      const msg = e.message || e.value || (typeof e === 'string' ? e : String(e));
      this.errors.push(msg);
      return {
        ok: false,
        output: this.output,
        error: msg,
      };
    }
  }

  // Evaluate and return the last expression's value
  evalExpr(source) {
    const result = this.eval(`mark __result__ = ${source}\ninscribe __result__`);
    if (result.ok && result.output.length > 0) {
      return { ok: true, value: result.output[result.output.length - 1] };
    }
    return { ok: false, error: result.error || 'No result' };
  }

  reset() {
    this.output = [];
    this.errors = [];
    this.globals = {};
    return this;
  }
}

// ── Type Marshalling (host ↔ Cuneicode) ──────────────────────────────────

function marshalIn(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return new Rational(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return new Rational(value, 1n);
  if (Array.isArray(value)) return value.map(marshalIn);
  if (typeof value === 'object') {
    const m = new Map();
    for (const [k, v] of Object.entries(value)) m.set(k, marshalIn(v));
    return { __clay: true, __data: m };
  }
  return String(value);
}

function marshalOut(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Rational) return value.toFloat();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(marshalOut);
  if (value && value.__clay) {
    const obj = {};
    for (const [k, v] of value.__data) obj[k] = marshalOut(v);
    return obj;
  }
  return value;
}

// ── Module ───────────────────────────────────────────────────────────────

const EmbedModule = {
  sandbox: bi(a => {
    const opts = a[0]?.__clay ? Object.fromEntries(a[0].__data) : {};
    return new Sandbox({
      maxSteps: opts.maxSteps ? Number(opts.maxSteps) : 100000,
      allowFs: !!opts.allowFs,
      allowNet: !!opts.allowNet,
    });
  }),
  eval: bi(a => {
    if (!a[0]?.__sandbox) return makeClay({ ok: false, error: 'not a sandbox' });
    const result = a[0].eval(String(a[1]));
    return makeClay({ ok: result.ok, output: result.output, error: result.error || '' });
  }),
  eval_expr: bi(a => {
    if (!a[0]?.__sandbox) return makeClay({ ok: false, error: 'not a sandbox' });
    const result = a[0].evalExpr(String(a[1]));
    return makeClay({ ok: result.ok, value: result.value || null, error: result.error || '' });
  }),
  inject: bi(a => { if (a[0]?.__sandbox) a[0].inject(String(a[1]), a[2]); return a[0]; }),
};

module.exports = { Sandbox, EmbedModule, marshalIn, marshalOut };
