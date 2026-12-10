# T-20261211-plan-archive-and-revision（手动短单）

- **指派方**：用户当面派发（2026-12-11）
- **执行方**：`agy-code`
- **目标**：按 [`archive_sop.md`](../rules/archive_sop.md) 归档 `docs/plan/` 下 9 份已完成/被取代计划（含 `vnext_domain_maturation_plan.md`）及 `next_full_implementation_plan.md` `v2` 快照，修订现行 5 份活跃计划并将原 9 号剩余远期事项转由新版总计划承载，同步刷新 `todo.md` 与 `MEMORY.md` §1。
- **验证要求**：`docs_audit.ts` 退出码 0、核心文档 0 失效链接、`docs/design/archive/` 零改动。

## 完成情况汇总

- **状态**：✅ 已完成并经 `docs_audit.ts` 核验通过（纯文档归档与计划同步，无功能代码改动）
- **产物**：归档 10 份计划至 `docs/plan/archive/` 并改写全仓引用；修订 5 份活跃计划（含 `next_full_implementation_plan.md` `v3` §5.2 承接 9 号全部 4 项远期事项与 `2026-12-01_std_modules_and_interfaces_plan.md` `v4`）及 `todo.md`、`MEMORY.md` §1；任务日志见 [`T-20261211-plan-archive-and-revision.md`](../log/tasks/T-20261211-plan-archive-and-revision.md)。
- **实测**：`docs_audit.ts` 退出码 0（核心文档 0 失效链接、`MEMORY.md` 18.9 KB / §1 4.3 KB、待归档计划 0）；`docs/design/archive/` 0 改动。
