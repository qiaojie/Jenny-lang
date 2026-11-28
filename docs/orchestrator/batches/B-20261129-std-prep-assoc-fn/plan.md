# 批次 `B-20261129-std-prep-assoc-fn` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-std-prep-assoc-fn | 无 self 关联函数调用的定型与实例化注解：D290 + D320（D318 第 0 步定是否并入） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 未开始 | orch/T-20261129-std-prep-assoc-fn | [交接单](../../../handoff/T-20261129-std-prep-assoc-fn.md) · [流水](runs/T-20261129-std-prep-assoc-fn.md) |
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

本批次是 Phase 1.0 `std` 前置清障的第一张（检查器侧），一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。可与 `B-20261129-std-prep-jrt-fixes`、`B-20261129-s2-6-lower-design` 并行。

#### 任务：`T-20261129-std-prep-assoc-fn` —— 让 `Boxy.new()` 这类关联函数调用在配对文件里也能用

- **要解决什么问题？** AI 编码先导盲测里，模型给自定义泛型容器写 `val q: RingBuf<i64> = RingBuf.new()`，这是规范允许的标准写法。但只要 `impl` 在 `.jni` 里声明、在 `.jn` 里实现，`.jn` 里调用就会让检查器内部崩溃（`TyCoverageError`），`jenny_test` 里能过检查但跑不起来。非泛型的 `Lim.get()` 也一样崩（`D290`）。同样的代码写在单个 `.jn` 里是好的。起草时在 `develop` 上逐条复现过。
- **打算怎么改？** 找到配对路径上关联函数调用的类型和实例化信息在哪一步丢了，在检查器这个唯一的生产者处补上，不在代码生成端打补丁。`D318`（类型集形参上 `T.mk(1)` 同样崩溃）第 0 步核对是否同一缺口，同根就一起修，不同根就不动。
- **会有什么影响？** 只会让原来崩溃或跑不起来的合法程序变好，不应多报任何错误；`library/`、`benchmarks/` 不应有变化。
- **不做什么？** 不改规范，不改关联函数的推导规则，不碰另一张清障单的 `D321`～`D323`。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261129-std-prep-assoc-fn`。

#### 详细文档链接
- 交接单：[T-20261129-std-prep-assoc-fn.md](../../../handoff/T-20261129-std-prep-assoc-fn.md)
- 依据：[`std` 第一阶段计划](../../../plan/2026-11-28_phase1_std_construction_plan.md) §3 B-1；台账 `D290`、`D320`、`D318`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
