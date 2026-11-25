# T-20261122-orchestrator-v1-1：编排器 V1.1 升级（默认后台 + 看门狗 + 耗时/Token 遥测 + 模型/推理强度 + 两段式人话 `plan.md` + 瘦身飞书通知）

- **来自 / 交给：** agy-code（规划起草，承接用户对 `B-20261122-d209-trial` 首轮试跑的 8 项改进裁定）→ agy-code（实施，编排批次 `B-20261122-orchestrator-v1-1`）→ claude-acceptance（独立验收）
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261122-orchestrator-v1-1`
- **工作位置：** 编排模式独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/orch-T-20261122-orchestrator-v1-1`（绝不碰主工作区 `/home/ubuntu/workspace/jenny`）
- **必读：**
  - [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)（重点读正文 §4～§6 及 **附录 C：V1.1 升级设计**）
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §1（Agent 表与模型/webhook 配置）、§6（编排模式）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §4.1（根本解决判据）
  - 涉及代码：[`tools/orchestrator.ts`](../../tools/orchestrator.ts) 及 [`tools/orchestrator/`](../../tools/orchestrator/state_machine.ts) 全套子模块、[`tools/tests/orchestrator_v1_test.ts`](../../tools/tests/orchestrator_v1_test.ts)
- **结构设计卡：** 不适用（非编译器语言/检查器改动；具体契约见设计文档附录 C）

---

## 背景与目标

首轮真实端到端试跑 **`B-20261122-d209-trial`（`D209`）** 已完整验证编排器 V1 状态机与异构对抗验收的价值（验收线真实拦截了 `T25` 假绿闭包测试并闭环自动返工）。但在真实使用体验中，用户集中反馈并实测发现了 8 处必须立刻补齐的工程短板：

1. 前台运行依赖 SSH 连接，断连会导致长任务中断，缺少异常兜底报警与外部看门狗；
2. 飞书卡片过于模板化（无开工通知、完成卡没写“做了什么”、预期内话多、预期外直接倒长句且出现重复，且 `lark_md` 吞掉了 `<T>` 泛型尖括号）；
3. `plan.md` 只有状态流转看不懂，需要拆成“前半给 Agent/工具用 + 附录专门给人看（背景方案说人话 + 每步追加人话记录与耗时/消耗账单）”；
4. 缺少精确的分项耗时（总耗时 / Agent 耗时 / 回归测试耗时）与 Native Token / USD 费用统计；
5. 模型与推理强度（`--model` / `--effort`）未全面透传（`claude -p` 漏传了 `--model` 与 `--effort`，`agy -p` 漏传了 `--effort`）；
6. 导出副本运行 `node` 生成的 `compiler/.jenny-cache/node-compile/*`（568 文件）被 `syncBackAcceptance` 误报为“验收线越界改动”；
7. `status` 不能无参数查看所有活跃批次与待决策卡点，不方便用户在 Agent 会话里直接口头委托拍板；
8. 协作规范缺少“用户可在交互式会话中委托 Agent 查卡点与执行 `decide`，但 Agent 严禁未经用户明确授权自行拍板”的明文红线。

本单（**编排器 V1.1**）一次性收口以上 8 项，保持**零新增第三方依赖**与**严格兼容 `tools/tsconfig.json`（`erasableSyntaxOnly`）**。

---

## 要做什么

### 1. 默认后台运行 + 异常兜底报警 + 看门狗（新增 `tools/orchestrator/daemon.ts`）

1. **默认后台运行（`--fg` 切前台）**：
   - `node tools/orchestrator.ts run <batch-id>`、`decide <task-id>`（未带 `--no-run`）、`retry <task-id>`（未带 `--no-run`）在真实 CLI 入口下默认通过 `spawn(process.execPath, [entry, ...args, "--fg"], { detached: true, stdio: ["ignore", outFd, errFd] })` + `child.unref()` 脱离终端后台运行；
   - 终端立即输出后台 `PID`、后台日志路径（`.orchestrator/logs/<batch-id>/daemon.log`）与查看状态命令后以退出码 `0` 返回（即使 SSH 断连也不中断，且在 Agent 对话里替用户拍板续跑时不会卡死会话）；
   - 显式传 `--fg`（或单测通过 `main(argv, deps)` 注入自定义 `runner`/`notifier`）时同步前台执行；
   - 启动后台前检查同批次 runtime 记录：若同批次已有存活 PID 正在跑，直接报错退出（防双开同一批次）。
