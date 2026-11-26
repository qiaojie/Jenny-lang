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

**实施中补充（设计卡修订，2026-11-26）：**

- 越界熔断或验收中途超时后，编排器会把决策单、`plan.md` 同步提交到任务分支，任务分支随之前进，retry 时无法 `ff-only`。`landAcceptance` 的处理：任务分支自起点以来只多了 `docs/orchestrator/` 下的编排器记录提交时，按原样 cherry-pick acc 的提交（仍为线性历史）；其他情况失败关闭（FC-8）。acc 尖已是任务分支祖先时视为已并入（幂等，覆盖“并入后、清理前中断”和“领号失败后 retry”）。
- `retryTask` / `decideTask` 对非 hold 动作会往交接单末尾追加“人工决策记录”，与验收线追加的结论同在交接单末尾，cherry-pick 必冲突。验收进行中（存在 `accRun`）时，这段记录先存进 `accRun.deferredHandoff`，验收产出并入后再补进交接单并单独提交。
- 占位号兜底领号失败时，改为给出明确原因的 `BLOCKED_HUMAN`（retry 可续），不报“编排器内部异常”。
- `abort --cleanup` 一并清理 acc worktree 与分支（不带 `--cleanup` 时保留作证据）。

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

---

## 1. 计划（短计划：工具切片）

- **目标：** 交接单“目标设计” 1～5 节全部落地；“不做什么”四条不碰。
- **改动：** 见设计卡“改什么”与“实施中补充”。
- **验收：** 交接单“完成标准” 1～6。

## 2. G2 先红

单测先改（V1 新增用例组 6c 前 6 格、改写 :373 / :381 / 越界旧用例；V1.1 改写用例 8 为 `checkAcceptanceChange` 单元 + 钩子 + 提示词一致性），在改状态机之前跑 V1：

- `orchestrator_v1_test.ts`：**7 红**（`通过 171 条断言，失败 7 条`）——越界续接、续接后熔断、续接后修正、改写交接单前文、合并提交、非后代历史、正式验收提示词。
- 事故重放格在旧代码上为绿：直接原因已由 `808283d1` 修掉（`syncBackAcceptance` 放行新建交接单），本格锁的是新路径（acc 提交 → 收单 → ff-only）。
- V1.1 改写后的用例 8 在旧代码上无法编译（引用尚不存在的 `promptAcceptWriteFix` 与新签名），属“红”。

实现后补的集成格（V1 6c (g)～(j)）在首版实现上 3 红，暴露出设计卡未覆盖的两处（retry 时任务分支已前进、人工决策记录与验收结论在交接单末尾冲突）和测试环境缺发号分支，已按“实施中补充”修正。

## 3. 实现摘要

| 文件 | 改动 |
| :--- | :--- |
| `tools/orchestrator/accept_rules.ts`（新） | `ACCEPT_WRITE_RULES`、`checkAcceptanceChange`、`renderAcceptWriteRules`、`proposalStatusOnlyViolation`（迁入）、`acceptanceStagedViolations` / `readAcceptContext`（钩子用） |
| `tools/orchestrator/state_machine.ts` | 删除 `syncBackAcceptance`；新增 `prepareAcceptWorktree`、`inspectAcceptance`、`landAcceptance`、`removeAcceptWorktree`、`acceptHookEnv`、`addFriction`；重写 `doAccepting` 的调用与收单段；`callAgent` 透传 `env`；`recordDecisionFiles` 延后交接单记录；`abortTask` 清理 acc |
| `tools/orchestrator/prompts.ts` | `acceptWorktreeNote`（可写范围由规则生成）、`promptAccepting` 新签名、`promptAcceptWriteFix`；台账新号改 `ledger_seq.ts alloc` |
| `tools/orchestrator/types.ts` / `runner_local.ts` | `RunAgentOpts.env`、`TaskRunState.accRun`；`runAgent` 合并子进程环境 |
| `tools/preflight.ts` | `hookPreCommit` 识别 `orch/<TaskID>-acc`，越界拒绝并打印可写范围，越界时跳过 `*-check` 与 tsc |
| 文档 | 设计文档（原则 5、§2.2、§3.2、`ACCEPTING` 行、写入规则节、权限、§6.1、§6.2、修改日志）、`agent_collaboration.md` §6、`acceptance_sop.md` §2、`tools/README.md`、`tools/githooks/pre-commit` 文件头 |

