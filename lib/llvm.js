'use strict';

/**
 * Cuneicode LLVM IR Emitter — v1.2
 *
 * Compiles numeric-heavy Cuneicode functions to LLVM IR text format (.ll).
 * The output can be compiled to native code via:
 *   llc output.ll -o output.s && gcc output.s -o output -lm
 *
 * Supported: numeric arithmetic, chisel (as LLVM functions), when/else,
 * cycle (range), whilst, give, local variables, function calls.
 *
 * Usage:
 *   cune llvm <file.cune>           Print LLVM IR to stdout
 *   cune llvm --write <file.cune>   Write <file>.ll
 */

const { N } = require('./ast');

class LLVMCompiler {
  constructor() {
    this.functions = [];
    this.declarations = [];
    this.labelCounter = 0;
    this.regCounter = 0;
    this.locals = new Map();
    this.errors = [];
  }

  _label() { return `L${this.labelCounter++}`; }
  _reg() { return `%r${this.regCounter++}`; }

  compile(ast) {
    this.functions = [];
    this.declarations = [];

    // Standard declarations
    this.declarations.push('declare double @llvm.pow.f64(double, double)');
    this.declarations.push('declare double @llvm.sqrt.f64(double)');
    this.declarations.push('declare double @llvm.sin.f64(double)');
    this.declarations.push('declare double @llvm.cos.f64(double)');
    this.declarations.push('declare double @llvm.fabs.f64(double)');
    this.declarations.push('declare double @llvm.floor.f64(double)');
    this.declarations.push('declare double @llvm.ceil.f64(double)');
    this.declarations.push('declare i32 @printf(i8*, ...)');
    this.declarations.push('@.fmt_float = private constant [5 x i8] c"%f\\0A\\00"');
    this.declarations.push('@.fmt_int = private constant [4 x i8] c"%d\\0A\\00"');

    for (const node of ast.body || []) {
      if (node.type === N.CHISEL && node.name) {
        this._compileChisel(node);
      }
    }

    return this._emit();
  }

  _compileChisel(node) {
    this.regCounter = 0;
    this.locals = new Map();
    const lines = [];

    // Parameters
    const params = [];
    for (const p of node.params || []) {
      const clean = p.startsWith('...') ? p.slice(3) : p;
      const reg = `%${this._sanitize(clean)}`;
      this.locals.set(clean, { reg, isParam: true });
      params.push(`double ${reg}`);
    }

    const funcName = this._sanitize(node.name);
    lines.push(`define double @${funcName}(${params.join(', ')}) {`);
    lines.push('entry:');

    // Allocate param copies (LLVM SSA requires alloca for mutable locals)
    for (const p of node.params || []) {
      const clean = p.startsWith('...') ? p.slice(3) : p;
      const alloca = this._reg();
      lines.push(`  ${alloca} = alloca double`);
      lines.push(`  store double %${this._sanitize(clean)}, double* ${alloca}`);
      this.locals.set(clean, { reg: alloca, isAlloca: true });
    }

    this._compileBlock(node.body, lines);

    // Default return
    lines.push('  ret double 0.0');
    lines.push('}');

    this.functions.push(lines.join('\n'));
  }

  _compileBlock(block, lines) {
    const stmts = block.body || (Array.isArray(block) ? block : [block]);
    for (const stmt of stmts) {
      this._compileStmt(stmt, lines);
    }
  }

