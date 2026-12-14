# FVM-3a 返工复核报告（第 1 轮返工后）

- **任务 ID**：`T-20261214-fvm-3a-aggregates-invariant-calls`（批次 `B-20261214-fvm-3a`）
- **验收线**：`claude-acceptance`（2026-12-14，返工复核轮）
- **验收对象提交**：`cf49fefb`（merge-base `8cf01e03`；相对首轮 `4575b3ae`，代码只动了 `compiler/src/fv/adt.ts`、`compiler/src/fv/vir_lower.ts` 与两份 fv 测试；返工代码提交 `8d815df71`）
- **首轮报告**：[`2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md`](./2026-12-13_fvm_3a_aggregates_invariant_calls_acceptance.md)
- **留出探针**：[`2026-12-13_fvm_3a_aggregates_invariant_calls_probes/`](./2026-12-13_fvm_3a_aggregates_invariant_calls_probes/README.md)（本轮新增 R01～R03）
- **结论**：**待用户裁定**（复核轮仍有 1 个本单健全性缺陷，与首轮同一根因；按铁律 5 需先定结构方案，且修法涉及本单禁改的 `sema/**`）

---

## 1. 结论摘要

首轮两项返工都有进展：

- 首轮的 H01 / H01b（分量带 `impl Eq`）和更多变体（泛型实例、别名、深层嵌套、`ensures` 里的 `!=`、`T? == T` 混写、固有 `@operator("==")`、按实例 `impl Eq for W<i64>`）现在都失败关闭；
- 构造点 `struct_invariant` 有了专门的锁，首轮存活的 V4 撤回变异现在被击杀。

但同一根因的漏洞还在：**分量类型的 `==` 来自 trait 默认体织入的 `@operator("==")`（`trait AlwaysEq { @operator("==") fn eq(...) {...} }` + `impl AlwaysEq for B {}`）时，把 `B` 包进元组、可空或结构体后，fv 仍按结构相等编码，证毕了 jrt 运行期必然违例的 `ensures`**（R02 `o2`、R03 `tup` / `opt`）。规范 [`R03 §1.2`](../design/specs/reference/03_traits_and_generics.md) 第 2 条“相等比较桥接”明文规定“经 trait 默认体织入的 `@operator("==")` 同样等价”于 `impl Eq`。

原因是返工修法没有接入编译器判定“谁提供了 `==`”的单一真值源，而是在 fv 里自建扫描（`buildProgramTypeIndex` 只看 `impl` 块里写出来的成员）再叠加 `sema/const_eval.ts` 的 `explicitEqTypes`，两者都看不到 trait 默认体织入。能正确识别织入默认体的是 `verify/decl_check/decl_index.ts` 的提供者索引（`viaDefault`），但 E43 第 9 条不允许 fv 导入 `verify/**`，要复用就得把这个判定下沉到中立层（`sema/**` 或 `core/**`），而交接单 §1 禁止本单触碰 `sema/**`。

同一根因连续两轮复发（铁律 5），复核轮仍有本单健全性缺陷，且彻底修法需要扩大文件边界，所以交用户裁定。

---

## 2. 门禁实测（主控事实块，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | ✅ 50/50（复用 PREFLIGHT 在 `8d815df7` 的实测；`E16x` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S=102 F=43 T=5 R=214 W=166 K=33 G=13` |
| `impact_scan` | 可比文件 9996 个；预测外变化 **0** |
| 新种子 `fuzz` | 种子 `382505001`，退出码 0；健全性缺陷 0 / 0；GC 审计 0；R5b 0 |
| `fuzz --gc-fault` / `formal_check` | 未跑（未触及对应路径） |

与首轮相同的提醒：`regress` 与 `fuzz` 都不经过 `jenny verify`，上述绿灯不覆盖 fv 健全性。

### 2.1 验收线复测（待验树，`compiler/` 下 `node tests/fv/run_tests.ts`）

| 项 | 实施方自报 | 验收实测 |
| :-- | :-- | :-- |
| 纯 Node 单元套件 | 12/12 | **12/12** |
| 真实 Z3 健全性套件 | 42/42 | **42/42**（Z3 5.4.1） |
| 非线性乘除目标 | 5（4/1/0） | 同（耗时 2022ms） |

---

## 3. 返工项逐项复核

| 首轮返工项 | 复核结果 | 证据 |
| :-- | :-- | :-- |
| 1 聚合体相等不得绕过分量用户 `Eq` | **部分完成，仍不健全** | H01 / H01b、R01（5 处）、R02 `o1`/`o3`/`o4` 失败关闭；**R02 `o2`、R03 `tup`/`opt` 仍证毕，jrt 违例** |
| 2 补聚合体相等 Z3 锁 | 已补 | 新用例“健全性锁 H01/H01b …”；撤回新拦截（条件恒假）后单元 11/12、Z3 41/42 变红 |
| 3 构造点 `struct_invariant` 专属锁 | ✅ 完成 | 新用例“构造点专属负例锁 …”；首轮 V4 撤回（构造点目标不发）现在 Z3 41/42 变红 |
| 4 日志与交接单返工记录 | ✅ 完成 | 任务日志 §13、交接单“完成情况汇总（返工）” |

---

## 4. 留出探针（本轮新增）

