# T-20261202-orch-wave2-friction：Wave 2 出口流程摩擦收口（提示词、SOP 与 fuzz 审计缺陷分流）

- **来自 / 交给：** claude-code（起草，依据 [Wave 2 出口核对报告](../tests/2026-12-02_wave2_exit_check.md) §9.2 与用户 2026-12-02 确认“补充门禁，优化提示词和 SOP”）→ claude-code（实施）→ `claude-acceptance`（独立验收）
- **执行模式：** **手动单，不走编排**（本单改 `tools/orchestrator/`，与 [`T-20261128-orch-wave1-friction`](./T-20261128-orch-wave1-friction.md) 同一铁律：不用编排器跑改编排器的单）。
- **分支和起点：** 从本文档所在提交的 `develop` 建分支 `T-20261202-orch-wave2-friction`。
- **工作位置：** 独立 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261202-orch-wave2-friction`，不碰主工作区。
- **合入时机：** 编排器后台进程启动时加载 `tools/`。起草时（2026-12-02）`B-20261202-std-prep-frontend` 在 `ACCEPTING` 运行中；本单合入由用户在该批次结束后执行，合入前在任务日志记下当时批次状态。
- **结构设计卡：** 不适用（不改 AST / 编译器；编排器改动局限于事实块解析、重放分流、提示词与一处决策提示）。
- **落地的提案：** 无。
- **姊妹单：** `fuzz` 增 `gc` 与故障注入算子另立 [`T-20261202-fuzz-gc-fault-ops`](./T-20261202-fuzz-gc-fault-ops.md)（设计先行，待用户确认方案），本单不做。

## 背景

Wave 2 出口报告 §9.2 列出 8 组仍未解决的流程摩擦。逐项对照 `develop`（`7cd72aa1`）核实后：

| §9.2 | 主题 | 现状 | 本单 |
| :--- | :--- | :--- | :--- |
| 1 | Bash 工具单条前台命令默认 120 秒超时，与“长命令前台跑完”冲突 | `prompts.ts` `COMMON_RULES` 只写“超时上限不够就拆小”；`runner_local.runAgent` 不设 Agent CLI 超时变量 | 做（第 1 项） |
| 2 | 合并步“跑相关 `*-check`”没给命令 | `promptAcceptMergeConflict` 第 3 步只写“运行相关 `*-check`” | 做（第 2 项） |
| 3 | `impact_scan` 预测在合并基准前写、主控在合并后跑，基准新带入的文件无法预测 | 验收 SOP §2.3 第 3 条“任何未预测变化时立即拦截”；验收提示词只放行“并行单新合入探针” | 做（第 3 项） |
| 4 | 交接单与提示词、工具口径不一致（报告名、`patch_census` T 列） | 起草自查清单没有对应条目 | 做（第 4 项，只改 SOP） |
| 5 | `fuzz_replay.ts` 不处理 `auditDefects`；`fuzz` 没有 `gc` / 故障注入算子 | `gates.ts` 不解析“审计缺陷 N”，审计缺陷让 `fuzz` 退出码 1 时 `factsVerdict` 误报成“R5b 未通过”；重放清单只认 `memory` / `type` | 前半做（第 5 项）；后半另立姊妹单 |
| 6 | 测试环境隔离 | `preflight_hooks_tickets_test.ts` 清 `GIT_CONFIG_*` 已由 `8aeb2226` 解决；“钩子验证从非 `-acc` 分支建克隆”SOP 未写 | 做后半（第 7 项） |
| 7 | 工具小缺口（`formal_check sync --mode lean`、`jenny run` 跑 `.jni` 测试块） | 未动 | 不做，留工具小修单 |
| 8 | 只告知 | — | 不做 |

另：§9.1 第 3 行“决策单原文不在验收 worktree”——`T-20261128-orch-wave1-friction` 已把 `PENDING` / `PREPARE` 阶段的决策单同步进任务 worktree；但 `ACCEPTING` 期间挂起的决策单写在任务 worktree，验收 worktree `orch/<T>-acc` 从更早的提交建立，读不到（`S2.4-2` 实例）。本单做第 6 项。

## 要做什么

### 1. 长命令超时（§9.2 第 1 条）

1. `tools/orchestrator/prompts.ts` `COMMON_RULES` 的后台条改为：可能超过 2 分钟的命令（`regress --full`、`spec_corpus`、`fuzz`、`impact_scan`、`jrt_tests` 等）在 Bash 工具里**显式传超时参数**（毫秒，如 `1200000`）前台等完；万一仍被转入后台，用工具自带的读取输出等它结束，**不要重跑同一条命令、不要手动停掉再跑**；超时上限仍不够才拆小。保留“不用定时续跑 / 子智能体”的禁令。
2. `tools/orchestrator/runner_local.ts` `runAgent`：`opts.cli === "claude"` 时，若环境里没有设，就给子进程补 `BASH_DEFAULT_TIMEOUT_MS=1200000` 与 `BASH_MAX_TIMEOUT_MS=3600000`（已有值不覆盖；其他 CLI 不加）。抽成可单测的纯函数。

### 2. 合并步 `*-check` 命令（§9.2 第 2 条）

`promptAcceptMergeConflict` 第 3 步写出完整命令：`cd compiler && node src/jenny.ts grammar-check && node src/jenny.ts diag-check && node src/jenny.ts attr-check && node src/jenny.ts builtin-check`（与 [规范变更 SOP](../rules/spec_change_sop.md) 一致；实施前核对四个子命令名以 `jenny.ts` 实际为准）。

### 3. `impact_scan` 预测口径（§9.2 第 3 条）

规则统一为：**只有预测外变化才停单；合并基准后由基准新带入的文件（merge-base 之后基准侧新增或改动的语料）受本单预期改动影响而变化的，验收线核实与设计卡意图一致后在报告补记预测、按 `PASS_WITH_NOTES` 放行，不按退回处理**。落三处：

1. `promptAccepting`（`prompts.ts` 事实块异常项那一条）：在“并行单新合入探针”旁并列写明上面这条；
2. [验收 SOP](../rules/acceptance_sop.md) §2.3 第 3 条：把“出现任何未预测变化时立即拦截”改为上面口径（`library/`、`benchmarks/` 与既有规范语料的**预测外**变化仍拦截）；
3. [协作规范](../rules/agent_collaboration.md) §4 起草自查清单新增一条：开闸 / 收紧类交接单写 `impact_scan` 停单条款时写“预测外变化才停单”，不写“出现任何变化就停单”。

### 4. 交接单与工具口径（§9.2 第 4 条）

[协作规范](../rules/agent_collaboration.md) §4 起草自查清单再加一条：
- 编排单的验收报告文件名由编排器决定（`nextAcceptanceReportName`：`<日期>_<任务名>_acceptance[_rework[N]].md`），交接单不另指定；
- 交接单引用工具指标（如 `patch_census` 各列、`impact_scan` 分类）前，先核对工具文件头的口径定义（例：`patch_census` T 列统计的是旁注表，不是台账 `Txx`）。

### 5. `fuzz` 审计缺陷进主控事实与基线重放（§9.2 第 5 条前半）

`compiler/tools/fuzz.ts` 已把 GC 审计缺陷单独成桶：打印“❌ 编译器/运行时 GC 审计缺陷 #N”，汇总行末“审计缺陷 N。”，`defects.json` 带 `auditDefects[]`（`kind: "audit"`，程序**未最小化**，被检查器拒绝的程序也可能触发，如 `D334`），有审计缺陷即退出码 1。编排器侧补齐：

1. **`gates.ts` 事实解析**：从 fuzz 输出解析“审计缺陷 N”，记 `facts.fuzz.auditDefects`（`types.ts` 加字段）；有审计缺陷时缺陷详情块也要带上审计缺陷段。
2. **`fuzz_replay.ts` 支持 `audit`**：
   - `readManifest` 同时读 `auditDefects`（`kind: "audit"`）；
   - `judgeOne` 对 `audit` 照抄 `fuzz.ts evaluate()`：检查器结论为 `accepted` 或 `rejected` 都装载，逐函数 / 逐测试运行，遇 `isGcAuditViolation` 即判复现（`cls: "audit"`）；装载透传 `gcAuditMode`（CLI 加可选 `--gc-audit <mode>`，不给时与主控 fuzz 不带 `--gc-audit` 同口径）；
   - 树没有 `isGcAuditViolation` 导出或 `load` 不接受审计选项时，**只把 `audit` 条判 error**（失败关闭），不连累同清单的内存 / 类型条。
3. **分流**：审计缺陷单独做一次基线重放，结果记 `facts.fuzz.auditTriage`（与健全性缺陷的 `facts.fuzz.triage` 分开，互不影响对方的结论）；`triageFuzzDefects` 按种类参数化，条数核对、失败关闭口径不变。
4. **`factsVerdict`**：
   - 审计缺陷未全部确认为基线既有 → 进 `reworkItems`（**不进 `hardBlockers`**：审计缺陷可来自被拒程序，是否本单引入由验收线结合基线判断），文字写“新种子 fuzz 存在未确认基线既有的 GC 审计缺陷（种子、条数、分流计数）”；
   - 全部基线既有 → 不列异常项（验收线按既有口径查台账登记或引用）；
   - 修正误报：fuzz 非零退出、健全性缺陷 0 / 0 时，只在**审计缺陷也为 0** 时才报“R5b 未通过”；R5b 条件扩为“健全性缺陷或审计缺陷 > 0 且 R5b > 0”。
5. **`renderFacts`**：fuzz 行带“审计缺陷 N”；有 `auditTriage` 时渲染逐条分流证据与处理口径（基线既有：查台账登记，不计 `soundness_defects`；非基线：核实根因，属本单的退回返工）。

### 6. `ACCEPTING` 期间决策单的可见性（§9.1 第 3 行）

`decidedNotesForAccept` 与 `applyDecision` 的 `pendingNotes`：决策单不在验收工作树、但在任务 worktree（`t.worktreePath`）或 `.orchestrator/pending/` 时，给出**绝对路径**（只读参考），不再只写“以上已内联选项结论”。

### 7. 钩子验证克隆分支（§9.2 第 6 条后半）

[验收 SOP](../rules/acceptance_sop.md) §3 工具类盲测注记：钩子实测的临时克隆须从**非 `-acc`** 分支建（`-acc` 分支受验收线可写范围约束，钩子会先按可写范围拒掉，看不到目标报错）；验收 worktree 里需要时用 `git clone --shared -b orch/<TaskID>`。

### 8. 文档同步

若改动影响 [编排设计](../design/tools/agent_orchestrator_design.md) 对应条款（事实块字段、A-gate 分流），按卷首维护纪律补一条简短修改记录。

## 不做什么

- 不改 `compiler/`（`fuzz.ts` 的审计输出与清单格式已够用）、`library/`、规范卷、`AGENTS.md`。
- 不做 `fuzz` 新算子（姊妹单）、§9.2 第 7 条工具小缺口。
- 审计缺陷不升级为硬红线（见第 5.4 项理由；若实施中发现必须升级，停下问用户）。

## 需要停下来问

- 改 `fuzz_replay.ts` 后，现有健全性缺陷重放用例出现结论变化；
- Claude Code 的 `BASH_*_TIMEOUT_MS` 变量在本机 CLI 版本上不生效（实测确认），需要换方案。

## 完成标准

1. **先红后绿单测**（`tools/tests/orchestrator_v1_test.ts`、`orchestrator_v1_1_test.ts`），至少覆盖：
   - fuzz 输出解析出 `auditDefects`；仅审计缺陷、退出码 1 时不再报“R5b 未通过”，而是报审计缺陷异常项且不进 `hardBlockers`；审计缺陷全部基线既有时不列异常项；
   - `fuzz_replay`：清单含 `auditDefects` 能读；审计条在被拒程序上也能判复现；树缺 `isGcAuditViolation` 时审计条 error、内存 / 类型条照常；
   - 审计分流与健全性分流互不影响（健全性全基线 + 审计非基线：无健全性硬红线，有审计返工项）；
   - `runner_local` 超时变量：`claude` 补、其他 CLI 不补、已有值不覆盖；
   - 提示词：`COMMON_RULES` 含显式超时与“不要重跑”；合并步含四条 `*-check` 完整命令；验收提示词含“基准新带入文件补记预测”口径；
   - 决策提示：决策单只在任务 worktree 时给绝对路径。
   - 关键断言做撤回变异确认变红，记进任务日志。
2. **真实入口**：用 `node tools/orchestrator/fuzz_replay.ts --tree <导出副本> --manifest <含 auditDefects 的清单> --json <输出>` 跑一次（清单可用 `fuzz --out` 实际产出，或按格式手写一条已知触发审计违例的程序；若当前树找不到能触发的程序，写明并用单测覆盖）。
3. `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit` 0 错误；`preflight_hooks_tickets_test` 全过；`node tools/preflight.ts --task T-20261202-orch-wave2-friction --base develop` 退出码 0；`node compiler/tools/docs_audit.ts` 失效链接 0。
4. 导出副本 `cd compiler && node tools/regress.ts` 与 `--catalog` 全绿。
5. 任务日志 `docs/log/tasks/T-20261202-orch-wave2-friction.md`（计划、实测、改动清单、修法性质、需留意事项、流程摩擦），本文末“完成情况汇总”写 `🔎 自检通过，待独立验收`。

## 完成后

1. 提交到 `T-20261202-orch-wave2-friction` 分支（主题带 `[claude-code]`，结尾带 `Agent:`、`Task:`、`Co-Authored-By`），**不推送、不合入**。
2. 交 `claude-acceptance` 独立验收；通过后由用户在编排器空闲时合入 `develop`，并在 `docs/plan/todo.md` 勾选本单。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-02
- **结果：** “要做什么”1～8 全部完成：
  - 长命令超时：`claude` 子进程补环境变量，提示词要求显式传超时；
  - 合并步写出四条 `*-check` 命令；
  - `impact_scan`“预测外变化才停单”，提示词、验收 SOP、协作规范三处统一；
  - 报告名、工具口径进起草自查清单；
  - fuzz GC 审计缺陷进事实块并独立做基线重放（`fuzz_replay --kinds audit`），改掉误报“R5b 未通过”；
  - 验收工作树外的决策单给绝对路径并内联原文；
  - 钩子克隆从非 `-acc` 分支建；
  - 编排设计同步。

  修法性质：根本 7 / 补丁 0 / 临时措施 0。
- **提交：** `f68a7e5b`（实现与 SOP），随后 `docs(tasks)` 提交任务日志与本汇总。分支未推送、未合入。
- **验证（提交态实测）：**
  - `tsc` 0 错误；
  - 单测 `v1` 289/289、`v1_1` 217/217、`preflight_hooks_tickets` 168/168；
  - 导出副本 `regress` 45/45、`--catalog` 309/309；`docs_audit` 失效链接 0；
  - 实现前红格：`v1` 15 条、`v1_1` 6 条；撤回变异 6 刀全部精准变红；
  - 真实入口：`D334` 原种子 `538787000` 经 `fuzz --out` 产出 `auditDefects` 1 条，`fuzz_replay --kinds audit` 在真实源码树上复现为 `rejected/audit`，加 `--gc-audit off` 后不复现。
- **没做 / 遗留：** 交接单范围内没有缩减。`BASH_*_TIMEOUT_MS` 在真实 `claude` 会话里是否生效没有实测，请验收线确认（任务日志“需留意事项”第 1 条）。
- **下一步：** 交 `claude-acceptance` 独立验收；通过后由用户在编排器空闲时合入 `develop`，并在 `todo.md` 勾选本单。
- **任务日志：** [`docs/log/tasks/T-20261202-orch-wave2-friction.md`](../log/tasks/T-20261202-orch-wave2-friction.md)

## 验收结论

- **结论：** 已验收
- **验收线和时间：** `claude-acceptance`，2026-12-03；验收对象 `0e6b100c`（试合当前 `develop` `a50183cb` 无冲突）
- **报告：** [`2026-12-03_orch_wave2_friction_acceptance.md`](../tests/2026-12-03_orch_wave2_friction_acceptance.md)
- **实测：** tsc 0；单测 289 / 217 / 168 全过；preflight 全部通过；导出副本 `regress --full` 45 / 45 + E16x、`--catalog` 309 / 309；docs_audit 失效链接 0；留出探针 20 / 20（含真实 fuzz 审计清单两侧重放、真实 `LocalRunner` 子进程环境）；撤回变异 6 刀：锁住 4、等价 1、非关键未锁 1。
- **修法性质：** 根本 7 / 补丁 0 / 临时措施 0（与实施方一致）。
- **请验收线确认项：** `BASH_DEFAULT_TIMEOUT_MS` 在本机 `claude` 2.1.334 上实测生效（设 4 秒时 `sleep 10` 超时，不设时正常完成），口径确认。
- **告知：** `applyDecision` 续跑说明附的决策单路径是相对路径且无测试锁（判非关键，验收线可见性由 `decidedNotesForAccept` 保证）；`D334` 原种子在当前 `develop` 上不再触发（语料变化），台账仍开放。
