# T-20261112-formal-fix-links：修正 `formal/` 文档中两处规范文件名引用

- **Agent：** antigravity
- **状态：** ✅ 已完成
- **来源：** 用户直接指派（修正 `handle_own_and_drop_effect_proposal.md` 与 `next/05_handle_and_borrow.md` 错误文件名）
- **分支和起点：** `formal`，`22e8fade`

## 做了什么

修正 [`T-20261112-formal-f1-f2-fix.md`](../../handoff/T-20261112-formal-f1-f2-fix.md) 第 8 行残留的两处断链文件名（[`2026-11-12_f1_f2_acceptance.md`](../../tests/2026-11-12_f1_f2_acceptance.md) 已在 `22e8fade` 中先行修正）：
- `next/05_handle_and_borrow.md` → `next/05_handle_and_runtime_borrow.md`
- `handle_own_and_drop_effect_proposal.md` → `handle_unique_ownership_and_weak_split_proposal.md`

## 提交

随本次修正同批提交（查询：`git log --grep='^Task: T-20261112-formal-fix-links'`）。

## 验证

- 全目录扫描 `formal/**/*.md` 所有相对路径链接目标存在性：**0 断链**。

## 没做 / 交接

- 无遗留（`T-20261112-formal-f1-f2-fix` 任务日志第 43 行为历史实测文字记录，非链接，保留原貌）。
