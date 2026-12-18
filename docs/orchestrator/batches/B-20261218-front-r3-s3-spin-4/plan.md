# 批次 `B-20261218-front-r3-s3-spin-4` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-front-r3-s3-spin-4-spin-fn-for-spun | 前端重构 R3：基于 CanonicalModule + Phase 3 新架构新开分支移植并闭环 S3-Spin-4 | — | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261218-front-r3-s3-spin-4-spin-fn-for-spun | [交接单](../../../handoff/T-20261218-front-r3-s3-spin-4-spin-fn-for-spun.md) · [流水](runs/T-20261218-front-r3-s3-spin-4-spin-fn-for-spun.md) |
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

- **启动前提（硬前置）**：须等 Wave 2 批次 **`B-20261218-front-r2-two-phase-ast`（`R2a → R2b → R2c`）全部合入并推送 `origin/develop`** 后方可起跑。
- **核心目标**：从 `R2c` 后的最新 `develop` **新开干净分支**移植并闭环 `S3-Spin-4`（取代已暂停的旧分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`），删除原 `spin_weaver.ts` 自拼 `.jni`/`.jn` 模板逻辑，直接接入 `CanonicalModule` + Phase 3 五步管线与两层 `SpinTemplateTable`（`exports` + `closure`），根治 `S10②` 与 `F18`–`F21`，完成 `P-30 v2` 与 `R19` 专章闭环，直接解锁 `P-16 v2.2` 与 `P-29b v1.2`。
- **后续衔接**：本批收官后推进 Wave 4（`R2d` `.jnsum` v3 磁盘增量缓存），并全面解锁 `P-16 v2.2` / `P-29b v1.2` 主线。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未产生执行日志。*
<!-- ORCH:END:human_log -->
