# T-20261211-proposal-archive-and-schedule（手动短单）

- **指派方**：用户当面派发（2026-12-11）
- **执行方**：`agy-code`
- **目标**：盘点 `docs/design/specs/proposal/` 全部 23 份提案，拆出 3 份聚焦后续案（`P-23b`/`P-21b`/`P-29b`），按 [`archive_sop.md`](../rules/archive_sop.md) §6 将 10 份已合入提案一次写全迁入新建只读目录 `docs/design/archive/v0.2-landed-proposals/`，重写 `proposal/README.md` 排期并刷新相关索引。
- **验证要求**：`docs_audit.ts` 退出码 0、核心文档 0 失效链接、已入库归档目录零改动、通过 `docs(archive)` 钩子守卫。

## 完成情况汇总

- **状态**：✅ 已完成并经 `docs_audit.ts` 与归档只读守卫核验通过（独立 `docs(archive)` 提交）
- **产物**：新建 `P-23b` / `P-21b` / `P-29b`；迁入 10 份已合入提案（`P-01`/`04`/`12`/`21`/`23`/`29`/`36`/`38`/`40`/`42`）+ `README.md` 至 [`docs/design/archive/v0.2-landed-proposals/`](../design/archive/v0.2-landed-proposals/README.md)；重写 [`proposal/README.md`](../design/specs/proposal/README.md)（16 活跃 / 30 归档）并刷新 `specs/README.md`、`todo.md`、`next_full_implementation_plan.md` 与 `MEMORY.md` §1；任务日志见 [`T-20261211-proposal-archive-and-schedule.md`](../log/tasks/T-20261211-proposal-archive-and-schedule.md)。
- **实测**：`docs_audit.ts` 退出码 0（0 失效链接），已入库归档零改动。
