# Spinning Jenny (`Jenny`) 全局实施计划（v3 · `v0.3` 主战场与后续路线对齐版）

> **状态**：🚧 **进行中（2026-12-11 `v3` 升级：`v0.2.0` 已合入 `master` `66097ee3` 正式发布；`v0.3` 前置排雷 `Ref-0`～`Ref-4b` 与 `Std-Found-1`～`5` 全部独立验收合入本地 `develop` `7344033d`；当前全面转入 `v0.3` 双主线——编译器轨 `M0.3.1` 与标准库轨第一批正式版建设）**
> **历史归档版本**：
> - `v1`（2026-10-29，`S0`–`S2.1b` 与原始裁定 `F3`–`F10`/`G1`–`G2`/`S1-1`–`S1-13`）：[`archive/next_full_implementation_plan_v1.md`](./archive/next_full_implementation_plan_v1.md)
> - `v2`（2026-11-22～2026-12-10，`v0.2` 阶段 `S2.3`–`S2.8` 与 `M0.2.3` 第一版 C99 后端）：[`archive/next_full_implementation_plan_v2.md`](./archive/next_full_implementation_plan_v2.md)
> **承接关系**：本版同时完整承接已归档 [`archive/vnext_domain_maturation_plan.md`](./archive/vnext_domain_maturation_plan.md) 的全部剩余远期事项（见 §5.2）。
> **上级路线**：[`ROADMAP.md`](../../ROADMAP.md) · [`roadmap_v0.2.md`](../roadmap/roadmap_v0.2.md) · [`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) · [`roadmap_v0.4.md`](../roadmap/roadmap_v0.4.md) · [`roadmap_v1.0.md`](../roadmap/roadmap_v1.0.md)
> **工程流程与实时状态**：[`AGENTS.md`](../../AGENTS.md) · [`MEMORY.md`](../../MEMORY.md) §1 · [`todo.md`](./todo.md) · [`implementation_sop.md`](../rules/implementation_sop.md) · [`acceptance_sop.md`](../rules/acceptance_sop.md) · [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) · [`docs/ledger/compiler.md`](../ledger/compiler.md)

---

## 1. 版本演进总纲与持续有效的底层原则

### 1.1 四阶段版本路线（对齐 [`ROADMAP.md`](../../ROADMAP.md)）

1. **`v0.2`（✅ 已于 2026-12-10 发布 `v0.2.0` @ `66097ee3`）**：完成全部五类同步存储域（`heap` / `new stack` / `handle` / `arena` / 单线程双模式 `gc`）、`R01`–`R17` 净版规范切流（全入 `ZERO_DEBT_VOLUMES`）以及第一版同步 C99 原生后端与纯 C 运行时 `libjenny_rt v1`（`runtime/c99/`，覆盖 `RT-Vol.1`–`04`），通过 `jrt ↔ C99` 黄金事件流差分、64/32 位原生验证与 ASan/UBSan 门禁。
2. **`v0.3`（🚧 当前主战场 · `Jenny-Std v1`）**：在刚完成前置架构巩固（`Ref-0`～`Ref-4b`）与标准库地基（`Std-Found-1`～`5`）的洁净基座上，双轨并行推进：
   - **编译器轨 `M0.3.1`（详见[协同实施总计划](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**：先起跑已就绪的 [`P-02 v3.2`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)（`FFI-1` → `FFI-2`～`4`、`C02 → R18`）+ [`P-39 v1.2`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)（`P39-1`～`3`），同步**前移并落地元编程三件套**——[`P-30 v2`](../design/specs/proposal/spin_metaprogramming_proposal.md)（`S3-Spin-1`～`4`、建现行 `R19`）、[`P-16 v2`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)（`typeinfo`/`fields_of`/`@meta`）与 [`P-29b`](../design/specs/proposal/user_variadic_type_params_proposal.md)（用户 `<...T>` 参数包），汇合 [`P-18 v3`](../design/specs/proposal/enum_backing_type_and_discriminants_proposal.md)、[`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md) 与 [`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)；
   - **标准库轨 `M0.3.2`**：按“人工交互共创冻结全英文 `.jni` + `frozen_jni` 仅盲写 `.jn` + `std_test` 双后端 64/32 位与 `C5` 硬门禁”分四批（**S0 样板 `mem`/`slice` → S1 `const fn` 批 → S2 容器/文本/`std.json` 试金石 → S3 Layer 3 宿主库**）建设 17 模块生产级 `library/std v1`；
   - **原生优化与实证轨 `M0.3.3`**：在真实标准库负载上兑现静态检查消除（Arena 消检、GC `E-2`/`E-3` 与成对 RC 消除、`P-11 层一` `restrict`、评估 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md) RC 原地复用与 `R03 §3.2` 动态字典传递），并完成首轮同模型跨语言（Jenny vs Rust vs Go）反事实实证与 `clang -O3` 原生基准对标。
3. **`v0.4`（`Jenny-Fiber & Concurrency`）**：在同步语言、C99 后端与第一版标准库全面稳固后，攻克 `C01`（原 `next/02`）OS 多线程与结构化异步纤程（`async fn`/`Fiber`/`fiber.scope`/`shared`/`P-08`/`P-09`/`P-10`/`P-21b`）及 `R13` 并发域退出全闭环——先经 `jrt` `DeterministicSim` 推熟并完成全套语言规范 100% 现行升格，再落地 C99 无栈异步帧、`libjenny_rt v2`（`RT-Vol.5`–`07`）、并发标准库与 TSan 零数据竞争门禁。
4. **`v1.0`（`Jenny-1.0`）**：收口 `std.simd`（`P-11 层二`）、`spindle` / `jenny-lsp` 1.0、规范与 ABI 1.0 稳定冻结、编译器自举 `jennyc`（`Stage1 == Stage2`）与 RLVR 训练飞轮（原列 `v1.0` 的 `@spin`/`P-30`、`P-16`、`P-29b` 元编程三件套已前移至 `v0.3`）。

### 1.2 持续有效的四条底层原则

1. **以实现推规范成熟，规范为唯一真值源**：新规则一律走提案 → 拍板 → 同批落地（规范、四大真值源生成物、编译器、语料同步切换），绝不先斩后奏（[`AGENTS.md`](../../AGENTS.md) 铁律 1–3）。
2. **默认拒绝（Fail-Closed，`P-22`）**：所有放开的特性须具备完整带类型 Core AST 与全函数 `Origin` 溯源，检查器推不出即报 `E0348`；`capability` 类 `skip()` 恒为 **0**（`E34`）。
3. **独立真值审计护栏（`E43`）**：`compiler/src/backend/js/`、`compiler/runtime/jrt.ts`、`compiler/src/backend/lower/` 与 `compiler/src/backend/c99/` 严禁 import `verify/` 检查器结论；`jrt` 作为独立审计预言机与 C99 后端通过黄金事件流（`E50`）互相验真。
4. **实测纪律与职责分离**：只报提交态实测数字，未实测项一律标“目标值（待实测）”；严格区分实施线与独立验收线，单切片准出以独立验收结论为准（[`AGENTS.md`](../../AGENTS.md) 铁律 6、7）。

---

## 2. 已完成基线与量化快照（2026-12-11，`develop` @ `7344033d`）

### 2.1 已验收里程碑总览

| 阶段 / 里程碑 | 核心交付与准出结果 | 状态 | 档案出处 |
| :--- | :--- | :---: | :--- |
| **`M0.2.0`～`M0.2.1`**（`S0`–`S1` + `P-17`） | L0–L2 规范体系、四大单一真值源、表驱动 TS 前端与 `jrt` 审计运行时、Trait/泛型/`dyn`/Effect/`Tapestry.toml`/`@operator`/`const` 与类型集 | ✅ 已验收合入 | [`next_full_implementation_plan_v1.md`](./archive/next_full_implementation_plan_v1.md) |
| **`M0.2.2`**（`S2.0`–`S2.8-Z` + 规范净版切流） | `new stack`、`handle(own)`/`borrow`/`rcheck`、无品牌 `BumpArena`（`P-35`）、单线程双模式 `gc`、`backend/lower/` 共用降级层、`formal/` `E42` 形式化对拍；`R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`；推导引擎重构 `Slice C`（关 `D41`/`D139`）与 `P-40 v1.1` 32 位哈希契约 | ✅ 已验收合入 | [`next_full_implementation_plan_v2.md`](./archive/next_full_implementation_plan_v2.md)、[`2026-12-02_spec_archive_and_clean_rewrite_plan.md`](./archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) |
| **`M0.2.3`（`v0.2.0` 发布）** | 纯 C 运行时 `runtime/c99/` `libjenny_rt v1`（`C99-1a/1b`，`E48`）、物理 ABI 与 32/64 位 `_Static_assert`（`C99-0`，`E49`）、C99 代码生成与多模块 `.h` 防火墙（`C99-2a/2b`）、`C99-P0`/`P1a`/`P1b` 清障、`E50` 双后端黄金事件流差分（`C99-3`）与 GCC 口径 `D436`；**`v0.2.0` 合入 `master`（`66097ee3`）打标签发布** | ✅ 已发布 | [`2026-12-07_m0_2_3_c99_backend_plan.md`](./archive/2026-12-07_m0_2_3_c99_backend_plan.md)、[`2026-12-08_c99_3_remediation_plan.md`](./archive/2026-12-08_c99_3_remediation_plan.md)、[出口核对报告](../tests/2026-12-09_v0_2_exit_check.md) |
| **`v0.3` 前置编译器架构巩固（`Ref-0`～`Ref-4b`）** | `patch_census` 补盲 + Windows `regress` 50/50 齐平、退役全部编译器 `TEMP`（`T20`～`T22` 归零）、整型 CTFE 收敛（`D412`/`D419`）、`solver.ts` 左深链 $O(N)$（`D393`）、`verify/ownership/` 7 模块无环 DAG + `borrow_cfg` 0 全局变量、`backend/c99/` 拆薄（全文件 ≤ 1,600 行、**0 值循环**）、`backend/lower/` 4 巨函数拆至 ≤ 291 行 | ✅ 已验收合入 | [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](./archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) |
| **`std` 前置地基与工具链（Phase 1.0/1.1 + `Std-Found-1`～`5`）** | `P-36`/`P-37`/`P-38` 显式 `mut []T`、`Orch-Std-1`～`4` + `JrtProfiler` + `std_test.ts`；`Std-Found-1`（`R-Std-1`～`7` 与 `__jn_mem_*` 收紧）、`Std-Found-2a`（泛型/不变式 9 项清障）、`Std-Found-2b`（`P-42 v1.1` 76 处硬件算术内建 + C99 `__builtin_*`）、`Std-Found-3`（`C6` C99 64/32 位 + `C5` 硬预算 + `R-Std-7` 零 CJK）、`Std-Found-4`（编排器 `frozen_jni` 仅盲写 `.jn`）、`Std-Found-5`（`jenny-coding` Skill 刷新） | ✅ 已验收合入 | [`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md)、[`2026-11-28_orchestrator_std_extension_plan.md`](./archive/2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) |

