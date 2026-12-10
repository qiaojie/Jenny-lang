# T-20261201-orch-std-2b-chat-loop-telemetry：`Orch-Std-2b` 纯对话执行器、Worktree 原位脱敏自愈环与遥测采集底座

- **来自 / 交给：** agy-code（起草）→ agy-code → claude-acceptance（独立验收）
- **执行模式：** **手动单，不走编排**（属于 `tools/orchestrator/` 自身扩展切片，独立 worktree 执行，完成后移交独立验收）。
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（`v3` 定稿）§1.2、§2.1、§2.3.2、§4.1～§4.2 `Orch-Std-2b`、§5 `FC-3`、`FC-4`、`FC-6`；上位语料契约 [`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md) §4.1。
- **前置依赖：** [`T-20261201-orch-std-1-schema-ledger`](./T-20261201-orch-std-1-schema-ledger.md)（已合入 `0be74867`）与 [`T-20261201-orch-std-2a-context-packer`](./T-20261201-orch-std-2a-context-packer.md)（已合入 `a1807237`）均已在 `develop` 就绪。
- **结构设计卡：** 不适用（只新建 3 个纯工具模块与 1 个跨平台单测，不修改任何既有文件，不触发[实施 SOP](../rules/implementation_sop.md) §4.2）。
- **分支和起点：** 从最新 `develop` 创建独立分支 `T-20261201-orch-std-2b-chat-loop-telemetry`。
- **工作位置：** 独立 worktree（如 `<worktrees>/jenny/T-20261201-orch-std-2b-chat-loop-telemetry`），严禁触碰主工作区。
- **并行边界：** 本单**只新建** `tools/orchestrator/runner_chat.ts`、`tools/orchestrator/compiler_loop.ts`、`tools/orchestrator/std_telemetry.ts` 与 `tools/tests/orch_std_2b_loop_test.ts`，不修改任何既有文件——与主线 `S2.6-2a`/`2b` 及 `JrtProfiler` `A1` **100% 零文件重叠，现在可立即开工**。后续 `Orch-Std-3` 在本单合入后起草。
- **落地的提案：** 无。

## 用户已定（Q1 / Q3 / Q4 拍板结论与前序验收提醒，直接执行）

1. **仓外空目录 + 双出口诚实上报（`Q1` + `FC-4`）**：编码器（无论是 `openai-chat` 还是 `agy` / `claude` CLI）均在系统临时目录新建的仓外空目录执行，依靠 `context_packer.ts` 注入的系统提示禁止外部文件访问；若模型输出 `report_issue`（`CONTEXT_GAP | CONTRACT_CONFLICT | SPEC_FRICTION`），不强求硬凑完稿，立即诚实停止该编码分支、还原原版 `.jni` 并落盘记录（主编码器返回 `"REPORTED_ISSUE"` 供下游 `Orch-Std-3` 转 `BLOCKED_HUMAN`）。
2. **Worktree 原位临时脱敏保包身份（`R2` + `FC-3`）**：不做仓外镜像拷贝（避免丢失 `package.ts` 基于 `realpath === STD_REAL` 判定的 `STD_PKG_ID = "std"`），直接在任务独立 Git worktree 原位备份原版 `<mod>.jni`（记 `originalJniSha256`）并临时写入 `stripJennyTestPreserveLines` 脱敏版 `.jni` 跑 `jenny check <mod>.jn --ai-json`；任何正常出口或异常中断均在 `finally` 中**无条件字节级还原原版 `<mod>.jni` 并硬断言 SHA-256 一致**。
3. **仅编译错误触发自愈，揭盲黑盒独立计数（`S2` + `R6` + `Q3`）**：
   - `check` 阶段仅当进程退出码非 `0` 或 `errorCount > 0` 且 `compileHealUsed < maxCompileHealRounds`（默认 `3`）时才续聊自愈；`errorCount === 0 && warningCount > 0` 时仅记录警告码，绝不强迫模型重跑消警告；
   - 还原原版 `.jni` 后实跑 `jenny run <mod>.jni --strict-handles --json`：若未通过且 `blindHealUsed < maxBlindHealRounds`（默认 `1`，独立于 `compileHealUsed` 与 `max_preflight_retries`），调用 `formatBlindTestFailureSummary(stdout, originalJni, targetJniAbsPath)` 生成零泄题黑盒摘要续聊修复。
4. **外发白名单批次级真值源（吸收 `Orch-Std-1` [验收报告](../tests/2026-12-01_orch_std_1_schema_ledger_acceptance.md)“需留意事项”#1）**：运行期复核 `openai-chat` 的 `api_base_url` 时，**必须直接读取批次级 `batchSpec.defaults.allowed_api_hosts`**（不得读取可能被 `task.override` 遮蔽的 `effectiveDefaults`），且非本机回环端点必须配置有效环境变量密钥。
5. **跨平台单测硬要求（消除前两单流程摩擦）**：本单实现与 `orch_std_2b_loop_test.ts` 调用编译器/假 CLI 时一律用 `process.execPath` 直接启动 Node 脚本，**严禁依赖 `/bin/sh`、`bash -lc` 或 POSIX `tar`**，确保在 Windows 与 Linux 下均 100% 原生一键全绿。

## 1. 必读

- [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.1、§2.3.2、§4.1～§4.2、§5 `FC-3`、`FC-4`、`FC-6`。
- [`2026-11-28_ai_model_training_master_plan.md`](../plan/2026-11-28_ai_model_training_master_plan.md) §2、§4.1（语料与遥测字段口径）。
- [`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)（`AgentCli`、`ShadowCoderSpec`、`BatchDefaults`、`TaskSpec`、`TokenUsage`、`DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS`、`DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS`）。
- [`tools/orchestrator/context_packer.ts`](../../tools/orchestrator/context_packer.ts)（本单直接消费的 7 个纯函数与返回类型）。
- [`tools/orchestrator/runner_local.ts`](../../tools/orchestrator/runner_local.ts)（参考 CLI 参数拼装、`CLAUDE_DISALLOWED_TOOLS`、`resolveModelEffort`、输出信封提取）与 [`tools/orchestrator/redact.ts`](../../tools/orchestrator/redact.ts)（`redact`、`redactDeep`）。

