# T-20261122-orch-batch-scaffold-fix：修复批前规划提交被误判为“已合入实施提交”

- **Agent：** `agy-code`
- **状态：** ✅ 自检通过（用户直接授权在 `develop` 修复以疏通 `D209` 试跑）
- **来源：** 用户 2026-11-22 首轮 `B-20261122-d209-trial` 试跑实测发现（提交 `7bfb500d` 同批包含 `handoff` + `batch.json` + `plan.md` 且带 `Task: T-20261122-d209`，被 `isMergedIntoBase` 与 `tickets.ts` 误判为 `MERGED` / `已验收/已关闭`）
- **分支和起点：** `develop`（起点 `7bfb500d`）
- **性质：** 根本解决（无需更新 R15 台账，无临时补丁）

## 做了什么

- 在 `tools/tickets.ts` 定义并导出单一真值判定函数 `isImplFile(file, taskId, handoffRel?)`：排除交接单本身与 `docs/orchestrator/batches/<batch>/{batch.json,plan.md}` 两类批前规划脚手架文件（`runs/`、`issues/`、`decisions/`、任务日志与业务代码仍按实施产出计）。
- `tools/tickets.ts`（`scanLog`）与 `tools/orchestrator/store.ts`（`isMergedIntoBase`）统一复用 `isImplFile`，消除平行逻辑。
- 在 `tools/tests/orchestrator_v1_test.ts`（+2 断言）与 `tools/tests/preflight_hooks_tickets_test.ts`（+1 断言）补回归用例，修前先红确认。

## 验证

- 修前先红：`orchestrator_v1_test.ts` 新增 2 条断言精准变红；
- 修后全绿：
  - `cd tools && npm run typecheck`：0 错误；
  - `node tools/tests/orchestrator_v1_test.ts`：143 / 143 通过；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：104 / 104 通过；
  - 清除误生成的 `.orchestrator/state/B-20261122-d209-trial.json` 后实跑 `node tools/tickets.ts status --active-only`：`T-20261122-d209` 恢复为 `待指派`，零 `[WARN]`；`node tools/orchestrator.ts status B-20261122-d209-trial` 显示 `PENDING`。
