# T-20261127-formal-a2-pipeline-gates：`tools/formal_check.ts`（含 TLC 双后端）接入 `preflight` / `orchestrator` 与治理文档收口（A2）

- **来自 / 交给：** agy-design（起草）→ agy-code → claude-acceptance（独立验收）
- **执行模式：** **手动单，不走编排**（与 [`T-20261127-orch-prompt-friction`](./T-20261127-orch-prompt-friction.md)、[`T-20261127-orch-fuzz-baseline-replay`](./T-20261127-orch-fuzz-baseline-replay.md) 同一铁律：本单直接改动 `tools/preflight.ts`、`tools/tickets.ts` 与 `tools/orchestrator/` 核心验收/预检状态机，不用编排器跑自己）。
- **所属设计：** [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §4.2～§4.4、§6 切片 **`A2`**、§7 **Q1–Q7** 拍板结论。
- **前置条件：** [`T-20261127-formal-a1-f1-oracle`](./T-20261127-formal-a1-f1-oracle.md)（`A1`）已验收合入 `develop`（`formal/tools/audit_axioms.lean` 与 `formal/vectors/f1_predicates.json` 已入库）。若 [`T-20261127-formal-b1-gc-rc-guard`](./T-20261127-formal-b1-gc-rc-guard.md)（`B1`）已先合入，本单 `X6` 直接在真实 `GcRcGuard.tla` 上实测；若 `B1` 尚未合入，用单测最小夹具 `.tla` 验证 `X6` 与变异杀伤路径。
- **合入时机：** 合入 `develop` 时确认无活跃编排批次停在 `ACCEPTING`；合入后若有后台编排进程，重启或由下次 `run` 加载新代码。
- **分支和起点：** 从 `A1` 合入后的最新 `develop` 建分支 `T-20261127-formal-a2-pipeline-gates`。
- **工作位置：** 独立 worktree，绝不触碰主工作区。
- **结构设计卡：** 需要，写在任务日志开头（先核对触点与持久化结构，无需停单，除非触及下方“需要停下来问”）。
- **落地的提案：** 无。

## 1. 用户已定口径（Q1–Q7 拍板结论，直接执行）

1. **纯 Node 统一入口 `tools/formal_check.ts`（Q1、N4、N6）**：
   - 子命令：`node tools/formal_check.ts check [--mode <all|lean|tla|static>] [--json <out>]`（默认 `check`）与 `node tools/formal_check.ts sync`；零第三方 npm 依赖，严禁引入 Python 脚本，严格兼容 `tools/tsconfig.json`（`erasableSyntaxOnly`）。
   - 六项检查 **`X1`–`X6`**（全部失败关闭）：
     - `X1`（`static`/`lean`/`all`）：剥注释扫描 `formal/**/*.lean`，拦截 `sorry`、`axiom` 声明、`native_decide`；
     - `X2`（`lean`/`all`）：`lake build` 退出码 `0` 且无 `warning:`；
     - `X3`（`lean`/`all`）：`lake exe jenny_proto` 退出码 `0` 且含 `PROBES PASSED`；
     - `X4`（`lean`/`all`）：先扫描 `formal/JennyCore/*.lean` 全部非 `private` `theorem` 名称，校验 100% 已登记于 `formal/tools/audit_axioms.lean`（漏登即失败），再执行 `lake env lean tools/audit_axioms.lean` 校验每条定理依赖公理 $\subseteq \{\text{propext}, \text{Classical.choice}, \text{Quot.sound}\}$（严禁 `sorryAx`、`Lean.ofReduceBool`、`Lean.trustCompiler` 或自定义公理）；
     - `X5`（`lean`/`all`）：比对 `lake exe jenny_proto --dump-f1-vectors` 输出与 `formal/vectors/f1_predicates.json` 逐字节一致；
     - `X6`（`tla`/`all`，当存在 `formal/tla/*.tla` 时执行）：在临时副本驱动 TLC 跑全部基准模型（0 违例）与变异清单（每个撤回变异体必须 100% 触发预期不变量违例，任一存活即判失败）。
2. **TLC 双后端自动探测与失败关闭（Q1、Q3）**：
   - 按序探测：① 原生免 JVM 单文件可执行程序 `tlc`（环境变量 `TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` 中的 `tlc`）；② 本地 JVM + 官方 jar（`java` + `TLA2TOOLS_JAR` 或 `formal/.tools-cache/tla2tools.jar`）；
   - `lean` 模式探查 `lake`（`PATH` 或 `~/.elan/bin`）；当对应模式被触发但工具缺失时，退出码返回 `1` 并打印清晰配置说明，绝不静默跳过返回 `0`。
3. **`preflight.ts` 第 9 项 + `hookPreCommit` 分档（Q2、N7）**：
   - 在 [`tools/preflight.ts`](../../tools/preflight.ts) 新增第 9 项：未触及 `FORMAL_LEAN_PATHS` / `FORMAL_TLA_PATHS` / `FORMAL_VECTOR_PATHS` 时 `SKIP`（0 秒开销）；触及时按命中路径运行 `formal_check.ts check --mode lean|tla|all`（注：`formal/README.md`、`formal/docs/`、`docs/ledger/formal.md`、`compiler/tools/formal_diff.gaps.json` 不触发 `lake`/TLC）；
   - 在 `hookPreCommit()` 中：暂存区触及 `FORMAL_LEAN_PATHS` 仅跑秒级 `--mode static`（`X1`）；暂存区触及 `formal/vectors/*.json` 但未同时暂存任何 `FORMAL_LEAN_PATHS` / `FORMAL_TLA_PATHS` 生成源时，当场拒绝提交并提示修改 `compiler/tools/formal_diff.gaps.json` 或运行 `formal_check.ts sync`。
4. **编排器跨阶段持久化复用（Q2、`R5`）与 `tickets.ts` 识别**：
   - [`tools/tickets.ts`](../../tools/tickets.ts) 的 `IMPL_ARTIFACT_RE` 增补 `formal\/`（排除 `formal/docs/` 或按非规划脚手架识别），使纯 `formal/` 实现提交被正确识别为实施产出；
   - [`tools/orchestrator/types.ts`](../../tools/orchestrator/types.ts)、[`store.ts`](../../tools/orchestrator/store.ts)、[`gates.ts`](../../tools/orchestrator/gates.ts)、[`state_machine.ts`](../../tools/orchestrator/state_machine.ts)、[`prompts.ts`](../../tools/orchestrator/prompts.ts)：`PREFLIGHT` 将 `formal` 检查摘要连同 `headCommit` 持久化至 `TaskRunState.lastPreflightFormal`；`ACCEPTING` 当 `lastPreflightFormal?.headCommit === tip` 时直接复用注入 `AcceptanceFacts.formal`，绝不重复构建，仅当缓存缺失或 `headCommit !== tip`（合并对齐产生新提交）且触及 `formal/` 时才在导出副本跑一次。
5. **治理与流程文档同批收口（Q3、Q4、Q6、Q7、`R3`）**：
   - [`MEMORY.md`](../../MEMORY.md) §1 与 [`formal/README.md`](../../formal/README.md)：将 `formal` 定位更新为“主线派生预言机与高风险协议前置验证线（`E42` + 按触点 `X1`–`X6`）”；
   - [`AGENTS.md`](../../AGENTS.md) §2 规则索引表补一行形式化协同设计入口（严控总体积 `< 8 KB`）；
   - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)：补 `E42` 联动与 `formal_lags` 允许先行条款；
   - [`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md) §7“波次出口核对”：补“`formal_lags` 清零或逐条经用户批准延期”硬门槛；
   - [`docs/design/tools/agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)：同步更新门禁/事实块说明并追加修改日志（遵守该文卷首维护纪律）；
   - 按 **Q3/Q4** 唯一受控例外，在 [`formal/docs/plan/formal_spec_verification_plan.md`](../../formal/docs/plan/formal_spec_verification_plan.md) 与 [`formal/docs/handoff/T-20261111-formal-f4-f5.md`](../../formal/docs/handoff/T-20261111-formal-f4-f5.md) 卷首加一行停止提示（指向 `formal_pipeline_integration_design.md`）。