2. **运行态心跳文件 `.orchestrator/runtime/<batch-id>.json`（原子写）**：
   - 字段：`{ pid, batch_id, task_id, stage, started_at, heartbeat_at, log_path, status: "running" | "stopped" | "crashed", error?, alert_key?, alert_sent_at? }`；
   - 运行期启动 60 秒间隔（可通过选项覆写，单测可用短间隔）的 `.unref()` 心跳定时器刷新 `heartbeat_at`，状态切换时同步更新 `task_id` 与 `stage`；
   - 正常结束时置 `status = "stopped"`；
   - 进程注册 `uncaughtException` / `unhandledRejection` / `SIGTERM` / `SIGINT` 兜底处理器：原子写 `status = "crashed"` + `error`，尽最大努力发送 🔴 飞书告警卡片（最长等待 3 秒）后退出。
3. **看门狗子命令 `node tools/orchestrator.ts watch [--stale-sec 900]`**：
   - 扫描 `.orchestrator/runtime/*.json`；
   - 判定三类异常：
     - `dead_pid`：`status === "running"` 但 `!pidAlive(pid)`（进程异常退出 / OOM）；
     - `stale_heartbeat`：`status === "running"` 且 `now - Date.parse(heartbeat_at) > staleSec * 1000`（默认 900 秒 = 15 分钟无心跳）；
     - `crashed`：`status === "crashed"` 且尚未告警；
   - **按 `alert_key = "<batch_id>:<pid>:<kind>"` 去重**：同一异常只发一次 🔴 看门狗飞书卡片（发完回写 `alert_key` 与 `alert_sent_at`），不刷屏；
   - 终端输出巡检摘要，全部健康返回退出码 `0`，发现未解决异常返回退出码 `2`；在帮助文案与设计文档中给出 1 行 `crontab` 示例（`*/5 * * * *`）。

### 2. 无参数全局 `status`（`tools/orchestrator.ts` + `tools/orchestrator/state_machine.ts`）

- `node tools/orchestrator.ts status [--all]`（不传 `<batch-id>`）：
  - 扫描 `docs/orchestrator/batches/*/batch.json` 与 `.orchestrator/runtime/*.json`；
  - 默认展示所有**未全部 `MERGED`** 的活跃批次（加 `--all` 包含全部历史批次）；
  - 每个批次展示：运行状态（后台 PID 存活与最近心跳 / 已停止 / 异常）、`plan.md` 路径、逐任务状态与耗时/消耗，并单独高亮列出当前处于 `BLOCKED_HUMAN`（附决策单路径）与 `READY_TO_MERGE`（附分支名）的任务；
- `node tools/orchestrator.ts status <batch-id>`：保留原有单批次视图，新增后台进程状态、分项耗时（总耗时 / 测试耗时）/ 消耗摘要与 `plan.md` 路径。

### 3. 模型与推理强度（思考等级）显式透传（`types.ts` + `runner_local.ts` + `state_machine.ts`）

- `BatchDefaults`（及 `TaskSpec.override`）新增 3 个可选字段（与既有 `impl_model` 并列）：
  - `impl_effort?: string`（给 `agy -p` 传 `--effort <v>`）
  - `accept_model?: string`（给 `claude -p` 传 `--model <v>`）
  - `accept_effort?: string`（给 `claude -p` 传 `--effort <v>`）
- `validateBatchSpec` 校验上述字段（非空字符串；`*_effort` 校验为 `low | medium | high | xhigh | max`）；
- `RunAgentOpts` 新增 `effort?: string`；`buildAgentInvocation` 对 `agy` 与 `claude` 均在 `model` / `effort` 有值时拼接 `--model` / `--effort`；
- `state_machine.ts` 在 `doStep0Impl`、`doStep0Review`、`doImplementing`、`doAccepting` 四处全部透传对应 `model` 与 `effort`。

### 4. 精确耗时（总 / Agent / 回归测试）与 Native Token / USD 统计（`types.ts` + `runner_local.ts` + `gates.ts` + `state_machine.ts`）

