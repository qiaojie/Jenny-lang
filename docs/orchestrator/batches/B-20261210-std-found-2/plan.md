# 批次 `B-20261210-std-found-2` 计划与执行记录

> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 第一部分：Agent 与工具索引

### 1. 任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261210-std-found-2a-generics-invariant | Std-Found-2a：泛型、结构体不变式与类型集清障 8 项根治（关 D414～D418、D421、D440～D442 并退役 T21） | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261210-std-found-2a-generics-invariant | [交接单](../../../handoff/T-20261210-std-found-2a-generics-invariant.md) · [流水](runs/T-20261210-std-found-2a-generics-invariant.md) |
| T-20261210-std-found-2b-p42-hw-intrinsics | Std-Found-2b：落地已拍板 P-42 v1.1（C99 硬件内建真化 + scalars.jni 4 组 76 处硬件算术原语） | T-20261210-std-found-2a-generics-invariant | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 develop（进度 7/7） | orch/T-20261210-std-found-2b-p42-hw-intrinsics | [交接单](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md) · [流水](runs/T-20261210-std-found-2b-p42-hw-intrinsics.md) |
<!-- ORCH:END:tasks -->

### 2. 问题与待办索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261210-std-found-2a-generics-invariant | 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §4.2 #3 建议用 rg / grep | 低 | 已处理 | [issues/T-20261210-std-found-2a-generics-invariant.md](issues/T-20261210-std-found-2a-generics-invariant.md) | — |
| P02 | T-20261210-std-found-2a-generics-invariant | 完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-：本单交接单第 2 项（D416）要求“ | 中 | 已处理 | [issues/T-20261210-std-found-2a-generics-invariant.md](issues/T-20261210-std-found-2a-generics-invariant.md) | — |
| P03 | T-20261210-std-found-2a-generics-invariant | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 1 要求执行类正例断言可区分对错的计算值，但 jenny run  | 低 | 已处理 | [issues/T-20261210-std-found-2a-generics-invariant.md](issues/T-20261210-std-found-2a-generics-invariant.md) | — |
| P04 | T-20261210-std-found-2a-generics-invariant | 验收线退回：compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef：bpDeclForInv 不再回退裸名 ct | 低 | 已处理 | [issues/T-20261210-std-found-2a-generics-invariant.md](issues/T-20261210-std-found-2a-generics-invariant.md) | — |
| P05 | T-20261210-std-found-2b-p42-hw-intrinsics | 补触点：§5.2 触点矩阵和 §4 都要加上 compiler/src/backend/c99/emit_decl.ts，它是现行标量 C 辅助函数的定义处，包 | 低 | 已处理 | [issues/T-20261210-std-found-2b-p42-hw-intrinsics.md](issues/T-20261210-std-found-2b-p42-hw-intrinsics.md) | — |
| P06 | T-20261210-std-found-2b-p42-hw-intrinsics | 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求不要 cd 离开验收 worktree，但 Bash 工具在附加工作目录（只读 | 低 | 已处理 | [issues/T-20261210-std-found-2b-p42-hw-intrinsics.md](issues/T-20261210-std-found-2b-p42-hw-intrinsics.md) | — |
<!-- ORCH:END:issues_index -->

### 3. 人工决策记录

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | T-20261210-std-found-2a-generics-invariant | 规范裁定：完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact- | 已拍板 | 选 A：按推荐 | [decisions/T-20261210-std-found-2a-generics-invariant_Q1.md](decisions/T-20261210-std-found-2a-generics-invariant_Q1.md) |
<!-- ORCH:END:decisions_index -->

---

## 附录：给人看的任务说明与实施过程

### 附 1：批前审阅说明（给负责人）

