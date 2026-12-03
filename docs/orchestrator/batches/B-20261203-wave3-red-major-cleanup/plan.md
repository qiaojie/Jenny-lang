# 批次 `B-20261203-wave3-red-major-cleanup` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261203-jrt-fault-teardown-fixes | 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19 | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 3/7） | orch/T-20261203-jrt-fault-teardown-fixes | [交接单](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md) · [流水](runs/T-20261203-jrt-fault-teardown-fixes.md) |
| T-20261203-controlflow-consume-fixes | 根治 D359～D362（控制流消费与 gen.ts 4 条 🔴 Major）及全 BcExpr 消费核对 | T-20261203-jrt-fault-teardown-fixes | agy-code → claude-acceptance | 待开工 | 待指派 | 排队，等依赖进入基准（进度 0/7） | orch/T-20261203-controlflow-consume-fixes | [交接单](../../../handoff/T-20261203-controlflow-consume-fixes.md) · [流水](runs/T-20261203-controlflow-consume-fixes.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261203-jrt-fault-teardown-fixes | 已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条：本单（T-20261203-jrt-f | 高 | 已处理 | [issues/T-20261203-jrt-fault-teardown-fixes.md](issues/T-20261203-jrt-fault-teardown-fixes.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261203-jrt-fault-teardown-fixes | 健全性红线：已完成 D352～D358 全部 7 条 🔴 Major 的四簇单一入口根本修复（并全部落实第 0 步核对补充 9 条 | 已拍板 | 选 A：按推荐 | [decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md](decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批解决什么问题**：一次性清零 Wave 3 `S2.8-Z` 出口前与切片模型无关的全部 **11 条开放 🔴 Major** 与在用临时措施 **`T19`**（剩余第 12 条 `D367` 由同期推进的 [`P-38`](./../../../design/specs/proposal/explicit_mut_slice_proposal.md) 显式 `mut []T` 提案从结构上消灭）：
  1. **第 1 单 [`T-20261203-jrt-fault-teardown-fixes`](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)**：根治 `fuzz --gc-fault` 挖出的 7 条运行时/故障拆除红牌（`D352` 影子帧提前弹栈、`D353` `inFlightOwners` 漏记 `rc`、`D354` `stackbuf` 泄漏、`D355` `Vec`/`SlotBuf` `buf` 泄漏、`D356` 钩子抛故障跳第 2 阶段合成析构、`D357` `gc? fn.take()` `illtyped`、`D358` 围栏覆写冲突泄漏右值），并退役 `T19` 让 `checkFaultLeaks` 故障后置泄漏守卫全量默认生效；
  2. **第 2 单 [`T-20261203-controlflow-consume-fixes`](../../../handoff/T-20261203-controlflow-consume-fixes.md)**：在第 1 单全量默认开启故障后置泄漏守卫的更强基线上，根治 `D342` 第 0 步扫出的 4 条前端/降级红牌（`D359` `PropagateExpr` `o?`/`r?.n`、`D360` 嵌套无分号丢弃块尾、`D361` `val` 解构临时宿主与壳宿主绕检、`D362` `CatchExpr` 栈 `dyn` 临时），并做完剩余 `BcExpr` 消费核对表（第 0 步如遇 `D361`/`D362` 规范解读二选一，将停下报 `NEED_HUMAN` 请您拍板）。
- **并发安全性**：两单串行避免在 `gen.ts`、`compiler.md`、`regression_catalog.md` 上并发冲突；与手动单 [`T-20261203-p38-mut-slice-redteam-review`](../../../handoff/T-20261203-p38-mut-slice-redteam-review.md)（`P-38` 独立红队评审）100% 零文件重叠，推送 `develop` 后可立刻并行开跑。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261203-jrt-fault-teardown-fixes · 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-04 00:04:04 +09:00）

- **做了什么**：第 0 步已在干净基线副本上全部复现了 7 条运行时与 GC 审计红牌，也实测确认全量默认开启故障后置泄漏检查不会误伤任何既有合法用例。扫描还顺手抓出两处同根漏洞：用户析构钩子抛故障时没先把钩子自己的栈帧收干净，以及函数返回中途出错时漏析构已算好的返回值，已一并收进四套统一入口方案里根治。本单没有需要您拍板的规范分歧，设计卡已提交，交由验收线核对放行后即可开始编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 18m39s · 测试耗时 0s · Token 443.1k（in 350.8k / out 92.3k / think 62.7k / cache 10.95M） · 1 轮
- **相关产出**：提交 `92b6235b` · [docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-04 00:08:28 +09:00）

- **做了什么**：实施方要修 7 个运行时在“出故障后收拾现场”时的漏洞，这一步只交了设计方案。我对照规范和现有代码逐条核查：方案把影子帧弹出、栈缓冲回收、钩子出错后继续析构剩余字段这几件事都收归到同一个入口，没有另起炉灶，也符合规范里“钩子出错后剩余字段照常析构、第二次出错立即升级为致命故障”的口径。查出一处小遗漏：`Vec.insert` 也会接管调用方交来的值，写检查失败时同样会泄漏，方案清单里没列。另有几处需要补测试的边角，都写进了补充要求，可以直接开工编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m18s · 测试耗时 0s · Token 3.65M（in 78 / out 24.7k / think 15.6k / cache 3.50M） · $2.20 · 41 轮
- **相关产出**：提交 `3eaf4ee1` · [docs/handoff/T-20261203-jrt-fault-teardown-fixes.md](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 3：编码与自检（待用户裁定）（2026-12-04 00:52:59 +09:00）

- **做了什么**：本单目标的 7 条运行时故障拆除与 GC 审计红牌问题已经全部根本修复，临时开关也已彻底退役，全套回归与 3 轮 3000 次故障压力测试均取得零缺陷并通过全部自检。只是在补跑常规模糊测试时，意外撞出一条原基线就存在、属于所有权检查器范围的新红牌问题（已登记为 D371 并确认与本单改动无关）。按交接要求先停下向您汇报，建议将 D371 另开高优单处理、放行本单进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 44m30s · 测试耗时 0s · Token 1.01M（in 880.5k / out 129.9k / think 38.6k / cache 22.87M） · 2 轮
- **相关产出**：[docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md) · [docs/handoff/T-20261203-jrt-fault-teardown-fixes.md](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md)

#### 步骤 4：人工决策 Q1（选 A）（2026-12-04 00:54:02 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md](decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261203-jrt-fault-teardown-fixes · 根治 D352～D358（jrt 故障拆除与 GC 审计 7 条 🔴 Major）并退役 T19

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 1h7m（Agent 1h7m + 测试 0s）
- **累计 Token 与费用**：agy 1.45M · claude 3.65M ($2.20)
- **详细文档**：[任务日志](../../../log/tasks/T-20261203-jrt-fault-teardown-fixes.md) · [交接单](../../../handoff/T-20261203-jrt-fault-teardown-fixes.md) · [详细流水](runs/T-20261203-jrt-fault-teardown-fixes.md)
- **需你留意的任务事项**：无。

#### T-20261203-controlflow-consume-fixes · 根治 D359～D362（控制流消费与 gen.ts 4 条 🔴 Major）及全 BcExpr 消费核对

- **结论**：进行中（当前阶段：排队，等依赖进入基准）。
- **总耗时拆解**：0s
- **累计 Token 与费用**：暂无遥测记录
- **详细文档**：[任务日志](../../../log/tasks/T-20261203-controlflow-consume-fixes.md) · [交接单](../../../handoff/T-20261203-controlflow-consume-fixes.md) · [详细流水](runs/T-20261203-controlflow-consume-fixes.md)
- **需你留意的任务事项**：无。
<!-- ORCH:END:human_summary -->
