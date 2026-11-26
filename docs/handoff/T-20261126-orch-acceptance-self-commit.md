# T-20261126-orch-acceptance-self-commit：验收线改在 git worktree 里自己提交，写入规则只留一份，越界不再静默丢弃

- **来自 / 交给：** claude-code（起草，用户 2026-11-26 确认方向）→ 实施方待用户指派（建议 `claude-code`）→ `claude-acceptance`（独立验收）
- **执行模式：** 手动单，**不走编排**。本单改的就是编排器的验收阶段，用编排器跑自己风险太大。
- **分支和起点：** 从最新 `origin/develop` 建 `T-20261126-orch-acceptance-self-commit`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/orch-acceptance-self-commit`，不碰主工作区。
- **合入时机：** 编排器后台进程从主工作区加载 `tools/`。合入 `develop` 时，不能有批次正停在 `ACCEPTING`。合入后用 `watch` 或重新 `run` 让后台进程加载新代码，并在任务日志写明合入时各批次所处阶段。
- **结构设计卡：** 需要，写在任务日志开头（见第 0 步）。不是编译器改动，但要换掉验收阶段的工作目录和回写机制。
- **必读：**
  - [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 第 5 条设计原则、§4 状态表 `ACCEPTING` 行、权限说明（`CLAUDE_ALLOWED_TOOLS`）、§“导出副本 + 白名单回写”；
  - [`tools/orchestrator/state_machine.ts`](../../tools/orchestrator/state_machine.ts)：`syncBackAcceptance()`、`proposalStatusOnlyViolation()`、`doAccepting` 段（`exportArchive` → `callAgent` → `syncBackAcceptance` → `commitPaths`）、`ensureConclusion()`；
  - [`tools/orchestrator/prompts.ts`](../../tools/orchestrator/prompts.ts)：`NO_GIT_ACCEPT_NOTE` 和 `promptAccepting` 里的可写范围文字；
  - [`tools/preflight.ts`](../../tools/preflight.ts) `--hook pre-commit`，以及 [`tools/githooks/`](../../tools/githooks/pre-commit)；
  - [`tools/ledger_seq.ts`](../../tools/ledger_seq.ts)：`checkLedgerAppendOnly`、`findLedgerPlaceholders`、`allocLedgerIds`；
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §6（编排模式下验收线的回写范围）、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §2；
  - 事故记录：[批次 wave1b 问题详情](../orchestrator/batches/B-20261125-s2-wave1b/issues/T-20261125-d242-d245-decl-rules.md) P15、P18、P19，以及 [`2026-11-26_d242_d245_decl_rules_acceptance_rework2.md`](../tests/2026-11-26_d242_d245_decl_rules_acceptance_rework2.md) §8。

## 背景

`T-20261125-d242-d245-decl-rules` 的验收线三轮都新建了规范回填交接单 `T-20261126-pattern-head-spec-backfill.md`，三轮都没进分支，最后只能把草稿塞进验收报告附录。直接原因已在 `808283d1`（2026-11-26 13:42）修掉：`syncBackAcceptance()` 现在放行新建的 `docs/handoff/T-*.md`。但这次暴露了两个结构问题，补一条规则治不了：

1. **规则写了两份。** 验收线能写哪些文件，`prompts.ts` 用文字告诉验收线一遍，`syncBackAcceptance()` 的代码又判一遍。提示词先写了“可以新建后续交接单”，代码却只收本单交接单，两边对不上，没有任何检查能发现。
2. **越界的文件被悄悄丢掉。** 回写时越界的文件直接忽略，只在问题索引记一条“低”。验收线在会话里看不到自己的产出被丢，下一轮照写，照丢。

用户 2026-11-26 定的方向：验收线自己写、自己提交。规则仍然要有（铁律 6：验收线不改 `compiler/`、`library/` 和规范；台账只追加），但要做到两点：只在一处定义；违反时当场拒绝、当场可改，不再事后悄悄丢。

## 目标设计

### 1. 写入规则只留一份

- 新建 `tools/orchestrator/accept_rules.ts`，把 `syncBackAcceptance()` 里的路径分类和内容校验抽出来，导出：
  - `ACCEPT_WRITE_RULES`：可写路径的声明式清单（`docs/tests/**`；本单交接单只许末尾追加；新建 `docs/handoff/T-*.md`；`docs/ledger/*.md`（不含 `README.md`）只许追加；`docs/design/specs/proposal/*.md` 只许改状态行）。每条带一句人话说明。
  - `checkAcceptanceChange(path, oldText | null, newText | null, ctx)`：返回 `null` 或违规原因。复用现有的 `checkLedgerAppendOnly` 和 `proposalStatusOnlyViolation`。
  - 本单交接单“只许末尾追加”现在没有校验，借这次补上：新文本必须以旧文本开头。
- 三处调用方都只读这一份：
  1. pre-commit 钩子（见第 3 节）；
  2. 编排器收单（见第 4 节）；
  3. 提示词：`prompts.ts` 里可写范围的文字由 `ACCEPT_WRITE_RULES` 生成，不再手写。
- 单测断言提示词里列出的可写范围与 `ACCEPT_WRITE_RULES` 逐条一致。以后改规则只改一处。

### 2. 验收线在自己的 git worktree 里工作

- `ACCEPTING` 不再给验收线 `git archive` 导出的无 `.git` 副本，改为 `git worktree add -b orch/<TaskID>-acc <验收 worktree 路径> <tip>`。`<tip>` 是主控登记 fuzz 种子并提交**之后**的任务分支提交，路径与任务 worktree 同级，如 `.worktrees/jenny/orch-<TaskID>-acc`。
- 和 `PREPARE` 一样软链 `compiler/node_modules`，并登记 `.git/info/exclude`。
- 验收线照常写报告、探针和台账，写完自己 `git add` + `git commit`：
  - 提交主题前加 `[claude-acceptance]`，结尾带 `Agent:`、`Task:` 和 `Co-Authored-By`，由现有 commit-msg 钩子检查；
  - 允许分多次提交，不许 `push`、`rebase`、`reset`、`commit --amend`，也不许合并别的分支。
- 基线对照副本仍用 `exportArchive(merge-base)` 导出、只读，不变。
- 撤回变异和批量跑探针仍在 `/tmp` 下的临时副本里做，不在验收 worktree 里改 `compiler/`。万一误改了，第 3 节的钩子会拒绝提交。
- **台账新编号**：验收线有了 git，可以直接跑 `node tools/ledger_seq.ts alloc D <数量> --task <TaskID>` 领正式号，提示词改成这样要求。`D_NEW_1` 这类占位号的替换逻辑保留作兜底：收单时还有占位号，就由主控领号替换后单独提交一次，并记一条流程摩擦。
- 第 0 步核对（`STEP0_REVIEW`）本来就只读，**不改**，仍用导出副本。

### 3. pre-commit 钩子当场拒绝

- `preflight.ts --hook pre-commit` 识别验收提交：当前分支名匹配 `orch/*-acc` 时，对暂存区每个改动文件拿 `HEAD:<path>` 与暂存版本调用 `checkAcceptanceChange`。
- 有违规就拒绝提交，逐条打印原因和可写范围说明，验收线在会话里当场就能看到、当场改。
- 别的分支行为不变。

### 4. 编排器收单：同一函数再查一遍，不悄悄丢

验收线可以用 `JENNY_SKIP_HOOKS=1` 跳过钩子，所以收单时必须兜底复查：

1. **历史检查：** `orch/<TaskID>-acc` 必须是 `<tip>` 的后代，`<tip>..acc` 之间没有合并提交，每个提交主题都带 `[<accept_agent_id>]`。
2. **内容检查：** 对 `git diff <tip> <acc>` 的每个文件调用同一个 `checkAcceptanceChange`。
3. **通过：** 任务分支 `git merge --ff-only` 到 acc 的最新提交；再按回执补结论（`ensureConclusion`，没写结论时由主控补，沿用现有逻辑）；最后删除验收 worktree 和本地 acc 分支。
4. **不通过：** **不丢、不部分采用。** 带着违规清单续接同一个验收会话（`resume`），要求它在 acc 分支上**追加**修正提交（不改写历史）后重交回执，**最多 1 次**。仍不通过就进 `BLOCKED_HUMAN`，并保留 acc 分支和 worktree 作为证据。门类沿用现有 `RUNTIME_ERROR`，或新增 `ACCEPT_WRITE_VIOLATION`，实施方二选一，写进设计卡。
5. **没有任何提交：** 回执说已验收、却一个提交都没有时，沿用现有 `ensureConclusion` 由主控补结论并提交，记一条流程摩擦。
6. **acc 分支只在本地，不推送。** 用户的推送授权只覆盖 `orch/<任务 ID>`。

### 5. 文档同步

- 设计文档 `agent_orchestrator_design.md`：第 5 条设计原则、§4 `ACCEPTING` 行、权限说明、“导出副本 + 白名单回写”一节，以及修改日志。
- `agent_collaboration.md` §6“验收线”一条、`acceptance_sop.md` §2（编排模式下的工作目录与提交方式）、`tools/README.md`。
- 已有的规则文本只改与本单相关的句子，不重写章节。

## 第 0 步（写进任务日志，写完再动手）

1. **结构设计卡：**
   - 新旧数据流对照：导出副本 → `syncBackAcceptance` → `commitPaths`，换成验收 worktree → 自己提交 → 收单检查 → `ff-only`；
   - 状态机里哪些函数改、哪些不动；
   - `resume` 续接验收会话的现有能力：`callAgent` 的 `acceptSessionId` 是否能直接复用；
   - 中断恢复：后台进程在验收中途崩溃后 `watch` 续跑，acc worktree 已存在时怎么处理。
2. **清点 `syncBackAcceptance` 现在承担的全部职责**，在新设计里逐项找到承接，或写明放弃及理由（MEMORY §4 “删除或替换机制前先清点它承担的全部职责”）。至少包括：
   - 忽略缓存目录；
   - 忽略主控自己在导出后改过的文件（`tip` 比对，如 `fuzz_seeds.json`）；
   - 新建交接单放行；
   - 台账只追加、先干跑再领号；
   - 提案只改状态行；
   - 越界清单记入问题索引。
3. **列出现有单测里依赖“导出副本 + 回写”的用例**，逐条标明改写、保留还是删除。

## 不做什么

- 不改第 0 步核对、实施线和合并门禁的流程。
- 不放宽可写范围本身：可写的路径和内容规则与现状一致，只换执行方式，外加“本单交接单只许末尾追加”这一条新校验。
- 不改 `ledger_seq.ts` 的发号协议。
- 不推送任何分支；本单合入 `develop` 由用户执行。

## 需要停下来问

- `resume` 不能可靠续接验收会话。这时退回“重开一个会话并附违规清单”需要用户同意，因为会多一轮费用。
- 实测发现 worktree 方式让验收线能看到实施线的 git 历史，影响独立性（例如能读到实施线未提交的草稿分支）。
- 清点职责时发现某项职责在新设计里接不住。

## 完成标准

1. **事故重放用例：** 用假 runner 模拟验收线在 acc 分支上新建 `docs/handoff/T-*.md` 并提交，收单后该文件出现在任务分支上。
2. **越界用例：**
   - 验收线提交改了 `compiler/src/*.ts`：钩子拒绝；
   - 用 `JENNY_SKIP_HOOKS=1` 绕过后，收单检查拒绝 → 续接会话一次 → 仍越界则 `BLOCKED_HUMAN`，acc 分支保留；
   - 改写台账既有轨迹、改写本单交接单前文：同上。
3. **历史用例：** acc 分支含合并提交、或不是 `tip` 的后代时，收单拒绝。
4. **一致性用例：** 提示词可写范围与 `ACCEPT_WRITE_RULES` 一致。撤回变异：手改提示词文字时该用例转红；把收单检查改回“忽略越界”时，越界用例转红。
5. **门禁：**
   - `node tools/tests/orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`、`ledger_seq_test.ts` 全过（数字写实测）；
   - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json` 0 错误；
   - `docs_audit` 失效链接 0；
   - `node tools/preflight.ts --task T-20261126-orch-acceptance-self-commit --base origin/develop` 退出码 0。
6. **文档闭环：** 任务日志 `docs/log/tasks/T-20261126-orch-acceptance-self-commit.md` 含设计卡、职责清点表、“## 需留意事项（告知）”和“## 流程摩擦”。本交接单文末追加 `## 完成情况汇总`，状态只写到“🔎 自检通过，待独立验收”。

## 完成后

1. 提交到本单分支，主题带实施方标识前缀，结尾带 `Agent:`、`Task: T-20261126-orch-acceptance-self-commit` 和 `Co-Authored-By`。**不推送。**
2. 交 `claude-acceptance` 独立验收。验收线用本单新机制之前的方式验收，不拿被测代码验收它自己。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **实施方与时间：** `claude-code`，2026-11-26
- **分支 / 提交：** `T-20261126-orch-acceptance-self-commit`（worktree `/home/ubuntu/workspace/.worktrees/jenny/orch-acceptance-self-commit`）：`0a0ee631`（实现 + 文档）及本汇总提交；未推送
- **任务日志：** [`docs/log/tasks/T-20261126-orch-acceptance-self-commit.md`](../log/tasks/T-20261126-orch-acceptance-self-commit.md)（第 0 步设计卡、职责清点表、单测处置表、G2 / G4 实测、防线对照、需留意与流程摩擦）
- **做了什么：**
  - 新建 `tools/orchestrator/accept_rules.ts`，验收写入规则只此一份；pre-commit 钩子、编排器收单、验收提示词三处共用；新增“本单交接单只许末尾追加”。
  - `ACCEPTING` 改为在 `orch/<TaskID>-acc` worktree 里由验收线自己提交；收单检查未提交改动、历史与内容，不通过续接同一会话一次，仍不通过 `BLOCKED_HUMAN` 并保留 acc；通过后 ff-only 并入（熔断后 retry 时 cherry-pick），占位号兜底领号替换。删除 `syncBackAcceptance`。
  - 钩子识别验收分支当场拒绝越界；编排器经 `GIT_CONFIG_*` 只为验收子进程启用 `tools/githooks`。
  - 文档：设计文档、`agent_collaboration.md` §6、`acceptance_sop.md` §2、`tools/README.md`。
- **实测（提交态 `0a0ee631` 导出副本）：** tsc 0 错误；V1 183 / 183；V1.1 145 / 145；preflight 单测 121 / 121；ledger_seq 12 / 12；`docs_audit` 失效链接 0；撤回变异 M1、M2 均转红。`preflight --task` 结果见任务日志 §4。
- **停下条件：** 三条均不触发（`resume` 可用；worktree 不新增独立性暴露；职责全部接住）。
- **需留意：** 主仓库 `core.hooksPath` 指向不存在的 `.githooks`，钩子在主检出不生效（未改你的配置）；合入时不能有批次停在 `ACCEPTING`，合入后需重启后台进程；本单合入前建的任务分支里钩子不识别验收分支，由收单兜底。
- **没做：** 真实 `claude` CLI 端到端验收一轮；在真实 `git commit` 里经壳脚本触发钩子（单测直接调用 `hookPreCommit`）。

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-26
- **依据：** [验收报告](../tests/2026-11-26_orch_acceptance_self_commit_acceptance.md)。单测与类型检查全部复现（V1 183、V1.1 145、preflight 121、ledger_seq 12、tsc 0）；规则层、收单检查与撤回变异均合格。**阻断缺陷 B1：** acc 分支上经真实 CLI 入口运行的 pre-commit 钩子因 `preflight.ts`（入口、顶层 `await`）⇄ `accept_rules.ts` 循环导入而死锁，退出码 13，所有验收提交都被拒；单测以 import 方式调用 `hookPreCommit`，测不到。
- **返工条目：**
  1. R1：拆掉循环，把 `git`、`checkLedgerAppendOnly` 移到不导入 `preflight.ts` 的叶子模块，`hookPreCommit` 改为静态导入 `accept_rules.ts`（根本修法，不靠去掉顶层 `await` 绕开）；
  2. R2：新增经真实 CLI 入口（最好再加经壳脚本的真实 `git commit`）的钩子用例，覆盖放行与拒绝两格，恢复循环时必须变红；
  3. R3：核对其他工具入口有无同类“入口顶层 `await` + 反向导入”组合，在日志写明结果。
- **返工判断：** `local_fix`，非同根因复发，返工条目明确，可直接交实施线。

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立复核
- **实施方与时间：** `claude-code`，2026-11-26
- **提交：** `34638b75`（返工修复与用例）及本汇总提交；未推送
- **对应返工条目：**
  - **R1（根本）：** 拆出叶子模块 `tools/lib/git_exec.ts`、`tools/lib/ledger_rules.ts`（代码从 `preflight.ts` 原样搬出，`preflight.ts` 再导出）；`accept_rules.ts`、`ledger_seq.ts` 只从叶子模块导入，`accept_rules.ts` 的导入闭包不再含 `preflight.ts`；`hookPreCommit` 改静态导入。
  - **R2：** V1.1 用例 8c 经真实 CLI 入口与壳脚本真实 `git commit` 各测放行 / 拒绝两格；恢复循环（M3）时 4 格全红。
  - **R3：** 全仓带顶层 `await` 的 6 个模块逐个求导入闭包，修复后无回边，其他同类组合**无**；另加常驻守卫 8g（M3 下同样转红）。
- **实测（提交态 `34638b75` 导出副本）：** tsc 0；V1 183 / 183；V1.1 150 / 150；preflight 单测 121 / 121；ledger_seq 12 / 12；`docs_audit` 失效链接 0；验收线 `repro_hook_tla.sh` 在 `34638b75` 上 CLI 入口退出码 0（`2cd60953` 上仍复现死锁）。
- **详情：** [任务日志 §6](../log/tasks/T-20261126-orch-acceptance-self-commit.md)

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** claude-acceptance，2026-11-26
- **依据：** [返工复核报告](../tests/2026-11-26_orch_acceptance_self_commit_acceptance_rework.md)。B1 根本修复（拆出 `tools/lib/` 叶子模块消除循环导入，钩子静态导入）；首轮复现脚本两种入口均退出码 0；本单钩子下真实 `git commit` 探针 12 格全部符合；V1 183、V1.1 150、preflight 121、ledger_seq 12、tsc 0 全部复现；验收线间接回边变异使守卫 8g 变红。合入时不能有批次停在 `ACCEPTING`，合入后需重启编排器后台进程。