- **背景与目标**：批 A（`B-20261209-ref-wave0` 5 单）与并行批 A′（`B-20261209-std-found-4` 1 单）已全部验收合入 `develop`，您也已于 2026-12-10 按推荐全选 A 拍板微型提案 [`P-42 v1.1`](../../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)（`P42-Q1=A` / `P42-Q2=A` / `P42-Q3=A`）。本批次（**批 B**）紧接其后，一次性补齐正式版标准库 `std.math` / `std.cmp` / `std.rand` / `std.hash` / `std.time.Duration` 所需的全部编译器泛型与硬件算术原语地基，并彻底清零全仓最后一个在用临时措施 `TEMP(T21)`。**本批次与并行批 B′（`B-20261210-ref-ownership`，纯 `verify/ownership*` + `borrow_cfg/build.ts`）零源码文件冲突，可完全并行启动。**
- **2 张单子逐一做什么（串行顺序，均走第 0 步设计卡 + 独立核对）**：
  1. **`Std-Found-2a`（8 项一次性根治 + `TEMP` 归零）**：
     - 根治 `D415`（多段模块路径泛型调用，顺删 `std.mem` 特判）、`D416`（`.jni` `jenny_test` 含辅助 `struct` 导入作用域与测试收集）、`D417`（泛型类型别名关联函数调用）、`D418`（`jrt` 补齐结构体 `invariant` 运行期断言与 C99 1:1 对齐）；
     - 在中立层 `sema/type_subst.ts` 扩展原语标量关联类型投影归约，同单关闭 `D421`（`T.Unsigned` 传入 `<U: UnsignedInt>`）与按 `REF-Q2 = B` 并入的 `D414` 并**退役最后一个临时措施 `T21`**；
     - 根治新正式领号的 3 项类型集泛型障碍：`D440`（`jrt` `n.leading_zeros()` 返回 `isize` 误按 `T` 定型）、`D441`（C99 `T.BITS`/`T.MIN`/`T.MAX` 报 `UNRESOLVED_IDENT`）、`D442`（`<T: Int>` 直接调 `T.default()`）。
  2. **`Std-Found-2b`（落地已拍板 `P-42 v1.1`）**：
     - 将 C99 `emit_builtin.ts` 现有位计数/字节反转/旋转/受检加减乘从 64 步软件循环升级为真 GCC/Clang `__builtin_*`（含 `v == 0` 防 UB 守卫 + 标准 C99 回退）；
     - 在 `library/builtin/scalars.jni` 下沉 4 组共 76 处硬件算术原语（`mul_add` FMA、`round_ties_even`、`widening_mul`/`carrying_add`/`borrowing_sub`、`reverse_bits`、`overflowing_*`），跑 `builtin-sync` 同步 `builtins*.gen.ts` 与 `R17`、`R02 §1.3`，打通 `builtin_target_alias.ts` 元组映射与类型集泛型元组返回 `(Self, Self)` / `(Self, bool)` 四端闭环（`jrt.ts` 用 `BigInt` 精确单次舍入确保 FMA 0 ULP 分叉）。
- **明确不做什么**：两单均严格禁触 `verify/ownership_checker.ts`、`verify/ownership/`、`verify/borrow_cfg/build.ts`、`state_reset.ts` 与 `patch_census.py`（保与批 B′ 零冲突）；不修改 `library/std/` 业务代码（`Std-Found-3`/`5` 与首批正式版 `.jni` 冻结紧接本批后推进）。
- **开跑前置**：请审阅本节并推送 `develop`，随后即可与 `B-20261210-ref-ownership` 并行启动 `node tools/orchestrator.ts run B-20261210-std-found-2`。

### 附 2：任务实施记录

<!-- ORCH:BEGIN:human_runs -->
*尚未开始执行。*
<!-- ORCH:END:human_runs -->

### 附 2. 实施与验收过程（按步骤自动追加）

<!-- ORCH:BEGIN:human_log -->
#### 任务 T-20261210-std-found-2a-generics-invariant · Std-Found-2a：泛型、结构体不变式与类型集清障 8 项根治（关 D414～D418、D421、D440～D442 并退役 T21）

#### 步骤 1：第 0 步：触点扫描与设计卡（待用户裁定）（2026-12-10 13:30:03 +09:00）

