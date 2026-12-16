# T-20261216-front-r1-1-pkg-jni-stubs 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-front-r0-r1
- 工作分支：orch/T-20261216-front-r1-1-pkg-jni-stubs；最新提交：c13c3f46
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 4h10m（Agent 2h0m + 测试 2h9m）；消耗：agy 1.62M · claude 6.75M ($7.31)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-16 17:42:15 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-16 19:19:24 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-16 19:19:26 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261216-front-r1-1-pkg-jni-stubs 与独立 worktree，本单不需要第 0 步 |
| 2026-12-16 20:12:19 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md |
| 2026-12-16 21:21:59 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-16 22:06:10 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 e0c287fa |
| 2026-12-16 22:06:43 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-front-r1-1-pkg-jni-stubs |
| 2026-12-16 22:37:57 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-16 23:18:40 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 265d83ec |
| 2026-12-16 23:19:14 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-front-r1-1-pkg-jni-stubs |
| 2026-12-16 23:37:17 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md |
| 2026-12-16 23:42:24 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑（→ IMPLEMENTING）；按复核报告§7结构修法：将.jni各段规约纯度检查推迟到两侧查完后统一用.jn遍完整效果集执行，删除bpSpecTargets补丁并补齐H10-H12常驻测试 |
| 2026-12-17 00:32:15 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 10e79045 |
| 2026-12-17 00:32:51 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-front-r1-1-pkg-jni-stubs |
| 2026-12-17 00:46:35 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（3110ff71，未推送） |

## 主控实测

- 自检分步耗时：preflight 5m13s · regress 23m43s · regress --catalog 0s；合计 28m57s
- verify：通过 @1a415849（第 1 次，1737.6s；regress 52/52）
- 预检分步耗时：preflight 25s · regress --catalog 0s；合计 25s
- preflight：退出码 0；regress 52/52（复用 1a415849）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · E16x 交叉校验（--full） 4m51s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 49s；合计 5m44s
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 5957 个，预测外 0 处
- fuzz：种子 889837006，健全性缺陷 0/0
- regress --full：52/52（全量复用 PREFLIGHT 在 1a415849 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 新登记并根治基线缺陷 D498（docs/ledger/compiler.md#d498，状态待验收）：按用户决策 Q1 选 A 在 compiler/src/verify/effect_inferencer.ts 抽取唯一守卫 isUncoveredEntryNode，消除配对模块双侧检查（checkPairedSide 与直检 .jni）下未覆盖入口 .jn 函数体因缺 instByPos 触发 FC-5 假报 E0204，补齐独立包双方向正反例锁且 patch_census 净增为 0。
- 供 R1-2 知情：compiler/tests/ 下除本次已 100% 迁移的静态 .jn 夹具外，尚有 26 个 .ts 测试脚本在临时目录动态构造 Tapestry.toml 包（如 sema/pkg_identity_tests.ts、sema/flow_summary_tests.ts、ffi/run_tests.ts、c99/p1a_lower_tests.ts 等），R1-2 开启 Q6（E0115/E0501）门禁时须同步核查并补齐这些脚本内的内联 .jni。
- 本批次新登记 fuzz 种子 889837001（docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json，phase: IMPLEMENTING），实跑 n=3000 零健全性缺陷。
- 同一修法（.jn 遍用完整效果集对配对 coreBps 执行 checkSpecPurity）自然覆盖基线缺陷 D499（探针 H06），已在 docs/ledger/compiler.md 将 D499 推进为待验收并追加状态轨迹；D498 亦已追加两消费方（E0204/E0801）分工说明，独立基线缺陷 D500（H07）保持开放。
- 供 R1-2 知情：除本次已全部补齐的静态夹具外，compiler/tests/ 下尚有 26 个 .ts 测试脚本动态生成内联 Tapestry.toml 包，R1-2 启用 Q6 门禁时需同步核查内联 .jni。
- 本单返工已按批次号段在 docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json 追加登记新种子 889837003（IMPLEMENTING，0 健全性缺陷）。
- 按 Q2=A 结构修法统一推迟 .jni 全部围栏段（jenny_decl 与 jenny_test）的 E0801 检查至消费 .jn 遍完整效果集，同步闭合 F1 残留（H10）与 D499 在 jenny_test 段的同源漏报（H12），并在 docs/ledger/compiler.md 追加 D498/D499 修法说明与状态轨迹；独立基线缺陷 D500（H07）与 D501（H15）保持开放。
- 本轮结构修法触及 compiler/src/check_file.ts（E16X_FULL_TRIGGERS），实施侧已自跑 spec_corpus --cross-check（3553×5 + CLI 16 差异 0）与 state_guard（27/27 全过、零新增模块级状态），验收回归将自动升档为 regress --full。
- 本轮返工 2 已在 docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json 追加登记新种子 889837005（IMPLEMENTING，0 健全性缺陷）。
- D500、D501（均为基线既有、根因独立）仍开放，会在两种写法下漏报 E0801；D500 随 .jni 配齐更容易遇到，建议在 R1-2 或 R2a 前排期。
- D498、D499 已按根本修复关闭，首次返工加的单点补查 bpSpecTargets 已删除。
- 实施日志列出的 26 个动态建包 .ts 测试未由验收线复核，其中部分内联 .jn 含 pub 但没有 .jni，R1-2 开启 Q6 门禁时须处理。
- docs/plan/todo.md 中本单与 R0、R1-2 共用一行待办，R1-2 未完成，因此没有勾选。
