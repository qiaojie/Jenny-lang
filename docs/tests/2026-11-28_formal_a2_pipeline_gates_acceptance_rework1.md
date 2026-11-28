# T-20261127-formal-a2-pipeline-gates 独立验收报告（第 2 轮，返工 1 复核）

- **验收线：** claude-acceptance（Claude Code 内置工作流，不走 `tools/orchestrator.ts`；formal-check、preflight-hook、orchestrator、docs-governance 四个视角并行验收，由本报告汇总裁定）
- **验收对象：** `14a47465`（分支 `T-20261127-formal-a2-pipeline-gates`，起点 `origin/develop` @ `a031138b`，A1 已含）。返工 1 提交：`782d827b`（X4 改由 Lean 环境列举，新增 `formal/tools/env_audit.lean`）、`49449340`（文档同步）、`bb498740` / `14a47465`（任务日志与汇总、收口 preflight）。相对第 1 轮报告提交 `f8bd85ad` 改 10 个文件，+370 / −33；相对 merge-base 改 27 个文件，+3619 / −88。
- **实测环境：** 全部在 `git archive 14a47465` 的干净导出副本或本地 clone 上做（为省构建时间复制了 worktree 的 `formal/.lake`，`compiler/node_modules` 软链）；每刀变异各用一份 `cp -a` 副本，测完删除。worktree 未改动（`git status` 为空）。TLC 用 JVM 后端（`tla2tools.jar`），本机无原生 `tlc`；B1 未合入，X6 用最小夹具 `formal/tla/Acc.tla` 验证。
- **基准说明：** 本地 `develop`（`54ec38fb`）不含 A1，`preflight --base` 用 `origin/develop`（验收时为 `27cc7570`，上游这段未改 MEMORY / AGENTS / `docs/rules` / `tools` / `formal` / `docs/design/tools`，`git merge-tree` 无冲突）。
- **结论：已验收**（附 3 条 minor 告知，见 §3；无 blocker / major。第 1 轮 major——X4 可被 `open … in theorem` 绕过——已根本解决，撤回变异复测封闭。）

## 0. 第 1 轮必改清单处置核对

| # | 第 1 轮必改项 | 本轮核对 | 结论 |
| :-- | :-- | :-- | :-- |
| 1 | （major）封闭 X4 列举漏洞 | X4 公开定理全集改由 `env_audit.lean` 在 Lean 环境中列举（191 条，常量 6510 个）；`JennyCore.*` 出现公理常量即失败，全常量公理闭包按白名单判定。A3（`open Nat in theorem` 漏登）、A4（宏生成 theorem 漏登）、A6（`run_cmd addDecl` 注入公理 + 已登记定理引用）均 X4 FAIL 并点名 | 已修，根本 |
| 2 | （major 测试锁）`open/omit/include/variable … in` 用例与端到端用例 | `formal_check_test` 122/122；实施方报撤回修复 9 条变红；本轮 W2（去掉 X4 公理常量判定）3 条变红、W6（去掉 X4 漏登判定）5 条变红 | 已锁 |
| 3 | （minor）`formal/README.md` 条数改 191、A1 自检段追加更正 | 已改，更正指向任务日志 §0.1 | 已修 |
| 4 | （minor）复用口径放宽登记待裁定 | 设计修改日志 ④、`acceptance_sop.md`、编排设计 §4.2、两份 README 均标“待用户确认”；任务日志“待裁定项”第 1 条登记；代码未改 | 已登记，待用户裁定 |
| 5 | （建议）X1 增扫 `sorryAx` | 已加；真实钩子实测 `sorryAx` 被拒 | 已修 |
| 6 | 修后重跑门禁并写进日志 | 见 §1，数字与日志一致 | 合格 |

## 1. 门禁实测

