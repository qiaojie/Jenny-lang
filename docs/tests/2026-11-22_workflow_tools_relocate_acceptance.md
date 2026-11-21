# 研发流程与编排工具迁入顶层 `tools/`（单 2b：`T-20261122-workflow-tools-relocate`）独立验收报告

- **验收 Agent：** `agy-acceptance`
- **日期：** 2026-11-22
- **实施 Agent：** `claude-code`
- **任务单与日志：** [`T-20261122-workflow-tools-relocate.md`](../handoff/T-20261122-workflow-tools-relocate.md)、[任务日志](../log/tasks/T-20261122-workflow-tools-relocate.md)
- **验收对象：** 分支 `workflow-tools-relocate` 提交 `3868b033`（相对 `develop` merge-base `698bdba2` 共 3 个提交：`4831e193`、`b6c5458b`、`3868b033`）
- **最终结论：** **已验收（一次通过，准予合回 `develop`）**

---

## 1. 迁移范围、零残留与独立复测实绩（基于 `git archive 3868b033` 干净导出副本 + 预演合并副本）

| 检查项 | 执行位置与命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| `git mv` 迁移与历史保留 | `git diff --stat -M 698bdba2..3868b033` | 14 个工具与单测文件全部为 Git `rename`（相似度 89%～100%）：`preflight.ts`、`tickets.ts`、`orchestrator.ts`、`orchestrator/*.ts` → `tools/`，两套单测 → `tools/tests/`；编译器工具（`regress`、`spec_corpus`、`fuzz`、`impact_scan` 等）原位不动，`compiler/package.json` 零改动 | 通过 |
| 零残留核查 | `grep -rnE "compiler/(tools\|tests/tools)/(preflight\|tickets\|orchestrator)" tools/ compiler/ docs/rules/` | 仅剩 `tools/githooks/{pre-commit,commit-msg}` 中 4 行旧分支兼容回退代码（交接单允许），其余全部清零 | 通过 |
| 双处类型检查 | 导出副本 `cd compiler && npm run typecheck` 与 `cd tools && npm run typecheck` | 两处均 **0 错误**（`tools/tsconfig.json` 继承 `compiler/tsconfig.json` 并复用 `../compiler/node_modules`，零重复装包，正确排除 `vscode-jenny/**`） | 通过 |
| 编排器单测（纯导出目录） | 无 `.git` 且无 `node_modules` 导出目录裸跑 `node tools/tests/orchestrator_v1_test.ts` | **141 / 141 断言全过，失败 0，退出码 `0`**（耗时 18s） | 通过 |
| 地基单测（双姿态） | 无 `.git` 导出目录裸跑 `node tools/tests/preflight_hooks_tickets_test.ts`（无 `node_modules` / 软链 `compiler/node_modules`） | 无依赖姿态 **100 / 100 全过**（81s，第 11 组优雅跳过不报错）；带 `node_modules` 姿态 **103 / 103 全过**（86s，第 11 组类型守卫全过） | 通过 |
| 新路径自举与 `tickets.ts` | 工作树 `node tools/preflight.ts --task T-20261122-workflow-tools-relocate --base develop` 与 `node tools/tickets.ts status --active-only` | `preflight` **退出码 `0`**（第 1 项输出 `tools 类型检查通过`，第 8 项 `patch_census` 合计 `S=51 F=22 T=6 R=271 W=103 K=36 G=9`）；`tickets.ts` 退出码 `0`（108 张交接单无报错） | 通过 |
| 预演合并 + 门禁（`MERGE_GATE` 标准） | `workflow-tools-relocate` 与 `develop`（`698bdba2`）预演 `--no-ff` 合并副本 | **零冲突**；`docs_links.ts` 本单新增/修改文档断链 **0**（全仓既有 110 缺失未变）；`regress --catalog` **309 / 309** 一致；`regress --full --with-cli` **40 / 40 全绿** + `E16x` 1773×6 遍差异 **0**（耗时 203.0s） | 通过 |

---

## 2. 独立撤回变异（`M1`～`M3`，验证新增 `tools` 类型检查守卫）

在软链 `compiler/node_modules` 的无 `.git` 导出副本上逐刀注入，跑完自动销毁：

| 编号 | 变异内容 | 实测结果 | 判定 |
| :--- | :--- | :--- | :---: |
| `M1` | 撤回 `tools/preflight.ts` `runToolsTypecheck`（恒返回 `{ skipped: true, ok: true }`） | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`，100 过 3 败：第 11 组 preflight 拦截、钩子拦截、通过提示 3 条全红） | 捕获 |
| `M2` | 去掉 `tools/preflight.ts` `isToolsTs` 对 `tools/vscode-jenny/` 的豁免 | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`，102 过 1 败：`vscode-jenny` 豁免断言变红） | 捕获 |
| `M3` | 撤回 `tools/preflight.ts` `hookPreCommit` 中的 `staged.some(isToolsTs)` 守卫 | `preflight_hooks_tickets_test.ts` 精准变红（`exit=1`，102 过 1 败：`pre-commit` 钩子拒绝断言变红） | 捕获 |

---

## 3. 自定口径核对与最终结论

- **任务日志 4 条自定口径核对**：
  1. `tools` 类型检查作为 `preflight` 第 1 项子步骤（保持 8 项检查结构与退出码语义不变）；
  2. 缺少 `compiler/node_modules/typescript` 时跳过并打印提示、不阻塞无依赖环境；
  3. 单测第 11 组按有无 `node_modules` 自适应断言（100 / 103 条）；
  4. 保留历史文档正文不改写，仅同步 `T-20261121-orchestrator-v1.md` 中因 `git mv` 失效的 3 个相对链接目标以保零断链；
  **4 条口径全部合理，予以核准**。
- **修复性质**：纯目录迁移与新增守卫，无补丁式修复。
- **最终结论**：**已验收**。可立即合回 `develop` 并清理本单工作树；合入推送后，`origin/develop` 即具备完整定型的顶层 `tools/` 编排器与流程工具，可直接启动 **`D209` 首轮真实端到端试跑**。
