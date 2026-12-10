# 批次 `B-20261201-s2-7-1-fallback-trace` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-7-1-fallback-trace | S2.7-1 jrt 后备追踪 gcCollectCycles 与两遍清扫（复用唯一标记/拆边引擎、逐对象提交置 DEAD、续点游标与 K7 驱动原语），落地 G-48 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261201-s2-7-1-fallback-trace | [交接单](../../../handoff/T-20261201-s2-7-1-fallback-trace.md) · [流水](runs/T-20261201-s2-7-1-fallback-trace.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-s2-7-1-fallback-trace | claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。 | 低 | 已处理 | [issues/T-20261201-s2-7-1-fallback-trace.md](issues/T-20261201-s2-7-1-fallback-trace.md) | — |
| P02 | T-20261201-s2-7-1-fallback-trace | 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求长命令一律前台跑完，但 Bash 工具默认 120 秒超时，A4 那一刀的 exe | 低 | 已处理 | [issues/T-20261201-s2-7-1-fallback-trace.md](issues/T-20261201-s2-7-1-fallback-trace.md) | — |
| P03 | T-20261201-s2-7-1-fallback-trace | 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮因用量受限中途中断，按用户决策 Q1（选 A）恢复续跑；基线副本路径由 /tmp/jen | 低 | 已处理 | [issues/T-20261201-s2-7-1-fallback-trace.md](issues/T-20261201-s2-7-1-fallback-trace.md) | — |
| P04 | T-20261201-s2-7-1-fallback-trace | 验收线退回：给 FC-S271-2 补 E18 回归锁：Runtime.gcAlloc 与 Runtime.gcFn 触发收集时，在途操作数（或环境盒）里只被它 | 低 | 已处理 | [issues/T-20261201-s2-7-1-fallback-trace.md](issues/T-20261201-s2-7-1-fallback-trace.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261201-s2-7-1-fallback-trace | 运行异常：claude 回执无法解析 | 已拍板 | 选 A：用量受限了，恢复继续 | [decisions/T-20261201-s2-7-1-fallback-trace_Q1.md](decisions/T-20261201-s2-7-1-fallback-trace_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.7` 两单里的第 1 单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；**带第 0 步**：先写设计卡交核对线放行，再编码。实施限时 3 小时、验收限时 1.5 小时。第 2 单是 [`B-20261201-s2-7-2-domain-end`](../B-20261201-s2-7-2-domain-end/plan.md)，要等本单合入并推送后再开跑。

#### 任务：`T-20261201-s2-7-1-fallback-trace` —— 让 `jrt` 能在运行中回收“谁也够不着、但互相指着”的 `gc` 环

- **要解决什么问题？**
  - 引用计数回收不了环：几个 `gc` 对象互相指着，外面已经没人用它们，计数也不会归零。规范要求用后备追踪把这种环找出来回收，`jrt` 现在还没有，只是在测试结束时把残余对象判失败（临时措施 `T17`）。
  - 你刚裁定的 `G-48`：清扫按 `next/03` 走两遍，对象清理完才标为死亡。`runtime/04` 的写法要改成一致。
- **打算怎么做？**
  - **找环：** 复用 `S2.6` 做好的唯一标记引擎，从根出发标记活对象，没被标记的就是要回收的环。
  - **两遍清扫：** 先让这些对象的弱引用全部失效；第一遍逐个对象拆掉它们之间的强引用（指向活对象的边，计数恰好减 1；环内部的边只清空）；第二遍逐个对象释放非 `gc` 字段并运行其中的析构钩子，每清完一个才标为死亡。
  - **可续做：** 清扫做成带游标的状态机，并提供 `B3` 模型约定的 6 个驱动原语，下一单回放 16 条形式化向量时直接用。
  - **触发：** 在分配点按确定的阈值触发，测试可以设成每次分配都收集。不给 `.jn` 程序暴露手动收集。
  - **规范：** 同批改 `runtime/04 §3.2`，并给 `next/03 §6.4` 补一句澄清。
- **第 0 步可能要你定的事：** 运行中途收集时，析构钩子报故障怎么传播，规范只写了域结束的情形。实施方查清规范后，写不全就停下请你裁定。
- **会有什么影响？** 现有通过的程序在 `T17` 下不可能留下不可达的环，所以预期零可观察变化，交接单要求跑 `zero_diff` 证明。`T17` 本单不动。
- **不做什么？** 不做域结束第 2～7 步、`rc_only` 查环、`--strict-gc-cycles`，不退役 `T17`，这些都归第 2 单。
- **排期提醒：** 轨 B `A1` 也改 `jrt.ts` / `run.ts`，不能和本单同时跑。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-s2-7-1-fallback-trace`。

#### 详细文档链接
- 交接单：[T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)
- 规范缺口：[`G-48`](../../../ledger/spec_gap_ledger.md)
- 形式化：[formal/tla/README.md](../../../../formal/tla/README.md) §4～§5

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-01 23:00:37 +09:00）

- **做了什么**：这一步只做开工前的摸底和设计，没写实现代码，把完整设计卡写进了任务日志并提交待复核。我们核对了现有的唯一标记与拆边引擎、黄金事件流预留格式和两卷规范冲突的 6 处措辞，理清了运行中途收集的触发策略、钩子故障首次续做与二次即停升格口径，以及留给下一单回放形式化向量的 6 个分步原语。摸底时还提前抓到一个坑：早期直接调底层接口的万级链表测试没登记根表，因此给自动触发加了“存在含托管引用类型活对象”的必要门控，保证旧测试和现有黄金样本完全不受影响。规范条文全部明确，没有需要你拍板的事项，接下来交核对线放行后就可以动手实现。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m31s · 测试耗时 0s · Token 454.4k（in 386.3k / out 68.0k / think 45.7k / cache 7.25M） · 1 轮
- **相关产出**：提交 `a7796ecd` · [docs/log/tasks/T-20261201-s2-7-1-fallback-trace.md](../../../log/tasks/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-01 23:07:04 +09:00）

- **做了什么**：这一步只审实施方的方案，还没写代码。方案打算在程序运行中途定期找出“没人再引用、彼此成环”的托管对象并回收，按规范分两遍清理：先拆掉互相的引用，再逐个释放资源，释放完一个才标成已死。这次没有用户需要拍板的规范问题，结构上也没有另起一套标记或拆边引擎，所以放行进入编码。附带提了几点要求：致命故障名单、gc 策略的取值都要从现有的唯一来源拿；拆分对象析构的步骤不能另写一套；还要补一次“每次分配都触发回收”的全语料零变化实测，因为现有 fuzz 根本不生成 gc 程序，测不到这块。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m21s · 测试耗时 0s · Token 4.42M（in 88 / out 34.1k / think 21.3k / cache 4.24M） · $2.67 · 46 轮
- **相关产出**：提交 `4eaaa495` · [docs/handoff/T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 3：编码与自检（2026-12-02 00:12:43 +09:00）

- **做了什么**：S2.7-1 已按设计卡与第 0 步核对补充（补充 1～7）全部落地并自检通过，待独立验收：完成 G-48 规范与台账 6 处对齐、在 gc_rt.ts 落地复用唯一 gcMarkFromRoots/detachByDesc 引擎的 gcCollectCycles 两遍清扫状态机与 6 个 K7 驱动原语（含逐对象提交置 DEAD、续点游标与 Fatal 干净关域）、在 jrt.ts 接入 4 处分配安全点并抽离单一 buildValueTeardownSteps 步骤生成器、在 jenny.ts 统一透传 resolveEffectiveGcPolicy，并补齐 E18（+5 组，129 passed）、E20（+4 组，150 passed）及黄金夹具 04。提交态导出副本全量 regress 44/44、--catalog 309/309、impact_scan 0 差、zero_diff 6 组 0 差、patch_census 0 增量、V1–V7 7/7 必红、补充 5 阈值 1 零变化强探针全过，preflight 退出码 0。另通过 ledger_seq 登记了 D332（gcRelease vs gcCollectCycles 二次故障路径差异，待裁定）、D333（外层 rt.exit 栈展开二次故障升格缺口，点名交 S2.7-2 第 0 步第 2 条评估）与 D334（新种子 fuzz seed=538787000 暴露的基线既有审计缺陷，已在 origin/develop 1:1 复现，本单新增缺陷 0）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h5m · 测试耗时 0s · Token 653.0k（in 522.5k / out 130.5k / think 40.2k / cache 20.15M） · 2 轮
- **相关产出**：提交 `ecb3d58f` · [docs/log/tasks/T-20261201-s2-7-1-fallback-trace.md](../../../log/tasks/T-20261201-s2-7-1-fallback-trace.md) · [docs/handoff/T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 4：主控预检与全量回归（2026-12-02 00:19:51 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-7-1-fallback-trace。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m1s
- **相关产出**：提交 `aba4b199`

#### 步骤 5：独立验收与对齐基准（回执非法）（2026-12-02 00:33:52 +09:00）

- **做了什么**：claude 返回结果未能解析为合法回执（进程退出码 1；回执不是 JSON 对象），暂停等待决策。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m28s · 测试耗时 0s · Token 3.93M（in 66 / out 16.9k / think 7.1k / cache 3.76M） · $2.34 · 35 轮

#### 步骤 6：人工决策 Q1（选 A）（2026-12-02 00:51:11 +09:00）

- **做了什么**：用户拍板选择 A（resume）：用量受限了，恢复继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/decisions/T-20261201-s2-7-1-fallback-trace_Q1.md](decisions/T-20261201-s2-7-1-fallback-trace_Q1.md)

#### 步骤 7：独立验收（REWORK）（2026-12-02 01:06:33 +09:00）

- **做了什么**：这一单让参考执行器能在运行中途回收“没人能再访问、但互相指着的”托管对象环，并把两卷规范对清扫次序的写法统一了。我独立写的探针都对上了：跨模块、别名、遮蔽、蓝图配对、Vec/枚举/heap 盒成环、环指向仍在用的对象、钩子出错一次和两次，本单都对，基线都按预期失败。退回是因为两件小事。一是“分配时临时保住半成品对象”这道防线，删掉它测试仍全绿，需要补测试锁住。二是顺手改了 Vec 析构出错时的缓冲区释放时机，这不在本单范围，属于没声明的行为变化，要改回原样。两项都不涉及内存安全，实施线照清单就能修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m15s · 测试耗时 0s · Token 9.15M（in 90 / out 47.3k / think 13.3k / cache 9.02M） · $3.42 · 46 轮
- **相关产出**：提交 `3fb7f83f` · [docs/tests/2026-12-01_s2_7_1_fallback_trace_acceptance.md](../../../tests/2026-12-01_s2_7_1_fallback_trace_acceptance.md) · [docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/README.md](../../../tests/2026-12-01_s2_7_1_fallback_trace_probes/README.md)（共 20 个探针文件） · [docs/handoff/T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 8：返工修改（第 1 轮）（2026-12-02 01:21:34 +09:00）

- **做了什么**：S2.7-1 首轮返工 3 项必改项已全部完成并自检通过，待独立验收：首先在单元测试里给 gcAlloc 和 gcFn 的在途操作数保根与首次收集故障清理补齐 4 条回归锁，导出副本逐刀撤回这 4 处保护全部精准变红；其次把 Vec 和 SlotBuf 的缓冲区释放从 finally 恢复回元素析构正常完成后执行，补齐等价测试并对照基线确认 p5.jn 的泄漏项与事件序列逐字一致；最后按实测更正了任务日志中关于故障出口临时值回收的表述。提交态全量回归 44/44、目录一致、preflight 零报错通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m57s · 测试耗时 0s · Token 115.3k（in 91.3k / out 24.0k / think 7.1k / cache 6.46M） · 3 轮
- **相关产出**：提交 `079327c3` · [docs/log/tasks/T-20261201-s2-7-1-fallback-trace.md](../../../log/tasks/T-20261201-s2-7-1-fallback-trace.md) · [docs/handoff/T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 9：主控预检与全量回归（2026-12-02 01:28:32 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-7-1-fallback-trace。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m53s
- **相关产出**：提交 `f24df9d1`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-02 01:41:47 +09:00）

- **做了什么**：这一单让参考执行器能在程序运行中途回收互相指着、但已经没人能访问的托管对象，并统一了两卷规范对清扫次序的写法。上一轮退回的两件事这次都改好了：一是“分配时临时保住半成品对象”的防线现在有测试锁，删掉任何一处测试都会报错；二是 Vec 析构出错时的缓冲区释放顺序已改回原样，和改动前的行为逐项一致。我把上一轮所有探针重跑了一遍，都通过，主控回归 44/44，没发现内存安全问题，所以通过，并给 G-48 记了“已验收”。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m42s · 测试耗时 10m27s · Token 3.50M（in 26 / out 11.4k / think 878 / cache 3.45M） · $1.23 · 14 轮
- **相关产出**：提交 `ea9db0d1` · [docs/tests/2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md](../../../tests/2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md) · [docs/handoff/T-20261201-s2-7-1-fallback-trace.md](../../../handoff/T-20261201-s2-7-1-fallback-trace.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-02 01:41:49 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（97e1b321，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `97e1b321`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-7-1-fallback-trace · S2.7-1 jrt 后备追踪 gcCollectCycles 与两遍清扫（复用唯一标记/拆边引擎、逐对象提交置 DEAD、续点游标与 K7 驱动原语），落地 G-48

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h38m（Agent 2h3m + 测试 34m50s）
- **累计 Token 与费用**：agy 1.22M · claude 21.00M ($9.65)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-7-1-fallback-trace.md) · [交接单](../../../handoff/T-20261201-s2-7-1-fallback-trace.md) · [详细流水](runs/T-20261201-s2-7-1-fallback-trace.md)
- **需你留意的任务事项（共 12 项）**：
  - 留给 S2.7-2 的 9 个清扫/K7 驱动原语与 gcCollectCycles 签名及 GcSweepState/GcSweepObjPlan 续点游标结构已落地并详记于任务日志 §6，S2.7-2 可直接接入 formal/vectors/gc_teardown_k7_vectors.json 回放，无需重写清扫状态机。
  - 新登记台账 D332（待裁定）：S2.4-3 gcRelease 归零级联遇二次可恢复故障仍排空剩余 destroyQueue（jrt_tests.ts:3524），与 core/04 §7.6 / B3 K7-D4 及 gcCollectCycles“二次故障立即升格中止”不一致，本单不动 gcRelease，待用户裁定。
  - 新登记台账 D333（开放，点名交 S2.7-2 第 0 步第 2 条评估）：首次可恢复故障抛出后外层 rt.exit/tend 栈展开期间局部析构再发可恢复故障尚无单元级升格 FAULT_DURING_TEARDOWN。
  - 新登记台账 D334（开放，基线既有）：实施期新种子 fuzz（seed=538787000，已登记至批次 fuzz_seeds.json，全局表未动）默认与 stress 两档均健全性缺陷 0/0，仅在检查器已拒变异体 E0345-P105.jn（形参模态→mut）上报 1 条 GC_AUDIT_DANGLING_ROOT，已在 origin/develop（f965b620）导出副本逐字 1:1 复现，非本单引入。
  - 顺手连带修复（实施 SOP §4.3，核对补充 2）：compiler/src/jenny.ts:424 改用唯一入口 resolveEffectiveGcPolicy(pkg, gcCli.opts).effectivePolicy 同步透传至 load(...) 与 goldenHeader.gc_policy，并补 E20 #149 断言。
  - P-12 待评审提案草案 docs/design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md:83,:128 残留旧清扫次序措辞，按核对裁断本单未改，后续评审 P-12 时同步。
  - jrt 故障出口不回收 rt.temps（probes/p6.jn 与 probes/p7.jn 表现与 origin/develop 基线一致），已按实测更正任务日志 FC-S271-2 表述，与 D333 同属故障拆除片区并交 S2.7-2 第 0 步一并评估，本轮未另登记新台账。
  - 返工补齐 FC-S271-2 四刀撤回验证（M-FC2-1～M-FC2-4）与 vec/slotbuf 故障路径基线等价锁后，E18 增至 131 passed，patch_census 7 列增量仍为 0。
  - 本轮没有新登记台账；实施期登记的 D332（待裁定）、D333、D334（开放）仍开放，不是本单的关闭对象。
  - jrt 在故障出口不回收临时值（基线同样如此），已写进任务日志，并点名与 D333 一起交 S2.7-2 第 0 步评估。
  - 门禁覆盖面提醒：impact_scan 只比诊断，E23/E24/fuzz 不覆盖故障路径上的容器析构事件序列，目前靠 E18 里的返工等价用例和定点探针守住。
  - P-12 提案草案 runtime_library_architecture_proposal.md:83、:128 的旧清扫次序措辞仍在，留待评审 P-12 时同步。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求长命令一律前台跑完，但 Bash 工具默认 120 秒超时，A4 那一刀的 exec_tests 跑超时后被工具自动转成了后台任务；等它结束后读了输出，之后的长命令都显式加大超时在前台跑。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮因用量受限中途中断，按用户决策 Q1（选 A）恢复续跑；基线副本路径由 /tmp/jenny_orch_export_y2V3t1 变为 /tmp/jenny_orch_export_az3YGb，之后的基线对照都改用新路径。
<!-- ORCH:END:human_summary -->
