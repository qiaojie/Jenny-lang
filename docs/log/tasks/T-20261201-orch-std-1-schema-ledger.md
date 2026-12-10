# T-20261201-orch-std-1-schema-ledger：`Orch-Std-1` 编排器 `std_factory` Schema、单一真值源写规则与 `ai_friction.md` 台账底座

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261201-orch-std-1-schema-ledger.md`](../../handoff/T-20261201-orch-std-1-schema-ledger.md)、[`docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.1、§2.2、§2.5、§4.2、§5
- **分支和起点：** `T-20261201-orch-std-1-schema-ledger`（基于 `develop` @ `68f452cc`，独立 worktree）

## 做了什么

1. **扩充 `tools/orchestrator/types.ts` Schema、校验与回执字段**（同步补齐 `plan_sync.ts` `STAGE_LABEL`、`state_machine.ts` `callAgent` `cli: AgentCli` 与 `store.ts` `VALID_STATES` 类型对齐）：
   - `FLOW_STATES` 在 `PREPARE` 之后、`STEP0_IMPL` 之前增补 `"DESIGNING"`、`"BLUEPRINT_REVIEW"`；`OPTION_NEXT_STAGES` 增补 `"DESIGNING"`、`"BLUEPRINT_REVIEW"`；
   - 导出 `WorkflowKind = "compiler" | "std_factory"`、`AgentCli = "agy" | "claude" | "openai-chat"`、`SkillPrefixTier = "full_skill" | "syntax_card"`、`ShadowCoderSpec`、`FrictionCategory`（五向归因）与 `FrictionItem`，并在 `AgentReceipt`、`AGENT_RECEIPT_SCHEMA`、`normalizeReceipt` 上增补可选 `friction_items` 与 `rework_target`；
   - 扩充 `BatchSpec`（`workflow?: WorkflowKind`，规整后默认 `"compiler"`）、`BatchDefaults` 与 `TaskSpec`（含 `override` 同口径校验）；
   - `validateBatchSpec` 严格分流：显式 `"pkg_factory"` 或未知值明确拒绝；`"compiler"` 全部校验、默认参数与行为保持 100% 零变化；`"std_factory"` 下强制校验 `target_module`（`library/std/` 前缀、无 `.jni`/`.jn` 后缀、无 `..`/反斜杠/首尾空白）、递归拦截明文密钥键名与疑似密钥字面量、校验 `*_api_key_env`、校验 `api_base_url`（仅本机回环默认放行，非回环外部域名须命中 `defaults.allowed_api_hosts`、禁内嵌凭证）与全部数值边界；
   - `resolveModelEffort` 支持 `cli === "openai-chat"`（去空白保留 `model` 与可选小写 `effort`）。
2. **扩充 `tools/orchestrator/store.ts` 异构模型预警（`S6`）**：
   - 新增 `modelFamilyOf` 并在 `validateBatchWarnings` 中检测 `std_factory` 任务生效的设计线与验收线是否落入同一模型族，命中时输出非阻断 `[WARN]`。
3. **扩充 `tools/orchestrator/accept_rules.ts` `DESIGNING` 写范围单一真值源（`R7`）**：
   - 新增并导出 `StdDesignWriteRule`、`STD_DESIGN_WRITE_RULES`、`StdDesignCheckCtx`、`classifyStdDesignPath`、`checkStdDesignChange`、`renderStdDesignWriteRules`，仅放行 `<targetModule>.jni`、`library/std/Tapestry.toml`（仅修改）、`library/std/CHECKLIST.md` / `library/std/**/CHECKLIST.md`、`docs/log/tasks/<taskId>.md` 四类路径且禁删除，明确拦截 `.jn`、`compiler/`、`formal/`、`docs/design/specs/` 与其他模块 `.jni`；既有验收写规则签名与行为零变化。
4. **建立 `docs/ledger/ai_friction.md` 并登记 `api-code`**：
   - 新建 7 列卡片式台账 [`docs/ledger/ai_friction.md`](../../ledger/ai_friction.md)（初始 0 条，卷首占位写法规避 `ledger_seq.ts` 误匹配）并在 [`docs/ledger/README.md`](../../ledger/README.md) §1 登记 `AFxx`；
   - 在 [`docs/rules/agent_collaboration.md`](../../rules/agent_collaboration.md) §1 新增 `api-code` Agent 标识。
5. **单元测试**：
   - 新建 [`tools/tests/orch_std_1_schema_test.ts`](../../../tools/tests/orch_std_1_schema_test.ts)，覆盖交接单 §2.5 全部 7 类场景与边界反例。

## 提交

- `45c8dac6`：`[agy-code] feat(tools): Orch-Std-1 编排器 std_factory Schema、外发域名白名单、DESIGNING 写范围守卫与 ai_friction 台账底座——tools 类型检查 0 错误、orch_std_1_schema_test 47/47、ledger_seq_test 14/14、四大真值源零漂移、真实 CLI validate 验证通过`
- 本任务日志与交接单完成情况汇总随后续 `docs(tasks)` 提交落盘（查询：`git log --grep='^Task: T-20261201-orch-std-1-schema-ledger'`）。

