---
name: jenny-coding
description: >-
  Write, refactor, and debug Spinning Jenny (.jni blueprints and .jn implementations).
  Use whenever generating Jenny code, designing .jni module contracts/tests, choosing
  Jenny memory domains (stack, heap, arena, handle, gc), or fixing jenny check diagnostics.
---

# Spinning Jenny (`Jenny`) Coding Guide

Jenny is an AI-native systems & application language built around **dual-plane modules** (`.jni` blueprint + `.jn` implementation) and **three-mode parameter intent** (`readonly` default / `mut` / `own`), eliminating Rust-style `&`/`&mut` reference types and `<'a>` lifetime annotations.

## 1. Dual-Plane Module Architecture (`.jni` + `.jn`)

Every logical module `<mod>` consists of paired `<mod>.jni` and `<mod>.jn` files in the same directory (UTF-8 **without BOM**; `snake_case` filenames; matching `module <path>` headers).

### `.jni` Blueprint (Markdown + 2 Fences)
Top-level text is standard Markdown prose (**never** use `///` doc comments). Formal code goes in two fences:

1. ```` ```jenny_decl ```` — Public/package contract surface:
   - `module <path>` and `import` / `pub import`
   - `pub` or `pkg` types (`struct`, `enum`, `error`, `trait`, `type`), `const`, `static`, `impl` headers, and function/method **signatures without bodies**.
   - **No private top-level items** (`E0118`; private fields inside a `pub`/`pkg` `struct` ARE allowed so layout and auto-traits are known).
   - Hoare contracts on signatures/structs:
     - `invariant <expr>` or `invariant { <expr>... }` inside `struct`
     - `requires <cond> [else ErrType.Variant]` (auto-woven at entry; do **not** duplicate manual check if `else ErrType.Variant` is declared)
     - `ensures <cond>` (supports `result` and `old(expr)` where `expr` is `TrivialCopy` or `SharedValue`, e.g. `old(self.len)`). **Mandatory rule (`E0108`)**: Any `pub fn` with `mut self` that directly mutates `self.<field>` (via `=`, `+=`, or `self.<field>[i] = ...`) **must** declare at least one `ensures` clause in `.jni`!
2. ```` ```jenny_test ```` — Verification tests (excluded from production builds):
   - Single-line assertion: `add(1, 2) => 3`, `fallible_fn(3) => 42` (no `ok(...)` wrapper), or `parse("") => err(ParseError.Empty)` *(for Tier-2 error unions `! (E1 | E2)` or built-in domain errors, prefer `assert(f(x) is err(E2.Var))` inside a `test "..."` block)*
   - Multi-line test block (behaves like `-> void!`, so `?` propagates test failure; check errors via `assert(f(0) is err(MyErr.Bad))`):
     ```jenny
     test "basic workflow" {
       var buf = RingBuffer.new()
       buf.push(42)?
       assert(buf.pop()? == 42)
     }
     ```

### `.jn` Implementation
- Contains **only** function/method bodies and module-private helper types/functions.
- **Do NOT re-declare `.jni` items**: Omit `.jni`'s `pub`/`pkg` `struct`, `enum`, `error`, `trait`, and `type` declarations in `.jn` (they are paired automatically), and **never** re-state `const` or `static` from `.jni` (`E0317`).
- **Exact parity (`E0114`)**: Every implemented function/method's parameter **names**, modes (`mut`/`own`/default), types, return type, and `! ErrorSpec` must match `.jni`. Contracts (`requires`/`ensures`/`invariant`) are inherited automatically—omit them in `.jn`.
- **No undeclared `pub` items (`E0115`)**: Any `pub` item in `.jn` must exist in `.jni`.

---

## 2. Top Hallucination Traps (Rust / TypeScript / Go $\rightarrow$ Jenny)

