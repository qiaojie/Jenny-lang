# 独立验收报告：T-20261212-s3-spin-2-generic-pred-mask（`P-30` 切片 2 / `S3-Spin-2`）

- **验收方**：`claude-acceptance`（2026-12-13）
- **验收对象**：`3ab947d5`（相对 merge-base `54cb428a`，改动 66 个文件；验收 worktree 起点 `77a042b6` 仅多主控登记 fuzz 种子的文档提交）
- **交接单**：[`docs/handoff/T-20261212-s3-spin-2-generic-pred-mask.md`](../handoff/T-20261212-s3-spin-2-generic-pred-mask.md)
- **任务日志**：[`docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md`](../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md)
- **留出探针目录**：[`2026-12-13_s3_spin_2_generic_pred_mask_probes/`](./2026-12-13_s3_spin_2_generic_pred_mask_probes/)
- **结论**：**已验收**（附告知项：新登记基线既有缺陷 `D472`；不计入本单健全性缺陷）

---

## 1. 门禁事实（主控在导出副本上实测，直接采用，未重跑）

| 项目 | 实测 |
| :--- | :--- |
| `regress --full --fast` | 50/50 通过（复用 PREFLIGHT 在 `38278bfa` 的实测，其后只改回归不读的路径；`E16x --full --fast` 本次实跑：3376 条 × 2 遍 + CLI 壳 16 条，差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=101(+1) F=42 T=5 R=214 W=165(+2) K=33 G=13` |
| `impact_scan` | 可比文件 9532 个，预测外变化 0 处 |
| 新种子 fuzz | `418049001`：退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | `418049002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT `4ddfd401` 判定） |
| 关键分项 | `E9` spin_if 31 项通过；`E16` 3354/3354；`E19` tsc 0 错；`E34` capability 跳过 0；`E36` 冲突 0；`E43` 0 违规；`E48` 18/18（含 `32bit_ST1/ST0`、`gc32_*`）；`E49` 19/19；`E50` Clang `82/4/0/0` + GCC 通过 |

### 1.1 实施方数字核对

| 实施方所报 | 核对结论 |
| :--- | :--- |
| `regress` 50/50、`E16` 3354/3354、`E48` 18/18、`E49` 19/19、`E50` `82/4/0/0` | 与主控事实块一致 |
| 日志 §4 第 1 条 `patch_census` `S=101(+1) … W=165(+2)` | 与主控事实块一致；验收线在 `/tmp` 副本复跑定位：S+1 为 `verify/borrow_cfg/build.ts` 新 `SpinExpr` 分支构造 `kind: "branch"` 字面量（构造而非按形状分派），W+1 `backend/js/gen.ts#spinPredCondJs`、W+1 `verify/decl_check/check.ts#checkSpinPredCond`（新语法 `T is` 条件子树的遍历入口） |
| 日志 §4 第 6 条“增量 `patch_census` 合计 `S=0 … G=0`” | **与第 1 条及事实块矛盾**（实测为 S+1 / W+2）；判为笔误或参数传错，不影响结论，记入告知项 |
| 32 位“`bits32_native=NATIVE_OK`，64/32 位原生双档实测” | 验收线实测本机 `clang -m32` / `gcc -m32` 均可编链运行（`sizeof(void*)==4`），第 0 步核对补充“本机没有 32 位工具链”的前提有误，实施方更正成立；验收线另用 `--target-bits=32` 跑 C99 + jrt 的 31 类型全掩码矩阵，与 64 位逐格相同 |
| 实施方 fuzz `418049000`、撤回变异 M1–M6 | 种子已登记于批次 `fuzz_seeds.json`；变异未逐刀复现，验收线另做 4 刀独立变异（§3），全部击杀 |

---

## 2. 留出探针（五维 + 运行期对拍）

运行方式：`compiler/` 下 `node src/jenny.ts check|run <文件>`；C99 端 `run --backend=c99 --all [--sanitize=asan,ubsan,lsan | --rt-audit=alloc]`；`vr.sh` 是三步合跑的便捷脚本（`JC` 指向 compiler 目录）。

### 2.1 维度 1：本作用域直接声明（所有权精化正反例，`own/`）

