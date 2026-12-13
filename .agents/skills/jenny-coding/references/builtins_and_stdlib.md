# Jenny Built-ins & Standard Library Cheat Sheet

All Layer-0 `builtin` items are globally in scope (**never** write `import builtin.*`). Layer-1 `std` submodules require `import std.<submod>`. Do **not** invent methods outside this registry (`E0339_UNKNOWN_MEMBER_OR_METHOD`).

---

## 1. Scalars, Hardware Intrinsics (`P-42`), Type Queries & Type Sets

- **Integers**: `i8`, `i16`, `i32`, `i64`, `u8`, `u16`, `u32`, `u64`, `isize`, `usize` (unconstrained integer literals default to `i64`).
  - Associated constants: `<Int>.MIN`, `<Int>.MAX`, `<Int>.BITS` (`u32`; `isize`/`usize` inherit target width `32` or `64`).
  - Conversions: `x.as<U>()` (infallible/truncating cast — **`const`-callable**), `x.try_as<U>() -> U ! CastError` (range-checked, runtime-only), `x.to_string() -> String` (runtime-only).
  - **`const fn` qualification (`S3-Spin-3`, `library/builtin/scalars.jni`)**: Every pure integer method below (all four arithmetic families, signed abs, unsigned widening/carry/borrow, bit manipulation, and endian byte methods) is declared **`pub const fn`** and can be called directly inside `const fn` / `const { ... }`! *(Trait methods like `.cmp()`/`.eq()`/`.clone()` are NOT `const fn`—use `<`/`<=`/`>`/`>=`/`==`/`!=` operators inside `const fn`.)*
  - **Four arithmetic families** *(plain `+ - * / %` fault on overflow or divide-by-zero)*:
    - Wrapping (`-> Self`): `wrapping_add/sub/mul(rhs: Self)`, `wrapping_neg()`, `wrapping_shl/shr(rhs: u32)`.
    - Saturating (`-> Self`): `saturating_add/sub/mul(rhs: Self)`.
    - Checked (`-> Self?`): `checked_add/sub/mul/div/rem(rhs: Self)`, `checked_neg()`, `checked_shl/shr(rhs: u32)`.
    - **Overflowing (`P-42`, `-> (Self, bool)`, hardware `CF`/`OF`)**: `overflowing_add(self, rhs: Self) -> (Self, bool)`, `overflowing_sub(self, rhs: Self) -> (Self, bool)`, `overflowing_mul(self, rhs: Self) -> (Self, bool)`, `overflowing_neg(self) -> (Self, bool)`, `overflowing_shl(self, rhs: u32) -> (Self, bool)`, `overflowing_shr(self, rhs: u32) -> (Self, bool)` *(all 10 integers; `.p0` = wrapped result, `.p1` = overflow flag; shifts overflow iff `rhs >= Self.BITS`; unsigned `overflowing_neg` overflows iff `self != 0`)*.
  - **Signed-only abs (`SignedInt`: `i8`, `i16`, `i32`, `i64`, `isize`; `E0339` on unsigned)**:
    `checked_abs(self) -> Self?`, `wrapping_abs(self) -> Self`, `saturating_abs(self) -> Self`, `unsigned_abs(self) -> <UnsignedPeer>` (`isize -> usize`), **`overflowing_abs(self) -> (Self, bool)` (`P-42`)** *(`T.MIN` returns `(T.MIN, true)`)*.
  - **Unsigned-only full-width & carry/borrow (`P-42`, `UnsignedInt`: `u8`, `u16`, `u32`, `u64`, `usize`; `E0339` on signed)**:
    - `widening_mul(self, rhs: Self) -> (Self, Self)` — exact double-width unsigned product returning **`(low, high)`** = `(.p0, .p1)` independent of endianness (`usize` returns `(usize, usize)`).
    - `carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)` — returns `(wrapped_sum, carry_out)` for `self + rhs + carry`.
    - `borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)` — returns `(wrapped_diff, borrow_out)` for `self - rhs - borrow`.
    - *(Bare boolean literals require parameter labels: `a.carrying_add(b, carry: true)`, `a.borrowing_sub(b, borrow: false)`.)*
  - **Bit manipulation (`P-37` & `P-42`, $O(1)$ hardware intrinsics on all 10 integers)**:
    - `count_ones()`, `count_zeros()`, `leading_zeros()`, `trailing_zeros()`, `leading_ones()`, `trailing_ones()` *(all return fixed `isize` in `[0, BITS]`)*.
    - `rotate_left(n: u32) -> Self`, `rotate_right(n: u32) -> Self`, **`reverse_bits(self) -> Self` (`P-42`)** *(mirrors bit order across full width, including `i8`/`u8` and `isize`/`usize`)*.
  - **Endian bytes (fixed-width multi-byte ONLY: `i16`, `i32`, `i64`, `u16`, `u32`, `u64` — NOT `i8`, `u8`, `isize`, `usize`!)**:
    `to_le_bytes()`, `to_be_bytes()`, `T.from_le_bytes(b)`, `T.from_be_bytes(b)`, `swap_bytes()`.
