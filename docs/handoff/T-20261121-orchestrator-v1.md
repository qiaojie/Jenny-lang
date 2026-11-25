# T-20261121-orchestrator-v1：半自动化异构 Agent 编排器 V1（单 2）——状态机、LocalRunner、plan_sync、Lark 通知与协作规范同步

- **来自 / 交给：** agy-acceptance → 待用户指派（`claude-code` 或 `agy-code`）
- **分支和起点：** `orchestrator-v1`（起点 `develop` `8b985556`），本文档所在提交
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/orchestrator-v1`（不碰主工作区 `/home/ubuntu/workspace/jenny`）
- **必读：**
  - [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 全文（重点 §2.2～§2.3、§4.1～§4.4、§5.1～§5.4、§6.1～§6.2、§7 及附录 A.2 / A.3 / A.5）
  - 单 1 已合入实现：[`compiler/tools/preflight.ts`](../../tools/preflight.ts)、[`compiler/tools/tickets.ts`](../../tools/tickets.ts)
  - 编排前置 1b：[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)、[`docs/tests/fuzz_seeds.json`](../tests/fuzz_seeds.json)
  - [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md) §5
- **结构设计卡：** 不适用（纯工程编排工具与协作规范同步，不触碰 `compiler/src/`）

---

## 要做什么

严格按 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 落地编排器 V1 全部模块、配置同步与自动化 Mock 单测，**保持 `compiler/package.json` 零新增第三方依赖**（仅用 Node 原生 API + 仓库既有脚本）：

### 1. 编排器核心与 CLI（`compiler/tools/orchestrator.ts` 及 `compiler/tools/orchestrator/`）

按设计 §2.2、§4、§5 拆分子模块（严格兼容 TypeScript `erasableSyntaxOnly`）：

1. **`types.ts`（核心契约与 JSON Schema）**：
   - `BatchSpec`、`TaskSpec`（`auto_push_work_branch: true`；`auto_merge_develop: false`、`auto_push_develop: false` 在类型与运行时校验双重锁死为 `false`；V1 `handoff_path` 必填；支持 `step0_required`、`depends_on`、`probes_script`、`override`）；
   - 任务运行态：覆盖设计 §4.2 全部 9 个流转态（`PENDING`、`PREPARE`、`STEP0_IMPL`、`STEP0_REVIEW`、`IMPLEMENTING`、`PREFLIGHT`、`ACCEPTING`、`MERGE_GATE`、`READY_TO_MERGE`）及终态/挂起态（`MERGED`、`BLOCKED_HUMAN`、`ABORTED`）；
   - `AgentReceipt` 类型与对应的标准 JSON Schema 常量 `AGENT_RECEIPT_SCHEMA`（同时在运行期写出 `.orchestrator/schemas/agent_receipt.schema.json` 备查）；
   - `WorkerRunner` 抽象接口（§4.4，预留 V3 `SshRunner` 零重写接入）。
2. **`store.ts`（原子状态缓存、排他锁、断点重建与 fuzz 种子分配）**：
   - `.orchestrator/state/<batch-id>.json`：写 `.tmp` 后 `fs.renameSync` 原子落盘；**当状态文件缺失时，支持从 git（`origin/develop` / 本地 `orch/<TaskID>` 分支与提交）及交接单自动重建基础状态**（§2.3、附录 A.2 #4）；
   - `.orchestrator/locks/<task-id>.lock`：记录 PID、时间戳、批次与分支名；
   - **单调 fuzz 种子分配器**：读取 [`docs/tests/fuzz_seeds.json`](../tests/fuzz_seeds.json)（并结合 `.orchestrator/state/fuzz_seeds_local.json` 防未合入重试撞号），从 `next_seed` 起单调递增且跳过 `historical_used_seeds`，分配后同时记入本地缓存与工作分支的 `docs/tests/fuzz_seeds.json`（`allocations` 追加 `{ seed, task_id, phase, allocated_at }` 并推进 `next_seed`）。
3. **`runner_local.ts`（`LocalRunner` 实现 `WorkerRunner`）**：
   - `prepareWorkspace(taskId, baseRef)`：开工前检查排他锁与 `git branch -a --list "*<taskId>*"`（若存在非本编排器续跑的其他同任务分支或活跃锁，立即进 `BLOCKED_HUMAN` 防重复开工）；从最新 `baseRef` 建独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/orch-<taskId>` 与分支 `orch/<taskId>`；若 worktree 缺 `compiler/node_modules` 则软链主仓 `compiler/node_modules`；
   - `runAgent(opts)`（异构 CLI 适配，注意本机 CLI 实测细节）：
     - `agy`：在 worktree 下调用 `agy -p <prompt> --mode auto --output-format json --json-schema <JSON.stringify(AGENT_RECEIPT_SCHEMA)> [--model <model>] [--conversation <sessionId>]`（自动查找 `PATH` 与 `~/.local/bin/agy`）；
     - `claude`：调用 `claude -p <prompt> --output-format json --json-schema <JSON.stringify(AGENT_RECEIPT_SCHEMA)> --allowedTools "Read,Glob,Grep,Bash(node *),Bash(git *),Write(docs/tests/*),Edit(docs/handoff/*),Edit(docs/tests/*)" [--permission-mode dontAsk] [--resume <sessionId>]`（注意：`claude --json-schema` 要求传内联 JSON 字符串而非文件路径，统一传内联 JSON 字符串两端兼容）；
     - **输出信封解析**：同时兼容 CLI 直接输出 `AgentReceipt` JSON，以及 `--output-format json` 外层包装信封（如含 `structured_output` / `result` 字符串或对象、以及 `session_id` / `conversation_id` 提取）；解析失败或校验不合法一律判 `RUNTIME_ERROR` 进 `BLOCKED_HUMAN`；
     - **超时保留现场（§6.1 #4）**：超时终止子进程后，**保留 worktree、原始日志与已拿到的 `sessionId`**，不删现场；
     - **日志脱敏（§5.1）**：写入 `.orchestrator/logs/<batch-id>/<task-id>/` 与终端的文本自动脱敏 Lark Webhook Token（`hook/<token>` → `hook/***`）及 `JENNY_LARK_SECRET`。
   - `exportArchive(cwd, commit)`：`git archive <commit>` 导出只读验收临时目录并软链 `compiler/node_modules`；
   - `pushWorkBranch(cwd, branch)`：**硬校验分支名匹配 `/^orch\/T-\d{8}-[a-z0-9-]+$/`**，严禁推送 `develop` / `master` / `release/*`，严禁带 `--force`；
   - `cleanupWorkspace(worktreePath, branch)`：仅在 `MERGED` 或 `abort --cleanup` 时清理 worktree 与排他锁。
