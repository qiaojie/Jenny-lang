# 批次 `B-20261126-s2-3-3-arena-closeout` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261126-d267-d268-closure-prop-assert | S2.3-3 前置小单：D267 闭包体 expr? 语句令检查器崩溃 + D268 用户 fn assert 被 jrt 改调内建断言（按用户 2026-11-26 裁定） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/6） | orch/T-20261126-d267-d268-closure-prop-assert | [交接单](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md) · [流水](runs/T-20261126-d267-d268-closure-prop-assert.md) |
| T-20261126-s2-3-3-arena-closeout | S2.3-3：Arena 矩阵扩格、fuzz Arena 算子、35 号翻转、反例运行级验证、gated 清零（并入 D261），S2.3 整体准出自检 | T-20261126-d267-d268-closure-prop-assert | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（`33f91180`，2026-11-30 对齐） | orch/T-20261126-s2-3-3-arena-closeout | [交接单](../../../handoff/T-20261126-s2-3-3-arena-closeout.md) · [流水](runs/T-20261126-s2-3-3-arena-closeout.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261126-d267-d268-closure-prop-assert | 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 | 低 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P02 | T-20261126-d267-d268-closure-prop-assert | D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文：交接单 §2 第 2 条要求将“测试区 | 低 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P03 | T-20261126-d267-d268-closure-prop-assert | 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 | 低 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P04 | T-20261126-d267-d268-closure-prop-assert | 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 775151000 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定 | 高 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P05 | T-20261126-d267-d268-closure-prop-assert | 排查确认主控 fuzz 种子 775151000 报告的类型缺陷为基线既有测试框架假阳性（D253 遗漏 9 个含异茎纯：返工轮主控新种子 775151000  | 高 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P06 | T-20261126-d267-d268-closure-prop-assert | 【流程摩擦·claude-acceptance·独立复核】Ledger write-back whitelist (append overview row /  | 低 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P07 | T-20261126-d267-d268-closure-prop-assert | 第 2 轮验收仍有健全性缺陷（1 个）：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 | 高 | 已处理 | [issues/T-20261126-d267-d268-closure-prop-assert.md](issues/T-20261126-d267-d268-closure-prop-assert.md) | — |
| P08 | T-20261126-s2-3-3-arena-closeout | 完成 S2.3-3 第 0 步起点复测、gated 逐点清点、矩阵/fuzz/35 号/反例验证/D261 完整设计卡并：T-20261126-s2-3-3-a | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P09 | T-20261126-s2-3-3-arena-closeout | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单准出指标 4 只要求“先查 batches/*/fuzz_seeds.json 不 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P10 | T-20261126-s2-3-3-arena-closeout | 【流程摩擦·claude-acceptance·独立复核】第 0 步核对补充（验收线撰写、编排器直接追加进交接单）可以规定新语义而不经用户裁定：补充 #1 要求 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P11 | T-20261126-s2-3-3-arena-closeout | S2.3-3 Arena 收口的主体交付独立核对通过（regress --full 41/41、7 刀撤回变异全部转红、：S2.3-3 按用户 Q1 选 B 放 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P12 | T-20261126-s2-3-3-arena-closeout | 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D280、D281；验收线可直 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P13 | T-20261126-s2-3-3-arena-closeout | 预演合并冲突：orch/T-20261126-s2-3-3-arena-closeout 与最新 origin/develop 预演 --no-ff 合并时冲突 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
| P14 | T-20261126-s2-3-3-arena-closeout | 预演合并冲突：orch/T-20261126-s2-3-3-arena-closeout 与最新 origin/develop 预演 --no-ff 合并时冲突 | 低 | 已处理 | [issues/T-20261126-s2-3-3-arena-closeout.md](issues/T-20261126-s2-3-3-arena-closeout.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261126-d267-d268-closure-prop-assert | 范围变更：D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文 | 已拍板 | 选 A：好的 | [decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md) |
| Q02 | T-20261126-d267-d268-closure-prop-assert | 健全性红线：排查确认主控 fuzz 种子 775151000 报告的类型缺陷为基线既有测试框架假阳性（D253 遗漏 9 个含异茎纯 | 已拍板 | 选 A：好的 | [decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md) |
| Q03 | T-20261126-d267-d268-closure-prop-assert | 健全性红线：第 2 轮验收仍有健全性缺陷（1 个） | 已拍板 | 选 A：继续 | [decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md) |
| Q04 | T-20261126-s2-3-3-arena-closeout | 规范裁定：完成 S2.3-3 第 0 步起点复测、gated 逐点清点、矩阵/fuzz/35 号/反例验证/D261 完整设计卡并 | 已拍板 | 选 B：Q1直接并入本单修复、Q2维持is null限T?、Q3迁移A11-P1翻run | [decisions/T-20261126-s2-3-3-arena-closeout_Q1.md](decisions/T-20261126-s2-3-3-arena-closeout_Q1.md) |
| Q05 | T-20261126-s2-3-3-arena-closeout | 规范裁定：S2.3-3 Arena 收口的主体交付独立核对通过（regress --full 41/41、7 刀撤回变异全部转红、 | 已拍板 | 选 A：按现行规范对齐：撤掉句柄临时guard静态锁与mut a域锁检查，保留Arena临时接收者own a/drop的E020 | [decisions/T-20261126-s2-3-3-arena-closeout_Q2.md](decisions/T-20261126-s2-3-3-arena-closeout_Q2.md) |
| Q06 | T-20261126-s2-3-3-arena-closeout | 运行异常：预演合并冲突 | 已拍板 | 选 retry：人工 retry | [decisions/T-20261126-s2-3-3-arena-closeout_Q3.md](decisions/T-20261126-s2-3-3-arena-closeout_Q3.md) |
| Q07 | T-20261126-s2-3-3-arena-closeout | 运行异常：预演合并冲突 | 已拍板 | 选 已合入：用户已手动合入 origin/develop，决策单自动作结 | [decisions/T-20261126-s2-3-3-arena-closeout_Q4.md](decisions/T-20261126-s2-3-3-arena-closeout_Q4.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的 **`S2.3-3` Arena 收口**，做完后 `S2.3`（Arena）整段结束。前面几单已经让检查器按 P-35 接受 Arena 程序（`S2.3-0`～`S2.3-1d`），`jrt` 也能按规范跑起来（`S2.3-2` 两单）。这一批补齐“证明它真的对”的那部分：测试矩阵、模糊测试、语料，以及阶段准出自检。仿照句柄运行时的收口单 `S2.2-4`。

两单串行。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**。和 `B-20261125-s2-wave1b` 第 3 单并行（用户 2026-11-26 确认）：那一单改检查器的模式与静态声明规则，这一批改 Arena 相关的检查、矩阵与 `fuzz`，基本不重叠，可能要手工合并台账和回归目录。

#### 任务 1：`T-20261126-d267-d268-closure-prop-assert` —— 两个挡路的小缺陷

- **`D267`：** 闭包里写 `f()?` 这种语句会让检查器自己崩溃（普通函数里同样写法没事）。P-35 的一个关键测试写法（回调里经别名写同一对象）因此写不成能过检的程序，`S2.3-3` 要用到它。先找根因、扫同类写法，再一处修好。
- **`D268`：** 用户自己写一个叫 `assert` 的函数，检查器接受，但 `jrt` 运行时偷偷换成了内建断言，用户函数体根本没执行。按你 2026-11-26 的裁定：`assert` 不抢占用户名字。`.jn` 里用户的 `assert` 就是普通函数；测试区里如果用户也声明了 `assert`，用用户的。规范 surface/02 §2 同批补一句。
- **不走第 0 步**，但两项都要先写根因和扫描结果再动手。

#### 任务 2：`T-20261126-s2-3-3-arena-closeout` —— Arena 收口与 `S2.3` 准出

- **要做什么？**
  - **测试矩阵加 Arena：** 三个健全性矩阵（视图逃逸、类型、规则）现在只有句柄形态，补上 Arena 的来源、中转、去向和“域销毁之后再用”的格，漏报、误报都要为 0；
  - **模糊测试加 Arena 算子：** 自动生成建域、分配、借出、销毁、`@safe` 直访等写法，换两个新种子各跑 5000 次，健全性缺陷为 0；
  - **语料：** 35 号公理例子里 3 条 Arena 反例从“只解析”改成真跑；
  - **反例运行级验证：** 所有 Arena 反例绕过检查器直接交 `jrt` 跑，确认 `jrt` 自己也能抓住后果（失效访问、读写冲突等），抓不住的登记原因；
  - **“门禁内跳过”清零：** 检查器里还有几处遇到 `gc` / `arena` / `shared` / `raw` 就直接放过的点，把 Arena 部分改成精确判断，其余标清归属哪一片；
  - **并入 `D261`：** `var r = p.get()?` 被多报了一个域锁错误（偏严，不影响安全），本单放开。
- **第 0 步重点：** 先把起点数字重测一遍（起草时发现 `E0322`～`E0329` 语料其实已经全部真跑，计划里那一项基本完成），定矩阵、`fuzz` 算子和 `gated` 清零的具体方案。验收线之前提过两处检查器可能偏严（`p.get_mut()?.bump()`、`p is null`），第 0 步要对照规范定性：规范没写明的登记缺口，作为待裁定项交给你。
- **规模：** 和 `S2.2-4` 同类，实施时限 120 分钟、验收 60 分钟。第 0 步判断超时的，会建议拆成“矩阵 + 语料 + `gated`”与“`fuzz` + 反例运行级验证”两单。
- **做完是什么样？** `S2.3` 准出：能力缺口 0、归属 `S2.3` 的门禁内跳过清零、矩阵 0 漏报 0 误报、新种子 `fuzz` 0 缺陷；P-35、P-07 §3.3 / §3.4、P-21 乙的提案状态追加“实现完成”。

#### 开跑前

拆法和并行方式你已确认（2026-11-26）。`D268` 测试区遮蔽内建这一句是按你的裁定推出来的，也已确认按此起草。推送本批派单提交后运行 `node tools/orchestrator.ts run B-20261126-s2-3-3-arena-closeout`。

#### 本批次之后

wave1b 第 3 单合入后串行做 `P-26`（字段可见性）→ `P-29`（元组与可变类型参数包），然后是配对比较收口单（`D263`～`D266`，其中 `D264` 按你的裁定改为“`.jn` 重述 `const` / `static` 报 `E0317`”），最后做 Wave 1 出口核对。

#### 详细文档链接
- 交接单：[T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md) · [T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)
- 依据：[S2 收官计划](../../../plan/archive/s2_closure_execution_plan.md) §4；[P-35](../../../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)；先例 [`S2.2-4`](../../../handoff/T-20261116-s2-2-4-matrix-fuzz-corpus.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261126-d267-d268-closure-prop-assert · S2.3-3 前置小单：D267 闭包体 expr? 语句令检查器崩溃 + D268 用户 fn assert 被 jrt 改调内建断言（按用户 2026-11-26 裁定）

#### 步骤 1：编码与自检（待用户裁定）（2026-11-26 02:17:39 +09:00）

- **做了什么**：我查清了两个问题的根因，其中闭包体语句崩溃（D267）是一处很干净的单行修法，但 assert 名字解析（D268）发现了一个必须请您拍板的范围冲突。交接单要求把内建 assert 严格限制为“只有在测试区才算内建”，但仓库里现有 272 个普通 .jn 测试文件和 5 套测试工具一共写了数百处不声明直接调 assert 的测试断言，严格限制会让现有回归测试大面积失败。建议采用方案 A：把内建 assert 统一判定为“没被用户声明或局部变量遮蔽时才生效”，既彻底解决用户自定义 assert 被劫持的问题，又不破坏现有 272 个测试文件，同时把“.jn 裸 assert 仅作历史测试兼容”记进台账留待后续迁移。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 8m29s · 测试耗时 0s · Token 327.1k（in 282.7k / out 44.4k / think 31.7k / cache 3.99M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-26 02:18:50 +09:00）

- **做了什么**：用户拍板选择 A（resume）：好的。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md)

#### 步骤 3：编码与自检（2026-11-26 02:35:23 +09:00）

- **做了什么**：两个挡在 S2.3-3 前面的小问题都已根本修好并通过全部自检。闭包体里用问号传播语句或放裸值会令检查器崩溃的问题，是因为多行闭包块尾漏走了统一的丢弃语句入口，改回统一入口后 10 个扫描用例全部转绿，Arena 差分测试里唯一一条过检豁免也顺利清空。用户自定义 assert 被误调成内建断言的问题，已按您拍板的方案 A 改成唯一一处按名字决议结果判定，规范文档、检查器、生成器和 Arena 消除分析全部对齐，历史测试文件里无声明的裸 assert 兼容也另登台账 D269 备查。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m31s · 测试耗时 0s · Token 211.3k（in 160.7k / out 50.6k / think 19.5k / cache 12.68M） · 2 轮
- **相关产出**：提交 `9c9c4464` · [docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 4：主控预检与全量回归（2026-11-26 02:38:13 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-d267-d268-closure-prop-assert。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m48s
- **相关产出**：提交 `ddd0144a`

#### 步骤 5：返工修改（第 1 轮）（待用户裁定）（2026-11-26 02:44:40 +09:00）

- **做了什么**：我排查了新种子 775151000 报出的那 1 条“类型健全性缺陷”，确认它并不是编译器漏洞，也和本单的 D267、D268 毫无关系，而是测试工具 fuzz.ts 的基线假阳性（和之前 D253 的问题是同一回事）。真实编译器在原基线和当前代码上都会正确报 4 条错拒绝这段代码，只是 fuzz.ts 把多文件目录拆到内存里跑时，检查器看不到同目录里另一个纯蓝图文件 ext.jni、而运行期却看到了，造成两边信息不对称。上次 D253 只过滤了多 .jn 文件目录，漏掉了这种“1 个 .jn 配异名纯 .jni 蓝图”的 9 个目录；建议按上次 D253 的先例选方案 A，顺手补全过滤条件、登记台账并重验通过，或选方案 B 直接放行本单进入验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m17s · 测试耗时 0s · Token 53.1k（in 40.0k / out 13.2k / think 7.7k / cache 3.91M） · 3 轮
- **相关产出**：[docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 6：人工决策 Q2（选 A）（2026-11-26 11:47:53 +09:00）

- **做了什么**：用户拍板选择 A（resume）：好的。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md)

#### 步骤 7：返工修改（第 1 轮）（2026-11-26 11:53:45 +09:00）

- **做了什么**：按您拍板的方案 A 完成了返工修复。把模糊测试工具里多模块目录的过滤规则从只看多个实现文件补全为按模块名去重，筛掉了漏网的 9 个异名纯蓝图目录，同时把这次遗漏补记进了台账 D270。在干净的提交副本上重跑，41 项回归全过、原报错种子 775151000 健全性缺陷归零，撤回改动也能立刻复现原假阳性，preflight 全绿，已可重新进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m50s · 测试耗时 0s · Token 496.7k（in 487.5k / out 9.2k / think 2.7k / cache 4.21M） · 4 轮
- **相关产出**：提交 `203bff8d` · [docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 8：主控预检与全量回归（2026-11-26 11:56:33 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-d267-d268-closure-prop-assert。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m44s
- **相关产出**：提交 `2141e046`

#### 步骤 9：独立返工复核（REWORK）（2026-11-26 12:07:04 +09:00）

- **做了什么**：Both fixes in this task mostly hold up. The checker no longer crashes on `expr?` statements inside closure bodies, and a user-defined `assert` in a `.jn` file, imported as a member, or declared publicly in the blueprint now runs the user's function as it should. But the new name-binding pairing goes too far. When the `.jn` has a private `assert` that is not declared in the blueprint, the checker still treats the test-region call as the builtin, while the runtime calls the private function. One probe passes check and then fails at runtime with a type error; on the baseline it passed. It is sent back to make the pairing one-way and add regression locks. I confirmed in a temp copy that the one-way pairing fixes it. I also found and registered an older, unrelated gap (D271): when you check or run with the `.jn` file as the entry point, the paired test region is not checked at all.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m24s · 测试耗时 3m6s · Token 5.21M（in 96 / out 41.7k / think 14.4k / cache 5.02M） · $3.07 · 50 轮
- **相关产出**：提交 `73ed35b5` · [docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md](../../../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/README.md)（共 39 个探针文件） · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 10：人工决策 Q3（选 A）（2026-11-26 12:17:23 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md](decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md)

#### 步骤 11：返工修改（第 2 轮）（2026-11-26 12:28:46 +09:00）

- **做了什么**：返工 2 已按 Q3 选 A 完成并全部自检通过，待独立复核验收：已把同文件 .jni 围栏配对改为单向，彻底堵住配对 .jn 的私有 fn assert 泄漏到 .jni 测试区的缺陷（验收探针 a5e/a5c 已转通，公开遮蔽 a5/a5f 保持生效）；并补齐 call_sig.ts 未装载外部导入的语料锁（E0345-P94），两项撤回变异均转红。全量回归（含交叉校验）、新种子模糊测试、影响面对比、补丁指标与 preflight 全部通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m21s · 测试耗时 0s · Token 153.5k（in 124.3k / out 29.2k / think 9.1k / cache 6.70M） · 5 轮
- **相关产出**：提交 `78be3108` · [docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 12：主控预检与全量回归（2026-11-26 12:31:34 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-d267-d268-closure-prop-assert。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m45s
- **相关产出**：提交 `4e8984fc`

#### 步骤 13：独立返工复核（PASS_WITH_NOTES）（2026-11-26 12:37:10 +09:00）

- **做了什么**：This round fixes last round's problem. The test region no longer mistakes a private `assert` helper in the `.jn` file for the user's function. The probe that used to pass check but crash at runtime with a type error now passes, and putting the old code back makes the tests fail again, so the fix is properly locked. I also wrote new probes aimed at the change: imported `assert`, type identity in the test region, and local closures. In all of them the checker and the runtime agree. Both original bugs (the closure crash and the hijacked user `assert`) and the fuzz seed-filter fix are root-cause fixes, so the task is accepted. Two related leftovers stay open in the ledger for later scheduling: D269 and D271.
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m25s · 测试耗时 3m10s · Token 2.60M（in 28 / out 13.5k / think 2.6k / cache 2.55M） · $1.14 · 16 轮
- **相关产出**：提交 `3190de8d` · [docs/tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md](../../../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2_probes/README.md)（共 12 个探针文件） · [docs/handoff/T-20261126-d267-d268-closure-prop-assert.md](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md)

#### 步骤 14：合入前预演合并门禁（2026-11-26 12:41:29 +09:00）

- **做了什么**：在 orch/T-20261126-d267-d268-closure-prop-assert 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（41/41），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m15s
- **相关产出**：提交 `07d9a55c`

#### 任务 T-20261126-s2-3-3-arena-closeout · S2.3-3：Arena 矩阵扩格、fuzz Arena 算子、35 号翻转、反例运行级验证、gated 清零（并入 D261），S2.3 整体准出自检

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-26 15:48:29 +09:00）

- **做了什么**：第 0 步设计卡和基线复测已经写完并提交，确认整套 Arena 收口工作可以一单做完，且不需要新增任何平行状态表。核对规范原文后发现，之前观察到的两处偏严行为（链式调用可写方法、以及对内建可空指针写 is null）规范里都没写死，我已按规范缺口台账登记为 G-39 和 G-40，另外 35 号文档里有 1 条正例缺类型注解报 E0311。按流程先停下来请你拍板这 3 项口径，定下来后我马上更新设计卡送审并进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m44s · 测试耗时 0s · Token 664.7k（in 590.4k / out 74.3k / think 29.4k / cache 4.77M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md](../../../log/tasks/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 2：人工决策 Q1（选 B）（2026-11-26 16:09:37 +09:00）

- **做了什么**：用户拍板选择 B（resume）：Q1直接并入本单修复、Q2维持is null限T?、Q3迁移A11-P1翻run。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q1.md](decisions/T-20261126-s2-3-3-arena-closeout_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-11-26 16:14:15 +09:00）

- **做了什么**：已经按你拍板的方案 B 把第 0 步设计卡和规范缺口台账全部定稿并提交。链式调用可写方法的修复、内建可空指针的判空规范回填，以及 35 号文档正例的迁移翻绿，都已经拆清了具体改法和防漏守卫，且确认全仓不会误伤任何既有语料。设计卡里已经没有未决项，可以送交第 0 步核对并进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m35s · 测试耗时 0s · Token 90.2k（in 64.8k / out 25.4k / think 7.7k / cache 686.3k） · 2 轮
- **相关产出**：提交 `cd48847c` · [docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md](../../../log/tasks/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-26 16:17:32 +09:00）

- **做了什么**：这一步只审实施方的施工方案，没改代码。方案方向对：您拍板的三件事（允许 get_mut()?.方法() 直接调、is null 继续只限 T?、A11-P1 补注解后转 run）都写进去了，几处跳过点的来源和 D261 的修法也和代码、规范对得上。我在临时目录写了个小程序试了一下，发现一个口子：一旦允许 p.get_mut()?.eat(own a) 这种临时写法，检查器没有给临时接收者挂域锁，“调用期间把整个域交出去”就会被悄悄放行（先绑定成 g 的同样写法会报 E0202），所以要求实施方补上同样的拦截。另外方案把 fuzz 缩到了几百次，交接单要求两个新种子各跑 5000 次；种子也不能登记到全局表、得登记进本批次表。这几点都写进补充要求，直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m14s · 测试耗时 0s · Token 2.10M（in 48 / out 18.7k / think 10.2k / cache 1.97M） · $1.66 · 26 轮
- **相关产出**：提交 `fe7d4bdc` · [docs/handoff/T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 5：编码与自检（2026-11-26 16:57:32 +09:00）

- **做了什么**：S2.3-3 Arena 收口任务已全部实施完成并通过提交态自检，目前等待独立验收。核心工作包括：按你拍板的 Q1 选 B 落地临时链式 `get_mut()?.m()`（含调用期域锁与主柄锁）并回填 `G-39`/`G-40` 规范、修复 `D261`、清零 `S2.3` 与接受单元的 `gated` 跳过、在三张健全性矩阵中补齐 180 个 Arena 格并给模糊测试新增 10 个 Arena 算子（两颗 5000 步新种子均零缺陷）、将 35 号公理示例全部 4 条 Arena 翻为可运行并完成全量 110 条 Arena 反例的运行级验证。全量回归 41/41、目录核对 309/309、文档链接检查和提交前预检全部通过，没有发现新的健全性缺陷。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 39m58s · 测试耗时 0s · Token 1.16M（in 986.6k / out 172.8k / think 40.9k / cache 18.43M） · 3 轮
- **相关产出**：提交 `e5b54797` · [docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md](../../../log/tasks/T-20261126-s2-3-3-arena-closeout.md) · [docs/handoff/T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 6：主控预检与全量回归（2026-11-26 17:00:44 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-s2-3-3-arena-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m9s
- **相关产出**：提交 `f0affcc0`

#### 步骤 7：独立验收（NEED_HUMAN）（2026-11-26 17:14:01 +09:00）

- **做了什么**：这一单把 Arena 的收尾工作基本做完了：gated 跳过清零、D261 误报修好、链式 p.get_mut()?.m() 放开、is null 口径写进规范、三张矩阵加了 180 格、fuzz 加了 10 个 Arena 算子、35 号 4 条翻成真跑。我复测了 7 处撤回变异和 14 组留出探针，全部符合预期，也没有内存或类型安全问题。卡住的是两条新加的"更严"规则：一是句柄上的临时 guard（比如 o.get_mut()?.eat(own o)）现在报 E0202，可规范 next/05 §3.5 第 6 条明写临时 guard 不加锁、交给运行期处理；二是 Arena 借用存活时把 BumpArena 用 mut 传出去（f(mut a)）现在也报 E0202，规范没写这一条，而且影响到普通绑定和视图写法，不只是新放开的链式写法。两条都比规范更保守、运行期本身是安全的，所以需要您定一下：按现行规范撤掉，还是采纳并补写规范。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m1s · 测试耗时 3m15s · Token 10.52M（in 146 / out 57.3k / think 22.4k / cache 10.26M） · $4.85 · 77 轮
- **相关产出**：提交 `64eac24b` · [docs/tests/2026-11-26_s2_3_3_arena_closeout_acceptance.md](../../../tests/2026-11-26_s2_3_3_arena_closeout_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/README.md](../../../design/archive/v0.2-acceptance-probes/2026-11-26_s2_3_3_arena_closeout_acceptance_probes/README.md)（共 32 个探针文件） · [docs/handoff/T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 8：人工决策 Q2（选 A）（2026-11-26 17:25:43 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按现行规范对齐：撤掉句柄临时guard静态锁与mut a域锁检查，保留Arena临时接收者own a/drop的E0202。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q2.md](decisions/T-20261126-s2-3-3-arena-closeout_Q2.md)

#### 步骤 9：返工修改（第 1 轮）（2026-11-26 17:35:03 +09:00）

- **做了什么**：已按你拍板的 Q2 选 A 完成本轮返工并通过全部提交态自检，目前等待独立验收。核心修改是撤掉了句柄临时借用的静态主柄锁以及把所属 Arena 以可变实参交出时的静态域锁检查，保留了 Arena 临时接收者遇同函数销毁时的 E0202 拦截，并把原反例迁为可运行正例、同步修正了矩阵期望和规范措辞。全量回归 41/41、目录校验 309/309、文档链接检查和提交前预检全部通过，此前卡住的几组验收探针均已符合现行规范，零健全性缺陷。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m18s · 测试耗时 0s · Token 135.8k（in 109.3k / out 26.5k / think 8.2k / cache 3.35M） · 4 轮
- **相关产出**：提交 `c312df67` · [docs/log/tasks/T-20261126-s2-3-3-arena-closeout.md](../../../log/tasks/T-20261126-s2-3-3-arena-closeout.md) · [docs/handoff/T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 10：主控预检与全量回归（2026-11-26 17:37:56 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261126-s2-3-3-arena-closeout。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 2m50s
- **相关产出**：提交 `09bbfa20`

#### 步骤 11：独立返工复核（PASS_WITH_NOTES）（2026-11-26 17:43:07 +09:00）

- **做了什么**：这一轮按您选的 A 做了：上次那两条比规范更严的检查已经撤掉。一条是句柄的临时 guard 不再静态加锁，另一条是 Arena 借用存活时用 mut 把 BumpArena 传出去也不再报错，这两种情况都交给运行期安全兜底；Arena 链式调用里直接 own/drop 所属 arena 的写法仍然报错。我把上次的 14 组探针全部重跑了一遍，结果都符合新口径，又做了 2 刀撤回测试，都能被测试抓到。全量回归 41/41 通过，没有安全问题，所以这一单判为已验收，相关台账和提案状态已经收尾。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m56s · 测试耗时 3m10s · Token 3.31M（in 26 / out 11.2k / think 1.4k / cache 3.24M） · $1.38 · 15 轮
- **相关产出**：提交 `a9994a59` · [docs/tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md](../../../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md) · [docs/handoff/T-20261126-s2-3-3-arena-closeout.md](../../../handoff/T-20261126-s2-3-3-arena-closeout.md)

#### 步骤 12：合入前门禁（预演合并冲突）（2026-11-26 17:43:09 +09:00）

- **做了什么**：预演合并冲突（3 个文件）
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1s

#### 步骤 13：人工决策 Q3（选 A）（2026-11-26 17:49:40 +09:00）

- **做了什么**：用户拍板选择 A（hold）：已在工作树合并 origin/develop 。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q3.md](decisions/T-20261126-s2-3-3-arena-closeout_Q3.md)

#### 步骤 14：人工重试（回到 MERGE_GATE）（2026-11-26 17:50:04 +09:00）

- **做了什么**：用户触发 retry，保留现场与 sessionId 回到 MERGE_GATE 重试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q3.md](decisions/T-20261126-s2-3-3-arena-closeout_Q3.md)

#### 步骤 15：合入前门禁（预演合并冲突）（2026-11-26 17:50:07 +09:00）

- **做了什么**：预演合并冲突（0 个文件）
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 1s
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261126-d267-d268-closure-prop-assert · S2.3-3 前置小单：D267 闭包体 expr? 语句令检查器崩溃 + D268 用户 fn assert 被 jrt 改调内建断言（按用户 2026-11-26 裁定）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h17m（Agent 55m17s + 测试 21m56s）
- **累计 Token 与费用**：agy 1.24M · claude 7.82M ($4.21)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) · [交接单](../../../handoff/T-20261126-d267-d268-closure-prop-assert.md) · [详细流水](runs/T-20261126-d267-d268-closure-prop-assert.md)
- **需你留意的任务事项（共 12 项）**：
  - 按用户决策 Q1 选 A 新登记台账 D269：.jn 中未声明用户 assert 时暂保留裸 assert(c) 的驱动测试兼容（覆盖现有 272 个 .jn 测试文件与 5 套 TS 测试/工具），待后续测试迁移时按 surface/02 §2 收紧。
  - 顺手根治两处同源小问题：resolve/stamp_package.ts 的 stampInputs 补齐同物理文件 .jni 围栏配对以支持测试区遮蔽写键；decl_check/call_sig.ts 与 check.ts 同步切到唯一中立判定 isBuiltinAssertCall，消除了局部非函数 val assert 或未装载外部导入误套内建签名的边缘漏洞。
  - D267 正交扫描顺带闭合了 -> void 块体闭包块尾丢弃 *p 漏报 W0305 的同源缺陷，已新增 W0305-N3 锁定。
  - 按用户决策 Q2 选 A 新登记并随本返工修复台账 D270：fuzz.ts 过滤条件补全为按模块茎去重 > 1（筛除 9 个含异茎纯 .jni 兄弟模块的同包目录种子，保留全部同茎 .jni+.jn 配对种子），种子池从 1969 调整为 1960；内存多模块包装载长期扩展未排期。
  - R1 根本修复（22813fef）：resolve/stamp_package.ts stampInputs 改为单向配对，验收探针 a5e / a5c 均已 check 0 错、run case.jni 1/1 pass，a5 / a5f 公开遮蔽保持生效，撤回变异 M5 在 exec_tests.ts 用例 #94 转红。
  - R2 测试锁（22813fef）：新增 E0345-P94.jn 覆盖 import extpkg.m.{assert} 的 assert(1) 与 assert(1, 2)，撤回变异 M6 在 spec_corpus --strict --code E0345 转红。
  - 按复核验收报告告知 #4，顺手将 docs/ledger/compiler.md 卷首连号上限由 D270 更新为 D271（对齐验收线新增的 D271 条目）；D271 为基线既有，不在本单范围内，保持开放。
  - D271 is still open (on the baseline, outside this task): `check` / `run` with a `.jn` entry point skip checking the paired `.jni` test region, so type errors there reach jrt.
  - D269 is still open: bare `assert(c)` in `.jn` files is still accepted as the builtin, which temporarily conflicts with surface/02 §2 ('this name does not exist in `.jn`'); it will be tightened when tests are migrated.
  - D270 removes 9 directory seeds with stem-different, `.jni`-only sibling modules from the fuzz seed pool; in-memory multi-module package loading is not scheduled.
  - Behavior note: a member-imported `assert` in a `jenny_decl` region now yields to the user function in the test region (probe d4; the baseline wrongly ran the builtin), as the new surface/02 §2 rule requires.
  - Reverting check.ts:1179 by itself is an equivalent mutation (the builtin signature comes only from the single predicate in call_sig.ts); this is documented and is not a missing lock.
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）直接冲突——实测仓库现有 267 个 spec_corpus .jn、5 个 sema/fixtures .jn 及 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert(c)；因不能悄悄缩小方案，按编排规则以 NEED_HUMAN 停单请用户裁定。
  - 【流程摩擦·agy-code·编码与自检】docs/handoff/T-20261126-d267-d268-closure-prop-assert.md §2 第 2 条要求仅在测试区识别内建 assert，与同单完成标准 #4（regress 全绿）及 #5（impact_scan 新增拒绝 0）冲突（仓库现有 272 个 .jn 测试文件与 5 套 TS 测试/工具在普通 .jn 函数内调用裸 assert）；经 NEED_HUMAN 呈报后按用户决策 Q1 选 A 落地并登记 D269。
  - 【流程摩擦·claude-acceptance·独立复核】Ledger write-back whitelist (append overview row / detail card / status-trail item only) does not allow editing the ledger header's 'currently D up to Dxxx' number; after registering D271 that line could not be synced, so it was recorded as a notice item for the merger to update.

#### T-20261126-s2-3-3-arena-closeout · S2.3-3：Arena 矩阵扩格、fuzz Arena 算子、35 号翻转、反例运行级验证、gated 清零（并入 D261），S2.3 整体准出自检

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h36m（Agent 1h23m + 测试 12m26s）
- **累计 Token 与费用**：agy 2.05M · claude 15.94M ($7.89)
- **详细文档**：[任务日志](../../../log/tasks/T-20261126-s2-3-3-arena-closeout.md) · [交接单](../../../handoff/T-20261126-s2-3-3-arena-closeout.md) · [详细流水](runs/T-20261126-s2-3-3-arena-closeout.md)
- **需你留意的任务事项（共 13 项）**：
  - 基线 032d744e 实测 skip_gate --census 为 gated 35/1（S3.4 31、S2.3–S4.1 4），较交接单 3ae67217 的 40/1 少 5 条；本单收口后为 gated 31/0（全归 S3.4，S2.3 与接受单元 gated/capability 均为 0）。
  - G-39 与 G-40 已按用户决策 Q1 选 B 领号登记于 spec_gap_ledger.md 并随本单回填规范（含 next/00 grammar-sync）与双侧实现，且按第 0 步核对补充 #1 补齐临时链式 get_mut()?.m() 的调用期域锁/主柄锁（E0202）与 mut 实参 arenaDomainLockHit。
  - E0221 误标 gated 的 4 条实测命中均来自 heap dyn 与泛型形参；现改为仅 deferredIn(t) 记 gated、现场局部识别 heap dyn 与含类型形参的非具体类型、残余未知记 capability（接受单元 capability 为 0），致 patch_census ownership_checker.ts W 列 +1（其余全 +0）。
  - ref_exec --neg-arena 在交接单给定捕获标签之外单列 LEAK（5 条非 ArenaStorable 入域泄漏反例），并由 exec_tests.ts ANV-9 独立锁死。
  - 实施期 6 颗 fuzz 种子（含两颗 N=5000 正式种子 775151007/775151008）按第 0 步核对补充 #2 仅以 phase=IMPLEMENTING 登记于批次 fuzz_seeds.json，未改动全局 docs/tests/fuzz_seeds.json。
  - 全仓 impact_scan（5120 文件）中，docs/tests/ 下 2 条专门测临时链式 get_mut()?.m() 的历史验收探针（pc_stmt_method.jn 与 h10_same_stmt.jn）随 G-39 由 E0106 转为接受，已按第 0 步核对补充 #6(c) 补入 impact-predict；compiler/tests/ 既有语料 0 变化。
  - 按用户决策 Q2 选 A 对齐现行规范：撤掉 ownership_checker.ts 中 mut 实参 Arena 域锁检查与句柄临时 guard 主柄位置锁（保留 Arena 临时接收者 own a/drop 的 E0202），并将 E0202-N102/N103 迁为正例 E0202-P27/P28，同步将 E27 kill_mut_arg（2 格）与 E29 arena_temp_lock_mut_a / handle_temp_lock_own_o（2 格）改为接受并做 jrt 精确返回值断言。
  - 规范 core/02 §3.5 与 next/05 §4.1 已明示临时链式 get_mut()?.m(...) 调用期持运行期借用锁，静态锁定边界与 next/04 §4.2、next/05 §3.5 第 6 条及 core/02 §4.3 第 1 条完全一致；spec_gap_ledger.md G-39 状态列已只追加返工记录。
  - 返工后 ref_exec --neg-arena 为 109 条 Arena 反例（原 E0202-N102 迁为正例 P27，实跑 95、捕获 35、其他违例 0、无后果 43、不可执行 16）；E23 接受且干净增至 457、疑似误拒降至 156，健全性缺陷仍为 0/0。
  - 按 Q2-A，Arena 派生借用存活期间 f(mut a) 交出 BumpArena、句柄临时 guard 调用中 own o 都不再静态报错，由运行期延迟释放/Deferred 兜底，新正例 E0202-P27/P28 锁住这两条口径。
  - Arena 只读临时接收者 p.get()?.m(own a) 由基线接受改为 E0202（有 next/04 §4.2 依据），本轮保留；全仓语料与库都没有这种写法，impact_scan 看不到。
  - 首轮提的两条非阻塞问题仍开着：exactGatedOwnerOfTypeExpr 的宿主名单没有复用 DEFERRED_HOSTS（只影响 gated 归属标签）；E27～E29 的“拒绝但码不符”只输出文字，不影响退出码。
  - 台账 D261（根本）、G-39、G-40 与 P-35 卷首、提案总表已追加已验收；2B′ 对账表留到波次出口核对。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单准出指标 4 只要求“先查 batches/*/fuzz_seeds.json 不能重复”，没说实施方自选种子登记到哪；而 acceptance_sop.md 规定编排模式不改全局 fuzz_seeds.json，编排器 allocateFuzzSeed 又从批次号段起点顺序分配。设计卡因此准备从批次号段取号却登记到全局表，与编排器下一次分配撞号。处理：通过 step0_notes 要求改为以 allocations 条目登记进本批次表；建议交接单模板写明实施方自用种子的登记位置。
  - 【流程摩擦·claude-acceptance·独立复核】第 0 步核对补充（验收线撰写、编排器直接追加进交接单）可以规定新语义而不经用户裁定：补充 #1 要求临时接收者的 own a / mut a 与“绑定形态同一结论（E0202）”，但前提有误（绑定形态的 mut a 基线是接受的，句柄临时 guard 规范明文不加锁）；补充里写了“口径不同就报 NEED_HUMAN”，实施线没有触发，规则就落进了代码与语料，只能在验收阶段按铁律 1 挂起。
  - 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D280、D281；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号
<!-- ORCH:END:human_summary -->
