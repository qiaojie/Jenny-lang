# 批次 `B-20261211-std-bugfix-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-std-bugfix-1-slice-str-contract-cli | 标准库清障包 1：根治 D429（jrt 数组切片扩展 Trait）、D351（str 扩展 Trait）、D443（C99 契约串挂）、D446（单文件 import std 误报 E0513）与 D449（run --all 枚举依赖测试辅助） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261211-std-bugfix-1-slice-str-contract-cli | [交接单](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [流水](runs/T-20261211-std-bugfix-1-slice-str-contract-cli.md) |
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

- **背景与目标**：标准库批次 S0（`std.mem` + `std.slice`）全英文蓝图已冻结（`f062e498`）。盘点现行台账后，筛选出 5 个直接阻塞 S0 `std.slice` 与所有 `import std.*` 用户的 P0 缺陷，聚为一单集中根治：
  1. **`D429`**（`backend/js/gen.ts` + `runtime/jrt.ts`）：定长数组 `[N]T` 挂载元素类型字典 `dicts`，修复 `[N]T.as_slice()` / `.as_mut_slice()` 调用泛型/具体扩展 Trait 报 `未定义的方法`；
  2. **`D351`**（`runtime/jrt.ts`）：`recvNode` 将裸 JS `string` 归为 `str`，修复字面量初值 `str` 调扩展 Trait 失败；
  3. **`D443`**（`backend/c99/context.ts` + `emit_stmt.ts`）：彻底删除 C99 蓝图契约按裸函数名回退查找，根治跨模块同名函数串挂 `std.*` 契约；
  4. **`D446`**（`module/package.ts` + 孤儿规则）：修复无清单单文件 `import std.*` 后自声明 `struct` 固有 `impl` 被误报 `E0513`；
  5. **`D449`**（`jenny_cli.ts`）：限定 `jenny run --all`（js/c99 两路）仅枚举入口文件自身的顶层非泛型自由函数，排除依赖模块 `.jni` `jenny_test` 辅助函数。
- **防撞与衔接**：本单不修改 `library/builtin/*.jni`、现行规范卷或 `library/std/`，与 `B-20261211-ffi-1` 车道 A/B 隔离；建议先于 `B-20261211-s0-slice` 跑完并合入本地 `develop`。
- **开跑前置**：推送 `develop` 后运行 `node tools/orchestrator.ts run B-20261211-std-bugfix-1`。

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
#### T-20261211-std-bugfix-1-slice-str-contract-cli · 标准库清障包 1：根治 D429（jrt 数组切片扩展 Trait）、D351（str 扩展 Trait）、D443（C99 契约串挂）、D446（单文件 import std 误报 E0513）与 D449（run --all 枚举依赖测试辅助）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [交接单](../../../handoff/T-20261211-std-bugfix-1-slice-str-contract-cli.md) · [详细流水](runs/T-20261211-std-bugfix-1-slice-str-contract-cli.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
