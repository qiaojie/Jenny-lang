# 批次 `B-20261122-d233` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261122-d233-readonly-view-write | 修复只读视图经转存或结构体转手后可写（D233） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 8/8） | orch/T-20261122-d233-readonly-view-write | [交接单](../../../handoff/T-20261122-d233-readonly-view-write.md) · [流水](runs/T-20261122-d233-readonly-view-write.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261122-d233-readonly-view-write | 完成 D233 第 0 步触点扫描、设计卡与全仓影响预测，核实发现现行规范未唯一界定顶层切片视图的可写条件，按交接单停止：任务 T-20261122-d233- | 低 | 已处理 | [issues/T-20261122-d233-readonly-view-write.md](issues/T-20261122-d233-readonly-view-write.md) | — |
| P02 | T-20261122-d233-readonly-view-write | agy 调用超时（2400 秒）：阶段 IMPLEMENTING 里 agy 超过 2400 秒未返回，已终止子进程。worktree、原始日志与会话都已保留， | 中 | 已处理 | [issues/T-20261122-d233-readonly-view-write.md](issues/T-20261122-d233-readonly-view-write.md) | — |
| P03 | T-20261122-d233-readonly-view-write | 实施线声称完成，但没有产生新提交：阶段 IMPLEMENTING 里 agy-code 返回了回执，但 orch/T-20261122-d233-readonl | 低 | 已处理 | [issues/T-20261122-d233-readonly-view-write.md](issues/T-20261122-d233-readonly-view-write.md) | — |
| P04 | T-20261122-d233-readonly-view-write | 验收线报告健全性缺陷 1 个：验收线回执 metrics.soundness_defects = 1。红线零容忍：不自动返工，等用户裁定。 | 高 | 已处理 | [issues/T-20261122-d233-readonly-view-write.md](issues/T-20261122-d233-readonly-view-write.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261122-d233-readonly-view-write | 规范裁定：完成 D233 第 0 步触点扫描、设计卡与全仓影响预测，核实发现现行规范未唯一界定顶层切片视图的可写条件，按交接单停止 | 已拍板 | 选 A：按推荐 | [decisions/T-20261122-d233-readonly-view-write_Q1.md](decisions/T-20261122-d233-readonly-view-write_Q1.md) |
| Q02 | T-20261122-d233-readonly-view-write | 运行异常：agy 调用超时（2400 秒） | 已拍板 | 选 A：继续跑 | [decisions/T-20261122-d233-readonly-view-write_Q2.md](decisions/T-20261122-d233-readonly-view-write_Q2.md) |
| Q03 | T-20261122-d233-readonly-view-write | 运行异常：实施线声称完成，但没有产生新提交 | 已拍板 | 选 A：确认实现提交 a7fbf270 与文档闭环 af89e6a8 已完备，直接进入主控预检与独立验收 | [decisions/T-20261122-d233-readonly-view-write_Q3.md](decisions/T-20261122-d233-readonly-view-write_Q3.md) |
| Q04 | T-20261122-d233-readonly-view-write | 健全性红线：验收线报告健全性缺陷 1 个 | 已拍板 | 选 A：记录台账即可 | [decisions/T-20261122-d233-readonly-view-write_Q4.md](decisions/T-20261122-d233-readonly-view-write_Q4.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次只有一单，修复 P-07 定点复核时发现的现有内存安全漏洞 `D233`，含**第 0 步先审方案再写代码**，实施模型 **`gemini-4-neon-high`**，独立验收模型 **`opus-high`**。

> **何时启动：** 本单和 Wave 0 批次的 P-33 单（`T-20261122-p33-nonview-boxable`）都会改 `ownership_checker`，同时跑容易冲突。建议等 P-33 单合入 `develop` 后再启动本批次；它必须在 `S2.3`（Wave 1）开工前完成。

#### 任务 1：`T-20261122-d233-readonly-view-write` —— 只读的数据不能被被调函数改掉

- **要解决什么问题？**
  - Jenny 的函数参数默认只读：被调函数不能改调用方传进来的数据。直接写 `xs[0] = 9` 确实会报错，但先转存一下 `var l = xs; l[0] = 9` 就能写，检查器不报错。实测中，调用方以只读方式传进去的列表，被调函数这样一转就改掉了，调用方看到的值从 1 变成 9。把只读的切片装进结构体再交出去，也能同样改写。
  - 规范早就写明“经只读视图不能形成可写位置”，是编译器没实现。这也是后续 Arena（`S2.3`）安全论证的前提：Arena 借出的只读视图必须真的只能读。
- **打算怎么改？**
  1. **先审方案（第 0 步）：** 找出“能不能写”的判定在哪、为什么漏；按规范写出准确规则（建议：经视图写入时，看视图的来源，来源里只要有只读的东西就不能写）；扫一遍全仓，预测哪些现有代码会受影响。如果规范不足以唯一确定规则，或影响面大，就停下来请你裁定。
  2. **只改一处判定：** 不在各个写入点另加平行检查。违例报现有的 `E0106`，并说明视图来自哪个只读来源、该怎么改。
  3. **补齐测试：** 转存、子切片、函数返回、分支合流、结构体字段转手等反例，可写来源的正例，以及“调用方的值不再被改”的运行验证。
- **不动什么？** 不改规范和诊断码登记；不做 Arena 相关规则；不改编排工具。

#### 详细文档链接
- 交接单：[T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)
- 编译器台账（`D233`）：[docs/ledger/compiler.md](../../../ledger/compiler.md)
- 复核探针：[2026-11-22_p07_d2_review_probes](../../../design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/results.txt)
- 规范 core/02 位置表：[core/02_ownership_and_borrowing.md](../../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：人工决策 Q1（选 A）（2026-11-22 21:42:58 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md](decisions/T-20261122-d233-readonly-view-write_Q1.md)

#### 步骤 2：第 0 步：触点扫描与设计卡（2026-11-22 21:46:24 +09:00）

- **做了什么**：已按你拍板的方案 A（顶层切片看来源根是否全都可写，复合值里的视图字段一律只读）把第 0 步设计卡和影响预测定稿。方案把原本分散在 5 处的“能不能写”判断统一收口到唯一入口，不新增平行表，并顺手补上了通过句柄写守卫绕进结构体视图字段、结构体视图字段转存洗白、以及只读切片传给 own 视图形参后越权改写这三处隐藏旁路。全仓 4,185 个文件核对下来，现有规范语料零受影响，只有 6 个专门复现本漏洞的探针会如期转为报错，现交验收线核对后即可动工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m24s · 测试耗时 0s · Token 47.4k（in 28.6k / out 18.8k / think 8.7k / cache 1.35M） · 2 轮
- **相关产出**：提交 `99e83545` · [docs/log/tasks/T-20261122-d233-readonly-view-write.md](../../../log/tasks/T-20261122-d233-readonly-view-write.md)

#### 步骤 3：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-22 21:49:25 +09:00）

- **做了什么**：The plan is approved and can go to coding. The implementer correctly found why the old check let these writes through: it only asked whether the variable doing the write was writable, never where the view came from. Every write check now goes through one function, and no side bookkeeping table is added. I'm attaching 5 additions. The main one: the plan's "came out of a struct field, so read-only" marker gets lost when a value passes through a function return. For example, pack a view into a struct with one function, take it back out with another, and you can still write to it. The marker must be applied based on the type it flows into. Also, some existing code reads these markers as plain strings and would quietly drop the information, which weakens an unrelated escape check. Both must be fixed during coding, and each needs a test.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m58s · 测试耗时 0s · Token 1.28M（in 36 / out 16.1k / think 8.5k / cache 1.17M） · $1.32 · 21 轮
- **相关产出**：提交 `11306a0c` · [docs/handoff/T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)

#### 步骤 4：人工决策 Q2（选 A）（2026-11-22 22:30:19 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续跑。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q2.md](decisions/T-20261122-d233-readonly-view-write_Q2.md)

#### 步骤 5：编码与自检（2026-11-22 22:32:01 +09:00）

- **做了什么**：已完成 D233 只读视图与复合值视图字段可写性单一入口收口（a7fbf270）及三件套文档闭环（af89e6a8），自检 40/40 与 preflight 8/8 通过（耗时与 Token 已计入任务总账）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `af89e6a8` · [docs/log/tasks/T-20261122-d233-readonly-view-write.md](../../../log/tasks/T-20261122-d233-readonly-view-write.md) · [docs/handoff/T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)

#### 步骤 6：人工决策 Q3（选 A）（2026-11-22 22:38:11 +09:00）

- **做了什么**：用户拍板选择 A（resume）：确认实现提交 a7fbf270 与文档闭环 af89e6a8 已完备，直接进入主控预检与独立验收。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q3.md](decisions/T-20261122-d233-readonly-view-write_Q3.md)

#### 步骤 7：主控预检与全量回归（2026-11-22 22:40:45 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261122-d233-readonly-view-write。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m31s
- **相关产出**：提交 `13cbb576`

#### 步骤 8：独立验收（健全性缺陷熔断）（2026-11-22 22:53:08 +09:00）

- **做了什么**：这次修复把“这个位置能不能写”的判断收到了一处，q2、q3、q4 这些转存、结构体转手的漏洞都堵上了，回归、模糊测试和我做的 4 刀撤回实验也都通过。但我另写的探针发现还有一个漏洞：函数里有个闭包，闭包的参数恰好和外层只读参数同名时，检查器按名字去找来源，找到的是闭包那个可写参数，就放行了写入。实际运行时，调用方传进来的只读数据被改掉了。这属于安全保证被打破，按规矩不能直接通过。建议退回给实施方再修一轮：让来源记录能准确指回是哪个参数，不再只认名字。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 9m30s · 测试耗时 2m51s · Token 6.85M（in 102 / out 56.0k / think 18.0k / cache 6.61M） · $3.92 · 95 轮
- **相关产出**：提交 `ede395f7` · [docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/results.txt](../../../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/results.txt)（共 29 个探针文件） · [docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/run_probes.mjs](../../../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/run_probes.mjs) · [docs/tests/2026-11-22_d233_readonly_view_write_acceptance.md](../../../tests/2026-11-22_d233_readonly_view_write_acceptance.md) · [docs/handoff/T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)

#### 步骤 9：人工决策 Q4（选 A）（2026-11-22 22:54:32 +09:00）

- **做了什么**：用户拍板选择 A（resume）：记录台账即可。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q4.md](decisions/T-20261122-d233-readonly-view-write_Q4.md)

