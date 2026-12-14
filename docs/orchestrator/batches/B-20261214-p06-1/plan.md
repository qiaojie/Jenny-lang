# 批次 `B-20261214-p06-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261214-p06-1-backtick-raw-multiline-string | P06-1：反引号单/多行免转义字面量 `...`、闭合缩进剥离与 E0119 全链路落地 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261214-p06-1-backtick-raw-multiline-string | [交接单](../../../handoff/T-20261214-p06-1-backtick-raw-multiline-string.md) · [流水](runs/T-20261214-p06-1-backtick-raw-multiline-string.md) |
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

- **背景与目标**：本批次为已整案拍板的 `P-06 v2.2` 首切片 **`P06-1`**（纯词法/语法静态字面量先行，零内建/运行时重构风险），落地反引号单/多行免转义字符串字面量 `` `...` ``：
  1. **词法与缩进剥离**：关闭反斜杠转义、双反引号 ```` `` ```` 转义字面反引号、CRLF/CR $\to$ LF 归一化、多行独占闭合 `` ` `` 行精确字节前缀剥离与新诊断码 `E0119`（`MULTILINE_STRING_INDENT`）；
  2. **真值源与全链路贯通**：同步 `R14`/`R15`/`R16` 与 `*-sync` 生成物，统一词法/解析/属性（`@safe(\`...\`)` 等）/ `const` 求值 / `@spin if` / `match` 模式 / `ast_printer` 往返与 `jrt` + C99（64/32 位）双后端逐字节一致；
  3. **为 `P06-2` 铺平底座**：本单合入后，下一拍即可专心落地 `P06-2`（`StringBuf`、`FmtWrite`/`Display`/`Debug`、`f"..."`/`` f`...` `` 插值与 `RT-Vol.1 §2.3`）。
- **防撞与并发**：本单严格不触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`library/**` 与 `formal/**`，与同拍并行批次 **`B-20261214-fvm-3b`** 物理 **0 文件重叠**，可双批并行起跑。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261214-p06-1`。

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
#### T-20261214-p06-1-backtick-raw-multiline-string · P06-1：反引号单/多行免转义字面量 `...`、闭合缩进剥离与 E0119 全链路落地

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261214-p06-1-backtick-raw-multiline-string.md) · [交接单](../../../handoff/T-20261214-p06-1-backtick-raw-multiline-string.md) · [详细流水](runs/T-20261214-p06-1-backtick-raw-multiline-string.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
