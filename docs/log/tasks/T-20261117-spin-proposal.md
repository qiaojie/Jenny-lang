# 任务日志：`T-20261117-spin-proposal`（起草 P-30 `@spin` 编译期元编程完整提案）

- **任务 ID**：`T-20261117-spin-proposal`
- **执行 Agent**：`antigravity`
- **日期**：2026-11-17
- **关联交接单**：[`docs/handoff/T-20261117-spin-proposal.md`](../../handoff/T-20261117-spin-proposal.md)
- **关联提案**：[`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（`P-30`）
- **状态**：自检通过，待独立评审

---

## 1. 背景与分支基线说明

- 交接单 [`docs/handoff/T-20261117-spin-proposal.md`](../../handoff/T-20261117-spin-proposal.md) 与前置提案 [`P-29`](../../design/specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md)、台账 `D166` 均位于 `S2.2` 分支（起点提交 `dbc96d60`；`develop` 分支尚在 `S2.2` 合流前的 `a52c8e19`，不含本交接单与 `P-29`）。因此按与 `P-27`（`0c919c58`）、`P-29`（`745fef33`）一致的口径，基于 `S2.2` 最新起点提交开展工作，并同步建立 `P30` 分支指针指向最新提交。

## 2. 执行步骤与实测发现

1. **规范与编译器源码全链路核查**：
   - 核查 [`next/00_syntax_and_control_flow.md` §3.6、附录 A.7](../../design/specs/next/00_syntax_and_control_flow.md)、[`next/01_traits_and_generics.md` §2.2、§3.1–§3.5、§4.1、§4.2](../../design/specs/next/01_traits_and_generics.md)、[`P-07`](../../design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md)、[`P-16`](../../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)、[`P-17`](../../design/specs/proposal/const_and_executable_builtin_jni_proposal.md)、[`P-29`](../../design/specs/proposal/variadic_type_params_and_tuple_declaration_proposal.md) 及台账 `D166`。
   - 核查 [`compiler/src/syntax/spin_meta/index.ts`](../../../compiler/src/syntax/spin_meta/index.ts)、[`compiler/src/resolve/resolver.ts`](../../../compiler/src/resolve/resolver.ts)、[`compiler/src/verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts)、[`compiler/src/verify/ty_coverage.ts`](../../../compiler/src/verify/ty_coverage.ts)、[`compiler/src/verify/borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts)、[`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts)。
2. **编写并实测 17 个现状探针（[`docs/tests/2026-11-17_p30_spin_probes/`](../../tests/2026-11-17_p30_spin_probes/README.md)）**：
   - 实测发现除台账 `D166` 已登记的 `E0348` / `E0347` / `E0344` 断链外，还有三项关键现存缺陷：
     1. **非块尾语句位置 `@spin if` 触发 `TyCoverageError` 编译器内部错误（ICE）**（探针 `p02b_spin_if_stmt_ice.jn`、`p15_spin_if_ownership_sigma_neg.jn`）；
     2. **`resolver.ts` 的 `walkTop` 漏处理 `SpinFnDecl`**，导致 `@spin fn` 的形参未进入函数体作用域，函数体内引用任何形参均报 `E0347_UNDECLARED_NAME`（探针 `p09`～`p14`、`p16`）；
     3. **`core_decl` 与 `spin_meta` 分发 `pub @spin fn` 时静默丢弃 `pub`/`pkg` 可见性修饰**（探针 `p14a_pub_spin_fn_syntax.jn`）。
3. **完成 `P-30` 提案起草与索引更新**：
   - 起草 [`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../../design/specs/proposal/spin_metaprogramming_proposal.md)，八节齐全，逐题回答交接单全部 10 个问题，给出 `@spin if T is <IntrinsicPredicate>` 的定义处双分支检查（Dual-Branch Sema）+ 10 项闭合内建谓词环境精化推演，证明其与 `next/01` 定义处检查及 `JnTypeDict` 字典传递模式的严格兼容性，并在 §8 汇总 5 项待裁定项。
   - 更新 [`docs/design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md`](../../design/specs/proposal/compile_time_spin_and_syntax_tail_proposal.md)（`P-07`）卷首说明“§2.1、§2.2 由 `P-30` 接续”，并在 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) 与 [`docs/design/specs/README.md`](../../design/specs/README.md) 登记 `P-30`（状态“待评审”）。
4. **链接与门禁自检**：
   - 运行 `node docs/tests/2026-11-17_p30_spin_probes/run_all.ts`，生成 [`results_current.txt`](../../tests/2026-11-17_p30_spin_probes/results_current.txt)；
   - 运行 `node compiler/tools/docs_links.ts`，找不到目标数保持基线 `110`（零新增断链）。
