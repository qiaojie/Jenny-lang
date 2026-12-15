# 批次 `B-20261215-fvm-5` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-fvm-5-vacuity-check-deny-vacuous | FVM-5：组件 1D 两步契约与循环空洞检测（FV_VACUOUS_*、RC5 豁免与 --deny-vacuous） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261215-fvm-5-vacuity-check-deny-vacuous | [交接单](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [流水](runs/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-fvm-5-vacuity-check-deny-vacuous | 完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持：FVM-5 交接单 §2.2 第 2  | 高 | 已处理 | [issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](issues/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261215-fvm-5-vacuity-check-deny-vacuous | 范围变更：完成 FVM-5 第 0 步全仓触点扫描与设计卡落盘（0aa24b96c），但实测发现现行 fv/adt.ts 尚不支持 | 已拍板 | 选 A：按推荐 | [decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md](decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：本批次为形式化验证线 Phase 2 首单前置小单 **`FVM-5`**，按已整案拍板的 `fv_hardening_and_contract_audit_design.md v2.1` §2.1 **组件 1D**、§4 `FVH-Q2`/`FVH-Q7 = b` 与附录 C `RC5` 落地空洞契约与循环检测：
  1. **专用正常返回锚点 + 两步 Z3 增量空洞查询**：仅在函数全部 `VirGoal` 证毕且含后置/出口不变式时，于同一 Z3 会话增量执行查询 ①（`FV_VACUOUS_REQUIRES`，拦截永假前置）与查询 ②（`FV_VACUOUS_NO_RETURN`，含 `-> never` 豁免、`RC5` `"contracts"` 显式发散循环豁免与 TCB 归因），并对带用户 `invariant` 的非常量界循环执行受控 `FV_VACUOUS_LOOP_BODY` 提示；
  2. **报告层归属与 `--deny-vacuous`**：按 `FVH-Q7 = b` 全部告警归 `compiler/src/fv/types.ts` 报告层（零 `R15 §2` 改动）；默认告警不改退出码 `0`，传 `--deny-vacuous` 时仅对 `FV_VACUOUS_REQUIRES` 与非豁免 `FV_VACUOUS_NO_RETURN` 返回退出码 `1`，为后续 `std` 规模扩写提供契约质量防呆。
- **防撞与并发**：本单严格只改 `compiler/src/fv/{types,vir,loop_cut,vcgen,smt_emit,solver_proc,index}.ts`、`compiler/tests/fv/**` 与设计文档进度行（**不碰 `vir_lower.ts` / `call_graph.ts`**），与同拍并行批次 **`B-20261215-s3-spin-4`** 物理 **0 文件重叠**；并配置 `regress_only`（`E8,E19,E37,E38,E43,E51,E52`）+ 非 `fv/` 影响路径失败关闭白名单以大幅压缩单轮回归耗时。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-fvm-5`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-15 18:18:53 +09:00）

- **做了什么**：我已经完成了 FVM-5 空洞检测的摸底和第 0 步设计卡（6 处退出点区分、复用同一个 Z3 会话增量查询、死循环发散豁免的图判定、存量 93 条用例兼容性全部核清并提交了设计卡）。但实测发现，现在验证器底层压根还不认识 never 返回类型，写一个返回 never 的函数会被直接拒掉，而交接单既要求实测返回 never 函数的豁免逻辑，又没把负责类型转换的那个文件放进允许修改名单。因为扩大改动文件名单和改用内部构造用例测豁免都会改变任务边界，我先按规矩停下来请你拍板选哪种方案（推荐允许顺手补 25 行左右支持顶层 never 返回，且与并行批仍然零冲突）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m22s · 测试耗时 0s · Token 738.4k（in 661.2k / out 77.3k / think 55.2k / cache 8.16M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-15 18:20:55 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261215-fvm-5/decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md](decisions/T-20261215-fvm-5-vacuity-check-deny-vacuous_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-15 18:24:02 +09:00）

- **做了什么**：已按你的 Q1 拍板（选 A）更新并提交了 FVM-5 第 0 步设计卡，把支持顶层 never 返回的最小改动、防扩散拦截防线和端到端 Z3 用例完整落进了设计方案，同时保持不碰并行批会动到的核心降级文件、做到物理零冲突。设计卡里的待裁定项现已清零，仅留两项常规工程口径请独立核对线顺带确认，现交由第 0 步核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m4s · 测试耗时 0s · Token 70.7k（in 45.1k / out 25.6k / think 2.2k / cache 2.74M） · 2 轮
- **相关产出**：提交 `4f74abe5` · [docs/log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-fvm-5-vacuity-check-deny-vacuous · FVM-5：组件 1D 两步契约与循环空洞检测（FV_VACUOUS_*、RC5 豁免与 --deny-vacuous）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 15m26s（Agent 15m26s + 测试 0s）
- **累计 Token 与费用**：agy 809.1k
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [交接单](../../../handoff/T-20261215-fvm-5-vacuity-check-deny-vacuous.md) · [详细流水](runs/T-20261215-fvm-5-vacuity-check-deny-vacuous.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
