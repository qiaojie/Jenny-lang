# 批次 `B-20261216-d491-c99-const-recv-method` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261216-d491-c99-const-recv-method | D491：根治 C99 emit_call.ts 静态类型头分支劫持常量/无载变体值接收者与实参二次求值漏洞 | — | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261216-d491-c99-const-recv-method | [交接单](../../../handoff/T-20261216-d491-c99-const-recv-method.md) · [流水](runs/T-20261216-d491-c99-const-recv-method.md) |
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

- **背景与目标**：解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod` 合入 `D487` 后暴露的第二个 C99 后端缺陷（`D491`：`PI.to_degrees().approx_eq(180.0, 1e-12)` 报 `MISSING_SELF_RECV`）。根因为 `compiler/src/backend/c99/emit_call.ts` `2b` 静态类型头分支用 `tryExtractStaticTypePath` 捕获了模块常量/关联常量/枚举与错误无载变体等所有非局部变量值接收者，且未过滤 `isSelf` 实例方法、并在确认命中静态目标前提前求值实参。
- **修法**：在 `emit_call.ts` `2b` 入口排除已定型值接收者（`targetExpr.ty !== undefined`）与模块常量头，叠加 `!isSelf` 过滤并杜绝落空回退前的提前实参求值；同步复核 `emit_agg.ts` L152–246 同类入口；补齐 `E50` 双后端黄金差分回归（含副作用实参单次求值锁与 32 位代码生成校验）并完成撤回变异击杀自证。
- **验收并入后续**：本单验收合入本地 `develop` 并推送后，将 `develop` 合并入 `std/s1-1-cmp-math` 并推送，**同时将 `std/s1-1-cmp-math` 合并入 worktree 分支 `orch/T-20261215-s1-1-math-mod`**，随后执行 `node tools/orchestrator.ts retry T-20261215-s1-1-math-mod` 续跑即可。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未产生执行日志。*
<!-- ORCH:END:human_log -->