## 2. 要做什么

新建零第三方依赖、严格兼容 `tools/tsconfig.json`（`strict`、`erasableSyntaxOnly`、`verbatimModuleSyntax`）的三个模块与配套测试：

### 2.1 `tools/orchestrator/runner_chat.ts` —— 多轮纯对话执行器与端点串行队列

1. **统一会话抽象 `PackedCoderSession`**：
   - `sendTurn(userContent: string): Promise<ChatTurnResult>`（首轮自动携带 `systemPrompt` + 首条 `userPrompt`；后续轮次在同一会话历史或 CLI `sessionId` 上追加反馈并返回 `{ ok, rawReplyText, messagesSnapshot, usage, costUsd, modelVersion, latencyMs, error? }`）；
   - `close(): void`（清理 CLI 仓外空临时目录等资源）。
2. **`EndpointSerialQueue`（对应 `S5` 单卡 Ollama 保护）**：
   - 按归一化端点键（`url.origin.toLowerCase() + url.pathname.replace(/\/+$/, "")`；CLI 按 `"cli:" + cli` 或独立并发）维护 FIFO Promise 互斥锁：同一 `api_base_url` 下的并发调用严格串行排队，不同端点互不阻塞。
3. **零依赖 `openai-chat` 客户端**：
   - 使用 Node 原生全局 `fetch`（配合 `AbortSignal.timeout`）请求 `${baseUrl.replace(/\/+$/, "")}/chat/completions`；
   - **运行期 `FC-6` 二次校验**：核验 `http:` / `https:`、无 URL 内嵌凭证；非回环主机（`127.0.0.1` / `localhost` / `::1` / `[::1]` 之外）必须命中传入的批次级 `batchAllowedApiHosts`，且 `apiKeyEnv` 必须非空并在 `env` 中取到非空密钥值（回环端点允许省略 `apiKeyEnv`）；
   - **密钥脱敏**：把从 `env[apiKeyEnv]` 读出的密钥明文加入 `extraSecrets` 经 `redact()` / `redactDeep()` 处理一切错误消息与日志，绝不落盘明文密钥；
   - **退避重试与预算熔断（`S5`）**：对 HTTP `429`（优先解析 `Retry-After` 秒数）与 `502`/`503`/`504`/网络瞬断执行指数退避重试（可配 `maxRetries` 与初始退避毫秒数以便单测快速验证），`400`/`401`/`403`/`404` 立即返回失败；每次调用前后接入 `BatchCostTracker`（当累计 `costUsd` 达到或超过 `maxBatchCostUsd` 时拒绝发出新请求并返回明确预算熔断错误）；
   - **多厂商 Usage / Cache 字段归一（`S2`, `Q4`）**：兼容提取 `prompt_tokens` / `input_tokens`、`completion_tokens` / `output_tokens`、`prompt_tokens_details.cached_tokens`、`prompt_cache_hit_tokens`、`cache_read_input_tokens`、`cache_creation_input_tokens`、`completion_tokens_details.reasoning_tokens` 及 Ollama `prompt_eval_count` / `eval_count` 归一为 `TokenUsage`，并提取响应中的实际 `model` 版本字符串。
