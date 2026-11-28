# Jenny Built-ins & Stage 1 Standard Library Cheat Sheet

All Layer-0 `builtin` items are globally in scope (**never** write `import builtin.*`). Layer-1 `std` submodules require `import std.<submod>`. Do **not** invent methods outside this registry (`E0339_UNKNOWN_MEMBER_OR_METHOD`).

---

## 1. Scalars, Type Queries & Type Sets

- **Integers**: `i8`, `i16`, `i32`, `i64`, `u8`, `u16`, `u32`, `u64`, `isize`, `usize` (unconstrained integer literals default to `i64`).
  - Associated constants: `<Int>.MIN`, `<Int>.MAX`, `<Int>.BITS` (e.g., `i64.MAX`, `u32.BITS`).
  - Conversions: `x.as<U>()` (infallible/truncating cast), `x.try_as<U>() -> U ! CastError` (range-checked), `x.to_string() -> String`.
  - Checked/wrapping/saturating arithmetic: `wrapping_add/sub/mul/neg/shl/shr`, `saturating_add/sub/mul`, `checked_add/sub/mul/div/rem/neg/shl/shr -> Self?`. *(Plain `+ - * / %` fault on overflow or divide-by-zero!)*
  - Endian bytes (`i16`..`u64`, `isize`, `usize`): `to_le_bytes()`, `to_be_bytes()`, `T.from_le_bytes(b)`, `T.from_be_bytes(b)`, `swap_bytes()`.
- **Floats**: `f32`, `f64` (unconstrained float literals default to `f64`).
  - Constants: `MIN`, `MAX`, `MIN_POSITIVE`, `EPSILON`, `INFINITY`, `NEG_INFINITY`, `NAN`, `BITS`.
  - Methods: `as<U>()`, `try_as<U>() -> U ! CastError`, `to_string()`, `is_nan()`, `is_infinite()`, `is_finite()`, `total_cmp(other) -> Ordering`, `to_bits()`, `T.from_bits(bits)`.
  - **Constraint note**: `f32`/`f64` support `==`/`<` expressions, but do **not** satisfy `Eq`, `Ord`, or `Hash` trait bounds (`E0515`).
- **`bool` & `char`**: `bool.to_string()`; `char.MIN`, `char.MAX`, `char.REPLACEMENT_CHAR`, `char.BITS`, `c.as<u32>()`, `n.try_as<char>()`, `c.to_string()`.
- **Compile-time type queries**: `sizeof<T>() -> usize`, `alignof<T>() -> usize`, `typeid<T>() -> u64` (also `d.dyn_type_id() -> u64` on `dyn Trait`).
- **Built-in Type Sets** (valid **only** in generic bounds `<T: ...>` or `type` alias RHS, never as value types `E0343`):
  `SignedInt`, `UnsignedInt`, `Int`, `Float`, `Numeric`.

---

## 2. Strings (`String`, `str`, `literal`)

- Literals `"hello"` have type `literal`, which subtypes **both** `str` and `String`!
- **`String`** (`SharedValue`, RC-backed immutable buffer; copying a `String` variable auto-retains with no `own` needed, though `new` still requires `own` or nominal construction):
  - `String.from_str(s: str) -> String`
  - `s.as_str() -> str` (view borrowing `s`)
  - `s.len() -> isize`, `s.is_empty() -> bool`, `s.hash() -> u64`, `s.to_string() -> String`
  - `s.push_str(s2: str)` (`mut self`), `s.clear()` (`mut self`)
  - `s.slice(start: isize, len: isize) -> str ! StrError` (**note**: 2nd arg is `len`, not end index!)
  - `s.sub_string(start: isize, len: isize) -> String ! StrError` (owned copy)
  - `s[a..b] -> str` / `s[a..=b] -> str` (range slicing; faults on OOB / bad UTF-8 boundary)
  - `s1 + s2 -> String` (requires both sides `String`; convert `str` via `String.from_str(x)` or `.to_string()`)
  - `for ch in s` (yields `char`; **no** `.enumerate()` on strings, and no `split`/`trim`/`format!` in `v0.2`—index bytes/chars or concatenate with `+` and `.to_string()`).
