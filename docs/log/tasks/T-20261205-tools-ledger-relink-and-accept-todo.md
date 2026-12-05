# T-20261205-tools-ledger-relink-and-accept-todo：台账状态列链接路径放行、验收线精准勾选 `todo.md` 与 `orch_std_1_schema` 基线修复

- **Agent：** agy-code（手动工具单，独立 worktree `F:/projects/.worktrees/jenny/T-20261205-tools-ledger-relink-and-accept-todo`）
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-12-05 拍板与指令（① `T-20261202-spec-archive-v02` 验收裁定：`Spec-Clean-Cutover` 前让 `preflight.ts` 第 7 项放行“台账状态列仅改链接路径、文字与锚点不变”差异；② 用户 2026-12-05 确认顺手修复编排器验收线无法勾选 `docs/plan/todo.md` 的流程摩擦；③ 顺手修复基线既有 `orch_std_1_schema_test.ts` 2 败）
- **分支和起点：** `T-20261205-tools-ledger-relink-and-accept-todo`，起点 `develop` @ `b576b511`

## 做了什么

| 项 | 改动位置 | 修法性质 | 说明 |
| :-: | :--- | :-: | :--- |
| 1 | `tools/lib/ledger_rules.ts`（`normalizeMarkdownLinkPaths`、`normStatus`） | **根本** | 改在规则唯一定义处（`preflight.ts` 第 7 项、`pre-commit` 与 `accept_rules.ts` 共用）：对相对 Markdown 链接 `[显示文字](路径#锚点)` 仅归一化路径部分为 `<PATH>`，保留显示文字与 `#锚点`；绝对外链（`http://`/`https://`/`mailto:`）与纯 `#锚点` 不归一；删去链接壳、篡改文字或锚点仍严格拦截。 |
| 2 | `tools/orchestrator/accept_rules.ts`（`ACCEPT_WRITE_RULES`、`classifyAcceptPath`、`todoCheckOnlyViolation`、`checkAcceptanceChange`）+ `tools/orchestrator/prompts.ts` + `docs/rules/acceptance_sop.md` | **根本** | 改在验收线可写范围唯一定义处（`pre-commit` 钩子、编排器 `intakeAcceptance` 收单、提示词 `renderAcceptWriteRules` 三端自动同步）：仅放开 `docs/plan/todo.md` 单文件（绝不放开 `docs/plan/` 下其他文件），`todoCheckOnlyViolation` 仅允许勾选既有 `- [ ]` → `- [x]` 并在原正文末尾追加结论/报告链接、既有 `- [x]` 末尾补注、或新增 `- [ ]` 待办行；严禁删既有行、改回 `[ ]`、篡改原正文、改标题/说明/顶部 `> **最后更新：**` 行（防并行批次冲突）。 |
| 3 | `tools/tests/orch_std_1_schema_test.ts`（第 `[6]` 节）+ `tools/tests/{preflight_hooks_tickets_test,orchestrator_v1_1_test}.ts` | **根本（测试锁）** | 修复 `orch_std_1_schema_test.ts` 在 `AF1` 登记后硬编码 `afMax === 0` 与重复追加 `AF1` 导致的基线 2 败（改为动态取 `AF<afMax+1>` 模拟追加与篡改）；在两份主测试套件中补齐表格/卡片链接路径放行与篡改拦截、`todo.md` 全边界正反例及 `pre-commit` 钩子断言。 |

未引入任何 `TEMP(...)` 临时补丁。

## 提交

- `8db180c9`：`[agy-code] feat(tools): 台账只追加放行仅改链接路径、验收线精准放开勾选 todo.md 并修复 orch_std_1_schema 基线 2 败`（7 个文件，+157 / -19）
- 本任务日志提交（`docs(tasks)`）

## 验证（提交态 `8db180c9` 实测）

1. **红灯先行验证**：实现前新增的 `todo.md` 单元断言与验收分支 `pre-commit` 钩子断言均精准变红（旧钩子报 `docs/plan/todo.md：不在验收线可写范围内`）。
2. **`tools/tests/*_test.ts` 单测套件（Windows 原生可运行全 6 套）**：
   - `node tools/tests/orch_std_1_schema_test.ts`：**49 通过，0 失败**（退出码 `0`，修复基线 2 败）
   - `node tools/tests/tickets_parse_test.ts`：**17 通过，0 失败**（退出码 `0`）
   - `node tools/tests/ledger_seq_test.ts`：**14 通过，0 失败**（退出码 `0`）
   - `node tools/tests/context_packer_test.ts`：**64 通过，0 失败**（退出码 `0`）
   - `node tools/tests/orch_std_2b_loop_test.ts`：**77 通过，0 失败**（退出码 `0`）
   - `node tools/tests/orchestrator_std_factory_test.ts`：**13 通过，0 失败**（退出码 `0`）
   - 另 `ledger_rules` 链接归一化 6/6 断言 + `accept_rules` & `prompts` `todo.md` 12/12 断言全部通过。
3. **真实 CLI 入口与真实 `git commit` 钩子实测（独立临时共享克隆，测完已清理）**：
   - 真实 `git commit`（经 `tools/githooks/pre-commit`）于 `orch/T-20261205-probe-todo-acc` 分支勾选 `docs/plan/todo.md` 待办行 → **退出码 0（放行）**；
   - 真实 `git commit` 篡改 `docs/plan/todo.md` 顶部 `> **最后更新：**` 行 → **退出码 1（拒绝：“不得改动或删除非待办行”）**；
   - 真实 `git commit` 新建 `docs/plan/other_probe.md` → **退出码 1（拒绝：“不在验收线可写范围内”）**；
   - 真实 CLI `node tools/preflight.ts --task ... --skip-impact --skip-census` 对 `docs/ledger/builtin_gaps.md` 仅改 `P-37` 相对链接路径（保留显示文字与中文 `#附录-d用户拍板结论2026-12-02` 锚点）→ **第 7 项 `[PASS]`**；
   - 真实 CLI `node tools/preflight.ts` 篡改该链接 `#锚点` 或显示文字 → **第 7 项 `[FAIL]`**。
4. **`node compiler/tools/docs_audit.ts --all`**：退出码 `0`（核心文档失效链接 0 个，228 文件）。
5. **`node tools/preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop`**：将于本日志提交后在最终提交态复跑确认退出码 `0`。

## 没做 / 交接

- 本单未合入 `develop`、未推送远端；
- Windows 本机无 `compiler/node_modules/typescript` 安装（`npm --prefix compiler ci` 未运行）且 `orchestrator_v1_1_test.ts` 中 32 条涉及 `/bin/bash` / Linux `tar` 的模拟场景受 Windows 环境限制，建议在独立验收（或在 Linux 环境）顺带复跑 `npm --prefix tools run typecheck` 与全套 `npm --prefix tools test`。
- 本单合入后即解除 `Spec-Clean-Cutover`（第 4 单）的最后前置依赖。

## 需留意事项（告知）

1. **验收线改 `docs/plan/todo.md` 不触发回归重跑**：`docs/plan/todo.md` 已在 `tools/orchestrator/gates.ts` `isRegressNeutralPath` 中性路径白名单内，验收线勾选待办不会导致重复跑回归。
2. **关于 `docs/plan/todo.md` 顶部 `> **最后更新：**` 行**：守卫刻意禁止验收线改动该行，以防并行批次合入时高频撞冲突；顶部汇总行仍留待波次出口或人工/专门收口提交统一刷新。

## 流程摩擦

无。
