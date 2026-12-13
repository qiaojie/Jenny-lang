# Jenny Memory Domains Reference (Current Synchronous Spec)

Jenny organizes memory along a spectrum from **static zero-cost ownership** to **opt-in runtime-witnessed sharing**—without `&'a` lifetimes.

> **Important**: Arena brands (`BumpArena<'a>`, `arena('a) T`) and legacy pointer sigils (`*T`, `^T`, `*in(arena)`) do **not** exist in Jenny. Any `'a` token triggers `E0105`.

---

## 1. Domain Selection Decision Tree

1. **Tree-shaped / single owner** (80% of code):
   - Known size, stack-local $\rightarrow$ **Inline value** (`struct`, `enum`, `[N]T`, or **`InlineBuf<T, const N>`** for zero-heap variable-length inline buffer with `UniqueMove`/`NeedsDrop` elements and slice projection `as_slice`/`as_mut_slice`)
   - Runtime-known fixed length inside one function frame, trivial elements $\rightarrow$ **`new stack [n]T { fill: v }`** (natural type is `mut []T`, coerces to `[]T`)
   - Recursive type (`enum` AST/list), dynamically sized, or transferred across scopes $\rightarrow$ **`heap T` / `heap? T` / `Vec<T>`**
2. **Non-tree (cross-references, back-edges, secondary indices, callbacks)**:
   - Batch-allocated in one phase, died together, trivial/non-drop payload (`ArenaStorable`) $\rightarrow$ **`BumpArena` + `arena T` / `arena(mut) T` / `arena []T` / `arena str`**
   - Individually created & destroyed with **one clear lifecycle owner** + $N$ observers/links (e.g. LRU doubly-linked list, ECS, session pool) $\rightarrow$ **`handle(own) T` (owner) + `handle T` (weak)** *(or integer-indexed `SlotBuf<T>`)*
   - True multi-owner graph with no single lifecycle owner $\rightarrow$ **`gc T` + `gc(weak) T`** (unified RC + weak upgrade + cycle audit in `jrt`)

---

## 2. Domain Syntax, Nullability & Equality Matrix

| Type | Created Via | Nullable Form | Null Check | `==` Equality | Generic Inner Bound |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `heap T` | `new heap T { ... }` or `new heap own v` | `heap? T` (`heap T?` is `E0304`) | `p == null`, `if p is some(q)`, `p.take()` | Forbidden (`E0216`); compare values with `*a == *b` | `T: Boxable` |
| `new stack` | `new stack [n]T { fill: v }` (natural type `mut []T`, coerces to `[]T`) | `mut []? T` / `[]? T` | `s == null` / `is some(v)` | Element-wise on `[]T` when `T: Eq` | `T: TrivialCopy` (`E0310`) |
| `handle(own) T` | `new handle T { ... }` (**never** `new handle(own)` `E0308`) | `handle(own)? T` (`handle(own) T?` is `E0304`) | `h == null`, `if h is some(o)`, `h.take()` | Forbidden (`E0339`); write `a.weak() == b.weak()` | `T: Boxable` (and `¬TreeOnly`) |
| `handle T` | `owner.weak()` or `null` *(implements `Default = null`)* | **Built-in `null`** (`handle? T` is `E0301`) | `w == null` / `w != null` (**never** `w is null` `E0345`) | C15 identity `Eq` (null & dead handles compare equal; no `Hash`/`Ord`) | `T: Boxable` |
| `borrow T` / `borrow(mut) T` | `h.get()?` / `h.get_mut()?` or `rcheck(x) { ... }` | **Not nullable** (`borrow? T` is `E0304`) | Always non-null | Forbidden (`E0339`); write `*g1 == *g2` | `T: Boxable` |
| `arena T` / `arena(mut) T` | `new arena(a) T { ... }` (**never** `new arena(mut a)` `E0105`) | **Built-in `null`** (`arena? T` is `E0331`) | `p == null` / `p != null` (**never** `p is null`) | C15 pointer identity `Eq` (value compare: `p.get()? == q.get()?`) | `T: Boxable + ArenaStorable` |
| `arena []T` / `arena(mut) []T` | `a.alloc_slice(s)` / `a.alloc_slice_fill(n, fill)` / `a.alloc_slice_mut(s)` / `a.empty_slice()` | **Built-in `null`** (`arena? []T` is `E0331`; `arena mut []T` is `E0327`) | `s == null` / `s != null` | C15 pointer identity `Eq` | `T: ArenaStorable` |
| `arena str` | `a.alloc_str(s)` | **Built-in `null`** (`arena(mut) str` is `E0323`) | `s == null` / `s != null` | C15 pointer identity `Eq` | — |
| `gc T` | `new gc T { ... }` or `g.clone()` | `gc? T` (`gc T?` is `E0304`) | `g == null`, `if g is some(r)` | Pointer identity `Eq` + `Hash` (no `Ord`; value compare: `*a == *b`) | Concrete `T: Boxable` (`gc dyn`/`gc fn` allowed) |
| `gc(weak) T` | `g.weak()` or `null` *(upgrade via `w.upgrade() -> gc? T`, probe via `w.is_alive() -> bool`)* | **Built-in `null`** (`gc(weak)? T` is `E0353`) | `w == null` / `w != null` | C15 identity `Eq` (no `Hash`/`Ord`) | `T: Boxable` |
| `raw T` / `raw(mut) T` (`RawPtr<T>` / `RawMutPtr<T>`) | FFI / pointer methods (`new raw` is `E0307`; `raw(mut) T ⪯ raw T`) | `raw? T` / `raw(mut)? T` (`0x0` null, `Default = null`; bare `raw U?` warns `W0304`) | `p == null` / `if p is some(q)` | Address `Eq` + `Hash` + `Clone` (no `Ord`; no `*p` `E0345`; `read`/`write`/`offset` need `mask [Unsafe]` `E0611`) | `T: NonView` (or `void`; `TrivialCopy ∧ ArenaStorable ∧ ¬Send ∧ ¬Sync`) |

