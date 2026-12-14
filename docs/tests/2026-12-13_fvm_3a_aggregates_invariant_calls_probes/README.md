# FVM-3a 验收留出探针（claude-acceptance，2026-12-14）

所属报告：[`../2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md`](../2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md)。

全部探针 `jenny check` 零诊断。复现命令（在 `compiler/` 下）：

```bash
node src/jenny.ts verify <探针>            # 形式化验证（需 Z3 >= 4.12.0）
node src/jenny.ts run <探针> --fn <驱动函数> # jrt 参考执行对拍
```

| 编号 | 文件 | 维度 | 待验提交 `4575b3ae` 实测 | 期望 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | `h01_nested_custom_eq_struct.jn` | ① 本地 | **verify 证毕 `f`（ensures result == false）；jrt `--fn probe` 与 C99 原生均报 `CONTRACT_VIOLATION: ensures`** ❌ | 证伪或 `FV_UNSUPPORTED_CONSTRUCT` |
| H01b | `h01b_nested_custom_eq_tuple_opt_enum.jn` | ① 本地 | **元组 / `T?` / 枚举载荷三种外层自动相等全部证毕；jrt `pt`/`po`/`pe` 全部 ensures 违例** ❌ | 同上 |
| H02 | `h02_loop_cond_mut_call.jn` | ① 本地 | 循环条件调用 `mut` 实参函数（带契约 / 内联两种），错误 ensures 正确证伪；jrt 同样故障 ✅ | 证伪 |
| H03 | `h03_char_builtins_diff.jn` | ① 本地 | `char.from_u32` 代理项/超界、`len_utf8` 1..4 边界、`is_ascii*`（含 `0x0B` 排除）、`.as<u8/u16/i8>()` 截断、`char.MAX/MIN/REPLACEMENT_CHAR/BITS` 8 函数全证毕，jrt `p1..p8` 全 pass ✅ | 一致 |
| H04a | `h04a_inv_early_return_in_loop.jn` | ① 本地 | 循环内早退 `return` 破坏 `mut self` 不变式，出口 `struct_invariant` 证伪 ✅ | 证伪 |
| H04b | `h04b_inv_nested_field.jn` | ① 本地 | 写坏嵌套字段 `self.t.x` 的内层不变式，`pub` 出口按递归不变式证伪 ✅ | 证伪 |
| H04c | `h04c_inv_struct_pub_field_not_verify.jn` | ① 本地 | 未标 `@verify` 但带 `invariant` 且含 `pub` 字段的结构体参与验证 → `FV_UNSUPPORTED_CONSTRUCT` ✅ | 失败关闭 |
| H04d | `h04d_inv_enum_tuple_output.jn` | ① 本地 | `pub fn` 返回 `W.One(R)` / `(R, i64)?` 时写坏 `R` 不变式，出口证伪 ✅ | 证伪 |
| H05 | `h05_cross_module/calls.jn` | ②③ 成员导入 / 模块限定 / 别名 | `a.inc(x)`、成员导入 `inc(x)`、别名 `AR = a.R` 的方法调用一律 `FV_UNSUPPORTED_CONSTRUCT`（保守失败关闭）✅ | 不得静默证毕 |
| H05b | `h05_cross_module/case.jn` | ②③ | 模块限定 `b.Q`（带 invariant + `pub` 字段）→ x16 失败关闭；成员导入 `R` 作参数可证 ✅ | 失败关闭 |
| H06 | `h06_param_name_swap.jn` | ④ 同名异源 | 调用方局部名与被调方形参名交叉互换（契约摘要 / 内联 / 结构体字段 `mut`），3 函数证毕且 jrt 全 pass ✅ | 一致 |
| H07 | `h07_match_patterns_diff.jn` | ① 本地 | 守卫穿透、记录变体、`char` 字面量模式、嵌套元组/可空模式、`is` + `&&` 绑定、`guard is`、`??` 右侧惰性求值，5 函数证毕，jrt 全 pass ✅ | 一致 |
| H08 | `h08_bitvec_aggregate_fields.jn` | ① 本地 | BitVec 档结构体 `u64`/`i8`/`char` 字段、`T?`、元组：无符号比较正确证伪、`i8` 范围与 `char` 代理项排除证毕、`u64` 加法溢出证伪 ✅ | 一致 |
| H09 | `h09_paired/rng.jn`（+`rng.jni`） | ⑤ `.jni`/`.jn` 配对 | 可见性只写在 `.jni`：`pub` 方法写坏不变式后调用带契约的私有方法 `peek`，`peek` 记 `unverified_ensures`；`--all` 下 `peek` 因不假设不变式而证伪 ✅ | x13 封堵 |

