'use strict';

/**
 * Cuneicode Help Database — v2.0
 * Provides inline documentation for every builtin and namespace method.
 * Used by REPL .help command and IDE tooltips.
 */

const HELP = {
  // ── Core builtins ──
  inscribe: { sig: 'inscribe(value)', desc: 'Print a value to output. The primary output function.' },
  mark: { sig: 'mark name = value', desc: 'Declare a mutable variable.' },
  seal: { sig: 'seal name = value', desc: 'Declare an immutable variable (cannot reassign).' },
  frozen: { sig: 'frozen name = value', desc: 'Declare a deeply immutable variable (cannot modify contents).' },
  chisel: { sig: 'chisel name(params) { body }', desc: 'Define a function. Use "give" to return values.' },
  give: { sig: 'give value', desc: 'Return a value from a chisel (function).' },
  shatter: { sig: 'shatter value', desc: 'Throw an error. Catch with attempt/shatter.' },

  // ── Type conversion ──
  str: { sig: 'str(value) -> str', desc: 'Convert any value to its string representation.' },
  num: { sig: 'num(value) -> num', desc: 'Convert string or boolean to a number.' },
  bool: { sig: 'bool(value) -> bool', desc: 'Convert to boolean. 0, "", none, false → false; everything else → true.' },
  type_of: { sig: 'type_of(value) -> str', desc: 'Returns the type name: "num", "str", "bool", "reed", "clay", "none", etc.' },

  // ── Math ──
  abs: { sig: 'abs(n) -> num', desc: 'Absolute value.' },
  floor: { sig: 'floor(n) -> num', desc: 'Round down to nearest integer.' },
  ceil: { sig: 'ceil(n) -> num', desc: 'Round up to nearest integer.' },
  round: { sig: 'round(n) -> num', desc: 'Round to nearest integer (half up).' },
  min: { sig: 'min(a, b) -> num', desc: 'Return the smaller of two values.' },
  max: { sig: 'max(a, b) -> num', desc: 'Return the larger of two values.' },
  clamp: { sig: 'clamp(val, lo, hi) -> num', desc: 'Clamp value between lo and hi.' },
  sqrt: { sig: 'sqrt(n) -> num', desc: 'Square root (approximate for non-perfect squares).' },
  random: { sig: 'random() -> num', desc: 'Random number between 0 and 1.' },

  // ── Reed (array) ──
  length: { sig: 'length(reed_or_str) -> num', desc: 'Return the length of a reed or string.' },
  push: { sig: 'push(reed, value) -> reed', desc: 'Append value to end of reed. Returns new reed.' },
  pop: { sig: 'pop(reed) -> reed', desc: 'Remove last element. Returns new reed.' },
  map: { sig: 'map(reed, fn) -> reed', desc: 'Apply fn to each element, return new reed.' },
  filter: { sig: 'filter(reed, fn) -> reed', desc: 'Keep elements where fn returns true.' },
  reduce: { sig: 'reduce(reed, fn, init) -> value', desc: 'Fold reed from left. fn(acc, el) → new acc.' },
  sort: { sig: 'sort(reed) -> reed', desc: 'Sort elements in ascending order.' },
  sort_by: { sig: 'sort_by(reed, fn) -> reed', desc: 'Sort by key function. fn(el) → sort key.' },
  reverse: { sig: 'reverse(reed) -> reed', desc: 'Reverse element order.' },
  find: { sig: 'find(reed, fn) -> value|none', desc: 'First element where fn returns true, or none.' },
  unique: { sig: 'unique(reed) -> reed', desc: 'Remove duplicates, preserving order.' },
  flatten: { sig: 'flatten(reed) -> reed', desc: 'Flatten one level of nesting.' },
  flat_map: { sig: 'flat_map(reed, fn) -> reed', desc: 'Map then flatten one level.' },
  zip: { sig: 'zip(a, b) -> reed', desc: 'Pair elements from two reeds: [[a1,b1], [a2,b2], ...].' },
  chunk: { sig: 'chunk(reed, n) -> reed', desc: 'Split reed into groups of n.' },
  range: { sig: 'range(start, end, step?) -> reed', desc: 'Create a reed of numbers from start to end.' },
  sum: { sig: 'sum(reed) -> num', desc: 'Sum all elements.' },
  frequencies: { sig: 'frequencies(reed) -> clay', desc: 'Count occurrences of each element.' },

  // ── Clay (object) ──
  keys: { sig: 'keys(clay) -> reed', desc: 'Return all keys as a reed.' },
  values: { sig: 'values(clay) -> reed', desc: 'Return all values as a reed.' },
  entries: { sig: 'entries(clay) -> reed', desc: 'Return [key, value] pairs.' },
  has: { sig: 'has(clay, key) -> bool', desc: 'Check if key exists in clay.' },
  merge: { sig: 'merge(a, b) -> clay', desc: 'Merge two clays. b overwrites a on conflict.' },
  clay_get: { sig: 'clay_get(clay, key, default?) -> value', desc: 'Get value by key, with optional default.' },
  clay_update: { sig: 'clay_update(clay, overrides) -> clay', desc: 'Immutable merge — returns new clay.' },

  // ── Set ──
  set_new: { sig: 'set_new(reed?) -> set', desc: 'Create a set from a reed (deduplicates).' },
  set_add: { sig: 'set_add(set, value) -> set', desc: 'Add value to set.' },
  set_has: { sig: 'set_has(set, value) -> bool', desc: 'Check membership.' },
  set_size: { sig: 'set_size(set) -> num', desc: 'Number of elements.' },
  set_union: { sig: 'set_union(a, b) -> set', desc: 'Elements in either set.' },
  set_intersect: { sig: 'set_intersect(a, b) -> set', desc: 'Elements in both sets.' },
  set_diff: { sig: 'set_diff(a, b) -> set', desc: 'Elements in a but not b.' },

  // ── Lazy iterators ──
  lazy_range: { sig: 'lazy_range(start, end, step) -> iter', desc: 'Create a lazy integer range.' },
  lazy_map: { sig: 'lazy_map(iter, fn) -> iter', desc: 'Lazily transform each element.' },
  lazy_filter: { sig: 'lazy_filter(iter, fn) -> iter', desc: 'Lazily keep matching elements.' },
  lazy_take: { sig: 'lazy_take(iter, n) -> iter', desc: 'Take first n elements lazily.' },
  collect: { sig: 'collect(iter) -> reed', desc: 'Materialize lazy iterator into a reed.' },
  iter_next: { sig: 'iter_next(iter) -> value|none', desc: 'Get next value, or none if exhausted.' },

  // ── Functional ──
  partial: { sig: 'partial(fn, ...args) -> fn', desc: 'Bind leading arguments. partial(add, 5)(3) → 8.' },
  curry: { sig: 'curry(fn, arity) -> fn', desc: 'Curry a function to accept args one at a time.' },
  compose: { sig: 'compose(f, g) -> fn', desc: 'Right-to-left composition. compose(f,g)(x) = f(g(x)).' },
  format: { sig: 'format(template, ...args) -> str', desc: 'String template: format("Hello {0}", name). Supports {0},{1} and {}.' },

  // ── String ──
  split: { sig: 'split(str, sep) -> reed', desc: 'Split string by separator.' },
  join: { sig: 'join(reed, sep) -> str', desc: 'Join reed elements into string.' },
  trim: { sig: 'trim(str) -> str', desc: 'Remove leading/trailing whitespace.' },
  replace: { sig: 'replace(str, old, new) -> str', desc: 'Replace first occurrence.' },
  contains: { sig: 'contains(str, sub) -> bool', desc: 'Check if string contains substring.' },
  starts_with: { sig: 'starts_with(str, prefix) -> bool', desc: 'Check string prefix.' },
  ends_with: { sig: 'ends_with(str, suffix) -> bool', desc: 'Check string suffix.' },
  slice: { sig: 'slice(str_or_reed, start, end?) -> str|reed', desc: 'Extract a portion.' },
  escape_html: { sig: 'escape_html(str) -> str', desc: 'Escape HTML entities (&, <, >, ", \').' },
  to_json: { sig: 'to_json(value, indent?) -> str', desc: 'Convert to JSON string.' },
  from_json: { sig: 'from_json(str) -> value', desc: 'Parse JSON string to value.' },

  // ── Channels ──
  channel: { sig: 'channel(capacity) -> chan', desc: 'Create a buffered channel. Send: ch <~ val. Receive: <~ ch.' },
  close: { sig: 'close(chan)', desc: 'Close a channel. Further sends will error.' },
};

