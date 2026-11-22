# T-20261122-d209-v11 返工复核验收报告（台账 `D209`：消除 `decl_check` 平行状态 `activeCandidateSets`）

- **验收线：** claude-acceptance（返工复核），2026-11-22
- **验收对象：** 工作分支 `orch/T-20261122-d209-v11` 提交 `a5c5991f`（相对 merge-base `ee4a536f` 改动 22 个文件），在编排器给出的 `git archive` 导出副本上复核
- **交接单 / 任务日志：** [`T-20261122-d209-v11`](../handoff/T-20261122-d209-v11.md)、[任务日志](../log/tasks/T-20261122-d209-v11.md)
- **留出探针与撤回变异脚本：** [`2026-11-22_d209_v11_probes.mjs`](./2026-11-22_d209_v11_probes.mjs)（全部在 `os.tmpdir()` 临时副本里跑，跑完删除）
- **结论：** **已验收**（附 1 条预期外发现：起点就有的模块限定类型集误拒，建议新登记，不阻塞本单）

---

## 1. 上一轮退回原因与本轮处置

上一轮因主控新种子 `20280003` 的 fuzz 退出码 1（R5b“变异后不可达语句变多”的变异体 1）退回。根因在 `origin/develop` 既有的 `compiler/tools/fuzz.ts`“交换相邻语句”算子守卫，与 `D209` 实现无关；用户决策 `Q1` 选 A 授权本单顺手修。本轮核对：

- `compiler/tools/fuzz.ts:183-186` 抽出单块不可达语句计数 `deadStmtsIn(st)`，`deadStmtCount`（`:189-193`）与交换算子守卫（`:410`，先算交换后的数组再比较，不变大才落地）共用同一定义，判定口径不再分叉。修法性质：**根本解决**（与实施方自报一致）。
- 主控新种子 `20280004`：退出码 0，R5b 不可达语句变多 0，健全性缺陷 0 / 0。

## 2. 主控实测事实（照录，验收线未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 40 / 40 |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `51 / 22 / 6 / 271 / 103 / 36 / 9`（与实施方自报基线同值，7 列零增） |
| `impact_scan` | 可比文件 3993 个；预测清单之外的变化 0 处（预测三类数组均为 `[]`） |
| 新种子 fuzz | 种子 `20280004`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

## 3. 代码核对（修法性质与完成标准）

| 核对项 | 结论 |
| :--- | :--- |
| 零残留 | 导出副本 `grep -rn activeCandidateSets compiler/src/` 无输出 |
| 平行字段删除 | `context.ts` `DeclCheckState` 只剩 `ctx / settleCover / pendingUnprovable / newStackOperand / lastGatedOwner`；头注释叶字段 29（上限 32，FC-4） |
| 5 处手动保存 / 恢复 | `visitFn`、`StructDecl invariant`、`ClosureExpr` 三处只剩对 `dc.state.ctx` 的整体切换（`typeParamSets` 随 `ctx` 一起换）；`checkTraitImpl` 改为显式传 `implSets`（`decl_rules.ts` 的 `satisfiesCandidateSet(..., implSets)` 与 `satisfiesTrait(..., implBounds, implSets)`）；`walkTypes` 改为显式传 `curSets`（`bounds.ts` `computeCandidateSet(dc, tp, false, curSets)`、`satisfiesCandidateSet(..., curSets)`、`satisfiesTrait(..., curBounds, curSets)`） |
| 透传链 | `checkBuiltinTraitImplBounds / satisfiesTrait / satisfiesOrd / computeCandidateSet / implBoundFailures / implBoundsOk / traitImplFor` 均新增 `tpSets` 形参（默认 `dc.state.ctx.typeParamSets`），`satisfiesTrait` 内全部递归分支透传 |
| 第 0 步补充 N1 | `bounds.ts:305` 逐候选展开传 `new Map(), tpSets, depth + 1`，保留当前候选集 ✅ |
| 第 0 步补充 N2 | 基线隐式读到哪组就显式传哪组：`checkTraitImpl` 传 `implSets`、`walkTypes` 传 `curSets`；`operators.ts` `candOk` 与 `bounds.ts` 约束别名空集校验省略取默认；`computeCandidateSet` 选了“加可选形参透传”一支 ✅ |
| 第 0 步补充 N3 | 语料 `E0515-P27`（正例，断言值）/ `E0515-N36`（`impl<X: i64 \| u8>` 反例）已入库 ✅ |
| 修法性质 | **根本解决**：候选集只剩一个真值源（作用域内 `dc.state.ctx.typeParamSets`，作用域外经形参显式传），以后新增 `ctx` 切换点不再需要记得同步第二份状态；同时退役了 `D205` 的补丁式同步。无新增平行状态、无新增模块级状态 |

