# T-20261202-slice-c-solver-design：切片 C 结构设计卡——`D41` 局部双向约束求解器重构（只写设计，不写代码）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`，按[实施 SOP](../rules/implementation_sop.md) §4.2 对照 `HEAD` 评审）
- **执行模式：** 自动编排，批次 `B-20261202-slice-c-solver-design`，一单，**纯文档**（`skip_regress: true`；不进 `STEP0_IMPL`，本单的“实施”就是写设计卡，验收线做设计评审）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261202-slice-c-solver-design`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 不适用（`step0_required: false`）。
- **结构设计卡：** 本单的交付物，路径固定为 `docs/plan/archive/slice_c_inference_engine_design.md`（新建；切片 C 后续各实施单共用，同 [`s2_6_lower_layer_design.md`](../plan/archive/s2_6_lower_layer_design.md) 做法）；任务日志放双向链接（[协作规范](../rules/agent_collaboration.md) §4 起草自查第 4 条）。
- **规范变更级别：** 无（切片 C 定位为**不改语言语义**的编译器内部重构；发现规范空白、矛盾或现行实现与规范不一致，写进卡里的“待用户裁定项”，不自行择一）。
- **落地的提案：** 无。
- **可并行：** 与 `B-20261202-d332-release-abort`、`B-20261202-s2-8-0-inventory` 零文件重叠，可同时跑。

## 用户已定

- **切片 C 的定位与目标**（2026-11-27 拍板，[Wave 1 尾部加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2“切片 C”与 §3）：不改语言语义；规范以 `G-41` 落地后的 [`core/01`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.1 为准；核心目标三项——① 函数内局部推断变量（`?int` / `?float` / `?T`），定型分“收集并对称合一约束 → 求解后残余自由变量落 `i64` / `f64`、未约束 `null` / `[]` / `?T` 报 `E0312`”两阶段；② 统一 `if` / `match` / `catch` / `??` 四种控制流壳的值位合流下推与丢弃位传播；③ 退役 `G-41` 遗留的 `FlexMask` 手写补丁与 `D41` 残余多趟归并记账（`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap`）。
- **准入**：B2a 的 E28 `SH/` 控制流四壳矩阵（`compiler/tools/soundness_matrix.ts`）全绿，作为重构全过程不可退化的回归基线。
- **排期**（用户 2026-12-02）：**设计卡现在起草**，与 `S2.8-0` 盘点并行；**实施必须在 `M0.2.3` `C99-0` 开工前合入**（C99 后端消费检查器注解，重构后置会让后端返工）；实施窗口（与 `S2.8` 各单并行，还是排在 `S2.8` 之后）等 `S2.8-0` 盘点结果出来后定。
- **范围修正**（用户 2026-12-02 同意）：原方案写“一并解决 `D298`”，`D298` 已于 2026-11-28 经改规范关闭，**移出范围**；台账中同样标注“推导引擎重构”的 `D139`（检查器左深递归栈深余量）、`D308`（类型集泛型体内整数字面量 `ty` 落成 `i64` 而非 `T`）**纳入范围**。

## 背景

`decl_check` 现在是“单趟局部 `synth` + `check`”，没有真正的局部约束变量，也没有把四种控制流壳的“值位 / 丢弃位”统一建模。Wave 1 尾部的字面量定型修复因此出现过连环补丁（补对称丢来源、补失败漏成功下推、补 `catch` 语句位漏 `if` / `match` 语句位），见加固方案 §1。`D41`（R15 S5 登记）的残余——同一节点被多次求值留下的去重与归并记账——与此同源，只有重排推导顺序才能根除。这是 `decl_check` 核心路径的重构（`verify/decl_check/` 19 个模块，起草时约 15,300 行），先出结构设计卡、评审通过并经用户确认拆单后，再起草实施单。

## 设计卡必须回答的问题

除[实施 SOP](../rules/implementation_sop.md) §4.2 的四项必备内容（基准 `HEAD` 与带 `文件:行号` 的现状断言；按[架构指南](../rules/compiler_architecture_guide.md) §1 逐阶段核对下游消费方、无平行表 / 无裸名索引；同类 AST 节点构造与浅拷贝的 grep 触点清单；编号的必做失败关闭防线清单）外，逐条回答：

### A. 现状盘点（附 `文件:行号` 与实测输出）

1. **推导流程**：`decl_check` 对表达式的 `synth` / `check` 入口、期望类型怎样下推、字面量在哪里提交类型（`literals.ts`、`commitValueTy` 等），四种控制流壳各自在哪里处理值位与丢弃位（对照[架构指南](../rules/compiler_architecture_guide.md) §5 坑 5、坑 7）。
2. **补丁清单**：`FlexMask` 及 `G-41` 相关的全部手写补丁；`callInst` / `ctorInst` / `assocAmbig` / `assocOverlap` 的全部读写点（起草时 `rg -c` 命中 `context.ts` 16、`compat.ts` 9、`decl_rules.ts` 6、`synth.ts` 6、`call_sig.ts` 4、`operators.ts` 3、`probe_guard.ts` 2、`post_inst.ts` 2、`check.ts` 1、`unprovable.ts` 1，另有 `backend/js/gen.ts` 4、`borrow_cfg/build.ts` 1），逐处说明它在补哪种“多次求值”或“下推缺口”。
3. **补丁指标基线**：在基准 `HEAD` 上跑 `python3 docs/tests/patch_census.py compiler <r15-s4-accepted 副本>/compiler`，给出 S / F / T / W / K / G 六项现值，与 `D41` 记载的 G1 目标（S 37、F 17、T 1、W 72、K 28、G 8）对照。**注意：`r15-s4-accepted` 标签在仓库中已不存在**（起草时 `git tag` 为空）；按 [R15 验收报告](../tests/2026-11-06_r15_acceptance.md) §6（S4 验收范围 `0593bbd`～`8b6fb48`）定位该基准提交（起草时核实 `8b6fb48b` 存在，标签可能打在它或其后的验收提交上），在卡里写明实际采用的提交号及依据；定位不到时说明原因并改用两个可复现的提交对照（如 `S2.6-3` 合入前后），不要虚构基准数字。
4. **注解契约（下游消费方）**：检查器产出、被下游读取的全部注解——表达式 `ty`、调用 / 构造实例化注解、`Inst.callParamModes` 等——逐项列出生产者与全部消费者（`borrow_cfg`、`ownership_checker`、`effect_inferencer`、`post_inst`、`ty_coverage` 覆盖断言、`backend/lower/`、`backend/js/gen.ts`、`tools/ty_audit.ts` 等）。这是重构必须保持（或成批迁移）的接口。
5. **同根缺陷分类**：对下列开放台账条目逐条实测，判定与本重构“同根（重构后应自然消失）/ 相关（重构顺带可修）/ 不同根（不进本切片）”，并给出依据：`D41`、`D139`、`D308`（已纳入）；候选 `D282`、`D295`、`D318`、`D327`、`D331`（`TyCoverageError` 一族）、`D313`、`D293`、`D249`、`D250`。分类结果决定实施单的完成标准里“哪些条目随本切片关闭”。
6. **回归基线**：`SH/` 矩阵（80 格）、`E28` / `E29` 健全性矩阵、`spec_corpus`、`ty_audit`、`impact_scan` 在基准 `HEAD` 的现状数字。

### B. 求解器设计

1. **局部推断变量与约束**：变量种类（`?int` / `?float` / `?T` 及是否需要 `?null` 一类）、约束种类（等式、下推期望、比较对称、容器元素、泛型实参、类型集候选）与合一规则；逐条对照 `core/01` §1.1（`G-41` 后的自然型规则）与 `next/01` 相关条文，证明**每条现行规范语义保持不变**。固定类型不与非同族自由变量做隐式有损合并。
2. **求解范围与时机**：以函数体为单位还是更细（语句 / 表达式树）；求解后怎样一次性回写注解；残余自由变量的默认化与 `E0312` 报告点位。
3. **控制流四壳统一模型**：`if` / `match` / `catch` / `??` 的值位合流、期望下推与丢弃位标志传播用同一套机制；写明与 `SH/` 矩阵四个维度的对应。
4. **单趟实例化**：调用点 / 构造点泛型实例化、关联类型 / 关联函数解析（`assocAmbig` / `assocOverlap` 场景）怎样在一次求值内完成，从而删除归并记账表；类型集泛型（`D308`）的字面量怎样以 `T` 提交。
5. **诊断不变**：所有诊断的码、位置与条数保持现状（列出可能受影响的码，如 `E0312`、`E0313`、`E0345`、`E0305`、`E0339`、`E0348`），任何预期变化都进 `## 待用户裁定项`。
6. **递归深度**（`D139`）：左深二元树等深递归路径改为迭代或显式栈的方案，及改后可检最大项数（目标值，待实测）。
7. **性能**：检查耗时与内存的变化预估（目标值，待实测），给出实施单的实测方法。

