# P-37：面向标准库自举的内建底座（`library/builtin/`）补缺、可变切片别名冻结收口与 UTF-8 字节真值对齐提案

- **编号：** P-37
- **状态：** **待评审（`v1`，2026-12-02 初稿，含 9 组基线探针实测；等待独立评审与论证拍板）**
- **级别：** A 级内建真值源与 L0 安全边界补缺变更（一次性覆盖 [`builtin_gaps.md`](../../../ledger/builtin_gaps.md) `BG1`～`BG6` 全部标准库 Phase 1 前置缺口，并同批关闭 [`compiler.md`](../../../ledger/compiler.md) 挂账 [`D170`](../../../ledger/compiler.md#d170) 与起草实测新检出的 L0 健全性缺陷 [`D335`](../../../ledger/compiler.md#d335)、`jrt` 写回缺陷 [`D336`](../../../ledger/compiler.md#d336)）
- **来源：** 2026-12-01～12-02 标准库前置清障与内建真值清点（对接 [`P-36`](./stdlib_architecture_and_rust_parity_proposal.md) 与 [`2026-11-28_phase1_std_construction_plan.md`](../../../plan/2026-11-28_phase1_std_construction_plan.md) §2.2 `Phase 1.1`）
- **协同与承接关系：**
  - 作为 [`P-36`（标准库四层架构、Rust/C++ 平滑迁移总则与 `jenny query`）](./stdlib_architecture_and_rust_parity_proposal.md) 的前置底座配套提案（`BG7` 系统能力宿主桥接归入 Phase 2 独立提案，不入本案）；
  - 严格对齐 `P-17`（全语言尺寸/下标/计数统一有符号 `isize`）、`P-31`（`library/builtin/*.jni` 手改单一真值源与 `@builtin` 封闭 Schema）、`P-33`（`NonView` / `ArenaStorable` 自动标记）与 `P-35`（无品牌 Arena 胖指针）；
  - 收口 `D233`（`Q1 = A` 可变切片 `Origin` 可写性规则）遗留的跨绑定元素子借用冻结盲区（`D335`）。
- **拍板前：** 不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 阻塞纯 Jenny 标准库自举的六项底座缺口与两项新检出缺陷

在按 [`P-36`](./stdlib_architecture_and_rust_parity_proposal.md) 启动 `library/std/` Wave 1A（25 个纯计算与安全容器子单元）之前，对 `library/builtin/{vec, scalars, string, slots, arena}.jni`、`compiler/src/sema/builtin_sync.ts`、`compiler/src/verify/ownership_checker.ts` 与 `compiler/runtime/jrt.ts` 的逐行审计及基线探针实测表明，现行底座存在以下必须先行清零的阻塞点：

1. **序列原地交换死锁、可写切片出借摩擦与可变切片悬垂漏洞（`BG1` + 新登 `D335` + 新登 `D336`）**：
   - **同根双 `mut` 死锁**：`std.mem.swap(mut seq[i], mut seq[j])` 因同一调用两次可变借用根 `seq` 触发 `E0106`；而当 `T: UniqueMove`（如 `Vec<heap Task>`、`Vec<Vec<u8>>`）时，`val tmp = seq[i]` 触发 `E0211`，导致纯 Jenny 代码**无法在不搬空整个容器的前提下原地交换任意两个元素**（阻塞 `std.slice.{sort, reverse, rotate}`、`BinaryHeap` 与 `rand.shuffle`）；
   - **可写切片出借摩擦**：对 `var v: Vec<i64>` 直接写 `sort(mut v.as_slice())` 报 `E0106`（探针 `p1e`），虽可绕写 `sort(mut v[0..v.len()])`（探针 `p1h`）或两行 `var s = v.as_slice(); sort(mut s)`，但缺少直观对称的 `as_mut_slice(mut self) -> []T`；
   - **🔴 新检出 L0 健全性悬垂漏洞（[`D335`](../../../ledger/compiler.md#d335)，探针 `p1g` / `p1k`）**：`D233` 放行了经可变切片绑定 `var s: []T` 写入元素（`s[0] = rhs`）或 `f(mut s)`，但检查器仅校验了 `Origin(s)` 各根是否声明为 `var`/`mut`，**漏检了 `Origin(s)` 源根上是否存在其他活跃的元素子视图/借用冻结**！实测在零 `@safe`/`@unsafe` 下，先取 `val elem_view: []i64 = r[0].as_slice()`，再经 `var s = outer.as_slice(); replace_elem(mut s)` 覆写 `s[0]`，`jenny check` 零诊断放行，`jenny run` 当场触发 **`violation [STALE_REF]`**（原生 C99 后端下即 100% Use-After-Free）；
   - **🟡 新检出 `jrt` 定长数组切片写回丢失（[`D336`](../../../ledger/compiler.md#d336)，探针 `p1a` / `p1d`）**：`jrt.ts:3882`（`demote`）为 `[N]T.as_slice()` 与 `a[i..j]` 新建了脱钩快照 `Cell`，导致任何原地切片算法作用在 `[N]T` 上时修改全部静默丢失。
2. **字符串族缺只读 UTF-8 字节视图与字节构造，且 `jrt` 长度未按 UTF-8 字节计（`BG2` + `D170`）**：
   - `str`、`String`、`literal` 无 `as_bytes(self) -> []u8`、`byte_at(self, i: isize) -> u8`、`is_char_boundary(self, i: isize) -> bool`，纯 Jenny 无法实现 $O(1)$ 字节扫描并返回可用于 `s[idx..]` 的字节偏移 `isize?`；
   - `String` 无 `from_utf8(bytes: []u8) -> String ! StrError` 与 `from_utf8_lossy(bytes: []u8) -> String`，`char` 无 `len_utf8` / `encode_utf8` / `from_u32`；
   - 既有挂账 [`D170`](../../../ledger/compiler.md#d170)（`jrt` 中 `"éa".len()` 误返标量数 `2` 而非 UTF-8 字节数 `3`）若不同批修复，将直接违反 `s.as_bytes().len() == s.len()` 契约。
3. **`SlotBuf<T>` 缺定点写入、只读三分流下标与槽间置换（`BG3`）**：
   - `slots.jni` 仅有顺序找首个空槽的 `put` 和破坏性移出的 `take(mut self, idx)`，无定点写入 `set(mut self, idx: isize, own item: T) -> T?`、无只读下标 `sb[idx]`（探针 `p4` 报 `E0339`）、无含空槽 $O(1)$ 交换 `swap_slots`，直接阻塞开放寻址 `HashMap` / `HashSet` 与环形 `VecDeque`。
4. **标量位指令 / 安全绝对值、浮点 IEEE 754 数学原语与 Arena 子切片真值缺口（`BG4`、`BG5`、`BG6`）**：
   - 整数标量缺 `count_ones` / `leading_zeros` / `trailing_zeros` / `rotate_left` 等硬件单指令位原语及有符号防溢出 `checked_abs` / `wrapping_abs` / `saturating_abs` / `unsigned_abs`（`BG4`）；
   - `f32` / `f64` 缺 `abs` / `sqrt` / `floor` / `ceil` / `round` 及纯确定性初等超越函数（`BG5`）；
   - `arena str` / `arena []T` / `arena(mut) []T` 的区间切分在检查器与 `jrt` 中其实已实装通过（探针 `p2`），但 `arena.jni` 漏写了 `builtin_op(slice_range)` 真值声明，且 `Vec<T>` 缺批量切片追加 `extend_from_slice`（`BG6`）。

### 1.2 9 组基线探针实测汇总（存档于 [`docs/tests/2026-12-02_p37_builtin_probes/`](../../../tests/2026-12-02_p37_builtin_probes/README.md)）

| 探针文件 | 探针构造要点 | 现行 `check` | 现行 `run` | 揭示的精确事实 |
| :--- | :--- | :---: | :---: | :--- |
| `p1a_arr_slice_writeback.jn` | `var a: [2]i64 = [1, 2]; var s = a.as_slice(); write_slice(mut s)` | 0 诊断 | ❌ `fail` (`a[0] == 1`) | 检出 **`D336`**：`[N]T.as_slice()` 在 `jrt` 未共享底层 `Cell` |
| `p1d_arr_range_slice_writeback.jn` | `var a: [2]i64 = [1, 2]; write_slice(mut a[0..2])` | 0 诊断 | ❌ `fail` (`a[0] == 1`) | 同 **`D336`**：`[N]T` 区间切片同样未回写原数组 |
| `p1e_direct_mut_as_slice.jn` | `write_slice(mut v.as_slice())`（`v: Vec<i64>`） | ❌ `E0106` | — | 只读 `self` 方法 `as_slice()` 返回值不能直接作 `mut` 实参 |
| `p1h_direct_range_mut_slice.jn` | `write_slice(mut v[0..v.len()])`（`v: Vec<i64>`） | ✅ 0 诊断 | ✅ `1/1 pass` | `ownership_checker.ts:3531` 对区间切片已支持向可变根 `v` 回溯 |
| `p1i_range_mut_alias_rejected.jn` | 存活 `elem_view = outer[0].as_slice()` 下直调 `replace_elem(mut outer[0..1])` | ✅ 报 `E0202` | — | 直接在根 `outer` 上发起 `mut` 切片出借时，冻结拦截正常 |
| **`p1g_vec_slice_alias_uaf.jn`** | 存活 `elem_view = r[0].as_slice()` 下经 `var s = outer.as_slice()` 调 `replace_elem(mut s)` 覆写 `s[0]` | ❌ **0 诊断** | ❌ **`[STALE_REF]`** | 检出 **`D335`（`local` 根）**：经可变切片绑定中转漏检 `outer` 元素级冻结 |
| **`p1k_callee_rebind_uaf.jn`** | `fn(mut xs: []Vec<i64>)` 内取 `elem_view = xs[0].as_slice()` 后经 `var b = xs; b[0] = own empty` | ❌ **0 诊断** | ❌ **`[STALE_REF]`** | 检出 **`D335`（`in:xs` 根）**：函数内转存 `mut` 切片形参同样绕过 `xs` 冻结 |
| `p2_arena_subslice.jn` | `s[1..4]`（`arena str`）、`sl[1..3]`（`arena []i64`）、`m[1..3]`（`arena(mut) []i64`） | ✅ 0 诊断 | ✅ `1/1 pass` | `BG6` 前半在编译器与 `jrt` 已跑通，仅需补齐 `arena.jni` 与 `builtin_sync` Schema |
| `p3_utf8_d170.jn` & `p4_slotbuf_index.jn` | `"éa".len() == 3`；`sb[0]`（`SlotBuf<i64>`） | `p3` 过 / `p4` 报 `E0339` | `p3` `fail` (`2 != 3`) | 复现 `D170` 与 `BG3` 只读下标缺失 |

---

## 2. 核心设计取舍（A 心智负担 / B 形式化安全 / C 零成本）

1. **保 A（极低心智负担、全语言统一 `isize`、Rust 1:1 命名直通）**：
   - 不引入新切片类型（维持单一 `[]T` 视图类型 + `var`/`mut` 绑定承载写权限的既有设计），补齐 `Vec<T>.as_mut_slice(mut self) -> []T` 与 `[N]T.as_mut_slice(mut self) -> []T`，让 `sort(mut v.as_mut_slice())` 一行直通；
   - 所有新增位计数（`count_ones`、`leading_zeros` 等）、字符编码字节数（`len_utf8`）、槽位下标均统一采用有符号 **`isize`**——因为 Jenny 遵循“同符号无损拓宽”（`u32` 不隐式拓宽至 `isize` 且不可直接作下标），返回 `isize` 彻底消除 `table[mask.trailing_zeros().as<isize>()]` 的强制转换噪音。
2. **保 B（L0 内存安全与 UTF-8 编码不变式 100% 静态闭合）**：
   - **根治 `D335` 悬垂漏洞**：明确区分“仅共享顶层切片描述符（不重分配缓冲）”与“穿透元素边借用元素内部存储（`xs[i].as_slice()`、`UniqueMove` 借用绑定、`for` 遍历）”两类冻结，任何经可变切片 `s` 的元素覆写、`swap` 或 `mut` 出借均强制校验 `Origin(s)` 源根无活跃元素级冻结冲突（报 `E0202`）；
   - **死守 UTF-8 不变式（`core/01 §3`）**：`as_bytes(self) -> []u8` 仅提供**只读字节切片**（`Origin` 分别绑定 `selfPlace` / `selfIn` / `static`；若调用方尝试 `var b = s.as_bytes(); b[0] = 0xFF`，因 `String`/`str`/`literal` 内容非可变元素容器，由 `placeWriteError` 静态报 `E0106` 拦截），绝不暴露 `&mut [u8]` 破坏 UTF-8 合法性与 `String` 共享不可变性。
3. **C（零拷贝与单指令映射）**：
   - `Vec.swap`、`[]T.swap`、`[N]T.swap`、`SlotBuf.swap_slots` 均为 `drops = "none"` 的纯按位槽交换（零克隆、零析构、零堆分配）；
   - 标量位运算与浮点原语在 `jrt` 映射至确定性位算子 / `Math.*`，在阶段 4 C99 原生后端 1:1 下降为编译器内建指令（`__builtin_popcountll` / `__builtin_clzll` / `libm`）。

---

## 3. 完整蓝图设计与 L0 形式化规则（按 `BG1`～`BG6` 展开）

### 3.1 `BG1` + `D335` + `D336`：序列原地 `swap`、可写切片出借与别名冻结收口

#### 3.1.1 蓝图新增声明（`vec.jni` 与 `scalars.jni`）

```jenny_decl
// 1. library/builtin/vec.jni —— impl<T: NonView> Vec<T> 新增：
impl<T: NonView> Vec<T> {
  @builtin(method_meta, drops = "none")
  pub fn swap(mut self, i: isize, j: isize)
    requires 0 <= i && i < self.len() && 0 <= j && j < self.len()
    ensures self.len() == old(self.len())

  @builtin(builtin_fn, ret_view = "selfPlace", drops = "none")
  pub fn as_mut_slice(mut self) -> []T
    ensures result.len() == self.len()
}

// 2. library/builtin/scalars.jni —— impl<T> Slice<T> 与 impl<T, const N: isize> Array<T, N> 新增：
impl<T> Slice<T> {
  @builtin(method_meta, drops = "none")
  pub fn swap(mut self, i: isize, j: isize)
    requires 0 <= i && i < self.len() && 0 <= j && j < self.len()
    ensures self.len() == old(self.len())
}

impl<T, const N: isize> Array<T, N> {
  @builtin(method_meta, drops = "none")
  pub fn swap(mut self, i: isize, j: isize)
    requires 0 <= i && i < N && 0 <= j && j < N

  @builtin(builtin_fn, ret_view = "selfPlace", drops = "none")
  pub fn as_mut_slice(mut self) -> []T
    ensures result.len() == N
}
```

- **运行期语义**：
  - `swap(mut self, i, j)`：先校验 `0 <= i < len` 且 `0 <= j < len`（任一越界立即触发可恢复级故障 `INDEX_OUT_OF_BOUNDS`）；当 `i == j` 时为空操作；当 `i != j` 时按位互换两槽内容，**不运行 `T` 的析构或 `clone`**（`drops = "none"`），100% 满足 `core/02 §3.2` 完整性公理；
  - **`D336` 修复（`jrt.ts`）**：将定长数组 `[N]T`（`Rec`）的 `.as_slice()`、`as_mut_slice()` 与区间切片 `a[i..j]` 改造为共享元素槽引用（或底层统一 `Cell[]` 视图映射），确保经 `mut s: []T` 执行 `s[k] = rhs` 与 `s.swap(i, j)` 时实时修改原数组 `a` 的对应元素，且在含 `gc` / `NeedsDrop` 元素时保持根可达性与析构唯一性。

#### 3.1.2 `D335` 形式化安全收口规则（`core/03 §3.2` + `ownership_checker.ts`）

1. **可变切片写入禁止穿透不可变内容宿主（防 `as_bytes` 被强写）**：
   - `checkOriginWritable(b)` 要求 `Origin(b)` 中每个根不仅绑定自身可变（`var` / `mut`），且该根对应的底层序列**必须是元素可原地覆写的序列宿主**（`Vec<T>`、`[N]T`、`[]T` 形参，或可写 `arena(mut) []T` 守卫）；
   - 若 `Origin(b)` 含 `Static`（如 `literal.as_bytes()`）或根类型为不可变字节串 `String` / `str`（如 `var s: String = ...; var b: []u8 = s.as_bytes(); b[0] = 0`），`checkOriginWritable` 一律拒绝并报 **`E0106_READONLY_PARAM_MUTATION`**，从静态类型层锁死 `String`/`str`/`literal` 的 UTF-8 只读不变式！
2. **可变切片元素变更/出借的源根元素级冻结检查（根治 `D335` `p1g` / `p1k`，兼容 `D233` `H03`）**：
   - **区分两类视图依赖**：
     - **纯顶层切片转手**（`val b = s`、`val c = s[i..j]`、`s.slice(...)`，未穿过元素下标 `s[k]`）：仅依赖顶层连续缓冲区首址与长度不变（`s[i] = rhs` 与 `s.swap(i, j)` 不重分配顶层缓冲，故不使顶层切片描述符本身变成野指针；仍照常冻结宿主的扩容/缩容/整值重赋/销毁操作如 `outer.push`、`outer.clear`、`drop outer`）；
     - **元素内部借用（Element-Interior Freeze）**：凡穿过序列下标 `seq[k]` 派生的子视图（如 `r[0].as_slice()`、`xs[0].as_str()`）、`UniqueMove` 元素借用绑定（`val item = r[0]`）、`for` 元素遍历（`for x in r`）或元素级栈 `dyn` 擦除，均在其 `Origin` 源根（含 `local:outer`、`place:p` 与 `in:xs`）上登记**元素级冻结（`elemFrozen`）**。
   - **拦截判据**：当对任意可变切片 `s: []T` 执行元素覆写 `s[i] = rhs`、`mut self` 方法（`s.swap(...)`）或作为 `mut` 实参出借 `f(mut s)` 时，检查器遍历 `Origin(s)` 的全部源根 $r$：若 $r$ 当前存在任何活跃的 `elemFrozen` 借用或活跃 `MutBorrowed` 预订，立即静态报 **`E0202_VIEW_INVALIDATION`**！
   - **推演验证**：
     - `p1g`（`local:outer` 上有活跃 `elem_view = r[0].as_slice()`）→ `replace_elem(mut s)` 命中 `outer` 的 `elemFrozen` → **报 `E0202` 拦截**；
     - `p1k`（`in:xs` 上有活跃 `elem_view = xs[0].as_slice()`）→ `b[0] = own empty` 命中 `in:xs` 的 `elemFrozen` → **报 `E0202` 拦截**；
     - `D233 H03`（`mut xs: []i64` 经 `var a = xs; var b = a; b[0] = 9; var c = b[1..3]; c[1] = 40`）→ `a`、`b`、`c` 均为纯顶层切片转手，无 `elemFrozen` → **0 诊断通过**！
3. **`mut v.as_mut_slice()` 调用点直传支持**：
   - 在 `ownership_checker.ts` `placeWriteError` 中将内建 `v.as_mut_slice()`（接收者 `v` 为可变 `Vec<T>` 或 `[N]T`）纳入与区间切片 `mut v[0..n]` 同等的可变位置回溯白名单，使 `sort(mut v.as_mut_slice())` 直接对 `v` 建立调用期 `MutBorrowed` 独占锁，无需拆成两行临时变量。

---

### 3.2 `BG2` + `D170`：字符串族只读 UTF-8 字节视图、字节构造与 `char` 编解码原语

#### 3.2.1 `builtin_sync` 封闭 Schema 最小扩充（1 处）

现行 `rd_parser.ts:1823` 已允许 `@builtin(builtin_op)` 使用 `ret_view = "static"`（用于 `literal[i..j]`），但 `rd_parser.ts:1804` 与 `builtin_sync.ts:104` 对 `@builtin(builtin_fn)` 仅开放了 `"selfIn" | "selfPlace"`。本提案将 `"static"` 同步放开至 `@builtin(builtin_fn, ret_view = "static")`，使 `literal.as_bytes(self) -> []u8` 精确表达返回静态只读字节切片（$\text{Origin} = \{\texttt{Static}\}$）。

#### 3.2.2 蓝图新增声明（`string.jni` 与 `scalars.jni`）

```jenny_decl
// 1. library/builtin/string.jni —— StrError 增补 InvalidUtf8 变体：
@builtin(builtin_error, type_key = "builtin.StrError")
pub error StrError {
  InvalidUtf8 = "byte sequence is not valid UTF-8",
  InvalidUtf8Boundary = "byte range does not land on UTF-8 char boundary",
  OutOfBounds = "byte slice range out of bounds",
  DynamicLiteralPoolDisabled = "dynamic literal pool is not enabled",
}

// 2. library/builtin/string.jni —— String / str / literal 新增方法：
impl String {
  pub fn from_utf8(bytes: []u8) -> String ! StrError
    ensures result.len() == bytes.len()
  pub fn from_utf8_lossy(bytes: []u8) -> String
    ensures result.len() >= 0
  @builtin(builtin_fn, ret_view = "selfPlace")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool
}

impl str {
  @builtin(builtin_fn, ret_view = "selfIn")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool
}

impl literal {
  @builtin(builtin_fn, ret_view = "static")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool
}

// 3. library/builtin/scalars.jni —— impl char 新增方法：
impl char {
  pub fn from_u32(v: u32) -> char?
  pub fn len_utf8(self) -> isize
    ensures 1 <= result && result <= 4
  pub fn encode_utf8(self, mut dst: []u8) -> isize
    requires dst.len() >= self.len_utf8()
    ensures result == self.len_utf8()
}
```

- **精确语义与故障约定**：
  1. **`as_bytes(self) -> []u8`**：零分配返回底层 UTF-8 字节视图，按 §3.1.2 第 1 条静态禁止任何经该切片的元素写入（报 `E0106`）；对临时 `String` 调用 `mk_string().as_bytes()` 返回或驻留时，按 `ret_view = "selfPlace"` 自动被 `E0207` 拦截；
  2. **`byte_at(self, i: isize) -> u8`**：$O(1)$ 读取第 `i` 个 UTF-8 字节；`i < 0 || i >= self.len()` 触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**（注意：不恢复 `s[i]` 运算符，遵守 `core/01 §3` `P-31 #5A` 禁令，显式命名 `byte_at` 零“字符还是字节”歧义）；
  3. **`is_char_boundary(self, i: isize) -> bool`**：全函数，永不故障——`i < 0 || i > self.len()` 返回 `false`；`i == 0 || i == self.len()` 返回 `true`；`0 < i < self.len()` 当且仅当第 `i` 字节不是 UTF-8 续字节（`(b & 0xC0) != 0x80`）时返回 `true`；
  4. **`String.from_utf8` / `from_utf8_lossy`**：按 RFC 3629 严格校验 UTF-8（拒绝超长编码、代理项 `0xD800..=0xDFFF` 与 `> 0x10FFFF`），合法时拷贝构造 `String`（同时按 `core/01 §3` 算出 `is_ascii` 位），非法时 `from_utf8` 返回 `err(StrError.InvalidUtf8)`，`from_utf8_lossy` 按 WHATWG / Rust 标准最大合法前缀规则替换为 `U+FFFD`（`"\u{FFFD}"`）；
  5. **`char.from_u32` / `len_utf8` / `encode_utf8`**：`from_u32` 在 `0x0000..=0xD7FF` 或 `0xE000..=0x10FFFF` 返回 `char`，否则返回 `null`；`encode_utf8` 若 `dst.len() < self.len_utf8()` 触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**，否则写入 `1..=4` 个 UTF-8 字节并返回写入字节数；
  6. **同步关闭 `D170`**：将 `jrt.ts` 中字符串 `len()`、`slice(start, len)`、`sub_string(start, len)` 与 `s[i..j]` 全面切换至 UTF-8 字节偏移模型；`s[i..j]` 端点越界或非 UTF-8 码点边界时，严格按现行 `core/01 §3`（`P-31 #15A`）与 `string.jni` 已登记属性触发 **`INDEX_OUT_OF_BOUNDS`**（无需新增故障码）。

---

### 3.3 `BG3`：`SlotBuf<T>` 定点槽位写入、只读三分流下标与槽间交换

```jenny_decl
// library/builtin/slots.jni —— impl<T: NonView> SlotBuf<T> 新增：
impl<T: NonView> SlotBuf<T> {
  @builtin(method_meta, drops = "none")
  pub fn set(mut self, idx: isize, own item: T) -> T?
    requires 0 <= idx && idx < self.cap()
    ensures self.len() <= self.cap()

  @builtin(method_meta, drops = "none")
  pub fn swap_slots(mut self, i: isize, j: isize)
    requires 0 <= i && i < self.cap() && 0 <= j && j < self.cap()
    ensures self.len() == old(self.len())

  @builtin(method_meta, drops = "T")
  pub fn clear(mut self)
    ensures self.len() == 0

  @builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn (self, i: isize) -> T
}
```

- **精确语义与 L0 守恒推演**：
  1. **`set(mut self, idx: isize, own item: T) -> T?`（`drops = "none"`）**：
     - 若 `idx < 0 || idx >= self.cap()`，触发可恢复级故障 `INDEX_OUT_OF_BOUNDS`（`item` 随栈展开正常析构一次，容器完好未动）；
     - 若槽位 `idx` 原先为空：将 `item` 移入槽位 `idx`，`self.len` 加 1，返回 `null`；
     - 若槽位 `idx` 原先已占用：按位取出旧值 `old_val`、将 `item` 写入槽位 `idx`（`self.len` 不变），返回 `old_val`（`T?`），由调用方决定持有或丢弃析构——因此 `set` 自身不隐式析构 `T`（`drops = "none"`），且完美支持 `HashMap.insert(k, v) -> V?` 返回被替换旧值！
  2. **只读下标 `sb[i]`（`index_place`, `elem_mode = "trifurcate"`）**：
     - 静态类型与所有权规则与 `Vec<T>[i]` 完全同构（`core/01 §2` 三分流 + `core/03 §2` 位置规则）：当 `T: UniqueMove`（如 `HashMap` 桶元素 `Entry<K, V>`）时，`self.slots[idx].key` 作位置只读借用字段而**不复制/不移出** `Entry`，绑定 `val e = self.slots[idx]` 则产生锁定宿主 `self` 的借用绑定；
     - 运行期校验 `0 <= i < self.cap() && self.is_occupied(i)`：越界**或读取未占用空槽**均触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**（调用方在探测循环中先判 `if self.slots.is_occupied(i)` 再读 `self.slots[i]`，零空洞泄漏！注意：**不**为 `SlotBuf<T>` 开放 `sb[i] = v` 的 `index_mut_place`，强制所有定点写入走显式 `sb.set(i, own v)`，使空槽/满槽状态转移与 `len` 维护只有单一路径）。
  3. **`swap_slots(mut self, i: isize, j: isize)`（`drops = "none"`）与 `clear(mut self)`（`drops = "T"`）**：
     - `swap_slots` 支持两槽为“满-满”、“满-空”或“空-空”任意组合的 $O(1)$ 原位互换（含占用标志一并互换，`len` 恒定，零析构），使 Robin-Hood 哈希探测置换与紧凑搬移无需先 `take` 再 `set`；
     - `clear` 先将所有已占用槽摘除并置 `len = 0`，再按序析构原占用元素（遵守 `core/02 §3.2` 完整性公理第 2 条）。

---

### 3.4 `BG4`：整数标量位操作原语与有符号安全绝对值（`scalars.jni`）

遵循全语言 `isize` 铁律，为 8 个定宽整数（`i8`、`i16`、`i32`、`i64`、`u8`、`u16`、`u32`、`u64`，并经 `@builtin(target_alias)` 自动覆盖 `isize`、`usize`）统一补充位操作，并为 4 个有符号定宽整数（及 `isize`）补充四件套绝对值方法：

```jenny_decl
// 1. 全体整数标量（以 i64 为例，i8/i16/i32/u8/u16/u32/u64 同构）：
impl i64 {
  pub fn count_ones(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn count_zeros(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn leading_zeros(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn trailing_zeros(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn leading_ones(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn trailing_ones(self) -> isize
    ensures 0 <= result && result <= 64
  pub fn rotate_left(self, n: isize) -> i64
    requires n >= 0
  pub fn rotate_right(self, n: isize) -> i64
    requires n >= 0
}

// 2. 有符号整数专属安全绝对值（i8->u8, i16->u16, i32->u32, i64->u64；isize 自动映射 usize）：
impl i64 {
  pub fn checked_abs(self) -> i64?
  pub fn wrapping_abs(self) -> i64
  pub fn saturating_abs(self) -> i64
  pub fn unsigned_abs(self) -> u64
}
```

- **边界语义**：
  - 位计数一律按该定宽类型的无符号位模式（$W \in \{8, 16, 32, 64\}$ 位）统计：如 `(-1.as<i8>()).count_ones() == 8`、`0.as<u8>().leading_zeros() == 8`；
  - `rotate_left(self, n: isize)` / `rotate_right(self, n: isize)`：`n < 0` 按统一尺寸/位移前置契约触发可恢复级故障 **`BAD_LENGTH`**（对齐 `G-37` / `D278`），`n >= 0` 按 `n % W` 无符号位模式循环移位（零算术符号位污染）；
  - 当 `self == Self.MIN` 时：`checked_abs` 返回 `null`；`wrapping_abs` 回绕返回 `Self.MIN`；`saturating_abs` 饱和返回 `Self.MAX`；`unsigned_abs` 无损返回 $2^{W-1}$（如 `i64.MIN.unsigned_abs() == 9223372036854775808`），彻底消除 `std.math` 与 `std.str` 整数格式化中的 `MIN` 溢出陷阱。

---

### 3.5 `BG5`：浮点标量 `f32` / `f64` 纯确定性 IEEE 754 数学原语（`scalars.jni`）

为 `f32` 与 `f64` 直接补齐纯计算（$\varepsilon = \emptyset$）IEEE 754 基础指令与初等超越函数（`std.math` 在模块层提供数学常量及自由函数重导出）：

```jenny_decl
// library/builtin/scalars.jni —— impl f64（impl f32 将 f64 替换为 f32 同构）：
impl f64 {
  pub fn is_sign_positive(self) -> bool
  pub fn is_sign_negative(self) -> bool
  pub fn abs(self) -> f64
  pub fn copysign(self, sign: f64) -> f64
  pub fn min(self, other: f64) -> f64
  pub fn max(self, other: f64) -> f64
  pub fn clamp(self, min_val: f64, max_val: f64) -> f64
    requires min_val <= max_val
  pub fn floor(self) -> f64
  pub fn ceil(self) -> f64
  pub fn trunc(self) -> f64
  pub fn round(self) -> f64
  pub fn fract(self) -> f64
  pub fn sqrt(self) -> f64
  pub fn cbrt(self) -> f64
  pub fn hypot(self, other: f64) -> f64
  pub fn exp(self) -> f64
  pub fn exp2(self) -> f64
  pub fn ln(self) -> f64
  pub fn log2(self) -> f64
  pub fn log10(self) -> f64
  pub fn powf(self, n: f64) -> f64
  pub fn powi(self, n: i32) -> f64
  pub fn sin(self) -> f64
  pub fn cos(self) -> f64
  pub fn tan(self) -> f64
  pub fn asin(self) -> f64
  pub fn acos(self) -> f64
  pub fn atan(self) -> f64
  pub fn atan2(self, other: f64) -> f64
}
```

- **IEEE 754 边界约定**：
  - `min` / `max` 对标 IEEE 754-2008 `minNum` / `maxNum` 与 Rust `f64::min` / `f64::max`：若一侧为 `NaN`、另一侧为非 `NaN`，返回非 `NaN` 侧；`-0.0.min(0.0)` 返回 `-0.0`，`-0.0.max(0.0)` 返回 `0.0`；
  - `round` 对标 Rust `f64::round` / C `round()`（半值远离零舍入 `roundTiesToAway`：`(2.5).round() == 3.0`，`(-2.5).round() == -3.0`，注意与 JS `Math.round(-2.5) === -2` 不同，`jrt.ts` 必须显式按 `Math.sign(x) * Math.round(Math.abs(x))` 精确实现并保留 `-0.0` 符号位！）；
  - `fract(self)` 定义为 `self - self.trunc()`；`f32` 所有运算在 `jrt` 中经 `Math.fround` 收口至单精度 IEEE 754 binary32。

---

### 3.6 `BG6`：`arena.jni` 区间切分真值回填与 `Vec.extend_from_slice`

#### 3.6.1 `builtin_sync` 封闭 Schema 最小扩充（第 2 处）

如探针 `p2_arena_subslice.jn` 实测所示，检查器与 `jrt` 均已实现 `arena str`、`arena []T`、`arena(mut) []T` 的区间切分（返回同代际非视图胖指针 `arena str` / `arena []T` / `arena(mut) []T`，`IsView = false`）。为在 `arena.jni` 中将其纳入 `P-31` 单一真值源，在 `rd_parser.ts:1823` 与 `builtin_sync.ts:1752` 中允许 `@builtin(builtin_op, op = "slice_range")` 取 **`ret_view = "none"`**（专用于 `ref_ctor` 非视图胖指针子区间切分）。

#### 3.6.2 蓝图新增声明（`arena.jni` 与 `vec.jni`）

```jenny_decl
// 1. library/builtin/arena.jni —— ArenaStr / ArenaSlice<T> / ArenaMutSlice<T> 补齐 slice_range：
impl ArenaStr {
  @builtin(builtin_op, op = "slice_range", ret_view = "none", fault = "INDEX_OUT_OF_BOUNDS", utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS")
  pub fn <R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> arena str
}

impl<T> ArenaSlice<T> {
  @builtin(builtin_op, op = "slice_range", ret_view = "none", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn <R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> arena []T
}

impl<T> ArenaMutSlice<T> {
  @builtin(builtin_op, op = "slice_range", ret_view = "none", fault = "INDEX_OUT_OF_BOUNDS")
  pub fn <R: Range<isize> | RangeInclusive<isize>>(self, r: R) -> arena(mut) []T
}

// 2. library/builtin/vec.jni —— 条件 impl 新增批量切片追加：
impl<T: NonView + Clone> Vec<T> {
  @builtin(method_meta, drops = "none")
  pub fn extend_from_slice(mut self, src: []T)
    ensures self.len() == old(self.len()) + src.len()
}
```

- **所有权与重入安全**：
  - `v.extend_from_slice(v.as_slice())`（试图把自身切片追加给自身）：按 `core/02 §2.1` 求值即进入规则，`mut self` 先登记只读预订，随后 `v.as_slice()` 只读借用虽不与只读预订冲突，但在入口激活阶段 `mut self` 升级为 `MutBorrowed` 时命中同调用中 `src` 的活跃 `Origin(src) = {v}`，被静态报 **`E0106` / `E0202`** 拦截，彻底杜绝扩容后自拷贝悬垂！

---

## 4. 正反例实测对照表（现状 vs 提案落地后）

| 编号 | 用例代码摘要 | 现行状态（基线实测） | 本提案落地后预期行为 |
| :-: | :--- | :--- | :--- |
| **C-01** | `var v: Vec<heap Node> = ...; v.swap(0, 1)` | ❌ `check` 报 `E0339`（无 `swap`） | ✅ `check` 与 `jrt` 通过（`drops = "none"` 原地槽互换，零析构） |
| **C-02** | `var a: [3]i64 = [3, 1, 2]; sort(mut a.as_mut_slice()); assert(a[0] == 1)` | ❌ 无 `as_mut_slice`；且 `a.as_slice()` 在 `jrt` 不回写（`D336`，探针 `p1a`） | ✅ `check` 与 `jrt` 通过，`a` 原地变为 `[1, 2, 3]` |
| **C-03** | `val elem: []i64 = r[0].as_slice(); var s = outer.as_slice(); replace_elem(mut s)` | ❌ **健全性漏洞 `D335`**（探针 `p1g`：`check` 0 诊断，`run` 报 `[STALE_REF]`） | ✅ `check` 静态拒绝，报 **`E0202_VIEW_INVALIDATION`**（`outer` 存在活跃元素子视图 `elem`） |
| **C-04** | `var s = String.from_str("hi"); var b: []u8 = s.as_bytes(); b[0] = 65` | ❌ 无 `as_bytes` | ✅ `as_bytes` 只读合法；`b[0] = 65` 被静态报 **`E0106`** 拦截，守死 UTF-8 不变式 |
| **C-05** | `val s = "éa"; assert(s.len() == 3 && s.as_bytes()[0] == 0xC3)` | ❌ `jrt` 中 `s.len()` 得 `2`（`D170`，探针 `p3`） | ✅ `check` 与 `jrt` 通过；`"éa"[0..1]` 触发故障 `INDEX_OUT_OF_BOUNDS` |
| **C-06** | `var sb: SlotBuf<heap K> = SlotBuf.new(8); val old = sb.set(3, own k1); inspect(sb[3])` | ❌ 无 `set`，`sb[3]` 报 `E0339`（探针 `p4`） | ✅ `check` 与 `jrt` 通过；读空槽 `sb[2]` 触发可恢复故障 `INDEX_OUT_OF_BOUNDS` |
| **C-07** | `assert(i64.MIN.checked_abs() == null && i64.MIN.unsigned_abs() == 9223372036854775808)` | ❌ `check` 报 `E0339` | ✅ `check` 与 `jrt` 通过 |
| **C-08** | `assert((-2.5).round() == -3.0 && (0.0 / 0.0).min(1.0) == 1.0)` | ❌ `check` 报 `E0339` | ✅ `check` 与 `jrt` 通过（严格遵守 `roundTiesToAway` 与 IEEE 754 `minNum`） |
| **C-09** | `var v: Vec<u8> = Vec.new(); v.extend_from_slice("abc".as_bytes())` | ❌ 无 `extend_from_slice` / `as_bytes` | ✅ `check` 与 `jrt` 通过；若写 `v.extend_from_slice(v.as_slice())` 静态报 `E0106`/`E0202` |

---

## 5. 落地触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **规范卷** | [`core/01_types.md`](../core/01_types.md) §1.3 / §2 / §3<br>[`core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3.2<br>[`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) §2–§4<br>[`next/09_attributes_registry.md`](../next/09_attributes_registry.md)<br>[`next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 1. 在 `core/01` 补记整数位操作/安全绝对值、浮点数学原语、`char` UTF-8 编解码与字符串 `as_bytes`/`from_utf8`；<br>2. 在 `core/03 §3.2` 补记可变切片元素变更对 `Origin` 源根的元素级冻结规则（`D335`）；<br>3. 在 `surface/03` 同步 `Vec`/`SlotBuf`/`String` 新增方法，在 `next/09` 更新 `@builtin` 的 `ret_view = "static" \| "none"` 枚举；<br>4. 经 `builtin-sync` 自动重生成 `next/10` 汇总表。 |
| **内建真值源** | `library/builtin/{string, scalars, slots, vec, arena}.jni` | 手改补入 §3.1～§3.6 声明与 Markdown 方法文档表行，运行 `node compiler/src/jenny.ts builtin-sync`。 |
| **编译器前端与检查器** | `compiler/src/frontend/rd_parser.ts` (`validateBuiltinAttrSchema`)<br>`compiler/src/sema/builtin_sync.ts` & `builtins*.gen.ts`<br>`compiler/src/core/builtin_precond_hosts.ts`<br>`compiler/src/verify/ownership_checker.ts` | 1. 放开 `builtin_fn` `ret_view = "static"` 与 `builtin_op(slice_range)` `ret_view = "none"`；<br>2. 在 `ownership_checker.ts` 收口 `D335`（`elemFrozen` 源根校验 + 禁写非可变元素宿主 + `mut v.as_mut_slice()` 位置回溯）；<br>3. 核验条件 `impl<T: NonView + Clone> Vec<T>` 中 `extend_from_slice` 在 `builtin_sync` 的约束导出。 |
| **参考执行与测试** | `compiler/runtime/jrt.ts`<br>`compiler/tests/spec_corpus/`<br>`compiler/tests/runtime/` | 1. 实现 `BG1`～`BG6` 全部内建方法运行期语义；<br>2. 修复并关闭 `D170`（UTF-8 字节模型）与 `D336`（`[N]T` 切片共享 `Cell` 写回）；<br>3. 将探针 `p1a`/`p1d`/`p1g`/`p1k`/`p3`/`p4` 全部转化为常驻规范语料与执行单测。 |

---

## 6. 三切片正交实施拆分（对齐 `Phase 1.1-G2`，可与 Wave 2 收尾并行）

为控制每单改动半径并严格执行独立验收，拍板后拆分为 **3 张边界互不重叠的实施单**：

1. **`Builtin-Prep-1`（`BG4` + `BG5` + `BG6` 后半：标量位指令/浮点数学与 `Vec.extend_from_slice`）**：
   - 范围：`scalars.jni`（整数位操作 + 有符号安全 `abs` + `f32`/`f64` IEEE 754 数学原语）、`vec.jni`（条件 `impl<T: NonView + Clone> Vec<T>` 新增 `extend_from_slice`）及对应 `builtin-sync`、`jrt.ts` 实现；
   - 关闭台账：`BG4`、`BG5`、`BG6` 后半（率先解锁 `Orch-Std-4` Pilot 与 Batch 1A-1 `cmp`/`math`、`hash`）。
2. **`Builtin-Prep-2`（`BG2` + `D170`：字符串 UTF-8 字节真值与 `char` 编解码）**：
   - 范围：`string.jni`、`scalars.jni`（仅 `char`）、`rd_parser.ts`/`builtin_sync.ts`（`builtin_fn` `ret_view = "static"`）、`ownership_checker.ts`（禁经 `as_bytes` 写不可变串宿主）、`jrt.ts`（UTF-8 字节长度/码点边界 `INDEX_OUT_OF_BOUNDS` + `as_bytes`/`byte_at`/`is_char_boundary`/`from_utf8`/`from_utf8_lossy`/`char.*`）及存量非 ASCII 语料核对；
   - 关闭台账：`BG2`、`D170`（解锁 Batch 1A-3 `str`、`path`、Batch 1A-5 `codec`）。
3. **`Builtin-Prep-3`（`BG1` + `BG3` + `BG6` 前半 + `D335` + `D336` + 联动 `BI1`：序列 `swap`、可写切片健全性收口、`[N]T` 写回、`SlotBuf` 补齐与 Arena 子切片登记）**：
   - 范围：`vec.jni`（`swap`/`as_mut_slice`）、`scalars.jni`（`Slice.swap`/`Array.swap`/`Array.as_mut_slice`）、`slots.jni`（`set`/`swap_slots`/`clear`/`index_place`）、`arena.jni`（`slice_range` `ret_view = "none"` 真值回填）、`ownership_checker.ts`（根治 `D335` `elemFrozen` + `mut v.as_mut_slice()`）、`jrt.ts`（根治 `D336` `[N]T` 共享单元 + `swap`/`SlotBuf` 实现），并同单落地 `P-36` `BI1` 裁定（如 `member_access.ts` `P4b` 内建宿主 Trait 默认方法查找）；
   - 关闭台账：`BG1`、`BG3`、`BG6` 前半、`D335`、`D336`（及 `BI1` 编译器侧配套；解锁 Batch 1A-2 `slice`、`rand`、Batch 1A-6 `collections`）。

---

## 7. 回测反查（对齐 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

- 触及内建蓝图、下标边界与 UTF-8 编码不变式（`core/01 §1–§3`, `next/10`）：回测公理 **`A1`、`A4`、`A8`、`A12`**，必跑套件 **`E9`、`E14`、`E16`、`E25`、`E26`**；
- 触及可变切片冻结与视图溯源（`core/02 §3.1/§3.5`, `core/03 §2/§3.2`）：回测公理 **`A3`、`A4`、`A5`、`A6`、`A12`**，必跑套件 **`E14`、`E16`（`E0106`/`E0202`/`E0207`）、`E27`、`E28`、`E32`、`E33`**，并复跑 `D233` 留出探针集（`H01`～`H21`）；
- 触及内建类型登记与谓词同步：必跑 **`builtin-check`** 与 **`E42`**（`formal_check.ts`）。

---

## 8. 待评审与待裁定项汇总（一次列清，每项附推荐建议）

| 编号 | 待裁定议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`P37-Q1`** | **可写切片出借形态与 `D335` 冻结收口方案（`BG1` + `D335`）** | **推荐采纳 §3.1**：① 为 `Vec<T>` 与 `[N]T` 新增 `as_mut_slice(mut self) -> []T` 并支持 `f(mut v.as_mut_slice())` 直传（保持单一切片类型 `[]T` 不分裂）；② 按 §3.1.2 落地 `elemFrozen` 源根检查根治 `D335`（拦截 `p1g`/`p1k` 报 `E0202`，同时保活 `D233 H03` 纯切片两跳转存）；③ 修复 `D336` `[N]T` 切片共享单元回写。 |
| **`P37-Q2`** | **字符串单字节读取与 UTF-8 字节构造边界（`BG2` + `D170`）** | **推荐采纳 §3.2**：① 新增只读 `as_bytes(self) -> []u8`、`byte_at(self, i: isize) -> u8`（维持 `core/01 §3` 不开放 `s[i]` 算符，显式写 `byte_at` 消除字符/字节歧义）与 `is_char_boundary(self, i: isize) -> bool`；② 新增 `StrError.InvalidUtf8`、`String.from_utf8`、`String.from_utf8_lossy` 及 `char.{from_u32, len_utf8, encode_utf8}`；③ 同批关闭 `D170`（`s[i..j]` 非码点边界维持既有 `INDEX_OUT_OF_BOUNDS` 故障）。 |
| **`P37-Q3`** | **`SlotBuf<T>` 读写分工边界（`BG3`）** | **推荐采纳 §3.3**：补齐 `set(mut self, idx: isize, own item: T) -> T?`（返回被替换旧值，不隐式析构）、`swap_slots`、`clear` 与只读三分流下标 `sb[i]`（越界或读空槽报 `INDEX_OUT_OF_BOUNDS`）；**不开放** `sb[i] = v`（`index_mut_place`），使占用计数维护收敛于 `put`/`set`/`take`/`clear`。 |
| **`P37-Q4`** | **整数位操作计数/旋转参数类型与负旋转量处置（`BG4`）** | **推荐采纳 §3.4**：① `count_ones` / `leading_zeros` 等 6 个位计数方法统一返回 `isize`（免除后续作下标或算术时的 `.as<isize>()` 强转）；② `rotate_left` / `rotate_right` 形参亦取 `n: isize`，负值 `n < 0` 按 `requires n >= 0` 触发 `BAD_LENGTH`（备选：允许负值按位宽取模等价反向旋转；推荐 `requires n >= 0` 防算术失误静默吞错）；③ 有符号整数配齐 `checked_abs` / `wrapping_abs` / `saturating_abs` / `unsigned_abs`。 |
| **`P37-Q5`** | **浮点初等超越函数挂载位置（`BG5`）** | (a) **推荐采纳 §3.5**：将 IEEE 754 确定性数学方法（`abs`/`sqrt`/`round` 及 `sin`/`cos`/`exp`/`ln`/`powf`/`atan2` 等）直接挂在 `f32` / `f64` 内建方法上（对标 Rust `x.sqrt()` / `x.sin()`），并由 `std.math` 提供常量与模块函数转发；或 (b) `scalars.jni` 仅挂硬件取整/`abs`/`sqrt`，三角与指对数仅作为 `std.math` 模块函数提供。推荐 **(a)** 以对齐 Rust 点调用先验且零额外宿主效果成本。 |
| **`P37-Q6`** | **`arena.jni` 非视图子区间切片 Schema 与 `Vec.extend_from_slice`（`BG6`）** | **推荐采纳 §3.6**：在 `@builtin(builtin_op, op = "slice_range")` 中增加 `ret_view = "none"` 以在 `arena.jni` 忠实登记现行已工作的 `ArenaStr` / `ArenaSlice<T>` / `ArenaMutSlice<T>` 区间切片，并在 `vec.jni` 新增 `impl<T: NonView + Clone> Vec<T> { pub fn extend_from_slice(mut self, src: []T) }`。 |