| 编号 | 构造 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| `n1_other_param` | `fn f<T, U>`，`T is TrivialCopy` 分支内对 `own y: U` 二次 `own` | E0201（精化不得泄漏到 `U`） | E0201 ✅ |
| `n2_or_no_refine` | `spin.target_os == "linux" \|\| T is TrivialCopy`（左常量真 → 静态选中 then，T 不精化） | E0211 | E0211 ✅ |
| `n3_or_pred_pred` | `T is TrivialCopy \|\| T is SharedValue`（析取真分支取交集为空） | E0211 | E0211 ✅ |
| `n4_and_false_side` | `T is TrivialCopy && T is NeedsDrop` 的 else 臂复制 | E0211（合取假分支取交集） | E0211 ✅ |
| `n5_loop_else` / `p5_loop_then` | 循环内反复 `own x`：else 臂 / TrivialCopy 臂 | else 报 E0201 回边；then 臂放行且 jrt 断言 `i64→3, String→1` | ✅ / ✅（C99 `live_allocs=0`） |
| `n6_join_after` / `p6_join_after_trivial_moves` | else 臂消费后汇合再 `own` / TrivialCopy 臂“消费”后汇合再 `own` | E0201 / 放行，`i64`、`String`、`heap i64` 三实例运行通过 | ✅ / ✅（C99 `live_allocs=0`） |
| `n7_closure_capture` | `T is UniqueMove` 分支复制 | E0211 | ✅ |
| `n8_nested_else_chain` | `SharedValue` → `else @spin if !(T is TrivialCopy)` → `else` 链 | 只在中间臂（5:20）报 E0211，末臂累积精化放行 | ✅ |
| `n9_after_branch_no_leak` | 无 else 的精化分支之后再复制 | E0211（离臂撤回精化） | ✅ |
| `n10_view_return` | `T is UniqueMove` 两臂 `return x`（只读形参） | 与基线 `fn f<T>(x: T) -> T { return x }` 一致（零诊断） | ✅ |

### 2.2 维度 2 / 3 / 5：成员导入、模块限定、类型别名与 `.jni` 配对（`pair/`）

包 `case`：`lib.jni` 声明 `pub fn g<T>(own x: T) -> i64` / `pub fn h<T>(own x: T) -> T`，`lib.jn` 实现体用 `@spin if`（含 `!(!(T is TrivialCopy) || T is UniqueMove)` 德摩根嵌套）；`case.jn` 用成员导入 `import case.lib.{g}`、模块限定 `lib.g<String>`、类型别名 `type Alias = i64` 调用。

- jrt：蓝图测试 `pair` 通过（`q1..q6 = 1,2,3,1,3,9`）；C99：`--sanitize=asan,ubsan,lsan` 6/6 通过、`--rt-audit=alloc` `live_allocs=0`。
- 首版 `h` 写 `!(T is UniqueMove) && !(T is SharedValue)` 时报 E0211——非独占且非共享**不蕴含** TrivialCopy（视图三位皆 0），保守拒绝正确。

### 2.3 维度 4：同名异源与遮蔽、非法目标与谓词（`names/`）

