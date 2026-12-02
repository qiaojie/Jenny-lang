# T-20261202-orch-rate-limit-wait 返工复核报告

- **验收线：** `claude-acceptance`，2026-12-03
- **首轮报告：** [`2026-12-03_orch_rate_limit_wait_acceptance.md`](./2026-12-03_orch_rate_limit_wait_acceptance.md)（退回返工，`test_gap`）
- **返工提交：** `b1915c00`（`claude-code`）
- **合入前对齐：** 验收线在本单 worktree 把本地 `develop`（`3dc45b29`，已含 `T-20261202-orch-wave2-friction`）合入本单分支，单独一笔合并提交 `4a2be901`。复核实测都在这棵合并树上做，也就是将要合入 `develop` 的那棵树。
- **结论：** **已验收**

## 1. 返工核对

| 必改项 | 返工内容 | 核对 |
| :--- | :--- | :--- |
| 1 | v1.1 用例组 28 加 1 条：`is_error: false` 且带 `api_error_status: 429` 或 `api_error_type: "rate_limit_error"` 的信封不算撞限 | ✅ 两种信封都覆盖 |
| 2 | v1 用例组 15 加 (g)：他单写的全局标记需等 9 小时 → 不调用 agy、不 sleep，熔断 `RUNTIME_ERROR` 且背景写明“其他批次” | ✅ 照搬探针 H08 |
| 3 | 任务日志补 X3、X4 变红记录 | ✅ |

返工只动了 `tools/tests/` 两个测试文件与任务日志、交接单，`tools/orchestrator/` 实现代码没改（`git diff ed7436af b1915c00 --stat` 实测）。

**撤回变异复测（合并树、验收线自己重做）：**
- X3（删 `is_error` 守卫）：v1.1 235 / 236，失败的正是新加的那一条；
- X4（`waitGlobalRateLimit` 上限检查改 `if (false)`）：v1 用例组 15 失败 1 条，正是新加的 (g)。

两刀改完都已恢复，`git status` 为空。

## 2. 合并解冲突清单

| 文件 | 冲突 | 取舍 |
| :--- | :--- | :--- |
| `tools/tests/orchestrator_v1_test.ts` | 导入行；用例组 14（friction）与 15（本单）同位置新增；`main` 调用 | 以 `develop` 版本为底：`runner_local` 导入取 `develop` 的（带 `AGENT_SHELL_TIMEOUTS` / `withAgentShellTimeouts`），`state_machine` 导入取本单的（带 `RATE_LIMIT_*` / `rateLimitMarkerPath`）；`QueueItem.rateLimit`、`MockRunner` 撞限分支、`Env.ctx` 签名、用例组 15 全部接入；`main` 中 `case14` 后接 `case15` |
| `tools/tests/orchestrator_v1_1_test.ts` | 用例组 27 与 28 同位置新增；`main` 调用 | 以 `develop` 版本为底，`runner_local` 导入补 `detectRateLimit` / `parseResetAt`，用例组 28 接在 27 之后，`main` 中 `case27` 后接 `case28` |
| `docs/design/tools/agent_orchestrator_design.md` | 修改日志同位置各加一行 | 两行并存 |
| `tools/orchestrator/runner_local.ts` | 自动合并（无冲突） | 核对 `runAgent`：子进程环境走 `withAgentShellTimeouts(opts.cli, env0)`，会话记录兜底带 `startedMs` 时间下限，两边改动都在 |

合并后相对 `develop` 的改动只有本单的 9 个文件（实现、测试、设计文档、任务日志、交接单、验收报告与探针）。

## 3. 门禁实测（合并树 `4a2be901`）

| 项 | 结果 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 退出码 0 |
| `orchestrator_v1_test` | 299 / 299 通过（friction 289 + 本单 9 + 返工 1） |
| `orchestrator_v1_1_test` | 236 / 236 通过（friction 217 + 本单 18 + 返工 1） |
| `preflight_hooks_tickets_test` | 168 / 168 通过 |
| `preflight --task T-20261202-orch-rate-limit-wait --base develop` | 全部通过（1–5 PASS，6–9 SKIP） |
| 导出副本 `regress --full --with-cli`（合入 `develop` 前） | **45 / 45 + E16x**（2893 条 × 6 遍含逐条起进程，差异 0），退出码 0，655.4 秒 |
| 导出副本 `regress --catalog` | 309 / 309 一致 |
| `docs_audit` | 失效链接 0（207 个文件） |
| 首轮留出探针 A / B | 22 / 22、6 / 6 通过 |

## 需留意事项（告知）

1. 首轮报告“需留意事项”第 2～5 条仍然有效：批次串行，等待会挡住整批；重启后撞限次数重计，续跑用原提示词；`agy` 识别是初版宽匹配；真实 CLI 撞限现场未观察。
2. 返工子 Agent 把交接单节标题写成“## 返工完成情况汇总”（preflight 第 2 项要求标题含“完成情况汇总”），合理。

## 流程摩擦

1. 首轮派返工时我写的节标题“## 返工完成情况”过不了 preflight 第 2 项，返工方自行改名。验收线派返工时，节标题应直接用“完成情况汇总”结尾。
