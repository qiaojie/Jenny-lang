# T-20261209-ref-1b-d413-t20-agg-dyn-layout：`Ref-1b` 按 `REF-Q1 = A` 统一聚合内栈 `dyn` 布局口径，关闭 `D413` 并退役 `T20`

- **来自 / 交给：** agy-design → agy-code（实施）→ claude-acceptance（独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 3 单，紧接 `T-20261209-ref-1a-d424-t22-todyn` 合入后开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.3（`Ref-1b` 规格）与 §5（`REF-Q1 = A` 已拍板）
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
