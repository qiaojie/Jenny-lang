# 批次 `B-20261202-s2-8-z-closeout` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-s2-8-z-promotion-closeout | S2.8-Z 汇合收官：next/08 状态翻转（含 ARENA_STALE_ACCESS）、全量门禁复验与 next/07·05·04 三卷正式升格现行（Wave 3 出口） | — | agy-code → claude-acceptance | 实施中 | 已验收/已关闭 | 独立验收与对齐基准（进度 5/7） | orch/T-20261202-s2-8-z-promotion-closeout | [交接单](../../../handoff/T-20261202-s2-8-z-promotion-closeout.md) · [流水](runs/T-20261202-s2-8-z-promotion-closeout.md) |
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

- **启动时机（重要汇合门禁）**：**请勿在三路前置合入前提前启动本批次！** 必须等以下三批全部合入 `develop` 并推送到远端后，再运行本批次：
  1. [`B-20261202-s2-8-prep`](../B-20261202-s2-8-prep/plan.md)（`S2.8-1`～`S2.8-4` 四卷清理与绕检补齐）；
  2. [`B-20261202-d342-shell-implicit-move`](../B-20261202-d342-shell-implicit-move/plan.md)（关闭 `D342`）；
  3. [`B-20261202-builtin-prep`](../B-20261202-builtin-prep/plan.md)（关闭 `D335`/`D337`/`D338`）。
- **这批做什么**：翻转 `next/08` 中三卷对应诊断码与故障状态为“现行”（含 `ARENA_STALE_ACCESS` 与 4 个共享码，`Q7 = A`），把 `next/07`、`next/05`、`next/04` 正式升格为“现行”，并由独立验收线执行四域交叉留出探针与全量门禁复验，签发阶段 2 / Wave 3 正式准出报告（合入后即解锁 [`T-20261202-spec-archive-v02`](../../../handoff/T-20261202-spec-archive-v02.md) 规范归档与净版重排，以及 `M0.2.3` C99 原生后端）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 20:17:36 +09:00）

- **做了什么**：这一步已经把三卷正式升格前的全部硬门槛逐项核实完毕：前期铺路单全部在位，编译器台账里的开放红色缺陷、在用临时措施和形式化滞后项都已经彻底归零，可以顺利进入正式收官，不用停单等拍板。同时把诊断注册表里所有待翻转的 19 项条目（含补入的 ARENA_STALE_ACCESS 和 4 项跨卷共享条目）和需要保持原状的 21 项条目逐一对账锁死，确认不会误翻未升格卷的内容，也没有新增平行状态表。另外发现生成物里不记录运行期故障的状态，计划在自检测试里补上针对 5 项故障状态的断言防回退，设计卡已落盘，交由核对线确认三项细节口径后即可开工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m50s · 测试耗时 0s · Token 388.9k（in 358.5k / out 30.4k / think 12.5k / cache 3.70M） · 1 轮
- **相关产出**：提交 `f6bc9fa9` · [docs/log/tasks/T-20261202-s2-8-z-promotion-closeout.md](../../../log/tasks/T-20261202-s2-8-z-promotion-closeout.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 20:20:43 +09:00）

- **做了什么**：这一步只检查实施方的改动计划，还没有改任何东西。我逐条核对了：前置条件确实都已清零，包括红色严重问题、临时补丁和形式化滞后项。诊断码注册表里要从“候选”改成“现行”的 19 项清单完整，只属于 GC 和并发两卷的码也没有被误改。计划的方向和覆盖面都对，所以放行进入编码，同时补了几条细化要求。另外有一件事需要知道：内建类型登记表里，Arena 相关类型和方法仍标着“候选”。这次升格不在交接单范围内，不会处理，建议后面另开小单收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m3s · 测试耗时 0s · Token 2.49M（in 58 / out 18.8k / think 7.4k / cache 2.35M） · $1.77 · 30 轮
- **相关产出**：提交 `88473b39` · [docs/handoff/T-20261202-s2-8-z-promotion-closeout.md](../../../handoff/T-20261202-s2-8-z-promotion-closeout.md)

#### 步骤 3：编码与自检（2026-12-04 20:38:19 +09:00）

- **做了什么**：这次收官已经把诊断注册表里三卷归属的 19 项条目（含补入的 ARENA_STALE_ACCESS 和 4 项跨卷共享条目）全部翻成现行并同步了生成物，同时给 14 个编译码和 5 个运行期故障加上了防回退测试锁；next/07、05、04 三卷及总索引已正式标为现行，相关计划与记忆文档也同步更新并严守只写自检通过待验收。在提交态导出副本上跑完了全量回归（含逐条起进程交叉校验）、规范审计、文档体检、三档新种子模糊测试以及两刀撤回变异，全部零缺陷通过，提交前预检与 8079 个文件的影响面扫描也全部过关。目前已满足交由独立验收线执行四域交叉探针并签发阶段 2 正式升格印章的全部条件。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m34s · 测试耗时 0s · Token 144.9k（in 95.4k / out 49.5k / think 7.6k / cache 7.95M） · 2 轮
- **相关产出**：提交 `d7fe0801` · [docs/log/tasks/T-20261202-s2-8-z-promotion-closeout.md](../../../log/tasks/T-20261202-s2-8-z-promotion-closeout.md) · [docs/handoff/T-20261202-s2-8-z-promotion-closeout.md](../../../handoff/T-20261202-s2-8-z-promotion-closeout.md)

#### 步骤 4：主控预检与全量回归（2026-12-04 20:42:48 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（46/46），已推送工作分支 orch/T-20261202-s2-8-z-promotion-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m25s
- **相关产出**：提交 `01dfaa10`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-s2-8-z-promotion-closeout · S2.8-Z 汇合收官：next/08 状态翻转（含 ARENA_STALE_ACCESS）、全量门禁复验与 next/07·05·04 三卷正式升格现行（Wave 3 出口）

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 30m52s（Agent 26m27s + 测试 4m25s）
- **累计 Token 与费用**：agy 533.9k · claude 2.49M ($1.77)
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-s2-8-z-promotion-closeout.md) · [交接单](../../../handoff/T-20261202-s2-8-z-promotion-closeout.md) · [详细流水](runs/T-20261202-s2-8-z-promotion-closeout.md)
- **需你留意的任务事项（共 4 项）**：
  - G-36/G-46/G-49～G-52 均已整条验收，G-05 的 S2.8 目标四卷子项已验收并由 ZERO_DEBT_VOLUMES 锁死五维全 0，但四卷外旧卷仍存 5 处混写块（D3=13, D3f=26）留待后续专题清收。
  - registry.gen.ts 不生成运行期故障名的 status 列，已在 diagnostics/run_tests.ts 新增 #3 测试直接断言 reg.panics 状态列，并通过导出副本撤回变异刀 2 实证拦截 ARENA_STALE_ACCESS 回退有效。
  - 代码仓内 TEMP(Txx) 已清零（0 处），全仓仅余 1 处早期历史注释 TEMP(D78 待验收线登记) 属阶段 4 外部函数桩（非在用 Txx）。
  - 按第 0 步核对补充范围护栏，本单未改 next/10 与内建蓝图 @builtin stage，next/10 中 Arena 族条目仍标 vnext 一事留待另开后续单统一处理。
<!-- ORCH:END:human_summary -->
