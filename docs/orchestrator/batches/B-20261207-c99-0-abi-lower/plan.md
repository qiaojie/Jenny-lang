# 批次 `B-20261207-c99-0-abi-lower` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261207-c99-0-abi-lower | C99-0：物理 ABI 布局引擎、backend/lower 扩展、单态化收集器与 E49 门禁（关闭 D343） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261207-c99-0-abi-lower | [交接单](../../../handoff/T-20261207-c99-0-abi-lower.md) · [流水](runs/T-20261207-c99-0-abi-lower.md) |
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

- **背景与目标**：三条前端硬前置（`Slice C-1`～`C-4`、红牌清零单、`P-40 v1.1`）以及纯 C 运行时底座（`runtime/c99/` `C99-1a` + `C99-1b`）现已全部验收合入，本批次启动 `M0.2.3` C99 原生后端汇合主线的第 1 块核心底座 **`C99-0`**，为后续 `C99-2a` / `C99-2b` 代码生成器定型全部共享数据结构、物理布局与构建配置接口，同时顺手根治结构债 **`D343`**。
- **本单具体做什么（5 项核心交付，零规范变更）**：
  1. **共享物理布局引擎 `lower/layout.ts`（32/64 位）**：直接复用 `sema/type_id.ts` 的唯一布局公式（杜绝第二套平行计算），输出 `R02 §4` 结构体字段重排、ZST（`uint8_t _zst`）、可空空位优化 / 带外标签、`enum` 载荷联合体、`T ! E` 同构结构体描述与 C11 `_Static_assert` 校验代码生成。
  2. **调用约定映射与确定性符号编码 `lower/abi.ts`**：按 `P-01 v2.2 §4` + `R08 §2.6` 形参落点表生成 C99 传参策略（与 `placeCanEscape` 1:1 对齐），并实现零碰撞、避开 C99 保留命名空间的确定性符号名 mangler。
  3. **统一 `DropEff` 单一入口（关闭 `D343`）与析构/覆写/构造事务计划 `lower/cleanup.ts`**：把目前散落在 `effect_inferencer.ts`、`ownership_checker.ts`、`lower/gc_roots.ts` 的三处“传递带用户析构钩子”平行实现收拢到 `src/sema/` 单一纯模块（满足 `E43`），并产出词法 LIFO、`drop x`/`own` 失活、三步覆写与构造中途失败逆序清理计划。
  4. **单态化收集器与 `jenny_build_cfg.h` 7 项裁剪宏判定 `lower/mono.ts`**：按 `C99-Q1 = A` 迭代工作表收集全构建图可达泛型/常量泛型/类型集/自动合成特征、`dyn` 6 槽虚表与 `__jn_error_registry` 升序表，机械输出 `runtime/c99/rt_config.h` 对应的 `jenny_build_cfg.h` 7 项裁剪宏。
  5. **常驻门禁升级（`E43` + `E49`）**：扩展 `E43` 导入方向守卫新增第 7 条规则护住未来 `src/backend/c99/**`（禁 import `verify/` 与 `backend/js/`）；新增常驻门禁 **`E49`**，调用真实系统 Clang/GCC 在 64 位与真 32 位（`-m32`）下编译运行 `_Static_assert` 核验 `runtime/c99/*.h` 全部公共 ABI 结构体与 `lower/layout.ts` 布局 0 偏差，覆盖 ABI / `cleanup` / `mono` / `D343` 全套单测。
- **明确不做什么**：不改现行语言规范卷（`R01`–`R17`）与四大真值源；不写 `src/backend/c99/` 代码生成器与 CLI 驱动（留给 `C99-2a`/`C99-2b`）；不改已验收的 `runtime/c99/` C 源码。
- **开跑前置**：请先将本地刚合入的 `P-40`（`3601a19a`）与本批起草提交一并 `git push origin develop`，确认无误后执行 `node tools/orchestrator.ts run B-20261207-c99-0-abi-lower`（已配置 `step0_required: true`，会先走第 0 步设计卡核对，并跑全量 `E1`–`E49` 回归与新种子 `fuzz`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-07 10:34:53 +09:00）

- **做了什么**：已完成 C99 后端第 0 步方案设计并提交设计卡，逐一核对了现行规范、纯 C 运行时头文件与全部相关编译器模块，未发现需要项目负责人拍板的规范矛盾。扫描过程中顺带查出基线布局计算里的三处同触点小问题（含未预装载内建时 BumpArena 尺寸偏差），均满足顺手一并修复的门槛并已写入计划，同时实测确认当前环境支持 64 位与真 32 位 C 编译校验。其余四项工程口径细节已整理交由验收线核对，核对通过即可进入编码阶段。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m56s · 测试耗时 0s · Token 457.1k（in 402.1k / out 55.0k / think 31.1k / cache 7.79M） · 1 轮
- **相关产出**：提交 `7727acfd` · [docs/log/tasks/T-20261207-c99-0-abi-lower.md](../../../log/tasks/T-20261207-c99-0-abi-lower.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261207-c99-0-abi-lower · C99-0：物理 ABI 布局引擎、backend/lower 扩展、单态化收集器与 E49 门禁（关闭 D343）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 11m56s（Agent 11m56s + 测试 0s）
- **累计 Token 与费用**：agy 457.1k
- **详细文档**：[任务日志](../../../log/tasks/T-20261207-c99-0-abi-lower.md) · [交接单](../../../handoff/T-20261207-c99-0-abi-lower.md) · [详细流水](runs/T-20261207-c99-0-abi-lower.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
