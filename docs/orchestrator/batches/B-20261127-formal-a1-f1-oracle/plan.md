# 批次 `B-20261127-formal-a1-f1-oracle` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-formal-a1-f1-oracle | df987bba 基线复核 + F1 分极性三态定理 + f1_predicates.json 导出 + E42 预言机门禁（A1） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261127-formal-a1-f1-oracle | [交接单](../../../handoff/T-20261127-formal-a1-f1-oracle.md) · [流水](runs/T-20261127-formal-a1-f1-oracle.md) |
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

本批次落地已拍板的 [形式化验证线与主线开发管线协同设计](../../../design/tools/formal_pipeline_integration_design.md) 阶段 A 第一单 **A1**（在 `S2.4` 开工前先行打通第一座预言机活合同桥）。

**环境前置：** 执行本单的主机需已安装 `elan`（`leanprover/lean4:v4.35.0`）。若远端 Linux 编排机尚未装 `elan`，可直接在本机（Windows 已装好 `lake`）按手动 worktree 模式执行再交 `claude-acceptance` 验收，或在远端装好 `elan` 后直接 `node tools/orchestrator.ts run B-20261127-formal-a1-f1-oracle`。

#### 任务：`T-20261127-formal-a1-f1-oracle` —— 把 Lean 4 类型谓词与组合矩阵变成 `regress` 常驻守门员 `E42`

- **要解决什么问题？** 以前 `Predicates.lean` 和编译器的 `predicates.ts` 各跑各的，规范改了以后两边悄悄脱节。
- **打算怎么改？**
  1. 在 `Predicates.lean` 补齐 15 槽三态结构化求值与分极性代入健全性定理，导出冻结向量 `formal/vectors/f1_predicates.json`；
  2. 在编译器侧写纯 Node 差分器 `formal_diff.ts`（带双向棘轮豁免表 `formal_diff.gaps.json` 和新建形式化台账 `docs/ledger/formal.md`），作为 `E42` 挂进 `regress.ts`（实测耗时 < 0.5 秒，日常跑 `regress` 完全不需要装 Lean）；
  3. 独立验收线一并复核此前合入的 `df987bba`（`F1` 规范同步）与 `A0` 发现的 `arena(mut) V` 码号差异。

#### 详细文档链接
- 交接单：[T-20261127-formal-a1-f1-oracle.md](../../../handoff/T-20261127-formal-a1-f1-oracle.md)
- 总体设计：[formal_pipeline_integration_design.md](../../../design/tools/formal_pipeline_integration_design.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 01:03:49 +09:00）

- **做了什么**：第 0 步已完成形式化基线复核与完整方案设计，尚未写实现代码。对照现行规范和编译器实测后，查出形式化模型里有 6 处既有偏差（包括 void 可存 Arena、部分复合类型所有权分类、可空堆多态误拒、双重可空无依据报错、含视图结构体进 Arena 的报错码分歧，以及泛型实例化后的统一报错码漏收口），都已明确归入本单实施阶段在 Lean 模型侧一并修齐，不动编译器源码。对于含视图结构体进 Arena 的重点分歧，对照专卷、诊断注册表与已验收实现确认应统一报 E0327，没有规范悬案需要停单。下一步进入第 0 步核对，通过后即可按设计卡落地分极性定理、冻结向量与 E42 门禁。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m27s · 测试耗时 0s · Token 567.5k（in 484.9k / out 82.6k / think 47.4k / cache 8.12M） · 1 轮
- **相关产出**：提交 `3749b5a1` · [docs/log/tasks/T-20261127-formal-a1-f1-oracle.md](../../../log/tasks/T-20261127-formal-a1-f1-oracle.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-formal-a1-f1-oracle · df987bba 基线复核 + F1 分极性三态定理 + f1_predicates.json 导出 + E42 预言机门禁（A1）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 15m27s（Agent 15m27s + 测试 0s）
- **累计 Token 与费用**：agy 567.5k
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-formal-a1-f1-oracle.md) · [交接单](../../../handoff/T-20261127-formal-a1-f1-oracle.md) · [详细流水](runs/T-20261127-formal-a1-f1-oracle.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
