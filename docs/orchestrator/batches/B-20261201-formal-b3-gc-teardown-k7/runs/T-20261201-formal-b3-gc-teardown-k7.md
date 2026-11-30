# T-20261201-formal-b3-gc-teardown-k7 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-formal-b3-gc-teardown-k7
- 工作分支：orch/T-20261201-formal-b3-gc-teardown-k7；最新提交：8f80e3ce
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h15m（Agent 1h34m + 测试 41m31s）；消耗：agy 1.03M · claude 8.88M ($6.30)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 01:46:37 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 01:46:39 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 01:46:41 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261201-formal-b3-gc-teardown-k7 与独立 worktree，先做第 0 步 |
| 2026-12-01 01:56:55 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 5bd5c741 并推送 |
| 2026-12-01 02:00:43 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-01 02:40:02 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 cb4cce92 |
| 2026-12-01 02:50:46 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-formal-b3-gc-teardown-k7 |
| 2026-12-01 03:10:19 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-12-01 03:39:48 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 fb23cc11 |
| 2026-12-01 03:50:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-formal-b3-gc-teardown-k7 |
| 2026-12-01 04:03:17 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（210c6348，未推送） |

## 主控实测

- 预检分步耗时：preflight 5m2s · regress 5m28s · regress --catalog 0s；合计 10m29s
- preflight：退出码 0；regress 43/43；catalog 一致
- formal：验收复用 PREFLIGHT 同提交 a4477bc5：--mode tla 通过（X6✅）
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 8m46s · regress --catalog 0s · 导出基准树 1s · impact_scan 1m27s；合计 10m15s
- regress --full --with-cli：43/43（42 项复用 PREFLIGHT 在 a4477bc5 上的实测；E16x 本次实跑通过）
- impact_scan：可比 6777 个，预测外 0 处

## 任务告知与需留意事项

- next/03 §6.4 与 runtime/04 §3.2 关于清扫置 DEAD 时机的措辞差异对本模型安全不变量无影响；导出向量在清扫中途和 Fatal 终态改用逐对象提交口径 gcCommitted，仅在非 Fatal 清扫结束检查点与 Done 终态断言 gcDead，避免倒逼 S2.7 二选一。
- runtime/04 §3.2 第 2 阶段写成逐对象交错清扫，而 next/03 §6.4 与 K7 §5.1 是先拆边再 teardown 的两遍顺序；模型与导出向量按现行主规范两遍处理，S2.7 回放驱动须支持该顺序。
- next/03 §13.4 未限定 GC_CYCLE_LEAK_DETECTED 按域还是按 SCC 报出，模型内部抽象为每类至多 1 次；S2.7 回放 K7-V15 时须断言至少出现 1 次且早于拆边，不写死为 1 次。
- formal/tla/mutations.json 要求全文件变异 ID 全局唯一（B1 已占 M1–M5），本模型采用 K7-M1～K7-M7 命名，后续新增 TLA+ 模型应沿用模型前缀惯例。
- next/03 §6.4 与 runtime/04 §3.2 的置 DEAD 时机与两遍/交错清扫两处措辞差异已通过 gcCommitted/gcAlive 逐对象提交口径与 sentinelStepSemantics 显式解耦，S2.7 回放驱动需支持两遍顺序与三类哨兵步原语。
- 返工顺手收紧了合法 standard 拓扑下 h1 钩子临时 guard 生命期（要求 h1 提交前归还，符合 next/05 §5.3），使合法初态不再进入防御保留分支，基准可达状态数收敛至 21,450 态。
- 临时 guard 的生命期只在动作守卫里收紧（要求 h1 提交前归还），没有对应的不变量；撤掉这条约束仍是 0 违例，只影响合法拓扑会不会走到防御保留，不影响安全性质。
- 导出脚本里 liveEdgeReleaseCounts 仍写死只看 g3→g1 这条边，以后改小世界拓扑须同步修改。
- A13-R9“拆边一半的对象不可观察”只在模型里锁住，第 4 步封闭后与第 6 步期间的 get 探针也没有覆盖，这些留给 S2.7 的 jrt 回放自己补。
- 与上轮相比，向量里只有 K7-V14 的步骤顺序变了（临时 guard 改为在 h1 提交前归还），另在顶层新增 gcAliveScope 与 sentinelStepSemantics；B1 向量未变。
- 本单没有点名台账与提案，未发现基线既有缺陷，没有新登记条目。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】acceptance_sop §3 要求在临时克隆里经真实入口验证钩子；按验收 -acc 分支克隆时，pre-commit 先按验收线可写范围拒绝了提交，看不到要验证的“派生向量禁止手改”规则。改在克隆里从 4dd11ce7 新建非 -acc 分支后重测，才拿到目标报错。
