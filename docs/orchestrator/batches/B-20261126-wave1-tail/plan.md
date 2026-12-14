# 批次 `B-20261126-wave1-tail` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261126-d287-d164-call-moved-tuple-cmp | 修复 D287（drop 或移交 heap fn 闭包后再调用漏报 E0201，健全性 Major）+ D164（字面量元组作比较操作数：== 检查器崩溃、< 误报 E0345） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261126-d287-d164-call-moved-tuple-cmp | [交接单](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md) · [流水](runs/T-20261126-d287-d164-call-moved-tuple-cmp.md) |
| T-20261126-p29-tuple-step1 | P-29 第一步：元组声明 Tuple<...T>、分量访问 t.pN、元组模式、E0116/E0117、() 报错、去掉 8 元上限；val 解构所有权修复（关 D134、D153、D165+D276、D167、G-33，T12 转正，D147 val 解构部分） | T-20261126-d287-d164-call-moved-tuple-cmp | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261126-p29-tuple-step1 | [交接单](../../../handoff/T-20261126-p29-tuple-step1.md) · [流水](runs/T-20261126-p29-tuple-step1.md) |
| T-20261126-g41-literal-natural-type | G-41 字面量定型统一：约束求解后仍无约束的数值字面量取自然型 i64 / f64，标量、元组、数组与嵌套同一规则（规范同批改；关 G-41、D288、D295） | T-20261126-p29-tuple-step1 | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261126-g41-literal-natural-type | [交接单](../../../handoff/T-20261126-g41-literal-natural-type.md) · [流水](runs/T-20261126-g41-literal-natural-type.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261126-d287-d164-call-moved-tuple-cmp | 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/ | 低 | 已处理 | [issues/T-20261126-d287-d164-call-moved-tuple-cmp.md](issues/T-20261126-d287-d164-call-moved-tuple-cmp.md) | — |
| P02 | T-20261126-d287-d164-call-moved-tuple-cmp | 完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与：实施 D164（字面量元组作比较操作数 | 低 | 已处理 | [issues/T-20261126-d287-d164-call-moved-tuple-cmp.md](issues/T-20261126-d287-d164-call-moved-tuple-cmp.md) | — |
| P03 | T-20261126-d287-d164-call-moved-tuple-cmp | 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/ | 低 | 已处理 | [issues/T-20261126-d287-d164-call-moved-tuple-cmp.md](issues/T-20261126-d287-d164-call-moved-tuple-cmp.md) | — |
| P04 | T-20261126-d287-d164-call-moved-tuple-cmp | 【流程摩擦·claude-acceptance·独立复核】The acceptance prompt says to exclude docs/ when co | 低 | 已处理 | [issues/T-20261126-d287-d164-call-moved-tuple-cmp.md](issues/T-20261126-d287-d164-call-moved-tuple-cmp.md) | — |
| P05 | T-20261126-p29-tuple-step1 | 第 0 步设计卡结构完整：触点清单与 grep 实测齐全，有单一绑定产生点和唯一字段解析函数，没有平行状态表，16 条失：P-29 §4.7 推荐口径 A（附录 | 低 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P06 | T-20261126-p29-tuple-step1 | 完成 P-29 第一步全量实现、规范与四套真值源同步、73 条新语料（含 b12_val_lit 修复 `E0311-N：P-29 第一步（T-20261126 | 中 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P07 | T-20261126-p29-tuple-step1 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】plan.md 写明“由 plan_sync.ts 重写，勿手改”，但合并要求一笔提交解完冲 | 低 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P08 | T-20261126-p29-tuple-step1 | 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 311762004 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定 | 高 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P09 | T-20261126-p29-tuple-step1 | 定位并实测证实主控 fuzz 种子 311762004 的类型健全性缺陷在 merge-base d757770c 逐字：主控在验收前对 `T-20261126 | 高 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P10 | T-20261126-p29-tuple-step1 | impact_scan 出现预测清单之外的变化：preflight 退出码 2：全仓 impact_scan 里出现了第 0 步 impact-predict  | 中 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P11 | T-20261126-p29-tuple-step1 | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求做撤回变异时复制 worktree 并排除 docs/，但 spec_corp | 低 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P12 | T-20261126-p29-tuple-step1 | P-29 第一步核对合格：撤回变异 4 刀全部转红，40 个留出探针全部按预期，主控门禁 41/41，fuzz 0/0。：本单是 P-29 第一步，你在 Q3  | 低 | 已处理 | [issues/T-20261126-p29-tuple-step1.md](issues/T-20261126-p29-tuple-step1.md) | — |
| P13 | T-20261126-g41-literal-natural-type | 第 0 步设计卡的结构基本到位：只有一个入口 resolveExprType，11 处分散的默认值都列了删除方案，12 ：G-41 要把字面量统一成“先按约束求 | 中 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P14 | T-20261126-g41-literal-natural-type | 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt requires running the related  | 低 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P15 | T-20261126-g41-literal-natural-type | 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt says to rerun *-sync for gene | 低 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P16 | T-20261126-g41-literal-natural-type | 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 311762008 的差分模糊在导出副本上发现健全性缺陷：内存 2 / 类型 0。请先定 | 高 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P17 | T-20261126-g41-literal-natural-type | 定位并证实主控 fuzz 种子 311762008 报出的 2 处内存健全性缺陷（Arena 切片守卫重绑定 DOUBL：主控在验收提交 267bf30a 上用 | 高 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P18 | T-20261126-g41-literal-natural-type | 【流程摩擦·claude-acceptance·独立验收与对齐基准】Acceptance prompt, temporary copy for withdraw | 低 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P19 | T-20261126-g41-literal-natural-type | 验收线退回（验收线判定可自动返工（local_fix，非同根因）：F1 is a clear root cause inside this task's new | 低 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P20 | T-20261126-g41-literal-natural-type | Rework review 2 of G-41 at 4cca4d69: F1 and F2 are fixed, al：Task T-20261126-g41 | 高 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P21 | T-20261126-g41-literal-natural-type | Rework review 3 of G-41 at merge commit 0283d1a7: S1, S2 and：Task T-20261126-g41 | 高 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
| P22 | T-20261126-g41-literal-natural-type | Rework review 4 of G-41 at a02ba412. S3 is fixed and locked:：Task T-20261126-g41 | 低 | 已处理 | [issues/T-20261126-g41-literal-natural-type.md](issues/T-20261126-g41-literal-natural-type.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261126-d287-d164-call-moved-tuple-cmp | 规范裁定：完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与 | 已拍板 | 选 B：放宽字面量元组比较按自然型默认 i64/f64 | [decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md](decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md) |
| Q02 | T-20261126-p29-tuple-step1 | 规范裁定：第 0 步设计卡结构完整：触点清单与 grep 实测齐全，有单一绑定产生点和唯一字段解析函数，没有平行状态表，16 条失 | 已拍板 | 选 B：val 与 match / is / guard / while 一并收紧，统一报 E0201，写进 core/02 § | [decisions/T-20261126-p29-tuple-step1_Q1.md](decisions/T-20261126-p29-tuple-step1_Q1.md) |
| Q03 | T-20261126-p29-tuple-step1 | 预测外影响：完成 P-29 第一步全量实现、规范与四套真值源同步、73 条新语料（含 b12_val_lit 修复 `E0311-N | 已拍板 | 选 A：好的 | [decisions/T-20261126-p29-tuple-step1_Q2.md](decisions/T-20261126-p29-tuple-step1_Q2.md) |
| Q04 | T-20261126-p29-tuple-step1 | 健全性红线：定位并实测证实主控 fuzz 种子 311762004 的类型健全性缺陷在 merge-base d757770c 逐字 | 已拍板 | 选 B：授权扩单在本单内顺手修复 D296 | [decisions/T-20261126-p29-tuple-step1_Q3.md](decisions/T-20261126-p29-tuple-step1_Q3.md) |
| Q05 | T-20261126-p29-tuple-step1 | 预测外影响：impact_scan 出现预测清单之外的变化 | 已拍板 | 选 A：接受 | [decisions/T-20261126-p29-tuple-step1_Q4.md](decisions/T-20261126-p29-tuple-step1_Q4.md) |
| Q06 | T-20261126-p29-tuple-step1 | 返工上限：P-29 第一步核对合格：撤回变异 4 刀全部转红，40 个留出探针全部按预期，主控门禁 41/41，fuzz 0/0。 | 已拍板 | 选 A：接受 | [decisions/T-20261126-p29-tuple-step1_Q5.md](decisions/T-20261126-p29-tuple-step1_Q5.md) |
| Q07 | T-20261126-g41-literal-natural-type | 预测外影响：第 0 步设计卡的结构基本到位：只有一个入口 resolveExprType，11 处分散的默认值都列了删除方案，12  | 已拍板 | 选 A | [decisions/T-20261126-g41-literal-natural-type_Q1.md](decisions/T-20261126-g41-literal-natural-type_Q1.md) |
| Q08 | T-20261126-g41-literal-natural-type | 健全性红线：定位并证实主控 fuzz 种子 311762008 报出的 2 处内存健全性缺陷（Arena 切片守卫重绑定 DOUBL | 已拍板 | 选 A | [decisions/T-20261126-g41-literal-natural-type_Q2.md](decisions/T-20261126-g41-literal-natural-type_Q2.md) |
| Q09 | T-20261126-g41-literal-natural-type | 健全性红线：Rework review 2 of G-41 at 4cca4d69: F1 and F2 are fixed, al | 已拍板 | 选 A | [decisions/T-20261126-g41-literal-natural-type_Q3.md](decisions/T-20261126-g41-literal-natural-type_Q3.md) |
| Q10 | T-20261126-g41-literal-natural-type | 健全性红线：Rework review 3 of G-41 at merge commit 0283d1a7: S1, S2 and | 已拍板 | 选 A | [decisions/T-20261126-g41-literal-natural-type_Q4.md](decisions/T-20261126-g41-literal-natural-type_Q4.md) |
| Q11 | T-20261126-g41-literal-natural-type | 返工上限：Rework review 4 of G-41 at a02ba412. S3 is fixed and locked: | 已拍板 | 选 A：全部健全性问题已清零，R1为0命中边缘误拒，登记台账后立即收口 | [decisions/T-20261126-g41-literal-natural-type_Q5.md](decisions/T-20261126-g41-literal-natural-type_Q5.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的最后两张编码单，串行：先修健全性漏洞 `D287` 和 P-29 的前置小缺陷 `D164`，合入后再做 `P-29` 第一步（两单都改检查器的所有权与元组一带）。配对比较收口单另开批次 [`B-20261126-paired-sig-closeout`](../B-20261126-paired-sig-closeout/plan.md)，与本批并行。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**。

#### 第 1 单：`T-20261126-d287-d164-call-moved-tuple-cmp` —— 释放或移交 `heap` 闭包后再调用没拦住；字面量元组比较崩溃

- **要解决什么问题？** `val cb: heap fn() -> i64 = new heap fn…` 之后 `drop cb`，再 `cb()`，检查器一声不吭，运行时读到已释放的槽（`READ_MOVED`），是释放后使用（台账 `D287`，🔴 Major）。是上一单验收时 fuzz 撞出来的，基线就有。
- **打算怎么改？** 调用 `cb()` 本身就是一次“读 `cb`”，让它走和普通读同一个“是否已移交”的判定入口，已 `drop` 或已 `own` 移交就报 `E0201`，不在调用处另写一份判断。
- **怎么验证？** 先把“被调形态 × 失效方式 × 调用形态”扫一遍（例如字段里的闭包、`own` 传走之后、分支一侧 `drop`、循环里 `drop`），漏的格都补反例；复跑撞出问题的 fuzz 种子应为 0 缺陷，撤回修复后反例要变红。
- **顺带修 `D164`（你 2026-11-26 定并入）：** `(1, 2) == (1, 2)` 这种两边直接写元组字面量的比较会让检查器崩溃，`(1, 2) < (1, 3)` 误报“操作数须为数值”；先绑定成变量再比较就正常。改成字面量按另一侧或自身分量定型，再走和变量同一套比较判定，并在比较矩阵里补上字面量这一类格。和 `D287` 根因无关，各自一次提交。
- **不做什么？** 不改规范；`val` 解构的所有权问题和元组读分量都留给第 2 单。
- **规模：** 两个小修，不走第 0 步审核（但要求先在日志写根因和扫描结果再动代码），实施 60 分钟、验收 45 分钟。

#### 第 2 单：`T-20261126-p29-tuple-step1` —— 让元组能读出分量（P-29 第一步）

- **要解决什么问题？** 元组今天能构造、能整体传递和比较，但**读不出分量**：`t.0`、`t.p0`、`val (a, b) = t`、`match` 里的元组模式全部报错。原因是元组根本没有字段声明。另外 `val` 解构有两个所有权漏洞：从只读借用里 `own` 移出不报错（`D165`，并入了 `D276`）、`own` 解构后原宿主还能用（`D167`）。
- **打算怎么改？**（P-29 已于 2026-11-23 拍板，10 项全部按推荐）
  - 内建蓝图里用一个声明定义元组：`struct Tuple<...T> { pub ...p: T }`，`(A, B)` 就是 `Tuple<A, B>`，分量是字段 `p0`、`p1`……；`...T`（参数包）只允许出现在内建声明里，用户代码写报新码 `E0117`。
  - `t.p0` 就是普通字段访问，赋值、`mut` 实参、`own` 部分移出、借用跟踪都照搬结构体规则，不开元组特例。
  - 元组模式 `(a, b)` 在 `val` / `match` / `is` / `for` 里都能用；`val` 解构和 `match` 同口径：不写 `own` 是借用，写 `own` 才拿走所有权并让原宿主作废。
  - `t.0`、`a.0` 报新码 `E0116`，提示改写成 `t.p0` 或 `a[0]`；`()` 不再是类型，报错提示改用 `void`。
  - 去掉“元组最多 8 个分量才能比较 / 哈希”的限制；原来的临时措施 `T12`（按分量判定 `Eq` 等）转为正式规则写进规范。
- **会有什么影响？** 新增拒绝只该来自 `()`、`...T`、`t.0` 和两个所有权漏洞的收口；新增接受只该来自元组读写和模式。`library/`、`benchmarks/` 应零变化，有变化就停下。
- **第 0 步重点：** 结构设计卡（新语法节点在全仓的构造 / 拷贝点、`val` 解构和 `match` 合用一个绑定入口）、元组 × 三态 × 分量操作的正交扫描、在今天的基线上重测影响面。
- **不做什么？** 参数包约束、给元组写 `impl` 或方法、按分量算穷尽性、值层变参、栈闭包 `own` 捕获（`D147` 另一半）、`D164`。
- **规模：** 大单，规范、内建蓝图、生成物、编译器、参考执行、语料同批切换。实施 120 分钟、验收 60 分钟。

#### 第 3 单：`T-20261126-g41-literal-natural-type` —— 字面量没写类型时统一按 `i64` / `f64`（2026-11-26 追加）

- **要解决什么问题？** 规范写的是“表达式里的数字字面量没有任何类型线索时报错（`E0312`），不默认 `i64`”。但编译器早就在好几处默认了：数组字面量 `[1, 2] == [1, 2]`、`for x in [1, 2, 3]`、泛型调用 `mx(3, 5)`、`for i in 0..10` 都按 `i64` 通过；`D164` 你选了 B 之后元组比较也按 `i64`；只有标量 `1 < 2` 还报错。同时还有几处真缺陷：`a == [1, 2]`（`a` 是 `u8` 数组）误报类型不符（`D288`），`[(1, 2)] == [(1, 2)]`、`match (1, 2)`、`[] == []` 让检查器崩溃（`D295`）。
- **打算怎么改？** 规则统一成一句：**字面量先按上下文定型，实在没有任何线索时整数取 `i64`、浮点取 `f64`**；标量、元组、数组、嵌套全部一样，编译器只在一个地方做这件事，删掉散在各处的默认。对侧有类型时优先按对侧（修 `D288`）；`null`、空数组没有默认类型，仍报 `E0312`。声明变量必须写类型（`val t = (1, 2)` 报 `E0311`）这条不变。core/01 §1.1、next/00 §2.1、next/08 的 `E0312` 说明同批改。
- **会有什么影响？** 行为上只放宽：今天报 `E0312` 的标量常量比较、全字面量分支合流等变成接受；现有语料只有 `E0312-N1`（`1 > 2`）要翻成正例、`E0311-N20` 去掉 `E0312` 期望。`library/`、`benchmarks/` 应零变化。
- **为什么排在 P-29 之后？** 两单都改元组 / 字面量定型，P-29 还把元组改成有声明的类型，本单在它之上做，避免冲突。
- **规模：** 中等，带第 0 步（先重测现状矩阵、定唯一入口），实施 90 分钟、验收 60 分钟。

#### 开跑前确认（2026-11-26 你已拍板）

1. **`D164` 并入第 1 单**（按建议）：作为第 1 单的第二项，与 `D287` 各自一次提交；任务 ID 相应改为 `T-20261126-d287-d164-call-moved-tuple-cmp`。
2. **P-29 交接单由 `claude-code` 起草**，第 0 步由验收线核对，核对意见按编排流程追加进交接单（你同意按此派单）。
3. **第 3 单（`G-41`）的口径：选 (a) 全部统一**——约束求解后仍无约束的数值字面量一律取 `i64` / `f64`，标量、元组、数组与嵌套同一规则，`1 < 2` 合法；`null`、空数组仍报 `E0312`；声明处须写类型不变。**不另写提案**：以本次确认作为拍板，提案要求的正反例表与回测反查放进第 0 步由验收线核对。记录在交接单末尾“用户已定”与 `G-41` 台账。

#### 开跑

推送本批派单提交后运行 `node tools/orchestrator.ts run B-20261126-wave1-tail`。第 2 单会等第 1 单合入 `origin/develop` 后自动开工（第 1 单已合入），第 3 单等第 2 单合入后开工。

#### 详细文档链接
- 交接单：[T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)、[T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)
- 提案：[P-29](../../../design/archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md)（§5 正反例表、§6 触点清单、§7 实施拆分、附录 E 拍板结论）
- 交接单（第 3 单）：[T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)；起草实测：[探针与结果表](../../../design/archive/v0.2-acceptance-probes/2026-11-26_g41_drafting_probes/README.md)
- 台账：[`G-41`](../../../ledger/spec_gap_ledger.md)、[`D288`](../../../ledger/compiler.md#d288)、[`D295`](../../../ledger/compiler.md#d295)、[`D287`](../../../ledger/compiler.md#d287)、[`D164`](../../../ledger/compiler.md#d164)、[`D153`](../../../ledger/compiler.md#d153)、[`D165`](../../../ledger/compiler.md#d165)、[`D167`](../../../ledger/compiler.md#d167)、[`D276`](../../../ledger/compiler.md#d276)、[`D147`](../../../ledger/compiler.md#d147)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261126-d287-d164-call-moved-tuple-cmp · 修复 D287（drop 或移交 heap fn 闭包后再调用漏报 E0201，健全性 Major）+ D164（字面量元组作比较操作数：== 检查器崩溃、< 误报 E0345）

#### 步骤 1：编码与自检（待用户裁定）（2026-11-26 21:01:15 +09:00）

- **做了什么**：开工核查时发现，D287 的根因和修复方案都很明确（而且顺带查出同入口在调用参数里消费被调闭包时的同源运行期违例），但 D164 的交接单要求和现行语言规范直接打架：规范明文规定比较运算两边都是没标类型的数字时不能默认当 i64、必须报缺类型约束（E0312），而交接单里要求原样通过的三个元组复现用例恰好两边都是裸数字 (1, 2)。因此我先停在未改代码的干净状态，请你拍板 D164 是按现行规范把裸数字元组比较改成报 E0312（同时修好带类型/布尔/字符串元组比较的崩溃与误报），还是放宽默认成 i64，或先暂停拆单。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m9s · 测试耗时 0s · Token 302.0k（in 263.8k / out 38.2k / think 23.5k / cache 4.24M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md) · [docs/handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)

#### 步骤 2：人工决策 Q1（选 B）（2026-11-26 21:04:05 +09:00）

- **做了什么**：用户拍板选择 B（resume）：放宽字面量元组比较按自然型默认 i64/f64。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md](decisions/T-20261126-d287-d164-call-moved-tuple-cmp_Q1.md)

#### 步骤 3：编码与自检（2026-11-26 21:26:36 +09:00）

- **做了什么**：按你拍板的方案，已经把两项问题都做完了根本修复并自检通过：一是补上了调用闭包绑定时的已移交检查和同调用读借用保护，彻底堵住释放或移交后再调用引发的内存隐患；二是按 Q1 选 B 补齐了字面量元组作比较操作数时的定型与有序比较放行，原先崩溃和误报的用例全部跑通且返回值正确。导出副本全量回归 41 项、目录核对、preflight 预检、四刀撤回变异以及两组 3000 次模糊测试全部零缺陷通过，扫描顺带发现的两个基线既有小问题已领号登记进台账待后续排期。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m29s · 测试耗时 0s · Token 254.4k（in 175.6k / out 78.8k / think 34.3k / cache 13.74M） · 2 轮
- **相关产出**：提交 `60a0c097` · [docs/log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md) · [docs/handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)

#### 步骤 4：主控预检与全量回归（2026-11-26 21:29:31 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-d287-d164-call-moved-tuple-cmp。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m52s
- **相关产出**：提交 `e54979b1`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-11-26 21:46:56 +09:00）

- **做了什么**：This ticket fixes two problems. First, calling a heap closure after it was dropped or handed off was not caught by the checker, which allowed use-after-free; it is now reported. Second, comparing two literal tuples such as (1, 2) == (1, 2) either crashed the checker or was wrongly rejected; per your choice B these now pass, defaulting to i64. I tested 36 extra cases the implementer had not seen (cross-module calls, aliases, .jni/.jn pairs, same-name shadowing), and they all behaved correctly. Removing either fix brings the corresponding tests back to red. While testing I found two old runtime bugs that predate this ticket, D291 and D292, and logged them in the ledger without blocking this ticket. I also logged that core/01 §1.1 still says these tuple comparisons should be rejected, so the spec needs a follow-up change to match your ruling (G-41).
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m8s · 测试耗时 3m15s · Token 6.98M（in 104 / out 63.1k / think 19.7k / cache 6.73M） · $4.17 · 55 轮
- **相关产出**：提交 `36f0fe27` · [docs/tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md](../../../tests/2026-11-26_d287_d164_call_moved_tuple_cmp_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/run_probes.mjs](../../../design/archive/v0.2-acceptance-probes/2026-11-26_d287_d164_call_moved_tuple_cmp_probes/run_probes.mjs)（共 5 个探针文件） · [docs/handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md)

#### 步骤 6：合入前预演合并门禁（2026-11-26 21:51:36 +09:00）

- **做了什么**：在 orch/T-20261126-d287-d164-call-moved-tuple-cmp 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（41/41），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m36s
- **相关产出**：提交 `aecff4c8`

#### 任务 T-20261126-p29-tuple-step1 · P-29 第一步：元组声明 Tuple<...T>、分量访问 t.pN、元组模式、E0116/E0117、() 报错、去掉 8 元上限；val 解构所有权修复（关 D134、D153、D165+D276、D167、G-33，T12 转正，D147 val 解构部分）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-26 23:16:10 +09:00）

- **做了什么**：已完成 P-29 第一步的开工前摸底和结构设计，核实产生式总数、空余报错码以及前置任务都已就绪，与字段可见性、Arena 和只读视图规则均无冲突，没有需要额外拍板的事项。摸底时顺手揪出了四处容易踩坑的隐藏联动：参考执行器原本还不认结构体记录模式，借用类型查表还在用旧的数字下标写法，分支块尾与左值类型表漏记了部分解构和无标注局部变量的类型，设计方案已把它们一并收口到单一入口。全仓影响面也重新扫清，库和基准预期零变化，42 处预期变化全落在历史探针里，已提交设计卡等待验收线核对后动工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m55s · 测试耗时 0s · Token 574.9k（in 503.3k / out 71.6k / think 37.2k / cache 9.82M） · 1 轮
- **相关产出**：提交 `897ff54b` · [docs/log/tasks/T-20261126-p29-tuple-step1.md](../../../log/tasks/T-20261126-p29-tuple-step1.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-26 23:18:46 +09:00）

- **做了什么**：实施方的第 0 步设计做得很扎实：元组声明、t.pN 访问、元组模式、val 解构的所有权修复，都收口到“一个字段解析函数 + 一个绑定产生点”，没有另开平行状态表，影响面预测和防线清单也齐。唯一问题是一条新报错。提案只规定了 val 解构：写了 own 之后，其余 Vec 这类分量也必须写 own 或用 _，至于报哪个码，提案没有写；设计卡则顺手把它套到了 match / if is 上，报 E0201。我在基线上实测，match e { E.A(own v, w) -> … } 这种 w 也是 Vec 的写法今天零报错，改完后会变成报错，可它既不在规范明文里，也不在交接单允许的新增拒绝名单里。请拍板：这条规则只管 val，还是 val 和 match 一并收紧，以及用哪个码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m32s · 测试耗时 0s · Token 1.28M（in 32 / out 14.4k / think 7.3k / cache 1.16M） · $1.32 · 17 轮
- **相关产出**：[docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 3：人工决策 Q1（选 B）（2026-11-26 23:21:42 +09:00）

- **做了什么**：用户拍板选择 B（resume）：val 与 match / is / guard / while 一并收紧，统一报 E0201，写进 core/02 §4.3，补进交接单 §5 新增拒绝白名单。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-p29-tuple-step1_Q1.md](decisions/T-20261126-p29-tuple-step1_Q1.md)

#### 步骤 4：编码与自检（待用户裁定）（2026-11-27 00:29:48 +09:00）

- **做了什么**：P-29 第一步（`Tuple<...T>`、`.pN`、`E0116`/`E0117`、`()` 报错、元组模式、去 8 元上限与 `T12` 转正、`val` 解构所有权及 Q1=B 兄弟分量规则、`jrt`/`gen` 支持）已全部落地，导出副本 41/41 回归、9 刀撤回变异与 2 颗新种子 fuzz 均全绿。因 `preflight` 第 6 项发现 24 个既有拒绝文件（4 个 P-29 探针的码替换/列号微调 + 20 个只读 `library/archive/v2.0_std/` 归档文件的 `.0`→`E0116` / `Tuple`→`E0339`）未列入第 0 步 `expected_other_change` 而返回退出码 2（新增拒绝 3 与新增接受 16 全部 100% 命中预测），未私改预测清单，请确认放行或授权补录。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h8m · 测试耗时 0s · Token 1.32M（in 1.08M / out 240.3k / think 57.5k / cache 32.56M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261126-p29-tuple-step1.md](../../../log/tasks/T-20261126-p29-tuple-step1.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 5：人工决策 Q2（选 A）（2026-11-27 00:32:29 +09:00）

- **做了什么**：用户拍板选择 A（resume）：好的。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-p29-tuple-step1_Q2.md](decisions/T-20261126-p29-tuple-step1_Q2.md)

#### 步骤 6：验收前合并基准并解冲突（1 个文件）（2026-11-27 00:33:41 +09:00）

- **做了什么**：这一步只做合并：把最新的 develop 合进 P-29 任务分支，过程中只有批次计划表的任务表冲突一处。我留了本分支里前两单更新的进度，即第 1 单已并入 develop、第 2 单待验收；再把 develop 新派的第 3 单 G-41 那一行加了进去，其余内容都是自动合并的。develop 这次带进来的全是文档，没有代码。台账没有撞号：本单没新增编号，develop 新增的是 D295 和 G-41。编译器类型检查实测通过，工作区是干净的，可以开始正式验收了。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m8s · 测试耗时 0s · Token 702.6k（in 32 / out 5.4k / think 678 / cache 647.5k） · $0.64 · 17 轮
- **相关产出**：提交 `7fc8d39c`

#### 步骤 7：返工修改（第 1 轮）（待用户裁定）（2026-11-27 00:43:28 +09:00）

- **做了什么**：排查完主控 fuzz 种子 311762004 抓到的类型健全性缺陷：它在基线 `origin/develop`（`d757770c`）上就能一字不差地复现，程序里完全没有元组，根因是旧代码对类型集泛型形参 `T: A | B` 的方法调用只检查了第一个候选的签名、没核对其他候选的参数类型和 `borrow` 形态。我已将其登记为基线既有高优台账 `D296`（`24c7ef5b`、`5388336d`），没有在 P-29 单里硬打补丁；请拍板是否放行 P-29 继续独立验收、单开清障单修 `D296`。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m · 测试耗时 0s · Token 93.9k（in 81.3k / out 12.6k / think 5.2k / cache 4.60M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261126-p29-tuple-step1.md](../../../log/tasks/T-20261126-p29-tuple-step1.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 8：人工决策 Q3（选 B）（2026-11-27 00:44:43 +09:00）

- **做了什么**：用户拍板选择 B（resume）：授权扩单在本单内顺手修复 D296。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-p29-tuple-step1_Q3.md](decisions/T-20261126-p29-tuple-step1_Q3.md)

#### 步骤 9：返工修改（第 1 轮）（2026-11-27 01:08:53 +09:00）

- **做了什么**：按 Q3=B 拍板在本单内根本修复基线既有类型健全性缺陷 D296（提交 9dab33cf）并完成收口（提交 d494b1f7）：在 decl_check/call_sig.ts 抽离 typeSetMethodSig / typeSetAssocFuncSig 与 resolveTypeSetField，新增 sigTypeSame / canonMethodTp / unifyTypeSetSlot，全量校验类型集各候选的方法（内建与用户 impl）、内建关联函数与字段的 self/参数三态、泛型形参、元数、参数类型、错误通道与返回类型一致性（跨候选不一致统一报 E0345），同时在 bounds.ts substCand 补 TypeFn 分支并在 member_access.ts 接入异型字段拦截；新增 9 条语料（E0345-N362～N369、E0345-P99），台账 D296 更新为待验收并只追加状态轨迹。实测 regress.ts 41/41 通过（E16 spec_corpus 2397/2397，E38 meth400 1.50s 全绿）、--catalog 309/309 一致、导出副本主控 fuzz 种子 311762004 归零（0 内存 / 0 类型健全性缺陷，3428 变异体 / 191,759 步）、第 10 刀撤回变异 M10 使 8 条反例全红、preflight.ts 第 1/2/3/4/5/7/8 项全通过且 impact_scan 零新增预测外差异（仅余 Q2 已批准的 24 处既有拒绝文件诊断码替换）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 24m7s · 测试耗时 0s · Token 394.8k（in 318.6k / out 76.2k / think 29.4k / cache 12.61M） · 4 轮
- **相关产出**：提交 `d494b1f7` · [docs/log/tasks/T-20261126-p29-tuple-step1.md](../../../log/tasks/T-20261126-p29-tuple-step1.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 10：主控预检拦截（预测外影响）（2026-11-27 01:09:49 +09:00）

- **做了什么**：impact_scan 发现第 0 步预测清单之外的变化，暂停等待你裁定。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 56s

#### 步骤 11：人工决策 Q4（选 A）（2026-11-27 01:11:16 +09:00）

- **做了什么**：用户拍板选择 A（resume）：接受。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-p29-tuple-step1_Q4.md](decisions/T-20261126-p29-tuple-step1_Q4.md)

#### 步骤 12：返工修改（第 1 轮）（2026-11-27 01:13:47 +09:00）

- **做了什么**：已经按照你在 Q4 中的决定，把之前确认过的 24 处既有拒绝文件的诊断变化补进任务日志的预测清单，并在交接单末尾补齐了本轮返工汇总。本次只改了日志和交接单文档，没有改动任何编译器或规范代码；重新跑完完整预检（含全仓影响面扫描和补丁普查），8 项检查全部一次通过、预测外变化归零。之前完成的 P-29 元组第一步功能、顺手修掉的类型集签名漏洞 D296、41 项回归测试以及主控模糊测试种子 311762004 归零结果全部继续有效，现在可以放心进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m29s · 测试耗时 0s · Token 33.5k（in 25.6k / out 7.9k / think 1.9k / cache 1.08M） · 5 轮
- **相关产出**：提交 `8e59001d` · [docs/log/tasks/T-20261126-p29-tuple-step1.md](../../../log/tasks/T-20261126-p29-tuple-step1.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 13：主控预检与全量回归（2026-11-27 01:16:47 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-p29-tuple-step1。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m57s
- **相关产出**：提交 `9643b587`

#### 步骤 14：独立返工复核（NEED_HUMAN）（2026-11-27 01:33:02 +09:00）

- **做了什么**：P-29 第一步这部分全部过关：元组 .pN 访问、元组模式、val 解构的所有权，以及 D165、D167、D276、T12 转正，我都用自己写的反例、跨模块例子和故意撤回关键代码的方法查过，没有发现问题。卡在你授权顺手修的 D296 上：现在的修法要求类型集里各个类型的同名方法签名完全一样，比规范写的“每个类型下这次调用都合法就行”更严。所以像一个方法收 i64、另一个收 i32、调用时传字面量 1 这种程序，原来能正确运行，现在会报错。这不影响安全，但属于本单新造成的误拒，规范和编译器的说法也对不上，所以请你定：先登记台账、本单直接收尾，还是退回改成逐个类型判断。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m25s · 测试耗时 5m47s · Token 12.32M（in 140 / out 56.4k / think 14.1k / cache 12.07M） · $5.06 · 72 轮
- **相关产出**：提交 `d885ac42` · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_p29_tuple_step1_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_p29_tuple_step1_acceptance_probes/README.md)（共 57 个探针文件） · [docs/tests/2026-11-26_p29_tuple_step1_acceptance_rework.md](../../../tests/2026-11-26_p29_tuple_step1_acceptance_rework.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 步骤 15：人工决策 Q5（选 A）（2026-11-27 01:35:00 +09:00）

- **做了什么**：用户拍板选择 A（resume）：接受。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-p29-tuple-step1_Q5.md](decisions/T-20261126-p29-tuple-step1_Q5.md)

#### 步骤 16：验收前合并基准并解冲突（1 个文件）（2026-11-27 01:35:38 +09:00）

- **做了什么**：这一步只是把最新的 develop 合进 P-29 任务分支。冲突只出在编译器问题台账上：本单登记的 D296 和 develop 新登记的 D297 正好加在同一个位置，编号不重复，我两条都留下，按编号先后排好了。develop 这次带进来的全是文档（Wave 2 GC 排雷和 S2.4 两单派单），没有代码改动；类型检查通过，工作区干净，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 35s · 测试耗时 0s · Token 1.55M（in 12 / out 2.7k / think 247 / cache 1.53M） · $0.54 · 7 轮
- **相关产出**：提交 `1bd6bdcc`

#### 步骤 17：独立返工复核（PASS_WITH_NOTES）（2026-11-27 01:43:55 +09:00）

- **做了什么**：P-29 第一步正式验收通过。按你 Q5 选 A，D296 修法“类型集里同名方法签名必须完全一样”这一点先照现在的严格口径放行，比规范多拒的那部分我登记成新台账 D298，留给后面定口径。这一轮代码没变，我把上次写的 40 个对抗测试全部重跑了一遍，结果和上次一致，全量门禁和新种子模糊测试也都是干净的。D134、D153、D165、D167、D276、D296、G-33、T12 和 P-29 提案都标成了已验收；D147 只关了 val 解构这一半，栈闭包那一半还开着。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m24s · 测试耗时 5m51s · Token 3.47M（in 24 / out 13.9k / think 1.6k / cache 3.41M） · $1.26 · 13 轮
- **相关产出**：提交 `037e399c` · [docs/tests/2026-11-26_p29_tuple_step1_acceptance_rework2.md](../../../tests/2026-11-26_p29_tuple_step1_acceptance_rework2.md) · [docs/handoff/T-20261126-p29-tuple-step1.md](../../../handoff/T-20261126-p29-tuple-step1.md)

#### 任务 T-20261126-g41-literal-natural-type · G-41 字面量定型统一：约束求解后仍无约束的数值字面量取自然型 i64 / f64，标量、元组、数组与嵌套同一规则（规范同批改；关 G-41、D288、D295）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-27 02:25:14 +09:00）

- **做了什么**：这一步没有改编译器代码，先把 P-29 合入后的现状全部摸清并写了详细设计卡。实测发现除了已知的标量报错、窄整型数组误报和几处崩溃外，基线里还有几处顺序相关的小毛病（比如循环区间和条件分支里字面量抢先默认成 i64）以及裸 null 无约束时漏报错的问题，这些问题都会随着把散落各处的默认类型逻辑收归到一个统一兜底入口后一次性根治。全仓 5700 多个文件也逐个扫了一遍，现行库和基准零受影响、没有触发任何需要您额外拍板的卡点，设计卡和影响面清单已提交，可以进入核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m9s · 测试耗时 0s · Token 562.9k（in 469.0k / out 93.9k / think 56.4k / cache 10.87M） · 1 轮
- **相关产出**：提交 `574f26fd` · [docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-27 02:27:19 +09:00）

- **做了什么**：这一单要把“没写类型的数字字面量默认当 i64 / f64”这条规则统一起来。实施方的方案结构是对的：收成一个入口，删掉散在各处的默认值。不过我在现有编译器上抽测发现，有几类今天能编译、也能正常跑完的程序，改完后数字会改成另一侧更窄的类型（比如 i32），同一段代码会从“正常结束”变成“整数溢出故障”。例子是 if 分支一边写数字、一边写 i32 变量，以及方法泛型调用 s.mx(1, x)。这个方向符合现行规范，但交接单明确写了“会改变已有程序类型的要停下来问”，设计卡还写着“不会改变”，所以请您拍板是否接受这类行为变化。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m1s · 测试耗时 0s · Token 702.8k（in 20 / out 10.5k / think 4.6k / cache 608.8k） · $1.00 · 11 轮
- **相关产出**：[docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-11-27 10:49:47 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q1.md](decisions/T-20261126-g41-literal-natural-type_Q1.md)

#### 步骤 4：编码与自检（2026-11-27 11:47:26 +09:00）

- **做了什么**：G-41（字面量定型统一，同时关 D288、D295）和你在 Q1 拍板附加的四项要求都已全部落地并自检通过，现待独立验收。核心变化是把原来散落在数组、元组比较、泛型调用、分支合流和区间里的 11 处“默认取 i64”全部清掉，收口成 synth.ts 里的唯一纯读兜底入口 resolveExprType：先严格按上下文和已有类型约束求解，求解结束后仍无约束的数值字面量才取自然型 i64 / f64；null、空数组 [] 及含此类无约束元素的容器照旧报 E0312；声明处规则一（val t = (1, 2) 报 E0311）、[]T/Vec<T> 兼容与浮点 Eq/Ord 都没动。全仓 41/41 回归、309/309 目录、新种子 311762007 三千轮模糊测试（0 健全性缺陷）、5 刀撤回变异、127 格矩阵、preflight 全部通过；对全仓 688 个双接受单元做了 7,097 次 jrt 前后运行差分，结果为 0 分歧。另外全仓 impact_scan 多出 1 个历史探针 d03_methods.jn（(1, 2).eq((1, 2)) 从 E0348 变为合法接受），符合方法接收者收口规则，已补进清单并在日志里单独说明。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 57m37s · 测试耗时 0s · Token 1.42M（in 1.20M / out 222.9k / think 89.5k / cache 31.27M） · 2 轮
- **相关产出**：提交 `2a348441` · [docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 5：主控预检与全量回归（2026-11-27 11:50:28 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-g41-literal-natural-type。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m59s
- **相关产出**：提交 `dcf47f4b`

#### 步骤 6：验收前合并基准并解冲突（4 个文件）（2026-11-27 11:53:36 +09:00）

- **做了什么**：This step only brought in the latest develop and resolved its conflicts. No acceptance verdict was given here. Three of the conflicts were generated grammar files that differed only in the spec fingerprint line; I rebuilt them from the merged spec instead of editing them by hand. The fourth was the spec gap ledger: G-41 keeps this task's "implemented, awaiting acceptance" progress, and G-42 through G-44 take the newer versions from develop, so no numbers collide. All four consistency checks, the type check and the default regression run pass. The full regression, catalog, fuzz and the formal acceptance come next. The user's Q1 ruling (option A: change these spots to follow the spec, accepting that some programs that pass today may change behavior) has been read and will be checked during formal acceptance.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m6s · 测试耗时 0s · Token 622.2k（in 26 / out 4.5k / think 588 / cache 562.5k） · $0.64 · 14 轮
- **相关产出**：提交 `267bf30a`

#### 步骤 7：返工修改（第 1 轮）（待用户裁定）（2026-11-27 12:04:22 +09:00）

- **做了什么**：主控用新种子 311762008 跑出的 2 个内存健全性缺陷我都已经在原基线 origin/develop 上一模一样复现出来了，和本单 G-41（数值字面量自然型）完全没有关系：一个是 Arena 可写切片守卫在视图重绑定时被 jrt 的 copy 原样浅拷了一份，导致同一守卫被析构两次；另一个是数组下标取出的函数值 a[0]() 少传实参时，检查器里的 userCallee 把非标识符/字段的被调全跳过了，漏报了实参个数错误 E0346。之所以本分支踩到而原基线没踩到，只是因为本单多了 16 条新语料、让同一个随机种子恰好抽中了这两条原本没动过的旧语料。按“不同根因的既有问题不硬打补丁、交用户裁定”的纪律，请你决定是直接另登台账并放行 G-41 验收（推荐 A），还是授权本单顺带一起修（B），或者先暂停等修完基线再续（C）。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m51s · 测试耗时 0s · Token 90.4k（in 73.1k / out 17.3k / think 8.8k / cache 2.65M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 8：人工决策 Q2（选 A）（2026-11-27 12:15:25 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md](decisions/T-20261126-g41-literal-natural-type_Q2.md)

#### 步骤 9：独立返工复核（REWORK）（2026-11-27 12:37:50 +09:00）

- **做了什么**：The main work of this task is sound: literals with no type constraint now default to i64 or f64 through one shared entry point, the false E0345 errors and crashes are fixed, the spec was updated in the same commit, and your Q1 ruling is in effect. I tested it from five angles (local code, imports, module-qualified paths, shadowed names, paired .jni/.jn files) and found no gaps. The full gate suite and the new fuzz seed are clean. It goes back for one more round because mixing an integer literal and a float literal still gives order-dependent results: `2.5 > 1` is accepted but `1 < 2.5` is rejected, and the same happens with `1 * 2.5` versus `2.5 * 1`. The spec says the result must not depend on operand order, and this is a small fix inside the task's scope. The two pre-existing defects you chose to split off in Q2 are now ledger entries D304 and D305, so this task doesn't need to fix them.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 16m29s · 测试耗时 5m52s · Token 10.68M（in 128 / out 65.0k / think 22.9k / cache 10.43M） · $4.87 · 67 轮
- **相关产出**：提交 `f8e7dbd3` · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H01_local.jn](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H01_local.jn)（共 33 个探针文件） · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 10：返工修改（第 2 轮）（2026-11-27 12:50:33 +09:00）

- **做了什么**：验收退回的 F1 和 F2 两项问题都已经彻底修完并自检通过，现在可以重新进入独立验收。针对 F1，我把原来先锁左侧的几处回退逻辑统一改成了先收集全部候选再对称合并，在 compat.ts 抽了共享合并入口 joinLitFallbackTy，让无约束的整数和浮点字面量混合时不管谁在左谁在右都一致定型为 f64（顺带把 [1, 2.5] 比较崩溃和独立 if 合流误报也一并消掉了），并把 H06 的 6 对探针和 H07 改写成了 jrt 真跑断言的成对语料。提交态全量回归 41/41、目录 309/309、preflight 8/8 全绿，针对 F1 四处和 F2 分轮的 5 刀撤回变异也全部各自转红，没有重复登记 D304/D305。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m42s · 测试耗时 0s · Token 189.8k（in 139.9k / out 49.8k / think 24.5k / cache 6.25M） · 4 轮
- **相关产出**：提交 `1d08588f` · [docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 11：主控预检与全量回归（2026-11-27 12:53:35 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-g41-literal-natural-type。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m59s
- **相关产出**：提交 `31f275a8`

#### 步骤 12：独立验收（健全性缺陷待用户裁定）（2026-11-27 13:05:47 +09:00）

- **做了什么**：Last round's two problems are fixed: an int and a float literal now get the same type in either order, and the missing test is in place. All gates pass and the new fuzz seed is clean. My blind probes found two cases where the checker accepts wrong-typed code, and the gates can't see them because the reference runtime uses loose JavaScript comparison. First, `(if c { 1 } else { true }) == true` is accepted, so an integer is compared as a bool. Second, this round's fix lets a typed i64 value inside a tuple become f64 with no explicit conversion, silently losing precision. There is also a checker crash on `[1, true] == [1, true]`. The first and the crash were already there last round and I missed them; the second came in with this round's fix. Because the rules forbid another automatic rework when a review round still finds soundness defects, especially when a fix broke something new, you need to choose: send it back to the implementer for one more round (recommended), make them write a design for the fallback merge first, or pause.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m17s · 测试耗时 5m52s · Token 5.63M（in 40 / out 30.8k / think 10.0k / cache 5.54M） · $2.22 · 21 轮
- **相关产出**：提交 `c7d6d3c8` · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H10_shell_arm_family/s1a.jn](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H10_shell_arm_family/s1a.jn)（共 11 个探针文件） · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework2.md](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework2.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 13：人工决策 Q3（选 A）（2026-11-27 13:24:20 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q3.md](decisions/T-20261126-g41-literal-natural-type_Q3.md)

#### 步骤 14：返工修改（第 3 轮）（2026-11-27 13:42:52 +09:00）

- **做了什么**：按你 Q3 选 A 的决定，我先在任务日志写清了来源感知兜底合并和失败报错归责的结构说明，再把 S1、S2 和 C1 一次性从根上修掉了。核心改进是让兜底合并带上每个分量来自字面量还是已定型值的标记，这样已定型的 i64 绝不会被静默并成 f64（S2），同时用同一套机制自然吸收了上一轮的 F1 和 F2；再把比较和容器里绕过兼容检查的壳臂和容器元素统一收口回完整兼容检查，并在合并失败时明确报 E0345（同时关掉 S1 和 C1 崩溃）。新补了 12 条单分支反例并把 H10 到 H12、H06、H07 全部跑通，提交态 41/41 回归、309/309 目录、6 刀撤回变异和 preflight 全绿，现在可以重新交独立验收了。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m31s · 测试耗时 0s · Token 257.5k（in 172.4k / out 85.1k / think 40.0k / cache 12.49M） · 5 轮
- **相关产出**：提交 `758a7d2a` · [docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 15：主控预检与全量回归（2026-11-27 13:45:55 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-g41-literal-natural-type。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m
- **相关产出**：提交 `994ac177`

#### 步骤 16：验收前合并基准并解冲突（2 个文件）（2026-11-27 13:49:01 +09:00）

- **做了什么**：This step only brought in the latest develop and resolved two conflicts; no acceptance verdict was given here. In the runtime test file, both sides had added a new test at the same spot, so I kept both. In the compiler issue ledger, both sides had added entries and updated statuses: I kept every new entry from both, in numeric order, took this task's status for D288 and develop's 'accepted' for D289. No numbers collide and no existing entry text was changed. All consistency checks, the type check, the runtime tests and the default regression run pass. Your Q3 ruling (send it back for one more round) has been read; the implementer's fixes for S1, S2 and C1 will be checked in the formal acceptance.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m4s · 测试耗时 0s · Token 2.25M（in 14 / out 4.0k / think 467 / cache 2.22M） · $0.73 · 9 轮
- **相关产出**：提交 `0283d1a7`

#### 步骤 17：独立验收（健全性缺陷待用户裁定）（2026-11-27 14:01:16 +09:00）

- **做了什么**：Last round's three problems are fixed: an integer is no longer accepted as a bool in comparisons, a typed i64 inside a tuple is no longer silently turned into f64, and the checker no longer crashes on mixed literal arrays. All gates pass and the new fuzz seed is clean. One related hole remains, and it is serious. If one branch of an if/match is a typed tuple or array and the other is a literal one, and you then read a field or index from the result, the literal values are never checked: an i64 variable ended up holding 2.5, the runtime reported an integer being used as a bool, and 300 got into a byte. This has the same root cause as the bug fixed last round, and the rules forbid another automatic rework on a review round that still finds a soundness defect, so you need to decide. I recommend one more targeted round with a fixed fix direction: once an if/match has a merged type, check every branch against it, wherever the expression sits.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 6m13s · 测试耗时 6m1s · Token 5.02M（in 28 / out 23.7k / think 4.9k / cache 4.95M） · $1.83 · 15 轮
- **相关产出**：提交 `7eb76ac0` · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3a_tuple_float_into_i64.jn](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H13_shell_container_arm/s3a_tuple_float_into_i64.jn)（共 8 个探针文件） · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework3.md](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework3.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 18：人工决策 Q4（选 A）（2026-11-27 16:29:15 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q4.md](decisions/T-20261126-g41-literal-natural-type_Q4.md)

#### 步骤 19：返工修改（第 4 轮）（2026-11-27 16:44:29 +09:00）

- **做了什么**：Q4 选 A 返工轮 3（根治 S3）完成并通过全部自检：checkShellRules 在无期望位 if/match 合流出非 void/never 类型时将 armWant 置为合流类型、无期望非语句位 catch 按被检式成功类型置 armWant，统一经 checkNode 递归校验各值臂；新增 10 条语料锁定全部 7 支 H13（E0313-N19..N24、E0345-N382）、catch 同源（E0313-N25、E0345-N383）及对照正例（E0313-P5）；regress 41/41（E16 2510 run 2481/2481）、--catalog 309/309、docs_audit 0 断链、preflight 8/8 全部通过，Q4-M1a/Q4-M1b 撤回变异均转红，run_probes.sh 中 H13 全部 7 支精准报 E0313/E0345。自检通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m12s · 测试耗时 0s · Token 742.2k（in 690.7k / out 51.5k / think 22.0k / cache 3.84M） · 6 轮
- **相关产出**：提交 `a08687a1` · [docs/log/tasks/T-20261126-g41-literal-natural-type.md](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 20：主控预检与全量回归（2026-11-27 16:47:35 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-g41-literal-natural-type。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m3s
- **相关产出**：提交 `3d5ffcf8`

#### 步骤 21：独立返工复核（NEED_HUMAN）（2026-11-27 16:58:07 +09:00）

- **做了什么**：The serious problem from last round is fixed: when an if/match merges a typed tuple or array with a literal one, the literal values are now properly checked, and new test cases lock that in. I re-ran every probe from earlier rounds and all pass; this task has no remaining soundness problems and every gate is green. One small issue is left. Since the fix two rounds ago, an if/match used as a plain statement, whose value is thrown away, is rejected if its branches end in values of different types (say a number in one branch and a bool in the other). The spec has no such rule, the baseline accepts it, and nothing in the repo uses this pattern today. The rework has already used 4 rounds, past the default limit of 3, so you choose: file it in the ledger and close the task now, or do one more small round to fix it.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m28s · 测试耗时 6m · Token 4.42M（in 22 / out 16.8k / think 3.4k / cache 3.99M） · $4.44 · 12 轮
- **相关产出**：提交 `ff087543` · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1.jn](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_probes/H14_stmt_shell_discard/stmt_1.jn)（共 4 个探针文件） · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework4.md](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework4.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)

#### 步骤 22：人工决策 Q5（选 A）（2026-11-27 17:07:51 +09:00）

- **做了什么**：用户拍板选择 A（resume）：全部健全性问题已清零，R1为0命中边缘误拒，登记台账后立即收口。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md](decisions/T-20261126-g41-literal-natural-type_Q5.md)

#### 步骤 23：独立返工复核（PASS_WITH_NOTES）（2026-11-27 17:17:43 +09:00）

- **做了什么**：The task is accepted. Literals with no type constraint now get one consistent default type (i64 or f64) everywhere: scalars, tuples, arrays and nested forms. The spec and compiler were changed together. Every soundness problem found during the reviews is fixed and locked by test cases. Following your decision, the one remaining small issue, a statement-position if/match being rejected when its branches end in different types, is filed as D306 for a later task, and nothing in the repo hits it. The two older memory-safety defects already in develop (D304, D305) are also still open.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m36s · 测试耗时 6m13s · Token 4.82M（in 22 / out 11.7k / think 1.4k / cache 4.78M） · $1.46 · 12 轮
- **相关产出**：提交 `d197f24a` · [docs/tests/2026-11-27_g41_literal_natural_type_acceptance_rework5.md](../../../tests/2026-11-27_g41_literal_natural_type_acceptance_rework5.md) · [docs/handoff/T-20261126-g41-literal-natural-type.md](../../../handoff/T-20261126-g41-literal-natural-type.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261126-d287-d164-call-moved-tuple-cmp · 修复 D287（drop 或移交 heap fn 闭包后再调用漏报 E0201，健全性 Major）+ D164（字面量元组作比较操作数：== 检查器崩溃、< 误报 E0345）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 56m29s（Agent 45m45s + 测试 10m44s）
- **累计 Token 与费用**：agy 556.4k · claude 6.98M ($4.17)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-d287-d164-call-moved-tuple-cmp.md) · [交接单](../../../handoff/T-20261126-d287-d164-call-moved-tuple-cmp.md) · [详细流水](runs/T-20261126-d287-d164-call-moved-tuple-cmp.md)
- **需你留意的任务事项（共 9 项）**：
  - D287 在同一入口 verify/ownership_checker.ts:checkCallModes 顺手根治了同源的同调用被调读预约缺失（cb(consume(own cb))、h.f(eat(own h))、a[0](eat(own a)) 基线 check 零诊断但 jrt 触发 STALE_REF），已补 E0201-N70～N72 与 E0106-N64 语料。
  - D164 按用户决策 Q1 选 B 放宽字面量元组比较按自然型默认 i64/f64（使 d01/d08/d09 原样零诊断通过），本单未改现行规范卷 core/01 §1.1，后续如需同步措辞请另走规范修订单。
  - 新登记两条基线既有 Minor 台账（与本单根因独立，未顺手修）：D288（数组字面量 [1, 2] 无条件默认 [2]i64 导致 a: [2]u8 比较误报 E0345）与 D289（jrt 将结构体字段上的闭包调用 h.f(...) 误按方法生成报未定义的方法 rec.f）。
  - New ledger entry D291 (Minor, pre-existing on baseline): calling a heap fn temporary returned directly from a function, e.g. mk(k)(), passes check but leaks in jrt with [LEAK]; if fuzz ever generates this it would surface in E23/E24 as accepted-with-violation. Not counted in this ticket's soundness defects.
  - New ledger entry D292 (Minor, pre-existing on baseline, fails closed): jrt reports unrunnable for a module-qualified const a.K; a member-imported bare K works.
  - New spec-gap entry G-41: after the user's Q1-B ruling the compiler defaults literal-tuple comparisons to i64/f64, but core/01 §1.1 still says unconstrained literals on both sides of a comparison must report E0312; the spec needs a separate change (suggest deciding it together with D288, which covers array literals).
  - Same-root behavior change: scalar bool/str/char literals and array literals in ordered comparisons (false < true, "a" < "b", [1, 2] < [1, 3]) are now accepted instead of falsely reporting E0345. This matches the spec, but the implementer's corpus does not cover these forms; only acceptance probe H20 locks them.
  - Note for P-29: resolveCmpTupleOperand adds one more place that builds TypeTuple directly; it must be migrated when tuples become declared types. E28 CMP/lit_tup and probes H20–H35 can serve as regression locks.
  - Same-entry fix confirmed: cb(consume(own cb)), h.f(eat(own h)) and a[0](eat(own a)) previously passed check and hit STALE_REF at run time; they are now reported, and withdrawal mutations M2/M3 confirm they are locked.
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次因 D164 规范冲突先停单待裁定，待恢复编码时按 store.ts 同口径生成。
  - 【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次已按同口径计算号段 [311762000, 311763000) 新建并登记种子 311762000。
  - 【流程摩擦·claude-acceptance·独立复核】The acceptance prompt says to exclude docs/ when copying the worktree for withdrawal mutations, but E28 (soundness_matrix.ts --matrix=type) reads docs/tests/2026-11-05_r13_probes.cases and crashed with ENOENT in a copy made that way; I copied docs/ into the temp copy as well to get it to run.

#### T-20261126-p29-tuple-step1 · P-29 第一步：元组声明 Tuple<...T>、分量访问 t.pN、元组模式、E0116/E0117、() 报错、去掉 8 元上限；val 解构所有权修复（关 D134、D153、D165+D276、D167、G-33，T12 转正，D147 val 解构部分）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h32m（Agent 2h11m + 测试 21m17s）
- **累计 Token 与费用**：agy 2.42M · claude 19.31M ($8.82)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-p29-tuple-step1.md) · [交接单](../../../handoff/T-20261126-p29-tuple-step1.md) · [详细流水](runs/T-20261126-p29-tuple-step1.md)
- **需你留意的任务事项（共 12 项）**：
  - 合并带进了第 3 单 G-41 的交接单、台账 D295 / G-41 和 todo 收口，全部是文档，编译器代码零改动，后面的回归实测不会受这次合并影响。
  - plan.md 里第 3 单的“流水”链接指向 runs/T-20261126-g41-literal-natural-type.md，这个文件还没生成，所以 docs_links 报了这条断链；基准里本来就有这个问题，等该单开工后编排器会生成文件。
  - 按 Q3 拍板（选 B）在本单内顺手根本修复基线既有 🔴 Major 缺陷 D296（类型集方法/关联函数/字段跨候选签名一致性校验，跨候选不一致统一报 E0345），新增 9 条 spec_corpus 语料（E0345-N362～N369、E0345-P99），台账 D296 已更新为待验收并只追加状态轨迹，主控 fuzz 种子 311762004 导出副本复验 0/0 健全性缺陷。
  - D296 修复在 impact_scan 上引入 0 处新增预测外差异；preflight.ts 第 6 项仅余 Q2 已人工拍板确认的 24 处既有拒绝文件 [其他诊断变化]（未私改第 0 步 impact-predict 代码块）；patch_census 实测为 S=51 F=21 T=7(+1) R=298(-2) W=111(+3) K=38 G=9。
  - 按 Q3=B 扩单在本单内根本修复了基线既有 🔴 Major 缺陷 D296（类型集方法/关联函数/字段跨候选签名一致性校验，统一报 E0345），新增 9 条语料（E0345-N362～N369、E0345-P99），台账 D296 更新为待验收，导出副本主控 fuzz 种子 311762004 复验 0/0 健全性缺陷。
  - 按 Q4=A 授权已将 24 处既有拒绝文件 [其他诊断变化]（a02_generic.jn、c04–c06 及 20 个只读历史归档 library/archive/v2.0_std/*）补入任务日志 impact-predict 的 expected_other_change，完整 preflight.ts 8/8 项全通过（预测外变化 0，patch_census 为 S=51 F=21 T=7(+1) R=298(-2) W=111(+3) K=38 G=9）。
  - 合并带进了基准新登记的台账 D297（gc 接收者的方法调用在 --allow-vnext 下完全不检查）和 G-42，以及 S2.4 两单交接单，全部是文档，编译器零改动。
  - 新登记 D298（🟡 Minor，开放）：D296 修法要求类型集各候选的同名方法签名逐位相同，候选形参为 i64 / i32、实参是字面量，或候选为 mut self / self 时，会报比 next/01 §3.3 条文更严的 E0345；用户 Q5 选 A 接受现状，后续要在“改规范写明签名一致并定码”和“改编译器逐候选判定”中选一种。
  - 跨候选签名不一致报 E0345，这个码规范还没写，随 D298 一并定口径。
  - D147 只关闭了 val 解构部分，总览状态改为“部分关闭”；栈闭包 own 捕获部分仍开放。
  - Q1=B 已生效：结构体写法 val Q { own p0, p1 } = q（p1 是 UniqueMove）从基线接受变为报 E0201，属于用户拍板范围。
  - 门禁覆盖面提醒：全仓没有“候选方法签名不同的类型集”样例，impact_scan 照不出 D298 这类变化，只靠留出探针 H07e / H07f 锁定。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】plan.md 写明“由 plan_sync.ts 重写，勿手改”，但合并要求一笔提交解完冲突，又没有可以单独调用的重生成命令，所以我只手工拼了任务表冲突块：本分支两行加基准一行，没有改别的内容；之后编排器同步时会把它覆盖。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求做撤回变异时复制 worktree 并排除 docs/，但 spec_corpus.ts 启动时要读 docs/design/specs/next/08_diagnostics_registry.md，排除后直接 ENOENT 退出；我在临时副本里用 git archive HEAD docs 补回 docs/ 后照常完成。

#### T-20261126-g41-literal-natural-type · G-41 字面量定型统一：约束求解后仍无约束的数值字面量取自然型 i64 / f64，标量、元组、数组与嵌套同一规则（规范同批改；关 G-41、D288、D295）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h40m（Agent 2h52m + 测试 47m54s）
- **累计 Token 与费用**：agy 3.26M · claude 34.15M ($17.19)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-g41-literal-natural-type.md) · [交接单](../../../handoff/T-20261126-g41-literal-natural-type.md) · [详细流水](runs/T-20261126-g41-literal-natural-type.md)
- **需你留意的任务事项（共 20 项）**：
  - 全仓 impact_scan 补录 1 支历史探针 docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d03_methods.jn（(1, 2).eq((1, 2))，基线报 E0348，按设计卡 §2.2 #5 方法接收者收口至 resolveExprType 后合法接受；第 0 步仅按 E0312/TyCoverageError 筛选未预命中，已补入 impact-predict 并单列告知）。
  - 唯一入口 resolveExprType 实施时由初稿第 3 层 literals.ts 调整至第 4 层 synth.ts:303，以遵守 decl_split_manifest.ts 分层 DAG（零新增上行边、literals.ts 保持纯叶工具）。
  - Q1 补充 #1 已完整盘点 5 类由“抢先取 i64”改回“取已定型窄整型对侧”的合法程序触点，并配齐 exec_tests #99 成对 i32 溢出验证（补充 #2）；Q1 补充 #4 全仓双接受单元 jrt 差分（688 单元 / 7,097 次执行）结果 0 分歧。
  - val (a, b) = (1, 2) 与 val t = (1, 2) 保持 E0311（规则一零放宽）；同根因顺带清障 5 类顺序不对称及裸 null 零诊断漏报；台账 G-41、D288、D295 已追加待独立验收状态。
  - The merged next/00 spec hash changed to a6fad5755d62, and the three generated grammar files were regenerated to match.
  - The spec gap ledger now has develop's new G-43 and G-44 (both from S2.4-0 GC spec acceptance), and G-42 is marked accepted; this task's G-41 entry is unchanged.
  - Only compiler tsc and the default regress run were checked after the merge; --full, --with-cli, catalog, fuzz and impact_scan are left for the controller to run.
  - 返工轮 F1 在 compat.ts（第 3 层）新增 joinLitFallbackTy 与 synth.ts 新增 inferCtorFieldArg，零新增上行边、patch_census 相对首轮零增（仍为 S 52(+1)/F 22(+1)/T 7/R 288(-10)/W 112(+1)/K 38/G 9）。
  - F1 同源顺带消除独立 (if c { 1 } else { 2.5 }) == 1 误报 E0313、[1, 2.5] == [2.5, 1] 抛 TyCoverageError（新增 E0339-N191 锁单报 E0339）及 for i in 1..2.5 端点顺序不对称。
  - D304、D305 已由验收线按 Q2 选 A 登记，本轮未重复登记。
  - 以统一的来源感知兜底格 FlexMask（compat.ts 第 3 层）取代了 instantiateSig 3b 原有的 argLitOnly 双轮，patch_census 零增（仍为 S 52(+1)/F 22(+1)/T 7/R 288(-10)/W 112(+1)/K 38/G 9）。
  - S2 具备双层纵深防线：第 1 层 FlexMask 在兜底合并期阻止 fixed i64 与 flexFloat 合并，第 2 层 checkLitContainer/checkShellRules 的 checkNode 即使第 1 层被撤回仍拦截 i64 进入 f64 位，同时顺带关闭了 a == [1, 2]（[2]bool）、t == (1, true) 及浮点进字符串臂等孪生缺口。
  - After the merge the compiler ledger also contains develop's new D299–D303 (from the S2.4 pre-cleanup task) next to this task's D304/D305; D289 and D291 are now marked accepted on develop.
  - Only the default regress tier, exec_tests and compiler tsc were run after the merge; --full, --with-cli, catalog, fuzz and impact_scan are left for the controller.
  - 同源清障：排查同族控制流壳时发现 ??（coalesce）已有 armWant 下推并已拒全部 S3 同构形态，而无期望非语句位（where !== "表达式语句"）catch 壳存在与 S3 同源的容器字面量臂漏检，已同处补齐按被检式成功类型设 armWant 并纳入 checkNode 校验，新增 E0313-N25 与 E0345-N383 锁死（语句位保留丢弃语义，守住 E0345-P29）。
  - 基线既有缺陷 D304 / D305 已由验收线按 Q2 选 A 登记，本轮未重复登记。
  - New ledger entry D306 (🟡 Minor, open): a statement-position if/match whose branch tails have different types is wrongly rejected with E0345. It was introduced by this task's Q3 rework; the spec does not require it, the baseline accepts it, and impact_scan finds no affected file in the repo. Left for a follow-up task per Q5 option A.
  - D304 and D305 (🔴 Major, from Q2 option A) are pre-existing memory-safety defects already on develop; they still reproduce and remain open.
  - Behaviour change already approved in Q1 option A: forms that used to be computed as i64, such as `if c { 1 } else { x }`, `[1, x]` and `s.mx(1, x)`, now use x's narrower type and can end in INTEGER_OVERFLOW; impact_scan compares diagnostics only, so it cannot see this.
  - Gate coverage reminder: fuzz, E23 and E24 don't exercise the literal-container forms inside if/match, and the reference runtime can't tell numbers and bools apart, so some type holes are invisible at runtime; this task locks them with corpus cases E0313-N19–N25, E0345-N370–N383 and E0312-P5–P12 plus probes H01–H14.
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt requires running the related type checks. In this worktree, `npx tsc -p .` under tools/ fails because tools/node_modules has no typescript, so I checked only the compiler's tsc and left the tools type errors to the pre-commit hook, which let the commit through.
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt says to rerun *-sync for generated files. With conflict markers still in jenny_grammar.spec.ts and index.gen.ts, grammar-sync fails to load (ERR_INVALID_TYPESCRIPT_SYNTAX). I first took develop's version of those files with `git checkout --theirs` to clear the markers, then reran grammar-sync.
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】Acceptance prompt, temporary copy for withdrawal mutations: it says to copy the worktree excluding only docs/, .git and node_modules, but regress gates E28, E32, E33 and E36 read scripts and cases under docs/tests and docs/design, so those four gates failed with missing files on the literal copy; I copied docs/tests and docs/design into the copy and re-ran to get valid results.
<!-- ORCH:END:human_summary -->
