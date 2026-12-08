# 批次 `B-20261208-c99-p1a-lower` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261208-c99-p1a-lower | C99-P1a：中立层与 lower 单态化/布局闭环（关联类型、常量泛型、泛型结构体推断、切片虚表/invariant 与 DEFERRED_HOSTS） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261208-c99-p1a-lower | [交接单](../../../handoff/T-20261208-c99-p1a-lower.md) · [流水](runs/T-20261208-c99-p1a-lower.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261208-c99-p1a-lower | R1【补全跨层触点与行为判定】§2.1 的检索只覆盖 sema/、backend/lower/、backend/c99/，请扩到全部 compiler/src， | 中 | 已处理 | [issues/T-20261208-c99-p1a-lower.md](issues/T-20261208-c99-p1a-lower.md) | — |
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

- **背景与目标**：第 1 单 `C99-P0`（`f48c9226`）已独立验收合并并推送至 `origin/develop`，全部 10 项高危内存安全与静默错码根因清零。本批次为清障计划 [`docs/plan/2026-12-08_c99_3_remediation_plan.md`](../../../plan/2026-12-08_c99_3_remediation_plan.md) 的 **第 2a 单（`C99-P1a`）**，聚焦**中立层 `sema/` 与共用降级层 `backend/lower/`**，一次打通 46 条单态化与物理布局缺口。
- **本单核心交付（全程 `compiler/src/verify/` 0 修改，严守 `E43`）**：
  1. **`P1-A`（24 项）**：在中立层 `sema/type_subst.ts` 实现多跳具体关联类型投影归约器（失败关闭，不退回宿主 `declKey`），接入 `mono.ts`/`layout.ts`/`c99/context.ts`，补齐泛型结构体/枚举字段传播、关联类型方法调用（`E0207-P35`/`E0515-P38`）与 `@operator("+")`（`E0339-P44`）；
  2. **`P1-B`（9 项）**：实现 `sema/type_id.ts` `TypeQueryContext.evalConstInt` 常量求值器（顶层 `const`、形参转发 `const N`、算术表达式、关联常量），打通 `[N]T` `const N` 扩展 Trait（含 `E0339-P61`）；
  3. **`P1-C`（9 项）**：为 `emitConstructExpr` 与 `mono.ts` 补齐父语境 `expectedTy` 泛型结构体实参落定（修 `W { v: 1 }` 误发 `W<i64>` 与省略型参 `Cell`/`S`）；
  4. **单态化收集补漏（3 项 + 1 回归锁）**：`recordVTable` 补齐 `TypeSlice` 宿主匹配（`E0106-P3`/`E0106-P29`）；`recordTypeInstance` 补扫结构体 `invariant` 泛型调用（`E0515-P9`，并回归锁定已在 `C99-P0` 跑通的 `E0345-P16`）；
  5. **`DEFERRED_HOSTS` 按 `declKey` 判定（1 项）**：修正 `mono.ts:607` 与 `context.ts:989` 裸名拦截，放行用户自定义 `struct ThreadLocal<T>`（`E0713-P3`）。
- **明确不做什么**：不改 `compiler/src/verify/`；不碰第 2b 单 `C99-P1b` 范围（含 `P1-E`/`P1-F` 栈 `dyn`/`P1-G`/`P1-I` 统一 `for-in`/语料勘误，以及 `C99-P0` 验收新登记的 🔴 `D411` 内层块视图重绑——已排入 `C99-P1b` 在 `emit_stmt.ts` 同批清零）；不改 `runtime/c99/`。
- **开跑前置**：请审阅本节并 `git push origin develop` 后，执行 `node tools/orchestrator.ts run B-20261208-c99-p1a-lower`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-08 19:33:46 +09:00）

- **做了什么**：本轮已完成 C99-P1a 的第 0 步设计卡并提交，把全部 46 条待修语料和 1 条回归锁都在当前代码上逐一复测了一遍。实测除了印证交接单里的五类问题外，还揪出了三个隐藏伴生根因：配对的蓝图和实现文件被重复登记导致关联类型冲突、嵌套泛型结构体被误判成循环引用、以及结构体的不变式检查在生成代码时漏了切换泛型环境。设计方案会把散落在两处的关联类型解析合并成一份中立层真值源，同步补齐常量泛型求值、泛型构造上下文推断、切片虚表和自定义同名类型的放行，全程不动前端检查器，现在可以交给验收线核对放行后进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m5s · 测试耗时 0s · Token 986.1k（in 902.8k / out 83.3k / think 48.3k / cache 18.28M） · 1 轮
- **相关产出**：提交 `ddfabec6` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md)

#### 步骤 2：第 0 步独立核对（MINOR_FIX）（2026-12-08 19:37:27 +09:00）

- **做了什么**：这一步只审实施方的设计方案，还没写代码。方案大方向是对的：把关联类型归约、常量求值都收进中立层，失败时显式报错，不悄悄退化，测试和撤回变异的计划也齐全。问题是方案要改的好几个公共函数（类型代换、类型指纹键、谓词防环、布局计算），验证器和 JS 参考后端也在用，方案却断言“验证器行为零变化”，没有逐个说明理由。另外，验证器和 JS 后端里本来就各有一套常量求值器，方案打算再加第三套，却没提这两套已有实现。所以退回补写一次设计卡，把这些调用方和已有实现逐一交代清楚、登记收敛计划。不涉及规范取舍，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m34s · 测试耗时 0s · Token 2.55M（in 60 / out 21.4k / think 12.6k / cache 2.41M） · $1.79 · 32 轮
- **相关产出**：[docs/handoff/T-20261208-c99-p1a-lower.md](../../../handoff/T-20261208-c99-p1a-lower.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-08 19:45:18 +09:00）

- **做了什么**：已逐条落实核对线提出的 R1–R5 修订意见及 #6–#10 核对口径：补齐中立层 5 个函数的跨层调用方核查与防回归守卫，把后端 impl 目标匹配收敛为中立层唯一入口并退出可变切片只读回退，按铁律新登记台账 D412、D413 与临时措施 T20，同时补齐两项防偷渡变异探针与范围防渗停单线。全套修订已提交并过静检，待第 0 步复核放行进入实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m46s · 测试耗时 0s · Token 216.4k（in 170.7k / out 45.7k / think 14.8k / cache 5.80M） · 2 轮
- **相关产出**：提交 `2576fcfd` · [docs/log/tasks/T-20261208-c99-p1a-lower.md](../../../log/tasks/T-20261208-c99-p1a-lower.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261208-c99-p1a-lower · C99-P1a：中立层与 lower 单态化/布局闭环（关联类型、常量泛型、泛型结构体推断、切片虚表/invariant 与 DEFERRED_HOSTS）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 27m25s（Agent 27m25s + 测试 0s）
- **累计 Token 与费用**：agy 1.20M · claude 2.55M ($1.79)
- **详细文档**：[任务日志](../../../log/tasks/T-20261208-c99-p1a-lower.md) · [交接单](../../../handoff/T-20261208-c99-p1a-lower.md) · [详细流水](runs/T-20261208-c99-p1a-lower.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
