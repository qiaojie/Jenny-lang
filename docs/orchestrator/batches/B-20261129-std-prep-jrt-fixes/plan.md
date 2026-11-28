# 批次 `B-20261129-std-prep-jrt-fixes` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-std-prep-jrt-fixes | jrt / 代码生成三处缺口：arena str 读出值判等（D321）、arena 族泛型实参字典（D322）、蓝图测试 => err(E.Variant)（D323） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261129-std-prep-jrt-fixes | [交接单](../../../handoff/T-20261129-std-prep-jrt-fixes.md) · [流水](runs/T-20261129-std-prep-jrt-fixes.md) |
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

本批次是 Phase 1.0 `std` 前置清障的第二张（`jrt` / 代码生成侧），一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。可与 `B-20261129-std-prep-assoc-fn`、`B-20261129-s2-6-lower-design` 并行。

#### 任务：`T-20261129-std-prep-jrt-fixes` —— 修三处“检查通过、参考执行却判错”的缺口

- **要解决什么问题？** 三种合法写法都能过 `check`，但参考执行（`jrt`）给错结果：① 从 `arena str` 读出的字符串跟字面量比较，报“跨族比较”（`D321`）；② `Vec<arena Node>` 调 `Vec.new()`，报“无法发射字典”（`D322`）；③ 蓝图测试写 `fail() => err(ArenaError.Invalid)`，报断言不成立（`D323`）。模型会以为是自己写错而反复改。
- **起草时的新发现：** `D323` 台账原来写“只有错误并集时出错”，起草复测发现跟并集无关——测试断言只比错误的类型名，`err(类型.变体)` 这种写法任何时候都判失败；只写类型 `err(ArenaError)` 则一直正常。台账已追加更正。
- **打算怎么改？** ① 比较前统一把 `arena` 读守卫包着的值取出来，守卫照常校验和释放；② 补上 `arena` 族类型作泛型实参时的字典；③ `=> err(E.Variant)` 改成按变体判定，与 `assert(x is err(E.Variant))` 同一结果（规范第 2 节和完整范例都这样写）。
- **会有什么影响？** 只改运行结果，不改任何静态诊断；B2a / B2b 收紧的跨族检查不能被放松。`library/`、`benchmarks/` 不应有变化。
- **不做什么？** 不给 `err(...)` 里写错的变体名加静态报错（规范没定诊断码，另登规范缺口）；不修 `handle` / `gc` 族的同类问题（只记录）。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261129-std-prep-jrt-fixes`。

#### 详细文档链接
- 交接单：[T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)
- 依据：[`std` 第一阶段计划](../../../plan/2026-11-28_phase1_std_construction_plan.md) §3 B-2～B-4；台账 `D321`、`D322`、`D323`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261129-std-prep-jrt-fixes · jrt / 代码生成三处缺口：arena str 读出值判等（D321）、arena 族泛型实参字典（D322）、蓝图测试 => err(E.Variant)（D323）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261129-std-prep-jrt-fixes.md) · [交接单](../../../handoff/T-20261129-std-prep-jrt-fixes.md) · [详细流水](runs/T-20261129-std-prep-jrt-fixes.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
