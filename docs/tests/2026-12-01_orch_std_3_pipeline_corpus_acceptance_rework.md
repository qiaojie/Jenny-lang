# `T-20261201-orch-std-3-pipeline-corpus`（`Orch-Std-3`）返工复核验收报告

- **验收角色与时间：** `agy-acceptance`，2026-12-01
- **待验分支与提交：** `T-20261201-orch-std-3-pipeline-corpus` @ `414d960c`（返工代码提交 `23a337e5`，基于第 1 轮退回提交 `53db200c`，分支起点 `0190fb50`）
- **关联文档：**
  - 交接单：[`T-20261201-orch-std-3-pipeline-corpus.md`](../handoff/T-20261201-orch-std-3-pipeline-corpus.md)
  - 任务日志：[`T-20261201-orch-std-3-pipeline-corpus.md`](../log/tasks/T-20261201-orch-std-3-pipeline-corpus.md)
  - 第 1 轮验收报告：[`2026-12-01_orch_std_3_pipeline_corpus_acceptance.md`](./2026-12-01_orch_std_3_pipeline_corpus_acceptance.md)
  - 单一设计真值源：[`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)
- **复核结论：** **已验收**（`R1`～`R3` 全部以根本解决关闭，15/15 留出探针与 10/10 撤回变异全部通过）

---

## 1. 返工增量核对与根因关闭审查（`53db200c..414d960c`）

返工增量仅触及 6 个文件（[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)、[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts)、[`tools/tests/orchestrator_std_factory_test.ts`](../../tools/tests/orchestrator_std_factory_test.ts) 及本单日志/交接单），`compiler/`、`library/`、`formal/`、`docs/design/specs/` 保持零改动，无任何临时补丁：

1. **`R1`（`DESIGNING` 门禁与 `IMPLEMENTING` 异常出口的工作树洁净度 / 新提交断言）—— 已根本解决关闭 ✅**：
   - [`gates.ts`](../../tools/orchestrator/gates.ts) `runStdBlueprintGate`：改用 `git status --porcelain=v1 -z --untracked-files=all --no-renames`，读文件前通过 `lstatSync(abs).isFile()` 防护杜绝目录 `EISDIR` 异常；任何未提交/未追踪业务改动（排除 `.orchestrator/` 与 `jenny.code-workspace`）均记入 `violations` 拒绝放行；同时扫描 `startTip..HEAD` 强制要求存在至少一笔非编排同步（非 `docs(orchestrator):`）的真实新提交，并与 `stageStartHead` 生命周期（超时续跑保留起点、阶段完成/验收返工 `clearStageStartHead` 重置起点）严格自洽；
   - [`state_machine.ts`](../../tools/orchestrator/state_machine.ts) `doStdDesigning`：显式校验 `r.verdict`，对 `PASS` / `PASS_WITH_NOTES` / `NEED_HUMAN` 之外的回执（如 `REWORK` / `MINOR_FIX`）立即失败关闭转 `BLOCKED_HUMAN`（`RUNTIME_ERROR`）；
   - [`state_machine.ts`](../../tools/orchestrator/state_machine.ts) `doStdImplementing`：调用 `runPackedModuleCodingLoop` 开启 `rollbackPrimaryOnFailure: true` 确保编译/揭盲失败不残留未追踪 `.jn`；`REPORTED_ISSUE` 分支在写出任务日志后立即调用 `commitPaths` 提交入分支再挂起，保证工作树洁净且 `plan.md` 链接有效。
2. **`R2`（`exportBatchCorpus` 全流向留出隔离、`FC-2` 失败关闭与 CLI 合入态对齐）—— 已根本解决关闭 ✅**：
   - [`std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts) `exportBatchCorpus`：为 `traj_self_heal.jsonl` 补齐 `!isHoldout` 与 `!blueprintStripFailed` 硬守卫，彻底阻断 `benchmarks/seed_10/**` 留出评测模块自愈轨迹进入训练语料；
   - `stripJennyTestPreserveLines(rawJni, jniRel)` 异常时按 `FC-2` 失败关闭（`blueprintDeclMd = ""` + `blueprintStripFailed = true`），绝不回退含隐藏测试断言的 `rawJni`；
   - 未显式注入 `opts.state` 时（如 CLI `export-corpus`）：无本地状态缓存时按固定时间戳调 `rebuildBatchState` 从 Git 与交接单只读重建；有状态缓存时在 `structuredClone` 副本上对合入一侧（`READY_TO_MERGE` / `resume === "READY_TO_MERGE"`）且 `isMergedIntoBase(..., true)` 的任务对账为 `MERGED`，既零副作用又逐字节幂等；
   - 同时吸收第 1 轮验收告知，将 `holdout_probe` DPO 负样本条件推广至全部静态与揭盲测试均通过但与终稿 `chosen_jn` 不同的 `primary` 草稿（含多轮中间返工稿）。