- **Floats**: `f32`, `f64` (unconstrained float literals default to `f64`).
  - Constants: `MIN`, `MAX`, `MIN_POSITIVE`, `EPSILON`, `INFINITY`, `NEG_INFINITY`, `NAN`, `BITS` (`u32`).
  - Conversions & bit/byte layout: `as<U>()` (`const`), `try_as<U>() -> U ! CastError` (runtime), `to_string()` (runtime), `is_nan()`, `is_infinite()`, `is_finite()`, `total_cmp(other: Self) -> Ordering`, `to_bits()`, `T.from_bits(bits)`, `to_le_bytes()`, `to_be_bytes()`, `T.from_le_bytes(b)`, `T.from_be_bytes(b)` *(all bit/byte/classification methods are `const fn`)*.
  - Math, sign & hardware FMA (`P-37` & `P-42`):
    - **`const fn`-qualified**: `is_sign_positive()`, `is_sign_negative()`, `abs()`, `copysign(sign: Self)`, `min(other: Self)`, `max(other: Self)`, `clamp(min_val: Self, max_val: Self)` (`requires min_val <= max_val`; violation in `const` is `E0355`), `floor()`, `ceil()`, `trunc()`, `round()` *(away from zero)*, **`round_ties_even(self) -> Self` (`P-42`, IEEE 754 `roundTiesToEven`, preserves `-0.0`)**, **`mul_add(self, a: Self, b: Self) -> Self` (`P-42`, IEEE 754 single-rounding hardware FMA `(self * a) + b`)**, `fract()`, `sqrt()`.
    - **Runtime-only (not `const fn`)**: `cbrt()`, `hypot(other)`, `exp()`, `exp2()`, `ln()`, `log2()`, `log10()`, `powf(n)`, `powi(n: i32)`, `sin()`, `cos()`, `tan()`, `asin()`, `acos()`, `atan()`, `atan2(other)`.
  - **Constraint note**: `f32`/`f64` support `==`/`<` expressions, `Default`, and `Clone`, but do **not** satisfy `Eq`, `Ord`, or `Hash` trait bounds (`E0515`).
