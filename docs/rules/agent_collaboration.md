# 多 Agent 协作

> **何时读**：接任务、派任务、提交之前。
> **状态**：✅ 现行（2026-11-11 定稿）。2026-11-03 起草案试行，经 [S2.1 复盘](../plan/archive/s2_1_retrospective_and_improvement_draft.md) §4.4 转正（决策 `R3a`，用户 2026-11-11 采纳）。
> **调度：** 用户手动调度，每个 Agent 只做交给它的任务。

---

## 1. Agent 标识

格式是 `<工具>-<职责>`，提交和日志都用这个标识。

| 标识 | 工具 | model| 职责 | lark-webhook|
| :--- | :--- | :--- |:--- |:--- |
| `devin-code` | devin |SWE-2 High| 实施线：编码 ||
| `grok-code` | grok | Grok 4.7 xHigh| 实施线：编码 ||
| `claude-acceptance` | claude | Opus 5.5 High | 验收线 |https://open.larksuite.com/open-apis/bot/v2/hook/6cdef03e-1641-4cd5-9b12-f615c44dead7|
| `claude-code` | claude |Sonnet 5.5 High| 实施线：编码 |https://open.larksuite.com/open-apis/bot/v2/hook/9e2044c4-17af-4907-af4c-14e7fe5c0ead|
| `agy-acceptance` | agy | Gemini 4 carbon medium | 验收线 |https://open.larksuite.com/open-apis/bot/v2/hook/9c1d3ef5-df8c-4dc5-8b2d-4dc0659fd403|
| `agy-design` | agy | Gemini 4 neon high | 提案、评审 |https://open.larksuite.com/open-apis/bot/v2/hook/0c492d9c-8daa-4713-a2c6-8498d7ff371c|
| `agy-code` | agy |Gemini 4 Neon medium | 实施线：编码 |https://open.larksuite.com/open-apis/bot/v2/hook/d946f317-8de1-4e0d-bf9d-07dee023f40e|
| `api-code` | openai-chat | Ollama / OpenAI-compatible | 实施线：受限打包编码（std_factory） | |
| `human` | — |—| 用户手动提交 ||

**2026-11-20 标识改名（用户定）：** `devin-impl` → `devin-code`，`grok-impl` → `grok-code`，`antigravity-noen` → `agy-code`，`antigravity` → `agy-design`。此前的提交、日志、报告保留旧标识，不改写；按 Agent 查历史时新旧标识都要查。`lark-webhook` 列是各 Agent 的 Lark 机器人地址，由 IP 白名单保护（用户 2026-11-20 定），不另设签名校验；编排器发通知时从这里取地址。

新增 Agent 时先在这里登记。模型信息不写进标识，由 `Co-Authored-By` 记录。**提交和日志只用上表已登记的标识**，不要自造派生后缀（如 `[antigravity-carbon]`）；换了模型也照用原标识。

## 2. 任务

**每个任务一个 ID：** `T-<YYYYMMDD>-<短名>`，比如 `T-20261103-r7-b1`。短名用小写字母、数字和连字符。

**每个任务都要有：**

| 记录 | 位置 | 说明 |
| :--- | :--- | :--- |
| 交接文档 | `docs/handoff/<任务 ID>.md` | 任务内容、完成情况汇总、验收结论都在这里，随 Git 提交，见 §4 |
| 提交记录 | Git 提交的 `Agent:`、`Task:` 标记 | 见 §3 |
| 任务日志 | `docs/log/tasks/<任务 ID>.md` | 过程细节，开工时建，完成时补全，模板见 §5 |

用户直接交代、没有交接文档的任务，只需要提交记录和任务日志。

切片的详细过程仍写在 `docs/log/` 的切片日志里，任务日志只记这个任务并链接过去。

## 3. 提交标记

每次提交的主题前都要加 Agent 标识，结尾都要带标记。格式如下（空一行，放在 `Co-Authored-By` 之前）：

```text
[<AgentName>] <type>(<scope>): <summary>

Agent: <AgentName>
Task: <TaskId>
Co-Authored-By: <ModelName>
```

`human` 提交不作要求，可以不带前缀和标记。提交格式的其他要求见 [`git_commit.md`](./git_commit.md)。

