# T-20261209-ref-0-guards-and-win-regress 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261209-ref-0-guards-and-win-regress.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261209-ref-wave0
- 工作分支：orch/T-20261209-ref-0-guards-and-win-regress；最新提交：3b1ce3c5
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 21m40s（Agent 16m33s + 测试 5m7s）；消耗：agy 354.0k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 01:05:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 01:05:51 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 01:05:52 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261209-ref-0-guards-and-win-regress 与独立 worktree，本单不需要第 0 步 |
| 2026-12-10 01:27:18 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 61741b97 |
| 2026-12-10 01:27:38 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261209-ref-0-guards-and-win-regress |

## 主控实测

- 自检分步耗时：preflight 1m16s · regress 3m35s · regress --catalog 0s；合计 4m51s
- verify：通过 @4fa14a88（第 1 次，291.3s；regress 50/50）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 50/50（复用 4fa14a88）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 补丁普查新增覆盖 25 个文件后，单目录绝对基线升至 60 文件（S=97 F=38 T=6 R=215 W=163 K=53 G=13），双目录同口径差分全 0。
- E31 跨平台修复同步落在 specCorpus() 唯一生产点归一反斜杠为正斜杠，使全部语料消费方在 Windows 均受益且 Linux 零变化。
- 因修改敏感入口 state_scan.ts，已在导出副本加跑全量 spec_corpus --cross-check（3216×5+16 条差异 0），验收阶段将自动升档全量 regress --full。
- Windows 本地 50 项回归全绿目前为目标值（待实测），需合入后在用户 Windows 本机补测确认。
