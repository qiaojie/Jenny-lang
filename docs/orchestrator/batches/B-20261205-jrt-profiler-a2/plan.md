# 批次 `B-20261205-jrt-profiler-a2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-jrt-profiler-a2 | JrtProfiler 切片 A2：gen.ts 可选函数帧/循环标签后退栈钩子、targetInclusive 归属剥离与热点榜 | — | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/5） | — | [交接单](../../../handoff/T-20261205-jrt-profiler-a2.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：按定稿 `v3` 方案 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §3.1–§3.3 与 §6.1，落地轨 B 的第 2 片 **`JrtProfiler` 切片 `A2`**（直接解锁切片 `B` `tools/std_test.ts` 与后续 `Orch-Std-4` Pilot）：
  1. 在 `compiler/src/backend/js/gen.ts` 新增 `emitProfileHooks?: boolean`（默认 `false` 逐字节 `0 diff`），开启时发射函数/闭包进出帧、循环标签块后显式 `profLoopExit` 及被消除 Arena 检查动态命中计数 `profArenaElided`；
  2. 在 `compiler/runtime/{profiler,jrt}.ts` 实现栈帧/`scopeDepth` 自动退栈、激活 `targetInclusive`（含 `targetDepth > 0` 期间的访存拓扑与 `createdByTarget` 内部空间效率剥离，彻底排除外层 `test` 体构造噪声）以及稳定排序 `topFunctions`/`topLoops` 热点榜；
  3. 打通 `run.ts` 与 `jenny run --profile` 接线，并在 `compiler/tests/runtime/profiler_tests.ts`（`E45`）锁死关态逐字节一致、开/关语义零差异、`break`/带标签 `break`/`return`/`?`/异常栈平衡与 `targetInclusive` 隔离性。
- **为什么设 `step0_required: true`**：沿用 `A1` 成功经验，开工前先核对 `gen.ts` 全部函数/方法/算符/闭包/循环发射点及 `arena_emit.ts` 动态消检唯一记账点，确保零漏退栈与零双计。
- **与其他并行轨的关系**：本批次改 `compiler/src/backend/js/`、`compiler/runtime/`、`compiler/src/jenny.ts` 与 `compiler/tests/runtime/profiler_tests.ts`，与 `B-20261205-spec-clean-cutover`（规范切流）及 `B-20261205-slice-c-solver`（`verify/decl_check/`）核心文件 **100% 零重叠**，可立即并行起跑（且建议早于 `C-3` 合入）。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
