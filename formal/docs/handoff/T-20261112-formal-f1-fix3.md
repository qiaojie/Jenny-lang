# T-20261112-formal-f1-fix3：修正 `F1` 组合矩阵两格诊断码（`arena(mut)` 套视图、`dyn P?` 作引用构造器内层）

- **来自 / 交给：** claude-acceptance → antigravity（沿用当前返工指派，实施方由用户调度，可改派）
- **分支和起点：** `formal`，本文档所在提交
- **必读：**
  1. [`formal/docs/tests/2026-11-12_f1_fix2_acceptance.md`](../tests/2026-11-12_f1_fix2_acceptance.md) §4 的 `N1`、`N2`、`P1`
  2. [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.7（`E0302` 一行）与 §1.7.1 第 2 条（矩阵前的说明和 `arena(mut)` 一行）
- **结构设计卡：** 不适用

## 要做什么

只改 [`formal/JennyCore/Predicates.lean`](../../JennyCore/Predicates.lean)；探针数变了再同步 `formal/README.md`。

1. **`N1`：`arena(mut)` 套视图报 `E0323`。**
   - 规范：§1.7.1 矩阵 `arena(mut)` 行、视图列写 `❌ E0323`；表前说明“各格只写专码与条件”。
   - 现状：`checkNF .source (.arenaMut .str)` 得 `E0203`。
   - 改 `cell` 的视图分支和 `ForbiddenAt` 的 `view_in_arenaMut`，两处都改成 `E0323`。带品牌的可变 arena 在 `STy` 里没有单独的构造器，不用加。
2. **`N2`：引用构造器的直接内层是 `dyn P?` 时报 `E0302`。**
   - 规范：§1.7 把 `dyn P?` / `heap dyn P?` 列为 `E0302_NULLABLE_DYN` 的触发形态。
   - 现状：`checkNF .source (.heap (.opt .dyn))` 与 `.gc (.opt .dyn)` 得 `E0304`（外层格的“内层为 `T?`”先命中）。
   - 改成：内层恰为 `.opt .dyn` 时，外层格不报“内层为 `T?`”，由 `dyn P?` 自己的 `E0302` 报出。`heap`、`gc` 两行规范有明文。其余构造器（`gc(weak)`、`arena` 各形、`handle` 各形、`borrow` 各形、`shared` 各形、`raw`）规范没有逐行写，按 §1.7 的一般触发条件同样报 `E0302`，并在任务日志里登记这是按一般条文的推定，交用户确认。
   - `ForbiddenAt` 的对应规则同步：这些外层 × `.opt .dyn` 的组合不再由“内层为 `T?`”规则覆盖（否则 `checkNF_diag_exact` 不成立）。
3. **探针。** 加四条并列入 `requiredF1`：`.arenaMut .str` 得 `E0323`；`.arenaMut (.slice (.scalar .i64))` 得 `E0323`；`.heap (.opt .dyn)` 得 `E0302`；`.gc (.opt .dyn)` 得 `E0302`。
4. **更正任务日志。** [`T-20261112-formal-f1-fix2` 任务日志](../log/tasks/T-20261112-formal-f1-fix2.md) §5.2 的“附记”引用了 `type_wellformed.ts:91`，该文件里没有 `E0203` 和 `E0323`（验收报告 `P1`）。在本任务的日志里写明更正，不改旧日志正文。

## 不做什么

- 不改 `HandleBorrow.lean`、`ArenaBrand.lean`、`F0` 四个文件。
- 不改 `compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。
- 不动组合矩阵的其他格；发现别的格与规范不一致时只登记。
- 不引入 `sorry`、`admit`、自定义 `axiom`、`unsafe`、`native_decide`。
- 引用规范或编译器的行号前先打开文件核对。

## 完成标准

1. `cd formal && lake build` 退出码 0，无 warning；`lake exe jenny_proto` 退出码 0。
2. `checkNF_eq_none_iff_no_forbidden`、`checkNF_diag_exact`、`checkNF_complete_no_forbidden` 仍然成立，`#print axioms` 只有三条标准公理。
3. 第 3 项的四条探针通过。
4. 撤回变异（导出副本上）：把 `cell` 里 `arena(mut)` 的视图码改回 `E0203`，构建失败；记下失败的定理名。
5. `git diff --name-only` 只出现 `formal/` 下的路径。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f1-fix3.md`，在本文档末尾写“完成情况汇总”，状态只写 `🔎 自检通过，待独立验收`，更新 [`README.md`](./README.md) 状态列。
2. 实现用 `[<Agent>] fix(formal): ...`，日志与汇总用 `[<Agent>] docs(tasks): ...`，结尾带 `Agent:`、`Task: T-20261112-formal-f1-fix3`，不推送。
3. 告诉用户结果，交给 `claude-acceptance`。

---

## 完成情况汇总（2026-11-13，`antigravity`）

- **状态：** `🔎 自检通过，待独立验收`（待 `claude-acceptance` 独立验收）
- **实现提交：** `a002af06`（`[antigravity] fix(formal): 修正 F1 组合矩阵 arena(mut) 套视图专码 E0323 与 dyn P? 内层诊断码 E0302`）
- **任务日志：** [`formal/docs/log/tasks/T-20261112-formal-f1-fix3.md`](../log/tasks/T-20261112-formal-f1-fix3.md)
- **逐项完成摘要：**
  1. **`N1`（`arena(mut)` 套视图报 `E0323`）：** 已将 [`Predicates.lean`](../../JennyCore/Predicates.lean) 中 `cell` 的 `.view` 分支（`ctor == "arenaMut"`）与 `ForbiddenAt.view_in_arenaMut` 统一改为 `.E0323`（对齐 `next/00` §1.7.1 第 163、172 行）。
  2. **`N2`（引用构造器直接内层为 `dyn P?` 报 `E0302`）：** 新增 `isOptDyn` 并在 `cell` 的 `.nullable` 分支与 `checkNF` 的 `shared`/`sharedWeak` `atomic` 前置判断中对 `.opt .dyn` 放行，交由内层递归命中 `opt_dyn` 报 `.E0302`；同步 `ForbiddenAt` 的 14 条 `opt_in_*`（加 `u ≠ .dyn`）与 2 条 `shared*_atomic_non_scalar`（加 `u ≠ .opt .dyn`）。除 `heap`/`gc` 外其余构造器按 §1.7 一般触发条件推定的说明已登记在任务日志 §3.2 供用户确认。
  3. **探针与 `requiredF1`：** 新增 `arena(mut) str = E0323`、`arena(mut) []i64 = E0323`、`heap dyn? = E0302`、`gc dyn? = E0302`（均列入 `requiredF1`）及覆盖其余引用构造器的 `other ref ctors dyn? = E0302`，`F1` 探针由 `71` 增至 `76`（同步更新 [`formal/README.md`](../../README.md)）。
  4. **`P1` 勘误：** 已在任务日志 §3.1 核实 `type_wellformed.ts` 行号并正式更正旧日志 §5.2 附记（未改动旧日志正文）。
  5. **门禁与撤回变异：**
     - `cd formal && lake build` 退出码 `0`（23 jobs，0 warning）；`lake exe jenny_proto` 退出码 `0`（`F0 17/17 AND F1 76/76 F2 29/29 F3 74/74 PROBES PASSED`）。
     - `checkNF_eq_none_iff_no_forbidden`、`checkNF_diag_exact`、`checkNF_complete_no_forbidden` 等全部 `43` 条公开定理 `#print axioms` 仅含 `[propext, Classical.choice, Quot.sound]`，零违禁词。
     - 导出副本撤回变异：将 `cell` `.view` 分支的 `arenaMut` 诊断码改回 `E0203`，`lake build` 退出码 `1`，失败定理为 `checkNF_complete_no_forbidden`、`checkNF_diag_exact`、`checkNF_some_has_forbidden`、`requiredF1_present`、`f1Probes_ok`。
