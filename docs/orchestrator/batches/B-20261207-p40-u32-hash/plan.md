# 批次 `B-20261207-p40-u32-hash` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-p40-u32-hash | 单一切片同批落地 P-40 v1.1（Hash.hash -> u32 + 缓存前 fmix32 全位雪崩，关闭 D143） | — | agy-code → claude-acceptance | 待开工 | 待指派 | 尚未启动 | — | [交接单](../../../handoff/T-20261207-p40-u32-hash.md) · [流水](runs/T-20261207-p40-u32-hash.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

（暂无）
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

（暂无）
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：[`P-40 v1.1`](../../../design/specs/proposal/u32_hash_contract_proposal.md) 已于 2026-12-07 经独立复核通过并整案拍板（`A.1 = 1a` 缓存前终混，`P40-Q1`～`Q3` 全项 `A`）。本批次以单一切片一次性完成全仓内建真值源（5 个 `.jni` 共 27 处）、`builtin-sync` 生成物、正式规范（`R02`/`R03`/`R17`）、已拍板运行期文档留痕升版（`P-12 v2.2`、`RT-Vol.1 v2.2`）、4 个编译器/运行时 `.ts` 文件、单测与 AI 编码知识包的原子切换，正式关闭台账 [`D143`](../../../ledger/compiler.md#d143)。
- **关键工程防线**：
  1. 严格不动 `typeid<T>()` / `.dyn_type_id()`（保持 `u64`）与底层裸 `fnv1a32` 函数（服务 `typeid` 与 `errorCode64`）；
  2. 同步补登 `jrt.ts` `enumVariants` 漏项 `SlotPut`，确保 `SlotPut` 枚举按变体序号散列，杜绝 `C99-3` 双后端差分偏差；
  3. 落实 `P-40` 附录 C.1 措辞收窄：明示内建与自动合成保证全位雪崩，用户手写 `impl Hash` 质量义务由用户保障。
- **开跑时机与并发防撞**：本批次与纯 C 运行时批次 [`B-20261207-c99-1-runtime`](../B-20261207-c99-1-runtime/plan.md) 零文件重叠，可完全并行；建议紧接 `B-20261207-pre-c99-red-majors` 合入后开跑，**须在 `C99-0` 与 `std` Wave 1A `1A-4`（`std.hash`）开工前完成合入**。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
*尚未开始执行。*
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
*尚未产生结果。*
<!-- ORCH:END:human_summary -->
