# T-20261201-orch-std-3-pipeline-corpus：`Orch-Std-3` 编排器 `std_factory` 状态机合拢、轻量门禁钩子、幂等 `export-corpus` CLI 与设计文档同步

- **执行 Agent**：`agy-code`
- **任务交接单**：[`T-20261201-orch-std-3-pipeline-corpus.md`](../../handoff/T-20261201-orch-std-3-pipeline-corpus.md)
- **所属计划**：[`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（v3 定稿）§1.3、§2.2、§2.4、§2.5、§4.1～§4.2、§5 `FC-1`～`FC-6`
- **分支与起点**：`T-20261201-orch-std-3-pipeline-corpus`（基于 `develop @ 0190fb50`，独立 worktree）
- **实现提交**：`d1f603d4`
- **状态**：🔎 自检通过，待独立验收
- **台账说明**：无需更新台账（交接单仅引用前序已合入依赖 `D324`，本单不新增或变更任何台账条目）。

---

## 1. 交付范围与架构实现（均为根本解决，无临时补丁）

1. **`DESIGNING` 钩子与 `FC-5` 范围守卫**（[`accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts)、[`preflight.ts`](../../../tools/preflight.ts)）：
   - 在 `accept_rules.ts` 新增 `STD_DESIGN_CONTEXT_FILE = "jenny-std-design.json"` 与 `writeStdDesignContext` / `readStdDesignContext` / `removeStdDesignContext` / `stdDesignStagedViolations`（直接复用 `STD_DESIGN_WRITE_RULES` 与 `checkStdDesignChange`，单一真值源）；
   - 在 `preflight.ts` 的 `hookPreCommit` 接入 `stdDesignStagedViolations`，检测到 worktree gitdir 存在 `jenny-std-design.json` 时当场拦截暂存区越界（如偷写 `.jn` 或触及 `compiler/`）并打印 `renderStdDesignWriteRules`；
   - 新增 `checkStdFactoryTaskScope`（`FC-5` 失败关闭拦截 `compiler/**`、`formal/**`、`docs/design/specs/**` 与无关 `library/std/` 模块）。
2. **`std_factory` 轻量门禁与验收事实计算**（[`gates.ts`](../../../tools/orchestrator/gates.ts)）：
   - 保持现有 `compiler` 工作流门禁 100% 不变；
   - 新增 `runStdBlueprintGate`（`STD_DESIGN_WRITE_RULES` 核查 + `FC-1` `validateBlueprintFile` + `jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json`；返工回 `DESIGNING` 时对 `startTip` 既有 `.jn` 执行未修改校验并在 `jenny check` 期间 `try/finally` 字节暂隐还原，避免旧 `.jn` 与新 `.jni` 误报配对错）；
   - 新增 `runStdPreflightGate`（`preflight.ts --skip-impact --skip-census` + `FC-5` + 配对 `jenny check --gc-policy=forbid --ai-json` + 揭盲 `jenny run --strict-handles --json` + 可插拔 `std_test_cmd`，不跑全仓 `regress`）；
   - 新增 `computeStdAcceptanceFacts` / `stdFactsVerdict` / `renderStdAcceptanceFacts`（在对齐最新基准后的导出副本上跑上述门禁、`std_test_cmd`、`probes_script` 并聚合 `std_telemetry.ts` 指标与诊断转移摘要）。
3. **提示词与 `plan.md` 同步**（[`prompts.ts`](../../../tools/orchestrator/prompts.ts)、[`plan_sync.ts`](../../../tools/orchestrator/plan_sync.ts)）：
   - `prompts.ts` 新增 `promptStdDesigning`、`promptStdAccepting`（异构双向审查、五向摩擦归因 `friction_items` / `AF_NEW_1`、`rework_target: "DESIGNING" | "IMPLEMENTING"`），同步更新 `RECEIPT` 说明；
   - `plan_sync.ts` 修复 `formatTaskUsageTotals` 汇总 `["agy", "claude", "openai-chat"]` 三类执行器，并在 `plan.md` 附 3 与 `runs/<TaskID>.md` 展示 `std_factory` 的 `Static/Functional Pass@1` 与自愈简报及 `BLUEPRINT_REVIEW` 状态文案。
