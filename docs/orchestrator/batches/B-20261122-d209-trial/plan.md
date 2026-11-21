# 批次 `B-20261122-d209-trial` 计划清单（编排器 V1 首轮真实端到端试跑）

## 1. 批次目标与范围

- **总体目标**：以台账 Minor 结构清理项 **`D209`**（消除 `decl_check` 平行状态 `dc.state.activeCandidateSets`）作为半自动化异构 Agent 编排器 V1 的首张真实试跑单，端到端验证顶层 `tools/orchestrator.ts`、`agy -p`（`agy-code`）、`claude -p`（`claude-acceptance`）、`tools/preflight.ts`、单调 fuzz 种子分配、预演合并 `MERGE_GATE`、GitHub `orch/*` 自动推送、`plan.md` 全程自动同步与真实 Lark 卡片投递。
- **纳入项**：`T-20261122-d209`（含 `step0_required: true`，覆盖全部 9 态状态机）。
- **明确排除项**：不改语言规范与诊断语义；不自动合入或推送 `develop`（仍由用户审阅后人工合入推送）。
- **前置裁定**：按 [编排系统设计 v2](../../../plan/agent_orchestrator_design.md) §6.2 第 2 条与 §7 落地顺序，先跑通本单试跑确认稳定，再投入正式 `S2.3` 前清障批。

## 2. 实施步骤与任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存（可由 git 重建）。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261122-d209 | 消除 decl_check 平行状态 activeCandidateSets（台账 D209） | — | agy-code → claude-acceptance | 已验收待合入 | 等待用户合并（进度 7/8） | orch/T-20261122-d209 | [交接单](../../../handoff/T-20261122-d209.md) · [流水](runs/T-20261122-d209.md) |
<!-- ORCH:END:tasks -->

## 3. 逐任务步骤检查清单

<!-- ORCH:BEGIN:checklist -->
> 副本，由 plan_sync.ts 逐步勾选；提交号与摘要以 git 为准。

#### T-20261122-d209 · 消除 decl_check 平行状态 activeCandidateSets（台账 D209）

- [x] 交接单就位 — 交接单已在 origin/develop
- [x] 第 0 步：设计卡与 impact-predict — `bbd589d2` 完成 D209 第 0 步触点全扫（实测 2 读点、5 组 15 行手动保存/恢复写点及递归透传链路）、结构设计卡、FC-D209-1~5 失败关闭防线与全空 impact-predict 清单并提交至任务日志 docs/log/tasks/T-20261122-d209.md。
- [x] 第 0 步核对 — `156beddd` PASS_WITH_NOTES，补充 4 条已追加进交接单
- [x] 编码自检（含任务日志、完成情况汇总） — `070b263d` 完成 D209 返工：修复 T25 为合法嵌套块体与箭头闭包语法、T25～T29 统一断言零解析错误，导出副本 check.ts:1356 变异使 T25 精准变红（4 条 E0515），更正任务日志中 Fuzz 种子表述、叶字段人工计数说明与 preflight 实测值，并补写交接单返工汇总；regress 40/40、catalog 309/309、preflight 8/8 退出码 0（可比 3993 文件 0 预测外变化）。
- [x] preflight + 全量 regress + 推送工作分支 — `af8aaef8` 退出码 0；regress 40/40；catalog 一致
- [x] 独立验收 — `71ae7bc3` 返工复核已验收（根本）：T25 闭包改为合法语法并断言零解析错误，重做 check.ts:1356 撤回变异后 type_tests T25 与留出探针 H05a、H05c、pkg_p1 变红，日志三处失实表述已更正；主控门禁全绿，健全性缺陷 0。
- [x] 预演合并 regress --full --with-cli — 预演合并 regress --full --with-cli 40/40
- [ ] 用户合入 develop
<!-- ORCH:END:checklist -->

## 4. 问题台账索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以 R15 台账（docs/tests/2026-11-06_r15_deferred_issues.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261122-d209 | 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-ar | 低 | 已处理 | [issues/T-20261122-d209.md](issues/T-20261122-d209.md) | — |
| P02 | T-20261122-d209 | 验收线退回：补锁入口 2（ClosureExpr）：把 compiler/tests/sema/type_tests.ts 的 T25 闭包片段改成合法语法（如 | 低 | 已处理 | [issues/T-20261122-d209.md](issues/T-20261122-d209.md) | — |
| P03 | T-20261122-d209 | 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-ar | 低 | 已处理 | [issues/T-20261122-d209.md](issues/T-20261122-d209.md) | — |
<!-- ORCH:END:issues_index -->

## 5. 决策清单索引

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

## 6. 任务流水索引

<!-- ORCH:BEGIN:runs_index -->
> 副本。过程与实测数字以任务日志（docs/log/tasks/）和验收报告（docs/tests/）为准；详情见 runs/。

- **T-20261122-d209**：等待用户合并；返工 1 次，预检重试 0 次 · [流水](runs/T-20261122-d209.md) · [任务日志](../../../log/tasks/T-20261122-d209.md)

最近的状态推进（最多 30 条）：

- 2026-11-21T16:43:17.986Z · T-20261122-d209 · — → PENDING：从 git 与交接单重建：没有任务分支，从头开始
- 2026-11-21T16:45:58.531Z · T-20261122-d209 · PENDING → PREPARE：依赖已进入 origin/develop，交接单就位
- 2026-11-21T16:45:58.820Z · T-20261122-d209 · PREPARE → STEP0_IMPL：建好 orch/T-20261122-d209 与独立 worktree，先做第 0 步
- 2026-11-21T16:48:43.394Z · T-20261122-d209 · STEP0_IMPL → STEP0_REVIEW：第 0 步已提交 bbd589d2 并推送
- 2026-11-21T16:49:35.785Z · T-20261122-d209 · STEP0_REVIEW → IMPLEMENTING：第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码
- 2026-11-21T16:59:57.858Z · T-20261122-d209 · IMPLEMENTING → PREFLIGHT：实施完成 90a6d976
- 2026-11-21T17:02:22.803Z · T-20261122-d209 · PREFLIGHT → ACCEPTING：preflight 与全量 regress 全绿，已推送 orch/T-20261122-d209
- 2026-11-21T17:22:46.244Z · T-20261122-d209 · ACCEPTING → IMPLEMENTING：验收要求返工（第 1 轮）：验收线退回
- 2026-11-21T17:27:51.706Z · T-20261122-d209 · IMPLEMENTING → PREFLIGHT：实施完成 070b263d
- 2026-11-21T17:30:14.290Z · T-20261122-d209 · PREFLIGHT → ACCEPTING：preflight 与全量 regress 全绿，已推送 orch/T-20261122-d209
- 2026-11-21T17:34:55.958Z · T-20261122-d209 · ACCEPTING → MERGE_GATE：独立验收通过（PASS_WITH_NOTES）
- 2026-11-21T17:38:21.555Z · T-20261122-d209 · MERGE_GATE → READY_TO_MERGE：预演合并门禁全绿，终态已推送 orch/T-20261122-d209
<!-- ORCH:END:runs_index -->
