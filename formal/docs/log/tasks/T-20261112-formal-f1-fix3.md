# T-20261112-formal-f1-fix3 任务日志：修正 `F1` 组合矩阵两格诊断码（`N1` `arena(mut)` 套视图、`N2` `dyn P?` 作引用构造器内层）与更正 `P1`

- **任务 ID：** `T-20261112-formal-f1-fix3`
- **执行方 / 汇报对象：** `antigravity` → `claude-acceptance`
- **分支与基线提交：** `formal` @ `b8c48bf0`
- **交接文档：** [`formal/docs/handoff/T-20261112-formal-f1-fix3.md`](../../handoff/T-20261112-formal-f1-fix3.md)
- **来源验收报告：** [`formal/docs/tests/2026-11-12_f1_fix2_acceptance.md`](../../tests/2026-11-12_f1_fix2_acceptance.md) §4 `N1`、`N2`、`P1`
- **状态：** 🔎 自检通过，待独立验收

---

## 1. G0 开工基线检查

- 分支与基线提交：`formal` @ `b8c48bf0`
- 工作区保护核查：`jenny.code-workspace` 有用户既有未提交改动，全流程不触碰、不暂存
- 基线 `cd formal && lake build`：退出码 `0`（23 jobs，无 warning）
- 基线 `cd formal && lake exe jenny_proto`：退出码 `0`，`F0 17/17 AND F1 71/71 F2 29/29 F3 74/74 PROBES PASSED`

---

