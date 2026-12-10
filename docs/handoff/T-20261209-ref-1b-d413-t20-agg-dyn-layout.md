# T-20261209-ref-1b-d413-t20-agg-dyn-layout：`Ref-1b` 按 `REF-Q1 = A` 统一聚合内栈 `dyn` 布局口径，关闭 `D413` 并退役 `T20`

- **来自 / 交给：** agy-design → agy-code（实施）→ claude-acceptance（独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 3 单，紧接 `T-20261209-ref-1a-d424-t22-todyn` 合入后开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout`）
- **必读：**
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.3（`Ref-1b` 规格）与 §5（`REF-Q1 = A` 已拍板）
  - [`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md) §2.2（仅禁裸 `dyn Trait` / `mut dyn Trait` 作 `sizeof`/`alignof` 目标）
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D413`](../ledger/compiler.md#d413) 与临时措施 [`T20`](../ledger/compiler.md#临时措施)
  - [`compiler/src/sema/type_id.ts`](../../compiler/src/sema/type_id.ts)（`:104`、`:619`）、[`compiler/src/backend/lower/layout.ts`](../../compiler/src/backend/lower/layout.ts)（`:297`、`:378`）、[`compiler/src/backend/c99/context.ts`](../../compiler/src/backend/c99/context.ts)（`:810`）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** 不适用（`step0_required: false`，已按 `REF-Q1 = A` 拍板且触点全部明确）。
- **落地的提案：** 无（向现行 `R03 §2.2` 规范看齐，不改规范）。

---

## 用户已定口径（2026-12-09 `REF-Q1 = A`）

- 現有规范 [`R03 §2.2`](../design/specs/reference/03_traits_and_generics.md) 仅禁止**顶层裸 `dyn Trait` / `mut dyn Trait`** 作为 `sizeof`/`alignof` 目标（报 `E0340`）；
- 聚合类型（`struct` 字段、`enum` 变体载荷、元组分量、定长数组元素）内部的栈 `dyn Trait` / `mut dyn Trait` 物理上恒为固定 `$2P$` 胖指针（32 位 `size=8, align=4`；64 位 `size=16, align=8`），与 `[]T`/`str` 同构；
- **放开 `verify` 与 `jrt` 侧对含栈 `dyn` 聚合类型的 `sizeof`/`alignof` 求值**，与后端布局完全统一，并彻底删除 `allowStackDynInAggregate` 临时开关退役 `T20`。

---

## 要做什么

1. **统一 `sema/type_id.ts` `evalLayout` 聚合内 `TypeDyn` 布局判定**：
   - 在 `compiler/src/sema/type_id.ts` 中区分“顶层目标 `evalLayout` 入口调用”与“聚合类型内部成员递归布局计算”：
     - 顶层直接求 `sizeof<dyn Trait>()` / `alignof<dyn Trait>()` / `sizeof<mut dyn Trait>()`（含经类型别名或泛型实参代入裸 `dyn Trait`，如既有 `E0340-N7.jn`）**继续返回 `null` 报 `E0340`**；
     - 处于聚合体内部（`struct` 字段、`enum` 载荷、元组分量、定长数组元素、可空包装等）的 `TypeDyn` 一律按 `2 * ptrBytes`（`align = ptrBytes`）胖指针布局计算，不再依赖开关；
   - 确认 `jrt`（`backend/js/gen.ts`）与 `verify` 对 `sizeof<Pair>()` / `alignof<Pair>()` 均复用该单一布局计算，得出 32 位 / 64 位一致结果。
2. **删除 `allowStackDynInAggregate` 开关与全部 5 处 `// TEMP(T20)`**：
   - 清理 `compiler/src/sema/type_id.ts`（`:104`、`:619`）、`compiler/src/backend/lower/layout.ts`（`:297`、`:378`）与 `compiler/src/backend/c99/context.ts`（`:810`）中的 `allowStackDynInAggregate` 及 `// TEMP(T20)` 标注；
   - 确认全仓 `git grep "TEMP(T20)"` 与 `git grep "allowStackDynInAggregate"` 均为 **0 处**。
3. **补齐三端与 32/64 位回归锁 + 台账轨迹**：
   - 核查既有 `compiler/tests/spec_corpus/E0340/`（已确认 `E0340-N7.jn` 为顶层裸 `sz<dyn Sh>()`，继续报 `E0340`，无冲突）；
   - 新增正例语料与 `E49` 32/64 位对拍锁：覆盖 `struct Pair { d: dyn Show }`、`struct MutPair { d: mut dyn Show, k: i64 }`、`enum Ed { A(dyn Show), B }`、`(dyn Show, i64)` 的 `sizeof` / `alignof` 在 `check`、`jrt` 与 C99（含 `--target-bits=32`）三端一致，且顶层裸 `sizeof<dyn Show>()` / `sizeof<mut dyn Show>()` / `type Alias = dyn Show; sizeof<Alias>()` 均继续报 `E0340`；
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 为 `D413` 状态轨迹追加 `→ **已修，待独立验收**`，临时措施表 `T20` 更新为“已退役，待独立验收”。

