# P-37：面向标准库自举的内建底座（`library/builtin/`）补缺、可变切片别名冻结收口与 UTF-8 字节真值对齐提案

- **编号：** P-37
> **状态（2026-12-04 归档核对）**：**全案已落地并验收**：`Builtin-Prep-1`～`3` 均已验收合入（末片[验收报告](../../../../tests/2026-12-03_builtin_prep_3_acceptance_rework.md)）。下面各行是此前的状态记录。
> **状态（2026-12-03 实施完成）**：全部切片（`Builtin-Prep-1` / `Builtin-Prep-2` / `Builtin-Prep-3`）已落地，实施单 `T-20261202-builtin-prep-3` 自检通过，待独立验收。 → **已验收（报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**
- **状态：** **已拍板（`v2` + [附录 D](#附录-d用户拍板结论2026-12-02)，2026-12-02：初审见[附录 A](#附录-a独立红队评审报告2026-12-02)，修订对账见[附录 B](#附录-bv2-修订逐项对账表2026-12-02)，定点复核见[附录 C](#附录-c独立红队-v2-定点复核结论2026-12-02)；`P37-Q1`～`Q9` 全部拍板定案，待按 `Builtin-Prep-1`～`3` 分步落地）**
- **级别：** A 级内建真值源与 L0 安全边界补缺变更（一次性覆盖 [`builtin_gaps.md`](../../../../ledger/builtin_gaps.md) `BG1`～`BG6` 全部标准库 Phase 1 前置缺口，并同批关闭 [`compiler.md`](../../../../ledger/compiler.md) 挂账 [`D170`](../../../../ledger/compiler.md#d170) 及实测检出的 L0 健全性缺陷 [`D335`](../../../../ledger/compiler.md#d335)、[`D337`](../../../../ledger/compiler.md#d337)、[`D338`](../../../../ledger/compiler.md#d338) 与 `jrt` 写回缺陷 [`D336`](../../../../ledger/compiler.md#d336)）
- **来源：** 2026-12-01～12-02 标准库前置清障与内建真值清点（对接 [`P-36`](../../../specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) 与 [`2026-11-28_phase1_std_construction_plan.md`](../../../../plan/2026-11-28_phase1_std_construction_plan.md) §3.2 `Phase 1.1`）
- **协同与承接关系：**
  - 作为 [`P-36`（标准库四层架构、Rust/C++ 平滑迁移总则与 `jenny query`）](../../../specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) 的前置底座配套提案（`BG7` 系统能力宿主桥接归入 Phase 2 独立提案，不入本案）；
  - 严格对齐 `P-17`（全语言尺寸/下标/位计数统一有符号 `isize`）、`P-31`（`library/builtin/*.jni` 手改单一真值源与 `@builtin` 封闭 Schema）、`P-33`（`NonView` / `ArenaStorable` 自动标记）与 `P-35`（无品牌 Arena 胖指针）；
  - 全面收口 `D233`（`Q1 = A` 可变切片 `Origin` 可写性规则）及单点切片下标在子视图、模式/位置借用绑定、栈 `dyn` 擦除与复合包裹下的元素级冻结盲区（`D335` + `D337`）。
- **拍板前：** 不修改任何现行规范卷（`core/`、`surface/`、`next/`）、`library/builtin/*.jni` 真值源、编译器或回归语料（[规范变更 SOP](../../../../rules/spec_change_sop.md) §3 第 2 步第 4 条）。

---

## 1. 动机与现状实测

### 1.1 阻塞纯 Jenny 标准库自举的六项底座缺口与四项实测新检出缺陷

在按 [`P-36`](../../../specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) 启动 `library/std/` Wave 1A（25 个纯计算与安全容器子单元）之前，对 `library/builtin/{vec, scalars, string, slots, arena}.jni`、`compiler/src/sema/builtin_sync.ts`、`compiler/src/verify/{decl_check, ownership_checker}.ts` 与 `compiler/runtime/jrt.ts` 的逐行审计及两轮实测探针表明，现行底座存在以下必须先行清零的阻塞点：

1. **序列原地交换死锁、可写切片出借摩擦与切片元素级悬垂漏洞族（`BG1` + `D335` + `D336` + `D337`）**：
   - **同根双 `mut` 死锁**：`std.mem.swap(mut seq[i], mut seq[j])` 因同一调用两次可变借用根 `seq` 触发 `E0106`；而当 `T: UniqueMove`（如 `Vec<heap Task>`、`Vec<Vec<u8>>`）时，`val tmp = seq[i]` 触发 `E0211`，导致纯 Jenny 代码**无法在不搬空整个容器的前提下原地交换任意两个元素**（阻塞 `std.slice.{sort, reverse, rotate}`、`BinaryHeap` 与 `rand.shuffle`）；
   - **可写切片出借摩擦**：对 `var v: Vec<i64>` 直接写 `sort(mut v.as_slice())` 报 `E0106`（探针 `p1e`），缺少与只读 `as_slice(self)` 对称的可写借出入口 `as_mut_slice(mut self) -> []T`；
   - **🔴 L0 健全性悬垂漏洞族（[`D335`](../../../../ledger/compiler.md#d335) + [`D337`](../../../../ledger/compiler.md#d337)，探针 `p1g`/`p1k` 与红队探针 `r01`～`r04`）**：
     - 经可变切片绑定 `var s: []Vec<i64>` 写入元素或 `f(mut s)` 时，检查器仅查了 `Origin(s)` 各根是否声明为 `var`/`mut`，漏查源根上的活跃元素子视图冻结（`p1g`/`p1k` 零诊断放行，运行期触发 `violation [STALE_REF]`）；
     - 红队评审进一步检出（`D337`）：单点切片下标 `r[0]` 派生的模式/位置借用绑定（`if r[0] is Hold(v)`、`val item = r[0]`，尤其内联临时切片 `outer.as_slice()[0]` 因过滤 `"temp"` 竟得空锁 `{}`！）、栈 `dyn` 擦除（`val d: dyn Peek = r[0]`）、结构体/元组包裹切片（`h.s[0].as_slice()`）及闭包捕获初值（`fn[ev = r[0].as_slice()]()`）均漏将 `Origin(sliceExpr)` 纳入元素级冻结，在零 `@safe` 下触发 `[UAF]` / `[STALE_REF]` / 变体类型混淆；
   - **🟡 `jrt` 定长数组切片写回丢失（[`D336`](../../../../ledger/compiler.md#d336)，探针 `p1a` / `p1d`）**：`jrt.ts:3882`（`demote`）为 `[N]T.as_slice()` 与 `a[i..j]` 新建了脱钩快照 `Cell`，导致原地切片算法作用在 `[N]T` 上时修改全部静默丢失。
2. **字符串族缺只读 UTF-8 字节视图与字节构造，且 `jrt` 字符串长度与 `for` 迭代尚未对齐 UTF-8 字节模型（`BG2` + `D170`）**：
   - `str`、`String`、`literal` 无 `as_bytes(self) -> []u8`、`byte_at(self, i: isize) -> u8`、`is_char_boundary(self, i: isize) -> bool`；`String` 无 `from_utf8` / `from_utf8_lossy`；`char` 无 `from_u32` / `len_utf8` / `encode_utf8`；
   - 既有挂账 [`D170`](../../../../ledger/compiler.md#d170)（`jrt` 中 `"éa".len()` 误返标量数 `2` 而非 UTF-8 字节数 `3`）必须同批修复，且须同步改造 `gen.ts:3199` `forStmt` 对字符串 `iterate` 的降级（避免 `rt.len(s)` 改为字节数后与码点索引 `rt.index(s, i)` 错位越界）。
3. **`SlotBuf<T>` 缺定点写入、已占用槽读写下标与槽间置换（`BG3` + 联动 `P-36` `HashMap.modify`）**：
   - `slots.jni` 仅有顺序找首个空槽的 `put` 和破坏性移出的 `take(mut self, idx)`，无定点写入 `set(mut self, idx: isize, own item: T) -> T?`、无已占用槽下标访问 `sb[idx]`（探针 `p4` 报 `E0339`）、无含空槽 $O(1)$ 交换 `swap_slots`；
   - 红队评审交叉验证（`P-36 B3` / `P-37 M3`，探针 `r10`）表明：若 `SlotBuf<T>` 不开放已占用槽的原地可变位置访问（`index_mut_place`），`HashMap.modify` 被迫先 `take` 再 `set`，一旦闭包 `f` 抛可恢复故障就会丢失元素并破坏开放寻址探测链！而将 `index_place` 与 `index_mut_place` 统一限定于**已占用槽位**（越界或命中空槽均抛 `INDEX_OUT_OF_BOUNDS`）既恒定保持 `len` 与占用位图不变，又完美打通零搬移、故障安全的原地 `mut` 借用。
4. **标量位指令 / 安全绝对值、浮点 IEEE 754 数学原语、Arena 子切片真值与内建方法泛型约束漏检（`BG4`、`BG5`、`BG6` + `D338`）**：
   - 补齐整数位指令与安全 `abs`（`BG4`）、`f32`/`f64` 纯确定性数学原语（`BG5`，并修正 `jrt.ts` 预埋 `round`/`min`/`max`/`clamp` 的 IEEE 754 偏差）、`arena.jni` `slice_range` 真值声明与 `Vec<T: NonView + Clone>.extend_from_slice`（`BG6`）；
   - 同批修复红队检出的 [`D338`](../../../../ledger/compiler.md#d338)：`decl_check` 当前对 `BUILTIN_METHODS` 调用从不检查 `BuiltinSig.typeParamBounds`（会导致 `Vec<heap i64>.extend_from_slice` 零诊断漏放），且对只读 `@operator("[]")` 作 `f(mut s[0])` 漏检 `index_mut_place`。

### 1.2 基线探针与红队对抗探针实测汇总

10 份基线探针存档于 [`docs/tests/2026-12-02_p37_builtin_probes/`](../../../../tests/2026-12-02_p37_builtin_probes/README.md)，10 份红队对抗探针存档于 [`docs/tests/2026-12-02_p36_p37_review_probes/p37/`](../../../../tests/2026-12-02_p36_p37_review_probes/README.md)：

| 探针文件 | 探针构造要点 | 现行 `check` | 现行 `run` | 揭示的精确事实 |
| :--- | :--- | :---: | :---: | :--- |
| `p1a` / `p1d` | `var a: [2]i64 = [1, 2]` 经 `a.as_slice()` 或 `a[0..2]` 传入 `write_slice(mut s)` | 0 诊断 | ❌ `fail` (`a[0] == 1`) | **`D336`**：`[N]T` 切片在 `jrt` 创建了脱钩 `Cell` |
| `p1e` vs `p1h` | `write_slice(mut v.as_slice())` vs `write_slice(mut v[0..v.len()])` | `p1e` `E0106` / `p1h` 过 | `p1h` `1/1 pass` | `rootPath` 支持区间切片穿透，不支持方法调用穿透 |
| `p1g` / `p1k` | 存活 `elem_view = r[0].as_slice()` 下经 `var s` / `var b` 覆写 `s[0]` | ❌ **0 诊断** | ❌ **`[STALE_REF]`** | **`D335`**：可变切片绑定写入/`mut` 出借漏检源根元素冻结 |
| `r01a`～`r04` | `if r[0] is Hold(v)`、`outer.as_slice()[0]`、`val d: dyn Peek = r[0]`、`Holder`/`fn[ev = ...]`、`borrow(mut)` 下覆写 | ❌ **0 诊断** | ❌ **`[UAF]` / `[STALE_REF]` / `illtyped`** | **`D337`**：`hostLockTokens` / `erasedOrigin` / 复合包裹均漏穿透切片 `Origin` 并标 `elemFrozen` |
| `r06` / `r07` | `Range<char>` 值位调用；只读 `@operator("[]")` 作 `bump(mut s[0])` | `r07` **0 诊断** | `r07` `fail` | **`D338`**：内建方法漏检 `typeParamBounds`，`mut s[0]` 漏检 `index_mut_place` |
| `p2_arena_subslice.jn` | `s[1..4]`（`arena str`）、`sl[1..3]`（`arena []i64`）、`m[1..3]`（`arena(mut) []i64`） | ✅ 0 诊断 | ✅ `1/1 pass` | `BG6` 前半在检查器与 `jrt` 已工作，仅缺 `arena.jni` 登记 |
| `p3` & `p4` | `"éa".len() == 3`；`sb[0]`（`SlotBuf<i64>`） | `p3` 过 / `p4` `E0311`+`E0339` | `p3` `fail` (`2 != 3`) | 复现 `D170`（全仓活跃语料与 `E42` 扫描确认 `0` 冲突）与 `BG3` |

---

## 2. 核心设计取舍（A 心智负担 / B 形式化安全 / C 零成本）

1. **保 A（极低心智负担、全语言统一 `isize`、Rust 1:1 命名直通）**：
   - 维持单一 `[]T` 视图类型不分裂，补齐 `Vec<T>.as_mut_slice(mut self) -> []T` 与 `[N]T.as_mut_slice(mut self) -> []T`，并在 `P37-Q1` 中推荐为只读 `as_slice(self)` 产物打上现有 `!ro` 只读来源标记（使写只读 `as_slice()` 静态报 `E0106`，读写意图一目了然）；
   - 所有新增位计数（`count_ones`、`leading_zeros` 等）、字符编码字节数（`len_utf8`）、槽位下标均统一采用有符号 **`isize`**，免除作为下标或算术操作数时的 `.as<isize>()` 强转；仅循环移位位数 `rotate_left(self, n: u32)` 与既有 `wrapping_shl(self, rhs: u32)` / `BITS: u32` 保持一致采用无符号 `u32`（天然无负值免运行期故障）。
2. **保 B（L0 内存安全、线性类型约束与 UTF-8 编码不变式 100% 静态闭合）**：
   - **统一根治 `D335` + `D337`**：建立完备的单点切片下标 `Origin` 穿透与可传递 `elemFrozen` 标记法则，一次性封死子视图、模式/位置借用、内联临时切片、栈 `dyn` 擦除、闭包捕获初值与守卫穿透下的全部元素悬垂路径，同时保活 `D233 H03` 纯顶层切片转手；
   - **通用封死内建方法泛型约束（`D338`）**：在 `decl_check` 统一校验 `BuiltinSig.typeParamBounds`，确保 `Vec<T: NonView + Clone>.extend_from_slice` 绝不放过非 `Clone` 的 `UniqueMove` 类型；
   - **死守 UTF-8 不变式（`core/01 §3`）**：`as_bytes(self) -> []u8` 产出带 `!ro` 只读标记的字节切片（任何写入企图静态报 `E0106`）。
3. **C（零拷贝与单指令映射）**：
   - `Vec.swap`、`[]T.swap`、`[N]T.swap`、`SlotBuf.swap_slots` 均为 `drops = "none"` 的纯按位槽交换；`SlotBuf` 已占用槽 `index_mut_place` 支持 `HashMap.modify` 100% 零搬移原地修改。

---

## 3. 完整蓝图设计与 L0 形式化规则（按 `BG1`～`BG6` 展开）

### 3.1 `BG1` + `D335` + `D336` + `D337`：序列原地 `swap`、可写切片出借与元素级冻结收口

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

- **运行期与 `jrt` 实现不变量（闭环 `D336` 与评审 `M4`）**：
  1. `swap(mut self, i, j)`：先校验 `0 <= i < len` 且 `0 <= j < len`（越界抛可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**）；通过 `writeGate` 校验 `rcheck` 围栏计数，若底层来自 `ArenaMutSlice`（`m.swap(i, j)`）则对 `i` 与 `j` 两处调用 `arenaSliceElemWriteCheck` 校验无活跃元素借用；当 `i == j` 时校验后无副作用返回；当 `i != j` 时**交换既有 `Cell` 内部的 `.value` 并递增两端 `Cell.gen++`**（严禁替换 `Vec.cells` 数组中的 `Cell` 对象引用，确保既有存活切片视图的浅拷贝 `Cell[]` 100% 同步看到新值！）；
  2. **`D336` 修复**：定长数组 `[N]T` 派生的 `.as_slice()`、`.as_mut_slice()` 与区间切片 `a[i..j]` 在 `jrt` 中与宿主数组元素槽建立双向共享 `Cell` 代理（写入与 `swap` 同步递增宿主 `Cell.gen++` 并在含 `gc`/`NeedsDrop` 元素时保持根追踪与析构唯一性）。

#### 3.1.2 `D335` + `D337` 形式化安全收口规则（同步修订 `core/02 §4.3`、`core/03 §3.2/§3.3` 与 `ownership_checker.ts`）

1. **`as_bytes(self)` 只读标记 `!ro` 与 `as_slice(self)` 宿主可变权限跟随（2026-12-02 `P37-Q1 = 1A` 拍板定案）**：
   - `String`/`str`/`literal.as_bytes(self) -> []u8` 产出的来源令牌恒带只读后缀 **`!ro`**（`Static` 天然只读），任何经该切片写入或作 `mut` 出借均被 `checkOriginWritable` 静态报 **`E0106`** 拦截；
   - 对 `Vec<T>.as_slice(self)` 与 `[N]T.as_slice(self)`：**维持已拍板 `D233`（`Q1 = A`）规则不打 `!ro`**——局部绑定 `var s = v.as_slice()` 的元素可写性自动跟随宿主 `Origin(v)` 的可变权限（保活 35 号语料 `E0106-P3/P8/P9/P10/P12/P13`），只读宿主 `val v` 仍由 `checkOriginWritable` 静态报 `E0106`；新增 `as_mut_slice(mut self) -> []T` 专解内联可变传参 `sort(mut v.as_mut_slice())` 并贴合 Rust 命名直觉（当用户误写 `f(mut v.as_slice())` 时，`E0106` `fixRecipe` 定向提示改写 `f(mut v.as_mut_slice())`；并登记观察项 [`AF1`](../../../../ledger/ai_friction.md#af1) 在 `Orch-Std-4` 与 `Wave 1A` 实跑观察是否存在先验摩擦）；
   - 当局部绑定 `var s = v.as_mut_slice()` 求值完成后，`mut self` 在调用点的瞬时独占检查结束，在 `s` 的词法存活期 $\text{Live}(s)$ 内宿主 `v` 处于标准 **`FrozenByView(s)`**（禁止修改/清空/移动 `v`，允许只读观察 `v.len()`；已同步修正 `BG1` 台账措辞）。
2. **完备的单点切片下标穿透与可传递 `elemFrozen` 法则（闭环评审 `B1` 全部路径 `r01`～`r04`）**：
   - **产生条件**：凡经过**任意脱壳后类型为切片 `[]T` 的表达式 `sliceExpr`（含标识符 `r`、字段/元组投影 `h.s` / `t.p0`、方法调用临时值 `outer.as_slice()`、守卫投影 `g.v.as_slice()`）的单点下标 `sliceExpr[idx]`**（不含区间子切片 `sliceExpr[a..b]`），形成以下**任一**借用载体时：
     1. 子视图（`originOf`，含装入结构体/元组及闭包捕获初值 `fn[ev = sliceExpr[idx].as_slice()]()`）；
     2. 位置/模式借用绑定与可空窄化锁（`hostLockTokens`：`if sliceExpr[idx] is Hold(v)`、`if sliceExpr[idx] is some(p)`、`val item = sliceExpr[idx]`——**强制将 `Origin(sliceExpr)` 并入 `lockSrc`，严禁在内联临时切片 `outer.as_slice()[0]` 上因过滤 `"temp"` 退化为空集 `{}`！**）；
     3. 栈 `dyn Trait` / `mut dyn Trait` 擦除（`erasedOrigin`：`val d: dyn Tr = sliceExpr[idx]`）；
     4. `for` 元素遍历（`for x in sliceExpr`）；
     编译器必须将 `Origin(sliceExpr)` 的全部源根令牌（含 `local:outer`、`place:p`、`in:xs`、`local:g` 与 `ArenaMutSlice` 令牌）并入该载体的来源/锁集合，并为这些根令牌打上**可传递的 `elemFrozen` 标记**（随视图赋值、复合包裹、闭包捕获与函数返回流摘要原样传播；而未过单点下标的纯顶层切片转手 `val r2 = r` / `r[a..b]` 保持普通切片级借用，100% 保活 `D233 H03`）。
   - **双向拦截法则**：在任意源根令牌 `tok` 存在活跃 `elemFrozen` 载体或活跃 `MutBorrowed` 预订期间：
     - **拦截切片侧写/可变出借**：对任何满足 `tok ∈ Origin(s)` 的切片 `s` 执行 `s[i] = rhs`、`s.swap(...)`、`f(mut s)`、`f(mut s[i])` 或 `var d: mut dyn Tr = s[i]`，一律静态报 **`E0202_VIEW_INVALIDATION`**；
     - **拦截宿主侧写/销毁**：对 `tok` 对应的宿主绑定（`outer`、`xs`、`g`、`m`）自身执行元素覆写、`clear`/`push`、`mut` 出借、`own` 移交或 `drop`，同样静态报 **`E0202_VIEW_INVALIDATION`**（彻底堵死内联临时 `outer.as_slice()[0]` 后的 `outer.clear()` / `outer[0] = Empty`！）。
3. **内联 `mut recv.as_mut_slice()` 的 `rootPath` 穿透（闭环评审 `B2`）**：
   - 在 `ownership_checker.ts` 的统一路径入口 **`rootPath(e)`**（而非仅在 `placeWriteError`！）中，将内建实例调用 `recv.as_mut_slice()` 穿透映射为 `{ ...rootPath(recv), indexed: true }`（与 `recv[0..n]` 完全同构），使 `borrowRoots(e, "mut")`、`reserveConflict`/`reserveAdd`、`checkFrozen`、`alreadyMoved` 与 `applyCallAbsorb` 全链路自动生效，静态拦截同调用双可变别名 `two_mut(mut v.as_mut_slice(), mut v.as_mut_slice())` 与读写冲突 `read_and_mut(v, mut v.as_mut_slice())`（报 `E0106` / `E0202`）。

---

### 3.2 `BG2` + `D170`：字符串族只读 UTF-8 字节视图、字节构造与 `char` 编解码原语

#### 3.2.1 `builtin_sync` 封闭 Schema 最小扩充（第 1 处）

在 `rd_parser.ts:1804` 与 `builtin_sync.ts:104` 中将 `ret_view = "static"` 同步放开至 `@builtin(builtin_fn)`（对齐 `rd_parser.ts:1823` 已支持的 `builtin_op` `ret_view = "static"`），使 `literal.as_bytes(self) -> []u8` 精确表达 $\text{Origin} = \{\texttt{Static}\}$。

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

// 2. library/builtin/string.jni —— String / str / literal 新增方法（含 P36-Q3 方案 C 拍板下沉的 5 个零分配高频方法）：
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
  @builtin(builtin_fn, ret_view = "selfPlace")
  pub fn trim(self) -> str
    ensures result.len() <= self.len()
  pub fn starts_with(self, prefix: str) -> bool
  pub fn ends_with(self, suffix: str) -> bool
  pub fn contains(self, pat: str) -> bool
  pub fn find(self, pat: str) -> isize?
}

impl str {
  @builtin(builtin_fn, ret_view = "selfIn")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool
  @builtin(builtin_fn, ret_view = "selfIn")
  pub fn trim(self) -> str
    ensures result.len() <= self.len()
  pub fn starts_with(self, prefix: str) -> bool
  pub fn ends_with(self, suffix: str) -> bool
  pub fn contains(self, pat: str) -> bool
  pub fn find(self, pat: str) -> isize?
}

impl literal {
  @builtin(builtin_fn, ret_view = "static")
  pub fn as_bytes(self) -> []u8
    ensures result.len() == self.len()
  pub fn byte_at(self, i: isize) -> u8
    requires 0 <= i && i < self.len()
  pub fn is_char_boundary(self, i: isize) -> bool
  @builtin(builtin_fn, ret_view = "static")
  pub fn trim(self) -> str
    ensures result.len() <= self.len()
  pub fn starts_with(self, prefix: str) -> bool
  pub fn ends_with(self, suffix: str) -> bool
  pub fn contains(self, pat: str) -> bool
  pub fn find(self, pat: str) -> isize?
}

// 3. library/builtin/scalars.jni —— impl char 新增方法（含 P36-Q3 方案 C 拍板下沉的 4 个 ASCII 谓词）：
impl char {
  pub fn from_u32(v: u32) -> char?
  pub fn len_utf8(self) -> isize
    ensures 1 <= result && result <= 4
  pub fn encode_utf8(self, mut dst: []u8) -> isize
    requires dst.len() >= self.len_utf8()
    ensures result == self.len_utf8()
  pub fn is_ascii(self) -> bool
  pub fn is_ascii_digit(self) -> bool
  pub fn is_ascii_alphabetic(self) -> bool
  pub fn is_ascii_whitespace(self) -> bool
}
```

- **精确运行期与编译降级约定（闭环评审 `B4` / `M4`）**：
  1. `byte_at` 越界与 `char.encode_utf8` 目标缓冲不足（`dst.len() < self.len_utf8()`）统一触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**；`is_char_boundary` 为永不故障全函数；`from_utf8` 按 RFC 3629 校验并同步计算 `is_ascii` 位；
  2. **关闭 `D170` 的 6 处完整运行期/代码生成触点**（红队全仓扫描已证实存量语料与 `E42` 向量 **0 冲突**）：
     - `jrt.ts`：`String`/`str`/`literal.len`、`builtinLenForPrecond`、`slice(start, len)`、`sub_string(start, len)`、区间切片 `s[lo..hi]` 与 `checkStrSliceBoundary`（非码点边界抛 `INDEX_OUT_OF_BOUNDS`），以及 `arena_rt.ts` 的 `ArenaStr.len` 全部统一为 UTF-8 字节长度与字节偏移；
     - **`gen.ts:3197-3201`（`forStmt`）与 `jrt.ts:5273` 同步修正**：对字符串三族（`String`/`str`/`literal`）的 `for ch in s`（及 `for ch in s.iterate()`）改走按 UTF-8 解码步进产出 `char` 的迭代游标（不再混用已被改为 UTF-8 字节数的 `rt.len(s)` 去索引码点数组 `[...text]`，杜绝非 ASCII 字符串遍历越界崩溃！）。

---

### 3.3 `BG3`：`SlotBuf<T>` 定点写入、已占用槽读写下标与槽间交换（闭环评审 `M3` 与 `P-36 B3`）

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

  @builtin(builtin_op, op = "index_mut_place", fault = "INDEX_OUT_OF_BOUNDS", drops = "T")
  pub fn (mut self, i: isize, item: T)
}
```

- **精确语义与异常安全闭环**：
  1. **`set(mut self, idx: isize, own item: T) -> T?`（唯一空槽转满槽定点写入通道）**：`idx < 0 || idx >= self.cap()` 抛 `INDEX_OUT_OF_BOUNDS`；原槽为空则置占用、`len + 1` 并返回 `null`；原槽已占用则替换并返回旧值 `T?`（`drops = "none"`；`jrt` 在含强 `gc` 载荷时经 `withTransientCompositeRoot` 保活防 `GC_AUDIT_MISSED_ROOT`）；
  2. **已占用槽位的 `index_place` 与 `index_mut_place`（推荐方案 `P37-Q3`/`Q8 = A`）**：
     - 读写下标 `sb[i]`、`sb[i] = item`、`f(mut sb[i].val)` **统一要求 `0 <= i < self.cap() && self.is_occupied(i)`**，越界或命中未占用空槽一律触发可恢复级故障 **`INDEX_OUT_OF_BOUNDS`**；
     - 因为 `index_mut_place` 仅允许操作**已占用槽位**，原位覆写（按 `core/02 §3.1.7` 先写新值后析构旧值，`drops = "T"`）或原地 `mut` 借用内部字段 **`100%` 不改变占用位图与 `self.len()`**，同时让 `P-36` 的 `HashMap.modify` 与 `VecDeque.modify_at` 直接写 `f(mut self.slots[idx].value)` 实现零搬移与可恢复故障下的探测链完整守恒！
     - 同批修复 [`D338`](../../../../ledger/compiler.md#d338) 后半：在 `decl_check` 中对仅实现只读下标（无 `index_mut_place` / `@operator("[]=")`）的类型拦截 `f(mut x[i])`、`x[i].mut_method()` 与 `x[i].field = v`（报 `E0339` / `E0106`），并同步接通 `SlotBuf` 在 `call_sig.ts`（`lvalueType`/`elemOf`）、`gen.ts`（`lvaluePath`）与 `jrt.ts`（`elemLoc`/`uindexAt`）的位置链路。

---

### 3.4 `BG4`：整数标量位操作原语与有符号安全绝对值（`scalars.jni`）

```jenny_decl
// 1. 全体整数标量（以 i64 为例，i8/i16/i32/u8/u16/u32/u64 同构，经 target_alias 覆盖 isize/usize）：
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
  pub fn rotate_left(self, n: u32) -> i64
  pub fn rotate_right(self, n: u32) -> i64
}

// 2. 有符号整数专属安全绝对值（i8->u8, i16->u16, i32->u32, i64->u64）：
impl i64 {
  pub fn checked_abs(self) -> i64?
  pub fn wrapping_abs(self) -> i64
  pub fn saturating_abs(self) -> i64
  pub fn unsigned_abs(self) -> u64
}
```

- **精确细节与红队复核闭环（`B4` / `M2` / `m2`）**：
  1. **位计数返回 `isize`**：6 个位计数方法统一返回 `isize`（与 `jrt.ts:6755-6786` 现存返回 `int(c, "i64")` 在 64 位目标天然一致；实现时按目标平台 `isize` 透明别名对齐）；
  2. **`rotate_left` / `rotate_right` 形参改取 `n: u32`（吸收评审建议 `P37-Q4`/`Q9`）**：与 `scalars.jni` 现行 `wrapping_shl(self, rhs: u32)` / `checked_shl(self, rhs: u32)` / `BITS: u32` 完全同型，按 `n % W` 无符号位模式循环移位，天然无负位移且**零运行期故障分支**！（注：`wrapping_neg` 在现行 `scalars.jni` 中早已在全部 8 个定宽有符号/无符号整数上声明完毕，本案无需重复添加）；
  3. **`isize.unsigned_abs()` 的伴随目标别名映射（闭环评审 `M2`，见 `P37-Q7`）**：现行 `builtin_sync.ts:1969` 与 `builtin_index.ts:335` 展开 `@builtin(target_alias)` 时仅将 `"i64"` 替换为 `"isize"`，不会自动将返回类型 `"u64"` 映射为 `"usize"`。推荐扩展 `builtin_sync.ts` 与 `builtin_index.ts` 的 `target_alias` 展开器：对 `unsigned_abs` 显式将伴随无符号型（64 位 `u64` / 32 位 `u32`）映射为 **`usize`**，作为与 `sizeof`/`alignof` 并列的字长对称特例（32/64 位 100% 位宽闭合）。

---

### 3.5 `BG5`：浮点标量 `f32` / `f64` 纯确定性 IEEE 754 数学原语（`scalars.jni`）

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

- **IEEE 754 边界与 `jrt.ts` 存量预埋代码修正（闭环评审 `B4` 探针 `R-08`）**：
  1. **`round`**：严格采用 IEEE 754 `roundTiesToAway`（C99 `round()` / Rust `f64::round`：`(-2.5).round() == -3.0`、`-0.4.round() == -0.0`），**必须修正 `jrt.ts:6608` 现存错误的 `Math.round(base)`**；
  2. **`min` / `max`**：严格采用 IEEE 754-2008 `minNum` / `maxNum`（若一侧为 `NaN` 返回非 `NaN` 侧；`-0.0.min(0.0) == -0.0`），**必须修正 `jrt.ts:6613, 6617` 现存错误的 `Math.min`/`Math.max`（遇 `NaN` 误返 `NaN`）**；
  3. **`clamp(self, min_val, max_val)`**：当前置条件 `!(min_val <= max_val)`（**含 `min_val` 或 `max_val` 任一为 `NaN`！必须修正 `jrt.ts:6622` 现存漏放 `NaN` 的 `if (lo > hi)` 为 `if (!(lo <= hi))`**）时，触发可恢复级故障 **`CONTRACT_VIOLATION`**；当 `min_val <= max_val` 且 `self` 为 `NaN` 时返回 `NaN`。

---

### 3.6 `BG6` + `D338`：`arena.jni` 区间切分真值回填、`Vec.extend_from_slice` 与内建泛型约束通用校验

#### 3.6.1 `builtin_sync` 封闭 Schema 最小扩充（第 2 处）与声明

在 `rd_parser.ts:1823` 与 `builtin_sync.ts:1752` 中允许 `@builtin(builtin_op, op = "slice_range")` 取 **`ret_view = "none"`**（专用于 `ref_ctor` 非视图胖指针子区间切分）：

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

- **闭环评审 `B3`（[`D338`](../../../../ledger/compiler.md#d338) 内建泛型约束通用检查与异常回滚）**：
  1. 在 `decl_check`（`call_sig.ts` / `check.ts` 内建实例方法与关联函数调用统一入口）遍历 `BuiltinSig.typeParamBounds`，将宿主类型实参与方法类型实参代入后逐项执行 `satisfiesTrait` 校验，不满足一律报 **`E0515_TRAIT_BOUND_UNSATISFIED`**（拦截 `Vec<heap i64>.extend_from_slice`，并顺手收口 `Range<T>.iterate` 的 `ForStmt` 硬编码补丁）；
  2. `gen.ts` 与 `jrt.ts` 执行 `extend_from_slice` 时对每个元素走完整 `valClone`（含用户泛型结构体 `Clone.clone` 字典分派），若第 $k$ 个元素的自定义 `clone` 发生可恢复级故障，先按逆序析构本次已克隆的 $0..k-1$ 临时元素、保持原 `Vec` 长度与已有元素完好无损再传播故障。

---

## 4. 正反例实测对照表（现状 vs 提案落地后）

| 编号 | 用例代码摘要 | 现行状态（基线与红队探针实测） | 本提案落地后预期行为 |
| :-: | :--- | :--- | :--- |
| **C-01** | `var v: Vec<heap Node> = ...; v.swap(0, 1)` | ❌ `check` 报 `E0339`（无 `swap`） | ✅ `check` 与 `jrt` 通过（交换 `Cell.value` + `gen++`，零析构） |
| **C-02** | `var a: [3]i64 = [3, 1, 2]; sort(mut a.as_mut_slice()); assert(a[0] == 1)` | ❌ 无 `as_mut_slice`；且 `a.as_slice()` 在 `jrt` 不回写（`D336`，探针 `p1a`） | ✅ `check` 与 `jrt` 通过；若写 `two_mut(mut a.as_mut_slice(), mut a.as_mut_slice())` 被 `rootPath` 穿透静态报 `E0106` |
| **C-03** | `val elem = r[0].as_slice(); replace_elem(mut s)` 或 `if outer.as_slice()[0] is Hold(v) { outer.clear(); ... }` | ❌ **健全性漏洞 `D335`/`D337`**（探针 `p1g`/`p1k`/`r01`～`r04`：`check` 0 诊断，`run` 报 `[STALE_REF]`/`[UAF]`） | ✅ `check` 静态拒绝，统一报 **`E0202_VIEW_INVALIDATION`**（`elemFrozen` 双向封锁，同时保活 `D233 H03`） |
| **C-04** | `var s = String.from_str("hi"); var b: []u8 = s.as_bytes(); b[0] = 65` | ❌ 无 `as_bytes` | ✅ `as_bytes` 只读合法；`b[0] = 65` 因 `!ro` 静态报 **`E0106`** 拦截 |
| **C-05** | `val s = "éa"; assert(s.len() == 3); for ch in s { ... }` | ❌ `jrt` 中 `s.len()` 得 `2`（`D170`，探针 `p3`） | ✅ `check` 与 `jrt` 通过；`for ch in s` 按 UTF-8 解码产出 2 个 `char`；`"éa"[0..1]` 抛 `INDEX_OUT_OF_BOUNDS` |
| **C-06** | `var sb: SlotBuf<Entry<K, heap V>> = SlotBuf.new(8); val _ = sb.set(3, own e); mutate(mut sb[3].value)` | ❌ 无 `set`，`sb[3]` 报 `E0339`（探针 `p4`/`r10`） | ✅ 已占用槽 `sb[3]` 原地读写通过（`len` 不变）；读或写未占用空槽 `sb[2]` 抛 `INDEX_OUT_OF_BOUNDS` |
| **C-07** | `assert(i64.MIN.checked_abs() == null && (7).count_ones() == 3 && (1).rotate_left(4u32) == 16)` | ❌ `check` 报 `E0339` | ✅ `check` 与 `jrt` 通过；`isize.unsigned_abs()` 返回平台对称 `usize` |
| **C-08** | `assert((-2.5).round() == -3.0 && (0.0 / 0.0).min(1.0) == 1.0)`；`(0.5).clamp(0.0 / 0.0, 1.0)` | ❌ `check` 报 `E0339`（且 `jrt` 预埋 `round`/`min`/`clamp` 行为有误，探针 `R-08`） | ✅ 前两项断言通过；`clamp` 遇 `NaN` 边界抛可恢复故障 **`CONTRACT_VIOLATION`** |
| **C-09** | `var v: Vec<heap i64> = Vec.new(); v.extend_from_slice(s)` vs `var b: Vec<u8> = Vec.new(); b.extend_from_slice("abc".as_bytes())` | ❌ 无 `extend_from_slice`（且 `decl_check` 漏查内建 `typeParamBounds`，`D338`） | ✅ 前者静态报 **`E0515`**（`heap i64` 不满足 `Clone`）；后者 `check` 与 `jrt` 通过 |

---

## 5. 落地触点清单（含红队评审补全项）

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **规范卷** | [`core/01_types.md`](../specs/core/01_types.md) §1.3 / §2 / §3<br>[`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §4.3<br>[`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §3.2 / §3.3<br>[`surface/03_stdlib_surface.md`](../specs/surface/03_stdlib_surface.md) §2–§4<br>[`next/09_attributes_registry.md`](../specs/next/09_attributes_registry.md)<br>[`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) | 1. `core/01`：补记整数位操作/安全绝对值、浮点数学原语、`char` UTF-8 编解码与 ASCII 谓词、字符串 `as_bytes`/`from_utf8` 与 5 个高频查询方法；<br>2. **`core/02 §4.3` & `core/03 §3.2/§3.3`**：写入单点切片下标 `Origin` 穿透与 `elemFrozen` 双向冻结规则（`D335`/`D337`）、`as_mut_slice` 穿透及 `as_bytes` `!ro` 规则；<br>3. `surface/03` & `next/09`：同步容器新增方法与 `@builtin` `ret_view = "static" \| "none"`；经 `builtin-sync` 更新 `next/10`。 |
| **内建真值源** | `library/builtin/{string, scalars, slots, vec, arena}.jni` | 手改补入 §3.1～§3.6 声明与方法文档表，运行 `node compiler/src/jenny.ts builtin-sync`。 |
| **前置条件与同步管线** | `compiler/src/frontend/rd_parser.ts`<br>`compiler/src/core/builtin_precond_hosts.ts`<br>`compiler/src/sema/{builtin_sync, builtin_index}.ts`<br>`compiler/src/sema/builtins*.gen.ts` | 1. 放开 `builtin_fn` `ret_view = "static"` 与 `slice_range` `ret_view = "none"`；<br>2. 在 `builtin_precond_hosts.ts` 与 `jrt.ts` `builtinHostOf` 补齐标量宿主映射，在 `builtinPreconditionEntries` 扩充新 `requires` 形态分类（`INDEX_OUT_OF_BOUNDS` vs `CONTRACT_VIOLATION`）；<br>3. 在 `builtin_sync.ts` / `builtin_index.ts` 为 `isize.unsigned_abs` 补齐 `u64/u32 -> usize` 伴随目标别名映射。 |
| **静态检查器与代码生成** | `compiler/src/verify/decl_check/{call_sig, check, member_access}.ts`<br>`compiler/src/verify/ownership_checker.ts`<br>`compiler/src/backend/js/gen.ts` | 1. `decl_check`：通用校验 `BuiltinSig.typeParamBounds`（关 `D338` 前半），补齐 `mut` 下标位置的 `index_mut_place` 检查（关 `D338` 后半），接通 `SlotBuf` `lvalueType`/`elemOf`；<br>2. `ownership_checker.ts`：落地 `elemFrozen` 全路径穿透（关 `D335`/`D337`）、`rootPath` 穿透 `as_mut_slice()`、`as_bytes` `!ro` 标记及 `mut v.as_slice()` → `as_mut_slice()` `fixRecipe`（`AF1`）；<br>3. `gen.ts`：修正 `:3199` `forStmt` 字符串 UTF-8 迭代降级，接通 `SlotBuf` `lvaluePath` 与 `extend_from_slice` 字典克隆。 |
| **参考执行与测试** | `compiler/runtime/{jrt, arena_rt}.ts`<br>`compiler/tests/spec_corpus/`<br>`compiler/tests/runtime/` | 1. 实现 `BG1`～`BG6` 全部运行期语义（修正 `jrt.ts` 预埋 `round`/`min`/`max`/`clamp`、传 `scalarHint`、新增 `SlotBuf` 容量前置查询与 `withTransientCompositeRoot`，将 `jrt.ts` `StrError` 改为从 `BUILTIN_ERRORS_ALL` 派生）；<br>2. 关闭 `D170`（含 `ArenaStr.len` 与字符串迭代游标）与 `D336`（`[N]T` 共享 `Cell` 回写）；<br>3. 将基线探针 `p1`～`p4` 与红队探针 `r01`～`r07` 全数固化为常驻语料与执行单测。 |

---

## 6. 三切片正交实施拆分（对齐 `Phase 1.1-G2`）

1. **`Builtin-Prep-1`（`BG4` + `BG5` + `BG6` 后半 + `D338` 前半：标量位/数学原语、`Vec.extend_from_slice` 与内建泛型约束通用检查）**：
   - 触点：`scalars.jni`（整数位操作 + 安全 `abs` + `f32`/`f64` 数学）、`vec.jni`（`extend_from_slice`）、`builtin_precond_hosts.ts` + `builtin_sync.ts` + `builtin_index.ts`、`decl_check`（`BuiltinSig.typeParamBounds` 通用检查）、`jrt.ts`（含修正 `round`/`min`/`max`/`clamp` 与异常安全 `valClone`）；
   - 关闭台账：`BG4`、`BG5`、`BG6` 后半、`D338` 前半（解锁 `Orch-Std-4` Pilot 与 Batch 1A-1 `cmp`/`math`、`hash`）。
2. **`Builtin-Prep-2`（`BG2` + `D170` + `BI1` 方案 C 第一层：字符串 UTF-8 字节真值、高频查询、`char` 编解码与字符串迭代对齐）**：
   - 触点：`string.jni`（含 `as_bytes`/`from_utf8*` 及方案 C 下沉的 `trim`/`starts_with`/`ends_with`/`contains`/`find`）、`scalars.jni`（`char` UTF-8 编解码与 4 个 `is_ascii*`）、`rd_parser.ts`/`builtin_sync.ts`（`ret_view = "static"`）、`ownership_checker.ts`（`as_bytes` `!ro` 禁写）、`gen.ts`（`forStmt` 字符串 UTF-8 迭代）与 `jrt.ts` / `arena_rt.ts`（UTF-8 字节模型切换与 `StrError` 派生同步）；
   - 关闭台账：`BG2`、`D170`（并落地 `BI1` 第一层，解锁 Batch 1A-3 `str`、`path`、Batch 1A-5 `codec`）。
3. **`Builtin-Prep-3`（`BG1` + `BG3` + `BG6` 前半 + `D335` + `D336` + `D337` + `D338` 后半 + 联动 `D341`/`BI1` 第二层）**：
   - 触点：`vec.jni`（`swap`/`as_mut_slice`）、`scalars.jni`（`Slice.swap`/`Array.swap`/`Array.as_mut_slice`）、`slots.jni`（`set`/`swap_slots`/`clear`/`index_place`/`index_mut_place`）、`arena.jni`（`slice_range` `ret_view = "none"`）、`ownership_checker.ts`（`elemFrozen` 全路径穿透 + `rootPath` `as_mut_slice` + `AF1` `fixRecipe`）、`decl_check`（`mut` 下标 `index_mut_place` 检查 + `SlotBuf` 左值 + `D341` 扩展 Trait 分派）、`gen.ts` & `jrt.ts`（`D336` `[N]T` 共享单元、`swap`、`SlotBuf`、`D341`）；
   - 关闭台账：`BG1`、`BG3`、`BG6` 前半、`D335`、`D336`、`D337`、`D338` 后半、`D341`（解锁 Batch 1A-2 `slice`、`rand`、Batch 1A-6 `collections`）。

---

## 7. 回测反查（对齐 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2）

- 触及内建蓝图、下标边界与 UTF-8 编码不变式（`core/01 §1–§3`, `next/10`）：回测公理 **`A1`、`A4`、`A8`、`A12`**，必跑套件 **`E9`、`E14`、`E16`、`E25`、`E26`**；
- 触及借用绑定与切片元素级冻结（`core/02 §3.1/§3.5/§4.3`, `core/03 §2/§3.2/§3.3`）：回测公理 **`A3`、`A4`、`A5`、`A6`、`A12`**，必跑套件 **`E14`、`E16`（`E0106`/`E0202`/`E0207`）、`E27`、`E28`、`E32`、`E33`**，复跑 `D233` 留出探针集（`H01`～`H21`）与本提案对抗探针集（`r01`～`r07`）；
- 触及内建类型登记与谓词同步：必跑 **`builtin-check`** 与 **`E42`**（`formal_check.ts`）。

---

## 8. 待裁定项汇总（吸收红队评审补充项，共 9 项，每项附推荐建议）

| 编号 | 待裁定议题 | 备选方案与推荐建议 |
| :-: | :--- | :--- |
| **`P37-Q1`** | **可写切片出借、`as_slice` `!ro` 只读标记与 `D335`/`D337` 收口** | **推荐采纳 §3.1**：① `Vec<T>`/`[N]T` 增 `as_mut_slice(mut self) -> []T` 并在 `rootPath` 穿透 `mut v.as_mut_slice()`（局部绑定 `var s` 期宿主为 `FrozenByView`）；② **为只读 `as_slice(self)` 产物打上 `!ro` 只读标记**（写入报 `E0106`，强制可写切片走 `as_mut_slice` 或可变区间 `v[a..b]`；*备选：维持 `as_slice` 无 `!ro`*）；③ 落地 `elemFrozen` 全路径双向拦截根治 `D335`/`D337`，修复 `D336` `[N]T` 回写。 |
| **`P37-Q2`** | **UTF-8 字节视图、构造与同批关闭 `D170`（`BG2`）** | **推荐采纳 §3.2**：新增只读 `as_bytes -> []u8`（带 `!ro`）、`byte_at -> u8`、`is_char_boundary`、`StrError.InvalidUtf8`、`String.from_utf8`/`from_utf8_lossy` 及 `char.{from_u32, len_utf8, encode_utf8}`；同批切换 `jrt`/`arena_rt`/`gen.ts(forStmt)` 关闭 `D170`（裸 `for ch in s` 保持按 UTF-8 码点迭代）。 |
| **`P37-Q3`** | **`SlotBuf<T>` 原语集范围（`BG3`）** | **推荐采纳 §3.3**：补齐 `set(mut self, idx, own item) -> T?`、`swap_slots`、`clear` 及已占用槽下标访问（可变下标策略见下方 `P37-Q8`）。 |
| **`P37-Q4`** | **整数位计数返回 `isize` 与安全 `abs` 四件套（`BG4`）** | **推荐采纳 §3.4**：`count_ones` 等 6 个位计数方法统一返回 `isize`；有符号整数配齐 `checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs`。 |
| **`P37-Q5`** | **浮点 IEEE 754 数学方法挂载位置与舍入/比较规则（`BG5`）** | **推荐采纳 §3.5 (a)**：在 `f32`/`f64` 直接挂载取整/`abs`/`sqrt` 与确定性初等超越函数（*备选 (b)：超越函数仅放 `std.math`*），明确锁定 `round` 为 `roundTiesToAway`（`(-2.5).round() == -3.0`）、`min`/`max` 为 IEEE 754 `minNum`/`maxNum`，并修正 `jrt.ts` 预埋偏差。 |
| **`P37-Q6`** | **`arena.jni` 子切片 Schema、`Vec.extend_from_slice` 与 `D338`** | **推荐采纳 §3.6**：放开 `slice_range` `ret_view = "none"` 回填 `arena.jni`；新增 `Vec<T: NonView + Clone>.extend_from_slice` 并同批在 `decl_check` 通用强制校验 `BuiltinSig.typeParamBounds`（关 `D338`）。 |
| **`P37-Q7`**<br>*(评审补列)* | **`isize.unsigned_abs()` 返回类型与 `usize` 边界（闭环评审 `M2`）** | • **选项 A（推荐）**：扩展 `target_alias` 将 `isize.unsigned_abs(self)` 返回类型映射为 **`usize`**（64 位 `u64` / 32 位 `u32`），作为与 `sizeof`/`alignof` 并列的字长对称特例。<br>• **选项 B**：严守 `usize` 仅限内存布局查询，`isize` 不提供 `unsigned_abs`（或固定返回 `u64`）。 |
| **`P37-Q8`**<br>*(评审补列)* | **`SlotBuf<T>` 已占用槽位的原地可变借用策略（闭环评审 `M3` / `P-36 B3`）** | • **选项 A（推荐）**：`SlotBuf<T>` 同时开放 `index_place` 与 **`index_mut_place`**，均严格限定于**已占用槽位**（`0 <= idx < cap && is_occupied(idx)`，越界或空槽均抛 `INDEX_OUT_OF_BOUNDS`，原位覆写/借用不改变 `len` 与占用位图），使 `HashMap.modify` / `VecDeque.modify_at` 零搬移且 100% 故障安全；向可能为空的槽位写入仍专走 `set`。<br>• **选项 B**：`SlotBuf` 仅开放只读 `index_place`（同批关 `D338` 拦 `mut sb[i]`），另增受控闭包内建 `modify_occupied`。 |
| **`P37-Q9`**<br>*(评审补列)* | **`rotate_left/right` 位移参数类型与新增契约 `FaultCode` 归属（闭环评审 `B4`）** | **推荐采纳**：① `rotate_left` / `rotate_right` 形参采用无符号 **`n: u32`**（对齐既有 `wrapping_shl(self, rhs: u32)` 与 `BITS: u32`，天然免负值故障；*备选：用 `n: isize` 并在 `n < 0` 抛 `SHIFT_OUT_OF_RANGE`*）；② `clamp` 违反 `min_val <= max_val`（含 `NaN` 边界）抛 **`CONTRACT_VIOLATION`**；`SlotBuf.set`/`swap_slots`、`byte_at`、`char.encode_utf8` 越界统一抛 **`INDEX_OUT_OF_BOUNDS`**。 |

---

## 附录 A：独立红队评审报告（2026-12-02）

- **评审对象**：`P-37 v1`（提交 `63bfac16`）、归档探针 [`docs/tests/2026-12-02_p37_builtin_probes/`](../../../../tests/2026-12-02_p37_builtin_probes/README.md)（10 项）、关联台账 `BG1`～`BG6` 与 `D170`/`D335`/`D336`。
- **红队对抗探针归档**：[`docs/tests/2026-12-02_p36_p37_review_probes/p37/`](../../../../tests/2026-12-02_p36_p37_review_probes/README.md)（`r01a`～`r07` 及进程内/全仓扫描探针 `R-08`～`R-10`）。
- **初审结论**：检出 **4 项 Blocker、4 项 Major、3 项 Minor**，要求补齐闭环并增补 `P37-Q7`～`Q9` 后拍板。

### A.1 基线探针复测与技术断言核对摘要

1. 归档 10 个基线探针中 `p1a`、`p1d`、`p1e`、`p1g`、`p1h`、`p1i`、`p1k`、`p2`、`p3` 复测结果 100% 一致；`p4_slotbuf_index.jn` 除 `E0339` 外因 `val _ = sb.put(10)` 未标类型伴随报 `E0311`（`m1`）。
2. 检出 `v1` 四处不完整或失实技术推断：
   - `@builtin(target_alias)` 的 `subst` 不会把 `i64.unsigned_abs -> u64` 自动映射为 `usize`（`M2`）；
   - `mut v.as_mut_slice()` 若只改 `placeWriteError` 不改 `rootPath`，`borrowRoots(e, "mut")` 返回 `[]` 会漏放同调用双可变别名（`B2`）；
   - `decl_check` 从未检查 `BuiltinSig.typeParamBounds`，`Vec<UniqueNoClone>.extend_from_slice` 在 `R-09a` 实测 0 诊断漏放（`B3`）；
   - `builtin_sync.ts` 仅硬编码识别 4 类 `requires` 正则、标量宿主未入 `builtin_precond_hosts.ts`、`jrt.ts` 预埋 `round`/`min`/`max`/`clamp` 存在 IEEE 754 偏差，且 `gen.ts:3199` `forStmt` 在关闭 `D170` 后会导致非 ASCII `for ch in s` 越界（`B4`）。

### A.2 分级问题清单（`B1`～`B4` / `M1`～`M4` / `m1`～`m3`）

- **`[B1]` `D335` 方案漏掉单点切片下标在 `hostLockTokens`、`erasedOrigin`、复合包裹、闭包捕获初值与守卫穿透上的 `Origin` 合并及 L0 规范同步**：对抗探针 `r01a`、`r01b`（含内联临时切片 `outer.as_slice()[0]` 得空锁 `{}`）、`r01c`、`r02`、`r03`、`r04` 全部 `check` 0 诊断过检并在 `run` 触发 `[UAF]` / `[STALE_REF]` / `illtyped`（已登记 [`D337`](../../../../ledger/compiler.md#d337)）。
- **`[B2]` 内联 `mut v.as_mut_slice()` 仅改 `placeWriteError` 击穿 `callReserve` 别名预订与 `applyCallAbsorb`**：必须在 `rootPath` 层统一穿透映射为 `{ ...rootPath(recv), indexed: true }`。
- **`[B3]` 条件固有块 `impl<T: NonView + Clone> Vec<T>` 在 `decl_check` 漏检 `+ Clone` 约束**：进程内探针 `R-09a` 实测 `Vec<UniqueNoClone>.extend_from_slice` 0 诊断放行（已登记 [`D338`](../../../../ledger/compiler.md#d338)），须补齐 `BuiltinSig.typeParamBounds` 通用检查与 `valClone` 异常回滚。
- **`[B4]` 内建前置条件管线阻断、`jrt` 预埋标量偏差与 `D170` 字符串 `for` 降级冲突**：须扩充 `builtin_precond_hosts.ts` 与 `builtinPreconditionEntries`、增加 `SlotBuf` 容量前置查询、修正 `jrt.ts` `round`/`min`/`max`/`clamp`（`!(lo <= hi)` 拦截 `NaN` 抛 `CONTRACT_VIOLATION`），并同步修正 `gen.ts:3199` 字符串 `for` 循环解码步进。（注：初审报告中关于 `count_ones -> u32` 与 `s.bytes()/s.chars()` 的附带提示经核对：`v1` 原稿本已声明 `count_ones -> isize` 且未增设 `bytes()/chars()` `iter fn`，但 `for ch in "中"` 的 `gen.ts` 降级冲突完全属实。）
- **`[M1]`** 明确局部绑定 `var s = v.as_mut_slice()` 期宿主为 `FrozenByView`（同步修正 `BG1` 台账措辞），建议为只读 `as_slice(self)` 增加 `!ro` 标记。
- **`[M2]`** 补列 `isize.unsigned_abs()` 返回 `usize` vs `u64` 的目标别名映射设计并提请裁定（`P37-Q7`）。
- **`[M3]`** 仅开放只读 `SlotBuf` 下标既存在 `f(mut sb[i])` 漏检（探针 `r07`，已并入 `D338`），又导致 `HashMap.modify` 闭包遇可恢复故障时丢元素破探测链；建议对已占用槽同步开放 `index_mut_place`（`P37-Q8`）并补全 `SlotBuf` 左值/GC 暂态根触点。
- **`[M4]`** 明确 `jrt` `swap` 必须交换 `Cell.value` + `gen++`（不换 `Cell` 对象引用）并执行 `ArenaMutSlice` 元素写检查；全仓扫描 `R-10` 确认关闭 `D170` 对存量语料与 `E42` 零冲突。
- **`[m1]`～`[m3]`**：补注 `p4` 伴随 `E0311`；核清 `wrapping_neg` 已存于现行 `scalars.jni`（`rem_euclid` 归 `std.math`）；对齐 `ensures` 契约体例。

---

## 附录 B：`v2` 修订逐项对账表（2026-12-02）

| 评审项 | 级别 | `v2` 处理结论与落位章节 |
| :---: | :---: | :--- |
| **`B1`** | Blocker | **已全量采纳闭环**：新登台账 [`D337`](../../../../ledger/compiler.md#d337)，在 §3.1.2 第 2 条建立穿过任意 `sliceExpr[idx]` 的四类载体 `Origin` 合并与可传递 `elemFrozen` 双向拦截法则，并将 `core/02 §4.3`、`core/03 §3.2/§3.3` 列入 §5 必改规范卷。 |
| **`B2`** | Blocker | **已全量采纳闭环**：§3.1.2 第 3 条与 §5 改为在 `ownership_checker.ts` `rootPath(e)` 统一穿透 `recv.as_mut_slice()`，锁死同调用双可变与读写冲突。 |
| **`B3`** | Blocker | **已全量采纳闭环**：新登台账 [`D338`](../../../../ledger/compiler.md#d338)，在 §3.6 与 §5/§6 `Builtin-Prep-1` 强制 `decl_check` 通用校验 `BuiltinSig.typeParamBounds` 并要求 `extend_from_slice` 异常回滚。 |
| **`B4`** | Blocker | **已全量采纳闭环**：`rotate_left/right` 采纳 `n: u32`（§3.4 / `P37-Q9`）；§3.5 与 §5 补齐 `builtin_precond_hosts` / `builtinPreconditionEntries` / `SlotBuf` 容量前置查询、修正 `jrt.ts` `round`/`min`/`max`/`clamp`(`CONTRACT_VIOLATION`)；§3.2 与 §5/§6 `Builtin-Prep-2` 补入 `gen.ts:3199` 字符串 `for` 迭代与 `ArenaStr.len` 触点。 |
| **`M1`** | Major | **已采纳**：§3.1.2 第 1 条写明 `var s = v.as_mut_slice()` 期宿主为 `FrozenByView`，推荐 `as_slice(self)` 附加 `!ro`（纳入 `P37-Q1`），同步修正 `builtin_gaps.md` `BG1`。 |
| **`M2`** | Major | **已采纳**：§3.4 第 3 条写明扩展 `builtin_sync`/`builtin_index` `target_alias` 将 `isize.unsigned_abs` 返回类型映射为 `usize`，并增补待裁定项 `P37-Q7`。 |
| **`M3`** | Major | **已采纳**：§3.3 增加已占用槽 `SlotBuf` `index_mut_place`（纳入 `P37-Q8`），补齐 `call_sig`/`gen`/`jrt`(`withTransientCompositeRoot`) 触点及 `D338` 后半 `mut` 下标校验。 |
| **`M4`** | Major | **已采纳**：§3.1.1 写入 `jrt` `swap` 交换 `Cell.value` + `gen++` + `arenaSliceElemWriteCheck` 不变量；§1.2/§3.2 记录 `R-10` 全仓 `D170` 零冲突结论。 |
| **`m1`～`m3`** | Minor | **已采纳**：§1.2 表修正 `p4` 诊断说明；§3.4 注记 `wrapping_neg` 已在现行 `scalars.jni` 存在；`MIN.rem_euclid(-1) == 0` 同步写入 `P-36 v2` / 接口清单 `std.math`。 |

---

## 附录 C：独立红队 `v2` 定点复核结论（2026-12-02）

- **复核对象**：`P-37 v2` 全文（§1～§8、附录 A/B）、[`compiler.md`](../../../../ledger/compiler.md) 新登条目 [`D337`](../../../../ledger/compiler.md#d337) / [`D338`](../../../../ledger/compiler.md#d338)、[`builtin_gaps.md`](../../../../ledger/builtin_gaps.md) `BG1` 修订及归档对抗探针集 [`docs/tests/2026-12-02_p36_p37_review_probes/p37/`](../../../../tests/2026-12-02_p36_p37_review_probes/README.md)。
- **复核结论**：🟢 **定点复核通过（初审 `B1`～`B4`、`M1`～`M4`、`m1`～`m3` 全部闭环，零残留阻塞项），准予提交用户拍板（`P37-Q1`～`Q9`）**。

### C.1 逐项闭环核验摘要

1. **4 项 Blocker（`B1`～`B4`）已 100% 严密闭环**：
   - **`B1`（`D335` + `D337`）**：§3.1.2 第 2 条已建立完备的“任意切片表达式单点下标 `sliceExpr[idx]` → 四类载体（`originOf` 子视图与闭包捕获初值、`hostLockTokens` 位置/模式借用与窄化锁且禁内联临时退化为空集、`erasedOrigin` 栈 `dyn` 擦除、`for` 遍历）并入 `Origin(sliceExpr)` 并打可传递 `elemFrozen` 标记 → 切片侧与宿主侧双向拦截报 `E0202`”形式化法则，同时保活 `D233 H03` 顶层切片转手，并将 `core/02 §4.3`、`core/03 §3.2/§3.3` 纳入 §5 必改规范清单；
   - **`B2`（内联 `mut recv.as_mut_slice()`）**：§3.1.2 第 3 条已改为在 `ownership_checker.ts` `rootPath(e)` 统一穿透映射为 `{ ...rootPath(recv), indexed: true }`，全链路打通 `borrowRoots(e, "mut")`、`callReserve`、`checkFrozen` 与 `applyCallAbsorb`（`C-02` 已锁死同调用双可变冲突反例）；
   - **`B3`（`D338` 前半）**：§3.6 与 §6 `Builtin-Prep-1` 已强制在 `decl_check` 内建调用入口通用校验 `BuiltinSig.typeParamBounds`（报 `E0515`）并补齐 `extend_from_slice` 克隆故障逆序回滚；
   - **`B4`（前置条件管线、`jrt` 标量偏差与 `D170` 字符串迭代）**：`rotate_left/right` 已改取无符号 `n: u32` 免负值故障（§3.4 / `P37-Q9`）；§3.5 已锁定 IEEE 754 `roundTiesToAway`、`minNum`/`maxNum` 及 `clamp` `!(lo <= hi)` 抛 `CONTRACT_VIOLATION`；§3.2 与 §5 已补齐 `builtin_precond_hosts`、`SlotBuf` 容量前置通道、`ArenaStr.len` 及 `gen.ts:3199` 字符串 `for` 循环 UTF-8 解码步进改造。
2. **4 项 Major（`M1`～`M4`）、3 项 Minor（`m1`～`m3`）与补充裁定项（`P37-Q7`～`Q9`）均已准确落位**：
   - `BG1` 台账措辞已对齐 `FrozenByView(s)`，只读 `as_slice(self)` 附加 `!ro` 已纳入 `P37-Q1` 推荐项（`M1`）；
   - `isize.unsigned_abs() -> usize` 的 `target_alias` 扩展与备选边界已单列为 `P37-Q7`（`M2`）；
   - `SlotBuf` 已占用槽 `index_mut_place` 方案（保持 `len` 与占用位图恒定，打通 `HashMap.modify` 零搬移异常安全）已单列为 `P37-Q8`，并补齐左值/GC 暂态根及 `D338` 后半触点（`M3`）；
   - `jrt` `swap` 交换 `Cell.value` + `gen++` + `arenaSliceElemWriteCheck` 不变量及 `D170` 全仓零冲突扫描结论已完整写入（`M4`）；`m1`～`m3` 细节均已修正。

### C.2 面向后续实施切片的两点非阻塞落地提示

1. **`Builtin-Prep-3`（`elemFrozen` 切片侧写关口统一挂接）**：在 `ownership_checker.ts` 实施 §3.1.2 第 2 条切片侧拦截时，应将 `elemFrozen` 校验挂接在统一的 `placeWriteError` / `checkReceiver(..., "mut")` 底层入口上，确保除直接覆写 `s[i] = rhs` 与 `f(mut s[i])` 外，复合赋值 `s[i] += rhs`、元素字段写入 `s[i].field = rhs` 与元素可变方法调用 `s[i].mut_method()` 自动同口径报 `E0202`。
2. **`Builtin-Prep-2`（`jrt` `StrError` 单一真值源对齐）**：[`jrt.ts`](../../../../../compiler/runtime/jrt.ts) 当前对 `StrError` 仍使用历史手写变体表（与 `string.jni` 真值源存在旧名漂移），实施 `StrError.InvalidUtf8` 时建议仿照紧邻的 `ArenaError`，统一改为从 `BUILTIN_ERRORS_ALL` 派生登记。

---

## 附录 D：用户拍板结论（2026-12-02）

2026-12-02 用户审阅 `P-37 v2`（联动 `P-36 v2`），作出正式拍板裁定如下：

| 裁定项 | 最终拍板结论 |
| :-: | :--- |
| **`P37-Q1`** | **选 `1A`（按修正推荐拍板）**：① `Vec<T>` 与 `[N]T` 新增 `as_mut_slice(mut self) -> []T` 并在 `rootPath` 穿透内联 `mut v.as_mut_slice()`；② **`as_slice(self)` 维持 `D233 Q1=A` 跟随宿主 `Origin` 可变权限规则，不打 `!ro` 只读标记**（保活 `E0106-P3/P8/P9/P10/P12/P13`；`String/str.as_bytes()` 恒打 `!ro`），同时将“`as_slice` 跟随宿主可变权限与 `as_mut_slice` 并存是否引发语法摩擦”登记为观察项 [`AF1`](../../../../ledger/ai_friction.md#af1) 在 `Orch-Std-4` 与 `Wave 1A` 实跑观察；③ 落地 `elemFrozen` 全路径双向拦截根治 `D335`/`D337`、修复 `D336` `[N]T` 回写与 `.swap`。 |
| **`P37-Q2`** | **按推荐拍板**：落地 UTF-8 只读字节视图 `as_bytes`(`!ro`)/`byte_at`/`is_char_boundary`、`StrError.InvalidUtf8`、`String.from_utf8*`、`char.{from_u32, len_utf8, encode_utf8}`（以及 `P36-Q3 = C` 下沉的 9 个零分配高频方法），同批切换 `jrt`/`arena_rt`/`gen(forStmt)` 关闭 `D170`。 |
| **`P37-Q3`** | **按推荐拍板**：补齐 `SlotBuf.{set, swap_slots, clear}` 与已占用槽下标访问。 |
| **`P37-Q4`** | **按推荐拍板**：`count_ones` 等 6 个位计数方法统一返回 `isize`；有符号整数配齐安全 `abs` 四件套。 |
| **`P37-Q5`** | **选 (a)（按推荐拍板）**：`f32` / `f64` 内建直接挂载取整/`abs`/`sqrt` 与确定性初等超越函数，锁定 IEEE 754 `roundTiesToAway` 与 `minNum`/`maxNum`，修正 `jrt.ts` 预埋偏差。 |
| **`P37-Q6`** | **按推荐拍板**：`slice_range` 增 `ret_view = "none"` 回填 `arena.jni`；增 `Vec.extend_from_slice` 并在 `decl_check` 通用校验 `BuiltinSig.typeParamBounds`（关 `D338` 前半）。 |
| **`P37-Q7`** | **选 A（按推荐拍板）**：扩展 `target_alias` 将 `isize.unsigned_abs()` 返回类型映射为平台字长对称的 **`usize`**。 |
| **`P37-Q8`** | **选 A（按推荐拍板）**：`SlotBuf<T>` 同时开放已占用槽 `index_place` 与 **`index_mut_place`**（越界或未占用空槽抛 `INDEX_OUT_OF_BOUNDS`，不改变 `len` 与占用位图），同批关 `D338` 后半。 |
| **`P37-Q9`** | **按推荐拍板**：`rotate_left` / `rotate_right` 形参采用无符号 **`n: u32`**；`clamp` 违约抛 `CONTRACT_VIOLATION`，下标/缓冲越界统一抛 `INDEX_OUT_OF_BOUNDS`。 |
