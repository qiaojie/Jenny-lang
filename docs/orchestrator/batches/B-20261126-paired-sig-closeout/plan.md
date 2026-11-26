# 批次 `B-20261126-paired-sig-closeout` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261126-paired-sig-closeout | 配对 .jni/.jn 比较收口：D263 impl 形参约束、D264 .jn 重述 const/static 报 E0317（用户已裁定）、D265+D266 具体关联投影统一归一、D271 .jn 入口检查配对测试区 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/8） | orch/T-20261126-paired-sig-closeout | [交接单](../../../handoff/T-20261126-paired-sig-closeout.md) · [流水](runs/T-20261126-paired-sig-closeout.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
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

本批次是 [`S2` 收官总计划](../../../plan/s2_closure_execution_plan.md) Wave 1 的配对比较收口，一单，与批次 [`B-20261126-wave1-tail`](../B-20261126-wave1-tail/plan.md)（`D287` → `P-29`）并行。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。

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
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261126-paired-sig-closeout · 配对 .jni/.jn 比较收口：D263 impl 形参约束、D264 .jn 重述 const/static 报 E0317（用户已裁定）、D265+D266 具体关联投影统一归一、D271 .jn 入口检查配对测试区

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-paired-sig-closeout.md) · [交接单](../../../handoff/T-20261126-paired-sig-closeout.md) · [详细流水](runs/T-20261126-paired-sig-closeout.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
