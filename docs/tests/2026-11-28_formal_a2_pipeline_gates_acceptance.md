# T-20261127-formal-a2-pipeline-gates 独立验收报告（第 1 轮）

- **验收线：** claude-acceptance（Claude Code 内置工作流，不走 `tools/orchestrator.ts`；四个视角并行验收，由本报告汇总裁定）
- **验收对象：** `07fc41b2`（分支 `T-20261127-formal-a2-pipeline-gates`，起点 `origin/develop` @ `a031138b`，A1 已含；实现提交 `5fefd318`、`2e5d8611`、`50fb9677`、`54a04086`，日志提交 `6b1e6e95`、`07fc41b2`；相对 merge-base 改 25 个文件，+3138 / −86）
- **实测环境：** 全部在 `git archive 07fc41b2` 的干净导出副本上做（为省构建时间复制了 worktree 的 `formal/.lake`；另有视角在不带 `.lake` 的副本上从零构建复核）；worktree 未改动。TLC 用 JVM 后端（`tla2tools.jar`），本机无原生 `tlc`；B1 未合入，X6 用最小夹具 `formal/tla/Rc.tla` 验证。
- **基准说明：** 本地 `develop`（`54ec38fb`）不含 A1，`preflight --base` 一律用 `origin/develop`（验收时为 `27cc7570`；`git merge-tree origin/develop HEAD` 无冲突）。
- **结论：退回返工**（1 个 major：X4 “公开定理 100% 登记”核对可被 `<命令> in theorem …` 写法绕过，未登记的定理不进 `#print axioms` 审计，一条依赖自定义公理、证明 `False` 的公开定理可让 X1–X5 全过、退出码 0；门禁未做到失败关闭。其余检查经撤回变异核对合格。）

## 1. 门禁实测

| 项目 | 结果 | 来源 |
| :--- | :--- | :--- |
| `npm --prefix tools run typecheck` | 退出码 0 | 四个视角各自在导出副本复跑（`compiler/node_modules` 软链） |
| `formal_check_test` | 103 / 103（无 `.lake` 副本 101 通过 + 2 条 SKIP） | 结论人本人在带 `.lake` 的导出副本复跑 103/103 |
| `preflight_hooks_tickets_test` | 157 / 157（无 `compiler/node_modules` 时 154 通过、3 条类型检查用例走跳过分支） | preflight-hook、orchestrator、docs-governance 视角 |
| `orchestrator_v1_test` / `orchestrator_v1_1_test` / `ledger_seq_test` | 238 / 238、163 / 163、14 / 14 | orchestrator、docs-governance 视角 |
| `formal_check check --mode lean` | X1–X5 全 PASS，X4 191 / 191，X5 137937 字节一致，退出码 0；从零构建 `lake build` 87～155 秒 | 结论人与 formal-check、orchestrator 视角 |
| 四个 `*-check`（grammar / diag / attr / builtin） | 均退出码 0 | docs-governance 视角 |
| `regress --full` | 42 / 42（E42 predicate 120/120、matrix 198/198，compiler_lags=20、formal_lags=10；E16x 2563 条×5 遍差异 0） | docs-governance 视角 |
| `regress --catalog` | 309 / 309 一致 | docs-governance 视角 |
| `preflight --task … --base origin/develop --json` | 退出码 0；第 1～5 项 PASS，6～8 项 SKIP，第 9 项 `--mode lean`（命中 `formal/tools/audit_axioms.lean`）X1–X5 PASS；`readPreflightFormal` 读出与报告一致 | orchestrator、docs-governance 视角 |
| `patch_census` / `impact_scan` / 新种子 `fuzz` | 不适用：本单零改动 `compiler/`、`library/` 与规范卷（已核 diff） | — |
| `AGENTS.md` 体积 / `docs_audit --all` | 5400 字节；MEMORY 37.7 KB、§1 7.4 KB；新增失效链接 0（全仓 174 条与 `origin/develop` 对比无新增） | docs-governance 视角 |

**实施方自报数字核对（铁律 7）：** 任务日志与交接单汇总报 typecheck 0 错、单测 103 / 157 / 238 / 163 / 14、`check --mode lean` X1–X5 通过（X4 191/191、X5 137937 字节）、`regress` 42/42、`--catalog` 309/309、`AGENTS.md` 5400 字节、preflight 退出码 0，逐项复现一致；差异只来自导出副本缺 `.lake` / `node_modules` 时的 SKIP 分支，不是虚报。未发现把未跑项写成实测。

