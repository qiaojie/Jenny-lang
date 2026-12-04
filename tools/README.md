# `tools/` —— 仓库级研发流程、编排与辅助工具说明

本目录存放 **Jenny 仓库级**的研发流程守卫、多 Agent 编排器、编辑器插件与语料扫描工具，与编译器核心测试/迁移工具（[`compiler/tools/`](../compiler/tools/)，如 `regress.ts`、`fuzz.ts`、`impact_scan.ts`、`docs_audit.ts`）职责分离。

> **零额外第三方依赖**：本目录下所有 TypeScript 工具均直接使用 Node.js（支持类型剥离的 Node v24+）运行，无需在 `tools/` 下安装 `node_modules`；类型检查复用 [`compiler/node_modules`](../compiler/package.json) 中的 `typescript`。

---

## 目录总览

| 路径 | 类型 | 用途 |
| :--- | :--- | :--- |
| [`preflight.ts`](./preflight.ts) | Node/TS CLI | 提交前与验收前统一查漏脚本（9 项机械门禁，第 9 项为形式化门禁），同时提供 Git 钩子规则实现 |
| [`formal_check.ts`](./formal_check.ts) | Node/TS CLI | 形式化验证统一入口：`check` 跑 `X1`–`X6`（Lean 构建 / 探针 / 公理审计 / 向量零漂移，TLA+ 穷举与变异杀伤），`sync` 重新导出 `formal/vectors/` 派生向量（见第 2 节） |
| [`ledger_seq.ts`](./ledger_seq.ts) | Node/TS CLI | 基于远端孤儿分支 `origin/meta/ledger-seq` 的跨机分布式台账连续发号器（CAS 重试、不污染工作区） |
| [`githooks/`](./githooks/) | Bash 壳脚本 | 仓库内 `pre-commit` 与 `commit-msg` 钩子，直接委托给 `preflight.ts` |
| [`tickets.ts`](./tickets.ts) | Node/TS CLI | 只读任务状态总览（扫描交接单、git 分支与排他锁）及 `plan.md` 一致性检查 |
| [`orchestrator.ts`](./orchestrator.ts) | Node/TS CLI | 半自动化异构 Agent 编排器（V1.1）命令行入口 |
| [`orchestrator/`](./orchestrator/) | TS 模块库 | 编排器核心实现（状态机、门禁、本地执行器、后台看门狗、飞书通知、`plan.md` 同步等） |
| [`tests/`](./tests/) | Node/TS 单测 | `preflight` / `githooks` / `tickets`、`formal_check` 与 `orchestrator`（V1 / V1.1）的自动化单测 |
| [`vscode-jenny/`](./vscode-jenny/) | VS Code 扩展 + LSP | `.jni` 文学化蓝图与 `.jn` 源码的语法高亮、实时诊断、蓝图预览与 Python LSP 服务 |
| [`spec_archive_relink.ts`](./spec_archive_relink.ts) | Node/TS CLI | 一次性确定性改链脚本：把历史记录目录里指向现行规范卷的相对链接改指 `docs/design/archive/v0.2-working-specs/specs/`（任务 `T-20261202-spec-archive-v02`；默认只列出，`--write` 才改） |
| [`setup_lean.sh`](./setup_lean.sh) | Bash 安装脚本 | 形式化验证线 Lean 4 轨环境：elan（固定版本，校验 sha256）+ `formal/lean-toolchain` 指定工具链，可选 `--build` 跑 `lake build` 与 `jenny_proto` 探针 |
| [`setup_tla.sh`](./setup_tla.sh) | Bash 安装脚本 | 形式化验证线 TLA+ 轨环境：Java 11+（包管理器或 Temurin JRE 压缩包）+ `tla2tools.jar`（校验 sha256），写 `TLA2TOOLS_JAR`，含 TLC 正反自检 |
| [`v9_corpus_scan.py`](./v9_corpus_scan.py) | Python 3 脚本 | V-9 专项语料静态候选扫描（`S-1`～`S-14`），需人工复判 |
| [`package.json`](./package.json) / [`tsconfig.json`](./tsconfig.json) | 配置文件 | 复用 `compiler/node_modules` 执行 `tools/` TypeScript 严格类型检查 |

---

## 1. 提交前与验收前查漏：`preflight.ts`

统一执行提交态门禁检查（设计见 [`docs/design/tools/agent_orchestrator_design.md`](../docs/design/tools/agent_orchestrator_design.md) §3.1、§3.2、§6.2），在仓库根目录或 `compiler/` 目录下均可执行。

### 基本用法

```bash
node tools/preflight.ts --task <TaskID> [--base <ref>] [--predict <path>] \
  [--skip-impact] [--skip-census] [--impact-filter <子串>]... [--json <out>]
```