4. **`agy` / `claude` CLI 打包纯对话适配器（`Q1` + `FC-4`）**：
   - 在 `tmpdir()` 下新建独立空目录作为 `cwd`，硬断言该目录不在 `repoRoot` 或任务 `worktreePath` 内部；
   - 构造**不带 `--json-schema`** 的非交互续聊参数（避免强制套用验收回执 Schema 破坏 ```` ```jenny ```` 代码块输出）：`agy -p <prompt> --mode auto --output-format json [--model ...] [--effort ...] [--conversation <sid>]`、`claude -p <prompt> --output-format json --disallowedTools <CLAUDE_DISALLOWED_TOOLS> --permission-mode dontAsk [--model ...] [--effort ...] [--resume <sid>]`（首轮将 `systemPrompt` 与 `userPrompt` 合并投喂，后续轮仅投喂自愈反馈并带 `--conversation` / `--resume`），解析 JSON 信封中的文本回复、`session_id`、`usage` 与 `total_cost_usd`；支持注入 `cliBinOverride` 或自定义 `spawn` 钩子供跨平台单测替身使用。

### 2.2 `tools/orchestrator/std_telemetry.ts` —— 轮次遥测、快照落盘与指标聚合底座

1. **目录契约（`.orchestrator/std_runs/<batchId>/<taskId>/`）**：
   - `attempts.jsonl`（UTF-8 无 BOM，每轮尝试原子追加一行，全程经 `redactDeep` 脱敏）：含 `schema_version: 1`、`ts`、`batch_id`、`task_id`、`target_module`、`spec_commit`、`coder_role: "primary" | "shadow"`、`coder_label`、`cli`、`model`、`model_version`、`prefix_tier`、`prefix_sha256`、`temperature`、`seed`、`max_tokens`、`phase: "initial" | "compile_heal" | "blind_heal" | "shadow_final_eval"`、`seq`、`compile_heal_round`、`blind_heal_round`、`reply_kind: "code" | "report_issue" | "malformed" | "transport_error"`、`snapshot_rel_path`、`report_issue`、`check_result`、`blind_test_result`、`shr_hallucination`、`usage`、`cost_usd`、`latency_ms`；
   - `snapshots/<safe_coder_label>/seq_001.jn`：每次 `reply_kind === "code"` 的完整 `.jn` 源码快照；
   - `conversations/<safe_coder_label>.json`：纯净多轮消息数组 `[{ role, content }, ...]`（原子写入 `.tmp` 后 `renameSync`），供下游 `Orch-Std-3` 的 `export-corpus` 直接消费。
2. **查询与指标聚合纯函数**：
   - `readTaskAttempts(repoRoot, batchId, taskId): readonly StdAttemptRecord[]`；
   - `detectDeprecatedSyntaxHallucination(jnCode: string): readonly string[]`（轻量扫描 Jenny 已废止语法幻觉特征以计算 `SHR`，如路径 `::`、顶层/局部 `let `、`&mut `、生命周期 `'a`、`match` 臂 `=>`、禁用类型 `Option<` / `Result<`，注意跳过 `//` 行注释与字符串字面量，供指标观测记录）；
   - `summarizeCoderMetrics(attempts: readonly StdAttemptRecord[]): readonly CoderMetricsSummary[]`：按 `coder_label` 精确汇总 `staticPassAt1`、`functionalPassAt1`、`finalStaticPass`、`finalFunctionalPass`、`compileHealRoundsUsed`、`blindHealRoundsUsed`、`reportedIssue`、`shrFirstDraftHit`、`totalInputTokens`、`totalCachedTokens`、`cacheHitRate`、`totalCostUsd`。

