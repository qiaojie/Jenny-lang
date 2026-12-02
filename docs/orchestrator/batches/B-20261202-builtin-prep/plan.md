# 批次 `B-20261202-builtin-prep` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261202-builtin-prep-1 | Builtin-Prep-1：整数位指令与安全 abs（isize.unsigned_abs -> usize、旋转 u32）、浮点 IEEE 754 数学内建（修 jrt round/min/clamp）、Vec.extend_from_slice 与 D338 内建泛型约束校验（关 BG4、BG5） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：写设计卡（进度 1/7） | orch/T-20261202-builtin-prep-1 | [交接单](../../../handoff/T-20261202-builtin-prep-1.md) · [流水](runs/T-20261202-builtin-prep-1.md) |
| T-20261202-builtin-prep-2 | Builtin-Prep-2：字符串 UTF-8 只读字节视图 as_bytes(!ro)/from_utf8*、BI1 方案 C 下沉 9 项高频方法、char 编解码与根治 D170（含 gen.ts forStmt 与 ArenaStr.len；关 BG2、D170） | T-20261202-builtin-prep-1 | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261202-builtin-prep-2 | [交接单](../../../handoff/T-20261202-builtin-prep-2.md) · [流水](runs/T-20261202-builtin-prep-2.md) |
| T-20261202-builtin-prep-3 | Builtin-Prep-3（P-37 收官）：序列 swap/as_mut_slice（留观 AF1）、切片 elemFrozen 根治 D335/D337、[N]T 回写 D336、SlotBuf 已占用槽读写下标、arena 子切片与 D341 扩展 Trait 分派（关 BG1、BG3、BG6、D335～D338、D341） | T-20261202-builtin-prep-2 | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261202-builtin-prep-3 | [交接单](../../../handoff/T-20261202-builtin-prep-3.md) · [流水](runs/T-20261202-builtin-prep-3.md) |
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

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次包含按序串行的 3 张单（`Builtin-Prep-1` → `Builtin-Prep-2` → `Builtin-Prep-3`），完整落地已拍板的提案 **`P-37 v2`**（一次性清零内建缺口 **`BG1`～`BG6`**、编译器挂账 **`D170`**、红队新检出的 L0 健全性漏洞 **`D335`～`D338`** 及 **`P-36` `BI1` 方案 C 第一层与 `D341` 扩展分派**）。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**，每单均带第 0 步先核对实时代码与存量语料影响。

- **防撞车提醒：** 三单都会修改 `library/builtin/*.jni`、`builtins*.gen.ts` 与 `compiler/runtime/jrt.ts`。主线 `S2.7` 与 `D332` 已全部收官腾空 `jrt.ts`，只需与同样修改 `jrt.ts` 的轨 B **`B-20261201-jrt-profiler-a1`** 一前一后错峰运行即可（不与纯前端的 `B-20261202-std-prep-frontend` 冲突）。

#### 第 1 单：`T-20261202-builtin-prep-1` —— 标量位运算/浮点数学内建、`Vec.extend_from_slice` 与内建泛型约束守门（`BG4` + `BG5` + `BG6`后半 + `D338`前半）
- **做什么：** 给全体整数加上位计数（统一返 `isize`）、无符号位旋转（`u32`）与有符号安全绝对值（含 `isize.unsigned_abs -> usize`）；给 `f32`/`f64` 直接挂上 IEEE 754 数学方法并修掉 `jrt` 里预埋的 `round`/`min`/`clamp` 语义偏差；给 `Vec<T: NonView + Clone>` 加上异常安全回滚的 `extend_from_slice`，同时在检查器里补上所有内建方法的泛型约束校验（堵住非 `Clone` 类型也能调过的 `D338` 漏洞）。
- **跑完解锁：** `Orch-Std-4` Pilot 试水与标准库第 1 批（`std.cmp`、`std.math`、`std.hash`）。

#### 第 2 单：`T-20261202-builtin-prep-2` —— UTF-8 字节真值切换、方案 C 高频方法下沉与 `char` 编解码（`BG2` + `D170` + `BI1`第一层）
- **做什么：** 给 `String`/`str`/`literal` 加上带 `!ro` 只读保护的 `as_bytes -> []u8`、`from_utf8*` 及您拍板下沉的 5 个高频查询方法（`trim`/`starts_with`/`ends_with`/`contains`/`find`），给 `char` 加上 UTF-8 编解码与 4 个 `is_ascii*` 谓词；同批把 `jrt`、`arena_rt` 与 `gen.ts` `for` 循环彻底切换到 UTF-8 字节长度模型，关闭陈年挂账 `D170`。
- **跑完解锁：** 标准库 `std.str` 全部 5 个子单元、`std.path` 与 `std.codec`。