- **`str`** (`IsView = true`, UTF-8 slice):
  - `s.len() -> isize`, `s.is_empty() -> bool`, `s.hash() -> u64`, `s.to_string() -> String`, `s.as_str() -> str`
  - `s.slice(start: isize, len: isize) -> str ! StrError`, `s[a..b] -> str`, `for ch in s` (yields `char`).

---

## 3. Sequences, Containers, Tuples, Optionals & Ranges

### `Vec<T: NonView>` (`UniqueMove`, globally available)
- Create: `val v: Vec<i64> = Vec.new()` or `Vec.with_capacity(cap: isize)`
- Query: `v.len() -> isize`, `v.cap() -> isize`, `v.is_empty() -> bool`, `v.as_slice() -> []T`, `v.to_string() -> String`
- Read: `v[i]` (panics OOB; copies `TrivialCopy`, retains `SharedValue`, borrows `UniqueMove`), `v.get(i) -> T ! BoundsError`, `v.get_opt(i) -> T?`, `v[a..b] -> []T`
- Mutate (`mut self`): `v.push(own item)` (omit `own` for scalars/temporaries), `v.pop() -> T?`, `v.insert(idx, own item)`, `v.remove(idx) -> T`, `v.clear()`, `v.reserve(additional)`, `v.truncate(len)`, `v[i] = item`
- Iterate:
  - Borrow elements: `for x in v { ... }` or `for i, x in v.enumerate() { ... }` (`v` is frozen during loop)
  - Drain/consume elements: `for own x in own v { ... }` (single binding only)
- **Important**: `Vec<T>` does **not** implement `Eq` (`v1 == v2` is `E0339`); compare slices `v1.as_slice() == v2.as_slice()` when `T: Eq`!

### Fixed Array `[N]T` & Slice View `[]T` / `[]? T`
- Construct `[N]T`: `[4]i64 { 10, 20, 30, 40 }`, `[64]u8 { fill: 0 }`, or inside expressions `[1, 2, 3]`.
- `[N]T` methods: `.len() -> isize`, `.as_slice() -> []T`, `.get(i) -> T ! BoundsError`, `.get_opt(i) -> T?`, `arr[i]`, `arr[a..b] -> []T`, `for x in arr`, `for i, x in arr.enumerate()`.
- `[]T` methods (`IsView = true`; elements are mutable in-place `s[i] = v` when bound to `var s` or `mut s: []T`, and read-only on `val s` / `s: []T`): `.len() -> isize`, `.is_empty() -> bool`, `.slice(start: isize, len: isize) -> []T`, `.get(i) -> T ! BoundsError`, `.get_opt(i) -> T?`, `s[i]`, `s[a..b] -> []T`, `for x in s`, `for i, x in s.enumerate()`. (`[]T` satisfies `Eq`/`Ord`/`Hash` when `T` does!)
- Nullable element vs nullable slice (`W0304`): write `[](i64?)` for slice of nullable ints, and `[]? i64` for nullable slice.

### Tuples `(T0, T1, ...)` (`P-29`)
- Must have **at least 2 elements** (`()` is invalid—use `void`).
- Construct: `(10, "ok")` (annotate `val p: (i64, str) = (10, "ok")`).
- Access fields: **`p.p0`**, **`p.p1`**, **`p.p2`** (never `p.0`!).
- Destructure: `val (a, b) = p` (borrows `UniqueMove` components unless `val (own a, own b) = own p`) or `match p { (a, b) -> ... }`.
- Satisfies `Eq`, `Ord`, `Hash`, `Default`, `Clone` automatically when all components do.

### Nullable `T?` & Ranges `Range<T>` / `RangeInclusive<T>`
- `T?` has one method: `opt.take() -> T?` (requires `mut` receiver; moves value out leaving `null`).
- Ranges: `0..n` (`Range<T>`, half-open) and `0..=n` (`RangeInclusive<T>`, closed). Fields `.start`, `.end`; methods `.is_empty() -> bool`, `.contains(x) -> bool`. `for i in 0..n` requires integer `T: Int`.

---

## 4. Built-in Traits, Operators & Errors

