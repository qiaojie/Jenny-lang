# 批次 `B-20261128-d301-tree-only-type-position` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-d301-tree-only-type-position | D301 收口：句柄载荷与 gc 对象的 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体类型位置补报 E0713 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261128-d301-tree-only-type-position | [交接单](../../../handoff/T-20261128-d301-tree-only-type-position.md) · [流水](runs/T-20261128-d301-tree-only-type-position.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — | — |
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

本批次是 `D301` 收口小单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-medium`**；带第 0 步。前置 `S2.4-1`、`S2.4-2` 已合入；可与 `S2.5` 并行。

#### 任务：`T-20261128-d301-tree-only-type-position` —— 落地你 2026-11-28 对 `D301` 的裁定

- **要解决什么问题？** 含 guard（`TreeOnly`）的类型不能放进句柄或 `gc` 对象。现在编译器只在 `new handle` / `new gc` 构造点拦，写在字段、形参、返回、局部、类型实参、别名里都不报；泛型实例化后却会报。两边口径相反。`ThreadLocal<handle S>` 写在具体结构体字段里也漏报 `E0713`。起草时在 `develop` 上实测了 16 种写法，确认现象属实。
- **打算怎么改？** 按裁定 A，`handle T` / `handle(own) T` / `gc T` 出现在任何类型位置都检查 `TreeOnly`，报 `E0335`，与泛型实例化后共用同一个判定入口；`ThreadLocal<T>` 具体位置补报 `E0713`。规范只改措辞：next/05 §5.3 括注、next/08 `E0335` 行。依赖旧口径的 4 条夹具（`E0106-N63`、`E0227-N35`～`N37`）改写，尽量保住原来要测的规则。
- **会有什么影响？** 只多报错、不放宽；受影响的语料以 `impact_scan` 实测为准。不碰运行时。
- **不做什么？** 其他非树宿主（`shared`、`@tls static`、通道）、擦除点规则、谓词定义本身。

#### 开跑前确认（已完成）

用户 2026-11-28 按推荐确认：**`gc(weak) T` 同判 `E0335`**（弱引用只能由 `gc G` 派生，而 `gc G` 本身造不出来）。

#### 开跑

推送后运行 `node tools/orchestrator.ts run B-20261128-d301-tree-only-type-position`。

#### 详细文档链接
- 交接单：[T-20261128-d301-tree-only-type-position.md](../../../handoff/T-20261128-d301-tree-only-type-position.md)
- 裁定单：[2026-11-28_d301_tree_only_host_ruling.md](../../../plan/2026-11-28_d301_tree_only_host_ruling.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-d301-tree-only-type-position · D301 收口：句柄载荷与 gc 对象的 TreeOnly 按类型位置统一报 E0335，ThreadLocal<T> 具体类型位置补报 E0713

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-d301-tree-only-type-position.md) · [交接单](../../../handoff/T-20261128-d301-tree-only-type-position.md) · [详细流水](runs/T-20261128-d301-tree-only-type-position.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