3. **`R3`（验收收单占位号同步映射 `friction_items[].ledger_id`）—— 已根本解决关闭 ✅**：
   - [`state_machine.ts`](../../tools/orchestrator/state_machine.ts) `doAccepting`：收单领号生成 `placeholderMap` 后，经 `applyPlaceholderMap` 同步替换 `r.friction_items` 中的 `ledger_id`（如 `AF_NEW_1` → `AF1`）再调用 `appendAcceptanceFrictions`，台账正式号与导出 `friction_events.jsonl` 100% 一致。

---

## 2. 隔离副本确定性门禁与全套单测实测（`414d960c`）

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `tools/` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 `0`（0 错误） |
| `Orch-Std-3` 全链路跨平台单测 | `node tools/tests/orchestrator_std_factory_test.ts` | 退出码 `0`（**`13/13` 通过**，含新增 `8.1`～`8.5`） |
| 前序 `Orch-Std-1/2a/2b` 与基础单测 | `orch_std_1_schema_test.ts` / `context_packer_test.ts` / `orch_std_2b_loop_test.ts` / `tickets_parse_test.ts` / `ledger_seq_test.ts` | 退出码 `0`（`47/47`、`64/64`、`77/77`、`17/17`、`14/14`） |
| 语料目录清单守卫 | `node compiler/tools/regress.ts --catalog` | 退出码 `0`（`309/309` 一致） |
| 真实 CLI 入口校验 | `node tools/orchestrator.ts validate B-20261201-s2-6-2a-lower-layer` & `status` | 退出码 `0` |
| 提交前 9 项门禁（含四大真值源 `*-check`） | `node tools/preflight.ts --task T-20261201-orch-std-3-pipeline-corpus --base 0190fb50 --skip-impact --skip-census` | 退出码 `0`（总耗时 40.5s） |
| Markdown 相对链接扫描 | 扫描全部改动/新增 `.md` 相对路径与 `file:` 协议 | `0` 失效链接、`0` 本机 `file:` URI |

---

## 3. 五维留出对抗探针复测与追测（15/15 全过）

除重跑第 1 轮全部 12 项留出探针（`H01`～`H10`）外，针对本次返工新逻辑追加 3 项绕过追测探针（`H11`～`H13`），**15/15 全部通过**：

- **`H01`～`H10`（第 1 轮探针全集复测）**：`H02a`（已追踪子目录漏 `git commit` 写 `.jni` 被拦截）、`H02b`（`BLUEPRINT_REVIEW` 打回后 0 新提交空转被拦截至 `BLOCKED_HUMAN`）、`H05a`（`REPORT_ISSUE` 任务日志随分支提交、工作树零脏文件）、`H05b`（`FAILED_COMPILE` → `retry` `REPORT_ISSUE` → `decide A` 回 `DESIGNING` 修订至 `MERGED` 全链路无残留、无 `EISDIR`）、`H06`（`seed_10` 留出集自愈轨迹 `counts.traj === 0`）、`H07`（未闭合 `jenny_test` 围栏 `FC-2` 失败关闭零泄漏）、`H08`（手动合入与缺缓存下 CLI `export-corpus` 准确导出 1 条 SFT）、`H09`（`friction_events.jsonl` 的 `ledger_id` 同步更新为 `AF1`）及 `H01`/`H03`/`H04`/`H10` 均 **100% 通过**；
- **`H11`（`DESIGNING` 合法提交但返回非法 `verdict: "MINOR_FIX"`）**：即使工作树已有合法新提交，`doStdDesigning` 仍优先按非法 `verdict` 失败关闭进 `BLOCKED_HUMAN` ✅；
- **`H12`（`DESIGNING` 返工伪造 `docs(orchestrator):` 提交绕过新提交校验）**：`runStdBlueprintGate` `hasNewDesignCommit` 过滤编排同步前缀，精准拒绝空转 ✅；
- **`H13`（手动合入 `develop` + 删除本地与远端 `orch/<task>` 分支 + 清空 `.orchestrator/state/` 冷启动 CLI `export-corpus`）**：`rebuildBatchState` + `isMergedIntoBase` 准确从 `develop` 历史恢复 `MERGED` 并幂等导出 `1` 条 SFT 样本 ✅。

