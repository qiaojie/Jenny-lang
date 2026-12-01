# T-20261201-orch-std-2b-chat-loop-telemetry：`Orch-Std-2b` 纯对话执行器、Worktree 原位脱敏自愈环与遥测采集底座

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **实现提交：** `cab70c23`（分支 `T-20261201-orch-std-2b-chat-loop-telemetry`，独立 worktree `F:/projects/.worktrees/jenny/T-20261201-orch-std-2b-chat-loop-telemetry`，起点 `develop @ 5a59e62f`）
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/2026-11-28_orchestrator_std_extension_plan.md)（v3 定稿）§1.2、§2.1、§2.3.2、§4.1～§4.2 `Orch-Std-2b`、§5 `FC-3`、`FC-4`、`FC-6`；上位语料契约 [`2026-11-28_ai_model_training_master_plan.md`](../../plan/2026-11-28_ai_model_training_master_plan.md) §2、§4.1
- **交接单：** [`T-20261201-orch-std-2b-chat-loop-telemetry.md`](../../handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md)

## 短计划（G0 / G1）

- **目标**：新建零第三方依赖、严格兼容 `tools/tsconfig.json`（`strict`、`erasableSyntaxOnly`、`verbatimModuleSyntax`）的 3 个纯工具模块与 1 个跨平台单测，零修改任何既有仓库文件：
  1. [`tools/orchestrator/runner_chat.ts`](../../../tools/orchestrator/runner_chat.ts)：`PackedCoderSession`、`EndpointSerialQueue`（同端点 FIFO 串行 / 跨端点并发）、`BatchCostTracker`（`max_batch_cost_usd` 预算熔断）、`extractBatchAllowedApiHosts` + `validateRuntimeOpenAiEndpoint`（批次级 `FC-6` 外发白名单二次复核，禁读被 `task.override` 遮蔽的 `effectiveDefaults`）、`normalizeChatUsage`（OpenAI / DeepSeek / Anthropic / Ollama 四厂商 Token & 缓存归一）、`createOpenAiChatSession`（零依赖原生 `fetch`、429 `Retry-After` / 502-504 / 网络瞬断指数退避、4xx/500 立即失败与 Bearer 密钥脱敏）、`createCliChatSession`（`agy` / `claude` 仓外空临时目录 `cwd` 硬断言、不传 `--json-schema`、`--conversation` / `--resume` 续聊与 `close()` 清理）。
  2. [`tools/orchestrator/std_telemetry.ts`](../../../tools/orchestrator/std_telemetry.ts)：`.orchestrator/std_runs/<batchId>/<taskId>/` 目录契约（`attempts.jsonl` 经 `redactDeep` 脱敏逐行追加、`snapshots/<safe_coder_label>/seq_NNN.jn`、`conversations/<safe_coder_label>.json` 原子写入）、`readTaskAttempts`、`detectDeprecatedSyntaxHallucination`（跳过 `//` / `/* */` 注释与字符串/字符字面量检测 7 类废止语法幻觉）、`summarizeCoderMetrics`（精确计算 `staticPassAt1` / `functionalPassAt1` / `finalStaticPass` / `finalFunctionalPass` / `cacheHitRate` 等）。
  3. [`tools/orchestrator/compiler_loop.ts`](../../../tools/orchestrator/compiler_loop.ts)：`withStrippedJniInPlace`（`FC-3` 原位脱敏 `try ... finally` 字节还原 + SHA-256 硬断言）与 `runPackedModuleCodingLoop`（`FC-1` 前置校验、按 `prefixTier` 复用上下文包、`S2` 仅 `errorCount > 0` 触发编译自愈而纯警告直接放行、`Q1` `report_issue` 诚实中止与初始 `.jn` 还原、`Q3` 还原原版 `.jni` 后实跑 `jenny run --strict-handles --json` 并仅透传零泄题黑盒摘要续聊、`S1` 影子矩阵静态+揭盲双跑及外层 `finally` 主产物 SHA-256 零漂移铁锁）。
  4. [`tools/tests/orch_std_2b_loop_test.ts`](../../../tools/tests/orch_std_2b_loop_test.ts)：100% 原生跨平台单测（纯 `process.execPath` 启动 Node，零 `/bin/sh` / `bash` / `tar` / 外网依赖）。
- **不做**：不修改任何既有文件（零修改 `types.ts`、`context_packer.ts`、`state_machine.ts`、`gates.ts`、`prompts.ts`、`orchestrator.ts`、`compiler/`、`library/`）；不实现 `export-corpus` CLI 与 `batch_ai_metrics.md` 渲染器（归下游 `Orch-Std-3`）。
- **G0 基线实测**：
  - `develop @ 5a59e62f`，独立 worktree 干净；
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 退出码 `0`；
  - `orch_std_1_schema_test.ts`（`47/47`）与 `context_packer_test.ts`（`64/64`）全绿。

## 过程记录（G2 / G3）

