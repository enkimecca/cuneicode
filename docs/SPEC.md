# Cuneicode Language Specification — v1.2

## 1. Notation

This specification uses Extended Backus-Naur Form (EBNF). Terminal symbols are in `monospace`. Non-terminals are in *italics*. `|` denotes alternatives, `*` zero or more, `+` one or more, `?` optional.

## 2. Lexical Grammar

### 2.1 Characters and Encoding

Source files are UTF-8 encoded. Line endings are `\n` (LF). `\r\n` is normalized to `\n`.

### 2.2 Whitespace and Comments

```
whitespace  = ' ' | '\t' | '\r'
newline     = '\n'
line_comment = '--' { any - newline } newline
doc_comment  = '---' { any - newline } newline
block_comment = '{--' { any } '--}'
```

### 2.3 Keywords

```
keyword = 'mark' | 'seal' | 'frozen' | 'chisel' | 'give' | 'inscribe'
        | 'tablet' | 'form' | 'when' | 'else' | 'cycle' | 'whilst'
        | 'carve' | 'face' | 'attempt' | 'shatter' | 'break' | 'skip'
        | 'from' | 'to' | 'in' | 'and' | 'or' | 'not' | 'none'
        | 'true' | 'false' | 'read' | 'scribe' | 'summon' | 'as'
        | 'engrave' | 'oath' | 'swear' | 'self' | 'for' | 'clay'
        | 'trial' | 'yield' | 'defer' | 'export'
        | 'async' | 'await' | 'spawn' | 'select'
```

### 2.4 Operators

```
operator = '+' | '-' | '*' | '/' | '%' | '**'
         | '==' | '!=' | '<' | '>' | '<=' | '>='
         | '=' | '->' | '=>' | '|>' | '<~'
         | '?' | '?|' | '...' | '..'
```

### 2.5 Literals

```
integer    = digit+
decimal    = digit+ '.' digit+
scientific = (integer | decimal) ('e' | 'E') ('+' | '-')? digit+
sexagesimal = '0s' digit+ (';' digit+ (',' digit+)*)
number     = integer | decimal | scientific | sexagesimal

string     = '"' { string_char } '"'
string_char = any - ('"' | '\n') | escape_seq
escape_seq  = '\\' ('n' | 't' | '\\' | '"')

boolean    = 'true' | 'false'
none       = 'none'

identifier = (alpha | '_') { alpha | digit | '_' | '?' }
alpha      = 'a'..'z' | 'A'..'Z'
digit      = '0'..'9'
```

## 3. Syntactic Grammar

### 3.1 Program

```
program = { statement }
```

### 3.2 Statements

```
statement = declaration | expression_stmt | control_flow | error_handling

declaration = mark_decl | seal_decl | frozen_decl | chisel_decl
            | form_decl | engrave_decl | oath_decl | swear_decl
            | summon_decl | trial_decl | async_chisel_decl

mark_decl   = 'mark' identifier (':' type)? '=' expression
seal_decl   = 'seal' identifier (':' type)? '=' expression
frozen_decl = 'frozen' identifier (':' type)? '=' expression

chisel_decl = 'chisel' identifier? '(' params ')' ('->' type)? block
async_chisel_decl = 'async' chisel_decl

params = (param (',' param)*)? 
param  = '...'? identifier (':' type)? ('=' expression)?

form_decl    = 'form' identifier '{' field_list '}'
field_list   = (identifier ':' type (',' | newline))*
engrave_decl = 'engrave' identifier '{' variant_list '}'
variant_list = (identifier ('(' field_list ')')? newline)*
oath_decl    = 'oath' identifier '{' chisel_decl* '}'
swear_decl   = 'swear' identifier 'for' identifier '{' chisel_decl* '}'

summon_decl  = 'summon' identifier ('as' identifier)?
             | 'summon' '{' identifier (',' identifier)* '}' 'from' string

control_flow = when_stmt | cycle_stmt | whilst_stmt | carve_stmt
             | give_stmt | break_stmt | skip_stmt | defer_stmt
             | select_stmt

when_stmt    = 'when' expression block ('else' (when_stmt | block))?
cycle_stmt   = 'cycle' identifier 'from' expression 'to' expression block
             | 'cycle' identifier 'in' expression block
whilst_stmt  = 'whilst' expression block
carve_stmt   = 'carve' expression '{' face+ '}'
face         = 'face' pattern ('when' expression)? ('->' expression | block)

give_stmt    = 'give' expression
break_stmt   = 'break'
skip_stmt    = 'skip'
defer_stmt   = 'defer' block
select_stmt  = 'select' '{' select_arm* '}'
select_arm   = 'face' ('<~' expression | expression '<~' expression) block

error_handling = attempt_stmt | shatter_stmt
attempt_stmt   = 'attempt' block 'shatter' identifier? block
shatter_stmt   = 'shatter' expression

trial_decl     = 'trial' string block

expression_stmt = expression ('=' expression)?
                | expression '<~' expression
```

