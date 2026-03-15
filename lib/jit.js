'use strict';

/**
 * Cuneicode JIT Compiler — v1.1
 *
 * Compiles Cuneicode chisel declarations to native JavaScript functions
 * using new Function(). V8 will JIT-compile these to native machine code.
 *
 * SmallInt fast path: when all operands are JS Numbers within safe integer
 * range, arithmetic bypasses BigInt entirely. This gives ~50x speedup on
 * integer-heavy code (loops, fibonacci, etc.).
 *
 * Architecture:
 *   1. JITCompiler.tryCompile(chisels, evalFallback) — compile a batch of
 *      mutually-recursive chisel declarations to JS functions.
 *   2. Each compiled function receives a $rt (runtime) object with helpers
 *      (_add, _sub, _mul, _div, _cmp, _call, _inscribe, ...).
 *   3. Any unsupported AST node causes the compiler to bail out for that
 *      function; those chisels fall back to the tree-walker transparently.
 *   4. JIT-compiled functions call each other directly (by name) and can
 *      also call tree-walker functions through $rt._call.
 */

const { N }        = require('./ast');
const { Rational } = require('./rational');
const { Algebraic } = require('./algebraic');

// ─────────────────────────────────────────────────────────────────────────────
// § 1. RUNTIME HELPERS  (passed to every JIT function as $rt)
// ─────────────────────────────────────────────────────────────────────────────

// SmallInt threshold
const MAX_SI = Number.MAX_SAFE_INTEGER;   // 2^53 - 1
const MIN_SI = Number.MIN_SAFE_INTEGER;

// v1.2: Overflow warning callback — set by runtime when --warn-overflow is active
let _overflowWarn = null;
function setOverflowWarning(fn) { _overflowWarn = fn; }

// v1.2: Hot-loop profiling — tracks call counts for adaptive optimization
let _hotCounters = new Map(); // fnName → call count
const HOT_THRESHOLD = 50;     // calls before a function is "hot"
let _jitStats = { compiled: 0, bailed: 0, hotDetected: 0, inlineCacheHits: 0 };

function getJITStats() { return { ..._jitStats }; }
function resetJITStats() { _jitStats = { compiled: 0, bailed: 0, hotDetected: 0, inlineCacheHits: 0 }; _hotCounters.clear(); }

// v1.2: Inline cache — memoizes property lookups for hot paths
class InlineCache {
  constructor(maxSize = 256) {
    this._cache = new Map();
    this._maxSize = maxSize;
  }
  get(obj, prop) {
    const key = (obj?.__formName || obj?.__clay ? 'c' : 'o') + ':' + prop;
    if (this._cache.has(key)) {
      _jitStats.inlineCacheHits++;
      return this._cache.get(key);
    }
    return undefined;
  }
  set(obj, prop, value) {
    const key = (obj?.__formName || obj?.__clay ? 'c' : 'o') + ':' + prop;
    if (this._cache.size >= this._maxSize) {
      // Evict oldest (FIFO)
      const first = this._cache.keys().next().value;
      this._cache.delete(first);
    }
    this._cache.set(key, value);
  }
}

function _isN(v)  { return typeof v === 'number'; }
function _isSI(v) { return typeof v === 'number' && v === (v|0) || (typeof v === 'number' && v >= MIN_SI && v <= MAX_SI && Number.isInteger(v)); }

function _toN(v) {
  if (typeof v === 'number') return v;
  if (v instanceof Rational) return v.toFloat();
  if (v instanceof Algebraic) return v.toFloat();
  return Number(v) || 0;
}

function _toR(v) {
  if (v instanceof Rational) return v;
  if (typeof v === 'number') return new Rational(v);
  if (v instanceof Algebraic) return v.isRational() ? v.a : new Rational(v.toFloat());
  return new Rational(0);
}

// Integer safe-add fast path
function _add(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    const r = a + b;
    if (r >= MIN_SI && r <= MAX_SI) return r;
    // v1.2: SmallInt overflow — promote to Rational
    if (_overflowWarn) _overflowWarn('add', a, b, r);
  }
  if (a instanceof Algebraic || b instanceof Algebraic) {
    const al = a instanceof Algebraic ? a : Algebraic.fromRational(_toR(a));
    const ar = b instanceof Algebraic ? b : Algebraic.fromRational(_toR(b));
    const res = al.add(ar);
    return res.isRational() ? res.a : res;
  }
  if (typeof a === 'string' || typeof b === 'string') {
    return String(typeof a === 'object' ? _toR(a).toString() : a) +
           String(typeof b === 'object' ? _toR(b).toString() : b);
  }
  return _toR(a).add(_toR(b));
}

