# 批次 `B-20261205-spec-clean-cutover` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-spec-clean-cutover | Spec-Clean-Cutover：正式规范全仓切流、G-56～G-58 落地、17 章零债锁死与旧目录拆除 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/5） | orch/T-20261205-spec-clean-cutover | [交接单](../../../handoff/T-20261205-spec-clean-cutover.md) · [流水](runs/T-20261205-spec-clean-cutover.md) |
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

- **这批做什么**：完成 `v0.2` 规范归档与净版重排四步走的最后一步 **第 4 单 `Spec-Clean-Cutover`**（单任务收官批次）：
  1. 落地您于 2026-12-05 全选 A 拍板的 3 项小修订（`G-56` 全局 `static` 常量措辞清理、`G-57` `R02 §6` `??` 空位特例修订、`G-58` 4 处 `R03 §3.2 → §2.2` 更正）；
  2. 将编译器 4 个单一真值源同步脚本（`ebnf_sync`、`diagnostics/registry_sync`、`attributes/registry_sync`、`builtin_sync`）、`library/builtin/*.jni` 溯源标注、`spec_audit.ts`（全部 17 正式章 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` 硬门禁 + 新版 D1 跨章/防旧卷回流校验）、3 份阻断单测、形式化向量 `specRef` 与工具提示词全面切流至 `docs/design/specs/reference/`（与 `candidate/`），重跑四大 `*-sync` 验真零语义漂移；
  3. 重写 `docs/design/specs/README.md`，按 `SC0-Q6 = A` 将全仓 81 份非归档文档的 780 处旧规范链接精准分流（活入口切新章、历史推演/旧底稿指归档），随后 `git rm -r docs/design/specs/{core,surface,next}` 彻底拆除旧目录；
  4. 同步关闭 `docs/ledger/spec_gap_ledger.md` 中的 `G-05`、`G-55`、`G-56`、`G-57`、`G-58`（验收线通过时还将用刚落地的 `todo.md` 规则自动勾选 `docs/plan/todo.md` 对应条目），并刷新 `MEMORY.md` §1 与关联计划尾注。
- **为什么设 `step0_required: false`**：全部 7 项架构/切流拍板（`SC0-Q1`–`SC0-Q7 = A`）、3 项措辞拍板（`G-56`–`G-58 = A`）、精确代码行号与全仓链接分流清单均已在交接单与 `spec_clean_outline_and_mapping.md` 中冻结，且不涉及任何语言语义或 AST 变更。
- **开跑前提醒**：本批次 `base_branch` 为 `origin/develop`，请先将本地 `develop`（包含工具单 `04043902` 与本批次文件）推送到远端 `develop` 后再运行 `node tools/orchestrator.ts run B-20261205-spec-clean-cutover`。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-spec-clean-cutover · Spec-Clean-Cutover：正式规范全仓切流、G-56～G-58 落地、17 章零债锁死与旧目录拆除

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-spec-clean-cutover.md) · [交接单](../../../handoff/T-20261205-spec-clean-cutover.md) · [详细流水](runs/T-20261205-spec-clean-cutover.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
