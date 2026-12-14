# 批次 `B-20261127-formal-a1-f1-oracle` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261127-formal-a1-f1-oracle | df987bba 基线复核 + F1 分极性三态定理 + f1_predicates.json 导出 + E42 预言机门禁（A1） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261127-formal-a1-f1-oracle | [交接单](../../../handoff/T-20261127-formal-a1-f1-oracle.md) · [流水](runs/T-20261127-formal-a1-f1-oracle.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261127-formal-a1-f1-oracle | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 把 arena ViewS 的分诊交给实施方，在“Predicates 对 | 低 | 已处理 | [issues/T-20261127-formal-a1-f1-oracle.md](issues/T-20261127-formal-a1-f1-oracle.md) | — |
| P02 | T-20261127-formal-a1-f1-oracle | 第 0 步设计卡结构基本合格：触点齐全，没有平行状态表，FC-1～FC-12 失败关闭清单完整，impact-predi：A1 第 0 步要对 Predicat | 中 | 已处理 | [issues/T-20261127-formal-a1-f1-oracle.md](issues/T-20261127-formal-a1-f1-oracle.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261127-formal-a1-f1-oracle | 规范裁定：第 0 步设计卡结构基本合格：触点齐全，没有平行状态表，FC-1～FC-12 失败关闭清单完整，impact-predi | 已拍板 | 选 A | [decisions/T-20261127-formal-a1-f1-oracle_Q1.md](decisions/T-20261127-formal-a1-f1-oracle_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清本批次的目标与方案；**附 2** 由编排器在每完成一步后自动追加人话过程、本地时间与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

本批次落地已拍板的 [形式化验证线与主线开发管线协同设计](../../../design/tools/formal_pipeline_integration_design.md) 阶段 A 第一单 **A1**（在 `S2.4` 开工前先行打通第一座预言机活合同桥）。

**环境前置：** 执行本单的主机需已安装 `elan`（`leanprover/lean4:v4.35.0`）。若远端 Linux 编排机尚未装 `elan`，可直接在本机（Windows 已装好 `lake`）按手动 worktree 模式执行再交 `claude-acceptance` 验收，或在远端装好 `elan` 后直接 `node tools/orchestrator.ts run B-20261127-formal-a1-f1-oracle`。

#### 任务：`T-20261127-formal-a1-f1-oracle` —— 把 Lean 4 类型谓词与组合矩阵变成 `regress` 常驻守门员 `E42`

- **要解决什么问题？** 以前 `Predicates.lean` 和编译器的 `predicates.ts` 各跑各的，规范改了以后两边悄悄脱节。
- **打算怎么改？**
  1. 在 `Predicates.lean` 补齐 15 槽三态结构化求值与分极性代入健全性定理，导出冻结向量 `formal/vectors/f1_predicates.json`；
  2. 在编译器侧写纯 Node 差分器 `formal_diff.ts`（带双向棘轮豁免表 `formal_diff.gaps.json` 和新建形式化台账 `docs/ledger/formal.md`），作为 `E42` 挂进 `regress.ts`（实测耗时 < 0.5 秒，日常跑 `regress` 完全不需要装 Lean）；
  3. 独立验收线一并复核此前合入的 `df987bba`（`F1` 规范同步）与 `A0` 发现的 `arena(mut) V` 码号差异。

#### 详细文档链接
- 交接单：[T-20261127-formal-a1-f1-oracle.md](../../../handoff/T-20261127-formal-a1-f1-oracle.md)
- 总体设计：[formal_pipeline_integration_design.md](../../../design/tools/formal_pipeline_integration_design.md)

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：第 0 步：触点扫描与设计卡（2026-11-28 01:03:49 +09:00）

- **做了什么**：第 0 步已完成形式化基线复核与完整方案设计，尚未写实现代码。对照现行规范和编译器实测后，查出形式化模型里有 6 处既有偏差（包括 void 可存 Arena、部分复合类型所有权分类、可空堆多态误拒、双重可空无依据报错、含视图结构体进 Arena 的报错码分歧，以及泛型实例化后的统一报错码漏收口），都已明确归入本单实施阶段在 Lean 模型侧一并修齐，不动编译器源码。对于含视图结构体进 Arena 的重点分歧，对照专卷、诊断注册表与已验收实现确认应统一报 E0327，没有规范悬案需要停单。下一步进入第 0 步核对，通过后即可按设计卡落地分极性定理、冻结向量与 E42 门禁。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 15m27s · 测试耗时 0s · Token 567.5k（in 484.9k / out 82.6k / think 47.4k / cache 8.12M） · 1 轮
- **相关产出**：提交 `3749b5a1` · [docs/log/tasks/T-20261127-formal-a1-f1-oracle.md](../../../log/tasks/T-20261127-formal-a1-f1-oracle.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-11-28 01:08:36 +09:00）

- **做了什么**：实施方这一步只交了方案，还没写代码。方案整体是对的：要改的文件都列全了，没有另起一套平行的规则表，失败关闭的防线也齐全。问题出在交接单点名要分诊的那一项：结构体里含视图字段时（如 struct ViewS { s: str }），写成 arena ViewS 应报哪个错误码，现行规范两处说法不一致。语法卷的构造器矩阵有两处写 E0203，arena 专卷和诊断登记表写 E0327。实施方把语法卷这边当成一句漏改的旧措辞，自己选了 E0327。我复查发现语法卷其实有两处，而且泛型别名代入同一个类型时编译器报 E0305，走的是“视图”分支，可见两种读法都说得通。按铁律，规范之间打架要请您拍板，所以先停在这里。我建议按专卷和编译器现状定为 E0327，并登记一条规范措辞待清理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 4m42s · 测试耗时 0s · Token 1.63M（in 38 / out 24.3k / think 15.0k / cache 1.49M） · $1.71 · 21 轮
- **相关产出**：[docs/handoff/T-20261127-formal-a1-f1-oracle.md](../../../handoff/T-20261127-formal-a1-f1-oracle.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-11-28 01:11:39 +09:00）

- **做了什么**：用户拍板选择 A（resume）。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261127-formal-a1-f1-oracle/decisions/T-20261127-formal-a1-f1-oracle_Q1.md](decisions/T-20261127-formal-a1-f1-oracle_Q1.md)

#### 步骤 4：编码与自检（2026-11-28 02:01:45 +09:00）

- **做了什么**：A1（F1 分极性三态定理 + 派生预言机向量 + E42 门禁）已完成编码与提交态自检，等待独立验收。全部 9 条第 0 步核对补充项与 Q1=A 裁定均已落实：Lean 侧修复 F1-B1～F1-B6 且保留全部 28 条既有核心定理声明不变，零 sorry 证明 5 条公开分极性定理，全仓 185 条公开定理公理审计仅依赖标准基础公理；导出 120 谓词 + 198 矩阵向量零漂移；纯 Node 门禁 E42（1.4s）零谓词豁免、矩阵 20 条 compiler_lags + 10 条 formal_lags（FM01），全量 regress --full --with-cli 42/42（含 2545×6 交叉校验差异 0）、3 刀（4 子变异）撤回变异与 preflight 8/8 全部通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 50m3s · 测试耗时 0s · Token 569.6k（in 424.1k / out 145.5k / think 39.2k / cache 12.95M） · 2 轮
- **相关产出**：提交 `ecacd494` · [docs/log/tasks/T-20261127-formal-a1-f1-oracle.md](../../../log/tasks/T-20261127-formal-a1-f1-oracle.md) · [docs/handoff/T-20261127-formal-a1-f1-oracle.md](../../../handoff/T-20261127-formal-a1-f1-oracle.md)

#### 步骤 5：主控预检与全量回归（2026-11-28 02:09:33 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（42/42），已推送工作分支 orch/T-20261127-formal-a1-f1-oracle。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m43s
- **相关产出**：提交 `b79e345a`

#### 步骤 6：验收前自动对齐最新基准（零冲突）（2026-11-28 02:09:36 +09:00）

- **做了什么**：最新基准 develop（fae5badc）已无冲突并入任务分支（1146c963）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `1146c963`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-11-28 02:36:28 +09:00）

- **做了什么**：这一单给形式化模型补了三态谓词和机器证明，导出了一份冻结的“标准答案”向量，并新增 E42 门禁，用这份答案逐格比对编译器。我在干净副本上把 Lean 证明和导出重跑了一遍，结果一致。故意改坏编译器、答案文件、豁免表和 Lean 定义，每一刀都能被拦下。我还另外构造了 51 个答案里没有的类型格，模型和编译器全部吻合，按您 Q1 选 A 定下的 E0327 口径也成立。所以判通过；有几条小提醒（FM01 台账写的是 8 格，实际是 10 格；级联双码靠手写表维护；E42 不检查 Lean 与答案文件是否同步，这项留给 A2），都不影响合入。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m18s · 测试耗时 16m32s · Token 9.25M（in 124 / out 44.0k / think 11.1k / cache 8.99M） · $4.41 · 64 轮
- **相关产出**：提交 `8d7438b5` · [docs/tests/2026-11-27_formal_a1_f1_oracle_acceptance.md](../../../tests/2026-11-27_formal_a1_f1_oracle_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-27_formal_a1_f1_oracle_probes/Holdout.lean](../../../design/archive/v0.2-acceptance-probes/2026-11-27_formal_a1_f1_oracle_probes/Holdout.lean)（共 6 个探针文件） · [docs/handoff/T-20261127-formal-a1-f1-oracle.md](../../../handoff/T-20261127-formal-a1-f1-oracle.md)

#### 步骤 8：合入本地 develop 并关闭（2026-11-28 02:36:31 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（d8009618，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `d8009618`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261127-formal-a1-f1-oracle · df987bba 基线复核 + F1 分极性三态定理 + f1_predicates.json 导出 + E42 预言机门禁（A1）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h44m（Agent 1h20m + 测试 24m15s）
- **累计 Token 与费用**：agy 1.14M · claude 10.87M ($6.12)
- **详细文档**：[任务日志](../../../log/tasks/T-20261127-formal-a1-f1-oracle.md) · [交接单](../../../handoff/T-20261127-formal-a1-f1-oracle.md) · [详细流水](runs/T-20261127-formal-a1-f1-oracle.md)
- **需你留意的任务事项（共 12 项）**：
  - 新登记官方台账 G-45（docs/ledger/spec_gap_ledger.md），记录用户裁定 Q1=A 后 next/00 §1.7.1 L175 与 L186 两处待后续规范同步单清理的历史措辞残留。
  - 新建形式化台账 docs/ledger/formal.md 并登记 FM01（formal_lags，10 格 {handle, handle(own), handle(own)?, borrow, borrow(mut)} × {dyn P, fn}，observed=["E0203"]）；按核对补充项 8，Lean 维持对齐现行书面 next/00 §1.7.1（E0304），待 D126 ① 规范回填并 spec-sync 后同批改 Lean 并删掉豁免。
  - matrixCases 已按核对补充项 2 与 7 双侧锁定 source/inst 非对称（arena ViewS 报 E0327 vs AliasArena1<ViewS> 报 E0305）及 <ctor> ((dyn P)?) 合法双码级联（["E0203","E0302"] / ["E0302","E0327"]），严格使用排序去重精确集合相等比对。
  - formal/tools/audit_axioms.lean 已一次性覆盖 formal/JennyCore/*.lean 全部 185 条公开定理（formal/README.md §3 既有 28 条核心定理声明全部未改 + A1 新增 5 条分极性定理），可供后续切片 A2 X4 直接复用。
  - 因本单修改 compiler/tools/regress.ts 接入 E42，已按实施 SOP §5 在提交态导出副本补跑 regress --full --with-cli（42/42 + E16x 2545×6 差异 0）；未触及 compiler/src/ 故按交接单免跑新种子 fuzz。
  - FM01 卡片正文写“8 格”，formal_diff.gaps.json 实际挂了 10 格（多出 handle(own)? × dyn/fn），验收线已在状态轨迹末尾补记；D126 ① 回填规范时须按 10 格清零。
  - Lean 导出的 matrixExpectedDiags 用手写的形状表 dynOptCascade 补出 12 格 <ctor> ((dyn P)?) 的级联第二码，这部分反映的是编译器现有行为，定理不覆盖；以后编译器调整级联去重导致 E42 变红时，应先对照规范再定改哪一边。
  - FC-9 的 observed 漂移冻结只作用于 matrixCases，谓词侧豁免没有冻结；目前谓词豁免为 0，建议在 A2 补齐。
  - E42 是纯 Node 门禁，不检查 Predicates.lean 与冻结向量是否同步（归 A2 formal_check）；A2 落地前，改 Lean 的单子须手动跑 --dump-f1-vectors 再 diff。
  - 健全性定理的 SatBound 对 trivialCopy/arenaStorable/boxableArena 多要求 treeOnly=false（依据 next/05 §5.3 E0335），所以定理只对良构代入成立，源码注释已写明。
  - E42 冷启动单跑 formal_diff 墙钟 2.0 秒，经 regress --only E42 冷启动 3.8 秒，超过交接单 <1.5s 的预期值（实施方报的 1.4 秒是热缓存数字）；不阻塞。
  - G-45（next/00 §1.7.1 第 175、186 行措辞）仍待后续规范同步单处理；本单没有新登记缺陷。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 把 arena ViewS 的分诊交给实施方，在“Predicates 对齐、编译器差异登记、NEED_HUMAN”三者中任选一个；但 MEMORY.md §2 第 31 行同时写了“专卷 > 总纲卷”和“规范之间矛盾登记后请用户裁定”，没说哪条优先，next/00 算不算“总纲卷”也没有定义，于是实施方自己按优先级择一。验收线按 AGENTS.md 铁律 1 从严，改发 NEED_HUMAN。
<!-- ORCH:END:human_summary -->