## 2. 撤回变异与反向探针（导出副本，每刀只动一处，测完撤回）

| 编号 | 检查 | 变异 / 探针 | 实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| V1 | X1 / X2 | `.lean` 中加 `by sorry` | X1 命中，X2 因 warning 失败，退出码 1 | 拦下 |
| V2 | X2 | 显式 `sorryAx` | X2 失败（`declaration uses 'sorry'`），退出码 1 | 拦下 |
| V3 | X2 | 未使用变量 warning（含 lake 缓存后重跑） | X2 失败，退出码 1 | 拦下 |
| V4 | X1 / X4 | `native_decide` | X1 命中；X4 报白名单外 `…._native.native_decide.ax_1_1` | 拦下 |
| V5 | X1 | `axiom` 声明 | X1 命中 | 拦下 |
| V6 | X4 | 普通 `theorem` 漏登（含 namespace 内 `@[simp] protected`） | X4 报未登记，退出码 1 | 拦下 |
| V7 | X4 | 元编程注入自定义公理 `accJudgeAx`，普通 `theorem acc_judge_plain : False := accJudgeAx` | X4 FAIL「定理 acc_judge_plain 未登记」，退出码 1（结论人复现；formal-check 视角另测登记后报“依赖白名单外公理”） | 拦下 |
| **V8** | **X4** | **同一定理改写为 `open Nat in theorem acc_judge_hidden : False := accJudgeAx`，不登记** | **X1–X5 全 PASS，X4 报“公开定理 191 条，审计登记 191 条，一一对应”，退出码 0**；`lake env lean` 单独 `#print axioms acc_judge_hidden` 输出 `depends on axioms: [accJudgeAx]`（结论人复现） | **放行——major** |
| V9 | X3 | 改掉 `Main.lean` 的 `PROBES PASSED` | X3 失败 | 拦下 |
| V10 | X5 | 改向量 1 字节 | X5 报首个差异在字节 21 | 拦下 |
| V11 | X6 | 撤回基准自身守卫 | TLC 退出码 12，整体退出码 1 | 拦下 |
| V12 | X6 | 变异不触发预期不变量（存活） | 退出码 1 | 拦下 |
| V13 | 缺工具 | 无 TLC 后端 / `TLA2TOOLS_JAR` 指向不存在 / `TLC_BIN` 无效 / 缺 lake（lean 模式） | 均退出码 1 并给配置说明；缺 lake 时 `--mode static` 返回 0 | 合格 |
| V14 | TLC 探测顺序 | 记录调用的 `tlc` 包装脚本 | `TLC_BIN` → `formal/.tools-cache/tlc` → `PATH` → `java`+`TLA2TOOLS_JAR` → `.tools-cache/tla2tools.jar` | 与交接单一致 |
| V15 | preflight 第 9 项 | 桩 `formal_check` 报 `ok:false` / 不写报告 / mode 不符 / 退出 1 但报告 ok / 子进程崩溃 | 5 种均 FAIL | 合格 |
| V16 | preflight 第 9 项路由 | 只改 `formal/README.md`、`formal/docs/`、`docs/ledger/formal.md`、gaps.json、`formal/tla/*.md`、`.gitignore` | 均 SKIP、桩未被调用、`durationMs` 0；`lakefile.toml`→lean、`f1_` 向量→lean、`.tla`→tla、`gc_*.json`→tla、Lean+cfg→all | 合格 |
| V17 | pre-commit 真实钩子 | `core.hooksPath tools/githooks` + 真实 `git commit` | 拒：只暂存手改向量、向量 + 非生成源文档、只删向量、`by sorry` / `axiom` / `native_decide`、新建 `formal/Extra.lean` 写 `sorry`；放：注释 / 字符串里的 `sorry`、向量 + Lean 源同批、只改 README / .gitignore（0.2～0.6 秒） | 合格 |
| V18 | pre-commit | 直接写 `sorryAx False` | 钩子放行（X1 只匹配 `sorry` / `admit` 独立词；结论人调用 `scanLeanStatic` 复现返回 `[]`）；preflight 第 9 项 X2 兜底拦下 | minor（兜底有效） |
| V19 | 编排器 `formalCacheUsable` | 临时仓库构造提交 | 复用：同提交、其后只有 `docs/orchestrator/` 同步、formal 改了又回退净树相同；不复用：其后有 `docs/handoff` 提交、`merge --no-ff` 新合并提交、headCommit 不存在、方向颠倒、`docs/orchestrator_evil/` 前缀冒充 | 合格 |
| V20 | 实施方 G4 撤回变异（任务日志 §1.4） | X4 白名单放过 `ofReduceBool`、gates 无条件复用、存活变异体算被杀、`FORMAL_LEAN_PATHS` 删 `formal/tools/`、`ACCEPT_RETEST_PREFIXES` 删 `formal/` | 实施方报均变红；本轮验收线的 V6/V7/V12/V16/V19 覆盖了同一批分支，结果一致 | 合格 |

