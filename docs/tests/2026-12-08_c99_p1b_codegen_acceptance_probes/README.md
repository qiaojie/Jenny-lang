# C99-P1b 独立验收留出探针（`T-20261208-c99-p1b-codegen`）

> 报告：[`2026-12-08_c99_p1b_codegen_acceptance.md`](../2026-12-08_c99_p1b_codegen_acceptance.md)。全部探针由 `claude-acceptance` 在实施完成后独立编写，实施方事先不可见。

## 复现方式

在仓库根目录执行（`<f>` 为本目录下的 `.jn` 文件；多模块包目录用其中的 `case.jn`）：

```bash
node compiler/src/jenny.ts run <f> --all                                                    # jrt 参考执行
node compiler/src/jenny.ts run <f> --backend=c99 --all --sanitize=asan,ubsan,lsan --rt-audit=alloc   # C99 原生 + 消毒器 + 活块审计
node compiler/src/jenny.ts test h09_bp_tests_diamond/case.jn --backend=js   # 与 --backend=c99 对比测试项数与名称
```

各探针带 `expect_all` / `assert` 的函数在两后端都必须通过；无参入口函数在 C99 `--all` 下打印返回值，期望值见报告 §3。

## 清单

| 编号 | 文件 | 维度 | 覆盖点 |
| :-- | :-- | :-- | :-- |
| H01 | `h01_d411_holdout.jn` | 本作用域 | `D411`：`match` 臂 / `for` 体 / 嵌套 `while` 内重绑外层 `var` 视图；初值无 arena 守卫（`arr.as_slice()`）后在内层块重绑（守卫槽扩充路径）；重绑后变量离开作用域守卫释放 |
| H01b | `h01b_d411_nullable_tuple.jn` | 本作用域 | `D411`：可空视图 `[]? i64` 与元组视图 `([]i64, i64)` 整变量跨层重绑 |
| H02 | `h02_modules/` | 成员导入 / 模块限定 | `import case.ops.{add_one}` 裸名与 `ops.add_one` 限定名作一等函数值、泛型 `ops.twice` 函数值、跨模块 `dyn` 形参、函数字段调用接收者（带副作用下标）只求值一次 |
| H03 | `h03_dyn_noerase/` | 模块限定类型位 | `dyn ops.Shape` / `heap dyn ops.Shape` / 泛型别名 `G<dyn ops.Shape>` 全程序无本地擦除时虚表结构体 `typedef` 补发 |
| H04 | `h04_same_name_trait/` | 同名异源 | 两个模块各自声明 `trait Shape`（方法表不同），分别擦除并经 `dyn` 调用 |
| H05 | `h05_for_iter.jn` | 本作用域 / 遮蔽 | 内建 `.iterate()` / `.enumerate()` 在 `str`（UTF-8）/ `String` / `gc Vec` / `mut []T` / `RangeInclusive` 上；用户同名方法 `iterate` / `enumerate` 遮蔽；`for own` 对 `heap [N]String` / `heap Vec<String>` / `[N]String` 提前 `break` 析构剩余元素 |
| H06 | `h06_opt_result.jn` | 本作用域 | `?.` 投影 `String` / `String?` 字段所有权、类型别名可空 `OptI` 流转、错误联合拓宽经 `match` 壳、`T? ! E` 内对 `T?` 的 `?` 早退 |
| H06b | `h06b_result_widen_shells.jn` | 本作用域 | `T ! E1 → T ! (E1 \| E2)` 经 `return` / `if` / `match`（含非 Result 臂提升）拓宽 |
| H07 | `h07_misc.jn` | 本作用域 | 局部栈 `dyn` 经 `if` / `match` 壳绑定、`*heap fn` 解引用作实参、三段 `&&` `is` 链与 `guard` 多段 `is`、`mut []T` 调 `impl Trait for []T` |
| H08 | `h08_jni_contracts/` | `.jni` / `.jn` 配对 | 外部 `.jni` 契约里只在 `ensures` 中调用的泛型方法须单态化织入；同名 `new` / `depth`（方法与自由函数）各取各的契约；违反 `ensures` 时两后端都判契约失败 |
| H09 | `h09_bp_tests_diamond/` | `.jni` / `.jn` 配对 | 入口与中间模块都导入 `lib`（菱形），`jenny test` 两后端测试项均为 5 项且 `lib` 测试不重复 |
| H10 | `h10_t22_heap_dyn.jn` | 本作用域 | `T22` 路径：借用 `heap C` 作实参两次 / 绑定到局部栈 `dyn`，调用后原值仍可用、无双重释放 |
| H11 | `h11_string_param_abi.jn` | 本作用域 | `Q2=A`：`String` / `String?` 只读形参按 `const jn_str_t*` 传入后的转发、可空、擦除为 `dyn`、闭包捕获、递归 |

## `defect/`：验收中发现的基线既有问题（范围外，已登记台账）

| 文件 | 台账 | 说明 |
| :-- | :-- | :-- |
| `d426_struct_field_view_rebind.jn` | `D426` | 结构体视图字段重绑：同层旧守卫不释放（与 jrt 分歧），跨层 C99 失败关闭 |
| `d427_raise_missing_payload_ice.jn` | `D427` | `raise` 有载荷变体缺实参，`check` 抛 `TyCoverageError` |
| `d428_jrt_catch_noname_payload_leak.jn` | `D428` | jrt 无绑定 `catch` 不析构 `String` 载荷，误报 `LEAK` |
| `d429_jrt_array_slice_trait_method.jn` | `D429` | jrt 数组派生切片调 `impl Trait for []T` 方法报 `illtyped` |
| `d430_c99_new_heap_fn_item.jn` | `D430` | C99 `new heap <函数名>` 生成非法 C |
| `d382_c99_union_catch_binding.jn` | `D382`（补充表现） | 错误联合 `catch e` 绑定在 C99 报 `LAYOUT_UNRESOLVED <opaque>` |
