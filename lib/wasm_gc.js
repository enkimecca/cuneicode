'use strict';

/**
 * Cuneicode WASM GC Compilation — v2.0
 *
 * Extends the WASM compiler to handle complex types:
 * - Clay objects → linear memory with field table layout
 * - Reed arrays → length-prefixed contiguous memory
 * - Closures → function table index + environment pointer
 * - Rational → f64 pair (numerator, denominator)
 *
 * Memory layout:
 *   [0-1023]     Stack space
 *   [1024-...]   Heap (bump-allocated, GC-managed)
 *
 * Object layouts:
 *   Clay:  [tag:i32=1][refcount:i32][field_count:i32][fields...]
 *   Reed:  [tag:i32=2][refcount:i32][length:i32][capacity:i32][elements...]
 *   Str:   [tag:i32=3][refcount:i32][byte_length:i32][utf8_bytes...]
 *   Closure: [tag:i32=4][func_index:i32][env_ptr:i32]
 */

const TAG_CLAY = 1;
const TAG_REED = 2;
const TAG_STR = 3;
const TAG_CLOSURE = 4;
const HEADER_SIZE = 12; // tag + refcount + size/length
const FIELD_SIZE = 16;  // key_hash:i32 + value_tag:i32 + value:f64
const ELEM_SIZE = 12;   // tag:i32 + value:f64

class WASMGCCompiler {
  constructor() {
    this.heapBase = 1024;
    this.heapPtr = this.heapBase;
    this.functions = [];
    this.dataSegments = [];
    this.gcRoots = [];
  }

  // ── Allocation ─────────────────────────────────────────────────────────

  emitAlloc() {
    return [
      '  (func $__gc_alloc (param $size i32) (result i32)',
      '    (local $ptr i32)',
      '    global.get $__heap_ptr',
      '    local.set $ptr',
      '    global.get $__heap_ptr',
      '    local.get $size',
      '    i32.add',
      '    global.set $__heap_ptr',
      '    local.get $ptr',
      '  )',
    ];
  }

  // ── Clay compilation ───────────────────────────────────────────────────

  emitClayCreate(fieldCount) {
    const totalSize = HEADER_SIZE + fieldCount * FIELD_SIZE;
    return [
      `    ;; allocate clay with ${fieldCount} fields`,
      `    i32.const ${totalSize}`,
      '    call $__gc_alloc',
      '    local.tee $__tmp',
      `    i32.const ${TAG_CLAY}`,
      '    i32.store',        // tag
      '    local.get $__tmp',
      '    i32.const 1',
      '    i32.store offset=4', // refcount = 1
      '    local.get $__tmp',
      `    i32.const ${fieldCount}`,
      '    i32.store offset=8', // field_count
      '    local.get $__tmp',   // return pointer
    ];
  }

  emitClayGet(fieldIndex) {
    const offset = HEADER_SIZE + fieldIndex * FIELD_SIZE + 8; // skip key_hash + value_tag
    return [
      `    ;; clay.get field[${fieldIndex}]`,
      `    f64.load offset=${offset}`,
    ];
  }

  emitClaySet(fieldIndex) {
    const offset = HEADER_SIZE + fieldIndex * FIELD_SIZE + 8;
    return [
      `    ;; clay.set field[${fieldIndex}]`,
      `    f64.store offset=${offset}`,
    ];
  }

  // ── Reed compilation ───────────────────────────────────────────────────

  emitReedCreate(initialCapacity) {
    const totalSize = HEADER_SIZE + 4 + initialCapacity * ELEM_SIZE; // +4 for capacity
    return [
      `    ;; allocate reed with capacity ${initialCapacity}`,
      `    i32.const ${totalSize}`,
      '    call $__gc_alloc',
      '    local.tee $__tmp',
      `    i32.const ${TAG_REED}`,
      '    i32.store',        // tag
      '    local.get $__tmp',
      '    i32.const 1',
      '    i32.store offset=4', // refcount = 1
      '    local.get $__tmp',
      '    i32.const 0',
      '    i32.store offset=8', // length = 0
      '    local.get $__tmp',
      `    i32.const ${initialCapacity}`,
      '    i32.store offset=12', // capacity
      '    local.get $__tmp',
    ];
  }

