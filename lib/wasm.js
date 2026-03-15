'use strict';

/**
 * Cuneicode WASM Compiler — v1.2
 *
 * Compiles a subset of Cuneicode AST to WebAssembly Text format (WAT).
 * The WAT can then be assembled to .wasm via wat2wasm (from WABT).
 *
 * Supported: numeric arithmetic, chisel declarations (as WASM functions),
 * when/else, cycle (range), give, local variables.
 *
 * Not supported (falls back to error): strings, clay, channels, quantum.
 *
 * Usage:
 *   cune wasm <file.cune>           Print WAT to stdout
 *   cune wasm --write <file.cune>   Write <file>.wat
 */

const { N } = require('./ast');
const fs = require('fs');

class WASMCompiler {
  constructor() {
    this.functions = [];
    this.exports = [];
    this.localCounter = 0;
    this.locals = new Map(); // name → local index
    this.errors = [];
  }

  compile(ast) {
    this.functions = [];
    this.exports = [];

    for (const node of ast.body || []) {
      if (node.type === N.CHISEL && node.name) {
        this._compileChisel(node);
      }
    }

    return this._emit();
  }

  _compileChisel(node) {
    this.localCounter = 0;
    this.locals = new Map();

    const params = [];
    for (const p of node.params || []) {
      const clean = p.startsWith('...') ? p.slice(3) : p;
      this.locals.set(clean, this.localCounter);
      params.push(`(param $${this._sanitize(clean)} f64)`);
      this.localCounter++;
    }

    const bodyLines = [];
    const extraLocals = [];

    this._compileBlock(node.body, bodyLines, extraLocals);

    const localDecls = extraLocals.map(l => `    (local $${l} f64)`).join('\n');
    const body = bodyLines.join('\n');

    const funcName = this._sanitize(node.name);
    this.functions.push(
      `  (func $${funcName} ${params.join(' ')} (result f64)\n${localDecls}\n${body}\n    f64.const 0\n  )`
    );
    this.exports.push(`  (export "${node.name}" (func $${funcName}))`);
  }

  _compileBlock(block, lines, extraLocals) {
    const stmts = block.body || (Array.isArray(block) ? block : [block]);
    for (const stmt of stmts) {
      this._compileStmt(stmt, lines, extraLocals);
    }
  }

  _compileStmt(node, lines, extraLocals) {
    if (!node) return;

    switch (node.type) {
      case N.GIVE: {
        this._compileExpr(node.value, lines);
        lines.push('    return');
        break;
      }

      case N.MARK:
      case N.SEAL:
      case N.FROZEN: {
        if (!this.locals.has(node.name)) {
          this.locals.set(node.name, this.localCounter++);
          extraLocals.push(this._sanitize(node.name));
        }
        this._compileExpr(node.value, lines);
        lines.push(`    local.set $${this._sanitize(node.name)}`);
        break;
      }

      case N.ASSIGN: {
        if (typeof node.name === 'string') {
          this._compileExpr(node.value, lines);
          lines.push(`    local.set $${this._sanitize(node.name)}`);
        }
        break;
      }

      case N.WHEN: {
        this._compileExpr(node.cond, lines);
        lines.push('    i32.trunc_f64_s');
        lines.push('    if');
        this._compileBlock(node.body, lines, extraLocals);
        if (node.elseBody) {
          lines.push('    else');
          this._compileBlock(node.elseBody, lines, extraLocals);
        }
        lines.push('    end');
        break;
      }

      case N.CYCLE_RANGE: {
        const vn = this._sanitize(node.varName);
        if (!this.locals.has(node.varName)) {
          this.locals.set(node.varName, this.localCounter++);
          extraLocals.push(vn);
        }
        // Initialize loop variable
        this._compileExpr(node.start, lines);
        lines.push(`    local.set $${vn}`);
        // Compile end bound to a temp
        const endVar = `_end_${vn}`;
        if (!this.locals.has(endVar)) {
          this.locals.set(endVar, this.localCounter++);
          extraLocals.push(endVar);
        }
        this._compileExpr(node.end, lines);
        lines.push(`    local.set $${endVar}`);
        // Loop
        lines.push('    block $break');
        lines.push('    loop $loop');
        // Condition: var <= end
        lines.push(`    local.get $${vn}`);
        lines.push(`    local.get $${endVar}`);
        lines.push('    f64.gt');
        lines.push('    br_if $break');
        // Body
        this._compileBlock(node.body, lines, extraLocals);
        // Increment
        lines.push(`    local.get $${vn}`);
        lines.push('    f64.const 1');
        lines.push('    f64.add');
        lines.push(`    local.set $${vn}`);
        lines.push('    br $loop');
        lines.push('    end');
        lines.push('    end');
        break;
      }

      case N.WHILST: {
        lines.push('    block $break');
        lines.push('    loop $loop');
        this._compileExpr(node.condition, lines);
        lines.push('    i32.trunc_f64_s');
        lines.push('    i32.eqz');
        lines.push('    br_if $break');
        this._compileBlock(node.body, lines, extraLocals);
        lines.push('    br $loop');
        lines.push('    end');
        lines.push('    end');
        break;
      }

      default:
        // Try as expression (discard result)
        try {
          this._compileExpr(node, lines);
          lines.push('    drop');
        } catch (e) {
          this.errors.push(`Unsupported WASM node: ${node.type}`);
        }
    }
  }

