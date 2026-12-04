# T-20261204-p38-2-jrt-oracle-and-formal 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261204-p38-mut-slice
- 工作分支：orch/T-20261204-p38-2-jrt-oracle-and-formal；最新提交：9e3a38a0
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h14m（Agent 2h53m + 测试 20m27s）；消耗：agy 3.03M · claude 20.08M ($10.99)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-04 09:19:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-04 13:18:03 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-04 13:18:03 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261204-p38-2-jrt-oracle-and-formal 与独立 worktree，先做第 0 步 |
| 2026-12-04 13:35:10 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 99474c07 并推送 |
| 2026-12-04 13:40:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-04 15:00:04 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b802a788 |
| 2026-12-04 15:04:41 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261204-p38-2-jrt-oracle-and-formal |
| 2026-12-04 15:23:07 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-04 16:13:03 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7e7a5525 |
| 2026-12-04 16:17:37 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261204-p38-2-jrt-oracle-and-formal |
| 2026-12-04 16:32:40 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（fcef9a73，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m4s · regress 3m26s · regress --catalog 0s；合计 4m29s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收复用 PREFLIGHT 同提交 d9382b7a：--mode lean 通过（X1✅ X2✅ X3✅ X4✅ X5✅）
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --with-cli） 4m33s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 57s · fuzz 12s；合计 5m43s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 d9382b7a 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78 | 27 | 9 | 264 | 128 | 45（+3） | 11 |
- impact_scan：可比 7968 个，预测外 0 处
- fuzz：种子 180747013，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记 2 条台账（按第 0 步核对补充）：docs/ledger/compiler.md 新登记 D378（ownership_checker.ts 的 E0106/E0202 修复建议推荐不存在的裸块 { ... }，关联 P38-Q14）；docs/ledger/spec_gap_ledger.md 新登记 G-54（P-38 §2.5 微矩阵 2 impl mut []i64 写 E0513 与 next/00 ImplDecl 文法实报 E0105 不一致，待用户裁定）。
- docs/ledger/formal.md#fm2 已更新为“已修，待独立验收”：Lean 4 Predicates.lean 与 formal_diff.ts 已升级为 16 槽位（新增 isExclusiveView），实测 predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)，待独立验收关闭。
- 两处 P-38 前既有运行期单测按独占语义同步调整：compiler/tests/runtime/jrt_tests.ts:8238-8246（D336 [N]T 双向同步单测将独占切片 sa 放入内层作用域后再直访宿主）与 compiler/tests/runtime/exec_tests.ts:956（S2.1 new stack 单测标注由 []i64 改为 mut []i64）。
- compiler/src/sema/builtin_sync.ts 的 FAULT_CODE_NAME_MAP 已补入 ExclusiveViolation: "EXCLUSIVE_VIOLATION"；既有 GcCycleLeakDetected 仍不在该映射中，按核对补充未顺手扩改。
- Fuzz --gc-audit=stress 种子 180747009 命中既有基线已登记审计缺陷 D377（W0308/W0308-N16 make_cb(own c)，0 健全性缺陷，与 P-38 无关）；已另取新种子 180747011 重跑 --gc-audit=stress 3000 轮 EXIT 0（0 健全性缺陷、0 审计缺陷、0 R5b），均已如实登记于批次 fuzz_seeds.json。
- P-38 提案卷首、proposal/README.md 与 docs/plan/todo.md §4.2（Phase 1.1-G4a）均已更新至“自检通过，待独立验收”，留待验收线通过后收口为“已验收”并勾 [x]。
- 新登记 2 条台账：docs/ledger/compiler.md D378（ownership_checker 修复建议推荐不存在的裸块）与 docs/ledger/spec_gap_ledger.md G-54（P-38 微矩阵 2 impl mut []i64 写 E0513 与 next/00 实报 E0105 不一致，待裁定）。
- docs/ledger/formal.md#fm2 已修至 16 槽位（predicate 133/133, matrix 238/238, formal_lags=0），待独立验收关闭。
- 返工轮对齐临时独占标签借用区间后，E23 差分中 1 条原因临时视图寿命过长误报 EXCLUSIVE_VIOLATION 的非内存被拒语料单元收敛回非内存归类（拒绝且违例 362→361，非内存规则拒绝 1094→1095），健全性缺陷保持 0/0。
- 两处 P-38 前既有运行期单测按独占语义同步调整（jrt_tests.ts:8238-8246、exec_tests.ts:956）；builtin_sync.ts FAULT_CODE_NAME_MAP 基线既有缺项 GcCycleLeakDetected 按核对补充未顺手扩改。
- Fuzz --gc-audit=stress 种子 180747009 命中既有基线已登记缺陷 D377（0 健全性缺陷）；另取新种子 180747011 重跑 3000 轮 EXIT 0（0 健全性缺陷、0 审计缺陷、0 R5b）。
- P-38 提案卷首、proposal/README.md 与 docs/plan/todo.md §4.2 均按规程标至“自检通过，待独立验收”，待验收线收口为“已验收”并勾 [x]。
- 写探针时再次命中已登记的基线缺陷 D373：`while f() is some(k)` 检查通过但 jrt 报 UAF，基线同样复现，与本单无关，只引用、未重复登记。
- 撤回变异 W4（删掉 if 条件求值后的释放）后测试仍全绿：这处是兜底层，条件内部的调用、运算、下标已各自释放；以后若被当作冗余删掉，不会有测试报警。
- todo.md §4.2 `Phase 1.1-G4a` 复选框未勾：验收线没有 docs/plan/ 写权限，需合入后或在波次出口补勾。
- E23 的“拒绝且违例”从 362 降到 361、“非内存规则拒绝”从 1094 升到 1095：一个语料单元不再误报 EXCLUSIVE_VIOLATION，回到正常归类，健全性缺陷仍为 0/0。
- D378（诊断文案推荐不存在的裸块）和 G-54（微矩阵 2 的 E0513 与 ImplDecl 文法不一致，待用户裁定）是本单新登记的条目，仍开放。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md 多处引用不存在的 docs/ledger/formal_lags.md，仓库实际路径为 docs/ledger/formal.md（含 FM2），本步已按实际路径对账并记录。
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/rules/implementation_sop.md §5 禁止将实施方门禁提升到 --full/--with-cli（本单未改动例外项）冲突，已在请验收线确认项 #4 提请核对线明确实施阶段实跑档位。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求实施方跑 regress --full --with-cli，与 implementation_sop.md §5“交接单不得把实施方门禁提升到 --full / --with-cli”冲突；按 SOP 更具体条文裁断，实施线只跑全量 regress 和 --catalog（不带 --full），--full 归验收线，--with-cli 归合入前。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单仍引用已退役的 checkFaultLeaks 开关和不存在的 docs/ledger/formal_lags.md，交接单模板或起草自查没有核对引用的符号和路径是否存在；本轮在 step0_notes 里给了替代口径。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线核查要点”要求验收通过时勾选 docs/plan/todo.md §4.2 `Phase 1.1-G4a`，但编排模式下验收线的可写范围不含 docs/plan/；本轮没有改，已在报告和交接单复核结论里注明，留给合入后或波次出口处理。