### 2.2 量化基线（2026-12-11 提交态实测）

| 验证维度 | 命令 | 实测值 |
| :--- | :--- | :--- |
| **文法真值源（`E1`）** | `node compiler/src/jenny.ts grammar-check` | 四方一致，注册表 `covers` 校验通过，零漂移 |
| **诊断真值源（`E2`）** | `node compiler/src/jenny.ts diag-check` | **144** 诊断码 / **28** 别名 / **27** panic 名，零漂移 |
| **属性真值源（`E3`）** | `node compiler/src/jenny.ts attr-check` | **11** 属性，零漂移 |
| **内建真值源（`E26`）** | `node compiler/src/jenny.ts builtin-check` | `library/builtin/*.jni` **57** 类 / **3** 错误 / **50** 常量 / **658** 方法，零漂移 |
| **全量回归门禁** | `node compiler/tools/regress.ts` | **50 项（`E1`–`E50`）**（含 `E42` 形式化零滞后、`E48` C 运行时、`E49` 32/64 位布局、`E50` 双后端黄金差分；Windows 本机 50/50 齐平，运行时按 CPU 与可用内存自适应并发） |
| **台账与架构卫生** | [`docs/ledger/compiler.md`](../ledger/compiler.md) | 开放 **🔴 Major = `0`**；编译器源码 **`TEMP = 0`**（仅工具侧 `tools/std_test/c99_gate.ts` 记有 `T23`/`T24`）；`compiler/src/` 运行期值循环仅 **1** 处（`call_sig <-> synth`） |

