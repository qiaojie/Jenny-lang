# T-20261126-g41-literal-natural-type 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261126-g41-literal-natural-type.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261126-wave1-tail
- 工作分支：orch/T-20261126-g41-literal-natural-type；最新提交：1f60a813
- 当前阶段：MERGED（已并入 develop）；返工 4 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 3h40m（Agent 2h52m + 测试 47m54s）；消耗：agy 3.26M · claude 34.15M ($17.19)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-27 02:07:03 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-27 02:07:03 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261126-g41-literal-natural-type 与独立 worktree，先做第 0 步 |
| 2026-11-27 02:25:16 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 574f26fd 并推送 |
| 2026-11-27 02:27:19 +09:00 | STEP0_REVIEW | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（UNEXPECTED_IMPACT）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q1.md |
| 2026-11-27 10:49:47 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING） |
| 2026-11-27 11:47:26 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 2a348441 |
| 2026-11-27 11:50:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-g41-literal-natural-type |
| 2026-11-27 11:59:29 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断） |
| 2026-11-27 12:04:22 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q2.md |
| 2026-11-27 12:15:25 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q2：选 A，续跑（→ ACCEPTING） |
| 2026-11-27 12:37:50 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 2 轮）：验收线退回（验收线判定可自动返工（local_fix，非同根因）：F1 is a clear root cause inside this task's new code: the fallback locks the left operand or argument first, in four specific places. F2 only needs two corpus cases. The earlier rework was about fuzz finding pre-existing defects, which is a different root cause, and the rework list can be followed as written.） |
| 2026-11-27 12:50:33 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 1d08588f |
| 2026-11-27 12:53:35 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-g41-literal-natural-type |
| 2026-11-27 13:05:47 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q3.md |
| 2026-11-27 13:24:20 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q3：选 A，续跑（→ IMPLEMENTING） |
| 2026-11-27 13:42:52 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 758a7d2a |
| 2026-11-27 13:45:55 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-g41-literal-natural-type |
| 2026-11-27 14:01:16 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q4.md |
| 2026-11-27 16:29:15 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q4：选 A，续跑（→ IMPLEMENTING） |
| 2026-11-27 16:44:29 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 a08687a1 |
| 2026-11-27 16:47:35 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261126-g41-literal-natural-type |
| 2026-11-27 16:58:07 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261126-wave1-tail/decisions/T-20261126-g41-literal-natural-type_Q5.md |
| 2026-11-27 17:07:51 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q5：选 A，续跑（→ ACCEPTING）；全部健全性问题已清零，R1为0命中边缘误拒，登记台账后立即收口 |
| 2026-11-27 17:17:45 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261126-g41-literal-natural-type |
| 2026-11-27 17:18:17 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 41/41；catalog 一致
- regress --full --with-cli：41/41
- patch_census：| 合计 | 52（+1） | 22（+1） | 7 | 287（-10） | 112（+1） | 38 | 9 |
- impact_scan：可比 5817 个，预测外 0 处
- fuzz：种子 311762013，健全性缺陷 0/0

## 任务告知与需留意事项