## 2. G1 修复表（实施 SOP §4 / §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增探针 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `N1`：`arena(mut)` 套视图报 `E0203`，规范表为 `E0323` | `cell` 的 `.view` 分支与 `ForbiddenAt.view_in_arenaMut` 未按 [`next/00` §1.7.1](../../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 第 163 行“各格只写专码与条件”及第 172 行专码 `❌ E0323` 区分 `arenaMut` | `STy.arenaMut u`（`ViewPayload u`：`.str`、`.slice _`，以及含视图的复合类型如 `(.str, i64)`、`str ! E` 等全体 `innerKind u = .view`） | 在唯一定义处 `cell` 的 `.view` 分支增加 `else if ctor == "arenaMut" then some .E0323`，并将 `ForbiddenAt.view_in_arenaMut` 诊断码同步改为 `.E0323` | **根本**（改在组合矩阵视图分支唯一定义处 `cell` 与规约唯一定义处 `ForbiddenAt.view_in_arenaMut`） | `arena(mut) str = E0323`、`arena(mut) []i64 = E0323` |
| `N2`：引用构造器直接内层为 `dyn P?`（`.opt .dyn`）时报 `E0304` / `stage4Raw` / `gapAtomicScalar`，规范与编译器为 `E0302` | 外层格“内层为 `T?`”（及 `shared(atomic)` 非标量前置分支）先于子项 `.opt .dyn` 的 `E0302` 截断，未按 [`next/00` §1.7](../../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 第 150 行与 [`decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 第 1321–1326 行豁免 `.opt .dyn` | 全部 16 个带内层参数的引用构造器：明文列出的 `heap` / `heapOpt` / `gc` / `gcOpt`，以及按 §1.7 一般触发条件推定的 `gcWeak`、`arena` / `arenaMut` / `arenaBrand`、`handle` / `handleOwn` / `handleOwnOpt`、`borrow` / `borrowMut`、`shared` 四模态（含 `atomic`）/ `sharedWeak` 四模态、`raw` | 定义 `isOptDyn`；在 `cell` 的 `.nullable` 分支与 `checkNF` 的 `shared`/`sharedWeak` `atomic` 前置判断中对 `.opt .dyn` 放行至子项递归 `checkNF phase (.opt .dyn)`（命中 `opt_dyn` 报 `E0302`）；`ForbiddenAt` 的 14 条 `opt_in_*` 增加 `u ≠ .dyn`，2 条 `shared*_atomic_non_scalar` 增加 `u ≠ .opt .dyn` | **根本**（改在可空内层判定唯一定义处 `cell` 与 `ForbiddenAt` 对应归纳规则） | `heap dyn? = E0302`、`gc dyn? = E0302`、`other ref ctors dyn? = E0302` |
| `P1`（流程更正）：[`T-20261112-formal-f1-fix2` 日志](./T-20261112-formal-f1-fix2.md) §5.2 附记误引 `type_wellformed.ts:91` | 未重新打开文件核对行号与错误码即凭印象写出处 | 本任务日志及交接文档中的所有规范与编译器引用 | 打开 [`type_wellformed.ts`](../../../../compiler/src/verify/type_wellformed.ts) 实核：第 89–91 行为 `case "TypeDyn": case "TypeConstArg": return;`，全文不含 `E0203` 或 `E0323`。在本日志 §3 正式更正（不改旧日志正文） | **根本**（核对行号后再落笔） | — |

---

## 3. `P1` 勘误说明与 `N2` 一般条文推定登记

### 3.1 对 `T-20261112-formal-f1-fix2` 任务日志 §5.2“附记”的勘误（验收报告 `P1`）

- 原附记声称“`type_wellformed.ts:91` 同样优先报 `E0203_VIEW_ESCAPE`”，并据此推测 `next/00` §1.7.1 第 172 行 `arena(mut)` 表第 3 列 `❌ E0323` 为笔误——**该出处与推论均错误，特此更正**：
  1. 经打开 [`compiler/src/verify/type_wellformed.ts`](../../../../compiler/src/verify/type_wellformed.ts) 第 89–92 行核实，第 91 行仅为 `TypeDyn` / `TypeConstArg` 分支的 `return;`，且 `type_wellformed.ts` 全文（共 163 行）不出现 `E0203` 或 `E0323`。
  2. 经核实 [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 第 163 行与第 172 行，表前说明明确写有“各格只写专码与条件”，第 172 行 `arena(mut)` / `arena(mut, 'a)` 行视图列明文规定专码 `❌ E0323`（这与 `ArenaBrand.lean` 既有探针 `arena(mut) str = E0323` 一致）。本次 `N1` 已将 `Predicates.lean` 对齐到规范专码 `E0323`。

### 3.2 `N2` 除 `heap` / `gc` 外的其余引用构造器推定登记（请用户确认）

- [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 第 150 行明文将 `dyn P?` / `heap dyn P?` 列为 `E0302_NULLABLE_DYN` 触发形态（修复建议同时写明 `heap? dyn P` / `gc? dyn P`）；编译器 [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts) 第 1323–1326 行对 `NO_NULLABLE_INNER`（`heap`、`gc`、`arena`、`handle`、`borrow`）统一排除 `inner.inner.kind === "TypeDyn"`，交由 [`compiler/src/verify/type_wellformed.ts`](../../../../compiler/src/verify/type_wellformed.ts) 第 49 行对任意位置出现的 `TypeNullable(TypeDyn)` 报 `E0302`。
- 对于规范第 150 行未逐一点名的其余外层引用构造器（`gc(weak)`、`arena` / `arena(mut)` / `arena('a)`、`handle` / `handle(own)` / `handle(own)?`、`borrow` / `borrow(mut)`、`shared(m)` 四模态含 `atomic`、`shared(m, weak)` 四模态、`raw`），当其直接内层恰为 `dyn P?`（`.opt .dyn`）时，本模型按 §1.7 的一般触发条件（“不定长 trait 对象不能作 Option 载荷”）统一让外层放行、由内层 `.opt .dyn` 报出 `E0302`。特此登记该推定供用户确认。

---

## 4. G2～G5 实测记录

### 4.1 G2 先写新探针跑红

- 在修改 `cell`、`checkNF`、`ForbiddenAt` 之前，先向 [`Predicates.lean`](../../../JennyCore/Predicates.lean) 写入 5 组新探针（`arena(mut) str = E0323`、`arena(mut) []i64 = E0323`、`heap dyn? = E0302`、`gc dyn? = E0302`、`other ref ctors dyn? = E0302`）并将交接要求的 4 条列入 `requiredF1`；
- 执行 `cd formal && lake build` 预期跑红（退出码 `1`）：`Predicates.lean:2782`（`requiredF1_present`）与 `Predicates.lean:2784`（`f1Probes_ok`）均因非定义等价失败，确认旧模型在 `N1`、`N2` 上确实违背规范。

### 4.2 G3 实现后构建、探针、公理审计与违禁词扫描

- **实现提交：** `a002af06`（`[antigravity] fix(formal): 修正 F1 组合矩阵 arena(mut) 套视图专码 E0323 与 dyn P? 内层诊断码 E0302`）
- **`cd formal && lake build`：** 退出码 `0`（`Build completed successfully (23 jobs)`，**0 warning**）
- **`cd formal && lake exe jenny_proto`：** 退出码 `0`，输出 `F0 17/17 AND F1 76/76 F2 29/29 F3 74/74 PROBES PASSED`（含 `requiredF1` 新增四项：`arena(mut) str = E0323`、`arena(mut) []i64 = E0323`、`heap dyn? = E0302`、`gc dyn? = E0302`）
- **公理审计（`#print axioms`）：** 对 `JennyCore.Predicates` 全部 `43` 条公开 `theorem` 执行 `lake env lean` 审计，非标准公理行数为 `0`；关键定理结果：
  - `'JennyCore.Predicates.checkNF_complete_no_forbidden' depends on axioms: [propext, Classical.choice, Quot.sound]`
  - `'JennyCore.Predicates.checkNF_diag_exact' depends on axioms: [propext, Classical.choice, Quot.sound]`
  - `'JennyCore.Predicates.checkNF_eq_none_iff_no_forbidden' depends on axioms: [propext, Classical.choice, Quot.sound]`
- **违禁词扫描：** 对 `formal/JennyCore/Predicates.lean` 扫描 `\b(sorry|admit|axiom|unsafe|native_decide|implemented_by|extern|opaque)\b|partial\s+def`，命中 `0` 处。

### 4.3 G4 导出副本干净构建与撤回变异测试

通过 `git archive --format=zip HEAD` 将 `a002af06` 导出到工作区外的 `$env:TEMP\jenny_f1_fix3_g4` 独立目录测试（验证完毕后已删除临时目录）：

1. **从零干净构建与运行：**
   - `lake build`：退出码 `0`（23 jobs，0 warning）；
   - `lake exe jenny_proto`：退出码 `0`（`F0 17/17 AND F1 76/76 F2 29/29 F3 74/74 PROBES PASSED`）。
2. **撤回变异 1（交接完成标准第 4 项，`N1`）：** 将 `cell` 的 `.view` 分支（`Predicates.lean:819`）中 `else if ctor == "arenaMut" then some .E0323` 改回 `else if ctor == "arenaMut" then some .E0203`，执行 `lake build` 失败（退出码 `1`），直接失败的定理与位置共 **5** 条：
   - `checkNF_complete_no_forbidden`（`Predicates.lean:1543:73`，`view_in_arenaMut` 分支 `unsolved goals`）
   - `checkNF_diag_exact`（`Predicates.lean:1671:71`，`view_in_arenaMut` 分支 `unsolved goals`）
   - `checkNF_some_has_forbidden`（`Predicates.lean:1935:69`，`arenaMut` `.view` 分支类型不匹配）
   - `requiredF1_present`（`Predicates.lean:2855`）
   - `f1Probes_ok`（`Predicates.lean:2857`）
   （下游依赖 `checkNF_complete_no_forbidden` / `checkNF_some_has_forbidden` 的 `checkNF_nf_complete`、`check_subst_unfold_complete`、`checkNF_eq_none_iff_no_forbidden` 同步阻断。）
3. **撤回变异 2（`N2`）：** 将 `cell` 的 `.nullable` 分支（`Predicates.lean:829`）中 `isOptDyn inner || ` 删去，执行 `lake build` 失败（退出码 `1`），直接失败的定理与位置共 **3** 条：
   - `checkNF_some_has_forbidden`（`Predicates.lean:1782, 1797, 1812, 1827, 1844, 1861, 1883, 1913, 1943, 1975, 1992, 2009, 2026, 2043` 共 14 处引用构造器 `.nullable` `w = .dyn` 分支 `unsolved goals`）
   - `requiredF1_present`（`Predicates.lean:2855`）
   - `f1Probes_ok`（`Predicates.lean:2857`）

### 4.4 G5 范围核查与交接状态

- `git diff --name-only b8c48bf0..HEAD` 仅包含 `formal/` 下路径；未触碰 `HandleBorrow.lean`、`ArenaBrand.lean`、`F0` 四文件、`compiler/`、顶层 `docs/`、`MEMORY.md` 与用户未提交的 `jenny.code-workspace`。
- 当前状态：`🔎 自检通过，待独立验收`（交由 `claude-acceptance` 独立验收，同时请用户确认 §3.2 所登记的 `N2` 其余引用构造器推定）。
