# 批次 `B-20261127-formal-b1-gc-rc-guard` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-formal-b1-gc-rc-guard | S2.4/S2.5 形式化先行：GcRcGuard.tla 协议穷举、5 刀撤回变异与轨迹导出（B1） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261127-formal-b1-gc-rc-guard | [交接单](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md) · [流水](runs/T-20261127-formal-b1-gc-rc-guard.md) |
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

本批次是 [形式化验证线与主线开发管线协同设计](../../../design/tools/formal_pipeline_integration_design.md) 阶段 B 第一单 **`B1`**（你 2026-11-27 拍板 Q5：在 `S2.4` 开工前先让形式化跑通实战）。前置阶段 A 的 `A1`、`A2`（`tools/formal_check.ts` `X1`–`X6` 门禁）现已全部验收合入 `develop`，本批次将直接在真实 `X6` 门禁下端到端跑通。

**环境前置：** 远端 Linux 编排机已在 `A2` 期间配妥 OpenJDK 21 + `~/.local/share/tla/tla2tools.jar`（`~/.config/jenny/formal_env.sh` 导出 `TLA2TOOLS_JAR`；若另放置免 JVM 单文件 `tlc` 则优先走原生二进制）；启动后台编排前确认当前 shell 已加载 `~/.config/jenny/formal_env.sh`（或 `.bashrc` 新会话）即可。

#### 任务：`T-20261127-formal-b1-gc-rc-guard` —— 在写 `S2.4`/`S2.5` 代码前先把 GC 引用计数与 `KA`/`KB` 守卫状态机跑透

- **要解决什么问题？** `S2.4`（统一引用计数、`RC_MAX` 溢出回滚、C15 弱引用表）与 `S2.5`（经共享路径定位最后 `gc` 对象 $O$ 的 `KA` 保活与 `KB` 读写冲突回滚）交错边界极易出现“溢出/冲突抛错后残留半途计数”或“别名覆写导致悬垂”返工。
- **打算怎么改？**
  1. 用百余行 `GcRcGuard.tla` 建立有限状态机模型，由 `formal_check.ts check --mode tla`（`X6`）驱动 TLC 100% 穷举所有交错状态；
  2. 按 `A2` 固化的 `mutations.json`（v1）格式内置 5 刀撤回变异（漏 `KA`、漏 `KB`、漏冲突回滚、漏溢出回滚、漏弱表代际推进），确认每一刀都能被不变量当场抓红；
  3. 通过确定性纯 Node 导出脚本 `formal/tla/export_traces.ts`（接入 `formal_check.ts sync` 零漂移校验）导出代表见证与故障边界序列 `formal/vectors/gc_rc_guard_traces.json`，并整理一份直接给 `S2.4`/`S2.5` 第 0 步设计卡对账用的必做防线清单。

