# D512 独立验收报告：`jrt` 运行期 `matchRPat` / `rpatCode` 精确匹配切片可变性与 `dyn` 目标并审计剩余 `any` 兜底

- **任务 ID**：`T-20261218-d512-jrt-rpat-slice-dyn`（批次 `B-20261218-red-majors-d512-d516` 第 1 单）
- **验收方**：`claude-acceptance`（2026-12-18）
- **待验提交**：`4bb6bf55`（实现提交 `c730fe2ce`；merge-base `55f2fcc3`，改动 18 个文件）
- **基线对照副本**：`/tmp/jenny_orch_export_GJTqSn`（merge-base，只读）
- **结论**：✅ **已验收**（`PASS_WITH_NOTES`：本单修复合格；fuzz 审计缺陷为已登记基线既有 `D384`，见“需留意事项”）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | **52/52 通过**（E16 规范语料 run 3634/3634；E23 差分健全性缺陷 0/0；E49 C99-0 ABI 单测 27/27，含本单新接入 T27） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 S=108 F=45 T=7 R=214 W=173 K=39 G=13（与实施方自报一致，相对基线净增 0） |
| `impact_scan` | 可比文件 7357 个，预测外变化 **0** 处 |
| fuzz 种子 `387441001` | 健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 1（主控基线重放判 **基线既有**），R5b 0 |
| fuzz 种子 `387441002`（`--gc-fault`） | 健全性缺陷 0 / 0，审计缺陷 0，R5b 0 |
| `formal_check` | 未触发（改动不涉 `formal/`） |

## 2. 验收线复测（临时副本 `/tmp/d512acc/cur`，测完删除）

| 项 | 结果 |
| :--- | :--- |
| `node compiler/tests/c99/d512_jrt_rpat_slice_dyn_tests.ts` | **10/10 通过**（3881 ms） |
| `node compiler/tests/c99/d495_fn_type_impl_overlap_tests.ts` | **11/11 通过** |
| D495 原探针 `run_probes.mjs compiler`（全量） | **141 格，不符 0**；`K01`、`K02`、`K03`、`R11a` 均为 `check=0 诊断 jrt=ok c99=ok`，`R11b` 双端契约违约 `PASS` |
| `node compiler/tools/docs_audit.ts` | 退出码 0 |

实施方自报的上述数字与验收线实测一致。

## 3. 代码审阅与修法性质

| 改动 | 审阅意见 | 修法性质 |
| :--- | :--- | :--- |
| `jrt.ts#matchRPat` `case "s"`：只读切片模式只认 `"[]"` | 唯一匹配定义处收紧。按 `R03 §1.1 第 4 条`（全部泛型类型形参隐式 `¬IsExclusiveView`），`mut []T` 不得作泛型类型实参（`E0515`），所以运行期字典里的 `mut []` 只能出现在 `fn(...)` 形参等合法位置，不会因收紧误伤合法程序；直接接收者 `mut []T` 调 `[]T` trait 方法仍走 `selectMethodForNode` 降级（探针 `H02` 与常驻用例 1 双端通过） | 根本 |
| `ImplPat` 新增一等 `dyn` / `res` 变体（`impl_pat.ts`：`patOfType` / `serPat` / `matchPat` / `unifyPat` / `patVarsOf`） | `dyn` 保留可变模态、`nomName` 跨模块身份与泛型实参；`res` 保留 `ok` 模式与规范化错误域。`matchPatArgs` 只是把原 `case "t"` 的实参循环抽成共用函数，语义不变 | 根本 |
| `gen.ts` 抽取 `dynDictHead` / `refDictHead` / `resDictHead`，`rpatCode`、`dictCode`、`tsDictKeyOf`、`run.ts#sampleDict` 共用 | 发射端和匹配端改成同一个编码函数，`RPat` 删掉 `{k:"any"}` 变体，未知分支发 `{k:"never"}`（失败关闭）。按 `TypeExpr` 的 10 种形态逐一核对：只剩 `TypeConstArg` 落入 `oth`，它由常量实参位单独处理，不会走到类型模式 | 根本 |
| `type_subst.ts`（`matchImplTargetPattern` 比较错误域与 `dyn` 泛型实参；`structuralTypeEqForMatch` / `normPatternKey` / 序列化补 `dyn` 实参）、`type_id.ts`（`heap_mut_dyn` / `gc_mut_dyn` 规范键；`layoutInstKey` 补 `dyn` 实参）、`layout.ts#fallbackTypeKey` | C99 侧原本也把 `heap mut dyn A` 与 `heap dyn A`、`dyn Tr<i64>` 与 `dyn Tr<bool>`、`i64 ! E1` 与 `i64 ! E2` 混为一谈（基线探针 `H03`、`H08`、`H09`、`H20` 的 `c99=FAIL`），属于交接单 §2 第 3、4 步要求的同源补齐 | 根本 |
| `decl_rules.ts#illegalTarget` 增加 `dyn` / `res` | 顶层 `dyn` / 结果类型目标原先归入 `oth` 被拒（`E0516`），新增变体后照旧拒绝，行为不变（常驻用例 8 锁定） | 根本（保持原行为） |
| `decl_index.ts` `walkP` 增加 `ok` 键、`hasProj` 进入 `TypeDyn.target.segArgs` | `IT-1(a)`：`impl<T> W<T ! E1>`、`impl<T> W<gc dyn Tr<T>>` 中的 `T` 确实出现在目标里，基线因 `oth` 不透明而误报 `E0516`，现在按规范放行；`IT-1(c)`：投影仍报 `E0516`（探针 `H18`、`H19`） | 根本 |

