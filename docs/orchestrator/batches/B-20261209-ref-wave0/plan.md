# 批次 `B-20261209-ref-wave0` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261209-ref-0-guards-and-win-regress | Ref-0：patch_census 补盲、SemaDiagnostic 归位、Windows 回归 5 脚本兼容与架构图纸抽检 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261209-ref-0-guards-and-win-regress | [交接单](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md) · [流水](runs/T-20261209-ref-0-guards-and-win-regress.md) |
| T-20261209-ref-1a-d424-t22-todyn | Ref-1a：compat.ts 补挂 heap T -> dyn Trait ToDyn 链，关闭 D424 并退役 T22 | T-20261209-ref-0-guards-and-win-regress | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261209-ref-1a-d424-t22-todyn | [交接单](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md) · [流水](runs/T-20261209-ref-1a-d424-t22-todyn.md) |
| T-20261209-ref-1b-d413-t20-agg-dyn-layout | Ref-1b：按 REF-Q1=A 统一聚合内栈 dyn 2P 布局，关闭 D413 并退役 T20 | T-20261209-ref-1a-d424-t22-todyn | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout | [交接单](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [流水](runs/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) |
| T-20261209-ref-1d-d412-d419-const-eval | Ref-1d：编译期整型常量求值收敛至中立层 sema/const_eval.ts（关闭 D412 + D419） | T-20261209-ref-1b-d413-t20-agg-dyn-layout | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261209-ref-1d-d412-d419-const-eval | [交接单](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md) · [流水](runs/T-20261209-ref-1d-d412-d419-const-eval.md) |
| T-20261209-ref-4a-d393-solver-linear | Ref-4a：根治 solver.ts 左深二元链 O(N^3) 性能退化并补齐 E38 守卫（关闭 D393） | T-20261209-ref-1d-d412-d419-const-eval | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261209-ref-4a-d393-solver-linear | [交接单](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md) · [流水](runs/T-20261209-ref-4a-d393-solver-linear.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`v0.2` 出口条件已全部满足（`33eed879`），《编译器架构巩固、定向重构与 `v0.3`/`v0.4` 前置排雷执行计划》`v2`（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)）已按评审附录 A 与您的拍板（`REF-Q1 = A`、`REF-Q2 = B`、`REF-Q3 = B`）定案。本批次为第一波短平快地基与清债波次（**批 A**），与纯编排工具批 **批 A′（`B-20261209-std-found-4`）零文件冲突，可同时并行启动**。
- **5 张单子逐一做什么（串行顺序，每单边界极清晰）**：
  1. **`Ref-0`（基础设施与监控补盲）**：把 `patch_census.py` 扩展覆盖 `backend/c99/`、`backend/lower/`、`verify/{gc,arena}/`（补齐 2.6 万行盲区），把 `SemaDiagnostic` 纯类型归位到 `diagnostics/sema_diag.ts`，修平 Windows 本地跑 `regress.ts` 的 5 处脚本路径/后缀兼容问题，并顺手抽检核对 `329868cc` 重写的 `compiler_architecture_guide.md`；**不改语言语义、不改 `runtime/c99/`**。
  2. **`Ref-1a`（退役 `T22`、关闭 `D424`）**：在 `compat.ts` 为 `heap T -> dyn Trait` 补挂 `ToDyn` 隐式转换链，删掉 `mono.ts` 与 `c99/emit_expr.ts` 两处临时补偿，为 `P-06 v2` 的 `mut dyn FmtWrite` 排雷。
  3. **`Ref-1b`（按 `REF-Q1 = A` 退役 `T20`、关闭 `D413`）**：向现行 `R03 §2.2` 看齐，放开聚合字段/载荷内栈 `dyn` 的 `2P` 布局求 `sizeof`/`alignof`（顶层裸 `dyn` 仍报 `E0340`），彻底删掉 `allowStackDynInAggregate` 开关与 5 处 `TEMP(T20)`，为 `FFI-3` `@repr(C)` 与 `P-06 v2` 排雷。
  4. **`Ref-1d`（收敛编译期整型常量求值，关闭 `D412` + `D419`）**：第 0 步先出设计卡，把三份平行整型求值器（`ctfe.ts`、`gen.ts`、`type_id.ts`）统一收敛到中立层 `sema/const_eval.ts`（纳入 `E43` 双向守卫），并按模块 `DeclKey` 解析常量根治 `D419` 同包同名 `const K` 误报 `E0344`，为 `P-39` `InlineBuf<T, const N>` 与 `P-18` 枚举判别值排雷。
  5. **`Ref-4a`（根治 `D393` 左深链 $O(N^3)$ 性能雷）**：第 0 步先出设计卡证明零诊断变化，把 `solver.ts` 对左深二元链的重复收集压至线性 $O(N)$，并在 `E38`（`check_perf_guard.ts`）新增 2 条动态生成的深链性能守卫锁。
- **明确不做什么**：本批不做 `D414`/`T21`（已按 `REF-Q2 = B` 并入下一批 `Std-Found-2a`）、不做 `D420`（属规则变更另走提案）、不做 `D437`（待口径裁定）、不做 `runtime/c99/` Wasm 修改、不做 `jrt`/`gen` 拆分（`REF-Q3 = B` 延后）。
- **开跑前置**：请审阅本节并推送 `develop`，随后启动 `node tools/orchestrator.ts run B-20261209-ref-wave0`（可同步启动并行批 `B-20261209-std-found-4`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261209-ref-0-guards-and-win-regress · Ref-0：patch_census 补盲、SemaDiagnostic 归位、Windows 回归 5 脚本兼容与架构图纸抽检

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-0-guards-and-win-regress.md) · [交接单](../../../handoff/T-20261209-ref-0-guards-and-win-regress.md) · [详细流水](runs/T-20261209-ref-0-guards-and-win-regress.md)
- **需你留意的任务事项**：无。

#### T-20261209-ref-1a-d424-t22-todyn · Ref-1a：compat.ts 补挂 heap T -> dyn Trait ToDyn 链，关闭 D424 并退役 T22

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1a-d424-t22-todyn.md) · [交接单](../../../handoff/T-20261209-ref-1a-d424-t22-todyn.md) · [详细流水](runs/T-20261209-ref-1a-d424-t22-todyn.md)
- **需你留意的任务事项**：无。

#### T-20261209-ref-1b-d413-t20-agg-dyn-layout · Ref-1b：按 REF-Q1=A 统一聚合内栈 dyn 2P 布局，关闭 D413 并退役 T20

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [交接单](../../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md) · [详细流水](runs/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)
- **需你留意的任务事项**：无。

#### T-20261209-ref-1d-d412-d419-const-eval · Ref-1d：编译期整型常量求值收敛至中立层 sema/const_eval.ts（关闭 D412 + D419）

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md) · [交接单](../../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md) · [详细流水](runs/T-20261209-ref-1d-d412-d419-const-eval.md)
- **需你留意的任务事项**：无。

#### T-20261209-ref-4a-d393-solver-linear · Ref-4a：根治 solver.ts 左深二元链 O(N^3) 性能退化并补齐 E38 守卫（关闭 D393）

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261209-ref-4a-d393-solver-linear.md) · [交接单](../../../handoff/T-20261209-ref-4a-d393-solver-linear.md) · [详细流水](runs/T-20261209-ref-4a-d393-solver-linear.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