> **No Direct Nesting (`E0304`)**: Reference constructors cannot directly wrap another reference constructor or `T?` (e.g., `heap heap T`, `handle arena T`, `Vec<str>`). Wrap cross-domain pointers in a named `struct` field instead (`Vec<handle(own) Node>` IS allowed because `Vec` is a value container and `handle(own) Node` satisfies `NonView`!).

---

## 3. Idiomatic Patterns by Domain

### 3.1 Recursive Tree with `heap T` and `heap? T`
```jenny
pub enum Expr {
  Lit(i64),
  Add { lhs: heap Expr, rhs: heap Expr },
}

pub fn eval(e: Expr) -> i64 {
  return match e {
    Expr.Lit(v) -> v
    Expr.Add { lhs, rhs } -> {
      // lhs, rhs are borrow bindings of type `heap Expr`; deref with `*` to pass to `e: Expr`!
      eval(*lhs) + eval(*rhs)
    }
  }
}

pub fn make_add(a: i64, b: i64) -> Expr {
  val l = new heap Expr.Lit(a)
  val r = new heap Expr.Lit(b)
  return Expr.Add { lhs: own l, rhs: own r }
}
```
- **Consuming a `heap? T` field/slot**: Use `if node.next.take() is some(own child) { ... }` (mutates `node.next` to `null` and gives ownership of `child: heap Node`).

### 3.2 Doubly-Linked List / Pool with `handle(own) T` + `handle T`
- **Core rule**: `handle(own) T` owns the object's lifetime (destroying it invalidates all weak `handle T` copies with `gen++`). `handle T` is `TrivialCopy` (8 bytes) and defaults to `null`, so nodes can freely store `prev: handle Node` and `next: handle Node`!
- **C15 `== null` / `!= null` subtlety**: Under C15 normalization, **destroyed/stale weak handles compare equal to `null`** (`arena` fat pointers and `gc(weak) T` behave the same way). Thus `w != null` tests *"is `w` currently alive?"*, **not** *"was a handle ever assigned?"*—if you need to distinguish an omitted optional link from a destroyed link (e.g. to propagate `HandleError.Invalid` on `w.get()?`), wrap `handle T` in an `enum` (e.g. `Dep.None` vs `Dep.Link(handle Node)`) or pair with a `bool` flag rather than gating `w.get()?` behind `if w != null`!
- **Guard rule**: Handles **never** auto-deref (`h.val` is `E0339`). Acquire a short-lived `borrow T` (`h.get()?`) or `borrow(mut) T` (`h.get_mut()?`) guard, and **`drop g` before acquiring a conflicting borrow on the same handle**! (Remember: Jenny has no bare `{ ... }` block statement—use `drop g` or inline `h.get_mut()?.field = v`!)

```jenny
pub struct LruNode {
  pub key: i64,
  pub val_num: i64,
  pub prev: handle LruNode,
  pub next: handle LruNode,
}

pub fn link_two() -> i64 ! HandleError {
  var owners: Vec<handle(own) LruNode> = Vec.new()
  val n1 = new handle LruNode { key: 1, val_num: 100, prev: null, next: null }
  val n2 = new handle LruNode { key: 2, val_num: 200, prev: null, next: null }
  val w1: handle LruNode = n1.weak()
  val w2: handle LruNode = n2.weak()
  owners.push(own n1)
  owners.push(own n2)

  // Inline place-call mutation (guard is acquired & released within the statement):
  w1.get_mut()?.next = w2
  w2.get_mut()?.prev = w1

  // Or explicit guard binding + `drop` when multiple fields are updated:
  var g1: borrow(mut) LruNode = w1.get_mut()?
  g1.val_num += 50
  drop g1

  val r1: borrow LruNode = w1.get()?
  val r2: borrow LruNode = r1.next.get()?
  return r1.val_num + r2.val_num
}
```