未发现平行表、按语法形状特判或临时措施。`patch_census` 7 项指标都没有净增。

## 4. 五维留出探针（`docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp`）

运行：`node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --file=docs/tests/2026-12-18_d512_jrt_rpat_slice_dyn_acceptance_probes/cases.jnp`

探针重点覆盖常驻用例没有覆盖的**约束泛型 `g<U: Tag>(w: U)` 经运行期字典分派**这条路径，`impl` 一律逆序书写。

| 编号 | 维度 | 内容 | 待验 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| H01 | 本地 | `fn([]i64)` / `fn(mut []i64)` 及嵌套 `(…, i64)?`，约束泛型分派 | ✅ | ✅ |
| H02 | 本地 | `W<[]i64>` / `W<[]bool>` 分派；`mut []i64` 直接接收者调 `[]i64` trait 方法不误伤 | ✅ | ✅ |
| H03 | 本地 | `heap dyn A` / `heap dyn B` / `heap mut dyn A` / `gc mut dyn A` / `gc dyn A` | ✅ | jrt FAIL / c99 FAIL |
| H04 | 本地 | `dyn Tr<i64>` / `dyn Tr<bool>` 固定实参 + `impl<T> … gc dyn Tr<T>` 绑定 | ✅ | E0516/E0339（误拒） |
| H05 | 本地 | `i64 ! E1` / `! E2` / `! (E2\|E1)` 换序 / `!` | ✅ | E0339/E0515（误拒） |
| H06 | 本地 | `handle` / `handle(own)` / `gc` / `gc(weak)` 约束泛型分派 | ✅ | jrt FAIL |
| H07 | 成员导入 + 同名异源 | `m1.A` 与 `m2.A` 两个同名 trait 的 `heap dyn`，`import pk.m1.{A}` 成员导入 | ✅ | E0339/E0515（误拒） |
| H08 | 模块限定 | `heap [mut] dyn m.Tr<i64>`、`bool ! m.E1` / `! m.E2` | ✅ | jrt FAIL / c99 FAIL |
| H09 | 配对 `.jni`/`.jn` | 切片可变性 + `mut dyn` 契约分派（合法调用） | ✅ | jrt FAIL / c99 FAIL |
| H10 | 配对 | `heap mut dyn A` 契约违约必须触发 | ✅ fault | jrt 串到别的实现 |
| H11 | 配对 | `fn(mut []i64)` 契约违约必须触发 | ✅ fault | jrt 串到别的实现 |
| H13 | 本地 | `impl<T> Tag for W<T ! E1>` / `W<T ! E2>` 泛型绑定 | ✅ | E0516（误拒） |
| H16 | 不相交 | `impl<T> W<T ! E1>` 与 `impl W<i64 ! E1>` → `E0317` | ✅ | E0516 |
| H17 | 不相交 | `impl<T> W<heap dyn Tr<T>>` 与 `impl W<heap dyn Tr<i64>>` → `E0317` | ✅ | E0516 |
| H18 | IT-1(c) | `dyn Tr<T.Item>` 投影 → `E0516` | ✅ | ✅ |
| H19 | IT-1(c) | `T.Item ! E1` 投影 → `E0516` | ✅ | ✅ |
| H20 | 不相交 + 非线性 | `Pr<T,T>` 与 `Pr<heap dyn A, heap mut dyn A>`、`Pr<i64!E1, i64!E2>` 共存 | ✅ | jrt FAIL / c99 FAIL |
| H21 | 无匹配 | `W<heap mut dyn A>` 不得命中仅有的 `impl W<heap dyn A>` → `E0339` | ✅ | ✅ |

