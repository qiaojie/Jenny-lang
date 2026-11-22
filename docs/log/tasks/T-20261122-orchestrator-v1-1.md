# T-20261122-orchestrator-v1-1：编排器 V1.1 升级

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [`docs/handoff/T-20261122-orchestrator-v1-1.md`](../../handoff/T-20261122-orchestrator-v1-1.md)、[`docs/plan/agent_orchestrator_design.md`](../../plan/agent_orchestrator_design.md) 附录 C
- **分支和起点：** `orch/T-20261122-orchestrator-v1-1`，基于 `origin/develop`（`81876c1a`）

## 做了什么

按交接单与设计文档附录 C 完成编排器 V1.1 全部 8 项升级（零新增第三方依赖，严格兼容 `tools/tsconfig.json` `erasableSyntaxOnly`），修法性质全部为**根本**（在各自唯一定义处实现，无平行状态表或特判补丁）：

1. **默认后台运行 + 异常兜底 + 看门狗**（新增 [`tools/orchestrator/daemon.ts`](../../../tools/orchestrator/daemon.ts)、修改 [`tools/orchestrator.ts`](../../../tools/orchestrator.ts)）：
   - `run`、`decide`（非 `--no-run`）、`retry`（非 `--no-run`）默认脱离终端以 `detached: true` + `--fg` 后台运行，输出 PID 与 `.orchestrator/logs/<batch-id>/daemon.log` 后以退出码 `0` 返回；传 `--fg` 切前台；启动前经 `isBatchRunning` 防同批次双开。
   - `.orchestrator/runtime/<batch-id>.json` 原子写运行态心跳（默认 60 秒 `.unref()` 定时器刷新 `heartbeat_at`，状态切换同步更新 `task_id` / `stage`，正常结束置 `stopped`，`uncaughtException` / `unhandledRejection` / `SIGTERM` / `SIGINT` 置 `crashed` 并最长等 3 秒尽最大努力发 🔴 飞书告警）。
   - 新增 `watch [--stale-sec 900]` 外部看门狗子命令：检测 `dead_pid` / `stale_heartbeat` / `crashed`，按 `alert_key = "<batch_id>:<pid>:<kind>"` 去重发 🔴 看门狗卡（健康返回 `0`，异常返回 `2`），并在帮助文案给出 `crontab` 示例。
2. **无参数全局 `status [--all]` 与单批次增强**（[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)、[`tools/orchestrator.ts`](../../../tools/orchestrator.ts)）：
   - `formatGlobalStatus` 扫描 `docs/orchestrator/batches/*/batch.json` 与 `.orchestrator/runtime/*.json`，默认过滤全 `MERGED` 批次（`--all` 展示全部），汇总后台 PID/心跳、`plan.md` 路径、分项耗时/消耗，并单独高亮 `BLOCKED_HUMAN`（附决策单路径）与 `READY_TO_MERGE`（附分支名）。
