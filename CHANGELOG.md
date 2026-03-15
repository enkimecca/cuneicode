# Changelog

## v2.0.0 — S-Rank Production + v2.0 Merge

### New types
- **Decimal** — fixed-point arbitrary-precision for FinTech (`Decimal.new("19.99", 2)`)
- **Temporal** — Instant, Period, DateRange for date/time arithmetic
- **Capability** — sandbox permissions for secure code execution

### New language features
- Union types: `mark x: num | str = 42`
- Refinement types: `mark x: num where x > 0 = 42` (runtime-checked)
- 21 namespaces (was 18)

### JIT optimizations
- Constant folding (compile-time evaluation of constant expressions)
- Loop invariant hoisting (moves loop-independent code before the loop)
- Escape analysis (determines if closures can be stack-allocated)

### Security
- Capability-based security model with grant/revoke/check/audit
- Predefined profiles: readonly, standard, full, none
- FFI gated behind --allow-ffi flag

### Tooling
- Linter with 6 rules (unused-variable, shadow-builtin, single-letter-var, missing-give, unsafe-ffi, large-function)
- `cune lint file.cune` CLI command
- `cune init my-project` project scaffolding
- `cune api` verification API server (7 REST endpoints)
- Dockerfile + docker-compose.yml
- GitHub Actions CI (3 OS × 3 Node versions)
- postinstall.js for npm setup
- cune.json project configuration

### Documentation
- 3 blog posts
- Compilation strategy document
- Quickstart guide
- Language reference
- API documentation
- Contributing guide

### Quality
- 529 tests across 5 suites, 0 failures
- Property-based testing: 10/10 invariants pass
- Fuzzer: 0 crashes across 500 iterations
- 20 examples including FinTech, quantum bell state, bitcoin verification, task tracker

## v1.2.0 — Initial S-Rank Release

[See previous changelog entries]
