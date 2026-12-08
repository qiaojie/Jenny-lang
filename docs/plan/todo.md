# 待办总表

> **用途：** 汇总当前待执行的计划与任务，完成一项勾选一项。本表只是索引，各类事实以权威来源为准：任务状态看交接单与 `node tools/tickets.ts --active-only`，缺陷看[编译器台账](../ledger/compiler.md)，规范缺口看[规范缺口台账](../ledger/spec_gap_ledger.md)，路线看[全局计划](./next_full_implementation_plan.md)。
> **维护：** 完成后把 `[ ]` 改成 `[x]`，行尾补“✅ 日期 · 合入提交或报告链接”；新增待办写在对应分组末尾；整组完成后压成一行移入文末“已完成里程碑索引”。
> **最后更新：** 2026-12-07（🎉 **`Slice C-1`～`C-4` 全线验收收官、`B-20261207-c99-1-runtime`（`libjenny_rt v1` 纯 C 核心与双模式 GC/黄金流）两单验收且遗留收口、`v0.2` 规范净版切流完成、`std` Phase 1.1 + `Orch-Std-1`～`3` + `JrtProfiler A1/A2/B` 全线就绪！** 当前焦点：主线串行跑完 **`B-20261207-pre-c99-red-majors`** + **`B-20261207-p40-u32-hash`** → 推进 `M0.2.3` **`C99-0` → `C99-2a` → `C99-2b` → `C99-3`** 实现 `v0.2` 准出；并行线推进 **`Orch-Std-4` Pilot → `library/std` Wave 1A**。）

---

## 1. 当前主线马上要做（`M0.2.3` C99 后端收官 → `v0.2` 准出）