---

## 3. 工程纪律、编排协作与规范升格硬判据

1. **单切片闭环与反例运行级验证**：每个语言特性切片须在同单内打通静态检查器、`jrt` 审计运行时、C99 后端（适用范围）与正反例语料；安全拒绝规则须至少抽检代表性反例绕过检查器送入 `jrt`/C99 确认触发真实运行期违例。
2. **结构设计卡、补丁红线与单一真值源**：跨阶段接口与复杂状态机须先过第 0 步设计卡评审；严防连环补丁（同类问题连续两轮复发必须转结构方案）；临时措施须挂 `// TEMP(Txx)` 并登记退役计划（[`implementation_sop.md`](../rules/implementation_sop.md) §4.1）。
3. **多 Agent 异构编排与分支权限**：常规中大型切片经 [`tools/orchestrator.ts`](../../tools/orchestrator.ts)（[权威设计](../design/tools/agent_orchestrator_design.md)）在隔离 `orch/<任务 ID>` worktree 中执行异构实施与独立验收；独立验收通过后编排器可在主工作区干净时合入本地 `develop` 并更新 `plan.md`，**`develop` / `master` 推送与 `master` 合并一律由用户执行**（[`AGENTS.md`](../../AGENTS.md) 铁律 10）。
4. **候选卷升格现行五条硬判据**（适用于 `C02 → R18`、`C01 → R19` 等）：① 卷内未决项（🔬 / 待裁定）清零且完成跨卷一致性核查；② 归属该卷的全部非退役诊断码在 `spec_corpus` 均为 `run` 通过且安全反例完成绕检验证；③ 归属 `35_k0_axiom_examples.md` 的公理用例全转 `run` 通过；④ 正文 `✅`/`❌` 示例过 `spec_audit` 零意外诊断并纳入 `ZERO_DEBT_VOLUMES`；⑤ 独立验收线落盘只读复验与留出探针报告。

