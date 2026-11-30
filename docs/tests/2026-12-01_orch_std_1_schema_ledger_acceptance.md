# T-20261201-orch-std-1-schema-ledger 独立验收报告

- **验收线：** `agy-acceptance`，2026-12-01
- **验收对象：** 分支 `T-20261201-orch-std-1-schema-ledger` @ `a2fc64e8`（实现提交 `45c8dac6`，基准 `develop` @ `68f452cc`）
- **对应交接单：** [`docs/handoff/T-20261201-orch-std-1-schema-ledger.md`](../handoff/T-20261201-orch-std-1-schema-ledger.md)
- **结论：已验收**（全部完成标准、五维留出对抗探针 12/12 与撤回变异 4/4 均实测通过，修法均为根本，零新增临时措施）

---

## 1. 隔离副本门禁与确定性指标实测

按 [`acceptance_sop.md`](../rules/acceptance_sop.md) §3 工具单规范，使用 `git clone --shared -b T-20261201-orch-std-1-schema-ledger` 导出含 `.git` 的临时隔离副本（测完已销毁），实测结果如下：

| 检查项 | 隔离副本实测结果 | 实施方自报 | 核对结论 |
| :--- | :--- | :--- | :-: |
| `tsc -p tools/tsconfig.json --noEmit` | **`0` 错误**（退出码 `0`） | `0` 错误 | 一致 ✅ |
| `node tools/tests/orch_std_1_schema_test.ts` | **`47 / 47` 通过**（失败 `0`） | `47 / 47` 通过 | 一致 ✅ |
| `node tools/tests/ledger_seq_test.ts` | **`14 / 14` 通过**（失败 `0`） | `14 / 14` 通过 | 一致 ✅ |
| `node tools/orchestrator.ts validate B-20261201-s2-6-1-neutral-layer` | **通过**（退出码 `0`，零告警） | 退出码 `0` | 一致 ✅ |
| `node tools/orchestrator.ts validate B-20261201-jrt-profiler-a1` | **通过**（退出码 `0`，零告警） | —（补充核验） | 通过 ✅ |
| `node compiler/tools/regress.ts --catalog` | **`309 / 309` 一致**（退出码 `0`） | —（补充核验） | 通过 ✅ |
| `node tools/preflight.ts --task T-20261201-orch-std-1-schema-ledger --base develop --skip-impact --skip-census` | **全部通过**（退出码 `0`：第 1 项四大真值源 + `tools` 类型检查 `PASS`，第 2～5 项 `PASS`，第 7 项核对 4 份台账 340 条既有条目 + 新增 `ai_friction.md` `PASS`） | 退出码 `0` | 一致 ✅ |
| `compiler/`、`library/`、`formal/`、`docs/design/specs/` 改动数 | **`0` 文件**（纯编排工具与台账底座，不涉 `patch_census` / `impact_scan` / `fuzz`） | `0` 文件 | 无越界 ✅ |

---

## 2. 五维独立留出对抗探针（`H01`～`H12`）

针对 Schema 分流隔离、SSRF/回环欺骗与深层密钥走私、跨层覆盖优先级与异构模型族识别、`DESIGNING` 路径穿越欺骗，以及真实 CLI + 真实 `git commit` 壳脚本钩子五个维度，独立编写并运行 12 组盲测探针：

