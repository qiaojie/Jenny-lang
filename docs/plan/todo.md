# 待办总表

> **用途：** 汇总当前待执行的计划与任务，完成一项勾选一项。本表只是索引，各类事实以权威来源为准：任务状态看交接单与 `node tools/tickets.ts --active-only`，缺陷看[编译器台账](../ledger/compiler.md)，规范缺口看[规范缺口台账](../ledger/spec_gap_ledger.md)，路线看[全局计划](./next_full_implementation_plan.md)。
> **维护：** 完成后把 `[ ]` 改成 `[x]`，行尾补“✅ 日期 · 合入提交或报告链接”；新增待办写在对应分组末尾；整组完成后压成一行移入文末“已完成里程碑索引”。
> **最后更新：** 2026-12-11（🎉 **`v0.2.0` 已正式发布（`66097ee3`），`v0.3` 前置双排雷波次 `Ref-0`～`Ref-4b`（8/8）与 `Std-Found-1`～`5`（6/6）全线独立验收合入本地 `develop`（`7344033d`）！** 已归档 9 份完成/被取代计划及 `next_full_implementation_plan` `v2`。当前双轨并行焦点：**编译器轨 `M0.3.1`**（`P-02 v3.2` + `P-39 v1.2` + `P-06 v2` / `P-43` 评审）与 **标准库轨第二阶段**（人工共创冻结组 A `std.mem`/`std.cmp`/泛型 `std.math` `.jni` → `frozen_jni` 生产）。）

---

## 1. 当前主线马上要做（`v0.3` 编译器轨 `M0.3.1`）