  _compileExpr(node, lines) {
    if (!node) { lines.push('    f64.const 0'); return; }

    switch (node.type) {
      case N.NUM_LIT: {
        const val = parseFloat(node.value || '0');
        lines.push(`    f64.const ${val}`);
        break;
      }

      case N.BOOL_LIT:
        lines.push(`    f64.const ${node.value ? 1 : 0}`);
        break;

      case N.NONE_LIT:
        lines.push('    f64.const 0');
        break;

      // v1.2: String literals — stored in WASM linear memory, return offset as f64
      case N.STR_LIT: {
        const str = node.value || '';
        const { offset } = this._addString(str);
        lines.push(`    f64.const ${offset}`);
        break;
      }

      // v1.2: Lambda/scribe as indirect function reference (stub — returns func index)
      case N.SCRIBE:
      case N.CHISEL: {
        // Anonymous functions can't be directly compiled to WASM without table indirection
        // Store as a closure ID for now
        const closureId = this._closures.length;
        this._closures.push(node);
        lines.push(`    f64.const ${closureId}`);
        this.errors.push(`Closure compiled as ID ${closureId} — indirect calls require WASM table`);
        break;
      }

      case N.IDENT:
        lines.push(`    local.get $${this._sanitize(node.name)}`);
        break;

      case N.BINARY: {
        this._compileExpr(node.left, lines);
        this._compileExpr(node.right, lines);
        const ops = {
          '+': 'f64.add', '-': 'f64.sub', '*': 'f64.mul', '/': 'f64.div',
          '%': 'f64.copysign', '**': null, // no native pow in WASM
          '<': 'f64.lt', '>': 'f64.gt', '<=': 'f64.le', '>=': 'f64.ge',
          '==': 'f64.eq', '!=': 'f64.ne',
        };
        const op = ops[node.op];
        if (op) {
          lines.push(`    ${op}`);
          // Comparison ops return i32, convert to f64
          if (['<','>','<=','>=','==','!='].includes(node.op)) {
            lines.push('    f64.convert_i32_u');
          }
        } else if (node.op === '**') {
          // Power — use a call to imported math.pow
          lines.push('    call $__pow');
        } else if (node.op === 'and') {
          lines.push('    f64.mul'); // both truthy = nonzero
        } else if (node.op === 'or') {
          lines.push('    f64.add'); // either truthy
        }
        break;
      }

      case N.UNARY:
        this._compileExpr(node.operand, lines);
        if (node.op === '-') lines.push('    f64.neg');
        else if (node.op === 'not') {
          lines.push('    f64.const 0');
          lines.push('    f64.eq');
          lines.push('    f64.convert_i32_u');
        }
        break;

      case N.CALL: {
        // Compile arguments
        for (const arg of node.args || []) {
          this._compileExpr(arg, lines);
        }
        // Call function
        if (node.callee && node.callee.name) {
          lines.push(`    call $${this._sanitize(node.callee.name)}`);
        }
        break;
      }

      case N.WHEN: {
        // Ternary: when as expression
        this._compileExpr(node.cond, lines);
        lines.push('    i32.trunc_f64_s');
        lines.push('    if (result f64)');
        if (node.body && node.body.body && node.body.body.length > 0) {
          const last = node.body.body[node.body.body.length - 1];
          this._compileExpr(last.value || last, lines);
        } else { lines.push('    f64.const 0'); }
        if (node.elseBody && node.elseBody.body && node.elseBody.body.length > 0) {
          lines.push('    else');
          const last = node.elseBody.body[node.elseBody.body.length - 1];
          this._compileExpr(last.value || last, lines);
        } else {
          lines.push('    else');
          lines.push('    f64.const 0');
        }
        lines.push('    end');
        break;
      }

      default:
        this.errors.push(`Unsupported WASM expr: ${node.type}`);
        lines.push('    f64.const 0');
    }
  }

  _sanitize(name) {
    return name.replace(/\?/g, '_q').replace(/!/g, '_b').replace(/\./g, '_d');
  }

  // v1.2: String support — strings stored in linear memory as (offset, length) pairs
  _addString(str) {
    if (this._stringTable.has(str)) return this._stringTable.get(str);
    const offset = this._memOffset;
    const encoded = Buffer.from(str, 'utf8');
    this._stringData.push({ offset, data: encoded, original: str });
    this._stringTable.set(str, { offset, length: encoded.length });
    this._memOffset += encoded.length + 1; // null-terminated
    return { offset, length: encoded.length };
  }

