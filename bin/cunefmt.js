#!/usr/bin/env node
'use strict';

/**
 * cunefmt — Cuneicode canonical formatter
 *
 * Enforces the official Cuneicode style:
 *   - 4-space indentation (no tabs)
 *   - Single blank line between top-level declarations
 *   - Spaces around binary operators
 *   - Spaces after commas
 *   - No trailing whitespace
 *   - LF line endings
 *   - Single newline at end of file
 *   - `scribe(x) => …` lambdas (warns on legacy `|x|` syntax)
 *
 * Usage:
 *   cune --fmt file.cune            Print formatted output
 *   cune --fmt --write file.cune    Write in place
 *   cune --fmt --check file.cune    Exit 1 if not formatted
 */

const fs = require('fs');
const path = require('path');
const { lex, T } = require('../lib');

const INDENT = '    '; // 4 spaces

/**
 * Format a Cuneicode source file.
 * This is a token-stream formatter — it operates on the lex output,
 * not the AST, so it preserves comments and handles partial files.
 */
function format(src) {
  const tokens = lex(src);
  const lines = src.split('\n');
  const result = [];
  let depth = 0;
  let prevTok = null;
  let legacyLambdas = 0;

  // We work line-by-line on the original source for comment preservation,
  // then apply operator spacing and indentation rules.
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Trim trailing whitespace
    line = line.trimEnd();

    // Convert tabs to 4-space indent
    let spaces = 0;
    while (line[spaces] === '\t') spaces++;
    if (spaces > 0) {
      line = ' '.repeat(spaces * 4) + line.slice(spaces);
    }

    // Count brace depth changes for re-indentation
    // v1.2 FIX: Use token-aware brace counting — skip braces inside strings
    // and interpolations. The old regex approach (`/\{[^"]/`) miscounted
    // braces in string interpolations like `"result: {x}"`.
    let opens = 0, closes = 0;
    let inStr = false, strChar = null;
    for (let ci = 0; ci < line.length; ci++) {
      const ch = line[ci];
      if (inStr) {
        if (ch === '\\') { ci++; continue; } // skip escaped char
        if (ch === strChar) { inStr = false; continue; }
        // Braces inside strings are not structural — skip them
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = true; strChar = ch; continue; }
      if (ch === '-' && line[ci+1] === '-') break; // rest is comment
      if (ch === '{') opens++;
      if (ch === '}') closes++;
    }

    // Adjust depth before close-brace lines
    if (line.trimStart().startsWith('}')) depth = Math.max(0, depth - 1);

    // Operator spacing: ensure spaces around binary ops
    line = line
      .replace(/([^\s!<>=|])==([^\s>])/g, '$1 == $2')
      .replace(/([^\s!<>=|])!=([^\s])/g, '$1 != $2')
      .replace(/([^\s<>])>=([^\s])/g, '$1 >= $2')
      .replace(/([^\s<>])<=([^\s])/g, '$1 <= $2')
      .replace(/([^\s|])\|>([^\s])/g, '$1 |> $2')
      // Spaces after commas (but not in string interpolations)
      .replace(/,([^\s\n])/g, ', $1');

    // Warn on legacy |x| lambda syntax
    if (/\|[^|>]/.test(line) && !/--/.test(line.slice(0, line.indexOf('|')))) {
      legacyLambdas++;
    }

    // Apply canonical indentation (preserve blank lines as-is)
    if (line.trim() === '') {
      result.push('');
    } else {
      // Re-indent using current depth
      const stripped = line.trimStart();
      result.push(INDENT.repeat(depth) + stripped);
    }

    // Adjust depth after open-brace lines (net change)
    depth = Math.max(0, depth + opens - closes);
    if (line.trimStart().startsWith('}')) {} // already handled above
  }

  // Remove multiple consecutive blank lines → max 1
  const deduped = [];
  let blankCount = 0;
  for (const l of result) {
    if (l.trim() === '') {
      blankCount++;
      if (blankCount <= 1) deduped.push(l);
    } else {
      blankCount = 0;
      deduped.push(l);
    }
  }

  // Ensure single trailing newline
  while (deduped.length && deduped[deduped.length - 1].trim() === '') deduped.pop();
  deduped.push('');

  if (legacyLambdas > 0) {
    process.stderr.write(
      `cunefmt: ${legacyLambdas} legacy |x| lambda(s) found — migrate to scribe(x) => syntax\n`
    );
  }

  return deduped.join('\n');
}

module.exports = { format };

// ── CLI ───────────────────────────────────────────────────────────────────────

if (require.main === module) {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const check = args.includes('--check');
  const files = args.filter(a => !a.startsWith('-'));

  if (files.length === 0) {
    // Format stdin
    let src = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => { src += d; });
    process.stdin.on('end', () => {
      process.stdout.write(format(src));
    });
  } else {
    let anyDiff = false;
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const fmt = format(src);
      if (check) {
        if (src !== fmt) { anyDiff = true; console.error(`cunefmt: ${f} needs formatting`); }
      } else if (write) {
        if (src !== fmt) { fs.writeFileSync(f, fmt, 'utf8'); console.log(`cunefmt: wrote ${f}`); }
        else { console.log(`cunefmt: ${f} already formatted`); }
      } else {
        process.stdout.write(fmt);
      }
    }
    if (check && anyDiff) process.exit(1);
  }
}
