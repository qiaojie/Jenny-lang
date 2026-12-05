# T-20261205-spec-clean-cutover 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-spec-clean-cutover.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-spec-clean-cutover
- 工作分支：orch/T-20261205-spec-clean-cutover；最新提交：6ee5336a
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h16m（Agent 1h47m + 测试 28m26s）；消耗：agy 584.5k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 19:57:27 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 19:57:29 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 19:57:31 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-spec-clean-cutover 与独立 worktree，本单不需要第 0 步 |
| 2026-12-05 21:45:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8f6d73fa |
| 2026-12-05 22:14:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-spec-clean-cutover |

## 主控实测

- 预检分步耗时：preflight 14m49s · regress 13m37s · regress --catalog 0s；合计 28m26s
- preflight：退出码 0；regress 46/46；catalog 一致
- formal：preflight 第 9 项（6ee5336a）：--mode all 通过（X1✅ X2✅ X3✅ X4✅ X5✅ X6✅）

## 任务告知与需留意事项

- 同源补齐了交接单漏列的 compiler/tools/spec_corpus.ts:61 旧诊断注册表路径（修复删旧目录后 E16 报 ENOENT），并全仓扫描 .ts 确认无其余旧规范文件名残留，复跑 E16 全绿（3093/3093）。
- 同步更新了 formal/JennyCore/GcCycleAudit.lean:7677 的 specRef 并经 formal_check.ts sync --mode all 统一重导出全部 3 份形式化 JSON 向量（仅 specRef/specRefs 字符串刷新，逻辑向量 0 差异，preflight 第 9 项 X1–X6 全过）。
- E38（check_perf_guard.ts）在全量回归期间受 2 核并发宿主机多批次满载争用（load average 6.43～7.00）墙钟超阈，本单零改动检查器逻辑，留待验收线在单载环境复核。
- compiler/src/jenny.ts 中 builtin-check 的终端成功提示文案仍含“与 next/10 汇总表全部一致”旧称（实际读写已 100% 切至 reference/17_builtins_registry.md），本单未动 jenny.ts，留待后续顺手刷新。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】regress.ts 的 E38（check_perf_guard.ts）使用固定墙钟秒数阈值（3s/2s/5s），在 2 核宿主机与编排器其余并行批次共跑 fuzz/impact_scan（load average 6.43～7.00）时因 CPU 争用误报超时，本单未改检查器逻辑并在单测、全量预检与任务日志中如实记录负载留待单载复验。
