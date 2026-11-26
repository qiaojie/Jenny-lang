# T-20261126-orch-accept-merge-develop：移除 `MERGE_GATE`，由验收线对齐合并并直合本地 `develop`

- **来自 / 交给：** 用户（2026-11-26 拍板） → `agy-code`
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261126-orch-accept-merge-develop`（分支 `T-20261126-orch-accept-merge-develop`，基线 `develop @ 95b071e2`）
- **任务日志：** [`docs/log/tasks/T-20261126-orch-accept-merge-develop.md`](../log/tasks/T-20261126-orch-accept-merge-develop.md)

## 要做什么（用户 2026-11-26 确认方案）

1. **移除独立 `MERGE_GATE` 阶段**：验收前先将任务分支与最新基准对齐（无冲突由主控自动 `git merge --no-ff`，有冲突交验收线解决），主控在合并态上跑唯一一次 `regress --full --with-cli`。
2. **允许验收线解决全部合并冲突**：单独一笔 Merge commit + 主控在合并后提交上实测全量回归 + 验收报告单列 `## 合并解冲突清单`；`pre-commit` 与收单继续严守常规提交白名单与禁改路径/密钥/真值源红线。
3. **验收通过后自动合入本地 `develop` 并更新 `plan.md` 关闭任务**（只合入与提交本地 `develop`，绝不推送 `develop` / `master`）；主工作区不满足安全守卫或 `auto_merge_develop: false` 时安全降级停在 `READY_TO_MERGE`。
4. 同步更新 `AGENTS.md` 铁律 10、`docs/rules/acceptance_sop.md`、`docs/rules/agent_collaboration.md`、`docs/design/tools/agent_orchestrator_design.md` 及 `tools/tests/` 全量单测。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行方与时间：** `agy-code`，2026-11-26
- **改动摘要（修法性质：根本）：**
  1. [`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)、[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)：移除 `MERGE_GATE` 状态与 `runMergeGate`；`auto_merge_develop` 默认 `true`（兼容旧批次显式 `false`），`auto_push_develop` 继续双重锁死 `false`；`computeAcceptanceFacts` 跑唯一一次 `regress --full --with-cli`。
  2. [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts)：新增 `mergeTarget` 与 `checkAcceptMergeState`，`pre-commit` 对已授权的解冲突 Merge commit 放行文件白名单（仍拦截禁改路径、密钥、真值源漂移与 `tools` 类型错误），未授权合并直接拒绝。
  3. [`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)、[`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts)、[`tools/orchestrator/plan_sync.ts`](../../tools/orchestrator/plan_sync.ts)、[`tools/orchestrator/notifier_lark.ts`](../../tools/orchestrator/notifier_lark.ts)：落地 `alignBaseBeforeAccept`、`inspectAcceptanceMerge`、`promptAcceptMergeConflict`、`checkLocalBaseGuard`、`syncPlanOnLocalBase`、`completeAcceptedTask`；验收通过且主工作区干净时自动合入本地 `develop`、清理 worktree/分支/锁、提交 `plan.md` 并推进下一单，主工作区脏时安全降级 `READY_TO_MERGE`。
  4. 同步 [`AGENTS.md`](../../AGENTS.md) 铁律 10（5.1 KB）、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md)、[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 与全套 `tools/tests/` 单测。
- **自检实测：**
  - `cd tools && npm run typecheck`：**0 错误**；
  - `node tools/tests/orchestrator_v1_test.ts`：**187 / 187 通过**；
  - `node tools/tests/orchestrator_v1_1_test.ts`：**156 / 156 通过**（含真实 `git commit` + 壳脚本钩子授权/未授权/禁改路径合并守卫）；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：**121 / 121 通过**；
  - `node compiler/tools/docs_audit.ts`：`AGENTS.md` 5.1 KB，失效链接 **0 个**；
  - `node tools/preflight.ts --task T-20261126-orch-accept-merge-develop --base develop`：将在提交后复测验证退出码 0。
- **未推送**：本地分支 `T-20261126-orch-accept-merge-develop`，待独立验收与用户确认合入。
