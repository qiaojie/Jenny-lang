# C99-2b 独立验收留出探针（`T-20261207-c99-2b-domains-modules`）

报告：[`../2026-12-07_c99_2b_domains_modules_acceptance.md`](../2026-12-07_c99_2b_domains_modules_acceptance.md)

下面的 `<树>` 指待验树或 merge-base 基线副本的仓库根。单文件探针在本目录对应子目录运行；包探针（含 `Tapestry.toml`）在子目录根运行 `src/main.jn`。

| 编号 | 位置 | 维度 | 命令 | 待验实测 | 基线实测 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | `H01_record_pat_collision/` | 本地撞名（`struct R` + `enum E { R {..} }`） | `check` / `run --fn main` / `run --backend=c99 --all` | `h02`（规范写法 `E.R {..}` + 结构体 `R {..}`）jrt 通过；`h01`/`h04`/`h06`（枚举值上写裸 `R {..}`，规范应报 `E0345`）检查器零诊断，jrt 断言失败、C99 通过 | `h01`/`h02` jrt `illtyped`（结构体侧走变体）；`h04`/`h06` jrt 通过；检查器同待验 → 台账 `D399` |
| H02 | `H02_xmod_record_pat_collision/` | 模块限定撞名 | `check src/main.jn` | 误报 `E0345` + `E0319`（应零诊断） | 同待验 → `D399` |
| H03 | `H03_xmod_record_pat/` | 成员导入 `import pk.m2.{R}` + 模块限定 `m1.R {..}` + 同名异源 `m1.R`/`m2.R` + `is` | `run --fn main` / `--backend=c99 --all` | jrt 通过；C99 因 `q4` 跨模块枚举 `C_COMPILE_FAILED`（同 H04） | 同待验 |
| H04 | `H04_xmod_enum_c99/` | 跨模块 `enum`（非入口模块内构造 + 入口构造 `m1.E.W(9)`） | `run --backend=c99 --all` | **`C_COMPILE_FAILED`**：非入口模块里的变体构造被标成 `jn_en_8_main_E_*`，与 `jn_en_8_path_m1_E_*` 不兼容 → 本单返工项 R1 | 同待验（C99-2a 遗留，交接单 §3.2 列为本单交付） |
| H05 | `H05_xmod_struct_trait_const_error/` | 跨模块 `struct`/`trait`/`impl`/`const`（`main.jn`）与 `error`（`main_error.jn`） | `run --backend=c99 --all` | C99 两个都通过；jrt 对 `main.jn` 报 unrunnable（基线同样，jrt 既有，与本单无关） | 同待验 |
| H06 | `H06_jni_pair_xmod/` | `.jni`/`.jn` 配对 + 私有同名函数 + 泛型结构体具体实例跨模块 | `run --backend=c99 --all` | 通过 | 通过 |
| H07 | `H07_generic_fn_generic_struct_c99/` | 泛型自由函数收泛型结构体 | `run gp2.jn --backend=c99 --all` | `LAYOUT_UNRESOLVED`（`gp3.jn` 方法形式正常） | 同待验 → 台账 `D400` |
| H08 | `H08_domains/` | 存储域 | `run <f>.jn --backend=c99 --all [--sanitize=address,undefined --rt-audit=alloc]` 与 `run <f>.jn --all` 对拍 | `s1`（10 万次调用含函数级 `new stack`）通过；`g1`（栈上结构体持 `gc` + 回收）通过、`live_allocs=0`；`a2`（`@safe` 失效访问 / 循环 `new stack` + break/continue / 负长度）与 jrt 结论一致 | — |

撤回变异（在 `/tmp` 副本完成，已删除）：

- 撤回函数级 `new stack` 水位回拨：`domains_modules_tests` 10/10 仍通过；`H08/s1.jn` 报 `OUT_OF_MEMORY` → 测试缺口（返工项 R2）
- 撤回复合根登记（`emit_gc.ts` 复合根链入整体跳过）：`domains_modules_tests` 10/10 仍通过；`H08/g1.jn` 报 `gc UAF on DEAD object` → 测试缺口（返工项 R3）

