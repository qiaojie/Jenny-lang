# T-20261215-p06-2-stringbuf-fmt-interp-literals 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261215-p06-2
- 工作分支：orch/T-20261215-p06-2-stringbuf-fmt-interp-literals；最新提交：7be9ac12
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h42m（Agent 2h38m + 测试 1h3m）；消耗：agy 5.86M · claude 30.75M ($12.78)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-15 13:59:28 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-15 13:59:30 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-15 13:59:31 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals 与独立 worktree，先做第 0 步 |
| 2026-12-15 14:10:01 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md |
| 2026-12-15 14:11:08 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-15 16:17:40 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 4b8619c8 |
| 2026-12-15 16:26:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals |
| 2026-12-15 16:43:08 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-15 17:02:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 469146ac |
| 2026-12-15 17:09:09 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals |
| 2026-12-15 17:21:26 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 2 轮，→ IMPLEMENTING）：验收线退回（验收线判定可自动返工（test_gap，非同根因）：首轮的问题是 flow.ts 剥掉了外层调用预约，造成健全性缺陷，这个根因已根本修复。本轮只缺两条已落地逻辑的测试锁：sink 两阶段放行，以及 checkAssign 的预约检查。返工清单已写明用例形态和变红要求，实施线照做即可，不需要改代码或改规范。） |
| 2026-12-15 17:32:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 391c3799 |
| 2026-12-15 17:39:04 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261215-p06-2-stringbuf-fmt-interp-literals |
| 2026-12-15 17:43:34 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（5002f82f，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m52s · regress 6m12s · regress --catalog 0s；合计 8m4s
- verify：通过 @204e27d5（第 1 次，484.2s；regress 52/52）
- 预检分步耗时：preflight 6s · regress 6m10s · regress --catalog 0s；合计 6m16s
- preflight：退出码 0；regress 52/52；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --fast） 57s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · fuzz 25s · fuzz --gc-fault 11s；合计 1m35s
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173（+2） | 39 | 13 |
- impact_scan：可比 6175 个，预测外 0 处
- fuzz：种子 783879005，健全性缺陷 0/0
- fuzz_gc_fault：种子 783879006，健全性缺陷 0/0
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 21a06862 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 已按用户决策 Q1=A 以 P-06 v2.2 为全部 8 处唯一口径并在 compiler/src/fv/{vir_lower,call_graph}.ts 补齐 6 行最小失败关闭；tests/c99/core_tests.ts C12 中既有 f32(1.1).to_string() 断言同步更新为 binary32 最短往返值 "1.1"。
- docs/ledger/spec_gap_ledger.md 中 G-62 已更新为待验收并追加状态轨迹，P-06 提案卷首与 proposal/README.md 已同步标注 P06-2 自检通过待独立验收。
- impact-predict 补登记了 3 份 P-06 落地前历史探针的预期变化（p29b_spun_write_all_equiv.jn 因内建 FmtError/FmtWrite/Display 落地报 E0317，b2.jn 与 n07_fstring_not_yet.jn 因插值语法落地转通过），impact_scan 预测外变化为 0。
- 在 jrt.ts/js/gen.ts 与 c99/emit_expr.ts 统一修复了控制流壳（if/match/catch/??）臂产出视图时保留 Temp_stmt 至外层语句末释放，连带根治了 jrt 中 if 臂内 String.from_str().as_str() 的同源 UAF。
- mut 实参 + 槽内 own 移交按既有调用预约规则（D102）报 E0201_USE_AFTER_OWN，故在 E0106/ 目录补 3 条 E0106 反例（E0106-N108/N109/N110）并按真实诊断码于 E0201/ 补 E0201-N89.jn，T6 同步覆盖 @std_fmt_sink 槽内 mut（E0106）与 own（E0201）。
- impact-predict 已按返工要求补列入 sound/s01、sound/s02（expected_new_reject）与 sound/s03、neg/lex_n9.jn（expected_other_change），impact_scan 预测外变化为 0；G-62 详情卡已追加返工自检轨迹，保持待验收。
- 按 RW-4 更新 docs/ledger/compiler.md 中 D480 总览状态为待验收并在状态轨迹追加“→ **已修，待独立验收**”（仅改 D480，未碰其他条目），并在任务日志写明上轮 checkAssign 改动顺手根本修复了基线既有健全性缺陷 D480。
- 导出副本撤回变异实测 V2（关闭 call.ts#isStdFmtSinkInterp）与 V4（撤回 bind.ts#checkAssign 外层 callReserve 检查）均以退出码 1 立即击杀；impact-predict 补列 s04 及 rework/r01..r04 后 impact_scan 预测外变化为 0。
- D480 是基线既有缺陷，不计入 soundness_defects：调用实参里的块对同一调用已借出的位置赋值时，检查器漏检。本单已根本修复，并由 E0106-N112～N116 锁住，随本单关闭；复合赋值和下标赋值两种变体已用留出探针 r05 实测修复，但没有单独的门禁语料。
- 门禁盲区：fuzz 不生成插值串，也不生成实参块内赋值，这两条路径目前只靠 spec_corpus 和 T6 锁住。
- 32 位 C99 未实测：本机缺 32 位 C 头文件，主控 E48 的 32 位档同样跳过。
- 两处既有保守口径，不属于本单问题：字段不敏感（mut hd.sb 与读 hd.n 同调用报 E0106）；数组长度位写插值串报 E0344，不报 E0105。
- 实施方在返工 2 中改写了 D480 总览行的末列处置文字，内容延续、状态轨迹完整；提醒后续只改短状态。

## 流程摩擦

- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 compiler/src/fv/vir_lower.ts:362 对 Core.Expr 有无 default 的穷尽 switch，新增 InterpStringExpr 节点必然导致 tsc(E19) 编译失败 / 已按协作规范在第 0 步停单报 NEED_HUMAN 请用户裁定放行 6 行补齐或暂停等待并行批合入
- 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现在浮点格式、FmtError 变体、Display 方法名、StringBuf 布局与 API、truncate、into_string 回退、Debug 摘要及 error 输出共 8 处与已拍板 P-06 v2.2 矛盾 / 已按 AGENTS.md 铁律 1 逐项举证并在第 0 步停单报 NEED_HUMAN 请用户统一确认口径