---

## 不做什么

- 不改现行规范卷文本（`R03 §2.2` 本就如此规定）；
- 不顺手改 `D414`/`T21`（已归 `Std-Found-2a`）或 `D412`（归 `Ref-1d`）。

---

## 完成标准

1. `git grep "TEMP(T20)" compiler/` 与 `git grep "allowStackDynInAggregate" compiler/` 均为 **0 命中**；
2. 聚合含栈 `dyn` 的 `sizeof`/`alignof` 在 `check`、`jrt`、C99 64 位（`16/8`）与 32 位（`8/4`）三端一致；顶层裸 `dyn` / `mut dyn` / 别名裸 `dyn` / 泛型实参裸 `dyn`（`E0340-N7`）仍全部报 `E0340`；
3. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过，`impact_scan` **0 预测外变化**；
4. 撤回变异自证（`/tmp` 副本，至少 2 刀）：① 撤回聚合内 `TypeDyn` 放行 → 新增正例报 `E0340` 变红；② 撤回顶层裸 `TypeDyn` 拒绝 → `E0340-N7` 与裸 `dyn` 反例变红；
5. 补全任务日志 `docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`（含 `impact-predict`、实测数字、修法性质与变异结果）并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施提交**：
  - `1442d6b3`：`[agy-code] feat(compiler): Ref-1b 按 REF-Q1=A 统一聚合内栈 dyn 2P 布局并退役 T20——TEMP(T20) 归零、p1a_lower 60/60、p1b_codegen 47/47 通过`
  - `0efe49f8`：`[agy-code] docs(tasks): Ref-1b 更新 D413/T20 台账状态、登记批次 fuzz 种子 847416005 并建立任务日志骨架`
  - 详见任务日志 [`docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`](../log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)。
- **完成项核对**：
  1. **零 `TEMP(T20)` / `allowStackDynInAggregate`**：`git grep "TEMP(T20)" compiler/` 与 `git grep "allowStackDynInAggregate" compiler/` 均为 **0 命中**；
  2. **三端与 64/32 位统一**：`sema/type_id.ts#evalLayout` 与 `backend/lower/layout.ts#lowerInternal` 统一仅拒绝顶层裸 `dyn`/`mut dyn`，聚合内部（`struct`/`enum`/元组/定长数组/`Pair?`/`TypeResult` ok 载荷/泛型结构体实例）统一按 `2P` 胖指针布局（64 位 `16/8`，32 位 `8/4`）；新增 `E0340-P6.jn`、`E0340-N10`～`N13.jn` 与 `p1a_lower_tests.ts`（60/60，`sanitize=true`）及 `p1b_codegen_tests.ts`（47/47，`sanitize=true`）；
  3. **主控提交态自检（`node tools/orchestrator.ts verify` @ `0efe49f8`，393.5s，已入账）**：`preflight` 通过、`impact_scan` **0 预测外变化**、`patch_census` 7 列差分全 **0**（`S=97 F=38 T=6 R=215 W=163 K=53 G=13`）、`regress` **50 / 50**、`regress --catalog` 一致；
  4. **新种子 fuzz 与撤回变异**：导出副本 `seed = 847416005`（3000 轮，2056 变异体，**0 内存/0 类型健全性缺陷，0 审计缺陷**）；`/tmp` 导出副本 3 刀撤回变异（M1 撤回聚合放行、M2 撤回顶层裸 `dyn` 拒绝、M3 撤回 `TypeResult` `inAggregate` 传递）全部变红；
  5. **台账**：[`docs/ledger/compiler.md`](../ledger/compiler.md) `D413` 已追加 `→ **已修，待独立验收**`，`T20` 已追加 `→ **已退役，待独立验收**`。

---

## 验收结论

