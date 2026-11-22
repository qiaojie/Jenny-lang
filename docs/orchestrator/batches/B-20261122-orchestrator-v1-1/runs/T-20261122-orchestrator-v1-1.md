# T-20261122-orchestrator-v1-1 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261122-orchestrator-v1-1.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-orchestrator-v1-1
- 工作分支：orch/T-20261122-orchestrator-v1-1；最新提交：1bb34dfb
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 1 次；预检重试 0 次；第 0 步退回 0 次

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-22T02:42:06.127Z | — | PENDING | 从 git 与交接单重建：没有任务分支，从头开始 |
| 2026-11-22T02:42:08.387Z | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-22T02:42:08.680Z | PREPARE | IMPLEMENTING | 建好 orch/T-20261122-orchestrator-v1-1 与独立 worktree，本单不需要第 0 步 |
| 2026-11-22T03:01:08.135Z | IMPLEMENTING | PREFLIGHT | 实施完成 86172bf3 |
| 2026-11-22T03:02:49.974Z | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261122-orchestrator-v1-1 |
| 2026-11-22T03:10:20.995Z | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-22T03:16:46.234Z | IMPLEMENTING | PREFLIGHT | 实施完成 2abadb3a |
| 2026-11-22T03:18:26.430Z | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261122-orchestrator-v1-1 |
| 2026-11-22T03:22:59.518Z | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-22T03:26:26.777Z | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261122-orchestrator-v1-1 |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- merge_gate：预演合并 regress --full --with-cli 40/40

## 预期外情况

- 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/000c23d7、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01cadcb3、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/028dda3f、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/0299aded、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/02d3ac10
- 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/00a96d66、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/00cbb2e6、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01204e04、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/01283b8d、compiler/.jenny-cache/node-compile/v26.12.1-arm64-310b2ce3-1000/0156bc4e
- 撤回变异 M11（只撤 neutralizeAnchors）和 M12 系（只撤 upsertAnchor 整行定位）单刀仍全绿，原因是两层防线互相冗余，两层同时撤回（M16）单测红 2 条、探针红 5 条，判定为冗余防线而非漏测。
- 前台 run --fg 不检查同批次存活 PID，后台拉起与子进程写运行态之间有极短竞态窗口，排他锁在任务级兜底（交接单只要求后台拉起前检查，不算偏离）。
- crashed 与 dead_pid 运行态记录会一直留着，watch 因此持续返回 2（已告警去重），直到该批次再次运行覆盖，crontab 使用者需要知道。
- 后台 daemon.log 里 Node 自己打印的未捕获异常堆栈不经过 redact。
- 验收线本轮没有重跑 orchestrator_v1_test.ts 143/143、preflight_hooks_tickets_test.ts 104/104、typecheck 和 docs_links，这些仍是实施方自报；实测数字仅有主控 regress 40/40、catalog 一致，以及验收线 orchestrator_v1_1_test 50/50 与探针 71/71。
