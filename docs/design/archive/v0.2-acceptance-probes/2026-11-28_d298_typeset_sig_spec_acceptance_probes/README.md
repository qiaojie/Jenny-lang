# D298 类型集候选签名一致（`T-20261128-d298-typeset-sig-spec`）独立验收留出探针

验收报告：[`../2026-11-28_d298_typeset_sig_spec_acceptance.md`](../2026-11-28_d298_typeset_sig_spec_acceptance.md)。

运行方式（单文件在本目录；跨模块探针进对应子目录对 `case.jn` 运行，共享依赖包在 `pkg_ab/`）：

```bash
node <副本>/compiler/src/jenny.ts check <探针>.jn        # 看诊断
node <副本>/compiler/src/jenny.ts run <探针>.jn --fn good  # 正例：内含 assert，断言计算值
```

“本单”指待验提交 `a79e2c8b`；“基线”指 merge-base `240061e6` 的导出副本。本单未改编译器，两侧结论逐条相同。

| 编号 | 文件 | 维度 | 内容 | 本单 | 基线 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| H01a | `h01a_alias_set_neg.jn` | 1 本地 | 经类型集别名 `type AB = A \| B` 约束，候选形参 `i64` / `i32`，字面量实参 | `E0345` | 同 |
| H01b | `h01b_impl_generic_method_neg.jn` | 1 / 5 | 类型集约束挂在 `impl C` 方法自己的泛型形参上 | `E0345` | 同 |
| H01c | `h01c_three_cand_neg.jn` | 1 | 三候选，A / C 一致，B 错误通道 `! E2` vs `! E1` | `E0345`（点名 `A` 与 `B`） | 同 |
| H01d | `h01d_pos_variety.jn` | 1 正例 | 返回候选自身类型（还原 `T` 一致）、形参名不同类型相同、同名错误通道、签名不一致但从未经 `T` 调用的同名方法 | 零诊断，`good` pass | 同 |
| H01e | `h01e_builtin_selfty_pos.jn` | 1 正例 | 内建 `i32 \| i64` 的 `wrapping_add(self, rhs: Self)` | 零诊断，`good` pass（断言回绕值） | 同 |
| H01f | `h01f_closure_neg.jn` | 5 多入口 | 闭包体内（闭包形参类型 `T`）调用签名不一致的候选方法 | `E0345` | 同 |
| H02 / H02b | `h02_import_pos/`、`h02_import_neg/` | 2 成员导入 | `import pkga.{A, B}` + 本地别名 `type AA = A`（语言无 `as` 重命名） | 正例零诊断、`good` pass；反例形参类型 / `self` 模态各 `E0345` | 同 |
| H03 / H03b | `h03_qual_pos/`、`h03_qual_neg/` | 3 模块限定 | `<T: pkga.A \| pkga.B>` | 正例零诊断、`good` pass；反例 2 × `E0345` | 同 |
| H04a / H04b | `h04a_samename_fn.jn`、`h04b_renamed.jn` | 4 同名异源（成对） | 顶层自由函数 `m` / `n` 与候选方法同名 vs 改名版 | 两版均 `sh_ok` 零诊断、`sh_bad` 1 × `E0345`，结论一致 | 同 |
| H04c | `h04c_samename_neg/` | 4 | 本地 `struct A` 与 `pkga.A` 同名同作候选 | `E0345`（点名 `case.A` 与 `pkga.A`），一致方法 `m` 不报 | 同 |
| H05 / H05b | `h05_paired_pos/`、`h05_paired_neg/` | 5 `.jni` + `.jn` 配对 | 蓝图声明候选方法与类型集泛型函数，实现经 `T` 调用 | 正例零诊断、`good` pass；反例形参类型 / `self` 模态（`own` vs 只读）各 `E0345` | 同 |
| **H06** | `h06_generic_decl_isolated.jn` | 撤回变异 M5 隔离格 | 候选只在泛型形参声明上不同（`A.m<const N: i64>` vs `B.m<U>`），无形参 | `E0345`「泛型形参声明不一致」；**撤回该分支后零诊断** | 同 |
| D318a / b | `d318a_assoc_value.jn`、`d318b_assoc_stmt.jn` | 基线既有缺陷复现 | 类型集用户 `impl` 关联函数 `T.mk(...)`：值位签名一致仍报 `E0348`；语句位 `check` 抛 `TyCoverageError` | `E0348` / 内部崩溃 | 同 |
