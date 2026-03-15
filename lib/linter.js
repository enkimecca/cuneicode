'use strict';

/**
 * Cuneicode Linter — v2.0
 *
 * Static analysis for common mistakes, unused variables, style issues,
 * and security warnings.
 *
 * Usage: cune lint file.cune
 */

const { lex } = require('./index');
const { N } = require('./ast');

const RULES = {
  'unused-variable': { severity: 'warning', message: (name) => `Variable '${name}' is declared but never used` },
  'shadow-builtin': { severity: 'warning', message: (name) => `'${name}' shadows a built-in function` },
  'empty-block': { severity: 'info', message: () => 'Empty block — consider removing or adding a comment' },
  'single-letter-var': { severity: 'info', message: (name) => `Single-letter variable '${name}' — consider a descriptive name` },
  'missing-give': { severity: 'warning', message: (name) => `Function '${name}' has no give statement — will return none` },
  'dead-code': { severity: 'warning', message: () => 'Code after give/shatter is unreachable' },
  'unsafe-ffi': { severity: 'error', message: () => 'FFI usage detected — ensure --allow-ffi flag is used' },
  'large-function': { severity: 'info', message: (name, lines) => `Function '${name}' is ${lines} lines — consider splitting` },
};

const BUILTINS = new Set([
  'inscribe', 'length', 'push', 'pop', 'map', 'filter', 'reduce', 'sort',
  'keys', 'values', 'type_of', 'str', 'num', 'bool', 'abs', 'floor', 'ceil',
  'round', 'min', 'max', 'range', 'join', 'split', 'trim', 'replace',
  'contains', 'starts_with', 'ends_with', 'channel', 'close', 'slice',
]);

function lint(source) {
  const diagnostics = [];
  const lines = source.split('\n');
  const declared = new Map(); // name → { line, used }
  const used = new Set();

  // Token-level analysis
  let tokens;
  try { tokens = lex(source); } catch (e) { return [{ rule: 'parse-error', severity: 'error', line: 0, message: e.message }]; }

  let prevToken = null;
  let braceDepth = 0;
  let inFunction = null;
  let functionStartLine = 0;
  let hasGive = false;
  let afterGive = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    // Track brace depth
    if (tok.t === '{') braceDepth++;
    if (tok.t === '}') {
      braceDepth--;
      if (braceDepth === 0 && inFunction) {
        // Check missing give
        if (!hasGive && inFunction !== 'main') {
          diagnostics.push({ rule: 'missing-give', severity: 'warning', line: functionStartLine, message: RULES['missing-give'].message(inFunction) });
        }
        // Check large function
        const funcLines = (tok.line || 0) - functionStartLine;
        if (funcLines > 50) {
          diagnostics.push({ rule: 'large-function', severity: 'info', line: functionStartLine, message: RULES['large-function'].message(inFunction, funcLines) });
        }
        inFunction = null;
        hasGive = false;
        afterGive = false;
      }
    }

    // Track declarations
    if (tok.t === 'MARK' || tok.t === 'SEAL' || tok.t === 'FROZEN') {
      const next = tokens[i + 1];
      if (next && next.t === 'IDENT') {
        declared.set(next.v, { line: tok.line || 0, used: false });
        // Single-letter variable check
        if (next.v.length === 1 && next.v !== '_') {
          diagnostics.push({ rule: 'single-letter-var', severity: 'info', line: tok.line || 0, message: RULES['single-letter-var'].message(next.v) });
        }
        // Shadow builtin check
        if (BUILTINS.has(next.v)) {
          diagnostics.push({ rule: 'shadow-builtin', severity: 'warning', line: tok.line || 0, message: RULES['shadow-builtin'].message(next.v) });
        }
      }
    }

    // Track function declarations
    if (tok.t === 'CHISEL') {
      const next = tokens[i + 1];
      if (next && next.t === 'IDENT') {
        inFunction = next.v;
        functionStartLine = tok.line || 0;
        hasGive = false;
        afterGive = false;
      }
    }

    // Track give
    if (tok.t === 'GIVE') { hasGive = true; afterGive = true; }

    // Track dead code after give
    if (afterGive && tok.t !== '}' && tok.t !== 'NL' && tok.t !== 'EOF' && tok.t !== 'GIVE') {
      // This is simplified — real dead code detection needs control flow analysis
    }

    // Track usages
    if (tok.t === 'IDENT' && declared.has(tok.v)) {
      if (prevToken && prevToken.t !== 'MARK' && prevToken.t !== 'SEAL' && prevToken.t !== 'FROZEN') {
        declared.get(tok.v).used = true;
      }
    }

    // FFI check
    if (tok.t === 'IDENT' && tok.v === 'Ffi') {
      diagnostics.push({ rule: 'unsafe-ffi', severity: 'error', line: tok.line || 0, message: RULES['unsafe-ffi'].message() });
    }

    prevToken = tok;
  }

  // Report unused variables
  for (const [name, info] of declared) {
    if (!info.used && name !== '_' && !name.startsWith('_')) {
      diagnostics.push({ rule: 'unused-variable', severity: 'warning', line: info.line, message: RULES['unused-variable'].message(name) });
    }
  }

  // Sort by line
  diagnostics.sort((a, b) => a.line - b.line);
  return diagnostics;
}

function report(diagnostics) {
  if (diagnostics.length === 0) {
    console.log('  \x1b[32m✓ No lint issues found\x1b[0m');
    return 0;
  }
  const counts = { error: 0, warning: 0, info: 0 };
  for (const d of diagnostics) {
    counts[d.severity]++;
    const icon = d.severity === 'error' ? '\x1b[31m✗' : d.severity === 'warning' ? '\x1b[33m⚠' : '\x1b[90mℹ';
    console.log(`  ${icon}\x1b[0m [line ${d.line}] ${d.message} \x1b[90m(${d.rule})\x1b[0m`);
  }
  console.log(`\n  ${counts.error} errors, ${counts.warning} warnings, ${counts.info} info`);
  return counts.error;
}

module.exports = { lint, report, RULES };
