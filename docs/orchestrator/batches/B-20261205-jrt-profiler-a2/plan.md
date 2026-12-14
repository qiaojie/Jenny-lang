# 批次 `B-20261205-jrt-profiler-a2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-jrt-profiler-a2 | JrtProfiler 切片 A2：gen.ts 可选函数帧/循环标签后退栈钩子、targetInclusive 归属剥离与热点榜 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261205-jrt-profiler-a2 | [交接单](../../../handoff/T-20261205-jrt-profiler-a2.md) · [流水](runs/T-20261205-jrt-profiler-a2.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261205-jrt-profiler-a2 | regress 未全绿（退出码 1）： / \| # \| 项 \| 结果 \| 耗时 \| 摘要 \| / \| :-: \| :--- \| :-: \|  | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P02 | T-20261205-jrt-profiler-a2 | 【流程摩擦·agy-code·编码与自检】compiler/tools/check_perf_guard.ts（regress E38）与 tools/orch | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P03 | T-20261205-jrt-profiler-a2 | JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并：本单 JrtProfiler 切片 A | 中 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P04 | T-20261205-jrt-profiler-a2 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】用户决策 Q1 要求“验收期低负载复测 E38”，但验收会话期间宿主机一直有其他批次在跑（负 | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P05 | T-20261205-jrt-profiler-a2 | 验收线退回：E45 补锁 Runtime.exit() 入口的 onScopeExiting（撤回后必须变红）：函数先声明带用户 drop 的局部，drop 体 | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P06 | T-20261205-jrt-profiler-a2 | regress 未全绿（退出码 1）： / \| # \| 项 \| 结果 \| 耗时 \| 摘要 \| / \| :-: \| :--- \| :-: \|  | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P07 | T-20261205-jrt-profiler-a2 | 实施线声称完成，但没有产生新提交：阶段 IMPLEMENTING 里 agy-code 返回了回执，但 orch/T-20261205-jrt-profiler | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P08 | T-20261205-jrt-profiler-a2 | 【流程摩擦·agy-code·编码与自检】tools/orchestrator.ts 主控预检退回与无新提交熔断口径叠加：主控预检因环境瞬时负载波动（E38）打 | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
| P09 | T-20261205-jrt-profiler-a2 | 已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4 ：返工轮全部 5 项清单已完成并提交（E | 低 | 已处理 | [issues/T-20261205-jrt-profiler-a2.md](issues/T-20261205-jrt-profiler-a2.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261205-jrt-profiler-a2 | 运行异常：JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并 | 已拍板 | 选 A：确认 E38 为三批并发墙钟抖动，验收期单载复测 | [decisions/T-20261205-jrt-profiler-a2_Q1.md](decisions/T-20261205-jrt-profiler-a2_Q1.md) |
| Q02 | T-20261205-jrt-profiler-a2 | 运行异常：实施线声称完成，但没有产生新提交 | 已拍板 | 选 A：先不用管E38了，等任务结束之后另行修复这个测试 | [decisions/T-20261205-jrt-profiler-a2_Q2.md](decisions/T-20261205-jrt-profiler-a2_Q2.md) |
| Q03 | T-20261205-jrt-profiler-a2 | 运行异常：已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4  | 已拍板 | 选 A：直接进入独立验收复核 | [decisions/T-20261205-jrt-profiler-a2_Q3.md](decisions/T-20261205-jrt-profiler-a2_Q3.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：按定稿 `v3` 方案 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §3.1–§3.3 与 §6.1，落地轨 B 的第 2 片 **`JrtProfiler` 切片 `A2`**（直接解锁切片 `B` `tools/std_test.ts` 与后续 `Orch-Std-4` Pilot）：
  1. 在 `compiler/src/backend/js/gen.ts` 新增 `emitProfileHooks?: boolean`（默认 `false` 逐字节 `0 diff`），开启时发射函数/闭包进出帧、循环标签块后显式 `profLoopExit` 及被消除 Arena 检查动态命中计数 `profArenaElided`；
  2. 在 `compiler/runtime/{profiler,jrt}.ts` 实现栈帧/`scopeDepth` 自动退栈、激活 `targetInclusive`（含 `targetDepth > 0` 期间的访存拓扑与 `createdByTarget` 内部空间效率剥离，彻底排除外层 `test` 体构造噪声）以及稳定排序 `topFunctions`/`topLoops` 热点榜；
  3. 打通 `run.ts` 与 `jenny run --profile` 接线，并在 `compiler/tests/runtime/profiler_tests.ts`（`E45`）锁死关态逐字节一致、开/关语义零差异、`break`/带标签 `break`/`return`/`?`/异常栈平衡与 `targetInclusive` 隔离性。
- **为什么设 `step0_required: true`**：沿用 `A1` 成功经验，开工前先核对 `gen.ts` 全部函数/方法/算符/闭包/循环发射点及 `arena_emit.ts` 动态消检唯一记账点，确保零漏退栈与零双计。
- **与其他并行轨的关系**：本批次改 `compiler/src/backend/js/`、`compiler/runtime/`、`compiler/src/jenny.ts` 与 `compiler/tests/runtime/profiler_tests.ts`，与 `B-20261205-spec-clean-cutover`（规范切流）及 `B-20261205-slice-c-solver`（`verify/decl_check/`）核心文件 **100% 零重叠**，可立即并行起跑（且建议早于 `C-3` 合入）。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-05 20:19:13 +09:00）

- **做了什么**：已完成 JrtProfiler 切片 A2 的开工前设计和全路径排查，尚未编写实现代码。本轮逐一核对了代码生成器里所有函数、闭包和 11 类循环的精确插桩点，明确了外层测试体不计入目标模块统计、以及 Arena 消除检查的唯一互补记账口径，避免后续漏退栈或重复计数。当前没有需要您拍板的争议项，已列出 5 条工程口径请验收线直接核对确认后即可进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m52s · 测试耗时 0s · Token 378.1k（in 324.5k / out 53.6k / think 37.5k / cache 4.78M） · 1 轮
- **相关产出**：提交 `b0d62258` · [docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-05 20:24:13 +09:00）

- **做了什么**：这一步只审实施方的施工方案，没有改任何代码。方案要给 jrt 加两样东西：一是可选的函数和循环计时钩子，二是只统计被测模块自身开销的口径。我对着编译器源码逐处核对了插钩位置和退栈路径，平时不开钩子时生成代码不变，记账也不会重复，方案和代码一致。实施方提出的 5 个口径问题都确认可行。另补了 6 条细化要求，比如函数退出的钩子要放在局部变量析构之后，跨层 break 要把内层循环帧一并清掉。这些都不涉及语言规则，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m45s · 测试耗时 0s · Token 3.17M（in 68 / out 22.3k / think 13.4k / cache 3.02M） · $2.10 · 35 轮
- **相关产出**：提交 `55eef456` · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 3：编码与自检（2026-12-05 21:27:51 +09:00）

- **做了什么**：JrtProfiler 切片 A2 已全部完成并提交（核心实现 ae277352，文档与台账收口 0ab1c28c），已将 gen.ts 可选函数帧/11 条循环分支后退栈钩子、arena_emit.ts 唯一消检互补记账、profiler.ts/jrt.ts targetInclusive 归属剥离与热点榜、CLI --profile 摘要和 E45（22/22）全部落地。preflight.ts 全项通过（impact_scan 8132 文件 0 预测外变化，E37/E43 全绿），导出副本 3+1 刀撤回变异全红，新种子 fuzz 289949000 健全性缺陷 0/0。两项告知见 unexpected_notes：新种子 fuzz 复现一处 develop 基线既有检查器已拒强跑 GC 审计噪声已独立登记为 D384；全量 regress 中仅墙钟耗时门禁 E38 因宿主机 2 核并发负载（load average ~5.5）在双侧基线同幅波动，其余 45/46 项与 --catalog（314/314）全绿。状态已写为“自检通过，待独立验收”。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h3m · 测试耗时 0s · Token 519.9k（in 399.9k / out 120.0k / think 28.4k / cache 34.34M） · 2 轮
- **相关产出**：提交 `0ab1c28c` · [docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 4：主控预检未通过（2026-12-05 22:00:25 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 0；regress 45/46），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 32m21s

#### 步骤 5：编码与自检（待用户裁定）（2026-12-05 22:03:34 +09:00）

- **做了什么**：JrtProfiler 切片 A2 的代码、22 条 E45 回归测试、3+1 刀撤回变异、impact_scan（8132 文件 0 意外变化）与新种子 fuzz（健全性缺陷 0/0）都已全部通过，工作区干净（最终提交 b6d513bd）。主控预检失败的唯一一项是检查耗时守卫 E38，这是因为当前 2 核机器上同时有三个编排批次在跑全量回归（load average 高达 7.46），连未改动的 develop 基线都在同一探针上超时，而我们的代码根本没碰检查器且用户态 CPU 耗时反而略快于基线。按规则不能改测试门禁脚本，在满载下硬重跑也会再次撞墙钟超时，因此停下请你决定直接放行进独立验收，还是等机器空闲后再重跑预检。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m59s · 测试耗时 0s · Token 45.6k（in 35.6k / out 10.0k / think 5.6k / cache 1.03M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 6：人工决策 Q1（选 A）（2026-12-05 23:26:43 +09:00）

- **做了什么**：用户拍板选择 A（resume）：确认 E38 为三批并发墙钟抖动，验收期单载复测。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q1.md](decisions/T-20261205-jrt-profiler-a2_Q1.md)

#### 步骤 7：独立验收（REWORK）（2026-12-06 00:32:10 +09:00）

- **做了什么**：这一单给解释器加了可选的性能计数钩子：按函数、按循环统计开销，并且能只算被测模块自己的开销。我在全部 3043 个语料单元上把钩子开、关各跑一遍，运行结果、事件流和步数都一致；关掉钩子时生成的代码和改动前逐字节相同；五个维度的留出探针统计也都正确，所以实现本身没有问题。退回的原因是测试没锁住几处关键逻辑：我故意删掉“循环里 return 时外层变量析构不算进循环”和“测试体里直接调用的闭包不算目标模块开销”这两段代码，确实会算错数，但现有测试照样全绿；热点榜排序的两个次级规则也没被测到。实施方只需要补断言，不用改实现。E38 超时我和基线交替各跑了 6 次，两边耗时区间重叠，本单也没改检查器代码，属于机器忙造成的抖动。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m35s · 测试耗时 46m43s · Token 8.91M（in 128 / out 51.6k / think 17.7k / cache 8.67M） · $4.29 · 66 轮
- **相关产出**：提交 `e70037e1` · [docs/tests/2026-12-05_jrt_profiler_a2_acceptance.md](../../../tests/2026-12-05_jrt_profiler_a2_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/corpus_parity.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/corpus_parity.ts)（共 11 个探针文件） · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-06 00:49:26 +09:00）

- **做了什么**：按独立验收的 5 条返工清单全部补齐并验证通过（测试锁提交 c45ff462，返工日志与交接汇总提交 afbef839），未改动任何实现代码。E45 已扩充至 25/25，新增的三组用例分别锁死了循环内早退时外层局部析构步数归属、测试体直接调用闭包与回调闭包的归属隔离，以及热点榜次级排序键；对应的四刀撤回变异（V3/V4/V6/V7）在导出副本上全部精准变红。宿主机低负载下单独复测 E38 三项全绿（load average 1.43），导出副本全量 regress 46/46、--catalog 与 preflight.ts 全部通过，现状态为“自检通过，待独立验收”。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m9s · 测试耗时 0s · Token 224.3k（in 205.2k / out 19.1k / think 6.3k / cache 3.61M） · 4 轮
- **相关产出**：提交 `afbef839` · [docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 9：主控预检未通过（2026-12-06 01:04:37 +09:00）

- **做了什么**：主控预检或回归未通过（退出码 0；regress 45/46），退回实施线修正。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 15m6s

#### 步骤 10：返工修改（第 1 轮）（无新提交）（2026-12-06 01:06:06 +09:00）

- **做了什么**：返工轮的全部测试锁与文档收口（c45ff462、afbef839）无需再改，此前导出副本已在低负载（load average 1.43）下实测 E38 3/3 全绿与全量 regress 46/46 通过。本次主控预检第 1 次失败仍是 45/46、仅 E38 在瞬时并发任务（spec_corpus --fast）期间波动超阈值；目前该瞬时任务已结束，现直接提交 PASS 触发主控预检复跑以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m21s · 测试耗时 0s · Token 22.3k（in 19.9k / out 2.5k / think 1.8k / cache 922.8k） · 5 轮
- **相关产出**：[docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 11：人工决策 Q2（选 A）（2026-12-06 01:30:34 +09:00）

- **做了什么**：用户拍板选择 A（resume）：先不用管E38了，等任务结束之后另行修复这个测试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q2.md](decisions/T-20261205-jrt-profiler-a2_Q2.md)

#### 步骤 12：返工修改（第 1 轮）（待用户裁定）（2026-12-06 01:32:33 +09:00）

- **做了什么**：已收到你 Q2“先不用管 E38 了”的拍板并补记到任务日志（提交 cd6adfe4），返工轮所有 E45 补锁（25/25）、四刀撤回变异全红、低负载 46/46 实测与 preflight 全项都早已就绪。因为 Q2 是“无新提交”自动熔断单，选 A 只是把我送回实施阶段而不是直接进验收，而眼下机器上还有别的任务在跑全量语料检查（load average 5.48），此刻回 PASS 会再次被主控预检的 E38 卡住白等十几分钟。这里提供一个直通独立验收的选项 A，你选 A 就能按 Q2 的意思立刻进入验收复核，不再被 E38 拦路。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m48s · 测试耗时 0s · Token 29.3k（in 22.4k / out 6.9k / think 3.6k / cache 1.21M） · 6 轮
- **相关产出**：[docs/log/tasks/T-20261205-jrt-profiler-a2.md](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 13：人工决策 Q3（选 A）（2026-12-06 01:33:58 +09:00）

- **做了什么**：用户拍板选择 A（resume）：直接进入独立验收复核。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q3.md](decisions/T-20261205-jrt-profiler-a2_Q3.md)

#### 步骤 14：独立返工复核（PASS_WITH_NOTES）（2026-12-06 02:11:50 +09:00）

- **做了什么**：这轮返工只补了测试，没改实现：上次指出的三类没锁住的逻辑，现在都有专门的用例。分别是循环里提前退出时外层变量的析构归属、测试体里直接调用的闭包不算目标模块开销、热点榜的次级排序规则。我把这四处代码再逐个删掉试了一遍，新测试每次都准确报错，说明真的锁住了；上一轮已经在全语料上核对过实现正确，这次源码没动，结论照旧有效。主控的全量回归 46 项全过（包括之前因机器繁忙超时的 E38），所以给出“已验收”。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m35s · 测试耗时 35m6s · Token 1.84M（in 16 / out 9.0k / think 1.5k / cache 1.59M） · $2.38 · 9 轮
- **相关产出**：提交 `6bfd41c9` · [docs/tests/2026-12-05_jrt_profiler_a2_acceptance_rework.md](../../../tests/2026-12-05_jrt_profiler_a2_acceptance_rework.md) · [docs/handoff/T-20261205-jrt-profiler-a2.md](../../../handoff/T-20261205-jrt-profiler-a2.md)

#### 步骤 15：合入本地 develop 并关闭（2026-12-06 02:11:53 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（2bdbc13f，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `2bdbc13f`
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-jrt-profiler-a2 · JrtProfiler 切片 A2：gen.ts 可选函数帧/循环标签后退栈钩子、targetInclusive 归属剥离与热点榜

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 4h11m（Agent 2h2m + 测试 2h9m）
- **累计 Token 与费用**：agy 1.22M · claude 13.91M ($8.77)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-jrt-profiler-a2.md) · [交接单](../../../handoff/T-20261205-jrt-profiler-a2.md) · [详细流水](runs/T-20261205-jrt-profiler-a2.md)
- **需你留意的任务事项（共 8 项）**：
  - 新登记基线既有台账 D384（🟡 Minor，docs/ledger/compiler.md）：实施期新种子差分模糊（seed=289949000，已登记至批次 docs/orchestrator/batches/B-20261205-jrt-profiler-a2/fuzz_seeds.json）命中 E0345/E0345-P105.jn 经「去掉类型标注」变异后检查器已拒（E0311/E0312/E0345）、fuzz.ts 绕过检查器强跑触发 [GC_AUDIT_MISSED_ROOT]；在 develop（1182a735）导出副本 1:1 逐字复现（同样 88644 步、健全性缺陷 0/0），与本单 JrtProfiler A2 根因无关，已通过 ledger_seq.ts alloc D 领号独立登记待排期。
  - 宿主机 2 核并发编排负载导致墙钟耗时守卫 E38 波动：导出副本全量 regress.ts 中 E1～E37、E39～E46（45/46）与 --catalog（314/314）全绿，仅 E38（check_perf_guard.ts）在 2 核 load average 5.47–6.08 下报 2/3 超阈值（opt16 2.65s / add500 3.87s / meth400 10.73s）；同负载下 develop（1182a735）导出副本 1:1 复现同样 2/3 超阈值（opt16 2.42s / add500 3.72s / meth400 10.80s），且本单未改动任何 syntax/sema/verify 检查器代码，建议独立验收在低负载窗口复测 E38。
  - 首轮实施期新种子 fuzz（seed=289949000）复现的基线既有检查器已拒强跑 GC 审计噪声已登记为 D384（🟡 Minor，docs/ledger/compiler.md，与本单无关），本返工轮无新增台账。
  - 开 --profile 后宿主 JS 栈溢出前能递归的深度少约 3%（E0347-N3 的 stepCount 3788→3676，结论相同）；贴着栈上限的深递归程序可能出现加了 --profile 才溢出的情况，切片 B 需要知道。
  - E38 的 meth400 在 2 核多批次并发时余量只有 0.1–0.7s，本轮主控实测虽然 46/46，但按用户 Q2 裁定，这个测试留待任务结束后另行修复，需要单独排期。
  - 同一个包里有同名自由函数时，topFunctions.fnKey 显示的是生成器改名后的名字（如 work~case / work~case·a），归属正确，只是展示名不是源码写法。
  - todo.md 只勾选了 §4.4 的“切片 A2”一行；§1 进行中列表里的 std 轨 B 切片 A2 那一行正文还串着切片 B 和 Pilot，勾选会被误读成后续也完成了，所以没勾，留给计划维护方在波次出口处理。
  - D384（基线既有，🟡 Minor）仍开放，与本单无关。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·编码与自检】compiler/tools/check_perf_guard.ts（regress E38）与 tools/orchestrator.ts 并行批执行机制冲突：E38 要求单机 2 核空闲口径的固定墙钟阈值（add500 ≤ 2s、meth400 ≤ 5s）且主控预检强制 46/46 全绿，实际三组并行批次在 2 核宿主机同时跑 regress 使 load average 达 5.5–7.5，连未改动的 develop（1182a735）都稳定触发 E38 失败卡住流转；未越界修改测试基建，已补充 HEAD 与 develop 同负载 /usr/bin/time -p 对照证据并报 NEED_HUMAN（RUNTIME_ERROR）。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】用户决策 Q1 要求“验收期低负载复测 E38”，但验收会话期间宿主机一直有其他批次在跑（负载 2.3–3.4），验收线没有手段让机器降到单载；最后改为与基线交替各跑 6 轮、并补测 user CPU 时间来判断，没能拿到单载 46/46 的实测。
  - 【流程摩擦·agy-code·编码与自检】tools/orchestrator.ts 主控预检退回与无新提交熔断口径叠加：主控预检因环境瞬时负载波动（E38）打回 IMPLEMENTING 时，实施线无须改代码，若不制造空提交直接回 PASS 会触发“实施线声称完成，但没有产生新提交”的 RUNTIME_ERROR 熔断（Q2），且该自动熔断单默认仅提供回到 IMPLEMENTING 的 resume 选项而无直通 ACCEPTING 的选项；已补记 Q2 文档提交（cd6adfe4）并通过 NEED_HUMAN 提供 next_stage: ACCEPTING 选项承接用户拍板。
<!-- ORCH:END:human_summary -->