| 参数 | 说明 |
| :--- | :--- |
| `--task <TaskID>` | **必填**，任务编号（格式 `T-YYYYMMDD-短名`） |
| `--base <ref>` | 对照基准，默认 `develop`；改动范围按 `merge-base(<base>, HEAD)..HEAD` 计算 |
| `--predict <path>` | `impact_scan` 预测清单 JSON 文件；省略时自动读取任务日志里的 ```` ```json impact-predict ```` 代码块 |
| `--skip-impact` | 跳过第 6 项（`impact_scan` 预测比对） |
| `--skip-census` | 跳过第 8 项（`patch_census` 双目录实跑） |
| `--impact-filter <子串>` | 透传给 `impact_scan --filter`（可重复）；仅用于本地试跑提速，正式验收禁用 |
| `--json <out>` | 将逐项检查结果、`impact_scan` 差异与 `patch_census` 输出写成 JSON 报告；顶层 `formal` 字段为第 9 项摘要（`mode`、`status`、`triggeredBy`、`exitCode`、`checks`、`envMissing`、`durationMs`；`SKIP` 时 `exitCode` 为 `null`、`durationMs` 为 `0`），编排器据此持久化复用 |
| `--hook pre-commit` / `--hook commit-msg <文件>` | 供 [`tools/githooks/`](./githooks/) 调用的钩子入口 |

### 前置条件与 9 项检查

开始前要求工作树为干净的**提交态**（无未提交的已追踪改动，也无未被 `.gitignore` 忽略的未追踪文件；`jenny.code-workspace` 与 `.orchestrator/` 除外）。

| 序号 | 检查项 | 检查内容 |
| :---: | :--- | :--- |
| 1 | **四大真值源零漂移** | 并发运行 `grammar-check`、`diag-check`、`attr-check`、`builtin-check`；改动触及 `tools/**/*.ts`（排除 `vscode-jenny/`）时额外执行 `tools` 类型检查 |
| 2 | **三件套闭环核对** | 核查 `docs/log/tasks/<TaskID>.md` 与 `docs/handoff/<TaskID>.md` 均存在且随本次改动提交；核查交接单末尾存在非空 `## 完成情况汇总`（返工轮须有新一轮汇总）；交接单点名 `D<数字>` 台账项时核查 `docs/ledger/*.md` 是否同步更新（或日志声明“无需更新台账”） |
| 3 | **工作区洁净与防越界** | 拦截 `jenny.code-workspace`、`.orchestrator/`、`library/archive/`，执行 `docs/design/archive/` 归档只读守卫（终态净 diff 加逐提交扫描），扫描私钥与疑似密钥（`JENNY_LARK_SECRET`、AWS/GitHub/Slack/Anthropic Key 等；Lark Webhook 地址受 IP 白名单保护不拦截）；同时逐笔扫描中间提交防止历史泄漏 |
| 4 | **临时措施标记登记** | 扫描非 `.md` 文件新增行中的 `TEMP(...)` 标记：必须是 `T<数字>` 且已登记于 `docs/ledger/*.md` 的“临时措施”表，禁止挂 `D<数字>` |
| 5 | **提交标记格式** | 核查 `merge-base..HEAD` 的非合并提交：主题首行以 `[<已登记 Agent>]` 开头（名单动态读自 [`docs/rules/agent_collaboration.md`](../docs/rules/agent_collaboration.md) §1，拒绝已退役旧名），尾标含一致的 `Agent:` 与本次 `Task:`（`Merge ` 与 `human` 提交跳过） |
| 6 | **`impact_scan` 预测比对** | 改动触及 `compiler/src/`、`library/`、`docs/design/specs/` 或提供预测清单时，在 `git archive` 导出副本上运行 [`compiler/tools/impact_scan.ts`](../compiler/tools/impact_scan.ts)，比对 `expected_new_reject` / `expected_new_accept` / `expected_other_change` |
| 7 | **台账状态轨迹只追加** | 改动触及 `docs/ledger/*.md`（不含 `README.md`）时，确认既有条目未被删除且状态轨迹完整保留基准原文为前缀（卡片模式守卫 `- **状态轨迹**：` 并校验总览与详情编号一致；表格模式守卫末列），跨文件整行/整卡归档放行 |
| 8 | **`patch_census` 自动实跑** | 改动触及 `compiler/` 时，在导出副本上运行 [`docs/tests/patch_census.py`](../docs/tests/patch_census.py)（参数序：当前树在前、基准树在后），校验 7 列合计行非全 0 |
| 9 | **形式化证明与向量同步门禁** | 改动未触及 `formal/` 触发路径时 `SKIP`（不起子进程，0 秒）；触及时以子进程运行 `node tools/formal_check.ts check --mode lean\|tla\|all`，各项结果行原样附上；子进程退出码非 0、报告缺失或无法解析都判失败。触发路径与模式见第 2 节“与 `preflight` / 钩子 / 编排器的衔接” |

