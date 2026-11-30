# T-20261129-d324-check-scope 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261129-d324-check-scope.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261129-d324-check-scope
- 工作分支：orch/T-20261129-d324-check-scope；最新提交：a1ed5387
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h43m（Agent 1h16m + 测试 27m12s）；消耗：agy 727.8k · claude 1.53M ($3.40)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-30 12:45:33 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-30 12:45:36 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-30 12:45:42 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261129-d324-check-scope 与独立 worktree，先做第 0 步 |
| 2026-11-30 13:13:19 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 f514bf75 并推送 |
| 2026-11-30 13:14:55 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-30 13:35:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7c73013f |
| 2026-11-30 13:44:24 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261129-d324-check-scope |
| 2026-11-30 14:29:41 +09:00 | ACCEPTING | BLOCKED_HUMAN | claude 回执非法；决策单 docs/orchestrator/batches/B-20261129-d324-check-scope/decisions/T-20261129-d324-check-scope_Q1.md |
| 2026-11-30 14:32:28 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q1：选 A，续跑（→ ACCEPTING）；回执以本会话 05:08 已提交的 StructuredOutput 为准，但提交号已过时：最新提交是 b1a5caab（补跑撤回变异 6/6 变红）。请直接按要求的 JSON 格式重交回执（commit 填 b1a5caab，并把撤回变异已独立重跑写进 summary / human_note），不要再做其他操作，不要后台运行或定时续跑。 |
| 2026-11-30 14:33:01 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261129-d324-check-scope |
| 2026-11-30 15:19:59 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 57 | 23 | 7 | 280 | 114 | 39 | 9 |
- impact_scan：可比 6716 个，预测外 0 处
- fuzz：种子 576531001，健全性缺陷 0/0

## 任务告知与需留意事项

- 第 0 步登记的 3 项范围外基线既有 Minor（D325、D326、D327）保持开放待排期，本单不修；D324 已标“已修复，待独立验收”。
- 同步修复 2 处既有测试夹具：gc_policy_tests.ts 的 GC-P9/GC-P10（更新 .jni 入口落点为双侧对称）与 pkg_identity_tests.ts 的 FC-8（a_b2.jn 隐含 E0501 改为 a/b.jn）。
- T4-M4 配对门禁共享 seen 去重顺手根治了 .jn 入口对配对 .jni 延迟类型名同位置双报 E0109，m_tl_paired.jn 错误 4→3 已精确命中 impact-predict；library/std/env/mod.jni 同步报出配对 mod.jn 既有的 1 条 W0203 警告（0 错误），亦精确命中 impact-predict。
- 实施方新登记了 3 条范围外、旧版本来就有的 Minor 台账：D325（check 目录时 EISDIR 崩溃）、D326（pkg.jni 子包单独 check 报假 E0514，run 已通过 pkgAnchor 避开）、D327（1 +* 2 触发 TyCoverageError）；验收线没有新增台账。
- 按用户定的范围 B，check 仍然只查“单文件 + 配对”，被导入模块里的错误只有 run 会拦，check main.jn 对依赖模块的错误零诊断是预期行为。
- library/std/env/mod.jni 改为同时检查配对 .jn 后，会多报 1 条原本就有的 W0203 警告（不是错误），在预测清单内。
- 验收线原打算批量对比 run 检查结论，但这次扫描无效（--fn 指向不存在的函数时 run 不输出 JSON），面上覆盖只能靠主控 impact_scan（预测外 0）。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『需要停下来问』一节写着『impact_scan 显示 .jn 入口的静态诊断有变化』就要 NEED_HUMAN，而编排提示和实施 SOP §4.3 允许满足 4 项门槛的连带修复直接放行。实际遇到的是 m_tl_paired.jn 的重复 E0109 被去掉（错误数 4→3，结论不变）。两条口径冲突，我按编排提示和 §4.3 放行，没有停单；建议交接单模板在这条停单条件后面补一句『§4.3 连带修复除外』。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收线写的批量对照扫描脚本用了相对输出路径，cd 到仓库根目录后把临时结果文件写进了只读基线副本和验收 worktree 的根目录；发现后马上停掉进程、删除这两个文件，基线副本已恢复原样。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器在撤回变异还没跑完时就用 structured-output-enforce 要求立刻交回执，回执里的提交号因此是过时的 960626e2；补跑变异后提交了 b1a5caab，按用户决策 Q1 重交这份回执。
