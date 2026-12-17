# 批次 `B-20261216-baseline-d494-d495-d496` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261216-d494-alias-head-args | D494：指向已实例化泛型的别名作类型头保留类型实参（双后端闭环） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-d494-alias-head-args | [交接单](../../../handoff/T-20261216-d494-alias-head-args.md) · [流水](runs/T-20261216-d494-alias-head-args.md) |
| T-20261216-d495-fn-type-impl-overlap | D495：impl 目标重叠判定与诊断打印计入函数类型形参模态与错误域 | T-20261216-d494-alias-head-args | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-d495-fn-type-impl-overlap | [交接单](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md) · [流水](runs/T-20261216-d495-fn-type-impl-overlap.md) |
| T-20261216-d496-trait-const-param-rebind | D496：Trait 继承契约补齐方法级常量泛型形参按位置重绑定 | T-20261216-d495-fn-type-impl-overlap | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-d496-trait-const-param-rebind | [交接单](../../../handoff/T-20261216-d496-trait-const-param-rebind.md) · [流水](runs/T-20261216-d496-trait-const-param-rebind.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261216-d494-alias-head-args | 种子 862887001 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P02 | T-20261216-d494-alias-head-args | 验收线退回（含健全性缺陷 1 个，自主返工）：F1（健全性）：在 compiler/src/verify/borrow_cfg/types.ts 的 assoc | 高 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P03 | T-20261216-d494-alias-head-args | 返工复核不通过，待用户裁定。首轮 25 格不符全部修好，主控门禁全绿；但验收线新增 53 格后，待验树 128 格仍有 ：本单让“指向已实例化泛型的别名”可以作 | 高 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P04 | T-20261216-d494-alias-head-args | claude 调用超时（3600 秒（含宽限 30m 无操作））：阶段 ACCEPTING 里 claude 超过 3600 秒（含宽限 30m 无操作）仍未返 | 中 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P05 | T-20261216-d494-alias-head-args | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器单次验收调用上限为 3600 秒，而确认“全量门禁也锁不住”需在变异副本上再跑一次约  | 低 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P06 | T-20261216-d494-alias-head-args | 验收线退回（验收线判定可自动返工（test_gap，非同根因）：实现已用 258 格探针核对正确、无健全性缺陷，只缺三处测试锁和一处文字更正，返工条目已写明用例 | 高 | 已处理 | [issues/T-20261216-d494-alias-head-args.md](issues/T-20261216-d494-alias-head-args.md) | — |
| P07 | T-20261216-d495-fn-type-impl-overlap | 验收线退回（含健全性缺陷 1 个，自主返工）：F1（健全性，本单引入）：fn(mut []i64)（可变切片类型）与 fn(mut ([]i64))（mut 模 | 高 | 已处理 | [issues/T-20261216-d495-fn-type-impl-overlap.md](issues/T-20261216-d495-fn-type-impl-overlap.md) | — |
| P08 | T-20261216-d495-fn-type-impl-overlap | 首轮退回的 F1～F4 全部修好、首轮 46 格计分探针全部符合、门禁 52/52；复核新增 23 格有 5 格不符，同：本单让只在形参模态（只读 / mut  | 低 | 已处理 | [issues/T-20261216-d495-fn-type-impl-overlap.md](issues/T-20261216-d495-fn-type-impl-overlap.md) | — |
| P09 | T-20261216-d495-fn-type-impl-overlap | claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。 | 低 | 已处理 | [issues/T-20261216-d495-fn-type-impl-overlap.md](issues/T-20261216-d495-fn-type-impl-overlap.md) | — |
| P10 | T-20261216-d495-fn-type-impl-overlap | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收会话中途被误杀（退出码 143，决策 Q2 已处理），入库探针的全量重跑被打断，恢复后从 | 低 | 已处理 | [issues/T-20261216-d495-fn-type-impl-overlap.md](issues/T-20261216-d495-fn-type-impl-overlap.md) | — |
| P11 | T-20261216-d496-trait-const-param-rebind | 验收线退回：R1：compiler/src/sema/type_subst.ts 的 rebindTraitContractExpr 在 IdentExpr 分 | 低 | 已处理 | [issues/T-20261216-d496-trait-const-param-rebind.md](issues/T-20261216-d496-trait-const-param-rebind.md) | — |
| P12 | T-20261216-d496-trait-const-param-rebind | 种子 862887021 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验 | 高 | 已处理 | [issues/T-20261216-d496-trait-const-param-rebind.md](issues/T-20261216-d496-trait-const-param-rebind.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261216-d494-alias-head-args | 健全性红线：返工复核不通过，待用户裁定。首轮 25 格不符全部修好，主控门禁全绿；但验收线新增 53 格后，待验树 128 格仍有  | 已拍板 | 选 A：按推荐 | [decisions/T-20261216-d494-alias-head-args_Q1.md](decisions/T-20261216-d494-alias-head-args_Q1.md) |
| Q02 | T-20261216-d494-alias-head-args | 运行异常：claude 调用超时（3600 秒（含宽限 30m 无操作）） | 已拍板 | 选 A：继续 | [decisions/T-20261216-d494-alias-head-args_Q2.md](decisions/T-20261216-d494-alias-head-args_Q2.md) |
| Q03 | T-20261216-d495-fn-type-impl-overlap | 返工上限：首轮退回的 F1～F4 全部修好、首轮 46 格计分探针全部符合、门禁 52/52；复核新增 23 格有 5 格不符，同 | 已拍板 | 选 A：再修一轮 | [decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md](decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md) |
| Q04 | T-20261216-d495-fn-type-impl-overlap | 运行异常：claude 回执无法解析 | 已拍板 | 选 A：误杀SIGTERM恢复验收 | [decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md](decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：清理 `S3-Spin-4` 验收过程中挖出的 3 条独立于 `.jni`/`.jn` 声明重构的主干基线缺陷——🔴 Major **`D494`**（指向已实例化泛型的别名作类型头丢实参）、🟡 Minor **`D495`**（`impl` 重叠判定忽略函数类型形参模态与错误域）、🟡 Minor **`D496`**（Trait 继承契约未重绑方法级 `const` 形参）。
- **启动前提**：等待 `B-20261216-front-r0-r1` 的第 1 单 **`R0`**（`T-20261216-front-r0-ledger-stdmath`）合入 `develop`（将 `D494`–`D496` 台账卡片与复现探针迁回主线）后即可起跑，与 `R1-1`/`R1-2` 物理零文件重叠。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261216-d494-alias-head-args · D494：指向已实例化泛型的别名作类型头保留类型实参（双后端闭环）

#### 步骤 1：编码与自检（2026-12-17 12:52:19 +09:00）

- **做了什么**：之前写类型别名指向已填好参数的泛型结构体时，编译器在查关联常量和关联函数时会把尖括号里的类型参数弄丢，导致该报错的静默拿错别的特化值、两个不相交特化互相打架，或者参考执行里找不到泛型常量。这次把类型头解析统一改成了保留完整展开后的类型实参，让检查器、常量求值和两个后端都按同一个精确类型去挑对应的实现块，并顺手把同根的别名调泛型构造函数误报问题一起修好了。全部 52 项回归、双后端差分、新种子模糊测试和 5 刀撤回变异都已跑通，台账和文档已收齐，现交付独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m14s · 测试耗时 48m42s · Token 1.07M（in 917.3k / out 148.6k / think 65.7k / cache 29.64M） · 1 轮
- **相关产出**：提交 `51a3fa17` · [docs/log/tasks/T-20261216-d494-alias-head-args.md](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-17 12:52:43 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 fb1e561a 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d494-alias-head-args。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `c1580450`

#### 步骤 3：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-17 12:56:35 +09:00）

- **做了什么**：新种子 862887001 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 4：独立验收（REWORK）（2026-12-17 13:26:43 +09:00）

- **做了什么**：这一单要修的是：给泛型类型起别名后，通过别名取常量或调函数会找错对象。主要场景确实修好了，自动门禁也全绿。但我另写的测试发现，通过别名调函数时，编译器不检查内存所有权；有些程序以前会被误拒，现在放行了，实际运行会访问已释放的内存。另外还有一处会悄悄算错常量，一处让原来能编译的 C 后端程序编译失败。三处原因都已查清，改动范围不大，所以退回实施线再修一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 30m4s · 测试耗时 3m47s · Token 4.34M（in 48 / out 58.5k / think 11.1k / cache 4.02M） · $4.04 · 47 轮
- **相关产出**：提交 `a8efdb07` · [docs/tests/2026-12-17_d494_alias_head_args_acceptance.md](../../../tests/2026-12-17_d494_alias_head_args_acceptance.md) · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs](../../../tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 5：返工修改（第 1 轮）（2026-12-17 14:42:24 +09:00）

- **做了什么**：本次返工根治了验收退回的三类问题并补齐测试锁：所有权检查现在会在唯一入口展开别名并按选定实现体校验 own、mut 与返回视图，不再漏检；编译期常量方法查找改为按完整目标类型匹配，同时解决了经别名调用静态常量方法与不相交实现体上实例常量方法取错值的问题；C99 后端改为直接复用检查器写好的实现体编号，消除了泛型别名头读常量的编译回归。75 格验收留出探针现已全部吻合（不符 0 格），6 组撤回变异全部击杀，全量 52 项常驻回归与影响扫描全部通过，台账 D502 与 D504 也已一并推进至待验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 49m42s · 测试耗时 25m51s · Token 1.10M（in 969.9k / out 132.8k / think 58.7k / cache 31.41M） · 2 轮
- **相关产出**：提交 `6fa2c00b` · [docs/log/tasks/T-20261216-d494-alias-head-args.md](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 6：主控预检（复用上一轮回归结果）（2026-12-17 14:42:48 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 b8e0def1 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d494-alias-head-args。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `a4c6d0d3`

#### 步骤 7：独立验收（健全性缺陷待用户裁定）（2026-12-17 15:20:54 +09:00）

- **做了什么**：上一轮指出的问题都修好了，但换几种类型写法后，同一类漏洞又出现：程序用了已经交出去的内存，编译器却不报错。原因是编译器里两处代码各自给同一个东西起名字，名字对不上就查错了规则，这次返工只对齐了其中一种情况。我试过让两处共用一套名字，相关测试都通过了，建议选 A，按这个办法再改一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 33m48s · 测试耗时 4m8s · Token 3.20M（in 24 / out 35.5k / think 7.8k / cache 2.76M） · $4.73 · 23 轮
- **相关产出**：提交 `657ae46a` · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_rework.md](../../../tests/2026-12-17_d494_alias_head_args_acceptance_rework.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 8：人工决策 Q1（选 A）（2026-12-17 15:30:37 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q1.md](decisions/T-20261216-d494-alias-head-args_Q1.md)

#### 步骤 9：返工修改（第 2 轮）（2026-12-17 16:28:30 +09:00）

- **做了什么**：已按您拍板的方案 A 完成本轮结构性返工：所有权检查现在直接共用唯一一套实现体编号，删掉了旧的重复拼接和正则补丁，并加上了实时一致性守卫；有明确编号却找不到签名时不再回退其他候选，而是直接报错拦截，同时补齐了枚举别名查表和编译期常量方法在缺少类型实参时的失败关闭。全部 128 格验收留出探针现已零不符通过（含常量泛型、isize、heap、枚举别名和省略实参构造），全量 52 项回归、影响扫描和变异测试全绿，台账 D502、D504、D506、D507 已推进至待验收，D508 按约定保持开放。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 31m11s · 测试耗时 26m37s · Token 339.1k（in 265.4k / out 73.7k / think 29.5k / cache 29.53M） · 3 轮
- **相关产出**：提交 `58b2125e` · [docs/log/tasks/T-20261216-d494-alias-head-args.md](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 10：主控预检（复用上一轮回归结果）（2026-12-17 16:28:55 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 b6698a75 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d494-alias-head-args。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 17s
- **相关产出**：提交 `7594635a`

#### 步骤 11：独立验收与对齐基准（超时）（2026-12-17 18:05:38 +09:00）

- **做了什么**：claude 超过 3600 秒（含宽限 30m 无操作）仍未返回，已自动终止并保留现场等待决策。
- **执行信息**：claude-acceptance（opus-high） · Agent 耗时 1h30m · 测试耗时 0s

#### 步骤 12：人工决策 Q2（选 A）（2026-12-17 18:09:33 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q2.md](decisions/T-20261216-d494-alias-head-args_Q2.md)

#### 步骤 13：独立返工复核（REWORK）（2026-12-17 18:45:40 +09:00）

- **做了什么**：上一轮那个“用了已经交出去的内存却不报错”的漏洞，这次真正修好了，我新加了 130 个刁钻例子也没再找到漏的。退回是因为新加的防护里有三处没有测试看着：我故意把它们拆掉，全套检查照样通过，以后谁不小心改坏了不会有人发现。其中一处拆掉后漏洞会重新出现。这次只需补几个测试、改一处写错的说明，不用动编译器代码，可以直接退给实施方。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 35m57s · 测试耗时 0s · Token 2.01M（in 16 / out 16.4k / think 2.9k / cache 1.95M） · $3.78 · 10 轮
- **相关产出**：提交 `a1ed4004` · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d494_alias_head_args_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md](../../../tests/2026-12-17_d494_alias_head_args_acceptance_rework2.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 14：返工修改（第 3 轮）（2026-12-17 19:10:44 +09:00）

- **做了什么**：本轮仅按复核清单补齐三处缺失的测试锁并更正注释，未改动任何编译器源码。新增的语料和专项测试现已分别锁住枚举别名借用追踪、条件裁剪失败关闭和常量求值失败关闭三处防线，单独撤回任意一处都会立即变红；全量 52 项回归、影响扫描和补丁普查全部通过，等待独立复核收口。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m44s · 测试耗时 21m14s · Token 980.1k（in 967.2k / out 12.9k / think 3.9k / cache 5.59M） · 4 轮
- **相关产出**：提交 `c1f838c3` · [docs/log/tasks/T-20261216-d494-alias-head-args.md](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 15：主控预检（复用上一轮回归结果）（2026-12-17 19:11:09 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 4e3c3728 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d494-alias-head-args。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `c8739a26`

#### 步骤 16：独立返工复核（PASS_WITH_NOTES）（2026-12-17 19:18:16 +09:00）

- **做了什么**：这次实施方只补了测试，没有动编译器。我把上次没人看着的三处防护逐个拆掉，这回每拆一处都有对应的测试报警，说明以后改坏了能被发现。功能本身上一轮已经用 258 个例子核对过，没有漏洞，所以可以合入。过程中另外发现的几个老问题都已登记，不影响这一单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m29s · 测试耗时 3m28s · Token 1.49M（in 10 / out 7.7k / think 639 / cache 1.45M） · $0.74 · 7 轮
- **相关产出**：提交 `a2c64030` · [docs/tests/2026-12-17_d494_alias_head_args_acceptance_rework3.md](../../../tests/2026-12-17_d494_alias_head_args_acceptance_rework3.md) · [docs/handoff/T-20261216-d494-alias-head-args.md](../../../handoff/T-20261216-d494-alias-head-args.md)

#### 步骤 17：合入本地 develop 并关闭（2026-12-17 19:18:19 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（1bc3a88f，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `1bc3a88f`

#### 任务 T-20261216-d495-fn-type-impl-overlap · D495：impl 目标重叠判定与诊断打印计入函数类型形参模态与错误域

#### 步骤 1：编码与自检（2026-12-17 20:06:47 +09:00）

- **做了什么**：本单把函数类型的形参可变/移交模态和返回错误域正式纳入实现块目标判重与诊断展示，修好了不同函数签名实现同名方法被误判重叠的问题，同时保证无序联合错误和任意错误简写仍能正确查重并清晰印出差异。顺手一并打通了参考执行和 C99 两条后端的分派路径，确保同类泛型、特征和跨模块代码运行结果完全一致。全部 52 项回归门禁、5 项撤回变异自证和 3000 组模糊测试均已通过，代码补丁指标零净增，现已提交待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 25m2s · 测试耗时 23m10s · Token 552.8k（in 444.8k / out 108.0k / think 51.3k / cache 22.28M） · 1 轮
- **相关产出**：提交 `3ec91a1b` · [docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md](../../../log/tasks/T-20261216-d495-fn-type-impl-overlap.md) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-17 20:07:12 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 9a956ea9 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d495-fn-type-impl-overlap。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `be0b95ae`

#### 步骤 3：独立验收（REWORK）（2026-12-17 20:33:48 +09:00）

- **做了什么**：这一单要让“形参带不带 mut、报哪种错误”不同的函数类型能各自写一套方法，这个目标已经做到，常规门禁也全绿。但我另写的探针发现，“可变切片类型”和“mut 修饰的切片”这两种不同写法被编译器当成了同一个，结果漏报了一个所有权错误，还会悄悄调到别人的方法；改之前这些程序都是对的。另外，蓝图和实现用不同写法写同一个错误类型时，现在会误报“没有函数体”。两处原因都清楚、改动不大，所以退回实施线修一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 22m48s · 测试耗时 3m39s · Token 3.98M（in 44 / out 46.7k / think 8.6k / cache 3.69M） · $3.69 · 39 轮
- **相关产出**：提交 `831b8319` · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance.md) · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-17 21:28:42 +09:00）

- **做了什么**：本轮返工已根本解决验收提出的四项问题：把函数形参模态改用冒号分隔彻底消除了可变切片与可写模态的键撞车，按声明身份与别名展开统一了蓝图和实现的配对比较（未触碰蓝图签名比对文件），补齐了动态类型打印并给可写模态下的切片与动态类型加上括号以区分报错文案，同时补全了 7 条常驻语料和 9 项专项双端测试。50 格验收留出探针（含 46 格计分）全部符合、主控全量回归 52/52 与 5 遍语料交叉核对零差异、新种子 3000 轮模糊测试零健全性缺陷，9 项撤回变异全部击杀，现已自检通过待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 33m34s · 测试耗时 21m12s · Token 556.6k（in 441.6k / out 115.0k / think 49.4k / cache 22.03M） · 2 轮
- **相关产出**：提交 `5caabca2` · [docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md](../../../log/tasks/T-20261216-d495-fn-type-impl-overlap.md) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 5：主控预检（复用上一轮回归结果）（2026-12-17 21:29:06 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 b272c592 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d495-fn-type-impl-overlap。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `984aafc3`

#### 步骤 6：独立返工复核（NEED_HUMAN）（2026-12-17 21:59:57 +09:00）

- **做了什么**：上次退回的四个问题都修好了，常规门禁也全绿。但我又发现：两套方法只在函数类型上有差别时，蓝图里写的“调用前必须满足的条件”会串到另一套方法上，该拦的调用没拦住，合法的反而可能被拦。这个毛病以前就有，不是这次写坏的；可这次新放行的写法以前会直接报错，现在会不声不响地踩中它。修起来很小，我在临时副本里试过有效，建议在本单里一起修掉，但这会扩大范围，需要你拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 24m10s · 测试耗时 6m32s · Token 2.99M（in 18 / out 26.4k / think 5.0k / cache 2.60M） · $3.90 · 14 轮
- **相关产出**：提交 `27851a27` · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs) · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework.md) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 7：人工决策 Q1（选 A）（2026-12-17 22:44:14 +09:00）

- **做了什么**：用户拍板选择 A（resume）：再修一轮。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md](decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md)

#### 步骤 8：返工修改（第 2 轮）（2026-12-17 23:31:28 +09:00）

- **做了什么**：按用户决策 Q1 选 A，本轮已彻底修好蓝图契约串台问题 D514：给蓝图契约目标键补齐了全部十种类型（重点覆盖函数类型的形参模态、错误域与嵌套别名），同时把全编译器其余七处同类类型键一并查清补齐，避免再出现类似遗漏，并把 D514 以及上一轮两处小漏测 W5、W6 全部锁进了双端常驻测试。73 格留出探针（含 69 格计分）全部符合，主控全量回归 52/52、5 遍语料交叉核对零差异、新种子 3000 轮模糊测试零健全性缺陷，5 项撤回变异 100% 击杀，现已自检通过待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 24m48s · 测试耗时 22m20s · Token 205.2k（in 163.3k / out 41.9k / think 14.4k / cache 10.38M） · 3 轮
- **相关产出**：提交 `466a805a` · [docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md](../../../log/tasks/T-20261216-d495-fn-type-impl-overlap.md) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 9：主控预检（复用上一轮回归结果）（2026-12-17 23:31:53 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 570f68dc 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d495-fn-type-impl-overlap。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `f488a171`

#### 步骤 10：独立验收与对齐基准（回执非法）（2026-12-18 00:40:14 +09:00）

- **做了什么**：claude 返回结果未能解析为合法回执（进程退出码 143；输出里没有可解析的 JSON），暂停等待决策。
- **执行信息**：claude-acceptance（opus-high） · Agent 耗时 1h1m · 测试耗时 0s

#### 步骤 11：人工决策 Q2（选 A）（2026-12-18 00:49:41 +09:00）

- **做了什么**：用户拍板选择 A（resume）：误杀SIGTERM恢复验收。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md](decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md)

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-18 01:28:51 +09:00）

- **做了什么**：上次发现的毛病修好了：两套方法只在函数类型上有差别时，各自的“调用前必须满足的条件”现在各归各，不再串。我又加了 68 个新例子去试，没发现这次改动带来的新问题，常规门禁也全绿，所以这单可以收尾。另外查到一个以前就有的小毛病：蓝图文件里只要有一条警告，从实现文件检查时就会跳过整个蓝图，可能漏报错误，已单独登记，不影响这单。还有一处附带修正没有配上常驻测试，已记入待办。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 38m59s · 测试耗时 0s · Token 1.64M（in 14 / out 11.8k / think 1.9k / cache 1.58M） · $5.18 · 9 轮
- **相关产出**：提交 `21259bbc` · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md](../../../tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_rework2.md) · [docs/handoff/T-20261216-d495-fn-type-impl-overlap.md](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-18 01:28:54 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（d677b358，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d677b358`

#### 任务 T-20261216-d496-trait-const-param-rebind · D496：Trait 继承契约补齐方法级常量泛型形参按位置重绑定

#### 步骤 1：编码与自检（2026-12-18 02:11:31 +09:00）

- **做了什么**：本次从根源修复了 Trait 继承契约里的常量泛型形参重绑定问题：无论是在实现块里把方法级常量形参改名、互换，还是把 Trait 级常量形参绑定成具体数字、模块常量、改名形参或复合表达式，前置条件、else 错误分支、后置条件以及静态契约强弱校验都能同步按位置并行替换，同时正确避开局部同名变量和结构体字段名。新补齐的双后端单测、黄金差分和静态语料都在改前全部跑红、改后全绿，导出副本上的 5 刀撤回变异也全部击杀。主控全量验证 52/52 与新种子模糊测试均零缺陷通过，台账已推进至待验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m21s · 测试耗时 22m59s · Token 454.8k（in 360.5k / out 94.3k / think 39.7k / cache 14.26M） · 1 轮
- **相关产出**：提交 `66823e66` · [docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md](../../../log/tasks/T-20261216-d496-trait-const-param-rebind.md) · [docs/handoff/T-20261216-d496-trait-const-param-rebind.md](../../../handoff/T-20261216-d496-trait-const-param-rebind.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-18 02:11:55 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 82a74135 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d496-trait-const-param-rebind。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `927e8e1d`

#### 步骤 3：独立验收（REWORK）（2026-12-18 03:09:26 +09:00）

- **做了什么**：这一单让实现方给常量参数换个名字后，从接口继承来的前置、后置条件仍能正确检查，点名的几种写法都已修好。但我另写的 81 个小程序查出两处没做对：一是同一条条件里把某个常量用了两次以上，编译成 C 会直接失败；二是新名字碰巧和条件里的局部变量重名时会认错对象，本该拦下的违规调用会悄悄放行。两处都在同一个函数里，原因清楚，我在临时副本里试改过主要情形，有效，所以退回实施线小修一轮。另外发现 4 个早就存在的老问题，已登记，不算在这一单头上。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 54m12s · 测试耗时 3m9s · Token 3.44M（in 42 / out 50.4k / think 11.4k / cache 3.18M） · $3.35 · 33 轮
- **相关产出**：提交 `cba5df21` · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance.md) · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs) · [docs/handoff/T-20261216-d496-trait-const-param-rebind.md](../../../handoff/T-20261216-d496-trait-const-param-rebind.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-18 03:56:35 +09:00）

- **做了什么**：本次返工在同一个契约重绑定入口彻底修好了验收退回的两项问题：常量替身表达式在每个替换点都会做整棵子树的独立拷贝，不再触发 C99 的重复求值守卫；进入契约里任意局部绑定时，只要名字和当前替换目标撞车就会先自动改成不冲突的新名，常量形参和值形参共用这一套捕获规避，彻底堵住违约静默放行。同时补齐了多引深拷贝、全绑定捕获规避以及字面量保型和隐式转换链继承的常驻双端用例，删掉了经证实源码不可达的死分支。独立验收 81 格探针全部归零不符、9 刀撤回变异 100% 击杀、主控回归 52/52 与新种子模糊测试均零缺陷通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 30m · 测试耗时 17m2s · Token 571.6k（in 485.6k / out 86.0k / think 37.8k / cache 20.43M） · 2 轮
- **相关产出**：提交 `906df186` · [docs/log/tasks/T-20261216-d496-trait-const-param-rebind.md](../../../log/tasks/T-20261216-d496-trait-const-param-rebind.md) · [docs/handoff/T-20261216-d496-trait-const-param-rebind.md](../../../handoff/T-20261216-d496-trait-const-param-rebind.md)

#### 步骤 5：主控预检（复用上一轮回归结果）（2026-12-18 03:57:00 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 0773a5ab 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-d496-trait-const-param-rebind。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 16s
- **相关产出**：提交 `eb2544b7`

#### 步骤 6：主控 fuzz 缺陷基线分流（全部基线既有，不返工）（2026-12-18 04:00:16 +09:00）

- **做了什么**：新种子 862887021 报出的 1 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s

#### 步骤 7：独立返工复核（PASS_WITH_NOTES）（2026-12-18 04:38:36 +09:00）

- **做了什么**：上一轮退回的两个问题都修好了：同一条条件里多次用到某个常量，现在能正常编译成 C；参数改名后碰巧和条件里的局部变量重名，也不会再认错对象、放走违规调用。我又加写了 48 个小程序专门找茬，没有发现这一单带来的新问题，所以通过。另外查到一个早就存在的老问题：常量参数的类型不是默认整数类型时，支持不完整，已单独登记。还有一项 32 位对比测试因为另一个已知老问题暂时关掉了，已记下来，等那个问题修好再恢复。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 38m16s · 测试耗时 3m10s · Token 2.96M（in 20 / out 26.1k / think 6.8k / cache 2.84M） · $1.90 · 16 轮
- **相关产出**：提交 `d31c0987` · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/cases.jnp) · [docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md](../../../tests/2026-12-17_d496_trait_const_param_rebind_acceptance_rework.md) · [docs/handoff/T-20261216-d496-trait-const-param-rebind.md](../../../handoff/T-20261216-d496-trait-const-param-rebind.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-18 04:38:38 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（b5cf9da9，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `b5cf9da9`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261216-d494-alias-head-args · D494：指向已实例化泛型的别名作类型头保留类型实参（双后端闭环）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 7h28m（Agent 5h7m + 测试 2h21m）
- **累计 Token 与费用**：agy 3.49M · claude 11.05M ($13.29)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d494-alias-head-args.md) · [交接单](../../../handoff/T-20261216-d494-alias-head-args.md) · [详细流水](runs/T-20261216-d494-alias-head-args.md)
- **需你留意的任务事项（共 15 项）**：
  - 同根顺手一并修复相邻台账 D454（具体别名调用泛型关联函数 BI.make() 此前误报 E0345），已同步将 D494 与 D454 推进至待验收并补齐单文件与跨模块双后端用例。
  - 全仓 impact_scan 仅 3 处预期内正向变化：除 D494 与 D454 基线探针外，可空类型别名静态调用探针 q03b_static_path_alias.jn 因类型头完整保留目标类型由 E0348 转为零诊断（其 jrt 运行期可空分派仍归独立台账 D456，未扩改）。
  - 新增正例 E0339-P69.jn 改用显式返回 Bx<T> 以避开基线既有的 Self~Bx 返回位能力跳过（保证 E34 归零），Self 返回形态已由双后端专项套件与 E50 黄金差分覆盖。
  - 台账 D502（返工 F1 同一入口根治）与 D504（返工 F2 同源自然覆盖，探针 K07/K08 双端实测通过）均已在 docs/ledger/compiler.md 推进至待验收。
  - 因 R05 §1 Q4=4A（E0317）已静态禁止 .jn 重复声明 .jni 关联常量，第 1 轮新增的配对 implConsts 去重代码（V2）属不可达死代码，本轮已直接删除。
  - D503（H41/J01/J02）与 D505（C07）属与本单根因独立的既有台账，保持开放未触碰。
  - 台账 D502、D504（K07/K08/I03 双端通过且不带实参多 impl 失败关闭）、D506、D507 均已在 docs/ledger/compiler.md 推进至待验收，D508（及 D503/D505）保持开放未触碰。
  - borrow_cfg/build.ts 内置的 implIdFor 活体一致守卫已覆盖全量 3720 单元并在返工中自动捕获修正了 TypeDyn 键格式差异（E0513-N15.jn）。
  - 启用失配 implId 必报 E0348 后，impact_scan 暴露模块限定常量/单元变体调用 self 实例方法在 borrow_cfg 降为 opaque 路径的问题，已在 borrow_cfg/types.ts#builtinSig 按精确 implId 补全命中并清零影响扫描意外变化。
  - 本轮仅补测试锁与文字更正，未修改 compiler/src 源码与台账文件（D494/D454/D502/D504/D506/D507 维持待验收）。
  - 关闭台账 D494、D454、D502、D504、D506、D507，修法性质均为根本，没有补丁和临时措施。
  - 仍开放的基线既有条目 D503、D505、D508、D509、D510、D511 与本单根因独立，均不是健全性缺陷，待后续排期。
  - 合入后一些以前零诊断的错误程序会开始报错：经别名头或模块限定常量接收者漏写 own / mut、移交后再用、返回视图逃逸。
  - 有多个 impl 时，省略类型实参的构造直接调用 const fn 由静默取值改为报 E0355，诊断文案与实际原因不符，已记在 D508。
  - docs/plan/todo.md 中对应待办是覆盖 D494、D495、D496 三单的整批一行，本单没有单独的行，所以未勾选，待批次收尾时处理。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器单次验收调用上限为 3600 秒，而确认“全量门禁也锁不住”需在变异副本上再跑一次约 18 分钟的全量回归，加上两侧探针与逐刀变异后，上次调用在回归途中被终止，经 Q2 续跑后重跑完成。

#### T-20261216-d495-fn-type-impl-overlap · D495：impl 目标重叠判定与诊断打印计入函数类型形参模态与错误域

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 5h15m（Agent 3h51m + 测试 1h24m）
- **累计 Token 与费用**：agy 1.31M · claude 8.61M ($12.76)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d495-fn-type-impl-overlap.md) · [交接单](../../../handoff/T-20261216-d495-fn-type-impl-overlap.md) · [详细流水](runs/T-20261216-d495-fn-type-impl-overlap.md)
- **需你留意的任务事项（共 13 项）**：
  - 历史复现探针 b03_fn_type_impl_overlap.jn 写作于 R05 落地前并含 pub fn main()，修复后 E0317 已完全消除，仅余历史写法触发的 E0115（已纳入 impact-predict）；常驻语料与双端测试均改用私有 fn main() 并内置零诊断前置校验。
  - 顺手同源修复：C99 侧泛型特化静态关联函数（如 impl<T> W<fn(T) -> T> 上的 W.mk()）此前在单态化与调用发射阶段仅按宿主头拼实参而报 UNKNOWN_STATIC_CALL，现已统一优先复用检查器写入的 implId 实例化目标类型，双端全绿。
  - F2 按声明身份与别名展开统一编码配对键中的所有 TypeName（未做错误域特判），顺带使基线既有项 K04（台账 D513，普通类型实参跨模块配对）在 check/jrt/C99 实测亦全绿；本单未改动 D513 台账状态，供验收线与负责人评估是否顺手关闭。
  - 因 F2 需向配对检查传入已贴 declKey 的文件 AST，本轮触及 check_file.ts（E16X_FULL_TRIGGERS），已按 SOP §5 额外实跑 spec_corpus --cross-check（3650×5 + CLI 16 差异 0）。
  - 按 Q1 选 A 并将 D514 并入本单根治，docs/ledger/compiler.md 中 D514 已推进至待验收并追加状态轨迹；顺带排查同源修齐了 normPatternKey、user_eq.ts#serializeTypeExprKey、bound_alias.ts、type_id.ts#layoutInstKey/canonicalTypeKey(TypeResult)、predicates.ts#predInstKey、context.ts#tyNoteKey、decl_index.ts#assocBoundKey、layout.ts#fallbackTypeKey 的函数类型/dyn/Result 键遗漏。
  - 基线既有项 D513 探针 K04 仍保持双端通过，本单未改写 D513 台账状态，待验收线定论后一并处置。
  - 新登记 D515（Minor，基线既有，与本单根因独立）：.jni 只要带解析期警告（如 W0304），从 .jn 入口检查就跳过蓝图一侧，契约里的类型错误 check 不报，带契约的正确程序在 C99 上报 MISSING_EXPR_TYPE。
  - 小漏测：契约键的可空写法撤回后 d495 常驻单测仍全绿，只有探针 R03 能抓到；代码已证实正确，不属 D514 核心分支，因此没有退回，补锁已记入 docs/plan/todo.md。
  - D513 的关闭条件实测已满足（K04 与别名写法 Q05、Q22 双端通过），但交接单没有点名由本单关闭，条目仍开放，建议台账整理时关闭。
  - D512（jrt 选 impl 时不区分只读与可变切片、不比较 dyn 目标）仍开放。
  - 实施方顺带补齐的另外几处类型键里，抽查撤回的关联类型索引、约束签名、布局键、用户 Eq 键四处，d495 单测与新增探针都看不出差别，属预防性补齐。
  - 形式化验证的 fv/call_graph.ts 共用同一个契约键，会随本单一起改变，只读了代码，未实测。
  - todo.md 里“批 2”是三单合写的一行，本单没有勾选，留批次收尾时处理。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收会话中途被误杀（退出码 143，决策 Q2 已处理），入库探针的全量重跑被打断，恢复后从头重跑了一遍。

#### T-20261216-d496-trait-const-param-rebind · D496：Trait 继承契约补齐方法级常量泛型形参按位置重绑定

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h8m（Agent 2h21m + 测试 46m53s）
- **累计 Token 与费用**：agy 1.03M · claude 6.41M ($5.25)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-d496-trait-const-param-rebind.md) · [交接单](../../../handoff/T-20261216-d496-trait-const-param-rebind.md) · [详细流水](runs/T-20261216-d496-trait-const-param-rebind.md)
- **需你留意的任务事项（共 13 项）**：
  - 按交接单核查要求顺手补齐了 Trait 级 const 形参（字面量/模块常量/改名 impl 形参/复合表达式及 Trait+方法交叉互换）的契约重绑定，并连带消除 E0507 在常量改名弱化 requires 时的误报及 E0507/E0508 对 Trait 级常量绑定的漏报。
  - 历史探针 b04_trait_contract_const_rename.jn 在仓内 Tapestry.toml 包树下因含 pub fn main() 会先命中 R1.1/R1.2 引入的 E0115（未改历史探针，常驻双端与语料回归用例均建在 compiler/tests/ 下）。
  - 返工捕获规避修复在单一入口同步改正了值形参改名的基线既有捕获缺陷（验收探针 D05）。
  - 原 M3（TypeConstArg 裸 IdentExpr 且无 declKey）经核查 rd_parser.ts 与 resolver.ts 在源码解析路径不可达，已删除消除死分支，Tr<(M)> 由 TypeName 裸名分支归入 paramRename 并由 D496_07(d) 与 M4 锁住。
  - E50 G5:D496 因新增 o: isize? 捕获用例在 32 位 jrt 会撞上基线既有 D488，已与 G5:D487/G5:D491 同口径设 alsoBits32Native: false，32 位前端与 C99 代码生成由 E49 T26 全部 10 项覆盖。
  - 新登记 D520（🟡 Minor，基线既有）：非 isize 常量泛型形参的实参不按形参类型定型，jrt 调用即报 illtyped，C99 对字面量实参的宽度敏感运算会算错；本单放行的少数 Trait 契约写法（探针 H30、H33）也受影响。
  - 返工后 E50 的 G5:D496 用例关闭了 32 位双端差分，代码没有挂 TEMP(T25) 标注；临时副本改回后实测失败，与 D488 同因，已补记到临时措施 T25 并新增待办，D488 修复时须一并恢复。
  - fuzz 种子 862887021 报的 1 个类型缺陷是 D364 的已知测试工具假阳性，真实命令行在待验树与基线都正确报 E0346，已在 D364 追加轨迹，没有另行登记。
  - 两处小漏测没有退回：撤回“新名避让已占用名字”（N9）或“独立 && 右侧使用左侧 is 绑定”（N12）后常驻单测仍绿，实现已由探针 H13a、H04a 证实正确，补锁已记入 todo.md。
  - 返工顺带改正了值形参改名的同类捕获错误（探针 D05，基线既有、同一根因）。
  - 首轮登记的 D516（🔴 Major，契约引用的模块常量被同名形参劫持）与 D517～D519 仍开放，D516 建议优先排期。
  - 形式化验证（fv/）共用同一个契约入口，会随本单改变；本轮只读了代码，未单独实测。
  - todo.md 里“批 2”是三单合写的一行，未勾选，留批次收尾时处理。
<!-- ORCH:END:human_summary -->
