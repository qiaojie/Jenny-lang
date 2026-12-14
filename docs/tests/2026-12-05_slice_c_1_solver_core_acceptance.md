# 验收报告：`T-20261205-slice-c-1-solver-core`（切片 C-1：局部双向约束求解器底座、单测 `E47`、离线双树对拍 `solver_diff.ts`）

- **验收线：** `claude-acceptance`（编排批次 `B-20261205-slice-c-solver` 第 1 / 4 单，`ACCEPTING`）
- **验收对象提交：** `0ec626e5`（实现 `9482757a` + 日志 `118eb9c8`；相对 merge-base `1182a735` 改动 12 个文件）
- **交接单：** [`docs/handoff/T-20261205-slice-c-1-solver-core.md`](../handoff/T-20261205-slice-c-1-solver-core.md)；**任务日志：** [`docs/log/tasks/T-20261205-slice-c-1-solver-core.md`](../log/tasks/T-20261205-slice-c-1-solver-core.md)
- **权威设计卡：** [`slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) `v3` §3.1–§3.2、§4、§5.1、§5.4
- **留出探针：** [`2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts)
- **结论：** **退回返工**（求解器合流等价类的数值叶子记账有缺陷：叶子注解随合流顺序变化，且一种合法约束组合会让等价类绑定到包含自身的类型，提交时栈溢出；局部修复，可自动返工）

---

## 1. 门禁事实（主控在导出副本上实测，照录不重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 47/47（42 项复用 PREFLIGHT `0624f371`，`E16x` 本次实跑：3115 条 × 6 遍差异 0，1201.2 秒）；`E47`：33 项全部通过；`E37`：16 项一致；`E38`：3 个探针全部在阈值内 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 78 / F 28 / T 9 / R 264 / W 128 / K 45 / G 12（+1）` |
| `impact_scan` | 可比文件 8132 个，预测外变化 0 |
| 新种子 `fuzz` | 种子 `464971000`，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT） |

验收线自跑（验收 worktree / `/tmp` 副本）：`node tests/sema/solver_tests.ts` 33/33 通过（1.5 秒）。

### 1.1 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `solver_tests` 33/33 | ✅ 验收线实跑一致；主控 `E47` 一致 |
| `patch_census` 仅 `G +1`（`solver.ts` `freshIntVar` 读 `litExpr.grouped`） | ✅ 与事实块合计行一致；`G +1` 属 `core/01 §1.1 #3` 明文要求（`-(128)`），合规 |
| `solver_diff` `grid` 3,143 单元、`k0` 79 单元 | ✅ 验收线端到端实跑 `grid` 3,143 单元 / 139,259 节点、`k0` 79 单元 / 398 节点，单元数一致（全 6 集 10,971 单元未重跑） |
| 导出副本 `regress` 46/47（仅 `E38` 受负载影响） | ✅ 主控 `regress --full --with-cli` 47/47，`E38` 通过，与实施方“负载抖动”解释一致 |
| `E37` 16/16、`--catalog` 一致 | ✅ 与事实块一致 |
| `M1-1`～`M1-4` 4 刀变红 | ✅ 验收线复现 `M1-1`（绑定为 `f64`）、`M1-2`、`M1-3` 均变红；`M1-4` 由验收线换成端到端注入复核（见 §3） |

---

## 2. 改动审阅与修法性质

| 改动 | 性质判定 | 说明 |
| :--- | :---: | :--- |
| `compiler/src/verify/decl_check/solver.ts`（新增 1,986 行） | **根本（方向）/ 有缺陷** | 按设计卡 §3.1–§3.2 新建唯一求解器模块，没有平行表或按语法形状的特判，没有 `TEMP`；零模块级可变状态（`E37` 一致）。但合流等价类的数值叶子记账有缺陷（§4 B1、B2），需返工 |
| `compiler/tests/sema/solver_tests.ts` + `regress.ts` `E47` + `regression_catalog.md` | 根本 | 登记一致；但结合律 / 交换律单测只比较等价类根类型，没有比较各叶子提交后的 `ty` / `coerce`，因此没发现 B1（§4 B3） |
| `compiler/tools/solver_diff.ts`（新增） | 根本 | 只读工具，子进程分别加载两棵树，比较 `ty` / `coerce` / `inst` / `ext` / `ForStmt` 三字段 / `binderTy` / `PatternLiteral.ty` 和诊断多重集；退出码 0 / 1 / 2 符合交接单 |
| `soundness_matrix.ts` / `fuzz.ts` 新增 `--emit-units=` | 根本（只读选项） | 不带该选项时原路径不变；见告知第 3 条 |