**合计：待验 18 格不符 0；基线 18 格不符 13。**

## 5. 撤回变异（验收线自行设计，临时副本上逐刀执行）

每刀运行常驻套件 `d512_jrt_rpat_slice_dyn_tests.ts` 与上述留出探针：

| 刀 | 撤回内容 | 常驻套件 | 留出探针 | 结果 |
| :--- | :--- | :--- | :--- | :--- |
| A1 | `matchRPat` 只读切片模式恢复同时接受 `mut []` | 用例 1、5 失败 | H11 失败 | 击杀 |
| A2 | `rpatCode` 的 `dyn` 头丢掉可变模态 | 用例 2、3、4 等失败 | H03、H08、H09、H10、H20 失败 | 击杀 |
| A3 | `matchRPat` `case "dyn"` 不比较泛型实参 | 用例 4 失败 | H04 失败 | 击杀 |
| A4 | `dictCode` 结果类型错误并集退化为 `AnyError` | 用例 6、9 失败 | H05 失败 | 击杀 |
| A5 | `type_id.ts` 撤回 `heap_mut_dyn` 规范键（C99 侧） | 用例 2、4 失败 | H03、H08、H09、H20 失败 | 击杀 |
| A6 | `type_subst.ts#matchImplTargetPattern` 不比较错误域（C99 侧） | 用例 6 失败 | H05、H08、H20 失败 | 击杀 |
| A7 | `rpatCode` 引用构造器丢掉 `params` | 用例 7 失败 | H06 失败 | 击杀 |

**7/7 击杀（100%）**。实施方自报的 5 刀（M1–M5）验收线没有逐刀复跑，撤回变异结论以本表为准。

## 6. 台账核对

- `D512`：实施方只把总览行状态由“开放”改为“待验收”，并在状态轨迹末尾追加子项；没有改写既有内容。本次验收追加“已验收（根本）”，总览行状态改为“已验收”。
- fuzz 审计缺陷（种子 `387441001`，`E0345/E0345-P105.jn` 去掉类型标注，`GC_AUDIT_MISSED_ROOT … scope[3].o`）与台账 **`D384`**（开放，Minor，检查器已拒的变异体在 fuzz 绕过检查器强跑）逐字吻合，主控基线重放也判为基线既有。只在本报告引用，不重复登记，也不计入健全性缺陷。

## 需留意事项（告知）

1. fuzz 种子 `387441001` 报的 1 个 GC 审计缺陷就是已登记的基线既有条目 `D384`（检查器已拒的变异体被 fuzz 强跑），与本单无关，仍开放。
2. 本单除修 `jrt` 外，还同源修了 C99 与检查器两侧的同类区分缺口：C99 原把 `heap mut dyn A` / `heap dyn A`、`dyn Tr<i64>` / `dyn Tr<bool>`、`i64 ! E1` / `i64 ! E2` 混为一谈（基线 `c99=FAIL`）；检查器原对 `impl<T> W<T ! E1>`、`impl<T> W<gc dyn Tr<T>>`、跨模块同名 trait 的 `dyn` 目标、错误并集目标误报 `E0516` / `E0339`。现在这些都按 `R03 §1.5 IT-1(a)(g)`、`IT-2`、`IT-4` 放行或报 `E0317`，属于**接受集合扩大**（规范本来就允许），合入后相关写法会开始通过检查。
3. 运行期字典头有变化：结果类型由 `Result` + `[ok, err]` 改为 `Result!<错误键>` + `[ok]`；`dyn` 头带上 `mut ` 前缀和泛型实参。仓内没有别处依赖旧的 `"Result"` 头（已 grep 核实），`regress` 52/52 通过。
4. D495 原探针文件里的 `K01`–`K03`、`R11a` 仍标为 `known:D512`，不计失败，所以那份脚本对本单没有回归保护力；回归保护靠常驻 `E49` T27（`d512_jrt_rpat_slice_dyn_tests.ts`）和本报告的留出探针。
5. `docs/plan/todo.md` 里对应的是批次级待办（`D512` → `D516` 两单），批次还没完成，这次没有勾选。

## 流程摩擦

无