- **`bool` & `char`**: `bool.to_string()` (runtime); `char.MIN`, `char.MAX`, `char.REPLACEMENT_CHAR`, `char.BITS`, `char.from_u32(v: u32) -> char?` (`const`), `c.as<u32>()` (`const`), `n.try_as<char>()` (runtime), `c.to_string()` (runtime), `c.len_utf8() -> isize` (`const`), `c.encode_utf8(dst: mut []u8) -> isize` (runtime), `c.is_ascii()`, `c.is_ascii_digit()`, `c.is_ascii_alphabetic()`, `c.is_ascii_whitespace()` *(all `is_ascii*` are `const fn`)*.
- **Local slice/array/range `const fn` methods** (usable inside `const fn` on non-escaping local arrays/slices): `[]T.{len, is_empty, slice, get_opt}`, `mut []T.{len, is_empty, as_slice, slice, slice_mut, split_at_mut, get_opt, swap}`, `[N]T.{len, get_opt, swap, as_slice, as_mut_slice}`, `Range`/`RangeInclusive.{is_empty, contains}`.
- **Compile-time type queries**: `sizeof<T>() -> usize`, `alignof<T>() -> usize`, `typeid<T>() -> u64` (also `d.dyn_type_id() -> u64` on `dyn Trait`).
- **Built-in Type Sets & Generic Idioms** (valid **only** in generic bounds `<T: ...>` or `type` alias RHS, never as value types `E0343`):
  `SignedInt` (`i8..i64, isize`), `UnsignedInt` (`u8..u64, usize`), `Int`, `Float` (`f32, f64`), `Numeric`.
  Inside `<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>`, all of the following work directly across `check`, `jrt`, and `C99`:
  - Associated constants `T.BITS` / `T.MIN` / `T.MAX` (and float constants on `<T: Float>`)
  - Default construction `T.default()` directly (no redundant `+ Default` bound required)
  - Numeric casts `(0).as<T>()` / `(1).as<T>()`
  - Fixed `isize` returns from bit-count intrinsics (`n.leading_zeros()`, `n.count_ones()`, etc.)
  - Tuple destructuring from `P-42` intrinsics: `val (lo, hi) = a.widening_mul(b)`, `val (res, ovf) = a.overflowing_add(b)`
  - Primitive extension trait associated type projections (`T.Unsigned` passed into `<U: UnsignedInt>`):

```jenny
pub const fn ilog2<T: UnsignedInt>(n: T) -> isize {
  return T.BITS.as<isize>() - 1 - n.leading_zeros()
}

pub const fn wide_square_hi<T: UnsignedInt>(x: T) -> T {
  val (_, hi) = x.widening_mul(x)
  return hi
}

pub const fn lerp<T: Float>(a: T, b: T, t: T) -> T {
  return (b - a).mul_add(t, a)
}

const LOG2_1024: isize = ilog2(u64 { 1024 }) // 10, folded at compile time!

pub trait SignedExt {
  type Unsigned: UnsignedInt
  fn abs_unsigned(self) -> Self.Unsigned
}

impl SignedExt for i64 {
  type Unsigned = u64
  pub fn abs_unsigned(self) -> u64 {
    return self.unsigned_abs()
  }
}

pub fn bit_len_u<U: UnsignedInt>(n: U) -> isize {
  if n == (0).as<U>() {
    return 0
  }
  return U.BITS.as<isize>() - n.leading_zeros()
}

pub fn abs_bit_len<T: SignedInt + SignedExt>(x: T) -> isize {
  if x == T.MIN {
    return T.BITS.as<isize>()
  }
  val mag: T.Unsigned = x.abs_unsigned()
  return bit_len_u(mag)
}

pub fn p42_demo() -> void {
  assert((1.0 + f64.EPSILON).mul_add(1.0 - f64.EPSILON, -1.0) != 0.0)
  assert((2.5).round_ties_even() == 2.0 && (3.5).round_ties_even() == 4.0)
  val (lo, hi) = u64.MAX.widening_mul(u64.MAX)
  assert(lo == 1 && hi == u64.MAX - 1)
  val (sum, c_out) = u8.MAX.carrying_add(u8 { 1 }, carry: true)
  val (diff, b_out) = u8 { 0 }.borrowing_sub(u8 { 0 }, borrow: true)
  assert(sum == u8 { 1 } && c_out && diff == u8 { 255 } && b_out)
  assert(u8 { 0b10110000 }.reverse_bits() == u8 { 0b00001101 })
  val (w_add, ovf_add) = i8.MAX.overflowing_add(i8 { 1 })
  val (w_abs, ovf_abs) = i8.MIN.overflowing_abs()
  assert(w_add == i8.MIN && ovf_add && w_abs == i8.MIN && ovf_abs)
}
```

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

