# 批次 `B-20261126-p26-field-visibility` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261117-p26-field-visibility | P-26 结构体字段可见性落地：E0519 七类站点、变体载荷 VariantField、配对 struct 一致性与 .jni 无修饰符顶层声明检查（关 D61、D77） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 8/8） | orch/T-20261117-p26-field-visibility | [交接单](../../../handoff/T-20261117-p26-field-visibility.md) · [流水](runs/T-20261117-p26-field-visibility.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261117-p26-field-visibility | 【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 要求从本批次 docs/orchestrator/batches/B-2026112 | 低 | 已处理 | [issues/T-20261117-p26-field-visibility.md](issues/T-20261117-p26-field-visibility.md) | — |
| P02 | T-20261117-p26-field-visibility | 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D285、D286；验收线可直 | 低 | 已处理 | [issues/T-20261117-p26-field-visibility.md](issues/T-20261117-p26-field-visibility.md) | — |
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

本批次是 [`S2` 收官总计划](../../../plan/archive/s2_closure_execution_plan.md) Wave 1 的 **`P-26` 结构体字段可见性**，一单。提案 [P-26](../../../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md) 已于 2026-11-12 拍板（12 项全部按建议），交接单 2026-11-17 写好，本次按 2026-11-26 的基线重新核对，核对结果追加在交接单末尾。按你 2026-11-26 的安排，本批与 `S2.3-3` 后半段并行。实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施时限 120 分钟、验收 60 分钟。

#### 任务：`T-20261117-p26-field-visibility` —— 给结构体字段加上可见性

- **要解决什么问题？** 今天别的模块能随便读、写、构造另一个模块结构体里的任何字段，规范里也没有字段可见性的条文（台账 `D61`）。例如 `import std.net` 之后可以直接读 `s.fd`、写 `net.TcpStream { fd: 1 }`。
- **打算怎么改？**
  - 字段和函数一样分三档：不写修饰符是模块内私有，`pkg` 包内可见，`pub` 公开；跨模块碰不该看见的字段报新码 `E0519_FIELD_NOT_VISIBLE`。
  - 覆盖七类写法：读字段、写字段、字面量构造、模式解构、调用函数类型字段、类型集约束上的字段、`delegate`。
  - 构造时：看不见的字段如果都有默认值，可以省略不写；有看不见且没默认值的字段，别的模块就不能用字面量构造它（得走构造函数）。
  - 模式解构时：看不见的字段可以不写（照样算穷尽），点名才报错。
  - `impl` 块不带特权：同包另一个模块给它写 `impl`，照样只能碰 `pkg` / `pub` 字段。
  - 枚举 / 错误变体的载荷字段随变体公开，不许写 `pub` / `pkg`（文法拆出新产生式 `VariantField`，产生式 141 → 142）。
  - `.jni` 蓝图照常列出全部字段（私有字段也列），只表示布局，不表示能访问。
- **会有什么影响？** 提案 `42a920b` 时实测：全仓只有语料 `E0513-P1` 一处要给字段补 `pub`；`library/`、`benchmarks/` 零影响。第 0 步按今天的基线重测。
- **第 0 步重点：** 按今天的代码结构（检查器已拆成 `decl_check/` 多个文件）重新定位各站点；做“站点 × 访问路径（本地 / 成员导入 / 模块限定 / 同包异模块 / 跨包 / 配对 `.jni`）× 宿主形态（直接值 / `heap` / `borrow` guard / `@safe` 下的 `arena` / 可空链 / 别名 / 泛型）”的正交扫描；规则只在一处定义（`resolve/module_paths.ts` 的可见性查询），各站点调用。
- **不做什么？** 方法 / 关联函数的可见性（`D76`）另案；`invariant` 全公开字段警告不做；不改 `library/`、`benchmarks/`、`jrt`。

#### 开跑前确认（核对时发现的两处基线变化；2026-11-26 你已按建议拍板，记录在交接单末尾“用户已定”）

