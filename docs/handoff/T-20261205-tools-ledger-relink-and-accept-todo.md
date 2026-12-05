# T-20261205-tools-ledger-relink-and-accept-todo：台账状态列链接路径放行、验收线精准勾选 `todo.md` 与 `orch_std_1_schema` 基线修复

- **来自 / 交给：** 用户口头拍板（2026-12-05）→ agy-code（实施）→ claude-acceptance（独立验收）
- **执行模式：** 手动工具单（不进编排器），独立 worktree `F:/projects/.worktrees/jenny/T-20261205-tools-ledger-relink-and-accept-todo`。
- **分支和起点：** `T-20261205-tools-ledger-relink-and-accept-todo`，起点 `develop` @ `b576b511`。
- **结构设计卡：** 不适用（小范围工具规则增补，改在唯一真值源，不涉及平行表或 AST 变更）。
- **落地的提案：** 无。

## 要做什么

1. `tools/lib/ledger_rules.ts`：在 `normStatus` 中对相对 Markdown 链接 `[显示文字](路径#锚点)` 仅归一化路径部分，保留显示文字与 `#锚点`，不归一化绝对外链与纯 `#锚点`，供 `preflight.ts` 第 7 项、`pre-commit` 与 `accept_rules.ts` 共用（`Spec-Clean-Cutover` 前置裁定）；
2. `tools/orchestrator/accept_rules.ts`、`tools/orchestrator/prompts.ts`、`docs/rules/acceptance_sop.md`：在 `ACCEPT_WRITE_RULES` 新增 `id: "todo"` 规则（仅限 `docs/plan/todo.md` 单文件），配精确机械守卫 `todoCheckOnlyViolation`（只许勾选 `- [ ]` → `- [x]` 并末尾追加结论、既有 `- [x]` 末尾补注、或新增 `- [ ]` 待办行；严禁删既有行、改回 `[ ]`、篡改原正文、改动非待办行/标题/顶部 `> **最后更新：**` 行，不得触碰其他 `docs/plan/*.md`）；
3. `tools/tests/orch_std_1_schema_test.ts`：修复基线既有 2 败（动态取 `AF<afMax+1>` 模拟追加），并在 `preflight_hooks_tickets_test.ts` / `orchestrator_v1_1_test.ts` 补齐单元与钩子测试锁。

## 不做什么

- 不触碰 `compiler/`、`library/`、`docs/design/specs/`、`docs/design/archive/`、`docs/ledger/`、`formal/`；
- 不放开 `docs/plan/` 下除 `todo.md` 外的任何文件。

## 完成标准

1. 单元与真实入口验证通过（真实 `git commit` 经 `tools/githooks/pre-commit` 校验 `todo.md` 正反例；真实 CLI `node tools/preflight.ts` 第 7 项校验台账链接路径放行与锚点/文字篡改拦截）；
2. `node tools/tests/orch_std_1_schema_test.ts` 及全部受影响单测通过；
3. `node tools/preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop` 与 `node compiler/tools/docs_audit.ts --all` 均退出码 `0`。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收（`agy-code`，2026-12-05，手动工具单）
- **分支与工作位置：** `T-20261205-tools-ledger-relink-and-accept-todo`（独立 worktree `F:/projects/.worktrees/jenny/T-20261205-tools-ledger-relink-and-accept-todo`；未合入、未推送）
- **核心提交：** 实现 `8db180c9`（`feat(tools)`，7 个文件 +157/-19）、任务日志 `08a04b8b`（`docs(tasks)`）、本交接单与汇总补齐一笔
- **任务日志：** [`docs/log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md`](../log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md)
- **提交态实测：**
  - `tools/tests/orch_std_1_schema_test.ts` **49/0**（修复基线 2 败）、`tickets_parse_test` 17/0、`ledger_seq_test` 14/0、`context_packer_test` 64/0、`orch_std_2b_loop_test` 77/0、`orchestrator_std_factory_test` 13/0；新增 `ledger_rules` 链接归一化 6/6 + `accept_rules`/`prompts` `todo.md` 12/12 全绿；
  - 真实入口验证全绿（临时共享克隆中真实 `git commit` 触发 `pre-commit`：勾选 `todo.md` 放行、改顶部最后更新行拒绝、新建 `docs/plan/other_probe.md` 拒绝；真实 CLI `preflight.ts` 第 7 项：台账仅改相对链接路径含中文锚点 PASS、篡改锚点或链接文字 FAIL）；
  - `docs_audit.ts --all` 退出码 `0`（核心文档 0 失效链接）；`preflight.ts` 退出码 `0`。
- **说明：** Windows 本机未安装 `compiler/node_modules/typescript` 且 `orchestrator_v1_1_test.ts` 中 32 条依赖 `/bin/bash` / Linux `tar` 的模拟用例受系统环境限制，请验收线（或在 Linux 环境）顺带复跑 `npm --prefix tools run typecheck` 与全套 `npm --prefix tools test`。