## 验证

- **类型检查**：`npm --prefix tools run typecheck`（`tsc -p tools/tsconfig.json`）`0` 错误；
- **新增单测**：`node tools/tests/orch_std_1_schema_test.ts` 通过 `47 / 47` 条断言（失败 `0`）；
- **既有单测（Windows 本机实测）**：
  - `node tools/tests/ledger_seq_test.ts`：`14 / 14` 通过（失败 `0`）；
  - `node tools/tests/orchestrator_v1_1_test.ts`：`206 / 211` 通过，5 条失败均为既有测试在 Windows 下的 POSIX 平台特异问题（1 条 `claudeTranscriptPath` 断言 `/` 路径编码，4 条软超时用例使用无后缀 `#!/bin/sh` fake CLI）；
  - `node tools/tests/orchestrator_v1_test.ts`：`[1]`（12/12）、`[T]`（4/4）、`[2]`（19/20，1 条 Windows 反斜杠正则）、`[3]`（10/10）、`[4]` 前 9 条通过，随后在 `[4]` 构造无后缀 `#!/bin/sh` fake CLI 处因 Windows 无法直接 `spawn` 中止；
  - `node tools/tests/preflight_hooks_tickets_test.ts`：`[0]`（19/19）、`[基线]`（6/6）、`[1]`（3/3）、`[2]`（6/6）、`[3]`（12/12）、`[4]`（4/4）、`[5]`（15/15）、`[7]` 台账只追加（22/22）均通过；`[6]`/`[8]` 因 `preflight.ts` `exportRev` 调 MSYS GNU `tar` 遇 Windows `C:\` 盘符路径报错而中止；
- **真实 CLI 入口验证**：
  - `node tools/orchestrator.ts validate B-20261201-s2-6-1-neutral-layer`：退出码 `0`；
  - 独立临时仓库夹具实跑 `node tools/orchestrator.ts validate`：合法 `std_factory`（设计/验收同为 `claude` 族）退出码 `0` 且输出 `[WARN]`；未授权外部域名 `https://api.openai.com/v1` 退出码 `1` 并点名 `defaults.allowed_api_hosts`；临时目录已清理；
- **四大真值源检查**：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 均退出码 `0`（零漂移）；
- **相对链接扫描**：全部新增/修改 `.md` 相对链接 `0` 失效、`0` 本机 `file:` 链接；
- **提交态预检**：`node tools/preflight.ts --task T-20261201-orch-std-1-schema-ledger --base develop --skip-impact --skip-census`（含第 7 项台账只追加检查 `PASS`）待本 `docs(tasks)` 提交后实测复核。

## 没做 / 交接

- 按交接单 §3 边界：未实现上下文打包、对话执行器、状态机流转或 `export-corpus`（归 `Orch-Std-2a`/`2b`/`3`），未修改 `compiler/`、`library/`、`formal/`、语言规范或 `docs/design/tools/agent_orchestrator_design.md`。
- 移交 `claude-acceptance` 在独立导出副本（Linux 环境）复跑完整 `orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`、`ledger_seq_test.ts`、`orch_std_1_schema_test.ts` 与 `preflight` 进行独立验收。

## 需留意事项（告知）

- 扩充 `FLOW_STATES` 与 `AgentCli` 后，同步补齐了 `tools/orchestrator/plan_sync.ts` 的 `STAGE_LABEL`（新增 `DESIGNING`、`BLUEPRINT_REVIEW` 标签）、`tools/orchestrator/store.ts` 的 `VALID_STATES`（改为直接引用 `TASK_STATES`）与 `tools/orchestrator/state_machine.ts` 的 `callAgent` `cli` 参数类型（改为 `AgentCli`），以维持 `tools` 严格类型检查零错误，不改变任何既有运行时逻辑。
- Windows 主机下 `orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts` 中涉及 `#!/bin/sh` 无扩展名 fake CLI、POSIX `/` 路径编码与 MSYS `tar` 盘符路径的少数既有断言受平台限制无法在 Windows 原生全绿（与本单改动无关），请 `claude-acceptance` 在 Linux 远程会话机上全量复测锁死 100% 通过。

## 流程摩擦

- Windows 本机默认 `PATH` 中 `C:\Windows\System32\bash.exe`（WSL）优先于 Git Bash，且 MSYS GNU `tar` 将 `C:\...` 盘符识别为远程主机导致 `preflight.ts` `exportRev` 在 Windows 跑测试报错，同时既有编排器单测构造了无扩展名 `#!/bin/sh` 假脚本在 Windows 无法直接 `spawn`；本次未越界修改 `preflight.ts` / `runner_local.ts` 或既有测试，仅作实测记录并交 Linux 验收环境复核。
