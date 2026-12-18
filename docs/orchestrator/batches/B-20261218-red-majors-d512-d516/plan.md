# 批次 `B-20261218-red-majors-d512-d516` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-d512-jrt-rpat-slice-dyn | D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261218-d512-jrt-rpat-slice-dyn | [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md) |
| T-20261218-d516-trait-contract-const-shadow | D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量 | T-20261218-d512-jrt-rpat-slice-dyn | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261218-d516-trait-contract-const-shadow | [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [流水](runs/T-20261218-d516-trait-contract-const-shadow.md) |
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

- **背景与目标**：清理全仓仅剩的 2 条与前端重构正交的 🔴 Major 基线缺陷（另 1 条 🔴 Major `D493` 已排入 `R2c` 彻底关闭），实现全仓 🔴 Major 缺陷清零目标的前置清扫：
  1. **`D512`**（`T-20261218-d512-jrt-rpat-slice-dyn`）：修复 `jrt` 运行期 `matchRPat` 与 `backend/js/gen.ts#rpatCode` 不区分只读/可变切片、将 `dyn` 等目标发射为无条件 `any` 的静默错派问题，并穷尽审计剩余 `any` 兜底；
  2. **`D516`**（`T-20261218-d516-trait-contract-const-shadow`）：修复 `backend/js/gen.ts` 与 `backend/c99/emit_expr.ts` 对带 `declKey` 的 `IdentExpr` 先按裸名查局部/常量形参导致 Trait 契约引用的模块常量被 `impl` 同名形参劫持的健全性问题。
- **并行说明**：本批仅触碰 `compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/c99/emit_expr.ts` 及单测/台账，与 `B-20261218-front-r2-two-phase-ast` 的 `R2a`/`R2b` 物理零文件冲突；建议在 `R2a`/`R2b` 期间先完成本批合入（避免与 `R2c` 同碰 `backend/js/gen.ts`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261218-d512-jrt-rpat-slice-dyn · D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md) · [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [详细流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md)
- **需你留意的任务事项**：无。

#### T-20261218-d516-trait-contract-const-shadow · D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d516-trait-contract-const-shadow.md) · [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [详细流水](runs/T-20261218-d516-trait-contract-const-shadow.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
