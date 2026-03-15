'use strict';

/**
 * Cuneicode Symbol Index — v1.2
 *
 * Walks the AST and builds a symbol table mapping every identifier
 * to its definition location and all reference locations.
 *
 * Used by: LSP (go-to-definition, find-references, rename, document-symbols)
 */

const { N } = require('./ast');

class SymbolIndex {
  constructor() {
    this.definitions = new Map();  // name → { kind, line, col, endCol, params?, returnType? }
    this.references  = new Map();  // name → [{ line, col, endCol }]
    this.scopes      = [new Set()]; // stack of scope-local names
    this.docComments = new Map();  // name → string[]
  }

  _pushScope() { this.scopes.push(new Set()); }
  _popScope()  { this.scopes.pop(); }
  _currentScope() { return this.scopes[this.scopes.length - 1]; }

  _addDef(name, kind, line, col, extra = {}) {
    if (!name) return;
    this.definitions.set(name, { kind, line, col, endCol: col + name.length, ...extra });
    this._currentScope().add(name);
    if (!this.references.has(name)) this.references.set(name, []);
  }

  _addRef(name, line, col) {
    if (!name) return;
    if (!this.references.has(name)) this.references.set(name, []);
    this.references.get(name).push({ line, col, endCol: col + name.length });
  }

  /**
   * Build the index from a parsed AST and original source.
   */
  build(ast, source) {
    const lines = source.split('\n');
    this._walkBlock(ast.body || [], lines);
    return this;
  }

  _walkBlock(stmts, lines) {
    for (const node of stmts) {
      this._walkNode(node, lines);
    }
  }

  _walkNode(node, lines) {
    if (!node || !node.type) return;

    switch (node.type) {
      case N.CHISEL:
      case N.ASYNC_CHISEL: {
        const line = this._findLine(node, lines);
        if (node.name) {
          this._addDef(node.name, node.type === N.ASYNC_CHISEL ? 'async chisel' : 'chisel', line, 0, {
            params: node.params,
            paramTypes: node.paramTypes,
            returnType: node.returnType
          });
        }
        if (node._doc) this.docComments.set(node.name, node._doc);
        this._pushScope();
        for (const p of (node.params || [])) {
          const clean = p.startsWith('...') ? p.slice(3) : p;
          this._addDef(clean, 'parameter', line, 0);
        }
        this._walkBlock(node.body?.body || [], lines);
        this._popScope();
        break;
      }

      case N.MARK:
      case N.SEAL:
      case N.FROZEN: {
        const line = this._findLine(node, lines);
        if (node.name) this._addDef(node.name, node.type.toLowerCase(), line, 0);
        if (node._doc) this.docComments.set(node.name, node._doc);
        this._walkNode(node.value, lines);
        break;
      }

      case N.FORM: {
        const line = this._findLine(node, lines);
        this._addDef(node.name, 'form', line, 0, { fields: node.fields });
        if (node._doc) this.docComments.set(node.name, node._doc);
        break;
      }

      case N.ENGRAVE: {
        const line = this._findLine(node, lines);
        this._addDef(node.name, 'engrave', line, 0);
        if (node._doc) this.docComments.set(node.name, node._doc);
        for (const v of (node.variants || [])) {
          this._addDef(v.name, 'variant', line, 0);
        }
        break;
      }

      case N.OATH: {
        const line = this._findLine(node, lines);
        this._addDef(node.name, 'oath', line, 0);
        if (node._doc) this.docComments.set(node.name, node._doc);
        break;
      }

      case N.IDENT: {
        const line = this._findLine(node, lines);
        this._addRef(node.name, line, 0);
        break;
      }

      case N.CALL: {
        this._walkNode(node.callee, lines);
        for (const arg of (node.args || [])) this._walkNode(arg, lines);
        break;
      }

      case N.BINARY: {
        this._walkNode(node.left, lines);
        this._walkNode(node.right, lines);
        break;
      }

      case N.UNARY:
        this._walkNode(node.operand, lines);
        break;

      case N.MEMBER:
        this._walkNode(node.object, lines);
        break;

      case N.INDEX:
        this._walkNode(node.object, lines);
        this._walkNode(node.index, lines);
        break;

      case N.PIPE:
        this._walkNode(node.left, lines);
        this._walkNode(node.fn || node.right, lines);
        break;

      case N.WHEN:
        this._walkNode(node.cond, lines);
        this._walkBlock(node.body?.body || [], lines);
        if (node.elseBody) this._walkBlock(node.elseBody?.body || [], lines);
        break;

      case N.CYCLE_RANGE: {
        const line = this._findLine(node, lines);
        this._pushScope();
        this._addDef(node.varName, 'loop-var', line, 0);
        this._walkNode(node.start, lines);
        this._walkNode(node.end, lines);
        this._walkBlock(node.body?.body || [], lines);
        this._popScope();
        break;
      }

      case N.CYCLE_IN: {
        const line = this._findLine(node, lines);
        this._pushScope();
        this._addDef(node.varName, 'loop-var', line, 0);
        this._walkNode(node.iter, lines);
        this._walkBlock(node.body?.body || [], lines);
        this._popScope();
        break;
      }

      case N.WHILST:
        this._walkNode(node.condition, lines);
        this._walkBlock(node.body?.body || [], lines);
        break;

      case N.ATTEMPT:
        this._walkBlock(node.tryBody?.body || [], lines);
        if (node.catchBody) {
          this._pushScope();
          if (node.catchVar) this._addDef(node.catchVar, 'catch-var', 0, 0);
          this._walkBlock(node.catchBody?.body || [], lines);
          this._popScope();
        }
        break;

      case N.ASSIGN:
        if (typeof node.name === 'string') this._addRef(node.name, 0, 0);
        else this._walkNode(node.name, lines);
        this._walkNode(node.value, lines);
        break;

      case N.GIVE:
      case N.INSCRIBE:
        this._walkNode(node.value, lines);
        break;

      case N.SHATTER_THROW:
        this._walkNode(node.value, lines);
        break;

      case N.BLOCK:
        this._pushScope();
        this._walkBlock(node.body || [], lines);
        this._popScope();
        break;

      case N.SUMMON:
        break;

      case N.LAMBDA:
        this._pushScope();
        for (const p of (node.params || [])) this._addDef(p, 'parameter', 0, 0);
        this._walkBlock(node.body?.body || (Array.isArray(node.body) ? node.body : [node.body]), lines);
        this._popScope();
        break;

      case N.REED_LIT:
        for (const el of (node.elements || [])) this._walkNode(el, lines);
        break;

      case N.CLAY_LIT:
        for (const e of (node.entries || [])) this._walkNode(e.value, lines);
        break;

      default:
        // Walk any sub-nodes generically
        for (const key of Object.keys(node)) {
          const val = node[key];
          if (val && typeof val === 'object' && val.type) this._walkNode(val, lines);
          if (Array.isArray(val)) {
            for (const item of val) {
              if (item && typeof item === 'object' && item.type) this._walkNode(item, lines);
            }
          }
        }
    }
  }

