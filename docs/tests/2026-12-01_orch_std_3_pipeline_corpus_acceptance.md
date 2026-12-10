# `T-20261201-orch-std-3-pipeline-corpus`（`Orch-Std-3`）独立验收报告（第 1 轮）

- **验收角色与时间：** `agy-acceptance`，2026-12-01
- **待验分支与提交：** `T-20261201-orch-std-3-pipeline-corpus` @ `6ff3bff4`（实现提交 `d1f603d4`，基准 `develop` @ `0190fb50`）
- **关联文档：**
  - 交接单：[`T-20261201-orch-std-3-pipeline-corpus.md`](../handoff/T-20261201-orch-std-3-pipeline-corpus.md)
  - 任务日志：[`T-20261201-orch-std-3-pipeline-corpus.md`](../log/tasks/T-20261201-orch-std-3-pipeline-corpus.md)
  - 上位规划与设计真值源：[`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md)、[`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)
- **验收结论：** **退回返工**（局部根因修复 `R1`～`R3`，无需结构重设计，不阻塞并行编译器任务）

---

## 1. 隔离副本确定性门禁与基线复核

在系统临时隔离克隆副本上核对 `develop..6ff3bff4` 改动边界（共 13 个文件，仅触及 `tools/`、`docs/design/tools/agent_orchestrator_design.md` 与本单日志/交接单；`compiler/`、`library/`、`formal/`、`docs/design/specs/` 均为 0 改动），实跑门禁结果与实施方日志完全一致：

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `tools/` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 `0`（0 错误） |
| `Orch-Std-3` 全链路跨平台单测 | `node tools/tests/orchestrator_std_factory_test.ts` | 退出码 `0`（`8/8` 通过） |
| 前序 `Orch-Std-1/2a/2b` 与基础工具单测 | `orch_std_1_schema_test.ts` / `context_packer_test.ts` / `orch_std_2b_loop_test.ts` / `tickets_parse_test.ts` / `ledger_seq_test.ts` | 退出码 `0`（`47/47`、`64/64`、`77/77`、`17/17`、`14/14`） |
| 语料目录清单守卫 | `node compiler/tools/regress.ts --catalog` | 退出码 `0`（309/309 一致） |
| 真实 CLI 入口校验 | `node tools/orchestrator.ts validate B-20261201-s2-6-2a-lower-layer` & `status` | 退出码 `0` |
| 提交前 9 项门禁（含四大真值源 `*-check`） | `node tools/preflight.ts --task T-20261201-orch-std-3-pipeline-corpus --base develop --skip-impact --skip-census` | 退出码 `0`（总耗时 35.4s） |
| Markdown 相对链接扫描 | 扫描全部改动 `.md` 相对路径与 `file:` 协议 | `0` 失效链接、`0` 本机 `file:` URI |

---

## 2. 五维留出对抗探针盲测（12 项）

围绕 ① `DESIGNING` 钩子与出口门禁、② `FC-5` 跨批次/越界范围守卫、③ 状态机异常恢复与工作树洁净度、④ `export-corpus` 防污染/脱敏/状态对齐、⑤ 验收台账占位号协同与 `compiler` 回归锁 5 个维度设计运行 12 组独立留出探针（临时夹具执行后已完整销毁）：

