# T-20261128-next00-matrix-sync 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-next00-matrix-sync.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-next00-matrix-sync
- 工作分支：orch/T-20261128-next00-matrix-sync；最新提交：10696ab0
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h1m（Agent 38m8s + 测试 22m58s）；消耗：agy 744.3k · claude 5.46M ($3.28)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 16:15:00 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 16:15:02 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 16:15:02 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261128-next00-matrix-sync 与独立 worktree，本单不需要第 0 步 |
| 2026-11-28 16:37:49 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e39f192c |
| 2026-11-28 16:41:29 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-next00-matrix-sync |
| 2026-11-28 16:54:24 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-28 17:01:44 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 4c79b9ad |
| 2026-11-28 17:05:45 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-next00-matrix-sync |
| 2026-11-28 17:16:33 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS），终态已推送 orch/T-20261128-next00-matrix-sync |
| 2026-11-28 17:21:48 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收复用 PREFLIGHT 同提交 cb5ed3de：--mode lean 通过（X1✅ X2✅ X3✅ X4✅ X5✅）
- regress --full --with-cli：42/42
- patch_census：| 合计 | 54 | 22 | 7 | 283 | 113 | 38 | 9 |
- impact_scan：可比 6118 个，预测外 0 处
- fuzz：种子 484658001，健全性缺陷 0/0

## 任务告知与需留意事项

- 核对 next/00 §1.7.1 的 arena(mut) 行与 next/04 §6.2/§6.5/§6.6 一致性时，顺手在 arena(mut) 视图列补齐其余含视图具体值报 E0327（G-45），并在 T? 列补注 arena(mut)? T / arena(mut)? []T 报 E0331。
- docs_audit 核验核心文档 168 文件失效链接为 0，另提示基线既有 MEMORY.md §1 达 8.0 KB 上限（本单未改动 MEMORY.md，留归后续归档清理）。
- 返工轮收紧 next/08 E0327 的 E0305 例外至 arena T / arena(mut) T 对象位，明确 arena []T / arena(mut) []T 元素位代入（AS<str>、AS<ViewS>）仍报 E0327 并去掉“非视图”限定，新增 E0327-N7/N8 语料锁定现行行为（E16 2579 条 run 2550/2550），并同步台账 G-45 与日志实测。
- D126 只关闭了 ①；② vNext 各行漏检（gc(weak)/shared/raw 等 20 条 compiler_lags）仍开放，按交接单留给 S2.4-1 及后续切片，总览状态保持“部分关闭”。
- E42 formal_lags 已清零，满足验收 SOP §7 第 6 条 Wave 2 出口要求。
- 泛型别名实例化 H<dyn P> 时编译器在 E0305 之外还并报 E0335（next/05 §5.3 TreeOnly），基线行为相同，本单不改实例化期，仅告知。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】tools/formal_check.ts sync 子命令未支持 --mode lean 参数，在仅装 Lean 未装 TLC 的执行机上写出 formal/vectors/f1_predicates.json（137937 字节）后会继续跑 formal/tla/export_traces.ts 并因缺 TLC 退出码 1；本单通过先用 sync 导出 Lean 向量再跑 formal_check.ts check --mode lean（X5 逐字节核验一致）绕过完成。
