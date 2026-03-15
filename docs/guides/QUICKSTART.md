# Cuneicode quickstart

## Install

```bash
npm install -g cuneicode
```

## REPL

```bash
cune
```

Type expressions and see exact results:

```
𒀭 inscribe 0.1 + 0.2 == 0.3
true

𒀭 inscribe 1/7
1/7

𒀭 mark data = [1, 2, 3, 4, 5]
𒀭 inscribe map(data, scribe(x) => x * x)
[1, 4, 9, 16, 25]

𒀭 inscribe DataSci.mean([10, 20, 30])
20

𒀭 inscribe CryptoVerify.is_prime(104729)
true

𒀭 inscribe Python.eval("2 ** 100")
1267650600228229401496703205376
```

Tab completion works — type `Qu` then Tab to see `Quantum`.

## Write a file

Create `hello.cune`:

```
--- My first Cuneicode program
mark name = "world"
inscribe "Hello, " + name + "!"

-- Exact arithmetic
mark sum = 0
cycle i from 1 to 100 {
  sum = sum + 1/i
}
inscribe "Harmonic(100) = " + str(sum)
inscribe "This is an exact rational, not a float"
```

Run it:

```bash
cune hello.cune
```

## Key syntax

| Cuneicode | Equivalent |
|-----------|-----------|
| `mark x = 42` | `let x = 42` |
| `seal x = 42` | `const x = 42` |
| `chisel add(a, b) { give a + b }` | `function add(a, b) { return a + b }` |
| `when x > 0 { ... } else { ... }` | `if (x > 0) { ... } else { ... }` |
| `cycle i from 1 to 10 { ... }` | `for (let i = 1; i <= 10; i++) { ... }` |
| `inscribe x` | `console.log(x)` |
| `clay{ a: 1, b: 2 }` | `{ a: 1, b: 2 }` |
| `[1, 2, 3]` | `[1, 2, 3]` |
| `scribe(x) => x * 2` | `(x) => x * 2` |
| `attempt { ... } shatter e { ... }` | `try { ... } catch(e) { ... }` |

## Tools

```bash
cune file.cune           # Run
cune check file.cune     # Type check
cune bench               # Benchmarks
cune fuzz 1000           # Fuzzer
cune proptest            # Property tests
cune test --watch        # Test runner
cune api                 # Start verification API
cune profile file.cune   # Performance profiler
```

## Next steps

- Read the [formal spec](docs/SPEC.md)
- Browse the [examples](examples/)
- Read the [API docs](docs/API.md)
- Try the [Jupyter kernel](editors/jupyter/)