### 3.3 Expressions

Precedence (lowest to highest):
1. Pipe: `|>`
2. Logical OR: `or`
3. Logical AND: `and`
4. Equality: `==`, `!=`
5. Comparison: `<`, `>`, `<=`, `>=`
6. Additive: `+`, `-`
7. Multiplicative: `*`, `/`, `%`
8. Power: `**` (right-associative)
9. Unary: `-`, `not`, `await`, `spawn`, `<~`
10. Postfix: `.`, `()`, `[]`, `?`, `?|`

```
expression = pipe_expr
pipe_expr  = or_expr ('|>' primary ('(' args ')')?)*
or_expr    = and_expr ('or' and_expr)*
and_expr   = eq_expr ('and' eq_expr)*
eq_expr    = cmp_expr (('==' | '!=') cmp_expr)*
cmp_expr   = add_expr (('<' | '>' | '<=' | '>=') add_expr)*
add_expr   = mul_expr (('+' | '-') mul_expr)*
mul_expr   = pow_expr (('*' | '/' | '%') pow_expr)*
pow_expr   = unary_expr ('**' pow_expr)?
unary_expr = ('-' | 'not' | 'await' | 'spawn' | '<~') unary_expr | postfix_expr

postfix_expr = primary ('.' identifier ('(' args ')')? | '(' args ')' | '[' expression ']' | '?' | '?|' expression)*

primary = number | string | boolean | 'none' | identifier | 'self'
        | '(' expression ')'
        | '[' (expression (',' expression)*)? ']'
        | 'clay' '{' (identifier ':' expression (',' | newline))* '}'
        | lambda_expr

lambda_expr = 'scribe' '(' params ')' '=>' (expression | block)

args = (expression (',' expression)*)?
```

### 3.4 Patterns (in carve)

```
pattern = '_'                          (* wildcard *)
        | identifier                   (* binding *)
        | number | string | boolean    (* value match *)
        | number '..' number           (* range match *)
        | identifier '(' identifier* ')' (* destructuring *)
```

### 3.5 Types

```
type = 'num' | 'str' | 'bool' | 'none' | 'any'
     | 'reed' ('[' type ']')?
     | 'clay' ('[' type ']')?
     | identifier ('[' type (',' type)* ']')?
```

## 4. Type System

### 4.1 Primitive Types

| Type | Description | Default |
|------|-------------|---------|
| `num` | Exact rational number (BigInt p/q) | `0` |
| `str` | UTF-8 string | `""` |
| `bool` | Boolean | `false` |
| `none` | Null/absence | `none` |

### 4.2 Composite Types

| Type | Description |
|------|-------------|
| `reed[T]` | Ordered array of elements of type T |
| `clay[V]` | String-keyed map with values of type V |
| `form` | Named record with typed fields |
| `engrave` | Sum type (tagged union) with variants |

### 4.3 Type Inference

Cuneicode uses Hindley-Milner type inference (Algorithm W) with:
- **Let-polymorphism**: Top-level bindings are generalized.
- **Type annotations**: Optional but checked when present.
- **Call-site checking**: Return types are verified at assignment sites.
- **Constraint propagation**: Unification across function boundaries.

### 4.4 Subtyping

No subtyping. All type relationships are structural via unification.

## 5. Numeric Model

### 5.1 Representation

All numbers are represented as exact rationals p/q where p and q are arbitrary-precision BigInts, q > 0, gcd(|p|, q) = 1.

### 5.2 SmallInt Optimization

When both operands and result fit within `Number.MIN_SAFE_INTEGER..Number.MAX_SAFE_INTEGER`, arithmetic uses native JS Number (IEEE 754 double). This is transparent — results are identical.

### 5.3 Exactness Guarantee