#### 步骤 10：编码与自检（2026-11-22 23:06:01 +09:00）

- **做了什么**：本次返工彻底修掉了独立验收查出的闭包同名形参遮蔽漏洞：给所有形参来源标记都补上了唯一身份编号，不再按裸名字从栈顶硬找，现在外层只读形参就算和闭包里的可变形参撞名也能准确拦住写入，外层可变形参和闭包只读形参撞名也不再误报。与此同时，把验收报告里提到的两组外围观察项（多层嵌套切片写入口径、跨包同名模块摘要串号）按要求登记进了台账，并把这组撞名正反例补进单函数语料库，撤回变异证实三条用例全部变红。全套验收留出探针、40 项回归测试、309 项清单覆盖、3000 轮随机模糊测试和 4185 个文件的全仓影响预检已全部通过且工作区干净，现在可以进入独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m27s · 测试耗时 0s · Token 141.8k（in 107.8k / out 34.0k / think 13.0k / cache 6.65M） · 5 轮
- **相关产出**：提交 `7b60f3ab` · [docs/log/tasks/T-20261122-d233-readonly-view-write.md](../../../log/tasks/T-20261122-d233-readonly-view-write.md) · [docs/handoff/T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)

#### 步骤 11：主控预检与全量回归（2026-11-22 23:08:32 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（40/40），已推送工作分支 orch/T-20261122-d233-readonly-view-write。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m29s
- **相关产出**：提交 `b9e67702`