- **结论：** 退回返工
- **验收线：** `claude-acceptance`（2026-12-10），验收对象 `a7831e69`；报告 [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md`](../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md)，留出探针 [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/`](../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_probes/README.md)。
- **判定摘要：** 主修复（`evalLayout` / `lowerInternal` 只凭 `inAggregate` 区分顶层裸 `dyn` 与聚合成员、删除 `allowStackDynInAggregate` 与全部 `TEMP(T20)`）为**根本**修法；门禁 50 / 50、`impact_scan` 0、两枚新种子 fuzz 健全性缺陷 0；五维留出探针 H01～H06 双后端一致、活块 0，反例 N1～N10 新旧树诊断一致；6 刀撤回变异中 5 刀精准变红，健全性缺陷 0。
- **退回原因（漏测，`acceptance_sop.md` §4 第 3 条）：** 撤回 `backend/lower/layout.ts` `case "TypeSlice"` 元素的 `inAggregate = true`（报告刀 `A4`）后，`spec_corpus`、`p1a_lower_tests`（`E49`）、`c99_diff` 全部仍绿，只有留出探针 `H06` 在 C99 报 `LAYOUT_UNRESOLVED`。该改动已在修复表、任务日志与 `D413` 状态轨迹中列为本单交付，须有常驻锁。
- **返工清单：**
  1. 在 `compiler/tests/c99/p1a_lower_tests.ts` 新增一项 `assertDualPassInt` 三端对拍用例：`fn total(xs: []dyn Show) -> i64` 遍历切片、`[2]dyn Show` 取 `arr[0..2]` 传入，并断言 `sizeof<[]dyn Show>() == 16`（可借用探针 `h06_slice_result.jn` 的写法）；
  2. 在 `/tmp` 副本撤回该 `true`，确认新用例变红（C99 `LAYOUT_UNRESOLVED`），结果写进任务日志撤回变异节；
  3. 返工完成后在本文末尾追加 `## 完成情况汇总（返工）`（`preflight` 第 2 项按此二级标题识别）。
- **台账：** 结论为退回返工，验收线未追加 `D413` / `T20` 的“已验收”；未新增台账条目。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工提交**：
  - `d633b107`：`[agy-code] feat(compiler): Ref-1b 返工补锁 []dyn Show 切片元素降级三端对拍——p1a_lower 61/61 通过`
- **返工清单逐项闭环**：
  1. **补齐 `TypeSlice` 元素 `inAggregate = true` 常驻锁**：在 [`compiler/tests/c99/p1a_lower_tests.ts`](../../compiler/tests/c99/p1a_lower_tests.ts)（经 [`compiler/tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts) T12 进入 `E49`）新增 `assertDualPassInt` 三端（`check`/`jrt`/C99 ASan+UBSan）实跑对拍用例（`fn total(xs: []dyn Show) -> i64` 遍历 `[2]dyn Show` 的 `arr[0..2]`、覆盖 `dyn Show ! QErr` 并断言 `sizeof<[]dyn Show>() == 16 && alignof<[]dyn Show>() == 8`、`sizeof<dyn Show ! QErr>() == 24`，返回 `43543`）；`p1a_lower_tests` **61 / 61 通过**（19.7s，`sanitize=true`）；
  2. **撤回变异 `M4`（对应验收报告 `A4`）自证**：在 `/tmp` 导出副本 @ `d633b107` 撤回 `backend/lower/layout.ts` `case "TypeSlice"` 的 `inAggregate = true`，实跑 `p1a_lower_tests` 降至 **60 / 61（1 FAIL）**，新增用例精准在 C99 报 `LAYOUT_UNRESOLVED`（`切片元素类型无确定物理布局`）变红，已记入任务日志；
  3. **主控提交态自检（`node tools/orchestrator.ts verify` @ `d633b107`，375.0s，已入账）**：`preflight` 通过、`impact_scan` **0 预测外变化**、`patch_census` 7 列差分全 **0**（`S=97 F=38 T=6 R=215 W=163 K=53 G=13`）、`regress` **50 / 50**、`regress --catalog` 一致。

---

## 复核结论

- **结论：** 已验收
- **验收线：** `claude-acceptance`（2026-12-10），验收对象 `b96b6466`；报告 [`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md`](../tests/2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance_rework.md)。
- **判定摘要：** 返工新增 `p1a_lower_tests` “Ref-1b（返工补锁）”项，验收线实跑 61 / 61；在 `/tmp` 副本撤回 `layout.ts` `TypeSlice` 元素的 `inAggregate = true` 后，`p1a` 60 / 61、`E49` 13 / 14 精准变红（首轮同刀全绿）。编译器实现相对首轮零改动；门禁 50 / 50、`impact_scan` 0、新种子 fuzz `847416008` / `847416009` 健全性缺陷 0；首轮留出探针 H01～H06 与反例 N1～N10 在合并基准后的新树上复跑全部一致。
- **修法性质：** 根本（`evalLayout` / `lowerInternal` 唯一布局入口统一聚合内栈 `dyn` 为 `2P`，临时措施 `T20` 删除）。
- **台账：** `D413` → 已验收（根本）；`T20` → 已验收（根本，已退役）。未新增台账条目。