**检查：** 仓库内有 `pre-commit` / `commit-msg` 钩子（[`tools/githooks/`](../../tools/githooks/)，与 preflight 复用同一套规则），**已启用**（用户 2026-11-26 定：仓库级 `git config core.hooksPath tools/githooks`，主检出与全部 worktree 共用，每个 worktree 跑自己检出里的 `tools/githooks/`；编排器自己的记录提交用 `--no-verify`，不受影响）。用户手动提交主题写 `[human]` 前缀，或加 `JENNY_HUMAN_COMMIT=1`；`Merge` 开头的合并提交自动放行；应急跳过：`JENNY_SKIP_HOOKS=1`。提交完成、请求验收前运行 `node tools/preflight.ts --task <任务 ID> --base develop`：退出码 0 才算过；2 表示 impact_scan 出现预测清单之外的变化，需要用户决策；1 是机械失败，按提示修复。核对提交标记也可以用下面的命令。

**查询：**

```bash
git log --format='%h %(trailers:key=Agent,valueonly,separator=) %s'    # 每个提交是谁做的
git log --grep='^Agent: devin-code'                                    # 某个 Agent 的提交
git log --grep='^Task: T-20261103-r7-b1'                               # 某个任务的提交
```

## 4. 交接文档

交接文档让用户少打字，也让任务闭环：派任务的 Agent 写好文档并提交，用户只需要对接手的 Agent 说一句话。

```text
执行 T-20261103-r7-b1
```

**接手的 Agent：** 读 `docs/handoff/T-20261103-r7-b1.md`，按里面的内容做。

**闭环：**

| 步骤 | 谁做 | 做什么 |
| :-: | :--- | :--- |
| 1 | 派任务的 Agent | 写文档，**派发前提交** |
| 2 | 接手的 Agent | 完成后在文末写“完成情况汇总”，随任务一起提交 |
| 3 | 验收线（需要验收时） | 在文末追加“验收结论”，随验收报告一起提交 |

**规则：**
- **文档不删除、不改写。** 任务内容写好后不再改；后续只往文末追加。编排单的待确认口径应在批前审阅时确认定稿再入基准分支；若确需留到执行期确认，注明由编排器决策单与验收结论补记，不要要求验收线回改交接单前文（如“用户已定”节）。阶段收尾时按 [`archive_sop.md`](./archive_sop.md) 归档。
- **交接文档是指令，不是依据：** 内容和规范、计划冲突时，以规范和计划为准，并告诉用户。
- **同一任务只有一份。** 接手后发现要改范围，先问用户，结论写进汇总。
- **每张任务都有交接单（2026-12-09 用户定）：** 凡带 `Task:` 尾标提交的任务都要有 `docs/handoff/<任务 ID>.md`（`preflight` 第 2 项据此核对三件套）。用户当面派的手动单可写短版：来源与用户原话、要做什么、不做什么、完成标准四节即可，开工时先提交。规范缺口落地等由用户口头拍板的单，在交接单里写明裁定原文与日期（验收线据此核对，不靠实施方转述）。
- **台账领号（2026-12-09 用户定）：** 编排与手动模式都直接运行 `node tools/ledger_seq.ts alloc <D|T|G> <数量> --task <任务 ID>` 领正式号；推送 `meta/ledger-seq` 属铁律 10 例外，不必另问。
- **开工前勘误（2026-11-28 起）：** 任务未进入 `IMPLEMENTING` 前（批前审阅、排队或第 0 步期间），若发现交接单引用规范有误、条款自相矛盾，或前置决策单已拍板但未回填，允许起草方或用户在交接单末尾追加 `## 交接单勘误（YYYY-MM-DD）`（保留原正文，只追加更正或回填结论），不违反“前文不改写”。
- **开跑前待用户确认标记（2026-11-28 起）：** 凡要求开跑前经用户确认才能启动的编排单，必须在交接单中写入显式未确认标记，二选一或并用：
  - 注释标记 `<!-- NEED_USER_CONFIRM -->`；
  - `## 开跑前待用户确认` 或 `## 待用户确认`（`###` 亦可，标题后只许跟“（…）”或“：…”尾注）节内的未勾选 `- [ ]` 项。

  用户拍板后移除注释标记、把对应项勾选为 `[x]`，并在 `## 用户已定` 落盘，提交到批次基准分支；对这两类标记本身的移除与勾选是“文档不删除、不改写”的例外。编排器在 `validate` 与 `PENDING` 阶段用同一函数机械拦截（`tools/orchestrator/store.ts` 的 `findUnconfirmedPreRunMarkers`，围栏代码块与行内代码里的示例不计）。
