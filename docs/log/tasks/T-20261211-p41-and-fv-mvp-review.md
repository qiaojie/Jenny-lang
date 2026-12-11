# 任务日志：`T-20261211-p41-and-fv-mvp-review`（`P-41 v1` 与 Phase 1 MVP 验证器设计联合独立红队评审）

- **日期**：2026-12-11
- **Agent**：`claude-acceptance`（非作者；两份文档均由 `agy-design` 起草）
- **交接单**：[`T-20261211-p41-and-fv-mvp-review`](../../handoff/T-20261211-p41-and-fv-mvp-review.md)
- **基线**：`develop` @ `f1aef1080`
- **工作位置**：独立 worktree `/home/ubuntu/workspace/jenny-wt-p41rev`，分支 `T-20261211-p41-and-fv-mvp-review`

## 1. 计划

1. 复测 P-41 §1.2 的 B1–B4；
2. 逐条核对两文引用的 `R01` / `R02` / `R04` / `R05` / `R14` / `R15` / `R16`、`rd_parser.ts` / `lexer.ts` / `bounds_prover.ts` / `regress.ts` / `lower_import_guard.ts`、`library/std/slice/ops.jn` 和 `v0.3` 总计划车道表；
3. 按交接单 §2 的攻击面写只读探针，并核对 `jn_tdiv` / `jn_trem`；
4. 在两文末追加附录 A，补交接单汇总。

## 2. 实测记录（提交态）

- 探针目录 [`docs/tests/2026-12-11_p41_fv_mvp_review_probes/`](../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md)：`bash run_probes.sh <仓库根>` **22/22 PASS**，退出码 `0`。
- B1–B4 与提案记录一致（`E0711` / `E0105`×5 / `E0112` / 零诊断）。
- `jn_tdiv` / `jn_trem`：15,500 点 0 不一致。
- 导出副本变异：`decreases` 加入 `LINE_START_CONTINUE` 后 `x2` 仍通过（原因是解析器接受同一行无 `;` 的两条语句，见 `x17`）。
- 本机无 z3，求解器相关判断均为推导。

## 3. 结论

- **`P-41 v1`：需修订后再拍板**。Blocker 2（入口假设与 Release 擦除；`uncheck` 无构建闭环）/ Major 5 / Minor 6；新增 `P41-Q9`～`Q12`。
- **MVP 设计 `v1`：需修订后再拍板**。Blocker 3（视图别名未建模；struct invariant 假设边界；`uncheck` / `requires` 前提）/ Major 10 / Minor 9；新增 `MVP-Q6`～`Q10`。
- 既有偏差（非本提案引入）：解析器接受同一行无 `;` 的两条语句，与 `R14 §1.4` 不符，待用户决定是否登记台账。
