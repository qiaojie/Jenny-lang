# T-20261127-orch-fuzz-baseline-replay：主控 fuzz 缺陷先在基线上自动重放（A-gate）

- **执行方：** `claude-code`（用户 2026-11-27 指派；手动单，不走编排器；用户要求“启用编排模式做完”，本单按编排流程人工模拟：设计卡 → 只读子代理第 0 步核对 → 实施 → 独立验收子代理；[交接单](../../handoff/T-20261127-orch-fuzz-baseline-replay.md)）
- **工作位置：** worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261127-orch-fuzz-baseline-replay`，分支 `T-20261127-orch-fuzz-baseline-replay`（基于 `develop` @ `ea969db0`，A-fast 已合入）
- **所属计划：** [Wave 1 尾部复盘与系统性加固方案](../../plan/archive/2026-11-27_wave1_tail_hardening_plan.md) §2 切片 A 子切片 A-gate（附录 A.2.1、附录 B）
- **状态：** 🔎 自检通过，待独立验收

## 0. 结构设计卡

### 0.1 问题与根因

`doAccepting()` 在 `factsVerdict(facts).soundness > 0` 时不对照基线，直接 `handleRework()`（第 1 轮）或 `SOUNDNESS_REDLINE`（之后）。基线既有缺陷（P-29 撞 D296，G-41 撞 D304 / D305）因此占用返工额度、白跑整轮实施。`computeAcceptanceFacts()` 已导出 merge-base 基线副本 `baseDir`，缺口只在“主控 fuzz 缺陷 → 返工”这条自动路径。

不能用同一种子在基线重跑 fuzz（种子池随本单语料变化，抽到的变异体不同），必须重放**缺陷程序本身**。

### 0.2 改什么

| # | 触点 | 改法 |
| :-- | :-- | :-- |
| C1 | `compiler/tools/fuzz.ts`（只读辅助输出） | `--out <dir>` 时额外写 `<dir>/defects.json` 清单：`{ schema: 1, seed, defects: [{ id: "defect_<n>" / "type_defect_<n>", kind: "memory" / "type", unit, desc, detail, main, files: [{ name, text }] }] }`。`files` 是该缺陷单元的**全部文件**（主文件替换为最小化程序），因为同茎 `.jni` + `.jn` 配对种子只重放 `.jn` 会改变语义。给了 `--out` 就写清单（零缺陷时 `defects: []`），既有 `defect_<n>.jn` / `type_defect_<n>.jn` 输出不变。不改判定口径、变异算子与统计输出。 |
| C2 | 新增 `tools/orchestrator/fuzz_replay.ts`（重放脚本，编排器自带，不依赖目标树里有它） | CLI：`node <编排器>/tools/orchestrator/fuzz_replay.ts --tree <树根> (--manifest <defects.json> | --file <x.jn>...) --json <out>`。按 `<树根>/compiler/src/backend/js/corpus.ts` 与 `run.ts` 的绝对路径**动态加载该树自己的**检查器与参考执行，逐缺陷照抄 fuzz `evaluate()` 的口径判定：内存单元（无 `src`，同 fuzz `withMain`）→ `checkerVerdict`；接受才 `load(asts, 50_000)`，逐函数 `drive(·, k < VARIANTS)`、逐测试 `runOne`，遇 `isBad` 即停；`unitOutcome(outcomes)` 为 `bad` → 类 memory，`illtyped` → 类 type。**复现** = 检查器接受 ∧ 类与清单 `kind` 一致（`--file` 单元 kind 为 `any`，memory / type 均算）。每条缺陷独立 try/catch，抛异常记 `error`；接口缺失（加载失败或导出名不全）整体写 `{ ok: false, reason }` 并非零退出。一棵树一个进程，超时由 `runner.runCommand` 的超时兜底。 |
| C3 | `tools/orchestrator/gates.ts` | ① 主控 fuzz 命令加 `--out <私有临时目录>`；② fuzz 报健全性缺陷（内存 + 类型 > 0）时新增 `triageFuzzDefects()`：读清单，分别以 `exportDir`（待验）与 `baseDir`（基线）为 `--tree` 各跑一次重放，逐条分类：待验侧 `error` → 重放失败；待验侧未复现 → 不稳定；基线侧 `error` / 缺结果 → 重放失败；基线复现 → 基线既有；否则 → 新引入。**全部**为基线既有且条数 = fuzz 汇总数才给 `all_baseline`；清单缺失、条数不符、`baseDir` 为空、进程非零退出 / 超时 / JSON 不可解析，一律按“无法确认”（失败关闭）。结果写进 `facts.fuzz.triage`；`renderFacts()` 增“主控基线重放”段：逐条缺陷 ID、类、种子单元、两侧结论、最小化程序（截断），并写明口径（基线既有项不计入 `soundness_defects`，验收线查台账：已登记只引用，未登记 `ledger_seq.ts alloc` 领号登记，同根因存疑发轻量 `NEED_HUMAN`）。临时目录用完即删。③ `factsVerdict()`：fuzz 有健全性缺陷且 R5b `deadIntroduced > 0` 时也推返工项（原来此组合必走熔断不会用到返工项；分流放行后不能漏掉 R5b）。 |
| C4 | `tools/orchestrator/state_machine.ts` `doAccepting()` | 在 `fv.soundness > 0` 分支里、决定 `handleRework()` / `SOUNDNESS_REDLINE` **之前**先看 `facts.fuzz.triage`（第 1 轮与后续轮同一入口）：`all_baseline` → 不调 `handleRework`、不进 `IMPLEMENTING`、不动 `reworkCount`，`t.baselineTriageRounds++`，记一条 issue（“主控 fuzz 缺陷基线分流”）与流水步骤，然后继续走 `fv.reworkItems` 检查与正式验收（事实块含重放证据）；否则维持现行两条分支，返工说明 / 熔断证据附分流结论（哪些是基线既有、无需本单处理，哪些新引入，失败原因）。`t.measurements["fuzz"]` 追加“基线既有 N / 新引入 M / 无法确认 K”。 |
| C5 | `types.ts` / `plan_sync.ts` / `store.ts` | `TaskRunState.baselineTriageRounds?: number`（只增，不参与 `decideAutoRework()`）。`runs/<id>.md` 当前阶段行与 `plan.md` 流水行在 > 0 时追加“；基线分流 N 次”；`parseRunSummary()` 正则加可选组，状态缓存重建时恢复该计数。 |
| C6 | `prompts.ts` | 验收提示词“健全性缺陷分层处理”处加一句：事实块“主控基线重放”判为基线既有的缺陷即主控实测的基线证据，按既有口径处理（查台账 / 领号 / 不计入 `soundness_defects`），不必重跑 fuzz 复现。 |
| C7 | 文档 | `agent_orchestrator_design.md` §4.2 `ACCEPTING` 行与健全性红线分层、修改日志；`acceptance_sop.md` 编排模式提示处补一句主控基线重放。 |

### 0.3 不改什么

- 不回退、不重算 `reworkCount`；不改 `max_auto_rework` / `max_rework_rounds` 含义，`decideAutoRework()` 不动。
- 不新增编排状态，不改状态迁移表（只在 `ACCEPTING` 内部分支）。
- 编排器不写台账。
- 不改 fuzz 判定口径与变异算子，不改 `compiler/src` 语义代码；不改 `impact_scan` / `patch_census` / `regress` 门禁口径。
- 验收线回执 `soundness_defects > 0` 的熔断不动。

### 0.4 关键取舍

- **重放脚本放编排器侧而非目标树：** 基线树是 merge-base 导出，不会有本单新增的脚本；编排器用自身 `import.meta` 定位脚本，按 `--tree` 动态加载目标树的检查器，两棵树各用自己的代码判定。
- **每棵树一个子进程：** 两棵树的模块图同名不同路径，放一个进程里虽可行，但模块级全局状态与异常会互相污染；子进程同时拿到 `runCommand` 的超时。
- **类必须一致才算复现：** 待验侧内存缺陷在基线侧只表现为 illtyped（或反之）时不判基线既有，偏保守（失败关闭）。
- **清单只由新版 fuzz 写：** 合入前已分出的任务分支在验收前会先对齐最新 `develop`，导出副本里的 fuzz 即新版；清单缺失时失败关闭（=现行行为），不做单文件猜测重放。

### 0.5 测试计划（先红后绿）

`tools/tests/orchestrator_v1_test.ts` 新增一组（MockRunner：fuzz 桩按 `--out` 写清单，重放桩按 `--tree` 是否为基线副本返回脚本化结论）：
1. 全部基线复现：不返工、`reworkCount` 0、`baselineTriageRounds` 1、调验收线、验收提示词事实块含“主控基线重放”与逐条证据、走到 `READY_TO_MERGE`；
2. 全部新引入：第 1 轮返工、`reworkCount` +1；
3. 混合：返工，返工说明同时含“基线既有”与“新引入”；
4. 基线侧重放失败（非零退出 / 超时）：按新引入返工，说明含原因；
5. 待验侧不复现：按新引入返工，说明含“不稳定”；
6. 第 2 轮（`reworkCount = max_auto_rework`）全部基线复现：不熔断、进验收；第 2 轮新引入：照旧 `SOUNDNESS_REDLINE`；
7. 各分支 `reworkCount` 不减；清单缺失 → 失败关闭；分流放行但 R5b > 0 → 返工；
8. `renderRunsDoc` / `parseRunSummary` 往返保留“基线分流 N 次”。

另加 `fuzz_replay.ts` 真实脚本小测：对当前源码树跑一个 accepted-clean 程序（未复现）、一个检查器拒绝程序（未复现）、一个 `--tree` 指向不存在目录（`ok: false` 非零退出）。

### 0.6 真实重放演示

用 H08（D304）、H09（D305）作缺陷程序（`--file`），分别对 `develop` @ `ea969db0` 的导出（基线）与本单提交的导出（待验）跑重放，预期两侧都复现 → 基线既有。B1 若先合入则改用 B1 合入前的提交。

### 0.7 影响面

`compiler/tools/fuzz.ts` 只多写一个文件，按 `compiler/` 改动跑 `regress`（含 E24 差分模糊）。其余为 `tools/` 与文档。

## 待裁定项

无。

## 0.8 第 0 步核对（只读子代理，2026-11-27）

按编排流程由只读子代理（`claude-acceptance` 角色）核对本设计卡，结论 **PASS_WITH_NOTES**，待裁定项为空。10 条补充全部采纳，落实如下：

| # | 补充 | 落实 |
| :-- | :-- | :-- |
| 1 | fuzz `minimize()` 只要“接受 ∧ (bad \| ill)”就保留删除、分类沿用最小化前结果，内存缺陷最小化后可能只剩 illtyped；按清单 kind 判会把它误判为不稳定 | **改设计**：`fuzz_replay.ts` 复现 = 接受 ∧ (bad \| illtyped)，输出实测类 `cls`；`triageFuzzDefects` 要求基线侧类与**待验侧实测类**一致（不与清单 kind 比）。清单 kind 与实测不同时 detail 写“清单记 memory，最小化后实测 type” |
| 2 | 接口检查要覆盖全部导出 | 检查 `checkerVerdict` / `unitOutcome` / `isBad` / `load` / `collectDecls` / `drive` / `runOne` / `VARIANTS`，缺任一整体 `ok:false` 退出 2；`load()` 结果无 `tests` 数组记 error。`TyCoverageError` 不单独导入：它从 `checkerVerdict` 里抛出，被逐条 try/catch 记为 error（两侧都失败关闭） |
| 3 | fuzz 记 skip 的情形怎么归类 | parse / vnext → 未复现（待验侧即“不稳定”）；`TyCoverageError`、`load` 抛异常 → error（重放失败）。两种都不给 all_baseline |
| 4 | `triageFuzzDefects` 绝不能抛；条数按两类分别核对 | 外层 try/catch，意外异常记“基线重放意外出错”；内存 / 类型条数分别核对 |
| 5 | 程序截断而临时目录用完即删 | 事实块放缺陷程序全文（多文件单元附兄弟文件，单条上限 6000 字） |
| 6 | 复用上轮事实的提示语 | 上轮事实含“主控基线重放”时改写为“已通过（fuzz 缺陷经主控基线重放全部判为基线既有，见下文）” |
| 7 | status / 完成卡 / plan.md 收尾句显示基线分流 | `status` 行、`plan.md` 流水行与 READY_TO_MERGE 收尾句、`runs/` 当前阶段行已加；飞书完成卡未加（`LarkMessage` 载荷结构要连带改，属可选，未做） |
| 8 | `parseRunSummary` 新组接在“第 0 步退回”之后、可选，重建时恢复 | 已做，`parseRunSummary` 导出供单测 |
| 9 | 演示两棵树 `compiler/src` 相同只证明链路通，要加反例 | 加反例演示：待验副本人为放行 E0201，真实 fuzz 跑出 9 条缺陷 → 全部判“本单新引入”（见 §3） |
| 10 | 清单格式写进 fuzz.ts 文件头 | 已写 |

## 1. 改了什么

| # | 文件 | 改法 | 修法性质 |
| :-- | :-- | :-- | :-- |
| C1 | `compiler/tools/fuzz.ts` | `--out` 额外写 `defects.json`（`schema`、`seed`、逐条 `id` / `kind` / `unit` / `desc` / `detail` / `main` / `files`），`files` 为缺陷单元全部文件（主文件为最小化程序，用既有 `withMain` 生成）；零缺陷写空表；文件头注释写明格式。判定口径、变异算子、统计输出不变 | 根本（只读辅助输出） |
| C2 | 新增 `tools/orchestrator/fuzz_replay.ts` | 重放脚本：按 `--tree` 动态加载该树 `corpus.ts` / `run.ts`，照抄 fuzz `evaluate()`（内存单元无 `src`、`load(asts, 50_000)`、逐函数 `VARIANTS` 组、逐测试 `runOne`、`isBad` 早停、`unitOutcome` 分类）；逐条 try/catch；接口不全整体失败关闭；`--manifest` / `--file` 两种输入 | 根本 |
| C3 | `tools/orchestrator/gates.ts` | 主控 fuzz 带 `--out <私有临时目录>`；有健全性缺陷时 `triageFuzzDefects()` 两侧各起一个子进程重放、逐条分类（基线既有 / 本单新引入 / 不稳定 / 重放失败），写 `facts.fuzz.triage`；`renderFacts` 增“主控基线重放”段（逐条两侧结论 + 程序全文 + 台账口径）；`factsVerdict` 在有缺陷且 R5b > 0 时也推返工项；导出 `renderTriage` / `triageCounts` / `REPLAY_SCRIPT` | 根本 |
| C4 | `tools/orchestrator/state_machine.ts` | `doAccepting` 在 `fv.soundness > 0` 的返工 / `SOUNDNESS_REDLINE` 判定之前分流：`all_baseline` → `baselineTriageRounds++`、记 issue 与流水步骤、继续走 `fv.reworkItems` 与正式验收；否则维持现行两条分支，返工说明与熔断背景附分流结论（点名基线既有项“无需本单处理”）。`measurements.fuzz` 附分流计数；复用上轮事实提示语随分流改写；`status` 行显示基线分流 | 根本 |
| C5 | `types.ts` / `plan_sync.ts` / `store.ts` | `TaskRunState.baselineTriageRounds?`（只增，不进 `decideAutoRework`）；`plan.md` 流水行、READY_TO_MERGE 收尾句、`runs/` 当前阶段行 > 0 时显示；`parseRunSummary` 加可选组并在重建时恢复 | 根本 |
| C6 | `prompts.ts` | 验收提示词“健全性缺陷分层处理”加一条：事实块“主控基线重放”判为基线既有的缺陷就是主控实测的基线证据，查台账 / 领号 / 不计入 `soundness_defects` / 存疑轻量 `NEED_HUMAN`，不必重跑 fuzz | 根本 |
| C7 | `agent_orchestrator_design.md`、`acceptance_sop.md` | §2.2 文件表加 `fuzz_replay.ts`；§4.2 `ACCEPTING` 行与健全性红线分层加“主控 fuzz 基线分流”；修改日志顶部加一行；验收 SOP §2 第 4 条补编排模式主控基线重放口径 | — |

没有新增状态、没有改迁移表、`decideAutoRework()` 与 `handleRework()` 未改，`reworkCount` 没有任何减回路径。

## 2. 测试（先红后绿）

`tools/tests/orchestrator_v1_test.ts` 新增用例组 11（25 条断言）。MockRunner 增两个桩：fuzz 桩按 `--out` 写清单（`scn.fuzzOut`），重放桩按导出树里有没有本单实现文件区分待验 / 基线（`scn.replay`）。

| 断言组 | 覆盖 |
| :-- | :-- |
| (a) ×5 | 全部基线复现：`reworkCount` 0、只实施 1 次、`baselineTriageRounds` 1、进验收线到 READY_TO_MERGE；fuzz 带 `--out`、两侧各重放一次；验收提示词含逐条证据、程序与台账口径；issue / 流水 / 实测摘要；`runs/` 显示且 `parseRunSummary` 读回、`status` 显示 |
| (b) | 全部新引入：第 1 轮返工、`reworkCount` 1 |
| (c) | 混合：返工，说明点名基线既有项“无需本单处理”与新引入项 |
| (d1)(d2) | 基线侧重放失败（接口不符）/ 超时（退出码 124）：按新引入返工并写明原因 |
| (e)(e2) | 待验侧不复现 → 不稳定；两侧类不同 → 新引入 |
| (f1)(f2) | 复核轮（已用满基础额度）全部基线复现 → 不熔断进验收线；新引入 → 照旧 `SOUNDNESS_REDLINE`，`reworkCount` 仍 1 |
| (g1)(g2)(g3) | 清单缺失 / 条数不符 → 不重放、按新引入；全部基线既有但 R5b = 2 → 仍返工 |
| (h1)–(h4) | `triageFuzzDefects` runner 抛异常不外抛；无基线副本；两类分别核对条数；`factsVerdict` R5b 项 |
| (i1)–(i5) | `fuzz_replay.ts` 真实脚本：桩树验证早停 / 分类 / 实测类 / 抛异常；无接口树、导出不全树失败关闭退出 2；真实源码树上干净程序与被拒程序都“未复现”；`renderFacts` 分流段 |

**先红：** 把新测试文件放进 `develop` @ `ea969db0` 的导出副本，只补最小垫片让它能加载（`gates.ts` 末尾加 `REPLAY_SCRIPT` 指向本单脚本、`triageFuzzDefects` 恒返回“旧代码无分流”，`store.ts` 导出 `parseRunSummary`），实跑 **191 通过 / 21 FAIL**。FAIL 的 21 条是 (a)–(h) 全部与 (i5)；(i1)–(i4) 测的是新脚本本身，垫片指向新脚本故通过。不加垫片则旧代码缺 `triageFuzzDefects` / `REPLAY_SCRIPT` / `parseRunSummary` 导出，测试文件无法加载。

**后绿：** 见 §3。

## 3. 实测（本单 worktree，提交内容与实测树一致）

- `node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit`：退出码 0，0 错误
- `node tools/tests/orchestrator_v1_test.ts`：**212/212** 通过（原 187 + 新增 25）
- `node tools/tests/orchestrator_v1_1_test.ts`：**163/163** 通过
- `compiler/` 改动（`fuzz.ts`）按要求跑 `node tools/regress.ts`：**41/41** 项通过（E24 差分模糊 0 / 0，E19 tsc 0 错误）
- `node compiler/tools/docs_audit.ts`：失效链接 0 个（161 个文件）
- 真实入口：`node tools/orchestrator.ts status` 退出码 0、未挂起；`node tools/orchestrator.ts validate B-20261127-jrt-strict` 输出“validate 通过”，退出码 0
- fuzz 清单实测：本单 worktree 上 `node tools/fuzz.ts --n 3000 --seed <S> --show 0 --out <dir>`，S = 311762008～311762013（`B-20261126-wave1-tail` 已登记过的旧种子，复用作回归，不新领号）六个种子全部 0 / 0，`defects.json` 为 `{ schema: 1, seed, defects: [] }`

**真实重放演示（完成标准 3）**，脚本 [`replay_demo.ts`](../../design/archive/v0.2-acceptance-probes/2026-11-27_orch_fuzz_baseline_replay/replay_demo.ts) 直接调用编排器的 `triageFuzzDefects()`（与 `doAccepting` 同一入口）：

1. **基线既有（D304 / D305，B1 未合入，两者仍开放）：** 以 H08、H09 两个探针生成清单；基线树 = `develop` @ `ea969db0` 的 `git archive` 导出，待验树 = 本单 worktree。结论 `all_baseline`：
   - H08：两侧都是 `accepted/bad · [DOUBLE_DROP] guard（arena_slice_mut …）被重复析构` → 基线既有
   - H09：两侧都是 `accepted/bad · [READ_UNINIT] 槽 x 未初始化` → 基线既有
2. **反例（第 0 步核对补充 9）：** 基线树同上；待验树 = 同一导出的副本，人为把 `corpus.ts` `checkerVerdict` 改成放行 E0201，并换上本单 `fuzz.ts`。在待验树上真跑 `node tools/fuzz.ts --n 600 --seed 311762013 --show 0 --out <dir>`，报 9 条内存缺陷并写出清单；重放结论 `not_all_baseline`，9 条全部“本单新引入”：待验侧 `accepted/bad`（READ_MOVED / STALE_REF），基线侧 `rejected · 检查器未接受（rejected：E0201）`。

变异副本只在会话临时目录，未进仓库。

## 4. 合入时机

编排器后台进程启动时加载 `tools/`，合入后须 `run` / `watch` 重启才生效。2026-11-27 自检时 `status`：`B-20261127-jrt-strict`、`B-20261127-wave1-tail-mines` 均“未运行”（PENDING），没有批次处于 `ACCEPTING`，也没有编排器进程在跑。**B2a 批次 `B-20261127-jrt-strict` 须在本单合入、编排器重启之后开跑。**

## 需留意事项（告知）

- **清单靠新版 fuzz：** 分流依赖导出副本里的 `fuzz.ts` 写 `defects.json`。任务分支在验收前会先对齐最新 `develop`，合入后导出副本里的 fuzz 就是新版；万一没有清单，按“本单新引入”失败关闭，等于现行行为。
- **两侧各用自己的判定代码：** 基线侧加载的是 merge-base 树自己的 `corpus.ts` / `run.ts`。将来若这两个模块的导出改名或签名变化，旧基线树上重放会整体失败关闭（照旧返工），不会误放行。
- **类必须一致：** 待验侧内存缺陷在基线侧只表现为 illtyped（或反之）时判“本单新引入”，偏保守。
- **验收线仍是最后一道：** 分流只决定主控是否自动退回；验收线回执 `soundness_defects > 0` 的熔断不变，基线既有缺陷照常由验收线查台账登记。
- **飞书完成卡未显示基线分流次数**（第 0 步核对补充 7 的可选项），`status` / `plan.md` / `runs/` 已显示。
- 演示复用的种子 311762008～311762013 已在 `B-20261126-wave1-tail` 登记表里，本单没有新领种子，未改任何 `fuzz_seeds.json`。

## 流程摩擦

- 交接单要求设计卡“先交用户过目再编码”；本单按用户“启用编排模式做完”的要求，改由只读子代理做第 0 步核对（与编排器 `STEP0_REVIEW` 同口径），结论 PASS_WITH_NOTES 后才进入正式编码。重放脚本在核对期间先写了原型并在真实树上试跑（相当于第 0 步原型），核对意见 1 随后改了它的复现判据。
- **仓库钩子实际被停用：** 主仓 `.git/config` 的 `core.hooksPath` 现为 `.githooks`，该目录不存在，所以普通 `git commit` 不触发任何钩子（本单第一次提交 0.5 秒完成即因此）。本单没有改仓库配置，改用 `git -c core.hooksPath=tools/githooks commit` 重新提交，让 `pre-commit` / `commit-msg` 真实触发。请用户确认是否把 `core.hooksPath` 改回 `tools/githooks`（AGENTS 要求的钩子目前对所有会话都没生效）。
- `orchestrator_v1_test.ts` 全量约 150 秒，新增用例组 11 的 12 个完整批次流程约占 1/5；单测没有按组单跑的入口，改一处要等全量。