### 2.3 `tools/orchestrator/compiler_loop.ts` —— Worktree 原位脱敏自愈环与影子矩阵双跑

导出核心编排函数 `runPackedModuleCodingLoop(opts: RunPackedCodingLoopOptions): Promise<PackedCodingLoopResult>`：

1. **前置校验与备份（`FC-1` + `FC-3`）**：
   - 定位 `<worktreePath>/<targetRelPath>` 原版 `.jni`，调用 `validateBlueprintFile` 校验非空声明段与测试段（不合法立即失败关闭）；记录原版字节内容与 `originalJniSha256`，以及运行前 `<targetMod>.jn` 的初始存在状态与内容；
   - 按主编码器与 `impl_matrix` 所需 `prefixTier` 调用 `buildModuleContextPack` 构建上下文包（相同 `prefixTier` 复用同一包）。
2. **主编码器执行流（原位临时脱敏编译自愈 → 还原揭盲运行 → 可选黑盒续聊）**：
   - **原位编译子环（`withStrippedJniInPlace`）**：将 `pack.targetStrippedJni` 写入 `<worktreePath>/<targetRelPath>`，在 **`try ... finally`** 中运行模型轮次与 `node <worktreePath>/compiler/src/jenny.ts check <targetJnAbs> --ai-json`（支持注入自定义编译器执行函数）；`finally` 块无条件写回原版 `.jni` 字节并重算文件 SHA-256 断言 `=== originalJniSha256`（失配立即抛 `FC-3` 致命错误）；
   - **`S2` 编译判定**：仅当 `check` 退出码非 `0` 或 `merged.errorCount > 0` 时视为静态未过；若 `compileHealUsed < maxCompileHealRounds`（默认 `3`），将 `merged.healPrompt` 送入 `session.sendTurn` 进入下一轮编译自愈；`errorCount === 0`（含带 `W` 警告）立即结束编译子环进入揭盲阶段；
   - **`Q1` `report_issue` 诚实中止**：任一轮若 `parseCoderReply` 返回 `kind === "report_issue"`，不落盘/还原 `<targetMod>.jn`，写入 `attempts.jsonl` 后立即以 `status: "REPORTED_ISSUE"` 返回；
   - **揭盲与黑盒续聊（`R6` + `Q3` + `FC-3`）**：原版 `.jni` 已恢复的前提下运行 `jenny.ts run <targetJniAbs> --strict-handles --json`：
     - 若退出码 `0` 且 `summary.checkStatus === "passed" && summary.failCount === 0 && summary.unsupportedCount === 0`：主编码器达成 `status: "PASSED"`（若此时 `seq === 1` 则该轮同时记 `functionalPassAt1`）；
     - 若未通过且 `blindHealUsed < maxBlindHealRounds`（默认 `1`）：将 `summary.summaryText` 包装为黑盒修复提示（严禁附带原始 stdout/stderr！）送入 `session.sendTurn`；拿到新代码后再次经 `withStrippedJniInPlace` 做静态检查（共享剩余 `compileHealUsed` 额度或校验零错）→ 还原原版 `.jni` 重跑揭盲测试；仍未通过则返回 `status: "FAILED_BLIND_TEST"`（保留最后静态通过的 `.jn` 供诊断或按需回滚）。