`FC-1`/`FC-2`/`FC-3`/`FC-4`/`FC-5`/`FC-10`/`FC-12` 的行号回填已逐条对照源码，落点存在且语义相符。但 `FC-1` 的“零 `InferVar` 泄露”在 B2 场景下没能失败关闭：内部错误没有抛出，而是 `zonk` 递归时栈溢出（见 §4 B2）。

---

## 3. 撤回变异（在 `/tmp` 副本上做，每次只改一处，测完删除）

| 刀 | 变异内容 | 结果 |
| :-: | :--- | :--- |
| `M1-1`（复现） | `bindNumericVarToFixed` 中浮点进整型的 `E0313` 分支改为绑定 `f64` | ✅ 变红：`FC-3` 断言实际为 `[]`，期望 `[E0313]` |
| `M1-2`（复现） | `stepInstCall` 中 `isNullishFreeVar` 恒返回 `null` | ✅ 变红：`FC-5 / D347` 断言实际 `E0312` 1 条，期望 0 条 |
| `M1-3`（复现） | `hasNaturalType` 对 `opt_int` 返回 `true` | ✅ 变红：门控断言实际 `true`，期望 `false` |
| `V2` | Phase 2c 报 `E0312` 时去掉 `!errored` 判定 | ✅ 变红：`r07` 叠报为 `[E0345, E0312]` |
| `V3` | 规则 N.2 中无外层期望的 `if` 壳双报分支改为 `if (false)` | ✅ 变红：`s04` 只剩 1 条 `E0345`，期望 2 条 |
| `V5` | `commitSession` 的 `FC-2` 冲突判定改为 `if (false)` | ✅ 变红：`FC-2` 用例没有抛出预期异常 |
| `V1` | 跨族合流标签恒为 `opt_int`（不再区分 `opt_float`） | ⚪ 仍绿，属等价变异：下游逐个数值叶子调 `bindNumericVarToFixed`，`D349` 照样报 `E0313` |
| `V4` | 删除 Phase 2b-2 的 `protectedNumVars` 跳过判定 | ⚪ 仍绿，属等价变异：`opt_*` 的 `numVars` 在合流时都已链接，循环开头的 `state.tag !== "free"` 已经把它们跳过，`protectedNumVars` 实际是死代码 |
| `V6` | `applyCompat` 的 want 侧 occurs check（`solver.ts:1016`）去掉 | ❌ 仍绿，属**漏测**：只有 `unifyFreeWithOther` 一侧的 occurs check 有单测 |
| `M1-4'`（端到端） | 当前树 `compat.ts:168` 把 `NullLift.to` 由 `want` 改为 `want.inner`（只改 `coerce`、不改诊断），执行 `solver_diff --base <原副本> --cur <变异副本> --sets grid` | ✅ 变红：退出码 1，3,143 单元中 135 条预测外差异，并准确打印出节点路径（如 `grid2.cases/arr_imp/nullable/or#1` `…value.left (IdentExpr)`）。另试 `check.ts:2174`（元组 / 数组字面量进可空位）同类变异，`k0` + `grid` 都没有命中该路径，属覆盖面告知，不算工具缺陷 |

---

## 4. 留出探针（`solver_probes.ts`，13 格：符合 9，不符 4）

这次改动是还没接入生产流程的纯引擎，按 SOP §3 的纯工具口径，把五维映射成引擎边界：合流顺序（交换 / 结合）、嵌套壳、类型别名去向、比较运算左右镜像、泛型形参边界。