| 项目 | 结果 | 来源 |
| :--- | :--- | :--- |
| `npm --prefix tools run typecheck` | 退出码 0 | 四个视角各自复跑 |
| `formal_check_test` | 122 / 122（无 `.lake` 副本 116 通过 + 2 组真实 Lean 端到端 SKIP） | formal-check、docs-governance 视角（带 `.lake`）；orchestrator 视角（无 `.lake`） |
| `preflight_hooks_tickets_test` | 157 / 157（无 `compiler/node_modules` 时 154 通过，3 条需 typescript 的用例走跳过分支） | preflight-hook、orchestrator、docs-governance 视角 |
| `orchestrator_v1_test` / `orchestrator_v1_1_test` / `ledger_seq_test` | 238 / 238、163 / 163、14 / 14 | orchestrator、docs-governance 视角 |
| `formal_check check --mode static` | 退出码 0（扫描 11 个 `.lean`） | formal-check 视角 |
| `formal_check check --mode lean` | 退出码 0；X1–X5 全 PASS；X4 列出模块 8 个、常量 6510 个、公开定理 191 条与登记 191 条一一对应、无公理常量；X5 137937 字节逐字节一致 | formal-check 视角 |
| 四个 `*-check`（grammar / diag / attr / builtin） | 均退出码 0 | docs-governance 视角 |
| `regress --full` | 42 / 42（E42 predicate 120/120、matrix 198/198，compiler_lags=20、formal_lags=10；E16x 2563 条 × 5 遍差异 0） | docs-governance 视角 |
| `regress --catalog` | 309 / 309 一致 | docs-governance 视角 |
| `preflight --task … --base origin/develop` | 退出码 0；第 1～5 项 PASS，6～8 项 SKIP，第 9 项 `--mode lean`（命中 `formal/tools/audit_axioms.lean`、`env_audit.lean`）X1–X5 PASS（X2 `lake build` 207.6 秒、无 warning；X3 PROBES PASSED；X4 191 条一一对应；X5 137937 字节一致）；4 条 WARN 来自其他批次 `plan.md` 旧记录，与本单无关 | docs-governance 视角 |
| `patch_census` / `impact_scan` / 新种子 `fuzz` | 不适用：本单零改动 `compiler/`、`library/` 与规范卷（`git diff a031138b HEAD --stat -- compiler library docs/design/specs docs/ledger` 为空，结论人复核） | — |
| `AGENTS.md` 体积 / `docs_audit --all` | 5400 字节；MEMORY 37.7 KB、§1 7.4 KB；失效链接 0（164 个文件），与基线对比无新增 | docs-governance 视角 |

**实施方自报数字核对（铁律 7）：** 交接单“完成情况汇总（返工 1）”与任务日志 §4 报 typecheck 0 错、单测 122 / 157 / 238 / 163 / 14、`check --mode lean` X1–X5 通过（X4 191/191、常量 6510；X5 137937 字节）、四个 `*-check` 通过、`regress` 42/42、`--catalog` 309/309、`AGENTS.md` 5400 字节、preflight 退出码 0，逐项复现一致；差异只来自导出副本缺 `.lake` / `node_modules` 时的 SKIP 分支，不是虚报。

## 2. 撤回变异与反向探针（导出副本，每刀只动一处，测完撤回）

### 2.1 门禁行为变异（formal-check 视角）

| 编号 | 检查 | 变异 / 探针 | 实测 | 判定 |
| :-- | :-- | :-- | :-- | :-- |
| A1 | X1 / X2 | 已登记的 `theorem acc_sorry : 1 = 2 := by sorry` | static 退出码 1；lean 模式 X1 命中 `Examples.lean:359 sorry`，X2 报 `declaration uses sorry`，X3–X5 记前置未通过 | 拦下 |
| A2 | X4 | 普通 theorem 漏登 | 只有 X4 FAIL，点名 `JennyCore.Examples.acc_unreg` | 拦下 |
| **A3** | **X4** | **`open Nat in theorem acc_open` 漏登（第 1 轮 V8 形状）** | **X4 FAIL 并点名** | **拦下（第 1 轮 major 已封闭）** |
| A4 | X4 | 宏生成的 theorem（`acc_mk acc_macro`）漏登 | X4 FAIL 并点名 | 拦下 |
| A5 | X1 / X4 | `decide (config := { native := true })`（绕过 X1 正则） | X4 FAIL，报 `._native.decide.ax_1_1` | 拦下 |
| A6 | X4 | `run_cmd addDecl` 注入名为 `Lean.ofReduceBool` 的公理，已登记定理 `acc_rb : False := Lean.ofReduceBool` | X1、X2 放过；X4 FAIL，公理常量、全量公理闭包审计、`#print axioms` 复核三处点名 | 拦下 |
| A7 | X5 | 向量改 1 字节（偏移 126） | X5 FAIL，报首个差异在字节 126；随后 `sync` 恢复，与原件 `cmp` 一致，再 check 退出码 0 | 拦下 |
| A8 | X2 | 未使用变量 warning（含 lake 缓存后重跑） | X2 FAIL（警告重放） | 拦下 |
| A9 | X3 | `PROBES PASSED` 改为 `PROBES DONE` | 只有 X3 FAIL | 拦下 |
| A10 | X1 / X4 | 直接写 `native_decide` | X1、X4 均 FAIL | 拦下 |
| S1 | sync | 构建错误时 `sync` | 退出码 1，不覆写向量（md5 不变）；`sync --mode lean` 退出码 1 | 合格 |
| X6-1 | X6 | 最小夹具正常 / 撤回守卫变异被 `Safe` 杀掉 | 基准 0 违例，退出码 0 | 合格 |
| X6-2 | X6 | 撤回基准自身守卫 | TLC 退出码 12，整体退出码 1 | 拦下 |
| X6-3 | X6 | 变异存活（单独 / 与可杀变异混合） | 均退出码 1 | 拦下 |
| X6-4 | X6 | 缺 `mutations.json` | 退出码 1 | 拦下 |
| E1 | 缺工具 | 无 TLC 后端 / `TLC_BIN` 无效 / `TLA2TOOLS_JAR` 无效；lean 模式缺 lake；all 模式缺 lake 但 X6 通过；sync 缺 lake | 均退出码 1 并给配置说明 / `envMissing=[lake]` | 合格 |
| E2 | TLC 探测顺序 | 记录调用的包装脚本 | `TLC_BIN` → `formal/.tools-cache/tlc` → `PATH` 中 `tlc` → `java`+`TLA2TOOLS_JAR` → `.tools-cache/tla2tools.jar`；无 `java` 时用 `JAVA_HOME`；`--json` 的 `backends.tlc.source` 与实际调用一致 | 与交接单 §1 第 2 条一致 |