  _compileStmt(node, lines) {
    if (!node) return;

    switch (node.type) {
      case N.GIVE: {
        const val = this._compileExpr(node.value, lines);
        lines.push(`  ret double ${val}`);
        break;
      }

      case N.MARK:
      case N.SEAL:
      case N.FROZEN: {
        const alloca = this._reg();
        lines.push(`  ${alloca} = alloca double`);
        const val = this._compileExpr(node.value, lines);
        lines.push(`  store double ${val}, double* ${alloca}`);
        this.locals.set(node.name, { reg: alloca, isAlloca: true });
        break;
      }

      case N.ASSIGN: {
        if (typeof node.name === 'string') {
          const info = this.locals.get(node.name);
          if (info && info.isAlloca) {
            const val = this._compileExpr(node.value, lines);
            lines.push(`  store double ${val}, double* ${info.reg}`);
          }
        }
        break;
      }

      case N.WHEN: {
        const cond = this._compileExpr(node.cond, lines);
        const condI = this._reg();
        lines.push(`  ${condI} = fcmp one double ${cond}, 0.0`);
        const thenL = this._label(), elseL = this._label(), mergeL = this._label();
        lines.push(`  br i1 ${condI}, label %${thenL}, label %${node.elseBody ? elseL : mergeL}`);
        lines.push(`${thenL}:`);
        this._compileBlock(node.body, lines);
        lines.push(`  br label %${mergeL}`);
        if (node.elseBody) {
          lines.push(`${elseL}:`);
          this._compileBlock(node.elseBody, lines);
          lines.push(`  br label %${mergeL}`);
        }
        lines.push(`${mergeL}:`);
        break;
      }

      case N.CYCLE_RANGE: {
        // Alloca loop variable
        const alloca = this._reg();
        lines.push(`  ${alloca} = alloca double`);
        const startVal = this._compileExpr(node.start, lines);
        lines.push(`  store double ${startVal}, double* ${alloca}`);
        this.locals.set(node.varName, { reg: alloca, isAlloca: true });
        const endVal = this._compileExpr(node.end, lines);
        const endAlloca = this._reg();
        lines.push(`  ${endAlloca} = alloca double`);
        lines.push(`  store double ${endVal}, double* ${endAlloca}`);

        const condL = this._label(), bodyL = this._label(), incL = this._label(), exitL = this._label();
        lines.push(`  br label %${condL}`);
        lines.push(`${condL}:`);
        const curVal = this._reg();
        lines.push(`  ${curVal} = load double, double* ${alloca}`);
        const endLoad = this._reg();
        lines.push(`  ${endLoad} = load double, double* ${endAlloca}`);
        const cmpR = this._reg();
        lines.push(`  ${cmpR} = fcmp ole double ${curVal}, ${endLoad}`);
        lines.push(`  br i1 ${cmpR}, label %${bodyL}, label %${exitL}`);
        lines.push(`${bodyL}:`);
        this._compileBlock(node.body, lines);
        lines.push(`  br label %${incL}`);
        lines.push(`${incL}:`);
        const loadInc = this._reg();
        lines.push(`  ${loadInc} = load double, double* ${alloca}`);
        const addR = this._reg();
        lines.push(`  ${addR} = fadd double ${loadInc}, 1.0`);
        lines.push(`  store double ${addR}, double* ${alloca}`);
        lines.push(`  br label %${condL}`);
        lines.push(`${exitL}:`);
        break;
      }

      case N.WHILST: {
        const condL = this._label(), bodyL = this._label(), exitL = this._label();
        lines.push(`  br label %${condL}`);
        lines.push(`${condL}:`);
        const cond = this._compileExpr(node.condition, lines);
        const condI = this._reg();
        lines.push(`  ${condI} = fcmp one double ${cond}, 0.0`);
        lines.push(`  br i1 ${condI}, label %${bodyL}, label %${exitL}`);
        lines.push(`${bodyL}:`);
        this._compileBlock(node.body, lines);
        lines.push(`  br label %${condL}`);
        lines.push(`${exitL}:`);
        break;
      }

      default:
        try {
          this._compileExpr(node, lines); // discard
        } catch (_) {
          this.errors.push(`Unsupported LLVM stmt: ${node.type}`);
        }
    }
  }

