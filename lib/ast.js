'use strict';

// AST Node Types — Cuneicode v1.0
const N = {
  PROGRAM:       'Program',
  TABLET:        'Tablet',
  MARK:          'Mark',
  SEAL:          'Seal',
  FROZEN:        'Frozen',
  ASSIGN:        'Assign',
  CHISEL:        'Chisel',
  LAMBDA:        'Lambda',
  GIVE:          'Give',
  INSCRIBE:      'Inscribe',
  READ:          'Read',
  WHEN:          'When',
  CYCLE_RANGE:   'CycleRange',
  CYCLE_IN:      'CycleIn',
  WHILST:        'Whilst',
  CARVE:         'Carve',
  FACE:          'Face',
  ATTEMPT:       'Attempt',
  BLOCK:         'Block',
  CALL:          'Call',
  BINARY:        'Binary',
  UNARY:         'Unary',
  MEMBER:        'Member',
  INDEX:         'Index',
  PIPE:          'Pipe',
  NUM_LIT:       'NumLit',
  STR_LIT:       'StrLit',
  BOOL_LIT:      'BoolLit',
  NONE_LIT:      'NoneLit',
  IDENT:         'Ident',
  INTERPOLATED:  'Interpolated',
  REED_LIT:      'ReedLit',
  CLAY_LIT:      'ClayLit',
  BREAK:         'Break',
  SKIP:          'Skip',
  SHATTER_THROW: 'ShatterThrow',
  RANGE:         'Range',
  FORM:          'Form',
  ENGRAVE:       'Engrave',
  OATH:          'Oath',
  SWEAR:         'Swear',
  SUMMON:        'Summon',
  GLYPH_UNWRAP:  'GlyphUnwrap',
  GLYPH_DEFAULT: 'GlyphDefault',
  // ── v1.0 additions ──
  SPREAD:        'Spread',
  DESTRUCT_REED: 'DestructReed',
  DESTRUCT_CLAY: 'DestructClay',
  TRIAL:         'Trial',
  YIELD:         'Yield',
  YIELD_FROM:    'YieldFrom',
  DEFER:         'Defer',
  EXPORT:        'Export',
  GATE_DECL:     'GateDecl',
  CIRCUIT_DECL:  'CircuitDecl',
  MEASURE_EXPR:  'MeasureExpr',
  // ── v1.2 additions — Concurrency ──
  ASYNC_CHISEL:  'AsyncChisel',   // async chisel name(params) { body }
  AWAIT_EXPR:    'AwaitExpr',     // await expr
  SPAWN:         'Spawn',         // spawn expr — launches coroutine
  CHANNEL:       'Channel',       // channel(capacity?) — creates channel
  SEND:          'Send',          // expr <~ expr — send value into channel
  RECEIVE:       'Receive',       // <~ expr — receive value from channel
  SELECT:        'Select',        // select { face ch1 => ..., face ch2 => ... }
  // ── v1.2 additions — Type System ──
  GENERIC_TYPE:  'GenericType',   // reed[num], clay[str, num], Result[T]
  TYPE_PARAM:    'TypeParam',     // [T] on chisel declarations
  // ── v1.2 additions — Documentation ──
  DOC_COMMENT:   'DocComment',    // --- doc string above declarations
};

module.exports = { N };