此外，若仓库内存在 `docs/orchestrator/batches/*/plan.md`，`preflight` 会在末尾附带调用 `tickets.ts` 检查 `plan.md` 与权威来源的一致性，偏差仅打印 `[WARN]`，不影响退出码。

### 退出码

- **`0`**：全部通过。
- **`1`**：第 1～5、7、9 项有失败（第 9 项含缺 `lake` / TLC），第 8 项工具自身异常，或参数/工作树前置条件不满足。
- **`2`**：仅第 6 项发现预测清单之外的诊断变化（编排器据此直接转入人类决策门，而非普通机械重试）。若机械失败与退出码 2 同时存在，优先返回 `1`。

---

## 2. 形式化验证统一入口：`formal_check.ts`

`formal/` 形式化验证线（Lean 4 轨与 TLA+ 轨）的统一检查与向量同步入口，纯 Node、零第三方依赖、不用 Python；只导入 `node:*`（叶子模块），`preflight.ts` 与编排器都以子进程调用它。权威设计见 [`formal_pipeline_integration_design.md`](../docs/design/tools/formal_pipeline_integration_design.md) §4.2～§4.4 与 §7 Q1–Q7；面向形式化线作者的说明见 [`formal/README.md`](../formal/README.md) §4（两处内容相同，以设计与实现为准）。

### 基本用法

```bash
node tools/formal_check.ts [check] [--mode all|lean|tla|static] [--json <out>] [--root <dir>] [--tlc-timeout <sec>]
node tools/formal_check.ts sync [--mode all|lean|tla] [--root <dir>]
```

| 参数 | 说明 |
| :--- | :--- |
| `check` / `sync` | 子命令，默认 `check`；`sync` 按 `--mode`（默认 `all`，可选 `lean` / `tla`）重新导出派生向量（Lean 向量与/或 `formal/tla/mutations.json` 的 `vectorExports`），导出命令退出码为 `0` 才写文件，缺工具时退出码 `1` |
| `--mode` | `check` 支持 `static`（`X1`）/ `lean`（`X1`–`X5`）/ `tla`（`X6`）/ `all`（默认，`X1`–`X6`）；`sync` 支持 `all`（默认）/ `lean` / `tla` |
| `--json <out>` | 写出报告（`schemaVersion: 1`、`mode`、`exitCode`、`ok`、`envMissing`、`backends`、按模式顺序排列的 `checks`、`durationMs`） |
| `--root <dir>` | 仓库根，默认为脚本所在仓库根（没有 `.git` 的导出副本里也能用） |
| `--tlc-timeout <sec>` | 单次 TLC 运行的超时秒数 |

**退出码只有 `0` 和 `1`**：`0` = 全部通过或按规则跳过；`1` = 有失败、缺工具或用法错误（含未知模式）。没有“缺工具时返回 0”的路径。stdout 每项一行 `[PASS|FAIL|SKIP] X<n> <名称>`，明细缩进 6 个空格，末行是 `formal_check 结果：全部通过` 或 `formal_check 结果：退出码 1：<摘要>`。

### `X1`–`X6`（全部失败关闭）

| 编号 | 检查项 | 判定 |
| :---: | :--- | :--- |
| `X1` | Lean 静态洁净度 | 剥注释（保留换行）后扫描 `formal/**/*.lean`：`sorry`（含 `admit`、直接引用 `sorryAx`）、`axiom` 声明、`native_decide` 判失败并给行号；块注释未闭合判失败 |
| `X2` | Lean 全量构建 | `lake build` 退出码 `0` 且日志无 `warning:` |
| `X3` | Lean 可执行探针 | `lake exe jenny_proto` 退出码 `0` 且含 `PROBES PASSED` |
| `X4` | 公理审计 | 由 Lean 环境列举（`lake env lean tools/env_audit.lean`，输出 `JENNY_X4 MOD/THM/AXIOM/DEP/END` 行，缺 `END` 判失败）：`JennyCore.*` 源码公开定理（`thmInfo`、非 `private`、非内部名、非结构投影、有声明位置）与 `formal/tools/audit_axioms.lean` 一一对应（漏登、重复、非定理名都判失败；正则认不出的 `open … in theorem` 等写法也覆盖），`formal/JennyCore/` 下每个 `.lean` 都须被导入；`JennyCore.*` 出现公理常量（含 `run_cmd` / `addDecl` 注入）即失败，全部常量（含 `private`、未登记者）的公理闭包须在白名单内；`lake env lean tools/audit_axioms.lean` 输出中每条登记定理的公理都在白名单 `propext` / `Classical.choice` / `Quot.sound` 内（白名单判定，能拦住 Lean 4.35 下 `native_decide` 产生的 `<decl>._native.native_decide.ax_*`） |
| `X5` | 派生向量零漂移 | `LEAN_VECTOR_EXPORTS` 登记的导出（`lake exe jenny_proto --dump-f1-vectors` → `formal/vectors/f1_predicates.json`、`--dump-gc-cycle-cases` → `formal/vectors/gc_cycle_audit_cases.json`）与入库文件逐字节一致；`formal/vectors/` 下有未登记文件判失败 |
| `X6` | TLA+ 穷举与撤回变异杀伤 | 有 `formal/tla/*.tla` 时运行（否则 `SKIP`，不探测后端）：基准模型退出码 `0` 且含 `No error has been found`；每个变异体输出须匹配 `Invariant <名> is violated`，任一存活即失败 |