### `InlineBuf<T: NonView, const N: isize>` (`UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable`, globally available, `P-39`)
- Zero-heap inline fixed-capacity ordered buffer (`{ len: isize, data: [N]T }`; `N >= 0` and layout $\le \texttt{isize.MAX}$, else `E0344`; `InlineBuf<view, N>` is `E0515`).
- Create: `val b: InlineBuf<i64, 8> = InlineBuf.new()` or `InlineBuf.default()` (requires type visible on line `E0311`; `InlineBuf { ... }` is `E0315`).
- Query: `b.len() -> isize`, `b.cap() -> isize` (returns `N`), `b.is_empty() -> bool`, `b.is_full() -> bool`, `b.as_slice() -> []T`, `b.clone() -> InlineBuf<T, N>` (requires `T: Clone`).
- Read: `b[i]` (OOB panics), `b.get(i) -> T ! BoundsError`, `b.get_opt(i) -> T?`, `b[a..b] -> []T`, `b[a..=b] -> []T`.
- Mutate (`mut self`): `b.push(own item)` (faults `BAD_LENGTH` if full), `b.try_push(own item) -> SlotPut<T>` (`SlotPut.Placed(idx)` or `SlotPut.Full(item)`), `b.pop() -> T?`, `b.insert(idx, own item)` (checks `0 <= idx <= len` OOB before full `BAD_LENGTH`), `b.try_insert(idx, own item) -> SlotPut<T>` (checks `0 <= idx <= len` OOB before returning `SlotPut.Full(item)`), `b.remove(idx) -> T`, `b.swap(i, j)`, `b.clear()`, `b.truncate(new_len)` (`new_len < 0` faults `BAD_LENGTH`; `new_len >= len` is a no-op), `b.as_mut_slice() -> mut []T`, `b[i] = item`.
- Iterate: borrow-only `for x in b` and `for i, x in b.enumerate()` (**no** `for own x in own b` `E0345`).
- **Important**: Does **not** auto-synthesize `Eq`/`Ord`/`Hash` (compare via `b1.as_slice() == b2.as_slice()`); GC traces strictly live prefix `[0, len)` and drops elements LIFO `[len-1..0]`.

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
  `NonView`, `Boxable` (`: NonView`), `ArenaStorable` (`: TrivialCopy`), `TrivialCopy` (`: NonView`), `SharedValue` (`: NonView`), `UniqueMove`, `Send` (`: NonView`), `Sync` (`: NonView`), **`FfiSafe` (`: TrivialCopy`, `FFI-1`)**.
  *(Zero-sized type marker: `Phantom<T: NonView>` (`TrivialCopy`). User traits cannot declare general super-traits, except `pub trait MyTrait: NonView` / `: Boxable` / `: ArenaStorable`; use `type MyBound = NonView + Eq + Hash` for bound aliases!)*
- **Protocol Traits**:
  - `Eq`: `pub fn eq(self, other: Self) -> bool` (auto-synthesized on `struct`/`enum` without `drop` if all fields `: Eq`)
  - `Ord: Eq`: `pub fn cmp(self, other: Self) -> Ordering` (`Ordering.Less` / `Ordering.Equal` / `Ordering.Greater`; **must** also explicitly implement `Eq` if manually implementing `Ord` or `Hash` `E0511`! Overriding `Eq` disables auto-`Hash`!)
  - `Hash`: `pub fn hash(self) -> u32` (auto-synthesized on `struct`/`enum` without `drop` if all fields `: Eq + Hash`; widens losslessly to `u64` via `u32 ⪯ u64`. Built-in and auto-synthesized implementations guarantee full 32-bit avalanche; manual `impl Hash` should apply final mixing such as `fmix32`/`mix32` [or planned `std.hash.Hasher` once landed] — a quality obligation not statically enforced, while equality correctness is always guarded by `Eq`. Combine `.hash()` values with `wrapping_mul`/`wrapping_add` to avoid `u32` `INTEGER_OVERFLOW`!)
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
    *(Error payload fields must be `TrivialCopy ∧ Send`, except `String`/`literal` and `parent: AnyError` `E0217`. Every error synthesizes `.error_code() -> i64`, `.variant_name() -> str`, `.message() -> String`, `.declared_message() -> String`, `.format() -> String`, `.to_any_error(own self) -> AnyError`, plus `.into_parent(own self) -> AnyError` when a variant has a `parent` field.)*

---

## 5. Layer-1 `std` Modules & Internal Primitives

Maturity tiers tracked in `library/std/CHECKLIST.md`: `Stub` (effect-gate placeholder) → `Prototype` → `Frozen-Blueprint` → `Production`.

