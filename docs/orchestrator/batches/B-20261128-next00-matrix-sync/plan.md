# 批次 `B-20261128-next00-matrix-sync` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-next00-matrix-sync | next/00 §1.7.1 构造器组合矩阵规范回填（D126 ①、G-45），同步 Predicates.lean 清零 FM01（formal_lags 10 → 0） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261128-next00-matrix-sync | [交接单](../../../handoff/T-20261128-next00-matrix-sync.md) · [流水](runs/T-20261128-next00-matrix-sync.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-next00-matrix-sync | 【流程摩擦·agy-code·编码与自检】tools/formal_check.ts sync 子命令未支持 --mode lean 参数，在仅装 Lean 未 | 低 | 已处理 | [issues/T-20261128-next00-matrix-sync.md](issues/T-20261128-next00-matrix-sync.md) | — |
| P02 | T-20261128-next00-matrix-sync | 验收线退回：改写 next/08 E0327 判定：E0305 例外只限无约束泛型别名在 arena T / arena(mut) T 对象位代入视图或含视图字 | 低 | 已处理 | [issues/T-20261128-next00-matrix-sync.md](issues/T-20261128-next00-matrix-sync.md) | — |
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

本批次是 Wave 2 出口前置的**规范与形式化同步**，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；不带第 0 步，实施 60 分钟、验收 45 分钟。可与 `S2.4-1` 并行。

#### 任务：`T-20261128-next00-matrix-sync` —— 把两条早已拍板的矩阵口径写回 next/00，顺手清掉形式化的 10 条滞后豁免

- **要解决什么问题？** next/00 §1.7.1 构造器组合矩阵有两处措辞落后于裁定：① `handle` / `borrow` 套 `dyn` / `fn` 你 2026-11-17 定为 `E0203`（`D126` ①），矩阵还写 `E0304`；② `arena` 套含视图的结构体你今天定为 `E0327`（`G-45`），矩阵还写 `E0203`。编译器两处都已经按裁定报码，只是规范没跟上；形式化模型为了守规范原文，只好挂了 10 条“形式化滞后”豁免（`FM01`）。这 10 条不清零，Wave 2 不能出口。
- **打算怎么改？** 改 next/00 矩阵和 next/08 两处措辞；`Predicates.lean` 对应 10 格改成 `E0203`、重新导出向量；删掉 10 条豁免；缺的语料补齐。
- **会有什么影响？** 编译器零改动，全仓诊断零变化（`impact_scan` 两遍都应为零）；`formal_lags` 从 10 变 0。
- **不做什么？** 不碰 vNext 各行的漏检（`D126` ②）和 `gc` 相关规范（`S2.4-1` 在改）。

#### 开跑前需要你确认

