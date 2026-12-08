# 批次 `B-20261208-c99-p0-safety` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-p0-safety | C99-P0：运行期内存安全与静默错码全清零（10 项 P0 根因 + 间接调用公共实参管线 + 32 位 rt_stack 清理） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261208-c99-p0-safety | [交接单](../../../handoff/T-20261208-c99-p0-safety.md) · [流水](runs/T-20261208-c99-p0-safety.md) |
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

- **背景与目标**：依据已定案清障计划 [`docs/plan/2026-12-08_c99_3_remediation_plan.md`](../../../plan/2026-12-08_c99_3_remediation_plan.md)，本批次为 `C99-3` 准出前置清障 **第 1 单（`C99-P0`）**，一次性 100% 清零全量差分与两轮独立评审暴露的全部 **10 个 P0 级高危运行期内存安全与静默错码根因**（含 2 处 Double-Free、2 处未入语料留出 Double-Free、1 处 Use-After-Free、1 处函数值 ABI 失配 `SIGSEGV`、1 处 32 位 `rt_stack` 泄漏及 5 项静默错码）。
- **本单核心交付（全程 `compiler/src/verify/` 0 修改，不改 `lowerFnSignature` `P-01` 约定）**：
  1. **`P0-1` + 公共实参管线**：统一直接/方法/`dyn`/间接闭包调用的实参管线，修 `own *p` 实参拆箱 Double-Free（`E0216-P6`），同步补齐间接闭包 `rcheck` 与 GC `KA`/`KB` 守卫；
  2. **`P0-2` + `P0-3`**：`emitPropagateExpr` 对左值改原地位置投影（保 `return o?` 零二次释放，同时覆盖 `E0211-P27` 与可空/结构体字段探针 `q7`/`q8`）；控制流壳递归透传 `discardResult` 进 `emitBlock` 根治 `E0211-P23` UAF；
  3. **`P0-4` + `P0-7`**：统一 `lowerFnTypeAbi` + thunk 桥接适配器（根治 `E0345-P69` `SIGSEGV`），并在 `mono.ts` + `emitIdentExpr` 精准匹配泛型函数值单态实例（删 `[0]` 盲取，修 `E0345-P17`）；
  4. **`P0-5`**：`ensureOrdFn` 按 `scalars.jni` 真值补齐 `[N]T`/`[]T`（严守 `D142` 不补 `T?`），删除全部 3 处静默兜底改为失败关闭（修 `E0312-P6/P8`、`E0339-P12`）；
  5. **`P0-6` / `P0-8` / `P0-9` / `P0-10`**：补齐枚举/错误记录变体默认值（`E0314-P2`）、链式 `arena` 调用期守卫及时释放且保 L0 视图不掉锁（`E0106-P17`）、内建 `ok`/`err`/`assert` 等用户函数防遮蔽（`E0317-P8/P9`）、32 位 `rt_stack` 域退出释放 `g_cstack.spare`（`live_allocs==0`）。
- **明确不做什么**：不改 `compiler/src/verify/`；不改 `P-01` `lowerFnSignature`；不碰 P1 簇（`C99-P1a`/`C99-P1b`）与 `c99_diff.ts`（复工 `C99-3`）。
- **开跑前置**：请审阅本节，将本地已提交的清障计划（`9b66f8b0`）与本批起草提交一并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-p0-safety`。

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
#### T-20261208-c99-p0-safety · C99-P0：运行期内存安全与静默错码全清零（10 项 P0 根因 + 间接调用公共实参管线 + 32 位 rt_stack 清理）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-c99-p0-safety.md) · [交接单](../../../handoff/T-20261208-c99-p0-safety.md) · [详细流水](runs/T-20261208-c99-p0-safety.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
