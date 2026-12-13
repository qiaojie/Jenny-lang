# T-20261213-fvm-2-scalar-loop-smt-z3 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261213-fvm-2-scalar-loop-smt-z3.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261213-fvm-2
- 工作分支：orch/T-20261213-fvm-2-scalar-loop-smt-z3；最新提交：f2da56ed
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 2h24m（Agent 1h28m + 测试 55m54s）；消耗：agy 1.41M · claude 15.72M ($7.10)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-13 18:19:43 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-13 18:19:45 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-13 18:19:47 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261213-fvm-2-scalar-loop-smt-z3 与独立 worktree，先做第 0 步 |
| 2026-12-13 18:28:25 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261213-fvm-2/decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md |
| 2026-12-13 18:29:08 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-13 19:12:03 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 1a633530 |
| 2026-12-13 19:12:24 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261213-fvm-2-scalar-loop-smt-z3 |
| 2026-12-13 19:38:31 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 2 个，自主返工） |
| 2026-12-13 20:11:05 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6bb733bb |
| 2026-12-13 20:11:27 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-13 20:14:41 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c082d3bf |
| 2026-12-13 20:27:26 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261213-fvm-2-scalar-loop-smt-z3 |
| 2026-12-13 20:45:50 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（c936579e，未推送） |

## 主控实测

- 自检分步耗时：preflight 4m7s · regress 12m55s · regress --catalog 0s；合计 17m2s
- verify：通过 @e0469666（第 1 次，1022.5s；regress 50/50）
- 预检分步耗时：preflight 14s · regress 12m23s · regress --catalog 0s；合计 12m37s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 1m45s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 48s；合计 2m35s
- patch_census：| 合计 | 101 | 42 | 5 | 214 | 165 | 33 | 13 |
- impact_scan：可比 9763 个，预测外 0 处
- fuzz：种子 412084001，健全性缺陷 0/0
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 ea635e29 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 依用户决策 Q1 选 A，本单同步更新了 compiler/tests/parser/run_tests.ts:546-564 的 FVM-1 占位测试为 FVM-2 真实 CLI 懒加载冒烟断言，其余改动严格限定在 compiler/src/fv/** 与 compiler/tests/fv/**。
- 在 Z3 5.4.1 上实测两变量乘除非线性用例 5 个目标：证毕 4、证伪 1、unknown 0（unknown 率 0%），耗时 2,291ms；导出副本 M4 撤回变异暴露 S3 原用例漏测外层出口路径，已在 1a73bbea6 补齐 s3_nested_exit 负例锁并 100% 击杀。
- 本单未触碰台账、规范卷与 E51/E52 门禁，无需更新台账；聚合体/调用摘要、视图别名描述符/内建表、E51/E52 常驻门禁接入分别按路线留待 FVM-3a、FVM-3b 与 FVM-4。
- 在 D474（jrt 返回点按当前作用域求值 ensures）口径裁定前，本轮对返回点被内层局部变量遮蔽且被 ensures 引用的形参统一报 FV_UNSUPPORTED_CONSTRUCT 失败关闭，保证任意口径下绝不误判证毕。
- 验收报告可选项 #4（w02：语句级 @trusted 声明局部绑定 val y = ... 后在后续语句读取 y 报 FV_UNSUPPORTED_CONSTRUCT）属完备性缺口而非健全性漏洞，已按建议在任务日志注明留待 FVM-3a 统一补齐。
- 本轮无需更新台账（D474 属基线 jrt 既有缺陷，由验收线登记待用户裁定）。
- D474（jrt 返回点 ensures 名字劫持）属基线既有缺陷且待用户裁定，本单在裁定前对返回点遮蔽形参保持 FV_UNSUPPORTED_CONSTRUCT 失败关闭。
- 可选完备性缺口 w02（语句级 @trusted val 声明后在后续语句读取）按返工清单第 4 条允许继续保持失败关闭，留待 FVM-3a 一并补齐。
- 测试锁缺口（不阻塞）：撤回变异 RB3（语句级 @trusted 里不检查 if 值表达式分支块尾的调用）在 compiler/tests/fv 中存活，实现正确，留出探针 rw08 可杀，已在 todo.md 新增待办，建议随 FVM-4 接入 E51/E52 时补锁。
- D474 仍开放：jrt 在返回点按当前作用域求值 ensures（基线既有），契约名字作用域口径待用户裁定；src/fv 侧目前对被遮蔽且被引用的形参失败关闭，裁定后需要同步放宽。
- 沿用上一轮的告知项：闭区间 for 的精确计数后置不可证（健全但不完备）；@trusted val y 之后读 y 会失败关闭，留给 FVM-3a；验证核要到 FVM-4 才接入 regress。
- P-41 提案状态行与提案总表已追加“本单部分已验收”（本单只落地 FVM-2 一步）。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md §0/§2.2 严禁修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外的文件，同时 §4 #1 要求 regress.ts --full 全绿，但 FVM-1 遗留在 compiler/tests/parser/run_tests.ts:546-564（E8）的占位断言在真实 runVerifyCli 上线后必红，导致两条要求无法同时满足；已按协作规范停单上报 NEED_HUMAN(SCOPE_CHANGE)。
