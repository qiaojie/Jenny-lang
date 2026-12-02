# T-20261202-orch-rate-limit-wait：编排器识别 Agent 额度上限并自动等待续跑

- **来自 / 交给：** claude-code（起草，用户 2026-12-02 确认方案）→ claude-code（实施）→ `claude-acceptance`（独立验收）
- **执行模式：** **手动单，不走编排**（改 `tools/orchestrator/`）。
- **分支和起点：** 从本文档所在提交的 `develop` 建分支 `T-20261202-orch-rate-limit-wait`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261202-orch-rate-limit-wait`。
- **与其他单的关系：** [`T-20261202-orch-wave2-friction`](./T-20261202-orch-wave2-friction.md)（待验收）也改了 `runner_local.ts` `runAgent` 的子进程环境一行；两单都从 `develop` 开工，后合入的一单在合入时解这处小冲突（两边改动都保留）。
- **合入时机：** 编排器后台进程启动时加载 `tools/`；由用户在编排器空闲时合入。
- **结构设计卡：** 不适用（不改 AST / 编译器；状态机不新增状态，额度等待在 Agent 调用入口内完成）。
- **落地的提案：** 无。

## 背景

2026-12-02 `B-20261202-std-prep-frontend` 的正式验收会话一启动就撞上 Claude 5 小时额度（429），出现两个问题：

1. **没有识别额度**：`claude` CLI 的输出信封里已有明确标记，编排器没读：

   ```
   "is_error": true, "api_error_status": 429, "api_error_type": "rate_limit_error",
   "api_error": "usage_limit_reached", "result": "You've hit your 5-hour limit · resets 10:20pm (Asia/Tokyo)"
   ```

   于是这次调用被当成“拿不到回执”处理。
2. **会话记录兜底捡到旧回执**：`receiptFromTranscript` 取的是会话记录里**全部历史**中最后一次 StructuredOutput。验收续接的是合并解冲突那一步的会话，所以拿到了上一步的旧回执（PASS），收单时因为没有验收报告，被误判成“验收线写入越界”熔断。用户只能人工清状态缓存后 `retry`。

本单让编排器认出额度上限，自动等到恢复后续跑；同时根治兜底取到旧回执的问题。

## 要做什么

### 1. 识别额度上限（`runner_local.ts`）

1. 新增纯函数 `detectRateLimit(stdout, stderr, cli, now)`，返回 `{ message, resetAt? } | undefined`，只在**没有解析出合法回执**时调用（避免把回执正文里提到的“429”当成限额）：
   - `claude`：信封 `is_error === true`，且 `api_error_status === 429`、`api_error_type === "rate_limit_error"`、`api_error === "usage_limit_reached"` 三者有一即认定；从 `result` 文本解析恢复时间。支持 `resets 10:20pm (Asia/Tokyo)`、`resets 8pm (Asia/Tokyo)`、`resets Dec 5, 3pm (Asia/Tokyo)` 三种写法；时区按括号里的 IANA 名换算；只给钟点时取 `now` 之后最近的那个时刻；解析不出时间就不带 `resetAt`。
   - `agy`：还没有真实样本。在 stdout / stderr 里按 `429`、`RESOURCE_EXHAUSTED`、`quota`、`rate limit`（不区分大小写）匹配，作为初版；收到真实样本后再收紧。
2. `RunAgentResult`（`types.ts`）新增 `rateLimit?: { message: string; resetAt?: string }`；`runAgent` 识别到额度上限时填上这个字段，并且**不走会话记录兜底**。

### 2. 根治会话记录兜底取到旧回执

`receiptFromTranscript` / `lastStructuredOutput` 加一个时间下限：只认时间戳不早于本次调用开始时刻的 StructuredOutput（会话记录每行都有 `timestamp`）。`runAgent` 记下调用开始时刻并传入。没有时间戳的行不算。这样无论续接原会话，还是 CLI 把历史复制进新会话文件，都取不到上一步的回执。

### 3. 自动等待并续跑（`state_machine.ts` `callAgent`）

1. 调用 Agent 之前，先看全局额度标记 `.orchestrator/rate_limit/<cli>.json`（`{ until, message, batchId, taskId, at }`）：未过期就先等到 `until`，避免多个批次轮流撞限。
2. `runAgent` 返回 `rateLimit` 时：
   - 这次不算返工轮次，不算预检重试，不进 `BLOCKED_HUMAN`；
   - 计算等待截止 `until`：有 `resetAt` 时取 `resetAt` 加缓冲（默认 5 分钟）；没有时取 `now` 加试探间隔（默认 30 分钟）；
   - 写全局标记；任务状态记 `rateLimitWait = { cli, until, message, waits }`；加一条步骤记录“额度上限，等待至 HH:MM”；日志一行；发一张 🟠 通知卡（新增卡片类型 `rate_limit`，写明恢复时间与“需要立即处理可 `abort` 或停掉后台进程”）；
   - 等待期间心跳照常（后台进程用 `setInterval` 写心跳，不受影响）；等待时长不计入 Agent 用时；
   - 等到之后再次调用：有会话号时续接原会话，提示词为“额度已恢复，请继续完成上一条消息的任务；如果还没开始，就按上一条消息从头执行，最后照原要求交 JSON 回执”；没有会话号时原样重发原提示词；
   - 成功拿到回执后清掉 `rateLimitWait` 与全局标记（只清本单写的、且 `until` 已过的标记）。
3. **兜底上限**（批次 `defaults` 新增可选字段，带校验与默认值）：
   - `rate_limit_max_waits`（默认 4）：同一次调用连续撞限超过这个次数；
   - `rate_limit_max_wait_sec`（默认 28800，即 8 小时）：单次需要等待的时长超过这个值（如周额度）。

   两者任一触发即进 `BLOCKED_HUMAN`（`RUNTIME_ERROR`），标题写“额度上限（自动等待超限）”，背景写明恢复时间与已等次数；选项 A“到时间后 retry 续跑”、B“终止本单”。
4. 后台进程重启后：任务回到原阶段重新调用 Agent，入口先看全局标记，未过期就接着等，不会立刻重发。
5. 等待用的 `sleep` 与 `now` 从 `OrchOptions` 注入（新增 `sleep?: (ms) => Promise<void>`），供单测替换。

### 4. 可见性

- `status` 对处于额度等待的任务显示“⏳ 等待额度恢复（<cli>，至 <本地时间>）”。
- 编排设计文档对应正文与修改日志各补一处。

## 不做什么

- 不改 `runner_chat.ts`（`std_factory` 的 HTTP 执行器已有 429 重试）。
- 不改编译器、规范、SOP。
- 不做跨机器的额度共享（全局标记只在本机 `.orchestrator/` 下）。

## 需要停下来问

- 发现某个阶段的 Agent 调用不经过 `callAgent`，自动等待覆盖不到；
- 恢复时间解析需要依赖第三方库。

## 完成标准

1. **先红后绿单测**，至少覆盖：
   - `detectRateLimit`：三种恢复时间写法与时区换算、只给钟点时跨日顺延、没有时间的提示、正常回执不误判、`agy` 匹配；
   - 会话记录兜底：早于调用开始的 StructuredOutput 不取，之后的照取；
   - 真实 `LocalRunner` 调用 fake `claude`（输出额度信封，并伪造一份含旧回执的会话记录）：返回 `rateLimit`，不带回执；
   - 状态机：
     - 撞限一次后自动等待并续跑到 `READY_TO_MERGE`：`sleep` 时长正确、`reworkCount` 不变、有步骤记录与通知卡、第二次调用带会话号和续跑提示；
     - 连续撞限超过上限、单次等待超过上限，都会熔断；
     - 预先存在未过期的全局标记时，先等再调；
     - 成功后清标记；
   - `status` 显示等待中。
   - 关键断言做撤回变异确认变红，记进任务日志。
2. `tsc` 0 错误；`orchestrator_v1_test`、`orchestrator_v1_1_test`、`preflight_hooks_tickets_test` 全过；`preflight --task T-20261202-orch-rate-limit-wait --base develop` 退出码 0；`docs_audit` 失效链接 0；导出副本 `regress` 与 `--catalog` 全绿。
3. 任务日志 `docs/log/tasks/T-20261202-orch-rate-limit-wait.md`；本文末“完成情况汇总”写 `🔎 自检通过，待独立验收`。

## 完成后

提交到本单分支（主题带 `[claude-code]`，结尾带 `Agent:`、`Task:`、`Co-Authored-By`），**不推送、不合入**；交 `claude-acceptance` 独立验收。

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-02
- **结果：** “要做什么”1～4 全部完成：
  - `claude` 撞限按信封结构化字段识别，解析恢复时刻（三种写法、IANA 时区、跨日 / 跨年）；`agy` 初版正则；
  - 会话记录兜底只认本次调用开始之后的回执，根治捡到上一步旧回执；
  - `callAgent` 调用前看全局额度标记；撞限不算返工，等到恢复 + 5 分钟（无时刻按 30 分钟试探）续接原会话；超出 `rate_limit_max_waits`（4）或 `rate_limit_max_wait_sec`（8 小时）熔断 `RUNTIME_ERROR`；
  - 🟠 `rate_limit` 通知卡、步骤记录、`status` ⏳；编排设计同步。

  修法性质：根本 3 / 补丁 0 / 临时措施 0。
- **口径差异（请验收线确认）：** 交接单写“撞限时不走会话记录兜底”；实现改为先兜底（只认本次调用的回执），拿到本次回执就照常收单，拿不到才判撞限。理由见任务日志“需留意事项”第 2 条。
- **提交：** `3eb24f82`（实现、单测与编排设计），随后 `docs(tasks)` 提交任务日志与本汇总。分支未推送、未合入。
- **验证（提交态实测）：**
  - `tsc` 0 错误；
  - 单测 `v1` 280/280、`v1_1` 229/229、`preflight_hooks_tickets` 168/168；
  - 导出副本 `regress` 45/45、`--catalog` 309/309；`docs_audit` 失效链接 0；
  - 实现前红格：`v1` 9 条、`v1_1` 13 条；撤回变异 9 刀全部精准变红。
- **没做 / 遗留：** 交接单范围内没有缩减。`agy` 撞限还没有真实样本，正则待收紧；真实 CLI 撞限未端到端实测（要等下次额度用尽）。
- **下一步：** 交 `claude-acceptance` 独立验收；通过后由用户在编排器空闲时合入 `develop`（与 `T-20261202-orch-wave2-friction` 在 `runner_local.ts` 与两个测试文件有小冲突，后合入的一单解），并在 `todo.md` 勾选本单。
- **任务日志：** [`docs/log/tasks/T-20261202-orch-rate-limit-wait.md`](../log/tasks/T-20261202-orch-rate-limit-wait.md)

## 验收结论

- **结论：** 退回返工
- **验收线和时间：** `claude-acceptance`，2026-12-03；验收对象 `1bfb2a97`（试合当前 `develop` `a50183cb` 无冲突）
- **报告：** [`2026-12-03_orch_rate_limit_wait_acceptance.md`](../tests/2026-12-03_orch_rate_limit_wait_acceptance.md)
- **实测：** tsc 0；单测 280 / 229 / 168 全过；preflight 退出码 0；导出副本 `regress --full` 45 / 45 + E16x、`--catalog` 309 / 309；docs_audit 失效链接 0；留出探针 28 / 28 通过（含真实撞限信封与事故会话记录回放）。
- **修法性质：** 根本 3 / 补丁 0 / 临时措施 0（与实施方一致）。实施方提出的口径差异（先做只认本次调用的兜底，拿不到才判撞限）确认放行。
- **退回原因：** 撤回变异 5 刀里有 2 刀在实施方测试中仍全绿（X3 去掉 `is_error` 守卫、X4 去掉“他单标记超出单次等待上限即熔断”），按验收 SOP §4 判漏测。
- **必改清单：**
  1. v1.1 用例组 28 补：`is_error: false` 且带 429 字段的信封不算撞限；
  2. v1 用例组 15 补：他单写的全局标记需等时长超上限 → 不调用 Agent、不 sleep，直接熔断 `RUNTIME_ERROR`；
  3. 任务日志撤回变异表追加 X3、X4 并确认变红。
- **返工评估：** `test_gap`，非同根因，可自动返工；复核只核这 2 条断言与 2 刀变异。

## 返工完成情况汇总

- **状态：** 🔎 自检通过，待独立验收复核
- **实施线和时间：** `claude-code`，2026-12-03
- **必改清单逐条：**
  1. v1.1 用例组 28 已补：`is_error: false` 且带 `api_error_status: 429` / 只带 `api_error_type: "rate_limit_error"` 的信封 → `detectRateLimit` 返回 `undefined`；
  2. v1 用例组 15 已补 (g)：他单写的全局标记需等 9 小时（超过默认 8 小时上限）→ 不调用 `agy`、不 sleep，进 `BLOCKED_HUMAN`（`RUNTIME_ERROR`），背景含“其他批次”；
  3. 撤回变异 X3、X4 已在任务日志追加，两刀都只红新加的那一条断言。
- **实测：** tsc 0 错误；v1 281 / 281、v1.1 230 / 230 全过；preflight 退出码 0（1–5 PASS，6–9 SKIP）。
- **不改实现：** `tools/orchestrator/` 与 HEAD 一致。
- **详情：** 任务日志 [`T-20261202-orch-rate-limit-wait.md`](../log/tasks/T-20261202-orch-rate-limit-wait.md)“返工第 1 轮（验收退回：补测试锁）”。

## 复核结论

- **结论：** 已验收
- **验收线和时间：** `claude-acceptance`，2026-12-03；返工提交 `b1915c00`，合入前对齐的合并提交 `4a2be901`（已含 `T-20261202-orch-wave2-friction`）
- **报告：** [`2026-12-03_orch_rate_limit_wait_acceptance_rework.md`](../tests/2026-12-03_orch_rate_limit_wait_acceptance_rework.md)
- **实测：** 合并树上 tsc 0；单测 299 / 236 / 168 全过；preflight 全部通过；导出副本 `regress --full --with-cli` 45 / 45 + E16x（6 遍差异 0）、`--catalog` 309 / 309；docs_audit 0；首轮探针 28 / 28；X3、X4 撤回变异均精准变红。
- **修法性质：** 根本 3 / 补丁 0 / 临时措施 0。