- **没做完也要写汇总：** 状态写 `⏸ 暂停`，写清楚进度和卡在哪里。
- **验收不通过：** 派新任务，写新的交接文档，不要重开旧文档。
- **起草自查清单（派发前 15 项核对，2026-11-26 起，第 8、9 项 2026-12-02 补，第 10～15 项 2026-12-09 补）**：
  1. 涉及收紧解析/检查边界的条款，起草前先在 `compiler/tests/spec_corpus/` 与 `compiler/tests/` 中 `grep` 核对现有用法，避免“收紧规则”与同单完成标准“新增拒绝 0”直接冲突；
  2. 依赖前置任务单的，核对前置决策单（`decisions/`），已拍板结论直接写入本单“用户已定”，不再重复列为待裁定项；
  3. 需要用户确认的口径一律靠决策单或在交接单末尾追加记录，**禁止写“由验收线把确认结果补记到前文某节”**；
  4. 多单共用设计卡（如落在 `docs/plan/*.md` 而非任务日志）时，在交接单明确指定路径并提醒实施方在任务日志放双向链接与 `impact-predict`；
  5. **涉及 git 钩子或 CLI 入口的工具单，“完成标准”写明经真实入口跑一次**（`node tools/<工具>.ts …` 命令行入口，钩子还要经壳脚本触发一次真实 `git commit`）；只以 `import` 方式调用函数的单测不算（2026-11-26 用户定，起因：`T-20261126-orch-acceptance-self-commit` 单测全绿，真实入口却因循环导入撞顶层 `await` 死锁）；
  6. 交接单要求实施方自跑新种子 `fuzz` 时，明写编排模式下从本批次 `docs/orchestrator/batches/<batch-id>/fuzz_seeds.json` 号段取未用号并追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`；批次登记表不存在时按 `tools/orchestrator/store.ts` 的格式新建，号段以 `tools/orchestrator/seed_range.ts` 为准（`orchestrator.ts validate` 对号段不一致给预警；起因 `C99-2b` 缺表、`C99-P0` 预建表号段写错）；
  7. 若无本单特有风险，不要在交接单里重复写会覆盖 SOP 一般规则的停单条款（本单写明的停单红线优先于验收 SOP 的一般放行规则，见[验收 SOP](./acceptance_sop.md) §5 第 4 条）；
  8. 开闸 / 收紧类交接单写 `impact_scan` 停单条款时写“**预测外变化才停单**”，不写“出现任何变化就停单”（预测写在合并基准之前，基准新带入文件的变化由验收线补记预测放行，见[验收 SOP](./acceptance_sop.md) §2.3 第 3 条；起因 `S2.4-1` 两条矛盾导致整轮退回）；
  9. **交接单与工具口径对齐**：编排单的验收报告文件名由编排器决定（`<日期>_<任务名>_acceptance[_rework[N]].md`），交接单不另指定；引用工具指标（如 `patch_census` 各列、`impact_scan` 分类）前先核对工具文件头的口径定义（例：`patch_census` T 列统计的是旁注表，不是台账 `Txx`；起因 `S2.6`、`S2.6-2a`）；
  10. **派发前跑 `node tools/handoff_check.ts <交接单>`，发现 0 条或逐条说明理由**：它机械检查行内代码里的路径是否存在、诊断全名是否在注册表、有没有写 `--base origin/develop`（编排只合入本地 `develop`、不推送，写 `--base develop`）；`orchestrator.ts validate` 对批次交接单用同一规则给 `[WARN]`（起因：`tools/corpus.ts`、`docs/ledger/formal_lags.md`、`E0348_INVALID_LVALUE`、`--base origin/develop` 等约 20 条摩擦）。工具查不到的三类人工核对：引用的计划 / 规范章节确实存在（`Pilot` 交接单引用的“五问 §4.1”实为另一份计划的四问）；CLI 参数取值以工具 `--help` 为准（`std_test --stage` 是 `accepting` 不是 `accept`）；类型、函数所在文件以 `rg` 实测为准；
  11. **转述已拍板结论贴原句**：引用提案、决策单、整改计划的已定结论时贴原句并注明条款号，不意译；同一事项（如豁免清单）只在一处列权威清单，别处引用它（起因：`P-37` 转述漂移出未拍板的 `signum`、`C99-3` 两份豁免清单 10 条对 4 条）。给用户拍板的选项里出现的诊断名、文件名，先按第 10 条核对（`S2.8-2` 用户按错名 `E0348_INVALID_LVALUE` 拍了板）；
  12. **“不做什么”与“完成标准”互斥自查**：逐条看完成标准依赖的文件和命令是否落在禁改范围。`*-sync` 源卷即使只改非生成区，也要跑对应 `*-sync` 刷新生成物头部 `sha256`；禁改“规范”时写清是“规范卷正文”，`regression_catalog.md` 计数行等能不能改单独写明（起因：`D342` 要求免写 `own` 又禁改 `gen.ts`、`Spec-Clean` 要求 `R17` 零债又要求与回填字节级一致、`S2.8-3` `grammar-sync`、`Slice-C` 回测清单）；
  13. **写明执行宿主**：交接单头部“执行宿主”一行写清需要的架构、C 编译器、32 位工具链和操作系统；当前宿主不具备时写替代口径（如“32 位只做 `codegen32` 校验，原生 32 位由用户在 Windows 宿主补测”），不写成硬性完成标准（起因：`C99-1` 要求 `i686`、`C99-3` 预设 `x86_64` 实为 `aarch64`、`C99-P1b` 宿主没有 C 编译器，三次 `NEED_HUMAN`）；
  14. **验收线可写范围**：编排单不要求验收线改可写范围（`tools/orchestrator/accept_rules.ts` `ACCEPT_WRITE_RULES`）以外的文件；`docs/plan/` 计划状态、`MEMORY.md` 等收口写给“合入后主控 / 波次出口”（`todo.md` 勾选已放开）。只推进、不关闭的台账条目写明“本单只推进”（验收线据此只追加“本单范围已验收”）；提案只落地其中一步的写明“部分落地”（起因：`S2.8-Z`、`P38-2` 要求验收线改 `docs/plan/`，`G-05`、`G-55` 只推进，`P-12` 部分落地）；
  15. **命令写全**：完成标准里的命令写工作目录与入口路径（`cd compiler && node tools/regress.ts`、`node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`、`node compiler/tools/docs_audit.ts`），门禁档位按[实施 SOP](./implementation_sop.md) §5 写（实施方不写 `--full`，`validate` 会预警）。

**模板：**

```markdown
# <任务 ID>：<一句话目标>