| Forbidden / Wrong | Idiomatic Jenny | Rule / Diagnostic |
| :--- | :--- | :--- |
| `&T`, `&mut T`, `&self`, `<'a>` | `x: T` / `self`, `mut x: T` / `mut self`, `own x: T` / `own self` | Zero `&` references & zero lifetimes (`E0101`, `E0105`) |
| `let x = 1`, `let mut y = 2`, `if let` | `val x: i64 = 1`, `var y: i64 = 2`, `if x is some(v)` | `let` is forbidden (`E0102`) |
| `std::mem::swap`, `Err::Full`, `i64::MAX` | `std.mem.swap`, `Err.Full`, `i64.MAX`, `T.Assoc` | `.` is the **only** path separator (`E0110`) |
| `Option<T>`, `Result<T, E>`, `Ok(v)`, `Err(e)` | `T?` (`null` / `some(v)` / `??`), `T ! E` (`return v` / `raise E.Var` / `?`) | Built-in `?` and `!` type constructors (`E0107`) |
| `match x { A => 1, _ => 0 }` | `match x { E.A -> 1, _ -> 0 }` | **`match` arms use `->`** (`=>` is only for `fn(x) => expr` and `jenny_test`) |
| `Pat -> return v` / `Pat -> raise e` | `Pat -> { return v }` or `return match ... { Pat -> v }` | `match` arm RHS is `Expr \| Block`; statements (`return`/`raise`/`=`) need `{ ... }` (`E0105`) |
| Tail return `fn f() -> i64 { 42 }` | `fn f() -> i64 { return 42 }` | Non-`void` `fn` & multi-line closures **must** write explicit `return` |
| Bare block `{ var x: i64 = 1 }` | Prefer inline temp `sort(v.as_mut_slice())`, helper fn, or `drop g` (`if true { ... }` only as fallback) | Standalone block statement does not exist (`E0105`); `drop(x)` is `E0111` |
| `Point { x: 1, y: 2, }` (trailing `,`) | `Point { x: 1, y: 2 }` (**no trailing comma** in construction/array/arg lists!) | Trailing `,` in `ConstructExpr` breaks speculative parse (`E0105` `期望循环标签名`) |
| `val v = Vec.new()`, `val b = InlineBuf.new()`, `val n = 0` | `val v: Vec<i64> = Vec.new()`, `val b: InlineBuf<i64, 8> = InlineBuf.new()`, `val n: i64 = 0` | **Declared type visible on line** (`E0311`, see §3) |
| `Vec<i64>.new()`, `Vec.new<i64>()` | `val v: Vec<i64> = Vec.new()`; free generic call `f<i64>(x)` | No type args on associated value paths (`E0105`) |
| `x as i64` | `x.as<i64>()` or fallible `x.try_as<i32>()?` | Explicit method cast (`E0103`) |
| `()` unit type, `pair.0`, `pair.1` | `void` return, tuple `(A, B)` ($\ge 2$ items), **`pair.p0`**, **`pair.p1`** | Tuples use `.p0`, `.p1` or `val (a, b) = pair` (`P-29`) |
| Passing `Vec<T>` / `[N]T` / `InlineBuf<T, N>` to `[]T`, `String` to `str` | `v.as_slice()`, `v.as_mut_slice()`, `b.as_slice()`, `b.as_mut_slice()`, `arr.as_slice()`, `arr.as_mut_slice()`, `s.as_str()` | No implicit container-to-view coercion (`P-25`/`P-39`; `"lit"` subtypes `str`/`String`, never `mut []u8`) |
| Writing elements through `[]T` (`s[i] = v`) | Use explicit `mut []T` (`val m: mut []i64 = v.as_mut_slice(); m[i] = v`) | `[]T` is **always read-only** (`E0106`, `P-38`); `mut []T` is the exclusive mutable slice view |

---

## 3. Core Language Rules

