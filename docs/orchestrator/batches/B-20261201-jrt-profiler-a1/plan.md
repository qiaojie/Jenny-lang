# 批次 `B-20261201-jrt-profiler-a1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-jrt-profiler-a1 | JrtProfiler 切片 A1：jrt 旁路 T1/T2 抽象机计数账本（含 Vec 几何容量模型）、runOneInner 异常隔离边界、jenny run --profile 与 runtime/ E37 状态守卫 | — | agy-code → claude-acceptance | 待开工 | 待指派 | 未开始 | orch/T-20261201-jrt-profiler-a1 | [交接单](../../../handoff/T-20261201-jrt-profiler-a1.md) · [流水](runs/T-20261201-jrt-profiler-a1.md) |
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

本批次一单，落地《标准库针对性轻量级测试与 `jrt` 抽象机计数分析器专项方案》（`v2` 定稿）三切片中的第 1 片 **`A1`**。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**，走第 0 步先核对实时代码行号与门禁编号。

- **推荐启动时机（避开主线撞车）：** 等主线 [`B-20261201-s2-6-1-neutral-layer`](../B-20261201-s2-6-1-neutral-layer/plan.md)（占 `E43`）合入 `develop` 并推送后、在 `S2.6-2b`（改 `jrt.ts`）开跑前启动本批次，本单顺延占用回归号 **`E44`**，与 `S2.6-2a` 和形式化 `B3` 完全零文件冲突。

#### 任务：`T-20261201-jrt-profiler-a1` —— 给 `jrt` 装上零干扰的旁路操作计数器与 `Vec` 模拟容量模型

- **要解决什么问题？**
  - 标准库阶段需要记录每轮小模型代码的分配次数、克隆次数、动态借用检查次数等演化轨迹数据。
  - 但 `jrt` 为了抓悬垂引用，`Vec.push` 故意每次都整块重新分配并扣 $O(N)$ 步数——直接拿原始计数会把所有正常 `push` 代码都误判成 $O(N^2)$，且看不出有没有写 `with_capacity`。
- **打算怎么做？**
  - **纯旁路双层账本（`profiler.ts`）：** 完全不碰 `jrt` 自身的安全检查和死循环预算；在旁路分存 `T1`（真实语义新建容器、显式 `.clone()`、聚合复制、借用守卫与边界检查次数）和 `T2`（用 `WeakMap` 模拟 `Vec` 几何扩容与抽象步数），开启 `jenny run --profile [--json]` 时输出，默认关闭时零行为差异。
  - **异常清栈与模块状态守卫：** 在每条测试进出点（含异常崩溃出口）强制复位分析器栈，绝不污染下一条测试；同时把 `compiler/runtime/` 纳入 `E37` 模块级可变状态扫描，防止以后有人在运行时顶层偷放全局变量。
- **不做什么？** 本单完全不碰代码生成器 `gen.ts`（按被测模块函数帧剔除 `test` 体噪声和函数热点榜归下一片 `A2`；轻量测试运行器 `tools/std_test.ts` 归切片 `B`）。

#### 开跑

待 `S2.6-1` 合入并推送基准后，运行 `node tools/orchestrator.ts run B-20261201-jrt-profiler-a1`。

#### 详细文档链接
- 交接单：[T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)
- 专项方案：[2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md](../../../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §3、§6.1

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