3. **影子矩阵（`impl_matrix`）完整静态 + 揭盲功能评测与主产物铁锁（`S1` + `S5` + `FC-3`）**：
   - 备份主编码器阶段结束后的 `<targetMod>.jn` 状态（内容与 `primaryJnSha256`，或 `null`）；
   - 在外层 **`try ... finally`** 中依次/按端点队列调度每个 `ShadowCoderSpec`（`coder_role: "shadow"`）：
     - 执行该影子模型的原位脱敏编译自愈环；
     - **`S1` 双指标实跑**：若影子模型 `seq === 1` 首稿静态零错，在原版 `.jni` 下临时写入该首稿实跑一次 `jenny.ts run --strict-handles --json`，精确记录影子模型的 `Functional Pass@1`；若首稿静态报错但经编译自愈后终稿静态零错，则在原版 `.jni` 下临时写入自愈终稿实跑一次揭盲测试，记录终稿功能通过率；
   - **外层 `finally` 主产物恢复铁锁**：无条件把 `<targetMod>.jni` 与主编码器的 `<targetMod>.jn` 恢复至影子矩阵运行前状态（若主编码器无 `.jn` 则删除影子临时写入的 `.jn`），并逐一硬校验 SHA-256 100% 一致！

### 2.4 单元测试（`tools/tests/orch_std_2b_loop_test.ts`）

纯 Node 原生跨平台测试（零外部网络、零 `/bin/sh` 依赖），至少覆盖：
1. **`EndpointSerialQueue`**：本地双 HTTP Server 模拟慢端点，证明同一 `api_base_url` 并发 4 请求最大重入并发度严格为 `1`，不同 `api_base_url` 可并行（最大并发度 `>= 2`）；
2. **`runner_chat.ts` 安全与韧性**：
   - 未在批次级 `batchAllowedApiHosts` 授权的外部域名当场拦截（即使伪造 `task.override` 也无法绕过）；
   - 外部端点缺 `apiKeyEnv` 或环境变量为空拦截，本机 `127.0.0.1` 免密钥放行；
   - 模拟服务端 `500` 错误体回显 Bearer 密钥明文时，返回错误与日志中密钥已被 `redact` 替换为 `***`；
   - `429`（含 `Retry-After: 0` / 短毫秒退避）与 `503` 自动重试转绿，`401` 不重试立即失败；
   - `BatchCostTracker` 超 `maxBatchCostUsd` 立即熔断拦截后续请求；
   - OpenAI / DeepSeek / Anthropic / Ollama 四种缓存与 Token 响应格式归一校验；
   - `agy` / `claude` CLI 适配器用 `process.execPath` 跨平台假脚本验证：工作目录确为仓外空临时目录、参数不含 `--json-schema`、续聊轮正确携带 `--conversation` / `--resume`、关闭后空目录已清理；