### 3.1 Bindings & Line-Local Type Visibility (`E0311`)
- `val` = immutable binding; `var` = mutable binding; `const NAME: Type = expr` = compile-time constant.
- Every `val` / `var` **must** carry `: Type` **unless** the RHS is one of the **6 nominal constructions**:
  1. Struct / record-variant literal: `val p = Point { x: 1, y: 2 }` (for generics, write full args `val b = Box<i64> { v: 1 }` or annotate `val b: Box<i64> = Box { v: 1 }`)
  2. Enum / error variant: `val s = Status.Ready` or `val e = Event.Tick(10)` (non-generic)
  3. Scalar construction: `val x = i64 { 42 }`
  4. Fixed array construction: `val a = [4]i32 { 1, 2, 3, 4 }` or `val z = [256]u8 { fill: 0 }`
  5. `new <head> <nominal>`: `val n = new heap Node { v: 1 }`, `val s = new stack [len]u8 { fill: 0 }`, `val p = new arena(ar) Item { id: 1 }`, `val h = new handle Entity { hp: 10 }`
  6. Fully typed closure literal: `val f = fn(x: i64) -> i64 => x + 1`
- Destructuring `val (a, b) = pair`, `for x in items`, and pattern bindings (`if opt is some(v)`) infer from the source.
- Statements end at newline (ASI); no semicolons needed unless placing multiple statements on one line.

### 3.2 Parameter Modes, Call Sites & Explicit Deref (`*`)
- **Readonly (default `x: T`)**: Call as `f(x)`. Caller retains ownership; `x` cannot be mutated inside `f` (`E0106`).
- **In-place mutable (`mut x: T`)**: Call **must** write `f(mut x)` (requires `var x` or `mut`/`own` param, and `x` not frozen by a live view `E0202`).
- **Ownership transfer (`own x: T`)**: Call writes `f(own x)` when `x` is a named place of a `NeedsDrop` or generic `T` type (`x` becomes `Moved`, later use is `E0201`). Do **not** write `own` on temporaries, function results, `TrivialCopy` scalars, or views (`W0203`). Never move a single field `own s.field` out of a live struct/tuple/array (`E0214`); use `T?` + `.take()` or `std.mem.replace`.
- **Boolean literal arguments**: Passing a bare `true` / `false` literal to a `bool` parameter requires its parameter label: `configure(4, verbose: true)`.
- **Explicit unboxing (`*p`, `E0216`)**: `heap T` and `borrow T` never implicitly coerce to `: T` arguments—write `foo(*p)`, `bar(mut *p)`, `consume(own *p)`, `*p = new_val`. Method calls `p.method()` auto-deref one layer on `heap T` (and `borrow T`), **never** on `handle(own) T` / `handle T` (call `h.get()?` first).
- **Explicit Mutable Slices `mut []T` & Exclusive Views (`P-38`)**:
  - `[]T` is **always read-only** (`s[i] = v` is `E0106`, even on `var s: []T` or `mut s: []T`).
  - `mut []T` (from `v.as_mut_slice()`, `arr.as_mut_slice()`, `new stack [n]T { fill: 0 }`, `arena_mut_slice.get_mut()?`, `m.slice_mut(start, len)`, or `m.split_at_mut(mid)`) is a **first-class exclusive mutable view** (`mut []T ⪯ []T`, `mut []? T ⪯ []? T`): element writes `m[i] = v` and `m.swap(i, j)` work directly on `val m: mut []T` or parameter `m: mut []T` (add `var m` / `mut m` only when rebinding the slice header `m = tail`).
  - **Exclusivity**: While `m: mut []T` (or `d: mut dyn Trait`) is live, its host is **exclusively locked** (neither read `E0106` nor write `E0202`), and `m` cannot be aliased (`f(m, m)` is `E0106`). Use `val (l, r) = m.split_at_mut(mid)` for disjoint mutable halves (supports recursive divide-and-conquer).
  - **Exclusive view limits**: Neither `mut []T` nor `mut dyn Trait` can be stored in `struct`/`enum`/`[N]T` fields (`E0203`) or passed as generic type arguments (`E0515`, e.g., `Vec<mut []i64>`, `id<mut []i64>`). Range indexing `m[a..b]` always yields read-only `[]T`; use `m.slice_mut(start, len)` for a mutable subslice.
  - **Narrowing an exclusive borrow**: Because Jenny has no bare `{ ... }` block statement (`E0105`), prefer passing an **inline temporary** (`fill_zeros(v.as_mut_slice())`) or **extracting a small helper function**; only use `if true { ... }` as a last-resort fallback.
  ```jenny
  fn fill_inc(dst: mut []i64) -> void {
    var cur: mut []i64 = dst
    var n: i64 = 1
    while cur.len() > 0 {
      val (head, tail) = cur.split_at_mut(1)
      head[0] = n
      n += 1
      cur = tail
    }
  }
  // Caller: fill_inc(v.as_mut_slice())  // exclusive lock ends immediately after call
  ```

