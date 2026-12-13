# FVM-1 验收留出探针（`T-20261212-fvm-1-frontend-attrs-guards-d466`）

验收线 `claude-acceptance` 于 2026-12-13 编写；报告见 [`../2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md`](../2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)。

运行：`bash docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/run_probes.sh <仓库根> [基线根] [文件...]`（不带文件时跑本目录全部单文件探针；包探针需显式传 `e01_pkg_cross_module/case.jn` 等）。

| 组 | 内容 |
| :-- | :-- |
| `a*` | `D466`（Q1=B）：非块语句同行无 `;` 报 `E0105`、块结尾语句免 `;`、内层块 / 闭包体 / 语句级属性 / 跨行表达式 |
| `b*` | 循环头 `invariant` / `decreases` 与函数 `decreases` 解析、`decreases` 作普通标识符、换行吸收、子句顺序（`b06`/`b07` 为返工项 R2） |
| `c*` | `invariant` 定型 `bool`、`decreases` 定型整型（`E0345`）、作用域 |
| `d*` | `E0801` 纯度：本地 / 传递效果 / 闭包 / 函数值 / `old`·`result` / trait 默认方法 / 泛型结构体 / 枚举 / 内建写方法 / 关联函数；`d14`（泛型约束 trait 方法）、`d18`（`dyn` 方法）为返工项 R1 |
| `e01`/`e02` | 五维：成员导入、模块限定、跨包依赖（无 `.jni` / 配对 `.jni`）的纯度检查；跨模块用户类型的 `mut self` 方法漏报（返工项 R1） |
| `f*`/`g*` | `@verify` / `@trusted` 参数、位置、`.jni` 禁写、配对 `E0114` 归一化、私有函数直接标注 |
| `h01` | 擦除等价（`jrt` 与 C99 `--fn check_all` 均通过，与剥离规约版本结果一致） |
| `i01` | `D471`（基线既有、范围外）：条件位加圆括号的构造表达式仍报 `E0105` |

## 实测结果（验收提交 `187630ae`；基线 merge-base `54cb428a`）

```
a01_val_val_same_line.jn | new: E0105×1  | base: ∅
a02_assign_return_same_line.jn | new: E0105×1  | base: ∅
a03_call_call_same_line.jn | new: E0105×1  | base: ∅
a04_tail_after_stmt.jn | new: E0105×1  | base: E0336×1 
a05_val_if_expr_then_stmt.jn | new: E0105×1  | base: ∅
a06_closure_arg_multiline_then_stmt.jn | new: E0105×1  | base: E0316×1 
a07_block_stmts_ok.jn | new: ∅ | base: ∅
a08_inner_blocks.jn | new: E0105×3  | base: E0316×1 
a09_annotated_stmt.jn | new: E0105×1  | base: E0112×1 
a10_break_continue_same_line.jn | new: E0105×2  | base: ∅
a11_explicit_semis_ok.jn | new: ∅ | base: ∅
a12_multiline_expr_then_stmt.jn | new: E0105×1  | base: ∅
a13_drop_raise_same_line.jn | new: E0105×1  | base: E0221×2 
b01_decreases_ident_uses.jn | new: ∅ | base: ∅
b02_loop_clauses_same_line.jn | new: ∅ | base: E0105×5 
b03_loop_clauses_multiline_brace_own_line.jn | new: ∅ | base: E0105×17 
b04_dup_decreases_loop.jn | new: E0105×1  | base: E0105×3 
b05_empty_decreases.jn | new: E0105×1  | base: E0105×4 
b06_decreases_before_invariant.jn | new: ∅ | base: E0105×3 
b07_fn_decreases_before_requires.jn | new: ∅ | base: E0105×5 
b08_fn_decreases_ok.jn | new: ∅ | base: E0105×6 
b09_if_brace_own_line.jn | new: E0105×4  | base: E0105×4 
b10_while_struct_lit_in_invariant.jn | new: E0105×4  | base: E0105×5 
b11_while_field_pattern_then_invariant.jn | new: ∅ | base: E0105×2 
b12_if_field_pattern_newline_brace.jn | new: E0105×4  | base: E0105×2 
b13_spin_for_clauses.jn | new: ∅ | base: E0105×5 
c01_invariant_non_bool.jn | new: E0345×1  | base: E0105×3 
c02_decreases_types.jn | new: E0345×3  | base: E0105×7 
c03_decreases_int_kinds_ok.jn | new: ∅ | base: E0105×7 
c04_fn_decreases_non_int.jn | new: E0345×1  | base: E0105×4 
c05_invariant_body_local_unresolved.jn | new: E0347×1  | base: E0105×3 
c06_decreases_int_ok_signed_unsigned.jn | new: ∅ | base: E0105×6 
d01_mut_param_call.jn | new: E0801×2  | base: E0105×3 
d02_mut_self_method.jn | new: E0801×1  | base: E0105×3 
d03_transitive_io.jn | new: E0204×1 E0801×1  | base: E0105×3 
d04_closure_writes_capture.jn | new: E0801×1  | base: E0105×5 
d05_fnvalue_indirect.jn | new: E0801×1  | base: E0105×3 
d06_old_result_in_loop.jn | new: E0801×2  | base: E0105×7 
d07_pure_calls_ok.jn | new: ∅ | base: E0105×3 
d11_same_name_method_vs_fn.jn | new: E0801×1  | base: E0105×5 
d12_operator_mut.jn | new: ∅ | base: E0105×3 
d13_assert_panic_call.jn | new: ∅ | base: E0105×3 
d14_generic_bound_mut_self.jn | new: ∅ | base: E0105×3 
d15_trait_default_mut_self.jn | new: E0801×1  | base: E0105×3 
d16_generic_struct_method.jn | new: E0801×1  | base: E0105×3 
d17_enum_method_mut_self.jn | new: E0801×1  | base: E0105×3 
d18_dyn_mut_self.jn | new: ∅ | base: E0105×3 
d19_builtin_mut_method.jn | new: E0801×1  | base: E0105×3 
d20_assoc_fn_mut_param.jn | new: E0801×2  | base: E0105×3 
f01_verify_levels_ok.jn | new: ∅ | base: E0112×5 
f02_verify_bad_args.jn | new: E0112×5  | base: E0112×6 
f03_verify_bad_positions.jn | new: E0112×4  | base: E0112×4 
f04_verify_on_methods.jn | new: ∅ | base: E0112×2 
f05_trusted_ok.jn | new: ∅ | base: E0112×7 
f06_trusted_bad.jn | new: E0112×6  | base: E0112×8 
f07_decreases_const_fn_trait.jn | new: E0105×2 E0109×1  | base: E0105×7 E0109×1 
h01_erasure_run.jn | new: ∅ | base: E0105×18 E0112×1 
i01_d471_paren_construct_in_cond.jn | new: E0105×13  | base: E0105×13 
e01_pkg_cross_module/case.jn | new: E0801×4  | base: E0105×15 
e02_pkg_paired_blueprint/case.jn | new: E0801×4  | base: E0105×15 
g01_pair_verify_mismatch/case.jn | new: E0114×2  | base: E0112×4 
g02_pair_verify_ok/case.jn | new: ∅ | base: E0105×5 E0112×6 
g03_jni_decreases_trusted/case.jn | new: E0105×1 E0112×1  | base: E0105×1 E0112×1 
g04_pair_jn_adds_verify/case.jn | new: E0114×2  | base: E0112×2 
```

