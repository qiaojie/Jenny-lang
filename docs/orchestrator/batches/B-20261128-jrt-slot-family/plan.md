# 批次 `B-20261128-jrt-slot-family` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-jrt-slot-family-tags | jrt 槽位写入与函数返回边界类型族核对 + coerce 规则统一 + D307（B2b） | — | agy-code → claude-acceptance | 实施中 | 已验收待合入 | 等待用户合并（进度 6/7） | orch/T-20261128-jrt-slot-family-tags | [交接单](../../../handoff/T-20261128-jrt-slot-family-tags.md) · [流水](runs/T-20261128-jrt-slot-family-tags.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-jrt-slot-family-tags | 交接单不在 origin/develop 里：任务 T-20261128-jrt-slot-family-tags 的交接单 docs/handoff/T-20 | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P02 | T-20261128-jrt-slot-family-tags | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 1 项第 3 条拿规范里不存在的“整型之间不隐式转换”当收紧依据，与  | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P03 | T-20261128-jrt-slot-family-tags | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“## 待裁定项”写了“无阻塞性待裁定项”，下面却列了两条请验收线确认的口径；验收 | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P04 | T-20261128-jrt-slot-family-tags | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 7 条要求 H13 s3a～s3g 在 --unchecked 下全部 | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P05 | T-20261128-jrt-slot-family-tags | 补“元组同符号拓宽流入”触点：core/01 §1.4 第 2 条允许元组逐分量拓宽，而设计卡 §0.4.1 第 2 点的 Rec.fieldTys 只在 rt | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P06 | T-20261128-jrt-slot-family-tags | 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮提示词说用户决策 Q1 详见 docs/orchestrator/batches/B-2 | 低 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
| P07 | T-20261128-jrt-slot-family-tags | 验收线退回（含健全性缺陷 3 个，自主返工）：F1：gen.ts slotTyCode() 与 structFieldTypeSpec() 改用已有的 reso | 高 | 已处理 | [issues/T-20261128-jrt-slot-family-tags.md](issues/T-20261128-jrt-slot-family-tags.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261128-jrt-slot-family-tags | 运行异常：交接单不在 origin/develop 里 | 已拍板 | 选 A：继续 | [decisions/T-20261128-jrt-slot-family-tags_Q1.md](decisions/T-20261128-jrt-slot-family-tags_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [Wave 1 尾部复盘与系统性加固方案](../../../plan/2026-11-27_wave1_tail_hardening_plan.md) 切片 B 的第三张 **B2b**（你 2026-11-27 拍板 `B-3step`，并定“B2a 合入后再起草”）。一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带完整第 0 步，实施 90 分钟、验收 60 分钟。

**开跑前置：** B2a（`B-20261127-jrt-strict`）已合入，已满足。

#### 任务：`T-20261128-jrt-slot-family-tags` —— 值装进变量、跨过函数返回时，参考执行也要核对类型族

- **要解决什么问题？** B2a 让参考执行（`jrt`）在比较和算术时不再把整数、浮点、布尔混着算。但值**装进变量槽位、写进字段、作为函数返回值传出去**时，仍然不核对：`i64` 变量能装进 `2.5`，已定型的 `i64` 进 `f64` 变量会被悄悄转成浮点，整数字段写浮点也不报。这类错误只在检查器漏判或代码生成发错时出现，参考执行不报，回归就全绿，只能靠验收线人工盲测去剥（G-41 返工就是这样）。
- **打算怎么改？**
  1. 统一 `jrt` 里“值进类型位置”的唯一入口：整数位不收浮点，浮点位不收已定型整数（未定型的整数字面量照常定型），整数之间不悄悄换宽度；字段写入用同一套规则；
  2. 给变量槽位记下声明的类型族，赋值时核对；把每条函数返回路径都纳入核对。泛型位置从运行期类型字典取具体类型，拿不到的位置逐处列明“不核对”及原因，不留没想过的口子；
  3. 同批修 `D307`（`for i in 0..n` 里 `n: u8` 时循环变量第 2 轮起变成 `i64`，收紧后必然暴露）；
  4. 收紧后在全仓扫一遍雷，新冒出来的基线问题合入前全部登记台账；补矩阵格子与 `--unchecked` 运行时兜底断言，并实测性能开销。
- **会有什么影响？** 静态诊断预期零变化。运行时会暴露一批原本被掩盖的代码生成问题：小的同批修，大的登记或停下问。性能增幅超过 15% 会给优化方案或停下问。
- **不做什么？** 不改规范、不加诊断码；原则上不改检查器；不做 `D41` 推导引擎重构。

#### 开跑前需要你确认

无新的口径问题。以下几种情况第 0 步会以决策单交你定：定宽整数跨宽收紧在全仓暴露大量既有程序、泛型擦除位置不改检查器就会误报（涉及 `D308`）、性能开销超标。

#### 开跑

推送派单提交，运行 `node tools/orchestrator.ts run B-20261128-jrt-slot-family`。

#### 详细文档链接
- 交接单：[T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)
- 计划：[加固方案 §2 B2a / B2b](../../../plan/2026-11-27_wave1_tail_hardening_plan.md)
- 输入：[B2a 任务日志“B2b 输入”](../../../log/tasks/T-20261127-jrt-strict-eq-binop.md)、[B2a 验收报告](../../../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：人工决策 Q1（选 A）（2026-11-28 03:06:03 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-jrt-slot-family/decisions/T-20261128-jrt-slot-family-tags_Q1.md](decisions/T-20261128-jrt-slot-family-tags_Q1.md)

#### 步骤 2：第 0 步：触点扫描与设计卡（2026-11-28 03:39:39 +09:00）

- **做了什么**：已完成 B2b 第 0 步设计卡和全仓原型实测：我们清点了全部 36 处变量槽、容器写入与函数返回边界，把运行时类型族检查全部收口到同一套规则里，同时验证了 D307 的 u8 循环边界修法，并确认 D308 不会引起误报、无需改动静态检查器。在临时副本上跑完了全量回归（42 项全过）、基准与标准库以及 3 组共 9000 次随机模糊测试，健全性缺陷均为 0，整体耗时和执行步数都没有明显增加。扫雷顺带查出了运行时两处小问题（移位右操作数被误强转、数组里的动态对象调用少解了一层引用）和两处旧测试夹具笔误，都已归类写进设计卡，现提交第 0 步成果待核对通过后开工编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 33m30s · 测试耗时 0s · Token 648.7k（in 519.6k / out 129.1k / think 50.5k / cache 24.12M） · 1 轮
- **相关产出**：提交 `3b59a111` · [docs/log/tasks/T-20261128-jrt-slot-family-tags.md](../../../log/tasks/T-20261128-jrt-slot-family-tags.md)

#### 步骤 3：第 0 步独立核对（MINOR_FIX）（2026-11-28 03:43:00 +09:00）

- **做了什么**：实施方的方案是：变量、字段、返回值写入时都交给同一个类型核对函数，把“整数槽收到浮点”“已定宽整数进浮点槽”这类漏洞堵上。整体结构合理，也没有另起一张判定表。实施方指出交接单写的“整型之间不隐式转换”在规范里找不到原文，规范实际写的是“同符号无损拓宽自动完成”。我逐字核对了规范，确认这一点是对的，按规范放行 i8→i64 这类拓宽没问题，不用您拍板。退回的原因是我实测到一个漏洞：规范允许把 (i32, i32) 元组直接赋给 (i64, i64) 变量，检查器也接受；但方案把元组的分量类型记在“构造那一刻”，赋过去后还认为分量是 i32，再往里写一个大数就会把合法程序误判成出错。所以请实施方补上这条路径的处理和对应探针再进编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m16s · 测试耗时 0s · Token 1.11M（in 28 / out 16.9k / think 10.6k / cache 995.9k） · $1.30 · 15 轮
- **相关产出**：[docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)

#### 步骤 4：第 0 步：触点扫描与设计卡（2026-11-28 03:52:09 +09:00）

- **做了什么**：已按第 0 步核对意见补全设计卡和探针：现在把元组同符号拓宽（比如 (i32, i32) 赋给 (i64, i64) 后再写大数）统一收进同一个类型核对函数里，入槽时会复制并更新分量标签而不污染原元组，同时补齐了 6 个典型场景的探针和对应的撤回验证计划。另外查明了 H13 的 s3d 案例没触发溢出是因为控制流分支尾值误把外层函数的返回类型往下传了，已归类纳入小改动连带修复，并把区间循环的 5 种写法和运行时全部内部写点逐一核对闭合。目前没有待您拍板的事项，等待第 0 步复核通过后即可进入正式编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m6s · 测试耗时 0s · Token 192.9k（in 132.9k / out 60.0k / think 12.9k / cache 2.65M） · 2 轮
- **相关产出**：提交 `15413861` · [docs/log/tasks/T-20261128-jrt-slot-family-tags.md](../../../log/tasks/T-20261128-jrt-slot-family-tags.md)

#### 步骤 5：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 03:53:38 +09:00）

- **做了什么**：上轮退回时指出的漏洞是：(i32, i32) 元组赋给 (i64, i64) 变量后再写大数，会被误判出错。实施方这次把它纳入了唯一那个类型核对函数：元组进入更宽的槽位时，会复制一份并按目标类型重新记分量类型，还补了 6 种场景的探针和对应的撤回检验。其余几项也都改到位了：顺手修的 if 分支类型传错归了类，区间循环 D307 的取型更稳，几处不核对的内部写点明确列了出来，待裁定项也改成了“无”。整体可以进入编码。另外提醒实施方 4 个细节：只读形参拿到的是借用不是副本，不能乱复制；类型已经对上时不要白复制；新的分支修法要补一刀撤回检验；含字符串的元组要验证不会重复释放。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m24s · 测试耗时 0s · Token 506.4k（in 8 / out 6.8k / think 1.9k / cache 461.9k） · $0.53 · 5 轮
- **相关产出**：提交 `864fe952` · [docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)

#### 步骤 6：编码与自检（2026-11-28 04:27:43 +09:00）

- **做了什么**：已完成 B2b 编码与全套验证：参考执行器现在在变量声明、赋值、字段与容器写入、函数返回以及泛型边界全部统一用同一套类型族核对规则，堵住了“整数槽装浮点”“浮点槽静默收已定宽整数”“跨符号/窄化漏拦”和“元组拓宽后分量标签陈旧”等漏洞，同时修好了 D307 的 u8 区间循环和扫雷带出的三处小缺陷（D310～D312）。实测 42 项全量回归、3601 格类型矩阵（新增 181 格）、9000 次随机模糊测试以及 8 刀撤回变异全部通过，健全性缺陷均为 0，基准程序耗时与执行步数均无退化，已提交待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 34m2s · 测试耗时 0s · Token 499.2k（in 370.7k / out 128.5k / think 35.9k / cache 22.28M） · 3 轮
- **相关产出**：提交 `4277d2aa` · [docs/log/tasks/T-20261128-jrt-slot-family-tags.md](../../../log/tasks/T-20261128-jrt-slot-family-tags.md) · [docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)

#### 步骤 7：主控预检与全量回归（2026-11-28 04:34:14 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-jrt-slot-family-tags。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m27s
- **相关产出**：提交 `1a463d91`

#### 步骤 8：独立验收（REWORK）（2026-11-28 05:08:59 +09:00）

- **做了什么**：这一单让参考执行在变量赋值、字段写入和函数返回时自己核对数值类型。拦截坏程序这一侧做得不错：29 个故意写错的程序拦住了 28 个。问题出在放行合法程序这一侧：用了泛型类型别名（比如 type W<T> = T）、往 Vec<(i64, i64)> 里放较窄的元组、给泛型结构体的元组字段整体重新赋值，这三种写法下，原本能正常运行的合法程序现在会报假的溢出或类型错误，其中 4 例按项目口径就是类型健全性缺陷。三个原因都清楚，修法也是局部的几处，所以退回实施线修，不需要你拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m40s · 测试耗时 14m · Token 15.68M（in 176 / out 75.8k / think 21.5k / cache 15.35M） · $6.57 · 91 轮
- **相关产出**：提交 `d8a277b6` · [docs/tests/2026-11-27_jrt_slot_family_tags_acceptance.md](../../../tests/2026-11-27_jrt_slot_family_tags_acceptance.md) · [docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/h01_local_pos.jn](../../../tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/h01_local_pos.jn)（共 39 个探针文件） · [docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)

#### 步骤 9：返工修改（第 1 轮）（2026-11-28 05:32:14 +09:00）

- **做了什么**：已完成验收报告中全部 3 项阻断（F1 泛型别名展开、F2 运行期元组 TypeDict 真实拼写解析、F3 无标签槽仅核对标量族且剥离陈旧源元组标签）与 2 项非阻断（N1 泛型元组别名字段键 D314 与 parseTupleFieldIndex 复用、N2 清理死代码 NON_SCALAR_KINDS）的根本修复，并把留出探针全部固化进了测试套件。实测验收 67 格探针全部通过（67/67）、全量回归 42/42 与 --catalog 309/309 通过、3 刀返工撤回变异全部转红、preflight 8/8 与文档外链核查零错误。工作区干净，已提交至本单分支，等待复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 23m11s · 测试耗时 0s · Token 230.5k（in 168.9k / out 61.6k / think 15.9k / cache 14.04M） · 4 轮
- **相关产出**：提交 `4acdd0d9` · [docs/log/tasks/T-20261128-jrt-slot-family-tags.md](../../../log/tasks/T-20261128-jrt-slot-family-tags.md) · [docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)

#### 步骤 10：主控预检与全量回归（2026-11-28 05:38:42 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-jrt-slot-family-tags。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m24s
- **相关产出**：提交 `c544dc89`

#### 步骤 11：独立返工复核（PASS_WITH_NOTES）（2026-11-28 06:14:11 +09:00）

- **做了什么**：实施方把上一轮查出的三处假报都从根上修好了：泛型类型别名现在会被正确展开；元组放进 Vec 这类泛型容器时能拿到类型标签；信息不足、拿不到类型的位置不再按猜测的窄宽度去拦合法写入。上一轮 67 个探针现在全部正确。这一轮我又针对新代码补了 19 个探针，包括可空元组、嵌套元组、别名套别名，以及会被识别成坏程序的写法，也全部通过。门禁和新种子模糊测试全绿，可以合入。还留两件小事不影响合入：一是检查器有个老的误报（D313）仍待排期；二是元组类型识别现在有两条重复路径，以后整理时可以合并成一条。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 19m23s · 测试耗时 16m · Token 6.36M（in 46 / out 22.4k / think 4.5k / cache 6.28M） · $2.19 · 24 轮
- **相关产出**：提交 `20d3dad6` · [docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/r01_rework_pos.jn](../../../tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/r01_rework_pos.jn)（共 12 个探针文件） · [docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_rework.md](../../../tests/2026-11-27_jrt_slot_family_tags_acceptance_rework.md) · [docs/handoff/T-20261128-jrt-slot-family-tags.md](../../../handoff/T-20261128-jrt-slot-family-tags.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-jrt-slot-family-tags · jrt 槽位写入与函数返回边界类型族核对 + coerce 规则统一 + D307（B2b）

- **结论**：独立验收与全量门禁全部通过（自动返工 1 次），分支 `orch/T-20261128-jrt-slot-family-tags` 已推送，待合入 develop。
- **总耗时拆解**：总 3h7m（Agent 2h24m + 测试 42m51s）
- **累计 Token 与费用**：agy 1.57M · claude 23.66M ($10.59)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-jrt-slot-family-tags.md) · [交接单](../../../handoff/T-20261128-jrt-slot-family-tags.md) · [详细流水](runs/T-20261128-jrt-slot-family-tags.md)
- **需你留意的任务事项（共 13 项）**：
  - 已确认口径 1（策略 W 与元组/定长数组拓宽边界）：按第 0 步核对确认与 core/01 §1/§1.4 采用策略 W（同符号无损拓宽放行并定宽，窄化与跨符号报 TypeConfusion）；元组支持逐分量拓宽并经单一 coerce() 重挂 fieldTys（已匹配走快路径不分配，借用 Loc 校验后原样返回），定长数组 elemTy 保持精确不拓宽。
  - 已确认口径 2（H13 s3c/s3d 精确预期）：s3c/s3d 精确锁定 kind===fault 与 fault===INTEGER_OVERFLOW，其余 8 例（H11 s2a~s2c、H13 s3a/s3b/s3e/s3f/s3g）全部锁定 kind===illtyped。
  - 新领号登记并同批根本修复 D310（jrt.ts binopForType 移位右操作数免强转）、D311（jrt.ts call/callForType 多层 Loc 链解引）、D312（gen.ts armTail→retValue 不泄漏外层 fn.ret.type），连同 D307 均已更新台账为“已修，待独立验收”；另修正 exec_tests.ts L1046/L1087 两处绕过检查器的非法 u8→i64 旧夹具。
  - D308 实测零误报维持开放：类型集泛型体内整数字面量在严格槽位与返回边界下均经 rt.lit 无位宽路径按 __tdN.name 正确定型，不改检查器，留切片 C D41 推导引擎重构根治。
  - SL/ 槽位写入矩阵按 E0311 可见类型规则将 unann_decl 写为合法显式类型头形式（val x = T { ... }），实现 9×6×3=162 全格可执行（0 跳过），叠加 5 格整型拓宽/窄化/跨符号与 6 格元组拓宽/窄化/跨符号共 173 格。
  - 返工轮经 ledger_seq.ts 新领号登记并同批根本修复 D314（gen.ts fieldKeyFor/memberTy 未展开泛型元组别名导致 .p0/.p1 生成字面键 "p0"，连带统一 jrt.ts resolveRecKey 复用 core/ast.ts parseTupleFieldIndex，状态为已修待独立验收）。
  - 无标签槽位（ty === null）口径在任务日志 §0.4.3 补注明：不核对位宽与符号（不以旧值猜测声明宽度，写入元组剥离陈旧 fieldTys），仍经 coerceAgainstExisting 守住标量族边界（int/float/bool/char/非标量）。
  - D308（实测零误报）与验收线顺带登记的基线既有缺陷 D313 均保持开放，不改检查器。
  - D313（泛型结构体实例的 T 字段赋浮点字面量时误报 E0313，检查器基线既有）仍开放，留待后续排期。
  - 返工中新登记并已验收 D314：泛型元组别名的分量被写进 "p0" 键而不是 "0" 键，这是基线既有的错值缺陷，本单顺带根治。
  - F2 的元组 / 可空字典标签有两条互为兜底的识别路径：一条按 instanceDicts 结构递归，一条解析 tup<…> 拼写。单撤其中任一条门禁仍全绿，后续整理时可合并为一条，减少拼写口径漂移。
  - 设计卡里列为“不核对”的无标签槽（如深层含参字段、未传字典的容器）现在只做族级核对，同族跨位宽或跨符号的写入在这些位置不报，属已知放行面。
  - 门禁覆盖面提醒：E23、E24 和 fuzz 生成器仍不会生成泛型别名槽、Vec<元组> 拓宽推入、深层含参字段重赋值这几类写法；本单已把它们固化进 exec_tests.ts，但差分语料和 fuzz 生成器本身没有扩展。
- **流程摩擦（供后续优化流程，共 4 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 1 项第 3 条拿规范里不存在的“整型之间不隐式转换”当收紧依据，与 core/01 §1 / §1.4 明文的同符号无损拓宽冲突；交接单起草时又规定“写好后不能改”，实施方和验收线只能在设计卡与回执里按铁律 1 以规范为准另行说明。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“## 待裁定项”写了“无阻塞性待裁定项”，下面却列了两条请验收线确认的口径；验收提示词“待裁定项非空一律 NEED_HUMAN”没有区分“交用户裁定”与“请验收线确认”，本轮按内容判断它们不需要用户裁定，在 step0_notes 里直接答复，并要求改写为“无”。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 7 条要求 H13 s3a～s3g 在 --unchecked 下全部报 TypeConfusion，与同单 §3.1“w === null 字面量越界照旧报”（s3c/s3d 因此得 fault）互相矛盾；本轮按 §3.1 这条具体规定答复。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮提示词说用户决策 Q1 详见 docs/orchestrator/batches/B-20261128-jrt-slot-family/decisions/T-20261128-jrt-slot-family-tags_Q1.md，但验收 worktree 里没有 decisions/ 目录，读不到决策原文，按提示词摘要“选 A：继续”执行。
<!-- ORCH:END:human_summary -->
