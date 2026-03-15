# Cuneicode — Standard Library Reference

**Version:** 1.1  
**All builtins are available without `summon`. Quantum builtins require the `Quantum` namespace.**

---

## 1. Reed (Array) Operations

| Function | Signature | Description |
|----------|-----------|-------------|
| `push` | `(reed, val) -> reed` | Append a value; returns the reed |
| `pop` | `(reed) -> val` | Remove and return last element |
| `shift` | `(reed) -> val` | Remove and return first element |
| `unshift` | `(reed, val) -> reed` | Prepend a value |
| `length` | `(reed) -> num` | Number of elements |
| `map` | `(reed, chisel) -> reed` | Transform each element |
| `filter` | `(reed, chisel) -> reed` | Keep elements where chisel returns true |
| `reduce` | `(reed, chisel, init) -> val` | Fold left with accumulator |
| `find` | `(reed, chisel) -> val\|none` | First element matching predicate |
| `find_index` | `(reed, chisel) -> num\|none` | Index of first match |
| `any?` | `(reed, chisel) -> bool` | True if any element matches |
| `all?` | `(reed, chisel) -> bool` | True if all elements match |
| `none?` | `(reed, chisel) -> bool` | True if no element matches |
| `flat_map` | `(reed, chisel) -> reed` | Map then flatten one level |
| `zip` | `(reed, reed) -> reed` | Pair elements into [[a,b], …] |
| `sort` | `(reed) -> reed` | Sort numerically/lexically |
| `sort_by` | `(reed, chisel) -> reed` | Sort by key function |
| `reverse` | `(reed) -> reed` | Reverse order |
| `slice` | `(reed, from, to) -> reed` | Subarray from..to (inclusive) |
| `concat` | `(reed, reed) -> reed` | Concatenate two reeds |
| `flatten` | `(reed) -> reed` | Flatten one level of nesting |
| `unique` | `(reed) -> reed` | Remove duplicates |
| `count` | `(reed, val) -> num` | Count occurrences of val |
| `sum` | `(reed) -> num` | Exact rational sum |
| `product` | `(reed) -> num` | Exact rational product |
| `min` | `(reed) -> num` | Minimum element |
| `max` | `(reed) -> num` | Maximum element |
| `mean` | `(reed) -> num` | Exact rational mean |
| `includes?` | `(reed, val) -> bool` | Membership test |
| `index_of` | `(reed, val) -> num\|none` | First index of value |
| `join` | `(reed, sep) -> str` | Stringify and join with separator |
| `take` | `(reed, n) -> reed` | First n elements |
| `drop` | `(reed, n) -> reed` | All but first n elements |
| `take_while` | `(reed, chisel) -> reed` | Elements while predicate holds |
| `drop_while` | `(reed, chisel) -> reed` | Drop while predicate holds |
| `chunk` | `(reed, n) -> reed` | Split into chunks of size n |
| `group_by` | `(reed, chisel) -> clay` | Group into clay by key function |
| `flat` | `(reed) -> reed` | Alias for `flatten` |
| `enumerate` | `(reed) -> reed` | `[[0, e0], [1, e1], …]` |
| `range` | `(from, to) -> reed` | Generate [from, from+1, …, to] |

---

## 2. Clay (Map) Operations

| Function | Signature | Description |
|----------|-----------|-------------|
| `keys` | `(clay) -> reed` | All keys as a reed of strings |
| `values` | `(clay) -> reed` | All values as a reed |
| `entries` | `(clay) -> reed` | `[[k,v], …]` pairs |
| `has?` | `(clay, key) -> bool` | Check if key exists |
| `delete` | `(clay, key) -> clay` | Remove key; returns clay |
| `merge` | `(clay, clay) -> clay` | Merge; right takes precedence |
| `clay_map` | `(clay, chisel) -> clay` | Transform values |
| `clay_filter` | `(clay, chisel) -> clay` | Filter key-value pairs |
| `clay_size` | `(clay) -> num` | Number of entries |
| `from_entries` | `(reed) -> clay` | `[[k,v], …]` → clay |

---

## 3. String Operations

