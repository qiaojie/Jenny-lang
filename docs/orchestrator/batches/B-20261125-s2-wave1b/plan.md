# 批次 `B-20261125-s2-wave1b` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261125-assoc-proj-category | 修复 D256 + D255 + D254：抽象关联类型投影的类别与约束判定统一（健全性 Major ×1） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/8） | orch/T-20261125-assoc-proj-category | [交接单](../../../handoff/T-20261125-assoc-proj-category.md) · [流水](runs/T-20261125-assoc-proj-category.md) |
| T-20261125-d258-paired-assoc-binding | 修复 D258：配对 .jni/.jn 的 impl 关联类型绑定不一致时报 E0114（类型健全 Major） | T-20261125-assoc-proj-category | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/8） | orch/T-20261125-d258-paired-assoc-binding | [交接单](../../../handoff/T-20261125-d258-paired-assoc-binding.md) · [流水](runs/T-20261125-d258-paired-assoc-binding.md) |
| T-20261125-d242-d245-decl-rules | 修复 D242 + D245 ②③：模式类型头不相容漏报、@tls static 误报 E0713/E0348、shared 静态漏查 Send | T-20261125-d258-paired-assoc-binding | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/8） | orch/T-20261125-d242-d245-decl-rules | [交接单](../../../handoff/T-20261125-d242-d245-decl-rules.md) · [流水](runs/T-20261125-d242-d245-decl-rules.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261125-assoc-proj-category | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md §“用户已定” | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P02 | T-20261125-assoc-proj-category | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md 第 65 行（ | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P03 | T-20261125-assoc-proj-category | 完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627：任务 T-20261125-assoc | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P04 | T-20261125-assoc-proj-category | 【流程摩擦·claude-acceptance·独立复核】交接单“用户已定”第 2 条要求验收线把规范口径的确认结果补记在该节，但编排模式只允许验收线追加交接单 | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P05 | T-20261125-assoc-proj-category | 【流程摩擦·claude-acceptance·独立复核】主控确定性门禁全绿、impact_scan 预测外变化为 0，却没能发现本单引入的视图容器健全性回归（ | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P06 | T-20261125-assoc-proj-category | 验收线退回（含健全性缺陷 2 个，自主返工）：R1（健全性回归）：修 borrow_cfg/types.ts#abstractNameMayBeView 的集合 | 高 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P07 | T-20261125-assoc-proj-category | 【流程摩擦·claude-acceptance·独立复核】交接单“需要停下来问”第 2 条要求保守误拒时停下来问，验收 SOP §5 第 4 条又只允许 1 轮 | 低 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P08 | T-20261125-assoc-proj-category | 返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr：本单修 D256（Major，健全性） | 高 | 已处理 | [issues/T-20261125-assoc-proj-category.md](issues/T-20261125-assoc-proj-category.md) | — |
| P09 | T-20261125-d258-paired-assoc-binding | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-d258-paired-assoc-binding.md § | 低 | 已处理 | [issues/T-20261125-d258-paired-assoc-binding.md](issues/T-20261125-d258-paired-assoc-binding.md) | — |
| P10 | T-20261125-d258-paired-assoc-binding | 完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分：任务 T-20261125-d258- | 低 | 已处理 | [issues/T-20261125-d258-paired-assoc-binding.md](issues/T-20261125-d258-paired-assoc-binding.md) | — |
| P11 | T-20261125-d258-paired-assoc-binding | 验收线退回：compiler/src/frontend/blueprint_signature.ts 的 ser() 具体投影分支：宿主规范化后等于当前 imp | 中 | 已处理 | [issues/T-20261125-d258-paired-assoc-binding.md](issues/T-20261125-d258-paired-assoc-binding.md) | — |
| P12 | T-20261125-d242-d245-decl-rules | 完成 D242 + D245 ②③ 第 0 步根因定位、正交扫描、导出副本全仓 impact_scan 预扫（4,876：B、C、D 三项（D245 ②③：`@ | 中 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P13 | T-20261125-d242-d245-decl-rules | 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 258726002 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定 | 高 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P14 | T-20261125-d242-d245-decl-rules | 查明主控 fuzz 种子 258726002 的类型缺陷系 compiler/tools/fuzz.ts:875（D25：主控用新种子 258726002 跑差 | 高 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P15 | T-20261125-d242-d245-decl-rules | 验收线在导出副本里改了 1 个允许范围之外的文件，已忽略不回写：docs/handoff/T-20261126-pattern-head-spec-backfi | 低 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P16 | T-20261125-d242-d245-decl-rules | 第 2 轮验收仍有健全性缺陷（1 个）：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 | 高 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P17 | T-20261125-d242-d245-decl-rules | 【流程摩擦·agy-code·编码与自检】编排器收缴验收产出提交 17001da2 / 要求交接单链接有效 / 该提交同步了交接单复核结论第 237 行指向 . | 低 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P18 | T-20261125-d242-d245-decl-rules | 【流程摩擦·claude-acceptance·独立复核】提示词允许验收线写 docs/handoff/**，编排器会回写到工作分支；但上一轮写入的新交接单 T | 低 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P19 | T-20261125-d242-d245-decl-rules | 验收线在导出副本里改了 1 个允许范围之外的文件，已忽略不回写：docs/handoff/T-20261126-pattern-head-spec-backfi | 低 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P20 | T-20261125-d242-d245-decl-rules | 第 3 轮复核：F1（模块限定访问静态）已修好，主控门禁全绿；但静态整体 return、闭包 own/copy 捕获三个：本单 D245 的 Q5 连带修复（用 | 高 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
| P21 | T-20261125-d242-d245-decl-rules | 预演合并冲突：orch/T-20261125-d242-d245-decl-rules 与最新 origin/develop 预演 --no-ff 合并时冲突， | 低 | 已处理 | [issues/T-20261125-d242-d245-decl-rules.md](issues/T-20261125-d242-d245-decl-rules.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261125-assoc-proj-category | 规范裁定：完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627 | 已拍板 | 选 A：按建议 | [decisions/T-20261125-assoc-proj-category_Q1.md](decisions/T-20261125-assoc-proj-category_Q1.md) |
| Q02 | T-20261125-assoc-proj-category | 返工上限：返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr | 已拍板 | 选 A：继续 | [decisions/T-20261125-assoc-proj-category_Q2.md](decisions/T-20261125-assoc-proj-category_Q2.md) |
| Q03 | T-20261125-d258-paired-assoc-binding | 规范裁定：完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分 | 已拍板 | 选 A：确认规范澄清稿 | [decisions/T-20261125-d258-paired-assoc-binding_Q1.md](decisions/T-20261125-d258-paired-assoc-binding_Q1.md) |
| Q04 | T-20261125-d242-d245-decl-rules | 规范裁定：完成 D242 + D245 ②③ 第 0 步根因定位、正交扫描、导出副本全仓 impact_scan 预扫（4,876 | 已拍板 | 选 A：是否可以让验收线开个小单把规范回填？ | [decisions/T-20261125-d242-d245-decl-rules_Q1.md](decisions/T-20261125-d242-d245-decl-rules_Q1.md) |
| Q05 | T-20261125-d242-d245-decl-rules | 范围变更：查明主控 fuzz 种子 258726002 的类型缺陷系 compiler/tools/fuzz.ts:875（D25 | 已拍板 | 选 A：好的 | [decisions/T-20261125-d242-d245-decl-rules_Q2.md](decisions/T-20261125-d242-d245-decl-rules_Q2.md) |
| Q06 | T-20261125-d242-d245-decl-rules | 健全性红线：第 2 轮验收仍有健全性缺陷（1 个） | 已拍板 | 选 A：再修一轮 | [decisions/T-20261125-d242-d245-decl-rules_Q3.md](decisions/T-20261125-d242-d245-decl-rules_Q3.md) |
| Q07 | T-20261125-d242-d245-decl-rules | 健全性红线：第 3 轮复核：F1（模块限定访问静态）已修好，主控门禁全绿；但静态整体 return、闭包 own/copy 捕获三个 | 已拍板 | 选 A：再修一轮 | [decisions/T-20261125-d242-d245-decl-rules_Q4.md](decisions/T-20261125-d242-d245-decl-rules_Q4.md) |
| Q08 | T-20261125-d242-d245-decl-rules | 运行异常：预演合并冲突 | 已拍板 | 选 A：2个任务并行必然导致台账号冲突，先处理一下冲突，再研究怎么改进流程 | [decisions/T-20261125-d242-d245-decl-rules_Q5.md](decisions/T-20261125-d242-d245-decl-rules_Q5.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的**健全性清障批**。上一批 [`B-20261122-s2-wave1`](../B-20261122-s2-wave1/plan.md) 7 张单都已完成，验收过程中查出几条老缺陷，根因和当时的单子不同，当时只登记、没修。本批把其中 3 条健全性 Major（`D256`、`D258`、`D242`）和相关的 Minor 一起修掉，再接着做 `S2.3-2` Arena 运行时。三单串行，每单都含**第 0 步先审方案再写**。实施模型 **`gemini-4-neon-high`**，独立验收模型 **`opus-high`**。第 1 单涉及面较广，实施时限放宽到 90 分钟、验收 60 分钟。复现探针在 [`docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/`](../../../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md)，都已在 `develop` @ `e433041b` 上复现。

#### 任务 1：`T-20261125-assoc-proj-category` —— 关联类型投影要和类型形参一样按约束判断（D256、D255、D254）

- **要解决什么问题？** 泛型代码里写 `T.Item` 这种“关联类型投影”时，编译器有三处判断不对：
  - **D256（健全性 Major）：** 把 `T.Item` 当成可以随便复制的平凡值。`T.Item` 实际是 `String` 时，同一个值 `own` 移交两次，编译器不报，运行时读到已移走的值；
  - **D255：** 判断“是不是视图”时只看名字最后一段 `Item`，碰巧同模块有个 `struct Item` 就会误报；
  - **D254：** `T.It.Item` 这种两层投影上调用方法，编译器找不到约束里的方法，误报。
- **打算怎么改？** 三条看起来是同一个原因：编译器缺一个“投影 → 它的约束”的共用入口，各处各自处理。第 0 步把所有按类型判断类别的地方列成表，逐个看它们怎么对待类型形参、`Self` 和投影，修成一处判断、各处共用；再做一张正交扫描表，把漏掉的格子找全。
- **会有什么影响？** 泛型体里对没写约束的 `T.Item` 复制或重复移交，会改报错（规范对没约束的类型形参本来就是这么要求的）；写了 `type Item: TrivialCopy` 的照常可以复制。实施方要先预扫全仓影响面。
- **开跑前需要你确认：** 规范 next/01 §4.1 写的是“没有约束的类型形参按最保守假设判断”，没有点名关联类型投影。本单按“**投影和类型形参同口径，约束取关联类型声明上写的约束**”来做，这是现有条文的直接推论，不新增规则。你同意的话验收线在交接单里补记。

#### 任务 2：`T-20261125-d258-paired-assoc-binding` —— 蓝图和实现的关联类型写得不一样时要报错（D258）

- **要解决什么问题？** 同一个 `impl`，`.jni` 蓝图里写 `type Item = str`，`.jn` 实现里写 `type Item = i64`，编译器不报。别的模块按蓝图当 `str` 用，检查全过，运行时类型错乱。
- **打算怎么改？** 在蓝图一致性检查里加上关联类型绑定这一项，不一致就在 `impl` 处报 `E0114`（蓝图签名不一致，已有的码）；比较方法签名前先把 `Self.Item` 按绑定展开。别名和原类型、泛型形参改名这些本来就算一致的写法不受影响。
- **开跑前需要你确认：** surface/02 §1 规定配对两侧“逐成分一致”，但列出的成分里没写关联类型绑定。本单按“关联类型绑定也是成分”处理，并在 surface/02 §1 和 next/08 `E0114` 行补一句说明（规范澄清，不新增码）。你同意的话验收线补记。

#### 任务 3：`T-20261125-d242-d245-decl-rules` —— 四个声明 / 模式规则层的小漏洞（D242、D245 ②③）

- **要解决什么问题？**
  - **D242：** `n` 是 `i64`，却写 `if n is Node { kind: k }`，编译器不报，运行时才发现执行不了；
  - **D245 ②：** `@tls static` 存 `BumpArena` 被误报 `E0713`（这个码只该管 `ThreadLocal<T>`）；经 `@tls static` 调只读方法误报 `E0348`；
  - **D245 ③：** 全局 `static` 写 `shared(mutex) Doc`，`Doc` 里有不能跨线程的 `BumpArena`，编译器没查出来（应报 `E0704`）。
- **打算怎么改？** 四项根因各自独立，规模都小。第 0 步先找规范出处定码（`D242` 找不到明文就停下问你），再按“被测类型 × 模式写法”“存储方式 × 访问方式”做正交扫描。`Send` 判断必须走已有的统一入口，不另写一份。
- **不动什么？** `jrt` 目前不支持 `@tls static`，本单不补，正例先跳过执行并登记台账。`D245` ① 随 P-35 废除品牌已不存在。

#### 本批次之后

- **`S2.3-2` Arena `jrt` 运行时**：单独一单，需要结构设计卡，交接单待起草。之后是 `S2.3-3` 矩阵 / Fuzz / 语料收口、`P-26`、`P-29`、Wave 1 出口核对。
- **仍开放、未进本批的**：`D249`～`D252`（Minor）、`D241`（随 `@spin`）、`D127` / `D232`（层 2）。

#### 详细文档链接
- 交接单：[T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md) · [T-20261125-d258-paired-assoc-binding.md](../../../handoff/T-20261125-d258-paired-assoc-binding.md) · [T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)
- 复现探针：[docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/](../../../design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md)
- 台账：[docs/ledger/compiler.md](../../../ledger/compiler.md)（`D242`、`D245`、`D254`～`D256`、`D258`）

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261125-assoc-proj-category · 修复 D256 + D255 + D254：抽象关联类型投影的类别与约束判定统一（健全性 Major ×1）

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-25 18:28:41 +09:00）

- **做了什么**：第 0 步设计卡和隔离原型全仓预扫已经完成并提交，三个问题的共同根因（抽象关联类型投影缺少统一的约束与类别判定入口）已完全摸清，全仓 4627 个文件预扫零误伤。停下来请您一次性拍板三件事：确认“抽象投影与类型形参同口径”的规范口径；决定多级投影语料 E0203-N43 是随统一语义改写为无 NonView 反例还是保留单级特判；确认 d254 复现文件在去掉推不出错误后改报局部视图逃逸错误是正确且必须保留的安全拦截。您确认推荐方案后可直接进入实现阶段，无需重跑第 0 步。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 35m15s · 测试耗时 0s · Token 968.3k（in 821.7k / out 146.6k / think 58.2k / cache 16.15M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261125-assoc-proj-category.md](../../../log/tasks/T-20261125-assoc-proj-category.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-25 18:30:39 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按建议。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q1.md](decisions/T-20261125-assoc-proj-category_Q1.md)

#### 步骤 3：编码与自检（2026-11-25 18:57:38 +09:00）

- **做了什么**：已经按您拍板的方案 A 完成了抽象关联类型投影类别、谓词和约束判定的统一实现，全部走单一入口、零临时补丁、零新增平行状态表，三个问题及同源的复合包装与多级签名归一漏洞都已彻底修好。全套 40 项回归、覆盖校验、3000 次新种子差分模糊测试和 4626 个文件的全仓影响面预检全部一次通过，健全性缺陷和预测外变化都是零，正例也都实跑通过。相关语料、单测、台账和文档均已提交收口，现自检通过，可以交独立验收线复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 26m56s · 测试耗时 0s · Token 281.6k（in 196.3k / out 85.3k / think 13.5k / cache 14.69M） · 2 轮
- **相关产出**：提交 `b9808b4c` · [docs/log/tasks/T-20261125-assoc-proj-category.md](../../../log/tasks/T-20261125-assoc-proj-category.md) · [docs/handoff/T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md)

#### 步骤 4：主控预检与全量回归（2026-11-25 19:02:51 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-assoc-proj-category。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m9s
- **相关产出**：提交 `d054acb3`

#### 步骤 5：独立验收（REWORK）（2026-11-25 19:17:56 +09:00）

- **做了什么**：这一单把 T.Item 这类关联类型统一按泛型形参的规则判定。泛型函数里的复制、重复移交、方法查找和同名结构体撞名都修好了，回归和 fuzz 全部通过。但验收自己写的探针查出问题：泛型容器用具体类型实例化以后（比如 Vec<E<C>>，C.Item 是 str），本单把基线原本能拦住的“视图放进容器”放行了，带检查运行直接报释放后使用。另外，同类写法把 String 当成可复制的情况也还没修；还有一处新增的误拒（泛型结构体字段写 T.Item 时，构造会报约束不满足）。所以退回返工。返工条目都很具体，不需要您裁定。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m19s · 测试耗时 5m44s · Token 5.62M（in 98 / out 41.5k / think 13.5k / cache 5.42M） · $3.19 · 52 轮
- **相关产出**：提交 `1489ac55` · [docs/tests/2026-11-25_assoc_proj_category_acceptance.md](../../../tests/2026-11-25_assoc_proj_category_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/h01_struct_field_proj_copy.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/h01_struct_field_proj_copy.jn)（共 61 个探针文件） · [docs/handoff/T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md)

#### 步骤 6：返工修改（第 1 轮）（2026-11-25 19:42:05 +09:00）

- **做了什么**：已按验收意见完成全部四项返工修复：补回具体泛型容器里视图关联类型投影的逃逸拦截，补齐具体实例化后容器值所有权与移动检查并同步更新歧义用例，消除了结构体字面量里关联类型投影字段的误报，同时补齐了多特征同名关联类型歧义失败关闭的测试覆盖。全部新增正反例、十组验收留出探针、六处撤回变异测试、全量回归、三千例新种子模糊测试及预检门禁均已通过，零健全性缺陷、零预期外影响。当前已提交至任务分支，处于待独立复核验收状态。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 24m6s · 测试耗时 0s · Token 817.5k（in 733.9k / out 83.7k / think 23.9k / cache 14.43M） · 3 轮
- **相关产出**：提交 `efb79161` · [docs/log/tasks/T-20261125-assoc-proj-category.md](../../../log/tasks/T-20261125-assoc-proj-category.md) · [docs/handoff/T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md)

#### 步骤 7：主控预检与全量回归（2026-11-25 19:47:15 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-assoc-proj-category。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m6s
- **相关产出**：提交 `5bdc2b9a`

#### 步骤 8：独立返工复核（NEED_HUMAN）（2026-11-25 20:00:37 +09:00）

- **做了什么**：这一轮返工把上次查出的问题都根本修好了：具体类型的视图塞进容器、把 String 当成可复制、构造结构体时误报约束不满足，现在都能正确处理。新补的 13 个探针（跨包同名、配对蓝图、泛型 impl 等）在健全性上全部正确。但还剩一个“拒多了”的小问题：泛型枚举的字段写 T.Item，实例化时用的类型同时实现了两个都带 Item 的 trait，编译器会分不清是哪个 Item，于是保守地禁止复制，哪怕规范上应该允许。这不会放过错误程序，全仓也没人这样写，但交接单规定这种情况要停下来问，自动返工也只剩零次，所以请您决定：登记留后续单、本单收尾（推荐），还是再返工一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m36s · 测试耗时 5m44s · Token 4.74M（in 46 / out 30.4k / think 8.2k / cache 4.64M） · $2.09 · 24 轮
- **相关产出**：提交 `64243c45` · [docs/tests/2026-11-25_assoc_proj_category_acceptance_rework.md](../../../tests/2026-11-25_assoc_proj_category_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r02_generic_impl_wrap_string.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r02_generic_impl_wrap_string.jn)（共 29 个探针文件） · [docs/handoff/T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md)

#### 步骤 9：人工决策 Q2（选 A）（2026-11-25 20:25:07 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q2.md](decisions/T-20261125-assoc-proj-category_Q2.md)

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-11-25 20:26:23 +09:00）

- **做了什么**：这一单通过验收。关联类型的三个问题都已从根上修好，其中包括会导致运行时“用了已经交出去的值”的严重问题；三轮共 39 个对抗探针和全部回归都通过，没有遗留安全漏洞。按您上一步的决定，剩下那个“两个 trait 都叫 Item 时编译器保守多拒”的小问题已登记为新问题 D259，留给后续单处理。这一轮代码没有改动，只做了核对和台账收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m12s · 测试耗时 0s · Token 1.73M（in 14 / out 7.3k / think 457 / cache 1.70M） · $0.66 · 9 轮
- **相关产出**：提交 `6fc712cf` · [docs/tests/2026-11-25_assoc_proj_category_acceptance_rework2.md](../../../tests/2026-11-25_assoc_proj_category_acceptance_rework2.md) · [docs/handoff/T-20261125-assoc-proj-category.md](../../../handoff/T-20261125-assoc-proj-category.md)

#### 步骤 11：合入前预演合并门禁（2026-11-25 20:36:05 +09:00）

- **做了什么**：在 orch/T-20261125-assoc-proj-category 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（40/40），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m38s
- **相关产出**：提交 `05072cb2`

#### 任务 T-20261125-d258-paired-assoc-binding · 修复 D258：配对 .jni/.jn 的 impl 关联类型绑定不一致时报 E0114（类型健全 Major）

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-25 22:11:04 +09:00）

- **做了什么**：第 0 步分析、设计卡和 4777 个文件的全仓影响面预扫已经做完并提交，确认了蓝图一致性检查漏掉关联类型绑定和没展开 Self.Item 的根因，同时也顺带查出两项范围外的既有漏比项并已登记新台账（D263 和 D264）留后续单。现在停下来请您一次性确认两件事：一是拍板 surface/02 和诊断注册表的澄清文案；二是确认把 trait impl 里没写 pub 的方法也纳入签名比对（否则像交接单示例里那样省略 pub 的方法根本走不到 Self.Item 比对，全仓预扫确认零误伤，只会让一条历史反例探针补报本就该报的错）。您选推荐方案 A 后可直接进入编码，不用重跑第 0 步。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m57s · 测试耗时 0s · Token 561.9k（in 460.7k / out 101.1k / think 52.4k / cache 11.04M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261125-d258-paired-assoc-binding.md](../../../log/tasks/T-20261125-d258-paired-assoc-binding.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-25 22:29:19 +09:00）

- **做了什么**：用户拍板选择 A（resume）：确认规范澄清稿。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d258-paired-assoc-binding_Q1.md](decisions/T-20261125-d258-paired-assoc-binding_Q1.md)

#### 步骤 3：编码与自检（2026-11-25 22:50:23 +09:00）

- **做了什么**：已按拍板的方案 A 修好配对蓝图与实现文件里关联类型绑定不一致漏报的问题，并同步补齐了规范澄清文字。现在不管是在同模块、跨模块还是跨包场景下，只要两边对同一个 impl 写了不同的关联类型绑定或方法签名展开后对不上，类型检查阶段就会直接报错拦截，不再放行到运行期崩溃；同时写别名、混写 Self.Item 与具体类型、泛型改名等合法写法都全部正常放行。全量 40 项回归、新种子 3000 次模糊测试、四刀撤回变异以及全仓 4777 个文件的影响面扫描全部通过且无预期外变化，自检完成，可以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m2s · 测试耗时 0s · Token 257.1k（in 204.6k / out 52.5k / think 12.0k / cache 7.82M） · 2 轮
- **相关产出**：提交 `b7ea7581` · [docs/log/tasks/T-20261125-d258-paired-assoc-binding.md](../../../log/tasks/T-20261125-d258-paired-assoc-binding.md) · [docs/handoff/T-20261125-d258-paired-assoc-binding.md](../../../handoff/T-20261125-d258-paired-assoc-binding.md)

#### 步骤 4：主控预检与全量回归（2026-11-25 22:55:57 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-d258-paired-assoc-binding。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m30s
- **相关产出**：提交 `93a288a9`

#### 步骤 5：独立验收（REWORK）（2026-11-25 23:11:11 +09:00）

- **做了什么**：这一单让编译器在 .jni 和 .jn 对同一个 impl 写了不同关联类型时报 E0114，原来的漏洞已经堵上：26 条独立探针里，基线漏掉的 15 种写法现在都能报出来，模糊测试和全量回归也没有发现新的健全性问题。不过把不带 pub 的 trait 方法纳入签名比较之后，在同一个 impl 里写 `Holder.Item` 和写 `str`（或 `Self.Item`）这种本来等价的写法会被误拒。这种程序以前能编译、能运行，属于本单造成的回退，所以退回返工。改法很局部，我在临时副本上试过，大约 8 行就能修好，不需要你再拍板。另外顺手记了两条老问题：D265（自由函数里写 `Holder.Item` 同样会误拒）和 G-38（impl 里多写 trait 没声明的关联类型，规范没规定该怎么处理），都留到后续单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m58s · 测试耗时 6m13s · Token 3.29M（in 64 / out 41.0k / think 13.0k / cache 3.10M） · $2.63 · 35 轮
- **相关产出**：提交 `a9875784` · [docs/tests/2026-11-25_d258_paired_assoc_binding_acceptance.md](../../../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs](../../../design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes.mjs) · [docs/handoff/T-20261125-d258-paired-assoc-binding.md](../../../handoff/T-20261125-d258-paired-assoc-binding.md)

#### 步骤 6：返工修改（第 1 轮）（2026-11-25 23:24:02 +09:00）

- **做了什么**：已按验收返工要求修好同一 impl 内部把具体投影和具体类型或 Self.Item 混写时误报的问题，把两处展开合并成了同一个带环路保护的共用入口，并补齐了无 pub 和 pub 方法在返回位、形参位的三组运行实测正例与对应撤回变异。验收留出的三组误拒探针现已全部转绿且真执行通过，自由函数反例保持报错，范围外的几个既有台账项均未顺手改动。导出副本上 41 项全量回归、3000 次新种子模糊测试、5 刀撤回变异和全仓 4777 个文件的影响面扫描全部通过，可以进入复核验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m49s · 测试耗时 0s · Token 113.4k（in 89.5k / out 23.8k / think 10.1k / cache 2.51M） · 3 轮
- **相关产出**：提交 `ef8b3807` · [docs/log/tasks/T-20261125-d258-paired-assoc-binding.md](../../../log/tasks/T-20261125-d258-paired-assoc-binding.md) · [docs/handoff/T-20261125-d258-paired-assoc-binding.md](../../../handoff/T-20261125-d258-paired-assoc-binding.md)

#### 步骤 7：主控预检与全量回归（2026-11-25 23:29:44 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261125-d258-paired-assoc-binding。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m38s
- **相关产出**：提交 `c5ff7e86`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-11-25 23:39:54 +09:00）

- **做了什么**：上一轮退回的问题已经修好：同一个 impl 里把 `Holder.Item` 和 `str` 或 `Self.Item` 混着写，这种本来等价的写法不再被误报，程序也能正常运行。实施方把两种展开合成了一个入口，没有打补丁，我把这段逻辑撤掉之后对应的测试会变红，说明测试确实锁住了它。复核时还发现一个老问题：一个类型实现了两个都带 `Item` 的 trait，在 .jni 里写 `Holder.Item` 时，声明处不会报歧义，要到别的模块使用它时才报错。基线也是这样，不会放行错误的程序，已登记为 D266，留到后续单处理。本单放行。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m34s · 测试耗时 6m32s · Token 2.00M（in 22 / out 16.8k / think 3.7k / cache 1.94M） · $1.09 · 12 轮
- **相关产出**：提交 `89f1f8e6` · [docs/tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md](../../../tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes_rework.mjs](../../../design/archive/v0.2-acceptance-probes/2026-11-25_d258_paired_assoc_binding_probes/run_probes_rework.mjs) · [docs/handoff/T-20261125-d258-paired-assoc-binding.md](../../../handoff/T-20261125-d258-paired-assoc-binding.md)

#### 步骤 9：合入前预演合并门禁（2026-11-25 23:50:02 +09:00）

- **做了什么**：在 orch/T-20261125-d258-paired-assoc-binding 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（40/40），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 10m3s
- **相关产出**：提交 `b65d9638`

#### 任务 T-20261125-d242-d245-decl-rules · 修复 D242 + D245 ②③：模式类型头不相容漏报、@tls static 误报 E0713/E0348、shared 静态漏查 Send

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-26 01:42:44 +09:00）

- **做了什么**：这一步把四个子问题都查透并用隔离原型扫完了全仓四千八百多个文件，没有发现任何误拒。后三项关于线程局部静态变量和共享静态变量的规范都写得很清楚，可以直接修；但第一项“模式匹配类型头不相容”在规范里缺少总条款，遇到句柄、动态特征对象、泛型形参和嵌套盒这几种边界时应该报哪个错没有明文。按交接单要求不能自己拍脑袋定规则，所以先停下来把五个小口径打包请你一次拍板，顺便也报了两处扫描中发现的静态变量只读漏洞。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m54s · 测试耗时 0s · Token 505.8k（in 423.0k / out 82.7k / think 34.0k / cache 8.48M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-26 01:47:51 +09:00）

- **做了什么**：用户拍板选择 A（resume）：是否可以让验收线开个小单把规范回填？。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d242-d245-decl-rules_Q1.md](decisions/T-20261125-d242-d245-decl-rules_Q1.md)

#### 步骤 3：编码与自检（2026-11-26 02:18:07 +09:00）

- **做了什么**：已经按您拍板的口径完成 D242 和 D245 ②③ 的全部修复，并顺手补齐了静态变量赋值误报和 own/drop 漏报问题，同时新增 51 条覆盖各类边界与跨包场景的测试用例。提交态下全量 41 项回归、3000 次模糊测试、5 刀撤回变异和 preflight 8 项核查全部通过，没有任何反补丁指标增长或预测外影响。关于您提到的规范回填：本单按约定没有改动规范正文，完全可以在独立验收通过后由验收线另开一个小单，把这次拍板的模式匹配边界口径补进规范里。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 30m13s · 测试耗时 0s · Token 392.5k（in 301.9k / out 90.6k / think 27.7k / cache 18.07M） · 2 轮
- **相关产出**：提交 `694ad11d` · [docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 4：主控预检与全量回归（2026-11-26 02:23:40 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-d242-d245-decl-rules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m29s
- **相关产出**：提交 `aa10b82e`

#### 步骤 5：返工修改（第 1 轮）（待用户裁定）（2026-11-26 02:34:34 +09:00）

- **做了什么**：查清楚了，种子 258726002 报的这条“类型缺陷”不是编译器写坏了，而是模糊测试工具 fuzz.ts 自己漏过滤了一批历史测试目录导致的假警报。真实编译器不管在老基线还是本单代码上，都会正确拦住这段代码并报 4 个错；只是 fuzz.ts 在上一次修 D253 时只过滤了“多个 .jn 文件”的目录，漏掉了 E0207-P24 这种“一个 .jn 配一个兄弟 .jni”的 9 个目录。我已经用导出副本实测过，只要把那行过滤条件改成按模块名去重，种子 258726002 立刻 0 缺陷通过；因为 fuzz.ts 不在本单原范围里，请您拍板是授权本单顺手补上并登记台账，还是不改工具直接进独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m46s · 测试耗时 0s · Token 87.7k（in 71.8k / out 15.9k / think 7.9k / cache 3.11M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 6：人工决策 Q2（选 A）（2026-11-26 02:35:51 +09:00）

- **做了什么**：用户拍板选择 A（resume）：好的。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d242-d245-decl-rules_Q2.md](decisions/T-20261125-d242-d245-decl-rules_Q2.md)

#### 步骤 7：返工修改（第 1 轮）（2026-11-26 02:44:04 +09:00）

- **做了什么**：已按您 Q2 拍板补齐模糊测试工具的兄弟蓝图目录过滤并新登记台账 D271，精准移出 9 个含兄弟 .jni 的多模块目录、保留全部 79 个配对单模块目录。导出副本提交态下重跑主控原种子 258726002 已完全归零（内存 0 / 类型 0），撤回该行过滤会立即复现原 E0207-P24 假警报，且 41 项全量回归与 preflight 8 项核查全部通过。现已补齐返工日志与交接汇总，可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m10s · 测试耗时 0s · Token 52.0k（in 40.6k / out 11.4k / think 2.8k / cache 1.94M） · 4 轮
- **相关产出**：提交 `e87c036a` · [docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 8：主控预检与全量回归（2026-11-26 02:49:29 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-d242-d245-decl-rules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m22s
- **相关产出**：提交 `331ebe59`

#### 步骤 9：独立返工复核（REWORK）（2026-11-26 03:04:45 +09:00）

- **做了什么**：这一单修的四个问题基本都修对了：模式类型头不相容现在会报错，@tls static 不再误报，全局共享静态也开始检查 Send。撤回修复的变异测试全部变红，我另写的留出探针也都符合预期。问题出在您 Q5 批准一并修的“静态变量不准改、不准拿走”：用 `pkga.T_DOC` 或 `ext.T_DOC` 这种“模块名.变量名”的写法去改或拿走静态变量，现在仍然不报错，可能导致同一份数据被释放两次；改成先导入再直接写变量名就能正确报错。原因很清楚，修起来也是局部改动，所以退回实施线补上。另外按您的备注，我开了一个小单，等这一单合并后把 Q1–Q5 的裁定写进规范。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m6s · 测试耗时 6m7s · Token 5.89M（in 98 / out 45.8k / think 13.7k / cache 5.67M） · $3.42 · 52 轮
- **相关产出**：提交 `17001da2` · [docs/tests/2026-11-25_d242_d245_decl_rules_acceptance_rework.md](../../../tests/2026-11-25_d242_d245_decl_rules_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-25_d242_d245_rework_probes/README.md)（共 70 个探针文件） · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 10：人工决策 Q3（选 A）（2026-11-26 11:45:57 +09:00）

- **做了什么**：用户拍板选择 A（resume）：再修一轮。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d242-d245-decl-rules_Q3.md](decisions/T-20261125-d242-d245-decl-rules_Q3.md)

#### 步骤 11：返工修改（第 2 轮）（2026-11-26 12:04:22 +09:00）

- **做了什么**：已按您 Q3 拍板修完独立验收查出的 F1 漏路径：现在不管通过跨包还是同包兄弟模块限定名访问静态变量，字段赋值、整体赋值、mut self、显式 own 和 own self 都能按声明身份准确拦住，也不会和同名局部变量串名。已补齐 11 条跨包与同包语料，两刀撤回变异让全部 10 条新反例变红，验收留出探针 c5～c13 也已逐条精准命中。导出副本提交态下 41 项全量回归、新种子 3000 次模糊测试、反补丁零增量和 preflight 8 项核查全部通过，可以进入独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m22s · 测试耗时 0s · Token 759.9k（in 705.7k / out 54.2k / think 28.8k / cache 9.33M） · 5 轮
- **相关产出**：提交 `95c07410` · [docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 12：主控预检与全量回归（2026-11-26 12:10:04 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-d242-d245-decl-rules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m37s
- **相关产出**：提交 `6016a1c0`

#### 步骤 13：独立验收（健全性缺陷待用户裁定）（2026-11-26 12:23:27 +09:00）

- **做了什么**：上一轮退回的问题已修好：通过“模块名.静态变量”去改写或拿走静态变量，现在会报错，门禁和模糊测试也全部通过。但我换了几种写法继续试，又找到三处同样的漏洞：直接 return 一个静态变量、在闭包里用 own 或 copy 捕获它，都不报错，而对普通只读参数这么写是会报错的。这已经是连续第二轮在同一条规则上查出漏洞。根子在于检查器没有把静态变量当成一个“只读绑定”来管，只能一个入口一个入口地补，所以我建议这次统一改结构，而不是再补三个点，请您拍板。另外我登记了一个与本单无关的老问题 D272，并重新放回了上一轮没回写成功的规范回填小单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m52s · 测试耗时 6m28s · Token 6.31M（in 58 / out 32.1k / think 7.3k / cache 6.04M） · $3.79 · 30 轮
- **相关产出**：提交 `33b397d0` · [docs/tests/2026-11-26_d242_d245_decl_rules_acceptance_rework.md](../../../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework2_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework2_probes/README.md)（共 21 个探针文件） · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 14：人工决策 Q4（选 A）（2026-11-26 12:32:11 +09:00）

- **做了什么**：用户拍板选择 A（resume）：再修一轮。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d242-d245-decl-rules_Q4.md](decisions/T-20261125-d242-d245-decl-rules_Q4.md)

#### 步骤 15：返工修改（第 3 轮）（2026-11-26 12:46:12 +09:00）

- **做了什么**：已按您 Q4 拍板的结构方案彻底修完 F2：现在所有静态变量在函数进入时就统一登记为作用域表里的只读、非拥有绑定，之前分散在四处的特判已全部撤掉，整体 return、闭包 own 捕获、闭包 copy 捕获等所有入口自然沿用只读形参的同一套检查规则。补齐了 10 条覆盖本地、成员导入、模块限定及近邻正例的语料，撤回这一层静态绑定后 21 条静态反例全部变红，第 3 轮留出探针也已 100% 对齐只读形参。导出副本下 41 项回归、新种子 3000 次模糊测试、反补丁零增量和 preflight 8 项核查全部通过，可以进入独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m58s · 测试耗时 0s · Token 128.6k（in 93.5k / out 35.1k / think 13.8k / cache 8.87M） · 6 轮
- **相关产出**：提交 `2204cef3` · [docs/log/tasks/T-20261125-d242-d245-decl-rules.md](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 16：主控预检与全量回归（2026-11-26 12:51:51 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261125-d242-d245-decl-rules。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m36s
- **相关产出**：提交 `7d433ce6`

#### 步骤 17：独立返工复核（PASS_WITH_NOTES）（2026-11-26 13:03:05 +09:00）

- **做了什么**：这一轮改的是根子：检查器现在把静态变量当成“只读、不归你所有”的变量来管，之前那种漏一个写法补一个的问题没有了。我把前三轮找到的漏洞写法全部重跑，又加了 8 个新写法，结果都对，对普通只读参数会报的错，对静态变量也照样报，门禁和模糊测试也全部通过，所以这一单通过。另外这次改动顺手修好了闭包 `fn[own x = 变量]` 写法的一个老漏洞，但目前只有静态写法有测试兜底，我登记成 D273 后续补测试。规范回填小单的交接单两次都没能保存下来，我把草稿放进了验收报告附录，请据此开单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m52s · 测试耗时 6m19s · Token 4.57M（in 32 / out 20.7k / think 4.3k / cache 4.49M） · $1.78 · 17 轮
- **相关产出**：提交 `88b201bb` · [docs/tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md](../../../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework3_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_d242_d245_rework3_probes/README.md)（共 19 个探针文件） · [docs/handoff/T-20261125-d242-d245-decl-rules.md](../../../handoff/T-20261125-d242-d245-decl-rules.md)

#### 步骤 18：合入前门禁（预演合并冲突）（2026-11-26 13:03:10 +09:00）

- **做了什么**：预演合并冲突（4 个文件）
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1s

#### 步骤 19：人工决策 Q5（选 A）（2026-11-26 13:08:03 +09:00）

- **做了什么**：用户拍板选择 A（hold）：2个任务并行必然导致台账号冲突，先处理一下冲突，再研究怎么改进流程。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d242-d245-decl-rules_Q5.md](decisions/T-20261125-d242-d245-decl-rules_Q5.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261125-assoc-proj-category · 修复 D256 + D255 + D254：抽象关联类型投影的类别与约束判定统一（健全性 Major ×1）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h15m（Agent 1h44m + 测试 31m21s）
- **累计 Token 与费用**：agy 2.07M · claude 12.08M ($5.94)
- **详细文档**：[任务日志](../../../log/tasks/T-20261125-assoc-proj-category.md) · [交接单](../../../handoff/T-20261125-assoc-proj-category.md) · [详细流水](runs/T-20261125-assoc-proj-category.md)
- **需你留意的任务事项（共 3 项）**：
  - 编写多级投影正例 E0203-P14 时顺手发现 impl 签名校验 keyNorm 仅归一单级 Self.X、未归一多级 Self.It.Item，已复用 resolveAssocChain 一并根治。
  - 将 borrow_cfg/types.ts#abstractCoreBounds 限定为仅对当前作用域类型形参根（scope.allTypeParams）生效后，未归一具体投影 E0345-N320 不再叠报 E0211，全仓 impact_scan 精确收敛到 d254/d255/d256 三份复现探针。
  - 新增台账 D259（Minor，误拒）：借用层的泛型类型字段投影没有记录所属 trait，宿主或形参同时满足两个都声明 Item 的 trait 时，复制误报 E0211（探针 r07 / r07d）；用户 Q2 选 A，定登记留后续单。
- **流程摩擦（供后续优化流程，共 5 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md §“用户已定”第 35 行注明规范口径开跑前请用户确认且第 78 行要求未确认时发 NEED_HUMAN，但编排器在确认结果未补记进交接单的情况下已启动 STEP0_IMPL；本轮完成全部第 0 步设计卡与隔离原型实测并提交日志后，合并所有待裁定项一次性发出 NEED_HUMAN。
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md 第 65 行（要求 E0203-N30～N44 结论不变）及 docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md（预期 d254.jn 零错误）与“单级/多级投影统一入口”及 core/03 §3.3 视图逃逸健全性存在实质冲突；本轮未擅自改写语料或加特判，已附完整实测证据交由 NEED_HUMAN 裁定。
  - 【流程摩擦·claude-acceptance·独立复核】交接单“用户已定”第 2 条要求验收线把规范口径的确认结果补记在该节，但编排模式只允许验收线追加交接单末尾的结论；已改为在验收报告 §2 和交接单 `## 验收结论` 里补记 Q1 确认结果，原节不动。
  - 【流程摩擦·claude-acceptance·独立复核】主控确定性门禁全绿、impact_scan 预测外变化为 0，却没能发现本单引入的视图容器健全性回归（全仓没有对应样本），只能靠留出探针发现；已在返工条目里要求补语料，作为门禁覆盖面的提醒上报。
  - 【流程摩擦·claude-acceptance·独立复核】交接单“需要停下来问”第 2 条要求保守误拒时停下来问，验收 SOP §5 第 4 条又只允许 1 轮自动返工，但 SOP 只为健全性缺陷规定了第 2 轮熔断去向，“第 2 轮出现非健全性的本单误拒”该怎么处理没有写；我按交接单给 NEED_HUMAN，gate_type 选 REWORK_LIMIT。

#### T-20261125-d258-paired-assoc-binding · 修复 D258：配对 .jni/.jn 的 impl 关联类型绑定不一致时报 E0114（类型健全 Major）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h40m（Agent 1h6m + 测试 33m55s）
- **累计 Token 与费用**：agy 932.4k · claude 5.29M ($3.72)
- **详细文档**：[任务日志](../../../log/tasks/T-20261125-d258-paired-assoc-binding.md) · [交接单](../../../handoff/T-20261125-d258-paired-assoc-binding.md) · [详细流水](runs/T-20261125-d258-paired-assoc-binding.md)
- **需你留意的任务事项（共 9 项）**：
  - 第 0 步成分清扫新登记 2 条范围外基线 Minor 台账 D263（配对 impl 类型形参约束不一致）与 D264（配对 const/static 声明不一致），留后续单排期，本单未扩大范围。
  - 同源收口了蓝图比对中的 3 处关联类型投影与 trait 方法缺口（省略 pub/pkg 的 trait impl 方法纳入签名比对、具体投影尾段保真、抽象形参投影首段归一），全仓 4777 文件 impact_scan 零预测外变化，仅历史反例探针 e07_trait_impl_method_sig 按预测补报 E0114。
  - 多级关联类型投影 Self.It.Item 仅展开首跳并保留尾段，不另建平行匹配引擎跨其他 impl 折叠为最终具体类型（按失败关闭报 E0114，无健全性风险）。
  - 严格遵守返工范围边界：自由函数具体投影反例 E0114-N33 保持 E0114，未触碰范围外既有台账 D265（自由函数/其他 impl 宿主的具体投影归一，探针 L15）、规范缺口 G-38（探针 X02）及第 0 步登记的 D263/D264。
  - 全仓 4777 文件 impact_scan 零预测外变化，预测清单仍仅含历史反例探针 e07_trait_impl_method_sig 的 case.jni/case.jn。
  - 新登记 D266（Minor，基线既有，范围外）：配对 .jni 签名中有歧义的具体投影 Holder.Item（宿主有两个同名关联类型）在声明处不报错，只在跨模块使用处失败关闭报 E0345；建议与 D265 同单处理。
  - 首轮登记的 D265（自由函数 / 其他 impl 宿主的具体投影误拒）和 G-38（impl 写 trait 未声明的关联类型，规范未定）仍开放。
  - 范围外的 D263（impl 形参约束）、D264（const/static）和门禁内 DelegateClause 的配对比较仍缺，留后续单。
  - 实施方自报 regress --full 41/41，与主控的 40/40 只是计数口径不同（主控分项 E1～E40 加 E16x 共 41 项），没有失败项。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-d258-paired-assoc-binding.md §“用户已定”第 38 行要求规范口径开跑前由用户确认并由验收线补记在该节，且 §“需要停下来问”第 77 行要求未确认时发 NEED_HUMAN，但编排器在确认结果未落盘交接单前已启动 STEP0_IMPL（且 docs/rules/agent_collaboration.md §4 禁止验收线回改交接单前文）；本轮完整提交第 0 步设计卡、正交实测与全仓预扫后，合并待确认项一次性发 NEED_HUMAN 交由决策单记录。

#### T-20261125-d242-d245-decl-rules · 修复 D242 + D245 ②③：模式类型头不相容漏报、@tls static 误报 E0713/E0348、shared 静态漏查 Send

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h53m（Agent 2h6m + 测试 47m3s）
- **累计 Token 与费用**：agy 1.93M · claude 16.77M ($8.99)
- **详细文档**：[任务日志](../../../log/tasks/T-20261125-d242-d245-decl-rules.md) · [交接单](../../../handoff/T-20261125-d242-d245-decl-rules.md) · [详细流水](runs/T-20261125-d242-d245-decl-rules.md)
- **需你留意的任务事项（共 17 项）**：
  - 建议独立验收通过后由验收线开立轻量规范回填小单，将本次 Q1–Q4 拍板的模式类型头相容通用条文、handle/dyn/类型形参报 E0345 及 heap/borrow 嵌套与异型口径补入 core/01 §1.4、next/00 §5.1 与 next/05。
  - 按 Q5 拍板顺手根治了静态绑定赋值（由 E0348 修正为 E0106）及对 static/@tls static 显式 own/drop/own self 漏报（修正为 E0211）的同源问题。
  - 第 0 步新登记范围外台账 2 条：D269（jrt 未实现 StaticDecl 代码生成，static/@tls static 正例沿用 exec: skip）与 D270（@tls static 漏查 TreeOnly 载荷报 E0335）。
  - 能力面提醒：effect_inferencer.ts 已记录 @tls static 的 AccessDomainLocal 事实，但 WorkPool.spawn_parallel 的 E0704 投递拦截全仓尚未实现，属 next/02 并发投递入口后续排期。
  - 按用户 Q2 拍板选 A 顺手修复 compiler/tools/fuzz.ts:875（原 D253 遗漏）并新登记台账 D271（待验收）：按去后缀主干数 > 1 移出 9 个含兄弟 .jni 目录种子（种子池 1984 → 1975），保留全部 79 个同主干配对 .jn+.jni 目录种子。
  - 建议独立验收通过后由验收线开立轻量规范回填小单，将本次 Q1–Q4 拍板的模式类型头相容边界口径补入 core/01 §1.4、next/00 §5.1 与 next/05。
  - 第 0 步新登记范围外台账 2 条仍开放：D269（jrt 未实现 StaticDecl 代码生成）与 D270（@tls static 漏查 TreeOnly 载荷报 E0335）；WorkPool.spawn_parallel 投递检查属 next/02 后续排期。
  - 验收线在导出副本里改了 1 个允许范围之外的文件，已忽略不回写：docs/handoff/T-20261126-pattern-head-spec-backfill.md
  - 返工 2 顺手在 ownership_checker.ts copyPlace 中同步补齐了对 UniqueMove 静态绑定隐式复制报 E0211 的防线（与 own/drop/own self 同源）。
  - 独立验收已应用户 Q1 备注开立规范回填小单 T-20261126-pattern-head-spec-backfill（本单合入后开工）；范围外台账 D269（jrt 无 StaticDecl）与 D270（@tls 漏查 TreeOnly E0335）仍开放。
  - 返工 3 按 Q4 选 A 彻底撤除 ownership_checker.ts 内四处 model.statics 特判，全文件仅在 checkFn 入口将 model.statics 统一登记为只读、非拥有绑定（isStatic: true，origin 记 static，captureGuard 放行不误报 E0212）。
  - 范围外基线问题 D269（jrt 无 StaticDecl）、D270（@tls 漏查 TreeOnly E0335）与第 3 轮验收新登记的 D272（val 解构 own 字段模式漏报 E0211）保持开放，均不在本单范围。
  - 新登记 D273（Minor）：返工 3 把带初值的 own 捕获 fn[own x = 位置] 改为按移交处理，顺带改正了基线漏报（拥有局部移交后再用现报 E0201，只读形参现报 E0211）；但非静态写法没有语料锁定，任务日志也没写明这一作用面。
  - D272（val 解构 own 字段模式从只读形参或静态移出时漏报 E0211）仍开放，属基线既有，与本单无关。
  - D269（jrt 不支持 StaticDecl）与 D270（@tls static 没查 TreeOnly）仍开放；本单所有 static 语料都是 exec: skip，执行层覆盖为 0。
  - 规范回填小单 T-20261126-pattern-head-spec-backfill 仍待开立：验收线新建的交接单两轮都没有回写，草稿放在验收报告 2026-11-26_d242_d245_decl_rules_acceptance_rework2.md 附录 A。
  - 新增拒绝面：UniqueMove 静态按值读出、整体返回、copy 捕获报 E0211 / E0225，对静态写 own（含 shared 静态）报 E0211；口径都与只读形参一致，主控 impact_scan 零预测外变化。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·编码与自检】编排器收缴验收产出提交 17001da2 / 要求交接单链接有效 / 该提交同步了交接单复核结论第 237 行指向 ./T-20261126-pattern-head-spec-backfill.md 但未将该新交接单文件纳入本单分支，致 docs_audit.ts 报 1 处失效链接 / 实施线按边界未改验收方结论正文，已在日志 §10 与本回执如实上报。
  - 【流程摩擦·claude-acceptance·独立复核】提示词允许验收线写 docs/handoff/**，编排器会回写到工作分支；但上一轮写入的新交接单 T-20261126-pattern-head-spec-backfill.md 在本轮导出副本里不存在，说明回写白名单实际只收本单交接单，或漏了回写。本轮已重新写入同一文件，请核对编排器白名单口径。
<!-- ORCH:END:human_summary -->
