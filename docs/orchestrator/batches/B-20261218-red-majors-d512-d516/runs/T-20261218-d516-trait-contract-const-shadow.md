# T-20261218-d516-trait-contract-const-shadow 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261218-d516-trait-contract-const-shadow.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261218-red-majors-d512-d516
- 工作分支：orch/T-20261218-d516-trait-contract-const-shadow；最新提交：efd0b412
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 44m31s（Agent 33m50s + 测试 10m41s）；消耗：agy 484.6k · claude 2.91M ($2.06)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-18 12:17:28 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-18 13:04:07 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-18 13:04:07 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261218-d516-trait-contract-const-shadow 与独立 worktree，本单不需要第 0 步 |
| 2026-12-18 13:30:38 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 576736e0 |
| 2026-12-18 13:30:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261218-d516-trait-contract-const-shadow |
| 2026-12-18 13:48:52 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（9318b886，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m31s · regress 6m23s · regress --catalog 0s；合计 8m54s
- verify：通过 @10ed2778（第 1 次，534.0s；regress 52/52）
- 预检分步耗时：preflight 6s · regress --catalog 0s；合计 6s
- preflight：退出码 0；regress 52/52（复用 10ed2778）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --fast） 1m4s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 25s · fuzz --gc-fault 11s；合计 1m41s
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 10ed2778 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 108 | 45 | 7 | 213（-1） | 173 | 39 | 13 |
- impact_scan：可比 7357 个，预测外 0 处
- fuzz：种子 387441005，健全性缺陷 0/0
- fuzz_gc_fault：种子 387441006，健全性缺陷 0/0

## 任务告知与需留意事项

- 顺手同源根治了 3 处与 IdentExpr.declKey 顺序完全同根的遮蔽漏洞（契约直接调用模块/泛型函数、契约引用模块类型关联常量/静态头、const_eval 常量求值），均已补入双端常驻测试（T6、T7）并由 7/7 撤回变异锁死。
- 已核查 rebindTraitContractExpr、fv/vir_lower 与 backend/lower/mono，确认其均已严格区分 declKey 有无，无需改动。
- 批次种子 387441003 在 fuzz 3000 中命中已知工具假阳性 D364（E0106/E0106-P32 单文件包装漏兄弟模块，develop 基线 1:1 复现），已如实登记并追加种子 387441004 实测健全性缺陷 0/0。
- 覆盖面提醒：gen.ts 的 exprScalar 带键分支撤回后测试仍全过（撤回变异 A4 存活）；另有几处辅助判别守卫没有专门锁住它们的用例，包括 resolveExprArenaTy、exprConcreteType、exprTypeSetParam、recvTpIdx、isSimplePlaceRoot 和 ValStmt 类型形参传播。它们只在缺类型信息时兜底，目前没有已知能走到出错的程序，不阻塞。
- 验收时把 D496 探针 F01~F03、B01 的期望从 known 转正为 ok/ok/fault/ok，实测全部 PASS。
- 实施方顺带修的同根问题已在基线上证实：跨模块常量函数体内读本模块常量（P03/P04，基线双端都不可执行，或 C99 编译失败）；契约里的模块函数被同名函数值形参劫持（P05，基线静默通过）。
- 本批次两单（D512、D516）都已验收，已勾选 docs/plan/todo.md 里的批次待办 B-20261218-red-majors-d512-d516；本单没有新登记台账。
