# 异构 Agent 编排器扩展设计开发计划（两阶段角色演进、一次性打包盲盒与语料采集）

> **状态**：📋 规划草案 v2（按用户初审意见修订，待进一步评审）
> **起草 / 修订日期**：2026-11-28 起草；2026-11-29 修订（确立两阶段角色下放与第一阶段 `packed_loop` 一次性打包投喂方案）
> **任务单**：[`T-20261128-ai-std-orch-plans`](../handoff/T-20261128-ai-std-orch-plans.md)、[`T-20261129-orch-two-stage-plan-rev`](../handoff/T-20261129-orch-two-stage-plan-rev.md)
> **上位总纲**：[`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md)
> **业务负载**：[`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)
> **基线设计**：[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)（V1.1.1，代码位于 [`tools/orchestrator.ts`](../../tools/orchestrator.ts) 与 [`tools/orchestrator/`](../../tools/orchestrator/types.ts)）

---

## 1. 核心设计思想：分阶段角色下放与受限打包上下文

### 1.1 两阶段演进路线（用户 2026-11-29 指导口径）

为兼顾核心基础设施（`library/std`）的生产级质量与对廉价快速小模型真实编码/设计能力的科学观测，编排器的库构建与语料采集能力按**两个递进阶段**建设和开放：

```mermaid
flowchart LR
    S1["编排器第一阶段（std 打造期）<br/>前沿大模型设计 .jni<br/>→ 廉价小模型一次性打包上下文写 .jn<br/>→ 前沿大模型对抗验收"] --> S2["编排器第二阶段（std 初成后 · 其他库扩展期）<br/>逐步开放廉价小模型自主设计 .jni + 写 .jn<br/>（注入 std/*.jni 索引与包接口图）<br/>→ 前沿大模型双向验收守门"]
```

| 维度 | 编排器第一阶段：`std_factory`（标准库核心打造） | 编排器第二阶段：`pkg_factory`（其他库 / 生态库扩展） |
| :--- | :--- | :--- |
| **启动时机与目标库** | 随 `v0.3` 标准库建设启动，聚焦 `library/std/` 各核心模块 | `library/std` 初步建立、Skill 与诊断经第一阶段收敛后启动，面向 `json`、`toml`、`cli`、`http`、`crypto` 等外围库 |
| **设计线（`.jni` 蓝图）** | **前沿旗舰大模型**（全局视野，严格把控 `std` 正交契约、`ensures` 后置条件与隐藏测试） | **逐步开放给廉价快速小模型**（或阶段二微调模型），由小模型根据库需求规格书自主拆分模块、定义类型/错误并编写 `.jni` |
| **编码线（`.jn` 实现）** | **廉价快速小模型**（云端快模型 + 本地小模型影子对比矩阵） | **廉价快速小模型**（独立或跨模块实现 `.jn`） |
| **小模型上下文机制** | **`packed_loop`（一次性打包直喂，~4k–7k Tokens）**：零文件系统暴露、零 Shell 工具噪音，只收打包上下文并吐出纯 `.jn`，由主控外部代跑编译器多轮回传报错 | **`pkg_packed`（包级蓝图树打包） / `sandbox_agent`（受限包沙箱）**：利用 Jenny **ECC（有效上下文容量）** 优势一次性注入 `std` 相关 `.jni` 摘要 + 本库模块蓝图树 |
| **验收线（质量守门）** | **前沿旗舰大模型** + 主控确定性门禁（留出对抗探针 + 随机状态机差分测试 + 实现摩擦归因） | **前沿旗舰大模型 + 模糊测试**（**双向验收**：既审 `.jn` 实现正确性，更重点审小模型写的 `.jni` 契约是否过弱、漏 `ensures` 或接口非正交） |
| **核心实验观测点** | 剥离工具调用干扰，纯粹观测小模型**按契约写实现**时的语法直觉、五存储域选型、`own`/`mut` 摩擦与 `fixRecipe` 自愈效率 | 观测小模型**用 Jenny 做模块架构与契约建模**（写 `.jni`、组合调用 `std` API、错误分层设计）的能力边界与跨模块协同表现 |
| **沉淀语料增量** | `(.jni -> .jn)` SFT、多轮编译自愈轨迹、实现级 DPO 正负对 | 新增 **`(需求规格 -> .jni 蓝图设计)` SFT 与契约修订 DPO 对**，补齐软件工程全链路训练数据 |

---

### 1.2 为什么第一阶段采用“一次性打包投喂（`packed_loop`）”替代重型工具沙箱？

得益于 Jenny `.jni` 声明与 `.jn` 实现物理分离，单个 `std` 模块编码所需的全部完备上下文极度紧凑：
- **第 1 层（全批次静态前缀，可 100% 缓存复用）**：精炼版 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) / [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md) + 内建速查 ≈ **`3,000 ~ 4,500` Tokens**；
- **第 2 层（按 `import` 闭包精确裁剪的上游依赖签名）**：仅提取目标模块实际 `import` 的上游 `.jni` 中的 `jenny_decl` 段（不含 `.jn` 实现、不含无关模块） ≈ **`300 ~ 1,200` Tokens**；
- **第 3 层（本单脱敏蓝图）**：保行号剥离 `jenny_test` 后的目标 `<mod>.jni` ≈ **`400 ~ 1,200` Tokens**。

