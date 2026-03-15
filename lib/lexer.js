'use strict';

const { Rational } = require('./rational');

// ── TOKEN TYPES ──
const T = {
  NUM:'NUM', NUMSTR:'NUMSTR', STR:'STR', BOOL:'BOOL', IDENT:'IDENT',
  MARK:'MARK', SEAL:'SEAL', FROZEN:'FROZEN', CHISEL:'CHISEL', GIVE:'GIVE', INSCRIBE:'INSCRIBE',
  TABLET:'TABLET', FORM:'FORM', WHEN:'WHEN', ELSE:'ELSE', CYCLE:'CYCLE',
  WHILST:'WHILST', CARVE:'CARVE', FACE:'FACE', ATTEMPT:'ATTEMPT', SHATTER:'SHATTER',
  SCRIBE:'SCRIBE', AWAIT:'AWAIT', BREAK:'BREAK', SKIP:'SKIP', NONE:'NONE',
  FROM:'FROM', TO:'TO', IN:'IN', AND:'AND', OR:'OR', NOT:'NOT', READ:'READ',
  SUMMON:'SUMMON', AS:'AS', ENGRAVE:'ENGRAVE',
  OATH:'OATH', SWEAR:'SWEAR', SELF:'SELF', FOR:'FOR', CLAY:'CLAY',
  TRIAL:'TRIAL', YIELD:'YIELD', DEFER:'DEFER', EXPORT:'EXPORT',
  // v1.2: Concurrency keywords
  ASYNC:'ASYNC', SPAWN:'SPAWN', SELECT:'SELECT',
  LBRACE:'{', RBRACE:'}', LPAREN:'(', RPAREN:')', LBRACK:'[', RBRACK:']',
  COMMA:',', DOT:'.', COLON:':', ARROW:'->', PIPE:'|>', RANGE:'..',
  EQ:'==', NEQ:'!=', LT:'<', GT:'>', LTE:'<=', GTE:'>=',
  ASSIGN:'=', PLUS:'+', MINUS:'-', STAR:'*', SLASH:'/', MOD:'%', POWER:'**',
  QUEST:'?', QUESTPIPE:'?|', SPREAD:'...',
  FATARROW:'=>', BARBAR:'||', UNION_PIPE:'|',
  // v1.2: Channel operator
  CHAN_ARROW:'<~',
  // v1.2: Doc comment
  DOC:'DOC',
  NL:'NL', EOF:'EOF'
};

const KEYWORDS = {
  mark:T.MARK, seal:T.SEAL, frozen:T.FROZEN, chisel:T.CHISEL, give:T.GIVE, inscribe:T.INSCRIBE,
  tablet:T.TABLET, form:T.FORM, when:T.WHEN, else:T.ELSE, cycle:T.CYCLE,
  whilst:T.WHILST, carve:T.CARVE, face:T.FACE, attempt:T.ATTEMPT, shatter:T.SHATTER,
  scribe:T.SCRIBE, await:T.AWAIT, break:T.BREAK, skip:T.SKIP, none:T.NONE,
  from:T.FROM, to:T.TO, in:T.IN, and:T.AND, or:T.OR, not:T.NOT, read:T.READ,
  true:T.BOOL, false:T.BOOL, void:T.IDENT,
  summon:T.SUMMON, as:T.AS, engrave:T.ENGRAVE,
  oath:T.OATH, swear:T.SWEAR, self:T.SELF, for:T.FOR, clay:T.CLAY,
  trial:T.TRIAL, yield:T.YIELD, defer:T.DEFER, export:T.EXPORT,
  // v1.2: Concurrency
  async:T.ASYNC, spawn:T.SPAWN, select:T.SELECT
};

