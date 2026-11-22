# Jenny 半自动化异构 Agent 编排系统详细设计（v2）

> **状态**：**`v2` 已按[附录 A](#附录-a独立评审claude-acceptance2026-11-20)修订定稿**（对账表见[附录 B](#附录-bv2-修订对账表)）；**单 1（`preflight` + 钩子 + `tickets`）可直接开工**，单 2（编排器 V1）待单 1 与验收 SOP 就位后开工（以 `D209` 为首张试跑单）
> **目录迁移（2026-11-22，单 2b `T-20261122-workflow-tools-relocate`）**：`preflight.ts`、`tickets.ts`、`orchestrator.ts` 与 `orchestrator/` 子模块、两套单测已从 `compiler/tools/`、`compiler/tests/tools/` 迁到顶层 `tools/`、`tools/tests/`（它们是项目研发流程工具，不属于编译器；类型检查用 `tools/tsconfig.json`）。下文与附录 B 里出现的旧路径，以现行路径为准；附录 A 是历史评审原文，保持不改。
> **作者**：`agy-design`（原 `antigravity`，2026-11-20 / `v2` 修订 2026-11-21）
> **前置背景**：[`2026-11-20_compiler_stage_retrospective_and_risk_guide.md`](./2026-11-20_compiler_stage_retrospective_and_risk_guide.md) 坑 6 与 §7（尤其 §7.5 半自动化异构编排方案）
> **遵循的现行规则**：[`AGENTS.md`](../../AGENTS.md)（铁律 10 已于 `0079e2b5` 补入编排模式推送例外）、[`agent_collaboration.md`](../rules/agent_collaboration.md)（`2ecbcd44` 新 Agent 标识与 Lark Webhook）、[`implementation_sop.md`](../rules/implementation_sop.md)、[`git_commit.md`](../rules/git_commit.md)

---

## 1. 设计目标、不可突破红线与演进路线

### 1.1 要解决的核心问题

当前多 Agent 协作完全依赖用户手动转告与记忆调度，近期实测已反复暴露 5 类痛点：
1. **人工调度摩擦高**：写交接单 → 通知实施方 → 核对第 0 步 → 通知编码 → 通知验收 → 转达返工 → 复核 → 合入，每张单需用户手动中转 5～8 次；
2. **机械收尾易漏**：漏跑 `grammar-sync`（`D222-D224` 初审 36/39）、漏更新任务日志/交接汇总/台账、误触 `jenny.code-workspace`；
3. **重复开工与分支冲突**：同一单在两条分支被重复执行（`P31-2b`）、并行分支在台账和 `MEMORY.md` 上频繁冲突；
4. **预测外变化未及时停下**：`impact_scan` 出现第 0 步预测之外的变化时，靠文字约定难以硬拦截；
5. **同机算力瓶颈**：当前开发机为 2 核（`nproc = 2`），同时跑多个 `regress` / `fuzz` 会互相抢核拖慢整体吞吐。

### 1.2 核心设计原则（不可突破的红线）

1. **异构双线严格独立**：实施线（`agy -p`，`agy-code`，原 `antigravity-noen`）与独立验收线（`claude -p`，`claude-acceptance`）使用不同厂商模型与不同工作副本，**绝不允许实施方自验**（`AGENTS.md` 铁律 6）。
2. **确定性主控 + 受控 LLM 执行**：状态机、分支锁、worktree 管理、回归门禁、2 轮返工熔断以及事实类指标（`patch_census`、`impact_scan` 预测对比、fuzz 种子分配与运行、`run_probes`）均由确定性 TypeScript 脚本计算并交给验收线，验收线专注判断与对抗探针。
3. **不改现行门禁分档**：严格遵守 2026-11-20 裁定的回归分档（`9c5fb711`）——实施 `preflight` 跑全量 `regress` + `--catalog`（~113s），验收跑 `regress --full`（+11s），合入 `develop` 前唯一一次在预演合并副本上跑 `regress --full --with-cli`（~243s）。
4. **人类决策权与 `develop` 主干权不可越界**：凡涉及语言规范裁定、范围变更、预测外影响、连续 2 轮验收失败、任何健全性缺陷（`soundness > 0`），**强制暂停并通知用户**；**编排器仅允许按 `AGENTS.md` 铁律 10 例外（`0079e2b5`）自动推送本单 `orch/<TaskID>` 工作分支到 GitHub（`origin`）用于审阅与跨机同步，`develop` / `master` 分支的合并与推送永远由用户本人执行**。
5. **协作规范优先、不做过度硬锁**：主工作区 `/home/ubuntu/workspace/jenny` 及其未提交文件（如 `jenny.code-workspace`）绝不触碰；权限边界与推送纪律按附录 A.2 / A.5 写入协作规范约束（不另加分支保护、`pre-push` 钩子或独立 clone 一类的重型硬锁），工具层仅做防误操作与查漏。

### 1.3 三期演进路线（平滑演进，不做大跃进）

| 阶段 | 范围 | 核心交付 |
| :---: | :--- | :--- |
| **V1（当前目标）** | **单机串行半自动 + 单向 Lark 通知** | ① 地基：`preflight.ts` + 仓库内 git 钩子 + `tickets.ts`；<br>② 编排器：`orchestrator.ts`（读批次文件 → `LocalRunner` 独立 worktree 串行调度 `agy -p` / `claude -p` → 自动推送 `orch/<TaskID>` 工作分支到 GitHub → 详细 Lark 决策卡片 / 极简完成摘要卡片 → 用户合入推送 `develop` 或终端 `decide` 续跑）。 |
| **V2（交互升级）** | **Lark 自建应用长连接双向决策** | 新增 `LarkWsAdapter`（`im.message.receive_v1` + `open_id` 白名单，无需公网 IP），手机/桌面 Lark 直接回复 `A` 或点按钮调用同一 `applyDecision()` 自动续跑，编排核心零改动。 |
| **V3（多机扩展）** | **单主控 + 多机分布式 Worker** | 新增 `SshRunner`（经 SSH 调度远端主机，**直接通过 GitHub 上的 `orch/<TaskID>` 工作分支同步代码**，零额外中转裸仓），将重 `regress`/`fuzz`/C99 编译卸到多核主机；`develop` 合并与推送仍永远由用户执行。 |

---

## 2. 系统总体架构与目录规划

### 2.1 总体架构图

```mermaid
flowchart TB
    User["👤 用户<br/>1) 批前规划 batch.json<br/>2) 收 Lark 卡片 + GitHub 看 diff<br/>3) 终端 decide / 人工合并推送 develop"]

    subgraph Control["主控进程：tools/orchestrator/（确定性 TS 状态机，零 LLM Token）"]
        CLI["cli.ts<br/>validate / run / status / decide / retry / abort"]
        SM["state_machine.ts<br/>9 态转移（含 PASS_WITH_NOTES）+ 幂等恢复 + 熔断"]
        STORE["store.ts<br/>.orchestrator/state/&lt;batch&gt;.json（可重建缓存）"]
        GATE["gates.ts<br/>preflight + patch_census + impact_scan + fuzz 种子 + 预演合并 --with-cli"]
        NOTIF["notifier.ts<br/>Lark Webhook（V1） / WS 长连接（V2）"]
        RUNNER["runner.ts（WorkerRunner 接口）<br/>LocalRunner（V1） / SshRunner（V3）"]
    end

    subgraph Agents["异构子 Agent（受控非交互 CLI）"]
        AGY["agy -p（agy-code）<br/>独立 worktree：第 0 步 / 编码 / 返工"]
        CLAUDE["claude -p（claude-acceptance）<br/>导出副本：核对第 0 步 / 独立验收与留出探针"]
    end

    LARK["📨 Lark 群机器人<br/>🟠🔴 详细决策/熔断卡<br/>🟢 极简完成摘要卡"]

    User <--> CLI
    CLI --> SM
    SM <--> STORE
    SM --> GATE
    SM --> NOTIF --> LARK --> User
    SM --> RUNNER
    RUNNER --> AGY
    RUNNER --> CLAUDE
```

### 2.2 仓库文件与运行态目录规划

**入库文件（Git 追踪）**：

| 路径 | 职责 |
| :--- | :--- |
| `tools/preflight.ts` | 第一层地基：提交前与验收前统一查漏脚本 |
| `tools/tickets.ts` | 扫描 `docs/handoff/`、分支与提交，打印任务状态总表 |
| `tools/githooks/pre-commit`、`commit-msg` | 仓库内 git 钩子（通过 `git config core.hooksPath tools/githooks` 启用） |
| `tools/orchestrator.ts` | 编排器 CLI 薄入口 |
| `tools/orchestrator/types.ts` | `BatchSpec`、`TaskRunState`、`AgentReceipt`、`WorkerRunner` 等核心类型 |
| `tools/orchestrator/state_machine.ts` | 10 态转移驱动、重试与熔断逻辑 |
| `tools/orchestrator/runner_local.ts` | V1 本机 worktree + 子进程执行器（含 `agy` / `claude` 命令构造与超时控制） |
| `tools/orchestrator/prompts.ts` | 各阶段提示词模板与结构化回执 Schema 注入 |
| `tools/orchestrator/plan_sync.ts` | **批次计划清单同步器**：将任务分配、步骤勾选、问题台账索引、决策清单索引与流水索引自动回写 `plan.md`，并维护外挂详情文档 |
| `tools/orchestrator/notifier_lark.ts` | Lark Webhook 卡片渲染与发送（直接从 `decisions/` 渲染详细决策卡；极简完成卡） |
| `docs/orchestrator/batches/<batch-id>/` | **批次目录（随 Git 追踪，唯一主视图 + 外挂详情）**：`plan.md`、`batch.json`、`issues/`、`decisions/`、`runs/`（结构见 §2.3） |

### 2.3 批次计划清单与外挂详情文档体系（反碎片化核心设计）

为解决多轮对话与多文件导致的“信息碎片化、看不清全貌”问题，每个批次在 `docs/orchestrator/batches/B-<YYYYMMDD>-<短名>/` 下落地一整份**计划清单（`plan.md`）**与三类外挂详情目录：

```text
docs/orchestrator/batches/B-20261120-s23-preclear/
├── plan.md                   # ⭐【唯一主视图】批次计划清单（目标、步骤、勾选清单、问题/决策/流水索引）
├── batch.json                # 机器执行配置（任务 DAG、CLI 与超时参数；与 plan.md 同步生成、强校验一致）
├── issues/                   # 每张单的问题台账详情文档（复现、根因、探针、修法）
│   └── T-20261120-d209.md
├── decisions/                # 每张单的决策单详情文档（背景、实测证据、方案对比、用户拍板结论）
│   └── T-20261120-d209_Q1.md
└── runs/                     # 每张单的实施流水文档（派发、第 0 步、提交、门禁实测、返工与验收轨迹）
    └── T-20261120-d209.md
```

**`plan.md` 固定包含 6 个板块，并在任务分配与实施全程同步更新**：
1. **§1 批次目标与范围**：先在对话中与用户对齐本批总体目标、纳入项、明确排除项与前置裁定；
2. **§2 实施步骤与任务总表**：按依赖序排列全部任务（任务 ID、目标、依赖、分配的执行方/验收方、当前状态、工作分支 `orch/<TaskID>`、对应交接单与流水链接）；
3. **§3 逐任务步骤检查清单（Checklist）**：每张单固定步骤清单（交接单就位 → 第 0 步 → 第 0 步核对 → 编码自检 → `preflight`+推分支 → 独立验收 → `--with-cli` → 用户合入 `develop`），每完成一步由 `plan_sync.ts` 自动勾选 `[x]` 并附提交号与实测摘要；
4. **§4 问题台账索引**：表格（编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | **详情链接 `issues/<TaskID>.md#...`** | 全局 R15 台账编号 `Dxxx`）；
5. **§5 决策清单索引**：表格（编号 | 所属任务 | 决策主题 | 状态 `待拍板/已拍板` | 结论摘要 | **详情链接 `decisions/<TaskID>_Qk.md`**）；
6. **§6 任务流水索引**：按时间/任务索引每次状态推进、提交、门禁与返工记录，链接到 `runs/<TaskID>.md` 及 `docs/log/tasks/<TaskID>.md`、`docs/tests/*_acceptance.md`。

**全程同步与“允许冗余 + 权威来源”规则（按用户 2026-11-20 裁定与附录 A.2 第 4 条）**：
- **`plan.md` 是给用户直接读懂的主视图，允许与仓库全局文档存在冗余**（放入可读摘要，不只放裸链接），但每类事实必须明确唯一权威来源并在副本标明“以某处为准”：

| 事实 | 权威来源 | 出现副本的地方 |
| :--- | :--- | :--- |
| 缺陷与临时措施的状态 | R15 台账（`docs/tests/2026-11-06_r15_deferred_issues.md`） | `plan.md` §4、`issues/` |
| 用户裁定、任务范围 | 交接单 / 提案附录 | `plan.md` §5、`decisions/` |
| 实施过程与实测数字 | 任务日志（`docs/log/tasks/`）、验收报告（`docs/tests/`） | `plan.md` §6、`runs/` |
| 提交、分支、是否已合入 | git | `plan.md` §2 / §3、`state.json` |

- **同步机制（工具重写副本，不靠人分头维护）**：
  - 批前由规划 Agent 与用户对齐目标后一次性生成 `plan.md` + `batch.json` 并跑 `orchestrator.ts validate <batch-id>`；
  - 每次状态变化时，先更新权威来源与外挂详情文档，再由 `plan_sync.ts` 从权威来源重写 `plan.md` 锚点区块（`<!-- ORCH:BEGIN ... -->` / `<!-- ORCH:END ... -->`），随 `orch/<TaskID>` 提交推送；
  - `tickets.ts` / `preflight` 比对 `plan.md` 与权威来源的一致性时**只提示、不拦截**，发现偏差以权威来源为准修正；
  - `.orchestrator/state/<batch-id>.json` **仅作运行期缓存**，丢失后可由 git 分支/提交与交接单完整重建。

**本地纯底层运行态（加入 `.gitignore`，严禁入库）**：

```text
.orchestrator/
  state/<batch-id>.json         # 实时状态机快照、CLI sessionId、重试计数
  locks/<task-id>.lock          # 任务排他锁（含 PID、时间、分支名，防重复开工）
  logs/<batch-id>/<task-id>/    # 每次 CLI 调用的原始 stdout/stderr 与回执 JSON
```

> **零新增第三方依赖**：`batch.json` 与状态文件均采用标准 **JSON**（Node `v26` 原生解析，不引入 `js-yaml` 等额外依赖），Lark Webhook 直接使用 Node 原生 `fetch` + `crypto`（HMAC-SHA256 签名），保持 `compiler/package.json` 零膨胀。

---

## 3. 第一层地基设计（`preflight.ts` + Git 钩子 + `tickets.ts`）

第一层既服务于人工派单，也是编排器 `PREFLIGHT` 状态的底层引擎。

### 3.1 `tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>]`

执行以下 **8 项确定性检查**（前 7 项任一不通过返回非 0 退出码；若检测到 `plan.md` 与权威来源不一致则仅打印提示、不拦截）：

| # | 检查项 | 实现逻辑 | 拦截的历史疏漏 |
| :-: | :--- | :--- | :--- |
| 1 | **四大真值源零漂移** | 依次跑 `grammar-check`、`diag-check`、`attr-check`、`builtin-check`（合计约 2～3 秒） | `D222-D224` 初审漏跑 `grammar-sync` |
| 2 | **三件套闭环核对** | 检查相对 `--base` 的改动中是否包含：① `docs/log/tasks/<TaskID>.md`；② `docs/handoff/<TaskID>.md` 文末非空 `## 完成情况汇总`；③ 若交接单引用了 `D\d+`，核对台账文件已更新或日志注明无需更新 | `D222-D224` 初审三样全漏 |
| 3 | **工作区洁净与防越界** | 检查 `git status` / `git diff --name-only`：拦截 `jenny.code-workspace`、只读归档目录 `docs/design/archive/`、`library/archive/`、`.orchestrator/` 与疑似密钥模式（App Secret、签名密钥等；Webhook 地址按用户 2026-11-20 决定登记在协作规范 Agent 表、由 IP 白名单保护，不拦） | 误提无关文件、误改归档、泄露密钥 |
| 4 | **`TEMP(` 临时措施登记核对** | 扫描本次 diff 新增的 `TEMP(T\d+)` / `TEMP(D\d+)` 注释，校验编号已在 R15 台账「临时措施」表登记（防 `D72` 类无 `T` 号逾期补丁） | `D72` 临时措施无号逾期 |
| 5 | **提交标记格式校验** | 检查 `--base..HEAD` 的非 `human` 提交均带 `[<已登记Agent>]` 前缀及 `Agent:`、`Task: <TaskID>` 尾标（名单动态读取自 `docs/rules/agent_collaboration.md`） | 漏标记、自造非登记 Agent 名 |
| 6 | **`impact_scan` 预测比对**（提供 `--predict` 时） | 跑 `impact_scan` 并与第 0 步预测清单 JSON 比对；若出现预测清单之外的 `new_reject` / `new_accept` / `other_change`（尤其是 `library/` 或既有语料），返回**特定退出码 `2`**（编排器据此直接触发人类决策门而非普通重试） | `P31-2` / `D222-D224` 预测外变化未停 |
| 7 | **R15 台账状态列只许追加** | 检查对 `docs/tests/2026-11-06_r15_deferred_issues.md` 既有 `Dxxx` 行的改动：状态列只能追加（保留原有文本），禁止删除或覆盖既有状态历史 | `P32-1` 覆盖 `D220`/`D221`/`D225` 历史 |
| 8 | **`patch_census` 自动执行** | 由脚本用 `git archive --base` 与当前提交的双目录路径正确调用 `patch_census`，打印 7 列实测基线对比（防手传提交区间输出全 0） | `P32-1` 误传提交区间日志记全 0 |

**`impact_scan` 预测清单约定格式**（放在任务日志 `docs/log/tasks/<TaskID>.md` 中的 ` ```json impact-predict ` 代码块，零额外文件）：
```json
{
  "expected_new_reject": ["docs/tests/.../c03_ctrl_assoc_bound_inline.jn"],
  "expected_new_accept": [],
  "expected_other_change": ["docs/tests/.../c07_ctrl_raw_trait_in_val.jn"]
}
```

### 3.2 仓库内 Git 钩子（`tools/githooks/`）

通过一条一次性命令启用：`git config core.hooksPath tools/githooks`。
- **`pre-commit`**（耗时 < 3 秒）：
  1. 拦截暂存区中的 `jenny.code-workspace`、`.orchestrator/`、密钥字符串及 `docs/design/archive/`（Webhook 地址不在拦截之列，见 §5.1）；
  2. 若暂存区触及 `docs/design/specs/`、`library/builtin/`、`compiler/src/` 或 `compiler/tests/spec_corpus/`，自动跑四项 `*-check`，漂移即拒提交。
- **`commit-msg`**：
  - 校验主题前缀 `[<已登记Agent>]`（名单读取自 `docs/rules/agent_collaboration.md`）与 `Agent:` / `Task:` 尾标；允许用 `JENNY_HUMAN_COMMIT=1` 跳过（对应规则：`human` 提交不作要求）。

### 3.3 `tools/tickets.ts status`

- 扫描 `docs/handoff/T-*.md`、本地分支与 `.orchestrator/locks/`，输出一张清晰总表：`TaskID | 执行方 | 分支 | 当前状态 | 下一步该谁`。
- 若仓库内存在 `docs/orchestrator/batches/*/plan.md`，同时比对 `plan.md` 与权威来源（台账 / 交接单 / git）的状态一致性，发现不一致时**只打印提示、不拦截**，以权威来源为准修正。
- **交接单头机器可读增强**（向下兼容现有 105 份交接单，**无需回填旧单**）：新交接单统一保留固定字段 `- **来自 / 交给：**`、`- **分支和起点：**`、`- **工作位置：**`，以文末 `## 完成情况汇总` 与 `## 验收结论` 的状态行作为状态推导真值源。

---

## 4. 核心编排器详细设计（`tools/orchestrator/`）

### 4.1 批次清单 Schema（`docs/orchestrator/batches/<batch-id>/batch.json`）

```ts
export interface BatchSpec {
  batch_id: string;                  // 例: "B-20261120-s23-preclear"
  base_branch: string;               // 默认 "origin/develop"
  mode: "serial";                    // V1 固定 serial（适配 2 核 + 防台账冲突）
  auto_push_work_branch: true;       // 仅允许推送 orch/<TaskID> 工作分支到 origin（GitHub）
  auto_merge_develop: false;         // 类型层锁死 false：develop 合并与推送永远由用户执行
  auto_push_develop: false;          // 类型层锁死 false：严禁自动推送 develop / master
  defaults: {
    impl_cli: "agy";                 // 默认实施 CLI
    impl_agent_id: string;           // 取自协作规范 Agent 表的实施线标识，默认 "agy-code"
    impl_model?: string;             // 可选透传给 agy --model
    accept_cli: "claude";            // 默认验收 CLI
    accept_agent_id: "claude-acceptance";
    max_preflight_retries: number;   // 默认 2
    max_auto_rework: number;         // 默认 1（第 2 轮不通过强制熔断）
    impl_timeout_sec: number;        // 默认 1800（30 分钟）
    accept_timeout_sec: number;      // 默认 1500（25 分钟）
  };
  tasks: TaskSpec[];
}

export interface TaskSpec {
  id: string;                        // 例: "T-20261120-d209"
  title: string;
  handoff_path: string;              // V1 必填：须先由验收线起草并经用户确认交接单再启动（守铁律 8）
  step0_required: boolean;           // 改表键/触点多的大单设为 true，简单单设为 false
  depends_on: string[];              // 前置任务 ID 列表
  probes_script?: string;            // 可选：如提案探针 run_probes.mjs（由主控在导出副本跑）
  worker?: string;                   // V1 省略（默认 "local"）；V3 填主机名
  override?: Partial<BatchSpec["defaults"]>; // 支持按单调整 impl_timeout_sec（大单可设 3600+）
}
```

### 4.2 9 态状态机与转移矩阵

每个任务在 `.orchestrator/state/<batch-id>.json`（可重建缓存）中持有独立状态记录（V1 要求交接单已就位，不设自动 `HANDOFF` 态）：

| 状态 | 执行者 | 正常出口 | 异常 / 卡点出口 |
| :--- | :--- | :--- | :--- |
| `PENDING` | 主控 | `git fetch origin develop` 确认全部 `depends_on` 已进入 `origin/develop` 且 `handoff_path` 已存在 → `PREPARE` | 交接单缺失 → `BLOCKED_HUMAN` |
| `PREPARE` | 主控 | 从最新 `origin/develop` 建分支 `orch/<TaskID>` + 独立 worktree + 写排他锁 → 按 `step0_required` 进 `STEP0_IMPL` 或 `IMPLEMENTING` | 检测到同任务已有其他分支/锁 → `BLOCKED_HUMAN`（防重复开工） |
| `STEP0_IMPL` | `agy -p` | 扫描触点 + 写设计卡与 `impact-predict` 清单，提交并推送 `orch/<TaskID>` → `STEP0_REVIEW` | 超时（保留 worktree 与会话发红卡）/ 回执非法 → `BLOCKED_HUMAN` |
| `STEP0_REVIEW` | `claude -p` | `verdict = "PASS"` → `IMPLEMENTING`；**`verdict = "PASS_WITH_NOTES"`** → 将 `step0_notes` 追加到交接单并直接进 `IMPLEMENTING`（不再折返重写） | `MINOR_FIX`（≤1次）→ 回 `STEP0_IMPL`；`NEED_HUMAN` 或第 2 次未过 → `BLOCKED_HUMAN` |
| `IMPLEMENTING` | `agy -p` | 编码 + 用例 + 日志 + 汇总 + 台账并提交（若已有 `implSessionId` 则 `--conversation` 续接）→ `PREFLIGHT` | 实施方主动上报 `NEED_HUMAN` 或超时（保留现场与会话）→ `BLOCKED_HUMAN` |
| `PREFLIGHT` | 主控脚本 | 跑 `preflight.ts`（含台账只追加、`patch_census`、`impact_scan` 预测对比）+ 全量 `regress` + `--catalog` 全绿 → **自动 `git push origin orch/<TaskID>`** → `ACCEPTING` | 退出码 `2`（`impact_scan` 超预测）→ 推送 `orch/<TaskID>` 并进 `BLOCKED_HUMAN`；其他机械失败且重试 `< 2` → 带错误日志回 `IMPLEMENTING`，否则 `BLOCKED_HUMAN` |
| `ACCEPTING` | 主控 + `claude -p` | 1. **主控先算事实**：`git fetch origin orch/<TaskID>` 导出只读副本（设 `GIT_DIR`），主控确定性跑 `regress --full`、`patch_census`、`impact_scan`、分配新 fuzz 种子并跑 fuzz、以及 `probes_script`（若有）；<br>2. **验收线专注判断**：把全部实测事实交给 `claude -p`，按验收 SOP 写五维留出探针、撤回变异、出验收报告并提交推送 `orch/<TaskID>`；`verdict = "PASS"` → `MERGE_GATE` | `soundness > 0` / 规范冲突 / `reworkCount >= 1` → **红色熔断** `BLOCKED_HUMAN`；首轮纯机械/漏测小返工 → `reworkCount++`，带返工清单回 `IMPLEMENTING` |
| `MERGE_GATE` | 主控脚本 | 在 **`orch/<TaskID>` 与最新 `origin/develop` 预演合并后的临时副本**上跑唯一一次 `regress --full --with-cli` 全绿 → 推送终态 `orch/<TaskID>` 到 GitHub → 进入 `READY_TO_MERGE`（发 🟢 极简完成摘要卡） | 预演合并冲突或门禁失败 → 红色熔断 `BLOCKED_HUMAN` |
| `READY_TO_MERGE` | 等待用户 | 用户在 GitHub 或本地将 `orch/<TaskID>` 合入并推送 `develop` → 下次 `orchestrator.ts run` 经 `git fetch origin develop` 自动检测到该分支已合入 → 清理本地 worktree、锁与远端临时分支（可选）→ `MERGED`，自动拉起下一单 | 若用户决定修改或放弃，可执行 `decide` / `abort` |

**全程同步与断点恢复**：
- **每次状态迁移必同步 `plan.md`**：任何状态跳转、新发现问题、新决策单生成或用户 `decide` 拍板后，主控自动先写外挂详情文档（`issues/`、`decisions/`、`runs/`），再调用 `plan_sync.ts` 刷新 `plan.md` 中的步骤检查清单与三张索引表，随工作分支提交推送；
- **原子状态落盘**：`.orchestrator/state/<batch-id>.json` 采用写 `.tmp` 后 `fs.renameSync` 原子更新；主控中断重启后重跑 `orchestrator.ts run <batch-id>`，自动跳过已完成阶段，对中断态优先用 `sessionId` 续跑或从最近干净提交重跑。

### 4.3 异构 CLI 适配层与结构化回执契约

基于 2026-11-20 本机实测的 CLI 参数：

1. **实施线调用（`agy`）**：
   ```bash
   agy -p "<assembled_prompt>" \
     --mode auto \
     --output-format json \
     --json-schema .orchestrator/schemas/agent_receipt.schema.json \
     [--model <impl_model>] \
     [--conversation <implSessionId>]
   ```
   工作目录设为本单独立 worktree（`/home/ubuntu/workspace/.worktrees/jenny/orch-<TaskID>`）。

2. **独立验收线调用（`claude`）**：
   ```bash
   claude -p "<assembled_prompt>" \
     --output-format json \
     --json-schema .orchestrator/schemas/agent_receipt.schema.json \
     --allowedTools "Read,Glob,Grep,Bash(node *),Bash(git *),Write(docs/tests/*),Edit(docs/handoff/*),Edit(docs/tests/*)" \
     [--resume <acceptSessionId>]
   ```
   - **规范约束 + 工具层防误操作**（按附录 A.2 第 3 条）：验收线只读编译器、只在导出副本复测、只回写 `docs/tests/` 与交接单验收结论的边界由协作规范（附录 A.5）约束；`--allowedTools` 仅用于减少误操作，不宣称为安全硬边界。

3. **统一结构化回执契约（`AgentReceipt`）**：
   ```ts
   export interface AgentReceipt {
     verdict: "PASS" | "PASS_WITH_NOTES" | "MINOR_FIX" | "REWORK" | "NEED_HUMAN";
     commit: string | null;            // 本轮提交的短哈希
     summary: string;                  // 一句话总结本轮产出
     step0_notes?: string[];           // verdict === "PASS_WITH_NOTES" 时追加到交接单的补充要求
     metrics?: {
       regress?: string;               // 例: "40/40"
       fuzz_seed?: number;
       soundness_defects?: number;     // > 0 直接触发红卡熔断
       impact_scan_unexpected?: number;
     };
     unexpected_notes: string[];       // 空数组即“无预期外情况”；非空时进入完成摘要卡
     rework_items?: string[];          // 验收退回时的明确返工条目
     human_gate?: {                    // verdict === "NEED_HUMAN" 时必填
       gate_type:
         | "SPEC_RULING"
         | "SCOPE_CHANGE"
         | "UNEXPECTED_IMPACT"
         | "REWORK_LIMIT"
         | "SOUNDNESS_REDLINE"
         | "MERGE_APPROVAL"
         | "RUNTIME_ERROR";
       background: string;             // 完整背景（文件/符号/规范条款/报错码）
       evidence: string;               // 实测数据与影响面
       options: Array<{
         key: string;                  // "A" | "B" | "C"
         label: string;                // 例: "A（推荐）：..."
         pros_cons: string;            // 改动范围、利弊与后续影响
       }>;
     };
   }
   ```
   - 编排器**绝不盲信回执里的数字**：`PREFLIGHT` 和 `MERGE_GATE` 由编排器自己直接运行脚本核验退出码；若 CLI 输出无法解析为合法 `AgentReceipt`，直接转 `BLOCKED_HUMAN`（`RUNTIME_ERROR`）。

### 4.4 `WorkerRunner` 抽象接口（为 V3 多机分布式零重写预留）

```ts
export interface WorkerRunner {
  readonly name: string;                                  // "local" | "host-a"
  prepareWorkspace(taskId: string, baseRef: string): Promise<{ worktreePath: string; branch: string }>;
  runCommand(cwd: string, cmd: string, timeoutSec: number): Promise<{ code: number; stdout: string; stderr: string }>;
  runAgent(opts: {
    cli: "agy" | "claude";
    cwd: string;
    prompt: string;
    schemaPath: string;
    sessionId?: string;
    model?: string;
    allowedTools?: string;
    timeoutSec: number;
  }): Promise<{ code: number; sessionId?: string; receipt?: AgentReceipt; rawLogPath: string }>;
  exportArchive(cwd: string, commit: string): Promise<string>;  // 导出只读验收副本路径
  pushWorkBranch(cwd: string, branch: string): Promise<void>;   // 校验白名单 /^orch\/T-/ 后 push 到 origin（GitHub）
  cleanupWorkspace(worktreePath: string, branch: string): Promise<void>;
}
```
- **V1**：仅实现 `LocalRunner`（在 `/home/ubuntu/workspace/.worktrees/jenny/` 下操作，并通过 `pushWorkBranch` 将 `orch/<TaskID>` 推至 GitHub 供审阅）；
- **V3 扩展多机时**：新增 `SshRunner`（经 SSH 在远端 Linux/WSL 主机执行命令），**直接通过 GitHub 上的 `orch/<TaskID>` 分支在实施机、验收机与主控机之间同步代码**（无需另搭中转裸仓），主控状态机与 Lark 模块**一行不改**。`develop` 的合并与推送仍永远由用户本人完成。

---

## 5. Lark 通知与人机交互设计

### 5.1 凭证与安全

- **Webhook 地址（2026-11-20 改，用户定）：** 不再用环境变量 `JENNY_LARK_WEBHOOK`，改从[协作规范](../rules/agent_collaboration.md) Agent 表的 `lark-webhook` 列读取，按发出通知的角色选地址；安全由 Lark 侧 IP 白名单保证，不另设签名。
- `JENNY_LARK_SECRET`（可选，目前不用；若在 Lark 后台开启签名校验，则自动计算 `HMAC-SHA256(timestamp + "\n" + secret)` 附加 `timestamp` 与 `sign` 字段）。
- 日志脱敏：所有写入 `.orchestrator/logs/` 与终端的日志自动屏蔽 Webhook Token。

### 5.2 两类卡片模板（严格按用户 2026-11-20 要求定稿）

#### 模板 A：🟠 决策卡片 / 🔴 熔断卡片（详细版，足以直接做判断）

当任务进入 `BLOCKED_HUMAN` 时，主控先将完整决策单写入 `docs/orchestrator/batches/<batch-id>/decisions/<TaskID>_Q<k>.md` 并同步更新 `plan.md` §5 决策清单索引（随后推送至 `orch/<TaskID>`），再直接由该决策文档渲染 Lark 详细卡片（橙色 = 决策门；红色 = 熔断/健全性/异常）：

- **卡片标题**：`【需决策 / 🟠】<TaskID> · <卡点类型>`（熔断用 `【熔断暂停 / 🔴】`）
- **卡片正文（5 段完整信息）**：
  1. **任务定位**：批次 ID、任务标题、当前状态（如 `STEP0_REVIEW` / `PREFLIGHT` / `ACCEPTING`）、分支与最新提交号；
  2. **完整背景与具体现象**：精确列出涉及的规范条款、文件名/符号、探针名与实际报错码/行为，说明为什么停下；
  3. **实测证据与影响面**：列出实测命令与数字、`impact_scan` 预测外变化明细、或前两轮返工的对比记录；
  4. **备选方案详细对比**：逐项列出 `A（推荐）` / `B` / `C（暂停）` 的改动范围、优点、代价与对后续切片的影响；
  5. **操作指令与全文路径**：给出 `docs/orchestrator/batches/<batch-id>/decisions/<TaskID>_Q<k>.md`（及对应 `plan.md` 索引条目），以及可直接复制执行的终端命令：
     ```bash
     node tools/orchestrator.ts decide <TaskID> --choice A --note "简短说明"
     ```
- **隐私与外发边界**：Lark 是外部服务，卡片只放文字摘要、论据对比、实测数字与仓库内路径，**不贴源码片段或 diff**。
- 若说明文字超长（超过 Lark 卡片单块舒适阅读长度，如 > 2,500 字），卡片保留全部核心论据与方案对比，超长明细保留在决策详情文档中并在卡片注明行号定位。

#### 模板 B：🟢 任务完成摘要卡片（极简版，只报有无预期外情况）

当任务通过独立验收与 `MERGE_GATE`、且终态 `orch/<TaskID>` 已推送至 GitHub（进入 `READY_TO_MERGE`）时推送：

- **卡片标题**：`【验收通过 / 🟢】<TaskID> · <一句话标题>`
- **卡片正文（4 行以内）**：
  - **结论**：已通过独立验收与预演合并门禁（`regress --full --with-cli` 40/40，新种子 fuzz 0/0），工作分支 `orch/<TaskID>` 已推送至 GitHub。
  - **预期外情况**：**无预期外情况**。（若有，仅列 1～3 条具体事实，例如：`1) 经历 1 轮自动小返工（补模块限定探针）并已复核通过；2) 验收顺带新登记台账 D229。`）
  - **下一步**：请你在 GitHub 或本地审阅并将 `orch/<TaskID>` 合并推送到 `develop`；合入后执行 `orchestrator.ts run <batch-id>`（自动识别 `origin/develop` 已包含本单并推进下一单）。

### 5.3 终端控制命令集（V1）

```bash
# 静态校验批次目录（plan.md 与 batch.json 任务一致、无环依赖、ID 不重号）
node tools/orchestrator.ts validate <batch-id>

# 启动或断点续跑整个批次（自动 fetch origin/develop，识别已合入任务、更新 plan.md 并推进下一单）
node tools/orchestrator.ts run <batch-id>

# 查看批次中每张单的状态、耗时、返工次数与当前卡点
node tools/orchestrator.ts status <batch-id>

# 对处于 BLOCKED_HUMAN 的任务下达决策（回写决策详情文档与 plan.md §5 索引，并自动续跑；加 --no-run 则只记录不续跑）
node tools/orchestrator.ts decide <task-id> --choice A --note "按推荐执行"

# 从最近干净状态重试失败步骤 / 人工终止当前任务
node tools/orchestrator.ts retry <task-id>
node tools/orchestrator.ts abort <task-id> --reason "..."
```

### 5.4 V2 演进接口（Lark 自建应用长连接双向回复）

`decide` 的内部逻辑抽成纯函数 `applyDecision(taskId, { choice, note, actor })`。

V2 升级时，只需新增 `notifier_lark_ws.ts`（使用 `@larksuiteoapi/node-sdk` 的 `WSClient` 订阅 `im.message.receive_v1`），校验 `sender.sender_id.open_id === process.env.JENNY_LARK_OWNER_OPEN_ID`，解析用户在群/私聊回复的 `A` / `B 原因`，直接调用 `applyDecision()` 并回发确认消息。**编排器状态机与卡片核心代码零改动。**

---

## 6. 安全、容错与验收测试方案

### 6.1 防误操作安全清单

1. **排他锁防重复开工**：进入 `PREPARE` 前在 `.orchestrator/locks/<TaskID>.lock` 建锁并检查 `git branch -a --list "*<TaskID>*"`，命中则立刻报红停下。
2. **分支与推送边界（规范约束 + 工具校验）**：
   - `pushWorkBranch` 校验目标分支名匹配 `/^orch\/T-\d{8}-[a-z0-9-]+$/`，不推送、不合并 `develop` / `master` / `release/*`，不使用 `--force`；
   - 推送前跑 `preflight` 核对无无关文件与密钥泄漏（不另设重型 `pre-push` 硬锁，遵循附录 A.1 / A.5）。
3. **验收权限边界（规范约束 + 防误操作）**：验收线在 `git archive` 导出副本复测、只回写 `docs/tests/` 与交接单结论（附录 A.5）；`claude -p` 附 `--allowedTools` 仅作防误操作。
4. **超时按单可配且保留现场**：`TaskSpec.override.impl_timeout_sec` 可按任务体量放宽（大单如 `P32-1` 可设 3600+ 秒）；超时后停下发红卡、**保留 worktree、日志与 `sessionId`**，不杀现场重来，便于人工接管或 `retry` 续跑；`preflight` 重试上限 2 次、验收自动返工上限 1 次。
5. **异常不丢现场**：任务因熔断暂停时**保留 worktree 与日志**，方便用户随时 `cd` 进去排错；只有 `MERGED` 或显式 `abort --cleanup` 时才清理 worktree。

### 6.2 验收与试跑计划

1. **单 1（地基）验收**：
   - 在临时导出副本上逐项造错（改坏 `next/00` 不跑 `grammar-sync`、漏日志、改 `jenny.code-workspace`、写未登记 `TEMP(T99)`、缺 `Agent:` 尾标、`impact_scan` 预测外差异、**覆盖 R15 台账既有状态历史**、验证 `patch_census` 自动双目录实跑），验证 `preflight.ts` 与 git 钩子 **8/8 全部精确拦截**，并验证 `tickets.ts` 对 `plan.md` 偏差只提示不拦截。
2. **单 2（编排器 V1）验收**：
   - **Mock 单元测试**：用模拟 `MockRunner` 跑通全部 9 个状态转移（含 `PASS_WITH_NOTES` 直进 `IMPLEMENTING`）、断点重启恢复、超时保留现场、首轮自动返工、2 轮返工红卡熔断、`soundness > 0` 零容忍熔断、回执解析失败熔断、预演合并 `MERGE_GATE`，以及两类 Lark 卡片 payload 快照断言（验证不含源码/diff）；
   - **真实端到端试跑**：以台账 **`D209`** 作为首张真实试跑单，用真实 `agy -p` + `claude -p` + 真实 Lark Webhook 全链路跑通一轮，核对两类卡片可读性、`plan.md` 自动同步与断点续跑稳定性后，再投入正式 `S2.3` 前清障批。

---

## 7. 实施拆分与已确认口径

| 顺序 | 拟立交接单 / 文档 | 范围 | 前置条件 |
| :-: | :--- | :--- | :--- |
| **1** | **`T-20261120-preflight-hooks-tickets`**（单 1，可直接开工） | `preflight.ts`（8 项检查含台账只追加与 `patch_census`）、`tools/githooks/*`（读取新 Agent 标识表）、`tickets.ts`（含 `plan.md` 一致性提示） | 无阻塞，独立 worktree 立即开工 |
| **1b** | **验收 SOP + fuzz 种子登记**（与单 1 并行） | 将附录 A.3 第 2 条（五维留出探针、撤回变异、实测核对、台账只追加、导出副本 `GIT_DIR`、门禁分档）沉淀为正式验收 SOP 文档，并建立 fuzz 种子登记文件 | 由 `claude-acceptance` 起草 |
| **2** | **`T-20261120-orchestrator-v1`**（单 2） | `tools/orchestrator.ts` 与子模块、`plan_sync.ts`、`LocalRunner`、Lark Webhook 卡片（从协作规范表读 webhook）、Mock 单测、`.gitignore` 增 `.orchestrator/`，并同批将附录 A.5 写入 `agent_collaboration.md` | 单 1 与 1b 验收 SOP 就位；首张真实试跑单用 **`D209`** |

### 已确认的 4 项细节（2026-11-20 / 11-21 定稿）

1. **批次文件格式**：采用零依赖 **`batch.json`**（Node 原生解析，不增加第三方 npm 依赖）。
2. **交接单起草方式**：V1 要求**先有交接单再启动**（`handoff_path` 必填，不设自动 `HANDOFF` 态，守铁律 8 范围确认）；跑稳后再考虑对台账已裁定小单放开自动起草。
3. **`impact_scan` 预测清单**：写在任务日志的 ` ```json impact-predict ` 代码块中，由编排器确定性运行并比对。
4. **落地顺序**：单 1 立即开工，并行补验收 SOP 与 fuzz 种子登记；就位后开工单 2 并以 `D209` 端到端试跑。

---

## 附录 A：独立评审（`claude-acceptance`，2026-11-20）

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

## 附录 B：`v2` 修订对账表（对照附录 A，`agy-design`，2026-11-21）

本修订完整保留附录 A 原文一字未改，逐条吸收附录 A.1～A.5 全部评审意见并对齐 `2ecbcd44` / `0079e2b5` 最新提交：

| 评审条目 | 附录 A 要求 | `v2` 修订内容 | 改动位置 |
| :--- | :--- | :--- | :--- |
| **A.1 / A.2 #1–#3** | 不做重型硬锁（不加分支保护、`pre-push`、独立 clone），推送/工作位置/权限边界靠协作规范约束；`--allowedTools` 定位改“规范约束 + 工具层防误操作” | 更新核心原则第 4/5 条（引用 `0079e2b5` 铁律 10 例外）、§4.3 删除“工具层硬限制”表述改“规范约束 + 防误操作”、§6.1 同步调整 | 头部、§1.2、§4.3、§6.1 |
| **A.2 #4** | 允许 `plan.md` 主视图冗余，但指定四类事实唯一权威来源、副本标明出处由 `plan_sync.ts` 同步、`tickets`/`preflight` 只提示不拦截、`state.json` 仅作可重建缓存 | §2.3 补入四类事实权威来源对照表与 `plan_sync` 同步规则，标明 `state.json` 可重建；§3.1 / §3.3 明确 `plan.md` 偏差只提示不拦截 | §2.1、§2.3、§3.1、§3.3、§4.2 |
| **A.3 #1** | `patch_census`、`impact_scan` 对比、fuzz 种子分配与运行、`run_probes`（导出副本设 `GIT_DIR`）由主控确定性跑，验收线专注判断 | 更新 §1.2 第 2 条、§2.1 架构图、`TaskSpec.probes_script` 及 §4.2 `ACCEPTING` 两阶段分工 | §1.2、§2.1、§4.1、§4.2 |
| **A.3 #2** | 自动化验收前先补验收 SOP（五维留出探针、撤回变异、实测核对、台账只追加、导出副本 `GIT_DIR`、门禁分档）与 fuzz 种子登记 | §7 实施表新增并行任务 **1b（验收 SOP + fuzz 种子登记）** 作为单 2 编排器 V1 前置 | §7 |
| **A.3 #3** | `preflight` 补两项：R15 台账状态列只许追加不许覆盖；`patch_census` 按双目录自动跑 | §3.1 扩为 8 项检查（新增 #7 台账只追加、#8 `patch_census` 自动执行），§6.2 单 1 验收扩为 8/8 造错验证 | §3.1、§6.2 |
| **A.3 #4** | 第 0 步核对增加 `PASS_WITH_NOTES`，补充追加到交接单后直接进 `IMPLEMENTING` | §4.2 `STEP0_REVIEW` 与 §4.3 `AgentReceipt` 新增 `PASS_WITH_NOTES` 与 `step0_notes` | §2.1、§4.2、§4.3、§6.2 |
| **A.3 #5** | 超时按单可配，超时后保留 worktree、日志与会话，不杀现场重来 | §4.1 注明按单放宽超时，§4.2 与 §6.1 第 4 条明确超时保留现场与 `sessionId` | §4.1、§4.2、§6.1 |
| **A.3 #6** | `MERGE_GATE` 在 `orch` 与最新 `develop` 合并预演副本上跑 `--with-cli` | §1.2 第 3 条、§2.1、§4.2 `MERGE_GATE`、§5.2 模板 B 全部同步改为预演合并副本 | §1.2、§2.1、§4.2、§5.2 |
| **A.3 #7** | 门禁数字改为 `40/40`；`claude -p` 加 `--json-schema`；Lark 卡片不贴源码或 diff | §4.3 补 `--json-schema` 与 `40/40`；§5.2 模板 A 补隐私外发边界、模板 B 更新为 `40/40` | §4.3、§5.2 |
| **A.4 #1–#4** | 同意 `batch.json` 与 `impact-predict`；V1 先有交接单再启动（不自动起草）；单 1 立即可开工，单 2 以 `D209` 试跑 | §4.1 `handoff_path` 改为必填、§4.2 精简为 9 态（移除 `HANDOFF`）；§7 定稿 4 项结论并明确单 1 立即开工、单 2 用 `D209` 试跑 | 头部、§2.1、§4.1、§4.2、§6.2、§7 |

---

## 附录 C：V1.1 升级设计（首轮 `D209` 试跑后迭代，2026-11-22）

首轮真实端到端试跑 **`B-20261122-d209-trial`（`T-20261122-d209`）** 全程跑通（含 1 轮真实异构返工拦截并复核通过）。结合本次试跑实测日志与用户反馈，V1.1（对应交接单 [`T-20261122-orchestrator-v1-1`](../handoff/T-20261122-orchestrator-v1-1.md)）在不破坏 V1 架构与零依赖边界的前提下，做以下 8 项迭代升级（保留上文 V1 设计与附录 A/B 历史原文不改）：

### C.1 默认后台运行、异常兜底与看门狗（`daemon.ts`）

- **默认脱离终端后台运行**：`run <batch-id>`、`decide <task-id>`（非 `--no-run`）、`retry <task-id>`（非 `--no-run`）默认以 `detached: true` 子进程（附 `--fg`）在后台运行，输出 PID 与 `.orchestrator/logs/<batch-id>/daemon.log` 后立刻返回；防 SSH 断连中断，并支持在交互式 Agent 会话中口头拍板续跑而不卡住对话。传 `--fg` 强制前台运行。
- **运行态心跳文件**：`.orchestrator/runtime/<batch-id>.json` 记录 `{ pid, batch_id, task_id, stage, started_at, heartbeat_at, log_path, status, error?, alert_key?, alert_sent_at? }`；每 60 秒原子刷新 `heartbeat_at`，`uncaughtException` / `unhandledRejection` / `SIGTERM` / `SIGINT` 时标记 `crashed` 并尽最大努力发送 🔴 飞书告警。
- **外部看门狗 `node tools/orchestrator.ts watch [--stale-sec 900]`**：巡检 `.orchestrator/runtime/*.json`，对 `dead_pid`（进程已死但状态仍 `running`）、`stale_heartbeat`（默认超过 15 分钟无心跳）与未告警的 `crashed` 按 `batch_id:pid:kind` 去重发送 🔴 飞书报警卡片（返回码 `2`，健康返回 `0`）。推荐本机配 1 行 cron：
  ```cron
  */5 * * * * cd /home/ubuntu/workspace/jenny && node tools/orchestrator.ts watch >> .orchestrator/logs/watch.log 2>&1
  ```

### C.2 无参数全局 `status` 与会话内委托拍板

- `node tools/orchestrator.ts status [--all]` 不再要求必填 `<batch-id>`：默认汇总所有未全部 `MERGED` 的活跃批次、后台 PID/心跳状态、`plan.md` 路径，以及当前 `BLOCKED_HUMAN`（附决策单路径）与 `READY_TO_MERGE`（附分支名）列表。
- 用户可在常规 Agent 对话中口头委托 Agent 查卡点、用人话解读决策单，并在用户明确表态后代为执行 `decide` / `retry` / `abort`（协作规范 §6 同步补入红线：**未经用户明确说出选项，Agent 严禁擅自调用 `decide` 或 `abort`**）。

### C.3 模型与推理强度（思考等级）全透传

- `BatchDefaults` 与 `TaskSpec.override` 完整支持 `impl_model`、`impl_effort`、`accept_model`、`accept_effort`（`*_effort` 枚举：`low | medium | high | xhigh | max`）；`LocalRunner.buildAgentInvocation` 同时向 `agy` 与 `claude` 透传 `--model` 与 `--effort`。

### C.4 精确分项耗时与 Native Token / USD 去重遥测

- **耗时由编排器墙钟实测**：拆分为 `agentMs`（实施与验收 Agent 耗时）与 `testMs`（`PREFLIGHT`、`ACCEPTING` 主控门禁实测、`MERGE_GATE` 回归测试耗时），不轻信 CLI 自报 `duration_seconds`。
- **Native Token / USD 精确去重**（根据 `D209` 实测确认的两端 `--resume` 差异）：
  - `agy` 续接会话时 `usage.*` 为**同会话单调累计值** → 按 `sessionId` 保存快照，单步增量取差分，任务总计取各会话末值之和；
  - `claude` 续接会话时 `usage.*` 为**单次增量**（直接累加），`total_cost_usd` 为**同会话累计值**（按 `sessionId` 取差分，总计取各会话末值之和）。

### C.5 两段式 `plan.md`（前半给 Agent/工具看 + 附录给人看）

- **第一部分（给 Agent 与工具用）**：保留精简的 `1. 任务总表`（`<!-- ORCH:BEGIN:tasks -->`，与 `tickets.ts` 同口径零偏差）、`2. 问题与待办索引`、`3. 人工决策记录`。
- **附录（给人看的任务说明与实施过程）**：
  - **附 1. 任务目标、背景与实施方案**：锚点外静态区，建批时用人话写清背景与方案并附详细文档链接，编排器永不覆盖；
  - **附 2. 实施与验收过程（`<!-- ORCH:BEGIN:human_log -->`）**：`AgentReceipt` 新增可选 `human_note`（提示词要求 2～4 句人话总结），每完成一个步骤（含用户 `decide` / `retry`）自动追加一段人话纪实 + 执行信息（Agent 名、模型与推理强度、Agent 耗时、测试耗时、单步增量 Token/费用）+ 产出链接；
  - **附 3. 最终结果与需你留意的事（`<!-- ORCH:BEGIN:human_summary -->`）**：预期内一句话结论、总耗时与总消耗账单、去噪后的预期外事项完整说明。

### C.6 飞书通知重构与 `lark_md` 泛型保护

- **新增模板 C（🔵 开工卡，`kind: "start"`）**：`PREPARE` 首次就绪时发送（做什么、模型/推理强度配置、`plan.md` 路径）。
- **重构模板 B（🟢 完成卡）**：写明“做了什么”人话摘要；预期内测试一句话带过；附总耗时/测试耗时与 Token/费用；预期外情况去重提炼为短条目（无则省略整段，完整技术细节落入 `plan.md` 附 3）；合并提示精简为一行分支与 `plan.md` 路径。
- **新增看门狗告警卡（🔴，`kind: "watchdog"`）**。
- **修复 `lark_md` 吞泛型尖括号 Bug**：外发前通过 `sanitizeLarkMd` 保护 `<T>` / `<U: A | B>` / `<a.A>` 等尖括号内容并清理多余标点，同时保留 `stripCodeAndDiff` 与 `redactDeep` 隐私防线。

### C.7 导出副本运行期缓存过滤

- `syncBackAcceptance` 的目录遍历忽略 `.git`、`.jenny-cache`、`node_modules`、`__pycache__`、`.DS_Store`，消除 `node` 运行生成的 `compiler/.jenny-cache/node-compile/*` 被误报为“验收线越界改动”的噪声。
