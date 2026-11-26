# T-20261126-orch-accept-merge-develop：移除 `MERGE_GATE`，由验收线对齐合并并直合本地 `develop`

- **日期：** 2026-11-26
- **执行方：** `agy-code`
- **分支 / worktree：** `T-20261126-orch-accept-merge-develop`（`/home/ubuntu/workspace/.worktrees/jenny/T-20261126-orch-accept-merge-develop`，基线 `develop @ 95b071e2`）
- **交接单：** [`docs/handoff/T-20261126-orch-accept-merge-develop.md`](../../handoff/T-20261126-orch-accept-merge-develop.md)
- **台账：** 无需更新台账（本单为编排器流程与工具增强，不涉及编译器缺陷或临时措施）

---

## 背景与用户拍板（2026-11-26）

原 `MERGE_GATE` 预演合并阶段存在两个实际摩擦：① 基准未动时重跑整套 `regress --full` 浪费耗时；② 真遇到合并冲突（多数为 `*.gen.ts` 生成物或台账/语料撞号）时只报熔断不解冲突，仍需人工处理。用户 2026-11-26 拍板三项口径：

1. **移除独立 `MERGE_GATE` 阶段**，验收前先将任务分支与最新基准对齐（无冲突由主控自动 `git merge --no-ff`，有冲突交验收线解决），主控在合并态上跑唯一一次 `regress --full --with-cli`；
2. **允许验收线解决全部合并冲突**：要求做成单独一笔 Merge commit、由主控在合并后提交上实测全量回归、并在验收报告单列 `## 合并解冲突清单`；
3. **验收通过后直接合入本地 `develop` 并更新 `plan.md` 关闭任务**（只合入与提交本地 `develop`，绝不推送 `develop` / `master`；主工作区不满足安全守卫时降级停在 `READY_TO_MERGE`）。

---

## 做了什么（含修法性质逐项标注）

| 项 | 改动内容与位置 | 修法性质 | 说明 |
| :-- | :-- | :-: | :-- |
| 1. 移除 `MERGE_GATE`，扩展 `auto_merge_develop` | [`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts)：`FLOW_STATES` 精简为 8 个流转态（移除 `MERGE_GATE`）；`auto_merge_develop` 改为 `boolean`（缺省默认 `true`，兼容旧批次显式 `false`），`auto_push_develop` 继续类型层 + 运行时双重锁死 `false`；`TaskRunState` 新增 `accRun.mergeTarget` / `mergeConflictFiles` 与 `mergeResolution` | **根本** | 取消空转预演阶段，保持历史 `batch.json` 向后兼容 |
| 2. 授权 Merge commit 守卫分层 | [`tools/orchestrator/accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts)：`AcceptContextFile` 支持 `mergeTarget`；新增 `checkAcceptMergeState`，仅当 `MERGE_HEAD === mergeTarget` 时在 `pre-commit` 中放行解冲突文件白名单（仍继续跑禁改路径、密钥、四大 `*-check` 与 `tools` 类型检查），未授权合并或目标不符直接拒绝 | **根本** | 单一规则源同时守卫常规验收白名单与授权合并边界 |
| 3. `ACCEPTING` 合并唯一一次 `--with-cli` | [`tools/orchestrator/gates.ts`](../../../tools/orchestrator/gates.ts)：删除 `runMergeGate` / `MergeGateResult`；`computeAcceptanceFacts` 改为运行唯一一次 `node tools/regress.ts --full --with-cli` | **根本** | 消除重复 `--full` 回归 |
| 4. 验收前对齐基准、解冲突与直合本地 `develop` | [`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts)、[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)、[`tools/orchestrator/plan_sync.ts`](../../../tools/orchestrator/plan_sync.ts)、[`tools/orchestrator/notifier_lark.ts`](../../../tools/orchestrator/notifier_lark.ts)：新增 `alignBaseBeforeAccept`、`inspectAcceptanceMerge`、`promptAcceptMergeConflict`、`checkLocalBaseGuard`、`syncPlanOnLocalBase`、`completeAcceptedTask`；`resolveBaseRef` 在 `auto_merge_develop: true` 时优先识别领先或等于远端的本地 `develop`，让同批下一单直接承接上一单本地合入；验收通过且主工作区干净时自动合入本地 `develop`、清理 worktree/分支/锁、同步提交 `plan.md` 并迁 `MERGED`（不推送）；主工作区脏或不在 `develop` 时安全降级 `READY_TO_MERGE` | **根本** | 彻底打通“解冲突 → 实测回归 → 验收 → 合入本地 develop → 关单推下一单”闭环，零接触未提交主工作区 |
| 5. 规范与单测同步 | 更新 [`AGENTS.md`](../../../AGENTS.md) 铁律 10（5.1 KB ≤ 8 KB）、[`docs/rules/acceptance_sop.md`](../../rules/acceptance_sop.md)、[`docs/rules/agent_collaboration.md`](../../rules/agent_collaboration.md)、[`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)；更新并新增 [`tools/tests/orchestrator_v1_test.ts`](../../../tools/tests/orchestrator_v1_test.ts)（Case 1/2/4/7/7b/8）与 [`tools/tests/orchestrator_v1_1_test.ts`](../../../tools/tests/orchestrator_v1_1_test.ts)（Case 8c-2 真实壳脚本 `git commit` 授权/未授权/禁改路径合并守卫与 Case 18） | **根本** | 规则、代码与真实 CLI/钩子端到端用例同批同步 |

