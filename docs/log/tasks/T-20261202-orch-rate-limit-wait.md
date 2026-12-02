# T-20261202-orch-rate-limit-wait —— 编排器识别 Agent 额度上限并自动等待续跑

- **执行方：** `claude-code`（手动单，不走编排）
- **交接单：** [`T-20261202-orch-rate-limit-wait`](../../handoff/T-20261202-orch-rate-limit-wait.md)
- **分支 / 工作位置：** `T-20261202-orch-rate-limit-wait`，worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261202-orch-rate-limit-wait`，起点 `develop` @ `c9c62652`
- **实现提交：** `3eb24f82`

## 计划

1. 先写红测：`orchestrator_v1_test` 新用例组 15（状态机：撞限等待续跑、无恢复时刻试探、次数上限熔断、时长上限熔断、全局标记先等、status 与状态缓存），`orchestrator_v1_1_test` 新用例组 28（`parseResetAt`、`detectRateLimit`、会话记录 `sinceMs`、真实 `LocalRunner` 调 fake `claude`、批次字段校验）。
2. 实现：
   - `runner_local.ts`：会话记录兜底加时间下限；`parseResetAt`、`detectRateLimit`；`runAgent` 填 `rateLimit`；
   - `types.ts`：`BatchDefaults` 两个上限字段与校验、`TaskRunState.rateLimitWait`、`RunAgentResult.rateLimit`、`LarkMessage.kind` 加 `rate_limit`；
   - `notifier_lark.ts`：🟠 额度等待卡；
   - `state_machine.ts` `callAgent`：全局标记、撞限等待续跑循环、兜底熔断、`OrchOptions.sleep`、`status` ⏳。
3. 编排设计正文（§4.1、§4.3、§4.4、§5.2）与修改日志。
4. 自检：`tsc`、三套 tools 单测、导出副本 `regress` / `--catalog`、`docs_audit`、`preflight`；实现前红格与撤回变异。

## 实测（提交态 `3eb24f82`）

| 项 | 结果 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| `orchestrator_v1_test` | 280 / 280 通过（新增用例组 15 共 9 条） |
| `orchestrator_v1_1_test` | 229 / 229 通过（新增用例组 28 共 18 条） |
| `preflight_hooks_tickets_test` | 168 / 168 通过 |
| 导出副本 `regress` | 45 / 45 通过（620.5 秒，与三套 tools 单测并行跑，机器负载高），退出码 0 |
| 导出副本 `regress --catalog` | 309 / 309 一致，退出码 0 |
| `docs_audit` | 失效链接 0（207 个文件） |
| `preflight --task … --base develop` | 见文末 |

**实现前红格**（`develop` @ `c9c62652` 导出副本 + 新测试文件；为了能加载测试，给旧代码补了只导出、不实现的桩：`RATE_LIMIT_*` 常量与 `rateLimitMarkerPath` 照抄，`parseResetAt` / `detectRateLimit` 一律返回 `undefined`）：

- `v1`：用例组 15 的 9 条全红。
- `v1_1`：用例组 28 红 13 条（`parseResetAt` 5、`detectRateLimit` 3、`sinceMs` 1、`LocalRunner` 3、批次字段校验 1；校验一条是红格取证后补写的，单独在同一副本上补测为红）。旧代码上仍然通过的 5 条是反例断言：时区无效 / 无 `resets` 返回 `undefined`、正常信封与 500 不算撞限、`agy` 普通失败不算、会话记录只有旧回执时判回执无效、新回执照取（后两者在旧代码上因会话记录路径不同碰巧成立）。

**撤回变异**（在工作区副本上逐刀改回，9 刀全部精准变红）：

| 刀 | 改动 | 变红断言 |
| :--- | :--- | :--- |
| M1 | 会话记录兜底不传 `sinceMs` | v1_1 `LocalRunner` 撞限一条、只有旧回执一条 |
| M2 | `claude` 任何 `is_error` 都当撞限 | v1_1 `detectRateLimit` 反例（500） |
| M3 | 去掉“钟点已过顺延到次日” | v1_1 `parseResetAt` 次日一条 |
| M4 | 撞限后不续接原会话、不用续跑提示词 | v1 (a) 续接一条 |
| M5 | 次数上限放宽一次 | v1 (c) 熔断一条 |
| M6 | 调用前不看全局标记 | v1 (e) |
| M7 | 不加 5 分钟缓冲 | v1 (a) 等待时长、(c) 熔断 |
| M8 | `status` 不显示 ⏳ | v1 (c) status、(f) |
| M9 | 不检查单次等待时长上限 | v1 (d) |

**覆盖面核对**（交接单“需要停下来问”第 1 条）：`tools/orchestrator/` 与 `tools/*.ts` 里 `runAgent(` 的调用点只有 `state_machine.ts` `callAgent` 一处，所有阶段都经这个入口，不需要停下来问。恢复时刻解析只用 `Intl.DateTimeFormat`，没有第三方库。

## 改动

- `tools/orchestrator/runner_local.ts`：
  - `lastStructuredOutput` / `receiptFromTranscript` 加可选 `sinceMs`：只认 `timestamp` 不早于该时刻的行，没有 `timestamp` 的行不认；不传时保持旧行为；
  - `runAgent` 记下调用开始时刻（减 2 秒余量）传给兜底；会话记录路径的 HOME 改取子进程环境（`this.env.HOME`，与 `claude` 自身一致，也让单测能指向临时目录）；
  - 新增 `RateLimitInfo`、`parseResetAt`（三种写法、IANA 时区两次校正覆盖夏令时、只给钟点时顺延到下一个、带月日且早于一天前时取次年、时区无效返回 `undefined`）、`detectRateLimit`（`claude` 信封三字段任一；`agy` 初版正则，提示取命中的那一行）；
  - 先做会话记录兜底，仍没有本次回执时才判额度上限；撞限时 `res.rateLimit`，`error` 写“额度上限：…”。
- `tools/orchestrator/types.ts`：`BatchDefaults.rate_limit_max_waits` / `rate_limit_max_wait_sec`（可选，进非负数校验）；`TaskRunState.rateLimitWait`；`RunAgentResult.rateLimit`；`LarkMessage.kind` 加 `rate_limit`。
- `tools/orchestrator/notifier_lark.ts`：`renderRateLimitCard`（橙色“【额度上限 · 自动等待 / 🟠】”：当前状态、自动续跑时刻与次数、需要立即处理的命令、实时进度）。
- `tools/orchestrator/state_machine.ts`：
  - `OrchOptions.sleep`；导出 `RATE_LIMIT_BUFFER_MS`、`RATE_LIMIT_PROBE_MS`、`DEFAULT_RATE_LIMIT_MAX_WAITS`、`DEFAULT_RATE_LIMIT_MAX_WAIT_SEC`、`RATE_LIMIT_CONTINUE_PROMPT`、`rateLimitMarkerPath`；
  - `waitGlobalRateLimit`（调用前看标记）、`waitAfterRateLimit`（写标记、步骤记录、问题索引、日志、通知、等待）、`blockRateLimit`（`RUNTIME_ERROR`，选项 A retry 续跑 / B 终止）；
  - `callAgent` 的 `runAgent` 调用包进循环：撞限且无回执、未超时才等待重试，`agentMs` 按每次调用累加（等待时长不计入）；成功后清 `rateLimitWait` 与本单写的已到期标记；
  - `formatTaskStatusLine`：无阻塞且在等待时显示“⏳ 等待额度恢复（cli，至 时刻[，已到点][，第 N 次]）”。
- `tools/tests/orchestrator_v1_test.ts`：用例组 15；`QueueItem.rateLimit`；`Env.ctx` 参数类型加 `now` / `sleep`。
- `tools/tests/orchestrator_v1_1_test.ts`：用例组 28。
- `docs/design/tools/agent_orchestrator_design.md`：§4.1 字段、§4.3“回执兜底与额度上限识别”、§4.4 第 5 条“额度上限自动等待续跑”、§5.2 改为八类并加 `rate_limit` 行、修改日志顶部一行。

## 修法性质

根本 3 / 补丁 0 / 临时措施 0。不新增 `TEMP(`。**无需更新台账**：本单不涉及缺陷台账条目（起因是运行事故，已写进交接单背景与编排设计修改日志）。

1. 会话记录兜底捡到旧回执：根本。兜底只认本次调用之后的回执，续接会话或历史复制都取不到上一步。
2. 额度上限识别：根本（`claude`）。读 CLI 信封的结构化字段，不靠文本猜。`agy` 是初版正则（见需留意第 1 条）。
3. 自动等待续跑与兜底熔断：根本。等待在唯一的 Agent 调用入口内完成，状态机不新增状态。

## 需留意事项（告知）

1. **`agy` 的识别是初版**：还没有真实样本，按 `429` / `RESOURCE_EXHAUSTED` / `quota` / `rate limit` 匹配 stdout 与 stderr，只在拿不到回执时才判。误判的代价是同一次调用最多白等 4 × 30 分钟后熔断。收到真实样本后应收紧。
2. **和交接单的一处口径差异**：交接单写“识别到额度上限时不走会话记录兜底”。实现改为先做兜底（已加时间下限，只认本次调用的回执），兜底拿到本次回执就照常收单，拿不到才判撞限。理由：Agent 交回执后又继续一轮才撞限时，工作已经交付，没必要等几个小时再续跑。有 `sinceMs` 后兜底不会再捡到旧回执，交接单担心的情况不会出现。由 v1_1 “撞限前本次调用已交 StructuredOutput 回执”一条锁住。请验收线确认。
3. **真实 CLI 未端到端实测**：`claude` 撞限信封按 2026-12-02 事故的原始输出构造，单测用 fake `claude` 输出同一信封；真实撞限要等下次额度用尽才能观察。
4. **全局标记只清本单写的、已到期的**：别的任务写的标记留着，到期后自然失效（入口只看未到期标记）。
5. **与 `T-20261202-orch-wave2-friction` 的合并冲突**：两单都改了 `runner_local.ts` `runAgent`（那边加子进程超时环境变量，这边加兜底与撞限）、两个测试文件的导入行与 `main` 用例列表（那边用例组 v1 14 / v1_1 27，这边 v1 15 / v1_1 28，已避开编号）。后合入的一单解冲突，两边都保留。
6. **`status` 文案比交接单多两项**：“已到点”（后台进程刚醒、还没清字段时）与“第 N 次”。

## 流程摩擦

1. 起草交接单时用户还在等 `B-20261202-std-prep-frontend` 恢复，事故现场（旧回执误判越界）靠人工清状态缓存解决；本单合入后同类事故不再需要人工介入。

## preflight

- `node tools/preflight.ts --task T-20261202-orch-rate-limit-wait --base develop`（HEAD `8aa3d0eb`）：退出码 0（1–5 PASS，6–9 SKIP：改动未触及 `compiler/`、`library/`、规范、台账与 `formal/`）。
- 唯一一条 WARN 来自另一个批次 `B-20261202-std-prep-frontend` 的 `plan.md` 状态列（该批次正在后台运行），与本单无关，没有改。

## 返工第 1 轮（验收退回：补测试锁）

验收线（`claude-acceptance`，2026-12-03，报告 [`2026-12-03_orch_rate_limit_wait_acceptance.md`](../../tests/2026-12-03_orch_rate_limit_wait_acceptance.md) §3、§5）退回：撤回变异 X3、X4 在实施方测试里仍全绿，判漏测（`test_gap`）。本轮只补测试断言，**不改 `tools/orchestrator/` 下的实现**。

**改了什么：**

- `tools/tests/orchestrator_v1_1_test.ts` 用例组 28 新增 1 条：`claude` 信封 `is_error: false` 且带 `api_error_status: 429`，以及 `is_error: false` 且只带 `api_error_type: "rate_limit_error"` → `detectRateLimit` 都返回 `undefined`（参照探针 A H05 第 2 条）。
- `tools/tests/orchestrator_v1_test.ts` 用例组 15 新增 (g)：预先存在别的任务写的 `agy` 全局标记，`until` 在 9 小时后（超过默认 `rate_limit_max_wait_sec` 8 小时）→ `runBatch` 后未调用 `agy`、未 sleep，任务进 `BLOCKED_HUMAN`，`block.gate_type === "RUNTIME_ERROR"`，背景含“其他批次”（照搬探针 B H08）。

**实测（工作区，测试改动已落盘、实现与 HEAD 一致）：**

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| tools 类型检查 | `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| 编排器单测 v1 | `node tools/tests/orchestrator_v1_test.ts` | 281 / 281 通过（原 280 + 新增 1），343 秒 |
| 编排器单测 v1.1 | `node tools/tests/orchestrator_v1_1_test.ts` | 230 / 230 通过（原 229 + 新增 1），7.7 秒 |

**撤回变异表追加（在本 worktree 临时改、跑完写回原文，`git diff -- tools/orchestrator/` 为空已核对）：**

| 刀 | 改动 | 结果 | 变红断言 |
| :--- | :--- | :--- | :--- |
| X3 | `runner_local.ts` `detectRateLimit` 删掉 `if (env["is_error"] !== true) return undefined;` | v1.1 通过 229、失败 1，退出码 1 | “detectRateLimit（claude）：is_error 不为 true 时，带 api_error_status 429 或 api_error_type rate_limit_error 残留字段也不算额度上限”（只此 1 条） |
| X4 | `state_machine.ts` `waitGlobalRateLimit` 把 `if (ms > lim.maxWaitMs) {` 改成 `if (false) {` | v1 通过 280、失败 1，退出码 1 | “限额 (g) 别的任务写的全局标记需等 9 小时（超过 8 小时上限）：不调用 agy、不 sleep，直接熔断 RUNTIME_ERROR 且背景写明“其他批次””（只此 1 条） |

两刀都精准变红，且只红新加的那一条。

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| preflight | `node tools/preflight.ts --task T-20261202-orch-rate-limit-wait --base develop`（HEAD `a970897c`，与最终提交只差本行与交接单一行文档） | 退出码 0（1–5 PASS，6–9 SKIP；唯一 WARN 仍是另一批次 `B-20261202-std-prep-frontend` 的 `plan.md` 状态列，与本单无关） |

说明：交接单新节标题用“## 返工完成情况汇总”而不是“## 返工完成情况”——preflight 第 2 项只认“完成情况汇总”字样的标题，用后者会判返工汇总缺失（首次提交 `c6d8de11` 实测第 2 项 FAIL），已改名。

**修法性质：** 本轮是补测试锁，不改实现；原 3 项修复的性质不变（根本 3 / 补丁 0 / 临时措施 0）。
