'use strict';

/**
 * Cuneicode Doc Generator — v1.2
 *
 * Extracts documentation from --- doc comments and generates structured
 * Markdown documentation.
 *
 * Doc comment syntax:
 *   --- Description of the following declaration
 *   --- @param x: The x coordinate
 *   --- @returns The computed distance
 *   --- @example inscribe distance(3, 4)  -- 5
 *   chisel distance(x: num, y: num) -> num { ... }
 *
 * Usage:
 *   cune doc <file.cune>           Print docs to stdout
 *   cune doc --write <file.cune>   Write <file>.md
 *   cune doc --json <file.cune>    Output structured JSON
 */

const { lex, T } = require('./lexer');

// ─────────────────────────────────────────────────────────────────────────────
// § 1. DOC EXTRACTION
// ─────────────────────────────────────────────────────────────────────────────

function extractDocs(source) {
  const tokens = lex(source);
  const docs = [];
  let pendingDoc = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];

    // Accumulate consecutive doc comments
    if (tok.t === T.DOC) {
      pendingDoc.push(tok.v);
      i++;
      // Skip NLs between consecutive doc lines
      while (i < tokens.length && tokens[i].t === T.NL) i++;
      continue;
    }

    // If we have pending docs and the next token is a declaration, attach them
    if (pendingDoc.length > 0) {
      const decl = parseDeclaration(tokens, i);
      if (decl) {
        docs.push({
          ...decl,
          doc: parseDocBlock(pendingDoc),
          line: tok.line
        });
      }
      pendingDoc = [];
    }

    i++;
  }

  return docs;
}

function parseDeclaration(tokens, pos) {
  const tok = tokens[pos];
  if (!tok) return null;

  switch (tok.t) {
    case T.CHISEL:
    case 'ASYNC': {
      // async chisel or chisel
      let p = pos;
      const isAsync = tok.v === 'async';
      if (isAsync) p++; // skip 'async'
      if (tokens[p]?.t !== 'CHISEL') break;
      p++; // skip 'chisel'
      const name = tokens[p]?.v || 'anonymous';
      p++; // skip name
      const params = [];
      if (tokens[p]?.t === T.LPAREN) {
        p++;
        while (p < tokens.length && tokens[p].t !== T.RPAREN) {
          if (tokens[p].t === T.IDENT || tokens[p].t === T.SPREAD) {
            const isRest = tokens[p].t === T.SPREAD;
            if (isRest) p++;
            const pname = tokens[p]?.v;
            let ptype = null;
            p++;
            if (tokens[p]?.t === T.COLON) {
              p++;
              ptype = tokens[p]?.v;
              p++;
            }
            params.push({ name: (isRest ? '...' : '') + pname, type: ptype });
          }
          if (tokens[p]?.t === T.COMMA) p++;
          if (tokens[p]?.t === T.ASSIGN) {
            p++;
            // skip default value expression (simplified: skip to next , or ))
            while (p < tokens.length && tokens[p].t !== T.COMMA && tokens[p].t !== T.RPAREN) p++;
          }
        }
      }
      let returnType = null;
      if (tokens[p]?.t === T.RPAREN) p++;
      if (tokens[p]?.t === T.ARROW) {
        p++;
        while (tokens[p]?.t === T.NL) p++;
        if (tokens[p]?.t === T.IDENT) returnType = tokens[p].v;
      }
      return { kind: isAsync ? 'async chisel' : 'chisel', name, params, returnType };
    }

    case T.FORM: {
      let p = pos + 1;
      const name = tokens[p]?.v || 'Form';
      p++;
      const fields = [];
      if (tokens[p]?.t === T.NL) p++;
      if (tokens[p]?.t === T.LBRACE) {
        p++;
        while (p < tokens.length && tokens[p].t !== T.RBRACE) {
          if (tokens[p].t === T.NL) { p++; continue; }
          if (tokens[p].t === T.IDENT) {
            const fname = tokens[p].v;
            p++;
            let ftype = 'any';
            if (tokens[p]?.t === T.COLON) { p++; ftype = tokens[p]?.v || 'any'; p++; }
            fields.push({ name: fname, type: ftype });
          }
          if (tokens[p]?.t === T.COMMA) p++;
        }
      }
      return { kind: 'form', name, fields };
    }

    case T.ENGRAVE: {
      let p = pos + 1;
      const name = tokens[p]?.v || 'Enum';
      return { kind: 'engrave', name };
    }

    case T.OATH: {
      let p = pos + 1;
      const name = tokens[p]?.v || 'Oath';
      return { kind: 'oath', name };
    }

    default:
      return null;
  }
}

