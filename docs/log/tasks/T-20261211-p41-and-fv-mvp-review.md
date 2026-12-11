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

- **`P-41 v1`：需修订后再拍板**。初版 Blocker 2 / Major 5 / Minor 6；2026-12-12 修订后 Blocker 1（`uncheck` 无构建闭环）/ Major 6 / Minor 6；新增 `P41-Q9`～`Q13`。
- **MVP 设计 `v1`：需修订后再拍板**。Blocker 3（视图别名未建模；struct invariant 假设边界；`uncheck` / `requires` 前提）/ Major 10 / Minor 9；新增 `MVP-Q6`～`Q10`。
- 既有偏差（非本提案引入）：解析器接受同一行无 `;` 的两条语句，与 `R14 §1.4` 不符，待用户决定是否登记台账。

## 4. 2026-12-12 修订

- **用户意见**：Release 关闭用户断言可以接受（与 C/C++ 惯例一致）；内建检查是否在运行期执行，交给用户在构建选项中配置——已充分验证的程序可关闭检查换性能，对安全有绝对要求的打开检查。
- **处理**：P-41 附录把原 Blocker PB1 降为 Major，改写为 PM6“构建期运行期检查档位”。建议三档 `all` / `unproven` / `none`，默认 `all`；关闭后溢出定为回绕、越界为未定义行为；首期只覆盖算术与内建下标 / 尺寸检查；按包配置；档位入构建指纹与 TCB 报告；`jrt` 始终检查。新增 `P41-Q13`，改写 `P41-Q8` 意见。
- MVP 附录：MB2 问题 3 与建议 4、MB3、MM10 中原引用 PB1 的结论改为引用 PM6；严重度计数不变。
- 这是对现行 L0 承诺（R05 §2.2、R04 §6.5、R02 §1.3）的修改方向，按铁律 3 须走提案；本单只改评审附录，未动规范。

## 5. 2026-12-12 台账登记

- 经用户同意，将“解析器接受同一行两条语句之间不写 `;`”登记为 [`D466`](../../ledger/compiler.md#d466)（🟡 Minor，待裁定）；`ledger_seq.ts alloc D 1` 领号（`D465` 已被其他线领走）。
- 补充核对：`R14` 附录 A `Block = "{" , { Stmt } , [ Expr ] , "}"` 不含分隔记号，问题实为规范正文与 EBNF 自相矛盾，编译器随 EBNF。

## 6. 2026-12-12 第二轮定点复核（`v2` @ `0fafa4492`）

- 附录 A 与 `1be9dfc83` 逐字比对一致。
- 逐条核对附录 B 对账表，并在仓库里核对 `v2` 新引用的事实：`R14 §1.5` 现为 14 级（`??` 12、`|>` 13、赋值 14）；`rd_parser.ts` 函数头确有契约循环内与“头与块之间”的 `skipSemis`；`R16 §3` 第 6 条；`R05 §1.1` `FV-1`～`FV-12`；`targetPtrBytes` 只在 `tools/std_test/c99_gate.ts`；`regression_catalog.md` 现最大 `E50`；`lower_import_guard.ts` 已有规则 7、8；`library/std/slice/ops.jn` 含 `FVM-3b` 清单全部函数。
- 新探针：`x18`（同根 `mut` + 只读实参 → `E0106`）、`x19`（`slice(3, 2)` → `INDEX_OUT_OF_BOUNDS`，`slice(5, 0)` → `INDEX_OUT_OF_BOUNDS`，`slice(1, -1)` → `BAD_LENGTH`）。`run_probes.sh` 在 `develop` @ `0422c8b2d` 与 `f1aef1080` 均 24/24 PASS。
- 结论：Blocker / Major 全闭环；P-41 残留 Minor 5，MVP 残留 Minor 4 + 笔误 1；不影响拍板方向。本机无 z3，求解器判断仍为推导。
