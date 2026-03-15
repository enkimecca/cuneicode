# Cuneicode language reference

## Types

Cuneicode has five core types. Every number is an exact rational.

| Type | Example | Notes |
|------|---------|-------|
| `num` | `42`, `3.14`, `1/3`, `0xFF` | Exact rational (BigInt numerator/denominator) |
| `str` | `"hello"` | UTF-8 string |
| `bool` | `true`, `false` | Boolean |
| `reed` | `[1, 2, 3]` | Array (heterogeneous) |
| `clay` | `clay{ a: 1, b: "hi" }` | Object/map |
| `none` | `none` | Null value |

Union types: `mark x: num | str = 42`

## Variables

```
mark x = 42           -- mutable
seal y = 100           -- immutable (cannot reassign)
frozen z = [1, 2, 3]   -- deeply immutable
```

## Functions

```
chisel add(a, b) {
  give a + b
}

-- With types
chisel greet(name: str) -> str {
  give "Hello, " + name
}

-- Default parameters
chisel pow(base, exp: num = 2) {
  give base ** exp
}

-- Variadic
chisel sum(...nums) {
  give reduce(nums, scribe(a, b) => a + b, 0)
}

-- Lambda (arrow)
mark double = scribe(x) => x * 2

-- Lambda (legacy bar syntax)
mark triple = |x| x * 3
```

## Control flow

```
-- Conditional
when x > 0 {
  inscribe "positive"
} else when x == 0 {
  inscribe "zero"
} else {
  inscribe "negative"
}

-- Range loop
cycle i from 1 to 10 {
  inscribe i
}

-- Collection loop
cycle item in [1, 2, 3] {
  inscribe item
}

-- While loop
whilst x > 0 {
  x = x - 1
}

-- Pattern matching
carve value {
  face 1 { inscribe "one" }
  face 2 { inscribe "two" }
  face _ { inscribe "other" }
}
```

## Error handling

```
attempt {
  shatter "something went wrong"
} shatter err {
  inscribe "Caught: " + str(err)
}

-- Dingir tiers (severity levels)
shatter Anu("fatal error")       -- tier 1 (fatal)
shatter Enlil("system error")    -- tier 2
shatter Enki("logic error")      -- tier 3 (default)

-- Result type with ? propagation
mark result = risky_function()?
```

## Pipe operator

```
[1, 2, 3, 4, 5]
  |> filter(scribe(x) => x > 2)
  |> map(scribe(x) => x * 10)
  |> sum
```

## Channels and concurrency

```
mark ch = channel(10)
ch <~ 42              -- send
mark val = <~ ch      -- receive
close(ch)

-- Select
select {
  face <~ ch1 { inscribe "from ch1" }
  face ch2 <~ value { inscribe "sent to ch2" }
}
```

## 210 builtins (selected)

### Type conversion
`str(x)`, `num(x)`, `bool(x)`, `type_of(x)`

### String (25+)
`length`, `upper`, `lower`, `trim`, `split`, `join`, `replace`, `slice`, `contains`, `starts_with`, `ends_with`, `pad_left`, `pad_right`, `char_at`, `char_code`, `from_char_code`, `capitalize`, `words`, `lines`, `escape_html`, `truncate`, `matches`, `repeat`, `index_of`, `format`

### Reed/array (25+)
`push`, `pop`, `shift`, `unshift`, `map`, `filter`, `reduce`, `each`, `sort`, `sort_by`, `reverse`, `slice`, `find`, `unique`, `flatten`, `flat_map`, `zip`, `enumerate`, `range`, `chunk`, `window`, `take_while`, `drop_while`, `partition`, `scan`, `group_by`, `min_by`, `max_by`, `frequencies`, `count`, `sum`, `any?`, `all?`, `first`, `last`, `size`

### Clay/object
`keys`, `values`, `entries`, `has`, `merge`, `to_json`, `from_json`

### Math
`abs`, `floor`, `ceil`, `round`, `clamp`, `min`, `max`, `gcd`, `lcm`, `sqrt`, `sin`, `cos`, `tan`, `log`, `random`

### Sacred constants
`Sacred.PI`, `Sacred.TAU`, `Sacred.E`, `Sacred.PHI`, `Sacred.ROOT2`, `Sacred.ROOT3`, `Sacred.LN2`, `Sacred.LN10`

## 18 namespaces

See the quickstart guide or README for the full list with descriptions.

## CLI commands

```
cune                           REPL
cune file.cune                 Run file
cune check file.cune           Type check
cune api [port]                Start verification API
cune test [--watch] [--filter] Run tests
cune bench [--compare]         Benchmarks
cune fuzz [n] [--seed N]       Fuzzer
cune proptest [n]              Property tests
cune profile file.cune         Profiler
cune doc file.cune             Generate docs
cune wasm file.cune            Compile to WASM
cune llvm file.cune            Compile to LLVM IR
cune registry [port]           Package registry
```
