# Jenny 半自动化异构 Agent 编排系统设计

> **状态**：✅ **现行（已投产，持续演进）**——已与现行实现对齐至 `7be57727`（2026-11-25，V1 → V1.1 → V1.1.1 及多轮稳定性/SOP 对齐优化）。
> **维护纪律（用户 2026-11-25 定）**：本文是 `tools/orchestrator`、`tools/preflight.ts`、`tools/tickets.ts` 与 `tools/githooks/` 的**单一现行设计文档**。后续任何对编排器或流程工具的功能调整、权限边界改动、门禁/通知/状态机变更，**必须同步更新本文对应正文，并在文末[修改日志](#修改日志)登记日期、提交号与变更要点**，杜绝实现与设计再次漂移。
> **文档迁移（2026-11-25）**：由 `docs/plan/agent_orchestrator_design.md` 迁至 `docs/design/tools/agent_orchestrator_design.md`；附录 A（2026-11-20 独立评审）与附录 B（v2 修订对账）作为历史记录保留原文不改。
> **目录迁移历史（2026-11-22，单 2b `T-20261122-workflow-tools-relocate`）**：`preflight.ts`、`tickets.ts`、`orchestrator.ts`、`orchestrator/` 与两套单测均位于顶层 `tools/`、`tools/tests/`（类型检查用 `tools/tsconfig.json`，复用 `compiler/node_modules`）。
> **前置背景**：[`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](../../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 坑 6 与 §7
> **遵循的现行规则**：[`AGENTS.md`](../../../AGENTS.md)（铁律 10 编排模式推送例外）、[`agent_collaboration.md`](../../rules/agent_collaboration.md)、[`implementation_sop.md`](../../rules/implementation_sop.md)、[`acceptance_sop.md`](../../rules/acceptance_sop.md)、[`git_commit.md`](../../rules/git_commit.md)

---

## 1. 设计目标、不可突破红线与演进路线

### 1.1 要解决的核心问题

面向多 Agent 研发流水线，解决 5 类核心痛点：
1. **人工调度摩擦高**：写交接单 → 通知实施方 → 核对第 0 步 → 通知编码 → 通知验收 → 转达返工 → 复核 → 合入，每张单手动中转 5～8 次；
2. **机械收尾易漏**：漏跑 `*-sync`、漏更新任务日志/交接汇总/台账/提案状态、误触 `jenny.code-workspace` 或只读归档目录；
3. **重复开工与分支冲突**：同一单在两条分支被重复执行、批前立项提交被误判为已合入、并行分支在台账和 `MEMORY.md` 上冲突；
4. **预测外变化未及时停下**：`impact_scan` 出现第 0 步预测之外的变化时，靠文字约定难以硬拦截；
5. **长跑可观测性与算力瓶颈**：开发机 2 核串行调度下，需要脱离终端后台运行、心跳看门狗、软超时宽限、精确耗时与 Token/费用账单。

### 1.2 核心设计原则（不可突破的红线）

1. **异构双线严格独立**：实施线（`agy -p`，默认 `agy-code`）与独立验收线（`claude -p`，默认 `claude-acceptance`）使用不同厂商模型与不同工作副本，**绝不允许实施方自验**（`AGENTS.md` 铁律 6）。
2. **确定性主控 + 受控 LLM 执行**：状态机、分支锁、worktree 管理、回归门禁、2 轮返工熔断以及事实类指标（`patch_census`、`impact_scan` 预测对比、fuzz 种子分配与运行、`probes_script`）均由确定性 TypeScript 脚本计算并注入验收线，验收线专注语义判断与对抗探针。
3. **两级门禁分档与跨批次错峰**：实施 `PREFLIGHT` 跑全量 `regress` + `--catalog`；独立验收 `ACCEPTING` 先将任务分支与最新基准对齐（无冲突自动合，有冲突由验收线在单独 Merge commit 解完）后，在合并态导出副本上跑唯一一次全量回归——常规单默认 **`regress --full --fast`**（`E16x` 进程内 2 遍 + CLI 16 条抽检），触及敏感入口（`tools/orchestrator/gates.ts` `E16X_FULL_TRIGGERS`）自动升档 **`regress --full`**（`E16x` 进程内 5 遍 + CLI 16 条抽检；波次出口与里程碑复验统跑一次 `--full`）；取消独立 `MERGE_GATE`，消除重复回归与只报不解的空转；多批次并行时 `PREFLIGHT` 与 `ACCEPTING` 重型门禁经仓库级互斥锁（`.orchestrator/locks/heavy-gate.lock`）自动错峰排队。
4. **人类决策权与远端主干权不可越界**：凡涉及语言规范裁定、范围变更、预测外影响、连续 2 轮验收失败或复核轮仍存本单健全性缺陷，**强制暂停并通知用户**；编排器按 `AGENTS.md` 铁律 10 例外允许自动推送本单 `orch/<TaskID>` 工作分支，验收通过且主工作区干净处于本地 `develop` 时自动合入本地 `develop` 并提交 `plan.md` 关闭任务（`auto_merge_develop` 默认 `true`，兼容旧批次显式 `false` 停在 `READY_TO_MERGE`），**`develop` / `master` 的推送与 `master` 合并永远由用户执行**（`auto_push_develop` 在类型层与运行时双重锁死为 `false`）。
5. **协作规范优先、架构隔离为主**：主工作区 `/home/ubuntu/workspace/jenny` 及其未提交文件（如 `jenny.code-workspace`）绝不触碰；验收线在自己的验收 worktree（`orch/<TaskID>-acc`，只在本地）里写产出并自己提交，写入规则只在 `tools/orchestrator/accept_rules.ts` 定义一份，pre-commit 钩子当场拒绝、编排器收单按同一规则复查，越界不再静默丢弃。

### 1.3 三期演进路线

| 阶段 | 状态 | 范围与核心交付 |
| :---: | :---: | :--- |
| **V1（地基 + 单机串行）** | ✅ 已投产 | ① 地基：`preflight.ts`（8 项门禁）+ `tools/githooks/` + `tickets.ts`；<br>② 编排器：`orchestrator.ts`（`LocalRunner` 独立 worktree 串行调度 `agy -p` / `claude -p` → 自动推送 `orch/<TaskID>` → 飞书单向通知 → 用户合入或终端 `decide` 续跑）。 |
| **V1.1 / V1.1.1+（工程成熟化）** | ✅ 已投产 | 默认脱离终端后台运行 + `watch` 外部看门狗、软超时预警宽限（`timeout --kill / --extend`）、两级开工预检（脚本 + 只读智能体检）、无参全局 `status`（逐步骤进度 + 缺失缓存跨机重建 + 自动收口已合入任务）、合写模型/推理强度、Native Token/费用去重遥测、两段式人话 `plan.md`、验收台账/提案状态收尾与流程摩擦必报、红线分层放权自主返工、选项级路由 `next_stage`、复核轮事实复用与只读 `merge-base` 基线副本透传。 |
| **V2（交互升级）** | 规划中 | 新增 `LarkWsAdapter`（`im.message.receive_v1` + `open_id` 白名单，无需公网 IP），在飞书直接回复选项调用同一 `applyDecision()` 自动续跑，编排核心零改动。 |
| **V3（多机扩展）** | 规划中 | 新增 `SshRunner` 实现同一 `WorkerRunner` 接口，经 SSH 调度远端主机，直接通过 `origin` 上的 `orch/<TaskID>` 分支同步代码；`develop` 合并与推送仍由用户执行。 |

---

## 2. 系统总体架构与目录结构

### 2.1 总体架构图

```mermaid
flowchart TB
    User["👤 用户<br/>1) 批前审阅 plan.md 附 1 与 batch.json<br/>2) 收飞书卡片 + GitHub 看 diff<br/>3) 终端 decide / timeout / 人工合并推送 develop"]

    subgraph Control["主控进程：tools/orchestrator.ts + tools/orchestrator/（确定性 TS 状态机，零 LLM Token）"]
        CLI["orchestrator.ts<br/>validate / run / status / decide / retry / abort / timeout / watch"]
        DAEMON["daemon.ts<br/>默认 detached 后台 + 60s 心跳 + 崩溃兜底 + watch 看门狗"]
        SM["state_machine.ts<br/>9 流转态 + 3 挂起/终态 + 两级开工预检 + 选项级路由 + 白名单回写"]
        STORE["store.ts<br/>.orchestrator/state/&lt;batch&gt;.json（可重建缓存）+ 锁 + fuzz 种子分配"]
        GATE["gates.ts<br/>preflight + regress(--full/--fast) + patch_census + impact_scan + fuzz + 合并预演"]
        SYNC["plan_sync.ts<br/>两段式 plan.md（锚点整行重写）+ runs / issues / decisions"]
        NOTIF["notifier_lark.ts + redact.ts<br/>7 类飞书卡片 + 泛型尖括号保护 + 去源码/diff + 脱敏"]
        RUNNER["runner_local.ts（WorkerRunner 接口）<br/>LocalRunner（V1/V1.1） / SshRunner（V3 预留）"]
    end

    subgraph Agents["异构子 Agent（受控非交互 CLI）"]
        AGY["agy -p（agy-code）<br/>独立 worktree：第 0 步 / 编码 / 返工"]
        CLAUDE["claude -p（claude-acceptance）<br/>导出副本 + 只读基线副本：开工智能体检 / 第 0 步核对 / 独立验收"]
    end

    LARK["📨 Lark 群机器人<br/>🔵开工 / 交接 / 🟠超时预警 / 🟠决策 / 🔴熔断与看门狗 / 🟢精简完成"]

    User <--> CLI
    CLI --> DAEMON
    CLI --> SM
    SM <--> STORE
    SM --> GATE
    SM --> SYNC
    SM --> NOTIF --> LARK --> User
    SM --> RUNNER
    RUNNER --> AGY
    RUNNER --> CLAUDE
```

### 2.2 仓库文件与运行态目录

**入库文件（Git 追踪，零新增第三方 npm 依赖，Node v24+ 原生运行，类型检查用 `tools/tsconfig.json`）**：

| 路径 | 职责 |
| :--- | :--- |
| `tools/preflight.ts` | 第一层地基：提交前与验收前 9 项确定性门禁脚本，同时提供 Git 钩子规则实现；导出形式化触发路径常量 `FORMAL_LEAN_PATHS` / `FORMAL_TLA_PATHS` / `FORMAL_VECTOR_PATHS` 与分类函数 `classifyFormalPaths` / `formalModeFor`（`gates.ts` 共用） |
| `tools/formal_check.ts` | 形式化验证统一入口（叶子模块，只导入 `node:*`）：`check --mode all\|lean\|tla\|static` 跑 `X1`–`X6`（Lean 静态扫描 / 构建 / 探针 / 公理白名单审计 / 向量零漂移，TLA+ 穷举与撤回变异杀伤，TLC 原生与 JVM 双后端探测），`sync` 重新导出派生向量；退出码只有 `0` / `1`，缺工具失败关闭。设计与用法见 [`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md) §4.2、[`formal/README.md`](../../../formal/README.md) §4 |
| `tools/tickets.ts` | 只读任务总览、`isImplCommit` / `isImplFile` 实施提交正向判定与 `plan.md` 一致性提示 |
| `tools/githooks/pre-commit`、`commit-msg` | 仓库内 git 钩子（`git config core.hooksPath tools/githooks` 启用），直接委托 `preflight.ts` |
| `tools/orchestrator.ts` | 编排器 CLI 薄入口（10 个子命令，含 `verify` 与 `export-corpus`，默认后台拉起与前台分发） |
| `tools/orchestrator/verify_rpc.ts` | 会话级临时 Verify RPC 服务端（`127.0.0.1` + 随机 256-bit Bearer Token + 单飞锁）与薄客户端，供 `IMPLEMENTING` 触发主控自检入账 |
| `tools/lib/neutral_paths.ts` | 回归与 `impact_scan` 中性路径判据（`isRegressNeutralPath` / `isImpactNeutralPath`）及 `impactTreeKey` 树缓存键单一真值源 |
| `tools/orchestrator/types.ts` | `BatchSpec`（双工作流 `compiler` / `std_factory`）、`TaskSpec`、`TaskRunState`、`AgentReceipt`（含 `friction_items` / `rework_target`）、`WorkerRunner` 契约、`batch.json` 校验与模型/推理强度合写解析 |
| `tools/orchestrator/accept_rules.ts` | 写入规则单一真值源：`ACCEPT_WRITE_RULES`（验收线）、`STD_DESIGN_WRITE_RULES`（`std_factory` `DESIGNING` 阶段，配 `jenny-std-design.json` 上下文）与 `checkStdFactoryTaskScope`（`FC-5` 范围守卫） |
| `tools/orchestrator/state_machine.ts` | 双工作流状态机流转（`compiler` 与 `std_factory`）、两级开工预检、重试/熔断、选项级路由、验收 worktree 建立与收单（`inspectAcceptance` / `landAcceptance`）、复核事实复用、`MERGED` 收口自动触发幂等语料导出、全局/单批 `status` |
| `tools/orchestrator/gates.ts` | `compiler` 全量门禁（`PREFLIGHT`、`ACCEPTING`、fuzz 基线重放分流 `triageFuzzDefects`）与 `std_factory` 轻量门禁（`runStdBlueprintGate`、`runStdPreflightGate`、`computeStdAcceptanceFacts`，含可插拔 `std_test_cmd`） |
| `tools/orchestrator/context_packer.ts` | `std_factory` 上下文打包器：`validateBlueprintFile`（`FC-1`）、`stripJennyTestPreserveLines`（`FC-2` 脱敏）、静态前缀组装、`mergeAiJsonDiagnostics` 与 `formatBlindTestFailureSummary`（`Q3` / `FC-3` 零泄题黑盒摘要） |
| `tools/orchestrator/runner_chat.ts` | `std_factory` 纯对话执行器：OpenAI-compatible HTTP（含 `extractBatchAllowedApiHosts` 批次级外发白名单与 `FC-6` 脱敏）+ CLI 纯对话会话、批次级 `EndpointSerialQueue` 与 `BatchCostTracker` 费用熔断 |
| `tools/orchestrator/compiler_loop.ts` | `std_factory` Worktree 原位脱敏编译自愈环（`withStrippedJniInPlace` `FC-3` 字节还原铁锁）、揭盲黑盒续聊、诚实 `report_issue` 中止与 `impl_matrix` 影子矩阵双跑 |
| `tools/orchestrator/std_telemetry.ts` | `std_factory` 尝试遥测落盘（`attempts.jsonl` / `snapshots/` / `conversations/` / `acceptance_frictions.jsonl`）、基于 `lexer.ts` 的 `SHR` 幻觉检测、`summarizeCoderMetrics` 与幂等语料导出 `exportBatchCorpus` |
| `tools/orchestrator/fuzz_replay.ts` | fuzz 缺陷程序重放脚本（随编排器走）：按 `--tree` 动态加载该树自己的 `corpus.ts` / `run.ts`，口径同 fuzz `evaluate()`，一棵树一个子进程，接口不符整体失败关闭；`--kinds audit` 只重放清单 `auditDefects`（GC 审计缺陷：检查器接受或拒绝都装载运行，遇 `isGcAuditViolation` 判复现，`--gc-audit` 透传；树缺该导出只把审计条判 error） |
| `tools/orchestrator/runner_local.ts` | 本机执行器：独立 worktree 准备（`--no-track` 防误推）、`agy`/`claude` 调用（`claude` 子进程补 `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS`，已设置的不覆盖）、软超时宽限期控制、Native Token/费用遥测提取、`orch/*` 安全推送 |
| `tools/orchestrator/store.ts` | 运行态原子落盘、排他锁、断点重建、软超时 IPC 文件读写、按 `batch_id` 派生号段的 fuzz 种子分配（本批次登记表 + 本机缓存防撞号）；加载时逐任务校验可选字段 `lastPreflightFormal`，格式不对的删掉（缺该字段的旧 state 照常读） |
| `tools/orchestrator/daemon.ts` | 脱离终端后台运行（`detached: true` + `--fg`）、60 秒心跳、崩溃信号兜底告警与外部看门狗 `watch` |
| `tools/orchestrator/plan_sync.ts` | 两段式 `plan.md` 同步器（锚点整行定位 + 锚点中和）、`agy`/`claude`/`openai-chat` 三执行器遥测汇总、`std_factory` Pass@1/自愈简报、外挂 `runs/`、`issues/`、`decisions/` 维护 |
| `tools/orchestrator/prompts.ts` | 开工只读体检、第 0 步写/核对、编码/返工、独立验收及 `std_factory` 蓝图设计/异构双审提示词与结构化 JSON 回执契约注入 |
| `tools/orchestrator/notifier_lark.ts` | 7 类飞书卡片渲染与发送、`sanitizeLarkMd` 深度嵌套泛型保护、`stripCodeAndDiff` 隐私防线、2500 字截断与可选 HMAC-SHA256 签名 |
| `tools/orchestrator/redact.ts` | 日志、终端输出与外发载荷的 Lark Webhook Token 及 `JENNY_LARK_SECRET` 脱敏 |
| `tools/tests/` | 自动化单测套件：`preflight_hooks_tickets_test.ts`、`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`formal_check_test.ts`、`orch_std_1_schema_test.ts`、`context_packer_test.ts`、`orch_std_2b_loop_test.ts`、`orchestrator_std_factory_test.ts` |
| `docs/orchestrator/batches/<batch-id>/` | 批次目录（随 Git 追踪）：`plan.md`、`batch.json`、`issues/`、`decisions/`、`runs/`、`fuzz_seeds.json`（本批次 fuzz 种子登记表：`batch_id`、号段 `seed_range`、`allocations`） |

**本地底层运行态（已加入 `.gitignore`，受 `preflight` 严禁入库）**：

```text
.orchestrator/
  state/<batch-id>.json              # 实时状态机缓存（含 sessionId、遥测快照、stepLogs、lastAcceptedTip、lastPreflightFormal）
  state/fuzz_seeds_local.json        # 本机已分配 fuzz 种子（各批次，防未合入重试撞号）
  locks/<task-id>.lock               # 任务排他锁（PID、时间、批次、分支）
  runtime/<batch-id>.json            # 后台进程心跳与崩溃告警去重记录（供 watch 巡检）
  runtime/timeout_<task-id>.json     # 软超时宽限期用户指令 IPC（kill / extend）
  schemas/agent_receipt.schema.json  # 运行期落盘的回执 JSON Schema 备查
  logs/<batch-id>/daemon.log         # 后台模式主控日志（含 VERIFY / PREFLIGHT / ACCEPTING 主控每条命令的命令行、目录、退出码与耗时）
  logs/<batch-id>/regress_timings.log # 回归测试完整分项耗时明细日志（VERIFY / PREFLIGHT / ACCEPTING 实跑、复用、跳过按时间追加）
  logs/<batch-id>/<task-id>/         # 每次 Agent 调用的脱敏 stdout / stderr / receipt.json
  std_runs/<batch-id>/<task-id>/     # std_factory 遥测（attempts.jsonl、snapshots/、conversations/、acceptance_frictions.jsonl）
```

### 2.3 两段式批次主视图 `plan.md` 与权威来源规则

每个批次目录 `docs/orchestrator/batches/B-<YYYYMMDD>-<短名>/` 包含 `plan.md`、`batch.json` 及三类外挂详情目录（`issues/`、`decisions/`、`runs/`）。

`plan.md` 采用**两段式结构**（前半面向 Agent/工具、后半面向项目负责人）：
- **第一部分（给 Agent 与工具用）**：
  1. **任务总表**（`<!-- ORCH:BEGIN:tasks -->`）：含任务 ID、依赖、执行/验收角色、**显式三态执行状态（`待开工 / 实施中 / 已完成`）**、与 `tickets.ts` 同口径的权威状态、细分阶段、分支与链接；
  2. **问题与待办索引**（`<!-- ORCH:BEGIN:issues -->`）：索引预检失败、验收返工、流程摩擦、健全性红线等，链接到 `issues/<TaskID>.md`；
  3. **人工决策记录**（`<!-- ORCH:BEGIN:decisions -->`）：索引全部 `Q1..Qk` 决策单，链接到 `decisions/<TaskID>_Q<k>.md`。
- **附录（给人看的说明与实施纪实）**：
  - **附 1. 任务目标、背景与实施方案**：锚点外静态区，批前用人话写清目标、方案与排除范围并交用户审阅后开工，编排器永不覆盖；
  - **附 2. 实施与验收过程**（`<!-- ORCH:BEGIN:human_log -->`）：按时间顺序列出每一步（含 `DECIDE`、`RETRY`、智能体检、超时或无新提交记录）的 `human_note`、执行信息（Agent、模型与推理强度合写、Agent 耗时、测试耗时、单步增量 Token/费用）与产出链接（探针子目录超 3 个文件自动折叠为目录链接 + 文件总数）；
  - **附 3. 最终结果与需你留意的事**（`<!-- ORCH:BEGIN:human_summary -->`）：每张单的一句话结果、总耗时与总消耗账单，以及分开展示的**“需你留意的任务事项”**（业务/技术告知）与**“流程摩擦（供后续优化流程）”**（无摩擦时省略）。问题索引中 `流程摩擦` 固定严重度为 `低`（不因正文含“健全性”误标 `高`）。

**允许冗余 + 唯一权威来源规则**（副本由 `plan_sync.ts` 经整行锚点定位 + 锚点中和重写，且在工作树内实时同步）：

| 事实 | 权威来源 | 出现副本的地方 |
| :--- | :--- | :--- |
| 缺陷与临时措施状态 | 模块台账（`docs/ledger/*.md`） | `plan.md` 问题索引、`issues/` |
| 用户裁定、任务范围 | 交接单 / 提案附录 | `plan.md` 决策记录、`decisions/` |
| 实施过程与实测数字 | 任务日志（`docs/log/tasks/`）、验收报告（`docs/tests/`） | `plan.md` 附 2 / 附 3、`runs/` |
| 提交、分支、是否已合入 | git | `plan.md` 任务总表、`.orchestrator/state/*.json` |

---

## 3. 第一层地基设计（`preflight.ts` + Git 钩子 + `tickets.ts`）

第一层既服务于人工派单，也是编排器 `PREFLIGHT` 与状态推导的底层引擎。

### 3.1 `tools/preflight.ts`（9 项确定性门禁）

```bash
node tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>] \
  [--skip-impact] [--skip-census] [--impact-filter <子串>]... [--json <out>]
```

前置条件：工作树为干净的**提交态**（`jenny.code-workspace` 与 `.orchestrator/` 除外）。9 项检查如下：

| # | 检查项 | 现行实现逻辑 |
| :-: | :--- | :--- |
| 1 | **四大真值源零漂移 + `tools/` 类型检查** | 并发跑 `grammar-check`、`diag-check`、`attr-check`、`builtin-check`；改动触及 `tools/**/*.ts`（不含 `vscode-jenny/`）时额外执行 `tools` 的 `tsc --noEmit`。 |
| 2 | **三件套闭环核对** | 核查 `docs/log/tasks/<TaskID>.md` 与 `docs/handoff/<TaskID>.md` 存在且随改动提交、交接单末尾有非空 `## 完成情况汇总`（返工轮须有新一轮汇总）；交接单点名 `D<数字>` 时核查 `docs/ledger/*.md` 已更新（或日志声明“无需更新台账”）。 |
| 3 | **工作区洁净、防越界与历史密钥扫描** | 拦截 `jenny.code-workspace`、`.orchestrator/`、`docs/design/archive/`、`library/archive/`，扫描私钥与疑似密钥（Lark Webhook 地址受 IP 白名单保护不拦）；**逐笔扫描中间提交**防止历史泄漏。 |
| 4 | **`TEMP(` 临时措施登记核对** | 扫描非 `.md` 新增行中的 `TEMP(...)`：必须是 `T<数字>` 且已在 `docs/ledger/*.md`「临时措施」表登记，**禁止挂 `D<数字>`**。 |
| 5 | **提交标记格式校验** | 核查 `merge-base..HEAD` 非合并提交均带 `[<已登记 Agent>]` 前缀及一致的 `Agent:`、`Task: <TaskID>` 尾标（动态读自 `agent_collaboration.md` §1，拒绝已退役旧名；`human` 与 `Merge ` 跳过）。 |
| 6 | **`impact_scan` 预测比对** | 改动触及 `compiler/src/`、`library/`、`docs/design/specs/` 或提供 `--predict` 时，自动读取任务日志中 ```` ```json impact-predict ```` 在导出副本上跑 `impact_scan.ts`；出现预测外变化时返回**特定退出码 `2`**（机械失败优先返回 `1`）。 |
| 7 | **多模块台账状态轨迹只追加** | 核查 `docs/ledger/*.md`（排除 `README.md`）既有条目未被删除且状态轨迹完整保留基准原文为前缀：卡片模式（`## 总览` + `## 条目详情` 下的 `### <ID>` 卡片）守卫卡片内 `- **状态轨迹**：` 只追加并校验总览与详情编号一一对应（总览短状态/排期允许更新）；表格模式守卫末列只追加。全部台账按编号跨文件核对，整行或整卡归档放行，重复留两份拦截（2026-11-26）。 |
| 8 | **`patch_census` 双目录自动实跑** | 改动触及 `compiler/` 时，在导出副本上按正确参数序（当前树在前、基准树在后）调用 `docs/tests/patch_census.py`，校验 7 列合计行非全 0。 |
| 9 | **形式化证明与向量同步门禁**（2026-11-28 `A2`） | 按 `merge-base..HEAD` 改动文件分类（`classifyFormalPaths` / `formalModeFor`）：Lean 触发路径为 `FORMAL_LEAN_PATHS`（`formal/JennyCore/`、`formal/Main.lean`、`formal/JennyCore.lean`、`formal/lakefile.`、`formal/lean-toolchain`、`formal/lake-manifest.json`、`formal/tools/`）加 `formal/` 下其他 `.lean`（`formal/docs/` 除外），TLA+ 触发路径为 `formal/tla/` 下非 `.md` 文件，`formal/vectors/` 下 `gc_*` 归 TLA+、其余归 Lean。都没命中 → `SKIP`（不起子进程，0 秒；`formal/README.md`、`formal/docs/**`、`docs/ledger/formal.md`、`compiler/tools/formal_diff.gaps.json` 不触发）；否则以子进程跑 `node tools/formal_check.ts check --mode lean\|tla\|all --json <临时文件>`，各项行原样附上；子进程退出码非 0、报告缺失或无法解析都判失败（FC11）。`--json` 报告顶层新增 `formal`（`mode`、`status`、`triggeredBy`、`exitCode`、`checks`、`envMissing`、`durationMs`），供编排器持久化复用。 |

**退出码**：`0` 全部通过；`1` 第 1～5、7、9 项有失败、第 8 项工具自身异常或参数 / 工作树前置条件不满足；`2` 仅第 6 项出现预测外变化（与 `1` 同时存在时返回 `1`）。

末尾另附调用 `tickets.ts` 检查 `plan.md` 与权威来源一致性，偏差仅打印 `[WARN]`、不影响退出码。

### 3.2 仓库内 Git 钩子（`tools/githooks/`）

通过 `git config core.hooksPath tools/githooks` 启用，规则完全复用 `tools/preflight.ts`：
- **`pre-commit`**：拦截暂存区禁改路径与密钥；触及规范/内建/编译器/语料时跑四大 `*-check`；触及 `tools/**/*.ts`（不含 `vscode-jenny/`）时跑 `tools` 类型检查；当前分支是验收分支 `orch/<TaskID>-acc` 时（`accept_rules.ts` 静态导入，只依赖 `tools/lib/` 叶子模块，不反向导入 `preflight.ts` 入口），暂存区每个改动对照验收起点调用 `accept_rules.checkAcceptanceChange`，越界当场拒绝并打印可写范围（越界时跳过耗时的 `*-check` 与类型检查）。编排器只为验收子进程注入 `GIT_CONFIG_COUNT/KEY_0/VALUE_0`（`core.hooksPath=<验收 worktree>/tools/githooks`）启用本钩子，不改用户 git 配置。
- **`pre-commit` 形式化分档（2026-11-28 `A2`，非验收分支执行）**：
  1. 暂存区含 Lean 源（同第 9 项 Lean 触发路径）时，只跑秒级 `node tools/formal_check.ts check --mode static`（`X1`：剥注释扫描 `sorry` / `axiom` 声明 / `native_decide`），失败即拒绝，明细写 `formal_check --mode static 失败（X1）`；完整 `X1`–`X6` 留给 `preflight` 第 9 项；
  2. 暂存了 `formal/vectors/` 下的派生向量、却没有同批暂存任何 Lean / TLA+ 生成源时当场拒绝，提示“派生向量禁止直接手改”，登记差异豁免改 `compiler/tools/formal_diff.gaps.json`，改了生成源则运行 `node tools/formal_check.ts sync` 并与生成源同批暂存。
  未启用钩子时，同类问题由 `preflight` 第 9 项兜底拦截。
- **`commit-msg`**：校验主题前缀与 `Agent:` / `Task:` 尾标；支持 `JENNY_HUMAN_COMMIT=1` 放行用户提交、`Merge ` 自动放行、`JENNY_SKIP_HOOKS=1` 应急跳过。

### 3.3 `tools/tickets.ts`

```bash
node tools/tickets.ts [status] [--active-only] [--json] [--base <ref>]
```

- 扫描 `docs/handoff/T-*.md`、git 分支/提交与 `.orchestrator/locks/`，推导 7 类权威状态（`实施中`、`待验收`、`已验收待合入`、`退回返工`、`暂停`、`待指派`、`已验收/已关闭`），并核对 `plan.md` 一致性（只警告不拦截）。
- **实施提交正向判定（`isImplCommit` / `isImplFile`）**：导出供 `orchestrator/store.ts` 共用，显式区分真实实施产出提交与批前规划/立项提交（仅改交接单、`batch.json`、`plan.md` 或规划文档），防止批前准备提交被误判为任务已合入。`IMPL_ARTIFACT_RE` 识别 `formal/` 下的实现产出（2026-11-28 `A2`）：只改 `formal/JennyCore/` 等形式化源码的提交算实施产出，只改 `formal/docs/` 或 `formal/README.md` 的不算。

---

## 4. 核心编排器设计（`tools/orchestrator/`）

### 4.1 批次清单 Schema（`batch.json`）

```ts
export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";

export interface BatchDefaults {
  impl_cli: "agy";
  impl_agent_id: string;           // 默认 "agy-code"
  impl_model?: string;             // 支持合写（如 "gemini-4-neon-high"）或与 effort 分写
  impl_effort?: EffortLevel;
  accept_cli: "claude";
  accept_agent_id: "claude-acceptance";
  accept_model?: string;           // 支持合写（如 "opus-high" / "opus-5.5-high"）自动拆参
  accept_effort?: EffortLevel;
  max_preflight_retries: number;   // 默认 2
  max_auto_rework: number;         // 默认 1：验收退回后无条件自动返工的基础额度
  max_rework_rounds: number;       // 默认 3：返工总上限（含人工拍板后的返工轮）；超出基础额度后由验收线 rework_assessment 判定可否自动续返工；不得小于 max_auto_rework
  impl_timeout_sec: number;        // 默认 1800（30 分钟）
  accept_timeout_sec: number;      // 默认 1500（25 分钟）
  timeout_grace_sec?: number;      // 软超时宽限期，默认 1800（30 分钟；0 = 立即硬超时）
  rate_limit_max_waits?: number;   // 默认 4：同一次 Agent 调用连续撞额度上限、自动等待的最多次数；超出熔断（T-20261202-orch-rate-limit-wait）
  rate_limit_max_wait_sec?: number; // 默认 28800（8 小时）：单次需要等待的最长时长；超出（如周额度）不等、直接熔断
  skip_regress?: boolean;          // 默认 false。true 时主控不跑全量 regress / regress --full / --fast（文档设计类任务用，可 override 按单开）；
                                   // 改动有任一文件不在 isRegressNeutralPath 范围内时失败关闭、照常全量；需要额外测试由验收线自行判断（验收 SOP §2.2）
  regress_affecting_paths?: string[]; // 可选（可 override 按单配）。显式指定影响回归/门禁测试的路径白名单（目录以 / 结尾按前缀，其余按精确路径；纯白名单覆写，
                                   // validate 仅在未覆盖 compiler/ 或 library/ 时报预警不阻塞）；缺省走 neutral_paths.ts 默认规则（docs/design/specs/proposal/*.md 默认中性）
}

export interface TaskSpec {
  id: string;                      // T-YYYYMMDD-短名
  title: string;
  handoff_path: string;            // 必填：须先起草交接单并进入基准分支
  step0_required: boolean;
  depends_on: string[];            // 须引用批内前置任务且无环、按序排列
  probes_script?: string;          // 可选：主控在导出副本上运行
  worker?: string;                 // V1 省略（"local"）；V3 填远端主机名
  override?: Partial<BatchDefaults>;
}

export interface BatchSpec {
  batch_id: string;                // B-YYYYMMDD-短名
  base_branch: string;             // 默认 "origin/develop"
  mode: "serial";
  auto_push_work_branch: true;
  auto_merge_develop: boolean;     // 默认 true（仅合入本地 develop 并同步 plan.md，绝不推送）；兼容旧批次显式 false
  auto_push_develop: false;        // 类型层 + 运行时校验双重锁死 false
  defaults: BatchDefaults;
  tasks: TaskSpec[];
}
```

**模型与推理强度合写解析（`resolveModelEffort` / `formatModelSpec`）**：
- `agy`：原生模型名自带档位后缀（如 `gemini-4-neon-high`），`model` 原样透传，显式配置 `effort` 时另附 `--effort`。
- `claude`：原生 CLI 将 `--model` 与 `--effort` 拆开；若 `model` 末尾带 `-(low|medium|high|xhigh|max)`，自动拆成 `base` + `effort`，并将简写 `opus-5.5` / `sonnet-5.5` 规范为 `claude-opus-5-5` / `claude-sonnet-5-5`。报告与飞书卡片统一展示为合写格式。

### 4.2 状态机与流转规则

共 **8 个流转态**（`PENDING` → `PREPARE` → `[STEP0_IMPL → STEP0_REVIEW]` → `IMPLEMENTING` → `PREFLIGHT` → `ACCEPTING` → `MERGED`，主工作区不满足安全条件或 `auto_merge_develop: false` 时安全降级停在 `READY_TO_MERGE`）与 **3 个挂起/终态**（`MERGED`、`BLOCKED_HUMAN`、`ABORTED`）。（2026-11-26 移除原独立 `MERGE_GATE` 阶段，基准合并解冲突与全量验收回归统一并入 `ACCEPTING`。）

| 状态 | 执行者 | 正常出口 | 异常 / 卡点出口 |
| :--- | :--- | :--- | :--- |
| `PENDING` | 主控（+ 可选只读体检） | ① `git fetch` 确认全部 `depends_on` 已进入基准、交接单在基准分支存在；<br>② **一级预检**：若 `plan.md` 执行状态为 `已完成`，直接转 `MERGED`；<br>②b **开跑前确认检查**：基准上的交接单有未确认标记（`findUnconfirmedPreRunMarkers`）→ `BLOCKED_HUMAN`（`SPEC_RULING`，续跑回 `PENDING` 重新检查，不置 `prestartApproved`）；<br>③ **二级预检**：脚本快速查分支/提交异常（0 Token），无异常直接进 `PREPARE`；有疑点且未人工放行时，交给只读 `claude` 智能体检，放行后置 `prestartApproved = true` 进 `PREPARE`。 | 交接单缺失、或智能体检返回 `NEED_HUMAN` → `BLOCKED_HUMAN`。 |
| `PREPARE` | 主控 | 校验排他锁与同任务分支冲突 → `git worktree add --no-track -b orch/<TaskID>`（并防御性解绑误追踪上游）→ 软链 `compiler/node_modules`（登记 `.git/info/exclude`）→ 把 `PENDING` / `PREPARE` 阶段写在 `.orchestrator/pending/` 下的决策单补进 worktree 并随本步状态提交 → 写排他锁、发 🔵 开工卡 → 按 `step0_required` 进 `STEP0_IMPL` 或 `IMPLEMENTING`。 | 同任务已有其他分支或活跃锁 → `BLOCKED_HUMAN`（`WorkspaceConflict`）。 |
| `STEP0_IMPL` | `agy -p` | 扫描触点、写设计卡与 `impact-predict`、提交并推送 `orch/<TaskID>` → `STEP0_REVIEW`。记录 `stageStartHead` 供超时续跑防误判。 | 超时 / 回执非法 / 主动 `NEED_HUMAN` → `BLOCKED_HUMAN`（保留现场、会话与 `stepLogs`）。 |
| `STEP0_REVIEW` | `claude -p`（只读导出副本） | `PASS` → `IMPLEMENTING`；`PASS_WITH_NOTES` → 主控把 `step0_notes` 追加进交接单并提交后直进 `IMPLEMENTING`。 | `MINOR_FIX`（≤1 次）→ 合并 `rework_items` 与 `step0_notes` 回 `STEP0_IMPL`；`NEED_HUMAN` 或第 2 次未过 → `BLOCKED_HUMAN`（**`blockFromReceipt` 同时保留 `NEED_HUMAN` 随附的 `rework_items` / `step0_notes` 进 `pendingNotes`**）。 |
| `IMPLEMENTING` | `agy -p` | 按交接单或返工清单实现；会话期间主控拉起临时本地 Verify RPC（`verify_rpc.ts`，仅绑 `127.0.0.1` 随机端口 + 256-bit Bearer Token，经环境变量注入），实施线提交代码后可调用 `node tools/orchestrator.ts verify`（默认 `--skip-closure` 跳过第 2 项三件套闭环），由主控亲自抢 `withHeavyGateLock` 跑 `preflight` + 实施期 `regress` + `--catalog` 并把通过结果直接入账（`lastPreflightRegress` / `lastPreflightFormal` / `lastPreflightImpact`），失败原地修复重跑；随后把实测数字写入任务日志与交接汇总、仅提交中性文档并回执 `PASS` → `PREFLIGHT`。 | 主动 `NEED_HUMAN` / 超时 / 无新提交（对照 `stageStartHead`）→ `BLOCKED_HUMAN`。 |
| `PREFLIGHT` | 主控脚本 | **预检前先零冲突对齐最新基准**（`alignBaseBeforePreflight`，2026-11-30 起）：任务分支未包含最新生效基准时主控 `git merge --no-ff`（说明写“预检前对齐基准”），使预检实测的就是将要验收、合入的那棵树；有冲突或合并异常则中止合并、分支保持原样，留给 `ACCEPTING` 的 `alignBaseBeforeAccept` 按原流程（冲突交验收线解），不在预检阶段停单。随后在仓库级重型门禁互斥锁 `.orchestrator/locks/heavy-gate.lock`（`withHeavyGateLock`，多批次并行时自动错峰排队；空/半写锁文件宽限期 3s 后原子重命名回收）保护下运行 `preflight.ts` + 全量 `regress`（默认并发 `availableParallelism()`，E38 独占串行收尾）+ `--catalog`，全绿后自动推送 `orch/<TaskID>` → `ACCEPTING`。全量 `regress` 全绿时 `runPreflightGate` 另返回分项结果与实测 `HEAD`（`regressCache`），写入 `TaskRunState.lastPreflightRegress`。**沿用判据 `regressReusable`**（2026-11-30 起，只看树内容）：实测那棵树与目标树之间的差异全在回归中性路径内（`isRegressNeutralPath`；空差异即同一棵树，其间有合并提交无妨）。`verify` 后仅补写中性日志/交接单或返工轮仅改文档时，`PREFLIGHT` 复用前序 `regress` 与通过态 `formal_check`（`--skip-formal`），`impact_scan` 经双树缓存（`--base-cache`/`--base-key` + `--cur-cache`/`--cur-key`，键由 `impactTreeKey` 过滤中性文档生成）+ 2 核轮转分片（`--jobs`）在双树命中时秒过；`ACCEPTING` 满足判据时复用分项、只补跑对应档位 `E16x` 交叉校验。批次开关 `skip_regress` 生效时两处都不跑（见 §4.1 `BatchDefaults`）；`runPreflightGate` 从 `--json` 报告读出第 6 项通过摘要（`readPreflightImpact`，须含 40 位 `head` / `mergeBase` 且 `unexpected` 为空）写入 `TaskRunState.lastPreflightImpact`，并读出 `head` 与 `formal` 字段（`readPreflightFormal`）写入 `TaskRunState.lastPreflightFormal` 供 `ACCEPTING` 零重复复用。 | 退出码 `2`（`impact_scan` 预测外变化）→ 推送分支并进 `BLOCKED_HUMAN`；其他机械失败且重试 `< max_preflight_retries` → 回 `IMPLEMENTING`，否则 `BLOCKED_HUMAN`。 |
| `ACCEPTING` | 主控 + `claude -p` | ① **验收前对齐最新基准**（`alignBaseBeforeAccept`；预检前已对齐且其后基准未前进时直接跳过）：检查任务分支是否已包含最新生效基准（开启 `auto_merge_develop` 时优先本地 `develop`）；未包含且无冲突时主控自动 `git merge --no-ff`；有冲突时建验收 worktree `orch/<TaskID>-acc`（上下文写入 `mergeTarget`），交验收线在**单独一笔 Merge commit** 内解决全部冲突（`pre-commit` 与 `inspectAcceptanceMerge` 放行授权合并文件范围、仍拦禁改路径/密钥/真值源与 `tools` 类型检查），校验通过后并入任务分支并记录 `mergeResolution`；<br>② **主控在合并态上算事实**（在 `withHeavyGateLock` 重型门禁互斥锁下执行）：导出合并后待验副本 `exportDir` 与只读 `merge-base` 基线副本 `baseDir`；复核轮无解冲突且未触及重测路径时复用上轮事实；否则按 `needsFullCrossCheck`（唯一触发列表 `E16X_FULL_TRIGGERS`）决定档位跑唯一一次 **`regress --full --fast`**（常规单）或 **`regress --full`**（触及敏感入口自动升档；事实块、`factsVerdict` 与 `measurements` 按 `regressModeLabel` 如实标明实际模式）、`--catalog`、`patch_census`、`impact_scan`（若 `lastPreflightImpact` 与当前 `mergeBase` 一致且满足 `formalCacheUsable` 则直接复用 `PREFLIGHT` 结果，否则实跑）、分配新 fuzz 种子并登记提交、`probes_script`（重测路径 `ACCEPT_RETEST_PREFIXES` 含 `formal/`，返工增量只改 `formal/` 时也不复用上轮事实）；**形式化事实 `AcceptanceFacts.formal`（`computeAcceptanceFacts`，Q2 零重复构建）**：`lastPreflightFormal.headCommit` 等于待验 `tip`，或是 `tip` 的祖先且其间没有合并提交、改动全在 `docs/orchestrator/` 下（只有编排器迁移时提交的 `plan.md` 同步，`formalCacheUsable`，2026-11-28 用户确认，见[形式化设计](./formal_pipeline_integration_design.md) §4.4.1）时直接复用（`source: "reused"`，不跑命令），否则改动未触及形式化触发路径（`formalModeFor` 为 `skip`）时记 `skipped`，否则在 `exportDir` 跑唯一一次 `node tools/formal_check.ts check --mode <m> --json <私有临时目录>`（`source: "ran"`，报告缺失或无法解析判失败并记 note，临时目录用完即删）；`status` 为 `fail` 时 `factsVerdict` 推返工项“formal_check 未通过（…）”，事实块写一行 formal_check 结果（复用 / 导出副本实跑 / 未跑），提示词注明 PREFLIGHT 同提交结果直接复用、验收线不必重跑；新种子 fuzz 带 `--out` 写出缺陷清单 `defects.json`，报健全性缺陷时**先做基线重放分流**（`triageFuzzDefects` + `fuzz_replay.ts`：逐条缺陷程序在 `exportDir` 与 `baseDir` 各用该树自己的检查器与参考执行重放，口径同 fuzz `evaluate()`）；报 GC 审计缺陷（汇总行“审计缺陷 N。”记 `fuzz.auditDefects`）时另做一次独立的审计分流（`--kinds audit`，结果记 `fuzz.auditTriage`，与健全性分流互不影响），未全部基线既有时 `factsVerdict` 只列异常项、不进硬红线（审计缺陷可来自被拒程序，由验收线结合基线判断）；<br>③ **验收线专注判断与自提交**：在常规验收 worktree `orch/<TaskID>-acc` 上做五维留出探针、撤回变异、修法性质审阅、写验收报告（若解过冲突须单列 `## 合并解冲突清单`）、交接结论与台账/提案状态收尾并自提交；<br>④ **收单与直合本地 `develop`**（`inspectAcceptance` + `completeAcceptedTask`）：复查白名单与解冲突章节（不通过续接一次，仍不过熔断），并入任务分支、替换残留占位号、推送终态 `orch/<TaskID>`；`auto_merge_develop: true` 且主工作区满足安全守卫（干净、位于 `develop`、无进行中 git 操作、已包含 `origin/develop`）时直接 `git merge --no-ff` 合入本地 `develop`、清理 worktree/分支/锁、置 `MERGED` 并在本地 `develop` 提交 `plan.md` 收口同步（**只提交不推送**），发 🟢 完成卡并自动推进下一单；主工作区不满足守卫或 `auto_merge_develop: false` 时安全降级至 `READY_TO_MERGE`。 | **健全性红线分层**：<br>· 绝不允许 `soundness_defects > 0` 给 `PASS` / `PASS_WITH_NOTES`（强制红色熔断）；<br>· **主控 fuzz 基线分流（A-gate）**：在决定返工 / `SOUNDNESS_REDLINE` 之前（第 1 轮与复核轮同一入口），全部缺陷两侧都复现且类一致 → 判基线既有，不调 `handleRework`、不进 `IMPLEMENTING`、不动 `reworkCount`，只增 `baselineTriageRounds`（`plan.md` / `runs/` / `status` 显示“基线分流 N 次”，不参与 `decideAutoRework`），逐条证据写入事实块交验收线查台账登记；任一条只在待验侧复现、待验侧不复现（不稳定）、清单缺失或条数不符、无基线副本、重放失败或超时 → 失败关闭，按本单新引入走下两条，返工说明 / 熔断证据标出哪些基线既有；<br>· 首轮发现本单引入、根因清晰的局部缺陷（含主控 fuzz 首次命中）且 `reworkCount < max_auto_rework` → `reworkCount++` 自动退回 `IMPLEMENTING`；<br>· 范围外经基线确认既有且根因独立的缺陷：登记新台账不计入 `soundness_defects`，不中断本单；<br>· 复核轮仍有本单健全性缺陷、规范冲突或需定夺 → `BLOCKED_HUMAN`（🔴/🟠）。<br>**返工轮次（`decideAutoRework`）**：<br>· `reworkCount` 只在“验收退回”或“验收阶段挂起后拍板退回实施”时推进；<br>· 超出基础额度、未达 `max_rework_rounds` 且无本单健全性缺陷时，看验收线回执 `rework_assessment` 判定可否自动续返工，否则 🔴 `REWORK_LIMIT`。 |
| `READY_TO_MERGE` | 等待用户 / 降级兜底 | 仅在 `auto_merge_develop: false` 或主工作区当时脏/不在 `develop` 无法自动合入本地 `develop` 时进入。用户手动合入后由 `run` / `status`（`reconcileMergedTasks`）核对并清理 worktree/分支/锁迁 `MERGED`；或主工作区恢复干净后 `run` 自动补做本地合入与 `plan.md` 提交。批次全部结束后 `status` 的 `syncClosedBatchPlan` 兜底同步任何剩余待同步的 `plan.md` 到本地 `develop`（不推送）。 | 用户可执行 `decide` / `abort`。 |

**关键状态机保障**：
- **选项级路由（`HumanGate.options[].next_stage`）**：支持 `STEP0_IMPL | IMPLEMENTING | ACCEPTING | HOLD | ABORT`，允许同一决策单的不同选项路由到不同阶段（例如验收挂起后“确认放行”直达 `ACCEPTING` 复用全绿事实收尾，而非误打回 `IMPLEMENTING`）。
- **决策原文与确认项口径**：已拍板决策记 `DecisionLogEntry.choiceLabel`（所选选项标签），验收提示内联该标签，只在决策单确实在任务工作树内时给“详见”路径；第 0 步设计卡分“待用户裁定项”（非空即 `NEED_HUMAN`）与“请验收线确认项”（核对线在 `step0_notes` 答复放行）两节。
- **`plan.md` 同步提交归属**：状态迁移时自动生成的 `docs(orchestrator): 同步 plan.md` 提交，归属迁出态 `from` 的执行方，保证提交历史角色准确。
- **验收线写入规则（唯一定义：`tools/orchestrator/accept_rules.ts` 的 `ACCEPT_WRITE_RULES` / `checkAcceptanceChange`）**：pre-commit 钩子、编排器收单、验收提示词（`renderAcceptWriteRules` 生成）三处共用，单测断言提示词与规则逐条一致。
  1. `docs/tests/**`（报告与留出探针）：可新建、修改、删除；
  2. 本单交接单 `handoffRel`：只许末尾追加（新文本必须以起点版本开头）；
  3. 新建后续交接单 `docs/handoff/T-*.md`：只许新建（以验收起点 `<tip>` 判断），不得改删其他既有交接单；
  4. `docs/ledger/*.md`（排除 `README.md`）：只追加（`checkLedgerAppendOnly`，新增行含占位号时先干跑替换再校验，原有行不动），不得删除；
  5. `docs/design/specs/proposal/*.md`：只许改状态行（`proposalStatusOnlyViolation`），不得新建或删除。
  - 运行期缓存已被 `.gitignore` 挡住，不会被提交；强行提交时按“不在可写范围”报出。主控在验收前的改动（如登记 fuzz 种子）已在起点 `<tip>` 里，不出现在 `<tip>..acc` 中。
  - 验收进行中（存在 `accRun`）拍板的人工决策记录先记在 `accRun.deferredHandoff`，并入后再补进交接单，避免与验收线追加的结论在交接单末尾冲突。
  - 中断恢复：回执已返回（`accRun.receipt`）则直接重新收单；验收线运行中中断则复用 acc worktree 与上轮事实续接会话；有 acc 分支而无 `accRun` 记录视为残留，失败关闭进 `BLOCKED_HUMAN`。

### 4.3 异构 CLI 适配、权限配置与结构化回执契约

**CLI 调用参数（`tools/orchestrator/runner_local.ts`）**：
- **实施线（`agy`）**：`agy -p <prompt> --mode auto --output-format json --json-schema <inline_json> [--model …] [--effort …] [--conversation <implSessionId>]`，工作目录为独立 worktree。
- **验收线（`claude`）**：`claude -p <prompt> --output-format json --json-schema <inline_json> --allowedTools <tools> --permission-mode <mode> [--add-dir <baseDir>] [--model …] [--effort …] [--resume <sessionId>]`。按运行位置分三档权限：
  - `CLAUDE_ALLOWED_TOOLS`（正式验收 `ACCEPTING`，验收 worktree `orch/<TaskID>-acc`）：`Read,Glob,Grep,Bash,Edit,Write` + `--permission-mode bypassPermissions`——彻底放开 `diff`、`grep`、管道、重定向、`git add` / `git commit` 与 `/tmp` 临时变异副本读写；出口边界由 `accept_rules.ts` 唯一规则承担：提交时 pre-commit 钩子当场拒绝，收单时编排器复查（钩子可被 `JENNY_SKIP_HOOKS=1` 绕过，收单兜底）；
  - `CLAUDE_STEP0_REVIEW_TOOLS`（第 0 步核对 `STEP0_REVIEW`，只读导出副本）：`Read,Glob,Grep,Bash` + `--permission-mode dontAsk`——放开完整 `Bash`（含 `diff` / `grep` / 管道 / `node` 等只读检查），仅保留禁用 `Edit` / `Write` 防止误改不会回写的临时副本；
  - `CLAUDE_READONLY_TOOLS`（开工智能体检 `PRESTART_CHECK`，直接运行在真实主工作区）：`Read,Glob,Grep,Bash(git status *),Bash(git log *),Bash(git show *),Bash(git branch *),Bash(git rev-parse *)` + `--permission-mode dontAsk`——保持严格只读。

**结构化回执 `AgentReceipt`（`types.ts`）**：
```ts
export interface AgentReceipt {
  verdict: "PASS" | "PASS_WITH_NOTES" | "MINOR_FIX" | "REWORK" | "NEED_HUMAN";
  commit: string | null;
  summary: string;
  human_note?: string;              // 2～4 句通俗人话总结（进 plan.md 附 2 与飞书卡片）
  step0_notes?: string[];           // PASS_WITH_NOTES / MINOR_FIX / NEED_HUMAN 随附口径补充
  rework_items?: string[];          // 退回时的明确返工条目
  rework_assessment?: {             // 验收线退回（REWORK / MINOR_FIX）时必填：能否不经用户自动返工
    auto_rework_ok: boolean;
    kind: "test_gap" | "doc_fix" | "local_fix" | "structural" | "spec_gap" | "scope_change";
    same_root_cause: boolean;       // 与此前任一轮返工同一根因（铁律 5）
    reason: string;
  };
  unexpected_notes: string[];       // 任务告知 / 需留意项（新台账、顺手修法、覆盖面提醒等业务/技术事实）
  process_friction?: string[];      // 流程摩擦（仅限规则/SOP/模板/提示词/编排器/工具问题，存入 t.frictions 与 issues，不混入 unexpected）
  metrics?: {
    regress?: string;
    fuzz_seed?: number;
    soundness_defects?: number;
    impact_scan_unexpected?: number;
  };
  human_gate?: {
    gate_type: "SPEC_RULING" | "SCOPE_CHANGE" | "UNEXPECTED_IMPACT"
             | "REWORK_LIMIT" | "SOUNDNESS_REDLINE" | "MERGE_APPROVAL" | "RUNTIME_ERROR";
    background: string;
    evidence: string;
    options: Array<{
      key: string;
      label: string;
      pros_cons: string;
      next_stage?: "STEP0_IMPL" | "IMPLEMENTING" | "ACCEPTING" | "HOLD" | "ABORT";
    }>;
  };
}
```

**耗时与 Native Token / USD 精确去重遥测**：
- 耗时由主控墙钟实测拆分为 `agentMs` 与 `testMs`；
- Token 与费用按两端 `--resume` 实测特性去重：`agy` 同会话 `usage.*` 为单调累计值 → 按 `sessionId` 取差分；`claude` `usage.*` 为单次增量直接累加，而 `total_cost_usd` 为同会话累计值 → 按 `sessionId` 取差分。

**回执兜底与额度上限识别**（`runner_local.ts` `runAgent`，T-20261202-orch-rate-limit-wait）：
- **会话记录兜底只认本次调用**：`claude` 最终输出不是合法回执时，主控从会话记录（`~/.claude/projects/<cwd 编码>/<sessionId>.jsonl`，HOME 取子进程环境）里找最后一次 `StructuredOutput`，但只认 `timestamp` 不早于本次调用开始时刻（留 2 秒余量）的行，没有 `timestamp` 的行不认。续接会话时历史里有上一步的回执，不能拿来当本步回执（2026-12-02 `B-20261202-std-prep-frontend` 验收撞限后捡到合并解冲突那一步的旧回执，被误判“写入越界”）。
- **额度上限识别**（`detectRateLimit`）：只在最终输出与会话记录兜底都没有本次回执时判断（本次已交回执就照常收单）。`claude`：信封 `is_error === true`，且 `api_error_status === 429` / `api_error_type === "rate_limit_error"` / `api_error === "usage_limit_reached"` 任一；从 `result` 解析恢复时刻（`parseResetAt`：`resets 10:20pm (Asia/Tokyo)`、`resets 8pm (…)`、`resets Dec 5, 3pm (…)`，按括号里的 IANA 时区换算，只给钟点时取下一个该钟点，解析不出就不带）。`agy`：尚无真实样本，初版按 `429` / `RESOURCE_EXHAUSTED` / `quota` / `rate limit` 匹配 stdout 与 stderr，收到样本后收紧。识别到时 `RunAgentResult.rateLimit = { message, resetAt? }`，自动等待见 §4.4 第 5 条。

### 4.4 后台运行、软超时宽限期与看门狗（`daemon.ts` / `runner_local.ts`）

1. **默认脱离终端后台运行**：`run`、`decide`（非 `--no-run`）、`retry`（非 `--no-run`）先在主进程完成轻量静态预检（批次合法性、决策选项合法性、防双开检查），通过后以 `detached: true` + `--fg` 拉起后台进程，日志写入 `.orchestrator/logs/<batch-id>/daemon.log`；传 `--fg` 强制前台运行。主控在 PREFLIGHT / ACCEPTING 跑的每条命令（preflight、regress、E16x、patch_census、impact_scan、fuzz 与基线重放、probes、formal_check）以及导出副本，都在日志里写 `<任务>：[预检|验收事实] ▶ <步骤>：<命令>（目录 …）` 与 `✔/✘ <步骤>：退出码 N · 耗时 …`，另有 preflight 分项耗时、regress 最慢 5 项与一行“分步耗时”汇总；汇总同时写进 `runs/<任务>.md` 的“主控实测”（T-20261130-orch-step-timing）。
2. **心跳与崩溃兜底**：后台进程每 60 秒原子刷新 `.orchestrator/runtime/<batch-id>.json`（含 `pid`、`task_id`、`stage`、`heartbeat_at`、`status`）；捕获 `uncaughtException` / `unhandledRejection` / `SIGTERM` / `SIGINT` 时标记 `crashed` 并尽力在 3 秒内发送 🔴 看门狗卡。
3. **外部看门狗 `watch`**：巡检 `.orchestrator/runtime/*.json`，对 `dead_pid`、`stale_heartbeat`（含非法时间戳失败关闭）、`crashed` 按 `batch_id:pid:kind` 去重发送 🔴 飞书告警（健康返回 `0`，异常返回 `2`）。推荐本机配置 5 分钟 cron。
4. **软超时预警宽限期**：Agent 调用达到 `timeoutSec` 且 `timeout_grace_sec > 0`（默认 1800s）时，不立即杀进程，而是先发 🟠 超时预警卡并每 2 秒轮询 `.orchestrator/runtime/timeout_<taskId>.json`：
   - 若期间子进程自行完成，正常继续；
   - 若用户执行 `timeout <task-id> --extend [秒数]`，延长硬截止时间；
   - 若用户执行 `timeout <task-id> --kill` 或宽限期满无操作，终止进程组、**保留 worktree / 日志 / sessionId** 并进 `BLOCKED_HUMAN`。
5. **额度上限自动等待续跑**（`state_machine.ts` `callAgent`，所有阶段的 Agent 调用都经这一个入口；T-20261202-orch-rate-limit-wait）：
   - **调用前看全局标记**：`.orchestrator/rate_limit/<cli>.json`（`{ until, message, batchId, taskId, at }`）未到期就先等到 `until` 再调，避免多个批次轮流撞限；后台进程重启后也靠它接着等，不会立刻重发。
   - **撞限后**：不算返工、不算预检重试、不进 `BLOCKED_HUMAN`。等待截止取恢复时刻 + 5 分钟缓冲（`RATE_LIMIT_BUFFER_MS`）；没有恢复时刻时取现在 + 30 分钟试探间隔（`RATE_LIMIT_PROBE_MS`）。写全局标记（只在比已有标记晚时覆盖）、任务记 `rateLimitWait = { cli, until, message, waits }`、加一条步骤记录“<阶段>（额度上限，自动等待）”与问题索引“额度上限”、日志一行、发 🟠 `rate_limit` 卡（§5.2）。等待用注入的 `OrchOptions.sleep`（默认 `setTimeout`），心跳由 `setInterval` 照常刷新；等待时长不计入 Agent 用时。
   - **续跑**：有会话号时续接原会话，提示词为 `RATE_LIMIT_CONTINUE_PROMPT`（“额度已恢复，请继续完成上一条消息交给你的任务；如果还没开始，就按上一条消息从头执行……只输出一个 JSON 回执对象”）；没有会话号时原样重发原提示词。拿到回执后清掉 `rateLimitWait` 与本单写的、已到期的全局标记（别的任务写的不清）。
   - **兜底上限**（`defaults.rate_limit_max_waits` 默认 4、`rate_limit_max_wait_sec` 默认 28800）：同一次调用连续撞限超过次数上限，或单次需要等待超过时长上限（如周额度），进 `BLOCKED_HUMAN`（`RUNTIME_ERROR`，标题“<cli> 额度上限（自动等待超限）”，背景写明原因、恢复时刻与已等次数；选项 A“到恢复时间后 retry 续跑”、B“终止本单”）。
   - **可见性**：`status` 对等待中的任务显示“⏳ 等待额度恢复（<cli>，至 <本地时间>[，已到点][，第 N 次]）”。
   - 不覆盖 `runner_chat.ts`（`std_factory` 的 HTTP 执行器已有 429 重试）；全局标记只在本机 `.orchestrator/` 下，不跨机器共享。

### 4.5 `WorkerRunner` 抽象接口（为 V3 多机预留）

`WorkerRunner` 定义 6 个操作：`prepareWorkspace`、`runCommand`、`runAgent`、`exportArchive`、`pushWorkBranch`、`cleanupWorkspace`。V1/V1.1 由 `LocalRunner` 实现；V3 新增 `SshRunner` 时状态机与通知模块零改动。

### 4.6 双工作流扩展：`std_factory` 标准库流水线与 `packed_loop`（`Orch-Std-1`～`Orch-Std-3`）

编排器通过 `batch.json` 顶层字段 `workflow: "compiler" | "std_factory"`（省略默认 `"compiler"`，二期 `"pkg_factory"` 预留）区分两条工作流。`workflow === "compiler"` 保持 §4.1～§4.5 全部行为 **100% 向后兼容**；`workflow === "std_factory"` 面向无 GC 标准库生产与 AI 编码数据飞轮（规划详见 [`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)）：

```mermaid
flowchart LR
    PENDING --> PREPARE --> DESIGNING
    DESIGNING -->|"confirm_blueprint=true"| BLUEPRINT_REVIEW
    DESIGNING -->|"confirm_blueprint=false"| IMPLEMENTING["IMPLEMENTING (packed_loop)"]
    BLUEPRINT_REVIEW -->|"decide A"| IMPLEMENTING
    BLUEPRINT_REVIEW -->|"decide B"| DESIGNING
    IMPLEMENTING -->|"PASSED + FC-3"| PREFLIGHT["PREFLIGHT (std 轻量门禁)"]
    IMPLEMENTING -->|"REPORTED_ISSUE / 失败"| BLOCKED_HUMAN
    PREFLIGHT -->|"全绿"| ACCEPTING["ACCEPTING (异构双审)"]
    PREFLIGHT -->|"可重试失败"| IMPLEMENTING
    ACCEPTING -->|"PASS / PASS_WITH_NOTES"| MERGED["MERGED + 幂等 export-corpus"]
    ACCEPTING -->|"REWORK (DESIGNING)"| DESIGNING
    ACCEPTING -->|"REWORK (IMPLEMENTING)"| IMPLEMENTING
```

1. **蓝图设计（`DESIGNING`）与人工蓝图审阅（`BLUEPRINT_REVIEW`）**：
   - 写范围由 `tools/orchestrator/accept_rules.ts` 唯一定义（`STD_DESIGN_WRITE_RULES` / `checkStdDesignChange` / `renderStdDesignWriteRules`），仅放行 `<targetModule>.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md` 与本单任务日志，**绝对禁止写 `.jn` 或触及 `compiler/`、`formal/`、`docs/design/specs/`**。
   - 进入 `DESIGNING` 前主控在任务 worktree 的 gitdir 写入 `jenny-std-design.json`（`STD_DESIGN_CONTEXT_FILE`），`pre-commit` 钩子实时拦截越界提交；出口运行 `runStdBlueprintGate`（校验写范围、无 `.jn`、`validateBlueprintFile` `FC-1` 非空双区、`jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json` 零错误）；通过后立即删除 `jenny-std-design.json`。若任务设 `confirm_blueprint: true`，进入 `BLUEPRINT_REVIEW` 挂起待用户 `decide`（A → `IMPLEMENTING`，B → `DESIGNING`）。
2. **`packed_loop` 四模块受限打包编码闭环（`IMPLEMENTING`）**：
   - `context_packer.ts`：强制 `FC-1` 非空校验、`FC-2` 剥离 `jenny_test` 保留行号、静态语言前缀（`full_skill` / `syntax_card`）组装、合并 `--ai-json` 诊断与 `FC-3` 零泄题黑盒失败摘要；
   - `runner_chat.ts`：支持 OpenAI-compatible HTTP（强制 `extractBatchAllowedApiHosts` 批次级白名单防 task 级覆盖、`FC-6` 全链路脱敏）与 CLI 纯对话会话，批次共享 `EndpointSerialQueue` 与 `BatchCostTracker`；
   - `compiler_loop.ts`：以 `withStrippedJniInPlace` 原位脱敏编译自愈（`finally` 字节还原 + SHA-256 硬断言 `FC-3`）→ 恢复原版 `.jni` 执行 `jenny run --strict-handles --json` 揭盲测试与零泄题黑盒续聊 → 影子矩阵 `impl_matrix` 双跑评测（主产物零污染）；模型诚实输出 `report_issue` 立即还原 `.jn` 并挂起 `BLOCKED_HUMAN`；返工轮自动为 `coder_label` 追加 `-rework<N>` 且默认只跑主编码器，保护首轮 `seq_001.jn` 与 `Pass@1` 遥测；
   - `std_telemetry.ts`：落盘 `attempts.jsonl`、`snapshots/`、`conversations/`、`acceptance_frictions.jsonl`，复用编译器 `lexer.ts` 计算废止语法幻觉率 `SHR`，聚合 `Static/Functional Pass@1`、`Compile/Blind Heal` 与费用指标。
3. **轻量门禁与可插拔 `std_test_cmd`（`PREFLIGHT` / `ACCEPTING`）**：
   - `std_factory` **不运行全仓 `compiler/tools/regress.ts`**；改为 `preflight.ts --skip-impact --skip-census` + `FC-5` 范围守卫（`checkStdFactoryTaskScope`，拦截 `compiler/**`、`formal/**`、`docs/design/specs/**` 与无关模块）+ 配对 `jenny.ts check --gc-policy=forbid --ai-json` + 揭盲 `jenny.ts run --strict-handles --json` + 可选 `std_test_cmd`（替换 `{target_module}` / `{target_jni}` / `{task_id}` / `{stage}` 并注入 `JENNY_STD_TARGET_MODULE` / `JENNY_STD_STAGE`）；
   - `ACCEPTING` 在对齐最新基准后的导出副本上由 `computeStdAcceptanceFacts` 聚合上述门禁结果与 `std_telemetry.ts` 编码指标注入 `promptStdAccepting`；验收线在回执中上报 5 向摩擦归因 `friction_items`（必要时经 `ledger_seq.ts alloc AF` 或 `AF_NEW_1` 登记 [`docs/ledger/ai_friction.md`](../../ledger/ai_friction.md)），并在 `REWORK` 时按 `rework_target: "DESIGNING" | "IMPLEMENTING"` 精确路由。
4. **幂等语料与指标导出（`export-corpus`）与防污染铁律**：
   - 由 `std_telemetry.ts` 的 `exportBatchCorpus` 实现，支持独立 CLI `node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>]`（默认输出至 `benchmarks/corpus/<batch-id>`），并在 `MERGED` 自动合入及 `reconcileMergedTasks` 对账收口时幂等触发；
   - 原子产出 5 份 UTF-8 无 BOM 文件（全程 `redactDeep` 脱敏、无动态时间戳、重复执行逐字节幂等）：`sft_blueprint_impl.jsonl`、`traj_self_heal.jsonl`、`pref_dpo_pairs.jsonl`、`friction_events.jsonl`、`batch_ai_metrics.md`；
   - **防污染铁律**：仅状态为 `MERGED` 且目标路径不在 `benchmarks/seed_10/**` 等留出名单内的模块才准进入 `sft_blueprint_impl.jsonl` 或作为 `pref_dpo_pairs.jsonl` 的 `chosen_jn`。

---

## 5. 飞书通知、隐私防线与 CLI 命令

### 5.1 Webhook、签名与隐私脱敏

- **Webhook 地址**：按发出通知的角色动态读取自 [`docs/rules/agent_collaboration.md`](../../rules/agent_collaboration.md) §1 Agent 表的 `lark-webhook` 列（IP 白名单保护）；若设置环境变量 `JENNY_LARK_SECRET`，自动附带 `timestamp` 与 HMAC-SHA256 `sign`。
- **三层外发防线**：
  1. `stripCodeAndDiff`：自动剥离源码围栏与 unified diff，替换为指向仓库文档的提示；
  2. `sanitizeLarkMd`：按尖括号深度扫描保护任意层嵌套泛型（如 `Vec<Option<T>>`、`<U: A | B>`）不被 `lark_md` 吞掉，同时保留 `<at>` / `<font>` / `<text_tag>` 标签；
  3. `redactDeep` + `fitText`：屏蔽所有 Webhook Token 与密钥，超 2500 字截断并附文档路径与行号定位。

### 5.2 八类飞书卡片（`LarkMessage.kind`）

| `kind` | 颜色 / 触发时机 | 核心内容 |
| :--- | :--- | :--- |
| `start` | 🔵 开工卡（`PREPARE` 首次就绪） | 任务目标、模型与推理强度合写、`plan.md` 路径。 |
| `handover` | 接手 / 交接通知 | Agent 接手某阶段时同步进度，显示本地时间（带时区偏移）。 |
| `rate_limit` | 🟠 额度上限 · 自动等待（T-20261202-orch-rate-limit-wait） | Agent 撞额度上限时发：CLI 原始提示、“不算返工、不熔断”、自动续跑时刻与第几次等待（上限几次）、需要立即处理时停掉后台进程或 `abort` 的命令、`plan.md` 路径。超出兜底上限时改发 🔴 `meltdown`（`RUNTIME_ERROR`）。 |
| `timeout_warn` | 🟠 软超时预警 | 到达 `timeoutSec` 未结束，给出 PID、已耗时、剩余宽限期与 `timeout --extend / --kill` 命令。 |
| `decision` | 🟠 决策卡（`SPEC_RULING` / `SCOPE_CHANGE` / `UNEXPECTED_IMPACT` / `MERGE_APPROVAL`） | 直接由 `decisions/<TaskID>_Q<k>.md` 渲染 5 段完整信息 + 可复制 `decide` 命令。 |
| `meltdown` | 🔴 熔断卡（`REWORK_LIMIT` / `SOUNDNESS_REDLINE` / `RUNTIME_ERROR`） | 同 5 段结构，标红醒目提示熔断原因与保留现场路径。 |
| `done` | 🟢 精简完成摘要卡（进入 `READY_TO_MERGE`） | 人话总结、预期内门禁一句话带过、总耗时（Agent + 测试）与总 Token/费用、“需留意”仅列业务/技术告知项（无则省去）、若有流程摩擦另在末尾轻带一句计数（不挤占正文）、分支名与 `plan.md` 路径。 |
| `watchdog` | 🔴 看门狗 / 崩溃告警 | 进程退出、心跳停滞或未捕获崩溃详情、PID 与 `daemon.log` 路径（按 key 去重）。 |

### 5.3 终端控制命令集（`tools/orchestrator.ts`）

```bash
# 1. 静态校验批次目录（batch.json、依赖无环、plan.md 一致、交接单就位且没有开跑前未确认标记；对交接单完成标准未注明例外却写 regress --full 输出 [WARN] 预警）
node tools/orchestrator.ts validate <batch-id>

# 2. 启动或断点续跑（默认脱离终端后台运行；--fg 切前台）
node tools/orchestrator.ts run <batch-id> [--fg]

# 3. 查看进度（无参数总览全部活跃批次、后台 PID/心跳、逐步骤进度、待决策/待合入；
#    自动核对并收口已合入基准的 READY_TO_MERGE 与合并门禁上的暂停单；批次全部结束后在本地 develop 提交 plan.md 收口同步（不推送）；缺失本地缓存时按 Git + plan.md 只读重建）
node tools/orchestrator.ts status [<batch-id>] [--all]

# 4. 下达决策并续跑（--no-run 只记录不续跑，--fg 前台）
node tools/orchestrator.ts decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--fg] [--batch <batch-id>]

# 5. 从最近干净状态重试失败步骤（保留 sessionId 与现场）
node tools/orchestrator.ts retry <task-id> [--no-run] [--fg] [--batch <batch-id>]

# 6. 人工终止任务（加 --cleanup 才删除 worktree 与本地分支）
node tools/orchestrator.ts abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]

# 7. 处理软超时宽限中的子进程：立即熔断或延长宽限（默认再延 1800 秒）
node tools/orchestrator.ts timeout <task-id> (--kill | --extend [1800])

# 8. 外部看门狗（健康返回 0，异常返回 2；推荐配 5 分钟 cron）
node tools/orchestrator.ts watch [--stale-sec 900]

# 9. 幂等导出 std_factory 训练语料与 AI 指标报表（默认输出 benchmarks/corpus/<batch-id>）
node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>]

# 10. 实施会话内主控自检（仅在编排器 IMPLEMENTING 会话内可用；默认跳过三件套闭环，加 --full-preflight 跑全项）
node tools/orchestrator.ts verify [--full-preflight]
```

> **会话内口头委托拍板**：用户可在常规交互式 Agent 对话中要求 Agent 查 `status`、用人话解读决策单并在用户**明确说出选择**后代为执行 `decide` / `retry` / `abort`；严禁 Agent 未经用户明确指令擅自调用 `decide` 或 `abort`。

---

## 6. 安全清单与测试基线

### 6.1 防误操作安全清单

1. **排他锁与两级开工预检**：`.orchestrator/locks/<TaskID>.lock` + `git branch -a --list "*<TaskID>*"` + `plan.md` 三态执行状态 + 脚本/智能体检双重把关，防重复开工与误判已合入。
2. **分支与推送硬边界**：`pushWorkBranch` 强制校验 `/^orch\/T-\d{8}-[a-z0-9-]+$/`，禁止 `--force`；worktree 创建强制 `--no-track` 并自动清理误设上游；`auto_push_develop` 锁死 `false`；`auto_merge_develop` 仅在主工作区满足 `checkLocalBaseGuard` 时合入本地 `develop` 并提交 `plan.md`（不推送）。
3. **验收 worktree + 唯一写入规则**：验收线在本地 `orch/<TaskID>-acc` 上自己提交（不推送），`accept_rules.ts` 一份规则供钩子当场拒绝与收单复查；收单不通过续接会话一次，仍不通过熔断并保留 acc 分支作证据，不丢弃、不部分采用。第 0 步核对仍在无 `.git` 导出副本只读执行。
4. **超时保留现场与幂等恢复**：超时、异常或崩溃均保留 worktree、日志与 `sessionId`；状态文件原子写，丢失可按 Git 与 `plan.md` 重建。

### 6.2 自动化单测与类型检查

改动 `tools/` 下代码后必须全绿（刻意独立于 `compiler/tools/regress.ts`，避免编译器反向耦合流程工具）：
- `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`（0 错误，在仓库根执行；与 `preflight` / `pre-commit` 的修复提示同一写法）
- `node tools/tests/preflight_hooks_tickets_test.ts`（地基 9 项门禁造错、形式化触发路径分类、真实壳脚本 `git commit` 钩子与 `tickets.ts` 单测）
- `node tools/tests/formal_check_test.ts`（`formal_check.ts`：`X1` 静态扫描、TLC 双后端探测优先级、`X4` 漏登与公理白名单（含真实 Lean 端到端：`open/omit/include/variable … in theorem` 漏登、`run_cmd addDecl` 注入公理）、`X6` 基准与变异杀伤（JVM / 原生两条路，无 `java` 时醒目 `SKIP`）、命令行与缺工具失败关闭；夹具在临时目录现场生成）
- `node tools/tests/orchestrator_v1_test.ts`（V1 全状态机、真实 git worktree 与卡片快照单测，2026-11-28 实测 238 条断言）
- `node tools/tests/orchestrator_v1_1_test.ts`（V1.1+ 后台/看门狗/软超时/遥测去重/验收写入规则与钩子（含真实 CLI 入口与壳脚本 `git commit`）/路由/摩擦收口单测，2026-11-28 实测 163 条断言）
- `node tools/tests/orch_std_1_schema_test.ts`（`std_factory` 批次 Schema、明文密钥与外发白名单拦截、`STD_DESIGN_WRITE_RULES` 与 `AF` 发号器单测）
- `node tools/tests/context_packer_test.ts`（`context_packer.ts` `FC-1`/`FC-2`/`FC-3` 脱敏、打包与黑盒摘要防泄题单测）
- `node tools/tests/orch_std_2b_loop_test.ts`（`runner_chat.ts`、`compiler_loop.ts` 与 `std_telemetry.ts` 纯对话、原位脱敏还原、影子矩阵与 `SHR` 单测）
- `node tools/tests/orchestrator_std_factory_test.ts`（跨平台零 `/bin/sh` / `tar` 依赖的 `std_factory` 全链路状态机、`DESIGNING` 钩子与 `FC-1`/`FC-5`、返工路由、`export-corpus` 防污染与逐字节幂等、`compiler` 工作流回归锁单测）

---

## 附录 A：独立评审（`claude-acceptance`，2026-11-20，历史原文）

### A.1 结论

- **方向赞同：** 确定性主控、异构双线（`agy` 实施、`claude` 验收）、卡点停下等用户拍板、`develop` 由用户合入，与阶段回顾 §7 的分层思路一致。
- **更正：** 阶段回顾 §7.3 说“本机没有其他实施方产品的命令行”，是验收线漏查。`agy` 在 `~/.local/bin`，支持 `-p`、`--mode auto`、`--output-format json`、`--json-schema`、`--conversation`，本设计用到的参数都存在（2026-11-20 `agy --help` 实测）。
- **用户 2026-11-20 定：** ① 下面 A.2 的各项**不做硬约束**（不加分支保护、`pre-push` 钩子、独立 clone 或工具白名单一类的强制手段），写成协作规范，由 agent 按实际情况执行；② 用户需要一份清晰可读的文档，**允许冗余**，处理方式见 A.2 第 4 条。A.5 给出拟写入协作规范的条文。

### A.2 与现行规则的衔接（协作规范）

1. **推送。** 铁律 10 现为“推送一律等用户要求”。本设计让编排器推送 `orch/<TaskID>` 工作分支，需要用户在铁律 10 旁写明这一授权。规范内容：
   - 只推本单的 `orch/*` 工作分支；不推、不合并 `develop` / `master`；不 `--force`；
   - 推送前看一眼本次提交，确认没有凭证、`.orchestrator/`、`jenny.code-workspace` 等无关文件。
2. **工作位置。** 协作规范 §6“工作位置”定的是“主线任务在主工作区做”。编排模式下每单在 `orch-<TaskID>` worktree 里做，作为这条规则的例外写明，避免两条规则打架。
3. **权限边界。** 靠规范约束，不靠工具硬锁：
   - **实施线：** 只改本单 worktree 和本单分支；不动其他分支的引用；不碰主工作区。
   - **验收线：** 在 `git archive` 导出副本上复测；只回写 `docs/tests/` 下的报告、探针，以及交接单末尾的验收结论。
   - `--allowedTools` 只用来减少误操作，不当安全边界写进文档。本文 §4.3 写“在工具层硬限制验收线不能修改 `compiler/`”不准确：`Bash(git *)`、`Bash(node *)` 实际放行了 `git push`、`git reset --hard`，以及 `node -e` 写任意文件。请改成“规范约束 + 工具层防误操作”。
4. **可读主视图与单一真值源。** 用户 2026-11-20 指出：agent 能在多份文档间高效检索，但用户需要一份能直接读懂的文档，所以**允许冗余**。本设计 §2.3 的 `plan.md` 主视图加 `issues/`、`decisions/`、`runs/` 详情文档保留，按下面三条处理冗余：
   1. **每类事实指定一个权威来源，副本标明出处：**

      | 事实 | 权威来源 | 出现副本的地方 |
      | :-- | :-- | :-- |
      | 缺陷与临时措施的状态 | R15 台账 | `plan.md` §4、`issues/` |
      | 用户裁定、范围 | 交接单 / 提案附录 | `plan.md` §5、`decisions/` |
      | 实施过程与实测数字 | 任务日志、验收报告 | `plan.md` §6、`runs/` |
      | 提交、分支、是否已合入 | git | `plan.md` §2 / §3、`state.json` |

      副本里写明“以某处为准”。
   2. **副本由工具同步，不靠人分头维护。** `plan.md` 里放的是能直接读懂的摘要，不只是链接；由 `plan_sync.ts` 在每次状态变化时，从权威来源重写锚点区块。agent 手动改动时，先改权威来源，再同步副本。
   3. **定期查一致性。** `tickets.ts` / `preflight` 比对 `plan.md` 与权威来源的状态，发现不一致就提示（不拦截），以权威来源为准修正。
   - `state.json` 仍只当缓存，丢失后可以由 git 和交接单重建。

### A.3 根据近期验收经验的建议

1. **数字由主控确定性地算，验收线只做判断。** 把“不盲信回执数字”扩大到：
   - `patch_census`、`impact_scan` 与预测清单的比对、fuzz、P-32 这类 `run_probes`，都由编排器在导出副本上跑，结果作为事实交给验收线。
   - 先例：`P32-1` 实施方给 `patch_census` 传了提交区间（脚本要的是两个目录路径），输出全 0，日志就记成了“七列全 0”。
   - fuzz 种子现在靠交接单手写“已用到 2026122x”，改由编排器分配并登记。
2. **先写验收 SOP，再自动化验收。** 现在验收的做法散在历次验收报告里，没有成文；一次性的 `claude -p` 没有依据，容易退化成走清单。至少写进：
   - **五维留出探针：** 本地、成员导入、模块限定、同名异源、配对 `.jni`/`.jn`。`D224`、`D217` 都是靠这一类探针查出来的。
   - **测试是否锁住规则的撤回变异：** 例如 `P32-1` 删掉 9A 来源别名后测试全绿，说明消息文字没有测试锁定。
   - **核对实施方报的数字是否实测**（铁律 7）。
   - **核对台账状态是否只追加：** `P32-1` 覆盖了 `D220`、`D221`、`D225` 的状态历史。
   - **`run_probes.mjs` 会覆盖 `results_current.txt`：** 在导出副本里跑（导出副本没有 `.git` 时，加 `GIT_DIR` 指向主仓库）。
   - **门禁分档：** 实施方跑全量 `regress`，验收跑 `--full`，合入前跑 `--with-cli`。
3. **`preflight` 补两项：** 台账状态列只许追加、不许覆盖；`patch_census` 由脚本按正确参数跑。
4. **第 0 步核对加 `PASS_WITH_NOTES`。** 近期的第 0 步核对几乎都是“通过，补 N 条，实施时一并做，不再停”（`P31-2`、`P32-1`）。状态机只有 `PASS` / `MINOR_FIX` 时，这种情况会被退回重写。建议加 `PASS_WITH_NOTES`：把补充追加到交接单，直接进入 `IMPLEMENTING`。
5. **超时按单设，超时后保留现场。** 30 分钟对 `P32-1` 这种量级（实现提交 +1,854 行）不够。超时应停下发卡片、保留 worktree 和会话，不要杀掉重来。
6. **`MERGE_GATE` 在合并预演副本上跑。** `--with-cli` 应跑在“`orch` 分支与最新 `develop` 合并后”的副本上；否则这期间 `develop` 有别的合入，测的就是旧基线。
7. **小处：**
   - 模板 B 写的 `39/39` 现在是 40 项（`P32-1` 加了 `E40`）；
   - `claude -p` 的调用也加 `--json-schema`（`claude --help` 实测支持），与 `agy` 一致；
   - Lark 是外部服务，卡片只放摘要和仓库内路径，不贴代码或 diff。

### A.4 对 §7 四个问题的意见

1. **`batch.json`：** 同意。
2. **交接单起草：** V1 建议要求先有交接单再启动，`HANDOFF` 阶段不自动起草。交接单是确认范围的环节（铁律 8“用户确认的方案不能悄悄缩小”）；目前每张都由验收线起草、用户看过再派，这一步不宜自动化。等跑稳后，再考虑对“台账已裁定、范围明确”的小单放开。
3. **预测清单写在任务日志的 `json impact-predict` 代码块里：** 同意；比对由编排器自己跑（A.3 第 1 条）。
4. **落地顺序：** 单 1（`preflight` + 钩子 + `tickets.ts`）不依赖本附录里的其他意见，可以先开工。同时补验收 SOP（A.3 第 2 条）和 fuzz 种子登记。编排器 V1 等 A.2、A.3 的修订落进正文、用户拍板后再开工；第一张试跑单用 `D209` 合适。

### A.5 拟写入协作规范的条文（编排器 V1 落地时同批写入 `agent_collaboration.md`）

> **编排模式（`orchestrator.ts` 调度的任务）：**
> - **工作位置：** 每单在 `/home/ubuntu/workspace/.worktrees/jenny/orch-<TaskID>` 做，是“主线任务在主工作区”的例外；不碰主工作区和其中未提交的文件。
> - **分支与推送：** 只在本单 `orch/<TaskID>` 分支上提交；按用户授权可以推送这一分支，推送前确认没有凭证与无关文件；不推送、不合并 `develop` / `master`，不改写已推送的提交。
> - **实施线：** 只改本单范围内的文件；遇到规范未定、范围要变、预测外影响时，用 `NEED_HUMAN` 停下，不自行处理。
> - **验收线：** 在导出副本上复测；只回写验收报告、留出探针和交接单末尾的验收结论；结论按验收 SOP 给出。
> - **记录：** 批次 `plan.md` 是给用户读的主视图，要能直接读懂（写摘要，不只放链接），允许与台账、任务日志、交接单冗余。每类事实以权威来源为准（缺陷状态以台账为准，裁定以交接单或提案为准，过程与数字以任务日志和验收报告为准，提交以 git 为准）：先改权威来源，再同步副本；发现不一致时以权威来源修正。
> - 以上是协作规范，不靠工具强制；遇到规范没覆盖的情况，按铁律的本意判断，并在日志里写明。

---

## 附录 B：`v2` 修订对账表（对照附录 A，`agy-design`，2026-11-21，历史记录）

| 评审条目 | 附录 A 要求 | `v2` 修订内容 |
| :--- | :--- | :--- |
| **A.1 / A.2 #1–#3** | 不做重型硬锁，推送/工作位置/权限边界靠协作规范约束；`--allowedTools` 定位改“规范约束 + 工具层防误操作” | 更新核心原则第 4/5 条、§4.3、§6.1 |
| **A.2 #4** | 允许 `plan.md` 主视图冗余，指定四类事实唯一权威来源、副本由 `plan_sync.ts` 同步、`tickets`/`preflight` 只提示不拦截、`state.json` 可重建 | 更新 §2.3、§3.1、§3.3、§4.2 |
| **A.3 #1** | `patch_census`、`impact_scan`、fuzz 种子分配与运行、`run_probes` 由主控确定性跑 | 更新 §1.2、§2.1、§4.1、§4.2 |
| **A.3 #2** | 先补验收 SOP 与 fuzz 种子登记再自动化验收 | 落地 `docs/rules/acceptance_sop.md` 与 `docs/tests/fuzz_seeds.json` |
| **A.3 #3** | `preflight` 补台账只追加与 `patch_census` 自动执行 | §3.1 扩为 8 项检查 |
| **A.3 #4** | 第 0 步核对增加 `PASS_WITH_NOTES` | §4.2 `STEP0_REVIEW` 与 §4.3 `AgentReceipt` 新增 `PASS_WITH_NOTES` / `step0_notes` |
| **A.3 #5** | 超时按单可配、超时保留现场与会话 | §4.1、§4.2、§6.1 补入 |
| **A.3 #6** | `MERGE_GATE` 在合并预演副本上跑 `--with-cli` | §1.2、§4.2、§5.2 同步 |
| **A.3 #7** | 门禁 40 项、`claude -p` 加 `--json-schema`、飞书不贴源码/diff | §4.3、§5.2 同步 |
| **A.4 #1–#4** | 同意 `batch.json` 与 `impact-predict`；V1 先有交接单再启动（精简为 9 态） | §4.1 `handoff_path` 必填、§4.2 精简为 9 流转态 |

---

## 附录 C：V1.1 升级设计索引（2026-11-22，已并入正文）

原 V1.1 升级设计（对应交接单 [`T-20261122-orchestrator-v1-1`](../../handoff/T-20261122-orchestrator-v1-1.md)）的 C.1～C.7 各项（默认后台与看门狗 `daemon.ts`、无参全局 `status`、模型与推理强度透传、精确耗时与 Token/USD 去重遥测、两段式 `plan.md`、飞书卡片重构与 `lark_md` 泛型保护、导出副本缓存过滤）已全部落地并随 2026-11-25 全面对齐整合至正文 §2～§6，演进详情见下方[修改日志](#修改日志)。

---

## 修改日志

> **登记规则**：以后每次改动 `tools/orchestrator`、`tools/preflight.ts`、`tools/tickets.ts` 或 `tools/githooks/` 的行为、接口、权限边界、门禁或通知逻辑时，须先更新上文对应章节，再在本表**顶部**追加一行记录。

| 日期 | 版本 / 提交 | 作者 | 变更要点 |
| :--- | :--- | :--- | :--- |
| 2026-12-09 | `v0.2` 出口流程摩擦收口（`T-20261209-v0-2-friction`） | `claude-code` | 依据 [`v0.2` 出口核对报告](../../tests/2026-12-09_v0_2_exit_check.md) §9 与任务日志 §1 的全量对照：① 新增交接单机械自查 `tools/handoff_check.ts`（纯函数 `tools/lib/handoff_check.ts`：行内代码路径存在性、诊断全名注册表核对、`--base origin/develop`），`validateBatchWarnings` 对批次交接单逐张调用，结果作为 `[WARN]` 不阻塞；② `validateBatchWarnings` 新增批次 `fuzz_seeds.json` `seed_range` 与 `seed_range.ts` 不一致预警，以及 `compiler` 工作流实施线 / 验收线同模型族预警（用户定只预警）；③ `accept_rules.ts` 提案正文放行“> **状态”与“- **状态”两种卷首状态行（`ACCEPT_WRITE_RULES` 说明同步）；④ `prompts.ts` 验收收尾：台账只对交接单写明由本单关闭的条目追加“已验收”，只推进的追加“本单范围已验收，条目仍开放”，提案部分落地追加“本单部分已验收”。 |
| 2026-12-06 | 退役 `--with-cli` 与 F1/F2/F3 收口（`T-20261206-retire-with-cli`） | `agy-code` | 用户 2026-12-06 拍板彻底退役 E16x“全量 3115 条逐条起进程”一遍（历史从未独立查出差异，状态隔离已由 `resetCompilerState()` + E37 守住）：① `spec_corpus.ts` / `regress.ts` 删除 `--with-cli` 模式（传入报退役提示退出 2），收敛为 `--full`（5 遍进程内 + CLI 壳 16 条抽检）与 `--full --fast`（2 遍进程内 + CLI 壳 16 条抽检）两档；② `gates.ts` 更名 `E16X_FULL_TRIGGERS` / `needsFullCrossCheck`，敏感入口自动升 `--full`，`regressModeLabel` 兼容旧值 `"with-cli"` 映射为 `regress --full`；`state_machine.ts` 保留读旧键兼容、不再写旧键；③ F1：`regress.ts` 调度函数抽至独立模块 `compiler/tools/regress_schedule.ts`，恢复无条件 `await main()`（修软链接绝对路径静默空跑）；④ F2：`store.ts` `reclaimStaleHeavyGateLock` 归还分支改用 `linkSync`（`restoreReclaimedLock`，目标已存在绝不覆盖新锁）并在 rename 前二次校验 token；⑤ F3：对齐 `prompts.ts`（完整 7 个触发入口）与旧注释，同步 §1.2、§2.1、§4.1、§4.2、§5.3 及四份规则/清册/README。 |
| 2026-12-06 | 回归效率第一批与 E38 CPU 计时（`T-20261205-regress-efficiency-batch1`） | `agy-code` | 起因：单机 2 核下常规单回归耗时过长（串行 `regress` 约 5.5m、每次验收固定全量 3115 条 `--with-cli` 子进程约 9.5m、多批次争抢导致 `E38` 墙钟误红）。① `spec_corpus.ts` / `regress.ts` 新增 `--fast` 降频档（进程内 2 遍 + CLI 16 条抽检）与默认并发调度（`availableParallelism()`，LPT 重项优先 + `E38` 独占串行收尾，输出严格保序）；`E13` 补齐 `零诊断通过` 断言、`E10` 去重 20 次子进程；`E38`（`check_perf_guard.ts`）改为按子进程自有 CPU 时间（`user + sys`）判定阈值并配 `RLIMIT_CPU=60s` 卡死防线，彻底去墙钟误报。② `gates.ts` / `state_machine.ts` / `plan_sync.ts` / `prompts.ts`：`ACCEPTING` 常规单默认跑 `regress --full --fast`，触及 `E16X_FULL_CLI_TRIGGERS` 敏感入口自动升档 `--full --with-cli`，事实块 / `factsVerdict` / `measurements` 按 `regressModeLabel` 如实标明实际模式；`PREFLIGHT` 持久化 `lastPreflightImpact` 供 `ACCEPTING` 同 `mergeBase` + `formalCacheUsable` 零重复复用。③ `store.ts` 新增仓库级重型门禁排他锁 `withHeavyGateLock`（`.orchestrator/locks/heavy-gate.lock`，含空/截断锁文件 3s 宽限期与原子 `rename` 回收防多等待者竞态），`doPreflight` / `doAccepting` 自动错峰排队。④ 同步 §1.2、§4.1、§4.2 与 `acceptance_sop.md`（含 §7 波次出口统跑 `--full --with-cli`）、`implementation_sop.md`、`agent_collaboration.md`。 |
| 2026-12-02 | Agent 额度上限识别与自动等待续跑（`T-20261202-orch-rate-limit-wait`） | `claude-code` | 起因：`B-20261202-std-prep-frontend` 验收会话一启动就撞 Claude 5 小时额度（429），编排器没认出来，会话记录兜底又捡到上一步（合并解冲突）的旧回执，收单误判“写入越界”熔断，只能人工清状态缓存后 `retry`。① `runner_local.ts`：`lastStructuredOutput` / `receiptFromTranscript` 加 `sinceMs`，只认本次调用开始之后的 `StructuredOutput`（根治旧回执）；会话记录路径的 HOME 取子进程环境；新增 `parseResetAt`、`detectRateLimit`，`RunAgentResult.rateLimit`（§4.3）。② `state_machine.ts` `callAgent`：调用前看全局额度标记，撞限后不算返工、等到恢复 + 5 分钟（无时刻按 30 分钟试探）续接原会话，超出 `rate_limit_max_waits` / `rate_limit_max_wait_sec` 熔断 `RUNTIME_ERROR`；`OrchOptions.sleep` 注入；`status` 显示 ⏳（§4.4 第 5 条）。③ `BatchDefaults` 新增两个可选字段并校验非负（§4.1）；`notifier_lark.ts` 新增 🟠 `rate_limit` 卡（§5.2）。 |
| 2026-12-02 | Wave 2 出口流程摩擦收口（`T-20261202-orch-wave2-friction`） | `claude-code` | 依据 [Wave 2 出口核对报告](../../tests/2026-12-02_wave2_exit_check.md) §9.2：① fuzz GC 审计缺陷进主控事实（`fuzz.auditDefects`）并独立做基线重放分流（`fuzz_replay.ts --kinds audit`、`fuzz.auditTriage`），未全部基线既有只列异常项、不进硬红线；修正审计缺陷让 fuzz 退出码 1 时误报“R5b 未通过”；② `runner_local` 给 `claude` 子进程补 Bash 工具超时变量，`COMMON_RULES` 要求长命令显式传超时、被转后台不重跑；③ 合并解冲突提示写出四大 `*-check` 完整命令；④ 验收提示：`impact_scan` 只有预测外变化才算异常，基准新带入文件补记预测放行；报告文件名以提示词为准；⑤ `decidedNotesForAccept` 按验收 worktree 判断决策单可见性，不在时给任务 worktree / `pending` 的绝对路径并内联原文（修 `S2.4-2` 续跑读不到决策单）。 |
| 2026-12-01 | `std_factory` 流水线合拢与幂等语料导出（`T-20261201-orch-std-3-pipeline-corpus`，合拢 `Orch-Std-1`～`3`） | `agy-code` | 依据 [`2026-11-28_orchestrator_std_extension_plan.md`](../../plan/archive/2026-11-28_orchestrator_std_extension_plan.md)（v3）合拢 `std_factory` 双工作流：① `accept_rules.ts` 新增 `STD_DESIGN_CONTEXT_FILE`（`jenny-std-design.json`）与 `FC-5` 范围守卫 `checkStdFactoryTaskScope`，`preflight.ts` `hookPreCommit` 接入 `DESIGNING` 阶段实时拦截；② `gates.ts` 新增 `runStdBlueprintGate`、`runStdPreflightGate` 与 `computeStdAcceptanceFacts`（内置配对 `jenny check --gc-policy=forbid`、`jenny run --strict-handles --json` 与可插拔 `std_test_cmd`，不跑全仓 `regress`）；③ `prompts.ts` 新增 `promptStdDesigning` / `promptStdAccepting` 与 `friction_items` / `rework_target` 契约，`plan_sync.ts` 汇总 `agy`/`claude`/`openai-chat` 三执行器并展示 `std_factory` Pass@1/自愈简报；④ `state_machine.ts` 接入 `PREPARE -> DESIGNING -> [BLUEPRINT_REVIEW] -> IMPLEMENTING(packed_loop) -> PREFLIGHT -> ACCEPTING -> MERGED`（批次共享 `EndpointSerialQueue` / `BatchCostTracker`、`extractBatchAllowedApiHosts`、`FC-3` `.jni` 零差断言、返工 `-rework<N>` 标签与 `rework_target` 分流），`compiler` 工作流 100% 零变化；⑤ `std_telemetry.ts` 新增防污染且逐字节幂等的 `exportBatchCorpus`，`orchestrator.ts` 新增 `export-corpus <batch-id> [--out <dir>]` 子命令并在 `MERGED` 收口时自动触发；⑥ 新增跨平台全链路集成测试 `tools/tests/orchestrator_std_factory_test.ts` 并同步正文 §2.2、§4.6、§5.3、§6.2。 |
| 2026-11-30 | 批次开关 `skip_regress` 与 E16x 编译缓存（`T-20261130-skip-regress-switch`、`T-20261130-xcheck-compile-cache`） | `claude-code` | 起因：`B-20261129-s2-6-lower-design` 只改文档，主控仍跑了 3 轮全量 regress（共约 17 分钟）和一次 26 分钟的 E16x。① `BatchDefaults.skip_regress`（默认 false，可 `override` 按单开）：开启后 `PREFLIGHT` 不跑全量 regress、`ACCEPTING` 不跑 `regress --full --with-cli`，`preflight.ts` 与 `--catalog` 照跑；`gates.isRegressNeutralPath` 定义回归不读的路径，本单改动有任一文件超出时失败关闭、照常全量，并在日志与事实块写明；事实块交代额外测试由验收线自行判断（[验收 SOP](../../rules/acceptance_sop.md) §2.2）。② `spec_corpus.ts` 逐条起进程那一遍的子进程默认继承 `NODE_COMPILE_CACHE`（与 `regress.ts` 同目录）：编排器复用预检 42 项、只补跑 E16x 时直接调 `spec_corpus`，原先没有编译缓存。③ 回归结果沿用判据改为 `regressReusable`（`T-20261130-regress-reuse-docs`）：实测那棵树与目标树只差回归中性路径即沿用；返工只改文档时第 2 轮起 `PREFLIGHT` 不再全量 regress，`ACCEPTING` 的 42 项复用也从“只有 plan.md 同步提交”放宽到同一判据（formal 复用判据不变）。 |
| 2026-11-28 | Wave 1 出口流程摩擦收口（`T-20261128-orch-wave1-friction`） | `claude-code` | ① `findUnconfirmedPreRunMarkers`：`validate` 与 `doPending` 拦截交接单里的开跑前未确认标记；② `doPrepare` 把 `.orchestrator/pending/` 里的决策单补进任务 worktree 并提交，`DecisionLogEntry.choiceLabel`；③ 提示词：设计卡确认项分两节、交接单错漏裁断次序、铁律 5 刹车与铁律原句对齐；④ `preflight` 的 `tools` 类型检查修复提示改直接调 `tsc`；⑤ `patch_census` `R` 列不计“设计卡”后的条款号列表。 |
| 2026-11-28 | 用户确认形式化事实复用口径 | `agy-design` | 用户批准 `A2` 待裁定项（`gates.formalCacheUsable`：待验 `tip` 相对 `PREFLIGHT` 实测提交无合并提交且仅含 `docs/orchestrator/` 同步提交时允许复用），移除 §4.2 正文中的“待用户确认”标记。 |
| 2026-11-28 | 形式化门禁接入（`T-20261127-formal-a2-pipeline-gates`，`A2`） | `claude-code` | 依据 [`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md) §4.2～§4.4 与 Q1/Q2：① 新增叶子模块 `tools/formal_check.ts`（`X1`–`X6`、TLC 原生 / JVM 双后端、`sync`，退出码只有 0 / 1）；② `preflight.ts` 新增第 9 项与 `--json` 顶层 `formal`，导出 `FORMAL_*_PATHS` / `classifyFormalPaths` / `formalModeFor`；`hookPreCommit` 加 `--mode static` 与“派生向量禁止手改”两条；③ `tickets.ts` 的 `IMPL_ARTIFACT_RE` 识别 `formal/`（排除 `formal/docs/`、`formal/README.md`）；④ 编排器：`TaskRunState.lastPreflightFormal`（`PREFLIGHT` 持久化、`store.ts` 加载校验）、`AcceptanceFacts.formal`（同提交复用 / 新合并提交且触及 `formal/` 时导出副本补跑 / 未触及记未跑）、`factsVerdict` 返工项、事实块一行、`ACCEPT_RETEST_PREFIXES` 加 `formal/`、提示词补形式化说明；⑤ 单测新增 `formal_check_test.ts`，三份既有单测各增用例组。正文 §2.2、§3.1～§3.3、§4.2、§6.2 同步。 |
| 2026-11-27 | 主控 fuzz 缺陷基线自动重放（`T-20261127-orch-fuzz-baseline-replay`，A-gate） | `claude-code` | 起因：`B-20261126-wave1-tail` 中 P-29 撞基线既有 `D296`、G-41 撞 `D304` / `D305`，`doAccepting` 不对照基线直接返工，白跑整轮实施并占返工额度。① `compiler/tools/fuzz.ts` 的 `--out` 额外写缺陷清单 `defects.json`（含缺陷单元全部文件，主文件为最小化程序）；② 新增 `fuzz_replay.ts`，主控 fuzz 改带 `--out`，报健全性缺陷时 `triageFuzzDefects` 在 `exportDir` / `baseDir` 两侧逐条重放（不是同种子重跑）；③ `doAccepting` 在返工 / `SOUNDNESS_REDLINE` 判定之前分流：全部基线既有 → 不返工、不动 `reworkCount`、只增 `baselineTriageRounds`、证据进事实块交验收线登记台账；其余（含重放失败、不稳定、类不一致、清单缺失）失败关闭照旧返工 / 熔断；④ `factsVerdict` 在分流放行时不漏 R5b；⑤ `plan.md` / `runs/` / `status` 显示“基线分流 N 次”，`parseRunSummary` 重建时读回。不新增状态、不改迁移表、`decideAutoRework` 不动。 |
| 2026-11-26 | 占位号只认新增行（`T-20261126-orch-placeholder-scope`） | `claude-code` | 起因：`S2.3-3` 收单时（`a9994a59`）验收线没有新登记任何条目，兜底扫描却把 `compiler.md` 卷首规则说明里的 `D_NEW_1` / `D_NEW_2` 当成新登记，向发号器白领 `D280`、`D281` 并把卷首改成正式号。① `ledger_seq.ts` 新增 `addedLineMask` / `addedLinesText` / `applyPlaceholderMapToAdded`（逐行多重集合对消，新文件整篇算新增）；② 收单兜底改为对每个改动文件取 `<tip>` 版本，只扫、只替换新增行；③ `accept_rules.ts` 的台账干跑替换同样只动新增行（原先既有轨迹里写着 `D_NEW_1` 字样会被误判为改写）；④ 单测：ledger_seq 2 条、V1 用例 6(k) 2 条（卷首说明 + 新登记只领 1 号、只追加轨迹不领号）、V1.1 用例 8 1 条；三条在旧代码上均变红。 |
| 2026-11-26 | 验收自提交单返工（`T-20261126-orch-acceptance-self-commit` 返工 1） | `claude-code` | 验收阻断缺陷 B1：acc 分支上经 CLI 入口的 pre-commit 钩子因 `preflight.ts`（入口、顶层 `await`）动态导入 `accept_rules.ts`、后者又（直接及经 `ledger_seq.ts`）反向导入 `preflight.ts` 而死锁（退出码 13）。① 拆出叶子模块 `tools/lib/git_exec.ts`（`git` / `repoRootOf` / `showAt`）与 `tools/lib/ledger_rules.ts`（台账解析与只追加校验），`preflight.ts` 原样再导出；`accept_rules.ts`、`ledger_seq.ts` 只从叶子模块导入；`hookPreCommit` 改静态导入；② V1.1 用例 8 新增经真实 CLI 入口与壳脚本真实 `git commit` 的放行 / 拒绝 4 格；③ 新增守卫 8g：`tools/` 下带顶层 `await` 的模块导入闭包不得绕回自身。 |
| 2026-11-26 | 验收线在 git worktree 里自己提交（`T-20261126-orch-acceptance-self-commit`） | `claude-code` | 起因：wave1b 第 3 单验收线三轮新建的后续交接单都没进分支——写入规则在提示词与 `syncBackAcceptance` 各写一份且对不上，越界产出被静默丢弃。① 新建 `accept_rules.ts`：`ACCEPT_WRITE_RULES` / `checkAcceptanceChange` 唯一定义（新增“本单交接单只许末尾追加”），提示词可写范围由 `renderAcceptWriteRules` 生成；② `ACCEPTING` 改为在 `orch/<TaskID>-acc` worktree 里调验收线、由它自己提交，`accRun` 记起点 / 回执 / 续接次数；③ 收单 `inspectAcceptance`（未提交改动、历史、内容）→ 不通过续接同一会话一次（`promptAcceptWriteFix`）→ 仍不通过 `BLOCKED_HUMAN` 保留 acc；通过则 `landAcceptance`（ff-only；任务分支只多了 `docs/orchestrator/` 记录时 cherry-pick；幂等），占位号兜底领号替换；④ pre-commit 钩子识别验收分支按同一规则当场拒绝，编排器经 `GIT_CONFIG_*` 只为验收子进程启用 `tools/githooks`；⑤ 验收进行中的人工决策记录延后补进交接单（`accRun.deferredHandoff`）；`abort --cleanup` 一并清理 acc；删除 `syncBackAcceptance`。第 0 步核对、实施线与合并门禁不变。 |
| 2026-11-26 | 批次收口同步 plan.md（`T-20261126-orch-merged-reconcile` 第 2 轮） | `claude-code` | 起因：收口后 worktree 已删，`plan.md` 无处提交，批次最后一单在 `develop` 上永远停在收口前状态（`858c2d49` 曾手工对齐 5 份）。① `TaskRunState.planSyncPending`：`finishMerged` 与 `reconcileMergedTasks` 收口时置位；② `syncClosedBatchPlan`：批次全部结束后由单批 / 全局 `status` 在主检出本地基准分支逐单提交 `[<验收 Agent>] docs(orchestrator): 收口同步 plan.md（<TaskID> → MERGED）`（带 `Task:` 尾标，只含本批次目录，不推送），守卫见状态表 `READY_TO_MERGE` 行，失败只提示、下次重试；③ `syncPlan` 新增 `onTaskBranch`（默认 true），基准分支同步传 false，使该单“当前状态”按 git 推导为已验收/已关闭；④ AGENTS.md 铁律 10 补授权；⑤ 单测：V1 7b-A 增 4 条（中途不提交、脏工作区跳过并保留标记、结束后提交且只含批次目录不推送、不重复），V1.1 用例 12 增全局 `status` 提交 1 条。 |
| 2026-11-26 | 合并门禁已合入收口（`T-20261126-orch-merged-reconcile`） | `claude-code` | 起因：`T-20261125-d242-d245-decl-rules` 预演合并冲突，用户直接在 `develop` 合并解冲突并推送，任务仍停在 `BLOCKED_HUMAN`（`status` 只收口 `READY_TO_MERGE`）；而 `retry` 会先把决策单与 `plan.md` 提交到任务分支，分支尖跑到基准前面，判不出已合入，只会再走一轮预演、再等合入。① `reconcileReadyToMerge` 改名 `reconcileMergedTasks`，按 `isAtMergeSide` 覆盖 `READY_TO_MERGE`、`MERGE_GATE` 与暂停点回到 `MERGE_GATE` 的 `BLOCKED_HUMAN`，收口时把暂停中的决策单索引记为已拍板；② `doMergeGate` 开头先核对已合入，已合入则跳过预演与 `--with-cli` 回归直接收口；③ `retryTask` 对暂停点为 `MERGE_GATE` 且已合入的单不写决策单、不追加提交，直接经 `doMergeGate` 收口；④ 抽出 `finishMerged`（先清理 worktree 再迁 `MERGED`，避免迁移时的 `plan.md` 同步提交落到任务分支）；⑤ V1 单测新增 7b（status / retry / MERGE_GATE 三条收口路径 + 未合入、暂停点在验收两个反例）。 |
| 2026-11-26 | 分布式台账发号器与流程摩擦优化第 2 批 | `agy-code` | ① 新增 [`tools/ledger_seq.ts`](../../../tools/ledger_seq.ts) 与远端孤儿分支 `origin/meta/ledger-seq`（用户 2026-11-26 授权），基于普通 git push 的 CAS 重试实现多机并行严格连续发号（零工作区污染、带本地最大号保底）；② `syncBackAcceptance` 放行验收线新建后续交接单（`docs/handoff/T-*.md`，仍禁改其他既有交接单），并支持台账占位号 `D_NEW_1` / `T_NEW_1` / `G_NEW_1` 先内存干跑校验（不通过不扣号）再一次性原子领号跨文件替换；③ `buildDeltaSummary` 在两轮间合并 `develop` 时按非合并提交过滤出本单改动文件并单列基准合并数；④ 删 `compiler.md` 卷首静态最大号，同步 `implementation_sop.md` §5 G2（差分/执行正例必过 `jenny check`）、`agent_collaboration.md` §4（交接单起草 4 项自查）、`spec_gap_ledger.md` §4 与 `prompts.ts`。 |
| 2026-11-26 | 第 0 步连带修复分流规则 | `agy-code` | `implementation_sop.md` 新增 §4.3“扫描新发现既有问题的连带修复分流”（第 0 步满足同触点、规范明文、小改动、边界可控 4 项门槛的小问题可显式纳入设计卡连带修复，编码中途与验收阶段不临时加塞，不满足门槛的既有 Minor 登记后按模块簇打包清债）；同步更新 `acceptance_sop.md` §5/§6.1 与 `tools/orchestrator/prompts.ts`（`promptStep0Impl` / `promptStep0Review`）。 |
| 2026-11-26 | 编译器台账卡片化（`T-20261126-ledger-format-redesign`） | `agy-code` | `docs/ledger/compiler.md` 改为“7 列精简总览表 + `### Dxxx` 详情卡片”结构；`preflight.ts` 的 `parseLedgerRows` / `checkLedgerAppendOnly` / `checkLedgerSetAppendOnly` 新增卡片模式支持（守卫 `- **状态轨迹**：` 只追加、校验总览与详情编号一一对应、忽略代码块内假标题、统一箭头空白规范化），保持对传统表格台账与临时措施表的完全兼容；同步更新 `prompts.ts`、`README.md` 与 `acceptance_sop.md` / `archive_sop.md`。 |
| 2026-11-26 | 编译器台账拆分（`T-20261126-ledger-split`） | `claude-code` | `preflight` 第 7 项改为 `checkLedgerSetAppendOnly`：`docs/ledger/` 全部台账按编号当一个集合核对，条目整行移到另一份台账（归档）放行，删除、改写状态原文、一行留两份拦截；单文件版 `checkLedgerAppendOnly` 保留给 `syncBackAcceptance`。`compiler.md` 只留开放条目与在用临时措施，已关闭条目移到 `compiler_archive.md`。 |
| 2026-11-25 | 流程摩擦优化 1～7（`T-20261125-orch-friction-fixes`） | `claude-code` | ① 主控 fuzz 改 `--show 3`，有健全性缺陷时 `extractFuzzDefects` 把缺陷行与最小化程序写进事实块（返工条目、熔断决策单直接可见）；② 事实块附 `regress --full` 分项（`parseRegressSuites`），验收线核对单项数字不必重跑；③ 第 0 步核对允许在 `/tmp` 自建临时探针抽样实测（导出副本仍只读）；第 0 步写卡须提交原型探针到 `docs/tests/<日期>_<任务>_step0/` 并写原型改动摘要；④ 设计卡必须有“## 待裁定项”，非空（或交接单要求开跑前确认而未记录）一律 `NEED_HUMAN` 汇总，缺该节按 `MINOR_FIX` 退回；⑤ 撤回变异临时副本须复制整个导出副本（含 `library/`）；⑥ 实施 SOP G2 写明“一个分支一个文件”；⑦ `patch_census.py` 的 R 列不再计“设计卡 R3”“P20-R1”这类带前缀引用，实施提示词要求引用设计卡条款写“设计卡 R3”。 |
| 2026-11-25 | fuzz 种子按批次号段分配（`T-20261125-orch-seed-by-batch`） | `claude-code` | 起因：`B-20261125-s2-wave1b` 与 `B-20261125-s2-3-2-arena-jrt` 在不同机器并行，都从 `origin/develop` 的 `next_seed` 起分配，撞号 `20280023`/`20280024`，且同改 `docs/tests/fuzz_seeds.json` 致预演合并冲突。① `batchSeedRange(batch_id)`：FNV-1a 32 位哈希取段，起点 `1e8`、每段 1000 个、共 100 万段（< 2^31），段内单调、跳过已用、用尽抛错；② 分配登记进本批次 `docs/orchestrator/batches/<batch-id>/fuzz_seeds.json`，编排器不再改写全局 `docs/tests/fuzz_seeds.json`（保留为历史与手工分配登记表，仍参与去重）；③ 本机缓存 `fuzz_seeds_local.json` 记录 `batch_id` 继续防未合入重试撞号；④ 删除 `applyAllocationText`。 |
| 2026-11-25 | 返工计数与验收线判定自动续返工（`T-20261125-orch-rework-policy`） | `claude-code` | ① 修返工计数：`applyDecision` 原按“历史里出现过 `ACCEPTING`”推进 `reworkCount`，返工轮内实施线上抛 `NEED_HUMAN` 拍板续跑会多记一轮（`T-20261125-s2-3-2a` 实际 1 轮记成 2 轮）；改为只认挂起时所处阶段（`BlockInfo.raisedIn`，旧缓存回推 `history`）；② 熔断文案：去掉“自动返工上限 1 轮 / 已自动返工 N 轮 / 按设计第 2 轮…”这类与实际计数和配置脱节的硬编码，改写“第 N 轮验收”“已返工 M 轮（基础自动额度、返工总上限）”和未自动续返工的具体原因；③ 新增 `defaults.max_rework_rounds`（默认 3）与回执 `rework_assessment`，超出基础额度后由验收线判定可否自动续返工（纯函数 `decideAutoRework`），健全性红线与同根因复发（铁律 5）仍熔断；④ 同步 `prompts.ts`、`acceptance_sop.md` §4 第 4 条。 |
| 2026-11-25 | 任务告知项与流程摩擦二分拆解 | `agy-design` | ① `TaskRunState` 新增独立 `frictions[]`，`callAgent` 将 `process_friction` 单独收口不再混入 `t.unexpected`（渲染兼容旧 state 缓存里历史混入项）；② `plan.md` 附 3 与 `runs/` 分开呈现“需你留意的任务事项”与“流程摩擦（供后续优化流程）”，问题索引中 `流程摩擦` 固定严重度 `低`（防正文含“健全性”误标 `高`）；③ 飞书 🟢 完成卡“需留意”只列任务告知项，流程摩擦仅以轻计数提示不挤占前 3 条名额；④ `prompts.ts`、`acceptance_sop.md`、`agent_collaboration.md` 同步分节定义，并补明文“第 2 轮非健全性误拒走 `NEED_HUMAN(REWORK_LIMIT)`”与“不要求验收线回改交接单前文”。 |
| 2026-11-25 | `60697b92` | `agy-design` | ① 正式验收改用 `--permission-mode bypassPermissions` + `Read,Glob,Grep,Bash,Edit,Write`，第 0 步核对放开完整 `Bash`（仅主工作区开工预检保持严格只读），删除 `prompts.ts` 与 `acceptance_sop.md` 中细粒度命令规避补丁话术；② 对齐 `prompts.ts`（实施回归命令、提案按裁定追加注记保原句、不重复报前序摩擦、清点清单写明检索口径）与 `acceptance_sop.md`（编排模式只读第 0 步与复核轮探针追加规则）；③ `compiler/tools/spec_corpus.ts` 增 `--only=<码或ID列表>` 加速撤回变异；④ `orchestrator.ts validate` 增交接单误写 `regress --full` 静检预警（`validateBatchWarnings`）。 |
| 2026-11-25 | `4b66f9a7` | `agy-design` | 文档从 `docs/plan/agent_orchestrator_design.md` 迁至 `docs/design/tools/agent_orchestrator_design.md`；将 V1.1 之后 16 轮演进（截至 `7be57727`）全面对齐回写正文，补全模块/CLI/状态机/白名单回写/通知矩阵，并建立本修改日志规范。 |
| 2026-11-25 | `7be57727` | `agy-design` | `blockFromReceipt` 在 Agent 同时返回 `NEED_HUMAN` 与 `rework_items` / `step0_notes` 时去重保留进 `pendingNotes`，避免决策退回后丢失核对清单（V1.1 单测 115/115）。 |
| 2026-11-24 | `b51630c7` | `agy-design` | 优化 SOP 减少不必要停单；`HumanGate.options[]` 支持选项级路由 `next_stage`；复核轮新增相对上轮增量摘要并在零源码/规范改动时复用上轮全绿主控事实（V1.1 114/114）。 |
| 2026-11-24 | `d0c176b6` | `agy-design` | 健全性红线分层（首轮根因清晰放权自主返工、范围外基线既有缺陷不阻塞本单）；补全拍板回写交接单与复核轮次闭环；消歧 fuzz 种子输出（V1.1 107/107）。 |
| 2026-11-23 | `e6088531` | `agy-design` | 修复 `CLAUDE_ALLOWED_TOOLS` 路径规则（改为单前导 `/` 的 `Edit(/docs/...)`）；`ACCEPTING` 透传只读 `merge-base` 基线副本（`--add-dir`）供验收线做基线对照（V1.1 104/104）。 |
| 2026-11-23 | `6bf0a9cf` | `agy-design` | worktree 建分支加 `--no-track` 并自动解绑误追踪上游防误推 `develop`；修正 `plan.md` 同步提交归属迁出态执行方；第 0 步核对专用 `CLAUDE_STEP0_REVIEW_TOOLS` 只读约束（V1.1 100/100）。 |
| 2026-11-23 | `fd2d4710` | `agy-design` | 无参数 `status` 缺失本地 `.orchestrator/state/` 时按 Git + `plan.md` 只读重建，强化跨机查看与状态恢复（V1.1 93/93）。 |
| 2026-11-23 | `5324670f` | `claude-acceptance` | 提案状态随单收尾：`syncBackAcceptance` 放行提案卷首状态行与提案总表对应行（改到正文整份拦截）；验收 SOP 增 §7 波次出口核对。 |
| 2026-11-23 | `4eedbc37` | `claude-acceptance` | 流程摩擦必报：`AgentReceipt` 增 `process_friction`，`callAgent` 统一收口进 `issues/`、`plan.md` 问题索引与附 3。 |
| 2026-11-23 | `84b8dfc1` | `claude-acceptance` | 验收线负责台账收尾：`syncBackAcceptance` 放行 `docs/ledger/*.md` 只追加回写（改写既有内容整份拦截）。 |
| 2026-11-23 | `baf7b1d0` | `agy-code` | `status` 自动核对并收口已合入基准的 `READY_TO_MERGE` 任务。 |
| 2026-11-23 | `7be13926` | `agy-code` | 新增软超时预警宽限期（默认 1800s，配 `timeout <id> --kill / --extend` 与 `timeout_warn` 卡片）及 `stageStartHead` 防续跑二次熔断。 |
| 2026-11-23 | `0697e9ba` | `agy-code` | 步骤触发人工决策、超时或无新提交时仍保留 Agent `stepLogs` 执行与消耗记录。 |
| 2026-11-23 | `503d7321` | `agy-code` | `plan.md` 引入显式三态执行状态（`待开工 / 实施中 / 已完成`）、两级开工预检（脚本 + 只读智能体检）与 `isImplCommit` 正向判定。 |
| 2026-11-23 | `36e1a33a` / `f530a110` | `agy-code` | 折叠 `plan.md` 产出中超 3 文件的探针子目录链接；修复批前起草交接单连带改规划文档被误判为 `MERGED`。 |
| 2026-11-22 | `c16094a9`（V1.1.1） | `agy-code` | 体验升级：Agent 接手通知（`handover`）、本地带时区时间、`status` 逐步骤进度、工作树内实时同步 `plan.md`。 |
| 2026-11-22 | `fb14cc4e` / `5d9e2baf` | `agy-code` | 台账迁至 `docs/ledger/` 目录并升级 `preflight` 多模块台账守卫；模型与推理强度支持合写格式（如 `gemini-4-neon-high`、`opus-high`）。 |
| 2026-11-22 | `73b77fbe` / `3b5bb832`（V1.1） | `agy-code` | V1.1 升级落地：默认后台运行与 `watch` 看门狗、无参 `status`、模型与 `effort` 透传、耗时与 Token/USD 去重遥测、两段式 `plan.md`（锚点中和/整行定位）、飞书卡片重构与深度嵌套泛型保护、`.jenny-cache` 过滤。 |
| 2026-11-22 | `b6c5458b` / `400cfba3` | `claude-code` / `agy-code` | 流程与编排工具迁至顶层 `tools/`（配 `tools/tsconfig.json`）；批前规划脚手架不计为已合入实施提交。 |
| 2026-11-21 | `4877007d`（v2 定稿） | `agy-design` | 吸收附录 A 评审意见修订至 v2（9 流转态、`PASS_WITH_NOTES`、8 项 `preflight`、主控算事实、`MERGE_GATE` 预演合并、权威来源规则），随后落地 V1（`T-20261121-preflight-hooks-tickets`、`T-20261121-orchestrator-v1`）。 |
| 2026-11-20 | `84c1bcf7` / `6bbe2bf1`（v1 初稿） | `agy-design` / `claude-acceptance` | 编排系统设计初稿 v1 与独立评审（附录 A）入库。 |
