# T-20261205-jrt-profiler-a2 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-jrt-profiler-a2.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-jrt-profiler-a2
- 工作分支：orch/T-20261205-jrt-profiler-a2；最新提交：6bfd41c9
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 4h11m（Agent 2h2m + 测试 2h9m）；消耗：agy 1.22M · claude 13.91M ($8.77)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:43 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-05 20:08:46 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-05 20:08:57 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261205-jrt-profiler-a2 与独立 worktree，先做第 0 步 |
| 2026-12-05 20:19:16 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 b0d62258 并推送 |
| 2026-12-05 20:24:13 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-05 21:27:51 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 0ab1c28c |
| 2026-12-05 22:00:25 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-05 22:03:34 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（RUNTIME_ERROR）；决策单 docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q1.md |
| 2026-12-05 23:26:43 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q1：选 A，续跑（→ ACCEPTING）；确认 E38 为三批并发墙钟抖动，验收期单载复测 |
| 2026-12-06 00:32:10 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-06 00:49:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 afbef839 |
| 2026-12-06 01:04:37 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-06 01:06:06 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | 回执与 git 事实不符；决策单 docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q2.md |
| 2026-12-06 01:30:34 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；先不用管E38了，等任务结束之后另行修复这个测试 |
| 2026-12-06 01:32:33 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（RUNTIME_ERROR）；决策单 docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q3.md |
| 2026-12-06 01:33:58 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q3：选 A，续跑（→ ACCEPTING）；直接进入独立验收复核 |
| 2026-12-06 02:11:54 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（2bdbc13f，未推送） |

## 主控实测

- 预检分步耗时：preflight 2m26s · regress 12m40s；合计 15m6s
- preflight：退出码 0；regress 45/46
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · regress --full --with-cli 31m57s · regress --catalog 1s · 导出基准树 1s · patch_census 1s · impact_scan 2m29s · fuzz 36s；合计 35m6s
- regress --full --with-cli：46/46
- patch_census：| 合计 | 78 | 28 | 9 | 264 | 128 | 47（+2） | 11 |
- impact_scan：可比 8132 个，预测外 0 处
- fuzz：种子 289949002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记基线既有台账 D384（🟡 Minor，docs/ledger/compiler.md）：实施期新种子差分模糊（seed=289949000，已登记至批次 docs/orchestrator/batches/B-20261205-jrt-profiler-a2/fuzz_seeds.json）命中 E0345/E0345-P105.jn 经「去掉类型标注」变异后检查器已拒（E0311/E0312/E0345）、fuzz.ts 绕过检查器强跑触发 [GC_AUDIT_MISSED_ROOT]；在 develop（1182a735）导出副本 1:1 逐字复现（同样 88644 步、健全性缺陷 0/0），与本单 JrtProfiler A2 根因无关，已通过 ledger_seq.ts alloc D 领号独立登记待排期。
- 宿主机 2 核并发编排负载导致墙钟耗时守卫 E38 波动：导出副本全量 regress.ts 中 E1～E37、E39～E46（45/46）与 --catalog（314/314）全绿，仅 E38（check_perf_guard.ts）在 2 核 load average 5.47–6.08 下报 2/3 超阈值（opt16 2.65s / add500 3.87s / meth400 10.73s）；同负载下 develop（1182a735）导出副本 1:1 复现同样 2/3 超阈值（opt16 2.42s / add500 3.72s / meth400 10.80s），且本单未改动任何 syntax/sema/verify 检查器代码，建议独立验收在低负载窗口复测 E38。
- 首轮实施期新种子 fuzz（seed=289949000）复现的基线既有检查器已拒强跑 GC 审计噪声已登记为 D384（🟡 Minor，docs/ledger/compiler.md，与本单无关），本返工轮无新增台账。
- 开 --profile 后宿主 JS 栈溢出前能递归的深度少约 3%（E0347-N3 的 stepCount 3788→3676，结论相同）；贴着栈上限的深递归程序可能出现加了 --profile 才溢出的情况，切片 B 需要知道。
- E38 的 meth400 在 2 核多批次并发时余量只有 0.1–0.7s，本轮主控实测虽然 46/46，但按用户 Q2 裁定，这个测试留待任务结束后另行修复，需要单独排期。
- 同一个包里有同名自由函数时，topFunctions.fnKey 显示的是生成器改名后的名字（如 work~case / work~case·a），归属正确，只是展示名不是源码写法。
- todo.md 只勾选了 §4.4 的“切片 A2”一行；§1 进行中列表里的 std 轨 B 切片 A2 那一行正文还串着切片 B 和 Pilot，勾选会被误读成后续也完成了，所以没勾，留给计划维护方在波次出口处理。
- D384（基线既有，🟡 Minor）仍开放，与本单无关。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】compiler/tools/check_perf_guard.ts（regress E38）与 tools/orchestrator.ts 并行批执行机制冲突：E38 要求单机 2 核空闲口径的固定墙钟阈值（add500 ≤ 2s、meth400 ≤ 5s）且主控预检强制 46/46 全绿，实际三组并行批次在 2 核宿主机同时跑 regress 使 load average 达 5.5–7.5，连未改动的 develop（1182a735）都稳定触发 E38 失败卡住流转；未越界修改测试基建，已补充 HEAD 与 develop 同负载 /usr/bin/time -p 对照证据并报 NEED_HUMAN（RUNTIME_ERROR）。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】用户决策 Q1 要求“验收期低负载复测 E38”，但验收会话期间宿主机一直有其他批次在跑（负载 2.3–3.4），验收线没有手段让机器降到单载；最后改为与基线交替各跑 6 轮、并补测 user CPU 时间来判断，没能拿到单载 46/46 的实测。
- 【流程摩擦·agy-code·编码与自检】tools/orchestrator.ts 主控预检退回与无新提交熔断口径叠加：主控预检因环境瞬时负载波动（E38）打回 IMPLEMENTING 时，实施线无须改代码，若不制造空提交直接回 PASS 会触发“实施线声称完成，但没有产生新提交”的 RUNTIME_ERROR 熔断（Q2），且该自动熔断单默认仅提供回到 IMPLEMENTING 的 resume 选项而无直通 ACCEPTING 的选项；已补记 Q2 文档提交（cd6adfe4）并通过 NEED_HUMAN 提供 next_stage: ACCEPTING 选项承接用户拍板。