总输入仅 **`4k ~ 7k` Tokens**，一次性完整喂给小模型并由编排器主控在外部确定性驱动 `jenny check --ai-json` 对话闭环，具备四大决定性优势：
1. **彻底剥离“工具调用噪音”**：小模型在 Agent 模式下常败于漏读参考文件、拼错路径或乱调 Shell 命令，混淆了“工具能力”与“语言人机工程学”；`packed_loop` 让模型只专注阅读契约并输出 `.jn` 代码，测出的 `Pass@1` / `Heal@k` 100% 反映纯粹的 Jenny 语言表现；
2. **零文件系统接触，绝对防作弊与零门槛接入**：小模型无任何磁盘读写或命令执行权限（甚至无需支持 Function Calling，本机 Ollama 3B/7B 裸 Chat 接口与任何低价 API 均可直接接入），物理上不可能偷看 `jenny_test`、翻阅 `compiler/tests/` 或误改其它文件；
3. **100% 命中前缀缓存，极致低成本**：前 `~4k` Tokens 静态前缀在同一批次几十次调用间一字不差，自动吃满云端 API Prompt Caching 与本地 Ollama KV Cache；
4. **对话轨迹零杂质直转训练集**：多轮 `Context Pack -> Draft 1 (.jn) -> Compiler --ai-json Diagnostics -> Draft 2 (.jn)` 不含任何无关目录探索废话，脱敏后直接就是高纯度 SFT / Self-Heal / DPO 样本。

---

### 1.3 现有编排器（V1.1.1）兼容铁律

1. **100% 向后兼容现有编译器批次**：`BatchSpec` 新增顶层可选字段 `workflow?: "compiler" | "std_factory" | "pkg_factory"`，缺省值严格为 `"compiler"`。当 `workflow === "compiler"` 时，状态机、门禁、提示词、`accept_rules` 与现有全部测试套件行为零变化。
2. **单一设计真值源同步**：按 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 卷首维护规则，后续执行编码切片修改编排器状态、回执 Schema 或 CLI 子命令时，必须在同一提交同步更新 `agent_orchestrator_design.md`。

---

## 2. 第一阶段（`std_factory`）核心架构设计

### 2.1 `BatchSpec` 与三角色配置 Schema（`tools/orchestrator/types.ts`）

```ts
export type WorkflowKind = "compiler" | "std_factory" | "pkg_factory";
export type AgentCli = "agy" | "claude" | "openai-chat"; // 新增零工具依赖的兼容 OpenAI/Ollama 纯对话执行器
export type CoderContextMode = "packed_loop" | "sandbox_agent"; // 第一阶段固定默认 "packed_loop"

/** 横向盲测附加小模型配置（同一打包上下文并行/串行盲跑采语料与摩擦，不写回主任务分支） */
export interface ShadowCoderSpec {
  readonly label: string;         // 如 "qwen2.5-coder-3b" / "haiku-4.5-low" / "deepseek-chat"
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly api_base_url?: string; // openai-chat 专用，如 http://127.0.0.1:11434/v1
  readonly api_key_env?: string;  // 只存环境变量名（如 "DEEPSEEK_API_KEY"），严禁在 batch.json 写明文密钥！
  readonly max_heal_rounds?: number; // 编译报错自愈对话最大轮数（默认 3）
  readonly timeout_sec?: number;
}

export interface BatchDefaults {
  // ... 既有 impl_* / accept_* / max_rework / timeout 字段保持不变 ...
  design_cli?: AgentCli;          // 第一阶段配前沿强模型（"agy" 或 "claude"）
  design_agent_id?: string;       // 默认 "agy-design"
  design_model?: string;          // 如 "gemini-4-neon-high" / "opus-high"
  design_effort?: string;
  design_timeout_sec?: number;    // 默认 1800
  coder_context_mode?: CoderContextMode; // 默认 "packed_loop"
  max_compile_heal_rounds?: number;      // 单次 IMPLEMENTING 内主控代跑 jenny check 对话自愈上限（默认 3）
  /** 可选：每单主编码器之外同步投喂同一 Context Pack 的影子小模型矩阵 */
  impl_matrix?: readonly ShadowCoderSpec[];
}

export interface TaskSpec {
  // ... 既有字段保持不变 ...
  /** std_factory / pkg_factory 必填：目标模块干路径（相对仓库根，不含后缀），如 "library/std/slice/search" */
  target_module?: string;
  /** DESIGNING 完成后是否挂起等人工审阅 .jni 公共签名再进 IMPLEMENTING（默认 false） */
  confirm_blueprint?: boolean;
  /** 单级覆盖三角色与 API 配置 */
  design_cli?: AgentCli;
  design_agent_id?: string;
  design_model?: string;
  design_effort?: string;
  coder_context_mode?: CoderContextMode;
  impl_api_base_url?: string;
  impl_api_key_env?: string;
  impl_matrix?: readonly ShadowCoderSpec[];
}
```

> **安全红线**：`batch.json` 入 Git 仓库，任何 API Key **只允许填环境变量名 `api_key_env`**，`validateBatchSpec()` 检出疑似明文密钥立即报错拦截，运行期输出经 `redact.ts` 统一脱敏。
> **Agent 标识登记**：设计线与验收线复用已登记的 `agy-design`、`claude-acceptance` / `agy-acceptance`；编码线使用 `agy` / `claude` 时复用 `agy-code` / `claude-code`（具体小模型名记入 `Co-Authored-By`），使用 `openai-chat` 时在 [`agent_collaboration.md`](../rules/agent_collaboration.md) §1 登记通用标识 `api-code`。

