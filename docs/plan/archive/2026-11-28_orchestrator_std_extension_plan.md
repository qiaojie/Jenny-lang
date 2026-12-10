# 异构 Agent 编排器扩展设计开发计划（两阶段角色演进、一次性打包盲盒与语料采集）

> **状态**：📦 **已归档（2026-12-11：第一阶段 `Orch-Std-1` / `2a` / `2b` / `3` / `4` 均已通过独立验收合入，且 `Std-Found-4` 已追加 `frozen_jni` 仅盲写 `.jn` 模式并同步至真值源 [`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)；二期 `Orch-Pkg-5` 保留在 [`todo.md`](../todo.md) 与 [`2026-11-28_ai_model_training_master_plan.md`](../2026-11-28_ai_model_training_master_plan.md) 届时另立专项计划）** *(原定稿态：v3，2026-11-29 吸收 R1～R8 / S1～S11 与 Q1～Q4)*
> **起草 / 修订日期**：2026-11-28 起草；2026-11-29 修订 `v2` → 评审后定稿 `v3`
> **任务单**：[`T-20261128-ai-std-orch-plans`](../../handoff/T-20261128-ai-std-orch-plans.md)、[`T-20261129-orch-two-stage-plan-rev`](../../handoff/T-20261129-orch-two-stage-plan-rev.md)、[`T-20261129-orch-std-plan-v3`](../../handoff/T-20261129-orch-std-plan-v3.md)
> **上位总纲**：[`2026-11-28_ai_model_training_master_plan.md`](../2026-11-28_ai_model_training_master_plan.md)
> **业务负载**：[`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)
> **基线设计**：[`docs/design/tools/agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)（V1.1.1，代码位于 [`tools/orchestrator.ts`](../../../tools/orchestrator.ts) 与 [`tools/orchestrator/`](../../../tools/orchestrator/types.ts)）

---

## 1. 核心设计思想：分阶段角色下放与受限打包上下文

### 1.1 两阶段演进路线（用户 2026-11-29 拍板口径）

为兼顾核心基础设施（`library/std`）的生产级质量与对廉价快速小模型真实编码/设计能力的科学观测，编排器的库构建与语料采集能力按**两个递进阶段**建设和开放：

```mermaid
flowchart LR
    S1["编排器第一阶段（std 打造期 · std_factory）<br/>前沿大模型设计 .jni<br/>→ 廉价小模型一次性打包上下文写 .jn<br/>→ 前沿大模型对抗验收"] --> S2["编排器第二阶段（std 初成后 · 其他库扩展期）<br/>逐步开放廉价小模型自主设计 .jni + 写 .jn<br/>（注入 std/*.jni 索引与包接口图）<br/>→ 前沿大模型双向验收守门"]
```

| 维度 | 编排器第一阶段：`std_factory`（标准库核心打造，本期落地） | 编排器第二阶段：`pkg_factory`（其他库扩展，二期预留） |
| :--- | :--- | :--- |
| **启动时机与目标库** | 随 `v0.3` 标准库建设启动，聚焦 `library/std/` 各核心模块 | `library/std` 初步建立、Skill 与诊断经第一阶段收敛后启动，面向外围库（方向待 Wave 1A 数据积累后选定） |
| **设计线（`.jni` 蓝图）** | **前沿旗舰大模型**（全局视野，把控 `std` 正交契约、`ensures` 后置条件与隐藏测试） | **逐步开放给廉价快速小模型**（或微调模型），根据需求规格书自主拆分模块并编写 `.jni` |
| **编码线（`.jn` 实现）** | **廉价快速小模型**（云端快模型 + 本机 Ollama 小模型影子对比矩阵） | **廉价快速小模型**（独立或跨模块实现 `.jn`） |
| **小模型上下文机制** | **`packed_loop`（一次性打包直喂，预估约 4k–7k Tokens，待实测）**：提示词明确禁止外部文件访问、仓库外空目录执行；若信息缺失不强求完稿，允许直接输出问题点 | **`pkg_packed`（包级蓝图树打包） / `sandbox_agent`（受限包沙箱）**：利用 Jenny **ECC（有效上下文容量）** 优势注入 `std` 相关 `.jni` 摘要 + 本库模块蓝图树 |
| **验收与测试门禁** | **前沿旗舰大模型**（与设计线异构模型族）+ **针对性轻量级测试门禁**（不绑全量编译器 `regress`，轻量测试专案另文规定） | **前沿旗舰大模型 + 针对性模糊/属性测试**（双向验收：既审 `.jn` 实现，更审小模型写的 `.jni` 契约质量） |
| **核心实验观测点** | 剥离目录探索干扰，纯粹观测小模型**按契约写实现**时的语法直觉、五存储域选型、`own`/`mut` 摩擦、打包上下文缺口与 `fixRecipe` 自愈效率 | 观测小模型**用 Jenny 做模块架构与契约建模**（写 `.jni`、组合调用 `std` API、错误分层设计）的能力边界 |
| **沉淀语料增量** | `(.jni -> .jn)` SFT、多轮编译自愈轨迹、实现级 DPO 正负对、上下文缺口与语言摩擦记录 | 新增 **`(需求规格 -> .jni 蓝图设计)` SFT 与契约修订 DPO 对** |

---

### 1.2 为什么第一阶段采用“一次性打包投喂 + 允许诚实上报缺口（`packed_loop`）”？

得益于 Jenny `.jni` 声明与 `.jn` 实现物理分离，单个 `std` 模块编码所需的上下文高度紧凑（以下 Token 规模均为预估目标值，待实测统计）：
- **第 1 层（全批次静态前缀）**：主编码器默认注入完整 [`SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md) + 存储域/内建核心参考（预估约 `3,000 ~ 4,500` Tokens，待实测），影子矩阵可挂仅含 [`jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)（预估约 `1,800` Tokens，待实测）的消融对照组；
- **第 2 层（按 `import` 闭包精确裁剪的上游依赖签名）**：仅提取目标模块实际 `import` 的上游 `.jni` 的说明头与 `jenny_decl` 段（不含 `.jn` 实现、不含无关模块，预估约 `300 ~ 1,200` Tokens，待实测）；
- **第 3 层（本单脱敏蓝图）**：将 `jenny_test` **连同起止围栏行一并置为空行**的目标 `<mod>.jni`（预估约 `400 ~ 1,200` Tokens，待实测）。

采用主控一次性打包直喂 + 外部代跑编译器的设计具备四项关键优势（融合用户 **Q1** 裁定）：
1. **剥离工具调用噪音，聚焦语言本身**：小模型无需自己翻目录找文件或拼装命令行，测出的静态/功能 `Pass@1` 与 `Heal@k` 直接反映 Jenny 语法、契约与诊断的真实友好度；
2. **提示词软约束 + 零门槛兼容全系模型**：无需对 CLI 做繁琐的工具阉割改造——所有 CLI/API 执行器均在仓库外独立空临时目录运行，并在系统提示词首段明确禁止访问任何外部文件；同时兼容完全不支持 Function Calling 的本机 Ollama 小模型与低价 Chat API；
3. **不强求硬凑完稿，鼓励暴露真实缺口（Q1 核心机制）**：若打包上下文遗漏了某项内建签名、上游约定，或 `.jni` 契约存在矛盾/流程摩擦，提示词明确告知小模型**不必硬猜凑代码**，可直接按约定格式输出问题清单（`REPORT_ISSUE`），由主控原样捕获进入摩擦评估，精准定位“到底缺了什么上下文”；
4. **静态前缀高缓存复用潜力與纯净语料**：同一批次内静态前缀逐字节恒定，有利于复用云端 API Prompt Cache 及同一模型常驻内存时的本地 Ollama KV Cache（实际缓存命中率待实测记录）；多轮纯文本对话可零杂质导出为训练轨迹。

---

### 1.3 现有编排器（V1.1.1）兼容与真值源铁律

1. **100% 向后兼容现有编译器批次**：`BatchSpec` 首期新增顶层可选字段 `workflow?: "compiler" | "std_factory"`（缺省 `"compiler"`；二期 `"pkg_factory"` 在 `Orch-Pkg-5` 落地前不在 Schema 放行，`validate` 直接拒绝，对应评审 `S7`）。当 `workflow === "compiler"` 时，状态机、门禁、提示词与现有全部测试套件行为零变化。
2. **写范围守卫保持单一真值源（对应评审 `R7`）**：不另建平行规则文件，直接在现有 [`tools/orchestrator/accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts) 内扩充阶段化写规则表与提示词渲染函数，使 `pre-commit`、主控收单与提示词继续共用唯一定义。
3. **单一设计真值源同步**：执行编码切片修改编排器状态、回执 Schema 或 CLI 子命令时，同一提交同步更新 [`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)。

---

## 2. 第一阶段（`std_factory`）核心架构设计

### 2.1 `BatchSpec` 与三角色配置 Schema（`tools/orchestrator/types.ts`）

```ts
export type WorkflowKind = "compiler" | "std_factory"; // 二期 Orch-Pkg-5 再扩 "pkg_factory"
export type AgentCli = "agy" | "claude" | "openai-chat";
export type SkillPrefixTier = "full_skill" | "syntax_card";

/** 横向盲测附加小模型配置（同一打包上下文盲跑采语料与表现指标，不写回主任务分支） */
export interface ShadowCoderSpec {
  readonly label: string;              // 如 "ollama-qwen2.5-3b-full" / "haiku-4.5-card"
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly prefix_tier?: SkillPrefixTier; // 默认 "full_skill"，可设 "syntax_card" 做同模型消融对照 (Q4)
  readonly api_base_url?: string;      // openai-chat 专用，如 http://127.0.0.1:11434/v1
  readonly api_key_env?: string;       // 只存环境变量名，严禁写明文密钥！
  readonly temperature?: number;       // 默认 0，记录入遥测保证批次间可比 (S2)
  readonly seed?: number;              // 可选采样种子，记录入遥测 (S2)
  readonly max_tokens?: number;        // 单次输出上限，防死循环失控 (S5)
  readonly max_compile_heal_rounds?: number; // 覆盖默认编译自愈轮数
  readonly max_blind_heal_rounds?: number;   // 覆盖默认揭盲续聊轮数
  readonly timeout_sec?: number;
}

export interface BatchDefaults {
  // ... 既有 impl_* / accept_* / max_rework / max_preflight_retries / timeout 字段保持不变 ...
  design_cli?: AgentCli;               // 默认异构配置，如设计用 "agy"，验收用 "claude" (S6)
  design_agent_id?: string;            // 默认 "agy-design"
  design_model?: string;
  design_effort?: string;
  design_timeout_sec?: number;         // 默认 1800
  prefix_tier?: SkillPrefixTier;       // 主编码器前缀粒度，默认 "full_skill" (Q4)
  max_compile_heal_rounds?: number;    // 编译错误（errorCount > 0）自愈上限，默认 3 (R6, S2)
  max_blind_heal_rounds?: number;      // 隐藏测试揭盲失败黑盒续聊上限，默认 1，独立于 max_preflight_retries (R6)
  /** 可选：针对性轻量级 std 测试命令（Q2：具体方案另立文档设计，此处预留可插拔入口） */
  std_test_cmd?: string;
  /** 可选：允许外发的第三方 API 域名白名单（127.0.0.1 / localhost 默认放行；未列出的外部域名由 validate 拦截，S4） */
  allowed_api_hosts?: readonly string[];
  /** 可选：单批次 API 累计费用熔断上限（USD，S5） */
  max_batch_cost_usd?: number;
  impl_temperature?: number;
  impl_max_tokens?: number;
  impl_matrix?: readonly ShadowCoderSpec[];
}

export interface TaskSpec {
  // ... 既有字段保持不变 ...
  /**
   * std_factory 必填：目标模块源文件路径干（相对仓库根，不含 .jni/.jn 后缀），
   * 对齐现行 library/std 目录布局（S10）：如 "library/std/cmp/mod" 对应 library/std/cmp/mod.jni + mod.jn，
   * 或子模块 "library/std/slice/search" 对应 library/std/slice/search.jni + search.jn（由 Tapestry.toml [modules] 登记）。
   */
  target_module?: string;
  /** DESIGNING 完成后是否挂起等人工审阅 .jni 公共签名再进 IMPLEMENTING（默认 false） */
  confirm_blueprint?: boolean;
  std_test_cmd?: string;
  design_cli?: AgentCli;
  design_agent_id?: string;
  design_model?: string;
  design_effort?: string;
  prefix_tier?: SkillPrefixTier;
  impl_api_base_url?: string;
  impl_api_key_env?: string;
  impl_matrix?: readonly ShadowCoderSpec[];
}
```

- **设计线与验收线异构校验（对应评审 `S6`）**：默认推荐设计线与验收线采用不同模型族（如设计 `agy-design`，验收 `claude-acceptance`）；若 `validateBatchSpec()` 检测到同一任务的 `design` 与 `accept` 解析到同一模型族，输出显式 `[WARN]` 提醒盲点重合风险。
- **避免 `Tapestry.toml` 并行冲突（对应评审 `S10`）**：立项起草 `std_factory` 批次时，优先在基准分支预先把本批新增模块路径登记入 `library/std/Tapestry.toml` `[modules]`（或将该批次 `max_parallel` 设为 `1` 串行推进），避免同批多单并行修改 `Tapestry.toml` 撞合并冲突。
- **Agent 标识对齐**：在 [`agent_collaboration.md`](../../rules/agent_collaboration.md) §1 正式登记通用标识 `api-code`（供 `openai-chat` 使用），`agy` / `claude` 继续使用既有已登记标识。

---

### 2.2 `std_factory` 状态机流转（对齐现有 `BLOCKED_HUMAN` 与 `READY_TO_MERGE`，对应评审 `R4`）

`TaskState` 仅新增 `DESIGNING` 与 `BLUEPRINT_REVIEW` 两个状态，其余完全复用现有状态名与收口机制：

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PREPARE: 依赖满足 & 预检通过
    PREPARE --> DESIGNING: workflow = std_factory
    PREPARE --> STEP0_IMPL: workflow = compiler (原路径不变)

    DESIGNING --> BLUEPRINT_REVIEW: .jni 门禁通过 & confirm_blueprint=true
    DESIGNING --> IMPLEMENTING: .jni 门禁通过 & confirm_blueprint=false
    DESIGNING --> BLOCKED_HUMAN: 设计线报 NEED_HUMAN
    BLUEPRINT_REVIEW --> IMPLEMENTING: decide 放行
    BLUEPRINT_REVIEW --> DESIGNING: decide 要求改签名

    IMPLEMENTING --> PREFLIGHT: packed_loop 产出 <mod>.jn 并由主控还原 .jni 后封包提交
    IMPLEMENTING --> BLOCKED_HUMAN: 模型上报 REPORT_ISSUE (缺口/冲突/摩擦) 或未产出可提交代码

    PREFLIGHT --> IMPLEMENTING: 隐藏测试失败且 blindHealUsed < max_blind_heal_rounds (黑盒摘要续聊)
    PREFLIGHT --> BLOCKED_HUMAN: 超过黑盒续聊/预检上限
    PREFLIGHT --> ACCEPTING: 完整 .jni + .jn 检查与针对性轻量测试全绿

    ACCEPTING --> READY_TO_MERGE: PASS / PASS_WITH_NOTES 且未开自动合入或合并有冲突
    ACCEPTING --> MERGED: PASS / PASS_WITH_NOTES 且主工作区干净自动合入本地 develop
    READY_TO_MERGE --> MERGED: 用户手动合入后经 status reconcileMergedTasks 对账收口
    ACCEPTING --> IMPLEMENTING: REWORK 且 rework_target = IMPLEMENTING
    ACCEPTING --> DESIGNING: REWORK 且 rework_target = DESIGNING
    ACCEPTING --> BLOCKED_HUMAN: NEED_HUMAN 或超返工上限
```

---

### 2.3 一次性上下文打包器与 Worktree 原位脱敏自愈环（`context_packer.ts` + `compiler_loop.ts`）

#### 2.3.1 三层上下文组装与连围栏保行号剥离（对应评审 `R1` + 用户 `Q1, Q4`）

1. **静态前缀层（Static System & Skill Layer）**：
   - **行为与诚实上报契约（Q1）**：
     - 明确指令：仅根据本消息内提供的规则、依赖声明与目标 `.jni` 编写配对 `.jn` 实现，**禁止读取、搜索或访问任何外部文件与仓库路径**；
     - **双出口格式（不强求完稿）**：① 正常完稿时输出单个 ```` ```jenny ```` 完整 `.jn` 代码块；② 若发现打包上下文缺失关键依赖/内建信息、存在规范歧义或 `.jni` 前后置契约矛盾，**不要硬猜凑代码**，直接输出单个 ```` ```json report_issue ```` 块（字段：`kind: "CONTEXT_GAP" | "CONTRACT_CONFLICT" | "SPEC_FRICTION"`、`missing_or_conflict: string`、`detail: string`）。
   - **规则前缀分级（Q4）**：`prefix_tier === "full_skill"` 注入完整 `SKILL.md` + 存储域/内建参考卡；`"syntax_card"` 仅注入 `jenny_syntax_card.md`。计算并记录前缀字符串的 `prefixSha256`。
2. **精确依赖层（Reachable Dependency Declarations Layer）**：
   - 解析目标 `<target_mod>.jni` 的 `import` 声明，沿包模块图提取直接引用的上游 `.jni`，经下述同一剥离函数去掉全部测试段后按模块名排序拼接。
3. **连围栏保行号剥离算法（`stripJennyTestPreserveLines`，解决 `R1`）**：
   - 逐行扫描 `.jni`：凡进入 ```` ```jenny_test ```` 起始围栏行、内部所有行、直至闭合 ```` ``` ```` 围栏行，**连同起止围栏标记行一并替换为空字符串 `""`（保留原有的 `\n` 换行符总数不变）**；
   - **双重效果**：① 编译器 `extractSegments()` 扫描脱敏文本返回的 `jenny_test` 段数量严格为 **`0`**（与 FC-2 完全自洽，且不给模型留下“此处曾有测试块”的围栏痕迹）；② 所有 `jenny_decl` 声明在文件中的行号 `startLine / endLine` 与原文件 **1:1 严格一致**。

#### 2.3.2 Worktree 原位临时脱敏编译与多轮自愈环（解决评审 `R2, S1, S2, S3, S5, S9` + 用户 `Q3`）

为彻底避免仓库外临时镜像丢失 `compiler/src/module/package.ts` 基于 `realpath === STD_REAL` 判定的 `STD_PKG_ID = "std"` 包身份（`R2`），自愈环**直接在任务自身的独立 Git worktree（`orch/<TaskID>`）上运行**（编码模型工作在仓库外空临时目录且受禁止访问外部文件约束，不接触该 worktree）：

```mermaid
sequenceDiagram
    participant M as 编排器主控 (Worktree 原位管控)
    participant S as 廉价小模型 (cwd = 仓外空临时目录)
    participant J as 任务 Worktree 内的 jenny.ts (保 STD_PKG_ID="std")

    M->>M: 备份原版 <mod>.jni (记 originalSha)，向 worktree 写入连围栏脱敏版 <mod>.jni
    M->>S: Round 1: 一次性投喂 ContextPack (~4k-7k Tokens 预估)
    alt 模型返回 report_issue (CONTEXT_GAP / CONTRACT_CONFLICT / SPEC_FRICTION)
        M->>M: 还原原版 <mod>.jni，记录问题点至遥测与任务日志，转 BLOCKED_HUMAN (主模型) 或结束该影子模型
    else 模型返回首稿 <mod>.jn 代码块
        M->>M: 固化快照 snapshots/seq_001.jn
        M->>J: 写入 <mod>.jn，执行 jenny check <mod>.jn --ai-json
        J-->>M: 进程退出码 code + JSON { errorCount, warningCount, segments[].diagnostics, pairedDiagnostics }
        loop 仅当 errorCount > 0 且 compileHealUsed < max_compile_heal_rounds (默认 3)
            M->>S: 合并 segments 与 pairedDiagnostics 错误，注入行号源码切片 + code + fixRecipe
            S-->>M: 返回修复版 <mod>.jn (或中途上报 report_issue)
            M->>M: 固化快照 seq_00k.jn 并追加 attempts.jsonl
            M->>J: 再次执行 jenny check <mod>.jn --ai-json
        end
        M->>M: 恢复原版 <mod>.jni 并硬校验 SHA-256 与 git diff 零差异！
    end
```

- **真实 `--ai-json` 诊断合并口径（`S9`）**：进程成败看子进程退出码 `code`；结构化诊断同时合并 JSON 输出中的 `segments[].diagnostics`（当前 `.jn` 段内诊断）与 `pairedDiagnostics`（配对 `.jni` 侧一致性诊断如 `E0107`/`E0108`），提取 `errorCount` 与 `warningCount`。
- **仅错误触发自愈（`S2`）**：只有 `errorCount > 0` 才触发下一轮编译自愈对话；若 `errorCount === 0` 但 `warningCount > 0`，仅在 `attempts.jsonl` 如实记录警告码，**不强迫小模型为了消警告而扭曲代码**（交由后续门禁与验收判断）。
- **揭盲黑盒续聊与摘要格式（`R6, S3` + 用户 `Q3` 拍板）**：
  - 主控还原完整 `<mod>.jni` 后跑 `jenny run <mod>.jni --strict-handles --json`；
  - 若存在未通过项且 `blindHealUsed < max_blind_heal_rounds`（默认 `1`）：主控结合原版 `.jni` `jenny_test` AST 提取失败条目对应的被测顶层函数名，首期按 **`断言 #<序号>（被测函数 <fn_name>）：<fail | fault | violation | leak>`** 格式生成黑盒摘要（**严格抹去 `.jni` 文件路径、行号、列号、具体测试输入实参与期望值**，后续实测几轮后再评估是否调整颗粒度），续接回对话做黑盒逻辑自愈。
- **影子矩阵完整静态+功能评测与单卡串行（`S1, S5`）**：
  - 同一 `api_base_url`（如本机单卡 Ollama）下的模型调用强制**按端点串行排队**（不同云端独立端点可并发），并配 429/5xx 指数退避、`max_tokens` 与批次费用上限 `max_batch_cost_usd`；
  - 每个影子模型的 `seq = 1` 首稿（若静态零错）及自愈终稿，均由主控在原版 `.jni` 下临时置换 `<mod>.jn` 实跑一次 `jenny run --strict-handles --json`（只记结果，跑完立即恢复主编码器 `<mod>.jn`），从而同时产出每个小模型的 **`Static Pass@1`** 与 **`Functional Pass@1`**。

---

### 2.4 针对性轻量级 `std` 测试门禁（用户 `Q2` 拍板口径）

针对评审 `R5` 指出的“全量编译器回归耗时过长（每单 `regress --full --with-cli` 约 6 分钟）”问题，按用户 **Q2** 裁定确立以下边界：

1. **`std_factory` 不捆绑全量编译器回归**：不在单模块 `PREFLIGHT` 或 `ACCEPTING` 中运行耗时的全仓 `compiler/tools/regress.ts`；
2. **双层轻量门禁架构**：
   - **内置基础快检（秒级必跑）**：① `preflight.ts` 基础合规校验（提交尾标、禁改路径、密钥、台账只追加）+ 四项真值源检查；② 目标模块及 `library/std/` 包内可达模块的 `jenny check`（配 `D324` 全闭包检查）与 `jenny run <target_jni> --strict-handles`；
   - **可插拔针对性轻量测试接口（`std_test_cmd`）**：在 `gates.ts` 的 `runStdPreflightGate()` 与 `computeStdAcceptanceFacts()` 中预留标准化命令钩子 `std_test_cmd`（解析退出码与耗时写入主控实测事实块）。具体的标准库针对性轻量级测试与 `jrt` 抽象机计数轨迹记录方案已定稿于独立专项文档 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v2`：功能安全 `C1`～`C4` 守门禁，`C5` `JrtProfiler` `T1/T2` 抽象机参考计数纯记录零拦截、全轮次沉淀纵向演化轨迹）。

---

### 2.5 写范围单一真值源、幂等语料导出与 AI 摩擦台账

1. **扩充 [`tools/orchestrator/accept_rules.ts`](../../../tools/orchestrator/accept_rules.ts)（对应评审 `R7`）**：
   - 保持单一模块管理所有阶段写入白名单：新增 `STD_DESIGN_WRITE_RULES` 与 `renderStdDesignWriteRules()`（仅放行 `<target_module>.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`、`docs/log/tasks/<TaskID>.md`，禁写任何 `.jn`），供 `DESIGNING` 提示词、收单检查与 `pre-commit` 共用；
   - 现有 `ACCEPT_WRITE_RULES` 第 4 条（`docs/ledger/*.md（不含 README.md）` 只许追加）已天然覆盖验收线追加 `docs/ledger/ai_friction.md`，无需重复造表。
2. **幂等语料与指标导出（对应评审 `R4` + 用户 `Q4`）**：
   - `node tools/orchestrator.ts export-corpus <batch-id> [--out benchmarks/corpus/<batch-id>]` 按批次扫描本地遥测与已合入提交，幂等生成 `sft_blueprint_impl.jsonl`、`traj_self_heal.jsonl`、`pref_dpo_pairs.jsonl`、`friction_events.jsonl`（含 `REPORT_ISSUE` 缺口上报记录）与 `batch_ai_metrics.md`（分列 `Static Pass@1`、`Functional Pass@1`、`Compile Heal@k`、`Blind Heal@m`、模型版本/温度/前缀哈希及缓存命中率实测值）；
   - 在 `status` 的 `reconcileMergedTasks` 收口对账及自动合入完成时顺带幂等调用一次，确保手动合入与自动合入均不漏导；小体积精标脱敏金集（`< 20MB`）归档于 `benchmarks/corpus/`，原始快照留 `.orchestrator/`。
3. **AI 语言摩擦台账（`docs/ledger/ai_friction.md`，对应评审 §三）**：
   - 严格沿用现有 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 的卡片式结构（7 列 `## 总览` 表 + `## 条目详情` 下的 `### AF<N>` 与 `- **状态轨迹**：`），确保 `preflight.ts` 第 7 项解析器 100% 原生识别。

---

## 3. 第二阶段演进架构预留（`std` 初成后开放其他库设计 + 实现给小模型）

待第一阶段建成 `library/std` 核心底座、收敛高频摩擦后，通过独立切片 `Orch-Pkg-5` 才将 `"pkg_factory"` 正式加入 Schema 并解锁第二阶段能力：
1. **设计权下放**：交接单仅提供外围库模块的功能需求规格与效果边界；`ContextPacker` 注入 `library/std/**/*.jni` 公共签名摘要 + 同包已定模块蓝图，由廉价小模型自主完成模块 `.jni` 设计与 `.jn` 实现（同样保留 `REPORT_ISSUE` 缺口直报通道）；
2. **契约质量门禁与双向验收**：主控静态核查 `.jni` 非空契约与测试密度，前沿大模型在 `ACCEPTING` 同时审查小模型设计的 `.jni` 契约严密性与 `.jn` 实现质量，沉淀“需求 $\rightarrow$ `.jni` 蓝图设计”SFT 与契约修订 DPO 数据。

---

## 4. 代码触点与分切片实施路线

### 4.1 第一阶段代码触点清单

| 文件路径 | 变更性质 | 职责说明 |
| :--- | :--- | :--- |
| `tools/orchestrator/types.ts` | 修改 | 新增 `"std_factory"`、`"openai-chat"`、`SkillPrefixTier`、`DESIGNING`/`BLUEPRINT_REVIEW` 状态、独立 `max_compile_heal_rounds` / `max_blind_heal_rounds`、外发白名单与成本上限校验、回执 `friction_items` / `rework_target` |
| `tools/orchestrator/accept_rules.ts` | 修改 | 扩充 `STD_DESIGN_WRITE_RULES`、`classifyStdDesignPath` 与 `renderStdDesignWriteRules`（保持写范围单一真值源） |
| `tools/orchestrator/context_packer.ts` | **新建** | 三层上下文包组装、`stripJennyTestPreserveLines()` 连围栏置空剥离、依赖 `jenny_decl` 提取、`--ai-json` 双段诊断合并与黑盒测试失败摘要脱敏格式化 |
| `tools/orchestrator/runner_chat.ts` | **新建** | 零外部依赖 OpenAI/Ollama 纯 Chat 多轮执行器（含按 `api_base_url` 端点串行队列、退避重试、缓存 Token 提取）及 CLI 空临时目录续聊适配 |
| `tools/orchestrator/compiler_loop.ts` | **新建** | Worktree 原位 `.jni` 临时脱敏置换与恢复硬校验、`errorCount > 0` 编译自愈环、`REPORT_ISSUE` 解析、影子矩阵静态+功能双跑评测 |
| `tools/orchestrator/std_telemetry.ts` | **新建** | `attempts.jsonl` 与首稿快照持久化、幂等 `export-corpus` 四类 JSONL 与 `batch_ai_metrics.md` 生成 |
| `tools/orchestrator/gates.ts` & `prompts.ts` | 修改 | `.jni` 蓝图门禁、`std` 基础快检 + 可插拔 `std_test_cmd` 轻量门禁、三角色提示词（含异构评审与五向摩擦归因） |
| `tools/orchestrator/state_machine.ts` & `plan_sync.ts` | 修改 | 接入 `std_factory` 完整状态边（含 `BLOCKED_HUMAN` / `READY_TO_MERGE`）、揭盲续聊、收口对账幂等导出与 `plan.md` 指标简报 |
| `tools/orchestrator.ts` | 修改 | 新增 `export-corpus <batch-id>` CLI 子命令 |
| `docs/ledger/ai_friction.md` & `docs/ledger/README.md` | **新建** / 修改 | 按现行 7 列卡片规范建立 AI 摩擦台账（`AFxx`）并登记总索引 |
| `docs/rules/agent_collaboration.md` | 修改 | §1 Agent 表登记 `api-code` |
| `docs/design/tools/agent_orchestrator_design.md` | 修改 | 同批同步架构设计文档 |
| `tools/tests/orchestrator_std_factory_test.ts` | **新建** | 全链路单元与集成测试套件 |

### 4.2 前置条件与五切片实施顺序（吸收评审 `R8, S8`）

- **前置条件核对**：
  1. 前序 4 项编译器/`jrt` 阻塞项（`D290` + `D320`～`D323`）**已于 2026-11-29 全部验收合入 `develop`**；
  2. 全闭包检查修复单 [`T-20261129-d324-check-scope`](../../handoff/T-20261129-d324-check-scope.md)（`D324`）已派单：`Orch-Std-1`、`Orch-Std-2a`、`Orch-Std-2b` 与其无交叉，**可立即并行开发**；`Orch-Std-3` 开工前确认 `D324` 已合入；
  3. 用户 `Q1`～`Q4` 决策已全部拍板落盘（针对性轻量测试专案可与 `Orch-Std-1`～`2b` 并行起草，在 `Orch-Std-4` 试跑前接入 `std_test_cmd`）。

- **分步切片（拆细原 `Orch-Std-2` 为 `2a` + `2b`）**：
  - **`Orch-Std-1`（Schema、单一真值源写规则与 `ai_friction.md` 台账底座）**：改 `types.ts`、`accept_rules.ts`、建 `ai_friction.md`、登记 `api-code`；实跑 `validate` CLI（含拒绝 `"pkg_factory"`、未授权外部 API 域名拦截、同模型族设计/验收告警）与 `preflight` 台账校验；
  - **`Orch-Std-2a`（纯函数打包器与脱敏/摘要格式化器）**：新建 `context_packer.ts`；单测锁死连围栏置空后 `extractSegments()` 零 `jenny_test` 段、`jenny_decl` 行号 1:1 不变、`--ai-json` 双段诊断合并、黑盒测试摘要零路径/零行号/零源码泄露；
  - **`Orch-Std-2b`（纯对话执行器、Worktree 原位自愈环与遥测落盘）**：新建 `runner_chat.ts`、`compiler_loop.ts`、`std_telemetry.ts`（采集端）；单测覆盖同端点串行队列、`errorCount > 0` 触发自愈而纯警告不重跑、`REPORT_ISSUE` 诚实中止、原位 `.jni` 异常兜底恢复与 SHA-256 一致性断言；
  - **`Orch-Std-3`（状态机合拢、轻量门禁钩子与幂等 `export-corpus` CLI，前置 `D324` 合入）**：改 `state_machine.ts`、`gates.ts`、`prompts.ts`、`plan_sync.ts`、`orchestrator.ts`，同步更新 `agent_orchestrator_design.md`，实跑 `status` / `export-corpus` 真实 CLI 入口；
  - **`Orch-Std-4`（Pilot 试水批）**：选 2 个纯函数模块（预先在 `Tapestry.toml` 登记），以本机 Ollama 小模型 + 选定云端快模型（含 `full_skill` vs `syntax_card` 影子对照）实跑首轮观察，评估 `Q1` 缺口上报与 `Q3/Q4` 参数表现；
  - **`Orch-Pkg-5`（二期扩展，待 `std` 初成后立项）**：解锁 `"pkg_factory"` 与小模型 `.jni` 设计闭环。

---

## 5. 失败关闭防线（Fail-Closed Checklist，v3 闭环版）

1. **FC-1（防空壳蓝图）**：`DESIGNING` 门禁强制检查目标 `.jni` 至少含 1 个非空 `jenny_decl` 段与至少 1 个非空 `jenny_test` 段；
2. **FC-2（防打包残留测试围栏）**：`stripJennyTestPreserveLines()` 连围栏行一并置空；`buildModuleContextPack()` 返回前对整段提示词执行 `extractSegments()` 反向扫描，检出任一 `jenny_test` 段即抛错熔断；
3. **FC-3（防原位脱敏失步与揭盲黑盒泄题）**：`compiler_loop.ts` 用 `try ... finally` 保证任何异常或中断下必定恢复 worktree 原版 `<target_mod>.jni` 并校验 SHA-256 一致；黑盒失败摘要单测强制断言**不含测试源码行、不含 `.jni` 文件路径、不含行列号**；
4. **FC-4（防跨文件污染）**：`packed_loop` 下主控仅将提取到的代码写入 `<target_module>.jn`（或按 `REPORT_ISSUE` 零代码写入直接挂起），CLI 执行器 `cwd` 固定为仓库外新建空临时目录；
5. **FC-5（防跨出 `std` 越界修改）**：`PREFLIGHT` 与 `ACCEPTING` 强制核查 `changedFiles` 仅落在允许的 `library/std/` 与本单文档/台账/探针范围内，触及 `compiler/`、`formal/`、`docs/design/specs/` 直接判越界拦截；
6. **FC-6（防未授权外发与密钥泄露）**：`batch.json` 禁写明文密钥；非本机回环地址的 `openai-chat` 域名须命中 `allowed_api_hosts` 白名单；遥测与导出语料全程过 `redact.ts`。

---

## 6. 已拍板口径汇总（2026-11-29 用户确认）

1. **编码线约束与缺口上报（Q1）**：一次性打包投喂，提示词明确禁止外部文件访问并在仓外空目录运行，不做繁琐 CLI 工具硬阉割；模型遇到上下文缺失或摩擦时无须硬凑完稿，直接输出 `report_issue` 问题清单供后续评估。
2. **测试门禁路线（Q2）**：不捆绑耗时的全量编译器 `regress`；`std_factory` 采用基础快检 + 可插拔针对性轻量测试钩子（`std_test_cmd`），具体轻量级测试方案另立专门文档设计。
3. **黑盒摘要与实验基线（Q3 & Q4）**：首期先按“`断言 #k（被测函数 <fn_name>）：<失败种类>`”、主编码器 `full_skill` + 影子 `syntax_card` 对照、本机 Ollama + 授权快模型基线、精标金集落 `benchmarks/corpus/` 实测几轮，再根据实测数据动态调整。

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

### 六、v3 修订与用户拍板处置对照（agy-code，2026-11-29）

| 评审项 / 决策 | 处置结论与落盘章节 |
| :--- | :--- |
| **R1**（剥离测试与 FC-2 自洽） | 采纳方案 ①：连同 `jenny_test` 起止围栏行一并置为空行，保证 `extractSegments()` 检出 `0` 个 `jenny_test` 段且 `jenny_decl` 行号 1:1 不变（§2.3.1、§5 FC-2）。 |
| **R2**（镜像丢失 `STD_PKG_ID = "std"`） | 采纳推荐：不做仓外镜像拷贝，直接在任务独立 Worktree 原位临时覆写脱敏 `.jni` 跑 `jenny check`，退出前 `try...finally` 恢复原版并硬校验 SHA-256 与 `git diff` 零差异（§2.3.2、§5 FC-3）。 |
| **R3 + 用户 Q1**（编码器文件访问约束与缺口处理） | 按用户 **Q1** 拍板：因上下文已一次性喂入，不对 CLI 工具做硬阉割，改用仓外空临时目录 `cwd` + 提示词明确禁止访问外部文件；若遇上下文缺失或摩擦**不强求硬凑完稿**，允许直接输出 `report_issue` 问题块转 `BLOCKED_HUMAN` 沉淀评估（§1.2、§2.3.1、§5 FC-4）。 |
| **R4**（状态名、流转边与导出时机） | 修正挂起态为 `BLOCKED_HUMAN`，补齐 `ACCEPTING -> READY_TO_MERGE -> MERGED` 与 `IMPLEMENTING -> BLOCKED_HUMAN` 出边；语料导出改为幂等 `export-corpus`，在收口对账时顺带调用（§2.2、§2.5）。 |
| **R5 + 用户 Q2**（回归门禁耗时与口径） | 按用户 **Q2** 拍板：不在 `std_factory` 捆绑耗时全量回归（`regress`）；采用基础快检 + 可插拔 `std_test_cmd` 针对性轻量级测试钩子（具体轻量测试方案另立专门文档设计，不在本计划展开）；FC-5 严禁跨出 `library/std/` 改动编译器/规范（§2.4、§5 FC-5）。 |
| **R6**（揭盲续聊独立计数） | 新增独立字段 `max_blind_heal_rounds`（默认 `1`）与 `blindHealUsed`，不再混用 `max_preflight_retries`（§2.1、§2.3.2）。 |
| **R7**（写范围单一真值源） | 取消独立 `std_write_rules.ts`，直接在现有 `accept_rules.ts` 扩充 `STD_DESIGN_WRITE_RULES` 与渲染函数（§1.3、§2.5、§4.1）。 |
| **R8**（前置依赖明列） | 补齐 `D290`+`D320`～`D323` 已合入、`D324` 前置于 `Orch-Std-3`（`Orch-Std-1/2a/2b` 可与 `D324` 并行）及用户 Q1～Q4 已定口径（§4.2、§6）。 |
| **S1～S11 + 用户 Q3/Q4** | 全数吸收：影子矩阵补揭盲功能 `Pass@1`（`S1`）；仅 `errorCount > 0` 触发自愈、记录温度/种子/前缀哈希（`S2`）；黑盒摘要首期定为“`断言 #k（被测函数 fn）：种类`”且单测锁死零路径/行号泄露（`S3 + Q3`）；加 `allowed_api_hosts` 外发白名单（`S4`）、同端点单卡串行与预算/Token 上限（`S5`）、设计/验收异构告警（`S6`）、首期暂不放行 `"pkg_factory"`（`S7`）、拆细 `Orch-Std-2a/2b`（`S8`）、合并 `--ai-json` 双段诊断（`S9`）、对齐 `library/std` `[modules]` 预登记防冲突（`S10`）、预估数字统一标“待实测”（`S11`）及前缀对照与 `benchmarks/corpus/` 落盘（`Q4`）。 |

