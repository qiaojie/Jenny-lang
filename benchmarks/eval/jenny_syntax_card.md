# Jenny v2.0 Syntax Card

Write `.jn` implementation matching `.jni` blueprint:

1. **Zero-`&` Parameter Modes**:
   - NEVER write `&T`, `&mut T`, `&self`, `&mut self`, or `<'a>`.
   - Default `x: T` and `self` = read-only borrow.
   - Mutation = `mut x: T`, `mut self` | Ownership = `own x: T`, `own self`.

2. **Bindings & Control Flow**:
   - Bindings: `val x = expr` (immutable), `var y: i64 = 0` (mutable). NEVER use `let`.
   - Non-`void` `fn` MUST use explicit `return expr`.
   - Value if: `val r = if cond { a } else { b }` (NO `? :`).
   - Guard: `guard cond else { raise Err.Variant }` (NEVER `return Err(...)`).
   - Cast: `x.as<i64>()` | Coalesce: `opt ?? def` | Pipe: `x |> f(a)`.

3. **Errors, Contracts & Dual-Track Memory**:
   - Propagate: `call(x)?` | Recover: `primary(x) catch err { fallback(x)? }`.
   - Unique box: `return *Type { f1: v1, ... }` (auto-freed on scope exit or `own`).
   - Region arena: `val a = Arena.new(64)` | `return *in(arena) Type { ... }`.
   - Shared handle: `return ^Type { f1: v1, prev: null, next: null }`.
