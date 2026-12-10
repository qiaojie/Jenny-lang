# 批次 `B-20261211-ffi-1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261211-ffi-1-raw-phantom-unsafe-api | FFI-1：合并 ptr<T> 为 RawPtr/RawMutPtr、raw(mut)、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与关 D385 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检（进度 2/7） | orch/T-20261211-ffi-1-raw-phantom-unsafe-api | [交接单](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [流水](runs/T-20261211-ffi-1-raw-phantom-unsafe-api.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261211-ffi-1-raw-phantom-unsafe-api | FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭：FFI-1 第 0 步设计卡（任务日志 | 低 | 待处理 | [issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md](issues/T-20261211-ffi-1-raw-phantom-unsafe-api.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261211-ffi-1-raw-phantom-unsafe-api | 规范裁定：FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭 | 已拍板 | 选 A：按推荐 | [decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：`v0.2.0` 已发布且前置排雷（`Ref-0`～`Ref-4b` + `Std-Found-1`～`5`）100% 验收收官，[`v0.3` 协同实施总计划](../../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 已于 2026-12-11 拍板生效。本批次（`B-20261211-ffi-1`）打响 `v0.3` 编译器轨第一枪，落地已整案拍板的 [`P-02 v3.2`](../../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 首片（`FFI-1`）并入 [`P-39 v1.2`](../../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) 组件三（`P39-3` `Phantom<T>`），同时关闭基线漏洞台账 [`D385`](../../../ledger/compiler.md#d385)。本批次与标准库轨批次 S0 样板间（`std.mem` + `std.slice`）及 Wave 0 提案评审（`P-30` 校准 / `P-06 v2` / `P-16 v2`）零源码文件冲突，可完全并行推进。
- **本单做什么（走第 0 步结构设计卡 + 独立核对）**：
  1. **四大单一真值源与现行规范同批切换**：`R14` 扩 `raw(mut)`；`R15` 新立 `E06xx` 码族（`E0601`–`E0613` + `FFI_BOUNDARY_FAULT`、退役 `E0510`、同步 `E0304`/`E0305`/`W0304`）；`R16` 新增 `@unsafe_api`/`@safe_send`/`@safe_sync`（`现行`）与 `@export_c`/`@extern`（`vnext`）；`library/builtin/*.jni` 退役 `ptr<T>` 合并为 `RawPtr`/`RawMutPtr`（替换全部 14 处 `ptr<T>`）、补 `.as_ptr`/`.as_mut_ptr`、登记 `FfiSafe` 与 `Phantom<T: NonView>`；同步更新 `R02`/`R03`/`R04`/`R06`/`R07`/`R08` 保持 `R01`–`R17` 零债。
  2. **检查器与 `verify/ffi/` 闭环**：放开 `raw` 前端与静态门禁（移出 `DEFERRED_CTORS`/`GATED_CTOR_OWNER`）；彻底封死 `D385`（禁 `raw` 自动脱壳报 `E0339`）；落地 `R-1 = A` `raw` 内层 `NonView`/`void` 良构与四张微矩阵、块级 `mask [Unsafe]` + `@unsafe_api` 防漏边界（`E0611`/`E0612`/`E0112`）、`@safe_send`/`@safe_sync` 泛型递归检查与全位模式合法 `FfiSafe` 谓词；`Phantom<T>` 全栈 0B 布局与全谓词穿透（`jrt` + `C99` 均可运行）。
  3. **形式化同步**：同步 `formal/` `E42` 谓词与矩阵，并清除 `formal_diff.gaps.json` 全部 6 条 `mat.raw.*` 滞后项。
- **明确不做什么**：不新建 `std.ffi` 模块与 `ForeignShadowArena`（留 `FFI-2`）；不做 `InlineBuf`（留 `P39-1`）；不做 `@repr(C)` `union`/位域/`extern("C") fn`（留 `FFI-3`）；不做 C99 `raw` 原生访存与 `C02 → R18` 升格（留 `FFI-4`）；不动 `library/std/` 业务代码。
- **开跑前置**：请审阅本节并推送 `develop`，随后运行 `node tools/orchestrator.ts run B-20261211-ffi-1`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-11 02:26:48 +09:00）

- **做了什么**：已完成 FFI-1 的第 0 步结构设计卡并提交，把裸指针脱壳漏洞 D385 的根因、全仓清理清单、十六条失败关闭防线和受影响语料预测都核查清楚了。扫描确认没有需要停单请项目负责人拍板的规范空白，本机也已安装 Lean 工具链，实施阶段可直接同步形式化预言机并清空六条旧滞后。只需验收线复核设计卡和五条工程口径细节后，即可进入正式编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m8s · 测试耗时 0s · Token 584.1k（in 509.0k / out 75.2k / think 42.5k / cache 18.48M） · 1 轮
- **相关产出**：提交 `77aa8b86` · [docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-12-11 02:34:14 +09:00）

- **做了什么**：这一步只核对实施方的结构设计卡，没有改代码。大方向没有问题：D385 漏洞的两处根因找得准，ptr<T> 退役、raw 放开门禁、块级 mask [Unsafe]、FfiSafe、Phantom 的触点和防线都列全了。不过有三件事规范没写明，不能由我们自己定：一是闭包写在 mask [Unsafe] 块里算不算在块内（实施方想算“不在块内”，这会多报错，而且和现有效果推导的做法相反）；二是要不要给 Phantom 登记默认值（Default）和无条件可克隆（Clone）；三是交接单要求 E0601 标成“已实现”，可本单范围里没有任何代码能触发它。请您三项各选一个答案，我在每项都给了推荐。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m22s · 测试耗时 0s · Token 7.91M（in 108 / out 44.6k / think 26.6k / cache 7.67M） · $4.03 · 57 轮
- **相关产出**：[docs/handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-11 02:35:06 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md](decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261211-ffi-1-raw-phantom-unsafe-api · FFI-1：合并 ptr<T> 为 RawPtr/RawMutPtr、raw(mut)、块级 mask [Unsafe]/@unsafe_api、FfiSafe、Phantom<T> 与关 D385

- **结论**：进行中（当前阶段：编码与自检）。
- **总耗时拆解**：总 21m30s（Agent 21m30s + 测试 0s）
- **累计 Token 与费用**：agy 584.1k · claude 7.91M ($4.03)
- **详细文档**：[任务日志](../../../log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [交接单](../../../handoff/T-20261211-ffi-1-raw-phantom-unsafe-api.md) · [详细流水](runs/T-20261211-ffi-1-raw-phantom-unsafe-api.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
