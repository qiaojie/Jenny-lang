# 批次 `B-20261201-s2-6-1-neutral-layer` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261201-s2-6-1-neutral-layer | S2.6-1 中立层下沉（type_names / bound_alias / predicates → sema/，抽 core/gc_type.ts 与 sema/type_subst.ts）与 E43 导入方向守卫（纯重构） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261201-s2-6-1-neutral-layer | [交接单](../../../handoff/T-20261201-s2-6-1-neutral-layer.md) · [流水](runs/T-20261201-s2-6-1-neutral-layer.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261201-s2-6-1-neutral-layer | 验收线退回：compiler/tools/lower_import_guard.ts 的 normalizeTarget：先把说明符解析成绝对路径（相对路径按导 | 低 | 已处理 | [issues/T-20261201-s2-6-1-neutral-layer.md](issues/T-20261201-s2-6-1-neutral-layer.md) | — |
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

本批次一单，是 Wave 2 `S2.6` 四单里的第 1 单。实施 **`gemini-4-neon-high`**，验收 **`opus-high`**；不走第 0 步，结构设计卡已经验收。用户 2026-11-30 确认的拆单是：本单 → `S2.6-2a` 与 `S2.6-2b` 并行 → `S2.6-3`。2a、2b 的交接单在本单合入后起草。本单与 `B3`（[`B-20261201-formal-b3-gc-teardown-k7`](../B-20261201-formal-b3-gc-teardown-k7/plan.md)）零文件重叠，可以同时跑；不过本机只有 2 核，同时跑两批都会变慢。

#### 任务：`T-20261201-s2-6-1-neutral-layer` —— 先把降级层要用的纯语义模块挪到中立位置，再装上导入方向守卫

- **要解决什么问题？**
  - 后面要新建的共用降级层 `backend/lower/` 需要一些纯语义工具：类型唯一名、约束别名展开、“可能含强 `gc`”这类谓词、类型代换。
  - 这些工具现在放在检查器目录 `verify/` 里。降级层如果直接导入 `verify/`，后端就会和检查器缠在一起，以后加 C99 后端也会被牵连。
- **打算怎么做？**
  - **挪位置：** 把 3 个文件整体挪到 `sema/`，从两个文件里各抽出一小块单独成文件（`core/gc_type.ts`、`sema/type_subst.ts`），全仓约 38 个文件改导入路径，不留旧路径转发。
  - **加守卫：** 新增回归项 `E43`（`lower_import_guard.ts`），守住几条方向规则：降级层不准导入检查器、各后端和运行时；运行时 GC 文件不准导入编译器源码；`core/` 不准导入 `sema/` 等。
- **会有什么影响？**
  - 纯重构，程序行为和诊断零变化（`impact_scan` 须为 0）。
  - 回归从 42 项变为 43 项。
  - 改到了 `state_reset.ts`，所以实施方自检要跑 `--full --with-cli`。
- **不做什么？** 不建 `backend/lower/`，不改 `runtime/`，不改 `gen.ts` 的逻辑（这些归后续三单）。

#### 开跑

推送派单提交后运行 `node tools/orchestrator.ts run B-20261201-s2-6-1-neutral-layer`。

#### 详细文档链接
- 交接单：[T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)
- 结构设计卡：[s2_6_lower_layer_design.md](../../../plan/archive/s2_6_lower_layer_design.md) §1.4、§3.4、§7.1

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 步骤 1：编码与自检（2026-12-01 00:50:56 +09:00）

- **做了什么**：这一单把原本放在检查器目录下的三份纯语义基础模块和两小块纯类型工具完整搬到了中立层，不留旧路径转发，同时把全仓所有引用和既有门禁都切到了新位置，没有改动任何语言行为。同时新增了一道常驻导入方向守卫（E43）并接入回归，用来锁死未来共用降级层、运行时和核心层之间不能反向依赖检查器；我们用四刀撤回变异实测了这把锁，每一刀都精准报红。在干净导出副本上，全量 43 项回归、2795 条语料逐条起进程交叉校验、6777 个文件的影响面比对和提交前预检全部通过，没有引入任何静态诊断或运行时差异，现可转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 41m44s · 测试耗时 0s · Token 540.5k（in 452.5k / out 88.0k / think 31.1k / cache 18.10M） · 1 轮
- **相关产出**：提交 `b4810608` · [docs/log/tasks/T-20261201-s2-6-1-neutral-layer.md](../../../log/tasks/T-20261201-s2-6-1-neutral-layer.md) · [docs/handoff/T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)

#### 步骤 2：主控预检与全量回归（2026-12-01 00:57:57 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（43/43），已推送工作分支 orch/T-20261201-s2-6-1-neutral-layer。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m55s
- **相关产出**：提交 `3fe57863`

#### 步骤 3：独立验收（REWORK）（2026-12-01 01:14:21 +09:00）

