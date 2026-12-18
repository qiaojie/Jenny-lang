# 批次 `B-20261218-red-majors-d512-d516` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-d512-jrt-rpat-slice-dyn | D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底 | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 3/5） | orch/T-20261218-d512-jrt-rpat-slice-dyn | [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md) |
| T-20261218-d516-trait-contract-const-shadow | D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量 | T-20261218-d512-jrt-rpat-slice-dyn | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/5） | orch/T-20261218-d516-trait-contract-const-shadow | [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [流水](runs/T-20261218-d516-trait-contract-const-shadow.md) |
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

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：清理全仓仅剩的 2 条与前端重构正交的 🔴 Major 基线缺陷（另 1 条 🔴 Major `D493` 已排入 `R2c` 彻底关闭），实现全仓 🔴 Major 缺陷清零目标的前置清扫：
  1. **`D512`**（`T-20261218-d512-jrt-rpat-slice-dyn`）：修复 `jrt` 运行期 `matchRPat` 与 `backend/js/gen.ts#rpatCode` 不区分只读/可变切片、将 `dyn` 等目标发射为无条件 `any` 的静默错派问题，并穷尽审计剩余 `any` 兜底；
  2. **`D516`**（`T-20261218-d516-trait-contract-const-shadow`）：修复 `backend/js/gen.ts` 与 `backend/c99/emit_expr.ts` 对带 `declKey` 的 `IdentExpr` 先按裸名查局部/常量形参导致 Trait 契约引用的模块常量被 `impl` 同名形参劫持的健全性问题。
- **并行说明**：本批仅触碰 `compiler/runtime/jrt.ts`、`compiler/src/backend/js/gen.ts`、`compiler/src/backend/c99/emit_expr.ts` 及单测/台账，与 `B-20261218-front-r2-two-phase-ast` 的 `R2a`/`R2b` 物理零文件冲突；建议在 `R2a`/`R2b` 期间先完成本批合入（避免与 `R2c` 同碰 `backend/js/gen.ts`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261218-d512-jrt-rpat-slice-dyn · D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底

#### 步骤 1：编码与自检（2026-12-18 12:47:18 +09:00）

- **做了什么**：本单把参考执行器在运行期匹配 impl 目标时的几处粗糙兜底一次连根拔掉了：现在只读切片和可变切片严格区分，dyn 目标按可变性、跨模块唯一身份和泛型实参精准比对，不再出现两个互不重叠的 impl 并存时总是错调到前面那个的问题。顺着把剩余兜底全部清查了一遍，还一并补齐了结果类型和带修饰符的引用构造器（如主柄、可变 arena、弱托管引用）的精确区分，并彻底删掉了静默通配分支，遇到未知形态直接失败关闭。主控全量回归 52 项、原 141 格探针（含全部复现用例）、新加的 10 组正逆序双端单测、3000 次新种子模糊测试以及 5 刀撤回变异全部一次通过，已可交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m43s · 测试耗时 11m2s · Token 434.1k（in 346.5k / out 87.6k / think 33.3k / cache 13.02M） · 1 轮
- **相关产出**：提交 `db338a43` · [docs/log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md](../../../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md) · [docs/handoff/T-20261218-d512-jrt-rpat-slice-dyn.md](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md)

#### 步骤 2：主控预检（复用上一轮回归结果）（2026-12-18 12:47:28 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 0ea5a929 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261218-d512-jrt-rpat-slice-dyn。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6s
- **相关产出**：提交 `7af5713a`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261218-d512-jrt-rpat-slice-dyn · D512：jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并审计剩余 any 兜底

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 29m50s（Agent 18m43s + 测试 11m7s）
- **累计 Token 与费用**：agy 434.1k
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d512-jrt-rpat-slice-dyn.md) · [交接单](../../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md) · [详细流水](runs/T-20261218-d512-jrt-rpat-slice-dyn.md)
- **需你留意的任务事项（共 1 项）**：
  - 穷尽审计 rpatCode/ImplPat/dictCode 剩余 any/oth 兜底时，顺手根治了三处同源缺口并补入双端常驻测试：TypeRef 修饰参数丢弃（handle(own)/arena(mut)/gc(weak)/borrow(mut)）、TypeResult 落入 any 且错误联合退化为 AnyError 以及匹配器漏比错误域、TypeDyn 泛型实参与 heap/gc mut dyn 在双端类型键中的区分补齐（既有只读 heap_dyn/gc_dyn 键保持零变化）。

#### T-20261218-d516-trait-contract-const-shadow · D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值，杜绝同名形参劫持模块常量

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-d516-trait-contract-const-shadow.md) · [交接单](../../../handoff/T-20261218-d516-trait-contract-const-shadow.md) · [详细流水](runs/T-20261218-d516-trait-contract-const-shadow.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