#### 第 3 单：`T-20261202-builtin-prep-3` —— 序列原地交换、切片元素级冻结漏洞收口、`SlotBuf` 原地修改与 `[]T`/`[N]T` 扩展 Trait 分派（`P-37` 全案收官）
- **做什么：**
  1. 给 `Vec`/`[]T`/`[N]T` 补齐零析构 `.swap` 与内联可写借出 `.as_mut_slice`（`.as_slice` 维持跟随宿主可变权限不打 `!ro`，为误写 `mut v.as_slice()` 加上 `AF1` 诊断提示），修好 `[N]T` 切片不回写原数组的 `D336`；
  2. 落地单点切片下标四类载体 `elemFrozen` 双向冻结法则，彻底堵死经可变切片覆写元素导致内层视图或借用悬垂的 `D335`/`D337` 漏洞；
  3. 给 `SlotBuf` 补上 `set`/`swap_slots`/`clear` 与**仅限已占用槽位**的读写下标（让 `HashMap.modify` 零搬移且抛故障不丢元素），堵上只读下标被 `mut` 借出的 `D338` 后半；
  4. 回填 `arena.jni` 子切片真值，打通 `[]T`/`[N]T` 扩展 Trait 点调用、默认方法查找与 `mod.fn` 函数值发射（`D341`）。
- **跑完解锁：** 标准库 `std.slice`、`std.rand` 与 `std.collections` 全部 7 个核心容器，`P-37` 全案收官！

#### 开跑

在与 `B-20261201-jrt-profiler-a1` 错峰的干净窗口推送基准后，运行 `node tools/orchestrator.ts run B-20261202-builtin-prep`。

#### 详细文档链接
- 交接单：[T-20261202-builtin-prep-1.md](../../../handoff/T-20261202-builtin-prep-1.md)、[T-20261202-builtin-prep-2.md](../../../handoff/T-20261202-builtin-prep-2.md)、[T-20261202-builtin-prep-3.md](../../../handoff/T-20261202-builtin-prep-3.md)
- 提案：[builtin_stdlib_foundation_supplement_proposal.md](../../../design/specs/proposal/builtin_stdlib_foundation_supplement_proposal.md)（`P-37 v2`）

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261202-builtin-prep-1 · Builtin-Prep-1：整数位指令与安全 abs（isize.unsigned_abs -> usize、旋转 u32）、浮点 IEEE 754 数学内建（修 jrt round/min/clamp）、Vec.extend_from_slice 与 D338 内建泛型约束校验（关 BG4、BG5）

- **结论**：进行中（当前阶段：第 0 步：写设计卡）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-1.md) · [交接单](../../../handoff/T-20261202-builtin-prep-1.md) · [详细流水](runs/T-20261202-builtin-prep-1.md)
- **需你留意的任务事项**：无。

#### T-20261202-builtin-prep-2 · Builtin-Prep-2：字符串 UTF-8 只读字节视图 as_bytes(!ro)/from_utf8*、BI1 方案 C 下沉 9 项高频方法、char 编解码与根治 D170（含 gen.ts forStmt 与 ArenaStr.len；关 BG2、D170）

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-2.md) · [交接单](../../../handoff/T-20261202-builtin-prep-2.md) · [详细流水](runs/T-20261202-builtin-prep-2.md)
- **需你留意的任务事项**：无。

#### T-20261202-builtin-prep-3 · Builtin-Prep-3（P-37 收官）：序列 swap/as_mut_slice（留观 AF1）、切片 elemFrozen 根治 D335/D337、[N]T 回写 D336、SlotBuf 已占用槽读写下标、arena 子切片与 D341 扩展 Trait 分派（关 BG1、BG3、BG6、D335～D338、D341）

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261202-builtin-prep-3.md) · [交接单](../../../handoff/T-20261202-builtin-prep-3.md) · [详细流水](runs/T-20261202-builtin-prep-3.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