## 不做什么

- 不改 `compiler/` 下的语义或后端代码，不改语言规范卷。
- 除上述两处一行停止标记外，不改动 `formal/docs/` 其他任何内容。

## 需要停下来问

- `AGENTS.md` 加一行索引后会超过 `8 KB` 上限（需裁剪其他冗余字句时）；
- 现有 `tools/tests/` 单测与第 9 项检查编号存在不兼容硬编码且影响范围超出 `tools/tests/`。

## 完成标准

1. `npm --prefix tools run typecheck` 0 错误；既有与新增 `tools/tests/` 单测全部通过（覆盖：① 未触及 `formal/` 时 0 秒 `SKIP`；② 触及 Lean/TLA+ 时的模式路由与缺工具失败关闭；③ TLC 双后端优先级探测；④ `X4` 漏登非 `private` `theorem` 与 `Lean.ofReduceBool` 拦截；⑤ `lastPreflightFormal` 同提交号复用 vs 新合并提交重跑）。
2. **真实 CLI 与真实 Git 钩子壳脚本验证**（协作规范 §4 第 5 条，缺一不可）：
   - 经真实命令行执行 `node tools/formal_check.ts check --mode lean`（在本机有 `lake` 环境实测通过 `X1`–`X5`）与 `--mode static`；
   - 在临时 git 仓库启用 `git config core.hooksPath <仓库>/tools/githooks`，经真实 `git commit` 命令触发壳脚本验证两条拒绝路径（① 暂存含 `sorry` 的 `.lean` 文件被拒；② 仅暂存手改的 `formal/vectors/f1_predicates.json` 被拒）与一条合法放行路径。