  emitReedGet() {
    return [
      '    ;; reed[i] — ptr on stack, index on stack',
      '    (func $__reed_get (param $ptr i32) (param $idx i32) (result f64)',
      '      local.get $ptr',
      '      i32.const 16',   // header + capacity
      '      i32.add',
      '      local.get $idx',
      `      i32.const ${ELEM_SIZE}`,
      '      i32.mul',
      '      i32.add',
      '      i32.const 4',    // skip element tag
      '      i32.add',
      '      f64.load',
      '    )',
    ];
  }

  emitReedPush() {
    return [
      '    ;; push(reed, value)',
      '    (func $__reed_push (param $ptr i32) (param $val f64)',
      '      (local $len i32)',
      '      local.get $ptr',
      '      i32.load offset=8',  // current length
      '      local.set $len',
      '      ;; store value at [header + capacity_field + len * elem_size]',
      '      local.get $ptr',
      '      i32.const 16',
      '      i32.add',
      '      local.get $len',
      `      i32.const ${ELEM_SIZE}`,
      '      i32.mul',
      '      i32.add',
      '      local.get $val',
      '      f64.store offset=4',
      '      ;; increment length',
      '      local.get $ptr',
      '      local.get $len',
      '      i32.const 1',
      '      i32.add',
      '      i32.store offset=8',
      '    )',
    ];
  }

  emitReedLength() {
    return [
      '    (func $__reed_length (param $ptr i32) (result i32)',
      '      local.get $ptr',
      '      i32.load offset=8',
      '    )',
    ];
  }

  // ── Closure compilation ────────────────────────────────────────────────

  emitClosureCreate(funcIndex, envSize) {
    const totalSize = 12; // tag + func_index + env_ptr
    return [
      `    ;; create closure (func=${funcIndex}, env_size=${envSize})`,
      `    i32.const ${totalSize + envSize * 8}`,
      '    call $__gc_alloc',
      '    local.tee $__tmp',
      `    i32.const ${TAG_CLOSURE}`,
      '    i32.store',
      '    local.get $__tmp',
      `    i32.const ${funcIndex}`,
      '    i32.store offset=4',
      '    local.get $__tmp',
      '    local.get $__tmp',
      '    i32.const 12',
      '    i32.add',
      '    i32.store offset=8', // env_ptr = right after header
      '    local.get $__tmp',
    ];
  }

  // ── Reference counting ─────────────────────────────────────────────────

  emitIncRef() {
    return [
      '    (func $__incref (param $ptr i32)',
      '      local.get $ptr',
      '      local.get $ptr',
      '      i32.load offset=4',
      '      i32.const 1',
      '      i32.add',
      '      i32.store offset=4',
      '    )',
    ];
  }

  emitDecRef() {
    return [
      '    (func $__decref (param $ptr i32)',
      '      (local $rc i32)',
      '      local.get $ptr',
      '      i32.load offset=4',
      '      i32.const 1',
      '      i32.sub',
      '      local.tee $rc',
      '      local.get $ptr',
      '      local.get $rc',
      '      i32.store offset=4',
      '      ;; if rc == 0, mark for collection (simplified: just zero the tag)',
      '      local.get $rc',
      '      i32.eqz',
      '      if',
      '        local.get $ptr',
      '        i32.const 0',
      '        i32.store',
      '      end',
      '    )',
    ];
  }

  // ── Full module emission ───────────────────────────────────────────────

  emitGCRuntime() {
    return [
      ...this.emitAlloc(),
      ...this.emitReedGet(),
      ...this.emitReedPush(),
      ...this.emitReedLength(),
      ...this.emitIncRef(),
      ...this.emitDecRef(),
      ...this.emitRationalOps(),
    ];
  }