### 2.2 撤回修复（把 `formal_check.ts` 守卫改成恒假，跑单测）

| 编号 | 撤回内容 | 单测结果 |
| :-- | :-- | :-- |
| W1 | X2 warning 判定 | 1 条失败 |
| W2 | X4 公理常量判定 | 3 条失败 |
| W3 | 存活变异算作被杀 | 2 条失败 |
| W4 | X5 比对 | 2 条失败 |
| W5 | X3 探针判定 | 退出码 1（输出过长被截断，失败条数未取到） |
| W6 | X4 漏登判定 | 5 条失败 |

### 2.3 编排器复用判定撤回变异（orchestrator 视角，`orchestrator_v1_test`）

| 编号 | 撤回内容 | 结果 | 判定 |
| :-- | :-- | :-- | :-- |
| M1 | `formalCacheUsable` 同提交改为返回 false | 5 条失败 | 锁住 |
| M2 | 删去“`headCommit..tip` 间有合并提交一律不复用”（`rev-list --merges`） | 238/238 全绿 | **漏测（minor，见 3.3）** |
| M3 | `Store.load` 不删格式不对的 `lastPreflightFormal` | T-O4 失败 1 条 | 锁住 |
| M4 | `doPreflight` 本轮读不到 formal 时不清旧缓存 | 238/238 全绿 | **漏测（minor，见 3.3）** |
| M5 | 不放行 `docs/orchestrator/` 提交 | 6 条失败 | 锁住 |
| M6 | 未触及 `formal/` 也照跑 | 2 条失败 | 锁住 |

### 2.4 preflight 第 9 项与 pre-commit 真实钩子（preflight-hook 视角，`core.hooksPath tools/githooks` + 真实 `git commit`）

- **钩子拒（符合预期）：** `by sorry`、`by admit`、新目录 `formal/Extra/Q.lean` 写 `sorry`、`git commit -- <路径>`（`GIT_INDEX_FILE` 临时索引）、只暂存手改 `f1_predicates.json`、向量 + `formal/README.md` / `docs/ledger/formal.md`、`git rm` 向量、`git mv` 向量、向量 + `formal/docs/x/A.lean`、向量 + `formal/tla/README.md`、新增 `gc_x.json`。
- **钩子放（符合预期）：** Lean 合法注释改动；`sorry` / `admit` / `native_decide` 只在注释或字符串里；只改 gaps.json 与 `formal/docs`；向量与 `formal/tools/notes.txt` 或 Lean 注释同批（按设计属同批暂存生成源，随后 preflight 第 9 项 X5 判 FAIL，兜底有效）。
- **第 9 项路由：** 只改 `formal/README.md`、`formal/docs/plan/*.md`、`docs/ledger/formal.md`、gaps.json、`formal/tla/README.md` → SKIP（`durationMs` 0）；Lean 注释 → `--mode lean` X1–X5 PASS；只手改 f1 向量 / 手改向量 + Lean 注释 → X5 FAIL；Lean + `gc_` 向量 → `--mode all` X5 FAIL（来源不明）；**只加 `gc_` 向量 → `--mode tla` PASS**（见 3.1）。
- **`tickets.ts`：** `formal/README.md`、`formal/docs/**`、`docs/ledger/formal.md` 判非实施产出；`formal/JennyCore`、`vectors`、`tla`、`tools`、`Main.lean` 判实施产出，符合要求。

