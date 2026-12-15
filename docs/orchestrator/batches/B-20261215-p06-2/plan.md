# 批次 `B-20261215-p06-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-p06-2-stringbuf-fmt-interp-literals | P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261215-p06-2-stringbuf-fmt-interp-literals | [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) |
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

- **背景与目标**：本批次为已整案拍板的 `P-06 v2.2` 核心切片 **`P06-2`**（承接已合入的 `P06-1` 反引号字面量 `261f7c3e6`）：
  1. **零拷贝 `StringBuf` 与关闭 `G-62`**：落地 `3P` 值类型 `StringBuf` 及 `RT-Vol.1 §2.3` `into_string(own self)` 收缩冻结契约（`cap > len` 时强制收缩至 `8 + byte_len`，确保 `JENNY_RT_AUDIT_ALLOC=1` 与 C23 `free_sized` 尺寸 100% 闭合）；
  2. **格式化协议族与余归纳 `pub`-only `Debug`**：落地 `FmtError`、`FmtWrite`（`@builtin(builtin_default)` `write_char`）、`Display`（`@builtin(builtin_default)` `to_string` + 可恢复故障 `FORMAT_ERROR_IN_MEMORY`）、`dyn FmtWrite` 视图适配器、余归纳 `pub`-only `Debug` 自动合成（隐藏字段追加 `, ..`、零地址确定性域摘要）及 `f32` binary32 / `f64` binary64 独立最短往返十进制；
  3. **双形态插值字面量 `f"..."` 与 `` f`...` ``**：按期望类型定型 `Temp_stmt` `str`（`E0207` 拦跨语句逃逸）或 `String`，支持左到右预求值（零隐式 move）与 `@std_fmt_sink("write"|"writeln")` 语义等价流式下沉（含降级前 `E0106` 别名拦截与 `void ! FmtError` 块值），`jrt` 与 C99（64/32 位）逐字节等价。
- **防撞与并发**：本单严格不触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md`、`library/std/**` 与 `.agents/skills/jenny-coding/**`，与同拍并行批次 **`B-20261215-fvm-4`** 物理 **0 文件重叠**，可双批并行起跑。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261215-p06-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-p06-2-stringbuf-fmt-interp-literals · P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [详细流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