1. **墙钟耗时由编排器自己测量（绝不轻信 CLI `duration_seconds`）**：
   - `callAgent` 用 `nowOf(ctx)` 测量每次 Agent 调用的精确墙钟耗时 `agentMs`；
   - `doPreflight`、`doAccepting`（主控事实计算阶段）、`doMergeGate` 各自测量主控回归与门禁命令的精确耗时 `testMs`；
2. **Native Token & USD 精确提取与 `--resume` 去重（基于 `D209` 实测口径）**：
   - `parseAgentOutput(stdout, cli?)` 解析 CLI JSON 信封，提取结构化 `AgentTelemetry`：
     - `agy`：`usage.{input_tokens, output_tokens, thinking_tokens, cache_read_tokens, total_tokens}`；
     - `claude`：`usage.{input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens_details.thinking_tokens}`、`total_cost_usd`、`num_turns`、`model`（优先从 `modelUsage` 首键提取）；
   - **严格防重复累加**（在 `TaskRunState` 中按 `sessionId` 保存上次原始快照 `sessionSnapshots`）：
     - **`agy`**：`usage.*` 在 `--conversation` 续接时是**同会话累计值** → 单步增量 = `当前值 - 同 session 上次快照`（若为新会话或当前值小于快照则取当前值）；任务总计 = 各会话最新值之和；
     - **`claude`**：`usage.*` 在 `--resume` 续接时是**单次增量**（直接累加），而 `total_cost_usd` 是**同会话累计值** → 单步费用增量 = `当前 usd - 同 session 上次 usd`（新会话取当前值）；任务总费用 = 各会话最新 usd 之和；
3. **结构化步骤账单 `TaskRunState.stepLogs: StepLogEntry[]`**：
   - 每完成一个阶段（`STEP0_IMPL`、`STEP0_REVIEW`、`IMPLEMENTING`、`PREFLIGHT`、`ACCEPTING`、`MERGE_GATE`、以及用户 `DECIDE`/`RETRY`）落盘一条记录：`{ at, stage, title, actor, model?, effort?, agentMs, testMs, humanNote, commit?, links: string[], usageDelta?, turns?, costUsdDelta? }`；
   - 供 `plan.md` 附录二/附三、`runs/<TaskID>.md`、`status` 与飞书卡片共享同一真值源。

### 5. 两段式 `plan.md`：前半给 Agent / 工具看 + 附录给人看（`plan_sync.ts` + `prompts.ts` + `types.ts`）

严格对照用户确认的样稿结构重构 `plan_sync.ts`：

1. **回执新增 `human_note`（向后兼容）**：
   - `AGENT_RECEIPT_SCHEMA` 与 `AgentReceipt` 新增可选字符串字段 `human_note?: string`（不放进 `required` 以保持旧测试与老回执向后兼容，但在 `prompts.ts` 里明确要求每个 Agent 每次必填：用 2～4 句通俗大白话写给项目负责人看，讲清这一步改了什么、查出什么、为什么退回或通过，禁止堆机器代码路径和模板套话）；
   - `plan_sync.ts` 优先采用 `human_note`，缺失时自动回退到 `summary`。
2. **第一部分（给 Agent 与工具用，精简紧凑）**：
   - `### 1. 任务总表`（`<!-- ORCH:BEGIN:tasks -->`，列精简且与 `tools/tickets.ts` 零偏差）；
   - `### 2. 问题与待办索引`（`<!-- ORCH:BEGIN:issues_index -->`）；
   - `### 3. 人工决策记录`（`<!-- ORCH:BEGIN:decisions_index -->`）。
   - 同时确认 `store.ts` `planTaskIds` 优先读取 `<!-- ORCH:BEGIN:tasks -->` 锚点区块（回退 `## 2.` / `### 1.`），与新标题完全兼容。
