# T-20261126-orch-acceptance-self-commit：验收线在 git worktree 里自己提交，写入规则只留一份

- **Agent：** `claude-code`（实施）→ `claude-acceptance`（独立验收）
- **交接单：** [`docs/handoff/T-20261126-orch-acceptance-self-commit.md`](../../handoff/T-20261126-orch-acceptance-self-commit.md)
- **分支 / 工作位置：** `T-20261126-orch-acceptance-self-commit`，worktree `/home/ubuntu/workspace/.worktrees/jenny/orch-acceptance-self-commit`，起点 `origin/develop` @ `ad81ed1e`
- **执行模式：** 手动单，不走编排

---

## 第 0 步

### 0.1 结构设计卡

**基准：** `ad81ed1e`。

**现状断言（文件:行号）：**

- `tools/orchestrator/state_machine.ts:1228` `doAccepting`：`tip = headOf(wt)` 取在登记 fuzz 种子**之前**；事实采集 `computeAcceptanceFacts` 导出 `exportDir`（无 `.git`）→ 登记种子并 `commitPaths` → `callAgent(cwd = exportDir)` → `syncBackAcceptance(exportDir, wt, hp, tip)` → 按回执 `commitPaths(..., sb.copied)`。
- `state_machine.ts:623` `syncBackAcceptance`：逐文件比对导出副本与任务 worktree，按 4 类白名单回写，越界文件只进 `violations`，调用方记一条“验收线越界改动”问题后**丢弃**。
- `tools/orchestrator/prompts.ts:62` `NO_GIT_ACCEPT_NOTE`、`prompts.ts:136` `promptAccepting`：可写范围是手写文字，与 `syncBackAcceptance` 各写一份。
- `tools/preflight.ts:1100` `hookPreCommit`：只查禁止路径、密钥、真值源和 tools 类型检查，不认识验收提交。
- `tools/orchestrator/runner_local.ts:27` `CLAUDE_ALLOWED_TOOLS = "Read,Glob,Grep,Bash,Edit,Write"` + `bypassPermissions`：验收线本来就有完整 Bash，能 `cd` 到任何目录执行 git。
- **实测：** 主仓库 `git config core.hooksPath` = `.githooks`，该目录不存在（`.gitignore` 里登记了 `.githooks`）。即 `tools/githooks/` 现在在主检出和各编排 worktree 里都**不生效**。交接单第 3 节的钩子要真正拦住验收提交，必须由编排器为验收子进程单独启用（见下文“改什么”第 4 条）。

**新旧数据流对照：**

| 环节 | 旧 | 新 |
| :--- | :--- | :--- |
| 验收线工作目录 | `git archive` 导出副本（无 `.git`） | `git worktree add -b orch/<TaskID>-acc <任务 worktree>-acc <tip>`；`<tip>` 取登记 fuzz 种子并提交**之后**的任务分支提交 |
| 谁提交 | 编排器 `syncBackAcceptance` 拷回后 `commitPaths` | 验收线自己 `git add` + `git commit`（可多次） |
| 写入规则 | 提示词文字 + `syncBackAcceptance` 代码，各一份 | `accept_rules.ts` 的 `ACCEPT_WRITE_RULES` / `checkAcceptanceChange`，钩子、收单、提示词三处共用 |
| 越界处理 | 回写时丢弃，只记问题 | 提交时钩子拒绝；收单复查不通过则续接会话一次要求追加修正提交，仍不通过进 `BLOCKED_HUMAN`，保留 acc 分支 |
| 进任务分支 | 拷文件后提交 | 任务分支 `merge --ff-only orch/<TaskID>-acc` |
| 基线副本 | `exportArchive(merge-base)` 只读 | 不变 |
| 第 0 步核对 | 导出副本只读 | 不变 |

**改什么：**