function _sub(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    const r = a - b;
    if (r >= MIN_SI && r <= MAX_SI) return r;
    if (_overflowWarn) _overflowWarn('sub', a, b, r);
  }
  if (a instanceof Algebraic || b instanceof Algebraic) {
    const al = a instanceof Algebraic ? a : Algebraic.fromRational(_toR(a));
    const ar = b instanceof Algebraic ? b : Algebraic.fromRational(_toR(b));
    const res = al.sub(ar);
    return res.isRational() ? res.a : res;
  }
  return _toR(a).sub(_toR(b));
}

function _mul(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    const r = a * b;
    if (Number.isInteger(r) && r >= MIN_SI && r <= MAX_SI) return r;
    if (_overflowWarn) _overflowWarn('mul', a, b, r);
  }
  if (a instanceof Algebraic || b instanceof Algebraic) {
    const al = a instanceof Algebraic ? a : Algebraic.fromRational(_toR(a));
    const ar = b instanceof Algebraic ? b : Algebraic.fromRational(_toR(b));
    const res = al.mul(ar);
    return res.isRational() ? res.a : res;
  }
  return _toR(a).mul(_toR(b));
}

function _div(a, b) {
  // Check for integer division: a/b where both are ints and result is exact
  if (typeof a === 'number' && typeof b === 'number' && b !== 0 && a % b === 0) {
    const r = a / b;
    if (r >= MIN_SI && r <= MAX_SI) return r;
  }
  if (a instanceof Algebraic || b instanceof Algebraic) {
    const al = a instanceof Algebraic ? a : Algebraic.fromRational(_toR(a));
    const ar = b instanceof Algebraic ? b : Algebraic.fromRational(_toR(b));
    if (ar.isZero()) throw new Error('Division by void');
    const res = al.div(ar);
    return res.isRational() ? res.a : res;
  }
  const br = _toR(b);
  if (br.isZero()) throw new Error('Division by void');
  return _toR(a).div(br);
}

function _mod(a, b) {
  if (typeof a === 'number' && typeof b === 'number' && b !== 0) {
    return ((a % b) + b) % b;  // proper modulo (always non-negative)
  }
  const br = _toR(b);
  if (br.isZero()) throw new Error('Division by void');
  return _toR(a).mod(br);
}

function _pow(a, b) {
  if (typeof a === 'number' && typeof b === 'number' && Number.isInteger(b) && b >= 0) {
    const r = Math.pow(a, b);
    if (Number.isInteger(r) && r <= MAX_SI) return r;
    if (_overflowWarn) _overflowWarn('pow', a, b, r);
  }
  return _toR(a).pow(_toR(b));
}

function _neg(a) {
  if (typeof a === 'number') return -a;
  return _toR(a).neg();
}

// Comparison — works on SmallInt, Rational, and strings
function _lt(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  if (typeof a === 'string' && typeof b === 'string') return a < b;
  return _toR(a).lt(_toR(b));
}
function _gt(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a > b;
  if (typeof a === 'string' && typeof b === 'string') return a > b;
  return _toR(a).gt(_toR(b));
}
function _lte(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a <= b;
  if (typeof a === 'string' && typeof b === 'string') return a <= b;
  return _toR(a).lte(_toR(b));
}
function _gte(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a >= b;
  if (typeof a === 'string' && typeof b === 'string') return a >= b;
  return _toR(a).gte(_toR(b));
}
function _eq(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b;
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (a === null || b === null) return a === b;
  if (a instanceof Algebraic || b instanceof Algebraic) {
    const al = a instanceof Algebraic ? a : Algebraic.fromRational(_toR(a));
    const ar = b instanceof Algebraic ? b : Algebraic.fromRational(_toR(b));
    return al.eq(ar);
  }
  return _toR(a).eq(_toR(b));
}
function _neq(a, b) { return !_eq(a, b); }

// Stringify for inscribe
function _str(v) {
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    return String(v);
  }
  if (v instanceof Rational) return v.toString();
  if (v instanceof Algebraic) return v.toString();
  if (Array.isArray(v)) return '[' + v.map(_str).join(', ') + ']';
  if (v && v.__clay) {
    const entries = [];
    for (const [k, val] of v.__data) entries.push(`${k}: ${_str(val)}`);
    return 'clay{' + entries.join(', ') + '}';
  }
  if (v === null || v === undefined) return 'none';
  if (typeof v === 'boolean') return String(v);
  return String(v);
}