**V8 的函数级复现（结论人）：** 直接调用导出函数 `listPublicTheorems`：

| 输入 | 返回 |
| :-- | :-- |
| `theorem a0 …` | `["a0"]` |
| `open Nat in theorem a1 …` | `[]` |
| `omit [Inhabited α] in theorem a2 …` | `[]` |
| `include h in theorem a3 …` | `[]` |
| `variable (n : Nat) in theorem a4 …` | `[]` |
| `open Nat in\ntheorem a5 …`（换行） | `["a5"]` |
| `@[simp]\ntheorem a6 …` | `["a6"]` |

## 3. 发现

### 3.1 🔴 major：X4 登记完备性核对可被绕过，门禁未失败关闭（`tools/formal_check.ts` `CMD_RE` / `listPublicTheorems`）

- **现象：** `CMD_RE` 用正则在行首识别 `theorem` / `lemma`，前缀只认 `set_option … in` 与属性、修饰词，不认 Lean 的 `<命令> in <声明>` 组合（`open … in`、`omit … in`、`include … in`、`variable … in` 等写在同一行）。这样写的非 `private` 定理不会被列出，漏登时 X4 照样报“一一对应”；它不在 `audit_axioms.lean` 中，`#print axioms` 也就不审计它的公理依赖。
- **后果（V8 实测）：** 一条证明 `False`、依赖自定义公理的公开定理让 X1–X5 全 PASS、退出码 0。这直接违反交接单 §1 第 1 条 X4“100% 已登记（漏登即失败）……严禁自定义公理”，也是本单门禁存在的核心目的。
- **另见：** 元编程（`run_cmd … addDecl (.axiomDecl …)`）注入的公理不经过 `axiom` 关键字，X1 的“`axiom` 声明”扫描看不到；它只能靠 X4 对全部定理的公理审计兜底，所以 X4 的列举一旦漏项，就没有任何一层能拦住。
- **修法建议（根本）：** 不再用正则从源码猜声明，改为由 Lean 环境本身列举——例如在 `audit_axioms` 侧（或单独的 Lean 脚本）遍历 `JennyCore.*` 模块里全部 `thmInfo` 常量，排除 `private` 与编译器生成的内部名，与登记表做集合比对，或直接对列举结果逐条做公理收集；同时可对 `JennyCore.*` 中任何 `axiomInfo` 常量判失败，补上元编程注入公理这条路。若只扩正则覆盖 `(<命令> … in)*` 前缀，属**补丁**（仍会漏宏生成的定理等形状），须按铁律 5 标为临时措施并登记退役计划。
- **测试锁：** `formal_check_test` 增加 `open … in theorem`、`omit/include/variable … in theorem` 漏登用例，以及“同行 `in` 写法 + 自定义公理”端到端用例（期望 X4 失败）；撤回修复后这些用例必须变红。

### 3.2 🟡 minor：pre-commit 只跑 X1，直接引用 `sorryAx` 的改动能过钩子（`tools/formal_check.ts` `SORRY_RE`）

- V18 复现：`theorem p : False := sorryAx False` 经 `scanLeanStatic` 返回 `[]`，真实 `git commit` 放行；preflight 第 9 项 X2（`declaration uses 'sorry'` warning）兜底拦下，所以不构成放行漏洞，只是钩子这一层快速拦截有缺口。交接单对 X1 的定义是“`sorry`、`axiom` 声明、`native_decide`”，实现未违约。
- 建议：X1 增扫 `sorryAx` 标识符（`Lean.ofReduceBool` 在 Lean 4.35 已不存在，不必加），或在钩子注释写明直接引用公理由第 9 项的 X2 / X4 拦截。可随返工顺带处理。