| Function | Signature | Description |
|----------|-----------|-------------|
| `length` | `(str) -> num` | Character count |
| `upper` | `(str) -> str` | Uppercase |
| `lower` | `(str) -> str` | Lowercase |
| `trim` | `(str) -> str` | Strip leading/trailing whitespace |
| `trim_start` | `(str) -> str` | Strip leading whitespace |
| `trim_end` | `(str) -> str` | Strip trailing whitespace |
| `split` | `(str, sep) -> reed` | Split by separator |
| `starts_with?` | `(str, prefix) -> bool` | Prefix test |
| `ends_with?` | `(str, suffix) -> bool` | Suffix test |
| `includes?` | `(str, sub) -> bool` | Substring test |
| `replace` | `(str, from, to) -> str` | Replace first occurrence |
| `replace_all` | `(str, from, to) -> str` | Replace all occurrences |
| `slice` | `(str, from, to) -> str` | Substring |
| `chars` | `(str) -> reed` | Split into individual characters |
| `bytes` | `(str) -> reed` | UTF-8 byte values |
| `repeat` | `(str, n) -> str` | Repeat string n times |
| `pad_start` | `(str, len, ch) -> str` | Left-pad to length |
| `pad_end` | `(str, len, ch) -> str` | Right-pad to length |
| `reverse` | `(str) -> str` | Reverse characters |
| `str` | `(val) -> str` | Convert any value to string |

---

## 4. Numeric / Math

All arithmetic is **exact rational** (`Rational` = BigInt p/q). Transcendentals return a
high-precision rational approximation, not a float.

| Function | Signature | Description |
|----------|-----------|-------------|
| `abs` | `(num) -> num` | Absolute value (exact) |
| `floor` | `(num) -> num` | Floor (exact) |
| `ceil` | `(num) -> num` | Ceiling (exact) |
| `round` | `(num) -> num` | Round half-up (exact) |
| `clamp` | `(num, lo, hi) -> num` | Clamp to range (exact) |
| `min` | `(num, num) -> num` | Exact minimum |
| `max` | `(num, num) -> num` | Exact maximum |
| `gcd` | `(num, num) -> num` | Greatest common divisor |
| `lcm` | `(num, num) -> num` | Least common multiple |
| `is_integer?` | `(num) -> bool` | True if denominator is 1 |
| `is_regular?` | `(num) -> bool` | True if 60-regular (factors of 2,3,5 only) |
| `numerator` | `(num) -> num` | Extract numerator |
| `denominator` | `(num) -> num` | Extract denominator |
| `exact` | `(num) -> str` | Display as exact fraction "p/q" |
| `format` | `(num, places) -> str` | Decimal string to N places |
| `sqrt` | `(num) -> num` | Rational approximation of √n |
| `cbrt` | `(num) -> num` | Rational approximation of ∛n |
| `pow` | `(num, exp) -> num` | Exact integer powers; approx for fractions |
| `log` | `(num) -> num` | Natural log (approx) |
| `log2` | `(num) -> num` | Base-2 log (approx) |
| `log10` | `(num) -> num` | Base-10 log (approx) |
| `sin` | `(num) -> num` | Sine, angle in radians (approx) |
| `cos` | `(num) -> num` | Cosine (approx) |
| `tan` | `(num) -> num` | Tangent (approx) |
| `asin` | `(num) -> num` | Arcsine (approx) |
| `acos` | `(num) -> num` | Arccosine (approx) |
| `atan` | `(num) -> num` | Arctangent (approx) |
| `atan2` | `(num, num) -> num` | Two-argument arctangent (approx) |
| `random` | `() -> num` | Uniform random rational in [0,1) |
| `to_sexa` | `(num) -> str` | Sexagesimal representation |
| `from_sexa` | `(str) -> num` | Parse sexagesimal string |

---

## 5. Sacred Constants (`Sacred.*`)

| Constant | Value | Notes |
|----------|-------|-------|
| `Sacred.PI` | 3.14159… | 40-digit BigInt convergent |
| `Sacred.PHI` | 1.61803… | Fibonacci F(47)/F(46) |
| `Sacred.ROOT2` | √2 exact | `Algebraic(0, 1)` — Q(√2) element |
| `Sacred.ROOT3` | 1.73205… | High-precision convergent |
| `Sacred.ROOT5` | 2.23606… | High-precision convergent |
| `Sacred.SHAR` | 60 | Babylonian base unit |
| `Sacred.SAR` | 3600 | 60² — the great unit |
| `Sacred.CIRCLE` | 360 | Degrees in a circle |
| `Sacred.NINDA` | 12 | Length unit (≈6m) |
| `Sacred.GUR` | 300 | Volume unit |
| `Sacred.DINGIR` | 7 | The divine number |
| `Sacred.PATHS` | 32 | Paths of Wisdom (Sefer Yetzirah) |
| `Sacred.GATES` | 50 | Gates of Understanding |
| `Sacred.TETRACTYS` | 10 | Pythagorean sacred 1+2+3+4 |

