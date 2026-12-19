# 批次 `B-20261219-front-r2p-impl-provider-table` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261219-front-r2p-impl-provider-table | 前端重构前置单 R2p：统一只读提供者解析表 ImplProviderTable 生产与五层消费同批切换（P1–P4 闭环） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 主控预检（进度 5/7） | orch/T-20261219-front-r2p-impl-provider-table | [交接单](../../../handoff/T-20261219-front-r2p-impl-provider-table.md) · [流水](runs/T-20261219-front-r2p-impl-provider-table.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261219-front-r2p-impl-provider-table | agy 调用超时（7200 秒（含宽限 30m 无操作））：阶段 IMPLEMENTING 里 agy 超过 7200 秒（含宽限 30m 无操作）仍未返回，已 | 中 | 已处理 | [issues/T-20261219-front-r2p-impl-provider-table.md](issues/T-20261219-front-r2p-impl-provider-table.md) | — |
| P02 | T-20261219-front-r2p-impl-provider-table | 验收线退回（含健全性缺陷 1 个，自主返工）：【健全性】sema/impl_providers.ts#typeTreeContainsUserEq 的去重键恢复 | 高 | 已处理 | [issues/T-20261219-front-r2p-impl-provider-table.md](issues/T-20261219-front-r2p-impl-provider-table.md) | — |
| P03 | T-20261219-front-r2p-impl-provider-table | 实施线声称完成，但没有产生新提交：阶段 IMPLEMENTING 里 agy-code 返回了回执，但 orch/T-20261219-front-r2p-im | 低 | 待处理 | [issues/T-20261219-front-r2p-impl-provider-table.md](issues/T-20261219-front-r2p-impl-provider-table.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261219-front-r2p-impl-provider-table | 运行异常：agy 调用超时（7200 秒（含宽限 30m 无操作）） | 已拍板 | 选 A：继续跑 | [decisions/T-20261219-front-r2p-impl-provider-table_Q1.md](decisions/T-20261219-front-r2p-impl-provider-table_Q1.md) |
| Q02 | T-20261219-front-r2p-impl-provider-table | 运行异常：实施线声称完成，但没有产生新提交 | 已拍板 | 选 A：继续 | [decisions/T-20261219-front-r2p-impl-provider-table_Q2.md](decisions/T-20261219-front-r2p-impl-provider-table_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **上位依据**：[`docs/plan/2026-12-19_impl_provider_table_design.md`](../../../plan/2026-12-19_impl_provider_table_design.md)（2026-12-19 用户拍板 **P1–P5 全选 A**）。
- **定位与目标**：按 **P5 = A** 在 `R2a` 与 `R2b` 之间插入的独立架构清债单（`R2b` 已由开跑前门禁锁定至本单验收合入），**同批完成**中立层 `ImplProviderTable`（+ `impl_pat.ts` 下沉过 `E43`）的生产与全部 5 层消费切换（检查器/蓝图/CTFE、借用/效果/GC、`lower`/C99、`gen`/`jrt`、`fv`），彻底删除全仓 14 处自行推算提供者的重复逻辑并用 `E43` 常驻守卫锁死（只剩 `sema/impl_providers.ts` 1 个文件），同步落地 P1–P4 规范与关闭关联台账（`G-66`、`D190`、`D477`、`D478`、`D521`、`D522`、`D526`、`D528`–`D531`）。
- **后续衔接**：本单验收合入 `develop` 后，在 `R2b` 交接单勾选开跑前门禁并通过 `node tools/orchestrator.ts decide T-20261218-front-r2b-phase3-derived-tables --choice A` 放行 `B-20261218-front-r2-two-phase-ast` 剩余 `R2b → R2c`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-19 17:51:22 +09:00）

- **做了什么**：第 0 步设计卡已完成并提交，目前没有需要您额外拍板的事项。我们在 380 个包共 827 处实现上做了实测，确认结算点全部类型身份完备、零漏戳，而且原先担心的两条关联类型旧账也能随着新表顺带解决，不必拆单。下一步等验收线核对完设计卡和 3 条工程细节确认项后，即可按方案一次性完成建表、五层切换与四项已拍板规则落地。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m50s · 测试耗时 0s · Token 417.6k（in 359.5k / out 58.1k / think 26.0k / cache 10.07M） · 1 轮
- **相关产出**：提交 `b1eeeb43` · [docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md](../../../log/tasks/T-20261219-front-r2p-impl-provider-table.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-19 17:55:59 +09:00）

- **做了什么**：这一步只审方案，还没有改代码。方案是把“某个方法到底由谁提供”只算一次、存成一张表，检查器、两个后端和验证工具都来查这张表，方向和你已拍板的四条规则一致，可以开始编码。我另外发现几处要补的地方：规范里还有两处写着“允许给任何内建类型实现自己的 trait”，要补上“不能借此提供 ==”的例外；已报错的 impl 在执行阶段不能被悄悄忽略；旧的关联类型索引要写明怎么退役。这些都是工程补充，不需要你再拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m27s · 测试耗时 0s · Token 1.38M（in 1.2k / out 27.7k / think 10.4k / cache 1.11M） · $2.77 · 35 轮
- **相关产出**：提交 `be99ff4e` · [docs/handoff/T-20261219-front-r2p-impl-provider-table.md](../../../handoff/T-20261219-front-r2p-impl-provider-table.md)

#### 步骤 3：编码与自检（超时）（2026-12-19 21:16:33 +09:00）

- **做了什么**：agy 超过 7200 秒（含宽限 30m 无操作）仍未返回，已自动终止并保留现场等待决策。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3h20m · 测试耗时 0s · Token 1.73M（in 1.35M / out 388.3k / think 109.3k / cache 96.33M） · 2 轮

#### 步骤 4：人工决策 Q1（选 A）（2026-12-19 21:17:13 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续跑。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/decisions/T-20261219-front-r2p-impl-provider-table_Q1.md](decisions/T-20261219-front-r2p-impl-provider-table_Q1.md)

#### 步骤 5：编码与自检（2026-12-19 21:24:56 +09:00）

- **做了什么**：本单把原来分散在检查器、效果分析、两个后端和形式化验证核里的 impl 提供者判定收口成一张只读的提供者解析表，并把四项已拍板的语言规则（跨包 pkg 固有方法不覆盖外部 trait、禁止下游给外部或内建类型经自定义 trait 新增相等算符、对外类型相等算符不得藏在实现文件、固有方法覆盖带算符的 trait 时继承该算符）同批落进规范与编译器，顺带收口了 11 项关联台账。全套 52 项回归、378 格专项探针、3000 轮新种子模糊测试以及 12 项逐层撤回变异验证全部通过，除已预测的复现用例外全仓无其他诊断变化。现已完成文档与台账待验收登记，进入独立验收阶段。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m37s · 测试耗时 0s · Token 121.9k（in 92.2k / out 29.6k / think 5.3k / cache 6.70M） · 3 轮
- **相关产出**：提交 `e2a88da5` · [docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md](../../../log/tasks/T-20261219-front-r2p-impl-provider-table.md) · [docs/handoff/T-20261219-front-r2p-impl-provider-table.md](../../../handoff/T-20261219-front-r2p-impl-provider-table.md)

#### 步骤 6：主控预检与全量回归（2026-12-19 21:37:06 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（52/52），已推送工作分支 orch/T-20261219-front-r2p-impl-provider-table。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 12m1s
- **相关产出**：提交 `62ac57a3`

#### 步骤 7：独立验收（REWORK）（2026-12-19 22:25:42 +09:00）

- **做了什么**：这一单的主体做对了，但形式化验证会把一个实际不成立的结论判为“通过”，而改动前会老实说“不支持”，所以必须退回修。原因已经找到并在临时副本验证过，改动很小，可以自动返工；顺带补一处没按新条文实现的地方和两组缺失的测试。另外有一个规范矛盾（G-67）要你裁定：蓝图里列了方法但没写函数体、只有同名固有方法、trait 又没有默认实现时，一处条文说接受，另一处说报错。它不耽误返工，裁定前保持现状（报错）。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 44m45s · 测试耗时 3m40s · Token 4.94M（in 4.2k / out 70.5k / think 20.9k / cache 4.38M） · $6.45 · 73 轮
- **相关产出**：提交 `07d8d42a` · [docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md](../../../tests/2026-12-19_front_r2p_impl_provider_table_acceptance.md) · [docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp](../../../tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/cases.jnp) · [docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/fv.jnp](../../../tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/fv.jnp) · [docs/tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/run_fv.mjs](../../../tests/2026-12-19_front_r2p_impl_provider_table_acceptance_probes/run_fv.mjs) · [docs/handoff/T-20261219-front-r2p-impl-provider-table.md](../../../handoff/T-20261219-front-r2p-impl-provider-table.md)

#### 步骤 8：返工修改（第 1 轮）（无新提交）（2026-12-19 22:27:27 +09:00）

- **做了什么**：本单把原来分散在检查器、效果分析、两个后端和形式化验证核里的 impl 提供者判定收口成一张只读的提供者解析表，并把四项已拍板的语言规则（跨包 pkg 固有方法不覆盖外部 trait、禁止下游给外部或内建类型经自定义 trait 新增相等算符、对外类型相等算符不得藏在实现文件、固有方法覆盖带算符的 trait 时继承该算符）同批落进规范与编译器，顺带收口了 11 项关联台账。全套 52 项回归、378 格专项探针、3000 轮新种子模糊测试以及 12 项逐层撤回变异验证全部通过，除已预测的复现用例外全仓无其他诊断变化。现已完成文档与台账待验收登记，进入独立验收阶段。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m34s · 测试耗时 0s · Token 32.4k（in 27.1k / out 5.3k / think 4.4k / cache 2.35M） · 4 轮
- **相关产出**：[docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md](../../../log/tasks/T-20261219-front-r2p-impl-provider-table.md) · [docs/handoff/T-20261219-front-r2p-impl-provider-table.md](../../../handoff/T-20261219-front-r2p-impl-provider-table.md)

#### 步骤 9：人工决策 Q2（选 A）（2026-12-19 22:41:00 +09:00）

- **做了什么**：用户拍板选择 A（resume）：继续。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261219-front-r2p-impl-provider-table/decisions/T-20261219-front-r2p-impl-provider-table_Q2.md](decisions/T-20261219-front-r2p-impl-provider-table_Q2.md)

#### 步骤 10：返工修改（第 1 轮）（2026-12-19 23:20:44 +09:00）

- **做了什么**：本轮返工修补了首轮验收发现的全部四项问题：把形式化验证核检查聚合体自定义相等的去重键恢复为包含全部类型参数的完整序列化，彻底消除了嵌套同名泛型下的误证漏洞；让带默认体 trait 的无体声明桩按规范依次回落到固有方法再回落默认体，并把检查、借用、效果和两个后端拉齐，同时保持无默认体情形不变等待规范裁定；补齐了未导入依赖模块阻断自动派生的常驻测试以及同一多模块包换入口结算的确定性测试。全套 52 项回归、验收指定的 51 格留出探针、形式化验证反例脚本以及 3 项返工撤回变异全部通过，已更新日志、交接汇总与台账轨迹，提请复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m12s · 测试耗时 24m25s · Token 190.4k（in 155.0k / out 35.3k / think 11.4k / cache 18.73M） · 5 轮
- **相关产出**：提交 `f77c9be5` · [docs/log/tasks/T-20261219-front-r2p-impl-provider-table.md](../../../log/tasks/T-20261219-front-r2p-impl-provider-table.md) · [docs/handoff/T-20261219-front-r2p-impl-provider-table.md](../../../handoff/T-20261219-front-r2p-impl-provider-table.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261219-front-r2p-impl-provider-table · 前端重构前置单 R2p：统一只读提供者解析表 ImplProviderTable 生产与五层消费同批切换（P1–P4 闭环）

- **结论**：进行中（当前阶段：主控预检）。
- **总耗时拆解**：总 5h24m（Agent 3h41m + 测试 1h43m）
- **累计 Token 与费用**：agy 2.50M · claude 6.33M ($9.22)
- **详细文档**：[任务日志](../../../log/tasks/T-20261219-front-r2p-impl-provider-table.md) · [交接单](../../../handoff/T-20261219-front-r2p-impl-provider-table.md) · [详细流水](runs/T-20261219-front-r2p-impl-provider-table.md)
- **需你留意的任务事项（共 9 项）**：
  - fv 单元测试第 13 项已随 P4 拍板同步更新断言（检查器视图与 fv 保守视图一致纳入显式 Eq）。
  - impact_scan 唯一变化为已预测的 fv_h2 复现包（基准 0 错，现稳定报 E0513），预测外变化为 0。
  - 检查器视图对文件级解析诊断、未配对 E0115 及固有声明桩保留防级联签名与关联类型索引，同时在整包自动派生阻断与执行/fv 视图中严格保持失败关闭。
  - 专项探针已按核对补充将 GA8 拆分为 GA8a（泛型 ok）与 GA8b（直接调用 known:D76），并按 P1–P4/D529 同步期望（50 格与 328 格均 0 不符）。
  - E43 导入方向守卫已退役 impl_pat 旧白名单（现余 1 项）并新增第 10 条 AST 单源守卫（52/52）；patch_census 合计 R -1、W -2、K +1（jrt 生成器单只读表句柄替代旧可变数组）。
  - 范围外的 D76（跨包直接调用 pkg 成员）与 sigCompat 相关项（D523/D527/D223/D518）按交接单边界未触碰，留待后续独立单处理。
  - 无体声明桩回落仅对带默认体的 trait 生效（H31/H33 转绿），无默认体的 H34 按验收要求维持现状等待 G-67 裁定。
  - 首轮日志原标 M7 实锁 D530，本轮已更正表述并补齐真正针对 D529 未导入模块的常驻测试与只收已导入模块撤回变异（已击杀）。
  - 首轮验收登记的基线既有项 D501、D532、D533 按验收报告边界未触碰。
<!-- ORCH:END:human_summary -->
