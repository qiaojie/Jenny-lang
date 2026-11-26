# T-20261125-d242-d245-decl-rules 第 3 轮复核（返工 2）留出探针

- **验收报告：** [`2026-11-26_d242_d245_decl_rules_acceptance_rework.md`](../2026-11-26_d242_d245_decl_rules_acceptance_rework.md)
- **跑法：** `node compiler/src/jenny.ts check <文件> --allow-vnext`；目录探针对 `case.jn` 运行。
- **对照：** `base` = merge-base `dd856477`；`head` = 验收对象 `1376f62b`。下表为 2026-11-26 实测。
- **思路：** 返工 2 新增“UniqueMove 静态按值隐式复制报 `E0211`”。每个探针在同一文件里放一个“从静态流出”的函数和一个“从只读形参流出”的同写法函数，只读形参的结论就是现行检查器对“不可消费的值”的口径。

| 探针 | 流出写法 | 只读形参（head） | 静态（head） | 静态（base） | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `r1_static_implicit_copy.jn` | `val x: Doc = T_DOC` | `E0211` | `E0211` | 0 | ✅ 一致 |
| `r2_static_readonly_uses_pos.jn` | 只读实参、字段读、方法读、比较 | — | 0 | `E0348` | ✅ 零误拒 |
| `r3_static_field_unique_read.jn` | `val v = T_DOC.v` | `E0211` | `E0211` | 0 | ✅ 一致 |
| **`r4_static_return.jn`** | **`return T_DOC`（整体返回）** | **`E0211`** | **0** | 0 | ❌ **静态漏报** |
| `r5_trivial_static_copy_pos.jn` | `TrivialCopy` 静态按值读 | — | 0 | 0 | ✅ 零误拒 |
| `r6_struct_field_init.jn` | `Wrap { d: T_DOC }` | `E0211` | `E0211` | 0 | ✅ 一致 |
| `r7_var_assign.jn` | `x = T_DOC` | `E0211` | `E0211` | 0 | ✅ 一致 |
| `r8_vec_push.jn` | `xs.push(T_DOC)` | `E0211` | `E0211` | `E0211` | ✅ 一致 |
| `r9_own_param_implicit.jn` | `take(T_DOC)`（`own` 形参不写 `own`） | `E0211` | `E0211` | `E0211` | ✅ 一致 |
| `r10_ret_some.jn` | `val o: Doc? = T_DOC` | `E0211` | `E0211` | 0 | ✅ 一致 |
| `r11_static_field_return.jn` | `return T_DOC.v` | `E0211` | `E0211` | 0 | ✅ 一致 |
| `r12_global_static_return.jn` | `return G`（`shared(mutex)` 句柄，可共享复制） | 0 | 0 | 0 | ✅ 一致 |
| **`r13_closure_own_capture.jn`** | **`fn[own T_DOC]() …`（闭包 `own` 捕获）** | **`E0211`** | **0** | 0 | ❌ **静态漏报** |
| `r14_own_pattern.jn` | `val Doc { n: k, own v } = …` | **0** | **0** | 0 | ⚠️ 形参与静态都漏，基线既有、根因独立 → 新登记 **D272** |
| **`r15_xmod_return/`** | **`return pkga.T_DOC`、成员导入 `return T_DOC`** | — | **0 / 0** | 0 / 0 | ❌ **静态漏报（同 r4，三种访问写法都漏）** |
| `r16_own_pattern_match.jn` | `match` / `if is` 的 `own` 字段模式 | `E0211` | `E0211` | 0 | ✅ 一致（对照 r14） |
| **`r17_closure_mut_copy_capture.jn`** | **`fn[copy T_DOC]`（`copy` 捕获 UniqueMove）**；`fn[mut T_DOC]` | **`E0225`**；`E0106` | **0**；`E0106` | 0；`E0106` | ❌ **`copy` 捕获静态漏报**；`mut` 捕获一致 |

上一轮留出探针 [`2026-11-25_d242_d245_rework_probes/`](../2026-11-25_d242_d245_rework_probes/README.md) 在 `1376f62b` 上全部重跑：F1 的 `c6`、`c7`、`c10`、`c12`、`c13` 已按期望报码，A / B / D 各格结论不变。

**r4 / r13 / r15 / r17 的共同原因：** 静态绑定不在 `ownership_checker.ts` 的作用域表里（`this.lookup(name)` 返回 `null`）。返工 1、2 只在四个入口（赋值、`own`、隐式复制、可写性）按 `model.statics` 补了特判，其余用 `lookup` 的入口照旧在 `null` 时放行：整体 `return` 路径（“不能把借用的 … 当作拥有值返回”）、`copy` 捕获的 `E0225` 判定。闭包 `own` 捕获虽然走 `ownPlace`，但捕获名按裸名 `T_DOC` 构造，而返工 2 把 `model.statics` 改成了声明身份键（`模块:T_DOC`），所以查不到。