#### 详细文档链接
- 交接单：[T-20261127-formal-b1-gc-rc-guard.md](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md)
- 总体设计：[formal_pipeline_integration_design.md](../../../design/tools/formal_pipeline_integration_design.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 12:27:09 +09:00）

- **做了什么**：已完成 B1 形式化建模的第 0 步方案设计并提交任务日志：逐条核对现行 GC 规范、排雷拍板与 A2 门禁契约后，确认协议无规范空白或矛盾，敲定了覆盖引用计数溢出、C15 弱表防 ABA、共享路径 KA/KB 守卫与可空窄化的 TLA+ 小世界模型、5 刀撤回变异和 20 条供后续运行时复放的公开观测轨迹。本单仅触及形式化目录与任务文档，不改编译器源码，并列出 3 项有明确规范依据的建模细节请验收线在第 0 步核对确认。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 10m24s · 测试耗时 0s · Token 377.9k（in 314.1k / out 63.8k / think 45.7k / cache 2.77M） · 1 轮
- **相关产出**：提交 `4dd0f7a4` · [docs/log/tasks/T-20261127-formal-b1-gc-rc-guard.md](../../../log/tasks/T-20261127-formal-b1-gc-rc-guard.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 12:30:35 +09:00）

- **做了什么**：这一步只审实施方的建模方案，还没开始写代码。方案把 GC 引用计数、计数溢出回滚、弱引用代际防 ABA、共享路径 KA 保活加 KB 读写互斥都映射成了 TLA+ 动作和不变量。我逐条对过 next/03、core/02、runtime/04 的相关条款，没发现与规范矛盾的地方，5 刀撤回变异的设计也能被现有 X6 门禁正确判定。方案可以放行，但有一个缺口需要补上：“回滚干净”这条不变量只是把其他不变量拼在一起，自己查不出任何新问题。我要求编码时改成真正检查“出故障那一步状态原样不变”，另外补了不变量排列顺序、幽灵字段、轨迹接口的几条细化要求。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m20s · 测试耗时 0s · Token 799.9k（in 20 / out 18.8k / think 13.9k / cache 670.4k） · $1.40 · 13 轮
- **相关产出**：提交 `69b25073` · [docs/handoff/T-20261127-formal-b1-gc-rc-guard.md](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md)

#### 步骤 3：编码与自检（2026-11-28 13:11:52 +09:00）

- **做了什么**：已完成 B1 形式化建模与轨迹导出并全部通过自检：主模型在有界小世界穷举了 35 万余个可达状态，零违例、零死锁，并用独立动作性质验证了故障回滚零脏状态；五刀撤回变异全部精准触发预期不变量红警，20 条供后续运行时复放的公开观测轨迹经官方同步命令生成且两次导出逐字节一致。全量回归与预检九项门禁全部通过，工作区洁净，现移交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 41m15s · 测试耗时 0s · Token 261.6k（in 173.8k / out 87.8k / think 34.3k / cache 15.81M） · 2 轮
- **相关产出**：提交 `fe835165` · [docs/log/tasks/T-20261127-formal-b1-gc-rc-guard.md](../../../log/tasks/T-20261127-formal-b1-gc-rc-guard.md) · [docs/handoff/T-20261127-formal-b1-gc-rc-guard.md](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md)

#### 步骤 4：主控预检与全量回归（2026-11-28 13:20:53 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261127-formal-b1-gc-rc-guard。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m56s
- **相关产出**：提交 `411777f8`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-11-28 13:40:34 +09:00）

- **做了什么**：这一单在写 GC 代码之前，先用 TLC 把引用计数、弱引用和借用守卫的协议穷举了一遍，并导出 20 条标准轨迹，供 S2.4/S2.5 回放。我自己复跑了一遍，状态数与实施方报的完全一致；又额外拆掉 10 处防线做变异，模型每次都能报错，说明它确实在检查这些规则。模型和现行 GC 规范逐条对过，没有发现自造规则，也没有规范矛盾，所以判通过。另有几条提醒留给后续：S2.4 要补一个不带守卫的计数溢出单测；S2.5 要补“先保活、后登记访问”顺序的定向用例。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m32s · 测试耗时 14m3s · Token 3.39M（in 56 / out 25.0k / think 10.3k / cache 3.21M） · $2.38 · 31 轮
- **相关产出**：提交 `231b2357` · [docs/tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md](../../../tests/2026-11-28_formal_b1_gc_rc_guard_acceptance.md) · [docs/handoff/T-20261127-formal-b1-gc-rc-guard.md](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md)

#### 步骤 6：合入本地 develop 并关闭（2026-11-28 13:40:36 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（a0f91fcd，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `a0f91fcd`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-formal-b1-gc-rc-guard · S2.4/S2.5 形式化先行：GcRcGuard.tla 协议穷举、5 刀撤回变异与轨迹导出（B1）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h23m（Agent 1h0m + 测试 23m）
- **累计 Token 与费用**：agy 639.5k · claude 4.19M ($3.77)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-formal-b1-gc-rc-guard.md) · [交接单](../../../handoff/T-20261127-formal-b1-gc-rc-guard.md) · [详细流水](runs/T-20261127-formal-b1-gc-rc-guard.md)
- **需你留意的任务事项（共 8 项）**：
  - formal/tla/export_traces.ts 不在 tools/tsconfig.json 的 include 范围内，已单独执行严格 tsc --noEmit --erasableSyntaxOnly 确认 0 错误，后续改动该目录脚本需留意同步自检。
  - 在 2 槽小世界下 T05–T07 触顶 RC_MAX=4 借用了 KA 守卫，已将其 targetSlice 标为 S2.5 并对 S2.4 的 10 条轨迹加失败关闭零守卫断言，S2.4 另配无守卫直达上限单测即可。
  - runtime/04 §2.2 第 1 条所写 rc 归零时检出活跃 KB 在 W2-2 协议下属不可达的纵深防御分支，本单通过 M1 撤回 KA 验证缺失保活时确会触发悬垂访问（Inv_GuardNeverDangles 违例）。
  - T05–T07 已从第 0 步的 S2.4 改标为 S2.5：2 槽小世界里不借助守卫时 rc 最多到 3，达不到 RC_MAX=4，所以 S2.4 消费的 10 条向量里没有无守卫的 REFCOUNT_OVERFLOW，S2.4 需另写单测。
  - 门禁覆盖面提醒：next/03 §8.6 规定的 KA 先于 KB 获取次序，没有任何不变量或轨迹锁住（对调后只改变报出的故障码），S2.5 需补定向用例。
  - export_traces.ts 自己生成诱捕 cfg，smallWorld 常量写死在脚本里，WeakCreate 的对称约简也写死了 ws=2；以后改 GcRcGuard.cfg 小世界参数时，这三处要一起改。
  - 模型的 gen 退役时机是“到达 GenMax 后再死亡一次才退役”，与 next/03 §5.3 在安全上等价（变异 A8 已验证）；实现时按 gen==上限即退役落地。
  - README §2.3 标为“提交态实测”的耗时其实来自工作区，导出副本耗时写在任务日志里；状态数和反例步数两边一致，验收线也复跑核实过。
<!-- ORCH:END:human_summary -->
