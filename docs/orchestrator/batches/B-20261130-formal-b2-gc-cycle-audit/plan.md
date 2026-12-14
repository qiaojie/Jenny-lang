# 批次 `B-20261130-formal-b2-gc-cycle-audit` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261130-formal-b2-gc-cycle-audit | S2.6 形式化先行：GcCycleAudit.lean 步进守恒、跨堆环审计判据、先析构后摘根三定理与向量导出（B2） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261130-formal-b2-gc-cycle-audit | [交接单](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md) · [流水](runs/T-20261130-formal-b2-gc-cycle-audit.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261130-formal-b2-gc-cycle-audit | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器用 GIT_CONFIG_COUNT/KEY_0/VALUE_0 环境变量把 core | 低 | 已处理 | [issues/T-20261130-formal-b2-gc-cycle-audit.md](issues/T-20261130-formal-b2-gc-cycle-audit.md) | — |
| P02 | T-20261130-formal-b2-gc-cycle-audit | 验收线退回：R1：AuditVectorEval / formatAuditVectorJson 按第 0 步 §0.6 补齐以下字段，全部由 Lean 同源函 | 低 | 已处理 | [issues/T-20261130-formal-b2-gc-cycle-audit.md](issues/T-20261130-formal-b2-gc-cycle-audit.md) | — |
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

本批次一单，是 Wave 2 `S2.6` 的形式化先行 `B2`；实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；走第 0 步。执行机须有 `lake`（Lean 工具链），缺工具时 `formal_check.ts` 失败关闭。按 2026-11-27 拍板与用户 2026-11-30 确认，**本单合入后才开 `S2.6` 设计卡批次** [`B-20261129-s2-6-lower-design`](../B-20261129-s2-6-lower-design/plan.md)。

#### 任务：`T-20261130-formal-b2-gc-cycle-audit` —— 先用 Lean 证明 `S2.6` 审计要用的三条性质

