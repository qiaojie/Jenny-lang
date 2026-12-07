# 批次 `B-20261208-pre-c99-3-red-majors` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-pre-c99-3-red-majors | C99-3 前红牌清零与用户算符闭环单：关闭 🔴 D404 + 🔴 D406 + ⚪ D405 + 🔴 D396（A1） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261208-pre-c99-3-red-majors | [交接单](../../../handoff/T-20261208-pre-c99-3-red-majors.md) · [流水](runs/T-20261208-pre-c99-3-red-majors.md) |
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

- **背景与目标**：在启动 `M0.2.3` 最终收官单 `C99-3`（`E50` 全量 `jrt ↔ C99` 黄金差分与 `v0.2` 正式准出）前，一次性清零全仓全部 **3 条开放 🔴 Major** 并补齐紧密配对的 C99 用户 `@operator` 能力，避免 `E50` 全量差分与 ASan 门禁撞墙，使全仓重新回到 **开放 🔴 Major = 0** 的干净基线。
- **本单具体修什么（4 项均为根本解决）**：
  1. **🔴 [`D404`](../../../../ledger/compiler.md#d404)（C99 `return` 局部可变 `Vec` 触发 ASan `double-free`）**：统一 `return local`（含 `var`/`val` 容器）与 `return own local` 的移出失活逻辑，返回拷贝后立刻清源槽 `_alive`（及 GC 影子槽），彻底根除二次释放。
  2. **🔴 [`D406`](../../../../ledger/compiler.md#d406)（共用 GC 降级层安全点判定漏掉用户 `==`/`!=`/`[]` 算符）**：补齐 `gc_roots.ts` `mayHitSafepoint` 对用户 `@operator`（含 `==`/`!=`/`[]` 等 14 个白名单算符）的安全点识别，消除 `jrt` 漏根并为 `D405` 扫除 UAF 隐患。
  3. **⚪ [`D405`](../../../../ledger/compiler.md#d405)（C99 后端支持 14 个白名单用户 `@operator`）**：在 `lower/mono.ts` 统一收集算符命中的用户 `@operator` 方法，并在 `backend/c99/` 补齐调用发射，与 `D406` 同批落地保证零 UAF 并打通 `spec_corpus` 用户算符正例差分。
  4. **🔴 [`D396`](../../../../ledger/compiler.md#d396)（经类型别名写固有 `impl` 绕过规则，按你 2026-12-08 拍板 **方案 A1**）**：按 `R03 §1.5 IT-1 (f)` 先展开类型别名——本包用户 `struct`/`enum` 别名合法放行且全链路（检查器/`borrow_cfg`/`jrt`/`mono`/`c99`）按真实名义类型登记；引用构造器维持 `IT-1 (h)` 报 `E0516`；非本包/内建名义类型及原语/切片/非名义类型统一报 `E0513`；同步在 `R03 §1.1` 第 2 条与 `R15` `E0513` 补写半句说明并跑 `diag-sync`。
- **明确不做什么**：不建 `c99_diff.ts`（`E50`）也不做 L2 性能基准回填（归下一单 `C99-3`）；不碰范围外 Minor（`D394`/`D395`/`D399`/`D400`/`D401`）；不改 `runtime/c99/` 纯 C 源码。
- **开跑前置**：请审阅本节并推送本批起草提交至 `origin/develop` 后，执行 `node tools/orchestrator.ts run B-20261208-pre-c99-3-red-majors`（已配 `step0_required: true`，走完整 `E1–E49` 回归 + 新种子 `fuzz`）。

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
#### T-20261208-pre-c99-3-red-majors · C99-3 前红牌清零与用户算符闭环单：关闭 🔴 D404 + 🔴 D406 + ⚪ D405 + 🔴 D396（A1）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-pre-c99-3-red-majors.md) · [交接单](../../../handoff/T-20261208-pre-c99-3-red-majors.md) · [详细流水](runs/T-20261208-pre-c99-3-red-majors.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
