# 批次 `B-20261218-front-r2-two-phase-ast` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261218-front-r2a-canonical-module-q5-q8 | 前端重构 R2a：纯 .jni 全局声明表、三段式 Phase 2、CanonicalModule 唯一合并、Q5/Q8 与关闭 D513/D515 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261218-front-r2a-canonical-module-q5-q8 | [交接单](../../../handoff/T-20261218-front-r2a-canonical-module-q5-q8.md) · [流水](runs/T-20261218-front-r2a-canonical-module-q5-q8.md) |
| T-20261218-front-r2b-phase3-derived-tables | 前端重构 R2b：Phase 3 五步顺序、毒化模块、TestUnit、内存 .jnsum v3 派生表与关闭 D500 | T-20261218-front-r2a-canonical-module-q5-q8 | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261218-front-r2b-phase3-derived-tables | [交接单](../../../handoff/T-20261218-front-r2b-phase3-derived-tables.md) · [流水](runs/T-20261218-front-r2b-phase3-derived-tables.md) |
| T-20261218-front-r2c-backend-fv-cleanup | 前端重构 R2c：后端/FV 清理 .jni 回查、根治跨文件 span 陷阱并彻底关闭 D493 | T-20261218-front-r2b-phase3-derived-tables | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261218-front-r2c-backend-fv-cleanup | [交接单](../../../handoff/T-20261218-front-r2c-backend-fv-cleanup.md) · [流水](runs/T-20261218-front-r2c-backend-fv-cleanup.md) |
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

- **总计划依据**：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../../../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（v2，2026-12-16 独立评审并经用户拍板 Q1–Q8）。
- **批内串行三刀（全部强制第 0 步设计卡过审后编码）**：
  1. **`R2a`**：落地 Phase 1（100% 纯 `.jni` `GlobalDeclTable`）、Phase 2a/2b/2c（全局依赖屏障）、唯一真值源 `buildCanonicalModule`、内存装载适配器、Q5（关联类型绑定沿用）、Q8（对外类型 `fn drop`/`impl Trait` 必在 `.jni`）；删除旧 `mergePairedAst` 与 `check_file.ts` 重解析；影子对拍验真并关闭 `D513`/`D515`；
  2. **`R2b`**：落地 Phase 3 五步顺序、全已装载模块遍历 + 4 类毒化模块状态（删除 `withStampRollback` 补齐遍）、`trait` 默认体合并、`jenny_test` `TestUnit`、内存 `ModuleSummaryTable`（`.jnsum` v3 Schema + 稳定键 + `EffectSummary` 开放标记）与 `ComptimeFnTable`（含私有闭包）；关闭 `D500`；
  3. **`R2c`**：删除 `resolveEffectiveFnContracts` 双侧契约合取、清理后端/FV/C99 `@safe`（`coverSpan.file`）/`unsafe_boundary`/`run.ts` 重解析与全部文件身份消费点，**彻底关闭 🔴 Major `D493`**。
- **后续衔接**：本批收官后立即进入 Wave 3（`R3` 从最新 `develop` 新开分支移植并闭环 `S3-Spin-4`）与 Wave 4（`R2d` 磁盘 `.jnsum` 缓存）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261218-front-r2a-canonical-module-q5-q8 · 前端重构 R2a：纯 .jni 全局声明表、三段式 Phase 2、CanonicalModule 唯一合并、Q5/Q8 与关闭 D513/D515

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-18 12:28:28 +09:00）

- **做了什么**：已完成前端重构 R2a 的第 0 步设计卡并提交核对：设计了纯蓝图全局声明表、三段式实现解析合并与统一磁盘/内存装载主干，明确了入口与依赖完全同构的唯一权威合并方案。全仓逐文件实扫已清点出受 Q5 关联类型新规影响的 31 处语料与单测，以及受 Q8 和重导出身份比对影响的既有历史探针清单，并顺带查出同文件内与 D515 同源的另外两处解析警告误阻断位置。全案无待用户拍板的规范争议，已列出 4 条工程细节请验收线核对后即可进入编码实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m31s · 测试耗时 0s · Token 538.6k（in 452.2k / out 86.4k / think 48.7k / cache 13.46M） · 1 轮
- **相关产出**：提交 `c49bc1b9` · [docs/log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md](../../../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261218-front-r2a-canonical-module-q5-q8 · 前端重构 R2a：纯 .jni 全局声明表、三段式 Phase 2、CanonicalModule 唯一合并、Q5/Q8 与关闭 D513/D515

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 13m31s（Agent 13m31s + 测试 0s）
- **累计 Token 与费用**：agy 538.6k
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-front-r2a-canonical-module-q5-q8.md) · [交接单](../../../handoff/T-20261218-front-r2a-canonical-module-q5-q8.md) · [详细流水](runs/T-20261218-front-r2a-canonical-module-q5-q8.md)
- **需你留意的任务事项**：无。

#### T-20261218-front-r2b-phase3-derived-tables · 前端重构 R2b：Phase 3 五步顺序、毒化模块、TestUnit、内存 .jnsum v3 派生表与关闭 D500

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-front-r2b-phase3-derived-tables.md) · [交接单](../../../handoff/T-20261218-front-r2b-phase3-derived-tables.md) · [详细流水](runs/T-20261218-front-r2b-phase3-derived-tables.md)
- **需你留意的任务事项**：无。

#### T-20261218-front-r2c-backend-fv-cleanup · 前端重构 R2c：后端/FV 清理 .jni 回查、根治跨文件 span 陷阱并彻底关闭 D493

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261218-front-r2c-backend-fv-cleanup.md) · [交接单](../../../handoff/T-20261218-front-r2c-backend-fv-cleanup.md) · [详细流水](runs/T-20261218-front-r2c-backend-fv-cleanup.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