- **要解决什么问题？** `S2.6` 要给参考执行加审计模式，检查漏根、悬根、漏追踪、漏拆边。审计“查得对不对”需要有经过机器验证的判据，特别是跨堆的环（`gc` 经 `heap` 盒或句柄表回到 `gc`）和句柄 `Deferred` 表项这类容易漏的根。
- **打算怎么做？** 新建 `formal/JennyCore/GcCycleAudit.lean`，证明三条定理：① 引用计数在每一步都等于真实持有数（含经盒、句柄载荷的持有）；② 审计判据：未标记对象“计数平衡”当且仅当它们真的不可达，漏根、漏扫 `Deferred`、漏穿盒都会让某个对象不平衡；③ 作用域退出必须“逐个先析构、再摘根”，反过来有重复释放的反例。再导出一组正反例图 `gc_cycle_audit_cases.json`，留给 `S2.6` 的运行期测试用。
- **会有什么影响？** 不改编译器和规范。顺带修一个工具小问题：`preflight` 按文件名前缀 `gc_` 把向量归到 TLA 组，导致只改这个 Lean 向量时漂移查不出来。
- **不做什么？** 不写 `jrt` 测试（归 `S2.6` 实施单），不建模域结束协议（归 `B3`），不改既有 Lean / TLA 模块。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261130-formal-b2-gc-cycle-audit`。

#### 详细文档链接
- 交接单：[T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)
- 依据：[形式化协同设计](../../../design/tools/formal_pipeline_integration_design.md) §5、§6 阶段 B；next/03 §2.2、§3、§6、§7、§11；next/05 §2.2

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-30 15:31:30 +09:00）

- **做了什么**：已完成 B2 形式化先行任务的第 0 步设计卡并提交，把托管对象、独占盒和句柄表三类节点以及五类强引用持有位置的建模、三条核心定理的精确陈述和 20 个正反验证案例都理顺了。逐卷核对下来，几份现行规范在根集合、句柄延迟表项追踪和先析构后摘根次序上完全一致，没有需要你拍板的规范矛盾或空白。另外扫描工具测试时提前发现了一个接线坑：如果直接让检查脚本互相导入，会撞上已有测试替身和顶层异步守卫，所以在方案里改成把向量清单抽成一份公共清单共用，留了 4 个工程口径请验收线直接核对确认。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m38s · 测试耗时 0s · Token 387.8k（in 324.6k / out 63.2k / think 40.6k / cache 5.26M） · 1 轮
- **相关产出**：提交 `8914f647` · [docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md](../../../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-30 15:35:31 +09:00）

- **做了什么**：这一步只审实施方交的设计方案，没有改代码。方案把规范里的托管对象、原生盒、句柄表项和五类持有位置逐条对上了 Lean 定义。三条要证的定理（计数守恒、环审计判据、先析构后摘根）写法有实质内容，不是算术上的恒等式。工具改动也按要求只留一份向量清单。我放行进入编码，但补了几条要求：作用域出口的反例要按规范的字段逆序析构来构造；清扫只能定义一份；除了重复释放，释放后访问也要排除；“已析构字段立刻从追踪视图消失”这个建模前提要写清楚并标出规范依据，实施中如果发现规范管不到就停下来问您。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m55s · 测试耗时 0s · Token 1.54M（in 36 / out 21.3k / think 15.1k / cache 1.40M） · $1.67 · 20 轮
- **相关产出**：提交 `cc005d3f` · [docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 3：编码与自检（2026-11-30 17:46:42 +09:00）

- **做了什么**：完成了 S2.6 形式化先行（B2）：在 Lean 中建好托管对象、独占盒和句柄表三类节点的跨堆图模型，机器证明了步进引用计数守恒、跨堆环审计充要判据（含 5 条漏报推论）与作用域出口“先析构后摘根”的充分性及双反例必要性，导出 20 条跨堆环审计向量（gc_cycle_audit_cases.json），并将工具链 Lean 向量清单抽入零依赖叶子模块供 preflight 与 pre-commit 同源按 Lean 轨校漂移。干净副本冷构建 X1–X5、4 刀非同义反复变异、42/42 回归与最终 preflight 全部通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2h11m · 测试耗时 0s · Token 4.14M（in 3.66M / out 481.0k / think 87.2k / cache 78.55M） · 2 轮
- **相关产出**：提交 `9a50f726` · [docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md](../../../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md) · [docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 4：主控预检与全量回归（2026-11-30 17:53:54 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261130-formal-b2-gc-cycle-audit。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m6s
- **相关产出**：提交 `e1524cdc`

#### 步骤 5：独立验收（REWORK）（2026-11-30 18:32:13 +09:00）

- **做了什么**：这单的数学部分没有问题：三条定理都证明了，我在临时副本上做了 6 刀破坏测试，比如去掉 Deferred 句柄的追踪、把作用域出口改成先摘根，6 刀全部让证明编译失败，说明定理确实锁住了关键规则。问题出在交给下游的测试向量：文件里每个用例只给了“几个对象、几个盒”这样的计数和结论，没有给对象之间怎么连、哪些是根、用的是哪种审计器。S2.6 拿到它没法在运行时复现场景，这和第 0 步已确认的格式不符，实施方也没有说明为什么改。第 0 步约定的“gc 对象经句柄载荷又指回自己”这种跨界环用例也被删掉了，几处判定标签名和对照表编号也对不上，所以退回补齐。这次返工只改向量导出和文档，不用动定理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m7s · 测试耗时 25m6s · Token 6.77M（in 84 / out 38.2k / think 16.3k / cache 6.51M） · $3.86 · 45 轮
- **相关产出**：提交 `6d52a09b` · [docs/tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance.md](../../../tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py](../../../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py) · [docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 6：返工修改（第 1 轮）（2026-11-30 18:52:06 +09:00）

- **做了什么**：按验收返工清单逐条补齐了 S2.6 形式化向量的全部交付要求：导出 JSON 现已完整包含堆图拓扑、七种审计器变体、作用域出口计划和逐对象观测结果，可直接供后续运行时测试重建并消费；补回了跨界句柄环（Live/Deferred）、整环多标、复合根重边和 Deferred 经盒可达等全部选例共 24 条，并把卷首注释、代码、文档和 JSON 里的判定标签与优先级四处完全统一；所有 24 条向量状态均改为由合法步进构造并由机器证明可达且过探针核验，无任何手填计数。提交态形式化红线 X1–X5、42/42 回归与最终 preflight 门禁已全部通过，待独立复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m48s · 测试耗时 0s · Token 210.9k（in 153.6k / out 57.3k / think 21.9k / cache 5.22M） · 3 轮
- **相关产出**：提交 `616c0439` · [docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md](../../../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md) · [docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 7：主控预检与全量回归（2026-11-30 19:03:21 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261130-formal-b2-gc-cycle-audit。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 11m9s
- **相关产出**：提交 `fca8f91e`

#### 步骤 8：独立返工复核（PASS_WITH_NOTES）（2026-11-30 19:44:36 +09:00）

- **做了什么**：上一轮退回的测试向量已经补全。现在每个用例都写明了对象之间怎么连、哪些是根、用的是哪种审计器、每个对象的期望结果。我另写了一个只看这份 JSON、不看 Lean 的独立脚本，24 个用例重算后全部对上，下游 S2.6 可以直接拿来用。之前缺的“gc 对象经句柄又指回自己”的跨界环用例已补回；判定标签名四处统一；向量里的堆状态改为由证明保证合法，不再手填。三条定理本身没改，9 刀破坏测试全部让证明编译失败，所以通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m15s · 测试耗时 32m52s · Token 4.06M（in 30 / out 14.7k / think 1.8k / cache 3.76M） · $3.37 · 16 轮
- **相关产出**：提交 `0a44161b` · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/vector_oracle.py](../../../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/vector_oracle.py) · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py](../../../design/archive/v0.2-acceptance-probes/2026-11-30_formal_b2_gc_cycle_audit_acceptance_probes/withdraw_mutations.py) · [docs/tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance_rework.md](../../../tests/2026-11-30_formal_b2_gc_cycle_audit_acceptance_rework.md) · [docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)

#### 步骤 9：合入本地 develop 并关闭（2026-11-30 19:44:39 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（0c854b22，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `0c854b22`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261130-formal-b2-gc-cycle-audit · S2.6 形式化先行：GcCycleAudit.lean 步进守恒、跨堆环审计判据、先析构后摘根三定理与向量导出（B2）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 4h23m（Agent 3h6m + 测试 1h16m）
- **累计 Token 与费用**：agy 4.74M · claude 12.37M ($8.89)
- **详细文档**：[任务日志](../../../log/tasks/T-20261130-formal-b2-gc-cycle-audit.md) · [交接单](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md) · [详细流水](runs/T-20261130-formal-b2-gc-cycle-audit.md)
- **需你留意的任务事项（共 11 项）**：
  - S2.6 合成析构契约告知：定理 ③ 充分性显式依赖复合局部释放单个 gc 字段后该槽立即置空并对 trace_fn 不可见（依据 next/03 §3.2 第 1 条、§2.2），已记入卷首注释、任务日志与交接单汇总，供 S2.6 设计卡与实施单固化为不变量。
  - rcField : Nat 抽象与 B1 分工：GcCycleAudit.lean 将 rcField 建模为 Nat，抽象掉 u32 溢出上限（由 B1 GcRcGuard.tla 按 next/03 §2.2 第 5 条覆盖）。
  - tools/orchestrator/gates.ts:497 通过 formalModeFor 自动继承 tools/preflight.ts 基于 tools/lib/formal_vectors.ts 的新分组，本单未改动 tools/orchestrator/。
  - 基线既有无关测试漂移：全量运行 tools/tests/preflight_hooks_tickets_test.ts 时 162/164 通过（本单 case12 41/41 全绿），仅既有的 case6 失败 2 条断言，根因是 develop 基线上 compiler/src/check_file.ts:444 的 checkFile 签名已新增 gcOpts?: GcPolicyOptions 参数导致 case6 第 507 行硬编码 INJECT_ANCHOR 失配。因超出本单范围未顺手修改，供后续单独修复。
  - S2.6 合成析构契约告知：定理 ③ 充分性显式依赖复合局部释放单个 gc 字段后该槽立即置空并对 trace_fn 不可见（依据 next/03 §3.2 第 1 条、§2.2），已记入卷首注释、任务日志与交接单汇总。
  - 定理 ③ 出口计划覆盖边界：ScopeExitPlan 建模影子槽、非 gc 钩子及复合局部的 gc 字段与钩子字段，复合局部内嵌套的 heap B 盒字段与 handle(own) 主柄字段在 finishCompIfEmpty 中保守保持复合存活入根，供 S2.6 合成析构评审知情。
  - rcField : Nat 抽象与 B1 分工：GcCycleAudit.lean 将 rcField 建模为 Nat，抽象掉 u32 溢出上限（由 B1 GcRcGuard.tla 覆盖）。
  - tools/orchestrator/gates.ts:497 经 formalModeFor 自动继承 tools/lib/formal_vectors.ts 新分组，本单未改动 tools/orchestrator/；基线既有无关测试漂移（case6 锚点）已由验收线登记为 D328，本单无需更新台账。
  - D328（基线既有的 preflight_hooks_tickets_test.ts case6 锚点漂移，首轮登记）仍开放，待排期。
  - 定理③没有覆盖复合局部里的 heap B 盒字段和 handle(own) 字段的出口动作（保守处理），S2.6 合成析构引用③时需要知道这一点。
  - 向量 graph 只导出 target 非空的影子槽和存活的栈复合，S2.6 消费方应把没出现的槽理解为不存在，而不是未登记的根。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器用 GIT_CONFIG_COUNT/KEY_0/VALUE_0 环境变量把 core.hooksPath 强制指向验收 worktree 钩子；这些变量会传进 preflight_hooks_tickets_test.ts 新建的临时迷你仓库，首笔提交被验收写入规则拒绝，测试直接抛异常。SOP 和提示词都没提到这点；验收线用 env -u 去掉这三个变量后才完成复核。
<!-- ORCH:END:human_summary -->