### C. 迁移与验证策略

1. **新旧引擎对照**：是否采用“新旧双跑、逐节点比对 `ty` 与诊断”的过渡期（若采用，作为临时措施登记 `Txx`、写明退役条件与退役单）；对照范围至少覆盖全部 `spec_corpus`、35 号语料、`library/`、`benchmarks/`、`SH/` 矩阵与 `fuzz` 种子。
2. **零语义差异门禁**：`impact_scan` 0、`ty_audit` 无新冲突、`E16x` 差异 0、`SH/` 80 格不退化、`E23` / `E24` 健全性缺陷 0；每张实施单都要满足。
3. **补丁指标目标**：重构完成后 `patch_census` 的预期值（至少 T、W 不高于 `r15-s4-accepted` 基准，`D41` 残余四类归零），写成目标值（待实测）。
4. **撤回变异计划**：每张实施单至少列出能证明新机制生效的撤回刀（如撤回某壳的丢弃位传播 → `SH/` 对应格变红；撤回残余默认化 → `E0312` 语料变红）。

### D. 拆单、窗口与撞车分析

1. 建议拆成几张实施单（每单范围、文件归属、依赖顺序、能否并行、预计规模为目标值），以及每单关闭哪些台账条目。
2. **撞车清单**：逐条列出与本重构改同一批文件的在途或待开工任务——`Std-Prep-DropEff`（`effect_inferencer`，`tickets` 显示实施中）、`Builtin-Prep-1`～`3`（内建方法定型、`member_access.ts`）、`D331` 等 `decl_check` 小单、`S2.8` 各单（视 `S2.8-0` 盘点是否需要改检查器）、轨 B `A2`（`gen.ts`）——给出建议的先后顺序或冻结窗口。
3. 实施窗口的两种方案（与 `S2.8` 并行 / 排在 `S2.8` 之后、`C99-0` 之前）各自的风险与前提，供用户在 `S2.8-0` 盘点后拍板。

