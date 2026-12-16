# 批次 `B-20261216-front-r0-r1` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261216-front-r0-ledger-stdmath | 前端重构 R0：迁回 D493-D497 台账探针与修复 std.math max_i64 契约缺陷 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-front-r0-ledger-stdmath | [交接单](../../../handoff/T-20261216-front-r0-ledger-stdmath.md) · [流水](runs/T-20261216-front-r0-ledger-stdmath.md) |
| T-20261216-front-r1-1-pkg-jni-stubs | 前端重构 R1-1：包内无 .jni 测试夹具机械补齐 .jni 存根与逐例对拍 | T-20261216-front-r0-ledger-stdmath | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261216-front-r1-1-pkg-jni-stubs | [交接单](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md) · [流水](runs/T-20261216-front-r1-1-pkg-jni-stubs.md) |
| T-20261216-front-r1-2-r05-checks-d497 | 前端重构 R1-2：R05 规范同步、Q1-Q4/Q6 检查器收紧、D497 根治与 std 清理 | T-20261216-front-r1-1-pkg-jni-stubs | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 6/7） | orch/T-20261216-front-r1-2-r05-checks-d497 | [交接单](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md) · [流水](runs/T-20261216-front-r1-2-r05-checks-d497.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261216-front-r0-ledger-stdmath | R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e：本单 T-20261216-front | 低 | 已处理 | [issues/T-20261216-front-r0-ledger-stdmath.md](issues/T-20261216-front-r0-ledger-stdmath.md) | — |
| P02 | T-20261216-front-r1-1-pkg-jni-stubs | 前端重构 R1-1 已机械迁移全部包内测试夹具（新增 623 个 .jni、43 个入口去 pub、2 处 Q8 补齐，：本单 T-20261216-front | 中 | 已处理 | [issues/T-20261216-front-r1-1-pkg-jni-stubs.md](issues/T-20261216-front-r1-1-pkg-jni-stubs.md) | — |
| P03 | T-20261216-front-r1-1-pkg-jni-stubs | 验收线退回（含健全性缺陷 1 个，自主返工）：修复 F1：.jni 内的循环规约（trait 默认体的 invariant / decreases）必须按完整效 | 高 | 已处理 | [issues/T-20261216-front-r1-1-pkg-jni-stubs.md](issues/T-20261216-front-r1-1-pkg-jni-stubs.md) | — |
| P04 | T-20261216-front-r1-1-pkg-jni-stubs | 返工修好了首轮点名的全部写法，但同一根因在 .jni 的 jenny_test 段仍让 E0801 漏报（探针 H10，：本单按决策 Q1 选项 A 修复 D4 | 高 | 已处理 | [issues/T-20261216-front-r1-1-pkg-jni-stubs.md](issues/T-20261216-front-r1-1-pkg-jni-stubs.md) | — |
| P05 | T-20261216-front-r1-2-r05-checks-d497 | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 只列 R05/R15/R04 三卷，而 spec_change_sop | 低 | 已处理 | [issues/T-20261216-front-r1-2-r05-checks-d497.md](issues/T-20261216-front-r1-2-r05-checks-d497.md) | — |
| P06 | T-20261216-front-r1-2-r05-checks-d497 | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方把“配对模块新增 E0115 报错”放进“请验收线确认项”，但 acceptanc | 低 | 已处理 | [issues/T-20261216-front-r1-2-r05-checks-d497.md](issues/T-20261216-front-r1-2-r05-checks-d497.md) | — |
| P07 | T-20261216-front-r1-2-r05-checks-d497 | 第 0 步设计卡结构合格：触点完整，无平行状态表，10 条失败关闭防线齐全，impact-predict 的 279+6：请裁定：.jni 与 .jn 都存在的 | 中 | 已处理 | [issues/T-20261216-front-r1-2-r05-checks-d497.md](issues/T-20261216-front-r1-2-r05-checks-d497.md) | — |
| P08 | T-20261216-front-r1-2-r05-checks-d497 | 验收线退回：compiler/src/frontend/blueprint_signature.ts 的 blueprintSignatureMismatche | 低 | 已处理 | [issues/T-20261216-front-r1-2-r05-checks-d497.md](issues/T-20261216-front-r1-2-r05-checks-d497.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261216-front-r0-ledger-stdmath | 范围变更：R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e | 已拍板 | 选 A：按推荐 | [decisions/T-20261216-front-r0-ledger-stdmath_Q1.md](decisions/T-20261216-front-r0-ledger-stdmath_Q1.md) |
| Q02 | T-20261216-front-r1-1-pkg-jni-stubs | 预测外影响：前端重构 R1-1 已机械迁移全部包内测试夹具（新增 623 个 .jni、43 个入口去 pub、2 处 Q8 补齐， | 已拍板 | 选 A：按推荐 | [decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md](decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md) |
| Q03 | T-20261216-front-r1-1-pkg-jni-stubs | 健全性红线：返工修好了首轮点名的全部写法，但同一根因在 .jni 的 jenny_test 段仍让 E0801 漏报（探针 H10， | 已拍板 | 选 A：按复核报告§7结构修法：将.jni各段规约纯度检查推迟到两侧查完后统一用.jn遍完整效果集执行，删除bpSpecTarg | [decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md](decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md) |
| Q04 | T-20261216-front-r1-2-r05-checks-d497 | 规范裁定：第 0 步设计卡结构合格：触点完整，无平行状态表，10 条失败关闭防线齐全，impact-predict 的 279+6 | 已拍板 | 选 A：按推荐 | [decisions/T-20261216-front-r1-2-r05-checks-d497_Q1.md](decisions/T-20261216-front-r1-2-r05-checks-d497_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **总计划依据**：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../../../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（v2，2026-12-16 经独立评审并由用户拍板 Q1–Q8）。
- **批内串行顺序**：
  1. **`R0`**：迁回 `D493`–`D497` 台账与复现探针到 `develop`、立即修复 `library/std/math/mod.jn:24` `max_i64` 契约缺陷、核定 Q8/Q3 诊断留档；
  2. **`R1-1`（前置 `R1-2`）**：不改任何编译器代码，用脚本机械补齐 `compiler/tests/` 中包内无 `.jni` 夹具的 `.jni` 存根并逐例对拍零漂移；
  3. **`R1-2`**：同批切换 `R05`/`R15`/`R04` 规范正文，落实 Q1–Q4/Q6 检查器、根治 `D497`、清理 `library/std/` 重复声明与契约。
- **后续衔接**：`R0` 合入本地 `develop` 后，独立清债批 `B-20261216-baseline-d494-d495-d496` 即可启动；本批全部合入后，进入 Wave 2（`R2a`→`R2b`→`R2c`）。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 3：实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261216-front-r0-ledger-stdmath · 前端重构 R0：迁回 D493-D497 台账探针与修复 std.math max_i64 契约缺陷

#### 步骤 1：编码与自检（待用户裁定）（2026-12-16 18:21:16 +09:00）

- **做了什么**：前端重构 R0 本单要做的事已经全部完成：std.math 里 max_i64 写反的契约已先红后绿修好并双端跑通，D493 到 D497 五条台账和复现探针也已全部迁回并核实复现。不过在跑主控全量回归 verify 时，52 项里过了 51 项，唯一卡住的是主干原本就带的一条老毛病——D491 留下的 32 位双端用例在这台 x86_64 机器上撞上了还没修的 D488（之前 T25 临时绕过了 D487，但漏掉了同样写法的新增用例 D491），我们在未改动的 develop 基线上也百分百复现了同一报错。因为去改回归测试脚本或加临时绕过超出了本单范围，我先按规矩停下来请您拍板：是在本单里顺手把这条用例一并纳入临时绕过直接推过去，还是先暂停本单、单独把主干这条基线卡点清掉再继续。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m4s · 测试耗时 32m42s · Token 217.1k（in 186.7k / out 30.4k / think 13.0k / cache 3.78M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md](../../../log/tasks/T-20261216-front-r0-ledger-stdmath.md) · [docs/handoff/T-20261216-front-r0-ledger-stdmath.md](../../../handoff/T-20261216-front-r0-ledger-stdmath.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-16 18:43:16 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r0-ledger-stdmath_Q1.md](decisions/T-20261216-front-r0-ledger-stdmath_Q1.md)

#### 步骤 3：编码与自检（2026-12-16 19:08:51 +09:00）

- **做了什么**：前端重构 R0 已经全部完成并通过了全量回归门禁：按您的拍板，我们顺手把那条在 x86_64 机器上被 D488 卡住的 D491 32 位双端用例一并纳入了临时绕过 T25，随后重新跑了主控 verify，全部 52 项回归和目录核对都顺利转绿。连同先前修好的 std.math max_i64 契约缺陷、迁回的 D493 到 D497 五条台账与复现探针、以及留给后续步骤的 Q8/Q3 诊断口径，都已经整理进任务日志和交接汇总提交完毕，可以进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m8s · 测试耗时 22m19s · Token 229.3k（in 215.3k / out 14.0k / think 2.6k / cache 1.73M） · 2 轮
- **相关产出**：提交 `5cdd6eaa` · [docs/log/tasks/T-20261216-front-r0-ledger-stdmath.md](../../../log/tasks/T-20261216-front-r0-ledger-stdmath.md) · [docs/handoff/T-20261216-front-r0-ledger-stdmath.md](../../../handoff/T-20261216-front-r0-ledger-stdmath.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-16 19:09:25 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 28c537cc 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r0-ledger-stdmath。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 23s
- **相关产出**：提交 `bd877dac`

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-16 19:19:08 +09:00）

- **做了什么**：这一步修好了标准库里求较大值的函数：它的契约写反了，第一个数更大时程序会直接报错，现在两个后端都正常。五条主干老缺陷的记录和复现程序也已搬回主线，我逐条跑过，现象都与记录一致，但它们只是登记在案，还没有修。您拍板的那条 32 位测试临时绕过也已核实，确实是主干原有问题引起的，要等 D488 修好后恢复。本单没有发现新问题，可以合入。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m18s · 测试耗时 4m12s · Token 1.18M（in 20 / out 13.7k / think 2.1k / cache 1.02M） · $1.70 · 20 轮
- **相关产出**：提交 `eb6bb55c` · [docs/tests/2026-12-16_front_r0_ledger_stdmath_acceptance.md](../../../tests/2026-12-16_front_r0_ledger_stdmath_acceptance.md) · [docs/tests/2026-12-16_front_r0_ledger_stdmath_acceptance_probes/holdout_std_math_member.jni](../../../tests/2026-12-16_front_r0_ledger_stdmath_acceptance_probes/holdout_std_math_member.jni) · [docs/tests/2026-12-16_front_r0_ledger_stdmath_acceptance_probes/holdout_std_math_qualified.jni](../../../tests/2026-12-16_front_r0_ledger_stdmath_acceptance_probes/holdout_std_math_qualified.jni) · [docs/handoff/T-20261216-front-r0-ledger-stdmath.md](../../../handoff/T-20261216-front-r0-ledger-stdmath.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-16 19:19:11 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9d75c16b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9d75c16b`

#### 任务 T-20261216-front-r1-1-pkg-jni-stubs · 前端重构 R1-1：包内无 .jni 测试夹具机械补齐 .jni 存根与逐例对拍

#### 步骤 1：编码与自检（待用户裁定）（2026-12-16 20:12:19 +09:00）

- **做了什么**：我已经把测试目录里所有缺蓝图的包模式夹具机械补齐了：新增了 623 个配对蓝图文件、把 43 个仅作测试入口的脚本改成私有函数、补齐了 2 处既有蓝图声明，并逐例对拍确认 525 个包模式用例的报错码和运行结果完全一致。但在跑全量门禁时（52 项过了 51 项），第 49 项 C99 单态化测试里有一条多模块用例（E0204-P32）冒出假报错。查实这是编译器既有缺陷：当被导入模块同时配有蓝图和实现文件且被单独作为入口检查时，编译器会对蓝图侧再跑一遍效果检查，却丢掉了实现里的泛型算符信息，误把纯整数加法判成带 IO 副作用；因为本单严格禁止修改编译器源码，且这个子模块被主文件导入、按新规又必须配蓝图，需要您拍板是临时放开范围一并修掉、先豁免这一个文件留到下一单修，还是先单开修复单。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 29m30s · 测试耗时 23m15s · Token 554.4k（in 457.7k / out 96.6k / think 46.1k / cache 22.60M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-16 21:21:59 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md](decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md)

#### 步骤 3：编码与自检（2026-12-16 22:06:10 +09:00）

- **做了什么**：前端重构 R1-1 已全部完成并通过全量自检。我为测试目录里所有缺蓝图的包模式夹具机械补齐了 623 个配对蓝图文件、把 43 个仅作入口的脚本改成私有函数、补齐了 2 处既有蓝图声明，并逐例对拍确认 525 个用例的报错码和运行结果完全不变；同时按您的 Q1 拍板一并根治了配对模块双侧检查假报效果越界的基线缺陷（已登记台账 D498 并补齐双向正反例锁和撤回变异）。全量 52 项回归门禁、清单一致校验、影响面扫描与新种子模糊测试全部零错误通过，文档与交接单也已收尾提交，可进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m6s · 测试耗时 32m57s · Token 211.8k（in 169.7k / out 42.1k / think 17.2k / cache 13.64M） · 2 轮
- **相关产出**：提交 `e0c287fa` · [docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 4：主控预检（复用上一轮回归结果）（2026-12-16 22:06:43 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 36606792 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r1-1-pkg-jni-stubs。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 24s
- **相关产出**：提交 `a9a42de6`

#### 步骤 5：独立验收（REWORK）（2026-12-16 22:37:57 +09:00）

- **做了什么**：这一步给 623 个测试文件补了配套的蓝图文件，并按您的批准修了一个编译器误报。补文件的部分我用自己的脚本逐项核对过，没有丢内容，也没有改变测试结果。问题在误报的修法：它让编译器检查蓝图文件时跳过了一部分实现代码，结果蓝图里的循环条件如果调用了有副作用的函数，以前会报错，现在会悄悄放行。原因已经查清，我在临时副本里试过一个很小的改法，可以同时消除误报和漏报，所以退回实施线改一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 26m16s · 测试耗时 4m42s · Token 3.01M（in 42 / out 40.4k / think 10.5k / cache 2.77M） · $2.96 · 33 轮
- **相关产出**：提交 `ba4ea57a` · [docs/tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md](../../../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md) · [docs/tests/2026-12-16_front_r1_1_probes/README.md](../../../tests/2026-12-16_front_r1_1_probes/README.md)（共 56 个探针文件） · [docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs](../../../tests/2026-12-16_front_r1_1_probes/run_probes.mjs) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 6：返工修改（第 1 轮）（2026-12-16 23:18:40 +09:00）

- **做了什么**：返工已按验收意见把配对模块里蓝图默认方法的循环规约纯度检查移到掌握完整效果集的实现侧一起执行，同时清掉了效果推导里的两处冗余守卫。这样既彻底补回了之前漏报的纯度检查（探针 H01、H03～H05 双入口都能正常拦住，干净对照 H02 保持零误报），也顺带把同一个位置暴露出的基线老问题 D499（H06）一并修好了；独立的老问题 D500（H07）按约定保持开放不动。已补写常驻双方向回归测试并通过三组撤回变异验证，主控自检 52/52 全量回归、目录校验、影响扫描与新种子模糊测试全部零缺陷通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 12m6s · 测试耗时 28m27s · Token 673.4k（in 635.0k / out 38.4k / think 12.6k / cache 6.04M） · 3 轮
- **相关产出**：提交 `265d83ec` · [docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 7：主控预检（复用上一轮回归结果）（2026-12-16 23:19:14 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 b38d79af 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r1-1-pkg-jni-stubs。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 23s
- **相关产出**：提交 `b78328fc`

#### 步骤 8：独立验收（健全性缺陷待用户裁定）（2026-12-16 23:37:17 +09:00）

- **做了什么**：上一轮指出的漏报，在蓝图文件的接口声明部分已经修好，补测试文件的工作也仍然合格。但蓝图文件里还有一块专门写测试的区域，同样的问题在那里还在：循环条件调用了有副作用的函数，以前会报错，现在放行。原因是这次只给一个位置加了补查，没有从源头解决；我上一轮的返工说明也没点出测试区域，这一点我有责任。它不影响内存安全和程序运行，只影响以后做形式化验证时的可信度。我在临时副本里试过一个从源头解决的改法，效果正常，建议您选 A。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 13m5s · 测试耗时 4m44s · Token 2.19M（in 18 / out 18.0k / think 2.9k / cache 2.11M） · $1.29 · 12 轮
- **相关产出**：提交 `912a0a6a` · [docs/tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md](../../../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md) · [docs/tests/2026-12-16_front_r1_1_probes/README.md](../../../tests/2026-12-16_front_r1_1_probes/README.md)（共 38 个探针文件） · [docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs](../../../tests/2026-12-16_front_r1_1_probes/run_probes.mjs) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 9：人工决策 Q2（选 A）（2026-12-16 23:42:24 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按复核报告§7结构修法：将.jni各段规约纯度检查推迟到两侧查完后统一用.jn遍完整效果集执行，删除bpSpecTargets补丁并补齐H10-H12常驻测试。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md](decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md)

#### 步骤 10：返工修改（第 2 轮）（2026-12-17 00:32:15 +09:00）

- **做了什么**：已按您拍板的 Q2 方案 A 完成结构修法：去掉了上一轮只补查接口默认方法的局部补丁，改为把蓝图文件所有段落（包括声明区和测试区）的循环规约纯度检查统一推迟到蓝图与实现两侧都查完后，再用实现侧产出的完整效果集一次检查。这样 H10 和 H12 从两个入口都能正常拦住违规规约，纯函数对照 H11 保持零误报，前面已经修好的 H01～H06、H08、H09、H13、H14 全部没有回退，独立老问题 H07 和 H15 按约定不动。已把 H10～H12 补进常驻测试并通过五组撤回变异检验，主控自检 52/52 全量回归、五遍交叉验证、影响扫描和新种子模糊测试全部零缺陷通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 20m45s · 测试耗时 28m58s · Token 181.8k（in 142.6k / out 39.2k / think 10.4k / cache 5.07M） · 4 轮
- **相关产出**：提交 `10e79045` · [docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 11：主控预检（复用上一轮回归结果）（2026-12-17 00:32:51 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 1a415849 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r1-1-pkg-jni-stubs。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 25s
- **相关产出**：提交 `fa922102`

#### 步骤 12：独立返工复核（PASS_WITH_NOTES）（2026-12-17 00:46:31 +09:00）

- **做了什么**：这次按您选的 A 方案从源头改了：蓝图文件里的循环条件，等接口和实现两边都查完，再用完整信息统一判断。前两轮发现的漏报都已修好，原来的误报也没有回来；我又加了五种新写法去试，全部正确，把关键改动逐个撤掉时测试也都会报警。补 623 个蓝图文件的部分一直合格，所以本单通过。还有两个以前就存在的同类小漏报不属于本单，已登记，建议在后面的重构单之前安排。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 7m43s · 测试耗时 5m44s · Token 1.55M（in 10 / out 11.5k / think 1.8k / cache 1.21M） · $3.06 · 7 轮
- **相关产出**：提交 `c13c3f46` · [docs/tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md](../../../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md) · [docs/tests/2026-12-16_front_r1_1_probes/README.md](../../../tests/2026-12-16_front_r1_1_probes/README.md)（共 36 个探针文件） · [docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs](../../../tests/2026-12-16_front_r1_1_probes/run_probes.mjs) · [docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)

#### 步骤 13：合入本地 develop 并关闭（2026-12-17 00:46:35 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（3110ff71，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `3110ff71`

#### 任务 T-20261216-front-r1-2-r05-checks-d497 · 前端重构 R1-2：R05 规范同步、Q1-Q4/Q6 检查器收紧、D497 根治与 std 清理

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-17 00:58:48 +09:00）

- **做了什么**：已经完成前端重构 R1-2 的开工前全仓摸底并提交第 0 步设计卡，未改动任何实现代码。本次梳理清楚了 R05/R15/R04 规范同步方案、检查器收紧规则、D497 括号消歧根治以及标准库 6 处重复契约和 5 处重述类型体的清理清单，并确认无需新增平行状态表。另外全仓扫描还提前查出 29 个其他语料目录的重述清理、26 个测试脚本里的临时包夹具同步，以及 340 个历史只读探针文件的预期诊断变化，均已准确记入预测清单，现可直接提交核对线评审。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 11m58s · 测试耗时 0s · Token 431.4k（in 355.2k / out 76.2k / think 36.0k / cache 7.36M） · 1 轮
- **相关产出**：提交 `ffc26ccd` · [docs/log/tasks/T-20261216-front-r1-2-r05-checks-d497.md](../../../log/tasks/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 2：第 0 步独立核对（NEED_HUMAN）（2026-12-17 01:02:18 +09:00）

- **做了什么**：这一步只审设计方案，没有改代码。方案主体合格，Q1–Q4、Q6 和 D497 的改法都对得上你之前的拍板。停下来是因为实施方想顺手多加一条报错：蓝图和实现都有的模块里，实现文件写了蓝图没声明的“包内可见”项或转手导出，也要报错。我实测这两种写法现在都能通过，规范也没写明要报错，所以请你定。我建议同意，这和你定的“对外接口全部写在蓝图里”一致，仓库现有代码也不受影响；选定后可直接进编码，不用重写设计卡。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m20s · 测试耗时 0s · Token 1.22M（in 20 / out 21.6k / think 9.8k / cache 1.02M） · $2.13 · 30 轮
- **相关产出**：[docs/handoff/T-20261216-front-r1-2-r05-checks-d497.md](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 3：人工决策 Q1（选 A）（2026-12-17 01:03:39 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-2-r05-checks-d497_Q1.md](decisions/T-20261216-front-r1-2-r05-checks-d497_Q1.md)

#### 步骤 4：编码与自检（2026-12-17 03:12:26 +09:00）

- **做了什么**：本单已按拍板结论完成了蓝图与实现一致性规则的四卷规范同步、编译器检查收紧、标准库清理和缺陷根治：所有包内模块都强制配对蓝图并禁止在实现文件里重复声明结构体等无体定义或重写契约，泛型形参也改为强制同名，同时修复了可空切片等复合类型签名碰撞问题并精简了约一百七十行旧比对代码。全部五十二项全量回归、三千五百多条规范语料、三千轮新种子模糊测试以及二十四刀逐分支撤回变异均已实测通过，零健全性缺陷、零预测外影响，现已提交并准备进入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h1m · 测试耗时 1h7m · Token 1.27M（in 1.05M / out 220.5k / think 58.3k / cache 77.70M） · 2 轮
- **相关产出**：提交 `d7c0f1a0` · [docs/log/tasks/T-20261216-front-r1-2-r05-checks-d497.md](../../../log/tasks/T-20261216-front-r1-2-r05-checks-d497.md) · [docs/handoff/T-20261216-front-r1-2-r05-checks-d497.md](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 5：主控预检（复用上一轮回归结果）（2026-12-17 03:13:22 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 8dc92582 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r1-2-r05-checks-d497。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 47s
- **相关产出**：提交 `483b09dc`

#### 步骤 6：独立验收（REWORK）（2026-12-17 03:31:15 +09:00）

- **做了什么**：这一单让实现文件必须严格照着蓝图来写，并修好了“可空切片”和“元素可空的切片”分不清的老问题，这些我都验过，合格。退回是因为您拍板要收紧的“转手导出”检查还留了一个口子：蓝图里只写转出整个模块，实现文件就能再偷偷多转出其中某个函数，别的模块能用上，编译器却不报错。这不是内存安全问题，以前就有，但属于本单答应要堵的范围。修法很小，我在临时副本上试过有效，相关的 259 条用例仍全部通过，可以直接交回实施方改。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m33s · 测试耗时 3m7s · Token 2.54M（in 30 / out 27.5k / think 6.3k / cache 2.28M） · $2.84 · 31 轮
- **相关产出**：提交 `97eba39b` · [docs/tests/2026-12-16_front_r1_2_probes/README.md](../../../tests/2026-12-16_front_r1_2_probes/README.md)（共 125 个探针文件） · [docs/tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance.md](../../../tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance.md) · [docs/handoff/T-20261216-front-r1-2-r05-checks-d497.md](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-17 03:59:12 +09:00）

- **做了什么**：本轮返工已按验收清单修好成员重导出漏报问题：实现文件里按成员写法重导出时不再因蓝图写过整模块重导出而被放行，现在整模块只比整模块、成员只比成员，验收探针中应报错的三组场景均已准确拦截，而两侧一致的场景和标准库根模块继续零诊断通过。同时补齐了三条对应的正反规范语料并用撤回变异验证双反例均会变红，同步更新了回归目录和任务日志里对历史缺陷去向的描述，全量五十二项回归与预检全部通过，已提交等待复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m26s · 测试耗时 21m22s · Token 135.6k（in 119.4k / out 16.2k / think 6.6k / cache 4.64M） · 3 轮
- **相关产出**：提交 `44aa909b` · [docs/log/tasks/T-20261216-front-r1-2-r05-checks-d497.md](../../../log/tasks/T-20261216-front-r1-2-r05-checks-d497.md) · [docs/handoff/T-20261216-front-r1-2-r05-checks-d497.md](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 8：主控预检（复用上一轮回归结果）（2026-12-17 04:00:05 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 68b2cd25 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261216-front-r1-2-r05-checks-d497。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 44s
- **相关产出**：提交 `4de46a60`

#### 步骤 9：独立返工复核（PASS_WITH_NOTES）（2026-12-17 04:06:48 +09:00）

- **做了什么**：上一轮退回的口子已经堵住：蓝图只写转出整个模块时，实现文件再偷偷多转出某个函数，编译器现在会报错。实施方只改了一行判断，并补了三个用例；我把旧写法放回去试，相关用例会立刻变红，说明以后改坏了能被发现。我又加测了九种相近写法，没有发现新的漏报；全部回归和随机测试也都通过，所以这一单可以合入。这一批三张单至此全部验收完。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m26s · 测试耗时 3m7s · Token 1.55M（in 12 / out 8.5k / think 726 / cache 1.50M） · $0.79 · 9 轮
- **相关产出**：提交 `1b25801f` · [docs/tests/2026-12-16_front_r1_2_probes/README.md](../../../tests/2026-12-16_front_r1_2_probes/README.md)（共 55 个探针文件） · [docs/tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md](../../../tests/2026-12-16_front_r1_2_r05_checks_d497_acceptance_rework.md) · [docs/handoff/T-20261216-front-r1-2-r05-checks-d497.md](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md)

#### 步骤 10：合入本地 develop 并关闭（2026-12-17 04:06:50 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（f2ee06f6，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f2ee06f6`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261216-front-r0-ledger-stdmath · 前端重构 R0：迁回 D493-D497 台账探针与修复 std.math max_i64 契约缺陷

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h14m（Agent 14m30s + 测试 59m36s）
- **累计 Token 与费用**：agy 446.4k · claude 1.18M ($1.70)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-front-r0-ledger-stdmath.md) · [交接单](../../../handoff/T-20261216-front-r0-ledger-stdmath.md) · [详细流水](runs/T-20261216-front-r0-ledger-stdmath.md)
- **需你留意的任务事项（共 6 项）**：
  - 按用户决策 Q1 选 A，已将 compiler/tools/c99_diff.ts:3396 的 G5:D491-const-recv-method 纳入既有临时措施 T25（alsoBits32Native 暂改为 false 并标 // TEMP(T25)，同步追加 docs/ledger/compiler.md T25 行），与 G5:D487 一并绑定开放台账 D488 退役；64 位双端差分与 E49 T23 32 位代码生成门禁继续有效。
  - 迁回 D493–D497 卡片到 develop 的 docs/ledger/compiler.md 时，原卡片指向暂停分支报告文件的 Markdown 相对链接在 develop 中不存在，已改为反引号字面量引用并注明所属暂停分支，保证 docs_audit 0 失效链接。
  - T25 现在跳过 G5:D491 整个用例的 32 位原生对拍，而实测触发 D488 的只有 isize.mk(isize { 6 }) 一项；D488 若短期不修，可把这一项拆成单独用例，先恢复其余部分的 32 位对拍。
  - D493–D497 本单只迁回、不修复，仍全部开放；其中 D493、D494、D497 为 Major，修复归 R1-2 / R2c 与 B-20261216-baseline-d494-d495-d496。
  - Q8 口径要把 E0115 用到 fn drop 与 impl Trait 上，而 R05 §1 与 R15 现行文字只写 pub 项，R1-2 交接单只扩到包模式；R2a 立单时须把这两类对象写进规范文字。
  - docs/plan/todo.md 只有整批待办行，没有本单单独一行，因此未勾选。

#### T-20261216-front-r1-1-pkg-jni-stubs · 前端重构 R1-1：包内无 .jni 测试夹具机械补齐 .jni 存根与逐例对拍

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 4h10m（Agent 2h0m + 测试 2h9m）
- **累计 Token 与费用**：agy 1.62M · claude 6.75M ($7.31)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md) · [交接单](../../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md) · [详细流水](runs/T-20261216-front-r1-1-pkg-jni-stubs.md)
- **需你留意的任务事项（共 13 项）**：
  - 新登记并根治基线缺陷 D498（docs/ledger/compiler.md#d498，状态待验收）：按用户决策 Q1 选 A 在 compiler/src/verify/effect_inferencer.ts 抽取唯一守卫 isUncoveredEntryNode，消除配对模块双侧检查（checkPairedSide 与直检 .jni）下未覆盖入口 .jn 函数体因缺 instByPos 触发 FC-5 假报 E0204，补齐独立包双方向正反例锁且 patch_census 净增为 0。
  - 供 R1-2 知情：compiler/tests/ 下除本次已 100% 迁移的静态 .jn 夹具外，尚有 26 个 .ts 测试脚本在临时目录动态构造 Tapestry.toml 包（如 sema/pkg_identity_tests.ts、sema/flow_summary_tests.ts、ffi/run_tests.ts、c99/p1a_lower_tests.ts 等），R1-2 开启 Q6（E0115/E0501）门禁时须同步核查并补齐这些脚本内的内联 .jni。
  - 本批次新登记 fuzz 种子 889837001（docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json，phase: IMPLEMENTING），实跑 n=3000 零健全性缺陷。
  - 同一修法（.jn 遍用完整效果集对配对 coreBps 执行 checkSpecPurity）自然覆盖基线缺陷 D499（探针 H06），已在 docs/ledger/compiler.md 将 D499 推进为待验收并追加状态轨迹；D498 亦已追加两消费方（E0204/E0801）分工说明，独立基线缺陷 D500（H07）保持开放。
  - 供 R1-2 知情：除本次已全部补齐的静态夹具外，compiler/tests/ 下尚有 26 个 .ts 测试脚本动态生成内联 Tapestry.toml 包，R1-2 启用 Q6 门禁时需同步核查内联 .jni。
  - 本单返工已按批次号段在 docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json 追加登记新种子 889837003（IMPLEMENTING，0 健全性缺陷）。
  - 按 Q2=A 结构修法统一推迟 .jni 全部围栏段（jenny_decl 与 jenny_test）的 E0801 检查至消费 .jn 遍完整效果集，同步闭合 F1 残留（H10）与 D499 在 jenny_test 段的同源漏报（H12），并在 docs/ledger/compiler.md 追加 D498/D499 修法说明与状态轨迹；独立基线缺陷 D500（H07）与 D501（H15）保持开放。
  - 本轮结构修法触及 compiler/src/check_file.ts（E16X_FULL_TRIGGERS），实施侧已自跑 spec_corpus --cross-check（3553×5 + CLI 16 差异 0）与 state_guard（27/27 全过、零新增模块级状态），验收回归将自动升档为 regress --full。
  - 本轮返工 2 已在 docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json 追加登记新种子 889837005（IMPLEMENTING，0 健全性缺陷）。
  - D500、D501（均为基线既有、根因独立）仍开放，会在两种写法下漏报 E0801；D500 随 .jni 配齐更容易遇到，建议在 R1-2 或 R2a 前排期。
  - D498、D499 已按根本修复关闭，首次返工加的单点补查 bpSpecTargets 已删除。
  - 实施日志列出的 26 个动态建包 .ts 测试未由验收线复核，其中部分内联 .jn 含 pub 但没有 .jni，R1-2 开启 Q6 门禁时须处理。
  - docs/plan/todo.md 中本单与 R0、R1-2 共用一行待办，R1-2 未完成，因此没有勾选。

#### T-20261216-front-r1-2-r05-checks-d497 · 前端重构 R1-2：R05 规范同步、Q1-Q4/Q6 检查器收紧、D497 根治与 std 清理

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h17m（Agent 1h41m + 测试 1h36m）
- **累计 Token 与费用**：agy 1.83M · claude 5.31M ($5.76)
- **详细文档**：[任务日志](../../../log/tasks/T-20261216-front-r1-2-r05-checks-d497.md) · [交接单](../../../handoff/T-20261216-front-r1-2-r05-checks-d497.md) · [详细流水](runs/T-20261216-front-r1-2-r05-checks-d497.md)
- **需你留意的任务事项（共 8 项）**：
  - 批次新种子模糊测试（seed=889837007，3000 轮）0 健全性缺陷，命中 1 例检查器已拒变异体的基线既有开放台账 D384（GC_AUDIT_MISSED_ROOT），非本单回归。
  - 外围单测 tools/tests/std_test_test.ts 适配 R05 后 45/46 通过，唯一失败用例 4c 为基线既有的 32 位目标字长下 Vec.with_capacity(i64) 夹具问题，与本单无关。
  - 实施期将 8 处经核查属预期内诊断变化的伴生语料路径（E0104-N2/case.jni、E0317-N22/case.{jn,jni} 及 5 处已清理 .jn 的未改动伴生文件）补入 impact-predict，impact_scan 预测外变化为 0。
  - exec_tests.ts 原直接运行只读历史探针目录 docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/{mod,pair}，已改为内建等价临时目录夹具以在遵守 docs/tests/ 只读铁律的同时保持测试覆盖。
  - pub import 按字面路径比对：同一模块在 .jni 写 case.sub、在 .jn 写省略包名的 sub 会报 E0115（探针 R09）；符合 R05 §1，只会多报不会漏报，R2a 合并声明时可考虑按解析后的模块比对。
  - 包内没有被任何模块导入、也没有配对 .jni 的 .jn，只要写了 pub/pkg 也会报 E0115（探针 K09）；符合 Q6，但可能在没改过的文件上出现新错误。
  - D497 已验收；D493 只追加本单范围已验收，条目仍开放，待 R2c 删除双侧契约合取后关闭。
  - docs/plan/todo.md 的批 1 一行由 R0、R1-1、R1-2 共用，三单均已验收，本轮已勾选。
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2.1 只列 R05/R15/R04 三卷，而 spec_change_sop.md 第 3 步要求受影响的全部规范卷同批切换；Q4 实际还影响 R16 的附注。实施方因此不敢改 R16，只能提确认项；本次按 SOP 建议同批改文字，并写进裁定单请用户一并知情。
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方把“配对模块新增 E0115 报错”放进“请验收线确认项”，但 acceptance_sop.md §6.1 规定扩大报错须转 NEED_HUMAN，这类事项应直接写进“待用户裁定项”；本次由核对线转为裁定单。
<!-- ORCH:END:human_summary -->
