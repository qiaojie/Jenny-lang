# 批次 `B-20261205-slice-c-solver` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261205-slice-c-1-solver-core | 切片 C-1：局部双向约束求解器底座（solver.ts）、单测（E47）与离线双树对拍工具（solver_diff.ts） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-slice-c-1-solver-core | [交接单](../../../handoff/T-20261205-slice-c-1-solver-core.md) · [流水](runs/T-20261205-slice-c-1-solver-core.md) |
| T-20261205-slice-c-2-literals-shells | 切片 C-2：字面量、容器与控制流四壳统一迁移，退役 FlexMask（关 D327/D348/D349） | T-20261205-slice-c-1-solver-core | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261205-slice-c-2-literals-shells | [交接单](../../../handoff/T-20261205-slice-c-2-literals-shells.md) · [流水](runs/T-20261205-slice-c-2-literals-shells.md) |
| T-20261205-slice-c-3-single-pass-inst | 切片 C-3：单趟实例化、退役 D41 四张归并表（关 D41/D308/D282/D331/D347） | T-20261205-slice-c-2-literals-shells | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261205-slice-c-3-single-pass-inst | [交接单](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md) · [流水](runs/T-20261205-slice-c-3-single-pass-inst.md) |
| T-20261205-slice-c-4-explicit-stack-perf | 切片 C-4：显式工作栈根治 D139、性能/补丁指标实测与切片 C 收官 | T-20261205-slice-c-3-single-pass-inst | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 5/5） | orch/T-20261205-slice-c-4-explicit-stack-perf | [交接单](../../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md) · [流水](runs/T-20261205-slice-c-4-explicit-stack-perf.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261205-slice-c-1-solver-core | 验收线退回：B1：修正 solver.ts unifyTwoFreeVars 中 int⊔int、int⊔float、float⊔float（:806-820） | 低 | 已处理 | [issues/T-20261205-slice-c-1-solver-core.md](issues/T-20261205-slice-c-1-solver-core.md) | — |
| P02 | T-20261205-slice-c-2-literals-shells | 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 第 3 条写“不修改 docs/design/specs/”，但回测清单  | 低 | 已处理 | [issues/T-20261205-slice-c-2-literals-shells.md](issues/T-20261205-slice-c-2-literals-shells.md) | — |
| P03 | T-20261205-slice-c-2-literals-shells | 验收线退回：在 solver.ts 根本修复字面量移位在只读求解里的自然型兜底：solveInferExpr 的 Phase 2b、solveArrayLitI | 低 | 已处理 | [issues/T-20261205-slice-c-2-literals-shells.md](issues/T-20261205-slice-c-2-literals-shells.md) | — |
| P04 | T-20261205-slice-c-2-literals-shells | 第 2 轮验收仍有健全性缺陷（1 个）：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 | 高 | 已处理 | [issues/T-20261205-slice-c-2-literals-shells.md](issues/T-20261205-slice-c-2-literals-shells.md) | — |
| P05 | T-20261205-slice-c-2-literals-shells | 切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项：切片 C-2 已是第 3 轮验收（返工 | 高 | 已处理 | [issues/T-20261205-slice-c-2-literals-shells.md](issues/T-20261205-slice-c-2-literals-shells.md) | — |
| P06 | T-20261205-slice-c-2-literals-shells | claude 撞上额度上限（You've hit your 5-hour limit · resets 10:10pm (Asia/Tokyo)），自动等待至  | 低 | 已处理 | [issues/T-20261205-slice-c-2-literals-shells.md](issues/T-20261205-slice-c-2-literals-shells.md) | — |
| P07 | T-20261205-slice-c-3-single-pass-inst | 验收线退回：D347 未关：context.ts 的 isForeignPlaceholder/hasForeignPlaceholder、operators. | 低 | 已处理 | [issues/T-20261205-slice-c-3-single-pass-inst.md](issues/T-20261205-slice-c-3-single-pass-inst.md) | — |
| P08 | T-20261205-slice-c-4-explicit-stack-perf | claude 撞上额度上限（You've hit your 5-hour limit · resets 3:10am (Asia/Tokyo)），自动等待至 2 | 低 | 已处理 | [issues/T-20261205-slice-c-4-explicit-stack-perf.md](issues/T-20261205-slice-c-4-explicit-stack-perf.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261205-slice-c-2-literals-shells | 健全性红线：第 2 轮验收仍有健全性缺陷（1 个） | 已拍板 | 选 A：按建议 | [decisions/T-20261205-slice-c-2-literals-shells_Q1.md](decisions/T-20261205-slice-c-2-literals-shells_Q1.md) |
| Q02 | T-20261205-slice-c-2-literals-shells | 返工上限：切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项 | 已拍板 | 选 A：按推荐收尾 | [decisions/T-20261205-slice-c-2-literals-shells_Q2.md](decisions/T-20261205-slice-c-2-literals-shells_Q2.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **这批做什么**：按已验收定案的结构设计卡 [`slice_c_inference_engine_design.md`](../../../plan/archive/slice_c_inference_engine_design.md) `v3`（`0c416d2d`，用户决策 `Q1=A`/`Q2=A`/`Q3=A` 全部拍板），分 4 单串行完成 `D41` 局部双向约束求解器重构（`C99-0` 硬前置）：
  1. **`C-1`**：新建 `solver.ts` 底座、`solver_tests.ts`（登记 `E47`）与离线双树对拍工具 `solver_diff.ts`（零侵入、零生产期 `Txx`）；
  2. **`C-2`**：迁移字面量/容器/控制流四壳、彻底退役 `FlexMask`（132 处清零），落地 `S-3` 与 `D349` 改正，关闭 **`D327`、`D348`、`D349`**；
  3. **`C-3`**：单趟实例化、彻底退役 `D41` 四张跨趟归并表（`T: 4 → 0`），关闭 **`D41`、`D308`、`D282`、`D331`、`D347`**；
  4. **`C-4`**：显式工作栈根治 **`D139`**、完成 B.7 性能/内存实测与 C.3 `patch_census` 收官（全切片共关闭 **9 条**同根台账）。
- **关于 `step0_required` 配置**：`C-1` 与 `C-4` 边界明确，设 `step0_required: false`；`C-2` 与 `C-3` 设 `step0_required: true`，用于开工前轻量核对设计卡基线 `b0381a12` 之后合入的 `Builtin-Prep` / `P-38` 在 `decl_check/` 的增量触点，避免中途撞车或返工。
- **与其他并行轨的关系**：本批次只改 `compiler/src/verify/decl_check/` 与配套测试/对拍工具，与 `B-20261205-spec-clean-cutover`（规范切流）及 `B-20261205-jrt-profiler-a2`（`gen.ts`/`jrt` 帧钩子）**核心源码零重叠**，可并行推进（建议 `A2` 尽早合入，避免与 `C-3` 核验 `gen.ts` 轻度碰面）。唯一开放 🔴 Major `D381`（`new gc` / 局部 `gc` 视图矩阵检查漏接）与本重构根因独立，不混入本批次。

### 附 2：逐单执行流水

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261205-slice-c-1-solver-core · 切片 C-1：局部双向约束求解器底座（solver.ts）、单测（E47）与离线双树对拍工具（solver_diff.ts）

#### 步骤 1：编码与自检（2026-12-05 21:51:56 +09:00）

- **做了什么**：切片 C 的第一单底座已经搭好：新建了独立的局部双向约束求解器核心模块，暂时还没有接入现有编译器主流程，不会影响任何已有行为。同时配齐了 33 项专项单测（登记为新门禁 E47）和一套离线双树逐节点对拍工具，实测全仓近一万一千个测试单元、三十多万个语法树节点与基线完全零差异，四刀撤回变异也全部精准拦住。提交前自检和全仓影响面扫描全部通过；唯一需要说明的是，跑全量回归时机器同时跑着其他任务负载偏高，耗时守卫 E38 在基线和当前分支上都因墙钟抖动超时，验收线在空闲时复跑即可核实。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h42m · 测试耗时 0s · Token 595.9k（in 475.0k / out 120.9k / think 32.1k / cache 21.45M） · 1 轮
- **相关产出**：提交 `118eb9c8` · [docs/log/tasks/T-20261205-slice-c-1-solver-core.md](../../../log/tasks/T-20261205-slice-c-1-solver-core.md) · [docs/handoff/T-20261205-slice-c-1-solver-core.md](../../../handoff/T-20261205-slice-c-1-solver-core.md)

#### 步骤 2：主控预检与全量回归（2026-12-05 22:12:48 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-1-solver-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 20m42s
- **相关产出**：提交 `0624f371`

#### 步骤 3：独立验收（REWORK）（2026-12-05 22:47:26 +09:00）

- **做了什么**：这一单新建了类型推断求解器的底座，还没有接入编译器正式流程，所以全量回归、模糊测试和影响面扫描都是零差异，对拍工具也确认能抓到差异。但我做的留出探针查出两个问题。第一，多个数字字面量和 null 混在同一个分支里时，有的数字会漏掉“转成可空类型”的标注，而且漏不漏取决于分支的书写顺序。第二，有一种合法的约束组合会让求解器把一个类型绑定成包含它自己，提交结果时直接栈溢出。问题都出在这一单新写的代码里，原因清楚、修改范围小，所以退回实施线修复并补测试，不需要您拍板。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 10m41s · 测试耗时 23m48s · Token 5.89M（in 78 / out 43.4k / think 16.8k / cache 5.65M） · $3.59 · 43 轮
- **相关产出**：提交 `0e8e181d` · [docs/tests/2026-12-05_slice_c_1_solver_core_acceptance.md](../../../tests/2026-12-05_slice_c_1_solver_core_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts) · [docs/handoff/T-20261205-slice-c-1-solver-core.md](../../../handoff/T-20261205-slice-c-1-solver-core.md)

#### 步骤 4：返工修改（第 1 轮）（2026-12-05 23:19:45 +09:00）

- **做了什么**：针对验收退回的几处引擎问题已全部从根上修好：一是让所有合并后的数值等价类都完整记下每一片数值叶子，确保无论合流顺序怎么变，每个叶子落盘后的类型和可空提升注解都完全一致；二是改写了可空壳内层解耦逻辑，彻底消除了自引用成环和栈溢出，同时删掉了验证为死代码的冗余分支并让循环约束检查真正生效。加固后的 39 项单测、13 格验收留出探针、全量 47 项回归门禁（含耗时守卫 E38）、全仓一万多个单元的双树对拍以及五刀撤回变异和提交前查漏已全部一次性通过。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 32m8s · 测试耗时 0s · Token 153.3k（in 111.8k / out 41.6k / think 10.4k / cache 11.68M） · 2 轮
- **相关产出**：提交 `ab7ac37a` · [docs/log/tasks/T-20261205-slice-c-1-solver-core.md](../../../log/tasks/T-20261205-slice-c-1-solver-core.md) · [docs/handoff/T-20261205-slice-c-1-solver-core.md](../../../handoff/T-20261205-slice-c-1-solver-core.md)

#### 步骤 5：主控预检与全量回归（2026-12-05 23:33:06 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-1-solver-core。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 13m13s
- **相关产出**：提交 `1058105e`

#### 步骤 6：独立返工复核（PASS_WITH_NOTES）（2026-12-06 00:09:32 +09:00）

- **做了什么**：上一轮退回的两个问题都修好了：数字和 null 混在分支里时，不管怎么排列顺序，标注结果都一致；之前会栈溢出的那种约束组合也不再崩溃。我补了 7 个专门针对修复代码的新探针，加上首轮 13 个，20 个全部通过；把修复逐处撤掉后，测试都能变红，说明这些修复确实被测试锁住了。全量回归和模糊测试都是零问题，所以通过。另有两点留给下一单 C-2 接入时注意，现在不影响任何正式功能。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m23s · 测试耗时 32m49s · Token 2.67M（in 22 / out 17.9k / think 4.5k / cache 2.41M） · $2.80 · 12 轮
- **相关产出**：提交 `ec36fcff` · [docs/tests/2026-12-05_slice_c_1_solver_core_acceptance_rework.md](../../../tests/2026-12-05_slice_c_1_solver_core_acceptance_rework.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts](../../../design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts) · [docs/handoff/T-20261205-slice-c-1-solver-core.md](../../../handoff/T-20261205-slice-c-1-solver-core.md)

#### 任务 T-20261205-slice-c-2-literals-shells · 切片 C-2：字面量、容器与控制流四壳统一迁移，退役 FlexMask（关 D327/D348/D349）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-06 18:01:48 +09:00）

- **做了什么**：这一步按要求只做开工前核对和写设计卡，没有改编译器代码。核对确认，设计卡定案之后主线合入的几轮改动（如可写切片和内建扩展）和本单都不冲突，计划彻底清除的旧字面量补丁也还是原来的 132 处，零新增风险；同时也提前查出 4 条旧测试语料和 3 个历史探针在落实此前已拍板的报错统一后会改报新码，已经全部写进影响预测并请核对线一并确认迁移口径。当前没有需要您重新拍板的规范分歧，提交设计卡后交核对线复核即可正式开工。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m30s · 测试耗时 0s · Token 379.5k（in 328.4k / out 51.1k / think 28.7k / cache 5.56M） · 1 轮
- **相关产出**：提交 `c0b7f72f` · [docs/log/tasks/T-20261205-slice-c-2-literals-shells.md](../../../log/tasks/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-06 18:04:34 +09:00）

- **做了什么**：这一步只核对实施方案，代码还没改。方案要把字面量、数组/元组和 if/match/catch/?? 四种分支写法的类型推导统一挪到新求解器里，删掉旧的 FlexMask 补丁（现有 132 处，我逐文件数过，和方案一致），顺带修好三个台账问题：`*2` 崩溃、分支表达式后接 `.as<T>()` 崩溃、null 和小数混在一起赋给可空整数却不报错。方案的改动点、安全防线和受影响文件清单都和现行代码对得上，所以放行进入编码。有一处需要您知道：用户当初批准的是“if 分支里元组混入小数统一改报 E0313”，数组字面量里同样写法的 4 个旧用例也会跟着从 E0345 改成 E0313。我依据规范里“浮点字面量进整数位置报 E0313”的条款和设计卡 FC-3 的明文判定这属于已批准范围，两种情况下这类代码照样被拒绝，只是错误码变了。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m37s · 测试耗时 0s · Token 1.85M（in 46 / out 12.7k / think 5.1k / cache 1.73M） · $1.41 · 25 轮
- **相关产出**：提交 `0b5bfad8` · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 3：编码与自检（2026-12-06 19:33:38 +09:00）

- **做了什么**：切片 C-2 实施已完成并通过全部自检：字面量、容器、二元/区间运算与控制流四壳已统一迁入求解器与单一壳收口入口，旧的 FlexMask 体系已彻底清零，D327、D348、D349 三条缺陷及 Q1/Q3 拍板项均已落齐并锁入单分支语料。全量 47 项回归、30.6 万节点双树对拍、新种子模糊测试及 7 刀撤回变异均全部通过，现已提交并整理好日志与台账，可转入独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 1h16m · 测试耗时 12m50s · Token 1.34M（in 1.14M / out 196.5k / think 80.5k / cache 40.27M） · 2 轮
- **相关产出**：提交 `2023cf66` · [docs/log/tasks/T-20261205-slice-c-2-literals-shells.md](../../../log/tasks/T-20261205-slice-c-2-literals-shells.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-06 19:33:49 +09:00）

- **做了什么**：最新基准 develop（2fac4229）已无冲突并入任务分支（190e7783），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `190e7783`

#### 步骤 5：主控预检与全量回归（2026-12-06 19:42:49 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-2-literals-shells。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 8m59s
- **相关产出**：提交 `190e7783`

#### 步骤 6：独立验收（REWORK）（2026-12-06 20:10:36 +09:00）

- **做了什么**：这一单把字面量和 if、match、catch、?? 四种控制流的类型推导搬进了新求解器，删掉了旧的 FlexMask 补丁。原先 `*2` 这类写法会让检查器崩溃，控制流结果直接 `.as<T>()` 也会崩，null 和小数混在一起赋给可空整数会被放过——这几项都修好了，换模块、换导入方式也查过，结果都对。退回是因为带进来一个新问题：像 `(1 << 3).as<i64>()`、`(1 << 3, 2).p0` 这类“字面量移位放进转换、元组、数组或泛型参数”的合法写法，新版要么让检查器内部崩溃，要么误报“类型推不出”，旧版都能正常通过。根因在求解器里一个缺口，改起来是局部修复，已列明返工条目，可以直接交回实施线。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 20m6s · 测试耗时 7m27s · Token 7.43M（in 110 / out 56.8k / think 13.0k / cache 7.19M） · $4.07 · 55 轮
- **相关产出**：提交 `83e0d9e0` · [docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance.md](../../../tests/2026-12-06_slice_c_2_literals_shells_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/local/H01_deref_float.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/local/H01_deref_float.jn)（共 100 个探针文件） · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-06 20:36:42 +09:00）

- **做了什么**：已按首轮独立验收的 4 条返工项在求解器根因处完成修复：让自然型判定与默认化逻辑统一看穿挂起的移位约束左操作数，并同步修复泛型兜底克隆，零语法形状特判。同时补齐了 4 条带实跑断言的移位正例语料、1 条算术不提升可空反例语料及求解器单测，验收留出探针 79 项全部转绿，全量 47 项回归、30.6 万节点双树对拍和两刀撤回变异均通过，可交回独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m32s · 测试耗时 12m27s · Token 153.3k（in 116.2k / out 37.1k / think 15.7k / cache 13.03M） · 3 轮
- **相关产出**：提交 `5c11fcfe` · [docs/log/tasks/T-20261205-slice-c-2-literals-shells.md](../../../log/tasks/T-20261205-slice-c-2-literals-shells.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 8：预检前自动对齐最新基准（零冲突）（2026-12-06 20:36:47 +09:00）

- **做了什么**：最新基准 develop（23dbe008）已无冲突并入任务分支（6796ee4b），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `6796ee4b`

#### 步骤 9：主控预检与全量回归（2026-12-06 20:43:46 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-2-literals-shells。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m56s
- **相关产出**：提交 `6796ee4b`

#### 步骤 10：独立返工复核（REWORK）（2026-12-06 20:57:25 +09:00）

- **做了什么**：这一轮实施方把上次退回的问题修好了：`(1 << 3).as<i64>()` 这类写法不再崩溃或误报，也补了对应测试，上一轮的全部探针都通过。但验收线这次多测了“移位结果放进小数位置”，比如 `val a: f64 = 1 << 1`。新版检查器直接放行，运行时才报类型错乱；旧版会正确拒绝。这个漏洞首轮就有，是我上一轮没测到。它和上次的问题根子相同：新求解器没把“移位结果的类型就是左边操作数的类型”这条规则建成一条硬约束，只靠零碎补强去补。同类问题连续两轮出现，按规矩要先出一个结构性的修法再动手，所以这次退回，并建议由您确认后再继续。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 12m21s · 测试耗时 1m9s · Token 4.93M（in 42 / out 30.1k / think 7.8k / cache 4.85M） · $2.03 · 22 轮
- **相关产出**：提交 `6243407b` · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework/S01_float_shift.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework/S01_float_shift.jn)（共 23 个探针文件） · [docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework.md](../../../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 11：人工决策 Q1（选 A）（2026-12-06 20:59:53 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按建议。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q1.md](decisions/T-20261205-slice-c-2-literals-shells_Q1.md)

#### 步骤 12：返工修改（第 2 轮）（2026-12-06 21:21:09 +09:00）

- **做了什么**：已按用户 Q1 拍板与铁律 5 完成移位求解的结构重构：彻底删掉首轮加的看穿和克隆补强，让移位结果直接复用左操作数类型，并把浮点数值期望正常下推给左操作数，从而让浮点去向移位统一由第三类算符规则报 E0339，同时把浮点移位量恢复为按规范报 E0313。补齐的 10 条单分支反例语料、验收全部 94 项留出探针、47 项回归、30.6 万节点双树对拍和三刀撤回变异均全部通过，现已提交并整理好日志，可交回独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 14m54s · 测试耗时 6m16s · Token 171.2k（in 125.2k / out 46.0k / think 23.2k / cache 14.05M） · 4 轮
- **相关产出**：提交 `231cbe2f` · [docs/log/tasks/T-20261205-slice-c-2-literals-shells.md](../../../log/tasks/T-20261205-slice-c-2-literals-shells.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 13：主控预检（复用上一轮回归结果）（2026-12-06 21:21:28 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 965441b3 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261205-slice-c-2-literals-shells。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 13s
- **相关产出**：提交 `3c1a71dc`

#### 步骤 14：独立返工复核（NEED_HUMAN）（2026-12-06 21:36:54 +09:00）

- **做了什么**：这一轮实施方按您批准的方案，在求解器里把“移位结果的类型就是左边操作数的类型”建成了一条结构上的硬规则。上一轮被放过去的小数位置移位（如 `val a: f64 = 1 << 1`）现在都会被拒绝，前两轮查出的问题也都修好了，没有剩下放行坏程序的漏洞。只剩一个小毛病：移位次数写成含小数的 if/match 表达式时（如 `1 << (if c { 2.5 } else { 1.5 })`），报错码是 E0345，旧版是 E0313。程序照样被拒，只是错误码不同。这是上一轮“恢复 E0313”的要求没做全，又已经是第三轮了，所以请您定：直接收尾、把这个码的问题登记留给后续单（推荐），还是再退回改一轮。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 14m8s · 测试耗时 1m11s · Token 5.95M（in 40 / out 33.7k / think 7.1k / cache 5.84M） · $2.40 · 22 轮
- **相关产出**：提交 `73512218` · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T01_shift_amount_if_float.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_2_literals_shells_acceptance_probes/rework2/T01_shift_amount_if_float.jn)（共 11 个探针文件） · [docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md](../../../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework2.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 15：人工决策 Q2（选 A）（2026-12-06 21:38:07 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐收尾。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261205-slice-c-solver/decisions/T-20261205-slice-c-2-literals-shells_Q2.md](decisions/T-20261205-slice-c-2-literals-shells_Q2.md)

#### 步骤 16：独立验收与对齐基准（额度上限，自动等待）（2026-12-06 21:38:20 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 10:10pm (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-06 22:15:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 17：独立返工复核（PASS_WITH_NOTES）（2026-12-06 22:18:16 +09:00）

- **做了什么**：切片 C-2 按您的决定收尾，记为已验收。这一单把字面量、容器和四种控制流的类型推导搬进了新求解器，删掉了旧的 FlexMask 补丁，D327、D348、D349 三条台账也一起关掉了。三轮下来已经没有放行坏程序的漏洞，复跑 107 项探针结果和上一轮一致。剩下的一个报错码小偏差记为 D390，另外两条旧版本就有的问题（D388、D389）也已登记，都留给切片 C 后面的单子处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m18s · 测试耗时 0s · Token 3.16M（in 18 / out 10.0k / think 768 / cache 3.12M） · $1.08 · 10 轮
- **相关产出**：提交 `593e09bf` · [docs/tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md](../../../tests/2026-12-06_slice_c_2_literals_shells_acceptance_rework3.md) · [docs/handoff/T-20261205-slice-c-2-literals-shells.md](../../../handoff/T-20261205-slice-c-2-literals-shells.md)

#### 步骤 18：合入本地 develop 并关闭（2026-12-06 22:18:18 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（4dda8c4b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `4dda8c4b`

#### 任务 T-20261205-slice-c-3-single-pass-inst · 切片 C-3：单趟实例化、退役 D41 四张归并表（关 D41/D308/D282/D331/D347）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-06 22:27:56 +09:00）

- **做了什么**：这一步只做开工前的摸底和设计卡，还没有改编译器代码。摸底确认，把泛型实例化改成单趟后要拆掉的旧四张归并表一共 59 处，而且后端对类型集字面量的新注解本来就完全兼容、不用动后端代码；同时也把上次重构后主线新加的独占视图、容器构造和模块函数等保护点，以及预计会受影响的 6 个历史测试文件全部提前锁定。本单没有需要您重新拍板的规范分歧，提交设计卡给核对线复核通过后就可以正式进入编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 9m24s · 测试耗时 0s · Token 367.0k（in 318.4k / out 48.5k / think 24.1k / cache 5.44M） · 1 轮
- **相关产出**：提交 `530697ce` · [docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md](../../../log/tasks/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 2：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-06 22:34:01 +09:00）

- **做了什么**：这一步只核对 C-3 的施工方案，代码一行没动。我按门禁的检索写法自己数了一遍，四张旧的跨趟记录表在 10 个文件里共有 59 处引用，和实施方列的清单逐文件对得上；12 道失败关闭防线、5 刀撤回变异、语料编号也都和权威设计卡一致，方案里没有偷加新的记录表。我用当前编译器把全仓 8279 个文件过了一遍，发现有个探针 b05_generic_struct_vec.jn 和 D331 是同一个毛病，修好后它的结果会变，但没写进预测清单，不补的话合入前的预检会把它当成意外拦下。这算小漏项，所以给了“带补充意见通过”，让实施方编码时顺手补上，不用打回重写方案。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 5m58s · 测试耗时 0s · Token 1.65M（in 46 / out 11.8k / think 3.4k / cache 1.55M） · $1.30 · 25 轮
- **相关产出**：提交 `2859e579` · [docs/handoff/T-20261205-slice-c-3-single-pass-inst.md](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 3：编码与自检（2026-12-06 23:53:46 +09:00）

- **做了什么**：已完成切片 C-3 编码实施、测试锁补齐、5 刀导出副本撤回变异（M3-1～M3-5）、批次新种子 fuzz（464971006）与主控 verify（代码提交 78143758，47/47 通过、impact_scan 0 预测外），随后仅做纯文档收口提交 64931e50 以便 PREFLIGHT 复用 verify 缓存。台账 D41/D282/D308/D331/D347 已推进至“待验收”，交接单状态为“🔎 自检通过，待独立验收”。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 59m24s · 测试耗时 20m17s · Token 1.11M（in 899.6k / out 208.0k / think 85.3k / cache 49.31M） · 2 轮
- **相关产出**：提交 `64931e50` · [docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md](../../../log/tasks/T-20261205-slice-c-3-single-pass-inst.md) · [docs/handoff/T-20261205-slice-c-3-single-pass-inst.md](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 4：预检前自动对齐最新基准（零冲突）（2026-12-06 23:53:52 +09:00）

- **做了什么**：最新基准 develop（019fed60）已无冲突并入任务分支（098b9f2e），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `098b9f2e`

#### 步骤 5：主控预检与全量回归（2026-12-07 00:00:49 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-3-single-pass-inst。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 6m55s
- **相关产出**：提交 `098b9f2e`

#### 步骤 6：独立验收（REWORK）（2026-12-07 00:20:27 +09:00）

- **做了什么**：这一单删掉了编译器里四张跨趟记账表，改成一趟推导直接写结果。`new heap Vec.new()` 和泛型结构体字段 `Vec.new()` 原先会让编译器崩溃，类型集里的字面量原先定错类型，这些都修好了，撤回变异也能精准抓到。没过的地方有三处。第一，`id(null) == null` 这类“null 参与泛型推断”的写法，只要外层函数自己也有个叫 T 的类型参数（这是最常见的写法），就仍然会被放过。第二，“泛型函数名直接当值用”的报错新分支，没有任何测试锁住，把它注释掉之后所有门禁照样全绿。第三，`null == id(null)` 会多报一条无关的 E0312 错误。三处都是本单范围内的局部修复，退回实施线修。另外登记了基线就有的小问题 D391，不算本单的缺陷。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 18m20s · 测试耗时 1m8s · Token 11.69M（in 136 / out 59.6k / think 22.3k / cache 11.40M） · $5.35 · 71 轮
- **相关产出**：提交 `dcc113a9` · [docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md](../../../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/a01_gfv_no_expect.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/a01_gfv_no_expect.jn)（共 55 个探针文件） · [docs/handoff/T-20261205-slice-c-3-single-pass-inst.md](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 7：返工修改（第 1 轮）（2026-12-07 01:02:12 +09:00）

- **做了什么**：切片 C-3 返工已完成三项根治并全绿入账：1) 彻底删除基于名字猜测的 isForeignPlaceholder/hasForeignPlaceholder，改为由 instantiateSig 产出的 undet 掩码（retUsesUndet + isBareUndetParam）精确识别未定返回槽并屏蔽裸未定形参，同名外层类型形参探针 c12～c16 全部精确报 E0345（0 误报 E0339/E0312）；2) 为泛型函数名作值（IdentExpr 与 modFnOf FieldExpr）补齐 E0345-N438..N440 单分支反例与 E0345-P125 可运行正例，ME1/ME2 撤回变异实测全红；3) 比较位两侧按 leftUndetCall/rightUndetCall 对称抑制对侧字面量 E0312 叠报，null == id(null) 精确 1 条 E0345。同时抽离 checkBinaryExprRules（带 shellOf 守卫）消除左深 500 层二元树沿 checkRulesAt 巨栈帧的栈溢出。在提交 3b11b41f 上 orchestrator verify 47/47 全绿、impact_scan 预测外 0、patch_census T=5(-4) R=243(-19) 零新增补丁，随后仅提交任务日志与交接单完成情况汇总（f92a504f），待独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 25m · 测试耗时 16m40s · Token 446.7k（in 352.5k / out 94.2k / think 32.0k / cache 25.32M） · 3 轮
- **相关产出**：提交 `f92a504f` · [docs/log/tasks/T-20261205-slice-c-3-single-pass-inst.md](../../../log/tasks/T-20261205-slice-c-3-single-pass-inst.md) · [docs/handoff/T-20261205-slice-c-3-single-pass-inst.md](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 8：预检前自动对齐最新基准（零冲突）（2026-12-07 01:02:17 +09:00）

- **做了什么**：最新基准 develop（45791ae0）已无冲突并入任务分支（99dd774b），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `99dd774b`

#### 步骤 9：主控预检与全量回归（2026-12-07 01:09:52 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-3-single-pass-inst。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 7m33s
- **相关产出**：提交 `99dd774b`

#### 步骤 10：验收前自动对齐最新基准（零冲突）（2026-12-07 01:09:56 +09:00）

- **做了什么**：最新基准 develop（e5a752f3）已无冲突并入任务分支（ef599791）。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ef599791`

#### 步骤 11：独立返工复核（PASS_WITH_NOTES）（2026-12-07 01:26:07 +09:00）

- **做了什么**：这一轮实施方把首轮退回的三处都改好了。判断“泛型参数有没有推出来”改成看推导结果本身，不再看名字，所以外层函数也叫 T 时不会再误放行。泛型函数名当值用的报错补上了测试。`null == id(null)` 也不再多报一条无关错误。我逐一撤回关键代码，相应测试都会变红，说明这些修复都有测试锁住，所以这一单按已验收收尾。复核中还发现一个老问题：给 `T?` 参数传非空值、又没有类型标注时推不出 T（如 `wrap(3) == null`）。基线其实是靠漏洞蒙混过关，真用到 T 时运行期会失败；现在改成编译期直接报错。仓库现有代码都没用到这种写法，已登记 D392 留后续修。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 8m15s · 测试耗时 7m52s · Token 11.28M（in 76 / out 30.5k / think 9.0k / cache 11.15M） · $3.63 · 40 轮
- **相关产出**：提交 `5e5312fc` · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r01_undet_recv_method.jn](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/rework/r01_undet_recv_method.jn)（共 8 个探针文件） · [docs/tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md](../../../tests/2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md) · [docs/handoff/T-20261205-slice-c-3-single-pass-inst.md](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md)

#### 步骤 12：合入本地 develop 并关闭（2026-12-07 01:26:09 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（169608da，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `169608da`

#### 任务 T-20261205-slice-c-4-explicit-stack-perf · 切片 C-4：显式工作栈根治 D139、性能/补丁指标实测与切片 C 收官

#### 步骤 1：编码与自检（2026-12-07 02:29:47 +09:00）

- **做了什么**：已把类型检查器里的深层表达式遍历全部改成了堆上的显式工作栈，并去掉了硬编码的 24 层深度截断，彻底根治了长链表达式容易爆栈的问题（检查器单独调用可稳定通过 2,905 项乃至 5,000 项以上加法链，端到端命令行从 544 项提升到 946 项，再往上受下游所有权检查限制）。借显式栈顺带消除了深链的重复推导，全仓节点求值次数下降了六成，400 层方法链耗时直降七成以上，同时 1.3 万个程序双树逐节点对拍保持零差异、全量回归 47 项与 3,000 次随机模糊测试全绿。两刀撤回变异均能精准拉红测试，D139 台账已推进到待验收，整个切片 C 的九条台账全部收口，现交独立验收线核验。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 46m50s · 测试耗时 16m35s · Token 746.8k（in 581.0k / out 165.8k / think 52.5k / cache 34.91M） · 1 轮
- **相关产出**：提交 `74eb5bfc` · [docs/log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md](../../../log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md) · [docs/handoff/T-20261205-slice-c-4-explicit-stack-perf.md](../../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md)

#### 步骤 2：预检前自动对齐最新基准（零冲突）（2026-12-07 02:29:58 +09:00）

- **做了什么**：最新基准 develop（2b3969a7）已无冲突并入任务分支（4e4d9ea4），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `4e4d9ea4`

#### 步骤 3：主控预检与全量回归（2026-12-07 02:39:28 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（47/47），已推送工作分支 orch/T-20261205-slice-c-4-explicit-stack-perf。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 9m28s
- **相关产出**：提交 `4e4d9ea4`

#### 步骤 4：独立验收与对齐基准（额度上限，自动等待）（2026-12-07 02:42:32 +09:00）

- **做了什么**：claude 撞上额度上限（You've hit your 5-hour limit · resets 3:10am (Asia/Tokyo)），不算返工、不熔断；等到 2026-12-07 03:15:00 +09:00 后续接原会话（第 1 次等待，上限 4 次）。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s

#### 步骤 5：独立验收（PASS_WITH_NOTES）（2026-12-07 04:18:19 +09:00）

- **做了什么**：这一单把类型检查里处理很长表达式（比如几千项相加、很长的方法链）的递归改成了循环。检查器自身不再因为表达式太深而爆栈，可检上限从 544 项提到了 2,905 项，常规耗时守卫也明显变快。我复现了实施方报的上限数字，回退两处关键改动后测试都会按预期报错；按五个维度写的深链探针两侧结论一致，剩下的爆栈都出在下游所有权检查，那部分本来就不在本单范围内，基线上也一样。另外发现一个性能问题：全是字面量的超长链和带报错的超长链检查起来特别慢，900 项要几分钟，基线只要几秒。查下来根子是之前切片就有的“每层都重算一遍”结构，以前被深度截断掩盖了（截断又快又会误报），检查结论本身没有错，所以登记为结构债 D393 留给后续处理，不挡本单通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 1h4m · 测试耗时 1m54s · Token 10.65M（in 142 / out 63.1k / think 24.7k / cache 10.46M） · $4.41 · 73 轮
- **相关产出**：提交 `eb555306` · [docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md](../../../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md) · [docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/gen_probes.mjs](../../../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/gen_probes.mjs)（手写小探针 + 按需生成器；原 42 个静态生成压测大文件已移出追踪，见同目录 `README.md`） · [docs/handoff/T-20261205-slice-c-4-explicit-stack-perf.md](../../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md)

#### 步骤 6：合入本地 develop 并关闭（2026-12-07 04:18:22 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（793ec2e8，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `793ec2e8`
<!-- ORCH:END:human_log -->

### 附 3：最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261205-slice-c-1-solver-core · 切片 C-1：局部双向约束求解器底座（solver.ts）、单测（E47）与离线双树对拍工具（solver_diff.ts）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h59m（Agent 2h28m + 测试 1h30m）
- **累计 Token 与费用**：agy 749.3k · claude 8.56M ($6.39)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-slice-c-1-solver-core.md) · [交接单](../../../handoff/T-20261205-slice-c-1-solver-core.md) · [详细流水](runs/T-20261205-slice-c-1-solver-core.md)
- **需你留意的任务事项（共 9 项）**：
  - 本单零修改既有生产检查器，但 G4 期间 2 核宿主机受并发批次高负载（load 5.55～9.07）影响，E38 检查耗时守卫在提交态（2.61s/3.48s/9.93s）与基准 1182a735（2.61s/4.34s/13.53s）均 2/3 超阈值，请验收线在低负载窗口复验 E38。
  - 为保证 solver_diff.ts 矩阵与模糊输入同源，向 compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 各新增只读 --emit-units=<path> 选项，不影响任何既有 CLI 与门禁行为。
  - 为保证 solver_diff.ts 矩阵与模糊输入同源，compiler/tools/soundness_matrix.ts 与 compiler/tools/fuzz.ts 保留只读 --emit-units=<path> 选项，不影响既有 CLI 与门禁行为。
  - 返工修复 B2 后，?opt_int / ?opt_float 遇 InferNullable(...)（H13）自然收敛为零诊断、外壳 i64?、内层数值叶子 i64+NullLift，供 C-2 接入四壳时沿用。
  - 本单没有关闭也没有新登记任何台账；交接单没有点名台账或提案，todo.md 没有 C-1 单独的待办行，本轮不改。
  - H13/H20（?opt_int 遇 InferNullable）的合流结果由首轮的“E0312，外壳 <opaque>?”变为“零诊断，外壳 i64?”；设计卡表 1 没有列出这一格，C-2 接入时要用 solver_diff 和基线对照确认这个口径。
  - commitSession 先写 slot 的 coerce、后写 pendingCoerces，叶子既有 ToDyn 这类叶子级转换又走过 InferNullable 分支时，补挂的 NullLift 会被覆盖；目前没有构造出合法的触发程序，建议 C-2 接入时合并成一处写入。
  - InferNullable 分支里第二道 occurs check 是冗余防御（R5 等价变异），保留无害。
  - 首轮告知仍然成立：solver_diff 没覆盖 check.ts:2174 这条路径；fuzz.ts --emit-units 在 --gc-fault 档下生成的单元序列与真实运行不同。

#### T-20261205-slice-c-2-literals-shells · 切片 C-2：字面量、容器与控制流四壳统一迁移，退役 FlexMask（关 D327/D348/D349）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h44m（Agent 2h46m + 测试 57m28s）
- **累计 Token 与费用**：agy 2.04M · claude 23.32M ($10.99)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-slice-c-2-literals-shells.md) · [交接单](../../../handoff/T-20261205-slice-c-2-literals-shells.md) · [详细流水](runs/T-20261205-slice-c-2-literals-shells.md)
- **需你留意的任务事项（共 12 项）**：
  - 既有语料 E0345-N376～N379 在 G-41 时期写成 expect: E0345 属旧 FlexMask 实现兜底产物、非用户裁定结果；本单按 R02 §1.1 第 4 条与 Q1=A（S-3）已迁至 E0313-N31～N34（删除旧文件），并将 H11_tuple_i64_to_f64/{s2a,s2b,s2c}.jn 纳入 impact-predict。
  - impact_scan 检出历史探针 docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/unchk/u15_nullable_slot_float.jn（var o: i64? = null; o = 2.5）与 D349 同根（原 litRangeCheck 漏解包 TypeNullable 致基线零诊断放行并在 jrt 报 illtyped），现由 unwrapLitTarget 统一稳定报 E0313@3:7，已补入 impact-predict expected_new_reject 并经 verify 通过。
  - soundness_matrix.ts 中 SH/if/noexp/mix_cont_bad_f 仅校验 expect: reject（未锁死必须为 E0313 而非 E0345），故 M2-4a/M2-4b 撤回变异由 spec_corpus 单分支语料 E0313-N31～N35 精准锁死并变红。
  - docs/ledger/compiler.md 已为 D327、D348、D349 追加“已修，待独立验收”轨迹；批次 fuzz_seeds.json 已登记新种子 464971002（未改全局 docs/tests/fuzz_seeds.json 与 docs/design/specs/）。
  - 返工单测与语料锁均在 solver.ts 根因处闭环，未改动首轮台账状态（D327/D348/D349 保持“已修，待独立验收”）且未引入额外补丁指标增长（patch_census 与首轮持平）。
  - 按权威设计卡 §3.1.4（数值期望下推 lhs）、R03 §1.2 第三类（同 val a: f64 = 1 & 2）及基线零漂移原则，整数字面量移位进浮点去向（含与 2.5 在数组/壳内合流）统一报 E0339，可空浮点位 val a: f64? = 1 << 1 报 E0345，浮点字面量移位量 1 << 2.5 恢复报 E0313（详见任务日志 §8.1 真值表）。
  - 本轮结构重构净删 solver.ts 47 行，patch_census 与首轮持平无补丁增长；docs/ledger/compiler.md 中 D327/D348/D349 保持“已修，待独立验收”待复核关闭。
  - 新登记 D390（本单引入，经用户 Q2=A 同意留后续单）：移位量是含浮点字面量的 if/match 壳时报 E0345，基线报 E0313；程序仍被拒，不是健全性问题。
  - 基线既有台账仍开放：D388（(1 + 1) ?? 2.5 进 f64 放行、jrt illtyped）与 D389（(1 << x, 2).p0 误报 E0348），建议随切片 C 后续单处理。
  - D327、D348、D349 已追加“已验收（根本）”，总览状态改为“已验收”；docs/plan/todo.md 里没有本单单独的待办行，批次行等 C-3/C-4 完成再勾。
  - 两处补丁性质的修法留档：算术不提升可空守卫（已有语料锁 E0345-N432），以及浮点移位量按语法形状判断（D390），C-3/C-4 改写求解器时应顺带收口。
  - 门禁覆盖面：回归、solver_diff、差分和 fuzz 都没有“移位 × 浮点”和“?? 左侧字面量算术 × 浮点”这两种写法，建议在 E32 转换网格或 fuzz 算子里补上。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 第 3 条写“不修改 docs/design/specs/”，但回测清单 regression_catalog.md 也放在 docs/design/specs/tests/ 下，按惯例新增语料后要更新 E16 行；交接单没说这个目录是否算在禁改范围内。已在 step0_notes 第 5 条按条文本意裁断：禁改指规范卷正文，可以只更新 E16 计数行。

#### T-20261205-slice-c-3-single-pass-inst · 切片 C-3：单趟实例化、退役 D41 四张归并表（关 D41/D308/D282/D331/D347）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 3h6m（Agent 2h6m + 测试 1h0m）
- **累计 Token 与费用**：agy 1.92M · claude 24.62M ($10.27)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-slice-c-3-single-pass-inst.md) · [交接单](../../../handoff/T-20261205-slice-c-3-single-pass-inst.md) · [详细流水](runs/T-20261205-slice-c-3-single-pass-inst.md)
- **需你留意的任务事项（共 13 项）**：
  - compiler/tests/builtins/run_tests.ts:1385（P31-2 T26）原写 assert(SlotPut.Placed(0) == SlotPut.Placed(0)) 依赖与 D347 同源的比较位外域占位 T:=T 自绑定漏洞；修复 D347 后按 R03 §3.5 拒绝未定 T，已对齐为与 E0339-P42.jn 一致的 val sp: SlotPut<i64> = SlotPut.Placed(0); assert(sp == SlotPut.Placed(0))。
  - solver_diff（base 91dd994c，12,985 单元 / 339,818 节点）除白名单 D308（17 处）、D282/D331（4 处）、D347（4 处）外，存在 143 处零诊断差异的纯节点净化：单趟 CallExpr.ty 消除旧两趟无期望 synth 残留的未替换占位 T/K/V（81 处），以及退役 D41 四表后已报 E0345 未定反例不再向 e.inst 写入未定占位 [T]（62 处）；全部 12,985 单元诊断差异仅含白名单新增 D282/D347 语料变异体 5 条（spec_corpus/matrix/k0/library/benchmarks/grid 均 0 诊断差异）。
  - D318 语句位 3 个历史探针（d318b_assoc_stmt.jn、d318_check/bad_stmt.jn、d318_check/ok_stmt.jn）实测均保持原状（TyCoverageError），严格遵守第 0 步核对红线，未关闭 D318。
  - b05_generic_struct_vec.jn（D331 同根）已按第 0 步核对补充加入 impact-predict expected_new_accept，实测零诊断通过。
  - backend/js/gen.ts literal() 对 D308（e.ty = TypeName(T)）原生兼容，本单零改动 backend/ 与 runtime/；已登记本批次新 fuzz 种子 464971006 至 docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json。
  - 语句位模块限定泛型函数名作值（a13：`std.mem.replace`）按 R03 §3.4 / D341 裁定现被正确拒绝（E0345），已新增单分支反例 E0345-N440.jn 与可运行正例 E0345-P125.jn 锁死（ME2 撤回变异实测变红）。
  - 将 BinaryExpr 规则检查从 checkRulesAt 抽离为独立函数 checkBinaryExprRules 并在 checkRules 中经 shellOf(e) === null 守卫直分派，消除左深 500 层二元树沿巨栈帧递归引发的 V8 栈溢出（E38 add500 CPU 2.05s / 阈值 6.0s），patch_census 零增。
  - docs/ledger/compiler.md 已按只追加规则在 D347 状态轨迹末尾补记本次返工说明（状态保持待验收）。
  - 新登记 D392（🟡 Minor，基线既有）：非可空实参进泛型 T? 形参、又没有期望类型时推不出 T。本单起 `wrap(q) == null`、`wrap(q) ?? 0` 一类写法由“检查放行、被调体用 T 字典时运行期 unrunnable”改为编译期 E0345/E0348；impact_scan 预测外 0，现有代码不受影响。
  - D391（Opt.N == Opt.N 零诊断放行）仍开放，本单未处理；docs/plan/todo.md 已新增 D391/D392 后续待办。
  - BinaryExpr 规则检查已抽成独立函数 checkBinaryExprRules（为避开 E38 左深二元树的栈溢出），经逐行对照语义不变；后续改比较/算术规则须改这个函数。
  - BumpArena 泛型方法分支仍不产出未定掩码（与 merge-base 一致），这条路径上的未定 T 不经 D347 防线，暂无探针命中。
  - D41/D282/D308/D331/D347 总览状态已改为已验收，详情卡片已追加“已验收（根本）”。

#### T-20261205-slice-c-4-explicit-stack-perf · 切片 C-4：显式工作栈根治 D139、性能/补丁指标实测与切片 C 收官

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 2h19m（Agent 1h51m + 测试 27m56s）
- **累计 Token 与费用**：agy 746.8k · claude 11.31M ($5.25)
- **详细文档**：[任务日志](../../../log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md) · [交接单](../../../handoff/T-20261205-slice-c-4-explicit-stack-perf.md) · [详细流水](runs/T-20261205-slice-c-4-explicit-stack-perf.md)
- **需你留意的任务事项（共 11 项）**：
  - ty_audit 在 benchmarks 集检出的 6 处 IdentExpr 缺 ty 均来自 bf2ce324 新增的 benchmarks/std_probes/math_scale.jni 中已解析模块路径前缀 math（非值位置，与 C-3 终态一致，非本单回归），其余 6 个核心输入集 117,983 节点覆盖率全为 100.0%、写入冲突 0。
  - 端到端 jenny check CLI 左深加法链上限由 544 项升至 946 项，947 项爆在下游 ownership_checker.ts:3577（containsUserDrop）；经 coreOf 的 decl_check 单独调用达 2,905 项（2,906 项爆在上游 core/lower.ts:59），直造 Core AST 达 5,000+ 项无 decl_check 爆栈，均严守交接单范围未改动上游与下游。
  - 除交接单点名模块外，顺手将实际先于 checkTopDecls 爆栈的 bounds.ts walkTypes 以及 synth.ts synthSettled/isDeferrableLitExpr/bindCond、check.ts runCheckStack/litFits、type_utils.ts placeKey、unprovable.ts probeRef 一并显式栈化并清理死代码 decl_index.ts:resolveAssocBinding，双树对拍 0 差异。
  - C.3 patch_census 中 decl_check* 旁注表 T 已归零（4→0，全仓 5 达最优目标）、K 恒 0、R 全仓 -27、W 全仓 -5；S/F/W 绝对值高于设计卡乐观目标系正则计入 shellOf 后的 coalesce/EXPR_KINDS 及常规 TypeExpr/Pattern/Stmt switch，切片 C 期间全仓 S 净增 0、W 净降 5。
  - 本批次 fuzz 新种子 464971009 已追加登记至批次 fuzz_seeds.json（phase: IMPLEMENTING），未改写全局 fuzz_seeds.json。
  - 新登记 D393（⚪ 结构债，开放）：左深链每层二元节点都重新收集并求解整棵左子树，导致纯字面量深链和带错深链的检查耗时约为三次方。900 项字面量链要 191～227s（merge-base 只要 3.8s），带错字段链 900 项要 951s（基线 127s）；检查结论与基线一致，不是健全性问题，不阻塞 D139。
  - 实施日志说本单“消除 O(N²) 重复求值”，这只对合法的变量链、方法链和字段链成立；纯字面量链在基线被 depth>24 截断掩盖（快但会误报 E0348），本单按交接单去掉截断后问题才显出来。
  - synthMemo 在同一次 inSettleExtent 内跨语句存活，命中时只比 env 的身份和尺寸；撤回变异 V4 证实现行语言下没有可观测影响，但将来放开遮蔽或在原 env 上撤销窄化时需要复核。
  - 端到端 CLI 仍会在下游 ownership_checker.ts 和 borrow_cfg 爆栈（例如 && 链 900 项、方法链 900 层），基线同样如此，交接单 §2 已明确排除在本单范围外。
  - E38 耗时守卫的三个探针都是合法程序，覆盖不到纯字面量深链和报错路径的耗时。
  - 收尾：D139 状态追加为已验收（根本），切片 C 的 9 条同根台账已全部验收；todo.md 中切片 C 的三处待办已勾选。
<!-- ORCH:END:human_summary -->
