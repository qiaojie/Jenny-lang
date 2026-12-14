# 批次 `B-20261126-paired-sig-closeout` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261126-paired-sig-closeout | 配对 .jni/.jn 比较收口：D263 impl 形参约束、D264 .jn 重述 const/static 报 E0317（用户已裁定）、D265+D266 具体关联投影统一归一、D271 .jn 入口检查配对测试区 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/8） | orch/T-20261126-paired-sig-closeout | [交接单](../../../handoff/T-20261126-paired-sig-closeout.md) · [流水](runs/T-20261126-paired-sig-closeout.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261126-paired-sig-closeout | 【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 与交接单完成标准 4 要求从本批次 docs/orchestrator/batche | 低 | 已处理 | [issues/T-20261126-paired-sig-closeout.md](issues/T-20261126-paired-sig-closeout.md) | — |
| P02 | T-20261126-paired-sig-closeout | 完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr：本单第 0 步按交接单 §3 第 2  | 中 | 已处理 | [issues/T-20261126-paired-sig-closeout.md](issues/T-20261126-paired-sig-closeout.md) | — |
| P03 | T-20261126-paired-sig-closeout | 预演合并冲突：orch/T-20261126-paired-sig-closeout 与最新 origin/develop 预演 --no-ff 合并时冲突，涉 | 低 | 已处理 | [issues/T-20261126-paired-sig-closeout.md](issues/T-20261126-paired-sig-closeout.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261126-paired-sig-closeout | 规范裁定：完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr | 已拍板 | 选 A：选A | [decisions/T-20261126-paired-sig-closeout_Q1.md](decisions/T-20261126-paired-sig-closeout_Q1.md) |
| Q02 | T-20261126-paired-sig-closeout | 运行异常：预演合并冲突 | 已拍板 | 选 已合入：用户已手动合入 origin/develop，决策单自动作结 | [decisions/T-20261126-paired-sig-closeout_Q2.md](decisions/T-20261126-paired-sig-closeout_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的配对比较收口，一单，与批次 [`B-20261126-wave1-tail`](../B-20261126-wave1-tail/plan.md)（`D287` → `P-29`）并行。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。

#### 任务：`T-20261126-paired-sig-closeout` —— 把 `.jni` 蓝图和 `.jn` 实现的对照检查补齐

- **要解决什么问题？** 配对模块里 `.jn` 和 `.jni` 的对照还有四处缺口、一处入口不一致，都是 Minor，都是之前几单验收时顺带发现的：
  1. **`D263`：** `.jni` 写 `impl<T: Eq>`，`.jn` 写 `impl<T>`（约束丢了），不报错。
  2. **`D264`：** `.jn` 重写一遍 `.jni` 已声明的 `const` / `static`，类型写错了也不报。你 2026-11-26 已定：**不许重述，一律报 `E0317`（重复声明）**。
  3. **`D265`：** `.jni` 写返回 `Holder.Item`，`.jn` 写成它实际对应的 `str`，本来是同一个类型，却误报 `E0114`。
  4. **`D266`：** `Holder` 有两个都叫 `Item` 的关联类型时，`.jni` 里写 `Holder.Item` 是有歧义的，单文件写法会报错，配对写法却不报。
  5. **`D271`：** `jenny check case.jni` 能查出测试区的类型错误，`jenny check case.jn` / `jenny run case.jn` 却看不到，`run` 照样执行有类型错误的测试。
- **打算怎么改？** 前四项都在配对比较 `blueprint_signature.ts` 里：补 `impl` 约束比较；重述 `const` / `static` 直接报 `E0317`（同时改 surface/02 §1 和 next/08 的说明）；`Holder.Item` 这种写法只在一个入口统一归一（有唯一的 `impl` 才展开，歧义就和单文件同样报错）。第五项让 `.jn` 入口也检查配对的测试区，`check` 和 `run` 共用一处判定，并用真实命令行跑一遍。
- **会有什么影响？** 起草时查到全仓有 3 个语料在 `.jn` 里重述了常量 / 静态（`E0515-P14`、`E0704-N11`、`E0118-N7`），要删掉重述，各自原本测的东西不变。其余新增拒绝只该来自这几项缺口本身，新增接受只该来自 `D265`。
- **第 0 步重点：** 设计卡写清投影归一的唯一入口（并入 `D258` 时加的 `Self` 分支）、`E0317` 检查放在哪、测试区检查范围在哪一处决定；先实测单文件对歧义投影报什么、报在哪，配对写法照此对齐。
- **不做什么？** 不改配对 `struct` 的口径（`P-26` 已定），不新增诊断码，不改文法，不碰元组。

#### 开跑前需要你确认

无新的口径问题：`D264` 你已裁定，其余四项都按现行规范修。和 `P-29` 并行时，两单都要改 next/08（本单只改 `E0317` 一行说明，不加新码）和回测清单，后合入的一方手工合并。

#### 开跑

提交并推送本批派单提交后运行 `node tools/orchestrator.ts run B-20261126-paired-sig-closeout`。

#### 详细文档链接
- 交接单：[T-20261126-paired-sig-closeout.md](../../../handoff/T-20261126-paired-sig-closeout.md)
- 台账：[`D263`](../../../ledger/compiler.md#d263)、[`D264`](../../../ledger/compiler.md#d264)、[`D265`](../../../ledger/compiler.md#d265)、[`D266`](../../../ledger/compiler.md#d266)、[`D271`](../../../ledger/compiler.md#d271)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-26 21:09:17 +09:00）

- **做了什么**：第 0 步全仓扫描和设计卡已完成并提交，但实测查出两处必须先请你拍板的口径问题，已按交接单要求停下请示：第一，单文件写法遇到两个 trait 同名关联类型的歧义投影时，现行编译器其实并不在声明处报错（只在实际传值时报错，没用到的话单文件和蓝图都零诊断通过），规范也没点名声明处该报哪个码，我推荐统一在声明处报 E0345（不加新码、不破既有语料）；第二，按你之前定的“实现文件禁重述 const/static”删掉既有语料里的重述后，发现从实现文件入口检查会漏掉蓝图里声明的常量和静态变量，甚至蓝图里写错类型的常量会绕过检查直接跑出运行时类型错误，这和本单原本要修的“漏检测试区”是同一个入口缺口，全仓 368 对文件实测把蓝图声明区和测试区一起查零误报，建议一并收口。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m46s · 测试耗时 0s · Token 494.7k（in 410.3k / out 84.5k / think 49.7k / cache 9.83M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261126-paired-sig-closeout.md](../../../log/tasks/T-20261126-paired-sig-closeout.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-26 21:15:41 +09:00）

- **做了什么**：用户拍板选择 A（resume）：选A。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q1.md](decisions/T-20261126-paired-sig-closeout_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-11-26 21:18:36 +09:00）

- **做了什么**：已按你拍板的方案 A 将第 0 步结构设计卡定稿并提交：具体关联投影的归一与多实现歧义拦截统一收口到同一入口，单文件与配对蓝图声明处都将一致报 E0345；实现文件入口检查会同循环覆盖配对蓝图的声明区与测试区，一并解决漏检测试区和禁重述后漏检蓝图常量的问题。全仓扫描共确认 4 处需改写的既有语料和 21 个预期变化的历史探针/库文件，无未决待裁定项，已可交验收线核对后动工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m52s · 测试耗时 0s · Token 50.3k（in 35.6k / out 14.7k / think 5.1k / cache 2.09M） · 2 轮
- **相关产出**：提交 `385df276` · [docs/log/tasks/T-20261126-paired-sig-closeout.md](../../../log/tasks/T-20261126-paired-sig-closeout.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-26 21:23:22 +09:00）

- **做了什么**：这一步只核对了实施方的施工方案，没有动代码。五个问题各自只在一处修：配对比较、关联类型归一和 .jn 入口的检查范围都是在原有的唯一入口上改，没有另起一套规则表。用户已拍板的 Q1/Q2 也如实写进了方案。抽查发现两处小漏：一是有一条既有语料（E0345-N320）在修完后会多出一条位置不同的报错，影响面预测里没列出来；二是歧义投影修完后会不会在签名比较处多报 E0511、E0114，方案没说清楚。这两点都补进了要求，可以直接开工。另外顺手测出一个和本单无关的老崩溃：配对模块里 .jn 调用 .jni 声明的无 self 关联函数时，检查器会崩溃。已要求登记台账，本单不修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m41s · 测试耗时 0s · Token 3.29M（in 70 / out 23.4k / think 12.6k / cache 3.15M） · $2.08 · 37 轮
- **相关产出**：提交 `d234ca8f` · [docs/handoff/T-20261126-paired-sig-closeout.md](../../../handoff/T-20261126-paired-sig-closeout.md)

#### 步骤 5：编码与自检（2026-11-26 22:08:05 +09:00）

- **做了什么**：配对 .jni/.jn 比较收口的 5 个问题（D263、D264、D265、D266、D271）和第 0 步核对补充已全部按根本解决落地，全量 41 项回归、新种子 3000 轮模糊测试（0 健全性缺陷）、6 刀独立撤回变异和全仓影响面扫描全部通过，preflight 8 项全绿，现可交由验收线独立验收。另外按核对补充领号登记了范围外基线崩溃 D290（待另行排期），并将 1 处既有语料 E0515-P16 和单测 T55 对齐到新口径。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 44m41s · 测试耗时 0s · Token 579.9k（in 437.9k / out 142.0k / think 41.4k / cache 17.19M） · 3 轮
- **相关产出**：提交 `396528bc` · [docs/log/tasks/T-20261126-paired-sig-closeout.md](../../../log/tasks/T-20261126-paired-sig-closeout.md) · [docs/handoff/T-20261126-paired-sig-closeout.md](../../../handoff/T-20261126-paired-sig-closeout.md)

#### 步骤 6：主控预检与全量回归（2026-11-26 22:14:48 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-paired-sig-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m38s
- **相关产出**：提交 `bc6a1df1`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-11-26 22:35:30 +09:00）

- **做了什么**：这一单把 .jni 和 .jn 配对比较里的四类问题一起收口：impl 形参约束不一致现在会报错；.jn 重述 .jni 已声明的常量或静态变量一律报 E0317；具体关联类型（如 Holder.Item）统一按唯一绑定归一，有歧义时在声明处报 E0345；以 .jn 为入口时，check 和 run 也会检查配对 .jni 的声明区和测试区。我在副本上逐一拆掉关键逻辑，每次都有对应用例变红；又写了 43 组新探针，从本地、导入、模块限定、同名异源、配对五个角度和改动前的基线逐条对比，结果都对。顺带发现两个改动前就有、和本单无关的小问题，已登记 D293、D294 留待以后排期，所以按“通过（带提醒）”放行。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m42s · 测试耗时 6m53s · Token 8.24M（in 120 / out 55.5k / think 17.1k / cache 7.99M） · $4.26 · 64 轮
- **相关产出**：提交 `9b82bd88` · [docs/tests/2026-11-26_paired_sig_closeout_acceptance.md](../../../tests/2026-11-26_paired_sig_closeout_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/results.txt](../../../design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/results.txt)（共 161 个探针文件） · [docs/handoff/T-20261126-paired-sig-closeout.md](../../../handoff/T-20261126-paired-sig-closeout.md)

#### 步骤 8：合入前门禁（预演合并冲突）（2026-11-26 22:35:34 +09:00）

- **做了什么**：预演合并冲突（3 个文件）
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2s
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261126-paired-sig-closeout · 配对 .jni/.jn 比较收口：D263 impl 形参约束、D264 .jn 重述 const/static 报 E0317（用户已裁定）、D265+D266 具体关联投影统一归一、D271 .jn 入口检查配对测试区

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h37m（Agent 1h23m + 测试 13m33s）
- **累计 Token 与费用**：agy 1.12M · claude 11.54M ($6.34)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-paired-sig-closeout.md) · [交接单](../../../handoff/T-20261126-paired-sig-closeout.md) · [详细流水](runs/T-20261126-paired-sig-closeout.md)
- **需你留意的任务事项（共 13 项）**：
  - 按第 0 步核对补充 #7 经 ledger_seq.ts alloc 领号登记范围外基线崩溃 D290（配对 .jn 调用 .jni 声明的无 self 关联函数 Lim.get() 抛 TyCoverageError），本单未修，D264 语料已避开该写法。
  - 按第 0 步核对补充 #3，D266 清理 decl_rules.ts:100 keyNorm 捷径与配对失败关闭后，R01s（单文件）在声明位 E0345 之外连带报 E0511，R01（配对，check case.jn 与 check case.jni 完全对称）在 .jni 声明位 E0345 与 E0511 之外在 .jn 处连带报 E0114，未新增规范未裁定的抑制规则。
  - 按第 0 步核对补充 #6，除同步 next/08 E0317/E0345 出处列与说明外，已在 docs/design/specs/next/01_traits_and_generics.md §1.1 第 3 条正文同步补入歧义具体投影不归一并报 E0345_TYPE_MISMATCH 一句（措辞与决策单 Q1-A 一致），供验收线核对。
  - 第 0 步纳入的同触点连带修复（impl 未声明 pub const 报 E0115）检出既有语料 E0515-P16/a.jn 与 5 个历史验收探针目录（docs/design/archive/v0.2-acceptance-probes/2026-11-19_typeset_const_acceptance_probes/{s20,s20b,s20c,s20d,s26} 共 15 文件）在 a.jn 写了 impl Lim { pub const A/B } 而 a.jni 漏声明；已将 E0515-P16 迁至 a.jni（check/run 全绿），15 个历史探针文件维持只读并补录进 impact-predict。
  - 既有单测 compiler/tests/sema/flow_summary_tests.ts T55 已按用户决策 Q2-A 对齐：checkFile(.jn) 与 checkFile(.jni) 对 .jni 声明区结论对称（均恰报 2 条 E0203 不翻倍），并新增 checkModule(.jn, [bp]) 断言（恰报 1 条 E0203）继续锁死 D247-C 单层 traitDefaultOnly 隔离不变式。
  - 新登记范围外基线既有问题 D293（🟡 Minor 误拒）：泛型类型实参位的具体关联投影，如 Bx<Holder.Item>、Vec<Holder.Item>，即使唯一绑定也报 E0347；基线同样复现，不计入本单健全性缺陷。
  - 新登记范围外基线既有问题 D294（能力缺口，失败关闭）：jrt 读不了模块限定的跨模块常量 a.K（run 报 unrunnable），D264 禁止重述后这类写法会更常见；基线同样复现。
  - D290（.jn 调 .jni 无 self 关联函数时崩溃）仍开放，本单不修。
  - next/01 §1.1 第 3 条正文补了一句“歧义投影在声明/类型位报 E0345”。决策单原文写的是只补 next/08，验收线裁定保留，因为它和 Q1 选 A 的实质逐字一致，next/08 的出处也要有落点。
  - Q1-A 带出连带诊断：歧义的 Holder.Item 在单文件写法下会同时报 E0345 和 E0511，配对写法下再在 .jn 处多报 E0114；本单没有新增抑制规则，如果觉得叠报太多需要另行裁定。
  - Q2-A 让 .jn 入口也报出配对 .jni 既有的声明区错误（如 E0316/E0343、std/mem 的 W0203 警告），impact-predict 已逐条列明。
  - 覆盖面提醒：.jn 侧补齐视图 buildImAssocView 目前只有 E0114-P23 一条用例锁住；它和 mergePairedAst 合并逻辑部分重叠且方向相反，以后改配对合并规则时两处要一起看。
  - 连带的 impl pub const → E0115 也作用于只在 .jn 里的私有类型，和既有 impl pub fn 的口径一致。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 与交接单完成标准 4 要求从本批次 docs/orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json 号段顺序取未用种子并规划追加，但编排器在 STEP0_IMPL 阶段尚未预创建该文件（延迟至首次 allocateFuzzSeed 建表）；已按 tools/orchestrator/store.ts:batchSeedRange 算出本批次确定性号段 [198873000, 198874000) 并在设计卡规划实施期创建并登记 198873000，未触碰全局 fuzz_seeds.json。
<!-- ORCH:END:human_summary -->