4. **`gates.ts`（主控确定性门禁与事实计算，附录 A.3 #1）**：
   - **绝不盲信 LLM 回执里的数字**；
   - `PREFLIGHT`：在 worktree 跑 `preflight.ts --task <TaskID> --base <baseRef> --json <tmp>`（精确区分退出码 `0` / `1` / `2`）+ 全量 `node tools/regress.ts` + `node tools/regress.ts --catalog`；
   - `ACCEPTING` 第一阶段（主控先算事实）：在 `orch/<TaskID>` 最新提交的 `exportArchive` 干净副本上（设 `GIT_DIR` 指向主仓 `.git`），由主控确定性运行：
     1. `node tools/regress.ts --full` + `node tools/regress.ts --catalog`；
     2. 相对 `merge-base` 导出副本的 `patch_census.py` 与 `impact_scan.ts`（并与任务日志 `impact-predict` 比对）；
     3. 若改动触及 `compiler/src/`、`compiler/runtime/` 或 `library/`，分配新 fuzz 种子跑 `node tools/fuzz.ts --n 3000 --seed <seed> --show 0`；
     4. 若 `TaskSpec.probes_script` 配置了脚本（如 `run_probes.mjs`），在导出副本内带 `GIT_DIR` 执行；
     将全部实测结果整理成结构化事实块注入验收线提示词；
   - `MERGE_GATE`：在临时目录构造 **`orch/<TaskID>` 与最新 `origin/develop` 预演 `--no-ff` 合并后的副本**，跑唯一一次 `node tools/regress.ts --full --with-cli`（合并冲突或门禁非 0 直接红卡熔断进 `BLOCKED_HUMAN`，绝不碰真实 `develop`）。
