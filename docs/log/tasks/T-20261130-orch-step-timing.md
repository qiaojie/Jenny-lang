# T-20261130-orch-step-timing：编排器运行日志打印主控每步命令与耗时

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-11-30：“这次回归测试的时间还是很长，能不能把每步消耗的时间打印在运行日志里，所用的命令也打印一下”。背景是 B2 批次主控两次预检 7m6s / 11m9s，两次验收事实 25m6s / 32m52s，日志里看不出时间花在哪一步。

## 问题

`.orchestrator/logs/<批次>/daemon.log` 只记状态迁移。PREFLIGHT 与 ACCEPTING 阶段主控跑的命令，既不打印命令行，也没有分步耗时，只有步骤级的“测试耗时”总数。preflight 自己的 9 个检查项也不计时。

## 做了什么

1. **`tools/orchestrator/gates.ts`：**
   - 新增 `timedCmd` / `timedStep`。主控每条命令开始时写 `▶ <步骤>：<命令>（目录 …）`，结束时写 `✔/✘ <步骤>：退出码 N · 耗时 …`；命令抛异常时也记一条。
   - 覆盖的命令：preflight、regress、regress --catalog、regress --full --with-cli（复用时为 E16x 交叉校验）、patch_census、impact_scan、fuzz、fuzz 基线重放（两侧）、probes_script、formal_check。导出待验树和导出基准树也计时。
   - preflight 跑完后，按 `--json` 报告打印 `↳ preflight 分项耗时`（按耗时降序）。
   - regress 跑完后，按输出表格打印 `↳ regress 最慢 5 项`。
   - 每个门禁结束时打印一行 `分步耗时：A x · B y；合计 z`。
   - 新导出 `renderTimings`、`slowestRegressSuites`、`preflightItemTimes`；`GateEnv` 新增可选 `timings`。
2. **`tools/orchestrator/state_machine.ts`：** 门禁日志带前缀 `<任务>：[预检]` / `<任务>：[验收事实]`。分步汇总写进 `measurements` 的“预检分步耗时”和“验收事实分步耗时”，因此 `runs/<任务>.md` 的“主控实测”也会展示。
3. **`tools/preflight.ts`：** 9 个检查项逐项计时。
   - 汇总行改为 `[PASS] 1 四大真值源零漂移 · 12.3s`，末尾加一行 `preflight 总耗时 N 秒`。
   - `--json` 报告每项带 `durationMs`。
   - 计时方式：一项的耗时从本项开始算到下一项开始，项与项之间的零碎准备计入前一项。
   - 原有的 `[状态] 编号 名称` 前缀不变，按前缀匹配的使用方不受影响。
4. **设计文档：** `docs/design/tools/agent_orchestrator_design.md` 补充日志内容的说明。

**修法性质：** 新增可观测性，不改任何门禁判定口径和执行顺序。

## 验证

- **先红：**
  - 先写 `orchestrator_v1_test` 的 [T] 组与 case2 的 5 条日志 / measurements 断言，类型检查报缺导出。
  - 再写 `preflight_hooks_tickets_test` 第 0 组的 2 条计时断言，`JENNY_PHT_ONLY=0` 跑出 4 通过、2 失败。
- **后绿：**
  - `npm --prefix tools run typecheck`：0。
  - `node tools/tests/orchestrator_v1_test.ts`：258 通过 / 0 失败（原 249 条加新增 9 条）。
  - `node tools/tests/orchestrator_v1_1_test.ts`：211 通过 / 0 失败。
  - `node tools/tests/preflight_hooks_tickets_test.ts`：168 通过 / 0 失败。

## 没做 / 交接

- 改动从下一次启动编排器起生效。现有的 `daemon.log` 里没有分步数据，B2 那几次耗时具体花在哪一步，要等下一次跑批才能看到。
- ACCEPTING 中断恢复、复用上一轮事实这两条路径里，重新导出基准树的那一步没有计时（不跑测试，只是 git archive）。
- 验收线 Agent 自己跑的命令不在主控日志里，仍以验收报告为准。

## 流程摩擦

无。
