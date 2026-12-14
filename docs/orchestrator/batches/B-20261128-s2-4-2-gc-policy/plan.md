# 批次 `B-20261128-s2-4-2-gc-policy` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-4-2-gc-policy | S2.4-2 gc_policy 三档策略：[build] 与 CLI、E0514 / E0520、强引用类型图 SCC 与 W0308（P-04 第 1 步收尾） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261128-s2-4-2-gc-policy | [交接单](../../../handoff/T-20261128-s2-4-2-gc-policy.md) · [流水](runs/T-20261128-s2-4-2-gc-policy.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-s2-4-2-gc-policy | claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。 | 低 | 已处理 | [issues/T-20261128-s2-4-2-gc-policy.md](issues/T-20261128-s2-4-2-gc-policy.md) | — |
| P02 | T-20261128-s2-4-2-gc-policy | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器/运行时：本单首次正式验收会话没有产出可解析的回执，挂起为决策 Q1；用户选 A 续跑 | 低 | 已处理 | [issues/T-20261128-s2-4-2-gc-policy.md](issues/T-20261128-s2-4-2-gc-policy.md) | — |
| P03 | T-20261128-s2-4-2-gc-policy | 验收线退回：修 F1（根本修法）：以 .jn 为入口时，凡落在配对 .jni 蓝图段 AST（段内坐标）上的诊断（目前是 E0520 与 W0308），先按所属 | 低 | 已处理 | [issues/T-20261128-s2-4-2-gc-policy.md](issues/T-20261128-s2-4-2-gc-policy.md) | — |
| P04 | T-20261128-s2-4-2-gc-policy | 返工提交 209722c0 已按根本修法根治 F1（check_file.ts 统一物理文件坐标系 + GC-P8～GC：本轮返工按验收报告 F1 要求在 co | 中 | 已处理 | [issues/T-20261128-s2-4-2-gc-policy.md](issues/T-20261128-s2-4-2-gc-policy.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261128-s2-4-2-gc-policy | 运行异常：claude 回执无法解析 | 已拍板 | 选 A：实施线不需要操作，让验收线继续 | [decisions/T-20261128-s2-4-2-gc-policy_Q1.md](decisions/T-20261128-s2-4-2-gc-policy_Q1.md) |
| Q02 | T-20261128-s2-4-2-gc-policy | 预测外影响：返工提交 209722c0 已按根本修法根治 F1（check_file.ts 统一物理文件坐标系 + GC-P8～GC | 已拍板 | 选 A：认可这处同源行号修正 | [decisions/T-20261128-s2-4-2-gc-policy_Q2.md](decisions/T-20261128-s2-4-2-gc-policy_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 `S2.4` 第 2 单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。`S2.4-1` 已合入，可开跑；与 `S2.4-3` 并行。

#### 任务：`T-20261128-s2-4-2-gc-policy` —— 让 `gc_policy` 三档策略真正生效

- **要解决什么问题？** P-04 定了三档 `gc_policy`（`cyclic` 默认、`rc_only` 纯引用计数、`forbid` 禁用 `gc`），规范已随 `S2.4-0` 写好，但编译器还不认 `Tapestry.toml` 的 `[build]` 表（现在会报“未知清单表”），也没有 `forbid` 禁令和“潜在强引用环”警告。
- **打算怎么改？** 解析 `[build]` 和 `--gc-policy` / `--allow-gc-self-cycles`；`forbid` 档下根包和全部依赖里出现任何 `gc` 都报 `E0520`；构造“强引用类型图”跑 Tarjan 强连通分量：`gc ↔ handle(own)` 跨界环在所有档位报 `W0308`，纯 `gc` 环只在 `rc_only` 报（单类型自递归只是提示，可关）。第 0 步重点交代“单态化后的类型实例从哪里来”。
- **会有什么影响？** 默认 `cyclic` 下只会多出跨界环的 `W0308` 警告，不影响退出码。
- **不做什么？** 运行期环检出（`S2.7`）、`jrt` 托管堆（`S2.4-3`）、Release 裁剪（C99 后端）。

#### 开跑前需要你确认

无，口径都已拍板（P-04 附录 C）。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-s2-4-2-gc-policy`。

#### 详细文档链接
- 交接单：[T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)
- 依据：[P-04](../../../design/archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)、next/03 §13

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 19:43:40 +09:00）

- **做了什么**：这一步已经摸清了 gc_policy 三档策略和强引用成环检测的全部落点，没有改动任何实现代码，只提交了完整设计卡和影响面预测。我们确定了用工作队列把跨模块和泛型实例化后的类型、闭包捕获和特征对象擦除全部可靠地放进强引用图，不需要新增全局状态表，也不需要拆单。全仓摸底发现，未来落地后只会让 1 份合法使用 [build] 的历史探针通过检查、3 份专门写跨界强环的历史探针新增警告，标准库和基准零受影响。方案里没有规范空白或需要您拍板的项，5 条工程口径已交给验收线直接复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m · 测试耗时 0s · Token 462.0k（in 401.8k / out 60.1k / think 31.9k / cache 11.69M） · 1 轮
- **相关产出**：提交 `74b28dc1` · [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 19:48:30 +09:00）

- **做了什么**：这一单让编译器认识包清单里的 [build] 配置和命令行开关，并支持三档 gc 策略：forbid 档禁止使用 gc；会形成强引用环的类型，按档位给出 W0308 警告。我对照规范和现有代码核了实施方的方案：改哪些文件、策略怎么传下去、依赖包怎么算、泛型实例怎么进图，都没发现漏项或平行表。全仓真正同时用到 gc 和 handle(own) 的探针只有它预测的那几份，预测可信。有两处要实施时注意：一是它想给 heap dyn 转换补一个标记，但会连带影响所有权检查器里一处读取最终类型的地方，方案里漏说了，要求实测零差异；二是同一个环的警告位置要与入口文件无关，才能去重。这两条已作为补充要求附上，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m47s · 测试耗时 0s · Token 3.12M（in 56 / out 28.2k / think 19.5k / cache 2.95M） · $2.32 · 29 轮
- **相关产出**：提交 `3a691cae` · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 3：编码与自检（2026-11-28 20:22:18 +09:00）

- **做了什么**：已经完成 gc_policy 三档策略的完整前端与静态检查实现：清单 [build] 节和命令行覆盖均按规范校验并生效，forbid 档支持根包全目标传染与依赖包自身保护，强引用类型图支持跨模块和泛型实例化后的确定性环检测与跨界强环全档位警告。现存视图流摘要设施也已纳入策略与构建档位键，避免跨策略误报。导出副本全量回归、回测清单核对、8 刀撤回变异、全仓两遍影响面扫描、3000 变体批次模糊测试与 preflight 门禁均已通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 33m47s · 测试耗时 0s · Token 428.8k（in 326.7k / out 102.2k / think 18.6k / cache 22.41M） · 2 轮
- **相关产出**：提交 `3dcab50a` · [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 4：主控预检与全量回归（2026-11-28 20:25:42 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-2-gc-policy。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m20s
- **相关产出**：提交 `f58d68d5`

#### 步骤 5：验收前合并基准并解冲突（1 个文件）（2026-11-28 20:27:00 +09:00）

- **做了什么**：这一步只把最新的 develop 合进本任务分支。唯一冲突在回归目录：两边各在“诊断登记”和“规范语料”两行追加了当天的记录，本单记的是 gc_policy 新增的 48 条语料，基准记的是 D298 新增的 10 条语料。两边的记录都保留了，语料总数用合并后实测的数字写回：2750 条，2728 条全部通过，128 个码都有正反例，正好等于两边新增条数相加，编号没有重叠。合并后诊断、文法、属性、内建四项一致性检查全部通过，诊断测试 23/23 通过，类型检查零错误。完整回归由主控在这笔合并提交上续跑，跑完后再做正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m15s · 测试耗时 0s · Token 526.7k（in 24 / out 5.1k / think 681 / cache 488.0k） · $0.47 · 13 轮
- **相关产出**：提交 `465a5c4e`

#### 步骤 6：独立验收与对齐基准（回执非法）（2026-11-28 20:34:21 +09:00）

- **做了什么**：claude 返回结果未能解析为合法回执（进程退出码 1；回执不是 JSON 对象），暂停等待决策。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 31s · 测试耗时 0s · Token 689.6k（in 16 / out 2.6k / think 1.3k / cache 633.9k） · $0.60 · 10 轮

#### 步骤 7：人工决策 Q1（选 A）（2026-11-28 20:40:57 +09:00）

- **做了什么**：用户拍板选择 A（resume）：实施线不需要操作，让验收线继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-s2-4-2-gc-policy/decisions/T-20261128-s2-4-2-gc-policy_Q1.md](decisions/T-20261128-s2-4-2-gc-policy_Q1.md)

#### 步骤 8：独立验收（REWORK）（2026-11-28 20:48:03 +09:00）

- **做了什么**：gc_policy 三档的主体做得扎实：清单 [build] 校验、命令行覆盖、forbid 全目标禁 gc、强引用环检测都按规范实现了。我另外写了 25 个没公开的探针，又做了 4 刀撤回实验，大部分都过了。只有一个问题：检查 .jn 文件时，如果错误或警告落在配对的 .jni 蓝图里，报出的行号会错一两行，指到错误的源码，正确的那条还被去重吞掉了；同时检查两个文件时，同一条还会报两次。这不影响该不该报错，但违反了第 0 步约定的“落点与入口无关”，修法清楚、范围也在本单内，所以退回实施线自动返工一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m2s · 测试耗时 0s · Token 6.57M（in 72 / out 42.9k / think 15.3k / cache 6.41M） · $3.09 · 37 轮
- **相关产出**：提交 `1f3176ad` · [docs/tests/2026-11-28_s2_4_2_gc_policy_acceptance.md](../../../tests/2026-11-28_s2_4_2_gc_policy_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/README.md)（共 39 个探针文件） · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 9：返工修改（第 1 轮）（待用户裁定）（2026-11-28 21:01:58 +09:00）

- **做了什么**：返工的 F1 坐标问题已经用统一修法解决：25 格验收留出探针、新增的精确行列测试锁、撤回变异以及导出副本全量回归（42/42）都已经全部通过。但在跑提交前检查时，全仓比对发现这一统一修法顺手把一条既有语料（E0203-N36）原本少算一行的报错行号从第 4 行修正成了真正出错的第 5 行（错误码和是否报错完全没变）。因为这条变化不在第 0 步的事先预测清单里，我没有私自改清单，特停下来请你拍板：推荐选 A 认可这处同源修正、补入预测清单后放行验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m54s · 测试耗时 0s · Token 184.8k（in 138.5k / out 46.2k / think 25.6k / cache 6.59M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 10：人工决策 Q2（选 A）（2026-11-28 21:03:13 +09:00）

- **做了什么**：用户拍板选择 A（resume）：认可这处同源行号修正。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-s2-4-2-gc-policy/decisions/T-20261128-s2-4-2-gc-policy_Q2.md](decisions/T-20261128-s2-4-2-gc-policy_Q2.md)

#### 步骤 11：返工修改（第 1 轮）（2026-11-28 21:05:52 +09:00）

- **做了什么**：已按根本修法解决 F1，把前端语义检查两轮统一到物理文件坐标系，彻底消除了从实现文件入口检查配对蓝图时的行号偏差和去重遗漏。新增的三组精确行列与联合去重测试锁、撤回变异、全部 25 格验收留出探针以及导出副本全量回归（42/42）均已通过，顺手修正的既有语料行号偏移也已按你的 Q2 决策纳入预测清单，preflight 全项通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m36s · 测试耗时 0s · Token 270.0k（in 264.1k / out 5.9k / think 1.2k / cache 1.27M） · 4 轮
- **相关产出**：提交 `f9365381` · [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 12：主控预检与全量回归（2026-11-28 21:09:17 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-2-gc-policy。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m23s
- **相关产出**：提交 `90e67b96`

#### 步骤 13：独立返工复核（PASS）（2026-11-28 21:20:42 +09:00）

- **做了什么**：上一轮退回的问题是：检查 .jn 文件时，配对 .jni 里的错误行号算错。这次返工让所有诊断统一按真实文件行号计算，没有只给新加的两个码打补丁，属于根本修法；顺带把一个老语料原来报错的行号也改对了，这一点您在 Q2 已经认可。我把上一轮的 25 个探针全部重跑，又专门加了 6 个多段 .jni 的对抗探针，31 个全部通过；全量回归 42/42 和新种子模糊测试也都是绿的。所以本单判为已验收，P-04 第 1 步的状态行已标为已验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m30s · 测试耗时 6m53s · Token 3.08M（in 24 / out 14.0k / think 2.5k / cache 3.02M） · $1.26 · 13 轮
- **相关产出**：提交 `7626befc` · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/README.md)（共 7 个探针文件） · [docs/tests/2026-11-28_s2_4_2_gc_policy_acceptance_rework.md](../../../tests/2026-11-28_s2_4_2_gc_policy_acceptance_rework.md) · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-s2-4-2-gc-policy · S2.4-2 gc_policy 三档策略：[build] 与 CLI、E0514 / E0520、强引用类型图 SCC 与 W0308（P-04 第 1 步收尾）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h41m（Agent 1h21m + 测试 20m25s）
- **累计 Token 与费用**：agy 1.35M · claude 13.99M ($7.74)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [交接单](../../../handoff/T-20261128-s2-4-2-gc-policy.md) · [详细流水](runs/T-20261128-s2-4-2-gc-policy.md)
- **需你留意的任务事项（共 15 项）**：
  - compiler/src/backend/js/gen.ts:4562 处保留了一条称 ToHeapDyn 未由 compat.ts 发出的旧注释；因 backend/js/ 属并行单 S2.4-3 负责范围，本单按边界未触碰（仅清理了 compat.ts:141 同类注释，并实测 ownership_checker.ts:4022 effTyOf 对全仓约 50 个 heap dyn 文件零差异），留待 S2.4-3 或后续顺手更新。
  - docs/design/specs/README.md:87 的 P-04 过时状态行已随 P-04 卷首与 proposal/README.md 一并同步为第 1 步实施完成（S2.4-1 + S2.4-2），待独立验收。
  - compiler/tests/diagnostics/run_tests.ts 联动更新了 E0520/W0308 状态断言为 vnext，以及编译器使用诊断名计数 117 → 119。
  - 当前编译器仅存在 .jnsum 视图流摘要设施（compiler/src/verify/flow_summary.ts），已将 (gcPolicy, buildProfile) 纳入顶层字段与 sigKey 并在 diffSummaries 防跨策略误报 W0202；尚未建立的磁盘 .jncache、持久化单态化缓存与目标码 ABI 指纹留待对应设施建立时（如 M0.2.3）纳入。
  - 全仓两遍 impact_scan 共有 4 份 P-04 / S2.4-0 历史探针文件发生预期内变化（1 项合法 [build] 转接受 + 3 项 gc↔handle(own) 跨界强环新增 W0308），与第 0 步 impact-predict 100% 吻合，预测外变化 0。
  - 面对无限展开的多态递归泛型类型（如 struct Inf<T> { next: gc Inf<Vec<T>> }），G_S 单态化展开在深度上限 POST_INST_MAX_DEPTH=16 或顶点数上限 4096 处有界截断并在诊断消息追加截断说明（GC-P7 锁定），属允许的有界保护。
  - 合并解冲突清单：docs/design/specs/tests/regression_catalog.md 一个文件。E2 行在同一格里依次保留本单 S2.4-2（E0520/W0308 转 vnext）和基准 D298（E0345 出处补 next/01 §3.3）两条记录，码数仍为 144；E16 行写入合并后实测的 2750 条、run 2728/2728、gap 18、known 4、覆盖 128/128 码，两侧原来的历史数字都保留。
  - 合并后在本地实测：diag-check、grammar-check、attr-check、builtin-check 全部通过，诊断测试 23/23，compiler tsc 零错误；regress --full --with-cli、--catalog、patch_census、impact_scan、fuzz 还没跑，由主控在 465a5c4e 上实测。
  - 返工在 check_file.ts 统一物理文件坐标系（不按诊断码特判）后，顺手修正了基线既有语料 compiler/tests/spec_corpus/E0203/E0203-N36/case.jn 配对 .jni trait 默认体违例的错行号（E0203_VIEW_STRUCT_ESCAPE@4:41 → @5:41，错误数与码不变，与 F1 同源），已获用户决策 Q2 选 A 认可并补入任务日志 impact-predict。
  - compiler/src/backend/js/gen.ts:4562 处保留了一条称 ToHeapDyn 未由 compat.ts 发出的旧注释；因 backend/js/ 属并行单 S2.4-3 负责范围，本单未触碰，留待 S2.4-3 或后续顺手清理。
  - 当前编译器仅存在 .jnsum 视图流摘要设施（compiler/src/verify/flow_summary.ts），已将 (gcPolicy, buildProfile) 纳入顶层字段与 sigKey 并在 diffSummaries 防跨策略误报 W0202；生产落盘环节与尚未建立的磁盘 .jncache / 目标码 ABI 指纹留待对应设施建立时接入有效策略。
  - 同源顺带修正：基线语料 E0203-N36 的落点原来是错的 4:41，现在改为正确的 5:41（用户决策 Q2 选 A 已认可）；从此从 .jn 入口和从 .jni 入口看到的配对 .jni 诊断行号一致。
  - findOwnerSegment 对诊断落点是等价变异，只决定诊断挂在哪个段下；以后如果有消费方按段分组读取诊断，需要另补分组断言。
  - .jnsum 缓存键仍然只接到了 flow_summary.ts 库函数层；等到真正落盘 .jnsum 的环节建立时，要传入实际有效策略。
  - P-04 卷首最新状态行与提案总表已追加“已验收”，只对应第 1 步；第 2 步 S2.7、第 3 步 M0.2.3 仍待开单。本单没有点名台账条目，也没有新登记。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器/运行时：本单首次正式验收会话没有产出可解析的回执，挂起为决策 Q1；用户选 A 续跑，本会话从头重做验收。另外，提示词指向的决策文件 decisions/T-20261128-s2-4-2-gc-policy_Q1.md 在验收 worktree 里不存在，只能按提示词中的摘要执行。
<!-- ORCH:END:human_summary -->
