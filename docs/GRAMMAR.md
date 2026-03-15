# Cuneicode — Formal Grammar Specification

**Version:** 1.1  
**File extension:** `.cune`  
**Encoding:** UTF-8  
**Line endings:** LF  
**Native number type:** Exact rational arithmetic (BigInt p/q)

---

## 1. Notation

| Notation       | Meaning                          |
|---------------|----------------------------------|
| `=`           | Definition                        |
| `,`           | Concatenation                     |
| `\|`          | Alternation                       |
| `[ … ]`       | Optional (0 or 1)                |
| `{ … }`       | Repetition (0 or more)           |
| `( … )`       | Grouping                         |
| `" … "`       | Terminal string                  |
| `(* … *)`     | Comment                          |

---

## 2. Lexical Grammar

### 2.1 Comments

```ebnf
line_comment    = "--" , { source_char - newline } ;
block_comment   = "{--" , { source_char } , "--}" ;
```

### 2.2 Identifiers & Keywords

```ebnf
identifier      = letter , { letter | digit | "_" | "?" } ;

keyword         = "mark" | "seal" | "frozen" | "chisel" | "give" | "inscribe" | "read"
                | "tablet" | "form" | "when" | "else" | "cycle"
                | "whilst" | "carve" | "face" | "attempt" | "shatter"
                | "break" | "skip" | "from" | "to" | "in" | "and" | "or" | "not"
                | "summon" | "as" | "engrave" | "oath" | "swear"
                | "self" | "for" | "clay" | "trial" | "yield" | "defer" | "export"
                | "true" | "false" | "none" | "void" ;
```

### 2.3 Literals

```ebnf
(* All numbers parsed as exact Rational via BigInt — NO float intermediate *)
dec_literal     = digit , { digit } , [ "." , digit , { digit } ] , [ ("e"|"E") , ["+"|"-"] , digit , { digit } ] ;
sexa_literal    = "0s" , digits , [ ";" , digits , { "," , digits } ] ;
number_literal  = dec_literal | sexa_literal ;

string_literal  = '"' , { string_char | escape | interpolation } , '"' ;
interpolation   = "{" , expression , "}" ;

clay_literal    = "clay" , "{" , [ clay_entry , { "," , clay_entry } ] , "}" ;
clay_entry      = ( identifier | string_literal | "..." , expression ) , ":" , expression ;

bool_literal    = "true" | "false" ;
none_literal    = "none" ;
```

### 2.4 Operators

```ebnf
(* Arithmetic — exact Rational operations *)
"+" | "-" | "*" | "/" | "%" | "**"
(* Comparison *)
"==" | "!=" | "<" | ">" | "<=" | ">="
(* Logical *)
"and" | "or" | "not"
(* Special *)
"|>" | ".." | "..." | "->" | "=>" | "=" | "?|" | "?"
```

### 2.5 Implicit Line Termination

Newlines act as statement separators except after opening tokens (`{`, `(`, `[`, `,`, `|>`, `->`, binary operator) or before continuation tokens (`|>`, `.`, `)`, `]`, `}`, `else`, `->`).

---

## 3. Syntactic Grammar

### 3.1 Declarations

```ebnf
mark_decl       = "mark" , ( identifier | destruct_pattern ) , [ ":" , type ] , "=" , expression ;
seal_decl       = "seal" , ( identifier | destruct_pattern ) , [ ":" , type ] , "=" , expression ;
frozen_decl     = "frozen" , identifier , [ ":" , type ] , "=" , expression ;

(* v1.0: Destructuring *)
destruct_pattern = "[" , ident_list , [ "..." , identifier ] , "]"
                 | "{" , ident_list , "}" ;

chisel_decl     = "chisel" , [ identifier ] , "(" , [ params ] , ")"
                , [ "->" , type ] , block ;
(* v1.0: Default parameters *)
param           = [ "..." ] , identifier , [ ":" , type ] , [ "=" , expression ] ;

(* v1.1: Lambda via scribe keyword — visually distinct from pipe |> *)
lambda_expr     = "scribe" , "(" , [ params ] , ")" , "=>" , ( expression | block ) ;

(* v0.x legacy: |x| lambda still parsed but emits deprecation warning *)
legacy_lambda   = "|" , [ params ] , "|" , ( expression | block ) ;

tablet_decl     = "tablet" , identifier , block ;

form_decl       = "form" , identifier , "{" , { field } , "}" ;
field           = identifier , ":" , type ;

engrave_decl    = "engrave" , identifier , "{" , { variant } , "}" ;
variant         = identifier , [ "(" , { field } , ")" ] ;

oath_decl       = "oath" , identifier , "{" , { oath_method } , "}" ;
oath_method     = "chisel" , identifier , "(" , [ params ] , ")"
                , [ "->" , type ] , [ block ] ;

swear_decl      = "swear" , identifier , "for" , identifier , "{" , { chisel_decl } , "}" ;

summon_decl     = "summon" , identifier , [ "as" , identifier ]
                | "summon" , "{" , ident_list , "}" , "from" , identifier ;

(* v1.0: Test framework *)
trial_decl      = "trial" , ( string_literal | identifier ) , block ;

(* v1.0: Defer *)
defer_stmt      = "defer" , ( block | statement ) ;
```