---

## 验证（实测）

1. **`tools` 类型检查**：`cd tools && npm run typecheck` → **0 错误**。
2. **编排器与地基全量单测**：
   - `node tools/tests/orchestrator_v1_test.ts`：**187 / 187 断言通过，0 失败**（含新 Case 7：验收前冲突自动交验收线单独 Merge commit 解决 → 主控跑唯一一次 `regress --full --with-cli` → 校验 `## 合并解冲突清单` → 直合本地 `develop` 并提交 `plan.md` 不推 `origin/develop` → 自动拉起并合入第 2 单 `TB`；缺失清单续接拦截；回归红灯阻断合入；脏主工作区安全降级 `READY_TO_MERGE` 与清理后自动补合入）；
   - `node tools/tests/orchestrator_v1_1_test.ts`：**156 / 156 断言通过，0 失败**（含新 Case 8c-2：经真实 `tools/githooks/pre-commit` 壳脚本与真实 `git commit` 验证未授权合并拒绝、授权合并夹带 `docs/design/archive/` 拒绝、授权合并解冲突放行）；
   - `node tools/tests/preflight_hooks_tickets_test.ts`：**121 / 121 断言通过，0 失败**。
3. **文档审计**：`node compiler/tools/docs_audit.ts` → `AGENTS.md` 5.1 KB（≤ 8.0 KB），失效链接 **0 个**（153 个文件）。
4. **提交态预检**：提交后在 HEAD 运行 `node tools/preflight.ts --task T-20261126-orch-accept-merge-develop --base develop`（见交接单汇总）。

---

## 没做 / 交接

- **修法性质汇总**：根本 5 项 / 补丁 0 项 / 新临时措施 0 项。
- **明确未做**：
  - 未开放 `auto_push_develop`（仍类型层 + 运行时双重锁死 `false`，`develop` / `master` 推送仍由用户执行）；
  - 未修改 `compiler/`、`library/` 与语言规范卷；
  - 未修改历史批次 `docs/orchestrator/batches/*/batch.json`（保留 `auto_merge_develop: false` 向后兼容）。
- **状态**：🔎 自检通过，待独立验收（未推送）。

## 需留意事项（告知）

- 现有 12 个历史批次的 `batch.json` 均显式写了 `"auto_merge_develop": false`，本单保持向后兼容，不会影响 `status --all` 或旧批次行为；新建批次不写该字段时默认 `auto_merge_develop: true`（合入本地 `develop`、绝不推送）。

## 流程摩擦

- 无。
