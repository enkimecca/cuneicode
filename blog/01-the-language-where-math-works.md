# The language where 0.1 + 0.2 == 0.3

Every programmer has seen this:

```python
>>> 0.1 + 0.2
0.30000000000000004
>>> 0.1 + 0.2 == 0.3
False
```

This isn't a Python bug. It's IEEE 754 — the floating-point standard every mainstream language uses. JavaScript, C++, Java, Rust, Go — they all have it. We've been trained to work around it with epsilon comparisons, rounding, and the quiet assumption that "close enough" is good enough.

But what if it isn't?

## When "close enough" costs money

In 2012, Knight Capital lost $440 million in 45 minutes due to a software bug. While that specific bug wasn't floating-point related, the financial industry has a long history of accumulated rounding errors creating real discrepancies. When you sum a million transactions, each with a tiny rounding error, those errors compound.

In quantum computing, the problem is worse. A Hadamard gate applied twice should return to the identity matrix. In IEEE 754, it doesn't — the entries drift by ~1e-16 each time. After 100 gate operations, that drift accumulates. Your quantum circuit simulation is now simulating a different circuit than the one you designed.

## Cuneicode's answer: exact rational arithmetic

Every number in Cuneicode is a rational — a numerator and denominator stored as arbitrary-precision integers. There is no floating-point type. There is no opt-in. There is no `Decimal` or `Fraction` import.

```
inscribe 0.1 + 0.2 == 0.3    -- true
inscribe 1/3 + 1/3 + 1/3 == 1  -- true
```

This isn't a library feature. It's the language's sole numeric type. Every operation on every number in every library inherits this guarantee for free.

## What this enables

**Quantum circuit verification:** 100 Hadamard gates applied in sequence return to the identity matrix — exactly, not approximately.

```
mark chain = slab_identity(2)
cycle i from 1 to 50 {
  chain = slab_mul(chain, Quantum.H)
  chain = slab_mul(chain, Quantum.H)
}
inscribe slab_eq(chain, slab_identity(2))  -- true
```

**Financial calculations:** Compound interest computed with exact fractions, not approximations.

```
chisel compound(principal, rate, years) {
  mark result = principal
  cycle i from 1 to years { result = result * (1 + rate) }
  give result
}
inscribe compound(10000, 1/20, 10)  -- exact rational
```

**Linear regression:** The slope of y=2x is 2, not 1.9999999999998.

```
inscribe DataSci.linreg([1,2,3,4,5], [2,4,6,8,10]).slope  -- 2
```

## Getting started

```bash
npm install -g cuneicode
cune    # starts the REPL
```

486 tests. 38 modules. 22K lines. Zero floating-point drift.

Write Once, Inscribe Forever.
