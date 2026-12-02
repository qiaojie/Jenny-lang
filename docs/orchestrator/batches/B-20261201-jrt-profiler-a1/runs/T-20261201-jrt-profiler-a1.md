# T-20261201-jrt-profiler-a1 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-jrt-profiler-a1.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-jrt-profiler-a1
- 工作分支：orch/T-20261201-jrt-profiler-a1；最新提交：35e494ec
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h57m（Agent 1h30m + 测试 26m42s）；消耗：agy 1.51M · claude 13.35M ($7.07)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-02 19:21:34 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-02 19:21:36 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-02 19:21:37 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261201-jrt-profiler-a1 与独立 worktree，先做第 0 步 |
| 2026-12-02 19:30:48 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 c9ee272d 并推送 |
| 2026-12-02 19:33:13 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-02 20:24:03 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5eceaeec |
| 2026-12-02 20:28:29 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-jrt-profiler-a1 |
| 2026-12-02 20:45:59 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-02 20:58:39 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e51bfc5d |
| 2026-12-02 21:03:54 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-jrt-profiler-a1 |
| 2026-12-02 21:19:20 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（9d8ca16d，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m27s · regress 3m42s · regress --catalog 0s；合计 5m9s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · regress --full --with-cli 10m · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m44s · fuzz 11s；合计 11m57s
- regress --full --with-cli：45/45
- patch_census：| 合计 | 67 | 27 | 9 | 277 | 125 | 41 | 10 |
- impact_scan：可比 7229 个，预测外 0 处
- fuzz：种子 339000002，健全性缺陷 0/0

## 任务告知与需留意事项

- 交接单 §5 第 2 条括号中笔误写作“新增 E44”，按第 0 步核对裁断及当前 HEAD 实测统一登记为 E45，并已同步更新 regress.ts、regression_catalog.md 与 MEMORY.md §5。
- 按第 0 步核对补充第 4 条，将新建 compiler/runtime/profiler.ts 纳入 E43 lower_import_guard.ts（RT_ISOLATED_FILES、collectManagedFiles 与 1 条 --self-test 反例），由常驻门禁锁死 FC-PROF-7 零 src/ 导入防线。
- 实施阶段新种子 fuzz 已按本批次号段 [339000000, 339001000) 分配 339000000 并登记于 docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json（未修改全局 docs/tests/fuzz_seeds.json），验收轮请从 339000001 顺延。
- 这次合进来的 develop 改动只有文档、台账、提案状态和 fuzz 种子登记，没有改 compiler/，所以合并不影响本单代码。
- 同一次 jenny run 里所有测试共享一个计步预算（基线既有设计），一条超时会让后面需要计步的测试全部超时；切片 B 做测试工具时需要另行决定是否给每条测试单独预算。
- 触发宿主栈溢出的测试，累计步数会随 JIT 栈深浮动 1 层（基线同样如此），它们的 profile 步数不保证逐字段确定。
- aggCopyInstances 的口径已由 E45 用例 4e 锁定：外层按值复制计 1 次，子槽数计全部层级；以后要改口径时，需要同步改这条测试。
- 本单没有点名台账或落地提案，不需要做状态收尾，也没有新登记的台账。
