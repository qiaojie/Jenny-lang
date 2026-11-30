# 批次 `B-20261129-s2-6-lower-design` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261129-s2-6-lower-design | S2.6 结构设计卡：共用降级层 backend/lower/、jrt 审计模式与四项独立审计（纯文档） | — | agy-code → claude-acceptance | 实施中 | 已验收待合入 | 等待用户合并（进度 4/5） | orch/T-20261129-s2-6-lower-design | [交接单](../../../handoff/T-20261129-s2-6-lower-design.md) · [流水](runs/T-20261129-s2-6-lower-design.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261129-s2-6-lower-design | 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线评审要点”要求报告名为 docs/tests/<日期>_s2_6_lower_ | 低 | 已处理 | [issues/T-20261129-s2-6-lower-design.md](issues/T-20261129-s2-6-lower-design.md) | — |
| P02 | T-20261129-s2-6-lower-design | 验收线退回：R1：§4.2.B 悬根条件 ② 改为“影子槽 / 复合根首层所指对象 ∉ TrueReachable”（对齐 B2 :5863/:6865 的 M | 低 | 已处理 | [issues/T-20261129-s2-6-lower-design.md](issues/T-20261129-s2-6-lower-design.md) | — |
| P03 | T-20261129-s2-6-lower-design | 第 2 轮验收仍要求返工，未满足自动续返工条件：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：验收线退回。未自动续返工的 | 低 | 已处理 | [issues/T-20261129-s2-6-lower-design.md](issues/T-20261129-s2-6-lower-design.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261129-s2-6-lower-design | 返工上限：第 2 轮验收仍要求返工，未满足自动续返工条件 | 已拍板 | 选 A：按建议处理 | [decisions/T-20261129-s2-6-lower-design_Q1.md](decisions/T-20261129-s2-6-lower-design_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 `S2.6` 的结构设计卡，一单，**只写设计、不写代码**；实施 **`gemini-4-neon-high`**，评审 **`opus-high`**；不走第 0 步（整单就是设计）。可与两张 `std` 清障单并行。

#### 任务：`T-20261129-s2-6-lower-design` —— 先把 `S2.6` 的结构设计卡写出来、评审过

- **要解决什么问题？** `S2.6` 要把“哪些值是 GC 根、复合对象怎么追踪”这类与后端无关的逻辑，从 6,000 多行的 `gen.ts` 里抽成独立的 `backend/lower/`，让 JS 参考后端和将来的 C99 后端共用；还要给参考执行加审计模式，用独立算出的真值核对漏根、悬根、漏追踪、漏拆边四项都为 0。这是第一次新建跨后端模块、定导入方向，计划规定设计卡先行。
- **打算怎么做？** 实施方对照当前代码写一份共用设计卡 `docs/plan/s2_6_lower_layer_design.md`：现状盘点（带文件行号）、`lower/` 模块与接口、影子帧槽位规则、复合根宿主哪些在 v0.2 范围、导入方向怎么守、审计真值怎样独立算出、黄金事件流格式、和 `S2.7` 的边界、建议拆几张实施单。验收线对照代码评审。
- **会有什么影响？** 纯文档，不改编译器和规范。评审通过、你确认拆单后，再按卡起草实施单。
- **不做什么？** 不写实现代码，不起草实施单，不改规范。

#### 开跑前需要你确认（已定）

**`B2` 前置**：用户 2026-11-30 选 **A**——先跑 `B2`（[交接单](../../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)，批次 [`B-20261130-formal-b2-gc-cycle-audit`](../B-20261130-formal-b2-gc-cycle-audit/plan.md)），`B2` 验收合入 `develop` 并推送后再开本批次；设计卡直接引用 `B2` 已证定理与导出向量。

#### 开跑

`B2` 合入并推送后运行 `node tools/orchestrator.ts run B-20261129-s2-6-lower-design`。

#### 详细文档链接
- 交接单：[T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)
- 依据：next/03 §2.4、§3、§7、§8.6；[全局实施计划](../../../plan/next_full_implementation_plan.md) `S2.6` 行；[形式化协同设计](../../../design/tools/formal_pipeline_integration_design.md) §5、§6

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-11-30 21:28:16 +09:00）

- **做了什么**：我已经完成了 S2.6 的结构设计卡，并同步补齐了任务日志和交接单完成汇总，全部预检和文档链接检查都已通过。设计卡把后端无关的 GC 根布局、类型描述符和守卫点位分析从现有 JS 生成器抽成共用的中间降级层，并用独立常驻守卫锁死导入方向，同时设计了完全不依赖降级层产物的 jrt 四项独立审计与 B2 的 24 条形式化向量对接方案。本次没有发现规范冲突或需要拍板的未决事项，接下来交给独立验收线对照最新代码评审，并在评审后由你确认四张实施单的拆分方案。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m7s · 测试耗时 0s · Token 570.9k（in 481.3k / out 89.6k / think 39.7k / cache 13.18M） · 1 轮
- **相关产出**：提交 `5b18c357` · [docs/log/tasks/T-20261129-s2-6-lower-design.md](../../../log/tasks/T-20261129-s2-6-lower-design.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)

#### 步骤 2：主控预检与全量回归（2026-11-30 21:34:15 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-s2-6-lower-design。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m53s
- **相关产出**：提交 `e3fa1995`

#### 步骤 3：独立验收（REWORK）（2026-11-30 22:05:59 +09:00）

- **做了什么**：这张设计卡把 GC 降级逻辑抽成共用层、给参考运行时加独立审计的整体思路是对的，引用的代码位置我抽查了约 60 处，全部准确。退回的原因是审计规则本身有两处会“冤枉好人”：一是规范要求借用参数也登记成根，卡里的悬根判据却会把这类合法登记报成错；二是运行时在分配对象那一刻，正在构造的数据还没放进任何变量，卡里的“真值”数不到它，压力模式会误报计数不守恒。另外有四处小缺口：新守卫和现有代码冲突、抽取工具函数时漏了两个依赖、新违例类型在差分工具里怎么归类没写、和形式化模型的对应关系没写。这些都只需要改设计卡的文字，不涉及代码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m29s · 测试耗时 26m9s · Token 3.76M（in 66 / out 33.1k / think 14.6k / cache 3.57M） · $2.62 · 35 轮
- **相关产出**：提交 `87aaa596` · [docs/tests/2026-11-30_s2_6_lower_design_acceptance.md](../../../tests/2026-11-30_s2_6_lower_design_acceptance.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)

#### 步骤 4：返工修改（第 1 轮）（2026-11-30 22:17:07 +09:00）

- **做了什么**：已完成 S2.6 结构设计卡的返工修订（v2，提交 b37e0764，共 782 行），逐条关闭了独立评审提出的 R1～R6 六项问题，并明确了 S2.6-3 起 jenny run CLI 与运行时一并默认开启 gcAuditMode: "normal"（零非 GC 税、支持 --gc-audit 覆盖）。返工任务日志与交接单返工汇总已提交（0aaceffb），纯文档零代码改动；提交态实测 docs_audit 失效链接 0 个、preflight 全部通过，等待验收线复审。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m4s · 测试耗时 0s · Token 284.6k（in 225.1k / out 59.5k / think 16.4k / cache 4.27M） · 2 轮
- **相关产出**：提交 `0aaceffb` · [docs/log/tasks/T-20261129-s2-6-lower-design.md](../../../log/tasks/T-20261129-s2-6-lower-design.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)

#### 步骤 5：主控预检与全量回归（2026-11-30 22:22:46 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-s2-6-lower-design。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m33s
- **相关产出**：提交 `b6a8bb44`

#### 步骤 6：独立返工复核（REWORK）（2026-11-30 22:25:17 +09:00）

- **做了什么**：这一轮实施方把上次提的六个问题大多改好了：借用参数不再被误报，导入守卫和现有代码不再冲突，漏掉的工具函数补齐了，差分工具里的归类也写清了。但我又查出同类缺口：运行时在销毁变量时，会先把还没销毁的变量从它的登记表里拿掉，而设计卡恰恰要在销毁钩子里做压力审计。这样审计会把正确的程序也报成错，最关键的那几个测试就分不出对错。这和上次“真值漏了途中值”是同一个根子，第二次出现了，建议让实施方改成一条统一规则（运行时从单一入口保证所有还持有引用的值都能被审计看到），而不是继续逐个窗口补，这个结构方案需要您点头。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m24s · 测试耗时 0s · Token 2.74M（in 28 / out 13.9k / think 4.7k / cache 2.67M） · $1.28 · 15 轮
- **相关产出**：提交 `247e83df` · [docs/tests/2026-11-30_s2_6_lower_design_acceptance_rework.md](../../../tests/2026-11-30_s2_6_lower_design_acceptance_rework.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)

#### 步骤 7：人工决策 Q1（选 A）（2026-11-30 22:44:23 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按建议处理。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261129-s2-6-lower-design/decisions/T-20261129-s2-6-lower-design_Q1.md](decisions/T-20261129-s2-6-lower-design_Q1.md)

#### 步骤 8：返工修改（第 2 轮）（2026-11-30 22:54:48 +09:00）

- **做了什么**：已按用户决策 Q1 选 A 完成 S2.6 结构设计卡第 2 轮返工（v3，提交 eea9f4cd，共 808 行）：不再逐个列举途中窗口，而是改写为结构性不变式 JRT-INV-1，由退出先析构再移出和统一析构入口自动登记所有在途与部分析构值，并新增 FC-17 防线把真值失配与降级缺陷彻底隔离。同时给先红矩阵第 ⑳ 格和 M6 变异补全了钩子安全点正例、如实标明了 S2.6-2b 对运行时析构路径的全量执行影响面，并修正了 R6 中关于借用形参单元的措辞勘误。返工日志与交接单汇总已提交（0f3af6cd），纯文档零代码改动，提交态实测 docs_audit 零失效链接、preflight 全部通过，待验收线复审。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m22s · 测试耗时 0s · Token 184.4k（in 132.2k / out 52.2k / think 23.7k / cache 4.05M） · 3 轮
- **相关产出**：提交 `0f3af6cd` · [docs/log/tasks/T-20261129-s2-6-lower-design.md](../../../log/tasks/T-20261129-s2-6-lower-design.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)

#### 步骤 9：主控预检与全量回归（2026-11-30 23:00:22 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261129-s2-6-lower-design。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m28s
- **相关产出**：提交 `52d5460c`

#### 步骤 10：独立返工复核（PASS_WITH_NOTES）（2026-11-30 23:02:12 +09:00）

- **做了什么**：设计卡这轮按您选的方案 A，把“审计时哪些值要算进去”从逐个列举窗口改成了一条统一规则：凡是还持有引用的值，都必须登记在运行时自己的五处账本之一；析构函数会自己登记正在析构的值，作用域退出也改成先析构、再移出。我把运行时里全部 25 处析构调用逐一对过，没有发现漏登记或重复登记；同时新增了一道保险：万一账本本身对不上，会报单独的错误，不会被误当成编译器降级的毛病。设计卡已验收，只有一处函数名标错的小笔误，留到起草实施单时顺手改。接下来需要您确认四单拆分方案，才能开始起草实施单。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m43s · 测试耗时 0s · Token 2.23M（in 18 / out 11.0k / think 2.9k / cache 2.17M） · $1.01 · 11 轮
- **相关产出**：提交 `5236a87b` · [docs/tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md](../../../tests/2026-11-30_s2_6_lower_design_acceptance_rework2.md) · [docs/handoff/T-20261129-s2-6-lower-design.md](../../../handoff/T-20261129-s2-6-lower-design.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261129-s2-6-lower-design · S2.6 结构设计卡：共用降级层 backend/lower/、jrt 审计模式与四项独立审计（纯文档）

- **结论**：独立验收与全量门禁全部通过（自动返工 2 次），分支 `orch/T-20261129-s2-6-lower-design` 已推送，待合入 develop。
- **总耗时拆解**：总 1h32m（Agent 49m9s + 测试 43m3s）
- **累计 Token 与费用**：agy 1.04M · claude 8.73M ($4.91)
- **详细文档**：[任务日志](../../../log/tasks/T-20261129-s2-6-lower-design.md) · [交接单](../../../handoff/T-20261129-s2-6-lower-design.md) · [详细流水](runs/T-20261129-s2-6-lower-design.md)
- **需你留意的任务事项（共 13 项）**：
  - next/03 §6.4 将白集合置 DEAD 写在清扫第 6 步，而 runtime/04 §3.2 写在清扫第 1 阶段与弱项失效同批，不影响 S2.6（不执行清扫），建议 S2.7 或 B3 开工前核对统一。
  - S2.6-1 将 verify/type_names.ts 下沉至 sema/type_names.ts 时须同步改 compiler/src/state_reset.ts，按 SOP §5 该单实施期 G4 须跑 regress --full --with-cli。
  - 按 next/03 §8.6 #1 将活跃 KA 隐式守卫（GcGuardV）显式纳入影子帧根槽与 jrt 独立真值遍历，避免别名覆写窗口内安全点漏根。
  - TEMP(T17) 在 S2.6 期间原样保留，待 S2.7 落地后备追踪与域结束第 2～7 步后退役。
  - next/03 §6.4（第 6 步）与 runtime/04 §3.2（第 1 阶段）关于清扫置 DEAD 时机的措辞差异不影响 S2.6，建议在 S2.7 或 B3 前核对统一。
  - S2.6-1 将 verify/type_names.ts 迁至 sema/type_names.ts 触及 state_reset.ts，按 SOP §5 实施期 G4 须跑 regress --full --with-cli，起草 S2.6-1 交接单时需注明。
  - S2.6-2b 单独合入时 RuntimeOptions.gcAuditMode 默认先设 off（单测与 E18 24 向量显式启用）以保既有回归全绿；S2.6-3 接通 gen.ts 与 corpus.ts/ref_exec.ts/fuzz.ts 的 GC_AUDIT_* auditDefects 硬失败分类的同时，将默认值（含 jenny run CLI）统一翻转为 normal。
  - TEMP(T17) 在 S2.6 原样保留不动，待 S2.7 退役；历史一次性脚本 compiler/tools/decl_split_manifest.ts 不在 S2.6-1 修改范围内。
  - S2.6-2b 包含 runtime/jrt.ts 析构路径语义层重构（exit/tend 先析构再移出、dropValue alreadyTracked + inFlightOwners + finally 移出标记、dropDetachedCells），触及 E18、E20～E24 全量执行路径与 fuzz，本单默认先设 gcAuditMode 为 off；S2.6-3 接通 gen.ts 与 corpus.ts/ref_exec.ts/fuzz.ts 的 GC_AUDIT_* auditDefects 硬失败分类的同时，将默认值（含 jenny run CLI）统一翻转为 normal。
  - S2.6 各实施单要等用户确认拆单方案（S2.6-1 → 2a ∥ 2b → 3）后再起草，本单验收通过不等于已批准拆单。
  - S2.6-2b 是 jrt 析构路径的语义重构（exit / tend 改为先析构再移出、dropValue 全分支的移出标记移到 finally），会影响 E18、E20～E24 与 fuzz，起草交接单时应要求 G4 跑全量回归和新种子 fuzz。
  - 设计卡机制 2 有一处标签笔误：:6177 实际是 consumeMatchHost，:3514-3515 是 discard，jrt.ts 里没有 dropVal 函数；不影响方案，起草 S2.6-2b 时更正。
  - next/03 §6.4 与 runtime/04 §3.2 对置 DEAD 时机的措辞差异仍待 S2.7 开工前核对。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单“验收线评审要点”要求报告名为 docs/tests/<日期>_s2_6_lower_design_review.md，编排提示词指定 docs/tests/2026-11-30_s2_6_lower_design_acceptance.md，两者不一致；按编排提示词命名，并在报告中注明。
<!-- ORCH:END:human_summary -->
