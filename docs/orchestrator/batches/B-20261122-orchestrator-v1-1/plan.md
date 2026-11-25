# 批次 `B-20261122-orchestrator-v1-1` 计划与执行记录

> **阅读导引：** 前半部分（§1～§6）为 **Agent 与编排器使用的精简索引与自动同步区块**；负责人请直接跳到 **[附录：给人看的任务说明与实施过程](#附录给人看的任务说明与实施过程)**。

## 1. 批次定位

- **批次目标**：基于首轮真实试跑 `B-20261122-d209-trial` 的反馈与实测日志，完成半自动化编排器 **V1.1** 8 项体验与可靠性升级。
- **范围与边界**：只改顶层 `tools/orchestrator*`、`tools/tests/` 及相关规范/设计文档；不新增第三方依赖，不动 `compiler/`、`library/` 与语言规范；`develop` 的合并与推送仍由用户人工执行。

## 2. 实施步骤与任务总表

<!-- ORCH:BEGIN:tasks -->
> 副本，由 plan_sync.ts 重写，勿手改。“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存（可由 git 重建）。

| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 当前状态 | 编排阶段 | 工作分支 | 链接 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| T-20261122-orchestrator-v1-1 | 编排器 V1.1 升级（默认后台/看门狗/耗时与Token遥测/模型与推理强度/两段式人话plan.md/瘦身飞书通知） | — | agy-code → claude-acceptance | 已验收/已关闭 | 已并入 develop（进度 6/6） | orch/T-20261122-orchestrator-v1-1 | [交接单](../../../handoff/T-20261122-orchestrator-v1-1.md) · [流水](runs/T-20261122-orchestrator-v1-1.md) |
<!-- ORCH:END:tasks -->

## 3. 逐任务步骤检查清单

<!-- ORCH:BEGIN:checklist -->
> 副本，由 plan_sync.ts 逐步勾选；提交号与摘要以 git 为准。

#### T-20261122-orchestrator-v1-1 · 编排器 V1.1 升级（默认后台/看门狗/耗时与Token遥测/模型与推理强度/两段式人话plan.md/瘦身飞书通知）

- [x] 交接单就位 — 交接单已在 origin/develop
- [x] 第 0 步：设计卡与 impact-predict（本单不需要，已跳过）
- [x] 第 0 步核对（本单不需要，已跳过）
- [x] 编码自检（含任务日志、完成情况汇总） — `2abadb3a` 返工全部收口：plan_sync 中和自由文本锚点串并整行定位、sanitizeLarkMd 深度扫描覆盖嵌套泛型、watch 非法心跳 NaN 失败关闭报警、后台拉起前校验批次与决策合法性、单测补齐 M6 续跑开工卡断言；导出副本 V1.1 单测 50/50、留出探针 67/67、10 刀变异全红、preflight 与全量 regress 40/40 全部通过。
- [x] preflight + 全量 regress + 推送工作分支 — `b6a7b32d` 退出码 0；regress 40/40；catalog 一致
- [x] 独立验收 — `0ea8c855` 返工复核通过：首轮 4 项必改（锚点注入、嵌套泛型、NaN 心跳、开工卡续跑漏测）加 1 项建议（后台拉起前校验）全部修复且被测试锁住，留出探针 71/71，单测 50/50，无健全性缺陷，已验收。
- [x] 预演合并 regress --full --with-cli — 预演合并 regress --full --with-cli 40/40
- [ ] 用户合入 develop
<!-- ORCH:END:checklist -->

## 4. 问题台账索引

<!-- ORCH:BEGIN:issues_index -->
> 副本。缺陷与临时措施的状态以 R15 台账（docs/tests/2026-11-06_r15_deferred_issues.md）为准；详情见 issues/。

| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P01 | T-20261122-orchestrator-v1-1 | 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-ar | 低 | 已处理 | [issues/T-20261122-orchestrator-v1-1.md](issues/T-20261122-orchestrator-v1-1.md) | — |
| P02 | T-20261122-orchestrator-v1-1 | 验收线退回：plan_sync.ts：渲染进锚点区块的 Agent 自由文本（human_note、unexpected_notes）要中和 `<!--` /  | 低 | 已处理 | [issues/T-20261122-orchestrator-v1-1.md](issues/T-20261122-orchestrator-v1-1.md) | — |
| P03 | T-20261122-orchestrator-v1-1 | 验收线在导出副本里改了 568 个允许范围之外的文件，已忽略不回写：compiler/.jenny-cache/node-compile/v26.12.1-ar | 低 | 已处理 | [issues/T-20261122-orchestrator-v1-1.md](issues/T-20261122-orchestrator-v1-1.md) | — |
<!-- ORCH:END:issues_index -->

## 5. 决策清单索引

<!-- ORCH:BEGIN:decisions_index -->
> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。

| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| — | — | 暂无 | — | — | — |
<!-- ORCH:END:decisions_index -->

## 6. 任务流水索引

<!-- ORCH:BEGIN:runs_index -->
> 副本。过程与实测数字以任务日志（docs/log/tasks/）和验收报告（docs/tests/）为准；详情见 runs/。

- **T-20261122-orchestrator-v1-1**：等待用户合并；返工 1 次，预检重试 0 次 · [流水](runs/T-20261122-orchestrator-v1-1.md) · [任务日志](../../../log/tasks/T-20261122-orchestrator-v1-1.md)

最近的状态推进（最多 30 条）：

- 2026-11-22T02:42:06.127Z · T-20261122-orchestrator-v1-1 · — → PENDING：从 git 与交接单重建：没有任务分支，从头开始
- 2026-11-22T02:42:08.387Z · T-20261122-orchestrator-v1-1 · PENDING → PREPARE：依赖已进入 origin/develop，交接单就位
- 2026-11-22T02:42:08.680Z · T-20261122-orchestrator-v1-1 · PREPARE → IMPLEMENTING：建好 orch/T-20261122-orchestrator-v1-1 与独立 worktree，本单不需要第 0 步
- 2026-11-22T03:01:08.135Z · T-20261122-orchestrator-v1-1 · IMPLEMENTING → PREFLIGHT：实施完成 86172bf3
- 2026-11-22T03:02:49.974Z · T-20261122-orchestrator-v1-1 · PREFLIGHT → ACCEPTING：preflight 与全量 regress 全绿，已推送 orch/T-20261122-orchestrator-v1-1
- 2026-11-22T03:10:20.995Z · T-20261122-orchestrator-v1-1 · ACCEPTING → IMPLEMENTING：验收要求返工（第 1 轮）：验收线退回
- 2026-11-22T03:16:46.234Z · T-20261122-orchestrator-v1-1 · IMPLEMENTING → PREFLIGHT：实施完成 2abadb3a
- 2026-11-22T03:18:26.430Z · T-20261122-orchestrator-v1-1 · PREFLIGHT → ACCEPTING：preflight 与全量 regress 全绿，已推送 orch/T-20261122-orchestrator-v1-1
- 2026-11-22T03:22:59.518Z · T-20261122-orchestrator-v1-1 · ACCEPTING → MERGE_GATE：独立验收通过（PASS_WITH_NOTES）
- 2026-11-22T03:26:26.777Z · T-20261122-orchestrator-v1-1 · MERGE_GATE → READY_TO_MERGE：预演合并门禁全绿，终态已推送 orch/T-20261122-orchestrator-v1-1
<!-- ORCH:END:runs_index -->

---

## 附录：给人看的任务说明与实施过程

> 本附录专门给项目负责人阅读。**附 1** 用人话讲清楚为什么要做、打算怎么改；**附 2** 将在后续（V1.1 落地后）由编排器在每完成一步后自动追加人话过程与耗时/Token 账单；**附 3** 汇总最终结果与需你留意的事。

### 附 1. 任务目标、背景与实施方案

#### 这次要解决什么问题？（背景）
我们刚用编排器 V1 跑完了第一张真实任务单 **`D209`**。整个自动流转和异构验收（Claude 真的抓出了 Agy 写错语法的闭包假绿测试并自动打回返工）效果很好，但实际用下来暴露了几个特别影响日常体验的痛点：

1. **怕断网、怕悄无声息挂掉**：现在 `run` 在终端前台跑，SSH 一断任务就断；如果进程半夜崩掉或卡死，也没有看门狗发飞书报警。
2. **飞书消息话多却没信息量**：任务开工时没有通知；跑完后收到的完成卡片全是模板话，根本看不出“这次到底改了啥代码”，预期内的测试写了一堆参数，预期外的真问题和 `.jenny-cache` 568 个垃圾缓存混在一起刷了两遍，甚至飞书还把泛型尖括号 `<T>` 当 HTML 标签吃掉了。
3. **`plan.md` 看不懂**：旧版 `plan.md` 里全是状态机流转记录，打开后还是不知道这个计划要解决什么问题、每一步实际做了什么、花了多少时间和 Token。
4. **耗时、Token 与模型配置不够透明可控**：虽然 `agy` 和 `claude` 命令行本身都会输出精确的 Token 和费用，但编排器现在没把它们和回归测试耗时统计出来；而且没把模型和思考强度（`--model` / `--effort`）完整传下去（上次 `claude` 没传参数默认跑了 Sonnet）。
5. **拍板太麻烦**：卡住需要你拍板时，得自己记任务号、拼长命令；我们希望以后可以直接在 Agent 对话里口头让 Agent 查卡点、讲人话、听你拍板后代为执行并后台续跑。

#### 打算怎么改？（方案）
一句话总结：**把编排器升级成“默认后台稳跑 + 异常自动报警 + 飞书说重点 + `plan.md` 附录说人话 + 对话里口头拍板”的实用版本（V1.1），零新增第三方依赖。**

1. **默认后台运行 + 看门狗**：以后 `run` / `decide` / `retry` 默认自动转入后台运行（加 `--fg` 才放前台），SSH 断开也不受影响；运行期间每 60 秒写一次心跳文件，程序崩溃时尽量发 🔴 飞书报警；新增 `orchestrator.ts watch` 命令（配一条 5 分钟的 cron），一旦发现进程意外退出或超过 15 分钟无心跳，立刻去重发 🔴 飞书告警。
2. **模型与推理强度可控**：批次清单和单任务配置都支持明确指定 `impl_model` / `impl_effort` / `accept_model` / `accept_effort`，透传给 `agy` 和 `claude`。
3. **精确算账（总耗时、测试耗时、Token 与费用）**：编排器自己计时区分“Agent 耗时”和“跑回归测试的耗时”；直接读取 `agy` / `claude` 原生 JSON 里的 Token 和美元费用，并针对实测发现的“续接会话累计口径差异”按会话精确去重，绝不重复叠加。
4. **飞书消息彻底瘦身**：
   - 新增 **🔵 开工卡**（3 行说清做什么、用什么模型、详情在哪）；
   - 重写 **🟢 完成卡**（先用人话说清“做了什么”，预期内测试一句话带过，附总耗时/测试耗时/消耗，预期外问题提炼成短条目——没有就整段不显示）；
   - 自动转义 `<T>` 尖括号，防止飞书吞泛型字符；去掉多余双句号。
5. **`plan.md` 拆成两半（前半给工具，附录给人看）**：保留前面精简的机器索引，在附录里专门给人看——**附 1** 用人话讲背景和方案；每个 Agent 的回执增加 `human_note`，每完成一步自动往 **附 2** 追加一段人话说明，并写清楚 Agent 名字、模型、推理强度、消耗 Token、Agent 耗时和测试耗时；**附 3** 汇总总账和需要你留意的预期外完整详情。
6. **修掉 `.jenny-cache` 误报**：验收回写检查自动忽略 `.jenny-cache/`、`node_modules/` 等运行期缓存，彻底消灭“568 个越界文件”的假警报。
7. **无参数 `status` + 对话拍板红线**：以后直接跑 `node tools/orchestrator.ts status` 不带参数就能总览所有活跃批次和待拍板任务；在协作规范里写死红线——你可以在对话里让 Agent 查卡点和代敲 `decide`，但 Agent 严禁未经你明确说出选择就替你拍板。

#### 不做什么
- 不装任何新的 npm 包；
- 不碰 Jenny 编译器源码、标准库和语言规范；
- 不改“只有用户能合入和推送 `develop`”的安全红线；
- 暂不做飞书长连接反向点按钮（V2）和跨机器 SSH 调度（V3），保持现有预留接口不变。

#### 详细文档链接
- V1.1 完整工程设计（附录 C）：[agent_orchestrator_design.md](../../../design/tools/agent_orchestrator_design.md)
- 本次任务交接单与验收标准：[T-20261122-orchestrator-v1-1.md](../../../handoff/T-20261122-orchestrator-v1-1.md)
- 协作规范（编排模式条款）：[agent_collaboration.md](../../../rules/agent_collaboration.md)
- 编排器现行入口源码：[tools/orchestrator.ts](../../../../tools/orchestrator.ts)

---

### 附 2. 实施与验收过程（待开工后逐步追加）

<!-- ORCH:BEGIN:human_log -->
（任务尚未启动；每完成一个实施或验收步骤，将在此追加一段人话说明，以及 Agent 名称、模型与推理强度、Token、Agent 耗时、测试耗时与产出链接。）
<!-- ORCH:END:human_log -->

---

### 附 3. 最终结果与需你留意的事

<!-- ORCH:BEGIN:human_summary -->
（待任务验收与合入前门禁完成后自动汇总。）
<!-- ORCH:END:human_summary -->