- **来自 / 交给：** claude-acceptance → devin-code
- **分支和起点：** S2.1，本文档所在提交
- **工作位置：** 主工作区 / worktree `<路径>`（规则见 §6“工作位置”）
- **执行宿主：** <架构 / 操作系统 / 需要的 C 编译器与 32 位工具链；当前宿主不具备时的替代口径（§4 起草自查清单第 13 条）>
- **必读：** <计划或报告的路径和章节，尽量精确>
- **结构设计卡：** <触发实施 SOP §4.2 的任务填已过审设计卡及其必做防线清单的链接；不触发写“不适用”>
- **落地的提案：** <本单落地的提案编号与章节；没有写“无”。有的话，实施方须把提案卷首状态与提案总表改为“实施完成，待独立验收”，验收线判“已验收”时在这两处追加“已验收”>

## 要做什么
<具体范围。分批的任务只写这一批。>

## 不做什么
<明确排除的内容。>

## 完成标准
<可验证的条件和命令。回归门禁按[实施 SOP](./implementation_sop.md) §5 分档写：实施方 G4 跑全量 `regress` 加 `--catalog`，**不要求 `--full`**；只有改动命中 SOP 列出的敏感入口例外（交叉校验工具、状态复位、CLI 入口、模块级状态）时才写 `--full`。>

## 完成后
1. 补全任务日志，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 告诉用户结果和下一步要交给谁。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收 / ✅ 已完成 / ⏸ 暂停
- **Agent 和时间：** devin-code，<日期>
- **结果：** <做成了什么，一两句话。>
- **提交：** <提交号。>
- **验证：** <提交态实测的数字和命令。>
- **没做 / 遗留：** <没做的内容和遗留问题，没有就写“无”。>
- **下一步：** <交给谁做什么。>
- **任务日志：** <链接。>

## 验收结论

- **结论：** 通过 / 不通过
- **Agent 和时间：** claude-acceptance，<日期>
- **依据：** <验收报告章节和提交号。>
```

## 5. 任务日志模板

```markdown
# <任务 ID>：<标题>

