# 批次 `B-20261128-s2-4-2-gc-policy` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261128-s2-4-2-gc-policy | S2.4-2 gc_policy 三档策略：[build] 与 CLI、E0514 / E0520、强引用类型图 SCC 与 W0308（P-04 第 1 步收尾） | — | agy-code → claude-acceptance | 实施中 | 待验收 | 独立验收与对齐基准（进度 5/7） | orch/T-20261128-s2-4-2-gc-policy | [交接单](../../../handoff/T-20261128-s2-4-2-gc-policy.md) · [流水](runs/T-20261128-s2-4-2-gc-policy.md) |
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

本批次是 Wave 2 `S2.4` 第 2 单，一单，实施 **`gemini-4-neon-high`**，独立验收 **`opus-high`**；带第 0 步，实施 90 分钟、验收 60 分钟。`S2.4-1` 已合入，可开跑；与 `S2.4-3` 并行。

#### 任务：`T-20261128-s2-4-2-gc-policy` —— 让 `gc_policy` 三档策略真正生效

- **要解决什么问题？** P-04 定了三档 `gc_policy`（`cyclic` 默认、`rc_only` 纯引用计数、`forbid` 禁用 `gc`），规范已随 `S2.4-0` 写好，但编译器还不认 `Tapestry.toml` 的 `[build]` 表（现在会报“未知清单表”），也没有 `forbid` 禁令和“潜在强引用环”警告。
- **打算怎么改？** 解析 `[build]` 和 `--gc-policy` / `--allow-gc-self-cycles`；`forbid` 档下根包和全部依赖里出现任何 `gc` 都报 `E0520`；构造“强引用类型图”跑 Tarjan 强连通分量：`gc ↔ handle(own)` 跨界环在所有档位报 `W0308`，纯 `gc` 环只在 `rc_only` 报（单类型自递归只是提示，可关）。第 0 步重点交代“单态化后的类型实例从哪里来”。
- **会有什么影响？** 默认 `cyclic` 下只会多出跨界环的 `W0308` 警告，不影响退出码。
- **不做什么？** 运行期环检出（`S2.7`）、`jrt` 托管堆（`S2.4-3`）、Release 裁剪（C99 后端）。

#### 开跑前需要你确认

无，口径都已拍板（P-04 附录 C）。

#### 开跑

推送派单提交后，运行 `node tools/orchestrator.ts run B-20261128-s2-4-2-gc-policy`。

#### 详细文档链接
- 交接单：[T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)
- 依据：[P-04](../../../design/specs/proposal/gc_acyclic_compile_option_proposal.md)、next/03 §13

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 19:43:40 +09:00）