- 全仓 impact_scan 补录 1 支历史探针 docs/design/archive/v0.2-acceptance-probes/2026-11-17_p29_probes/cases/d03_methods.jn（(1, 2).eq((1, 2))，基线报 E0348，按设计卡 §2.2 #5 方法接收者收口至 resolveExprType 后合法接受；第 0 步仅按 E0312/TyCoverageError 筛选未预命中，已补入 impact-predict 并单列告知）。
- 唯一入口 resolveExprType 实施时由初稿第 3 层 literals.ts 调整至第 4 层 synth.ts:303，以遵守 decl_split_manifest.ts 分层 DAG（零新增上行边、literals.ts 保持纯叶工具）。
- Q1 补充 #1 已完整盘点 5 类由“抢先取 i64”改回“取已定型窄整型对侧”的合法程序触点，并配齐 exec_tests #99 成对 i32 溢出验证（补充 #2）；Q1 补充 #4 全仓双接受单元 jrt 差分（688 单元 / 7,097 次执行）结果 0 分歧。
- val (a, b) = (1, 2) 与 val t = (1, 2) 保持 E0311（规则一零放宽）；同根因顺带清障 5 类顺序不对称及裸 null 零诊断漏报；台账 G-41、D288、D295 已追加待独立验收状态。
- The merged next/00 spec hash changed to a6fad5755d62, and the three generated grammar files were regenerated to match.
- The spec gap ledger now has develop's new G-43 and G-44 (both from S2.4-0 GC spec acceptance), and G-42 is marked accepted; this task's G-41 entry is unchanged.
- Only compiler tsc and the default regress run were checked after the merge; --full, --with-cli, catalog, fuzz and impact_scan are left for the controller to run.
- 返工轮 F1 在 compat.ts（第 3 层）新增 joinLitFallbackTy 与 synth.ts 新增 inferCtorFieldArg，零新增上行边、patch_census 相对首轮零增（仍为 S 52(+1)/F 22(+1)/T 7/R 288(-10)/W 112(+1)/K 38/G 9）。
- F1 同源顺带消除独立 (if c { 1 } else { 2.5 }) == 1 误报 E0313、[1, 2.5] == [2.5, 1] 抛 TyCoverageError（新增 E0339-N191 锁单报 E0339）及 for i in 1..2.5 端点顺序不对称。
- D304、D305 已由验收线按 Q2 选 A 登记，本轮未重复登记。
- 以统一的来源感知兜底格 FlexMask（compat.ts 第 3 层）取代了 instantiateSig 3b 原有的 argLitOnly 双轮，patch_census 零增（仍为 S 52(+1)/F 22(+1)/T 7/R 288(-10)/W 112(+1)/K 38/G 9）。
- S2 具备双层纵深防线：第 1 层 FlexMask 在兜底合并期阻止 fixed i64 与 flexFloat 合并，第 2 层 checkLitContainer/checkShellRules 的 checkNode 即使第 1 层被撤回仍拦截 i64 进入 f64 位，同时顺带关闭了 a == [1, 2]（[2]bool）、t == (1, true) 及浮点进字符串臂等孪生缺口。
- After the merge the compiler ledger also contains develop's new D299–D303 (from the S2.4 pre-cleanup task) next to this task's D304/D305; D289 and D291 are now marked accepted on develop.
- Only the default regress tier, exec_tests and compiler tsc were run after the merge; --full, --with-cli, catalog, fuzz and impact_scan are left for the controller.
- 同源清障：排查同族控制流壳时发现 ??（coalesce）已有 armWant 下推并已拒全部 S3 同构形态，而无期望非语句位（where !== "表达式语句"）catch 壳存在与 S3 同源的容器字面量臂漏检，已同处补齐按被检式成功类型设 armWant 并纳入 checkNode 校验，新增 E0313-N25 与 E0345-N383 锁死（语句位保留丢弃语义，守住 E0345-P29）。
- 基线既有缺陷 D304 / D305 已由验收线按 Q2 选 A 登记，本轮未重复登记。
- New ledger entry D306 (🟡 Minor, open): a statement-position if/match whose branch tails have different types is wrongly rejected with E0345. It was introduced by this task's Q3 rework; the spec does not require it, the baseline accepts it, and impact_scan finds no affected file in the repo. Left for a follow-up task per Q5 option A.
- D304 and D305 (🔴 Major, from Q2 option A) are pre-existing memory-safety defects already on develop; they still reproduce and remain open.
- Behaviour change already approved in Q1 option A: forms that used to be computed as i64, such as `if c { 1 } else { x }`, `[1, x]` and `s.mx(1, x)`, now use x's narrower type and can end in INTEGER_OVERFLOW; impact_scan compares diagnostics only, so it cannot see this.
- Gate coverage reminder: fuzz, E23 and E24 don't exercise the literal-container forms inside if/match, and the reference runtime can't tell numbers and bools apart, so some type holes are invisible at runtime; this task locks them with corpus cases E0313-N19–N25, E0345-N370–N383 and E0312-P5–P12 plus probes H01–H14.

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt requires running the related type checks. In this worktree, `npx tsc -p .` under tools/ fails because tools/node_modules has no typescript, so I checked only the compiler's tsc and left the tools type errors to the pre-commit hook, which let the commit through.
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge prompt says to rerun *-sync for generated files. With conflict markers still in jenny_grammar.spec.ts and index.gen.ts, grammar-sync fails to load (ERR_INVALID_TYPESCRIPT_SYNTAX). I first took develop's version of those files with `git checkout --theirs` to clear the markers, then reran grammar-sync.
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】Acceptance prompt, temporary copy for withdrawal mutations: it says to copy the worktree excluding only docs/, .git and node_modules, but regress gates E28, E32, E33 and E36 read scripts and cases under docs/tests and docs/design, so those four gates failed with missing files on the literal copy; I copied docs/tests and docs/design into the copy and re-ran to get valid results.
