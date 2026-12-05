# T-20261205-spec-clean-1-foundation 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-1-foundation.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-rewrite
- 工作分支：orch/T-20261205-spec-clean-1-foundation；最新提交：43c1807e
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h7m（Agent 45m15s + 测试 22m37s）；消耗：agy 717.6k · claude 9.05M ($4.22)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 11:41:58 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 14:33:01 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 14:33:02 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-1-foundation 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 15:08:02 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e1874a88 |
| 2026-12-05 15:17:13 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-1-foundation |
| 2026-12-05 15:41:14 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（b7ce5ed7，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m50s · regress 7m15s · regress --catalog 0s；合计 9m5s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 11m41s · regress --catalog 0s · 导出基准树 1s · impact_scan 1m48s；合计 13m31s
- regress --full --with-cli：46/46（42 项复用 PREFLIGHT 在 c975d1be 上的实测；E16x 本次实跑通过）
- impact_scan：可比 8112 个，预测外 0 处

## 任务告知与需留意事项

- 实测规范示例暴露两处基线既有编译器缺陷（本单按范围不改源码与台账）：① catch err 捕获错误联合 T ! (E1 | AnyError) 时触发 TyCoverageError；② bounds_prover.ts:794 处理 UncheckStmt 仅遍历 s.body.stmts 漏检块尾 s.body.tail 序列冻结。
- 清零原源卷 D3/D3f 与拆清 core/04:348 混写块时对部分示例做了自包含补桩或改写（含 R01 管道闭包显式标注参数类型、R03/R04 跨包 E0506/E0204 改标 text 示意、R05 双文件范例改用现行 SlotBuf<T> 并实跑通过），已全量逐条披露于任务日志。
- R03 §4.3 与 R05 §3.5 已按已拍板落地的 P-07 §3.3.3（arena []T 取代已废止的 arena 冻结 Vec）及 P-31/R17 §0（library/builtin/*.jni 为唯一手改源）对齐；R02 §6 第 5 条忠实保留原义，未替待裁定台账 G-57 拍板；未落盘的 R10–R13 均写纯短代号文本。
- 新登记 D382（基线既有，🟡 Minor）：catch err 捕获错误联合返回值（T ! (E1 | AnyError)）时，检查器抛 TyCoverageError 崩溃；R04 §3 示例为绕开它加了一层 authenticate_any 包装，修好后可还原。
- 新登记 D383（基线既有，🟡 Minor）：uncheck 围栏块尾（含块尾 if 内部）的 push/clear 漏报 E0202；验收线试过的写法里证明器都会自行作废长度事实，未构造出越界访问，暂判为规则漏报。
- 新登记 G-58：类型查询三算符（sizeof/alignof/typeid、E0340/E0341）实际在 R03 §2.2，但已落地的 R14 §1.2、R15 E0340/E0341 两行、C02 附录 A 第 13 行写成 R03 §3.2。根子是映射备忘 §3 两行自相矛盾，建议第 4 单统一改成 R03 §2.2。
- G-05 状态列已追加 Spec-Clean-1 阶段已验收：三处正式章混写块都已在净版拆清，整条仍待第 4 单把 R01–R17 纳入 ZERO_DEBT_VOLUMES 后关闭。
- G-57 仍开放：R02 §6 第 5 条照源卷原义誊写，没有替用户拍板，第 4 单切流前仍需用户裁定。
- 日志漏披露的一处源义同步：R02 §8.2 第 3 条把“未来放开的 gc”改成直接列入 gc，与现行编译器一致（gc T 缺 Boxable 报 E0515），不影响结论。
- 门禁覆盖面：spec_audit --zero-debt 不查反例诊断是否来自声称的规则，也不查 Rxx §y 是否指对了内容；G-58 这种节号存在但指错节的问题，第 4 单 D1 适配后仍然查不出来。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明运行 preflight.ts --base origin/develop，而本批前序单仅合入本地 develop 未推送远端，导致 --base origin/develop 会混入前序单改动；本单按提示词口径使用 --base develop 完成预检。
