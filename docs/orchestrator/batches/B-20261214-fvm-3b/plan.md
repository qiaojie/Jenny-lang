# 批次 `B-20261214-fvm-3b` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261214-fvm-3b-views-generics-std-slice-ops | FVM-3b：视图别名描述符、Elem_T 透明泛型、封闭 R17/P-42 内建建模表与 std.slice.ops 副本实证 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261214-fvm-3b-views-generics-std-slice-ops | [交接单](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [流水](runs/T-20261214-fvm-3b-views-generics-std-slice-ops.md) |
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

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线里程碑切片 **`FVM-3b`**，在 `FVM-3a` 基础上补齐视图别名、泛型元素与标准库副本实证闭环：
  1. **视图别名描述符 `(root, off, len)` 与立即写穿（闭环 `MB1` / `MVP-Q6` / `S9`）**：建立 `VirRootStorage`（切片形参与 `[N]T` 局部数组）与 `(root, off, len)` 描述符，覆盖下标读写、`swap`、`slice`/`slice_mut`（精确拆分 `slice_bad_length` 与 `slice_index_bounds`，闭环 `x19`）、`split_at_mut`、视图重绑、元组与 `T?` 穿透、默认模式 `mut []T` 形参写回（`x15`）及跨根合并失败关闭；
  2. **`Elem_T` 透明元素泛型（`MVP-Q4`）与封闭 `R17`/`P-42` 内建建模表（`MM6`）**：为泛型切片函数发射 `(declare-sort Elem_T 0)`，并按 `R17` 建成封闭内建与 `P-42` 原语建模表（未入表严格失败关闭）；
  3. **里程碑实证（严格在 `compiler/tests/fv/` 副本，不改冻结 `library/std/`）**：Z3 实跑证毕切片版 `binary_search` 及 `std.slice.ops` 清单（`split_at<T>`、`reverse<T>`、`rotate_left<T>` 内联 `reverse_halves<T>`、`rotate_right<T>`、`split_first_mut<T>`），并锁定 `N1`/`N2`/`S6`/`S9`（`x10`）/`x15`/`x19` 反例。
- **防撞与并发**：本单代码改动**严格限定在 `compiler/src/fv/**` 与 `compiler/tests/fv/**`**（配置 `regress_only: [E8, E19, E37, E38, E43]` 与非 `fv/` 失败关闭白名单），与同拍并行批次 **`B-20261214-p06-1`** 物理 **0 文件重叠**，可直接双批并行起跑。
- **开跑前置**：远端机已预装 Z3 5.4.1；推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261214-fvm-3b`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261214-fvm-3b-views-generics-std-slice-ops · FVM-3b：视图别名描述符、Elem_T 透明泛型、封闭 R17/P-42 内建建模表与 std.slice.ops 副本实证

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [交接单](../../../handoff/T-20261214-fvm-3b-views-generics-std-slice-ops.md) · [详细流水](runs/T-20261214-fvm-3b-views-generics-std-slice-ops.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