**修法性质：** 全部为根本解决（以唯一规则 + 自提交 + 收单复查替换“导出副本 + 白名单回写”），无临时补丁，未新增 `TEMP` 标记。

## 4. G4 提交态自检（`0a0ee631`，`git archive HEAD` 导出副本）

- `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json`：0 错误
- `node tools/tests/orchestrator_v1_test.ts`：**183 / 183**
- `node tools/tests/orchestrator_v1_1_test.ts`：**145 / 145**
- `node tools/tests/preflight_hooks_tickets_test.ts`：**121 / 121**
- `node tools/tests/ledger_seq_test.ts`：**12 / 12**
- `node compiler/tools/docs_audit.ts`：核心文档失效链接 **0**（150 个文件）
- `node tools/preflight.ts --task T-20261126-orch-acceptance-self-commit --base origin/develop`：首跑（`0a0ee631`）仅第 2 项未过（交接单缺完成情况汇总，属预期）；汇总提交 `b79af40c` 后复跑**退出码 0，全部通过**（另有 2 条 WARN：`B-20261125-s2-3-2-arena-jrt`、`B-20261126-s2-3-3-arena-closeout` 的 plan.md 任务行状态滞后，与本单无关）

**撤回变异（工作区副本）：**

| 刀 | 变异 | 结果 |
| :--- | :--- | :--- |
| M1 | 提示词里由 `renderAcceptWriteRules` 生成的可写范围换成手写文字 | V1.1 一致性用例转红（144 / 145） |
| M2 | `inspectAcceptance` 内容检查改回“忽略越界” | V1 越界续接、续接后熔断、续接后修正、改写交接单前文 4 条转红 |

**防线清单对照（文件:行号，`0a0ee631`）：** FC-1 `accept_rules.ts:126`；FC-2 `accept_rules.ts:107`；FC-3 `accept_rules.ts:112`；FC-4 `accept_rules.ts:117`；FC-5 `accept_rules.ts:123`；FC-6 `state_machine.ts:679`、`state_machine.ts:683`、`state_machine.ts:687`；FC-7 `state_machine.ts:671`；FC-8 `state_machine.ts:1355`；FC-9 `state_machine.ts:627`；FC-10 `accept_rules.ts:151`；钩子入口 `tools/preflight.ts:1106`。

## 5. 完成标准对照

| 标准 | 用例 |
| :--- | :--- |
| 1 事故重放 | V1 6c (a) |
| 2 越界：钩子拒绝 compiler/src | V1.1 用例 8 钩子格 |
| 2 越界：绕过钩子后收单拒绝 → 续接一次 → 仍越界 `BLOCKED_HUMAN`、acc 保留 | V1 6c (b)；续接后修正通过 (c) |
| 2 改写台账既有轨迹、改写本单交接单前文 | 钩子：V1.1 用例 8；收单：V1 6c (d)（交接单）；台账走同一 `checkAcceptanceChange`，单元格覆盖 |
| 3 历史：含合并提交 / 非后代 | V1 6c (e)、(f) |
| 4 一致性 + 撤回变异 | V1.1 用例 8 提示词格；M1、M2 |
| 5 门禁 | §4 |
| 6 文档闭环 | 本日志、交接单汇总 |

额外覆盖：越界熔断后人工修正再 retry（cherry-pick 并入、人工决策记录延后补记）(g)；验收中途超时后 retry 复用 acc 与事实 (h)；残留 acc 失败关闭 (i)；占位号兜底与钩子环境变量 (j)。

## 需留意事项（告知）