// Convert back to Rational for builtins that expect it
function _asNum(v) {
  if (typeof v === 'number') return new Rational(v);
  return v;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 2. JIT COMPILER
// ─────────────────────────────────────────────────────────────────────────────

class JITCompiler {
  constructor() {
    this.failed  = false;
    this.reason  = null;
    this.tmpCounter = 0;
    this.knownFuncs = new Set(); // names of functions we're compiling together
  }

  bail(reason) {
    this.failed = true;
    this.reason = reason;
    return '/* bail */';
  }

  tmp() { return `_t${this.tmpCounter++}`; }

  // ── Expressions ──────────────────────────────────────────────────────────

  compileExpr(node) {
    if (this.failed) return '0';
    if (!node) return 'null';

    switch (node.type) {
      case N.NUM_LIT: {
        const raw = node.value || '';
        if (raw.startsWith('0s')) return `_rt._toR(${JSON.stringify(raw)})`;
        // Safe integer → plain number literal (key SmallInt optimization)
        const f = parseFloat(raw);
        if (Number.isInteger(f) && f >= MIN_SI && f <= MAX_SI && !raw.includes('.') && !raw.includes('e') && !raw.includes('E'))
          return String(f);
        // Decimal literal that needs exact Rational
        return `_rt._rat(${JSON.stringify(raw)})`;
      }

      case N.STR_LIT:   return JSON.stringify(node.value);
      case N.BOOL_LIT:  return node.value ? 'true' : 'false';
      case N.NONE_LIT:  return 'null';

      case N.IDENT: {
        const name = node.name;
        if (name === '__self__') return '_self';
        // Don't try to JIT builtins/namespaces — let them fall to $rt._get
        return `_env_${this._sanitize(name)}`;
      }

      case N.BINARY: {
        const l = this.compileExpr(node.left);
        const r = this.compileExpr(node.right);
        const op = node.op;
        if (op === '+')  return `_rt._add(${l},${r})`;
        if (op === '-')  return `_rt._sub(${l},${r})`;
        if (op === '*')  return `_rt._mul(${l},${r})`;
        if (op === '/')  return `_rt._div(${l},${r})`;
        if (op === '%')  return `_rt._mod(${l},${r})`;
        if (op === '**') return `_rt._pow(${l},${r})`;
        if (op === '==') return `_rt._eq(${l},${r})`;
        if (op === '!=') return `_rt._neq(${l},${r})`;
        if (op === '<')  return `_rt._lt(${l},${r})`;
        if (op === '>')  return `_rt._gt(${l},${r})`;
        if (op === '<=') return `_rt._lte(${l},${r})`;
        if (op === '>=') return `_rt._gte(${l},${r})`;
        if (op === 'and') return `(${l} && ${r})`;
        if (op === 'or')  return `(${l} || ${r})`;
        return this.bail(`binary op ${op}`);
      }

      case N.UNARY: {
        const o = this.compileExpr(node.operand);
        if (node.op === '-')   return `_rt._neg(${o})`;
        if (node.op === 'not') return `(!${o})`;
        return this.bail(`unary ${node.op}`);
      }

      case N.CALL: {
        const callee = node.callee;
        // Direct recursion — fastest path
        if (callee.type === N.IDENT && this.knownFuncs.has(callee.name)) {
          const args = node.args.map(a => this.compileExpr(a)).join(',');
          return `${this._sanitize(callee.name)}(${args})`;
        }
        // Fall through to runtime dispatch
        const fn = this.compileExpr(callee);
        const args = node.args.map(a => this.compileExpr(a)).join(',');
        return `_rt._call(${fn},[${args}])`;
      }

      case N.PIPE: {
        const val = this.compileExpr(node.left);
        const fn  = this.compileExpr(node.right);
        return `_rt._call(${fn},[${val}])`;
      }

      case N.MEMBER: {
        const obj = this.compileExpr(node.object);
        return `_rt._member(${obj},${JSON.stringify(node.property)})`;
      }

      case N.INDEX: {
        const obj = this.compileExpr(node.object);
        const idx = this.compileExpr(node.index);
        return `_rt._index(${obj},${idx})`;
      }

      case N.REED_LIT: {
        const elems = node.elements.map(e => {
          if (e && e.type === N.SPREAD) return `..._rt._spread(${this.compileExpr(e.expr)})`;
          return this.compileExpr(e);
        });
        return `[${elems.join(',')}]`;
      }

      case N.CLAY_LIT: {
        const entries = node.entries.map(e => {
          if (e.spread) return `...${this.compileExpr(e.value)}`;
          return `${JSON.stringify(e.key)}:${this.compileExpr(e.value)}`;
        });
        return `_rt._clay({${entries.join(',')}})`;
      }

      case N.INTERPOLATED: {
        if (!node.parts) return '""';
        const parts = node.parts.map(p =>
          typeof p === 'string' ? JSON.stringify(p) : `_rt._str(${this.compileExpr(p)})`
        );
        return parts.join('+');
      }

      case N.LAMBDA: {
        const params = node.params.map(p => p.startsWith('...') ? p : `_env_${this._sanitize(p)}`).join(',');
        const inner = new JITCompiler();
        inner.knownFuncs = this.knownFuncs;
        const body = inner.compileBlock(node.body, node.params.map(p => p.startsWith('...') ? p.slice(3) : p));
        if (inner.failed) return this.bail(`lambda: ${inner.reason}`);
        return `((${params}) => { ${body} })`;
      }

      case N.GLYPH_DEFAULT: {
        const o = this.compileExpr(node.operand);
        const d = this.compileExpr(node.defaultVal);
        return `((${o}) ?? (${d}))`;
      }

      case N.GLYPH_UNWRAP:
        return this.compileExpr(node.operand);

      default:
        return this.bail(`expr:${node.type}`);
    }
  }

  // ── Statements ────────────────────────────────────────────────────────────

  compileStmt(node, localNames) {
    if (this.failed) return '';
    if (!node) return '';

    switch (node.type) {
      case N.GIVE:
        return `return ${this.compileExpr(node.value)};`;

      case N.INSCRIBE:
        return `_rt._inscribe(${this.compileExpr(node.value)});`;

      case N.MARK:
      case N.SEAL:
      case N.FROZEN: {
        const vname = `_env_${this._sanitize(node.name)}`;
        const val   = this.compileExpr(node.value);
        if (localNames && !localNames.includes(node.name)) {
          localNames.push(node.name);
          return `let ${vname} = ${val};`;
        }
        return `let ${vname} = ${val};`;
      }

      case N.ASSIGN: {
        const vname = `_env_${this._sanitize(node.name)}`;
        return `${vname} = ${this.compileExpr(node.value)};`;
      }

      case N.WHEN: {
        const cond = this.compileExpr(node.cond);
        const body = this.compileBlock(node.body);
        let out = `if (${cond}) { ${body} }`;
        if (node.elseBody) out += ` else { ${this.compileBlock(node.elseBody)} }`;
        return out;
      }

      case N.CYCLE_RANGE: {
        const vname = `_env_${this._sanitize(node.varName)}`;
        const from  = this.compileExpr(node.start);
        const to    = this.compileExpr(node.end);
        const body  = this.compileBlock(node.body, [node.varName]);
        return [
          `{ const _from = ${from}, _to = ${to};`,
          `  if (typeof _from === 'number' && typeof _to === 'number') {`,
          `    for (let ${vname} = _from; ${vname} <= _to; ${vname}++) { ${body} }`,
          `  } else {`,
          `    let ${vname} = _rt._toR(_from);`,
          `    const _toR_ = _rt._toR(_to);`,
          `    while (_rt._lte(${vname}, _toR_)) { ${body} ${vname} = _rt._add(${vname}, 1); }`,
          `  }`,
          `}`
        ].join('\n');
      }

      case N.CYCLE_IN: {
        const vname  = `_env_${this._sanitize(node.varName)}`;
        const source = this.compileExpr(node.iter);
        const body   = this.compileBlock(node.body, [node.varName]);
        return `for (const ${vname} of _rt._iter(${source})) { ${body} }`;
      }

      case N.WHILST: {
        const cond = this.compileExpr(node.condition);
        const body = this.compileBlock(node.body);
        return `while (${cond}) { ${body} }`;
      }

      case N.ATTEMPT: {
        const tryBody   = this.compileBlock(node.tryBody);
        if (node.catchBody) {
          const errName = node.catchVar ? `_env_${this._sanitize(node.catchVar)}` : '_err';
          const catchBody = this.compileBlock(node.catchBody, node.catchVar ? [node.catchVar] : []);
          return `try { ${tryBody} } catch(_raw_err) { let ${errName} = _rt._catchErr(_raw_err); ${catchBody} }`;
        }
        return `try { ${tryBody} } catch(_) {}`;
      }

      case N.SHATTER_THROW: {
        return `throw _rt._shatter(${this.compileExpr(node.value)});`;
      }

      case N.BREAK:  return 'break;';
      case N.SKIP:   return 'continue;';

      case N.CARVE: {
        const subj = this.compileExpr(node.subject);
        const tmp  = this.tmp();
        const ifParts = [];

        for (const face of node.faces) {
          const fBody = face.body
            ? this.compileStmt(face.body)
            : (face.value ? `return ${this.compileExpr(face.value)};` : '');
          const p = face.pattern;
          const gExpr = face.guard ? this.compileExpr(face.guard) : null;

          if (!p || p.kind === 'wildcard') {
            // _ wildcard — final arm
            if (gExpr) ifParts.push(`if (${gExpr}) { ${fBody} }`);
            else       ifParts.push(`{ ${fBody} }`);
            break;
          } else if (p.kind === 'binding') {
            const bn = `_env_${this._sanitize(p.name)}`;
            if (gExpr) {
              // Guarded binding: bind only when guard passes
              ifParts.push(`if ((()=>{ const ${bn} = ${tmp}; return (${gExpr}); })()) { const ${bn} = ${tmp}; ${fBody} }`);
            } else {
              // Unguarded binding: always matches, terminal arm
              ifParts.push(`{ const ${bn} = ${tmp}; ${fBody} }`);
              break;
            }
          } else if (p.kind === 'value') {
            const pv = p.val !== null
              ? (typeof p.val === 'string' ? `_rt._rat(${JSON.stringify(p.val)})` : JSON.stringify(p.val))
              : 'null';
            const cond = gExpr ? `_rt._eq(${tmp},${pv}) && (${gExpr})` : `_rt._eq(${tmp},${pv})`;
            ifParts.push(`if (${cond}) { ${fBody} }`);
          } else if (p.kind === 'range') {
            const lo = `_rt._rat(${JSON.stringify(p.lo)})`;
            const hi = `_rt._rat(${JSON.stringify(p.hi)})`;
            const cond = gExpr
              ? `_rt._gte(${tmp},${lo}) && _rt._lte(${tmp},${hi}) && (${gExpr})`
              : `_rt._gte(${tmp},${lo}) && _rt._lte(${tmp},${hi})`;
            ifParts.push(`if (${cond}) { ${fBody} }`);
          } else {
            return this.bail(`carve pattern ${p.kind}`);
          }
        }
        // Build if-else chain
        let chain = '';
        for (let i = 0; i < ifParts.length; i++) {
          const arm = ifParts[i];
          if (i === 0) chain += arm;
          else if (arm.startsWith('if ')) chain += ` else ${arm}`;
          else chain += ` else ${arm}`;
        }
        return `{ const ${tmp} = ${subj}; ${chain} }`;
      }

      case N.BLOCK:
        return this.compileBlock(node);

      default:
        // Try as expression statement
        try { return `${this.compileExpr(node)};`; } catch(_) {}
        return this.bail(`stmt:${node.type}`);
    }
  }

  compileBlock(block, extraLocals = []) {
    const stmts = block.body || (Array.isArray(block) ? block : [block]);
    return stmts.map(s => this.compileStmt(s, extraLocals)).join('\n');
  }

  _sanitize(name) {
    // Turn cuneicode identifier into valid JS identifier
    return name.replace(/\?/g, '_q').replace(/!/g, '_b').replace(/\./g, '_dot');
  }

  // ── Top-level chisel compilation ──────────────────────────────────────────

  /**
   * Compile a set of mutually-recursive chisel declarations.
   * Returns a Map<name, compiledFn> or null if compilation fails.
   *
   * @param {Array} chisels   - Array of N.CHISEL AST nodes
   * @param {object} rt       - Runtime object with helpers
   * @param {Function} evalFn - Tree-walker fallback for runtime dispatch
   * @returns {Map|null}
   */
  static tryCompile(chisels, rt, evalFn) {
    const compiler = new JITCompiler();
    const names = chisels.map(c => c.name).filter(Boolean);
    compiler.knownFuncs = new Set(names);

    const fnBodies = [];

    for (const chisel of chisels) {
      if (!chisel.name) continue;
      compiler.failed = false;
      compiler.reason = null;

      const safeName = compiler._sanitize(chisel.name);
      const params   = chisel.params.map(p => {
        const clean = p.startsWith('...') ? p.slice(3) : p;
        return `_env_${compiler._sanitize(clean)}`;
      });
      const restParam = chisel.params.find(p => p.startsWith('...'));

      // Build typeCheck preamble for annotated params
      const typeCheckLines = (chisel.paramTypes || []).map((pt, i) => {
        if (!pt) return '';
        const pname = params[i];
        return `_rt._typeCheck(${pname}, ${JSON.stringify(pt)}, ${JSON.stringify(chisel.params[i])});`;
      }).filter(Boolean).join('\n');

      const rawBody = compiler.compileBlock(chisel.body, chisel.params.map(p => p.startsWith('...') ? p.slice(3) : p));
      const body = typeCheckLines ? typeCheckLines + '\n' + rawBody : rawBody;

      if (compiler.failed) {
        // This chisel can't be JIT compiled; skip it
        continue;
      }

      fnBodies.push({ name: chisel.name, safeName, params, body, restParam, defaults: chisel.defaults || [] });
    }

    if (fnBodies.length === 0) return null;

    // Build the full JS source with all functions declared together
    // so they can call each other directly.
    const fnDecls = fnBodies.map(({ safeName, params, body, defaults }) => {
      // Emit default param preamble: if (_env_port === undefined) _env_port = 8080;
      const defaultPreamble = (defaults || []).map((def, i) => {
        if (!def) return '';
        const pname = params[i];
        if (!pname) return '';
        const defExpr = compiler.compileExpr(def);
        return `if (${pname} === undefined || ${pname} === null) { ${pname} = ${defExpr}; }`;
      }).filter(Boolean).join('\n');
      return `function ${safeName}(${params.join(',')}) {\n${defaultPreamble}\n${body}\n}`;
    }).join('\n\n');

    // Export map
    const exports = fnBodies.map(({ name, safeName }) =>
      `${JSON.stringify(name)}: ${safeName}`
    ).join(',\n');

    const fullSrc = `
${fnDecls}

return { ${exports} };
    `;

    try {
      const factory = new Function('_rt', fullSrc);
      const compiled = factory(rt);

      const result = new Map();
      for (const { name } of fnBodies) {
        if (compiled[name]) {
          result.set(name, compiled[name]);
          _jitStats.compiled++;
        }
      }
      return result.size > 0 ? result : null;
    } catch (e) {
      _jitStats.bailed += fnBodies.length;
      return null;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 3. RUNTIME OBJECT FACTORY
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the $rt runtime object for JIT functions.
 * The evaluator passes itself so JIT functions can call back into
 * the tree-walker for unsupported features.
 */
function makeRuntime(evaluator, onInscribe) {
  const _ic = new InlineCache();
  return {
    // Arithmetic
    _add, _sub, _mul, _div, _mod, _pow, _neg,
    // Comparison
    _lt, _gt, _lte, _gte, _eq, _neq,
    // Conversion
    _toR, _toN, _str,
    _rat: (s) => Rational.fromDecimalString(s),
    _asNum,
    // String
    _stringify: _str,
    _inscribe: (v) => {
      const s = _str(v);
      if (onInscribe) onInscribe(s);
      else process.stdout.write(s + '\n');
    },
    // Collections
    _clay: (obj) => {
      const m = new Map();
      for (const [k, v] of Object.entries(obj)) m.set(k, v);
      return { __clay: true, __data: m };
    },
    _spread: (v) => Array.isArray(v) ? v : (v && v.__clay ? [...v.__data.entries()] : [v]),
    _iter: (v) => Array.isArray(v) ? v : (v && v.__data ? v.__data.values() : [v]),
    // v1.2: Member access with inline cache
    _member: (obj, prop) => {
      if (obj === null || obj === undefined) return null;
      // Check inline cache first
      const cached = _ic.get(obj, prop);
      if (cached !== undefined) return typeof cached === 'function' ? cached.call(obj) : cached;
      let result;
      if (obj.__clay) result = obj.__data.get(prop) ?? null;
      else if (typeof obj[prop] !== 'undefined') result = obj[prop];
      else result = null;
      _ic.set(obj, prop, result);
      return result;
    },
    _index: (obj, idx) => {
      if (Array.isArray(obj)) {
        const i = typeof idx === 'number' ? idx : Number(_toR(idx));
        return obj[i] ?? null;
      }
      if (obj && obj.__clay) return obj.__data.get(_str(idx)) ?? null;
      if (typeof obj === 'string') return obj[typeof idx === 'number' ? idx : Number(idx)] ?? null;
      return null;
    },
    // Type checking (mirrors evaluator typeCheck)
    _typeCheck: (val, expectedType, paramName) => {
      if (!expectedType || expectedType === 'any') return;
      const actual = (() => {
        if (val === null || val === undefined) return 'none';
        if (val instanceof Rational) return 'num';
        if (typeof val === 'number') return 'num';
        if (typeof val === 'string') return 'str';
        if (typeof val === 'boolean') return 'bool';
        if (Array.isArray(val)) return 'reed';
        if (val && val.__clay) return 'clay';
        if (val instanceof Algebraic) return 'num';
        return typeof val;
      })();
      if (expectedType === actual) return;
      if (expectedType === 'num' && (val instanceof Rational || typeof val === 'number' || val instanceof Algebraic)) return;
      if (expectedType === 'str' && typeof val === 'string') return;
      if (expectedType === 'bool' && typeof val === 'boolean') return;
      if (expectedType === 'reed' && Array.isArray(val)) return;
      if (expectedType === 'clay' && val && val.__clay) return;
      const err = new Error(`Type error: '${paramName}' expected ${expectedType}, got ${actual}`);
      err.__shatterValue = true;
      err.tier = 3;
      err.dingir = 'Enki';
      throw err;
    },
    _call: (fn, args) => {
      if (!fn) throw new Error('Cannot call null');
      // v1.2: Hot-loop profiling — track call counts
      const fnName = fn.name || fn.__name || (typeof fn === 'function' ? fn.name : null);
      if (fnName) {
        const count = (_hotCounters.get(fnName) || 0) + 1;
        _hotCounters.set(fnName, count);
        if (count === HOT_THRESHOLD) _jitStats.hotDetected++;
      }
      try {
        if (typeof fn === 'function') return fn(...args);  // JIT-compiled or plain JS lambda
        if (fn.__builtin) return fn.fn(args);              // tree-walker builtin
        if (fn.__chisel) return evaluator.callFn(fn, args); // tree-walker chisel
      } catch (e) {
        // v1.2 FIX: Convert JS stack overflow into proper Dingir error
        if (e instanceof RangeError && /stack|recursion/i.test(e.message)) {
          const err = new Error('Stack overflow — recursion depth exceeded JS engine limit');
          err.__shatterValue = true;
          err.tier = 1;
          err.dingir = 'Anu';
          throw err;
        }
        throw e;
      }
      throw new Error(`Not callable: ${_str(fn)}`);
    },
    // Error handling
    _shatter: (v) => {
      const err = new Error(typeof v === 'string' ? v : _str(v));
      err.__shatterValue = true;
      err.message = typeof v === 'string' ? v : (v && v.message) || _str(v);
      err.tier = v && v.tier;
      err.dingir = v && v.dingir;
      return err;
    },
    _catchErr: (e) => {
      // Normalize caught value to a clay-like error record
      if (e && e.__shatterValue) return e;
      const m = new Map([
        ['message', e.message || String(e)],
        ['tier', e.tier || 3],
        ['dingir', e.dingir || 'Enki'],
      ]);
      return { __clay: true, __data: m, message: e.message, tier: e.tier || 3, dingir: e.dingir || 'Enki' };
    },
  };
}

// ── v2.0: Loop Invariant Hoisting ────────────────────────────────────────────
// Identifies expressions inside loops that don't depend on loop variables
// and hoists them before the loop.

function hoistInvariants(bodyStr, loopVar) {
  // Simple heuristic: lines that don't reference the loop variable
  // and don't have side effects can be hoisted
  const lines = bodyStr.split('\n');
  const hoisted = [];
  const remaining = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) { remaining.push(line); continue; }
    // Check if line references loop var or has side effects
    const hasLoopVar = new RegExp(`\\b${loopVar}\\b`).test(trimmed);
    const hasSideEffects = /\b(push|pop|shift|inscribe|console)\b/.test(trimmed);
    const isAssignment = /^(let|const|var)\s/.test(trimmed) && !hasLoopVar;
    if (!hasLoopVar && !hasSideEffects && isAssignment) {
      hoisted.push(line);
    } else {
      remaining.push(line);
    }
  }
  return { hoisted, remaining, count: hoisted.length };
}

// ── v2.0: Escape Analysis ────────────────────────────────────────────────────
// Determines if a closure escapes its defining scope.
// If not, it can be stack-allocated instead of heap-allocated.

function escapeAnalysis(ast) {
  const results = new Map(); // funcName → { escapes: bool, reason: string }
  
  function analyze(node, scope = new Set()) {
    if (!node) return;
    if (node.type === 'Chisel' && node.name) {
      scope.add(node.name);
      results.set(node.name, { escapes: false, reason: 'local' });
    }
    if (node.type === 'Give' && node.value) {
      // If giving a function reference, it escapes
      if (node.value.type === 'Ident' && results.has(node.value.name)) {
        results.get(node.value.name).escapes = true;
        results.get(node.value.name).reason = 'returned from function';
      }
    }
    // Recurse
    if (node.body) {
      const arr = Array.isArray(node.body) ? node.body : (node.body.body || [node.body]);
      for (const child of arr) analyze(child, new Set(scope));
    }
    if (node.value) analyze(node.value, scope);
    if (node.left) analyze(node.left, scope);
    if (node.right) analyze(node.right, scope);
  }
  
  if (ast && ast.body) {
    for (const node of ast.body) analyze(node);
  }
  return results;
}

// ── v2.0: Constant Folding ───────────────────────────────────────────────────
// Evaluates constant expressions at compile time.

function constFold(node) {
  if (!node) return node;
  if (node.type === 'Binary' && node.left && node.right) {
    const left = constFold(node.left);
    const right = constFold(node.right);
    // Both sides are numeric literals — fold
    if (left.type === 'NumLit' && right.type === 'NumLit') {
      const l = Number(left.value), r = Number(right.value);
      let result;
      switch (node.op) {
        case '+': result = l + r; break;
        case '-': result = l - r; break;
        case '*': result = l * r; break;
        case '/': if (r !== 0) result = l / r; break;
        case '%': if (r !== 0) result = l % r; break;
        case '**': result = l ** r; break;
        case '==': return { type: 'BoolLit', value: l === r };
        case '!=': return { type: 'BoolLit', value: l !== r };
        case '<': return { type: 'BoolLit', value: l < r };
        case '>': return { type: 'BoolLit', value: l > r };
        case '<=': return { type: 'BoolLit', value: l <= r };
        case '>=': return { type: 'BoolLit', value: l >= r };
      }
      if (result !== undefined) return { type: 'NumLit', value: result };
    }
    // Identity folding: x + 0 → x, x * 1 → x, x * 0 → 0
    if (right.type === 'NumLit') {
      if (node.op === '+' && Number(right.value) === 0) return left;
      if (node.op === '-' && Number(right.value) === 0) return left;
      if (node.op === '*' && Number(right.value) === 1) return left;
      if (node.op === '*' && Number(right.value) === 0) return { type: 'NumLit', value: 0 };
      if (node.op === '/' && Number(right.value) === 1) return left;
      if (node.op === '**' && Number(right.value) === 0) return { type: 'NumLit', value: 1 };
      if (node.op === '**' && Number(right.value) === 1) return left;
    }
    if (left.type === 'NumLit') {
      if (node.op === '+' && Number(left.value) === 0) return right;
      if (node.op === '*' && Number(left.value) === 1) return right;
      if (node.op === '*' && Number(left.value) === 0) return { type: 'NumLit', value: 0 };
    }
    return { ...node, left, right };
  }
  // Unary not folding
  if (node.type === 'Unary' && node.op === 'not' && node.operand && node.operand.type === 'BoolLit') {
    return { type: 'BoolLit', value: !node.operand.value };
  }
  // String concatenation folding
  if (node.type === 'Binary' && node.op === '+' && node.left?.type === 'StrLit' && node.right?.type === 'StrLit') {
    return { type: 'StrLit', value: node.left.value + node.right.value };
  }
  return node;
}

// Apply constant folding to an entire AST
function foldAST(ast) {
  if (!ast || !ast.body) return ast;
  return { ...ast, body: ast.body.map(stmt => foldStmt(stmt)) };
}

function foldStmt(stmt) {
  if (!stmt) return stmt;
  if (stmt.value) stmt.value = constFold(stmt.value);
  if (stmt.body) {
    if (Array.isArray(stmt.body)) stmt.body = stmt.body.map(foldStmt);
    else if (stmt.body.body) stmt.body.body = stmt.body.body.map(foldStmt);
  }
  if (stmt.thenBranch) stmt.thenBranch = foldStmt(stmt.thenBranch);
  if (stmt.elseBranch) stmt.elseBranch = foldStmt(stmt.elseBranch);
  return stmt;
}

module.exports = { JITCompiler, makeRuntime, setOverflowWarning, getJITStats, resetJITStats, InlineCache, hoistInvariants, escapeAnalysis, constFold, foldAST, _add, _sub, _mul, _div, _mod, _pow, _neg, _lt, _gt, _lte, _gte, _eq, _neq, _toR, _str };