---

## 4. `v0.3` 现行实施主战场（`M0.3.1` + `M0.3.2` + `M0.3.3`）

`v0.3` 全面按已拍板的 **[`v0.3` 标准库与前置语言底座（含元编程）协同实施总计划](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)** 分 **Wave 0/1 → Wave 2A → Wave 2B → Wave 3 → Wave 4** 协同推进，编译器轨与标准库轨文件物理隔离、零合入冲突：

### 4.1 轨道 A：`M0.3.1` 语言底座、元编程三件套与 `C02 → R18` C FFI 闭环

| 工作包 | 权威计划 / 提案 | 核心交付范围（`check` + `jrt` + `C99`） | 当前状态 |
| :--- | :--- | :--- | :---: |
| **`P-02 v3.2` + `P-39 v1.2`（6 切片）** | [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](./2026-12-06_p02_p39_m0_3_1_landing_plan.md) | **Wave 1 首个起跑**：`FFI-1`（`RawPtr`/`RawMutPtr`、`Phantom<T>`、`@unsafe_api`、`FfiSafe`、关 `D385`）→ `P39-1`（`InlineBuf<T, const N>` + 顺收 `D394`/`D395`）；**Wave 2B**：`P39-2` 协同 `P-23b`；**Wave 3**：`FFI-2`～`4`（`std.ffi`、`@repr(C)`、同步 OS PAL 销项 `BG7`、**`C02 → R18` 升格**） | ✅ 已拍板，立即起跑 `FFI-1`（后复评 `Ref-5`） |
| **`P-30 v2`（`@spin` 与 `const fn`，4 切片）** | [`spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md) | **Wave 1**：轻量基线校准后错峰推进 `S3-Spin-1`（平台 `@spin if`）→ `S3-Spin-2`（泛型 `T is <10谓词>` + `pred_mask`）→ `S3-Spin-3`（`const fn`/`const {}`，解锁批次 S1）；**Wave 2B**：`S3-Spin-4`（`@spin fn<T>` + `@spin for $k` + `.spun/`，建现行 **`R19`**） | ✅ 已拍板，Wave 0 轻量校准后开工 |
| **`P-18 v3`（系统枚举增强）** | [`enum_backing_type_and_discriminants_proposal.md`](../design/specs/proposal/enum_backing_type_and_discriminants_proposal.md) | 无载荷 `enum : IntType` 底层定宽整数绑定、显式判别值 `= ConstExpr` 与 `.as<Int>()` / `.try_as<Enum>()` | ✅ 已拍板，Wave 1 随时单切片插队 |
| **`P-23b`（借用迭代原位展开）** | [`iter_fn_yield_inlining_and_opening_proposal.md`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md) | 开放 `iter fn` / `yield` 借用迭代原位展开，并与 `P39-2` `into_iterate(own self)` 协同落地 | 🟡 Wave 0/1 补推演裁 `Q1`～`Q4`，进 Wave 2B |
| **`P-06 v2`（字符串与流式格式化）** | [`string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) | $2\times 2$ 正交字面量（`"..."`/`` `...` ``/`f"..."`/`` f`...` `` + `{expr}`）、`FmtWrite`、`Display`/`pub`-only `Debug`（兼容 `@meta("debug_skip")`）与零拷贝 `StringBuf` | ⏳ Wave 0/1 独立评审拍板，进 Wave 2B |
| **`P-16 v2` + `P-29b`（结构自省与用户变参包）** | [`P-16`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) · [`P-29b`](../design/specs/proposal/user_variadic_type_params_proposal.md) | 基于 `P-30 v2` 落地 `typeinfo<T>()`/`fields_of`/`@meta`（接 `std.json` 试金石）与用户 `<...T>` 参数包 / `Tuple` Trait 归纳 | 🟡 Wave 0/1 重写/扩写并评审拍板，进 Wave 2B |

