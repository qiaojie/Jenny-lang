# 批次 `B-20261212-fvm-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261212-fvm-1-frontend-attrs-guards-d466 | FVM-1：P-41 Phase 1 前端语法（循环 invariant/decreases）、@verify/@trusted、E08xx 码族、纯度擦除与 E43 第 9 条 + 闭环 D466 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261212-fvm-1-frontend-attrs-guards-d466 | [交接单](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [流水](runs/T-20261212-fvm-1-frontend-attrs-guards-d466.md) |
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

- **背景与目标**：本批次为已整案拍板的 `P-41 v2.1` + `formal_verifier_mvp_design.md v2.1` 形式化验证 MVP 线第 1 刀（`FVM-1`，也是五切片中**唯一**触碰车道 B 真值源的切片），落地后将彻底解放后续 `FVM-2`～`FVM-4` 在独立目录 `compiler/src/fv/` 与主线全程零冲突并行：
  1. **文法、属性与诊断真值源（`R14`/`R15`/`R16` + `*-sync`）**：引入上下文关键字 `decreases`（0 新全局保留字）、循环头 `invariant`/`decreases` 与解析器层 `skipSemis` 换行吸收（不扩 `LINE_START_CONTINUE`）、`.jn` 函数侧 `decreases`、`@verify`（`FnDecl`/`StructDecl` + `.jn` 私有函数）/`@trusted`（`FnDecl`/`Stmt` 必填非空理由）、`R15 §1` 新增 `E08xx`/`W08xx` 形式化验证专用码族；
  2. **类型、纯度检查与零开销透明擦除**：循环 `invariant` 定型 `bool`、`decreases` 定型整型，复用契约纯度检查，`ty_coverage` 全覆盖，前后端运行期零字节生成；
  3. **架构守卫与懒加载骨架**：`E43` 新增第 9 条规则锁死 `src/fv/**` 单向只读边界并禁 `check_file.ts`/`jenny.ts` 反向导入，`E37` 覆盖 `src/fv/**`，`jenny_cli.ts` 以静态字面量 `import()` 懒加载 `src/fv/index.ts`（守 `E38` 零拖慢）；
  4. **顺收已拍板选 A 的 `D466`**：落实 `R14 §1.4` 正文，补齐附录 A `Block` 语句分隔要求，`parseBlock` 对同一行无分隔的相邻语句严格报 `E0105`。
- **防撞与并发**：占车道 B，与并发批次 `B-20261212-s3-spin-2`（车道 C：`R03`/`R19` + 泛型 `T is` + `pred_mask` 双后端）真值源与核心热区完全隔离，可并行派发。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261212-fvm-1`。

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
#### T-20261212-fvm-1-frontend-attrs-guards-d466 · FVM-1：P-41 Phase 1 前端语法（循环 invariant/decreases）、@verify/@trusted、E08xx 码族、纯度擦除与 E43 第 9 条 + 闭环 D466

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [交接单](../../../handoff/T-20261212-fvm-1-frontend-attrs-guards-d466.md) · [详细流水](runs/T-20261212-fvm-1-frontend-attrs-guards-d466.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
