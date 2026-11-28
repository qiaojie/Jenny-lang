# 批次 `B-20261128-s2-4-2-gc-policy` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-4-2-gc-policy | S2.4-2 gc_policy 三档策略：[build] 与 CLI、E0514 / E0520、强引用类型图 SCC 与 W0308（P-04 第 1 步收尾） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 未开始 | orch/T-20261128-s2-4-2-gc-policy | [交接单](../../../handoff/T-20261128-s2-4-2-gc-policy.md) · [流水](runs/T-20261128-s2-4-2-gc-policy.md) |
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

本批次是 Wave 2 `S2.4` 第 2 单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。`S2.4-1` 已合入，可开跑；与 `S2.4-3` 并行。

#### 任务：`T-20261128-s2-4-2-gc-policy` —— 让 `gc_policy` 三档策略真正生效

- **要解决什么问题？** P-04 定了三档 `gc_policy`（`cyclic` 默认、`rc_only` 纯引用计数、`forbid` 禁用 `gc`），规范已随 `S2.4-0` 写好，但编译器还不认 `Tapestry.toml` 的 `[build]` 表（现在会报“未知清单表”），也没有 `forbid` 禁令和“潜在强引用环”警告。
- **打算怎么改？** 解析 `[build]` 和 `--gc-policy` / `--allow-gc-self-cycles`；`forbid` 档下根包和全部依赖里出现任何 `gc` 都报 `E0520`；构造“强引用类型图”跑 Tarjan 强连通分量：`gc ↔ handle(own)` 跨界环在所有档位报 `W0308`，纯 `gc` 环只在 `rc_only` 报（单类型自递归只是提示，可关）。第 0 步重点交代“单态化后的类型实例从哪里来”。
- **会有什么影响？** 默认 `cyclic` 下只会多出跨界环的 `W0308` 警告，不影响退出码。
- **不做什么？** 运行期环检出（`S2.7`）、`jrt` 托管堆（`S2.4-3`）、Release 裁剪（C99 后端）。

#### 开跑前需要你确认

无，口径都已拍板（P-04 附录 C）。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-s2-4-2-gc-policy`。

#### 详细文档链接
- 交接单：[T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)
- 依据：[P-04](../../../design/specs/proposal/gc_acyclic_compile_option_proposal.md)、next/03 §13

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