3. 仓库门禁：四个 `*-check` 通过、`cd compiler && node tools/regress.ts` 与 `--catalog` 全绿、`AGENTS.md` 字节数 `< 8192`、新增/修改文档无失效相对链接、`node tools/preflight.ts --task T-20261127-formal-a2-pipeline-gates --base develop` 退出码 `0`。
4. 补全任务日志 `docs/log/tasks/T-20261127-formal-a2-pipeline-gates.md` 并在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`），提交到分支 `T-20261127-formal-a2-pipeline-gates`（不推送），移交 `claude-acceptance` 独立验收。

## 完成情况汇总

- **结论：** 🔎 自检通过，待独立验收（`claude-code` 实施，交 `claude-acceptance`）。
- **分支 / 提交：** `T-20261127-formal-a2-pipeline-gates`（起点 `origin/develop` @ `a031138b`，未推送）：`5fefd318` formal_check.ts 与 audit_axioms.lean 补登；`2e5d8611` preflight 第 9 项、钩子与 tickets；`50fb9677` 编排器形式化事实复用；`54a04086` 治理文档收口；随后 `docs(tasks)` 提交任务日志与本汇总。
- **完成标准实测（详见[任务日志](../log/tasks/T-20261127-formal-a2-pipeline-gates.md) §2）：**
  1. `npm --prefix tools run typecheck` 0 错误；`formal_check_test` 103/103、`preflight_hooks_tickets_test` 157/157、`orchestrator_v1_test` 238/238、`orchestrator_v1_1_test` 163/163、`ledger_seq_test` 14/14，覆盖 ①～⑤。
  2. 真实 CLI：`check --mode lean` 退出码 0（X1–X5 全部通过，X4 191/191、X5 137937 字节一致）；`--mode static` 退出码 0。真实钩子：`mktemp -d` 临时仓库 + `core.hooksPath`，`git commit` ① 含 `sorry` 的 `.lean` 被拒、② 只暂存手改 `f1_predicates.json` 被拒、③ 合法注释改动放行。
  3. 四个 `*-check` 退出码 0；`regress` 42/42、`--catalog` 309/309 一致；`AGENTS.md` 5400 字节；新增 / 修改文档 45 条相对链接 0 失效；`node tools/preflight.ts --task T-20261127-formal-a2-pipeline-gates --base origin/develop` 在 `6b1e6e95` 上退出码 0（第 9 项 `--mode lean` X1–X5 PASS）。
- **与交接单的偏差：**
  - `preflight` 用 `--base origin/develop` 而非 `--base develop`：本机本地 `develop` 停在 `54ec38fb`，不含 A1，以它为基准会把 A1 提交算成本单改动。
  - 同提交复用判定落为 `gates.formalCacheUsable`：`headCommit === tip`，或其后只有编排器 `docs/orchestrator/` 下的 `plan.md` 同步提交且无合并提交（严格相等在编排器下永不命中）；新合并提交仍按触点重跑。理由见任务日志 §1.2 第 1 条，请验收线审。
  - 连带根本修复 A1 既有缺陷 C2：`audit_axioms.lean` 漏登 8 条公开定理、误登结构名 `Slot` 两次。
- **遗留：** X6 待 B1 合入后在真实 `GcRcGuard.tla` 上复跑；`formal/.gitignore` 的 `.tools-cache/` 归 B1；ACCEPTING 导出副本无 `.lake` 需从头构建；其余见任务日志 §3。

## 验收结论

- **结论：** 退回返工
- **验收线 / 对象：** `claude-acceptance` 第 1 轮，验收提交 `07fc41b2`；报告 [`docs/tests/2026-11-28_formal_a2_pipeline_gates_acceptance.md`](../tests/2026-11-28_formal_a2_pipeline_gates_acceptance.md)。
- **阻塞项（major）：** X4 “公开定理 100% 登记”核对用正则识别 `theorem`，漏掉 `open … in theorem`（及 `omit/include/variable … in`）同行写法；实测一条依赖自定义公理、证明 `False` 的未登记公开定理让 `check --mode lean` X1–X5 全过、退出码 0。须改为由 Lean 环境列举公开定理并补测试锁。
- **其他（minor）：** pre-commit 的 X1 不扫 `sorryAx`（第 9 项 X2 兜底）；`formal/README.md` 仍写“185 条”；同提交复用口径放宽未经用户确认，设计 §4.4.1 / Q2 正文未改，须登记待裁定项。
- **合格项：** typecheck 0 错，单测 103 / 157 / 238 / 163 / 14 全过，`regress` 42/42、`--catalog` 309/309，四个 `*-check` 通过，preflight（`--base origin/develop`）退出码 0；X1–X3、X5、X6、缺工具失败关闭、TLC 探测顺序、第 9 项路由与 SKIP、真实钩子拒 / 放路径、编排器复用判定均经撤回变异核对合格。
- **必改清单：** 见报告 §6（返工评估：`local_fix`，非同根因，可自动返工 1 轮）。

## 完成情况汇总（返工 1）

- **结论：** 🔎 自检通过，待独立验收（`claude-code` 实施，交 `claude-acceptance` 第 2 轮）。
- **提交：** `782d827b` X4 改由 Lean 环境列举（新增 `formal/tools/env_audit.lean`）与测试锁；`49449340` 文档同步；随后 `docs(tasks)` 提交任务日志 §4 与本汇总。分支未推送。
- **必修项处置（详见[任务日志](../log/tasks/T-20261127-formal-a2-pipeline-gates.md) §4.1）：**
  1. （major）**根本解决**：X4 的公开定理全集改由 Lean 环境列举（`thmInfo`、非 `private`、非内部名、非结构投影、有声明位置，实测 191 条），`JennyCore.*` 中出现公理常量即失败，全部 6510 个常量的公理闭包按白名单判定，输出缺 `END` 或有未导入的 `.lean` 都判失败。没有扩正则，无临时措施。
  2. （测试锁）`formal_check_test` 新增 19 条，其中真实 Lean 端到端 4 条：`open / omit / include / variable … in theorem` 漏登 → X4 FAIL 并逐条点名；补登后全过；验收 V8 原样复现（注入公理 + `open Nat in theorem acc_judge_hidden : False`）→ X4 FAIL、退出码 1；登记后仍 FAIL。撤回修复（导出副本里把 `runX4` 换回正则版）后 9 条变红。
  3. （minor）`formal/README.md` 条数改为 191（并注明以 X4 实测为准），A1 自检段保留原文并追加更正，指向任务日志 §0.1。
  4. （minor）复用口径放宽：设计修改日志 ④ 标“待用户确认”，任务日志“待裁定项”第 1 条登记；代码未改，等用户裁定。
  5. （建议项）X1 增扫 `sorryAx`，真实钩子实测被拒。
- **提交态实测（代码 HEAD `49449340`）：** typecheck 退出码 0；`formal_check_test` 122/122、`preflight_hooks_tickets_test` 157/157、`orchestrator_v1_test` 238/238、`orchestrator_v1_1_test` 163/163、`ledger_seq_test` 14/14；`check --mode lean` 退出码 0（X4 191/191，常量 6510，无公理常量；X5 137937 字节一致），`--mode static` 退出码 0；真实钩子：`sorry`、`sorryAx`、只手改向量三条被拒，合法注释改动放行；四个 `*-check` 退出码 0；`regress` 42/42、`--catalog` 309/309；`AGENTS.md` 5400 字节；新增 13 条相对链接 0 失效。
- **preflight：** `--base origin/develop`（本地 `develop` 不含 A1）。收口复跑结果见任务日志 §4.6。
- **待用户裁定：** 编排器同提交复用口径放宽（任务日志“待裁定项”第 1 条）。

## 复核结论

- **结论：** 已验收
- **验收线 / 对象：** `claude-acceptance` 第 2 轮（返工 1 复核），验收提交 `14a47465`；报告 [`docs/tests/2026-11-28_formal_a2_pipeline_gates_acceptance_rework1.md`](../tests/2026-11-28_formal_a2_pipeline_gates_acceptance_rework1.md)。
- **第 1 轮 major 处置：** X4 改由 Lean 环境列举（`formal/tools/env_audit.lean`），判为根本解决；`open Nat in theorem` 漏登、宏生成 theorem 漏登、`run_cmd addDecl` 注入公理均实测 X4 FAIL；撤回 X4 判定后单测变红。
- **门禁实测：** typecheck 0 错；单测 122 / 157 / 238 / 163 / 14 全过；`check --mode lean` X1–X5 PASS（X4 191/191、常量 6510，X5 137937 字节一致）；四个 `*-check` 通过；`regress --full` 42/42、`--catalog` 309/309；preflight（`--base origin/develop`）退出码 0。
- **告知（minor，不阻塞）：** ① B1 合入前、未启用钩子时只提交来源不明的 `gc_*.json` 第 9 项判 PASS（`runX6` 早返回在 `unknownVectors` 之前）；② pre-commit static 扫描读工作树而非暂存区；③ `orchestrator_v1_test` 未锁“其间有合并提交不复用”与“本轮无 formal 清旧缓存”两条分支。建议随 B1 或后续小单处理。
- **待用户裁定：** 编排器同提交复用口径放宽（任务日志“待裁定项”第 1 条）。
