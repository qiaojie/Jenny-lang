# 批次 `B-20261205-jrt-profiler-a2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-jrt-profiler-a2 | JrtProfiler 切片 A2：gen.ts 可选函数帧/循环标签后退栈钩子、targetInclusive 归属剥离与热点榜 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 3/7） | orch/T-20261205-jrt-profiler-a2 | [交接单](../../../handoff/T-20261205-jrt-profiler-a2.md) · [流水](runs/T-20261205-jrt-profiler-a2.md) |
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

- **这批做什么**：按定稿 `v3` 方案 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §3.1–§3.3 与 §6.1，落地轨 B 的第 2 片 **`JrtProfiler` 切片 `A2`**（直接解锁切片 `B` `tools/std_test.ts` 与后续 `Orch-Std-4` Pilot）：
  1. 在 `compiler/src/backend/js/gen.ts` 新增 `emitProfileHooks?: boolean`（默认 `false` 逐字节 `0 diff`），开启时发射函数/闭包进出帧、循环标签块后显式 `profLoopExit` 及被消除 Arena 检查动态命中计数 `profArenaElided`；
  2. 在 `compiler/runtime/{profiler,jrt}.ts` 实现栈帧/`scopeDepth` 自动退栈、激活 `targetInclusive`（含 `targetDepth > 0` 期间的访存拓扑与 `createdByTarget` 内部空间效率剥离，彻底排除外层 `test` 体构造噪声）以及稳定排序 `topFunctions`/`topLoops` 热点榜；
  3. 打通 `run.ts` 与 `jenny run --profile` 接线，并在 `compiler/tests/runtime/profiler_tests.ts`（`E45`）锁死关态逐字节一致、开/关语义零差异、`break`/带标签 `break`/`return`/`?`/异常栈平衡与 `targetInclusive` 隔离性。
- **为什么设 `step0_required: true`**：沿用 `A1` 成功经验，开工前先核对 `gen.ts` 全部函数/方法/算符/闭包/循环发射点及 `arena_emit.ts` 动态消检唯一记账点，确保零漏退栈与零双计。
- **与其他并行轨的关系**：本批次改 `compiler/src/backend/js/`、`compiler/runtime/`、`compiler/src/jenny.ts` 与 `compiler/tests/runtime/profiler_tests.ts`，与 `B-20261205-spec-clean-cutover`（规范切流）及 `B-20261205-slice-c-solver`（`verify/decl_check/`）核心文件 **100% 零重叠**，可立即并行起跑（且建议早于 `C-3` 合入）。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-05 20:19:13 +09:00）

- **做了什么**：已完成 JrtProfiler 切片 A2 的开工前设计和全路径排查，尚未编写实现代码。本轮逐一核对了代码生成器里所有函数、闭包和 11 类循环的精确插桩点，明确了外层测试体不计入目标模块统计、以及 Arena 消除检查的唯一互补记账口径，避免后续漏退栈或重复计数。当前没有需要您拍板的争议项，已列出 5 条工程口径请验收线直接核对确认后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m52s · 测试耗时 0s · Token 378.1k（in 324.5k / out 53.6k / think 37.5k / cache 4.78M） · 1 轮
- **相关产出**：提交 `b0d62258` · [docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-05 20:24:13 +09:00）

- **做了什么**：这一步只审实施方的施工方案，没有改任何代码。方案要给 jrt 加两样东西：一是可选的函数和循环计时钩子，二是只统计被测模块自身开销的口径。我对着编译器源码逐处核对了插钩位置和退栈路径，平时不开钩子时生成代码不变，记账也不会重复，方案和代码一致。实施方提出的 5 个口径问题都确认可行。另补了 6 条细化要求，比如函数退出的钩子要放在局部变量析构之后，跨层 break 要把内层循环帧一并清掉。这些都不涉及语言规则，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m45s · 测试耗时 0s · Token 3.17M（in 68 / out 22.3k / think 13.4k / cache 3.02M） · $2.10 · 35 轮
- **相关产出**：提交 `55eef456` · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-jrt-profiler-a2 · JrtProfiler 切片 A2：gen.ts 可选函数帧/循环标签后退栈钩子、targetInclusive 归属剥离与热点榜

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 14m37s（Agent 14m37s + 测试 0s）
- **累计 Token 与费用**：agy 378.1k · claude 3.17M ($2.10)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [交接单](../../../handoff/T-20261205-jrt-profiler-a2.md) · [详细流水](runs/T-20261205-jrt-profiler-a2.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