### 3.3 🟡 minor：`formal/README.md` 定理条数过时、与新 §4.2 自相矛盾

- 第 21 行表格与第 42 行构建命令注释仍写“185 条”，本单 C2 已把 `audit_axioms.lean` 补到 191 条，同文件 §4.2 又写 X4 要求一一对应。第 85 行 A1 自检段“全仓库 185 条公开定理已由 `audit_axioms.lean` 全量审计”与本单任务日志 §0.1 的实测（A1 漏登 8 条、误登结构名 `Slot` 两次）矛盾。
- 建议：第 21、42 行改为 191（或改成不写死条数、指向 X4）；第 85 行是 A1 的历史记录，保留原文并追加一句更正指向本单任务日志 §0.1。

### 3.4 🟡 minor（待用户确认）：同提交复用口径被放宽，已拍板设计正文未改

- 用户拍板的 Q2（设计第 356 行“`ACCEPTING` 核对提交号一致时直接复用不重跑”）与 §4.4.1 正文写的是 `lastPreflightFormal.headCommit === tip`。实现 `gates.formalCacheUsable` 放宽为“`headCommit === tip`，或 `headCommit` 是 `tip` 的祖先、其间无合并提交、改动全在 `docs/orchestrator/` 下”，设计正文没动，只在修改日志 ④ 写“正文 §4.2～§4.4 不改，以本行与实现为准”，放宽后的口径同时写进了 `acceptance_sop.md`、编排设计 §4.2、`tools/README.md`、`formal/README.md`。
- 放宽的理由实测成立：编排器在 PREFLIGHT 之后会往任务分支提交只改 `docs/orchestrator/` 的 `plan.md` 同步（如 `0f935080`），严格相等永远命中不了；V19 也证明放宽后的判定没有误复用（合并提交、其他路径、前缀冒充均不复用）。技术上本人认为合理。
- 但这是对已拍板结论的改写，且任务日志“待裁定项”写的是“无”，只在 §1.2 偏差里交验收线审。按铁律 1 / 8，验收线不能代替用户批准。处理：返工中把修改日志 ④ 标为“待用户确认”，在任务日志“待裁定项”登记本条；用户确认后同步 §4.4.1 正文与 Q2 措辞。

## 4. 修法性质独立判定

| 改动 | 判定 | 依据 / 规则唯一定义处 |
| :--- | :--- | :--- |
| `tools/formal_check.ts` X1–X6 统一入口、TLC 双后端探测、缺工具失败关闭 | **根本**（新建单一入口，无平行实现） | `formal_check.ts`；preflight 只起子进程、只导入类型 |
| X4 公理判定改白名单（`propext` / `Classical.choice` / `Quot.sound`） | **根本** | 规避 Lean 4.35 下 `native_decide` 生成 `…._native…ax_*` 而非 `ofReduceBool` 的黑名单漏判；V4、V7 实测 |
| X4 公开定理列举（`CMD_RE` / `listPublicTheorems`） | **不完整**（正则按语法形状识别声明，漏 `<命令> in` 组合） | 见 3.1；须改为由 Lean 环境列举 |
| `audit_axioms.lean` 补登 8 条、删误登 `Slot`（A1 既有缺陷 C2） | **根本**（连带修复，属同触点、规范明文、小改动） | `formal/tools/audit_axioms.lean`，X4 191/191 |
| preflight 第 9 项路由与 SKIP、pre-commit 分档、`tickets.ts` `IMPL_ARTIFACT_RE` | **根本** | `preflight.ts` `FORMAL_*_PATHS` / `classifyFormalPaths` / `formalModeFor` 唯一定义；V15–V17 |
| 编排器 `lastPreflightFormal` 持久化与 `formalCacheUsable` 复用、`ACCEPT_RETEST_PREFIXES` 加 `formal/` | **根本**（复用口径放宽待用户确认，见 3.4） | `tools/orchestrator/gates.ts` `formalCacheUsable`；`store.ts` 逐字段校验、旧 state 缺字段按缓存缺失重跑 |
| 治理文档收口 | 合格，带 3.3、3.4 两处待修 | AGENTS 5400 字节；`formal/docs/` 只加两行停止提示 |

