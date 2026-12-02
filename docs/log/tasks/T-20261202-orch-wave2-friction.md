# T-20261202-orch-wave2-friction —— Wave 2 出口流程摩擦收口（提示词、SOP 与 fuzz 审计缺陷分流）

- **执行方：** `claude-code`（手动单，不走编排）
- **交接单：** [`T-20261202-orch-wave2-friction`](../../handoff/T-20261202-orch-wave2-friction.md)
- **分支 / 工作位置：** `T-20261202-orch-wave2-friction`，worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261202-orch-wave2-friction`，起点 `develop` @ `b6bd34cf`
- **实现提交：** `f68a7e5b`

## 计划

1. 先写红测：`orchestrator_v1_test` 新用例组 14（审计缺陷事实、分流、`fuzz_replay` 审计条、超时环境变量），`orchestrator_v1_1_test` 新用例组 27（提示词口径、决策单路径）。
2. 实现：
   - `prompts.ts`：`COMMON_RULES` 要求显式传超时；合并步写出四条 `*-check` 命令；验收提示词加 `impact_scan` 基准新带入文件的口径、报告名以提示词为准；
   - `runner_local.ts`：`claude` CLI 子进程补 `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS`；
   - `gates.ts` / `fuzz_replay.ts`：解析审计缺陷，单独分流，改 `factsVerdict` / `renderFacts`；
   - `state_machine.ts`：fuzz 实测摘要带审计缺陷；决策单不在验收工作树时给绝对路径。
3. SOP：验收 SOP §2.3 第 3、4 条与 §3 钩子克隆；协作规范 §4 起草自查清单第 8、9 条；编排设计正文与修改日志。
4. 自检：`tsc`、三套 tools 单测、真实入口 `fuzz_replay`、`preflight`、`docs_audit`、导出副本 `regress` / `--catalog`。

## 实测（提交态 `f68a7e5b`）

| 项 | 结果 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| `orchestrator_v1_test` | 289 / 289 通过（新增用例组 14 共 18 条） |
| `orchestrator_v1_1_test` | 217 / 217 通过（新增用例组 27 共 6 条） |
| `preflight_hooks_tickets_test` | 168 / 168 通过 |
| 导出副本 `regress` | 45 / 45 通过（183.6 秒），退出码 0 |
| 导出副本 `regress --catalog` | 309 / 309 一致，退出码 0 |
| `docs_audit` | 失效链接 0（206 个文件） |
| `preflight --task … --base develop` | 退出码 0（详见文末） |

**实现前红格**（`develop` @ `b6bd34cf` 导出副本 + 新测试文件；为了能加载测试，给旧代码补了只导出、不实现的桩：`withAgentShellTimeouts` 原样返回，`decidedNotesForAccept` 沿用旧逻辑）：`v1` 红 15 条（审计 a×3、b、c、d1、d2、e1、e2、f1、f2、f4、f5，超时 g1、g2），`v1_1` 红 6 条（用例组 27 全红）。旧代码上仍然通过的 3 条（d3、d4、f3）是防回归断言：健全性硬红线、R5b 不漏、不给 `--kinds` 时保持旧口径。

**撤回变异**（在工作区副本上逐刀改回，6 刀全部精准变红）：

| 刀 | 改动 | 变红断言 |
| :--- | :--- | :--- |
| M1 | 去掉 R5b 误报条件里的 `audit === 0` | 审计 a、d1、d2 |
| M2 | 审计重放只装载检查器接受的程序 | 审计 f1 |
| M3 | 审计分流不传 `kinds: "audit"` | 审计 a×3、b、c |
| M5 | 审计异常项同时推进 `hardBlockers` | 审计 b、c、d1 |
| M6 | 决策单不再回落到任务 worktree / `pending` | v1_1 组 24 一条、组 27 两条 |
| M7 | `runAgent` 不调用 `withAgentShellTimeouts` | 超时 g2 |

**真实入口**（交接单完成标准第 2 条）：`D334` 仍开放，用它的原始种子做真实复现。
- `cd compiler && node tools/fuzz.ts --n 3000 --seed 538787000 --show 0 --out <目录>`：健全性缺陷 0 / 0、R5b 0、审计缺陷 1；`defects.json` 里 `defects` 0 条，`auditDefects` 1 条（`E0345/E0345-P105.jn`，`GC_AUDIT_DANGLING_ROOT [STALE_COMPOSITE_NOT_CLEARED]`）。
- `node tools/orchestrator/fuzz_replay.ts --tree <本 worktree> --manifest <defects.json> --kinds audit --json …`：结果为“复现 audit_defect_1（audit）：rejected/audit”。检查器拒绝的程序也被装载并复现，与 fuzz 判定口径一致。
- 同命令加 `--gc-audit off`：结果为“未复现（rejected/bad）”，说明审计模式确实传到了 `load`。

**合入前批次状态**（2026-12-02 13:41）：`B-20261202-std-prep-frontend` 已停止，`T-20261202-std-prep-frontend` 处于 `BLOCKED_HUMAN`（验收线写入越界，已记录决策 A、保持暂停），没有在跑的批次。编排器后台进程启动时才加载 `tools/`，合入后下次启动生效。

## 改动

- `tools/orchestrator/prompts.ts`：
  - `COMMON_RULES` 加“长命令显式传超时、被转后台不重跑”；
  - 合并步第 3 步写出四条 `*-check` 完整命令；
  - `promptAccepting` 加 `impact_scan` 基准新带入文件补记预测的口径；
  - 两处验收提示词写明报告文件名以提示词为准。
- `tools/orchestrator/runner_local.ts`：新增 `AGENT_SHELL_TIMEOUTS` 与 `withAgentShellTimeouts`（只对 `claude` 生效，已有值不覆盖）；`runAgent` 调用它。
- `tools/orchestrator/gates.ts`：
  - `AcceptanceFacts.fuzz` 加 `auditDefects`、`auditTriage`（交接单写的是 `types.ts`，实际类型定义在 `gates.ts`）；
  - 解析“审计缺陷 N。”，有审计缺陷时缺陷详情块也会抽取；
  - `triageFuzzDefects` 新增参数 `kinds`（`soundness` / `audit`），审计条数单独核对，重放命令带 `--kinds audit`，结果写进 `replay_audit_*.json`；
  - `factsVerdict`：审计缺陷没有全部确认为基线既有时列异常项，不进硬红线；“R5b 未通过”只在审计缺陷也为 0 时才报；R5b 条件扩到“健全性缺陷或审计缺陷 > 0”；
  - `renderTriage` / `renderFacts`：加审计分流段和处理口径。
- `tools/orchestrator/fuzz_replay.ts`：
  - 新增 `--kinds soundness|audit`、`--gc-audit`；
  - `judgeAudit` 照抄 `evaluate()` 的审计口径；
  - `readManifest` 按种类读取；
  - 旧树缺 `isGcAuditViolation` 导出时，只把审计条判 error。
- `tools/orchestrator/state_machine.ts`：
  - `decidedNotesForAccept` 改为导出，入参改为 `{accDir, taskWt, pendingDir}`，两个调用点改到验收 worktree 准备好之后；
  - 决策单不在验收 worktree 时给绝对路径并内联原文（最多 4000 字）；
  - `applyDecision` 的续跑说明带上决策单路径；
  - fuzz 实测摘要带审计缺陷和分流计数。
- `tools/tests/orchestrator_v1_test.ts`：用例组 14，重放桩记录命令原文（`replayCmds`）。
- `tools/tests/orchestrator_v1_1_test.ts`：用例组 27。
- `docs/rules/acceptance_sop.md`：§2.3 第 3 条（预测外变化才拦截、基准新带入文件补记预测）、第 4 条（审计缺陷口径）、§3（钩子克隆从非 `-acc` 分支建）。
- `docs/rules/agent_collaboration.md`：§4 起草自查清单由 7 项改为 9 项（第 8 条 `impact_scan` 停单写法，第 9 条报告名与工具口径）。
- `docs/design/tools/agent_orchestrator_design.md`：文件表中 `fuzz_replay` / `runner_local` 两行、`ACCEPTING` 正文、修改日志各补一处。

## 修法性质

根本 7 / 补丁 0 / 临时措施 0。不新增 `TEMP(`。**无需更新台账**：交接单与本日志提到的 `D334` 只用作真实入口的复现种子，本单不修它、不改它的状态。

1. 审计缺陷进事实块并独立分流：根本。补上事实来源，审计缺陷与健全性缺陷分开判定。
2. R5b 误报：根本。判定条件把审计缺陷算进去。
3. `claude` 子进程超时变量加提示词显式超时：根本。从环境层改掉 120 秒默认值；`agy` 只能靠提示词约束，写进需留意事项。
4. 合并步 `*-check` 命令：根本。
5. `impact_scan` 预测口径：根本。规则在提示词、验收 SOP、协作规范三处统一。
6. 决策单可见性：根本。可见性改按验收线实际工作目录判断，不在时内联原文。
7. 钩子克隆分支、交接单与工具口径：规则补齐。

## 需留意事项（告知）

1. **超时变量的作用范围**：只对 `claude` CLI 生效。`BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS` 是 Claude Code 的环境变量；单测只验证了子进程环境里有这两个变量，没有验证本机 CLI 版本确实按它们改了 Bash 默认超时（要起真实 `claude` 会话才能测）。`agy` 没有对应变量，只靠提示词约束。请验收线确认这个口径。
2. **审计缺陷不进硬红线**：按交接单第 5.4 项执行。非基线的审计缺陷只是异常项，验收线给 `PASS` 不会被收单硬底线拦下，是否放行完全由验收线判断。
3. **决策单内联原文**：交接单写的是“给出绝对路径”，实现上另外内联了原文（最多 4000 字）。验收线在验收 worktree 里可能没有权限读外部路径，所以选内联。
4. **`decidedNotesForAccept` 调用点改到验收 worktree 准备好之后**：原来在之前计算，判断的是任务 worktree。这个时序改动由组 24 原有断言与 M6 共同锁住；“续跑沿用旧验收 worktree”的完整链路没有单独的端到端用例。
5. `D334` 仍开放：本单只用它做真实入口演示，不改它的状态。

## 流程摩擦

1. **Bash 120 秒超时**：本会话在 REPL 里跑命令，没有碰到这个问题，但它正是本单要解决的事。
2. **交接单与代码不符**：交接单写“`types.ts` 加字段”，实际类型在 `gates.ts`。这是起草时没核对类型定义位置，本单交接单由我自己起草，属于自查清单第 9 条要防的同一类问题。

## preflight

- `node tools/preflight.ts --task T-20261202-orch-wave2-friction --base develop`：首次退出码 1。第 2 项说交接单点名了 `D334`，但日志没写“无需更新台账”；补上这句后复跑，退出码 0（1–5 PASS，6–9 SKIP：改动未触及 `compiler/`、`library/`、规范与 `formal/`）。
- 唯一一条 WARN 来自另一个批次 `B-20261202-std-prep-frontend` 的 `plan.md` 状态列，与本单无关，没有改。