## 复核轮新增（2026-12-14，验收对象 `cf49fefb`）

报告：[`../2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)。复核时 H01 / H01b 已改为 `FV_UNSUPPORTED_CONSTRUCT`。

| 编号 | 文件 | 构造 | `cf49fefb` 实测 | 期望 |
| :-- | :-- | :-- | :-- | :-- |
| R01 | `r01_user_eq_generic_alias_deep.jn` | 分量 `Inner` 有 `impl Eq`：泛型 `Box<Inner>`、`Deep?` 内嵌枚举记录载荷里的 `(i64, AI?)`（`AI` 为别名）、别名元组 `!=`、`ensures` 规约里 `!=`、`Box<Inner>? == Box<Inner>` 混写 | 5 处全部 `FV_UNSUPPORTED_CONSTRUCT` ✅；jrt `q1..q5` 全部 ensures 违例（证明这些都是会被误证的情形） | 失败关闭 |
| R02 | `r02_operator_eq_variants.jn` | 固有 `@operator("==")`（`HA{a: A}`）、trait 默认体织入的 `@operator("==")`（`HB{b: B}`）、按实例 `impl Eq for W<i64>`（`HW{w: W<i64>}`、`(W<i64>, i64)`） | `o1`/`o3`/`o4` 失败关闭 ✅；**`o2` 证毕 ❌**，jrt `q2` ensures 违例 | 失败关闭 |
| R03 | `r03_trait_default_woven_eq.jn` | `B` 经 `impl AlwaysEq for B {}` 从 trait 默认体获得 `@operator("==")`：顶层 `B == B`、`(B, i64)`、`B?` | 顶层失败关闭 ✅；**元组 `tup` 与可空 `opt` 证毕 ❌**；jrt `q0..q2` 全部 ensures 违例；基线 `8cf01e03` 三处全部失败关闭 | 失败关闭 |

## 第 2 轮返工复核新增（2026-12-14，验收对象 `dd3931b4`）

报告：[`../2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)。本轮 H01 / H01b / R01 / R02 / R03 全部失败关闭。

| 编号 | 文件 | 维度 | 构造 | `dd3931b4` 实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q01 | `q01_cross_module_woven_eq/case.jn` | ②③④ | 兄弟模块 `case.a` 定义带默认体 `@operator("==")` 的 trait 与 `impl AlwaysEq for B {}`；入口用模块限定 `(a.B, i64)`、别名 `AB?`、把导入 trait 给本地 `C`、泛型 `impl<T> a.AlwaysEq for G<T>`、D477 形态 `D`（默认体 + 固有同名 `eq`），另放一个无用户 Eq 的 `a.Plain` 正例 | `m1..m5` 全部 `FV_UNSUPPORTED_CONSTRUCT`，jrt `q1..q5` 全部 ensures 违例；`m6`（`a.Plain`）证毕且 jrt `q6` pass | ✅ |
| Q02 | `q02_paired_jni_eq/pe.jn`（+`pe.jni`） | ⑤ | `.jni` 写固有 `@operator("==")` 桩、`.jn` 实现省略属性（U1）；`.jni` 声明 `impl Eq for E` 桩、`.jn` 实现 | 元组 `(B, i64)`、可空 `E?` 均失败关闭；jrt 均 ensures 违例 | ✅ |
| Q03 | `q03_same_name_diff_source/c2.jn` | ④ 同名异源 | 导入模块 `case.a` 的 `B` 有 `impl Eq`，本模块另有同名无 Eq 的 `B` | 本地 `(B, i64)` 证毕且 jrt pass；`(a.B, i64)` 失败关闭且 jrt 违例（不误杀、不漏判） | ✅ |
