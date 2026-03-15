#!/usr/bin/env node
'use strict';

/**
 * Cuneicode Language Server Protocol (LSP) — v1.1
 *
 * Implements the Language Server Protocol over stdio.
 * Provides: diagnostics, hover, completion, go-to-definition.
 *
 * Start: cune --lsp  (or)  node bin/cune-lsp.js --stdio
 *
 * Editor setup:
 *   VS Code : install the 'cuneicode' extension and set cuneicode.lspPath
 *   Neovim  : :lua require('lspconfig').cuneicode.setup{}
 *   Emacs   : (lsp-register-client (make-lsp-client :new-connection ...))
 */

const { lex, T, Parser } = require('../lib');
const { typecheck, inferTypes } = require('../lib/typechecker');
const { SymbolIndex } = require('../lib/symbols');

// ── JSON-RPC framing ──────────────────────────────────────────────────────────

process.stdin.setEncoding('utf8');
let buf = '';

process.stdin.on('data', chunk => {
  buf += chunk;
  while (true) {
    const headerEnd = buf.indexOf('\r\n\r\n');
    if (headerEnd === -1) break;
    const header = buf.slice(0, headerEnd);
    const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
    if (!lenMatch) { buf = buf.slice(headerEnd + 4); continue; }
    const len = parseInt(lenMatch[1], 10);
    if (buf.length < headerEnd + 4 + len) break;
    const body = buf.slice(headerEnd + 4, headerEnd + 4 + len);
    buf = buf.slice(headerEnd + 4 + len);
    try { handleMessage(JSON.parse(body)); } catch (_) {}
  }
});