- **G2 先红**：先写入 3 个模块的严格类型占位桩与 62 项测试断言的 `tools/tests/orch_std_2b_loop_test.ts`，实测 `tsc` 退出码 `0`、单测退出码 `1`（7 大组全部跑红，3 通过 / 8 失败）。
- **G3 实现**：
  - 完成 `runner_chat.ts`（1069 行）、`std_telemetry.ts`（440 行）、`compiler_loop.ts`（1125 行）并扩充对抗单测至 70 项断言（`orch_std_2b_loop_test.ts`，1577 行）；
  - 首轮自测中捕获 `4A.5`：`buildBlindHealPrompt` 指导句曾含字面量 `` `.jni` ``，随即收紧措辞移除 `.jni` 后缀片段，使整段黑盒续聊提示完全无 `.jni` 路径或后缀痕迹；
  - 补充 `4E` 组与多项边界对抗测试：队列异常后防死锁（`1.6`）、`[::1]` / `127.0.0.2` / `127.0.0.1.evil.com` / `?api_key=` 查询串走私拦截（`2.2e`）、网络瞬断退避重试（`2.4d`）、Anthropic 并列缓存口径 `cacheHitRate <= 1.0`（`3.8`）、`FC-1` 空壳 `.jni` 拦截（`4E.1`）、默认 OpenAI 会话按批次级白名单拦截（`4E.2`）、影子崩溃后外层 `finally` 还原主 `.jn` 与 `.jni`（`4E.3`）、次轮 `report_issue` 清理首轮临时 `.jn`（`4E.4`）。
- **修法性质**：**根本解决**（纯新增 3 个单一职责模块，零平行实现、零旁注表、零 `// TEMP`；不涉及 `compiler/src/` 语义通道，不适用 `patch_census`）。

## 验证（G4 提交态自检）

全部实测在从提交 `cab70c23` 导出的独立临时克隆副本上执行（测完已销毁，工作区零污染）：

- **类型检查**：`node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` → **`0` 错误**（退出码 `0`）。
- **本单跨平台单测**：`node tools/tests/orch_std_2b_loop_test.ts` → **`70 / 70` 通过**（失败 `0`，退出码 `0`，Windows 原生一键全绿）。
- **关联工具单测**：
  - `node tools/tests/orch_std_1_schema_test.ts` → **`47 / 47` 通过**（退出码 `0`）；
  - `node tools/tests/context_packer_test.ts` → **`64 / 64` 通过**（退出码 `0`）；
  - `node tools/tests/tickets_parse_test.ts` → **`17 / 17` 通过**（退出码 `0`）；
  - `node tools/tests/ledger_seq_test.ts` → **`14 / 14` 通过**（退出码 `0`）。
- **撤回变异实验（独立导出副本上执行，4/4 全部击杀 KILLED）**：
  1. `M1_FC3_skip_jni_restore`（撤回 `withStrippedJniInPlace` `finally` 写回原版 `.jni` 与 SHA-256 校验）→ `exit=1`（`4A` / `4B.2` / `4C` 失败）；
  2. `M2_S5_disable_serial_queue`（撤回 `EndpointSerialQueue.enqueue` 中的 `await prev` 串行锁）→ `exit=1`（`1.3` 并发度超 1 失败）；
  3. `M3_FC6_skip_host_allowlist`（撤回 `validateRuntimeOpenAiEndpoint` 批次级白名单判断）→ `exit=1`（`2.1c` / `2.1d` / `4E.2` 失败）；
  4. `M4_S2_warn_triggers_compile_heal`（将 `staticPassed` 改为要求 `warningCount === 0`，令纯警告也触发编译自愈）→ `exit=1`（`4A.3` / `4A.5` / `4A.8` / `4A.9` 失败）。
- **仓库门禁**：`git diff --name-status develop` 核对仅含本单新建的 4 个代码/测试文件、交接单与本任务日志；`node tools/preflight.ts --task T-20261201-orch-std-2b-chat-loop-telemetry --base develop --skip-impact --skip-census` 在文档提交后复核退出码 `0`。

## 没做 / 交接

- **实现提交**：`cab70c23`（新建 `runner_chat.ts`、`std_telemetry.ts`、`compiler_loop.ts`、`orch_std_2b_loop_test.ts`，零修改既有文件）。
- **未做（按单边界划归下游 `Orch-Std-3`）**：状态机合拢（`state_machine.ts` / `gates.ts` / `prompts.ts` / `plan_sync.ts`）、`export-corpus` CLI 子命令与 `batch_ai_metrics.md` 渲染器。
- **G5 移交**：提交至分支 `T-20261201-orch-std-2b-chat-loop-telemetry`（未推送），报请 `claude-acceptance` 独立验收。

## 需留意事项（告知）

1. **下游 `Orch-Std-3` 调用 `runPackedModuleCodingLoop` 时请严格使用 `extractBatchAllowedApiHosts(batchSpec)` 传入 `batchAllowedApiHosts`**，切勿从 `effectiveDefaults(batchSpec, task)` 取值，以维持 `FC-6` 批次级白名单单一真值源。
2. **`compiler_loop.ts` 的默认编译器入口解析顺序**：优先定位 `<worktreePath>/compiler/src/jenny.ts`（确保在真实任务 worktree 中严格保留 `package.ts` 的 `STD_PKG_ID = "std"` 包身份），其次回退到 `<repoRoot>/compiler/src/jenny.ts` 与相对 `import.meta.dirname` 的主仓编译器（支持轻量级临时目录单测），均找不到时失败关闭抛错。
3. **`summarizeCoderMetrics` 对 Anthropic 并列缓存口径的兼容**：`effectivePromptTokens()` 同时兼容 OpenAI/DeepSeek（`input_tokens` 已包含 `cached_tokens`）与 Anthropic（`input_tokens` 不含 `cache_read_input_tokens` / `cache_creation_input_tokens`），确保跨厂商对比时 `cacheHitRate` 始终落在 `[0, 1]`。

## 流程摩擦

- 无（本单全程零依赖 `/bin/sh` / `bash` / `tar`，在 Windows 原生环境与独立 worktree 下顺利闭环）。
