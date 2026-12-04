# P-28：显式顶层解引用与整点位投影运算符（`*expr`）设计提案

- **编号：** `P-28`
- **版本：** `v2`（2026-11-13，按[附录 B](#附录-b评审意见v1) 修订，修订对账见[附录 D](#附录-dv2-修订对账表)）
- **状态：** **已合入，待独立验收（2026-11-18，`claude-code` 按 [`T-20261117-p28-explicit-deref`](../../../../handoff/T-20261117-p28-explicit-deref.md) 落地，[任务日志](../../../../log/tasks/T-20261117-p28-explicit-deref.md)）；此前为已拍板（2026-11-13，`v2` + [附录 C](#附录-c拍板结论)），待 `S2.2-2` 后独立切片 `S2.2b` 落地**。`v1` 经 `claude-acceptance` 独立评审（[附录 B](#附录-b评审意见v1)），`v2` 逐项闭环（对账表见[附录 D](#附录-dv2-修订对账表)）并经 `claude-acceptance` 定点复核通过（[附录 E](#附录-ev2-定点复核意见)：`0` Blocker、`0` Major，`4` Minor）；同日用户对 [§10](#10-待裁定项一次列完含评审-b3-对齐建议) 的 `Q1`～`Q7` 及[附录 E.3](#e3-遗留项均为-minor) 的 `R1`～`R3` 共 10 项全部按推荐选项最终拍板（见[附录 C](#附录-c拍板结论)；**`v2` 正文保持复核基线 `648cdb48` 原文不改，正文与附录 C 不一致处一律以附录 C 为准**）。按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 第 3 步与 `Q7 = B`，现行规范卷、生成物、编译器与语料在 `S2.2-2` 验收完成后的独立子切片 `S2.2b` 内原子切换；现行 `heap T` 健全性缺陷 `D97`～`D99`（含已由 `Q2 = A` 定案的 `D99`）按 `Q6 = B` 由修复单 [`T-20261113-heap-box-soundness`](../../../../handoff/T-20261113-heap-box-soundness.md) 独立先行修复。
- **变更等级：** **A 级（语言变更——词法文法、类型检查、所有权与借用、`heap` / `borrow` 位置规则）**（按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §1）
- **起草者：** `antigravity`
- **实测基线：** `develop` 分支 `aad06855`（编译器与 `d6218bae` 相同，2026-11-13；探针复现包见[附录 A](#附录-a现状实测探针与复现件)）
- **规范性范围声明（回应 `M4`）：** 本提案的**规范性规则与本轮落卷范围严格限定于现行及 `S2.2` 已开放的两类直接点位载体——`heap`（`heap T` 与窄化后 `heap? T`）和 `borrow`（`borrow T` 与 `borrow(mut) T`）**，以及非法解引用目标的静态拦截。尚未放开门禁（现行报 `E0109`）的 `arena`、`gc`、`raw` 三类内存域仅在 [§3.6](#36-远期内存域arena--gc--raw的方向性衔接约定非本轮落卷范围) 作**方向性衔接约定**，待 `S2.3` / `S2.4` / `S4.1` 各切片落卷前按当时有效条文复核，不在本提案拍板批次修改 `next/03`、`next/04`、`next/06`。
- **前置阅读：**
  - [`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §2.2.1、§2.3（`E0216`）、§2.5（`self` 自动脱壳与 `P20-R4` 卫兵规则）、§3.1 第 7 条（先写后析构覆写协议）、§3.2（完整性公理）、§3.3（结构性位置 `E0214` / `E0208`）、§3.4（`drop`）、§3.5（位置构成表已有 `heap` 解引用与 `borrow(mut)` guard 解引用两行）、§4.1–§4.6（借用绑定四类受控入口）、§5（可空解包模式）
  - [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §1.1（视图与栈闭包定义）、§2（所有权边 vs 共享边）、§3.1–§3.7（`Origin` 与 `FlowImpl`）
  - [`core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) §4（`?` / `??` / `catch`）、§5.1（效果推导与 `E0204`）
  - [`core/05_storage_classes.md`](../specs/core/05_storage_classes.md) 卡片 3（`heap`）、卡片 7（`handle` / `borrow`）
  - [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) §1.4（换行与自动分号规则）、§1.5（运算符优先级）、§1.7.1（构造器组合矩阵）、§3.2（块尾值规则）、附录 A（`UnaryExpr`、`LValue`、`Arg`、`CaptureItem`）
  - [`next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §2（`dyn` / `mut dyn` / `heap dyn`）、§3（`@operator`）、§4.1（`Eq` / `Hash` 自动合成边界）
  - [`next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md) §4.1（`borrow T` / `borrow(mut) T` 卫兵权限，及与 `heap T` 局部绑定同口径的 `val`/`var` 规则）
  - [`tests/regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2（变更回测反查表）
- **影响现行规范（拍板后同批切换，拍板前不改）：**
  - [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) §1.4、§1.5、§3.2、附录 A（`UnaryExpr`、`LValue`）
  - [`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)（`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` 说明补充；按 §10 Q4 决定复用 `E0345` 或新增 `E0352`）
  - [`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md) §2.3、§2.5（补齐第 3 条矩阵 `heap` 列 `mut self` 的可变根前提）、§3.1 第 7 条、§3.3、§3.4.2、§3.5（修订既有“`heap` 解引用”与“`borrow(mut)` guard 解引用”两行并补 `borrow T` 只读 `*g`）
  - [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §2
  - [`core/05_storage_classes.md`](../specs/core/05_storage_classes.md) 卡片 3、卡片 7 及 §7 汇总表
  - [`next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md) §4.1
  - [`surface/01_syntax_control_flow.md`](../specs/surface/01_syntax_control_flow.md)
- **影响编译器与测试文件（拍板后实施）：**
  - `compiler/src/frontend/surface_ast.ts`、`rd_parser.ts`、`ast_printer.ts`、`syntax/expr_core/index.ts`、`syntax/core_stmt/index.ts`
  - `compiler/src/core/ast.ts`、`lower.ts`
  - `compiler/src/verify/decl_check.ts`、`ownership_checker.ts`、`borrow_cfg/ir.ts`、`borrow_cfg/build.ts`、`ty_coverage.ts`
  - `compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`
  - `compiler/tests/parser/coverage_table.ts`、`compiler/tests/spec_corpus/E0216/`（及 `S-1`～`S-3` 单独修复所涉 `sema/run_tests.ts`、`runtime/exec_tests.ts`）
  - 生成物同步入口：`node compiler/src/jenny.ts grammar-sync`、`node compiler/src/jenny.ts diag-sync`

---

## 0. 结论摘要

Jenny 的核心价值主张是**不引入引用类型 `&T` / `&mut T` 和生命周期参数，用形参三态（默认只读 `x: T`、`mut x: T`、`own x: T`）统一表达跨存储域的借用与移交意图**。然而现行语法存在一个明显的表达力断层：

1. **子字段能跨壳投影，整对象却不能：** 对 `p: heap Node` 或 `g: borrow Node`，写 `read_inner(p.inner)` / `read_inner(g.inner)` 零诊断通过，`.f` 与方法接收者 `p.m()` 自动穿透外层壳；但一旦要把**顶层整对象 `Node` 本身**传给存储无关函数 `fn foo(x: Node)` / `fn bar(mut x: Node)` / `fn sink(own x: Node)`，或做原位整值覆写 `*p = next_node`，语言中**没有任何前缀脱壳语法**（`UnaryExpr` 与 `LValue` 均不含一元 `*`）。
2. **自由函数与二元算符被迫承受存储染色（$k^N$ 组合爆炸）：** 一个只关心业务类型 `Node` 的双参函数 `fn compare(a: Node, b: Node) -> Ordering` 或自定义 `@operator("+")`（`a + b`），无法接收 `heap Node` 或 `borrow Node`（现状分别报 `E0216` 与 `E0345`）；库作者要么改写成非对称单接收者方法（仍无法处理第二个参数，也无法覆盖 `fn swap<T>(mut a: T, mut b: T)` 等多对象原地协同修改），要么按存储形态复制多套签名。
3. **`E0216` 修复指引悬空：** 现行编译器 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` 的报文与修复建议（[`ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts) 第 96、2431 行）均写着*“在实参处显式写解引用，或改签名按 heap 形态传”*，但语法层根本写不出“显式解引用”，对 AI 编码构成自相矛盾的指引。

本提案引入**统一的一元前缀位置投影运算符 `*expr`**，在本轮规范性范围内完整闭环 **`heap`（`heap T` / 窄化后 `heap? T`）与 `borrow`（`borrow T` / `borrow(mut) T`）** 的顶层整值访问，并为远期 `arena` / `gc` / `raw` 预留正交方向约定，同时**严格守住 `E0216`（禁止调用点隐式自动脱壳）与“不在一般 `val` 位置引入局部借用引用”两条红线**：

- **语法与续行防护：** 在 `UnaryExpr`（优先级第 2 级，低于第 1 级后缀 `.` `()` `[]` `?.` `?`）与 `LValue` 中加入前缀 `*`。`*p.f` 解析为 `*(p.f)`，`(*p).f` 等价于 `p.f`；丢弃型独立语句 `*e` 静态报 `E0105` 以防自动分号换行截断乘法或漏写 `= rhs`。
- **调用与赋值四位置闭环：**
  - `foo(*p)`：向 `x: T` 只读借出点位 `T`（含 `heap fn(...) -> R` 向 `f: fn(...) -> R` 借出栈闭包视图，及 `borrow Concrete` 向 `d: dyn P` 擦除借出）；
  - `bar(mut *p)`：向 `mut x: T` 独占可变借出点位 `T`；
  - `sink(own *p)` / `val x: T = own *p`：仅对顶层拥有绑定 `heap T` 执行**消费式拆盒（consumptive unbox）**，迁出内部 `T` 并立即释放盒壳，原绑定转 `Moved`；对 `borrow` 卫兵或非拥有绑定静态报 `E0211`，对结构性子位置报 `E0214`；
  - `*p = rhs`（及 `*p op= rhs`）：在现有盒/池槽原地执行 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.1 第 7 条**先写后析构**协议（零重分配，盒/槽地址不变，旧值 `drop` 运行时槽内已持新值）。
- **边界清晰：** 明确拒绝未窄化 `T?`、`handle T` / `handle(own) T`（须写 `*(h.get()?)` / `*(h.get_mut()?)`）、`shared(mode) T`（须走 `.lock(...)`）、弱引用及无静态大小的 `heap dyn P`（`heap dyn P` 本已支持直接传给 `dyn P` / `mut dyn P`）。
- **现行编译器健全性缺陷解耦先行修复（回应 `M5` / `Q6`）：** 现状实测检出的 3 项现行 `heap T` 缺陷 `S-1`～`S-3`（含评审补充的局部 `val` 与窄化冻结期变体）与 `P-28` 是否采纳无关，建议立即登记主线台账并单独派单修复，不与本提案绑定等待。

---

## 1. 动机与现状实测

### 1.1 多参自由函数与二元算符的“存储染色”

Jenny 在 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §2.5 为单接收者方法 `impl Node` 提供了自动脱壳（`p.method()` 在栈值、`heap Node`、`borrow Node` 上复用同一套 `self` / `mut self` 实现），但**自由函数、关联函数、自定义二元 `@operator` 与多参算法**没有这一通道：

1. **双参/多参对称运算无法归入单接收者自动脱壳：**
   - 对称函数与算符：`fn eq_node(a: Node, b: Node) -> bool`、`fn merge(a: Node, b: Node) -> Node`，以及 `impl Pt { @operator("+") pub fn add(self, rhs: Pt) -> Pt }`——实测 `a + b` 在 `heap Pt` 上连报 2 处 `E0216`（[`14a_operator_plus_heap_e0216.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/14a_operator_plus_heap_e0216.jn)），在 `borrow Pt` 上报 `E0345`（[`14b_operator_plus_borrow_e0345.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/14b_operator_plus_borrow_e0345.jn)）；即使把第一个参数做成方法 `a.add(b)`，第二个参数 `b: Pt` 依然无法传入 `heap Pt` 或 `borrow Pt`！
   - 多对象原地协同修改：`fn swap<T>(mut a: T, mut b: T)`、`fn transfer(mut from: Account, mut to: Account, amt: i64)`；若 `from`、`to` 来自两个句柄可变卫兵 `var g1: borrow(mut) Account = h1.get_mut()?`、`var g2: borrow(mut) Account = h2.get_mut()?`，或来自两个 `heap Account` 节点，现行语法**完全无法调用** `transfer`。
   - 高阶函数与特征对象：`p: heap fn() -> i64` 直接调 `p()` 合法，但传给高阶函数 `call_it(f: fn() -> i64)` 报 `E0216`（[`13b_heap_fn_arg_e0216.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/13b_heap_fn_arg_e0216.jn)）；`g: borrow Impl` 传给 `use_dyn(d: dyn P)` 报 `E0345`（[`12b_borrow_to_dyn_e0345.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/12b_borrow_to_dyn_e0345.jn)）。
   - 若要求库作者按存储形态重载函数，$k$ 种形态 × $N$ 个参数将产生 **$k^N$ 套重复签名**，直接违背 Jenny“函数签名与调用方存储策略解耦”的设计原则。

### 1.2 子字段 `p.f` 能穿透，顶层整值 `*p` 却缺失的结构性不对称

在 `develop`（`aad06855`）上实测（见 [`07a_subfields_penetrate_ok.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/07a_subfields_penetrate_ok.jn)、[`07b_top_level_deref_parse_err.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/07b_top_level_deref_parse_err.jn)、[`08_implicit_deref_e0216_and_borrow_e0345.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/08_implicit_deref_e0216_and_borrow_e0345.jn)），同一对象的**子字段**与**顶层整对象**呈现尖锐的不对称：

```jenny
pub struct Inner { pub v: i64 }
pub struct Node  { pub x: i64, pub inner: Inner }

pub fn read_inner(i: Inner) -> i64 { return i.v }
pub fn mut_inner(mut i: Inner)
    ensures i.v == old(i.v) + 1
{
    i.v += 1
}
pub fn read_node(n: Node) -> i64 { return n.x }
pub fn mut_node(mut n: Node)
    ensures n.x == old(n.x) + 1
{
    n.x += 1
}

pub fn demo(mut p: heap Node, mut g: borrow(mut) Node) -> i64
    ensures p.inner.v == old(p.inner.v) + 1 && g.inner.v == old(g.inner.v) + 1
{
    val a: i64 = read_inner(p.inner) // ✅ 现状 check 零诊断通过（.inner 自动穿透 heap 壳）
    mut_inner(mut p.inner)           // ✅ 现状 check 零诊断通过
    val b: i64 = read_inner(g.inner) // ✅ 现状 check 零诊断通过（.inner 自动穿透 borrow 卫兵）
    mut_inner(mut g.inner)           // ✅ 现状 check 零诊断通过

    // 但只要操作粒度上升到顶层 Node 本身，全部卡死：
    // val c: i64 = read_node(p)     // ❌ E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN
    // val d: i64 = read_node(g)     // ❌ E0345_TYPE_MISMATCH（borrow Node 不能进入 Node 位置）
    // val e: i64 = read_node(*p)    // ❌ E0105_JN_PARSE_ERROR（期望表达式，得到 `*`）
    // mut_node(mut *p)              // ❌ E0105_JN_PARSE_ERROR
    // *p = Node { x: 2, inner: Inner { v: 3 } } // ❌ E0105_JN_PARSE_ERROR
    return a + b
}
```

此外，对 `var p: heap Node` 做整对象替换时，现状只能写 `p = new heap Node { ... }`（重新分配新盒、释放旧盒、改变盒地址），无法对已分配盒做**原位整值覆写**；而对 `mut g: borrow(mut) Node`（句柄表项的独占借用卫兵），`g = ...` 只是重绑局部卫兵变量而非覆写表内对象，一旦 `Node` 含模块私有字段，调用方甚至无法逐字段手写赋值来更新表项中的整值。

### 1.3 悬空的 `E0216` 修复建议与现行规范已预留的位置模型

1. **编译器 `E0216` 修复指引悬空：**
   - [`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md) 第 64 行登记 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（定义处 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §2.3，触发条件为“`heap T` 隐式脱壳传给 `: T` 形参”）；
   - [`ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts) 第 2431 行报文为 `"heap 值不能隐式解引用传给非堆形参；显式写解引用或按堆签名传"`，第 96 行 `FIX` 修复建议为 `"heap T 不能隐式解引用传给 T 形参。在实参处显式写解引用，或改签名按 heap 形态传。"`；
   - 用户或 AI 按修复建议写 `*p` 时，解析器立即报 `E0105_JN_PARSE_ERROR`。
2. **现行规范已建模解引用位置，唯缺顶层前缀语法入口：**
   - [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.5“位置构成与活性继承”表（第 262–263 行）**已专门列出“`heap` 解引用”与“`borrow(mut)` guard 解引用”两行**，明确规定了其可写条件与结构性活位置规则；
   - [`core/02`](../specs/core/02_ownership_and_borrowing.md) §2.5 第 3–4 条明确规定了 `heap T` 上 `own self` 方法的**消费式解壳语义**（pointee 按值移入、堆壳立即释放、`p` 置 `Moved`），但自由函数 `fn sink(own x: T)` 缺少对应的调用点写法 `sink(own *p)`；
   - [`next/06_domain_boundary.md`](../specs/next/06_domain_boundary.md) §B.2 将“解引用 `raw T` 指针”列为 `Unsafe` 操作，同样依赖前缀 `*` 语法。

### 1.4 现状实测附带检出的 3 项 `heap T` 边界健全性/一致性缺陷

在 `develop`（`aad06855`）上对 `heap T` 与 `borrow` 现状做实测核查时，检出 **3 项与本提案是否采纳无关的现行编译器实现缺陷**（含评审[附录 B.1](#b1-独立复验实测核对) 补充复现的局部 `val` 与窄化冻结期变体；复现件见 `cases/01`～`06b`）：

| 编号 | 触发最小复现（零 `unsafe`） | `develop` 现状实测（`check` / `jrt`） | 根因定位 | 严重度 |
| :--- | :--- | :--- | :--- | :--- |
| **`S-1`** | `val p: heap Node = new heap ...`<br>① `val k: i64 = own p`（[`01`](../../../../tests/2026-11-13_explicit_deref_probes/cases/01_s1_own_heap_to_i64.jn)）<br>② `fn f() -> i64 { ... return p }`（[`02`](../../../../tests/2026-11-13_explicit_deref_probes/cases/02_s1_return_heap_as_i64.jn)）<br>③ `val n: Node = own p` / `sink_node(own p)`（[`03`](../../../../tests/2026-11-13_explicit_deref_probes/cases/03_s1_own_heap_to_value.jn)） | ①② **`check` 0 诊断通过**，`jrt` 运行时崩溃：`illtyped: box 不能定型为 i64`！<br>③ **`check` 0 诊断静默通过**，绕过 `core/02` §2.3（`E0216`）把盒值直接赋入非堆 `Node` 位！ | [`decl_check.ts`](../../../../../compiler/src/verify/decl_check.ts) 第 5782–5789 行的 `compatCo` 在 `act` 为 `heap T` 且 `want` 非 `TypeRef` 时**无条件返回 `OK`**（注释假设后续由 `ownership_checker` 报 `E0216`），既未核对内层 `T` 与 `want` 是否兼容，又漏掉了 `own` 实参、绑定初值与 `return` 位置（`implicitStorageDeref` 仅在只读/`mut` 实参调用） | **P0（类型健全性洞）** |
| **`S-2`** | ① 视图冻结期：`var p: heap Node = ...; val sv: str = p.view_s(); p.reset_s(); return sv.len()`（[`04`](../../../../tests/2026-11-13_explicit_deref_probes/cases/04_s2_view_freeze_mut_self.jn)）<br>② 窄化冻结期：`mut p: heap? Node` 在 `if p != null` 内调 `p.set_x(6)`（[`05a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/05a_s2_narrow_freeze_mut_self_leak.jn)，对照 [`05b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/05b_s2_narrow_freeze_field_e0202.jn) 写 `p.x = 5` 报 `E0202`） | ① **`check` 0 诊断通过**（漏报 `E0202`），`jrt` 运行时直接触发：**`violation [UAF] 字符串缓冲已释放`**！<br>② **`check` 0 诊断漏过**（绕过 `__narrow` 冻结锁） | [`ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts) 第 2540–2544 行的 `checkReceiver(expr, "mut")` 用 `if (!this.receiverIsStar(expr))` 包裹了整段可变接收者检查，在跳过 `placeMutable` 的同时**把 `reserveConflict` 与 `checkFrozen`（`E0202` 冻结检查）一并跳过**（违反 `core/02` §2.5 第 6 条） | **P0（内存安全 UAF 洞）** |
| **`S-3`** | ① 默认只读形参：`fn f(p: heap Node) { p.set_x(10) }`（[`06a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/06a_s3_readonly_param_and_val_mut_self_leak.jn)）<br>② 局部不可变绑定：`val q: heap Node = new heap ...; q.set_x(4)`（同上） | 同一 `p` / `q` 上写 `p.x = 10`、`mut_inner(mut p.inner)`、`q.x = 3` 均报 `E0106`（[`06b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/06b_s3_readonly_field_write_e0106.jn)），唯独 **`p.set_x(10)` 与 `q.set_x(4)` 0 诊断通过**并静默改写堆对象！（对比 `g: borrow(mut) Node` 调 `g.set_x(10)` 正确报 `E0106`，[`09`](../../../../tests/2026-11-13_explicit_deref_probes/cases/09_borrow_guard_write_rules.jn)） | 同上 `ownership_checker.ts:2540`：`receiverIsStar(expr)` 无条件豁免了 `placeMutable(expr)`，既违背只读形参不可改写调用方数据的总则，也违反 [`next/05`](../specs/next/05_handle_and_runtime_borrow.md) §4.1 已明文规定的“与 `heap T` 局部绑定同口径的 `val`/`var` 规则” | **P1（只读契约击穿 / 规则分裂）** |

**全仓影响面精确复核（回应 `m1`）：**
- **仓库跟踪 `.jn` / `.jni` 文件：** `git ls-files '*.jn' '*.jni'` 共 **`1549`** 个文件（其中 `compiler/tests` `1134` + `library` `150` + `benchmarks` `50` = **`1334`** 个测试/标准库/基准源码文件，另 `docs/tests` 历史探针 `215` 个文件）。在全部 `1549` 个 `.jn`/`.jni` 文件中，`val ... = new heap` 共出现 **`19`** 处，其中 **0 处**在该 `val` 绑定或只读 `heap` 形参上调用 `mut self` 方法。
- **TypeScript 内联测试字符串（`compiler/tests/**/*.ts`）：** 全量检索 `mut self` 与 `heap` 组合，共定位到 **2 处**早期遗留内联断言会在修复 `S-3` 后受影响——[`compiler/tests/sema/run_tests.ts`](../../../../../compiler/tests/sema/run_tests.ts#L157-L172)（早期用例 `"heap T 上的 mut self 不要求壳是 var"` 中的 `fn ok_ptr(p: heap Node) { p.bump() }`，早于 `next/05` §4.1 同口径条文）与 [`compiler/tests/runtime/exec_tests.ts`](../../../../../compiler/tests/runtime/exec_tests.ts#L671-L674)（`val d: heap dyn Bump = new heap W { n: 5 }; d.bump()`，将 `val d` 改为 `var d` 即可）。
- **处理节奏（回应 `M5` / `B.3 Q6`）：** `S-1`～`S-3` 应与 `P-28` 解耦，立即登记主线 `R15` 台账并单独派单先行修复。

---

## 2. 设计取舍与方案对比

### 2.1 三方取舍声明（对齐 `design_principles.md` §1）

- **A（低心智负担 / AI 编码可预测性）：** 最高优先级。调用方只在需要“跨壳操作顶层整值”时写一个前缀 `*`（`*p`、`mut *p`、`own *p`、`*p = v`），与形参三态视觉同构，消除自由函数与二元算符的存储染色，同时保持 `p.f` / `p.m()` 的零噪音后缀直达体验不变。
- **B（分层形式化安全保证）：** 绝不退让。`*expr` 不引入任何新的值类别或悬垂指针载体：在 `heap` 与 `borrow` 上严格复用现行 `PlaceRoot`、`Origin`、`FlowImpl`、`callReserve` 与 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.1 第 7 条先写后析构完整性公理。
- **C（零成本实现目标）：** 编译期全静态消解。对 `heap` 与 `borrow` 的只读及 `mut` 传参，`*p` 在后端与直接传底层槽引用完全同构（零额外分配、零拷贝）；`*p = rhs` 在现有盒/池槽原地执行先写后析构，相比 `p = new heap rhs` **省去一次堆分配与一次堆释放**。

### 2.2 候选方案对比

| 维度 | **方案 A（推荐）：统一前缀运算符 `*expr`** | 方案 B：内建方法族（`.deref()` / `.deref_mut()` / `.unbox()` / `.set()`） | 方案 C：废除 `E0216`，允许调用点隐式自动脱壳 `foo(p)` |
| :--- | :--- | :--- | :--- |
| **成员名遮蔽冲突** | **零冲突。** 前缀 `*` 不占任何标识符空间；`Node` 自定义任意同名方法（如 `deref`、`get`、`value`、`set`）均不受干扰 | **严重冲突。** 因 `p.m()` 会自动脱壳查找 `T` 的方法，任何内建方法名（`.deref()`、`.unbox()`、`.set()`）都会与用户类型 `T` 的同名方法发生遮蔽或二义性（重演 Rust `Deref` 不敢做普通方法的原因） | 泛型函数 `fn id<T>(x: T)` 传入 `p: heap Node` 时，`T` 究竟推断为 `heap Node` 还是 `Node` 产生根本二义性 |
| **四位置语法统一性** | **单一符号贯通四位置：** `foo(*p)`、`bar(mut *p)`、`sink(own *p)`、`*p = rhs`（含 `*p += rhs`） | 裂成 3～4 个不同方法名，且无左值语法时只能写 `p.set(rhs)`，无法正交支持复合赋值 `*p += rhs` 或模式匹配 `match *p` | 只能覆盖传参，**仍无法表达**原位整值覆写 `*p = rhs`（`p = ...` 已是重绑盒子/卫兵变量本身） |
| **成本透明度（`core/02` §2.3）** | 显式 `*` 标明跨壳点位投影；`own *p` 显式标明拆盒并释放堆壳 | 冗长，双参调用 `cmp(a.deref(), b.deref())` 与算符 `(a.deref()) + (b.deref())` 噪音高 | 隐式吞掉跨壳边界；大结构体按值复制或未来共享域动态借用计数在调用点完全不可见 |
| **与现行规范及诊断衔接** | 直接兑现编译器 `E0216` 既有提示（`ownership_checker.ts:96, 2431`）、补齐 `core/02` §3.5 既有解引用位置行的顶层语法入口，并与 `next/06` §B.2 的 `raw` 解引用方向一致 | 需修改 `E0216` 方向并为不同载体造多套内建签名 | 直接推翻已冻结的 `core/02` §2.3 与全部 `E0216` 语料 |

**结论：** 采用**方案 A（统一前缀运算符 `*expr`）**，保留 `E0216`（禁止调用点隐式脱壳），不引入任何 `.deref()` 类内建方法名。

---

## 3. 文法、语义规约与 L0 纸面推演（规范性范围：`heap` 与 `borrow`）

### 3.1 词法、优先级、文法与续行交互（`next/00` §1.4、§1.5、§3.2 与附录 A）

1. **词法零新增：** 复用现有星号记号 `*`（表达式前缀位置为一元解引用，中缀位置仍为乘法）。
2. **运算符优先级（[`next/00`](../specs/next/00_syntax_and_control_flow.md) §1.5）：**
   - 一元前缀 `*` 位于**第 2 级（一元前缀，右结合）**，与 `!`、`-`、`~`、`own` 同级，**低于第 1 级（后缀 `.`、`()`、`[]`、`?.`、`?`）**。
   - 结合消歧规则（与 C / Rust / Go 一致）：
     - `*p.f` 解析为 `*(p.f)`：先取字段 `p.f`，再对字段值解引用（如 `p.next` 为 `heap Node` 时，`*p.next` 取下一节点 `Node`）；
     - `(*p).f` 解析为对 `*p` 取字段 `f`（在 `heap` 与 `borrow` 上与自动穿透 `p.f` 完全等价）；
     - `*h.get()?` / `*(h.get()?)`：第 1 级后缀 `.get()?` 先求值并传播 `HandleError` 得到 `borrow T`，第 2 级前缀 `*` 再投影为 `T` 位置；
     - `own *p`：在实参位置由 `Arg = [ Ident , ":" ] , [ "mut" | "own" ] , Expr` 解析为 `mode = "own", expr = *p`；在一般值位置（如 `val x: Node = own *p`、`return own *p`）由 `UnaryExpr` 右结合递归解析为 `OwnExpr(DerefExpr(p))`，无任何文法冲突；
     - **误写顺序 `*own p` / `*mut p` 拦截：** `mut` 不是一般前缀表达式运算符，`*mut p` 在语法层直接报 `E0105`；`*own p` 解析为 `*(own p)`，因 `own p` 是消费右值而非位置，语义检查拒绝并在修复建议中提示改写为 `own *p`。
3. **EBNF 精确修订（[`next/00`](../specs/next/00_syntax_and_control_flow.md) 附录 A，产生式总数 142 条不变）：**

```ebnf
(* 原：LValue = ( "self" | Ident ) , { "." , Ident | "[" , Expr , "]" | PlaceCall } ; *)
LValue     = "*" , LValue
           | ( "self" | Ident | "(" , LValue , ")" ) ,
             { "." , Ident | "[" , Expr , "]" | PlaceCall } ;

(* 原：UnaryExpr = ( "!" | "-" | "~" | "own" ) , UnaryExpr | NewExpr | PostfixExpr ; *)
UnaryExpr  = ( "!" | "-" | "~" | "*" | "own" ) , UnaryExpr
           | NewExpr
           | PostfixExpr ;
```

   - 该 `LValue` 产生式支持全部正交左值形态：顶层覆写 `*p = rhs` / `*p += rhs`、复合路径解引用覆写 `*p.next = rhs`（即 `*(p.next) = rhs`）与 `*arr[i] = rhs`、括号分组后下钻 `(*p).x = rhs`、以及内联可变卫兵直写 `*h.get_mut()? = rhs` / `*(h.get_mut()?) = rhs`。
   - **`DropStmt` 保持不变**（`DropStmt = "drop" , PostfixExpr ;`，语义维持 `core/02` §3.4.2 仅接受局部绑定名 `Ident`）：`drop *p` 在语法上即报 `E0105`（提前销毁盒子写 `drop p`，提前归还卫兵锁写 `drop g`）。
4. **换行续行规则与丢弃型 `*e` 表达式语句防护（回应 `m5`，对齐 `next/00` §1.4 与 §3.2）：**
   - **未闭合 `(...)` / `[...]` 内换行（`next/00` §1.4 规则 2）：** 括号内换行不自动插入分号。若实参列表上一行末尾**漏写逗号**而下一行以 `*p` 开头（如 `foo(a\n *p)`），会按中缀乘法解析为 `foo(a * p)`（与 Go / Rust / Python 括号内续行同则；若 `a` 与 `p` 非同种数值类型即刻报 `E0345`）。规范示例与风格规则要求多行实参每行以 `,` 结尾。
   - **括号外换行与丢弃型 `ExprStmt` 禁令（`next/00` §1.4 规则 1 + §3.2）：** 括号外上一行以标识符/字面量/右括号结尾时自动插入分号，下一行开头的 `*b` 会解析为独立 `ExprStmt`（值位置块尾 `if c { *p1 } else { *p2 }` 的无分号 `Block.tail` 除外）。由于顶层（剥去外层圆括号后）为 `UnaryExpr("*")` 的丢弃型 `ExprStmt` 自身不产生任何赋值或消费效果，且几乎总是“上一行乘法 `*` 被换行截断”或“漏写 `= rhs`”的笔误，**在丢弃型 `ExprStmt` 位置写出顶层 `*e` 一律静态报 `E0105`**，修复提示指引检查上一行是否断开了二元 `*` 或漏写了赋值右半部。

### 3.2 `heap` 与 `borrow` 完整语义矩阵（三维无空白格，回应 `M3`、`M4`）

#### 3.2.1 存储载体 × 核心六位置矩阵（当内层 `T` 为定长值类型或拥有容器时）

| 操作数 `e` 的静态类型 | ① 只读实参 `foo(*e)`（`x: T`） | ② 可变实参 `bar(mut *e)`（`mut x: T`） | ③ 消费实参/值 `sink(own *e)` / `val x: T = own *e` | ④ 左值覆写 `*e = rhs`（及 `*e op= rhs`） | ⑤ 一般右值读取 `val c: T = *e` / 算术运算 | ⑥ 后缀组合 `(*e).f` / `(*e)[i]` / `(*e).m()` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`heap T`**（非空） | ✅ 只读借出；调用期冻结 `e` 根；`Place(x) ↦ PlaceRoot(e)` | ✅ 须 `e` 位置可变（`var` / `mut` / `own` 绑定）且未冻结（否则 `E0106` / `E0202`）；独占预约 `e` 根 | ✅ **消费式拆盒**（§3.3.2）：顶层拥有绑定迁出 `T`、释放盒壳、`e` 置 `Moved`；只读/`mut` 形参报 `E0211`；结构性子位置（如 `s.box_f`）报 `E0214` | ✅ 须 `e` 可变且未冻结（`E0106` / `E0202`）；在现有盒槽原地执行 §3.3.3 先写后析构协议（盒地址不变） | `T: TrivialCopy` 按位复制；`T: SharedValue` 递增引用计数；`T: UniqueMove` ❌ 报 `E0211`（提示写 `own *e`） | ✅ 与 `e.f` / `e[i]` / `e.m()` 完全等价 |
| **窄化期内 `heap? T`** | ✅ 只读借出（窄化成立保证非空；受窄化锁保护） | ❌ 窄化锁保护判别式不被改空：`var`/`mut` 绑定报 `E0202`，只读绑定报 `E0106`（可变访问请用 `if p is some(own q)` 取盒至 `var q`） | ❌ 窄化锁拦截：`var`/`mut` 绑定报 `E0202`，只读形参报 `E0211`（消费拆盒请写 `if p_opt is some(own q) { sink(own *q) }`） | ❌ 同 ②（`var`/`mut` 报 `E0202`，只读报 `E0106`） | 同 `heap T`（`TrivialCopy` 复制、`SharedValue` 保计数、`UniqueMove` 报 `E0211`） | ✅ 只读同 `e.f` / `e.self_m()`；`mut self` / `own self` 报 `E0202` / `E0106` |
| **`borrow T`**（只读卫兵） | ✅ 只读借出；`Place(x)` 锚在局部卫兵绑定（内联 `*(h.get()?)` 锚在 `Temp`），派生视图禁越过卫兵作用域（`E0207` / `E0203`） | ❌ 报 `E0106`（只读卫兵不可写） | ❌ 报 `E0211`（卫兵仅持表项读锁，不拥有表内对象） | ❌ 报 `E0106` | 同 `heap T` | ✅ 只读同 `e.f` / `e[i]` / `e.self_m()`；`mut self` 报 `E0106`，`own self` 报 `E0211` |
| **`borrow(mut) T`**（独占可变卫兵） | ✅ 只读借出；同调用预约域记读借用，防 `f(mut *g, *g)` 同根别名（`E0106`） | ✅ 须卫兵具写权限（局部 `var g`、`mut g` / `own g` 形参、或内联 `PlaceCall` 临时卫兵 `*(h.get_mut()?)`，对齐 `next/05` §4.1）且未冻结，否则 `E0106` / `E0202` | ❌ 报 `E0211`（卫兵不拥有表项对象所有权；更新整值请用 `*g = rhs`） | ✅ 须卫兵具写权限且未被存活视图冻结（`E0106` / `E0202`）；对表项槽原地执行 §3.3.3 先写后析构 | 同 `heap T` | ✅ 读写同 `e.f` / `e[i]` / `e.m()`；`own self` 报 `E0211` |
| **禁止直接 `*` 的现行类型**<br>未窄化 `T?`、`handle T` / `handle(own) T`、`shared(mode) T`、弱引用、视图 `[]U`/`str`/`fn`、标量/名义值/`Vec`/`String`、`heap dyn P` | ❌ 按 §4.2 报 `E0345`（或 `E0352`），附按类型定制的修复提示 | ❌ 同左 | ❌ 同左 | ❌ 同左 | ❌ 同左 | ❌ 同左 |

#### 3.2.2 内层类型形态矩阵（回应 `M3` 第 1 条，无空白格）

| 内层类型形态 | 允许的外层壳（按 `next/00` §1.7.1） | ① `foo(*e)` | ② `bar(mut *e)` | ③ `own *e` | ④ `*e = rhs` | ⑤ 一般右值 `*e` | ⑥ 后缀 / 擦除说明 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 定长具体值与拥有容器**<br>（标量、`struct`、`enum`、元组、`[N]U`、`Vec<U>`、`String`、`SlotBuf<U>`） | `heap T`、`heap? T`、`borrow T`、`borrow(mut) T` | ✅ 按 §3.2.1 | ✅ 按 §3.2.1 | ✅ 仅拥有 `heap T`（余报 `E0211`/`E0214`） | ✅ 按 §3.2.1 | `TrivialCopy`/`SharedValue` ✅；`UniqueMove` ❌ `E0211` | ✅ 若 `T` 实现 `Trait P`，`use_dyn(*e)` / `use_mut_dyn(mut *e)` 按 `P-25` 擦除为栈 `dyn P` / `mut dyn P`（闭环 `borrow Impl → dyn P` 现状 `E0345`） |
| **2. 擦除特征对象 `dyn P`**<br>（即操作数为 **`heap dyn P`**） | 仅 `heap dyn P` / `heap? dyn P`（`borrow dyn P` 现行已由 `next/00` §1.7.1 禁止，报 `E0105`/`E0304`） | ❌ **不支持，报 `E0345`（或 `E0352`）**；提示直接写 `foo(p)`（现状 `heap dyn P → dyn P` 已零诊断直通，见 `cases/12a`） | ❌ **不支持，报 `E0345`（或 `E0352`）**；提示直接写 `bar(mut p)`（现状 `heap dyn P → mut dyn P` 已零诊断直通） | ❌ **不支持，报 `E0345`（或 `E0352`）**；裸 `dyn P` 无静态大小（`E0340`），拆出具体类型请写 `if p is Impl(own v)` | ❌ **不支持，报 `E0345`（或 `E0352`）**；底层堆块按原具体类型分配尺寸，异构覆写会越界或破坏析构头，请重绑 `p = new heap Other { ... }` | ❌ 同左 | 方法调用直接写 `p.m()`（现状已支持 `self`/`mut self`/`own self` 虚分派） |
| **3. 函数/闭包类型 `fn(...) -> R`**<br>（即操作数为 **`heap fn(...) -> R`**） | 仅 `heap fn` / `heap? fn`（`borrow fn` 因 `IsView(fn)` 现行报 `E0203`） | ✅ **支持**：向 `f: fn(...) -> R` 只读借出栈闭包视图，`Origin = PlaceRoot(p)`（受 `E0205` 非逃逸保护；闭环 `cases/13b` 的 `E0216`） | ❌ 报 `E0106`（栈函数视图不可原地改写；替换闭包请重绑 `p = new heap fn[...] ...`） | ❌ 报 `E0211`（堆闭包环境体大小擦除，不可拆为栈拥有值；移交闭包请传 `own p`） | ❌ 报 `E0106` | ❌ 报 `E0205`（栈闭包视图禁止绑定存储逃逸） | 直接调用写 `p(args)`（`(*p)(args)` 与 `p(args)` 等价）；无字段（`.f` 报 `E0339`） |
| **4. 未具化泛型参数 `T`**<br>（如 `struct Box<T> { value: heap T }` 方法内或 `g: borrow T` / `borrow(mut) T`） | 良构的 `heap T`、`borrow T`、`borrow(mut) T`（注：无约束自由函数 `fn f<T>(p: heap T)` 现状由 `checkViewContainer` 保守报 `E0203`） | ✅ 只读借出 `T` | ✅ 具写权限时合法，只读报 `E0106` | ✅ 仅顶层拥有 `heap T` 合法拆盒（余报 `E0211`/`E0214`） | ✅ 具写权限时合法（经单态化或 `JnTypeDict` 的尺寸与 `drop` 钩子执行先写后析构） | 仅当约束可证 `T: TrivialCopy` 或 `T: SharedValue` 时 ✅；否则保守按 `UniqueMove` 报 `E0211` | `(*e).m()` 仅允许调用 `T` 所在 Trait 约束已声明的方法（否则 `E0339`） |
| **5. 嵌套引用壳 / 切片字符串视图 / 内层可空**<br>（`heap (heap U)`、`heap []U`、`borrow str`、`heap U?`） | 无（现行 `next/00` §1.7.1 在类型良构阶段直接拒绝，报 `E0304` / `E0305` / `E0203`） | —（类型声明点已拒） | — | — | — | — | — |

#### 3.2.3 全语法使用位置补充矩阵（回应 `M3` 第 2 条，无空白格）

| 语法位置 | 典型写法 | 规范性行为与诊断码 |
| :--- | :--- | :--- |
| **1. 受控模式匹配被测位**<br>（`match *e`、`if *e is Pat`、`guard *e is Pat else`） | `match *p { Variant(x) -> ... }`<br>`if *g is Wrap(own inner) { ... }` | **与 `Q1` 完全自洽：** `match` / `if is` / `guard is` 本就是 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §4.1–§4.3 明文规定的受控借用绑定入口（非一般 `val` 绑定）。<br>• **无 `own` 载荷模式：** `*e` 作只读被测位置，`UniqueMove` 载荷产生受控只读借用绑定，在其作用域内冻结 `PlaceRoot(e)`（若 `e` 为内联 `*(h.get()?)`，借用绑定仅活在本语句分支内，派生视图禁逃逸 `E0207`）。<br>• **含 `own` 消费载荷模式：** 等价于消费拆盒，仅顶层拥有 `heap` 绑定允许（`p` 置 `Moved` 并释壳）；`borrow` 卫兵或只读形参报 `E0211`，结构性子位置报 `E0214`。 |
| **2. 不可反驳解构 `val (a, b) = *e`** | `val (a, b): (i64, i64) = *p`<br>`val (u, k): (UNode, i64) = own *p` | 按一般右值初值处理（与 `Q1` 一致，不产生局部借用绑定）：全部分量满足 `TrivialCopy ∨ SharedValue` 时写 `*e` 合法；含 `UniqueMove` 分量时须对顶层拥有 `heap` 写 `own *p`，否则报 `E0211`。 |
| **3. `for` 循环迭代源**<br>（`for x in *e`、`for own x in own *p`） | `for item in *vec_box { ... }`<br>`for own item in own *vec_box { ... }` | `for` 迭代元同样属 `core/02` §4.3 受控借用入口：<br>• 只读迭代 `for x in *e`：在循环体期间冻结 `PlaceRoot(e)`，`x` 为元素只读借用（平凡元素按值复制）；<br>• 消费迭代 `for own x in own *p`：要求两处 `own` 成对出现（漏写迭代源 `own` 按 `next/08` `E0211` 配对规则报 `E0211`），且 `p` 须为顶层拥有 `heap` 绑定（先拆盒取出容器消费迭代，盒壳释放，`p` 置 `Moved`；`borrow` 报 `E0211`）。 |
| **4. 闭包捕获清单 `fn[...]`**<br>（`next/00` §6.1 `CaptureItem`） | ❌ `fn[*p]() => ...`<br>✅ `fn[p]() => read_node(*p)`<br>✅ `fn[copy x = *p]() => ...`<br>✅ `fn[own x = own *p]() => ...` | • 裸写 `fn[*p]`：语法错误 **`E0105`**（`CaptureItem` 要求 `Ident`；应捕获 `p` / `mut p` / `own p` 后在闭包体内写 `*p`）。<br>• `fn[copy x = *e]`：`T: TrivialCopy ∨ SharedValue` 合法复制/保计数，否则报 **`E0225_COPY_CAPTURE_NOT_COPYABLE`**。<br>• `fn[own x = own *p]`：在闭包构造点对顶层拥有 `heap T` 拆盒移入闭包环境（非拥有壳报 `E0211`）。<br>• `fn[x = *e]` / `fn[mut x = *e]`：`= *e` 按一般右值求值（`T: UniqueMove` 不写 `own` 报 **`E0211`**）。 |
| **5. `?`、`??`、`catch`、`|>` 组合** | `*h.get()?`<br>`*(p_opt ?? fallback_box)`<br>`*p \|> mut_node()`<br>`own *p \|> sink_node()` | • 后缀 `?`（第 1 级）先于前缀 `*`（第 2 级）：`*h.get()?` ≡ `*(h.get()?)`。<br>• `??`（12 级）、`\|>`（13 级）、`catch`（14 级）低于 `*`：`*p_opt ?? v` 会把 `*` 先作用在未窄化 `heap? T` 上报错（应写 `*(p_opt ?? box2)` 或先窄化）；`h.get() catch ...` 应先绑定或加括号 `*(h.get() catch e { ... })`。<br>• 管道 `*e \|> f()`：当目标形参为 `mut` 时复用现行管道左端自动补 `mut` 规则（校验 `*e` 可变且未冻结，否则 `E0106`/`E0202`）；管道不自动补 `own`，消费拆盒须写 `own *p \|> sink_node()`。 |
| **6. 自定义 `@operator` 与 `==` / `!=`** | `*a + *b`<br>`*a += rhs`<br>`*a == *b` | • 二元 `@operator`（如 `+`、`-`、`<`）：`*a` 按只读借用传给 `self`，`*b` 按只读借用传给 `rhs: T`（解决 `cases/14a`、`14b` 的 `E0216`/`E0345`）。<br>• 复合赋值 `@operator`（`*a += rhs`）：按 §3.3.3 第 2 条执行 `core/02` §3.1 第 7 条三步协议。<br>• 相等比较 `*a == *b`：对任意 `T: Eq` 比较点位值（支持跨载体比较 `*heap_pt == *borrow_pt`）。 |
| **7. 块尾值 vs 丢弃型 `ExprStmt`** | ✅ `val v: i64 = if c { *p1 } else { *p2 }`<br>❌ 独立成行 `*p` | 值位置块尾 `Block.tail`（无 `;`）按 ⑤ 一般右值读取求值；丢弃型 `ExprStmt` 顶层写 `*e` 按 §3.1 第 4 条静态报 **`E0105`**。 |

### 3.3 三项核心语义细则

#### 3.3.1 绑定写权限继承规则（与 `next/05` §4.1 同口径，收口 `S-3`）

对 `heap T` 与 `borrow(mut) T`，写权限严格沿绑定链透传，要求根绑定本身具有写权限（与 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.1 第 9 条及 [`next/05`](../specs/next/05_handle_and_runtime_borrow.md) §4.1 现行条文完全一致）：

- **具有写权限的根：** 局部 `var` 绑定、`mut` 形参、`own` 形参（在函数体内作为可变拥有绑定），以及表达式内联求值的 `PlaceCall` 临时可变卫兵 `*(h.get_mut()?)`——允许 `*p = rhs`、`p.f = rhs`、`bar(mut *p)`、`mut_f(mut p.f)`、`p.mut_method()`。
- **只读根：** 局部 `val` 绑定与默认只读形参 `p: heap T` / `g: borrow(mut) T`——上述五种写操作**一律报 `E0106_READONLY_PARAM_MUTATION`**（同时在落卷时补齐 `core/02` §2.5 第 3 条矩阵 `heap` 列 `mut self` 的可变绑定前提说明）。

#### 3.3.2 `own *p` 消费式拆盒（Consumptive Unbox）的精确定义

当且仅当操作数 `e` 的静态类型为非空 **`heap T`**（且 `T` 为定长值类型、拥有容器或泛型参数 `T`，不含 `dyn P` 与 `fn`）时，`own *e` 执行消费式拆盒，与 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §2.5 第 3–4 条 `heap T` 上调用 `own self` 方法的“消费式解壳”严格同源：

1. **静态前提校验：**
   - **拥有权校验：** 根绑定必须拥有该盒子（局部 `val`/`var` 拥有绑定或 `own` 形参）；若 `p: heap T` 为默认只读形参或 `mut` 形参，`own *p` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**。
   - **存活与未冻结校验：** 根绑定未处于 `Moved`（否则报 **`E0201_USE_AFTER_OWN`**），且 `p` 及其任何前缀/子路径未被存活视图、借用绑定或窄化锁冻结（否则报 **`E0202_VIEW_INVALIDATION`**）。
   - **结构性活位置保护（继承 `core/02` §3.3）：** 若 `e` 是顶层局部拥有绑定 `p`（无字段/下标下钻），拆盒消费整只 `p` 合法，`σ(p) := Moved`；若 `e` 经过字段或下标投影（如 `own *s.box_field` 或 `own *arr[i]`），除非处于宿主类型自身的 `fn drop(own self)` 钩子内拆解 `self.box_field`，否则按现行规则报 **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**（经 `gc` 共享宿主路径时为 `E0208`），防止宿主留下悬空空盒槽。
2. **动态执行序列：**
   1. 从盒槽按位取出内层值 `v: T`；
   2. 立即释放外层 `heap` 盒壳本身（原生后端 `jn_free_box` / `jrt` 标记盒壳已释放，**不运行 `v` 的析构钩子**，因 `v` 所有权已迁出）；
   3. 原局部槽置空，静态状态置 `σ(p) := Moved`（作用域出口不再析构 `p`）；
   4. 将 `v` 交付给消费目标位（`sink(own *p)` 形参、`val x: T = own *p` 绑定或 `return own *p` 返回值）。
3. **可空盒 `heap? T` 的规范拆盒写法（回应 `M2`）：**
   - 在 `if p != null` 窄化区内，`p` 被窄化锁冻结（写 `own *p` 报 `E0202` / `E0211`）；需要消费拆盒时，按 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §5 消费式模式匹配（**被测绑定本身不加 `own`**，实测见 [`11a_nullable_heap_is_some_own_ok.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/11a_nullable_heap_is_some_own_ok.jn)）先解开可空层，再拆 `heap` 壳：
     ```jenny
     if p_opt is some(own q) {
         return sink_node(own *q) // q: heap Node（拥有绑定）→ 拆盒迁出 Node
     }
     ```
     *（注：误写 `if (own p_opt) is some(own q)` 会在模式二次移交处触发 `E0201_USE_AFTER_OWN`，见 [`11b_nullable_heap_own_scrutinee_e0201.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/11b_nullable_heap_own_scrutinee_e0201.jn)。）*

#### 3.3.3 `*e = rhs` 与 `*e op= rhs` 原位覆写求值序（严格引用 `core/02` §3.1 第 7 条，回应 `B2`）

对 `*e = rhs`（`e` 为具写权限且未冻结的 `heap T` 或 `borrow(mut) T`），由于目标位置（尤其是 `borrow(mut) T` 指向的句柄表项槽）在外界可能经弱柄观测，**严禁先原地析构旧值再写入新值**，必须严格执行 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.1 第 7 条（`C-01` 完整性公理）的**先写后析构**四步协议：

1. **步骤 ①（求值右值）：** 先完整求值 `val __tmp = rhs`；`rhs` 内的读借用在此结束（允许 `*p = Node { x: p.x + 1, ... }` 先读旧字段构造新值）；若 `rhs` 经 `?` 提前传播或发生故障，目标槽保持原值未动。
2. **步骤 ①′（左值定位与写侧临时卫兵）：** 定位 `e` 指向的目标槽；若左值含内联 `PlaceCall`（如 `*(h.get_mut()?) = rhs`），在此求值可变卫兵临时绑定并保活至步骤 ③（若 `get_mut()?` 失败传播，`__tmp` 按 LIFO 正常析构，目标槽未动）。从 ①′ 起到步骤 ② 完成之间不运行任何用户代码或内存分配。
3. **步骤 ②（先按位迁出旧值并写入新值，保留外壳）：** 将目标盒槽/池槽内的旧点位值按位移入隐藏临时变量 `__old`（不触发拷贝或计数递增），紧接着将 `__tmp` 写入同一槽位（**保留外层 `heap` 盒壳或句柄表项本身，地址不变**；同时执行 `absorbAssign` 校验新值携带视图的 `Origin` 合法性 `E0207`/`E0203`）。此时目标位置已持有完整有效的新值，满足 `core/02` §3.2 完整性公理。
4. **步骤 ③（释放临时写卫兵并析构旧值）：** 释放步骤 ①′ 产生的写侧临时卫兵（使句柄表项写锁先归还，析构钩子内若观察同域句柄表不会见到半析构对象），最后执行 `drop(own __old)` 析构旧点位值。

**复合赋值 `*e op= rhs`：**
- 内建标量算术/位运算复合赋值（如 `*p += 1`）：左值只定位一次，读取标量与 `rhs` 运算后原位写回（标量为 `TrivialCopy`，无析构钩子）。
- 自定义 `@operator` 复合赋值（如 `*p += delta`）：直接套用 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.1 第 7 条既定三步协议——`(1)` 校验根位置可变，`e` 只求值一次并只读借用 `*e`；`(2)` 求值 `__new = (*e).<op>(rhs)` 并结束读借用；`(3)` 校验未冻结，按上述步骤 ②–③ 将旧值移入 `__old`、写入 `__new`、释放临时写卫兵、`drop(own __old)`。

### 3.4 `Origin`、`FlowImpl`、栈 `dyn` 擦除与同调用冲突预约（衔接 `core/02` §3.5 与 `core/03` §2）

1. **修订 [`core/02`](../specs/core/02_ownership_and_borrowing.md) §3.5 既有两行并透传 `PlaceRoot(*e)`（回应 `m4`）：**
   - `core/02` §3.5 位置表第 262–263 行已定义“`heap` 解引用”与“`borrow(mut)` guard 解引用”（原仅由 `.f` / `self` 触发）；本提案将这两行的触发语法扩展为“顶层 `*e` 与成员后缀 `e.f` / `e[i]`”，并补齐只读 `borrow T` 的只读解引用行。
   - 在 `heap` 与 `borrow` 上，**`*e` 是一条所有权边（`core/03` §2）**：
     - 当 `e` 锚在具名绑定 `b`（如 `*p`、`*g`、`*s.box_f`）时，`PlaceRoot(*e) = PlaceRoot(e) = b`（局部绑定为 `local:b`，外层形参为 `place:b`）。例如 `fn head_str(n: Node) -> str { return n.s.as_str() }`（`FlowImpl: ret = {Place(n)}`）：对局部 `p: heap Node` 调 `val sv: str = head_str(*p)` 时，`Origin(sv) = {local:p}`，在 `sv` 存活期冻结 `p` 且禁止返回 `sv`（报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）；对外层形参 `p: heap Node` 调 `return head_str(*p)` 时，`Origin = {place:p}`，合法随形参向上返回！
     - 当 `e` 是内联临时卫兵 `*(h.get()?)` 时，`PlaceRoot(*e) = Temp`：同一语句内嵌套消费 `read_len(head_str(*(h.get()?)))` ✅ 合法，而存入局部绑定 `val sv: str = head_str(*(h.get()?))` 或直接 `return` ❌ 报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**（临时卫兵在语句末解锁，视图绝不越过本语句）。
2. **与 [`P-25`](./view_conversion_and_dyn_origin_proposal.md) 栈 `dyn Trait` / `mut dyn Trait` 擦除正交配合：**
   - 当 `e` 为 `heap Concrete`、`borrow Concrete` 或 `borrow(mut) Concrete` 时，`*e` 产出定长左值位置 `Concrete`；传入 `d: dyn P` 或 `mut d: mut dyn P` 时按 `P-25` 生成栈胖指针，`Origin` 取 `PlaceRoot(*e)`（`mut dyn P` 同时检查 `placeMutable(*e)` 与 `checkFrozen(*e)`，并在存活期独占锁定根绑定）。
3. **同调用同根借用冲突预约（`callReserve`）：**
   - `both(mut *p, *p)`、`both(mut *p, p.x)`、`p.mut_m(*p)`、`both(mut *g, *g)` 均归结到同一根绑定 `p` / `g`，由现行 `callReserve` 静态检出 `E0106`。

### 3.5 L0 根公理（$\Omega_1 \sim \Omega_4$）纸面推演（`heap` 与 `borrow`）

| 公理 | 推演结论 |
| :--- | :--- |
| **$\Omega_1$（释放后零访问 No-UAF）** | 1) `heap T`：`foo(*p)` 与 `val sv: str = view_of(*p)` 将 `local:p` 记入 `Origin(sv)`，在 `sv` 死前禁止 `drop p`、`own p`、`own *p`、`*p = rhs`、`bar(mut *p)`（并随 `S-2` 修复一并禁止 `p.mut_m()`），杜绝视图悬垂；`own *p` 立即释放空壳并将 `p` 置 `Moved`，后续访问报 `E0201_USE_AFTER_OWN`。<br>2) `borrow T` / `borrow(mut) T`：`PlaceRoot(*g) = local:g`（内联 `*(h.get()?)` 为 `Temp`），派生视图生命严格短于卫兵 `g`；卫兵析构前表项借用计数非零，即使主柄提前销毁也进入 `next/05` §3.2 `Deferred` 延迟析构，表内对象内存绝不提前释放。 |
| **$\Omega_2$（独占可变无别名 No-Mutable-Aliasing）** | 1) 同调用同根 `f(mut *p, *p)` / `f(mut *p, p.inner)` / `f(mut *g, *g)` 经 `callReserve` 静态报 `E0106`。<br>2) 不同卫兵绑定若指向同一句柄表项，`h.get_mut()` 在运行期已由借用计数器保证唯一活跃可变卫兵（冲突返回 `HandleError.Borrowed`）。 |
| **$\Omega_3$（确定性单一析构与位置完整性 Single-Drop & Integrity）** | 1) `own *p` 迁出内层 `v: T` 时**只释放外层 `heap` 空壳、不运行 `v` 的 `drop`**，随后 `p` 置 `Moved`（作用域出口跳过 `p`），`v` 由新拥有者唯一析构一次。<br>2) `*e = rhs` 严格执行 `core/02` §3.1 第 7 条**先写后析构**：先算 `rhs`、再把旧值按位移入 `__old` 并把新值写入槽位，随后释放写侧临时卫兵，最后才执行 `drop(own __old)`——旧值析构运行期间槽内已是完整有效的新值，且若 `rhs` 或 `get_mut()?` 提前退出，旧值仍在原槽唯一析构一次，零双释、零泄漏、零半析构观察窗口。 |
| **$\Omega_4$（Unsafe 边界显式隔离）** | 本轮开放的 `heap` 与 `borrow` 全部在安全子集内静态或动态可证；远期 `raw T` / `raw(mut) T` 解引用（§3.6）向封闭函数推导集注入 `Unsafe` 效果标签，未用 `mask [Unsafe]` 消解且未在包清单授予时静态报 `E0204_EFFECT_GRANT_VIOLATION`。 |

