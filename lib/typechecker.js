'use strict';

/**
 * Cuneicode Type Checker — v1.1
 *
 * Implements Algorithm W (Hindley-Milner type inference) with:
 *   - Type variables (α, β, γ…)
 *   - Polymorphic let-generalization (mark/seal/frozen)
 *   - Unification with occurs check
 *   - Annotation checking: declared types validated against inferred
 *   - Return type verification for chisel declarations
 *   - Structural form/engrave type tracking
 *   - Row-limited clay and reed generics
 *
 * Usage:
 *   const { typecheck } = require('./typechecker');
 *   const errors = typecheck(ast);
 *   // errors: Array<{ message, line, col, severity }>
 */

const { N } = require('./ast');

// ─────────────────────────────────────────────────────────────────────────────
// § 1. TYPE REPRESENTATIONS
// ─────────────────────────────────────────────────────────────────────────────

let _varCounter = 0;
function freshVar(hint = 'α') {
  return { tag: 'TVar', id: _varCounter++, hint, link: null };
}

// Base types (nullary)
const Num  = { tag: 'TCon', name: 'num'  };
const Str  = { tag: 'TCon', name: 'str'  };
const Bool = { tag: 'TCon', name: 'bool' };
const None = { tag: 'TCon', name: 'none' };
const Void = { tag: 'TCon', name: 'void' };
const Slab = { tag: 'TCon', name: 'slab' };

// Compound types
function TReed(elem)              { return { tag: 'TApp', con: 'reed',   args: [elem] }; }
function TClay(val)               { return { tag: 'TApp', con: 'clay',   args: [val]  }; }
function TChisel(params, ret)     { return { tag: 'TApp', con: 'chisel', args: [...params, ret] }; }
function TForm(name, fields)      { return { tag: 'TForm', name, fields }; }   // {name → type}
function TEngrave(name, variants) { return { tag: 'TEngrave', name, variants }; }

// Polymorphic scheme  ∀ αs . τ
function Scheme(vars, type)       { return { tag: 'Scheme', vars, type }; }
function monoScheme(type)         { return Scheme([], type); }

// ─────────────────────────────────────────────────────────────────────────────
// § 2. SUBSTITUTION / UNIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/** Walk the union-find chain to find the representative type. */
function prune(t) {
  if (t.tag !== 'TVar') return t;
  if (!t.link) return t;
  t.link = prune(t.link);
  return t.link;
}

/** True if var v occurs in type t (prevents infinite types). */
function occursIn(v, t) {
  t = prune(t);
  if (t.tag === 'TVar') return t === v;
  if (t.tag === 'TCon') return false;
  if (t.tag === 'TApp') return t.args.some(a => occursIn(v, a));
  if (t.tag === 'TForm') return Object.values(t.fields).some(a => occursIn(v, a));
  if (t.tag === 'TEngrave') return Object.values(t.variants).some(fs => Object.values(fs).some(a => occursIn(v, a)));
  return false;
}