1. 新建 `tools/orchestrator/accept_rules.ts`：`ACCEPT_WRITE_RULES`（5 条，带人话说明）、`checkAcceptanceChange(path, old | null, new | null, ctx)`、`renderAcceptWriteRules(handoffRel)`、`acceptanceBranchOf(taskId)` / `ACC_BRANCH_RE`、`acceptanceStagedViolations(root, taskId)`（钩子用）。`proposalStatusOnlyViolation` 移入，`state_machine.ts` 保留同名再导出。新增“本单交接单只许末尾追加”校验。
2. `state_machine.ts` `doAccepting`：改为在 acc worktree 里调验收线；新增 `intakeAcceptance`（历史 + 内容 + 未提交改动三类检查 → ff-only → 占位号兜底 → 清理）；不通过时续接同一会话（`acceptSessionId`）一次；仍不通过进 `BLOCKED_HUMAN`。删除 `syncBackAcceptance` 及其 `walk` / `SYNC_BACK_IGNORE_*`。
3. `prompts.ts`：`NO_GIT_ACCEPT_NOTE` 换成验收 worktree 说明；可写范围由 `renderAcceptWriteRules` 生成；台账新号改为直接 `ledger_seq.ts alloc`，占位号降为兜底；新增 `promptAcceptWriteFix`（续接时的违规清单）。
4. `runner_local.ts` / `types.ts`：`RunAgentOpts.env`（子进程额外环境变量）。验收子进程注入 `GIT_CONFIG_COUNT=1`、`GIT_CONFIG_KEY_0=core.hooksPath`、`GIT_CONFIG_VALUE_0=<acc worktree>/tools/githooks`，只对这个子进程启用仓库钩子，不改用户 git 配置。
5. `preflight.ts` `hookPreCommit`：当前分支匹配 `orch/<TaskID>-acc` 时调用 `acceptanceStagedViolations`（动态 `import`，避免 `preflight.ts` ↔ `accept_rules.ts` 循环依赖）。对照基准取 acc 起点 `<tip>`（编排器写入每个 worktree 私有的 `git rev-parse --git-path jenny-acceptance.json`；缺失时用 `merge-base HEAD orch/<TaskID>`），不取 `HEAD`：否则验收线第二次提交修改自己刚新建的后续交接单会被误判为“改既有交接单”。
6. 文档：设计文档第 5 条原则、`ACCEPTING` 行、权限说明、§6.1 第 3 条、修改日志；`agent_collaboration.md` §6 验收线一条；`acceptance_sop.md` §2；`tools/README.md`。

**不改什么：** 第 0 步核对、实施线、合并门禁；可写范围本身（除新增的交接单只许追加）；`ledger_seq.ts` 发号协议；不推送任何分支（acc 分支只在本地）。

**状态机：** 改 `doAccepting`、`callAgent`（透传 `env`）；新增 `intakeAcceptance`、`prepareAcceptWorktree`、`cleanupAcceptWorktree`；`TaskRunState` 新增 `accPending`（验收回执已返回、尚未收单的现场：回执、起点、分支、路径、是否已续接）。`handleRework`、`ensureConclusion`、`blockFromReceipt`、`recordAccept` 逻辑不变，只把文件来源从 `sb.copied` 换成 `git diff --name-only <tip> <acc>`。

**续接会话：** `callAgent` 以 `field: "acceptSessionId"` 调用时取 `t.acceptSessionId` 传给 `runAgent.sessionId`，claude 端拼 `--resume <id>`（`runner_local.ts:74`）。现有复核轮已经在用这条路续接同一验收会话，可直接复用，**交接单“resume 不能可靠续接”这一停下条件不成立**。

**中断恢复：**

- 回执已返回、收单前崩溃：`accPending` 已落盘 → 重进 `ACCEPTING` 时跳过事实与调用，直接收单。
- 验收线运行中崩溃（没有回执）：重进时事实按 `lastAcceptedTip` 复用（种子提交不触及重测目录），`<tip>` 不变；acc 分支存在且是 `<tip>` 的后代 → 复用现有 acc worktree（保留已提交的部分产出，worktree 缺失则按分支重建），续接会话。
- acc 分支存在但不是当前 `<tip>` 的后代、且没有 `accPending`（残留）：失败关闭，进 `BLOCKED_HUMAN`（RUNTIME_ERROR），提示人工确认后删除再 retry。
- 越界熔断后用户 retry：`accPending` 仍在、已续接过 → 直接重新收单（不再续接），用户可先在 acc 分支上手工追加修正提交。

**违规门类：** 沿用 `RUNTIME_ERROR`（不新增门类，免得改通知 / 决策单 / 计划渲染的门类表）；标题“验收线写入越界（续接 1 次后仍未修正）”，选项 A 人工在 acc 分支追加修正提交后 retry（重新收单）、B 终止本单。

**独立性：** 验收 worktree 与主仓库共享 `.git`，验收线能 `git log` 看到实施线在任务分支上的提交。但它原本就有完整 Bash 与 `bypassPermissions`，导出副本模式下同样能进主仓库执行 git；实施线未提交的草稿不在 git 里，换成 worktree 也看不到。验收 SOP 本来就要求对照 merge-base 审 diff。**交接单“影响独立性”这一停下条件不成立。**

**必做失败关闭防线清单：**

| 编号 | 未识别情形 | 处理 |
| :--- | :--- | :--- |
| FC-1 | 路径不在 `ACCEPT_WRITE_RULES` 任何一条里 | `checkAcceptanceChange` 返回“不在验收线可写范围内”，钩子拒绝 / 收单拒绝 |
| FC-2 | 本单交接单被删除或前文被改 | 返回违规，不部分采用 |
| FC-3 | 既有交接单（非本单）被改或删 | 返回违规 |
| FC-4 | 台账被删、或 `checkLedgerAppendOnly` 报错（含占位号干跑替换后） | 返回违规 |
| FC-5 | 提案被新建、删除或改到状态行以外 | 返回违规 |
| FC-6 | acc 不是 `<tip>` 的后代 / 含合并提交 / 提交主题不带 `[<accept_agent_id>]` | 收单历史检查拒绝 |
| FC-7 | acc worktree 有未提交改动（受 `.gitignore` 约束） | 收单拒绝，续接时一并要求处理 |
| FC-8 | `merge --ff-only` 失败 | 进 `BLOCKED_HUMAN`（RUNTIME_ERROR），保留 acc |
| FC-9 | 残留 acc 分支（非后代、无 `accPending`） | 进 `BLOCKED_HUMAN`，不覆盖、不删除 |
| FC-10 | 钩子取不到起点 `<tip>` | 退到 `HEAD` 比对（只会更严），不放行 |