- **做了什么**：我已完成这 8 项编译器清障的全面摸底，把每一项的精确根因、改造方案和防线清单写进了第 0 步设计卡，顺带还查出 C99 侧目前漏了公开方法出入口的不变式检查，可以同单补齐对齐双后端。停下来请你拍板是因为发现了一处前后两张单子的规则打架：本单要求运行蓝图测试时只跑当前模块自己的用例，但前两天刚合入的 C99 单子为了对齐旧行为，反过来把 C99 改成了连带运行所有被导入依赖的用例并锁进了回归门禁；实测混跑依赖用例还会导致导入标准库时把库里私有的测试辅助函数编崩。建议按选项 A 把两个后端统一改成默认只跑入口模块自己的测试、同时保留全依赖开关，拍板后我就立刻更新设计卡进入核对与编码。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 16m16s · 测试耗时 0s · Token 998.9k（in 908.7k / out 90.2k / think 54.6k / cache 16.26M） · 1 轮
- **相关产出**：[docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md](../../../log/tasks/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 2：人工决策 Q1（选 A）（2026-12-10 15:39:30 +09:00）

- **做了什么**：用户拍板选择 A（resume）：按推荐。
- **执行信息**：human · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：[docs/orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md](decisions/T-20261210-std-found-2a-generics-invariant_Q1.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-10 15:42:05 +09:00）

- **做了什么**：我已经把你刚拍板的 Q1 选项 A 正式写进了第 0 步设计卡，明确让 jrt 和 C99 双端默认都只跑入口模块自己的蓝图测试，同时保留全依赖可选开关并补齐对应防线与门禁调整清单。现在待裁定项已经清零，设计卡覆盖全部 8 项清障和 1 项顺手对齐 C99 公开方法不变式的连带修复，可以立刻交给验收线做第 0 步核对，核对通过就能动手编码了。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 2m32s · 测试耗时 0s · Token 498.7k（in 483.4k / out 15.3k / think 3.4k / cache 3.29M） · 2 轮
- **相关产出**：提交 `8b31e5d3` · [docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md](../../../log/tasks/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 4：第 0 步独立核对（PASS_WITH_NOTES）（2026-12-10 15:44:46 +09:00）

- **做了什么**：这一步只核对实施方的修复方案，还没改代码。8 个泛型、结构体不变式相关的编译器缺陷，方案都找到了具体出错位置。修法复用了已有的统一归约逻辑，没有另建一套并行规则；和另一批并行任务独占的 4 个文件也明确不碰。我补了几条遗漏要求：还有几个代码点没列进清单；参考执行器判断“哪个是入口模块”必须和 C99 用同一来源；不变式“织入哪些方法”两个后端要共用同一个判断。这些都是工程层面的补充，不涉及新语言规则，所以带备注放行。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m37s · 测试耗时 0s · Token 1.75M（in 44 / out 16.5k / think 7.1k / cache 1.63M） · $1.51 · 22 轮
- **相关产出**：提交 `fa475224` · [docs/handoff/T-20261210-std-found-2a-generics-invariant.md](../../../handoff/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 5：编码与自检（2026-12-10 16:40:20 +09:00）

- **做了什么**：已完成 Std-Found-2a 全部 8 项编译器清障根治（覆盖多段模块泛型调用、蓝图测试辅助结构体与入口隔离、泛型类型别名关联调用、结构体不变式双端编织、关联类型投影归约与运行期字典解引用、类型集标量方法/常量/默认协议）并正式退役全仓最后一个活跃临时措施 T21。按用户 Q1=A 拍板，jrt 与 C99 双端默认改为只执行入口模块自身的蓝图测试，保留全依赖去重开关。提交态统一预检与 50 项全量回归、5 遍乱序交叉核对、3000 轮新种子差分模糊（0 健全性缺陷）及 7 刀撤回变异全部通过，现转交独立验收线核查。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 45m46s · 测试耗时 9m46s · Token 906.5k（in 706.5k / out 199.9k / think 59.3k / cache 52.17M） · 3 轮
- **相关产出**：提交 `b3a82361` · [docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md](../../../log/tasks/T-20261210-std-found-2a-generics-invariant.md) · [docs/handoff/T-20261210-std-found-2a-generics-invariant.md](../../../handoff/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 6：预检前自动对齐最新基准（零冲突）（2026-12-10 16:40:22 +09:00）

- **做了什么**：最新基准 develop（93d8445c）已无冲突并入任务分支（ef3346c0），预检实测的就是将要验收的树。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `ef3346c0`

#### 步骤 7：主控预检与全量回归（2026-12-10 16:46:08 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261210-std-found-2a-generics-invariant。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5m44s
- **相关产出**：提交 `ef3346c0`

#### 步骤 8：独立验收（REWORK）（2026-12-10 17:02:48 +09:00）

- **做了什么**：这一单一次修了 8 个编译器问题，涉及泛型、结构体不变式和类型集。验收线自己写了 17 组新探针，在新旧编译器上逐一对比，又故意撤回 5 处关键修复，每次测试都正确变红，可以确认 8 项主体修复是真修好了。但发现一处新引入的问题：C99 后端判断方法是不是 pub 时会按函数名去别的模块找同名声明，结果把结构体的私有方法也当成 pub 去检查不变式。同一个合法程序，jrt 正常跑完，C99 却报违约中止，旧版本两端都正常。修法只要改一行，所以退回实施方修复并补回归测试。另外顺带发现 4 个旧版本就有、和本单无关的小问题，已登记为 D443～D446，留给后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 15m22s · 测试耗时 1m15s · Token 18.51M（in 196 / out 77.0k / think 25.5k / cache 18.14M） · $7.48 · 102 轮
- **相关产出**：提交 `10143495` · [docs/tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md](../../../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md) · [docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/README.md](../../../tests/2026-12-10_std_found_2a_generics_invariant_probes/README.md)（共 37 个探针文件） · [docs/handoff/T-20261210-std-found-2a-generics-invariant.md](../../../handoff/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 9：返工修改（第 1 轮）（2026-12-10 17:13:59 +09:00）

- **做了什么**：第 1 轮返工已全部完成并通过主控自检：已把实例方法的蓝图声明查表统一收进两端共用的中立查找函数，彻底去掉 C99 不变式判定里的裸函数名回退，跨模块同名顶层公开函数不再误伤结构体的私有方法。同时补齐了跨模块私有方法不变式防串扰和包内非入口模块仅跑自身测试两条双端常驻回归测试，修复前精准复现故障、修复后两端结果完全一致，并完成了撤回变异验证与全量 50 项回归。台账、任务日志与交接单返工汇总已同步提交，等待独立验收复核。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 6m13s · 测试耗时 4m55s · Token 129.6k（in 107.7k / out 21.9k / think 6.0k / cache 11.10M） · 4 轮
- **相关产出**：提交 `3ddd4533` · [docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md](../../../log/tasks/T-20261210-std-found-2a-generics-invariant.md) · [docs/handoff/T-20261210-std-found-2a-generics-invariant.md](../../../handoff/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 10：主控预检与全量回归（2026-12-10 17:17:59 +09:00）

- **做了什么**：主控预检与全量 regress 全部通过（50/50），已推送工作分支 orch/T-20261210-std-found-2a-generics-invariant。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 3m56s
- **相关产出**：提交 `8b7a1303`

#### 步骤 11：独立返工复核（PASS_WITH_NOTES）（2026-12-10 17:21:38 +09:00）

- **做了什么**：上一轮退回的原因是 C99 后端把结构体的私有方法错当成公开方法，在里面检查不变式，导致合法程序在 C99 下报错中止，而 jrt 正常。这次实施方把“按什么名字找方法声明”改成两个后端共用的同一个函数，只按“类型名.方法名”查找。同一个程序现在两端都返回 −9496，跟旧版一致。验收线又故意撤回这次的修复，新加的测试都能抓到；首轮写的所有探针也重新跑了一遍，结果没变。本单 8 个问题和最后一个临时措施 T21 正式验收关闭；首轮顺带发现的 4 个旧问题 D443～D446 跟本单无关，继续留给后续处理。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 2m20s · 测试耗时 1m15s · Token 3.52M（in 22 / out 10.4k / think 1.4k / cache 3.47M） · $1.24 · 12 轮
- **相关产出**：提交 `d35f5d57` · [docs/tests/2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md](../../../tests/2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md) · [docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/README.md](../../../tests/2026-12-10_std_found_2a_generics_invariant_probes/README.md) · [docs/handoff/T-20261210-std-found-2a-generics-invariant.md](../../../handoff/T-20261210-std-found-2a-generics-invariant.md)

#### 步骤 12：合入本地 develop 并关闭（2026-12-10 17:21:40 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（9fc55e8e，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `9fc55e8e`

#### 任务 T-20261210-std-found-2b-p42-hw-intrinsics · Std-Found-2b：落地已拍板 P-42 v1.1（C99 硬件内建真化 + scalars.jni 4 组 76 处硬件算术原语）

#### 步骤 1：第 0 步：触点扫描与设计卡（2026-12-10 17:35:10 +09:00）

- **做了什么**：已完成 Std-Found-2b 的第 0 步全链路触点扫描与结构设计卡落盘，未改任何实现代码。设计卡完整锁定了 P-42 的 4 组 76 处标量硬件算术原语、32/64 位元组返回四端闭环、jrt 基于 BigInt 的 0 ULP 精确单次舍入 FMA 与向偶数舍入证明、以及 C99 硬件内建（含 0 值防 UB 守卫与 32 位四乘拼装）方案。扫描中顺带查出 C99 窄有符号整数右移的一处 2 行整提升旧缺陷并按 SOP 门槛单列为连带修复项，同时规划了批次新 fuzz 种子，全单无待用户裁定项，已提交待验收线核对。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 13m25s · 测试耗时 0s · Token 515.3k（in 443.1k / out 72.1k / think 44.1k / cache 13.09M） · 1 轮
- **相关产出**：提交 `d55b3972` · [docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 2：第 0 步独立核对（MINOR_FIX）（2026-12-10 17:38:45 +09:00）

- **做了什么**：这一步只审实施方的施工图，没有改任何代码。施工图整体方向对：新增 76 个硬件算术方法的清单、32/64 位类型映射、jrt 的精确 FMA 算法、各后端的改法和防线都核对过，没发现问题。但它漏看了一个关键文件：C 后端生成代码的前导段（emit_decl.ts）里早就有一组同类辅助函数，其中 __jn_popcount64 与施工图计划在 rt_core.h 新加的函数同名。照原方案做，C 编译会直接报重定义，还会多出两套溢出判定逻辑。所以退回让实施方补上这个触点，并确定这类辅助函数只放一处；这类改动预计一轮就能补好。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 3m31s · 测试耗时 0s · Token 3.06M（in 58 / out 21.7k / think 12.2k / cache 2.90M） · $2.11 · 31 轮
- **相关产出**：[docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 3：第 0 步：触点扫描与设计卡（2026-12-10 17:41:55 +09:00）

- **做了什么**：已按验收线首轮核对的 8 项意见完成第 0 步设计卡修订并提交，仍未改任何实现代码。本次补全了 C99 前导文件里的旧位循环和受检算术触点，拍板由运行期核心头作为唯一硬件原语定义处、删掉前导里会重定义冲突和无人调用的旧函数，并将新节标签改名避开栈模块编号冲突。同时已写清双路径零告警编译要求、模式解构“先跑出红用例再动”原则，以及防止普通浮点乘加被编译器误融合成 FMA 的对照探针，等待验收线复核放行。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 3m8s · 测试耗时 0s · Token 67.2k（in 42.4k / out 24.8k / think 3.5k / cache 2.58M） · 2 轮
- **相关产出**：提交 `5e920809` · [docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 4：第 0 步独立核对（PASS）（2026-12-10 17:42:27 +09:00）

- **做了什么**：上一轮退回是因为施工图漏看了 C 后端里一组已有的同类辅助函数，照原方案做会让 C 编译报同名重定义，还会多出两套溢出判定。这一轮实施方已改好：旧的同名函数和重复的溢出判定函数一并删掉，原来调用它们的 4 处改为调用新函数，所有硬件算术辅助函数只保留在一个文件里。新小节也已改成不与现有编号冲突的名字，生成代码的检查范围扩大到公共前导部分。我逐项对过行号和调用点，没有遗漏，可以进入编码。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 27s · 测试耗时 0s · Token 840.9k（in 10 / out 2.6k / think 826 / cache 792.8k） · $0.58 · 6 轮
- **相关产出**：[docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 5：编码与自检（2026-12-10 18:16:41 +09:00）

- **做了什么**：本轮已按核对通过的设计卡完整落地 P-42 v1.1：C99 后端的位运算与受检算术已全部切换为真硬件内建并统一收口到单一运行时定义源，同时在标量真值源、检查器、参考执行器与 C99 后端四端补齐了浮点融合乘加、银行家舍入、多字进借位与宽乘、位反转及溢出算术共 4 组 76 处原语，并顺手根治了窄有符号负数右移的历史提升缺陷。提交态主控自检 50 项全量回归、Clang 与 GCC 双工具链的硬件/便携回退双路径测试、新种子 3000 样本 fuzz 以及 5 刀撤回变异全部一次通过，零健全性缺陷且零预测外语料影响，现已整洁提交并转交独立验收。
- **执行信息**：agy-code（gemini-4-neon-high） · Agent 耗时 28m57s · 测试耗时 5m16s · Token 619.6k（in 476.4k / out 143.2k / think 35.3k / cache 24.35M） · 3 轮
- **相关产出**：提交 `26a2e0db` · [docs/log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md) · [docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 6：主控预检（复用上一轮回归结果）（2026-12-10 18:16:51 +09:00）

- **做了什么**：主控预检通过；全量 regress 复用上一轮在 e2fdc010 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 orch/T-20261210-std-found-2b-p42-hw-intrinsics。
- **执行信息**：orchestrator · Agent 耗时 0s · 测试耗时 5s
- **相关产出**：提交 `7dbde339`

#### 步骤 7：独立验收（PASS_WITH_NOTES）（2026-12-10 18:47:10 +09:00）

- **做了什么**：这一单给整数和浮点加了 13 种硬件级算术方法，比如全宽乘法、带进位加减、位反转、溢出标志运算、融合乘加、向偶数舍入，同时把 C 后端原来的逐位软件循环换成了编译器硬件指令。我用 Python 和系统数学库独立算出约 2.4 万个期望值，两个后端算出来的结果逐位一致。C 运行时的算术函数做了穷举对比，两种编译器、两条代码路径各查了 3600 多万次，没有一次出错。我还故意改坏了 6 处关键逻辑，每一处都被现有测试抓到。另外发现 C 后端有个老问题：对常量直接调用带参数的方法时，编译器会拒绝编译。这个问题和本单无关，旧代码里一样存在，已登记成 D447 留给后续处理，不影响本单通过。
- **执行信息**：claude-acceptance（claude-opus-5-5-high） · Agent 耗时 29m29s · 测试耗时 47s · Token 18.69M（in 204 / out 81.4k / think 23.4k / cache 18.35M） · $7.37 · 104 轮
- **相关产出**：提交 `e1b61735` · [docs/tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md](../../../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md) · [docs/tests/2026-12-10_std_found_2b_p42_hw_intrinsics_probes/README.md](../../../tests/2026-12-10_std_found_2b_p42_hw_intrinsics_probes/README.md)（共 35 个探针文件） · [docs/handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md)

#### 步骤 8：合入本地 develop 并关闭（2026-12-10 18:47:13 +09:00）

- **做了什么**：独立验收通过（PASS_WITH_NOTES），已自动合入本地 develop（094d748b，未推送）并同步 plan.md。
- **执行信息**：claude-acceptance · Agent 耗时 0s · 测试耗时 0s
- **相关产出**：提交 `094d748b`
<!-- ORCH:END:human_log -->

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
#### T-20261210-std-found-2a-generics-invariant · Std-Found-2a：泛型、结构体不变式与类型集清障 8 项根治（关 D414～D418、D421、D440～D442 并退役 T21）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h57m（Agent 1h31m + 测试 26m50s）
- **累计 Token 与费用**：agy 2.53M · claude 23.77M ($10.23)
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-std-found-2a-generics-invariant.md) · [交接单](../../../handoff/T-20261210-std-found-2a-generics-invariant.md) · [详细流水](runs/T-20261210-std-found-2a-generics-invariant.md)
- **需你留意的任务事项（共 10 项）**：
  - 按用户决策 Q1=A（724d0eb8），jrt 与 C99 双端默认仅收集入口模块自身蓝图测试（entryOnly=true，保留显式 false 全依赖 AST 去重），并已同步更新 p1b_codegen_tests 默认断言为 1 条。
  - D418 按实施 SOP §4.3 连带补齐了 C99 端 pub fn 实例方法入口/出口/错误出口 invariant 编织与配对 .jni 不变式继承，并通过中立层唯一判定函数与现有 requires/ensures 契约开关保持双端 1:1 一致。
  - D415 已彻底移除 std::std.mem 硬编码特判，仅对未装载依赖的单文件内联测试夹具保留结构性回退（c.declKey 为空且 this.fns 无该声明），待单文件测试统一接入包装载器后可退役。
  - 全仓最后一个活跃临时措施 T21 已退役（TEMP(T*) 清零为 0），且对试探性表达式静态路径头（如 f64.NAN.is_nan()）做了标量常量防误伤收口，全部真实类型位仍维持严格失败关闭。
  - 中立层 sema/type_subst.ts#lookupMethodBlueprintDecl 现由 jrt（gen.ts#emitFn）与 C99（emit_stmt.ts#emitMonoFnDef）共同消费，实例方法蓝图查找严格按 Owner.name 匹配不再回退裸名。
  - 验收线另行登记的基线既有缺陷 D443（emit_stmt.ts#collectFnContracts 裸名回退）按验收指引保持未触碰，留待后续专单处理。
  - 首轮登记的 D443～D446 仍开放（基线既有、范围外）：D443 是 C99 契约按裸函数名跨模块串挂，与本单返工同源，但本单只修了 invariant 判定
  - 32 位覆盖面：本机 arm64 只核到 C99 生成代码（isize.MAX→INT32_MAX、BITS→32u），没有实跑 32 位二进制
  - 入口判定仍是两份计算（jrt 侧 entryFilePathsOf、C99 侧 check_file entryBlueprintFiles），现在有入口和非入口两条常驻测试锁住等价，以后改其中一处要同步
  - docs/plan/todo.md 没有本单专属待办行（第 39 行是标准库地基清障总条目），未勾选
- **流程摩擦（供后续优化流程，共 2 项）**：
  - 【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §4.2 #3 建议用 rg / grep 检索，但当前 Linux 环境未安装 rg（command not found），已改用 grep -rn 并在设计卡统一记录同口径命令。
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收 SOP §3 维度 1 要求执行类正例断言可区分对错的计算值，但 jenny run --fn（含 --json）只输出 pass / fault、不输出返回值；验收线只能自写进程内对拍脚本 dual.ts（check→jrt 取返回值→C99 取 stdout）绕路，已随探针入库供复用

#### T-20261210-std-found-2b-p42-hw-intrinsics · Std-Found-2b：落地已拍板 P-42 v1.1（C99 硬件内建真化 + scalars.jni 4 组 76 处硬件算术原语）

- **结论**：已完成并合入 origin/develop。
- **总耗时拆解**：总 1h25m（Agent 1h18m + 测试 6m8s）
- **累计 Token 与费用**：agy 1.20M · claude 22.58M ($10.06)
- **详细文档**：[任务日志](../../../log/tasks/T-20261210-std-found-2b-p42-hw-intrinsics.md) · [交接单](../../../handoff/T-20261210-std-found-2b-p42-hw-intrinsics.md) · [详细流水](runs/T-20261210-std-found-2b-p42-hw-intrinsics.md)
- **需你留意的任务事项（共 11 项）**：
  - 按 SOP §4.3 顺手根治既有 emit_builtin.ts i8/i16 负数 wrapping_shr/checked_shr 的 C 整提升缺陷并与 overflowing_shr 对齐，已在 E49 T16 与 E50 锁死。
  - 清理 emit_decl.ts 11 个无调用/重复位循环与 checked 辅助函数，确立 runtime/c99/rt_core.h 第 7 节 RT-Arith (P-42) 为全仓唯一标量硬件算术定义处。
  - gen.ts 的 declareMatches 经 checked 与 --unchecked 双模式探针实测无红用例，按第 0 步核对项 7 保持不动，仅收口 exprTypeSetParam 排除元组返回。
  - 当前 Linux aarch64 宿主无原生 32 位 C 链接工具链，32 位与无 __int128 路径已通过 E9 32/64 位 target_alias 单测、E49 --target-bits=32 布局/代码生成测试及 E48 -DJN_FORCE_PORTABLE_ARITH=1（Clang/GCC 双工具链 -Werror + ASan/UBSan）全量覆盖。
  - 本单未点名缺陷台账编号，无需更新台账；已同步更新 P-42 提案与 proposal/README.md 状态为自检通过待独立验收。
  - 新登记台账 D447（基线既有，不计入本单）：C99 后端对常量接收者调用带实参的内建方法（如 K.rotate_left(1)、ar.LIM.widening_mul(ar.LIM)）时实参被重复发射，报 GC_EXPR_DUPLICATE_EMIT 拒绝编译；属失败关闭，不是健全性缺陷，jrt 正常，merge-base 基线一样复现；建议随批 C Ref-3 拆 emit_expr.ts 时一并处理。
  - gen.ts exprTypeSetParam（FC-5）的改动对类型正确的程序没有可观测差异，撤回后所有门禁和专门写的 --unchecked 探针结果都不变；这是防御性收口，没有回归锁。
  - E50 G5:p42 没测 overflowing_shl 的溢出位，也没测进借位链的第二步，这两处变异只被 E48/E49 抓到；以后如果压缩 E49，需要把这两类断言补进 E50。
  - 32 位的 isize/usize 运行期语义没有实跑：本机 aarch64 没有 32 位 C 工具链，jrt 也固定 64 位，只做了 check --target-bits=32 和 E49 代码文本断言；留待波次出口在有 32 位环境时复验。
  - 类型规则补记（不是缺陷）：f64.mul_add 接受 f32 实参、usize.widening_mul 的结果可以标注成 (u64, u64)、32 位目标下 overflowing_shl 接受 usize 移位量，都属于 R02 §1 的既有无损拓宽口径，基线行为相同。
  - 实施日志的门禁编号有笔误：jrt_tests 147 项应属 E18，日志写成了 E21；数字本身属实。
- **流程摩擦（供后续优化流程，共 1 项）**：
  - 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求不要 cd 离开验收 worktree，但 Bash 工具在附加工作目录（只读基线副本）和 worktree 子目录里 cd 之后会保留当前目录，验收中有两次落在基线副本和语料子目录（没有写入任何文件）；之后一律改用子 shell ( cd … && … ) 绕开。
<!-- ORCH:END:human_summary -->
