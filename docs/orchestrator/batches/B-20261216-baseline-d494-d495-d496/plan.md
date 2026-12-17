# 批次 `B-20261216-baseline-d494-d495-d496` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261216-d494-alias-head-args | D494：指向已实例化泛型的别名作类型头保留类型实参（双后端闭环） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261216-d494-alias-head-args | [交接单](../../../handoff/T-20261216-d494-alias-head-args.md) · [流水](runs/T-20261216-d494-alias-head-args.md) |
| T-20261216-d495-fn-type-impl-overlap | D495：impl 目标重叠判定与诊断打印计入函数类型形参模态与错误域 | T-20261216-d494-alias-head-args | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261216-d495-fn-type-impl-overlap | [交接单](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md) · [流水](runs/T-20261216-d495-fn-type-impl-overlap.md) |
| T-20261216-d496-trait-const-param-rebind | D496：Trait 继承契约补齐方法级常量泛型形参按位置重绑定 | T-20261216-d495-fn-type-impl-overlap | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261216-d496-trait-const-param-rebind | [交接单](../../../handoff/T-20261216-d496-trait-const-param-rebind.md) · [流水](runs/T-20261216-d496-trait-const-param-rebind.md) |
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

- **背景与目标**：清理 `S3-Spin-4` 验收过程中挖出的 3 条独立于 `.jni`/`.jn` 声明重构的主干基线缺陷——🔴 Major **`D494`**（指向已实例化泛型的别名作类型头丢实参）、🟡 Minor **`D495`**（`impl` 重叠判定忽略函数类型形参模态与错误域）、🟡 Minor **`D496`**（Trait 继承契约未重绑方法级 `const` 形参）。
- **启动前提**：等待 `B-20261216-front-r0-r1` 的第 1 单 **`R0`**（`T-20261216-front-r0-ledger-stdmath`）合入 `develop`（将 `D494`–`D496` 台账卡片与复现探针迁回主线）后即可起跑，与 `R1-1`/`R1-2` 物理零文件重叠。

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
#### T-20261216-d494-alias-head-args · D494：指向已实例化泛型的别名作类型头保留类型实参（双后端闭环）

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [交接单](../../../handoff/T-20261216-d494-alias-head-args.md) · [详细流水](runs/T-20261216-d494-alias-head-args.md)
- **需你留意的任务事项**：无。

#### T-20261216-d495-fn-type-impl-overlap · D495：impl 目标重叠判定与诊断打印计入函数类型形参模态与错误域

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d495-fn-type-impl-overlap.md) · [交接单](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md) · [详细流水](runs/T-20261216-d495-fn-type-impl-overlap.md)
- **需你留意的任务事项**：无。

#### T-20261216-d496-trait-const-param-rebind · D496：Trait 继承契约补齐方法级常量泛型形参按位置重绑定

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d496-trait-const-param-rebind.md) · [交接单](../../../handoff/T-20261216-d496-trait-const-param-rebind.md) · [详细流水](runs/T-20261216-d496-trait-const-param-rebind.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