## 复核轮补充（验收对象 `1d12944f` / 待验 `fd094b0f`；基线 merge-base `feb56355`）

首轮全部探针在复核提交上重放：`b06`/`b07` 现报 `E0105`，`d14`/`d18` 现报 `E0801`，`e01`/`e02` 现报 `E0801×5`，其余结果与首轮完全一致。新增 `r*` 探针：

```
r01_generic_readonly_impl_io.jn | new: E0204×1 E0506×1  | base: E0105×3 
r02_dyn_readonly_impl_io.jn | new: E0204×1 E0506×1  | base: E0105×3 
r03_concrete_trait_impl_io.jn | new: E0204×1 E0506×1 E0801×1  | base: E0105×3 
r04_trait_default_readonly_io.jn | new: E0204×1 E0801×1  | base: E0105×3 
r05_user_operator_io.jn | new: E0204×1  | base: E0105×3 
r06_fn_field_indirect.jn | new: E0801×1  | base: E0105×3 
r07_pure_misc_ok.jn | new: ∅ | base: E0105×7 
r08_clause_order_more.jn | new: E0105×2  | base: E0105×7 
r09_clause_order_ok.jn | new: ∅ | base: E0105×7 
r01_generic_readonly_impl_io_pkg/case.jn | new: ∅ | base: E0105×3 
r02_dyn_readonly_impl_io_pkg/case.jn | new: ∅ | base: E0105×3 
r05_user_operator_io_pkg/case.jn | new: ∅ | base: E0105×3 
```

## 复核轮 2 补充（验收对象 `3438d478` / 待验 `625e46fd`；基线 merge-base `feb56355`）

前两轮全部探针重放：只有 `r05_user_operator_io.jn`（改报 `E0204+E0801`）和 `r01_*_pkg`、`r02_*_pkg`、`r05_*_pkg`（各改报 `E0801×1`）有变化，都符合 Q2 修复的预期；其余结果不变。新增 `s*` 探针（基线不认识循环子句，所以基线列都是 `E0105`）：

```
s01_pure_ops_sweep_ok.jn | new: ∅ | base: E0105×16 
s02_user_ops_pure_ok.jn | new: ∅ | base: E0105×6 
s03_user_index_io.jn | new: E0204×1 E0801×1  | base: E0105×3 
s04_user_neg_io.jn | new: E0204×1 E0801×1  | base: E0105×3 
s05_builtin_trait_eq_impl_io_pkg/case.jn | new: ∅ | base: E0105×3 
s06_user_cmp_io_pkg/case.jn | new: E0801×1  | base: E0105×3 
s07_generic_typeset_ops_ok.jn | new: ∅ | base: E0105×10 
r01_generic_readonly_impl_io_pkg/case.jn | new: E0801×1  | base: E0105×3 
r02_dyn_readonly_impl_io_pkg/case.jn | new: E0801×1  | base: E0105×3 
r05_user_operator_io_pkg/case.jn | new: E0801×1  | base: E0105×3 
r05_user_operator_io.jn | new: E0204×1 E0801×1  | base: E0105×3 
```

`s05` 零诊断属于基线既有缺陷 `D473`（`E0506` 没有覆盖内建 trait 的实现）。基线对照版去掉了循环子句，两侧都零诊断。详见[复核 2 报告](../2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md) §5。