## 3. 发现（均为 minor，无 blocker / major）

四个视角均未报 blocker / major，本轮无需复现确认的阻塞项。以下 3 条 minor 经结论人核对代码位置属实，记为告知。

### 3.1 🟡 minor：B1 合入前，只提交手改 / 来源不明的 `gc_*.json` 时第 9 项判 PASS（`tools/formal_check.ts` `runX6`）

- **现象：** `runX6` 在 `formal/tla/*.tla` 不存在时，第 882 行直接返回 `skip`，位于第 919 行 `unknownVectors(root, man)` 来源核对之前。只改 `gc_` 向量时第 9 项路由到 `--mode tla`，结果 PASS；同一文件与任意 Lean 源同批时走 `--mode all`，X5 判“来源不明的向量”FAIL。同一棵树的结论取决于同批还改了什么。
- **影响面：** 启用钩子时 pre-commit 当场拒绝（实测新增 `gc_x.json` 被拒），只有未启用钩子或 `JENNY_SKIP_HOOKS` 时漏过；B1 合入、`formal/tla/*.tla` 存在后该分支不再走到。与设计 §4.3“100% 兜底拦截”有一块缺口，但不涉及健全性，过渡期窄。
- **建议：** 随 B1 或后续小单把 `unknownVectors` 核对移到 `tlaFiles.length === 0` 早返回之前（无 `.tla` 时存在任何 `gc_` 向量即 FAIL），并补测试锁。

### 3.2 🟡 minor：pre-commit 的 X1 扫工作树而非暂存区（`tools/preflight.ts` `hookPreCommit` → `runFormalCheckProc(root, "static")`）

- **现象：** 先 `git add` 含 `sorry` 的 `.lean`，再把工作树恢复干净，真实 `git commit` 放行（实测提交后 `git show HEAD:formal/JennyCore/Types.lean` 第 137 行含 `by sorry`）；反向地，工作树另有未暂存的含 `sorry` 文件时，暂存干净改动会被误拒。
- **影响面：** 第 1 轮已作为告知记录（钩子头注释笼统写了 `*-check` 检查工作树）；preflight 第 9 项在提交态、工作树干净下 X1 / X2 仍能拦下，所以只是钩子这一层被绕过。钩子第 5 条 formal 规则注释未写明这一差异。
- **建议：** 后续把 static 扫描改为读暂存区内容（`git show :<path>`），或至少在钩子 formal 规则注释写明“扫工作树、提交态由第 9 项兜底”。

### 3.3 🟡 minor（漏测）：编排器复用判定有两条失败关闭分支未被用例锁住（`tools/tests/orchestrator_v1_test.ts`）

- **现象：** 撤回 `gates.ts` 第 174 行 `rev-list --merges` 判定（M2）或 `state_machine.ts` `doPreflight` 中“本轮读不到 formal 时删旧 `lastPreflightFormal` / `measurements.formal`”（M4）后，238 条断言全绿。
- **定级理由：** 按 `acceptance_sop` §4 第 3 条属漏测；但两条都是纵深防线——撤掉后 tip 比对与“其后改动全在 `docs/orchestrator/` 下”判定仍能挡住错误复用，不构成正确性缺陷；且第 1 轮 V19 已用临时仓库实测“`merge --no-ff` 新合并提交不复用”的行为正确。不阻塞合入。
- **建议：** 后续补两条用例——构造只改 `docs/orchestrator/` 的合并提交断言重跑；preflight 桩 `pfFormal` 返回 null 断言旧缓存被清除。

## 4. 修法性质独立判定

| 改动 | 判定 | 依据 / 规则唯一定义处 |
| :--- | :--- | :--- |
| X4 公开定理列举改由 Lean 环境（`formal/tools/env_audit.lean`，返工 1） | **根本** | 不再按语法形状猜声明；A3 / A4 / A6 三种形状（同行 `in`、宏生成、元编程注入公理）均拦下；定义处 `env_audit.lean` + `formal_check.ts` `runX4` |
| X1 增扫 `sorryAx`（返工 1） | **根本**（钩子层快速拦截补齐，X2 仍兜底） | `formal_check.ts` X1 扫描 |
| `tools/formal_check.ts` X1–X6 统一入口、TLC 双后端、缺工具失败关闭、X4 公理白名单 | **根本**（沿用第 1 轮判定，本轮 A1–A10、E1、E2 复测一致） | `formal_check.ts`；preflight 只起子进程 |
| `audit_axioms.lean` 补登 8 条、删误登 `Slot`（A1 既有缺陷 C2 连带修复） | **根本** | X4 191/191 |
| preflight 第 9 项路由与 SKIP、pre-commit 分档、`tickets.ts` 实施产出识别 | **根本**（附 3.1、3.2 两处 minor 缺口） | `preflight.ts` `FORMAL_*_PATHS` / `classifyFormalPaths` / `formalModeFor` |
| 编排器 `lastPreflightFormal` 持久化与 `formalCacheUsable` 复用 | **根本**（复用口径放宽待用户确认；附 3.3 漏测） | `tools/orchestrator/gates.ts` `formalCacheUsable`；`store.ts` 逐字段校验 |
| 治理文档收口 | 合格 | AGENTS 5400 字节；`formal/docs/` 只加两行停止提示；编排设计修改日志已追加 A2 行 |