### E. 确认项分两节写

`## 待用户裁定项`（必写，没有写“无”；非空即触发 `NEED_HUMAN`）与 `## 请验收线确认项`（可选，逐条写依据），口径同[实施 SOP](../rules/implementation_sop.md) §4.2。

## 必读

- [Wave 1 尾部加固方案](../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §1、§2 切片 C、§3；[`core/01`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.1；[`next/01`](../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（泛型实例化、类型集、关联类型相关节）；规范缺口台账 [`G-41`](../ledger/spec_gap_ledger.md)。
- 台账：[`D41`](../ledger/compiler.md#d41)、[`D139`](../ledger/compiler.md#d139)、[`D308`](../ledger/compiler.md#d308)，以及 A.5 所列候选条目。
- 历史：[R15 验收报告](../tests/2026-11-06_r15_acceptance.md) §11.5～§12（`D41` 来龙去脉）；[`T-20261110-s2-1b-4`](./T-20261110-s2-1b-4.md)（调用点实例化的前次尝试）；[B2a 验收报告](../tests/2026-11-27_jrt_strict_eq_binop_acceptance.md)（`SH/` 矩阵）。
- 规则：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5 第 4 条（`patch_census`）；[编译器架构指南](../rules/compiler_architecture_guide.md) §1、§2.4、§5（坑 2、5、7）；[`S2.6` 设计卡](../plan/archive/s2_6_lower_layer_design.md)（多单共用设计卡的写法）。


## 不做什么

- **不写实现代码**：可以在导出副本上做一次性原型测量（如统计补丁点、试跑求解器原型、测检查耗时），原型不提交，数字写进卡里并注明“原型实测”。
- 不改规范、真值源、编译器、运行时、语料。
- 不起草切片 C 的实施单（卡评审通过、用户确认拆单与窗口后另行起草）。

## 需要停下来问（`NEED_HUMAN`）

- 卡里的 `## 待用户裁定项` 非空。
- 发现现行实现与规范不一致，且保持现行行为与按规范改正二者必选其一（重构定位是“不改语义”，这类分歧不得在卡里自行决定）。

## 完成标准

1. `docs/plan/archive/slice_c_inference_engine_design.md` 写完，覆盖上面 A～E 与 SOP §4.2 四项必备内容；全部现状断言带 `文件:行号` 且基于卡首写明的基准 `HEAD`；全部数字写明命令。
2. 任务日志 `docs/log/tasks/T-20261202-slice-c-solver-design.md` 含与设计卡的双向链接、`## 需留意事项（告知）` 与 `## 流程摩擦`。
3. `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。纯文档单，不要求跑 `regress` 与 `fuzz`（`preflight` 自带的检查照常）。
4. 本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线评审要点（给 `claude-acceptance`）

- 在导出的 `HEAD` 副本上抽查卡里的 `文件:行号` 断言（至少 10 处，覆盖 A 节每一条），复跑 `patch_census` 与 A.6 的基线数字。
- **语义保持论证**：逐条核对 B.1 / B.5 对 `core/01` §1.1 与 `next/01` 的对应，抽 `SH/` 矩阵与 `G-41` 相关语料各 5 格，按卡中规则手推结果与现行一致。
- **单一真值源**：新设计不留第二套推导或旧记账表的影子；注解契约（A.4）的每个消费者都有对应迁移。
- **A.5 分类**：抽查至少 3 条“同根”与 2 条“不同根”的判定依据。
- **拆单可执行**：文件归属与撞车清单（D.2）自洽；每单有零语义差异门禁与撤回变异计划。

结论写评审报告 `docs/tests/<日期>_slice_c_solver_design_review.md`。

## 完成后

1. 全部改动提交到 `orch/T-20261202-slice-c-solver-design`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261202-slice-c-solver-design` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 完成情况汇总（agy-code，2026-12-02）

- **状态：** 🔎 自检通过，待独立验收
- **交付物：**
  - 结构设计卡：[`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md)（基准 `HEAD = b0381a12`，完整覆盖交接单 A～E 与实施 SOP §4.2 四项必备内容；`## 待用户裁定项` 为“无”，`## 请验收线确认项` 4 项）
  - 任务日志：[`docs/log/tasks/T-20261202-slice-c-solver-design.md`](../log/tasks/T-20261202-slice-c-solver-design.md)（含双向链接、实测命令与数字、需留意事项与流程摩擦）
- **提交：** 设计卡 `c0a63db8`（570 行）；任务日志与本汇总（见最新提交）
- **自检实测：**
  - `cd compiler && node tools/docs_audit.ts`：核心文档失效链接 **0 个（200 个文件）**
  - `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop`：提交态退出码 `0` 校验（见提交后实测）
  - A.3 / A.5 / A.6 基线实测数据均基于 `HEAD = b0381a12` 实跑记录于设计卡与任务日志，零源码改动。


## 验收结论

- **结论：** 待用户裁定
- **验收方 / 日期：** `claude-acceptance`，2026-12-02；报告 [`2026-12-02_slice_c_solver_design_acceptance.md`](../tests/2026-12-02_slice_c_solver_design_acceptance.md)，留出探针 [`2026-12-02_slice_c_solver_design_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/)
- **通过的部分：** 抽查 35 处 `文件:行号` 全部准确；`patch_census`（对 `r15-s4-accepted`）、E27/E28/E29、`SH/` 88 格、`spec_corpus` 2,795 条、`D139` 544 项都与卡一致；A.5 分类抽查 7 条均同意；离线对拍、不在生产代码里双跑的方案同意。
- **挂起原因：** 合一表手推与 HEAD 实测有分歧——① `?null` 与 `?int` 合流，卡写报 E0312，HEAD 与规范都报 E0345（卡错，需修）；② `(if c { (x, 1) } else { (2.5, 3) })`，卡的样例报 E0313，HEAD 报 E0345（现行实现自身不一致，要裁定以哪个为准）；③ `id(null) == null` 等，HEAD 零诊断接受，规范（`D122`）要求报 E0345（新登记 `D347`，要裁定是否随切片 C 改正）。卡写“待用户裁定项：无”不成立，按本交接单“需要停下来问”第 2 条停下。
- **新登记台账：** `D347`、`D348`（基线既有，范围外）。
- **返工清单（用户裁定后交实施线）：** 修 §3.1.3 合一表 `?null` 行（与 `?int` 合流报 E0345；`?null` 落在泛型形参位只报 E0345，不另报 E0312）；B.5 补条数口径（如 `s04` 的 2 条 E0345）；`noteCall` / `noteCtor` 计数改为 21；§2.2 `slots` 如实说明 `patch_census` 怎样计，不得写成绕开统计正则；把用户对 ② ③ 的裁定写进 `## 待用户裁定项` 的处理结果和 `C-2` / `C-3` 白名单；A.5 补 `D348` 的评估。

---

## 人工决策记录（Q1：切片 C 设计卡的现状盘点经抽查准确（35 处行号；patch_census、矩阵、spec_corpus、D139 的）

- **选择：** A（现在裁定：两处都按规范和一致性改正（壳内元组统一报 E0313；比较位泛型 null 实参报 E0345，D347 随切片 C 关闭），写进 C-2/C-3 的预期差异白名单；退回实施线修卡（修合一表 ?null 行、补条数口径、noteCall 计数改为 21、如实说明 slots 计数、A.5 补 D348），修完再复核）；动作：resume（→ IMPLEMENTING）
- **说明：** 两处都按规范和一致性改正
- **拍板人与时间：** human，2026-12-02 17:31:31 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行方 / 日期：** `agy-code`，2026-12-02（返工第 1 轮，按用户决策 `Q1` 选 A 与首轮评审报告全部修订）
- **交付物与提交：**
  - 结构设计卡 v2：[`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md)（提交 `061d7ce9`）
  - 任务日志更新：[`docs/log/tasks/T-20261202-slice-c-solver-design.md`](../log/tasks/T-20261202-slice-c-solver-design.md)（本提交）
- **返工项全部闭环：**
  1. 落地 **`Q1` 选 A**：S-3（壳内含字面量元组与浮点合流 `s03`）统一报 `E0313` 并写入 `C-2` 白名单与 `M2-4` 撤回刀；S-5 / `D347`（比较位泛型 `null` 实参 `d347`）按 `D122` 报 `E0345` 并写入 `C-3` 白名单、`FC-5` 与 `M3-5` 撤回刀，随 `C-3` 关闭。
  2. 修复 §3.1.3 / §3.2 合一表 `Free(?null)` 行与 `errored` 防叠报机制：`Free(?null) ⊔ Free(?int/?float)` 延后至 Phase 2b 按实测报 `E0345`（`s01` ×1、`s02` ×2）；`Free(?null) ⊔ Free(?T generic_param)` 走 `D122` 报 `E0345` 并置 `errored = true`，Phase 2c 不叠报 `E0312`（同步 §4 `FC-4`/`FC-5`）。
  3. 补齐 §3.5 B.5 与 §5.1 诊断条数口径：单/多独立叶子严格保条数，明确 `synthShell` 侧向重复级联（S-4 `s04` 2→1）收敛为叶子主报 1 条且绝不改接受/拒绝集合。
  4. §1.2 `noteCall`/`noteCtor` 实测调用点计数由 24 修正为 **21**。
  5. §2.2 与 §5.3 删除“规避 `patch_census` 正则”动机表述，如实给出 `Map<Expr, InferTy>`（`decl_check*` `T ≤ 1`、全仓 `T ≤ 6`，配 SOP §4.1 说明）与线性 `slots` 数组（纯性能/局部性考量，`decl_check*` `T = 0`、全仓 `T ≤ 5`）两套计数口径。
  6. A.5 盘点扩展至 14 条，纳入 `D347`（`C-3`）与 `D348`（`C-2`，同步 §4 `FC-11` 与 §5.4 `M2-5`），切片 C 预计关闭台账更新为 **8 条**，并在 `C-3` 白名单预先注记 `D318` 语句位预警。
- **自检实测：**
  - 6/6 首轮验收留出探针（`run_probes.sh`）在 `HEAD = b0381a12` 全量复跑与根因行号复核一致；
  - `cd compiler && node tools/docs_audit.ts`：核心文档失效链接 **0 个（200 个文件）**；
  - `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop`：提交态复跑通过（退出码 `0`）；零源码改动，无需更新台账。

## 复核结论

- **结论：** 退回返工
- **复核方 / 日期：** `claude-acceptance`，2026-12-02（返工第 1 轮复核，对象 `8fa01e48`）；报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md)，探针 [`2026-12-02_slice_c_solver_design_acceptance_probes/rework/`](../design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/)
- **已落实：** `Q1` 选 A 两项（S-3 改报 E0313、`D347` 改报 E0345）已写进白名单、`FC-5` 和撤回刀；`noteCall` / `noteCtor` 计数改为 21；`slots` 计数已如实说明；A.5 补入 `D347` / `D348`；`?null` 落在泛型形参位不叠报 E0312。
- **退回原因：** ① v2 的 `?null ⊔ ?int` 规则（兜底成 `i64` 后对 `null` 报 E0345）过宽，会把 HEAD 现在接受的 `(if c { null } else { 1 }) ?? 2` 等 3 个程序改判为拒绝，并把 `[null, 1] == [null, 1]` 等 3 处的 E0312 改成 E0345。HEAD 的实际口径是：兄弟字面量的自然型不约束 `null`，由外部约束决定结果（非可空数值约束报 E0345，可空去向接受，无约束报 E0312）。② 新增的 S-4“重复 E0345 2→1 收敛”不在用户批准范围内。③ `d348` 探针名、`D318` 描述有误。
- **返工清单：** 见报告 §5。

---

## 人工决策记录（Q2：第 2 轮验收仍要求返工，未满足自动续返工条件）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 按复核报告修好 ?null 与数值字面量合流规则并手推 r01-r10/s01-s04；删掉 S-4 保持现行 2 条 E0345，不扩大范围
- **拍板人与时间：** human，2026-12-02 18:05:16 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行方 / 日期：** `agy-code`，2026-12-02（返工第 2 轮，按用户决策 `Q2` 选 A 与复核报告 [`2026-12-02_slice_c_solver_design_acceptance_rework.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework.md) 全部修订）
- **交付物与提交：**
  - 结构设计卡 v3：[`docs/plan/archive/slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md)（提交 `9c78a3af`）
  - 任务日志更新：[`docs/log/tasks/T-20261202-slice-c-solver-design.md`](../log/tasks/T-20261202-slice-c-solver-design.md)（本提交）
- **返工项全部闭环：**
  1. **重写 `?null ⊔ ?int/?float` 规则 + 14 探针逐格手推**：§3.1.1～§3.1.4 与 §3.2 新增无自然型的 `Free(?opt_int)` / `Free(?opt_float)` 与 `hasNaturalType` 整侧门控，显式单列 `PeerEq` 与 `Coalesce`（兄弟字面量自然型不约束 `null`；由外部约束决定可空接受、非可空报 `E0345` 或无约束报 `E0312`），同步更新 §3.5、`FC-4`/`FC-5`、`M1-3` 与 `C-1` 单测清单，并在 §3.1.3 表 2 逐格手推 `rework/r01`～`r10` 与 `s01`～`s04` 共 14 个探针（与 `HEAD = b0381a12` 及 `s03` 的 `Q1` 选 A 逐格吻合）。
  2. **删掉未经批准的 S-4 收敛，保持 `s04` 现行 2 条 `E0345`**：从卷首定位铁律、§3.5 封闭清单与 §5.1 `C-2` 白名单彻底移除 S-4，在 §3.1.3 规则 N.2 与 §3.5 明确无外层 `want` 的 `if` 壳保持壳级 + 叶子 2 条 `E0345`，不扩大本切片范围。
  3. **修正三处小误**：`C-2` 白名单第 3 项探针名修正为 `d348_shell_cast_recv.jn`；`C-3` 白名单第 4 项、§3.5 与日志中 `D318` 描述修正为“类型集形参上的用户 `impl` 关联函数 `T.mk(...)`”；卷首定位铁律与封闭清单同步收口。
- **自检实测：**
  - `bash docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework/run.sh`：10/10 探针在 `HEAD = b0381a12` 实测结果与设计卡 §3.1.3 表 2 完全一致，另补跑 54 个相关边界用例全部吻合；
  - `cd compiler && node tools/docs_audit.ts`：核心文档失效链接 **0 个（200 个文件）**；
  - `node tools/preflight.ts --task T-20261202-slice-c-solver-design --base origin/develop`：提交态复跑通过（退出码 `0`）；零源码改动，无需更新台账。

## 复核结论

- **结论：** 待用户裁定
- **复核方 / 日期：** `claude-acceptance`，2026-12-02（返工第 2 轮复核，对象 `533b7e25`）；报告 [`2026-12-02_slice_c_solver_design_acceptance_rework2.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework2.md)，探针 [`rework2/`](../design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/)
- **已落实：** `Q2` 三项返工全部到位：`?null` 合流改为无自然型的 `?opt_int` / `?opt_float` 加 `hasNaturalType` 门控；14 个探针手推与 HEAD 逐格一致（`s03` 按 `Q1` 改报 E0313）；S-4 已删，`s04` 保持 2 条；`d348` 探针名与 `D318` 描述已改正。
- **挂起原因：** ① 新登记基线健全性缺陷 `D349`（`val r: i64? = if c { null } else { 1.5 }` 等，检查放行、`jrt` 运行期 `illtyped`）。v3 规则会自然修好它，但它不在用户批准的白名单内，需要用户点头。② `a3`（`(if c { null } else { x }) == null`）上 v3 规则比 HEAD 多报 E0312。这是 `?null` 建模第三次出现边角偏差，按铁律 5 建议不再让设计卡逐条枚举 HEAD 级联细节，改由实施单的 `solver_diff` 兜底。

---

## 人工决策记录（Q3：切片 C 设计卡 v3 复核：Q2 三项返工全部落实（14 探针与 HEAD 逐格一致，S-4 已删），但对抗探针发现基）

- **选择：** A（本单收尾并批准 D349 按规范改正：设计卡 v3 按已验收收尾；D349 作为第 3 项按规范改正，列入 C-2 白名单并随 C-2 关闭；HEAD 级联条数细节（含 a3）不再要求设计卡枚举，由 C-2 的 solver_diff 零差异门禁兜底、实施中逐条对齐 HEAD；这三条写进交接单补充要求，起草 C-1/C-2 时同步更新设计卡）；动作：resume（→ ACCEPTING）
- **说明：** 本单收尾并批准 D349 按规范改正
- **拍板人与时间：** human，2026-12-02 18:35:21 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q3.md`

## 复核结论

- **结论：** 已验收
- **复核方 / 日期：** `claude-acceptance`，2026-12-02（用户 `Q3` 选 A 后收尾，对象 `8e5c44ad`）；报告 [`2026-12-02_slice_c_solver_design_acceptance_rework3.md`](../tests/2026-12-02_slice_c_solver_design_acceptance_rework3.md)
- **验收范围：** 设计卡 [`slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) v3。现状盘点、求解器模型、迁移与拆单方案都已通过；`D41` / `D139` / `D308` 等台账条目要等实施单落地才关闭，本单不追加“已验收”。
- **补充要求（用户 `Q3` 选 A，起草切片 C 实施单时必须落实）：**
  1. `D349`（`null` 与浮点字面量同壳合流后进入 `i64?` 或经 `??` 产 `i64` 时应报 E0313）作为第 3 项按规范改正，列入 `C-2` 预期差异白名单和关闭清单；起草 `C-2` 时同步更新设计卡 §0、§1.5、§3.5 封闭清单、§5.1 白名单、§5.4 撤回刀。
  2. HEAD 的级联条数细节（含 `a3`：`(if c { null } else { x }) == null` 只报壳级 E0345 ×1）不要求设计卡枚举，由 `C-2` 的 `solver_diff` 零差异门禁兜底。`C-2` 第 0 步要复跑 `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/` 下 `rework/`、`rework2/` 的全部探针，实施中逐条对齐 HEAD，对齐规则回写设计卡。
  3. 拆单与实施窗口（方案 1 与 `S2.8` 并行，或方案 2 排在 `S2.8` 之后、`C99-0` 之前）呈报用户确认后，再起草 `C-1` 实施单。
