# T-20261202-orch-wave2-friction 独立验收报告

- **验收线：** `claude-acceptance`，2026-12-03
- **验收对象：** 分支 `T-20261202-orch-wave2-friction` @ `0e6b100c`（实现提交 `f68a7e5b`），起点 `b6bd34cf`
- **对齐方式：** 手动单。在 `git clone --shared` 临时克隆里把当前本地 `develop`（`a50183cb`）`--no-ff` 试合进本单分支，**无冲突**；门禁在这棵试合树（`5bcebbdb`，只在临时克隆里存在）及其 `git archive` 导出副本上实测，测完删除。
- **交接单：** [`T-20261202-orch-wave2-friction`](../handoff/T-20261202-orch-wave2-friction.md)；任务日志：[`docs/log/tasks/T-20261202-orch-wave2-friction.md`](../log/tasks/T-20261202-orch-wave2-friction.md)
- **结论：** **已验收**。7 项修复均为根本修法；实施方请验收线确认的超时变量口径已用真实 `claude` CLI 对照实测确认生效。

## 1. 门禁实测（试合树 `5bcebbdb`）

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| tools 类型检查 | `compiler/node_modules/.bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0 |
| 编排器单测 v1 | `node tools/tests/orchestrator_v1_test.ts` | 289 / 289 通过（与实施日志一致） |
| 编排器单测 v1.1 | `node tools/tests/orchestrator_v1_1_test.ts` | 217 / 217 通过（一致） |
| preflight / 钩子 / tickets | `node tools/tests/preflight_hooks_tickets_test.ts` | 168 / 168 通过（一致） |
| preflight | `node tools/preflight.ts --task T-20261202-orch-wave2-friction --base develop` | 全部通过（1–5 PASS，6–9 SKIP） |
| 回归 | 导出副本 `node tools/regress.ts --full` | **45 / 45 + E16x** 通过（2893 条 × 5 遍差异 0），退出码 0，619.0 秒 |
| 清单 | 导出副本 `node tools/regress.ts --catalog` | 309 / 309 一致，退出码 0 |
| 文档链接 | `node compiler/tools/docs_audit.ts` | 失效链接 0（207 个文件） |
| 四大 `*-check` 子命令名 | 导出副本 `node src/jenny.ts grammar-check / diag-check / attr-check / builtin-check` | 4 条均退出码 0（提示词里写的命令名都存在） |
| `patch_census` / `impact_scan` / 新种子 `fuzz` 门禁 | — | **不适用**：本单不改 `compiler/`、`library/`、规范、检查器或 `jrt` |

实施日志所报数字逐项复现。

## 2. 改动审阅与修法性质（独立判定）

| # | 修复 | 规则唯一定义处 | 判定 |
| :--- | :--- | :--- | :--- |
| 1 | fuzz GC 审计缺陷进事实块、独立基线分流 | `gates.ts` `computeAcceptanceFacts` / `triageFuzzDefects(kinds)`；`fuzz_replay.ts` `judgeAudit` | **根本** |
| 2 | “R5b 未通过”误报 | `gates.ts` `factsVerdict` | **根本** |
| 3 | `claude` 子进程 Bash 超时变量 + 提示词显式超时 | `runner_local.ts` `withAgentShellTimeouts`；`prompts.ts` `COMMON_RULES` | **根本** |
| 4 | 合并步四条 `*-check` 完整命令 | `prompts.ts` `promptAcceptMergeConflict` | **根本** |
| 5 | `impact_scan`“预测外变化才停单” | `prompts.ts` `promptAccepting`、验收 SOP §2.3 第 3 条、协作规范 §4 第 8 条（三处同口径） | **根本** |
| 6 | 验收工作树外的决策单可见 | `state_machine.ts` `decidedNotesForAccept` | **根本** |
| 7 | 钩子克隆分支、交接单与工具口径 | 验收 SOP §3、协作规范 §4 第 9 条 | 规则补齐 |

- **`judgeAudit` 与 `fuzz.ts` `evaluate()` 逐行对照一致**：检查器结论 `accepted` / `rejected` 都装载，其他记跳过；逐函数 × `VARIANTS` 再逐测试；先查 `isGcAuditViolation` 再查 `isBad`。差别只在 `load` 抛异常时：`fuzz` 记跳过，重放记 `error`（失败关闭，更严，合理）。
- 不新增 `TEMP(`；不涉及台账条目（`D334` 只作复现种子，状态不变）。

**实施方“请验收线确认”的超时变量口径——已实测确认：** 本机 `claude` 2.1.334，`claude -p --model haiku --allowedTools Bash` 让它不传超时参数执行 `sleep 10; echo FINISHED_OK`：
- 子进程环境设 `BASH_DEFAULT_TIMEOUT_MS=4000` → 工具返回 `Exit code 143 / Command timed out after 4s`；
- 不设 → 返回 `FINISHED_OK`。

说明这个环境变量在本机 CLI 上生效，编排器设的 `1200000` 会把 Bash 单条命令的默认超时提到 20 分钟。`agy` 没有对应变量，只靠提示词约束（实施方已告知）。

## 3. 撤回变异（临时克隆里逐刀改、跑完即恢复）

实施方已做 6 刀（M1–M3、M5–M7）。验收线另选 6 刀：

| 刀 | 撤回内容 | 实施方测试 | 验收探针 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| Y1 | `gates` 不解析“审计缺陷 N。” | v1 用例组 14 审计 (a)(b)(c) 共 5 条**变红** | — | 锁住 |
| Y2 | 审计分流去掉条数核对 | v1 审计 (e2)**变红** | Q6b 变红 | 锁住 |
| Y3 | `judgeAudit` 先查 `isBad` 再查审计违例 | 全绿 | 全绿 | **等价变异**：`corpus.ts` `isBad` 本身排除 `isGcAuditViolation`，两者互斥，调换顺序不改变行为，不算漏测 |
| Y4 | `withAgentShellTimeouts` 覆盖已有值 | v1 超时 (g1)**变红** | Q4b、Q4c 变红 | 锁住 |
| Y5 | 合并步不写四条 `*-check` 完整命令 | v1.1 用例组 27 一条**变红** | — | 锁住 |
| Y6 | `applyDecision` 续跑说明不附决策单路径 | 全绿 | 全绿 | 未锁住，判**非关键**，见“需留意事项”第 3 条 |

## 4. 留出探针（环境与边界盲测）

探针源码：[`2026-12-03_orch_wave2_friction_probes/probe_c.ts`](../design/archive/v0.2-acceptance-probes/2026-12-03_orch_wave2_friction_probes/probe_c.ts)（复制到 `tools/tests/` 下运行；Q5b / Q6 需环境变量指向真实 fuzz 清单与导出树）。

| 编号 | 维度 | 内容 | 结果 |
| :--- | :--- | :--- | :--- |
| Q1a–f | 判定矩阵 | 仅审计（非基线）列异常项、不报“R5b 未通过”、无硬红线；审计全基线 + R5b 0 无异常项；审计基线但 R5b = 2 仍报 R5b；旧版 fuzz（无审计行）照旧报“未通过”；健全性未分流时仍是硬红线；有审计缺陷但缺分流结论失败关闭 | ✅ 6 / 6 |
| Q2 | 事实块 | fuzz 行带“GC 审计缺陷 1”，审计分流段与“不计入 soundness_defects”口径 | ✅ |
| Q3a–e | 决策单可见性 | 只在任务 worktree → 绝对路径 + 内联；在验收 worktree → 相对路径不内联；只在 `pending`、5000 字 → 截断到 4000 字；哪里都没有 → 旧文案；未拍板的不进提示 | ✅ 5 / 5 |
| Q4a–d | 超时变量 + 真实入口 | `agy` 原样返回；空串当未设；真实 `LocalRunner` + fake CLI 打印子进程环境：`claude` 拿到 `1200000` 且 `opts.env` 显式值不被覆盖，`agy` 没有 | ✅ 4 / 4 |
| Q5a–b | 真实 CLI 入口 | `fuzz_replay.ts --kinds bogus` 退出码 1；清单无 `auditDefects` 字段 + `--kinds audit`（真实树）→ ok、0 条 | ✅ 2 / 2 |
| Q6a–b | 真实数据端到端 | 本单分支树 + 种子 `538787000` 真实 fuzz 产出审计缺陷 1 条；`gates.triageFuzzDefects(kinds: "audit")` 走真实 `LocalRunner.runCommand` 在待验树与 merge-base 树两侧重放 → `all_baseline`，写出 `replay_audit_*.json`；条数与汇总不符 → 失败关闭 | ✅ 2 / 2 |
| — | 真实 CLI | `claude` 超时变量对照实测（§2） | ✅ |

合计 20 / 20 通过。

## 需留意事项（告知）

1. **超时变量已确认生效**（§2），只对 `claude` 有效；`agy` 靠提示词。
2. **`D334` 在当前 `develop` 上用原种子不再触发：** 同一种子 `538787000` 在试合树（当前 `develop`）上跑 fuzz，审计缺陷为 0；在本单分支自己的树（起点 `b6bd34cf`）上仍是 1。语料随 `develop` 前进，同一种子生成的变异序列变了，不代表 `D334` 已修复。台账状态不变，仍开放。
3. **`applyDecision` 附的是相对路径，且没有测试锁（Y6）：** 交接单第 6 项要求决策单不在验收工作树时给绝对路径。`applyDecision` 是纯状态函数，拿不到工作树信息，实现只给续跑说明附了相对路径 `decisionFile`。验收线看到的绝对路径与原文由 `decidedNotesForAccept` 提供，这部分已被锁住（实施方 M6 与 Q3），实施线续跑时决策单本来就在任务 worktree 里，所以不影响交接单目标。判非关键，不退回；建议下次动 `applyDecision` 时顺手补一条断言。
4. **与 `T-20261202-orch-rate-limit-wait` 的合并冲突：** 两单都改 `runner_local.ts` `runAgent` 与两个测试文件的导入行、`main` 列表。本单先合入，那一单合入时解冲突，两边改动都保留。
5. 审计缺陷不进硬红线（交接单第 5.4 项），非基线审计缺陷是否放行完全由验收线判断（实施方已告知）。

## 流程摩擦

1. 交接单“完成标准”第 2 条的真实入口建议用 `D334` 原种子，但同一种子的复现依赖起点树的语料；基准前进后就复现不了（见告知第 2 条）。工具类交接单引用“种子 + 期望缺陷”做真实入口时，应写明起点提交，或直接附 `defects.json` 清单。