### 3.6 远期内存域（`arena` / `gc` / `raw`）的方向性衔接约定（非本轮落卷范围，回应 `M4`）

`arena`、`gc`、`raw` 当前在编译器中均受 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 门禁保护。为保证前缀 `*expr` 的长期正交性，本节仅记录与现行 [`next/03`](../specs/next/03_gc_and_managed_heap.md)、[`next/04`](../specs/next/04_arena.md)、[`next/06`](../specs/next/06_domain_boundary.md) 对齐的**方向性约定**（待 `S2.3`、`S2.4`、`S4.1` 各切片实施前复核落卷）：

1. **`arena` 域（`S2.3`，严格对齐 [`next/04_arena.md`](../specs/next/04_arena.md) §4.1–§4.2）：**
   - **区分无品牌代数指针与带品牌/已证存活指针：**
     - 对无品牌代数指针 `x: arena T` / `arena(mut) T`：直接写 `*x` 与直接写 `x.f` 一样静态报 **`E0329_ARENA_ACCESS_UNPROVEN`**。注意按 `next/04` §4.1 表，`x.get()?` / `x.get_mut()?` 核验代号后产出的结果**本身就是类型为 `T` 的受控借用绑定**（平凡 `T` 直接按值复制），**不是 `borrow T` 卫兵**——因此取得 `val v: T = x.get()?` 后直接传 `foo(v)` 即可，对 `x.get()?` 再写 `*(x.get()?)` 属于对 `T` 非法解引用！
     - 对带品牌且静态可证域存活非空的 `p: arena('a) T` / `p: arena(mut, 'a) T`：允许前缀 `*p` 作为顶层点位投影。
   - **读计数 `KR` 与写规则精确对齐 `next/04` §4.1–§4.2：**
     - `arena('a) T` 只读传参 `foo(*p)`：按 `next/04` §4.1，带品牌可证存活的直接读访问**不插入运行期 `KR` 指令**；派生视图受 `E0328_ARENA_VIEW_ESCAPES_CALL` 约束不得逃出所在函数；写 `mut *p` 或 `*p = rhs` 报 **`E0324_ARENA_WRITE_THROUGH_READONLY`**；写 `own *p` 报 `E0211`。
     - `arena(mut, 'a) T`（`T` 必满足 `TrivialCopy ∧ ¬IsView`，否则 `E0323`）：只读读取 `*p` 按值复制（从平凡 arena 对象取视图/借用报 `E0325`）；原位写 `*p = rhs` 直接写槽（无析构钩子、无需 `KR`）；**唯独经 `mut` 形参外借槽位 `bar(mut *p)` 时**，按 `next/04` §4.2“可写借用持读计数”在调用期持有域活跃借用计数 `KR`（写权限由构造器 `arena(mut)` 承载，不要求 `var p`）。
