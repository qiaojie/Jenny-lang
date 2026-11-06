# 取消视图隐式构造与统一栈 `dyn` 来源提案（P-25）

> **提案编号**：P-25（`v1`，2026-11-06）
> **状态**：待评审（2026-11-06 用户已确认 [`s2_1b_r15_structural_plan.md`](../../../plan/s2_1b_r15_structural_plan.md) §3 的 Q1～Q6 全部按建议执行；本提案进入 [`spec_change_sop.md`](../../../rules/spec_change_sop.md) §3 第 2 步独立评审）
> **变更级别**：A 语言变更（[`spec_change_sop.md`](../../../rules/spec_change_sop.md) §1）——收回隐式借用视图构造、统一栈 `dyn` 的来源规则、明确块出口拦截块内局部令牌的诊断码，并新增内建方法 `[N]T.as_slice(self) -> []T`。
> **来源**：[S2.1b-3 R15 不收敛报告](../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9（第 2 项、第 3.1 项、第 4.2 项）、[S2.1b-3 R15 结构收口计划](../../../plan/s2_1b_r15_structural_plan.md) §2 第 2 项 / §3 Q2～Q5 / §4 S1–S3。
> **关联任务**：[`T-20261106-p25-proposal`](../../../handoff/T-20261106-p25-proposal.md)（提案起草，`antigravity`）；[`T-20261104-r8-dict-fix`](../../../handoff/T-20261104-r8-dict-fix.md) / [`T-20261104-r8-dict-accept`](../../../handoff/T-20261104-r8-dict-accept.md)（分段实施与独立验收）。
> **影响的规范卷**：[`core/01_types.md`](../core/01_types.md)（§1.4、§2、§3、§3.3）、[`core/03_views_and_origin.md`](../core/03_views_and_origin.md)（§3.1、§3.3）、[`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)（§2.1）、[`next/10_builtins_registry.md`](../next/10_builtins_registry.md)（表 1、表 4）及双路生成物 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 与 [`compiler/src/sema/builtins.gen.ts`](../../../../compiler/src/sema/builtins.gen.ts)。不改文法，不新增诊断码号，不改公理。
> **影响的编译器与运行期消费者**：[`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts)、[`compiler/src/verify/ownership_checker.ts`](../../../../compiler/src/verify/ownership_checker.ts)、[`compiler/src/hir/desugar.ts`](../../../../compiler/src/hir/desugar.ts)、[`compiler/src/backend/js/gen.ts`](../../../../compiler/src/backend/js/gen.ts)、[`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts)、[`compiler/tools/soundness_matrix.ts`](../../../../compiler/tools/soundness_matrix.ts)。

---

## 0. 提要

`S2.1b-3` 在 R8～R15 连续 8 轮未能收敛，直接原因是两条会**在任意期望类型位置暗中产生新借用边**的规则，迫使前端、所有权检查器、JS 代码生成器和参考执行 `jrt` 在十余类语法去向与十余种表达式形态的笛卡尔积上各自打补丁：

1. **隐式借用视图构造**（`[N]T → []T`、`Vec<T> → []T`、`String → str`）：一个原本是拥有值或定长数组的值表达式，仅因外层去向类型是视图（`[]T` / `str`），就在没有调用点的位置暗中产生对源存储的借用。
2. **栈 `dyn` 按具体源类型四分法区别对待 `Origin` 与运行期求值**（R12～R14 演化出的“非视图 / 有存储复合视图 / `viewOnlyRecord` / 纯视图 `[]T`·`str`”四分法）：不仅使检查器与 `jrt` 规则分裂，而且在物理 16B 胖指针 `{ data_ptr, vtable_ptr }`（`next/01 §2.1`）下对 `[]T`、`str` 和 `viewOnlyRecord` 而言**在 C99 原生后端上不健全**（`data_ptr` 指向栈槽，槽死或覆写即悬垂，而 `jrt.dynOf` 靠暗中拆包 `View` 和深拷贝 `viewOnlyRecord` 掩盖了运行期违例）。

本提案将 [`2026-11-05_s2_1b_3_convergence_report.md`](../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9 与 [`s2_1b_r15_structural_plan.md`](../../../plan/s2_1b_r15_structural_plan.md) §3 Q2～Q5 的用户裁定收敛为三组正交、封闭的规范规则：

| 规则组 | 规范核心变更 | 解决的根因与效果 |
| :--- | :--- | :--- |
| **组 1：取消视图隐式构造**<br>（§9.2，Q2、Q3） | • 废除 `[N]T → []T`、`Vec<T> → []T`、`String → str` 隐式转换（以及任何 `str → String`、`str/String → literal` 隐式转换），一律显式写 `.as_slice()`、`.as_str()`、`a[i..j]` 或 `String.from_str(s)`；<br>• 保留 `literal → str` 与 `literal → String`（零借用静态池退化），将 `core/01 §3` 退化格修正为 `literal <: String` 与 `literal <: str`（移除 `String <: str`），消除 `core/01 §1.4` 第 2 条与 `§3` 的历史矛盾；<br>• 在 `next/10` 表 4 为 `[N]T` 登记内建方法 `as_slice(self) -> []T`（`retView = selfPlace`、`ensures result.len() == N`）；<br>• 明确接收者、二元比较、`if`/`match`/`??` 分支汇合、泛型实参推导、数组字面量 `[x, y]` 与 `dyn` 擦除位一律不做隐式视图转换。 | 借用视图只在显式调用/切片点（`.as_slice()`、`.as_str()`、`a[i..j]`）产生；删除 `gen.ts` 全部 14 处 `demoteSlice` 及 `ownership_checker.ts` 的 `armOrgArr` 双账本；语料仅 6 条需加 `.as_slice()`/`.as_str()`，`library/` 与 `benchmarks/` 全部现行文件 0 影响。 |
| **组 2：统一栈 `dyn` 的 `Origin` 与抽象机语义**<br>（§9.3 第 1 项，Q5） | • 删除 2026-11-05 写入 `core/03 §3.1` 与 `next/01 §2.1` 的具体源分类规则（`viewOnlyRecord` / `recordHasStorage`）；<br>• 对一切具体源 `x`（无论非视图、纯视图 `[]T`/`str`、只含视图的记录或含拥有字段的复合视图），栈 `dyn Trait` / `mut dyn Trait` 擦除统一为：$$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$（右值临时取 `Temp`；已是 `dyn` 的值转发保持 `Origin(x)`；`heap dyn` / `gc dyn` 仍禁视图 `E0203`）；<br>• `jrt.dynOf` 统一取源位置引用（`Loc`），删除 `isView` 拆包与 `viewOnlyRecord` 运行期复制。 | 与 `next/01 §2.1` 的 16B 胖指针 `{ data_ptr, vtable_ptr }` 物理布局严格同构；彻底关闭 `Sv { t: str }` 返回 `UAF`、`Vo { s: []i64 }` 覆写 `STALE_REF` 与 `fn wrap(s: []i64) -> dyn Tq { return s }` 栈槽悬垂；`spec_corpus` 430/430、`E27` 1155/1155 零回退。 |
| **组 3：块出口拦截块内局部令牌的诊断码**<br>（§9.4 第 2 项，Q4） | • 明确块尾值（含 `if`、`match` 各臂块及普通词法块）的 `Origin` 含本块内声明的局部绑定令牌 `{x}` 时：经 `return` 或函数尾流出报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；流入外层绑定、字段、容器或调用实参（源在块出口先于结果死亡）报 **`E0202_VIEW_INVALIDATION`**。 | 为 S5 在块出口单点拦截块内局部令牌提供明确、可机械判定的规范依据，关闭 `R15-B6`（62 条 `NK*` 探针中臂内局部 `Vec`/`[N]T` 切片逃逸）。 |

---

## 1. 动机与现状

### 1.1 规范现状与内部矛盾

在现行规范（基线 `f9d9381`，编译器代码与 `0ca4e41` / `a84e79d` 相同）中，关于序列与字符串的隐式转换及栈 `dyn` 擦除存在以下矛盾与漏口：

| 位置 | 现行条文 | 问题与矛盾 |
| :--- | :--- | :--- |
| [`core/01 §1.4` 第 2 条](../core/01_types.md#L80) | “`[N]T`、`Vec<T>`、`[]T` 均兼容 `[]T`；`String`、`literal`、`str` 互相兼容（视图化与构造规则另见各卷）” | 1. 声称 `String`、`literal`、`str` **互相兼容**，但 `core/01 §3` 仅允许单向退化，且 `str → String` 需要堆分配（`String.from_str`），`str/String → literal` 需要驻留池查找（`get_literal`/`create_literal`），绝不可能隐式兼容；<br>2. 将拥有值 `Vec<T>`、`String` 和定长数组 `[N]T` 到借用视图 `[]T`、`str` 的**借用产生操作**定义为静默类型兼容，导致任何类型兼容位置都暗藏借用边。 |
| [`core/01 §2` 表](../core/01_types.md#L116) | `[N]T`：“可零成本降级为 `[]T`” | 定长数组 `[N]T` 按值拷贝是 `TrivialCopy`，但降级为 `[]T` 是**借用宿主数组位置**（`Origin = PlaceRoot(a)`）；隐式降级使得同一表达式 `a` 在不同去向类型下具有截然不同的值/借用语义。 |
| [`core/01 §3` & `§3.3`](../core/01_types.md#L145-L197) | `§3`：“子类型退化格：`literal <: String <: str`（零成本向上退化）”；`§3.3`：“`literal` 与 `String` 零成本退化为 `str`” | `literal → String` 与 `literal → str` 均指向 `.rodata` 静态池（`Origin = {Static}`，不产生对局部变量的借用），而 `String → str` 产生对 `String` 绑定的借用冻结（`Origin = PlaceRoot(s)`），把二者混入同一退化链掩盖了借用边界。 |
| [`next/10` 表 4](../next/10_builtins_registry.md#L195-L214) | `Vec<T>` 有 `as_slice(self) -> []T`，`String`/`str`/`literal` 有 `as_str(self) -> str`，但 **`[N]T` 没有 `as_slice`** | 取消 `[N]T → []T` 隐式降级后，若不登记 `[N]T.as_slice(self) -> []T`，用户只能写 `a[0..N]`（重复写长度 `N` 且需走区间边界检查）。 |
| [`core/03 §3.1` 第 2 条](../core/03_views_and_origin.md#L129)<br>[`next/01 §2.1` 第 1 条](../next/01_traits_and_generics.md#L263) | 2026-11-05 R14 写入：“只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。” | 1. **物理 ABI 失真**：按 `next/01 §2.1`，栈 `dyn Trait` 是 16B `{ data_ptr: *void, vtable_ptr }`，`data_ptr` 只能放一个指针——指向源值 `x` 的栈槽地址 `&x`。当 `x` 是 `Vo { s: []i64 }`、`Sv { t: str }`、`[]i64` 或 `str` 时，`data_ptr` 指向栈槽 `x`，`x` 出作用域或被覆写后 `data_ptr` 立即悬垂；<br>2. **检查器与 `jrt` 双双失守**：`jrt.dynOf` 只对 `[]T` 拆包、对 `str` 未拆包，导致 `Sv { t: "abcdefg" }` 擦除为 `dyn Tq` 后返回在检查器放行而 `jrt` 报 `UAF`；同时 `jrt.dynOf` 对 `viewOnlyRecord` 暗中执行 `this.copy(inner)`，掩盖了覆写宿主 `r = ...` 后的 `STALE_REF`。 |

### 1.2 不收敛报告与基线实测（`f9d9381` / `a84e79d`）

根据 [R15 不收敛报告](../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §2–§4 及本提案在导出副本上的实测，上述两条规则造成的系统性后果如下：

1. **转换网格（[`docs/tests/2026-11-05_conversion_grid.py`](../../../tests/2026-11-05_conversion_grid.py)，649 个正向合法组合 + 264 个负向破坏组合）**：
   - 在 5 类转换（`arr2slice`、`slice2dyn`、`str2dyn`、`view2dyn`、`rec2dyn`）× 13 类去向 × 11 种表达式形状中，仅因 `GroupExpr`、`IfExpr`、`MatchExpr`、`??` 与去向位置组合，`decl_check`、`ownership_checker`、`gen.ts` 在 `arr2slice` 和 `*2dyn` 上反复出现漏报（运行期 `UAF`/`STALE_REF` 违例 25 条）与 `illtyped`（92 条）。
   - `gen.ts` 为支持 `[N]T → []T` 隐式降级散落了 **14 处 `demoteSlice` 调用**（[`gen.ts:1685,1746,1770,1807,1810,1858,1877,1994,2563,2648,2667,2980,3159,3175`](../../../../compiler/src/backend/js/gen.ts#L1685)），`ownership_checker.ts` 维护了 `armOrg` 与 `armOrgArr` 两本账（[`ownership_checker.ts:206-209,325-350`](../../../../compiler/src/verify/ownership_checker.ts#L206-L209)）。
2. **栈 `dyn` 来源四分法的实测漏洞**：
   - **检查器现状漏报 `UAF`（`P25-G2-N1`）**：`struct Sv { t: str }` 只含 `str` 视图字段，函数 `fn g() -> dyn Tq { val r: Sv = Sv { t: "abcdefg" }; return r }` 被检查器放行（`viewOnlyRecord(Sv) = true`，不加 `local:r` 令牌，只继承 `"abcdefg"` 的 `Static`），但 `jrt` 执行 `d.q()` 报 **`violation: [UAF] 位置 r 的存储已释放`**。
   - **`jrt.dynOf` 暗中复制/拆包掩盖的 29 格 `E28` 违例**：在导出副本中仅将 `jrt.dynOf` 改为统一取位置引用 `Loc`（删除 `isView` 拆包与 `viewOnlyRecord` 复制，即 S3），`E28` 类型矩阵立即暴露出 **29 格 `accept_bad`（检查器放行、`jrt` 报 `UAF` 或 `STALE_REF`）**，覆盖 `r12/r2/str`、`r13/b-J1..b-J25`（9 格）与 `r14/J1..J44, T6, T7`（19 格）。
3. **块内局部绑定经分支尾值逃逸（`R15-B6`）**：
   - 在 `val t: []i64 = if c { var a: Vec<i64> = mkv7(); a.as_slice() } else { v.as_slice() }`（`P25-G3-N1`）或 `gslice(match n { 0 -> { val q: [2]i64 = [7, 2]; q[0..2] } _ -> { r } })`（`P25-G3-N2`）中，块内局部 `a` / `q` 在臂块出口析构，但其视图令牌流向了块外绑定 `t` 或外层调用 `gslice`，现状检查器 0 诊断放行，`jrt` 分别报 **`[STALE_REF]`** 与 **`[UAF]`**（`2026-11-05_r15_probes.cases` 中 `NK*` 族 62 条探针有 17 条触发运行期违例）。

---

## 2. 规则定义

### 2.1 规则组 1：取消视图隐式构造与字符串退化格修正（§9.2，Q2、Q3）

#### 2.1.1 核心规则（VC-1 ～ VC-5）

1. **VC-1（禁止隐式构造借用视图）**：
   - 取消 `[N]T → []T`、`Vec<T> → []T`、`String → str` 三条隐式转换；
   - `str → String`、`str → literal`、`String → literal` 同样不作隐式转换；
   - 构造切片或字符串视图必须写出显式转换点：
     - `[N]T` 到 `[]T`：`a.as_slice()`（全切片，新增内建方法，见 VC-3）或区间下标 `a[i..j]` / `a[i..=j]`；
     - `Vec<T>` 到 `[]T`：`v.as_slice()` 或区间下标 `v[i..j]` / `v[i..=j]`；
     - `String` 到 `str`：`s.as_str()`、`s.slice(start, len)` 或区间下标 `s[i..j]` / `s[i..=j]`；
     - `str` / `literal` 到 `String`：`String.from_str(s)` 或 `s.to_string()`。
2. **VC-2（保留 `literal` 零成本向上退化，修正字符串退化格，回答 Q2）**：
   - 保留 `literal → str` 与 `literal → String` 两条隐式兼容；
   - 将 [`core/01 §3`](../core/01_types.md#L145) 的字符串退化关系由线性链 `literal <: String <: str` 修正为以 `literal` 为底的二分支半格：
     $$\texttt{literal} <: \texttt{String}, \qquad \texttt{literal} <: \texttt{str}$$
     其中 `String` 与 `str` **互不兼容**（`String ≮: str` 且 `str ≮: String`）；
   - **安全与公理依据**：`literal` 指向编译期 `.rodata` 静态驻留池（或进程级不可变动态驻留池），其二级位域 `tag = 0b00`（`is_rc = 0`）与 `str` 及 `String` 的 `0b00` 字面量态**二进制逐位同构**（`core/01 §3.1–§3.3`）。因此 `literal → str` 的 `Origin = {Static}`，不借用任何栈或堆宿主位置；`literal → String` 是 `0b00` 态按位复制（`retain`/`release` 均为空操作），零堆分配、零借用产生。保留这两条转换完全不触及借用视图分析。
3. **VC-3（登记 `[N]T.as_slice(self) -> []T` 内建方法）**：
   - 在 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 4（`scalars.jni` 归属）为定长数组 `[N]T` 新增实例方法：
     - 签名：`pub fn as_slice(self) -> []T ensures result.len() == N`
     - 接收者模式：`self`（只读借用）
     - 返回视图源：`retView = selfPlace`（调用点 `a.as_slice()` 的 `Origin = PlaceRoot(a)`，在结果视图存活期内冻结宿主位置 `a`，并在返回/逃逸检查中按 `Place(a)` 判定；若 `a` 是非位置右值临时表达式如 `[1, 2].as_slice()`，则 `PlaceRoot` 取 `Temp_stmt`，受 `core/03 §3.4` 语句级临时对象封锁约束）。
4. **VC-4（方法接收者不隐式转换，回答 Q3）**：
   - 当方法调用 `recv.m(...)` 的接收者 `recv`（或一层 `heap` 自动脱壳后的目标类型，[`core/02 §2.5`](../core/02_ownership_and_borrowing.md)）为 `[N]T` 或 `Vec<T>` 时，只查找 `[N]T` 或 `Vec<T>` 自身的内建方法与匹配的 `impl` 块（按 [`next/01 §1.5`](../next/01_traits_and_generics.md) IT-2 实例匹配），**绝不隐式降级去查找 `[]T` 的内建方法或 `impl ... for []T`**；
   - 同理，`String` 作接收者时不回退查找仅定义在 `impl ... for str` 上的用户方法，`literal` 作接收者时按 `next/10` 表 4 已为 `literal` 显式登记的完整方法表（及匹配 `literal` 的 `impl`）分派；
   - 未找到匹配方法时统一报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**。
5. **VC-5（全语法位置一致性——普通兼容位之外的 5 类位置）**：
   除 [`core/01 §1.4` 第 1 条](../core/01_types.md#L74) 列出的普通声明类型兼容位（`val`/`var` 标注初值、赋值右值、函数/方法/闭包实参、`return` 值、结构体/枚举构造字段与位置初始化项、字段默认值）外，以下 5 类语法位置同样严格遵守 VC-1～VC-2：

| # | 语法位置 | `P-25` 精确定义 | 典型正例 / 反例 |
| :-: | :--- | :--- | :--- |
| 1 | **二元运算符与相等/比较公共类型** | `a == b`、`a != b`、`a < b`、`a <= b`、`a > b`、`a >= b` 及算术 `+`（字符串拼接）要求两侧存在公共兼容类型 $C$（使得 $T_a \preceq C$ 且 $T_b \preceq C$）或匹配显式 `@operator` 签名。<br>• `String` 与 `str` 无公共兼容类型，直接比较 `s_String == s_str` 或拼接 `s_String + s_str` 报 **`E0345`**（须写 `s_String.as_str() == s_str` 或 `s_String + String.from_str(s_str)`）；<br>• `literal` 与 `String` 的公共类型为 `String`，`literal` 与 `str` 的公共类型为 `str`，故 `s_String == "lit"`、`s_str == "lit"`、`"a" + "b"` 均合法。 | ✅ `s_str == "ok"`<br>✅ `s_String == "ok"`<br>❌ `s_String == s_str`（`E0345`）<br>❌ `[1, 2] == sl`（`E0345`） |
| 2 | **`if` / `match` / `??` 分支汇合类型（join）** | • 若外层上下文提供了期望类型 $W$（如 `val x: str = if c { "a" } else { s_str }`），各分支尾表达式分别按兼容关系 $T_{\text{arm}} \preceq W$ 校验；<br>• 若无外层期望类型（如 `val x = if c { e1 } else { e2 }`），分支结果类型取各非 `never` 分支的最小公共兼容类型：`(literal, str) → str`、`(literal, String) → String`、`(T, T?) → T?`、`(T, null) → T?`；<br>• `(String, str)`、`([N]T, []T)`、`(Vec<T>, []T)` **不存在公共汇合类型**，无论有无外层标注均报 **`E0345`**。 | ✅ `val x = if c { "a" } else { s_str }`（定型为 `str`）<br>❌ `val x: str = if c { s_String } else { s_str }`（`E0345`）<br>❌ `val x: []i64 = if c { arr } else { sl }`（`E0345`） |
| 3 | **泛型类型实参推导** | 调用点从实参类型 $A$ 向形参模式 $P$ 推导类型形参时（[`decl_check.ts` `unifyForParam`](../../../../compiler/src/verify/decl_check.ts#L2839)）：<br>• 形参为 `[]T`（`TypeSlice`）时，**只与 `[]U`（`TypeSlice`）合一**推出 `T = U`，绝不与 `[N]U`（`TypeArray`）或 `Vec<U>` 合一；传入 `[N]i64` 或 `Vec<i64>` 给 `fn g<T>(s: []T)` 时，`T` 不从该实参推出，随后实参兼容检查报 **`E0345`**；<br>• 形参为 `[N]T`（`TypeArray`）时，只与长度相等的 `[N]U`（`TypeArray`）合一。 | ✅ `g(arr.as_slice())`（推出 `T = i64`）<br>❌ `g(arr)`（`fn g<T>(s: []T)`，报 `E0345`）<br>❌ `g(vec)`（`fn g<T>(s: []T)`，报 `E0345`） |
| 4 | **位置数组字面量 `[x, y]`（`ArrayLitExpr`）** | `[e1, ..., eN]` 的唯一静态类型是定长数组 `[N]T`（[`core/01 §2`](../core/01_types.md#L116)）。当期望类型为 `[N]W` 时，元素按 `W` 定向校验并检查长度等于 `N`；**当期望类型为 `[]W`（`TypeSlice`）时，`[x, y]` 不直接兼容 `[]W`**，报 **`E0345`**（[`decl_check.ts:5685,5718`](../../../../compiler/src/verify/decl_check.ts#L5685) 删去 `\|\| w.kind === "TypeSlice"` 分支）。 | ✅ `val a: [2]i64 = [1, 2]`<br>❌ `val s: []i64 = [1, 2]`（`E0345`）<br>❌ `takes_slice([1, 2])`（`E0345`） |
| 5 | **栈 `dyn` / `heap dyn` 擦除位** | 具体类型值 `x: S` 进入 `dyn Trait` / `mut dyn Trait` / `heap dyn Trait` 位置时，按 `S` 的**原类型实例**查找 `impl Trait for S`（[`next/01 §2.1`](../next/01_traits_and_generics.md#L254)）：<br>• `[N]T` 只匹配 `impl Trait for [N]T`，`Vec<T>` 只匹配 `impl Trait for Vec<T>`，`String` 只匹配 `impl Trait for String`，**绝不回退匹配 `impl Trait for []T` 或 `impl Trait for str`**（缺失报 **`E0512_DYN_ERASURE_WITHOUT_IMPL`**）；<br>• 字符串字面量 `"lit"`（类型 `literal`）进入 `dyn Trait` 位时，若存在 `impl Trait for literal` 则按 `literal` 擦除；若仅有 `impl Trait for str` 或 `impl Trait for String`，须先绑定或显式转换（如 `"lit".as_str()`）。 | ✅ `val d: dyn Tq = arr.as_slice()`（有 `impl Tq for []i64`）<br>❌ `val d: dyn Tq = arr`（无 `impl Tq for [2]i64`，报 `E0512`） |

---

### 2.2 规则组 2：统一栈 `dyn` 的 `Origin`（§9.3 第 1 项，Q5）

#### 2.2.1 核心规则（DO-1 ～ DO-4）

1. **DO-1（栈 `dyn` 擦除的统一来源公式）**：
   在 [`core/03 §3.1` 第 2 条](../core/03_views_and_origin.md#L120) 与 [`next/01 §2.1` 第 1 条](../next/01_traits_and_generics.md#L254) 规定的全部 **7 类擦除语法位置**（① `val`/`var` 绑定初始化式、② 赋值右值、③ 调用实参、④ `return` 返回值、⑤ 结构体构造字段、⑥ 枚举/错误变体载荷、⑦ 定长数组与元组字面量元素），以及包裹在这些位置内层的括号 `(e)`、`if`、`match`、`??` 分支尾表达式上，当具体类型表达式 $x$（$\text{Type}(x)$ 不是 `dyn Trait` / `mut dyn Trait`）擦除为栈 `dyn Trait` 或 `mut dyn Trait` 时，**不区分 $x$ 是非视图、纯视图（`[]T` / `str`）、只含视图的记录还是含拥有字段的复合视图**，所得栈 `dyn` 值的 `Origin` 统一定义为：
   $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
   其中：
   - 若 $x$ 是左值位置（局部变量 $v$、形参 $p$ 或其字段/下标投影），$\text{PlaceRoot}(x)$ 按 [`core/03 §2`](../core/03_views_and_origin.md#L83) 路径规则取其位置根令牌（局部绑定得 `{v}`，形参得 `Place(p)`，穿过视图边得该视图的 `Origin`）；
   - 若 $x$ 是非位置右值临时值（结构体字面量 `Vo { s: ... }`、函数调用返回值 `mk()`、`own` 移出表达式等），$\text{PlaceRoot}(x) = \{\texttt{Temp\_stmt}\}$；
   - 若 $\neg\text{IsView}(\text{Type}(x))$，则 $\text{Origin}(x) = \varnothing$，公式自然退化为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x)$。
2. **DO-2（已是 `dyn` 的值按值转发，不二次套壳）**：
   当源表达式 $d$ 的静态类型已经是 `dyn Trait` 或 `mut dyn Trait`（例如 `val d2: dyn Tq = d1`、函数 `fn pass(d: dyn Tq) -> dyn Tq { return d }` 或把 `d` 传入 `dyn Tq` 形参）时，这是同类型 16B 借用胖指针的按值复制/转发，**不是从具体类型擦除**：
   $$\text{Origin}(d) = \text{Origin}_{\text{view}}(d)$$
   （对形参 `d: dyn Tq` 为 `{In(d)}`，对局部绑定 `d` 为 `d` 已记录的 `Origin`），不叠加 `Place(d)` 或 `{d}`。
3. **DO-3（`mut dyn Trait` 与 `heap dyn` / `gc dyn` 规则保持一致）**：
   - 擦除为 `mut dyn Trait` 要求源位置 $x$ 为可变左值位置（`var` 或 `mut` 形参，否则报 `E0106`）且未处于冻结/借用状态（否则报 `E0202`）；在 `mut dyn` 活跃区间内，$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$ 覆盖的全部根进入 `MutBorrowed` 双向独占封锁（禁写/移交/再借 `mut` 报 `E0202`，禁直接只读访问原宿主报 `E0106`）；
   - `heap dyn Trait` 与 `gc dyn Trait` 仍拒绝任何满足 `IsView` 的具体源（含 `heap View` 与可空包装 `(heap dyn Trait)?`，报 `E0203`）。
4. **DO-4（表达力收窄说明与补救范式，回答 Q5）**：
   与 2026-11-05 的分类规则相比，统一公式 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$ 对“源本身是 `[]T`、`str` 或只含视图字段的记录（`Vo`、`Sv`）”有以下两类有意收窄（确保 C99 16B `{ data_ptr, vtable_ptr }` 物理布局绝对健全）：
   - **收窄 1（被调方局部或按值只读形参擦除后不可直接 `return`）**：
     - 例：`fn wrap(s: []i64) -> dyn Tq { return s }`（`P25-G2-N4`）或 `fn g() -> dyn Tq { val r: Sv = Sv { t: "abcdefg" }; return r }`（`P25-G2-N1`）。
     - 原因：`[]i64`、`str`、`Sv` 均满足 `TrivialCopy`，默认只读形参 `s: []i64` 的落点为被调方栈帧局部副本（[`core/02 §2.6`](../core/02_ownership_and_borrowing.md)），`Place(s) ∉ Legal(ret)`；擦除为 `dyn Tq` 时 `data_ptr` 指向被调方栈槽 `&s` / `&r`，函数返回即悬垂。统一后静态报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**。
     - **补救写法**：① 在调用方擦除后以 `d: dyn Tq` 形参传入（`fn wrap(d: dyn Tq) -> dyn Tq { return d }`，`In(d) ∈ Legal(ret)`）；② 或直接返回具体视图类型 `-> []i64` / `-> Sv`，由调用方在自身栈帧上绑定后再擦除为 `dyn Tq`。
   - **收窄 2（擦除后在 `dyn` 存活期内禁止覆写或移交源视图变量）**：
     - 例：`var s: []i64 = v.as_slice(); val d: dyn Tq = s; s = w.as_slice(); return d.q()`（`P25-G2-N5`）或 `var r: Vo = ...; val d: dyn Tq = r; r = ...; return d.q()`（`P25-G2-N2`）。
     - 原因：`d` 的 `Origin` 含 `{s}` / `{r}`（同时含 `{v}`），`d` 存活期间 `s` 与 `r` 处于 `FrozenByView`，覆写 `s = ...` 或 `r = ...` 会改变或破坏 `d.data_ptr` 所指栈槽内容。统一后静态报 **`E0202_VIEW_INVALIDATION`**。
     - **补救写法**：要让 `d` 改指新源，将 `d` 声明为 `var d: dyn Tq = s; d = w.as_slice()`（重借 `dyn` 槽本身），或另开不可变绑定 `val s2 = w.as_slice()`。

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
   - **去向为函数/闭包返回（`return` 语句值，或函数体/闭包体最外层块尾隐式返回）**：报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（与 [`core/03 §3.3`](../core/03_views_and_origin.md#L143) $\text{Origin}(e) \subseteq \text{Legal}(\text{ret})$ 规则统一）；
   - **去向为外层绑定初始化（`val`/`var`）、外层赋值（`=`）、结构体字段/枚举载荷/数组元组元素、或外层函数/方法/算符调用实参**（即块尾值流入块外仍存活的位置或外层调用，而块内源绑定在块出口死亡）：报 **`E0202_VIEW_INVALIDATION`**（源在结果视图活跃区间内先于视图死亡，违反 [`core/03 §3.2`](../core/03_views_and_origin.md#L134) $\text{Live}(v) \subseteq \text{Alive}(S)$）。
   - *注*：若外层去向同时违反超寿命堆/全局/非视图容器驻留（如 `new heap Box { s: if c { local_vec.as_slice() } else { ... } }`），`E0203_VIEW_STRUCT_ESCAPE` 照常由去向位置规则检查；块出口对块内局部源失活报 `E0202`（去向已报错误时不重复叠报同源诊断）。

---

### 2.4 受影响规范章节的精确替换条文

本提案拍板后，S2 与 S3/S5 落地的规范条文逐字替换如下：

#### (1) [`core/01_types.md`](../core/01_types.md) §1.4 第 2 条（第 80 行）与第 3 条（第 83 行）

- **第 80 行原文**：
  > - `[N]T`、`Vec<T>`、`[]T` 均兼容 `[]T`；`String`、`literal`、`str` 互相兼容（视图化与构造规则另见各卷）；
- **替换为**：
  > - `literal` 兼容 `str` 与 `String`（零成本静态池退化，§3）；`[N]T` 与 `Vec<T>` **不**隐式兼容 `[]T`（须显式写 `.as_slice()` 或区间切片 `a[i..j]`），`String` 与 `str` **互不**隐式兼容（`String → str` 须显式写 `.as_str()`，`str → String` 须显式写 `String.from_str(s)`），`str` 与 `String` 均不隐式兼容 `literal`；
- **第 83 行原文**：
  > 3. **字面量**：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量只兼容 §2 的字符串类型；`null` 只兼容可空类型；字面量进 `dyn Trait` 位时，其可定型的标量须实现该 Trait；字面量不进引用类型位（`heap T`、`heap dyn` 等须走 `new`）。无上下文归 `E0312`。
- **替换为**：
  > 3. **字面量**：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量定型为 `literal`，按本节第 2 条兼容 `literal`、`str` 与 `String`；位置数组字面量 `[e1, ..., eN]` 定型为 `[N]T`，只兼容长度相等的 `[N]T`（不直接兼容 `[]T`）；`null` 只兼容可空类型；字面量进 `dyn Trait` 位时，其可定型的标量（或 `literal`）须实现该 Trait；字面量不进引用类型位（`heap T`、`heap dyn` 等须走 `new`）。无上下文归 `E0312`。

#### (2) [`core/01_types.md`](../core/01_types.md) §2 序列类型三级表（第 116 行）

- **第 116 行原文**：
  > | `[N]T` | `N * sizeof(T)`，内联于栈/结构体 | 编译期定长（内部关联 `Array<T, const N: isize>`，要求编译期常量 $N \ge 0$，`E0344`）；字面量 `[1,2,3]`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`（§2.1）；与 C 数组 1:1；可零成本降级为 `[]T` |
- **替换为**：
  > | `[N]T` | `N * sizeof(T)`，内联于栈/结构体 | 编译期定长（内部关联 `Array<T, const N: isize>`，要求编译期常量 $N \ge 0$，`E0344`）；字面量 `[1,2,3]`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`（§2.1）；与 C 数组 1:1；经 `.as_slice()` 或 `a[i..j]` 显式取借用切片视图 `[]T`（不隐式降级） |

#### (3) [`core/01_types.md`](../core/01_types.md) §3（第 145 行）与 §3.3（第 197 行）

- **第 145 行原文**：
  > 子类型退化格：`literal <: String <: str`（零成本向上退化）。
- **替换为**：
  > 子类型退化格：`literal <: String` 且 `literal <: str`（`literal` 零成本向上退化为 `String` 或 `str`；`String` 与 `str` 之间不隐式退化，`String` 取视图写 `.as_str()`，`str` 构造拥有串写 `String.from_str(s)`）。
- **第 197 行原文**：
  > `{ ptr: *const u8, len: 62bit, tag: 2bit = 0b00 }`；`literal` 与 `String` 零成本退化为 `str`；`IsView(str)` 为真，溯源与逃逸规则见 03 卷。只读文本参数的规范写法一律是 `str`。
- **替换为**：
  > `{ ptr: *const u8, len: 62bit, tag: 2bit = 0b00 }`；`literal` 可隐式零成本退化为 `str`，`String` 经 `.as_str()` 零成本取 `str` 借用视图（不隐式退化）；`IsView(str)` 为真，溯源与逃逸规则见 03 卷。只读文本参数的规范写法一律是 `str`。

#### (4) [`core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3.1 第 2 条（第 120–129 行）与 §3.2/§3.3（块出口局部令牌拦截）

- **第 120–129 行原文**：
  > 2. **栈 `dyn Trait` / `mut dyn Trait` 借用视图的 7 类擦除入口位置（S1.3 B3 / S1.4b-3；2026-11-05 R2-A）**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`。来源可以是非视图具体值（栈 `T` 或 `heap T`），也可以是视图（含 `[]T` 与 `str`）。来源是视图时，栈 `dyn` 的 `Origin` 继承来源视图的 `Origin`。在以下全部 **7 类语法位置**均产生擦除借用边（非视图来源的 `Origin` 取被擦除源位置的根令牌 `Place(p)` / `{x}`，临时值取 `Temp`）并执行 `impl Trait for T` 存在性校验（缺失报 `E0512_DYN_ERASURE_WITHOUT_IMPL`）。……
  >
  >    来源是视图时（2026-11-05）：只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。`[N]T` 擦除为 `dyn Trait` 时按数组本身查 `impl Trait for [N]T`，不隐式降级去匹配 `impl Trait for []T`；没有对应 `impl` 报 `E0512`。要用切片的 `impl`，写 `x[0..n]`。
- **替换为**：
  > 2. **栈 `dyn Trait` / `mut dyn Trait` 借用视图的 7 类擦除入口位置与统一来源公式（S1.3 B3 / S1.4b-3；2026-11-06 `P-25` 统一）**：栈 `dyn Trait` 与 `mut dyn Trait` 满足 `IsView = true`，物理布局为 16B `{ data_ptr: *void, vtable_ptr }`（`data_ptr` 指向被擦除源值的存储位置，next/01 §2.1）。在以下全部 **7 类语法位置**（及包裹在其内层的括号、`if`、`match`、`??` 分支尾表达式）均执行 `impl Trait for T` 实例存在性校验（缺失报 `E0512_DYN_ERASURE_WITHOUT_IMPL`；`[N]T`、`Vec<T>`、`String` 按各自原类型查 `impl`，不隐式转为 `[]T` 或 `str`，要用切片或字符串视图的 `impl` 须显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`），并对一切**具体类型源 `x`**（非 `dyn`/`mut dyn`）统一计算栈 `dyn` 的来源令牌：
  >    $$\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$$
  >    即不区分 `x` 是非视图、纯视图（`[]T` / `str`）、只含视图的记录还是含拥有字段的复合视图，栈 `dyn` 一律同时借宿主位置 `PlaceRoot(x)`（非位置右值临时值取 `Temp_stmt`）并继承 `x` 自身的视图来源 `Origin(x)`（非视图的 `Origin(x) = \varnothing`）。当源表达式 `d` 本身已是 `dyn Trait` / `mut dyn Trait` 时，按值转发其胖指针（$\text{Origin}(d)$ 保持不变，不叠加 `PlaceRoot(d)`）。`heap dyn` / `gc dyn` 仍拒绝视图，包括 `heap` 壳里装着视图的值，可空去向（`(heap dyn Trait)?`）走同一处判定（`E0203`）：
  >    1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
  >    2. **赋值语句右值**（`d = b`）；
  >    3. **函数 / 方法 / 闭包调用位置实参**（`consume(b)`，形参为 `dyn Trait` 或含 `dyn Trait` 的复合类型）；
  >    4. **`return` 返回表达式**（`return b`，受 §3.3 返回视图溯源约束）；
  >    5. **结构体构造字面量字段初始化式**（`new Pair { d: b }`）；
  >    6. **枚举 / 错误变体构造载荷**（`Wrapper.Item(b)`）；
  >    7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。

- **在 [`core/03_views_and_origin.md`](../core/03_views_and_origin.md) §3.2 末尾（第 141 行后）新增“块出口局部令牌拦截”款**：
  > - **块出口局部令牌拦截（2026-11-06 `P-25`）**：当词法块 $B$（含普通块、`if` 分支块、`match` 臂块、`catch` 块、`??` 右支）的块尾值 $v_{\text{tail}}$ 满足 $\text{IsView}$，且 $\text{Origin}(v_{\text{tail}})$ 含有 $B$ 内声明的局部绑定令牌（$\text{Origin}(v_{\text{tail}}) \cap \text{Locals}(B) \neq \varnothing$，含块内 `val`/`var`、模式绑定及块内 `new stack` 帧水位）时，块内宿主在块出口先于块外消费者死亡：若 $v_{\text{tail}}$ 经 `return` 或函数/闭包体尾返回流出，按 §3.3 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；若 $v_{\text{tail}}$ 流入外层绑定、赋值、字段/载荷/数组元组元素或外层调用实参，报 **`E0202_VIEW_INVALIDATION`**。

#### (5) [`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §2.1 第 1 条（第 263 行）

- **第 263 行原文**：
  >    来源是视图时（2026-11-05）：只含视图的记录（按字段递归判定；枚举不算）只继承该视图的 `Origin`。记录还有自己的存储（标量、`Vec` 或其他非视图字段；枚举按有存储）时，栈 `dyn` 同时借宿主位置并继承视图 `Origin`。纯切片和 `str` 只继承视图 `Origin`。`[N]T` 擦除为 `dyn Trait` 时按数组本身查 `impl Trait for [N]T`，不隐式降级去匹配 `impl Trait for []T`；没有对应 `impl` 报 `E0512`。要用切片的 `impl`，写 `x[0..n]`。
- **替换为**：
  >    统一来源规则（2026-11-06 `P-25`，取代 2026-11-05 分类措辞）：对一切具体源 `x`（无论非视图、`[]T`、`str`、只含视图的记录或含拥有字段的复合视图），擦除为栈 `dyn Trait` / `mut dyn Trait` 时统一取 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（右值临时取 `Temp_stmt`；已是 `dyn` 的值转发保持原 `Origin`，详见 [core/03 §3.1](../core/03_views_and_origin.md)）。`[N]T`、`Vec<T>`、`String` 擦除为 `dyn Trait` 时按各自原类型查 `impl Trait for [N]T` / `Vec<T>` / `String`，不隐式转为 `[]T` 或 `str`；没有对应 `impl` 报 `E0512`。要用切片或字符串视图的 `impl`，显式写 `x.as_slice()`、`x[0..n]` 或 `s.as_str()`。

#### (6) [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 表 1（第 69 行）与表 4（第 201 行后）

- **表 1 `literal` 行（第 69 行）说明更新**：
  > | `literal` | `scalar_Or_view` | `string.jni` | `0` | `16B (2P)` | `TrivialCopy` | `true` (`Origin = Static`) | `Eq, Ord, Hash` | `现行` | `core/01 §3.1` | 驻留池字符串字面量（零成本退化为 `str` 或 `String`） |
- **表 4 `[N]T` 方法区（第 201 行后）新增一行**：
  > | `[N]T` | `fn` | `as_slice` | `self` | `—` | `[]T` | `—` | `selfPlace` | `ensures result.len() == N` | `∅` | `现行` | `P-25` |
- **双路生成物（由 `node src/jenny.ts builtin-sync` 自动生成，禁止手改）**：
  - [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 的 `impl<T, const N: isize> [N]T` 块自动新增：
    `    @builtin pub fn as_slice(self) -> []T ensures result.len() == N`
  - [`compiler/src/sema/builtins.gen.ts`](../../../../compiler/src/sema/builtins.gen.ts) 自动更新（方法总数由 351 增至 352）。

#### (7) [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 中 `E0345` 修复建议（第 117 行）

- **第 117 行原文**：
  ```ts
  E0345_TYPE_MISMATCH: "把值的类型改成位置声明的类型，或用 .as<T>() / 构造式显式转换。",
  ```
- **替换为**：
  ```ts
  E0345_TYPE_MISMATCH:
    "把值的类型改成位置声明的类型，或显式调用 .as_slice()（[N]T/Vec<T> → []T）、.as_str()（String → str）、String.from_str(...)（str → String）、.as<T>() 转换。",
  ```

---

## 3. 抽象机（`jrt`）语义

1. **`[N]T.as_slice(self) -> []T` 的 `jrt` 执行语义**：
   - 在 [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts) 的 `builtin` 方法分派（`base.k === "rec" && base.t === "[]"` 分支，紧随 `len`/`is_empty`/`get`/`get_opt`）中处理 `name === "as_slice"`：
   - 调用 `this.demote(recv, site)`，产出一个 `View`：
     `{ k: "view", sb: null, buf: null, cells, lo: 0, hi: cells.length, hostCell: root.cell, hostGen: root.cell.gen }`；
   - 当宿主数组单元 `hostCell` 出作用域析构（`hostCell.dead === true`）后通过该切片读取，触发 **`Violation("UAF")`**；当宿主数组单元被覆写或移出（`hostCell.gen !== hostGen`）后通过该切片读取，触发 **`Violation("STALE_REF")`**。
2. **栈 `dyn` 擦除 `jrt.dynOf` 的统一位置引用语义（S3）**：
   - 在 [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts#L1822-L1856) 中，删除 `viewOnlyRecord` 辅助方法及 `dynOf` 内按值拆包/复制的分支：
     - 删除 `if (isView(inner)) { out = inner; }`（不再把切片或 `str` 视图从宿主槽 `cur` 中拆包出来）；
     - 删除 `else if (this.viewOnlyRecord(inner)) { out = this.copy(inner); }`（不再对只含视图的记录做深拷贝）；
     - 对静态字符串字面量槽（`isStr(inner) && inner.sb.res === null && isLoc(cur) && cur.path.length === 0`），将槽内表示规范化为 `str` 视图头后**仍返回位置引用 `out = cur`**；
   - **效果**：`dynOf(v, site, hint)` 的返回值 `out` **恒为指向被擦除源存储单元的 `Loc`**（对于已经是 `Loc` 链的 `dyn` 转发，沿用 `dynOf` 顶部的 `for (;;)` 循环解到最内层非 `Loc` 的目标宿主单元 `Loc`，与 DO-2 完全一致）：
     - 若被擦除的源绑定 `r` / `s` 所在栈帧退出后仍通过 `dyn` 访问，`this.val(out, site)` 立即检出 `cell.dead` 并报 **`Violation("UAF")`**；
     - 若被擦除的源绑定 `r` / `s` 被重赋值覆写（`r = ...` / `s = ...`，使 `cell.gen++`）后仍通过旧 `dyn` 访问，`this.val(out, site)` 立即检出 `loc.gen !== cell.gen` 并报 **`Violation("STALE_REF")`**；
     - 若被擦除的源绑定内部含切片视图 `v.as_slice()`，而底层容器 `v` 被 `own` 消费或扩容重分配，访问视图字段时 `viewCells` 立即检出 `!buf.res.live` 并报 **`Violation("STALE_REF")`**；
     - 若通过 `mut dyn Trait` 方法修改 `self`（如 `impl Tm for []i64 { fn shrink(mut self) { self = self[0..0] } }`），因 `out` 是指向原切片变量槽的 `Loc`，修改直接写透到调用方宿主变量 `s`（修复 `R15-B1` 的写透丢失）。

---

## 4. 公理与不变式核对

逐条核对 [`core/00_memory_model.md`](../core/00_memory_model.md)、[`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) 与 [`core/03_views_and_origin.md`](../core/03_views_and_origin.md) 的安全公理与不变式：

| 公理 / 不变式 | 核对结论 | 推演说明 |
| :--- | :---: | :--- |
| **A4（视图生命周期包含：$\text{Live}(v) \subseteq \text{Alive}(S)$）** | ✅ **严格加强** | 1. 组 1 消除了“无调用点的隐式视图构造”，所有从 `[N]T`、`Vec<T>`、`String` 派生的视图均经 `.as_slice()`、`.as_str()` 或 `a[i..j]` 显式产生，由同一套方法调用 `retView = selfPlace` / 下标区间路径规则纳入 `Origin`；<br>2. 组 2 将栈 `dyn` 的来源统一为 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$，补上了 `x` 为 `[]T`、`str`、`viewOnlyRecord` 时遗漏的宿主栈槽生存期约束 $\text{PlaceRoot}(x)$；<br>3. 组 3 确保块内声明的局部令牌 `{x}` 在块出口处被拦截，不会随块尾值逃逸到块外更长寿的 `Live` 区间。 |
| **A5（活跃区间源冻结：`FrozenByView`）** | ✅ **严格加强** | 当 `val s = a.as_slice()` 或 `val d: dyn Tq = x` 存活时，$\text{PlaceRoot}(a)$ 与 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$ 中的全部根均处于 `FrozenByView`，期间任何覆写、`mut` 出借、`own` 移交或 `drop` 均报 `E0202_VIEW_INVALIDATION`。 |
| **A6 / K1-I0（函数边界视图流封闭与两层摘要 `FlowImpl ⊆ FlowContract`）** | ✅ **成立** | `[N]T.as_slice(self) -> []T` 的 `retView = selfPlace` 与 `Vec<T>.as_slice`、`String.as_str` 完全同构；对栈 `dyn` 形参 `d: dyn Trait`，`In(d)` 在调用点映射为 $\text{Origin}(\text{dyn}(a_d)) = \text{PlaceRoot}(a_d) \cup \text{Origin}(a_d)$，满足 K1-T1。 |
| **A12（擦除载体封闭与 16B 胖指针 ABI）** | ✅ **消除 C99 不健全性** | `next/01 §2.1` 规定栈 `dyn Trait` 在 64 位目标上固定为 16B `{ data_ptr: *void, vtable_ptr: *const VTable }`。无论具体源 `T` 是 8B `i64`、16B `[]i64`/`str`/`Sv` 还是 32B `Nest`，`data_ptr` 统一存放源值在栈帧（或堆盒）中的地址。统一 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$ 后，静态规则与 C99 物理表示 1:1 对齐，无需在运行期按类型分支拆包或拷贝。 |
| **$\Omega_{\text{strat}}$（静态可判不交运行期兜底，`P-22`）** | ✅ **成立** | 检查器不再依赖 `jrt.dynOf` 的运行期 `copy` 或 `isView` 拆包来掩盖悬垂指针；S3 先将 `jrt` 裁判收紧为纯位置引用，S5 在检查器侧 100% 静态拦截。 |

---

## 5. 与现有章节的关系及落地触点清单

### 5.1 规范与单一真值源触点清单（S2 / S3 / S5 同批切换）

| 规范文件 | 章节与行号 | 改动摘要 | 落地分段 |
| :--- | :--- | :--- | :-: |
| [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md) | 表 1 第 69 行（`literal` 说明）；<br>表 4 第 201 行后（`[N]T` 方法区） | 表 1 `literal` 说明更新为“零成本退化为 `str` 或 `String`”；表 4 新增 `[N]T.as_slice(self) -> []T`（`retView = selfPlace`、`ensures result.len() == N`），运行 `node src/jenny.ts builtin-sync` 双路生成 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 与 [`compiler/src/sema/builtins.gen.ts`](../../../../compiler/src/sema/builtins.gen.ts) | **S2** |
| [`docs/design/specs/core/01_types.md`](../core/01_types.md) | §1.4 第 2 条（第 80 行）、第 3 条（第 83 行）；<br>§2 表（第 116 行）；<br>§3（第 145 行）；<br>§3.3（第 197 行） | 按本提案 §2.4 (1)–(3) 替换：废除 `[N]T → []T`、`Vec<T> → []T`、`String ↔ str` 隐式兼容，修正 `literal <: String` 与 `literal <: str` 二分支退化格，写明 `[e1, ..., eN]` 定型为 `[N]T` 不直接兼容 `[]T` | **S2** |
| [`docs/design/specs/core/03_views_and_origin.md`](../core/03_views_and_origin.md) | §3.1 第 2 条（第 120–129 行）；<br>§3.2 末（第 141 行后） | 按本提案 §2.4 (4) 替换：栈 `dyn` 统一为 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$；新增块出口局部令牌拦截款（返回报 `E0207`，流入外层位置/调用报 `E0202`） | **S3 / S5** |
| [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) | §2.1 第 1 条（第 263 行） | 按本提案 §2.4 (5) 替换：删除 2026-11-05 的 `viewOnlyRecord` 分类段落，改为引用统一公式并写明 `[N]T`、`Vec<T>`、`String` 擦除不隐式转视图 | **S3 / S5** |

*注*：[`docs/plan/s2_1b_r15_structural_plan.md`](../../../plan/s2_1b_r15_structural_plan.md) §5 A1 由验收线并行开展 R9～R14 规范回填审计，审计结论若涉及其他段落，将在评审阶段并入本表。

### 5.2 编译器与运行期（`jrt`）触点清单

| 模块文件 | 具体函数与行号（基线 `f9d9381`） | 改动内容 | 落地分段 |
| :--- | :--- | :--- | :-: |
| [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) | • `FIX[E0345_TYPE_MISMATCH]`（`:117`）<br>• `unifyForParam`（`:2839-2843`）<br>• `compat`（`:5059`、`:5095-5104`）<br>• `assertCompat` 中 `ArrayLitExpr` 分支（`:5685`、`:5718`） | • 更新 `E0345` 修复建议（提示 `.as_slice()`、`.as_str()`、`String.from_str(...)`）；<br>• `unifyForParam` 的 `pt.kind === "TypeSlice"` 分支删去 `\|\| ate.kind === "TypeArray"`（禁止从 `[N]T` 实参推导 `[]T` 的元素类型形参 `T`）；<br>• `compat` 删去 `:5059` 的 `if (gn === "literal" \|\| wn === "literal") return true;`（改为仅 `gn === "literal"` 兼容 `str`/`String`），删去 `:5095-5104` 的 `String ↔ str`、`Vec<T> → []T`、`[N]T → []T` 分支；<br>• `assertCompat` 的 `:5685, 5718` 删去 `\|\| w.kind === "TypeSlice"`（禁止位置数组字面量 `[x, y]` 绕过 `compat` 进入 `[]T` 位）。 | **S2** |
| [`compiler/src/backend/js/gen.ts`](../../../../compiler/src/backend/js/gen.ts) | • `demoteSlice` 定义（`:2688-2716`）及全部 **14 处调用**（`:1685,1746,1770,1807,1810,1858,1877,1994,2563,2648,2667,2980,3159,3175`） | 删除 `demoteSlice` 方法及其全部 14 处调用；切片视图只在显式 `.as_slice()` 或区间下标 `a[i..j]` 处生成。 | **S2** |
| [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts) | • `builtin` 中定长数组分支（`:3378-3401`）<br>• `viewOnlyRecord` 与 `dynOf`（`:1813-1856`）<br>• `demoteSliceArg`（`run.ts:59-63`） | • **S2**：在 `base.k === "rec" && base.t === "[]"` 的内建方法分派中新增 `if (name === "as_slice") return this.demote(recv, site);`；<br>• **S3**：在 `dynOf` 中删除 `if (isView(inner)) out = inner;` 与 `else if (this.viewOnlyRecord(inner)) out = this.copy(inner);` 及 `viewOnlyRecord` 方法，使 `dynOf` 统一返回位置引用 `Loc`。 | **S2**（`as_slice`）<br>**S3**（`dynOf`） |
| [`compiler/src/verify/ownership_checker.ts`](../../../../compiler/src/verify/ownership_checker.ts)<br>（S4 收为 `verify/borrow_cfg`） | • `armOrgArr` 与 `[N]T → []T` 降级分支（`:208-209, 324-350, 1281-1290, 2147-2153`）<br>• `collectOriginIn` 与 `mapTok` 的 `dyn` 分支（`:311-320, 2138-2151`）<br>• `recordHasStorage` / `viewOnlyRecord`（`:1787-1808`）<br>• 块出口局部令牌拦截（`checkBlock` / `checkBranch`） | • 删除 `[N]T → []T` 隐式降级溯源分支与 `armOrgArr`；<br>• 删除 `recordHasStorage` / `viewOnlyRecord` 分类豁免，对一切具体源统一执行 `dynEraseOrigin(e, out)` 并并入 `Origin(e)`；<br>• 在块出口检查块尾值 `Origin` 是否含本块局部令牌，返回位报 `E0207`，其余去向报 `E0202`（配合 S5 的 `checkExprWithWant` 与单一递归 `originOf` 落地）。 | **S2 / S5** |

*范围边界说明*：[`2026-11-05_s2_1b_3_convergence_report.md`](../../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9.3 第 2 项（`checkExprWithWant` 7 类去向递归结构）与 §9.4 第 1、3 项（`originOf` 单一递归及 `evalSiblings` 同级字段借用修复）属编译器实现重构设计，按 [`s2_1b_r15_structural_plan.md`](../../../plan/s2_1b_r15_structural_plan.md) 由 S0 和 S4/S5 的专项设计文档承载，不在本语言提案内展开。

### 5.3 回测反查（按 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

| 触及规范章节 | 关联公理 | 必须全绿的回测套件 |
| :--- | :--- | :--- |
| [`core/01 §1.4`、`§2`、`§3`](../core/01_types.md)（类型兼容、序列与字符串退化格） | A1、A4、$\Omega_{\text{strat}}$ | `E6`（类型良构）、`E9`（内建语义）、`E16`（规范语料 `spec_corpus`）、`E28`（类型健全性矩阵） |
| [`core/03 §3.1`、`§3.2`、`§3.3`](../core/03_views_and_origin.md)（栈 `dyn` 来源、活跃冻结、返回逃逸与块出口拦截） | A4、A5、A6、A12 | `E8`（视图与借用）、`E14`（两层摘要 `FlowImpl`）、`E16`（`spec_corpus`）、`E18`（`dyn` 运行期审计）、`E23`（参考执行审计）、`E27`（视图逃逸矩阵） |
| [`next/01 §2.1`](../next/01_traits_and_generics.md)（栈 `dyn` 7 类擦除入口） | A4、A12 | `E14`、`E16`、`E18`、`E25`、`E28`、`E29` |
| [`next/10` 表 1、表 4](../next/10_builtins_registry.md)（`[N]T.as_slice` 登记与双路生成） | A1、A4 | `E2` / `E26`（`builtin-check`）、`E9`、`E16` |

---

## 6. 正反例表（含 `f9d9381`/`a84e79d` 基线与原型变异实测）

以下 **32 个可独立运行的正反例**（组 1 共 21 例 `P25-G1-*`，组 2 共 7 例 `P25-G2-*`，组 3 共 4 例 `P25-G3-*`）均已在基线 `f9d9381`（与 `a84e79d` 相同）及导出副本的原型变异下完成实测验证。

### 6.1 汇总对照表

| 编号 | 规则组与测试要点 | 现状检查器（`a84e79d` 实测） | 现状 `jrt`（`a84e79d` 实测） | `P-25` 期望判定 | 原型变异实测（S2 / S3+S5） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P25-G1-N1** | `[N]T → []T` 绑定初值隐式转换（`val s: []i64 = a`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P1** | `[N]T` 显式调用 `a.as_slice()` | **拒绝 `E0348, E0339`**（未登记） | `illtyped: 未定义的方法 rec.as_slice` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N2** | 局部 `[N]T` 经 `a.as_slice()` 从函数 `return` 逃逸 | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0207`**（`jrt` `UAF`） | `E0207_LOCAL_VIEW_RETURN_ESCAPE`（`jrt` `UAF`） |
| **P25-G1-N3** | `val s = a.as_slice()` 存活期内覆写宿主 `a = [9, 9]` | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0202`**（`jrt` `STALE_REF`） | `E0202_VIEW_INVALIDATION`（`jrt` `STALE_REF`） |
| **P25-G1-N4** | `Vec<T> → []T` 实参位隐式转换（`take_slice(v)`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P2** | `Vec<T>` 显式调用 `take_slice(v.as_slice())` | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N5** | `String → str` 实参位隐式转换（`take_str(s)`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P3** | `String` 显式调用 `take_str(s.as_str())` | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N6** | `str → String` 绑定初值隐式转换（`val x: String = s`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P4** | `str` 显式调用 `String.from_str(s)` | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-P5** | `literal → str` 与 `literal → String` 隐式兼容保留（Q2） | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N7** | `String == str` 直接判等（无公共兼容类型） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P6** | `String == "lit"` 与 `str == "lit"` 直接判等 | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N8** | `if c { s_String } else { s_str }` 分支汇合 | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-N9** | `if c { arr } else { sl }` 分支汇合（去向 `[]i64`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P7** | `if c { "lit" } else { s_str }` 与 `if c { "lit" } else { s_String }` 汇合 | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N10** | 泛型 `fn g<T>(s: []T)` 传入 `[2]i64`（禁止 `[N]T` 推导 `[]T`） | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-P8** | 泛型 `fn g<T>(s: []T)` 传入 `a.as_slice()` | 拒绝 `E0348, E0339` | `illtyped` | **接受**，`pass` | **接受**，`pass` |
| **P25-G1-N11** | 数组字面量 `[7, 2]` 直接赋给 `val s: []i64 = [7, 2]` | 接受 | `pass` | **拒绝 `E0345`** | `E0345_TYPE_MISMATCH` |
| **P25-G1-N12** | `[2]i64` 接收者调用 `impl ... for []i64` 方法（Q3） | 拒绝 `E0348, E0339` | `illtyped` | **拒绝 `E0339`** | `E0339` |
| **P25-G1-N13** | `[2]i64` 擦除为 `dyn Tq`（仅有 `impl Tq for []i64`） | 拒绝 `E0512` | `illtyped` | **拒绝 `E0512`** | `E0512_DYN_ERASURE_WITHOUT_IMPL` |
| **P25-G2-N1** | 只含 `str` 的 `Sv { t: "abcdefg" }` 局部变量擦除为 `dyn Tq` 后 `return` | **接受（漏报！）** | **`violation: [UAF] 位置 r 的存储已释放`** | **拒绝 `E0207`**（`jrt` `UAF`） | `E0207_LOCAL_VIEW_RETURN_ESCAPE`（`jrt` `UAF`） |
| **P25-G2-N2** | 只含 `[]i64` 的 `Vo` 局部变量擦除为 `dyn Tq` 后覆写 `r = ...` 再读 `d` | **接受（漏报！）** | `pass`（旧 `jrt` 暗中 `copy` 掩盖） | **拒绝 `E0202`**（`jrt` `STALE_REF`） | `E0202_VIEW_INVALIDATION`（`jrt` `STALE_REF`） |
| **P25-G2-N3** | `Vo { s: v.as_slice() }` 擦除为 `dyn Tq` 后消费底层容器 `kv(own v)` | 拒绝 `E0202` | `violation: [STALE_REF]` | **拒绝 `E0202`**（`jrt` `STALE_REF`） | `E0202_VIEW_INVALIDATION`（`jrt` `STALE_REF`） |
| **P25-G2-N4** | 只读切片形参 `fn wrap(s: []i64) -> dyn Tq { return s }`（Q5 收窄 1） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0207`**（`jrt` `UAF`） | `E0207_LOCAL_VIEW_RETURN_ESCAPE`（`jrt` `UAF`） |
| **P25-G2-N5** | 局部切片 `var s: []i64` 擦除为 `val d: dyn Tq = s` 后覆写 `s = ...`（Q5 收窄 2） | **接受** | `pass`（旧 `jrt` 拆包 `View` 掩盖） | **拒绝 `E0202`**（`jrt` `STALE_REF`） | `E0202_VIEW_INVALIDATION`（`jrt` `STALE_REF`） |
| **P25-G2-P1** | `Vo` 与 `[]i64` 在宿主存活且未覆写期内擦除为 `dyn Tq` 传参读取 | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |
| **P25-G2-P2** | `var s: []i64` 擦除为 `mut dyn Tm` 调用修改方法写透回 `s` | 接受 | `illtyped`（R15-B1 缺字典） | **接受**，`pass`（`s.len() == 0`） | S3 `jrt` 写透 `pass`（字典随 S5 补齐） |
| **P25-G3-N1** | `if` 臂内局部 `Vec` 的 `.as_slice()` 流入外层绑定 `val t: []i64`（Q4） | **接受（漏报！）** | **`violation: [STALE_REF]`** | **拒绝 `E0202`** | 归 S5 块出口拦截实现 |
| **P25-G3-N2** | `match` 臂内局部 `[2]i64` 的切片流入外层调用实参 `gslice(...)`（Q4） | **接受（漏报！）** | **`violation: [UAF]`** | **拒绝 `E0202`** | 归 S5 块出口拦截实现 |
| **P25-G3-N3** | `return if c { val q: [2]i64 = [7, 2]; q.as_slice() } else { r }`（Q4） | 拒绝 `E0207`（用 `q[0..2]` 测） | `violation: [UAF]` | **拒绝 `E0207`** | `E0207_LOCAL_VIEW_RETURN_ESCAPE` |
| **P25-G3-P1** | `if` 臂内读取外层 `Vec` 的 `.as_slice()` 流入外层绑定 `val t: []i64` | 接受 | `pass` | **接受**，`pass` | **接受**，`pass` |

### 6.2 关键反例与正例完整代码

#### (a) 组 1：`[N]T.as_slice()` 与显式视图构造（`P25-G1-P1` / `N1` / `N2` / `N3`）

```jenny
// ❌ P25-G1-N1：定长数组隐式进入 []T 位 —— 拒绝 E0345_TYPE_MISMATCH
fn f_n1() -> i64 {
    val a: [2]i64 = [7, 2]
    val s: []i64 = a
    return s[0]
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

#### (c) 组 2：统一栈 `dyn` 来源 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$（`P25-G2-N1..N5` / `P1`）

```jenny
trait Tq { fn q(self) -> i64 }
struct Sv { t: str }
impl Tq for Sv { fn q(self) -> i64 { return self.t.len() } }
struct Vo { s: []i64 }
impl Tq for Vo { fn q(self) -> i64 { return self.s[0] } }
impl Tq for []i64 { fn q(self) -> i64 { return self[0] } }

// ❌ P25-G2-N1：只含视图的局部结构体 r 擦除为 dyn Tq 后返回
// Origin(dyn(r)) = {local:r, Static} ⊈ Legal(ret) —— 拒绝 E0207（修复现状 UAF）
fn bad_sv_ret() -> dyn Tq {
    val r: Sv = Sv { t: "abcdefg" }
    return r
}

// ❌ P25-G2-N2：只含视图的局部结构体 r 擦除为 dyn Tq 后覆写 r
// Origin(d) = {local:r, local:v}，r 处于 FrozenByView —— 拒绝 E0202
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

// ✅ P25-G2-P1：宿主 r 与底层容器 v 均存活且未覆写期内擦除并使用 dyn Tq —— 接受
fn td(d: dyn Tq) -> i64 { return d.q() }
fn ok_vo_dyn(v: Vec<i64>) -> i64 {
    val r: Vo = Vo { s: v.as_slice() }
    val d: dyn Tq = r
    return td(d)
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

## 7. 存量影响实测（基线 `f9d9381` 导出副本实测）

在 `f9d9381` 的导出副本上分别施加**组 1 变异**（`next/10` 登记 `[N]T.as_slice` + `builtin-sync` + `jrt.ts` `as_slice` + `decl_check.ts` 取消视图隐式转换）与**组 2 变异**（S3 `jrt.dynOf` 统一取 `Loc` + S5 `ownership_checker.ts` 统一栈 `dyn` `Origin`），全量回归、语料、矩阵、标准库与基准套件的实测数字如下：

### 7.1 组 1（取消视图隐式构造，对应 S2）存量影响

| 测试集 / 资产 | 总规模 | 受影响条数（实测） | 逐项明细与迁移方案 |
| :--- | :---: | :---: | :--- |
| **`E26`（`builtin-sync` + `builtin-check`）** | 27 类 / 352 方法 | **0 错误** | 方法数由 `351` 增至 `352`（新增 `[N]T.as_slice`），双路生成物完全一致。 |
| **`E16`（`spec_corpus.ts` 规范语料）** | 492 条（`run` 430 条） | **仅 6 条** | 1. [`E0207-N19.jn`](../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-N19.jn)：`return a`（局部 `[3]u8` 返回 `[]u8`）→ 改为 `return a.as_slice()`，继续测 `E0207`；<br>2. [`E0207-N20.jn`](../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-N20.jn)：`return m(a)`（`m` 收 `[]u8`）→ 改为 `return m(a.as_slice())`，继续测 `E0207`；<br>3. [`E0207-P6.jn`](../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P6.jn)：`f1(1, a)` → 改为 `f1(1, a.as_slice())`；<br>4. [`E0207-P7.jn`](../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P7.jn)：`f(a)` → 改为 `f(a.as_slice())`；<br>5. [`E0207-P8.jn`](../../../../compiler/tests/spec_corpus/E0207_LOCAL_VIEW_RETURN_ESCAPE/E0207-P8.jn)：`fn f(mut a: [3]u8) -> []u8 { return a }` → 改为 `return a.as_slice()`；<br>6. [`E0345-P1.jn`](../../../../compiler/tests/spec_corpus/E0345_TYPE_MISMATCH/E0345-P1.jn)：`sl(xs) + st(h)`（原测试 `Vec<i64> → []i64` 与 `String → str` 隐式兼容）→ 改为显式 `sl(xs.as_slice()) + st(h.as_str())`，并在 `E0345` 新增隐式转换拒绝反例。 |
| **`E27`（`soundness_matrix --matrix=view`）** | 1155 格 | **2 格翻转**（另 12 格 `demote` 源需改写 `.as_slice()`） | [`soundness_matrix.ts:120`](../../../../compiler/tools/soundness_matrix.ts#L120) 的 `demoteSrc`（`arr_ann/demote/*` 与 `arr_unann/demote/*` 共 14 格）原写 `e: "a"` 测试 `[N]T → []T` 隐式降级：其中 2 格合法局部使用（`arr_ann/demote/local_use`、`arr_unann/demote/local_use`）因 `E0345` 翻转为拒绝，12 格非法逃逸由 `E0207`/`E0203` 变为先报 `E0345`。S2 将 `demoteSrc` 的 `e: "a"` 改为 `e: "a.as_slice()"`（测试 `.as_slice()` 视图逃逸）后，1155 格 **100% 通过（0 异常）**。 |
| **`E28`（`soundness_matrix --matrix=type`）** | 2914 格 | **23 格翻转** | 全部为原矩阵中断言隐式视图转换应被接受的格子，S2 按 `P-25` 将期望从 `accept` 翻转为 `reject (E0345)`：<br>• `xtype/*`（4 格）：`xtype/String_into_str`、`xtype/str_into_String`、`xtype/Vec_into_slice`、`xtype/arr_into_slice`；<br>• `r14/*`（7 格）：`r14/I13`、`r14/I14`、`r14/I20`、`r14/I22`、`r14/I23`、`r14/I25`、`r14/I26`；<br>• `r14d/arr/*`（12 格）：`r14d/arr/{if,match,or}/{bind,asg,field,arg}`。 |
| **`library/`（除 `archive/`）与 `benchmarks/`** | 97 个文件（71 个 `.jn`/`.jni` + 26 个文档/配置） | **0 个文件受影响** | 逐文件对比前端与语义诊断，除 `builtin-sync` 在 `library/builtin/scalars.jni` 新增 1 条 `@builtin` 方法展示声明外，全部用户/标准库/基准文件诊断 **0 变化**。 |
| **转换网格 `arr2slice/*`（[`2026-11-05_conversion_grid.py`](../../../tests/2026-11-05_conversion_grid.py)）** | 正向 132 格 + 负向 66 格 | 全部转为 `E0345` 拒绝 | 网格 v2（计划 §5 A2）将把 `arr2slice` 的源表达式改为 `v.as_slice()`（正向全接受、负向全拒绝 `E0202`），并保留裸 `v` 作为 `E0345` 拒绝探针。 |
| **其余回归套件（`E4`–`E15`、`E17`–`E23`、`E25`、`E29`）** | 全量 | **0 变化（100% 通过）** | `seed_10` 20/20、`35_k0` 32/32、`ref_exec` 0 健全性缺陷。 |

### 7.2 组 2（统一栈 `dyn` 来源与 `jrt.dynOf`，对应 S3 与 S5）存量影响

| 测试集 / 阶段 | S3 单段实测（只改 `jrt.dynOf` 取 `Loc`，检查器不动） | S3 + S5 原型实测（`jrt.dynOf` + `ownership_checker` 统一栈 `dyn` `Origin`） | 说明 |
| :--- | :--- | :--- | :--- |
| **`E16`（`spec_corpus.ts`）** | 430 / 430 `run` 通过（**0 影响**） | 430 / 430 `run` 通过（**0 影响**） | 现有规范语料无任何用例依赖 `viewOnlyRecord` 免借宿主或按值 `[]T` 形参擦除后直接返回。 |
| **`E27`（`soundness_matrix --matrix=view`）** | 1155 / 1155 通过（**0 异常**） | 1155 / 1155 通过（**0 异常**） | 视图逃逸矩阵 0 回退。 |
| **`E28`（`soundness_matrix --matrix=type`）** | 暴露出 **29 格 `accept_bad`（检查器漏报、`jrt` 报 `UAF`/`STALE_REF`）**：<br>`r12/r2/str`（1 格）、`r13/{b-J1, b-J13, b-J14, b-J16, b-J10, b-J10b, b-J10c, b-J22, b-J25}`（9 格）、`r14/{J1..J5, J8, J10..J12, J14, J15, J17, J18, T6, T7, J40..J42, J44}`（19 格） | • 上述 29 格中 **25 格立即被检查器以 `E0207`/`E0202` 拦截**（从 `accept_bad` 转为 `reject`），仅剩 4 格分支/赋值包裹形态（`r13/b-J13`、`r13/b-J14`、`r14/J3`、`r14/J4`）待 S5 的 `checkExprWithWant` 统一关闭；<br>• 另有 **13 格**（`r11m1/ret/call`、`r14/J43`、`r14d/dyn/vo/{bind,asg,field,enum}/{write,own}` 8 格、`r14d/dyn/{vo,sc,vv}/asg/read` 3 格）因 Q5 收窄从 `accept` 翻转为 `reject`（其中 `r14d/dyn/vo/*` 的 `write`/`own` 8 格在 R14 中按旧 `viewOnlyRecord` 规则标为 `accept`，在 `P-25` 下理应 `reject E0202`）。 | 完全印证计划 §4 S3 与 S5 的分段设计：S3 先把 `jrt` 裁判调准暴露出 29 格真实漏报，S5 重写检查器将漏报全部关闭并更新 Q5 收窄格的期望。 |
| **转换网格 `*2dyn`（[`2026-11-05_conversion_grid.py`](../../../tests/2026-11-05_conversion_grid.py)）** | • `slice2dyn/ret/*`、`str2dyn/ret/*`、`view2dyn/ret/*`（共 33 格，`fn r(v: ...) -> dyn Tq { return v }`）：`jrt` 全部检出 `[UAF] 位置 v 的存储已释放`；<br>• `view2dyn` 负向若改为覆写宿主 `v = ...`：`jrt` 全部检出 `[STALE_REF]`。 | `slice2dyn/ret/*`、`str2dyn/ret/*`、`view2dyn/ret/*`、`rec2dyn/ret/*`（共 44 格按值只读形参擦除后直接 `return`）统一由 `E0207` 拒绝；其余 12 类去向的正向格接受、负向格由 `E0202` 拒绝。 | 网格 v2（计划 §5 A2）将把 `ret` 去向的形参改为调用方位置或移入负向网格。 |
| **R15 探针（[`2026-11-05_r15_probes.cases`](../../../tests/2026-11-05_r15_probes.cases) 中 `ND*` 族 54 条）** | `ND*` 探针中测试“擦除 `Sv`/`Vo`/`Sn`/`Dd`/`Nest` 后 `own` 消费或覆写宿主仍可读 `dyn`”的用例在 `jrt` 下触发 `[UAF]` / `[STALE_REF]`。 | 检查器对上述消费/覆写宿主的 `ND*` 探针统一报 `E0202_VIEW_INVALIDATION` 或 `E0201_USE_AFTER_OWN`。 | `ND*` 探针原先按 R14 `viewOnlyRecord` 规则将期望标为 `接受`，S5/S6 由验收线按 `P-25` 将这些破坏宿主的探针期望翻转为 `拒绝`。 |

---

## 8. 裁定项与未决问题核对（Q2～Q5）

[`s2_1b_r15_structural_plan.md`](../../../plan/s2_1b_r15_structural_plan.md) §3 的 Q2～Q5 已于 2026-11-06 经用户确认全部按建议执行，本提案将其全部转化为 §2 的封闭规则，无遗留未决项：

| 编号 | 问题 | 用户已确认结论（2026-11-06） | 本提案落点 |
| :-: | :--- | :--- | :--- |
| **Q2** | `literal → String` 保不保留？`core/01 §1.4` 第 2 条与 `§3` 的矛盾如何消解？ | **保留 `literal → String` 与 `literal → str`**（不产生借用）；废除 `String ↔ str`、`str/String → literal`，将 `core/01 §3` 改为 `literal <: String` 与 `literal <: str` 二分支退化格，同步修正 `core/01 §1.4` 第 2 条与 `§3.3`。 | §2.1 VC-1、VC-2、VC-5；§2.4 (1)(3) |
| **Q3** | `[N]T`、`Vec<T>` 作接收者时，能不能隐式调用 `impl … for []T` 上的方法或 `[]T` 的内建方法？ | **不能隐式调用**（报 `E0339`）。为 `[N]T` 在 `next/10` 表 4 登记内建 `as_slice(self) -> []T`，要用 `[]T` 方法时显式写 `.as_slice()`。 | §2.1 VC-3、VC-4；§2.4 (6) |
| **Q4** | 块出口拦截块内局部令牌时，报哪个诊断码？ | 块尾值经 `return` 或函数/闭包尾返回逃逸时报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**；进入外层绑定、赋值、字段/载荷/元素或调用实参（源在块出口死亡）时报 **`E0202_VIEW_INVALIDATION`**。 | §2.3 BE-1、BE-2；§2.4 (4) |
| **Q5** | 是否接受裁定 3.1 的表达力收窄：视图源的栈 `dyn` 同时借源位置（如 `fn wrap(s: []i64) -> dyn Tq { return s }` 拒 `E0207`，擦除后重赋 `s` 拒 `E0202`）？ | **接受**。按 `next/01 §2.1` 的 16B `{ data_ptr, vtable_ptr }` 布局，`data_ptr` 指向栈槽，现行分类规则在 C99 下不健全。 | §2.2 DO-1～DO-4；§2.4 (4)(5)；§3；§7.2 |

---

## 附录 A：独立评审（claude-acceptance，2026-11-06，评审对象 `v1` @ `6199f52`）

**结论：不通过，修订为 `v2` 后定点复核。** 三组规则的方向和用户裁定一致，§7 的影响数字经本线复现成立；但组 2 的统一公式会连带拒绝“临时值直接擦除进栈 `dyn`”，提案自己的两个正例和一个补救写法因此不成立，这项收窄和字面量进 `dyn` 的去留都没列为待裁定。另有 SOP 第 1 步缺项、现状列两处与实测不符、触点清单引文和行号多处对不上。分级：Blocker 2、Major 4、Minor 5。

### A.1 复测方法

- **提交态：** `S2.1b-r15@6199f52`；编译器与 `jrt` 与 `a84e79d` 相同（`git diff a84e79d 6199f52 -- compiler library` 为空）。
- **探针：** [`docs/tests/2026-11-06_p25_review_probes.cases`](../../../tests/2026-11-06_p25_review_probes.cases)，共 39 条。在导出副本的 `compiler/` 下逐条跑 `checkerVerdict`；判为接受的，再用 `load` + `collectDecls` + `driveRet(f)` 跑 `jrt`。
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
