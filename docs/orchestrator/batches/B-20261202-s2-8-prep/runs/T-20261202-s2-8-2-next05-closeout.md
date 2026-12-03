# T-20261202-s2-8-2-next05-closeout 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261202-s2-8-2-next05-closeout.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261202-s2-8-prep
- 工作分支：orch/T-20261202-s2-8-2-next05-closeout；最新提交：831c2b57
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h6m（Agent 43m9s + 测试 23m16s）；消耗：agy 532.8k · claude 16.72M ($7.59)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 01:57:38 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 03:31:09 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 03:31:10 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261202-s2-8-2-next05-closeout 与独立 worktree，先做第 0 步 |
| 2026-12-03 03:39:49 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 17c1c09b 并推送 |
| 2026-12-03 03:42:39 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-03 04:02:34 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 00dd08e7 |
| 2026-12-03 04:11:06 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261202-s2-8-2-next05-closeout |
| 2026-12-03 04:38:06 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（b727ddf0，未推送） |

## 主控实测

- 预检分步耗时：preflight 2m8s · regress 6m19s · regress --catalog 0s；合计 8m27s
- preflight：退出码 0；regress 45/45；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · regress --full --with-cli 7m23s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 1m15s；合计 8m39s
- regress --full --with-cli：45/45
- patch_census：| 合计 | 69 | 27 | 9 | 276 | 125 | 41 | 10 |
- impact_scan：可比 7520 个，预测外 0 处

## 任务告知与需留意事项

- 交接单与计划文档将 E0348 全名误写为未登记名 E0348_INVALID_LVALUE 且漏写 `?`，已按 next/08 真值源与核对补充 #1 统一落地为 E0348_TYPE_NOT_PROVABLE 与 `.name()?` 形态，并在 spec_gap_ledger.md G-50 格注明拍板原文差异。
- 本单严守“不改编译器语义检查代码”边界，未改动 call_sig.ts:960/971 仍含“规范未规定其余写法的诊断码”的报错文案，已按核对补充 #4 在 spec_gap_ledger.md G-50 格登记残留项与退役时机（下次触碰 call_sig.ts 时改为引用 core/02 §3.5）。
- 按核对补充 #3 与全量语料实测评估，未将 E0335 纳入 corpus.ts MEMORY_CODES（纳入会造成 30 条既有静态语料误判 suspectedFalseReject），改由 s2_8_bypass_tests.ts 4 组默认/严格双模式用例覆盖 E0335 运行期后果。
- 按核对补充 #5 实测发现 Arena 指针经 `.get()?` 作位置调用前缀（p.get()?.f = v）在现行编译器报 E0324，与 core/02 §3.5 写明的 E0106 不一致，已通过 ledger_seq.ts 取号新登记 spec_gap_ledger.md G-53 交用户裁定，本单不解决。
- 新登台账 G-53（实施方经 ledger_seq 领号，验收线远端 peek 已核实归属本单，探针 H17 复现）：Arena 指针 p.get()?.f = v 现行编译器报 E0324，core/02 §3.5 写 E0106，两者不一致，待用户裁定。
- call_sig.ts placeCallType 两处 E0348 报错文案（L960/L971）和函数注释（L945–946）仍写“规范未规定诊断码 / 登记待用户裁定”，已记在 G-50，下次碰这个文件时改为引用 core/02 §3.5。
- next/05 段#7 的 skip=m6 块没有补 Session 桩；现在按 skip=m6 口径能通过，M6 放开后会多报 E0347，到时要补桩并改成 expect=E0704。
- regression_catalog.md §1 E16 的文字数字还是合入前的 2896 条（合入后实测 2929，develop 侧原本就写 2893，同样滞后）；--catalog 不核对数字，建议波次出口统一刷新。
- s2_8_promotion_plan S2.8-4 第 ③ 条的 defect_ledger RISK-1 清理本单已经做完，S2.8-4 开单时可以划掉。
- 实施日志里的 E16 2896 / E23 607 是合入 develop 前（7f8cc39a）的实测，事实块 2929 / 615 是合入后的数字；差额来自 develop 新增的 49 个语料文件，不是虚报。
- regression_catalog.md 的 E15/E16/E20/E23/E24 五行，在最前面补写了合并 b81bb302 之后的实测数字：E15 204 条，E16 2937 条（run 2915/2915），E20 167 通过（编号 #164～#167 是本单的 4 组用例），E23 接受且干净 617，E24 默认种子缺陷 0/0。这样也纠正了此前 E16 文字数字滞后的问题。
- G-53 还开着，等用户裁定：Arena 的 p.get()?.f = v，编译器现在报 E0324，core/02 §3.5 写的是 E0106。
- call_sig.ts 里的 E0348 报错文案和函数注释仍写“规范未规定”，按 G-50 定的时机退役：下次改这个文件时改为引用 core/02 §3.5。
- next/05 的 skip=m6 块还没补 Session 桩，等 M6 放开时要补桩并改成 expect=E0704。
- regression_catalog.md 的 E16 数字之前停在旧值，这次解冲突时已改成合并后实测的 2937 条，上一轮这条提醒可以关掉了。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §1 与“用户已定”第 2 条（来源是 s2_8_promotion_plan.md §4 Q2 拍板文本）点名要写“E0348_INVALID_LVALUE”，但 next/08 登记表没有这个名字，按铁律 2 也写不进规范。只读核对时按验收 SOP §6.1 的“交接单错漏裁断”放行，改用登记表里的现名；问题出在计划起草阶段：选项文本没有对照注册表核对全名，用户就按错的名字拍了板。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §4 要求撤回变异精准变红，但 tests/runtime/exec_tests.ts 遇到第一个失败就退出。jrt 侧变异（V4/V5）先被更早的既有用例拦下，看不出本单新增用例是否独立锁住；验收线临时写了只跑 S2.8-2 四组用例的运行器复测（测完已删）。建议 exec_tests 支持按名字过滤或失败后继续。
