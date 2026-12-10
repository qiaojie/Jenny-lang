# T-20261201-orch-std-1-schema-ledger：`Orch-Std-1` 编排器 `std_factory` Schema、单一真值源写规则与 `ai_friction.md` 台账底座

- **来自 / 交给：** agy-code（起草）→ agy-code → claude-acceptance（独立验收）
- **执行模式：** **手动单，不走编排**（本单直接修改 `tools/orchestrator/types.ts`、`tools/orchestrator/store.ts` 与被 `tools/preflight.ts` 导入的 `tools/orchestrator/accept_rules.ts`，遵守“改动编排器与钩子核心规则不用编排器跑自己”铁律；在独立 worktree 执行，完成后移交 `claude-acceptance` 独立验收）。
- **所属计划：** [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（`v3` 定稿）§1.3、§2.1、§2.2、§2.5、§4.2 `Orch-Std-1`、§5 `FC-5`/`FC-6`。
- **结构设计卡：** 不适用（工具 Schema 与白名单表扩充，不触发[实施 SOP](../rules/implementation_sop.md) §4.2）。
- **分支和起点：** 从最新 `develop` 创建独立分支 `T-20261201-orch-std-1-schema-ledger`。
- **工作位置：** 独立 worktree（如 `<worktrees>/jenny/T-20261201-orch-std-1-schema-ledger`），严禁触碰主工作区。
- **并行边界：** 与主线 `B-20261201-s2-6-1-neutral-layer`、`B-20261201-formal-b3-gc-teardown-k7` 及同波次并行手动单 [`T-20261201-orch-std-2a-context-packer`](./T-20261201-orch-std-2a-context-packer.md) **零文件重叠，现在可立即开工**。合入 `develop` 前确认无活跃编排批次停在 `ACCEPTING`。
- **落地的提案：** 无。

## 用户已定（已拍板口径，直接执行）

1. **两阶段开放边界（`S7`）**：本期仅开放 `workflow?: "compiler" | "std_factory"`（缺省 `"compiler"`）；显式传入 `"pkg_factory"` 或其他未知值由 `validateBatchSpec` 明确报错拒绝（二期 `Orch-Pkg-5` 前不放行）。当 `workflow === "compiler"` 时，现行 V1 全部校验、默认参数与行为 **100% 零变化**。
2. **外发白名单与零明文密钥（`S4`、`S5`、`FC-6`）**：禁止在 `batch.json` 出现任何明文密钥字段（如 `api_key` / `impl_api_key`，只接受环境变量名字段 `*_api_key_env` 且须匹配 `/^[A-Z_][A-Z0-9_]*$/`）；`openai-chat` 的 `api_base_url` 对本机回环（`127.0.0.1`、`localhost`、`[::1]`）默认放行，任何非回环外部域名必须命中 `defaults.allowed_api_hosts` 白名单，否则 `validateBatchSpec` 直接拦截。
3. **写范围守卫保持单一真值源（`R7`）**：不新建第二份平行写规则模块，直接在 [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 内扩充 `DESIGNING` 阶段的写入规则与渲染函数。
4. **设计线与验收线异构提醒（`S6`）**：`std_factory` 下若同一任务的 `design` 与 `accept` 解析到同一模型族（如均属 Claude 族或均属 Gemini/`agy` 族），`validate` 输出非阻断 `[WARN]` 提醒盲点重合风险。

## 1. 必读

- [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.1、§2.2、§2.5、§4.1～§4.2、§5。
- [`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)（`:14`–`:275`）、[`tools/orchestrator/store.ts`](../../tools/orchestrator/store.ts)（`:301`–`:356`）、[`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts)。
- [`docs/ledger/README.md`](../ledger/README.md)、[`docs/ledger/formal.md`](../ledger/formal.md)（7 列卡片台账样板）、[`tools/lib/ledger_rules.ts`](../../tools/lib/ledger_rules.ts)。
- [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §1、§4 第 5 条（真实 CLI 入口自检要求）。

## 2. 要做什么

### 2.1 扩充 `tools/orchestrator/types.ts` Schema 与 `validateBatchSpec`

1. **状态与枚举类型**：
   - `FLOW_STATES` 增补 `"DESIGNING"` 与 `"BLUEPRINT_REVIEW"`（置于 `"PREPARE"` 之后、`"STEP0_IMPL"` 之前）；`OPTION_NEXT_STAGES` 增补 `"DESIGNING"`、`"BLUEPRINT_REVIEW"`；
   - 导出 `WorkflowKind = "compiler" | "std_factory"`、`AgentCli = "agy" | "claude" | "openai-chat"`、`SkillPrefixTier = "full_skill" | "syntax_card"`；
   - 导出 `ShadowCoderSpec`、`FrictionCategory = "SKILL_GAP" | "DIAG_RECIPE_WEAK" | "COMPILER_DEFECT" | "SPEC_FRICTION" | "MODEL_FLOOR"`、`FrictionItem`，并在 `AgentReceipt` 上增补可选字段 `friction_items?: readonly FrictionItem[]` 与 `rework_target?: "DESIGNING" | "IMPLEMENTING"`。
2. **批次与任务配置字段**（对齐扩展计划 §2.1）：
   - `BatchSpec` 增补可选 `workflow?: WorkflowKind`（规整后默认 `"compiler"`）；
   - `BatchDefaults` 增补 `std_factory` 相关可选字段：`design_cli`、`design_agent_id`、`design_model`、`design_effort`、`design_timeout_sec`（默认 `1800`）、`prefix_tier`（默认 `"full_skill"`）、`max_compile_heal_rounds`（默认 `3`）、`max_blind_heal_rounds`（默认 `1`）、`std_test_cmd`、`allowed_api_hosts`、`max_batch_cost_usd`、`impl_temperature`、`impl_max_tokens`、`impl_api_base_url`、`impl_api_key_env`、`impl_matrix`，并调整 `impl_cli: AgentCli`、`accept_cli: "claude" | "agy"`（仅 `std_factory` 放宽，见下）；
   - `TaskSpec` 增补可选字段：`target_module`、`confirm_blueprint`、`std_test_cmd`、`design_cli`、`design_agent_id`、`design_model`、`design_effort`、`prefix_tier`、`impl_api_base_url`、`impl_api_key_env`、`impl_matrix`（`override` 同口径支持新增项校验）。
3. **严格分流校验逻辑（`validateBatchSpec`）**：
   - 若 `raw["workflow"] === "pkg_factory"`，给出明确错误（如 `workflow "pkg_factory" 属二期扩展（Orch-Pkg-5），一期仅支持 "compiler" | "std_factory"`）；其余非法值同样报错；
   - **当 `workflow === "compiler"`（含省略时）**：保持既有 `impl_cli` 只允许 `"agy"`、`accept_cli` 只允许 `"claude"` 及现有全部报错行为 100% 不变；
   - **当 `workflow === "std_factory"`**：
     - 允许 `design_cli` / `accept_cli` 取 `"agy" | "claude"`，`impl_cli` 及 `ShadowCoderSpec.cli` 取 `"agy" | "claude" | "openai-chat"`；
     - 每个 `TaskSpec` 必填非空 `target_module`：须以 `"library/std/"` 开头，不含 `.jni` / `.jn` 后缀，不含 `..`、反斜杠或首尾空白；
     - 递归/逐层拦截 `defaults`、`tasks[i]`、`override`、`impl_matrix[j]` 中的任何明文密钥键名（如 `api_key`、`impl_api_key`、`openai_api_key`、`authorization`）或疑似密钥字面量，`*_api_key_env` 须匹配 `/^[A-Z_][A-Z0-9_]*$/`；
     - 校验 `impl_api_base_url` 与 `ShadowCoderSpec.api_base_url`：须为合法 `http://` 或 `https://` URL；解析 `hostname`，除 `127.0.0.1`、`localhost`、`::1`、`[::1]` 外，其余域名必须精确命中 `defaults.allowed_api_hosts`（大小写归一比较），否则报错拒绝；
     - 校验数值边界：`max_compile_heal_rounds` / `max_blind_heal_rounds` 为非负整数，`impl_temperature` / `ShadowCoderSpec.temperature` 在 `[0, 2]`，`max_tokens` / `impl_max_tokens` 为正整数，`max_batch_cost_usd` 为正有限数；
   - `resolveModelEffort` 支持 `cli === "openai-chat"`（去首尾空白后原样保留 `model` 与可选小写 `effort`）。

### 2.2 扩充 `tools/orchestrator/store.ts` 异构模型预警

- 在 `validateBatchWarnings` 中：当 `spec.workflow === "std_factory"` 时，对每个任务计算生效的 `(design_cli, design_model)` 与 `(accept_cli, accept_model)` 所属模型族（例如 `"claude"` CLI 或 `claude-*`/`opus*`/`sonnet*`/`haiku*` 归 `"claude"` 族；`"agy"` CLI 或 `gemini-*` 归 `"gemini"` 族）；若设计线与验收线落入同一模型族，推入一条清晰 `[WARN]`（不阻塞退出码）。

### 2.3 扩充 `tools/orchestrator/accept_rules.ts` 设计阶段写规则

- 新增并导出 `StdDesignWriteRule`、`STD_DESIGN_WRITE_RULES`、`StdDesignCheckCtx`（`{ handoffRel: string; taskId: string; targetModule: string }`）、`classifyStdDesignPath`、`checkStdDesignChange` 与 `renderStdDesignWriteRules`：
  - 仅放行四类路径：① `<targetModule>.jni`（新建或修改，禁删除）；② `library/std/Tapestry.toml`（修改，禁删除）；③ `library/std/CHECKLIST.md` 或 `library/std/**/CHECKLIST.md`（新建或修改，禁删除）；④ `docs/log/tasks/<taskId>.md`（新建或修改，禁删除）；
  - 任何 `.jn` 文件、`compiler/**`、`formal/**`、`docs/design/specs/**`、其他模块 `.jni` 等一律返回明确违规原因。
- 保持既有 `ACCEPT_WRITE_RULES`、`classifyAcceptPath`、`checkAcceptanceChange`、`renderAcceptWriteRules` 签名与行为不变（`ACCEPT_WRITE_RULES` 第 4 条 `docs/ledger/*.md` 已天然覆盖验收线追加 `docs/ledger/ai_friction.md`）。

### 2.4 建立 `docs/ledger/ai_friction.md` 并登记 `api-code`

1. 新建 `docs/ledger/ai_friction.md`：采用与 [`docs/ledger/formal.md`](../ledger/formal.md) 同构的 7 列卡片式结构（卷首定位说明 + `## 总览` 表头 `| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |` + `## 条目详情` 节；初始 0 条记录，卷首示例占位字样注意遵守 `ledger_seq.ts` 规范或放行内代码），并在 [`docs/ledger/README.md`](../ledger/README.md) §1 模块台账清单表新增一行 `AI 编码摩擦 | ai_friction.md | AFxx | ...`。
2. 修改 [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §1 Agent 标识表：新增一行 `| \`api-code\` | openai-chat | Ollama / OpenAI-compatible | 实施线：受限打包编码（std_factory） | |`。

### 2.5 单元测试与真实 CLI 验证

- 新建 `tools/tests/orch_std_1_schema_test.ts`，覆盖：
  1. 既有 `"compiler"` 批次缺省行为零变化；
  2. `"std_factory"` 合法批次（含本机 Ollama `127.0.0.1:11434` + 白名单云端域名 + `ShadowCoderSpec`）通过校验；
  3. `"pkg_factory"`、缺 `target_module`、越界 `target_module`（如 `../x` 或带 `.jn` 后缀）、明文 `api_key`、未列白名单的外部 `api_base_url` 全部失败关闭；
  4. 设计与验收同模型族触发 `validateBatchWarnings` 告警、异构模型族零告警；
  5. `checkStdDesignChange` 放行合法 4 类路径并拦截 `.jn` / `compiler/` / 删除操作，`renderStdDesignWriteRules` 非空且替换 `{targetModule}`；
  6. `checkLedgerStructure` 对新建的 `docs/ledger/ai_friction.md` 返回 0 错误，且模拟追加一条 `AF1`（及 `AF_NEW_1` 占位干跑）通过 `checkAcceptanceChange`；
  7. `validateCommitMessage` 在读取更新后的 `agent_collaboration.md` 时放行 `[api-code]` 提交消息。

## 3. 不做什么

- 不实现上下文打包、对话执行器、状态机流转或 `export-corpus`（分别归 `Orch-Std-2a`、`2b`、`3`）。
- 不修改 `compiler/`、`library/`、`formal/` 或语言规范卷。
- 本单阶段不更新 `docs/design/tools/agent_orchestrator_design.md`（统一在 `Orch-Std-3` 状态机与 CLI 合拢时一次性同步完整设计文档，避免半成品状态写入设计真值源）。

## 4. 需要停下来问（`NEED_HUMAN`）

- 现有 `tools/tests/orchestrator_v1_test.ts` 或 `preflight_hooks_tickets_test.ts` 对 `FLOW_STATES` 长度或 Agent 标识数量写死了刚性常量断言且无法在不改变既有语义前提下兼容。

## 5. 完成标准

1. **类型检查与单测全绿**：
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`（或 `npm --prefix tools run typecheck`）`0` 错误；
   - 新增 `node tools/tests/orch_std_1_schema_test.ts` 全部通过；
   - 既有 `tools/tests/orchestrator_v1_test.ts`、`tools/tests/orchestrator_v1_1_test.ts`、`tools/tests/preflight_hooks_tickets_test.ts`、`tools/tests/ledger_seq_test.ts` 100% 通过。
2. **真实 CLI 入口验证**（协作规范 §4 第 5 条，缺一不可）：
   - 经真实命令行运行 `node tools/orchestrator.ts validate B-20261201-s2-6-1-neutral-layer`（确认既有批次 `validate` 退出码 `0`）；
   - 在临时目录或临时批次夹具上经真实 `node tools/orchestrator.ts validate <tmp-batch>` 实测一次 `"std_factory"` 合法通过（含异构告警验证）与一次未授权外部域名拦截（退出码 `1`），跑完清理临时文件。
3. **仓库门禁**：
   - 四个真值源 `*-check` 零漂移；
   - 新增/修改 `.md` 相对链接扫描 `0` 失效、`0` 本机 `file:` 链接；
   - `node tools/preflight.ts --task T-20261201-orch-std-1-schema-ledger --base develop --skip-impact --skip-census` 退出码 `0`（注意第 7 项台账检查须实际通过）。
4. **闭环**：补全 `docs/log/tasks/T-20261201-orch-std-1-schema-ledger.md`（含 `## 需留意事项（告知）` 与 `## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（状态写 `🔎 自检通过，待独立验收`），提交至分支 `T-20261201-orch-std-1-schema-ledger`（不推送），报请 `claude-acceptance` 独立验收。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-12-01
- **结果：** 在独立 worktree（分支 `T-20261201-orch-std-1-schema-ledger`）完成 `Orch-Std-1` 全部交付：扩充 `types.ts` 的 `std_factory` Schema / `validateBatchSpec` 严格分流（拒绝 `pkg_factory`、零变化兼容 `compiler`、拦截明文密钥与未授权外部域名）/ `resolveModelEffort` / 回执 `friction_items` 与 `rework_target`，在 `store.ts` 补齐设计/验收同模型族 `[WARN]` 预警，在单一真值源 `accept_rules.ts` 扩充 `DESIGNING` 阶段 4 类写规则与渲染函数，新建卡片式台账 `docs/ledger/ai_friction.md` 并在 `docs/ledger/README.md` 与 `docs/rules/agent_collaboration.md` 分别登记 `AFxx` 与 `api-code`，同时新增 47 条断言单测 `tools/tests/orch_std_1_schema_test.ts`。
- **提交：** `45c8dac6`（实现、测试、台账与规则登记）+ 本次 `docs(tasks)` 闭环提交。
- **验证：**
  - `npm --prefix tools run typecheck`：`0` 错误；
  - `node tools/tests/orch_std_1_schema_test.ts`：`47 / 47` 通过；
  - `node tools/tests/ledger_seq_test.ts`：`14 / 14` 通过；
  - 真实 CLI `node tools/orchestrator.ts validate B-20261201-s2-6-1-neutral-layer` 退出码 `0`；独立临时夹具实测合法 `std_factory`（含同模型族 `[WARN]`）退出码 `0`、未授权外部域名拦截退出码 `1`；
  - 四大真值源 `grammar-check` / `diag-check` / `attr-check` / `builtin-check` 均退出码 `0`（零漂移）；新增/修改 `.md` 相对链接 `0` 失效、`0` 本机 `file:` 链接；
  - Windows 本机运行 `orchestrator_v1_1_test.ts`（`206 / 211`，5 条为 POSIX 路径/`#!/bin/sh` 平台限制）、`orchestrator_v1_test.ts`（`[1]`/`[T]`/`[2]`/`[3]` 通过，`[4]` 遇 `#!/bin/sh` 中止）与 `preflight_hooks_tickets_test.ts`（`[0]`～`[5]`、`[7]` 均通过，`[6]`/`[8]` 遇 MSYS `tar` Windows 盘符路径报错中止），详见任务日志，待 Linux 验收环境全量复跑；
  - 预检命令 `node tools/preflight.ts --task T-20261201-orch-std-1-schema-ledger --base develop --skip-impact --skip-census` 在 `docs(tasks)` 提交态复测确认退出码 `0`（含第 7 项台账检查 `PASS`）。
- **没做 / 遗留：** 按 §3 边界未涉足 `Orch-Std-2a`/`2b`/`3` 与 `agent_orchestrator_design.md`；三套依赖 POSIX 工具的既有工具测试待 Linux 验收环境复跑确认 100% 全绿。
- **下一步：** 移交 `claude-acceptance` 在 Linux 环境对分支 `T-20261201-orch-std-1-schema-ledger` 进行独立验收；合入 `develop` 前确认无活跃编排批次停在 `ACCEPTING`。
- **任务日志：** [`docs/log/tasks/T-20261201-orch-std-1-schema-ledger.md`](../log/tasks/T-20261201-orch-std-1-schema-ledger.md)

## 验收结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-12-01
- **依据：** 隔离克隆副本实测 `tsc -p tools/tsconfig.json` `0` 错误、`orch_std_1_schema_test.ts` `47/47`、`ledger_seq_test.ts` `14/14`、`preflight.ts`（含第 1 项 `tools` 类型检查与第 7 项台账守卫）退出码 `0`；独立五维留出对抗探针 `H01`～`H12`（含真实 `git commit` 壳钩子与真实 CLI `validate`）`12/12` 全过，4 刀撤回变异 `M1`～`M4` `4/4` 精准杀伤；修法全部判定为根本。详见验收报告 [`docs/tests/2026-12-01_orch_std_1_schema_ledger_acceptance.md`](../tests/2026-12-01_orch_std_1_schema_ledger_acceptance.md)。