| 格 | 构造 | 期望 | 实测 | 结论 |
| :-: | :--- | :--- | :--- | :-: |
| H01 | `[1, 2, null]` 六种合流顺序，外层 `Compat(i64?)` | 零诊断；两个整数叶子都是 `i64` + `NullLift`；`null` 叶子为 `i64?` | 诊断都为 ∅，但 `[1 2 null]` 和 `[2 1 null]` 两种顺序里，**先被链接的整数叶子提交成 `i64?`、没有 `NullLift`**；其余 4 种顺序符合 | ❌ |
| H02 | `[1, 2.5, null]` 六种顺序，外层 `f64?` | 数值叶子都是 `f64` + `NullLift` | `[1 2.5 null]` 和 `[2.5 1 null]` 中整数叶子为 `f64?`、没有 `NullLift` | ❌ |
| H03 | `[1, 2.5, null]` 六种顺序，外层 `i64?`（`D349`） | 恒为 `E0313` ×1 | 恒为 `E0313` ×1 | ✅ |
| H04 | `[1, 300, null]` 六种顺序，外层 `u8?` | 恒为 `E0313` ×1 | 恒为 `E0313` ×1 | ✅ |
| H05 | 别名 `type N = i64?` 作外部期望，`[null, 7]` | 零诊断，`7` 为 `i64` + `NullLift` | 一致 | ✅ |
| H06 | `r04` 左右镜像 | 两序都是 `E0312` ×2 | 一致 | ✅ |
| H07 | `r08` 左右镜像 | 两序都是 `E0345` ×1 | 一致 | ✅ |
| H08 | `s04` 左右镜像 | 两序都是 `E0345` ×2 | 一致 | ✅ |
| H09 | 壳中壳 `if c { if d {1} else {2} } else {null}` 进 `i64?` | 与扁平 Join 一致：`1`、`2` 都是 `i64` + `NullLift` | `2` 提交成 `i64?`、没有 `NullLift` | ❌ |
| H10 | `[null, null]` 无约束 | `E0312` ×2（基线 CLI `1182a735` 实测也是 `E0312` ×2） | 一致 | ✅ |
| H11 | `id((if c {null} else {1.5}))`（`D122` 浮点支） | `E0345` ×1，不叠报 | 一致 | ✅ |
| H12 | `match {null, 1, 2.5}` 合流后，`Equal(壳, InferNullable(?T))`，再 `Compat(f64?)` | 零诊断，数值叶子为 `f64` + `NullLift` | **`commitSession` 抛 `Maximum call stack size exceeded`**：合流根被绑定为 `InferNullable(自身)` | ❌ |
| H13 | `match { a -> (if c {null} else {1}), b -> InferNullable(?int) }` | 只断言不崩溃（设计卡表 1 没有列出 `?opt_int` 遇 `InferNullable` 的结果） | 不崩溃；实测报 `E0312`，外壳为 `<opaque>?`（结果只记录，见告知第 4 条） | ✅ |

### 4.1 缺陷根因（全部是本单新增模块引入；merge-base 中不存在 `solver.ts`）

- **B1 数值叶子记账漏项（H01 / H02 / H09）。** `unifyTwoFreeVars` 处理 `int ⊔ int`、`int ⊔ float`、`float ⊔ float`（`solver.ts:806-820`）时，只把一方链接到另一方，等价类里不记录全部数值叶子。之后再遇 `null` 合成 `?opt_*`，`numVarsOf`（`solver.ts:377`）只返回根变量自己，被链接的那个叶子就不在 `numVars` 里。规则 N.1 只对 `numVars` 调用 `bindNumericVarToFixed`，所以漏掉的叶子拿不到 `leafTy` 和 `NullLift`；`commitSession` 回退到 `zonk`，把它写成 `i64?`。结果随合流顺序变化，违反设计卡表 1 “严格满足交换律与结合律，顺序无关”和规则 N.1 “每个整数叶子得 `U` 并挂 `NullLift`”。诊断码没有受影响（Phase 2c 会兜底执行 `LiteralCheck`），受影响的是 C-2 接入后要写进 Core AST 的叶子 `ty` / `coerce`。
- **B2 自引用绑定（H12）。** `unifyFreeWithOther` 的 `InferNullable` 分支（`solver.ts:875-885`）用 `numVars[0]` 作种子和内层合一，而这个叶子早已链接到当前根 `r`，所以实际是在拿根自己和内层合一。内层是自由 general 变量时，合一结果就是 `r` 本身，接着 `s.vars[r]` 被设为 `solved: InferNullable(InferVar r)`，形成循环类型。这里没有 occurs check，提交时 `zonkInternal` 无限递归导致栈溢出，`FC-1` 没能以内部错误形式失败关闭。内层是自由数值变量时（H13），内层合一会先把 `r` 链接到新合流根，随后这条链接又被 `solved` 覆盖，并查集状态被破坏。
- **B3 单测漏锁。** 结合律 / 交换律用例（`solver_tests.ts:178`、`:229`）只比较根类型的 `normShow`，没有在 `commitSession` 后比较各叶子的 `ty` / `coerce`，所以 B1 没被发现。另有 `V6` 漏测（`applyCompat` want 侧 occurs check）。