| 编号 | 构造 | 实测 |
| :--- | :--- | :--- |
| `a1` / `a2` | 局部 `val T: i64` 遮蔽 vs 改名 `k` | 遮蔽版 E0316 + E0344；改名版零诊断（除 E0316 外结论一致 ✅） |
| `a3` | `fn f<U>(T: i64)` 形参名 `T` | E0344 ✅ |
| `a20` | 闭包形参名 `T` | E0316 + E0344 ✅ |
| `a19` | `impl<T> S<T>` 的方法层 `k<U>` 查 `U` | 零诊断，jrt 断言 `k<i64>=1, k<String>=0` 通过，C99 `live_allocs=0` ✅ |
| `a4` / `a5` / `a22` | `core.TrivialCopy` 限定名 / 别名到用户 trait / 带载荷模式 | E0344 ✅ |
| `a6` / `a8` / `a21` | 常量形参 `N` / 具体类型名 `P` / 值变量 `x` | E0344 ✅（`a6`、`a21` 文案写成“已被局部值绑定遮蔽”，见告知项） |
| `a7` | `Self is TrivialCopy` | 解析期 E0105（`Self` 不是表达式，R14 文法所致；R19 §2.4 已写明） |
| `a9` / `a10` | 普通 `if T is …` / 非泛型函数 | 维持基线 E0347（+E0343）/ E0347 ✅ |
| `a11` / `a12` | 顶层声明位 / `[N]T` 长度 | E0344 ✅ |
| `a13` | `(T is TrivialCopy) == true` | E0344 ✅ |
| `a14` / `a15` / `a17` / `a18` | 值位两臂不合一 / 值位缺 else（只报 1 次）/ 反分支未声明名 / 分支内未约束方法 | E0345 / E0345×1 / E0347 / E0339 ✅ |
| `a23` | 运行期 `if` 条件位嵌值位 `@spin if` | 零诊断，jrt 与 C99 同为 `k1=10`（见 `rt/`） ✅ |
| `b1` | `T is TrivialCopy && false`（右常量） | then 臂仍全检报 E0347（右常量不裁剪）✅ |
| `b2` | 右侧平台原子 / 左侧平台原子 + then 臂未声明名 | 默认 linux 零诊断、`--target-os=windows` 报 E0347；jrt 与 C99 同为 0 ✅ |
| `b3` | `T is TrivialCopy && sizeof<T>() == 8` | 被求值侧 E0109 ✅ |

### 2.4 运行期双端对拍（`rt/`、`xcheck/`、`h02`）

