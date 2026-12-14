# T-20261202-orch-rate-limit-wait 独立验收报告

- **验收线：** `claude-acceptance`，2026-12-03
- **验收对象：** 分支 `T-20261202-orch-rate-limit-wait` @ `1bfb2a97`（实现提交 `3eb24f82`），起点 `c9c62652`
- **对齐方式：** 手动单。在 `git clone --shared` 临时克隆里把当前本地 `develop`（`a50183cb`）`--no-ff` 试合进本单分支，**无冲突**（`develop` 自起点以来没有改 `tools/`）；全部实测在这棵试合树（`3102f335`，只在临时克隆里存在）及其 `git archive` 导出副本上进行，测完删除。
- **交接单：** [`T-20261202-orch-rate-limit-wait`](../handoff/T-20261202-orch-rate-limit-wait.md)；任务日志：[`docs/log/tasks/T-20261202-orch-rate-limit-wait.md`](../log/tasks/T-20261202-orch-rate-limit-wait.md)
- **结论：** **退回返工**（`test_gap`，只补 2 条测试断言，可自动返工）。实现本身合格，3 项修复都是根本修法；撤回变异有 2 刀在实施方测试里不变红，按 [验收 SOP](../rules/acceptance_sop.md) §4 第 3 条判漏测。

## 1. 门禁实测（试合树 `3102f335`）

| 项 | 命令 | 结果 |
| :--- | :--- | :--- |
| tools 类型检查 | `compiler/node_modules/.bin/tsc -p tools/tsconfig.json --noEmit` | 退出码 0，0 错误 |
| 编排器单测 v1 | `node tools/tests/orchestrator_v1_test.ts` | 280 / 280 通过（与实施日志一致） |
| 编排器单测 v1.1 | `node tools/tests/orchestrator_v1_1_test.ts` | 229 / 229 通过（一致） |
| preflight / 钩子 / tickets | `node tools/tests/preflight_hooks_tickets_test.ts` | 168 / 168 通过（一致） |
| preflight | `node tools/preflight.ts --task T-20261202-orch-rate-limit-wait --base develop` | 退出码 0（1–5 PASS，6–9 SKIP：未触及 `compiler/`、`library/`、规范、台账、`formal/`） |
| 回归 | 导出副本 `node tools/regress.ts --full` | **45 / 45 + E16x** 通过（2893 条 × 5 遍差异 0），退出码 0，425.4 秒 |
| 清单 | 导出副本 `node tools/regress.ts --catalog` | 309 / 309 一致，退出码 0 |
| 文档链接 | `node compiler/tools/docs_audit.ts` | 失效链接 0（207 个文件） |
| `patch_census` / `impact_scan` / 新种子 `fuzz` | — | **不适用**：本单不改 `compiler/`、`library/`、规范，也不改检查器或 `jrt` |

实施日志所报数字（tsc 0、280 / 229 / 168、regress 45 / 45、catalog 309 / 309、docs_audit 0、preflight 退出码 0）逐项复现。`--with-cli` 按回归分档只在合入前跑，本单改动不被回归读取，未跑。

## 2. 改动审阅与修法性质（独立判定）

| # | 修复 | 规则唯一定义处 | 判定 | 理由 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | 会话记录兜底只认本次调用 | `runner_local.ts` `lastStructuredOutput(jsonl, sinceMs)` | **根本** | 按每行 `timestamp` 与调用开始时刻比较，续接会话和历史复制都取不到上一步回执；没有 `timestamp` 的行不认（失败关闭）。用 2026-12-02 事故的真实会话记录回放确认（H02）。 |
| 2 | 额度上限识别 | `runner_local.ts` `detectRateLimit` / `parseResetAt` | **根本**（`claude`）；`agy` 为交接单认可的初版正则 | `claude` 读信封结构化字段，不靠文本猜；只在没有回执时判定。三份真实撞限信封（11-28、12-02 两次）全部识别并解析出正确恢复时刻（H01）。 |
| 3 | 自动等待续跑与兜底熔断 | `state_machine.ts` `callAgent`（唯一 Agent 调用入口）+ `waitGlobalRateLimit` / `waitAfterRateLimit` / `blockRateLimit` | **根本** | 等待在唯一入口内完成，状态机不新增状态；已核实 `runAgent(` 在 `tools/` 里只有这一个调用点。 |

