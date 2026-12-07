# 批次 `B-20261207-p40-u32-hash` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-p40-u32-hash | 单一切片同批落地 P-40 v1.1（Hash.hash -> u32 + 缓存前 fmix32 全位雪崩，关闭 D143） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 主控预检（进度 2/5） | orch/T-20261207-p40-u32-hash | [交接单](../../../handoff/T-20261207-p40-u32-hash.md) · [流水](runs/T-20261207-p40-u32-hash.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261207-p40-u32-hash | 【流程摩擦·agy-code·编码与自检】docs/tests/patch_census.py 的 RTAG 正则（R[0-9]+）将注释中同步后的 v0.2  | 低 | 已处理 | [issues/T-20261207-p40-u32-hash.md](issues/T-20261207-p40-u32-hash.md) | — |
| P02 | T-20261207-p40-u32-hash | 【流程摩擦·agy-code·编码与自检】交接单 §4 第 2 条仍沿用“从 docs/tests/fuzz_seeds.json 取新种子”的旧口径，与编排模 | 低 | 待处理 | [issues/T-20261207-p40-u32-hash.md](issues/T-20261207-p40-u32-hash.md) | — |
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
#### 步骤 1：编码与自检（2026-12-07 09:59:37 +09:00）

- **做了什么**：已经把内建哈希统一从 64 位切成了 32 位，字符串算完后先做全位雪崩混洗再缓存，整数和复合类型也全部改用纯 32 位雪崩混合，同时补上了 SlotPut 枚举在参考运行时里的变体表登记，保留了 typeid 和底层错误码裸 FNV 函数不动。相关的语言规范、运行期设计文档、标准库规划、知识包和台账提案状态都已经同批更新完毕。主控自检 48 项回归和清单核对全部一次通过，3 刀撤回变异全部精准变红，新种子常规档与压力审计档模糊测试均为零缺陷，已具备独立验收条件。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m54s · 测试耗时 6m59s · Token 561.9k（in 495.8k / out 66.1k / think 20.6k / cache 8.97M） · 1 轮
- **相关产出**：提交 `0d2a6570` · [docs/log/tasks/T-20261207-p40-u32-hash.md](../../../log/tasks/T-20261207-p40-u32-hash.md) · [docs/handoff/T-20261207-p40-u32-hash.md](../../../handoff/T-20261207-p40-u32-hash.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-p40-u32-hash · 单一切片同批落地 P-40 v1.1（Hash.hash -> u32 + 缓存前 fmix32 全位雪崩，关闭 D143）

- **结论**：进行中（当前阶段：主控预检）。
- **总耗时拆解**：总 19m53s（Agent 12m54s + 测试 6m59s）
- **累计 Token 与费用**：agy 561.9k
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-p40-u32-hash.md) · [交接单](../../../handoff/T-20261207-p40-u32-hash.md) · [详细流水](runs/T-20261207-p40-u32-hash.md)
- **需你留意的任务事项（共 2 项）**：
  - fuzz 种子 106601000 命中 1 例 [GC_AUDIT_MISSED_ROOT]（E0345/E0345-P105.jn 经「去掉类型标注」变异），已在基线 develop（4c47c8ab）导出副本 1:1 逐数复现，确认为台账既有开放 Minor D384（检查器已拒，非本单引入）；另以新种子 106601001 实测常规档与 --gc-audit=stress 档均为 0 健全性缺陷、0 审计缺陷。
  - 交接单 §2 第 2 条提及更新 2026-12-01_std_modules_and_interfaces_plan.md §4.1–§4.2，实查 std.hash 在 §4.1、HashMap 在 §4.6 #5（§4.2 为 std.path），已精准更新 §4.1 与 §4.6 #5 且未改动 §4.2。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·编码与自检】docs/tests/patch_census.py 的 RTAG 正则（R[0-9]+）将注释中同步后的 v0.2 规范卷短代号 R02/R03 误计为轮次补丁标记 R（导致 R=240(+3)）；已在任务日志逐行写明根因，未为迎合工具回退旧卷名 next/01。
  - 【流程摩擦·agy-code·编码与自检】交接单 §4 第 2 条仍沿用“从 docs/tests/fuzz_seeds.json 取新种子”的旧口径，与编排模式批次隔离规则（仅向本批次 docs/orchestrator/batches/B-20261207-p40-u32-hash/fuzz_seeds.json 取号登记、不改全局表）冲突；已按编排模式规则登记至批次表并与全局表去重，保持全局表零改动。
<!-- ORCH:END:human_summary -->
