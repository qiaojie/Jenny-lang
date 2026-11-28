# `T-20261129-std-prep-assoc-fn` 独立验收留出探针

验收报告：[`2026-11-28_std_prep_assoc_fn_acceptance.md`](../2026-11-28_std_prep_assoc_fn_acceptance.md)。待验提交 `b4109c8e`，基线为 merge-base `395aa38a` 导出副本。“新”指待验提交，“基线”指 merge-base。

| 探针 | 维度 | 场景 | 新 | 基线 |
| :-- | :-- | :-- | :-- | :-- |
| `h01_same_name_pkg/` | 同名异源 + 模块限定 | 本模块配对 `Lim`/`Boxy` 与依赖模块 `case.m` 配对的同名 `Lim`/`Boxy`；`Lim.get()` 和 `m.Lim.get()` 返回 7 和 100，`Boxy<i32>.sz` 和 `m.Boxy<i32>.sz` 分别为 4 和 1004 | `check` 两侧零诊断；`run case.jni` 2/2 通过；`run case.jn --fn both` 通过 | `check case.jn` `TyCoverageError`；`run case.jni` 0/2（`unrunnable`） |
| `h02_sig_mismatch/` | 配对 | `.jni` 返回 `i64`、`.jn` 返回 `i32` | `E0114`（保留） | `E0114` |
| `h03_positions/` | 配对、位置 | 期望类型来自 `return`、实参、构造字段、`if` 臂和链式投影 `Boxy.with_val(v).sz` | 零诊断；`run` 2/2 通过（`run_all(true)=>24`、`false=>20`） | `check .jn` 报 `E0348`；`run` 0/2（`unrunnable`） |
| `h04_missing_impl/` | 配对 | `.jni` 声明 `get`/`other`，`.jn` 只实现 `get` | `E0104` | `.jn` 崩溃，`.jni` 报 `E0104` |
| `h05_trait_default/` | 配对 | trait `impl` 关联函数 `Lim.mk()`，另把只有默认体的 `Lim.base()` 当关联函数调用 | `Lim.base()` 报 `E0348`（next/01 §1.5 IT-5 明文：“trait 默认体提供者除外……仍报 E0348”） | 同 |
| `h06_overlap_generic_spec/` | 配对 | 配对 `impl<T> W<T>` 与 `impl W<i32>` 的 `mk` 重叠 | `E0317`（保留） | `E0317` |
| `h07_jni_only_trait_impl/` | 配对 | 只有 `.jni` 写 `impl Base for Lim {}`，调用只有默认体的 `Lim.base()` | `E0348`（同 IT-5 明文） | 同 |
| `h08_self_method_mix/` | 配对 | `.jn` 把形参改名为 `U`，关联函数与 `self` 方法混用 | 零诊断；`run` 2/2 通过 | 崩溃；`run` 0/2（`unrunnable`） |
| `h09_noexp_stmt/` | 配对对照 | 无期望类型：语句位 `Boxy.new()` 与投影位 `Boxy.new().sz` | `E0345`（与单文件同口径） | `E0348` |
| `h10_single_trait_default/` | 本地单文件 | `h05`/`h07` 的单文件对照 | `E0348` ×2（IT-5 明文） | 同 |
| `h11_split_impl_blocks/` | 配对 | `.jni` 一个 `impl` 块，`.jn` 拆成两个同键 `impl` 块 | 零诊断；`run` 1/1 通过 | `check .jn` 报 `E0348` |
| `h12_paired_trait_default_method/` | 配对 | 配对 trait `impl`，带 `self` 的默认体方法与默认体 `@operator("==")` | 零诊断；`run` 2/2 通过 | 崩溃；`run` 2/2 通过 |
| `h13_u1_operator_distinguish/` | 配对、U1 | `.jni` 写 `@operator("==")`、`.jn` 省略，`eq` 恒返回 `false` | 零诊断；`run` 2/2 通过 | 崩溃 |
| `h14_u1_operator_add/` | 配对、U1 | `.jni` 写 `@operator("+")`、`.jn` 省略，`.jn` 中用 `a + b` | 零诊断；`run` 1/1 通过。**撤回变异 M-C 后报 `E0339`**（唯一能杀死 M-C 的用例） | 崩溃 |
| `h15_paired_generic_trait_default/` | 配对（复核轮新增） | FC-7 分支删除后的复核：配对泛型 trait `impl`（`.jn` 形参改名为 `U`），带 `self` 默认方法 `dbl` 与默认体 `@operator("==")` 恒返回 `false` | `3313db48`：零诊断；`run` 2/2 通过，`--fn go` 通过 | `check .jn` `TyCoverageError`；`run` 0/2（`unrunnable`） |
