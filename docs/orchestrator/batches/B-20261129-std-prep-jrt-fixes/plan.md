# 批次 `B-20261129-std-prep-jrt-fixes` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-std-prep-jrt-fixes | jrt / 代码生成三处缺口：arena str 读出值判等（D321）、arena 族泛型实参字典（D322）、蓝图测试 => err(E.Variant)（D323） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261129-std-prep-jrt-fixes | [交接单](../../../handoff/T-20261129-std-prep-jrt-fixes.md) · [流水](runs/T-20261129-std-prep-jrt-fixes.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261129-std-prep-jrt-fixes | 验收线退回：jrt_tests.ts 补“arena 保持存活、只让守卫退出作用域”的场景（可参照 docs/tests/2026-11-28_std_prep | 低 | 已处理 | [issues/T-20261129-std-prep-jrt-fixes.md](issues/T-20261129-std-prep-jrt-fixes.md) | — |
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

本批次是 Phase 1.0 `std` 前置清障的第二张（`jrt` / 代码生成侧），一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。可与 `B-20261129-std-prep-assoc-fn`、`B-20261129-s2-6-lower-design` 并行。

#### 任务：`T-20261129-std-prep-jrt-fixes` —— 修三处“检查通过、参考执行却判错”的缺口

- **要解决什么问题？** 三种合法写法都能过 `check`，但参考执行（`jrt`）给错结果：① 从 `arena str` 读出的字符串跟字面量比较，报“跨族比较”（`D321`）；② `Vec<arena Node>` 调 `Vec.new()`，报“无法发射字典”（`D322`）；③ 蓝图测试写 `fail() => err(ArenaError.Invalid)`，报断言不成立（`D323`）。模型会以为是自己写错而反复改。
- **起草时的新发现：** `D323` 台账原来写“只有错误并集时出错”，起草复测发现跟并集无关——测试断言只比错误的类型名，`err(类型.变体)` 这种写法任何时候都判失败；只写类型 `err(ArenaError)` 则一直正常。台账已追加更正。
- **打算怎么改？** ① 比较前统一把 `arena` 读守卫包着的值取出来，守卫照常校验和释放；② 补上 `arena` 族类型作泛型实参时的字典；③ `=> err(E.Variant)` 改成按变体判定，与 `assert(x is err(E.Variant))` 同一结果（规范第 2 节和完整范例都这样写）。
- **会有什么影响？** 只改运行结果，不改任何静态诊断；B2a / B2b 收紧的跨族检查不能被放松。`library/`、`benchmarks/` 不应有变化。
- **不做什么？** 不给 `err(...)` 里写错的变体名加静态报错（规范没定诊断码，另登规范缺口）；不修 `handle` / `gc` 族的同类问题（只记录）。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261129-std-prep-jrt-fixes`。

#### 详细文档链接
- 交接单：[T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)
- 依据：[`std` 第一阶段计划](../../../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3 B-2～B-4；台账 `D321`、`D322`、`D323`

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-29 03:37:30 +09:00）

- **做了什么**：这一步把三处运行期缺口的来龙去脉和基线现状全部实测摸清了，没有写实现代码，设计卡已落盘提交。第一处查实 arena 字符串和只读/可写切片读出视图做判等时因未解开隐式读守卫被误判跨族，且确认解包须放在独立入口以免误伤借用传递和既有跨族防线；第二处确认只有 arena 族漏了泛型字典放行，句柄和托管堆对照格已全部通过；第三处意外查出单行错误断言对用户自定义错误会误放行错误变体、对带字符串载荷的错误还会报内存泄漏，已按同触点小改动口径一并纳入方案，并把操作数静态校验空白登记为新规范缺口 G-47。三处都有现行规范依据、无待用户拍板事项，可直接进入核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m51s · 测试耗时 0s · Token 463.9k（in 384.0k / out 79.9k / think 43.5k / cache 8.34M） · 1 轮
- **相关产出**：提交 `d52a1dd0` · [docs/log/tasks/T-20261129-std-prep-jrt-fixes.md](../../../log/tasks/T-20261129-std-prep-jrt-fixes.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-29 03:39:05 +09:00）

- **做了什么**：实施方要修参考执行器的三个毛病：从 arena 字符串读出来的值不能跟普通字符串比较；arena 指针放进 Vec 这类泛型容器时跑不起来；蓝图测试写 err(某错误.某变体) 时判错。我对照现行代码核过，方案都落在已有入口上，没有另起一套逻辑，也没有放松跨族比较的检查。实施方还额外查出 D323 的一个反向毛病：用户自定义错误写错变体名，现在会被误判通过；另外顺手修了单行断言里带 String 载荷的错误值会泄漏的问题。这两处都在同一个函数里，改动很小，符合连带修复的条件。全仓现有语料里没有会因此改变结果的断言，所以放行进入编码，只补了几条验证要求。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m32s · 测试耗时 0s · Token 780.2k（in 24 / out 7.9k / think 3.7k / cache 693.6k） · $0.93 · 14 轮
- **相关产出**：提交 `201cc864` · [docs/handoff/T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)

#### 步骤 3：编码与自检（2026-11-29 04:01:02 +09:00）

- **做了什么**：jrt 和 JS 代码生成的三处缺口已全部根本修复并通过自检，正待独立验收。现在从 arena 读出的字符串和切片可以正常判等且仍按规范保持借用计数、不放松跨族检查；arena 族指针和切片可以正常放进 Vec、SlotBuf 以及各类泛型结构体和泛型函数里使用；蓝图测试里的 => err(E.Variant) 也会精确核对最外层错误类型和变体，不再把内建错误误判失败或把错的用户变体误判通过，同时顺手修掉了带字符串载荷的错误断言泄漏问题。全量 42 项回归、3000 轮新种子模糊测试、全仓 6617 个文件的影响面扫描和 5 刀撤回变异全部过关，静态检查结果零变动。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 21m54s · 测试耗时 0s · Token 336.4k（in 264.1k / out 72.4k / think 14.2k / cache 18.81M） · 2 轮
- **相关产出**：提交 `6b39af75` · [docs/log/tasks/T-20261129-std-prep-jrt-fixes.md](../../../log/tasks/T-20261129-std-prep-jrt-fixes.md) · [docs/handoff/T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)

#### 步骤 4：主控预检与全量回归（2026-11-29 04:07:07 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-std-prep-jrt-fixes。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m2s
- **相关产出**：提交 `56d7790b`

#### 步骤 5：独立验收（REWORK）（2026-11-29 04:26:11 +09:00）

- **做了什么**：这单修的三个参考执行毛病（arena 字符串读出来比较报错、Vec<arena 节点> 跑不起来、蓝图测试 => err(错误.变体) 判错）都修对了，我另写的跨模块、导入、别名、同名错误类型等探针也全部得到正确结果，基线上这些探针有 5～8 处是错的。退回的原因只有一个：实施方新加了一道“守卫已经释放就报错”的保护，但现有测试没真正锁住它——我把这行删掉，测试依然全绿，而实际效果是对已释放的守卫判等会悄悄返回 true。所以要实施方补一两条测试把它锁死，代码本身不用改。另外顺带发现一个老问题（不是这单引入的）：从 .jni 入口做检查时不会检查配对 .jn 的函数体，已登记为 D324 待排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 6m56s · 测试耗时 12m3s · Token 5.91M（in 102 / out 34.4k / think 8.6k / cache 5.72M） · $3.11 · 55 轮
- **相关产出**：提交 `0ea0db87` · [docs/tests/2026-11-28_std_prep_jrt_fixes_acceptance.md](../../../tests/2026-11-28_std_prep_jrt_fixes_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h01_local/h01.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h01_local/h01.jn)（共 13 个探针文件） · [docs/handoff/T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)

#### 步骤 6：返工修改（第 1 轮）（2026-11-29 04:35:01 +09:00）

- **做了什么**：首轮验收提出的三项返工已全部补齐并通过自检。首先在运行时测试里单独补上了 arena 保持存活、只释放守卫的场景，分别锁定了视图守卫和单对象守卫在失效后再判等必须报 UAF，并实测撤回守卫存活校验后这两条都会精准变红；其次给蓝图测试的跨模块夹具补上了对实现文件的零诊断前置检查；最后更正了任务日志和回测清单中的覆盖说明与实测数字。全量 42 项回归、目录一致性检查和 preflight 门禁全部一次通过，静待独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m48s · 测试耗时 0s · Token 132.6k（in 111.7k / out 20.9k / think 4.9k / cache 2.37M） · 3 轮
- **相关产出**：提交 `30fb1d90` · [docs/log/tasks/T-20261129-std-prep-jrt-fixes.md](../../../log/tasks/T-20261129-std-prep-jrt-fixes.md) · [docs/handoff/T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)

#### 步骤 7：主控预检与全量回归（2026-11-29 04:39:37 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-std-prep-jrt-fixes。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m33s
- **相关产出**：提交 `b785bd39`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-11-29 04:52:26 +09:00）

- **做了什么**：上一轮退回只是因为有一道新加的安全检查没被测试锁住。这一轮实施方没改编译器代码，只补了测试。我把这道检查删掉再跑，新测试马上报错，说明确实锁住了。首轮写的各类探针（跨模块、导入、别名、同名错误类型）复跑也全部正确，回归 42 项全过，fuzz 没发现健全性缺陷，所以这三处修复按“根本解决”验收通过。另有一个老问题 D324（从 .jni 入口检查时不检查配对 .jn 的函数体）不是这单引入的，已在首轮登记，等后续排期。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m18s · 测试耗时 11m27s · Token 1.46M（in 16 / out 6.3k / think 342 / cache 1.43M） · $0.64 · 9 轮
- **相关产出**：提交 `ccd9c0d9` · [docs/tests/2026-11-28_std_prep_jrt_fixes_acceptance_rework.md](../../../tests/2026-11-28_std_prep_jrt_fixes_acceptance_rework.md) · [docs/handoff/T-20261129-std-prep-jrt-fixes.md](../../../handoff/T-20261129-std-prep-jrt-fixes.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261129-std-prep-jrt-fixes · jrt / 代码生成三处缺口：arena str 读出值判等（D321）、arena 族泛型实参字典（D322）、蓝图测试 => err(E.Variant)（D323）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h29m（Agent 55m19s + 测试 34m5s）
- **累计 Token 与费用**：agy 932.9k · claude 8.16M ($4.67)
- **详细文档**：[任务日志](../../../log/tasks/T-20261129-std-prep-jrt-fixes.md) · [交接单](../../../handoff/T-20261129-std-prep-jrt-fixes.md) · [详细流水](runs/T-20261129-std-prep-jrt-fixes.md)
- **需你留意的任务事项（共 7 项）**：
  - 新登记规范缺口台账 G-47（.jni jenny_test 单行断言 => err(...) 操作数的静态校验规则与诊断码未定，本单不新增静态诊断，仅对多余路径段在运行期失败关闭判 fail）
  - D323 实测补充并根治了基线的用户错误变体假阳性（如 => err(MyErr.Other) / => err(MyErr.Nope) 此前因 nomName 丢弃变体名被误放行，修复后均正确判 fail）
  - D323 同触点连带修复（SOP §4.3，第 0 步核对已同意）：emitAssert 改用 gplace 并将 unwindTo/stackRestore 提前至 TestFail 抛出之前，消除含拥有载荷错误与拥有期望值在通过和失败两条路径上的 LEAK
  - D322 对照确认 handle 族与 gc 族 10 格全部已 pass、无遗留字典缺陷；jrt.ts 中 layoutOfName/typeId 的 arena 分支仅为无 typeQuery 时的兜底，以 sema/type_id.ts 为唯一真值
  - D324（🔴 Major，基线既有、范围外，首轮已登记）仍开放：以 .jni 为入口的 check/run 不检查配对 .jn 的函数体，需排期修复。
  - D323 修复纠正了基线上 => err(E.其他变体) 的假阳性，历史上误 pass 的同类蓝图断言在新口径下会变 fail，属纠正。
  - G-47（err(...) 操作数的静态校验规则未定）仍开放，多余路径段目前只在运行期判 fail。
<!-- ORCH:END:human_summary -->
