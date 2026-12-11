# 批次 `B-20261211-s0-slice` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-s0-slice-ops | 批次 S0（frozen_jni）第 1 单：盲写 library/std/slice/ops.jn（18 纯函数 + R-Std-1 + max_allocs=0） | — | agy-code → claude-acceptance | 待开工 | 待开工 | 未启动 | orch/T-20261211-s0-slice-ops | [交接单](../../../handoff/T-20261211-s0-slice-ops.md) |
| T-20261211-s0-slice-search | 批次 S0（frozen_jni）第 2 单：盲写 library/std/slice/search.jn（SearchResult + 11 查找函数 + max_allocs=0） | T-20261211-s0-slice-ops | agy-code → claude-acceptance | 待开工 | 待开工 | 未启动 | orch/T-20261211-s0-slice-search | [交接单](../../../handoff/T-20261211-s0-slice-search.md) |
| T-20261211-s0-slice-sort | 批次 S0（frozen_jni）第 3 单：盲写 library/std/slice/sort.jn（Introsort + 无 Clone 稳定下标归并排序） | T-20261211-s0-slice-search | agy-code → claude-acceptance | 待开工 | 待开工 | 未启动 | orch/T-20261211-s0-slice-sort | [交接单](../../../handoff/T-20261211-s0-slice-sort.md) |
| T-20261211-s0-slice-mod | 批次 S0（frozen_jni）第 4 单：盲写 library/std/slice/mod.jn（8 组扩展 Trait 转发与门面验收） | T-20261211-s0-slice-sort | agy-code → claude-acceptance | 待开工 | 待开工 | 未启动 | orch/T-20261211-s0-slice-mod | [交接单](../../../handoff/T-20261211-s0-slice-mod.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

*暂无登记项。*
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

*暂无决策记录。*
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：按 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 裁定二，在已人工冻结的全英文蓝图（提交 `f062e498`）上首跑 **`std_factory` + `blueprint_mode: "frozen"`** 全流程样板闭环：模型仅盲写 `.jn`（`.jni`/`Tapestry.toml`/`CHECKLIST.md` 0 字节锁死）→ `std_test`（`jrt` + `C99` + `C5` 硬预算 + `R-Std-7` 零 CJK）→ 异构 `claude-acceptance` 独立留出探针与 5 刀撤回变异验收。
- **建议前置**：先跑完并合入 [`B-20261211-std-bugfix-1`](../B-20261211-std-bugfix-1/plan.md)（关闭 `D429`/`D351`/`D443`/`D446`/`D449`），消除 `[N]T.as_slice()` 扩展 Trait 与单文件 `import std.slice` 暗雷。
- **批后人工收口**：4 单全部验收合入后，在本机 Windows 跑通 `--c99-bits32 on` 真 32 位验真，连同已过 `preflight` 的 `std.mem` 一并把 `pub import std.slice` 挂入 [`library/std/mod.jni`](../../../../library/std/mod.jni) 并将 [`library/std/CHECKLIST.md`](../../../../library/std/CHECKLIST.md) 升格首批 **`Production`**！
- **开跑前置**：推送 `develop` 后运行 `node tools/orchestrator.ts run B-20261211-s0-slice`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未开始执行。*
<!-- ORCH:END:human_log -->