### 3.2 Statements

```ebnf
inscribe_stmt   = "inscribe" , expression ;
read_stmt       = "read" , identifier , [ expression ] ;
give_stmt       = "give" , expression ;
shatter_stmt    = "shatter" , expression ;

when_stmt       = "when" , expression , block , { "else" , "when" , expression , block } , [ "else" , block ] ;
cycle_range     = "cycle" , identifier , "from" , expression , "to" , expression , block ;
cycle_in        = "cycle" , identifier , "in" , expression , block ;
whilst_stmt     = "whilst" , expression , block ;

(* v1.0: Enhanced carve with guards and destructuring *)
carve_stmt      = "carve" , expression , "{" , { face_clause } , "}" ;
face_clause     = "face" , pattern , [ "when" , expression ] , "->" , ( statement | block ) ;

attempt_stmt    = "attempt" , block , [ "shatter" , identifier , block ] ;
```

### 3.3 Patterns (v1.0 Enhanced)

```ebnf
pattern         = number_literal | string_literal | bool_literal | "none"
                | number_literal , ".." , number_literal    (* range *)
                | identifier                                 (* binding *)
                | identifier , "{" , ident_list , "}"        (* destructuring *)
                | "_" ;                                      (* wildcard *)
```

### 3.4 Expressions (by precedence, lowest first)

| Prec | Operator(s)         | Assoc | Description     |
|------|---------------------|-------|-----------------|
| 1    | `\|>`               | Left  | Pipe            |
| 2    | `or`                | Left  | Logical OR      |
| 3    | `and`               | Left  | Logical AND     |
| 4    | `==` `!=`           | Left  | Equality        |
| 5    | `<` `>` `<=` `>=`   | Left  | Comparison      |
| 6    | `+` `-`             | Left  | Additive        |
| 7    | `*` `/` `%`         | Left  | Multiplicative  |
| 8    | `**`                | Right | Exponentiation  |
| 9    | `not` `-`           | Right | Unary prefix    |
| 10   | `.` `()` `[]`       | Left  | Postfix/access  |

---

## 4. Semantic Rules

### 4.1 Exact Rational Arithmetic

All numbers are **exact rationals** — BigInt numerator and denominator, automatically reduced.

**v1.0 CRITICAL FIX:** Decimal literals are parsed directly to BigInt fractions, bypassing IEEE 754 entirely. `0.1` → `Rational(1n, 10n)`, not `parseFloat("0.1")`.

- `1/3 + 1/3 + 1/3 == 1` — **exactly true**
- `0.1 + 0.2 == 0.3` — **exactly true** (v1.0 fix)
- `2 ** 64` — exact, no overflow
- `10 / 3` → `10/3` (exact fraction)

### 4.2 v1.0 Lambda Shorthand

```
|x| x * 2                      -- single expression, implicit give
|a, b| a + b                   -- multi-param
|x| { inscribe x; give x * 2 }  -- block body
[1,2,3] |> map(|x| x * x)     -- in pipe chains
```

### 4.3 v1.0 Destructuring

```
mark [a, b, ...rest] = [1, 2, 3, 4, 5]    -- reed: a=1, b=2, rest=[3,4,5]
mark {x, y} = clay{ x: 10, y: 20, z: 30 }  -- clay: x=10, y=20

carve result {
    face Ok{ value } -> inscribe value       -- variant destructuring
    face _ -> inscribe "unknown"
}
```

### 4.4 v1.0 Guard Clauses

```
carve n {
    face x when x < 0 -> give "negative"
    face x when x == 0 -> give "zero"
    face _ -> give "positive"
}
```

### 4.5 v1.0 Frozen (Deep Immutable)

`frozen x = value` — sealed + deep frozen. Cannot reassign, cannot mutate contents.

### 4.6 v1.0 Spread Operator

```
mark combined = [...reed_a, ...reed_b, extra]
mark merged = clay{ ...base_clay, new_key: value }
chisel f(...args) { ... }    -- rest parameter
f(...my_reed)                -- spread in call
```

### 4.7 v1.0 Trial (Test Framework)

```
trial "exact arithmetic" {
    assert(1 + 1 == 2)
    assert_eq(0.1 + 0.2, 0.3)
}
```

Run with `cune --test file.cune` for formatted results.

### 4.8 v1.0 Default Parameters

```
chisel connect(host, port = 8080, secure = false) { ... }
```

### 4.9 Dingir Error Tiers (v1.1)

𒀭 (DINGIR) — the cuneiform sign for divinity, prefixed to all Sumerian god-names.
Thematically unified with the Mesopotamian scribal culture of Cuneicode.
Old Sephiroth names remain as deprecated aliases until v2.0.