不新增 `TEMP(`；不涉及缺陷台账条目，台账无需收尾。

**实施方“请验收线确认”的口径差异——确认放行：** 交接单写“识别到额度上限时不走会话记录兜底”，实现改为先兜底（只认本次调用的回执）、拿不到才判撞限。加了 `sinceMs` 以后，交接单担心的“捡到旧回执”已经不会发生；先兜底只是让“本次已交回执、之后才撞限”的情况照常收单，不白等几小时，符合交接单的目标。这一口径已被 v1.1“撞限前本次调用已交 StructuredOutput 回执”一条锁住（撤回变异 X1 变红）。

## 3. 撤回变异（临时克隆里逐刀改、跑完即恢复）

实施方已做 9 刀（M1–M9）。验收线另选 5 刀，不与之重复：

| 刀 | 撤回内容 | 实施方测试 | 验收探针 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| X1 | 识别到撞限就不做会话记录兜底（恢复交接单原口径） | v1.1“撞限前本次调用已交 StructuredOutput 回执”**变红** | — | 锁住 |
| X2 | `clearRateLimitMarker` 不核对 `taskId`（会清掉别的单写的标记） | v1 限额 (e)“别的任务写的标记不清”**变红** | — | 锁住 |
| X3 | `detectRateLimit`（`claude`）去掉 `is_error === true` 守卫 | **全绿** | H05“is_error=false 但带 429 残留字段”变红 | **漏测** |
| X4 | `waitGlobalRateLimit` 去掉单次等待时长上限检查（他单写的超长标记照等） | **全绿** | H08 变红 | **漏测** |
| X5 | `lastStructuredOutput` 没有 `timestamp` 的行也认 | v1.1 `sinceMs` 反例一条**变红** | — | 锁住 |

X3 守的是交接单明文条件（“信封 `is_error === true`，且……”）；X4 守的是兜底上限在“调用前看全局标记”这条路径上的生效。两处实现都正确，但实施方测试没锁住，撤回后仍全绿。

## 4. 留出探针（环境与边界盲测）