## 4. 五维留出探针（实施前未公开，22 条，基线 22 / 22 符合期望）

正例一律 `run --fn good` 真执行并断言可区分对错的计算值；反例断言精确的 `E0515` 条数且无其他错误码。

| 维度 | 探针 | 结果 |
| :--- | :--- | :--- |
| 1 本作用域 | `D1-P1/N1` impl 方法内两层嵌套闭包；`D1-P2/N2` 关联类型候选集约束 `type K: AB`（`checkTraitImpl` 的 `satisfiesCandidateSet` 走 `implSets`）；`D1-P3/N3` 函数签名与局部 `val` 标注里的 `Outer<Inner<T>>`；`D1-P4` invariant 里 `need(self.o.item)`（`Inner<T>` 经条件 impl）；`D1-N4` 不泄漏：A\|B 的 invariant / 闭包 / trait impl / 字段之后，A\|C 的同构声明逐个报错（6 条） | 全部符合 |
| 2 成员导入 | `D2-P1/N1` `import case.a.{...}` 后闭包、嵌套实参、invariant；`D2-P2` 导入约束别名 `AB` 用在 `impl<T: AB> S2 for W<T>`（`type K = Inner<T>`）与字段 | 全部符合 |
| 3 模块限定 | `D3-P1` `T: a.A \| a.B` 闭包内 `a.need`、`a.Outer<T>`、`impl a.S`；`D3-N1` `a.A \| a.C` 四处各 1 条；`D3-P2` 嵌套 `a.Outer<a.Inner<T>>`（见 §5） | `D3-P1`、`D3-N1` 符合；`D3-P2` 为起点就有的误拒 |
| 4 同名异源 | `D4-a` 同名 `T` 与 `D4-b` 改名 `V / Z` 成对同构：两边都是 4 条 `E0515`，结论一致；`D4-c` 外层形参与被调形参同名 `U`；`D4-d/e` 外层形参与条件 impl 形参同名 `X` | 全部符合 |
| 5 `.jni` / `.jn` 配对 | `D5-P1/N1` `.jni` 声明 + `.jn` 实现：闭包、`Outer<Inner<T>>` 形参、关联类型 impl | 全部符合 |

说明：对 `need(x)` 这类泛型调用，现行检查器同一调用报 2 条 `E0515`（“泛型实参不满足”+“实参类型不满足”），属已登记的 `D229`（诊断重复，Minor），探针按现状计数。

## 5. 预期外发现：模块限定写法的嵌套条件 impl 候选集误拒（起点就有，不是本单引入）

- **现象（探针 `D3-P2`）：** 模块 `case.a` 里有 `impl<X: A \| B> Tr for Inner<X>` 与 `struct Outer<U: Tr>`；导入方用模块限定写法 `struct H<T: a.A \| a.B> { o: a.Outer<a.Inner<T>>  invariant a.need(self.o.item) > 0 }`，并在 `good` 里构造 `a.Outer<a.Inner<a.A>>`。报 5 条 `E0515`（`Outer<Inner>` 的类型实参不满足 `Tr` ×2、`need` 的泛型实参 `Inner<T>` / `Inner<A>` 不满足 `U: Tr`、`Outer` 构造字段 `item` 的类型 `Inner` 不满足 `Tr`）。规范 next/01 §3.3 下这个程序应零诊断。
- **对照：** 同一程序改成员导入写法（`import case.a.{A, B, need, Inner, Outer}`，探针 `D3-P2c`）零诊断并真执行通过。连**不含类型形参**的具体类型 `a.Inner<a.A>` 也被拒，说明问题不在候选集透传（`tpSets`），而在条件 impl 形参候选集 `{A, B}`（按 `case.a` 内的写法建键）与导入方的限定写法 `a.A` 做 `candHas` 结构键比较时对不上（按拼写而非决议后的符号身份比较）。
- **是否本单引入：** 否。在本机另一份较早的编译器导出副本（`/tmp/jenny_p312_g4a`，早于 `D222`，仍是 `activeCandidateSets` 旧机制）上跑同一探针，得到完全相同的 5 条 `E0515`。本单撤回变异也与此路径无关。
- **性质：** 失败关闭的误拒，不是健全性缺陷。
- **建议：** 新登记 R15 台账一条（建议编号 `D230`，Minor，误拒；落点 `verify/decl_check/bounds.ts` `candHas` / `candNorm` 与条件 impl 形参候选集的建键），修复时让候选集比较按决议后的类型身份。验收线按本单范围未改台账正文，留给主控 / 用户登记。