### 4.2 轨道 B：`M0.3.2` 官方标准库 `library/std v1`（四批 17 模块协同建设）

详见[协同实施总计划](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) §5 与[接口总清单 `v5`](./2026-12-01_std_modules_and_interfaces_plan.md)（全员执行人工冻结全英文 `.jni` + `frozen_jni` 仅盲写 `.jn` + 双后端 64/32 位 + `C5` 硬门禁）：

1. **批次 S0（样板间，立即可启动）**：**`std.mem` + `std.slice`**（零元编程依赖，验证 `frozen_jni` 与本机 Windows 真 32 位 `--c99-bits32 on` 全流程）；
2. **批次 S1（`S3-Spin-3` `const fn` 到位后）**：带完整 `const fn` 契约一次冻结 **`std.cmp`、泛型 `std.math`、`std.hash`、`std.rand`、`std.time`（纯值 `Duration` + 编译期 `invariant`）、`std.codec`**，产出首批 `Production` 洁净金集；
3. **批次 S2（Wave 2B 底座到位后）**：**S2a** `std.collections`（7 容器 + `ArrayVec`/`SmallVec` + 万步差分 Fuzz）→ **S2b** `std.fmt`/`std.str`/`std.path` → **S2c** **`std.json`**（极简反射驱动，作为 `P-16 v2` 端到端试金石）；
4. **批次 S3（`FFI-4` + `BG7` 同步 PAL 到位后）**：拔除全部 Stage 1 假桩，交付 **`std.io`/`fs`/`net`/`env`/`process`/`time`（`Instant`/`SystemTime`）**。

### 4.3 阶段收口：`M0.3.3` 原生静态优化、动态字典与首轮实证评测

