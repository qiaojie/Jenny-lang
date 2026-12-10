# 标准库（`library/std/`）模块拆分与全接口规划清单

> **状态**：✅ **已定案 `v3`（2026-12-04：随 [`P-38`（显式 `[]T` / `mut []T`）](../design/specs/proposal/explicit_mut_slice_proposal.md) 第 1 步 `T-20261204-p38-1-mut-slice-core` 同步升级全部 18 处原地可写切片签名为 `mut []T`，明确 `split_at_mut` 归内建、`split_first_mut`/`chunks_mut` 归 `std.slice`；沿承 `v2` 2026-12-02 [`P-36`](../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md#附录-d用户拍板结论2026-12-02) / [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) 整案拍板口径）**
> **定位**：作为 [`project_discipline.md`](../rules/project_discipline.md) 第 2 条分形闭环的第一环（`Plan Checklist -> .jni Blueprint -> .jn Implementation -> Verify`），在启动 `std_factory` 批量生产前，一次性规划清楚 `library/std/` 需要哪些模块、内部如何拆分子文件、每个模块对外暴露哪些类型与函数接口，以及各模块的前置清障依赖。
> **关联文档**：
> - 语言提案：[`P-38`（显式只读 `[]T` 与独占可变 `mut []T`）](../design/specs/proposal/explicit_mut_slice_proposal.md)、[`P-36`（四层架构与 Rust/C++ 映射总则 `v2`）](../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md)、[`P-37`（`library/builtin` 底座补缺 `v2`）](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)、[`P-03`（核心容器与 `Eq`/`Ord`/`Hash`）](../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md)、[`P-06`（`Format` 契约；`StringBuf` 由 `StringBuilder` 统一承接）](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)、[`P-09`（时间与纤程超时）](../design/specs/proposal/time_clock_and_fiber_timeout_proposal.md)
> - 前置台账：[`builtin_gaps.md`](../ledger/builtin_gaps.md)（`BG1`～`BG7`）、[`builtin_inherent_impl.md`](../ledger/builtin_inherent_impl.md)（`BI1`）、[`compiler.md`](../ledger/compiler.md)（`D133`、`D170`、`D335`～`D341`）
> - 执行计划：[`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)（`v4`）

---

## 1. 全局统一接口准则（设计线写 `.jni` 的硬约束）

所有模块接口规划严格遵守以下 6 条统一契约，杜绝模块间各自发明方言：

1. **尺寸与下标全线有符号 `isize`**：凡长度（`len`）、容量（`cap`）、下标（`i`/`idx`）、字节偏移、读写字节数、计数一律使用 **`isize`**（非负返回值附 `ensures result >= 0`；未找到下标返回 **`isize?`**，严禁 `-1` 魔数或 `usize`；`usize` 仅限 `sizeof`/`alignof` 布局查询）。
2. **形参三态语法与所有权最小化**：修饰符严格前置——默认只读借用 `x: T`、原地修改 **`mut x: T`**、所有权移入 **`own x: T`**（保留字 `val`/`var` 严禁用作形参名或字段名，统一用 `v` / `value` / `item`）。只读文本一律收 `str`（不收 `own String`），只读序列一律收 `[]T`（不收 `own Vec<T>`）。
3. **1:1 对标 Rust `std` 命名（兼顾 C/C++ 高频锚点）**：方法与函数名默认对齐 Rust `core`/`alloc`/`std`（如 `with_capacity`、`strip_prefix`、`split_once`、`partition_point`、`retain`），并在二分上下界（`lower_bound`/`upper_bound`）、数论（`gcd`/`lcm`/`midpoint`）等处同步提供 C++ STL 直通函数。
4. **无 `&V` 引用返回下的双轨单元素访问**：
   - 子切片/子串直接返回零生命周期视图 `[]T` / `[]? T` / `str` / `str?`（由编译器 `FlowImpl` 静态溯源）；
   - 容器单元素访问：对 `V: Clone` 提供 `get(self, k: K) -> V?` 直接返回值；对任意 `V`（含 `UniqueMove`）统一提供闭包原地访问 `with<R>(self, k: K, f: fn(V) -> R) -> R?` 与 `modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?`。
5. **对外两级门面 + 对内小文件切片**：除 `std.codec.{hex, base64, varint}` 为隔离同名 `encode`/`decode` 保留三级子模块外，其余大模块对外一律通过 `import std.<domain>`（`library/std/<domain>/mod.jni` 使用**显式花括号成员重导出 `pub import std.<domain>.<sub>.{Sym1, ...}`**）暴露，对内拆分为 150～300 行的独立子文件以适配 `std_factory` 打包盲写。
6. **存量 Stage 1 桩接口向后兼容**：现行 `library/std/{mem, math, io, fs, net, env, process}/mod.jni` 已在编译器回归语料（如 `E0204` 效果检查测试）中被引用，扩充时保留既有公开函数名（或作为同义入口保留），确保全仓回归零破坏。

---

## 2. 模块总表、物理文件拆分与清障依赖矩阵

| 层级 | 对外模块名 | 效果域 | 物理文件拆分（相对 `library/std/`） | 所属实施波次 | 硬前置清障项 | 模块内依赖 |
| :---: | :--- | :---: | :--- | :---: | :--- | :--- |
| **L1** | **`std.mem`** | $\emptyset$ | `mem/mod.{jni,jn}` | **已完成（测试段修 `D340`）** | `D340`（`mod.jni` 测试段 `swap` 注解修复） | 无 |
| **L1** | **`std.cmp`** | $\emptyset$ | `cmp/mod.{jni,jn}` | **Pilot / 1A-1** | `D339`（`effect_inferencer` `std.*` 调用边） | 无 |
| **L1** | **`std.math`** | $\emptyset$ | `math/int.{jni,jn}`<br>`math/float.{jni,jn}`<br>`math/mod.{jni,jn}`（门面 + 常量） | **1A-1** | `BG4`（整数位指令/安全 `abs`）<br>`BG5`（浮点基础指令 + `jrt` 修正）<br>`D340`（门面隔离） | `std.cmp` |
| **L1** | **`std.slice`** | $\emptyset$ | `slice/ops.{jni,jn}`<br>`slice/search.{jni,jn}`<br>`slice/sort.{jni,jn}`<br>`slice/mod.{jni,jn}`（门面） | **1A-2** | `BG1`（`.swap` + `as_mut_slice` + `D335`～`D337`）<br>`BI1` + `D341`（`[]T`/`[N]T` 扩展分派） | `std.cmp`, `std.mem` |
| **L1** | **`std.str`** | $\emptyset$ | `str/ascii.{jni,jn}`<br>`str/search.{jni,jn}`<br>`str/transform.{jni,jn}`<br>`str/num.{jni,jn}`<br>`str/builder.{jni,jn}`<br>`str/mod.{jni,jn}`（门面） | **1A-3** | `BG2`（`as_bytes`/`from_utf8*`）<br>`D170`（`jrt`/`gen` UTF-8 字节模型）<br>`BG6` + `D338`（`extend_from_slice`）<br>`BI1` + `D341` | `std.cmp`, `std.slice` |
| **L2** | **`std.hash`** | $\emptyset$ | `hash/mod.{jni,jn}` | **1A-4** | `BG4`（`rotate_left` 位旋转） | 无 |
| **L2** | **`std.path`** | $\emptyset$ | `path/mod.{jni,jn}` | **1A-4** | `BG2`, `D170`, `D339` | `std.str` |
| **L2** | **`std.rand`** | $\emptyset$ | `rand/mod.{jni,jn}` | **1A-4** | `BG1`（`shuffle` 原地交换）, `BG4` | `std.slice` |
| **L2** | **`std.codec`** | $\emptyset$ | `codec/hex.{jni,jn}`<br>`codec/base64.{jni,jn}`<br>`codec/varint.{jni,jn}`<br>`codec/mod.{jni,jn}`（子模块导出） | **1A-5** | `BG2`, `D170`, `BG6`, `D338` | `std.str`, `std.slice` |
| **L2** | **`std.collections`** | $\emptyset$ | `collections/bit_set.{jni,jn}`<br>`collections/vec_deque.{jni,jn}`<br>`collections/binary_heap.{jni,jn}`<br>`collections/flat_map.{jni,jn}`<br>`collections/hash_map.{jni,jn}`<br>`collections/hash_set.{jni,jn}`<br>`collections/lru_cache.{jni,jn}`<br>`collections/mod.{jni,jn}`（门面） | **1A-6** | `BG1`, `BG3`（`SlotBuf` `set` + 已占用槽读写下标 + `D338`）<br>`BG4`, `D133`（`DropEff`）<br>`D339`（`WHITE_BOX` 收紧）, `D340`（配对双 `impl` ICE） | `std.cmp`, `std.mem`, `std.hash`, `std.slice` |
| **L2** | **`std.fmt`** | $\emptyset$ | `fmt/mod.{jni,jn}` | **Wave 1B** | `P-06`（`Format` 协议拍板） | `std.str` |
| **L3** | **`std.time`** | 时钟 | `time/duration.{jni,jn}`（纯值，可入 1A）<br>`time/mod.{jni,jn}`（含 `Instant`/`SystemTime`） | **1A-4（`Duration`）<br>/ Wave 1B（时钟）** | `Duration` 依赖 `D339`（纯值分流）<br>时钟依赖 `BG7` + `P-09` | `std.cmp` |
| **L3** | **`std.io`** | `IO` | `io/mod.{jni,jn}`（扩充流 Trait 与缓冲读写） | **Wave 1B** | `BG7`（宿主系统桥接） | `std.str`, `std.slice` |
| **L3** | **`std.fs`** | `FileSystem` | `fs/mod.{jni,jn}` | **Wave 1B** | `BG7` | `std.io`, `std.path` |
| **L3** | **`std.net`** | `Net` | `net/addr.{jni,jn}`（纯解析）<br>`net/mod.{jni,jn}` | **Wave 1B** | `BG7` | `std.io`, `std.str` |
| **L3** | **`std.env`** | `Env` | `env/mod.{jni,jn}` | **Wave 1B** | `BG7` | `std.path`, `std.str` |
| **L3** | **`std.process`** | `Process` | `process/mod.{jni,jn}` | **Wave 1B** | `BG7` | `std.io`, `std.env` |
| **L4** | **`std.fiber` / `std.sync`** | 并发/`Lock` | 随主线 `next/02` Stage 3 规划 | **v0.4 Stage 3** | 主线 `S3.1`～`S3.4` | `std.time` |

---

## 3. Layer 1 模块与接口详细规划（Wave 1A 前半）

### 3.1 `std.mem`（已完成，保持极简稳定）
- **现有接口（保持不变）**：
  - `swap<T>(mut a: T, mut b: T)`
  - `replace<T>(mut dest: T, own src: T) -> T`
  - `take<T>(mut dest: T?) -> T?`（`ensures dest == null`）
- *(注：`sizeof<T>() -> usize`、`alignof<T>() -> usize`、`typeid<T>() -> u64` 为全局内建算符，不在 `std.mem` 重复包装。)*

### 3.2 `std.cmp`（`cmp/mod.{jni,jn}`）
- **公开结构体**：
  - `pub struct Reverse<T> { pub value: T }`：条件实现 `Eq`（`T: Eq`）、`Ord`（`T: Ord`，反转 `other.value.cmp(self.value)`）、`Hash`（`T: Eq + Hash`）、`Default`（`T: Default`）、`Clone`（`T: Clone`）。
- **公开函数**：
  - `min<T: Ord>(own v1: T, own v2: T) -> T`（相等时偏左返回 `v1`）
  - `max<T: Ord>(own v1: T, own v2: T) -> T`（相等时偏右返回 `v2`）
  - `clamp<T: Ord>(own v: T, own min_val: T, own max_val: T) -> T`（`requires min_val <= max_val`）
  - `min_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`
  - `max_by<T>(own v1: T, own v2: T, compare: fn(T, T) -> Ordering) -> T`
  - `min_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`
  - `max_by_key<T, K: Ord>(own v1: T, own v2: T, key_fn: fn(T) -> K) -> T`
  - `then_ordering(first: Ordering, second: Ordering) -> Ordering` / `then_with(first: Ordering, f: fn() -> Ordering) -> Ordering`（多字段字典序组合）

### 3.3 `std.math`（合并原 `bits`；拆 `int` + `float` + `mod` 门面）
- **数学常量（`math/mod.jni`）**：
  - `f64` 常量：`PI`、`TAU`、`E`、`SQRT_2`、`FRAC_1_SQRT_2`、`FRAC_PI_2`、`FRAC_PI_4`、`LN_2`、`LN_10`、`LOG2_E`、`LOG10_E`（及 `PI_F32`、`E_F32` 等 `f32` 对称常量）。
- **子单元 1：`math/int.{jni,jn}`（整数算术、数论与 2 的幂次）**：
  - 存量兼容：`abs_i64`（修正说明 `x > i64.MIN` 前置契约，新增安全版）、`min_i64`、`max_i64`、`clamp_i64`；
  - 欧几里得除余（防负数 `%` 余数带负号）：`div_euclid_i64(a: i64, b: i64) -> i64`、`rem_euclid_i64(a: i64, b: i64) -> i64`、`div_euclid_isize`、`rem_euclid_isize`（`requires b != 0`，`ensures result >= 0`；`MIN.div_euclid(-1)` 溢出抛 `INTEGER_OVERFLOW`，`MIN.rem_euclid(-1) == 0`）；
  - 数论与中点：`gcd_u64(a: u64, b: u64) -> u64`、`gcd_i64(a: i64, b: i64) -> u64`、`lcm_u64(a: u64, b: u64) -> u64?`（溢出返 `null`）、`midpoint_i64(a: i64, b: i64) -> i64`、`midpoint_isize(a: isize, b: isize) -> isize`（无溢出下整中点）；
  - 整数幂与对数：`checked_pow_i64(base: i64, exp: isize) -> i64?`、`checked_pow_u64(base: u64, exp: isize) -> u64?`、`ilog2_u64(n: u64) -> isize`（`requires n > 0`）；
  - 2 的幂次（原 `bits` 收编）：`is_power_of_two(n: isize) -> bool`、`next_power_of_two(n: isize) -> isize?`（`n <= 0` 返回 `1`，超上限返回 `null`；注意值位置直接写 `1` 可空提升，禁写仅限模式的 `some(1)`）。
- **子单元 2：`math/float.{jni,jn}`（IEEE 754 初等数学与插值）**：
  - 基础与分类辅助：`abs_f64`、`sqrt_f64`、`cbrt_f64`、`hypot_f64(x: f64, y: f64) -> f64`、`floor_f64`、`ceil_f64`、`trunc_f64`、`round_f64`、`fract_f64`、`copysign_f64`、`clamp_f64`、`lerp_f64(a: f64, b: f64, t: f64) -> f64`（及高频 `f32` 对称版）；
  - 指数、对数与三角函数：`exp`、`exp2`、`expm1`、`ln`、`ln_1p`、`log2`、`log10`、`powf(x: f64, y: f64) -> f64`、`powi(x: f64, n: i32) -> f64`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2(y: f64, x: f64) -> f64`、`to_radians`、`to_degrees`。

### 3.4 `std.slice`（拆 `ops` + `search` + `sort` + `mod` 门面）
- **公开枚举**：
  - `pub enum SearchResult { Found(isize), NotFound(isize) }`（自动合成 `Eq` / `Hash` / `Clone`）
- **子单元 1：`slice/ops.{jni,jn}`（基础查询、零拷贝切分与原地重排）**：
  - 查询与比较：`first<T: Clone>(s: []T) -> T?`、`last<T: Clone>(s: []T) -> T?`、`contains<T: Eq>(s: []T, x: T) -> bool`、`starts_with<T: Eq>(s: []T, needle: []T) -> bool`、`ends_with<T: Eq>(s: []T, needle: []T) -> bool`、`mismatch<T: Eq>(a: []T, b: []T) -> isize`（首个不等下标，全等则返回共同前缀长度）；
  - 零拷贝切分：`strip_prefix<T: Eq>(s: []T, prefix: []T) -> []? T`、`strip_suffix<T: Eq>(s: []T, suffix: []T) -> []? T`、`split_at<T>(s: []T, mid: isize) -> ([]T, []T)`（`requires 0 <= mid && mid <= s.len()`）；可变拆分高阶包装：`split_first_mut<T>(s: mut []T) -> (mut []T, mut []T)?`、`chunks_mut<T>(s: mut []T, chunk_size: isize, f: fn(mut []T) -> void)`（注：底层不交叠二分原语 `split_at_mut(self, mid: isize) -> (mut []T, mut []T)` 归 `library/builtin/scalars.jni` `mut []T` 内建方法，不由 `std.slice` 重复定义）；
  - 原地重排与拷贝：`reverse<T>(s: mut []T)`、`rotate_left<T>(s: mut []T, mid: isize)`、`rotate_right<T>(s: mut []T, k: isize)`、`fill<T: Clone>(s: mut []T, v: T)`、`copy_from_slice<T: Clone>(dst: mut []T, src: []T)`（`requires dst.len() == src.len()`）、`dedup_to_vec<T: NonView + Eq + Clone>(s: []T) -> Vec<T>`。
- **子单元 2：`slice/search.{jni,jn}`（线性定位与二分查找族）**：
  - 线性定位：`position<T: Eq>(s: []T, x: T) -> isize?`、`rposition<T: Eq>(s: []T, x: T) -> isize?`、`position_by<T>(s: []T, pred: fn(T) -> bool) -> isize?`、`rposition_by<T>(s: []T, pred: fn(T) -> bool) -> isize?`、`count_eq<T: Eq>(s: []T, x: T) -> isize`；
  - 二分与分区点：`binary_search<T: Ord>(s: []T, x: T) -> SearchResult`、`binary_search_by<T>(s: []T, f: fn(T) -> Ordering) -> SearchResult`、`binary_search_by_key<T, K: Ord>(s: []T, k: K, f: fn(T) -> K) -> SearchResult`、`partition_point<T>(s: []T, pred: fn(T) -> bool) -> isize`、`lower_bound<T: Ord>(s: []T, x: T) -> isize`、`upper_bound<T: Ord>(s: []T, x: T) -> isize`。
- **子单元 3：`slice/sort.{jni,jn}`（有序判定、不稳定排序与稳定排序）**：
  - 有序判定：`is_sorted<T: Ord>(s: []T) -> bool`、`is_sorted_by<T>(s: []T, le: fn(T, T) -> bool) -> bool`、`is_sorted_by_key<T, K: Ord>(s: []T, f: fn(T) -> K) -> bool`；
  - 原地零分配不稳定排序（Introsort / PDQ：快速分区 + 堆排序兜底 + 小区间插入排序）：`sort_unstable<T: Ord>(s: mut []T)`、`sort_unstable_by<T>(s: mut []T, compare: fn(T, T) -> Ordering)`、`sort_unstable_by_key<T, K: Ord>(s: mut []T, f: fn(T) -> K)`；
  - 稳定排序（归并 / TimSort 风格）：`sort<T: NonView + Ord>(s: mut []T)`、`sort_by<T: NonView>(s: mut []T, compare: fn(T, T) -> Ordering)`、`sort_by_key<T: NonView, K: Ord>(s: mut []T, f: fn(T) -> K)`。
- *(联动 `BI1` / `P-38`：若拍板启用扩展 Trait，`slice/mod.jni` 同步导出 `pub trait SliceExt<T>` 为 `[]T`、`Vec<T>`、`[N]T` 挂载只读转发，以及 `pub trait MutSliceExt<T>` 为 `mut []T` 挂载原地可写转发。)*

### 3.5 `std.str`（合并原 `ascii`；拆 5 个子单元 + `mod` 门面）
- **子单元 1：`str/ascii.{jni,jn}`（ASCII 字符/字节与大小写）**：
  - `char` / `u8` 分类：`is_ascii(c: char) -> bool`、`is_ascii_alphabetic`、`is_ascii_alphanumeric`、`is_ascii_digit`、`is_ascii_hexdigit`、`is_ascii_lowercase`、`is_ascii_uppercase`、`is_ascii_whitespace`、`is_ascii_punctuation`、`is_ascii_control`（及对应 `_byte(b: u8) -> bool`）；
  - 转换与忽略大小写比较：`to_ascii_lowercase_char(c: char) -> char`、`to_ascii_uppercase_char(c: char) -> char`、`is_ascii_str(s: str) -> bool`、`eq_ignore_ascii_case(a: str, b: str) -> bool`、`to_ascii_lowercase(s: str) -> String`、`to_ascii_uppercase(s: str) -> String`。
- **子单元 2：`str/search.{jni,jn}`（UTF-8 字节偏移子串匹配）**：
  - `contains(s: str, pat: str) -> bool`、`starts_with(s: str, pat: str) -> bool`、`ends_with(s: str, pat: str) -> bool`；
  - `find(s: str, pat: str) -> isize?`、`rfind(s: str, pat: str) -> isize?`、`find_char(s: str, c: char) -> isize?`、`rfind_char(s: str, c: char) -> isize?`、`count_matches(s: str, pat: str) -> isize`（全部返回合法 UTF-8 码点边界字节偏移）。
- **子单元 3：`str/transform.{jni,jn}`（零拷贝视图修剪、切分与拥有串变换）**：
  - 零拷贝返回 `str` / `str?` / `(str, str)?`：`trim(s: str) -> str`、`trim_start(s: str) -> str`、`trim_end(s: str) -> str`、`trim_matches(s: str, pat: char) -> str`、`strip_prefix(s: str, prefix: str) -> str?`、`strip_suffix(s: str, suffix: str) -> str?`、`split_once(s: str, delimiter: str) -> (str, str)?`、`rsplit_once(s: str, delimiter: str) -> (str, str)?`；
  - 返回拥有值 `String` / `Vec<String>`：`replace(s: str, from: str, to: str) -> String`、`replacen(s: str, from: str, to: str, count: isize) -> String`、`repeat(s: str, n: isize) -> String`、`split_to_vec(s: str, sep: str) -> Vec<String>`、`lines_to_vec(s: str) -> Vec<String>`、`split_whitespace_to_vec(s: str) -> Vec<String>`、`join(parts: []String, sep: str) -> String`、`join_str(parts: []str, sep: str) -> String`、`chars_count(s: str) -> isize`。
- **子单元 4：`str/num.{jni,jn}`（严格数值解析与进制格式化）**：
  - 错误类型：`pub error ParseIntError { Empty, InvalidDigit, PosOverflow, NegOverflow, InvalidRadix }`、`pub error ParseFloatError { Empty, InvalidFormat }`、`pub error ParseBoolError { InvalidBool }`；
  - 解析与格式化：`parse_bool(s: str) -> bool ! ParseBoolError`、`parse_i64(s: str) -> i64 ! ParseIntError`、`parse_u64`、`parse_i32`、`parse_u32`、`parse_isize`、`parse_radix_i64(s: str, radix: isize) -> i64 ! ParseIntError`、`parse_radix_u64`、`parse_f64(s: str) -> f64 ! ParseFloatError`、`format_radix_i64(n: i64, radix: isize) -> String`、`format_radix_u64`。
- **子单元 5：`str/builder.{jni,jn}`（高吞吐字符串构建器 `StringBuilder`）**：
  - `pub struct StringBuilder`（内部封装 `Vec<u8>` 保证恒为合法 UTF-8）：`new() -> StringBuilder`、`with_capacity(cap: isize) -> StringBuilder`、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: isize)`、`push_str(mut self, s: str)`、`push_char(mut self, c: char)`、`push_i64(mut self, n: i64)`、`as_bytes(self) -> []u8`、`to_string_owned(self) -> String`、`into_string(own self) -> String`。
- *(联动 [`BI1`](../ledger/builtin_inherent_impl.md) 方案 C 拍板结论：字符串 5 项 `trim`/`starts_with`/`ends_with`/`contains`/`find` 与 `char` 4 项 `is_ascii`/`is_ascii_digit`/`is_ascii_alphabetic`/`is_ascii_whitespace` 已随 `Builtin-Prep-2` 下沉 `library/builtin/` 免 `import` 即用；`str/mod.jni` 的 `StrExt` / `CharExt` 仅声明其余第二层扩展方法以避免与内建固有方法重名，同时保留全部模块自由函数双轨。)*

---

## 4. Layer 2 模块与接口详细规划（Wave 1A 后半）

### 4.1 `std.hash`（`hash/mod.{jni,jn}`，按 `P-40 v1.1` `P40-Q3 = A` 双层切分）
- **第一层：面向内建 `Hash` 特征与容器键的 32 位全雪崩流式协议**：
  - `pub trait Hasher`：`write(mut self, bytes: []u8)`、`write_u8(mut self, v: u8)`、`write_u32(mut self, v: u32)`、`write_u64(mut self, v: u64)`、`write_i64(mut self, v: i64)`、`write_isize(mut self, v: isize)`、`finish(self) -> u32`（手写 `impl Hash` 可直接 `return h.finish()`）；
  - `pub struct Fnv1a32`：`new() -> Fnv1a32` + `impl Hasher for Fnv1a32`（`finish(self) -> u32` 含 `fmix32` 终混，对齐容器 `h & mask` 全位雪崩契约）+ 固有方法 `finish_raw(self) -> u32`（返回未终混标准 FNV-1a-32 向量）；
  - 零分配纯函数：`fnv1a_32(bytes: []u8) -> u32`（标准未终混 FNV-1a-32 向量）、`fmix32(h: u32) -> u32`、`mix32(seed: u32, word: u32) -> u32`（基于 `R02 §1.3` `wrapping_mul`/`wrapping_add` 纯 Jenny 实现，零溢出故障）。
- **第二层：面向数据校验指纹与带密钥防 HashDoS 的 64 位专用哈希器**：
  - `pub struct Fnv1a64`：`new() -> Fnv1a64` + 固有方法 `finish_u64(self) -> u64` + `impl Hasher for Fnv1a64`（`finish(self) -> u32` 经 `fmix32(lo ^ hi)` 折叠输出）+ 便捷纯函数 `fnv1a_64(bytes: []u8) -> u64`；
  - `pub struct SipHasher13`：`new() -> SipHasher13`、`new_with_keys(k0: u64, k1: u64) -> SipHasher13` + 固有方法 `finish_u64(self) -> u64` + `impl Hasher for SipHasher13`（`finish(self) -> u32` 经 `fmix32(lo ^ hi)` 折叠输出）+ 便捷纯函数 `siphash13(bytes: []u8, k0: u64, k1: u64) -> u64`。

### 4.2 `std.path`（纯词法跨平台路径，$\varepsilon = \emptyset$，`path/mod.{jni,jn}`）
- 兼容 POSIX `/` 与 Windows `\`、盘符前缀 `C:\` 及 UNC 前缀 `\\server\share`，零系统调用：
  - 判定：`is_absolute(p: str) -> bool`、`is_relative(p: str) -> bool`、`has_root(p: str) -> bool`；
  - 零拷贝提取（返回 `str?` / `str`）：`parent(p: str) -> str?`、`file_name(p: str) -> str?`、`file_stem(p: str) -> str?`、`extension(p: str) -> str?`；
  - 构造与规范化（返回 `String` / `Vec<String>`）：`join(base: str, child: str) -> String`、`with_extension(p: str, ext: str) -> String`、`with_file_name(p: str, name: str) -> String`、`normalize_lexical(p: str) -> String`、`components_to_vec(p: str) -> Vec<String>`。

### 4.3 `std.rand`（确定性伪随机源，$\varepsilon = \emptyset$，`rand/mod.{jni,jn}`）
- **协议与生成器**：
  - `pub trait Rng`：`next_u64(mut self) -> u64`、`next_u32(mut self) -> u32`、`fill_bytes(mut self, dest: mut []u8)`；
  - `pub struct SplitMix64`：`seed_from_u64(seed: u64) -> SplitMix64` + `impl Rng`；
  - `pub struct Pcg64`（或 `Xoshiro256PlusPlus`）：`seed_from_u64(seed: u64) -> Pcg64` + `impl Rng`；
- **采样与洗牌辅助**：
  - `gen_bool<R: Rng>(mut rng: R) -> bool`、`gen_range_i64<R: Rng>(mut rng: R, lo: i64, hi: i64) -> i64`（`requires lo < hi`，无模偏置拒绝采样）、`gen_range_isize`、`gen_f64_unit<R: Rng>(mut rng: R) -> f64`（`[0.0, 1.0)`）、`shuffle<R: Rng, T>(mut rng: R, s: mut []T)`（Fisher-Yates 原地洗牌）。

### 4.4 `std.time` 纯值先行单元（`time/duration.{jni,jn}`，$\varepsilon = \emptyset$）
- 在 Wave 1A 先落地零宿主依赖的 **`Duration`** 值类型（Wave 1B 再接入宿主时钟 `Instant` / `SystemTime`）：
  - `pub struct Duration`（内部 `{ secs: u64, nanos: u32 }`，`0 <= nanos < 1_000_000_000`，`TrivialCopy + Eq + Ord + Hash`）：
  - 构造：`ZERO`、`from_secs(secs: u64)`、`from_millis(ms: u64)`、`from_micros(us: u64)`、`from_nanos(ns: u64)`、`new(secs: u64, nanos: u32) -> Duration`；
  - 查询与算术：`as_secs(self) -> u64`、`subsec_millis(self) -> u32`、`subsec_nanos(self) -> u32`、`as_millis_u64(self) -> u64?`、`is_zero(self) -> bool`、`checked_add`、`checked_sub`、`saturating_add`、`saturating_sub`、`checked_mul(self, rhs: u32) -> Duration?`。

### 4.5 `std.codec`（三级子模块：`hex`、`base64`、`varint`）
- **`codec/hex.{jni,jn}`**：
  - `pub error HexError { OddLength, InvalidHexByte(isize), OutputBufferTooSmall }`
  - `encode(src: []u8) -> String`、`encode_upper(src: []u8) -> String`、`encoded_len(src_len: isize) -> isize`、`encode_into(src: []u8, dst: mut []u8) -> isize ! HexError`
  - `decode(s: str) -> Vec<u8> ! HexError`、`decoded_len(str_len: isize) -> isize ! HexError`、`decode_into(s: str, dst: mut []u8) -> isize ! HexError`
- **`codec/base64.{jni,jn}`**：
  - `pub error Base64Error { InvalidByte(isize), InvalidLength, InvalidPadding, OutputBufferTooSmall }`
  - 标准与 URL-Safe 双套：`encode(src: []u8) -> String`、`encode_url_safe(src: []u8) -> String`、`encode_no_pad(src: []u8) -> String`、`decode(s: str) -> Vec<u8> ! Base64Error`、`decode_url_safe(s: str) -> Vec<u8> ! Base64Error`、`encode_into(src: []u8, dst: mut []u8) -> isize ! Base64Error`、`decode_into(s: str, dst: mut []u8) -> isize ! Base64Error`
- **`codec/varint.{jni,jn}`**：
  - `pub error VarintError { UnexpectedEof, Overflow, BufferTooSmall }`
  - 无符号 LEB128 与有符号 ZigZag：`MAX_VARINT_LEN_64: isize = 10`、`encode_u64(v: u64, dst: mut []u8) -> isize ! VarintError`、`decode_u64(src: []u8) -> (u64, isize) ! VarintError`、`encode_i64(v: i64, dst: mut []u8) -> isize ! VarintError`、`decode_i64`、`encoded_len_u64(v: u64) -> isize`

### 4.6 `std.collections`（7 个容器子单元 + `mod` 统一门面）
1. **`collections/bit_set.{jni,jn}`（`BitSet`）**：
   - `new() -> BitSet`、`with_capacity(nbits: isize) -> BitSet`、`len_bits(self) -> isize`、`count_ones(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`insert(mut self, bit: isize) -> bool`、`remove(mut self, bit: isize) -> bool`、`toggle(mut self, bit: isize)`、`contains(self, bit: isize) -> bool`、`union_with(mut self, other: BitSet)`、`intersect_with(mut self, other: BitSet)`、`difference_with(mut self, other: BitSet)`、`is_subset(self, other: BitSet) -> bool`、`is_disjoint(self, other: BitSet) -> bool`。
2. **`collections/vec_deque.{jni,jn}`（`VecDeque<T: NonView>`，基于 `SlotBuf<T>` 环形实现 + 自定义 `drop`）**：
   - `new<T: NonView>() -> VecDeque<T>`、`with_capacity<T: NonView>(cap: isize) -> VecDeque<T>`、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: isize)`；
   - `push_back(mut self, own item: T)`、`push_front(mut self, own item: T)`、`pop_back(mut self) -> T?`、`pop_front(mut self) -> T?`、`swap(mut self, i: isize, j: isize)`；
   - 双轨读取：`front` / `back` / `get(self, i: isize) -> T?`（`T: Clone`），以及任意 `T` 的 `with_at<R>(self, i: isize, f: fn(T) -> R) -> R?`、`modify_at<R>(mut self, i: isize, f: fn(mut T) -> R) -> R?`（及便捷首尾 `with_front` / `modify_front`）。
3. **`collections/binary_heap.{jni,jn}`（`BinaryHeap<T: NonView + Ord>`，最大堆）**：
   - `new<T: NonView + Ord>() -> BinaryHeap<T>`、`with_capacity`、`from_vec(own v: Vec<T>) -> BinaryHeap<T>`（$O(N)$ Floyd 建堆）、`len`、`cap`、`is_empty`、`clear`、`push(mut self, own item: T)`、`pop(mut self) -> T?`、`peek`（`T: Clone`）/ `with_peek`、`into_vec(own self) -> Vec<T>`、`into_sorted_vec(own self) -> Vec<T>`。
4. **`collections/flat_map.{jni,jn}`（`FlatMap<K: NonView + Ord, V: NonView>`，有序紧凑映射）**：
   - `new`、`with_capacity`、`len`、`is_empty`、`clear`、`contains_key(self, k: K) -> bool`、`insert(mut self, own k: K, own v: V) -> V?`、`remove(mut self, k: K) -> V?`、`get`（`V: Clone`）、`with`、`modify`、`keys_to_vec`（`K: Clone`）。
5. **`collections/hash_map.{jni,jn}`（`HashMap<K: NonView + Eq + Hash, V: NonView>`，Robin-Hood + `SlotBuf`；按 `P-40 v1.1` 直接取 `k.hash() & mask` 寻址，不做重复混淆）**：
   - `new`、`with_capacity(cap: isize)`、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: isize)`；
   - `contains_key(self, k: K) -> bool`、`insert(mut self, own k: K, own v: V) -> V?`、`remove(mut self, k: K) -> V?`；
   - 双轨访问（前置 `D340` 配对双固有 `impl` + `P-37` `SlotBuf` 已占用槽 `index_mut_place`）：`get(self, k: K) -> V?`与`get_or_insert_with(mut self, own k: K, init: fn() -> V) -> V`（`V: Clone`），以及任意 `V` 的 `with<R>(self, k: K, f: fn(V) -> R) -> R?`、`modify<R>(mut self, k: K, f: fn(mut V) -> R) -> R?`、`modify_or_insert_with<R>(mut self, own k: K, init: fn() -> V, f: fn(mut V) -> R) -> R`。
6. **`collections/hash_set.{jni,jn}`（`HashSet<T: NonView + Eq + Hash>`）**：
   - `new`、`with_capacity`、`len`、`cap`、`is_empty`、`clear`、`reserve`、`contains(self, v: T) -> bool`、`insert(mut self, own v: T) -> bool`、`remove(mut self, v: T) -> bool`、`is_subset`、`is_superset`、`is_disjoint`。
7. **`collections/lru_cache.{jni,jn}`（`LruCache<K: NonView + Eq + Hash + Clone, V: NonView>`，见 `P-36` `Q9`：推荐基于 `SlotBuf<LruEntry<K, V>>` + `isize` 前驱/后继槽下标双向链表实现，零 `raw` 指针、连续缓存局部性优异且在移除 `WHITE_BOX` 特权后诚实满足 `Send + Sync`）**：
   - `with_capacity(cap: isize) -> LruCache<K, V>`（`requires cap > 0`）、`len(self) -> isize`、`cap(self) -> isize`、`is_empty(self) -> bool`、`clear(mut self)`、`contains_key(self, k: K) -> bool`、`put(mut self, own k: K, own v: V) -> V?`、`remove(mut self, k: K) -> V?`、`peek` / `get`（`V: Clone`）及通用 `with_promoted<R>` / `modify_promoted<R>`（命中提升至队头；`peek` 只读不改访问序）。

---

## 5. Layer 3 宿主系统与格式化层接口规划概要（Wave 1B · 前置 `BG7`）

在补齐 `BG7`（`STD_PKG_ID` 专属宿主原语桥接）与 `P-06`/`P-09`/`P-23` 后推进，全部保留现行 Stage 1 最小签名以兼容既有回归测试：

1. **`std.fmt`**：`Formatter` 写入缓冲、`pub trait Format { pub fn fmt(self, mut f: Formatter) }`。
2. **`std.io`（`IO` 能力域）**：保留 `IoError`、`print`、`println`、`eprintln`、`read_line`；扩充 `eprint`、`pub trait Read`（`read(mut self, buf: mut []u8) -> isize ! IoError`、`read_exact(mut self, buf: mut []u8) -> void ! IoError`、`read_to_end`、`read_to_string`）、`pub trait Write`（`write(mut self, buf: []u8) -> isize ! IoError`、`write_all`、`flush`）、纯内存游标 `Cursor` 及缓冲器 `BufReader<R>` / `BufWriter<W>`。
3. **`std.fs`（`FileSystem` 能力域）**：保留 `FsError`、`exists`、`read_to_string`、`write_str`；扩充 `File`（`open`、`create`、`open_append` + 实现 `Read`/`Write`）、`read(path: str) -> Vec<u8> ! FsError`、`write(path: str, data: []u8) ! FsError`、`remove_file`、`create_dir`、`create_dir_all`、`remove_dir`、`rename`、`metadata(path: str) -> Metadata ! FsError`、`read_dir_names(path: str) -> Vec<String> ! FsError`。
4. **`std.net`（`Net` 能力域）**：纯值地址 `Ipv4Addr`、`Ipv6Addr`、`IpAddr`、`SocketAddr`（支持 `parse` 纯词法解析）；保留并扩充 `TcpStream`（`connect`、`connect_timeout`、`read`、`write`、`set_nodelay`、`peer_addr`、`close`）、新增 `TcpListener`（`bind`、`accept`、`local_addr`）与 `UdpSocket`（`bind`、`send_to`、`recv_from`）。
5. **`std.env`（`Env` 能力域）**：保留 `get_var`、`args`；扩充 `vars_to_vec() -> Vec<(String, String)>`、`current_dir() -> String ! IoError`、`temp_dir() -> String`、`home_dir() -> String?`（注：不在多线程下提供不安全的进程全局 `set_var`，对齐 Rust 2024 安全教训）。
6. **`std.process`（`Process` 能力域）**：保留 `ProcessError`、`exit`、`run_status`；扩充结构化 `Command` 构建器（`new(program: str)`、`arg`、`args`、`current_dir`、`env`、`output() -> Output ! ProcessError`、`status() -> ExitStatus ! ProcessError`；避免拼 shell 字符串导致命令注入）。
7. **`std.time`（时钟能力域）**：重导出 `Duration`；新增单调时钟 `Instant`（`now() -> Instant`、`elapsed(self) -> Duration`、`duration_since`、`checked_add`）与日历墙钟 `SystemTime`（`now() -> SystemTime`、`unix_timestamp_millis(self) -> i64`）。