- [ ] **`v0.3` 入口 `M0.3.1`：`P-02 v3.2`（C FFI 与域边界）+ `P-39 v1.2`（容器扩展与 `InlineBuf`）**（✅ 前置 100% 清零，详见[六切片排期计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)）：按 `FFI-1`（同步关 [`D385`](../ledger/compiler.md#d385)）→ `P39-1` → `FFI-2` → `FFI-3` → `FFI-4`（`C02 → R18` 升格、销项 `BG7`）与 `P39-2`（协同 [`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md) `iter fn`/`yield`）落地；`FFI-1` 收口后再按 `REF-Q3 = B` 评估 `Ref-5`（`jrt`/`gen` 拆分）。
- [ ] **`M0.3.1` / `M0.3.3` 关联提案推进与评审拍板**（详见[活跃提案总索引](../design/specs/proposal/README.md)，共 16 份活跃 / 30 份已归档）：
  - **可随时单切片插队（已整案拍板）**：[`P-18 v3`](../design/specs/proposal/enum_backing_type_and_discriminants_proposal.md)（无载荷 `enum : IntType` 与显式判别值）；
  - **待小裁定 / 独立评审后进 `M0.3.1`**：[`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（独立评审 + 拍板 `P06-Q1`～`Q5`）、[`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（补推演 + 拍板 `P23b-Q1`～`Q4`，协同 `P39-2`）；
  - **`M0.3.1` 间隙评审、排入 `M0.3.3`**：[`P-43 v1`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)（RC 原地复用 / `gc` 头瘦身 / `.o` 缓存）与 [`P-11`](../design/specs/proposal/portable_simd_support_proposal.md) 层一（`restrict`）。
- [ ] **红牌清零单验收遗留**（来源 `2026-12-07_pre_c99_red_majors_acceptance.md`）：① [`D394`](../ledger/compiler.md#d394) **✅ 2026-12-10 用户已拍板选 B（契约纯观察只读豁免）**，待随前置小清债单 / `P39-1` 同批落地 `R05 §2.2` + `jrt`/`gen`；② [`D395`](../ledger/compiler.md#d395) 具体常量 `impl` 经具名 / 括号常量实参误报 `E0339`，建议随 `P39-1`；③ `checkRefCtorInnerBoxable` 同行去重分支（`dedupSameLine`）补按诊断条数断言的回归锁。
- [ ] **`Ref-3` 架构守卫转常驻**：将 `backend/c99/` 0 运行期值循环校验（现行在 [`2026-12-10_ref3_c99_audit/audit.ts`](../tests/2026-12-10_ref3_c99_audit/audit.ts)）并入常驻门禁 `E43`（[`lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)）。

---

## 2. 并行线：官方标准库第一批正式版与 AI 工具链（与编译器轨零冲突）

> **底座现状**：`std` Phase 1.0/1.1、`Orch-Std-1`～`4`、`JrtProfiler` + `std_test.ts` 与第一阶段地基清障 **`Std-Found-1`～`5`（6/6）已全线验收合入** ✅（见文末 §5）。

- [ ] **`library/std` 第二阶段：人工共创冻结第一批正式版 `.jni` → `frozen_jni` 盲写 `.jn` 生产**（详见[执行计划](./2026-12-08_std_foundation_remediation_plan.md) §4–§5 与[全接口规划清单 `v4`](./2026-12-01_std_modules_and_interfaces_plan.md)）：
  - [ ] **组 A（核心样板间）**：人工共创冻结全英文 `.jni`（`std.mem` + `std.cmp` + 泛型 `std.math/{int,float,mod}`）→ 跑首张 `frozen_jni` 生产批次 + **本机 Windows Clang `--c99-bits32 on` 真 32 位验真** → 升格首批 `Production` 模块；
  - [ ] **组 B**：`std.slice/{ops,search,sort,mod}`（含零分配 `dedup_in_place` 与 Introsort/PDQ 退化步数门禁）；
  - [ ] **组 C**：`std.hash`（`P-40`）+ `std.rand`（`widening_mul` 无偏采样）+ 纯值 `std.time.Duration`（双端 `invariant`）；
  - [ ] **组 D**：`std.codec.{hex,base64,varint}`（零分配 `*_into` + 拥有型包装）。
  - *(注：第二批正式版 `std.str`/`fmt`/`path`/`collections` 与 Layer 3 宿主系统模块严守延后门禁，等 `M0.3.1` 对应底座落地后逐批解禁。)*
- [ ] **编译器内建语义查询、安全/性能审计与模块级增量缓存架构评审**：[`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)（`v1` 初稿待评审 `Q1`～`Q7`；确立 `jenny query`“一核四镜”、`.jnsum` 分片缓存并闭环 `AX-L-7`/`D130`/`D345`）。
- [ ] **工具链配套增强与静动态收敛中长期专项**（吸收 [BAML 全景调研](../research/baml_language_survey.md)、[工具链深挖](../research/baml_agent_toolchain_and_compiler_engineering.md) 与[静动态协同调研](../research/static_dynamic_program_analysis_and_convergence_survey.md)）：
  1. `jenny describe` 语言自省命令；
  2. `jenny codequality` Surface AST 认知复杂度 / 嵌套深度度量；
  3. Agent 交互护栏（`SKILL.md` 版本戳校验、`--diagnostic-format=agent`、死 `export` 守卫）；
  4. `jenny analyze --xray` 静动态协同分析三步演进。
- [ ] **二期扩展 `Orch-Pkg-5`**（待 `library/std` 初成后另立专项计划，Schema 解锁 `"pkg_factory"`，见[AI 训练总计划](./2026-11-28_ai_model_training_master_plan.md)）。

---

## 3. 工具与规范小单（随时可插队）

- [x] **编译器台账已验收条目归档（单独 `docs(archive)` 提交）**：将 [`docs/ledger/compiler.md`](../ledger/compiler.md) 中已验收关闭的 33 条 `D` 条目与已退役的 `T20`～`T22` 迁入 [`compiler_archive.md`](../ledger/compiler_archive.md) 并同步刷新 `spec_gap_ledger.md` 统计表。 ✅ 2026-12-11 · 已归档（见 [`T-20261211-ledger-archive`](../log/tasks/T-20261211-ledger-archive.md)）
- [ ] **工具侧临时措施 `T23` / `T24` 退役单**：[`tools/std_test/c99_gate.ts`](../../tools/std_test/c99_gate.ts) 的 `T23`（仓外 holdout 自定义包装配）与 `T24`（`BlueprintAssert` 双后端用例名归一）在 `compiler/src/` 开放官方包覆盖入口与统一 `BlueprintAssert` 命名后退役（下次触碰 `c99_gate.ts` 时顺手补标 `// TEMP(T23|T24)`）。
- [ ] **`Spec-Clean-Cutover` 验收后续 ①**（来源[验收报告](../tests/2026-12-05_spec_clean_cutover_acceptance.md) §8 第 1、2 条）：`spec_audit_tests.ts` 第 7 条补断言 `ZERO_DEBT_VOLUMES` 逐章包含 `R01`–`R17` 并修注释；`d1()` 卷号正则补认全角左括号写法 `Rxx（§y）` / `core/0x（§y）`。
- [ ] **`Spec-Clean-Cutover` 验收后续 ②**（来源同上报告 §8 第 3、4 条）：清理编译器诊断文案、`jenny.ts` 帮助 / `builtin-check` 提示、源码注释与 `docs/rules/` 中残留旧卷号标签为新短代号 `Rxx §y`。

---

## 4. 主线外清债池与远期待定（不阻塞当前主线）

> 缺陷详情与准确状态一律以 [`docs/ledger/compiler.md`](../ledger/compiler.md) 和 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 为单一真值源，此处仅按主题归簇排期。

- [ ] **待用户裁定规范缺口与议题**：
  - 规范缺口台账：[`G-60`](../ledger/spec_gap_ledger.md)（旧）与 **`G-61`**（`R01` 要求裸 `true`/`false` 实参带参数名标签但 `R15` 无码且编译器未查）；
  - 编译器待裁定议题：`D228`（无 `.jni` 公开签名引用更窄可见性类型/trait）、`D234`（`[][]T`/`Vec<[]T>` 路径中段写入元素口径）、[`D437`](../ledger/compiler.md#d437)（句柄只读接收者弱柄归一化写回槽位口径）、[`D448`](../ledger/compiler.md#d448)（具名错误 `variant_name()` 短名 `"NotFound"` vs 限定名 `"AppError.NotFound"`）。
- [ ] **非阻塞 Minor / 结构债分簇清债池**（攒够同模块 3～5 条时按模块簇开清债单）：
  - **构造 / 字面量 / 门禁小单**：`D123`、`D129`、`D161` + `D162`、`D166` + `D241`（`@spin` 门禁）；
  - **推导引擎 / `decl_check` / 解析簇**：`D388`～`D392`、`D435`、`D438`、`D439`、`D444`、`D446`、`D218`、`D223`、`D229`、`D230`、`D237`、`D249`、`D250`、`D284`、`D293`、`D300`、`D313`、`D317`、`D318`、`D365`、`D382`；
  - **所有权 / 效果 / 词法簇**：`D235`、`D259`、`D275`、`D277`、`D344`、`D366`、`D380`、`D383`；
  - **`jrt` / `gen.ts` / C99 / CLI 工具簇**：`D443`、`D445`、`D447`、`D449`（`run --all` 枚举依赖 `.jni` `jenny_test` 私有函数）、`D251`、`D252`、`D269`、`D292` + `D294`、`D319`、`D350`、`D351`、`D368`、`D146`、`D147`、`D154`、`D325`、`D326`、`D328`、`D334`、`D364`、`D384`；
  - **长期结构 / 架构跟踪**：`D130` + `D345`（`.jnsum` 增量摘要差分）、`D190`（用户算符 `implId`）、`D239`、`D240`、`D302`、`D303`、`D46`（基准围栏，暂缓）。
- [ ] **非台账非阻塞复核备忘（3 条）**：
  1. `S2.3-3` 复核（[报告](../tests/2026-11-26_s2_3_3_arena_closeout_acceptance_rework.md)）：`exactGatedOwnerOfTypeExpr` 复用 `DEFERRED_HOSTS`；E27～E29“拒绝但码不符”纳入退出码；
  2. `S2.6-3` 复核（[报告](../tests/2026-12-01_s2_6_3_gen_integration_acceptance_rework2.md)）：建议 `sigOf` 的 `paramModes` 改为必填，或降级层缺 `Inst.callParamModes` 时失败关闭；
  3. `D133` 复验（[报告](../tests/2026-12-02_dropeff_inference_acceptance_rework.md)）：跨包用户 `@operator` 复合左操作数缺 `inst.opCall.recvTy` 兜底漏报 `E0204`（待领号登记）。
- [ ] **远期路线（`v0.4`+）**：P-30 `v2`；已由[`全局计划 v3 §5.2`](./next_full_implementation_plan.md#52-承接原-vnext_domain_maturation_planmd-的剩余远期事项) 统一承接的原 `vNext` 域成熟化剩余 4 项（`C01` 并发候选卷、GC 默认回收策略实测选型、阶段 5 跨卷收口/选域最佳实践指南、结构体存切片与 `E0215` 重审，及 `D76`/`D78`/`D95`/`D126` ②/`D131`/`D132`/`D274`）。

---

## 5. 已完成里程碑索引

> 详细过程与逐单验收报告均保留在归档计划 [`docs/plan/archive/`](./archive/)、`docs/tests/` 与 `docs/log/tasks/` 中。

- [x] **2026-12-10 · `v0.3` 前置编译器架构巩固（`Ref-0`～`Ref-4b`）与标准库前置地基清障（`Std-Found-1`～`5`）双计划全线竣工**：批 A `B-20261209-ref-wave0`（`Ref-0`/`1a`/`1b`/`1d`/`4a`，`e5399ac2`，退役 `T20`/`T22`）+ 批 A′ `Std-Found-4`（`28ecf88b`，`frozen_jni`）+ 批 B `B-20261210-std-found-2`（`Std-Found-2a` `9fc55e8e` 退役最后编译器 `T21`、`Std-Found-2b` `094d748b` 落地 `P-42 v1.1` 76 硬件算术原语）+ 批 B′ `Ref-2`（`9087dc65`，`verify/ownership/` 7 模块无环 DAG + `borrow_cfg` 0 全局）+ 批 C `B-20261210-ref-c99-lower`（`Ref-3` `7329633e` `backend/c99/` 0 值循环、`Ref-4b` `f6f39b89` `lower/` 4 巨函数 ≤ 291 行）+ 批 C′ `B-20261210-std-found-3-5`（`Std-Found-3` `4918bbb4` `C6`/`C5`/`R-Std-7`、`Std-Found-5` `999f8cdf` Skill 刷新）+ 运行时自适应并发（`21b050ae`）；计划已归档 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](./archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)。
- [x] **2026-12-07～12-10 · `M0.2.3` 第一版 C99 原生后端与 `v0.2.0` 正式发布**：前置红牌清零（`D381`/`D386`/`D387`）+ `P-40 v1.1`（`D143` + `P-36` 对齐）+ `C99-1a/1b`（`runtime/c99/` `libjenny_rt v1`、`E48`）+ `C99-0`（`E49`）+ `C99-2a/2b`（关 `D398`/`D79`/`D138`）+ `C99-3` 前红牌清零（`D404`/`D406`/`D396`/`D405`）+ 清障三切片 `C99-P0`/`P1a`/`P1b`（关 `D411`）+ `C99-3`（`E50` 双后端黄金差分 + Windows 真 32 位与并行优化）+ `Std-Found-1`（`d0fbcd81`）+ GCC `D436`（`bfebdb21`）+ `jenny test` 默认切回 `jrt`（`ac8a2750`）+ [出口核对报告](../tests/2026-12-09_v0_2_exit_check.md)；**`v0.2.0` 合入 `master`（`66097ee3`）打标签发布**；计划已归档 [`2026-12-07_m0_2_3_c99_backend_plan.md`](./archive/2026-12-07_m0_2_3_c99_backend_plan.md)、[`2026-12-08_c99_3_remediation_plan.md`](./archive/2026-12-08_c99_3_remediation_plan.md)。
- [x] **2026-12-07～12-08 · `Orch-Std-4` Pilot 试水与编排器 `--gc-fault`**：`Orch-Std-4` 试水批（`cmp/mod` + `math/int`）跑通并产出[复盘与正式版差距评估报告](../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)，确立人工冻结 `.jni` + `frozen_jni` 转向；编排器接入 `--gc-fault` 选开档（`1e3a95e9`）；历史计划已归档 [`2026-11-28_phase1_std_construction_plan.md`](./archive/2026-11-28_phase1_std_construction_plan.md)、[`2026-11-28_orchestrator_std_extension_plan.md`](./archive/2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)、[`2026-11-28_ai_coding_skill_and_trial_plan.md`](./archive/2026-11-28_ai_coding_skill_and_trial_plan.md)。
- [x] **2026-12-07 · 推导引擎重构切片 C（`B-20261205-slice-c-solver`）**：设计卡 `v3`（`0c416d2d`）及 `C-1`～`C-4` 四单全线验收合入（[C-4 验收报告](../tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)），关闭全部 9 条同根台账（`D41`/`D139`/`D282`/`D308`/`D327`/`D331`/`D347`/`D348`/`D349`），计划已归档 [`slice_c_inference_engine_design.md`](./archive/slice_c_inference_engine_design.md)。
- [x] **2026-12-06 · `v0.2` 规范归档与净版重排切流（4 步全收官）**：归档冻结 `archive/v0.2-working-specs/`（`f0082f3d`）→ 前置小工具单（`04043902`）→ `Spec-Clean-0`（`9133f4bb`）→ `Spec-Clean-1`～`4`（`9b703eb2`）→ `Spec-Clean-Cutover`（`2dbe72e1`、[验收报告](../tests/2026-12-05_spec_clean_cutover_acceptance.md)），17 章 `R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`，关 `G-05`/`G-55`～`G-58`；计划已归档 [`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](./archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md)、[`spec_clean_outline_and_mapping.md`](./archive/spec_clean_outline_and_mapping.md)。
- [x] **2026-12-06 · 回归效率与编排缓存提速三单 + `std` 轨 B 全收官**：回归提速 Batch 1（[复核报告](../tests/2026-12-06_regress_efficiency_batch1_acceptance_rework.md)）、退役 `--with-cli`（[验收报告](../tests/2026-12-06_retire_with_cli_acceptance.md)）、Batch 2 共享检查束（`2cb891ca`，全量 47 项 240–246s）及编排器 `verify` RPC / 双树缓存（`50cbcd49`，[验收报告](../tests/2026-12-06_orch_verify_and_cache_acceptance.md)）全部验收合入，3 份计划已归档；同日 `P-12 v2.1` / `RT-Vol.1`～`07` / `P-01 v2.2` 与 `P-02 v3.2` / `P-39 v1.2` 均整案拍板；`JrtProfiler A2`（`2bdbc13f`）与 `std_test.ts` 切片 `B`（`3a487c05`）验收合入。
- [x] **2026-12-02～12-04 · Wave 3、`S2.8-Z` 正式升格与 `std` Phase 1.1 清障全收官**：`S2.8-0`～`4` + `S2.8-Z`（`30396c27`、[验收报告](../tests/2026-12-04_s2_8_z_promotion_closeout_acceptance.md)）、`D133`（`6f53a97c`）、`D342`（`6f66985f`）、`P-36`/`P-37` 拍板与 `Std-Prep-Frontend` + `Builtin-Prep-1`～`3`、`P-38` 显式 `mut []T` + G4a 知识包刷新（`fcef9a73`）、四组全仓 🔴 Major 清障（`D352`～`D379` + 退役 `T19`）、`JrtProfiler A1`（`9d8ca16d`）、Wave 2 流程摩擦与 429 自动续跑（`3dc45b29` / `e93bedb1`）、`MEMORY.md` 瘦身（`99fd7571`）；计划已归档 [`s2_8_promotion_plan.md`](./archive/s2_8_promotion_plan.md)、[`s2_closure_execution_plan.md`](./archive/s2_closure_execution_plan.md)、[`dropeff_inference_design.md`](./archive/dropeff_inference_design.md)。
- [x] **2026-11-28～12-02 · Wave 2 出口与 `std_factory` 轨 A 底座**：形式化先行 `A1`/`A2`/`B1`/`B2`/`B3`、`S2.4`～`S2.7` 单线程 GC 与共用降级层、`D332`（`2d8d7a63`）、[Wave 2 出口核对](../tests/2026-12-02_wave2_exit_check.md)；`std` Phase 1.0 清障（`D290`/`D320`～`D324`）与 `Orch-Std-1`～`3`（`7cf8ddb8`～`8ab80bdd`）；计划已归档 [`2026-11-26_wave2_gc_readiness.md`](./archive/2026-11-26_wave2_gc_readiness.md)、[`s2_6_lower_layer_design.md`](./archive/s2_6_lower_layer_design.md)。
- [x] **2026-11-22～11-28 · Wave 0 & Wave 1 出口**：Wave 0（`D72`/`D226`/P-33/`D233`）、`S2.3` Arena + `P-35` 无品牌化（`33f91180`）、wave1b 健全性清障、`P-26`、`P-29`、`G-41`、`D298`、`D301`、配对比较收口、[Wave 1 出口核对](../tests/2026-11-28_wave1_exit_check.md)、Wave 1 尾部加固（A-fast/A-gate/B1/B2a/B2b）与编排器自助提交/自动合入改造；计划已归档 [`2026-11-24_p35_landing_plan.md`](./archive/2026-11-24_p35_landing_plan.md)、[`2026-11-27_wave1_tail_hardening_plan.md`](./archive/2026-11-27_wave1_tail_hardening_plan.md)、[`2026-11-28_d301_tree_only_host_ruling.md`](./archive/2026-11-28_d301_tree_only_host_ruling.md)、[`s2_3_2_arena_jrt_design.md`](./archive/s2_3_2_arena_jrt_design.md)、[`stage2_proposal_integration_plan.md`](./archive/stage2_proposal_integration_plan.md)、[`m2b_reference_execution_semantics.md`](./archive/m2b_reference_execution_semantics.md)。
