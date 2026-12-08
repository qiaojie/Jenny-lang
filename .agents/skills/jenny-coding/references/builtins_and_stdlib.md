# Jenny Built-ins & Stage 1 Standard Library Cheat Sheet

All Layer-0 `builtin` items are globally in scope (**never** write `import builtin.*`). Layer-1 `std` submodules require `import std.<submod>`. Do **not** invent methods outside this registry (`E0339_UNKNOWN_MEMBER_OR_METHOD`).

---

## 1. Scalars, Type Queries & Type Sets

- **Integers**: `i8`, `i16`, `i32`, `i64`, `u8`, `u16`, `u32`, `u64`, `isize`, `usize` (unconstrained integer literals default to `i64`).
  - Associated constants: `<Int>.MIN`, `<Int>.MAX`, `<Int>.BITS` (e.g., `i64.MAX`, `u32.BITS`).
  - Conversions: `x.as<U>()` (infallible/truncating cast), `x.try_as<U>() -> U ! CastError` (range-checked), `x.to_string() -> String`.
  - Checked/wrapping/saturating arithmetic: `wrapping_add/sub/mul/neg/shl/shr`, `saturating_add/sub/mul`, `checked_add/sub/mul/div/rem/neg/shl/shr -> Self?`. *(Plain `+ - * / %` fault on overflow or divide-by-zero!)*
  - Endian bytes (`i16`..`u64`, `isize`, `usize`): `to_le_bytes()`, `to_be_bytes()`, `T.from_le_bytes(b)`, `T.from_be_bytes(b)`, `swap_bytes()`.
  - Bit manipulation & signed abs (`P-37`): `count_ones()`, `count_zeros()`, `leading_zeros()`, `trailing_zeros()`, `leading_ones()`, `trailing_ones()` (all return `isize`), `rotate_left(n: u32)`, `rotate_right(n: u32)`; signed ints also have `checked_abs() -> Self?`, `wrapping_abs()`, `saturating_abs()`, `unsigned_abs()`.
- **Floats**: `f32`, `f64` (unconstrained float literals default to `f64`).
  - Constants: `MIN`, `MAX`, `MIN_POSITIVE`, `EPSILON`, `INFINITY`, `NEG_INFINITY`, `NAN`, `BITS`.
  - Methods: `as<U>()`, `try_as<U>() -> U ! CastError`, `to_string()`, `is_nan()`, `is_infinite()`, `is_finite()`, `total_cmp(other) -> Ordering`, `to_bits()`, `T.from_bits(bits)`, `to_le_bytes()`, `to_be_bytes()`, `T.from_le_bytes(b)`, `T.from_be_bytes(b)`.
  - Math & sign (`P-37`): `is_sign_positive()`, `is_sign_negative()`, `abs()`, `copysign(sign)`, `min(other)`, `max(other)`, `clamp(min_val, max_val)`, `floor()`, `ceil()`, `trunc()`, `round()`, `fract()`, `sqrt()`, `cbrt()`, `hypot(other)`, `exp()`, `exp2()`, `ln()`, `log2()`, `log10()`, `powf(n)`, `powi(n: i32)`, `sin()`, `cos()`, `tan()`, `asin()`, `acos()`, `atan()`, `atan2(other)`.
  - **Constraint note**: `f32`/`f64` support `==`/`<` expressions, but do **not** satisfy `Eq`, `Ord`, or `Hash` trait bounds (`E0515`).
- **`bool` & `char`**: `bool.to_string()`; `char.MIN`, `char.MAX`, `char.REPLACEMENT_CHAR`, `char.BITS`, `char.from_u32(v: u32) -> char?`, `c.as<u32>()`, `n.try_as<char>()`, `c.to_string()`, `c.len_utf8() -> isize`, `c.encode_utf8(dst: mut []u8) -> isize`, `c.is_ascii()`, `c.is_ascii_digit()`, `c.is_ascii_alphabetic()`, `c.is_ascii_whitespace()`.
- **Compile-time type queries**: `sizeof<T>() -> usize`, `alignof<T>() -> usize`, `typeid<T>() -> u64` (also `d.dyn_type_id() -> u64` on `dyn Trait`).
- **Built-in Type Sets** (valid **only** in generic bounds `<T: ...>` or `type` alias RHS, never as value types `E0343`):
  `SignedInt`, `UnsignedInt`, `Int`, `Float`, `Numeric`.

---

