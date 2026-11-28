# 异构 Agent 编排器扩展设计开发计划（`std_factory` 三线角色、盲盒沙箱与语料采集）

> **状态**：📋 规划草案（待用户审阅确认）
> **起草日期**：2026-11-28
> **任务单**：[`T-20261128-ai-std-orch-plans`](../handoff/T-20261128-ai-std-orch-plans.md)
> **上位总纲**：[`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md)
> **业务负载**：[`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)
> **基线设计**：[`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)（V1.1.1，代码位于 [`tools/orchestrator.ts`](../../tools/orchestrator.ts) 与 [`tools/orchestrator/`](../../tools/orchestrator/types.ts)）

---

## 1. 现状差距分析与架构兼容原则

### 1.1 现有编排器（V1.1.1）能力与缺口对照

现有 `tools/orchestrator/` 已具备完善的本地独立 worktree 隔离、排他锁、断点续跑、结构化 JSON 回执校验、Native Token/USD 账单去重、两段式人话 `plan.md` 同步与飞书通知能力，但其流程专为**编译器/规范切片（双角色）**定制，直接用于第一阶段 `library/std` 打造与语料采集存在五处结构性缺口：

| 维度 | 现有编译器工作流（V1.1.1） | 阶段一 `std` 打造与语料采集需求 | 扩展方案要点 |
| :--- | :--- | :--- | :--- |
| **角色模型** | 仅 `impl_*`（实施线）+ `accept_*`（验收线）两角色 | **设计线（强）$\rightarrow$ 编码线（廉价快/多模型矩阵）$\rightarrow$ 验收线（强）**三角色哑铃分工 | 扩展 `design_*` 默认与单级配置，可选 `impl_matrix` 横向盲测列表，并支持轻量 API 执行器 |
| **测试可见性** | 实施线运行在完整 Git worktree，可读全仓代码与全部 `.jni` 测试 | 编码线必须处于**物理盲盒**：看不到设计线预埋的 `jenny_test`，也无法通过 `git` 或读 `compiler/tests/` 抄答案 | 新增 `std_sandbox.ts`：构建无 `.git` 投影沙箱，保行号剥离全部 `.jni` 中的 `jenny_test` 围栏 |
| **过程遥测** | 只记录每阶段最终 `AgentReceipt` 与总 Token/耗时，中间编译失败被覆盖丢失 | 必须**逐次**捕获编码线每次 `jenny check / run` 的报错码、草稿快照（尤其 `seq = 1` 首稿）与自愈 diff | 新增 `std_telemetry.ts`：沙箱内注入受监控 `jenny` 包装器，实时追加 `.orchestrator/telemetry/.../attempts.jsonl` |
| **门禁重量** | 每次 `PREFLIGHT` / `ACCEPTING` 跑全量 `regress`、`patch_census`、`impact_scan`、`fuzz.ts`（数分钟级） | 纯 `std` 模块不改编译器源码，需秒级快速门禁（全包 `std` `check` + `run --strict-handles` + 隐藏测试揭盲） | 按 `workflow: "std_factory"` 分流轻量确定性门禁（若任务意外触及 `compiler/` 则自动升级全量门禁） |
| **产出沉淀** | 仅合入代码与验收报告，无训练数据集导出 | 自动产出 SFT / Self-Heal / DPO / Friction 四类标准 JSONL，并支持 AI 语言摩擦台账 `AFxx` | 新增 `export-corpus` 子命令、验收回执 `friction_items` 结构化字段与 `docs/ledger/ai_friction.md` |

### 1.2 两条核心工程铁律

1. **100% 向后兼容现有编译器批次**：`BatchSpec` 新增顶层可选字段 `workflow?: "compiler" | "std_factory"`，缺省值严格为 `"compiler"`。当 `workflow === "compiler"` 时，状态机、门禁、提示词、`accept_rules` 与现有全部测试套件（`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts` 等）行为零变化。
2. **单一设计真值源同步**：按 [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) 卷首维护规则，后续执行编码切片修改编排器状态、回执 Schema 或 CLI 子命令时，必须在同一提交同步更新 `agent_orchestrator_design.md`。

---

## 2. 核心架构设计

### 2.1 `BatchSpec` 与三角色配置 Schema（`tools/orchestrator/types.ts`）

在保留全部既有字段的基础上增量扩展：

```ts
export type WorkflowKind = "compiler" | "std_factory";
export type AgentCli = "agy" | "claude" | "openai-api"; // 新增轻量兼容 OpenAI/Ollama HTTP 执行器

/** 横向盲测附加编码器配置（仅跑沙箱采语料与摩擦，不写回主任务分支） */
export interface ShadowCoderSpec {
  readonly label: string;        // 如 "qwen2.5-coder-3b" / "haiku-4.5-low"
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly api_base_url?: string; // openai-api 专用，如 http://127.0.0.1:11434/v1
  readonly api_key_env?: string;  // 只存环境变量名（如 "DEEPSEEK_API_KEY"），严禁在 batch.json 写明文密钥！
  readonly timeout_sec?: number;
}

export interface BatchDefaults {
  // ... 既有 impl_* / accept_* / max_rework / timeout 字段保持不变 ...
  design_cli?: AgentCli;          // std_factory 默认 "agy" 或 "claude"
  design_agent_id?: string;       // 默认 "agy-design"
  design_model?: string;          // 如 "gemini-4-neon-high" / "opus-high"
  design_effort?: string;
  design_timeout_sec?: number;    // 默认 1800
  /** std_factory 可选：每单主编码器跑完前/后同步盲跑的影子编码器矩阵 */
  impl_matrix?: readonly ShadowCoderSpec[];
}

export interface TaskSpec {
  // ... 既有字段保持不变 ...
  /** std_factory 必填：目标标准库模块干路径（相对仓库根，不含后缀），如 "library/std/slice/search" */
  std_module?: string;
  /** std_factory 可选：DESIGNING 完成后是否挂起等用户审阅 .jni 公共签名再进 IMPLEMENTING（默认 false） */
  confirm_blueprint?: boolean;
  /** 单级覆盖三角色配置 */
  design_cli?: AgentCli;
  design_agent_id?: string;
  design_model?: string;
  design_effort?: string;
  impl_api_base_url?: string;
  impl_api_key_env?: string;
  impl_matrix?: readonly ShadowCoderSpec[];
}
```

> **安全红线**：`batch.json` 入 Git 仓库，因此任何 API Key **只允许填环境变量名 `api_key_env`**（如 `"OPENAI_API_KEY"`），`validateBatchSpec()` 若检测到 `api_key_env` 疑似明文密钥（如以 `sk-` 开头或含非标识符字符）当场报错拒绝，且 `redact.ts` 自动对运行期环境变量值脱敏。

**Agent 标识对齐（遵循 [`agent_collaboration.md`](../rules/agent_collaboration.md) §1）**：
- 设计线直接复用已登记的 `agy-design`（或新增登记 `claude-design`）；
- 编码线使用 `agy` / `claude` 快模型时，按协作规范 §1“换了模型也照用原标识，模型信息由 `Co-Authored-By` 记录”直接复用 `agy-code` / `claude-code`；为支持 `openai-api`（Ollama / DeepSeek / Qwen 等），实施时在 `agent_collaboration.md` §1 正式登记 1 个通用标识 `api-code`（职责：`实施线：标准库与语料编码`）。

---

### 2.2 `std_factory` 扩展状态机（`tools/orchestrator/state_machine.ts`）

`TaskState` 联合类型新增两个仅在 `workflow === "std_factory"` 激活的状态：`DESIGNING` 与 `BLUEPRINT_REVIEW`。

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PREPARE: 依赖满足 & 预检通过
    PREPARE --> DESIGNING: workflow = std_factory
    PREPARE --> STEP0_IMPL: workflow = compiler (原路径不变)

    DESIGNING --> BLUEPRINT_REVIEW: .jni 静态门禁通过 & confirm_blueprint=true
    DESIGNING --> IMPLEMENTING: .jni 静态门禁通过 & confirm_blueprint=false
    BLUEPRINT_REVIEW --> IMPLEMENTING: decide 放行
    BLUEPRINT_REVIEW --> DESIGNING: decide 要求改签名

    IMPLEMENTING --> PREFLIGHT: 盲盒沙箱产出 <mod>.jn 并封包提交
    PREFLIGHT --> IMPLEMENTING: check 失败或撞红隐藏 jenny_test (黑盒摘要自愈，≤ max_preflight_retries)
    PREFLIGHT --> BLOCKED_NEED_HUMAN: 超过自愈上限或编码线报契约矛盾
    PREFLIGHT --> ACCEPTING: 完整 .jni + .jn 全包 check & run 全绿

    ACCEPTING --> MERGED: PASS / PASS_WITH_NOTES (同步导出四类语料 JSONL)
    ACCEPTING --> IMPLEMENTING: REWORK 且 rework_target = IMPLEMENTING (实现缺陷)
    ACCEPTING --> DESIGNING: REWORK 且 rework_target = DESIGNING (.jni 契约设计缺陷)
    ACCEPTING --> BLOCKED_NEED_HUMAN: NEED_HUMAN 或超返工上限
```

#### 各阶段核心执行逻辑：

1. **`DESIGNING`（蓝图契约与基础测试起草）**：
   - **运行环境**：任务 Git worktree（`orch/<TaskID>`），设计线拥有完整仓库视野（可读规范卷、`library/std/CHECKLIST.md`、已有 `std` 模块以保持风格统一）；
   - **可写白名单（`std_write_rules.ts` 强制）**：仅限 `<std_module>.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`、`docs/log/tasks/<TaskID>.md`；**严禁创建或修改任何 `.jn` 实现文件**；
   - **主控确定性门禁**：运行 `node compiler/src/jenny.ts parse <std_module>.jni`（零词法/语法/门禁错误，且必须同时包含非空的 `jenny_decl` 段与至少 1 个 `jenny_test` 段）及 `Tapestry.toml` 清单合法性校验。

2. **`IMPLEMENTING`（物理盲盒沙箱编码与过程遥测）**：
   - **运行环境**：**不**在任务 Git worktree 直接运行编码 Agent，而是由 `std_sandbox.ts` 在 `.orchestrator/sandboxes/<batch>/<task>/main/` 下生成干净盲盒目录；
   - **编码与封包**：编码 Agent 在盲盒内读取 `.agents/skills/jenny-coding/SKILL.md` 与剥离了测试的 `<std_module>.jni`，编写 `<std_module>.jn` 并反复调用盲盒内的 `jenny check` 直至零诊断；若配置了 `impl_matrix`，主控按序/并发为每个影子编码器生成独立盲盒 `<task>/shadow_<label>/` 跑完采集遥测；
   - **主控收单与代提交**：主控校验主盲盒只写入了 `<std_module>.jn`（且未篡改盲盒内 `.jni`），将 `<std_module>.jn` 拷回任务 Git worktree，根据回执与遥测自动补齐任务日志验证节与交接单 `## 完成情况汇总`（从而兼容不擅长复杂 Git 尾标与 Markdown 模板的超轻量编码模型！），以 `[<impl_agent_id>]` 规范格式提交至 `orch/<TaskID>`。

3. **`PREFLIGHT`（揭盲合体与快速 `std` 门禁）**：
   - 在任务 Git worktree 上（此时完整 `<std_module>.jni` 的 `jenny_test` 与盲写出的 `<std_module>.jn` 首次合体！），主控依次运行：
     1. `node tools/preflight.ts --task <TaskID> --base <baseRef> --skip-census --skip-impact`（校验提交尾标、禁改路径、密钥、台账只追加）；
     2. 四项真值源快检（`grammar-check` / `diag-check` / `attr-check` / `builtin-check`）；
     3. 全包 `library/std` 模块检查与执行：遍历 `library/std/Tapestry.toml` 全部模块运行 `jenny check`（要求 0 错误 0 警告）与 `jenny run <std_module>.jni --strict-handles --json`；
   - **揭盲失败自愈协议（防泄题）**：
     - 若 `jenny check` 报配对不匹配（如 `E0107`/`E0108`）或隐藏 `jenny_test` 执行失败：主控解析 `--json` 输出，**只提取失败测试项的名称与运行期 `detail` 摘要（严禁把 `.jni` 中 `jenny_test` 的源码行切出来喂给编码线！）**，写入 `pendingNotes` 打回 `IMPLEMENTING` 再进盲盒自愈（最多 `max_preflight_retries` 轮，默认 `3` 轮），并将本轮揭盲失败精确记入遥测流作为高质量黑盒测试自愈数据；
     - 若编码线核查签名与契约后确认是 `.jni` 蓝图自身前置/后置条件矛盾（无法在合法实现下满足），允许返回 `verdict = "NEED_HUMAN"`（`gate_type = "SPEC_RULING"`），可由用户拍板退回 `DESIGNING` 修正蓝图。

4. **`ACCEPTING`（对抗探针、状态机测试与摩擦归因）**：
   - 主控在验收 worktree（`orch/<TaskID>-acc`）预先跑完 `std` 全包实测事实，并将本次任务主编码器（及影子矩阵）的 **`attempts.jsonl` 压缩摘要表**（总轮数、每轮错误码列表、首稿易错片段 diff）一并注入验收提示词；
   - 验收线职责：
     1. 在 `docs/tests/<日期>_<模块短名>_probes/` 下编写独立留出对抗探针（空输入、极值溢出、别名/重入边界、`--strict-handles` 守卫生命周期，以及容器/编解码器的随机状态序列差分测试）并实跑通过；
     2. 审查 `<std_module>.jn` 代码质量（是否篡改复杂度预期、有无多余深拷贝、有无违规 `@unsafe`）；
     3. 输出结构化 `friction_items` 数组（对编码线出现的每次报错做五向归因），必要时领号追加 `docs/ledger/ai_friction.md`（`AFxx`）或 `docs/ledger/compiler.md`（`Dxxx`）；
     4. 若退回返工，在 `rework_assessment` 中显式指明 `rework_target: "IMPLEMENTING" | "DESIGNING"`。

---

### 2.3 物理防作弊盲盒沙箱设计（`tools/orchestrator/std_sandbox.ts`）

#### 2.3.1 编译器内置 `std` 路径识别约束与目录投影解法
经核查 [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)（第 203–208 行），编译器通过相对自身入口的 `REPO_ROOT/library/std` 真实路径（`STD_REAL`）识别内置标准库包并授予 `STD_PKG_ID = "std"`（影响同包 `import`、孤儿规则与免声明依赖）。同时，沙箱内绝不能出现 `.git`、`compiler/tests/`、`benchmarks/` 或未脱敏的 `library/std/*.jni`。

因此，`buildBlindSandbox()` 构造如下自洽最小目录树：

```text
.orchestrator/sandboxes/<batch-id>/<task-id>/main/   <-- 编码 Agent 的唯一 cwd（无 .git！）
├── AGENTS.md                                        <-- 20 行极简盲盒编码守则（指路 Skill 与 jenny 命令）
├── .agents/skills/jenny-coding/                     <-- 只读复制最新 Skill 与 references/
├── bin/
│   ├── jenny                                        <-- POSIX sh 受监控包装器
│   └── jenny.cmd                                    <-- Windows cmd 受监控包装器
├── compiler/
│   ├── src/                                         <-- 只读挂载（目录软链/junction 或干净拷贝，不含 tests/！）
│   └── node_modules/                                <-- 只读 junction 复用主仓 node_modules
└── library/
    ├── builtin/                                     <-- 只读复制内建蓝图 *.jni
    └── std/                                         <-- 位于 <sandbox>/library/std，自动命中编译器 STD_PKG_ID = "std"！
        ├── Tapestry.toml                            <-- 只读（快照校验哈希）
        ├── <已合入依赖模块>.jni + .jn               <-- 所有 .jni 均经保行号剥离 jenny_test
        ├── <target_mod>.jni                         <-- 本单蓝图（已保行号剥离 jenny_test，记录 SHA-256 防篡改）
        └── <target_mod>.jn                          <-- 编码线唯一允许新建/修改的目标文件（返工轮预填上轮 .jn）
```

> **注意**：为保证 `<sandbox>/compiler/src/module/package.ts` 中 `dirname(fileURLToPath(import.meta.url))` 解析出的 `REPO_ROOT` 指向 `<sandbox>` 而非主仓库（防止符号链接被 `realpath` 穿透回主仓库未脱敏的 `library/std`！），`compiler/src`（仅约百余个 `.ts` 源文件，几毫秒即可拷完）采用**物理干净复制（或硬链接文件）**，仅 `compiler/node_modules` 使用目录软链/Junction！这样 `package.ts` 算出的 `STD_DIR` 100% 落在 `<sandbox>/library/std` 内部，实现零编译器改动的完美物理隔离。

#### 2.3.2 保行号剥离 `jenny_test` 算法（`stripJennyTestPreserveLines`）
`.jni` 是 Markdown 混合文档，包含 ```` ```jenny_decl ```` 与 ```` ```jenny_test ```` 围栏。若直接删除 `jenny_test` 段落，位于其后的 `jenny_decl` 行号会发生偏移，导致预检揭盲与盲盒内诊断行号不一致。
- **算法**：逐行扫描 `.jni`；进入 ```` ```jenny_test ```` 围栏至闭合 ```` ``` ```` 期间（以及专门描述测试用例的末尾章节标题行），将该区间每一行替换为**空字符串 `""`（保留原有的 `\n` 换行符总数不变）**。
- **效果**：① 任何 `jenny_test` 断言代码与测试常量在字节层面彻底消失；② 所有 `jenny_decl` 声明在文件中的行号 `startLine / endLine` 与原文件 **1:1 严格相等**；③ 若一个 `.jni` 被剥离后没有任何 `jenny_decl` 段，沙箱构建直接失败关闭报错。

---

### 2.4 编译器调用遥测与语料导出器（`tools/orchestrator/std_telemetry.ts`）

#### 2.4.1 受监控 `jenny` CLI 包装器机制
沙箱 `PATH` 首项指向 `<sandbox>/bin/`，并注入环境变量 `JENNY_TELEMETRY_LOG`（指向沙箱外主控目录 `.orchestrator/telemetry/<batch>/<task>/<coder_label>/attempts.jsonl`，防 Agent 清空日志）与 `JENNY_SANDBOX_ROOT`。编码 Agent 每次运行 `jenny parse / check / run`（或直接 `node compiler/src/jenny.ts ...`，包装脚本同样提供统一入口并在 `AGENTS.md` 指定使用 `bin/jenny`）：

1. **参数安全拦截**：拦截 `--unchecked`、`grammar-sync`、`diag-sync`、`builtin-sync` 等非编码子命令；
2. **前置快照固化**：在调用编译器前，立刻读取当前 `<target_mod>.jn` 全文，计算 SHA-256，若与上一次不同则将快照写入 `.orchestrator/telemetry/.../snapshots/seq_<NNN>.jn`（**确保 `seq = 1` 原始首稿 100% 落盘留证**）；
3. **双通道采集**：执行真实编译器命令原样向 Agent 返回 stdout / stderr 与退出码；若 Agent 未传 `--ai-json`，后台轻量补采一次进程内/JSON 诊断摘要（仅提取 `errorCount`、`warningCount`、`diagCodes[]`），以原子追加方式写入一行 `AttemptRecord` 到 `attempts.jsonl`：
   ```ts
   export interface AttemptRecord {
     readonly seq: number;
     readonly at: string;
     readonly coderLabel: string;
     readonly phase: "sandbox" | "preflight_unblind";
     readonly subcommand: "parse" | "check" | "run";
     readonly args: readonly string[];
     readonly exitCode: number;
     readonly errorCount: number;
     readonly warningCount: number;
     readonly diagCodes: readonly string[];
     readonly jnSha256: string | null;
     readonly snapshotRelPath: string | null;
     readonly durationMs: number;
   }
   ```
4. **零调用兜底捕获**：即便某个超弱模型一次都没跑 `jenny check` 就直接结束返回，主控在回收盲盒时也会对最终 `<target_mod>.jn` 强制跑一次受监控 `check` 记为 `seq = 1`，绝不漏记。

#### 2.4.2 语料与摩擦报表导出 CLI 子命令
新增编排器子命令：
```bash
node tools/orchestrator.ts export-corpus <batch-id> [--out <dir>] [--only-merged]
```
- 遍历批次中已完成（或全部已跑过编码）的任务，读取分支终稿 `.jni`/`.jn`、`attempts.jsonl`、`snapshots/` 与验收回执中的 `friction_items`，经 `redact()` 脱敏与 AST/文本哈希去重后，自动写出总计划 §4.1 定义的四份标准文件：`sft_blueprint_impl.jsonl`、`traj_self_heal.jsonl`、`pref_dpo_pairs.jsonl`、`friction_events.jsonl`，以及一份人类可读的 Markdown 批次实测汇总表 `batch_ai_metrics.md`（自动算出本批真实的 `Pass@1`、`Heal@1..3`、SHR 幻觉率与 Top 错误码排行）。

---

### 2.5 轻量 HTTP API 执行器（`tools/orchestrator/runner_api.ts`，按需启用）

现有 `runner_local.ts` 支持 `agy` 与 `claude` 两个 CLI。为了让编码线能零门槛接入**本机 Ollama 小模型（如 `qwen2.5-coder:3b`）**或外部兼容 OpenAI Chat Completions 的超低价模型 API（DeepSeek / Qwen / OpenRouter），新增干净解耦的 `runner_api.ts`（约 220 行纯 Node `fetch` 实现，零第三方 npm 依赖）：

- 仅暴露 4 个严格限域在 `<sandbox>` 内的 Function Calling 工具：`read_file(path)`、`write_file(path, content)`（仅放行 `<target_mod>.jn`）、`run_jenny_check()`（直接调受监控 `bin/jenny check <target_mod>.jn --ai-json`）、`finish(summary, human_note, verdict)`；
- 自动统计每轮 `prompt_tokens` / `completion_tokens` 汇入现有 `AgentTelemetry`，账单与 `plan.md` 展示完全复用现有管线；
- 最大交互轮数硬上限（默认 `16` 轮），防小模型死循环烧 Token。

---

### 2.6 阶段写范围守卫（`tools/orchestrator/std_write_rules.ts`）与摩擦台账

1. **`std_write_rules.ts`**：采用与现有 [`accept_rules.ts`](../../tools/orchestrator/accept_rules.ts) 完全一致的纯函数校验架构（供 `pre-commit` 钩子与编排器收单双端复用）：
   - `checkStdDesignPaths(changedFiles, task)`：仅放行 `<std_module>.jni`、`library/std/Tapestry.toml`、`library/std/**/CHECKLIST.md`、`docs/log/tasks/<TaskID>.md`；
   - `checkStdImplPaths(changedFiles, task)`：仅放行 `<std_module>.jn`、`docs/log/tasks/<TaskID>.md`、`docs/handoff/<TaskID>.md`（前文不改写，仅末尾追加汇总）；
   - `accept_rules.ts` 增量放行 `docs/ledger/ai_friction.md`（由 `preflight.ts` 第 7 项统一保障已有条目状态轨迹只追加）。
2. **`docs/ledger/ai_friction.md` 台账建立**：
   - 采用与 [`docs/ledger/compiler.md`](../ledger/compiler.md) 同构的卡片模式（`## 总览` + `## 条目详情` 下的 `### AF<N>` 与 `- **状态轨迹**：`）；
   - 编号前缀 `AF`（占位号 `AF_NEW_1`）：经核查 [`tools/ledger_seq.ts`](../../tools/ledger_seq.ts) 第 63 与 76 行正则（`[A-Z]{1,3}`），**现有分布式发号器已原生支持双字母前缀 `AF`**（`node tools/ledger_seq.ts alloc AF 1` 生成 `AF1`、`AF2`），零改动即获跨机防撞号保护！只需在 [`docs/ledger/README.md`](../ledger/README.md) 登记一行模块台账索引。

---

## 3. 代码触点清单（精确到文件）

| 文件路径 | 变更性质 | 职责说明 |
| :--- | :--- | :--- |
| `tools/orchestrator/types.ts` | 修改 | 新增 `WorkflowKind`、`"openai-api"`、`DESIGNING`/`BLUEPRINT_REVIEW` 状态、`design_*` 与 `impl_matrix` 配置校验、回执可选 `friction_items` 与 `rework_target` 字段 |
| `tools/orchestrator/std_write_rules.ts` | **新建** | `std_factory` 各阶段文件写范围纯函数校验与提示词规则渲染 |
| `tools/orchestrator/std_sandbox.ts` | **新建** | 保行号剥离 `jenny_test`、无 `.git` 盲盒目录构建、`.jni` 防篡改校验与 `.jn` 回收 |
| `tools/orchestrator/std_telemetry.ts` | **新建** | 沙箱 `bin/jenny` 包装脚本生成、`attempts.jsonl` 与首稿快照采集、四类 JSONL 语料与指标报表导出 |
| `tools/orchestrator/runner_api.ts` | **新建** | 零外部依赖 OpenAI/Ollama 兼容 HTTP Tool-Loop 执行器（专供盲盒编码线与影子矩阵） |
| `tools/orchestrator/gates.ts` | 修改 | 新增 `runStdBlueprintGate()` 与 `runStdPreflightGate()` / `computeStdAcceptanceFacts()`（含隐藏测试揭盲黑盒摘要提取） |
| `tools/orchestrator/prompts.ts` | 修改 | 新增 `promptStdDesigning()`、`promptStdBlindImplementing()`、`promptStdAccepting()`（含摩擦五向归因指引） |
| `tools/orchestrator/state_machine.ts` | 修改 | 接入 `workflow === "std_factory"` 状态分支、影子矩阵调度、揭盲打回自愈与合入后自动触发单任务语料归档 |
| `tools/orchestrator/plan_sync.ts` | 修改 | `plan.md` 进度表与附 2 步骤账单兼容展示 `DESIGNING` / `BLUEPRINT_REVIEW` 及本批 `Pass@1` / `Heal@k` 实测简报 |
| `tools/orchestrator.ts` | 修改 | 新增 `export-corpus <batch-id>` 子命令入口与帮助说明 |
| `tools/orchestrator/accept_rules.ts` | 修改 | 允许验收线追加 `docs/ledger/ai_friction.md` |
| `docs/ledger/ai_friction.md` & `docs/ledger/README.md` | **新建** / 修改 | 建立 AI 编码摩擦台账并纳入总索引与 `preflight` 守卫 |
| `docs/rules/agent_collaboration.md` | 修改 | §1 Agent 表登记 `api-code`（及可选 `claude-design`） |
| `docs/design/tools/agent_orchestrator_design.md` | 修改 | 同批同步扩展后的状态机、Schema、盲盒协议与 `export-corpus` 命令文档 |
| `tools/tests/orchestrator_std_factory_test.ts` | **新建** | 全链路单元与集成测试套件 |

---

## 4. 分切片开发与验证计划（4 个可独立验收切片）

严格遵循 [`implementation_sop.md`](../rules/implementation_sop.md)“小步切片、先写测试跑红再实现”与 [`agent_collaboration.md`](../rules/agent_collaboration.md) §4 起草自查清单第 5 条（**工具单必须经真实 CLI 入口实跑验证**）：

### 切片 `Orch-Std-1`：配置 Schema、写范围守卫与 AI 摩擦台账底座
- **范围**：落地 `types.ts` 扩展（`workflow`、`design_*`、`impl_matrix`、回执 `friction_items`/`rework_target`）、`std_write_rules.ts`、`accept_rules.ts` 放行 `ai_friction.md`、新建 `docs/ledger/ai_friction.md` 并在 `docs/ledger/README.md` 与 `agent_collaboration.md` 登记。
- **验证标准**：
  - `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 零错误；
  - 单测覆盖：非法 `std_module` 路径拦截、明文 API Key 拦截、`DESIGNING` 偷写 `.jn` 拦截、`IMPLEMENTING` 篡改 `.jni` 拦截、`workflow: "compiler"` 旧配置 100% 兼容；
  - 真实 CLI 入口验证：`node tools/orchestrator.ts validate` 分别校验 `compiler` 批次与 `std_factory` 样例批次均符合预期。

### 切片 `Orch-Std-2`：物理盲盒沙箱与编译器遥测包装器
- **范围**：落地 `std_sandbox.ts`（`stripJennyTestPreserveLines`、物理复制 `compiler/src` 隔离 `STD_PKG_ID`、零 `.git` 投影）与 `std_telemetry.ts`（`bin/jenny` 跨平台包装脚本、`seq=1` 首稿快照固化、`attempts.jsonl` 记录器）。
- **验证标准**：
  - 单测与真实子进程测试：① 验证剥离 `jenny_test` 后所有 `jenny_decl` 声明的 `SourceSpan` 行号与原文件逐行完全一致；② 验证在沙箱内运行 `import std.mem` 正确命中沙箱内的 `STD_PKG_ID = "std"` 而非穿透至主仓；③ 模拟编码器连续 3 次调用 `bin/jenny check`（第 1 次语法错、第 2 次 `E0201`、第 3 次通过），核验 `attempts.jsonl` 精确记录 3 条且 `snapshots/seq_001.jn` 原样保留第 1 次草稿；④ 验证传入 `--unchecked` 被包装器拒绝。

### 切片 `Orch-Std-3`：三线状态机、快速门禁、API 执行器与语料导出 CLI
- **范围**：落地 `state_machine.ts` 的 `DESIGNING / BLUEPRINT_REVIEW / IMPLEMENTING / PREFLIGHT / ACCEPTING` `std_factory` 分支、`gates.ts` 快速门禁与隐藏测试黑盒摘要打回、`prompts.ts` 三角色提示词、`runner_api.ts`、`plan_sync.ts`、`orchestrator.ts export-corpus` 子命令，并同步更新 `docs/design/tools/agent_orchestrator_design.md`。
- **验证标准**：
  - 既有全部工具测试套件（`orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`、`preflight_hooks_tickets_test.ts`、`ledger_seq_test.ts`、`formal_check_test.ts`）100% 全绿；
  - 新增 `orchestrator_std_factory_test.ts` 全绿：使用桩 Runner 端到端演练 ① 正常一次通过流；② 盲盒 `check` 通过但撞红隐藏 `jenny_test` $\rightarrow$ 黑盒摘要打回（断言提示词中不含隐藏测试源码！）$\rightarrow$ 次轮通过；③ 验收退回 `DESIGNING` vs 退回 `IMPLEMENTING`；④ 影子矩阵多模型遥测并发采集；
  - 真实 CLI 入口验证：实跑 `node tools/orchestrator.ts status` 与 `node tools/orchestrator.ts export-corpus` 验证无顶层循环导入死锁、导出的四份 JSONL 通过 Schema 校验且脱敏干净。

### 切片 `Orch-Std-4`：真实小批试运行（Pilot Batch）
- **范围**：与阶段一前置清障（Phase 1.0）汇合，建立首个真实标准库编排批次 `B-<日期>-std-wave1a-pilot`（包含 `std.cmp` 与 `std.bits` 两张小单），用真实设计线（强模型）、编码线（快模型 + 本机 `qwen2.5-coder:3b` 影子探针）和验收线（强模型）跑完从 `DESIGNING` 到 `MERGED` 及 `export-corpus` 的全闭环。
- **验证标准**：两模块零诊断通过独立验收，产出首份真实提交态 `batch_ai_metrics.md` 与四类语料 JSONL，验证无流程卡点后正式启动 Wave 1A 大规模建设。

---

## 5. 失败关闭防线（Fail-Closed Checklist）

为杜绝自动化流水线出现“泄题虚高指标”或“脏代码混入 `std`”，设计上内置 6 道硬防线：

1. **FC-1（防 `.jni` 无测试空跑）**：`DESIGNING` 门禁强制检查目标 `.jni` 至少含 1 个非空 `jenny_decl` 块和 1 个至少含 1 条可执行语句的 `jenny_test` 块，空壳蓝图直接拒绝进入 `IMPLEMENTING`；
2. **FC-2（防 `jenny_test` 残留泄露）**：`buildBlindSandbox()` 写出盲盒 `.jni` 后，立即调用编译器 `extractSegments()` 反向复查沙箱内所有 `.jni`——只要检出任一 `fenceKind === "jenny_test"` 非空代码段，立即抛错销毁沙箱，绝不启动编码 Agent；
3. **FC-3（防揭盲打回泄露测试源码）**：`PREFLIGHT` 隐藏测试失败生成打回说明时，只读取 `jenny run --json` 的 `{ name, kind, detail }` 字段，并对行号信息做脱敏，单元测试强制断言打回字符串不包含 `jenny_test` 内的特有标识符字面量；
4. **FC-4（防篡改蓝图自证通过）**：主控回收盲盒时比对 `<sandbox>/library/std/<mod>.jni` 的 SHA-256 与投射前摘要，若编码线绕过写规则改动了盲盒内 `.jni`，当场作废本轮产出；
5. **FC-5（防跨出 `std` 逃逸门禁）**：`PREFLIGHT` 与 `ACCEPTING` 检查 `git diff --name-only base..HEAD`，一旦发现改动触及 `compiler/`、`formal/` 或 `docs/design/specs/`，立即自动升级为完整编译器门禁（`regress --full --with-cli` 等）或按越界拦截；
6. **FC-6（防密钥入库与入语料）**：`batch.json` 只许存环境变量名，`export-corpus` 与 `attempts.jsonl` 落盘前一律过 `redact.ts` 脱敏过滤器。

---

## 6. 待用户审阅确认的工程决策点

1. **编码线提交方式**：在 `workflow: "std_factory"` 的 `IMPLEMENTING` 阶段，是由**主控回收盲盒 `<mod>.jn` 后统一在任务 worktree 封包生成规范 Git 提交**（推荐：既保证编码 Agent 100% 接触不到 `.git` 历史防泄题，又让不具备 Git 操作能力的轻量 HTTP API / 本地 3B 模型也能顺畅充当编码线），还是仅对 CLI Agent 要求自行提交？
2. **`confirm_blueprint` 默认开关**：Wave 1A 纯算法与容器模块的 `.jni` 公共 API，默认是由设计线写完过静态门禁后直接进编码线（在最终 `ACCEPTING` 与合入前统一审阅），还是在首批模块默认开启 `confirm_blueprint: true` 先人工看一眼 `.jni` 签名再放行编码？（推荐：Pilot 批与新子域首单开 `confirm_blueprint: true`，常规单默认 `false` 保全自动吞吐。）
3. **`runner_api.ts` 落地优先级**：是否在 `Orch-Std-3` 同批落地轻量 OpenAI/Ollama HTTP 执行器，以便第一批就能把本机 `qwen2.5-coder:3b` 挂入影子盲测矩阵？
