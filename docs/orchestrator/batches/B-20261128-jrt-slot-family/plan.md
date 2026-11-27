# 批次 `B-20261128-jrt-slot-family` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-jrt-slot-family-tags | jrt 槽位写入与函数返回边界类型族核对 + coerce 规则统一 + D307（B2b） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 2/7） | orch/T-20261128-jrt-slot-family-tags | [交接单](../../../handoff/T-20261128-jrt-slot-family-tags.md) · [流水](runs/T-20261128-jrt-slot-family-tags.md) |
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
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-jrt-slot-family-tags · jrt 槽位写入与函数返回边界类型族核对 + coerce 规则统一 + D307（B2b）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：总 36m45s（Agent 36m45s + 测试 0s）
- **累计 Token 与费用**：agy 648.7k · claude 1.11M ($1.30)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-jrt-slot-family-tags.md) · [交接单](../../../handoff/T-20261128-jrt-slot-family-tags.md) · [详细流水](runs/T-20261128-jrt-slot-family-tags.md)
- **需你留意的任务事项**：无。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 1 项第 3 条拿规范里不存在的“整型之间不隐式转换”当收紧依据，与 core/01 §1 / §1.4 明文的同符号无损拓宽冲突；交接单起草时又规定“写好后不能改”，实施方和验收线只能在设计卡与回执里按铁律 1 以规范为准另行说明。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“## 待裁定项”写了“无阻塞性待裁定项”，下面却列了两条请验收线确认的口径；验收提示词“待裁定项非空一律 NEED_HUMAN”没有区分“交用户裁定”与“请验收线确认”，本轮按内容判断它们不需要用户裁定，在 step0_notes 里直接答复，并要求改写为“无”。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 7 条要求 H13 s3a～s3g 在 --unchecked 下全部报 TypeConfusion，与同单 §3.1“w === null 字面量越界照旧报”（s3c/s3d 因此得 fault）互相矛盾；本轮按 §3.1 这条具体规定答复。
<!-- ORCH:END:human_summary -->
