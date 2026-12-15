# 批次 `B-20261215-fvm-4` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | FVM-4：规约两类分层 spec_wf/动态位宽 mathOnly（根治 D479）、Fm2/Fm6、RB3 锁、E51+E52 常驻门禁与 Skill 刷新 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout | [交接单](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [流水](runs/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) |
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

- **背景与目标**：本批次为用户级形式化验证器 Phase 1 MVP（`FVM-1`～`FVM-4`）的**第 5 刀收官单 `FVM-4`**，严格按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1`（`FVH-Q1`～`FVH-Q8` + `RC2`/`RC3`）与 `formal_verifier_mvp_design.md v2.1` 执行：
  1. **根治 🔴 Major Soundness 缺陷 `D479`（组件 1B + `RC2`/`RC3`）**：跨边界运行期契约生成短路守卫 `GoalKind = "spec_wf"`，已证/未证被调方对称守卫 `wf ∧ P`；局部擦除循环 `invariant`/`decreases` 建立两档统一的数学整数 `mathOnly` 通道（`BitVec` 档按算符动态推导精确补码位宽并补齐一元 `-` 与截断 `/`、`%`）与 Havoc 点按序 `spec_wf`；
  2. **闭环 `Fm2`/`Fm6` 与全套健全性回归锁**：删去循环收尾冗余非负断言（修复 `p12` 过冲步进假反例），增加隐式结构不变式 Base/Latch 纵深断言，固化 `RB3`（`rw08`）、`p01`～`p12`、`cs01`～`cs04` 及 `RC2`/`RC3` 专项锁；
  3. **接入常驻门禁 `E51` + `E52` 与刷新 `jenny-coding` Skill**：`regress.ts` 扩至 52 项（无 Z3 显式报 `SKIPPED(no z3)` 绝不冒充通过；加固 `~/.local/bin/z3` 探测使隔离工作树稳定实跑 `52 / 52`），并在 `.agents/skills/jenny-coding/` 增补 `@verify` 实战指南。
- **防撞与并发**：本单仅修改 `compiler/src/fv/**`、`compiler/tests/fv/**`、`compiler/tools/regress*.ts`、`docs/design/specs/tests/regression_catalog.md`、`.agents/skills/jenny-coding/**` 与 `D479`/`P-41` 状态，与同拍并行批次 **`B-20261215-p06-2`** 物理 **0 文件重叠**，可双批并行起跑。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-fvm-4`。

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
#### T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout · FVM-4：规约两类分层 spec_wf/动态位宽 mathOnly（根治 D479）、Fm2/Fm6、RB3 锁、E51+E52 常驻门禁与 Skill 刷新

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [交接单](../../../handoff/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md) · [详细流水](runs/T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
