# 批次 `B-20261201-jrt-profiler-a1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-jrt-profiler-a1 | JrtProfiler 切片 A1：jrt 旁路 T1/T2 抽象机计数账本（含 Vec 几何容量模型）、runOneInner 异常隔离边界、jenny run --profile 与 runtime/ E37 状态守卫 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261201-jrt-profiler-a1 | [交接单](../../../handoff/T-20261201-jrt-profiler-a1.md) · [流水](runs/T-20261201-jrt-profiler-a1.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-jrt-profiler-a1 | 验收线退回：compiler/tests/runtime/profiler_tests.ts 新增 heap Vec<i64>.clone()（或 heap S | 低 | 已处理 | [issues/T-20261201-jrt-profiler-a1.md](issues/T-20261201-jrt-profiler-a1.md) | — |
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

本批次一单，落地《标准库针对性轻量级测试与 `jrt` 抽象机计数分析器专项方案》（`v3` 定稿）三切片中的第 1 片 **`A1`**。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**，走第 0 步先核对实时代码行号与门禁编号。

- **推荐启动时机（避开主线撞车）：** 主线 `S2.6` 四单已全部合入（当前回归已用至 `E44`）；本批次与同样改 `jrt.ts` / `run.ts` 的主线 `S2.7-1`/`S2.7-2` 及内建清障 `Builtin-Prep` 错峰串行启动，顺延占用回归号 **`E45`**。

#### 任务：`T-20261201-jrt-profiler-a1` —— 给 `jrt` 装上零干扰的旁路操作计数器、`Vec` 容量模型与内存域二维评分（空间效率 + 内存局部性）

- **要解决什么问题？**
  - 标准库阶段需要记录每轮小模型代码的分配次数、克隆次数、动态借用检查次数等演化轨迹数据。
  - `jrt` 为了抓悬垂引用，`Vec.push` 故意每次都整块重新分配并扣 $O(N)$ 步数——直接拿原始计数会把所有正常 `push` 代码都误判成 $O(N^2)$，且看不出有没有写 `with_capacity`。
  - 同时，原始 `jrt` 里 `handle` 或指针跳转链式结构与连续数组步数几乎无差别，需要用**空间效率**与**内存局部性**二维打分把链式碎片/指针追逐与连续紧凑存储清晰拉开。
- **打算怎么做？**
  - **纯旁路双层账本（`profiler.ts`）：** 完全不碰 `jrt` 自身的安全检查和死循环预算；在旁路分存 `T1`（语义新建容器、显式 `.clone()`、聚合复制、借用守卫、边界检查与 `L1`～`L4` 四级访存拓扑计数）和 `T2`（用 `WeakMap` 模拟 `Vec` 几何扩容与抽象步数，并按 64 位规范 ABI 定额与 8 槽 64B 局部性窗口算出 `spaceEfficiency` 与 `localityScore`），开启 `jenny run --profile [--json]` 时输出，默认关闭时零行为差异。
  - **异常清栈与模块状态守卫：** 在每条测试进出点（含异常崩溃出口）强制复位分析器栈与局部性窗口，绝不污染下一条测试；同时把 `compiler/runtime/` 纳入 `E37` 模块级可变状态扫描，防止以后有人在运行时顶层偷放全局变量。
- **不做什么？** 本单完全不碰代码生成器 `gen.ts`（按被测模块函数帧剔除 `test` 体噪声和函数热点榜归下一片 `A2`；轻量测试运行器 `tools/std_test.ts` 归切片 `B`）。

#### 开跑

在与 `S2.7` 错峰的干净窗口推送基准后，运行 `node tools/orchestrator.ts run B-20261201-jrt-profiler-a1`。

