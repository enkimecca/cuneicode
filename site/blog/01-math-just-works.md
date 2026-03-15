# 0.1 + 0.2 == 0.3: The Language Where Math Just Works

*The most fundamental bug in computing isn't in your code. It's in your numbers.*

Open any programming language — Python, JavaScript, Rust, Go, Julia, C, Java — and type this:

```
0.1 + 0.2 == 0.3
```

The answer is `false`. In every single one.

This isn't a quirk. It's the IEEE 754 floating-point standard, which represents `0.1` as `0.1000000000000000055511151231257827021181583404541015625`. When you add two of these approximate representations together, the result is `0.30000000000000004`, not `0.3`.

For most programs, this doesn't matter. For financial calculations, quantum computing, and cryptographic verification, it matters enormously.

## What if the language just got this right?

Cuneicode is a programming language where every number is an exact rational — a ratio of two arbitrary-precision integers. There's no floating-point layer. There's no opt-in. `0.1` is literally `1/10`, stored as two BigInts.

```
𒀭 inscribe 0.1 + 0.2 == 0.3
true

𒀭 inscribe 1/3 + 1/3 + 1/3 == 1
true

𒀭 inscribe 999999999999999 * 999999999999999
999999999999998000000000000001
```

That last result is exact — no overflow, no approximation, no scientific notation.

## Why this matters

**Financial calculations.** Compound interest computed with exact fractions produces exact results. A harmonic series summed to 100 terms returns an exact rational number, not an approximation. Tax calculations that should balance to zero actually balance to zero.

**Quantum computing.** The Hadamard gate involves 1/√2, which is irrational in floating-point but exact in Cuneicode's algebraic Q(√2) field. This means `H² = I` is mathematically exact — verified, not approximated. After 100 chained gate operations, there's zero accumulated drift.

**Cryptographic verification.** Modular exponentiation on 256-bit integers requires exact BigInt arithmetic. Cuneicode's `CryptoVerify` module does Miller-Rabin primality testing, elliptic curve operations, and Shamir secret sharing with zero numerical error.

## Try it now

```bash
npm install -g cuneicode
cune
```

That gives you an interactive REPL with tab completion for 210 built-in functions across 18 standard library namespaces, including quantum computing, data science, cryptographic verification, web framework, and Python interop.

## The numbers

- 486 tests, 0 failures
- 38 library modules in 22K lines of code
- 210 built-in functions
- Type checker with Hindley-Milner inference
- JIT compiler (fib(25) in ~80ms)
- Self-hosting bootstrap
- VS Code extension + Jupyter kernel

Cuneicode is open source under the MIT license.

[GitHub](https://github.com/sinchancybersecurity/cuneicode) · [Docs](https://cuneicode.dev)
