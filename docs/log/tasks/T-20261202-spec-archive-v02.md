# T-20261202-spec-archive-v02：v0.2 规范底稿与已完成提案归档

- **任务**：归档只读守卫精准化、冻结 `v0.2` 规范底稿、归档 20 份提案、历史链接改指归档
- **交接单**：[`docs/handoff/T-20261202-spec-archive-v02.md`](../../handoff/T-20261202-spec-archive-v02.md)
- **分支 / 起点**：`T-20261202-spec-archive-v02` / `develop` `3f0f8bbc`
- **实施**：`claude-code`，2026-12-04（手动单，独立 worktree）
- **状态**：🔎 自检通过，待独立验收
- 无需更新台账。

## 1. 先写用例

`tools/tests/preflight_hooks_tickets_test.ts` 新增第 14 组（preflight、真钩子提交、`docs_links --into-archive`）。实现前 22 过 / 6 红（四条“`docs(archive)` 应放行”和两条迁入改链）；实现后 28 / 28。

## 2. 实现要点

- 规则单一入口 `archiveViolations`（`tools/preflight.ts`）：非 `A` 一律拒；`A` 须落在 base 里不存在的子目录；主题须匹配 `docs(archive):`。
- `pre-commit` 拿不到提交信息，主题由 `commit-msg` 查；人工提交同样适用，合并提交跳过。
- preflight 第 3 项：终态净 diff 加逐提交扫描。
- 编排器收单仍用 `findForbiddenPaths`，编排单依旧一律不许碰归档目录。

## 3. 实测（提交 `995b213a`）

| 项 | 结果 |
| :--- | :--- |
| `grammar-check` / `diag-check` / `attr-check` / `builtin-check` | 均退出码 0 |
| `node compiler/tools/spec_audit.ts` | 退出码 0 |
| `node compiler/tools/regress.ts` | 46 / 46 项通过，481.3 秒 |
| `node compiler/tools/docs_audit.ts --all` | 核心文档失效链接 0；全仓（不含归档）179 个，起点在同一 worktree 为 197 个 |
| 新增失效链接（归档外，按“文件 + 目标名”与主工作区起点比对） | 仅 2 处指向 `.jenny-cache/`（本地忽略目录，worktree 里没有），非本单引入 |
| 底稿快照与 `3f0f8bbc` 的 blob 哈希 | 全部一致 |
| `git diff 3f0f8bbc HEAD -- docs/design/archive/v2.0/` | 空 |
| 改链脚本 | 1358 处 / 214 个文件；重跑 0 处 |
| 只改链接核对 | 归档外的 `.md` 除链接目标与提案路径外，仅有手写的状态补记、承接补记和工具提交的文档改动 |
| 草稿目录克隆上的守卫实测 | 改底稿、改归档提案、删归档 README、移出、追加、改 `v2.0/` 六种均被 `pre-commit` 拒绝；绕过钩子造坏提交后 preflight 第 3 项 FAIL |

### preflight（提交 `9b4ac467`，基准 `develop` `3f0f8bbc`）

退出码 1。第 1～6、8 项 PASS（`impact_scan` 165.0 秒、预测外变化 0），第 9 项 SKIP，第 7 项 FAIL（11 条台账状态列里的提案链接被改写；链接路径归一后违规 0 条）。处理方式待用户裁定，见交接单汇总。

## 4. `tools/` 单测（`npm --prefix tools test`，提交 `2f519d1f` 之前的同一工作树）

`preflight_hooks_tickets` 196 / 0、`orchestrator_v1` 299 / 0、`orchestrator_v1_1` 236 / 0、`formal_check` 126 / 0（另 3 项 SKIP：`formal/.lake` 未构建）、其余各组通过；**`orch_std_1_schema` 45 过 / 2 败**，起点 `3f0f8bbc` 导出副本上复现同样 2 败，非本单引入。
