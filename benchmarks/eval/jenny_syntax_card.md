# Jenny Syntax Card (Current Spec — `v0.2` Sync Core & Domains)

Write paired `<mod>.jni` (Markdown + ```` ```jenny_decl ```` + ```` ```jenny_test ````) and `<mod>.jn` implementation bodies (UTF-8 no BOM, `.` is the **only** path separator—never `::` `E0110`):

1. **Three-Mode Parameters & Explicit Deref (Zero `&` / Zero `<'a>`)**:
   - **Never** write `&T`, `&mut T`, `&self`, `<'a>`, `*Type`, or `^Type` (`E0101`/`E0105`).
   - Modes: `x: T` / `self` $\rightarrow$ `f(x)` (readonly borrow) | `mut x: T` / `mut self` $\rightarrow$ `f(mut x)` (in-place mutation) | `own x: T` / `own self` $\rightarrow$ `f(own x)` (move named `NeedsDrop` / generic `T` binding; **omit** `own` on literals, temporaries, `TrivialCopy`, and views `W0203`).
   - Bare `bool` literal args require parameter labels: `run_task(10, dry_run: true)`.
   - No implicit unboxing (`E0216`): pass `p: heap T` / `borrow T` to `: T` as `f(*p)`, `f(mut *p)`, `f(own *p)`, `*p = v`. `p.m()` auto-derefs 1 layer on `heap T` / `borrow T`, **never** on `handle` (`h.get()?` first).

2. **Bindings, Line-Local Type Visibility (`E0311`) & Control Flow**:
   - Use `val` (immutable), `var` (mutable), `const K: i64 = 1`. **Never** `let` / `if let` (`E0102`), `? :`, `++`/`--`, standalone `{ ... }` block statements (`E0105`; release early with `drop x`, never `drop(x)` `E0111`), or **trailing commas in struct/array construction expressions** (`Point { x: 1, y: 2 }` has **no** trailing comma `E0105`).
   - In `.jni`, any `pub fn (mut self)` directly mutating `self.<field>` (`=`, `+=`, `self.f[i] = ...`) **must** declare at least one `ensures` clause (`E0108`). Omit `.jni`'s `pub`/`pkg` types (`struct`/`enum`/`error`/`trait`/`type`) and `const`/`static` (`E0317`) in `.jn`.
   - `val`/`var` **must** write `: Type` (`val v: Vec<i64> = Vec.new()`, `val n: i64 = 0`) **unless** RHS is nominal construction (`Point { x: 1, y: 2 }`, `Box<i64> { v: 1 }`, `Err.Empty`, `i64 { 42 }`, `[4]i32 { fill: 0 }`, `new heap Node { ... }`, `new stack [n]i64 { fill: 0 }`, `new handle Node { ... }`, `new arena(a) Node { ... }`, or fully typed closure). Destructuring `val (a, b) = pair` infers types.
   - Non-`void` `fn` and multi-line closures **must** use explicit `return expr` on all exits.
   - **`match` arms use `->`** (`match x { E.A(v) -> v, _ -> 0 }`; arm RHS is `Expr | Block`, so wrap statements like `return`/`raise`/`=` in `{ ... }`: `E.Bad -> { raise Err.Bad }`); single-line closures use `=>` (`fn(x: i64) -> i64 => x + 1`); `jenny_test` assertions use `=>` (`f(2) => 4`, `g(0) => err(MyErr.Bad)`).
   - Narrow `T?` (`null` / `opt ?? def` / `opt.take()`, never `Option<T>` `E0107`; non-null `v: T` widens implicitly to `T?` on `return`/init): `if x is some(v) { ... }` or `guard x != null else { raise MyErr.Missing }` (`else` block must diverge `E0338`).

3. **Three-Tier Errors, Casts, Views, Tuples & Generics**:
   - Errors (`pub error E { Var = "msg", Code(i32) }`, never `Result<T, E>` `E0107`): exact `T ! E`, union `T ! (E1 | E2)`, shorthand `T!` (`T ! AnyError`). Raise: `raise E.Var` | Propagate: `call()?` | Recover: `call() catch err { fallback }`.
   - Casts: `x.as<i64>()`, `x.try_as<i32>()?` (never `x as i64` `E0103`). No turbofish on value paths (`Vec<i64>.new()` is `E0105`; free generic fn call is `f<i64>(x)`).
   - Explicit view conversion (`P-25`): `vec.as_slice() -> []T`, `arr.as_slice() -> []T`, `str_own.as_str() -> str` (`"literal"` subtypes both `str` and `String`). Compare `Vec` via `v1.as_slice() == v2.as_slice()`.
   - Tuples (`P-29`, $\ge 2$ items; use `void` instead of `()`): `(i64, String)`, fields **`t.p0`**, **`t.p1`** (never `t.0`).
   - Generic bounds (`P-33`): containers need `<T: NonView>`, ref constructors (`heap`/`handle`/`borrow`) need `<T: Boxable>`, arena objects need `<T: Boxable + ArenaStorable>`. Zero-implicit-capture closures (`E0212`): `fn[limit, mut sum, copy tag](x: i64) -> void { ... }`.

4. **Synchronous Storage Domains**:
   - **Heap**: `val p = new heap Node { ... }`, nullable `heap? Node = null`, compare values `*a == *b`.
   - **Stack slice**: `var buf = new stack [n]i64 { fill: 0 }` (`[]i64`, `T: TrivialCopy`, frame-local; mutable in-place via `buf[i] = v` when `var` / `mut`).
   - **Handle pool (`P-20`)**: owner `val h = new handle Node { ... }` (`handle(own) Node`, nullable `handle(own)? Node`), weak `val w: handle Node = h.weak()` (built-in `null`, check `w == null`, never `handle?` `E0301` or `is null` `E0345`). Borrow via `val g: borrow Node = w.get()?` / `var gm: borrow(mut) Node = w.get_mut()?` (`! HandleError`), release early with `drop gm`.
   - **Brandless Arena (`P-35`)**: `val a: BumpArena = BumpArena.new(4096)`, `val p = new arena(a) Node { ... }` (`T: ArenaStorable`, built-in `null`, never `arena?` `E0331`), `a.alloc_str(s) -> arena str`, `a.alloc_slice(xs) -> arena []T`. Access via `p.get()?` / `p.set(v)?` (`! ArenaError`) or `@safe("reason")` direct `*p` / `p.field`.