## 返工复核轮新增（报告 [`../2026-12-07_c99_2b_domains_modules_acceptance_rework.md`](../2026-12-07_c99_2b_domains_modules_acceptance_rework.md)）

| 编号 | 位置 | 维度 | 命令 | 待验 `bd623211` 实测 |
| :-- | :-- | :-- | :-- | :-- |
| RW01 | `RW01_shadow_dead_slot/` | 影子栈死槽置 `NULL`（RT-Vol.4 §3.1 第 1 条） | `run <f>.jn --backend=c99 --all --gc-audit=stress` | `s_block`（内层块结束）、`s_move`（`own` 移交给被调后）、`s_loop`、`r06`、`r07`（循环体结束）都报 `GC_AUDIT_DANGLING_ROOT`；`s_drop`、`s_reassign`、`s_call` 通过；jrt 同档位全部通过；上一轮提交 `d41441aa` 同样复现 → 返工项 RR1 |
| RW02 | `RW02_xmod_samename_enum/` | 跨模块同名异源枚举（`m1.E`、`m2.E`、本地 `E`），记录、元组、单元变体，两侧都写 `match` | `run src/main.jn --backend=c99 --all --rt-audit=alloc` 与 `--fn main` | C99 通过，`live_allocs=0`；jrt 通过 |
| RW03 | `RW03_generic_enum_c99/` | 泛型枚举 `Op<T>`（单模块 `genum.jn`，跨模块 `xmod/`） | `run ... --backend=c99 --all` | 都报 `LAYOUT_UNRESOLVED`，基线同样 → 台账 `D401` |
| RW04 | `RW04_shared_copy_consume/` | `String` / `gc` 从字段、下标、形参、元组、可空值拷贝进拥有位置 | `run r05.jn --backend=c99 --all --rt-audit=alloc --sanitize=address,undefined` | 通过，`live_allocs=0`（同一程序加 `--gc-audit=stress` 时，因其中的 `churn` 循环命中 RW01 而失败） |

## 第 2 轮返工复核新增（报告 [`../2026-12-07_c99_2b_domains_modules_acceptance_rework2.md`](../2026-12-07_c99_2b_domains_modules_acceptance_rework2.md)）

| 编号 | 位置 | 维度 | 命令 | 待验 `a2b19937` 实测 | 对照 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| RW05 | `RW05_temp_arg_root/` | `gc` 右值临时值直接作实参（`FnShadowPlan.tempRootByExpr`） | `c1`/`c3`：`run <f>.jn --backend=c99 --fn main --gc-audit=stress`；`e3`：`run e3.jn --backend=c99 --fn main`（默认档） | `sink(mk(9))`（`c1`）、`peek(mk(9))`（`c3`）报 `GC_AUDIT_MISSED_ROOT`；先绑定再传（`c4`）通过；**`e3`（循环内 `pair(mk(i), mk(1))`，`Node` 含 `gc? Node` 字段）默认档报 `gc UAF on DEAD object`**；jrt 全部通过 → 返工项 RR3 | 首轮 `d41441aa` 同样复现；基线 C99 不支持 `gc`（`DOMAIN_DEFERRED_TO_C99_2B`） |
| RW06 | `RW06_nullable_own_move/` | 可空模式绑定 `some(x)` / `some(own x)` 后 `own` 转交 | `run <f>.jn --backend=c99 --fn main [--sanitize=address,undefined]` | `o1`/`o3`（`gc? Node`）报 `gc double release on DEAD object`；`q1`/`q2`（`String?`）ASan `heap-use-after-free`；`o2`/`o4`/`o5`/`q3` 通过；jrt 全部通过 → 台账 `D402` | `q1`/`q2` 基线 1:1 复现；`o*` 基线 C99 不支持 `gc` |
| RW07 | `RW07_shadow_plan_matrix/` | 影子计划综合矩阵（重绑定、移入结构体、闭包捕获、可空模式、形参移交、循环回调、`for`、实参） | `run one_<名>.jn --backend=c99 --fn main --gc-audit=stress`；`d1.jn` 为合并版 | `one_args` 报 `GC_AUDIT_MISSED_ROOT`（同 RW05）；`one_opt` 报 `GC_AUDIT_DANGLING_ROOT`（同 RW06）；其余 5 个通过；jrt 对 `clos` 报不可执行（jrt 既有限制） | — |

