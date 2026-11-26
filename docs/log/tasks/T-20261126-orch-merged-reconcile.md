# T-20261126-orch-merged-reconcile：合并门禁已合入任务的自动收口

- **Agent：** `claude-code`
- **来源：** 用户 2026-11-26 指派（`B-20261125-s2-wave1b` 决策 Q5 备注“先处理冲突，再研究怎么改进流程”的后续）
- **范围：** `tools/orchestrator/state_machine.ts`、`tools/tests/orchestrator_v1_test.ts`、`docs/design/tools/agent_orchestrator_design.md`

## 1. 问题

`T-20261125-d242-d245-decl-rules` 在 `MERGE_GATE` 预演合并冲突，进入 `BLOCKED_HUMAN`（`resume = MERGE_GATE`），Q5 选 A（动作 `hold`）。用户随后直接在 `develop` 上合并、解冲突并推送（`1d1026a0`），任务分支尖 `f85d6d5d` 已是 `origin/develop` 的祖先，但任务一直显示“预演合并冲突”：

1. `reconcileReadyToMerge` 只收口 `READY_TO_MERGE`，跳过 `BLOCKED_HUMAN`。
2. `doMergeGate` 不先看是否已合入，总是重新预演并跑 `regress --full --with-cli`。
3. `retryTask` 先调 `recordDecisionFiles` 把决策单与 `plan.md` 提交到任务 worktree，分支尖跑到基准前面，`isMergedIntoBase` 判为未合入：retry 后只会再预演一轮、再等用户合入一次编排器文档提交。

## 2. 修法（根本解决，无临时补丁）

- `isAtMergeSide(t)`：`READY_TO_MERGE`、`MERGE_GATE`，或 `BLOCKED_HUMAN` 且 `block.resume === "MERGE_GATE"`。只有这一侧（验收已过）才允许按已合入收口；暂停在验收及之前的单即使被手动合入也不收口，避免绕过验收。
- `reconcileMergedTasks`（原 `reconcileReadyToMerge`）：按 `isAtMergeSide` 筛选；收口暂停单时把 `decisionLog` 中待拍板的条目记为已拍板（choice “已合入”）并清空 `block`；历史记录的 `from` 取实际状态。
- `finishMerged`：从 `doReadyToMerge` 抽出，先清理 worktree / 分支 / 锁再 `transition → MERGED`（`transition` 会向 worktree 提交 `plan.md`，worktree 已清理则不提交）。
- `doMergeGate`：`fetchBase` 后先核对 `isMergedIntoBase`，已合入则记步骤“合入前门禁（已合入，跳过预演）”并 `finishMerged`。
- `retryTask`：暂停点为 `MERGE_GATE` 时先 `fetchBase` 并核对；已合入则不写决策单、不追加提交，回到 `MERGE_GATE` 后经 `doMergeGate` 收口；`--no-run` 时不续跑下一单。

## 3. 测试（先红后绿）

V1 单测新增用例组 7b（`blockAtMergeConflict` 造冲突暂停，`userMergeInWork` 模拟用户在主检出合并本地任务分支、解冲突并推送）：

| 断言 | 修前 | 修后 |
| :--- | :--- | :--- |
| A 未合入时 status 不收口（反例） | ✅ | ✅ |
| A 选 A（hold）后合入，status 收口为 MERGED、清理 worktree / 分支 / 锁、决策索引已拍板、状态落盘、未跑 `--with-cli` | ❌ | ✅ |
| B 未拍板直接合入后 retry：MERGED、未跑 `--with-cli`、清理现场 | ❌ | ✅ |
| B retry 不推送：远端任务分支与 develop 原样 | ✅ | ✅ |
| C 已合入但暂停点 resume = ACCEPTING，status 不收口（反例） | ✅ | ✅ |
| C MERGE_GATE 阶段发现已合入：跳过预演与 `--with-cli`，MERGED 并清理 | ❌ | ✅ |

修前实测：3 红（`有失败：通过 165 条断言，失败 3 条`）。

## 4. 实测（工作区态，提交前）

- `cd tools && npm run typecheck`：0 错误
- `node tools/tests/orchestrator_v1_test.ts`：168 / 168
- `node tools/tests/orchestrator_v1_1_test.ts`：138 / 138
- `node tools/tests/ledger_seq_test.ts`：12 / 12
- `node tools/tests/preflight_hooks_tickets_test.ts`：121 / 121

## 5. 需留意事项（告知）

- 现网 `T-20261125-d242-d245-decl-rules` 本单未动：本修复合入后，用户执行 `node tools/orchestrator.ts status B-20261125-s2-wave1b` 即会收口为 MERGED，并删除 worktree `.worktrees/jenny/orch-T-20261125-d242-d245-decl-rules`、本地分支 `orch/T-20261125-d242-d245-decl-rules` 与锁。
- `status` 收口不同步 `plan.md`（READY_TO_MERGE 收口原本也不同步，worktree 已删，无处提交）；`develop` 上该批次 `plan.md` 的任务行与决策单 Q5 文本仍是收口前的状态，下次 `run` 或人工同步时更新。