- **主仓库钩子当前不生效：** `core.hooksPath = .githooks` 指向不存在的目录，`tools/githooks/` 在主检出与各编排 worktree 里都不执行。本单只为验收子进程注入钩子路径，没改你的 git 配置；是否在主检出改为 `git config core.hooksPath tools/githooks` 由你决定。
- **合入时机：** 编排器后台进程从主工作区加载 `tools/`；合入 `develop` 时不能有批次停在 `ACCEPTING`（旧进程内存里是导出副本流程，新代码按 `accRun` 走 worktree）。合入后用 `watch` 或重新 `run` 让后台加载新代码。本单未合入，合入时各批次所处阶段由合入方记录。
- **钩子随任务分支版本走：** 验收 worktree 用的是任务分支里的 `tools/preflight.ts`。本单合入前建的任务分支没有验收分支识别逻辑，钩子不会拦，由收单兜底；之后新开的任务分支自动生效。
- **第 0 步核对**仍用无 `.git` 导出副本（交接单要求不改）。
- **commit-msg 钩子**也会对验收提交生效（同一 `core.hooksPath`），要求主题前缀与 `Agent:` / `Task:` 尾标；提示词已写明格式。

## 流程摩擦

- 交接单要求钩子拦截验收提交，但没提到主仓库钩子实际未启用；第 0 步实测才发现，改为子进程级注入。
- 交接单的“越界熔断后 retry”与“ff-only”两条在现有编排器行为下互相矛盾（熔断本身就会往任务分支提交记录），设计卡未预见，实施中补了 cherry-pick 与人工决策记录延后补记两处。

## 没做 / 交接

- **提交：** `0a0ee631`（实现 + 文档）、文末汇总提交（日志与交接单汇总）。均未推送。
- **未做：** 主检出 `core.hooksPath` 的修正（属用户配置，未动）；真实 `claude` CLI 端到端验收一轮（单测用假 runner 与真 git；钩子用直接调用 `hookPreCommit` 验证，未在真实 `git commit` 里经壳脚本触发）。
- **状态：** 🔎 自检通过，待独立验收。验收线按交接单要求用本单新机制之前的方式验收。

---

## 6. 返工 1（验收退回：阻断缺陷 B1，2026-11-26）

**验收结论：** 退回返工（[报告](../../tests/2026-11-26_orch_acceptance_self_commit_acceptance.md)，验收提交 `d108a658`）。B1：acc 分支上经真实 CLI 入口跑 pre-commit 钩子，`preflight.ts`（入口，`if (import.meta.main) { process.exitCode = await main(...) }` 顶层 `await`）在 `hookPreCommit` 里 `await import("./orchestrator/accept_rules.ts")`，而 `accept_rules.ts` 直接（`git`、`checkLedgerAppendOnly`）并经 `ledger_seq.ts`（`git`、`repoRootOf`）反向导入 `preflight.ts`，要等入口求值完成，入口又在等这次 import，事件循环空转，Node 以 13 退出，所有验收提交都被拒。

**我原来的判断错在哪：** 设计卡写“动态 `import`，避免循环依赖”——动态 import 只把循环推迟到运行时，循环本身还在；而单测都以 import 方式调用 `hookPreCommit`（那时 `preflight.ts` 不是入口，没有挂着的顶层 `await`），测不到。

### 6.1 R1 根本修法：拆掉循环

- 新建叶子模块 `tools/lib/git_exec.ts`（`GitResult`、`git`、`repoRootOf`、`showAt`）与 `tools/lib/ledger_rules.ts`（`splitRow`、台账文档解析、`checkLedgerStructure`、`parseLedgerRows`、`normStatus`、`checkLedgerAppendOnly`、`checkLedgerSetAppendOnly`、`FENCE_RE`），两者只依赖 Node 内置模块。代码从 `preflight.ts` 原样搬出，`preflight.ts` 改为导入并原样再导出，旧调用方（`gates.ts`、`runner_local.ts`、`store.ts`、`state_machine.ts`、单测等）不改。
- `accept_rules.ts` 只从叶子模块导入；`ledger_seq.ts` 的 `git`、`repoRootOf` 改从 `lib/git_exec.ts` 导入。`accept_rules.ts` 的导入闭包里不再有 `preflight.ts`。
- `hookPreCommit` 改为静态导入 `accept_rules.ts`（不靠去掉顶层 `await` 绕开）。
- `tools/tsconfig.json` 纳入 `./lib/**/*.ts`。
- 修法性质：**根本**（消除循环本身），无临时补丁。