1. **原生静态检查消除与运行时优化（G2 回收）**：
   - 落地 Arena 静态消检、GC `KA`/`KB`/`E-2`/`E-3` 守卫消除与成对 `retain`/`release` 消除、`P-11 层一` `restrict` 导出；须满足“消除前后黄金事件流与可观测语义 100% 等价”；
   - 推进 `R03 §3.2` 动态字典传递（解开 `D432` 无界多态递归深度上限）；
   - 评审 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)（Koka 启发 RC 原地复用与 C99 运行时优化），按实测收益决定纳入 `M0.3.3` 或后续批次。
2. **工具链与实证评测（对接 [`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md)）**：
   - 评审并分阶段落地 [`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)（`jenny query` / 增量 `.jnsum`）与 `spindle` 多包支撑；
   - 在真实 `library/std v1` 负载上完成首轮同模型跨语言（Jenny vs Rust vs Go）反事实实证、`clang -O3` vs `rustc -O3` 原生对标，以及 `JrtProfiler` `T1`/`T2` 与 C99 原生耗时的 Spearman 秩相关校准（未测指标均为目标值，待实测）。

---

## 5. `v0.4` / `v1.0` 衔接纲要与原 `vNext` 域成熟化未决事项承接

### 5.1 `v0.4` 与 `v1.0` 里程碑纲要

| 版本 | 核心里程碑与内容 | 规范升格与验真门禁 | 详细路线图 |
| :--- | :--- | :--- | :---: |
| **`v0.4`**<br>`Jenny-Fiber & Concurrency` | 1. **并发规范与 `jrt` 确定性模拟闭环（`M0.4.1`，原 `S3.1`–`S3.5`）**：放开 `async fn`/`.await`、地址恒定异步帧与跨挂起点借用、冷 `Fiber`/`FrameBorrows`/`async mut` 取消展开、`fiber.scope` 结构化并发与三类投递分流（`E0704`）、`shared`（`mutex`/`rwlock`/`atomic`）与锁中毒/等待图死锁检出、`P-08` 无锁原子指针、`P-09` 超时取消、[`P-21b`](../design/specs/proposal/brandless_arena_cross_thread_send_proposal.md) 无品牌 `BumpArena` 跨线程移交、`FiberLocal`/`ThreadLocal` 与域结束第 1–7 步全闭环；<br>2. **C99 并发后端与 `libjenny_rt v2`（`M0.4.2`）**：C99 无栈异步帧降级、`RT-Vol.5`–`07`（工作窃取 `WorkPool`、时间轮、等待图、双字 CAS、跨平台异步 I/O 反应器 `io_uring`/`kqueue`/`IOCP`）；<br>3. **并发/异步标准库（`M0.4.3`）**：`std.sync`/`std.fiber`/`Channel`、异步 `fs`/`net`/`io` 与 `P-10` `std.fiber.parallel`。 | • **`C01` 升格现行 `R20`、`R13` 完成并发全集收口（全套语言规范 100% 现行）**；<br>• 35 号公理 74/74 与 `A13-R` 13/13 全 `run` 通过；<br>• `DeterministicSim` 多交错枚举 + 多核原生 **TSan 零报错**（目标值，待实测）。 | [`roadmap_v0.4.md`](../roadmap/roadmap_v0.4.md) |
| **`v1.0`**<br>`Jenny-1.0` | `std.simd`（`P-11 层二`）、`spindle` / `jenny-lsp` 1.0、规范与 ABI 1.0 冻结、编译器自举 `jennyc`（`Stage1 == Stage2`）与 RLVR 训练飞轮 / 对外发布同步（元编程三件套已前移至 `v0.3`）。 | 全卷安全终审、`jennyc` 自举等价验真、`public/` 对外同步。 | [`roadmap_v1.0.md`](../roadmap/roadmap_v1.0.md) |

### 5.2 承接原 [`vnext_domain_maturation_plan.md`](./archive/vnext_domain_maturation_plan.md) 的剩余远期事项

