# Jenny v2.0 Syntax Card

Write `.jn` implementation matching the `.jni` blueprint:

1. **Zero-`&` Parameter Modes**:
   - NEVER write `&T`, `&mut T`, `&self`, `&mut self`, or `<'a>`.
   - Default `x: T` and `self` = read-only borrow (never moves caller value).
   - In-place mutation = `mut x: T`, `mut self`.
   - Ownership transfer = `own x: T`, `own self`.

2. **Bindings & Control Flow**:
   - Immutable: `val x = expr` | Mutable: `var y: i64 = 0` (NEVER `let`).
   - Non-`void` `fn` MUST use explicit `return expr`.
   - Value if: `val r = if cond { a } else { b }` (NO `? :`).
   - Guard: `guard cond else { raise Err.Variant }`.
   - Pattern test: `if x is Err.Variant` (NO `if let`).
   - Cast: `x.as<i64>()` | Null-coalesce: `opt ?? default_val` | Pipe: `x |> f(a) |> g(b)`.

3. **3-Tier Errors & Contracts**:
   - `T ! SpecificErr` (low), `T ! (BizErr | AnyError)` (domain), `T!` (top).
   - Propagate: `call(k: v)?` | Recover: `primary(x) catch err { fallback(x)? }`.
   - `.jni` `requires`/`ensures`/`invariant` are woven automatically; do not repeat `requires` in `.jn`.