4. **`std_factory` 状态机合拢**（[`state_machine.ts`](../../../tools/orchestrator/state_machine.ts)、[`compiler_loop.ts`](../../../tools/orchestrator/compiler_loop.ts)）：
   - `OrchContext` 维护批次共享 `EndpointSerialQueue` 与 `BatchCostTracker(max_batch_cost_usd)`；
   - `PREPARE -> DESIGNING -> [BLUEPRINT_REVIEW] -> IMPLEMENTING(packed_loop) -> PREFLIGHT -> ACCEPTING -> MERGED`，`compiler` 工作流 100% 走原路径；
   - `doStdImplementing` 通过 `extractBatchAllowedApiHosts(ctx.spec)` 传批次白名单，返工轮自动附带 `-rework<N>` 后缀且默认仅跑主编码器（向 `compiler_loop.ts` 增量添加向后兼容的可选字段 `extraPromptNotes` 注入 `rework_items`），通过后执行 `FC-3` `.jni` 零差硬断言、自动补写任务日志与交接单汇总并以 `api-code`（或配置 ID）提交；
   - `doAccepting` 持久化回执 `friction_items` 至 `acceptance_frictions.jsonl` 并按 `rework_target` 路由返工；`MERGED` 自动合入与 `reconcileMergedTasks` 收口时顺带幂等触发 `exportBatchCorpus`（失败仅记告警，不破坏已合入状态）。
5. **幂等语料导出与 CLI 子命令**（[`std_telemetry.ts`](../../../tools/orchestrator/std_telemetry.ts)、[`orchestrator.ts`](../../../tools/orchestrator.ts)）：
   - 新增 `exportBatchCorpus`（原子写入 UTF-8 无 BOM 的 `sft_blueprint_impl.jsonl`、`traj_self_heal.jsonl`、`pref_dpo_pairs.jsonl`、`friction_events.jsonl`、`batch_ai_metrics.md`，全程 `redactDeep` 脱敏、无动态时间戳、重复执行逐字节幂等；严格锁定仅 `MERGED` 且非 `benchmarks/seed_10/**` 留出路径可进入 SFT 或 DPO `chosen_jn`）；
   - `orchestrator.ts` 新增 `export-corpus <batch-id> [--out <dir>]` 子命令并允许 `decide` 静态预检放行 `BLUEPRINT_REVIEW`。