- **Internal `__jn_mem_*` visibility (`Std-Found-1`, `R-Std-5`)**: Compiler-internal white-box primitives (`__jn_mem_swap`, `__jn_mem_replace`, `__jn_mem_take`) are strictly visible **only inside the official `library/std/` (`std` package)**. Calling them from any non-`std` package or standalone file is rejected statically with **`E0347_UNDECLARED_NAME` (`E0347`)**; user code must import `std.mem`.

Pure modules currently in `library/std/` (work in single-file manifest-less mode with `allow_effects = []`):
- `import std.mem` (`Frozen-Blueprint` · Batch S0 verified):
  `swap<T>(mut a: T, mut b: T)`, `replace<T>(mut dest: T, own src: T) -> T`, `take<T>(mut dest: T?) -> T?` (`max_allocs = 0`).
- `import std.slice` (`Frozen-Blueprint` · Batch S0 verified; re-exports `ops`/`search`/`sort` + dot-call extension traits on `[]T` and `mut []T`):
  - `SearchResult`: `Found(isize)` / `NotFound(isize)`.
  - Read-only algorithms & `[]T` extensions (`SliceExt<T>`, `SliceCloneExt<T: Clone>`, `SliceEqExt<T: Eq>`, `SliceOrdExt<T: Ord>`): `first`, `last`, `contains`, `starts_with`, `ends_with`, `mismatch`, `strip_prefix`, `strip_suffix`, `split_at`, `position`, `rposition`, `position_by`, `rposition_by`, `count_eq`, `binary_search`, `binary_search_by`, `binary_search_by_key`, `partition_point`, `lower_bound`, `upper_bound`, `is_sorted`, `is_sorted_by`, `is_sorted_by_key`.
  - Exclusive mutable algorithms & `mut []T` extensions (`MutSliceExt<T>`, `MutSliceCloneExt<T: Clone>`, `MutSliceEqExt<T: Eq>`, `MutSliceOrdExt<T: Ord>`): `split_first_mut`, `chunks_mut`, `reverse`, `rotate_left`, `rotate_right`, `fill`, `copy_from_slice`, `dedup_in_place`, `dedup_by_in_place`, `sort_unstable`, `sort_unstable_by`, `sort_unstable_by_key`, `sort`, `sort_by`, `sort_by_key`.
- `import std.cmp` (`Prototype` → Batch S1 `const fn` upgrade next):
  `Reverse<T>` (`Eq`/`Ord`/`Hash`/`Default`/`Clone`), `min<T: Ord>(own v1: T, own v2: T) -> T`, `max<T: Ord>(...)`, `clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T` (`requires min_val <= max_val`), `min_by`, `max_by`, `min_by_key`, `max_by_key`, `then_ordering(first: Ordering, second: Ordering) -> Ordering`, `then_with(first: Ordering, f: fn() -> Ordering) -> Ordering`.
- `import std.math` (`Prototype` facade: `abs_i64`, `min_i64`, `max_i64`, `clamp_i64`) and `std.math.int` (`Prototype` monomorphic integer ops — being replaced by type-set generic `const fn` `std.math` in Batch S1).

Effectful host `Stub` modules (**require** `Tapestry.toml` with matching `[package] allow_effects` and `[dependencies] std = { ..., allow_effects = [...] }`, otherwise `E0204`; currently effect-gate placeholders awaiting `M0.3.1` FFI + host OS PAL):
- `std.io` (`IO`): `print(s: str)`, `println(s: str)`, `eprintln(s: str)`, `read_line() -> String ! IoError`
- `std.fs` (`FileSystem`): `read_to_string(path: str) -> String ! FsError`, `write_str(path: str, content: str) -> void ! FsError`, `exists(path: str) -> bool`
- `std.env` (`Env`): `get_var(key: str) -> String?`, `args() -> Vec<String>`
- `std.net` (`Net`): `connect_timeout(addr: str, timeout_ms: i64) -> TcpStream ! NetError`, `TcpStream.{read_line, write_str, close}`
- `std.process` (`Process`): `exit(code: i32) -> never`, `run_status(cmd: str) -> i32 ! ProcessError`