探针源码：[`2026-12-03_orch_rate_limit_wait_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_orch_rate_limit_wait_probes/)（A 可独立运行；B 是要拼到 `orchestrator_v1_test.ts` 内部工具后面的片段，头部注释写了组装命令）。

| 编号 | 维度 | 内容 | 结果 |
| :--- | :--- | :--- | :--- |
| H01 | 真实样本 | 3 份真实撞限信封（`.orchestrator/logs` 里 2026-11-28 11:33、2026-12-02 12:26 / 12:31）→ 恢复时刻分别为 `11:40Z`、`13:20Z`、`13:20Z` | ✅ 3 / 3 |
| H02 | 真实样本 | 事故会话 `e9b3f016…` 的真实会话记录：不传 `sinceMs` 复现事故（捡到 12:18 的旧回执）；按 12:26 / 12:31 两次调用的开始时刻都取不到 | ✅ 2 / 2 |
| H03 | 真实入口 | 真实 `LocalRunner` + fake `claude` 原样输出真实信封 + 真实会话记录副本 → `rateLimit`、无回执、`error` 以“额度上限”开头 | ✅ |
| H04 | 解析边界 | `12pm` / `12am`、`10:20 PM`、全写月份、东京跨年（月日与只给钟点两种）、`UTC`、纽约夏令时开始当天、结束当天重复钟点、不带时区与 24 小时制返回 `undefined` | ✅ 10 / 10 |
| H05 | 误判反例 | `claude`：529 overloaded、`is_error=false` 带 429 残留、stderr 里的 429 文本都不算；只有 `usage_limit_reached` 也认；信封前有杂行仍识别；`agy` 提示截 300 字 | ✅ 6 / 6 |
| H06 | 中断恢复 | 周额度（10 小时）熔断 → 到点 `retry` → 续接原会话跑到 `READY_TO_MERGE`，全程不 sleep | ✅ |
| H07 | 阶段覆盖 | `ACCEPTING`（`claude`）撞限：等 35 分钟、续接验收会话并用续跑提示词、返工 0、`claude` 标记已清 | ✅ |
| H08 | 跨批次 | 他单写的全局标记需等 9 小时 → 不调用 Agent、不 sleep，直接熔断且背景写明“其他批次” | ✅ |
| H09 | 跨批次 | 撞限期间他单写了更晚的标记 → 本单不覆盖、不清，只等自己的 15 分钟 | ✅ |
| H10 | 批次配置 | `defaults.rate_limit_max_waits = 0` → 首次撞限即熔断 | ✅ |
| H11 | 真实 CLI 入口 | `node tools/orchestrator.ts status <batch>` 子进程，退出码 0，显示“⏳ 等待额度恢复（claude，至 …，第 1 次）” | ✅ |

合计 28 / 28 通过（A 22、B 6）。

## 5. 必改清单（返工）

1. `tools/tests/orchestrator_v1_1_test.ts` 用例组 28 补一条：`claude` 信封 `is_error: false` 且带 `api_error_status: 429`（或 `api_error_type: "rate_limit_error"`）→ `detectRateLimit` 返回 `undefined`。可照搬探针 A 的 H05 第 2 条。
2. `tools/tests/orchestrator_v1_test.ts` 用例组 15 补一条：预先存在别的任务写的全局标记、需要等待的时长超过 `rate_limit_max_wait_sec` → 不调用 Agent、不 sleep，进 `BLOCKED_HUMAN`（`RUNTIME_ERROR`）。可照搬探针 B 的 H08。
3. 补完后在任务日志的撤回变异表追加 X3、X4 两刀并确认变红；其余不用动。

`rework_assessment`：`kind = test_gap`，`same_root_cause = false`，`auto_rework_ok = true`（清单明确，照做即可）。

## 需留意事项（告知）

1. **实施方的口径差异已确认放行**（见 §2）。
2. **真实样本已回放：** 实施日志写“真实 CLI 撞限未端到端实测”。验收线用 `.orchestrator/logs` 里的 3 份真实撞限输出和事故会话的真实会话记录回放（H01–H03），识别与恢复时刻全部正确，事故场景不再捡到旧回执。真正的 CLI 撞限现场仍要等下次额度用尽才能观察。
3. **批次是串行的，等待会挡住整批：** `runBatch` 逐个推进任务，一个任务在等 `claude` 额度时，同批里只用 `agy` 的任务也一起等。交接单没要求并行，这里只做告知。
4. **后台进程重启后的两处细节：** ① 调用内的撞限次数计数是局部变量，重启后从 0 重新计（`rateLimitWait.waits` 只用于显示），所以 `rate_limit_max_waits` 的口径是“同一进程内同一次调用”；② 重启后入口先按全局标记等待（符合交接单 §3 第 4 条），但再次调用用的是原提示词而不是续跑提示词（会话号仍续接）。两点都不违反交接单，影响是重启后可能多等几轮、Agent 在续接会话里再看到一次原任务。
5. **`agy` 识别是初版宽匹配**（实施方已告知）：没有回执时 stdout / stderr 里出现 `quota` 等字样就会判撞限，最坏白等 4 × 30 分钟后熔断。收到真实样本后应收紧。
6. **与 `T-20261202-orch-wave2-friction` 的合并：** 当前 `develop` 试合无冲突；那一单还没合入，后合入的一单在 `runner_local.ts` `runAgent` 与两个测试文件的导入行、`main` 列表上解小冲突（用例组编号已避开）。

## 流程摩擦

1. 交接单“完成标准”写 `tsc` 0 错误、`docs_audit` 失效链接 0，但没写命令路径：仓库根目录 `npx tsc` 不可用（要用 `compiler/node_modules/.bin/tsc`，与 `preflight` 第 1 项一致），`docs_audit` 在 `compiler/tools/` 下。建议工具类交接单模板直接写出这两条命令。