## 6. 撤回变异（验收线另做 4 刀，与实施方 3 刀不重合，每刀只动一处）

| 刀 | 撤回内容 | 变红探针 |
| :--- | :--- | :--- |
| M1 | `implBoundFailures` 的 `satisfiesCandidateSet(dc, aE, reqSet, tpSets)` 改传空表 | 8 条：`D1-P3`、`D1-P4`、`D1-N4`（6→7）、`D2-P1`、`D2-P2`、`D3-P2c`、`D4-d`、`D5-P1` |
| M2 | `satisfiesTrait` 用户类型分支 `traitImplFor(..., tpSets, depth)` 改为不传 `tpSets`（回落默认 ctx） | 8 条：同 M1 的 8 条（`walkTypes` 在 ctx 之外运行，回落默认即读错候选集） |
| M3 | `ClosureExpr` 的 `typeParamSets: saved.typeParamSets` 改空表 | 6 条：`D1-P1`、`D1-N4`（6→8）、`D2-P1`、`D3-P1`、`D4-c`、`D5-P1` |
| M4 | `StructDecl invariant` 的 `typeParamSets: extractCandidateSets(...)` 改空表 | 4 条：`D1-P4`、`D1-N4`（6→8）、`D2-P1`、`D3-P2c` |

4 刀都精准变红，且变红集合与被撤回逻辑的入口一一对应；未出现“撤回后仍全绿”的漏测。实施方自报的 3 刀（`checkTraitImpl` 省 `implSets`、`walkTypes` 省 `curSets`、`:305` 传空 `tpSets`）覆盖 `D1-P2` 这条关联类型路径，与本节互补。

## 7. 实施方数字核对

| 实施方自报 | 主控 / 验收实测 | 一致性 |
| :--- | :--- | :--- |
| `regress` 40 / 40 | 主控 `regress --full` 40 / 40 | 一致 |
| `--catalog` 309 / 309 一致 | 主控“一致” | 一致 |
| `patch_census` `51 / 22 / 6 / 271 / 103 / 36 / 9`，7 列零增 | 主控同值 | 一致 |
| `impact_scan` 预测三类均 `[]` | 主控预测外变化 0 处 | 一致 |
| 新语料 `E0515-P24`～`P27` / `N33`～`N36` | 导出副本中 8 个文件均在；`P24`、`P26` 无 `// exec:` 豁免，`P25`、`P27` 带豁免但 `good` 真执行 | 一致 |
| fuzz 种子 `20280003` 返工后退出码 0 | 主控换新种子 `20280004` 退出码 0、R5b 0、缺陷 0 / 0 | 一致（种子不同，结论一致） |

未发现把未实测数字写成实测的情况。

## 8. 台账只追加核对

R15 台账 `D209` 行状态列保留原文“开放（Minor，排期待用户定） → 2026-11-20 补记：……收本项时一并处理”，其后追加“ → **已修，待独立验收**（2026-11-22 `agy-code` ……返工提交 `8eb9b35d` ……）”。只追加、未删改。小问题：交接单要求只追加固定短语，实施方在短语后又附了一段括注说明；不违反只追加，不影响结论。

## 9. 结论

- **`D209`：已验收（根本解决）。** 平行状态已删，候选集单一来源；5 个入口的正反例与五维留出探针全部符合；4 刀撤回变异精准变红；零诊断回归（`impact_scan` 预测外 0）；健全性缺陷 0。
- **决策 `Q1` 纳入的 `fuzz.ts` R5b 守卫修复：已验收（根本解决）。**
- **预期外 1 条：** 模块限定写法的嵌套条件 impl 候选集误拒（起点就有，§5），建议新登记 `D230`（Minor），不阻塞本单。
- `metrics.soundness_defects = 0`。