`0.1 + 0.2 == 0.3` is true by construction. `1/3 + 1/3 + 1/3 == 1` is true. No floating-point drift accumulates.

### 5.4 Transcendentals

`sin`, `cos`, `tan` return exact Rational results at common angles (multiples of π/6, π/4, π/3, π/2, π). Other angles fall through to IEEE 754 approximation.

## 6. Concurrency Model

### 6.1 Coroutines

`async chisel` declares a coroutine. Coroutines are cooperatively scheduled on a single-threaded event loop. `await` suspends the current coroutine. `spawn` creates a new coroutine.

### 6.2 Channels

Channels are typed message queues with Go-style semantics:
- `channel(0)` — unbuffered (rendezvous)
- `channel(n)` — buffered with capacity n
- `ch <~ value` — send
- `<~ ch` — receive
- `close(ch)` — close, waking all receivers

### 6.3 Select

`select {}` multiplexes over multiple channel operations, executing the first arm that's ready.

## 7. Error Model

### 7.1 Dingir Tiers

10 error severity tiers named for the Sumerian divine council:

| Tier | Name | Severity |
|------|------|----------|
| 1 | Anu | Fatal |
| 2 | Enlil | Critical |
| 3 | Enki | Error |
| 4 | Ninhursag | Warning |
| 5 | Inanna | Caution |
| 6 | Nanna | Notice |
| 7 | Utu | Info |
| 8 | Nergal | Debug |
| 9 | Ningal | Trace |
| 10 | Dumuzi | Log |

### 7.2 Error Handling

`attempt { ... } shatter err { ... }` — try/catch equivalent.
`shatter expr` — throw an error.
`?` — Result propagation (unwraps Ok, early-returns Err).

### 7.3 Result Combinators

`unwrap`, `unwrap_or`, `map_ok`, `map_err`, `and_then`, `or_else`.

## 8. Standard Library

### 8.1 Builtin Namespaces

| Module | Description |
|--------|-------------|
| `Sacred` | Mathematical constants (PI, ROOT2, PHI, etc.) |
| `Std.Quantum` | Quantum computing simulator |
| `Fs` | File system I/O |
| `Net` | HTTP client |
| `Json` | JSON parse/stringify |
| `Re` | Regular expressions |
| `Time` | Date/time operations |
| `Os` | Operating system info |
| `Path` | File path manipulation |
| `Process` | Process execution, env vars |
| `Crypto` | Cryptographic hashing |
| `MathExt` | Extended math (gamma, erf, factorial) |
| `Ffi` | Foreign function interface |

### 8.2 Builtin Functions

175 builtin functions covering: reed operations (push, pop, map, filter, reduce, sort, etc.), clay operations (keys, values, merge, etc.), string operations (split, replace, trim, etc.), numeric operations (abs, sqrt, sin, cos, etc.), type inspection (type_of, is_num?, etc.), concurrency (channel, close, waitgroup, etc.), Result combinators (unwrap, map_ok, and_then, etc.).

## 9. Compilation Targets

### 9.1 Tree-Walker (default)

Direct AST interpretation with trampoline-based tail call optimization.

### 9.2 JIT (automatic)

Compiles chisel declarations to JavaScript via `new Function()`. V8 JIT-compiles these to native machine code. Hot-loop detection at threshold 50 calls. Inline cache on member access.

### 9.3 WASM (via `cune wasm`)

Emits WebAssembly Text format (WAT) for numeric functions. Requires `wat2wasm` for binary assembly.

### 9.4 LLVM IR (via `cune llvm`)

Emits LLVM Intermediate Representation for numeric functions. Requires `llc` for native compilation.

## 10. Tooling

| Tool | Command | Description |
|------|---------|-------------|
| Formatter | `cune --fmt` | Canonical code formatting |
| Type checker | `cune --typecheck` | Static type analysis |
| Combined check | `cune check` | Typecheck + format check |
| LSP server | `cune --lsp` | Editor integration (10 capabilities) |
| Doc generator | `cune doc` | Generate docs from --- comments |
| Doctest runner | `cune doctest` | Execute @example blocks |
| Debugger | `cune debug` | Step-through debugging |
| Package manager | `cune init/add/install` | Dependency management |
| Registry | `cune registry` | Local package registry server |
| WASM compiler | `cune wasm` | WebAssembly output |
| LLVM compiler | `cune llvm` | LLVM IR output |