function send(obj) {
  const msg = JSON.stringify(obj);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(msg, 'utf8')}\r\n\r\n${msg}`);
}

function respond(id, result) { send({ jsonrpc: '2.0', id, result }); }
function notify(method, params) { send({ jsonrpc: '2.0', method, params }); }

// ── Document store & symbol cache ────────────────────────────────────────────

const docs = new Map();     // uri → text
const indexes = new Map();  // uri → SymbolIndex

function buildIndex(uri, text) {
  try {
    const tokens = lex(text);
    const ast = new Parser(tokens).parse();
    const idx = new SymbolIndex();
    idx.build(ast, text);
    indexes.set(uri, idx);
    return { ast, idx };
  } catch (_) {
    return { ast: null, idx: null };
  }
}

function getDiagnostics(uri, text) {
  const diags = [];
  let ast = null;
  try {
    const tokens = lex(text);
    const parser = new Parser(tokens);
    ast = parser.parse();
  } catch (e) {
    const m = e.message.match(/\[line (\d+), col (\d+)\] (.*)/);
    if (m) {
      diags.push({
        range: {
          start: { line: parseInt(m[1]) - 1, character: parseInt(m[2]) - 1 },
          end:   { line: parseInt(m[1]) - 1, character: parseInt(m[2]) }
        },
        severity: 1, // Error
        source: 'cuneicode',
        message: m[3]
      });
    }
    return diags;
  }

  // Type errors from Hindley-Milner inference
  try {
    const typeErrors = typecheck(ast);
    for (const te of typeErrors) {
      if (te.severity === 'warning') continue; // don't spam warnings in LSP
      diags.push({
        range: {
          start: { line: (te.line || 1) - 1, character: (te.col || 1) - 1 },
          end:   { line: (te.line || 1) - 1, character: (te.col || 1) + 20 }
        },
        severity: te.severity === 'error' ? 1 : 2,
        source: 'cuneicode-tc',
        message: te.message
      });
    }
  } catch (_) {}

  return diags;
}

function publishDiagnostics(uri, text) {
  notify('textDocument/publishDiagnostics', {
    uri,
    diagnostics: getDiagnostics(uri, text)
  });
}

// ── Completion items ──────────────────────────────────────────────────────────

const KEYWORDS = [
  'mark','seal','frozen','chisel','give','inscribe','read','tablet','form',
  'when','else','cycle','whilst','carve','face','attempt','shatter','break',
  'skip','from','to','in','and','or','not','summon','as','engrave','oath',
  'swear','self','for','clay','trial','yield','defer','export','scribe',
  'true','false','none','void',
  // v1.2
  'async','await','spawn','select','channel'
];

const BUILTINS = [
  'push','pop','shift','unshift','length','map','filter','reduce','find',
  'find_index','any?','all?','none?','flat_map','zip','sort','sort_by',
  'reverse','slice','concat','flatten','unique','count','sum','product',
  'min','max','mean','includes?','index_of','join','take','drop','range',
  'keys','values','entries','has?','merge','type','str','abs','floor',
  'ceil','round','clamp','gcd','lcm','exact','format','sqrt','sin','cos',
  'tan','log','log2','log10','random','is_num?','is_str?','is_bool?',
  'is_reed?','is_clay?','is_chisel?','is_none?','is_slab?','is_unitary',
  'slab','slab_identity','slab_mul','slab_add','slab_tensor','slab_dagger',
  'slab_inverse','slab_eq','slab_get','slab_rows','slab_cols','mag_squared',
  'assert','assert_eq','assert_neq','assert_raises',
  'stab_hadamard','stab_phase','stab_cnot','stab_measure','stab_generators',
  // v1.2 concurrency
  'channel','close','is_channel?','sleep','waitgroup','wg_add','wg_done','wg_wait','chan_iter',
  // v1.2 Result combinators
  'is_ok?','is_err?','unwrap','unwrap_or','map_ok','map_err','and_then','or_else'
];

const DINGIR_NAMES = [
  'Anu','Enlil','Enki','Ninhursag','Inanna','Nanna','Utu','Nergal','Ningal','Dumuzi'
];

const QUANTUM_MEMBERS = [
  'H','X','Y','Z','S','Sdg','T','Tdg','SX','CNOT','CZ','SWAP','iSWAP',
  'TOFFOLI','FREDKIN','KET_0','KET_1','KET_PLUS','KET_MINUS',
  'Rx','Ry','Rz','Phase','Rxx','Ryy','Rzz',
  'controlled','multi_controlled',
  'simulate','probabilities','register','density','density_mixed',
  'purity','entropy','depolarize','amplitude_damp','phase_damp','bit_flip',
  'optimize','gate_count','depth','to_qasm','from_qasm','stabilizer'
];

const SACRED_MEMBERS = [
  'PI','PHI','ROOT2','ROOT3','ROOT5','SHAR','SAR','CIRCLE','NINDA',
  'GUR','DINGIR','PATHS','GATES','TETRACTYS'
];

function makeCompletions(text, position) {
  const items = [];
  const line = text.split('\n')[position.line] || '';
  const prefix = line.slice(0, position.character);

  // Quantum.* completions
  if (/Quantum\.$/.test(prefix)) {
    return QUANTUM_MEMBERS.map(m => ({
      label: m,
      kind: 5, // Field
      detail: 'Quantum.' + m,
      documentation: 'Cuneicode quantum builtin'
    }));
  }

  // Sacred.* completions
  if (/Sacred\.$/.test(prefix)) {
    return SACRED_MEMBERS.map(m => ({
      label: m,
      kind: 21, // Constant
      detail: 'Sacred.' + m,
      documentation: 'Sacred constant'
    }));
  }

  for (const kw of KEYWORDS) items.push({ label: kw, kind: 14, detail: 'keyword' });
  for (const b of BUILTINS) items.push({ label: b, kind: 3, detail: 'builtin' });
  for (const d of DINGIR_NAMES) items.push({ label: d, kind: 6, detail: 'Dingir error tier' });
  items.push({ label: 'Quantum', kind: 9, detail: 'Quantum namespace' });
  items.push({ label: 'Sacred', kind: 9, detail: 'Sacred constants namespace' });
  items.push({ label: 'Dingir', kind: 9, detail: 'Error tier namespace' });
  return items;
}

// ── Hover docs ────────────────────────────────────────────────────────────────

const HOVER_DOCS = {
  mark:    'Declare a mutable variable.\n\n`mark x = 5`',
  seal:    'Declare a reassignment-immutable binding.\n\n`seal PI = 355/113`',
  frozen:  'Declare a deeply immutable binding (seal + deep freeze).\n\n`frozen LIMIT = 100`',
  chisel:  'Declare a function (named or anonymous).\n\n`chisel add(a, b) { give a + b }`',
  scribe:  'Lambda expression.\n\n`scribe(x) => x * 2`  `scribe(a, b) => a + b`',
  give:    'Return a value from a chisel.\n\n`give x + 1`',
  inscribe:'Print a value or interpolated string.\n\n`inscribe "Hello, {name}!"`',
  carve:   'Pattern-match expression (like match/switch).\n\n```\ncarve x {\n    face 0 -> give "zero"\n    face n when n < 0 -> give "neg"\n    face _ -> give "pos"\n}\n```',
  tablet:  'Module/program entry block.\n\n`tablet Main { ... }`',
  clay:    'Hash map literal.\n\n`mark m = clay{ key: "value", n: 42 }`',
  oath:    'Declare a trait.\n\n`oath Printable { chisel display() -> str }`',
  swear:   'Implement a trait for a type.\n\n`swear Printable for MyForm { ... }`',
  form:    'Declare a record type.\n\n`form Point { x: num, y: num }`',
  engrave: 'Declare a sum type (enum with variants).\n\n`engrave Result { Ok(value: num) Error(msg: str) }`',
  attempt: 'Error handling block.\n\n```\nattempt { risky() } shatter err { handle(err) }\n```',
  shatter: 'Throw an error.\n\n`shatter Enki("Something went wrong")`',
  trial:   'Built-in test block.\n\n```\ntrial "addition" {\n    assert_eq(1 + 1, 2)\n}\n```',
  defer:   'Execute a block when the current scope exits.\n\n`defer { cleanup() }`',
  Anu:     '𒀭 Anu — Tier 1 Fatal. Sky-father; irrecoverable error.',
  Enlil:   '𒀭 Enlil — Tier 2 Critical. Lord of storms; system-level failure.',
  Enki:    '𒀭 Enki — Tier 3 Error. God of wisdom and craft; logic error.',
  Ninhursag:'𒀭 Ninhursag — Tier 4 Warning. Earth mother; proceed with care.',
  Inanna:  '𒀭 Inanna — Tier 5 Caution. Goddess of love and war; volatile state.',
  Nanna:   '𒀭 Nanna — Tier 6 Notice. Moon god; marks the time.',
  Utu:     '𒀭 Utu — Tier 7 Info. Sun of justice; illuminating.',
  Nergal:  '𒀭 Nergal — Tier 8 Debug. Lord of the underworld; hidden detail.',
  Ningal:  '𒀭 Ningal — Tier 9 Trace. Reed goddess; faint whisper.',
  Dumuzi:  "𒀭 Dumuzi — Tier 10 Log. Shepherd god; faithful record.",
  // v1.2
  async:    'Declare an async function (cooperative coroutine).\n\n`async chisel fetch(url) { ... }`',
  await:    'Suspend until an async operation completes.\n\n`mark data = await fetch(url)`',
  spawn:    'Launch a coroutine on the event loop.\n\n`spawn process_data()`',
  select:   'Multiplex over multiple channel operations.\n\n```\nselect {\n    face <~ ch1 { handle(val) }\n    face ch2 <~ msg { ... }\n}\n```',
  channel:  'Create a buffered or unbuffered channel.\n\n`mark ch = channel(10)`  (buffered)\n`mark ch = channel(0)`   (unbuffered)',
  close:    'Close a channel, waking all waiting receivers.\n\n`close(ch)`',
  waitgroup:'Create a WaitGroup for coordinating coroutines.\n\n```\nmark wg = waitgroup()\nwg_add(wg, 3)\n-- spawn workers that call wg_done(wg)\nwg_wait(wg)\n```',
  unwrap:   'Unwrap an Ok variant, or shatter on Err.\n\n`mark val = unwrap(result)`',
  and_then: 'Chain operations on Ok values (monadic bind).\n\n`mark result = and_then(parse(input), validate)`',
};

function getHover(text, position, uri) {
  const line = text.split('\n')[position.line] || '';
  const ch = position.character;
  let start = ch, end = ch;
  while (start > 0 && /[\w?]/.test(line[start - 1])) start--;
  while (end < line.length && /[\w?]/.test(line[end])) end++;
  const word = line.slice(start, end);

  // Check static hover docs first
  if (HOVER_DOCS[word]) {
    return { contents: { kind: 'markdown', value: HOVER_DOCS[word] } };
  }

  // v1.2: Check symbol index for user-defined symbols with doc comments
  const idx = indexes.get(uri);
  if (idx) {
    const def = idx.getDefinition(word);
    if (def) {
      let md = `**${def.kind}** \`${word}\``;
      if (def.params) md += `(${def.params.join(', ')})`;
      if (def.returnType) md += ` → ${def.returnType}`;
      md += `\n\nDefined at line ${def.line}`;
      const doc = idx.getDocComment(word);
      if (doc) md += '\n\n' + doc.join('\n');
      return { contents: { kind: 'markdown', value: md } };
    }
  }

  return null;
}