3. **附录（给人看的任务说明与实施过程）**：
   - **`### 附 1. 任务目标、背景与实施方案`**：锚点外静态区（建批时用人话写明背景、方案与详细文档链接，编排器永不覆盖；若新建缺省 `plan.md` 时给出清晰骨架占位）；
   - **`### 附 2. 实施与验收过程（按步骤自动追加）`**（`<!-- ORCH:BEGIN:human_log -->`）：按 `stepLogs` 逐步骤渲染每段人话纪实（相邻的 `IMPLEMENTING + PREFLIGHT` 或 `ACCEPTING 门禁 + 复核` 合并或清晰列出），每步标明：**做了什么**、**执行信息（Agent 名、模型与推理强度、Agent 耗时、测试耗时、单步增量 Token 与费用）**、**相关产出（提交号 + 文档链接）**；用户通过 `decide` / `retry` 拍板后同样追加一段；
   - **`### 附 3. 最终结果与需你留意的事`**（`<!-- ORCH:BEGIN:human_summary -->`）：最终结论（预期内一句话带过）、总耗时拆解（总 = Agent + 测试/门禁）、各 Agent 累计 Token 与费用、以及去噪后的预期外事项完整说明（含复现背景与文档链接）。
4. **向后兼容**：遇到只有 V1 旧区块的 `plan.md` 时平滑升级，不破坏其 §1 内容，`tools/tickets.ts` 与 `validate` 均零警告通过。

### 6. 飞书卡片重构与 `lark_md` 泛型转义（`notifier_lark.ts` + `state_machine.ts` + `prompts.ts`）

1. **修复 `lark_md` 吞 `<...>` 泛型 Bug + 去除双句号**：
   - 在 `notifier_lark.ts` 实现纯函数 `sanitizeLarkMd(text)`：对不在反引号代码跨度内的 `<...>` 尖括号内容（如 `W<T>`、`impl<U: A | B>`、`W<a.A>`）自动转成行内代码包裹或安全转义，确保飞书客户端原样显示泛型，不再吞成 `W`；并清理末尾重复标点（`。。` → `。`）。
2. **新增模板 C：🔵 任务开工卡（`kind: "start"`，模板色 `"blue"`）**：
   - 触发时机：`PREPARE` 首次建好工作区进入首阶段（`STEP0_IMPL` / `IMPLEMENTING`）时发送（断点续跑复用不重复发）；
   - 正文 3 行：**做什么**（任务标题）、**配置**（实施与验收 Agent / 模型 / 推理强度）、**详情**（`plan.md` 路径）。
3. **重构模板 B：🟢 任务完成卡（高信息密度、去模板废话）**：
   - **做了什么**：用实施/验收提炼的人话说明（1～2 句，让用户不打开电脑也知道改了啥）；
   - **结果**：预期内检查一句话带过（如 `独立验收与合入前门禁全部符合预期（自动返工 1 次）`）；
   - **耗时与消耗**：总耗时（含测试耗时）+ 各 CLI 累计 Token / USD；
   - **需留意**（**无预期外情况时整段省略**）：去重且经提炼的短条目（每条截短至 ~100 字以内，`prompts.ts` 同步要求 `unexpected_notes` 写 1 句提炼摘要，详细技术说明放在验收报告与 `plan.md` 附 3）；
   - **合并分支**：一行 `orch/<TaskID> → develop · 详情见 <plan.md 路径>`。
4. **新增看门狗 / 崩溃 🔴 报警卡（`kind: "watchdog"`，模板色 `"red"`）**：
   - 标题 `【看门狗告警 / 🔴】<batch-id> · <异常类型>`；
   - 正文：异常现象（进程已退出 / 心跳停滞 X 分钟 / 未捕获异常）、当前任务与最后阶段、PID 与日志路径、恢复命令。
5. **保持安全底线**：所有卡片均经过 `stripCodeAndDiff` + `sanitizeLarkMd` + `redactDeep`。

### 7. 修复导出副本 `.jenny-cache/` 误报（`tools/orchestrator/state_machine.ts`）

- 在 `syncBackAcceptance` 的目录遍历 `walk()` 中导出并应用运行期缓存忽略清单 `SYNC_BACK_IGNORE_DIRS = new Set([".git", ".jenny-cache", "node_modules", "__pycache__"])` 及忽略文件 `.DS_Store`；
- 确保导出副本内 `node` 运行生成的 `compiler/.jenny-cache/node-compile/*` 绝不再触发“验收线越界改动”误报，也不会污染 `issues`、`unexpected` 与飞书卡片。

### 8. 同步更新协作规范与设计文档

