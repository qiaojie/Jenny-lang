# 批次 `B-20261219-front-r2p-impl-provider-table` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261219-front-r2p-impl-provider-table | 前端重构前置单 R2p：统一只读提供者解析表 ImplProviderTable 生产与五层消费同批切换（P1–P4 闭环） | — | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261219-front-r2p-impl-provider-table | [交接单](../../../handoff/T-20261219-front-r2p-impl-provider-table.md) · [流水](runs/T-20261219-front-r2p-impl-provider-table.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

*当前无问题登记。*
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

*当前无人工决策记录。*
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **上位依据**：[`docs/plan/2026-12-19_impl_provider_table_design.md`](../../../plan/2026-12-19_impl_provider_table_design.md)（2026-12-19 用户拍板 **P1–P5 全选 A**）。
- **定位与目标**：按 **P5 = A** 在 `R2a` 与 `R2b` 之间插入的独立架构清债单（`R2b` 已由开跑前门禁锁定至本单验收合入），**同批完成**中立层 `ImplProviderTable`（+ `impl_pat.ts` 下沉过 `E43`）的生产与全部 5 层消费切换（检查器/蓝图/CTFE、借用/效果/GC、`lower`/C99、`gen`/`jrt`、`fv`），彻底删除全仓 14 处自行推算提供者的重复逻辑并用 `E43` 常驻守卫锁死（只剩 `sema/impl_providers.ts` 1 个文件），同步落地 P1–P4 规范与关闭关联台账（`G-66`、`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`–`D531`）。
- **后续衔接**：本单验收合入 `develop` 后，在 `R2b` 交接单勾选开跑前门禁并通过 `node tools/orchestrator.ts decide T-20261218-front-r2b-phase3-derived-tables --choice A` 放行 `B-20261218-front-r2-two-phase-ast` 剩余 `R2b → R2c`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未产生执行日志。*
<!-- ORCH:END:human_log -->
