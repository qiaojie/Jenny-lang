# 批次 `B-20261128-next00-matrix-sync` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-next00-matrix-sync | next/00 §1.7.1 构造器组合矩阵规范回填（D126 ①、G-45），同步 Predicates.lean 清零 FM01（formal_lags 10 → 0） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 未开始 | orch/T-20261128-next00-matrix-sync | [交接单](../../../handoff/T-20261128-next00-matrix-sync.md) · [流水](runs/T-20261128-next00-matrix-sync.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 出口前置的**规范与形式化同步**，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；不带第 0 步，实施 60 分钟、验收 45 分钟。可与 `S2.4-1` 并行。

#### 任务：`T-20261128-next00-matrix-sync` —— 把两条早已拍板的矩阵口径写回 next/00，顺手清掉形式化的 10 条滞后豁免

- **要解决什么问题？** next/00 §1.7.1 构造器组合矩阵有两处措辞落后于裁定：① `handle` / `borrow` 套 `dyn` / `fn` 你 2026-11-17 定为 `E0203`（`D126` ①），矩阵还写 `E0304`；② `arena` 套含视图的结构体你今天定为 `E0327`（`G-45`），矩阵还写 `E0203`。编译器两处都已经按裁定报码，只是规范没跟上；形式化模型为了守规范原文，只好挂了 10 条“形式化滞后”豁免（`FM01`）。这 10 条不清零，Wave 2 不能出口。
- **打算怎么改？** 改 next/00 矩阵和 next/08 两处措辞；`Predicates.lean` 对应 10 格改成 `E0203`、重新导出向量；删掉 10 条豁免；缺的语料补齐。
- **会有什么影响？** 编译器零改动，全仓诊断零变化（`impact_scan` 两遍都应为零）；`formal_lags` 从 10 变 0。
- **不做什么？** 不碰 vNext 各行的漏检（`D126` ②）和 `gc` 相关规范（`S2.4-1` 在改）。

#### 开跑前需要你确认

无，口径都已拍板。注意执行机要有 Lean 工具链（`elan` `v4.35.0`）。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-next00-matrix-sync`。

#### 详细文档链接
- 交接单：[T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)
- 台账：[`D126`](../../../ledger/compiler.md#d126)、[`G-45`](../../../ledger/spec_gap_ledger.md)、[`FM01`](../../../ledger/formal.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
