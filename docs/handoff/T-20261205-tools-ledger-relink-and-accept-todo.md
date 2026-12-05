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

## 验收结论

- **结论：** 退回返工（2026-12-05，`agy-acceptance` 独立验收，待验提交 `16128d45`）
- **验收报告：** [`docs/tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md`](../tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md)
- **返工项汇总（修齐后提交复验）：**
  1. **`R1`（必改，`std_factory` FC-5 冲突）**：`prompts.ts` 的 `promptStdAccepting` 主动要求标准库验收线勾选 `docs/plan/todo.md`，但同批 `accept_rules.ts` 的 `checkStdFactoryTaskScope` 漏放行 `docs/plan/todo.md`（留出探针 `H21` 实测触发 FC-5 硬红线，返工或合入冲突重验会卡死）。请同步更新 `checkStdFactoryTaskScope` 并在 `orchestrator_std_factory_test.ts` 补正反例断言。
  2. **`R2`（必改，撤回变异 `M2` 逃逸）**：`preflight_hooks_tickets_test.ts:352-356` 外链用例写成裸 URL `https://example.com/a` 而非 Markdown 链接 `[...](https://...)`，删掉 `normalizeMarkdownLinkPaths` 外链/纯锚点保护整行后单测 25/25 照常通过。请改为真正的 Markdown 外链并补齐外链改动、相对改外链、纯 `#锚点` 与协议相对 URL 拦截断言。
  3. **`R3`（顺带小修，`H08`）**：`normalizeMarkdownLinkPaths` 保护正则补排除协议相对 URL `//...`（`/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i`）。
  4. **`R4`（顺带小修，`H18`）**：`todoCheckOnlyViolation` 匹配 `removed` 时改为优先精确匹配 / 按 `body.length` 降序匹配，消除前缀包含条目反序勾选时的贪心误拒，并在 `orchestrator_v1_1_test.ts` `[8]` 补 1 条回归断言。


## 完成情况汇总（返工）

- **状态：** 🔎 返工自检通过，待独立复核（`agy-code`，2026-12-05，响应验收退回 `cd2735c9`）
- **返工修复提交：** `8fdc643b`（`fix(tools)`，5 个文件 +44 / -12）与本返工日志/汇总提交（`docs(tasks)`）；未合入、未推送
- **4 项返工闭环：**
  1. **`R1`（必改，根本）**：`tools/orchestrator/accept_rules.ts` `checkStdFactoryTaskScope` 白名单同步放行 `docs/plan/todo.md`（仍严禁其他 `docs/plan/*.md`），并在 `tools/tests/orchestrator_std_factory_test.ts` `5.1` 补齐正反例断言（先红后绿）；
  2. **`R2`（必改，测试锁）**：`tools/tests/preflight_hooks_tickets_test.ts` 将 `linkCardBase` 外链改为真正 Markdown 链接 `[外链](https://example.com/a)` 与 `[§1](#sec-1)`，补齐改外链 URL、相对改外链、纯 `#锚点` 改相对+锚点、协议相对 URL `//...` 4 条拦截断言；临时共享克隆内实跑 `M2` 撤回变异（删 `ledger_rules.ts:204`），`JENNY_PHT_ONLY=u` 精准 3 条外链/协议相对断言变红（退出码 `1`，纯 `#锚点` 另由第 207 行 `pathPart === ""` 双保险守卫）；
  3. **`R3`（顺带，根本）**：`tools/lib/ledger_rules.ts` `normalizeMarkdownLinkPaths` 保护正则收紧为 `/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i`，由单元断言与真实 CLI `preflight.ts` 第 7 项共同锁定；
  4. **`R4`（顺带，根本）**：`tools/orchestrator/accept_rules.ts` `todoCheckOnlyViolation` 按 `removed` 原正文长度降序匹配并优先精确匹配，消除前缀包含条目反序勾选贪心误拒，在 `tools/tests/orchestrator_v1_1_test.ts` `[8]` 组补齐回归断言。
- **提交态实测（`8fdc643b`）：**
  - `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts` **28 / 0**、`orchestrator_std_factory_test` **13 / 0**、`orch_std_1_schema_test` **49 / 0**、`tickets_parse_test` **17 / 0**、`ledger_seq_test` **14 / 0**、`context_packer_test` **64 / 0**、`orch_std_2b_loop_test` **77 / 0**；
  - 临时共享克隆 `M2` 撤回变异（3 条精准变红退出码 `1`）、真实 `git commit` `pre-commit` 钩子（`todo.md` 放行 / 顶部行拒绝 / 其他 `docs/plan/*.md` 拒绝）、真实 CLI `preflight.ts` 第 7 项（仅改相对路径含中文锚点 PASS；协议相对 `//evil.example`、改 `#锚点`、改显示文字均 FAIL）及全仓 35 处台账模拟重定位（0 报错）全绿；
  - `docs_audit.ts --all` 退出码 `0`（核心文档 0 失效链接）；`preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop` 退出码 `0`。
- **任务日志：** [`docs/log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md`](../log/tasks/T-20261205-tools-ledger-relink-and-accept-todo.md)

## 复核结论

- **结论：** 已验收（2026-12-05，`agy-acceptance` 独立复核，待验提交 `47340a58`）
- **复核报告：** [`docs/tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance_rework.md`](../tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance_rework.md)
- **要点：** 首轮 4 项返工（`R1` `checkStdFactoryTaskScope` 放行 `docs/plan/todo.md`、`R2` Markdown 外链与纯 `#锚点` 单测锁、`R3` 协议相对 URL `//...` 拦截、`R4` `todoCheckOnlyViolation` 降序+精确匹配）全部根本闭环；临时共享克隆中 `preflight.ts`、`docs_audit.ts --all`、7 套受影响单测、`H01`–`H21`（19/19 通过 + 2 已知边界观察）、真实 CLI `E01`–`E02c`（4/4 通过）及 6 刀撤回变异 `M1`–`M6`（6/6 精准变红，首轮逃逸 `M2` 已彻底封堵）全部通过。已按本单新规则顺手勾选 [`docs/plan/todo.md`](../plan/todo.md) 对应 3 条待办行；未推送、未合入 `develop`，待用户合入。

