# 取消视图隐式构造与统一栈 `dyn` 来源提案（P-25）

> **提案编号**：P-25（`v2.2`，2026-11-06）
> **状态（2026-11-10 核对）**：**已拍板并全部落地**：组 1 随 S2，组 2 的 `jrt` 部分随 S3，组 2 的检查器部分与组 3 随 S5e；S5 验收带已知项通过（[R15 验收报告](../../../../tests/2026-11-06_r15_acceptance.md) §11，`r15-s5-accepted`）。下一行是此前的状态记录。
> **状态**：**已拍板**（2026-11-06，用户拍板 `v2.2`）。**组 1 已落地**（S2，`142c324`，2026-11-06 验收，见文末“落地记录与勘误”）；组 2 的 `jrt` 部分随 S3 落地；**组 2 的检查器部分与组 3 由 S5e 实施**（2026-11-09，core/03 §3.1 第 2 条、§3.2 块出口款与 next/01 §2.1 已按 §2.4 (4)(5) 替换，语料按 §6 入库；自检通过，待独立验收，见 [S5 任务日志](../../../../log/tasks/T-20261107-r15-s5.md)）。触点清单抄入 [R15 计划 §9](../../../../plan/archive/s2_1b_r15_structural_plan.md)。修订历史：2026-11-06 用户已确认 [`s2_1b_r15_structural_plan.md`](../../../../plan/archive/s2_1b_r15_structural_plan.md) §3 的 Q1～Q6 及本提案评审新增的 Q7～Q10 全部按建议执行；`v2` 已闭环附录 A 的 B1/B2/M1～M3 与 Minor 1～5，`v2.1` 已按附录 C 定点复核意见修订 N1～N3、n1～n4，对账见附录 B 与附录 D；`v2.2` 由 claude-acceptance 经用户授权按附录 E 的 R1、r1 直接修订，见附录 F。
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §1）——收回隐式借用视图构造、统一栈 `dyn` 的来源规则、明确块出口拦截块内局部令牌的诊断码，并新增内建方法 `[N]T.as_slice(self) -> []T`。
> **来源**：[S2.1b-3 R15 不收敛报告](../../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9（第 2 项、第 3.1 项、第 4.2 项）、[S2.1b-3 R15 结构收口计划](../../../../plan/archive/s2_1b_r15_structural_plan.md) §2 第 2 项 / §3 Q2～Q5 / §4 S1–S3。
> **关联任务**：[`T-20261106-p25-proposal`](../../../../handoff/T-20261106-p25-proposal.md)（提案起草与 `v2` 修订，`antigravity`）；[`T-20261104-r8-dict-fix`](../../../../handoff/T-20261104-r8-dict-fix.md) / [`T-20261104-r8-dict-accept`](../../../../handoff/T-20261104-r8-dict-accept.md)（独立评审、分段实施与独立验收）。
> **影响的规范卷**：[`core/01_types.md`](../specs/core/01_types.md)（§1.4、§2、§3、§3.3）、[`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md)（§3.1、§3.2、§3.3）、[`next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md)（§2.1）、[`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)（§2 `E0202`/`E0207`/`E0345`/`E0512` 说明）、[`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)（表 1、表 4）及双路生成物 [`library/builtin/scalars.jni`](../../../../../library/builtin/scalars.jni) 与 [`compiler/src/sema/builtins.gen.ts`](../../../../../compiler/src/sema/builtins.gen.ts)。不改文法，不新增诊断码号，不改公理。
> **影响的编译器与运行期消费者**：[`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts)、[`compiler/src/verify/ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts)、[`compiler/src/hir/desugar.ts`](../../../../../compiler/src/hir/desugar.ts)、[`compiler/src/backend/js/gen.ts`](../../../../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../../../../compiler/runtime/jrt.ts)、[`compiler/tools/soundness_matrix.ts`](../../../../../compiler/tools/soundness_matrix.ts)。

---

## 0. 提要

`S2.1b-3` 在 R8～R15 连续 8 轮未能收敛，直接原因是两条会**在任意期望类型位置暗中产生新借用边**的规则，迫使前端、所有权检查器、JS 代码生成器和参考执行 `jrt` 在十余类语法去向与十余种表达式形态的笛卡尔积上各自打补丁：

1. **隐式借用视图构造**（`[N]T → []T`、`Vec<T> → []T`、`String → str`）：一个原本是拥有值或定长数组的值表达式，仅因外层去向类型是视图（`[]T` / `str`），就在没有调用点的位置暗中产生对源存储的借用。
2. **栈 `dyn` 按具体源类型四分法区别对待 `Origin` 与运行期求值**（R12～R14 演化出的“非视图 / 有存储复合视图 / `viewOnlyRecord` / 纯视图 `[]T`·`str`”四分法）：不仅使检查器与 `jrt` 规则分裂，而且在物理 16B 胖指针 `{ data_ptr, vtable_ptr }`（`next/01 §2.1`）下对 `[]T`、`str` 和 `viewOnlyRecord` 而言**在 C99 原生后端上不健全**（`data_ptr` 指向栈槽，槽死或覆写即悬垂，而 `jrt.dynOf` 靠暗中拆包 `View` 和深拷贝 `viewOnlyRecord` 掩盖了运行期违例）。

本提案将 [`2026-11-05_s2_1b_3_convergence_report.md`](../../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9 与 [`s2_1b_r15_structural_plan.md`](../../../../plan/archive/s2_1b_r15_structural_plan.md) §3 Q2～Q5 及评审裁定 Q7～Q10 收敛为三组正交、封闭的规范规则：

| 规则组 | 规范核心变更 | 解决的根因与效果 |
| :--- | :--- | :--- |
| **组 1：取消视图隐式构造**<br>（§9.2，Q2、Q3、Q9、Q10） | • 废除 `[N]T → []T`、`Vec<T> → []T`、`String → str` 隐式转换（以及任何 `str → String`、`str/String → literal` 隐式转换），一律显式写 `.as_slice()`、`.as_str()`、`a[i..j]` 或 `String.from_str(s)`；<br>• 保留 `literal → str` 与 `literal → String`（零借用静态池退化），将 `core/01 §3` 退化格修正为 `literal <: String` 与 `literal <: str`（移除 `String <: str`），消除 `core/01 §1.4` 第 2 条与 `§3` 的历史矛盾；<br>• 在 `next/10` 表 4 为 `[N]T` 登记内建方法 `as_slice(self) -> []T`（`retView = selfPlace`、`ensures result.len() == N`）；<br>• 明确接收者、二元比较、`if`/`match`/`??` 分支汇合、泛型实参推导、数组字面量 `[x, y]`（Q9）与 `dyn` 擦除位一律不做隐式视图转换。 | 借用视图只在显式调用/切片点（`.as_slice()`、`.as_str()`、`a[i..j]`）产生；删除 `gen.ts` 全部 14 处 `demoteSlice` 及 `ownership_checker.ts` 的 `armOrgArr` 双账本；语料仅 6 条需加 `.as_slice()`/`.as_str()`，`library/` 与 `benchmarks/` 全部现行文件 0 影响。 |
| **组 2：统一栈 `dyn` 的 `Origin` 与抽象机语义**<br>（§9.3 第 1 项，Q5、Q7、Q8） | • 删除 2026-11-05 写入 `core/03 §3.1` 与 `next/01 §2.1` 的具体源分类规则（`viewOnlyRecord` / `recordHasStorage`）；<br>• 对一切具体源 `x`（无论非视图、纯视图 `[]T`/`str`、只含视图的记录或含拥有字段的复合视图），栈 `dyn Trait` / `mut dyn Trait` 擦除统一为：$$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$其中字符串字面量在 `.rodata` 有静态只读 `str` 头，取 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$（Q7，故 `val d: dyn Tq = "abc"` 照常接受）；非字面量的右值临时值（含 `v.as_slice()` 等临时视图右值）取 $\text{PlaceRoot}(x) = \{\texttt{Temp\_stmt}\}$（Q8，直接存入超语句寿命的栈 `dyn` 报 `E0207`，须先绑定具名变量）；已是 `dyn` 的值转发保持 `Origin(x)`；`heap dyn` / `gc dyn` 仍禁视图 `E0203`；<br>• `jrt.dynOf` 统一取源位置引用（`Loc`，静态串字面量右值对应 `.rodata` 静态头），删除 `isView` 拆包与 `viewOnlyRecord` 运行期复制。 | 与 `next/01 §2.1` 的 16B 胖指针 `{ data_ptr, vtable_ptr }` 物理布局严格同构；彻底关闭 `Sv { t: str }` 返回 `UAF`、`Vo { s: []i64 }` 覆写 `STALE_REF` 与 `fn wrap(s: []i64) -> dyn Tq { return s }` 栈槽悬垂；`spec_corpus` 430/430、`E27` 1155/1155、`library/` 与 `benchmarks/` 71 个文件 0 影响。 |
| **组 3：块出口拦截块内局部令牌的诊断码**<br>（§9.4 第 2 项，Q4） | • 明确块尾值（含 `if`、`match` 各臂块及普通词法块）的 `Origin` 含本块内声明的局部绑定令牌 `{x}` 时：经 `return` 或函数尾流出报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；流入外层绑定、字段、容器或调用实参（源在块出口先于结果死亡）报 **`E0202_VIEW_INVALIDATION`**。 | 为 S5 在块出口单点拦截块内局部令牌提供明确、可机械判定的规范依据，关闭 `R15-B6`（62 条 `NK*` 探针中臂内局部 `Vec`/`[N]T` 切片逃逸）。 |

---

## 1. 动机与现状

### 1.1 规范现状与内部矛盾

在现行规范（基线 `f9d9381`，编译器代码与 `0ca4e41` / `a84e79d` 相同）中，关于序列与字符串的隐式转换及栈 `dyn` 擦除存在以下矛盾与漏口：

| 位置 | 现行条文 | 问题与矛盾 |
| :--- | :--- | :--- |
| [`core/01 §1.4` 第 2 条](../specs/core/01_types.md#L80) | “`[N]T`、`Vec<T>`、`[]T` 均兼容 `[]T`；`String`、`literal`、`str` 互相兼容（视图化与构造规则另见各卷）” | 1. 声称 `String`、`literal`、`str` **互相兼容**，但 `core/01 §3` 仅允许单向退化，且 `str → String` 需要堆分配（`String.from_str`），`str/String → literal` 需要驻留池查找（`get_literal`/`create_literal`），绝不可能隐式兼容；<br>2. 将拥有值 `Vec<T>`、`String` 和定长数组 `[N]T` 到借用视图 `[]T`、`str` 的**借用产生操作**定义为静默类型兼容，导致任何类型兼容位置都暗藏借用边。 |
| [`core/01 §2` 表](../specs/core/01_types.md#L116) | `[N]T`：“可零成本降级为 `[]T`” | 定长数组 `[N]T` 按值拷贝是 `TrivialCopy`，但降级为 `[]T` 是**借用宿主数组位置**（`Origin = PlaceRoot(a)`）；隐式降级使得同一表达式 `a` 在不同去向类型下具有截然不同的值/借用语义。 |
| [`core/01 §3` & `§3.3`](../specs/core/01_types.md#L145-L197) | `§3`：“子类型退化格：`literal <: String <: str`（零成本向上退化）”；`§3.3`：“`literal` 与 `String` 零成本退化为 `str`” | `literal → String` 与 `literal → str` 均指向 `.rodata` 静态池（`Origin = {Static}`，不产生对局部变量的借用），而 `String → str` 产生对 `String` 绑定的借用冻结（`Origin = PlaceRoot(s)`），把二者混入同一退化链掩盖了借用边界。 |
| [`next/10` 表 4](../specs/next/10_builtins_registry.md#L195-L214) | `Vec<T>` 有 `as_slice(self) -> []T`，`String`/`str`/`literal` 有 `as_str(self) -> str`，但 **`[N]T` 没有 `as_slice`** | 取消 `[N]T → []T` 隐式降级后，若不登记 `[N]T.as_slice(self) -> []T`，用户只能写 `a[0..N]`（重复写长度 `N` 且需走区间边界检查）。 |
| [`core/03 §3.1` 第 2 条](../specs/core/03_views_and_origin.md#L129)<br>[`next/01 §2.1` 第 1 条](../specs/next/01_traits_and_generics.md#L263) | 2026-11-05 R14 写入：“只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。” | 1. **物理 ABI 失真**：按 `next/01 §2.1`，栈 `dyn Trait` 是 16B `{ data_ptr: *void, vtable_ptr }`，`data_ptr` 只能放一个指针——指向源值 `x` 的栈槽地址 `&x`。当 `x` 是 `Vo { s: []i64 }`、`Sv { t: str }`、`[]i64` 或 `str` 时，`data_ptr` 指向栈槽 `x`，`x` 出作用域或被覆写后 `data_ptr` 立即悬垂；<br>2. **检查器与 `jrt` 双双失守**：`jrt.dynOf` 只对 `[]T` 拆包、对 `str` 未拆包，导致 `Sv { t: "abcdefg" }` 擦除为 `dyn Tq` 后返回在检查器放行而 `jrt` 报 `UAF`；同时 `jrt.dynOf` 对 `viewOnlyRecord` 暗中执行 `this.copy(inner)`，掩盖了覆写宿主 `r = ...` 后的 `STALE_REF`。 |

### 1.2 不收敛报告与基线实测（`f9d9381` / `a84e79d`）

根据 [R15 不收敛报告](../../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §2–§4 及本提案在导出副本上的实测，上述两条规则造成的系统性后果如下：

1. **转换网格（[`docs/tests/2026-11-05_conversion_grid.py`](../../../../tests/2026-11-05_conversion_grid.py)，649 个正向合法组合 + 264 个负向破坏组合）**：
   - 在 5 类转换（`arr2slice`、`slice2dyn`、`str2dyn`、`view2dyn`、`rec2dyn`）× 13 类去向 × 11 种表达式形状中，仅因 `GroupExpr`、`IfExpr`、`MatchExpr`、`??` 与去向位置组合，`decl_check`、`ownership_checker`、`gen.ts` 在 `arr2slice` 和 `*2dyn` 上反复出现漏报（运行期 `UAF`/`STALE_REF` 违例 25 条）与 `illtyped`（92 条）。
   - `gen.ts` 为支持 `[N]T → []T` 隐式降级在 [`gen.ts:694-702`](../../../../../compiler/src/backend/js/gen.ts#L694-L702) 定义了 `demoteSlice`，并散落了 **14 处调用**（[`gen.ts:861,883,1685,1746,1779,1875,2243,2563,2648,3296,3338,3341,3380,3391`](../../../../../compiler/src/backend/js/gen.ts#L861)）；`ownership_checker.ts` 维护了 `armOrg` 与 `armOrgArr` 两本账（[`ownership_checker.ts:206-209,325-350`](../../../../../compiler/src/verify/ownership_checker.ts#L206-L209)）。
2. **栈 `dyn` 来源四分法的实测漏洞**：
   - **检查器现状漏报 `UAF`（`P25-G2-N1`）**：`struct Sv { t: str }` 只含 `str` 视图字段，函数 `fn g() -> dyn Tq { val r: Sv = Sv { t: "abcdefg" }; return r }` 被检查器放行（`viewOnlyRecord(Sv) = true`，不加 `local:r` 令牌，只继承 `"abcdefg"` 的 `Static`），但 `jrt` 执行 `d.q()` 报 **`violation: [UAF] 位置 r 的存储已释放`**。
   - **`jrt.dynOf` 暗中复制/拆包掩盖的 28～29 格 `E28` 违例**：在导出副本中仅将 `jrt.dynOf` 改为统一取位置引用 `Loc`（删除 `isView` 拆包与 `viewOnlyRecord` 复制，即 S3），`E28` 类型矩阵立即暴露出 **28 格 `accept_bad`（检查器放行、`jrt` 报 `UAF` 或 `STALE_REF`；若把字面量 `"abc"` 也塞入语句临时槽则再加 `r12/r2/str` 共 29 格）**，覆盖 `r13/{b-J1, b-J13, b-J14, b-J16, b-J10, b-J10b, b-J10c, b-J22, b-J25}`（9 格）与 `r14/{J1, J2, J3, J4, J5, J8, J10, J11, J12, J14, J15, J17, J18, T6, T7, J40, J41, J42, J44}`（19 格）。
3. **块内局部绑定经分支尾值逃逸（`R15-B6`）**：
   - 在 `val t: []i64 = if c { var a: Vec<i64> = mkv7(); a.as_slice() } else { v.as_slice() }`（`P25-G3-N1`）或 `gslice(match n { 0 -> { val q: [2]i64 = [7, 2]; q[0..2] } _ -> { r } })`（`P25-G3-N2`）中，块内局部 `a` / `q` 在臂块出口析构，但其视图令牌流向了块外绑定 `t` 或外层调用 `gslice`，现状检查器 0 诊断放行，`jrt` 分别报 **`[STALE_REF]`** 与 **`[UAF]`**（`2026-11-05_r15_probes.cases` 中 `NK*` 族 62 条探针有 17 条触发运行期违例）。

### 1.3 设计取舍（A / B / C 三角核对，[`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 第 1 步第 2 项）

按 `AGENTS.md` §4 与 `MEMORY.md` §2 的 A（低心智负担）/ B（分层 L0 静态安全硬保证）/ C（零成本优化目标）三角评估本提案的取舍：

| 维度 | 取舍与收益 / 代价分析 |
| :--- | :--- |
| **A（编码心智负担）** | • **显式转换代价**：取消 `[N]T → []T`、`Vec<T> → []T`、`String → str` 后，跨越“拥有值/定长数组 → 借用视图”边界须多写一次 `.as_slice()` 或 `.as_str()`；统一栈 `dyn` 来源后，非字面量的临时视图右值（如 `v.as_slice()`）不能直接赋给超语句寿命的栈 `dyn` 变量（须先绑定具名变量 `val s = v.as_slice(); val d: dyn Tq = s`，Q8）。<br>• **心智负担净收益**：借用产生点与栈槽取址点 **100% 局部可见**（所见即所得），AI 与人类读者无需根据远端形参或外层分支类型反推“此处是否暗中冻结了源变量或借用了临时槽”；同时保留 `literal → str` 与 `literal → String`（Q2）及 `literal → dyn`（Q7）零成本退化，高频字符串字面量传参/初始化/擦除**零额外书写负担**（实测 `library/` 与 `benchmarks/` 71 个文件 0 处需要改动）。 |
| **B（L0 形式化安全硬保证）** | • 彻底堵死 `Sv`、`Vo`、`[]T`、`str` 擦除为栈 `dyn` 时的栈槽悬垂（`UAF`）与宿主覆写失效（`STALE_REF`，共关闭 `E28` 中 28 格隐藏违例），堵死块内局部视图经 `if`/`match` 臂尾逃逸（`R15-B6`）；<br>• 消除检查器与 `jrt` 的分类特判分裂，使静态规则与参考执行裁判严格同构，满足 `P-22` 默认拒绝（fail-closed）与 $\Omega_{\text{strat}}$。 |
| **C（零成本实现目标）** | • `[N]T.as_slice()`、`Vec<T>.as_slice()`、`String.as_str()` 在 C99 下均编译为 $O(1)$ 构造 16B `{ ptr, len }` 胖指针；<br>• 栈 `dyn Trait` 统一为 16B `{ data_ptr: &x, vtable_ptr }`（字符串字面量的 `data_ptr` 指向 `.rodata` 中的静态 16B `str` 头），无需在运行期按类型拆包或深拷贝记录，100% 零运行期拷贝开销。 |

---

## 2. 规则定义

### 2.1 规则组 1：取消视图隐式构造与字符串退化格修正（§9.2，Q2、Q3、Q9、Q10）

#### 2.1.1 核心规则（VC-1 ～ VC-5）

1. **VC-1（禁止隐式构造借用视图）**：
   - 取消 `[N]T → []T`、`Vec<T> → []T`、`String → str` 三条隐式转换；
   - `str → String`、`str → literal`、`String → literal` 同样不作隐式转换；
   - 构造切片或字符串视图必须写出显式转换点：
     - `[N]T` 到 `[]T`：`a.as_slice()`（全切片，新增内建方法，见 VC-3）或区间下标 `a[i..j]` / `a[i..=j]`；
     - `Vec<T>` 到 `[]T`：`v.as_slice()` 或区间下标 `v[i..j]` / `v[i..=j]`；
     - `String` 到 `str`：无错全视图写 `s.as_str()`，区间下标写 `s[i..j]` / `s[i..=j]`（注：`s.slice(start, len)` 返回 `str ! StrError`，见 `next/10` 第 165、179 行，调用点需配合 `?` 或 `catch` 解包后才得到 `str`）；
     - `str` / `literal` 到 `String`：`String.from_str(s)` 或 `s.to_string()`。
2. **VC-2（保留 `literal` 零成本向上退化，修正字符串退化格，回答 Q2）**：
   - 保留 `literal → str` 与 `literal → String` 两条隐式兼容；
   - 将 [`core/01 §3`](../specs/core/01_types.md#L145) 的字符串退化关系由线性链 `literal <: String <: str` 修正为以 `literal` 为底的二分支半格：
     $$\texttt{literal} <: \texttt{String}, \qquad \texttt{literal} <: \texttt{str}$$
     其中 `String` 与 `str` **互不兼容**（`String ≮: str` 且 `str ≮: String`）；
   - **安全与公理依据**：`literal` 指向编译期 `.rodata` 静态驻留池（或进程级不可变动态驻留池），其二级位域 `tag = 0b00`（`is_rc = 0`）与 `str` 及 `String` 的 `0b00` 字面量态**二进制逐位同构**（`core/01 §3.1–§3.3`）。因此 `literal → str` 的 `Origin = {Static}`，不借用任何栈或堆宿主位置；`literal → String` 是 `0b00` 态按位复制（`retain`/`release` 均为空操作），零堆分配、零借用产生。保留这两条转换完全不触及借用视图分析。
3. **VC-3（登记 `[N]T.as_slice(self) -> []T` 内建方法）**：
   - 在 [`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) 表 4（`scalars.jni` 归属）为定长数组 `[N]T` 新增实例方法：
     - 签名：`pub fn as_slice(self) -> []T ensures result.len() == N`
     - 接收者模式：`self`（只读借用）
     - 返回视图源：`retView = selfPlace`（调用点 `a.as_slice()` 的 `Origin = PlaceRoot(a)`，在结果视图存活期内冻结宿主位置 `a`，并在返回/逃逸检查中按 `Place(a)` 判定；若 `a` 是非位置右值临时表达式如 `[1, 2].as_slice()`，则 `PlaceRoot` 取 `Temp_stmt`，受 `core/03 §3.4` 语句级临时对象封锁约束）。
4. **VC-4（方法接收者不隐式转换，回答 Q3、Q10）**：
   - 当方法调用 `recv.m(...)` 的接收者 `recv`（或一层 `heap` 自动脱壳后的目标类型，[`core/02 §2.5`](../specs/core/02_ownership_and_borrowing.md)）为 `[N]T` 或 `Vec<T>` 时，只查找 `[N]T` 或 `Vec<T>` 自身的内建方法与匹配的 `impl` 块（按 [`next/01 §1.5`](../specs/next/01_traits_and_generics.md) IT-2 实例匹配），**绝不隐式降级去查找 `[]T` 的内建方法或 `impl ... for []T`**；
   - 同理，`String` 作接收者时不回退查找仅定义在 `impl ... for str` 上的用户方法，`literal` 作接收者时按 `next/10` 表 4 已为 `literal` 显式登记的完整方法表（及匹配 `literal` 的 `impl`）分派；
   - *与现状的关系（回答 Q10）*：现状编译器对 `[N]T`、`Vec<T>` 调 `impl ... for []T`（探针 `G1-N12`、`RCV-Vec-slice-impl`）以及 `String` 调 `impl ... for str`（探针 `RCV-String-str-impl`）**本来就已经拒绝**（报 `E0348, E0339`），且 `[N]T`、`Vec<T>`、`String` 的内建方法已在 `next/10` 表 4 各自独立登记；本条在规范中将其明确固化为不变量，未找到匹配方法时统一报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**。
5. **VC-5（全语法位置一致性——普通兼容位之外的 5 类位置，回答 Q7～Q10）**：
   除 [`core/01 §1.4` 第 1 条](../specs/core/01_types.md#L74) 列出的普通声明类型兼容位（`val`/`var` 标注初值、赋值右值、函数/方法/闭包实参、`return` 值、结构体/枚举构造字段与位置初始化项、字段默认值）外，以下 5 类语法位置同样严格遵守 VC-1～VC-2：

| # | 语法位置 | `P-25` 精确定义 | 典型正例 / 反例 |
| :-: | :--- | :--- | :--- |
| 1 | **二元运算符与相等/比较公共类型** | • 相等/关系比较（`==`、`!=`、`\<`、`<=`、`>`、`>=`）与内建字符串拼接 `+`（[`next/10` 表 4](../specs/next/10_builtins_registry.md#L166-L192) 内建算符登记与 [`decl_check.ts:5912-5978` `checkBinaryCompat`](../../../../../compiler/src/verify/decl_check.ts#L5912-L5978) 要求两侧同为字符串类型且经 `compat` 双向兼容，无跨类型 `(String, str)` 内建或 `@operator("+")` 签名）要求两侧存在公共兼容类型 $C$（$T_a \preceq C$ 且 $T_b \preceq C$）或匹配显式 `@operator` 签名；<br>• `String` 与 `str` 无公共兼容类型，直接比较 `s_String == s_str` 或拼接 `s_String + s_str` 报 **`E0345`**（须写 `s_String.as_str() == s_str` 或 `s_String + String.from_str(s_str)`）；<br>• `literal` 与 `String` 的公共类型为 `String`，`literal` 与 `str` 的公共类型为 `str`，故 `s_String == "lit"`、`s_str == "lit"`、`s_String + "lit"` 均合法。 | ✅ `s_str == "ok"`<br>✅ `s_String == "ok"`<br>❌ `s_String == s_str`（`E0345`）<br>❌ `s_String + s_str`（`E0345`）<br>❌ `[1, 2] == sl`（`E0345`） |
| 2 | **`if` / `match` / `??` 分支汇合类型（join）** | • 若外层上下文提供了期望类型 $W$（如 `val x: str = if c { "a" } else { s_str }`），各分支尾表达式分别按兼容关系 $T_{\text{arm}} \preceq W$ 校验；<br>• 若无外层期望类型（如 `val x = if c { e1 } else { e2 }`），序列与字符串分支仅允许同型汇合或 `(literal, str) → str`、`(literal, String) → String`（注：可空类型 `(T, T?) → T?` 与 `(T, null) → T?` 沿用 `core/01 §1.4` 既有规则，非本提案变更）；<br>• `(String, str)`、`([N]T, []T)`、`(Vec<T>, []T)` **不存在公共汇合类型**，无论有无外层标注均报 **`E0345`**。 | ✅ `val x = if c { "a" } else { s_str }`（定型为 `str`）<br>❌ `val x: str = if c { s_String } else { s_str }`（`E0345`）<br>❌ `val x: []i64 = if c { arr } else { sl }`（`E0345`） |
| 3 | **泛型类型实参推导** | 调用点从实参类型 $A$ 向形参模式 $P$ 推导类型形参时（[`decl_check.ts` `unifyForParam`](../../../../../compiler/src/verify/decl_check.ts#L2839)）：<br>• 形参为 `[]T`（`TypeSlice`）时，**只与 `[]U`（`TypeSlice`）合一**推出 `T = U`，绝不与 `[N]U`（`TypeArray`）或 `Vec<U>` 合一；传入 `[N]i64` 或 `Vec<i64>` 给 `fn g<T>(s: []T)` 时，`T` 不从该实参推出，随后实参兼容检查报 **`E0345`**；<br>• 形参为 `[N]T`（`TypeArray`）时，只与长度相等的 `[N]U`（`TypeArray`）合一。 | ✅ `g(arr.as_slice())`（推出 `T = i64`）<br>❌ `g(arr)`（`fn g<T>(s: []T)`，报 `E0345`）<br>❌ `g(vec)`（`fn g<T>(s: []T)`，报 `E0345`） |
| 4 | **位置数组字面量 `[x, y]`（`ArrayLitExpr`，Q9）** | `[e1, ..., eN]` 的唯一静态类型是定长数组 `[N]T`（[`core/01 §2`](../specs/core/01_types.md#L116)）。当期望类型为 `[N]W` 时，元素按 `W` 定向校验并检查长度等于 `N`；**当期望类型为 `[]W`（`TypeSlice`）时（包括绑定初值位 `val s: []i64 = [7, 2]` 与调用实参位 `takes_slice([7, 2])`），`[x, y]` 一律不兼容 `[]W`**，报 **`E0345`**（[`decl_check.ts:5685,5718`](../../../../../compiler/src/verify/decl_check.ts#L5685) 删去 `\|\| w.kind === "TypeSlice"` 分支；用户已确认 Q9）。 | ✅ `val a: [2]i64 = [7, 2]`<br>❌ `val s: []i64 = [7, 2]`（`E0345`）<br>❌ `takes_slice([7, 2])`（`E0345`） |
| 5 | **栈 `dyn` / `heap dyn` 擦除位（Q7、Q8）** | 具体类型值 `x: S` 进入 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` 位置时，按 `S` 的**原类型实例**查找 `impl Trait for S`（[`next/01 §2.1`](../specs/next/01_traits_and_generics.md#L254)）：<br>• `[N]T` 只匹配 `impl Trait for [N]T`，`Vec<T>` 只匹配 `impl Trait for Vec<T>`，`String` 只匹配 `impl Trait for String`，**绝不回退匹配 `impl Trait for []T` 或 `impl Trait for str`**（缺失报 **`E0512_DYN_ERASURE_WITHOUT_IMPL`**）；<br>• 字符串字面量 `"lit"`（类型 `literal`）进入 `dyn Trait` 位时，按 `core/01 §1.4` 第 3 条及 `VC-2` 可定型为实现了该 Trait 的 `str` / `String` / `literal`，且按 **Q7** 其 `.rodata` 静态头满足 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$，故 `val d: dyn Tq = "abc"`（有 `impl Tq for str`）直接合法；<br>• 非字面量的临时视图值（如 `arr.as_slice()`）按 **Q8** 满足 $\text{PlaceRoot} = \{\texttt{Temp\_stmt}\}$，存入栈 `dyn` 变量前须先绑定具名局部变量（`val s = arr.as_slice(); val d: dyn Tq = s`）。 | ✅ `val s = arr.as_slice(); val d: dyn Tq = s`<br>✅ `val d: dyn Tq = "abc"`（有 `impl Tq for str`）<br>❌ `val d: dyn Tq = arr`（无 `impl Tq for [2]i64`，报 `E0512`）<br>❌ `val d: dyn Tq = arr.as_slice()`（临时值进绑定，报 `E0207`） |

---

### 2.2 规则组 2：统一栈 `dyn` 的 `Origin`（§9.3 第 1 项，Q5、Q7、Q8）

#### 2.2.1 核心规则（DO-1 ～ DO-4）

1. **DO-1（栈 `dyn` 擦除的统一来源公式，回答 Q5、Q7、Q8）**：
   在 [`core/03 §3.1` 第 2 条](../specs/core/03_views_and_origin.md#L120) 与 [`next/01 §2.1` 第 1 条](../specs/next/01_traits_and_generics.md#L254) 规定的全部 **7 类擦除语法位置**（① `val`/`var` 绑定初始化式、② 赋值右值、③ 调用实参、④ `return` 返回值、⑤ 结构体构造字段、⑥ 枚举/错误变体载荷、⑦ 定长数组与元组字面量元素），以及包裹在这些位置内层的括号 `(e)`、`if`、`match`、`??` 分支尾表达式上，当具体类型表达式 $x$（$\text{Type}(x)$ 不是 `dyn Trait` / `mut dyn Trait`）擦除为栈 `dyn Trait` 或 `mut dyn Trait` 时，**不区分 $x$ 是非视图、纯视图（`[]T` / `str`）、只含视图的记录还是含拥有字段的复合视图**，所得栈 `dyn` 值的 `Origin` 统一定义为：
   $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
   其中 $\text{PlaceRoot}(x)$ 按 $x$ 的表达式形态分三类确定：
   - **左值位置**（局部变量 $v$、形参 $p$ 或其字段/下标投影）：$\text{PlaceRoot}(x)$ 按 [`core/03 §2`](../specs/core/03_views_and_origin.md#L83) 路径规则取其位置根令牌（局部绑定得 `{v}`，形参得 `Place(p)`，穿过视图边得该视图的 `Origin`）。按 [`core/02 §2.6`](../specs/core/02_ownership_and_borrowing.md) 与 [`core/03 §3.3`](../specs/core/03_views_and_origin.md#L147)，只读形参 $p$ 的位置令牌满足 $\text{Place}(p) \in \text{Legal}(\text{ret}) \iff \neg\text{TrivialCopy}(\text{Type}(p))$（即非 `TrivialCopy` 的 `UniqueMove`/`SharedValue` 只读形参落点为调用方位置，擦除后可返回；而标量 `i64`、纯视图 `[]T`/`str`、只含视图的记录 `Vo`/`Sv` 等 `TrivialCopy` 只读形参落点为被调方帧副本，$\text{Place}(p) \notin \text{Legal}(\text{ret})$，擦除后返回报 `E0207`）；
   - **字符串字面量**（`literal`，如 `"abc"`，回答 **Q7**）：编译器在 `.rodata` 只读数据段放置静态 16B `str` 视图头，擦除所得胖指针的 `data_ptr` 直接指向该静态头，故 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$（且 $\text{Origin}(\text{literal}) = \{\texttt{Static}\}$），不产生局部或语句级临时借用；
   - **其他非位置右值临时值**（结构体字面量 `Vo { s: ... }`、方法/函数调用返回值 `v.as_slice()` / `mk()`、区间切片 `a[0..2]`、`own` 移出表达式等，回答 **Q8**）：$\text{PlaceRoot}(x) = \{\texttt{Temp\_stmt}\}$。当该 `dyn` 被存入寿命超出本语句的位置（如绑定初值 `val d: dyn Tq = v.as_slice()`、重赋值 `d = w.as_slice()`、赋给局部变量的元组/结构体/数组元素）时，因 $\texttt{Temp\_stmt}$ 混入超语句寿命位置，按 [`core/03 §3.4`](../specs/core/03_views_and_origin.md) 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；
   - 若 $\neg\text{IsView}(\text{Type}(x))$，则 $\text{Origin}(x) = \varnothing$，公式自然退化为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x)$。
2. **DO-2（已是 `dyn` 的值按值转发，不二次套壳）**：
   当源表达式 $d$ 的静态类型已经是 `dyn Trait` 或 `mut dyn Trait`（例如 `val d2: dyn Tq = d1`、函数 `fn pass(d: dyn Tq) -> dyn Tq { return d }` 或把 `d` 传入 `dyn Tq` 形参）时，这是同类型 16B 借用胖指针的按值复制/转发，**不是从具体类型擦除**：
   $$\text{Origin}(d) = \text{Origin}_{\text{view}}(d)$$
   （对形参 `d: dyn Tq` 为 `{In(d)}`，对局部绑定 `d` 为 `d` 已记录的 `Origin`），不叠加 `Place(d)` 或 `{d}`。
3. **DO-3（`mut dyn Trait` 与 `heap dyn` / `gc dyn` 规则保持一致）**：
   - 擦除为 `mut dyn Trait` 要求源位置 $x$ 为可变左值位置（`var` 或 `mut` 形参，否则报 `E0106`）且未处于冻结/借用状态（否则报 `E0202`）；在 `mut dyn` 活跃区间（基线为绑定所在的词法块作用域，[`core/03 §3.2`](../specs/core/03_views_and_origin.md)）内，$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$ 覆盖的全部根进入 `MutBorrowed` 双向独占封锁（禁写/移交/再借 `mut` 报 `E0202`，禁直接只读访问原宿主报 `E0106`）。特别是当可变视图变量 `var s: []i64` 擦除为 `val d: mut dyn Tm = s` 时，$\{s\} \subseteq \text{Origin}(d)$，故在 `d` 的词法作用域尚未结束的同一块内直接读 `s.len()` 会报 **`E0106`**（`P25-G2-N8`）；将 `val d: mut dyn Tm = s; d.shrink()` 放入内层块 `if true { ... }` 使 `d` 先出作用域释放 `MutBorrowed`，再在块外读 `s.len()` 则合法且写透生效（`P25-G2-P2` / 探针 `G2-P2-inner`）；
   - `heap dyn Trait` 与 `gc dyn Trait` 仍拒绝任何满足 `IsView` 的具体源（含 `heap View` 与可空包装 `(heap dyn Trait)?`，报 `E0203`）。
4. **DO-4（表达力收窄说明与补救范式，回答 Q5、Q8）**：
   与 2026-11-05 的分类规则相比，统一公式 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$ 对“源本身是 `[]T`、`str` 或只含视图字段的记录（`Vo`、`Sv`）”有以下**三项有意收窄**（确保 C99 16B `{ data_ptr, vtable_ptr }` 物理布局绝对健全）：
   - **收窄 1（被调方局部或按值 `TrivialCopy` 只读形参擦除后不可直接 `return`）**：
     - 例：`fn wrap(s: []i64) -> dyn Tq { return s }`（`P25-G2-N4`）或 `fn g() -> dyn Tq { val r: Sv = Sv { t: "abcdefg" }; return r }`（`P25-G2-N1`）。
     - 原因：现状对标量形参 `fn wrap(x: i64) -> dyn Tq { return x }` 已拒绝 `E0207`（因 `TrivialCopy(i64)` 使 `Place(x) ∉ Legal(ret)`，探针 `PARAM-i64-ret`），而对非 `TrivialCopy` 的 `fn wrap(x: Big) -> dyn Tq { return x }` 接受（`Place(x) ∈ Legal(ret)`，探针 `PARAM-big-ret`）。`[]i64`、`str`、`Sv`、`Vo` 均满足 `TrivialCopy`，默认只读形参落点为被调方栈帧副本，擦除为 `dyn Tq` 时 `data_ptr` 指向被调方栈槽 `&s` / `&r`，函数返回即悬垂。统一后将既有 `TrivialCopy` 形参规则一致推广到视图类型，静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。
     - **补救写法**：① 在调用方擦除后以 `d: dyn Tq` 形参传入（`fn wrap(d: dyn Tq) -> dyn Tq { return d }`，`In(d) ∈ Legal(ret)`）；② 或直接返回具体视图类型 `-> []i64` / `-> Sv`，由调用方在自身栈帧上绑定后再擦除为 `dyn Tq`。
   - **收窄 2（擦除后在 `dyn` 存活期内禁止覆写或移交源视图变量）**：
     - 例：`var s: []i64 = v.as_slice(); val d: dyn Tq = s; s = w.as_slice(); return d.q()`（`P25-G2-N5`）或 `var r: Vo = ...; val d: dyn Tq = r; r = ...; return d.q()`（`P25-G2-N2`）。
     - 原因：`d` 的 `Origin` 含 `{s}` / `{r}`（同时含 `Origin(s)` / `Origin(r)`），`d` 存活期间 `s` 与 `r` 处于 `FrozenByView`，覆写 `s = ...` 或 `r = ...` 会改变或破坏 `d.data_ptr` 所指栈槽内容。统一后静态报 **`E0202_VIEW_INVALIDATION`**。
     - **补救写法**：要让 `d` 改指新源，先用新具名绑定承接视图再重借 `dyn` 槽本身（`val s2: []i64 = w.as_slice(); var d: dyn Tq = s; d = s2`）。
   - **收窄 3（非字面量的临时视图右值不可直接擦除进超语句寿命的栈 `dyn`，回答 Q8）**：
     - 例：`val d: dyn Tq = v.as_slice(); return d.q()`（`P25-G2-N6` / `REM-1`）、`var d: dyn Tq = s; d = w.as_slice(); return d.q()`（`P25-G2-N7` / `REM-2`）、`val t: (dyn Tq, i64) = (a.as_slice(), 1)`（`E28` `r14/J43`）。
     - 原因：现状对非视图临时值 `val d: dyn Tq = P { x: 7 }` 或 `val d: dyn Tq = mk()` 已报 `E0207`（探针 `TMP-*`）。`v.as_slice()` 产生的 16B 切片头本身同样是语句级右值临时对象（$\text{PlaceRoot} = \{\texttt{Temp\_stmt}\}$），栈 `dyn` 的 `data_ptr` 指向该临时切片头，语句结束后临时切片头销毁即悬垂。统一后与非视图临时值一致，静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（注：字符串字面量 `"abc"` 按 Q7 满足 $\text{PlaceRoot} = \{\texttt{Static}\}$，不受此限，`val d: dyn Tq = "abc"` 照常接受）。
     - **补救写法**：先绑定具名局部变量再擦除（`val s: []i64 = v.as_slice(); val d: dyn Tq = s`）；若仅在单条语句内作为调用实参消费且不随返回值逃逸（如 `td(v.as_slice())`），则临时对象存活至语句末，依然合法。

---

### 2.3 规则组 3：块出口拦截块内局部令牌与诊断码（§9.4 第 2 项，Q4）

#### 2.3.1 核心规则（BE-1 ～ BE-2）

1. **BE-1（块尾值的块出口局部令牌拦截）**：
   设词法块 $B$（包括普通语句块 `{ ... }`、`if` 的各分支块、`match` 的各臂块、`catch` 块及 `??` 右侧分支）产生块尾值 $v_{\text{tail}}$，且 $B$ 内声明的局部绑定集合为 $\text{Locals}(B) = \{ \texttt{local:}x\texttt{@}\text{seq} \mid x \text{ 在 } B \text{ 内声明} \}$（含块内 `val`/`var` 绑定、模式解构绑定及块内 `new stack` 栈帧水位令牌）。
   当 $v_{\text{tail}}$ 满足 $\text{IsView}$ 且在块出口处：
   $$\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$$
   时，$B$ 内的局部宿主在块出口先于块外消费者析构，构成非法视图逃逸。
2. **BE-2（诊断码二分支判定，回答 Q4）**：
   块出口拦截命中 $\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$ 时，按 $v_{\text{tail}}$ 的直接消费去向报诊断码：
   - **去向为函数/闭包返回（`return` 语句值，或函数体/闭包体最外层块尾隐式返回）**：报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（与 [`core/03 §3.3`](../specs/core/03_views_and_origin.md#L143) $\text{Origin}(e) \subseteq \text{Legal}(\text{ret})$ 规则统一）；
   - **去向为外层绑定初始化（`val`/`var`）、外层赋值（`=`）、结构体字段/枚举载荷/数组元组元素、或外层函数/方法/算符调用实参**（即块尾值流入块外仍存活的位置或外层调用，而块内源绑定在块出口死亡）：报 **`E0202_VIEW_INVALIDATION`**（源在结果视图活跃区间内先于视图死亡，违反 [`core/03 §3.2`](../specs/core/03_views_and_origin.md#L134) $\text{Live}(v) \subseteq \text{Alive}(S)$）。
   - *注*：若外层去向同时违反超寿命堆/全局/非视图容器驻留（如 `new heap Box { s: if c { local_vec.as_slice() } else { ... } }`），`E0203_VIEW_STRUCT_ESCAPE` 照常由去向位置规则检查；块出口对块内局部源失活报 `E0202`（去向已报错误时不重复叠报同源诊断）。

---

### 2.4 受影响规范章节的精确替换条文

本提案拍板后，S2 与 S3/S5 落地的规范条文逐字替换如下：

#### (1) [`core/01_types.md`](../specs/core/01_types.md) §1.4 第 2 条（第 80 行）与第 3 条（第 83 行）

- **第 80 行原文**：
  > - `[N]T`、`Vec<T>`、`[]T` 均兼容 `[]T`；`String`、`literal`、`str` 互相兼容（视图化与构造规则另见各卷）；
- **替换为**：
  > - `literal` 兼容 `str` 与 `String`（零成本静态池退化，§3）；`[N]T` 与 `Vec<T>` **不**隐式兼容 `[]T`（须显式写 `.as_slice()` 或区间切片 `a[i..j]`），`String` 与 `str` **互不**隐式兼容（`String → str` 须显式写 `.as_str()`，`str → String` 须显式写 `String.from_str(s)`），`str` 与 `String` 均不隐式兼容 `literal`；
- **第 83 行原文**：
  > 3. **字面量**：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量只兼容 §2 的字符串类型；`null` 只兼容可空类型；字面量进 `dyn Trait` 位时，其可定型的标量须实现该 Trait；字面量不进引用类型位（`heap T`、`heap dyn` 等须走 `new`）。无上下文归 `E0312`。
- **替换为**：
  > 3. **字面量**：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量定型为 `literal`，按本节第 2 条兼容 `literal`、`str` 与 `String`；位置数组字面量 `[e1, ..., eN]` 定型为 `[N]T`，只兼容长度相等的 `[N]T`（不直接兼容 `[]T`）；`null` 只兼容可空类型；字面量进 `dyn Trait` 位时，其可定型的标量（或字符串字面量可退化的 `str` / `String` / `literal`）须实现该 Trait；字面量不进引用类型位（`heap T`、`heap dyn` 等须走 `new`）。无上下文归 `E0312`。

#### (2) [`core/01_types.md`](../specs/core/01_types.md) §2 序列类型三级表（第 116 行）

- **第 116 行原文**：
  > | `[N]T` | `N * sizeof(T)`，内联于栈/结构体 | 编译期定长（内部关联 `Array<T, const N: isize>`，要求编译期常量 $N \ge 0$，`E0344`）；字面量 `[1,2,3]`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`（§2.1）；与 C 数组 1:1；可零成本降级为 `[]T` |
- **替换为**：
  > | `[N]T` | `N * sizeof(T)`，内联于栈/结构体 | 编译期定长（内部关联 `Array<T, const N: isize>`，要求编译期常量 $N \ge 0$，`E0344`）；字面量 `[1,2,3]`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`（§2.1）；与 C 数组 1:1；经 `.as_slice()` 或 `a[i..j]` 显式取借用切片视图 `[]T`（不隐式降级） |

#### (3) [`core/01_types.md`](../specs/core/01_types.md) §3（第 145 行）与 §3.3（第 197 行）

- **第 145 行原文**：
  > 子类型退化格：`literal <: String <: str`（零成本向上退化）。
- **替换为**：
  > 子类型退化格：`literal <: String` 且 `literal <: str`（`literal` 零成本向上退化为 `String` 或 `str`；`String` 与 `str` 之间不隐式退化，`String` 取视图写 `.as_str()`，`str` 构造拥有串写 `String.from_str(s)`）。
- **第 197 行原文**：
  > `{ ptr: *const u8, len: 62bit, tag: 2bit = 0b00 }`；`literal` 与 `String` 零成本退化为 `str`；`IsView(str)` 为真，溯源与逃逸规则见 03 卷。只读文本参数的规范写法一律是 `str`。
- **替换为**：
  > `{ ptr: *const u8, len: 62bit, tag: 2bit = 0b00 }`；`literal` 可隐式零成本退化为 `str`，`String` 经 `.as_str()` 零成本取 `str` 借用视图（不隐式退化）；`IsView(str)` 为真，溯源与逃逸规则见 03 卷。只读文本参数的规范写法一律是 `str`。

#### (4) [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §3.1 第 2 条（第 120–129 行）与 §3.2（第 141 行后，块出口局部令牌拦截）

- **第 120–129 行原文**：
  > 2. **栈 `dyn Trait` / `mut dyn Trait` 借用视图的 7 类擦除入口位置（S1.3 B3 / S1.4b-3；2026-11-05 R2-A）**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`。来源可以是非视图具体值（栈 `T` 或 `heap T`），也可以是视图（含 `[]T` 与 `str`）。来源是视图时，栈 `dyn` 的 `Origin` 继承来源视图的 `Origin`。在以下全部 **7 类语法位置**均产生擦除借用边（非视图来源的 `Origin` 取被擦除源位置的根令牌 `Place(p)` / `{x}`，临时值取 `Temp`）并执行 `impl Trait for T` 存在性校验（缺失报 `E0512_DYN_ERASURE_WITHOUT_IMPL`）。`heap dyn` / `gc dyn` 仍拒绝视图，包括 `heap` 壳里装着视图的值，可空去向（`(heap dyn Trait)?`）走同一处判定（`E0203`）。切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`：
  >    1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
  >    ……
  >    7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。
  >
  >    来源是视图时（2026-11-05）：只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。`[N]T` 擦除为 `dyn Trait` 时按数组本身查 `impl Trait for [N]T`，不隐式降级去匹配 `impl Trait for []T`；没有对应 `impl` 报 `E0512`。要用切片的 `impl`，写 `x[0..n]`。
- **替换为**：
  > 2. **栈 `dyn Trait` / `mut dyn Trait` 借用视图的 7 类擦除入口位置与统一来源公式（S1.3 B3 / S1.4b-3；2026-11-06 `P-25` 统一）**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`，物理布局为 16B `{ data_ptr: *void, vtable_ptr }`（`data_ptr` 指向被擦除源值的存储位置，next/01 §2.1）。在以下全部 **7 类语法位置**（及包裹在其内层的括号、`if`、`match`、`??` 分支尾表达式）均执行 `impl Trait for T` 实例存在性校验（缺失报 `E0512_DYN_ERASURE_WITHOUT_IMPL`；切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`；`[N]T`、`Vec<T>`、`String` 按各自原类型查 `impl`，不隐式转为 `[]T` 或 `str`，要用切片或字符串视图的 `impl` 须显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`），并对一切**具体类型源 `x`**（非 `dyn`/`mut dyn`）统一计算栈 `dyn` 的来源令牌：
  >    $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
  >    即不区分 `x` 是非视图、纯视图（`[]T` / `str`）、只含视图的记录还是含拥有字段的复合视图，栈 `dyn` 一律同时借宿主位置 `PlaceRoot(x)`（字符串字面量在 `.rodata` 有静态只读头，取 `PlaceRoot(literal) = {Static}`；其他非位置右值临时值取 `Temp_stmt`）并继承 `x` 自身的视图来源 `Origin(x)`（非视图的 `Origin(x) = \varnothing`）。当源表达式 `d` 本身已是 `dyn Trait` / `mut dyn Trait` 时，按值转发其胖指针（$\text{Origin}(d)$ 保持不变，不叠加 `PlaceRoot(d)`）。`heap dyn` / `gc dyn` 仍拒绝视图，包括 `heap` 壳里装着视图的值，可空去向（`(heap dyn Trait)?`）走同一处判定（`E0203`）：
  >    1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
  >    2. **赋值语句右值**（`d = b`）；
  >    3. **函数 / 方法 / 闭包调用位置实参**（`consume(b)`，形参为 `dyn Trait` 或含 `dyn Trait` 的复合类型）；
  >    4. **`return` 返回表达式**（`return b`，受 §3.3 返回视图溯源约束）；
  >    5. **结构体构造字面量字段初始化式**（`new Pair { d: b }`）；
  >    6. **枚举 / 错误变体构造载荷**（`Wrapper.Item(b)`）；
  >    7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。

- **在 [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §3.2 末尾（第 141 行后）新增“块出口局部令牌拦截”款**：
  > - **块出口局部令牌拦截（2026-11-06 `P-25`）**：当词法块 $B$（含普通块、`if` 分支块、`match` 臂块、`catch` 块、`??` 右支）的块尾值 $v_{\text{tail}}$ 满足 $\text{IsView}$，且 $\text{Origin}(v_{\text{tail}})$ 含有 $B$ 内声明的局部绑定令牌（$\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$，含块内 `val`/`var`、模式绑定及块内 `new stack` 帧水位）时，块内宿主在块出口先于块外消费者死亡：若 $v_{\text{tail}}$ 经 `return` 或函数/闭包体尾返回流出，按 §3.3 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；若 $v_{\text{tail}}$ 流入外层绑定、赋值、字段/载荷/数组元组元素或外层调用实参，报 **`E0202_VIEW_INVALIDATION`**。

#### (5) [`next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §2.1 第 1 条（第 263 行）

- **第 263 行原文**：
  >    来源是视图时（2026-11-05）：只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。`[N]T` 擦除为 `dyn Trait` 时按数组本身查 `impl Trait for [N]T`，不隐式降级去匹配 `impl Trait for []T`；没有对应 `impl` 报 `E0512`。要用切片的 `impl`，写 `x[0..n]`。
- **替换为**：
  >    统一来源规则（2026-11-06 `P-25`，取代 2026-11-05 分类措辞）：对一切具体源 `x`（无论非视图、`[]T`、`str`、只含视图的记录或含拥有字段的复合视图），擦除为栈 `dyn Trait` / `mut dyn Trait` 时统一取 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（字符串字面量取 `Static`，其他右值临时取 `Temp_stmt`；已是 `dyn` 的值转发保持原 `Origin`，详见 [core/03 §3.1](../specs/core/03_views_and_origin.md)）。`[N]T`、`Vec<T>`、`String` 擦除为 `dyn Trait` 时按各自原类型查 `impl Trait for [N]T` / `Vec<T>` / `String`，不隐式转为 `[]T` 或 `str`；没有对应 `impl` 报 `E0512`。要用切片或字符串视图的 `impl`，显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`。

#### (6) [`next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) 表 1（第 47 行）与表 4（第 205 行后）

- **表 1 `literal` 行（第 47 行）原文**：
  > | `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `fields: { data: ptr<u8>, len_and_tag: usize } (2P)` | 静态/驻留字面量（`literal <: String <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
- **表 1 `literal` 行（第 47 行）替换为**：
  > | `literal` | `现行` | 阶段 1 (MVP) | `string.jni` | `literal_str` | `TrivialCopy` | `fields: { data: ptr<u8>, len_and_tag: usize } (2P)` | 静态/驻留字面量（`literal <: String` 且 `literal <: str`）；禁止 `T { v }` 构造（`E0315`） | `core/01 §3.1` |
- **表 4 `[N]T` 方法区（第 205 行后，12 列依次为：类型、方法、状态、阶段、文件、泛型、参数、返回、`retView`、形态、契约、出处）新增一行**：
  > | `[N]T` | `as_slice` | `现行` | 阶段 2 (`S2.1b-3` / `P-25`) | `scalars.jni` | `T, const N: isize` | `(self)` | `[]T` | `selfPlace` | `—` | `ensures result.len() == N` | `core/01 §2`, `P-25` |
- **双路生成物（由 `node src/jenny.ts builtin-sync` 自动生成，禁止手改）**：
  - [`library/builtin/scalars.jni`](../../../../../library/builtin/scalars.jni) 的 `impl<T, const N: isize> [N]T` 块自动新增：
    `    @builtin pub fn as_slice(self) -> []T ensures result.len() == N`
  - [`compiler/src/sema/builtins.gen.ts`](../../../../../compiler/src/sema/builtins.gen.ts) 自动更新（方法总数由 351 增至 352）。

#### (7) [`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) §2（第 52、56 行）与 [`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts)（第 117 行）

- **[`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) 第 52 行（`E0202`）与第 56 行（`E0207`）原文**：
  > | `E0202` | `E0202_VIEW_INVALIDATION` | E | 现行 | core/03 §3.2 | 视图活跃期内对源 `own` / `mut` / 重赋值，冻结宿主上的违规转移 |
  > | `E0207` | `E0207_LOCAL_VIEW_RETURN_ESCAPE` | E | 现行 | core/03 §3.3、§3.4、§3.7 | 返回 Origin 含非法令牌的视图；`Temp_stmt` 经调用吸收进寿命超出本语句的位置（2026-10-28 B3 按令牌改写） |
- **替换为**：
  > | `E0202` | `E0202_VIEW_INVALIDATION` | E | 现行 | core/03 §3.2 | 视图活跃期内对源 `own` / `mut` / 重赋值，冻结宿主上的违规转移；块尾视图含块内局部令牌流入外层绑定、赋值、字段或实参（2026-11-06 `P-25`） |
  > | `E0207` | `E0207_LOCAL_VIEW_RETURN_ESCAPE` | E | 现行 | core/03 §3.3、§3.4、§3.7 | 返回 Origin 含非法令牌的视图（含块尾视图经 `return` 或函数尾逃逸）；`Temp_stmt` 混入寿命超出本语句的位置（2026-10-28 B3 按令牌改写；2026-11-06 `P-25`） |
- **[`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 第 117 行原文**：
  ```ts
  [E0345]: "值的类型与该位置不兼容：改用正确类型的值；需要窄化或跨符号时显式写 .as<T>()；可空值先窄化。",
  ```
- **替换为**：
  ```ts
  [E0345]: "值的类型与该位置不兼容：改用正确类型的值；取切片或字符串视图写 .as_slice() / .as_str()，从 str 构造 String 写 String.from_str(s)；需要窄化或跨符号时显式写 .as<T>()；可空值先窄化。",
  ```

---

## 3. 抽象机（`jrt`）语义

1. **`[N]T.as_slice(self) -> []T` 的 `jrt` 执行语义（S2）**：
   - 在 [`compiler/runtime/jrt.ts`](../../../../../compiler/runtime/jrt.ts) 的 `builtin` 方法分派（`base.k === "rec" && base.t === "[]"` 分支，紧随 `len`/`is_empty`/`get`/`get_opt`）中处理 `name === "as_slice"`：
   - 调用 `this.demote(recv, site)`，产出一个 `View`：
     `{ k: "view", sb: null, buf: null, cells, lo: 0, hi: cells.length, hostCell: root.cell, hostGen: root.cell.gen }`；
   - 当宿主数组单元 `hostCell` 出作用域析构（`hostCell.dead === true`）后通过该切片读取，触发 **`Violation("UAF")`**；当宿主数组单元被覆写或移出（`hostCell.gen !== hostGen`）后通过该切片读取，触发 **`Violation("STALE_REF")`**。
2. **栈 `dyn` 擦除 `jrt.dynOf` 的统一位置引用语义（S3，对齐 Q7、Q8）**：
   - 在 [`compiler/runtime/jrt.ts`](../../../../../compiler/runtime/jrt.ts#L1813-L1856) 中，删除 `viewOnlyRecord` 辅助方法及 `dynOf` 内按值拆包/复制的分支：
     - 删除 `if (isView(inner)) { out = inner; }`（不再把切片或 `str` 视图从宿主槽 `cur` 中拆包出来）；
     - 删除 `else if (this.viewOnlyRecord(inner)) { out = this.copy(inner); }`（不再对只含视图的记录做深拷贝）；
     - **字符串字面量的静态头语义（对齐 Q7，修复附录 C N1）**：
       - 抽象机按**被擦除的源表达式是否为字符串字面量**判定，不按槽里存的值判定（2026-11-06 `v2.2`，附录 E R1）。在 `jrt` 中，字面量源有两种到达形态，均产出指向 `.rodata` 静态头的 `View` `{ k: "view", sb, buf: null, cells: [], lo: 0, hi: sb.text.length }`，不借用任何槽：
         1. 入参 `v` 不是位置，且 `isStr(v) && v.sb.res === null`，例如实参位 `td("abc")`；
         2. 入参是位置，但解到的是语句级临时槽（`dynOf` 中已有的 `temp`，即 `<临时>`、`<右值临时>`、`<借用临时>`），且槽内 `isStr(inner) && inner.sb.res === null`，例如绑定位 `val d: dyn Tq = "abc"`，生成的代码会先把字面量放进 `<临时>` 槽。
       - **具名槽不算字面量源：** 具名局部或形参的槽里即使存的是字面量值（`var s: str = "abc"`、`fn g(s: str)` 收到 `"abc"`），被擦除的源也是位置 `s`，不是字面量。`dynOf` 把槽内值就地规范化为 `View`，使活着时能分派到 `impl Trait for str`，然后**返回 `Loc`**；`s` 出作用域报 `UAF`，`s` 被覆写报 `STALE_REF`（`P25-G2-N9`）。若只按 `isStr(inner) && inner.sb.res === null` 判定，这一类会被当成字面量产出静态视图，覆写 `s` 后 `jrt` 漏报 `STALE_REF`；
       - 对其余一切具体源（`[]T`、`str` 视图、只含视图的记录 `Vo`/`Sv`、含拥有字段的复合视图及非视图值），`dynOf` 统一令 **`out = cur`（返回指向源存储单元的 `Loc`）**；
   - **效果**：除 `.rodata` 字符串字面量产出静态 `View` 外，`dynOf(v, site, hint)` 的返回值 `out` **恒为指向被擦除源存储单元的 `Loc`**（对于已经是 `Loc` 链的 `dyn` 转发，沿用 `dynOf` 顶部的 `for (;;)` 循环解到最内层非 `Loc` 的目标宿主单元 `Loc`，与 DO-2 完全一致）：
     - 若被擦除的源绑定 `r` / `s` 所在栈帧退出后仍通过 `dyn` 访问（如 `b-J25` 中 `fn g(s: str) -> dyn Tq { val d: dyn Tq = s; return d }` 返回栈槽 `d`），或非字面量临时视图右值（如 `v.as_slice()`）在语句分号处析构后仍通过 `dyn` 访问，`this.val(out, site)` 立即检出 `cell.dead` 并报 **`Violation("UAF")`**；
     - 若被擦除的源绑定 `r` / `s` 被重赋值覆写（`r = ...` / `s = ...`，使 `cell.gen++`）后仍通过旧 `dyn` 访问，`this.val(out, site)` 立即检出 `loc.gen !== cell.gen` 并报 **`Violation("STALE_REF")`**；
     - 若被擦除的源绑定内部含切片视图 `v.as_slice()`，而底层容器 `v` 被 `own` 消费或扩容重分配，访问视图字段时 `viewCells` 立即检出 `!buf.res.live` 并报 **`Violation("STALE_REF")`**；
     - 若通过 `mut dyn Trait` 方法修改 `self`（如 `impl Tm for []i64 { fn shrink(mut self) -> i64 { self = self[0..0]; return 0 } }`），因 `out` 是指向原切片变量槽的 `Loc`，修改直接写透到调用方宿主变量 `s`（在内层块 `if true { val d: mut dyn Tm = s; d.shrink() }` 退出后读取 `s.len()` 返回 `0`，修复 `P25-G2-P2` 的写透丢失）。

---

## 4. 公理与不变式核对

逐条核对 [`core/00_memory_model.md`](../specs/core/00_memory_model.md)、[`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) 与 [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) 的安全公理与不变式：

| 公理 / 不变式 | 核对结论 | 推演说明 |
| :--- | :---: | :--- |
| **A4（视图生命周期包含：$\text{Live}(v) \subseteq \text{Alive}(S)$）** | ✅ **严格加强** | 1. 组 1 消除了“无调用点的隐式视图构造”，所有从 `[N]T`、`Vec<T>`、`String` 派生的视图均经 `.as_slice()`、`.as_str()` 或 `a[i..j]` 显式产生，由同一套方法调用 `retView = selfPlace` / 下标区间路径规则纳入 `Origin`；<br>2. 组 2 将栈 `dyn` 的来源统一为 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$，补上了 `x` 为 `[]T`、`str`、`viewOnlyRecord` 时遗漏的宿主栈槽生存期约束 $\text{PlaceRoot}(x)$（字符串字面量的静态头在 `.rodata`，$\text{PlaceRoot} = \{\texttt{Static}\}$）；<br>3. 组 3 确保块内声明的局部令牌 `{x}` 在块出口处被拦截，不会随块尾值逃逸到块外更长寿的 `Live` 区间。 |
| **A5（活跃区间源冻结：`FrozenByView`）** | ✅ **严格加强** | 当 `val s = a.as_slice()` 或 `val d: dyn Tq = x` 存活时，$\text{PlaceRoot}(a)$ 与 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$ 中的全部根均处于 `FrozenByView`，期间任何覆写、`mut` 出借、`own` 移交或 `drop` 均报 `E0202_VIEW_INVALIDATION`。 |
| **A6 / K1-I0（函数边界视图流封闭与两层摘要 `FlowImpl ⊆ FlowContract`）** | ✅ **成立** | `[N]T.as_slice(self) -> []T` 的 `retView = selfPlace` 与 `Vec<T>.as_slice`、`String.as_str` 完全同构；对栈 `dyn` 形参 `d: dyn Trait`，`In(d)` 在调用点映射为 $\text{Origin}(\text{dyn}(a_d)) = \text{PlaceRoot}(a_d) \cup \text{Origin}(a_d)$，满足 K1-T1。 |
| **A12（边界守恒，[`core/00 §11`](../specs/core/00_memory_model.md)）** | ✅ **消除 C99 不健全性** | `next/01 §2.1` 规定栈 `dyn Trait` 在 64 位目标上固定为 16B `{ data_ptr: *void, vtable_ptr: *const VTable }`，且 `heap dyn` / `gc dyn` 严禁承载 `IsView` 内容（`E0203`）。统一 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$ 后，栈 `dyn` 借用边界与 C99 物理 16B 表示 1:1 对齐，无需在运行期按类型分支拆包或拷贝。 |
| **$\Omega_{\text{strat}}$（静态可判不交运行期兜底，`P-22`）** | ✅ **成立** | 检查器不再依赖 `jrt.dynOf` 的运行期 `copy` 或 `isView` 拆包来掩盖悬垂指针；S3 先将 `jrt` 裁判收紧为位置引用，S5 在检查器侧 100% 静态拦截。 |

---

## 5. 与现有章节的关系及落地触点清单

### 5.1 规范与单一真值源触点清单（S2 / S3 / S5 同批切换）

| 规范文件 | 章节与行号 | 改动摘要 | 落地分段 |
| :--- | :--- | :--- | :-: |
| [`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md) | 表 1 第 47 行（`literal` 行）；<br>表 4 第 205 行后（`[N]T` 方法区） | 按本提案 §2.4 (6) 替换：表 1 第 47 行 `literal` 说明由 `literal <: String <: str` 改为 `literal <: String` 且 `literal <: str`；表 4 第 205 行后按 12 列格式新增 `[N]T.as_slice(self) -> []T`（`retView = selfPlace`、`ensures result.len() == N`），运行 `node src/jenny.ts builtin-sync` 双路生成 [`library/builtin/scalars.jni`](../../../../../library/builtin/scalars.jni) 与 [`compiler/src/sema/builtins.gen.ts`](../../../../../compiler/src/sema/builtins.gen.ts) | **S2** |
| [`docs/design/specs/core/01_types.md`](../specs/core/01_types.md) | §1.4 第 2 条（第 80 行）、第 3 条（第 83 行）；<br>§2 表（第 116 行）；<br>§3（第 145 行）；<br>§3.3（第 197 行） | 按本提案 §2.4 (1)–(3) 替换：废除 `[N]T → []T`、`Vec<T> → []T`、`String ↔ str` 隐式兼容，修正 `literal <: String` 与 `literal <: str` 二分支退化格，写明 `[e1, ..., eN]` 定型为 `[N]T` 不直接兼容 `[]T` | **S2** |
| [`docs/design/specs/core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) | §3.1 第 2 条（第 120–129 行）；<br>§3.2 末（第 141 行后） | 按本提案 §2.4 (4) 替换：栈 `dyn` 统一为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（保留“切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`”）；在 §3.2 末新增块出口局部令牌拦截款（返回报 `E0207`，流入外层位置/调用报 `E0202`） | **S3 / S5** |
| [`docs/design/specs/next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) | §2.1 第 1 条（第 263 行） | 按本提案 §2.4 (5) 替换：删除 2026-11-05 的 `viewOnlyRecord` 分类段落，改为引用统一公式并写明 `[N]T`、`Vec<T>`、`String` 擦除不隐式转视图 | **S3 / S5** |
| [`docs/design/specs/next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) | §2 第 52 行（`E0202`）、第 56 行（`E0207`）、第 119 行（`E0345`）、第 133 行（`E0512`） | 按本提案 §2.4 (7) 补充 `E0202`（含块尾视图局部令牌流入外层绑定/赋值/字段/实参）与 `E0207`（含块尾视图经 `return`/函数尾逃逸）判定列说明，运行 `node src/jenny.ts diag-sync` 同步（`E0345` 与 `E0512` 表项判定列已兼容，修复建议在 `decl_check.ts:117` 更新） | **S2 / S5** |

*注*：[`docs/plan/archive/s2_1b_r15_structural_plan.md`](../../../../plan/archive/s2_1b_r15_structural_plan.md) §5 A1 由验收线并行开展 R9～R14 规范回填审计，审计结论若涉及其他段落，将在合入规范时一并执行。

### 5.2 编译器、运行期（`jrt`）、矩阵与探针触点清单

| 模块 / 资产文件 | 具体函数与行号（基线 `6199f52` / `a84e79d`） | 改动内容 | 落地分段 |
| :--- | :--- | :--- | :-: |
| [`compiler/src/verify/decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) | • `FIX[E0345]`（`:117`）<br>• `unifyForParam`（`:2839-2843`）<br>• `compat` 中 `TypeSlice` 分支（`:5059-5069`）与 `STR_NAMES` 分支（`:5102`）<br>• `assertCompat` 中 `ArrayLitExpr` 分支（`:5685`、`:5718`） | • 更新 `:117` `FIX[E0345]` 修复建议（见 §2.4 (7)）；<br>• `:2841` `unifyForParam` 的 `pt.kind === "TypeSlice"` 分支删去 `\|\| ate.kind === "TypeArray"`（禁止从 `[N]T` 实参推导 `[]T` 的元素类型形参 `T`）；<br>• `:5061` 删去 `\|\| act.kind === "TypeArray"`，`:5063-5066` 删去 `lastSeg(act) === "Vec"` 分支（取消 `[N]T → []T` 与 `Vec<T> → []T`）；<br>• `:5102` 将 `if (STR_NAMES.has(w) && STR_NAMES.has(a)) return true;` 改为 `if (STR_NAMES.has(w) && STR_NAMES.has(a)) return w === a \|\| (a === "literal" && (w === "str" \|\| w === "String"));`（保留 `literal → str/String`，取消 `String ↔ str` 与 `str/String → literal`）；<br>• `:5685, 5718` 的 `ArrayLitExpr` 分支删去 `\|\| w.kind === "TypeSlice"`（禁止位置数组字面量 `[x, y]` 进入 `[]T` 位）。 | **S2** |
| [`compiler/src/backend/js/gen.ts`](../../../../../compiler/src/backend/js/gen.ts) | • `demoteSlice` 定义（`:694-702`）<br>• 全部 **14 处调用**（`:861, 883, 1685, 1746, 1779, 1875, 2243, 2563, 2648, 3296, 3338, 3341, 3380, 3391`） | 删除 `demoteSlice` 方法及其全部 14 处调用；切片视图只在显式 `.as_slice()` 或区间下标 `a[i..j]` 处生成。<br>*回归观察项（附录 A.5 #5）*：探针 `STR-concat`（`val b: String = a + String.from_str("cd")`）在现存 `jrt` 下报 `[LEAK] strbuf String`，列入 S2 回归观察项排查临时 `String` 释放。 | **S2** |
| [`compiler/runtime/jrt.ts`](../../../../../compiler/runtime/jrt.ts) | • `builtin` 中定长数组分支（`:3378-3401`）<br>• `viewOnlyRecord` 与 `dynOf`（`:1813-1856`） | • **S2**：在 `base.k === "rec" && base.t === "[]"` 的内建方法分派中新增 `if (name === "as_slice") return this.demote(recv, site);`；<br>• **S3**：在 `dynOf` 中只删除 `if (isView(inner)) out = inner;` 与 `else if (this.viewOnlyRecord(inner)) out = this.copy(inner);` 及 `viewOnlyRecord` 方法，静态串字面量只在源为非位置右值或语句临时槽（`temp`）时产出静态 `View`；具名槽内的静态串就地规范化为 `View` 后返回 `Loc`；其余一律令 `out = cur`（返回 `Loc`，见 §3 第 2 条，`v2.2`）。 | **S2**（`as_slice`）<br>**S3**（`dynOf`） |
| [`compiler/src/verify/ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts)<br>（S4 收为 `verify/borrow_cfg`） | • `dynEraseOrigin`（`:270-278`）<br>• `armOrgArr` 与 `[N]T → []T` 降级分支（`:208-209, 324-350, 1281-1290, 2147-2153`）<br>• `collectOriginIn` 与 `mapTok` 的 `dyn` 分支（`:311-320, 2138-2146`）<br>• `recordHasStorage` / `viewOnlyRecord`（`:1787-1808`）<br>• 块出口局部令牌拦截（`checkBlock` / `checkBranch`） | • 删除 `[N]T → []T` 隐式降级溯源分支与 `armOrgArr`；<br>• `dynEraseOrigin` 对字符串字面量（`peeled.expr.kind === "literal" && peeled.expr.lit === "string"`，[`hir/core_ast.ts:37`](../../../../../compiler/src/hir/core_ast.ts#L37)）产出 `"static"`（Q7），其余非位置右值产出 `"temp"`（Q8）；<br>• 删除 `recordHasStorage` / `viewOnlyRecord` 分类豁免，对一切非 `dyn`/`mutdyn` 具体源统一执行 `dynEraseOrigin(e, out)` 并并入 `Origin(e)`；<br>• 在块出口检查块尾值 `Origin` 是否含本块局部令牌，返回位报 `E0207`，其余去向报 `E0202`（配合 S5 的 `checkExprWithWant` 与单一递归 `originOf` 落地）。 | **S2 / S5** |
| [`compiler/tools/soundness_matrix.ts`](../../../../../compiler/tools/soundness_matrix.ts) | • `demoteSrc`（`:120`）<br>• `xtype` 合法对（`:1233`）<br>• `r11m1/ret/call`（`:2095`）<br>• `r14d/dyn/*`（`:2592, 2607`）<br>• `r14d/arr/*`（`:2630-2645`） | • **S2**：`:120` `demoteSrc` 的 `e: "a"` 改为 `e: "a.as_slice()"`；`:1233` `xtype` 删去 `String ↔ str`、`Vec<T> → []T`、`[N]T → []T`（4 格转 `reject E0345`）；`:2630-2645` `r14d/arr/{if,match,or}/{bind,asg,field,arg}` 12 格由 `ok` 改为 `rej(..., "E0345")`；<br>• **S5**：`:2095` `r11m1/ret/call` 期望改为 `rej(..., "E0207")`；`:2592` `r14d/dyn/vo` 的 `borrows` 由 `false` 改为 `true`（8 格 `write`/`own` 转 `rej(..., "E0202")`），`:2607` 的 `asg` 入口初值 `Vo { s: a.as_slice() }` 先绑定局部 `val r0: Vo = ...; var d: dyn Tq = r0; d = r;`。 | **S2 / S5** |
| 历史探针与语料文件 | • [`compiler/tests/spec_corpus/`](../../../../../compiler/tests/spec_corpus)（6 条）<br>• [`docs/tests/2026-11-05_r13_probes.cases`](../../../../tests/2026-11-05_r13_probes.cases)（9 条）<br>• [`docs/tests/2026-11-05_r14_probes.cases`](../../../../tests/2026-11-05_r14_probes.cases)（组 1 7 条 + 组 2 20 条）<br>• [`docs/tests/2026-11-05_r15_probes.cases`](../../../../tests/2026-11-05_r15_probes.cases)（`ND*`、`NK*`） | • **S2**：更新 6 条语料（见 §7.1）及 `r14_probes.cases` 中 `I13, I14, I20, I22, I23, I25, I26` 的期望为 `拒绝`；<br>• **S5 / S6**：更新 `r13_probes.cases` 中 9 条（`b-J1, b-J13, b-J14, b-J16, b-J10, b-J10b, b-J10c, b-J22, b-J25`）、`r14_probes.cases` 中 20 条（19 条 `accept_bad` + `J43`）及 `r15_probes.cases` 中对应探针的期望为 `拒绝`。 | **S2 / S5 / S6** |

*范围边界说明*：[`2026-11-05_s2_1b_3_convergence_report.md`](../../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9.3 第 2 项（`checkExprWithWant` 7 类去向递归结构）与 §9.4 第 1、3 项（`originOf` 单一递归及 `evalSiblings` 同级字段借用修复）属编译器实现重构设计，按 [`s2_1b_r15_structural_plan.md`](../../../../plan/archive/s2_1b_r15_structural_plan.md) 由 S0 和 S4/S5 的专项设计文档承载，不在本语言提案内展开。

### 5.3 回测反查（严格对照 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2）

按 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2 原表逐行反查受影响规范位置的关联公理与必跑套件，并单列本提案追加的专项套件：

| 规范位置（[`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2 原行） | 公理（原表） | 套件（原表） | 本提案追加必跑套件 |
| :--- | :--- | :--- | :--- |
| `core/01 §1.4（类型兼容、下标与索引类型）` | A4 | E16（E0345 语料）、E28 | E9、[`2026-11-06_p25_review_probes.cases`](../../../../tests/2026-11-06_p25_review_probes.cases) |
| `core/01 §2（下标与空间）` | A8 | E9、E14 | E16、E27、E28 |
| `core/03 §2、§3.3、§3.3a（来源令牌、路径规则、返回与 mut 去向）` | A4、A6 | E14、E27 | E16（E0207 语料）、E18、E20、E22、E23、E28 |
| `core/03 §3.1、§3.4、§3.5（寿命、临时值、闭包）` | A6 | E14、E27 | E16、E18、E20、E23、E28 |
| `core/03 §3.2（冻结）` | A5 | E14 | E16（E0202 语料）、E22、E23、E27、E28 |
| `next/01 §1.4、§2.1（trait 兼容校验、空块盖章、三态 dyn 擦除）` | A4、A12（含 K5 J9、J14） | E16（E0507 / E0508 / E0511 / E0203 / E0205 语料）、E14、E29 | E16（E0512 语料）、E18、E20、E25、E28 |
| `next/08（诊断登记）` | 按诊断归属（K0 §6） | E2、E11、E16、E29 | — |
| `next/10（内建登记）` | A1、A4、A12 | E9、E16、E25、E26 | E20 |

---

## 6. 正反例表（含 `6199f52`/`a84e79d` 基线与原型变异实测）

以下 **38 个可独立运行的正反例**（组 1 共 22 例 `P25-G1-*`，组 2 共 12 例 `P25-G2-*` 含评审补入的临时值、字面量、`mut dyn` 词法块作用域及具名 `str` 槽覆写 5 例，组 3 共 4 例 `P25-G3-*`）均已在基线 `6199f52`（编译器与 `a84e79d` 相同）及导出副本的原型变异下完成实测验证（复现脚本与探针见 [`docs/tests/2026-11-06_p25_review_probes.cases`](../../../../tests/2026-11-06_p25_review_probes.cases) 及 §7.0）。按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 第 1 步第 4 项与铁律 7，“现状”与“落地后”均按**检查器**与 **`jrt`** 分列；组 3 检查器改动归 S5，标注为“目标值（待 S5 实测）”。

### 6.1 汇总对照表

| 编号 | 规则组与测试要点 | 现状（检查器）<br>（`a84e79d` 实测） | 现状（`jrt`）<br>（`a84e79d` 实测） | 落地后（检查器）<br>（S2 / S3+S5 原型实测） | 落地后（`jrt`）<br>（S2 / S3 原型实测） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P25-G1-N1** | `[N]T → []T` 绑定初值隐式转换（`val s: []i64 = a`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P1** | `[N]T` 显式调用 `a.as_slice()` | **拒绝 `E0348, E0339`**（未登记） | `illtyped: 未定义的方法 rec.as_slice` | **接受** | **`pass`**（返回 `7`） |
| **P25-G1-N2** | 局部 `[N]T` 经 `a.as_slice()` 从函数 `return` 逃逸 | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0207`** | `violation: [UAF]` |
| **P25-G1-N3** | `val s = a.as_slice()` 存活期内覆写宿主 `a = [9, 9]` | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0202`** | `violation: [STALE_REF]` |
| **P25-G1-N4** | `Vec<T> → []T` 实参位隐式转换（`take_slice(v)`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P2** | `Vec<T>` 显式调用 `take_slice(v.as_slice())` | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-N5** | `String → str` 实参位隐式转换（`take_str(s)`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P3** | `String` 显式调用 `take_str(s.as_str())` | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-N6** | `str → String` 绑定初值隐式转换（`val x: String = s`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P4** | `str` 显式调用 `String.from_str(s)` | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-P5** | `literal → str` 与 `literal → String` 隐式兼容保留（Q2） | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-N7** | `String == str` 直接判等（无公共兼容类型） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P6** | `String == "lit"` 与 `str == "lit"` 直接判等 | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-N8** | `if c { s_String } else { s_str }` 分支汇合 | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-N9** | `if c { arr } else { sl }` 分支汇合（去向 `[]i64`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P7** | `if c { "lit" } else { s_str }` 与 `if c { "lit" } else { s_String }` 汇合 | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G1-N10** | 泛型 `fn g<T>(s: []T)` 传入 `[2]i64`（禁止 `[N]T` 推导 `[]T`） | 接受 | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-P8** | 泛型 `fn g<T>(s: []T)` 传入 `a.as_slice()` | 拒绝 `E0348, E0339` | `illtyped` | **接受** | **`pass`** |
| **P25-G1-N11a** | 数组字面量赋给切片绑定 `val s: []i64 = [7, 2]; return s[0]`（`G1-N11`） | **拒绝 `E0207`**（现状按临时值拦） | `violation: [UAF]` | **拒绝 `E0345`**（类型层直接拦） | `violation: [UAF]` |
| **P25-G1-N11b** | 数组字面量直接作切片实参 `g([7, 2])`（`G1-N11b`，Q9） | **接受** | `pass` | **拒绝 `E0345`** | `pass`（静态已拒） |
| **P25-G1-N12** | `[2]i64` 接收者调用 `impl ... for []i64` 方法（Q3） | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0339`** | `illtyped` |
| **P25-G1-N13** | `[2]i64` 擦除为 `dyn Tq`（仅有 `impl Tq for []i64`） | 拒绝 `E0512` | `illtyped` | **拒绝 `E0512`** | `illtyped` |
| **P25-G2-N1** | 只含 `str` 的 `Sv { t: "abcdefg" }` 局部变量擦除为 `dyn Tq` 后 `return` | **接受（漏报！）** | **`violation: [UAF] 位置 r 的存储已释放`** | **拒绝 `E0207`** | **`violation: [UAF]`** |
| **P25-G2-N2** | 只含 `[]i64` 的 `Vo` 局部变量擦除为 `dyn Tq` 后覆写 `r = ...` 再读 `d` | **接受（漏报！）** | `pass`（旧 `jrt` 暗中 `copy` 掩盖） | **拒绝 `E0202`** | **`violation: [STALE_REF]`** |
| **P25-G2-N3** | `Vo { s: v.as_slice() }` 擦除为 `dyn Tq` 后消费底层容器 `kv(own v)` | 拒绝 `E0202` | `violation: [STALE_REF]` | **拒绝 `E0202`** | **`violation: [STALE_REF]`** |
| **P25-G2-N4** | 只读切片形参 `fn wrap(s: []i64) -> dyn Tq { return s }`（Q5 收窄 1） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0207`** | **`violation: [UAF]`** |
| **P25-G2-N5** | 局部切片 `var s: []i64` 擦除为 `val d: dyn Tq = s` 后覆写 `s = ...`（Q5 收窄 2） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0202`** | **`violation: [STALE_REF]`** |
| **P25-G2-N6** | 临时切片右值直接擦除进绑定 `val d: dyn Tq = v.as_slice()`（`REM-1`，Q8 收窄 3） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0207`** | **`violation: [UAF]`** |
| **P25-G2-N7** | 临时切片右值直接重赋给 `var d: dyn Tq = s; d = w.as_slice()`（`REM-2`，Q8 收窄 3） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0207`** | **`violation: [UAF]`** |
| **P25-G2-N8** | `var s: []i64` 擦除为 `val d: mut dyn Tm = s` 后同块内 `d` 未出作用域直接读 `s.len()`（`G2-P2`，DO-3） | **接受**（旧规则未锁 `s`） | `pass`（返回 `1`，写透丢失） | **拒绝 `E0106`**（`s` 处于 `MutBorrowed`） | `pass`（返回 `0`） |
| **P25-G2-N9** | 存字面量的具名 `str` 变量擦除后覆写：`var s: str = "abc"; val d: dyn Tq = s; s = "wxyz"; return d.q()`（`STRSLOT-overwrite`，附录 E R1） | 接受 | `pass`（返回 `3`） | **拒绝 `E0202`** | **`violation: [STALE_REF]`** |
| **P25-G2-P1** | `Vo` 与 `[]i64` 先绑定具名变量，在宿主存活且未覆写期内擦除为 `dyn Tq` 读取 | 接受 | `pass` | **接受** | **`pass`** |
| **P25-G2-P2** | 内层块 `if true { val d: mut dyn Tm = s; d.shrink() }` 写透回 `s`，块退出后再读 `s.len()`（`G2-P2-inner`） | 接受 | **`pass`（返回 `1`，写透丢失！）** | **接受** | **`pass`（返回 `0`，写透生效！）** |
| **P25-G2-P3** | 字符串字面量直接擦除进栈 `dyn`：`val d: dyn Tq = "abc"`（`LIT-dyn-str-impl`，Q7） | 接受 | `pass` | **接受** | **`pass`**（返回 `3`） |
| **P25-G3-N1** | `if` 臂内局部 `Vec` 的 `.as_slice()` 流入外层绑定 `val t: []i64`（Q4） | **接受（漏报！）** | **`violation: [STALE_REF]`** | **拒绝 `E0202`（目标值，待 S5 实测）** | **`violation: [STALE_REF]`** |
| **P25-G3-N2** | `match` 臂内局部 `[2]i64` 的切片流入外层调用实参 `gslice(...)`（Q4） | **接受（漏报！）** | **`violation: [UAF]`** | **拒绝 `E0202`（目标值，待 S5 实测）** | **`violation: [UAF]`** |
| **P25-G3-N3** | `return if c { val q: [2]i64 = [7, 2]; q.as_slice() } else { r }`（Q4） | 拒绝 `E0207`（用 `q[0..2]` 测） | `violation: [UAF]` | **拒绝 `E0207`（目标值，待 S5 实测）** | **`violation: [UAF]`** |
| **P25-G3-P1** | `if` 臂内读取外层 `Vec` 的 `.as_slice()` 流入外层绑定 `val t: []i64` | 接受 | `pass` | **接受（目标值，待 S5 实测）** | **`pass`** |

### 6.2 关键反例与正例完整代码

#### (a) 组 1：`[N]T.as_slice()`、数组字面量与显式视图构造（`P25-G1-P1` / `N1` / `N2` / `N3` / `N11a` / `N11b`）

```jenny
// ❌ P25-G1-N1：定长数组隐式进入 []T 位 —— 拒绝 E0345_TYPE_MISMATCH
fn f_n1() -> i64 {
    val a: [2]i64 = [7, 2]
    val s: []i64 = a
    return s[0]
}

// ❌ P25-G1-N11a & N11b（Q9）：位置数组字面量直接进入 []T 绑定或实参位 —— 均拒绝 E0345_TYPE_MISMATCH
fn take_sl(s: []i64) -> i64 { return s[0] }
fn f_n11() -> i64 {
    val s: []i64 = [7, 2]       // E0345（现状报 E0207，落地后类型层直接拒 E0345）
    return take_sl([7, 2])      // E0345（现状放行，落地后按 Q9 拒 E0345）
}

// ✅ P25-G1-P1：显式调用 a.as_slice() —— 接受，返回 7
fn f_p1() -> i64 {
    val a: [2]i64 = [7, 2]
    val s: []i64 = a.as_slice()
    return s.len() + s[0] - 2
}

// ❌ P25-G1-N2：局部定长数组经 a.as_slice() 返回逃逸 —— 拒绝 E0207_LOCAL_VIEW_RETURN_ESCAPE
fn bad_ret() -> []i64 {
    val a: [2]i64 = [7, 2]
    return a.as_slice()
}

// ❌ P25-G1-N3：a.as_slice() 存活期内覆写宿主数组 a —— 拒绝 E0202_VIEW_INVALIDATION
fn bad_overwrite() -> i64 {
    var a: [2]i64 = [7, 2]
    val s: []i64 = a.as_slice()
    a = [9, 9]
    return s[0]
}
```

#### (b) 组 1：字符串退化半格 `literal <: String` 与 `literal <: str`（`P25-G1-N5..N8` / `P5..P7`）

```jenny
// ✅ P25-G1-P5 & P6 & P7：literal 可隐式退化为 str 或 String，且可与二者直接判等或分支汇合
fn ok_strings(c: bool, sv: str) -> i64 {
    val s1: str = "hello"
    val s2: String = "hello"
    val j1: str = if c { "a" } else { sv }
    val j2: String = if c { "a" } else { s2 }
    if s1 == "hello" && s2 == "hello" {
        return j1.len() + j2.len()
    }
    return 0
}

// ❌ P25-G1-N5 & N7 & N8：String 与 str 互不隐式兼容、不可直接判等或分支汇合 —— 均拒绝 E0345
fn bad_strings(c: bool, s_own: String, s_view: str) -> str {
    val cmp: bool = s_own == s_view              // E0345：须写 s_own.as_str() == s_view
    return if c { s_own } else { s_view }        // E0345：须写 s_own.as_str()
}
```

#### (c) 组 2：统一栈 `dyn` 来源 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（`P25-G2-N1..N7` / `P1..P3`）

```jenny
trait Tq { fn q(self) -> i64 }
struct Sv { t: str }
impl Tq for Sv { fn q(self) -> i64 { return self.t.len() } }
struct Vo { s: []i64 }
impl Tq for Vo { fn q(self) -> i64 { return self.s[0] } }
impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }
impl Tq for str { fn q(self) -> i64 { return self.len() } }

// ❌ P25-G2-N1：只含视图的局部结构体 r 擦除为 dyn Tq 后返回
// Origin(dyn(r)) = {local:r, Static} ⊈ Legal(ret) —— 拒绝 E0207（修复现状 UAF）
fn bad_sv_ret() -> dyn Tq {
    val r: Sv = Sv { t: "abcdefg" }
    return r
}

// ❌ P25-G2-N2：只含视图的局部结构体 r 擦除为 dyn Tq 后覆写 r
// Origin(d) = {local:r, In(v)}，r 处于 FrozenByView —— 拒绝 E0202
fn bad_vo_overwrite(v: Vec<i64>, w: Vec<i64>) -> i64 {
    var r: Vo = Vo { s: v.as_slice() }
    val d: dyn Tq = r
    r = Vo { s: w.as_slice() }
    return d.q()
}

// ❌ P25-G2-N4（Q5 收窄 1）：只读切片形参 s 按值落入被调方帧槽，擦除后返回栈槽悬垂
// Origin(dyn(s)) = {Place(s), In(s)}，而 TrivialCopy([]i64) 使 Place(s) ∉ Legal(ret) —— 拒绝 E0207
fn bad_wrap(s: []i64) -> dyn Tq {
    return s
}

// ❌ P25-G2-N5（Q5 收窄 2）：局部切片变量 s 擦除为 dyn Tq 后覆写 s —— 拒绝 E0202
fn bad_slice_overwrite(v: Vec<i64>, w: Vec<i64>) -> i64 {
    var s: []i64 = v.as_slice()
    val d: dyn Tq = s
    s = w.as_slice()
    return d.q()
}

// ❌ P25-G2-N6 & N7（Q8 收窄 3）：非字面量的临时视图右值直接擦除进栈 dyn 绑定或重赋值
// PlaceRoot(v.as_slice()) = {Temp_stmt}，混入超语句寿命位置 —— 拒绝 E0207
fn bad_temp_view_into_dyn(v: Vec<i64>, w: Vec<i64>) -> i64 {
    val d1: dyn Tq = v.as_slice()        // E0207：须先写 val s = v.as_slice(); val d1: dyn Tq = s
    val s: []i64 = v.as_slice()
    var d2: dyn Tq = s
    d2 = w.as_slice()                    // E0207：须先写 val s2 = w.as_slice(); d2 = s2
    return d1.q() + d2.q()
}

// ✅ P25-G2-P1 & P3：具名绑定擦除（P1）与 .rodata 字符串字面量直接擦除（P3，Q7） —— 均接受
fn td(d: dyn Tq) -> i64 { return d.q() }
fn ok_vo_and_lit_dyn(v: Vec<i64>) -> i64 {
    val r: Vo = Vo { s: v.as_slice() }
    val d1: dyn Tq = r                   // Origin(d1) = {local:r, In(v)}
    val d2: dyn Tq = "abc"               // Q7：PlaceRoot("abc") = {Static}，Origin(d2) = {Static}
    return td(d1) + d2.q()
}

// ❌ P25-G2-N8（DO-3）：var s 擦除为 mut dyn Tm 后在同一词法块内直接读 s —— 拒绝 E0106
trait Tm { fn shrink(mut self) -> i64 }
impl Tm for []i64 { fn shrink(mut self) -> i64 { self = self[0..0]; return 0 } }
fn bad_mut_dyn_same_block_read(v: Vec<i64>) -> i64 {
    var s: []i64 = v.as_slice()
    val d: mut dyn Tm = s                // Origin(d) = {local:s, In(v)}，s 在本块内进入 MutBorrowed
    d.shrink()
    return s.len()                       // E0106：d 尚未出词法作用域，禁直接读 MutBorrowed 宿主 s
}

// ✅ P25-G2-P2（G2-P2-inner）：在内层块中借 mut dyn Tm 写透修改 s，块退出释放 MutBorrowed 后再读 s.len() —— 接受，返回 0
fn ok_mut_dyn_writethrough(v: Vec<i64>) -> i64 {
    var s: []i64 = v.as_slice()
    if true {
        val d: mut dyn Tm = s
        d.shrink()
    }
    return s.len()                       // 接受，jrt 返回 0（写透生效）
}
```

#### (d) 组 3：块出口拦截块内局部令牌（`P25-G3-N1..N3` / `P1`，回答 Q4）

```jenny
fn mkv7() -> Vec<i64> { var a: Vec<i64> = Vec.new(); a.push(own 7); return a }
fn gslice(s: []i64) -> i64 { return s[0] }

// ❌ P25-G3-N1：if 臂块内局部 Vec 的切片流入外层绑定 t —— 块出口报 E0202_VIEW_INVALIDATION
fn bad_arm_bind(c: bool, v: Vec<i64>) -> i64 {
    val t: []i64 = if c {
        var a: Vec<i64> = mkv7()
        a.as_slice()
    } else {
        v.as_slice()
    }
    return t[0]
}

// ❌ P25-G3-N2：match 臂块内局部定长数组的切片流入外层调用实参 —— 块出口报 E0202_VIEW_INVALIDATION
fn bad_arm_arg(n: i64, r: []i64) -> i64 {
    return gslice(match n {
        0 -> {
            val q: [2]i64 = [7, 2]
            q.as_slice()
        }
        _ -> { r }
    })
}

// ❌ P25-G3-N3：if 臂块内局部定长数组的切片直接经 return 逃逸 —— 报 E0207_LOCAL_VIEW_RETURN_ESCAPE
fn bad_arm_ret(c: bool, r: []i64) -> []i64 {
    return if c {
        val q: [2]i64 = [7, 2]
        q.as_slice()
    } else {
        r
    }
}

// ✅ P25-G3-P1：臂块内借用外层存活容器 v / w 的切片流入外层绑定 t —— 接受
fn ok_arm_outer(c: bool, v: Vec<i64>, w: Vec<i64>) -> i64 {
    val t: []i64 = if c { v.as_slice() } else { w.as_slice() }
    return t[0]
}
```

---

## 7. 存量影响实测（基线 `6199f52` / `a84e79d` 导出副本实测）

### 7.0 复现方法、命令与变异内容摘要

为保证实测数字 100% 可独立复现（与附录 A.1 `claude-acceptance` 的复测方法完全对齐）：

1. **基线提交与导出命令**：
   - 分支与提交：`S2.1b-r15@6199f52`（编译器与 `library/` 代码同 `a84e79d` / `f9d9381`）。
   - 导出副本创建（在工作树外执行，不触碰工作区）：
     ```bash
     git archive 6199f52 | tar -x -C <scratch_dir>
     ln -s <repo_root>/compiler/node_modules <scratch_dir>/compiler/node_modules
     ```
2. **三个变异副本的精确改动**：
   - **变异副本 G1（组 1：取消视图隐式构造）**：
     1. `docs/design/specs/next/10_builtins_registry.md` 表 4 第 205 行后插入 `[N]T.as_slice` 行（见 §2.4 (6)），运行 `node src/jenny.ts builtin-sync`；
     2. `compiler/runtime/jrt.ts` 在 `base.k === "rec" && base.t === "[]"` 分支（`:3382`）加 `if (name === "as_slice") return this.demote(recv, site);`；
     3. `compiler/src/verify/decl_check.ts` 改四处（见 §5.2 第 1 行）：
        - `:2841` `unifyForParam`：`if (pt.kind === "TypeSlice" && ate.kind === "TypeSlice")`（去掉 `|| ate.kind === "TypeArray"`）；
        - `:5061-5066` `compat`：`TypeSlice` 分支只保留 `if (act.kind === "TypeSlice") return typeSame(want.elem, act.elem);`（去掉 `TypeArray` 与 `Vec`）；
        - `:5102` `compat`：`if (STR_NAMES.has(w) && STR_NAMES.has(a)) return w === a || (a === "literal" && (w === "str" || w === "String"));`；
        - `:5685, 5718` `assertCompat`：两处 `ArrayLitExpr` 分支去掉 `|| w.kind === "TypeSlice"`。
   - **变异副本 S3（组 2 运行期：`jrt.dynOf` 统一取 `Loc`）**：
     - **S3a（一律取 `cur`）**：`compiler/runtime/jrt.ts:1838-1846` 删除 `if (isView(inner)) ... else if (isStr(inner)...) ... else if (this.viewOnlyRecord(inner)) ...`，令 `const out: Value = cur;`；
     - **S3b（对齐 Q7 与附录 A.1 / C.3 N1：保留静态串字面量分支，只删 `isView` 拆包与 `viewOnlyRecord` 复制）**：`compiler/runtime/jrt.ts:1838-1846` 只删除 `if (isView(inner)) { out = inner; }` 与 `else if (this.viewOnlyRecord(inner)) { out = this.copy(inner); }` 两个分支，其余一律令 `out = cur`。静态串字面量按 §3 第 2 条处理（`v2.2`）：
       - `dynOf` 入口处，`!isLoc(v) && isStr(v) && v.sb.res === null` 时直接返回静态 `View`；
       - 解到最内层后，`temp && isStr(inner) && inner.sb.res === null` 时返回静态 `View`；
       - `cur.path.length === 0` 的具名槽内是静态串时，执行 `cur.cell.value = <静态 View>`，再返回 `out = cur`。
     - **`v2.1` 写法与 `v2.2` 写法的差异：** `v2.1` 只保留 `if (isStr(inner) && inner.sb.res === null) out = <静态 View>`。两种写法下语料、E27、E28 的数字完全相同，区别只在探针 `STRSLOT-overwrite`：`v2.1` 写法 `pass` 3，漏报；`v2.2` 写法报 `STALE_REF`（附录 E）。
   - **变异副本 S3+S5（组 2 运行期 + 检查器统一公式）**：
     - 在 S3 基础上，修改 `compiler/src/verify/ownership_checker.ts`：
       - `:270` `dynEraseOrigin`：在 `const r = this.placeRoot(e);` 前对字符串字面量加上 `if (peeled.expr.kind === "literal" && peeled.expr.lit === "string") { out.add("static"); return; }`（[`hir/core_ast.ts:37`](../../../../../compiler/src/hir/core_ast.ts#L37)，对齐 Q7；若不加此句则为附录 A 的 S3a+S5，将字面量也计为 `"temp"`）；
       - `:311-320` `collectOriginIn` 与 `:2138-2146` `mapTok`：只要源类型 `src` 不是 `dyn`/`mutdyn`，统一调用 `this.dynEraseOrigin(e, out)` 并对 `isViewTy(src)` 并入视图 `Origin`。
3. **执行的测量命令**（在 `<scratch_dir>/compiler` 下运行）：
   - 内建登记：`node src/jenny.ts builtin-check`
   - 规范语料：`node tools/spec_corpus.ts --strict`
   - 视图逃逸矩阵：`node tools/soundness_matrix.ts --matrix=view`
   - 类型健全性矩阵：`node tools/soundness_matrix.ts --matrix=type`
   - 标准库与基准（除 `archive/` 外全部 71 个 `.jn`/`.jni` 文件）：逐文件执行 `node src/jenny.ts check <file>` 对比诊断计数
   - 评审探针（42 条）：对 [`docs/tests/2026-11-06_p25_review_probes.cases`](../../../../tests/2026-11-06_p25_review_probes.cases) 逐条跑 `checkerVerdict` + `load`/`collectDecls`/`driveRet`

### 7.1 组 1（取消视图隐式构造，对应 S2）存量影响

| 测试集 / 资产 | 总规模 | 受影响条数（实测） | 逐项明细与迁移方案 |
| :--- | :---: | :---: | :--- |
| **`E26`（`builtin-sync` + `builtin-check`）** | 27 类 / 352 方法 | **0 错误** | 方法数由 `351` 增至 `352`（新增 `[N]T.as_slice`），双路生成物完全一致。 |
| **`E16`（`spec_corpus.ts --strict` 规范语料）** | 492 条（`run` 430 条） | **仅 6 条**（`424/430`） | 1. [`E0207-N19.jn`](../../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-N19.jn)：`return a`（局部 `[3]u8` 返回 `[]u8`）→ 改为 `return a.as_slice()`，继续测 `E0207`；<br>2. [`E0207-N20.jn`](../../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-N20.jn)：`return m(a)`（`m` 收 `[]u8`）→ 改为 `return m(a.as_slice())`，继续测 `E0207`；<br>3. [`E0207-P6.jn`](../../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P6.jn)：`f1(1, a)` → 改为 `f1(1, a.as_slice())`；<br>4. [`E0207-P7.jn`](../../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P7.jn)：`f(a)` → 改为 `f(a.as_slice())`；<br>5. [`E0207-P8.jn`](../../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P8.jn)：`fn f(mut a: [3]u8) -> []u8 { return a }` → 改为 `return a.as_slice()`；<br>6. [`E0345-P1.jn`](../../../../../compiler/tests/spec_corpus/E0345_TYPE_MISMATCH/E0345-P1.jn)：`sl(xs) + st(h)`（原测试 `Vec<i64> → []i64` 与 `String → str` 隐式兼容）→ 改为显式 `sl(xs.as_slice()) + st(h.as_str())`，并在 `E0345` 新增隐式转换拒绝反例。 |
| **`E27`（`soundness_matrix --matrix=view`）** | 1155 格 | **2 格翻转**（另 12 格 `demote` 源需改写 `.as_slice()`） | [`soundness_matrix.ts:120`](../../../../../compiler/tools/soundness_matrix.ts#L120) 的 `demoteSrc`（`arr_ann/demote/*` 与 `arr_unann/demote/*` 共 14 格）原写 `e: "a"` 测试 `[N]T → []T` 隐式降级：其中 2 格合法局部使用（`arr_ann/demote/local_use`、`arr_unann/demote/local_use`）因 `E0345` 翻转为拒绝，12 格非法逃逸由 `E0207`/`E0203` 变为先报 `E0345`。S2 将 `demoteSrc` 的 `e: "a"` 改为 `e: "a.as_slice()"`（测试 `.as_slice()` 视图逃逸）后，1155 格 **100% 通过（0 异常）**。 |
| **`E28`（`soundness_matrix --matrix=type`）** | 2914 格 | **23 格翻转** | 全部为原矩阵中断言隐式视图转换应被接受的格子，S2 按 `P-25` 将期望从 `accept` 翻转为 `reject (E0345)`：<br>• `xtype/*`（4 格）：`xtype/String_into_str`、`xtype/str_into_String`、`xtype/Vec_into_slice`、`xtype/arr_into_slice`；<br>• `r14/*`（7 格）：`r14/I13`、`r14/I14`、`r14/I20`、`r14/I22`、`r14/I23`、`r14/I25`、`r14/I26`；<br>• `r14d/arr/*`（12 格）：`r14d/arr/{if,match,or}/{bind,asg,field,arg}`。 |
| **`library/`（除 `archive/`）与 `benchmarks/`** | 97 个文件（71 个 `.jn`/`.jni` + 26 个文档/配置） | **0 个文件受影响** | 逐文件对比 `node src/jenny.ts check` 诊断计数，除 `builtin-sync` 在 `library/builtin/scalars.jni` 新增 1 条 `@builtin` 方法展示声明外，71 个 `.jn`/`.jni` 文件诊断计数 **逐个完全相同（0 变化）**。 |
| **转换网格 `arr2slice/*`（[`2026-11-05_conversion_grid.py`](../../../../tests/2026-11-05_conversion_grid.py)）** | 正向 132 格 + 负向 66 格 | 全部转为 `E0345` 拒绝 | 网格 v2（计划 §5 A2）将把 `arr2slice` 的源表达式改为 `v.as_slice()`（正向全接受、负向全拒绝 `E0202`），并保留裸 `v` 作为 `E0345` 拒绝探针。 |
| **其余回归套件（`E4`–`E15`、`E17`–`E23`、`E25`、`E29`）** | 全量 | **0 变化（100% 通过）** | `seed_10` 20/20、`35_k0` 32/32、`ref_exec` 0 健全性缺陷。 |

### 7.2 组 2（统一栈 `dyn` 来源与 `jrt.dynOf`，对应 S3 与 S5）存量影响

| 测试集 / 阶段 | S3 单段实测（只改 `jrt.dynOf`，检查器不动） | S3 + S5 原型实测（`jrt.dynOf` + `ownership_checker` 统一栈 `dyn` `Origin`） | 说明 |
| :--- | :--- | :--- | :--- |
| **`E16`（`spec_corpus.ts --strict`）** | 430 / 430 `run` 通过（**0 影响**） | 430 / 430 `run` 通过（**0 影响**） | 现有规范语料无任何用例依赖 `viewOnlyRecord` 免借宿主、按值 `[]T` 形参擦除后直接返回或临时视图直接进栈 `dyn` 绑定。 |
| **`E27`（`soundness_matrix --matrix=view`）** | 1155 / 1155 通过（**0 异常**） | 1155 / 1155 通过（**0 异常**） | 视图逃逸矩阵 0 回退。 |
| **`library/`（除 `archive/`）与 `benchmarks/`** | 71 个 `.jn`/`.jni` **0 影响** | 71 个 `.jn`/`.jni` **0 影响** | 71 个库与基准文件诊断计数逐个相同（附录 A.2 已独立复核确认）。 |
| **`E28`（`soundness_matrix --matrix=type`）** | • **S3b（按 Q7 保留字面量静态头）**：暴露出 **28 格 `accept_bad`（检查器漏报、`jrt` 报 `UAF`/`STALE_REF`）**：<br>`r13/{b-J1, b-J13, b-J14, b-J16, b-J10, b-J10b, b-J10c, b-J22, b-J25}`（9 格）、`r14/{J1..J5, J8, J10..J12, J14, J15, J17, J18, T6, T7, J40..J42, J44}`（19 格）；<br>• **S3a（若把字面量也塞进语句临时槽）**：另加 `r12/r2/str` 共 **29 格 `accept_bad`** 及 `r13/b-J24, b-J27` 2 格 `illtyped`。 | • 上述 28 格漏报中 **25 格立即被检查器以 `E0207`/`E0202` 拦截**，仅剩 3 格分支/赋值包裹形态（`r13/b-J13`、`r13/b-J14`、`r14/J4`）待 S5 的 `checkExprWithWant` 统一关闭；<br>• 另有 **13 格**（8 + 1 + 4 = 13 格）从 `accept` 翻转为 `reject`，按根因分为三类：<br>  1. **Q5 收窄 2（`Vo` 擦除后覆写或 `own` 移交宿主 `r` 报 `E0202`，8 格）**：`r14d/dyn/vo/{bind,asg,field,enum}/{write,own}`；<br>  2. **Q5 收窄 1（`TrivialCopy` 只读形参 `p: C<[]i64>` 擦除后直接返回报 `E0207`，1 格）**：`r11m1/ret/call`；<br>  3. **Q8 收窄 3（非字面量临时右值直接擦除进栈 `dyn` 绑定/元组报 `E0207`，4 格）**：`r14/J43`（`(a.as_slice(), 1)` 进 `(dyn Tq, i64)`）与 `r14d/dyn/{vo,sc,vv}/asg/read` 3 格（测试初值写了右值 `var d: dyn Tq = Vo { s: a.as_slice() }`，S5 将初值改为具名绑定 `val r0: Vo = ...; var d: dyn Tq = r0` 后这 3 格恢复 `accept`）；<br>  4. **Q7 字面量保持接受（1 格）**：`r12/r2/str`（`val d: dyn Tr = "abc"`）按 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$ 保持 `accept`（`pass`）。 | 完全印证计划 §4 S3 与 S5 的分段设计：S3 先把 `jrt` 裁判调准暴露出 28 格真实漏报，S5 重写检查器将漏报全部关闭并按 Q5/Q7/Q8 更新矩阵期望。 |
| **转换网格 `*2dyn`（[`2026-11-05_conversion_grid.py`](../../../../tests/2026-11-05_conversion_grid.py)）** | • `slice2dyn/ret/*`、`str2dyn/ret/*`、`view2dyn/ret/*`（共 33 格，`fn r(v: ...) -> dyn Tq { return v }`）：`jrt` 全部检出 `[UAF] 位置 v 的存储已释放`；<br>• `view2dyn` 负向若改为覆写宿主 `v = ...`：`jrt` 全部检出 `[STALE_REF]`。 | `slice2dyn/ret/*`、`str2dyn/ret/*`、`view2dyn/ret/*`、`rec2dyn/ret/*`（共 44 格按值只读形参擦除后直接 `return`）统一由 `E0207` 拒绝；其余 12 类去向的正向格接受、负向格由 `E0202` 拒绝。 | 网格 v2（计划 §5 A2）将把 `ret` 去向的形参改为调用方位置或移入负向网格。 |
| **R15 探针（[`2026-11-05_r15_probes.cases`](../../../../tests/2026-11-05_r15_probes.cases) 中 `ND*` 族 54 条）** | `ND*` 探针中测试“擦除 `Sv`/`Vo`/`Sn`/`Dd`/`Nest` 后 `own` 消费或覆写宿主仍可读 `dyn`”的用例在 `jrt` 下触发 `[UAF]` / `[STALE_REF]`。 | 检查器对上述消费/覆写宿主的 `ND*` 探针统一报 `E0202_VIEW_INVALIDATION` 或 `E0201_USE_AFTER_OWN`。 | `ND*` 探针原先按 R14 `viewOnlyRecord` 规则将期望标为 `接受`，S5/S6 由验收线按 `P-25` 将这些破坏宿主的探针期望翻转为 `拒绝`。 |

---

## 8. 裁定项与新发现问题核对（Q2～Q5 及评审新增 Q7～Q10）

[`s2_1b_r15_structural_plan.md`](../../../../plan/archive/s2_1b_r15_structural_plan.md) §3 的 **Q2～Q5** 以及 `v1` 独立评审（附录 A.3 B1、B2）识别出的 **Q7～Q10** 均已于 2026-11-06 经用户拍板确认，全部转化为 §2～§3 的封闭规则：

| 编号 | 问题 | 用户已拍板结论（2026-11-06） | 本提案落点 |
| :-: | :--- | :--- | :--- |
| **Q2** | `literal → String` 保不保留？`core/01 §1.4` 第 2 条与 `§3` 的矛盾如何消解？ | **保留 `literal → String` 与 `literal → str`**（不产生借用）；废除 `String ↔ str`、`str/String → literal`，将 `core/01 §3` 改为 `literal <: String` 与 `literal <: str` 二分支退化格，同步修正 `core/01 §1.4` 第 2 条与 `§3.3`。 | §2.1 VC-1、VC-2、VC-5；§2.4 (1)(3) |
| **Q3** | `[N]T`、`Vec<T>` 作接收者时，能不能隐式调用 `impl … for []T` 上的方法或 `[]T` 的内建方法？ | **不能隐式调用**（报 `E0339`）。为 `[N]T` 在 `next/10` 表 4 登记内建 `as_slice(self) -> []T`，要用 `[]T` 方法时显式写 `.as_slice()`。 | §2.1 VC-3、VC-4；§2.4 (6) |
| **Q4** | 块出口拦截块内局部令牌时，报哪个诊断码？ | 块尾值经 `return` 或函数/闭包尾返回逃逸时报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；进入外层绑定、赋值、字段/载荷/元素或调用实参（源在块出口死亡）时报 **`E0202_VIEW_INVALIDATION`**。 | §2.3 BE-1、BE-2；§2.4 (4)(7) |
| **Q5** | 是否接受裁定 3.1 的表达力收窄：视图源的栈 `dyn` 同时借源位置（如 `fn wrap(s: []i64) -> dyn Tq { return s }` 拒 `E0207`，擦除后重赋 `s` 拒 `E0202`）？ | **接受**。按 `next/01 §2.1` 的 16B `{ data_ptr, vtable_ptr }` 布局，`data_ptr` 指向栈槽，现行分类规则在 C99 下不健全。 | §2.2 DO-1～DO-4；§2.4 (4)(5)；§3；§7.2 |
| **Q7**<br>*(B1-1)* | 字符串字面量直接擦除进栈 `dyn`（如 `val d: dyn Tq = "abc"`）如何处理？ | **接受保留**：规定 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$（编译器在 `.rodata` 放置静态 16B `str` 头，`data_ptr` 指向该静态头），`literal → dyn` 照常接受，检查器与 `jrt` 统一。 | §2.1 VC-5 #5；§2.2 DO-1；§2.4 (1)(4)(5)；§3；§6 `P25-G2-P3`；§7.2 |
| **Q8**<br>*(B1-2)* | 非字面量的临时视图右值（如 `v.as_slice()`）在统一公式下满足 $\text{PlaceRoot} = \{\texttt{Temp\_stmt}\}$，直接擦除进超语句寿命的栈 `dyn` 绑定/赋值/字段/元组会报 `E0207`（与非视图临时值一致）。是否接受这项收窄？ | **接受收窄**：临时视图右值直接擦除进超语句寿命的栈 `dyn` 统一报 `E0207`，要求先绑定具名变量（`val s = v.as_slice(); val d: dyn Tq = s`），不引入“绑定初值临时值寿命延长”新规则。 | §1.3；§2.1 VC-5 #5；§2.2 DO-1、DO-4 收窄 3；§6 `P25-G2-N6/N7`；§7.2 |
| **Q9**<br>*(B2-1)* | 取消 `[N]T → []T` 隐式转换后，位置数组字面量 `[e1, ...]` 直接传给 `[]T` 期望位置（含实参位 `g([7, 2])`）是否一并改为拒绝（报 `E0345`）？ | **接受**：数组字面量 `[e1, ...]` 本征类型为 `[N]T`，在 `[]T` 期望位置（含绑定初值位与调用实参位）统一报 `E0345`（语料与标准库实测 0 影响）。 | §2.1 VC-5 #4；§2.4 (1)；§5.2；§6 `P25-G1-N11a/b` |
| **Q10**<br>*(B2-2～4)* | `VC-4` / `VC-5` 中关于接收者不调视图 `impl`、可空分支合流、`String + str` 算符依据的表述边界如何明确？ | **按评审建议修订**：`VC-4` 注明 `String`/`Vec` 接收者不调视图 `impl` 与现状一致；`VC-5 #1` 注明 `String + String` 内建同型算符依据；`VC-5 #2` 注明可空合流沿用 `core/01 §1.4` 既有规则、非本提案变更。 | §2.1 VC-4、VC-5 #1/#2 |

---

## 附录 A：独立评审（claude-acceptance，2026-11-06，评审对象 `v1` @ `6199f52`）

**结论：不通过，修订为 `v2` 后定点复核。** 三组规则的方向和用户裁定一致，§7 的影响数字经本线复现成立；但组 2 的统一公式会连带拒绝“临时值直接擦除进栈 `dyn`”，提案自己的两个正例和一个补救写法因此不成立，这项收窄和字面量进 `dyn` 的去留都没列为待裁定。另有 SOP 第 1 步缺项、现状列两处与实测不符、触点清单引文和行号多处对不上。分级：Blocker 2、Major 4、Minor 5。

### A.1 复测方法

- **提交态：** `S2.1b-r15@6199f52`；编译器与 `jrt` 与 `a84e79d` 相同（`git diff a84e79d 6199f52 -- compiler library` 为空）。
- **探针：** [`docs/tests/2026-11-06_p25_review_probes.cases`](../../../../tests/2026-11-06_p25_review_probes.cases)，共 39 条。在导出副本的 `compiler/` 下逐条跑 `checkerVerdict`；判为接受的，再用 `load` + `collectDecls` + `driveRet(f)` 跑 `jrt`。
- **变异副本**（均为 `git archive 6199f52` 导出，不在工作树内）：
  - **G1：** `decl_check.ts` 改四处：
    - `compat` 中 `[N]T→[]T`、`Vec<T>→[]T` 返回 `false`；
    - `STR_NAMES` 一行改为只放行同名，以及 `literal→str`；
    - `unifyForParam` 的 `[]T` 分支不再接受 `TypeArray`；
    - `assertCompat` 两处 `ArrayLitExpr` 分支去掉 `TypeSlice`。
  - **S3a：** `jrt.dynOf` 的 `out` 一律取 `cur`。
  - **S3b：** 只删 `isView` 拆包和 `viewOnlyRecord` 复制，保留静态串字面量分支。
  - **S3a+S5：** 在 S3a 上，`ownership_checker.ts` 的 `collectOriginIn` 和 `mapTok` 两处改为“源不是 `dyn`/`mut dyn` 就走 `dynEraseOrigin`”，即统一公式。
- **命令：** `node tools/spec_corpus.ts --strict`、`node tools/soundness_matrix.ts --matrix=view|type`；库文件用 `node src/jenny.ts check`，逐个跑 `library/`、`benchmarks/` 下除 `archive/` 外的 71 个 `.jn`/`.jni`，对比诊断码计数。

### A.2 复现成立的部分

| 提案断言 | 本线实测 | 判定 |
| :--- | :--- | :---: |
| §7.1 组 1：语料 6 条（E0207-N19/N20/P6/P7/P8、E0345-P1） | G1：run 424/430，失败恰为这 6 条（均为“多 E0345”） | ✅ |
| §7.1 E27 2 格 | `arr_ann/demote/local_use`、`arr_unann/demote/local_use` | ✅ |
| §7.1 E28 23 格（名单） | 23 格，名单逐个一致（`xtype` 4、`r14/I*` 7、`r14d/arr/*` 12） | ✅ |
| §7.1 库与基准 0 影响 | 71 个文件诊断计数逐个相同 | ✅ |
| §7.2 S3：E28 29 格 `accept_bad`（名单） | S3a：29 格 `accept_bad`，名单一致，另有 2 格 `accept_illtyped`（`r13/b-J24`、`b-J27`）；S3b：28 格（少了 `r12/r2/str`）。语料 430/430，E27 0 异常 | ✅（字面量分支的写法会影响格数，见 B1） |
| §7.2 S3+S5：语料 430/430、E27 0、13 格翻转（名单） | 一致。剩余 `accept_bad` 为 `r13/b-J13`、`b-J14`、`r14/J4`（提案写的 `r14/J3` 本线为拒绝），另有 S3a 带来的 2 格 `illtyped` | ✅（剩余名单差 1 格，原型实现不同所致，不计问题） |
| 组 2 对库文件的影响（提案未报，交接要求） | S3a+S5：71 个文件诊断计数逐个相同 | 补测：0 影响 |

### A.3 Blocker

**B1：统一公式会拒绝“临时值直接擦除进栈 `dyn`”。提案没有写出这项收窄，自己的正例和补救写法也因此不成立；字面量进 `dyn` 的去留没有交裁定。**

- **规则推演：** DO-1 规定右值临时值 $\text{PlaceRoot}(x)=\{\texttt{Temp\_stmt}\}$。按 core/03 §3.4，`Temp_stmt` 混入寿命超出本语句的位置时报 `E0207`，所以凡是“临时视图值 → 栈 `dyn` 绑定、赋值、字段、元组”的写法都会被拒。现行规则对纯切片和 `str` 只继承视图 `Origin`，因此今天能过。现行检查器在 `collectOriginIn` 的注释里写明了这一点：“纯切片 / str 只继承视图 Origin，否则字面量会变成临时”。
- **实测**（S3a+S5 原型；现状为提交态）：

  | 探针 | 写法 | 现状 | 统一公式 |
  | :--- | :--- | :--- | :--- |
  | REM-1 | `val d: dyn Tq = v.as_slice(); return d.q()` | 接受，`pass` | 拒绝 `E0207` |
  | REM-2 | `var d: dyn Tq = s; d = w.as_slice(); return d.q()` | 接受，`pass` | 拒绝 `E0207` |
  | LIT-dyn-str-impl | `val d: dyn Tq = "abc"; return d.q()` | 接受，`pass` | 拒绝 `E0207` |
  | E28 `r12/r2/str` | 同上，字面量进 `dyn` | 接受 | 拒绝 |
  | E28 `r14d/dyn/{vo,sc,vv}/asg/read` | `var d: dyn Tq = Vo { … }; d = r` | 接受 | 拒绝 |
  | E28 `r14/J43` | `val t: (dyn Tq, i64) = (a.as_slice(), 1)` | 接受 | 拒绝 |
  | 对照：TMP-* | 非视图临时值 `val d: dyn Tq = P { x: 7 }` | 已拒绝 `E0207` | 拒绝 `E0207` |

- **与提案的冲突：**
  1. VC-5 第 5 行的正例 `val d: dyn Tq = arr.as_slice()`，以及同一行给出的补救写法 `"lit".as_str()`，按 DO-1 都要报 `E0207`。
  2. DO-4 收窄 2 的补救写法 `var d: dyn Tq = s; d = w.as_slice()`，同样要报 `E0207`。
  3. §7.2 把 13 格翻转都记作“Q5 收窄，理应 `reject E0202`”。其中 `r12/r2/str`、`asg/read` 3 格、`J43` 共 5 格的原因是临时值（`E0207`），不是覆写宿主。
  4. **字面量前后矛盾：**
     - §3 让 `jrt` 对静态串字面量保留专门处理。
     - 检查器按 DO-1 则会把字面量当临时值拒绝。
     - Q2 保留的是 `literal → str` 零成本。
     - 两边对字面量的判定不一致，这正是 S3 要消除的那类分裂。
- **要求：** 在 §8 列为待裁定，并改正 VC-5、DO-4、§7.2 的说明。建议裁定如下：
  1. **字面量：** 规定 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$，即编译器在 `.rodata` 放一份静态 `str` 头，`data_ptr` 指向它。这在 16B 布局下健全，`literal → dyn` 可以照常接受；检查器和 `jrt` 都写成这条规则。
  2. **其他临时视图值：** 接受收窄，要求先绑定再擦除，例如 `val s = v.as_slice(); val d: dyn Tq = s`。正例和补救写法都改成这种形式。
  3. **不建议**为绑定初值另开“临时值寿命延长”。那是一条新规则，`jrt` 也要跟着改，超出本提案范围。

**B2：SOP §3 第 1 步缺第 2 项，第 8 项写成“无遗留未决项”，与实际不符（不满足交接完成标准第 1 条）。**

- **第 2 项“取舍”缺失：** 提案没有按 A（心智负担）、B（形式化安全）、C（零成本）写取舍。显式写 `.as_slice()` 和 `.as_str()` 会增加书写负担，B1 的收窄也是一样，这些应在取舍里写明。
- **第 8 项待裁定：** 除 B1 外，下面几条是提案新定的规则，不在用户已确认的 Q1～Q6 范围内，也要列出来，每项附建议：
  1. **VC-5 第 4 行，数组字面量进 `[]T` 位改报 `E0345`：** 现状 `g([7, 2])` 接受且 `pass`（探针 G1-N11b），落地后改为拒绝。这是另一项表达力收窄。语料和库实测 0 影响（G1 副本已包含这一改动），可以写成“建议接受”。
  2. **VC-5 第 2 行合流规则 `(T, T?) → T?`、`(T, null) → T?`：** 这和视图转换无关，是新加的合流规则。要么删掉，要么注明出处。
  3. **VC-5 第 1 行字符串拼接 `String + str` 报 `E0345`：** 要写明 `+` 现行的签名依据（`@operator` 或内建登记）。
  4. **VC-4 的 `String` 接收者条款：** 现状已经拒绝 `String` 调 `impl … for str`（探针 RCV-String-str-impl：`E0348, E0339`），`Vec` 也一样（RCV-Vec-slice-impl）。应注明“与现状一致，不是变更”，避免被当成新收窄。

### A.4 Major

**M1：正反例表“现状”有两行与实测不符；“落地后”没有按检查器和 `jrt` 分列，组 3 也没标“目标值（待实测）”。**

- **G1-N11** `val s: []i64 = [7, 2]; return s[0]`：现状实测为**拒绝 `E0207`**，因为现行检查器把数组字面量降级当作语句临时值；提案写的是“接受，`pass`”。只有在调用实参位（`g([7, 2])`）现状才接受。表中这一行应改成实参位写法，或者把现状改正。
- **G2-P2**（`mut dyn Tm` 写透）：现状实测为**接受、`jrt` `pass`，返回 1**。写透丢失表现为返回值错误，而不是提案写的 `illtyped`。
- **列结构：** SOP 第 4 项要求“落地后（检查器 / `jrt`）”两栏，提案合成了一栏“原型变异实测”。组 3 的四行写的是“归 S5”，按铁律 7 应写成“目标值（待实测）”。

**M2：触点清单和逐字替换稿里的引文、行号多处与仓库不符，拿去落地会改错位置。**

- **next/10 表 1：**
  - `literal` 行在**第 47 行**，并且这一行自己写着 `literal <: String <: str`，也要改。
  - 提案引的“第 69 行”那一行，列格式与表 1 不符，仓库里没有这一行。
- **next/10 表 4：** 新增行的列顺序和现表不一致。现表 12 列依次为：类型、方法、状态、阶段、文件、泛型、参数、返回、`retView`、形态、契约、出处。应写成：

  `| [N]T | as_slice | 现行 | … | scalars.jni | T, const N: isize | (self) | []T | selfPlace | — | ensures result.len() == N | P-25 |`
- **`decl_check.ts:117`：** 引的“原文”和仓库不一致。实际是 `[E0345]: "值的类型与该位置不兼容：改用正确类型的值；需要窄化或跨符号时显式写 .as<T>()；可空值先窄化。"`。
- **`compat`：** 提案引的 `:5059 if (gn === "literal" || wn === "literal") return true;` 在仓库里不存在。字符串兼容实际在 `:5102`，即 `if (STR_NAMES.has(w) && STR_NAMES.has(a)) return true;`；`:5095-5104` 也不是 `String ↔ str`、`Vec → []T` 分支（`[]T` 分支在 `:5059` 起）。
- **`gen.ts` 的 `demoteSlice`：**
  - 定义在 `:694`（`:701` 是定义体内的 `J.demoteSliceArg`）。
  - 14 处调用在 `:861, 883, 1685, 1746, 1779, 1875, 2243, 2563, 2648, 3296, 3338, 3341, 3380, 3391`。
  - 调用数提案写对了，但列的 14 个行号只有 4 个对得上，定义位置 `:2688-2716` 也不对。
- **漏列的触点：**
  1. next/08 中 `E0345`、`E0207`、`E0202`、`E0512` 的说明和修复文案（交接要求列出）。
  2. `soundness_matrix.ts` 生成器：`demoteSrc`、`xtype` 合法对、`r14d/arr/*`、`r14d/dyn/*` 期望。
  3. 历史探针文件的期望翻转：`docs/tests/2026-11-05_r14_probes.cases` 的 `J43`，以及 `r13`、`r15` 探针。
  4. §2.4 (4) 的替换稿删掉了原文里“切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`”这一句，没有说明原因。

**M3：§5.3 回测反查的套件名和公理名与回测清单不符。**

- **套件名：** E6 是“词法”，E8 是“解析”，E14 是“K0 公理语料”。提案写成了“类型良构”“视图与借用”“两层摘要 `FlowImpl`”。
- **公理名：** A12 是“边界守恒”，提案写成了“擦除载体封闭与 16B 胖指针 ABI”。
- **要求：** 按回测清单 §2 原行照抄：
  - core/01 §1.4 → A4，E16（E0345 语料）、E28；
  - core/03 §3.1/§3.4 → A6，E14、E27；
  - next/10 → A1、A4、A12，E9、E16、E25、E26。

  提案想额外加的套件可以加，但要另起一栏注明“本提案追加”。

**M4：实测数字不可复现，任务日志和交接汇总与提案互相矛盾（不满足交接完成标准第 3 条，违反铁律 7）。**

- **不可复现：** 提案和日志都没有写命令和变异内容，导出副本也已删除。本线是按提案的文字描述重做变异才复现出来的（A.1）。
- **任务日志写错了实测数字和名称：**
  - 把 E27 写成“`type_compat_matrix` 1155→1153，`String_to_str_assign`、`String_to_str_arg`”；
  - 把 E28 写成“`view_escape_matrix` 838→816 / 809 / 834”；
  - 语料写成 `C01-76`、`C01-78`、`C03-41` 等编号，仓库里没有这些编号；
  - 以上都和提案 §7（正确）不一致。
- **交接汇总与提案不一致：**
  - 汇总写“`String == str` 报 `E0301`”，提案正文是 `E0345`；
  - 汇总写组 3 进 “`core/03 §2.2`”，提案正文是 §3.2 末。
- **要求：** 日志和汇总改为与提案一致的实测值，补上命令和变异 diff 摘要（变异 diff 可以存为 `docs/tests/` 下的补丁文本）。

### A.5 Minor

1. **VC-1 `s.slice(start, len)`：** 它返回 `str ! StrError`（next/10 第 165、179 行），不是直接转换。要么注明需要 `?` 或 `catch`，要么不放进“显式转换点”。探针 STR-slice 现状报 `E0345`，原因就是没有处理错误。
2. **示例 `bad_vo_overwrite` 的注释：** 写的是 `Origin(d) = {local:r, local:v}`，但 `v` 是形参，应为 `In(v)`。
3. **DO-1 形参情形：** 应写明 $\text{Place}(p) \in \text{Legal}(\text{ret})$ 当且仅当 $\neg\text{TrivialCopy}(\text{Type}(p))$（core/02 §2.6）。实测现状：
   - `fn wrap(x: Big) -> dyn Tq { return x }` 接受（`Big` 含 `Vec`）；
   - `fn wrap(x: i64) -> dyn Tq { return x }` 已经拒绝 `E0207`。
   - 收窄 1 就是把这条已有规则推广到视图类型。写明这一点，读者更容易接受。
4. **块出口拦截条文的位置：** 提案正文放在 core/03 §3.2 末，交接汇总写的是 §2.2，以正文为准，汇总要改正。
5. **顺带发现，不属于 P-25：** 探针 STR-concat 是 `val b: String = a + String.from_str("cd")`，现状检查器接受，`jrt` 报 `[LEAK] strbuf String … 结束时仍存活`。这是现存的拼接临时值泄漏，建议登记进 S2 的回归观察项。

### A.6 修订后定点复核的范围

- **B1、B2：** 待裁定项列全，并交用户拍板。B1 按裁定结果改写 VC-5、DO-1、DO-4、§3，并在正反例表补“临时值进 `dyn`”和“字面量进 `dyn`”两行（现状列可直接用本附录 A.3 的实测）。
- **M1～M4：** 逐项改正，附对账表。
- **复核方式：** 本线按 A.1 的方法重跑语料、E27、E28 和探针，对照 `v2` 的数字。

---

## 附录 B：`v2` 修订对账表（响应附录 A 独立评审）

| 评审项 | 级别 | 问题摘要 | 用户裁定 / `v2` 修订处理结果 | 对应章节 / 锚点 |
| :--- | :---: | :--- | :--- | :--- |
| **B1-1** | Blocker | 统一公式下 `literal → dyn` 在检查器（若按临时值算报 `E0207`）与 `jrt`（保留静态串字面量分支）之间前后矛盾，且未交用户裁定。 | **Q7 用户已裁定（接受推荐）**：规定 $\text{PlaceRoot}(\text{literal}) = \{\texttt{Static}\}$（`.rodata` 静态只读 16B `str` 头，`data_ptr` 指向该静态位置），由于 `Static ∉ LocalTokens(f)` 且永远存活，`literal → dyn`（如 `val d: dyn Tq = "abc"`）在检查器与 `jrt` 中一致接受（`E28` 的 `r12/r2/str` 保持 `accept`）。 | §2.2 DO-1、DO-4；§2.4 (3)；§3；§6 `P25-G2-P3`；§7.2；§8 Q7 |
| **B1-2** | Blocker | 统一公式会拒绝非字面量临时视图右值（如 `v.as_slice()`、`Vo { s: a.as_slice() }`）直接擦除进寿命超出本语句的栈 `dyn`（报 `E0207`）；`v1` 未写明该收窄（DO-4 收窄 3），且 VC-5 #5 正例、DO-4 收窄 2 补救写法及 §7.2 翻转归因与之冲突。 | **Q8 用户已裁定（接受收窄）**：在 DO-4 新增**收窄 3**（非字面量临时视图右值 $\text{PlaceRoot}(e) = \{\texttt{Temp\_stmt}\}$ 禁止直接擦除进寿命超出本语句的栈 `dyn` 绑定/赋值/字段/元组，报 `E0207`，不引入临时值寿命延长）；将 VC-5 #5 正例与补救写法、DO-4 收窄 2 补救写法统一改为先绑定具名局部再擦除（`val s = arr.as_slice(); val d: dyn Tq = s`）；新增探针 `P25-G2-N6`（`REM-1`）、`P25-G2-N7`（`REM-2`）；在 §7.2 区分 12/13 格翻转的 3 类具体归因（Q5 收窄 2 覆写宿主 8 格 `E0202`、Q5 收窄 1 形参返回 1 格 `E0207`、Q8 收窄 3 临时右值进栈 `dyn` 4 格 `E0207`）。 | §2.1 VC-5 #5；§2.2 DO-1、DO-4 收窄 2/3；§2.4 (3)/(4)；§6 `P25-G2-N6/N7`；§7.2；§8 Q8 |
| **B2-1** | Blocker | SOP §3 第 1 步缺第 2 项“取舍”（A/B/C 三角核对）；第 8 项未列出新定规则（数组字面量进 `[]T` 位改报 `E0345` 等）供用户裁定。 | 新增 **§1.3 设计取舍（A / B / C 三角核对）**；在 §8 补齐 **Q7～Q10** 全部新发现规则细则并经用户拍板确认。其中 **Q9 用户已裁定（接受推荐）**：位置数组字面量 `[e1, ...]` 本征类型为 `[N]T`，在 `[]T` 期望位置（含绑定初值位 `P25-G1-N11a` 与调用实参位 `P25-G1-N11b` `g([7, 2])`）统一报 `E0345`（语料与 71 个库/基准文件 0 影响）。 | §1.3；§2.1 VC-5 #4；§2.4 (1)；§5.2；§6 `P25-G1-N11a/b`；§8 Q7～Q10 |
| **B2-2～4** | Blocker | VC-5 #2 可空合流规则、VC-5 #1 `String + str` 算符依据、VC-4 `String`/`Vec` 接收者不调视图 `impl` 与现状的关系未注明。 | **Q10 用户已裁定（按评审建议修订）**：VC-4 注明 `String`/`Vec` 接收者不调视图 `impl` 与现状一致（非新收窄）；VC-5 #1 注明 `String + String` 基于 `next/10` 表 4 内建同型算符签名；VC-5 #2 注明可空合流 `(T, T?) → T?`、`(T, null) → T?` 沿用 `core/01 §1.4` 既有规则，非本提案变更。 | §2.1 VC-4、VC-5 #1/#2；§8 Q10 |
| **M1** | Major | 正反例表 `G1-N11` 现状列（绑定初值位实测为 `拒绝 E0207`）与 `G2-P2` 现状列（实测为 `接受 / pass（返回 1，写透丢失）`）不符；落地后未按检查器与 `jrt` 分列；组 3 未标“目标值（待实测）”。 | 将 `G1-N11` 拆为 `P25-G1-N11a`（绑定初值位，现状 `拒绝 E0207`）与 `P25-G1-N11b`（实参位 `g([7, 2])`，现状 `接受 / pass（返回 9）`）；修正 `P25-G2-P2` 现状列为 `接受 / pass（返回 1，写透丢失）`；将 §6.1 表拆分为 `现状（检查器）`、`现状（jrt）`、`落地后（检查器）`、`落地后（jrt）` 四栏；组 3 四行全部标明 `目标值（待 S5 实测）`。 | §6.1；§6.2 `P25-G1-N11a/b`、`P25-G2-P2`；§6.4 `P25-G3-*` |
| **M2** | Major | 触点清单与替换稿引文/行号不准（`next/10` 表 1 `literal` 在第 47 行、表 4 现表 12 列顺序、`decl_check.ts:117` 原文、`compat` `:5059-5069` 与 `:5102`、`gen.ts` `demoteSlice` 定义 `:694` 与 14 处调用行号），且漏列 `next/08` 4 个诊断码、`soundness_matrix.ts`、历史探针及 `next/01 §2.1` 保留句。 | 逐一核对仓库源码与规范原文并修正：§2.4 (2) 补齐 `next/10` 表 1 第 47 行 `literal` 原文替换稿并按现表 12 列顺序改写表 4 `[N]T.as_slice` 行；§2.4 (4) 保留 `next/01 §2.1` 原文末句“切片与 `str` 的擦除同样校验 `impl`，元素类型不符报 `E0512`”；§2.4 (6) 补齐 `next/08` 中 `E0202`（第 52 行）、`E0207`（第 56 行）、`E0345`（第 119 行）、`E0512`（第 133 行）触点说明；§5.1/§5.2 修正 `decl_check.ts:117` 原文、`compat`（`:5059-5069`、`STR_NAMES` `:5102`）、`unifyForParam`（`:2839-2843`）、`assertCompat`（`:5685, 5718`）、`gen.ts` `demoteSlice`（定义 `:694-702`，14 处调用 `:861, 883, 1685, 1746, 1779, 1875, 2243, 2563, 2648, 3296, 3338, 3341, 3380, 3391`），并补列 `soundness_matrix.ts` 与 `docs/tests/2026-11-05_r13/r14/r15` 探针触点。 | §2.4 (2)/(4)/(6)；§5.1；§5.2 |
| **M3** | Major | §5.3 回测反查的套件名（E6/E8/E14）和公理名（A12）与 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2 不符。 | 严格按 [`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2 原表照抄公理名（`A1`、`A4`、`A6`、`A12 边界守恒`）与回归套件名（`E6 词法`、`E8 解析`、`E9 诊断码注册表同步`、`E14 K0 公理语料`、`E16 规范内嵌示例语料`、`E25 builtin-sync`、`E26 C15 比较`、`E27 视图逃逸矩阵`、`E28 类型矩阵`），并将提案额外追加的套件单独列入“本提案追加回归项”列。 | §4；§5.3 |
| **M4** | Major | 提案未写复现命令和变异内容摘要；任务日志与交接汇总的矩阵名称、格数、语料编号、诊断码（`E0301` vs `E0345`）和章节号（`§2.2` vs `§3.2`）与提案正文不一致。 | 在提案新增 **§7.0 复现方法、命令与变异内容摘要**（对齐附录 A.1 的 `G1`、`S3a`、`S3b`、`S3a+S5`、`S3b+S5` 原型及复现命令）；同步修正 [`docs/log/tasks/T-20261106-p25-proposal.md`](../../../../log/tasks/T-20261106-p25-proposal.md) 与 [`docs/handoff/T-20261106-p25-proposal.md`](../../../../handoff/T-20261106-p25-proposal.md) 中的全部数字、编号、诊断码与章节引用。 | §7.0；任务日志；交接汇总 |
| **Minor 1** | Minor | VC-1 将返回 `str ! StrError` 的 `s.slice(start, len)` 直接列在显式转换点中，未注明需错误处理。 | 在 §2.1 VC-1 表格与正文中注明：`s.slice(start, len)` 返回 `str ! StrError`，需配合 `try` / `?` 或 `catch` 处理错误，完整切片转换统一写 `s.as_str()`。 | §2.1 VC-1 |
| **Minor 2** | Minor | 示例 `bad_vo_overwrite` 的注释把形参 `v` 写成 `local:v`。 | 修正 §6.3 `P25-G2-N3`（`bad_vo_overwrite`）注释为 `Origin(d) = {local:r, In(v)}`。 | §6.3 `P25-G2-N3` |
| **Minor 3** | Minor | DO-1 形参情形未写明 $\text{Place}(p) \in \text{Legal}(\text{ret}) \iff \neg\text{TrivialCopy}(\text{Type}(p))$（`core/02 §2.6`），未说明收窄 1 只是将该已有规则推广到视图类型。 | 在 §2.2 DO-1 与 DO-4 收窄 1 明确写入 $\text{Place}(p) \in \text{Legal}(\text{ret}) \iff \neg\text{TrivialCopy}(\text{Type}(p))$（`core/02 §2.6`），并对照说明现状对 `i64` 等平凡复制形参返回 `dyn` 已报 `E0207`，收窄 1 只是消除视图类型的豁免。 | §2.2 DO-1、DO-4 收窄 1 |
| **Minor 4** | Minor | 块出口拦截条文位置在交接汇总中误写为 `core/03 §2.2`，与正文 `core/03 §3.2` 末不一致。 | 统一以正文 `core/03 §3.2` 末为准，修正交接文档汇总与任务日志。 | 交接汇总；任务日志 |
| **Minor 5** | Minor | 探针 `STR-concat`（`val b: String = a + String.from_str("cd")`）触发 `jrt` 拼接临时值泄漏 `[LEAK] strbuf String`，建议登记进 S2 回归观察项。 | 已在 §5.2 `S2` 落地触点清单末尾增补 **S2 附带回归观察项**（排查并修复 `String + String` 右操作数为临时 `String` 时的 `jrt` 临时缓冲释放）。 | §5.2 S2 观察项 |


---

## 附录 C：`v2` 定点复核（claude-acceptance，2026-11-06，复核对象 `v2` @ `800ded3`）

**结论：定点复核未通过，但范围很小。**
- **已闭环：** B1、B2、M1～M3 已闭环，M4 部分闭环。
- **新发现：** Major 3（N1～N3）、Minor 4（n1～n4）。
- **下一步：** 只需改 N1～N3 和 n1～n4。修订为 `v2.1` 后，本线只复核这几项。
- **待用户确认：** 提案写 Q7～Q10 已由用户拍板。本线没有收到用户对这四项的确认，由用户在本次复核结论中一并确认。

### C.1 复测方法

- **提交态：** `S2.1b-r15@800ded3`。编译器与 `a84e79d` 相同。
- **原型 `v2`：** 按 §7.0 的 S3b+S5 文字描述实现，具体有三处改动：
  - **`jrt.dynOf`：**
    - 非位置静态串右值（`!isLoc(v)`）返回静态视图；
    - 位置槽内的静态串就地规范化为视图后返回 `Loc`；
    - 其余一律返回 `Loc`。
  - **`dynEraseOrigin`：** 字符串字面量产出 `static`。
  - **`collectOriginIn` 和 `mapTok`：** 两处统一公式与附录 A.1 相同。
- **探针：** 探针文件在原 39 条之后追加了 3 条，共 42 条。
- **命令：** 与附录 A.1 相同。

### C.2 闭环核对

| 项 | 结论 | 依据 |
| :--- | :---: | :--- |
| B1 | ✅ | §2.2 DO-1 写了 Q7 字面量 `Static`、Q8 临时值 `Temp_stmt`。DO-4 新增收窄 3。VC-5 第 5 行正例和 DO-4 补救写法改为先绑定，原型实测：REM-1、REM-2 报 `E0207`，绑定写法接受。13 格翻转的归因已改正。 |
| B2 | ✅ | 新增 §1.3 取舍。§8 列出 Q7～Q10。合流规则的出处 core/01 §1.4 第 1 条（`S ⪯ T?`、`null ⪯ T?`）属实，`if` 合流按 `compat` 双向取，与现状一致。 |
| M1 | ✅（G2-P2 一行例外，见 N2） | G1-N11 已拆成 a、b 两行，现状与实测一致。表格已按检查器 / `jrt` 分四列。组 3 已标“目标值（待 S5 实测）”。 |
| M2 | ✅ | next/10 表 1 第 47 行、表 4 的 12 列格式、`decl_check.ts:117` 原文、`compat` 的 `:5059-5069` 与 `:5102`、`gen.ts` 的 `:694` 和 14 处调用、next/08 第 52/56/119/133 行、`soundness_matrix.ts` 的 `:120/2095/2592/2607/2630`，逐项与仓库一致。 |
| M3 | ✅ | §5.3 按回测清单 §2 原行照抄，追加套件单列一栏。 |
| M4 | ⚠️ 部分闭环 | 提案新增 §7.0，复现方法可用。但任务日志里仍有编造的格名，见 N3。 |
| Minor 1～5 | ✅ | 均已处理。 |

### C.3 新发现的 Major

**N1：§3 第 2 条按“值是否为位置”判定字面量，照文字实现后，绑定位的字面量进 `dyn` 在 `jrt` 中报 `UAF`，与 G2-P3 和 §7.2 的断言矛盾。**

- **实测：** 原型 `v2` 下各写法的结果如下。

  | 写法 | 检查器 | `jrt` |
  | :--- | :--- | :--- |
  | `val d: dyn Tq = "abc"; return d.q()`（LIT-dyn-str-impl，即 G2-P3） | 接受 | `violation: [UAF] 位置 <临时> 的存储已释放` |
  | `td("abc")`（实参位，LIT-arg） | 接受 | `pass` |
  | 先 `val s: str = "abc"` 再擦除（LIT-bound-str） | 接受 | `pass` |
  | E28 `r12/r2/str` | — | `accept_bad` |

  在 E28 的 `accept_bad` 中，除 `b-J13`、`b-J14`、`J4` 外，多出的就是 `r12/r2/str`。
- **原因：** 生成的代码在绑定位先把字面量放进 `<临时>` 槽，再交给 `dynOf`。所以入参是 `Loc`，命中“位置槽就地规范化后返回 `Loc`”那一支，临时槽在语句末死亡。
- **要求：** 抽象机语义应当按源表达式判定，而不是按值的表示判定：被擦除的源表达式是字符串字面量时，不论生成的代码是否把它放进临时槽，`dynOf` 一律产出指向静态头的视图。
  - §3 第 2 条要改写成这条规则。
  - §7.0 的 S3b 描述要和实际测出“28 格”的那份改动逐字一致。
  - G2-P3 的“落地后 `jrt` `pass`”要在改写后的规则下实测填写。

**N2：G2-P2 的“落地后（检查器）接受”与统一公式不符。**

- **实测：** 原型 `v2` 下，`var s = v.as_slice(); val d: mut dyn Tm = s; d.shrink(); return s.len()` 报 **`E0106`**。
- **原因：** 统一公式让 `d` 的来源包含 `{s}`。按 DO-3 和 core/03 §3.2，`mut dyn` 的活跃区间基线是词法作用域，在同一块内读 `s` 属于对 `MutBorrowed` 宿主的直接只读访问。现状能接受，是因为纯切片只继承视图来源，`s` 没有被锁。
- **对照：** 把擦除和调用放进内层块，即 `if true { val d: mut dyn Tm = s; d.shrink() }` 之后再 `return s.len()`，原型接受，`jrt` `pass` 返回 0，写透生效（探针 G2-P2-inner）。
- **要求：**
  - 把 G2-P2 的正例改成内层块写法。
  - 原写法改记为收窄示例（`E0106`），写进 DO-4，或者作为 DO-3 的反例。

**N3：任务日志仍有编造的矩阵格名，违反铁律 7，M4 未闭环。**

- **问题：** [`T-20261106-p25-proposal`](../../../../log/tasks/T-20261106-p25-proposal.md) 第 47 行列出的 E28 格名在 `soundness_matrix.ts` 和全部探针文件中都不存在（grep 计数为 0）。这些格名包括：
  - `arr_i64_3/to_slice_i64/{bind,arg}`
  - `vec_i64/to_slice_i64/{bind,arg}`
  - `r14/I1-arr-ret-slice` … `r14/I7-arr-idx-call-slice`
  - `r14d/arr/{ret_val,ret_tail,…}/use`

  提案 §7.1 的名单是正确的：`xtype/String_into_str` 等 4 格、`r14/I13/I14/I20/I22/I23/I25/I26`、`r14d/arr/{if,match,or}/{bind,asg,field,arg}`。
- **要求：** 日志改成从实际运行输出复制的名单。日志中只写实测输出里出现过的名字。

### C.4 Minor

- **n1：§7.2 的格数加错。** 文中写“另有 **12 格**”，下面列的是 8 + 1 + 4 = 13 格。原型 `v2` 实测也是 13 格（`r11m1/ret/call`、`r14/J43`、`vo` 9 格、`sc/asg/read`、`vv/asg/read`）。应改为 13；任务日志第 54 行同样要改。
- **n2：§7.0 S5 的改动描述与代码对不上。** 文中写的是 `peeled.expr.kind === "lit" && typeof peeled.expr.value === "string"`，但 Core 的字面量节点是 `{ kind: "literal", lit: "string" }`（`hir/core_ast.ts:37`），照抄的代码不成立。应写成实际运行过的那句。
- **n3：VC-5 第 1 行的出处行号不对。** 它引 `decl_check.ts:4364,5972` 作字符串拼接规则的出处，但这两处分别是 `if` 合流和字面量定向代码，不是拼接检查。应改引实际判定 `+` 两侧类型的位置，或者只引 next/10 的内建算符登记。
- **n4：交接汇总的写法违反协作规则。** v2 用替换的方式改写了交接文档的“完成情况汇总”。协作规则 §4 要求交接文档只往末尾追加，修订应当追加一段“v2 修订汇总”，保留 v1 的原文。本线 v1 阶段也有过同类违规，已在验收日志中登记。

### C.5 `v2.1` 复核范围

- **改动范围：** N1～N3、n1～n4。
- **本线复核：**
  - 按 C.1 的方法重跑 E28 和 42 条探针，核对：G2-P3、G2-P2、`r12/r2/str`、翻转格数；
  - 核对任务日志中的格名。
- **用户确认：** 同时请用户确认 Q7～Q10。

### C.6 用户确认（2026-11-06）

用户确认 Q7～Q10 按推荐拍板。附录 C 首段与 C.5 的“待用户确认”就此关闭。`v2.1` 只需修订 N1～N3、n1～n4。

---

## 附录 D：`v2.1` 修订对账表（响应附录 C 定点复核）

| 复核项 | 级别 | 问题摘要 | `v2.1` 修订处理结果与实测核对 | 对应章节 / 锚点 |
| :--- | :---: | :--- | :--- | :--- |
| **N1** | Major | §3 第 2 条与 §7.0 `S3b` 按 `!isLoc(v)` 判定字符串字面量，但 `gen.ts` 在绑定位（`val d: dyn Tq = "abc"`）先把字面量放入 `<临时>` 槽再传给 `dynOf`，导致 `G2-P3`（`LIT-dyn-str-impl`）和 `E28` `r12/r2/str` 在 `jrt` 中报 `UAF`。 | 1. **改写 §3 第 2 条与 §5.2**：抽象机按被擦除的源是否为 `.rodata` 字符串字面量（`isStr(inner) && inner.sb.res === null`）判定，不论 `gen.ts` 是否先将其放入 `<临时>` 槽，`dynOf` 一律原样保留静态串字面量分支产出指向静态头的 `View`，只删除 `if (isView(inner)) out = inner;` 与 `else if (this.viewOnlyRecord(inner)) out = this.copy(inner);`；<br>2. **改写 §7.0 `S3b`**：与附录 A.1 测出 28 格的 `S3b` 改动逐字一致；<br>3. **重跑实测**：在导出副本上按改写后的 `S3b+S5` 实测，`G2-P3`（`LIT-dyn-str-impl`）、`LIT-arg`、`LIT-bound-str` 与 `E28` `r12/r2/str` 检查器均接受且 `jrt` 全部 `pass`（返回 `3`），`E28` 异常精确为 41 格（28 格 `S3b` 漏报中 25 格转为 `reject` + 3 格 `b-J13, b-J14, J4` 待 `S5` + 13 格收窄翻转）。 | §3 第 2 条；§5.2 `jrt.ts` 行；§6.1 `P25-G2-P3`；§7.0 `S3b` |
| **N2** | Major | `G2-P2`（`var s = v.as_slice(); val d: mut dyn Tm = s; d.shrink(); return s.len()`）在统一公式下因 $\{s\} \subseteq \text{Origin}(d)$ 且 `d` 的词法块作用域未结束，检查器实测报 `E0106`。 | 1. 将 **§6.1 / §6.3 `P25-G2-P2`** 正例改为内层块写法 `if true { val d: mut dyn Tm = s; d.shrink() }; return s.len()`（探针 `G2-P2-inner`，原型实测：检查器**接受**，`jrt` **`pass` 返回 `0`**，写透生效）；<br>2. 新增 **`P25-G2-N8`** 记录同块内未出 `d` 作用域直接读 `s.len()` 的反例（原型实测：检查器**拒绝 `E0106`**，`jrt` `pass` 返回 `0`），并在 **§2.2.1 DO-3** 写明该词法作用域 `MutBorrowed` 规则。 | §2.2.1 DO-3；§6.1 `P25-G2-N8`、`P25-G2-P2`；§6.3 (c) |
| **N3** | Major | 任务日志 [`T-20261106-p25-proposal.md`](../../../../log/tasks/T-20261106-p25-proposal.md) 第 47 行等处仍有编造的 E28 格名，违反铁律 7。 | 已将 [`docs/log/tasks/T-20261106-p25-proposal.md`](../../../../log/tasks/T-20261106-p25-proposal.md) 中所有 E28 格名全部替换为从 `soundness_matrix.ts --matrix=type` 实际输出复制的真实格名（与提案 §7.1、§7.2 逐字一致）。 | 任务日志 §2.2 |
| **n1** | Minor | §7.2 与任务日志将 `8 + 1 + 4 = 13` 格翻转误写为 `12 格`。 | 已在 §7.2 与任务日志中统一修正为 **13 格**（8 格 `r14d/dyn/vo/{bind,asg,field,enum}/{write,own}` + 1 格 `r11m1/ret/call` + 4 格 `r14/J43`、`r14d/dyn/{vo,sc,vv}/asg/read`）。 | §7.2；任务日志 §2.2 |
| **n2** | Minor | §7.0 S5 与 §5.2 将 Core 字符串字面量判定写成 `peeled.expr.kind === "lit" && typeof peeled.expr.value === "string"`，与 [`hir/core_ast.ts:37`](../../../../../compiler/src/hir/core_ast.ts#L37) 不符。 | 已修正为实际运行的 `peeled.expr.kind === "literal" && peeled.expr.lit === "string"`（[`hir/core_ast.ts:37`](../../../../../compiler/src/hir/core_ast.ts#L37)）。 | §5.2；§7.0 |
| **n3** | Minor | VC-5 #1 引用 `decl_check.ts:4364,5972` 作为字符串拼接规则出处，行号不对应二元算符检查。 | 已修正为引用 [`next/10` 表 4](../specs/next/10_builtins_registry.md#L166-L192) 内建算符登记与 [`decl_check.ts:5912-5978` `checkBinaryCompat`](../../../../../compiler/src/verify/decl_check.ts#L5912-L5978)。 | §2.1 VC-5 #1 |
| **n4** | Minor | `v2` 直接覆盖改写了交接文档的“完成情况汇总”，违反 [`agent_collaboration.md`](../../../../rules/agent_collaboration.md) §4 只追加不改写的规定。 | 已在 [`docs/handoff/T-20261106-p25-proposal.md`](../../../../handoff/T-20261106-p25-proposal.md) 中恢复 `6199f52` 的 `v1` 原始“完成情况汇总”，并在其末尾以只追加方式附上 `v2` 与 `v2.1` 修订汇总及勘误说明。 | 交接文档文末 |


---

## 附录 E：`v2.1` 定点复核（claude-acceptance，2026-11-06，复核对象 `v2.1` @ `1ec7ccd`）

**结论：附录 C 的 N1～N3、n1～n4 全部闭环；新发现 Major 1 项（R1）、Minor 1 项（r1）。**
- R1 只需改一个判定条件，改完后实测数字不变（见 E.2）。
- 建议：R1 改正后，本线只核对这一处，不再整轮复核，结论即为“评审通过，可交用户拍板合入”。
- 附录 A、C 的原文未被改动，只多了一条分隔线。

### E.1 闭环核对（原型 `v2.1-as-written`：jrt 按 §3 第 2 条实现，检查器为 S5 加 Q7，命令同附录 A.1）

| 项 | 结论 | 实测 |
| :--- | :---: | :--- |
| **N1**（字面量进 `dyn`） | ✅ | 三个字面量探针（`LIT-dyn-str-impl` 即 G2-P3、`LIT-arg`、`LIT-bound-str`）检查器均接受，`jrt` 均 `pass` 3；E28 中 `r12/r2/str` 已不在异常名单。 |
| **N1**（`§7.0`、`§7.2` 数字） | ✅ | 语料 430/430；E27 异常 0；E28 异常 41 格，其中 `accept_bad` 3 格（`r13/b-J13`、`r13/b-J14`、`r14/J4`），由接受翻为拒绝 38 格（25 格拦截加 13 格翻转）。只改 `jrt`、检查器保持现状时，E28 暴露 28 格 `accept_bad`，名单与 §7.2 一致。 |
| **N2**（`mut dyn` 写透正例） | ✅ | G2-P2 原写法（即 G2-N8）报 `E0106`；G2-P2-inner 接受，`jrt` `pass` 0。 |
| **N3**（任务日志格名） | ✅ | 日志里的矩阵格名都能在实际运行输出中找到，只有 `r13/b-J1..b-J25` 一项是区间简写（见 r1）。 |
| **n1～n4** | ✅ | 13 格写法、`literal` 判定句、`checkBinaryCompat` 出处均已改正；交接文档的 v1 汇总已恢复原文，v2 和 v2.1 汇总改为在文末追加。 |

### E.2 新发现

**R1（Major）：§3 第 2 条的字面量判定条件过宽，具名 `str` 变量被覆写后 `jrt` 检不出 `STALE_REF`。**

- **问题：** 规则正文写的是“按被擦除的源是否为字符串字面量判定”，但实现条件 `isStr(inner) && inner.sb.res === null` 判的是槽里存的值。凡是存着字面量值的具名 `str` 变量，例如 `var s: str = "abc"`，都会命中这一支，得到静态视图，而不是指向 `s` 的位置引用。
- **反例：** `var s: str = "abc"; val d: dyn Tq = s; s = "wxyz"; return d.q()`（探针 `STRSLOT-overwrite`）。
  - 在 C99 下，`data_ptr` 指向槽 `s`，覆写之后 `d` 读到的是新内容，抽象机应报 `STALE_REF`。
  - 按 §3 实现的 `jrt`（检查器保持现状）给出 `pass` 3，没有报违例。
- **影响：** 统一公式下检查器会报 `E0202`，所以检查器层面没有漏洞。但 `jrt` 作为裁判在这一类形态上看不见违例，这正是 S3 要消除的“`jrt` 掩盖违例”。
- **建议改法：**
  - 判定条件加上“源是语句临时槽”，即 `dynOf` 中已有的 `temp`（`<临时>`、`<右值临时>`、`<借用临时>`）：只有非位置入参，或临时槽里的静态串，才产出静态视图；具名槽里的静态串就地规范化为视图，再返回 `Loc`。
  - 本线按这个改法做了原型 `v2.1-src`，实测结果如下：

  | 场景 | 结果 |
  | :--- | :--- |
  | 只改 `jrt`，探针 `STRSLOT-overwrite` | 报 `[STALE_REF] 位置 s 取得后已被移出、覆写或重新分配` |
  | 只改 `jrt`，探针 `STRSLOT-ret`、`STRSLOT-param-ret` | 报 `UAF` |
  | 只改 `jrt`，字面量三个探针与 G2-P2 | 结果不变 |
  | 只改 `jrt`，E28 | 暴露 28 格，名单与 §7.2 相同 |
  | 加上 S5 检查器 | 语料 430/430，E27 0 异常，E28 异常 41 格，与 `v2.1-as-written` 完全相同 |

- **要求：** 同步修改 §3 第 2 条、§5.2 中 `jrt.ts` 那一行、§7.0 的 S3b 描述，并在正反例表补 `STRSLOT-overwrite` 一行：

  | 现状（检查器） | 现状（`jrt`） | 落地后（检查器） | 落地后（`jrt`） |
  | :--- | :--- | :--- | :--- |
  | 接受 | `pass` 3 | 拒绝 `E0202` | `STALE_REF` |

**r1（Minor）：任务日志有两处与实际不符。**

- 第 76 行引的 `jrt` 代码 `{ k: "view", sb: inner.sb, off: inner.off, len: inner.len }` 在仓库里不存在。实际代码是 `{ k: "view", sb: inner.sb, buf: null, cells: [], lo: 0, hi: inner.sb.text.length }`，提案 §3 写的是对的。
- 第 53 行的 `r13/b-J1..b-J25` 不是一段连续区间，应列出 9 个格名。

### E.3 复测记录

- **探针：** 探针文件追加了 3 条 `STRSLOT-*`，共 45 条。
- **原型副本：** `acc_p25v21w`（按 §3 原文）、`acc_p25v21`（R1 改法加 S5）、`acc_p25j21`（R1 改法，检查器保持现状）。三份副本都在本线的 scratchpad，不进工作树。

---

## 附录 F：`v2.2` 修订与评审结论（claude-acceptance，2026-11-06）

- **修订人：** claude-acceptance。用户指示“你直接改吧”，本线因此直接修订了附录 E 的 R1、r1，没有退回 antigravity。由于修订人和评审人是同一方，下表逐项写明改了什么、依据哪次实测，用户拍板前可以只核对这几处。

| 项 | 改动位置 | 改动内容 | 实测依据（附录 E.2、E.3） |
| :--- | :--- | :--- | :--- |
| **R1** | §3 第 2 条 | 字面量改为按源表达式判定：只有非位置右值或语句临时槽里的字面量才产出静态 `View`；具名槽里存着字面量时，就地规范化后返回 `Loc` | 原型 `v2.1-src`：探针 `STRSLOT-overwrite` 报 `STALE_REF`；字面量三个探针 `pass` 3；G2-P2-inner `pass` 0 |
| **R1** | §5.2 `jrt.ts` 行、§7.0 S3b | 同上，并写明 `v2.1` 写法与 `v2.2` 写法的数字差异 | 两种写法下语料 430/430、E27 异常 0、E28 异常 41 格完全相同；只改 `jrt` 时都暴露 28 格 |
| **R1** | §6 计数与 §6.1 表格 | 正反例 37 例改为 38 例；新增 `P25-G2-N9`（`STRSLOT-overwrite`） | 现状：接受，`pass` 3（提交态）；落地后：检查器 `E0202`（`acc_p25v21`），`jrt` `STALE_REF`（`acc_p25j21`） |
| **r1** | 任务日志、§1.2、§7.2 | 引用的 `jrt` 代码改为仓库实际代码；`r13/b-J1..b-J25`、`r14/J1..J44, T6, T7` 两处区间简写改为逐个列出 9 格和 19 格；任务日志末尾追加勘误说明 | 格名取自 S3 实测输出 |

- **评审结论：** 附录 A、C、E 的问题已全部闭环，P-25 `v2.2` 评审通过，文本可以交用户拍板。按规范变更 SOP 第 2 步，评审通过只说明文本可以合入，不代表实现完成。拍板之后，S2、S3、S5 按 §5 的触点清单同批落地。
- **拍板前仍不改现行规范**（铁律 3）。本次只改了提案、提案总表 README、任务日志和本线日志。

---

## 拍板结论（2026-11-06）

- 用户拍板通过 `P-25` `v2.2`，涵盖三组规则以及 Q2～Q5、Q7～Q10 的裁定。
- 落地分段：组 1 进 S2；组 2 的 `jrt` 部分进 S3，检查器部分进 S5；组 3 进 S5。
- 触点清单和准出数字已抄入 [R15 计划 §9](../../../../plan/archive/s2_1b_r15_structural_plan.md)。A1 回填审计的结论出来后并入计划 §9.4。
- 按铁律 3，现行规范卷在各段实施时与真值源、编译器、语料同批切换。拍板本身不改现行规范。



---

## 落地记录与勘误（claude-acceptance）

### 组 1 落地（S2，2026-11-06）

- **提交：** `142c324`（实现、规范、生成物、语料、矩阵），`7a0b4b9`（日志、汇总）。验收见 [R15 验收报告](../../../../tests/2026-11-06_r15_acceptance.md) §4。
- **规范文字：** §2.4 第 (1)、(2)、(3)、(6)、(7) 稿共 10 处逐字落地，只有下面勘误第 1 条那一处不同。

### 勘误

1. **§2.4 第 (6) 稿，next/10 表 4 的 `as_slice` 行：** “阶段”一列原稿写“阶段 2 (`S2.1b-3` / `P-25`)”。next/10 第 4 条规定 `builtin-sync` 只导出阶段 1 的条目，照抄的话方法不会导出，本提案自己的准出（352 个方法、显式 `as_slice` 接受）就达不到。落地时改为“阶段 1 末 (`S2.1b-3` / `P-25`)”，这是用户的选择（2026-11-06 用户确认）。
2. **§6.1 组 1 的“落地后（`jrt`）”一栏，`G1-N4`、`G1-N11a`：** 这一栏是在保留 `demoteSlice` 的原型副本上测的。两例落地后都被静态拒绝，`jrt` 一栏只是强行运行时的结果；删除 `demoteSlice` 以后强行运行的结果和表中不同。这一栏不作为准出依据。
3. **§2.1 VC-5 第 2 类的例子 `val x = if c { "a" } else { s_str }`（“定型为 `str`”）：** 这个写法和 next/00 §2.1 的规则一冲突（没有标注的 `val` 必须结果类型本行可见，`if` 不在豁免的写法里），现行编译器报 `E0311`。“没有外层期望类型时的合流规则”本身不受影响，但例子要换成不经过没有标注的 `val` 的位置。台账 D15。
4. **§2.1 VC-5 第 1 类说 `s_String + "lit"` 合法，** 但落地后编译器仍然报 `E0345`（起点就有，§6 的 22 例里没有这一例）。规则不变，属于实现缺陷，台账 D14，S5 修。
5. **DO-1 收窄 1 的适用范围：** 原文只明列了 `[]i64`、`str`、`Sv`、`Vo`，没有写“视图加标量字段”的记录（如 `struct Sc { s: []i64, n: i64 }`）作只读形参擦除后返回是否适用。**2026-11-06 用户裁定：适用，报 `E0207`。** 理由是它的字段都按位复制，形参落在被调方的副本上。条文在 S5 与 core/03 替换稿一起补上（R15 台账 D10）。