---

## 6. I/O

| Statement/Function | Description |
|----------|-------------|
| `inscribe expr` | Print to stdout with newline |
| `inscribe "text {expr}"` | String interpolation (any expression) |
| `read x` | Read line from stdin into `x` |
| `read x "prompt"` | Print prompt then read |

---

## 7. Type Inspection

| Function | Signature | Description |
|----------|-----------|-------------|
| `type` | `(val) -> str` | Returns `"num"`, `"str"`, `"bool"`, `"reed"`, `"clay"`, `"chisel"`, `"slab"`, `"complex"`, `"none"` |
| `is_num?` | `(val) -> bool` | Numeric check |
| `is_str?` | `(val) -> bool` | String check |
| `is_bool?` | `(val) -> bool` | Boolean check |
| `is_reed?` | `(val) -> bool` | Reed (array) check |
| `is_clay?` | `(val) -> bool` | Clay (map) check |
| `is_chisel?` | `(val) -> bool` | Callable check |
| `is_none?` | `(val) -> bool` | None check |
| `is_slab?` | `(val) -> bool` | Matrix check |

---

## 8. Quantum (`Quantum.*`)

### 8.1 Gates (exact Algebraic arithmetic)

| Gate | Access | Description |
|------|--------|-------------|
| Pauli X | `Quantum.X` | Bit flip |
| Pauli Y | `Quantum.Y` | Bit+phase flip |
| Pauli Z | `Quantum.Z` | Phase flip |
| Hadamard | `Quantum.H` | H² = I, exactly |
| Phase S | `Quantum.S` | S² = Z, exactly |
| T gate | `Quantum.T` | T⁸ = I, exactly |
| S†, T† | `Quantum.Sdg`, `Quantum.Tdg` | Conjugate transposes |
| √X | `Quantum.SX` | Half bit-flip |
| CNOT | `Quantum.CNOT` | 2-qubit controlled-X |
| CZ | `Quantum.CZ` | 2-qubit controlled-Z |
| SWAP | `Quantum.SWAP` | Exchange qubits |
| iSWAP | `Quantum.iSWAP` | SWAP with phase |
| Toffoli | `Quantum.TOFFOLI` | 3-qubit CCX |
| Fredkin | `Quantum.FREDKIN` | 3-qubit controlled-SWAP |

### 8.2 Parameterized Gates

```
Quantum.Rx(θ)         -- Single-qubit X-rotation
Quantum.Ry(θ)         -- Single-qubit Y-rotation
Quantum.Rz(θ)         -- Single-qubit Z-rotation
Quantum.Phase(φ)      -- Phase gate e^(iφ)
Quantum.Rxx(θ)        -- Two-qubit XX rotation
Quantum.Ryy(θ)        -- Two-qubit YY rotation
Quantum.Rzz(θ)        -- Two-qubit ZZ rotation
Quantum.controlled(G) -- Lift gate G to controlled-G
Quantum.multi_controlled(G, n)  -- n control qubits
```

### 8.3 State Vectors & Constants

```
Quantum.KET_0         -- |0⟩ = [1, 0]
Quantum.KET_1         -- |1⟩ = [0, 1]
Quantum.KET_PLUS      -- |+⟩ = H|0⟩
Quantum.KET_MINUS     -- |−⟩ = H|1⟩
```

### 8.4 Simulation

```
Quantum.simulate(circuit, num_qubits)     -- Statevector simulation
Quantum.probabilities(state, num_qubits)  -- clay of basis→probability
Quantum.register(n)                        -- Qubit register object
  qr.apply(gate, targets)
  qr.apply(gate, targets, controls)
  qr.measure(qubit)                        -- Collapse; returns 0 or 1
  qr.probabilities()
  qr.reset(qubit)
```

### 8.5 Density Matrix & Noise