---

### 2.2 `std_factory` 状态机流转（`tools/orchestrator/state_machine.ts`）

`TaskState` 新增 `DESIGNING` 与 `BLUEPRINT_REVIEW` 两个状态（仅在 `std_factory` / `pkg_factory` 激活）：

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PREPARE: 依赖满足 & 预检通过
    PREPARE --> DESIGNING: workflow = std_factory / pkg_factory
    PREPARE --> STEP0_IMPL: workflow = compiler (原路径不变)

    DESIGNING --> BLUEPRINT_REVIEW: .jni 静态门禁通过 & confirm_blueprint=true
    DESIGNING --> IMPLEMENTING: .jni 静态门禁通过 & confirm_blueprint=false
    BLUEPRINT_REVIEW --> IMPLEMENTING: decide 放行
    BLUEPRINT_REVIEW --> DESIGNING: decide 要求改签名

    IMPLEMENTING --> PREFLIGHT: packed_loop 产出 <mod>.jn 并由主控封包提交
    PREFLIGHT --> IMPLEMENTING: 撞红隐藏 jenny_test (仅追加黑盒失败摘要续聊自愈，≤ max_preflight_retries)
    PREFLIGHT --> BLOCKED_NEED_HUMAN: 超过自愈上限或上报 .jni 契约自相矛盾
    PREFLIGHT --> ACCEPTING: 完整 .jni + .jn 全包 check & run 全绿

    ACCEPTING --> MERGED: PASS / PASS_WITH_NOTES (自动导出四类语料 JSONL)
    ACCEPTING --> IMPLEMENTING: REWORK 且 rework_target = IMPLEMENTING (实现缺陷)
    ACCEPTING --> DESIGNING: REWORK 且 rework_target = DESIGNING (.jni 契约设计缺陷)
    ACCEPTING --> BLOCKED_NEED_HUMAN: NEED_HUMAN 或超返工上限
```

---

### 2.3 一次性上下文打包器与受控编译自愈环（`context_packer.ts` + `compiler_loop.ts`）

这是第一阶段最核心的新增组件，完全在主控进程内确定性组装，编码小模型零文件访问：

#### 2.3.1 三层缓存友好型上下文包（`buildModuleContextPack`）

1. **静态前缀层（Static System & Skill Layer，全批逐字节恒定）**：
   - 角色指令：声明受测模型仅负责根据给定的 `.jni` 蓝图契约编写完整的配对 `.jn` 实现文件，以单个 ```` ```jenny ```` 代码块返回（若发现 `.jni` 签名或 `ensures` 自相矛盾无法合法实现，允许输出固定的 `CONTRACT_CONFLICT: <原因>` 标记触发人工/设计复核）；
   - 精炼规则卡：内联 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md) 与存储域/内建原语核心签名表（控制在不超 `4,500` Tokens）。
2. **精确依赖层（Reachable Dependency Declarations Layer）**：
   - 主控调用编译器前端解析目标 `<target_mod>.jni`（及同包 `Tapestry.toml`），沿 `import` 边提取直接用到的同包或 `std` 子模块的 `.jni`；
   - 对每个依赖 `.jni` **仅提取文档说明头与 `jenny_decl` 段**（剔除全部 `jenny_test` 与无关内部实现 `.jn`），按模块路径升序确定性拼接。
3. **脱敏目标契约层（Masked Target Blueprint Layer）**：
   - 对 `<target_mod>.jni` 执行 **`stripJennyTestPreserveLines()`**：将所有 ```` ```jenny_test ... ``` ```` 围栏内部行替换为空字符串 `""`（保留原换行符数量不变，使 `jenny_decl` 在脱敏版与原版中的行号 `startLine / endLine` **1:1 严格对齐**）；
   - 调用编译器 `extractSegments()` 做反向防呆断言：一旦脱敏结果中仍检出任何 `jenny_test` 段或缺失 `jenny_decl` 段，立即抛错中止（FC-2）。

#### 2.3.2 主控外部代跑编译器与多轮自愈循环（`runPackedCompilerLoop`）

```mermaid
sequenceDiagram
    participant M as 编排器主控 (ContextPacker & Gate)
    participant S as 廉价小模型 (无文件/无Shell权限)
    participant J as 隔离验证副本中的 jenny.ts

    M->>S: Round 1: 一次性投喂 [Skill静态前缀 + 依赖.jni声明 + 脱敏<mod>.jni]
    S-->>M: 返回首稿 <mod>.jn 代码块
    M->>M: 固化快照 snapshots/seq_001.jn (锁定真实 Pass@1 现场)
    M->>J: 写入验证副本并执行 jenny check <mod>.jn --ai-json
    J-->>M: 返回 exitCode, errorCount, warningCount, diagnostics[]
    loop 若有错误/警告 且 round <= max_compile_heal_rounds (默认 3)
        M->>S: 追加 User 消息：注入行号代码切片 + 诊断码 + fixRecipe
        S-->>M: 返回修复版 <mod>.jn
        M->>M: 固化快照 seq_00k.jn 并写入 attempts.jsonl
        M->>J: 再次执行 jenny check <mod>.jn --ai-json
        J-->>M: 返回最新诊断结果
    end
    M->>M: 将通过(或末轮) <mod>.jn 写入任务 worktree，补齐日志并规范提交
```