// v1.2: Extract the word at a given position in text
function wordAtPosition(text, position) {
  const line = text.split('\n')[position.line] || '';
  const ch = position.character;
  let start = ch, end = ch;
  while (start > 0 && /[\w?]/.test(line[start - 1])) start--;
  while (end < line.length && /[\w?]/.test(line[end])) end++;
  return { word: line.slice(start, end), start, end };
}

// ── Message dispatcher ────────────────────────────────────────────────────────

function handleMessage(msg) {
  const { id, method, params } = msg;

  switch (method) {
    case 'initialize':
      respond(id, {
        capabilities: {
          textDocumentSync: 1,
          completionProvider: { triggerCharacters: ['.'] },
          hoverProvider: true,
          definitionProvider: true,
          referencesProvider: true,
          documentSymbolProvider: true,
          renameProvider: { prepareProvider: true },
          signatureHelpProvider: { triggerCharacters: ['(', ','] },
          codeActionProvider: { codeActionKinds: ['quickfix', 'refactor'] },
          inlayHintProvider: true,
          diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false }
        },
        serverInfo: { name: 'cuneicode-lsp', version: '1.2.0' }
      });
      break;

    case 'initialized':
      break;

    case 'textDocument/didOpen': {
      const { uri, text } = params.textDocument;
      docs.set(uri, text);
      buildIndex(uri, text);
      publishDiagnostics(uri, text);
      break;
    }

    case 'textDocument/didChange': {
      const uri = params.textDocument.uri;
      const text = params.contentChanges[params.contentChanges.length - 1].text;
      docs.set(uri, text);
      buildIndex(uri, text);
      publishDiagnostics(uri, text);
      break;
    }

    case 'textDocument/didClose':
      docs.delete(params.textDocument.uri);
      indexes.delete(params.textDocument.uri);
      break;

    case 'textDocument/completion': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      respond(id, { isIncomplete: false, items: makeCompletions(text, params.position) });
      break;
    }

    case 'textDocument/hover': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      respond(id, getHover(text, params.position, uri));
      break;
    }

    // v1.2: Go to definition
    case 'textDocument/definition': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const { word } = wordAtPosition(text, params.position);
      const idx = indexes.get(uri);
      if (idx) {
        const def = idx.getDefinition(word);
        if (def) {
          respond(id, {
            uri,
            range: {
              start: { line: (def.line || 1) - 1, character: def.col || 0 },
              end:   { line: (def.line || 1) - 1, character: def.endCol || 0 }
            }
          });
          break;
        }
      }
      respond(id, null);
      break;
    }

    // v1.2: Find all references
    case 'textDocument/references': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const { word } = wordAtPosition(text, params.position);
      const idx = indexes.get(uri);
      if (idx) {
        const refs = idx.getReferences(word);
        const def = idx.getDefinition(word);
        const locations = [];
        if (def && params.context?.includeDeclaration) {
          locations.push({
            uri,
            range: { start: { line: (def.line||1)-1, character: def.col||0 }, end: { line: (def.line||1)-1, character: def.endCol||0 } }
          });
        }
        for (const ref of refs) {
          locations.push({
            uri,
            range: { start: { line: (ref.line||1)-1, character: ref.col||0 }, end: { line: (ref.line||1)-1, character: ref.endCol||0 } }
          });
        }
        respond(id, locations);
        break;
      }
      respond(id, []);
      break;
    }

    // v1.2: Document symbols
    case 'textDocument/documentSymbol': {
      const uri = params.textDocument.uri;
      const idx = indexes.get(uri);
      respond(id, idx ? idx.getDocumentSymbols() : []);
      break;
    }

    // v1.2: Prepare rename — validate the symbol is renameable
    case 'textDocument/prepareRename': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const { word, start, end } = wordAtPosition(text, params.position);
      const idx = indexes.get(uri);
      if (idx && idx.getDefinition(word)) {
        respond(id, {
          range: { start: { line: params.position.line, character: start }, end: { line: params.position.line, character: end } },
          placeholder: word
        });
      } else {
        respond(id, null);
      }
      break;
    }

    // v1.2: Execute rename
    case 'textDocument/rename': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const { word } = wordAtPosition(text, params.position);
      const newName = params.newName;
      const idx = indexes.get(uri);
      if (idx) {
        const edits = idx.computeRename(word, newName);
        const textEdits = edits.map(e => ({
          range: { start: { line: (e.line||1)-1, character: e.col||0 }, end: { line: (e.line||1)-1, character: (e.col||0) + e.oldText.length } },
          newText: e.newText
        }));
        respond(id, { changes: { [uri]: textEdits } });
      } else {
        respond(id, { changes: {} });
      }
      break;
    }

    // v1.2: Signature help — show parameter info during function calls
    case 'textDocument/signatureHelp': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const pos = params.position;
      const line = text.split('\n')[pos.line] || '';
      // Walk backward from cursor to find the function name
      let parenDepth = 0, paramIdx = 0, fnStart = -1;
      for (let i = pos.character - 1; i >= 0; i--) {
        if (line[i] === ')') parenDepth++;
        else if (line[i] === '(') {
          if (parenDepth > 0) { parenDepth--; }
          else { fnStart = i; break; }
        }
        else if (line[i] === ',' && parenDepth === 0) paramIdx++;
      }
      if (fnStart < 0) { respond(id, null); break; }
      // Extract function name
      let nameEnd = fnStart;
      let nameStart = fnStart - 1;
      while (nameStart >= 0 && /[\w?]/.test(line[nameStart])) nameStart--;
      nameStart++;
      const fnName = line.slice(nameStart, nameEnd);
      const idx = indexes.get(uri);
      if (idx) {
        const def = idx.getDefinition(fnName);
        if (def && def.params) {
          const paramLabels = def.params.map((p, i) => {
            const pt = def.paramTypes && def.paramTypes[i];
            return pt ? `${p}: ${pt}` : p;
          });
          const retStr = def.returnType ? ` -> ${def.returnType}` : '';
          const label = `${fnName}(${paramLabels.join(', ')})${retStr}`;
          const sig = {
            label,
            parameters: paramLabels.map(pl => ({ label: pl })),
            documentation: idx.getDocComment(fnName)?.join('\n') || ''
          };
          respond(id, { signatures: [sig], activeSignature: 0, activeParameter: paramIdx });
          break;
        }
      }
      respond(id, null);
      break;
    }

    // v1.2: Code actions — quickfix suggestions
    case 'textDocument/codeAction': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const diagnostics = params.context?.diagnostics || [];
      const actions = [];
      for (const diag of diagnostics) {
        // Suggest wrapping in attempt/shatter for uncaught errors
        if (diag.message && diag.message.includes('Type mismatch')) {
          actions.push({
            title: 'Wrap in attempt/shatter block',
            kind: 'quickfix',
            diagnostics: [diag],
            edit: {
              changes: { [uri]: [{
                range: diag.range,
                newText: `attempt {\n    ${text.split('\n')[diag.range.start.line] || ''}\n} shatter err {\n    inscribe err.message\n}`
              }] }
            }
          });
        }
        // Suggest adding type annotation
        if (diag.message && diag.message.includes('expected')) {
          const match = diag.message.match(/expected (\w+)/);
          if (match) {
            actions.push({
              title: `Add type annotation: ${match[1]}`,
              kind: 'quickfix',
              diagnostics: [diag]
            });
          }
        }
      }
      respond(id, actions);
      break;
    }

    // v1.2: Inlay hints — show inferred types inline
    case 'textDocument/inlayHint': {
      const uri = params.textDocument.uri;
      const text = docs.get(uri) || '';
      const idx = indexes.get(uri);
      const hints = [];
      if (idx) {
        // Show type hints for mark/seal/frozen declarations without type annotations
        const lines = text.split('\n');
        for (const [name, def] of idx.definitions) {
          if (def.kind === 'mark' || def.kind === 'seal' || def.kind === 'frozen') {
            const lineText = lines[(def.line || 1) - 1] || '';
            // Only hint if there's no explicit : type annotation
            if (!lineText.includes(':') || lineText.indexOf(':') > lineText.indexOf('=')) {
              hints.push({
                position: { line: (def.line || 1) - 1, character: (def.col || 0) + name.length },
                label: ': inferred',
                kind: 1, // Type
                paddingLeft: false,
                paddingRight: true
              });
            }
          }
        }
      }
      respond(id, hints);
      break;
    }

    case 'shutdown':
      respond(id, null);
      break;

    case 'exit':
      process.exit(0);
      break;

    default:
      if (id !== undefined) respond(id, null);
  }
}