- **Auto-derived Marker Traits** (compiler-synthesized, **never** `impl` manually `E0513`, **never** `dyn` `E0343`):
  `NonView`, `Boxable` (`: NonView`), `ArenaStorable` (`: TrivialCopy`), `TrivialCopy` (`: NonView`), `SharedValue` (`: NonView`), `UniqueMove`, `Send` (`: NonView`), `Sync` (`: NonView`).
  *(User traits cannot declare general super-traits, except `pub trait MyTrait: NonView` / `: Boxable` / `: ArenaStorable`; use `type MyBound = NonView + Eq + Hash` for bound aliases!)*
- **Protocol Traits**:
  - `Eq`: `pub fn eq(self, other: Self) -> bool` (auto-synthesized on `struct`/`enum` without `drop` if all fields `: Eq`)
  - `Ord: Eq`: `pub fn cmp(self, other: Self) -> Ordering` (`Ordering.Less` / `Ordering.Equal` / `Ordering.Greater`; **must** also explicitly implement `Eq` if manually implementing `Ord` or `Hash` `E0511`! Overriding `Eq` disables auto-`Hash`!)
  - `Hash`: `pub fn hash(self) -> u64` (auto-synthesized on `struct`/`enum` without `drop` if all fields `: Eq + Hash`)
  - `Default`: `pub fn default() -> Self`
  - `Clone`: `pub fn clone(self) -> Self`
- **`@operator("...")` Whitelist (14 operators, inside `impl` or `trait`)**:
  - Binary (`(self, rhs: R)` or `(own self, rhs: R)`): `"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"|"`, `"^"`, `"<<"`, `">>"`
  - Unary (`(self)` or `(own self)`): `"-"`, `"~"`
  - Equality (`(self, other: Self) -> bool`): `"=="`
  - Indexing: `"[]"` `(self, idx: I) -> Elem` (non-`UniqueMove`), `"[]="` `(mut self, idx: I, val: V) -> void`
- **Errors**:
  - Built-in errors: `BoundsError` (`OutOfBounds`), `CastError` (`OutOfRange`), `StrError` (`InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled`), `HandleError` (`Invalid`, `Borrowed`), `ArenaError` (`Invalid`, `Borrowed`), and root `AnyError`.
  - User error declaration:
    ```jenny
    pub error AppError {
      NotFound = "item not found",
      BadCode(i32) = "invalid status code",
      Wrapped { code: i32, parent: AnyError } = "upstream failure",
    }
    ```
    *(Error payload fields must be `TrivialCopy ∧ Send`, except `String`/`literal` and `parent: AnyError` `E0217`. Every error synthesizes `.error_code() -> i64`, `.variant_name() -> str`, `.message() -> String`, `.format() -> String`, `.to_any_error(own self) -> AnyError`.)*

---

## 5. Layer-1 `std` Modules (Stage 1 Minimal `std`)

Pure modules work in single-file manifest-less mode (`allow_effects = []`):
- `import std.math` (or `import std.math.{abs_i64, min_i64, max_i64, clamp_i64}`):
  `abs_i64(x: i64) -> i64`, `min_i64(a: i64, b: i64) -> i64`, `max_i64(a: i64, b: i64) -> i64`, `clamp_i64(x: i64, lo: i64, hi: i64) -> i64` (`requires lo <= hi`).
- `import std.mem`:
  `swap<T>(mut a: T, mut b: T)`, `replace<T>(mut dest: T, own src: T) -> T`, `take<T>(mut dest: T?) -> T?`.

Effectful host modules (**require** `Tapestry.toml` with matching `[package] allow_effects` and `[dependencies] std = { ..., allow_effects = [...] }`, otherwise `E0204`):
- `std.io` (`IO`): `print(s: str)`, `println(s: str)`, `eprintln(s: str)`, `read_line() -> String ! IoError`
- `std.fs` (`FileSystem`): `read_to_string(path: str) -> String ! FsError`, `write_str(path: str, content: str) -> void ! FsError`, `exists(path: str) -> bool`
- `std.env` (`Env`): `get_var(key: str) -> String?`, `args() -> Vec<String>`
- `std.net` (`Net`): `connect_timeout(addr: str, timeout_ms: i64) -> TcpStream ! NetError`
- `std.process` (`Process`): `exit(code: i32) -> never`, `run_status(cmd: str) -> i32 ! ProcessError`
