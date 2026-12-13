# 批次 `B-20261212-s3-spin-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261212-s3-spin-2-generic-pred-mask | P-30 切片 2：普通泛型 10 项闭合内建谓词 @spin if T is <Pred>、分支所有权精化与 JnTypeDict.pred_mask（jrt/C99 双端等价） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261212-s3-spin-2-generic-pred-mask | [交接单](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md) · [流水](runs/T-20261212-s3-spin-2-generic-pred-mask.md) |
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

- **背景与目标**：本批次为 `P-30 v2` 元编程主线第 2 刀（`S3-Spin-2`），紧接已验收合入的 `S3-Spin-1` 与 `P39-1`，为 `std.collections` / `std.slice` 的 `TrivialCopy`/`SharedValue`/`NeedsDrop`/`GcTrace` 底层分流铺平基座，并紧接着解锁 `S3-Spin-3`（`const fn`）：
  1. **普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`（模式 I）**：覆盖 `TrivialCopy` / `UniqueMove` / `SharedValue` / `NeedsDrop` / `GcTrace`（`MayContainStrongGc`）/ `Send` / `Sync` / `ArenaStorable` / `TreeOnly` / `DomainBound`，支持与平台 `spin.*` 混写时的短路部分求值，拦截普通泛型中的 `T is Concrete / UserTrait`（`E0344`）；
  2. **定义处双分支全检与分支所有权精化**：值位置强制要求 `else` 且分支类型合一；在 `T is TrivialCopy` / `T is SharedValue` 成立分支内精化复制语义，汇合点按 $\sigma_{\text{then}} \sqcup \sigma_{\text{else}}$ 合并（严守 L0 Soundness）；
  3. **`JnTypeDict` 十一元组（槽 10 `pred_mask: u32`）零膨胀与双后端等价**：`runtime/c99/rt_core.h` 追加 `uint32_t pred_mask` 维持 64 位 `80B` / 32 位 `56B` 零膨胀（`offsetof == 76 / 52`），`jrt` 字典路径按位掩码分支、C99 单态化路径编译期折叠死分支，经 `E48`/`E49`/`E50` 双后端全量差分验真。
- **防撞与并发**：占车道 C（不改 `R14`/`R15`/`R16`/`*-sync`/`library/builtin/*.jni`/`frontend/`），与并发批次 `B-20261212-fvm-1`（车道 B）真值源与热区完全解耦，可并行派发。
- **开跑前置**：推送本地 `develop` 后运行 `node tools/orchestrator.ts run B-20261212-s3-spin-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-13 12:09:02 +09:00）

- **做了什么**：这一步只做开工前摸底和方案定稿，没有改一行业务代码。我们把普通泛型 10 项内建谓词的裁剪、类型检查、分支所有权放行，以及双后端 10 位掩码对齐的全部链路都盘清了，顺带提前揪出两处基线隐患：JS 字典生成漏了原生指针类型，以及 GC 安全点判断会跳过条件块内部。另外确认了两个老探针写的是静态常量条件、按现行规范本就会裁掉死分支，并锁死了与并行任务完全不撞车的修改边界，设计卡已落盘提交，可以进入核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m13s · 测试耗时 0s · Token 539.6k（in 477.6k / out 62.1k / think 32.4k / cache 13.55M） · 1 轮
- **相关产出**：提交 `46eec2d9` · [docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md](../../../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261212-s3-spin-2-generic-pred-mask · P-30 切片 2：普通泛型 10 项闭合内建谓词 @spin if T is <Pred>、分支所有权精化与 JnTypeDict.pred_mask（jrt/C99 双端等价）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 10m13s（Agent 10m13s + 测试 0s）
- **累计 Token 与费用**：agy 539.6k
- **详细文档**：[任务日志](../../../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md) · [交接单](../../../handoff/T-20261212-s3-spin-2-generic-pred-mask.md) · [详细流水](runs/T-20261212-s3-spin-2-generic-pred-mask.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