`X2` 失败时 `X3`–`X5` 记失败，原因“前置 X2 未通过，未执行”。

### 环境探测（缺工具失败关闭）

- **`lake`**：先查 `PATH`，再查 `~/.elan/bin`；缺失时提示 `bash tools/setup_lean.sh` 或 `export PATH=$HOME/.elan/bin:$PATH`。
- **TLC 双后端**，按序：① `TLC_BIN`；② `formal/.tools-cache/tlc`（Windows 为 `tlc.exe`）；③ `PATH` 里的 `tlc`；④ `java`（`PATH` → `$JAVA_HOME/bin/java` → `~/.local/share/tla/jre/bin/java`）加 jar（`TLA2TOOLS_JAR` → `formal/.tools-cache/tla2tools.jar` → `~/.local/share/tla/tla2tools.jar`，可用 `bash tools/setup_tla.sh` 安装）。显式设置的 `TLC_BIN` / `TLA2TOOLS_JAR` 无效时直接报错不回退；只有 jar 没有 `java` 算缺失；两者都缺时提示同时给出两条配置路径。
- JVM 后端调用 `java -Xmx<JENNY_TLC_XMX，默认 1g> -XX:+UseParallelGC -cp <jar> tlc2.TLC -workers 1 -metadir <tmp> -config <cfg> <spec>`，原生后端参数相同、无 JVM 前缀。

### `formal/tla/mutations.json`（v1 格式）

```json
{
  "schemaVersion": 1,
  "models": [
    { "spec": "GcRcGuard.tla", "cfg": "GcRcGuard.cfg",
      "mutations": [
        { "id": "M1", "file": "GcRcGuard.tla", "find": "<恰好出现 1 次的精确文本>", "replace": "<替换文本>",
          "expectInvariant": "Inv_X", "note": "可选" }
      ] }
  ],
  "auxiliary": [ { "cfg": "GcRcGuardTrace.cfg", "reason": "轨迹诱捕配置，不作基准运行" } ],
  "vectorExports": [ { "vector": "gc_rc_guard_traces.json", "argv": ["node", "formal/tla/export_traces.ts"] } ]
}
```

`file` 省略时等于该模型的 `spec`；`expectInvariant` 可为字符串或数组，须以独立单词出现在该模型 `cfg` 里；`auxiliary`、`vectorExports` 可省略；路径都相对 `formal/tla/`，`vectorExports` 的 `argv` 从仓库根运行（`"node"` 换成当前 Node），stdout 与 `formal/vectors/<vector>` 逐字节比对。每个 `*.cfg` 必须是模型 `cfg` 或在 `auxiliary` 里；每个模型至少 1 个变异体；变异 `id` 全文件唯一。

### 与 `preflight` / 钩子 / 编排器的衔接

- **触发路径**（`preflight.ts` 导出 `FORMAL_LEAN_PATHS` / `FORMAL_TLA_PATHS` / `FORMAL_VECTOR_PATHS` 与 `classifyFormalPaths` / `formalModeFor`）：
  - Lean：`formal/JennyCore/`、`formal/Main.lean`、`formal/JennyCore.lean`、`formal/lakefile.*`、`formal/lean-toolchain`、`formal/lake-manifest.json`、`formal/tools/`，以及 `formal/` 下其他 `.lean`（`formal/docs/` 除外）；
  - TLA+：`formal/tla/` 下非 `.md` 文件；
  - 向量：按 `LEAN_VECTOR_EXPORTS`（[`tools/lib/formal_vectors.ts`](./lib/formal_vectors.ts)）登记归 Lean，其余归 TLA+；
  - 模式：只命中 Lean 侧 → `lean`，只命中 TLA+ 侧 → `tla`，两侧都命中 → `all`，都没命中 → `skip`；
  - 不触发：`formal/README.md`、`formal/docs/**`、`formal/.gitignore`、`formal/tla/*.md`、`docs/ledger/formal.md`、`compiler/tools/formal_diff.gaps.json`。