### 3.3 Errors, Nullable, Pattern Matching & Control Flow
- **Three-tier error signatures**:
  - Exact: `fn parse(s: str) -> i64 ! ParseError`
  - Domain union: `fn load(p: str) -> Config ! (ParseError | FsError)` (or `| AnyError`)
  - Top-level shorthand: `fn run() -> void!` (same as `-> void ! AnyError`)
- **Raise / Propagate / Catch / Guard**:
  ```jenny
  guard !raw.is_empty() else {
    raise ParseError.EmptyInput
  }
  val v: i64 = step_one(raw)?
  val safe_v: i64 = fallible_op(v) catch err {
    0
  } // `catch { 0 }` or `catch _ { 0 }` also valid when error value is unused
  ```
  *(Note: `guard ... else { ... }` block **must** diverge via `return`, `raise`, `break`, or `continue` `E0338`.)*
- **Nullable (`T?`)**: Default types are non-null. Non-null values `v: T` **widen implicitly** to `T?` (`return v` or `val x: i64? = 42`—no `some(...)` needed in value position!). Narrow `T?` via `if x != null { ... }`, `if x is some(v) { ... }`, `guard x is some(v) else { ... }`, or `val y: i64 = opt ?? 0`. *(Built-in nullable fat pointers `handle T`, `arena T`, `gc(weak) T` use `p == null` / `p != null`, **not** `is null` `E0345` and **never** add `?` `E0301`/`E0331`.)*
- **Exhaustive `match` (`E0337`)**: Arms use `->`. Value-position `if`/`match` blocks may end with a bare value expression; `fn` bodies still require `return`:
  ```jenny
  val code: i32 = match status {
    Status.Ok(v) if v > 0 -> v
    Status.Ok(_) -> 0
    Status.Failed { retryable } -> if retryable { 1 } else { -1 }
  }
  ```
  *(Note: single bare identifier in a pattern is always a variable binding; enum/error variants always qualify with `Type.Variant`.)*

### 3.4 Generics, Traits, Closures & Pipes
- **Marker bounds (`P-33` / `P-39`)**: Generic containers (`Vec<T>`, `SlotBuf<T>`, `InlineBuf<T, const N>`) require `T: NonView` (`InlineBuf<view, N>` reports `E0515`, `N < 0` or layout > `isize.MAX` reports `E0344`, and `InlineBuf` is `UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable` with zero heap allocation—ideal for `SmallVec<T, const N>`). Putting generic `T` inside `heap T` / `handle(own) T` / `borrow T` requires `T: Boxable` (`Boxable` implies `NonView`); `arena T` requires `T: Boxable + ArenaStorable` (`arena []T` requires `T: ArenaStorable`). Combine bounds with `+` (e.g. `<K: NonView + Eq + Hash>`).
- **Generic `impl` & Trait `impl` headers**:
  - Inherent generic `impl`: `impl<T: NonView + Clone> RingQueue<T> { pub fn len(self) -> isize { ... } }` (write explicit `RingQueue<T>` as return type rather than `Self` when attaching `ensures`).
  - **Generic associated functions & protocol static methods (`R03 IT-5`)**: Both inherent zero-arg constructors (`impl<T: NonView> MyBox<T> { pub fn new() -> MyBox<T> }`) and trait static methods (`impl<T: Default> Default for Wrapper<T> { pub fn default() -> Wrapper<T> { return Wrapper { value: T.default() } } }`) are supported by the checker and `jrt`. Inside a generic body, call bound static methods directly on the type parameter (`T.default()`). At call sites, never put type args on the type head (`Wrapper<i64>.default()` is `E0105`); bind them via expected type (`val w: Wrapper<i64> = Wrapper.default()`, `val b: MyBox<i64> = MyBox.new()`).
  - Trait declaration & `impl`: methods inside `pub trait Foo { fn bar(self) -> i64 }` omit `pub`; in `impl Foo for MyType { pub fn bar(self) -> i64 { ... } }`, match `.jni`'s `impl Foo for MyType` declaration.