```
Quantum.density(state_vec, num_qubits)    -- Pure state → density matrix
Quantum.density_mixed(num_qubits)          -- Maximally mixed state
Quantum.purity(dm)                         -- Tr(ρ²)
Quantum.entropy(dm)                        -- Von Neumann entropy (approx)
Quantum.depolarize(dm, qubit, p)           -- Depolarizing channel
Quantum.amplitude_damp(dm, qubit, γ)      -- Amplitude damping
Quantum.phase_damp(dm, qubit, γ)          -- Phase damping
Quantum.bit_flip(dm, qubit, p)             -- Bit flip channel
```

### 8.6 Circuit Tools

```
Quantum.optimize(circuit)                  -- Gate cancellation (HH→I, etc.)
Quantum.gate_count(circuit)                -- clay of gate→count
Quantum.depth(circuit, num_qubits)         -- Critical path depth
Quantum.to_qasm(circuit, num_qubits)       -- Export OpenQASM 2.0 string
Quantum.from_qasm(qasm_str)                -- Import: {circuit, num_qubits}
```

### 8.7 Stabilizer Tableau

```
mark tab = Quantum.stabilizer(n)           -- Clifford-efficient n-qubit tableau
stab_hadamard(tab, qubit)
stab_phase(tab, qubit)
stab_cnot(tab, control, target)
stab_measure(tab, qubit)                   -- Returns 0 or 1
stab_generators(tab)                       -- Pauli stabilizer generators as reed
```

---

## 9. Matrix / Slab Operations

| Function | Signature | Description |
|----------|-----------|-------------|
| `slab` | `(reed[reed]) -> slab` | Construct from 2D array |
| `slab_identity` | `(n) -> slab` | n×n identity |
| `slab_mul` | `(slab, slab) -> slab` | Matrix multiply (exact) |
| `slab_add` | `(slab, slab) -> slab` | Element-wise add |
| `slab_tensor` | `(slab, slab) -> slab` | Kronecker product |
| `slab_dagger` | `(slab) -> slab` | Conjugate transpose |
| `slab_inverse` | `(slab) -> slab` | Matrix inverse (exact rational) |
| `slab_eq` | `(slab, slab) -> bool` | Exact equality |
| `slab_get` | `(slab, row, col) -> complex` | Element access |
| `slab_rows` | `(slab) -> num` | Row count |
| `slab_cols` | `(slab) -> num` | Column count |
| `slab_eigenvalues` | `(slab) -> clay` | `{trace, det}` (exact) |
| `is_unitary` | `(slab) -> bool` | Verify U·U† = I exactly |
| `mag_squared` | `(complex) -> num` | \|z\|² (exact rational) |

---

## 10. Dingir Error Tiers

Throw with `shatter DingirName("message")`. Catch the `.dingir` and `.tier` fields.

| Tier | Dingir | Severity | Mnemonic |
|------|--------|----------|----------|
| 1 | `Anu` | Fatal | Sky-father: irrecoverable |
| 2 | `Enlil` | Critical | Lord of winds: blows all away |
| 3 | `Enki` | Error | Wisdom god: understanding failed |
| 4 | `Ninhursag` | Warning | Earth mother: tread carefully |
| 5 | `Inanna` | Caution | Love/war goddess: volatile |
| 6 | `Nanna` | Notice | Moon god: marks the time |
| 7 | `Utu` | Info | Sun of justice: illuminating |
| 8 | `Nergal` | Debug | Underworld: hidden detail |
| 9 | `Ningal` | Trace | Reed goddess: faint whisper |
| 10 | `Dumuzi` | Log | Shepherd: faithful record |

```
-- Example
chisel validate(x) {
    when x < 0    { shatter Enki("x must be non-negative") }
    when x > 1000 { shatter Ninhursag("x is suspiciously large") }
    give x
}

attempt {
    validate(-1)
} shatter err {
    inscribe "[{err.dingir} T{err.tier}] {err.message}"
}
```

---

## 11. Testing (`trial`)

```
trial "description" {
    assert(expr)                    -- Fails if expr is false
    assert_eq(actual, expected)     -- Exact equality (rational-aware)
    assert_neq(a, b)                -- Exact inequality
    assert_raises(chisel)           -- Expects a shatter
}
```

Run all trials: `cune --test file.cune`

---

## 12. Module System

```
summon MathUtils                     -- Import file MathUtils.cune
summon MathUtils as Math             -- Import with alias
summon { factorial, gcd } from MathUtils  -- Named imports
export chisel my_fn(x) { ... }      -- Mark a chisel as exported
```

---

*Cuneicode v1.1 — Write Once, Inscribe Forever*
