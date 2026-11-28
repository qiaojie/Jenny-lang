# `T-20261129-std-prep-assoc-fn` 第 0 步探针集

本目录存放 [`T-20261129-std-prep-assoc-fn`](../../log/tasks/T-20261129-std-prep-assoc-fn.md) 第 0 步（`STEP0_IMPL`）在基线 `1e2af0e9`（基准 `origin/develop` @ `395aa38a`）与导出副本原型上对照实测的全部探针源文件（原型代码不提交，改动摘要见任务日志 §1.5）。

## 探针清单与实测对照

| 目录 / 文件 | 覆盖场景 | 基线实测 | 导出副本原型实测 |
| :--- | :--- | :--- | :--- |
| [`single/case.jn`](./single/case.jn) | 单文件 `.jn`：`Lim.get()`、`Boxy.new()`（`i32`/`i64`）、`Boxy.with_val(x)`（带标注与链式） | `check` 零诊断；`run` 全 pass | `check` 零诊断；`run` 全 pass |
| [`single_noexp/case.jn`](./single_noexp/case.jn) | 单文件对照：`val b = Boxy.new()`（无期望类型推不出 `T`） | `E0311` + `E0345` | `E0311` + `E0345` |
| [`paired_lim/case.jni`](./paired_lim/case.jni) / [`case.jn`](./paired_lim/case.jn) | `D290` 配对非泛型 `Lim.get()`（`.jn` 函数体 + `jenny_test` 单行断言与 `test` 块） | `check case.jn` 抛 `TyCoverageError`；`check/run case.jni` 通过（3/3） | `check` 均零诊断；`run case.jni` 3/3 pass |
| [`paired_boxy/p1.jni`](./paired_boxy/p1.jni) / [`p1.jn`](./paired_boxy/p1.jn) | `D320` 配对泛型 `Boxy.new()` 与 `Boxy.with_val(x)`（`.jn` 函数体 + `jenny_test` 单行断言与 `test` 块） | `check p1.jn` 抛 `TyCoverageError`（3 处）；`check p1.jni` 零诊断；`run p1.jni` 0/5（5 `unrunnable`） | `check` 均零诊断；`run p1.jni` 5/5 pass |
| [`paired_noexp/p1.jni`](./paired_noexp/p1.jni) / [`p1.jn`](./paired_noexp/p1.jn) | 配对对照：`val b = Boxy.new()`（无期望类型推不出 `T`） | `check p1.jn` 报 `E0311` + `E0348`（未定型级联） | `check p1.jn` 报 `E0311` + `E0345`（与单文件一致） |
| [`paired_disjoint/w.jni`](./paired_disjoint/w.jni) / [`w.jn`](./paired_disjoint/w.jn) | 配对不相交特化 `impl W<i32>` + `impl W<u8>` 调用 `W.mk()` | `check w.jn` 误报 `E0518`（4 个 impl 目标）；`run w.jni` 0/3（`illtyped`） | `check` 均零诊断；`run w.jni` 3/3 pass |
| [`paired_renamed_tp/r.jni`](./paired_renamed_tp/r.jni) / [`r.jn`](./paired_renamed_tp/r.jn) | 配对泛型 `impl` 跨形参改名（`.jni` `T` vs `.jn` `U`，surface/02 §1） | `check r.jn` 抛 `TyCoverageError`；`run r.jni` 0/2（`unrunnable`） | `check` 均零诊断；`run r.jni` 2/2 pass |
| [`paired_const_op/c.jni`](./paired_const_op/c.jni) / [`c.jn`](./paired_const_op/c.jn) | 配对 `impl` 含 `.jni` `pub const K`（`D264`）+ `.jni` `@operator("==")`（`.jn` 省略，U1）+ `.jn` 私有方法 | `check c.jn` 抛 `TyCoverageError`；`run c.jni` 2/2 pass | `check` 均零诊断；`run c.jni` 2/2 pass |
| [`paired_trait_assoc/t.jni`](./paired_trait_assoc/t.jni) / [`t.jn`](./paired_trait_assoc/t.jn) | 配对 trait `impl Mk for Lim` 关联函数 `Lim.mk()` | `check t.jn` 抛 `TyCoverageError`；`run t.jni` 2/2 pass | `check` 均零诊断；`run t.jni` 2/2 pass |
| [`pkg_cross/`](./pkg_cross/Tapestry.toml) | 跨模块成员导入（`use_member.jn`）、模块限定（`use_qual.jn`）与无期望对照（`use_noexp.jn`） | 正例 `check` 零诊断且 `run` 全 pass；对照报 `E0311` + `E0345` | 同左，零回归 |
| [`dup_same_file/d.jni`](./dup_same_file/d.jni) / [`d.jn`](./dup_same_file/d.jn) | 守卫反例：同一 `.jn` 内重复 `impl Lim { pub fn get() }`（不得被误去重） | `check d.jn` 报 `E0317` | `check d.jn` 仍报 `E0317` |
| [`d318_check/`](./d318_check/ok_val.jn) | `D318` 独立根因佐证（单文件 `<T: A \| B>` 上用户 `impl` 关联函数值位/语句位） | 值位 `E0348`，语句位 `TyCoverageError` | 未改（确认与 `D290`/`D320` 不同根，本单不并入） |