- **做了什么**：这一步已经摸清了 gc_policy 三档策略和强引用成环检测的全部落点，没有改动任何实现代码，只提交了完整设计卡和影响面预测。我们确定了用工作队列把跨模块和泛型实例化后的类型、闭包捕获和特征对象擦除全部可靠地放进强引用图，不需要新增全局状态表，也不需要拆单。全仓摸底发现，未来落地后只会让 1 份合法使用 [build] 的历史探针通过检查、3 份专门写跨界强环的历史探针新增警告，标准库和基准零受影响。方案里没有规范空白或需要您拍板的项，5 条工程口径已交给验收线直接复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m · 测试耗时 0s · Token 462.0k（in 401.8k / out 60.1k / think 31.9k / cache 11.69M） · 1 轮
- **相关产出**：提交 `74b28dc1` · [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-11-28 19:48:30 +09:00）

- **做了什么**：这一单让编译器认识包清单里的 [build] 配置和命令行开关，并支持三档 gc 策略：forbid 档禁止使用 gc；会形成强引用环的类型，按档位给出 W0308 警告。我对照规范和现有代码核了实施方的方案：改哪些文件、策略怎么传下去、依赖包怎么算、泛型实例怎么进图，都没发现漏项或平行表。全仓真正同时用到 gc 和 handle(own) 的探针只有它预测的那几份，预测可信。有两处要实施时注意：一是它想给 heap dyn 转换补一个标记，但会连带影响所有权检查器里一处读取最终类型的地方，方案里漏说了，要求实测零差异；二是同一个环的警告位置要与入口文件无关，才能去重。这两条已作为补充要求附上，可以直接进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m47s · 测试耗时 0s · Token 3.12M（in 56 / out 28.2k / think 19.5k / cache 2.95M） · $2.32 · 29 轮
- **相关产出**：提交 `3a691cae` · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 3：编码与自检（2026-11-28 20:22:18 +09:00）

- **做了什么**：已经完成 gc_policy 三档策略的完整前端与静态检查实现：清单 [build] 节和命令行覆盖均按规范校验并生效，forbid 档支持根包全目标传染与依赖包自身保护，强引用类型图支持跨模块和泛型实例化后的确定性环检测与跨界强环全档位警告。现存视图流摘要设施也已纳入策略与构建档位键，避免跨策略误报。导出副本全量回归、回测清单核对、8 刀撤回变异、全仓两遍影响面扫描、3000 变体批次模糊测试与 preflight 门禁均已通过，待独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 33m47s · 测试耗时 0s · Token 428.8k（in 326.7k / out 102.2k / think 18.6k / cache 22.41M） · 2 轮
- **相关产出**：提交 `3dcab50a` · [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../../../handoff/T-20261128-s2-4-2-gc-policy.md)

#### 步骤 4：主控预检与全量回归（2026-11-28 20:25:42 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261128-s2-4-2-gc-policy。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m20s
- **相关产出**：提交 `f58d68d5`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261128-s2-4-2-gc-policy · S2.4-2 gc_policy 三档策略：[build] 与 CLI、E0514 / E0520、强引用类型图 SCC 与 W0308（P-04 第 1 步收尾）

- **结论**：进行中（当前阶段：独立验收与对齐基准）。
- **总耗时拆解**：总 54m53s（Agent 51m33s + 测试 3m20s）
- **累计 Token 与费用**：agy 890.8k · claude 3.12M ($2.32)
- **详细文档**：[任务日志](../../../log/tasks/T-20261128-s2-4-2-gc-policy.md) · [交接单](../../../handoff/T-20261128-s2-4-2-gc-policy.md) · [详细流水](runs/T-20261128-s2-4-2-gc-policy.md)
- **需你留意的任务事项（共 6 项）**：
  - compiler/src/backend/js/gen.ts:4562 处保留了一条称 ToHeapDyn 未由 compat.ts 发出的旧注释；因 backend/js/ 属并行单 S2.4-3 负责范围，本单按边界未触碰（仅清理了 compat.ts:141 同类注释，并实测 ownership_checker.ts:4022 effTyOf 对全仓约 50 个 heap dyn 文件零差异），留待 S2.4-3 或后续顺手更新。
  - docs/design/specs/README.md:87 的 P-04 过时状态行已随 P-04 卷首与 proposal/README.md 一并同步为第 1 步实施完成（S2.4-1 + S2.4-2），待独立验收。
  - compiler/tests/diagnostics/run_tests.ts 联动更新了 E0520/W0308 状态断言为 vnext，以及编译器使用诊断名计数 117 → 119。
  - 当前编译器仅存在 .jnsum 视图流摘要设施（compiler/src/verify/flow_summary.ts），已将 (gcPolicy, buildProfile) 纳入顶层字段与 sigKey 并在 diffSummaries 防跨策略误报 W0202；尚未建立的磁盘 .jncache、持久化单态化缓存与目标码 ABI 指纹留待对应设施建立时（如 M0.2.3）纳入。
  - 全仓两遍 impact_scan 共有 4 份 P-04 / S2.4-0 历史探针文件发生预期内变化（1 项合法 [build] 转接受 + 3 项 gc↔handle(own) 跨界强环新增 W0308），与第 0 步 impact-predict 100% 吻合，预测外变化 0。
  - 面对无限展开的多态递归泛型类型（如 struct Inf<T> { next: gc Inf<Vec<T>> }），G_S 单态化展开在深度上限 POST_INST_MAX_DEPTH=16 或顶点数上限 4096 处有界截断并在诊断消息追加截断说明（GC-P7 锁定），属允许的有界保护。
<!-- ORCH:END:human_summary -->