- **Built-in Type-Set Generics**: `<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>` support `T.BITS`/`T.MIN`/`T.MAX`, direct `T.default()` (no `+ Default`), `(0).as<T>()`, fixed `isize` bit-count returns, `P-42` tuple destructuring (`widening_mul`/`overflowing_*`), and primitive extension trait associated types (`T.Unsigned`); see [builtins_and_stdlib.md](./references/builtins_and_stdlib.md).
- **Auto-synthesized `Eq` & `Hash`**: User `struct` / `enum` without custom `drop` automatically satisfy `Eq` and `Hash` when all fields do (`Ord`, `Default`, `Clone` are implemented explicitly when needed; `f32`/`f64` do **not** implement `Eq`/`Ord`/`Hash`).
- **Zero-implicit-capture closures (`E0212`)**: Every outer variable used in a closure **must** appear in `[...]`:
  - `fn(x: i64) -> i64 => x * 2` (pure, zero capture)
  - `fn[limit, mut total, copy tag](x: i64) -> void { if x < limit { total += x } }` (stack closure view; cannot escape function `E0205`; parameter types can be omitted **only** when passed directly to a typed `fn(...)` parameter).
  - Function type annotations never write `[...]`: `action: fn(i64) -> void`.
- **Pipe `|>`**: `x |> f(a)` $\Rightarrow$ `f(x, a)`; placeholder `x |> g(a, _)` $\Rightarrow$ `g(a, x)`.

---

## 4. Standard Library Production Discipline (`library/std/`, `R-Std-1`–`R-Std-7`)

When designing `.jni` blueprints or writing `.jn` implementations under `library/std/`, obey all 7 production red lines:

- **`R-Std-1` (`--unchecked` Release safety boundary)**: `requires`/`ensures`/`invariant` are erased under `--unchecked`. **Never** guard memory bounds, UTF-8 char boundaries, output buffer capacity, or container invariants solely via `requires`—always write unconditional runtime checks in `.jn` (return `T?`, `! DomainError`, or built-in non-erasable bounds faults). **`assert(...)` is strictly test-only (`jenny_test`) and MUST NEVER be used as a runtime guard in production `.jn` code**; for scalar preconditions (e.g., `chunk_size <= 0`) that must fault unconditionally under `--unchecked`, trigger a built-in slice fault such as `if chunk_size <= 0 { val _: mut []T = s.slice_mut(0, -1) }` (emits `BAD_LENGTH` on both `jrt` and `C99`).
- **`R-Std-2` (Error tiers)**: Single-cause miss/overflow → `T?`; multi-cause parse/codec/host failure → `T ! DomainError` (normal two-state results use a named `enum`); API precondition violation → `requires` / `Fault`.
- **`R-Std-3` (Hardware intrinsics first & `max_allocs = 0`)**: Whenever an $O(1)$ built-in hardware primitive exists (`leading_zeros`/`trailing_zeros`/`count_ones`/`rotate_*`/`swap_bytes`/`reverse_bits`/`widening_mul`/`carrying_add`/`borrowing_sub`/`mul_add`/`round_ties_even`/`checked_*`/`overflowing_*`/`wrapping_*`/`saturating_*`), **never** write a bit-shift loop or double-rounding `(a * b) + c`. Document worst-case time/space complexity in `.jni`; pure scalar/in-place algorithms enforce `max_allocs = 0`.
- **`R-Std-4` (Zero `_i64` suffixes & `isize` sizes)**: Prefer type-set generics (`<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>`) + extension traits over C-style `_i64`/`_isize`/`_u64` suffixes. Unify lengths, indices, and bit counts on `isize` (`usize` only for `sizeof`/`alignof`/`isize.unsigned_abs`).
- **`R-Std-5` (Two-level facade & `__jn_*` isolation)**: Public import is `import std.<domain>` (except `std.codec.{hex,base64,varint}`); internal submodules use `vis = "pkg"` + `pub import std.<domain>.<sub>.{...}`; `__jn_mem_*` internals are `std`-package-only (`E0347` outside `std`).
- **`R-Std-6` (Dual-backend & dual-word-size)**: Must pass `jrt` + `--backend=c99` (64-bit & `--target-bits=32`, zero leaks, ASan/UBSan), holdout probes, and $\ge 5$ mutation kills.
- **`R-Std-7` (100% English under `library/std/`)**: All `.jni` prose/tables/comments/test titles and `.jn` comments under `library/std/` MUST be strictly English with **zero CJK characters** (`[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]`).

