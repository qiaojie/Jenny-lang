# T-20261122-workflow-tools-relocate：研发流程与编排工具迁入顶层 `tools/` 目录（单 2b）

- **来自 / 交给：** agy-acceptance → 待用户指派（`claude-code` 或 `agy-code`）
- **分支和起点：** `workflow-tools-relocate`（起点 `develop` `698bdba2`），本文档所在提交
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/workflow-tools-relocate`（不碰主工作区 `/home/ubuntu/workspace/jenny`）
- **必读：**
  - [`docs/rules/project_discipline.md`](../rules/project_discipline.md) 第 6 条（`public/` 开源同步边界）
  - [`compiler/tsconfig.json`](../../compiler/tsconfig.json)、[`tools/githooks/pre-commit`](../../tools/githooks/pre-commit)、[`tools/githooks/commit-msg`](../../tools/githooks/commit-msg)
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)
- **结构设计卡：** 不适用（纯仓库工程工具目录重构与路径同步，零语义逻辑变更）

---

## 背景与目标

`preflight.ts`、`tickets.ts` 与 `orchestrator` 属于项目内部的**多 Agent 研发流程与编排工具**，并非 Jenny 编译器的一部分。此前为借用 `compiler/tsconfig.json` 临时放在 `compiler/tools/` 与 `compiler/tests/tools/` 下，既混淆了 `compiler/` 的职责边界，也会给日后同步开源仓库 `public/compiler/` 增加不必要的排除/翻译包袱。本单在启动 `D209` 真实端到端试跑前，将这批内部流程工具一次性迁回顶层 `tools/` 目录，配齐轻量 `tools/tsconfig.json` 类型检查守卫并同步全部现行调用路径。

---

## 要做什么

### 1. `git mv` 迁移流程与编排工具及单测（保留 Git 历史）

将以下内部流程工具与对应单测从 `compiler/` 移入顶层 `tools/`（注意：**真正属于编译器与语言验证的 `compiler/tools/{regress,spec_corpus,fuzz,impact_scan,docs_links,docs_audit,...}.ts` 保持原位不动**）：

| 原路径 | 新路径 |
| :--- | :--- |
| `compiler/tools/preflight.ts` | `tools/preflight.ts` |
| `compiler/tools/tickets.ts` | `tools/tickets.ts` |
| `compiler/tools/orchestrator.ts` | `tools/orchestrator.ts` |
| `compiler/tools/orchestrator/*.ts`（9 个子模块） | `tools/orchestrator/*.ts` |
| `compiler/tests/tools/preflight_hooks_tickets_test.ts` | `tools/tests/preflight_hooks_tickets_test.ts` |
| `compiler/tests/tools/orchestrator_v1_test.ts` | `tools/tests/orchestrator_v1_test.ts` |

### 2. 顶层 `tools/` 零重复装包的 TypeScript 配置与门禁接入

1. 新建 **`tools/package.json`**：
   ```json
   {
     "name": "jenny-repo-tools",
     "private": true,
     "type": "module",
     "scripts": {
       "typecheck": "node ../compiler/node_modules/typescript/bin/tsc -p tsconfig.json"
     }
   }
   ```
2. 新建 **`tools/tsconfig.json`**：继承 `../compiler/tsconfig.json`（保留 `strict: true`、`noEmit: true`、`erasableSyntaxOnly: true`、`allowImportingTsExtensions: true`），显式配置 `"typeRoots": ["../compiler/node_modules/@types"]`，`include` 覆盖 `./*.ts`、`./orchestrator/**/*.ts`、`./tests/**/*.ts`，**`exclude` 排除 `vscode-jenny/**` 与 `node_modules`**（避免误扫 VS Code 插件目录报错）。
3. **自动类型检查守卫（不污染 `compiler/tools/regress.ts`）**：
   - 保持 `compiler/tools/regress.ts`（`E19`）纯粹只检查 `compiler/`，不向 `compiler/` 反向耦合顶层 `tools/`；
   - 在 **`tools/preflight.ts`**（第 1 项或单独子检查）中：当 `mb..HEAD` 改动触及 `tools/**/*.ts`（排除 `tools/vscode-jenny/`）且存在 `compiler/node_modules/typescript/bin/tsc` 时，自动运行 `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json`，非零退出即判失败拦截（在 `tools/githooks/pre-commit` 中当暂存区触及 `tools/**/*.ts` 时同样执行该类型检查）。

### 3. 调用路径、相对导入与脚本自定位更新

1. **单测文件（`tools/tests/*_test.ts`）**：
   - 相对导入由 `../../tools/...` 改为 `../...`（如 `../preflight.ts`、`../orchestrator.ts`、`../orchestrator/...`）；
   - 脚本自定位仓库根由 `resolve(import.meta.dirname, "../../..")` 改为 **`resolve(import.meta.dirname, "../..")`**（`tools/tests/` 往上两级即仓库根）；
   - 子进程调用的 `compiler/tools/{preflight,tickets,orchestrator}.ts` 全部改为 `tools/{preflight,tickets,orchestrator}.ts`（而 `compiler/tools/{regress,impact_scan,fuzz}.ts` 仍保留 `compiler/tools/...`）；
   - 单测中新增 1～2 条断言：故意在临时副本的 `tools/*.ts` 注入类型错误（在有 `compiler/node_modules` 时）或验证 `npm --prefix tools run typecheck` 通过。
2. **工具内部命令提示与跨工具调用**：
   - 更新 `tools/{preflight,tickets,orchestrator}.ts` 及 `tools/orchestrator/{gates,prompts,plan_sync,notifier_lark}.ts` 中的 CLI 用法帮助、编排器子命令调用（如 `gates.ts` 调 `node tools/preflight.ts`、`prompts.ts` 提示词、`plan_sync.ts` 决策单命令、`notifier_lark.ts` 完成卡命令）；
   - 核对 `tools/preflight.ts`、`tools/orchestrator/gates.ts`、`tools/orchestrator/runner_local.ts` 中基于 `root` 拼接的编译器路径（`join(root, "compiler", ...)` 如 `compiler/tools/impact_scan.ts`、`compiler/node_modules`、`compiler/src/jenny.ts`）确保全部准确无误。
3. **Git 钩子（`tools/githooks/{pre-commit,commit-msg}`）**：
   - 主路径改为 `tool="$root/tools/preflight.ts"`（若不存在可回退检查 `"$root/compiler/tools/preflight.ts"`，兼容切到旧提交时的平滑过渡），同步更新注释与跳过提示中的路径。

### 4. 现行规范与设计文档路径同步

- 更新以下**现行活跃文档**中的路径引用（`compiler/tools/{preflight,tickets,orchestrator}` → `tools/{preflight,tickets,orchestrator}`，`compiler/tests/tools/*` → `tools/tests/*`）：
  1. [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §3；
  2. [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §2.3；
  3. [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 正文 §2～§7（**注意：设计文档“附录 A：独立评审”为历史评审原文，保持原文不改**；可在文首状态栏或 §7 表末补一行注明单 2b 已迁至顶层 `tools/`）。

---

## 不做什么

- **不搬动编译器自身的工具**（`compiler/tools/{regress,spec_corpus,fuzz,impact_scan,bound_entry_guard,state_guard,docs_links,docs_audit,...}.ts` 全部留原位）。
- **不改写已关闭的历史交接单、任务日志与验收报告**（如 `T-20261121-preflight-hooks-tickets`、`T-20261121-orchestrator-v1` 的交接单/日志/验收报告作为历史证据保留原样）。
- **不在 `tools/` 下执行 `npm install`**（复用 `../compiler/node_modules`，保持零重复依赖）。
- **不改任何业务逻辑或状态机语义**。

---

## 完成标准

1. **零残留核查**：`grep -rnE "compiler/(tools|tests/tools)/(preflight|tickets|orchestrator)" tools/ compiler/ docs/rules/` 输出为**空**（`tools/githooks/` 旧分支兼容回退行除外）。
2. **双处类型检查零错误**：
   - `cd compiler && npm run typecheck` **0 错误**；
   - `cd tools && npm run typecheck` **0 错误**。
3. **两套单测双姿态全绿**（工作树内 + `git archive HEAD` 无 `.git` 临时目录裸跑均退出 `0`）：
   - `node tools/tests/preflight_hooks_tickets_test.ts`；
   - `node tools/tests/orchestrator_v1_test.ts`。
4. **新路径自举与 `tickets.ts` 实跑**：
   - `node tools/preflight.ts --task T-20261122-workflow-tools-relocate --base develop` 退出码为 **`0`**（真实输出写进任务日志）；
   - `node tools/tickets.ts status --active-only` 退出码为 **`0`**。
5. **门禁**：
   - `cd compiler && node tools/regress.ts` 全绿（**40 / 40**）且 `node tools/regress.ts --catalog` 一致（不要求 `--full` / `--with-cli`）；
   - `cd compiler && node tools/docs_links.ts` 本单新增/修改文档断链为 **0**。

---

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261122-workflow-tools-relocate.md`（注明本单无需更新 R15 台账），在本文档末尾追加 `## 完成情况汇总`。
2. 用 `-c core.hooksPath=tools/githooks` 提交，带 `[<现行 Agent 标识>]` 前缀与 `Agent:`、`Task: T-20261122-workflow-tools-relocate` 尾标，**不推送**。
3. 状态只写到 `🔎 自检通过，待独立验收`，通过新路径 `node tools/preflight.ts` 自举检查后再报完成。


---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-22
- **结果：** `preflight.ts / tickets.ts / orchestrator.ts` 与 `orchestrator/` 九个子模块、两套单测已用 `git mv` 从 `compiler/tools/`、`compiler/tests/tools/` 迁到顶层 `tools/`、`tools/tests/`（保留历史；编译器自身工具原位不动）；新增 `tools/package.json` 与 `tools/tsconfig.json`（继承 compiler 配置、复用 `../compiler/node_modules`、排除 `vscode-jenny`）；类型检查守卫放在 `tools/preflight.ts` 第 1 项与 pre-commit 钩子（触及 `tools/**/*.ts` 且有 tsc 时执行，没有 tsc 时跳过不失败），没有放进 `compiler/tools/regress.ts`；Git 钩子主路径改 `tools/preflight.ts` 并保留旧位置回退；单测导入、仓库根自定位、子进程命令、工具内部用法帮助 / 提示词 / 决策单命令与完成卡命令全部同步；协作规范 §3、验收 SOP §2.3、编排设计正文同步（设计文首加迁移注记，附录 A 历史评审原文不改）。零语义逻辑变更。
- **提交：** `b6c5458b`（迁移、配置、守卫、路径与规范同步、单测第 11 组）、以及随后只改文档的提交（任务日志、本节、实测输出）；不推送。
- **验证（提交态实测）：** 零残留核查只剩钩子里 4 行旧分支兼容回退；`cd tools && npm run typecheck` 与 `cd compiler && npm run typecheck` 零错误；两套单测双姿态全绿（单测 1：工作树 103 条、导出目录 100 条；单测 2：两种姿态均 141 条）；3 刀撤回变异（preflight 守卫、钩子守卫、vscode-jenny 豁免）各自精准变红；`regress` 40 / 40、`--catalog` 309 / 309；`docs_links` 本单新增断链 0；新路径自举 `node tools/preflight.ts --task T-20261122-workflow-tools-relocate --base develop` 退出码 `0`，`node tools/tickets.ts status --active-only` 退出 `0`（真实输出在任务日志）。
- **没做 / 遗留：** 历史交接单 / 日志 / 验收报告 / 阶段回顾里的旧路径按交接单要求不改写；编排器要等本单合入 `develop` 之后再启动（worktree 从 `origin/develop` 建，需已包含迁移）。自行定的 4 条口径写在任务日志“做了什么”，请验收线核对。
- **下一步：** 交 `claude-acceptance` 或 `agy-acceptance` 独立验收；通过合入 `develop` 后启动 `D209` 真实端到端试跑。
- **任务日志：** [`T-20261122-workflow-tools-relocate`](../log/tasks/T-20261122-workflow-tools-relocate.md)


---

## 验收结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-11-22
- **依据：** [独立验收报告](../tests/2026-11-22_workflow_tools_relocate_acceptance.md)，验收对象 `3868b033`。
  - 14 个工具与单测文件全部以 `git mv` 干净迁入顶层 `tools/`、`tools/tests/`（保留 Git 历史），编译器工具原位不动；零残留核查仅剩钩子 4 行兼容回退；`compiler` 与 `tools` 双处 `npm run typecheck` 零错误。
  - 无 `.git` 导出目录裸跑 `tools/tests/orchestrator_v1_test.ts` **141 / 141**、`tools/tests/preflight_hooks_tickets_test.ts` 无依赖 **100 / 100** / 带 `node_modules` **103 / 103** 全过；3 组 `tools` 类型守卫撤回变异（`M1`～`M3`）全部精准变红捕获；新路径自举 `node tools/preflight.ts` 退出码 **`0`**；与最新 `develop`（`698bdba2`）预演 `--no-ff` 合并零冲突且 `regress --full --with-cli` **40 / 40 全绿**（含 `E16x` 1773×6 遍零差异）、`--catalog` **309 / 309**、`docs_links` 断链 **0**；日志中 4 条自定口径全部核准。
- 可以合回 `develop`，合入推送后即可用最终顶层 `tools/` 路径启动 `D209` 真实端到端试跑。
