# T-20261206-std-lightweight-runner 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261206-std-lightweight-runner.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261206-std-lightweight-runner
- 工作分支：orch/T-20261206-std-lightweight-runner；最新提交：170d51ed
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 56m42s（Agent 40m46s + 测试 15m56s）；消耗：agy 774.6k · claude 3.19M ($2.02)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-06 17:53:19 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-06 17:53:22 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-06 17:53:23 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261206-std-lightweight-runner 与独立 worktree，先做第 0 步 |
| 2026-12-06 18:04:40 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 dd610681 并推送 |
| 2026-12-06 18:09:43 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-06 18:49:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 861c848b |
| 2026-12-06 18:50:30 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261206-std-lightweight-runner |

## 主控实测

- 自检分步耗时：preflight 2m9s · regress 4m27s · regress --catalog 0s；合计 6m37s
- verify：通过 @fe753d2b（第 2 次，397.2s；regress 47/47）
- 预检分步耗时：preflight 39s · regress --catalog 0s；合计 40s
- preflight：退出码 0；regress 47/47（复用 fe753d2b）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 本单同时修改了 compiler/src/check_file.ts 与 compiler/src/jenny_cli.ts（均属 E16X_FULL_TRIGGERS 敏感入口），实施期已补跑导出副本 spec_corpus --cross-check（3115×5 遍 + 16 条 CLI 抽检 0 差异），验收将自动触发 regress --full。
- 保留了 compiler/src/check_file.ts:494 export function checkFile(...) 既有锚点，兼容 preflight_hooks_tickets_test.ts 的正则注入锁。
- 现行 v0.2 属性登记表（R16）未登记 @unsafe，unsafe_sites 属工具层全 AST 纵深计数（与 --allow-effects Unsafe 分立，--allow-unsafe 不放行 E0112），已在 tools/README.md 明确标定。
- 新增最小示范规模探针 benchmarks/std_probes/math_scale.jni 使全仓检查单元数增至 7706（ty_audit 0 冲突、regress 47/47 与 impact_scan 0 预测外变化均已实测通过）。