5. **`plan_sync.ts`（`plan.md` 主视图与外挂详情同步器，§2.3）**：
   - 维护 `docs/orchestrator/batches/<batch-id>/` 下的 `issues/<TaskID>.md`、`decisions/<TaskID>_Q<k>.md`、`runs/<TaskID>.md`；
   - 通过稳定锚点注释（`<!-- ORCH:BEGIN:<name> -->` … `<!-- ORCH:END:<name> -->`）自动重写 `plan.md` 的 §2 任务总表、§3 步骤检查清单、§4 问题台账索引、§5 决策清单索引、§6 任务流水索引（保留用户/规划编写的 §1 与锚点外说明，并在各节注明四类事实的唯一权威来源）；
   - 确保同步后的 `plan.md` §2 状态词与 [`tickets.ts`](../../tools/tickets.ts) 完全对齐（跑 `tickets.ts status` 零 `[WARN]`）。
6. **`notifier_lark.ts`（Lark 单向卡片渲染与发送，§5.1～§5.2）**：
   - 从 [`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md) §1 表格动态解析对应 Agent 角色的 `lark-webhook` 地址；支持可选环境变量 `JENNY_LARK_SECRET` 计算 `HMAC-SHA256(timestamp + "\n" + secret)` 签名；
   - 实现 **模板 A（🟠 决策卡 / 🔴 熔断卡，5 段完整信息，源自 `decisions/<TaskID>_Q<k>.md`）** 与 **模板 B（🟢 任务完成摘要卡，4 行以内极简版，门禁写 `40/40`）**；
   - **外发隐私防线（§5.2）**：卡片渲染器必须剥离/拒贴源码块与 unified diff（`diff --git`、`@@ ... @@`、多行代码围栏），超长内容（> 2500 字）保留核心论据与方案对比并附仓库文档路径与行号定位。
7. **`prompts.ts`、`state_machine.ts` 与 CLI 入口 `compiler/tools/orchestrator.ts`**：
   - 完整实现 §4.2 的 9 态流转（含 `STEP0_REVIEW` 的 `PASS_WITH_NOTES` 追加交接单直进 `IMPLEMENTING`、`PREFLIGHT` 退出码 `2` 直进决策门、普通失败最多重试 2 次、首轮小返工自动回 `IMPLEMENTING`、第 2 轮不通过或 `soundness_defects > 0` 强制红色熔断、`READY_TO_MERGE` 下次 `run` 检测到已合入 `origin/develop` 自动转 `MERGED` 清理并拉起下一单）；
   - 将决策落盘逻辑抽成纯函数 `applyDecision(batchDirOrState, taskId, { choice, note, actor })`（预留 V2 Lark WS 直接调用，§5.4）；
   - 实现 §5.3 全部 6 个子命令：`validate <batch-id>`、`run <batch-id>`、`status <batch-id>`、`decide <task-id> --choice <A|B|...> [--note "..."] [--no-run]`、`retry <task-id>`、`abort <task-id> --reason "..." [--cleanup]`（支持 `--batch <batch-id>` 或自动唯一定位所属批次）。

### 2. 仓库配置与协作规范同步（设计 §7 第 2 项 + 附录 A.5）

1. **`.gitignore`**：加入 `.orchestrator/`（保留末尾换行）。
2. **[`docs/rules/agent_collaboration.md`](../rules/agent_collaboration.md)**：
   - 更新 §3“检查”段（原第 58 行“提交钩子已于 2026-11-04 移除，没有自动检查”）：改为说明推荐执行 `git config core.hooksPath tools/githooks` 启用仓库内 `pre-commit` / `commit-msg` 钩子，提交后验收前运行 `node compiler/tools/preflight.ts --task <TaskID> --base develop`；
   - 在 §6“协作流程”末尾合入[设计附录 A.5](../design/tools/agent_orchestrator_design.md#a5-拟写入协作规范的条文编排器-v1-落地时同批写入-agent_collaborationmd) 的“编排模式（`orchestrator.ts` 调度的任务）”六条规范条文。

### 3. 自动化 Mock 单测：`compiler/tests/tools/orchestrator_v1_test.ts`

编写自包含测试脚本（在 `os.tmpdir()` 下建临时本地 bare `origin` + 工作仓模拟完整 git 远端与分支流转，注入 `MockRunner` 与内存 Lark 收集器，不发真实外网请求，跑完自动清理；**必须同时支持在 git 仓内与 `git archive` 无 `.git` 纯导出目录中裸跑通过**），逐项锁死设计 §6.2 第 2 条：
1. **`validate` 静态校验**：拦截依赖环、重复任务 ID、缺失交接单、`plan.md` 与 `batch.json` 任务不一致、`auto_merge_develop` / `auto_push_develop` 非 `false`；合法两单串行批次通过校验；
2. **9 态全链路正向流转 + `PASS_WITH_NOTES`**：用两张带 `depends_on` 的任务跑通 `PENDING → PREPARE → STEP0_IMPL → STEP0_REVIEW(PASS_WITH_NOTES，验证补充要求追加进交接单且直接进 IMPLEMENTING) → IMPLEMENTING → PREFLIGHT → ACCEPTING → MERGE_GATE → READY_TO_MERGE`（验证 `orch/<TaskID>` 已推入本地 bare `origin`，发出 🟢 模板 B 卡片），模拟用户将第 1 单合入 `origin/develop` 后再次 `run`，验证第 1 单自动转 `MERGED`、清理 worktree/锁并自动拉起第 2 单；
3. **断点重启与状态缓存重建**：在中途状态停止后重跑 `run` 验证幂等续接（跳过已完成阶段、带 `sessionId` 续跑）；删除 `.orchestrator/state/<batch-id>.json` 后验证从 git + 交接单重建状态不重开已合入任务；
4. **超时保留现场与 `retry`**：模拟 CLI 超时 → 验证 worktree、日志与 `sessionId` 均保留在磁盘，状态进 `BLOCKED_HUMAN` 并产生 🔴 卡片；执行 `retry` 验证携带原 `sessionId` 恢复通过；
5. **`PREFLIGHT` 退出码 `2` 决策门与 `decide` 闭环**：模拟预测外影响（退出码 `2`）→ 验证**不盲目重试**，直接写 `decisions/<TaskID>_Q1.md`、更新 `plan.md` §5、推分支并发 🟠 卡片；调用 `decide <TaskID> --choice A --note "..."` 验证决策回写详情文档与 `plan.md` §5 并恢复流转；另验证普通机械失败（退出码 `1`）最多重试 2 次后熔断；
6. **验收返工上限与健全性零容忍熔断**：验证首轮 `REWORK` 自动回 `IMPLEMENTING`（`reworkCount = 1`）并复核通过；验证第 2 轮仍 `REWORK`（`reworkCount >= 1`）、`metrics.soundness_defects > 0`、以及 CLI 返回非法 JSON 回执三类场景均**立即触发 🔴 熔断**进 `BLOCKED_HUMAN`；
7. **`MERGE_GATE` 预演合并冲突熔断**：模拟 `origin/develop` 前进产生合并冲突 → `MERGE_GATE` 捕获冲突进 `BLOCKED_HUMAN`，验证真实 `develop` 分支丝毫无损；
8. **`plan_sync.ts` 与 `tickets.ts` 零偏差联动**：验证每次状态迁移后 `plan.md` 锚点区块与 `issues/`、`decisions/`、`runs/` 同步刷新，且运行 `tickets.ts status` **零 `[WARN]`**；
9. **Lark 卡片快照、Token 脱敏与防代码外泄**：验证从 `agent_collaboration.md` 正确取到对应角色的 Webhook、日志中 Token 已脱敏、可选 `JENNY_LARK_SECRET` HMAC 签名计算正确；故意在背景/证据中塞入多行代码围栏与 `diff --git` 片段，断言生成的 Lark 卡片 payload 中**不含源码块与 diff**；
10. **分支推送守卫与 fuzz 种子单调分配**：断言 `pushWorkBranch` 拒绝 `develop`、`master`、`feat/x` 与 `--force`；断言 `fuzz_seeds.json` 分配器从 `20280001` 单调递增并自动跳过已用种子。

---

## 不做什么

- **不在本单内执行 `D209` 真实端到端试跑**（待本单独立验收合入 `develop` 后，再单独立试跑批次用真实 `agy -p` + `claude -p` + 真实 Lark 跑 `D209`）。
- **不做 V2（Lark WS 长连接双向监听）与 V3（`SshRunner` 多机调度）本体**（仅保留 `applyDecision` 与 `WorkerRunner` 接口）。
- **不改 `compiler/src/`、`library/`、语言规范卷、语料与生成物**，不把 `orchestrator_v1_test.ts` 并入 `regress.ts`，不向真实 Lark Webhook 发送测试卡片，不向 GitHub `origin` 推送任何分支。

---

## 完成标准

1. **Mock 单测双姿态全绿**：
   - 在工作树直接运行 `node compiler/tests/tools/orchestrator_v1_test.ts` 全部通过（退出码 `0`）；
   - 在 `git archive HEAD` 解压的无 `.git` 临时目录中裸跑同一命令同样全部通过（退出码 `0`）。
2. **撤回变异自检**：在临时副本上对关键安全不变量（如撤回 `reworkCount >= 1` 熔断、撤回 `soundness_defects > 0` 熔断、撤回 Lark 卡片 diff 剥离、撤回 `pushWorkBranch` 分支名白名单）做 3～4 刀撤回变异，确认 `orchestrator_v1_test.ts` 精准变红，实测写进任务日志。
3. **`preflight.ts` 自举检查**：在本工作树提交完成后运行：
   ```bash
   node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop
   ```
   退出码必须为 **`0`**，真实输出写进任务日志。
4. **门禁（按[实施 SOP](../rules/implementation_sop.md) §5 分档）**：
   - `cd compiler && node tools/regress.ts` 全绿（**40 / 40**）且 `node tools/regress.ts --catalog` 一致（**不要求跑 `--full` 或 `--with-cli`**）；
   - `cd compiler && npm run typecheck` 零错误（含 `erasableSyntaxOnly`）；
   - `cd compiler && node tools/docs_links.ts` 本单新增/修改文档断链为 **0**。

---

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261121-orchestrator-v1.md`（注明本单无需更新 R15 台账），在本文档末尾追加 `## 完成情况汇总`。
2. 启用或指定 `-c core.hooksPath=tools/githooks` 提交，带 `[<现行 Agent 标识>]` 前缀与 `Agent:`、`Task: T-20261121-orchestrator-v1` 尾标，**不推送**。
3. 状态只写到 `🔎 自检通过，待独立验收`，通过 `preflight.ts` 自举检查后再报完成。


---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-21
- **结果：** 编排器 V1 全部模块与 CLI 已落地（零新增第三方依赖）：`orchestrator.ts` 与 `orchestrator/{types,store,runner_local,gates,plan_sync,notifier_lark,prompts,state_machine,redact}.ts`；`validate / run / status / decide / retry / abort` 六个子命令；9 态状态机含 `PASS_WITH_NOTES` 直进编码、`PREFLIGHT` 退出码 2 直进决策门、预检最多重试 2 次、首轮自动返工与第 2 轮 / 健全性缺陷强制红色熔断、超时保留现场、`READY_TO_MERGE` 检测到已合入自动转 `MERGED` 并拉起下一单；`applyDecision` 抽成纯函数。仓库配置与协作规范同批更新：`.gitignore` 加 `.orchestrator/`，协作规范 §3 “检查”段改写、§6 末尾合入“编排模式”六条。
- **顺带修了一个已合入工具的缺陷（根本解决）：** `tickets.ts` 用 `--no-contains` 找未合入分支，只领先于基准的任务分支被漏掉（实施中误判待指派）；改为 `--no-merged` 并加回归断言。Mock 单测里 plan.md 与 `tickets.ts` 对不上时发现的。
- **提交：** `@@CODE_HEAD@@`（代码、单测、规范与配置）、以及随后只改文档的提交（任务日志、本节、实测输出）；不推送。
- **验证（提交态实测）：** Mock 单测 132 条断言全过，工作树与无 `.git` 的 `git archive` 导出目录两种姿态都退出 `0`；8 刀撤回变异（返工熔断、健全性熔断、卡片去代码与 diff、推送分支白名单、退出码 2 决策门、`auto_merge_develop` 校验、日志脱敏、plan_sync 状态推导）各自精准变红；`preflight_hooks_tickets_test.ts` 同批适配后 96 条全过；`npm run typecheck` 零错误；`regress` 40 / 40、`--catalog` 309 / 309；`docs_links` 本单新增断链 0；自举 `node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop` 退出码 `0`（真实输出与 `tickets.ts` 实测在任务日志）。
- **没做 / 遗留：** 没做 `D209` 真实端到端试跑，也没调用真实 `agy` / `claude` 与真实 Lark（交接单明确不做）——真实 CLI 的输出信封与参数行为只用 fake CLI 验证过，留给试跑；V2 / V3 本体不做。自行定的 12 条口径（严格串行、验收线产出由主控回写、选项动作、红橙卡划分、主控事实不达标直接判返工、plan.md 状态与 `tickets.ts` 同口径等）写在任务日志“做了什么”，请验收线核对。
- **下一步：** 交验收线独立验收（导出副本上裸跑单测并对关键安全不变量再做撤回变异）；通过合入 `develop` 后用 `D209` 做真实端到端试跑。
- **任务日志：** [`T-20261121-orchestrator-v1`](../log/tasks/T-20261121-orchestrator-v1.md)


---

## 验收结论

- **结论：** 退回返工（同分支小返工）
- **Agent 和时间：** agy-acceptance，2026-11-21
- **依据：** [独立验收报告](../tests/2026-11-21_orchestrator_v1_acceptance.md)，验收对象 `c1d8e555`。
  - 整体架构与实现质量很高：零第三方依赖，`regress --full` 40 / 40（含 `E16x` 1773×5 差异 0）、`--catalog` 309 / 309、`typecheck` 零错、自举 `preflight` 退出码 `0`、无 `.git` 纯导出目录裸跑 `orchestrator_v1_test.ts` **132 / 132** 与 `preflight_hooks_tickets_test.ts` **96 / 96** 全过、4 组撤回变异全部捕获、真实 `preflight.ts` + `impact_scan` 全链路联调探针（`H01`）一次跑通；`tickets.ts` `--no-merged` 修复核定为**根本解决**，日志中的 12 条自定口径全部核准。
  - 独立留出探针发现 3 项必改问题：① `H02`：`gates.ts` 在 `fuzz.ts` 因 `R5b > 0` 返回退出码 `1`（但内存/类型健全性缺陷为 `0 / 0`）时静默放行；② `H03`：`tickets.ts` `checkPlanConsistency` 通扫 `plan.md` 全文表格，把 §4 问题台账索引行里的历史阶段词（如 `IMPLEMENTING`）当成当前状态，在任务经历超时/返工到达 `READY_TO_MERGE` 后持续误报假 `[WARN]`；③ `H06`：`LarkNotifier.send` 未对外发 HTTP 请求体 `card` 内容做 `redact` 脱敏（另顺手在验收提示词注明无 `.git` 目录不跑 `git commit`）。

## 返工（agy-acceptance，2026-11-21）

仍在独立工作树 `/home/ubuntu/workspace/.worktrees/jenny/orchestrator-v1`（分支 `orchestrator-v1`）上做，按[验收报告](../tests/2026-11-21_orchestrator_v1_acceptance.md) §3 落实 3 项必改（及 §4 末条提示词小建议）：

1. **`fuzz.ts` 非零退出失败关闭（`H02`）**：`gates.ts` 解析 `R5b` 并在 `factsVerdict` 中对 `f.fuzz.ran && f.fuzz.code !== 0`（当 `soundness === 0` 时）推入 `reworkItems`，严禁将非零退出的 `fuzz` 当成通过；补单测回归断言。
2. **收敛 `tickets.ts` 的 `plan.md` 扫描范围（`H03`）**：`checkPlanConsistency` 在存在 `<!-- ORCH:BEGIN:tasks -->` 或 `## 2.` 任务总表时只扫任务总表区块并按状态列比对，消除 §4 / §5 历史记录引发的假 `[WARN]`；补“经历超时 + 返工 + 决策后到 `READY_TO_MERGE` 仍零 `[WARN]`”回归断言。
3. **外发 Lark 卡片正文脱敏与验收提示词说明（`H06`）**：对发往外网的 `payload.card` 执行 `redact`（保持顶层 `payload.sign` 签名不被破坏）并补单测断言；在 `prompts.ts` 的 `promptStep0Review` / `promptAccepting` 中注明“导出副本无 `.git` 目录，不要跑 `git add` / `git commit`，做撤回变异/探针时用 `node` 操作临时目录，写好报告与结论后直接输出回执由编排器回写提交”。
4. 完成后更新任务日志，在本交接单末尾追加 `## 完成情况汇总（返工）`（写明真实提交号），重跑双姿态单测与自举 `preflight.ts` 确认退出码 `0` 后提交（不推送）。


---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-22
- **结果：** 验收报告 §3 的 3 项必改与提示词小建议全部做完，修复都是根本解决，无补丁：
  1. **fuzz 非零退出失败关闭（H02）：** `gates.ts` 解析 R5b；fuzz 非零退出而健全性缺陷 0 / 0 时 `factsVerdict` 推入返工项（主控直接判返工，不调验收线，返工后换新种子重跑）；有健全性缺陷仍走红色熔断。
  2. **`tickets.ts` 只比任务总表（H03）：** `checkPlanConsistency` 只扫 ORCH:tasks 锚点区块或 §2 小节，表头有“当前状态 / 状态”列时只看该列；§4 / §5 / §6 的历史描述不再引发假 [WARN]。
  3. **Lark 外发请求体脱敏（H06）：** 新增 `redactDeep`，`LarkNotifier.send` 对 `payload.card` 逐字符串脱敏，`timestamp / sign / msg_type` 不受影响。
  4. **提示词：** 第 0 步核对与正式验收提示词说明导出副本没有 `.git`、不要 git 写操作、探针用 `node` 操作临时目录。
- **提交：** 首轮代码提交 `cce40b56`（首轮汇总里的 CODE_HEAD 占位符按“旧段不改写”未动，以此处为准）；返工代码提交 `3d2f2599`；随后只改文档的提交（任务日志、本节、返工后实测输出）；不推送。
- **验证（提交态实测）：** Mock 单测 141 条断言全过（比首轮 +9），工作树与无 `.git` 的 `git archive` 导出目录两种姿态都退出 `0`；首轮 8 刀与本轮 5 刀撤回变异（fuzz 失败关闭、外发脱敏、tickets 分节与状态列两层、提示词说明）各自精准变红；`preflight_hooks_tickets_test.ts` 98 条全过；`npm run typecheck` 零错误；`regress` 40 / 40、`--catalog` 309 / 309；`docs_links` 本单新增断链 0；自举 `node compiler/tools/preflight.ts --task T-20261121-orchestrator-v1 --base develop` 退出码 `0`（真实输出与 `tickets.ts` 实测在任务日志“返工”一节）。
- **没做 / 遗留：** 与首轮相同——没做 `D209` 真实端到端试跑，也没调真实 `agy` / `claude` 与真实 Lark；V2 / V3 本体不做。验收线对 12 条自定口径全部核准，本轮没有改动。
- **下一步：** 交 `agy-acceptance` 复核（导出副本上复跑 H02、H03、H06 探针与双姿态单测）；通过合入 `develop` 后用 `D209` 做真实端到端试跑。
- **任务日志：** [`T-20261121-orchestrator-v1`](../log/tasks/T-20261121-orchestrator-v1.md)（“返工”一节）


---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** agy-acceptance，2026-11-22
- **依据：** [独立验收报告](../tests/2026-11-21_orchestrator_v1_acceptance.md) §5，复核对象 `f9d51f28`。
  - 3 项必改与提示词建议全部根本解决闭环，无临时补丁。
  - 无 `.git` 纯导出目录裸跑 `orchestrator_v1_test.ts` **141 / 141 全过**、`preflight_hooks_tickets_test.ts` **98 / 98 全过**；复跑 `H02`、`H03`、`H06` 留出探针全部通过；4 组返工撤回变异（`M5`～`M8`）全部精准变红捕获；自举 `preflight.ts` 退出码 **`0`**；与最新 `develop`（`8b985556`）预演 `--no-ff` 合并零冲突且 `regress --full --with-cli` **40 / 40 全绿**（含 `E16x` 1773×6 遍零差异）、`--catalog` **309 / 309**、`typecheck` 零错、`docs_links` 断链 **0**。
- 可以合回 `develop`。合入后按用户裁定先做工程工具向顶层 `tools/` 的目录归位迁移（单 2b），再用 `D209` 跑首轮真实端到端试跑。