### 6.2 R2 锁死：经真实入口的钩子用例（V1.1 用例 8c）

临时仓库、acc 分支，被测 `tools/` 与 Agent 登记表拷入（不入暂存区）：

1. `node tools/preflight.ts --hook pre-commit`：合法改动 → 退出码 0，无“unsettled top-level await”；
2. 同上：越界改 `compiler/src/x.ts` → 退出码 1，打印违规原因与可写范围；
3. 经 `tools/githooks/pre-commit` 壳脚本的真实 `git commit`（`core.hooksPath` 指向临时仓库的 `tools/githooks`）：合法改动提交成功（pre-commit 与 commit-msg 都放行）；
4. 同上：越界改动被拒，HEAD 不动，打印原因。

### 6.3 R3 同类组合排查

扫描 `tools/` 与 `compiler/` 下全部受追踪 `.ts`：带顶层 `await` 的模块 6 个（`tools/preflight.ts`、`tools/orchestrator.ts`、`tools/tests/orchestrator_v1_test.ts`、`tools/tests/orchestrator_v1_1_test.ts`、`compiler/tests/grammar/run_tests.ts`、`compiler/tests/sema/run_tests.ts`）。逐个求导入闭包（静态 + 动态 `import`），修复后**没有一个绕回自身**；`compiler/tests/sema/run_tests.ts` 有 11 处动态 import，均不成环。同一扫描套在修复前的 `2cd60953` 上能命中 `preflight.ts`（方法有效）。`tickets.ts`、`ledger_seq.ts` 有 CLI 入口但无顶层 `await`。**其他同类组合：无。**

为防复发，把这一扫描做成常驻守卫（V1.1 用例 8g）：`tools/` 下带顶层 `await` 的模块，其导入闭包（含动态 import）不得绕回自身。

### 6.4 先红与撤回变异

- 修复前（`2cd60953`）：验收线复现脚本 `repro_hook_tla.sh` 的 CLI 入口格报 `Detected unsettled top-level await at tools/preflight.ts:1191`；修复后（`34638b75`）同一脚本 CLI 入口与 import 方式均退出码 0。
- **M3（恢复循环：`accept_rules.ts` 改回从 `preflight.ts` 导入、钩子改回动态 import）**：V1.1 用例 8c 的 4 格与守卫 8g 共 **5 条转红**（145 / 150）。

### 6.5 G4 提交态自检（`34638b75`，`git archive HEAD` 导出副本）

- `tsc -p tools/tsconfig.json`：0 错误
- `orchestrator_v1_test.ts`：**183 / 183**
- `orchestrator_v1_1_test.ts`：**150 / 150**（+5：8c 四格、8g 守卫）
- `preflight_hooks_tickets_test.ts`：**121 / 121**
- `ledger_seq_test.ts`：**12 / 12**
- `docs_audit`：失效链接 **0**（150 个文件）
- `preflight --task T-20261126-orch-acceptance-self-commit --base origin/develop`：汇总提交 `aa7561be` 上**退出码 0，全部通过**

### 6.6 需留意事项（告知）

- 验收报告“需留意”第 2 条（`docs/tests/**` 可写范围偏宽：允许软链、允许改 `docs/tests/patch_census.py` 与全局 `fuzz_seeds.json`）是改造前既有的口径，验收线明确本单不要求；本返工未改，留作后续收紧 `ACCEPT_WRITE_RULES` 的候选。
- 其余同首轮（主仓库 `core.hooksPath` 指向不存在的 `.githooks`；合入时不能有批次停在 `ACCEPTING`）。

### 6.7 流程摩擦

- 同意验收线意见：涉及 git 钩子的工具单，完成标准应写明“经真实入口跑一次”。本单已用 8c 补上；规则文本是否补这一句由用户定。

### 6.8 没做 / 交接

- 提交：`34638b75`（返工修复与用例）、本汇总提交；未推送。
- 未做：真实 `claude` CLI 端到端验收一轮（同首轮）。
- 状态：🔎 自检通过，待独立复核。