#### 步骤 12：独立验收（PASS_WITH_NOTES）（2026-11-22 23:14:37 +09:00）

- **做了什么**：上一轮查出的漏洞是：闭包参数和外层只读参数同名时，只读数据能被改写。这次实施方给每个参数记了唯一编号，检查器不再只认名字，从根上解决了。我把上一轮的探针全部重跑了一遍，又专门针对新做法加了 5 个更刁钻的写法（两层闭包重名、借闭包返回值绕道、相邻分支变量重名等），全部拦得住；故意撤掉这次的修复后，测试会立刻报错，说明这次修复有测试锁住。剩下几处不影响安全的小尾巴（嵌套切片的规则要你拍板、个别报错文字不准、旧探针豁免待收口）已经登记台账，所以判定通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m19s · 测试耗时 2m45s · Token 4.49M（in 38 / out 17.6k / think 4.9k / cache 4.42M） · $1.67 · 32 轮
- **相关产出**：提交 `638a0fb4` · [docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h15_shadow_closure_return.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h15_shadow_closure_return.jn)（共 7 个探针文件） · [docs/tests/2026-11-22_d233_readonly_view_write_acceptance.md](../../../tests/2026-11-22_d233_readonly_view_write_acceptance.md) · [docs/handoff/T-20261122-d233-readonly-view-write.md](../../../handoff/T-20261122-d233-readonly-view-write.md)