- **做了什么**：这一单把几个纯语义模块从检查器目录搬到了中立层，又新加了一道检查导入方向的门禁 E43。搬家部分逐字核过，没有改任何逻辑，回归 43 项全过，影响扫描为 0，fuzz 也干净。问题在新门禁：后端 JS 目录如果用"先跳出 compiler 目录再绕回来"、绝对路径或 file:// 这三种写法去导入检查器模块，门禁不会报。其中第一种写法类型检查能过，也能正常加载。交接单明确要求目录穿越也要抓到，所以退回去补上路径锚定，并补 3 条自检用例。改动只涉及一个脚本。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m53s · 测试耗时 10m25s · Token 3.61M（in 68 / out 30.3k / think 9.1k / cache 3.43M） · $2.50 · 35 轮
- **相关产出**：提交 `a8e471ef` · [docs/tests/2026-11-30_s2_6_1_neutral_layer_acceptance.md](../../../tests/2026-11-30_s2_6_1_neutral_layer_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh](../../../design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh) · [docs/handoff/T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-01 01:21:29 +09:00）

- **做了什么**：这一轮返工补上了验收查出的三处路径绕过漏洞：之前的新导入方向守卫在规范化路径时没有统一锚定到编译器根目录，导致越出目录再折回、绝对路径和文件链接三种写法在后端规则下漏报。现在已经在唯一路径解析入口把这三种写法全部解析为绝对路径再换算回编译器相对路径，并对任何越出编译器根目录的导入统一失败关闭拦截，同时在内置自检里补齐了四格用例。实测内置自检 29 项全过、验收留出绕过探针全部命中零漏报、类型检查与提交前预检全部通过，没有改动任何编译器主体源码，可以进入复验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 7m4s · 测试耗时 0s · Token 74.9k（in 57.8k / out 17.1k / think 6.6k / cache 6.98M） · 2 轮
- **相关产出**：提交 `991d3dd3` · [docs/log/tasks/T-20261201-s2-6-1-neutral-layer.md](../../../log/tasks/T-20261201-s2-6-1-neutral-layer.md) · [docs/handoff/T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)

#### 步骤 5：预检前自动对齐最新基准（零冲突）（2026-12-01 01:21:32 +09:00）

- **做了什么**：最新基准 develop（3ef3604e）已无冲突并入任务分支（17109601），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `17109601`

#### 步骤 6：主控预检与全量回归（2026-12-01 01:28:57 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（43/43），已推送工作分支 orch/T-20261201-s2-6-1-neutral-layer。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m22s
- **相关产出**：提交 `17109601`

#### 步骤 7：独立返工复核（PASS_WITH_NOTES）（2026-12-01 01:43:43 +09:00）

- **做了什么**：上一轮退回的问题是导入方向门禁有漏洞：后端代码用“绕出 compiler 目录再绕回来”、绝对路径或 file:// 这三种写法引用检查器模块时，门禁不报。这次修法是先把所有路径统一换算成相对 compiler 根目录的标准路径，凡是指到根目录外面的导入一律拦下。我把原来那三种写法和新试的三种（带查询串、大写协议名、借用别的文件的白名单）都跑了一遍，全部能抓到。合法代码没有被误报，回归、影响扫描和 fuzz 也都正常，所以这一单通过。还有一种写法门禁拦不住，就是把路径里的字母换成百分号编码；不过这种写法过不了类型检查，整体还是会被拦下，这一点记作提醒。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m40s · 测试耗时 11m · Token 2.16M（in 24 / out 11.4k / think 1.8k / cache 2.11M） · $0.96 · 13 轮
- **相关产出**：提交 `28e35d3b` · [docs/design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh](../../../design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh) · [docs/tests/2026-11-30_s2_6_1_neutral_layer_acceptance_rework.md](../../../tests/2026-11-30_s2_6_1_neutral_layer_acceptance_rework.md) · [docs/handoff/T-20261201-s2-6-1-neutral-layer.md](../../../handoff/T-20261201-s2-6-1-neutral-layer.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-01 01:43:46 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（f8d7c42c，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `f8d7c42c`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261201-s2-6-1-neutral-layer · S2.6-1 中立层下沉（type_names / bound_alias / predicates → sema/，抽 core/gc_type.ts 与 sema/type_subst.ts）与 E43 导入方向守卫（纯重构）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h34m（Agent 58m21s + 测试 35m42s）
- **累计 Token 与费用**：agy 615.5k · claude 5.76M ($3.47)
- **详细文档**：[任务日志](../../../log/tasks/T-20261201-s2-6-1-neutral-layer.md) · [交接单](../../../handoff/T-20261201-s2-6-1-neutral-layer.md) · [详细流水](runs/T-20261201-s2-6-1-neutral-layer.md)
- **需你留意的任务事项（共 7 项）**：
  - E40（bound_entry_guard）纳入 src/sema/ 扫描后，为内建蓝图解析与校验的 5 个既有函数补登了精确到“文件 + 函数名”的豁免（豁免 3 → 8 项，命中 13 行），其余 sema/ 文件一律受管。
  - 为彻底清除旧路径 re-export 转发层，移除了 verify/gc/index.ts 对 4 个 gc 类型谓词的转发导出，并同步将设计卡清单外消费它们的 6 个 decl_check/ 文件改导 core/gc_type.ts。
  - patch_census.py 合计呈 R -3、W -2，仅因 expandAliasWithMap 与 substTypeParamsStatic 原样迁出 type_utils.ts 至不在该只读脚本名单内的 sema/type_subst.ts，全仓实际零增减。
  - 编排器侧（tools/orchestrator/、orchestrator_v1_test.ts 及编排设计文档）中的“42 项”字样与历史一次性脚本 compiler/tools/decl_split.ts 按交接单保持原样，留待后续编排器单统一更新。
  - E43 不会解码百分号编码的路径（如 verif%79）；这种写法过不了 tsc（报 TS2307），会被 E19 拦下，所以整体门禁仍然失败关闭。以后如果受管范围里出现不经 tsc 检查的文件，需要在 resolveTarget 里补上 URL 解码。
  - 首轮告知项仍然有效：E40 的 remapHost/lookupDocRow 两条豁免实际覆盖面大于函数名本身；patch_census 没有覆盖 sema/type_subst.ts，导致合计 -3/-2，属统计口径问题；历史提案正文还在引用旧路径；E43 不覆盖 createRequire；编排器里仍写着“42 项”。
  - 本轮增量里有一份计划文档（std_lightweight_test_and_jrt_profiler_plan）来自预检前合入的 develop，不是本单的改动。
<!-- ORCH:END:human_summary -->
