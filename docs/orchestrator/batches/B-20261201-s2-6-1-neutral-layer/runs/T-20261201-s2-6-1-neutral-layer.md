# T-20261201-s2-6-1-neutral-layer 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-s2-6-1-neutral-layer.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-s2-6-1-neutral-layer
- 工作分支：orch/T-20261201-s2-6-1-neutral-layer；最新提交：28e35d3b
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h34m（Agent 58m21s + 测试 35m42s）；消耗：agy 615.5k · claude 5.76M ($3.47)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 00:09:05 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 00:09:07 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 00:09:08 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261201-s2-6-1-neutral-layer 与独立 worktree，本单不需要第 0 步 |
| 2026-12-01 00:50:56 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b4810608 |
| 2026-12-01 00:57:57 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-1-neutral-layer |
| 2026-12-01 01:14:21 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-12-01 01:21:29 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 991d3dd3 |
| 2026-12-01 01:28:57 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-1-neutral-layer |
| 2026-12-01 01:43:47 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（f8d7c42c，未推送） |

## 主控实测

- 预检分步耗时：preflight 2m6s · regress 5m16s · regress --catalog 0s；合计 7m22s
- preflight：退出码 0；regress 43/43；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 8m47s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m41s · fuzz 29s；合计 11m
- regress --full --with-cli：43/43（42 项复用 PREFLIGHT 在 17109601 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 57 | 23 | 7 | 277（-3） | 112（-2） | 39 | 9 |
- impact_scan：可比 6777 个，预测外 0 处
- fuzz：种子 741851001，健全性缺陷 0/0

## 任务告知与需留意事项

- E40（bound_entry_guard）纳入 src/sema/ 扫描后，为内建蓝图解析与校验的 5 个既有函数补登了精确到“文件 + 函数名”的豁免（豁免 3 → 8 项，命中 13 行），其余 sema/ 文件一律受管。
- 为彻底清除旧路径 re-export 转发层，移除了 verify/gc/index.ts 对 4 个 gc 类型谓词的转发导出，并同步将设计卡清单外消费它们的 6 个 decl_check/ 文件改导 core/gc_type.ts。
- patch_census.py 合计呈 R -3、W -2，仅因 expandAliasWithMap 与 substTypeParamsStatic 原样迁出 type_utils.ts 至不在该只读脚本名单内的 sema/type_subst.ts，全仓实际零增减。
- 编排器侧（tools/orchestrator/、orchestrator_v1_test.ts 及编排设计文档）中的“42 项”字样与历史一次性脚本 compiler/tools/decl_split.ts 按交接单保持原样，留待后续编排器单统一更新。
- E43 不会解码百分号编码的路径（如 verif%79）；这种写法过不了 tsc（报 TS2307），会被 E19 拦下，所以整体门禁仍然失败关闭。以后如果受管范围里出现不经 tsc 检查的文件，需要在 resolveTarget 里补上 URL 解码。
- 首轮告知项仍然有效：E40 的 remapHost/lookupDocRow 两条豁免实际覆盖面大于函数名本身；patch_census 没有覆盖 sema/type_subst.ts，导致合计 -3/-2，属统计口径问题；历史提案正文还在引用旧路径；E43 不覆盖 createRequire；编排器里仍写着“42 项”。
- 本轮增量里有一份计划文档（std_lightweight_test_and_jrt_profiler_plan）来自预检前合入的 develop，不是本单的改动。