1. **配对 `.jni` / `.jn` 的 `struct` 不一致报什么码。** 提案第 12 项（2026-11-12）写的是复用 `E0317`。但 2026-11-18～19 你对配对一致性又做过一轮裁定（台账 `D194`～`D199`、`D211`），现行 surface/02 §1 已经把“`.jn` 重述的 `struct` 字段与 `.jni` 不一致”定为 **`E0114`**、“`.jn` 里多出未声明的 `pub struct`”定为 **`E0115`**，合并也已改成以 `.jni` 为准，编译器都已实现；字段可见性两边都写了但不同，今天也报 `E0114`，`.jn` 不写修饰符则沿用 `.jni`（和函数、类型的可见性规则一样）。
   - **建议：以现行 surface/02 §1 为准**（`E0114` / `E0115`，`.jn` 可省略字段修饰符沿用 `.jni`，两边都写须一致），不再改用 `E0317`。本单只补现行比较里可能还缺的成分（字段默认值、`invariant`，第 0 步核对）。这样 `D77` 的 ②③ 实际已经完成，本单只剩 ①。
2. **`D77` ①：`.jni` 里写无修饰符声明今天完全不报。** surface/02 §1 写的是“无修饰符的 `fn` / `struct` / `enum` 在 `.jni` 严禁出现”，实测 `fn`、`struct`、`enum` 写进 `.jni` 都零诊断，不只是 `struct`。
   - **建议：按条文对全部顶层声明统一检查**（不只 `struct`，免得按语法形状特判），`library/builtin/` 的 `@builtin` 内建蓝图豁免（那里有 19 处内部用的无修饰符 `struct` / `trait` / `enum`）；新登记一个码，第 0 步按注册表取下一个空号（`E0116` / `E0117` 已被 P-29 预定）。全仓其余 `.jni` 只有 P-26 自己的 2 个探针件会命中。

#### 和 `S2.3-3` 并行要注意

两单改的地方基本不重叠（本单是字段访问、模式、配对合并与文法；`S2.3-3` 是 Arena 矩阵、`fuzz` 和语料），可能都要改回测清单 `regression_catalog.md`，后合入的一方手工合并。本单之后接 `P-29`（与本单串行，都改 next/00 附录 A 和 next/08）和内建尺寸 / 下标统一故障单。

#### 开跑

两项已确认并追加进交接单。推送本批派单提交后运行 `node tools/orchestrator.ts run B-20261126-p26-field-visibility`。这个批次会用新的“验收线自己提交”流程（编排器新起一个后台进程会加载新代码），是第一张走新流程的单，验收阶段留意一下编排器日志。

