# T-20261201-orch-std-3-pipeline-corpus：`Orch-Std-3` 编排器 `std_factory` 状态机合拢、轻量门禁钩子、幂等 `export-corpus` CLI 与设计文档同步

- **来自 / 交给：** agy-acceptance（起草）→ agy-code → claude-acceptance（独立验收）
- **执行模式：** **手动单，不走编排**（本单直接修改 `tools/orchestrator.ts`、`tools/preflight.ts` 与 `tools/orchestrator/{state_machine,gates,prompts,plan_sync,accept_rules,std_telemetry}.ts`，遵守“改动编排器核心状态机与钩子不用编排器跑自己”铁律；在独立 worktree 执行，完成后移交独立验收，确认无活跃运行中批次时合入 `develop`）。
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（`v3` 定稿）§1.3、§2.2、§2.4、§2.5、§4.1～§4.2 `Orch-Std-3`、§5 `FC-1`～`FC-6`；上位语料契约 [`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md) §2、§4.1～§4.2；轻量测试接口对齐 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) §2。
- **前置依赖（已全部在 `develop` 就绪 ✅）：**
  1. `D324` 全闭包配对检查（`2ac1bf21`）；
  2. `Orch-Std-1` Schema、写规则与 `ai_friction.md` 台账底座（[`T-20261201-orch-std-1-schema-ledger`](./T-20261201-orch-std-1-schema-ledger.md)，`0be74867`）；
  3. `Orch-Std-2a` 上下文打包器与黑盒摘要格式化器（[`T-20261201-orch-std-2a-context-packer`](./T-20261201-orch-std-2a-context-packer.md)，`a1807237`）；
  4. `Orch-Std-2b` 纯对话执行器、Worktree 原位自愈环与遥测采集底座（[`T-20261201-orch-std-2b-chat-loop-telemetry`](./T-20261201-orch-std-2b-chat-loop-telemetry.md)，`19f9285c`）。
- **结构设计卡：** 不适用（按已拍板 `v3` 扩展计划合拢编排器工具层并同步更新唯一设计文档 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)，不触碰 `compiler/` 或 `library/`）。
- **分支和起点：** 从最新 `develop` 创建独立分支 `T-20261201-orch-std-3-pipeline-corpus`。
- **工作位置：** 独立 worktree（如 `<worktrees>/jenny/T-20261201-orch-std-3-pipeline-corpus`），严禁触碰主工作区。
- **并行边界：** 本单仅修改 `tools/`、`docs/design/tools/agent_orchestrator_design.md` 及本单文档——与主线 `S2.6-2a`/`2b` 及轨 B `JrtProfiler` 切片 `A1`（均只改 `compiler/` 与各自批次文档）**100% 零文件重叠，现在可立即并行开工**。后续 `Orch-Std-4`（Pilot 试水批）在本单与轨 B 切片 `B` 就绪后启动。
- **落地的提案：** 无。

## 用户已定（Q1～Q4 与评审 R1～R8 / S1～S11 已拍板结论，直接执行）

1. **100% 向后兼容 `compiler` 工作流（§1.3 #1）**：当 `spec.workflow === "compiler"`（含省略时），现有状态机、门禁（含全量 `regress` / `--full --with-cli`）、提示词、`plan.md` 同步与既有单测行为 **100% 零变化**。
2. **`std_factory` 轻量门禁不捆绑全仓编译器 `regress`（`Q2` + `R5` + `FC-5`）**：
   - `workflow === "std_factory"` 的 `PREFLIGHT` 与 `ACCEPTING` **不运行**全仓 `compiler/tools/regress.ts`；
   - 改为**内置基础快检 + 可插拔 `std_test_cmd` 钩子**：① 基础合规（`preflight.ts` 提交/密钥/台账检查 + 四大真值源 `*-check` + `FC-5` 严格限定改动仅落在 `library/std/` 允许路径与本单文档/台账/探针内，触及 `compiler/`、`formal/`、`docs/design/specs/` 立即拦截）；② 目标模块配对 `jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json`（`D324` 已合入，自动联检配对 `.jn`）与 `jenny.ts run <targetModule>.jni --strict-handles --json`；③ 若任务或批次配置了 `std_test_cmd`，执行该命令（支持透传阶段 `PREFLIGHT` / `ACCEPTING` 与目标模块参数）并将退出码、耗时与输出摘要写入主控实测事实块。
3. **写范围单一真值源贯穿钩子、收单与提示词（`R7` + `FC-1` + `FC-4`）**：直接复用 `Orch-Std-1` 在 [`accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 已定义的 `STD_DESIGN_WRITE_RULES`、`checkStdDesignChange`、`renderStdDesignWriteRules`，禁止新建第二份写规则表；`DESIGNING` 退出进入 `IMPLEMENTING` 前必须清除设计阶段写限制上下文，以便编码阶段合法落盘 `<targetModule>.jn`。
4. **前序验收提醒闭环吸收（[`Orch-Std-2b` 复核报告](../tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance_rework.md)“需留意事项”）**：
   - 主控调用 `runPackedModuleCodingLoop` 时，必须使用 `extractBatchAllowedApiHosts(ctx.spec)` 传入批次级外发白名单（严禁传 `effectiveDefaults`）；
   - 当任务经 `ACCEPTING -> IMPLEMENTING` 进入返工轮（`reworkRound > 0`）时，主编码器（及影子编码器，若配置重跑）的 `coder_label` 须附带返工轮次后缀（如 `<label>-rework<N>`），避免覆盖首轮 `seq_001.jn` 快照与首轮 `Pass@1` 遥测记录。
5. **幂等语料导出与防污染铁律（`R4` + `Q4` + 训练总计划 §4.1～§4.2）**：
   - 新增 CLI 子命令 `node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>]`（默认输出至 `benchmarks/corpus/<batch-id>`），并在 `ACCEPTING -> MERGED` 自动合入及 `status` 的 `reconcileMergedTasks` 对账收口时顺带幂等触发一次；
   - **严守未验收代码禁入正样本库铁律**：仅任务状态已达 `MERGED`（或明确通过独立验收）的最终 `<targetModule>.jn` 才准许进入 `sft_blueprint_impl.jsonl` 与 `pref_dpo_pairs.jsonl` 的 `chosen_jn`；未过独立验收或中途失败的代码仅可作为自愈轨迹或 `rejected_jn` 负样本；排除 `benchmarks/seed_10/**` 等留出评测路径；全部导出内容经 `redactDeep` 脱敏。
6. **跨平台与真实 CLI 自检硬要求（协作规范 §4 第 5 条）**：新增单测全部使用 `process.execPath` 直接启动 Node，零 `/bin/sh`、`bash`、POSIX `tar` 依赖（确保 Windows 与 Linux 均原生全绿）；同时必须经真实命令行入口跑通 `orchestrator.ts validate / status / export-corpus` 及真实 `git commit` 触发 `pre-commit` 钩子验证。

## 1. 必读

- [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §1.3、§2.2、§2.4、§2.5、§4.1～§4.2、§5 `FC-1`～`FC-6`。
- [`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md) §2、§4.1～§4.2（四张 JSONL Schema 与防污染三条铁律）。
- [`tools/orchestrator/compiler_loop.ts`](../../tools/orchestrator/compiler_loop.ts)、[`tools/orchestrator/runner_chat.ts`](../../tools/orchestrator/runner_chat.ts)、[`tools/orchestrator/std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts)、[`tools/orchestrator/context_packer.ts`](../../tools/orchestrator/context_packer.ts)。
- [`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator/gates.ts`](../../tools/orchestrator/gates.ts)、[`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts)、[`tools/orchestrator/plan_sync.ts`](../../tools/orchestrator/plan_sync.ts)、[`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts)、[`tools/orchestrator.ts`](../../tools/orchestrator.ts)、[`tools/preflight.ts`](../../tools/preflight.ts)。
- [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)（单一现行设计真值源）。

## 2. 要做什么

### 2.1 `accept_rules.ts` 与 `preflight.ts` —— `DESIGNING` 钩子闭环与 `FC-5` 范围守卫

1. **`DESIGNING` 阶段 `pre-commit` 上下文与校验**：
   - 在 `accept_rules.ts` 定义 `STD_DESIGN_CONTEXT_FILE = "jenny-std-design.json"`（存放在任务 worktree 的 gitdir 下：`{ task, handoff, targetModule, tip }`）；
   - 在 `tools/preflight.ts` 的 `hookPreCommit` 中，当当前 worktree 存在该上下文文件时，对暂存区文件调用 `checkStdDesignChange` 校验，越界（如偷写 `.jn` 或改 `compiler/`）当场拒绝提交并打印 `renderStdDesignWriteRules` 说明；
   - 主控在 `DESIGNING` 阶段启动前写入该上下文文件，在 `DESIGNING` 收单通过后**立即移除**该文件，确保后续 `IMPLEMENTING` 提交 `<targetModule>.jn` 不被误拦。
2. **`FC-5` `std_factory` 全任务改动范围守卫（`checkStdFactoryTaskScope`）**：
   - 在 `accept_rules.ts` 新增纯函数校验任务分支相对 `merge-base` 的全部改动文件：仅放行 `<targetModule>.jni`、`<targetModule>.jn`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`、本单交接单、本单 `docs/log/tasks/<taskId>.md`、`docs/tests/**`、`docs/ledger/*.md`（不含 `README.md`）；任何触及 `compiler/**`、`formal/**`、`docs/design/specs/**` 或无关 `library/std/` 模块源码的改动一律失败关闭拦截。

### 2.2 `gates.ts` —— 蓝图门禁、`std` 轻量预检与验收事实计算（`Q2`、`FC-1`、`FC-5`）

保持 `compiler` 工作流门禁原封不动，新增 `std_factory` 专用门禁函数（内部调用 `jenny.ts` 优先使用 `process.execPath` 跨平台执行或 `runner.runCommand`）：
1. **`runStdBlueprintGate`**（`DESIGNING` 出口）：
   - 核查 `checkStdDesignChange` 无越界且 `<targetModule>.jn` 不存在；
   - 调用 `validateBlueprintFile` 强制校验 `<targetModule>.jni` 至少含 1 个非空 `jenny_decl` 段与 1 个非空 `jenny_test` 段（`FC-1`）；
   - 运行 `node compiler/src/jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json`（起草已实测：无 `.jn` 时校验双区语法与签名合法性并退出码 `0`），要求 `errorCount === 0`。
2. **`runStdPreflightGate`**（`PREFLIGHT` 阶段）：
   - 运行 `preflight.ts --task <taskId> --base <baseRef> --skip-impact --skip-census`；
   - 运行 `checkStdFactoryTaskScope`（`FC-5`）；
   - 运行配对完整检查 `node compiler/src/jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json`（`errorCount === 0`，警告记入摘要不阻断）与揭盲执行 `node compiler/src/jenny.ts run <targetModule>.jni --strict-handles --json`（要求全通过、零泄漏/违例/轻微级事件）；
   - 若配置了 `std_test_cmd`（任务级优先于 `defaults.std_test_cmd`）：替换占位符 `{target_module}` / `{target_jni}` / `{task_id}` / `{stage}`（同时注入环境变量 `JENNY_STD_TARGET_MODULE`、`JENNY_STD_STAGE=preflight`）并执行，退出码非 `0` 判预检失败。
3. **`computeStdAcceptanceFacts`**（`ACCEPTING` 阶段，在对齐最新 `baseRef` 后的导出副本上执行）：
   - 运行上述基础合规、`FC-5`、配对 `jenny check --gc-policy=forbid`（记录错误与警告数）、`jenny run --strict-handles --json`、可选 `std_test_cmd`（`JENNY_STD_STAGE=accepting`）及任务配置的 `probes_script`；
   - 从 `std_telemetry.ts` 读取本任务的 `attempts.jsonl` 与 `summarizeCoderMetrics` 汇总（各编码器 `Static Pass@1`、`Functional Pass@1`、自愈轮次、`SHR`、诊断转移摘要与 `report_issue` 记录），格式化为结构化“主控实测事实块”注入验收提示词。

### 2.3 `prompts.ts` 与 `plan_sync.ts` —— 三角色提示词、五向归因与指标展示

1. **`prompts.ts`**：
   - 新增 `promptStdDesigning`：注入目标模块 `target_module`、`renderStdDesignWriteRules`、`FC-1` 非空声明与隐藏测试要求、`--gc-policy=forbid` 与 `E0108`（`pub fn (mut self)` 写字段必配 `ensures`）契约密度要求、禁写 `.jn` 铁律；
   - 新增 `promptStdAccepting`：注入 `computeStdAcceptanceFacts` 事实块、异构双向审查要求（审查 `.jni` 契约严密性 + `.jn` 实现质量 + 独立留出探针）、对小模型尝试轨迹做五向摩擦归因（回执 `friction_items`，必要时按只追加规则登记 `docs/ledger/ai_friction.md`，经 `ledger_seq.ts alloc AF` 或 `AF_NEW_1` 占位号发号），并说明 `verdict: "REWORK"` 时填 `rework_target: "DESIGNING" | "IMPLEMENTING"`（契约缺陷回 `DESIGNING`，实现缺陷回 `IMPLEMENTING`）；
   - 更新 `RECEIPT` 说明以涵盖 `std_factory` 可选字段 `friction_items` 与 `rework_target`。
2. **`plan_sync.ts`**：
   - 修复 `formatTaskUsageTotals` 使其同时汇总 `["agy", "claude", "openai-chat"]` 三类执行器的 Token 与费用；
   - 对 `workflow === "std_factory"` 任务在 `runs/<TaskID>.md`（及 `plan.md` 摘要）展示编码器 `Static/Functional Pass@1` 与自愈轮次简报。

### 2.4 `state_machine.ts` —— 接入 `std_factory` 完整状态流转

在 `stepTask`、`applyDecision`、`reconcileMergedTasks` 等入口按 `ctx.spec.workflow === "std_factory"` 分流（`compiler` 分支保持原逻辑）：
1. **`PREPARE -> DESIGNING`**：准备 `orch/<TaskID>` 分支与 worktree 后，若 `workflow === "std_factory"` 直接转入 `DESIGNING`（不走 `STEP0_IMPL` / `STEP0_REVIEW`）。
2. **`DESIGNING -> BLUEPRINT_REVIEW | IMPLEMENTING | BLOCKED_HUMAN`**：
   - 用生效的 `(design_cli, design_agent_id, design_model, design_effort, design_timeout_sec)` 调用设计 Agent；
   - 若回执 `NEED_HUMAN` 转 `BLOCKED_HUMAN`；否则执行收单检查（`checkStdDesignChange`）与 `runStdBlueprintGate`（失败时在 `max_preflight_retries` 内带错误续聊自修，超限转 `BLOCKED_HUMAN`）；
   - 门禁通过后移除 `STD_DESIGN_CONTEXT_FILE`，按需推送工作分支：若 `task.confirm_blueprint === true` 则挂起至 `BLUEPRINT_REVIEW`（生成含选项 A → `IMPLEMENTING`、选项 B → `DESIGNING` 的人工确认单，支持 `decide` 放行或打回改蓝图），否则直接进入 `IMPLEMENTING`。
3. **`IMPLEMENTING`（主控驱动 `runPackedModuleCodingLoop`）**：
   - 批次级共享同一个 `EndpointSerialQueue` 与 `BatchCostTracker(ctx.spec.defaults.max_batch_cost_usd)`；
   - 传入 `batchAllowedApiHosts: extractBatchAllowedApiHosts(ctx.spec)`；返工轮（`reworkRound > 0`）自动为 `coder_label` 追加 `-rework${reworkRound}`（返工轮默认只跑主编码器，不重复耗费影子矩阵算力，并将验收 `rework_items` 拼入本轮提示说明）；
   - 累计主编码器与影子矩阵消耗的 `TokenUsage` / `costUsd` 至任务遥测账单；
   - 按返回状态路由：
     - `"REPORTED_ISSUE"`：将模型上报的 `issue_kind` / `missing_or_conflict` / `detail` 记入任务日志并挂起 `BLOCKED_HUMAN`（选项支持路由回 `DESIGNING` 补契约、`IMPLEMENTING` 重试或 `HOLD`）；
     - `"PASSED"`：硬断言 worktree 内 `<targetModule>.jni` 与 `DESIGNING` 提交态零差异（`FC-3`），自动补齐/追加 `docs/log/tasks/<TaskID>.md` 与交接单 `## 完成情况汇总`（返工轮写 `## 完成情况汇总（返工）`），以配置的 `impl_agent_id`（`openai-chat` 默认 `api-code`）提交 `<targetModule>.jn` + 任务日志 + 交接单，转入 `PREFLIGHT`；
     - 其余失败状态（`"FAILED_COMPILE"` / `"FAILED_BLIND_TEST"` / `"FAILED_TRANSPORT"` / `"FAILED_MALFORMED"`）：记录失败摘要并转 `BLOCKED_HUMAN`。
4. **`PREFLIGHT -> ACCEPTING | IMPLEMENTING | BLOCKED_HUMAN`**：
   - 执行 `runStdPreflightGate`；全绿则推送 `orch/<TaskID>`（当 `auto_push_work_branch` 为真）并转 `ACCEPTING`；
   - 若未过（例如可插拔 `std_test_cmd` 失败）：若预检重试未超 `max_preflight_retries`（或揭盲续聊额度未用尽），注入脱敏错误摘要退回 `IMPLEMENTING`，否则转 `BLOCKED_HUMAN`。
5. **`ACCEPTING -> MERGED | READY_TO_MERGE | IMPLEMENTING | DESIGNING | BLOCKED_HUMAN`**：
   - 复用现有验收 worktree（`orch/<TaskID>-acc`）、合并对齐、只追加台账占位号分配（已兼容 `AF_NEW_1` → `AF<N>`）与收单校验机制，但将主控事实计算替换为 `computeStdAcceptanceFacts`、提示词替换为 `promptStdAccepting`；
   - 当验收回执为 `REWORK` / `MINOR_FIX` 时，按 `receipt.rework_target ?? "IMPLEMENTING"` 精确路由回 `DESIGNING` 或 `IMPLEMENTING`（计入返工轮次熔断保护）；
   - 当验收通过自动合入本地 `develop`（`MERGED`）时，以及在 `reconcileMergedTasks` 检测到手动合入收口为 `MERGED` 时，**顺带调用一次幂等 `exportBatchCorpus`**（导出异常仅记日志告警，不破坏已完成的代码合入状态）。

### 2.5 `std_telemetry.ts` 与 `orchestrator.ts` —— 幂等语料与指标导出（`export-corpus`）

1. **在 `std_telemetry.ts` 新增 `exportBatchCorpus(opts: ExportBatchCorpusOptions): ExportBatchCorpusResult`**：
   - 扫描批次清单与 `.orchestrator/std_runs/<batchId>/*/` 遥测、快照、对话及任务当前状态/验收回执（缺目录时幂等产出空表与表头，不崩溃）；
   - 默认输出目录为 `<repoRoot>/benchmarks/corpus/<batchId>`（支持 `outDir` 覆盖），原子写入 UTF-8 无 BOM 的 5 个文件（重复运行逐字节幂等，全程经 `redactDeep` 脱敏）：
     1. `sft_blueprint_impl.jsonl`（`schema_version: 1`，仅收录**已通过独立验收 / `MERGED`** 且目标路径不在 `benchmarks/seed_10/**` 等留出名单内的样本，含 `sample_id`、`spec_commit`、`target_module`、`dependency_blueprints`、`blueprint_decl_md`、`accepted_impl_jn`、`verification`）；
     2. `traj_self_heal.jsonl`（`schema_version: 1`，收录经历 `>= 1` 轮自愈后静态/功能收敛的多轮轨迹 `turns`、`final_accepted`、`heal_rounds`）；
     3. `pref_dpo_pairs.jsonl`（`schema_version: 1`，以同一模块独立验收通过的 `chosen_jn` 配对首稿编译失败、揭盲失败或验收退回的 `rejected_jn`，记录 `rejected_reason_codes` 与 `failure_stage: "check" | "hidden_test" | "holdout_probe"`；未验收通过的任务绝不生成伪 `chosen_jn`）；
     4. `friction_events.jsonl`（`schema_version: 1`，汇总全部 `reply_kind === "report_issue"` 事件及验收回执记录的 `friction_items` 五向归因条目）；
     5. `batch_ai_metrics.md`（Markdown 汇总表：按编码器与任务展示 `Static Pass@1`、`Functional Pass@1`、`Compile Heal`、`Blind Heal`、`SHR` 首稿幻觉率、`model_version`、`temperature`、`prefix_tier`、`prefix_sha256`、`cacheHitRate` 与累计 `cost_usd` 实测值）。
2. **在 `tools/orchestrator.ts` 新增 CLI 子命令**：
   - `node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>]`：校验 `<batch-id>` 存在后调用 `exportBatchCorpus` 并打印导出的各文件路径与样本条数摘要，退出码 `0`（非法批次退出码 `1`）；同步更新 `USAGE` 帮助文本。

### 2.6 同步更新 [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 与全链路单测

1. **同步单一设计真值源**：在 `agent_orchestrator_design.md` 增补 `std_factory` 双工作流架构、`DESIGNING`/`BLUEPRINT_REVIEW` 状态流转、`packed_loop` 四模块职责、`STD_DESIGN_WRITE_RULES` 与 `FC-1`～`FC-6` 门禁、`export-corpus` 子命令说明，并在文末 `#修改日志` 追加本单记录（检查全部 Markdown 相对链接 `0` 失效）。
2. **新建跨平台集成测试 `tools/tests/orchestrator_std_factory_test.ts`**（纯 Node `process.execPath`，零 `/bin/sh` / `tar` 依赖，Windows 与 Linux 原生一键全绿），至少覆盖：
   - **完整正向流水线**：在临时 Git 仓库（含 bare `origin` 与真实 `library/std/` 最小包夹具）跑通 `PENDING -> PREPARE -> DESIGNING (confirm_blueprint=true) -> BLUEPRINT_REVIEW -> decide 放行 -> IMPLEMENTING (主编码器 + 影子模型) -> PREFLIGHT (含可插拔 std_test_cmd) -> ACCEPTING (含 friction_items) -> MERGED` 全闭环，验证自动触发 `exportBatchCorpus` 生成 4 个 JSONL + `batch_ai_metrics.md`；
   - **异常、返工与安全防线**：
     - `DESIGNING` 阶段试图写 `.jn` 或空壳 `.jni`（缺 `jenny_test`）被 `checkStdDesignChange` / `FC-1` 拦截（含真实 `git commit` 触发 `hookPreCommit` 拦截验证）；
     - `IMPLEMENTING` 阶段模型返回 `REPORT_ISSUE` 自动挂起至 `BLOCKED_HUMAN`；
     - `ACCEPTING` 返回 `REWORK` 且 `rework_target: "DESIGNING"` 路由回设计阶段，`rework_target: "IMPLEMENTING"` 路由回编码阶段且返工编码器使用 `-rework1` 后缀不覆盖首轮 `seq_001.jn`；
     - `FC-5` 篡改 `compiler/` 文件在 `PREFLIGHT` 被当场拦截；
     - **防污染铁律验证**：未达 `MERGED`（停在 `PREFLIGHT` 或 `ACCEPTING` 退回）的代码以及 `benchmarks/seed_10/` 路径绝不进入 `sft_blueprint_impl.jsonl` 或 DPO `chosen_jn`；重复执行 `export-corpus` 输出逐字节幂等；
     - **`compiler` 工作流回归锁**：确认缺省 `"compiler"` 批次仍按 `PREPARE -> STEP0_IMPL` 原路径流转，零行为变化。

## 3. 不做什么

- 不修改 `compiler/`、`library/`、`formal/` 或 `docs/design/specs/` 下的语言规范卷。
- 不在本单启动真实云端/Ollama 模型的 `std` 模块试水生产（归下一单 `Orch-Std-4` Pilot 试水批）。
- 不解锁二期 `"pkg_factory"`（归 `Orch-Pkg-5`）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 若发现必须破坏既有 `compiler` 工作流的状态存储兼容性或改写 `Orch-Std-1/2a/2b` 已冻结导出的公共接口语义才能合拢时，停下说明原因请用户拍板。

## 5. 完成标准

1. **类型检查与跨平台单测全绿**：
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` `0` 错误；
   - 新增 `node tools/tests/orchestrator_std_factory_test.ts` 原生一键全绿；
   - 既有 `orch_std_1_schema_test.ts`、`context_packer_test.ts`、`orch_std_2b_loop_test.ts`、`tickets_parse_test.ts`、`ledger_seq_test.ts` 全部通过（Linux 环境下 `orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts` 亦 100% 通过）。
2. **真实 CLI 与 Git 钩子入口验证**（协作规范 §4 第 5 条，缺一不可）：
   - 经真实命令行运行 `node tools/orchestrator.ts validate B-20261201-s2-6-2a-lower-layer` 与 `node tools/orchestrator.ts status` 退出码 `0`；
   - 在临时仓库夹具上经真实命令行运行 `node tools/orchestrator.ts export-corpus <batch-id> --out <tmp-out>` 验证退出码 `0` 且 5 个产物文件齐备；
   - 在临时 Git 仓库开启 `core.hooksPath` 后经真实 `git commit` 触发一次 `DESIGNING` 越界写 `.jn` 被 `pre-commit` 当场拒绝（退出码非 `0`），测完清理临时目录。
3. **撤回变异自检**：在系统临时副本至少做 4 刀撤回变异（如撤回未 `MERGED` 正样本防污染过滤、撤回 `DESIGNING` 的 `FC-1` 门禁、撤回 `FC-5` 越界拦截、撤回 `rework_target` 分流），确认单测全部精准变红。
4. **仓库门禁与文档闭环**：
   - 四大真值源 `*-check` 零漂移；新增/修改 `.md` 相对链接扫描 `0` 失效、`0` 本机 `file:` 链接；
   - `node tools/preflight.ts --task T-20261201-orch-std-3-pipeline-corpus --base develop --skip-impact --skip-census` 退出码 `0`；
   - 补全 `docs/log/tasks/T-20261201-orch-std-3-pipeline-corpus.md`（含 `## 需留意事项（告知）` 与 `## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），提交至分支 `T-20261201-orch-std-3-pipeline-corpus`（不推送），报请独立验收。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行 Agent 和时间：** `agy-code`，2026-12-01
- **分支与提交：** 分支 `T-20261201-orch-std-3-pipeline-corpus`（基于 `develop @ 0190fb50`），实现提交 `d1f603d4`（未推送，未触碰主工作区）
- **任务日志：** [`docs/log/tasks/T-20261201-orch-std-3-pipeline-corpus.md`](../log/tasks/T-20261201-orch-std-3-pipeline-corpus.md)
- **修法性质：** 全部为根本解决，无临时补丁，未触碰 `compiler/`、`library/`、`formal/` 与 `docs/design/specs/`，未解锁 `"pkg_factory"`。
- **关键改动：**
  1. `tools/orchestrator/accept_rules.ts` & `tools/preflight.ts`：新增 `STD_DESIGN_CONTEXT_FILE`（`jenny-std-design.json`）及 `stdDesignStagedViolations` 接入 `hookPreCommit` 实时拦截 `DESIGNING` 越界写 `.jn`，并新增 `FC-5` 范围守卫 `checkStdFactoryTaskScope`；
  2. `tools/orchestrator/gates.ts`：新增 `runStdBlueprintGate`、`runStdPreflightGate`、`computeStdAcceptanceFacts` / `stdFactsVerdict` / `renderStdAcceptanceFacts`（跨平台 `process.execPath` 调 `jenny.ts`，内置配对 `check --gc-policy=forbid`、`run --strict-handles --json` 与可插拔 `std_test_cmd`，不捆绑全仓 `regress`）；
  3. `tools/orchestrator/prompts.ts` & `tools/orchestrator/plan_sync.ts`：新增 `promptStdDesigning` / `promptStdAccepting`（五向摩擦归因与 `rework_target`）、更新 `RECEIPT`，`formatTaskUsageTotals` 扩展至 `agy` / `claude` / `openai-chat` 并展示 `std_factory` Pass@1 与自愈简报；
  4. `tools/orchestrator/state_machine.ts` & `tools/orchestrator/compiler_loop.ts`：合拢 `PREPARE -> DESIGNING -> [BLUEPRINT_REVIEW] -> IMPLEMENTING(packed_loop) -> PREFLIGHT -> ACCEPTING -> MERGED` 状态流转（批次共享队列与费用熔断、`extractBatchAllowedApiHosts`、`FC-3` `.jni` 零差断言、返工 `-rework<N>` 标签隔离、`rework_target` 路由、`MERGED` 自动幂等导语料），保持 `compiler` 工作流 100% 零变化；
  5. `tools/orchestrator/std_telemetry.ts` & `tools/orchestrator.ts`：新增防污染且逐字节幂等的 `exportBatchCorpus` 与 `export-corpus <batch-id> [--out <dir>]` CLI 子命令；
  6. `docs/design/tools/agent_orchestrator_design.md` & `tools/tests/orchestrator_std_factory_test.ts`：同步单一设计真值源（§2.2、§4.6、§5.3、§6.2 及修改日志）并新增跨平台 E2E 测试。
- **隔离导出副本实测结果（`d1f603d4`）：**
  - `tsc -p tools/tsconfig.json --noEmit`：`0` 错误；四大真值源 `*-check`：4/4 退出码 `0`；
  - 跨平台单测全绿：`orchestrator_std_factory_test.ts`（`8/8`）、`orch_std_1_schema_test.ts`（`47/47`）、`context_packer_test.ts`（`64/64`）、`orch_std_2b_loop_test.ts`（`77/77`）、`tickets_parse_test.ts`（`17/17`）、`ledger_seq_test.ts`（`14/14`）；
  - 真实 CLI 与 Git 钩子验证：`orchestrator.ts validate B-20261201-s2-6-2a-lower-layer` 退出码 `0`、`orchestrator.ts status` 退出码 `0`、`orchestrator.ts export-corpus` 退出码 `0`（5 文件齐全且重复导出逐字节幂等）、临时仓库 `core.hooksPath` 真实 `git commit` 拦截 `DESIGNING` 越界写 `.jn`；
  - 撤回变异自检：5/5 精准杀伤（`M1` 防污染过滤、`M2` `FC-1` 蓝图门禁、`M3` `DESIGNING` `pre-commit` 钩子、`M4` `rework_target` 路由、`M5` `FC-5` 范围守卫）；
  - `.md` 相对链接扫描：`0` 失效、`0` 本机 `file:` 链接。

---

## 验收结论

- **结论：** 退回返工
- **验收 Agent 和时间：** `agy-acceptance`，2026-12-01
- **验收报告：** [`docs/tests/2026-12-01_orch_std_3_pipeline_corpus_acceptance.md`](../tests/2026-12-01_orch_std_3_pipeline_corpus_acceptance.md)
- **返工要点（详见验收报告 §4）：**
  1. **`R1`（`DESIGNING` 门禁与 `IMPLEMENTING` 异常出口的工作树洁净度 / 新提交断言）**：`runStdBlueprintGate` 须加 `--untracked-files=all --no-renames`、防目录 `EISDIR`、拒绝未提交脏文件并核查相对 `startTip` 有真实新提交；`doStdDesigning` 须校验 `r.verdict` 为 `PASS` / `PASS_WITH_NOTES`；`doStdImplementing` 须开启 `rollbackPrimaryOnFailure: true` 并在 `REPORTED_ISSUE` 挂起前提交任务日志。
  2. **`R2`（`exportBatchCorpus` 全流向留出隔离、`FC-2` 失败关闭与 CLI 合入态对齐）**：`traj_self_heal.jsonl` 补齐 `!isHoldout` 守卫防止 `benchmarks/seed_10/**` 泄漏；`stripJennyTestPreserveLines` 异常时失败关闭（严禁回退含 `jenny_test` 的 `rawJni`）；未注入内存 `state` 时对账手动合入任务并在缺缓存时调用 `rebuildBatchState`。
  3. **`R3`（收单占位号同步映射 `friction_items[].ledger_id`）**：`doAccepting` 将 `AF_NEW_<N>` 领号替换为正式号 `AF<N>` 后，同步替换 `r.friction_items` 中的 `ledger_id` 再写入 `acceptance_frictions.jsonl`。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行 Agent 和时间：** `agy-code`，2026-12-01
- **返工提交：** `23a337e5`（基于验收退回提交 `53db200c`，本地未推送，未触碰主工作区）
- **修法性质：** `R1`～`R3` 及多轮 `holdout_probe` DPO 增强全部为根本解决，无临时补丁。
- **返工关闭要点：**
  1. **`R1` 关闭**：`runStdBlueprintGate` 改用 `--untracked-files=all --no-renames` 与 `isFile()` 防 `EISDIR`，拒绝任何未提交/未追踪业务文件并强制核查 `startTip..HEAD` 存在真实非编排新提交；`doStdDesigning` 对非 `PASS` / `PASS_WITH_NOTES` / `NEED_HUMAN` 的 `verdict` 失败关闭；`doStdImplementing` 开启 `rollbackPrimaryOnFailure: true` 并在 `REPORTED_ISSUE` 挂起前提交任务日志；
  2. **`R2` 关闭**：`exportBatchCorpus` 为 `traj_self_heal.jsonl` 补齐 `!isHoldout` 硬过滤；`stripJennyTestPreserveLines` 异常时 `FC-2` 失败关闭（绝不回退 `rawJni`）；未注入内存 `state` 时只读对账手动合入本地基准的合入侧任务并在缺缓存时调 `rebuildBatchState` 重建；顺手放宽 `holdout_probe` DPO 覆盖多轮返工中间稿；
  3. **`R3` 关闭**：`doAccepting` 将收单分配的占位号映射表经 `applyPlaceholderMap` 同步应用到 `r.friction_items[].ledger_id`（`AF_NEW_1` → `AF1`）后再落盘 `acceptance_frictions.jsonl`。
- **隔离导出副本实测结果（`23a337e5`）：**
  - `tsc -p tools/tsconfig.json --noEmit`：`0` 错误；四大真值源 `*-check`：4/4 退出码 `0`；
  - 跨平台单测全绿：`orchestrator_std_factory_test.ts`（**`13/13`**，新增 `8.1`～`8.5` 锁定 `H02a`～`H09`）、`orch_std_1_schema_test.ts`（`47/47`）、`context_packer_test.ts`（`64/64`）、`orch_std_2b_loop_test.ts`（`77/77`）、`tickets_parse_test.ts`（`17/17`）、`ledger_seq_test.ts`（`14/14`）；
  - 真实 CLI `validate B-20261201-s2-6-2a-lower-layer`、`status`、`export-corpus`（含缓存对账与冷重建逐字节幂等）退出码 `0`；
  - 返工定向撤回变异 **4/4 精准杀伤**（`RM1` `R1` 新提交校验、`RM2` `R2` `traj` 留出守卫、`RM3` `R2` `FC-2` 失败关闭、`RM4` `R3` 占位号同步映射）。

---

## 复核结论

- **结论：** 已验收
- **验收 Agent 和时间：** `agy-acceptance`，2026-12-01
- **复核报告：** [`docs/tests/2026-12-01_orch_std_3_pipeline_corpus_acceptance_rework.md`](../tests/2026-12-01_orch_std_3_pipeline_corpus_acceptance_rework.md)
- **复核摘要：** 第 1 轮退回的 `R1`（`DESIGNING` 未提交改动/目录 `EISDIR`/新提交与合法 `verdict` 断言 + `IMPLEMENTING` 失败回滚与 `REPORT_ISSUE` 日志提交）、`R2`（`traj_self_heal.jsonl` 留出隔离、`FC-2` 脱敏异常失败关闭、CLI `export-corpus` 手动合入对账与冷重建、多轮 `holdout_probe` DPO）与 `R3`（`AF_NEW_<N>` 同步映射 `friction_items[].ledger_id`）均已以根本解决关闭；隔离副本实测 `tsc` 0 错误、6 套跨平台单测 `232/232` 全绿、五维留出对抗探针 `15/15` 全过、撤回变异 `10/10` 精准杀伤，`preflight` 退出码 `0`，准予合入 `develop`。
