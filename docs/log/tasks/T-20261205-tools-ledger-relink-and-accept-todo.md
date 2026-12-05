# T-20261205-tools-ledger-relink-and-accept-todo：台账状态列链接路径放行、验收线精准勾选 `todo.md` 与 `orch_std_1_schema` 基线修复

- **Agent：** agy-code（手动工具单，独立 worktree `F:/projects/.worktrees/jenny/T-20261205-tools-ledger-relink-and-accept-todo`）
- **状态：** 🔎 返工自检通过，待独立复核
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

---

## 返工修复（响应独立验收 `cd2735c9`，2026-12-05）

验收报告：[`docs/tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md`](../../tests/2026-12-05_tools_ledger_relink_and_accept_todo_acceptance.md)（结论：`REWORK`，必改 `R1`/`R2` + 顺带 `R3`/`R4`）。

### 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增/强化测试 | 状态 |
| :--- | :--- | :--- | :--- | :-: | :--- | :-: |
| **`R1`（`H21`）**：`std_factory` FC-5 未放行 `docs/plan/todo.md`，与 `promptStdAccepting` 自相矛盾 | `std_factory` 全任务范围白名单漏同步 | `tools/orchestrator/accept_rules.ts` `checkStdFactoryTaskScope`（被 `gates.ts` `runStdPreflightGate` 与 `computeStdAcceptanceFacts` 两处共用，无平行白名单；`STD_DESIGN_WRITE_RULES` 为设计阶段，不应写 `todo.md`） | 在 `checkStdFactoryTaskScope` 白名单及注释中同步放行 `p === "docs/plan/todo.md"`，仍严格拦截 `docs/plan/` 下其他文件 | **根本**（改在 FC-5 唯一真值源，上下游两处门禁自动同步） | `tools/tests/orchestrator_std_factory_test.ts` `5.1` 补 `docs/plan/todo.md` 放行与 `docs/plan/other.md` 拦截断言（先红后绿） | 已关闭（待复核） |
| **`R2`（`M2` 逃逸）**：外链测试写成裸 URL 未锁住 `normalizeMarkdownLinkPaths` 第 204 行保护分支 | 测试夹具未走被测正则路径 | `tools/tests/preflight_hooks_tickets_test.ts` `unitTests()` 台账链接路径用例集 | `linkCardBase` 改用真正 Markdown 外链 `[外链](https://example.com/a)` 与纯锚点 `[§1](#sec-1)`，补齐改外链 URL、相对改外链、纯 `#锚点` 改相对+锚点、协议相对 URL `//...` 4 条拦截断言 | **根本（测试锁）**（M2 撤回第 204 行后 3 条外链/协议相对断言精准变红，退出码 1；纯 `#锚点` 另由第 207 行 `pathPart === ""` 双保险守卫） | `tools/tests/preflight_hooks_tickets_test.ts`（`JENNY_PHT_ONLY=u` 25 → 28 条） | 已关闭（待复核） |
| **`R3`（`H08`）**：`normalizeMarkdownLinkPaths` 漏排协议相对 URL `//...` | URL 外链守卫正则漏协议相对形式 | `tools/lib/ledger_rules.ts` `normalizeMarkdownLinkPaths`（第 7 项、`pre-commit`、`accept_rules.ts` 唯一共用入口） | 保护正则收紧为 `/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i` 并更新注释 | **根本**（改在唯一真值源，全链路生效） | 由 `R2` 第 4 条 `//evil.example/...` 单元断言（先红 27/1 → 绿 28/0）与真实 CLI `preflight.ts` 第 7 项探针共同锁定 | 已关闭（待复核） |
| **`R4`（`H18`）**：`todoCheckOnlyViolation` 在前缀包含条目反序勾选时贪心误拒 | 集合匹配未按前缀长度排序 | `tools/orchestrator/accept_rules.ts` `todoCheckOnlyViolation`（唯一 `todo.md` 守卫） | 解析 `removed` 后按 `body.length` 降序遍历，且对每个 `removed` 优先选择 `newBody === r.body` 精确匹配、次选 `newBody.startsWith(r.body)` 前缀匹配 | **根本**（消除贪心顺序依赖，无特判与侧信道） | `tools/tests/orchestrator_v1_1_test.ts` 第 `[8]` 组补前缀包含反序双勾回归断言（先红后绿） | 已关闭（待复核） |

