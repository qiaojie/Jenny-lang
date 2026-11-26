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
