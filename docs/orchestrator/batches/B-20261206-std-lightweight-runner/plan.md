# 批次 `B-20261206-std-lightweight-runner` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261206-std-lightweight-runner | 轨 B 切片 B：标准库针对性轻量测试运行器（tools/std_test.ts）与 check_file.ts 只读静态摘要导出 | — | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/7） | — | [交接单](../../../handoff/T-20261206-std-lightweight-runner.md) |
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

- **这批做什么**：按已定稿方案 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§4 & §6.1），落地轨 B 最后一片 **切片 `B`**：
  1. 在 `compiler/src/check_file.ts` 新增只读静态摘要导出（`--gc-policy=forbid` 诊断、推导效果集合、`@safe`/`@unsafe` 位点、`countNodeKinds` AST 节点与有效 LOC，零既有行为改动）；
  2. 实现单进程、零第三方依赖的 `tools/std_test.ts`（及 `tools/std_test/` 子模块并接入 `tools/tsconfig.json`）：落地 `C1`–`C4` 功能安全硬门禁 + `C5` `JrtProfiler`（`targetInclusive`）纯记录零拦截、`--stage` 防泄题物理门控（非 `accepting` 传 `--holdout` 拒绝）、`Tapestry.toml` 包内反向依赖联调、逐点独立 `load()` 的 $\ge 3$ 点 OLS 规模拟合与全部 9 个 `PERF_*` 参考标签（超预算仍返回 `0`）、以及单次独立原子写入 `step_report.json`；
  3. 同步补齐 `tools/README.md`（`std_test` 与 `@N=` 命名单一真值源）、`benchmarks/std_probes/README.md` 及跨平台合成对抗自测 `tools/tests/std_test_test.ts`。
- **为什么设 `step0_required: true`**：本单需对接 `check_file.ts`、`run.ts`（`A2` `fileModKeys`/`targetModKeys`）、`package.ts` 模块图与 `Orch-Std-3` `std_test_cmd` 模板，开工前先做轻量第 0 步接口与契约核对，减少返工。
- **与其他并行轨的关系**：本批次仅改 `compiler/src/check_file.ts`（只读新增导出）与 `tools/` / `benchmarks/std_probes/`，与正在续跑的 `B-20261205-slice-c-solver`（`verify/decl_check/`）及正在修复的 `E38`（`check_perf_guard.ts`）**100% 零文件重叠，可完全并行**。本单合入后即正式解锁 **`Orch-Std-4` Pilot 试水批** 与 `library/std` Wave 1A 量产。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
