'use strict';

/**
 * Cuneicode Debugger — v1.2
 *
 * Provides step-through debugging with breakpoints, stack inspection,
 * variable watch, and expression evaluation at breakpoints.
 *
 * Usage:
 *   cune debug <file.cune>     Start debugger
 *
 * Commands at breakpoint:
 *   n / next       Step to next statement
 *   s / step       Step into function call
 *   c / continue   Continue to next breakpoint
 *   b <line>       Set breakpoint at line
 *   rb <line>      Remove breakpoint
 *   bl             List breakpoints
 *   p <expr>       Print expression value
 *   vars           Show all variables in current scope
 *   stack          Show call stack
 *   where          Show current position in source
 *   q / quit       Exit debugger
 */

const readline = require('readline');
const { lex, Parser, Evaluator, Env, ShatterSignal, SACRED, DINGIR } = require('./index');
const { registerStdlib } = require('./stdlib');

class Debugger {
  constructor(source, filePath) {
    this.source = source;
    this.filePath = filePath;
    this.lines = source.split('\n');
    this.breakpoints = new Set();
    this.stepping = false;      // true = break at every statement
    this.stepInto = false;      // true = break on function entry
    this.callStack = [];        // [{name, line, env}]
    this.currentLine = 1;
    this.currentEnv = null;
    this.paused = false;
    this.evaluator = null;
    this.rl = null;
  }

  async run() {
    this.rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const prompt = (q) => new Promise(resolve => this.rl.question(q, resolve));

    console.log(`\x1b[36m𒀭 Cuneicode Debugger\x1b[0m — ${this.filePath || 'source'}`);
    console.log(`  ${this.lines.length} lines. Type 'help' for commands.`);
    console.log();

    // Parse
    let ast;
    try {
      const tokens = lex(this.source);
      ast = new Parser(tokens).parse();
    } catch (e) {
      console.error(`\x1b[31mParse error:\x1b[0m ${e.message}`);
      this.rl.close();
      return;
    }

    // Create evaluator with debug hooks
    const self = this;
    this.evaluator = new Evaluator({
      maxSteps: 10000000,
      onInscribe: (line) => console.log(`  \x1b[33m→\x1b[0m ${line}`),
      debugHook: async (node, env) => {
        self.currentEnv = env;
        const line = node.line || self._findNodeLine(node);
        self.currentLine = line;

        // Check if we should break
        const shouldBreak = self.stepping ||
          self.breakpoints.has(line) ||
          (self.stepInto && node.type === 'Chisel');

        if (shouldBreak) {
          self.stepping = false;
          self.stepInto = false;
          await self._breakpointPrompt(line, env, prompt);
        }
      }
    });

    // Register stdlib
    const global = new Env();
    global.define('Sacred', SACRED, true);
    global.define('Dingir', DINGIR, true);
    registerStdlib(global);
    this.evaluator.registerBuiltins(global);

    // Set initial breakpoint at line 1 to stop at start
    this.stepping = true;

    // Run
    try {
      this.evaluator.execBlock(ast.body, global);
      console.log('\n\x1b[32mProgram completed.\x1b[0m');
    } catch (e) {
      if (e instanceof ShatterSignal) {
        console.error(`\n\x1b[31mShatter:\x1b[0m ${e.value}`);
      } else if (e.message !== 'debugger-quit') {
        console.error(`\n\x1b[31mError:\x1b[0m ${e.message}`);
      }
    }

    this.rl.close();
  }