## 2. Strings (`String`, `str`, `literal`)

- Literals `"hello"` have type `literal`, which subtypes **both** `str` and `String`!
- **`String`** (`SharedValue`, RC-backed immutable buffer; copying a `String` variable auto-retains with no `own` needed, though `new` still requires `own` or nominal construction):
  - `String.from_str(s: str) -> String`, `String.from_utf8(bytes: []u8) -> String ! StrError`, `String.from_utf8_lossy(bytes: []u8) -> String`
  - `s.as_str() -> str` (view borrowing `s`), `s.as_bytes() -> []u8` (**always read-only** byte slice view; never coerces to `mut []u8` `E0345`), `s.byte_at(i: isize) -> u8`, `s.is_char_boundary(i: isize) -> bool`
  - `s.trim() -> str`, `s.starts_with(prefix: str) -> bool`, `s.ends_with(suffix: str) -> bool`, `s.contains(pat: str) -> bool`, `s.find(pat: str) -> isize?`
  - `s.len() -> isize`, `s.is_empty() -> bool`, `s.hash() -> u32`, `s.to_string() -> String`
  - `s.push_str(s2: str)` (`mut self`), `s.clear()` (`mut self`)
  - `s.slice(start: isize, len: isize) -> str ! StrError` (**note**: 2nd arg is `len`, not end index!)
  - `s.sub_string(start: isize, len: isize) -> String ! StrError` (owned copy)
  - `s[a..b] -> str` / `s[a..=b] -> str` (range slicing; faults on OOB / bad UTF-8 boundary)
  - `s1 + s2 -> String` (requires both sides `String`; convert `str` via `String.from_str(x)` or `.to_string()`)
  - `for ch in s` (yields `char`; **no** `.enumerate()` on strings; concatenate with `+` and `.to_string()`).
- **`str`** (`IsView = true`, UTF-8 slice) & **`literal`**:
  - `s.len() -> isize`, `s.is_empty() -> bool`, `s.hash() -> u32`, `s.to_string() -> String`, `s.as_str() -> str` (`str`), `s.as_bytes() -> []u8`, `s.byte_at(i: isize) -> u8`, `s.is_char_boundary(i: isize) -> bool`
  - `s.trim() -> str`, `s.starts_with(prefix: str) -> bool`, `s.ends_with(suffix: str) -> bool`, `s.contains(pat: str) -> bool`, `s.find(pat: str) -> isize?`
  - `s.slice(start: isize, len: isize) -> str ! StrError` (`str`), `s[a..b] -> str`, `for ch in s` (yields `char`).

---

## 3. Sequences, Containers, Tuples, Optionals & Ranges

### `Vec<T: NonView>` (`UniqueMove`, globally available)
- Create: `val v: Vec<i64> = Vec.new()` or `Vec.with_capacity(cap: isize)`
- Query: `v.len() -> isize`, `v.cap() -> isize`, `v.is_empty() -> bool`, `v.as_slice() -> []T`, `v.to_string() -> String`
- Read: `v[i]` (panics OOB; copies `TrivialCopy`, retains `SharedValue`, borrows `UniqueMove`), `v.get(i) -> T ! BoundsError`, `v.get_opt(i) -> T?`, `v[a..b] -> []T`
- Mutate (`mut self`): `v.push(own item)` (omit `own` for scalars/temporaries), `v.pop() -> T?`, `v.insert(idx, own item)`, `v.remove(idx) -> T`, `v.clear()`, `v.reserve(additional)`, `v.truncate(len)`, `v.swap(i, j)`, `v.extend_from_slice(src: []T)` (requires `T: NonView + Clone`), `v.as_mut_slice() -> mut []T` (exclusive lock on `v`), `v[i] = item`
- Iterate:
  - Borrow elements: `for x in v { ... }` or `for i, x in v.enumerate() { ... }` (`v` is frozen during loop)
  - Drain/consume elements: `for own x in own v { ... }` (single binding only)
- **Important**: `Vec<T>` does **not** implement `Eq` (`v1 == v2` is `E0339`); compare slices `v1.as_slice() == v2.as_slice()` when `T: Eq`!