| 编号 | 构造 | `cf49fefb` 实测 | jrt 对拍 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| R01 | 分量 `Inner` 有 `impl Eq`：泛型 `Box<Inner>`；`Deep?` 里枚举记录载荷 `(i64, AI?)`（`AI` 为别名）；别名元组 `!=`；`ensures` 里 `result != other`；`Box<Inner>? == Box<Inner>` 混写 | 5 处全部 `FV_UNSUPPORTED_CONSTRUCT` | `q1..q5` 全部 ensures 违例（说明这些都是会被误证的情形） | ✅ |
| R02 | 固有 `@operator("==")`（`HA{a: A}`）；trait 默认体织入 `@operator("==")`（`HB{b: B}`）；按实例 `impl Eq for W<i64>`（`HW{w: W<i64>}`、`(W<i64>, i64)`） | `o1`/`o3`/`o4` 失败关闭；**`o2` 证毕** | `q1..q4` 全部 ensures 违例 | ❌ `o2` |
| R03 | 同一个经 trait 默认体获得 `==` 的 `B`：顶层 `B == B`、`(B, i64)`、`B?` | 顶层失败关闭（节点上有用户 `callee`）；**`tup` / `opt` 证毕** | `q0..q2` 全部 ensures 违例 | ❌ `tup` / `opt` |
| — | **基线对照** | `8cf01e03` 对 R02 / R03 全部失败关闭（`ConstructExpr` / `TupleExpr` 不支持） | — | 确认本单引入 |

另核：基线与待验树的 `const { … == … }` 编译期求值对“分量带固有 `@operator("==")`”与“分量带 trait 默认体织入 `@operator("==")`”两种情形都报 `E0355`，不存在需要登记的基线缺陷（实施方日志 §10 对 `sema/const_eval.ts:758` 的疑问经实测不构成缺陷）。

---

## 5. 撤回变异（`/tmp` 副本）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| V4（首轮存活刀） | 构造点 `struct_invariant` 目标不发 | ✅ 击杀（Z3 41/42：“构造点专属负例锁”） |
| V7 | 本轮新增的分量用户 `Eq` 拦截条件恒为假 | ✅ 击杀（单元 11/12：`FC-1/…/自定义Eq` 矩阵；Z3 41/42：“健全性锁 H01/H01b”） |

锁是有效的，问题在于判定本身覆盖不全（见 §1）。

---

## 6. 修法性质判定

| 项 | 实施方自报 | 验收判定 | 依据 |
| :-- | :-- | :-- | :-- |
| 分量用户 `Eq` 递归拦截（`adt.ts#typeExprContainsUserEq` / `virTypeContainsUserEq`、`vir_lower.ts` 相等分支） | 根本 | **不是根本解决：等于一张不完整的平行判定表** | 编译器里“某类型的 `==` 由谁提供”的权威判定在 `verify/decl_check/decl_index.ts`（含 `viaDefault` 的 trait 默认体织入）；fv 改为自建 `eqImplDecls` 扫描（只看 `impl` 块里写出来的成员）+ 复用 `sema/const_eval.ts#explicitEqTypes`（同样只看写出来的成员），两者都漏 trait 默认体织入 |
| 构造点专属锁 | 根本 | **根本（测试补齐）** | V4 被击杀 |

---

## 7. 待用户裁定

**背景**：复核轮仍有本单引入的健全性缺陷（R02 `o2`、R03 `tup` / `opt`），与首轮 H01 同一根因：fv 对聚合体 `==` / `!=` 判定“分量有没有用户 `Eq`”时，没有接入编译器的单一真值源。按铁律 5（同类问题连续两轮复发，停下写结构方案）不能再打补丁；而彻底修法要把判定下沉到中立层 `sema/**`（或 `core/**`），交接单 §1 禁止本单触碰 `sema/**`（为了和并行批 `B-20261214-p23b-p39-2` 保持 0 文件重叠）。

可选方案见回执 `human_gate`，验收线推荐 **A（下沉单一真值源）**；若要避免碰 `sema/**`，可选 **B（收窄为分量里出现任何名义类型就失败关闭）**，但这会缩小交接单 §2.1 已确认的“聚合体结构相等”能力，需要用户同意。

---

## 需留意事项（告知）

- **本单健全性缺陷 1 个（复核轮未清零，同首轮根因）**：分量类型的 `==` 由 trait 默认体织入 `@operator("==")` 提供时，元组 / 可空 / 结构体外层相等仍被当作结构相等（R02 `o2`、R03 `tup` / `opt`）。
- 首轮已列的告知项（跨模块调用一律失败关闭、`regress` 不覆盖 fv、`trait` 实现方法与 `pkg` 函数的不变式边界灰区未入台账、导入结构体的入口不变式假设未记 TCB）本轮状态不变，不重复展开。
- 无新登记台账（复核中未发现基线既有缺陷）。

## 流程摩擦

- 交接单 §1 文件边界（禁止触碰 `compiler/src/sema/**`）与铁律 2 单一真值源、`E43` 第 9 条导入白名单（fv 只能导入 `sema/**` / `core/**`，不能导入 `verify/**`）三者叠加后，“分量是否有用户 `Eq`”的权威判定（在 `verify/decl_check/decl_index.ts`）在本单边界内既不能直接复用、也不能下沉到中立层，实施方只能自建判定表，导致漏判复发；本轮按铁律 5 交用户裁定是否放宽边界。