撤回变异（`/tmp` 副本，已删除）：注释掉 `emit_stmt.ts` 作用域退出的影子槽置 `NULL` → `domains_modules_tests` 9/10，`D04` 报 `GC_AUDIT_DANGLING_ROOT`（RR1 测试有效）。

## 第 3 轮返工复核新增（报告 [`../2026-12-07_c99_2b_domains_modules_acceptance_rework3.md`](../2026-12-07_c99_2b_domains_modules_acceptance_rework3.md)）

| 编号 | 位置 | 维度 | 命令 | 待验 `6367ade0` 实测 | 对照 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| RW08 | `RW08_gc_guard_reeval/` | 实参 / 方法接收者是“`gc` 右值再取字段”时 KA/KB 守卫的发射 | `run <f>.jn --backend=c99 --fn main`；`L01`/`L07` 加 `--gc-audit=stress`、`--sanitize=address,undefined`；`xmod/` 在子目录根运行 `src/main.jn` | `x_gc`（`add2(mkc(mut cnt, 3).id, 4)`）与 `y_recv`（`mkc(mut cnt, 3).label.len()`）C99 断言 `cnt.len() == 1` 失败，`mkc` 被调用两次；`L01`/`L07`（循环 `add2(mk(i).id, mk(4))`）默认档报 `gc double release on DEAD object`，压力档报 `GC_AUDIT_MISSED_ROOT`；`xmod` 第 6 行 `m1.peekid(m1.mk(i).id, mk(3))` 同样失败，第 4、5 行跨模块临时实参正常；`x_heap`、`x_plain`、`y_for`、`y_arg_direct` 正常；jrt 全部通过 → 返工项 RR4 | 上一轮 `a2b19937` 同样复现；`x_heap`/`x_plain` 基线 C99 通过；基线 C99 不支持 `gc` |
| RW09 | `RW09_temp_field_operand/` | `gc` 右值临时值只被取字段，同一完整表达式内随后再分配 | `run <f>.jn --fn main`；`run <f>.jn --backend=c99 --fn main [--gc-audit=stress]` | `u4`/`u6`/`v03`/`v04`/`t01_binop`/`t11_field_of_temp`/`L03`/`L04` jrt 报 `GC_AUDIT_MISSED_ROOT`；循环版 C99 默认档报 `gc double release on DEAD object`；`u5`/`v02`/`v05`/`v06` 正常 → 台账 `D403` | jrt 漏根在基线 1:1 复现 |
| RW10 | `RW10_temp_pattern_matrix/` | 临时根位置矩阵（栈结构体、元组、嵌套调用、泛型、闭包、if 表达式、`Vec.push`、可空实参、返回结构体、条件、`new gc` 构造、数组）+ D402 其他维度（字段可空、枚举记录 `own`、枚举借用再 `own`、嵌套结构模式 `own`、`match` 带 `null` 臂） | `run <f>.jn` 四档（jrt / C99 默认 / 压力 / ASan） | 17 个全部通过 | — |

撤回变异（`/tmp` 副本，已删除）：`anchorTempRootIfPlanned` 跳过锚定 → `domains_modules_tests` 中 `D04`/`D11`/`D12`/`D13` 编译期报 `GC_SHADOW_PLAN_UNCONSUMED` 变红（闭环守卫有效）。