- [x] **`C99-0`（及 `P39-1`）前红牌清零单**（已起草待开跑：[交接单](../handoff/T-20261207-pre-c99-red-majors.md)、批次 [`B-20261207-pre-c99-red-majors`](../orchestrator/batches/B-20261207-pre-c99-red-majors/plan.md)，详见[排期计划 §2](./2026-12-06_p02_p39_m0_3_1_landing_plan.md#2-前置硬门禁c99-0及-p39-1前红牌清零单)）：一次性关闭全仓仅剩的 2 条开放 🔴 Major [`D381`](../ledger/compiler.md#d381)（`new gc`/局部 `gc` 视图结构体内层漏报 `E0203`）与 [`D386`](../ledger/compiler.md#d386)（用户 `const N` 泛型结构体方法 `selectMethodSig` 漏绑跳检），顺带收口 🟡 [`D387`](../ledger/compiler.md#d387)，实现开放 🔴 Major 归零。 ✅ 2026-12-07 · 已验收（报告 `2026-12-07_pre_c99_red_majors_acceptance.md`）
- [ ] **红牌清零单验收遗留**（2026-12-07 `claude-acceptance` 登记，报告 `2026-12-07_pre_c99_red_majors_acceptance.md`）：① [`D394`](../ledger/compiler.md#d394) 先请用户裁定 `ensures` 直接读被独占 `result` 借用的宿主是否合法（`R05 §2.2` 未写明），再定修检查器还是修 `jrt`；② [`D395`](../ledger/compiler.md#d395) 具体常量 `impl` 经具名 / 括号常量实参误报 `E0339`，建议随 `P39-1`；③ `checkRefCtorInnerBoxable` 同行去重分支（`dedupSameLine`）无回归锁，撤回后 `regress` 仍 48/48，补一条按诊断条数断言的锁死用例
- [x] **`P-40` 内建 `Hash.hash(self) -> u32` 统一 32 位契约切流单**（承接 [`D143`](../ledger/compiler.md#d143)，[`u32_hash_contract_proposal.md`](../design/specs/proposal/u32_hash_contract_proposal.md) `v1.1` ✅ 2026-12-07 整案拍板；已起草待开跑：[交接单](../handoff/T-20261207-p40-u32-hash.md)、批次 [`B-20261207-p40-u32-hash`](../orchestrator/batches/B-20261207-p40-u32-hash/plan.md)，建议与上单串行避免 `compiler/src/` 冲突，须在 `C99-0` 与 `std` Wave 1A `1A-4` `std.hash` 开工前落地）。 ✅ 2026-12-07 · 已验收（报告 [`2026-12-07_p40_u32_hash_acceptance.md`](../tests/2026-12-07_p40_u32_hash_acceptance.md)）
- [ ] **`P-36` 提案正文 `std.hash` 概述与 `P-40` 对齐**：[`stdlib_architecture_and_rust_parity_proposal.md`](../design/specs/proposal/stdlib_architecture_and_rust_parity_proposal.md) 第 1 条 `std.hash` 仍写 `Hasher.finish -> u64`，与 `P-40 v1.1` `P40-Q3 = A` 及 [`std` 规划 §4.1](./2026-12-01_std_modules_and_interfaces_plan.md)（`finish(self) -> u32`、`Fnv1a32`、64 位 `finish_u64`）不一致；`std` Wave 1A `1A-4` 开工时以 `std` 规划 §4.1 为准，并在 `P-36` 下次修订时同步（来源：[`P-40` 验收报告](../tests/2026-12-07_p40_u32_hash_acceptance.md) 告知项）。
- [ ] **`M0.2.3` 第一版 C99 原生后端与同步运行时（`libjenny_rt v1`）实施**（专项计划 [`2026-12-07_m0_2_3_c99_backend_plan.md`](./2026-12-07_m0_2_3_c99_backend_plan.md) `v1.1` ✅ 2026-12-07 已拍板定案，`C99-Q1`～`Q4` 全选 `A`，含四层诊断模式与 32 位原生支持；达成后 **`v0.2` 准出**）：
  - [x] **车道 2 纯 C 运行时 `B-20261207-c99-1-runtime`**（[C99-1a](../handoff/T-20261207-c99-1a-rt-core.md) `9fd9457e` / [C99-1b](../handoff/T-20261207-c99-1b-rt-gc.md) `39c56d6d`，建立常驻门禁 `E48`）✅ 2026-12-07 · 两单均已验收合入，且 2 项验收遗留与 3 条附带小项已收口（零尺寸 Arena 1B 对齐 `jrt`、Windows Clang `13/13` 含 `i686-pc-windows-msvc` 32 位 / GCC `8/8`、`.o` 静态符号门禁、编排器识别 `runtime/`，见 [`T-20261207-c99-1-acceptance-leftovers`](../log/tasks/T-20261207-c99-1-acceptance-leftovers.md) `2a1a4c1b`）
  - [x] **`C99-0`**：物理布局 / ABI 引擎、单态化与 `E49` 32/64 位 `_Static_assert` 布局门禁（已起草待开跑：[交接单](../handoff/T-20261207-c99-0-abi-lower.md)、批次 [`B-20261207-c99-0-abi-lower`](../orchestrator/batches/B-20261207-c99-0-abi-lower/plan.md)；前置红牌清零单 + `P-40` + `C99-1` 均已就绪；顺带收口结构债 [`D343`](../ledger/compiler.md#d343)） ✅ 2026-12-07 · 已验收（报告 `2026-12-07_c99_0_abi_lower_acceptance_rework.md`）
  - [x] **`D398` 回归锁**：为同名异源类型布局防环键（`C99-0` 返工已改用唯一名）在 `E49` 补 `sizeof` 正例锁（结构体与枚举各一，探针 `docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/samename_sizeof/`），**已并入下方 `C99-2a` 同单收口关闭 [`D398`](../ledger/compiler.md#d398)** ✅ 2026-12-07 · 已验收（报告 `2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`）
  - [x] **`C99-2a`**：C99 代码发射器核心与基础语言表面（已起草待开跑：[交接单](../handoff/T-20261207-c99-2a-codegen-core.md)、批次 [`B-20261207-c99-2a-codegen-core`](../orchestrator/batches/B-20261207-c99-2a-codegen-core/plan.md)；含 `--emit-c`、`--dump-lower`、`#line`、`--target-bits=32|64`、静态库缓存及顺带锁死关闭 🔴 [`D398`](../ledger/compiler.md#d398)） ✅ 2026-12-07 · 已验收（报告 `2026-12-07_c99_2a_codegen_core_acceptance_rework2.md`）
  - [x] **`C99-2b`**：四类高级同步存储域、双模式 GC、`rt_golden` 黄金流与多模块 `.jni → .h` 防火墙（已起草待开跑：[交接单](../handoff/T-20261207-c99-2b-domains-modules.md)、批次 [`B-20261207-c99-2b-domains-modules`](../orchestrator/batches/B-20261207-c99-2b-domains-modules/plan.md)；打通 `benchmarks/seed_10` 全部 `B01`～`B10`，顺带收口 [`D79`](../ledger/compiler.md#d79) / [`D138`](../ledger/compiler.md#d138)） ✅ 2026-12-08 · 已验收（报告 `2026-12-07_c99_2b_domains_modules_acceptance_rework4.md`）
  - [x] **`C99-3` 前红牌清零与用户算符闭环单**（已起草待开跑：[交接单](../handoff/T-20261208-pre-c99-3-red-majors.md)、批次 [`B-20261208-pre-c99-3-red-majors`](../orchestrator/batches/B-20261208-pre-c99-3-red-majors/plan.md)）：一次性关闭全仓全部 3 条开放 🔴 Major [`D404`](../ledger/compiler.md#d404)（C99 `return var Vec` 二次释放）+ [`D406`](../ledger/compiler.md#d406)（`gc_roots.ts` 用户 `==`/`!=`/`[]` 安全点）+ [`D396`](../ledger/compiler.md#d396)（固有 `impl` 类型别名展开，用户 2026-12-08 拍板选 A1），同批闭合 ⚪ [`D405`](../ledger/compiler.md#d405)（C99 14 个白名单用户 `@operator` 单态化与调用），开放 🔴 Major 归零后直入 `C99-3` ✅ 2026-12-08 · 已验收（报告 `2026-12-07_pre_c99_3_red_majors_acceptance.md`）
  - [x] **`C99-3` 前置清障三切片（`C99-P0` / `C99-P1a` / `C99-P1b`）**（计划 [`2026-12-08_c99_3_remediation_plan.md`](./2026-12-08_c99_3_remediation_plan.md)）：清零 10 项高危内存安全与静默错码（`f48c9226`）、46 项中立层与 `lower` 单态化布局缺口（`eb947b78`）、42 项 `backend/c99` 代码生成缺口 + 🔴 [`D411`](../ledger/compiler.md#d411) + `REM-Q2` 语料勘误（`5282543d`） ✅ 2026-12-09 · 三单均已验收合入，开放 🔴 Major 归零
  - [x] **`C99-3`**：`E50` `jrt ↔ C99` 双后端黄金事件流差分、`benchmarks/seed_10` 32/64 位与 Linux 消毒器实测、L2 基准回填与 `v0.2` 准出复验（已重新开单待开跑：[交接单](../handoff/T-20261209-c99-3-diff-exit.md)、批次 [`B-20261209-c99-3-diff-exit`](../orchestrator/batches/B-20261209-c99-3-diff-exit/plan.md)；关闭 [`D407`](../ledger/compiler.md#d407) / [`D425`](../ledger/compiler.md#d425)，落地 `REM-Q1=A`，同步收尾 `P-12` / `P-04` / `P-01 §4` 状态行） ✅ 2026-12-09 · 已验收（报告 `2026-12-08_c99_3_diff_exit_acceptance_rework.md`）
  - [ ] **`C99-3` 后续（`Q1=A` 延后项）**：aarch64 原生 32 位真机运行、32 位 `P-40` L2 基准与 Windows 全量差分（`C99-3` 验收以 `--bits32` 失败即关闭 + `E50` 32 位前端与代码生成检查收口；`D435` 别名记录变体构造检查器误拒另行开单）
- [ ] **`v0.3` 入口 `M0.3.1`：`P-02 v3.2`（C FFI 与域边界）+ `P-39 v1.2`（容器扩展与 `InlineBuf`）**（✅ 2026-12-06 均已整案拍板，排期见[专项落地计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)：在 `M0.2.3` 准出后按 `FFI-1`～`4` + `P39-1`～`2` 共 6 切片集中落地，同步关 [`D385`](../ledger/compiler.md#d385)、将 `C02` 升格 `R18` 并解锁 `std` Wave 1B）。

---

## 2. 并行线：AI 编码、`std_factory` 与 `std` 第一阶段（与编译器轨零冲突）

> **底座现状**：`std` Phase 1.0/1.1 前置清障（`P-36`/`P-37` + `Builtin-Prep-1`～`3` + `P-38` + G4a 知识包刷新）、轨 A `Orch-Std-1`～`3`、轨 B `JrtProfiler A1`/`A2` + `std_test.ts`（切片 `B`）已**全线验收合入** ✅（见文末 §5）。

- [x] **`Orch-Std-4` Pilot 试水批**（选 `cmp/mod` + `math/int` 2 个纯函数单元预先登记 `Tapestry.toml`，以商业廉价模型 `2×2` 对照实跑首轮观察，评估 `Q1` 缺口直报与 `Q3/Q4` 参数表现） ✅ 2026-12-08 · 两单跑完独立验收并产出[试水复盘与正式版差距评估报告](../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)
- [ ] **`library/std` 前置地基清障、工作流重构与第一批正式版建设**（**暂停原 `Wave 1A` 自动生成 `.jni` 冲量**；按 2026-12-08/12-09 新拍板的[标准库前置清障与正式版建设执行计划](./2026-12-08_std_foundation_remediation_plan.md)推进：① `Std-Found-1` 正式版准出规范（含 `R-Std-7` 全英文文档与注释红线）+ 纯英文 `CHECKLIST` 四级标签 + 收紧 `__jn_mem_*` 仅 `std` 可见（**2026-12-09 自检通过，待独立验收**）；② `Std-Found-4` 编排器 `frozen_jni` 仅盲写 `.jn` 模式（禁用自动 `DESIGNING`）；③ `Std-Found-2a` 一次性清零 `D415`～`D418`、`D421` 三端及类型集泛型 3 项缺口；④ `Std-Found-2b` C99 `emit_builtin.ts` 现有位/受检指令升级真 `__builtin_*` + 微型提案 [`P-42`](../design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md) 拍板后同批下沉 `scalars.jni` 4 组硬件算术原语（`mul_add`/`round_ties_even`、`widening_mul`/`carrying_add`/`borrowing_sub`、`reverse_bits`、`overflowing_*`）；⑤ `Std-Found-3` `std_test` 接入 C99 64/32 位双后端 + `C5` 复杂度/分配硬门禁 & `Std-Found-5` Skill 刷新；⑥ 人工交互精雕冻结第一批零迭代/零 `Format`/零 `BG7` 依赖的基础模块 `.jni`：`mem`/`cmp`/泛型 `math` → `slice` → `hash`/`rand`/`duration` → `codec`；同窗 [`P-06 v2` 提案](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)已按 $2 \times 2$ 字符串/插值与 `FmtWrite` + `Display` / `pub`-only `Debug` 修订待拍板）
- [ ] **先导洁净室基线与 `jenny-coding` Skill 收口**：[`T-20261128-ai-coding-skill-v1`](../handoff/T-20261128-ai-coding-skill-v1.md)（[`2026-11-28_ai_coding_skill_and_trial_plan.md`](./2026-11-28_ai_coding_skill_and_trial_plan.md)，已完成编码与[自检报告](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md)，次轮留出题实测 `Pass@1 = 4/4`；分支待独立验收收口）
- [ ] **编译器内建语义查询、安全/性能审计与模块级增量缓存架构评审**：[`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)（`v1` 初稿待评审 `Q1`～`Q7`；确立 `jenny query`“一核四镜”、Tier 0～3 延迟金字塔、`.jnsum` 分片缓存与诚实预言机门禁，分 Phase A/B/C 演进并闭环 `AX-L-7`、`D130`、`D345`）
- [ ] **Phase 1 `std` 工具链配套增强与静动态收敛中长期专项**（吸收 [BAML 全景调研](../research/baml_language_survey.md)、[工具链深挖](../research/baml_agent_toolchain_and_compiler_engineering.md) 与[静动态协同逻辑拆解与多轮迭代收敛调研](../research/static_dynamic_program_analysis_and_convergence_survey.md)）：
  1. `jenny describe` 语言自省命令（打通四大真值源 + Rust/TS 外来习惯词 Crosswalk + 渐进式截断 `--limit 30`）；
  2. `jenny codequality` Surface AST 认知复杂度 / 嵌套深度 / 分项行数度量；
  3. Agent 交互护栏（`SKILL.md` 版本戳校验、`--diagnostic-format=agent` 零框线输出、跨模块导入矩阵与死 `export` 守卫）；
  4. `jenny analyze --xray` 静动态协同分析三步演进（Phase 1 轨迹库 → `v0.3` 存储域/模态阶梯降级与最小割拆分 → C99/`v0.4` 动态猜想 + 静态证明/定向 Fuzz 闭环）。
- [ ] **二期扩展 `Orch-Pkg-5`**（待 `library/std` 初成后立项，Schema 解锁 `"pkg_factory"`，见[编排器扩展计划](./2026-11-28_orchestrator_std_extension_plan.md) 与[AI 训练总计划](./2026-11-28_ai_model_training_master_plan.md)）。

---

## 3. 工具与规范小单（随时可插队）

- [x] **编排器 `tools/orchestrator/gates.ts` 接入 `--gc-fault` 选开档**（含 `fuzz_replay.ts` 透传 `gcPolicy` / `strictGcCycles`、`batch.json` `fuzz_gc_fault: "auto" | "on" | "off"` 与 `fuzz_gc_fault_n` 配置，自检 17/17 通过，见 [`T-20261207-orch-gc-fault-fuzz`](../log/tasks/T-20261207-orch-gc-fault-fuzz.md)；附带可选“任务 `MERGED` 后自动归档 `agy` 会话”未并入，按需另开） ✅ 2026-12-07 · 自检通过
- [ ] **`Spec-Clean-Cutover` 验收后续 ①**（来源[验收报告](../tests/2026-12-05_spec_clean_cutover_acceptance.md) §8 第 1、2 条）：`spec_audit_tests.ts` 第 7 条补断言 `ZERO_DEBT_VOLUMES` 逐章包含 `R01`–`R17` 并修注释；`d1()` 卷号正则补认全角左括号写法 `Rxx（§y）` / `core/0x（§y）`
- [ ] **`Spec-Clean-Cutover` 验收后续 ②**（来源同上报告 §8 第 3、4 条）：清理编译器诊断文案、`jenny.ts` 帮助 / `builtin-check` 提示、源码注释与 `docs/rules/{design_principles,compiler_architecture_guide,spec_change_sop}.md` 中残留旧卷号标签为新短代号 `Rxx §y`（改诊断文案须同步快照与语料）

---

## 4. 主线外清债池与远期待定（不阻塞当前主线）

> 缺陷详情与准确状态一律以 [`docs/ledger/compiler.md`](../ledger/compiler.md) 和 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 为单一真值源，此处仅按主题归簇排期。

- [ ] **待用户裁定规范缺口与议题**：
  - 规范缺口台账：无开放项（`G-38`、`G-47`、`G-53`、`G-54` 已于 2026-12-07 落地并验收，见 [返工复核报告](../tests/2026-12-07_spec_gaps_g38_g47_g53_g54_acceptance_rework.md)）；
  - 编译器待裁定议题：`D228`（无 `.jni` 公开签名引用更窄可见性类型/trait）、`D234`（`[][]T` / `Vec<[]T>` 路径中段写入元素规范口径）、`D396`（🔴 经类型别名写固有 `impl` 检查放行、`jrt` `illtyped`；别名指向内建 / 原语 / 切片 / 用户结构体时的诊断码口径待裁定）。
- [ ] **非阻塞 Minor / 结构债分簇清债池**（攒够同模块 3～5 条时按模块簇开清债单）：
  - **构造 / 字面量 / 门禁小单**：`D123`、`D129`、`D161` + `D162`、`D166` + `D241`（`@spin` 门禁）；
  - **推导引擎 / `decl_check` 簇**：`D388`～`D393`（含 C-4 三次方性能债 `D393` 与 C-3 `D391`/`D392`）、`D218`、`D223`、`D229`、`D230`、`D237`、`D249`、`D250`、`D284`、`D293`、`D300`、`D313`、`D317`、`D318`、`D365`、`D382`；
  - **所有权 / 效果 / 词法簇**：`D235`、`D259`、`D275`、`D277`（补非静态语料）、`D344`、`D366`（非 BMP 裸字符 `'🦀'`）、`D380`、`D383`（`uncheck` 块尾表达式）；
  - **`jrt` / `gen.ts` / 工具簇**：`D251`、`D252`、`D269`（裸 `assert` 过渡收紧）、`D292` + `D294`（跨模块常量 `a.K`，疑似重复修时合并）、`D319`、`D350`、`D351`、`D368`（用户下标复合赋值）、`D146`、`D147`（栈闭包 `own` 捕获）、`D154`、`D325`、`D326`、`D328`、`D334`、`D364`、`D384`；
  - **长期结构 / 架构跟踪**：`D130` + `D345`（`.jnsum` 增量摘要差分）、`D190`（用户算符 `implId`）、`D239`、`D240`、`D302`、`D303`、`D46`（基准围栏，暂缓）。
- [ ] **非台账非阻塞复核备忘（3 条）**：
  1. `S2.3-3` 复核（[报告](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md)）：`exactGatedOwnerOfTypeExpr` 复用 `DEFERRED_HOSTS`；E27～E29“拒绝但码不符”纳入退出码；
  2. `S2.6-3` 复核（[报告](../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md)）：建议 `sigOf` 的 `paramModes` 改为必填，或降级层缺 `Inst.callParamModes` 时失败关闭；
  3. `D133` 复验（[报告](../tests/2026-12-02_dropeff_inference_acceptance_rework.md)）：跨包用户 `@operator` 复合左操作数缺 `inst.opCall.recvTy` 兜底漏报 `E0204`（待领号登记）。
- [ ] **文档与远期路线（`v0.4`+）**：P-30 `v2`；[`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md)（`C01` 并发候选卷、GC 回收策略实测选型、`D76`/`D78`/`D95`/`D126` ②/`D131`/`D132`/`D274`）。

---

## 5. 已完成里程碑索引

> 详细过程与逐单验收报告均保留在归档计划 [`docs/plan/archive/`](./archive/)、`docs/tests/` 与 `docs/log/tasks/` 中。

- [x] **2026-12-07 · `M0.2.3` 纯 C 运行时 `libjenny_rt v1`（`B-20261207-c99-1-runtime`）与遗留收口**：`C99-1a`（`9fd9457e`、[复核报告](../tests/2026-12-06_c99_1a_rt_core_acceptance_rework.md)）+ `C99-1b`（`39c56d6d`、[复核报告](../tests/2026-12-06_c99_1b_rt_gc_acceptance_rework.md)）双单验收合入，顶层目录迁至 `runtime/c99/` 并落地编排器 fail-closed `regress_only`（`e97bdfdf`），两项验收遗留与三项附带收口已落盘（`2a1a4c1b`）；同日拍板 `P-40 v1.1`（`e5a752f3`）与 `M0.2.3` 计划 `v1.1`（`7633a8c6`）。
- [x] **2026-12-07 · 推导引擎重构切片 C（`B-20261205-slice-c-solver`）**：设计卡 `v3`（`0c416d2d`）及 `C-1`～`C-4` 四单全线验收合入（[C-4 验收报告](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)），关闭全部 9 条同根台账（`D41`/`D139`/`D282`/`D308`/`D327`/`D331`/`D347`/`D348`/`D349`），计划已归档 [`slice_c_inference_engine_design.md`](./archive/slice_c_inference_engine_design.md)。
- [x] **2026-12-06 · `v0.2` 规范归档与净版重排切流（4 步全收官）**：归档冻结 `archive/v0.2-working-specs/`（`f0082f3d`）→ 前置小工具单（`04043902`）→ `Spec-Clean-0`（`9133f4bb`）→ `Spec-Clean-1`～`4`（`9b703eb2`）→ `Spec-Clean-Cutover`（`2dbe72e1`、[验收报告](../tests/2026-12-05_spec_clean_cutover_acceptance.md)），17 章 `R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`，关 `G-05`/`G-55`～`G-58`；计划已归档 [`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](./archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md)、[`spec_clean_outline_and_mapping.md`](./archive/spec_clean_outline_and_mapping.md)。
- [x] **2026-12-06 · 回归效率与编排缓存提速三单 + `std` 轨 B 全收官**：回归提速 Batch 1（[复核报告](../tests/2026-12-06_regress_efficiency_batch1_acceptance_rework.md)）、退役 `--with-cli`（[验收报告](../tests/2026-12-06_retire_with_cli_acceptance.md)）、Batch 2 共享检查束（`2cb891ca`，全量 47 项 240–246s）及编排器 `verify` RPC / 双树缓存（`50cbcd49`，[验收报告](../tests/2026-12-06_orch_verify_and_cache_acceptance.md)）全部验收合入，3 份计划已归档；同日 `P-12 v2.1` / `RT-Vol.1`～`07` / `P-01 v2.2` 与 `P-02 v3.2` / `P-39 v1.2` 均整案拍板；`JrtProfiler A2`（`2bdbc13f`）与 `std_test.ts` 切片 `B`（`3a487c05`）验收合入。
- [x] **2026-12-02～12-04 · Wave 3、`S2.8-Z` 正式升格与 `std` Phase 1.1 清障全收官**：`S2.8-0`～`4` + `S2.8-Z`（`30396c27`、[验收报告](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md)）、`D133`（`6f53a97c`）、`D342`（`6f66985f`）、`P-36`/`P-37` 拍板与 `Std-Prep-Frontend` + `Builtin-Prep-1`～`3`、`P-38` 显式 `mut []T` + G4a 知识包刷新（`fcef9a73`）、四组全仓 🔴 Major 清障（`D352`～`D379` + 退役 `T19`）、`JrtProfiler A1`（`9d8ca16d`）、Wave 2 流程摩擦与 429 自动续跑（`3dc45b29` / `e93bedb1`）、`MEMORY.md` 瘦身（`99fd7571`）；计划已归档 [`s2_8_promotion_plan.md`](./archive/s2_8_promotion_plan.md)、[`s2_closure_execution_plan.md`](./archive/s2_closure_execution_plan.md)、[`dropeff_inference_design.md`](./archive/dropeff_inference_design.md)。
- [x] **2026-11-28～12-02 · Wave 2 出口与 `std_factory` 轨 A 底座**：形式化先行 `A1`/`A2`/`B1`/`B2`/`B3`、`S2.4`～`S2.7` 单线程 GC 与共用降级层、`D332`（`2d8d7a63`）、[Wave 2 出口核对](../tests/2026-12-02_wave2_exit_check.md)；`std` Phase 1.0 清障（`D290`/`D320`～`D324`）与 `Orch-Std-1`～`3`（`7cf8ddb8`～`8ab80bdd`）；计划已归档 [`2026-11-26_wave2_gc_readiness.md`](./archive/2026-11-26_wave2_gc_readiness.md)、[`s2_6_lower_layer_design.md`](./archive/s2_6_lower_layer_design.md)。
- [x] **2026-11-22～11-28 · Wave 0 & Wave 1 出口**：Wave 0（`D72`/`D226`/P-33/`D233`）、`S2.3` Arena + `P-35` 无品牌化（`33f91180`）、wave1b 健全性清障、`P-26`、`P-29`、`G-41`、`D298`、`D301`、配对比较收口、[Wave 1 出口核对](../tests/2026-11-28_wave1_exit_check.md)、Wave 1 尾部加固（A-fast/A-gate/B1/B2a/B2b）与编排器自助提交/自动合入改造；计划已归档 [`2026-11-24_p35_landing_plan.md`](./archive/2026-11-24_p35_landing_plan.md)、[`2026-11-27_wave1_tail_hardening_plan.md`](./archive/2026-11-27_wave1_tail_hardening_plan.md)、[`2026-11-28_d301_tree_only_host_ruling.md`](./archive/2026-11-28_d301_tree_only_host_ruling.md)、[`s2_3_2_arena_jrt_design.md`](./archive/s2_3_2_arena_jrt_design.md)、[`stage2_proposal_integration_plan.md`](./archive/stage2_proposal_integration_plan.md)、[`m2b_reference_execution_semantics.md`](./archive/m2b_reference_execution_semantics.md)。