- [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §6“编排模式”补充：
  1. **会话内口头委托拍板红线**：允许用户在常规 Agent 对话中要求 Agent 查卡点（`node tools/orchestrator.ts status`）、解读决策单并给建议，并在用户**明确说出选择**后代为执行 `decide` / `retry` / `abort`；**严禁 Agent 未经用户明确指令擅自调用 `decide` 或 `abort`**。
  2. **人话交付摘要**：编排模式下各阶段 Agent 回执应填写面向负责人的通俗 `human_note` 与精炼的 `unexpected_notes`。
- [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 附录 C（已在起草本单时同步写出）在实现如有细微偏差时按实测回填校准。

---

## 不做什么

- **不引入任何第三方 npm 依赖**（零 `npm install`，只用 Node 原生模块）。
- **不改任何 Jenny 语言规则、编译器源码（`compiler/`）、标准库（`library/`）或现行语言规范卷**。
- **不实现 V2 飞书自建应用 WebSocket 双向回复与 V3 SSH 多机执行器**（保持 `applyDecision` 与 `WorkerRunner` 预留接口洁净，不提前复杂化）。
- **不放开 `develop` / `master` 的自动合入或自动推送**（`auto_merge_develop: false` / `auto_push_develop: false` 与 `WORK_BRANCH_RE` 依然在类型和运行时双重锁死）。

---

## 完成标准

1. **类型检查双绿**：
   - `cd tools && npm run typecheck` **0 错误**；
   - `cd compiler && npm run typecheck` **0 错误**。
2. **单测全覆盖且双姿态通过**（工作树内 + `git archive HEAD` 无 `.git` 导出副本均退出 `0`）：
   - `node tools/tests/preflight_hooks_tickets_test.ts` 全绿；
   - `node tools/tests/orchestrator_v1_test.ts`（或拆分新增 `orchestrator_v1_1_test.ts`，如新增需确保全部可独立跑通）必须覆盖以下全部 V1.1 场景并先跑红再转绿：
     - 后台拉起（`--fg` 透传、同批防双开）、心跳文件写入与停止状态更新；
     - 看门狗 `watch`：健康返回 `0`、`dead_pid` 返回 `2` 并仅发 1 次 🔴 卡片（再次巡检不重复发）、`stale_heartbeat` 返回 `2` 并报警、`crashed` 报警；
     - 无参数 `status` 扫描多批次、过滤全 `MERGED`、`--all` 展示全部、高亮 `BLOCKED_HUMAN` 与 `READY_TO_MERGE`；
     - `buildAgentInvocation` 对 `agy` 与 `claude` 分别透传 `--model` 与 `--effort`，`validateBatchSpec` 拒绝非法 `*_effort`；
     - `parseAgentOutput` + 状态机增量统计：**`agy` 续接累计去重**（第 1 轮 100k、第 2 轮累计 180k → 第 2 轮增量 80k、总计 180k）与 **`claude` 续接混合口径去重**（`usage` 逐次累加、`total_cost_usd` 按 session 差分去重）；
     - 新版两段式 `plan.md`：锚点外“附 1”永不被覆盖、“附 2”按步追加人话 + Agent/模型/推理强度/Token/Agent 耗时/测试耗时、“附 3”汇总账单与预期外说明，且 `tickets.ts` 与 `validate` 零警告；
     - 飞书卡片：开工 🔵 卡片发送时机与内容、完成 🟢 卡片精简版式（无预期外时省略“需留意”）、`sanitizeLarkMd` 保护 `W<T>` / `impl<U: A | B>` / `W<a.A>` 不被吞、无双句号、隐私脱敏与去源码/diff 守卫全绿；
     - `syncBackAcceptance` 忽略 `compiler/.jenny-cache/node-compile/*`（0 越界）同时仍拦截真正越界的 `compiler/src/foo.ts`（1 越界）。
3. **撤回变异自检**：至少对 3 个关键守卫（如 `.jenny-cache` 忽略 / `agy` 续接 Token 去重 / `watch` 告警去重或 `lark_md` 泛型转义）在导出副本做撤回变异，确认对应单测精准变红并记录在任务日志。
4. **回归与自举门禁**：
   - `node tools/preflight.ts --task T-20261122-orchestrator-v1-1 --base origin/develop` 退出码 **`0`**；
   - `cd compiler && node tools/regress.ts` **40 / 40**、`--catalog` 一致、`docs_links.ts` 本单新增/修改文档 **0 断链**。

---

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261122-orchestrator-v1-1.md`（写明“无需更新 R15 台账”、所有实测数字、3 刀撤回变异结果与修法性质“根本”）。
2. 在本文档末尾追加 `## 完成情况汇总`，状态只写到 `🔎 自检通过，待独立验收`。
3. 全部改动在 `orch/T-20261122-orchestrator-v1-1` 上提交（带 `[agy-code]` 前缀与 `Agent: agy-code`、`Task: T-20261122-orchestrator-v1-1` 尾标），**不要手动 `git push`**（编排器在 `PREFLIGHT` 通过后自动推送）。
4. 输出合法的 `AgentReceipt` JSON 回执。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-22
- **结果：** 完成编排器 V1.1 全部 8 项升级：新增 `daemon.ts`（默认后台 `--fg` 切前台、同批防双开、心跳文件与崩溃兜底、`watch` 去重看门狗）、无参数全局 `status [--all]`、`agy`/`claude` 双端 `--model`/`--effort` 全透传与枚举校验、精确 `agentMs`/`testMs` 墙钟耗时与 `agy`/`claude` Native Token/USD 续接去重、两段式人话 `plan.md` 与 `human_note`、飞书 🔵 开工卡 / 🔴 看门狗卡 / 瘦身 🟢 完成卡与 `sanitizeLarkMd` 泛型保护、`syncBackAcceptance` 忽略 `.jenny-cache` 等运行期缓存，以及 `agent_collaboration.md` §6 委托拍板红线与人话摘要补充。零新增第三方依赖。
- **提交：** `73b77fbe`（实现与测试）+ 紧随的 `docs(tasks)` 日志与汇总提交
- **验证：** 提交态 `git archive HEAD` 导出副本实测：`tools` / `compiler` `npm run typecheck` 双 0 错误；`orchestrator_v1_1_test.ts` 44/44、`orchestrator_v1_test.ts` 143/143、`preflight_hooks_tickets_test.ts` 104/104 全绿；3 刀撤回变异（`.jenny-cache` 过滤 / `agy` 续接 Token 去重 / `sanitizeLarkMd` 泛型保护）全部精确变红；`compiler` 全量 `regress` 40/40、`--catalog` 309/309 一致；本单文档 `docs_links.ts` 0 断链。
- **没做 / 遗留：** 无（严格遵守“不做什么”边界；无需更新 R15 台账）。
- **下一步：** 交给 `claude-acceptance` 独立验收。
- **任务日志：** [`docs/log/tasks/T-20261122-orchestrator-v1-1.md`](../log/tasks/T-20261122-orchestrator-v1-1.md)

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-22
- **验收对象：** 提交 `7f0670b6`（相对 merge-base `81876c1a`，18 个文件）的无 `.git` 导出副本
- **实测：** 主控 `regress --full` 40/40、`--catalog` 一致；验收线实测 `orchestrator_v1_1_test.ts` 基线 44/44；10 刀撤回变异 9 刀精准变红、**M6 仍全绿（漏测）**；留出探针 67 条断言，57 通过、10 失败（归并为 4 个缺陷）；健全性缺陷 0。
- **修法性质：** 8 项中 1、2、3、4、5、7 判根本（1 和 5 各带一处缺口），6 号 `sanitizeLarkMd` 落点根本但覆盖不全，8 号规范文本与交接单一致。
- **必改（1 轮自动小返工）：**
  1. `plan_sync.ts`：渲染进锚点区块的 Agent 自由文本（`human_note`、`unexpected_notes`）要中和 `<!--` / `-->`（或让 `upsertAnchor` 不被正文里的锚点串带偏），并补单测“人话含 `<!-- ORCH:END:human_log -->` 与 `BEGIN:human_summary`，连续同步多轮 plan.md 长度稳定”。实测现状：1726→1797→1868→1939 持续增长。
  2. `notifier_lark.ts` 的 `sanitizeLarkMd`：覆盖嵌套泛型（`W<W<T>>`、`Vec<Option<T>>`、`A<B<C<D>>>` 现在输出 ``W<`W<T>`>`` 这类外层尖括号仍裸露），并补单测。
  3. `daemon.ts` 的 `runWatchdog`：`heartbeat_at` 解析为 `NaN` 时不得判健康，应报警，并补单测。
  4. `orchestrator_v1_1_test.ts`：补断言“`prepareWorkspace` 返回 `reused: true` 时不发开工卡”，让 M6 变红。
- **建议同轮顺手改（非阻塞）：** 默认后台拉起前校验批次存在（`decide` 同理校验任务与选项），失败时直接返回 1，不留 `stopped` 运行态记录。
- **详情：** [`docs/tests/2026-11-22_orchestrator_v1_1_acceptance.md`](../tests/2026-11-22_orchestrator_v1_1_acceptance.md)；探针 [`2026-11-22_orchestrator_v1_1_probes.ts`](../tests/2026-11-22_orchestrator_v1_1_probes.ts)、变异脚本 [`2026-11-22_orchestrator_v1_1_mutation.mjs`](../tests/2026-11-22_orchestrator_v1_1_mutation.mjs)。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** agy-code，2026-11-22
- **结果：** 全部关闭验收报告 4 项必改与 1 项建议改（修法性质均为**根本**）：① `plan_sync.ts` 中和锚点区块内自由文本的 `<!--` / `-->` 并将 `upsertAnchor` 改为整行锚点定位；② `notifier_lark.ts` `sanitizeLarkMd` 改为尖括号深度扫描，完整覆盖 `W<W<T>>` / `Vec<Option<T>>` / `A<B<C<D>>>` 等嵌套泛型；③ `daemon.ts` `runWatchdog` 对 `NaN` 心跳失败关闭报警并按 key 去重；④ `orchestrator.ts` 后台拉起前预检批次存在与 `decide`/`retry` 合法性，失败直接返回 1 不留运行态污染；⑤ `orchestrator_v1_1_test.ts` 补齐上述单测与 `reused: true` 续跑不重发开工卡断言（M6 变红）。
- **提交：** `3b5bb832`（返工实现与单测）+ 紧随的 `docs(tasks)` 返工日志与汇总提交
- **验证：** 提交态 `git archive HEAD` 导出副本实测：`tools` / `compiler` `npm run typecheck` 双 0 错误；`orchestrator_v1_1_test.ts` 50/50、`orchestrator_v1_test.ts` 143/143；验收留出探针 `2026-11-22_orchestrator_v1_1_probes.ts` **67/67 全绿**；验收变异脚本 `2026-11-22_orchestrator_v1_1_mutation.mjs` **10/10 刀全部精准变红**（含 M6）；`compiler` 全量 `regress` 40/40、`--catalog` 309/309 一致。
- **没做 / 遗留：** 无（无需更新 R15 台账）。
- **下一步：** 交给 `claude-acceptance` 独立返工复核。
- **任务日志：** [`docs/log/tasks/T-20261122-orchestrator-v1-1.md`](../log/tasks/T-20261122-orchestrator-v1-1.md)

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** claude-acceptance，2026-11-22（第 1 轮返工复核）
- **验收对象：** 提交 `efa437f8`（相对 merge-base `81876c1a`，21 个文件）的无 `.git` 导出副本
- **实测：** 主控 `regress --full` 40/40、`--catalog` 一致；验收线实测 `orchestrator_v1_1_test.ts` 50/50；留出探针 71 条全过（含本轮新增嵌套泛型随机模糊与 issues / 决策索引锚点注入）；撤回变异 16 刀，14 刀单刀精准变红，M11 与 M12 系单刀仍绿是因为 `neutralizeAnchors` 与 `upsertAnchor` 整行定位两层防线冗余，两层同时撤回（M16）单测红 2 条、探针红 5 条；健全性缺陷 0。
- **首轮必改项：** 锚点注入、嵌套泛型、NaN 心跳、开工卡续跑漏测（M6 现已变红）全部修复，建议项“后台拉起前校验批次与决策”也已修；修法性质均判根本。
- **留存观察（不阻塞）：** 前台 `--fg` 不查同批存活 PID；拉起与写运行态之间有极短竞态；`crashed` / `dead_pid` 记录让 `watch` 持续返回 2 直到批次再次运行；`daemon.log` 里 Node 原生异常堆栈未经 redact。
- **详情：** [`docs/tests/2026-11-22_orchestrator_v1_1_acceptance_rework.md`](../tests/2026-11-22_orchestrator_v1_1_acceptance_rework.md)