### `tools/std_test.ts` Budget Header (`C5`) & Verification CLI (`C6` / `R-Std-7`)
Declare optional `C5` budgets in a single HTML comment **before the first fenced code block** of `<mod>.jni` (allowed keys: `max_allocs`, `max_steps`, `max_scale_alpha`, `max_step_ratio`, `tier` ∈ `{Stub, Prototype, Frozen-Blueprint, Production}`; unknown/malformed/post-fence tags fail closed):
```markdown
<!-- std_test: max_allocs=0, max_steps=5000, max_scale_alpha=0.35, max_step_ratio=2.0, tier=Frozen-Blueprint -->
```
Run standard-library gates via:
```bash
node tools/std_test.ts <target_module> --stage <coding|preflight|accepting> \
  [--c99 | --no-c99] [--c99-bits32 <auto|on|off>] [--c99-sanitize <auto|on|off>] \
  [--max-allocs <n>] [--max-steps <n>] [--max-scale-alpha <f>] [--max-step-ratio <f>] \
  [--english-only <auto|on|off>] [--holdout <probe.jni>] [--scale-probe <probe.jni>]
```
*(Notes: `preflight`/`accepting` run `C4` revdeps + `C6` C99 64-bit by default; `--holdout` is accepted **only** in `--stage accepting`; use `--c99-bits32 on` on 32-bit-capable hosts before `Production` promotion.)*

---

## 5. Reference Manuals (Load On Demand)

- **Choosing & using storage domains** (`heap`, `new stack`, `SlotBuf`, brandless `BumpArena` / `arena T`, `handle(own) T` + `handle T` + `borrow`, `gc T`): read [memory_domains.md](./references/memory_domains.md).
- **Exact built-in & `std` methods/types** (`Vec`, `String`/`str`, scalars & `P-42` hardware intrinsics, type-set generic idioms, `Tuple`, traits, `@operator`, `std.mem`/`std.cmp`/`std.math`/`std.io`): read [builtins_and_stdlib.md](./references/builtins_and_stdlib.md) **before guessing method names**.

---

## 6. Compiler Self-Check & Self-Healing Workflow

1. Write `<mod>.jni` (or read frozen blueprint) and `<mod>.jn` (UTF-8 without BOM, LF endings).
2. Run static check with machine-readable fix recipes and fix all diagnostics (`errorCount == 0`):
   ```bash
   jenny check <mod>.jn --ai-json
   ```
3. Run dual-backend verification (`jrt` checks contracts, leaks, UAF, `EXCLUSIVE_VIOLATION`, and runtime borrows; `--backend=c99` verifies native C99 codegen & ABI):
   ```bash
   jenny run <mod>.jn && jenny run --backend=c99 --all <mod>.jn
   # For paired .jni + .jn blueprints:
   jenny test <mod>.jni && jenny test --backend=c99 <mod>.jni
   ```
