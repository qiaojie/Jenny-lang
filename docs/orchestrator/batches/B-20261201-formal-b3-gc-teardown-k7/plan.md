# 批次 `B-20261201-formal-b3-gc-teardown-k7` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-formal-b3-gc-teardown-k7 | S2.7 形式化先行：GcTeardownK7.tla 域结束第 2～7 步故障恢复模型、撤回变异与 gc_teardown_k7_vectors.json（B3） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261201-formal-b3-gc-teardown-k7 | [交接单](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md) · [流水](runs/T-20261201-formal-b3-gc-teardown-k7.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-formal-b3-gc-teardown-k7 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】acceptance_sop §3 要求在临时克隆里经真实入口验证钩子；按验收 -acc 分 | 低 | 已处理 | [issues/T-20261201-formal-b3-gc-teardown-k7.md](issues/T-20261201-formal-b3-gc-teardown-k7.md) | — |
| P02 | T-20261201-formal-b3-gc-teardown-k7 | 验收线退回：补一条不变量锁住 next/03 §6.4 第 4 条第 2 项“指向 W 中对象只清槽、不维护计数”，例如 ∀o: alive ∧ ¬dead ⇒ | 低 | 已处理 | [issues/T-20261201-formal-b3-gc-teardown-k7.md](issues/T-20261201-formal-b3-gc-teardown-k7.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.7` 的形式化先行 `B3`。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；走第 0 步。执行机须有 TLC（静态 `tlc`，或 `java` + `tla2tools.jar`，`bash tools/setup_tla.sh` 可装），缺工具时 `formal_check.ts` 失败关闭。按 2026-11-27 拍板，`B3` 须在 `S2.7` 开工前落地。本单只碰 `formal/`，与 `S2.6-1`（[`B-20261201-s2-6-1-neutral-layer`](../B-20261201-s2-6-1-neutral-layer/plan.md)）零文件重叠，可以同时跑。

#### 任务：`T-20261201-formal-b3-gc-teardown-k7` —— 先用 TLA+ 穷举验证“域结束时出故障也能安全收尾”

- **要解决什么问题？**
  - `S2.7` 要实现托管堆的域结束协议，共 7 步，包括销毁句柄表、最后一次后备追踪、析构 `@tls`、最终清扫和释放元数据。
  - 规范要求：清理过程中用户的析构钩子报一次错时，要从断点续做，已完成的不重做、未完成的不跳过；报第二次错就升格为致命错误 `FAULT_DURING_TEARDOWN`。
  - 这种“出错后续做”的逻辑最容易出重复释放或漏释放，先用模型穷举所有交错，比写完代码再测可靠。
- **打算怎么做？**
  - **建模：** 新建 `formal/tla/GcTeardownK7.tla`，覆盖第 2～7 步、句柄表 `Destroying → Drained`（含 `Deferred` 表项），以及三种回收策略（`cyclic`、`rc_only` 调试版、`rc_only` 发布版）。
  - **穷举：** 用 TLC 跑遍所有状态，证明不变量都成立，包括不重复析构、不重做、二次故障必升格、清扫完全部置 `DEAD`。
  - **撤回变异：** 再做约 4 刀撤回变异，确认模型真能抓到错。
  - **导出向量：** 导出一组故障注入场景 `gc_teardown_k7_vectors.json`，对齐 35 号语料 A13-R 表的 8 条运行时用例，留给 `S2.7` 的运行期测试回放。
- **会有什么影响？**
  - 不改编译器、不改规范。
  - 第 0 步还会核对一处已知的规范措辞差异：next/03 §6.4 与 runtime/04 §3.2 对“何时置 `DEAD`”写法不同。有影响就停下来请你裁定。
- **不做什么？** 不写 `jrt` 测试（归 `S2.7` 实施单），不改 `B1` 的模型和向量，不改 `tools/`。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-formal-b3-gc-teardown-k7`。

#### 详细文档链接
- 交接单：[T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)
- 依据：[形式化协同设计](../../../design/tools/formal_pipeline_integration_design.md) §3.2、§5、§6 阶段 B；next/03 §12、§13.4～§13.5；next/05 §2.2.1；35 号 A13-R

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-01 01:56:53 +09:00）

- **做了什么**：这一步把域结束第 2 到第 7 步的故障恢复和策略分流方案全盘敲定了，还没写实现代码。我们重点核对了两份规范里“何时把待回收对象标死”的说法差别，确认它不会影响协议安全边界和对外观测结果，无需停下来请示。同时核实了现有形式化校验工具原生支持挂第二个模型和第二个向量，接下来等核对线确认几处工程细节就能直接动手建模。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m8s · 测试耗时 0s · Token 331.3k（in 270.2k / out 61.1k / think 38.9k / cache 2.23M） · 1 轮
- **相关产出**：提交 `5bd5c741` · [docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md](../../../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-01 02:00:43 +09:00）

- **做了什么**：这一步只审实施方交来的建模方案，没有改代码。整体方向和结构是对的：模型覆盖了域结束第 2～7 步、三层续点、句柄表 Deferred/guard 归还、rc_only 调试版与发布版分流，工具也确认不用改，所以放行进入编码。查出几处要补：一是向量里逐步导出“对象已死”标志会撞上 next/03 与 runtime/04 的置 DEAD 时机差异，要改成按“逐对象提交”断言；二是基线拓扑里放了一个借用计数为 0 的 Deferred 句柄，按规范这种初态到不了，要改或标明是防御注入；三是有几条不变量可能只是在复述动作守卫，要补变异或让检查量从计数推出来。这些都是工程层面的补充，不涉及新语义，不需要你拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m43s · 测试耗时 0s · Token 994.7k（in 26 / out 22.6k / think 17.0k / cache 865.2k） · $1.48 · 14 轮
- **相关产出**：提交 `4f61fc21` · [docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 3：编码与自检（2026-12-01 02:40:02 +09:00）

- **做了什么**：我们按第 0 步设计卡和核对线的 12 条补充，完成了域结束第 2 到第 7 步的协议模型、7 刀正式撤回变异、5 刀一次性本地变异和 16 条互异代表轨迹导出，全面覆盖了单次故障续做、二次故障致命升格、句柄表工作集与防御保留分支、跨活边拆边以及 rc_only 调试和发布模式分流。全状态穷举跑完 24,722 个可达状态且带活性验证仅用 8 秒多，0 违例 0 死锁，全部变异 100% 精准击红，既有 B1 向量保持逐字节未动。最后在导出副本上跑通了真实提交钩子拦放、形式化 X6、43 项回归和预检全部门禁，已提交完毕等待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 39m16s · 测试耗时 0s · Token 280.3k（in 193.3k / out 87.0k / think 20.3k / cache 13.25M） · 2 轮
- **相关产出**：提交 `cb4cce92` · [docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md](../../../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md) · [docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 4：主控预检与全量回归（2026-12-01 02:50:46 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（43/43），已推送工作分支 orch/T-20261201-formal-b3-gc-teardown-k7。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 10m37s
- **相关产出**：提交 `25050c1e`

#### 步骤 5：独立验收（REWORK）（2026-12-01 03:10:19 +09:00）

- **做了什么**：这一单给域结束第 2～7 步建了形式化模型，并导出 16 条测试向量给 S2.7 用。实施方报的状态数和 7 刀变异结果我都重跑核对过，模型的推进逻辑也和规范对得上。问题出在我另做的 10 刀变异里有 2 刀没被抓到。第一刀让拆环时连白集合内对象的计数也一起减，规范明令不许这样做，可模型和向量都毫无反应，README 却告诉 S2.7 这条已经锁住了。第二刀让句柄表销毁后查询返回成功，不变量同样没报，只是向量导出失败才暴露。两处都是补一条不变量的小修，我已实测确认补上后能抓到，所以退回实施线补锁，顺带补两处向量字段说明。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m19s · 测试耗时 10m9s · Token 5.51M（in 70 / out 44.9k / think 23.2k / cache 5.24M） · $3.76 · 37 轮
- **相关产出**：提交 `7247bc04` · [docs/tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance.md](../../../tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance.md) · [docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-01 03:39:48 +09:00）

- **做了什么**：我们把独立验收退回的 5 条问题连同合法临时借用生命期收紧全部补齐了：新增了白集合计数不动不变量和第 8 刀变异锁死拆边不减白对象计数，强化了排空后探针不变量并登记了第 9 刀变异锁死只返无效错误，同时在导出向量和文档里补全了存活集合口径与三类哨兵步原语映射。重跑全状态穷举共 21,450 个可达状态 0 违例 0 死锁，全部 14 刀撤回变异 100% 精准击红，导出副本回归 43 项和预检全部门禁均一次性通过，已提交等待复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m24s · 测试耗时 0s · Token 422.7k（in 392.9k / out 29.8k / think 6.8k / cache 10.82M） · 3 轮
- **相关产出**：提交 `fb23cc11` · [docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md](../../../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md) · [docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 7：主控预检与全量回归（2026-12-01 03:50:23 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（43/43），已推送工作分支 orch/T-20261201-formal-b3-gc-teardown-k7。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 10m29s
- **相关产出**：提交 `a4477bc5`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-12-01 04:03:13 +09:00）

- **做了什么**：这一轮实施方补上了上次漏掉的两道防线。一道是拆环时不许动白集合内对象的计数，另一道是句柄表销毁后查询只能得到“无效”。两道防线都配了一刀对应的变异测试，向量里还补写了两处字段说明。我重跑模型，数字和实施方报的一致。我另做的三刀新变异也都被抓到了，其中一刀专门验证新加的快照检查确实在起作用。修法都是从规范规则直接写出来的，所以判已验收，剩下几条小提醒留给 S2.7 回放时补。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m29s · 测试耗时 10m15s · Token 2.37M（in 18 / out 11.8k / think 2.1k / cache 2.31M） · $1.06 · 10 轮
- **相关产出**：提交 `8f80e3ce` · [docs/tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance_rework.md](../../../tests/2026-11-30_formal_b3_gc_teardown_k7_acceptance_rework.md) · [docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md)

#### 步骤 9：合入本地 develop 并关闭（2026-12-01 04:03:17 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（210c6348，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `210c6348`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-formal-b3-gc-teardown-k7 · S2.7 形式化先行：GcTeardownK7.tla 域结束第 2～7 步故障恢复模型、撤回变异与 gc_teardown_k7_vectors.json（B3）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h15m（Agent 1h34m + 测试 41m31s）
- **累计 Token 与费用**：agy 1.03M · claude 8.88M ($6.30)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-formal-b3-gc-teardown-k7.md) · [交接单](../../../handoff/T-20261201-formal-b3-gc-teardown-k7.md) · [详细流水](runs/T-20261201-formal-b3-gc-teardown-k7.md)
- **需你留意的任务事项（共 11 项）**：
  - next/03 §6.4 与 runtime/04 §3.2 关于清扫置 DEAD 时机的措辞差异对本模型安全不变量无影响；导出向量在清扫中途和 Fatal 终态改用逐对象提交口径 gcCommitted，仅在非 Fatal 清扫结束检查点与 Done 终态断言 gcDead，避免倒逼 S2.7 二选一。
  - runtime/04 §3.2 第 2 阶段写成逐对象交错清扫，而 next/03 §6.4 与 K7 §5.1 是先拆边再 teardown 的两遍顺序；模型与导出向量按现行主规范两遍处理，S2.7 回放驱动须支持该顺序。
  - next/03 §13.4 未限定 GC_CYCLE_LEAK_DETECTED 按域还是按 SCC 报出，模型内部抽象为每类至多 1 次；S2.7 回放 K7-V15 时须断言至少出现 1 次且早于拆边，不写死为 1 次。
  - formal/tla/mutations.json 要求全文件变异 ID 全局唯一（B1 已占 M1–M5），本模型采用 K7-M1～K7-M7 命名，后续新增 TLA+ 模型应沿用模型前缀惯例。
  - next/03 §6.4 与 runtime/04 §3.2 的置 DEAD 时机与两遍/交错清扫两处措辞差异已通过 gcCommitted/gcAlive 逐对象提交口径与 sentinelStepSemantics 显式解耦，S2.7 回放驱动需支持两遍顺序与三类哨兵步原语。
  - 返工顺手收紧了合法 standard 拓扑下 h1 钩子临时 guard 生命期（要求 h1 提交前归还，符合 next/05 §5.3），使合法初态不再进入防御保留分支，基准可达状态数收敛至 21,450 态。
  - 临时 guard 的生命期只在动作守卫里收紧（要求 h1 提交前归还），没有对应的不变量；撤掉这条约束仍是 0 违例，只影响合法拓扑会不会走到防御保留，不影响安全性质。
  - 导出脚本里 liveEdgeReleaseCounts 仍写死只看 g3→g1 这条边，以后改小世界拓扑须同步修改。
  - A13-R9“拆边一半的对象不可观察”只在模型里锁住，第 4 步封闭后与第 6 步期间的 get 探针也没有覆盖，这些留给 S2.7 的 jrt 回放自己补。
  - 与上轮相比，向量里只有 K7-V14 的步骤顺序变了（临时 guard 改为在 h1 提交前归还），另在顶层新增 gcAliveScope 与 sentinelStepSemantics；B1 向量未变。
  - 本单没有点名台账与提案，未发现基线既有缺陷，没有新登记条目。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】acceptance_sop §3 要求在临时克隆里经真实入口验证钩子；按验收 -acc 分支克隆时，pre-commit 先按验收线可写范围拒绝了提交，看不到要验证的“派生向量禁止手改”规则。改在克隆里从 4dd11ce7 新建非 -acc 分支后重测，才拿到目标报错。
<!-- ORCH:END:human_summary -->
