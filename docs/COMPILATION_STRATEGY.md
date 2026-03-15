# Cuneicode compilation strategy

## Current state

The WASM and LLVM backends compile numeric functions (f64 arithmetic, conditionals, loops). String literals are stored in WASM linear memory with a bump allocator. A function table enables indirect calls for closures.

## What's not yet compiled

- Clay objects (maps) — need a heap-allocated representation
- Reed arrays — need length-prefixed memory layout
- Closures with captured variables — need environment pointers
- Channels — need runtime library support

## Proposed strategy

### Clay objects → WASM linear memory

Layout: `[tag:4][refcount:4][field_count:4][field_entries...]`
Each field entry: `[key_offset:4][key_len:4][value_tag:4][value:8]`

Value tags: 0=none, 1=rational(f64), 2=string(offset), 3=bool(i32), 4=clay(offset), 5=reed(offset)

Operations:
- `clay.get(key)` → linear scan of field entries, return value
- `clay.set(key, val)` → find existing or append
- `clay.has(key)` → scan and return bool

This is O(n) per access but sufficient for small objects (typical clay has <20 fields). For larger objects, a hash table layout would be needed.

### Reed arrays → WASM linear memory

Layout: `[tag:4][refcount:4][length:4][capacity:4][elements...]`
Each element: `[value_tag:4][value:8]` (12 bytes)

Operations:
- `reed[i]` → bounds check + direct offset: `base + 16 + i * 12`
- `push(reed, val)` → check capacity, grow if needed (realloc), append
- `length(reed)` → read from offset 8

Growth strategy: double capacity when full (standard amortized O(1) push).

### Closures → function table + environment

Closure representation: `[func_index:4][env_ptr:4]`

The environment is a clay object on the heap containing captured variables. When calling a closure:
1. Load env_ptr
2. Push captured variables from env onto the stack
3. Call indirect via func_index

This requires the WASM function table (`table`, `call_indirect`) which is already implemented.

### Rational numbers → WASM

Two approaches:
1. **f64 pair**: store as (f64 numerator, f64 denominator) — fast, limited to 53-bit integers
2. **BigInt on heap**: store as variable-length byte arrays — slow, unlimited precision

For the initial compilation target, approach 1 covers most programs. Approach 2 would be added when users need BigInt in compiled output.

### Garbage collection

The WASM GC proposal (Phase 4) would be ideal. Until it's widely supported:
- Use reference counting with cycle detection (the GC module already implements mark-and-sweep)
- Compile `GCHeap.alloc()` calls into the output
- Run the sweep phase periodically (every N allocations)

### LLVM strategy

LLVM IR already supports:
- Struct types for clay layout
- Array types for reed layout
- Function pointers for closures
- Calls to runtime library functions (GC, string ops)

The strategy is to compile Cuneicode types to LLVM struct types and generate calls to a small runtime library (written in C) that handles allocation, GC, and string operations.

## Timeline estimate

| Feature | Effort | Impact |
|---------|--------|--------|
| Reed compilation | 200 LOC | Enables array-heavy programs |
| Clay compilation | 300 LOC | Enables object-heavy programs |
| Closure compilation | 200 LOC | Enables functional patterns |
| Rational as f64 pair | 100 LOC | Enables exact arithmetic in compiled output |
| GC integration | 300 LOC | Prevents memory leaks |
| Runtime library (C) | 500 LOC | Backing for LLVM native binaries |