本单未新增 `// TEMP(...)` 临时措施。

## 5. 四项强制核查

1. **实测核对（铁律 7）：** 通过。返工 1 自报数字逐项复现一致（见 §1）；preflight 用 `--base origin/develop` 的原因已在交接单偏差与任务日志写明。
2. **修法性质独立判定：** 见 §4。第 1 轮判为“不完整”的 X4 列举，返工后判为根本解决，与实施方自报一致；无补丁冒充根本。
3. **台账只追加：** 本单未改 `docs/ledger/`（`git diff a031138b HEAD -- docs/ledger` 为空），无既有条目被删改；本单未点名任何台账条目，无需追加“已验收”。
4. **健全性底线与熔断：** 本单不触及编译器 / 运行时健全性路径，`soundness_defects` 为 0。第 1 轮 major 未复发（A3 / A4 / A6 均拦下），无同根因连续两轮复发，不触发熔断。本轮 3 条 minor 均非健全性缺陷、不在本单声明关闭的核心路径上（3.1 仅在 B1 合入前且绕过钩子时出现，3.2、3.3 有第 9 项 / tip 比对兜底），按 §5 第 4 条作为告知放行，不退回。

## 6. 结论

**已验收**（PASS_WITH_NOTES）。第 1 轮必改项全部处置，X1–X6 与交接单 §1 逐条一致且失败关闭，门禁实测全绿。无必改清单。

## 需留意事项（告知）

1. **待用户裁定：** 编排器同提交复用口径放宽（`headCommit` 之后只有 `docs/orchestrator/` 同步提交、且无合并提交时也复用）改写了已拍板 Q2 / 设计 §4.4.1，已登记任务日志“待裁定项”第 1 条，相关文档已标“待用户确认”。验收线认为技术上成立，但不能代替用户批准；用户确认后需同步设计 §4.4.1 正文与 Q2 措辞。
2. 3.1：B1 合入前，未启用钩子时单独提交的手改 / 来源不明 `gc_*.json` 会被第 9 项放过；建议 B1 顺手把 `unknownVectors` 核对移到 `.tla` 缺失早返回之前并补测试。
3. 3.2：pre-commit 的 static 扫描读工作树而非暂存区，可被“先暂存后恢复工作树”绕过或误拒；提交态由第 9 项兜底。建议后续改读暂存区或补注释。
4. 3.3：`orchestrator_v1_test` 未锁“其间有合并提交不复用”与“本轮无 formal 时清旧缓存”两条分支；建议后续补用例。
5. X6 只在最小夹具上验证，B1 合入后须在真实 `GcRcGuard.tla` 上复跑（实施方已列遗留）；`formal/.gitignore` 的 `.tools-cache/` 归 B1。
6. ACCEPTING 导出副本没有 `formal/.lake` 时补跑 `check --mode lean` 需从零构建（第 1 轮实测 87～155 秒，本轮 preflight 中 `lake build` 207.6 秒），在 `accept_timeout_sec` 默认 1800 秒内。
7. 本轮建议的后续项（2～4）尚未登记台账；由用户决定是登记到 `docs/ledger/formal.md` 还是并入 B1 交接单。

## 流程摩擦

1. 本地 `develop` 落后 `origin/develop`（不含 A1），交接单完成标准的 `--base develop` 不可直接用；实施方与验收线均改用 `--base origin/develop`（第 1 轮已记，仍成立）。
2. 导出副本缺 `formal/.lake` / `compiler/node_modules` 时，`formal_check_test`、`preflight_hooks_tickets_test` 走 SKIP 分支，数字与自报不一致，需逐条核对原因；W5 撤回变异的失败条数因输出过长被截断而取不到。建议测试汇总行单列 SKIP 条数，失败时输出摘要放在末尾。