---

## 4. 撤回变异验证（10/10 杀伤）

在隔离临时副本中对首轮 6 处核心防线（`M1`～`M6`）与返工新增 4 处防线（`M7`～`M10`）逐刀撤回并实跑 `orchestrator_std_factory_test.ts`，10 刀全部精准变红（`RESTORED_CLEAN=YES`，随后先 `unlinkSync` 解绑 Junction 再清理临时目录，核验主仓 `tsc` 完好）：

| 编号 | 撤回目标 | 结果 | 捕获用例 |
| :---: | :--- | :---: | :--- |
| `M1` | `std_telemetry.ts` 未达 `MERGED` 防污染过滤 | **KILLED**（exit 1） | `6.1` |
| `M2` | `std_telemetry.ts` `benchmarks/seed_10` 留出集隔离 | **KILLED**（exit 1） | `6.1`、`8.3` |
| `M3` | `gates.ts` `runStdBlueprintGate` `FC-1` 非空双区校验 | **KILLED**（exit 1） | `2.2` |
| `M4` | `preflight.ts` `hookPreCommit` `DESIGNING` 写范围拦截 | **KILLED**（exit 1） | `2.1` |
| `M5` | `gates.ts` `runStdPreflightGate` `FC-5` 范围守卫 | **KILLED**（exit 1） | `5.1` |
| `M6` | `state_machine.ts` `doAccepting` `rework_target` 路由分流 | **KILLED**（exit 1） | `4.1` |
| `M7` | `gates.ts` `R1` `hasNewDesignCommit` 真实新提交校验 | **KILLED**（exit 1） | `8.1` |
| `M8` | `std_telemetry.ts` `R2` `traj_self_heal.jsonl` `!isHoldout` 守卫 | **KILLED**（exit 1） | `8.3` |
| `M9` | `std_telemetry.ts` `R2` `FC-2` 脱敏异常失败关闭（改回 `rawJni`） | **KILLED**（exit 1） | `8.3` |
| `M10` | `state_machine.ts` `R3` `friction_items[].ledger_id` 占位号同步映射 | **KILLED**（exit 1） | `8.5` |

---

## 需留意事项（告知）

1. **合入 `develop` 时的变基提示**：本分支从旧 `0190fb50` 拉出后，本地 `develop` 期间曾基于远端做过一次历史变基（原 `0190fb50` 在现 `develop` 上对应 `355adc6e`）。合入前先在分支上执行一次 `git rebase --onto develop 0190fb50 T-20261201-orch-std-3-pipeline-corpus`，再回 `develop` 执行 `git merge --no-ff T-20261201-orch-std-3-pipeline-corpus`，即可零冲突平顺合入（同时遵守本单约束，确认合入瞬间无正在活跃运行的后台编排批次）。
2. **Linux 环境既有 POSIX 单测复核**：本轮在 Windows 原生环境完成全部 6 套跨平台单测（共 `232` 条断言全绿）；依赖 `/bin/sh` 与 POSIX `tar` 的既有旧单测（`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`）可在 Linux 机器日常跑批前顺手复核。

## 流程摩擦

- 无。