3. **`compiler_loop.ts` + `std_telemetry.ts` 端到端真实编译器闭环**（在临时目录构造含 `Tapestry.toml` 与真实 `.jni` 的模块，调用真实 `compiler/src/jenny.ts`）：
   - **路径 A（编译自愈 + `S2` 纯警告免重跑 + 黑盒续聊转绿）**：第 1 轮返回含静态错误（如缺 `own` `E0201`）代码 → 第 2 轮返回修复错误但含 `W0203` 标量冗余 `own` 警告且逻辑算错隐藏测试的代码（断言未触发第 3 轮编译自愈，直接进入揭盲测试并收到零泄题 `断言 #1（被测函数 ...）：fail`）→ 第 3 轮（黑盒续聊轮，`blindHealUsed = 1`）返回正确实现 → 最终 `status === "PASSED"`；
   - **路径 B（`Q1` `report_issue` 诚实中止）**：模型返回 `CONTRACT_CONFLICT` → 立即返回 `status === "REPORTED_ISSUE"`，`.jni` 完整还原且工作区无残留 `.jn`；
   - **路径 C（`FC-3` 异常中断原位恢复铁锁）**：在编译自愈中途令模型传输抛异常中断 → 断言原位 `<mod>.jni` 已被 `finally` 100% 恢复至原版字节（含全部 `jenny_test` 段，SHA-256 完全一致）；
   - **路径 D（`S1` 影子矩阵静态+功能双跑与主产物零污染）**：同时配置 2 个影子模型（影子 1 首稿全过，影子 2 首稿编译错、次稿编译过但揭盲失败）→ 断言 `attempts.jsonl`、`snapshots/`、`conversations/` 与 `summarizeCoderMetrics` 的 `staticPassAt1` / `functionalPassAt1` 完全准确，且运行结束后主编码器 `<mod>.jn` 与原版 `<mod>.jni` 的 SHA-256 零漂移。

## 3. 不做什么

- 不修改任何既有仓库文件（零修改 `types.ts`、`state_machine.ts`、`gates.ts`、`prompts.ts`、`orchestrator.ts`、`compiler/`、`library/`）。
- 不实现 `export-corpus` CLI 子命令与 `batch_ai_metrics.md` 渲染器（归下一单 `Orch-Std-3` 消费本单 `std_telemetry.ts` 完成）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 发现必须改动 `types.ts`、`context_packer.ts` 或 `compiler/` 既有契约才能完成上述闭环时，停下说明原因请用户拍板，不得擅改既有文件。

## 5. 完成标准

1. **类型检查与单测全绿**：
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` `0` 错误；
   - `node tools/tests/orch_std_2b_loop_test.ts` 在当前平台原生一键全绿，且 `orch_std_1_schema_test.ts`、`context_packer_test.ts`、`tickets_parse_test.ts`、`ledger_seq_test.ts` 全部通过。
2. **撤回变异自检**：在系统临时副本至少做 3 刀撤回变异（如撤回 `withStrippedJniInPlace` 的 `finally` 恢复、撤回 `EndpointSerialQueue` 串行锁、撤回 `batchAllowedApiHosts` 运行期复核）确认单测全部精准变红。
3. **仓库门禁**：
   - `git diff --name-status develop` 仅含本单新建的 4 个代码/测试文件、本交接单与本单任务日志；
   - `node tools/preflight.ts --task T-20261201-orch-std-2b-chat-loop-telemetry --base develop --skip-impact --skip-census` 退出码 `0`。
4. **闭环**：补全 `docs/log/tasks/T-20261201-orch-std-2b-chat-loop-telemetry.md`（含 `## 需留意事项（告知）` 与 `## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），提交至分支 `T-20261201-orch-std-2b-chat-loop-telemetry`（不推送），报请独立验收。

---

## 完成情况汇总