| 编号 | 内容 | 实测 |
| :--- | :--- | :--- |
| `h02_nested_dict` | 运行期组合字典：`code<Wrap<T>>`、`code<Vec<T>>`、`code<heap T>`、`code<T?>`、`fwd<gc Node>` | jrt 断言 10 格全过（对照组改错一格即 fail）；C99 值 `225/108/540/106/106/540/225/108/225/108` 一致 |
| `xcheck/gen.jn` | 31 种类型的 TrivialCopy/SharedValue/UniqueMove 分流 vs 同类型具体函数 `val a = x; val b = x` 的检查结论 | 分流 1（平凡）/2（共享）的 20 类具体函数全部接受；分流 3（独占：`D`、`heap`、`handle(own)`、`InlineBuf`、`Vec`、`AnyError`、`heap dyn`）的 7 类具体函数全部报 E0211；视图 4 类（`fn`、`dyn`、`[]i64`、`str`）三位皆 0 不精化——**谓词位与所有权层存储分类逐类一致**，精化不放过具体实例会拒的复制 |
| `xcheck/mask.jn` | 同 31 类型完整 10 位掩码 | jrt == C99（64 位）== C99（`--target-bits=32`），与任务日志 §4 真值表一致 |
| `rt/r1a`、`r1b` | `SharedValue` 臂两次复制后三次入 `Vec`（`String`、`gc Node`）、`TrivialCopy` 臂闭包捕获、运行期 `if` 条件嵌 `@spin if`、值位 `never` 吸收 | jrt 断言全过；C99 ASan/UBSan/LSan 6/6、`live_allocs=0` |
| `rt/r8_dyn_impl` | `impl<T> Tag for W<T>` 经 `dyn Tag` 与 `X: Tag` 泛型间接调用、`W<W<String>>` 嵌套 | jrt/C99 同为 `123`、`12`，`live_allocs=0`（IT-9 匹配点绑定字典 ✅） |
| `rt/r6`、`r7` | 同程序 `Vec<gc Node>` + `Vec<heap i64>` | **C99 编译报 `redefinition of '__jn_vec_void__with_cap'`；merge-base 基线同样复现，与 `@spin if` 无关 → 新登记 [`D472`](../ledger/compiler.md#d472)** |

---

## 3. 撤回变异（`/tmp/acc_mut` 副本，每刀只动一处，测完还原并删除）

| 刀 | 变异 | 结果 |
| :--- | :--- | :--- |
| M1 | `extractSpinPredRefinements`：`!` 不再翻转真假 | 击杀：`spin_if_tests` #5 断言失败（`W0203, E0211, E0211` ≠ `[]`）、`E0211-P30` 失败 |
| M2 | `IsTestExpr` 在假分支也授予精化（不健全方向） | 击杀：`E0201-N87`、`E0201-N88` 缺 E0201，`E0211-N129`、`E0211-P30` 失败，`spin_if_tests` 失败 |
| M3 | C99 `emitSpinIfExpr` 反转选中分支 | 击杀：`E50 G8:spin_if:generic_pred_matrix` 首分叉 `m_i64` jrt=225 vs c99=798；`generic_own_join_and_gc` 报 `double free`、活块审计未清零 |
| M4 | `checkSpinPredCond` 去掉“被局部值绑定遮蔽”判定 | 击杀：`E0344-N20` 缺 E0344；`spin_if_tests` “局部值遮蔽 T 时应报 E0344” 断言失败 |

M3 同时说明：C99 若误选分支，`TrivialCopy` 臂的复制会直接造成双重释放；现有 E50 矩阵与非对称 `own` 用例确实锁住了“选中分支 = 精化前提”这一健全性纽带。

---

## 4. 修法性质独立判定

| 修复项 | 唯一定义处 | 判定 |
| :--- | :--- | :--- |
| 10 位位序、`computePredMask`（失败关闭返回 `null`）、`evalSpinGenericCond`、`extractSpinPredRefinements`、`isRetainedGenericSpinIf` | `sema/predicates.ts` | **根本**：前端、jrt（经 `typeQuery.predMask` 注入）、C99（`mono.ts` / `emit_expr.ts`）共用同一函数，无平行谓词表；§2.4 实测三端逐类一致 |
| 混合条件左常量短路、保留泛型 `SpinExpr`、零残留断言 | `sema/spin_prune.ts` | **根本**：只按 R19 §2.3 四条左常量规则，右常量不裁剪（`b1` 实测） |
| 名字解析与 `E0344` 拦截 | `resolve/resolver.ts` + `decl_check/check.ts#checkSpinPredCond` | **根本**：按作用域与类型形参集合判定，非裸名字符串特判（`a1`–`a8`、`a19`–`a21` 实测） |
| `exprShellOf` 统一控制流壳 | `decl_check/type_utils.ts` | **根本**：复用既有 `synthShell` / `collectShell`，未开平行定型路径 |
| `ty_coverage` 豁免 | `verify/ty_coverage.ts#collectSpinPredTargets` | **根本**：按结构只免 `IsTestExpr.target`，符合第 0 步补充 #3 |
| 分支所有权精化 | `borrow_cfg/build.ts`（`spinRefinements`）+ `ownership/context.ts`（`refinedBoundsStack`、`bindingStorage`） | **根本**：精化经现有 `typeParamBounds` / `viewScope` 通道进入既有 `storageClass`，6 处 `b.storage` 读取统一走 `bindingStorage`，进出臂 `try/finally` 成对；未新增第二套存储分类 |
| 降级遍历器跳过条件 | `lower/{mono,cleanup,gc_roots,gc_guards}.ts` 统一调 `isRetainedGenericSpinIf` | **根本**；`gc_roots#exprMayHitSafepoint` 原先对 `SpinExpr` 恒 `false`，现递归两臂 |
| `rt_core.h` 槽 10 + 偏移断言 | `runtime/c99/rt_core.h`、`lower/layout.ts`、`test_rt_core.c` | **根本**（零膨胀由 `_Static_assert` 锁死） |
| `gen.ts dictCode` 补 `raw`、`jrt nameStorage` 显式 `raw` | `backend/js/gen.ts`、`runtime/jrt.ts` | **根本**（第 0 步核对放行的连带修复） |
| patch_census 增量 S+1 / W+2 | 见 §1.1 | 均为新语法节点的正当遍历或构造，不是按形状特判的补丁；条件子树（`IsTest`/`!`/`&&`/`||`/布尔字面量）现有 6 个各司其职的小遍历（求值、JS 生成、定型、精化、合法性、覆盖），真值（位表与掩码）只有一处，记为维护提醒 |

新增 `// TEMP(` 标记：0；R15 临时措施表无新增。

## 5. 第 0 步核对补充落实情况

| 补充项 | 落实 |
| :--- | :--- |
| 1. p03/p04 维持第一类零诊断，泛型反例另补 | ✅（`E0345-N456/N457`、`E0347-N50`、`spin_if_tests` #4；验收探针 `a14`/`a15`/`a17`） |
| 2. `E0109-N23` 改为被求值侧 `sizeof<T>()`；R19 §2.3 / §4 删除 `T is <Pred>` | ✅ |
| 3. `ty_coverage` 按结构豁免 + 放宽变异 | ✅（实施方 M5；代码核对为结构判定） |
| 4. 精化范围限 TrivialCopy/SharedValue，R03 §4.1 不改窄，登记 `D468` | ✅ |
| 5. 右常量不吸收裁剪 | ✅（`b1`） |
| 6. `computePredMask` 失败关闭 | ✅（返回 `null`，`mono` / C99 / jrt 分别映射 `LowerUnsupportedError` / `C99CodegenError` / `Unrunnable`） |
| 7. 降级遍历器统一跳过条件 | ✅（4 个遍历器统一 `isRetainedGenericSpinIf`） |
| 8. C99 选中分支复用 `emitIfExpr` 骨架、非对称 `own` 双向 E50 + ASan | ✅（`generic_own_join_and_gc`；验收探针 `p6`、`r1a/r1b` `live_allocs=0`） |
| 9. 触点补列与口径补记（`safe_scope` → `D469`、`rt_core.h` 注释、R03 IT-9、`.pred_mask` 初始化器不适用、值位缺 else 只报 1 次） | ✅ |
| 10. 探针维度补充（闭包、`impl<T>`、trait 默认体、`Self`、遮蔽、嵌套 else 链、`dyn`/函数值） | ✅；`Self is …` 实为解析期 E0105（R14 文法所致，不可在车道 C 改前端），R19 §2.4 已如实写明，偏离补充要求的 E0344 但不涉及新语义 |
| 11. `handle(own)` 偏差登记台账 | ✅ `D470` |
| 12. 32 位覆盖口径 | 补充前提有误（本机有 `-m32` 工具链）；实施方实测与验收线复核均成立，32 位档计为已覆盖 |

---

## 6. 台账与提案收尾

- 本单**不关闭**任何既有台账条目；实施方新登 `D468`、`D469`、`D470` 维持“开放”，不追加验收标记。
- 验收线新登 [`D472`](../ledger/compiler.md#d472)（基线既有，C99 `Vec` 辅助函数前缀按 C 类型名撞名，`r6`/`r7` 复现，merge-base `54cb428a` 1:1 复现）。
- `P-30` 只落地切片 2：提案卷首 2026-12-13 状态行与提案总表该行状态栏追加“本单部分已验收”。
- `docs/plan/todo.md` 无本单 `- [ ]` 待办行，不改。

## 需留意事项（告知）

1. **新登记 `D472`（基线既有，🟡 Minor）**：C99 后端同一程序同时实例化 `Vec<gc Node>` 与 `Vec<heap i64>` 时 `__jn_vec_void__*` 重复定义，整程序 C 编译失败（失败关闭、无运行期违例）；与 `@spin if` 无关，不计入本单健全性缺陷。
2. **`Self is TrivialCopy` 报 E0105 而不是 E0344**：解析期就拒绝，原因是 `Self` 在 R14 文法里不是表达式；R19 §2.4 已写明。若希望统一为 E0344，需要车道 B 改前端。
3. **诊断文案小瑕疵（不影响诊断码）**：对常量形参 `N`、值变量 `x` 报 E0344 时文案是“已被局部值绑定遮蔽”；`sizeof<T>()` 的 E0109 文案仍写“R19 §2.6，留待 S3-Spin-2”（基线旧文案，本单落地后已过时），新代码注释也引了不存在的“R19 §2.7”。可并入后续清债。
4. **实施日志一处数字自相矛盾**：§4 第 6 条写增量 `patch_census` 全 0，与同节第 1 条及主控事实（S+1 / W+2）不符；以主控实测为准。
5. **32 位口径更正**：本机 `clang -m32` / `gcc -m32` 可用，第 0 步补充 #12 的“无 32 位工具链”前提有误，E48/E49/E50 的 32 位原生档已实测覆盖。
6. **维护提醒**：`T is` 条件子树现有 6 个小遍历（求值、JS 生成、定型、精化、合法性、覆盖），真值只有一处；后续扩谓词或扩条件形态时须同步 6 处，可考虑收敛为一个共用访问器。

## 流程摩擦

无