6. **设计文档同步与跨平台 E2E 单测**（[`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)、[`orchestrator_std_factory_test.ts`](../../../tools/tests/orchestrator_std_factory_test.ts)）：
   - 在单一现行设计真值源 `agent_orchestrator_design.md` 增补 §2.2、§4.6、§5.3、§6.2 及顶部修改日志；
   - 新增零 `/bin/sh` / 零 `tar` 跨平台全链路集成测试 `orchestrator_std_factory_test.ts`。

---

## 2. G4 提交态实测记录（隔离临时导出副本 `d1f603d4`）

全部命令均在系统临时目录独立克隆 `d1f603d4` 并挂载 `compiler/node_modules` 后实跑：

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `tools` 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 `0`（0 错误） |
| 四大真值源检查 | `grammar-check` / `diag-check` / `attr-check` / `builtin-check` | 4/4 退出码 `0`（零漂移） |
| 新增 `std_factory` 跨平台单测 | `node tools/tests/orchestrator_std_factory_test.ts` | 退出码 `0`（8 通过，0 失败） |
| 既有单测回归（5 套） | `orch_std_1_schema_test.ts` / `context_packer_test.ts` / `orch_std_2b_loop_test.ts` / `tickets_parse_test.ts` / `ledger_seq_test.ts` | 全部退出码 `0`（`47/47`、`64/64`、`77/77`、`17/17`、`14/14`） |
| 真实 CLI `validate` | `node tools/orchestrator.ts validate B-20261201-s2-6-2a-lower-layer` | 退出码 `0`（`validate 通过`） |
| 真实 CLI `status` | `node tools/orchestrator.ts status` | 退出码 `0`（18 行） |
| 真实 CLI `export-corpus` | `orchestrator_std_factory_test.ts` 6.1 真实子进程跑 2 遍 `--out` | 退出码 `0`，5 文件齐全、逐字节一致、密钥脱敏、非法批次退出码 `1` |
| 真实 `git commit` 钩子 | `orchestrator_std_factory_test.ts` 2.1 `core.hooksPath` 实测 | `DESIGNING` 暂存 `.jn` 退出非 `0` 拒绝；移除上下文后提交 `.jn` 退出 `0` |
| Markdown 链接扫描 | 新增/修改 `.md` 相对链接与 `file:` 扫描 | `0` 失效链接、`0` 本机 `file:` 链接 |

### 撤回变异自检（隔离导出副本 `d1f603d4`，5/5 精准杀伤）

| 编号 | 变异目标与改动 | 实测结果 | 杀伤用例 |
| :---: | :--- | :---: | :--- |
| `M1` | `std_telemetry.ts` 撤回非 `MERGED` 防污染过滤（`isMerged = true`） | **KILLED**（exit 1） | `6.1` 防污染铁律断言 |
| `M2` | `gates.ts` 撤回 `DESIGNING` 的 `FC-1` 校验（`fc1Ok = true`） | **KILLED**（exit 1） | `2.2` `runStdBlueprintGate` 空壳蓝图拦截 |
| `M3` | `accept_rules.ts` 撤回 `stdDesignStagedViolations`（提前返回空数组） | **KILLED**（exit 1） | `2.1` 真实 `git commit` `pre-commit` 钩子拦截 |
| `M4` | `state_machine.ts` 撤回 `rework_target` 分流（硬编码 `"IMPLEMENTING"`） | **KILLED**（exit 1） | `4.1` `rework_target=DESIGNING` 路由断言 |
| `M5` | `accept_rules.ts` 撤回 `checkStdFactoryTaskScope` `FC-5` 拦截 | **KILLED**（exit 1） | `5.1` `PREFLIGHT` 篡改 `compiler/` 拦截 |

---

## 需留意事项（告知）

1. **`compiler_loop.ts` 增量可选字段**：为在不修改 `context_packer.ts` 的前提下将验收 `rework_items` / 预检失败摘要透传给返工轮主编码器，在 `RunPackedCodingLoopOptions` 新增了一个完全向后兼容的可选字段 `extraPromptNotes?: readonly string[]`，`Orch-Std-2b` 既有 77 条断言 100% 原样通过。
2. **返工回 `DESIGNING` 时对上轮 `.jn` 的处理**：`ACCEPTING -> DESIGNING` 返工轮进入时，分支 `startTip` 已存在上轮编码产出的 `<targetModule>.jn`。`runStdBlueprintGate` 改为仅在 `startTip` 不存在 `.jn` 时禁止磁盘存在 `.jn`，而在返工轮校验 `.jn` 相对 `startTip` 未被改动且在跑 `jenny check <targetModule>.jni` 期间通过 `try/finally` 字节级暂隐还原旧 `.jn`，避免修改蓝图签名后被旧 `.jn` 误报配对错。
3. **本机环境说明**：本轮实测在 Windows 原生环境运行，6 套跨平台单测（含新增 `orchestrator_std_factory_test.ts`）均原生全绿；依赖 POSIX `bash` / `tar` 的既有旧单测（`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`）请独立验收在 Linux 环境下补充复测。

## 流程摩擦

- Windows PowerShell 下若对目录连接点（Junction）误用 `Remove-Item -Recurse` 会沿连接点穿透清空源目录 `compiler/node_modules`（已第一时间 `npm ci` 恢复，且后续清理脚本统一改用 Node `unlinkSync` 先解链再删临时目录，零残留）。

---

## 3. 返工第 1 轮（关闭验收项 `R1`～`R3` 与多轮 `holdout_probe` DPO 增强）

- **返工修复提交**：`23a337e5`（全部为根本解决，无临时补丁）
- **依据验收报告**：[`2026-12-01_orch_std_3_pipeline_corpus_acceptance.md`](../../tests/2026-12-01_orch_std_3_pipeline_corpus_acceptance.md) §4 `R1`～`R3` 及「需留意事项」

### 3.1 逐项根因修复清单

1. **`R1`（`DESIGNING` 门禁与 `IMPLEMENTING` 异常出口工作树洁净度 / 新提交断言）**：
   - `gates.ts` `runStdBlueprintGate`：改用 `git status --porcelain=v1 -z --untracked-files=all --no-renames`，读取前检查 `lstatSync(abs).isFile()` 杜绝目录 `EISDIR`；将所有未提交/未追踪业务文件判为门禁未通过；并扫描 `startTip..HEAD` 强制要求存在至少一笔非编排同步（非 `docs(orchestrator):`）的真实设计提交；
   - `state_machine.ts` `doStdDesigning`：显式校验 `r.verdict`，除 `PASS` / `PASS_WITH_NOTES` / `NEED_HUMAN` 外全部失败关闭进 `BLOCKED_HUMAN`（`RUNTIME_ERROR`）；
   - `state_machine.ts` `doStdImplementing`：调用 `runPackedModuleCodingLoop` 开启 `rollbackPrimaryOnFailure: true` 清理失败残留 `.jn`，并在 `REPORTED_ISSUE` 分支写完任务日志后立即 `commitPaths` 提交入分支再挂起，保证工作树洁净与 `plan.md` 链接有效。
2. **`R2`（`exportBatchCorpus` 留出隔离、`FC-2` 失败关闭、CLI 合入态对齐与多轮 `holdout_probe` DPO）**：
   - `std_telemetry.ts` `exportBatchCorpus`：为 `traj_self_heal.jsonl` 补齐 `!isHoldout` 硬过滤，阻断 `benchmarks/seed_10/**` 自愈轨迹泄漏；
   - `stripJennyTestPreserveLines` 异常时 `FC-2` 失败关闭（`blueprintDeclMd = ""` + `blueprintStripFailed = true`），绝不回退含 `jenny_test` 原文的 `rawJni` 且跳过该任务 SFT / Traj / DPO 导出；
   - 未显式注入 `opts.state` 时：缺本地缓存则以 `effBase = resolveBaseRef(root, base_branch, true)` 调 `rebuildBatchState` 只读重建；有缓存则在只读内存副本中对合入一侧（`READY_TO_MERGE` / `resume === "READY_TO_MERGE"`）且 `isMergedIntoBase(..., preferLocalAhead = true)` 的任务自动对账为 `MERGED`，同时在 `lookupRevs` 中优先纳入 `effBase`；
   - 顺手吸收验收告知：将 `holdout_probe` DPO 负样本条件放宽为任意 `coder_role === "primary"` 且静态+隐藏测试均通过但与终稿 `chosen_jn` 不同的草稿（覆盖首轮与多轮中间返工稿）。
3. **`R3`（验收占位号同步映射至 `friction_items[].ledger_id`）**：
   - `state_machine.ts` `doAccepting`：将收单领号得到的 `placeholderMap` 经 `applyPlaceholderMap` 同步应用至 `r.friction_items[].ledger_id`（如 `AF_NEW_1` → `AF1`）后再落盘 `acceptance_frictions.jsonl`。

### 3.2 隔离导出副本 G4 复验实测（`23a337e5`）

| 检查项 | 实测结果 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 退出码 `0`（0 错误） |
| 四大真值源 `*-check` | 4/4 退出码 `0` |
| `orchestrator_std_factory_test.ts`（含 `8.1`～`8.5` 覆盖 `H02a`～`H09`） | 退出码 `0`（**13 通过，0 失败**） |
| 既有 5 套跨平台单测（`orch_std_1` / `context_packer` / `orch_std_2b` / `tickets_parse` / `ledger_seq`） | 全部退出码 `0`（`47/47`、`64/64`、`77/77`、`17/17`、`14/14`） |
| 真实 CLI `validate B-20261201-s2-6-2a-lower-layer` & `status` | 退出码 `0` |
| 返工定向撤回变异 `RM1`（`R1` 无新提交校验） | **KILLED**（`8.1` 精准变红） |
| 返工定向撤回变异 `RM2`（`R2` `traj_self_heal` `!isHoldout` 守卫） | **KILLED**（`8.3` 精准变红） |
| 返工定向撤回变异 `RM3`（`R2` `FC-2` 脱敏失败关闭） | **KILLED**（`8.3` 精准变红） |
| 返工定向撤回变异 `RM4`（`R3` 占位号映射至 `friction_items[].ledger_id`） | **KILLED**（`8.5` 精准变红） |
