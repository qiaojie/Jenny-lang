# 批次 `B-20261214-p23b-p39-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261214-p23b-p39-2-iter-fn-into-iterate | Wave 2B 首拍：P-23b v1.2 用户 iter fn / yield 原位展开与 P39-2 into_iterate(own self) 消费迭代协议全栈落地 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261214-p23b-p39-2-iter-fn-into-iterate | [交接单](../../../handoff/T-20261214-p23b-p39-2-iter-fn-into-iterate.md) · [流水](runs/T-20261214-p23b-p39-2-iter-fn-into-iterate.md) |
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

- **背景与目标**：本批次为 `v0.3` Wave 2B 编译器主线首拍，按已整案拍板的 `P-23b v1.2`（`P23b-Q1`～`Q8`）与 `P-39 v1.2` `P39-2`（`P39-Q5`）协同实施，一次性打通**用户 `.jn` `iter fn` / `yield` 借用迭代**与 **`into_iterate(own self)` 消费迭代**，落地后直接解锁标准库批次 `S2a`（`std.collections`）并铺平 `S2b`（`std.str`/`std.path`）：
  1. **规范与四大真值源**：同步 `R01 §6.2`、`R08 §4.4–§4.5`、`R09 §4`、`R13 §8.5`、`R14`（放开 `.jn` `iter`/`yield` 门禁，收窄 `TraitMethodDecl`/`ImplTraitMethod` 禁 `iter`、拆 `IterReturnSpec` 禁 `! E`、`@spin` 与 `iter` 互斥，`grammar-sync`）、`R15`（新登记 `E0120`/`E0229`/`E0354` 并更新 `E0349`，`diag-sync`）、`library/builtin/{vec,scalars,slots}.jni`（登记 `Vec<T>` / `[N]T` / `InlineBuf<T, const N>` 的 `into_iterate(own self)`，`builtin-sync` → `R17`）与 `P-39 v1.2` 第 267 行示例校订；
  2. **模块化静态验证（`decl_check` + `ownership`）**：假设-保证双边 `yield` 契约 CFG、一元/二元负载分流（借用二元 `for k, v` vs 消费统一一元元组 `for own (k, v)`）、`yield own` 与 `W0203` 统一规则、`YieldOrigin` 视图溯源、`gc` 路径与 `E0215` 分工及整段 `for` `KB` 读守卫、`E0120`/`E0229`/`E0354`/`E0349` 全项门禁与 `MAX_ITER_INLINE_DEPTH = 16`；
  3. **双后端卫生降级与 C99 跨模块链接**：单 `yield` 原位直联 + 多 `yield` 外提唯一不可逃逸局部函数与无冲突控制码（`0`/`1`/`2`/`3+2k`/`4+2k` 与嵌套逐层转译），`C99` 按需提升被 `pub iter fn` 可达的本模块私有符号至内部外部链接符号与 `<mod>.iter.internal.h`，全部 `iter fn` 活跃槽位纳入 `frameCleanupFn` 并通过 `E46` 故障注入与 `E50` 双后端差分。
- **防撞与并发**：本单覆盖车道 A/B/C（规范真值源 + 编译器前端/验证/降级/双后端），**严禁触碰 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`**；与同拍并行批次 **`B-20261214-fvm-3a`**（仅改 `compiler/src/fv/**` 与 `compiler/tests/fv/**`）物理 **0 文件重叠**。
- **开跑前置**：推送本地 `develop` 后即可运行 `node tools/orchestrator.ts run B-20261214-p23b-p39-2`。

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
#### T-20261214-p23b-p39-2-iter-fn-into-iterate · Wave 2B 首拍：P-23b v1.2 用户 iter fn / yield 原位展开与 P39-2 into_iterate(own self) 消费迭代协议全栈落地

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261214-p23b-p39-2-iter-fn-into-iterate.md) · [交接单](../../../handoff/T-20261214-p23b-p39-2-iter-fn-into-iterate.md) · [详细流水](runs/T-20261214-p23b-p39-2-iter-fn-into-iterate.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