3. **模型与推理强度全透传**（[`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts)、[`tools/orchestrator/runner_local.ts`](../../../tools/orchestrator/runner_local.ts)、[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）：
   - `BatchDefaults` 与 `TaskSpec.override` 新增 `impl_effort`、`accept_model`、`accept_effort`，`validateBatchSpec` 校验非空模型名与合法推理强度枚举（`low | medium | high | xhigh | max`）。
   - `buildAgentInvocation` 对 `agy` 与 `claude` 均透传 `--model` 与 `--effort`；`state_machine.ts` 四处调用全链路透传。
4. **精确分项耗时与 Native Token / USD 去重遥测**（[`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts)、[`tools/orchestrator/runner_local.ts`](../../../tools/orchestrator/runner_local.ts)、[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）：
   - 墙钟计时区分 `agentMsTotal`（Agent 耗时）与 `testMsTotal`（`PREFLIGHT`、`ACCEPTING` 主控门禁、`MERGE_GATE` 回归测试耗时）。
   - `parseAgentOutput(stdout, cli?)` 提取 `agy` / `claude` 原生 `usage`、`total_cost_usd`、`num_turns`、`model`（优先 `modelUsage` 首键）；`applyTelemetryDelta` 按 `sessionId` 去重（`agy` 同会话累计差分，`claude` `usage` 逐次累加 + `total_cost_usd` 同会话差分），并落盘 `TaskRunState.stepLogs` 作为共享真值源。
5. **两段式 `plan.md` 与 `human_note`**（[`tools/orchestrator/plan_sync.ts`](../../../tools/orchestrator/plan_sync.ts)、[`tools/orchestrator/prompts.ts`](../../../tools/orchestrator/prompts.ts)、[`tools/orchestrator/store.ts`](../../../tools/orchestrator/store.ts)、[`tools/orchestrator/types.ts`](../../../tools/orchestrator/types.ts)）：
   - `AGENT_RECEIPT_SCHEMA` 与 `AgentReceipt` 新增可选 `human_note`（向后兼容旧回执；`prompts.ts` 要求必填 2～4 句人话总结，同时要求 `unexpected_notes` 写 1 句提炼摘要）。
   - `plan_sync.ts` 支持 V1.1 两段式结构（前半精简索引 + 附录：静态不覆盖的附 1、自动追加步骤账单的附 2 `human_log`、汇总账单与预期外详情的附 3 `human_summary`）并对 V1 旧版 `plan.md` 平滑升级；`store.ts` `planTaskIds` 优先读 `ORCH:tasks` 锚点。
6. **飞书卡片重构与 `lark_md` 泛型保护**（[`tools/orchestrator/notifier_lark.ts`](../../../tools/orchestrator/notifier_lark.ts)、[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）：
   - 纯函数 `sanitizeLarkMd` 自动用反引号包裹非代码跨度内的 `<...>` 泛型（如 `W<T>`、`impl<U: A | B>`、`W<a.A>`）并消除 `。。` / `；。`。
   - 新增模板 C 🔵 开工卡（`PREPARE` 首次就绪发送）与 🔴 看门狗告警卡；重构模板 B 🟢 完成卡（含人话“做了什么”、预期内一句话、耗时与消耗、无预期外时整段省略“需留意”、单行合并提示）。
7. **修复导出副本 `.jenny-cache/` 误报**（[`tools/orchestrator/state_machine.ts`](../../../tools/orchestrator/state_machine.ts)）：
   - `syncBackAcceptance` 的 `walk()` 统一使用 `SYNC_BACK_IGNORE_DIRS`（`.git` / `.jenny-cache` / `node_modules` / `__pycache__`）与 `SYNC_BACK_IGNORE_FILES`（`.DS_Store`）。
8. **规范与测试同步**：
   - 更新 [`docs/rules/agent_collaboration.md`](../../rules/agent_collaboration.md) §6 编排模式（补入会内口头委托拍板红线与人话交付摘要要求）。
   - 新增 [`tools/tests/orchestrator_v1_1_test.ts`](../../../tools/tests/orchestrator_v1_1_test.ts)（8 组 44 条断言），更新 [`tools/tests/orchestrator_v1_test.ts`](../../../tools/tests/orchestrator_v1_test.ts) 模板 B 断言适配 V1.1，修正 [`tools/tests/preflight_hooks_tickets_test.ts`](../../../tools/tests/preflight_hooks_tickets_test.ts) `setup()` 隔离外层进行中批次目录 `docs/orchestrator/batches/`，避免进行中工作树干扰合成仓库断言。

无需更新 R15 台账（本单不涉及编译器语言缺陷或临时措施）。

## 提交

- `73b77fbe`：`[agy-code] feat(orchestrator): 编排器 V1.1 升级——默认后台与看门狗/无参全局status/模型与推理强度透传/耗时与Token去重遥测/两段式人话plan.md/飞书卡片瘦身与泛型保护/.jenny-cache过滤（V1.1 44/44、V1 143/143、地基 104/104）`
- 本日志与交接汇总将随后续 `docs(tasks)` 提交落盘（查询：`git log --grep='^Task: T-20261122-orchestrator-v1-1'`）。

## 验证

### G2 先红（实现前）
- `node tools/tests/orchestrator_v1_1_test.ts`：因 `tools/orchestrator/daemon.ts` 尚未实现报错 `ERR_MODULE_NOT_FOUND`（红）。

### G4 提交态实测（`73b77fbe` 的 `git archive HEAD` 无 `.git` 导出副本）
- `cd tools && npm run typecheck`：**0 错误**（工作树与导出副本双绿）。
- `cd compiler && npm run typecheck`：**0 错误**（工作树与导出副本双绿）。
- `node tools/tests/orchestrator_v1_1_test.ts`：**44 / 44 通过，失败 0 条**（0.4s，工作树与导出副本双绿）。
- `node tools/tests/orchestrator_v1_test.ts`：**143 / 143 通过，失败 0 条**（18s，工作树与导出副本双绿）。
- `node tools/tests/preflight_hooks_tickets_test.ts`：**104 / 104 通过，失败 0 条**（87s，工作树与导出副本双绿）。
- `cd compiler && node tools/regress.ts`：**40 / 40 项通过**（97.3s）。
- `cd compiler && node tools/regress.ts --catalog`：**309 / 309 ID 一致**。
- `cd compiler && node tools/docs_links.ts`：本单新增/修改文档 **0 断链**。
- **3 刀撤回变异自检（均在导出副本上执行，工作区零污染）**：
  1. `M1`（移除 `SYNC_BACK_IGNORE_DIRS` 中的 `".jenny-cache"`）：`orchestrator_v1_1_test.ts` 退出码 `1`，精确触发第 8 组 `.jenny-cache` 0 越界与越界拦截断言变红；
  2. `M2`（撤回 `applyTelemetryDelta` 的 `agy` 同会话差分去重逻辑）：`orchestrator_v1_1_test.ts` 退出码 `1`，精确触发第 5 组 `agy` 续接去重断言变红；
  3. `M3`（撤回 `sanitizeLarkMd` 使其原样返回）：`orchestrator_v1_1_test.ts` 退出码 `1`，精确触发第 6、7 组泛型 `W<T>` / `impl<U: A | B>` / `W<a.A>` 保护与去双句号断言变红。

## 没做 / 交接

- **提交号：** 实现提交 `73b77fbe`（+ 本轮 `docs(tasks)` 日志与交接汇总提交）。
- **修法性质汇总：** 根本 8 项，补丁 0 项，临时措施 0 项（新登记 0，退役 0）；本单只改 `tools/` 与文档，未触及 `compiler/src/`，按 SOP §4.1 第 4 条无需跑 `patch_census`。
- **已知未做：** 按交接单“不做什么”，未引入第三方依赖、未动编译器与语言规范、未实现 V2 飞书长连接双向回复与 V3 SSH 多机执行器、未放开 `develop` / `master` 自动合入与推送。
- **下一步：** 交给 `claude-acceptance` 独立验收。