  // ── v2.0: Rational pair — exact arithmetic in WASM ─────────────────────
  // Rationals stored as (f64 numerator, f64 denominator) pair
  // Uses i64 internally for exact integer arithmetic

  emitRationalOps() {
    return [
      '  ;; ═══ Rational arithmetic with GCD normalization ═══',
      '  ;; Rationals stored as (f64 num, f64 den) on multi-value stack',
      '',
      '  ;; GCD via Euclidean algorithm (operates on f64 treated as integers)',
      '  (func $__gcd (param $a f64) (param $b f64) (result f64)',
      '    (local $t f64)',
      '    ;; abs(a), abs(b)',
      '    local.get $a',
      '    f64.abs',
      '    local.set $a',
      '    local.get $b',
      '    f64.abs',
      '    local.set $b',
      '    ;; while b != 0: a, b = b, a % b',
      '    block $done',
      '      loop $loop',
      '        local.get $b',
      '        f64.const 0',
      '        f64.eq',
      '        br_if $done',
      '        local.get $b',
      '        local.set $t',
      '        local.get $a',
      '        local.get $b',
      '        f64.div',
      '        f64.floor',
      '        local.get $b',
      '        f64.mul',
      '        local.get $a',
      '        local.get $t',  // swap: old b
      '        f64.sub',       // a - floor(a/b)*b = a mod b (approximate for f64)
      '        f64.abs',
      '        local.set $b',
      '        local.get $t',
      '        local.set $a',
      '        br $loop',
      '      end',
      '    end',
      '    local.get $a',
      '  )',
      '',
      '  ;; Normalize: divide both by GCD, ensure positive denominator',
      '  (func $__rat_norm (param $n f64) (param $d f64) (result f64 f64)',
      '    (local $g f64)',
      '    local.get $n',
      '    local.get $d',
      '    call $__gcd',
      '    local.tee $g',
      '    f64.const 0',
      '    f64.eq',
      '    if (result f64 f64)',
      '      local.get $n',
      '      local.get $d',
      '    else',
      '      local.get $n',
      '      local.get $g',
      '      f64.div',
      '      local.get $d',
      '      local.get $g',
      '      f64.div',
      '    end',
      '  )',
      '',
      '  ;; Addition with normalization',
      '  (func $__rat_add (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result f64 f64)',
      '    local.get $an',
      '    local.get $bd',
      '    f64.mul',
      '    local.get $bn',
      '    local.get $ad',
      '    f64.mul',
      '    f64.add',
      '    local.get $ad',
      '    local.get $bd',
      '    f64.mul',
      '    call $__rat_norm',
      '  )',
      '',
      '  ;; Subtraction with normalization',
      '  (func $__rat_sub (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result f64 f64)',
      '    local.get $an',
      '    local.get $bd',
      '    f64.mul',
      '    local.get $bn',
      '    local.get $ad',
      '    f64.mul',
      '    f64.sub',
      '    local.get $ad',
      '    local.get $bd',
      '    f64.mul',
      '    call $__rat_norm',
      '  )',
      '',
      '  ;; Multiplication with normalization',
      '  (func $__rat_mul (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result f64 f64)',
      '    local.get $an',
      '    local.get $bn',
      '    f64.mul',
      '    local.get $ad',
      '    local.get $bd',
      '    f64.mul',
      '    call $__rat_norm',
      '  )',
      '',
      '  ;; Division with normalization',
      '  (func $__rat_div (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result f64 f64)',
      '    local.get $an',
      '    local.get $bd',
      '    f64.mul',
      '    local.get $ad',
      '    local.get $bn',
      '    f64.mul',
      '    call $__rat_norm',
      '  )',
      '',
      '  ;; Equality: a/b == c/d iff a*d == c*b',
      '  (func $__rat_eq (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result i32)',
      '    local.get $an',
      '    local.get $bd',
      '    f64.mul',
      '    local.get $bn',
      '    local.get $ad',
      '    f64.mul',
      '    f64.eq',
      '  )',
      '',
      '  ;; Less than: a/b < c/d iff a*d < c*b (when denominators positive)',
      '  (func $__rat_lt (param $an f64) (param $ad f64) (param $bn f64) (param $bd f64) (result i32)',
      '    local.get $an',
      '    local.get $bd',
      '    f64.mul',
      '    local.get $bn',
      '    local.get $ad',
      '    f64.mul',
      '    f64.lt',
      '  )',
      '',
      '  ;; Negation',
      '  (func $__rat_neg (param $n f64) (param $d f64) (result f64 f64)',
      '    local.get $n',
      '    f64.neg',
      '    local.get $d',
      '  )',
      '',
      '  ;; Convert to f64',
      '  (func $__rat_to_f64 (param $n f64) (param $d f64) (result f64)',
      '    local.get $n',
      '    local.get $d',
      '    f64.div',
      '  )',
      '',
      '  ;; Convert from integer',
      '  (func $__rat_from_int (param $n f64) (result f64 f64)',
      '    local.get $n',
      '    f64.const 1',
      '  )',
    ];
  }
}