### 0.2 `syncBackAcceptance` 职责清点

| 现有职责 | 新设计里的承接 |
| :--- | :--- |
| 忽略运行期缓存目录（`.jenny-cache`、`node_modules`、`__pycache__`、`.DS_Store`） | 只看已提交内容。这些路径都在 `.gitignore` 里，`git status` 与 `git add -A` 都不会带上；若强行 `add -f` 提交，按 FC-1 拒绝并给出原因（比静默忽略更明确） |
| 忽略主控在导出后改过的文件（`tip` 比对，如 fuzz 种子登记表） | acc 从种子提交**之后**的 `<tip>` 拉出，主控的改动已在起点里，不再出现在 `<tip>..acc` 的 diff 中；职责自然消失 |
| 新建后续交接单放行、禁改其他既有交接单 | `ACCEPT_WRITE_RULES` 第 3 条 + FC-3；“新建”按起点 `<tip>` 判断 |
| 本单交接单回写 | 第 2 条，新增“只许末尾追加”（FC-2） |
| `docs/tests/**` 回写 | 第 1 条 |
| 台账只追加；含占位号时先干跑替换再校验，通过后才领号 | `checkAcceptanceChange` 内保留干跑替换 + `checkLedgerAppendOnly`；提示词改为验收线直接 `ledger_seq.ts alloc` 领正式号；收单 ff 后若仍有占位号，由主控领号、跨 `<tip>..acc` 改动的文本文件替换后单独提交，并记一条流程摩擦 |
| 提案只改状态行 | 第 5 条，复用 `proposalStatusOnlyViolation` |
| 越界清单记入问题索引 | 改为：钩子当场拒绝；收单违规续接一次；仍违规进 `BLOCKED_HUMAN`（决策单列出全部违规），并记问题。**不再丢弃后继续** |
| 回写文件清单供步骤日志链接（`sb.copied`） | 改用 `git diff --name-only <tip> <acc>` |

全部接住，无放弃项。

### 0.3 依赖“导出副本 + 回写”的现有单测

| 用例 | 处置 |
| :--- | :--- |
| V1 `MockRunner.runAgent` 的 `ACCEPTING` 分支（在 `cwd` 写报告与结论，不提交） | **改写**：写完后以 `claude-acceptance` 身份提交（`--no-verify`，同时模拟绕过钩子） |
| V1 :373 “验收线提示词说明导出副本没有 .git、不要 git add / commit” | **改写**：第 0 步核对仍断言无 `.git`；正式验收改为断言验收 worktree、自己提交、可写范围由规则生成 |
| V1 :381 “验收报告被回写进工作分支” | **保留**断言，路径改为经 ff 合入 |
| V1 :711 “越界改 compiler/：不回写，记入问题，完成卡…” | **改写**为完成标准 2：收单拒绝 → 续接一次 → 仍越界 `BLOCKED_HUMAN`、acc 保留；另加续接后修正通过的正例 |
| V1 :535 claude 参数 | **保留** |
| V1.1 用例 8（`syncBackAcceptance` 忽略缓存、台账只追加、卡片台账、占位号、提案状态行） | **改写**为 `checkAcceptanceChange` 单元断言（同一组输入），占位号干跑保留；“忽略缓存”改为断言缓存路径提交时报 FC-1 |
| V1.1 :1546 / :1551 第 0 步核对与正式验收提示词、权限 | :1546 **保留**（第 0 步不变）；:1551 **改写**措辞（出口改由收单检查把关） |
| V1.1 :2296 / :2298 撤回变异副本说明（“复制整个导出副本”） | **改写**为“复制整个验收 worktree” |
| V1.1 各 fake runner 的 `exportArchive` | **保留**（第 0 步核对与基线副本仍用） |
| V1.1 :1768 等在 `exportArchive` 返回目录里写首轮报告的验收 mock | **改写**：写在 acc worktree 并提交 |

新增：事故重放、越界三类（钩子 + 收单）、历史两类、提示词一致性、钩子单元用例，见 §2。

### 0.4 停下条件核对

- `resume` 续接：可用（见上）。
- 独立性：无新增暴露（见上）。
- 职责承接：全部接住（§0.2）。

三条均不触发，继续实施。

---

## 需留意事项（告知）

- 主仓库 `core.hooksPath = .githooks` 指向不存在的目录，`tools/githooks/` 目前在主检出与编排 worktree 里都不执行。本单只为验收子进程注入钩子路径，没改你的 git 配置；是否在主检出启用（`git config core.hooksPath tools/githooks`）由你决定。

## 流程摩擦

- 无（实施中补充）。
