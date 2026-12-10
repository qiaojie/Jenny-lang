# T-20261205-jrt-profiler-a2：`JrtProfiler` 切片 A2 —— `gen.ts` 可选函数帧/循环标签后退栈钩子、`targetInclusive` 归属剥离与热点榜

- **来自 / 交给：** 用户拍板（2026-12-01 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`：`Q4`/`Q5` 与 `A1 → A2 → B` 三片拆法）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-jrt-profiler-a2`](../orchestrator/batches/B-20261205-jrt-profiler-a2/plan.md)（单任务批次，`step0_required: true`）
- **分支和起点：** `orch/T-20261205-jrt-profiler-a2`，起点 `origin/develop`（前置 `A1` 已合入 `9d8ca16d`，`Builtin-Prep-1`～`3`、`P-38` 与 Wave 3 红牌清零均已合入，`gen.ts` 车道空闲）
- **权威设计方案：** [`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§3.1–§3.3、§3.6、§6.1 切片 `A2`）与 `A1` 复核报告 [`2026-12-02_jrt_profiler_a1_acceptance_rework.md`](../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md)
- **结构设计卡：** 不适用（不改变 AST 节点身份或检查器规则；但因 `gen.ts` 涉及函数/方法/算符/闭包/循环多处代码发射出口，本单保留第 0 步轻量核对精确发射点与退栈协议）。
- **落地的提案：** 无。
- **关联台账：** 无（纯旁路计数观测能力建设，不关闭缺陷台账；旁路代价模型按方案 §6.3 定性为长期方案，不登记 `TEMP(Txx)`）。

---

## 1. 要做什么

1. **在 `compiler/src/backend/js/gen.ts` 新增可选 `GenOptions.emitProfileHooks?: boolean`（默认 `false`）**：
   - **默认零字节差异铁律**：当 `emitProfileHooks !== true` 时，`generateJs(...)` 生成的 JS 源码必须与 `HEAD` 基线 **逐字节 `0 diff`**；
   - **开启 `emitProfileHooks: true` 时发射三类轻量旁路钩子**（严守 `gen.ts` 顶部“作用域出口不用 `try/finally`”约定与方案 §3.1 协议）：
     1. **函数 / 方法 / `@operator` / 闭包帧**：进入函数体首层 `rt.enter()` 之后立即发射 `const __pf = rt.profEnter(fnKey, modKey, site)`（闭包区分 `isClosure` 记入 `t2.closureCalls`）；正常函数尾发射 `rt.profExit(__pf)`；
     2. **循环帧（显式标签块后退栈）**：在 `while` / `for` 外层 JS 标签块紧前方发射 `const __pl = rt.profLoopEnter(loopSite)`，每轮迭代体开头发射 `rt.profLoopIter(__pl)`，**在循环 JS 标签块紧后方显式发射 `rt.profLoopExit(__pl)`**（覆盖条件自然结束、普通 `break` 与带标签跨层 `break`，绝不漏退栈污染循环后同块语句）；
     3. **被消除 Arena 检查动态命中计数**：与 `compiler/src/backend/js/arena_emit.ts` 协同，当 `elideCheck` 或 `elideBorrow` 生效且 `emitProfileHooks === true` 时，通过单一清晰入口触发 `rt.profArenaElided()` 累加 `t1.safetyChecks.arenaDynamicElidedHits`（避免在 `arena_emit.ts` 与 `jrt.ts` 双处重复记账；第 0 步明确唯一记账点）。
2. **在 `compiler/runtime/profiler.ts` 与 `compiler/runtime/jrt.ts` 补齐帧栈与 `targetInclusive` 归属过滤（方案 §3.1–§3.3）**：
   - 实现 `Runtime.profEnter` / `profExit` / `profLoopEnter` / `profLoopIter` / `profLoopExit` / `profArenaElided`（全部在 `this.prof === null` 时零开销早退）；
   - 在 `Runtime.exit()` 中检测 `this.scopes.length < topFrame.scopeDepth` 时自动弹出对应的函数帧并连带弹出该帧内所有未退出循环帧（精确覆盖 `return`、`?` 错误传播、`raise` 经 `unwindTo` 退栈）；
   - 激活 **`targetInclusive`**（彻底消除 `test` 体构造噪声）：
     - 维护 `targetDepth`（当前调用栈上 `modKey ∈ targetModKeys` 的栈帧重入计数）；
     - 仅在 `targetDepth > 0` 期间累加 `targetInclusive` 的全部 `T1`（分域分配、循环内分配/克隆/聚合复制/守卫、四级访存拓扑 `L1`–`L4`）与 `T2`（`abstractSteps`、`inLoopAbstractSteps`、`totalCalls`、`closureCalls`、`maxCallDepth`、`totalLoopTrips`、`simVecReallocs`、`simVecCopiedElems`、`peakLiveSemanticRes`、`peakTempCells`）；
     - **目标模块内部空间占用剥离**：仅将 `targetDepth > 0` 期间新建的语义资源标记 `createdByTarget = true` 并纳入 `targetInclusive.t2.memoryDomain`（`simPeak*Bytes`、`spaceEfficiency`），外层 `test` 体预先构造并传入的 `heap`/`Vec` 等对象不得污染 `targetInclusive` 空间效率；
     - 仅当 `profBeginTest` 传入非空 `targetModKeys` 且开启帧钩子时产出非空 `targetInclusive`（否则保持 `null`）。
   - 实现稳定排序热点榜：
     - `topFunctions`（`FnHotspotEntry[]`）：稳定排序规则为 **`selfSteps` 降序 → `inclusiveSteps` 降序 → `fnKey` 字典序升序 → `site` 字典序升序**；
     - `topLoops`（`LoopHotspotEntry[]`）：稳定排序规则为 **`steps` 降序 → `trips` 降序 → `site` 字典序升序**；
     - 递归/重入函数调用的 `inclusiveSteps` 不重复累加（仅最外层同名帧退出时计入一次 `inclusiveSteps`，避免深度递归虚增）。
   - 严守 `E37`（`compiler/runtime/` 零模块级可变状态）与 `E43`（`profiler.ts` 零 `compiler/src/` 导入、零 `node:*` 值导入）。
3. **打通 `compiler/src/backend/js/run.ts` 与 `compiler/src/jenny.ts` 的 `A2` 接线**：
   - `run.ts` 的 `load` / `runOne` 支持可选 `targetModKeys?: readonly string[]` 透传给 `rt.profBeginTest(name, tempMark0, targetModKeys)`；
   - `jenny.ts` 在 `jenny run --profile` 时向 `load(...)` 传 `emitProfileHooks: true` 并默认以入口文件模块键构造 `targetModKeys`（不传 `--profile` 时保持 `emitProfileHooks: false`，输出逐字符零变化）；`formatProfileSummary` 同步精简展示 `targetInclusive` 与前几项热点摘要（若有）。
4. **扩充 `compiler/tests/runtime/profiler_tests.ts`（`E45`）常驻回归锁**：
   - **关态零字节差异锁**：对代表性程序断言 `generateJs(..., { emitProfileHooks: false })` 与默认省略选项产物逐字节 `===`；
   - **开/关态语义零差异锁**：开启与关闭 `emitProfileHooks` 运行同一组程序（含正常返回、`?` 传播、循环、`break`、带标签跨层 `break`、闭包、递归、`Arena` 检查消除、异常中断），断言所有 `TestOutcome` 结果、故障/违例/泄漏与 `rawJrtBudgetSteps` 语义一致；
   - **栈平衡对抗测试**：普通 `break`、带标签跨层 `break`、`return`、`?` 错误早退、嵌套闭包、递归调用、`Fault` 异常中断后下一条测试零污染，验证循环后同块语句的步数/分配/克隆**绝不被误计入 `inLoop*`**；
   - **`targetInclusive` 隔离测试**：外层 `test` 体构造大 `heap` / `Vec`（高分配、低空间效率）后传给目标模块纯计算函数，断言 `wholeTest` 含测试体开销而 `targetInclusive` 精确剥离外层构造噪声（`createdByTarget` 隔离生效）；
   - **热点榜与动态 Arena 消除测试**：验证 `topFunctions`（含递归不双计 `inclusiveSteps` 与稳定 tie-break）、`topLoops` 顺序确定性，以及 `elideArenaChecks: true` + `emitProfileHooks: true` 下 `arenaDynamicElidedHits > 0` 且与 `elideArenaChecks: false` 的 `arenaRtChecks` 差值精确吻合。

---

## 2. 不做什么

1. 本单**不实现** `tools/std_test.ts`、`check_file.ts` 效果/`@safe` 摘要导出或 `benchmarks/std_probes/`（均留待切片 `B`）；
2. **绝不修改 `jrt` 任何既有安全语义**（`Vec` 最坏情况重分配、`this.steps` 预算、`nextId`/`gen`、故障/违例判定 100% 保持原样）；
3. 不修改 `compiler/src/verify/`（与切片 C 完全零重叠）、`docs/design/specs/`（除 `regression_catalog.md` 更新 `E45` 实测外）、`library/`、`formal/`；
4. 严禁新增 `TEMP(Txx)` 或模块级可变状态。

---

## 3. 完成标准（提交态全绿）

1. `cd compiler && node tests/runtime/profiler_tests.ts`（`E45`）全部新增与既有断言通过；
2. `cd compiler && node tools/regress.ts`（含 `E37 state_guard` 覆盖 `runtime/`、`E41 arena_elide_diff`、`E43 lower_import_guard`、`E45`）全项通过；`node tools/regress.ts --catalog` 一致；
3. 导出副本上执行至少 **3 刀撤回变异**并记入日志：① 撤回循环后显式 `profLoopExit`（`break` 后循环外语句误入 `inLoop*`，`E45` 变红）；② 撤回 `Runtime.exit()` 的 `scopeDepth` 自动弹帧（`return`/`?` 早退泄漏帧，`E45` 变红）；③ 撤回 `createdByTarget` 过滤（外层 `test` 体 `heap` 对象污染 `targetInclusive.t2.memoryDomain`，`E45` 变红）；
4. `tools/impact_scan.ts` 预测外差异 **0**；
5. `node tools/preflight.ts --task T-20261205-jrt-profiler-a2 --base develop` 退出码 `0`。
6. **独立验收线收尾**：结论为“已验收”时，按新规则顺手勾选 [`docs/plan/todo.md`](../plan/todo.md) 中“轨 B 切片 `A2`”对应待办行。

## 第 0 步核对补充（claude-acceptance，2026-12-05）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 1（测试壳不建帧、curModKey="<test>"）：确认放行。补充：gen.ts:652 的函数/impl 发射循环里，必须逐个输入把 this.curModKey 设为 modKeyIn(inp.ast, modHead)，并在 gen.ts:660 的测试发射循环里切到 "<test>"，不能只靠默认值 "<main>"。emitConst（:1716）与 emitImplConst（:1680）生成的常量包装函数不发帧钩子，常量初值里调用的用户函数照常由被调函数自己的钩子记账。emitFn 用 planKeyOverride 是否为 BlueprintTestBlock 来判断是不是测试壳。
- 确认项 2（Arena 唯一记账点）：确认放行。fullyElided 正是 arena_rt.ts:1059-1066 条件经德摩根律取反的结果；elideCheck/elideBorrow 以字面量 opts 静态发射，所以在发射期判定是等价的。补充：fullyElided 必须用 emitAccess 里经过 siteCollisions 回退之后的最终 elideCheck/elideBorrow 计算（arena_emit.ts:150-158），不能用策略的原始结论；E45 的守恒断言只针对能通过的程序。
- 确认项 3（targetLoopDepth 与独立的局部性窗口）：确认放行，属于方案 §3.2 targetInclusive 口径的工程实现，不新增语义。
- 确认项 4（modKey 精确匹配与 fileModKeys）：确认放行。补充：fileModKeys 以 GenInput.file 为键，jenny.ts 给入口文件和配对的 .jni/.jn 取键时，路径写法必须与传给 load() 的 inputs[].file 完全一致；E45 的 CLI 用例要覆盖“配对 .jni+.jn 时两个文件同一个模块键、targetModKeys 去重后非空”。
- 确认项 5（exit() 两次弹栈与按码点排序）：确认放行。补充两点：① profLoopExit(id) 要把 id 及其上方所有残余循环帧一并弹出，id 已经弹出时不做任何事。这样带标签跨层 break 跳过内层 profLoopExit、或内层帧已在 onScopeExiting 中弹出时，都能正确平衡。profExit(id) 同理，连带弹出该帧 loopBase 之上的循环帧。② 循环帧的 scopeDepth 取 profLoopEnter 那一刻的 rt.depth；2b/2d/3a 三个分支，以及 2c 在 needOuterScope 时，profLoopEnter 必须放在外层 rt.enter() 之后、profLoopExit 放在外层 rt.exit() 之前；2c 在 !needOuterScope 时复用 forStmt 顶部的 lp，钩子放在 for 紧前。
- profExit 的落点要写准：在 emitReturnCode 里放在 rt.unwindTo(f.d0)/rt.stackRestore 之后、return 语句紧前，不要放在 ensures/unwindTo 之前。否则被调函数局部变量的析构和用户 drop 钩子会记到调用方，从 targetInclusive 里漏掉。因为 unwindTo 已经通过 exit() 自动弹帧，这里的 profExit 实际上是一次幂等的空操作。为此 E45 要加一条断言：目标函数里有自有局部变量、带用户 drop 钩子时，它计入 targetInclusive.t1.traffic.userDropHooks。另外，撤回变异 ②（撤回 exit() 自动弹帧）必须用显式 return、? 早退或 raise 的路径来证明会变红，因为函数自然走到末尾还有 profExit 兜底。
- 所有 prof* 钩子都不得调用 tick/tickBudgetOnly，不得推进 nextId，也不得新建任何 rt 资源或作用域（FC-A2-2 rawJrtBudgetSteps 全等即锁住这一点）。discardScopesAndTempsTo（run.ts:382/387/397）会静默弹出作用域、不经过 exit()，它只出现在 profEndTest 之前的测试收尾路径上，残余帧由 endTest 统一结算；E45 中“Fault/StepLimit 之后下一条测试全零”的用例要同时覆盖 unwindForFaultTeardown（可恢复 Fault）与 discardScopesAndTempsTo（Violation/StepLimit）这两条路径。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（工作分支 `orch/T-20261205-jrt-profiler-a2`，对照基准 `develop` `1182a735`）
- **核心提交**：
  - `b0d62258`：第 0 步设计卡、触点扫描、`FC-A2-1`～`FC-A2-8` 与 `impact-predict`
  - `ae277352`：`JrtProfiler` 切片 A2 完整实现与 `E45` 22/22 永久回归锁（`gen.ts`、`arena_emit.ts`、`profiler.ts`、`jrt.ts`、`run.ts`、`jenny.ts`、`profiler_tests.ts`、`regression_catalog.md`）
  - 收口文档提交：任务日志实测记录、本汇总、批次 `fuzz_seeds.json` 及基线既有缺陷台账 `D384`
- **交付核对**：
  1. `gen.ts` 新增 `GenOptions.emitProfileHooks?: boolean`（默认 `false` 逐字节 0 diff）与 `GenResult.fileModKeys`，覆盖函数/方法/`@operator`/闭包帧钩子（测试壳与常量包装除外）与全部 11 条循环发射分支显式后退栈 `profLoopExit`；`arena_emit.ts` 在 `siteCollisions` 回退后唯一记账 `fullyElided` 互补事件 `profArenaElided()`。
  2. `profiler.ts` 与 `jrt.ts` 落地 `Runtime.profEnter`/`profExit`/`profLoopEnter`/`profLoopIter`/`profLoopExit`/`profArenaElided`、`Runtime.exit()` 双重自动弹帧、`CounterBucket` 独立局部性窗口与 `targetLoopDepth`/`createdByTarget` 剥离、`topFunctions`（递归去重 + 码点稳定排序）与 `topLoops`；零 `runtime/` 模块级可变状态（`E37`），零 `src/` 与 `node:*` 值导入（`E43`）。
  3. `run.ts` 与 `jenny.ts` 透传 `emitProfileHooks`/`targetModKeys`，`--profile` CLI 摘要扩展 `target(...)` 与 Top 3 热点；`E45` 扩充至 `22/22` 覆盖全部 8 个 A2 维度与第 0 步核对全部 7 条确认补充。
- **实测结果**：
  - `E45` `22/22`、`E19` `tsc 0 错误`、`E37` 通过、`E43` 通过、`regress.ts --catalog` 一致（`314/314`）；
  - 导出副本全量 `regress.ts` `45/46` 通过（仅 `E38` 墙钟耗时守卫在宿主机 2 核并发负载 `load average 5.47–6.08` 下与 `develop` 基线 1:1 均报 `2/3` 超阈值，本单未改动检查器路径）；
  - 导出副本 3+1 刀撤回变异全红；
  - 新种子 fuzz `seed=289949000` 健全性缺陷 `0/0`（发现的 1 条检查器已拒变异体 `[GC_AUDIT_MISSED_ROOT]` 经 `develop` 1:1 复现并登记为 `D384`）；
  - 详见任务日志 [`docs/log/tasks/T-20261205-jrt-profiler-a2.md`](../log/tasks/T-20261205-jrt-profiler-a2.md)。
- **未做项**：按交接单明确不做切片 B（`tools/std_test.ts`、`check_file.ts`、`benchmarks/std_probes/`）；`docs/plan/todo.md` 对应待办行留待独立验收通过后勾选。

---

## 人工决策记录（Q1：JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并）

- **选择：** A（确认 E38 为宿主机并发墙钟抖动，直接放行进入独立验收（验收期低负载复测 E38））；动作：resume（→ ACCEPTING）
- **说明：** 确认 E38 为三批并发墙钟抖动，验收期单载复测
- **拍板人与时间：** human，2026-12-05 23:26:43 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q1.md`

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-06；验收对象 `7fbd102a`；报告 [`2026-12-05_jrt_profiler_a2_acceptance.md`](../tests/2026-12-05_jrt_profiler_a2_acceptance.md)
- **实现核对**：做了全语料开/关态对拍（3043 个单元，结果、事件流和步数一致；唯一差异是宿主 `STACK_OVERFLOW` 深度，属环境差异）、帧栈残余检查（0）、Arena 守恒（0 破缺）、关态逐字节对拍（6408/6408 一致），以及五维留出探针 `H05`～`H07`，全部符合。修法性质全部为**根本**。
- **退回原因（漏测）**：撤回 `exit()` 入口的 `onScopeExiting`（`V3`）、撤回测试体 `curModKey = "<test>"`（`V4`）、撤回热点榜次键 `trips` / `inclusiveSteps`（`V6` / `V7`）之后，`E45` 仍 22/22 全绿。其中 `V3`、`V4` 已用探针证实会产生错误计数（循环 steps 9→22；测试体直调闭包的 target steps 0→17）。
- **返工清单**：见报告 §6，共 5 条，都只补 `E45` 断言并记录撤回变异，不改实现；`E38` 在宿主机负载较低时复跑。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（返工轮 R1，工作分支 `orch/T-20261205-jrt-profiler-a2`，对照基准 `develop` `1182a735`）
- **返工提交**：
  - `c45ff462`：`E45` 新增 `10d`（`Runtime.exit()` 入口 `onScopeExiting` 三早退路径 `return`/`?`/`raise` 精确步数锁，并移除 `10b` 空转 `inLoopSemanticAllocs` 断言）、`11b`（测试体 `curModKey="<test>"` 直接调用闭包 vs 目标回调归属锁）、`12c`（热点榜次级排序键 `topFunctions.inclusiveSteps↓` 与 `topLoops.trips↓` 锁），并更新 `regression_catalog.md` `E45` 至 `25 / 25`（未改实现代码）。
  - 返工收口文档提交：更新任务日志 §8（含 4 刀撤回变异变红断言原文与低负载 `46/46` 实测）与本汇总。
- **返工实测结果**：
  - **4 刀撤回变异（导出副本 `c45ff462`）全红**：`V3`（`10d` `20 !== 6`）、`V4`（`11b` `14 !== 0`）、`V6`（`12c` `idxHigh=2, idxLow=1`）、`V7`（`12c` `idxZ=3, idxA=2`），断言原文已记入任务日志 §8.2。
  - **低负载 `E38`（`load average: 1.43, 1.88, 3.16`）**：`opt16 0.84s`、`add500 1.26s`、`meth400 3.73s`，**3 / 3 全绿**。
  - **全量回归（导出副本 `c45ff462`）**：`node tools/regress.ts` **`46 / 46` 全项通过**（`513.3s`，含 `E38` `6.5s` 通过、`E45` `25 / 25` 通过），`node tools/regress.ts --catalog` 一致（`314 / 314`）。
- **未做项 / 台账**：无未做返工项；本轮无需更新台账（首轮登记的基线既有 `D384` 保持开放）；`docs/plan/todo.md` 对应待办行留待独立验收通过后勾选。

---

## 人工决策记录（Q2：实施线声称完成，但没有产生新提交）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 先不用管E38了，等任务结束之后另行修复这个测试
- **拍板人与时间：** human，2026-12-06 01:30:34 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q2.md`

---

## 人工决策记录（Q3：已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4 ）

- **选择：** A（按 Q2 拍板跳过高负载下 E38 主控预检，直接进入独立验收复核（推荐））；动作：resume（→ ACCEPTING）
- **说明：** 直接进入独立验收复核
- **拍板人与时间：** human，2026-12-06 01:33:58 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261205-jrt-profiler-a2/decisions/T-20261205-jrt-profiler-a2_Q3.md`

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-06；复核对象 `d8ddba43`；报告 [`2026-12-05_jrt_profiler_a2_acceptance_rework.md`](../tests/2026-12-05_jrt_profiler_a2_acceptance_rework.md)
- **复核要点**：返工轮只补了 `E45` 的 3 个用例（`10d`、`11b`、`12c`），编译器源码零改动。首轮存活的撤回变异 `V3`、`V4`、`V6`、`V7` 本轮全部精准变红。主控实测 `regress --full --with-cli` 46/46（含 `E38`），新种子 `289949002` 健全性缺陷 0/0，`impact_scan` 预测外变化 0。修法性质：**根本**。
- **收尾**：交接单没有点名台账或提案；已勾选 `docs/plan/todo.md` §4.4 的“切片 `A2`”一行。`E38` 门禁的脆弱性按用户 Q2 裁定留待任务结束后另行修复。