### 3.3 Phase-Allocated Graph / AST with Brandless `BumpArena`
- **What can live in an Arena (`ArenaStorable`, `E0327`)**: Scalars, `bool`, `char`, `enum`/`struct`/tuples/fixed arrays whose fields are all `ArenaStorable` (including `arena U`, `arena []U`, `arena str`, and weak `handle U`!). **Never** put `String`, `Vec`, `heap T`, `handle(own) T`, or raw views `str` / `[]T` inside an `ArenaStorable` struct—use `arena str` and `arena []T` instead!
- **Creation**: `val a: BumpArena = BumpArena.new(4096)` (borrows `a` read-only on allocation).
  - Single object: `val p = new arena(a) AstNode { ... }` $\rightarrow$ type is `arena(mut) AstNode`, which implicitly coerces to `arena AstNode`!
  - String / Slice: `val s: arena str = a.alloc_str("ident")`; build child slices from fixed arrays `val tmp = [2]arena AstNode { c1, c2 }` + `val kids: arena []arena AstNode = a.alloc_slice(tmp.as_slice())`, or `val buf: arena(mut) []i64 = a.alloc_slice_fill(n, 0)`. *(Note: `a.empty_slice()` returns `arena(mut) []T`; narrowing it to `arena []T` emits warning `W0306` unless annotated with `@safe("empty slice")` or created via `a.alloc_slice(...)` / `null`.)*
- **Safe default access vs `@safe` direct access**:
  - Default checked access (returns `! ArenaError`): `val node: AstNode = p.get()?`, `p.set(new_node)?`, `var m = p.get_mut()?`, `val elem_ptr: arena T = kids.at(i)`, `val view: []T = kids.get()?`, and **`val mview: mut []T = mut_buf.get_mut()?`** *(locks whole slice in `active_slice_muts` + `KR`, returning a first-class exclusive `mut []T` view with zero per-element runtime checks; derived views cannot escape the function `E0328`)*.
  - `@safe("reason")` on a statement or `fn` unlocks direct `*p`, `p.field`, `p.method()` without `! ArenaError` (panics on stale/aliased access at runtime; static local-escape still rejected by `E0322`).

### 3.4 Stack Dynamic Buffer (`new stack`), `InlineBuf<T, const N>` & `SlotBuf<T>`
- **`InlineBuf<T: NonView, const N: isize>` (`P-39`)**: Zero-heap-allocation fixed-capacity inline ordered buffer (`var b: InlineBuf<i64, 8> = InlineBuf.new()` or `InlineBuf.default()`):
  - Physical layout `{ len: isize, data: [N]T }` inline in stack/struct ($N \ge 0$ and total size $\le \texttt{isize.MAX}$, else `E0344`; `InlineBuf<view, N>` is `E0515`). `UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable` (cannot live in `BumpArena` `E0327`).
  - Supports `push`/`try_push` (returns `SlotPut<T>`), `pop`, `insert`/`try_insert`, `remove`, `swap`, `clear`, `truncate`, `get`/`get_opt`, `b[i]`/`b[i] = x`, `b[lo..hi]`, `as_slice()`/`as_mut_slice()`, `for x in b`/`b.enumerate()`, `Default`, `Clone` (no auto `Eq`/`Ord`/`Hash`; no `for own x in own b` `E0345`).
  - Live-prefix GC composite root: when `T` contains `gc U`, GC traces strictly `[0, len)` and never touches uninitialized `[len, N)`; drops run in LIFO `[len-1..0]` order. Ideal building block for `SmallVec<T, const N>` and stack-allocated queues.
- **`new stack`**: `val scratch = new stack [n]i64 { fill: 0 }` creates a runtime-sized **`mut []i64`** exclusive mutable slice on the side-stack (`n: isize`, `T: TrivialCopy`; for `0..n` loops, `0` automatically infers as `isize`). Zero heap allocation; elements are mutable in place via `scratch[i] = val` or `scratch.swap(i, j)` directly on `val scratch` (use `var scratch` only if rebinding the slice header), and `scratch` coerces to read-only `[]i64` when passed to read-only APIs. Cannot be returned (`E0207`) or stored in structs (`E0203`).
  - To narrow an exclusive slice borrow from `Vec<T>` / `[N]T`, prefer an inline temporary `work(v.as_mut_slice())` or a small helper function (`if true { ... }` only as fallback—Jenny has no bare `{ ... }` block statement).
- **`SlotBuf<T: NonView>`**: Fixed-capacity heap slot pool (`var pool: SlotBuf<Job> = SlotBuf.new(16)`):
  - `pool.put(own job)` returns `SlotPut.Placed(idx)` or `SlotPut.Full(job)` (recover via `if res is SlotPut.Full(own leftover) { ... }`).
  - `pool.take(idx) -> Job?`; `pool.set(idx, own job) -> Job?`; `pool.swap_slots(i, j)`; `pool.clear()`; `pool.is_occupied(idx) -> bool`; `pool.len()`, `pool.cap()`.
