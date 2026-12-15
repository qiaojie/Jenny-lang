# 批次 `B-20261215-p06-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261215-p06-2-stringbuf-fmt-interp-literals | P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 1/7） | orch/T-20261215-p06-2-stringbuf-fmt-interp-literals | [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 comp | 低 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P02 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现 | 低 | 已处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
| P03 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*：P06-2 第 0 步全链路触点扫描已 | 低 | 待处理 | [issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](issues/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261215-p06-2-stringbuf-fmt-interp-literals | 规范裁定：完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/* | 已拍板 | 选 A：按推荐 | [decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md](decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md) |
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
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-15 14:10:01 +09:00）

- **做了什么**：这一步完成了 P06-2 的全链路触点扫描并写好第 0 步设计卡，没有动任何实现代码。扫描查出两处开工前必须你拍板的硬冲突：一是新增插值字符串表达式节点会让形式化验证模块里的穷尽分支编译不过，和“严禁触碰形式化验证目录”的并行红线直接打架；二是交接单里关于浮点输出格式、错误变体名、方法名、构建器布局和收缩回退等 8 处写法跟已经拍板的 P-06 提案正相反，其中两处还会直接撞坏现有基线和内存审计。建议拍板全部按已通过的 P-06 提案执行，并放行那 6 行极小的兜底改动后直接开跑实现，或者先暂停等形式化验证批合入再继续。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m27s · 测试耗时 0s · Token 607.4k（in 548.8k / out 58.6k / think 26.2k / cache 9.00M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-15 14:11:08 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md](decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261215-p06-2-stringbuf-fmt-interp-literals · P06-2：StringBuf 收缩冻结（关 G-62）、FmtWrite/Display/pub-only Debug、@std_fmt_sink 与 f"..."/f`...` 插值双后端落地

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 10m27s（Agent 10m27s + 测试 0s）
- **累计 Token 与费用**：agy 607.4k
- **详细文档**：[任务日志](../../../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [交接单](../../../handoff/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) · [详细流水](runs/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)
- **需你留意的任务事项**：无。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §1 红线 / 要求物理 0 重叠严禁触碰 compiler/src/fv/** / 实测 compiler/src/fv/vir_lower.ts:362 对 Core.Expr 有无 default 的穷尽 switch，新增 InterpStringExpr 节点必然导致 tsc(E19) 编译失败 / 已按协作规范在第 0 步停单报 NEED_HUMAN 请用户裁定放行 6 行补齐或暂停等待并行批合入
  - 【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §2–§4 编写口径 / 要求以 P-06 v2.2 为权威上位依据但正文摘要多处偏离 / 实核发现在浮点格式、FmtError 变体、Display 方法名、StringBuf 布局与 API、truncate、into_string 回退、Debug 摘要及 error 输出共 8 处与已拍板 P-06 v2.2 矛盾 / 已按 AGENTS.md 铁律 1 逐项举证并在第 0 步停单报 NEED_HUMAN 请用户统一确认口径
<!-- ORCH:END:human_summary -->