  compile(ast) {
    this.functions = [];
    this.exports = [];
    this._stringTable = new Map();
    this._stringData = [];
    this._memOffset = 1024;
    this._closures = [];
    this._tableEntries = []; // v1.2: Function table for indirect calls (closures)

    for (const node of ast.body || []) {
      if (node.type === N.CHISEL && node.name) {
        this._compileChisel(node);
      }
      // v1.2: Compile top-level lambdas/scribes to table entries
      if (node.type === N.MARK && node.value && (node.value.type === N.LAMBDA || node.value.type === N.CHISEL)) {
        const lambdaName = node.name || `__lambda_${this._closures.length}`;
        const lambdaNode = { ...node.value, name: lambdaName };
        this._compileChisel(lambdaNode);
        this._tableEntries.push(`$${this._sanitize(lambdaName)}`);
      }
    }

    return this._emit();
  }

  _emit() {
    const parts = ['(module'];

    parts.push('  (import "math" "pow" (func $__pow (param f64 f64) (result f64)))');
    parts.push('  (import "io" "print_str" (func $__print_str (param i32 i32)))');
    parts.push('  (import "io" "str_concat" (func $__str_concat (param i32 i32 i32 i32) (result i32)))');

    parts.push('  (memory (export "memory") 1)');

    // v1.2: Function table for indirect calls (closures, callbacks)
    if (this._tableEntries.length > 0) {
      parts.push(`  (table ${this._tableEntries.length} funcref)`);
      parts.push(`  (elem (i32.const 0) ${this._tableEntries.join(' ')})`);
      // Type signature for indirect calls — all closures take/return f64
      parts.push('  (type $closure_t (func (param f64) (result f64)))');
      // Helper: call closure by table index
      parts.push('  (func $__call_closure (export "__call_closure") (param $idx i32) (param $arg f64) (result f64)');
      parts.push('    local.get $arg');
      parts.push('    local.get $idx');
      parts.push('    call_indirect (type $closure_t)');
      parts.push('  )');
    }
    // String data segments
    for (const seg of this._stringData) {
      const hexBytes = Array.from(seg.data).map(b => '\\' + b.toString(16).padStart(2, '0')).join('');
      parts.push(`  (data (i32.const ${seg.offset}) "${hexBytes}\\00")`);
    }

    // Global for memory allocator bump pointer
    parts.push(`  (global $__heap_ptr (mut i32) (i32.const ${this._memOffset}))`);

    // Built-in: simple bump allocator
    parts.push('  (func $__alloc (param $size i32) (result i32)');
    parts.push('    (local $ptr i32)');
    parts.push('    global.get $__heap_ptr');
    parts.push('    local.set $ptr');
    parts.push('    global.get $__heap_ptr');
    parts.push('    local.get $size');
    parts.push('    i32.add');
    parts.push('    global.set $__heap_ptr');
    parts.push('    local.get $ptr');
    parts.push('  )');

    // Built-in: string length
    parts.push('  (func $__str_len (export "__str_len") (param $ptr i32) (result i32)');
    parts.push('    (local $len i32)');
    parts.push('    i32.const 0');
    parts.push('    local.set $len');
    parts.push('    block $break');
    parts.push('    loop $loop');
    parts.push('    local.get $ptr');
    parts.push('    local.get $len');
    parts.push('    i32.add');
    parts.push('    i32.load8_u');
    parts.push('    i32.eqz');
    parts.push('    br_if $break');
    parts.push('    local.get $len');
    parts.push('    i32.const 1');
    parts.push('    i32.add');
    parts.push('    local.set $len');
    parts.push('    br $loop');
    parts.push('    end');
    parts.push('    end');
    parts.push('    local.get $len');
    parts.push('  )');

    // Built-in: string equality
    parts.push('  (func $__str_eq (export "__str_eq") (param $a i32) (param $b i32) (result i32)');
    parts.push('    (local $i i32)');
    parts.push('    i32.const 0');
    parts.push('    local.set $i');
    parts.push('    block $break');
    parts.push('    loop $loop');
    parts.push('    local.get $a local.get $i i32.add i32.load8_u');
    parts.push('    local.get $b local.get $i i32.add i32.load8_u');
    parts.push('    i32.ne');
    parts.push('    br_if $break');
    parts.push('    local.get $a local.get $i i32.add i32.load8_u');
    parts.push('    i32.eqz');
    parts.push('    if (result i32) i32.const 1 return end');
    parts.push('    local.get $i i32.const 1 i32.add local.set $i');
    parts.push('    br $loop');
    parts.push('    end');
    parts.push('    end');
    parts.push('    i32.const 0');
    parts.push('  )');

    // User functions
    parts.push(...this.functions);

    // Exports
    parts.push(...this.exports);

    parts.push(')');
    return parts.join('\n') + '\n';
  }
}

function compileToWASM(source) {
  const { lex } = require('./lexer');
  const { Parser } = require('./parser');
  const tokens = lex(source);
  const ast = new Parser(tokens).parse();
  const compiler = new WASMCompiler();
  const wat = compiler.compile(ast);
  return { wat, errors: compiler.errors };
}

module.exports = { WASMCompiler, compileToWASM };
