# 批次 `B-20261201-s2-7-2-domain-end` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-7-2-domain-end | S2.7-2 jrt 同步域结束第 2～7 步三层续点、rc_only 第 5 步 GC_CYCLE_LEAK_DETECTED 与 --strict-gc-cycles、K7 16 向量与 35 号 A13-R M5 8 条、退役 T17 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261201-s2-7-2-domain-end | [交接单](../../../handoff/T-20261201-s2-7-2-domain-end.md) · [流水](runs/T-20261201-s2-7-2-domain-end.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-s2-7-2-domain-end | 完成 S2.7-2 第 0 步全量现状核对与设计卡（含 K7 16 向量、rc_only 第 5 步、T17 清理清单与：S2.7-2 第 0 步设计卡（doc | 低 | 已处理 | [issues/T-20261201-s2-7-2-domain-end.md](issues/T-20261201-s2-7-2-domain-end.md) | — |
| P02 | T-20261201-s2-7-2-domain-end | 验收线退回：R1：修正 compiler/runtime/jrt.ts 的 exit 与 tend 的二次故障判定，只有新发生的可恢复 Fault 才升格 FA | 低 | 已处理 | [issues/T-20261201-s2-7-2-domain-end.md](issues/T-20261201-s2-7-2-domain-end.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261201-s2-7-2-domain-end | 范围变更：完成 S2.7-2 第 0 步全量现状核对与设计卡（含 K7 16 向量、rc_only 第 5 步、T17 清理清单与 | 已拍板 | 选 A：两项均按规范落地 | [decisions/T-20261201-s2-7-2-domain-end_Q1.md](decisions/T-20261201-s2-7-2-domain-end_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.7` 两单里的第 2 单，也是 Wave 2 的收尾单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；**带第 0 步**。实施限时 4 小时、验收限时 2 小时。**必须等第 1 单 [`B-20261201-s2-7-1-fallback-trace`](../B-20261201-s2-7-1-fallback-trace/plan.md) 验收合入并推送 `develop` 后才开跑。**

#### 任务：`T-20261201-s2-7-2-domain-end` —— 按规范完整走完“域结束”，去掉“残余对象一律判失败”的临时措施

- **要解决什么问题？**
  - 规范要求每个执行域（`jrt` 里是每个 `test`）结束时按 7 步收尾：销毁句柄表、做一次封闭前后备追踪、撤销根、封闭入口、最终清扫、归还内存、清空元数据。中途出故障要能从断点续做，第二次出故障要升格为致命。
  - `jrt` 现在只做了第 1 步，残余的 `gc` 对象一律判失败（`T17`）。
  - `rc_only` 模式要在第 5 步查出没解开的强引用环，报 `GC_CYCLE_LEAK_DETECTED`。
- **打算怎么做？**
  - **域结束状态机：** 实现第 2～7 步和“阶段 → 工作项 → 字段”三层续点，第 2.2 步和第 5 步复用第 1 单的清扫引擎。
  - **`rc_only`：** 第 5 步先报环诊断、再清理。新增 `--strict-gc-cycles`，开启后这个诊断会让测试失败。
  - **退役 `T17`：** 残余的环在 `cyclic` 下会被回收，测试判通过。
  - **验证：** 回放 `B3` 导出的 16 条形式化向量；35 号表里 `M5` 的 8 条故障注入用例全部落成实跑测试。
- **第 0 步可能要你定的事：** 规范要求每个域结束都销毁句柄表，但现在 `run.ts` 不在每个测试结束时这样做，而是另做“句柄泄漏”检查。真按规范做，部分现有测试的结论或析构顺序可能会变。实施方会列出受影响的用例和两种选择，请你定。
- **会有什么影响？** 预期的变化是：原先因为残余环判失败的程序变成通过。其余变化都要先经你裁定。
- **不做什么？** 不做纤程、`FiberLocal`、`@tls` 相关的 5 条（属 `M6`，`v0.4`），不改规范和向量。

#### 开跑

第 1 单合入并推送后，推送本批派单提交，运行 `node tools/orchestrator.ts run B-20261201-s2-7-2-domain-end`。

#### 详细文档链接
- 交接单：[T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)
- 形式化：[formal/tla/README.md](../../../../formal/tla/README.md) §4～§5、[gc_teardown_k7_vectors.json](../../../../formal/vectors/gc_teardown_k7_vectors.json)
- 用例表：[35 号 A13-R](../../../design/specs/tests/35_k0_axiom_examples.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-02 02:24:19 +09:00）

- **做了什么**：已完成 S2.7-2 第 0 步全仓盘点并提交设计卡，核实退役 T17 会让 5 个强环语料从失败转为通过（其中 4 个升入干净通过），全量 2879 个语料正常退出时零句柄残留。按交接单要求，我们在评估句柄表域结束接入时查出两处需要您拍板的取舍：一是每个测试结束是否真正销毁句柄表（能打通 gc 与主柄跨界环的端到端回收，但需把 1 行既有测试的裸函数调用改成标准测试入口），二是异常故障退出时是否顺带补上栈展开并一并关闭 D333。建议两项都选规范方案（选项 A），待您拍板后我再更新设计卡送核对线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m13s · 测试耗时 0s · Token 550.0k（in 480.5k / out 69.5k / think 37.4k / cache 10.66M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261201-s2-7-2-domain-end.md](../../../log/tasks/T-20261201-s2-7-2-domain-end.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-02 02:26:18 +09:00）

- **做了什么**：用户拍板选择 A（resume）：两项均按规范落地。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261201-s2-7-2-domain-end/decisions/T-20261201-s2-7-2-domain-end_Q1.md](decisions/T-20261201-s2-7-2-domain-end_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-02 02:29:01 +09:00）

- **做了什么**：已按您拍板的方案 A 修订并提交了 S2.7-2 第 0 步设计卡：每个测试都将启用独立句柄表并完整走完第 2.1～7 步，同时把异常退出时的第 1 步栈展开与关闭 D333 纳入同单范围，补齐了对应的失败关闭防线。设计卡中的待用户裁定项现已全部清零，只保留了两项工程细节请核对线顺带确认，现正式提交核对线复核，放行后即可进入编码阶段。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m41s · 测试耗时 0s · Token 528.5k（in 515.0k / out 13.5k / think 1.5k / cache 2.48M） · 2 轮
- **相关产出**：提交 `aca42d34` · [docs/log/tasks/T-20261201-s2-7-2-domain-end.md](../../../log/tasks/T-20261201-s2-7-2-domain-end.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-02 02:31:07 +09:00）

- **做了什么**：这一步只核对实施方写的设计方案，没有改代码。方案按规范把每个 test 结束时的第 2～7 步完整接上：残余强环在 cyclic 下会被回收；rc_only 下先报 GC_CYCLE_LEAK_DETECTED 再清理，加 --strict-gc-cycles 判失败。临时措施 T17 和台账 D333 同单收掉；您 12 月 2 日选的 A 方案也已写进设计。我对照代码发现一个必须补上的点：现有的标记引擎在扫描句柄表时，只把 Live 和 Deferred 两种状态的表项当根，方案新加的 Retained（防御保留）和 DestroyingItem（销毁中）这两种状态会被漏掉。不补的话，被保留或正在销毁的句柄所指的 gc 对象可能被提前清掉，相当于释放后又被使用。这个点和另外 5 条工程补充已写进补充要求，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m2s · 测试耗时 0s · Token 1.68M（in 40 / out 12.1k / think 5.8k / cache 1.56M） · $1.43 · 22 轮
- **相关产出**：提交 `d55f746f` · [docs/handoff/T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)

#### 步骤 5：编码与自检（2026-12-02 03:16:11 +09:00）

- **做了什么**：已完成 S2.7-2 全部实现与提交态自检（提交 e8523a4a / d9c46883 / 53c9db8b）：实现了 next/03 §12 域结束第 2～7 步三层续点与单点故障落点、rc_only 第 5 步 Tarjan SCC 查环（先报 GC_CYCLE_LEAK_DETECTED 再清扫）与 --strict-gc-cycles 开关；按决策 Q1 选 A 落地每 test 独立句柄表、? 错误返回完整域结束与可恢复 Fault 第 1 步退栈（同单关闭 D333）；彻底退役临时措施 T17 并清理 W0308-P3 陈旧 exec: skip；通过 K7 全部 16/16 形式化向量回放（0 跳过）与 35 号 M5 全部 8 条 A13-R 运行时用例；在导出副本上完成全量 regress 44/44、impact_scan 0 预测外变化、新种子 124262000 两档 fuzz 0 缺陷、10 刀撤回变异 W1～W10 全部必红及 preflight 退出码 0，现可交 claude-acceptance 独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 45m2s · 测试耗时 0s · Token 818.0k（in 662.7k / out 155.3k / think 47.5k / cache 32.01M） · 3 轮
- **相关产出**：提交 `53c9db8b` · [docs/log/tasks/T-20261201-s2-7-2-domain-end.md](../../../log/tasks/T-20261201-s2-7-2-domain-end.md) · [docs/handoff/T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)

#### 步骤 6：主控预检与全量回归（2026-12-02 03:19:45 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-7-2-domain-end。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m30s
- **相关产出**：提交 `a9ed90a9`

#### 步骤 7：独立验收（REWORK）（2026-12-02 03:32:36 +09:00）

- **做了什么**：这单的主体是对的：每个测试结束时现在会按规范完整收尾，句柄表销毁、残余强环回收，rc_only 下会先报环泄漏诊断再清理，T17 临时措施已彻底删除，16 条形式化向量全部对上。但为了关闭 D333 改写的退栈代码有一个回归：一个析构函数内部只出了一次普通故障（比如除零），程序就被误报成致命的“拆除期间二次故障”，外层的收尾也跟着被截断，而改动前报得是对的。这种写法很常见（一个局部变量、析构里有两个局部就能触发），所以退回实施线做局部修复并补测试，不需要改规范或扩大范围。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m20s · 测试耗时 4m28s · Token 9.44M（in 108 / out 45.0k / think 18.7k / cache 9.16M） · $4.66 · 57 轮
- **相关产出**：提交 `8a8551e3` · [docs/tests/2026-12-01_s2_7_2_domain_end_acceptance.md](../../../tests/2026-12-01_s2_7_2_domain_end_acceptance.md) · [docs/tests/2026-12-01_s2_7_2_domain_end_probes/README.md](../../../tests/2026-12-01_s2_7_2_domain_end_probes/README.md)（共 10 个探针文件） · [docs/handoff/T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-02 03:46:39 +09:00）

- **做了什么**：完成 S2.7-2 返工轮 R1 根本修复与复验收口（提交 58670f7b + 文档收口 a4bc059a）：1) 在 JnGcHeapDomain 新增 inFlightTeardownFault: Fault | null 并在 Runtime 提取 isSecondRecoverableTeardownFault / markInFlightTeardownFault 统一覆盖 exit / tend / dropValue(rec 清扫分支) / unwindForFaultTeardown / endGcDomain 与 drainDestroyQueue，按故障对象同一性区分“同一在途可恢复故障沿嵌套析构帧上抛”与“新二次可恢复故障”，消除 H01/H08/H09 误升格 FAULT_DURING_TEARDOWN 且保持既有 D333 锁与 jrt_tests.ts:6571 基线不变；2) 在 exec_tests.ts 新增 E20 #154 覆盖 H01 nested_hook_fault、H08 outer_only、H09 handle_nested 与真二次嵌套故障 nested_double_fault，验收留出探针 H01～H16 实跑全绿；3) 导出副本撤回变异 W11 实测必红（退出码 1，被 E20 #154 捕获）；4) 导出副本 regress.ts 44/44、--catalog 309/309、tsc 与 tools typecheck 双 0 错误、patch_census S/F/T/R/W/G 均为 +0（仅既有 K +2）、preflight.ts 全部通过（退出码 0），交接单与任务日志已回填（待独立验收），D333 状态轨迹已追加。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m2s · 测试耗时 0s · Token 251.9k（in 204.7k / out 47.2k / think 21.5k / cache 6.78M） · 4 轮
- **相关产出**：提交 `a4bc059a` · [docs/log/tasks/T-20261201-s2-7-2-domain-end.md](../../../log/tasks/T-20261201-s2-7-2-domain-end.md) · [docs/handoff/T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)

#### 步骤 9：主控预检与全量回归（2026-12-02 03:50:11 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-7-2-domain-end。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m27s
- **相关产出**：提交 `b936b4e5`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-02 04:00:44 +09:00）

- **做了什么**：上轮退回的问题是：析构函数里只出了一次普通故障，却被误报成致命的“拆除期间二次故障”。返工后，运行时会记住“正在往外抛的是哪个故障”，同一个故障往外传时不再重复计数，只有真出现第二个故障才升格。我重跑了上轮的复现用例，结果都对了；又加了 7 个刁钻用例，确认真正的二次故障仍然会被拦下，撤回修复的 3 刀变异也全部被测试抓红。整单通过，T17 临时措施和 D333 都已在台账上标记为已验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m6s · 测试耗时 4m24s · Token 5.37M（in 38 / out 21.7k / think 5.5k / cache 5.29M） · $1.97 · 21 轮
- **相关产出**：提交 `45bc2bc6` · [docs/tests/2026-12-01_s2_7_2_domain_end_acceptance_rework.md](../../../tests/2026-12-01_s2_7_2_domain_end_acceptance_rework.md) · [docs/tests/2026-12-01_s2_7_2_domain_end_probes/README.md](../../../tests/2026-12-01_s2_7_2_domain_end_probes/README.md) · [docs/tests/2026-12-01_s2_7_2_domain_end_probes/h04_rework.jn](../../../tests/2026-12-01_s2_7_2_domain_end_probes/h04_rework.jn) · [docs/tests/2026-12-01_s2_7_2_domain_end_probes/h05_gc_cascade.jn](../../../tests/2026-12-01_s2_7_2_domain_end_probes/h05_gc_cascade.jn) · [docs/handoff/T-20261201-s2-7-2-domain-end.md](../../../handoff/T-20261201-s2-7-2-domain-end.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-02 04:00:47 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（8c52f119，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `8c52f119`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-7-2-domain-end · S2.7-2 jrt 同步域结束第 2～7 步三层续点、rc_only 第 5 步 GC_CYCLE_LEAK_DETECTED 与 --strict-gc-cycles、K7 16 向量与 35 号 A13-R M5 8 条、退役 T17

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h48m（Agent 1h32m + 测试 15m49s）
- **累计 Token 与费用**：agy 2.15M · claude 16.49M ($8.05)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-7-2-domain-end.md) · [交接单](../../../handoff/T-20261201-s2-7-2-domain-end.md) · [详细流水](runs/T-20261201-s2-7-2-domain-end.md)
- **需你留意的任务事项（共 10 项）**：
  - 用户决策 Q1 选 A 与 D333 同单闭环：每 test 独立句柄表执行第 2.1～7 步、? 错误出口走完整正常域结束、可恢复 Fault 异常出口执行第 1 步退栈（二次可恢复故障立即升格 FAULT_DURING_TEARDOWN，关闭 D333；保持 jrt_tests.ts:6571 单次直调 rt.exit 基线不变）。
  - exec_tests.ts:66 裸调用辅助 call(ld, name) 同步补 beginGcDomain/closeGcDomain 以匹配每 test 独立句柄表（解决 D148 guard 4 格复跑在已关闭旧域上的问题，不改变任何用例期望与语义）。
  - 撤回变异 W2 首轮发现 K7-V05/V06 的二次故障落在 sweepTeardownField 而未覆盖第 2.1/2.3 步的 recordTeardownFault；已在提交 d9c46883 于 E18 #133 补锁第 2.1/2.3 步二次故障升格，W2a 与 W2b 均实测必红。
  - 退役 T17 后删去 W0308-P3/case.jn 陈旧 // exec: skip 并同步 regression_catalog.md E16 行；E23 ref_exec 接受且干净 544→548 (+4)、接受但未验证 225→221 (-4)、fail 5→0 (-5)，两档审计缺陷 0；台账 T17 已退役、D333 已修（均待独立验收）。
  - 新建本批次 docs/orchestrator/batches/B-20261201-s2-7-2-domain-end/fuzz_seeds.json 顺序领号 124262000（phase: IMPLEMENTING），未修改全局 docs/tests/fuzz_seeds.json。
  - 返工轮 R1 根本修复：在 JnGcHeapDomain 增设 inFlightTeardownFault 并在 Runtime 统一按故障对象同一性区分在途故障续抛与新二次故障，同步修复 drainDestroyQueue 保存/恢复外层 teardownFaulting 与 inFlightTeardownFault 防误清；E20 计数 153 -> 154（+1，新增 H01/H08/H09 与 nested_double_fault 锁），E18 保持 133/133（K7 16/16），E23 保持接受且干净 548 / 健全性 0/0 / 审计 0，TEMP(T17) 0 命中，T17/D333 待独立验收复核收尾。
  - gcRelease 的返工改动（进入时保存、退出时恢复外层的故障拆除状态）没有单独的测试锁：撤回后全部回归仍是绿的，故障名也不变，只是升格发生在哪一层不同。这是防御性收紧，建议处理 D332 时一起补锁。
  - 首轮告知项仍然有效：jenny run 现在拒绝一切未识别的 -- 开关；按 Q1 选 A，可恢复故障出口会在第 1 步析构仍在作用域里的句柄和局部变量。
  - 致命故障路径结束后可能仍有 gc 对象存活（探针 H21 有 2 个），这是规范允许的“不宣称全量清理”，不是泄漏判定出错。
  - 台账收尾：D333 总览状态改为“已验收”，状态轨迹追加“已验收（根本）”；T17 状态列追加“已验收（根本）”；本轮没有新登记台账条目。
<!-- ORCH:END:human_summary -->