| 探针编号 | 维度 | 对抗构造与断言内容 | 期望 | 实测 |
| :-: | :--- | :--- | :---: | :---: |
| **`H01`** | 向后兼容隔离 | 缺省 `"compiler"` 工作流混入 `target_module` / `allowed_api_hosts` 并尝试设 `impl_cli: "openai-chat"`、`accept_cli: "agy"` | 双双报错锁死 V1 约束 | 拦截 ✅ |
| **`H02`** | 回执契约严密性 | 核验 `AGENT_RECEIPT_SCHEMA` 各层 `additionalProperties: false`；测 `friction_items` 缺 `summary`、`diag_codes` 含数字、小写 `"designing"` 及合法五类归因 | 非法全拒、五类合法全过 | 通过 ✅ |
| **`H03`** | 外发域名欺骗（`FC-6`） | 8 种攻击向量：`http://127.0.0.1.evil.com:11434/v1`、`http://localhost.evil.com/v1`、`http://0.0.0.0:11434/v1`、`http://127.0.0.2:11434/v1`、`http://127.0.0.1@evil.com/v1`、`http://evil.com#@127.0.0.1/v1`、`ws://127.0.0.1:11434/v1`、`file:///etc/passwd`；另测白名单域名带 `:8443` 端口大小写混写 | 8 种欺骗全拒，白名单带端口放行 | 8 拒 1 放 ✅ |
| **`H04`** | 深层密钥走私 | 在 `tasks[0].override.impl_matrix[0]` 自定义键塞入带前导空白 `Bearer sk-proj-...`、在 `std_test_cmd` 塞入 `ghp_...`、在 `impl_api_key_env` 传 `123_KEY` / `lower_key` / `OPENAI-KEY` / `""` | 递归扫描与正则全部拦截 | 全部拦截 ✅ |
| **`H05`** | Override 白名单越权 | 在 `tasks[0].override` 私塞 `allowed_api_hosts: ["evil.attacker.com"]` 并配 `impl_api_base_url: "https://evil.attacker.com/v1"` | 仍按批次级 `defaults.allowed_api_hosts` 拦截 | 拦截 ✅ |
| **`H06`** | 跨 CLI 异构预警与优先级 | 同批两任务：任务 1 用 `agy` CLI 调 `opus-5.5-high` 搭配 `claude` 验收 `opus-high`（跨 CLI 同属 Claude 族）；任务 2 用 `override` 将验收切至 `agy/gemini-4-carbon-medium` | 仅任务 1 精准触发 `claude` 同族 `[WARN]`，任务 2 消警 | 精准命中 ✅ |
| **`H07`** | 状态持久化与恢复 | `Store.save/load`、`parseRunSummary`（`VALID_STATES`）、`STAGE_LABEL`、`execStatusOf` 对 `DESIGNING` 与 `BLUEPRINT_REVIEW` 往返测试 | 全链路识别无丢弃 | 通过 ✅ |
| **`H08`** | `DESIGNING` 路径欺骗 | 10 种越界路径：`cmp_extra.jni`、子目录 `cmp/mod.jni`、`cmp.jni.bak`、`cmp.jn`、双斜杠 `library/std//CHECKLIST.md`、`MY_CHECKLIST.md`、`library/CHECKLIST.md`、`..`、反斜杠、**本单交接单 `docs/handoff/...`**；另测多级子目录 `library/std/collections/lru/CHECKLIST.md` | 10 种越界全拒（含禁改本单交接单），合法子域放行 | 10 拒 1 放 ✅ |
| **`H09`** | 真实 `commit-msg` 钩子放行 | 隔离仓库设 `core.hooksPath=tools/githooks`，以 `[api-code]` + `Agent: api-code` 执行真实 `git commit` | 钩子壳脚本退出码 `0` | 放行 ✅ |
| **`H10`** | 真实 `commit-msg` 钩子拒绝 | 同仓库以未登记标识 `[unregistered-bot]` 执行真实 `git commit` | 钩子当场拒绝并点名非法标识 | 拒绝 ✅ |
| **`H11`** | 真实验收分支台账钩子 | 切 `orch/T-...-acc` 分支并配 `jenny-acceptance.json`：① 向 `ai_friction.md` 追加 `AF1` 新轨迹 + `AF_NEW_1` 占位卡片执行真实 `git commit`；② 篡改 `AF1` 基线既有轨迹再次 `git commit` | ① 退出码 `0` 放行；② 退出码 `1` 拦截 | `ok=0, tamper=1` ✅ |
| **`H12`** | 真实 CLI `validate` | 子进程实跑 `node tools/orchestrator.ts validate` 分别测同模型族 `std_factory`、`pkg_factory`、未授权外部域名三份批次 | 依次退出码 `0`（含 `[WARN]`）、`1`、`1` | 全部符合 ✅ |

---

## 3. 撤回变异验证（`M1`～`M4`）

在临时副本逐刀撤回本单核心防线（每次仅改一处），运行 `node tools/tests/orch_std_1_schema_test.ts` 验证测试锁有效性：

