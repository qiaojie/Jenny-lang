# ⚠️ 已归档：Jenny `v0.2` 及前置排雷已合入提案（冻结，禁止修改）

> **归档时间**：2026-12-11（任务 `T-20261211-proposal-archive-and-schedule`）
> **归档基准**：`develop` @ `ee59af92`（`v0.2.0` 已合入 `master` `66097ee3` 发布；`Ref-0`～`Ref-4b` 与 `Std-Found-1`～`5` 均已独立验收合入）
> **归档原因**：以下 10 份提案的已拍板语言规范、运行时或架构条款已全部验收合入现行规范卷（`R01`–`R17`、`RT-Vol.1`–`04`）与编译器代码；其中仍有后续增量未实施的 3 份（`P-21`、`P-23`、`P-29`）已拆出干净的独立活跃后续案（`P-21b`、`P-23b`、`P-29b`），另 2 份（`P-12`、`P-36`）的后续阶段已由现行权威设计/计划文档承接。
> **现行规范与活跃提案**：以[规范总索引](../../specs/README.md)与[活跃提案总索引](../../specs/proposal/README.md)为准，**本目录永久只读，不随现行规范更新**（[`archive_sop.md`](../../../rules/archive_sop.md) §6）。

## 归档提案清单（共 10 份）

| 编号 | 归档原件 | 归档时状态与验收依据 | 后续增量去向 |
| :-: | :--- | :--- | :--- |
| **`P-01`** | [`target_abi_and_32_64_layout_proposal.md`](./target_abi_and_32_64_layout_proposal.md) | 全文（含 §4 `v2.2` 与 `D425`）已合入 `R02`/`R04`/`R08` 并随 `M0.2.3` `C99-3` 独立验收 | 全部完结，无尾项 |
| **`P-04`** | [`gc_acyclic_compile_option_proposal.md`](./gc_acyclic_compile_option_proposal.md) | 全部 3 步（`S2.4`/`S2.7`/`M0.2.3` 发布版物理裁剪）已合入 `R13`/`RT-Vol.4` 并独立验收 | 全部完结，无尾项 |
| **`P-12`** | [`runtime_library_architecture_proposal.md`](./runtime_library_architecture_proposal.md) | `P12-Q1=A` 拍板冻结的 `libjenny_rt v1`（`L0+L1`、`RT-Vol.1`–`04`、`G-59`）已随 `M0.2.3` 全量验收 | `L3-sync` 归 [`P-02 v3.2`](../../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) 与 `RT-Vol.7`；`L2`/`L3-async` 归 `RT-Vol.5`–`07`（`v0.4` 另审） |
| **`P-21`** | [`arena_cross_thread_transfer_and_global_table_proposal.md`](./arena_cross_thread_transfer_and_global_table_proposal.md) | 甲已并入 `P-07`；乙（全局分段 `JnArenaTable`）已随 `S2.3`/`M0.2.3` 验收合入 `R11`/`RT-Vol.3` | 丙（去品牌后的无品牌 `BumpArena` 跨线程 `Send`）拆出至 [`P-21b`](../../specs/proposal/brandless_arena_cross_thread_send_proposal.md)（`v0.4`） |
| **`P-23`** | [`builtin_iteration_declaration_proposal.md`](./builtin_iteration_declaration_proposal.md) | 第 1～2 步（内建 `iter fn`、`for` 三路径与 11 条内建迭代）已合入 `R01`/`R08`/`R09`/`R14`/`R17` 并验收 | 第 3～5 步（`iter fn`/`yield` 原位展开与开放范围）拆出至 [`P-23b`](../../specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（`v0.3` `M0.3.1`） |
| **`P-29`** | [`variadic_type_params_and_tuple_declaration_proposal.md`](./variadic_type_params_and_tuple_declaration_proposal.md) | 第 1 步（`@builtin` `Tuple<...T>`、`.pN`、元组模式、`E0116`/`E0117`、`T12` 转正）已全量验收合入 | 第 2 步（用户代码开放 `<...T>` 参数包）拆出至 [`P-29b`](../../specs/proposal/user_variadic_type_params_proposal.md)（`v1.0` 随 `P-30`） |
| **`P-36`** | [`stdlib_architecture_and_rust_parity_proposal.md`](./stdlib_architecture_and_rust_parity_proposal.md) | 四层架构、6 条映射总则、方案 C 点调用、`WHITE_BOX` 收紧与 `Std-Prep-Frontend` 已验收合入 | 标准库建设归 [`std_foundation_remediation_plan.md`](../../../plan/2026-12-08_std_foundation_remediation_plan.md) 与 [`std_modules_and_interfaces_plan.md`](../../../plan/2026-12-01_std_modules_and_interfaces_plan.md) `v4`；`jenny query` 归 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md) |
| **`P-38`** | [`explicit_mut_slice_proposal.md`](./explicit_mut_slice_proposal.md) | `P38-1`（规范+检查器）与 `P38-2`（`jrt`+Lean `E42`）均已独立验收，C99 同步完备 | 全部完结，无尾项 |
| **`P-40`** | [`u32_hash_contract_proposal.md`](./u32_hash_contract_proposal.md) | `Hash.hash(self) -> u32` 全平台 32 位雪崩契约（关 `D143`）已独立验收并合入 `v0.2.0` | 全部完结，无尾项 |
| **`P-42`** | [`scalar_hardware_arithmetic_intrinsics_proposal.md`](./scalar_hardware_arithmetic_intrinsics_proposal.md) | `Std-Found-2b` 4 组 76 处硬件算术原语 + C99 `__builtin_*` 已独立验收合入 `R02`/`R03`/`R17` | 全部完结，无尾项 |

## 使用纪律

1. **永久只读**：本目录一旦入库，任何提交不得修改、删除、移出或追加文件（[`archive_sop.md`](../../../rules/archive_sop.md) §6）。
2. **只作历史查证**：判断现行语言规则与运行期契约一律以 `docs/design/specs/reference/` 与 `docs/design/specs/runtime/` 为准，不以本目录提案原件为准。