2. **`gc` 域（`S2.4`，对齐 [`next/03_gc_and_managed_heap.md`](../specs/next/03_gc_and_managed_heap.md) §8.6 与 `core/03` §3.7）：**
   - > **修订注记（2026-11-27 `S2.4-0`）**：本条 `gc` 部分已由 `S2.4-0`（Wave 2 `Q2` / `Q3`）正式落卷取代，权威条文见 [`core/02 §2.3.1`](../specs/core/02_ownership_and_borrowing.md) 与 [`next/01 §2.1`](../specs/next/01_traits_and_generics.md)；下方原文“代际写屏障”表述已作废（`next/03` 为统一引用计数、无写屏障）。
   - 非空 `g: gc T`（含窄化后 `gc? T`）上的 `foo(*g)` / `bar(mut *g)` / `*g = rhs` 属共享边访问：调用/赋值期自动织入 `KA` 根保活与 `KB` 共享读/独占写借用登记（动态别名冲突触发 `RUNTIME_BORROW_VIOLATION`，同调用静态同根 `f(mut *g, *g)` 报 `E0106`）；被调 `FlowImpl` 若从该形参派生逃逸视图则调用点报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**；`own *g` 报 **`E0208_MOVE_OUT_OF_SHARED_GC`**；`*g = rhs` 按先写后析构更新并触发代际写屏障。
