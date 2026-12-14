# T-20261201-jrt-profiler-a1：`JrtProfiler` 切片 A1 —— `jrt` 旁路 `T1/T2` 抽象机计数账本、单测异常隔离边界与 `runtime/` 模块状态守卫

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 [`B-20261201-jrt-profiler-a1`](../orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md)，一单，无批内依赖；亦可在本地独立 worktree 手动执行后移交独立验收。
- **所属方案：** [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3` 定稿）§1.2～§1.3、§3.1～§3.3、§3.6、§6.1 切片 `A1`、§6.3。
- **结构设计卡：** 不触发前置独立设计卡（[实施 SOP](../rules/implementation_sop.md) §4.2）；开启编排 **第 0 步（`step0_required: true`）**，在任务日志中先对照实时 `HEAD` 核实全部挂载点行号、`regress.ts` 当前末尾 E 号与 `E43` 导入方向边界，经核对线放行后编码。
- **排期与防撞车顺序：** 主线 `S2.6` 四单已全部合入（当前 `regress.ts` 已用至 `E44`）；本单与同样改 `jrt.ts` / `run.ts` 的主线 `S2.7-1`/`S2.7-2` 及内建清障 `Builtin-Prep-1～3` 错峰串行启动，常驻回归项顺延取 **`E45`**（第 0 步按实时 `HEAD` 核准）。后续切片 `A2`（`gen.ts` 帧/循环钩子与 `targetInclusive` 归属隔离）与切片 `B`（`tools/std_test.ts`）在本单合入后起草。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261201-jrt-profiler-a1`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **规范变更级别：** 不改语言规范。`docs/design/specs/tests/regression_catalog.md` 登记新常驻回归项属于测试清单索引。
- **落地的提案：** 无。

## 用户已定（2026-11-29 P1/P2 与 2026-12-01 Q1/Q2/Q4/Q5 拍板结论）

1. **三层定位与旁路 `Vec` 几何容量代价模型（`Q1`）**：
   - 完全保留 `jrt` 现有的“每次 `Vec.push`/`reserveVec` 重分配抓 `STALE_REF` + `this.tick(old.cells.length)` 防死循环”安全语义**零改动**；
   - `JrtProfiler` 纯旁路挂载（`costModelVersion: 1`），分存 **`T1`（语义与客观访存拓扑计数）** 与 **`T2`（旁路代价模型参考量）**：`T1` 剔除 `Vec.push`/`reserveVec`/`clearVec` 内部因最坏情况模拟伪造的重分配 `Res("buf")`（只计 `Vec.new`/`with_capacity` 语义新建数）；`T2` 用 `WeakMap<VecV, { simCap: number }>` 模拟几何扩容（`with_capacity`/`reserveVec` 提升 `simCap`；未超 `simCap` 的 `push` 计 `0` 次扩容、`+1` 抽象步数；超 `simCap` 按 `Math.max(4, simCap * 2)` 计 `1` 次 `simVecRealloc` 与 `oldLen` 搬移）。
2. **内存域二维评分：空间效率 + 内存局部性（`Q5`，解决 `§8.6` `handle`/指针链式盲区）**：
   - **空间效率（`t2.memoryDomain`）**：利用 `jrt.ts` 已有的 `this.typeMeta` 与容器 `dicts[0]`（`TypeDict.size`）及 64 位规范 ABI 定额（见方案 `v3` §3.2 第 3 节），在峰值存活水位拆解 `simPeakPayloadBytes`、`simPeakLinkBytes`（`heap`/`handle`/`gc`/`arena` 内部链接边）、`simPeakHeaderTaxBytes`（`Vec`/`SlotBuf` 单块头 vs `heap`/`handle`/`gc` 逐节点块头与表项 vs `BumpArena` 每 4KB 块头零单对象税）、`simPeakSlackBytes` 与 `simPeakPaddingBytes`，计算 `spaceEfficiency = simPeakPayloadBytes / simPeakFootprintBytes`（零占用时为 `null`）；
   - **内存局部性（`t1.topology` + `t2.memoryDomain.localityScore`）**：维护纯确定性的 **8 槽 `(blockId, line64)` LRU 滑动窗口**与 **4 槽连续块流步进表 `(blockId, lastLine64)`**，将底层块访存分入四桶记入 `t1.topology`（`l1WindowOrSeqHits` 权 `1`、`l2ContigRandomJumps` 权 `3`、`l3SingleHopChases` 权 `8`、`l4DoubleHopHandleChases` 权 `12`），计算加权得分 `localityScore`（零块访存时为 `null`）。
3. **单测级显式生命周期与异常清栈（`A2`）**：不挂 `closeGcDomain`；在 [`run.ts`](../../compiler/src/backend/js/run.ts) `runOneInner` 入口与**全部出口（含正常出口与 `catch` 所有异常分支）**显式调用 `rt.profBeginTest` / `rt.profEndTest`，异常或超时中断标 `aborted: true` 并当场清栈（含清空 8 槽局部性窗口与活跃资源占用表），确保下一条测试零残留污染。
4. **本片范围边界（`Q4`）**：本单交付 `wholeTest` 全量账本与 `jenny run --profile [--json]`，**完全不修改 `gen.ts`**（`TestProfileReport.targetInclusive` 在本片恒置 `null`、`topFunctions`/`topLoops` 置 `[]`，留切片 `A2` 启用），并将 `compiler/runtime/` 纳入 `E37` 模块级可变状态扫描守卫。

## 1. 必读

- [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3`）§1.2～§1.3、§3.1～§3.3、§3.6、§6.1 `A1`、§6.3。
- [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)（`defineType`/`typeMeta` `:1091`、`tick` `:1150`、`newHandle` `:1167`、`handleGet` `:1255`、`fenceEnter`/`fenceBorrow` `:2174`、`newRes`/`release` `:2354`、`allocStack` `:2473`、`box`/`deref`/`boxLoc` `:2842`–`:2900`、`vec`/`push`/`reserveVec`/`clearVec` `:3702`、`elemLoc` `:3994`、`copy` 与各 `.clone()` 分派点）。
- [`compiler/runtime/arena_rt.ts`](../../compiler/runtime/arena_rt.ts)、[`compiler/runtime/gc_rt.ts`](../../compiler/runtime/gc_rt.ts)。
- [`compiler/src/backend/js/run.ts`](../../compiler/src/backend/js/run.ts)（`load` `:128`、`runOneInner` `:156`）与 [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)（`cmdRun` `:235`–`:318`）。
- [`compiler/tools/state_scan.ts`](../../compiler/tools/state_scan.ts)、[`compiler/tools/state_guard.ts`](../../compiler/tools/state_guard.ts)（`E37`），以及 `S2.6-1` 合入后的 `E43` 导入方向规则（`runtime/` 禁导入编译器 `verify/`/`sema/`；`src/state_reset.ts` 禁反向导入 `runtime/`）。

## 2. 要做什么

### 2.1 新建 `compiler/runtime/profiler.ts`

1. 严格零模块级可变状态，且不导入 `compiler/src/` 任何模块（符合 `E37` 与 `E43`）；
2. 按方案 `v3` §3.3 定义并导出 `ProfileCounterSet`（含 `t1.topology` 与 `t2.memoryDomain` 分层结构）、`FnHotspotEntry`、`LoopHotspotEntry`、`TestProfileReport`（`costModelVersion: 1`）与 `JrtProfiler` 类；
3. 实现 `beginTest(name)` / `endTest(outcomeKind)`、各 `T1` 语义记账入口、基于 `WeakMap<object, { simCap: number }>` 的 `Vec` 模拟容量状态机、64 位参考 ABI 存活字节分解与峰值快照刷新器，以及 8 槽 `(blockId, line64)` LRU 局部性窗口与 `L1`～`L4` 分类器。

### 2.2 挂载 `compiler/runtime/{jrt,arena_rt,gc_rt}.ts` 旁路咽喉点

1. `RuntimeOptions` 增加可选 `readonly profile?: boolean`；`Runtime` 增加 `private readonly prof: JrtProfiler | null = opts.profile ? new JrtProfiler() : null`（默认 `null`）；
2. **零语义入侵防线（`FC-PROF-1`）**：所有分析器分支严禁读写或改动 `this.nextId`、`Cell.gen`、`HandleEntry.gen`、`this.steps`、`this.budget`、`this.events` 或 `this.minorEvents`；
3. 按方案 `v3` §3.2～§3.3 挂载表逐项接入 `wholeTest` 计数：
   - **步数**：`tick(cost)` 同时推进 `rawJrtBudgetSteps` 与 `T2.abstractSteps`；在 `Vec.push` / `reserveVec` / `insertVec` 内部因最坏情况复制调用的额外 `tick(old.cells.length)` 处，仅推进安全预算步数与 `rawJrtBudgetSteps`，**不计入 `T2.abstractSteps`**；
   - **分域分配、语义存活峰值与模拟空间效率（`t2.memoryDomain`）**：区分语义新建资源与 `Vec.push`/`reserveVec`/`clearVec`/`insertVec` 内部缓冲替换伪造的 `Res("buf")`，准确记账 `heapBoxes`、`vecInstances`、`strBufs`（排除静态字面量池）、`slotBufs`、`stackBufs`/`stackSlots`（`allocStack`）、`arenaInstances`/`arenaChunks`/`arenaBytes`（经 `ArenaHost` 回调）、`handleFreshSlots`/`handleReusedSlots`（`newHandle`）、`gcObjs`（经 `GcHost` 回调）；同时按方案 §3.2 第 3 节 64 位 ABI 定额维护当前存活资源的 `{ payload, links, headerTax, slack, padding }` 字节并在水位刷新时更新 `t2.memoryDomain`（`spaceEfficiency`）；
   - **四级访存拓扑与内存局部性（`t1.topology` + `localityScore`）**：在 `elemLoc`（`Vec`/`[]T`/`arena []T`）、定长数组 `[N]T` 下标、`SlotBuf` 槽访问、`arenaAccess`/`arenaPtrAt`、`deref`/`boxLoc` 实际穿过 `v.k === "box"`、`gcDerefVal`（`GcObj`）及 `handleGet` 成功借出点过 8 槽 `(blockId, line64)` 窗口计入 `L1`～`L4`（注意穿透 `Loc` 或已获取 `guard` 包装时不得对同一外层操作重复记账）；
   - **流量与安全检查**：`copy(v)` 统计非标量 `Rec`/`EnumV` 的 `aggCopyInstances` 与子槽总数 `aggCopyFields`；在 `jrt.ts` 全部显式 `.clone()` 分派点统一调用单一私有辅助方法 `noteExplicitClone()` 计 `explicitClones`；用户 `drop` 钩子触发计 `userDropHooks`；在 `handleGet`、`arena_rt.ts` 运行期校验点、`fenceBorrow`、`gcEnterGuard`（区分 `KA`/`KB`）、`checkBuiltinIndex` 及切片/数组下标边界检查点计入 `T1.safetyChecks`（本片无帧钩子，`inLoop*` 与 `arenaDynamicElidedHits` 暂保持 `0`，留 `A2` 激活）。

### 2.3 接入 `run.ts` 测试边界与 `jenny.ts` `--profile`

1. [`compiler/src/backend/js/run.ts`](../../compiler/src/backend/js/run.ts)：
   - `TestOutcome` 增补可选 `readonly profile?: TestProfileReport`；
   - `runOneInner` 开头（`rt.mark()` 同级）记录 `externBefore = rt.externCalls` 并调 `rt.profBeginTest(name)`；在全部返回路径（含 `catch` 各异常分支与正常出口）统一经局部收口辅助函数调用 `rt.profEndTest(kind, rt.externCalls - externBefore)`，当开启 `profile` 时挂上 `outcome.profile`。
2. [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)：
   - `USAGE` 与 `cmdRun` 增加 `--profile` 开关，透传 `{ strict: ..., profile: args.includes("--profile") }` 给 `load(...)`；
   - `--json --profile`：前置 `check` 失败分支 JSON 保持原样不变；执行分支在原有字段基础上附加顶层 `costModelVersion: 1`、`arenaStaticStats: ld.arenaStats`，且每项 `outcomes[i]` 携带 `profile`；
   - 终端可读模式 `--profile`（不带 `--json`）：在原有汇总行后打印精简 `T1`/`T2` 参考计数摘要；不传 `--profile` 时终端与 JSON 输出与基线 **逐字符零差异**。

### 2.4 将 `compiler/runtime/` 纳入 `E37` 模块级状态守卫

- 修改 [`compiler/tools/state_scan.ts`](../../compiler/tools/state_scan.ts) 与 [`compiler/tools/state_guard.ts`](../../compiler/tools/state_guard.ts)：
  - 更新 `state_scan.ts` 顶部扫描范围注释，导出 `runtimeDir = join(compilerDir, "runtime")`；
  - 在 `state_guard.ts` 中对 `scanState(runtimeDir)` 执行零模块级可变状态守卫（**注意遵守 `E43`：`src/state_reset.ts` 不导入 `runtime/`**；`runtime/` 原则上必须 `0` 模块级可变状态，若现有 `runtime/*.ts` 存在只读缓存 `WeakMap` 等确需豁免项，在 `state_guard.ts` 专属只读豁免表写明理由并配套 `--self-test` 正反例）。

### 2.5 新增常驻单测与回归门禁登记

1. 新建 `compiler/tests/runtime/profiler_tests.ts`，覆盖：
   - **关态零影响与开态零语义入侵**：挑涵盖五存储域、析构顺序、`STALE_REF`、`UAF`、`DOUBLE_DROP`、`RUNTIME_BORROW_VIOLATION`、`StepLimit` 的正反例，断言 `profile: false` 与 `profile: true` 的 `TestOutcome`（除 `profile` 字段外）及 `rt.events` / `rt.minorEvents` 逐项全等；
   - **旁路 `Vec` 容量模型准确性**：`Vec.with_capacity(64)` 后 `push` 64 次：`t1.byDomain.vecInstances === 1`、`t2.simVecReallocs === 0`、`t2.simVecCopiedElems === 0`；对照 `Vec.new()` 后 `push` 64 次：`t1.byDomain.vecInstances === 1`、`t2.simVecReallocs > 0`、`t2.simVecCopiedElems > 0`，且 `t2.abstractSteps` 呈线性阶而非 $O(N^2)$；
   - **二维空间效率与内存局部性区分度（`Q5`）**：构造相同元素规模（如 $N = 128$ 个 `i64`）的三组对照用例——① `Vec<i64>` 顺序遍历、② `heap` 单向链表遍历、③ `handle(own)` + `handle` 弱柄双向链表遍历——断言 `spaceEfficiency` 与 `localityScore` 严格满足 `Vec (> 0.85, > 0.90)` $\gg$ `heap 链表 (< 0.35, < 0.25)` $>$ `handle 链表 (< 0.25, < 0.15)`，且 `Vec` 顺序遍历的 `l3SingleHopChases === 0 && l4DoubleHopHandleChases === 0`；同时验证纯标量算术空测试的 `spaceEfficiency === null && localityScore === null`；
   - **五存储域与安全检查计数覆盖**：分别验证 `heap`、`allocStack`、`BumpArena`（确认同 chunk 顺序节点局部性显著高于散落 `heap` 节点）、`newHandle`（含释放后再建命中 `handleReusedSlots`）、`gc`、`.clone()`、聚合复制、`handleGet`、`fenceBorrow`、`boundsChecks` 与 `@extern` `hasExternStubs: true` 精确记账；
   - **异常出口零跨测污染**：同一 `Loaded` 实例先跑一条触发 `Fault` / `Violation` / `StepLimit` 的测试（断言其 `profile.aborted === true`），紧接跑一条纯标量空测试，断言第二条测试各项分配、检查与拓扑计数严格为 `0`（`spaceEfficiency === null`）；
   - **逐字段确定性**：同一测试连续独立运行两次，`JSON.stringify(profile1) === JSON.stringify(profile2)`；
   - **真实 CLI 子进程测试**：实跑 `node src/jenny.ts run ...`（带与不带 `--profile` / `--json`），验证不带 `--profile` 输出不变、带 `--json --profile` 字段完整。
2. 在 [`compiler/tools/regress.ts`](../../compiler/tools/regress.ts) 末尾登记新常驻项（当前 `E1`–`E44`，本单顺延取 **`E45`** `jrt 旁路计数分析器`），同步更新 [`docs/design/specs/tests/regression_catalog.md`](../design/specs/tests/regression_catalog.md) §1、`MEMORY.md` §5 等现行回归总项数（用 `grep` 核查，不改归档与 `tools/orchestrator/`）。

## 3. 不做什么

- **不修改 `compiler/src/backend/js/gen.ts` 或 `arena_emit.ts`**（函数帧、循环标签块后退栈、`targetInclusive` 与 `profArenaElided` 全部归切片 `A2`）。
- 不修改 `jrt` 任何运行期安全判定规则或默认计步预算。
- 不修改语言规范、四大生成物真值源、`formal/` 或 `tools/orchestrator/`。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步扫描 `compiler/runtime/` 发现既有文件存在跨执行残留的非豁免模块级可变状态（即潜在运行时状态串染缺陷）；
- 发现某类 `.clone()` 分派在 `jrt.ts` 中与普通隐式复制共用同一底层路径且在不改 `gen.ts` 前提下无法区分显式 `.clone()` 与普通按值复制。

## 5. 完成标准

1. **零行为变化与补丁指标**：
   - `impact_scan` `0` 差异（任务日志 `impact-predict` 三列表均为空）；
   - 四个真值源 `*-check` 零漂移；
   - `patch_census` 变化在日志逐项说明（`compiler/src/` 仅 `run.ts` 与 `jenny.ts` 薄接入）。
2. **回归门禁与关态耗时实测**（本单触及 `state_scan.ts` / `state_guard.ts` 模块级状态守卫，命中实施 SOP §5 例外）：
   - `node tools/state_guard.ts --self-test` 通过；
   - `cd compiler && node tools/regress.ts --full --with-cli` 全项通过（含 `E37`、`E43` 及新增 `E44`），`--catalog` 一致；
   - 实测对比基准与本分支默认 `node tools/regress.ts` 墙钟耗时并写入任务日志（关态开销增量目标 `< 3%`）。
3. **撤回变异（在导出副本上做，不提交）**：
   - **M1**：在 `compiler/runtime/profiler.ts` 临时加一行 `let leak = 0;`，确认 `E37`（`state_guard.ts`）立即变红；
   - **M2**：注释掉 `runOneInner` `catch` 分支的 `profEndTest` 调用，确认 `profiler_tests.ts` 异常跨测隔离断言变红；
   - **M3**：让 `Vec.push` 不走 `simCap` 模拟而每次计扩容，确认 `with_capacity` 区分单测变红；
   - **M4**：将 `handleGet` / `box` 解引用错误归入 `L1`（权重 `1`）或漏计块头税，确认 `Vec` vs `heap`/`handle` 链表二维评分区分单测立即变红。
4. `node tools/preflight.ts --task T-20261201-jrt-profiler-a1 --base origin/develop`（手动模式 `--base develop`）退出码 `0`。
5. **闭环**：补全任务日志（含 `impact-predict`、关态耗时实测、撤回变异输出、`## 需留意事项（告知）` 与 `## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **零语义入侵**：逐行核查 `jrt.ts` / `arena_rt.ts` / `gc_rt.ts` diff，确认 `prof` 分支绝未触碰 `nextId`、`gen`、`steps` 预算扣减（注意 `Vec.push` 安全预算仍扣 `old.cells.length`，仅 `T2.abstractSteps` 不计该惩罚）与异常抛出条件；
- **留出探针**：独立编写涵盖嵌套容器 `.clone()`、句柄槽释放再复用、`rcheck` 围栏早退、`StepLimit` 超时紧接正常测试的留出校验；
- **`E37` 守卫实效**：独立在 `runtime/jrt.ts` 注入顶层可变容器或 `let` 做撤回变异，确认 `E37` 拦截且未破坏 `E43` 导入方向；
- **全量回归**：核实 `regress --full --with-cli` 全绿与新种子 `fuzz` 零新缺陷。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标含 `Agent: agy-code`、`Task: T-20261201-jrt-profiler-a1` 与 `Co-Authored-By`（编排模式下勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执，用通俗人话写清 `human_note`。

## 第 0 步核对补充（claude-acceptance，2026-12-02）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：totalSemanticAllocs，同意】口径定为 heapBoxes + vecInstances + strBufs + slotBufs + stackBufs + arenaInstances + handleFreshSlots + handleReusedSlots + gcObjs。方案 v3 §3.3 没有给公式，这属于计数器的工程口径，不涉及语言语义。arenaChunks（BumpArena.new 时一起建的首块，以及之后长出的新块）都算分配器内部行为，不计入，与 Vec 内部重分配被剔除的思路一致。要求：在 profiler.ts 的 ProfileCounterSet 文档注释里写明这条公式和排除理由；单测断言一次 BumpArena.new() 只让 totalSemanticAllocs 加 1。
- 【确认项 2 答复：strBufs 只计非空动态串，同意】方案 v3 §3.3 第 184 行原文就是“动态非空 String 缓冲新建数”。补充要求：jrt.ts 里 newRes("strbuf") 只有 Runtime.string 一处（:5091），请在这里按 text.length > 0 记账；releaseStr（:5098）在 rc 归零释放时，对没登记过的空串资源必须什么都不做，不能报错，也不能把存活字节扣成负数。arena 字符串（arenaAllocStr）只计 arenaBytes，不计 strBufs。
- 【确认项 3 答复：两项防重复记账，同意】① 访问经过 Loc / guard 包装时不重复记拓扑访存；句柄访问只在 handleGet 成功借出时记一次 L4 或 L1。② call 里 isBox 分支（:7080–7083）内部递归调用 clone 时传内部标记，不重复计数，所以一次 heap T.clone() 只记 explicitClones += 1。另外确认：valClone 对嵌套元素调用户 clone 走的是 selectDef（:7385、:7399），不经过 call，所以 Vec<T>.clone() 只记外层 1 次；handle(weak).clone() 会落到 builtin :7600 的 valClone，已在覆盖范围内。valClone 递归新建的内层 Vec 和 heap 盒要计入 vecInstances 和 heapBoxes（这是语义新建），但不计 explicitClones。
- 【确认项 4 答复：E43 要纳入 profiler.ts】lower_import_guard.ts 的 collectManagedFiles（:396）是写死的 5 个 runtime 文件，新文件不登记就根本不会被扫描，FC-PROF-7 写的“profiler.ts 零 src/ 导入”就没有常驻门禁守着。请把 "runtime/profiler.ts" 加进 RT_ISOLATED_FILES（只允许 runtime/*.ts 互相导入，以及 node: 的仅类型导入）和 collectManagedFiles，再补 1 条 --self-test 反例（profiler.ts 导入 src/ 时必须报违规）。这只是守卫登记的小改动，与本单的 E37/E43 防线是同一处触点，在 patch_census 里逐项说明即可。
- 【交接单笔误裁断】交接单 §5 第 2 条写的“新增 E44”是笔误。按更具体的条文（头部排期与 §2.5 第 2 条）和实测（regress.ts 已用到 E44），统一用 E45。实施日志里的门禁表也按 E45 写。
- 【FC-PROF-1 补齐禁止触碰清单】分析器分支除了不能动 nextId、gen、steps、budget、events、minorEvents，还不能读写 this.res（leaks() 靠它判泄漏）、Res.live / Res.rc，也不能往 this.goldenRecorder 的金标事件流（jrt.ts 里 14 处 goldenRecorder 引用）写东西。newRes / release 新增的 internalRealloc 参数只允许分析器使用：events 的写入、goldenRecorder.record 的调用、this.res 的写入顺序与内容都必须保持原样。单测①（关态与开态对照）请再加一项：两种模式下 rt.leaks(mark) 结果完全一致。
- 【tickBudgetOnly 只能有一份预算逻辑】请写成 tick(cost) = tickBudgetOnly(cost) 加上分析器的 abstractSteps 记账，不要把 steps += cost 和 StepLimit 判断复制成两份。StepLimit 的报错文案和抛出时机都不能变。rawJrtBudgetSteps 在两条路径里都要在预算判断之前累加，这样它恒等于本条测试的 stepCount 增量。单测里（由测试代码通过公开 getter rt.stepCount 读取，分析器本身不读 steps）断言 rawJrtBudgetSteps === stepCount 的前后差值，覆盖 Vec.push 惩罚路径。
- 【profEndTest 只能结算一次】finish() 和外层 try/finally 兜底同时存在时，profEndTest / JrtProfiler.endTest 必须只结算一次：finally 只在“已开始、还没结束”时才兜底清栈，不能覆盖已经挂到 outcome 上的报告。classifyException 最后的 throw e（未归类的内部断言）也要经 finally 清栈。aborted 按方案 v3 §3.3 第 249 行和 §3.1 第 118 行的口径，定为 outcomeKind !== "pass"（fail、leak、timeout、fault、illtyped、unrunnable 都标 true）。runOne（:262）合并 minor 时用的是展开写法，profile 字段会被保留，测试请覆盖带 minor 的那一类测试。
- 【用户已定阈值不得私自放宽】交接单 §2.5 第 3 条的二维评分阈值（Vec 大于 0.85 / 大于 0.90，heap 链表小于 0.35 / 小于 0.25，handle 链表小于 0.25 / 小于 0.15）属于用户 Q5 已定的口径。实测达不到时，不要改阈值或调 ABI 定额去凑数字，按铁律 8 停下来上报 NEED_HUMAN。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施提交**：`59a3fce7`（`feat(compiler)`，含 `profiler.ts`、`jrt.ts`、`arena_rt.ts`、`gc_rt.ts`、`run.ts`、`jenny.ts`、`state_scan.ts`、`state_guard.ts`、`lower_import_guard.ts`、`regress.ts`、`profiler_tests.ts`、`regression_catalog.md`）
- **任务日志**：[`docs/log/tasks/T-20261201-jrt-profiler-a1.md`](../log/tasks/T-20261201-jrt-profiler-a1.md)（含全部实测数据、FC-PROF-1～8 落点、关态耗时对照与 M1–M4 撤回变异记录）
- **核心交付与第 0 步核对补充落实**：
  1. 新建零模块级可变状态、零 `src/` 导入的 `compiler/runtime/profiler.ts`（1137 行），实现 `T1/T2` 分层账本、`Vec` 旁路几何容量模型（`WeakMap`）、64 位 ABI 存活字节分解与峰值原子水位、8 槽 LRU + 4 槽步进表 `L1`–`L4` 局部性分类器；
  2. 在 `jrt.ts`、`arena_rt.ts`、`gc_rt.ts` 全部旁路咽喉点挂载 `if (this.prof !== null)`，零触碰 `nextId`/`gen`/`steps`/`budget`/`events`/`minorEvents`/`this.res`/`goldenRecorder`；`tick(cost)` 与 `Vec` 惩罚路径共用单一 `tickBudgetOnly` 逻辑；全 7 处 `.clone()` 汇入 `noteExplicitClone()` 且 `isBox` 内递归不双计；
  3. `run.ts` `runOneInner` 全部 13 个出口统一走 `finish()` + `try/finally` 单次结算与异常清栈（`aborted = outcomeKind !== "pass"`），`runOne` 保留 `minor` 与 `profile`；`jenny.ts` 接入 `--profile`（`knownRunFlags` 登记）并保持未传 `--profile` 及前置 `check` 失败分支零差异；
  4. `E37`（`state_scan.ts`/`state_guard.ts`）纳入 `compiler/runtime/` 零模块级可变状态守卫（自检 `27/27`，`runtime/` 实扫 `0` 项，不触碰 `src/state_reset.ts`）；`E43`（`lower_import_guard.ts`）纳入 `runtime/profiler.ts`（自检 `30/30`，扫描 25 文件 0 违规）；`regress.ts` 登记 **`E45`**（`tests/runtime/profiler_tests.ts`，`12/12` 通过），严守用户 Q5 阈值零放宽（实测 `Vec 0.9624/0.9846`、`heap 链表 0.2500/0.1255`、`handle 链表 0.1244/0.0855`、`pure_scalar null/null`）；
  5. **未改范围**：完全未触碰 `gen.ts`、`arena_emit.ts`、`state_reset.ts`、语言规范、四大生成物、`formal/`、`tools/orchestrator/` 与全局 `docs/tests/fuzz_seeds.json`。
- **提交态实测（@ `59a3fce7` 导出副本）**：
  - `node tools/regress.ts --full --with-cli`：**`45 / 45` 通过 + `E16x`（2875 条 × 6 遍含逐条起进程，差异 0）**；`--catalog` 一致（309/309）；
  - `node tools/impact_scan.ts`：7229 文件差异 **0**（命中空 `impact-predict`）；
  - `patch_census.py`：全 7 项指标相对 `develop` **零增量**；
  - 关态耗时对照：9 项 `jrt` 子集 `develop` `59.9s` vs `59a3fce7` `58.0s`（`-3.2%` real / `-0.55%` user）；`--full` 内 `E1–E45` `178.3s` vs `develop` `174.7s`（同口径 `E1–E44` `+0.80%`，优于 `< 3%` 目标）；
  - 新种子 fuzz（`seed 339000000`, `n=3000`, 登记至 `docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json`）：2031 变异体，**健全性缺陷 0 / 审计缺陷 0 / R5b 0**；
  - 4 刀撤回变异（M1–M4，导出副本执行）：**4 / 4 全部按预期变红**。

## 验收结论

- **结论：** 退回返工
- **验收人 / 日期**：claude-acceptance，2026-12-02；验收对象 `73d37612`
- **报告**：[`docs/tests/2026-12-02_jrt_profiler_a1_acceptance.md`](../tests/2026-12-02_jrt_profiler_a1_acceptance.md)；留出探针 [`2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts)（13 / 13 通过）
- **门禁**（主控实测）：`regress --full --with-cli` 45/45 + `E16x` 差异 0；`--catalog` 一致；`impact_scan` 预测外 0；新种子 fuzz `339000001` 健全性缺陷 0 / 0；`patch_census` 合计与日志一致。
- **已确认**：零语义入侵（代码逐行审阅 + 全 `spec_corpus` 2875 单元 × 4 驱动变体共 19028 条结果关/开态全等 + 不带 `--profile` 的 CLI 与基线逐字符一致）；修法性质均为根本；`E37` / `E43` 守卫撤回变异精准变红。
- **退回原因（漏测，`test_gap`）**：撤回变异 A2（`builtin()` 内建 `valClone` 分支去掉 `!internalClone` 守卫，`heap Vec<T>.clone()` 双计）与 A5（`copy()` 去掉 `depth === 0`，嵌套聚合每层都计 `aggCopyInstances`）后 `E45` 仍 12/12 全绿。
- **返工清单**：
  1. `profiler_tests.ts` 新增 `heap Vec<i64>.clone()`（或 `heap String.clone()`）用例，精确断言 `explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2`，并实测撤回 A2 时变红；
  2. 把 4b 的 `aggCopyInstances >= 1 && aggCopyFields >= 2` 改为（或新增）含嵌套结构体字段按值复制的精确断言，并实测撤回 A5 时变红；
  3. 任务日志补记两刀撤回变异的变红输出。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工提交**：`f20ea9ae`（`feat(compiler)`，仅更新 `compiler/tests/runtime/profiler_tests.ts` 与 `docs/design/specs/tests/regression_catalog.md`）
- **返工项逐条落实**：
  1. 新增 `E45` 用例 **4d**（`heap Vec<i64>.clone()` 经 `isBox` → 内建 `valClone`）：精确断言 `explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2`；在 `f20ea9ae` 导出副本撤回 **A2**（去掉 `builtin()` 内建 `valClone` 分支 `if (!internalClone)`）后 `E45` 变红（`exit=1`，`actual: 2, expected: 1`，`profiler_tests.ts:758`）；
  2. 收紧 `E45` 用例 **4b** 断言为精确 `aggCopyInstances === 2 && aggCopyFields === 4`，并新增用例 **4e**（嵌套结构体 `Outer { left: Inner, right: Inner, tag: i64 }` 构造对照与外层按值复制）：精确断言总计 `3` 实例 / `11` 子槽与增量 `ΔaggCopyInstances === 1` / `ΔaggCopyFields === 7`；在 `f20ea9ae` 导出副本撤回 **A5**（去掉 `copy()` `if (depth === 0)`）后 `E45` 变红（`exit=1`，`actual: 5, expected: 3`，`profiler_tests.ts:800`）；
  3. 已在任务日志 [`docs/log/tasks/T-20261201-jrt-profiler-a1.md`](../log/tasks/T-20261201-jrt-profiler-a1.md) §8 完整补记两刀撤回变异变红输出及返工实测结果。
- **返工提交态实测（@ `f20ea9ae`）**：`cd compiler && node tools/regress.ts` **`45 / 45` 通过**（`E45` **`14 / 14` 通过**），`node tools/regress.ts --catalog` 一致（309/309）。

## 复核结论

- **结论：** 已验收
- **复核人 / 日期**：claude-acceptance，2026-12-02；验收对象 `0d9b2b10`（合并基准 `41148229` 后的提交；返工补测 `f20ea9ae`）
- **报告**：[`docs/tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md`](../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md)（含 `## 合并解冲突清单`）
- **门禁**（主控实测）：`regress --full --with-cli` 45/45（`E45` 14/14）+ `E16x` 差异 0；`--catalog` 一致；`impact_scan` 预测外 0；新种子 fuzz `339000002` 健全性缺陷 0 / 0；`patch_census` 合计不变。
- **返工核对**：首轮漏测的撤回变异 A2（内建 `valClone` 防重计）、A5（嵌套聚合只计外层实例）本轮均精准变红，新增 A5b（漏计子层字段）也变红；A4、A6 回归确认仍变红；留出探针 13/13 通过（含全语料 19028 条关/开态零差异、基线 CLI 逐字符对照）。
- **修法性质**：根本；本单无点名台账条目与落地提案，无需状态收尾；未发现需新登记的范围外缺陷。