- **`preflight` 第 9 项**按上述模式跑 `check --mode <m>`（见第 1 节）；**`pre-commit` 钩子**只跑 `--mode static` 并拒绝单独手改向量（见第 3 节）；**编排器**复用 `PREFLIGHT` 同提交结果（见第 5 节）。
- **派生向量禁止手改**：`formal/vectors/*.json` 只由 `sync` 生成并与生成源同批提交；编译器与向量的差异要豁免时改 `compiler/tools/formal_diff.gaps.json`（`formal_lags` 绑 `FMxx`，见 [`spec_change_sop.md`](../docs/rules/spec_change_sop.md) §3 第 3 步第 5 条）。

---

## 3. 仓库内 Git 钩子：`githooks/`

[`tools/githooks/pre-commit`](./githooks/pre-commit) 与 [`tools/githooks/commit-msg`](./githooks/commit-msg) 均为轻量 Bash 壳脚本，规则完全复用 `tools/preflight.ts`（切到历史旧提交时自动兼容回退至 `compiler/tools/preflight.ts`）。

### 启用方式（本地一次性配置）

```bash
git config core.hooksPath tools/githooks
```

远程会话机的仓库已于 2026-11-26 按用户要求启用（仓库级配置，所有 worktree 共用）；其他机器的克隆需各自执行一次。

### 钩子行为与放行变量

- **`pre-commit`**：
  1. 拦截暂存区中的禁改路径（`jenny.code-workspace`、`.orchestrator/`、`library/archive/`）及新增行中的私钥/疑似密钥；并执行归档只读守卫：`docs/design/archive/` 下已入库文件禁止修改、删除、改名移出，新增只放行到 `HEAD` 里还不存在的子目录（[归档 SOP](../docs/rules/archive_sop.md) §6）；
  2. 暂存区触及 `docs/design/specs/`、`library/builtin/`、`compiler/src/`、`compiler/tests/spec_corpus/` 时，运行四大 `*-check`；
  3. 暂存区触及 `tools/**/*.ts`（不含 `vscode-jenny/`）且存在 `compiler/node_modules/typescript` 时，运行 `tools` 类型检查；
  4. 暂存区含 Lean 源（第 9 项的 Lean 触发路径）时，只跑秒级 `node tools/formal_check.ts check --mode static`（`X1`），失败即拒绝；完整 `X1`–`X6` 留给 `preflight` 第 9 项；
  5. 暂存了 `formal/vectors/` 下的派生向量、却没有同批暂存任何 Lean / TLA+ 生成源时当场拒绝：派生向量禁止直接手改；登记差异豁免请改 `compiler/tools/formal_diff.gaps.json`，改了生成源请运行 `node tools/formal_check.ts sync` 并与生成源同批暂存。
  > 注意：`*-check` 检查的是工作树而非暂存区，使用 `git add -p` 部分暂存时请留意。
- **`commit-msg`**：校验主题前缀 `[<已登记 Agent>]` 及 `Agent:`、`Task: T-YYYYMMDD-短名` 尾标；向归档新子目录新增 / 迁入的提交，主题须是 `docs(archive):`（人工提交同样适用，合并提交除外）。
- **放行与应急跳过**：
  - `JENNY_HUMAN_COMMIT=1 git commit ...`：用户手动提交，跳过 `commit-msg` 校验；
  - `Merge ` 开头的合并提交自动放行；
  - `JENNY_SKIP_HOOKS=1 git commit ...`：应急跳过两个钩子（会打印提示，事后应补跑 `preflight.ts`）。

---

## 4. 任务状态总览：`tickets.ts`

只读扫描所有交接单与本地 git 状态，输出任务进度表并校验批次 `plan.md` 与权威来源的一致性（不修改任何文件）。

### 基本用法

```bash
node tools/tickets.ts [status] [--active-only] [--json] [--base <ref>]
```

| 参数 | 说明 |
| :--- | :--- |
| `status` | 子命令（当前唯一子命令，可省略） |
| `--active-only` | 隐藏“已验收/已关闭”的任务 |
| `--json` | 输出 JSON（含 `tickets` 数组与 `planWarnings` 列表），不打印表格 |
| `--base <ref>` | “是否已合入”的判定基准，默认 `develop`（不存在时依次回退 `origin/develop`、`HEAD`） |

### 权威来源与状态分类

- **数据来源**：
  1. [`docs/handoff/`](../docs/handoff/) 下的 `T-*.md`（标题、`来自 / 交给`、最后出现的 `## 完成情况汇总` 与 `## 验收结论 / 复核结论`）；
  2. git 历史与未合入本地分支中带 `Task: <TaskID>` 尾标的**实施产出提交**（自动过滤仅含交接单或批次规划脚手架 `batch.json`/`plan.md` 的批前立项提交；`formal/` 下的源码改动算实施产出，只改 `formal/docs/` 或 `formal/README.md` 不算）；
  3. `.orchestrator/locks/<TaskID>.lock` 排他锁文件。
