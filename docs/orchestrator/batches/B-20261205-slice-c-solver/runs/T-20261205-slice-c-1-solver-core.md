# T-20261205-slice-c-1-solver-core 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-1-solver-core.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-1-solver-core；最新提交：a5e9f70d
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h59m（Agent 2h28m + 测试 1h30m）；消耗：agy 749.3k · claude 8.56M ($6.39)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:50 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 20:08:56 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 20:09:05 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-slice-c-1-solver-core 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 21:51:56 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 118eb9c8 |
| 2026-12-05 22:12:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-1-solver-core |
| 2026-12-05 22:47:26 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-05 23:19:45 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ab7ac37a |
| 2026-12-05 23:33:06 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-1-solver-core |
| 2026-12-06 00:09:35 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），主检出暂不满足自动合入本地 develop 条件，终态已推送 orch/T-20261205-slice-c-1-solver-core |
| 2026-12-06 11:59:20 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 develop，已自动清理 worktree 与锁 |

## 主控实测

- 预检分步耗时：preflight 2m35s · regress 10m38s · regress --catalog 0s；合计 13m13s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · E16x 交叉校验（--full --with-cli） 25m16s · regress --catalog 1s · 导出基准树 4s · patch_census 2s · impact_scan 5m57s · fuzz 1m28s；合计 32m49s
- regress --full --with-cli：47/47（42 项复用 PREFLIGHT 在 1058105e 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78 | 28 | 9 | 264 | 128 | 45 | 12（+1） |
- impact_scan：可比 8132 个，预测外 0 处
- fuzz：种子 464971001，健全性缺陷 0/0

## 任务告知与需留意事项

- 本单零修改既有生产检查器，但 G4 期间 2 核宿主机受并发批次高负载（load 5.55～9.07）影响，E38 检查耗时守卫在提交态（2.61s/3.48s/9.93s）与基准 1182a735（2.61s/4.34s/13.53s）均 2/3 超阈值，请验收线在低负载窗口复验 E38。
- 为保证 solver_diff.ts 矩阵与模糊输入同源，向 compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 各新增只读 --emit-units=<path> 选项，不影响任何既有 CLI 与门禁行为。
- 为保证 solver_diff.ts 矩阵与模糊输入同源，compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 保留只读 --emit-units=<path> 选项，不影响既有 CLI 与门禁行为。
- 返工修复 B2 后，?opt_int / ?opt_float 遇 InferNullable(...)（H13）自然收敛为零诊断、外壳 i64?、内层数值叶子 i64+NullLift，供 C-2 接入四壳时沿用。
- 本单没有关闭也没有新登记任何台账；交接单没有点名台账或提案，todo.md 没有 C-1 单独的待办行，本轮不改。
- H13/H20（?opt_int 遇 InferNullable）的合流结果由首轮的“E0312，外壳 <opaque>?”变为“零诊断，外壳 i64?”；设计卡表 1 没有列出这一格，C-2 接入时要用 solver_diff 和基线对照确认这个口径。
- commitSession 先写 slot 的 coerce、后写 pendingCoerces，叶子既有 ToDyn 这类叶子级转换又走过 InferNullable 分支时，补挂的 NullLift 会被覆盖；目前没有构造出合法的触发程序，建议 C-2 接入时合并成一处写入。
- InferNullable 分支里第二道 occurs check 是冗余防御（R5 等价变异），保留无害。
- 首轮告知仍然成立：solver_diff 没覆盖 check.ts:2174 这条路径；fuzz.ts --emit-units 在 --gc-fault 档下生成的单元序列与真实运行不同。