本单未新增 `// TEMP(...)` 临时措施。

## 5. 四项强制核查

1. **实测核对（铁律 7）：** 通过。自报数字逐项复现一致（见 §1）；preflight 用 `--base origin/develop` 的原因已在交接单偏差与任务日志写明。
2. **修法性质独立判定：** 见 §4。X4 列举一项实施方未单列修法性质，验收线判为不完整；其余与实施方自报一致。
3. **台账只追加：** 本单未改 `docs/ledger/`（已核 `git diff a031138b HEAD -- docs/ledger` 为空），无既有条目被删改；本轮结论为退回，不追加“已验收”。
4. **健全性底线与熔断：** 本单不触及编译器 / 运行时健全性路径，`soundness_defects` 为 0。3.1 是本单引入、根因清晰、范围明确的门禁放行漏洞，属首轮发现，按 §5 第 4 条退回同分支 1 轮自动返工（`rework_assessment`：`kind: local_fix`，`same_root_cause: false`，`auto_rework_ok: true`）；若实施线判断由 Lean 环境列举需超出本单范围的结构改动，可上抛 `NEED_HUMAN`。

## 6. 必改清单（退回实施线）

1. **（major，必做）封闭 X4 列举漏洞：** 公开定理列举改为由 Lean 环境给出（见 3.1 修法建议），不再靠正则识别 `theorem`；对 `JennyCore.*` 中的 `axiomInfo` 常量（含元编程注入）判失败。若只能扩正则，须标为临时措施、登记退役计划并在任务日志说明。
2. **（major 的测试锁）** `formal_check_test` 补 `open/omit/include/variable … in theorem` 漏登用例与“同行 `in` 写法 + 自定义公理”端到端用例；撤回修复后须变红，结果写进任务日志。
3. **（minor）** `formal/README.md` 第 21、42 行“185 条”改正，第 85 行追加更正说明（3.3）。
4. **（minor，交用户确认）** 复用口径放宽登记为待裁定项，设计修改日志 ④ 标“待用户确认”；用户确认后同步 `formal_pipeline_integration_design.md` §4.4.1 正文与 Q2（3.4）。
5. （minor，建议）X1 增扫 `sorryAx`，或在钩子注释写明由第 9 项兜底（3.2）。
6. 修后重跑 typecheck、全部 `tools/tests/`、`check --mode lean` 与本单 preflight，数字写进任务日志。

## 需留意事项（告知）

1. 本单 X4 门禁当前可被 `open … in theorem` 等同行写法绕过（3.1），返工合入前不能把 X4 视为“公开定理全量审计”。
2. pre-commit 只跑 X1，直接引用 `sorryAx` 的改动能过钩子，由 preflight 第 9 项 X2 兜底（3.2）；未启用钩子时同样靠第 9 项兜底。
3. 先 `git add` 带 `sorry` 的 `.lean` 再把工作树恢复干净，钩子会放行（X1 扫工作树），钩子注释已写明；第 9 项兜底生效（preflight-hook 视角实测）。
4. ACCEPTING 导出副本没有 `formal/.lake`，补跑 `check --mode lean` 需从零构建，实测 87～155 秒，在 `accept_timeout_sec` 默认 1800 秒内；`lake-manifest.json` 无外部包，不需联网。
5. 复用口径放宽（3.4）技术上成立，但需用户确认后才算现行规则。
6. X6 只在最小夹具上验证，B1 合入后须在真实 `GcRcGuard.tla` 上复跑（实施方已列遗留）。
7. 编排器提示词固定写“PREFLIGHT 同提交结果直接复用”，而 formal 实际为导出副本实跑或未跑时也照写；事实块那一行写的是实际来源，无实际影响（orchestrator 视角）。

## 流程摩擦

1. 本地 `develop` 落后 `origin/develop`（不含 A1），交接单完成标准写 `--base develop` 会把 A1 提交算成本单改动；本轮与实施方均改用 `--base origin/develop`。手动单交接单模板宜写明“基准取本单起点所在的引用”。
2. 导出副本不带 `formal/.lake` 与 `compiler/node_modules` 时，`formal_check_test` / `preflight_hooks_tickets_test` 各有若干用例走跳过分支，数字与实施方自报对不上，需逐条核对原因；建议测试在汇总行写明 SKIP 条数。
