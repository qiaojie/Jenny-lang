# Spinning Jenny (`Jenny`) 全局实施计划（v2 · 路线图对齐版）

> **归档版本**：📦 2 历史原件（2026-11-22 ～ 2026-12-10，覆盖 0.2 阶段 S2 收官与 M0.2.3 第一版 C99 后端）；现行总计划已升格为 [
ext_full_implementation_plan.md](../next_full_implementation_plan.md)（3）。
> **状态**：🚧 **进行中**（2026-12-09：`v0.2` 的 `S2` 与 `M0.2.3` 均已独立验收，出口条件全部满足（用户 2026-12-09 定 `T20`～`T22` 延期到 `v0.3`，`D436` GCC 口径已修复验收），待合并 `master` 并打 `v0.2.0` 标签，见[报告](../../tests/2026-12-09_v0_2_exit_check.md)；下一阶段 `v0.3`，`Std-Found-2a` 起跑。以下为 v2 原状态）（v2，2026-11-22 按 [`ROADMAP.md`](../../../ROADMAP.md) 与 [`docs/roadmap/roadmap_v0.2.md`](../../roadmap/roadmap_v0.2.md) 重新誊写；当前处于 `v0.2` 阶段 `S2`：`S2.2` 已验收合入，下一切片 `S2.3`）
> **历史旧版**：原 2026-10-29 起草的 v1 全量规划（含 `S1.1`–`S2.1b` 期间的 `F3`–`F10`、`G1`–`G2`、`S1-1`–`S1-13`、`J1`–`J5` 等历史裁定原文与调整前的 M6 排期）已原封归档至 [`archive/next_full_implementation_plan_v1.md`](./next_full_implementation_plan_v1.md)，仅供历史查证；现行执行一律以本计划为准。
> **上级路线**：[`ROADMAP.md`](../../../ROADMAP.md) · [`roadmap_v0.2.md`](../../roadmap/roadmap_v0.2.md) · [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) · [`roadmap_v0.4.md`](../../roadmap/roadmap_v0.4.md) · [`roadmap_v1.0.md`](../../roadmap/roadmap_v1.0.md)
> **工程流程与实时状态**：[`AGENTS.md`](../../../AGENTS.md) · [`MEMORY.md`](../../../MEMORY.md) §1 · [`implementation_sop.md`](../../rules/implementation_sop.md) · [`acceptance_sop.md`](../../rules/acceptance_sop.md) · [`agent_collaboration.md`](../../rules/agent_collaboration.md) · [`docs/ledger/compiler.md`](../../ledger/compiler.md) · [`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md)

---

## 1. 定位、路线重整与核心原则

### 1.1 为什么重写（对齐 2026-11-15 路线图重整）

旧版规划（[`archive/next_full_implementation_plan_v1.md`](./next_full_implementation_plan_v1.md)）拟于 2026-10-29，原顺序为 `S1` → `S2（同步存储域）` → `S3（M6 异步纤程与并发）` → `S4（next/06 与 C99 后端）`。2026-11-15 用户对全局路线图作出关键工程收敛（[`ROADMAP.md`](../../../ROADMAP.md)），同时 `S0`–`S2.2`、`P-31`、`P-32`、`D209` 与多 Agent 编排工具链均已落地，旧计划已产生显著漂移。本版计划严格按最新路线图重排并收口：

1. **`v0.2`（当前主战场）先纵向打穿同步子集与第一版原生后端**：完成阶段 `S2`（五类同步存储域：`heap` / `new stack` / `handle` / `arena` / 单线程 `gc`）后，**不立即切入多线程与异步纤程**，而是紧接在 `v0.2` 内落地 **第一版 C99 原生后端与单线程同步运行时 `libjenny_rt v1`（`M0.2.3`，覆盖 `runtime/01`–`04`）**，用 `jrt` 黄金事件流 + ASan / UBSan / LSan 一次性验真原生代码生成。
2. **`v0.3` 集中建设 `next/06` C FFI 与第一版官方标准库 `library/std v1`**：原弹性批次 2D（`iter fn`/`yield`、`P-18` 枚举判别值、多行/原始串、`StringBuf`/`Format`、`HashMap`/`VecDeque`）全部归入 `v0.3` 与同步宿主 OS PAL 统一原生实战落地，并在真实标准库负载上推进静态消除优化（品牌消检、GC 守卫/RC 消除 `E-2`/`E-3`、`restrict`）与首轮跨语言大模型反事实实证。
3. **`v0.4` 再集中攻克 `next/02` 多线程同步与结构化异步纤程**：在同步语言、C99 后端和基础标准库均稳固后，先经检查器与 `jrt` `DeterministicSim` 推熟 `next/02` 规范（原 v1 阶段 3 / M6），再落地原生无栈异步帧、`libjenny_rt v2`（`runtime/05`–`07`）与并发标准库 + TSan 零报错门禁，实现全套 19 卷规范 100% 现行。
4. **`v1.0` 收口高阶扩展、规范冻结与编译器自举**：落地 `@spin` CTFE（`P-07`）、`@meta` 反射（`P-16`）、`std.simd`（`P-11 层二`）、`spindle` / `jenny-lsp` 1.0、规范与 ABI 1.0 冻结及 `jennyc` 自举。

### 1.2 持续有效的四条底层原则

1. **以实现推规范成熟，规范为唯一真值源**：每个存储域先在静态检查器与 `jrt` 审计运行时同步落盘，通过反例运行级验证和差分模糊暴露规范缺口，再推动对应 `next/` 卷由“候选”升格为“现行”。发现规范矛盾或空白时登记请用户裁定，绝不私下择一（[`AGENTS.md`](../../../AGENTS.md) §3 铁律 1、3）。
2. **默认拒绝（Fail-Closed，`P-22`）**：所有放开的特性必须具备完整带类型 Core AST 与全函数 `Origin` 溯源，检查器推不出即报 `E0348`，严禁静默放行；被接受单元的 `capability` 类 `skip()` 计数恒为 **0**（`E34`）。
3. **检查器与参考执行独立性护栏**：`compiler/src/backend/js/`、`compiler/runtime/jrt.ts` 与共用降级层 `compiler/src/backend/lower/` **不得 import `verify/` 的任何结论**（延续 [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §2 与 [`m2b_reference_execution_semantics.md`](./m2b_reference_execution_semantics.md) §0 铁律）。
4. **实测纪律与职责分离**：只报提交态实测数字，未实测项一律标“目标值（待实测）”；严格区分实施线与独立验收线，单切片准出以独立验收结论为准（[`AGENTS.md`](../../../AGENTS.md) §3 铁律 6、7）。

---

## 2. 当前实测基线（2026-11-22，`develop` 提交态）

### 2.1 已完成阶段与里程碑总览

| 阶段 / 切片 | 核心交付与准出结果 | 状态 | 档案出处 |
| :--- | :--- | :---: | :--- |
| **`M0.2.0`（`S0` 及底座）** | L0–L2 规范重构、表驱动 TS 前端 `C1`–`C3`、M1/M2 检查器与 `M2b-1` `jrt` 审计运行时独立复验 | ✅ 已验收合入 | [`mvp_minimal_verifiable_plan.md`](./mvp_minimal_verifiable_plan.md)、[`compiler_rearchitecture_plan.md`](./compiler_rearchitecture_plan.md)、[`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) |
| **`M0.2.1`（`S1.1`–`S1.6` + `P-17`）** | 声明类型可见、八谓词封闭表（`K-2`）、Trait/泛型字典/`dyn`、`Effect` 推导与 `BoundsProver`、`Tapestry.toml` 三平面模块（`P-13`）、最小 `library/std`、`@operator`/反射（`P-15`）、`const`/常量泛型/类型集（`P-17`）；**`next/01` 升格现行** | ✅ 已验收合入 | [`next_full_implementation_plan_v1.md`](./next_full_implementation_plan_v1.md) §4.2、[`s1_6_stage1_closure_plan.md`](./s1_6_stage1_closure_plan.md)、[`p17_const_type_alias_and_builtin_jni_plan.md`](./p17_const_type_alias_and_builtin_jni_plan.md) |
| **`S2.0`** | 批次 2A 规范前置：删 `try`/`@spin dsl`、UTF-8 与字符串位域（`P-05 §3.1`）、32/64 位物理布局与默认 `struct` 重排（`P-01 §2–§3`） | ✅ 已验收合入 | [`stage2_proposal_integration_plan.md`](./stage2_proposal_integration_plan.md) §2 |
| **`S2.1 + S2.1b`** | `next/07` 栈动态分配 `new stack [n]T { fill: v }`；默认拒绝架构升级（`P-22` 带类型 Core AST、三维健全性矩阵 `E27`–`E29`、转换网格 v2 `E32`、`E34` 能力缺口归零）；不相交特化（`P-24`）、显式视图转换与栈 `dyn` 来源统一（`P-25`）、内建迭代协议（`P-23`） | ✅ 已验收合入 | [`s2_1b_checker_fail_closed_plan.md`](./s2_1b_checker_fail_closed_plan.md)、[`s2_1b_r15_structural_plan.md`](./s2_1b_r15_structural_plan.md) |
| **`S2.1c`** | `S2.1` 复盘 T1–T8 全落地（SOP 转正、`jenny run` 先检、包身份键 `D60`、错误通道相容、`dyn` 下转型、`P-20` 整案拍板） | ✅ 已验收合入 | [`s2_1c_retro_landing_plan.md`](./s2_1c_retro_landing_plan.md)、[`s2_1c_t3_pkg_identity_design.md`](./s2_1c_t3_pkg_identity_design.md) |
| **`S2.2`** | `next/05` Handle 与运行期借用全闭环：`P-20 v3.1` 主柄 `handle(own) T` / 弱柄 `handle T` 分离、延迟析构 `Deferred`、`borrow`/`borrow(mut)` 守卫、`rcheck` 围栏与 `jrt` `HandleTable` C15 规范化 | ✅ 已验收合入 | [`s2_2_handle_runtime_borrow_plan.md`](./s2_2_handle_runtime_borrow_plan.md)、[`s2_2_2_fence_provenance_design.md`](./s2_2_2_fence_provenance_design.md)、[`s2_2_3_jrt_handle_borrow_design.md`](./s2_2_3_jrt_handle_borrow_design.md) |
| **架构与表面加固（2026-11-18～22）** | `P-27` 可空切片 `[]? T`、`P-28` 显式解引用、`D172`–`D181` 算符调用统一、`decl_check.ts` 18 子模块拆分（`fix-1118`）、`P-31` 内建 `.jni` 真值源、`P-32` 约束别名（`E40`）、`D209` 消除平行状态；顶层 `tools/orchestrator.ts` V1.1.1 异构编排器与独立台账目录 [`docs/ledger/`](../../ledger/README.md) | ✅ 已验收合入 | [`decl_check_split_design.md`](./decl_check_split_design.md)、[`user_op_call_unification_design.md`](./user_op_call_unification_design.md)、[`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md) |

### 2.2 量化基线（2026-11-22 实测）

| 验证维度 | 命令 | 2026-11-22 实测值 |
| :--- | :--- | :--- |
| **全量回归门禁** | `node compiler/tools/regress.ts` | **40 项（`E1`–`E40`）**（含 `E36` `typeOf` 写入冲突、`E37` 模块级状态守卫、`E38` 耗时守卫、`E39` 算符/方法同构矩阵、`E40` 约束展开唯一入口守卫；详见 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md)） |
| **文法真值源（`E1`）** | `node compiler/src/jenny.ts grammar-check` | 四方一致，零漂移（`next/00` ↔ 关键字表 ↔ 优先级表 ↔ 生成物） |
| **诊断真值源（`E2`）** | `node compiler/src/jenny.ts diag-check` | **134** 诊断码（含 8 退役） / **21** 别名 / **23** 运行期故障名，零漂移 |
| **属性真值源（`E3`）** | `node compiler/src/jenny.ts attr-check` | **11** 属性，零漂移 |
| **内建真值源（`E26`）** | `node compiler/src/jenny.ts builtin-check` | `library/builtin/*.jni` **54** 类 / **3** 错误 / **50** 常量 / **352** 方法，`builtins.gen.ts` / `builtins_ast.gen.ts` / `next/10` 全部一致 |
| **规范语料（`E16`）** | `node compiler/tools/spec_corpus.ts --strict` | 共 **1,780** 条：**`run 1,725 / 1,725`** 通过，`gap 51`，`known 4`，覆盖 **125 / 125** 码（`EXEMPT.md` 0 豁免） |
| **K0 公理语料（`E14`）** | `node compiler/tools/k0_axiom_examples.ts` | 共 **74** 条：**`run 37 / 37`** 通过，`gap 3`，`parse 34 / 34` |

---

## 3. 切片纪律、编排协作与规范升格判据

### 3.1 单切片实施与验收纪律

1. **静态与运行期同片闭环**：每个特性切片须同时覆盖静态检查器、`jrt` 审计运行时与正反例语料；不拆成“只写静态不管运行”的半成品。
2. **反例运行级验证**：所有保护内存安全或资源完整性的静态拒绝规则，至少抽检一组代表性反例**绕过检查器送入 `jrt`**，实测确认 `jrt` 触发对应的真实运行期违例（UAF / 双重析构 / 泄漏 / 借用冲突），防止检查器过度拒绝或规则空转。
3. **默认拒绝与矩阵扩格**：新引入的值形态、视图来源/去向、类型关系与多分支规则，同步补入健全性矩阵（`E27`–`E29`）和转换网格（`E32`）；`skip()` 计数按 `gated` / `external` / `capability` / `illtyped` 四类公开记入日志，其中 `capability` 恒为 **0**，归属本切片的 `gated` 须清零。
4. **设计卡、补丁红线与台账闭环**：
   - 触及跨阶段接口、核心表键或复杂状态机的切片，先交**结构设计卡**评审通过再编码（[`implementation_sop.md`](../../rules/implementation_sop.md) §4.2）；
   - 严防平行状态与连环补丁：遵守 [`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 总结的单一真值入口原则，同类问题连续两轮复发立即停手转结构方案；
   - 一切延迟项与临时措施（`TEMP(Txx)`，必须标明触发条件与退役期限）统一登记至 [`docs/ledger/compiler.md`](../../ledger/compiler.md)（非编译器模块另立 `docs/ledger/<模块>.md`），受 [`tools/preflight.ts`](../../../tools/preflight.ts) 门禁守卫。

### 3.2 多 Agent 异构编排工作流

自 2026-11-22 起，日常中大型切片与缺陷单优先通过顶层编排器 [`tools/orchestrator.ts`](../../../tools/orchestrator.ts)（V1.1.1，详见 [`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)）驱动异构 Agent 流水线：

- **角色分离**：实施方与独立验收方原则上异构配置（例如 `gemini-4-neon-high` 实施 + `opus-high` 独立验收，或在交接单/批次配置中显式指定），在隔离 `orch/<任务 ID>` worktree 中执行 `Step 0 复核 → 编码与自检 → 独立验收 / 留出探针 → 返工收敛`；
- **人机决策点**：遇需用户拍板的规范或范围问题时，编排器落盘结构化决策单并暂停，用户通过自然语言或 `decide` 命令裁定后自动恢复；
- **合并权限**：编排器可推送本单 `orch/<任务 ID>` 分支供审阅，**`develop` / `master` 的合并与推送一律由用户执行**（[`AGENTS.md`](../../../AGENTS.md) §3 铁律 10）。

### 3.3 规范卷从“候选”升格为“现行”的五条硬判据

一份 `next/` 候选卷升格为“现行”须在对应阶段末复验中**全部满足**：

1. **未决与全卷复审清零**：该卷的 🔬 / “待裁定” / 附录未决语义项全部拍板落地（仅 L2 性能/布局数字可标注“目标值（待实测）”），且完成 [`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md) 要求的跨卷一致性与全卷复审；
2. **全码正反例 `run` 通过**：`next/08` 中归属该卷的全部非退役诊断码在 `spec_corpus` 中均为 `run` 且通过，安全类反例已完成绕检运行级后果验证；
3. **K0 公理语料覆盖**：[`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) 中归属该卷的公理正反例与域结束拆除用例全部由 `parse` 翻转为 `run` 并通过；
4. **示例即规范（F10 方案 B）**：该卷规范正文内的 `✅` / `❌` 示例块拆分为可独立解析校验的单元并标注期望码，`spec_audit` 零意外诊断；
5. **独立验收线复验落盘**：由未参与编码的独立验收线执行只读复验与留出探针，在 `docs/tests/` 落盘复验报告并给出明确升格结论。

### 3.4 规范缺陷回流与独立性护栏

1. **规范缺陷回流通道**：实施或验收中暴露的规范矛盾、缺口、不可达规则或健全性缺陷，立即登记至 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 与 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 并呈报用户裁定；受影响规则暂停实现，拍板后受影响的规范卷、四大真值源生成物、编译器与语料**同批切换**（L0 改动须补纸面推演与 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) 回测）。
2. **GC 审计独立真值护栏（`S2.6` 及后续 C99）**：`S2.6` 抽出的共用降级层 `backend/lower/`（根布局 + `trace_fn`/`detach_fn`）是被审计对象，`jrt` 审计模式的真值只能由 `jrt` 自身的精确计数与通用结构遍历独立算出，**不得读取降级层产物**；JS 宿主 GC 绝不替代 `jrt` 的 `DEAD` / `UAF` 判定；安全点与压力模式追踪覆盖数如实记录，不作完备性断言。
3. **GC 静态消除后置（历史拍板 G2）**：`v0.2`（含 `S2.5` 与首版 C99 后端）**不做** `next/03 §8.6` `E-2`/`E-3` 守卫消除与成对 `retain`/`release` 静态省略，守卫一律登记、计数一律执行；静态消除统一留至 `v0.3`，以“消除前后事件流严格一致”验真。

---

## 4. `v0.2` 剩余实施详单（当前主战场：`M0.2.2` 收尾 $\rightarrow$ `M0.2.3` C99 v1）

### 4.1 阶段 `S2` 剩余切片（`M0.2.2` 收尾）

#### 前置清障与穿插小单（与 [`MEMORY.md`](../../../MEMORY.md) §1 及 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 同步）

| 类型 | 条目 / 交接单 | 排期位置 | 说明 |
| :--- | :--- | :--- | :--- |
| **文档前置** | `P-07` 附录 D.2 修订（[`T-20261118-p07-d2-revision`](../../handoff/T-20261118-p07-d2-revision.md)） | **`S2.3` 开工前** | 补齐 `arena []T` / `arena(mut)` 细节与 `next/04` 落卷依据 |
| **穿插小切片** | `P-26` 结构体字段可见性（[`T-20261117-p26-field-visibility`](../../handoff/T-20261117-p26-field-visibility.md)） | **紧接 `S2.3` 之后** | 已备好交接单，独立交付不与存储域混改 |
| **已建待派单** | `DropEff` 计入（[`T-20261112-dropeff-inference`](../../handoff/T-20261112-dropeff-inference.md)） | `S2` 期间择机派发 | 覆盖 `core/04 §5.4` 析构钩子效果，设计卡先行 |
| **并行提案与台账清障** | `P-29` `v2`（可变类型参数包 + `D134`/`D153`/`D167`）、`P-30` `v2`；已裁定待排期 `D125`/`D127`/`D128`（泛型实例化检查）、`D123`/`D129`、`D161`+`D162`、`D126` ①；清理逾期 `D72`（`withSkipsMuted`）与唯一在用临时措施 `T12` | `S2.3`–`S2.8` 之间穿插清零（`D143` 排在 `C99-0` 开工前） | 逐项状态与退役期限以 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 为单一真值源 |
| **推导引擎重构（切片 C）** | `D41` 局部双向约束求解器重构（[加固方案](./2026-11-27_wave1_tail_hardening_plan.md) §2 切片 C；设计卡单 [`T-20261202-slice-c-solver-design`](../../handoff/T-20261202-slice-c-solver-design.md)），范围含 `D41` 残余归并记账、`G-41` `FlexMask` 补丁、`D139`、`D308`，`TyCoverageError` 一族候选由设计卡判定是否同根（`D298` 已于 2026-11-28 改规范关闭，移出范围） | **`C99-0` 开工前合入**（用户 2026-12-02）；设计卡与 `S2.8-0` 并行，实施窗口按 `S2.8-0` 盘点结果定（与 `S2.8` 并行或其后） | 不改语言语义，规范以 `G-41` 后的 `core/01` §1.1 为准；准入为 E28 `SH/` 矩阵全绿；放在 `C99-0` 前是因为 C99 后端消费检查器注解，重构后置会让后端返工 |
| **GC 前置提案** | `P-04 v4`（[`gc_opt_out_and_rc_only_proposal.md`](../../design/specs/proposal/gc_opt_out_and_rc_only_proposal.md)）修订复审与拍板 | **`S2.4` 开工前** | 对应 [`stage2_proposal_integration_plan.md`](./stage2_proposal_integration_plan.md) 批次 2C，去掉“100% 精确”口径并写明调试/发布差异 |

#### 阶段 `S2` 主线切片表（`S2.3`–`S2.8`）

| 切片 | 规范与前置 | 静态检查器实现 | `jrt` 审计运行时与共用降级层 | 验收语料与运行级验证 |
| :--- | :--- | :--- | :--- | :--- |
| **`S2.3` Arena 区域存储域（组件 `K-4` 后半）** | [`next/04`](../../design/specs/reference/11_arena_domain.md)；前置 `P-07` 附录 D.2 + [`stage2_proposal_integration_plan.md`](./stage2_proposal_integration_plan.md) 批次 2B′（`P-07 §3.3/§3.4`、`P-21 乙`、`arena []T`、语句级 `@safe`）；按 M-S2 全语境统一 16B/24B 布局 | 1. 放开 `arena` / `arena(mut)` / `BumpArena<'a>` / `arena []T` / `arena str` 门禁；<br>2. 品牌铸造与虚假品牌（`E0321`）、kill 点溯源与必然失效（`E0322`）、`arena(mut)` 平凡可写/禁视图限制（`E0323`–`E0325`）、`ArenaStorable` 判定（`E0327`）、非品牌逃逸 `@safe` 与未证明直接访问（`E0329`）；<br>3. `arena` 对象位置不外交与冻结切片语义。 | 1. 分块 `ArenaTable`（`{gen, readers}`，代际饱和退役）；<br>2. 隐式守卫 `KR` 读者计数（派生视图与参数直通返回接手）；<br>3. 域销毁前校验读者数为 0 否则 `ARENA_BORROW_VIOLATION`，过期访问 `ARENA_STALE_ACCESS`；<br>4. 块释放不执行析构钩子，与 GC 完全解耦。 | • `spec_corpus`：`E0321`–`E0325`、`E0327`、`E0329` 全转 `run`；<br>• 35 号：`A9-N1`、`A15-N1` 转 `run`；<br>• 别名写与过期访问绕检反例运行级验证 + 矩阵扩格。 |
| **`S2.4-0` GC 规范与真值源前置 + `S2.4` 前清障单**（2026-11-27 Wave 2 排雷 §9.3 插入） | [`2026-11-26_wave2_gc_readiness.md`](./2026-11-26_wave2_gc_readiness.md) §6（`W2-1`～`W2-11`）+ §9.2（`Q1`～`Q6`/`Q10`/`Q11`）+ `P-04` 第 1 步规范落卷 | 1. **`S2.4-0`（纯文档 + 真值源，不放开门禁）**：`domains.jni` 登记 `gc T`/`gc(weak) T`、`marker.jni` 增 `FaultCode.GcCycleLeakDetected`、`next/08` 登记 `E0353`/`E0520`/`W0308` 与 `GC_CYCLE_LEAK_DETECTED`、`runtime/04` 同步关 `G-42`；<br>2. **前置编译器清障单（`Q8`）**：关闭 `D127` + `D232`（泛型函数体实例化复查）+ `D289` + `D291`（结构体字段闭包调用与返回闭包临时析构），与 `S2.4` 主逻辑解耦。 | 无运行时改动（`S2.4-0` 零门禁变化） | • 四个 `*-check` 零漂移，`impact_scan` 门禁与 `--allow-vnext` 零意外变化；<br>• 清障单四项台账正反例全部转 `run`。 |
| **`S2.4` GC 统一引用计数、弱引用与 `gc_policy`（组件 `K-5` 前半）** | [`next/03`](../../design/specs/reference/13_gc_and_managed_heap.md)；前置 `S2.4-0` 与前置清障单（`Q8`） | 1. 放开 `gc T` / `gc(weak) T` / `new gc` 门禁，第 0 步拆出独立模块 `compiler/src/verify/gc/`（`Q9`）；<br>2. 落地 `Q1`～`Q6`/`Q10`/`Q11`、`E0208` / `E0213` / `E0215`、`E0353`、关闭 `D297` 与 `next/03 §8.4` 复制型元素（含 `gc U`）`for` 脱糖（`Q7`）；<br>3. `Tapestry.toml [build]` 与 `gc_policy`（`E0514`、`forbid` 全目标传染 `E0520`、强引用类型图 $G_S$ 含 `handle(own)` 边——跨界环全档位报 `W0308`、纯 `gc` 环仅 `rc_only` 报 `W0308`）。 | 1. 拆出 `compiler/runtime/gc_rt.ts`（`Q9`），实现单线程托管堆域 `JnGcHeapDomain` 原型；<br>2. 统一引用计数 `rc`（按复制、覆写、作用域出口事件），归零即触发两阶段迭代析构，溢出报 `REFCOUNT_OVERFLOW`；<br>3. `WeakTable` 与 C15 内建空值 `.weak()` / `.upgrade()` / `.is_alive()` / `Eq`、`gc fn` / `gc dyn`（含向下转型 retain）。 | • `spec_corpus`：`E0208`/`E0213`/`E0215`/`E0353`/`E0520`/`W0308` 正反例全转 `run`；<br>• 35 号：`A9-N1`、`A10-N1`、`A16-P1`、`A16-N1` 转 `run`（`W2-9`）。 |
| **`S2.5` GC 隐式守卫 `KA` / `KB`（组件 `K-5` 中段）** | `next/03 §8`；沿用 `W2-2` 拍板（`v0.2` 一律执行 `KA`/`KB`，不做 `E-2`/`E-3` 静态消除） | 1. 识别经 `gc` 共享路径派生的读/写借用与可空窄化（`M-K3-06`），编织 `KA`（借用保活 `rc`）与 `KB`（访问登记与 E-1 写检查点）作用域；<br>2. 补齐 `next/03 §8.4` `UniqueMove` 元素 `for` 遍历每轮 `KB` 读访问登记（`Q7`）。 | 1. `jrt` 动态维护 `KA` 计数与 `KB` 访问侧表（对象头 `ACCESSED` 位快路径）；<br>2. **两条独立撤回变异（`Q9`）**：撤回 `KA`（保活计数）稳定触发 **UAF（读到 `DEAD` 对象）**，撤回 `KB`（访问独占）稳定漏报 **`RUNTIME_BORROW_VIOLATION`** 并击穿可空窄化 / 容器借用。 | • 共享路径借用、覆写竞态、可空窄化与 `UniqueMove` 遍历正反例 + `KA`/`KB` 两条独立撤回变异验证。 |
| **`S2.6` 共用降级层与 GC 根枚举/`trace_fn` 审计（组件 `K-6` 原型）** | `next/03 §3`、`§7`；沿用 `W2-4` 与 G1 拍板 | 1. **结构设计卡先行**，抽出后端中立降级层 `compiler/src/backend/lower/`：`gc_roots`（安全点活跃集影子帧布局，`v0.2` 借用形参一律入本帧槽、死槽不晚于首个安全点置 `NULL`，`W2-4`）与 `gc_typeinfo`（五类复合根宿主的 `trace_fn` / `detach_fn` 描述符，含闭包环境与擦除载体）；<br>2. 常驻导入方向守卫：降级层禁止 import `verify/` 与 `backend/js/`。 | 1. `jrt` 审计模式实现影子帧链、五类复合根链、工作栈、弱表、析构队列（与 `next/03 §2.4` `JnGcHeapDomain` 逐项对应，直接作为 `C99-1` 原型）；<br>2. **四项独立真值检验**：真值仅靠 `jrt` 独立计数与通用遍历算出，验证漏根 / 悬根 / 漏追踪 / 漏拆边均为 **0**。 | • 复合根宿主全矩阵（结构体、数组、容器、闭包盒、`dyn`、`handle` 载荷）；<br>• 压力模式每安全点触发追踪审计，偏差 **0**。 |
| **`S2.7` 后备追踪、同步域结束与 `rc_only`（组件 `K-5` 后半）** | `next/03 §6`、`§12`、`§13`；前置 `P-04 v4` 批次 2C 第 2 步与 `W2-1` | 1. 收口全部单线程 GC 静态诊断码与 `rc_only` 编译选项传递；<br>2. 保持 `next/02` 并发相关项（纤程、`FiberLocal`/`@tls` 根）继续受 `E0109` 门禁保护至 `v0.4`。 | 1. 确定性非移动 mark-sweep 后备追踪器与两遍清扫（逐变量先析构再摘根）；<br>2. 同步域结束第 2–7 步续点状态机（`main` 正常/错误返回与顶层未捕获故障拆除，`jrt` per-test 独立堆域，`W2-1`）；<br>3. `rc_only` 调试模式跳过第 2.2 步、第 5 步精确环检测与轻微级故障 **`GC_CYCLE_LEAK_DETECTED`**（`--strict-gc-cycles` 升格失败）。 | • 循环引用回收、终结器重入与环检测正反例；<br>• 35 号 `A13-R` 精确锁定归属 `M5` 的 **8 条同步第 2–7 步场景（`R2, R3, R5, R6, R7, R9, R10, R11`）**故障注入单测全绿（`Q9`）。 |
| **`S2.8` 阶段 `S2` 独立复验与同步卷升格** | §3.3 五条硬判据 + [`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md) 全卷复审 | —（只修复验发现的问题，不再夹带新特性） | 全量 `regress.ts` + 多种子 `fuzz` + GC 四项独立审计全绿 | • 独立验收线落盘阶段 2 复验报告；<br>• **`next/07`、`next/05`、`next/04` 正式升格为“现行”**；<br>• `next/03` 同步单线程主体闭环，解锁 `M0.2.3`。 |

> **说明（与旧版 v1 的差异）**：原 v1 中的弹性切片 `S2.7a`（`iter fn`/`yield`）与 `S2.7b`（批次 2D：`P-18` 枚举判别值、多行/原始串、`StringBuf`/`Format`、`HashMap`/`VecDeque`）已按 2026-11-15 路线图重整**整体归入 `v0.3` 第一版标准库建设**，不阻塞 `S2.8` 升格与 `M0.2.3` C99 后端开工。

---

### 4.2 `M0.2.3`：第一版 C99 原生后端与同步运行时 `libjenny_rt v1`（`S2.8` 后紧接）

**开工前置**：`S2.8` 独立复验通过（✅ 已完成），推导引擎重构（切片 C，`D41`）已合入，两项基线红牌 **`D381` + `D386`** 清零单（`T-20261207-pre-c99-red-majors`）与已拍板 [`P-40 v1.1`](../../design/archive/v0.2-landed-proposals/u32_hash_contract_proposal.md) 切流单（关 `D143`）已完成，且文档前置 [`P-12 v2.1`](../../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#81-拍板结论2026-12-06)（含 [`RT-Vol.1`～`04`](../../design/specs/runtime/README.md)）与 [`P-01 v2.2` §4](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md#4-调用约定分层jenny-内部-abi-vs-宿主-c-abi) 已完成评审拍板（✅ 2026-12-06）。详细切片拆分、三车道并行排期与 `C99-Q1`～`Q4` 待裁定项见专项实施计划 **[`2026-12-07_m0_2_3_c99_backend_plan.md`](./2026-12-07_m0_2_3_c99_backend_plan.md)**。

在 `S2.8` 独立复验通过后另立细化实施计划（覆盖全量已放开同步语言子集，不含 `async` / `Fiber` / `shared` / 多线程），按四段推进：

| 子阶段 | 核心工程交付 | 对应规范 / 专卷 | 准出标准 |
| :--- | :--- | :--- | :--- |
| **`C99-0` 物理 ABI 与共用降级层贯通** | 1. 拍板并冻结 32/64 位宿主调用约定、结构体/枚举/错误通道/胖指针物理布局（[`P-01 §4`](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md)），清零台账 `D143`，生成 `_Static_assert` 布局核验套件；<br>2. 在 `compiler/src/backend/lower/` 上于 `S2.6` GC 描述符之外补齐构造事务次序、LIFO 两阶段析构、三步覆写与 `JnTypeDict` 字典传递。 | `core/01`–`05`、`next/01`、`P-01` | `_Static_assert` 套件在 Linux/Windows 32/64 位校验通过；降级层零 `verify/` 依赖。 |
| **`C99-1` 同步运行时 `libjenny_rt v1`（`L0 + L1`）** | 按 [`P-12`](../../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md) 实现单线程同步运行期库（支持按需裁剪宏，零并发调度器开销）：<br>• **`runtime/01`**：对齐分配器、`ptr - 8` 字符串 RC 头、可扩容旁路帧栈 `local_arena`；<br>• **`runtime/02`**：64 位复合错误注册表、`ErrorNode` 链、同步 `ErrorTrace` 槽、契约拆栈与 `--ai-json` 遥测；<br>• **`runtime/03`**：分块 `ArenaTable`（`KR`）、代际 `HandleTable`（`Deferred` / C15）、`rcheck` 借用计数侧表；<br>• **`runtime/04`**：单线程双模式 GC——`cyclic`（`KA` 保活/`KB` 访问登记、影子帧链、五类复合根双链表、两遍清扫、同步域退出第 2–7 步）与 `rc_only`（调试版第 5 步精确环检测 `GC_CYCLE_LEAK_DETECTED`、发布版零追踪器裁剪）。 | [`runtime/01`–`04`](../../design/specs/runtime/README.md) | 独立 C 单元测试覆盖全部表项边界与故障路径；审计构建可输出与 `jrt` 同格式的根登记与析构事件流。 |
| **`C99-2` C99 代码生成与 CLI 集成** | 1. 从带类型 Core AST 与 `backend/lower/` 生成可读、确定性的 C99/C11 代码与跨模块 `.jni` 增量头文件（`.h`）防火墙；<br>2. 打通 `jenny build` / `jenny test --backend=c99`（Clang / GCC，Linux / Windows）；<br>3. 首版坚持保守健全基线（不做激进静态消除，留至 `v0.3`）。 | `surface/02`、`P-13` | `benchmarks/seed_10` 与最小 `library/std` 原生编译链接运行通过。 |
| **`C99-3` 双后端黄金差分与消毒器独立复验** | 1. 将全量已放开同步 `spec_corpus` 正例、35 号同步公理语料（含拆除故障注入）与 `seed_10` 编为原生二进制，开启 **ASan / UBSan / LSan**；<br>2. 原生审计输出与 `jrt` 黄金事件流端到端自动差分；<br>3. 验证按需裁剪（无 GC 不链 GC、`rc_only` 发布版不链追踪器），实测回填同步卷 L2 指标。 | `regression_catalog`、`roadmap_v0.2` §5.1 | **目标值（待实测）**：`jrt` $\leftrightarrow$ C99 返回值、故障码与事件流差异 **0**；ASan/UBSan/LSan 报错 **0**；经独立验收线复验通过 → **`v0.2` 正式准出**。 |

---

## 5. `v0.3` / `v0.4` / `v1.0` 衔接纲要

各后续版本的切片详单在其开工前另立专项计划，本节锁定与 `ROADMAP.md` 一致的承接边界与已拍板的历史约束：

| 版本 | 核心里程碑与内容（对齐分版本路线图） | 规范升格与验真门禁 | 详细路线图 |
| :--- | :--- | :--- | :--- |
| **`v0.3`**<br>`Jenny-Std v1` | 1. **表面增量与自定义容器底座（`P-39 v1.2` + 批次 2D）**：`InlineBuf<T, const N>` 定容内联缓冲（`P39-1`）、`iter fn`/`yield` 借用迭代与 `into_iterate(own self)` 消费迭代原位展开（`P-23` 第 3～5 步 + `P39-2`）、枚举底层类型与判别值（`P-18`）、多行/原始字符串与 `StringBuf`/`Format`（`P-06`）；<br>2. **`C02 → R18` C FFI 与同步宿主 PAL（`P-02 v3.2` + `P39-3`，详见[六切片排期计划](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)）**：按 `FFI-1`～`FFI-4` 落地 `ptr<T>` 合并与 `raw(mut) T`、`Phantom<T>`（`P39-3`）、词法 `mask [Unsafe]` + `@unsafe_api`、`std.ffi` 宿主锚定与 6 原语 `E0613`、`@repr(C)`、`extern("C") fn`、`@export_c`、`CStr`/`WCString` 及同步 OS PAL（销项 `BG7`）；<br>3. **第一版官方标准库 `library/std v1`**：按 `CHECKLIST.md` 四阶闭环交付 Wave 1A/1B 容器（含二期 `ArrayVec`/`SmallVec`）、字符串与格式化、同步 `io`/`fs`/`net`/`time`/`env`/`process`、编解码与数学库；可恢复分配 `try_reserve` 一族与 `AllocError`（承接已归档的 [`P-03`](../../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) §5，对接 C99 `try_alloc`）；<br>4. **原生静态消除优化（G2 回收）**：Arena 消检、GC `KA`/`KB`/`E-2`/`E-3` 与成对 `retain`/`release` 消除、`restrict` 导出（`P-11 层一`），须满足**消除前后事件流严格一致**。 | • **`C02` 升格为正式章 `R18`**；<br>• 万步级有状态容器差分 Fuzzing 零内存泄漏；<br>• 首轮同模型跨语言（Jenny vs Rust vs Go）反事实实证与 `clang -O3` vs `rustc -O3` 原生实测（指标均为目标值，待实测）。 | [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) |
| **`v0.4`**<br>`Jenny-Fiber & Concurrency` | 1. **原 v1 阶段 3（M6）规范先行闭环（[`next/02`](../../design/specs/candidate/01_concurrency_and_fiber.md)）**：检查器与 `jrt` `DeterministicSim` 依次落地 `async fn` 状态机与跨挂起点借用（按 M-S1 帧地址恒定，已退役 `E0712`）→ 冷 `Fiber`/`FrameBorrows`/`async mut` 原地借用与取消协议 `(a′)` 及异步帧根审计 → `fiber.scope` 结构化并发、三类投递分流（`E0704`）、`shared` 锁/无锁原子（`P-08`）/超时（`P-09`）/Arena 跨线程移交（`P-21 丙`）及 `SyncContext.block_on`（F8/G-03 已落卷）→ `FiberLocal`/`ThreadLocal` 与域结束第 1 步、2.3 步全闭环（F9/G-04 已退役 `E0706`）；<br>2. **原生并发后端与 `libjenny_rt v2`**：原生无栈异步帧降级、`runtime/05`–`07`（工作窃取 `WorkPool`、时间轮、等待图、双字 CAS `AtomicShared`、异步 I/O 反应器）与并发标准库（`std.sync`/`std.fiber`/异步 `fs`/`net`/`std.fiber.parallel` `P-10`）。 | • **`next/02`、`next/03` 正式升格为现行（全套 19 卷 100% 现行）**；<br>• 35 号公理 74/74 与 `A13-R` 13/13 全 `run` 通过；<br>• `DeterministicSim` 多种子交错枚举 + 多核原生 **ThreadSanitizer (TSan) 零报错**（目标值，待实测）。 | [`roadmap_v0.4.md`](../../roadmap/roadmap_v0.4.md) |
| **`v1.0`**<br>`Jenny-1.0` | 1. `@spin` CTFE（`P-07`）、结构反射 `@meta`（`P-16`）、`std.simd`（`P-11 层二`）、`spindle` 多包工作区与 `jenny-lsp` 1.0；<br>2. 语言规范与 ABI 1.0 稳定冻结；<br>3. 编译器自举（`jennyc` `Stage1 == Stage2`）与 RLVR 训练飞轮 / 多 Agent 软件工厂发布。 | • 全卷安全终审；<br>• `jennyc` 自举等价验真与对外开源仓（`public/`）同步。 | [`roadmap_v1.0.md`](../../roadmap/roadmap_v1.0.md) |

---

## 6. 依赖全景图与历史档案索引

### 6.1 `v0.2` $\rightarrow$ `v1.0` 依赖全景图

```mermaid
flowchart TD
    DONE["已完成基线 (2026-11-22)\nS0-S1 + P-17 + S2.0-S2.2\nP-27/P-28/P-31/P-32 + D209 + 编排器 V1.1.1\nregress 40/40 · spec_corpus 1725/1725"]

    P07D2["前置文档: P-07 附录 D.2 + 批次 2B'"]
    S23["S2.3 Arena 区域存储域\n(next/04 · 品牌/KR/arena []T)"]
    P26["独立小切片: P-26 结构体字段可见性"]
    P04["前置提案: P-04 v4 拍板 (批次 2C)"]
    S24["S2.4 GC 统一 RC 与弱引用\n(next/03 · gc_policy)"]
    S25["S2.5 GC 隐式守卫 KA / KB\n(首版不做静态消除)"]
    S26["S2.6 共用降级层 backend/lower/\n根布局 + trace_fn/detach_fn 独立审计"]
    S27["S2.7 后备追踪 + 同步域结束 2-7 步\n+ rc_only 环检测"]
    S28["S2.8 阶段 S2 独立复验\nnext/07, 05, 04 升现行"]
    SC["切片 C: D41 局部双向约束求解器重构\n(不改语义 · C99-0 前合入)"]

    C990["C99-0: P-01 §4 物理 ABI + 共用降级层贯通"]
    C991["C99-1: libjenny_rt v1 (runtime/01-04)"]
    C992["C99-2: C99 代码生成与 CLI 集成"]
    C993["C99-3: jrt vs C99 黄金差分 + ASan/UBSan/LSan\n【v0.2 正式准出】"]

    V03["v0.3 Jenny-Std v1\n批次 2D + next/06 FFI + library/std v1\n+ 静态消除优化 + 首轮跨语言实证"]
    V04["v0.4 Jenny-Fiber & Concurrency\nnext/02, 03 升现行 + DeterministicSim\n+ libjenny_rt v2 + TSan 门禁"]
    V10["v1.0 Jenny-1.0\n@spin/@meta/SIMD + 1.0 冻结 + jennyc 自举"]

    DONE --> P07D2 --> S23 --> P26
    S23 --> P04 --> S24 --> S25 --> S26 --> S27 --> S28
    P26 -.-> S28
    S28 ==> C990 --> C991 --> C992 --> C993
    SC ==> C990
    C993 ==> V03 ==> V04 ==> V10
```

### 6.2 现行配套文档与历史档案索引

| 类别 | 文档 | 职责 |
| :--- | :--- | :--- |
| **现行收官计划** | [`s2_closure_execution_plan.md`](./s2_closure_execution_plan.md) | 阶段 `S2` 剩余收官四波次执行计划（Wave 0 清障与规范卡口 → Wave 1 `S2.3`+`P-26`+`P-29` → Wave 2 `S2.4`–`S2.7` → Wave 3 `S2.8`） |
| **现行 C99 专项计划** | [`2026-12-07_m0_2_3_c99_backend_plan.md`](./2026-12-07_m0_2_3_c99_backend_plan.md) | `M0.2.3` 第一版 C99 原生后端与单线程同步运行时（`libjenny_rt v1`）详细开发计划（前置 `P40-Land` + 6 切片 `C99-1a/1b/0/2a/2b/3` + `E48`～`E50` + `C99-Q1`～`Q4`） |
| **现行衔接排期** | [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md) | `C99-0` 前红牌清零（`D381`+`D386`）与 `v0.3` 入口 `M0.3.1` 集中落地 `P-02 v3.2` / `P-39 v1.2` 六切片排期计划 |
| **现行配套计划** | [`stage2_proposal_integration_plan.md`](./stage2_proposal_integration_plan.md) | 阶段 2 提案分批并入细则（批次 2B′ `P-07 §3.3/§3.4`、批次 2C `P-04 v4` 仍用于 `S2.3`–`S2.7`） |
| **现行配套计划** | [`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md) | `next/02`–`05` 全卷复审与跨卷一致性成熟化门槛 |
| **现行配套指南** | [`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md) | `S2.3` → C99 后端工程防坑指南与结构收敛红线 |
| **现行编排设计** | [`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md) | 顶层 `tools/orchestrator.ts`（V1.1.1 / V2）异构 Agent 编排设计 |
| **现行语义参考** | [`m2b_reference_execution_semantics.md`](./m2b_reference_execution_semantics.md) | `compiler/runtime/jrt.ts` 与 `backend/js/gen.ts` 动态语义对照表 |
| **持续维护台账** | [`docs/ledger/compiler.md`](../../ledger/compiler.md) · [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) | 编译器延迟问题/临时措施台账；规范缺口与论证状态总台账 |
| **历史原件归档** | [`archive/next_full_implementation_plan_v1.md`](./next_full_implementation_plan_v1.md) | 2026-10-29 旧版总计划（保留 §7 `F3`–`F10`/`G1`–`G2`、§8 `S1-1`–`S1-13`/`J1`–`J5` 等原始裁定文本） |
| **历史阶段归档** | [`docs/plan/archive/`](./) | 已验收完成的 `MVP`、`C1`–`C3`、`M2b-1`、`S1`–`S2.2`、设计卡与决策单归档 |