无，口径都已拍板。注意执行机要有 Lean 工具链（`elan` `v4.35.0`）。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-next00-matrix-sync`。

#### 详细文档链接
- 交接单：[T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)
- 台账：[`D126`](../../../ledger/compiler.md#d126)、[`G-45`](../../../ledger/spec_gap_ledger.md)、[`FM01`](../../../ledger/formal.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-11-28 16:37:49 +09:00）

- **做了什么**：已按拍板结论补齐构造器组合矩阵规范和诊断说明，把句柄与守卫套 dyn/fn 统一写明源码期按视图报 E0203，把 arena 下含视图字段的具体值类型统一写明报 E0327。形式化模型已同步修改并重新导出向量，原有 10 条形式化滞后豁免全部清零，全部 191 条定理声明未改且零警告通过。同时补齐了 14 条对应反例语料并更新了三处台账，导出副本全量回归、两遍影响面扫查、两刀撤回变异和提交前检查全部通过，编译器本身零逻辑改动，现可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 22m44s · 测试耗时 0s · Token 375.4k（in 316.9k / out 58.5k / think 21.0k / cache 7.51M） · 1 轮
- **相关产出**：提交 `e39f192c` · [docs/log/tasks/T-20261128-next00-matrix-sync.md](../../../log/tasks/T-20261128-next00-matrix-sync.md) · [docs/handoff/T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)

#### 步骤 2：主控预检与全量回归（2026-11-28 16:41:29 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-next00-matrix-sync。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m37s
- **相关产出**：提交 `5e84f2f7`

#### 步骤 3：独立验收（MINOR_FIX）（2026-11-28 16:54:24 +09:00）

- **做了什么**：这单把语法规范里的构造器组合矩阵改得和编译器一致（handle/borrow 套 dyn 或 fn 改报 E0203，arena 套含视图的类型报 E0327），形式化模型也已同步，原来 10 条"形式化滞后"豁免已全部清掉，这部分查下来都没问题。问题在诊断码注册表 next/08 的 E0327 说明：实施方把用户只对"arena T 经泛型别名代入含视图类型报 E0305"所做的裁定写成了通用规则，结果像 AS<str> 这种"arena 切片元素经泛型别名代入"的写法，按新文字该报 E0305，可另一卷规范和编译器实际都报 E0327，等于新造出一处跨卷矛盾。编译器不用改，只要把这句话限定到对象位，再补两条语料锁住边界，属于小修，退回实施线即可。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m59s · 测试耗时 6m53s · Token 3.83M（in 84 / out 31.4k / think 10.1k / cache 3.67M） · $2.41 · 43 轮
- **相关产出**：提交 `e707d638` · [docs/tests/2026-11-28_next00_matrix_sync_acceptance.md](../../../tests/2026-11-28_next00_matrix_sync_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l01_struct_field_handle_dyn.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l01_struct_field_handle_dyn.jn)（共 29 个探针文件） · [docs/handoff/T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)

#### 步骤 4：返工修改（第 1 轮）（2026-11-28 17:01:44 +09:00）

- **做了什么**：已按验收意见把 E0327 的文字口径收紧到位：明确报 E0305 的例外只适用于无约束泛型别名在 arena 对象位代入视图或含视图字段的类型，而 arena 切片元素位代入同类类型仍报 E0327，去掉了之前多加的“非视图”限定，与规范和编译器现行行为完全对齐。同时补了两份单文件反例语料锁住切片元素位的现行报错，并把任务日志里未填实测的那一行改成了真实检查结论。导出副本全量回归、清单覆盖检查、形式化验证和提交前检查均已全部通过，现可复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m16s · 测试耗时 0s · Token 368.9k（in 354.1k / out 14.7k / think 4.1k / cache 2.53M） · 2 轮
- **相关产出**：提交 `4c79b9ad` · [docs/log/tasks/T-20261128-next00-matrix-sync.md](../../../log/tasks/T-20261128-next00-matrix-sync.md) · [docs/handoff/T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)

#### 步骤 5：主控预检与全量回归（2026-11-28 17:05:45 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-next00-matrix-sync。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m56s
- **相关产出**：提交 `cb5ed3de`

#### 步骤 6：独立返工复核（PASS）（2026-11-28 17:16:31 +09:00）

- **做了什么**：上一轮退回的问题是诊断码注册表里一句话写得太宽，把只针对"arena T 经泛型别名代入含视图类型"的裁定推广到了 arena 切片。这一轮实施方把这句话收窄到对象位，又补了两条测试用例锁住切片那一侧。我加测了本地和跨模块两组新探针，又故意把编译器改坏试了一刀，新测试都能抓到。规范、形式化模型、编译器三方现在一致，形式化滞后豁免已清零，可以合入；D126 只关了第 ① 部分，第 ② 部分（vNext 各行漏检）仍留给后续切片。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m9s · 测试耗时 8m32s · Token 1.63M（in 20 / out 10.6k / think 1.2k / cache 1.58M） · $0.87 · 11 轮
- **相关产出**：提交 `cf8245b0` · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l13_generic_alias_obj_vs_elem.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/l13_generic_alias_obj_vs_elem.jn)（共 5 个探针文件） · [docs/tests/2026-11-28_next00_matrix_sync_acceptance_rework.md](../../../tests/2026-11-28_next00_matrix_sync_acceptance_rework.md) · [docs/handoff/T-20261128-next00-matrix-sync.md](../../../handoff/T-20261128-next00-matrix-sync.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-next00-matrix-sync · next/00 §1.7.1 构造器组合矩阵规范回填（D126 ①、G-45），同步 Predicates.lean 清零 FM01（formal_lags 10 → 0）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h1m（Agent 38m8s + 测试 22m58s）
- **累计 Token 与费用**：agy 744.3k · claude 5.46M ($3.28)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-next00-matrix-sync.md) · [交接单](../../../handoff/T-20261128-next00-matrix-sync.md) · [详细流水](runs/T-20261128-next00-matrix-sync.md)
- **需你留意的任务事项（共 6 项）**：
  - 核对 next/00 §1.7.1 的 arena(mut) 行与 next/04 §6.2/§6.5/§6.6 一致性时，顺手在 arena(mut) 视图列补齐其余含视图具体值报 E0327（G-45），并在 T? 列补注 arena(mut)? T / arena(mut)? []T 报 E0331。
  - docs_audit 核验核心文档 168 文件失效链接为 0，另提示基线既有 MEMORY.md §1 达 8.0 KB 上限（本单未改动 MEMORY.md，留归后续归档清理）。
  - 返工轮收紧 next/08 E0327 的 E0305 例外至 arena T / arena(mut) T 对象位，明确 arena []T / arena(mut) []T 元素位代入（AS<str>、AS<ViewS>）仍报 E0327 并去掉“非视图”限定，新增 E0327-N7/N8 语料锁定现行行为（E16 2579 条 run 2550/2550），并同步台账 G-45 与日志实测。
  - D126 只关闭了 ①；② vNext 各行漏检（gc(weak)/shared/raw 等 20 条 compiler_lags）仍开放，按交接单留给 S2.4-1 及后续切片，总览状态保持“部分关闭”。
  - E42 formal_lags 已清零，满足验收 SOP §7 第 6 条 Wave 2 出口要求。
  - 泛型别名实例化 H<dyn P> 时编译器在 E0305 之外还并报 E0335（next/05 §5.3 TreeOnly），基线行为相同，本单不改实例化期，仅告知。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·agy-code·编码与自检】tools/formal_check.ts sync 子命令未支持 --mode lean 参数，在仅装 Lean 未装 TLC 的执行机上写出 formal/vectors/f1_predicates.json（137937 字节）后会继续跑 formal/tla/export_traces.ts 并因缺 TLC 退出码 1；本单通过先用 sync 导出 Lean 向量再跑 formal_check.ts check --mode lean（X5 逐字节核验一致）绕过完成。
<!-- ORCH:END:human_summary -->
