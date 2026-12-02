# 批次 `B-20261202-s2-8-z-closeout` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-s2-8-z-promotion-closeout | S2.8-Z 汇合收官：next/08 状态翻转（含 ARENA_STALE_ACCESS）、全量门禁复验与 next/07·05·04 三卷正式升格现行（Wave 3 出口） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 未开始 | orch/T-20261202-s2-8-z-promotion-closeout | [交接单](../../../handoff/T-20261202-s2-8-z-promotion-closeout.md) · [流水](runs/T-20261202-s2-8-z-promotion-closeout.md) |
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

| 决策单 | 所属任务 | 问题摘要 | 状态 | 结论 |
| :-- | :-- | :-- | :-- | :-- |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **启动时机（重要汇合门禁）**：**请勿在三路前置合入前提前启动本批次！** 必须等以下三批全部合入 `develop` 并推送到远端后，再运行本批次：
  1. [`B-20261202-s2-8-prep`](../B-20261202-s2-8-prep/plan.md)（`S2.8-1`～`S2.8-4` 四卷清理与绕检补齐）；
  2. [`B-20261202-d342-shell-implicit-move`](../B-20261202-d342-shell-implicit-move/plan.md)（关闭 `D342`）；
  3. [`B-20261202-builtin-prep`](../B-20261202-builtin-prep/plan.md)（关闭 `D335`/`D337`/`D338`）。
- **这批做什么**：翻转 `next/08` 中三卷对应诊断码与故障状态为“现行”（含 `ARENA_STALE_ACCESS` 与 4 个共享码，`Q7 = A`），把 `next/07`、`next/05`、`next/04` 正式升格为“现行”，并由独立验收线执行四域交叉留出探针与全量门禁复验，签发阶段 2 / Wave 3 正式准出报告（合入后即解锁 [`T-20261202-spec-archive-v02`](../../../handoff/T-20261202-spec-archive-v02.md) 规范归档与净版重排，以及 `M0.2.3` C99 原生后端）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->