- **为什么验证要在干净副本上跑？** 经核查 [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)（第 203–208 行），编译器通过入口相对路径识别 `STD_PKG_ID = "std"`；主控在任务 worktree（本身就是完整合法检出，但编码小模型完全接触不到该目录！）或临时验证树上代跑 `jenny check <worktree>/<target_mod>.jn --ai-json` 时，**注意 `check` 命令在配对 `.jni` 含 `jenny_test` 时也会检查测试区**：因此 `IMPLEMENTING` 内部自愈环使用**写入了脱敏版 `<target_mod>.jni` 的轻量临时镜像包**跑 `jenny check`（保证编译期诊断也不泄露 `jenny_test` 的任何信息！）；待 `IMPLEMENTING` 收尾提交回任务 worktree 后，`PREFLIGHT` 再用原版完整 `<target_mod>.jni` 跑揭盲 `check` + `run --strict-handles`！
- **揭盲失败黑盒续聊**：若 `PREFLIGHT` 中完整 `jenny_test` 执行失败，主控仅从 `jenny run --json` 提取 `{ testName, outcomeKind, runtimeDetail }`（抹去 `.jni` 行号与测试源码），拼成一条黑盒测试失败反馈续接到小模型对话中再给 1 轮修复机会，完整记录“静态全绿但功能边界未过 $\rightarrow$ 黑盒修复”轨迹。
- **影子矩阵横向评测（`impl_matrix`）**：同一份拼好的 `ContextPack` 字符串可直接并发喂给多个不同档位的小模型（如 `haiku-4.5`、`gemini-4-flash`、本机 Ollama `qwen2.5-coder:3b`），每个模型的 `attempts.jsonl` 与 `snapshots/` 独立落盘在 `.orchestrator/telemetry/<batch>/<task>/<coder_label>/`，零额外打包开销即可在同一道真实 `std` 题上横向观测各小模型的表现差异。

---

### 2.4 轻量纯对话 API 执行器（`tools/orchestrator/runner_chat.ts`）

由于第一阶段采用 `packed_loop`，小模型执行器大幅简化——**不再需要复杂的 Function Calling 工具状态机**，仅需约 120 行零第三方依赖的纯 Node `fetch` 模块 `runner_chat.ts`：
- 支持标准 OpenAI `/v1/chat/completions` 多轮 `messages[]` 数组（无缝兼容本机 Ollama `http://127.0.0.1:11434/v1`、DeepSeek、Qwen、OpenRouter 等所有廉价快速模型）；
- 对 `agy` 与 `claude` CLI 执行器同样兼容：首轮用 `-p <ContextPack>`，自愈续轮复用 `--conversation` / `--resume` 传入编译器诊断文本即可；
- 自动提取 `usage`（含 `prompt_tokens_details.cached_tokens` 缓存命中统计！）汇入现有编排器 `AgentTelemetry` 账单。

---

### 2.5 阶段写范围守卫、遥测导出与 AI 摩擦台账

