# T-20261205-slice-c-1-solver-core 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-1-solver-core.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-1-solver-core；最新提交：1058105e
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h23m（Agent 2h25m + 测试 57m43s）；消耗：agy 749.3k · claude 5.89M ($3.59)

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

## 主控实测

- 预检分步耗时：preflight 2m35s · regress 10m38s · regress --catalog 0s；合计 13m13s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 20m3s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · impact_scan 2m40s · fuzz 1m1s；合计 23m47s
- regress --full --with-cli：47/47（42 项复用 PREFLIGHT 在 0624f371 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 78 | 28 | 9 | 264 | 128 | 45 | 12（+1） |
- impact_scan：可比 8132 个，预测外 0 处
- fuzz：种子 464971000，健全性缺陷 0/0

## 任务告知与需留意事项

- 本单零修改既有生产检查器，但 G4 期间 2 核宿主机受并发批次高负载（load 5.55～9.07）影响，E38 检查耗时守卫在提交态（2.61s/3.48s/9.93s）与基准 1182a735（2.61s/4.34s/13.53s）均 2/3 超阈值，请验收线在低负载窗口复验 E38。
- 为保证 solver_diff.ts 矩阵与模糊输入同源，向 compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 各新增只读 --emit-units=<path> 选项，不影响任何既有 CLI 与门禁行为。
- 为保证 solver_diff.ts 矩阵与模糊输入同源，compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 保留只读 --emit-units=<path> 选项，不影响既有 CLI 与门禁行为。
- 返工修复 B2 后，?opt_int / ?opt_float 遇 InferNullable(...)（H13）自然收敛为零诊断、外壳 i64?、内层数值叶子 i64+NullLift，供 C-2 接入四壳时沿用。
