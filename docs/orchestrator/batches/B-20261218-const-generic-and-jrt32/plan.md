# 批次 `B-20261218-const-generic-and-jrt32` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-d488-jrt-target-bits-retire-t25 | D488：jrt 按目标字长建模 isize/usize 并彻底退役临时措施 T25（恢复 3 处 32 位双端差分） | — | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261218-d488-jrt-target-bits-retire-t25 | [交接单](../../../handoff/T-20261218-d488-jrt-target-bits-retire-t25.md) · [流水](runs/T-20261218-d488-jrt-target-bits-retire-t25.md) |
| T-20261218-d517-d519-const-param-default-closure | D517 + D519：Trait 默认体与 jrt 闭包体完整可见外层常量泛型形参 | T-20261218-d488-jrt-target-bits-retire-t25 | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261218-d517-d519-const-param-default-closure | [交接单](../../../handoff/T-20261218-d517-d519-const-param-default-closure.md) · [流水](runs/T-20261218-d517-d519-const-param-default-closure.md) |
| T-20261218-d520-const-generic-arg-typing | D520：非 isize 常量泛型实参按形参声明类型定型并双端按类型传递 | T-20261218-d517-d519-const-param-default-closure | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261218-d520-const-generic-arg-typing | [交接单](../../../handoff/T-20261218-d520-const-generic-arg-typing.md) · [流水](runs/T-20261218-d520-const-generic-arg-typing.md) |
| T-20261218-d518-trait-method-generic-rename | D518：impl Trait 方法级泛型形参按位置对应与 R03 明文补齐 | T-20261218-d520-const-generic-arg-typing | agy-code → claude-acceptance | 待开工 | 待开工 | 待执行 | orch/T-20261218-d518-trait-method-generic-rename | [交接单](../../../handoff/T-20261218-d518-trait-method-generic-rename.md) · [流水](runs/T-20261218-d518-trait-method-generic-rename.md) |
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

- **背景与目标**：集中清扫 32 位 `jrt` 目标字长缺口（同时**彻底退役临时措施 `T25`**，令全仓编译器源码 `TEMP` 归零）与近期 `D496` 验收挖出的全部 4 条常量泛型/Trait 签名基线缺陷：
  1. **`D488` + 退役 `T25`**（`T-20261218-d488-jrt-target-bits-retire-t25`）：为 `jrt` 补齐 `targetPtrBytes`（4/8）建模，恢复 `c99_diff.ts` 全部 3 处 32 位双端黄金差分并摘除 `// TEMP(T25)`；
  2. **`D517` + `D519`**（`T-20261218-d517-d519-const-param-default-closure`）：Trait 默认体未覆写时统一绑定 Trait 级常量形参，`jrt` 闭包体透传外层常量形参，顺手补齐 `D496` 验收遗留回归锁（`H13a`/`H04a`）；
  3. **`D520`**（`T-20261218-d520-const-generic-arg-typing`）：非 `isize` 常量泛型实参在检查期按声明类型定型并在双后端按类型传递；
  4. **`D518`**（`T-20261218-d518-trait-method-generic-rename`）：按 2026-12-18 用户拍板选 A，在 `R03` 补明文允许 `impl Trait` 方法级泛型形参按位置改名，并修复 `decl_rules.ts#sigCompat` 按位置对应（含互换名防串名）。
- **排程建议**：本批涉及 `backend/js/gen.ts` 与 `decl_check`，建议在 **`B-20261218-front-r2-two-phase-ast`（`R2c`）合入 `develop` 后**启动（或与 `R3` 错开执行，避免同碰 `backend/js/gen.ts`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未产生执行日志。*
<!-- ORCH:END:human_log -->
