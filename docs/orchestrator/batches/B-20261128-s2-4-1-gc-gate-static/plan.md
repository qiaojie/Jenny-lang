# 批次 `B-20261128-s2-4-1-gc-gate-static` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-4-1-gc-gate-static | S2.4-1 放开 gc 族门禁，补全定型与静态规则（Q1～Q6、Q10、Q11，E0208/E0213/E0215/E0335/E0353，D297、G-43 回填、G-44） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261128-s2-4-1-gc-gate-static | [交接单](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md) · [流水](runs/T-20261128-s2-4-1-gc-gate-static.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261128-s2-4-1-gc-gate-static | 完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并：S2.4-1 需落地 TreeOnly | 低 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P02 | T-20261128-s2-4-1-gc-gate-static | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“需要停下来问”写着“impact_scan 门禁一遍出现任何变化”就停单，而本单 | 低 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P03 | T-20261128-s2-4-1-gc-gate-static | 【Q5 实例化点报码】删掉设计卡 §1.2 拟新增的 POST_INST_TYPE_RULES 两行：gc_weak_nullable_redundant（E0 | 中 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P04 | T-20261128-s2-4-1-gc-gate-static | 已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7 ：S2.4-1（T-20261128-s | 中 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P05 | T-20261128-s2-4-1-gc-gate-static | 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控提示要求解冲突后“运行相关 *-check”，但没给入口：compiler/packag | 低 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P06 | T-20261128-s2-4-1-gc-gate-static | 验收线退回：R1（D315）：按实施 SOP §4.3 在任务日志设计卡和修法性质表补登 ownership_checker.ts 返回值检查里对 deref  | 中 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P07 | T-20261128-s2-4-1-gc-gate-static | 第 2 轮验收仍要求返工，未满足自动续返工条件：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：主控实测事实不达标。未自动 | 低 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
| P08 | T-20261128-s2-4-1-gc-gate-static | 【流程摩擦·claude-acceptance·独立验收与对齐基准】impact_scan 的预测对照规则有缺口：实施方的 impact-predict 是在合 | 低 | 已处理 | [issues/T-20261128-s2-4-1-gc-gate-static.md](issues/T-20261128-s2-4-1-gc-gate-static.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261128-s2-4-1-gc-gate-static | 规范裁定：完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并 | 已拍板 | 选 A：gc 与现行 handle 严格对齐 | [decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md) |
| Q02 | T-20261128-s2-4-1-gc-gate-static | 预测外影响：已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7  | 已拍板 | 选 A：确认两处 E0211 符合规范 | [decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md) |
| Q03 | T-20261128-s2-4-1-gc-gate-static | 返工上限：第 2 轮验收仍要求返工，未满足自动续返工条件 | 已拍板 | 选 A：确认 l10_generic_alias_inst.jn为并行单新合入探针，且 handle_tree_only 去除与 | [decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次是 Wave 2 `S2.4` 的第 1 单（你 2026-11-28 确认 `S2.4` 拆三单：本单 → `S2.4-2` `gc_policy` 与 `S2.4-3` `jrt` 运行时并行）。一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 120 分钟、验收 60 分钟。

#### 任务：`T-20261128-s2-4-1-gc-gate-static` —— 放开 `gc` 门禁，把 `gc` 的静态规则做全

- **要解决什么问题？** `gc T`、`gc(weak) T`、`gc dyn`、`gc fn`、`new gc` 今天整族被 `E0109` 门禁挡着。`S2.4-0` 已把规则写进规范卷（排雷两批拍板 Q1～Q11），`S2.4` 前清障单也把实例化后复查收成了一个入口，现在可以放开门禁、按规范实现检查。另有三条台账跟着关：`D297`（`gc` 接收者调不存在的方法零诊断）、`G-43`（你今天定的方案 A：经 `gc` 路径的任何位置都不能擦除为栈 `dyn`）、`G-44`（`weak()` 只对 `Boxable` 的具体类型成立）。
- **打算怎么改？** 新建 `verify/gc/` 模块集中放 `gc` 判定，内建方法一律读 `domains.jni` 登记，不另建平行表；实例化后复查只往清障单留下的规则表里加行。规则覆盖内部可变权限、`*g` 矩阵、栈 `dyn` / 栈视图禁令、指针身份判等、弱引用空值与冗余可空、方法解析顺序、`new gc fn` 捕获、显式 `own *p`，以及 `E0208` / `E0213` / `E0215` / `E0335` / `E0353` 五个码。`G-43` 同批改 next/03 §8.6 与 next/08 一句。
- **会有什么影响？** 全仓写了 `gc` 的文件诊断都会变（从 `E0109` 变成真实结果），第 0 步要逐个预测；`library/`、`benchmarks/` 不应有变化。`formal_diff` 里两条 `S2.4` 豁免随之删除。
- **不做什么？** `gc_policy`（`S2.4-2`）、`jrt` 托管堆运行时（`S2.4-3`）、`KA` / `KB` 守卫（`S2.5`）。在 `S2.4-3` 之前，`jenny run` 遇到 `gc` 会显式报“未实现”，不会静默执行（登记为临时措施）。

#### 开跑前需要你确认

拆单已确认（交接单“开跑前待用户确认”已勾选）。第 0 步可能停下来问的情况：门禁做不到整族放开、`G-44` 报码无规范依据、`E0335` 撞上 `D301`、规模评估认为还要再拆。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-s2-4-1-gc-gate-static`。

#### 详细文档链接
- 交接单：[T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)
- 台账：[`D297`](../../../ledger/compiler.md#d297)、[`G-43` / `G-44`](../../../ledger/spec_gap_ledger.md)
- 依据：[排雷文档](../../../plan/archive/2026-11-26_wave2_gc_readiness.md) §6、§9.2

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-11-28 15:40:59 +09:00）

- **做了什么**：第 0 步设计卡和全链路摸底已经完成并提交，把托管堆门禁放开涉及的模块拆分、所有权与定型规则、影响面预测和失败关闭防线都盘清楚了。现在唯一卡住必须请您拍板的是一个既有规范边界问题：TreeOnly 类型禁入托管堆（E0335）时，应该只拦实际构造/擦除，还是连泛型或具体类型标注位一起拦？这个问题正好撞上了之前给句柄留下的未决台账 D301，交接单明确要求不能自己二选一，请您选定口径后我们立刻补齐设计卡并推进复核与实施。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 19m39s · 测试耗时 0s · Token 713.1k（in 605.9k / out 107.1k / think 40.5k / cache 11.93M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-11-28 15:48:13 +09:00）

- **做了什么**：用户拍板选择 A（resume）：gc 与现行 handle 严格对齐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-11-28 15:49:32 +09:00）

- **做了什么**：已按您的裁定把托管堆的 TreeOnly 检查口径与现行句柄完全对齐并写进设计卡，所有待裁定项现已清零。第 0 步全链路摸底、模块拆分、失败关闭防线和影响面预测都已收口提交，本阶段未改动任何代码。现在可以交给独立验收线做第 0 步复核，复核通过后即可启动实现。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1m17s · 测试耗时 0s · Token 21.6k（in 15.4k / out 6.2k / think 1.2k / cache 352.2k） · 2 轮
- **相关产出**：提交 `8e38880f` · [docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 4：第 0 步独立核对（MINOR_FIX）（2026-11-28 15:53:50 +09:00）

- **做了什么**：这一步只核对实施方的开工设计，没有改代码。总体思路对：gc 相关判定集中到一个新目录，内建方法从唯一的登记源读取，不另建表；您上次拍板的 gc 与 handle 对齐也照写了。退回主要有三个原因。第一，“gc 弱引用再套可空”在泛型展开时，规范和形式化模型都要求报 E0305，设计卡写成了 E0353/E0304，而且多加了两条和现有规则重复的检查。第二，四个错误码的全名是自己编的，和登记表对不上。第三，规范回填漏了您拍板的 next/03 §8.6 删改，另外测试“五个维度”的定义也和验收规范不一致。这些都是设计卡上的修正，不涉及新的语言裁定，退回实施方重写一次即可。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m15s · 测试耗时 0s · Token 4.11M（in 66 / out 26.9k / think 15.7k / cache 3.92M） · $2.65 · 35 轮
- **相关产出**：[docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 5：第 0 步：触点扫描与设计卡（2026-11-28 15:59:04 +09:00）

- **做了什么**：已经按照验收核对线提出的 18 条意见和口径答复，把第 0 步设计卡逐条修订完毕并提交。这次主要纠正了弱引用泛型实例化点改沿用既有 E0305 规则、把四个诊断全名对齐到规范注册表、按交接单和验收规范重做了官方五维测试矩阵，并补齐了调用点摘要拦截、运行期借用防线清单和局部绑定报码依据。所有待裁定项和确认项都已清零，本阶段未改动代码，现在可以交回验收线做第 0 步复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 5m12s · 测试耗时 0s · Token 240.0k（in 203.4k / out 36.5k / think 8.4k / cache 899.5k） · 3 轮
- **相关产出**：提交 `a6d91b5c` · [docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 6：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 16:00:01 +09:00）

- **做了什么**：这一步复核的是实施方按上轮退回意见重写的开工设计，代码一行没动。上轮指出的 8 处问题都已改好：弱引用可空在泛型展开时改报规范要求的 E0305，并直接复用已有检查；错误码全名改成和登记表一致；您拍板的 G-43 规范删改也写进了计划；测试维度、方法分派规则、运行期拦截清单都已补全。现在没有待您拍板的事项，我补了 3 条测试方面的小提醒，就可以开始编码了。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 54s · 测试耗时 0s · Token 1.05M（in 10 / out 5.6k / think 1.7k / cache 981.6k） · $0.84 · 6 轮
- **相关产出**：提交 `efc7dc61` · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 7：编码与自检（待用户裁定）（2026-11-28 17:06:09 +09:00）

- **做了什么**：S2.4-1 全部实现与验证（regress 42/42、--catalog 309/309、9/9 撤回变异、fuzz 3000 次 0 缺陷、preflight 1～5/7/8 全过）均已完成，但在 preflight 第 6 项 impact_scan 预测比对处遇到 2 处分桶错位（退出码 2）：S2.4-0 的 2 个解析探针 `01_gc_weak_dom_node.jn` 与 `03_a16_dom_node.jn` 第 12 行 `parent.children.push(child)` 遗漏 `own`/`.clone()`，按 `core/02 §2.1` 正确报 `E0211`（由 12/10 错降为 1 错），而第 0 步预测把它们放在了 `expected_new_accept` 而非 `expected_other_change`。全仓新增拒绝为 0。推荐选 A 授权将这 2 条移入 `expected_other_change` 后即可续跑 preflight 并转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h6m · 测试耗时 0s · Token 1.75M（in 1.46M / out 293.2k / think 79.0k / cache 39.28M） · 4 轮
- **相关产出**：[docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 8：人工决策 Q2（选 A）（2026-11-28 17:08:40 +09:00）

- **做了什么**：用户拍板选择 A（resume）：确认两处 E0211 符合规范。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md)

#### 步骤 9：编码与自检（2026-11-28 17:12:50 +09:00）

- **做了什么**：S2.4-1 已全部实现并完成自检：放开了 gc 整族类型与构造门禁，落地了独立的 gc 静态验证子模块、Q1～Q6/Q10/Q11 与 E0208/E0213/E0215/E0335/E0353/D297/G-43/G-44 全部规则，并在运行期接入了随 S2.4-3 退役的失败关闭守卫 T15。按你 Q2 选 A 修正了两份 S2.4-0 历史探针的预测分桶后，全量回归 42/42、9/9 撤回变异、3000 次模糊测试（0 健全性缺陷）与 preflight 全 8 项均已全部通过，现可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 4m7s · 测试耗时 0s · Token 35.6k（in 26.0k / out 9.6k / think 2.0k / cache 941.5k） · 5 轮
- **相关产出**：提交 `f3e1e722` · [docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 10：主控预检与全量回归（2026-11-28 17:17:07 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-1-gc-gate-static。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 4m13s
- **相关产出**：提交 `837128bf`

#### 步骤 11：验收前合并基准并解冲突（1 个文件）（2026-11-28 17:18:13 +09:00）

- **做了什么**：这一步只把最新的 develop 合进了本单分支，没有做验收判断。唯一冲突在本单交接单的末尾：develop 那边加了一段“交接单勘误”，写的是 D301 裁定 A，以及 gc 的 E0335 只在构造点报、和 handle 保持一致；本分支在同一位置加了 Q1、Q2 两次拍板记录和完成汇总。两边都只是往后加内容，所以全部保留，勘误放前面，一个字没删。勘误和 Q1 选 A 说的是同一件事，不矛盾。合并后四项真值源检查都零漂移，编译器和工具的类型检查都通过，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1m4s · 测试耗时 0s · Token 679.1k（in 30 / out 4.7k / think 529 / cache 639.7k） · $0.50 · 16 轮
- **相关产出**：提交 `1b202661`

#### 步骤 12：独立验收（REWORK）（2026-11-28 17:42:42 +09:00）

- **做了什么**：gc 这部分本身做得扎实：我写了 70 多个实施方没见过的刁钻用例，gc 相关的全部报对；运行期在 gc 运行时落地前也确实拦住了，没有程序会被悄悄执行。退回是因为实施方顺手改了三处跟 gc 无关的老规则，改得都对，其中一处还修好了一个会导致内存释放后再使用的老漏洞，但日志里没写，也没加测试锁住：我把这几处改回去，测试照样全绿，将来有人重构就可能悄悄回退。这次返工只需要补测试用例和日志说明，不用改代码，编排器可以直接交回实施线。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 17m52s · 测试耗时 6m35s · Token 19.16M（in 178 / out 82.1k / think 25.4k / cache 18.83M） · $7.37 · 95 轮
- **相关产出**：提交 `e8ad0fbe` · [docs/tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md](../../../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/check/H01_g43_vec_elem_field.jn](../../../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_1_gc_gate_static_probes/check/H01_g43_vec_elem_field.jn)（共 115 个探针文件） · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 13：返工修改（第 1 轮）（2026-11-28 17:50:43 +09:00）

- **做了什么**：本轮返工零编译器源码改动，逐项收口了验收报告 R1～R4：补登并按一分支一文件锁死了三项同触点连带根本修复——D315（heap 上 return *p 读出口径）、D316（选方案 a，保留并锁死 typeSame 对 handle(own)/arena(mut)/borrow(mut) 的嵌套区分）和 Q11 的 arena 头检查，新增 8 条规范语料、4 刀撤回变异全红，推进了 D315/D316 台账并同步了日志、回测清单与返工汇总。复跑全量回归 42/42（语料 2676 条 run 2654/2654）、--catalog 309/309 与 preflight 全 8 项全部通过，现可进入返工复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m59s · 测试耗时 0s · Token 90.9k（in 66.1k / out 24.8k / think 6.4k / cache 3.22M） · 6 轮
- **相关产出**：提交 `16aeed0b` · [docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 14：主控预检与全量回归（2026-11-28 17:54:00 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-1-gc-gate-static。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m14s
- **相关产出**：提交 `19b984e4`

#### 步骤 15：验收前合并基准并解冲突（4 个文件）（2026-11-28 17:56:37 +09:00）

- **做了什么**：这一步把最新的 develop 合进了本单分支，四处冲突都是两边各自追加记录造成的，没有规范或代码语义冲突。唯一需要动手改的是一个用例编号撞车：两边都新建了 E0305-N40，保留 develop 那条，本单那条改成 N41。台账和回测清单都是两边的记录都留下、按时间排好，合并后我实际跑了一遍：语料 2692 条全部符合预期，形式化差分全绿，四项真值源检查零漂移，类型检查也没有错误，可以进入正式验收。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m34s · 测试耗时 0s · Token 7.39M（in 46 / out 12.0k / think 2.7k / cache 7.34M） · $2.00 · 24 轮
- **相关产出**：提交 `8775b838`

#### 步骤 16：人工决策 Q3（选 A）（2026-11-28 18:12:55 +09:00）

- **做了什么**：用户拍板选择 A（resume）：确认 l10_generic_alias_inst.jn为并行单新合入探针，且 handle_tree_only 去除与 E0305 叠报的冗余 E0335 符合预期；请仅将其补入 impact-predict 的    expected_other_change 并在任务日志补记该行去叠报说明后重过 preflight 进入复核。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md](decisions/T-20261128-s2-4-1-gc-gate-static_Q3.md)

#### 步骤 17：返工修改（第 2 轮）（2026-11-28 18:15:38 +09:00）

- **做了什么**：已按你 Q3 选 A 完成返工 2 收口（零编译器源码改动）：将并行单 next00-matrix-sync 新合入的探针 l10_generic_alias_inst.jn 补入任务日志 impact-predict 的 expected_other_change，并在日志和交接汇总中补记 post_inst.ts handle_tree_only 去除与 E0305 叠报冗余 E0335 的说明。实跑 preflight.ts 全部 8 项均已通过（全仓可比 6136 项，预测外影响 0），工作区干净，现可进入独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m41s · 测试耗时 0s · Token 260.2k（in 253.3k / out 6.9k / think 1.9k / cache 1.21M） · 7 轮
- **相关产出**：提交 `65129a44` · [docs/log/tasks/T-20261128-s2-4-1-gc-gate-static.md](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)

#### 步骤 18：主控预检与全量回归（2026-11-28 18:19:05 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-1-gc-gate-static。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m24s
- **相关产出**：提交 `f7ec575e`

#### 步骤 19：独立返工复核（PASS_WITH_NOTES）（2026-11-28 18:30:00 +09:00）

- **做了什么**：这一轮实施方没有改编译器代码，只是把上次指出的三处改动补上了测试和说明。我在基线上确认这 8 个新测试都报红，在新版本上都通过；再把那三处逐一改回去，新测试都能当场报红，说明确实锁住了。上一轮写的 71 个刁钻用例在合并最新 develop 后重跑也全部通过，所以这一单可以收尾。顺带修好的两个老问题（其中一个会导致内存释放后再使用）随本单一起关闭。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m11s · 测试耗时 7m41s · Token 6.54M（in 36 / out 17.6k / think 2.5k / cache 6.48M） · $2.01 · 19 轮
- **相关产出**：提交 `5e522bf9` · [docs/tests/2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md](../../../tests/2026-11-28_s2_4_1_gc_gate_static_acceptance_rework.md) · [docs/handoff/T-20261128-s2-4-1-gc-gate-static.md](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md)
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-s2-4-1-gc-gate-static · S2.4-1 放开 gc 族门禁，补全定型与静态规则（Q1～Q6、Q10、Q11，E0208/E0213/E0215/E0335/E0353，D297、G-43 回填、G-44）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h48m（Agent 2h16m + 测试 31m35s）
- **累计 Token 与费用**：agy 3.11M · claude 38.93M ($15.38)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-s2-4-1-gc-gate-static.md) · [交接单](../../../handoff/T-20261128-s2-4-1-gc-gate-static.md) · [详细流水](runs/T-20261128-s2-4-1-gc-gate-static.md)
- **需你留意的任务事项（共 24 项）**：
  - 业务裁定补记（用户决策 Q1 / D301 选 A）：E0335 在 gc 宿主上的检查粒度与现行 handle 严格对齐，具体非泛型类型标注位统一留待 D301 收口。
  - 业务裁定补记（用户决策 Q2 选 A）：确认 S2.4-0 两份仅解析探针（01_gc_weak_dom_node.jn、03_a16_dom_node.jn）第 12 行 parent.children.push(child) 报 E0211 符合 core/02 §2.1，已在 impact-predict 移至 expected_other_change（不改历史探针与编译器行为）。
  - 连带根本修复同源小漏洞（SOP §4.3）：new handle own p（p: heap T）遗漏 E0515 已随 Q11 在同入口一并根本修复并提示改写 own *p。
  - 形式化差距表 formal_diff.gaps.json 净减 4 条 compiler_lags（S2.4 2 条 + D126 2 条），E42 保持 predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=10)，未改任何向量。
  - 新登记临时措施 T15（docs/ledger/compiler.md）：gen.ts 复用 Unsupported 通道拦截运行期 gc 用法（覆盖 dependencyInputs，豁免 TypeQueryExpr），exec_tests #108 锁死，计划随 S2.4-3 退役。
  - next/08 E0213 判定列口径漏写 TreeOnly 提醒：本单严格以 next/03 §11 第 2 条（MayContainStrongGc ∨ TreeOnly）为准实现。
  - Q4 维 ④ 语料替换说明：局部声明 trait Eq 触发 E0317（内建 trait 禁止重定义），按第 0 步核对补充改落合法成对同构探针 E0515-P44（本地 struct Item vs 跨包 a.Item）。
  - 既有占位语料与 type_identity_tests.ts T4-M4 已将占位 gc 迁至 shared 并更新头注释。
  - 合并带入的基准交接单勘误要求：gc 宿主在具体类型位置（如 struct 字段 gc Cache）本单不报 E0335；如果写了锁现状的零诊断正例，语料头要注明“随 D301 收口单改为 E0335”，任务日志“需留意事项”也要列出。正式验收时需核对本单语料与日志是否满足这条。
  - 基准把 docs/ledger/compiler.md 里的 D301 更新为“已裁定 A，收口单排在 S2.4-1 合入后”，与本单 T15/D297/D126 条目不冲突，无撞号。
  - 连带根本修复补登与补锁（R1 / D315）：ownership_checker.ts 返回值检查对 deref 改走 copyPlace 同步修掉基线 heap 误拒与 [UAF]，已补 E0211-P17/N94 锁死并将 D315 推进至待验收。
  - 连带根本修复补登与补锁（R2 选 a / D316）：保留 compat.ts typeSame 对 handle(own)/arena(mut)/borrow(mut) 的嵌套区分，已按一分支一文件补 E0345-N411～N415 锁死并将 D316 推进至待验收。
  - 连带根本修复补登与补锁（R3 / Q11 arena 头）：确认 checkNewRefOwnPayloadBoxable 同步修正基线 new arena(a) own p 放行，已补 E0515-N71 锁死。
  - 上游 merge 带入的 MEMORY.md §1 刚好 8.0 KB 导致 docs_audit 体积项提示（本单未改动 MEMORY.md，核心文档失效链接 0/168）。
  - 基准的 T-20261128-next00-matrix-sync 也新建了 E0305-N40，与本单用例撞号；本单 gc(weak) 泛型别名用例已顺延为 E0305-N41，本单文档中没有引用旧编号。
  - 合并后实测：规范语料 2692 条，run 2670/2670、gap 18、known 4；E42 compiler_lags=16、formal_lags=0（本单删去 4 条 compiler_lags，基准把 FM01 清零，两者叠加）；已写进回测清单 E16 / E42。
  - 业务裁定补记（用户决策 Q3 选 A）：并行单 next00-matrix-sync 新探针 l10_generic_alias_inst.jn 落入 otherChange 是因 post_inst.ts handle_tree_only 跳过 TypeDyn/TypeFn 去除与 E0305 叠报的冗余 E0335（拒绝结论不变），已补入 impact-predict 的 expected_other_change 并在日志补记。
  - 连带根本修复补登与补锁（返工 1 R1～R3）：D315（E0211-P17/N94）、D316 选 a（E0345-N411～N415）与 Q11 arena 头（E0515-N71）均已锁死并推进 D315/D316 台账至待验收。
  - 合并基准时本单语料 E0305-N40 与基准同号用例撞号，本单用例已顺延为 E0305-N41。
  - 本单顺带修好的两处基线问题随本单关闭：D315（heap 上 return *p 读出口径，基线在 own p: heap U 上放行，运行期 UAF）和 D316（嵌套位置的 handle(own) / borrow(mut) / arena(mut) 与不带参数的版本被当成同一类型），均已验收。
  - post_inst 的 handle_tree_only 对 dyn / fn 内层不再叠报 E0335，只保留 E0305，已按用户决策 Q3 确认。
  - T15 运行期失败关闭仍在用，等 S2.4-3 的 gc 托管堆运行时落地后退役；本单正例一律 exec: skip。
  - D317（(*p).m(...) 同名冲突提示的覆盖面）仍开放，留在 Minor 清债池；next/08 的 E0213 判定列漏写 TreeOnly，仍待规范清债。
  - 具体非泛型类型位的 gc 宿主 E0335 按用户裁定 A，与 handle 一起留给 D301 收口单。
- **流程摩擦（供后续优化流程，共 3 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“需要停下来问”写着“impact_scan 门禁一遍出现任何变化”就停单，而本单的目标正是放开 gc 门禁，默认模式下用到 gc 的文件诊断必然改变（交接单 §4 第 6 条本身也要求逐个预测这些变化），两条要求互相矛盾；本轮按更具体的 §4 第 6 条裁断为“出现预测之外的变化才停单”，并写进 step0_notes。建议交接单模板对放开门禁类任务改用这一措辞。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控提示要求解冲突后“运行相关 *-check”，但没给入口：compiler/package.json 只有 typecheck 脚本，根目录也没有 package.json；最后从 spec_change_sop.md 查到要用 node src/jenny.ts <name>-check 在 compiler/ 下运行，才跑成 grammar/diag/attr/builtin 四项检查。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】impact_scan 的预测对照规则有缺口：实施方的 impact-predict 是在合并基准之前写的，主控却在合并最新基准之后才跑 impact_scan。基准里并行单新增的探针 l10_generic_alias_inst.jn 受本单改动影响，实施方事先不可能列进预测；现行规则也没有“合并后对基准新增文件重新预测”的口径，只能整轮退回，再走一次用户决策（Q3）补登。
<!-- ORCH:END:human_summary -->
