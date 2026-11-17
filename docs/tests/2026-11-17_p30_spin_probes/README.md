# P-30 v2（`@spin` 编译期元编程与 `const fn` / `.spun` 两阶段架构提案）实测探针与原型集

本目录存放 [`spin_metaprogramming_proposal.md`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（`P-30 v2`）的现状实测探针、运行脚本、现行编译器实测输出以及导出副本两阶段 `.spun` 原型补丁与实测输出。

## 1. 运行方式

### 1.1 现行编译器（基线 `S2.2`）探针实测
在仓库根目录执行：

```bash
node docs/tests/2026-11-17_p30_spin_probes/run_all.ts
```

控制台输出同步写入 [`results_current.txt`](./results_current.txt)。

### 1.2 导出副本最小两阶段 `.spun` 原型复现（遵守 `AGENTS.md` 铁律 9）
将仓库 `compiler/` 与 `library/` 拷贝至工作区外的临时导出目录 `<export_dir>`，应用 [`proto_two_phase_spun.patch`](./proto_two_phase_spun.patch) 后运行：

```bash
git apply proto_two_phase_spun.patch
node <export_dir>/run_proto.ts docs/tests/2026-11-17_p30_spin_probes
```

原型实测输出（含生成的 `.spun/*.spun.jn` 文本、二阶段标准检查器结论、三段式回指诊断与 `jrt` 运行结果）存档于 [`results_proto_spun.txt`](./results_proto_spun.txt)。

## 2. 探针清单（共 26 个）

| 探针文件 | 类别 | 测试点 |
| :--- | :--- | :--- |
| [`p01_spin_if_expr_pos.jn`](./p01_spin_if_expr_pos.jn) | 正例 | 表达式位置的 `@spin if true { 10 } else { 20 }` |
| [`p02_spin_if_stmt_pos.jn`](./p02_spin_if_stmt_pos.jn) | 正例 | 块尾语句位置的 `@spin if true { return 11 } else { return 22 }` |
| [`p02b_spin_if_stmt_ice.jn`](./p02b_spin_if_stmt_ice.jn) | 正例 | 非块尾语句位置的 `@spin if`（暴露现行编译器 `TyCoverageError` 内部错误） |
| [`p03_spin_if_branch_type_mismatch_neg.jn`](./p03_spin_if_branch_type_mismatch_neg.jn) | 反例 | 值位置 `@spin if` 两分支类型不同（`i32` vs `literal`） |
| [`p04_spin_if_unselected_branch_err_neg.jn`](./p04_spin_if_unselected_branch_err_neg.jn) | 反例 | 类型谓词 / 双检语境下未选中分支含未声明名字与类型错误 |
| [`p05_spin_if_generic_intrinsic_pos.jn`](./p05_spin_if_generic_intrinsic_pos.jn) | 正例 | 普通受约束泛型函数内 `@spin if T is TrivialCopy` / `SharedValue`（`next/01 §4.1, §4.2`） |
| [`p06_spin_if_generic_user_trait_neg.jn`](./p06_spin_if_generic_user_trait_neg.jn) | 反例 | 普通泛型函数内无约束 `T` 写 `@spin if T is MyTrait` 并调用未约束方法 |
| [`p07_spin_if_platform_cfg_pos.jn`](./p07_spin_if_platform_cfg_pos.jn) | 正例 | 平台与构建配置谓词查询（`spin.target_arch == "x86_64"`） |
| [`p07b_spin_if_cross_platform_pos.jn`](./p07b_spin_if_cross_platform_pos.jn) | 正例 | 跨平台 `@spin if`（`M2`）：未选中平台分支引用当前平台不存在的模块 `posix_only`，在 `resolver` 前裁剪（原型已实测通过，`jrt` 返回 `65001`） |
| [`p07c_spin_if_top_level_decl_pos.jn`](./p07c_spin_if_top_level_decl_pos.jn) | 正例 | 模块顶层声明位 `@spin if` 按平台透明注入顶层声明（原型已实测通过，`jrt` 返回 `92`） |
| [`p07d_spin_if_platform_syntax_err_neg.jn`](./p07d_spin_if_platform_syntax_err_neg.jn) | 反例 | 未选中的平台分支含语法错误 `val = ;`，仍在第 1 阶段解析期报 `E0105`（原型已实测拦截） |
| [`p08_spin_expr_basic_pos.jn`](./p08_spin_expr_basic_pos.jn) | 历史对照 | 旧 `@spin expr { ... }` 语法探针（`v2` 提议退役，改用 `const { ... }`） |
| [`p08b_const_fn_and_const_block_pos.jn`](./p08b_const_fn_and_const_block_pos.jn) | 正例 | `v2` 新增：`const fn` 纯编译期常量函数与 `const { ... }` 内联常量求值块 |
| [`p09_spin_fn_pure_pos.jn`](./p09_spin_fn_pure_pos.jn) | 历史对照 | `v1` 用 `@spin fn` 写纯递归值求值的探针（`v2` 改为 `const fn`） |
| [`p10_spin_fn_recursion_limit_neg.jn`](./p10_spin_fn_recursion_limit_neg.jn) | 反例 | 编译期纯函数无限递归超出调用深度 / 步数上限 |
| [`p11_spin_fn_side_effect_neg.jn`](./p11_spin_fn_side_effect_neg.jn) | 反例 | 编译期纯函数调含 I/O 副作用函数或执行 `new heap` 分配 |
| [`p12_spin_const_and_array_len_pos.jn`](./p12_spin_const_and_array_len_pos.jn) | 正例 | 编译期函数结果用于 `const` 初值与 `[N]T` 固定长数组长度 |
| [`p13_spin_in_jni_blueprint_neg.jn`](./p13_spin_in_jni_blueprint_neg.jn) | 反例 | 在 `.jni` 蓝图文件中写带函数体的 `@spin fn` 或内联求值块 |
| [`p14a_pub_spin_fn_syntax.jn`](./p14a_pub_spin_fn_syntax.jn) | 正例 | `pub @spin fn` 可见性修饰文法与解析现状 |
| [`p14b_spin_fn_cross_module.jn`](./p14b_spin_fn_cross_module.jn) | 反例 | 跨模块调用私有 `@spin fn` |
| [`p15_spin_if_ownership_sigma_neg.jn`](./p15_spin_if_ownership_sigma_neg.jn) | 反例 | `@spin if` 分支内消耗线性资源后在汇合点继续使用（暴露现行 `TyCoverageError` ICE） |
| [`p16_spin_fn_non_const_arg_neg.jn`](./p16_spin_fn_non_const_arg_neg.jn) | 反例 | 内联常量求值块捕获外层运行期函数局部变量 |
| [`p17_spin_dsl_two_phase.jn`](./p17_spin_dsl_two_phase.jn) | 反例（暂缓） | `@spin dsl` 声明与调用点（用户 2026-11-17 讨论后定本版暂缓不做 `@spin dsl`，维持拒绝 / 门禁） |
| [`p18_spin_template_two_phase_pos.jn`](./p18_spin_template_two_phase_pos.jn) | 正例 | 无约束模板 `@spin fn<T>` + 具体类型收窄 `@spin if T is i32` + `@spin for $i in 0..4` 两阶段纺出 `.spun` 并经二次解析、检查与 `jrt` 运行返回 `100`（原型已实测通过） |
| [`p18b_spin_template_spun_err_neg.jn`](./p18b_spin_template_spun_err_neg.jn) | 反例 | `@spin fn<T>` 传入 `heap Boxed` 纺出 `.spun` 后二次移动线性资源，二阶段 `ownership_checker` 捕获 `E0201` 并输出 `.spun` 行 + 模板源行 + 调用点三段回指（原型已实测拦截） |
| [`p19_spin_for_break_neg.jn`](./p19_spin_for_break_neg.jn) | 反例 | `@spin for $k` 体内写 `break`，静态屏障拦截防止展开后错绑外层 `while`（原型已实测拦截） |
