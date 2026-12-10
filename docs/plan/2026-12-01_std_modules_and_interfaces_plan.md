# 标准库（`library/std/`）模块拆分与全接口规划清单

> **状态**：✅ **已定案 `v5`（2026-12-11 对齐已拍板的 [`v0.3` 协同实施总计划](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 与元编程三件套 `P-30`/`P-16 v2`/`P-29b` 前移：按 **S0 样板（`mem`/`slice`）→ S1 `const fn` 纯计算库（`cmp`/`math`/`hash`/`rand`/`Duration`/`codec`）→ S2 容器/文本/格式化与 `std.json` 试金石（`collections`/`fmt`/`str`/`path`/`json`）→ S3 Layer 3 同步宿主库（`io`/`fs`/`net`/`env`/`process`/`time` 时钟）** 四批 17 模块分波建设，杜绝先按无 `const fn`/无反射妥协冻结再返工）**
> **历史演进**：`v1`（2026-12-01 初稿）→ `v2`（2026-12-02 对齐 `P-36`/`P-37`）→ `v3`（2026-12-04 随 `P-38` 全量升级 `mut []T`）→ `v4`（2026-12-11 对齐 `P-40`/`P-42`/`P-06 v2`）→ `v5`（2026-12-11 对齐 `P-30`/`P-16 v2`/`P-29b` 前移、`const fn` 契约、四批分波与 `std.json` 试金石）。
> **定位**：作为 [`project_discipline.md`](../rules/project_discipline.md) 第 2 条与 [`std_production_bar.md`](../rules/std_production_bar.md) 人工共创冻结 `.jni` 流程的域级接口总纲，明确 `library/std/` 的模块划分、内部子文件拆分、公开接口形态与前置底座依赖。
> **关联文档**：
> - 执行与准出红线：[`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)、[`std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）、[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)
> - 语言提案：[`P-36`（四层架构）](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`P-38`（`[]T`/`mut []T`）](../design/archive/v0.2-landed-proposals/explicit_mut_slice_proposal.md)、[`P-40 v1.1`（`u32` 哈希）](../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md)、[`P-42 v1.1`（76 硬件算术原语）](../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)、[`P-30 v2`（`@spin`/`const fn`）](../design/specs/proposal/spin_metaprogramming_proposal.md)、[`P-16 v2`（结构自省/`@meta`）](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)、[`P-29b`（用户 `<...T>`）](../design/specs/proposal/user_variadic_type_params_proposal.md)、[`P-06 v2`（字符串与 `FmtWrite`/`Display`/`Debug`）](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)、[`P-23b`（借用迭代）](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)、[`P-02 v3.2`（C FFI 与同步 PAL）](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)、[`P-39 v1.2`（`InlineBuf`/`into_iterate`）](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)、[`P-09`（时间与超时）](../design/specs/proposal/time_clock_and_fiber_timeout_proposal.md)

---

## 1. 全局统一接口准则（人工冻结 `.jni` 的硬约束）

所有模块接口严格遵守 [`std_production_bar.md`](../rules/std_production_bar.md) 的七条正式版红线（`R-Std-1`～`R-Std-7`）与以下 7 条接口契约，杜绝模块间各自发明方言：

1. **尺寸与下标全线有符号 `isize`**：凡长度（`len`）、容量（`cap`）、下标（`i`/`idx`）、字节偏移、读写字节数、计数一律使用 **`isize`**（非负返回值附 `ensures result >= 0`；未找到下标返回 **`isize?`**，严禁 `-1` 魔数或 `usize`；`usize` 仅限 `sizeof`/`alignof` 物理布局查询）。
2. **形参三态语法与所有权最小化**：修饰符严格前置——默认只读借用 `x: T`、原地修改 **`mut x: T`**、所有权移入 **`own x: T`**（保留字 `val`/`var` 严禁用作形参名或字段名）。只读文本一律收 `str`，只读序列一律收 `[]T`，原地修改收 `mut []T`。
3. **`--unchecked` 擦除安全边界（`R-Std-1`）与错误三级正交（`R-Std-2`）**：凡在 `--unchecked` 擦除后可能导致内存越界、非法 UTF-8 切分或容器损坏的边界条件，必须在 `.jn` 函数体内编写无条件运行期检查；单原因无结果/溢出返 `T?`，多原因外部失败返具名 `! DomainError`，仅违反已声明编程前置时触发不可恢复 `Fault`。
4. **1:1 对标 Rust `std` 命名（兼顾 C/C++ 高频锚点）**：方法与函数名默认对齐 Rust `core`/`alloc`/`std`（如 `with_capacity`、`strip_prefix`、`split_once`、`partition_point`、`retain`），并在二分上下界（`lower_bound`/`upper_bound`）、数论（`gcd`/`lcm`/`midpoint`）等处同步提供 C++ STL 直通函数。
5. **无 `&V` 引用返回下的双轨单元素访问**：
   - 子切片/子串直接返回零生命周期视图 `[]T` / `[]? T` / `str` / `str?`（由编译器 `FlowImpl` 静态溯源）；
   - 容器单元素访问：对 `V: Clone` 提供 `get(self, k: K) -> V?` 直接返回值；对任意 `V`（含 `UniqueMove`）统一提供闭包原地访问 `with<R>(self, k: K, f: fn(V) -> R) -> R?` 与 `modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?`。
6. **对外两级门面 + 对内 `vis = "pkg"` 小文件切片**：除 `std.codec.{hex, base64, varint}` 为隔离同名 `encode`/`decode` 保留三级公开子模块外，其余大模块对外一律通过 `import std.<domain>`（`library/std/<domain>/mod.jni` 使用显式花括号 `pub import` 重导出）暴露，内部子文件在 `Tapestry.toml` 中收紧为 `vis = "pkg"`，拆分为 150～300 行以适配 `frozen_jni` 盲写。
7. **对外发布全英文纪律（`R-Std-7`）与存量兼容**：`library/std/` 下全部 `.jni` / `.jn` 文档、注释、测试名与说明一律使用纯英文（`std_test` 零 CJK 静态硬拦截）；扩充既有 Stage 1 桩模块时保持仓内既有回归测试零破坏（过渡兼容项须显式标注弃用）。

---

## 2. 模块总表、物理文件拆分与四批建设排期（共 17 模块）

> 前置地基 `BG1`～`BG6`、`BI1`、`D133`、`D170`、`D335`～`D341`、`P-40`、`P-42` 与 `Std-Found-1`～`5` **均已 100% 验收合入**。下表严格对齐[协同实施总计划](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)的 **S0 → S1 → S2 → S3** 四批分波与硬前置。

| 层级 | 对外模块名 | 效果域 | 物理文件拆分（相对 `library/std/`） | 建设批次 | 当前剩余硬前置 | 模块内依赖 |
| :---: | :--- | :---: | :--- | :---: | :--- | :--- |
| **L1** | **`std.mem`** | $\emptyset$ | `mem/mod.{jni,jn}` | **批次 S0（样板间）** | **无（立即可冻结升 `Production`）** | 无 |
| **L1** | **`std.slice`** | $\emptyset$ | `slice/ops.{jni,jn}` (`pkg`)<br>`slice/search.{jni,jn}` (`pkg`)<br>`slice/sort.{jni,jn}` (`pkg`)<br>`slice/mod.{jni,jn}`（`pub` 门面） | **批次 S0（样板间）** | **无（立即可冻结；后续实现期可吃 `S3-Spin-2`）** | `std.mem` |
| **L1** | **`std.cmp`** | $\emptyset$ | `cmp/mod.{jni,jn}` | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（`const fn` 契约） | 无 |
| **L1** | **`std.math`** | $\emptyset$ | `math/int.{jni,jn}` (`pkg`)<br>`math/float.{jni,jn}` (`pkg`)<br>`math/mod.{jni,jn}`（`pub` 门面 + 常量） | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（纯标量 `const fn` 契约） | `std.cmp` |
| **L2** | **`std.hash`** | $\emptyset$ | `hash/mod.{jni,jn}` | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（`fnv1a_32`/`fmix32` `const fn`） | 无 |
| **L2** | **`std.rand`** | $\emptyset$ | `rand/mod.{jni,jn}` | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（归入 S1 统一收割） | `std.slice` |
| **L2** | **`std.time`（纯值 `Duration`）** | $\emptyset$ | `time/duration.{jni,jn}` (`pkg`)<br>`time/mod.{jni,jn}`（`pub` 门面） | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（`const fn` + 编译期 `invariant`） | `std.cmp` |
| **L2** | **`std.codec`** | $\emptyset$ | `codec/hex.{jni,jn}`<br>`codec/base64.{jni,jn}`<br>`codec/varint.{jni,jn}`<br>`codec/mod.{jni,jn}`（子模块导出） | **批次 S1（`const fn` 批）** | `P-30` `S3-Spin-3`（`encoded_len`/`decoded_len` `const fn`） | `std.slice` |
| **L2** | **`std.collections`** | $\emptyset$ | `collections/bit_set.{jni,jn}`<br>`collections/vec_deque.{jni,jn}`<br>`collections/binary_heap.{jni,jn}`<br>`collections/flat_map.{jni,jn}`<br>`collections/hash_map.{jni,jn}`<br>`collections/hash_set.{jni,jn}`<br>`collections/lru_cache.{jni,jn}`<br>`collections/array_vec.{jni,jn}` / `small_vec.{jni,jn}`<br>`collections/mod.{jni,jn}`（`pub` 门面） | **批次 S2a（容器批）** | `P-23b`（`iter fn`）+ `P-39`（`into_iterate` + `InlineBuf`）+ `S3-Spin-2`（`T is GcTrace/TrivialCopy`） | `std.cmp`, `std.mem`, `std.hash`, `std.slice` |
| **L2** | **`std.fmt`** | $\emptyset$ | `fmt/mod.{jni,jn}` | **批次 S2b（文本批）** | `P-06 v2`（`FmtWrite`/`Display`/`Debug`）+ `P-39`（`InlineBuf`） | `std.str` |
| **L1** | **`std.str`** | $\emptyset$ | `str/ascii.{jni,jn}` (`pkg`)<br>`str/search.{jni,jn}` (`pkg`)<br>`str/transform.{jni,jn}` (`pkg`)<br>`str/num.{jni,jn}` (`pkg`)<br>`str/mod.{jni,jn}`（`pub` 门面） | **批次 S2b（文本批）** | `P-06 v2`（零拷贝 `StringBuf`）+ `P-23b`（惰性切分迭代） | `std.cmp`, `std.slice` |
| **L2** | **`std.path`** | $\emptyset$ | `path/mod.{jni,jn}` | **批次 S2b（文本批）** | `P-23b`（惰性 `components` 迭代） | `std.str` |
| **L2** | **`std.json`** *(试金石)* | $\emptyset$ | `json/lexer.{jni,jn}` (`pkg`)<br>`json/parser.{jni,jn}` (`pkg`)<br>`json/mod.{jni,jn}`（`pub` 门面 + `@spin fn`） | **批次 S2c（反射试金石）** | **`P-16 v2`**（`fields_of`/`@meta`/`TypeInfo`）+ `S3-Spin-4`（`.spun/`）+ `P-06 v2` | `std.fmt`, `std.str` |
| **L3** | **`std.time`（时钟）** | 时钟 | 扩充 `time/mod.{jni,jn}`（`Instant`/`SystemTime`） | **批次 S3（Layer 3）** | `P-02 v3.2`（`FFI-1`～`4`）+ `BG7` 同步 PAL + `S3-Spin-1` + `P-09` | `std.cmp` |
| **L3** | **`std.io`** | `IO` | `io/mod.{jni,jn}` | **批次 S3（Layer 3）** | `P-02 v3.2` + `BG7` + `S3-Spin-1` + `P-06 v2`（`FmtWrite` 适配） | `std.str`, `std.slice`, `std.fmt` |
| **L3** | **`std.fs`** | `FileSystem` | `fs/mod.{jni,jn}` | **批次 S3（Layer 3）** | `P-02 v3.2` + `BG7` + `S3-Spin-1` + `P-23b` | `std.io`, `std.path` |
| **L3** | **`std.net`** | `Net` | `net/addr.{jni,jn}`（纯解析）<br>`net/mod.{jni,jn}` | **批次 S3（Layer 3）** | `P-02 v3.2` + `BG7` + `S3-Spin-1` | `std.io`, `std.str` |
| **L3** | **`std.env`** | `Env` | `env/mod.{jni,jn}` | **批次 S3（Layer 3）** | `P-02 v3.2` + `BG7` + `S3-Spin-1` | `std.path`, `std.str` |
| **L3** | **`std.process`** | `Process` | `process/mod.{jni,jn}` | **批次 S3（Layer 3）** | `P-02 v3.2` + `BG7` + `S3-Spin-1` | `std.io`, `std.env` |
| **L4** | **`std.fiber` / `std.sync`** | 并发/`Lock` | 随 `v0.4` 并发阶段规划 | **`v0.4`** | `C01` 并发与 `libjenny_rt v2` | `std.time` |

---

## 3. 批次 S0（样板间）与批次 S1（`const fn` 批）接口详规

> **分波口径（`v5`）**：**批次 S0（`std.mem` + `std.slice`）**零元编程前置，立即可冻结 `.jni` 跑通全流程；**批次 S1（`std.cmp` / `std.math` / `std.hash` / `std.rand` / `std.time.Duration` / `std.codec`）**待 `P-30` `S3-Spin-3`（`const fn`）落地后一步到位附带 `pub const fn` 常量契约冻结（如 `Duration.from_secs`、`then_ordering`、`fnv1a_32`、`encoded_len` 与纯标量数学函数）。

### 3.1 组 A：`std.mem`（`mem/mod.{jni,jn}`）
- **公开接口（保持极简稳定）**：
  - `swap<T>(mut a: T, mut b: T)`
  - `replace<T>(mut dest: T, own src: T) -> T`
  - `take<T>(mut dest: T?) -> T?`（`ensures dest == null`）
- **正式化要求**：全英文蓝图 + 32/64 位双后端与 `max_allocs = 0` 验证；内部底层 `__jn_mem_*` 已由 `Std-Found-1` 锁死仅 `std` 包可见。
- *(注：`sizeof<T>() -> usize`、`alignof<T>() -> usize`、`typeid<T>() -> u64` 为全局内建算符，不在 `std.mem` 重复包装。)*

### 3.2 组 A：`std.cmp`（`cmp/mod.{jni,jn}`）
- **公开结构体**：
  - `pub struct Reverse<T> { pub value: T }`：条件实现 `Eq`（`T: Eq`）、`Ord`（`T: Ord`，反转 `other.value.cmp(self.value)`）、`Hash`（`T: Eq + Hash`）、`Default`（`T: Default`）、`Clone`（`T: Clone`）。
- **公开函数**：
  - `min<T: Ord>(own v1: T, own v2: T) -> T`（相等时偏左返回 `v1`）
  - `max<T: Ord>(own v1: T, own v2: T) -> T`（相等时偏右返回 `v2`）
  - `clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T`（`requires min_val <= max_val`；`--unchecked` 下亦不产生 UB）
  - `min_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`
  - `max_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`
  - `min_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`（契约明示每个元素仅求键一次）
  - `max_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`（同上）
  - `then_ordering(first: Ordering, second: Ordering) -> Ordering` / `then_with(first: Ordering, f: fn() -> Ordering) -> Ordering`
- **正式化要求**：挂入 `library/std/mod.jni` 顶层门面；`max_allocs = 0`；全英文蓝图。

### 3.3 组 A：`std.math`（彻底去 C 后缀泛型化；拆 `int` + `float` + `mod` 门面）
> **架构裁定（2026-12-08）**：废弃原型态中的 `_i64`/`_isize`/`_u64` 单态后缀，采用 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` / `<T: Float>` 泛型自由函数 + 扩展 Trait 点调用双轨；真硬件原语（`mul_add`、`round_ties_even`、`widening_mul`、`carrying_add`、`borrowing_sub`、`reverse_bits`、`overflowing_*`、`leading_zeros` 等）已下沉 `library/builtin/scalars.jni`（`P-42 v1.1`），`std.math` 不重复封装。

- **数学常量（`math/mod.jni`）**：
  - `f64` 常量：`PI`、`TAU`、`E`、`SQRT_2`、`FRAC_1_SQRT_2`、`FRAC_PI_2`、`FRAC_PI_4`、`LN_2`、`LN_10`、`LOG2_E`、`LOG10_E`（及对称 `f32` 常量 `PI_F32`、`TAU_F32`、`E_F32` 等）。
- **子单元 1：`math/int.{jni,jn}`（`vis = "pkg"`，覆盖全 10 种整数）**：
  - 欧几里得除余：`div_euclid<T: SignedInt>(a: T, b: T) -> T`、`rem_euclid<T: SignedInt>(a: T, b: T) -> T`（`requires b != 0`，`ensures result >= 0`；`T.MIN / -1` 触发 `INTEGER_OVERFLOW`，`rem_euclid(T.MIN, -1) == 0`）；
  - 数论与无溢出中点：`gcd<T: UnsignedInt>(a: T, b: T) -> T`、`gcd_signed<T: SignedInt>(a: T, b: T) -> T`（以安全无符号路径防 `T.MIN` 溢出，或返回对应无符号/安全边界结果，在冻结组 A 蓝图时最终定型）、`lcm<T: UnsignedInt>(a: T, b: T) -> T?`（溢出返 `null`）、`midpoint<T: Int>(a: T, b: T) -> T`（全 10 整数无溢出下整中点）；
  - 整数幂、对数与 2 的幂次：`checked_pow<T: Int>(base: T, exp: u32) -> T?`、`ilog2<T: UnsignedInt>(n: T) -> isize`（`requires n > 0`，**强制 $O(1)$ `leading_zeros`**）、`is_power_of_two<T: UnsignedInt>(n: T) -> bool`（$O(1)$ 位运算）、`next_power_of_two<T: UnsignedInt>(n: T) -> T?`（**强制 $O(1)$ `leading_zeros`**，超 `T.MAX` 返 `null`）、`clamp<T: Int>(v: T, lo: T, hi: T) -> T`；
  - 扩展 Trait：`IntMathExt` / `SignedMathExt` / `UnsignedMathExt` 提供点号调用；
  - 存量兼容：仅在 `math/mod.jni` 按需保留明示弃用的旧 Stage 1 桩（或同步迁移仓内测试，冻结组 A 时二选一定型）。
- **子单元 2：`math/float.{jni,jn}`（`vis = "pkg"`，`<T: Float>` 泛型 + 必要特化）**：
  - 线性插值与角度：`lerp<T: Float>(a: T, b: T, t: T) -> T`（**强制调用 `P-42` 内建 `mul_add` FMA**）、`to_radians<T: Float>(deg: T) -> T`、`to_degrees<T: Float>(rad: T) -> T`、`hypot<T: Float>(x: T, y: T) -> T`、`clamp_float<T: Float>(v: T, lo: T, hi: T) -> T`；
  - 指数、对数与三角函数：`exp`、`exp2`、`expm1`、`ln`、`ln_1p`、`log2`、`log10`、`cbrt`、`powf`、`powi`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`（基于 `library/builtin/scalars.jni` 既有内建浮点原语做正交补全，不重复已下沉内建方法）。
- **硬门禁**：全模块 `max_allocs = 0`；`ilog2` / `next_power_of_two` / `lerp` 步数恒定 $O(1)$。

### 3.4 组 B：`std.slice`（拆 `ops` + `search` + `sort` + `mod` 门面）
- **公开枚举**：`pub enum SearchResult { Found(isize), NotFound(isize) }`（自动合成 `Eq` / `Hash` / `Clone`）。
- **子单元 1：`slice/ops.{jni,jn}`（`vis = "pkg"`）**：
  - 查询与比较：`first<T: Clone>`、`last<T: Clone>`、`contains<T: Eq>`、`starts_with<T: Eq>`、`ends_with<T: Eq>`、`mismatch<T: Eq>(a: []T, b: []T) -> isize`；
  - 零拷贝切分：`strip_prefix<T: Eq>`、`strip_suffix<T: Eq>`、`split_at<T>(s: []T, mid: isize) -> ([]T, []T)`（函数体内硬检查防 `--unchecked` 越界）、`split_first_mut<T>(s: mut []T) -> (mut []T, mut []T)?`、`chunks_mut<T>(s: mut []T, chunk_size: isize, f: fn(mut []T) -> void)`（底层 `split_at_mut` 归 `mut []T` 内建）；
  - 原地重排与零分配去重：`reverse<T>`、`rotate_left<T>`、`rotate_right<T>`、`fill<T: Clone>`、`copy_from_slice<T: Clone>`（函数体内硬检查等长）、**`dedup_in_place<T: Eq>(s: mut []T) -> isize`**（原地去重并返回有效前缀长度，彻底替代原清单的 `dedup_to_vec`）。
- **子单元 2：`slice/search.{jni,jn}`（`vis = "pkg"`）**：
  - 线性定位：`position`、`rposition`、`position_by`、`rposition_by`、`count_eq`；
  - 二分与分区点：`binary_search`、`binary_search_by`、`binary_search_by_key`、`partition_point`、`lower_bound`、`upper_bound`。
- **子单元 3：`slice/sort.{jni,jn}`（`vis = "pkg"`）**：
  - 有序判定：`is_sorted`、`is_sorted_by`、`is_sorted_by_key`；
  - 原地零分配不稳定排序（Introsort / PDQ，最坏 $O(N \log N)$）：`sort_unstable`、`sort_unstable_by`、`sort_unstable_by_key`；
  - 稳定排序（归并 / TimSort 风格）：`sort`、`sort_by`、`sort_by_key`。
- **扩展 Trait（`slice/mod.jni`）**：`SliceExt<T>`（覆盖 `[]T`/`Vec<T>`/`[N]T` 只读点调用）与 `MutSliceExt<T>`（覆盖 `mut []T` 原地可写点调用）。
- **硬门禁**：`ops` / `search` / `sort_unstable*` 强制 `max_allocs = 0`；排序退化输入防 $O(N^2)$ 步数门禁。

### 3.5 组 C：`std.hash`、`std.rand`、`std.time`（纯值 `Duration`）
1. **`std.hash`（`hash/mod.{jni,jn}`，对齐已落地 `P-40 v1.1` `P40-Q3 = A`）**：
   - 第一层 32 位流式协议：`pub trait Hasher`（`write*` + `finish(self) -> u32`）、`pub struct Fnv1a32`（`finish -> u32` 含 `fmix32` 终混 + `finish_raw -> u32`）、纯函数 `fnv1a_32` / `fmix32` / `mix32`；
   - 第二层 64 位专用哈希器：`pub struct Fnv1a64`（`finish_u64 -> u64` + `impl Hasher` 折叠 32 位）+ `fnv1a_64`；`pub struct SipHasher13`（`new` / `new_with_keys` + `finish_u64` + `impl Hasher`）+ `siphash13`。
2. **`std.rand`（`rand/mod.{jni,jn}`，纯确定性伪随机，$\varepsilon = \emptyset$）**：
   - 协议与生成器：`pub trait Rng`（`next_u64` / `next_u32` / `fill_bytes`）、`SplitMix64`、`Xoshiro256PlusPlus`；
   - 无偏采样与洗牌：`gen_bool<R: Rng>`、**`gen_range<R: Rng, T: Int>(mut rng: R, lo: T, hi: T) -> T`**（基于 `P-42` `u64.widening_mul` 实现 Lemire 无除法无模偏置采样，函数体内硬校验 `lo < hi`）、`gen_f64_unit<R: Rng>`、`shuffle<R: Rng, T>(mut rng: R, s: mut []T)`。
3. **`std.time` 纯值先行（`time/duration.{jni,jn}` `pkg` + `time/mod.{jni,jn}` `pub`，$\varepsilon = \emptyset$）**：
   - `pub struct Duration`（`secs: u64`, `nanos: u32`，带结构体 **`invariant self.nanos < 1_000_000_000u32`**，`TrivialCopy + Eq + Ord + Hash`）；
   - 构造：`ZERO`、`from_secs`、`from_millis`、`from_micros`、`from_nanos`、`new(secs: u64, nanos: u32) -> Duration`（进位归一化，利用 `widening_mul` / `checked_*` 防溢出）；
   - 查询与算术：`as_secs`、`subsec_millis`、`subsec_nanos`、`as_millis_u64 -> u64?`、`is_zero`、`checked_add`、`checked_sub`、`saturating_add`、`saturating_sub`、`checked_mul(self, rhs: u32) -> Duration?`。
- **硬门禁**：组 C 全员 `max_allocs = 0`；`Duration` `invariant` 经 `jrt` + C99 双后端违例必拦。

### 3.6 组 D：`std.codec`（三级公开子模块：`hex`、`base64`、`varint`）
- **`codec/hex.{jni,jn}`**：`HexError { OddLength, InvalidHexByte(isize), OutputBufferTooSmall }`；零分配缓冲版 `encode_into` / `decode_into`（函数体内硬检 `dst.len()` 不足返 `OutputBufferTooSmall`）+ `encoded_len` / `decoded_len` + 拥有型 `encode` / `encode_upper` / `decode`。
- **`codec/base64.{jni,jn}`**：`Base64Error { InvalidByte(isize), InvalidLength, InvalidPadding, OutputBufferTooSmall }`；标准与 URL-Safe / No-Pad 双套，`encode_into` / `decode_into`（零分配硬检缓冲）+ 拥有型便捷包装。
- **`codec/varint.{jni,jn}`**：`VarintError { UnexpectedEof, Overflow, BufferTooSmall }`；`MAX_VARINT_LEN_64: isize = 10`、LEB128 `encode_u64` / `decode_u64`、ZigZag `encode_i64` / `decode_i64`、`encoded_len_u64`。
- **硬门禁**：全部 `*_into` 与 `varint` 强制 `max_allocs = 0`。

---

## 4. 批次 S2（容器/文本/反射试金石）与批次 S3（Layer 3）接口概要（底座到位后解禁，严禁抢跑）

以下模块等待 `v0.3` 对应语言/元编程/运行时底座验收合入后，再按同样四步人工冻结 `.jni` + `frozen_jni` 生产，一步到位零过渡废接口：

1. **`std.fmt` 与 `std.str` / `std.path`（批次 S2b；前置：`P-06 v2` + `P-23b` 借用迭代 + `P-39` `InlineBuf`）**：
   - **`std.fmt`**（对齐 [`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)）：
     - 流式汇聚口：`pub error FmtError { CapacityExceeded, SinkFailed }`、`pub trait FmtWrite { fn write_str(mut self, s: str) -> void ! FmtError }`；
     - 双特征分离：`pub trait Display { fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError }` 与 `pub trait Debug { fn fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError }`（所有名义 `struct` 零注解自动合成 `pub`-only `Debug`，并兼容 `P-16 v2` `@meta("debug_skip")`；`Display` 不自动合成）；
     - 零拷贝与零堆缓冲：内建 `StringBuf`（预置 `ptr - 8` RC 头，$O(1)$ `as_str()` / `into_string()` 零拷贝冻结，**取代旧 `v3` 中的 `Vec<u8>` 版 `StringBuilder`**）、纯栈定容 `InlineTextBuf<const N: isize>`（基于 `P-39` `InlineBuf<u8, N>`）、流式直写 `fmt.write(mut out, f"...")` 与强类型 `TrivialCopy` 包装器（`hex`/`hex0`/`hex_upper`/`bin`/`fixed`/`exp`/`pad_left`/`join`/`debug`）。
   - **`std.str`**（拆 `ascii` / `search` / `transform` / `num` + `mod` 门面；不再含 `builder` 子模块）：
     - ASCII 分类与大小写、UTF-8 字节偏移子串查找、零拷贝 `trim`/`strip_*`/`split_once`/`rsplit_once`、严格数值解析 `parse_*`（`ParseIntError`/`ParseFloatError`/`ParseBoolError`）；
     - `split` / `lines` / `split_whitespace` / `chars` 直接使用 `P-23b` `iter fn` 零分配惰性迭代（**彻底取消旧 `v3` 中的 `*_to_vec` 妥协接口**）；`StrExt` / `CharExt` 避让已下沉 `library/builtin/` 的 5+4 项固有方法。
   - **`std.path`**：纯词法跨平台路径判定、零拷贝 `parent`/`file_name`/`file_stem`/`extension`、`join`/`with_extension`/`normalize_lexical` 与基于 `P-23b` 的惰性 `components` 迭代器（取消 `components_to_vec`）。

2. **`std.collections`（批次 S2a；前置：`P-23b` 借用迭代 + `P-39 v1.2` `into_iterate` / `InlineBuf` + `P-30` `S3-Spin-2`）**：
   - 全容器一次性提供 `iterate(self)` 借用遍历与 `into_iterate(own self)` 消费遍历，内部采用 `@spin if T is TrivialCopy/NeedsDrop/GcTrace` 分流优化，并保持双轨单元素访问（`get` `V: Clone` + 通用 `with`/`modify` 闭包）：
     - `BitSet`、`VecDeque<T: NonView>`（`SlotBuf` 环形 + 自定义 `drop`）、`BinaryHeap<T: NonView + Ord>`（$O(N)$ Floyd 建堆）、`FlatMap<K: NonView + Ord, V: NonView>`（取消过渡 `keys_to_vec`）、`HashMap<K: NonView + Eq + Hash, V: NonView>`（Robin-Hood + `P-40` 直接 `k.hash() & mask` 寻址）、`HashSet<T: NonView + Eq + Hash>`、`LruCache<K, V>`（`SlotBuf` + `isize` 槽下标双向链表，零 `raw` 且满足 `Send + Sync`）；
     - 随 `P-39` `InlineBuf<T, const N>` 解锁的紧凑内联容器：`ArrayVec<T, const N>`、`SmallVec<T, const N>`。
   - **验收红线**：每个有状态容器须过 2,000～10,000 步确定性随机状态序列差分测试（C99 ASan/UBSan 零泄漏）。

3. **`std.json` 极简反射驱动 JSON 编解码（批次 S2c 试金石；前置：`P-16 v2` + `P-30` `S3-Spin-4` + `P-06 v2`）**：
   - 拆 `json/{lexer,parser,mod}.{jni,jn}`，定位为 `P-16 v2`（`fields_of` / `@meta` / `TypeInfo`）与 `.spun/` 两阶段纺纱的端到端试金石；
   - 提供 `@spin fn to_json<T>(val: T) -> String`、`@spin fn write_json<T>(val: T, out: mut dyn FmtWrite) -> void ! FmtError`（编译期展开 `@meta("json", alias)` 与 `@meta("json_skip")`，零运行期字段名循环）、`@spin fn from_json<T>(s: str) -> T ! JsonError`（覆盖标量、`String`、`Vec<T>`、`T?`、嵌套 `struct`、`enum`）与轻量动态载体 `JsonValue`；`std.codec` 保持纯字节编解码定位。

4. **Layer 3 同步宿主系统能力层（批次 S3；前置：`P-02 v3.2` `FFI-1`～`4` + `BG7` 同步宿主 OS PAL + `S3-Spin-1` + `P-09`）**：
   - 保留既有 Stage 1 最小桩签名（确保 `E0204` 回归语料零破坏），依托 `S3-Spin-1` 平台 `@spin if` 编写跨平台 `.jn` 绑定，拔除全部假桩并交付生产级同步实现：
     - **`std.io`**（`IO`）：`Read` / `Write`（含向 `FmtWrite` 适配）、`Cursor`、`BufReader<R>`、`BufWriter<W>`、`print`/`println`/`eprint`/`eprintln`/`read_line`；
     - **`std.fs`**（`FileSystem`）：`File`（`open`/`create`/`open_append` + `Read`/`Write`）、`read`/`read_to_string`/`write`/`write_str`、目录操作、`Metadata` 与惰性目录遍历；
     - **`std.net`**（`Net`）：纯值 `Ipv4Addr`/`Ipv6Addr`/`IpAddr`/`SocketAddr`、阻塞 `TcpStream`/`TcpListener`/`UdpSocket`；
     - **`std.env`**（`Env`）：`get_var`、`args`、`current_dir`、`temp_dir`、`home_dir`（不提供多线程不安全的进程全局 `set_var`）；
     - **`std.process`**（`Process`）：`exit`、`run_status`、结构化防注入 `Command` 构建器（`output`/`status`）；
     - **`std.time`（时钟扩充）**：重导出 S1 `Duration`，新增单调时钟 `Instant` 与日历墙钟 `SystemTime`。
