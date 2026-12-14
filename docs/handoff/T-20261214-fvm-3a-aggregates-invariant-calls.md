# 任务交接单：`T-20261214-fvm-3a-aggregates-invariant-calls`（`FVM-3a`）

- **任务 ID**：`T-20261214-fvm-3a-aggregates-invariant-calls`
- **所属批次**：`B-20261214-fvm-3a`（形式化验证 MVP 线第 3 刀，与 `B-20261214-p23b-p39-2` 物理 0 文件重叠并行）
- **优先级**：P1（Phase 1 MVP 穿插线关键一环，为 `FVM-3b` 视图别名与 `std.slice.ops` 实证铺路）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **权威上位依据**：
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1`，§3.2、§3.3、§3.5、§4.1、§5.1、§6.2、§6.3 `FVM-3a`、§7 `S3`/`S6`/`S8`、§8 `MVP-Q1`～`Q10` 整案拍板）
  - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`P-41 v2.1` 整案拍板）
  - 前序验收报告：[`docs/tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md`](../tests/2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md)
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

在 `FVM-2` 已验收合入的标量与控制流 SMT 验证核之上，按 `formal_verifier_mvp_design.md v2.1` §3.5 / §6.3 落地 **`FVM-3a`**：打通聚合体 ADT、`char` 标量值域、`struct invariant` 精确假设与检验边界、模块化函数调用摘要、私有非递归无契约助手有界内联、三档跨档组合 TCB 账本（`--tcb-report`）与调用图 SCC 互递归检测。

### 严格文件边界红线（与并行批 `B-20261214-p23b-p39-2` 物理 0 重叠）
- **仅允许新增/修改**：
  - `compiler/src/fv/**`（验证核内部模块；严守 `E43` 第 9 条导入白名单与 `E37` 零模块级可变状态，且单文件体积控制在清晰模块分层内，必要时按职责拆出子模块如 `adt.ts` / `call_graph.ts` / `tcb.ts` 等）；
  - `compiler/tests/fv/**`（双层测试套件：纯 Node 单元与 SMT-LIB2 快照 + 真实 Z3 健全性套件）。
- **严禁触碰**：
  - `compiler/src/syntax/**`、`compiler/src/verify/**`、`compiler/src/sema/**`、`compiler/src/backend/**`、`compiler/src/jenny_cli.ts`（`jenny_cli.ts` 已将 `verify` 全部参数透传至 `compiler/src/fv/index.ts#runVerifyCli`）；
  - `compiler/tools/regress.ts`（`E51`/`E52` 接入留待 `FVM-4`）；
  - `docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**`。
- **关于 `D474` 遮蔽失败关闭防线**：虽然 `D474` 已拍板按签名层形参解析 `ensures`，但 `jrt`/C99 尚未改动，**本单必须继续保留 `vir_lower.ts` 中返回点形参被遮蔽时的 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭防线**，绝不提前放宽。

---

## 2. 本单必须交付的核心内容

### 2.1 聚合体 ADT（`struct` / `enum` / `T?` / 元组）与 `char` Unicode 标量值域

1. **SMT-LIB2 `declare-datatypes` 聚合体建模（`Int` 与 `BitVec` 双档一致）**：
   - 支持纯值 `struct`（含泛型实例化后无视图/无域引用的具体结构体）、`enum`（无载荷/元组载荷/记录载荷）、可空 `T?`（`None`/`Some(v)`）、元组 `(T0, T1, ...)` 的无循环 ADT 编码（含嵌套聚合体；若遇到递归 ADT、含 `heap`/`gc`/`arena`/`handle`/`raw`/切片/视图/`String`/`Vec` 字段的结构体，当前阶段失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`）；
   - 支持聚合体构造表达式、字段读 `s.f`、字段写 `s.f = v` 与嵌套字段写 `s.a.b = v`（纯函数式构造器重建，写后立即可见且不误改其他字段）、元组下标 `.p0`/`.p1`、解构绑定 `val (a, b) = p` / `val S { x, y } = s`、聚合体结构相等 `==`/`!=`；
   - 支持 `match`（含通配符 `_`、字面量、变体/载荷解构、守卫 `if g`）、`if x is Pat(v)`、`guard x is Pat(v) else { ... }`、`&&` 左侧 `x is Pat(v)` 向右侧传递绑定、以及 `??` 空合并（仍保持 `??` 右侧含 `return`/`break`/`continue` 失败关闭 `MVP-Q7`）；
   - 当被验证函数切入 `BitVec` 档时，聚合体字段里的整型分量按精确位宽 `(_ BitVec W)` 生成对应数据类型声明，绝不混用 `Int` 与 `BitVec`。
2. **`char` Unicode 标量值域与 Havoc 重注入（闭环 `S6`）**：
   - `char` 建模为带 Unicode 标量值域约束的整数/位向量：`(0 <= c && c <= 0xD7FF) || (0xE000 <= c && c <= 0x10FFFF)`；
   - 参数入口、`havoc` 后（`loop_cut.ts`）、以及从 `struct`/`enum`/`T?`/元组字段解构读出时，同步注入 `char` 与嵌套整数字段的类型范围约束（确保既不因无约束产生非法代理项反例，也不遗漏边界检验）；支持 `c.as<u32>()` 等纯标量 `char` 操作与 `char` 比较。

### 2.2 `struct invariant` 精确假设与检验边界（闭环 `MB2` / `S8` / `x13` / `x16`）

严格遵循 `formal_verifier_mvp_design.md v2.1` §3.5 #3 与 `R05 §2.2`：
1. **全字段私有硬检查（`x16` 封堵）**：任何标 `@verify` 的 `struct`（或携带 `invariant` 且参与验证的 `struct`），只要存在任意 `pub` 字段，Phase 1 一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（防止外部代码直接写坏不变式）；
2. **入口假设精确界定（`x13` 封堵）**：
   - **仅在 `pub fn`（含 `pub` 固有 `impl` 方法）入口**，对每个 `S` 型（及嵌套含 `S` 的值类型）输入参数（含 `self`/`mut self`/`own self` 与普通参数）自动注入 `assume(S.invariant)`；
   - **私有函数与私有方法入口绝不自动假设 `S.invariant`**（如需前置条件须显式写 `requires`；彻底根治 `pub fn` 中途临时打破不变式再调私有 `width(self)` 时发生循环论证的 Soundness 漏洞！）；
3. **全出口与模块内 `pub` 调用点检验**：
   - 每个 `S { ... }` 构造位点发射 `Goal(kind: "struct_invariant", ...)`；
   - 每个 `pub fn` 出口对**全部 `S` 型输出**（`mut self`、非接收者 `mut s: S`、返回值 `-> S`、`own self -> S`、及包含 `S` 的返回元组/`T?`）发射 `Goal(kind: "struct_invariant", ...)`；
   - 在模块内调用同类型或本模块其他 `pub fn` 时，于调用点对传入的 `S` 型实参发射 `Goal(kind: "struct_invariant", ...)`（防止在自身临时打破不变式期间调同模块 `pub fn` 蹭其入口 `assume(S.invariant)`！）。

### 2.3 模块化调用摘要、私有助手有界内联、SCC 互递归与 `--tcb-report`（闭环 `MM4` / `MM10` / `S3`）

1. **模块化函数调用摘要（含 `mut` 实参写回与 `S3` 循环写入集）**：
   - 支持同模块内自由函数与固有 `impl` 方法调用（含默认只读、多个 `mut` 实参、`mut self`、`own` 实参）；
   - 调用方按被调方签名检查 `requires`（发射 `Goal(kind: "call_requires", ...)`）、对所有 `mut` 实参（含 `mut self`）执行 `havoc`（重注入类型范围）并注入 `assume(callee.ensures)`（其中 `old(...)` 绑定至调用前实参快照，新值绑定至 `havoc` 后符号）；
   - 若调用方与被调方编码档位不同（例如调用方切 `BitVec` 档而被调方为 `Int` 档），被调方契约以 Core AST 保留并按调用方当前编码档位重新翻译（§5.1 #2）；
   - **`loop_cut.ts` `S3` 闭环**：循环体中任何带 `mut` 实参或 `mut self` 的函数调用，必须将该实参根变量（含字段路径根）纳入 `Modifies(body)` 写入集，彻底封堵“循环内经 `mut` 辅助函数改变量但外层 `invariant` 假定其不变”的假通过漏洞；
   - 若被调方为带 `@trusted` 的函数、或目标为未在当前模块内可见契约/泛型 Trait 方法（无法静态唯一解析），按跨档组合铁律处理（未证后置记入 TCB，或 `"full"` 档未证停机拒绝/记账）。
2. **私有非递归无契约助手有界内联（`MM10` / `MVP-Q8`）**：
   - 对于**同模块私有、非递归且未声明 `requires`/`ensures`（且未标 `@trusted`）**的辅助函数，调用点默认执行**有界内联**（默认最大内联深度 `MAX_INLINE_DEPTH = 4`），并将内联展开记录（调用链、深度）写入 `VerificationReport`；
   - 超过深度上限或命中递归时，失败关闭报 `FV_UNSUPPORTED_CONSTRUCT` 并提示补写契约或标 `@verify`。
3. **调用图 SCC 互递归检测**：
   - 基于解析后的模块函数调用图运行 Tarjan SCC：自递归须带有效 `decreases` 且按严格递减检验（已有 `FVM-2` 路径）；任意**互递归 SCC（`|SCC| >= 2`）**在 Phase 1 失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（绝不漏检停机）。
4. **三档跨档组合铁律与 `--tcb-report` CLI 输出（`MM4` / `P41-Q10`）**：
   - 验证模块内多个函数时，按各函数声明的 `@verify("panic_free" | "contracts" | "full")`（或 `--level` 覆盖）分别求解并维护每函数验证状态；
   - 组合铁律：
     - 调用方 `assume(g.ensures)` 仅当 `g` 在本次运行中以 ≥ `"contracts"` 档证毕且非 `@trusted` 时免记 TCB；若 `g` 仅验 `"panic_free"`、未验证、外部声明或 `@trusted`，必须显式记入 TCB 条目 `unverified_ensures`（含被调函数名与调用点位置）；
     - `"full"` 档下若被调方停机未证（如仅验 `"contracts"`/`"panic_free"` 或 `@trusted`），显式记入 TCB 条目 `assumes_termination`（泛型 Trait 约束动态方法调用在 `"full"` 档失败关闭或记账，第 0 步明确精确边界并对齐 `P-41` §4.2）；
   - 实现 `jenny verify --tcb-report` 文本审计表与 `--json` `VerificationReport` 里的完整 `tcb` 字段（汇总函数级/语句级 `@trusted`、`unverified_ensures`、`assumes_termination` 与有界内联记录）。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md` 并回答以下具体问题：
1. **现状盘点与模块拆分计划**：核查现有 `compiler/src/fv/` 9 个文件（特别是 `vir_lower.ts` 已达 77 KB）的结构，给出 `FVM-3a` 的清晰模块拆解方案（如拆出 ADT 编码、调用图/SCC/有界内联、TCB 账本与 `struct invariant` 助手），保证 100% 遵守 `E43` 第 9 条无环 DAG 与 `E37` 零模块级可变状态；
2. **`CoreModuleFile` 聚合体与 `invariant` AST 形态核查**：实测核对 `check_file.ts#prepareCheckedCoreProgram` 输出的 `StructDecl`（含 `invariants` 与字段 `vis`）、`EnumDecl`、`MatchExpr`、`IsExpr`、`ConstructExpr`、`MemberExpr`、配对 `.jni`/`.jn` 合并后 `StructDecl.invariants` 的精确挂载位置；
3. **跨函数调用与 `BitVec` 契约重译设计**：说明多函数调用顺序（先验被调方或 SCC 拓扑序）、`old(expr)` 在 `mut` 实参和聚合体字段上的快照规则、以及调用方 `BitVec` 档重译被调方 `requires`/`ensures` AST 的精确机制；
4. **`--tcb-report` 与 `--json` Schema 兼容核对**：确认 `types.ts` 中 `VerificationReport` 向后兼容 `FVM-2` 既有单测与 JSON 结构，补全 TCB 项与内联记录字段。

---

## 4. 验收标准与门禁要求

1. **定向回归与守卫（本单仅改 `compiler/src/fv/**` 与 `compiler/tests/fv/**`，按批次 `regress_only` 定向验证；若误改其外文件自动失败关闭回退全量）**：
   - `node compiler/tools/regress.ts --only E8,E19,E37,E38,E43` 全绿（覆盖 `E8` CLI 懒加载冒烟、`E19` TypeScript `strict` + `erasableSyntaxOnly`、`E37` 零模块状态、`E38` `jenny check` 耗时零退化、`E43` 第 9 条导入守卫）；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **`compiler/tests/fv/` 双层测试套件全绿（严格对齐 `MC4` `FVM-3a` 标尺）**：
   - **纯 Node 单元与 SMT-LIB2 快照测试**（无 Z3 亦可恒跑）：覆盖 `struct`/`enum`/`T?`/元组 `declare-datatypes` 黄金快照（含 `Int` 与 `BitVec` 双档）、`char` 范围公式、SCC 互递归检测、有界内联深度超限失败关闭、`--tcb-report` 文本与 JSON 输出；
   - **真实 Z3 实跑健全性套件**（本单实施与验收须在有 Z3 环境实跑全绿）：
     - **正例证毕**：带 `invariant` 的纯值全私有 `struct`（如 `Duration` / `BoundedCounter` 构造、`pub fn` 读改、返回值与 `mut self` 出口维护不变式）、`enum` + `match` 穷尽分支、`T?` + `if is` / `guard is` / `??`、元组解构与 `.pN`、`char` 边界操作、同模块 `pub` 契约调用、私有非递归无契约助手有界内联（含深度 1～4）、三档 `panic_free`/`contracts`/`full` 组合与 `--tcb-report`；
     - **强制变异负例 `sat` / 拒绝锁**：
       - **`S3` `mut` 辅助函数变体**：循环体内调用 `mut` 辅助函数修改变量，外层 `invariant` 假定该变量不变 $\to$ 必出 `sat` 反例；
       - **`S8` `struct invariant` 守卫（`x13` & `x16`）**：① `x13`：`pub fn` 临时写坏不变式后调用私有方法，私有方法内不得凭自动假设证成不变式（必证伪）；② `x16`：含 `pub` 字段的 `@verify struct` 必失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（退出码 `1`）；③ 模块内 `pub fn` 临时打破不变式时调另一 `pub fn` 必在调用点证伪 `struct_invariant`；④ 构造位点与 `pub fn` 出口（`mut self`、非接收者 `mut s: S`、返回值）破坏不变式必出 `sat` 反例；
       - **`S6` `char` 标量域**：验证代理项区间 `0xD800..0xDFFF` 不可达且循环 Havoc 后 `char` 仍保合法标量域；
       - **跨档 TCB 与互递归**：`full` 调 `contracts`/`panic_free`/`@trusted` 精确产出 `unverified_ensures` / `assumes_termination` TCB 项；互递归 SCC 必报 `FV_UNSUPPORTED_CONSTRUCT`；深度 `> 4` 的私有助手内联必报 `FV_UNSUPPORTED_CONSTRUCT`；
       - **保留全部 `FVM-2` 既有锁**（含 `D474` 遮蔽失败关闭与 `@trusted` 副作用拦截）；
     - 执行撤回变异自证（至少包含：撤回 `x13` 私有方法不假设不变式、撤回 `x16` `pub` 字段检查、撤回 `S3` `mut` 调用入 `Modifies`、撤回 SCC 互递归检测、撤回模块内 `pub` 调用点不变式检验），均须被套件立刻击杀！
   - *(本批 fuzz 种子区间见 `docs/orchestrator/batches/B-20261214-fvm-3a/fuzz_seeds.json`：`[382505000, 382506000]`。)*
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md` 逐项标明“根本解决 / 临时补丁”，如实记录 Z3 版本、双层套件数、求解耗时及撤回变异结果；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-13）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补充 1：有效契约单一真值源，必改】call_graph.ts / vir_call.ts 取被调方和验证目标的 requires/ensures 时，必须复用 sema/type_subst.ts#resolveEffectiveFnContracts（合并 .jni 蓝图契约、.jn 契约，以及按 R03 前置逆变/后置协变继承的 trait 方法契约并重绑定形参，E43 9a 允许导入 sema/**）；.jni/.jn 函数配对优先复用 lookupFnBlueprintDecl / blueprintContractKey，不另建按名配对表。内联资格第 ⑤ 条“无 requires/ensures”按有效契约判断。`impl Trait for T`（implDecl.forType !== null）的方法一律不内联，走模块化摘要（调用方对有效 requires 发 callee_requires，assume 有效 ensures 并按 calleeOutcomes 记 TCB），或在 trait 声明了契约时失败关闭；作为验证目标时，入口假设 / 出口检验也用有效契约。补 Z3 锁：trait 方法声明 `requires x > 0`，impl 不写契约，调用方传 0，必须证伪 callee_requires 或失败关闭，不能静默证毕。
- 【补充 2：内联超限提示要真实可用】设计 §3.5 #2 和交接单都写“超深或递归时要求补契约或标 @verify”。实施时要让“标 @verify”真的能解决问题：推荐把显式标了 @verify 的私有助手排除出内联，改走模块化摘要（作为独立目标验证，调用方按 calleeOutcomes 记 TCB）。如果不这么做，就从报错提示里删掉“或标 @verify”。二选一，在日志里写明，并补一个对应用例。
- 【补充 3：panic_free 调用方的组合健全性】panic_free 档不发调用点 struct_invariant 目标（P-41 §3.1.1 把它归在 contracts 档）。但同模块 pub 被调方的 ensures 和输出不变式，是在“入口假设 S.invariant”的前提下证出来的。所以 panic_free 调用方在没有检查调用点不变式的情况下 assume 这类被调方的 ensures 或输出 S.invariant 时，即使被调方已按 contracts 档证毕，也要记 TCB（unverified_ensures，理由写明调用点不变式未检），或者干脆不做这条 assume。不得为此在 panic_free 档新增目标。
- 【确认项 1 答复】同意：设计 §3.5 #3 第 4 条写的是“要求全部字段私有”，pkg 字段不算私有（R05 §1.1 FV-4：同包其他模块可以直接写），所以 pub 和 pkg 字段都失败关闭，包括 .jni 写了修饰符、.jn 省略的配对情形。放行。
- 【确认项 2 答复（带补充）】同意先做 x16 检查，再自动纳入 impl S 的 pub 方法和 pub 关联函数。但 P-41 §3.1 要求 @verify StructDecl 的“构造点、全部 pub 方法出口与模块内 pub 调用点”都静态证毕，设计 §3.5 #3 第 3 条也覆盖“每个 pub fn 出口的全部 S 型输出”。因此本模块内凡是构造 S、以 pub fn 出口输出含 S 值（包括 pub 自由函数），或在模块内以含 S 的实参调用 pub fn 的函数，都必须纳入同档验证；做不到时（不支持的构造、被 --fn 过滤等），该 struct 的报告结论不得写成已证毕，要在报告里点名列出。补 Z3 锁：同模块里一个没标 @verify 的 pub 自由函数构造出不满足不变式的 S，@verify struct 的整体结论不得是 verified。
- 【确认项 3、4 答复】确认项 3 同意：panic_free 档既不发 struct_invariant 目标，也不自动 assume 不变式（另见补充 3）。确认项 4 同意：trait_method、fns、间接调用，以及 opCall 或 BinaryExpr 上 callee.kind 不是 builtin 的自定义算符，一律失败关闭；具体 trait impl 方法按补充 1 处理。另外请在日志里写明 `drop(own self)` 析构钩子和不写 pub 的 `impl Trait for S` 方法按私有语义处理（入口不假设、出口不检），与中立层 isDropHook / structInvariantWeavePolicy 的显式 pub 判据对齐，并在“需留意事项”里登记“trait 实现方法和 pkg 函数不算不变式边界”的规范灰区（见 unexpected_notes），建议入台账。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施提交**：
  - 第 0 步设计卡：`e868e0916`
  - 代码与测试实现：`86fc68fdc`（仅改动/新增 `compiler/src/fv/**` 与 `compiler/tests/fv/**`，严格零越界，零模块级可变状态）
- **核心交付与第 0 步补充闭环**（全部 8 项为**根本解决**，0 项临时补丁）：
  1. **纯值聚合体 ADT + `char` 标量域**：新增 `adt.ts` / `vir_pat.ts` / `vir_ctx.ts`，完整支持 `struct`/`enum`/`T?`/元组拓扑 `declare-datatype`（`Int`/`BitVec` 双档无混用）、`match` 守卫、`is` 绑定传递、`guard is`、`??` 短路、嵌套字段纯函数式写回、`char` Unicode 标量值域与 S6 递归范围重注入及封闭 6 项 `char` 标量方法；
  2. **`struct invariant` 精确四边界（`x13` & `x16`）**：合并 `.jni`/`.jn` 结构体字段与不变式，`x16` 同拦 `pub`/`pkg` 字段（确认项 1）；仅 `pub fn` 入口假设不变式，私有方法绝不假设（`x13`）；`drop(own self)` 与未标 `pub` 的 `impl Trait for S` 按私有语义处理（确认项 4，规范灰区已登记日志 §10）；`@verify struct S` 自动覆盖全模块构造/出口/模块内 `pub` 调用函数并在遗漏或低档位时标 `partial`（确认项 2）；
  3. **模块化调用摘要、有界内联与 `--tcb-report`**：新增 `call_graph.ts` / `vir_call.ts` / `tcb.ts`，复用 `sema/type_subst.ts#resolveEffectiveFnContracts`（补充 1，含 Trait 继承契约）、Tarjan SCC 互递归拦截、私有非递归无契约助手有界内联（`MAX_INLINE_DEPTH = 4`，显式 `@verify` 排除内联使超深提示真实可用，补充 2）、`S3` `mut`/嵌套字段实参写回自动入 `Modifies`、跨档重译、`panic_free` 调用同模块 `pub` 记 `unverified_ensures` TCB（补充 3）与 `--tcb-report` 审计表；完整保留 `FVM-2` 既有防线（含 `D474` 返回点形参遮蔽失败关闭防线）。
- **提交态实测验证**（基于 `86fc68fdc`）：
  - `tsc -p .`：0 错误；`E43` `lower_import_guard`：153 文件 0 违规（47/47 自检）；`E37` `state_guard`：9/9 一致（27/27 自检）；
  - `FVM-2/3a` 双层套件（`cd compiler && node tests/fv/run_tests.ts`）：纯 Node 单元 **12/12 通过**；真实 Z3（`Z3 version 5.4.1 - 64 bit`）健全性套件 **40/40 通过**（非线性乘除 5 目标：4 证毕、1 证伪、0 unknown，1029ms）；
  - G4 导出副本撤回变异自证（M1 `x13`、M2 `x16`、M3 `S3` `mut`、M4 Tarjan SCC、M5 模块内 `pub` 调用点）：**5/5 立即击杀**；
  - 主控自检 `node tools/orchestrator.ts verify`（耗时 646.4s，已入账）：`preflight` 通过、`impact_scan` 0 预期外、`patch_census` 合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`、`regress` **50/50**、`regress --catalog` **一致**。
- **台账更新**：无需更新台账（详见任务日志 `docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md` §10 & §12）。

---

## 验收结论

- **结论：** 退回返工
- **验收线**：`claude-acceptance`（2026-12-14，首轮）；验收对象 `4575b3ae`；报告 [`2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md`](../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md)；留出探针 [`2026-12-13_fvm_3a_aggregates_invariant_calls_probes/`](../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)。
- **门禁**：主控事实块 `regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `382505000` 健全性缺陷 0；验收线复测 fv 双层套件单元 12/12、Z3 40/40（Z3 5.4.1），与实施方自报一致。
- **通过的部分**：ADT 双档编码、`char` 值域与内建、模式匹配、`x13` / `x16`、`S3`（含循环条件里的 `mut` 调用）、跨档 TCB、SCC、内联深度均经留出探针与 jrt 对拍确认；验收线 6 刀撤回变异击杀 5 刀。
- **退回原因**：
  1. **健全性缺陷（本单引入，1 个根因）**：外层结构体 / 元组 / `T?` / 枚举自动合成 `Eq`、分量有用户 `impl Eq` 时，fv 把 `==` 编码成 SMT 结构相等，证毕了 jrt 与 C99 都会违例的 `ensures`（H01 / H01b）。基线对同样程序失败关闭。规范依据 `R03 §1.2` 第 2 条。
  2. **漏测**：撤回构造点 `struct_invariant` 目标（V4）后套件仍全绿。
- **返工方须做**（详见报告 §7）：
  1. 聚合体 `==` / `!=` 按类型递归检查全部分量，任一分量有用户 `Eq`（`impl Eq` 或 `@operator("==")`）即 `FV_UNSUPPORTED_CONSTRUCT`，复用 sema 已有 trait 实现索引；补 H01 / H01b 四种外层形态的 Z3 失败关闭锁，并保留全自动合成 `Eq` 的正例；
  2. 补只能由构造点抓住的负例（私有 `@verify` 函数构造坏 `S` 后不经 `pub` 出口），并实测击杀 V4；
  3. 任务日志追加返工记录（逐项标根本 / 临时），本文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **返工提交**：`8d815df71`（仅改动 `compiler/src/fv/{adt,vir_lower}.ts` 与 `compiler/tests/fv/{unit_tests,z3_soundness_tests}.ts`，严格零越界，零模块级可变状态）
- **返工修复与定性**（全部 3 项为**根本解决**，0 项临时补丁）：
  1. **聚合体 `==`/`!=` 递归分量用户 `Eq` 失败关闭**（`R03 §1.2` 第 2 条）：在 `adt.ts` 新增 `ProgramTypeIndex.eqImplDecls` 与递归 `typeExprContainsUserEq` / `virTypeContainsUserEq`，在 `vir_lower.ts` `BinaryExpr` `==`/`!=` 分支按操作数类型递归展开别名与泛型实例化，逐一检查结构体字段、枚举全部变体载荷、元组分量与 `T?` 内层；复用 `sema/type_subst.ts#pickMatchingImplDecl`、`sema/const_eval.ts#ConstIntIndex.explicitEqTypes` 与 `core/operator_attr.ts#operatorOf`（零按名查表），任一分量含显式 `impl Eq` 或 `@operator("==")` 即报 `FV_UNSUPPORTED_CONSTRUCT`；
  2. **H01/H01b 健全性锁 + 自动合成 `Eq` 正例**：在 `unit_tests.ts` 与 `z3_soundness_tests.ts` 补齐结构体 `Outer{i: Inner}`、元组 `(Inner, i64)`、可空 `Inner?`、枚举载荷 `E.A(Inner)`（另覆盖泛型 `Box<Inner>` 与 `@operator("==")`）全部失败关闭锁，并保留 4 种外层全自动合成 `Eq` 的聚合体相等正例证毕；
  3. **构造点专属负例锁（击杀 V4）**：在 `z3_soundness_tests.ts` 补齐 `@verify("contracts")` 私有函数 `priv_bad_ctor` 构造 `Pair { lo: 10, hi: 0 }` 后只读字段的负例，断言 `kind === "struct_invariant"` 证伪且精确落点于第 8 行构造表达式。
- **返工提交态实测验证**（基于 `8d815df71`）：
  - G2 红态确认：修改前 `z3_soundness_tests.ts` 实测 `41 通过 / 1 失败`（H01/H01b 精准报红）；
  - `tsc -p .`：0 错误；`E43` `lower_import_guard`：153 文件 0 违规（47/47 自检）；`E37` `state_guard`：9/9 一致（27/27 自检）；
  - `FVM-2/3a` 双层套件（`cd compiler && node tests/fv/run_tests.ts`）：纯 Node 单元 **12/12 通过**；真实 Z3（`Z3 version 5.4.1 - 64 bit`）健全性套件 **42/42 通过**（非线性乘除 5 目标：4 证毕、1 证伪、0 unknown，1036ms）；
  - `/tmp` 导出副本撤回变异自证：**2/2 击杀**（M6 撤回构造点 `struct_invariant` 发射条件 `exit=1, 42640ms` 仅由构造点专属负例锁击杀；M7 撤回递归自定义 `Eq` 检查 `exit=1, 45048ms` 由单元矩阵与 H01/H01b 锁双重击杀）；
  - 主控自检 `node tools/orchestrator.ts verify`（提交 `8d815df7`，耗时 689.4s，已入账）：`preflight` 通过、`impact_scan` 0 预期外、`patch_census` 合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`、`regress` **50/50**、`regress --catalog` **一致**。
- **台账闭环**：无需更新台账（详见任务日志 `docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md` §10 & §13）。

---

## 复核结论

- **结论：** 待用户裁定
- **验收线**：`claude-acceptance`（2026-12-14，返工复核轮）；验收对象 `cf49fefb`；报告 [`2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../tests/2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)；新增探针 R01～R03（见探针目录 README）。
- **门禁**：主控事实块 `regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `382505001` 健全性缺陷 0；验收线复测 fv 双层套件单元 12/12、Z3 42/42。
- **已完成**：首轮 H01 / H01b 及泛型、别名、深层嵌套、固有 `@operator("==")`、按实例 `impl Eq` 等变体均失败关闭；构造点专属锁补齐，首轮存活的 V4 撤回变异现被击杀；本轮新增拦截的撤回变异 V7 也被击杀。
- **仍未解决（本单健全性缺陷 1 个，与首轮同根因）**：分量类型的 `==` 来自 trait 默认体织入的 `@operator("==")`（规范 `R03 §1.2` 第 2 条“相等比较桥接”明文等价于 `impl Eq`）时，把它包进元组、可空或结构体后 fv 仍按结构相等编码并证毕，jrt 实跑 ensures 违例（R02 `o2`、R03 `tup` / `opt`；基线 `8cf01e03` 全部失败关闭）。
- **为什么交用户**：同一根因连续两轮复发（铁律 5）；彻底修法需要把“类型的 `==` 由谁提供”的判定从 `verify/decl_check` 下沉到中立层 `sema/**` 供 fv 复用，而交接单 §1 禁止本单触碰 `sema/**`。选项与利弊见报告 §7 与回执。

---

## 人工决策记录（Q1：FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 == ）

- **选择：** A（放宽本单文件边界：把“类型的 == 是否由用户提供”（含 trait 默认体织入与按实例 impl）的判定下沉到中立层 sema/** 或 core/**，verify/decl_check 和 fv 共用这一份；fv 删掉自建的 eqImplDecls，然后退回实施线修复，并补 R02/R03 的 Z3 锁）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-14 11:13:50 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-12-14）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补充 A：constPrivateExplicitEq 必须逐位不变】§14.1 和 §14.4 第 2 条要把 decl_index.ts:459-469 的 constPrivateExplicitEq 改为复用 buildConservativeUserEqHeads。但保守视图不做 inherentCover 过滤，还会把 trait 默认体织入和 trait 成员上的 @operator 也算进来；现有代码只看固有 impl 的 operatorOf(m, null) === "==" 和 impl Eq 头。这样改会扩大 ctfe.ts:325 的判定范围，等于改了检查器的 CTFE 行为，与 §14.6 的空 impact-predict、FC-Q1-5“逐位不变”的说法矛盾，而且 impact_scan 大概率覆盖不到跨模块 const 场景。本单要么保留现有 constPrivateExplicitEq 逻辑不动（并入 D478 一起后续收敛），要么单列为连带修复项，补上探针（跨模块、仅 .jn 写 trait 默认体 == 的类型参与 CTFE 的 ==）并更新 impact-predict；若选对齐，只能用检查器视图（带 inherentCover），不得用 fv 保守视图。推荐前者。
- 【补充 B：fv 侧 getPairKey 的口径】decl_index 的 pairKeyOf 依赖 frontend/surface_ast.ts#implEntityKey，但这个文件不在 E43 规则 9a 的 fv 白名单里（只允许 frontend/span.ts），user_eq.ts 也不导入它。设计卡没有写 buildConservativeUserEqHeads 给 fv 用什么 pairKey。实施时在日志里写明这个口径，并论证它只会偏向保守：pairKey 不得粗到把不同 impl 的 .jni 桩和 .jn 实现误配对；配不上时，.jni 桩会以自身 @operator 作为提供者入集，这是可以接受的。补一个单元锁：被导入模块的 .jni 固有 impl 写 @operator("==")、.jn 省略（U1），该类型头必须进入 fv 保守集合。
- 【补充 C：检查器等价替换的实测对拍】impact_scan 只看诊断，不直接覆盖 opCands、memberCands 这些分派表。实施期请在导出副本上做一次性对拍：对 regress 语料和规范语料，比较新旧 decl_index 产出的 idx.explicitEq，以及 opCands / memberCands / memberAll 的键与提供者序列（含 viaDefault 标记和顺序），把文件数和差异数如实记进日录。同时保留两处既有顺序语义：① :389 对所有通过 implFilter 的 impl Eq 头都登记 explicitEq，包括 malformed 实体；② :646 先写 explicitEq，再对 malformed 实体跳过成员 / 算符表登记，且 trait 默认体只对非 malformed 实体织入。
- 【补充 D：撤回变异与既有锁】§14.7 的撤回变异再加一刀：去掉 fv 传入的被导入模块 .jn 文件（只传入口文件），R5 跨模块锁必须变红。前轮的 H01/H01b、V4 构造点专属锁、V7 及全部 FVM-2/3a 锁一律保留。日志里的变异击杀数字只写实测值。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **Q1 决策 A 返工提交**：
  - `bc3a85b74`（第 0 步修订设计卡 §14 + 领号登记既有台账 `D477` / `D478`）
  - `9314e14f4` + `6c0ff93f7`（新建中立单源 `compiler/src/sema/user_eq.ts`，`decl_index.ts` 与 `fv/{adt,vir_lower}.ts` 共用，删 `fv` 自建 `eqImplDecls` 扫描，补齐 R02/R03、R1 四形态、R5 跨模块 `.jn` 与 U1 锁，合规通过 `E40`）
- **核心修复与第 0 步补充 A–D 闭环**（全部 4 项为**根本解决**，0 项临时补丁）：
  1. **单一真值源下沉（`sema/user_eq.ts`）**：唯一函数 `enumerateImplProviders` 统一负责 ① impl 成员、③ trait 默认体织入、`bpStubFns` U1 `@operator` 继承与 `core/operator_attr.ts` 读取；`decl_index.ts` 净减 50 行，通过回调注入原 `pairKeyOf` 与原 `matchPat` `inherentCover` 同步写入 `idx.explicitEq`/`memberCands`/`memberAll`/`opCands`，保留两处 `malformed` 既有顺序语义（补充 C）并按补充 A 保持 `constPrivateExplicitEq` 不动（归入 `D478`）；
  2. **`fv` 保守健全视图与零平行扫描**：`fv/adt.ts` 净减 162 行，彻底删除 `eqImplDecls`/`typeExprContainsUserEq`/`virTypeContainsUserEq`，全量传入 `[...blueprintFiles, ...coreFiles]`（含全部被导入模块 `.jn`）调 `buildConservativeUserEqHeads`（刻意省略 `inherentCover` 封堵 `D477`）；`fvPairKey` 复用 `blueprintImplTargetKey` 与 `canonImplBoundsSuffix`（合规 `E40`/`E43`，仅偏向保守，补充 B）；
  3. **全量双层锁**：`unit_tests.ts` 补齐双视图对拍与跨模块 `.jni` U1 锁；`z3_soundness_tests.ts` 补齐 R02 `o2` / R03 `tup`/`opt`/枚举/泛型、R1 `C` 四形态与 R5 跨模块 `.jn`-only `impl Eq` 锁，保留全部既有 FVM-2/3a 锁。
- **提交态实测验证**（基于 `6c0ff93f7`）：
  - G2 红态确认：修改前 `z3_soundness_tests.ts` 实测 `43 通过 / 2 失败`（R02/R03 与 R1 锁精准报红）；
  - 新旧 `decl_index` 逐位等价对拍（补充 C，导出副本）：覆盖 **4,563 份**语料/标准库文件（1,274 含 `impl`、44 含 `explicitEq`、27 含 `viaDefault`），`explicitEq` / `opCands` / `memberCands` / `memberAll` **差异 = 0**；
  - 静态守卫：`E19` `tsc` 0 错误、`E37` 9/9 一致、`E40` 104 文件 0 违规、`E43` 154 文件 0 违规（47/47 自检）；
  - `FVM-2/3a` 双层套件（`cd compiler && node tests/fv/run_tests.ts`）：纯 Node 单元 **13/13 通过**；真实 Z3（`Z3 version 5.4.1 - 64 bit`）健全性套件 **45/45 通过**（非线性乘除 5 目标：4 证毕、1 证伪、0 unknown，1058ms）；
  - `/tmp` 导出副本撤回变异自证（补充 D，M8 撤回默认体织入 / M9 撤回省略 `inherentCover` / M10 撤回传入导入模块 `.jn`）：**3/3 立即击杀**；
  - 主控自检 `node tools/orchestrator.ts verify`（提交 `6c0ff93f`，耗时 468.3s，已入账）：`preflight` 通过、`impact_scan` 0 预期外、`patch_census` 合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13`、`regress` **50/50**、`regress --catalog` **一致**。
- **台账更新**：已在 `docs/ledger/compiler.md` 领号登记 `D477`（`IT-4` 固有遮蔽三方分歧，待裁定）与 `D478`（`const_eval.ts` + `constPrivateExplicitEq` 第三份判定收敛，开放）；`D474` 按交接单继续保留失败关闭防线、不改写。

## 复核结论

- **结论：** 已验收（claude-acceptance，2026-12-14，第 2 轮返工复核；待验 `dd3931b4`，已合入基准 `1abf6583`）。
- **报告**：[`docs/tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)（含 `## 合并解冲突清单`）。
- **Q1 决策 A 落实**：`sema/user_eq.ts#enumerateImplProviders` 成为检查器与 fv 共用的唯一提供者枚举；fv 自建 `eqImplDecls` 已删；R02/R03/R1/R5/U1 锁就位。修法判定为**根本解决**。
- **验收线实测**：fv 单元 13/13、真实 Z3 45/45；前两轮缺陷探针 H01、H01b、R01、R02、R03 全部失败关闭，正例 H03/H06/H07 仍证毕；新增留出探针 Q01（跨模块织入 / 别名 / 泛型 impl / `D477` 形态）、Q02（配对 `.jni`/`.jn`）、Q03（同名异源，双向）全部符合预期、无误杀；撤回变异 V10～V12 全部击杀。
- **门禁（主控）**：`regress` 50/50、`catalog` 一致、`impact_scan` 预测外 0；fuzz 种子 `382505002` 的 1 条类型缺陷经真实 CLI 复核为 `D364` 同根测试工具假阳性（基线既有），已追加到 `D364` 状态轨迹。
- **告知**：`D477` 待用户裁定、`D478` 结构债开放；fv 对“类型头任一实例有用户 `==`”按整头保守拒绝；跨模块调用在 fv 里一律失败关闭等首轮告知项仍有效。
