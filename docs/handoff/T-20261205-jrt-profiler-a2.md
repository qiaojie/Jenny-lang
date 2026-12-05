# T-20261205-jrt-profiler-a2：`JrtProfiler` 切片 A2 —— `gen.ts` 可选函数帧/循环标签后退栈钩子、`targetInclusive` 归属剥离与热点榜

- **来自 / 交给：** 用户拍板（2026-12-01 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`：`Q4`/`Q5` 与 `A1 → A2 → B` 三片拆法）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-jrt-profiler-a2`](../orchestrator/batches/B-20261205-jrt-profiler-a2/plan.md)（单任务批次，`step0_required: true`）
- **分支和起点：** `orch/T-20261205-jrt-profiler-a2`，起点 `origin/develop`（前置 `A1` 已合入 `9d8ca16d`，`Builtin-Prep-1`～`3`、`P-38` 与 Wave 3 红牌清零均已合入，`gen.ts` 车道空闲）
- **权威设计方案：** [`docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md) `v3`（§3.1–§3.3、§3.6、§6.1 切片 `A2`）与 `A1` 复核报告 [`2026-12-02_jrt_profiler_a1_acceptance_rework.md`](../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md)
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