#### 详细文档链接
- 交接单：[T-20261117-p26-field-visibility.md](../../../handoff/T-20261117-p26-field-visibility.md)（末尾“派发前基线核对”一节是本次核对结果）
- 提案：[P-26](../../../design/archive/v0.2-working-specs/proposals/struct_field_visibility_proposal.md)（附录 C 拍板结论、C.2 执行约束、附录 E.3 防坑）
- 台账：[`D61`](../../../ledger/compiler.md#d61)、[`D77`](../../../ledger/compiler.md#d77)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-26 18:46:28 +09:00）

- **做了什么**：完成了 P-26 结构体字段可见性的第 0 步设计卡、干净探针集和全仓影响面实测。在导出副本上跑通了包含七类字段访问站点、变体载荷禁写修饰符、配对结构体补齐校验和蓝图无修饰符顶层项检查的最小原型，对全仓 5184 个源码文件实测后确认标准库、内建库和基准套件零回归，新增报错全部落在已知的历史探针目录和待补 pub 的单个孤儿规则用例里。过程中顺带查出三处同源小漏点（heap 别名左值赋值、蓝图私有字段被实现私自标 pub、impl 里用 Self 参数读私有字段），均符合连带修复门槛并纳入设计卡，无待拍板事项，可直接进入核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 23m32s · 测试耗时 0s · Token 641.6k（in 517.6k / out 124.0k / think 48.7k / cache 12.89M） · 1 轮
- **相关产出**：提交 `da125cb2` · [docs/log/tasks/T-20261117-p26-field-visibility.md](../../../log/tasks/T-20261117-p26-field-visibility.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-26 18:52:31 +09:00）

- **做了什么**：这一步只看实施方的施工方案，没有改代码。方案把“结构体字段默认只在本模块可见”落到读、写、构造、模式解构、函数字段调用、泛型类型集、delegate 这七个入口，七处都调用同一个判定函数，没有另起一套平行的表。您批前定的两项（配对 struct 沿用 E0114，`.jni` 里无修饰符的顶层声明报新码 E0118、内建豁免）都照做了。预测的影响面只落在旧的探针目录和一个需要补 `pub` 的旧用例上，`library/` 和 `benchmarks/` 都是 0。我抽查了几项：E0118 确实没人占用，`@builtin` 豁免也没法被用户代码借用。所以判通过，另附 8 条测试和核对上的补充，主要是让“合并退回以 `.jn` 为准”和 delegate 这两刀撤回变异真能测红，再把几处取值口径写清楚。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m58s · 测试耗时 0s · Token 3.49M（in 62 / out 31.0k / think 22.8k / cache 3.30M） · $2.50 · 34 轮
- **相关产出**：提交 `7694ee33` · [docs/handoff/T-20261117-p26-field-visibility.md](../../../handoff/T-20261117-p26-field-visibility.md)

#### 步骤 3：编码与自检（2026-11-26 19:32:22 +09:00）

- **做了什么**：已完成 P-26 结构体字段可见性的全部规范、文法、诊断、编译器实现与测试落地，并同步关闭了配对结构体一致性（E0114 补齐字段可见性、默认值与 invariant）及蓝图私有顶层声明检查（E0118）。在提交态导出副本上全量回归 41/41 通过，两个新种子各 3000 轮模糊测试零健全性缺陷，默认与 vNext 两遍全仓影响面扫描均零意外变化，11 项撤回变异全部精准变红，且预检 8/8 通过。方法可见性（D76）与全公开字段 invariant 警告按原拍板未并入，本单已自检通过，可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 39m49s · 测试耗时 0s · Token 702.2k（in 553.3k / out 148.9k / think 31.4k / cache 16.66M） · 2 轮
- **相关产出**：提交 `6722e47d` · [docs/log/tasks/T-20261117-p26-field-visibility.md](../../../log/tasks/T-20261117-p26-field-visibility.md) · [docs/handoff/T-20261117-p26-field-visibility.md](../../../handoff/T-20261117-p26-field-visibility.md)

#### 步骤 4：主控预检与全量回归（2026-11-26 19:38:23 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（41/41），已推送工作分支 orch/T-20261117-p26-field-visibility。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m57s
- **相关产出**：提交 `36c8bff4`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-11-26 20:04:11 +09:00）

- **做了什么**：这一单给结构体字段加上了可见性：不写修饰符的字段只在本模块可见，pkg 字段只在同包可见。读、写、构造、解构、函数字段调用、类型集投影、委托这七类位置跨模块访问不可见字段时，都会报 E0519。另外，.jni 蓝图里不写修饰符的顶层声明报 E0118，枚举和错误变体的载荷字段写 pub/pkg 报 E0105。我另写了 50 个实施方没见过的探针，覆盖别名、重导出、跨包、泛型、嵌套路径、跨模块 impl、配对文件等写法，全部按预期报错或放行；同样的反例在改动前的基线上全部漏报，说明这次确实把漏洞堵上了，也没有误伤原来能过的写法。验收中顺带发现一个改动前就有的小问题：impl 里把参数写成 other: Self 再读字段，会报“类型推不出”。它只会多拒，不会放错，已登记为 D284 留后续处理，不影响本单通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m58s · 测试耗时 6m43s · Token 8.92M（in 124 / out 53.1k / think 18.7k / cache 8.67M） · $4.40 · 65 轮
- **相关产出**：提交 `041626a4` · [docs/tests/2026-11-26_p26_field_visibility_acceptance.md](../../../tests/2026-11-26_p26_field_visibility_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-26_p26_field_visibility_probes/run_probes.mjs](../../../design/archive/v0.2-acceptance-probes/2026-11-26_p26_field_visibility_probes/run_probes.mjs) · [docs/handoff/T-20261117-p26-field-visibility.md](../../../handoff/T-20261117-p26-field-visibility.md)

#### 步骤 6：合入前预演合并门禁（2026-11-26 20:15:02 +09:00）

- **做了什么**：在 orch/T-20261117-p26-field-visibility 与最新 origin/develop 预演合并副本上跑通 regress --full --with-cli（41/41），已推送终态分支。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 10m46s
- **相关产出**：提交 `6a2dd35f`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261117-p26-field-visibility · P-26 结构体字段可见性落地：E0519 七类站点、变体载荷 VariantField、配对 struct 一致性与 .jni 无修饰符顶层声明检查（关 D61、D77）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h51m（Agent 1h28m + 测试 23m26s）
- **累计 Token 与费用**：agy 1.34M · claude 12.41M ($6.90)
- **详细文档**：[任务日志](../../../log/tasks/T-20261117-p26-field-visibility.md) · [交接单](../../../handoff/T-20261117-p26-field-visibility.md) · [详细流水](runs/T-20261117-p26-field-visibility.md)
- **需你留意的任务事项（共 11 项）**：
  - 按 SOP §4.3 同批根本修复三项同源小问题：AssignStmt 中 heap 类型别名展开、blueprint_signature 漏检 .jni 私有字段被 .jn 单方面加 pub/pkg、impl 内显式 Self 读取展开 selfImpl。
  - 依 FV-3 先存在后可见原则，在 StructDecl 与 ImplDecl 的 delegate 子句上补充了目标字段 E0339 存在性检查，--allow-vnext 全仓 impact_scan 实测命中 0 处。
  - 在 resolve/module_paths.ts 新增 canSeeInModule 专供字段可见性，保留原 ModulePaths.canSee 顶层成员导出判定式逐字不变，避免无清单模式空串/null 边界发生语义漂移。
  - 只读历史目录 docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/ 在默认与 --allow-vnext 双遍 impact_scan 下均精确产出 8 条新增拒绝与 10 条其他诊断变化（全在 impact-predict 内），library/、benchmarks/ 与其余语料均零意外变化。
  - library/builtin/ 中带 @builtin 豁免 E0118 的无修饰符顶层声明全仓实测为 18 处（交接单背景原写 19 处），library/ 零新增诊断；jrt 暂不支持结构体模式与函数字段直接方法式调用，对应正例 E0519-P4/P6 已按规范标 skip/driver 且 E23 差分零类型缺陷。
  - 新登记台账 D284：impl 内 other: Self 形参读字段报 E0348（换写 other: S 即通过）。merge-base 基线同样存在，属失败关闭的能力缺口，不计入本单健全性缺陷。
  - 实施方连带修复的 checkFieldAccess Self 宿主可见性分支没有语料锁定，撤掉后只有留出探针 H35 变红。受 D284 影响，这种写法撤与不撤都被拒，只是报码在 E0519 和 E0348 之间变化；建议修 D284 时同批补反例。
  - E0118 的 @builtin 豁免分支在用户代码里不可达（用户写 @builtin 先报 E0112），撤回变异只能由 impact_scan 在 library/builtin 上发现，属覆盖面提醒。
  - .jni 契约里的字段引用只在以该 .jni 为入口时检查，以配对 .jn 或下游模块为入口时不查。这与基线对不存在字段（E0339）的口径相同，属按文件入口检查的既有设计，回归逐文件检查可覆盖。
  - impact_scan 新增拒绝全部落在只读历史探针目录 docs/design/archive/v0.2-acceptance-probes/2026-11-11_d61_field_visibility_probes/，library/ 和 benchmarks/ 都是 0。
  - regression_catalog.md 可能与并行的 S2.3-3 冲突，后合入的一方需手工合并（派发前已知）。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261126-p26-field-visibility/fuzz_seeds.json 取未用种子并规划追加，但该文件在 STEP0_IMPL 阶段尚未由编排器预创建（延迟到首次 allocateFuzzSeed 时建表）；已按 tools/orchestrator/store.ts 的 batchSeedRange 计算确定性号段 [941491000, 941492000) 并在设计卡规划实施期新建/追加登记 941491000 与 941491001，未触碰全局 fuzz_seeds.json。
  - 【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D285、D286；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号
<!-- ORCH:END:human_summary -->