function parseDocBlock(lines) {
  const result = { description: [], params: [], returns: null, examples: [], tags: [] };

  for (const line of lines) {
    if (line.startsWith('@param')) {
      const rest = line.slice(6).trim();
      const colonIdx = rest.indexOf(':');
      if (colonIdx >= 0) {
        result.params.push({
          name: rest.slice(0, colonIdx).trim(),
          description: rest.slice(colonIdx + 1).trim()
        });
      } else {
        result.params.push({ name: rest, description: '' });
      }
    } else if (line.startsWith('@returns') || line.startsWith('@return')) {
      result.returns = line.replace(/^@returns?\s*/, '').trim();
    } else if (line.startsWith('@example')) {
      result.examples.push(line.slice(8).trim());
    } else if (line.startsWith('@')) {
      const spaceIdx = line.indexOf(' ');
      const tag = spaceIdx >= 0 ? line.slice(1, spaceIdx) : line.slice(1);
      const value = spaceIdx >= 0 ? line.slice(spaceIdx + 1).trim() : '';
      result.tags.push({ tag, value });
    } else {
      result.description.push(line);
    }
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// § 2. MARKDOWN GENERATION
// ─────────────────────────────────────────────────────────────────────────────

function generateMarkdown(docs, sourceFile) {
  const lines = [];
  const baseName = sourceFile ? require('path').basename(sourceFile, '.cune') : 'Module';

  lines.push(`# ${baseName}`);
  lines.push('');
  lines.push(`Auto-generated documentation from \`${sourceFile || 'source'}\`.`);
  lines.push('');

  // Group by kind
  const chisels = docs.filter(d => d.kind === 'chisel' || d.kind === 'async chisel');
  const forms = docs.filter(d => d.kind === 'form');
  const engraves = docs.filter(d => d.kind === 'engrave');
  const oaths = docs.filter(d => d.kind === 'oath');

  if (forms.length > 0) {
    lines.push('## Forms');
    lines.push('');
    for (const f of forms) {
      lines.push(`### ${f.name}`);
      if (f.doc.description.length > 0) lines.push(f.doc.description.join(' '));
      if (f.fields && f.fields.length > 0) {
        lines.push('');
        lines.push('| Field | Type |');
        lines.push('|-------|------|');
        for (const field of f.fields) {
          lines.push(`| \`${field.name}\` | \`${field.type}\` |`);
        }
      }
      lines.push('');
    }
  }

  if (engraves.length > 0) {
    lines.push('## Engraved Types');
    lines.push('');
    for (const e of engraves) {
      lines.push(`### ${e.name}`);
      if (e.doc.description.length > 0) lines.push(e.doc.description.join(' '));
      lines.push('');
    }
  }

  if (chisels.length > 0) {
    lines.push('## Functions');
    lines.push('');
    for (const c of chisels) {
      const asyncPrefix = c.kind === 'async chisel' ? 'async ' : '';
      const paramStr = (c.params || []).map(p => p.type ? `${p.name}: ${p.type}` : p.name).join(', ');
      const retStr = c.returnType ? ` -> ${c.returnType}` : '';
      lines.push(`### \`${asyncPrefix}${c.name}(${paramStr})${retStr}\``);
      lines.push('');
      if (c.doc.description.length > 0) {
        lines.push(c.doc.description.join(' '));
        lines.push('');
      }
      if (c.doc.params.length > 0) {
        lines.push('**Parameters:**');
        lines.push('');
        for (const p of c.doc.params) {
          lines.push(`- \`${p.name}\` — ${p.description}`);
        }
        lines.push('');
      }
      if (c.doc.returns) {
        lines.push(`**Returns:** ${c.doc.returns}`);
        lines.push('');
      }
      if (c.doc.examples.length > 0) {
        lines.push('**Examples:**');
        lines.push('');
        lines.push('```cuneicode');
        for (const ex of c.doc.examples) lines.push(ex);
        lines.push('```');
        lines.push('');
      }
    }
  }

  if (oaths.length > 0) {
    lines.push('## Oaths (Traits)');
    lines.push('');
    for (const o of oaths) {
      lines.push(`### ${o.name}`);
      if (o.doc.description.length > 0) lines.push(o.doc.description.join(' '));
      lines.push('');
    }
  }

  return lines.join('\n');
}

function generateJSON(docs) {
  return JSON.stringify(docs, null, 2);
}

module.exports = { extractDocs, generateMarkdown, generateJSON };
