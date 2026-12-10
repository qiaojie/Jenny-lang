# T-20261211-ledger-archive（手动短单）

- **指派方**：用户当面派发（2026-12-11）
- **执行方**：`agy-code`
- **目标**：按 [`archive_sop.md`](../rules/archive_sop.md) §4 整理全部 `docs/ledger/` 台账，将 `compiler.md` 中已验收关闭的 33 条 `D` 条目与已退役的 `T20`～`T22` 归档至 `compiler_archive.md`，同步刷新 `spec_gap_ledger.md` 统计表、`todo.md` 与 `MEMORY.md` §1。
- **验证要求**：`checkLedgerStructure` 0 错误、`checkLedgerSetAppendOnly` 0 违规且条目数守恒、`docs_audit.ts` 退出码 0。

## 完成情况汇总

- **状态**：✅ 已完成并经 `ledger_rules.ts` 与 `docs_audit.ts` 核验通过（独立 `docs(archive)` 提交）
- **产物**：归档 33 条 `D` 条目与 `T20`～`T22` 至 [`compiler_archive.md`](../ledger/compiler_archive.md)（`compiler.md` 327.2 KB → 214.8 KB，现留 100 `D` + 2 `T`，开放 🔴 Major = 0）；刷新 [`spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 统计表（61 条）、[`todo.md`](../plan/todo.md) 与 [`MEMORY.md`](../../MEMORY.md) §1；任务日志见 [`T-20261211-ledger-archive.md`](../log/tasks/T-20261211-ledger-archive.md)。
- **实测**：8 份台账 `checkLedgerStructure` 0 错误、`checkLedgerSetAppendOnly` 541 条守恒 / 移动 36 条 / 0 违规、`docs_audit.ts` 退出码 0（0 失效链接）。