#### 步骤 13：合入前预演合并门禁（2026-11-22 23:18:14 +09:00）

- **做了什么**：在 orch/T-20261122-d233-readonly-view-write 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（40/40），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m33s
- **相关产出**：提交 `f565ef5a`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261122-d233-readonly-view-write · 修复只读视图经转存或结构体转手后可写（D233）

- **结论**：独立验收与合入前门禁全部通过，分支 `orch/T-20261122-d233-readonly-view-write` 已推送，待你合入 develop。
- **总耗时拆解**：总 1h40m（Agent 1h25m + 测试 14m9s）
- **累计 Token 与费用**：agy 1.22M · claude 12.62M ($6.91)
- **详细文档**：[任务日志](../../../log/tasks/T-20261122-d233-readonly-view-write.md) · [交接单](../../../handoff/T-20261122-d233-readonly-view-write.md) · [详细流水](runs/T-20261122-d233-readonly-view-write.md)
- **需你留意的事（共 6 项）**：
  - E27 视图逃逸矩阵的 mut_param 切片夹具原用只读形参作初值，已按 D233 改为 mut p: []u8；2026-11-05_r15_probes.cases 中 NM1/NM5/NRb6 三条旧探针命中 D233 与 S4(a)，已沿 D114 先例在 probe_conform.ts 登记精确豁免（got: 拒绝 E0106）待验收线更新原文件期望。
  - 按用户 Q4 指示将验收报告 §6 其余两项观察项登记入台账：D234（H05 切片的切片与容器内视图路径中段只读口径待确认）与 D235（H20 跨包同名模块 FlowImpl 摘要建键串号）；probe_conform.ts 中 NM1/NM5/NRb6 三条 D233 豁免仍待收口时随验收线更新 r15 .cases 文件一并撤除。
  - D234 仍待用户确认：[][]T 内层视图写入目前按失败关闭拒绝，规范没写这一行。
  - 闭包调用结果和跨包同名模块（D235）的诊断里，来源都写成 static；拒绝方向正确，只是点名的来源不准。
  - r15 探针里 NM1、NM5、NRb6 的期望还没改，probe_conform.ts 的 3 条豁免仍在，需要后续一个能同时改两处的小单收口。
  - 首轮建议拆分的多函数反例语料（N37、N40、N41、N44、N46）没有拆；撤回变异仍能让每刀变红，不影响锁死结论。
<!-- ORCH:END:human_summary -->