- **七类状态**：`实施中`、`待验收`、`已验收待合入`、`退回返工`、`暂停`、`待指派`、`已验收/已关闭`。
- **`plan.md` 一致性**：扫描 `docs/orchestrator/batches/*/plan.md` 的任务总表（`<!-- ORCH:BEGIN:tasks -->` 锚点区块或 `## 2.` 小节的状态列），与权威来源不一致时打印 `[WARN]`，退出码保持 `0`。

---

## 5. 半自动化异构 Agent 编排器：`orchestrator.ts` 与 `orchestrator/`

驱动多任务串行批次（实施线 `agy` + 独立验收线 `claude`），自动维护独立 worktree、主控实测门禁、`plan.md` 两段式同步与飞书通知（详细设计见 [`docs/design/tools/agent_orchestrator_design.md`](../docs/design/tools/agent_orchestrator_design.md) §4～§6 及附录 C）。

### CLI 子命令

在主仓库或任一 worktree 的任意子目录下均可执行：

```bash
# 1. 静态校验批次目录（batch.json 合法性、依赖无环、plan.md 一致性、交接单存在，并对交接单误写 regress --full 发出预警）
node tools/orchestrator.ts validate <batch-id>

# 2. 启动或断点续跑（默认脱离终端后台运行；加 --fg 切前台）
#    后台日志：.orchestrator/logs/<batch-id>/daemon.log
node tools/orchestrator.ts run <batch-id> [--fg]

# 3. 查看进度（不传 <batch-id> 时总览全部活跃批次、后台 PID/心跳及待决策/待合入任务）
node tools/orchestrator.ts status [<batch-id>] [--all]

# 4. 对 BLOCKED_HUMAN 的任务下达人类决策并续跑（--no-run 只回写不续跑，--fg 前台）
node tools/orchestrator.ts decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--fg] [--batch <batch-id>]

# 5. 从最近干净状态重试失败步骤（保留 sessionId 与现场）
node tools/orchestrator.ts retry <task-id> [--no-run] [--fg] [--batch <batch-id>]

# 6. 人工终止任务（加 --cleanup 才删除 worktree 与本地分支）
node tools/orchestrator.ts abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]

# 7. 处理超时宽限中的子进程：立即熔断或延长宽限（默认再延 1800 秒）
node tools/orchestrator.ts timeout <task-id> (--kill | --extend [1800])

# 8. 外部看门狗：巡检 .orchestrator/runtime/*.json，异常按 key 去重发 🔴 飞书告警（健康返回 0，异常返回 2）
node tools/orchestrator.ts watch [--stale-sec 900]
```

看门狗 `crontab` 示例（每 5 分钟巡检一次）：

```cron
*/5 * * * * cd /home/ubuntu/workspace/jenny && node tools/orchestrator.ts watch >> .orchestrator/logs/watch.log 2>&1
```

### 状态机与硬性安全边界

- **9 态主流程**：`PENDING` → `PREPARE` → `[STEP0_IMPL → STEP0_REVIEW]` → `IMPLEMENTING` → `PREFLIGHT` → `ACCEPTING` → `MERGE_GATE` → `READY_TO_MERGE` → `MERGED`（挂起/终态：`BLOCKED_HUMAN`、`ABORTED`）。
- **分支与合并红线（代码层强约束）**：
  - 只允许推送匹配 `/^orch\/T-\d{8}-[a-z0-9-]+$/` 的工作分支，禁止 `--force`；
  - `batch.json` 中 `auto_merge_develop` 与 `auto_push_develop` 在类型层与运行时均强制锁定为 `false`，`develop` / `master` 的合并与推送永远由用户执行。
- **形式化事实复用**：`PREFLIGHT` 把 `preflight` 第 9 项结果连同实测提交号存入 `TaskRunState.lastPreflightFormal`（跨守护进程重启保留）；`ACCEPTING` 时提交号等于待验 `tip`（或其后只有编排器 `docs/orchestrator/` 下的 `plan.md` 同步提交、没有合并提交，见 `gates.formalCacheUsable`）就直接复用，不重跑 `lake build` / TLC；对齐产生新合并提交且改动触及 `formal/` 时才在导出副本补跑一次，未触及记“未跑”。
- **不盲信 LLM 回执**：`PREFLIGHT`、`ACCEPTING` 实测事实（`regress --full`、`--catalog`、`patch_census`、`impact_scan`、新种子 `fuzz`、`probes_script`）与 `MERGE_GATE`（`--no-ff` 预演合并后跑 `regress --full --with-cli`）均由主控直接执行并读退出码。
- **熔断与退回规则**：`PREFLIGHT` 退出码 `2`（预测外影响）直接进决策门；健全性缺陷与返工超限直接 🔴 熔断；超时先进入宽限期发预警等待 `timeout --extend` / `--kill`，超时未操作再保留现场熔断。
- **模型与推理强度**：`batch.json` 的 `defaults` 与任务级 `override` 支持 `impl_model` / `impl_effort` / `accept_model` / `accept_effort`，同时支持合写自动拆参（如 `gemini-4-neon-high`、`opus-high`、`opus-5.5-high`）。
- **通知隐私与签名**：Lark Webhook 地址从 [`docs/rules/agent_collaboration.md`](../docs/rules/agent_collaboration.md) §1 读取；外发卡片自动剥离代码块与 unified diff 并对 Webhook Token 与 `JENNY_LARK_SECRET` 脱敏；若设置环境变量 `JENNY_LARK_SECRET`，请求自动附带 HMAC-SHA256 签名。

