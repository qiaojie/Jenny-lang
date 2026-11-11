# T-20261112-formal-f1-f2-accept：独立验收 `T-20261111-formal-f1-f2` 并派发返工单

- **Agent：** antigravity
- **状态：** ✅ 已完成
- **来源：** [`formal/docs/handoff/T-20261111-formal-f1-f2.md`](../../handoff/T-20261111-formal-f1-f2.md)（`grok-impl` 提交 `529c5931`、`a60f4696`）
- **分支和起点：** `formal`，`a60f4696`

## 做了什么

1. 在 `formal/` 提交态 `a60f4696` 上独立运行 `lake build`、`lake exe jenny_proto`、禁用词扫描与 9 条核心定理 `#print axioms` 审计，确认构建与公理洁净度 100% 达标。
2. 对照主线 [`compiler/src/verify/predicates.ts`](../../../../compiler/src/verify/predicates.ts) 与 `next/02`、`next/04`、`next/05`、`P-20` 逐行核查，确认 `grok-impl` 捕获的 3 项规范/编译器预警全部属实；同时查出 `HandleBorrow.lean` 的 2 项 Blocker（`Deferred` 槽仍可签发新守卫违反 `P-20 §3.2`，经 `#eval` 反例坐实；单槽模型缺写借用互斥、`Free` vs `Retired` 重分配 ABA 安全与闭合运行精确一次析构）及 `F1`/`F2` 的 2 项 Major、1 项 Minor。
3. 产出独立验收报告 [`2026-11-12_f1_f2_acceptance.md`](../../tests/2026-11-12_f1_f2_acceptance.md)，在原交接单末尾追加“验收结论：不通过”，并新建返工交接单 [`T-20261112-formal-f1-f2-fix.md`](../../handoff/T-20261112-formal-f1-f2-fix.md) 更新索引。

## 提交

随本批验收报告与返工交接单同批提交（查询：`git log --grep='^Task: T-20261112-formal-f1-f2-accept'`）。

## 验证

- `cd formal && lake build` → `Build completed successfully (21 jobs)`（0 错误、0 警告）
- `cd formal && lake exe jenny_proto` → 退出码 `0`（`F0` 17/17，`F1` 46/46，`F2` 20/20）
- `#eval JennyCore.HandleBorrow.run .lax [.bindDyn, .dropOwner, .bindDyn] JennyCore.HandleBorrow.init` → 复现 `Slot.deferred` 下 `guardDepth = 2` 反例
- `node compiler/tools/docs_links.ts` → `formal/` 下 0 断链

## 没做 / 交接

- 下一步交给 **`grok-impl`** 执行 [`formal/docs/handoff/T-20261112-formal-f1-f2-fix.md`](../../handoff/T-20261112-formal-f1-f2-fix.md)，修复复验通过后再进 `F3`。