未引入任何 `TEMP(...)` 临时补丁。

### 返工提交

- `8fdc643b`：`[agy-code] fix(tools): 修复独立验收返工 R1-R4（FC-5 放行 todo.md、外链单测锁、协议相对 URL 与前缀匹配）`（5 个文件，+44 / -12）
- 本返工日志与交接单返工汇总提交（`docs(tasks)`）

### 返工验证（提交态 `8fdc643b` 实测）

1. **红灯先行验证**：改实现前，新增断言精准变红——`R1` 触发 `FC-5 拦截`、`R3` 触发 `JENNY_PHT_ONLY=u` 27/1 失败（`//...` 用例）、`R4` 触发 `todoCheckOnlyViolation` 误拒 `- [ ] 切片甲（补充）`。
2. **`tools/tests/*_test.ts` 全套复跑**：
   - `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts`：**28 通过，0 失败**（退出码 `0`）
   - `node tools/tests/orchestrator_std_factory_test.ts`：**13 通过，0 失败**（退出码 `0`，含 `5.1` FC-5 放行 `todo.md` / 拦截 `docs/plan/other.md`）
   - `node tools/tests/orch_std_1_schema_test.ts`：**49 通过，0 失败**（退出码 `0`）
   - `node tools/tests/tickets_parse_test.ts`：**17 通过，0 失败**（退出码 `0`）
   - `node tools/tests/ledger_seq_test.ts`：**14 通过，0 失败**（退出码 `0`）
   - `node tools/tests/context_packer_test.ts`：**64 通过，0 失败**（退出码 `0`）
   - `node tools/tests/orch_std_2b_loop_test.ts`：**77 通过，0 失败**（退出码 `0`）
3. **全仓台账模拟重定位回归**：全仓 `docs/ledger/*.md` 35 处 `../design/specs/` 链接模拟改路径 → **0 报错**。
4. **撤回变异 `M2` + 真实 CLI / `git commit` 钩子端到端验证（独立临时共享克隆，测完已清理）**：
   - 撤回变异 `M2`（临时克隆中删除 `tools/lib/ledger_rules.ts:204` 保护行后运行 `JENNY_PHT_ONLY=u node tools/tests/preflight_hooks_tickets_test.ts`）：**退出码 1**，精准 3 条断言变红（改动 Markdown 外链 URL、相对路径替换为外链、相对路径替换为协议相对 URL；纯 `#锚点` 另由第 207 行 `pathPart === ""` 双保险守卫）；
   - 真实 `git commit`（`tools/githooks/pre-commit`）在 `orch/T-20261205-probe-todo-acc` 分支：勾选 `docs/plan/todo.md` 放行（退出码 `0`）；改顶部 `> **最后更新：**` 行拒绝（`非待办行`）；新建 `docs/plan/other_probe.md` 拒绝（`不在验收线可写范围内`）；
   - 真实 CLI `node tools/preflight.ts` 第 7 项：`BG1` 仅改相对链接路径（保留中文 `#锚点`）`[PASS]`；替换为协议相对 URL `//evil.example/...`、改 `#锚点`、改显示文字均 `[FAIL]`；
   - 单元扩展断言：`ledger_rules` 9/9 + `accept_rules`（含 `R1` FC-5 & `R4` 前缀反序/精确匹配）& `prompts` 16/16 全过。
5. **`node compiler/tools/docs_audit.ts --all`**：退出码 `0`（核心文档失效链接 0 个，229 文件）。
6. **`node tools/preflight.ts --task T-20261205-tools-ledger-relink-and-accept-todo --base develop`**：将于返工日志与交接单提交后在最终提交态复跑确认退出码 `0`。