  async _breakpointPrompt(line, env, prompt) {
    this._showContext(line);

    while (true) {
      const input = await prompt('\x1b[36mdbg>\x1b[0m ');
      const [cmd, ...args] = input.trim().split(/\s+/);

      switch (cmd) {
        case 'n': case 'next':
          this.stepping = true;
          return;

        case 's': case 'step':
          this.stepInto = true;
          this.stepping = true;
          return;

        case 'c': case 'continue':
          return;

        case 'b': {
          const ln = parseInt(args[0]);
          if (isNaN(ln) || ln < 1 || ln > this.lines.length) {
            console.log(`  Invalid line number. Range: 1-${this.lines.length}`);
          } else {
            this.breakpoints.add(ln);
            console.log(`  Breakpoint set at line ${ln}`);
          }
          break;
        }

        case 'rb': {
          const ln = parseInt(args[0]);
          if (this.breakpoints.delete(ln)) console.log(`  Breakpoint removed at line ${ln}`);
          else console.log(`  No breakpoint at line ${ln}`);
          break;
        }

        case 'bl':
          if (this.breakpoints.size === 0) console.log('  No breakpoints set.');
          else console.log(`  Breakpoints: ${[...this.breakpoints].sort((a,b)=>a-b).join(', ')}`);
          break;

        case 'p': case 'print': {
          const expr = args.join(' ');
          if (!expr) { console.log('  Usage: p <expression>'); break; }
          try {
            const tokens = lex(expr);
            const parser = new Parser(tokens);
            const node = parser.parse();
            const result = this.evaluator.eval(node.body[0], env);
            console.log(`  = ${this.evaluator.stringify(result)}`);
          } catch (e) {
            console.log(`  \x1b[31mError:\x1b[0m ${e.message}`);
          }
          break;
        }

        case 'vars': {
          this._showVars(env);
          break;
        }

        case 'stack': {
          this._showStack();
          break;
        }

        case 'where':
          this._showContext(line);
          break;

        case 'q': case 'quit':
          throw new Error('debugger-quit');

        case 'help':
          console.log('  \x1b[1mCommands:\x1b[0m');
          console.log('  n/next      Step to next statement');
          console.log('  s/step      Step into function call');
          console.log('  c/continue  Continue to next breakpoint');
          console.log('  b <line>    Set breakpoint');
          console.log('  rb <line>   Remove breakpoint');
          console.log('  bl          List breakpoints');
          console.log('  p <expr>    Evaluate and print expression');
          console.log('  vars        Show variables in scope');
          console.log('  stack       Show call stack');
          console.log('  where       Show current position');
          console.log('  q/quit      Exit debugger');
          break;

        default:
          if (cmd) console.log(`  Unknown command: ${cmd}. Type 'help'.`);
      }
    }
  }

  _showContext(line) {
    const start = Math.max(1, line - 3);
    const end = Math.min(this.lines.length, line + 3);
    console.log();
    for (let i = start; i <= end; i++) {
      const bp = this.breakpoints.has(i) ? '\x1b[31m●\x1b[0m' : ' ';
      const arrow = i === line ? '\x1b[33m→\x1b[0m' : ' ';
      const num = String(i).padStart(4);
      const content = this.lines[i - 1] || '';
      console.log(`${bp}${arrow} ${num} │ ${content}`);
    }
    console.log();
  }

  _showVars(env) {
    if (!env || !env.vars) { console.log('  No variables in scope.'); return; }
    const entries = Object.entries(env.vars);
    if (entries.length === 0) { console.log('  No variables in scope.'); return; }
    for (const [name, val] of entries) {
      if (name === 'Sacred' || name === 'Dingir' || name === 'Sephiroth') continue;
      if (name.startsWith('__')) continue;
      let display;
      if (val && val.__chisel) display = `\x1b[36mchisel\x1b[0m(${(val.params || []).join(', ')})`;
      else if (val && val.__builtin) display = '\x1b[36m[builtin]\x1b[0m';
      else if (typeof val === 'string') display = `"${val.length > 40 ? val.slice(0, 40) + '...' : val}"`;
      else display = this.evaluator ? this.evaluator.stringify(val) : String(val);
      console.log(`  ${name.padEnd(20)} = ${display}`);
    }
  }

  _showStack() {
    if (this.callStack.length === 0) {
      console.log('  <top-level> at line ' + this.currentLine);
      return;
    }
    for (let i = this.callStack.length - 1; i >= 0; i--) {
      const frame = this.callStack[i];
      console.log(`  ${i === this.callStack.length - 1 ? '→' : ' '} ${frame.name || '<anonymous>'} at line ${frame.line}`);
    }
  }

  _findNodeLine(node) {
    if (node.line) return node.line;
    // Search source for node content hints
    return this.currentLine;
  }
}

module.exports = { Debugger };