| 探针编号 | 维度与对抗场景 | 实测结果 | 说明 |
| :--- | :--- | :---: | :--- |
| `H01` | `DESIGNING` 真实 `git commit` `pre-commit` 对抗矩阵（改兄弟模块 `.jni`、删 `Tapestry.toml` 拒绝；改 `Tapestry.toml` + 子目录 `CHECKLIST.md` + 本单日志 + 目标 `.jni` 放行） | ✅ 通过 | 单一写规则真值源准确生效 |
| `H02a` | `DESIGNING` 在已追踪子目录内写 `.jni` 到磁盘但**漏执行 `git commit`** 即返回 `PASS` | ❌ 击穿 | `runStdBlueprintGate` 未校验工作树洁净度与新提交，放行进入 `IMPLEMENTING`，导致 `.jni` 全程未入库（归 `R1`） |
| `H02b` | `BLUEPRINT_REVIEW` 选 B 打回 `DESIGNING` 返工轮，Agent **0 新提交**返回 `PASS` | ❌ 击穿 | `doStdDesigning` 未校验相对 `startTip` 新提交与 `verdict`，扫上轮旧 `.jni` 判通过直回 `BLUEPRINT_REVIEW`（归 `R1`） |
| `H03` | `FC-5` 范围守卫对抗路径（跨批次 `B-other/`、`docs/ledger/README.md`、兄弟 `std` 模块、`formal/`、`specs/`、`..` 路径穿越） | ✅ 通过 | 6 类越界路径全部精准拦截 |
| `H04` | `PREFLIGHT` `std_test_cmd` 首轮退出码 `1` → 自动退回 `IMPLEMENTING`（`-pfretry1` + 错误摘要注入）→ 转绿 `MERGED` | ✅ 通过 | 可插拔测试钩子与自动重试闭环正常 |
| `H05a` | `IMPLEMENTING` 返回 `REPORT_ISSUE` 挂起 `BLOCKED_HUMAN` 后的工作树洁净度与 `plan.md` 链接完整性 | ❌ 击穿 | `appendOrCreateStdTaskLog` 写出 `docs/log/tasks/<taskId>.md` 后未提交，工作树残留 `?? docs/log/` 且提交态 `plan.md` 链接悬空（归 `R1`） |
| `H05b` | 首轮 `FAILED_COMPILE` → `retry` 触发 `REPORT_ISSUE` → `decide` 选 A 退回 `DESIGNING` 修订蓝图再恢复至 `MERGED` | ❌ 击穿 | 未追踪目录 `?? docs/log/` 触发 `runStdBlueprintGate` `readFileSync` `EISDIR` 内部异常崩溃，且失败未回滚未追踪 `.jn`（归 `R1`） |
| `H06` | `benchmarks/seed_10/s01` 留出集模块发生编译自愈收敛后调用 `exportBatchCorpus` | ❌ 击穿 | SFT 与 DPO 为 `0`，但 **`traj_self_heal.jsonl` 泄漏 `1` 条留出集完整轨迹**（归 `R2`） |
| `H07` | 仓库 `.jni` 含未闭合 `jenny_test` 围栏时调用 `exportBatchCorpus`（`FC-2` 失败关闭测试） | ❌ 击穿 | `stripJennyTestPreserveLines` 抛错后 `catch` 回退 `blueprintDeclMd = rawJni`，将隐藏测试原文泄漏进 `sft_blueprint_impl.jsonl`（归 `R2`） |
| `H08` | `auto_merge_develop: false` 手动 `git merge` 合入 `develop` 后直接运行 CLI `export-corpus`（含冷状态重建） | ❌ 击穿 | 未同步核对 Git 合入态/冷重建，已合入任务导出 `0` 条 SFT 样本（归 `R2`） |
| `H09` | `ACCEPTING` 使用占位号 `AF_NEW_1` 登记 `ai_friction.md` 并在 `friction_items[].ledger_id` 填 `AF_NEW_1` | ❌ 击穿 | `ai_friction.md` 已替换为正式号 `AF1`，但 `friction_events.jsonl` 仍保留占位符 `"AF_NEW_1"`（归 `R3`） |
| `H10` | 缺省 `compiler` 工作流（`step0_required: false` -> `IMPLEMENTING`）无污染回归 | ✅ 通过 | `compiler` 工作流零行为变化 |

---

## 3. 撤回变异验证（6/6 杀伤）

在隔离临时副本中逐一撤回 6 处核心防线并实跑 `node tools/tests/orchestrator_std_factory_test.ts`（每刀验证后立即字节还原，清理临时副本前解绑 Junction 校验主仓 `tsc` 完好）：

- **`M1`（撤回 `exportBatchCorpus` `isMerged` 防污染过滤）**：退出码 `1`（用例 `6.1` 精准变红）✅
- **`M2`（撤回 `exportBatchCorpus` `isHoldout` 留出集过滤）**：退出码 `1`（用例 `6.1` 精准变红）✅
- **`M3`（撤回 `runStdBlueprintGate` `FC-1` `validateBlueprintFile`）**：退出码 `1`（用例 `2.2` 精准变红）✅
- **`M4`（撤回 `hookPreCommit` `stdDesignStagedViolations` 钩子拦截）**：退出码 `1`（用例 `2.1` 精准变红）✅
- **`M5`（撤回 `runStdPreflightGate` `FC-5` `checkStdFactoryTaskScope`）**：退出码 `1`（用例 `5.1` 精准变红）✅
- **`M6`（撤回 `doAccepting` `rework_target` 路由分流）**：退出码 `1`（用例 `4.1` 精准变红）✅

---

## 4. 返工清单（按根因归并）

### `R1`：`DESIGNING` 门禁与 `IMPLEMENTING` 异常出口的工作树洁净度 / 新提交断言闭环
- **触点**：[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts) `runStdBlueprintGate`、[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts) `doStdDesigning` 与 `doStdImplementing`。
- **问题根因**：
  1. `runStdBlueprintGate` 对 `git status --porcelain=v1 -z` 未加 `--untracked-files=all --no-renames`：一方面遇到未追踪目录（如 `?? docs/log/`）直接调 `readFileSync(abs, "utf8")` 抛出 `EISDIR` 导致状态机报内部异常崩溃；另一方面只对未提交文件跑了 `checkStdDesignChange` 而未要求工作树洁净，导致在已追踪目录内漏 `git commit` 的 `<targetModule>.jni` 直接通过蓝图门禁并在后续全链路漏提交入库；
  2. `doStdDesigning` 未校验 `r.verdict === "PASS" || r.verdict === "PASS_WITH_NOTES"`，也未像 `doStep0Impl` / `doImplementing` 那样要求相对 `startTip` 必须存在非编排同步提交的真实新提交（返工轮设计 Agent 0 提交即可凭旧 `.jni` 空转过关）；
  3. `doStdImplementing` 调用 `runPackedModuleCodingLoop` 未设 `rollbackPrimaryOnFailure: true`（编译/揭盲失败后在磁盘残留未追踪 `.jn`，若后续转回 `DESIGNING` 会污染蓝图门禁），且 `REPORTED_ISSUE` 写入 `docs/log/tasks/<taskId>.md` 后未提交入分支，留下脏工作树与 `plan.md` 悬空链接。