1. **阶段写范围守卫（`tools/orchestrator/std_write_rules.ts`）**：
   - `DESIGNING`（强模型在 worktree 执行）：仅允许写 `<target_module>.jni`、对应包 `Tapestry.toml` 与 `CHECKLIST.md`、`docs/log/tasks/<TaskID>.md`；严禁写任何 `.jn`；
   - `IMPLEMENTING`（主控从 `packed_loop` 提取代码代封包提交）：仅写入 `<target_module>.jn` 并更新任务日志与交接单末尾汇总，物理杜绝篡改 `.jni`；
   - `ACCEPTING`（强模型在验收 worktree 执行）：复用 [`accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 并增量放行 `docs/ledger/ai_friction.md`。
2. **语料与指标导出 CLI（`std_telemetry.ts` + `orchestrator.ts export-corpus`）**：
   - `node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>]` 一键从各任务遥测与终稿导出四份 JSONL（`sft_blueprint_impl.jsonl`、`traj_self_heal.jsonl`、`pref_dpo_pairs.jsonl`、`friction_events.jsonl`）及批次小模型表现报告 `batch_ai_metrics.md`（自动汇总各模型的 `Pass@1`、`Heal@1..3`、缓存命中率、SHR 幻觉率与高频报错码分布）。
3. **AI 语言摩擦台账（`docs/ledger/ai_friction.md`）**：
   - 前缀 `AF`（如 `AF1`、占位号 `AF_NEW_1`），原生兼容现有 [`tools/ledger_seq.ts`](../../tools/ledger_seq.ts) 与 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项只追加守卫。

---

## 3. 第二阶段（`pkg_factory`）演进架构预留（`std` 初成后开放其他库开发）

当第一阶段将 `library/std` 核心模块建立起来、且 `jenny-coding` Skill 与诊断处方打磨稳定后，启动编排器第二阶段（`workflow: "pkg_factory"`），将**模块设计与代码实现逐步都开放给小模型处理**：

1. **任务输入升级（需求规格卡 $\rightarrow$ 小模型设计 `.jni`）**：
   - 交接单只给库/模块的功能需求规格与复杂度/效果边界（如 `allow_effects = []`），不再由人工或旗舰模型预写 `.jni`；
   - `ContextPacker` 新增 **`buildDesignContextPack()`**：利用 Jenny **ECC** 优势，将 `library/std/` 已建成模块的全部公共 `.jni` 签名索引（约数千 Tokens）+ 同包已定模块 `.jni` 一次性喂给小模型，由小模型产出 `<pkg>/<mod>.jni`（含 `jenny_decl`、`ensures` 与自测 `jenny_test`）。
2. **主控契约质量门禁（Blueprint Quality Gate）**：
   - 除语法与类型检查外，主控静态扫描小模型生成的 `.jni`：① `pub fn (mut self)` 字段改动是否配齐 `ensures`（`E0108`）；② 公共 API 是否误露内部私有表示；③ `jenny_test` 断言条数是否达到最低门槛。
3. **多模块上下文模式扩展（`pkg_packed` / `sandbox_agent`）**：
   - 对 10 个模块以内的中小型库，继续优先使用扩展版 **`pkg_packed`（包级全蓝图一次性投喂，逐模块生成 `.jn`）**，测试小模型在完整包接口视图下的跨模块协同能力；
   - 对更大规模、需跨文件联调重构的库，再按需解锁受限目录沙箱模式（`coder_context_mode: "sandbox_agent"`，仅暴露脱敏包目录与受监控 `bin/jenny`）。
4. **前沿大模型双向验收（Dual-Plane Acceptance）**：
   - 第二阶段的验收线不仅用独立留出探针和模糊测试检验 `.jn` 实现，还专门评估小模型设计的 `.jni` 蓝图质量（若契约过弱、错误变体划分粗糙或命名违背 Jenny 惯例，以 `rework_target = "DESIGNING"` 打回小模型重修 `.jni`，同时自动沉淀“弱契约 vs 强契约”设计级 DPO 语料！）。

---

## 4. 代码触点与分阶段切片开发计划

### 4.1 第一阶段代码触点清单（轻量聚焦）

| 文件路径 | 变更性质 | 职责说明 |
| :--- | :--- | :--- |
| `tools/orchestrator/types.ts` | 修改 | 扩展 `WorkflowKind`、`"openai-chat"`、`CoderContextMode`、`DESIGNING`/`BLUEPRINT_REVIEW` 状态、`design_*` 与 `impl_matrix` 配置校验、回执 `friction_items` / `rework_target` |
| `tools/orchestrator/std_write_rules.ts` | **新建** | `DESIGNING` / `IMPLEMENTING` / `ACCEPTING` 阶段文件写范围纯函数守卫 |
| `tools/orchestrator/context_packer.ts` | **新建** | 三层缓存友好型上下文组装器、`stripJennyTestPreserveLines()` 保行号剥离测试、按 `import` 提取依赖 `jenny_decl` |
| `tools/orchestrator/compiler_loop.ts` | **新建** | 隔离验证镜像包构建、主控外部代跑 `jenny check --ai-json` 多轮对话自愈环、`seq=1..k` 快照固化 |
| `tools/orchestrator/runner_chat.ts` | **新建** | 零外部依赖 OpenAI/Ollama 兼容纯 Chat 多轮对话执行器（含缓存 Token 统计） |
| `tools/orchestrator/std_telemetry.ts` | **新建** | `attempts.jsonl` 持久化、四类训练语料 JSONL 与 `batch_ai_metrics.md` 表现报表导出 |
| `tools/orchestrator/gates.ts` & `prompts.ts` | 修改 | `.jni` 蓝图门禁、`std` 快速揭盲门禁（黑盒失败摘要提取）、设计线与验收线五向摩擦归因提示词 |
| `tools/orchestrator/state_machine.ts` & `plan_sync.ts` | 修改 | 接入 `std_factory` 状态流转、影子小模型矩阵并发投喂、`plan.md` 展示本批小模型 `Pass@1` / `Heal@k` |
| `tools/orchestrator.ts` & `accept_rules.ts` | 修改 | 新增 `export-corpus` 子命令；放行验收线追加 `docs/ledger/ai_friction.md` |
| `docs/ledger/ai_friction.md` & `docs/ledger/README.md` | **新建** / 修改 | 建立 AI 语言摩擦台账（`AFxx`）并纳入总索引 |
| `docs/rules/agent_collaboration.md` | 修改 | §1 Agent 表登记 `api-code` |
| `docs/design/tools/agent_orchestrator_design.md` | 修改 | 同批同步架构设计文档 |
| `tools/tests/orchestrator_std_factory_test.ts` | **新建** | 端到端单元与集成测试套件 |

### 4.2 分阶段实施路线（首期 3 个编码切片 + 1 个试跑批，二期 1 个扩展切片）

- **`Orch-Std-1`（第一阶段底座：Schema、写范围守卫与摩擦台账）**：落地 `types.ts`、`std_write_rules.ts`、`accept_rules.ts`、`ai_friction.md` 与 `validate` CLI 校验；
- **`Orch-Std-2`（第一阶段核心：一次性上下文打包器、纯对话执行器与外部编译自愈环）**：落地 `context_packer.ts`、`runner_chat.ts`、`compiler_loop.ts` 与 `std_telemetry.ts` 采集端；单测锁死行号 1:1 一致、`jenny_test` 零残留、`seq=1` 首稿快照保留与多轮 `--ai-json` 对话自愈；
- **`Orch-Std-3`（第一阶段合拢：三线状态机、黑盒揭盲门禁与 `export-corpus` CLI）**：打通 `DESIGNING -> IMPLEMENTING (packed_loop + impl_matrix) -> PREFLIGHT -> ACCEPTING -> MERGED` 全链路、`export-corpus` 真实 CLI 入口与 `agent_orchestrator_design.md` 同步；
- **`Orch-Std-4`（第一阶段试水：Pilot 小批实测）**：在 2 个纯函数 `std` 模块（如 `std.cmp`、`std.bits`）上用“旗舰模型写 `.jni` + 多个廉价快模型/本地 3B 模型一次性接收打包上下文写 `.jn` + 旗舰模型验收”跑通首轮实测观察；
- **`Orch-Pkg-5`（第二阶段扩展：待 `std` 初成后启动）**：落地 `workflow: "pkg_factory"`、`buildDesignContextPack()`（注入 `std/*.jni` 索引供小模型写 `.jni`）、契约质量门禁及可选多文件 `sandbox_agent`，开启外围库小模型全流程实战。

---

## 5. 失败关闭防线（Fail-Closed Checklist）

1. **FC-1（防空壳蓝图）**：`DESIGNING` 门禁强制检查目标 `.jni` 至少含 1 个非空 `jenny_decl` 段和 1 个含可执行断言的 `jenny_test` 段；
2. **FC-2（防打包泄题）**：`buildModuleContextPack()` 生成提示词前，对拼接文本运行 `extractSegments()` 反向扫描——只要检出任一 `jenny_test` 段立即抛错熔断；
3. **FC-3（防编译自愈环与揭盲打回泄题）**：`IMPLEMENTING` 内编译自检运行在剥离了 `jenny_test` 的验证镜像上；`PREFLIGHT` 隐藏测试失败打回时仅传 `{ testName, kind, detail }` 黑盒摘要，单测强制断言打回消息不含测试源码行；
4. **FC-4（防跨文件污染）**：`packed_loop` 模式下主控仅从模型回复提取代码块写入唯一目标路径 `<target_module>.jn`，任何其它仓库文件物理零写入；
5. **FC-5（防跨出库目录逃逸门禁）**：`PREFLIGHT` / `ACCEPTING` 若检出改动触及 `compiler/`、`formal/` 或 `docs/design/specs/`，立即拦截或强制升级全量编译器回归；
6. **FC-6（防密钥泄露）**：`batch.json` 禁写明文密钥，`attempts.jsonl` 与导出语料全程经 `redact.ts` 脱敏。

---

## 6. 待进一步评审确认的要点

1. **第一阶段打包前缀粒度**：喂给廉价小模型的固定前缀是采用极致紧凑的 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)（约 `1.8k` Tokens，更考验模型对简短规则的理解与编译器 `fixRecipe` 自愈），还是完整版 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) + 存储域/内建参考卡（约 `4.5k` Tokens，首稿通过率更高）？（注：也可通过 `impl_matrix` 对同一小模型同时测“极简卡 vs 完整卡”两组对照！）
2. **首期横向观察的小模型名单**：Pilot 试跑时，除云端廉价快模型（如 `haiku-4.5` / `gemini-4-flash`）外，是否同步挂接本机 Ollama 小模型或特定开源模型 API（如 `Qwen2.5-Coder-7B` / `DeepSeek-V3`）作为固定观察基线？
3. **第二阶段试点外围库方向**：待 `v0.3` `library/std` 初步成型进入编排器第二阶段时，首批完全交由小模型包揽 `.jni` 设计 + `.jn` 实现的外围库，优先选纯数据格式库（如 `library/json`、`library/toml`、`library/cli`）还是算法工具库？

---

## 附：评审意见（claude-code，2026-11-29）

> 评审对象：本计划草案 v2（`develop` @ `3fc3e2a3`）。做法：逐条对照现行编排器与编译器代码核实，涉及行为的关键处在 scratchpad 上实测。本节只追加，不改上文。

### 结论

**方向可行，但不能直接拆单。** 两阶段角色下放、第一阶段用 `packed_loop` 把小模型和文件系统、工具隔开，这两个核心取舍是对的。问题出在细节：下面“必须修改”有 8 条，要么和现有代码对不上，要么方案自相矛盾，其中 R1～R3 直接关系到隐藏测试会不会泄题。建议改出 v3、经用户确认后再起草 `Orch-Std-1` 的交接单。

### 一、必须修改（不改就拆单，实施时一定会返工）

**R1. 剥离 `jenny_test` 的方法和 FC-2 自相矛盾。**
§2.3.1 第 3 条的方法是只清空围栏**内部**的行、保留行号（围栏标记行还在）；FC-2 又要求“脱敏结果中检出任一 `jenny_test` 段立即抛错”。实测：只清空内部、保留围栏标记的 `.jni`，`extractSegments()` 仍会返回一个 `jenny_test` 段（内容为空行）。所以按现在的写法，FC-2 每次都会熔断。
改法二选一：① 围栏标记行一起换成空行（行号照样对齐），FC-2 保持“零 `jenny_test` 段”；② 保留围栏，FC-2 改成“`jenny_test` 段内容只允许空白”。推荐 ①：判定更简单，也不会给模型留下“这里原来有测试”的提示。

**R2. 拿“临时镜像包”跑 `check`，会丢掉 `std` 的包身份。**
§2.3.2 说编译器“通过入口相对路径识别 `STD_PKG_ID`”，这和代码不符。实际是 `compiler/src/module/package.ts:711-721` `mintPkgId` 拿目录的 **realpath** 跟 `STD_REAL` 比；`STD_REAL` 来自编译器源码所在仓库的 `library/std`（`package.ts:204-207`，`REPO_ROOT` 由 `import.meta.url` 推出）。所以把 `std` 模块拷到仓库外的临时目录，它就不再被当成 `std` 包：包内 `pkg` 可见性、`allow_effects`、`import std.X` 的解析（会指回真正的 `library/std`，而不是镜像）都可能和真实树不一致，自愈环看到的诊断就和 `PREFLIGHT` 不同。
推荐：不做镜像，**直接在任务 worktree 里跑**（编码模型本来就碰不到 worktree）。`IMPLEMENTING` 期间主控把目标 `.jni` 换成脱敏版，进 `PREFLIGHT` 前还原原版，用 git 校验还原后与提交态一致。备选：给 `jenny check` 加一个“不检查配对 `jenny_test` 段”的内部开关，属于编译器改动，要单独派单。

**R3. 用 `agy` / `claude` CLI 当打包编码器时，不是“零文件访问”。**
§2.4 写“对 `agy` 与 `claude` CLI 执行器同样兼容，首轮用 `-p <ContextPack>`”。但现有 `tools/orchestrator/runner_local.ts:60`（`agy … --mode auto`）和 `:68`（`claude … --allowedTools … --permission-mode`）都带着工具权限，工作目录还是任务 worktree，模型完全可以自己去读完整的 `.jni`，§1.2 第 2 条“物理上不可能偷看”就不成立了。
要补：`packed_loop` 下 CLI 执行器必须关掉全部工具，并把工作目录设成一个空目录；FC 里加一条可测的断言（如单测检查拼出的命令行不含工具放行参数、`cwd` 不在仓库内）。做不到就规定 `packed_loop` 只能用 `openai-chat`。

**R4. 状态名和流转对不上现有状态机。**
- 现有挂起状态叫 `BLOCKED_HUMAN`（`tools/orchestrator/types.ts:17`），图里写的是 `BLOCKED_NEED_HUMAN`；
- 图里是 `ACCEPTING → MERGED`，漏了 `READY_TO_MERGE`：批次 `auto_merge_develop: false`（目前所有批次都是这样配的）或合并有冲突时，会停在 `READY_TO_MERGE` 等用户手动合入；
- `CONTRACT_CONFLICT` 标记是在 `IMPLEMENTING` 里产生的，图里却只有 `PREFLIGHT → BLOCKED`，`IMPLEMENTING` 没有出边（应能转到 `BLOCKED_HUMAN`，或直接回 `DESIGNING`）；
- “`MERGED` 时自动导出四类语料”：用户手动合入时，收口发生在之后的 `status` 对账里（`reconcileMergedTasks`），并不经过正常的状态迁移。导出不要挂在迁移上，改成 `export-corpus` 命令按批次幂等导出，收口时顺手调用一次。

**R5. `PREFLIGHT` 门禁没定口径，FC-5 只防了一个方向。**
FC-5 只拦“改动越界碰到 `compiler/` 等目录”。但反方向同样存在：`compiler/tests` 和 `benchmarks` 里有 **76 个文件 `import std`**，单改 `library/std` 就可能把编译器回归改红。所以 `std_factory` 的 `PREFLIGHT` 必须保留全量 `regress` + `--catalog`，“`std` 快速揭盲门禁”只能加在它前面，不能替代它。另外现在 `ACCEPTING` 每单都在导出副本上跑一次 `regress --full --with-cli`（`gates.ts:6-7`，约 6 分钟），Wave 1A 共 20 单，计划里要写清这笔开销接受与否，或者给 `std` 单单独定一档门禁（需用户确认，不能自行降档）。

**R6. 不要复用 `max_preflight_retries` 表示“揭盲失败续聊”。**
这个字段现在的含义是“主控预检失败，带日志回实施重试”（`state_machine.ts:1263`）。揭盲失败续聊是另一件事，次数要单独控制，也要单独统计，否则 `Heal@k` 和预检重试会混在一起。建议新增 `max_blind_heal_rounds`（默认 1）。

**R7. 写范围守卫要并入现有的单一真值源。**
验收线的写入规则现在只有一份：`accept_rules.ts:26` `ACCEPT_WRITE_RULES`，再由 `renderAcceptWriteRules`（`:134`）同时用于提示词渲染和越界拦截。这是 `T-20261126-orch-acceptance-self-commit` 刻意收成一份的。§4.1 新建一个独立的 `std_write_rules.ts` 会造出第二份。改成同一张按阶段划分的规则表（扩展 `accept_rules.ts`，或把它重构成通用的 `write_rules.ts`），提示词和拦截仍然从同一张表来。

**R8. 前置依赖没列。**
- **`D324`**：§2.2 的 `PREFLIGHT` 写“完整 `.jni` + `.jn` 全包 check & run 全绿”。修复前，用 `.jni` 当入口跑 `check` 根本不检查 `.jn`，用导入模块跑 `run` 也不检查它们的函数体。已排单 `T-20261129-d324-check-scope`，`Orch-Std-3` 必须等它合入，或明确规定 `PREFLIGHT` 以 `.jn` 为入口；
- 上位总计划 §6 三个决策点、`std` 第一阶段计划都还是草案、待用户审阅。本计划的 `impl_matrix` 名单、前缀粒度都依赖它们，要写进 §4.2 的前置条件。

### 二、建议修改

- **S1. 影子矩阵没有功能评测。** `impl_matrix` 只跑了静态自愈环，没说影子模型的终稿要不要跑隐藏测试。不跑的话，各模型的 `Pass@1` 只有“编译通过”这一个口径，横向比较意义有限。建议：影子终稿在隔离副本上揭盲跑一次、只记录结果不回传（如果要比较黑盒修复能力，也给影子模型同样的 1 轮）。
- **S2. 指标口径要先定。** `Pass@1` 要分“静态通过”和“功能通过”；`Heal@k` 的 `k` 只计编译自愈还是包括揭盲续聊；每次调用还要记下温度、种子、模型版本、静态前缀的哈希，不然不同批次之间没法比。另外时序图写“若有错误**/警告**”就继续自愈，会逼模型去压掉合法的警告，建议只有错误触发自愈，警告只记录。
- **S3. 黑盒摘要的字段要具体定，并用实测锁死。** 实测 `jenny run --json`：单行断言的 `name` 是 `<路径>.jni:<行>`，`detail` 是 `蓝图断言不成立 @<路径>:<行>:<列>`，不含期望值；`test` 块的 `name` 是块名，`detail` 是 `assert 失败 @…`。去掉行号之后，多条单行断言就分不出是哪一条。建议改用“断言 #k + 被测函数名”；要不要给调用实参属于泄题程度的取舍，请用户定。FC-3 的单测除了“不含测试源码行”，还要断言摘要里不含 `.jni` 路径和行号。
- **S4. 发到外部 API 等于对外发布。** `openai-chat` 接 DeepSeek、OpenRouter 等第三方端点，会把仓库源码、规范摘录发出去。建议 `batch.json` 加端点白名单，每个第三方端点要用户逐个授权，`validate` 拒绝未授权的端点；本机 Ollama 不受此限制。
- **S5. 成本与限流。** 加每批预算上限、单次调用 `max_tokens`、失败退避重试；时序图写的“并发喂给多个小模型”，对单卡本机 Ollama 不成立，应按端点串行。
- **S6. 设计线和验收线要独立。** `.jni` 和隐藏测试都是设计线写的，验收线如果是同一个模型，盲点也会重合。默认配置用不同模型族（如设计 `agy-design`、验收 `claude-acceptance`），模型相同时 `validate` 给出告警。
- **S7. 第二阶段的类型先别进 Schema。** `WorkflowKind` 里的 `pkg_factory` 留到 `Orch-Pkg-5` 再加；在那之前 `validate` 应拒绝这个值，免得出现“能配置、跑不了”的状态。
- **S8. `Orch-Std-2` 切片太大。** 一单要新建 4 个模块。建议拆成：2a 打包器 + 剥离（纯函数，可以最先做、最好测）；2b 纯对话执行器 + 外部自愈环 + 遥测落盘。
- **S9. `--ai-json` 的结构写得不准。** 实际输出没有 `exitCode` 字段（退出码在进程层面）；诊断分在 `segments[].diagnostics` 和 `pairedDiagnostics` 两处，另有 `errorCount` / `warningCount` / `diagnosticCount`。打包器回传诊断时要把两处合起来，配对 `.jni` 那一侧的诊断也是从 `pairedDiagnostics` 来的。
- **S10. `target_module` 示例要和 `std` 的目录布局对齐。** `library/std` 现在是 `<mod>/mod.jni` + `Tapestry.toml` `[modules]` 登记的布局。示例 `library/std/slice/search` 要说清楚对应哪个文件、`[modules]` 怎么写。`DESIGNING` 会写 `Tapestry.toml`，同一批多单并行时会在这个文件上冲突（本次 `std` 清障两单就在台账、回测清单上撞了冲突），建议批次内串行，或者由起草方预先把模块登记好。
- **S11. 数字要按“目标值（待实测）”写。** “100% 命中前缀缓存”“总输入 4k～7k Tokens”“约 120 行”都是预估。按铁律 7 改成目标值；Ollama 的 KV 缓存只有在同一模型常驻时才会复用。

