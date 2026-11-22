# 批次 `B-20261122-s2-wave1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存（可由 git 重建）。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261122-s2-3-0-arena-spec | S2.3-0 Arena 规范前置：P-07 §3.3/§3.4 与 P-21 乙并入规范卷（不放开门禁） | — | agy-code → claude-acceptance | 待派发 | 待启动 | orch/T-20261122-s2-3-0-arena-spec | [交接单](../../../handoff/T-20261122-s2-3-0-arena-spec.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以台账（`docs/ledger/`，编译器见 `docs/ledger/compiler.md`）为准；详情见 `issues/`。

（暂无）
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 `decisions/`。

（暂无）
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 [`S2` 收官总计划](../../../plan/s2_closure_execution_plan.md) 的 **Wave 1**（`S2.3` Arena + `P-26` + `P-29`）。目前先放第 1 单 `S2.3-0`；`S2.3-1` 起的后续单在第 1 单完成、并且你对 `ArenaStorable` 的泛型检查方式做出裁定后再加进来。实施模型 **`gemini-4-neon-high`**，独立验收模型 **`opus-high`**，含**第 0 步先审方案再写**；改动面较大，实施时限 60 分钟、验收 45 分钟。

#### 任务 1：`T-20261122-s2-3-0-arena-spec` —— 先把 Arena 的规则写进规范，再动编译器

- **要解决什么问题？**
  - `S2.3` 要正式放开 Arena。相关规则散在几份已拍板的提案里：P-07 §3.3（可写切片、防止经别名改写对象的运行期检查、只读视图前提等，经过五轮评审，S1～S5 都已确认）、§3.4（`@safe` 可以只标在一条语句上）、P-21 乙（全局 Arena 表的结构）。这些还没有写进规范卷，编译器后面的单子就没有统一依据。
- **打算怎么改？**
  1. **先审方案（第 0 步）：** 把各提案要改的规范位置合成一张清单，核对现行规范的节号行号；列出要新登记的诊断码、属性和内建条目（目前内建蓝图里还没有任何 Arena 条目）；把要写进规范的示例代码逐个拿现行编译器解析一遍，解析不了的说明要补哪里。如果改动量超出一单，提出拆单方案请你定。
  2. **按“真值源 → 生成 → 规范卷 → 语料”的顺序改：** 诊断码、属性、文法、内建蓝图先登记再生成；然后改写 next/04 等规范卷；新示例都要能解析。
  3. **不放开门禁：** Arena 的写法在本单之后仍然报“特性未开放”，检查规则和运行时留给后面的 `S2.3-1`、`S2.3-2`。
- **不动什么？** 不实现检查规则和运行时；`ArenaStorable` 在泛型里怎么检查还等你裁定，本单不改这部分；不做跨线程移交（P-21 丙）。
- **开跑前需要你确认：** P-07 §3.3 的状态里记着“未见整节拍板记录，合入前须用户确认”。附录 B.6、D.4、I 里各项细节你都确认过，但“整节按修订稿合入规范卷”这句还没有明确说过。确认后验收线在交接单里补记，再启动本批次。

#### 详细文档链接
- 交接单：[T-20261122-s2-3-0-arena-spec.md](../../../handoff/T-20261122-s2-3-0-arena-spec.md)
- 提案 P-07：[compile_time_spin_and_syntax_tail_proposal.md](../../../design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md)
- 提案 P-21：[arena_cross_thread_transfer_and_global_table_proposal.md](../../../design/specs/proposal/arena_cross_thread_transfer_and_global_table_proposal.md)
- 目标规范卷 next/04：[04_arena.md](../../../design/specs/next/04_arena.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（批次尚未启动；执行后由编排器按步骤自动追加）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
（批次尚未完成）
<!-- ORCH:END:human_summary -->
