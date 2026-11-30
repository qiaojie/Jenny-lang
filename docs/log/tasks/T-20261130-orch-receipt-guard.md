# T-20261130-orch-receipt-guard：编排器防 claude 交回执后继续续跑、回执兜底

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30 直接交代（“好的，一起做一下”）。起因是 `T-20261129-d324-check-scope` 在 ACCEPTING 报“claude 回执无法解析”。

## 起因

验收会话 `e68cfcfc…` 的经过：
1. 05:07，验收线起了后台批量扫描，并用 `ScheduleWakeup` 定了 15 分钟后续跑。
2. 05:08，它按回执格式交了合法回执（PASS_WITH_NOTES，`960626e2`）。
3. 因为定时还没触发，进程没有退出。05:23 定时触发，会话又继续了一轮：补跑撤回变异，提交 `b1a5caab`，最后输出一段普通文字。
4. `claude -p` 只输出最后一轮的结果，编排器读到的不是回执，单子进入人工决策；另外空等了约 15 分钟。

**根因：**
- `--permission-mode bypassPermissions` 下，`--allowedTools` 只是免确认名单，并不限制可用工具，所以定时、后台工具照样能用。
- 解析回执时只看最后一段输出，前面已经交过的回执拿不到。

## 做了什么

1. **`tools/orchestrator/runner_local.ts`**：
   - 新增常量 `CLAUDE_DISALLOWED_TOOLS`（ScheduleWakeup、CronCreate、CronDelete、CronList、Monitor、RemoteTrigger、Agent、SendMessage、PushNotification）。`buildAgentInvocation` 调用 claude 时一律附 `--disallowedTools`。
   - 新增 `claudeTranscriptPath`、`lastStructuredOutput`、`receiptFromTranscript`。`runAgent` 在 claude 最终输出解析失败、没有超时、并且有 sessionId 时，读会话记录，取最后一次 StructuredOutput 回执；回执合法才采用，并在 `process_friction` 末尾追加一条兜底说明（`TRANSCRIPT_FALLBACK_FRICTION`）。信封解析本身不放宽。
2. **`tools/orchestrator/prompts.ts`**：通用规则加一条：“不要用后台任务、定时续跑或子智能体；长命令前台跑；交完回执即结束”。
3. **`tools/tests/orchestrator_v1_1_test.ts`**：补 3 种 allowedTools 下都带 `--disallowedTools`、agy 不带、会话记录取最后一次回执、非法 / 缺失回执返回 undefined、信封解析不放宽、路径编码，共 9 条断言。

**修法性质：** 根本解决（禁工具，堵住来源）+ 防御兜底（会话记录回退，标明为流程摩擦，可见、不静默）。

## 验证

- `npm --prefix tools run typecheck`：退出码 0。
- `node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败；`node tools/tests/orchestrator_v1_test.ts`：241 通过 / 0 失败。
- **真实 CLI 入口**：同一问题“有没有 ScheduleWakeup / Bash 工具”问 `claude -p`（haiku，bypassPermissions）。带 `--disallowedTools` 时答 `ScheduleWakeup=no Bash=yes`，不带时答 `ScheduleWakeup=yes Bash=yes`。

## 没做 / 交接

- 当时正在跑的 d324 后台进程（2026-11-30 05:32 由 `decide --choice A` 启动）加载的是改动前的代码，本次改动从下一次启动编排器起生效。
- agy 侧没有对应限制（agy 没有同类定时工具，未见同类问题）。

## 需留意事项（告知）

无。

## 流程摩擦

无。
