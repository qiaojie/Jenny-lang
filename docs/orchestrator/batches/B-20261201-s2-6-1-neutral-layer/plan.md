# 批次 `B-20261201-s2-6-1-neutral-layer` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-6-1-neutral-layer | S2.6-1 中立层下沉（type_names / bound_alias / predicates → sema/，抽 core/gc_type.ts 与 sema/type_subst.ts）与 E43 导入方向守卫（纯重构） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261201-s2-6-1-neutral-layer | [交接单](../../../handoff/T-20261201-s2-6-1-neutral-layer.md) · [流水](runs/T-20261201-s2-6-1-neutral-layer.md) |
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

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.6` 四单里的第 1 单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；不走第 0 步，结构设计卡已经验收。用户 2026-11-30 确认的拆单是：本单 → `S2.6-2a` 与 `S2.6-2b` 并行 → `S2.6-3`。2a、2b 的交接单在本单合入后起草。本单与 `B3`（[`B-20261201-formal-b3-gc-teardown-k7`](../B-20261201-formal-b3-gc-teardown-k7/plan.md)）零文件重叠，可以同时跑；不过本机只有 2 核，同时跑两批都会变慢。

#### 任务：`T-20261201-s2-6-1-neutral-layer` —— 先把降级层要用的纯语义模块挪到中立位置，再装上导入方向守卫

- **要解决什么问题？**
  - 后面要新建的共用降级层 `backend/lower/` 需要一些纯语义工具：类型唯一名、约束别名展开、“可能含强 `gc`”这类谓词、类型代换。
  - 这些工具现在放在检查器目录 `verify/` 里。降级层如果直接导入 `verify/`，后端就会和检查器缠在一起，以后加 C99 后端也会被牵连。
- **打算怎么做？**
  - **挪位置：** 把 3 个文件整体挪到 `sema/`，从两个文件里各抽出一小块单独成文件（`core/gc_type.ts`、`sema/type_subst.ts`），全仓约 38 个文件改导入路径，不留旧路径转发。
  - **加守卫：** 新增回归项 `E43`（`lower_import_guard.ts`），守住几条方向规则：降级层不准导入检查器、各后端和运行时；运行时 GC 文件不准导入编译器源码；`core/` 不准导入 `sema/` 等。
- **会有什么影响？**
  - 纯重构，程序行为和诊断零变化（`impact_scan` 须为 0）。
  - 回归从 42 项变为 43 项。
  - 改到了 `state_reset.ts`，所以实施方自检要跑 `--full --with-cli`。
- **不做什么？** 不建 `backend/lower/`，不改 `runtime/`，不改 `gen.ts` 的逻辑（这些归后续三单）。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-s2-6-1-neutral-layer`。

#### 详细文档链接
- 交接单：[T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)
- 结构设计卡：[s2_6_lower_layer_design.md](../../../plan/s2_6_lower_layer_design.md) §1.4、§3.4、§7.1

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-6-1-neutral-layer · S2.6-1 中立层下沉（type_names / bound_alias / predicates → sema/，抽 core/gc_type.ts 与 sema/type_subst.ts）与 E43 导入方向守卫（纯重构）

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-6-1-neutral-layer.md) · [交接单](../../../handoff/T-20261201-s2-6-1-neutral-layer.md) · [详细流水](runs/T-20261201-s2-6-1-neutral-layer.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