### `orchestrator/` 模块架构

| 模块 | 职责 |
| :--- | :--- |
| [`types.ts`](./orchestrator/types.ts) | `BatchSpec` / `TaskSpec` / `BatchState` / `AgentReceipt` / `WorkerRunner` 契约、`batch.json` 校验与模型/推理强度解析 |
| [`state_machine.ts`](./orchestrator/state_machine.ts) | 9 态状态机驱动、开工预检、重试/熔断、验收 worktree 建立与收单（复查 → `ff-only` → 清理）、全局/单批状态格式化与 `decide`/`retry`/`abort` 逻辑 |
| [`accept_rules.ts`](./orchestrator/accept_rules.ts) | 验收线写入规则唯一定义（`ACCEPT_WRITE_RULES` / `checkAcceptanceChange`），供 pre-commit 钩子、编排器收单与验收提示词共用；只依赖 `lib/` 叶子模块与 `ledger_seq.ts`，不反向导入 `preflight.ts` |
| [`../lib/git_exec.ts`](./lib/git_exec.ts)、[`../lib/ledger_rules.ts`](./lib/ledger_rules.ts)、[`../lib/formal_vectors.ts`](./lib/formal_vectors.ts) | 叶子模块：`git` / `repoRootOf` / `showAt`、台账解析与只追加校验、`LEAN_VECTOR_EXPORTS` 向量清单（零依赖，`preflight.ts` / `formal_check.ts` 共用）。带顶层 `await` 的 CLI 入口（`preflight.ts`、`orchestrator.ts`、`formal_check.ts`）不得被其导入闭包反向导入，否则会死锁（V1.1 用例 8g 守卫） |
| [`gates.ts`](./orchestrator/gates.ts) | `PREFLIGHT`、`ACCEPTING` 实测事实采集与 `MERGE_GATE` 预演合并门禁 |
| [`runner_local.ts`](./orchestrator/runner_local.ts) | 本地执行器：独立 worktree 准备、非交互调用 `agy`/`claude`、输出信封解析与 Token/费用遥测、`orch/*` 安全推送 |
| [`store.ts`](./orchestrator/store.ts) | 运行态原子落盘（`.orchestrator/state/`）、排他锁、断点重建、超时控制指令与 fuzz 种子单调分配 |
| [`daemon.ts`](./orchestrator/daemon.ts) | 后台拉起（`detached` + `--fg`）、60 秒心跳、崩溃兜底告警与外部看门狗 `watch` |
| [`plan_sync.ts`](./orchestrator/plan_sync.ts) | 两段式 `plan.md`（锚点区块重写 + 外挂 `runs/`、`issues/`、`decisions/`）同步，与 `tickets.ts` 保持零偏差 |
| [`prompts.ts`](./orchestrator/prompts.ts) | 开工只读预检、第 0 步、实施、验收各阶段提示词与结构化 JSON 回执契约模板 |
| [`notifier_lark.ts`](./orchestrator/notifier_lark.ts) | 飞书卡片渲染（开单/交接/预警/决策/熔断/完成/看门狗）、去源码/diff 清洗、2500 字截断与签名发送 |
| [`redact.ts`](./orchestrator/redact.ts) | 日志、终端与外发载荷的 Lark Webhook Token 及 `JENNY_LARK_SECRET` 脱敏 |

> **运行态与版本控制目录区分**：本地运行态（心跳、锁、状态缓存、后台日志）位于 `.orchestrator/`，已被 `.gitignore` 忽略且受 `preflight` 禁止入库；批次定义与人读记录位于 `docs/orchestrator/batches/<batch-id>/`（含 `batch.json`、`plan.md`、`runs/`、`issues/`、`decisions/`）。

---

## 6. 编辑器支持：`vscode-jenny/`

VS Code 扩展与独立 Language Server（[`vscode-jenny/package.json`](./vscode-jenny/package.json)），为 `.jni`（文学化蓝图，关联为 Markdown + 嵌入式 `jenny` 代码块）与 `.jn` / `.spun.jn` 提供编辑支持。