### Fixed Array `[N]T`, Read-Only Slice `[]T` & Exclusive Mutable Slice `mut []T` (`P-38`)
- Construct `[N]T`: `[4]i64 { 10, 20, 30, 40 }`, `[64]u8 { fill: 0 }`, or inside expressions `[1, 2, 3]`.
- `[N]T` methods: `.len() -> isize`, `.as_slice() -> []T`, `.as_mut_slice() -> mut []T` (`mut self`), `.swap(i, j)` (`mut self`), `.get(i) -> T ! BoundsError`, `.get_opt(i) -> T?`, `arr[i]`, `arr[i] = v`, `arr[a..b] -> []T`, `for x in arr`, `for i, x in arr.enumerate()`.
- **`[]T`** (`IsView = true`, **always read-only** — `s[i] = v` is `E0106` even on `var s`): `.len() -> isize`, `.is_empty() -> bool`, `.slice(start: isize, len: isize) -> []T`, `.get(i) -> T ! BoundsError`, `.get_opt(i) -> T?`, `.to_string() -> String`, `s[i]`, `s[a..b] -> []T`, `for x in s`, `for i, x in s.enumerate()`. (`[]T` satisfies `Eq`/`Ord`/`Hash` when `T` does!)
- **`mut []T`** (`IsView ∧ IsExclusiveView`, `mut []T ⪯ []T`; created by `as_mut_slice()`, `new stack`, `arena(mut) []T.get_mut()?`, `slice_mut()`, `split_at_mut()`):
  - Methods (all take `self`, so `val m: mut []T` or param `m: mut []T` can write elements without `var`/`mut`; use `var m` / `mut m` only to rebind `m` itself):
    `.len() -> isize`, `.is_empty() -> bool`, `.as_slice() -> []T`, `.slice(start, len) -> []T`, `.slice_mut(start, len) -> mut []T`, `.split_at_mut(mid: isize) -> (mut []T, mut []T)`, `.swap(i, j)`, `.get(i) -> T ! BoundsError`, `.get_opt(i) -> T?`, `.to_string() -> String`, `m[i]`, `m[i] = v`, `m[a..b] -> []T` (read-only!), `for x in m` (read-only iteration), `for i, x in m.enumerate()`.
  - Restrictions: forbidden in `struct`/`enum`/`[N]T` fields (`E0203`), forbidden as generic type arguments (`E0515`), cannot be aliased while live (`E0106`/`E0202`).
- Nullable element vs nullable slice (`W0304`): write `[](i64?)` / `mut [](i64?)` for slice of nullable ints, and `[]? i64` / `mut []? i64` for nullable slice.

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
  - `Hash`: `pub fn hash(self) -> u32` (auto-synthesized on `struct`/`enum` without `drop` if all fields `: Eq + Hash`; widens losslessly to `u64` via `u32 ⪯ u64`. Built-in and auto-synthesized implementations guarantee full 32-bit avalanche; manual `impl Hash` should finish with `std.hash.Hasher` [`finish()` includes final mixing] or `fmix32`/`mix32` — this is a quality obligation not checked statically by the compiler, while equality correctness is always guarded by `Eq`. When combining `.hash()` results manually in arithmetic, use `wrapping_mul`/`wrapping_add` or `std.hash.mix32` to avoid `u32` `INTEGER_OVERFLOW`!)
  - `Default`: `pub fn default() -> Self` (in generic `impl<T: Default> Default for Wrapper<T>`, call `T.default()`; at call sites bind via expected type `val w: Wrapper<i64> = Wrapper.default()`, never `Wrapper<i64>.default()`)
  - `Clone`: `pub fn clone(self) -> Self`
- **`@operator("...")` Whitelist (14 operators, inside `impl` or `trait`)**:
  - Binary (`(self, rhs: R)` or `(own self, rhs: R)`): `"+"`, `"-"`, `"*"`, `"/"`, `"%"`, `"&"`, `"|"`, `"^"`, `"<<"`, `">>"`
  - Unary (`(self)` or `(own self)`): `"-"`, `"~"`
  - Equality (`(self, other: Self) -> bool`): `"=="`
  - Indexing: `"[]"` `(self, idx: I) -> Elem` (non-`UniqueMove`), `"[]="` `(mut self, idx: I, val: V) -> void`
- **Errors**:
  - Built-in errors: `BoundsError` (`OutOfBounds`), `CastError` (`OutOfRange`), `StrError` (`InvalidUtf8`, `InvalidUtf8Boundary`, `OutOfBounds`, `DynamicLiteralPoolDisabled`), `HandleError` (`Invalid`, `Borrowed`), `ArenaError` (`Invalid`, `Borrowed`), and root `AnyError`.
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
