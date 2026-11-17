# P-30（`@spin` 编译期元编程提案）现状实测探针集

本目录存放 [`spin_metaprogramming_proposal.md`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（`P-30`）的正反例探针、运行脚本与实测原始输出。

## 1. 运行方式

在仓库根目录执行：

```bash
node docs/tests/2026-11-17_p30_spin_probes/run_all.ts
```

运行后控制台输出将同步写入 [`results_current.txt`](./results_current.txt)。

## 2. 探针清单

| 探针文件 | 类别 | 测试点 |
| :--- | :--- | :--- |
| [`p01_spin_if_expr_pos.jn`](./p01_spin_if_expr_pos.jn) | 正例 | 表达式位置的 `@spin if true { 10 } else { 20 }` |
| [`p02_spin_if_stmt_pos.jn`](./p02_spin_if_stmt_pos.jn) | 正例 | 块尾语句位置的 `@spin if true { return 11 } else { return 22 }` |
| [`p02b_spin_if_stmt_ice.jn`](./p02b_spin_if_stmt_ice.jn) | 正例 | 非块尾语句位置的 `@spin if`（暴露现行编译器 `TyCoverageError` 内部错误） |
| [`p03_spin_if_branch_type_mismatch_neg.jn`](./p03_spin_if_branch_type_mismatch_neg.jn) | 反例 | `@spin if` 两分支类型不同（`i32` vs `string`） |
| [`p04_spin_if_unselected_branch_err_neg.jn`](./p04_spin_if_unselected_branch_err_neg.jn) | 反例 | `@spin if` 未选中分支含未声明名字与类型错误 |
| [`p05_spin_if_generic_intrinsic_pos.jn`](./p05_spin_if_generic_intrinsic_pos.jn) | 正例 | 泛型函数内 `@spin if T is TrivialCopy` / `SharedValue`（`next/01 §4.1, §4.2`） |
| [`p06_spin_if_generic_user_trait_neg.jn`](./p06_spin_if_generic_user_trait_neg.jn) | 反例 | 泛型函数内无约束 `T` 写 `@spin if T is MyTrait` 并调用未约束方法 |
| [`p07_spin_if_platform_cfg_pos.jn`](./p07_spin_if_platform_cfg_pos.jn) | 正例 | 平台与构建配置谓词查询（`spin.target_arch == "x86_64"`） |
| [`p08_spin_expr_basic_pos.jn`](./p08_spin_expr_basic_pos.jn) | 正例 | `@spin expr { ... }` 编译期求值块 |
| [`p09_spin_fn_pure_pos.jn`](./p09_spin_fn_pure_pos.jn) | 正例 | `@spin fn` 纯编译期函数递归求值 |
| [`p10_spin_fn_recursion_limit_neg.jn`](./p10_spin_fn_recursion_limit_neg.jn) | 反例 | `@spin fn` 无限递归超出编译期递归深度/步数上限 |
| [`p11_spin_fn_side_effect_neg.jn`](./p11_spin_fn_side_effect_neg.jn) | 反例 | `@spin fn` 调含 I/O 副作用函数或执行 `new heap` 分配 |
| [`p12_spin_const_and_array_len_pos.jn`](./p12_spin_const_and_array_len_pos.jn) | 正例 | `@spin expr` 与 `@spin fn` 结果用于 `const` 初值与 `[N]T` 固定长数组长度 |
| [`p13_spin_in_jni_blueprint_neg.jn`](./p13_spin_in_jni_blueprint_neg.jn) | 反例 | 在 `.jni` 蓝图文件中写 `@spin fn` 实现体与 `@spin expr` |
| [`p14a_pub_spin_fn_syntax.jn`](./p14a_pub_spin_fn_syntax.jn) | 边界 | `pub @spin fn` 可见性修饰文法与解析现状 |
| [`p14b_spin_fn_cross_module.jn`](./p14b_spin_fn_cross_module.jn) | 反例 | 跨模块调用 `@spin fn` |
| [`p15_spin_if_ownership_sigma_neg.jn`](./p15_spin_if_ownership_sigma_neg.jn) | 反例 | `@spin if` 单分支消耗线性资源后在汇合点继续使用（所有权 `σ` 汇合） |
| [`p16_spin_fn_non_const_arg_neg.jn`](./p16_spin_fn_non_const_arg_neg.jn) | 反例 | `@spin expr` 捕获运行期变量参与编译期求值 |
| [`p17_spin_dsl_two_phase.jn`](./p17_spin_dsl_two_phase.jn) | 正例 | `@spin dsl` 两阶段解析、按需实例化落盘 `.spun` 与二次解析 |
