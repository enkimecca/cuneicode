# Contributing to Cuneicode

Thank you for your interest in contributing to Cuneicode.

## Quick setup

```bash
git clone https://github.com/sinchancybersecurity/cuneicode.git
cd cuneicode
npm test        # run all 486 tests
cune            # start the REPL
```

## Project structure

```
lib/           38 modules — the language implementation
test/          5 test suites, 486 tests
bin/           CLI entry point
api/           Verification API server
editors/       VS Code extension + Jupyter kernel
examples/      17 example programs
bootstrap/     Self-hosting lexer in Cuneicode
docs/          Formal spec, API docs, guides
blog/          Blog posts
site/          Landing page
```

## Running tests

```bash
npm test                    # all suites
cune test --watch           # re-run on file changes
cune test --filter quantum  # run specific suite
cune fuzz 5000              # fuzz the parser/evaluator
cune proptest 200           # property-based testing
```

## Where to contribute

**Good first issues:**
- Add more examples in `examples/`
- Improve error messages in `lib/evaluator.js`
- Add tests for edge cases
- Documentation improvements

**Medium:**
- Add WebSocket support to the web framework
- Improve WASM compiler to handle string concatenation
- Add more standard elliptic curves to CryptoVerify

**Advanced:**
- Real async I/O via libuv bindings
- Full WASM GC compilation for closures
- Connect GC module to LLVM emitter for native binaries

## Code style

- Use `'use strict';` at the top of every file
- No external dependencies — everything is self-contained
- Follow the Mesopotamian naming convention (chisel, tablet, engrave, etc.)
- Add tests for every new feature
- Keep modules under 500 LOC when possible

## Submitting changes

1. Fork the repository
2. Create a branch: `git checkout -b feature/your-feature`
3. Make your changes
4. Run `npm test` and ensure all 486+ tests pass
5. Submit a pull request
