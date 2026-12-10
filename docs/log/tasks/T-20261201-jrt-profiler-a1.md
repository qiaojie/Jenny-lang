# 任务日志：T-20261201-jrt-profiler-a1

- **任务**：`JrtProfiler` 切片 A1 —— `jrt` 旁路 `T1/T2` 抽象机计数账本（含 `Vec` 几何容量模型与二维内存域评分）、`runOneInner` 异常隔离边界、`jenny run --profile` 与 `runtime/` `E37` 状态守卫
- **交接单**：[`docs/handoff/T-20261201-jrt-profiler-a1.md`](../../handoff/T-20261201-jrt-profiler-a1.md)
- **所属方案**：[`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3` 定稿）§1.2～§1.3、§3.1～§3.3、§3.6、§6.1 切片 `A1`、§6.3
- **工作分支**：`orch/T-20261201-jrt-profiler-a1`
- **对照基准**：`develop`（`d5703bbe`）；本轮开工 `HEAD`：`9cf9e531`；功能实现提交：`59a3fce7`；返工补测提交：`f20ea9ae`
- **当前阶段**：返工完成（自检通过，待独立验收）
- **状态**：🔎 自检通过，待独立验收

---

## 1. 第 0 步实测基线与触点扫描

### 1.1 开工实测基线（`HEAD` @ `9cf9e531`）

- **`compiler/runtime/` 现有模块级可变状态实扫**：
  使用现有 `compiler/tools/state_scan.ts` 的 `scanState(join(cwd, "compiler/runtime"))` 扫描全部 5 个文件（`arena_rt.ts`、`gc_audit.ts`、`gc_rt.ts`、`golden_stream.ts`、`jrt.ts`），实测结果：**`0` 项（`[]`）**。确认 `compiler/runtime/` 现有基线零模块级可变状态，未触发交接单 §4 第 1 条 `NEED_HUMAN`。
- **局部基线快检**（`cd compiler && node tools/regress.ts --only E19,E37,E43`）：
  - `E19` 类型检查：✅ `tsc 0 错误`（8.8s）
  - `E37` 模块级状态登记守卫：✅ 扫描 16 项，登记 16 项（复位 13、豁免 3），一致；自检通过（4.9s）
  - `E43` 降级层与运行时导入方向守卫：✅ 扫描 24 个文件，0 处违规（白名单 2 项，命中 2 处）；自检通过 29/29（0.5s）
- **`regress.ts` 末尾 E 号核准**：当前基线 `compiler/tools/regress.ts` 已用至 **`E44`**（`:169` 共用降级层单测 `tests/lower/gc_lower_tests.ts`）。本单新增常驻项顺延核准为 **`E45`**（`jrt 旁路计数分析器`，`tests/runtime/profiler_tests.ts`）。

### 1.2 逐阶段流水线触点与平行状态表核查（对照 `compiler_architecture_guide.md` §1）

| 编译器阶段 / 模块 | 本单是否触及 | 核查结论与平行状态表确认 |
| :--- | :-: | :--- |
| 前端（`frontend/`、`grammar/`、`syntax/`） | 否 | 零改动 |
| 规范与四大真值源生成物（`E1`/`E2`/`E3`/`E26`） | 否 | 零改动 |
| `core/`、`sema/`、`verify/`、`module/` | 否 | 零改动；`impact-predict` 三列表为空 |
| `backend/lower/`、`backend/js/gen.ts`、`arena_emit.ts` | 否 | 零改动（函数帧/循环钩子与 `targetInclusive` 留切片 `A2`） |
| `runtime/profiler.ts`（新建） | 是 | 纯旁路计数与模型模块；零模块级可变状态，零 `src/` 导入，零 `node:*` 值导入；不复制 `scopes`/`htab`/`atab`/`gcDomain`/`typeMeta`，仅以实例级 `WeakMap` 维护旁路 `Vec` 模拟容量与块 ID 映射，每条测试边界清零 |
| `runtime/{jrt,arena_rt,gc_rt}.ts` | 是 | 仅在既有咽喉点加 `if (this.prof !== null)` 旁路回调与可选 `ArenaHost`/`GcHost` 钩子；**无新增平行状态表**，绝不修改任何运行时安全状态机 |
| `backend/js/run.ts` | 是 | `TestOutcome` 新增可选 `profile?: TestProfileReport`；`runOneInner` 入口及全部 13 个 `return` 出口 + `try/finally` 兜底显式调用 `profBeginTest` / `profEndTest` |
| `src/jenny.ts` | 是 | `USAGE`、`runUsage`、`knownRunFlags` 与 `cmdRun` 接入 `--profile` |
| `tools/state_scan.ts`、`tools/state_guard.ts` | 是 | 导出 `runtimeDir` 并将 `compiler/runtime/` 纳入 `E37` 守卫；严守 `E43`（`src/state_reset.ts` 绝不导入 `runtime/`） |
| `tools/regress.ts`、`tests/runtime/profiler_tests.ts` | 是 | 新增常驻单测并登记 **`E45`** |

### 1.3 `HEAD` 实时挂载点行号核实清单

| 文件 | 符号 / 位置（`9cf9e531` 实时行号） | 挂载职责 |
| :--- | :--- | :--- |
| `compiler/runtime/jrt.ts` | `RuntimeOptions` (`:888`), `Runtime` 字段 (`:974`–`:1041`), `constructor` (`:1042`) | 增加 `readonly profile?: boolean` 与 `private readonly prof: JrtProfiler | null`，构造时按需实例化并接入 `arenaHost`/`gcHost` 旁路回调；暴露 `profBeginTest` / `profEndTest` |
| `compiler/runtime/jrt.ts` | `tick` (`:1242`) + `push` (`:5173`) / `reserveVec` (`:5225`) / `insertVec` (`:5264`) | 正常 `tick(cost)` 同时推进 `rawJrtBudgetSteps` 与 `T2.abstractSteps`；`push`/`reserveVec`/`insertVec` 内部最坏情况复制惩罚改为私有 `tickBudgetOnly(cost)`，安全预算 `this.steps` 与 `StepLimit` 100% 不变，仅不记入 `T2.abstractSteps` |
| `compiler/runtime/jrt.ts` | `newRes` (`:3652`), `release` (`:3658`) | 增加可选内部参数 `internalRealloc = false`（仅 `push` `:5184`/`5191`、`clearVec` `:5213`/`5214`、`reserveVec` `:5232`/`5239`、`insertVec` `:5275`/`5282` 传 `true`，与 `prof.rebindVecRes(v, oldResId, newResId)` 配对，彻底剔除 `Vec` 伪造重分配 `Res` 对 `T1` 和存活水位的干扰） |
| `compiler/runtime/jrt.ts` | `vec` (`:5151`), `push` (`:5164`), `pop` (`:5194`), `clearVec` (`:5206`), `reserveVec` (`:5217`), `truncateVec` (`:5242`), `insertVec` (`:5253`), `removeVec` (`:5285`), `valClone` vec 分支 (`:7363`–`:7374`) | 接入 `WeakMap<VecV, VecSimState>` 旁路几何容量模型（`with_capacity` 初值、`push`/`reserveVec`/`insertVec` 模拟扩容与搬移、`valClone` 新建语义 `Vec` 实例及存活字节更新、`pop`/`clearVec`/`truncateVec`/`removeVec` 更新存活 `len`/`slack`） |
| `compiler/runtime/jrt.ts` | `box` (`:4251`, 含 `boxFn` `:4331`), `unbox` (`:7265`), `dropValue` box 分支 (`:4922`–`:4935`) | `heapBoxes` 语义分配计数与 `16B` 堆块头 + 载荷/链接/填充存活字节维护 |
| `compiler/runtime/jrt.ts` | `string` (`:5090`), `releaseStr` (`:5094`), `literal` (`:5086`) | `strBufs`（排除 `literal()` 静态串；动态非空串记 `24B + 16B` 头税 + UTF-8 字节载荷）与释放注销 |
| `compiler/runtime/jrt.ts` | `callStatic` `SlotBuf.new/with_capacity` (`:7007`–`:7018`), `slotPut` (`:7284`), `slotTake` (`:7297`), `builtin` `SlotBuf.is_occupied` (`:7639`), `dropValue` slotbuf (`:4950`–`:4969`) | `slotBufs` 计数、`24B + 16B + cap*1B` 块头税、占用槽/空槽字节更新与连续块槽访问拓扑 |
| `compiler/runtime/jrt.ts` | `allocStack` (`:3882`), `stackRestore` (`:3897`) | `stackBufs`、`stackSlots += count`、`16B` 切片头（`0B` 堆分配器块头）+ 元素载荷字节与释放注销 |
| `compiler/runtime/jrt.ts` | `newHandle` (`:1259`), `handleGet` (`:1370`), `commitHandleEntry` (`:3531`) | `reuse !== undefined ? handleReusedSlots++ : handleFreshSlots++`、`16B` 表项 + `16B` 堆块头 + 载荷/链接字节、`handleGuardAcquires`、成功借出点（`:1414`）记 `L4`/`L1` 双跳局部性窗口 |
| `compiler/runtime/jrt.ts` | `fenceEnter` (`:3409`), `fenceBorrow` (`:3419`) | `fenceBorrow` 校验通过后记 `t1.safetyChecks.fenceBorrows += 1` |
| `compiler/runtime/jrt.ts` | `deref` (`:4286`–`:4301`), `boxLoc` (`:4304`), `gcPlaceLoc` (`:3164` 及 `:5933`/`:7119`/`:7213`/`:7248`/`:8309`), `callFn` (`:8488`) | 仅在真实触达 `v.k === "box"`、`v.k === "gc"`、堆闭包环境盒 `hfn` 时过 8 槽窗口记 `L3`/`L1`；穿透 `Loc` / `guard` 包装绝不重复记账 |
| `compiler/runtime/jrt.ts` | `elemLoc` (`:5443`), `indexAt` (`:6441`), `uindexAt` (`:6629`), `subSlice` (`:5404`), `drainAt` (`:5624`), `checkBuiltinPreconditions` (`:815`), `builtin` (`:7687`–`:7843`) | 连续块访存（`Vec`/`[]T`/`[N]T`/`arena []T`）过 8 槽窗口 + 4 槽流步进表记 `L1`/`L2`；全部运行期越界检查点记 `t1.safetyChecks.boundsChecks`（`uindexAt` 不计入） |
| `compiler/runtime/jrt.ts` | `copy` (`:4714`), `buildValueTeardownSteps` (`:4871`, `:4904`), `tmp`/`tmpBorrow`/`tmpRval` (`:5598`–`:5618`) | 聚合复制 `aggCopyInstances` / `aggCopyFields`；用户析构钩子 `userDropHooks`；临时槽峰值 `peakTempCells` |
| `compiler/runtime/jrt.ts` | `call` (`:7077`), `callForType` (`:7182`), `callStatic` (`:6951`), `builtin` (`:7527`, `:7583`, `:7600`) | 全部 `.clone()` 分派点统一汇入 `private noteExplicitClone()`；实测确认与 `copy()` **完全隔离**，且 `isBox` (`:7082`) 内部递归不重复计数，未触发交接单 §4 第 2 条 `NEED_HUMAN` |
| `compiler/runtime/arena_rt.ts` | `ArenaHost` (`:166`), `arenaNew` (`:338`), `freeArenaChunks` (`:426`), `dropBumpArena` (`:453`), `arenaAllocObj` (`:512`), `arenaAllocStr` (`:542`), `arenaAllocSlice` (`:578`), `arenaAllocSliceFill` (`:625`), `arenaSubSlice` (`:753`), `resolveObjSlot` (`:911`), `arenaAccess` (`:1008`), `arenaSliceElemWriteCheck` (`:1223`), `arenaSliceElemBorrowMut` (`:1238`) | 经 `ArenaHost` 可选回调上报 `arenaInstances`、`arenaChunks`、`arenaBytes`（及每跨 4096B 计一次 32B 块头）、同 chunk 顺序偏移拓扑访存、`arenaRtChecks` 与 `boundsChecks`；严守 `FC-8`（释放 chunk 不触碰 `dropValueCalls`/`userDropHookCalls`） |
| `compiler/runtime/gc_rt.ts` | `GcHost` (`:485`), `gcAlloc` (`:685`), `gcRelease` (`:799`), `gcEnterGuard` (`:873`), `gcUpgradeGuard` (`:943`), `gcWriteCheck` (`:1039`), `commitWhiteObj` (`:2529`) | 经 `GcHost` 可选回调上报 `gcObjs` 分配与双路径释放（RC 归零 + 两遍清扫提交）、`gcKaGuards`、`gcKbGuards`（含 `gcUpgradeGuard` / `gcWriteCheck`） |
| `compiler/src/backend/js/run.ts` | `TestOutcome` (`:197`), `runOneInner` (`:269`–`:376`) | 新增 `profile?: TestProfileReport`；入口调 `rt.profBeginTest(name, tempMark0)`，全部 13 个 `return` 路径经局部 `finish(outcome)` + 外层 `try/finally` 兜底调 `rt.profEndTest` |
| `compiler/src/jenny.ts` | `USAGE` (`:45`–`:60`), `cmdRun` (`:370`–`:525`) | 新增 `--profile`（同步加入 `knownRunFlags` `:386` 符合 `FC-S272-2`），透传 `profile` 给 `load`，扩展 `--json --profile` 与终端摘要；不传 `--profile` 逐字符零差异 |
| `compiler/tools/state_scan.ts` & `state_guard.ts` | `state_scan.ts:32`/`44`, `state_guard.ts:22`/`61`/`144`/`180` | 导出 `runtimeDir`；`state_guard.ts` 新增 `guardRuntime` 与专属只读豁免表 `RUNTIME_STATE_EXEMPTIONS`（初始空表）及 `--self-test` 正反例 |

### 1.4 回归总项数全仓逐文件清理清单（`E44` → `E45`）

- **检索目录**：`compiler/`、`docs/design/specs/tests/`、`MEMORY.md`（排除归档目录 `docs/memo/`、`docs/plan/archive/` 与 `tools/orchestrator/`）
- **检索正则**：`E44|E1–E44|E1-E44|44 项`
- **实测命中的需同步文件（3 处）**：
  1. `compiler/tools/regress.ts`：`:7`（注释 `E1–E44` → `E1–E45`）、`:170`（末尾新增 `["E45", "jrt 旁路计数分析器", () => simple(["tests/runtime/profiler_tests.ts"])]`）、`:253`（`REGRESS_USAGE` `E1–E44` → `E1–E45`）
  2. `docs/design/specs/tests/regression_catalog.md`：`:66` 后新增 `E45` 行；`:70`（`E1–E44` → `E1–E45`）
  3. `MEMORY.md`：`:122`（`44 项` → `45 项`，并补充 `E45`）
- **实测命中但明确不改的文件**：`compiler/tests/lower/gc_lower_tests.ts:2`（自身项号说明为 `E44`）。

---

## 2. 设计卡（改什么 / 不改什么 / 失败关闭防线 / 探针维度）

### 2.1 改什么

1. **新建 `compiler/runtime/profiler.ts`**：
   - 严格零模块级可变状态、零 `compiler/src/` 导入、零 `node:*` 值导入（UTF-8 字节长使用纯 JS 确定性函数计算，零外部依赖）；
   - 导出方案 `v3` §3.3 全部类型：`ProfileCounterSet`、`FnHotspotEntry`、`LoopHotspotEntry`、`TestProfileReport`（`costModelVersion: 1`）与 `JrtProfiler` 类；
   - 实现单测生命周期 `beginTest(name, tempMark0)` / `endTest(outcomeKind, externCalls)`：
     - 每次 `beginTest` 与 `endTest` 均彻底复位全部计数、存活资源表、`WeakMap` 状态、8 槽 `(blockId, line64)` LRU 局部性窗口、4 槽 `(blockId, lastLine64)` 连续块流步进表以及独立 `nextBlockId = 1`；
     - `outcomeKind !== "pass"` 时置 `aborted: true`；
     - 本片 `targetInclusive: null`、`topFunctions: []`、`topLoops: []`（留 `A2` 启用）。
   - 实现 `T2` 旁路 `Vec` 几何容量模型（`WeakMap<object, VecSimState>`）：
     - `Vec.new()`：`simCap = 0`；`Vec.with_capacity(n)`：`simCap = Math.max(0, n)`；
     - `reserveVec(add)`：仅 `oldLen + add > simCap` 时 `simCap = Math.max(oldLen + add, simCap * 2)`，计 `simVecReallocs += 1`、`simVecCopiedElems += oldLen`、`abstractSteps += oldLen`；
     - `push`：`oldLen + 1 <= simCap` 计 `0` 扩容/`0` 搬移/`+1` 抽象步数；否则 `simCap = Math.max(4, simCap * 2)`，计 `simVecReallocs += 1`、`simVecCopiedElems += oldLen`、`abstractSteps += 1 + oldLen`；
     - `insertVec(idx)`：扩容逻辑同 `push`，未超容计 `abstractSteps += 1 + Math.max(0, oldLen - idx)`；
     - `clearVec`/`pop`/`truncateVec`/`removeVec`：保持 `simCap` 不变，更新实时存活 `len` 与 `slack` 字节；
     - `valClone` 克隆出的新 `VecV` 作为新语义实例登记，初始化 `simCap = Math.max(d.cap, cells.length)`。
   - 实现 64 位参考 ABI 空间效率模型（`t2.memoryDomain`）：
     - 复用 `Runtime` 现有的 `this.typeMeta`、`this.types`（`fields` / `fieldTypes`）与容器 `dicts?.[0]`（`TypeDict.size`），按方案 §3.2 第 3 节定额实时追踪各存活资源的 `{ payload, links, headerTax, slack, padding }`；
     - 内部链接字段（`heap`/`handle`/`gc` 记 `8B`，`arena` 记 `16B`/`24B`）与内嵌动态容器字段（`Vec`/`SlotBuf`/`String`/`BumpArena` 仅在宿主 `rawFieldSum` 中占位算 `padding`，不重复把子堆载荷或子块头加进宿主）绝不双重计账；
     - `null` 结构体字段参照 `TypeDesc.fieldTypes` 区分标量可空与引用/句柄可空（非标量可空 `null` 槽归入 `links = 8B`，防链表尾节点低估链接开销）；
     - 峰值水位采用**整组原子快照**（`curFootprint > peakFootprint` 时同时快照 5 个分量），严格保持不变式 `simPeakFootprintBytes === simPeakPayloadBytes + simPeakLinkBytes + simPeakHeaderTaxBytes + simPeakSlackBytes + simPeakPaddingBytes`；`simPeakFootprintBytes === 0` 时 `spaceEfficiency = null`。
   - 实现确定性四级局部性窗口（`t1.topology` + `t2.memoryDomain.localityScore`）：
     - 8 槽 `(blockId, line64)` LRU 滑动窗口 + 4 槽连续块流步进表 `(blockId, lastLine64)`；
     - 连续块（`Vec`/`[]T`/`[N]T`/`SlotBuf`/`stackbuf`/`ArenaChunk`）：命中窗口或同块相邻行 `|line64 - lastLine64| === 1` → `L1`（权 `1`）；否则 → `L2`（权 `3`）；
     - 独立堆/GC/堆闭包盒单跳：命中窗口 → `L1`；否则 → `L3`（权 `8`）；
     - `handleGet` 成功借出目标：命中窗口 → `L1`；否则 → `L4`（权 `12`）；
     - `N_mem === 0` 时 `localityScore = null`，否则 `N_mem / (1*L1 + 3*L2 + 8*L3 + 12*L4)`。
2. **挂载 `compiler/runtime/{jrt,arena_rt,gc_rt}.ts`**：按 §1.3 清单在全部咽喉点以 `if (this.prof !== null)` 旁路接入，通过可选回调扩展 `ArenaHost` 与 `GcHost`，零语义入侵。
3. **接入 `compiler/src/backend/js/run.ts` 与 `compiler/src/jenny.ts`**：
   - `runOneInner` 入口调 `profBeginTest`，全部 13 个 `return` 路径统一走局部 `finish(outcome)` + 外层 `try/finally` 兜底清栈；
   - `jenny run` 支持 `--profile`（登记进 `knownRunFlags`），`--json --profile` 附加顶层 `costModelVersion: 1`、`arenaStaticStats` 与每项 `outcomes[i].profile`，终端可读模式附加精简 `T1/T2` 摘要（注明“jrt 抽象机参考计数，非原生性能”），不传 `--profile` 逐字符零差异。
4. **扩展 `compiler/tools/state_scan.ts` 与 `state_guard.ts`（`E37`）**：纳入 `compiler/runtime/` 零模块级可变状态守卫与 `--self-test` 正反例，绝不让 `src/state_reset.ts` 导入 `runtime/`。
5. **新增 `compiler/tests/runtime/profiler_tests.ts` 并登记 `E45`**，同步更新 `regress.ts`、`regression_catalog.md` 与 `MEMORY.md` §5。

### 2.2 不改什么

- **不修改 `compiler/src/backend/js/gen.ts` 与 `compiler/src/backend/js/arena_emit.ts`**（函数帧、`profLoopEnter`/`profLoopExit`、`targetInclusive`、`profArenaElided` 归切片 `A2`）。
- 不修改 `jrt` 任何运行期安全语义（`Vec` 最坏情况重分配抓 `STALE_REF`、违例/故障判定、`this.steps` 预算扣减、`nextId`、`gen`）。
- 不修改语言规范、四大真值源生成物、`formal/`、`tools/orchestrator/` 或全局 `docs/tests/fuzz_seeds.json`（实施阶段 fuzz 种子按批次号段写 `docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json`）。
- 不修改 `compiler/src/state_reset.ts`（严守 `E43`）。

### 2.3 必做失败关闭防线清单（Fail-Closed Checklist，按运行期消费点系统清点）

| 编号 | 防线名称 | 覆盖消费点全集 | 失败关闭判定与验证方式 |
| :-: | :--- | :--- | :--- |
| **`FC-PROF-1`** | 零语义入侵 | `jrt.ts`/`arena_rt.ts`/`gc_rt.ts` 全部 `if (this.prof !== null)` 分支 | 分析器严禁读写 `nextId`、`Cell.gen`、`HandleEntry.gen`、`steps`、`budget`、`events`、`minorEvents`；`profile: false` 与 `true` 下所有 `TestOutcome`（除 `profile`）及 `events`/`minorEvents` 逐项全等 |
| **`FC-PROF-2`** | 关态零差异 | `Runtime` 关态路径、`jenny run` 不带 `--profile`（终端与 `--json`）、前置 `check` 失败分支 | 不传 `--profile` 时终端输出、JSON 输出、退出码与基线逐字符一致；关态 `regress` 墙钟耗时增量实测对比（目标 `< 3%`） |
| **`FC-PROF-3`** | 单测异常全出口清栈 | `runOneInner` 全部 13 个 `return` 点（`Fault`/`Violation`/`StepLimit`/`TestFail`/`TypeConfusion`/`Unrunnable`/`leak`/`pass` 等）+ 未归类异常 `throw e` | 统一经局部 `finish()` + `try/finally` 物理兜底调 `profEndTest`，异常中断恒标 `aborted: true` 并清零活跃资源表与 8 槽/4 槽窗口；撤回变异 M2 必红 |
| **`FC-PROF-4`** | `Vec` 内部重分配剥离与 `resId` 连续追踪 | `vec`、`push`、`reserveVec`、`clearVec`、`insertVec`、`pop`、`truncateVec`、`removeVec`、`valClone`、`dropValue("vec")` | 内部重分配 `newRes`/`release` 标记 `internalRealloc = true` 并经 `rebindVecRes` 迁移存活条目，不增 `vecInstances` 也不漏释存活字节；惩罚步数走 `tickBudgetOnly`，不污染 `T2.abstractSteps`；撤回变异 M3 必红 |
| **`FC-PROF-5`** | 全消费点防重计与防漏计 | ① `.clone()` 全 7 处分派（`call` `isBox`/`isGcRef`/用户方法、`callForType` `isGcRef`/用户方法、`callStatic` 用户方法、`builtin` `arena_ptr`/`gc_weak`/`valClone`）与 `copy()` 隔离；② 穿透 `Loc`/`guard` 不重复记拓扑；③ 峰值水位原子快照保五分量求和恒等；④ 嵌套容器/链接不双重计账；⑤ `gc` 释放覆齐 `gcRelease` + `commitWhiteObj` 双路径 | `heap T.clone()` 内部递归传 `internalClone = true` 只计 1 次；非法 `.clone()` 抛 `TypeConfusion` 不计数；`simPeakFootprintBytes === sum(5)` 单测硬断言；撤回变异 M4 必红 |
| **`FC-PROF-6`** | 逐字段确定性 | `JrtProfiler` `nextBlockId`、8 槽窗口、4 槽步进表、`WeakMap`、浮点比率计算 | `beginTest` 重置 `nextBlockId = 1` 及全部映射，不依赖对象地址/时钟/跨测 `rt.nextId`；同测试连续跑两次 `JSON.stringify(p1) === JSON.stringify(p2)` |
| **`FC-PROF-7`** | `E37` + `E43` 双守卫合规 | `compiler/runtime/*.ts`（含 `profiler.ts`）、`state_scan.ts`、`state_guard.ts` | `runtime/` 0 模块级可变状态，`guardRuntime` 拦截未豁免顶层可变状态且 `src/state_reset.ts` 零 `runtime/` 导入；`profiler.ts` 零 `src/` 导入与零 `node:*` 值导入；撤回变异 M1 必红 |
| **`FC-PROF-8`** | CLI 参数失败关闭 | `jenny.ts` `cmdRun` 参数解析与未知 `--` 拦截（`FC-S272-2`） | 仅将 `"--profile"` 加入 `knownRunFlags`，未知 `--xxx` 照旧退出码 `1` 拒绝；前置 `check` 失败分支 JSON 保持原样 |

### 2.4 探针维度、门禁与撤回变异计划

1. **`compiler/tests/runtime/profiler_tests.ts` 覆盖 7 大维度（全部正例内置 `jenny check` 零诊断前置校验）**：
   - ① 关态零影响与开态零语义入侵（覆盖五存储域、析构序、`STALE_REF`、`UAF`、`DOUBLE_DROP`、`RUNTIME_BORROW_VIOLATION`、`StepLimit`）；
   - ② `Vec` 旁路容量模型：`with_capacity(64)` + 64 次 `push`（`vecInstances === 1, simVecReallocs === 0, simVecCopiedElems === 0`） vs `Vec.new()` + 64 次 `push`（`simVecReallocs > 0, simVecCopiedElems > 0`, `abstractSteps` 线性阶）；外加 `reserve`、`clear`、`insert`、`Vec.clone()` 校验；
   - ③ 二维空间效率与局部性区分度（$N = 128$ 个 `i64`）：`Vec<i64>` 顺序遍历 `(> 0.85, > 0.90)` $\gg$ `heap` 单向链表 `(< 0.35, < 0.25)` $>$ `handle(own)` + `handle` 双向链表 `(< 0.25, < 0.15)`，且 `Vec` 顺序遍历 `l3SingleHopChases === 0 && l4DoubleHopHandleChases === 0`；纯标量算术空测 `spaceEfficiency === null && localityScore === null`；五分量求和恒等式断言；
   - ④ 五存储域与安全检查全覆盖：`heap`、`allocStack`、`BumpArena`（确认同 chunk 顺序节点局部性显著高于散落 `heap` 节点）、`newHandle`（含释放后再建命中 `handleReusedSlots`）、`gc`（含 `gcObjs` 分配与回收、`gcKaGuards`/`gcKbGuards`）、`SlotBuf`、`.clone()`（含 `heap T.clone()` 不双计、用户 `impl Clone`、内建容器 `clone`）与聚合 `copy()`、`fenceBorrow`、`boundsChecks`（含 `uncheck` 不计入）及 `@extern` `hasExternStubs: true`；
   - ⑤ 异常出口零跨测污染：同一 `Loaded` 先跑 `Fault` / `Violation` / `StepLimit`（`aborted === true`），紧接跑纯标量空测，断言第二条全部计数严格为 `0`、`spaceEfficiency === null`、`localityScore === null`；
   - ⑥ 逐字段确定性：连续两次独立运行 `JSON.stringify(p1) === JSON.stringify(p2)`；
   - ⑦ 真实 CLI 子进程测试：`node src/jenny.ts run` 对照（无 `--profile`、`--profile`、`--json`、`--json --profile`、`check` 失败 + `--json --profile`）。
2. **提交态验证与门禁**（命中实施 SOP §5 例外，触及 `state_scan.ts` / `state_guard.ts`）：
   - `node tools/state_guard.ts --self-test`；
   - 导出副本上执行 `node tools/regress.ts --full --with-cli`（含 `E37`、`E43` 及新增 `E45`）与 `node tools/regress.ts --catalog`；
   - 对比 `develop` 与本分支默认 `node tools/regress.ts` 墙钟耗时并回填实测增量（目标 `< 3%`）；
   - 新种子 fuzz：已核实 `339000000` 在全局 `docs/tests/fuzz_seeds.json` 中未使用且落在本批次号段 `[339000000, 339001000)` 内，实施阶段将运行 `node tools/fuzz.ts --n 3000 --seed 339000000 --show 0` 并新建登记到 `docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json`；
   - 导出副本上执行 4 刀撤回变异（**M1** `profiler.ts` 顶层加 `let leak = 0;` → `E37` 红；**M2** 撤回 `runOneInner` 异常出口 `profEndTest` → 跨测隔离单测红；**M3** `Vec.push` 不走 `simCap` → `with_capacity` 单测红；**M4** `handleGet`/`box` 错归 `L1` 或漏计块头税 → 二维评分区分单测红）。

---

## 3. 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **`totalSemanticAllocs` 聚合口径**（依据：方案 `v3` §3.3 `byDomain` 定义）：拟按语义分配次数口径定义为 `heapBoxes + vecInstances + strBufs + slotBufs + stackBufs + arenaInstances + handleFreshSlots + handleReusedSlots + gcObjs`（不含非次数单位的 `stackSlots`/`arenaBytes` 以及随 `BumpArena.new` 同创的初始 `arenaChunks`，避免一次 `BumpArena.new()` 被记为 `2` 次语义分配）。请确认。
2. **`strBufs` 空动态串过滤口径**（依据：方案 `v3` §3.3 行 184 注释“`动态非空 String 缓冲新建数（不含静态字面量）`”）：拟在 `Runtime.string(text, site)` 中仅对非空动态串（`text.length > 0`）计入 `strBufs` 与动态 `String` 存活字节，与原生空串零堆分配口径对齐；`String.new()` / `clearStr()` 的空串 `""` 与 `literal()` 静态串均不计入 `strBufs`。请确认。
3. **防重复记账两项工程口径**（依据：方案 `v3` §3.3 挂载表末行、交接单 §2.2/§2.5）：① 穿透 `Loc` / `guard` 包装时不重复记拓扑访存（句柄访问仅在 `handleGet` 成功借出时过 8 槽窗口记一次 `L4`/`L1`，与交接单 §2.5 `handle 链表 localityScore < 0.15` 断言一致）；② `heap T.clone()`（`jrt.ts:7080`）内部递归调用内层 `clone` 时跳过重复计数，保证单次显式 `b.clone()` 精确计 `explicitClones += 1`（与 `Vec<T>.clone()` 走 `valClone` 只计外层 1 次一致）。请确认。
4. **`E43` `lower_import_guard.ts` 是否同步纳入 `runtime/profiler.ts`**（依据：交接单 §2.1 要求 `profiler.ts` 符合 `E43`、但 §2 文件列表未列 `lower_import_guard.ts`）：新建 `compiler/runtime/profiler.ts` 本身零 `src/` 导入、零 `node:*` 导入，天然合规。请确认实施阶段是保持不改 `lower_import_guard.ts`，还是顺手将 `"runtime/profiler.ts"` 加入 `RT_ISOLATED_FILES` 与 `collectManagedFiles`（2 行）由 `E43` 常驻锁死。

---

## 4. 实施详情与第 0 步核对补充落实（提交 `59a3fce7`）

- **改动性质**：根本实现（无临时补丁，无需登记退役计划）。
- **台账同步**：无需更新台账（本单不涉及既有 `D`/`T`/`G` 台账编号）。
- **提案同步**：无（本单落地的是工程方案 `2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md` v3，非 `docs/design/specs/proposal/` 提案）。

### 4.1 交付清单

| 文件 | 变更 | 说明 |
| :--- | :--- | :--- |
| `compiler/runtime/profiler.ts` | 新增（1137 行） | 纯旁路 `JrtProfiler` 账本模块：零模块级可变状态、零 `src/` 导入、零 `node:*` 值导入；导出 `ProfileCounterSet`、`FnHotspotEntry`、`LoopHotspotEntry`、`TestProfileReport`（`costModelVersion: 1`）与 `JrtProfiler`；含 `Vec` 旁路几何容量状态机（`WeakMap<object, VecSimState>`）、64 位 ABI 存活字节分解与整组原子峰值水位（含 `fp === peakFootprint && curPayload > peakPayload` 同水位重载优先刷新）、纯 JS 确定性 `utf8ByteLength`、8 槽 `(blockId, line64)` LRU 滑动窗口 + 4 槽连续块流步进表 `L1`–`L4` 分类器 |
| `compiler/runtime/jrt.ts` | 修改（+546 / -...） | `RuntimeOptions` 新增 `profile?: boolean`；新增 `private readonly prof`、`tickBudgetOnly`（单份预算逻辑，`tick` 复用之）、`profBeginTest`/`profEndTest`、`noteExplicitClone`、`splitValueBytes`；`newRes`/`release` 增 `internalRealloc` 参数仅作旁路剥离，零修改 `this.res`/`events`/`goldenRecorder`；在全部分域分配/更新/释放、访问拓扑、`copy`、用户 `drop`、边界检查、围栏借用、全部 7 处 `.clone()` 分派点挂载 `if (this.prof !== null)` |
| `compiler/runtime/arena_rt.ts` | 修改（+38 / -...） | `ArenaHost` 新增可选旁路回调 `onProfArenaNew`/`Chunk`/`Alloc`/`Drop`/`Access`/`RtCheck` 与 `onProfBoundsCheck`；在 `arenaNew`/`arenaAllocObj`/`arenaAllocStr`/`arenaAllocSlice`/`arenaAllocSliceFill`/`arenaSubSlice`/`resolveObjSlot`/`arenaAccess`/`arenaSliceElemBorrowMut` 挂载 |
| `compiler/runtime/gc_rt.ts` | 修改（+11） | `GcHost` 新增可选旁路回调 `onProfGcAlloc`/`Drop`/`Guard`；在 `gcAlloc`、`gcRelease` + `commitWhiteObj`（双释放路径）、`gcEnterGuard`、`gcUpgradeGuard`、`gcWriteCheck` 挂载 |
| `compiler/src/backend/js/run.ts` | 修改 | `TestOutcome` 新增 `readonly profile?: TestProfileReport`；`runOneInner` 入口调 `rt.profBeginTest(name, tempMark0)`，全部 13 个 `return` 路径收口到局部 `finish(outcome)`，外层 `try/finally` 以 `profFinalized` 守卫保证单次结算与未归类异常兜底清栈；`runOne` 展开保留 `minor` 与 `profile` |
| `compiler/src/jenny.ts` | 修改 | `USAGE`/`runUsage`/`knownRunFlags`（`FC-S272-2`）新增 `--profile`；`cmdRun` 透传 `profile: true` 给 `load`；`--json --profile` 附加顶层 `costModelVersion: 1`、`arenaStaticStats: ld.arenaStats` 与每项 `outcomes[i].profile`；终端 `--profile` 打印精简 `T1/T2` 参考摘要（注明非原生硬件性能）；不带 `--profile` 及前置 `check` 失败分支输出零差异 |
| `compiler/tools/state_scan.ts` | 修改 | 导出 `runtimeDir = join(compilerDir, "runtime")` 并更新顶部扫描范围注释 |
| `compiler/tools/state_guard.ts` | 修改 | 新增 `RuntimeStateExemption`、`RUNTIME_STATE_EXEMPTIONS = []`、`guardRuntime()` 与 5 条 `runtime/` 守卫 `--self-test` 正反例（共 27 项）；主流程独立扫描 `scanState(runtimeDir)`，**不修改 `src/state_reset.ts`** |
| `compiler/tools/lower_import_guard.ts` | 修改 | 按第 0 步核对补充第 4 条，将 `"runtime/profiler.ts"` 加入 `RT_ISOLATED_FILES` 与 `collectManagedFiles`，并新增 1 条 `--self-test` 反例（共 30 项） |
| `compiler/tools/regress.ts` | 修改 | 末尾新增 **`E45`**（`jrt 旁路计数分析器` → `tests/runtime/profiler_tests.ts`），同步总项数说明 `E1–E45` |
| `compiler/tests/runtime/profiler_tests.ts` | 新增（935 行） | 12 组端到端单测（全部正例内置 `frontendRun` 零诊断过检校验），覆盖全部 7 大探针维度与第 0 步核对补充 |
| `docs/design/specs/tests/regression_catalog.md` | 修改 | 登记 `E45` 行，同步 `E37`/`E43` 守卫扩展与 `E1–E45` 说明 |

### 4.2 第 0 步核对补充逐项落实（`claude-acceptance` `e33f0c4d`）

1. **`totalSemanticAllocs` 口径**：已在 `profiler.ts` `ProfileCounterSet` 注释中明确公式 `heapBoxes + vecInstances + strBufs + slotBufs + stackBufs + arenaInstances + handleFreshSlots + handleReusedSlots + gcObjs` 及排除 `arenaChunks`/`stackSlots`/`arenaBytes` 的理由；单测 #5 硬断言一次 `BumpArena.new()` 仅使 `totalSemanticAllocs` 加 `1`。
2. **`strBufs` 非空动态串口径**：`Runtime.string` 仅在 `text.length > 0` 时计 `strBufs` 与存活字节；`releaseStr` 对未登记空串静默忽略；`arenaAllocStr` 仅计 `arenaBytes`；单测 #6 覆盖 `String.from_str("")` 空串零计数与释放不扣负。
3. **两项防重复记账**：穿透 `Loc`/`guard` 不重复记拓扑（`handleGet` 仅在成功借出点记一次 `L4`/`L1`）；`call` `isBox` 分支内部递归传 `internalClone = true` 保证单次 `heap Small.clone()` 只计 `explicitClones === 1`；`valClone` 内层新建 `Vec`/`heap` 仍计 `vecInstances`/`heapBoxes` 而不计 `explicitClones`；单测 #8 实测覆盖。
4. **`E43` 纳入 `runtime/profiler.ts`**：已加入 `RT_ISOLATED_FILES` 与 `collectManagedFiles`，补 1 条 `--self-test` 反例（`30/30` 通过）。
5. **回归项号 `E45`**：已统一按 `E45` 登记到 `regress.ts`、`regression_catalog.md` 与 `MEMORY.md` §5。
6. **`FC-PROF-1` 扩展禁触清单**：所有分析器分支不读写 `this.res`、`Res.live`/`Res.rc` 与 `this.goldenRecorder`；`internalRealloc` 仅作用于 `if (this.prof !== null)` 分支；单测 #1 额外断言 `rt.leaks(mark)` 在关态与开态完全一致。
7. **`tickBudgetOnly` 单份预算逻辑**：`tick(cost)` 先记 `onAbstractStepOnly(cost)` 再调用 `tickBudgetOnly(cost)`，`rawJrtBudgetSteps` 在预算判断前累加；单测 #2 断言 `rawJrtBudgetSteps === rt.stepCount` 差值（覆盖 `Vec.push` 惩罚路径）。
8. **`profEndTest` 单次结算**：`runOneInner` 同时具备 `profFinalized` 守卫与 `JrtProfiler.active` 守卫；`aborted = outcomeKind !== "pass"`；单测 #1 覆盖带 `minor: 1` 的弱柄测试同时保留 `minor` 与 `profile`。
9. **用户已定 Q5 阈值零放宽**：严格保留 `Vec (> 0.85, > 0.90)`、`heap 链表 (< 0.35, < 0.25)`、`handle 链表 (< 0.25, < 0.15)` 原阈值实测通过。

---

## 5. 失败关闭防线落点核对（`FC-PROF-1`～`FC-PROF-8`）

| 编号 | 落点（`文件:行号`） | 核对结论 |
| :-: | :--- | :--- |
| **`FC-PROF-1`** | `compiler/runtime/jrt.ts:1275-1305`、`3895-3908` 及全部 `if (this.prof !== null)` 旁路点；`arena_rt.ts` / `gc_rt.ts` 可选回调 | 零修改 `nextId`/`gen`/`steps`/`budget`/`events`/`minorEvents`/`this.res`/`goldenRecorder`；单测 #1 关态/开态逐字段 + `leaks` 全等 |
| **`FC-PROF-2`** | `compiler/runtime/jrt.ts:1066`（默认 `prof = null`）；`compiler/src/jenny.ts:424,442,479,527-530,541` | 不传 `--profile` 输出与基线逐字符零差异；前置 `check` 失败分支 JSON 保持原样；关态 9 项 `jrt` 子集耗时实测 `-0.55%` user / `-3.2%` real |
| **`FC-PROF-3`** | `compiler/src/backend/js/run.ts:279-286,331-394`；`compiler/runtime/profiler.ts:310-375` | `runOneInner` 全部 13 个出口走 `finish()` + `try/finally` 单次兜底清栈；异常 `aborted: true`；撤回变异 M2 变红 |
| **`FC-PROF-4`** | `compiler/runtime/jrt.ts:5452,5511,5553`（`tickBudgetOnly`）、`3895-3908`（`internalRealloc`）、`5463-5572`（`rebindVecRes`）；`compiler/runtime/profiler.ts` `VecSimState` | 内部伪造重分配 `Res` 与惩罚步数完全剥离出 `T1`/`T2.abstractSteps`；`rawJrtBudgetSteps === ΔstepCount`；撤回变异 M3 变红 |
| **`FC-PROF-5`** | `compiler/runtime/jrt.ts:7336,7451,7459,7479,7561,7579,7943,8001,8019`（全 7 处 `.clone()` 汇入 `noteExplicitClone`）；`gc_rt.ts` `gcRelease` + `commitWhiteObj`；`profiler.ts` 峰值整组原子快照（同水位重载优先） | 无重计、无漏计；`simPeakFootprintBytes === sum(5)` 单测硬断言；撤回变异 M4a 变红 |
| **`FC-PROF-6`** | `compiler/runtime/profiler.ts` `beginTest`/`resetPerTestState`（重置 `nextBlockId = 1`、8 槽窗口、4 槽流表、存活表与 `WeakMap`） | 同测连续运行两次 `JSON.stringify(p1) === JSON.stringify(p2)`（单测 #11 通过） |
| **`FC-PROF-7`** | `compiler/tools/state_scan.ts:32,44`；`compiler/tools/state_guard.ts:33,103-130,212-244`；`compiler/tools/lower_import_guard.ts:80,397,497` | `E37` 扫 `runtime/` 0 项（自检 27/27）；`E43` 扫 25 文件 0 违规（自检 30/30）；`src/state_reset.ts` 未修改；撤回变异 M1 变红 |
| **`FC-PROF-8`** | `compiler/src/jenny.ts:395,409-417` | 仅将 `"--profile"` 加入 `knownRunFlags`，未知 `--xxx` 照旧退出码 `1` 拒绝（单测 #12 验证） |

---

## 6. 提交态实测与门禁验证（@ `59a3fce7`，导出副本执行）

### 6.1 G2 先写用例跑红记录
- 实现代码未合入前，先编写 `compiler/tests/runtime/profiler_tests.ts`（全部正例经内置 `frontendRun` 零诊断通过），首跑在用例 1 即按预期转红：`AssertionError: profile: true 必须挂 profile`。

### 6.2 `E45` 单测与 Q5 二维内存域实测数值
- `cd compiler && node tests/runtime/profiler_tests.ts`：**`12 / 12` 通过**（耗时 `1.1s`）。
- 用例 3（$N = 128$ 个 `i64`）实测二维评分（均严守用户 Q5 原阈值，未放宽）：

| 对比组（$N = 128$） | `spaceEfficiency`（阈值） | `localityScore`（阈值） | 峰值字节分解（`payload / links / headerTax / slack / padding = footprint`） | 拓扑分布（`L1 / L2 / L3 / L4`） |
| :--- | :---: | :---: | :--- | :--- |
| `bench_vec_128`（`Vec<i64>`） | **`0.9624`**（`> 0.85` ✅） | **`0.9846`**（`> 0.90` ✅） | `1024 / 0 / 40 / 0 / 0 = 1064` | `127 / 1 / 0 / 0` |
| `bench_heap_list_128`（`heap` 单向链表） | **`0.2500`**（`< 0.35` ✅） | **`0.1255`**（`< 0.25` ✅） | `1024 / 1024 / 2048 / 0 / 0 = 4096` | `172 / 0 / 40852 / 0` |
| `bench_handle_dlist_128`（`handle` 双向链表） | **`0.1244`**（`< 0.25` ✅） | **`0.0855`**（`< 0.15` ✅） | `1024 / 3064 / 4136 / 8 / 0 = 8232` | `7 / 0 / 0 / 248` |
| `pure_scalar`（纯标量算术） | **`null`** ✅ | **`null`** ✅ | `0 / 0 / 0 / 0 / 0 = 0` | `0 / 0 / 0 / 0` |

### 6.3 回归门禁、守卫自检、影响面、补丁普查与模糊测试（全部在 `59a3fce7` 导出副本上实测）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `E37` 自检 | `node tools/state_guard.ts --self-test` | ✅ `27 / 27` 通过（+5 条 `runtime/` 守卫正反例） |
| `E43` 自检与守卫 | `node tools/lower_import_guard.ts` | ✅ 扫描 25 个文件（含 `runtime/profiler.ts`），0 处违规（白名单 2 项命中 2 处）；自检 `30 / 30` 通过 |
| 回测清单覆盖 | `node tools/regress.ts --catalog` | ✅ 出处 309 个 ID，清单 309 个 ID，一致 |
| 全量回归 + CLI 交叉校验 | `node tools/regress.ts --full --with-cli` | ✅ **`45 / 45` 通过 + `E16x`（2875 条 × 6 遍含逐条起进程，差异 0，232.3s）**；总耗时 `410.6s`（其中 `E1–E45` `178.3s`；四大真值源 `E1`/`E2`/`E3`/`E26` 零漂移，`E19` `tsc 0 错误`，`E37` `src 16 / runtime 0` 一致，`E43` `0 违规`，`E45` `12/12`） |
| 影响面扫描 | `node tools/impact_scan.ts <develop> <59a3fce7>` | ✅ 可比文件 `7229 / 7229` 相同，新增拒绝 `0`、新增接受 `0`、其他变化 `0`（与空 `impact-predict` 完全吻合） |
| 补丁普查 | `python3 docs/tests/patch_census.py`（`develop` vs `59a3fce7`） | ✅ **全 7 项指标零增量**：合计 `S=67, F=27, T=9, R=277, W=125, K=41, G=10` 与 `develop` 完全一致（`runtime/jrt.ts` `0/0/0/65/1/9/0` 无变化；`compiler/src/` 仅薄接入 `run.ts` 与 `jenny.ts`） |
| 新种子模糊测试 | `node tools/fuzz.ts --n 3000 --seed 339000000 --show 0` | ✅ 变异体 `2031`（跳过 `969`），参考执行 `105569` 步，R5b 不可达变多 `0`，接受 `328`（干净 `267`、未验证 `61`），**健全性缺陷 `0`（内存）/ `0`（类型）、审计缺陷 `0`**；已登记至 `docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json`（号段 `[339000000, 339001000)`，`phase: "IMPLEMENTING"`） |

### 6.4 关态墙钟耗时对照实测（`develop` `d5703bbe` vs `59a3fce7`，双导出副本）
- **专项 `jrt` 执行子集（9 项：`E18,E20,E21,E22,E23,E24,E32,E33,E41`，最直接反映 `jrt` 关态路径开销）**：
  - `develop`（`d5703bbe`）：`59.9s`（`real 60.01s`, `user 76.36s`, `sys 4.16s`）
  - `59a3fce7`：**`58.0s`**（`real 58.06s`, `user 75.94s`, `sys 4.08s`）→ **`-3.2%` real / `-0.55%` user**（关态零可测开销，远优于 `< 3%` 目标）。
- **全套默认 `node tools/regress.ts`**：
  - `develop`（`E1–E44`）：`174.7s`（`real 174.84s`, `user 232.89s`）
  - `59a3fce7`（`E1–E45`，含新增 `E45` `1.1s–1.2s` 与 `E37` 新增 `runtime/` 扫描 + 5 自检 `+1.1s–1.2s`）：
    - 独立运行一次：`188.9s`（`real 189.04s`, `user 240.25s`，该次纯检查器项 `E16`/`E9` 受宿主机抖动偏高 `+6.6s`；剔除 `E45` 与 `E37` 新增项后 `user` 增量 `+2.1%`）；
    - `--full --with-cli` 轮内 `E1–E45` 分段合计：`178.3s`（含 `E45` `1.1s` 与 `E37` 增量 `+1.1s`，总增量 `+2.06%`，同口径 `E1–E44` 增量 **`+0.80%`**）。

### 6.5 撤回变异实测（全 4 刀在临时导出副本执行，未改工作区）

| 变异 | 注入内容 | 执行命令 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **M1** | 在 `compiler/runtime/profiler.ts` 顶部追加 `let leak = 0;` | `node tools/state_guard.ts` | ✅ 预期变红（`exit=1`）：`❌ runtime/ 禁止未豁免的模块级可变状态：runtime/profiler.ts#leak（let，行 1139；顶层 let / var）` |
| **M2** | 注释掉 `runOneInner` `catch` 与 `finally` 的 `profEndTest` | `node tests/runtime/profiler_tests.ts` | ✅ 预期变红（`exit=1`）：`AssertionError: profile: true 必须挂 profile`（`profiler_tests.ts:163`） |
| **M3** | `onVecPush` 跳过 `oldLen + 1 > st.simCap` 判定恒记扩容 | `node tests/runtime/profiler_tests.ts` | ✅ 预期变红（`exit=1`）：`with_capacity(64)` `simVecReallocs` `actual: 64, expected: 0`（`profiler_tests.ts:358`） |
| **M4** | 将 `onSingleHopAccess`/`onDoubleHopHandleAccess` 的 `L3`/`L4` 错归为 `L1` | `node tests/runtime/profiler_tests.ts` | ✅ 预期变红（`exit=1`）：`AssertionError: heap 链表 localityScore 应 < 0.25，实为 1`（`profiler_tests.ts:542`） |

---

## 7. 没做 / 交接

- 按交接单 §3 边界，未修改 `compiler/src/backend/js/gen.ts` 与 `compiler/src/backend/js/arena_emit.ts`：`TestProfileReport.targetInclusive` 当前恒置 `null`、`topFunctions`/`topLoops` 恒置 `[]`、`inLoop*` 与 `arenaDynamicElidedHits` 保持 `0`，全部留待后续切片 `A2`（函数帧/循环钩子与 `targetInclusive` 归属隔离）与切片 `B`（`tools/std_test.ts`）启用。
- 已完成本地自检与全量提交态验证，移交 `claude-acceptance` 独立验收。

---

## 8. 返工记录（提交 `f20ea9ae`，补齐 `E45` 两处防重计锁断言）

- **退回来源**：[`2026-12-02_jrt_profiler_a1_acceptance.md`](../../tests/2026-12-02_jrt_profiler_a1_acceptance.md)（`claude-acceptance` `071810c7`：`test_gap`，撤回变异 `A2` / `A5` 下 `E45` 仍全绿）。
- **改动性质**：根本补测（仅扩充 `compiler/tests/runtime/profiler_tests.ts` 与同步 `docs/design/specs/tests/regression_catalog.md`，无临时补丁，无需更新台账，未触碰任何编译器或运行时实现代码）。
- **具体改动（`f20ea9ae`）**：
  1. `compiler/tests/runtime/profiler_tests.ts` 用例 **4b**：将宽松断言 `aggCopyInstances >= 1 && aggCopyFields >= 2` 收紧为精确断言 `aggCopyInstances === 2`、`aggCopyFields === 4`（对应 `read_small(*g)` 与 `val sm2 = sm` 两次 `Small` 复制）；
  2. 新增用例 **4d**（`heap Vec<i64>.clone()` 经 `isBox` → 内建 `valClone` 防重计锁）：通过泛型 `clone_any<T: Clone>` 触发 `heap Vec<i64>.clone()`，精确断言 `explicitClones === 1`、`heapBoxes === 2`、`vecInstances === 2` 与五分量求和恒等式；
  3. 新增用例 **4e**（嵌套结构体按值复制精确断言）：构造 `Outer { left: Inner, right: Inner, tag: i64 }` 对照组（`nested_construct_only` vs `nested_construct_and_copy`），精确断言仅构造为 `2` 实例 / `4` 子槽（两个 `TrivialCopy` 临时字段经 `rt.take` 各复制 1 次 `Inner`）、再加外层 `val o2: Outer = o1` 后为 `3` 实例 / `11` 子槽，精确增量 `ΔaggCopyInstances === 1`、`ΔaggCopyFields === 7`（`Outer` 3 + `left` 2 + `right` 2）；
  4. `docs/design/specs/tests/regression_catalog.md` `E45` 行同步为 `14 / 14`。

### 8.1 返工撤回变异实测（@ `f20ea9ae` 临时导出副本执行，未改工作区）

| 变异 | 注入内容 | 执行命令 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **A2** | 将 `jrt.ts` `builtin()` 内建 `valClone` 分支 `if (!internalClone) this.noteExplicitClone();` 改为无条件 `this.noteExplicitClone();` | `node tests/runtime/profiler_tests.ts` | ✅ 预期变红（`exit=1`）：`AssertionError [ERR_ASSERTION]: heap Vec<i64>.clone() 仅计 1 次 explicitClones，不双计内建 valClone`（`actual: 2, expected: 1`，`profiler_tests.ts:758:10`） |
| **A5** | 去掉 `jrt.ts` `copy()` 里的 `if (depth === 0)` 条件，改为无条件 `this.prof.onAggCopyInstance();` | `node tests/runtime/profiler_tests.ts` | ✅ 预期变红（`exit=1`）：`AssertionError [ERR_ASSERTION]: 嵌套结构体外层按值复制 1 次后总计 aggCopyInstances === 3`（`actual: 5, expected: 3`，`profiler_tests.ts:800:10`） |

### 8.2 返工提交态回归实测（@ `f20ea9ae`）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| `E45` 常驻单测 | `cd compiler && node tests/runtime/profiler_tests.ts` | ✅ **`14 / 14` 通过**（全部正例内置 `frontendRun` 零诊断通过） |
| 实施期回归 | `cd compiler && node tools/regress.ts` | ✅ **`45 / 45` 通过**（`E19` `tsc 0 错误`、`E37` `src 16 / runtime 0` 一致、`E43` 25 文件 0 违规 / 自检 `30/30`、`E45` `14 / 14`；本轮仅改测试与目录，按实施 SOP §5 未重跑 `--full --with-cli`） |
| 回测清单覆盖 | `cd compiler && node tools/regress.ts --catalog` | ✅ 出处 309 个 ID，清单 309 个 ID，一致 |

---

## 需留意事项（告知）

- 交接单 §5 第 2 条括号中笔误写作“（含 `E37`、`E43` 及新增 `E44`）”，经第 0 步核对裁断并按实测统一登记为 **`E45`**，已同步更新 `regress.ts`、`regression_catalog.md` 与 `MEMORY.md` §5。
- 按第 0 步核对补充第 4 条，顺手将新建 `compiler/runtime/profiler.ts` 纳入 `E43` `compiler/tools/lower_import_guard.ts`（`RT_ISOLATED_FILES`、`collectManagedFiles` 与 1 条 `--self-test` 反例），确保 `FC-PROF-7` 零 `src/` 导入防线由常驻门禁硬守。
- 实施阶段新种子 fuzz 已按批次 `B-20261201-jrt-profiler-a1` 号段 `[339000000, 339001000)` 分配 `339000000` 并登记在 `docs/orchestrator/batches/B-20261201-jrt-profiler-a1/fuzz_seeds.json`（未碰全局 `docs/tests/fuzz_seeds.json`），后续验收轮取号请从 `339000001` 顺延。

---

## 流程摩擦

无
