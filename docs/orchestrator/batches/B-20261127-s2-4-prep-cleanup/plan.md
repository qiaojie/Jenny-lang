# 批次 `B-20261127-s2-4-prep-cleanup` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-s2-4-prep-cleanup | S2.4 前编译器清障：D127 + D232 泛型实例化后复查（含函数体，唯一入口）、D289 + D291 jrt 闭包调用代码生成 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261127-s2-4-prep-cleanup | [交接单](../../../handoff/T-20261127-s2-4-prep-cleanup.md) · [流水](runs/T-20261127-s2-4-prep-cleanup.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261127-s2-4-prep-cleanup | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单完成标准 #3 与提示词 4b 要求从本批次 docs/orchestrator/batches/B- | 低 | 已处理 | [issues/T-20261127-s2-4-prep-cleanup.md](issues/T-20261127-s2-4-prep-cleanup.md) | — |
| P02 | T-20261127-s2-4-prep-cleanup | 完成 D127+D232 与 D289+D291 两组根本修复、39 条规范语料、运行级回归、台账 D301-D303 ：两组实现（D127+D232 提交 c | 高 | 已处理 | [issues/T-20261127-s2-4-prep-cleanup.md](issues/T-20261127-s2-4-prep-cleanup.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261127-s2-4-prep-cleanup | 预测外影响：完成 D127+D232 与 D289+D291 两组根本修复、39 条规范语料、运行级回归、台账 D301-D303  | 已拍板 | 选 A | [decisions/T-20261127-s2-4-prep-cleanup_Q1.md](decisions/T-20261127-s2-4-prep-cleanup_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 开工前的**编译器清障**，一单（[GC 现状与开工前排雷](../../../plan/archive/2026-11-26_wave2_gc_readiness.md) §9.2 Q8，你 2026-11-27 拍板 A）。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。**等 `P-29` 合入 `develop` 后再运行**，可与 `G-41`、`S2.4-0` 并行。

#### 任务：`T-20261127-s2-4-prep-cleanup` —— 泛型实例化后复查函数体，修两处闭包调用的参考执行缺陷

- **要解决什么问题？**
  1. **`D127` + `D232`（两条 🔴 Major）：** 泛型函数 / 类型实例化后，编译器只复查签名、字段和类型实参，不复查函数体里出现的类型，也漏了 `T?` 代入 `handle S` / `dyn Sh` 这种情况。例如 `fn boxed<T>(own x: T) { val h: heap T = new heap own x }` 以 `heap U` 调用就该报错却零诊断。防坑指南早写了“必须在 S2.3、S2.4 放开前关闭”，S2.3 已经越过去了，S2.4 的几条 `gc` 规则（实例化后含 `gc` 的泛型类型不能有 `drop` 钩子等）正依赖这个机制。
  2. **`D289` + `D291`（参考执行）：** 调用结构体字段里的闭包 `h.f(4)` 时 `jrt` 报“未定义的方法”；直接调用函数返回的闭包 `mk(k)()` 时 `jrt` 报内存泄漏。P-04 的头号示例 `c.on_event` 就是字段闭包调用，S2.4 要支持 `gc fn` 必须先修好。
- **打算怎么改？** 实例化后复查收成一个入口，签名、字段、函数体内类型统一代入后过一遍组合矩阵和两阶段谓词，实例化后才出现的组合违例统一报 `E0305`（P-33 已定）；谓词按表登记，S2.4 只往表里加 `gc` 的行。`jrt` 那边：字段闭包按字段取值后调用；函数返回的闭包当作语句级临时值，语句结束时析构。
- **会有什么影响？** 新增拒绝只该来自这两条漏报的收口，`library/`、`benchmarks/` 若有新增拒绝要逐条说明。
- **不做什么？** 不放开 `gc` 门禁，不加 `gc` 谓词；`D292` / `D294`（模块限定常量）留在 Minor 清理批。

#### 开跑前需要你确认

无新的口径问题。注意开跑时机：**`P-29` 合入之后**（两单都改泛型 / 元组定型和 `gen.ts`，P-29 还引入内建参数包）。

#### 开跑

`P-29` 合入后，推送派单提交，运行 `node tools/orchestrator.ts run B-20261127-s2-4-prep-cleanup`。

#### 详细文档链接
- 交接单：[T-20261127-s2-4-prep-cleanup.md](../../../handoff/T-20261127-s2-4-prep-cleanup.md)
- 台账：[`D127`](../../../ledger/compiler.md#d127)、[`D232`](../../../ledger/compiler.md#d232)、[`D289`](../../../ledger/compiler.md#d289)、[`D291`](../../../ledger/compiler.md#d291)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-27 11:22:20 +09:00）

- **做了什么**：本步查清了四条缺陷的根因并定好了改动方案：第一组把分散在三处的泛型实例化后检查和 typeid 旁路收成一个表驱动唯一入口，补齐函数体、闭包、impl 方法与嵌套转发中的类型复查及外层可空漏判，并给 S2.4 的 gc 规则留好加行接口；第二组把字段闭包和右值闭包合流到统一的临时槽调用路径，既解决报未定义方法和内存泄漏，也顺带消除右值结构体调用栈闭包字段时的二次求值问题。全仓影响面核查确认，标准库、基准和现有规范语料都不会出现误拒，仅历史漏报探针会补出预期诊断。正交扫描还顺带照出两项独立于本单的检查器老问题，已按流程登记为 D299（未判空的可空闭包能直接调用导致运行崩溃，建议高优单修）和 D300（元组里的闭包字段调用被误拒）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m33s · 测试耗时 0s · Token 521.4k（in 430.9k / out 90.5k / think 50.9k / cache 11.10M） · 1 轮
- **相关产出**：提交 `75823871` · [docs/log/tasks/T-20261127-s2-4-prep-cleanup.md](../../../log/tasks/T-20261127-s2-4-prep-cleanup.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-27 11:28:17 +09:00）

- **做了什么**：这一步只交设计没写代码。方案把散在三四处、各缺一块的“泛型套进具体类型后再查一遍”收成一个入口，函数体内的类型也纳入复查；闭包字段调用和临时闭包泄漏两个运行期问题，都改成走同一条调用路径。根因我对照源码逐条核实过，方向对，也没新增平行表，所以放行进入编码。有几处要求实施时补上，最要紧的一处是：“句柄里装含借用的结构体”这件事，直接写具体类型时编译器现在不拦，泛型代进去之后本单却要拦，两边口径不一致，而且有几条现有语料依赖“不拦”。这件事得先登记台账、留给你以后裁定，本单不顺手改。其余是补测试格子，以及把一条可能扩大报错范围的判据收窄回规范原文。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m51s · 测试耗时 0s · Token 4.41M（in 78 / out 29.7k / think 18.5k / cache 4.23M） · $2.63 · 41 轮
- **相关产出**：提交 `87b03b7a` · [docs/handoff/T-20261127-s2-4-prep-cleanup.md](../../../handoff/T-20261127-s2-4-prep-cleanup.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-11-27 12:04:26 +09:00）

- **做了什么**：D127+D232（泛型实例化后复查唯一入口，含函数体与外层 T?）和 D289+D291（jrt 字段闭包分派与右值被调临时槽）两组修复已全部编码提交，全量回归 41/41、fuzz 3000 种子 228163000（0/0 健全性缺陷）、4 刀撤回变异和 preflight 机械检查全部通过，补丁计数还净减了 1 个 R 标记。唯一卡住的是 preflight 第 6 项全仓扫描多检出了 5 个第 0 步漏列的历史反例探针（都在 docs/tests/ 下，标准库、基准和规范语料零变化），它们全是本单正好补齐的真实漏报（例如 h13b 原注释就写明该报 1 条 E0340、p02 原名就是 boxed_body_leak）。按流程我没擅自改预测清单，请你确认选 A 接受这 5 处变化后，我补上清单即可直接进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 36m7s · 测试耗时 0s · Token 628.1k（in 498.3k / out 129.8k / think 39.6k / cache 12.42M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261127-s2-4-prep-cleanup.md](../../../log/tasks/T-20261127-s2-4-prep-cleanup.md) · [docs/handoff/T-20261127-s2-4-prep-cleanup.md](../../../handoff/T-20261127-s2-4-prep-cleanup.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-11-27 12:16:35 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/decisions/T-20261127-s2-4-prep-cleanup_Q1.md](decisions/T-20261127-s2-4-prep-cleanup_Q1.md)

#### 步骤 5：编码与自检（2026-11-27 12:19:47 +09:00）

- **做了什么**：已按你的决策 Q1 选 A 将 5 处历史反例探针补入预测清单并重跑全部预检：四大真值源、三件套闭环、台账只追加、补丁计数（R 净减 1）与全仓 5732 文件影响面比对全部绿灯通过（preflight 退出码 0）。此前提交的 D127+D232（泛型实例化后复查唯一入口，含函数体与外层 T?）和 D289+D291（jrt 字段闭包分派与右值被调临时槽）两组修复已通过 41/41 全量回归、3000 次新种子 fuzz（0/0 健全性缺陷）和 4 刀撤回变异，工作区干净，现已准备好进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m9s · 测试耗时 0s · Token 23.1k（in 16.7k / out 6.3k / think 1.3k / cache 937.4k） · 3 轮
- **相关产出**：提交 `683464ba` · [docs/log/tasks/T-20261127-s2-4-prep-cleanup.md](../../../log/tasks/T-20261127-s2-4-prep-cleanup.md) · [docs/handoff/T-20261127-s2-4-prep-cleanup.md](../../../handoff/T-20261127-s2-4-prep-cleanup.md)

#### 步骤 6：主控预检与全量回归（2026-11-27 12:26:00 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261127-s2-4-prep-cleanup。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m10s
- **相关产出**：提交 `9272f5c1`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-11-27 12:50:23 +09:00）

- **做了什么**：这一单修了两件事。第一件，泛型代码里一些写法本该报错，以前只在函数签名和字段上查，函数体里不查，现在函数体里也查了，所有检查都收进一个入口。第二件，结构体字段里存的闭包以前一调用就崩，函数直接返回的闭包调用后会泄漏内存，这两个问题都修好了。我另外写了 31 个测试：改动前它们全部漏报、泄漏或崩溃，改动后全部正确，合法写法也没有被误拦，所以判定通过。另外提醒两点：一是实施方登记的 D299（可空的闭包没判空就能直接调用，运行时会出错）是改动前就有的严重问题，建议尽快单独排一单；二是有一处小防护目前没有测试锁住，因为能锁它的那条测试被已知的崩溃问题 D290 挡住了，等 D290 修好后要补上。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m36s · 测试耗时 13m41s · Token 6.49M（in 94 / out 46.1k / think 10.4k / cache 6.25M） · $3.75 · 50 轮
- **相关产出**：提交 `2f56a189` · [docs/tests/2026-11-27_s2_4_prep_cleanup_acceptance.md](../../../tests/2026-11-27_s2_4_prep_cleanup_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/h01_enum_payload_opt_handle.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_prep_cleanup_acceptance_probes/h01_enum_payload_opt_handle.jn)（共 60 个探针文件） · [docs/handoff/T-20261127-s2-4-prep-cleanup.md](../../../handoff/T-20261127-s2-4-prep-cleanup.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-s2-4-prep-cleanup · S2.4 前编译器清障：D127 + D232 泛型实例化后复查（含函数体，唯一入口）、D289 + D291 jrt 闭包调用代码生成

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h34m（Agent 1h14m + 测试 19m50s）
- **累计 Token 与费用**：agy 1.17M · claude 10.90M ($6.38)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-s2-4-prep-cleanup.md) · [交接单](../../../handoff/T-20261127-s2-4-prep-cleanup.md) · [详细流水](runs/T-20261127-s2-4-prep-cleanup.md)
- **需你留意的任务事项（共 11 项）**：
  - 按第 0 步核对补充 #1/#3/#4 经 ledger_seq.ts alloc 新登记台账：D301（规范与编译器/语料口径不一致：具体非泛型 handle(own) TreeOnly / ThreadLocal<DomainBound> 零诊断 vs 泛型实例化后报 E0335/E0713，待用户裁定）、D302（多态递归深度上限 POST_INST_MAX_DEPTH=16 截断已知漏报）、D303（外部依赖仅提供 .jni 无 .jn 实现体时无法复查泛型函数体，已知缺口）。
  - 第 0 步已登记的两项基线独立缺陷保持开放：D299（🔴 Major，call_sig.ts fnTypeOfBinding 无条件剥离 TypeNullable 致未窄化可空函数调用运行期 illtyped，建议高优单开清障单）与 D300（🟡 Minor，member_access.ts 元组分量闭包调用 t.p0(...) 误报 E0339）。
  - D289 改造将函数类型字段分派前移至 FieldExpr 最前方（Arena 内建与 HANDLE_OBSERVERS 之前）并删除旧 4248-4253 分支，同源消除了右值结构体栈 fn 字段 mk_stack_holder(mut cnt).f(5) 的双求值缺陷，同时显式保护 handle/gc(weak) 与 arena 内建方法不被宿主同名字段劫持。
  - 本单不改规范，仅更新编译器 codes.ts FIX[E0305] 文案；next/08 中 E0305 对 handle?/dyn? 的说明文字留待后续文档单（如 S2.4-0）同步回填。
  - 按用户决策 Q1 选 A 已将 5 处 docs/tests/ 历史反例探针变化（h13b_shadow_generic_renamed.jn、h13a_shadow_generic_named_document.jn、a8_local.jn、h28.jn、p02_boxed_body_leak.jn，均属 D127 漏报收口）纳入 impact-predict 清单，preflight 预测比对 0 处预测外通过。
  - 实施方登记的 D299（🔴 Major，基线既有：可空函数值没判空就调用，check 放行，jrt 遇到 null 报 illtyped）验收线已在基线复现，根因独立，建议高优排单；D300（元组分量闭包调用被误拒 E0339）同属基线既有。
  - 已知边界已登记、本单不宣称覆盖：D301（具体类型位置与泛型实例化后对 TreeOnly/DomainBound 口径不一致，待用户裁定）、D302（多态递归超 16 层截断，只记账不出诊断）、D303（外部包只有 .jni 时复查不到泛型函数体）。
  - 覆盖面提醒：decl_index.ts 方法表那一半“不以蓝图桩覆盖 .jn 实现体”的守卫目前没有语料锁住；锁它的留出探针 P3 被既有缺陷 D290（TyCoverageError 崩溃）挡住，D290 关闭时请把 P3 转成语料。
  - 小毛病：显式类型实参本身是泛型实例、函数体又递归到同一违例时（探针 H12），同一违例会在类型实参位和调用点各报一条 E0305，码正确但重复。
  - 规范文字滞后：编译器 FIX[E0305] 文案已覆盖“外层 ? 撞上禁止外层可空的类型”，next/08 的 E0305 说明还没同步，留给后续文档单。
  - 本轮验收线没有新登台账；D127/D232/D289/D291 已追加“已验收（根本）”，总览状态改为“已验收”。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单完成标准 #3 与提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json 取未用种子，但该批次目录派发时未预建该文件；已核对 tools/orchestrator/store.ts 的 batchSeedRange 确定本批次号段为 [228163000, 228164000)，并规划在 IMPLEMENTING 阶段按同 schema 初始化该批次表登记首号 228163000，不改全局 fuzz_seeds.json。
<!-- ORCH:END:human_summary -->
