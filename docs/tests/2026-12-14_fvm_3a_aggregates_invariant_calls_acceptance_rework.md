# FVM-3a 第 2 轮返工复核报告（Q1 决策 A 落地后）

- **任务 ID**：`T-20261214-fvm-3a-aggregates-invariant-calls`（批次 `B-20261214-fvm-3a`）
- **验收线**：`claude-acceptance`（2026-12-14，第 2 轮返工复核）
- **验收对象提交**：`dd3931b4`（合并基准后的提交，merge-base `1abf6583`）；返工代码提交 `9314e14f4` + `6c0ff93f7`
- **用户决策**：Q1 选 A（[决策单](../orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md)）——放宽本单文件边界，把“类型的 `==` 是否由用户提供”下沉到中立层，`verify/decl_check` 与 fv 共用一份
- **前序报告**：[首轮](./2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md)、[第 1 轮复核](./2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)
- **留出探针**：[`2026-12-13_fvm_3a_aggregates_invariant_calls_probes/`](./2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)（本轮新增 Q01～Q03）
- **结论**：**已验收**（本单健全性缺陷清零；fuzz 的 1 条类型缺陷是基线既有的测试工具假阳性，已在 `D364` 追加实例）

---

## 1. 结论摘要

返工按用户选定的方案 A 做成了结构性修复：新建中立层 `compiler/src/sema/user_eq.ts`，里面的 `enumerateImplProviders` 是编译器唯一一份“每个 impl 提供哪些方法和算符”的枚举（含 impl 写出的成员、trait 默认体织入、`.jni` 桩 `@operator` 回退）。检查器 `decl_index.ts` 改为调用它（通过回调注入原来的 `inherentCover` 过滤，行为不变）；fv 也调用它，但省略 `inherentCover`，得到更保守的“有用户 `==` 的类型头”集合，再按 `R03 §1.2` 第 2 条递归检查聚合体全部分量。fv 自建的 `eqImplDecls` 扫描已删除。

实测：前两轮全部缺陷探针（H01、H01b、R01、R02 `o2`、R03 `tup`/`opt`）现在都失败关闭；本轮新增的跨模块、配对 `.jni`/`.jn`、同名异源、泛型 impl、`D477` 遮蔽形态探针也都符合预期，且没有误杀不带用户 `Eq` 的类型。3 刀新增撤回变异全部被击杀。

---

## 2. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | ✅ 50/50（`E16` 3505 条 run 3483/3483；`E19` tsc 0 错误；`E37` 9/9；`E40` 105 文件 0 绕过；`E43` 155 文件 0 违规） |
| `E16x --full --fast` | ✅ 3505 条 × 2 遍差异 0 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S=108 F=45 T=7 R=214 W=171 K=39 G=13`（相对新 merge-base `1abf6583`；与前几轮数字不同是因为基准已换） |
| `impact_scan` | 可比文件 10122 个；预测外变化 **0** |
| 新种子 `fuzz` | 种子 `382505002`，退出码 1：健全性缺陷 0（内存）/ **1（类型）**；GC 审计 0；R5b 0。主控基线重放：**基线既有 1 / 本单新引入 0**（见 §6） |
| `fuzz --gc-fault` / `formal_check` | 未跑（未触及对应路径） |

提醒：`regress` 与 `fuzz` 都不经过 `jenny verify`，fv 健全性以下面的双层套件、留出探针与撤回变异为准。

### 2.1 验收线复测（待验树，`compiler/` 下 `node tests/fv/run_tests.ts`）

| 项 | 实施方自报 | 验收实测 |
| :-- | :-- | :-- |
| 纯 Node 单元套件 | 13/13 | **13/13** |
| 真实 Z3 健全性套件 | 45/45 | **45/45**（Z3 5.4.1） |
| 非线性乘除目标 | 5（4/1/0） | 同（耗时 1130ms） |
| 新旧 `decl_index` 对拍（补充 C） | 4563 份文件，`explicitEq` / `opCands` / `memberCands` / `memberAll` 差异 0 | 未重跑（一次性导出副本对拍）；主控 `regress` 50/50、`E16x` 差异 0、`impact_scan` 预测外 0 与之相互印证 |

---

## 3. 合并解冲突清单

本轮验收前由验收线合并最新基准 `develop`（`1abf6583`），合并提交 `dd3931b4`。

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `docs/ledger/compiler.md` | 总览表与条目详情各 1 处：基准新增 `D476`（C99 `for own` 提前退出泄漏，来自 `T-20261214-p23b-p39-2-iter-fn-into-iterate`），本单新增 `D477`（`IT-4` 固有遮蔽三方分歧）与 `D478`（`const_eval.ts` 第三份 `explicitEqTypes`），双方都追加在 `D475` 之后的同一位置 | 三个编号都由 `ledger_seq.ts` 领取，不撞号；取双方并集，按编号顺序 `D476`、`D477`、`D478` 排列，内容一字未改。合并后四大一致性检查、tsc、fv 双层套件（单元 13/13、Z3 45/45）、`lower_import_guard`、`state_guard` 全部通过 |

---

## 4. 返工项逐项复核

| 项（Q1 决策 A 与第 0 步补充 A～D） | 复核结果 | 证据 |
| :-- | :-- | :-- |
| 判定下沉到中立层，检查器与 fv 共用 | ✅ | `sema/user_eq.ts#enumerateImplProviders` 是唯一枚举实现；`decl_index.ts` 删掉原有内联枚举（净减约 50 行）改为调用；`fv/adt.ts` 调 `buildConservativeUserEqHeads` |
| 删除 fv 自建 `eqImplDecls` | ✅ | `fv/adt.ts` 中 `eqImplDecls`、`typeExprContainsUserEq`、`virTypeContainsUserEq` 已删除 |
| 补 R02 / R03 Z3 锁 | ✅ | 新用例“Q1 健全性锁 R02/R03”“R1（D477 保守防线）四形态”“R5 跨模块”；撤回枚举载荷递归（V10）或 `T?` 内层递归（V11）都会让它们变红 |
| 补充 A：`constPrivateExplicitEq` 不动 | ✅ | `decl_index.ts` 该段未改，收敛工作登记为 `D478` |
| 补充 B：fv 侧 pairKey 偏保守、U1 单元锁 | ✅ | `fvPairKey` 用 `modKey | trait | blueprintImplTargetKey | 类型形参与约束`；U1 单元锁在撤回 `.jni` 桩回退（V12）后变红 |
| 补充 C：检查器等价对拍 | ✅（采信实施方对拍 + 主控门禁印证） | 见 §2.1 |
| 补充 D：撤回“传入导入模块 `.jn`”必须击杀 | ✅（实施方 M10 自报击杀；验收线另做 V10～V12） | 见 §5 |
| 前轮锁保留 | ✅ | H01/H01b、构造点专属锁、V4/V7 对应用例均在 45/45 中 |