- **修复要求**：
  1. `runStdBlueprintGate` 改用 `git status --porcelain=v1 -z --untracked-files=all --no-renames`，读文件前检查 `isFile()` 防 `EISDIR`，并将任何未提交/未追踪业务文件（排除 `.orchestrator/` 与 `jenny.code-workspace`）及 `startTip..HEAD` 无真实设计提交判为门禁未通过；
  2. `doStdDesigning` 显式校验 `r.verdict` 只接受 `PASS` / `PASS_WITH_NOTES`（`NEED_HUMAN` 走决策门，其余非法 `verdict` 失败关闭）；
  3. `doStdImplementing` 开启 `rollbackPrimaryOnFailure: true`，并在 `REPORTED_ISSUE` 分支提交 `appendOrCreateStdTaskLog` 生成的任务日志后再挂起；补齐对应回归单测。

### `R2`：`exportBatchCorpus` 全流向留出隔离、`FC-2` 脱敏失败关闭与 CLI 合入态自动对齐
- **触点**：[`tools/orchestrator/std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts) `exportBatchCorpus`、[`tools/orchestrator.ts`](../../tools/orchestrator.ts) `export-corpus`。
- **问题根因**：
  1. `exportBatchCorpus` 在生成 `traj_self_heal.jsonl`（Stage 2A SFT 流 B）时漏加 `!isHoldout` 守卫，致使 `benchmarks/seed_10/**` 留出评测模块的自愈轨迹被导出进训练语料；
  2. `stripJennyTestPreserveLines(rawJni, jniRel)` 抛错时 `catch` 分支写成了 `blueprintDeclMd = rawJni`（失败打开），将含 `jenny_test` 隐藏测试的原文写入语料文件；
  3. 未显式传入 `opts.state` 时（如 CLI `export-corpus`），仅读静态 `Store.load()`：当用户手动 `git merge` 了 `READY_TO_MERGE` 任务尚未跑 `status`、或本地缺少 `.orchestrator/state/<batchId>.json` 缓存时，无法从 Git 事实识别已合入的 `MERGED` 任务。
- **修复要求**：
  1. `traj_self_heal.jsonl` 生成逻辑补齐 `!isHoldout` 硬过滤；
  2. `stripJennyTestPreserveLines` 异常时必须失败关闭（不回退 `rawJni`，置空并跳过依赖脱敏蓝图的样本导出）；
  3. `exportBatchCorpus`（或 `orchestrator.ts export-corpus` 入口）在未显式注入 `opts.state` 时：若有本地状态缓存则对 `isAtMergeSide` 且 `isMergedIntoBase` 的任务对账为 `MERGED`（复用 `reconcileMergedTasks` 或等价只读判据），若状态缓存缺失则调用 `rebuildBatchState` 重建；补齐 `H06`～`H08` 回归断言。

### `R3`：验收收单占位号替换后同步更新回执 `friction_items[].ledger_id`
- **触点**：[`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts) `doAccepting`。
- **问题根因**：[`prompts.ts`](../../tools/orchestrator/prompts.ts) `promptStdAccepting` 指导验收线在退回占位模式时将 `AF_NEW_1` 同时写入 `docs/ledger/ai_friction.md` 与 `friction_items[].ledger_id`；`doAccepting` 收单领号将台账文件中的 `AF_NEW_1` 替换为正式号 `AF<N>` 后，未对 `r.friction_items` 中的 `ledger_id` 应用同一映射表，导致 `acceptance_frictions.jsonl` / `friction_events.jsonl` 残留 `AF_NEW_1`。
- **修复要求**：将收单分配得到的占位号映射表同步应用到 `r.friction_items` 的 `ledger_id` 字段后再调用 `appendAcceptanceFrictions`，并补一条单测锁死。

---

## 需留意事项（告知）

- 多轮验收返工场景（`reworkCount >= 2`）下，`std_telemetry.ts` 当前生成 `holdout_probe` DPO 负样本的过滤条件为 `!a.coder_label.includes("-rework")`，仅收录首轮 `primary` 被退回的草稿而跳过了中间轮（如同样被第 2 轮验收退回且不等于终稿 `chosenNorm` 的 `primary-rework1`）。返工修 `R2` 时可顺手放宽为排除最终采纳轮（或只要 `a.coder_role === "primary"`、该轮静态与揭盲均通过但 `rej.trim() !== chosenNorm` 即记为 `holdout_probe` 负样本）。

## 流程摩擦

- 无。