#### 详细文档链接
- 交接单：[T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)
- 专项方案：[2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md](../../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §3、§6.1

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-02 19:30:45 +09:00）

- **做了什么**：已经把分析器第一阶段开工前的全部摸底和设计写进任务日志了。重点查了两个可能卡住的点：一是现有运行时目录干干净净，没有任何会串污染的全局可变状态；二是所有显式克隆调用和普通按值复制走的是完全分开的路径，不会混淆。同时把全套计数防线、异常清栈和回归号对齐成了 E45，没有需要负责人拍板的争议，只留了四条工程细节请核对线确认后就能直接写代码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m6s · 测试耗时 0s · Token 389.2k（in 347.0k / out 42.2k / think 27.7k / cache 5.18M） · 1 轮
- **相关产出**：提交 `c9ee272d` · [docs/log/tasks/T-20261201-jrt-profiler-a1.md](../../../log/tasks/T-20261201-jrt-profiler-a1.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-02 19:33:13 +09:00）

- **做了什么**：这一步只审实施方的设计方案，没有改任何代码。我对照当前代码核实了方案里列的插桩位置、测试出口和回归编号：行号都对得上，运行时目录现在确实没有全局可变状态（我实际跑了扫描，结果是 0 项），整体结构也没有另建一套平行状态表。所以判为“通过附说明”：实施方提的 4 个口径问题都已答复，其中建议把新文件 profiler.ts 加进导入方向守卫，因为那份守卫的文件清单是写死的，不加就扫不到它。另外补了几条要求：不许碰事件流和泄漏表、计步惩罚逻辑只保留一份、测试收尾只能结算一次、用户定的评分阈值不许私自放宽。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m24s · 测试耗时 0s · Token 1.18M（in 34 / out 13.5k / think 7.0k / cache 1.08M） · $1.18 · 20 轮
- **相关产出**：提交 `e33f0c4d` · [docs/handoff/T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)

#### 步骤 3：编码与自检（2026-12-02 20:24:03 +09:00）

- **做了什么**：已完成 JrtProfiler 切片 A1（功能提交 59a3fce7，落地日志与收口提交 5eceaeec），在 jrt 侧实现了零语义入侵的 T1/T2 抽象机旁路计数账本、Vec 旁路几何容量模型与二维内存域评分、runOneInner 全 13 出口异常清栈、jenny run --profile 开关以及 runtime/ 的 E37/E43 常驻守卫，完全未改动 gen.ts、arena_emit.ts、state_reset.ts 与语言规范。提交态实测：regress --full --with-cli 45/45 + E16x（2875 条×6 遍）全绿，E45 单测 12/12 通过且用户 Q5 二维评分阈值原样达标（Vec 0.9624/0.9846、heap 链表 0.2500/0.1255、handle 链表 0.1244/0.0855），impact_scan 7229 文件 0 差异，patch_census 零增量，关态 9 项 jrt 子集耗时 -0.55% user / -3.2% real，新种子 fuzz（339000000）0 缺陷，M1–M4 撤回变异 4/4 全红，preflight 全部通过，现移交 claude-acceptance 独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 50m49s · 测试耗时 0s · Token 1.01M（in 839.8k / out 168.5k / think 25.3k / cache 23.61M） · 2 轮
- **相关产出**：提交 `5eceaeec` · [docs/log/tasks/T-20261201-jrt-profiler-a1.md](../../../log/tasks/T-20261201-jrt-profiler-a1.md) · [docs/handoff/T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-02 20:24:05 +09:00）

- **做了什么**：最新基准 develop（ffd195a7）已无冲突并入任务分支（8512d4c1），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `8512d4c1`

#### 步骤 5：主控预检与全量回归（2026-12-02 20:28:29 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261201-jrt-profiler-a1。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m21s
- **相关产出**：提交 `8512d4c1`

#### 步骤 6：独立验收（REWORK）（2026-12-02 20:45:59 +09:00）

- **做了什么**：这一单给 jrt 加了一个默认关闭的旁路计数器：加 --profile 时统计分配、复制、检查次数和内存局部性，不加时行为完全不变。我把全部 2875 个语料单元开关两种模式各跑了一遍，共 19028 条结果全部一致；不带 --profile 的命令行输出和基线逐字符相同；门禁和 fuzz 也全绿。退回的原因只有一个：有两处“防止重复计数”的逻辑删掉后，常驻测试照样全绿，以后有人改坏了也发现不了。实施线补两条精确断言就能收尾，不需要改实现。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m11s · 测试耗时 5m15s · Token 7.87M（in 100 / out 50.5k / think 13.7k / cache 7.60M） · $4.28 · 52 轮
- **相关产出**：提交 `071810c7` · [docs/tests/2026-12-02_jrt_profiler_a1_acceptance.md](../../../tests/2026-12-02_jrt_profiler_a1_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts) · [docs/handoff/T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-02 20:58:39 +09:00）

- **做了什么**：已按验收线退回的 3 项返工清单补齐 E45 常驻单测防重计锁断言（补测提交 f20ea9ae，返工日志与汇总提交 e51bfc5d），未改动任何编译器或运行时实现代码。新增了堆装箱动态数组克隆不双计和嵌套结构体按值复制精确计数两组用例，并收紧了原有聚合复制断言；在导出副本上实测撤回 A2 与 A5 两处防重计守卫时 E45 均精准变红，且 45 项回归、目录覆盖校验和 preflight 全部通过，现重新移交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m36s · 测试耗时 0s · Token 108.0k（in 91.0k / out 17.0k / think 6.8k / cache 5.09M） · 3 轮
- **相关产出**：提交 `e51bfc5d` · [docs/log/tasks/T-20261201-jrt-profiler-a1.md](../../../log/tasks/T-20261201-jrt-profiler-a1.md) · [docs/handoff/T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)

#### 步骤 8：主控预检与全量回归（2026-12-02 21:03:54 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（45/45），已推送工作分支 orch/T-20261201-jrt-profiler-a1。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m9s
- **相关产出**：提交 `983406a2`

#### 步骤 9：验收前合并基准并解冲突（1 个文件）（2026-12-02 21:05:12 +09:00）

- **做了什么**：验收前要先把最新的 develop 合进本单分支，只有回归清单文档一处冲突：双方都在同几行表格里补了说明或实测记录。我把两边的内容都留下了：本单新加的说明（守卫扩展到 runtime 目录、新增 E45 分析器单测）保留，develop 新登记的 Wave 2 出口实测记录也保留，按时间顺序排好。develop 这次合进来的全是文档和台账，没有代码改动。合并后清单核对、四个真值源检查、两道守卫和分析器单测（14/14）都通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m15s · 测试耗时 0s · Token 2.40M（in 20 / out 5.5k / think 1.2k / cache 2.37M） · $0.82 · 11 轮
- **相关产出**：提交 `0d9b2b10`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-02 21:19:18 +09:00）

- **做了什么**：上一轮退回，是因为有两处“防止重复计数”的逻辑删掉后测试照样全绿。这轮实施线只补了测试、没改实现，我把这两处逻辑重新删掉试了一遍，现在测试都会立刻报错，说明锁住了。全量回归 45 项、新种子模糊测试、全语料开关对照和命令行逐字符对照也都通过，所以这单验收通过。还有几条要留意的事，不影响合入：同一次运行里一条测试超时会把共享的计步预算用完，后面的测试也会跟着超时，后续做测试工具时要考虑。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m7s · 测试耗时 11m57s · Token 1.90M（in 14 / out 9.4k / think 657 / cache 1.86M） · $0.80 · 8 轮
- **相关产出**：提交 `35e494ec` · [docs/tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md](../../../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md) · [docs/handoff/T-20261201-jrt-profiler-a1.md](../../../handoff/T-20261201-jrt-profiler-a1.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-02 21:19:20 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9d8ca16d，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9d8ca16d`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-jrt-profiler-a1 · JrtProfiler 切片 A1：jrt 旁路 T1/T2 抽象机计数账本（含 Vec 几何容量模型）、runOneInner 异常隔离边界、jenny run --profile 与 runtime/ E37 状态守卫

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h57m（Agent 1h30m + 测试 26m42s）
- **累计 Token 与费用**：agy 1.51M · claude 13.35M ($7.07)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-jrt-profiler-a1.md) · [交接单](../../../handoff/T-20261201-jrt-profiler-a1.md) · [详细流水](runs/T-20261201-jrt-profiler-a1.md)
- **需你留意的任务事项（共 8 项）**：
  - 交接单 §5 第 2 条括号中笔误写作“新增 E44”，按第 0 步核对裁断及当前 HEAD 实测统一登记为 E45，并已同步更新 regress.ts、regression_catalog.md 与 MEMORY.md §5。
  - 按第 0 步核对补充第 4 条，将新建 compiler/runtime/profiler.ts 纳入 E43 lower_import_guard.ts（RT_ISOLATED_FILES、collectManagedFiles 与 1 条 --self-test 反例），由常驻门禁锁死 FC-PROF-7 零 src/ 导入防线。
  - 实施阶段新种子 fuzz 已按本批次号段 [339000000, 339001000) 分配 339000000 并登记于 docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json（未修改全局 docs/tests/fuzz_seeds.json），验收轮请从 339000001 顺延。
  - 这次合进来的 develop 改动只有文档、台账、提案状态和 fuzz 种子登记，没有改 compiler/，所以合并不影响本单代码。
  - 同一次 jenny run 里所有测试共享一个计步预算（基线既有设计），一条超时会让后面需要计步的测试全部超时；切片 B 做测试工具时需要另行决定是否给每条测试单独预算。
  - 触发宿主栈溢出的测试，累计步数会随 JIT 栈深浮动 1 层（基线同样如此），它们的 profile 步数不保证逐字段确定。
  - aggCopyInstances 的口径已由 E45 用例 4e 锁定：外层按值复制计 1 次，子槽数计全部层级；以后要改口径时，需要同步改这条测试。
  - 本单没有点名台账或落地提案，不需要做状态收尾，也没有新登记的台账。
<!-- ORCH:END:human_summary -->