---

## 5. 撤回变异（`/tmp` 副本，每刀一处，跑 `node tests/fv/run_tests.ts`）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| V10 | `typeTreeContainsUserEqHead` 遇到枚举直接返回“无用户 Eq”（不递归载荷） | ✅ 击杀：单元 12/13（`FC-…/自定义Eq` 矩阵），Z3 43/45（H01/H01b 锁、R02/R03 锁） |
| V11 | `T?` 不递归内层 | ✅ 击杀：单元 12/13，Z3 42/45（H01/H01b、R02/R03、R1 四形态） |
| V12 | 关闭 `.jni` 桩 `@operator` 回退（U1） | ✅ 击杀：单元 12/13（“双视图分流（D477）及 U1”） |

---

## 6. 留出探针（本轮新增）与 fuzz 缺陷核查

| 编号 | 维度 | 构造 | 实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| Q01 | ② 成员导入 ③ 模块限定 ④ 别名 | 兄弟模块 `case.a` 定义带默认体 `@operator("==")` 的 trait 和 `impl AlwaysEq for B {}`；入口测 `(a.B, i64)`、别名 `AB?`、导入 trait 给本地 `C`、泛型 `impl<T> a.AlwaysEq for G<T>`、`D477` 形态 `D`（默认体 + 固有同名 `eq`）；另放无用户 Eq 的 `a.Plain` | `m1..m5` 全部 `FV_UNSUPPORTED_CONSTRUCT`，jrt 对应 5 个驱动全部 ensures 违例；`a.Plain` 的 `m6` 证毕，jrt pass | ✅ |
| Q02 | ⑤ `.jni`/`.jn` 配对 | `.jni` 写固有 `@operator("==")` 桩、`.jn` 实现省略属性（U1）；`.jni` 声明 `impl Eq for E` 桩、`.jn` 实现 | `(B, i64)` 与 `E?` 都失败关闭；jrt 均违例 | ✅ |
| Q03 | ④ 同名异源 | 导入的 `a.B` 有 `impl Eq`，本模块另有同名无 Eq 的 `B`（另在临时目录测了反方向：本地 `B` 有 Eq、`a.B` 无） | 两个方向都只拒绝有用户 Eq 的那一个，另一个证毕且 jrt pass | ✅ 不误杀、不漏判 |
| 回归 | ① 本地 | 前两轮 H01、H01b、R01、R02、R03 | 全部失败关闭（不支持 1 / 3 / 5 / 4 / 3） | ✅ |
| 回归 | ① 本地 | 前轮正例 H03（`char`）、H06（同名形参）、H07（模式匹配） | 仍全部证毕（8 / 3 / 5 个函数） | ✅ 无能力回退 |