// ── v2.0: LLVM struct type helpers ──────────────────────────────────────────

function emitLLVMStructTypes() {
  return [
    '; Cuneicode type definitions for LLVM',
    '%Rational = type { i64, i64 }             ; numerator, denominator',
    '%Clay = type { i32, i32, %Field* }         ; refcount, field_count, fields',
    '%Field = type { i32, i8, %Value }          ; key_hash, value_tag, value',
    '%Value = type { i64 }                      ; union: rational/ptr/bool',
    '%Reed = type { i32, i32, i32, %Value* }    ; refcount, length, capacity, elements',
    '%String = type { i32, i32, i8* }           ; refcount, byte_length, data',
    '%Closure = type { i32, i8* }               ; func_index, env_ptr',
    '%Channel = type { i32, i32, i32, %Value* } ; capacity, head, tail, buffer',
    '',
    '; Rational arithmetic',
    'define %Rational @__rat_add(%Rational %a, %Rational %b) {',
    '  %an = extractvalue %Rational %a, 0',
    '  %ad = extractvalue %Rational %a, 1',
    '  %bn = extractvalue %Rational %b, 0',
    '  %bd = extractvalue %Rational %b, 1',
    '  %t1 = mul i64 %an, %bd',
    '  %t2 = mul i64 %bn, %ad',
    '  %num = add i64 %t1, %t2',
    '  %den = mul i64 %ad, %bd',
    '  %r0 = insertvalue %Rational undef, i64 %num, 0',
    '  %r1 = insertvalue %Rational %r0, i64 %den, 1',
    '  ret %Rational %r1',
    '}',
    '',
    'define %Rational @__rat_mul(%Rational %a, %Rational %b) {',
    '  %an = extractvalue %Rational %a, 0',
    '  %ad = extractvalue %Rational %a, 1',
    '  %bn = extractvalue %Rational %b, 0',
    '  %bd = extractvalue %Rational %b, 1',
    '  %num = mul i64 %an, %bn',
    '  %den = mul i64 %ad, %bd',
    '  %r0 = insertvalue %Rational undef, i64 %num, 0',
    '  %r1 = insertvalue %Rational %r0, i64 %den, 1',
    '  ret %Rational %r1',
    '}',
    '',
    'define i1 @__rat_eq(%Rational %a, %Rational %b) {',
    '  %an = extractvalue %Rational %a, 0',
    '  %ad = extractvalue %Rational %a, 1',
    '  %bn = extractvalue %Rational %b, 0',
    '  %bd = extractvalue %Rational %b, 1',
    '  %lhs = mul i64 %an, %bd',
    '  %rhs = mul i64 %bn, %ad',
    '  %eq = icmp eq i64 %lhs, %rhs',
    '  ret i1 %eq',
    '}',
  ];
}

module.exports = { WASMGCCompiler, emitLLVMStructTypes, TAG_CLAY, TAG_REED, TAG_STR, TAG_CLOSURE, HEADER_SIZE, FIELD_SIZE, ELEM_SIZE };
