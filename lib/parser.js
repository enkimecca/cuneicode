'use strict';

const { T } = require('./lexer');
const { N } = require('./ast');

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
    this.errors = [];  // v1.2: error recovery — collect errors instead of throwing
    this.panicMode = false;
  }

  peek()   { return this.tokens[this.pos] || { t: T.EOF, v: '', line: 0, col: 0 }; }
  at(t)    { return this.peek().t === t; }
  eat(t) {
    const tok = this.peek();
    if (tok.t !== t) throw this.error(`Expected ${t} but got ${tok.t} ('${tok.v}')`);
    return this.tokens[this.pos++];
  }
  tryEat(t) { if (this.at(t)) { this.pos++; return true; } return false; }
  skipNL()  { while (this.at(T.NL)) this.pos++; }

  // v1.2: Location tracking — stamp line/col on AST nodes
  _loc() { const t = this.peek(); return { line: t.line, col: t.col }; }
  _stamp(node) { const t = this.tokens[Math.max(0, this.pos - 1)]; node.line = t.line; node.col = t.col; return node; }

  error(msg) {
    const tok = this.peek();
    const err = new Error(`[line ${tok.line || '?'}, col ${tok.col || '?'}] ${msg}`);
    err.line = tok.line; err.col = tok.col;
    return err;
  }

  // v1.2: Error recovery — skip to next statement boundary
  _recover() {
    this.panicMode = true;
    while (!this.at(T.EOF)) {
      if (this.at(T.NL) || this.at(T.RBRACE)) { this.pos++; this.panicMode = false; return; }
      const t = this.peek().t;
      if ([T.MARK, T.SEAL, T.FROZEN, T.CHISEL, T.WHEN, T.CYCLE, T.WHILST, T.INSCRIBE, T.FORM, T.ENGRAVE].includes(t)) {
        this.panicMode = false; return;
      }
      this.pos++;
    }
  }

  // ── Entry Point ──
  parse() {
    const body = [];
    this.skipNL();
    while (!this.at(T.EOF)) {
      body.push(this.statement());
      this.skipNL();
    }
    return { type: N.PROGRAM, body };
  }

  // ── Block ──
  block() {
    this.eat(T.LBRACE);
    this.skipNL();
    const stmts = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      stmts.push(this.statement());
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.BLOCK, body: stmts };
  }

  // ── Statement ──
  statement() {
    this.skipNL();
    const p = this.peek();
    const loc = this._loc(); // capture position before parsing
    let node;
    switch (p.t) {
      // v1.2: Doc comments — attach to next declaration
      case T.DOC: {
        const docLines = [];
        while (this.at(T.DOC)) {
          docLines.push(this.eat(T.DOC).v);
          this.skipNL();
        }
        const decl = this.statement();
        decl._doc = docLines;
        return decl;
      }
      case T.TABLET:   node = this.tabletDecl(); break;
      case T.MARK:     node = this.markDecl(); break;
      case T.SEAL:     node = this.sealDecl(); break;
      case T.FROZEN:   node = this.frozenDecl(); break;
      case T.CHISEL:   node = this.chiselDecl(); break;
      // v1.2: async chisel
      case T.ASYNC: {
        this.pos++;
        node = this.chiselDecl();
        node.type = N.ASYNC_CHISEL;
        node.isAsync = true;
        break;
      }
      case T.INSCRIBE: node = this.inscribeStmt(); break;
      case T.READ:     node = this.readStmt(); break;
      case T.GIVE:     node = this.giveStmt(); break;
      case T.WHEN:     node = this.whenStmt(); break;
      case T.CYCLE:    node = this.cycleStmt(); break;
      case T.WHILST:   node = this.whilstStmt(); break;
      case T.CARVE:    node = this.carveStmt(); break;
      case T.ATTEMPT:  node = this.attemptStmt(); break;
      case T.BREAK:    this.pos++; node = { type: N.BREAK }; break;
      case T.SKIP:     this.pos++; node = { type: N.SKIP }; break;
      case T.SHATTER: {
        this.pos++;
        const expr = this.expression();
        node = { type: N.SHATTER_THROW, value: expr }; break;
      }
      case T.FORM:     node = this.formDecl(); break;
      case T.ENGRAVE:  node = this.engraveDecl(); break;
      case T.OATH:     node = this.oathDecl(); break;
      case T.SWEAR:    node = this.swearDecl(); break;
      case T.SUMMON:   node = this.summonDecl(); break;
      case T.TRIAL:    node = this.trialDecl(); break;
      case T.YIELD:    node = this.yieldStmt(); break;
      case T.DEFER:    node = this.deferStmt(); break;
      case T.SELECT:   node = this.selectStmt(); break;
      default:
        node = this.exprStatement(); break;
    }
    // v1.2: Stamp line/col on every statement node
    if (node && !node.line) { node.line = loc.line; node.col = loc.col; }
    return node;
  }

  // v1.2: select { face <~ ch => { ... }, face ch <~ val => { ... } }
  selectStmt() {
    this.eat(T.SELECT);
    this.skipNL();
    this.eat(T.LBRACE);
    this.skipNL();
    const arms = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      this.eat(T.FACE);
      if (this.at(T.CHAN_ARROW)) {
        // Receive arm: face <~ ch => { body } or face val = <~ ch => { body }
        this.pos++;
        const chExpr = this.expression();
        let bindName = null;
        if (this.tryEat(T.ARROW) || this.tryEat(T.FATARROW)) {
          // check if prev token was ident for binding
        }
        this.skipNL();
        const body = this.block();
        arms.push({ op: 'receive', channel: chExpr, bindName, body });
      } else {
        // Could be: face ch <~ val => { body } (send) or face name = <~ ch => { body }
        const first = this.expression();
        if (this.at(T.CHAN_ARROW)) {
          // Send arm: face ch <~ value => { body }
          this.pos++;
          const value = this.expression();
          this.skipNL();
          const body = this.block();
          arms.push({ op: 'send', channel: first, value, body });
        } else {
          // Receive with binding: face name = <~ ch
          this.skipNL();
          const body = this.block();
          arms.push({ op: 'receive', channel: first, bindName: null, body });
        }
      }
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.SELECT, arms };
  }

  // ── Declarations ──
  tabletDecl() {
    this.eat(T.TABLET);
    const name = this.eat(T.IDENT).v;
    this.skipNL();
    const body = this.block();
    return { type: N.TABLET, name, body };
  }

  markDecl() {
    this.eat(T.MARK);
    // v1.0: Check for destructuring patterns
    if (this.at(T.LBRACK)) return this.destructReedDecl(false);
    if (this.at(T.LBRACE)) return this.destructClayDecl(false);
    const name = this.eat(T.IDENT).v;
    let typeAnnot = null;
    if (this.tryEat(T.COLON)) typeAnnot = this.typeAnnotation();
    this.eat(T.ASSIGN);
    const value = this.expression();
    return { type: N.MARK, name, typeAnnot, value, sealed: false };
  }

  sealDecl() {
    this.eat(T.SEAL);
    if (this.at(T.LBRACK)) return this.destructReedDecl(true);
    if (this.at(T.LBRACE)) return this.destructClayDecl(true);
    const name = this.eat(T.IDENT).v;
    let typeAnnot = null;
    if (this.tryEat(T.COLON)) typeAnnot = this.typeAnnotation();
    this.eat(T.ASSIGN);
    const value = this.expression();
    return { type: N.SEAL, name, typeAnnot, value, sealed: true };
  }

  // v1.0: Frozen (deep immutable)
  frozenDecl() {
    this.eat(T.FROZEN);
    const name = this.eat(T.IDENT).v;
    let typeAnnot = null;
    if (this.tryEat(T.COLON)) typeAnnot = this.typeAnnotation();
    this.eat(T.ASSIGN);
    const value = this.expression();
    return { type: N.FROZEN, name, typeAnnot, value };
  }

  // v1.0: Reed destructuring  mark [a, b, ...rest] = expr
  destructReedDecl(sealed) {
    this.eat(T.LBRACK);
    const names = [];
    let restName = null;
    while (!this.at(T.RBRACK) && !this.at(T.EOF)) {
      if (this.at(T.SPREAD)) {
        this.pos++;
        restName = this.eat(T.IDENT).v;
      } else {
        names.push(this.eat(T.IDENT).v);
      }
      this.tryEat(T.COMMA);
    }
    this.eat(T.RBRACK);
    this.eat(T.ASSIGN);
    const value = this.expression();
    return { type: N.DESTRUCT_REED, names, restName, value, sealed };
  }

  // v1.0: Clay destructuring  mark {x, y} = expr
  destructClayDecl(sealed) {
    this.eat(T.LBRACE);
    const names = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      names.push(this.eat(T.IDENT).v);
      this.tryEat(T.COMMA);
    }
    this.eat(T.RBRACE);
    this.eat(T.ASSIGN);
    const value = this.expression();
    return { type: N.DESTRUCT_CLAY, names, value, sealed };
  }

  typeAnnotation() {
    let typeName = this.eat(T.IDENT).v;
    if (this.tryEat(T.LBRACK)) {
      let depth = 1;
      while (depth > 0 && !this.at(T.EOF)) {
        if (this.at(T.LBRACK)) depth++;
        if (this.at(T.RBRACK)) depth--;
        if (depth > 0) this.pos++;
      }
      this.eat(T.RBRACK);
    }
    // v1.2: Union types — num | str | bool
    if (this.at(T.UNION_PIPE)) {
      const types = [typeName];
      while (this.tryEat(T.UNION_PIPE)) {
        types.push(this.eat(T.IDENT).v);
      }
      // v2.0: Refinement on union
      if (this.at(T.IDENT) && this.peek().v === 'where') {
        this.pos++;
        const constraint = this.expression();
        return { __union: true, types, __refinement: constraint };
      }
      return { __union: true, types };
    }
    // v2.0: Refinement types — num where x > 0
    if (this.at(T.IDENT) && this.peek().v === 'where') {
      this.pos++;
      const constraint = this.expression();
      return { __refined: true, base: typeName, constraint };
    }
    return typeName;
  }

  chiselDecl() {
    this.eat(T.CHISEL);
    const isLambda = !this.at(T.IDENT);
    const name = isLambda ? null : this.eat(T.IDENT).v;
    this.eat(T.LPAREN);
    const params = [];
    const paramTypes = [];
    const defaults = [];
    while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
      // v1.0: spread parameter
      let isRest = false;
      if (this.at(T.SPREAD)) { this.pos++; isRest = true; }
      const pn = this.eat(T.IDENT).v;
      let ptype = null;
      if (this.tryEat(T.COLON)) ptype = this.typeAnnotation();
      // v1.0: default parameters
      let def = null;
      if (this.tryEat(T.ASSIGN)) def = this.expression();
      params.push(isRest ? '...' + pn : pn);
      paramTypes.push(ptype);
      defaults.push(def);
      this.tryEat(T.COMMA);
    }
    this.eat(T.RPAREN);
    let returnType = null;
    if (this.tryEat(T.ARROW)) {
      this.skipNL();
      if (this.at(T.IDENT)) returnType = this.typeAnnotation();
    }
    this.skipNL();
    const body = this.block();
    return { type: N.CHISEL, name, params, paramTypes, defaults, returnType, body };
  }

  formDecl() {
    this.eat(T.FORM);
    const name = this.eat(T.IDENT).v;
    this.skipNL();
    this.eat(T.LBRACE);
    this.skipNL();
    const fields = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      const fname = this.eat(T.IDENT).v;
      this.eat(T.COLON);
      const ftype = this.eat(T.IDENT).v;
      fields.push({ name: fname, type: ftype });
      this.tryEat(T.COMMA);
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.FORM, name, fields };
  }

  engraveDecl() {
    this.eat(T.ENGRAVE);
    const name = this.eat(T.IDENT).v;
    if (this.tryEat(T.LBRACK)) {
      while (!this.at(T.RBRACK) && !this.at(T.EOF)) this.pos++;
      this.eat(T.RBRACK);
    }
    this.skipNL();
    this.eat(T.LBRACE);
    this.skipNL();
    const variants = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      const vname = this.eat(T.IDENT).v;
      const vfields = [];
      if (this.tryEat(T.LPAREN)) {
        while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
          const fn = this.eat(T.IDENT).v;
          this.eat(T.COLON);
          this.typeAnnotation();
          vfields.push(fn);
          this.tryEat(T.COMMA);
        }
        this.eat(T.RPAREN);
      }
      variants.push({ name: vname, fields: vfields });
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.ENGRAVE, name, variants };
  }

  oathDecl() {
    this.eat(T.OATH);
    const name = this.eat(T.IDENT).v;
    this.skipNL();
    this.eat(T.LBRACE);
    this.skipNL();
    const methods = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      this.eat(T.CHISEL);
      const mname = this.eat(T.IDENT).v;
      this.eat(T.LPAREN);
      const mparams = [];
      while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
        const pn = this.eat(T.IDENT).v;
        if (this.tryEat(T.COLON)) this.typeAnnotation();
        mparams.push(pn);
        this.tryEat(T.COMMA);
      }
      this.eat(T.RPAREN);
      if (this.tryEat(T.ARROW)) {
        this.skipNL();
        if (this.at(T.IDENT)) this.typeAnnotation();
      }
      this.skipNL();
      let mbody = null;
      if (this.at(T.LBRACE)) mbody = this.block();
      methods.push({ name: mname, params: mparams, body: mbody });
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.OATH, name, methods };
  }

  swearDecl() {
    this.eat(T.SWEAR);
    const oathName = this.eat(T.IDENT).v;
    this.eat(T.FOR);
    const targetName = this.eat(T.IDENT).v;
    this.skipNL();
    this.eat(T.LBRACE);
    this.skipNL();
    const methods = [];
    while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
      this.eat(T.CHISEL);
      const mname = this.eat(T.IDENT).v;
      this.eat(T.LPAREN);
      const mparams = [];
      while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
        const pn = this.eat(T.IDENT).v;
        if (this.tryEat(T.COLON)) this.typeAnnotation();
        mparams.push(pn);
        this.tryEat(T.COMMA);
      }
      this.eat(T.RPAREN);
      if (this.tryEat(T.ARROW)) {
        this.skipNL();
        if (this.at(T.IDENT)) this.typeAnnotation();
      }
      this.skipNL();
      const mbody = this.block();
      methods.push({ name: mname, params: mparams, body: mbody });
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.SWEAR, oathName, targetName, methods };
  }

  summonDecl() {
    this.eat(T.SUMMON);
    if (this.at(T.LBRACE)) {
      this.pos++;
      const names = [];
      while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
        names.push(this.eat(T.IDENT).v);
        this.tryEat(T.COMMA);
      }
      this.eat(T.RBRACE);
      this.eat(T.FROM);
      const source = this.eat(T.IDENT).v;
      return { type: N.SUMMON, kind: 'named', names, source };
    }
    const source = this.eat(T.IDENT).v;
    let alias = null;
    if (this.tryEat(T.AS)) alias = this.eat(T.IDENT).v;
    return { type: N.SUMMON, kind: 'module', source, alias, names: source };
  }

  // v1.0: Trial (test framework)
  trialDecl() {
    this.eat(T.TRIAL);
    const name = this.at(T.STR) ? this.eat(T.STR).v : this.eat(T.IDENT).v;
    this.skipNL();
    const body = this.block();
    return { type: N.TRIAL, name, body };
  }

  // v1.0: Yield
  yieldStmt() {
    this.eat(T.YIELD);
    if (this.at(T.STAR)) {
      this.pos++;
      return { type: N.YIELD_FROM, value: this.expression() };
    }
    const value = this.expression();
    return { type: N.YIELD, value };
  }

  // v1.0: Defer
  deferStmt() {
    this.eat(T.DEFER);
    const body = this.at(T.LBRACE) ? this.block() : { type: N.BLOCK, body: [this.statement()] };
    return { type: N.DEFER, body };
  }

  // ── Statements ──
  inscribeStmt() {
    this.eat(T.INSCRIBE);
    const value = this.expression();
    return { type: N.INSCRIBE, value };
  }

  readStmt() {
    this.eat(T.READ);
    const name = this.eat(T.IDENT).v;
    let prompt = null;
    if (this.at(T.STR) || this.at(T.IDENT) || this.at(T.NUMSTR)) prompt = this.expression();
    return { type: N.READ, name, prompt };
  }

  giveStmt() {
    this.eat(T.GIVE);
    return { type: N.GIVE, value: this.expression() };
  }

  whenStmt() {
    this.eat(T.WHEN);
    const cond = this.expression();
    this.skipNL();
    const body = this.block();
    this.skipNL();
    let elseBody = null;
    if (this.tryEat(T.ELSE)) {
      this.skipNL();
      if (this.at(T.WHEN)) {
        elseBody = this.whenStmt();
      } else {
        elseBody = this.block();
      }
    }
    return { type: N.WHEN, cond, body, elseBody };
  }

  cycleStmt() {
    this.eat(T.CYCLE);
    const varName = this.eat(T.IDENT).v;
    if (this.tryEat(T.FROM)) {
      const start = this.expression();
      this.eat(T.TO);
      const end = this.expression();
      this.skipNL();
      const body = this.block();
      return { type: N.CYCLE_RANGE, varName, start, end, body };
    }
    this.eat(T.IN);
    const iter = this.expression();
    this.skipNL();
    const body = this.block();
    return { type: N.CYCLE_IN, varName, iter, body };
  }

  whilstStmt() {
    this.eat(T.WHILST);
    const cond = this.expression();
    this.skipNL();
    const body = this.block();
    return { type: N.WHILST, cond, body };
  }

  // v1.0: Enhanced carve with guard clauses and destructuring
  carveStmt() {
    this.eat(T.CARVE);
    const subject = this.expression();
    this.eat(T.LBRACE);
    this.skipNL();
    const faces = [];
    while (this.at(T.FACE)) {
      this.eat(T.FACE);
      let pattern = null;
      const parsePatternNum = () => {
        let neg = false;
        if (this.at(T.MINUS)) { this.pos++; neg = true; }
        const tok = this.peek();
        let val;
        if (tok.t === T.NUMSTR) { this.pos++; val = tok.v; }
        else if (tok.t === T.NUM) { this.pos++; val = tok.v; }
        else throw this.error('Expected number in pattern');
        return neg ? '-' + val : val;
      };

      if ((this.at(T.NUMSTR) || this.at(T.NUM)) || (this.at(T.MINUS) && this.tokens[this.pos + 1] && (this.tokens[this.pos + 1].t === T.NUMSTR || this.tokens[this.pos + 1].t === T.NUM))) {
        const lo = parsePatternNum();
        if (this.tryEat(T.RANGE)) {
          const hi = parsePatternNum();
          pattern = { kind: 'range', lo, hi };
        } else {
          pattern = { kind: 'value', val: lo };
        }
      } else if (this.at(T.STR)) {
        pattern = { kind: 'value', val: this.eat(T.STR).v };
      } else if (this.at(T.BOOL)) {
        pattern = { kind: 'value', val: this.eat(T.BOOL).v };
      } else if (this.at(T.IDENT)) {
        const id = this.eat(T.IDENT).v;
        if (id === '_') pattern = { kind: 'wildcard' };
        else if (this.at(T.LBRACE)) {
          // v1.0: Destructuring pattern  SomeForm{ field1, field2 }
          this.pos++;
          const fields = [];
          while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
            fields.push(this.eat(T.IDENT).v);
            this.tryEat(T.COMMA);
          }
          this.eat(T.RBRACE);
          pattern = { kind: 'destruct', variant: id, fields };
        } else {
          pattern = { kind: 'binding', name: id };
        }
      } else if (this.at(T.NONE)) {
        this.pos++;
        pattern = { kind: 'value', val: null };
      } else {
        pattern = { kind: 'wildcard' };
      }

      // v1.0: Guard clause  face n when n > 0 ->
      let guard = null;
      if (this.at(T.WHEN)) {
        this.pos++;
        guard = this.expression();
      }

      this.eat(T.ARROW);
      let body;
      if (this.at(T.LBRACE)) {
        body = this.block();
      } else {
        const stmt = this.statement();
        body = { type: N.BLOCK, body: [stmt] };
      }
      faces.push({ type: N.FACE, pattern, guard, body });
      this.skipNL();
    }
    this.eat(T.RBRACE);
    return { type: N.CARVE, subject, faces };
  }

  attemptStmt() {
    this.eat(T.ATTEMPT);
    const tryBody = this.block();
    this.skipNL();
    let catchBody = null, catchVar = null;
    if (this.tryEat(T.SHATTER)) {
      catchVar = this.at(T.IDENT) ? this.eat(T.IDENT).v : 'err';
      catchBody = this.block();
    }
    return { type: N.ATTEMPT, tryBody, catchVar, catchBody };
  }

  exprStatement() {
    const expr = this.expression();
    if (expr.type === N.IDENT && this.tryEat(T.ASSIGN)) {
      return { type: N.ASSIGN, name: expr.name, value: this.expression() };
    }
    if (expr.type === N.MEMBER && this.tryEat(T.ASSIGN)) {
      return { type: N.ASSIGN, name: expr, value: this.expression(), isMember: true };
    }
    if (expr.type === N.INDEX && this.tryEat(T.ASSIGN)) {
      return { type: N.ASSIGN, name: expr, value: this.expression(), isIndex: true };
    }
    // v1.2: ch <~ value — send to channel
    if (this.at(T.CHAN_ARROW)) {
      this.pos++;
      const value = this.expression();
      return { type: N.SEND, channel: expr, value };
    }
    return expr;
  }

  // ── Expressions (precedence climbing) ──
  expression() { return this.pipe(); }

  pipe() {
    let left = this.or_expr();
    while (this.at(T.PIPE)) {
      this.pos++;
      const fn = this.primary();
      let extraArgs = [];
      if (this.at(T.LPAREN)) {
        this.pos++;
        while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
          extraArgs.push(this.expression());
          this.tryEat(T.COMMA);
        }
        this.eat(T.RPAREN);
      }
      left = { type: N.PIPE, left, fn, extraArgs };
    }
    return left;
  }

  or_expr() {
    let left = this.and_expr();
    while (this.at(T.OR)) { this.pos++; left = { type: N.BINARY, op: 'or', left, right: this.and_expr() }; }
    return left;
  }

  and_expr() {
    let left = this.equality();
    while (this.at(T.AND)) { this.pos++; left = { type: N.BINARY, op: 'and', left, right: this.equality() }; }
    return left;
  }

  equality() {
    let left = this.comparison();
    while (this.at(T.EQ) || this.at(T.NEQ)) {
      const op = this.tokens[this.pos++].v;
      left = { type: N.BINARY, op, left, right: this.comparison() };
    }
    return left;
  }

  comparison() {
    let left = this.addition();
    while (this.at(T.LT) || this.at(T.GT) || this.at(T.LTE) || this.at(T.GTE)) {
      const op = this.tokens[this.pos++].v;
      left = { type: N.BINARY, op, left, right: this.addition() };
    }
    return left;
  }

  addition() {
    let left = this.multiplication();
    while (this.at(T.PLUS) || this.at(T.MINUS)) {
      const op = this.tokens[this.pos++].v;
      left = { type: N.BINARY, op, left, right: this.multiplication() };
    }
    return left;
  }

  multiplication() {
    let left = this.power();
    while (this.at(T.STAR) || this.at(T.SLASH) || this.at(T.MOD)) {
      const op = this.tokens[this.pos++].v;
      left = { type: N.BINARY, op, left, right: this.power() };
    }
    return left;
  }

  power() {
    let left = this.unary();
    if (this.at(T.POWER)) {
      this.pos++;
      left = { type: N.BINARY, op: '**', left, right: this.power() };
    }
    return left;
  }

  unary() {
    if (this.at(T.NOT)) { this.pos++; return { type: N.UNARY, op: 'not', operand: this.unary() }; }
    if (this.at(T.MINUS)) { this.pos++; return { type: N.UNARY, op: '-', operand: this.unary() }; }
    // v1.2: await expression
    if (this.at(T.AWAIT)) { this.pos++; return { type: N.AWAIT_EXPR, expr: this.unary() }; }
    // v1.2: spawn expression
    if (this.at(T.SPAWN)) { this.pos++; return { type: N.SPAWN, expr: this.unary() }; }
    // v1.2: <~ ch — receive from channel (prefix)
    if (this.at(T.CHAN_ARROW)) { this.pos++; return { type: N.RECEIVE, channel: this.unary() }; }
    return this.postfix();
  }

  postfix() {
    let node = this.primary();
    while (true) {
      if (this.at(T.DOT)) {
        this.pos++;
        // v1.2 FIX: After '.', any word-like token is a property name (Fs.read, obj.type, etc.)
        const tok = this.peek();
        let prop;
        if (tok.t === T.IDENT) {
          prop = this.tokens[this.pos++].v;
        } else if (tok.t !== T.EOF && tok.v && /^[a-zA-Z_]/.test(String(tok.v))) {
          prop = String(this.tokens[this.pos++].v);
        } else {
          prop = this.eat(T.IDENT).v;
        }
        if (this.at(T.LPAREN)) {
          this.pos++;
          const args = [];
          while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
            if (this.at(T.SPREAD)) { this.pos++; args.push({ type: N.SPREAD, expr: this.expression() }); }
            else args.push(this.expression());
            this.tryEat(T.COMMA);
          }
          this.eat(T.RPAREN);
          node = { type: N.CALL, callee: { type: N.MEMBER, object: node, prop }, args };
        } else {
          node = { type: N.MEMBER, object: node, prop };
        }
      } else if (this.at(T.LPAREN) && (node.type === N.IDENT || node.type === N.MEMBER)) {
        this.pos++;
        const args = [];
        while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
          if (this.at(T.SPREAD)) { this.pos++; args.push({ type: N.SPREAD, expr: this.expression() }); }
          else args.push(this.expression());
          this.tryEat(T.COMMA);
        }
        this.eat(T.RPAREN);
        node = { type: N.CALL, callee: node, args };
      } else if (this.at(T.LBRACK)) {
        this.pos++;
        const index = this.expression();
        this.eat(T.RBRACK);
        node = { type: N.INDEX, object: node, index };
      } else if (this.at(T.QUESTPIPE)) {
        this.pos++;
        node = { type: N.GLYPH_DEFAULT, operand: node, defaultVal: this.unary() };
      } else if (this.at(T.QUEST) && !this.at(T.QUESTPIPE)) {
        this.pos++;
        node = { type: N.GLYPH_UNWRAP, operand: node };
      } else break;
    }
    return node;
  }

  primary() {
    const p = this.peek();

    // v1.0 FIX: NUMSTR carries raw string for exact parsing
    if (p.t === T.NUMSTR) { this.pos++; return { type: N.NUM_LIT, value: p.v, raw: true }; }
    if (p.t === T.NUM)    { this.pos++; return { type: N.NUM_LIT, value: p.v }; }
    if (p.t === T.BOOL)   { this.pos++; return { type: N.BOOL_LIT, value: p.v }; }
    if (p.t === T.NONE)   { this.pos++; return { type: N.NONE_LIT, value: null }; }
    if (p.t === T.STR) {
      this.pos++;
      if (p.v.includes('${')) return { type: N.INTERPOLATED, raw: p.v };
      return { type: N.STR_LIT, value: p.v };
    }
    if (p.t === T.IDENT)  { this.pos++; return { type: N.IDENT, name: p.v }; }
    if (p.t === T.SELF)   { this.pos++; return { type: N.IDENT, name: '__self__' }; }

    // v1.1: Lambda via 'scribe' keyword  scribe(x) => expr  or  scribe(x, y) => { ... }
    if (p.t === T.SCRIBE) {
      return this.scrbeExpr();
    }

    // v0.x backward-compat: |x| lambda (emits deprecation hint via node flag)
    if (p.t === T.UNION_PIPE) {
      return this.lambdaExpr();
    }

    if (p.t === T.LPAREN) {
      this.pos++;
      const expr = this.expression();
      this.eat(T.RPAREN);
      return expr;
    }

    // Reed literal [...]
    if (p.t === T.LBRACK) {
      this.pos++;
      const elements = [];
      while (!this.at(T.RBRACK) && !this.at(T.EOF)) {
        this.skipNL();
        if (this.at(T.SPREAD)) {
          this.pos++;
          elements.push({ type: N.SPREAD, expr: this.expression() });
        } else {
          elements.push(this.expression());
        }
        this.tryEat(T.COMMA);
        this.skipNL();
      }
      this.eat(T.RBRACK);
      return { type: N.REED_LIT, elements };
    }

    // Clay literal clay{ key: val, ... }
    if (p.t === T.CLAY) {
      this.pos++;
      this.eat(T.LBRACE);
      this.skipNL();
      const entries = [];
      while (!this.at(T.RBRACE) && !this.at(T.EOF)) {
        if (this.at(T.SPREAD)) {
          this.pos++;
          entries.push({ spread: true, value: this.expression() });
        } else {
          let key;
          if (this.at(T.IDENT)) key = this.eat(T.IDENT).v;
          else if (this.at(T.STR)) key = this.eat(T.STR).v;
          // v1.2 FIX: Accept any keyword/token as a clay key when followed by ':'
          // This handles clay{mark: "x", true: "BOOL", and: "AND", yield: "YIELD"}
          else if (this.pos + 1 < this.tokens.length && this.tokens[this.pos + 1].t === T.COLON) {
            key = String(this.tokens[this.pos++].v);
          }
          else throw this.error('Clay key must be identifier or string');
          this.eat(T.COLON);
          const val = this.expression();
          entries.push({ key, value: val });
        }
        this.tryEat(T.COMMA);
        this.skipNL();
      }
      this.eat(T.RBRACE);
      return { type: N.CLAY_LIT, entries };
    }

    if (p.t === T.CHISEL) return this.chiselDecl();
    if (p.t === T.NL) { this.pos++; return this.primary(); }
    throw this.error(`Unexpected token: ${p.t} ('${p.v}')`);
  }

  // v1.1: Primary lambda syntax  scribe(x) => expr  or  scribe(x, y) => { ... }
  scrbeExpr() {
    this.eat(T.SCRIBE);
    this.eat(T.LPAREN);
    const params = [];
    while (!this.at(T.RPAREN) && !this.at(T.EOF)) {
      if (this.at(T.SPREAD)) { this.pos++; params.push('...' + this.eat(T.IDENT).v); }
      else params.push(this.eat(T.IDENT).v);
      this.tryEat(T.COMMA);
    }
    this.eat(T.RPAREN);
    this.skipNL();
    this.eat(T.FATARROW); // =>
    this.skipNL();
    let body;
    if (this.at(T.LBRACE)) {
      body = this.block();
    } else {
      const expr = this.expression();
      body = { type: N.BLOCK, body: [{ type: N.GIVE, value: expr }] };
    }
    return { type: N.LAMBDA, params, body };
  }

  // v0.x legacy lambda  |x| expr  (still supported, prints deprecation if --warn-legacy)
  lambdaExpr() {
    this.eat(T.UNION_PIPE); // opening |
    const params = [];
    while (!this.at(T.UNION_PIPE) && !this.at(T.EOF)) {
      if (this.at(T.SPREAD)) { this.pos++; params.push('...' + this.eat(T.IDENT).v); }
      else params.push(this.eat(T.IDENT).v);
      this.tryEat(T.COMMA);
    }
    this.eat(T.UNION_PIPE); // closing |
    this.skipNL();
    let body;
    if (this.at(T.LBRACE)) {
      body = this.block();
    } else {
      const expr = this.expression();
      body = { type: N.BLOCK, body: [{ type: N.GIVE, value: expr }] };
    }
    return { type: N.LAMBDA, params, body, legacy: true };
  }
}

module.exports = { Parser };