- **执行 Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **分支与提交：** 分支 `T-20261201-orch-std-2b-chat-loop-telemetry`（独立 worktree，基于 `develop @ 5a59e62f`，未推送），实现提交 `cab70c23`，任务日志 [`docs/log/tasks/T-20261201-orch-std-2b-chat-loop-telemetry.md`](../log/tasks/T-20261201-orch-std-2b-chat-loop-telemetry.md)。
- **交付产物（零修改既有文件）：**
  - [`tools/orchestrator/runner_chat.ts`](../../tools/orchestrator/runner_chat.ts)（1069 行）：`PackedCoderSession`、`EndpointSerialQueue`、`BatchCostTracker`、`extractBatchAllowedApiHosts` / `validateRuntimeOpenAiEndpoint`（批次级 `FC-6` 白名单）、`normalizeChatUsage`（四厂商 Usage/Cache 归一）、零依赖 `createOpenAiChatSession`（429/502-504/网络瞬断退避重试、密钥脱敏）、`createCliChatSession`（`agy`/`claude` 仓外空目录 `cwd` 硬断言、不传 `--json-schema`、`--conversation`/`--resume` 续聊与资源清理）。
  - [`tools/orchestrator/std_telemetry.ts`](../../tools/orchestrator/std_telemetry.ts)（440 行）：`.orchestrator/std_runs/<batchId>/<taskId>/` 脱敏落盘（`attempts.jsonl`、`snapshots/`、`conversations/`）、`readTaskAttempts`、`detectDeprecatedSyntaxHallucination`（7 类废止语法扫描，跳过注释与字面量）、`summarizeCoderMetrics`（静态/功能 Pass@1、缓存命中率与费用聚合）。
  - [`tools/orchestrator/compiler_loop.ts`](../../tools/orchestrator/compiler_loop.ts)（1125 行）：`withStrippedJniInPlace`（`FC-3` `try ... finally` 字节还原 + SHA-256 断言）与 `runPackedModuleCodingLoop`（`FC-1` 校验、`S2` 纯警告免重跑、`Q1` `report_issue` 诚实中止、`Q3` 零泄题黑盒续聊、`S1` 影子矩阵双跑与主产物恢复铁锁）。
  - [`tools/tests/orch_std_2b_loop_test.ts`](../../tools/tests/orch_std_2b_loop_test.ts)（1577 行）：70 项原生跨平台单测（含真实 `compiler/src/jenny.ts` 路径 A/B/C/D 及 `4E` 对抗防线）。
- **提交态实测（隔离临时导出副本）：**
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：`0` 错误（退出码 `0`）；
  - `orch_std_2b_loop_test.ts`：**`70 / 70` 通过**；`orch_std_1_schema_test.ts`：`47 / 47` 通过；`context_packer_test.ts`：`64 / 64` 通过；`tickets_parse_test.ts`：`17 / 17` 通过；`ledger_seq_test.ts`：`14 / 14` 通过；
  - 撤回变异自检（4 刀）：`M1_FC3_skip_jni_restore`、`M2_S5_disable_serial_queue`、`M3_FC6_skip_host_allowlist`、`M4_S2_warn_triggers_compile_heal` **4 / 4 全部击杀（KILLED）**；
  - 修法性质：根本解决（0 补丁、0 临时措施、`// TEMP` 为 `0`）。
- **未做（归下游 `Orch-Std-3`）：** 状态机合拢、`export-corpus` CLI 子命令与 `batch_ai_metrics.md` 渲染器。

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** agy-acceptance，2026-12-01
- **依据：** 隔离克隆副本实测 `tsc` `0` 错误、`orch_std_2b_loop_test.ts` `70/70`、关联套件（`47/47`、`64/64`、`17/17`、`14/14`）、`regress --catalog` `309/309`、`preflight.ts` 退出码 `0` 及撤回变异 `M1`～`M5` `5/5` 全部击杀，五维留出探针 `H01`～`H03`、`H05`～`H08` 通过；但盲测探针 `H04` 与 `H09` 检出两处本单局部缺陷：① `R1`（`H04`）：`std_telemetry.ts` 的 `detectDeprecatedSyntaxHallucination` 用裸 `/=>/` 将现行规范与 `SKILL.md` 明确示范的合法单行表达式闭包（`fn(x: i64) -> i64 => x + 1`）100% 误判为废止语法幻觉（污染 `shrFirstDraftHit`），且手写 `stripCommentsAndStringsForShr` 将块注释做成嵌套深度计数，与 `compiler/src/frontend/lexer.ts:237` 首个 `*/` 闭合规则分叉导致注释后废止语法漏检；② `R2`（`H09`）：`runner_chat.ts` 的 `parsePackedCliOutput` 未检查 CLI JSON 信封的 `is_error: true` 标志，当 `claude`/`agy` 返回错误信封且退出码为 `0` 时误判为 `ok: true` 模型回复，污染 `conversations/` 并在 `compiler_loop.ts` 中误走 `malformed` 分支空转耗尽全部 `compileHealUsed` 配额。请按验收报告 [`docs/tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance.md`](../tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance.md) §5 必改清单 `R1`～`R2` 在原分支完成 1 轮局部返工。