原 2026-10-25《vNext 存储域成熟化计划》中的同步域（`new stack`/`handle`/`arena` 及单线程 `gc` 主体）已全部闭环验收并完成 `R01`–`R17` 净版切流，阶段 4 FFI 亦已由 `P-02 v3.2` + `M0.3.1` 接管。该计划余留的 **4 项中长期未决事项**由本节正式承接追踪，不再单维护旧文档：

| 事项 | 来源位置 | 归属阶段 | 闭环标准与约束 |
| :--- | :--- | :---: | :--- |
| **1. `C01` 并发域成熟化与升格** | 原阶段 3（`3B`/`3C`/`3D` 并发余项） | **`v0.4` `M0.4.1`** | 清零 [`C01`](../design/specs/candidate/01_concurrency_and_fiber.md) 全部待决语义项，补齐 `Send`/`Sync`、`shared`、`Fiber`、`ErrorTrace` 并发回传与 `A13-R` 全 13 项拆除故障验证，满足 §3 第 4 条五条硬判据后正式升格现行 |
| **2. GC 默认回收策略与多域 L2 实测档** | 原 §5 实测档 | **`v0.3` `M0.3.3` ～ `v0.4`** | 基于 C99 原生后端与真实基准/标准库负载，实测对比多种 GC 回收策略（`cyclic` mark-sweep、`rc_only`、`P-43` RC 复用等）以及对象头/守卫/Arena 消检与碎片率数据，用实测回填 L2 并裁定最终默认策略（严禁先验断言） |
| **3. 跨卷收口、项目级域策略与选域指南** | 原阶段 5 | **`v0.4` 收尾 ～ `v1.0`** | ① 全卷核验跨域持有/组合矩阵零未决，统一审计各域失效表现（`handle` 空值、`gc(weak)` 升级失败、`arena` 访问故障）；② 按需立项 `Tapestry.toml` 项目级域策略提案（扩展 `gc_policy` 范式至更广域约束）；③ 基于实测经验修订非规范的[《对象内存域选型与最佳实践指南》](../design/memory/memory_domains_best_practices.md) |
| **4. 结构体存切片与 `E0215` 重审 + 局部标注负担观察** | 原 §6 长期规划 | **`v1.0+` 远期** | 待现行规范与各存储域全面成熟、真实基准与标准库数据齐备后再专项评估是否放宽结构体存切片限制及局部类型标注负担 |

---

## 6. 现行活跃计划与归档索引

| 类别 | 文档 | 职责 |
| :--- | :--- | :--- |
| **实时待办总表** | [`docs/plan/todo.md`](./todo.md) | 当前主线、并行线与非阻塞清债池实时勾选索引 |
| **`v0.3` 协同总计划** | [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](./2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) | `v0.3` 标准库（17 模块 S0～S3）与前置语言底座（含元编程 `P-30`/`P-16 v2`/`P-29b`）协同调度与热点防撞总图 |
| **`M0.3.1` FFI/容器子计划** | [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](./2026-12-06_p02_p39_m0_3_1_landing_plan.md) | `P-02 v3.2`（`FFI-1`～`4`）+ `P-39 v1.2`（`P39-1`～`2`）六切片落地细粒度规格 |
| **`std` 接口总清单** | [`2026-12-01_std_modules_and_interfaces_plan.md`](./2026-12-01_std_modules_and_interfaces_plan.md) | `library/std/` 全 17 模块拆分与四批正式版接口规划清单（`v5`） |
| **AI 训练与实证总纲** | [`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md) | 上下文/语料工厂 → SFT/DPO → RLVR 三阶段训练总纲与五大实证指标 |
| **持续维护台账** | [`docs/ledger/compiler.md`](../ledger/compiler.md) · [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) · [`ai_friction.md`](../ledger/ai_friction.md) | 编译器缺陷/临时措施、规范缺口与 AI 编码摩擦单一真值台账 |
| **历史计划归档** | [`docs/plan/archive/`](./archive/) | 全部已验收 / 已取代的历史计划、设计卡、决策单与 `v1`/`v2` 总计划原件 |
