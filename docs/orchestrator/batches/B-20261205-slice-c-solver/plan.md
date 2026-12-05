# 批次 `B-20261205-slice-c-solver` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-slice-c-1-solver-core | 切片 C-1：局部双向约束求解器底座（solver.ts）、单测（E47）与离线双树对拍工具（solver_diff.ts） | — | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/5） | — | [交接单](../../../handoff/T-20261205-slice-c-1-solver-core.md) |
| T-20261205-slice-c-2-literals-shells | 切片 C-2：字面量、容器与控制流四壳统一迁移，退役 FlexMask（关 D327/D348/D349） | T-20261205-slice-c-1-solver-core | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/5） | — | [交接单](../../../handoff/T-20261205-slice-c-2-literals-shells.md) |
| T-20261205-slice-c-3-single-pass-inst | 切片 C-3：单趟实例化、退役 D41 四张归并表（关 D41/D308/D282/D331/D347） | T-20261205-slice-c-2-literals-shells | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/5） | — | [交接单](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md) |
| T-20261205-slice-c-4-explicit-stack-perf | 切片 C-4：显式工作栈根治 D139、性能/补丁指标实测与切片 C 收官 | T-20261205-slice-c-3-single-pass-inst | agy-code → claude-acceptance | 待开工 | 未开始 | 待开工（进度 0/5） | — | [交接单](../../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md) |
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

- **这批做什么**：按已验收定案的结构设计卡 [`slice_c_inference_engine_design.md`](../../../plan/slice_c_inference_engine_design.md) `v3`（`0c416d2d`，用户决策 `Q1=A`/`Q2=A`/`Q3=A` 全部拍板），分 4 单串行完成 `D41` 局部双向约束求解器重构（`C99-0` 硬前置）：
  1. **`C-1`**：新建 `solver.ts` 底座、`solver_tests.ts`（登记 `E47`）与离线双树对拍工具 `solver_diff.ts`（零侵入、零生产期 `Txx`）；
  2. **`C-2`**：迁移字面量/容器/控制流四壳、彻底退役 `FlexMask`（132 处清零），落地 `S-3` 与 `D349` 改正，关闭 **`D327`、`D348`、`D349`**；
  3. **`C-3`**：单趟实例化、彻底退役 `D41` 四张跨趟归并表（`T: 4 → 0`），关闭 **`D41`、`D308`、`D282`、`D331`、`D347`**；
  4. **`C-4`**：显式工作栈根治 **`D139`**、完成 B.7 性能/内存实测与 C.3 `patch_census` 收官（全切片共关闭 **9 条**同根台账）。
- **关于 `step0_required` 配置**：`C-1` 与 `C-4` 边界明确，设 `step0_required: false`；`C-2` 与 `C-3` 设 `step0_required: true`，用于开工前轻量核对设计卡基线 `b0381a12` 之后合入的 `Builtin-Prep` / `P-38` 在 `decl_check/` 的增量触点，避免中途撞车或返工。
- **与其他并行轨的关系**：本批次只改 `compiler/src/verify/decl_check/` 与配套测试/对拍工具，与 `B-20261205-spec-clean-cutover`（规范切流）及 `B-20261205-jrt-profiler-a2`（`gen.ts`/`jrt` 帧钩子）**核心源码零重叠**，可并行推进（建议 `A2` 尽早合入，避免与 `C-3` 核验 `gen.ts` 轻度碰面）。唯一开放 🔴 Major `D381`（`new gc` / 局部 `gc` 视图矩阵检查漏接）与本重构根因独立，不混入本批次。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
<!-- ORCH:END:human_summary -->
