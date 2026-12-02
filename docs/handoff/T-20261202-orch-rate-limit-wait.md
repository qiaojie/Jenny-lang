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