---

## 5. 结论与返工清单

**结论：退回返工**（本单引入，根因清楚，属本单范围内的局部修复；健全性缺陷 0 条：求解器还没接入生产检查流程，主控 `regress`、`fuzz`、`impact_scan` 都是零差异，B1 / B2 是引擎正确性缺陷，生产路径触发不到）。

必改清单：

1. **B1**：修正合流等价类的数值叶子记账。`int ⊔ int`、`int ⊔ float`、`float ⊔ float` 合并后，等价类要能列出全部数值叶子 `VarId`（例如数值种类也带 `numVars`，或 `numVarsOf` 收集整个等价类的成员），保证规则 N.1 / N.2 对每个数值叶子都调用 `bindNumericVarToFixed`。H01、H02、H09 在任意顺序下，各叶子的 `ty` / `coerce` 都必须一致。
2. **B2**：修正 `unifyFreeWithOther` 的 `InferNullable` 分支。不能用已经链接到自身根的 `numVars[0]` 作种子；每个数值叶子（或一个新建的数值等价类）都要和 `inner` 合一；写入 `solved` 之前要做 occurs check，并且不能覆盖内层合一刚建立的链接。H12 必须零诊断、不崩溃，两个数值叶子都为 `f64` + `NullLift`。
3. **B3**：加强单测。交换律 / 结合律用例要在 `commitSession` 后逐叶子比较 `ty` / `coerce`；把 H01 / H02 / H09 / H12 收进 `solver_tests.ts`；补 `applyCompat` want 侧 occurs check 的用例（锁住 `V6`）。
4. 处理 `protectedNumVars`（`solver.ts:1758`）：经 `V4` 实测是死代码，要么删除，要么补一个能让它生效的用例并说明理由。
5. 返工后重跑 `M1-1`～`M1-4` 与 `solver_diff`，更新任务日志的行号与实测数字。

---

## 需留意事项（告知）

1. 本单没有关闭任何台账，也没有新登记台账：B1 / B2 是本单引入的问题，按返工处理，不登记。
2. `solver_diff` 覆盖面：`k0` + `grid` 两集都没有命中 `check.ts:2174`（元组 / 数组字面量进可空位的 `NullLift`）这条路径；C-2 起每单要跑全 6 集加 fuzz 种子，才能覆盖这类路径。
3. `fuzz.ts --emit-units` 在变异体生成后、`useRcOnly` 掷骰之前就 `continue`。默认档不受影响（掷骰只在 `--gc-fault` 档进行）；如果以后在 `--gc-fault` 档下用 `--emit-units`，生成的单元序列会和真实 fuzz 运行不同。
4. 设计卡表 1 没有列出 `?opt_int` / `?opt_float` 遇 `InferNullable(...)` 的合流结果（H13 实测报 `E0312`，外壳为 `<opaque>?`）。C-2 接入前，建议在设计或实施日志里写明这一格的语义。
5. `V1`（不区分 `opt_int` / `opt_float` 标签）是等价变异，标签目前不影响任何诊断，只用于区分种类。

## 流程摩擦

无。