**fuzz 类型缺陷（种子 `382505002`）**：最小化程序是 `E0106-P32` 种子变异「删除实参」后的 `util.take()`。验收线复制该种子目录（含 `Tapestry.toml` 与 `util/` 子模块）后删去实参，用真实 CLI `jenny check` 在待验树与 merge-base `1abf6583` 上都报 `E0346_ARG_COUNT_MISMATCH`（调用实参 0 个，签名要求 1 个）。说明这是 fuzz 包装丢了包上下文造成的测试工具假阳性，与台账 `D364` 同根（该条已记录过同一种子 `E0106-P32` 的「增加实参」实例）。已在 `D364` 状态轨迹末尾追加本次实例，不新登记，不计入 `soundness_defects`。

---

## 7. 修法性质判定

| 项 | 实施方自报 | 验收判定 | 依据 |
| :-- | :-- | :-- | :-- |
| 用户 `==` 提供者判定下沉 `sema/user_eq.ts`，检查器与 fv 共用 | 根本 | **根本** | 唯一定义处 `sema/user_eq.ts#enumerateImplProviders`；检查器视图注入 `inherentCover`，fv 视图省略它（偏保守，覆盖 `D477` 运行期调用默认体的情形）；不再有平行扫描表 |
| fv 聚合体相等递归分量检查 | 根本 | **根本** | `typeTreeContainsUserEqHead` 覆盖结构体字段、枚举全部载荷、元组、`T?`、别名与泛型代换；V10/V11 证明锁有效 |
| 构造点专属锁（上轮） | 根本 | **根本** | 上轮已验证 V4 被击杀，本轮仍在 45/45 中 |

遗留结构债：`sema/const_eval.ts` 仍有第三份 `explicitEqTypes`、`decl_index.ts` 的 `constPrivateExplicitEq` 未收敛，已由实施方登记 `D478`（按第 0 步补充 A 的推荐留待后续）。经验收线前轮实测，`const` 求值对固有与织入两种 `@operator("==")` 都会正确报 `E0355`，目前不构成健全性缺陷。

---

## 8. 台账与提案收尾

- **本单关闭的台账条目**：无（交接单未点名需关闭的条目；`D474` 按交接单保留失败关闭防线、不改写）。
- **本单登记的条目**：`D477`（`IT-4` 固有同名 `eq` 遮蔽 trait 默认体 `@operator` 时检查器与 `jrt`/C99 三方分歧，待用户裁定；fv 已按保守视图拒绝）、`D478`（`const_eval.ts` 第三份判定收敛，开放）——均为实施方登记的开放项，本单不关闭，不追加状态。
- **`D364`**：追加本次 fuzz 同根实例（见 §6）。
- **提案 `P-41`**：本单只落地 Phase 1 的 `FVM-3a` 一步，卷首状态行与提案总表该行状态栏末尾追加“本单部分已验收（报告 2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md）”。
- **`docs/plan/todo.md`**：没有本单对应的 `- [ ]` 待办行，不动。

---

## 需留意事项（告知）

- **fuzz 假阳性**：种子 `382505002` 的 1 条类型缺陷是 `D364` 同根的测试工具假阳性（基线既有），已在 `D364` 追加实例，未新登记。
- **本单范围扩大已落地**：按 Q1 决策 A，本单除 `compiler/src/fv/**` 外还改了 `compiler/src/sema/user_eq.ts`（新建）与 `compiler/src/verify/decl_check/decl_index.ts`；本轮合并基准时与并行批 `B-20261214-p23b-p39-2` 没有代码冲突。
- **开放台账**：`D477` 待用户裁定（`IT-4` 遮蔽语义）；`D478` 结构债待后续收敛。fv 在 `D477` 场景按保守视图一律拒绝，结论不受裁定结果影响。
- **fv 的保守拒绝面**：只要类型头上任一实例写了用户 `==`（含织入默认体），该头的全部实例都按“有用户 Eq”处理，与 `R03 §1.5 IT-8` 口径一致；`D477` 形态（固有同名 `eq` 不带 `@operator`）也会被 fv 拒绝，即使检查器认为默认体被遮蔽。
- **首轮告知项仍有效**：跨模块函数调用在 fv 里一律失败关闭；`regress` / `fuzz` 不覆盖 fv 健全性（`E51`/`E52` 留待 `FVM-4`）；`trait` 实现方法与 `pkg` 函数的不变式边界灰区尚未入台账；导入结构体作 `pub fn` 形参时的入口不变式假设未记 TCB。

## 流程摩擦

- 无。