3. **`raw` 域（`S4.1`，对齐 [`next/06_domain_boundary.md`](../specs/next/06_domain_boundary.md) §B.2 与 [`core/04`](../specs/core/04_errors_and_effects.md) §5.1）：**
   - 对 `r: raw T` / `r_mut: raw(mut) T`（`T` 为 C 布局 `TrivialCopy`）求值 `*r`、`bar(mut *r_mut)`、`*r_mut = rhs`、`(*r).f` 时，效果推导器向所在函数并入可消解的 **`Unsafe` 效果标签**；若既未处于 `mask [Unsafe]` 块内、所在包亦未在 `Tapestry.toml` 授予 `Unsafe`，则按现行效果门禁报 **`E0204_EFFECT_GRANT_VIOLATION`**（只读 `raw T` 写 `mut *r` 或 `*r = rhs` 另报 `E0106`；`own *r` 报 `E0211`）。

---

## 4. 诊断设计与 `E0216` 文案闭环（回应 `B1`、`M1`）

### 4.1 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` 注册表与编译器文案同步

| 位置 | 现行内容（`develop` `aad06855`） | 修订后 |
| :--- | :--- | :--- |
| **[`next/08`](../specs/next/08_diagnostics_registry.md) 第 64 行**<br>（诊断码全名不变） | 码名：`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`<br>定义处：`core/02 §2.3`<br>触发条件：`heap T 隐式脱壳传给 : T 形参` | 码名：`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（不变）<br>定义处：`core/02 §2.3`<br>触发条件：`heap T` 隐式脱壳进入 `: T` 位置（含实参、`own` 实参、绑定初值与返回值；引导显式写 `*p` / `mut *p` / `own *p`） |
| **[`ownership_checker.ts:96`](../../../../../compiler/src/verify/ownership_checker.ts#L96)**（`FIX`） | `"heap T 不能隐式解引用传给 T 形参。在实参处显式写解引用，或改签名按 heap 形态传。"` | `"heap T 不能隐式脱壳进入 T 位置。请按借用或拆盒意图显式写 *p、mut *p 或 own *p，或改被调签名为 heap T。"` |
| **[`ownership_checker.ts:2431`](../../../../../compiler/src/verify/ownership_checker.ts#L2431)**（报文） | `"heap 值不能隐式解引用传给非堆形参；显式写解引用或按堆签名传"` | `"heap 值不能隐式脱壳进入非堆位置；请显式写 *p / mut *p / own *p，或按 heap 签名传递"` |

### 4.2 非法 `*expr` 操作数的诊断分流（对应 §10 Q4）

1. **所有权/可变性规则违例直接复用现行 `E01xx` / `E02xx` 专码（零新码）：**
   - 只读 `borrow T`、只读 `heap T` / `borrow(mut) T` 或 `heap fn` 上写 `mut *e` / `*e = rhs` → **`E0106_READONLY_PARAM_MUTATION`**；
   - `borrow T` / `borrow(mut) T`、非拥有 `heap T` 或 `heap fn` 上写 `own *e` → **`E0211_IMPLICIT_MOVE_FORBIDDEN`**；
   - 结构性子位置 `s.box_f` 上写 `own *s.box_f` → **`E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`**；
   - 丢弃型独立语句 `ExprStmt` 顶层写 `*e` → **`E0105_PARSE_ERROR`**（`.jn` 变体 `E0105_JN_PARSE_ERROR`）。
2. **操作数类型本身不支持前缀 `*`（未窄化 `T?`、`handle T` / `handle(own) T`、`shared(mode) T`、弱引用、`heap dyn P`、普通值/切片/标量）：**
   - **选项 Q4-A（推荐，最小诊断表面）：复用 `E0345_TYPE_MISMATCH`**，按操作数种类输出精准中文报文与修复提示：
     - 未窄化可空壳 `heap? T`：`"可空类型 heap? Node 不能直接解引用；请先用 guard p != null else ... 或 if p is some(q) 窄化后再写 *p"`；
     - 句柄 `handle T` / `handle(own) T`：`"句柄不直接指向内存槽，不能写 *h；请先取借用卫兵写 *(h.get()?) 或 *(h.get_mut()?)"`；
     - `heap dyn P`：`"擦除特征对象 heap dyn P 无静态大小，不支持 *p；传给 dyn P / mut dyn P 请直接写 p / mut p，替换对象请重绑 p = new heap ..."`；
     - 并发容器 `shared(mode) T`：`"并发共享容器不能直接解引用；请通过 s.lock(fn(x) { ... }) 访问"`；
     - 弱引用：`"弱引用不能直接解引用；请先调 .upgrade() 并判空"`；
     - 其他非指针类型（`i64`、`Node`、`[]T`、`Vec<T>` 等）：`"类型 <T> 不是可解引用的堆盒或借用卫兵，不能使用前缀 '*'"`。
   - **选项 Q4-B（备选）：新增专码 `E0352_INVALID_DEREF_TARGET`**（当前 `next/08` 最大 `E03xx` 为 `E0351_OPT_CHAIN_METHOD_CALL`；若落卷时 `E0352` 已被先合入提案占用则顺延取 `E03xx` 下一空号）。

---

## 5. 正反例对账表（现状均经 `develop` @ `aad06855` 实测，回应 `M1`、`M2`、`M3`、`M4`、`m6`）

公共前置声明（表中各行共享；所有局部变量均带显式类型标注，修改字段的方法为模块内方法以避免无关 `E0108`）：

```jenny
pub struct Inner { pub v: i64 }
pub struct Node  { pub x: i64, pub s: String, pub inner: Inner } // SharedValue
pub struct UNode { pub v: Vec<i64> }                              // UniqueMove
impl Node {
    fn get_x(self) -> i64 { return self.x }
    fn set_x(mut self, v: i64) { self.x = v }
    fn view_s(self) -> str { return self.s.as_str() }
    fn reset_s(mut self) { self.s = String.from_str("reallocated") }
}
pub fn read_node(n: Node) -> i64     { return n.x }
pub fn mut_node(mut n: Node)
    ensures n.x == old(n.x) + 1
{
    n.x += 1
}
pub fn sink_node(own n: Node) -> i64 { return n.x }
pub fn head_str(n: Node) -> str      { return n.s.as_str() }
pub fn take_u(u: UNode) -> i64       { return u.v.len() }
pub fn sink_u(own u: UNode) -> i64   { return u.v.len() }
```

| # | 代码片段 | 现状实测（`develop` `aad06855` 检查器 / `jrt`） | 落地后目标（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- |
| **P1** | `val p: heap Node = new heap ...`<br>`val r: i64 = read_node(*p)` | ❌ `E0105_JN_PARSE_ERROR`（`期望表达式，得到 '*'`，[`07b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/07b_top_level_deref_parse_err.jn)） | ✅ 0 诊断；`jrt` 只读传参返回 `p.x`（零分配零拷贝） |
| **P2** | `var p: heap Node = new heap ...`<br>`mut_node(mut *p)` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`jrt` 原位将盒内 `p.x` 加 1 |
| **P3** | `val p: heap UNode = new heap ...`<br>`val r: i64 = sink_u(own *p)` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`jrt` 迁出 `UNode`、立即释放 `heap` 空壳、`p` 置 `Moved` |
| **P4** | `val p: heap UNode = new heap ...`<br>`val u: UNode = own *p` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`u` 获 `UNode` 所有权，`p` 置 `Moved` |
| **P5** | `var p: heap Node = new heap ...`<br>`*p = Node { x: 9, ... }` | ❌ `E0105_JN_PARSE_ERROR`（[`07b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/07b_top_level_deref_parse_err.jn)） | ✅ 0 诊断；`jrt` 先算右值、按位迁出旧值并写入新值、再析构旧值（盒地址不变） |
| **P6** | `val p: heap? Node = ...`<br>`if p != null { return read_node(*p) }` | ❌ `E0105_JN_PARSE_ERROR`（不写 `*` 报 `E0216`） | ✅ 0 诊断；窄化分支内 `*p` 合法只读借出 |
| **P7** | `if p_opt is some(own q) { return sink_node(own *q) }`（`own p_opt: heap? Node`） | `if p_opt is some(own q)` 现状 ✅ 0 诊断（[`11a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/11a_nullable_heap_is_some_own_ok.jn)）；`own *q` 处报 `E0105` | ✅ 0 诊断；先消费解开 `?` 得 `q: heap Node`，再 `own *q` 拆盒迁出 `Node` |
| **P8** | `fn f(p: heap Node) -> str { return head_str(*p) }` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`Place(n) ↦ place:p ∈ Legal(ret)`，视图合法随形参返回 |
| **P9** | `val g: borrow Node = h.get()?`<br>`val r: i64 = read_node(*g) + read_node(*h.get()?)` | ❌ `E0105_JN_PARSE_ERROR`（写 `read_node(g)` 报 `E0345`，[`08`](../../../../tests/2026-11-13_explicit_deref_probes/cases/08_implicit_deref_e0216_and_borrow_e0345.jn)） | ✅ 0 诊断；`jrt` 卫兵有效期内只读传参 |
| **P10** | `var g: borrow(mut) Node = h.get_mut()?`<br>`mut_node(mut *g)`；`*g = Node { ... }` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`jrt` 对句柄表项原地改写 / 先写后析构覆写 |
| **P11** | `*h.get_mut()? = Node { ... }` | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；临时可变卫兵按 §3.3.3 保活至新值写入后解锁，随后析构旧值 |
| **P12** | `val c: Inner = *p`（`p: heap Inner`，`Inner: TrivialCopy`） | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；`c` 按位复制 `Inner`，`p` 保持存活可用 |
| **P13** | `val r: i64 = use_dyn(*g)`（`g: borrow Impl`，`Impl` 实现 `P`） | ❌ `E0105`（写 `use_dyn(g)` 报 `E0345`，[`12b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/12b_borrow_to_dyn_e0345.jn)） | ✅ 0 诊断；`*g` 产出 `Impl` 位置并按 `P-25` 擦除为栈 `dyn P`（`Origin = local:g`） |
| **P14** | `val r: i64 = call_it(*p)`（`p: heap fn() -> i64`） | ❌ `E0105`（写 `call_it(p)` 报 `E0216`，[`13b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/13b_heap_fn_arg_e0216.jn)） | ✅ 0 诊断；向 `f: fn() -> i64` 只读借出栈闭包视图（`Origin = PlaceRoot(p)`） |
| **P15** | `val sum: Pt = *a + *b`（`a: heap Pt, b: borrow Pt`，`@operator("+")`） | ❌ `E0105`（写 `a + b` 报 `E0216` / `E0345`，[`14a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/14a_operator_plus_heap_e0216.jn)、[`14b`](../../../../tests/2026-11-13_explicit_deref_probes/cases/14b_operator_plus_borrow_e0345.jn)） | ✅ 0 诊断；跨载体对称调用 `Pt.add(*a, *b)` |
| **P16** | `match *p { Wrap(u) -> take_u(u) }`（`Wrap(UNode)`） | ❌ `E0105_JN_PARSE_ERROR` | ✅ 0 诊断；受控入口产生只读借用绑定 `u`，分支内冻结 `p` |
| **N1** | `val p: heap Node = ...`<br>`val r: i64 = read_node(p)`（漏写 `*`） | ❌ `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（[`08`](../../../../tests/2026-11-13_explicit_deref_probes/cases/08_implicit_deref_e0216_and_borrow_e0345.jn)） | ❌ `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（修复建议明确指引写 `*p` / `mut *p` / `own *p`） |
| **N2** | `val p: heap UNode = ...`<br>`val c: UNode = *p`（`UniqueMove` 漏写 `own`） | ❌ `E0105`（对照子字段 `val c: UNode = bu.u` 现状报 `E0211`，[`10`](../../../../tests/2026-11-13_explicit_deref_probes/cases/10_unique_move_copy_e0211_and_partial_move_e0214.jn)） | ❌ `E0211_IMPLICIT_MOVE_FORBIDDEN`（提示写 `own *p` 或直接传参 `take_u(*p)`） |
| **N3** | `val p: heap UNode = ...`<br>`val u: UNode = own *p; val r: i64 = take_u(*p)` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0201_USE_AFTER_OWN`（`p` 已在 `own *p` 处移交） |
| **N4** | `val p: heap Node = new heap ...`<br>`mut_node(mut *p)` 或 `*p = ...` 或 `p.set_x(4)` | `mut *p` / `*p =` 报 `E0105`；⚠️ `p.set_x(4)` 因 `S-3` 现状 0 诊断（[`06a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/06a_s3_readonly_param_and_val_mut_self_leak.jn)） | ❌ 三处均报 `E0106_READONLY_PARAM_MUTATION` |
| **N5** | `fn f(p: heap Node) { p.set_x(1); mut_node(mut *p) }`（只读形参） | ⚠️ `p.set_x(1)` 因 `S-3` 现状 0 诊断（[`06a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/06a_s3_readonly_param_and_val_mut_self_leak.jn)）；`mut *p` 报 `E0105` | ❌ 两处均报 `E0106_READONLY_PARAM_MUTATION` |
| **N6** | `var p: heap Node = ...; val sv: str = head_str(*p); *p = ...; return sv.len()` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0202_VIEW_INVALIDATION`（`p` 被存活视图 `sv` 冻结） |
| **N7** | `var p: heap Node = ...; val sv: str = p.view_s(); p.reset_s(); return sv.len()` | ⚠️ **缺陷 `S-2`：现状 `check` 0 诊断，`jrt` 触发 `[UAF]`**（[`04`](../../../../tests/2026-11-13_explicit_deref_probes/cases/04_s2_view_freeze_mut_self.jn)） | ❌ `E0202_VIEW_INVALIDATION`（随 `S-2` 修复闭环） |
| **N8** | `val p: heap Node = ...; val k: i64 = own p` / `val n: Node = own p` | ⚠️ **缺陷 `S-1`：现状 `check` 0 诊断，`jrt` 报 `illtyped`**（[`01`](../../../../tests/2026-11-13_explicit_deref_probes/cases/01_s1_own_heap_to_i64.jn)、[`03`](../../../../tests/2026-11-13_explicit_deref_probes/cases/03_s1_own_heap_to_value.jn)） | ❌ 前者报 `E0345_TYPE_MISMATCH`，后者报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`（提示写 `own *p`） |
| **N9** | `fn bad() -> str { val p: heap Node = new heap ...; return head_str(*p) }` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0207_LOCAL_VIEW_RETURN_ESCAPE`（视图源为局部盒 `local:p`） |
| **N10** | `val sv: str = head_str(*h.get()?)`（临时卫兵派生视图存入局部绑定） | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0207_LOCAL_VIEW_RETURN_ESCAPE`（`Temp` 源禁入局部绑定） |
| **N11** | `fn bad(h: handle Node) -> str ! HandleError { val g: borrow Node = h.get()?; return head_str(*g) }` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0207_LOCAL_VIEW_RETURN_ESCAPE`（视图锚在局部卫兵 `local:g`） |
| **N12** | `val g: borrow Node = h.get()?; mut_node(mut *g); val x: Node = own *g` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `mut *g` 报 `E0106`；`own *g` 报 `E0211` |
| **N13** | `fn f(g: borrow(mut) Node) { mut_node(mut *g) }`（卫兵形参未标 `mut`） | ❌ `E0105`（对照 `mut_inner(mut g.inner)` 现状报 `E0106`，[`09`](../../../../tests/2026-11-13_explicit_deref_probes/cases/09_borrow_guard_write_rules.jn)） | ❌ `E0106_READONLY_PARAM_MUTATION` |
| **N14** | `struct S { b: heap UNode }; fn f(own s: S) { val u: UNode = own *s.b }` | ❌ `E0105`（对照 `val x: heap UNode = own s.b` 现状报 `E0214`，[`10`](../../../../tests/2026-11-13_explicit_deref_probes/cases/10_unique_move_copy_e0211_and_partial_move_e0214.jn)） | ❌ `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP` |
| **N15** | `var d: heap dyn P = ...; use_dyn(*d); *d = ...`（对 `heap dyn P` 写 `*`） | ❌ `E0105`（直接写 `use_dyn(d)` 现状 ✅ 0 诊断，[`12a`](../../../../tests/2026-11-13_explicit_deref_probes/cases/12a_heap_dyn_direct_pass_ok.jn)） | ❌ `E0345`（或 `E0352`），提示直接写 `use_dyn(d)` / 重绑 `d = new heap ...` |
| **N16** | `p: heap? Node`（未窄化）写 `*p`；`h: handle Node` 写 `*h`；`s: shared(mutex) Node` 写 `*s` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0345`（或 `E0352`，见 §10 Q4），附定制修复提示 |
| **N17** | 函数体内独立成行写 `*p`（丢弃型 `ExprStmt`）或 `drop *p` | ❌ `E0105_JN_PARSE_ERROR` | ❌ `E0105_JN_PARSE_ERROR`（禁无副作用 `*e` 独立语句及 `drop *p`） |

---

## 6. 落地触点清单（拍板后同批执行，回应 `M4`、`m3`、`m4`）

按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 第 3～5 步，用户拍板后在独立切片中一次性同批切换以下文件（不提前改 `next/03`、`next/04`、`next/06`）：

1. **规范真值源：**
   - [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md)：§1.4 补括号内外换行与前缀 `*` 的交互说明；§1.5 优先级第 2 级补一元 `*` 及 `*p.f` vs `(*p).f`；§3.2 注明丢弃型 `ExprStmt` 禁裸 `*e`；附录 A 更新 `UnaryExpr` 与 `LValue`（142 条产生式总数不变）。
   - [`next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)：补充 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` 说明（若 §10 Q4 选 B 则新增 `E0352_INVALID_DEREF_TARGET`）。
   - [`core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md)：§2.3 补 `*p` / `mut *p` / `own *p` 正道；§2.5 第 3 条矩阵 `heap` 列 `mut self` 补齐可变绑定前提，并与 `own *p` 拆盒同源互引；§3.1 第 7 条纳入 `*e = rhs` 与 `*e op= rhs`；§3.5 **修改既有的“`heap` 解引用”与“`borrow(mut)` guard 解引用”两行**（加入顶层 `*e` 入口）并补 `borrow T` 只读解引用。
   - [`core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §2、[`core/05_storage_classes.md`](../specs/core/05_storage_classes.md) 卡片 3 与卡片 7、[`next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md) §4.1、[`surface/01_syntax_control_flow.md`](../specs/surface/01_syntax_control_flow.md)：同步 `heap` 与 `borrow` 的 `*expr` 规则与示例。
   - 台账与索引：更新 [`proposal/README.md`](../../../specs/proposal/README.md)，在 [`MEMORY.md`](../../../../../MEMORY.md) §2 追加拍板裁定摘要。
2. **生成物同步（严禁手改生成物）：**
   - `node compiler/src/jenny.ts grammar-sync`（同步 `jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`）；
   - `node compiler/src/jenny.ts diag-sync`（同步 `diagnostics/registry.gen.ts`）。
3. **编译器前端与 Core IR：**
   - `compiler/src/frontend/surface_ast.ts`、`syntax/expr_core/index.ts`、`syntax/core_stmt/index.ts`：`UnaryExpr` 加入 `"*"`，`LValue` 支持前缀解引用与括号分组 `(*p).f`。
   - `compiler/src/frontend/rd_parser.ts`：`parseUnaryExpr` 支持前缀 `"*"`；`exprToLValue`（第 420–456 行）支持递归剥离 `"*"` 与括号分组；`DropStmt` 保持仅接受 `PostfixExpr`。
   - `compiler/src/frontend/ast_printer.ts`：补一元 `*` 与解引用左值打印及括号优先级还原（保 `E6` 往返幂等）。
   - `compiler/src/core/ast.ts`、`lower.ts`、`verify/ty_coverage.ts`：降级解引用表达式与左值节点并纳入 `E36` 类型覆盖。
4. **类型检查与所有权检查：**
   - `compiler/src/verify/decl_check.ts`：实现 `heap`（含窄化后 `heap? T` 及 `heap fn` 只读借出）与 `borrow` / `borrow(mut)` 上 `*e` 及 `*e = rhs` 的定型；拦截非法解引用目标（含 `heap dyn P`、`handle`、`shared`、未窄化 `T?`）与丢弃型 `*e` `ExprStmt`。
   - `compiler/src/verify/borrow_cfg/ir.ts`、`borrow_cfg/build.ts`、`ownership_checker.ts`：在 `rootPath`、`placeRoots`、`placeMutable`、`guardAccess`、`ownPlace`、`copyPlace`、`checkAssign`、`absorbAssign`、`originOf` 中贯通 `deref` 节点，更新 `E0216` 修复建议文案。
5. **后端代码生成与 `jrt`：**
   - `compiler/src/backend/js/gen.ts`、`compiler/runtime/jrt.ts`：实现 `heap` 与 `borrow` 的 `*e` 读取、`own *p` 拆盒释壳、以及严格按 §3.3.3 **先按位迁出旧值并写入新值、释放临时写卫兵、最后 `drop(__old)`** 的原位覆写。
6. **形式化模型（`formal` 分支现状对账，回应 `m3`）：**
   - `F1`（`Predicates.lean`，已证 43 条类型谓词公开定理）：`*expr` 不引入任何新类型构造器，类型谓词层零改动、43 条定理不受影响。
   - `F2`（`HandleBorrow.lean`）与 `F3`（`ArenaBrand.lean`）：两者当前均为操作序列状态机（无表面表达式语法），且 `formal` 线已裁定按分层结构重做；`heap` / `borrow` 上的点位读取、先写后析构覆写及消费拆盒直接对应既有借用/写入/移动状态转移，本提案无需改动现行状态机定义，待后续形式化语法层建模时自然纳入。
7. **测试语料与文法覆盖表：**
   - 在 [`compiler/tests/parser/coverage_table.ts`](../../../../../compiler/tests/parser/coverage_table.ts) 的 `UnaryExpr` 与 `LValue` 覆盖片段中补入 `*p`、`own *p`、`*p = v`、`(*p).f = v`；
   - 更新 `compiler/tests/spec_corpus/E0216/` 并新增 `*expr` 正反例（覆盖 §5 `P1`～`P16`、`N1`～`N17`），对照 [`tests/regression_catalog.md`](../../../specs/tests/regression_catalog.md) 跑通全套门禁。

---

## 7. 缺陷解耦与实施排期建议（采纳评审 `B.3` `Q6`、`Q7`）

1. **现行缺陷 `S-1`、`S-2`、`S-3` 与本提案完全解耦，立即先行修复：**
   - 将 `S-1`（`compatCo` / `implicitStorageDeref` 漏检 `heap T → 非堆位`）、`S-2`（`receiverIsStar` 跳过视图冻结与窄化冻结检查致 `[UAF]`）、`S-3`（`receiverIsStar` 跳过只读形参与局部 `val` 的 `placeMutable` 检查）立即登记入主线 `R15` 台账并单独派发修复任务（同步更新受 `S-3` 影响的 `sema/run_tests.ts:157–172` 与 `runtime/exec_tests.ts:671–674` 两处旧内联测试），不等 `P-28` 拍板。
2. **`P-28` 本体排入 `S2.2-2` 之后的独立切片 `S2.2b`：**
   - 当前 `S2.2-2` 已在推进中；`P-28` 属 A 级语言变更，按 `spec_change_sop.md` §3 须同批原子切换规范卷、文法生成物、编译器与语料，作为 `S2.2-2` 合入验收后的独立子切片 **`S2.2b`** 一次性落地最干净、零合并冲突。
3. **远期内存域随各自切片落卷解锁：** `arena`、`gc`、`raw` 分别在 `S2.3`、`S2.4`、`S4.1` 复核 §3.6 后开启。

---

## 8. 回测反查（对照 `regression_catalog.md` §2）

| 命中的变更反查行（[`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2） | 受影响公理 | 必跑回归集与门禁 |
| :--- | :--- | :--- |
| **文法、`Token`、运算符优先级、AST 节点（`UnaryExpr`、`LValue`）** | `A13` | `E1`（词法文法）、`E6`（AST 打印往返幂等）、`grammar-check` |
| **`heap` 拆盒与原位先写后析构覆写（`E0216`、`own *p`、`*p = rhs`）** | `A1`、`A2`、`A3`、`A14` | `E2`、`E4`、`E15`、`E23`、`E30`（运行期单一析构与完整性公理） |
| **可变性透传与冻结保护（`placeMutable`、`checkFrozen`）** | `A4`、`A5`、`A15` | `E4`、`E5`、`E8`、`E16`、`E30` |
| **视图来源演算与跨调用逃逸（`Origin(*e)`、`PlaceRoot`、`FlowImpl`）** | `A5`、`A6`、`A14` | `E5`、`E8`、`E19`、`E31` |
| **`handle` / `borrow` 卫兵跨函数借用与原位写槽（`S2.2b`）** | `A4`、`A5`、`A8`、`A16` | `E9`、`E30` |
| **诊断注册表、类型覆盖与零跳测门禁** | `A13` | `diag-check`、`E18`（错误恢复）、`E34`（零未登记 `skip()`）、`E36`（`ty_coverage`） |

---

## 9. 不做与附带发现

1. **不废除 `E0216`（不做调用点隐式自动脱壳）：** `foo(p)` 继续报 `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`。
2. **不在一般 `val` 位置引入局部借用引用：** `val c: UNode = *p` 报 `E0211`；借用绑定仍只由 `match` / `if is` / `guard is`、`for`、`h.get()?` 等规范既有受控入口产生。
3. **不引入取地址运算符 `&expr`，不扩展 `drop *p`，不在 `heap dyn P` 上支持 `*p`。**
4. **不提供 `handle T` 或 `shared(mode) T` 的一步穿透糖：** 必须显式写 `*h.get()?` / `*h.get_mut()?` 或 `s.lock(...)`。
5. **附带发现：** §1.4 的 `S-1`、`S-2`（含视图冻结与窄化冻结）、`S-3`（含只读形参与局部 `val`）建议立即登记主线台账独立修复。

---

## 10. 待裁定项（一次列完，含评审 `B.3` 对齐建议）

| # | 待裁定事项 | 候选选项 | 推荐（起草者 + 评审对账） |
| :-: | :--- | :--- | :--- |
| **Q1** | **一般右值位置 `val b: T = *e`（当 `T: UniqueMove` 时）的处理** | **A：** 维持值类别铁律，报 `E0211`（`TrivialCopy` 按位复制、`SharedValue` 保计数；`match *e` / `if *e is` / `for x in *e` 按 §3.2.3 走现行受控借用入口，不算破例）<br>**B：** 允许一般 `val b = *e` 产生局部借用绑定 | **推荐 A**（评审同意 A；§3.2.3 已补齐受控入口说明） |
| **Q2** | **`heap T` 绑定的写权限规则（收口 `S-3` 并补 `core/02` §2.5 表注）** | **A：** 与 `borrow(mut) T`（`next/05` §4.1）完全统一——要求根绑定具写权限（`var` 局部、`mut` / `own` 形参）；局部 `val` 与只读形参上一律报 `E0106`<br>**B：** 仅禁只读形参，允许局部 `val p = new heap ...` 改点位 | **推荐 A**（评审同意 A；`next/05` §4.1 已有同口径条文，全仓 `1549` 个 `.jn`/`.jni` 0 处受影响，仅 2 处旧 `.ts` 内联测试需同步） |
| **Q3** | **`*expr` 的存储域范围界定** | **A：** 本轮规范性规则限定于 **`heap`（含窄化后 `heap?`）与 `borrow` / `borrow(mut)`**；`arena('a)`、`gc`、`raw` 作为 §3.6 方向性约定留待 `S2.3`/`S2.4`/`S4.1` 落卷前复核；明确拒绝未窄化 `T?`、`handle`、`shared`、弱引用、`heap dyn P`<br>**B：** 永不向共享边（`gc`、`arena('a)`）开放 `*expr` | **推荐 A**（已采纳评审 `M4` 与 `B.3` 有条件同意口径，并删除 `v1` 无出处引文） |
| **Q4** | **对不可解引用类型（`handle`、`shared`、未窄化 `T?`、`heap dyn P`、`i64`）写 `*expr` 的诊断码** | **A：** 复用 `E0345_TYPE_MISMATCH`，按操作数种类输出定制修复提示（零新码）<br>**B：** 在 `next/08` 新增专码 `E0352_INVALID_DEREF_TARGET`（若被占则顺延 `E03xx` 空号） | **推荐 A**（评审不反对 A，A/B 均可行，请用户拍板） |
| **Q5** | **左值 `LValue` 支持范围** | **A：** 支持递归 `LValue` 组合（`*p = v`、`*p.next = v`、`*arr[i] = v`、`(*p).f = v`、`*h.get_mut()? = v` 及 `*p op= v`；`heap dyn P` 明确不支持 `*d = v`；`DropStmt` 禁 `drop *p`）<br>**B：** 仅支持顶层标识符 `*p = v` | **推荐 A**（评审同意 A；§3.2.2 已明确禁止 `heap dyn P` 上的 `*d = rhs`） |
| **Q6** | **现行编译器健全性缺陷 `S-1`～`S-3`（§1.4）的修复安排** | **A：** 绑在本提案实施切片的第一提交修<br>**B：** 与 `P-28` 解耦，立即登记主线 `R15` 台账并单独派单先行修复 | **推荐 B**（采纳评审 `M5` / `B.3` 建议：两项 P0 健全性/UAF 洞不应随提案排期等待） |
| **Q7** | **`P-28` 本体的落地排期切入点** | **A：** 插入进行中的 `S2.2-2`<br>**B：** 排入 `S2.2-2` 验收完成后的独立子切片 **`S2.2b`** 原子切换规范、文法、编译器与语料 | **推荐 B**（采纳评审 `B.3` 建议：避免干扰在途 `S2.2-2`） |

---

## 附录 A：现状实测探针与复现件

本提案引用的全部 `develop`（`aad06855`）现状实测探针（共 `21` 个独立 `.jn` 用例）、一键复现脚本与完整输出已存档于 [`docs/tests/2026-11-13_explicit_deref_probes/`](../../../../tests/2026-11-13_explicit_deref_probes/README.md)：

- **复现命令：** `node docs/tests/2026-11-13_explicit_deref_probes/run_probes.ts`
- **实测输出存档：** [`results_current.txt`](../../../../tests/2026-11-13_explicit_deref_probes/results_current.txt)
- **覆盖范围：**
  - `01`～`03`：`S-1` 三种触发路径（`own p → i64`、`return p → i64` `jrt` `illtyped`；`own p → Node` 静默绕过 `E0216`）；
  - `04`、`05a`、`05b`：`S-2` 视图冻结期 `[UAF]` 与窄化冻结期 `mut self` 漏检对照；
  - `06a`、`06b`：`S-3` 只读形参与局部 `val` 上 `mut self` 漏检 vs 字段写/`mut` 子字段 `E0106` 对照；
  - `07a`、`07b`、`08`、`09`、`10`：子字段穿透零诊断、顶层 `*p` 现状 `E0105`、`E0216` / `E0345` / `E0106` / `E0211` / `E0214` 基线核验；
  - `11a`、`11b`：`if p_opt is some(own q)` 零诊断正例 vs `if (own p_opt) is some(own q)` 报 `E0201_USE_AFTER_OWN` 对照；
  - `12a`、`12b`、`13a`、`13b`、`14a`、`14b`：`heap dyn P` 直通 vs `borrow Impl → dyn P`（`E0345`）、`heap fn` 直调 vs 传参（`E0216`）、自定义 `@operator("+")` 在 `heap`（2 × `E0216`）与 `borrow`（`E0345`）上的基线实测。

---

## 附录 B：评审意见（`v1`）

- **评审方：** `claude-acceptance`（2026-11-13，独立于起草者）
- **评审对象：** 提交态 `f16863cd`（正文）与 `ef4827f6`（任务日志）；实测基线 `develop` `ef4827f6`（编译器与 `d6218bae` 相同）
- **结论：** **方向可取，`v1` 文本不能直接进入拍板，须修订到 `v2`。** 2 项 Blocker、5 项 Major、6 项 Minor。
- **正文未改动。** 本附录之外的内容保持 `f16863cd` 原样。

### B.1 独立复验实测核对

探针为评审方自写（前置声明与 §5 相同，`set_x` / `reset_s` 去掉 `pub` 以避开无关的 `E0108`），用 `node compiler/src/jenny.ts check` 与 `run --fn main` 实跑。

**复现属实的断言：**

| 断言 | 实测 |
| :--- | :--- |
| `S-1` ①② `val k: i64 = own p`、`return p`（返回类型 `i64`） | `check` 0 诊断；`run` 报 `illtyped  jrt：box 不能定型为 i64` |
| `S-1` ③ `val x: Node = own p`、`sink_node(own p)` | `check` 0 诊断，`run` 通过（没有报 `E0216`） |
| `S-2` 视图冻结期调 `mut self` 方法 | `check` 0 诊断；`run` 报 `violation [UAF] 字符串缓冲…已释放` |
| `S-3` 只读形参 `p: heap Node` 调 `p.set_x(10)` | `check` 0 诊断；同一形参上 `p.x = 10`、`mut_inner(mut p.inner)` 都报 `E0106` |
| `read_node(*p)`、`*p = …` | `E0105`（`期望表达式，得到 '*'`） |
| `read_node(p)`；`read_node(g)`（`g: borrow Node`） | `E0216`；`E0345` |
| `val c = bu.u`（`UniqueMove` 字段）；`val x = own s.b` | `E0211`；`E0214` |
| 只读形参 `g: borrow(mut) Node` 上 `mut_inner(mut g.inner)`、`g.set_x(10)` | 都报 `E0106` |
| `val … = new heap` 出现次数 | `git grep` 得 19 处 |
| 引用的行号：`ownership_checker.ts:2431`、`2540–2544`，`decl_check.ts:5782–5789`，`rd_parser.ts:420–456` | 与文件一致 |
| 引用的文法原文：`LValue`、`UnaryExpr`、`Arg`、`DropStmt`，优先级表第 1、2 级 | 与 `next/00` 一致 |
| `E0351` 是当前最大的 `E03xx` | 一致 |

**评审方补充的实测（提案没写）：**

1. 局部 `val p: heap Node` 上 `p.set_x(4)` 也是 0 诊断（同一绑定上 `p.x = 3` 报 `E0106`）。`S-3` 不只影响只读形参。
2. 窄化期内的 `var p: heap? Node`：`p.x = 5`、`mut_inner(mut p.inner)` 报 `E0202`（被 `__narrow_0` 冻结），`p.set_x(6)` 0 诊断。与 `S-2` 同一根因（`receiverIsStar` 分支跳过了冻结检查）。
3. `next/05` §4.1 已写明“局部绑定按 core/02 现行 `val` / `var` 规则（与 `heap T` 局部绑定同口径）”，所以 `S-3` 是编译器缺陷，不是规范空白。`core/02` §2.5 第 3 条矩阵的 `heap` 列没写 `var` 前提，落卷时应补上。

### B.2 分级问题清单

#### Blocker

**B1　两处引文在仓库里查不到，其中一处是方案取舍的论据。**

- §1.3 第 2 条引 `next/04` §4.2：“写槽位（`*p = v` 或字段写 `p.f = v`）无需活跃借用计数；经 `mut` 形参外借槽位内容（`foo(mut p.f)`）时……”，并据此说“规范正文甚至直接写出了 `*p = v`”。对 `core/`、`next/`、`surface/`、`runtime/` 全部规范卷检索 `*p = `、`写槽位`，均无命中。`next/04` §4.2 的原文是“可写：字段赋值、`mut self` 方法”，没有整值覆写的写法。
- 这条引文在 §2.2 对比表“与现行规范的衔接”一行、§10 `Q3` 选项 B 的否决理由里又各用了一次。
- §1.3 第 1 条与 §4.1 引 `next/08` 第 71 行的 `fix_recipe`：“禁止隐式拆盒；改被调签名为 heap T 或直接传盒子”。全仓检索无此字符串。`E0216` 在 `next/08` 第 64 行，该表没有 `fix_recipe` 列；修复建议在 `ownership_checker.ts:96`，原文是“heap T 不能隐式解引用传给 T 形参。在实参处显式写解引用，或改签名按 heap 形态传。”
- **要求：** 删掉这两处引文和由它们推出的结论；`Q3` 选项 B 的否决理由只保留能查到出处的部分。

**B2　§3.3.3 的覆写顺序与 `core/02` §3.1 第 7 条相反，却写成“严格执行”。**

- 提案：步骤 ② 先就地析构旧值，步骤 ③ 再写入新值。
- 现行规范（2026-10-26 全量推演 `C-01` 改写）：先把旧值按位移入 `__old`、写入新值，最后才析构 `__old`；理由是“旧值的析构钩子运行时，被覆写的位置已持有完整的新值（§3.2 完整性公理）”。只有外界不可达的局部变量才允许原地析构。
- `*g = rhs`（`g: borrow(mut) T`，池槽）和 `*g = rhs`（`g: gc T`）的目标位置在外界可达。按提案的顺序，旧值的 `drop` 钩子运行时槽里是已析构的值。
- §3.5 的 $\Omega_3$ 推演（“再 `drop(v_old)` 一次并覆写 `v_new`”）建立在同一顺序上，要一并重写。
- **要求：** §3.3.3 改为引用 §3.1 第 7 条的 ①、①′、②、③ 原文，不另写一套顺序。

#### Major

**M1　四个诊断码的全名与注册表不符。**

| 提案写法 | `next/08` 现行全名 |
| :--- | :--- |
| `E0216_IMPLICIT_HEAP_DEREF` | `E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN` |
| `E0204_UNSAFE_OUTSIDE_MASK` | `E0204_EFFECT_GRANT_VIOLATION` |
| `E0207_BORROW_RETURN_WITHOUT_SOURCE` | `E0207_LOCAL_VIEW_RETURN_ESCAPE` |
| `E0201_USE_AFTER_MOVE` | `E0201_USE_AFTER_OWN` |

§4.1 的表把错误的全名列在“现行”一栏。`E0204` 是效果授予违例，不是 `Unsafe` 专码；`raw` 一行的诊断机制应按效果推导来写。

**M2　§3.3.2 第 3 条推荐的可空盒拆法现状不通过。**

- `if (own p) is some(own q) { … }`（`p` 为 `own` 形参或局部 `val`，类型 `heap? Node`）实测报 `E0201_USE_AFTER_OWN`（“绑定 p 已移交，不能再 own”）。§5 `P7` 的现状栏写的是“`is some(own q)` 现状 ✅”。
- 规范的写法是 `if p_opt is some(own n)`（`core/02` §5 正例，被测绑定不加 `own`），实测 0 诊断。
- §3.2 矩阵“窄化期内 `heap? T`”一行的 ② 格写 `if p is some(own q)`，③ 格写 `if (own p) is some(own q)`，两格不一致。
- **要求：** 统一成规范的写法，`P7` 现状栏按实测改。

**M3　语义矩阵缺两个维度。**

1. **内层类型的形态。** 矩阵只讨论定长的具名 `T`。`heap dyn P` 是现行合法类型（`implicitStorageDeref` 对它有专门分支）。`*p`（`p: heap dyn P`）得到什么、能否传给 `d: dyn P` 形参、`*p = rhs` 在具体类型大小不同时怎么办，都没有规定。泛型 `fn f<T>(p: heap T)` 里的 `*p` 也没提。
2. **使用位置。** 六列之外还有：`match *p { … }`、`if *p is P(x)`、`for x in *p` 的被测位置（这三处正是 `core/02` §4.3 的借用绑定产生点，`UniqueMove` 载荷会产生锁定 `p` 的借用绑定，与 `Q1`“不引入局部借用”的关系要说清）；闭包捕获清单；`*e` 与 `?`、`??`、`catch`、`|>` 的组合；`*p == *q` 走 `@operator` 时的接收者借用。
- **要求：** 补成无空白格的表，或逐项写明“不支持，报哪个码”。

**M4　`arena` 三行与 `next/04` 现行条文对不上。**

- §3.2 矩阵下的说明写 `p.get()?` “直接产出……`borrow T` 卫兵”，并说 `*(p.get()?)` “完全闭合”。`next/04` §4.1 的表是：`x.get()` 得“借用绑定”（类型就是 `T`），平凡对象按值复制。对类型 `T` 写 `*`，按提案自己的 §4.2 是非法解引用。
- `arena('a) T` 的 ① 格写“调用期持有 `KR` 活跃读计数”。`next/04` §4.1 对带品牌且可证存活的访问写的是“直接访问，不插运行期指令”。两者是否矛盾需要对着 §4.2“可写借用持读计数”逐条核。
- `gc`、`arena`、`raw` 三类域今天都被 `E0109` 门禁，这几行的现状无法实测。
- **要求：** 改正 `get()` 的描述。建议把这三类域的行降为“方向性约定，随 `S2.3` / `S2.4` / `S4.1` 落卷前按当时条文复核”，本提案只对 `heap` 与 `borrow` 两类域给规范性规则。

**M5　`S-1`～`S-3` 没有登记到主线台账。**

三项缺陷与本提案是否通过无关，其中两项在零 `unsafe` 下可以打穿类型健全性或触发 `[UAF]`。现在只记录在一份候选提案里，提案搁置时它们会一起被搁置。应按 B.1 的补充实测（含 `val` 局部与窄化期两种变体）登记台账并单独派修。

#### Minor

- **m1　数量不可复现。** “全仓 1334 个 `.jn` / `.jni` 文件”：`git ls-files '*.jn' '*.jni'` 得 1549。统计口径没写。
- **m2　41 组探针没有存档。** 任务日志写“在独立临时目录运行”，提案没有复现件附录（`P-27` 有附录 A）。`v2` 应附探针清单或存放位置。
- **m3　其余引用错误。**
  - 卷首“按 `spec_change_sop.md` §2”：定级在 §1。
  - §1.3 “`ownership_checker.ts` 第 94 行”：第 94 行是 `E0214` 的修复建议，`E0216` 在第 96 行。
  - §3.3.2 “`next/03` §5.1 Shadow Frame 移动点清零不变量”：§5.1 是“类型与表示”，该卷没有“Shadow Frame”字样。
  - §6 第 7 条 `docs/tests/spec_coverage_matrix.md`：文件不存在。
  - §6 第 6 条“已证的 43 条公开定理”：43 是 `F1`（`Predicates.lean`）的定理数；`HandleBorrow.lean`、`ArenaBrand.lean` 是操作序列状态机，没有表达式语法，且 `F2` / `F3` 已裁定按分层结构重做。这一条触点要按 `formal` 线的现状重写。
- **m4　漏引最相关的现行条文。** `core/02` §3.5 的位置表已有“`heap` 解引用”和“`borrow(mut)` guard 解引用”两行（可写条件、活性类别都写了）。触点清单写的是“补 `*e` 行”，实际是改这两行并加上文法入口。
- **m5　续行规则的交互没写。** `next/00` §1.4 规则 2：未闭合的 `(…)`、`[…]` 内换行不结束语句。实参列表里上一行不以逗号结尾、下一行以 `*p` 开头时，会被解析成乘法。另外，独立成行的 `*b` 今天是 `E0105`，落地后变成合法的表达式语句；建议对无效果的 `*e` 表达式语句给诊断。
- **m6　示例本身的小问题。** §1.2 的示例标“零诊断通过”，照抄实测有 `E0311`（`val a = read_inner(p.inner)` 没写类型标注）。§5 的 `N2`、`N3` 等行同样有不带标注的 `val`。`N11` 的函数体用了 `?`，返回类型没有错误通道。

### B.3 对 §10 待裁定项的逐项评审意见

| 项 | 起草者建议 | 评审意见 |
| :-: | :-: | :--- |
| `Q1` | A | **同意 A。** 前提是 M3 第 2 条补完：`match *p` 等三处产生的借用绑定是现行受控入口，不算破例，但要写明。 |
| `Q2` | A | **同意 A。** `next/05` §4.1 已有同口径条文，属于补齐编译器，不是新规则。选项 B 的否决理由里“与 `next/05` §4.1 明文规定相冲突”成立。 |
| `Q3` | A | **有条件同意。** 五类域的方向可以定；规范性规则本轮只写 `heap` 与 `borrow`，其余三类按 M4 处理。选项 B 的否决理由要去掉 B1 的引文。 |
| `Q4` | A | **不反对 A。** 两个选项都可行，由用户定。 |
| `Q5` | A | **同意 A**，条件是 M3 第 1 条（`heap dyn P` 上的 `*p = rhs`）有结论。 |
| `Q6` | A | **建议与 `P-28` 解耦并立即修。** 三项缺陷按 M5 登记台账、单独派单，不等提案拍板，也不绑在提案的第一个提交里。 |
| `Q7` | A | **建议 B。** `S2.2-2` 已派发；A 级语言变更按 `spec_change_sop.md` 第 3 步要同批切换规范、文法、编译器和语料，适合独立切片，不宜插进进行中的切片。 |

### B.4 修订要求汇总

`v2` 至少处理 B1、B2、M1～M4；M5 由主线处理，不属于提案修订。修订后按 `spec_change_sop.md` 第 2 步附对账表，做定点复核。

---

## 附录 C：拍板结论

- **拍板日期：** 2026-11-13
- **拍板基线：** `P-28 v2`（正文 `648cdb48`，含[附录 A](#附录-a现状实测探针与复现件)、[附录 B](#附录-b评审意见v1)、[附录 D](#附录-dv2-修订对账表)、[附录 E](#附录-ev2-定点复核意见)；工作树基线 `develop` `a641e923`）
- **总结论：** `v2` 定点复核通过，用户对 [§10](#10-待裁定项一次列完含评审-b3-对齐建议) 的 `Q1`～`Q7` 及[附录 E.3](#e3-遗留项均为-minor) 提请一并裁定的 `R1`～`R3` 共 **10 项全部按推荐选项最终拍板**（`Q1`～`Q5` 取 `A`，`Q6`～`Q7` 取 `B`，`R1`～`R3` 取 `A`）。**`v2` 正文保持定点复核基线原文不动；正文与本附录不一致处（含 `R1`、`R2` 规则细化及 C.2 的 `R4` 四处引用勘误）一律以本附录为准，随落卷切片一并写入现行规范。**

### C.1 10 项最终裁定表（`Q1`～`Q7` + `R1`～`R3`）

| # | 事项 | 最终拍板结论 | 核心依据与锁定细则 |
| :-: | :--- | :--- | :--- |
| **`Q1`** | **一般右值位置 `val b: T = *e`（当 `T: UniqueMove` 时）** | **`A`（维持值类别铁律，报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）** | 不在一般 `val` 位置引入局部借用引用；`TrivialCopy` 按位复制、`SharedValue` 递增引用计数；`match *e` / `if *e is` / `guard *e is` / `for x in *e` 按 `core/02` §4.1–§4.3 既有受控借用入口处理。 |
| **`Q2`** | **`heap T` 绑定的写权限规则（收口 `S-3` / 台账 `D99`）** | **`A`（与 `borrow(mut) T` 统一，要求根绑定具写权限，否则报 `E0106`）** | 对齐 [`next/05`](../specs/next/05_handle_and_runtime_borrow.md) §4.1 既有同口径条文：仅局部 `var`、`mut` 形参、`own` 形参允许 `p.mut_m()`、`mut *p`、`*p = rhs`、`p.f = rhs`、`mut p.f`；默认只读形参 `p: heap T` 与局部 `val p: heap T` 一律报 `E0106_READONLY_PARAM_MUTATION`。补齐 `core/02` §2.5 第 3 条矩阵 `heap` 列的可变绑定前提，同步更新 `sema/run_tests.ts:157–172` 与 `runtime/exec_tests.ts:671–674` 两处旧内联测试（全仓 `1549` 个 `.jn`/`.jni` 文件 `0` 处受影响）。 |
| **`Q3`** | **`*expr` 的存储域范围界定** | **`A`（本轮规范性范围限 `heap` 与 `borrow`；远期三域作方向约定）** | 本轮规范性落卷严格限定于 `heap`（`heap T` 与窄化后 `heap? T`）和 `borrow`（`borrow T` 与 `borrow(mut) T`）；`arena('a)`、`gc`、`raw` 保留为 §3.6 方向性衔接约定，待 `S2.3` / `S2.4` / `S4.1` 各切片落卷前按当时有效条文复核，本轮不改 `next/03`、`next/04`、`next/06`。明确拒绝未窄化 `T?`、`handle` / `handle(own)`、`shared(mode)`、弱引用与 `heap dyn P`。 |
| **`Q4`** | **不可解引用类型写 `*expr` 的诊断码** | **`A`（复用 `E0345_TYPE_MISMATCH` + 按操作数定制中文修复提示）** | 零新增错误码；按 §4.2 对未窄化 `T?`、`handle` / `handle(own)`、`heap dyn P`、`shared(mode)`、弱引用及非指针类型分别给出精准引导文案。 |
| **`Q5`** | **左值 `LValue` 支持范围** | **`A`（支持递归 `LValue` 组合与 `*p op= v`）** | 支持 `*p = v`、`*p.next = v`、`*arr[i] = v`、`(*p).f = v`、`*h.get_mut()? = v` 及复合赋值 `*p op= v`，严格执行 `core/02` §3.1 第 7 条先写后析构协议；禁止 `drop *p`（语法层 `E0105`）与 `heap dyn P` 上的 `*d = v`（`E0345`）。 |
| **`Q6`** | **现行健全性缺陷 `S-1`～`S-3`（台账 `D97`～`D99`）修复安排** | **`B`（与 `P-28` 解耦，独立先行修复）** | `D97`（`S-1` 类型洞 `illtyped`）、`D98`（`S-2` 视图/窄化冻结漏检 `[UAF]`）、`D99`（`S-3` 只读绑定调 `mut self`）已登记 [R15 台账](../../../../tests/2026-11-06_r15_deferred_issues.md) 并派发 [`T-20261113-heap-box-soundness`](../../../../handoff/T-20261113-heap-box-soundness.md)；随 `Q2 = A` 拍板，第 1 批（`D97`、`D98`）与第 2 批（`D99`）可一并执行关闭。 |
| **`Q7`** | **`P-28` 本体落地排期** | **`B`（排入 `S2.2-2` 验收完成后的独立子切片 `S2.2b`）** | 不插入在途 `S2.2-2`；待 `S2.2-2` 准出后开独立切片 `S2.2b`，一次性同批切换现行规范、生成物、编译器、`jrt` 与测试语料。 |
| **`R1`** | **丢弃型纯 `*e` 语句（含语句位块尾 `*e`）的诊断码（修正正文 `E0105`）** | **`A`（在语义层报警告 `W0305_UNUSED_VALUE`，`@safe` 不消警）** | 采纳附录 E.3 `R1`：表达式是否处于丢弃位置依赖外层值/语句上下文（如语句位 `if c { *p1 } else { *p2 }` vs 初值位），属语义检查职责，不宜报语法错误码 `E0105`。兑现 [`next/00`](../specs/next/00_syntax_and_control_flow.md) §3.2 既有的“未使用的值”警告，在 `next/08` 登记 `W0305_UNUSED_VALUE`（若 `S2.2b` 落卷时 `W0305` 已被先合入切片占用则顺延取 `W03xx` 下一空号；与 `W0302`～`W0304` 同类，`@safe` 不消警），提示检查上一行是否因自动分号截断了二元乘法 `*` 或漏写了 `= rhs`。`drop *p` 仍由语法层 `DropStmt = "drop" , PostfixExpr` 报 `E0105`（§5 `N17` 落库时拆为 `drop *p` → `E0105` 与独立 `*p;` → `W0305_UNUSED_VALUE` 两条语料）。 |
| **`R2`** | **模式匹配被测位与既有“隐式脱壳”偶然放行的关系** | **`A`（内层枚举/结构体模式统一显式写 `*e`；外层壳自身模式不写 `*`）** | 采纳附录 E.3 `R2` 并与 `D64` ① 收口对齐：对 `p: heap Enum` 或 `g: borrow Enum` 匹配内层变体时，统一显式写 `match *p { ... }`、`if *p is W.Wrap(u)`、`guard *p is ...`；不写 `*` 直接写 `if p is W.Wrap(u)` 或 `match p { W.Wrap(u) -> ... }` 一律拒绝（关闭 [`decl_check.ts:5157`](../../../../../compiler/src/verify/decl_check.ts#L5157) 仅拦 `TypeName` 未拦 `TypeRef` 的偶然漏口，按被测类型报 `E0345` / `E0216` 并提示写 `*p`）。反之，匹配外层壳自身的现行语法——可空解包 `p_opt is some(q)` / `null`（被测类型为 `T?`）与特征对象向下转型 `dyn_p is Impl(v)`（[`next/01`](../specs/next/01_traits_and_generics.md) §2.3，被测类型为 `dyn P` / `heap dyn P`）——匹配的就是外层壳本身，保持不写 `*`。 |
| **`R3`** | **`heap fn(...) -> R` 上只读借出 `*p` 的范围确认** | **`A`（确认纳入本轮规范性范围）** | 对非空 `p: heap fn(...) -> R`（含窄化后 `heap? fn(...) -> R`）支持只读实参 `call_it(*p)`，向 `f: fn(...) -> R` 借出栈闭包视图（`Origin = PlaceRoot(p)`，受 `E0205` 非逃逸约束保护）；`mut *p` / `*p = rhs` 报 `E0106`，`own *p` 报 `E0211`，一般 `val` 绑定存储报 `E0205`。 |

### C.2 落地执行约束与附录 E.3 `R4` 引用勘误备忘

1. **两线并行推进边界：**
   - **缺陷修复线（立即执行）：** [`T-20261113-heap-box-soundness`](../../../../handoff/T-20261113-heap-box-soundness.md) 无需等待 `S2.2b`，直接按 `Q2 = A` 连同第 1 批（`D97`、`D98`）与第 2 批（`D99` + `core/02` §2.5 第 3 条表注 + 2 处内联 `.ts` 旧断言更新）一次闭环。
   - **特性落地线（`S2.2b`）：** 在 `S2.2-2` 验收通过后开工，严格按 §6 触点 1～7 及上表 `Q1`～`Q7`、`R1`～`R3` 原子切换现行规范卷、生成物（`grammar-sync`、`diag-sync`）、编译器、`jrt` 与测试语料。
2. **附录 E.3 `R4` 四处引用勘误（`v2` 正文不回改，`S2.2b` 写入正式规范卷时按此准确定位）：**
   - §3.2.2 第 3 行 `borrow fn` 现行被拒依据为 [`next/00`](../specs/next/00_syntax_and_control_flow.md) §1.7.1 构造器组合矩阵（报 `E0304`），非 `E0203`；
   - §3.3.1 `heap T` 绑定写权限的现行规范依据为 [`next/05`](../specs/next/05_handle_and_runtime_borrow.md) §4.1（及 `core/02` §2.1 默认只读形参总则），不引无关的 `core/02` §3.1 第 9 条（静态绑定只读）；
   - §3.2.3 第 5 行 `catch` 的优先级按 [`next/00`](../specs/next/00_syntax_and_control_flow.md) §1.5 表下说明位于第 13 级管道 `|>` 与第 14 级赋值之间（第 14 级本身为赋值运算符）；
   - §3.5 $\Omega_1$ 主柄析构撞存活卫兵的 `Deferred` 延迟析构状态定义于 [`next/05`](../specs/next/05_handle_and_runtime_borrow.md) §2.2（非 §3.2）。

---

## 附录 D：`v2` 修订对账表

作者 `antigravity`，2026-11-13。[附录 B](#附录-b评审意见v1) 原文逐字节未改；本表逐项记录附录 B 全部 `Blocker`、`Major`、`Minor` 及 `B.3` 意见的处理方式与 `v2` 落点。是否闭环由评审线定点复核裁定，本表不自下“复核通过”结论。

### D.1 `Blocker`、`Major`、`Minor` 逐项对账

| 编号 | 评审问题与要求摘要 | `v2` 处理方式 | `v2` 落点 |
| :--- | :--- | :--- | :--- |
| **`B1`** | 删除两处查无出处的引文（`next/04` §4.2 所谓“写槽位 `*p = v`”及 `next/08` 第 71 行所谓 `fix_recipe`），修正 `Q3` 选项 B 理由 | 全部采纳并删除两处错误引文及由此推导的论据；核实 `next/08` 第 64 行无 `fix_recipe` 列，改为准确引用 `ownership_checker.ts:96`（`FIX`）与 `:2431`（报文）原文，以及 `core/02` §3.5 既有两行位置定义 | §0 第 3 条；§1.3 第 1–2 条；§2.2 对比表末行；§4.1 表；§10 `Q3` |
| **`B2`** | §3.3.3 先析构旧值再写新值与 `core/02` §3.1 第 7 条（`C-01` 先写后析构）相反；同步重写 §3.5 $\Omega_3$ | 全部采纳。§3.3.3 改为严格引用 `core/02` §3.1 第 7 条四步协议（① 求右值 → ①′ 左值定位与写侧临时卫兵 → ② 旧值按位移入 `__old` 并写入新值 → ③ 释放写卫兵并 `drop(own __old)`），补齐自定义 `@operator` 复合赋值三步协议；重写 §3.5 $\Omega_3$ 与 §5 `P5`、`P11` | §0；§3.3.3；§3.5 $\Omega_3$；§5 `P5`、`P11`；§6 触点 5 |
| **`M1`** | 四个诊断码全名不符（`E0216`、`E0204`、`E0207`、`E0201`）；`E0204` 应按效果授予违例机制写 | 全部修正为 `next/08` 现行全名：`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`、`E0204_EFFECT_GRANT_VIOLATION`、`E0207_LOCAL_VIEW_RETURN_ESCAPE`、`E0201_USE_AFTER_OWN`；`raw` 解引用改为向效果推导集注入可被 `mask [Unsafe]` 消解的 `Unsafe` 效果标签、未消解且未授予时报 `E0204` | 全文（§0、§1.3、§3.3.2、§3.4、§3.5 $\Omega_1$/$\Omega_4$、§3.6 第 3 条、§4.1、§5） |
| **`M2`** | `if (own p) is some(own q)` 现状报 `E0201`；统一为规范写法 `if p_opt is some(own q)` 并按实测改 `P7` | 全部采纳并实测存档（`cases/11a` 零诊断 vs `11b` 报 `E0201_USE_AFTER_OWN`）；统一 §3.2.1、§3.3.2 第 3 条与 §5 `P7` 为 `if p_opt is some(own q) { return sink_node(own *q) }` | §3.2.1 `heap? T` 行；§3.3.2 第 3 条；§5 `P7`；附录 A `11a`/`11b` |
| **`M3`** | 补齐两个缺失维度：(1) 内层类型形态（`heap dyn P`、泛型 `T`、`heap fn` 等）；(2) 其余语法位置（`match *p`/`if *p is`/`for x in *p` 与 `Q1` 关系、闭包捕获、`?`/`??`/`catch`/`\|>`、`@operator`） | 全部采纳并实测（`cases/12a`～`14b`），新增无空白格的 **§3.2.2 内层类型形态矩阵**（明确禁止无静态大小的 `heap dyn P` 写 `*p`、支持 `heap fn` 只读借出栈闭包视图 `*p`、明确泛型 `T` 保守规则）与 **§3.2.3 全语法使用位置补充矩阵**（阐明 `match`/`if is`/`for` 属 `core/02` §4.3 既有受控借用入口，与 `Q1` 不冲突；逐项规定捕获清单、后缀组合、算符与块尾值），§5 同步补入 `P13`～`P16`、`N15` | §3.2.2；§3.2.3；§4.2；§5 `P13`～`P16`、`N15`；§10 `Q1`、`Q5` |
| **`M4`** | `arena` 的 `x.get()` 产出借用绑定 `T` 而非 `borrow T`，品牌直接读访问不插 `KR` 指令；建议本轮只对 `heap` 与 `borrow` 给规范性规则，其余三类降为方向性约定 | 全部采纳。卷首、§3、§6 将规范性范围严格限定于 **`heap` 与 `borrow`**（拍板批次不改 `next/03`、`next/04`、`next/06`）；`arena`/`gc`/`raw` 移入 **§3.6 方向性衔接约定**，并更正两处 `next/04` 偏差：明确无品牌 `x.get()?` 直接产出类型 `T` 的借用绑定（禁写 `*(x.get()?)`），且带品牌直接读访问零 `KR` 指令、仅 `arena(mut, 'a) T` 的 `bar(mut *p)` 持 `KR` 读计数 | 卷首范围声明；§3.2.1；§3.6；§5（移除 `vnext` 行）；§6 触点 1；§10 `Q3` |
| **`M5`** | `S-1`～`S-3` 含局部 `val` 与窄化冻结期变体，应登记主线台账并单独派修 | 在 §1.4 补入评审 B.1 复现的 `S-2` ②（窄化冻结期 `mut self`）与 `S-3` ②（局部 `val` 上 `mut self`）及相应探针 `05a`/`05b`/`06a`/`06b`；§7 与 §10 `Q6` 改为推荐与 `P-28` 解耦，提请主线立即登记 `R15` 台账并单独派单修复 | §0；§1.4；§7 第 1 条；§9 第 5 条；§10 `Q6` |
| **`m1`** | 交代 `1334` vs `1549` 统计口径 | 采纳。在 §1.4 写明精确可复现口径：`git ls-files '*.jn' '*.jni'` 全仓共 `1549` 个文件（其中 `compiler/tests` `1134` + `library` `150` + `benchmarks` `50` = `1334`，`docs/tests` `215`），`val ... = new heap` 均 `19` 处且 `0` 处调 `mut self`；另补扫 `compiler/tests/**/*.ts` 内联测试串，精确列出受 `S-3` 影响的 2 处旧断言（`sema/run_tests.ts:157–172`、`runtime/exec_tests.ts:671–674`） | §1.4；§7 第 1 条；§10 `Q2` |
| **`m2`** | 存档现状探针并补附录 A | 采纳。新建 [`docs/tests/2026-11-13_explicit_deref_probes/`](../../../../tests/2026-11-13_explicit_deref_probes/README.md)（`21` 个 `.jn` 探针 + `run_probes.ts` + `results_current.txt`）并增补[附录 A](#附录-a现状实测探针与复现件) | 附录 A；`docs/tests/2026-11-13_explicit_deref_probes/` |
| **`m3`** | 修正 5 处错误引用（`spec_change_sop.md` §1、`ownership_checker.ts:96`、删 `Shadow Frame`、删不存在的 `spec_coverage_matrix.md`、按 `formal` 现状重写触点 6） | 5 处全部更正：卷首改引 `spec_change_sop.md` §1；§1.3/§4.1 改引 `ownership_checker.ts:96`；§3.3.2 删除无出处的 `Shadow Frame` 表述；§6 触点 7 改为 `compiler/tests/parser/coverage_table.ts` 与 `tests/regression_catalog.md`；§6 触点 6 区分 `F1`（`Predicates.lean` 43 定理零影响）与 `F2`/`F3`（状态机待分层重做，无表面表达式语法） | 卷首；§1.3；§3.3.2；§6 触点 6、7 |
| **`m4`** | 补引 `core/02` §3.5 已有的“`heap` 解引用”和“`borrow(mut)` guard 解引用”两行 | 采纳。在卷首、§1.3 第 2 条、§3.4 第 1 条与 §6 触点 1 明确引用并改为修订这两行既有定义 | 卷首；§1.3 第 2 条；§3.4 第 1 条；§6 触点 1 |
| **`m5`** | 补充 `next/00` §1.4 续行规则交互，并对无效果的 `*e` 独立表达式语句给诊断 | 采纳。在 §3.1 第 4 条与 §3.2.3 第 7 行写明括号内漏逗号换行按乘法解析的规则，并规定丢弃型 `ExprStmt` 顶层写 `*e` 静态报 `E0105`（值位置无分号 `Block.tail` 正常求值），补入 §5 `N17` 与 §6 触点 1、4 | §0；§3.1 第 4 条；§3.2.3 第 7 行；§4.2；§5 `N17`；§6 触点 1、4 |
| **`m6`** | 修正 §1.2 与 §5 示例缺失显式类型标注（`E0311`）及 `N11` 缺失错误通道声明 | 全部采纳。§1.2 完整示例经 [`07a_subfields_penetrate_ok.jn`](../../../../tests/2026-11-13_explicit_deref_probes/cases/07a_subfields_penetrate_ok.jn) 实跑 `jenny check` 零诊断通过；§5 全部 `val`/`var` 补齐显式类型标注，`N11` 补齐 `-> str ! HandleError` | §1.2；§5 |

### D.2 评审 `B.3`（§10 待裁定项意见）对账

| 项 | 评审 `B.3` 意见 | `v2` 处理结果 |
| :-: | :--- | :--- |
| `Q1`～`Q5` | 同意 `Q1=A`、`Q2=A`、`Q5=A`（前提 M3 补完）；有条件同意 `Q3=A`（本轮规范性只写 `heap` 与 `borrow`）；不反对 `Q4=A` | 前提条件已在 §3.2.2、§3.2.3、§3.6 全部补齐；`Q3` 选项 A 已收紧为本轮规范性仅含 `heap` 与 `borrow` |
| `Q6` | 建议与 `P-28` 解耦并立即登记台账单独派修 | 采纳，§7 第 1 条与 §10 `Q6` 推荐项改为 **B（解耦先行修复）** |
| `Q7` | 建议 **B**（`S2.2-2` 已派发，A 级变更宜作独立切片 `S2.2b`） | 采纳，§7 第 2 条与 §10 `Q7` 推荐项改为 **B（独立子切片 `S2.2b`）** |

---

## 附录 E：`v2` 定点复核意见

- **复核方：** `claude-acceptance`（2026-11-13）
- **复核对象：** `648cdb48`（`v2` 正文、探针包、总表）、`76e3a297`（修订任务日志）
- **结论：** **定点复核通过，`v2` 文本可以进入用户拍板。** 附录 B 的 2 项 Blocker、M1～M4 与 6 项 Minor 全部闭环；M5 属主线事务，仍待用户安排。另有 4 项 Minor 遗留（E.3），其中 `R1`、`R2` 建议随 §10 一并裁定。
- 复核通过只说明文本可以合入，不代表实现完成（`spec_change_sop.md` 第 2 步第 3 条）。

### E.1 原文完整性与独立复测

| 项目 | 结果 |
| :--- | :--- |
| 附录 B 原文 | 与 `aad06855` 逐行比对一致（仅其后多一条分隔线） |
| 存档探针 `run_probes.ts` 重跑（21 个用例） | 与 `results_current.txt` 一致，只有表头的提交号不同（脚本取当前 `HEAD`）。重跑改写了存档文件的表头，已恢复为提交态 |
| 正文（不含附录 B、D）检索四个错误码名、“写槽位”、“禁止隐式拆盒”、`Shadow Frame`、`spec_coverage_matrix` | 无命中 |
| `grammar-check` | 退出码 0 |
| 文件数口径 | `compiler/tests` 1134、`library` 150、`benchmarks` 50，合计 1334；`docs/tests` 在 `aad06855` 为 215（现含 21 个新探针为 236） |
| 产生式总数 | `GRAMMAR_CHECKLIST.md` 记 142 |

评审方另跑的探针：

| 断言（`v2` 新增） | 实测 |
| :--- | :--- |
| 无约束 `fn f<T>(p: heap T)` 现状报 `E0203` | 属实 |
| `if p is Impl(own v)`（`p: heap dyn P`）现状可用 | 0 诊断 |
| `sema/run_tests.ts` 有用例断言“`heap T` 上的 `mut self` 不要求壳是 `var`” | 属实（第 156 行起），`exec_tests.ts:671` 起的 `val d: heap dyn Bump … d.bump()` 也属实 |

### E.2 附录 B 各项闭环核对

| 编号 | 核对 | 结论 |
| :--- | :--- | :-: |
| `B1` | §1.3、§2.2、§4.1、§10 `Q3` 已不含两处引文；改引的 `ownership_checker.ts:96`、`:2431` 原文与文件一致 | 闭环 |
| `B2` | §3.3.3 的 ①、①′、②、③ 与 `core/02` §3.1 第 7 条一致（先写入、释放写侧守卫、最后析构 `__old`）；§3.5 $\Omega_3$ 同步改写 | 闭环 |
| `M1` | 四个全名已改；`raw` 的诊断按效果推导写 | 闭环 |
| `M2` | 统一为 `if p_opt is some(own q)`；`11a` 0 诊断、`11b` 报 `E0201`，与实测一致 | 闭环 |
| `M3` | §3.2.2、§3.2.3 无空白格；`heap dyn P` 明确不支持 `*`。新增内容里有两处需要补充，见 E.3 的 `R1`、`R2` | 闭环 |
| `M4` | 规范性范围收到 `heap` 与 `borrow`；§3.6 对 `get()` 与 `KR` 的描述与 `next/04` §4.1～§4.2 一致 | 闭环 |
| `M5` | 提案侧已改为建议解耦；台账登记与派修不属于提案修订 | 待主线 |
| `m1`～`m6` | 逐项核对落点，均已处理；`07a` 实跑 0 诊断 | 闭环 |

### E.3 遗留项（均为 Minor）

- **`R1`　丢弃型 `*e` 语句报 `E0105` 的界定不是纯语法的。** §3.1 第 4 条规定“丢弃型 `ExprStmt` 顶层写 `*e` 报 `E0105`”，值位置的块尾除外。`next/00` §3.2 的块尾表达式是否处在值位置取决于外层上下文（同一个 `if c { *p1 } else { *p2 }` 作语句时是丢弃，作初值时是取值），解析器单看这一行分不出来；§6 触点 4 也把这项检查放在了 `decl_check`。语义阶段的检查报“词法 / 语法错误”码不合适。`next/00` §3.2 已有“未使用的值”警告。这是 `v2` 新增的语言规则，§10 没有列为待裁定。**建议：** 改为复用“未使用的值”警告，或给一个语义码；由用户定。
- **`R2`　没有交代与现有“被测位置自动脱壳”的关系。** 实测 `if p is W.Wrap(u)`（`p: heap W`，`W` 为枚举）现状 0 诊断且运行通过；`match p { … }` 现状报 `E0337`（“`heap` 值域不可枚举，需要通配”）。§3.2.3 第 1 行只规定了 `match *p` / `if *p is` 的行为，没说落地后 `if p is Pat` 这种不写 `*` 的写法是保留、还是改成必须写 `*`。**建议：** 在 §3.2.3 补一句并列入裁定。
- **`R3`　`heap fn` 上支持 `*p` 是 `v2` 新增的设计内容。** 附录 B 只要求交代 `heap dyn P` 等内层形态怎么处理；`v2` 选择了支持 `call_it(*p)`（§3.2.2 第 3 行）。这个选择合理，但 §10 的 `Q3`、`Q5` 文字没有提到它，拍板时请留意它在范围内。
- **`R4`　四处引用小错。**
  - §3.2.2 第 3 行“`borrow fn` 因 `IsView(fn)` 现行报 `E0203`”：`next/00` §1.7.1 矩阵该格是 `E0304`。
  - §3.3.1“与 `core/02` §3.1 第 9 条……完全一致”：第 9 条是静态绑定只读，与 `heap` 写权限无关；依据只有 `next/05` §4.1。
  - §3.2.3 第 5 行“`catch`（14 级）”：第 14 级是赋值，`catch` 介于第 13 级与赋值之间（`next/00` §1.5 表下说明）。
  - §3.5 $\Omega_1$“`next/05` §3.2 `Deferred` 延迟析构”：§3.2 是“确定性与可追踪”，`Deferred` 状态不在该节定义。

### E.4 对 §10 的复核意见

`Q1`～`Q7` 的推荐项与附录 B.3 的意见已一致，无新增异议。补充一点供裁定 `Q2` 时参考：现有测试明确断言了“`heap T` 上的 `mut self` 不要求壳是 `var`”，所以选 A 是推翻一条被测试固定的既有行为，不只是补漏检；规范依据是 `next/05` §4.1 的同口径条文，`core/02` §2.5 第 3 条矩阵没写这个前提。

### E.5 落地时的提醒

1. `R1`、`R2` 若未在拍板时裁定，落卷切片开工前要先定。
2. `S-1`～`S-3` 的修复会改动两处旧测试（`sema/run_tests.ts`、`runtime/exec_tests.ts`），与 `Q2` 的裁定绑定：`Q2` 未定之前只能先修 `S-1`、`S-2`。
3. §3.6 三类域的约定在各自切片落卷前按当时条文重新复核，不以本提案为准。