| 变异编号 | 撤回位置与变异内容 | 单测退出码与变红断言 | 判定 |
| :-: | :--- | :--- | :-: |
| **`M1`** | `types.ts`：撤回 `validateApiBaseUrl` 非回环域名对照 `allowedHosts` 的拦截分支 | `exit=1`；`FAIL 未列白名单的外部 api_base_url（defaults / matrix / task）与含内嵌凭证 URL 全部拒绝` | 精准杀伤 ✅ |
| **`M2`** | `types.ts`：令 `scanPlaintextSecrets` 首行直接 `return` | `exit=1`；`FAIL 明文密钥键名与疑似密钥字面量在 defaults / override / impl_matrix / *_api_key_env 全部拦截` | 精准杀伤 ✅ |
| **`M3`** | `accept_rules.ts`：将 `classifyStdDesignPath` 的精确目标匹配放宽为任意 `.jni` | `exit=1`；`FAIL DESIGNING 拦截越界路径：library/std/math/mod.jni` | 精准杀伤 ✅ |
| **`M4`** | `store.ts`：撤回 `validateBatchWarnings` 的 `designFamily === acceptFamily` 分支 | `exit=1`；`FAIL std_factory 同模型族（claude 族）/（gemini 族）触发非阻断告警` | 精准杀伤 ✅ |

---

## 4. 修法性质独立判定

| 改动模块 | 修法性质 | 唯一定义处与结构依据 |
| :--- | :-: | :--- |
| `tools/orchestrator/types.ts` | **根本** | 批次校验收敛在唯一入口 `validateBatchSpec`（URL 经 `validateApiBaseUrl`、环境变量名经 `validateEnvNameField`、密钥经递归 `scanPlaintextSecrets`），回执 JSON Schema 与 `normalizeReceipt` 同源，未引入平行解析路径。 |
| `tools/orchestrator/accept_rules.ts` | **根本** | 严守计划 `R7` 单一真值源纪律，在同一规则模块内定义 `STD_DESIGN_WRITE_RULES`，使提示词渲染 `renderStdDesignWriteRules` 与收单校验 `checkStdDesignChange` 共用唯一规则表。 |
| `tools/orchestrator/store.ts` / `plan_sync.ts` / `state_machine.ts` | **根本** | `VALID_STATES` 改为直接由 `TASK_STATES` 派生，消除手工状态表漂移风险；异构预警并入唯一静态预警入口 `validateBatchWarnings`。 |
| `docs/ledger/ai_friction.md` & `agent_collaboration.md` | **根本** | 严格复用 7 列卡片式台账规范与协作规范 §1 Agent 注册表，零特判接入 `preflight.ts` 第 5、7 项与 `ledger_seq.ts`。 |

全单新增 `// TEMP(Txx)` 数量为 **`0`**。

---

## 需留意事项（告知）

1. **给后续 `Orch-Std-2b` / `Orch-Std-3` 的实现提醒**：`TaskSpec.override` 类型为 `Partial<BatchDefaults>`，虽然 `validateBatchSpec` 已用批次级 `defaults.allowed_api_hosts` 严格校验了 `override` 内的所有 URL（`H05` 已证实无法绕过静态校验），但 `spec.override` 原样保留了未知的 `ov["allowed_api_hosts"]` 字段，导致 `effectiveDefaults(spec, task).allowed_api_hosts` 会被覆盖。后续 `Orch-Std-2b` 执行器若在运行期做二次域名复核，务必直接读取批次级 `spec.defaults.allowed_api_hosts`（或在 `Orch-Std-3` 中禁止 `override` 携带 `allowed_api_hosts`）。
2. **合入时机与 Windows 既有测试差异**：合入本地 `develop` 前确认无活跃编排批次停在 `ACCEPTING`；实施日志记录的 Windows 下既有 `orchestrator_v1_test.ts` / `orchestrator_v1_1_test.ts` / `preflight_hooks_tickets_test.ts` 中 `#!/bin/sh` 假脚本与 MSYS `tar` 盘符冒号问题均属基线既有 POSIX 测试夹具假设，与本单改动无关。

## 流程摩擦

- 无。
