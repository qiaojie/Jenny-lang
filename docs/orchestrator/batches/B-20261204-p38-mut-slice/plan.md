# 批次 `B-20261204-p38-mut-slice` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261204-p38-1-mut-slice-core | P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1） | — | agy-code → claude-acceptance | 实施中 | 实施中 | 第 0 步：核对设计卡（进度 2/7） | orch/T-20261204-p38-1-mut-slice-core | [交接单](../../../handoff/T-20261204-p38-1-mut-slice-core.md) · [流水](runs/T-20261204-p38-1-mut-slice-core.md) |
| T-20261204-p38-2-jrt-oracle-and-formal | P-38 第 2 步收官：jrt 独占标签栈预言机（EXCLUSIVE_VIOLATION）、四微矩阵双轨全锁、formal E42 同步与编码知识包刷新 | T-20261204-p38-1-mut-slice-core | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261204-p38-2-jrt-oracle-and-formal | [交接单](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md) · [流水](runs/T-20261204-p38-2-jrt-oracle-and-formal.md) |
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

- **这批解决什么问题**：完整落地 2026-12-04 整案拍板（`P38-Q1`～`Q16` 全选 `A`）并签发开工许可（附录 G）的 A 级语言变更提案 **[`P-38 v2.2`（显式只读切片 `[]T` 与独占可变切片 `mut []T`）](../../../design/specs/proposal/explicit_mut_slice_proposal.md)**，拆为 2 单串行、零中间撕裂态：
  1. **第 1 单 [`T-20261204-p38-1-mut-slice-core`](../../../handoff/T-20261204-p38-1-mut-slice-core.md)**（带第 0 步）：同批切换 10 卷规范、`scalars.jni`/`vec.jni`/`arena.jni` 与四个 `*-sync` 生成物；落地 LL(3) 解析、`IsExclusiveView` 泛型禁令（`E0515`）、存储 `Origin`（含保留块寿命的 `arena_local:m@seq`）+ 借链 `Loan` 双轨检查器、统一祖先冲突原则、16 类流向表与后代转移 `cur = t`、同批修 `mut dyn`、统一调用点 `Q3=3A`、`arena(mut) []T.get_mut()` `active_slice_muts` 全入口反向求交一等化、迁出 4 项非切片职责并整块拆除 `!ro`/`!ef`、`gen.ts` 视图 `OwnExpr` 对齐 `D114`、全仓语料与 `std` 接口清单 18 签名迁移，记录 `Q14` 内层块实测处数。一次性关闭 **4 条 🔴 Major（`D367`、`D369`、`D370`、`D371`）与观察项 `AF1`**；
  2. **第 2 单 [`T-20261204-p38-2-jrt-oracle-and-formal`](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)**（带第 0 步，依赖第 1 单）：登记可恢复运行期故障 `EXCLUSIVE_VIOLATION` 并落地 `jrt` 独占借用标签栈预言机（含故障拆除弹栈，接入 `E46` 与 `fuzz`），固化四张微矩阵全量用例与附录 A.9 `Q01`～`Q13` 双轨（`mut []T` + `mut dyn`）探针，同步 `formal/` `E42` 证明与向量，并同步刷新 `.agents/skills/jenny-coding/SKILL.md` 与 `benchmarks/eval/jenny_syntax_card.md`（收口 `Phase 1.1-G4a`）。
- **开跑前置提醒（防大面积合并冲突）**：当前在跑批次 `B-20261203-wave3-red-major-cleanup` 第 2 单 [`T-20261203-controlflow-consume-fixes`](../../../handoff/T-20261203-controlflow-consume-fixes.md) 同样会修改 `ownership_checker.ts`、`borrow_cfg/`、`gen.ts` 与 `compiler.md`——**强烈建议等该单验收合入本地 `develop` 并推送 `origin/develop` 后，再启动本批次 `node tools/orchestrator.ts run B-20261204-p38-mut-slice`**！

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261204-p38-1-mut-slice-core · P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 09:36:20 +09:00）

- **做了什么**：本轮完成了显式可变切片与双轨借用追踪改造的第 0 步全仓摸底与结构设计卡，未改动任何实现代码。我们把规范、编译器前端到运行期、内建蓝图、语料库和回归门禁的所有改动触点逐一理清，核实了全部 18 类 arena 读写入口都会收敛到统一的运行期门禁，并把既有历史探针与归档文件的影响清单提前实测预测完毕。全部 16 项语言规则拍板和最后一项残余问题都已闭环，没有需要用户再裁定的新分歧，只有 4 项工程口径留请验收线在核对阶段确认，已具备进入第 0 步核对的条件。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 17m10s · 测试耗时 0s · Token 680.3k（in 598.2k / out 82.1k / think 23.7k / cache 13.92M） · 1 轮
- **相关产出**：提交 `7db65bb2` · [docs/log/tasks/T-20261204-p38-1-mut-slice-core.md](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261204-p38-1-mut-slice-core · P-38 第 1 步：显式 []T / mut []T、双轨 Origin+Loan、同批修 mut dyn、arena active_slice_muts 与全仓迁移（关 D367/D369/D370/D371/AF1）

- **结论**：进行中（当前阶段：第 0 步：核对设计卡）。
- **总耗时拆解**：总 17m10s（Agent 17m10s + 测试 0s）
- **累计 Token 与费用**：agy 680.3k
- **详细文档**：[任务日志](../../../log/tasks/T-20261204-p38-1-mut-slice-core.md) · [交接单](../../../handoff/T-20261204-p38-1-mut-slice-core.md) · [详细流水](runs/T-20261204-p38-1-mut-slice-core.md)
- **需你留意的任务事项**：无。

#### T-20261204-p38-2-jrt-oracle-and-formal · P-38 第 2 步收官：jrt 独占标签栈预言机（EXCLUSIVE_VIOLATION）、四微矩阵双轨全锁、formal E42 同步与编码知识包刷新

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261204-p38-2-jrt-oracle-and-formal.md) · [交接单](../../../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md) · [详细流水](runs/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