  _findLine(node, lines) {
    // AST nodes carry line info from tokens if available
    if (node.line) return node.line;
    // Fallback: search source for name
    if (node.name) {
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(node.name)) return i + 1;
      }
    }
    return 1;
  }

  // ── Query methods ──

  getDefinition(name) {
    return this.definitions.get(name) || null;
  }

  getReferences(name) {
    return this.references.get(name) || [];
  }

  getDocComment(name) {
    return this.docComments.get(name) || null;
  }

  /** Get all symbols for documentSymbol request */
  getDocumentSymbols() {
    const symbols = [];
    for (const [name, def] of this.definitions) {
      if (def.kind === 'parameter' || def.kind === 'loop-var' || def.kind === 'catch-var') continue;
      const kindMap = {
        'chisel': 12, 'async chisel': 12, 'mark': 13, 'seal': 14, 'frozen': 14,
        'form': 23, 'engrave': 10, 'variant': 22, 'oath': 11
      };
      symbols.push({
        name,
        kind: kindMap[def.kind] || 13,
        range: { start: { line: (def.line || 1) - 1, character: 0 }, end: { line: (def.line || 1) - 1, character: 200 } },
        selectionRange: { start: { line: (def.line || 1) - 1, character: def.col || 0 }, end: { line: (def.line || 1) - 1, character: def.endCol || 0 } },
        detail: def.kind
      });
    }
    return symbols;
  }

  /** Prepare rename — check if the symbol at position is renameable */
  prepareRename(name) {
    const def = this.definitions.get(name);
    if (!def) return null;
    if (def.kind === 'parameter' || def.kind === 'loop-var') return null; // scope-limited
    return { line: def.line, col: def.col, name };
  }

  /** Compute all edits needed to rename a symbol */
  computeRename(oldName, newName) {
    const edits = [];
    const def = this.definitions.get(oldName);
    if (def) {
      edits.push({ line: def.line, col: def.col, oldText: oldName, newText: newName });
    }
    for (const ref of this.getReferences(oldName)) {
      edits.push({ line: ref.line, col: ref.col, oldText: oldName, newText: newName });
    }
    return edits;
  }
}

module.exports = { SymbolIndex };
