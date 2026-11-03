# T-20261103-rules-layout：工程规范分层、多 Agent 追踪和首轮归档

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成（草案，下一个任务试行后复盘）
- **来源：** 用户 2026-11-03 要求
- **分支和起点：** S2.1，`f8c3956`

## 做了什么

- **分层：** `AGENTS.md` 从 16 KB 改为 3.9 KB 的入口（铁律和路由）；原内容拆到 `docs/rules/`，条号不变，旧引用按 [`docs/rules/README.md`](../../rules/README.md) §4 对照。
- **新 SOP：** [`spec_change_sop.md`](../../rules/spec_change_sop.md)、[`archive_sop.md`](../../rules/archive_sop.md)、[`agent_collaboration.md`](../../rules/agent_collaboration.md)。
- **移动：** `git_commit_convention.md` → `docs/rules/git_commit.md`；`implementation_sop.md` → `docs/rules/`；引用同步改写。
- **多 Agent 追踪：** 提交带 `Agent:`、`Task:` 标记，`.githooks/commit-msg` 检查；任务日志放 `docs/log/tasks/`；交接文件放 `.handoff/`（不进 Git）。
- **工具：** `compiler/tools/docs_audit.ts` 检查体积、链接、待归档计划、遗留交接文件和提交标记。
- **工具：** `compiler/tools/docs_links.ts` 批量修复失效链接，移动文档并改写引用。
- **首轮归档：** 8 份计划移到 `docs/plan/archive/`（其中 `k5`、`m2b` 两份经用户确认）；`MEMORY.md` 从 88 KB 降到 35 KB，§1 的已完成条目原文移到 [`memory_archive_2026-11-03.md`](../../memo/memory_archive_2026-11-03.md)。

## 提交

`git log --grep='^Task: T-20261103-rules-layout'`

## 验证

- `regress --full`：29/29；`--catalog` 一致；`tsc` 0 错误。
- `docs_audit`：核心文档失效链接 0。全仓失效链接重组前后都是 270，没有新增。
- 钩子：正常、缺 `Agent`、缺 `Task`、`human`、标识格式错、任务 ID 格式错，6 种情况判断正确；在临时仓库实测过拦截和 `git log` 查询。
- 旧 `AGENTS.md` 逐行对照：未原样保留的 25 行已逐条核对，发现漏掉的 `ROADMAP.md` 和“进行中的语言变更”两项已补。

## 没做 / 交接

- **全仓失效链接：** 重组之前就有，没有处理。可用 `docs_links.ts --fix` 批量修：目前能确定的 119 个，有候选需判断的 1 个，仓库里找不到目标的 97 个。
- **留在 `docs/plan/` 的参考文档：** `m2b_reference_execution_semantics.md`、`compiler_rearchitecture_plan.md`、`mvp_minimal_verifiable_plan.md`；后两份的状态行可能已过期，以后更新。
- **`MEMORY.md` §3：** 裁定提要约 20 KB，没有动，以后可以按需精简。
- **钩子：** 本工作区已启用；其他克隆要启用一次：`git config core.hooksPath .githooks`。
