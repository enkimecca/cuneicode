'use strict';

/**
 * Cuneicode Jupyter Kernel — v1.2
 *
 * Implements the Jupyter kernel protocol to enable Cuneicode cells in
 * Jupyter notebooks alongside Python cells.
 *
 * Installation:
 *   1. npm install -g cuneicode
 *   2. jupyter kernelspec install editors/jupyter --user
 *   3. Select "Cuneicode" kernel in Jupyter
 *
 * Architecture:
 *   Uses the Sandbox embedding API for evaluation. Each notebook gets
 *   a persistent sandbox that maintains state across cell executions.
 *
 * For use without ZMQ (simpler setup), this also provides a CLI mode:
 *   node editors/jupyter/kernel.js --cli
 *   (Reads JSON-encoded requests from stdin, writes JSON responses to stdout)
 */

const { Sandbox } = require('../../lib/embed');
const { Evaluator, Env, lex, Parser, SACRED, DINGIR } = require('../../lib/index');

// ── Persistent kernel state ──────────────────────────────────────────────

class CuneiKernel {
  constructor() {
    this.executionCount = 0;
    this.evaluator = new Evaluator({ maxSteps: 5000000 });
    this.globalEnv = new Env();
    this.globalEnv.define('Sacred', SACRED, true);
    this.globalEnv.define('Dingir', DINGIR, true);
    this.evaluator.registerBuiltins(this.globalEnv);

    // Register stdlib
    try {
      const { registerStdlib } = require('../../lib/stdlib');
      registerStdlib(this.globalEnv);
    } catch (_) {}
  }

  execute(code) {
    this.executionCount++;
    const output = [];
    const errors = [];

    this.evaluator.output = [];
    this.evaluator.steps = 0;
    this.evaluator.onInscribe = (line) => output.push(line);

    try {
      const tokens = lex(code);
      const ast = new Parser(tokens).parse();

      for (const stmt of ast.body) {
        this.evaluator.exec(stmt, this.globalEnv);
      }

      // Collect inscribe output
      output.push(...this.evaluator.output);

      return {
        status: 'ok',
        execution_count: this.executionCount,
        output: output.join('\n'),
        data: output.length > 0 ? {
          'text/plain': output.join('\n'),
        } : null,
      };
    } catch (e) {
      const msg = e.message || e.value || String(e);
      return {
        status: 'error',
        execution_count: this.executionCount,
        ename: e.dingir || 'ShatterError',
        evalue: msg,
        traceback: [msg],
      };
    }
  }

  complete(code, cursorPos) {
    // Extract the word at cursor position
    const before = code.slice(0, cursorPos);
    const match = before.match(/(\w+\.?\w*)$/);
    if (!match) return { matches: [], cursor_start: cursorPos, cursor_end: cursorPos };

    const partial = match[1];
    const start = cursorPos - partial.length;

    // Check for namespace.method completion
    const dotMatch = partial.match(/^(\w+)\.(\w*)$/);
    if (dotMatch) {
      const [, ns, methodPrefix] = dotMatch;
      const nsObj = this.globalEnv.vars[ns];
      if (nsObj && typeof nsObj === 'object') {
        const methods = Object.keys(nsObj).filter(k => k.startsWith(methodPrefix) && !k.startsWith('__'));
        return {
          matches: methods.map(m => `${ns}.${m}`),
          cursor_start: start,
          cursor_end: cursorPos,
        };
      }
    }

    // Complete from environment
    const allNames = Object.keys(this.globalEnv.vars).filter(k => !k.startsWith('__'));
    const keywords = [
      'mark', 'seal', 'frozen', 'chisel', 'give', 'inscribe', 'when', 'else',
      'cycle', 'whilst', 'carve', 'face', 'attempt', 'shatter', 'break', 'skip',
      'from', 'to', 'in', 'summon', 'engrave', 'async', 'await', 'spawn', 'select',
    ];
    const all = [...new Set([...allNames, ...keywords])];
    const matches = all.filter(n => n.startsWith(partial));

    return { matches, cursor_start: start, cursor_end: cursorPos };
  }

  inspect(code, cursorPos) {
    const before = code.slice(0, cursorPos);
    const match = before.match(/(\w+\.?\w*)$/);
    if (!match) return { found: false };

    const name = match[1];
    const val = this.globalEnv.vars[name];
    if (val === undefined) return { found: false };

    let text;
    if (val && val.__builtin) text = `[builtin function] ${name}`;
    else if (val && val.__chisel) text = `chisel ${name}(${(val.params || []).join(', ')})`;
    else if (typeof val === 'object' && !Array.isArray(val)) text = `[namespace] ${name} — ${Object.keys(val).filter(k => !k.startsWith('__')).join(', ')}`;
    else text = this.evaluator.stringify(val);

    return { found: true, data: { 'text/plain': text } };
  }

  isComplete(code) {
    // Check if code is syntactically complete
    let braces = 0;
    for (const ch of code) {
      if (ch === '{') braces++;
      if (ch === '}') braces--;
    }
    if (braces > 0) return { status: 'incomplete', indent: '    ' };
    try {
      lex(code);
      return { status: 'complete' };
    } catch (_) {
      return { status: 'invalid' };
    }
  }

  kernelInfo() {
    return {
      protocol_version: '5.3',
      implementation: 'cuneicode',
      implementation_version: '1.2.0',
      language_info: {
        name: 'cuneicode',
        version: '1.2.0',
        mimetype: 'text/x-cuneicode',
        file_extension: '.cune',
        pygments_lexer: 'text',
        codemirror_mode: 'cuneicode',
      },
      banner: '𒀭 Cuneicode v1.2.0 — Exact Rational Arithmetic\nWrite Once, Inscribe Forever.',
      help_links: [
        { text: 'Cuneicode Docs', url: 'https://cuneicode.dev/docs' },
        { text: 'GitHub', url: 'https://github.com/sinchancybersecurity/cuneicode' },
      ],
    };
  }
}

// ── CLI mode (for testing without ZMQ) ───────────────────────────────────

if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.includes('--cli')) {
    const kernel = new CuneiKernel();
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin });

    console.log(JSON.stringify(kernel.kernelInfo()));

    rl.on('line', (line) => {
      try {
        const req = JSON.parse(line);
        let response;

        switch (req.type) {
          case 'execute':
            response = kernel.execute(req.code);
            break;
          case 'complete':
            response = kernel.complete(req.code, req.cursor_pos);
            break;
          case 'inspect':
            response = kernel.inspect(req.code, req.cursor_pos);
            break;
          case 'is_complete':
            response = kernel.isComplete(req.code);
            break;
          case 'kernel_info':
            response = kernel.kernelInfo();
            break;
          default:
            response = { error: `Unknown request type: ${req.type}` };
        }

        console.log(JSON.stringify(response));
      } catch (e) {
        console.log(JSON.stringify({ error: e.message }));
      }
    });
  } else if (args.includes('--install')) {
    // Install kernel spec
    const { execSync } = require('child_process');
    const path = require('path');
    const kernelDir = path.join(__dirname);
    try {
      execSync(`jupyter kernelspec install "${kernelDir}" --user --name cuneicode`, { stdio: 'inherit' });
      console.log('Cuneicode kernel installed successfully');
    } catch (e) {
      console.error('Failed to install kernel. Make sure Jupyter is installed.');
      console.error('Install Jupyter: pip install jupyter');
    }
  } else {
    console.log('Usage:');
    console.log('  node kernel.js --cli       Start CLI kernel (JSON stdin/stdout)');
    console.log('  node kernel.js --install   Install Jupyter kernelspec');
  }
}

module.exports = { CuneiKernel };