| Tier | Dingir    | Level    | Tier | Dingir  | Level   |
|------|-----------|----------|------|---------|---------|
| 1    | Anu       | Fatal    | 6    | Nanna   | Notice  |
| 2    | Enlil     | Critical | 7    | Utu     | Info    |
| 3    | Enki      | Error    | 8    | Nergal  | Debug   |
| 4    | Ninhursag | Warning  | 9    | Ningal  | Trace   |
| 5    | Inanna    | Caution  | 10   | Dumuzi  | Log     |

Caught errors expose: `.dingir` (name string), `.tier` (int 1–10), `.message` (str).

### 4.10 Numeric Type Tower

```
Rational (exact p/q BigInt)
    ↓ embeds into
Algebraic (exact a + b√2, a,b ∈ Rational)
    ↓ embeds into
Complex (exact re + im·i, re,im ∈ Algebraic)
    ↓ fills entries of
Slab (exact m×n matrix of Complex)
```

---

## 5. Quantum Computing (v1.0 Expanded)

### 5.1 Gate Library

| Gate | Access | Matrix | Exact? |
|------|--------|--------|--------|
| Pauli X | `Quantum.X` | `[[0,1],[1,0]]` | Exact |
| Pauli Y | `Quantum.Y` | `[[0,-i],[i,0]]` | Exact |
| Pauli Z | `Quantum.Z` | `[[1,0],[0,-1]]` | Exact |
| Hadamard | `Quantum.H` | `(1/√2)[[1,1],[1,-1]]` | **Exact** |
| Phase S | `Quantum.S` | `[[1,0],[0,i]]` | Exact |
| T gate | `Quantum.T` | `[[1,0],[0,e^(iπ/4)]]` | **Exact** |
| √X | `Quantum.SX` | half-X | Exact |
| CNOT | `Quantum.CNOT` | 4×4 | Exact |
| CZ | `Quantum.CZ` | 4×4 | Exact |
| SWAP | `Quantum.SWAP` | 4×4 | Exact |
| iSWAP | `Quantum.iSWAP` | 4×4 | **v1.0** |
| Toffoli | `Quantum.TOFFOLI` | 8×8 | Exact |
| Fredkin | `Quantum.FREDKIN` | 8×8 | **v1.0** |

### 5.2 Parameterized Gates

`Quantum.Rx(θ)`, `Ry(θ)`, `Rz(θ)`, `Phase(φ)` — single-qubit rotations.
`Quantum.Rxx(θ)`, `Ryy(θ)`, `Rzz(θ)` — **v1.0** two-qubit rotations.

### 5.3 Qubit Register (v1.0)

```
mark qr = Quantum.register(3)
qr.apply(Quantum.H, [0])
qr.apply(Quantum.CNOT, [0, 1])
mark result = qr.measure(0)       -- collapses qubit 0
mark probs = qr.probabilities()
```

Tracks measurement state — prevents applying gates to measured qubits.

### 5.4 Density Matrix (v1.0)

```
mark dm = Quantum.density(state_vec, 2)
mark mixed = Quantum.density_mixed(2)
inscribe Quantum.purity(dm)
inscribe Quantum.entropy(dm)
```

### 5.5 Noise Channels (v1.0)

```
mark noisy = Quantum.depolarize(dm, qubit, probability)
mark decayed = Quantum.amplitude_damp(dm, qubit, gamma)
mark dephased = Quantum.phase_damp(dm, qubit, gamma)
mark flipped = Quantum.bit_flip(dm, qubit, probability)
```

### 5.6 OpenQASM 2.0 Cross-Compatibility (v1.0)

```
mark qasm_str = Quantum.to_qasm(circuit, num_qubits)
mark imported = Quantum.from_qasm(qasm_string)
-- imported.circuit, imported.num_qubits
```

### 5.7 Circuit Optimizer (v1.0)

```
mark opt = Quantum.optimize(circuit)    -- gate cancellation
mark counts = Quantum.gate_count(circuit)
mark d = Quantum.depth(circuit, num_qubits)
```

### 5.8 Stabilizer Tableau

```
mark tab = Quantum.stabilizer(n)
stab_hadamard(tab, qubit)
stab_phase(tab, qubit)
stab_cnot(tab, control, target)
mark result = stab_measure(tab, qubit)
inscribe stab_generators(tab)
```

---

## 6. Conventions

| Convention        | Rule                                     |
|-------------------|------------------------------------------|
| File extension    | `.cune`                                  |
| Entry point       | `tablet Main { … }`                     |
| Variables         | `snake_case`                             |
| Functions         | `snake_case` (`?` suffix for predicates) |
| Types/Forms       | `PascalCase`                             |
| Constants         | `UPPER_SNAKE_CASE`                       |
| Private           | `_` prefix                               |
| Indentation       | 4 spaces                                 |
| Comments          | `--` line, `{-- --}` block               |

---

*Cuneicode v1.0 — Write Once, Inscribe Forever*  
*Exact rational arithmetic for zero-accumulation-error quantum computation*  
*H² = I, exactly.*