- **Agent：** devin-code
- **状态：** 🚧 进行中 / 🔎 自检通过，待独立验收 / ✅ 已完成 / ⏸ 暂停
- **来源：** <交接内容、计划或报告的链接>
- **分支和起点：** S2.1，`<提交号>`

## 做了什么
## 提交
<提交号和一句话。查询：`git log --grep='^Task: <任务 ID>'`。>
## 验证
<提交态实测的数字和命令。>
## 没做 / 交接
<没做的内容、遗留问题、下一步交给谁。>
## 需留意事项（告知）
<合并或后续排期需知情的技术/业务事实：新登记台账、顺手同源修法、允许的已知漏报、覆盖面提醒等；没有写“无”。对应回执 `unexpected_notes`。>
## 流程摩擦
<仅写规则、交接单模板、SOP、提示词、编排器或工具本身的冲突、缺口径或受阻点；没有写“无”。对应回执 `process_friction`。>
```

日志要短，细节用链接。

## 6. 协作流程

```text
A 写交接文档并提交 → 用户：“执行 <任务 ID>” → B 建任务日志 → 做 → 补全日志，写完成情况汇总 → 提交（带标记）→ 回报用户 → 验收线追加验收结论
```

**几条纪律：**
- **工作区：** 实施线和验收线同时动同一个工作区时容易混改动。提交前看 `git status`，只提交自己任务的文件，不用 `git add -A`。
- **工作位置（用户 2026-11-20 定）：**
  - **主线任务**（[`MEMORY.md`](../../MEMORY.md) §1 开工顺序里当前在做的那一张）在主工作区 `/home/ubuntu/workspace/jenny` 上做：主工作区切到本单分支（从 `develop` 拉出），直接改、直接提交，不另建工作树。
  - **并行的小任务**（与主线同时进行的文档线、独立小单等）用 `git worktree add` 另建工作树，建议放在 `/home/ubuntu/workspace/.worktrees/jenny/<分支>`，做完由用户清理。
  - 交接文档写明工作位置。接手方按交接文档的分支开工，不自建同功能的分支，也不为合并另建临时整合分支。同一张单只交给一个执行方。
  - 主工作区里用户自己的未提交改动（如 `jenny.code-workspace`）切分支时原样保留，不提交、不还原。
  - 验收线复测用的 `git archive` 导出副本放在临时目录，不算工作树。
- **验收线：** 在导出的提交态副本上做探针，不改实施代码；报告写进 `docs/tests/`。
- **准出：** 不以实现者自报为准（[`lessons.md`](./lessons.md) 第 10 条），只有验收线能写“已验收”。
- **需要用户决定的事：** 不写进交接文档替用户决定。

**两种执行模式的分工与状态入口（用户 2026-11-22 确认）：**
- **自动编排模式（`orchestrator.ts`）**：适用于编码单、规范合卷与编译器同批落地单（走 `preflight` / `regress` / `impact_scan` / `fuzz` 自动化门禁）；实时进度看 `node tools/orchestrator.ts status` 与对应批次 `plan.md`。
- **手动协作模式（不进编排器）**：适用于**提案起草、提案修订、独立评审、规范讨论**等需要用户交互拍板的文档线（编排器验收白名单不放行修改提案正文）。与主线并行时一律用 `git worktree add /home/ubuntu/workspace/.worktrees/jenny/<分支>` 建独立工作树执行，完成后通过对话交给验收线复核并由用户合入；开工前 Agent 须向用户明示“本单走手动文档线（不进编排器）”与具体工作树路径。
- **全局总览**：包含自动编排单与手动文档线在内的全部交接单状态，统一看 `node tools/tickets.ts --active-only`（提案进展另见 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)）。

**编排模式（`orchestrator.ts` 调度的任务；设计见[编排系统设计](../design/tools/agent_orchestrator_design.md)，推送授权见 [AGENTS.md](../../AGENTS.md) 铁律 10 的编排模式例外）：**
- **批前立项与审阅（开工前必做）：** 规划编排批次时，必须同步交付三件套——① 全部任务交接单（`docs/handoff/T-*.md`）、② 机器配置（`docs/orchestrator/batches/<batch-id>/batch.json`）、③ 面向负责人的初始 **`plan.md`**（含 `<!-- ORCH:BEGIN:... -->` 锚点块及用通俗人话写清每单背景、目标、实施方案与排除范围的**附 1**），并在提交前跑通 `node tools/orchestrator.ts validate <batch-id>`（只改文档的设计类任务可在 `batch.json` 写 `skip_regress: true` 关闭主控回归，规则见[验收 SOP](./acceptance_sop.md) §2.2）；**先交用户审阅 `plan.md` 附 1 确认内容并推送基线，再启动 `node tools/orchestrator.ts run <batch-id>`**，不得只建 `batch.json` 不写 `plan.md` 或跳过 `validate` 催用户开工。
- **工作位置：** 每单在 `/home/ubuntu/workspace/.worktrees/jenny/orch-<TaskID>` 做，是上面“主线任务在主工作区”的例外；不碰主工作区和其中未提交的文件。
- **分支与推送：** 只在本单 `orch/<TaskID>` 分支上提交；按用户授权可以推送这一分支，推送前确认没有凭证与无关文件；独立验收通过且主工作区干净处于本地 `develop` 时，编排器可将本单合入本地 `develop` 并提交 `plan.md` 收口状态（只合入与提交本地 `develop`，绝不推送）；`develop` / `master` 的推送与 `master` 合并仍一律由用户执行，不改写已推送的提交。
- **实施线：** 只改本单范围内的文件；代码与局部单测提交干净后优先运行 `node tools/orchestrator.ts verify` 由主控统一自检入账（失败原地修复重跑，通过后仅补提交日志/交接单即可由 `PREFLIGHT` 秒级复用）；遇到规范未定、范围要变、预测外影响时，用 `NEED_HUMAN` 停下，不自行处理。
- **验收线：** 在编排器建的验收 worktree（本地分支 `orch/<TaskID>-acc`）里复测、写产出并自己提交（不推送、不改写历史）。验收前若任务分支与最新基准存在合并冲突，允许验收线在授权的单独一笔 Merge commit 中解决全部冲突（`pre-commit` 与收单仍拦截禁改路径、密钥、真值源漂移与 `tools` 类型错误），由主控在合并后提交上实测全量回归（常规单 `regress --full --fast`，触及敏感入口自动升档 `regress --full`，详见[验收 SOP](./acceptance_sop.md) §2.2），并在验收报告中单列 `## 合并解冲突清单`；常规验收提交的可写范围仍由 [`tools/orchestrator/accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 唯一定义（验收报告与留出探针、交接单末尾验收结论、新建后续交接单、台账只追加、本单落地提案的状态行）。越界提交由 pre-commit 钩子当场拒绝，编排器收单再查一遍，不通过续接会话一次，仍不通过整单暂停交用户；结论按[验收 SOP](./acceptance_sop.md)给出。
- **记录：** 批次 `plan.md` 是给用户读的主视图，要能直接读懂（写摘要，不只放链接），允许与台账、任务日志、交接单冗余。每类事实以权威来源为准（缺陷状态以台账为准，裁定以交接单或提案为准，过程与数字以任务日志和验收报告为准，提交以 git 为准）：先改权威来源，再同步副本；发现不一致时以权威来源修正。
- **会话内口头委托拍板红线（V1.1）：** 允许用户在常规交互式 Agent 会话中要求 Agent 查询活跃批次与卡点（`node tools/orchestrator.ts status`）、用人话解读决策单并给出建议，并在用户**明确说出选择**后代为执行 `decide` / `retry` / `abort`；**严禁 Agent 未经用户明确指令擅自调用 `decide` 或 `abort`**。
- **任务告知与流程摩擦分节必报：** 各阶段 Agent 在任务日志（验收线在验收报告）分列“## 需留意事项（告知）”与“## 流程摩擦”两节（没有写“无”），分别对应回执 `unexpected_notes` 与 `process_friction`：前者只记合并与排期需知情的业务/技术事实（新台账、顺手同源修复、覆盖面提醒等），后者仅记规则、交接单模板、提示词、SOP、编排器或工具本身的冲突、缺口径或受阻点。编排器在 `plan.md` 附 3 与飞书完成卡中分开呈现两类信息，不混写。
- **人话交付摘要（V1.1）：** 编排模式下各阶段 Agent 回执应填写面向项目负责人的通俗 `human_note`（2～4 句讲清改了什么、查出什么、为何通过或退回，不堆机器路径和模板套话）与精炼的 `unexpected_notes`（每条 1 句摘要，详细技术说明放在验收报告与 `plan.md` 附 3）。
- 以上是协作规范，不靠工具强制；遇到规范没覆盖的情况，按铁律的本意判断，并在日志里写明。