---

## 完成情况汇总（返工第 1 轮）

- **执行 Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **返工实现提交：** `b336b0c3`（原分支 `T-20261201-orch-std-2b-chat-loop-telemetry`，零修改任何既有仓库文件），详见任务日志 [`docs/log/tasks/T-20261201-orch-std-2b-chat-loop-telemetry.md`](../log/tasks/T-20261201-orch-std-2b-chat-loop-telemetry.md)「返工第 1 轮」。
- **关闭发现（均为根本解决）：**
  1. **`R1`（`H04`）**：删除 `std_telemetry.ts` 手写词法剥离器与裸 `/=>/` 正则，直接复用 `compiler/src/frontend/lexer.ts` `lex()` 词法真值源（100% 对齐非嵌套块注释与品牌移除诊断），并按现行 `ClosureExpr` 文法精确区分合法单行闭包 `=>` 与非法 `=>`（含 `match =>`、具名函数 `=>`、返回 `fn` 类型的具名函数 `=>` 与 JS 箭头 `=>`）。
  2. **`R2`（`H09`）**：`runner_chat.ts` `parsePackedCliOutput` 优先检测 `is_error: true` 与显式 `error` 字段错误信封，返回 `ok: false, replyText: ""`（保留 `usage`/`costUsd`/`modelVersion` 记账并对错误信息执行 `Bearer` 脱敏）；`createCliChatSession` 仅在 `spawned.code === 0 && parsed.ok` 时更新续聊 `sessionId`，杜绝错误会话污染与 `malformed` 空转。
- **提交态实测（隔离临时克隆副本）：**
  - `tsc -p tools/tsconfig.json --noEmit`：`0` 错误（退出码 `0`）；
  - `orch_std_2b_loop_test.ts`：**`77 / 77` 通过**（含 `2.7j`～`2.7l`、`3.9`～`3.11`、`4E.5` 新增 7 项回归锁）；关联单测 `47/47`、`64/64`、`17/17`、`14/14` 全绿；
  - 撤回变异 `M1`～`M6`：**`6 / 6` 全部击杀（KILLED）**；
  - `node tools/preflight.ts --task T-20261201-orch-std-2b-chat-loop-telemetry --base develop --skip-impact --skip-census` 退出码 `0`。

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-12-01
- **依据：** 隔离克隆副本实测 `tsc` `0` 错误、`orch_std_2b_loop_test.ts` `77/77`、关联套件（`47/47`、`64/64`、`17/17`、`14/14`）、`regress --catalog` `309/309`、`preflight.ts` 退出码 `0`；首轮必改项 `R1`（`std_telemetry.ts` 复用编译器 `lexer.ts` 词法真值源并按 `ClosureExpr` 文法精确区分合法单行闭包 `=>` 与非法 `=>`）与 `R2`（`runner_chat.ts` 识别 CLI `is_error: true` / `error` 错误信封、保留费用记账、防 `sessionId` 污染与 `Bearer` 脱敏）均按根本方案闭环；首轮 + 二轮共 12 组独立留出探针 `H01`～`H12`（含真实 `library/std` 包身份与 CRLF 还原、复杂闭包返回规格、具名函数返回 `fn` 类型非法 `=>`、CLI 错误信封防空转）`12/12` 全过，7 刀撤回变异 `M1`～`M7` `7/7` 精准击杀。详见复核报告 [`docs/tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance_rework.md`](../tests/2026-12-01_orch_std_2b_chat_loop_telemetry_acceptance_rework.md)。


