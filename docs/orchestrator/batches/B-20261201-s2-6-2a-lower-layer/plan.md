# 批次 `B-20261201-s2-6-2a-lower-layer` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-6-2a-lower-layer | S2.6-2a 共用降级层 backend/lower/（gc_typeinfo / gc_roots / gc_guards、守卫点位审计报告）与单测 E44 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261201-s2-6-2a-lower-layer | [交接单](../../../handoff/T-20261201-s2-6-2a-lower-layer.md) · [流水](runs/T-20261201-s2-6-2a-lower-layer.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-s2-6-2a-lower-layer | 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §5 第 6 条要求“patch_census 中 T 的增量与临时措施对应”，但  | 低 | 已处理 | [issues/T-20261201-s2-6-2a-lower-layer.md](issues/T-20261201-s2-6-2a-lower-layer.md) | — |
| P02 | T-20261201-s2-6-2a-lower-layer | 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控事实块里的 fuzz 和 regress 覆盖不到还没有消费方的 lower/ 产物，验 | 低 | 已处理 | [issues/T-20261201-s2-6-2a-lower-layer.md](issues/T-20261201-s2-6-2a-lower-layer.md) | — |
| P03 | T-20261201-s2-6-2a-lower-layer | S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low：S2.6-2a 新建的 backend | 低 | 已处理 | [issues/T-20261201-s2-6-2a-lower-layer.md](issues/T-20261201-s2-6-2a-lower-layer.md) | — |
| P04 | T-20261201-s2-6-2a-lower-layer | 验收线退回（验收线判定可自动返工（test_gap，非同根因）：经五维探针核对，F1～F4 的实现产物都正确；剩下的是 3 处新功能缺测试锁（变异 B5/B7/ | 低 | 已处理 | [issues/T-20261201-s2-6-2a-lower-layer.md](issues/T-20261201-s2-6-2a-lower-layer.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261201-s2-6-2a-lower-layer | 规范裁定：S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low | 已拍板 | 选 A：按推荐 | [decisions/T-20261201-s2-6-2a-lower-layer_Q1.md](decisions/T-20261201-s2-6-2a-lower-layer_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次一单，是 Wave 2 `S2.6` 四单里的第 2 单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；不走第 0 步，结构设计卡已经验收。拆单是：`S2.6-1`（已合入）→ 本单与 `S2.6-2b`（[`B-20261201-s2-6-2b-jrt-audit`](../B-20261201-s2-6-2b-jrt-audit/plan.md)）并行 → `S2.6-3`。两单零文件重叠，可以同时跑；本机只有 2 核、3 GB 内存，同时跑会变慢，内存吃紧时建议先跑本单。

#### 任务：`T-20261201-s2-6-2a-lower-layer` —— 把“GC 怎么降级”的分析集中写到一个后端中立的地方

- **要解决什么问题？**
  - 运行时要知道每个函数有哪些 `gc` 引用必须当作根、每种类型里哪些字段指向 `gc` 对象，才能做后备追踪和审计。
  - 这些分析现在零散地写在 JS 后端 `gen.ts` 里，有些还没有。以后 C99 后端也要同一份结论，不能各写一套。
- **打算怎么做？**
  - **新建 `backend/lower/` 四个文件：** 统一入口；每种类型的追踪 / 拆边描述符（14 种形状）；每个函数的影子帧槽位计划（具名变量、借用形参、跨分配点的无名临时、返回中的值）；隐式守卫点位分析与审计报告。
  - **把 `gen.ts` 里 11 个守卫分析函数原样迁过去**，改成纯函数。`gen.ts` 暂时还用旧的那份，到 `S2.6-3` 才切换并删掉旧的。这段时间有两份逻辑，按铁律 5 登记成临时措施（预计 `T18`），随 `S2.6-3` 退役。
  - **新单测 `gc_lower_tests.ts`**，覆盖设计卡 20 格矩阵里计划层能断言的 19 格、全部失败关闭防线和守卫报告，接入回归 `E44`（回归从 43 项变 44 项）。
- **会有什么影响？**
  - 没有任何代码消费这些新模块，程序行为和诊断零变化（`impact_scan` 须为 0）。
  - 描述符的形状是和 `S2.6-2b` 共用的契约，谁也不能单方面改，改就停下问你。
- **不做什么？** 不改 `gen.ts` / `run.ts` 的代码（只加 `TEMP` 注释），不改运行时，不实现 `async` 帧、`@tls`、`FiberLocal` 这些 `v0.2` 范围外的宿主（只做失败关闭）。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-s2-6-2a-lower-layer`。

#### 详细文档链接
- 交接单：[T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)
- 结构设计卡：[s2_6_lower_layer_design.md](../../../plan/archive/s2_6_lower_layer_design.md) §3.1～§3.3、§4.5、§7.1、§7.2

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-12-01 11:09:23 +09:00）

- **做了什么**：我们按设计卡落地了后端中立的共用 GC 降级层，把类型追踪描述符、函数影子帧和跨安全点临时根布局，以及隐式守卫点位分析和调试审计报告全部收口到同一份实现里，将来 JS 和 C99 后端直接复用这一套就行。原来的代码生成器暂未改动任何逻辑，只在被迁出的 11 个旧分析函数上方加了过渡标记 T18，等下一步对接时再统一清理；同时新增了 24 项专项单测接入回归，全量回归总项数升至 44 项。在干净导出副本上，全量 44 项回归、6 刀刻意撤回变异、6777 个文件的零影响面比对和提交前预检都一次性全绿通过，已转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 31m44s · 测试耗时 0s · Token 625.8k（in 490.6k / out 135.1k / think 36.4k / cache 19.52M） · 1 轮
- **相关产出**：提交 `7b0b4cc4` · [docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md](../../../log/tasks/T-20261201-s2-6-2a-lower-layer.md) · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 2：主控预检与全量回归（2026-12-01 11:16:28 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-2a-lower-layer。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m
- **相关产出**：提交 `3a35a792`

#### 步骤 3：独立验收（NEED_HUMAN）（2026-12-01 11:41:05 +09:00）

- **做了什么**：这一单新建了 GC 共用降级层（lower/），给以后的 JS 和 C 后端算影子根和守卫点位。回归、影响面、模糊测试全绿，类型描述符契约逐字一致，迁过去的 11 个函数判定一致。我把它产出的守卫点位和现行代码生成器实际插的守卫逐处对过，S2.5 语料没有漏报。问题是：trait 里带默认实现的方法体完全没被降级，没有影子帧计划，守卫报告也漏了点位；现在还没有后端用它，所以不影响运行，但下一单接入后，这些方法里的运行期守卫会悄悄消失。生成器是按每个 impl 各发一份默认方法，而设计卡只能按语法节点挂计划，没有规定这种情况怎么表示，所以请你先定修法（推荐方案 A：追加按 impl 展开的计划字段）。另外两处小问题（容器里带 drop 钩子的析构点没识别；4 类守卫的能力集合缺测试锁）修法清楚，可以同轮修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m21s · 测试耗时 10m9s · Token 13.97M（in 158 / out 70.0k / think 23.7k / cache 13.64M） · $6.23 · 82 轮
- **相关产出**：提交 `94077717` · [docs/tests/2026-12-01_s2_6_2a_lower_layer_acceptance.md](../../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_probes/README.md)（共 9 个探针文件） · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-12-01 11:43:57 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261201-s2-6-2a-lower-layer/decisions/T-20261201-s2-6-2a-lower-layer_Q1.md](decisions/T-20261201-s2-6-2a-lower-layer_Q1.md)

#### 步骤 5：返工修改（第 1 轮）（2026-12-01 12:11:09 +09:00）

- **做了什么**：S2.6-2a 返工完成，已按人工决策 Q1=A 修复全部验收发现 F1～F4 并自检全绿。核心改动（提交 9a8d8466，文档收口 05d2e6e1）：(1) F1（Q1=A）按每个 impl 展开未覆写的 Trait 默认方法体（对齐 gen.ts emitImplBody），在 LoweredGcProgram 追加只读字段 defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx，GcGuardSiteInfo 增加 ownerImpl，GcGuardSiteIndex 增加 byDefaultMethod，buildLowerGcInput 二遍登记 viaDefault，并支持 Self 与泛型 trait 实参替换及多 impl 闭包隔离；(2) F2 让 gc_roots.ts hasTransitiveUserDrop 对齐 ownership_checker.ts containsUserDrop，递归检查类型实参、代入泛型字段并补齐 handle(own)，覆盖 Vec<Res>/SlotBuf<Res>/W<Res>/W<W<Res>>/OptWrap<Res> 析构安全点；(3) F3 在 E44 中对全部 8 类守卫点位（含 closure_capture 只读与 mut 对照）逐一精确断言 capabilities；(4) F4 将 call_arg 位置对齐 arg.value.span、拆分 impl 关联常量至 implConstNames 并补全 buildLowerGcInput 前置条件文档。干净导出副本实测 regress 44/44（E44 26/26、E43 22 文件 0 违规 29/29、E40 62 文件 0 绕过、E37 15/15）、--catalog 309/309、8 刀返工撤回变异（A5/A15/A18/A19/A20/M-F1/M-F2/M-F4）全红、preflight 8/8 通过（impact_scan 6777 文件 0 差异）。状态为自检通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 27m8s · 测试耗时 0s · Token 433.2k（in 347.1k / out 86.1k / think 18.7k / cache 13.24M） · 2 轮
- **相关产出**：提交 `05d2e6e1` · [docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md](../../../log/tasks/T-20261201-s2-6-2a-lower-layer.md) · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 6：主控预检与全量回归（2026-12-01 12:18:12 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-2a-lower-layer。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m57s
- **相关产出**：提交 `74defb56`

#### 步骤 7：独立返工复核（REWORK）（2026-12-01 12:35:04 +09:00）

- **做了什么**：这轮返工把 trait 默认方法按每个 impl 分别降级了，其余三处小问题也修了。我用多 impl、泛型 trait、跨包导入、同名 trait、蓝图配对这些写法逐一去比，产出的守卫和代码生成器实际插的守卫完全一致，所以实现本身是对的。问题在测试锁：我故意把“闭包环境按 impl 隔离”“默认方法里的守卫根槽”“调用默认方法时的读写模式”这三处改坏，新加的单测照样全绿。等下一单接入后，前两处一旦退化就会变成漏追踪、漏根。另外，通用计划表里还偷偷放了第一个 impl 的闭包计划当占位，后续单查错表时不会报错，只会悄悄拿错计划。所以退回补测试并删掉这个占位（或者写清楚它只是占位），实现代码基本不用动。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m18s · 测试耗时 10m28s · Token 7.57M（in 46 / out 33.4k / think 8.3k / cache 7.44M） · $2.90 · 25 轮
- **相关产出**：提交 `b7cfbce9` · [docs/tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md](../../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/README.md)（共 8 个探针文件） · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 8：返工修改（第 2 轮）（2026-12-01 12:48:38 +09:00）

- **做了什么**：S2.6-2a 返工第 2 轮已完成并自检全绿。本轮按返工复核清单逐项处理了 5 个点：一是彻底删除了默认方法内闭包写入顶层 fnPlans 与 closureEnvTypeIdx 的首个 impl 占位条目，防止后续 S2.6-3 误查通用表静默拿到错误 impl 的计划，守住 FC-7 失败关闭；二是在 E44 补齐了三把关键测试锁——用捕获 Self 的默认方法锁住含 gc 与不含 gc 两个 impl 的闭包环境隔离（B5）、用含 3 处守卫的默认方法锁住计划内 temp_ka_guard 槽与 byDefaultMethod 一一对应（B9）、用只读与 mut 两个默认方法锁住 viaDefault 调用侧权限判定（B7）；三是补上了 handle(own) 资源退出作用域的析构安全点测试锁（B6）。干净导出副本实测全量回归 44/44、--catalog 309/309、B5/B6/B7/B9/占位 7 刀撤回变异全红、preflight 8/8 通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m31s · 测试耗时 0s · Token 124.3k（in 100.3k / out 23.9k / think 5.4k / cache 5.09M） · 3 轮
- **相关产出**：提交 `a789fdad` · [docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md](../../../log/tasks/T-20261201-s2-6-2a-lower-layer.md) · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 9：主控预检与全量回归（2026-12-01 12:55:37 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（44/44），已推送工作分支 orch/T-20261201-s2-6-2a-lower-layer。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m54s
- **相关产出**：提交 `e9d07f89`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-12-01 13:08:19 +09:00）

- **做了什么**：这一轮实施方补上了上次缺的测试锁，并删掉了通用计划表里那份“第一个 impl 的闭包计划”占位。我把对应实现逐一故意改坏，新测试都能报错；trait 默认方法在本地、跨包导入、同名 trait、蓝图配对等写法下，产出的守卫和现行代码生成器完全一致。共用降级层这一单可以收尾了。gen.ts 里暂时保留的旧副本已按临时措施登记，下一单 S2.6-3 接入时删除；接入时要注意按 impl 查默认方法的计划，以及统一几类守卫的报错列号。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m8s · 测试耗时 10m28s · Token 3.02M（in 16 / out 9.7k / think 798 / cache 2.99M） · $1.02 · 10 轮
- **相关产出**：提交 `84d7645c` · [docs/tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md](../../../tests/2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md) · [docs/handoff/T-20261201-s2-6-2a-lower-layer.md](../../../handoff/T-20261201-s2-6-2a-lower-layer.md)

#### 步骤 11：合入本地 develop 并关闭（2026-12-01 13:08:22 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（c3e9ae54，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `c3e9ae54`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-6-2a-lower-layer · S2.6-2a 共用降级层 backend/lower/（gc_typeinfo / gc_roots / gc_guards、守卫点位审计报告）与单测 E44

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h27m（Agent 1h35m + 测试 51m56s）
- **累计 Token 与费用**：agy 1.18M · claude 24.56M ($10.16)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-6-2a-lower-layer.md) · [交接单](../../../handoff/T-20261201-s2-6-2a-lower-layer.md) · [详细流水](runs/T-20261201-s2-6-2a-lower-layer.md)
- **需你留意的任务事项（共 13 项）**：
  - 新登记过渡期临时措施 T18（gen.ts 11 个旧分析方法与 lower/gc_guards.ts 并存，代码已标 // TEMP(T18)），计划随 S2.6-3 接入 guardSites 时删除旧副本并退役。
  - 对非 gc 复合体的可空类型（含 heap? B / heap? dyn / heap? fn）统一生成 nullable 外包内层描述符，避免运行期空指针解包歧义，完全兼容 S2.6-2b 的 14 种 GcTypeDesc 契约。
  - 显式兼容检查器写入 NullExpr 的未注册哨兵类型 TypeName("null")（映射为 typeIdx=0 并跳过临时根），防止空字面量触发 FC-3 误报。
  - 在不删改设计卡 §3.1 既有字段的前提下，为 LowerGcInput 补充 3 个可选只读索引字段（缺省自动推导），为 LoweredGcProgram 补充 handlePayloadTypeIdx / allocTypeIdx / unsupportedHosts、为 FnShadowPlan 补充 nullifyPoints，供 E44 断言与 S2.6-3 消费。
  - 按人工决策 Q1=A，在不删改设计卡 §3.1 任何既有字段前提下，于 LoweredGcProgram 追加 3 个只读默认方法展开字段（defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx）、于 GcGuardSiteInfo 增加可选 ownerImpl、于 GcGuardSiteIndex 增加 byDefaultMethod、于 LowerGcInput 增加可选 implConstNames，供后续 S2.6-3 gen.ts 消费。
  - 沿用首轮已登记的过渡临时措施 T18（gen.ts 11 个旧纯分析方法与 lower/gc_guards.ts 过渡并存，待 S2.6-3 退役）；返工轮未新增临时措施或补丁，patch_census 全项 +0。
  - 默认方法体内闭包不再向顶层 fnPlans 与 closureEnvTypeIdx 写首个 impl 占位条目，S2.6-3 发射默认方法体时须统一经 defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx / byDefaultMethod 取用，以保持 FC-7 失败关闭。
  - 交给 S2.6-3：默认方法体及其闭包只能经 defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx / byDefaultMethod 取用，通用 fnPlans、closureEnvTypeIdx 里已经没有这些条目，查不到时要断言失败（FC-7）。
  - match_pat_borrow、nullable_narrow、for_unique_iter 守卫的 site 列号仍跟 gen.ts 运行期 site 不同（同一行），S2.6-3 要统一。
  - lower 静态排除了非 UniqueMove 元素的运行期 isUniqueAt 守卫（这个收窄是健全的），S2.6-3 接入后这些判断不再发射，要列进 impact_scan 预测。
  - 配对 .jni/.jn 时，契约 impl 和实现 impl 会各展开一次默认方法，守卫条目成对出现（gen.ts 也一样），留给 S2.6-3 判断是否去重。
  - patch_census 普查清单不含 backend/lower/**，建议后续补上；S2.6-2b 还没合入，RuntimeGcTypeDesc 运行时校验器对照留到 2b 或 S2.6-3 合入时补跑。
  - 台账：compiler.md 的 T18 已追加“已验收（临时措施）”，计划随 S2.6-3 退役；本单没有新登记台账。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §5 第 6 条要求“patch_census 中 T 的增量与临时措施对应”，但 patch_census.py 的 T 列统计的是“以 AST 节点为键的旁注表”，跟台账临时措施编号无关，而且普查清单不含 backend/lower/，没法照字面核对；验收线改为分开核对：台账 T18 一行加 11 处 TEMP 注释，另行补测 lower 四个文件。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控事实块里的 fuzz 和 regress 覆盖不到还没有消费方的 lower/ 产物，验收线只能自己写“lower 报告 vs gen.ts 实际发射”的差分探针；为了截获 E20 源码，在 /tmp 临时副本里给 run.ts 的 parseSource 加了记录钩子，跑完已删除，没有进入提交。
<!-- ORCH:END:human_summary -->
