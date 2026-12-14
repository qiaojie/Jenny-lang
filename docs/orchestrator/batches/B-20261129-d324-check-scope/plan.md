# 批次 `B-20261129-d324-check-scope` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-d324-check-scope | D324：.jni 入口检查配对 .jn、run 执行前检查全部装载文件（用户定范围 B） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261129-d324-check-scope | [交接单](../../../handoff/T-20261129-d324-check-scope.md) · [流水](runs/T-20261129-d324-check-scope.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261129-d324-check-scope | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『需要停下来问』一节写着『impact_scan 显示 .jn 入口的静态诊断有变 | 低 | 已处理 | [issues/T-20261129-d324-check-scope.md](issues/T-20261129-d324-check-scope.md) | — |
| P02 | T-20261129-d324-check-scope | claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。 | 低 | 已处理 | [issues/T-20261129-d324-check-scope.md](issues/T-20261129-d324-check-scope.md) | — |
| P03 | T-20261129-d324-check-scope | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收线写的批量对照扫描脚本用了相对输出路径，cd 到仓库根目录后把临时结果文件写进了只读基线 | 低 | 已处理 | [issues/T-20261129-d324-check-scope.md](issues/T-20261129-d324-check-scope.md) | — |
| P04 | T-20261129-d324-check-scope | 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器在撤回变异还没跑完时就用 structured-output-enforce 要求立刻 | 低 | 已处理 | [issues/T-20261129-d324-check-scope.md](issues/T-20261129-d324-check-scope.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261129-d324-check-scope | 运行异常：claude 回执无法解析 | 已拍板 | 选 A：回执以本会话 05:08 已提交的 StructuredOutput 为准，但提交号已过时：最新提交是 b1a5caab | [decisions/T-20261129-d324-check-scope_Q1.md](decisions/T-20261129-d324-check-scope_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次修 🔴 `D324`，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。可与 `B-20261129-s2-6-lower-design` 并行。

#### 任务：`T-20261129-d324-check-scope` —— 让“检查过的”和“要执行的”是同一组文件

- **要解决什么问题？** `jenny run` 承诺“先检查，有错就不执行”，但有两个漏洞：① 用 `.jni` 当入口时，配对 `.jn` 的函数体根本不检查，里面的所有权、类型错误直接进参考执行器；② 被 `import` 的模块，函数体在哪种入口下都不检查，`run` 却会把它们装进来执行。起草时在 `develop` 上实测两种都会“检查零诊断、运行报 `READ_MOVED`”。
- **你定的范围（B）：** `check x.jni` 补上检查配对 `x.jn`（和已有的“`.jn` 入口检查配对 `.jni`”对称）；`run` 执行前检查它要装载的全部文件，任何一处有错就拒绝；`check` 仍然只查“本文件 + 配对”，不递归查导入模块。
- **打算怎么改？** 把两个方向的配对检查合成一个函数，不写两份；`run` 的装载清单只算一次，检查和装载共用。
- **会有什么影响？** 只会多报错、多拒绝执行，不改任何检查规则。起草粗扫：现有 470 个配对单元里 37 个会在 `.jni` 入口新报错，全在 `spec_corpus` 的非入口文件和历史验收探针里，预期 `regress` 语料结果不变；导入闭包新增拒绝 0 处。
- **不做什么？** 不让 `check` 递归检查导入模块（你没选 C）；不修 `jenny check <目录>` 的崩溃（另登 Minor）。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261129-d324-check-scope`。

#### 详细文档链接
- 交接单：[T-20261129-d324-check-scope.md](../../../handoff/T-20261129-d324-check-scope.md)
- 依据：台账 [`D324`](../../../ledger/compiler.md#d324)；探针 [`h07_jni_entry/`](../../../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry/)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-30 13:13:17 +09:00）

- **做了什么**：第 0 步摸底和导出副本原型已经跑完：把 .jni 查配对 .jn 与原本 .jn 查配对 .jni 合回同一套检查逻辑，并让 run 的前置检查和真正装进虚拟机的文件共用同一份清单。实测全仓 494 对解析干净的配对文件在两个入口下完全一致，规范语料零变化、检查耗时守卫和运行测试几乎不增耗时，同时挖出了两个原本靠漏检掩盖的旧测试夹具问题和一个依赖子包视角逃逸隐患（已用根包锚点方案化解）。另外把顺手扫出来的三项范围外小问题登记进了台账（D325–D327），没有需要拍板的规范争议，可以交给验收线核对后开工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 27m27s · 测试耗时 0s · Token 521.9k（in 429.2k / out 92.8k / think 44.6k / cache 19.06M） · 1 轮
- **相关产出**：提交 `f514bf75` · [docs/log/tasks/T-20261129-d324-check-scope.md](../../../log/tasks/T-20261129-d324-check-scope.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-30 13:14:55 +09:00）

- **做了什么**：这一步只审实施方的改造方案，不改代码。方案让 `check x.jni` 同时检查配对的 `.jn`，`run` 在执行前把要装进虚拟机的所有文件都查一遍，两个方向共用一个检查函数，不另起一套逻辑。我对照了现行代码和规范：触点没有遗漏；让依赖模块也按根包的 gc 策略来检查，和模块规范“整个构建统一用根包策略”的条文一致。我放行进入编码，同时补了几条验证要求，比如依赖包自己声明 forbid 时仍要报错、虚拟机实际装载的文件不能悄悄变多，这些都写进了补充点。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 1m32s · 测试耗时 0s · Token 618.7k（in 22 / out 7.2k / think 3.2k / cache 534.9k） · $0.86 · 13 轮
- **相关产出**：提交 `9db34886` · [docs/handoff/T-20261129-d324-check-scope.md](../../../handoff/T-20261129-d324-check-scope.md)

#### 步骤 3：编码与自检（2026-11-30 13:35:50 +09:00）

- **做了什么**：D324（用户定范围 B）已按第 0 步设计卡与核对补充全部实现并完成提交态自检。现在以 .jni 为入口跑 check 时会对称检查配对 .jn 的全部函数体，jenny run 则先算一份唯一装载清单、在根包锚点图下检查全部待装进虚拟机的文件后再执行，有错一律拒绝执行。导出副本全量回归 42/42 全部通过、覆盖校验 309/309 一致、新种子模糊测试 0/0 缺陷、3 刀撤回变异全部变红、preflight 全部 9 项退出码 0 且 6716 个文件的影响面变化 100% 命中预测清单，已提交待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m51s · 测试耗时 0s · Token 205.9k（in 158.3k / out 47.6k / think 9.4k / cache 17.87M） · 2 轮
- **相关产出**：提交 `7c73013f` · [docs/log/tasks/T-20261129-d324-check-scope.md](../../../log/tasks/T-20261129-d324-check-scope.md) · [docs/handoff/T-20261129-d324-check-scope.md](../../../handoff/T-20261129-d324-check-scope.md)

#### 步骤 4：主控预检与全量回归（2026-11-30 13:44:24 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-d324-check-scope。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m29s
- **相关产出**：提交 `7a4e7c31`

#### 步骤 5：验收前自动对齐最新基准（零冲突）（2026-11-30 13:44:27 +09:00）

- **做了什么**：最新基准 origin/develop（af53358f）已无冲突并入任务分支（dc134d5c）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `dc134d5c`

#### 步骤 6：独立验收与对齐基准（回执非法）（2026-11-30 14:29:41 +09:00）

- **做了什么**：claude 返回结果未能解析为合法回执（回执无效：回执不是 JSON 对象），暂停等待决策。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 26m28s · 测试耗时 0s · Token 635.8k（in 12 / out 3.2k / think 307 / cache 626.6k） · $2.35 · 5 轮

#### 步骤 7：人工决策 Q1（选 A）（2026-11-30 14:32:28 +09:00）

- **做了什么**：用户拍板选择 A（resume）：回执以本会话 05:08 已提交的 StructuredOutput 为准，但提交号已过时：最新提交是 b1a5caab（补跑撤回变异 6/6 变红）。请直接按要求的 JSON 格式重交回执（commit 填 b1a5caab，并把撤回变异已独立重跑写进 summary / human_note），不要再做其他操作，不要后台运行或定时续跑。。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261129-d324-check-scope/decisions/T-20261129-d324-check-scope_Q1.md](decisions/T-20261129-d324-check-scope_Q1.md)

#### 步骤 8：独立验收（PASS_WITH_NOTES）（2026-11-30 14:32:59 +09:00）

- **做了什么**：这一单修好了两个漏洞：以 .jni 为入口检查时，配对 .jn 的函数体以前完全不查；run 以前只查入口文件，被导入模块里的错误会直接送进运行时。我写了 13 个探针，覆盖私有函数、成员导入、两跳导入、同名不同包、没被导入的坏模块不误拒、标准库正例等情况，在旧版、新版上各跑一遍：旧版全部漏检或照常执行，新版该拒的拒、该过的过。我还独立补跑了 6 刀撤回变异，逐一去掉关键修复，测试全部变红，说明测试真能锁住这些修复。全量回归 42/42、影响面扫描没有预测外变化、fuzz 没有健全性缺陷，所以通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-medium） · Agent 耗时 24s · 测试耗时 0s · Token 279.7k（in 6 / out 2.3k / think 99 / cache 266.2k） · $0.19 · 3 轮
- **相关产出**：提交 `c8ab0738` · [docs/tests/2026-11-30_d324_check_scope_acceptance.md](../../../tests/2026-11-30_d324_check_scope_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_acceptance_probes/h10_dep_parse/Tapestry.toml](../../../design/archive/v0.2-acceptance-probes/2026-11-30_d324_check_scope_acceptance_probes/h10_dep_parse/Tapestry.toml)（共 42 个探针文件） · [docs/handoff/T-20261129-d324-check-scope.md](../../../handoff/T-20261129-d324-check-scope.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261129-d324-check-scope · D324：.jni 入口检查配对 .jn、run 执行前检查全部装载文件（用户定范围 B）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h43m（Agent 1h16m + 测试 27m12s）
- **累计 Token 与费用**：agy 727.8k · claude 1.53M ($3.40)
- **详细文档**：[任务日志](../../../log/tasks/T-20261129-d324-check-scope.md) · [交接单](../../../handoff/T-20261129-d324-check-scope.md) · [详细流水](runs/T-20261129-d324-check-scope.md)
- **需你留意的任务事项（共 7 项）**：
  - 第 0 步登记的 3 项范围外基线既有 Minor（D325、D326、D327）保持开放待排期，本单不修；D324 已标“已修复，待独立验收”。
  - 同步修复 2 处既有测试夹具：gc_policy_tests.ts 的 GC-P9/GC-P10（更新 .jni 入口落点为双侧对称）与 pkg_identity_tests.ts 的 FC-8（a_b2.jn 隐含 E0501 改为 a/b.jn）。
  - T4-M4 配对门禁共享 seen 去重顺手根治了 .jn 入口对配对 .jni 延迟类型名同位置双报 E0109，m_tl_paired.jn 错误 4→3 已精确命中 impact-predict；library/std/env/mod.jni 同步报出配对 mod.jn 既有的 1 条 W0203 警告（0 错误），亦精确命中 impact-predict。
  - 实施方新登记了 3 条范围外、旧版本来就有的 Minor 台账：D325（check 目录时 EISDIR 崩溃）、D326（pkg.jni 子包单独 check 报假 E0514，run 已通过 pkgAnchor 避开）、D327（1 +* 2 触发 TyCoverageError）；验收线没有新增台账。
  - 按用户定的范围 B，check 仍然只查“单文件 + 配对”，被导入模块里的错误只有 run 会拦，check main.jn 对依赖模块的错误零诊断是预期行为。
  - library/std/env/mod.jni 改为同时检查配对 .jn 后，会多报 1 条原本就有的 W0203 警告（不是错误），在预测清单内。
  - 验收线原打算批量对比 run 检查结论，但这次扫描无效（--fn 指向不存在的函数时 run 不输出 JSON），面上覆盖只能靠主控 impact_scan（预测外 0）。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单『需要停下来问』一节写着『impact_scan 显示 .jn 入口的静态诊断有变化』就要 NEED_HUMAN，而编排提示和实施 SOP §4.3 允许满足 4 项门槛的连带修复直接放行。实际遇到的是 m_tl_paired.jn 的重复 E0109 被去掉（错误数 4→3，结论不变）。两条口径冲突，我按编排提示和 §4.3 放行，没有停单；建议交接单模板在这条停单条件后面补一句『§4.3 连带修复除外』。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收线写的批量对照扫描脚本用了相对输出路径，cd 到仓库根目录后把临时结果文件写进了只读基线副本和验收 worktree 的根目录；发现后马上停掉进程、删除这两个文件，基线副本已恢复原样。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器在撤回变异还没跑完时就用 structured-output-enforce 要求立刻交回执，回执里的提交号因此是过时的 960626e2；补跑变异后提交了 b1a5caab，按用户决策 Q1 重交这份回执。
<!-- ORCH:END:human_summary -->