## 6. 流程摩擦

- `decideTask` 会替换 `ctx.state` 对象，调用方在拍板前取的 `TaskRunState` 引用会过期（单测 7b 首版因此误判，已改为拍板后重取）。不影响 CLI，属测试编写注意点。

---

## 7. 第 2 轮：批次收口时同步 plan.md（用户 2026-11-26 确认推荐方案）

### 7.1 问题与方案

收口时任务 worktree 已删，`plan.md` 无处提交；中途的单靠下一单分支顺带同步，批次最后一单在 `develop` 上永远停在收口前（`858c2d49` 曾手工对齐 5 份 plan.md）。用户授权 `status` 在本地 `develop` 提交同步（只提交不推送），AGENTS.md 铁律 10 已补授权。

实施时发现方案需收紧：后续任务分支会整段重写 `plan.md`，若在批次中途就往 `develop` 提交、而用户推送前已开下一单，下一单合入时会在 `plan.md` 上冲突。故**只在批次全部结束（MERGED / ABORTED）后提交**，中途维持“下一单分支顺带同步”。这是对已确认方案的收紧（只少提交、不少同步面），已在交付说明中告知用户。

### 7.2 修法（根本解决，无临时补丁）

- `TaskRunState.planSyncPending`：`finishMerged`（`run` / `retry` 收口）与 `reconcileMergedTasks`（`status` 收口）置位。
- `syncClosedBatchPlan(root, spec, state, nowIso)`：有待同步单且批次全部结束时，依次检查守卫（后台进程未运行、主检出在本地基准分支、无进行中的 merge / cherry-pick / revert / rebase、已追踪文件无改动、已包含 `origin/develop`），逐单 `syncPlan` 并提交 `[<验收 Agent>] docs(orchestrator): 收口同步 plan.md（<TaskID> → MERGED）`（`Task:` 尾标，`--no-verify`，机器人身份）后清标记并落盘；守卫不满足返回原因，标记保留，下次 `status` 重试；提交失败回滚暂存与工作区改动。
- 单批 `formatStatus` 与全局 `formatGlobalStatus` 收口后调用，输出“已在本地 develop 提交收口同步 plan.md（sha），未推送，请 git push origin develop”或未执行原因。
- `syncPlan` 新增 `onTaskBranch`（默认 true）：基准分支上同步传 false，否则该单“当前状态”会按分支内交接单推导成“已验收待合入”。

### 7.3 测试

| 断言 | 撤回变异 M1（`syncClosedBatchPlan` 直接返回） | 修后 |
| :--- | :--- | :--- |
| V1 7b-A 批次中途收口不提交、只记标记 | ✅ | ✅ |
| V1 7b-A 批次结束但工作区脏：不提交、提示原因、保留标记 | ❌ | ✅ |
| V1 7b-A 批次结束且干净：本地 develop 新增 1 个提交，只含本批次目录、带 Task 尾标，任务行已验收/已关闭、已并入 develop，未推送 | ❌ | ✅ |
| V1 7b-A 再跑 status 不重复提交 | ✅ | ✅ |
| V1.1 用例 12 全局 status 收口后提交收口同步、不推送 | ❌ | ✅ |

首版实现漏了 `onTaskBranch`，第 3 条断言抓到“当前状态”列为“已验收待合入”，补上后通过。

### 7.4 实测（工作区态，提交前）

- `cd tools && npm run typecheck`：0 错误
- `orchestrator_v1_test.ts`：172 / 172；`orchestrator_v1_1_test.ts`：139 / 139
- `preflight_hooks_tickets_test.ts`：121 / 121；`ledger_seq_test.ts`：12 / 12
- 撤回变异 M1（导出副本）：V1 红 2 条、V1.1 红 1 条，即上表 ❌ 三格

### 7.5 需留意事项（告知）

- 现网 `B-20261125-s2-wave1b`：`T-20261125-d242-d245-decl-rules` 是批次最后一单。本修复合入后执行 `status` 会收口该单，并在主检出干净且在 `develop` 上时提交一次 plan.md 收口同步，需你推送。
- 批次中途手动合入的单（`status` 收口）若后续任务长期不跑，`develop` 上的 `plan.md` 会一直停在收口前，直到批次结束。
- 决策单文件（`decisions/*_Q*.md`）不在收口同步范围：暂停中未拍板就被手动合入的单，`develop` 上的决策单仍显示待拍板（`plan.md` 决策索引已记为已拍板）。