function lex(src) {
  const tokens = [];
  let i = 0, line = 1, col = 1;
  const n = src.length;

  function token(t, v) { tokens.push({ t, v, line, col }); }

  while (i < n) {
    if (src[i] === ' ' || src[i] === '\t' || src[i] === '\r') { col++; i++; continue; }

    if (src[i] === '\n') {
      if (tokens.length && tokens[tokens.length - 1].t !== T.NL) token(T.NL, '\n');
      line++; col = 1; i++; continue;
    }

    // Block comment {-- ... --}
    if (src[i] === '{' && src[i+1] === '-' && src[i+2] === '-') {
      i += 3; col += 3;
      while (i < n - 2 && !(src[i] === '-' && src[i+1] === '-' && src[i+2] === '}')) {
        if (src[i] === '\n') { line++; col = 1; } else { col++; }
        i++;
      }
      if (i < n - 2) { i += 3; col += 3; }
      continue;
    }

    // v1.2: Doc comment --- ... (triple-dash to end of line)
    if (src[i] === '-' && src[i+1] === '-' && src[i+2] === '-') {
      i += 3; col += 3;
      let doc = '';
      while (i < n && src[i] !== '\n') { doc += src[i]; i++; col++; }
      token(T.DOC, doc.trim());
      continue;
    }

    // Line comment
    if (src[i] === '-' && src[i+1] === '-') {
      while (i < n && src[i] !== '\n') { i++; col++; }
      continue;
    }

    // String
    if (src[i] === '"' || src[i] === '\u201c') {
      const q = src[i];
      const close = q === '\u201c' ? '\u201d' : '"';
      i++; col++;
      let s = '';
      while (i < n && src[i] !== close && src[i] !== '\n') {
        if (src[i] === '\\') {
          i++; col++;
          if (i < n) {
            const esc = { n: '\n', t: '\t', '\\': '\\', '"': '"' };
            s += esc[src[i]] || src[i];
          }
        } else { s += src[i]; }
        i++; col++;
      }
      if (i < n && src[i] === close) { i++; col++; }
      token(T.STR, s);
      continue;
    }

    // Number — CRITICAL FIX: pass raw string, not parseFloat
    if (src[i] >= '0' && src[i] <= '9') {
      let num = '';
      // Sexagesimal literal 0s
      if (src[i] === '0' && src[i+1] === 's') {
        num = '0s'; i += 2; col += 2;
        while (i < n && (src[i] >= '0' && src[i] <= '9' || src[i] === ';' || src[i] === ',')) {
          num += src[i]; i++; col++;
        }
        const r = Rational.fromSexagesimal(num.slice(2));
        token(T.NUMSTR, num);
        continue;
      }
      // v1.2: Hex literal 0x
      if (src[i] === '0' && (src[i+1] === 'x' || src[i+1] === 'X')) {
        num = '0x'; i += 2; col += 2;
        while (i < n && ((src[i] >= '0' && src[i] <= '9') || (src[i] >= 'a' && src[i] <= 'f') || (src[i] >= 'A' && src[i] <= 'F') || src[i] === '_')) {
          if (src[i] !== '_') num += src[i];
          i++; col++;
        }
        token(T.NUMSTR, String(parseInt(num, 16)));
        continue;
      }
      // v1.2: Binary literal 0b
      if (src[i] === '0' && (src[i+1] === 'b' || src[i+1] === 'B')) {
        num = '0b'; i += 2; col += 2;
        while (i < n && (src[i] === '0' || src[i] === '1' || src[i] === '_')) {
          if (src[i] !== '_') num += src[i];
          i++; col++;
        }
        token(T.NUMSTR, String(parseInt(num.slice(2), 2)));
        continue;
      }
      // v1.2: Octal literal 0o
      if (src[i] === '0' && (src[i+1] === 'o' || src[i+1] === 'O')) {
        num = '0o'; i += 2; col += 2;
        while (i < n && (src[i] >= '0' && src[i] <= '7' || src[i] === '_')) {
          if (src[i] !== '_') num += src[i];
          i++; col++;
        }
        token(T.NUMSTR, String(parseInt(num.slice(2), 8)));
        continue;
      }
      // Decimal — don't consume '.' if followed by another '.' (range) or '...' (spread)
      while (i < n && ((src[i] >= '0' && src[i] <= '9') || (src[i] === '.' && src[i+1] !== '.' ))) {
        num += src[i]; i++; col++;
      }
      // Handle scientific notation
      if (i < n && (src[i] === 'e' || src[i] === 'E')) {
        num += src[i]; i++; col++;
        if (i < n && (src[i] === '+' || src[i] === '-')) { num += src[i]; i++; col++; }
        while (i < n && src[i] >= '0' && src[i] <= '9') { num += src[i]; i++; col++; }
      }
      // v1.0 FIX: emit raw string for exact parsing in evaluator
      token(T.NUMSTR, num);
      continue;
    }

    // Identifier / keyword
    if ((src[i] >= 'a' && src[i] <= 'z') || (src[i] >= 'A' && src[i] <= 'Z') || src[i] === '_') {
      let id = '';
      while (i < n && ((src[i] >= 'a' && src[i] <= 'z') || (src[i] >= 'A' && src[i] <= 'Z') ||
             (src[i] >= '0' && src[i] <= '9') || src[i] === '_' || src[i] === '?')) {
        id += src[i]; i++; col++;
      }
      if (KEYWORDS[id] !== undefined) {
        if (id === 'true') token(T.BOOL, true);
        else if (id === 'false') token(T.BOOL, false);
        else token(KEYWORDS[id], id);
      } else { token(T.IDENT, id); }
      continue;
    }

    // Three-char operators
    if (i + 2 < n) {
      const three = src[i] + src[i+1] + src[i+2];
      if (three === '...') { token(T.SPREAD, '...'); i += 3; col += 3; continue; }
    }

    // Two-char operators
    if (i + 1 < n) {
      const two = src[i] + src[i+1];
      const twoMap = {
        '->': T.ARROW, '|>': T.PIPE, '=>': T.FATARROW,
        '==': T.EQ, '!=': T.NEQ, '<=': T.LTE, '>=': T.GTE,
        '**': T.POWER, '..': T.RANGE, '?|': T.QUESTPIPE,
        '||': T.BARBAR, '<~': T.CHAN_ARROW
      };
      if (twoMap[two]) { token(twoMap[two], two); i += 2; col += 2; continue; }
    }

    // Lambda bar / union pipe: '|' that isn't '|>' or '||'
    if (src[i] === '|' && src[i+1] !== '>' && src[i+1] !== '|') {
      token(T.UNION_PIPE, '|'); i++; col++; continue;
    }

    // Single-char
    const singles = {
      '(': T.LPAREN, ')': T.RPAREN, '{': T.LBRACE, '}': T.RBRACE,
      '[': T.LBRACK, ']': T.RBRACK, ',': T.COMMA, '.': T.DOT,
      ':': T.COLON, '=': T.ASSIGN, '+': T.PLUS, '-': T.MINUS,
      '*': T.STAR, '/': T.SLASH, '%': T.MOD, '<': T.LT,
      '>': T.GT, '?': T.QUEST
    };
    if (singles[src[i]]) { token(singles[src[i]], src[i]); i++; col++; continue; }

    i++; col++;
  }

  token(T.EOF, null);

  // v1.0: Post-process — remove NL before continuation tokens (|>, ., ), ], })
  const CONTINUE_AFTER = new Set([T.PIPE, T.DOT, T.RPAREN, T.RBRACK, T.RBRACE, T.ELSE, T.ARROW, T.FATARROW]);
  const filtered = [];
  for (let j = 0; j < tokens.length; j++) {
    if (tokens[j].t === T.NL && j + 1 < tokens.length && CONTINUE_AFTER.has(tokens[j + 1].t)) {
      continue; // skip this NL — it's before a continuation token
    }
    filtered.push(tokens[j]);
  }
  return filtered;
}

module.exports = { lex, T, KEYWORDS };
