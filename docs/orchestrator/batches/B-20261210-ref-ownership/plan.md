# 批次 `B-20261210-ref-ownership` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261210-ref-2-ownership-dag-and-cfg | Ref-2：verify/ownership_checker.ts 按读写矩阵拆无环 DAG 并消除 borrow_cfg/build.ts 7 个全局变量 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261210-ref-2-ownership-dag-and-cfg | [交接单](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md) · [流水](runs/T-20261210-ref-2-ownership-dag-and-cfg.md) |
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

- **背景与目标**：`Ref-0`～`Ref-4a`（批 A）已全部验收合入 `develop`。本批次（**批 B′**）对应定案重构计划（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.6）的 **`Ref-2`**，抢在 `M0.3.1` 的 `FFI-2`（`FfiLoan` / `ffiLoanRet`）与 `P39-2`（`yield own`）之前把 5.8K 行的单石所有权检查器按职责拆成无环 DAG，并清零 `borrow_cfg/build.ts` 的 7 个模块级全局变量。**本批次仅触碰 `verify/ownership*`、`verify/borrow_cfg/build.ts`、`state_reset.ts` 与 `patch_census.py`，与并行批 B（`B-20261210-std-found-2`）零源码文件冲突，可完全并行启动。**
- **核心交付（纯结构重构，严格 0 行为变化）**：
  1. **第 0 步设计卡先过硬核对**：实测 `class Checker` 22 个可变字段的拆前/拆后读写矩阵（落实附录 A.3-5：严禁把 22 个字段原样塞进单一可变大对象凑 `K = 0`）、给出 `verify/ownership/` 6～7 个子模块的严格无环 DAG 拓扑，并明确 `origin.ts`（`FFI-2`）与 `move.ts`（`P39-2`）的预留扩展 Seam；
  2. **按职责拆层**：拆出 `context.ts` / `origin.ts` / `freeze.ts` / `move.ts` / `call.ts` / `flow.ts`，`ownership_checker.ts` 瘦身为稳定对外入口（所有上游调用方零破坏），TS AST 核验 `verify/ownership/` 0 值循环；
  3. **清零 `borrow_cfg/build.ts` 7 个全局变量**：收敛为显式 `BorrowCfgBuildCtx`，删除 `resetBorrowCfgState` 并从 `state_reset.ts` 净减 7 项登记（`E37` 守卫实测通过）；
  4. **监控与图纸同步**：`patch_census.py` `DYNAMIC_DIRS` 补入 `"verify/ownership"`；同步刷新 `compiler_architecture_guide.md` 对应章节。
- **明确不做什么**：严禁夹带任何诊断/借用规则行为改动；严禁触碰 `sema/`、`verify/decl_check/`、`backend/`、`library/`、`runtime/` 与 `docs/ledger/`。
- **开跑前置**：请审阅本节并推送 `develop`，随后即可与 `B-20261210-std-found-2` 并行启动 `node tools/orchestrator.ts run B-20261210-ref-ownership`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 13:32:49 +09:00）

- **做了什么**：已完成所有权检查器拆层与借用构造器去全局变量的施工图纸，并经脚本实测核对。图纸把原本耦合在同一大类里的 33 个成员字段逐个摸清读写权限，彻底消掉了 5 个多余状态、把 14 个收敛成单模块独享写入，并按 7 个子模块排成零循环依赖的有向层次，同时把借用构造器里的 7 个模块全局变量收进单次调用上下文。排查中还提前发现了三处会受拆层影响的既有守卫和调用点，已一并写进防线清单等待核对线放行，当前没有需要负责人拍板的争议项。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m21s · 测试耗时 0s · Token 342.7k（in 274.2k / out 68.5k / think 32.3k / cache 5.24M） · 1 轮
- **相关产出**：提交 `4d8245a6` · [docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md](../../../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261210-ref-2-ownership-dag-and-cfg · Ref-2：verify/ownership_checker.ts 按读写矩阵拆无环 DAG 并消除 borrow_cfg/build.ts 7 个全局变量

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 10m21s（Agent 10m21s + 测试 0s）
- **累计 Token 与费用**：agy 342.7k
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md) · [交接单](../../../handoff/T-20261210-ref-2-ownership-dag-and-cfg.md) · [详细流水](runs/T-20261210-ref-2-ownership-dag-and-cfg.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