// Namespace help
const NS_HELP = {
  Quantum: 'Quantum computing: gates (H,X,Y,Z,S,T,CNOT), VQE, fidelity, QASM, density matrices',
  DataSci: 'Data science: DataFrame, linreg, mean/median/std, det, mat_inverse, eigenvalue, cov',
  CryptoVerify: 'Cryptography: modpow, modinv, EC ops, secp256k1/P-256/Ed25519, Shamir, Schnorr ZK',
  Decimal: 'Fixed-point currency arithmetic: new, add/sub/mul/div, compound, PMT, NPV, IRR, amortize',
  Temporal: 'Date/time: now, instant, days/hours/minutes, add/sub/diff, format, range, contains',
  Capability: 'Security sandbox: sandbox, grant/revoke, has/check, audit_log, readonly/standard/full profiles',
  Async: 'Async I/O: http_get/post, read_file, write_file, sleep_ms, serve',
  Web: 'Web framework: create, get/post/put/delete, templates, CORS, sessions, WebSocket',
  Fs: 'File system: read, write, append, exists, remove, mkdir, readdir, stat, copy, rename',
  Sys: 'Systems: CRC32, bit ops, struct pack/unpack, endian swap, memory views',
  Crypto: 'Hashing: sha256, sha512, md5, hmac, random_bytes, uuid',
  Python: 'Python interop: eval, exec, call, import, run_file, run_with_data, pip_install',
  Auto: 'Automation: glob, tasks, shell, watch, cron, retry, parallel',
  Embed: 'Embedding: sandbox, eval, inject values, resource limits',
  Sacred: 'Mathematical constants: PI, TAU, E, PHI, ROOT2, ROOT3, LN2, LN10',
};

function getHelp(name) {
  if (HELP[name]) return HELP[name];
  if (NS_HELP[name]) return { sig: name, desc: NS_HELP[name] };
  return null;
}

function searchHelp(query) {
  const q = query.toLowerCase();
  const results = [];
  for (const [name, info] of Object.entries(HELP)) {
    if (name.includes(q) || info.desc.toLowerCase().includes(q)) {
      results.push({ name, ...info });
    }
  }
  return results;
}

module.exports = { HELP, NS_HELP, getHelp, searchHelp };