### 三、核实无误的部分

- `runner_local.ts` 确有 `agy --conversation`（`:63`）和 `claude --resume`（`:74`）两个续聊参数；
- `tools/ledger_seq.ts` 接受 1～3 位大写前缀（`:227`），`AF` 可用；`preflight` 第 7 项覆盖 `docs/ledger/*.md` 全部文件。新台账要沿用现有表格格式，否则 `parseLedgerRows` 认不出来；
- `agy-design`、`agy-acceptance`、`claude-acceptance` 已登记；`api-code` 要按 §2.1 新登记；
- `jenny run` 支持 `--json` 和 `--strict-handles`；`.orchestrator/` 已在 `.gitignore` 里；
- §2.3.2 已经注意到 `D271`（以 `.jn` 为入口会检查配对 `.jni` 的测试区），所以要求自愈环用脱敏版 `.jni`，这个判断是对的。

### 四、对 §6 三个待定点的意见

1. **前缀粒度**：Pilot 的主编码器用完整版 `SKILL.md`（生产单看重首稿通过率），极简语法卡放进影子矩阵当对照组，正好用到你提的“同一模型两组对照”。
2. **首期观察名单**：等总计划 §6 决策 1 和 S4 的外发授权定了再写；本机 Ollama 没有外发问题，可以先定为固定基线。
3. **第二阶段方向**：现在不必定，等 Wave 1A 攒出摩擦数据后再选。

### 五、建议的下一步

1. 按第一节 R1～R8 改出 v3，第二节按需吸收，回填到对应章节；
2. 用户确认 v3 和总计划 §6 后，先起草 `Orch-Std-1`（Schema + 写范围守卫 + 摩擦台账）。它依赖 R7 的方案，不依赖 `D324`，可以和 `D324` 并行；
3. `Orch-Std-3` 开工前确认 `D324` 已合入。