/** Unify two types, mutating type-variable links. Throws on failure. */
function unify(a, b, errors, loc) {
  a = prune(a); b = prune(b);
  if (a === b) return;
  if (a.tag === 'TVar') {
    if (occursIn(a, b)) { addErr(errors, `Occurs check failed — infinite type`, loc); return; }
    a.link = b; return;
  }
  if (b.tag === 'TVar') { unify(b, a, errors, loc); return; }
  if (a.tag === 'TCon' && b.tag === 'TCon') {
    if (a.name !== b.name) addErr(errors, `Type mismatch: expected ${ppType(a)}, got ${ppType(b)}`, loc);
    return;
  }
  if (a.tag === 'TApp' && b.tag === 'TApp') {
    if (a.con !== b.con) { addErr(errors, `Type mismatch: expected ${ppType(a)}, got ${ppType(b)}`, loc); return; }
    if (a.args.length !== b.args.length) { addErr(errors, `Type arity mismatch for ${a.con}`, loc); return; }
    a.args.forEach((aa, i) => unify(aa, b.args[i], errors, loc));
    return;
  }
  if (a.tag === 'TForm' && b.tag === 'TForm') {
    if (a.name !== b.name) addErr(errors, `Form type mismatch: expected ${a.name}, got ${b.name}`, loc);
    return;
  }
  if (a.tag === 'TEngrave' && b.tag === 'TEngrave') {
    if (a.name !== b.name) addErr(errors, `Engrave type mismatch: expected ${a.name}, got ${b.name}`, loc);
    return;
  }
  addErr(errors, `Type mismatch: cannot unify ${ppType(a)} with ${ppType(b)}`, loc);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 3. TYPE ENVIRONMENT
// ─────────────────────────────────────────────────────────────────────────────

class TypeEnv {
  constructor(parent = null) {
    this.bindings = new Map(); // name → Scheme
    this.parent = parent;
  }
  lookup(name) {
    if (this.bindings.has(name)) return this.bindings.get(name);
    if (this.parent) return this.parent.lookup(name);
    return null;
  }
  define(name, scheme) { this.bindings.set(name, scheme); }
  extend() { return new TypeEnv(this); }

  /** Free type variables in the environment (for generalization). */
  freeVars() {
    const fvs = new Set();
    for (const [, scheme] of this.bindings) ftvScheme(scheme).forEach(v => fvs.add(v));
    if (this.parent) this.parent.freeVars().forEach(v => fvs.add(v));
    return fvs;
  }
}

/** Free type variables of a type. */
function ftv(t) {
  t = prune(t);
  if (t.tag === 'TVar') return new Set([t]);
  if (t.tag === 'TCon') return new Set();
  if (t.tag === 'TApp') {
    const s = new Set();
    t.args.forEach(a => ftv(a).forEach(v => s.add(v)));
    return s;
  }
  if (t.tag === 'TForm') {
    const s = new Set();
    Object.values(t.fields).forEach(a => ftv(a).forEach(v => s.add(v)));
    return s;
  }
  return new Set();
}
function ftvScheme(scheme) {
  const fvs = ftv(scheme.type);
  scheme.vars.forEach(v => fvs.delete(v));
  return fvs;
}

/** Instantiate a scheme — replace bound vars with fresh ones. */
function instantiate(scheme) {
  const sub = new Map();
  scheme.vars.forEach(v => sub.set(v, freshVar(v.hint)));
  return applySubst(sub, scheme.type);
}

function applySubst(sub, t) {
  t = prune(t);
  if (t.tag === 'TVar') return sub.has(t) ? sub.get(t) : t;
  if (t.tag === 'TCon') return t;
  if (t.tag === 'TApp') return { ...t, args: t.args.map(a => applySubst(sub, a)) };
  if (t.tag === 'TForm') {
    const fields = {};
    for (const [k, v] of Object.entries(t.fields)) fields[k] = applySubst(sub, v);
    return { ...t, fields };
  }
  return t;
}

/** Generalize a type over variables not free in the environment. */
function generalize(env, t) {
  t = prune(t);
  const envFvs = env.freeVars();
  const typeFvs = [...ftv(t)].filter(v => !envFvs.has(v));
  return Scheme(typeFvs, t);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 4. BUILTIN TYPE ENVIRONMENT
// ─────────────────────────────────────────────────────────────────────────────

function makeBuiltinEnv() {
  const env = new TypeEnv();

  // Helper: polymorphic scheme with one type var
  function poly1(f) { const α = freshVar('α'); return Scheme([α], f(α)); }
  function poly2(f) { const α = freshVar('α'), β = freshVar('β'); return Scheme([α, β], f(α, β)); }

  // ── Reed builtins ──
  env.define('push',      poly1(α => TChisel([TReed(α), α], TReed(α))));
  env.define('pop',       poly1(α => TChisel([TReed(α)], α)));
  env.define('shift',     poly1(α => TChisel([TReed(α)], α)));
  env.define('unshift',   poly1(α => TChisel([TReed(α), α], TReed(α))));
  env.define('length',    monoScheme(TChisel([TReed(freshVar())], Num)));
  env.define('map',       poly2((α, β) => TChisel([TReed(α), TChisel([α], β)], TReed(β))));
  env.define('filter',    poly1(α => TChisel([TReed(α), TChisel([α], Bool)], TReed(α))));
  env.define('reduce',    poly2((α, β) => TChisel([TReed(α), TChisel([β, α], β), β], β)));
  env.define('find',      poly1(α => TChisel([TReed(α), TChisel([α], Bool)], α)));
  env.define('find_index',poly1(α => TChisel([TReed(α), TChisel([α], Bool)], Num)));
  env.define('any?',      poly1(α => TChisel([TReed(α), TChisel([α], Bool)], Bool)));
  env.define('all?',      poly1(α => TChisel([TReed(α), TChisel([α], Bool)], Bool)));
  env.define('none?',     poly1(α => TChisel([TReed(α), TChisel([α], Bool)], Bool)));
  env.define('flat_map',  poly2((α, β) => TChisel([TReed(α), TChisel([α], TReed(β))], TReed(β))));
  env.define('zip',       poly2((α, β) => TChisel([TReed(α), TReed(β)], TReed(TReed(freshVar())))));
  env.define('sort',      poly1(α => TChisel([TReed(α)], TReed(α))));
  env.define('sort_by',   poly1(α => TChisel([TReed(α), TChisel([α], Num)], TReed(α))));
  env.define('reverse',   poly1(α => TChisel([TReed(α)], TReed(α))));
  env.define('slice',     poly1(α => TChisel([TReed(α), Num, Num], TReed(α))));
  env.define('concat',    poly1(α => TChisel([TReed(α), TReed(α)], TReed(α))));
  env.define('flatten',   poly1(α => TChisel([TReed(TReed(α))], TReed(α))));
  env.define('flat',      poly1(α => TChisel([TReed(TReed(α))], TReed(α))));
  env.define('unique',    poly1(α => TChisel([TReed(α)], TReed(α))));
  env.define('count',     poly1(α => TChisel([TReed(α), α], Num)));
  env.define('sum',       monoScheme(TChisel([TReed(Num)], Num)));
  env.define('product',   monoScheme(TChisel([TReed(Num)], Num)));
  env.define('min',       monoScheme(TChisel([TReed(Num)], Num)));
  env.define('max',       monoScheme(TChisel([TReed(Num)], Num)));
  env.define('mean',      monoScheme(TChisel([TReed(Num)], Num)));
  env.define('includes?', poly1(α => TChisel([TReed(α), α], Bool)));
  env.define('index_of',  poly1(α => TChisel([TReed(α), α], Num)));
  env.define('join',      poly1(α => TChisel([TReed(α), Str], Str)));
  env.define('take',      poly1(α => TChisel([TReed(α), Num], TReed(α))));
  env.define('drop',      poly1(α => TChisel([TReed(α), Num], TReed(α))));
  env.define('take_while',poly1(α => TChisel([TReed(α), TChisel([α], Bool)], TReed(α))));
  env.define('drop_while',poly1(α => TChisel([TReed(α), TChisel([α], Bool)], TReed(α))));
  env.define('chunk',     poly1(α => TChisel([TReed(α), Num], TReed(TReed(α)))));
  env.define('enumerate', poly1(α => TChisel([TReed(α)], TReed(TReed(freshVar())))));
  env.define('range',     monoScheme(TChisel([Num, Num], TReed(Num))));
  env.define('group_by',  poly1(α => TChisel([TReed(α), TChisel([α], Str)], TClay(TReed(α)))));

  // ── Clay builtins ──
  env.define('keys',         poly1(α => TChisel([TClay(α)], TReed(Str))));
  env.define('values',       poly1(α => TChisel([TClay(α)], TReed(α))));
  env.define('entries',      poly1(α => TChisel([TClay(α)], TReed(TReed(freshVar())))));
  env.define('has?',         poly1(α => TChisel([TClay(α), Str], Bool)));
  env.define('clay_size',    poly1(α => TChisel([TClay(α)], Num)));
  env.define('merge',        poly1(α => TChisel([TClay(α), TClay(α)], TClay(α))));
  env.define('clay_map',     poly2((α, β) => TChisel([TClay(α), TChisel([α], β)], TClay(β))));
  env.define('clay_filter',  poly1(α => TChisel([TClay(α), TChisel([Str, α], Bool)], TClay(α))));
  env.define('from_entries', poly1(α => TChisel([TReed(TReed(freshVar()))], TClay(α))));

  // ── String builtins ──
  env.define('upper',        monoScheme(TChisel([Str], Str)));
  env.define('lower',        monoScheme(TChisel([Str], Str)));
  env.define('trim',         monoScheme(TChisel([Str], Str)));
  env.define('trim_start',   monoScheme(TChisel([Str], Str)));
  env.define('trim_end',     monoScheme(TChisel([Str], Str)));
  env.define('split',        monoScheme(TChisel([Str, Str], TReed(Str))));
  env.define('starts_with?', monoScheme(TChisel([Str, Str], Bool)));
  env.define('ends_with?',   monoScheme(TChisel([Str, Str], Bool)));
  env.define('replace',      monoScheme(TChisel([Str, Str, Str], Str)));
  env.define('replace_all',  monoScheme(TChisel([Str, Str, Str], Str)));
  env.define('chars',        monoScheme(TChisel([Str], TReed(Str))));
  env.define('bytes',        monoScheme(TChisel([Str], TReed(Num))));
  env.define('repeat',       monoScheme(TChisel([Str, Num], Str)));
  env.define('pad_start',    monoScheme(TChisel([Str, Num, Str], Str)));
  env.define('pad_end',      monoScheme(TChisel([Str, Num, Str], Str)));
  env.define('str',          monoScheme(TChisel([freshVar()], Str)));

  // ── Numeric builtins ──
  const numFn1 = () => monoScheme(TChisel([Num], Num));
  const numFn2 = () => monoScheme(TChisel([Num, Num], Num));
  for (const n of ['abs','floor','ceil','round','sqrt','cbrt','log','log2','log10',
                    'sin','cos','tan','asin','acos','atan'])
    env.define(n, numFn1());
  env.define('atan2',      numFn2());
  env.define('clamp',      monoScheme(TChisel([Num, Num, Num], Num)));
  env.define('gcd',        numFn2());
  env.define('lcm',        numFn2());
  env.define('pow',        numFn2());
  env.define('numerator',  numFn1());
  env.define('denominator',numFn1());
  env.define('random',     monoScheme(TChisel([], Num)));
  env.define('exact',      monoScheme(TChisel([Num], Str)));
  env.define('format',     monoScheme(TChisel([Num, Num], Str)));
  env.define('to_sexa',    monoScheme(TChisel([Num], Str)));
  env.define('from_sexa',  monoScheme(TChisel([Str], Num)));
  env.define('is_integer?',monoScheme(TChisel([Num], Bool)));
  env.define('is_regular?',monoScheme(TChisel([Num], Bool)));
  env.define('is_integer', monoScheme(TChisel([Num], Bool)));

  // ── Type inspection ──
  env.define('type',     monoScheme(TChisel([freshVar()], Str)));
  env.define('type_of',  monoScheme(TChisel([freshVar()], Str)));
  env.define('is_num',   monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_num?',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_str',   monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_str?',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_bool',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_bool?', monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_reed',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_reed?', monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_clay',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_clay?', monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_none',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_none?', monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_chisel',monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_chisel?',monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_slab',  monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_slab?', monoScheme(TChisel([freshVar()], Bool)));

  // ── I/O ──
  env.define('inscribe', monoScheme(TChisel([freshVar()], Void)));
  env.define('read',     monoScheme(TChisel([], Str)));

  // ── Matrix ──
  env.define('slab',          monoScheme(TChisel([TReed(TReed(freshVar()))], Slab)));
  env.define('slab_identity', monoScheme(TChisel([Num], Slab)));
  env.define('slab_mul',      monoScheme(TChisel([Slab, Slab], Slab)));
  env.define('slab_add',      monoScheme(TChisel([Slab, Slab], Slab)));
  env.define('slab_tensor',   monoScheme(TChisel([Slab, Slab], Slab)));
  env.define('slab_dagger',   monoScheme(TChisel([Slab], Slab)));
  env.define('slab_inverse',  monoScheme(TChisel([Slab], Slab)));
  env.define('slab_eq',       monoScheme(TChisel([Slab, Slab], Bool)));
  env.define('slab_rows',     monoScheme(TChisel([Slab], Num)));
  env.define('slab_cols',     monoScheme(TChisel([Slab], Num)));
  env.define('is_unitary',    monoScheme(TChisel([Slab], Bool)));
  env.define('mag_squared',   monoScheme(TChisel([freshVar()], Num)));

  // ── Test framework ──
  env.define('assert',        monoScheme(TChisel([Bool], Void)));
  env.define('assert_eq',     poly1(α => TChisel([α, α], Void)));
  env.define('assert_neq',    poly1(α => TChisel([α, α], Void)));
  env.define('assert_raises', monoScheme(TChisel([TChisel([], freshVar())], Void)));

  // ── v1.2: Concurrency ──
  env.define('channel',       monoScheme(TChisel([Num], freshVar('channel'))));
  env.define('close',         monoScheme(TChisel([freshVar('channel')], Bool)));
  env.define('is_channel',    monoScheme(TChisel([freshVar()], Bool)));
  env.define('is_channel?',   monoScheme(TChisel([freshVar()], Bool)));
  env.define('sleep',         monoScheme(TChisel([Num], None)));

  // ── v1.2: Time ──
  env.define('now',           monoScheme(TChisel([], Num)));
  env.define('time_ms',       monoScheme(TChisel([], Num)));

  // ── Sacred namespace (treated as a record) ──
  const sacredFields = {
    PI: Num, PHI: Num, ROOT2: Num, ROOT3: Num, ROOT5: Num,
    SHAR: Num, SAR: Num, CIRCLE: Num, NINDA: Num, GUR: Num,
    DINGIR: Num, PATHS: Num, GATES: Num, TETRACTYS: Num,
  };
  env.define('Sacred', monoScheme(TForm('Sacred', sacredFields)));

  // ── Dingir error constructors ──
  const dingirNames = ['Anu','Enlil','Enki','Ninhursag','Inanna','Nanna','Utu','Nergal','Ningal','Dumuzi'];
  for (const d of dingirNames) {
    // Dingir(msg) → produces a Dingir error value (typed as none — it's thrown)
    env.define(d, monoScheme(TChisel([Str], None)));
  }

  return env;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 5. TYPE PRETTY-PRINTER
// ─────────────────────────────────────────────────────────────────────────────

function ppType(t) {
  t = prune(t);
  if (!t) return '?';
  switch (t.tag) {
    case 'TVar':    return t.hint + (t.id > 9 ? t.id : '');
    case 'TCon':    return t.name;
    case 'TForm':   return t.name;
    case 'TEngrave':return t.name;
    case 'TApp': {
      if (t.con === 'reed')   return `reed[${ppType(t.args[0])}]`;
      if (t.con === 'clay')   return `clay[${ppType(t.args[0])}]`;
      if (t.con === 'chisel') {
        const params = t.args.slice(0, -1).map(ppType).join(', ');
        const ret    = ppType(t.args[t.args.length - 1]);
        return `(${params}) -> ${ret}`;
      }
      return `${t.con}<${t.args.map(ppType).join(',')}>`;
    }
    case 'Scheme': return ppType(t.type);
    default: return JSON.stringify(t);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 6. ERROR HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function addErr(errors, message, loc, severity = 'error') {
  errors.push({
    message,
    line:     loc ? (loc.line || 1) : 1,
    col:      loc ? (loc.col  || 1) : 1,
    severity,
  });
}

function locOf(node) {
  // AST nodes carry line/col from their first token if parser attaches it.
  // We do a best-effort lookup.
  if (!node) return null;
  return node.loc || null;
}

/** Parse a type-annotation string (from parser) into our internal type. */
function parseTypeStr(s) {
  if (!s) return null;
  s = s.trim();
  if (s === 'num')    return Num;
  if (s === 'str')    return Str;
  if (s === 'bool')   return Bool;
  if (s === 'none')   return None;
  if (s === 'void')   return Void;
  if (s === 'slab')   return Slab;
  if (s === 'any')    return freshVar('α');
  if (s.startsWith('reed[') && s.endsWith(']'))
    return TReed(parseTypeStr(s.slice(5, -1)));
  if (s.startsWith('clay[') && s.endsWith(']'))
    return TClay(parseTypeStr(s.slice(5, -1)));
  // Named types (forms) — return a fresh var with hint so unification works
  // They'll be resolved if the form is declared in scope
  return freshVar(s);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 7. TYPE INFERENCE — ALGORITHM W
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Infer the type of an expression node.
 * Returns a type (possibly containing free TVars).
 * Side-effects: unification (mutates TVar links), error accumulation.
 */
function inferExpr(node, env, errors) {
  if (!node) return freshVar();

  switch (node.type) {
    // ── Literals ──────────────────────────────────────────────────────────
    case N.NUM_LIT:   return Num;
    case N.STR_LIT:   return Str;
    case N.BOOL_LIT:  return Bool;
    case N.NONE_LIT:  return None;

    case N.INTERPOLATED:
      // All sub-expressions in an interpolated string just need to be valid
      if (node.parts) {
        for (const part of node.parts) {
          if (typeof part !== 'string') inferExpr(part, env, errors);
        }
      }
      return Str;

    // ── Identifier ────────────────────────────────────────────────────────
    case N.IDENT: {
      const name = node.name;
      // Special namespace lookups
      if (name === 'Sacred')  return lookupOrFresh(env, 'Sacred', node, errors);
      if (name === 'Quantum') return freshVar('Quantum'); // opaque namespace
      if (name === 'Dingir')  return freshVar('Dingir');
      const scheme = env.lookup(name);
      if (!scheme) {
        // Don't error on unknown — could be a builtin we don't track yet
        return freshVar(name);
      }
      return instantiate(scheme);
    }

    // ── Reed literal ──────────────────────────────────────────────────────
    case N.REED_LIT: {
      const elemVar = freshVar('α');
      for (const el of node.elements) {
        if (el && el.type === N.SPREAD) {
          const t = inferExpr(el.expr, env, errors);
          unify(t, TReed(elemVar), errors, locOf(el));
        } else {
          const t = inferExpr(el, env, errors);
          unify(t, elemVar, errors, locOf(el));
        }
      }
      return TReed(elemVar);
    }

    // ── Clay literal ──────────────────────────────────────────────────────
    case N.CLAY_LIT: {
      // Clay maps allow heterogeneous values (clay{ name: "x", age: 42 } is valid).
      // We infer each value independently, then return clay[α] with a fresh α.
      // Only attempt unification if ALL values share a concrete type.
      const valTypes = [];
      for (const entry of node.entries) {
        if (!entry.spread) {
          valTypes.push(inferExpr(entry.value, env, errors));
        } else {
          inferExpr(entry.value, env, errors);
        }
      }
      // Check if all inferred concrete types agree; if mixed, use a fresh var
      const concreteTypes = valTypes.map(prune).filter(t => t.tag === 'TCon');
      const allSame = concreteTypes.length > 0 && concreteTypes.every(t => t.name === concreteTypes[0].name);
      const valVar = allSame ? concreteTypes[0] : freshVar('v');
      return TClay(valVar);
    }

    // ── Binary operators ──────────────────────────────────────────────────
    case N.BINARY: {
      const lt = inferExpr(node.left, env, errors);
      const rt = inferExpr(node.right, env, errors);
      const loc = locOf(node);
      switch (node.op) {
        case '+':
          // + is overloaded: num+num→num, str+str→str, str+any→str
          {
            const lp = prune(lt), rp = prune(rt);
            if ((lp.tag === 'TCon' && lp.name === 'str') || (rp.tag === 'TCon' && rp.name === 'str'))
              return Str;
            unify(lt, Num, errors, loc); unify(rt, Num, errors, loc);
            return Num;
          }
        case '-': case '*': case '/': case '%': case '**':
          unify(lt, Num, errors, loc); unify(rt, Num, errors, loc);
          return Num;
        case '==': case '!=':
          unify(lt, rt, errors, loc);
          return Bool;
        case '<': case '>': case '<=': case '>=':
          // Compare nums or strings
          { const lp = prune(lt);
            if (!(lp.tag === 'TCon' && (lp.name === 'str'))) {
              unify(lt, Num, errors, loc); unify(rt, Num, errors, loc);
            } else {
              unify(lt, Str, errors, loc); unify(rt, Str, errors, loc);
            }
          }
          return Bool;
        case 'and': case 'or':
          unify(lt, Bool, errors, loc); unify(rt, Bool, errors, loc);
          return Bool;
        case '..':
          unify(lt, Num, errors, loc); unify(rt, Num, errors, loc);
          return TReed(Num);
        default:
          return freshVar();
      }
    }

    // ── Unary operators ───────────────────────────────────────────────────
    case N.UNARY: {
      const ot = inferExpr(node.operand, env, errors);
      if (node.op === '-') { unify(ot, Num, errors, locOf(node)); return Num; }
      if (node.op === 'not') { unify(ot, Bool, errors, locOf(node)); return Bool; }
      return ot;
    }

    // ── Pipe  a |> f ──────────────────────────────────────────────────────
    case N.PIPE: {
      const lt = inferExpr(node.left, env, errors);
      const rt = inferExpr(node.right, env, errors);
      const retVar = freshVar('β');
      unify(rt, TChisel([lt], retVar), errors, locOf(node));
      return retVar;
    }

    // ── Function call ─────────────────────────────────────────────────────
    case N.CALL: {
      const calleeT = inferExpr(node.callee, env, errors);
      const argTs = node.args.map(a => {
        if (a && a.type === N.SPREAD) return inferExpr(a.expr, env, errors);
        return inferExpr(a, env, errors);
      });
      const retVar = freshVar('β');
      unify(calleeT, TChisel(argTs, retVar), errors, locOf(node));
      return retVar;
    }

    // ── Lambda / scribe ───────────────────────────────────────────────────
    case N.LAMBDA: {
      const inner = env.extend();
      const paramTs = node.params.map(p => {
        const pName = p.startsWith('...') ? p.slice(3) : p;
        const tv = freshVar(pName);
        inner.define(pName, monoScheme(tv));
        return p.startsWith('...') ? TReed(tv) : tv;
      });
      const bodyT = inferBlock(node.body, inner, errors, null);
      return TChisel(paramTs, bodyT);
    }

    // ── Member access  a.b ───────────────────────────────────────────────
    case N.MEMBER: {
      const objT = prune(inferExpr(node.object, env, errors));
      // Sacred.FIELD
      if (objT.tag === 'TForm' && objT.name === 'Sacred') {
        return objT.fields[node.property] || freshVar(node.property);
      }
      // Form field access
      if (objT.tag === 'TForm') {
        if (node.property in objT.fields) return objT.fields[node.property];
      }
      return freshVar(node.property);
    }

    // ── Index access  a[i] ───────────────────────────────────────────────
    case N.INDEX: {
      const objT = prune(inferExpr(node.object, env, errors));
      inferExpr(node.index, env, errors);
      if (objT.tag === 'TApp' && objT.con === 'reed') return objT.args[0];
      if (objT.tag === 'TApp' && objT.con === 'clay') return objT.args[0];
      if (objT.tag === 'TCon' && objT.name === 'str') return Str;
      return freshVar();
    }

    // ── Glyph operators  a? and  a?|b ────────────────────────────────────
    case N.GLYPH_UNWRAP:  return inferExpr(node.operand, env, errors);
    case N.GLYPH_DEFAULT: {
      const lt = inferExpr(node.operand, env, errors);
      const rt = inferExpr(node.defaultVal, env, errors);
      const res = freshVar();
      unify(lt, res, errors, locOf(node));
      unify(rt, res, errors, locOf(node));
      return res;
    }

    // ── Block as expression ───────────────────────────────────────────────
    case N.BLOCK:
      return inferBlock(node, env, errors, null);

    // ── Chisel as expression (anonymous) ─────────────────────────────────
    case N.CHISEL:
      return inferChisel(node, env, errors);

    // v1.2: Concurrency expressions
    case N.AWAIT_EXPR:
      return inferExpr(node.expr, env, errors);

    case N.SPAWN:
      return inferExpr(node.expr, env, errors);

    case N.RECEIVE: {
      inferExpr(node.channel, env, errors);
      return freshVar('received');
    }

    default:
      return freshVar();
  }
}

/**
 * Infer the "return type" of a block.
 * If returnHint is provided, all give statements are unified against it.
 */
function inferBlock(block, env, errors, returnHint) {
  if (!block || !block.body) return Void;
  let lastT = Void;
  for (const stmt of block.body) {
    lastT = inferStmt(stmt, env, errors, returnHint);
  }
  return lastT;
}

function inferChisel(node, env, errors) {
  return inferChiselInEnv(node, env, errors);
}

/** Inner implementation used by both inferChisel and the CHISEL statement handler. */
function inferChiselInEnv(node, env, errors) {
  const inner = env.extend();
  const paramTs = [];

  for (let i = 0; i < node.params.length; i++) {
    const pn = node.params[i];
    const isRest = pn.startsWith('...');
    const pname = isRest ? pn.slice(3) : pn;
    let pt = freshVar(pname);
    // If annotated, parse and use annotation
    if (node.paramTypes && node.paramTypes[i]) {
      const ann = parseTypeStr(node.paramTypes[i]);
      if (ann) pt = ann;
    }
    inner.define(pname, monoScheme(pt));
    paramTs.push(isRest ? TReed(pt) : pt);
  }

  let retAnnot = node.returnType ? parseTypeStr(node.returnType) : null;
  if (!retAnnot) retAnnot = freshVar('ret');
  const bodyT = inferBlock(node.body, inner, errors, retAnnot);
  unify(bodyT, retAnnot, errors, locOf(node));
  return TChisel(paramTs, retAnnot);
}

// ─────────────────────────────────────────────────────────────────────────────
// § 8. STATEMENT INFERENCE
// ─────────────────────────────────────────────────────────────────────────────

function inferStmt(node, env, errors, returnHint) {
  if (!node) return Void;

  switch (node.type) {
    // ── Variable declarations ────────────────────────────────────────────
    case N.MARK:
    case N.SEAL:
    case N.FROZEN: {
      const inferred = inferExpr(node.value, env, errors);
      // If annotated, check annotation matches
      if (node.typeAnnot) {
        const ann = parseTypeStr(node.typeAnnot);
        if (ann) unify(inferred, ann, errors, locOf(node));
      }
      // Generalize for polymorphic let
      const scheme = generalize(env, inferred);
      env.define(node.name, scheme);
      return Void;
    }

    case N.DESTRUCT_REED: {
      const srcT = inferExpr(node.value, env, errors);
      const elemVar = freshVar('α');
      unify(srcT, TReed(elemVar), errors, locOf(node));
      for (const name of node.names) {
        env.define(name, monoScheme(elemVar));
      }
      if (node.restName) env.define(node.restName, monoScheme(TReed(elemVar)));
      return Void;
    }

    case N.DESTRUCT_CLAY: {
      const srcT = inferExpr(node.value, env, errors);
      const valVar = freshVar('v');
      unify(srcT, TClay(valVar), errors, locOf(node));
      for (const name of node.names) {
        env.define(name, monoScheme(valVar));
      }
      return Void;
    }

    case N.ASSIGN: {
      const vt = inferExpr(node.value, env, errors);
      const scheme = env.lookup(node.name);
      if (scheme) unify(instantiate(scheme), vt, errors, locOf(node));
      return Void;
    }

    // ── Function declaration ─────────────────────────────────────────────
    case N.CHISEL:
    case N.ASYNC_CHISEL: {
      if (!node.name) return inferChisel(node, env, errors);
      const outerEnv = env;
      const innerEnv = env.extend();
      const selfVar = freshVar(node.name);
      innerEnv.define(node.name, monoScheme(selfVar));
      const chiselT = inferChiselInEnv(node, innerEnv, errors);
      unify(selfVar, chiselT, errors, locOf(node));
      const scheme = generalize(outerEnv, chiselT);
      env.define(node.name, scheme);
      return Void;
    }

    // v1.2: Concurrency statements
    case N.SEND: {
      inferExpr(node.channel, env, errors);
      inferExpr(node.value, env, errors);
      return Void;
    }

    case N.SELECT: {
      for (const arm of (node.arms || [])) {
        inferExpr(arm.channel, env, errors);
        if (arm.value) inferExpr(arm.value, env, errors);
        if (arm.body) inferBlock(arm.body, env.extend(), errors, returnHint);
      }
      return Void;
    }

    // ── Control flow ─────────────────────────────────────────────────────
    case N.GIVE: {
      const t = inferExpr(node.value, env, errors);
      if (returnHint) unify(t, returnHint, errors, locOf(node));
      return t;
    }

    case N.INSCRIBE:
      inferExpr(node.value, env, errors);
      return Void;

    case N.WHEN: {
      for (const branch of node.branches) {
        const condT = inferExpr(branch.condition, env, errors);
        unify(condT, Bool, errors, locOf(node));
        inferBlock(branch.body, env.extend(), errors, returnHint);
      }
      if (node.elseBranch) inferBlock(node.elseBranch, env.extend(), errors, returnHint);
      return Void;
    }

    case N.CYCLE_RANGE: {
      const fromT = inferExpr(node.from, env, errors);
      const toT   = inferExpr(node.to, env, errors);
      unify(fromT, Num, errors, locOf(node));
      unify(toT, Num, errors, locOf(node));
      const inner = env.extend();
      inner.define(node.var, monoScheme(Num));
      inferBlock(node.body, inner, errors, returnHint);
      return Void;
    }

    case N.CYCLE_IN: {
      const srcT = inferExpr(node.iterable, env, errors);
      const elemVar = freshVar('α');
      unify(srcT, TReed(elemVar), errors, locOf(node));
      const inner = env.extend();
      inner.define(node.var, monoScheme(elemVar));
      inferBlock(node.body, inner, errors, returnHint);
      return Void;
    }

    case N.WHILST: {
      const condT = inferExpr(node.condition, env, errors);
      unify(condT, Bool, errors, locOf(node));
      inferBlock(node.body, env.extend(), errors, returnHint);
      return Void;
    }

    case N.CARVE: {
      const subjType = inferExpr(node.subject, env, errors);
      const facePatterns = [];
      let hasWildcard = false;
      for (const face of node.faces) {
        const inner = env.extend();
        if (face.pattern && face.pattern.kind === 'binding') {
          inner.define(face.pattern.name, monoScheme(freshVar(face.pattern.name)));
          facePatterns.push(face.pattern.name);
        } else if (face.pattern && face.pattern.kind === 'destruct') {
          for (const f of face.pattern.fields) inner.define(f, monoScheme(freshVar(f)));
          facePatterns.push(face.pattern.name);
        } else if (face.pattern && face.pattern.kind === 'wildcard') {
          hasWildcard = true;
        } else if (face.pattern && face.pattern.kind === 'value') {
          facePatterns.push(String(face.pattern.value));
        }
        if (face.guard) {
          const gt = inferExpr(face.guard, inner, errors);
          unify(gt, Bool, errors, locOf(face));
        }
        if (face.body) inferStmt(face.body, inner, errors, returnHint);
        else if (face.value) inferExpr(face.value, inner, errors);
      }
      // v1.2: Exhaustiveness check for engrave types
      if (!hasWildcard && node.faces.length > 0) {
        // Check if subject resolves to a known engrave type
        const resolved = resolve(subjType);
        if (resolved && resolved.engrave && resolved.variants) {
          const covered = new Set(facePatterns);
          const missing = resolved.variants.filter(v => !covered.has(v));
          if (missing.length > 0) {
            errors.push({ severity: 'warning', message: `Non-exhaustive pattern: missing variants ${missing.join(', ')}`, loc: locOf(node) });
          }
        }
      }
      return freshVar();
    }

    case N.ATTEMPT: {
      inferBlock(node.body, env.extend(), errors, returnHint);
      if (node.catchBlock) {
        const inner = env.extend();
        if (node.catchVar) {
          inner.define(node.catchVar, monoScheme(TClay(freshVar())));
        }
        inferBlock(node.catchBlock, inner, errors, returnHint);
      }
      return Void;
    }

    case N.BLOCK:
      return inferBlock(node, env.extend(), errors, returnHint);

    // ── Type declarations ────────────────────────────────────────────────
    case N.FORM: {
      const fields = {};
      for (const f of node.fields) {
        fields[f.name] = parseTypeStr(f.type) || freshVar(f.name);
      }
      const formT = TForm(node.name, fields);
      env.define(node.name, monoScheme(TChisel(Object.values(fields), formT)));
      return Void;
    }

    case N.ENGRAVE: {
      const variants = {};
      for (const v of node.variants) {
        const vfields = {};
        if (v.fields) {
          for (const f of v.fields) vfields[f.name] = parseTypeStr(f.type) || freshVar(f.name);
        }
        variants[v.name] = vfields;
        // Each variant constructor
        const engraveT = TEngrave(node.name, variants);
        env.define(v.name, monoScheme(TChisel(Object.values(vfields), engraveT)));
      }
      return Void;
    }

    case N.OATH:
    case N.SWEAR:
      // Trait declarations — for now, register method signatures
      return Void;

    case N.TABLET:
      inferBlock(node.body, env.extend(), errors, null);
      return Void;

    case N.TRIAL: {
      // Trial blocks have assert, assert_eq etc.
      inferBlock(node.body, env.extend(), errors, null);
      return Void;
    }

    case N.SUMMON:
      return Void; // Module system — imports have opaque types for now

    case N.SHATTER_THROW:
      inferExpr(node.value, env, errors);
      return None; // throws diverge

    case N.BREAK:
    case N.SKIP:
      return Void;

    case N.DEFER:
      inferBlock(node.body, env.extend(), errors, null);
      return Void;

    default:
      // Expression statement
      return inferExpr(node, env, errors);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § 9. PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

function lookupOrFresh(env, name, node, errors) {
  const s = env.lookup(name);
  return s ? instantiate(s) : freshVar(name);
}

/**
 * Run type inference over a parsed AST.
 * Returns an array of diagnostic objects:
 *   { message: string, line: number, col: number, severity: 'error'|'warning' }
 */
function typecheck(ast) {
  _varCounter = 0; // reset fresh var counter
  const errors = [];
  const env = makeBuiltinEnv();

  if (!ast || !ast.body) return errors;

  for (const stmt of ast.body) {
    try {
      inferStmt(stmt, env, errors, null);
    } catch (e) {
      // Internal inference errors — shouldn't reach users, but be safe
      errors.push({ message: `[internal] ${e.message}`, line: 1, col: 1, severity: 'warning' });
    }
  }

  return errors;
}

/**
 * Infer and return the types of all top-level bindings.
 * Returns a Map<name, string> of pretty-printed types.
 */
function inferTypes(ast) {
  _varCounter = 0;
  const errors = [];
  const env = makeBuiltinEnv();
  const result = new Map();

  if (!ast || !ast.body) return result;

  for (const stmt of ast.body) {
    try {
      inferStmt(stmt, env, errors, null);
      // After inference, record any named bindings
      const nm = stmt.name;
      if (nm) {
        const sc = env.lookup(nm);
        if (sc) result.set(nm, ppType(instantiate(sc)));
      }
    } catch (_) {}
  }
  return result;
}

module.exports = { typecheck, inferTypes, ppType, freshVar, Num, Str, Bool, None, Void, Slab, TReed, TClay, TChisel, TForm };
