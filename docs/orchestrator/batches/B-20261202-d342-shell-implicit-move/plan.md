# 批次 `B-20261202-d342-shell-implicit-move` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-d342-shell-implicit-move | 根治 D342（🔴 Major）：控制流壳（if/match/catch）与可空短路（?? / coalesce）隐式移交 UniqueMove 绑定的所有权消费收口 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261202-d342-shell-implicit-move | [交接单](../../../handoff/T-20261202-d342-shell-implicit-move.md) · [流水](runs/T-20261202-d342-shell-implicit-move.md) |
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

- **这批解决什么问题**：关闭 Wave 3 `S2.8-Z` 出口前必须清零的基线 🔴 Major 内存健全性缺陷 **[`D342`](../../../ledger/compiler.md#d342)**——现行 `ownership_checker.ts` 在产值控制流壳（`if`/`match`/`catch`，含只读借用实参位如 `peek(if c { r1 } else { r2 })` 与 `return if c { r1 } else { r2 }`）及可空合并短路（`o1 ?? r2`、`o ?? return ...`）处未按消费/返回规则校验 `UniqueMove` 具名绑定，导致漏写 `own` 或返回只读形参时 `check` 零诊断放行、`jrt` 触发 `[READ_MOVED]` 或 `[DOUBLE_DROP]`。
- **用户已定口径（方案 A）**：非返回消费/产值位缺 `own` 统一报 `E0211`；`return` 壳臂尾对齐 `return r1` 免写 `own`（拥有绑定置 `Moved` 走 $\phi$-Join，非拥有绑定报 `E0211`）。
- **并发安全性**：仅触碰 `ownership_checker.ts` 消费/分支段落，与 `B-20261202-s2-8-prep` 100% 零冲突；建议现在与 `S2.8-prep` 及 `Builtin-Prep-1`/`2` 并行开跑（抢在 `Builtin-Prep-3` 之前合入）。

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
#### T-20261202-d342-shell-implicit-move · 根治 D342（🔴 Major）：控制流壳（if/match/catch）与可空短路（?? / coalesce）隐式移交 UniqueMove 绑定的所有权消费收口

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-d342-shell-implicit-move.md) · [交接单](../../../handoff/T-20261202-d342-shell-implicit-move.md) · [详细流水](runs/T-20261202-d342-shell-implicit-move.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