- **VS Code 扩展（[`extension.js`](./vscode-jenny/extension.js)）**：
  - 语法高亮（[`syntaxes/jenny.tmLanguage.json`](./vscode-jenny/syntaxes/jenny.tmLanguage.json)、[`syntaxes/jenny-markdown.tmLanguage.json`](./vscode-jenny/syntaxes/jenny-markdown.tmLanguage.json)）与蓝图预览样式（[`media/jenny-preview.css`](./vscode-jenny/media/jenny-preview.css)）；
  - 打开/保存文件时调用 `jenny check --ai-json` 输出实时诊断，编辑时防抖刷新快速诊断；
  - 关键字/存储域/内建悬停文档（Hover）、大纲符号（Document Symbols）与 CodeLens；
  - 注册 4 个编辑器命令：
    - `jenny.runExamples`：运行蓝图测试（`jenny run`）
    - `jenny.checkFile`：检查语义、所有权与契约（`jenny check`）
    - `jenny.previewBlueprint`：预览 `.jni` 文学化蓝图
    - `jenny.generateSkeleton`：从 `.jni` 蓝图生成 `.jn` 骨架
- **独立 LSP 服务（[`server/jenny_lsp.py`](./vscode-jenny/server/jenny_lsp.py)）**：
  - 零第三方依赖的 Python 3 标准 JSON-RPC 2.0 语言服务器（`stdio` 通信），供 Neovim / Helix / Zed 等支持 LSP 的编辑器接入；
  - 桥接 `node compiler/src/jenny.ts check <file> --ai-json --allow-vnext` 发布诊断，同时支持 `textDocument/hover` 与 `textDocument/documentSymbol`。

---

## 7. 专项语料扫描：`v9_corpus_scan.py`

面向历史 V-9 专项盘点（见已归档计划 [`docs/plan/archive/v9_corpus_scan_plan.md`](../docs/plan/archive/v9_corpus_scan_plan.md) 与扫描报告 [`docs/tests/2026-10-27_v9_corpus_scan.md`](../docs/tests/2026-10-27_v9_corpus_scan.md)）的静态正则候选扫描脚本。

```bash
python3 -I tools/v9_corpus_scan.py [--item S-4] [--context 3]
```

- 扫描范围：`docs/design/specs/**/*.md`（排除 `archive/` 与 `tests/`）中的 ```` ```jenny ```` 代码块、`benchmarks/seed_10/**/*.{jn,jni}` 与 `library/std/**/*.{jn,jni}`。
- 扫描条目：`S-1`～`S-14`（覆盖 `arena`、`async`/视图跨 `.await`、`gc` 切片、`LocalChannel` / `ThreadLocal` / `FiberLocal` 等模式）。
- **注意**：仅做静态候选命中，每条命中结果均须人工复判。

---

## 8. 类型检查与自动化测试

改动本目录下的 TypeScript 工具后，须执行类型检查与对应单测（这些测试刻意不并入 `compiler/tools/regress.ts`，避免 `compiler/` 反向耦合顶层 `tools/`）：

```bash
# 1. 类型检查（在仓库根执行；需先确保 compiler/ 已安装开发依赖：cd compiler && npm ci；worktree 里 tools/ 没有自己的 node_modules）
node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit

# 一次跑完 tools/tests/ 下全部单测：npm --prefix tools test

# 2. preflight / githooks / tickets 自动化造错单测（约 2～4 分钟；JENNY_PHT_KEEP=1 保留临时目录）
node tools/tests/preflight_hooks_tickets_test.ts

# 3. 编排器 V1 自动化 Mock 单测（全真实 git worktree + 内存通知，不发外网；JENNY_ORCH_KEEP=1 保留临时目录）
node tools/tests/orchestrator_v1_test.ts

# 4. 编排器 V1.1 能力自动化单测（后台运行、watch、全局 status、模型/effort、Token 去重、两段式 plan.md 等）
node tools/tests/orchestrator_v1_1_test.ts

# 5. formal_check 单测（X1 静态扫描、TLC 双后端探测、X4 公理审计（含真实 Lean 端到端：<命令> in theorem 漏登、注入公理）、X6 变异杀伤、命令行；夹具在临时目录现场生成。
#    本机有 lake 时真跑 Lean；没有 java 或 tla2tools.jar 时 X6 组打印 SKIP 与原因）
node tools/tests/formal_check_test.ts
```

---

## 9. 相关工具索引（不在本目录）

- **编译器测试、审计与迁移工具**：[`compiler/tools/`](../compiler/tools/)（含统一回归 `regress.ts`、模糊测试 `fuzz.ts`、健全性矩阵 `soundness_matrix.ts`、影响扫描 `impact_scan.ts`、文档链接审计 `docs_audit.ts` 等）。
- **补丁普查脚本**：[`docs/tests/patch_census.py`](../docs/tests/patch_census.py)（由 `preflight.ts` 第 8 项与 `orchestrator` 门禁自动调用）。