  _compileExpr(node, lines) {
    if (!node) return '0.0';

    switch (node.type) {
      case N.NUM_LIT:
        return `${parseFloat(node.value || '0').toFixed(6)}`;

      case N.BOOL_LIT:
        return node.value ? '1.0' : '0.0';

      case N.NONE_LIT:
        return '0.0';

      case N.IDENT: {
        const info = this.locals.get(node.name);
        if (info && info.isAlloca) {
          const r = this._reg();
          lines.push(`  ${r} = load double, double* ${info.reg}`);
          return r;
        }
        if (info) return info.reg;
        return '0.0';
      }

      case N.BINARY: {
        const l = this._compileExpr(node.left, lines);
        const r = this._compileExpr(node.right, lines);
        const res = this._reg();
        const ops = {
          '+': 'fadd', '-': 'fsub', '*': 'fmul', '/': 'fdiv',
        };
        if (ops[node.op]) {
          lines.push(`  ${res} = ${ops[node.op]} double ${l}, ${r}`);
          return res;
        }
        if (node.op === '%') {
          lines.push(`  ${res} = frem double ${l}, ${r}`);
          return res;
        }
        if (node.op === '**') {
          lines.push(`  ${res} = call double @llvm.pow.f64(double ${l}, double ${r})`);
          return res;
        }
        // Comparisons
        const cmpOps = { '<': 'olt', '>': 'ogt', '<=': 'ole', '>=': 'oge', '==': 'oeq', '!=': 'one' };
        if (cmpOps[node.op]) {
          const cmpR = this._reg();
          lines.push(`  ${cmpR} = fcmp ${cmpOps[node.op]} double ${l}, ${r}`);
          lines.push(`  ${res} = uitofp i1 ${cmpR} to double`);
          return res;
        }
        return '0.0';
      }

      case N.UNARY: {
        const operand = this._compileExpr(node.operand, lines);
        const res = this._reg();
        if (node.op === '-') {
          lines.push(`  ${res} = fneg double ${operand}`);
          return res;
        }
        if (node.op === 'not') {
          const cmpR = this._reg();
          lines.push(`  ${cmpR} = fcmp oeq double ${operand}, 0.0`);
          lines.push(`  ${res} = uitofp i1 ${cmpR} to double`);
          return res;
        }
        return operand;
      }

      case N.CALL: {
        const args = (node.args || []).map(a => this._compileExpr(a, lines));
        const res = this._reg();
        if (node.callee && node.callee.name) {
          const name = this._sanitize(node.callee.name);
          // Check for intrinsics
          const intrinsics = { sqrt: 'llvm.sqrt.f64', sin: 'llvm.sin.f64', cos: 'llvm.cos.f64', abs: 'llvm.fabs.f64', floor: 'llvm.floor.f64', ceil: 'llvm.ceil.f64' };
          const intrin = intrinsics[node.callee.name];
          if (intrin) {
            lines.push(`  ${res} = call double @${intrin}(double ${args[0]})`);
          } else {
            const argStr = args.map(a => `double ${a}`).join(', ');
            lines.push(`  ${res} = call double @${name}(${argStr})`);
          }
          return res;
        }
        return '0.0';
      }

      default:
        this.errors.push(`Unsupported LLVM expr: ${node.type}`);
        return '0.0';
    }
  }

  _sanitize(name) {
    return name.replace(/\?/g, '_q').replace(/!/g, '_b').replace(/\./g, '_d');
  }

  _emit() {
    const parts = [
      '; Cuneicode LLVM IR — generated by cune llvm',
      `; Target: ${process.platform}-${process.arch}`,
      '',
      ...this.declarations,
      '',
      ...this.functions,
    ];
    return parts.join('\n') + '\n';
  }
}

function compileToLLVM(source) {
  const { lex } = require('./lexer');
  const { Parser } = require('./parser');
  const tokens = lex(source);
  const ast = new Parser(tokens).parse();
  const compiler = new LLVMCompiler();
  const ir = compiler.compile(ast);
  return { ir, errors: compiler.errors };
}

module.exports = { LLVMCompiler, compileToLLVM };
