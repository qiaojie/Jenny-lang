# T-20261201-s2-7-1-fallback-trace：`S2.7-1` `jrt` 后备追踪 `gcCollectCycles` 与两遍清扫，落地 `G-48`

- **执行方：** `agy-code`（实施线）；独立验收：`claude-acceptance`（`opus-high`）
- **交接单：** [`docs/handoff/T-20261201-s2-7-1-fallback-trace.md`](../../handoff/T-20261201-s2-7-1-fallback-trace.md)
- **所属波次：** [`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) Wave 2 `S2.7` 第 1 单（共 2 单，串行先 `S2.7-1` → 后 `S2.7-2`）
- **工作分支：** `orch/T-20261201-s2-7-1-fallback-trace`（对照基准：`develop` / `origin/develop` @ `f965b620`）
- **落地的规范缺口 / 台账：** [`G-48`](../../ledger/spec_gap_ledger.md)（B 级卷间矛盾，用户 2026-12-01 已选 A；不动 `T17`）
- **状态：** 📋 第 0 步设计卡待核对（核对线放行后进入编码实现）

---

## 0. 第 0 步设计卡（对照 `HEAD = e3df4989`）

### 0.1 基准 `HEAD` 与现状逐项核对（附实时 `文件:行号`）

- **基准提交：** 工作分支 `HEAD = e3df4989`（起点 `origin/develop` = `f965b620`，已包含 `S2.6-3` 合入 `39ddb031`、`B3` `GcTeardownK7.tla` 与 `G-48` 登记 `f965b620`）。
- **现状核对（交接单 §0 第 1 条全部 7 项实测）：**

| # | 核对项 | 实时 `HEAD` 精确位置 | 现状与可复用接口 |
| :-: | :--- | :--- | :--- |
| 1 | `gcMarkFromRoots` 的 `clearMarksAfter: false` 分支 | `compiler/runtime/gc_rt.ts:2004-2116`（核心复位分支 `:2108-2112`） | 扫描 `domain.shadowTop`（`:2019-2028`）与 `domain.compositeRootsHead`（含句柄表 `Live`/`Deferred`，`:2031-2059`），经显式 `domain.markStack`（`:2062-2092`）与 `visitGcObj`（`:1501-1517`）迭代置 `JN_GC_FLAG_MARKED`。`finally` 块中 `domain.markStack.length = 0`，仅当 `opts.clearMarksAfter === true` 时清 `MARKED`；传 `false` 即保留全部存活对象 `MARKED` 位并返回 `{ marked, directRoots }` |
| 2 | `detachByDesc` 的 `onEdge` 回调 | `compiler/runtime/gc_rt.ts:1960-1997`（共用核心 `walkDescSlotsIterative` `:1533-1920`、`GcEdgeSlotRef` `:154-161`） | 入口先做 `isGcObjEntity(obj)` 断言（`FC-11`），随后以显式栈遍历 14 种 `RuntimeGcTypeDesc`（`isDetach = true`），不释放 `Box`/`Vec`/`SlotBuf` 原生壳，对每条非空强 `gc` 边调用 `onEdge({ container, key, path, target, clearSlot })`；`clearSlot()` 精确闭合该边所在宿主槽位并置 `null` |
| 3 | 弱侧表失效函数与升级/判活判定 | `compiler/runtime/gc_rt.ts:919-944`（`gcWeakInvalidate`）、`:961-998`（`gcWeakUpgrade`）、`:1001-1012`（`gcWeakIsAlive`） | `gcWeakInvalidate(host, obj, site)` 在 `obj.weakEntryIdx >= 0` 时 O(1) 清 `entry.obj = null`、`obj.weakEntryIdx = -1`、推进 `entry.gen`（触顶 `genMax` 则置 `entry.retired = true`）并发 `gc_weak`（`op: "invalidate"`）。`gcWeakUpgrade` / `gcWeakIsAlive` 均先判 `entry.obj === null \|\| entry.gen !== gen`，因此在清扫第 3 步失效弱项后、即使尚未置 `JN_GC_FLAG_DEAD`（`G-48`），`upgrade()` / `is_alive()` 已立即按 C15 规范化返回 `null` / `false` |
| 4 | 归零级联析构与钩子故障处理 | `compiler/runtime/gc_rt.ts:537-621`（核心循环 `:566-618`）与 `compiler/runtime/jrt.ts:3467-3500` | `gcRelease` 在 `rc` 归零时先 `gcWeakInvalidate`（`:558-560`），再入 `domain.destroyQueue`；外层设 `destroying = true; inFinalizer = true;` 迭代弹队、置 `DEAD`、从 `liveObjs` 删、发 `gc_dead(cause: "rc_zero")` 与 `drop_event`、调 `host.dropValue(cur.cell.value, site)`（`:585`）。遇 `Fault` 时记 `firstFault`、置 `teardownFaulting = true`，继续排空队列；二次 `Fault` 记 `escalatedTeardownFault = Fault("FAULT_DURING_TEARDOWN")`（注：`S2.4-3` 仍把剩余队列排空，`jrt_tests.ts:3524` 锁死此既有行为），`finally` 复原 `destroying`/`inFinalizer`/`teardownFaulting` 后重抛 |
| 5 | `GcObj` 合成析构里“非 `gc` 字段原生 teardown”执行位置 | `compiler/runtime/gc_rt.ts:585` → `compiler/runtime/jrt.ts:3445-3632`（`Runtime.dropValue`） | 由 `Runtime.dropValue(v, site, alreadyTracked)` 按 `v.k` 全部分支执行：`rec`（`:3451-3502`，逆声明序析构字段、`finally` 标 `v.mv.add(name)`，仅本分支有 `inFinalizer` `Fault` 续做循环 `:3468/:3487`）、`enum`（`:3503-3521`）、`box`（`:3522-3533`）、`vec`（`:3534-3543` → `dropDetachedCells` `:3379-3435`）、`slotbuf`（`:3544-3561`）、`str`/`res`/`hfn`/`handle`/`arena`/`guard`/`gc`/`gc_guard`（`:3562-3606`）。Pass 1 拆边将强 `gc` 槽清为 `null` 后，`dropValue(null)` 为空操作，其余原生壳与非 `gc` 钩子照常执行 |
| 6 | `in_finalizer` / `destroyQueue` 门控 | `compiler/runtime/gc_rt.ts:290, 296-298`；`compiler/runtime/gc_audit.ts:240-255`；`compiler/runtime/jrt.ts:1513-1521, 1813-1867` | 静止安全点唯一谓词 `isQuiescentSafepoint(domain)`（`gc_audit.ts:240-242`）校验 `!domain.closed && !domain.destroying && !domain.inFinalizer && domain.destroyQueue.length === 0`，被 `shouldTriggerAutoAuditOnAlloc` 与 `Runtime.endGcDomain` 共用；四处托管分配入口为 `jrt.ts` 的 `gcAllocFromLoc`（`:1805`）、`gcFnFromLoc`（`:1822`）、`gcAlloc`（`:1835`）、`gcFn`（`:1857`） |
| 7 | 黄金事件流 `gc_sweep` 预留事件 | `compiler/runtime/golden_stream.ts:25, 32, 61-68, 120-128, 188, 201, 324-331, 418-434` | `schema_version: 1` 已冻结 `gc_sweep`（`{ seq, kind: "gc_sweep", phase: "begin"\|"detach"\|"end", whiteCount?, objId?, targetId?, site }`）与 `gc_dead`（`cause: "rc_zero"\|"sweep"`）及其严格校验器，**无需改动 `golden_stream.ts` 任何字符** |

---

### 0.2 流水线逐阶段核对、无平行状态表确认与 `G-48` 逐文件清理清单

#### A. 按 `compiler_architecture_guide.md §1` 逐阶段消费方核对（SOP §4.2 第 2、3 项）

| 流水线阶段 | 模块 | 本单是否改动 | 核查结论 |
| :--- | :--- | :-: | :--- |
| 1. 前端解析与门禁 | `frontend/*`、`verify/syntax_checker.ts` | 否 | 不改语法、不加 `.jn` 手动收集 API（`next/03 §13.4`） |
| 2. Core 去糖与名字解析 | `core/*`、`resolve/*` | 否 | 不新增/修改任何 AST 节点与语义字段（SOP §4.2 第 3 项：AST 节点构造与浅拷贝触点为 **0**） |
| 3. 类型、所有权与证明 | `verify/type_wellformed.ts`、`verify/decl_check/*`、`verify/borrow_cfg/*`、`verify/ownership_checker.ts`、`verify/bounds_prover.ts`、`verify/effect_inferencer.ts`、`verify/gc/*` | 否 | 静态规则与诊断码零改动 |
| 3.5 共用降级层 | `backend/lower/*` | 否 | `RuntimeGcTypeDesc`、`typeTable`、影子帧与复合根计划原样复用 |
| 4. 参考后端与 CLI | `backend/js/gen.ts`、`backend/js/run.ts`、`src/jenny.ts` | 仅 `jenny.ts` 2 行透传 | 不改 `gen.ts`、不改 `run.ts`（保留 `T17` 给 `S2.7-2`）；`jenny.ts:422-432, 461` 透传有效 `gcPolicy`（`gcCli.opts.gcPolicy ?? pkg?.build.gcPolicy ?? "cyclic"`）到 `RuntimeOptions` 与流头，确保 `jenny run --gc-policy=rc_only` 在运行中途关闭后备收集 |
| 5. 运行时 | `runtime/gc_rt.ts`、`runtime/jrt.ts` | **主改动** | 所有新增状态（策略、阈值、分配计数、活跃可追踪计数、`sweepState`）全部挂在 `JnGcHeapDomain` 实例上，**零模块级可变状态（`E37` 安全）、零 `src/` 导入（`E43` 安全）、零第二套标记/拆边引擎** |

#### B. `G-48` 逐文件清理清单（附实际检索目录与正则）

- **检索目录：** `docs/design/specs/runtime/`、`docs/design/specs/next/03_gc_and_managed_heap.md`
- **检索正则：** `两遍清扫|JN_GC_FLAG_DEAD|detach_fn|pending_free`（另查 `docs/ledger/spec_gap_ledger.md` 的 `G-48`）
- **逐文件清理点（共 4 份文档，6 处）：**
  1. `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md:20`（§1 裁剪表）：核对已为“后备标记-两遍清扫收集器 (`trace_fn`/`detach_fn`)”，无提前置 `DEAD` 措辞，保持一致；
  2. `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md:33`（§2.1 `JN_GC_FLAG_DEAD` 注释）：原 `// 已进入析构/白集合冻结：退出追踪与计数，弱引用立即失效` 改为 `// 已进入归零析构或已在清扫第 6 步逐对象提交置 DEAD：退出追踪与计数（弱项失效由归零即失效或清扫第 3 步先期完成）`；
  3. `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md:71-76`（§3.2 整节）：改写对齐 `next/03 §6.4`（`G-48` 选 A）——① 冻结白集合 `W` 并先失效 `W` 全部弱项（**不置 `DEAD`**）；② 第 1 遍拆边（逐对象逐边 `desc->detach_fn`：指向存活已标记对象精确 `rc--` 一次并清槽，指向 `W` 内只清槽不动 `rc`）；③ 第 2 遍原生 teardown 与逐对象提交（逐对象运行合成析构剩余部分与不含 `gc` 字段钩子，对象完成即提交：置 `JN_GC_FLAG_DEAD`、移出活跃集合、推入 `pending_free`）；④ 复位存活对象 `JN_GC_FLAG_MARKED` 与域 `in_finalizer`；
  4. `docs/design/specs/runtime/README.md:20`（`RT-Vol.4` 行）：原 `两遍清扫（\`DEAD\` → \`detach_fn\` → \`pending_free\`）` 改为 `两遍清扫（弱项失效 → \`detach_fn\` 拆边遍 → 原生 teardown 逐对象提交置 \`DEAD\` 入 \`pending_free\`）`；
  5. `docs/design/specs/next/03_gc_and_managed_heap.md:471`（§6.4“逐对象提交”段）：将 `第 4、5 步按对象推进并记录进度——一个对象的拆边与原生 teardown 完成即提交。` 澄清为 `第 4 步（拆边遍）与第 5 步（原生 teardown 遍）各自按对象推进并记录进度；对象在原生 teardown 完成时即提交（第 6 步置 \`DEAD\` 并进待归还队列）。`（只澄清措辞，不改语义）；
  6. `docs/ledger/spec_gap_ledger.md:72`（`G-48` 状态列）：由 `待落地` 推进为 `已回填，待独立验收`（保留用户 2026-12-01 选 A 裁定原文）。

---

### 0.3 改什么 / 不改什么

#### 改什么

| # | 文件 | 改动摘要 |
| :-: | :--- | :--- |
| 1 | `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`、`docs/design/specs/runtime/README.md`、`docs/design/specs/next/03_gc_and_managed_heap.md`、`docs/ledger/spec_gap_ledger.md` | 按 §0.2 B 清单同批落地 `G-48`（B 级，用户已选 A） |
| 2 | `compiler/runtime/gc_rt.ts` | ① 扩展 `GcDomainOptions` / `JnGcHeapDomain`（`gcPolicy`、阈值与倍增参数、`allocsSinceCollect`、`traceableLiveCount`、`sweepState`、`sweepStats`）；② 扩展 `GcHost` 可选 `buildTeardownSteps`；③ 实现唯一基于 `gcMarkFromRoots(..., { clearMarksAfter: false })` 与 `detachByDesc` 的两遍清扫状态机、6 个 K7 驱动原语 + 3 个生命周期原语（`gcSweepBegin` / `sweepInvalidateWeak` / `sweepResetFlags`）+ 自动驱动入口 `gcCollectCycles` + 触发判定 `shouldTriggerFallbackCollect`；④ 按 v1 schema 发射 `gc_sweep` 与 `gc_dead(cause: "sweep")` |
| 3 | `compiler/runtime/jrt.ts` | ① `RuntimeOptions` 增加 `gcPolicy`、`gcCollectThreshold`、`gcCollectGrowthFactor`；② 四处分配安全点（`gcAllocFromLoc` / `gcFnFromLoc` / `gcAlloc` / `gcFn`）统一按“先 S2.6 审计 → 后 S2.7 后备收集”触发，并在 `gcAlloc`/`gcFn` `typeIdx > 0` 时对未入根操作数做瞬态复合根保根及故障清理；③ 实现 `buildTeardownSteps(v, site)` 并在 `dropValue("rec")` 兼容清扫期二次故障立即中止；④ 暴露测试/驱动入口 `gcCollectNowForTest(site)` 与 K7 清扫驱动包装方法（不暴露给 `.jn`） |
| 4 | `compiler/src/jenny.ts` | `:422-432, :461` 透传有效 `gcPolicy` 到 `load(...)` 的 `RuntimeOptions` 与 `goldenHeader` |
| 5 | `compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、`compiler/tests/golden_events/gc/04_fallback_sweep_cycle.{jn,ndjson}` | 按交接单 §2.4 补齐 `E18` 单测、`E20` 端到端（含默认与 `"stress"` 两档，每夹具前置 `jenny check` 零诊断）及第 4 份含 `gc_sweep` 的黄金事件流夹具；既有 3 份夹具逐字不动 |
| 6 | `docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/fuzz_seeds.json` | 实施阶段新建并顺序领号 `538787000`（`phase: "IMPLEMENTING"`），严禁改全局 `docs/tests/fuzz_seeds.json` |

#### 不改什么

- 不做域结束第 2～7 步、`rc_only` 第 5 步查环、`--strict-gc-cycles`，**不动 `T17`**（`gc_rt.ts:410` 与 `run.ts:301-320` 原样保留，留交 `S2.7-2`）。
- 不写第二套标记/拆边遍历；不改 `RuntimeGcTypeDesc` 形状、`golden_stream.ts` v1 schema、`backend/lower/`、`backend/js/gen.ts`、`backend/js/run.ts`。
- 不给 `.jn` 暴露手动收集内建；不改 `S2.4-3` `gcRelease` 的既有 `destroyQueue` 行为（保留 `jrt_tests.ts:3524` 既有断言）。
- 不改 `formal/`（含向量）、`tools/orchestrator/`；不新增常驻回归编号（新测试挂 `E18` / `E20`）。

---

### 0.4 触发策略（交接单 §0 第 2 条）

1. **`RuntimeOptions` / `GcDomainOptions` 新增选项与默认值：**
   - `gcPolicy?: "cyclic" | "rc_only" | "forbid"`：默认 `"cyclic"`；非 `"cyclic"`（含 `"rc_only"` / `"forbid"`）时运行中途永不触发后备收集（`next/03 §13.1, §13.5`）。
   - `gcCollectThreshold?: number`：自上次收集以来的托管分配数阈值，默认 **`64`**（须为正整数 `>= 1` 或 `Infinity` 禁用；非法值失败关闭抛错）。测试传 `{ gcCollectThreshold: 1, gcCollectGrowthFactor: 1 }` 即可在每次分配安全点都触发收集。
   - `gcCollectGrowthFactor?: number`：阈值增长倍数，默认 **`2`**（须为有限数 `>= 1`；上限 `GC_COLLECT_MAX_THRESHOLD = 65536`）。
   - **默认值 `64` / `2×` 的依据**：① 严格大于既有 3 份 `golden_events` 夹具（1～2 次分配）与常规小型无环单测，常态回归零额外扫描；② 对长循环构环负载确定性收敛，不依赖墙钟或堆字节启发式。
2. **动态更新策略（完全确定性）：**
   - 每次 `gcAlloc` 成功分配后 `domain.allocsSinceCollect += 1`；
   - 每次后备收集（自动触发或 `gcCollectNowForTest`）非致命完成后重置 `domain.allocsSinceCollect = 0`：
     - 若本轮回收 `whiteCount === 0`（无环可收、活堆自然增长）：`collectThreshold = Math.min(65536, Math.max(initialCollectThreshold, Math.floor(collectThreshold * collectGrowthFactor)))`（默认 64 → 128 → 256 → … → 65536，摊还 $O(1)$）；
     - 若本轮回收 `whiteCount > 0`（确实回收了环）：`collectThreshold = Math.min(65536, Math.max(initialCollectThreshold, Math.floor(domain.liveObjs.size * collectGrowthFactor)))`（按存活对象数回落，防止循环持续造环时阈值无限膨胀）。
3. **静止门控与快路径条件（`shouldTriggerFallbackCollect(domain)` 全部 6 项必须同时成立）：**
   1. `domain.gcPolicy === "cyclic"`；
   2. `isQuiescentSafepoint(domain)`（即 `!closed && !destroying && !inFinalizer && destroyQueue.length === 0`，非静止态一律不触发）；
   3. `domain.sweepState === null`（防清扫期重入）；
   4. `domain.liveObjs.size > 0`（非 `gc` 或空堆程序零开销）；
   5. **`domain.traceableLiveCount > 0`**（数学必要条件：若全部存活 `GcObj` 的 `typeIdx === 0`，即出度恒为 0，图上不可能存在强环；此门控同时使无环纯值程序 O(1) 跳过，并避免 `S2.4-3` 直接 API 万级深链单测 `jrt_tests.ts:3431` 因未调 `defineGcType`/`gcShadowPush` 而被误扫）；
   6. `domain.allocsSinceCollect >= domain.collectThreshold`。
4. **与 `S2.6` 静止安全点审计的先后顺序及在途操作数保根：**
   - 在全部 4 个分配安全点（`gcAllocFromLoc` / `gcFnFromLoc` / `gcAlloc` / `gcFn`）统一执行：**先 `S2.6` `runGcSafepointAudit` → 后 `S2.7` `gcCollectCycles`**。
   - 理由：① 先审计可在环被回收前对未拆环执行 `FC-17` 守恒与 `traceByDesc`/`detachByDesc` 完备性对账（若先收集则环已消失，审计测不到环的描述符）；② 收集结束后，下一次分配安全点及 `endGcDomain`（`jrt.ts:1520`）会立刻在存活堆上再跑 `FC-17` 守恒校验，第一时间抓出拆边多减/漏减存活对象 `rc` 的缺陷。
   - **关键防线（在途操作数保根）**：`gcAllocFromLoc` / `gcFnFromLoc` 的载荷已在 `rt.temps` 与复合根/影子槽中；而 `gcAlloc(typeName, v, ...)` / `gcFn(fn, env, ...)` 在 `typeIdx > 0`（或 `envTypeIdx > 0`）时，载荷 `v` / `env` 尚未写入新 `GcObj`、也未必挂在 `shadowTop` / `compositeRootsHead`。因此在触发 `gcCollectCycles` 期间须经已有的 `withTransientCompositeRoot` 临时挂接 `stack_temp` 复合根（防止 `v` / `env` 所引用的活对象被误判为白集）；若 `gcCollectCycles` 抛 `Fault` 中断分配，`catch` 中安全析构 `v` / `env` 避免资源泄漏（`gcAllocFromLoc` / `gcFnFromLoc` 的 `vLoc` / `hfnLoc` 仍在 `rt.temps`，由正常栈展开 `rt.tend` / `rt.exit` 析构，不重复析构）。

---

### 0.5 运行中途收集时钩子故障的语义（交接单 §0 第 3 条）

#### A. 规范逐条推演（无规范空白/矛盾）

1. **故障不可吞掉**：`core/04 §7.1` 明文“故障不可 `catch`，没有函数级捕获机制，故障不能在发生它的代码内部被吞掉”；`core/04 §7.2` 规定可恢复级故障触发隔离单元拆除（开发配置 / `v0.2` 根域终止进程，在 `jrt` 中表现为异常沿 `try/finally` 展开至 `runOneInner` 归 `kind: "fault"` 并 `closeGcDomain()`）。
2. **首次可恢复级故障必须完成本轮清扫并复位标志再传播**：
   - `next/03 §6.4`（逐对象提交，M-K7-02）明文：“第 4、5 步按对象推进并记录进度——一个对象的拆边与原生 teardown 完成即提交。清理中发生故障转入续做时（`next/02 §11.3` 第 6 步），已提交的对象不重做，已清的边不重复 `release`，拆边一半的对象不可被用户代码观察（第 5 步的钩子只属于不含 `gc` 的类型，§11）”；
   - `K7 §5.2`（`next/03 §6.4` 的落地依据，见 `core/05` 卡片第 14 行）：首次故障记录首因并完成当前对象 `o` 剩余字段 → 置 `DEAD` 入 `pending_free` → 继续 `W` 其余对象 → 全部完成后清存活对象 `MARKED` 并恢复 `in_finalizer` → 再在分配安全点抛出首因触发单元展开；
   - `next/03 §4.2`（归零级联析构钩子故障，同属**运行中途**触发）采用完全相同的四步协议：完成 `cur` 剩余字段入 `pending_free` → 本单元转入故障拆除态 → 在拆除态下排空剩余队列 → 复位标志后再继续展开。
3. **二次可恢复级故障立即升格致命 `FAULT_DURING_TEARDOWN`**：
   - `core/04 §7.6`（C-45）与 `next/02 §11.3 #4, #6` 明文：拆除过程中再次发生原本属可恢复级的故障，立即升格为致命级 `FAULT_DURING_TEARDOWN` 终止进程（诊断记录原故障名），未完成项按确定规则保留、不宣称全量清理完成；
   - 与 `B3` `GcTeardownK7.tla:652-660`（`K7-D4` / `Inv_SecondFaultFatal`）100% 一致：二次故障发生时**立即切入 `Fatal`**、不提交当前未完成对象（不置 `DEAD`、不入 `pendingFree`）、不再运行后续白对象钩子、抛出 `Fault("FAULT_DURING_TEARDOWN", ...)`。
4. **自身致命级故障与轻微级故障分级保持**：
   - 依 `core/04 §7.6`（C-45）与 `next/08 §4`：自身已登记为致命级的故障（`OUT_OF_MEMORY`、`STACK_OVERFLOW`、`DOMAIN_SEALED_ACCESS`、`HANDLE_POOL_DESTROYING`、`FAULT_DURING_TEARDOWN`）照报原名并立即中止，不改写为 `FAULT_DURING_TEARDOWN`；
   - 轻微级故障（如 `HANDLE_DESTROY_WITH_LIVE_GUARD`）仅记 `minorEvents` 继续执行（`strict: true` 时依 `core/04 §7.2` 视为可恢复级，按上述规则参与首次续做/二次升格）。

#### B. 与 `S2.4-3` 归零级联钩子故障现有处理的对照

| 维度 | `S2.4-3` `gcRelease`（`gc_rt.ts:568-620`） | `S2.7-1` `gcCollectCycles`（本单设计） | 说明 |
| :--- | :--- | :--- | :--- |
| 首次可恢复故障 | 记 `firstFault`、置 `teardownFaulting = true`，完成当前对象剩余字段入 `pendingFree`，排空剩余队列，复位 `inFinalizer` 后抛出 `firstFault` | **一致**：记 `firstFault`、置 `teardownFaulting = true`，完成当前对象剩余字段并提交置 `DEAD` 入 `pendingFree`，完成 `W` 其余对象，复位 `MARKED` 与 `inFinalizer` 后在分配安全点抛出 `firstFault` | 同源落实 `next/03 §4.2 / §6.4`、`core/04 §7.6`、`K7 §5.2` |
| 二次可恢复故障 | 记 `FAULT_DURING_TEARDOWN`，但继续排空剩余 `destroyQueue` 后再抛（`jrt_tests.ts:3524` 断言 `leaf` 为 `DEAD`） | **严格对齐 `core/04 §7.6` 与 `B3` `K7-D4`**：立即升格 `FAULT_DURING_TEARDOWN` 并中止，当前未完成对象保持未提交（不置 `DEAD`、不入 `pendingFree`），不宣称全量清理 | 本单不动 `gcRelease` 既有行为，避免触动 `jrt_tests.ts:3524` |
| 自身致命级故障 | 未区分（全部 `instanceof Fault` 一视同仁） | 区分致命故障码集合（`OUT_OF_MEMORY` / `STACK_OVERFLOW` / `DOMAIN_SEALED_ACCESS` / `HANDLE_POOL_DESTROYING` / `FAULT_DURING_TEARDOWN`），照报原名立即中止 | 对齐 `core/04 §7.6` C-45 |
| 非 `rec` 字段故障续做 | 仅 `dropValue("rec")` 有 `inFinalizer` 捕获循环 | `buildTeardownSteps` 将顶层 `rec` / `enum` / `box` / `vec` / `slotbuf` / `hfn` 拆为逐字段步骤由清扫状态机统一驱动；嵌套 `rec` 在 `dropValue` 内检查 `sweepState !== null && teardownFaulting` 支持二次故障即停 | 消除非 `rec` 宿主漏续做缺口 |
| 分配点抛出 `firstFault` 后外层 `rt.exit` 栈展开中的二次故障 | `gcRelease` `finally` 复位 `teardownFaulting = false`，外层 `rt.exit` 尚未接入域级 `TeardownCursor` | 本单 `gcCollectCycles` 正常复原后抛出 `firstFault` 沿 `try/finally` 展开至 `runOneInner`；跨栈帧外层 `rt.exit` 的域级 `TeardownCursor` 与二次故障升格留交 `S2.7-2` 统一接管 | 工程分单边界，列于 `## 请验收线确认项` #1 |

---

### 0.6 两遍清扫状态机、续点游标与 6 个 K7 驱动原语（交接单 §0 第 4 条）

#### A. 状态机与游标结构（`compiler/runtime/gc_rt.ts`）

```ts
export type GcSweepSubStep = "WeakInval" | "Detach" | "Teardown" | "Reset" | "Done" | "Fatal";
export type GcSweepStepOutcome = "OK" | "RECOVERABLE_FAULT" | "FAULT_DURING_TEARDOWN" | string;

export interface GcSweepObjPlan {
  readonly obj: GcObj;
  /** Pass 1：由唯一 detachByDesc 懒收集的有序强出边槽位列表 */
  detachSlots: readonly GcEdgeSlotRef[] | null;
  /** 第 3 层续点（拆边）：已完成槽位计数（0..max） */
  detachEdgeCursor: number;
  /** Pass 2：由 host.buildTeardownSteps 懒构建的有序原生 teardown 字段步骤 */
  teardownFields: readonly (() => void)[] | null;
  /** 第 3 层续点（原生 teardown）：已完成字段计数（0..teardownFields.length） */
  teardownFieldCursor: number;
  /** 独立内部提交态（G-48：仅当末字段完成提交时置 true 并同步置 JN_GC_FLAG_DEAD） */
  committed: boolean;
}

export interface GcSweepState {
  readonly site: string;
  readonly prevInFinalizer: boolean;
  readonly markedSet: ReadonlySet<GcObj>;
  readonly whiteList: readonly GcObj[];            // 按 obj.id 升序冻结的白集合 W
  readonly whiteSet: ReadonlySet<GcObj>;
  readonly planById: ReadonlyMap<number, GcSweepObjPlan>;
  readonly liveEdgeReleaseCounts: Map<string, number>;
  readonly committedObjs: Set<GcObj>;              // G-48：已逐对象提交集合
  subStep: GcSweepSubStep;
  itemCursor: number;                              // 第 2 层续点（对象游标）
  fieldCursor: number;                             // 第 3 层续点（边 / 字段游标）
  weakInvalidated: boolean;
  faultCount: number;                              // 0 / 1 / 2（可由 S2.7-2 初始化传入域级已有计数）
  firstFault: Fault | null;
  fatalCode: "NONE" | "FAULT_DURING_TEARDOWN" | string;
  fatalFault: Fault | null;
  claimedFullCleanup: boolean;
}
```

- **提交态与 `DEAD` 位关系（严格落地 `G-48`）**：
  - 冻结 `W`（`gcSweepBegin`）、弱项失效（`sweepInvalidateWeak`）、拆边遍（`sweepDetachEdge`）及原生 teardown 未完成前，**绝不置 `JN_GC_FLAG_DEAD`**；半程状态仅由 `whiteSet`、`weakInvalidated`、`detachEdgeCursor`、`teardownFieldCursor` 与 `plan.committed`（独立内部提交态）表达；
  - 仅在 `o` 的最后一个原生 teardown 字段完成（正常完成或首次故障续做完末字段）时调用唯一内部函数 `commitWhiteObj(host, domain, state, plan, site)`：置 `o.flags |= JN_GC_FLAG_DEAD`、从 `domain.liveObjs` 删除（若 `typeIdx > 0` 则 `domain.traceableLiveCount -= 1`）、置 `o.cell` 为 `moved/dead/gen++`、推入 `domain.pendingFree`、设 `plan.committed = true`、入 `state.committedObjs`、发射 `gc_dead(cause: "sweep")` 与 `drop_event`；
  - 二次故障升格 `Fatal` 时**不调用** `commitWhiteObj`，当前未完成对象保持未提交、`DEAD === 0`，与 `GcTeardownK7.tla:655-660` 逐位一致。

#### B. 6 个 K7 驱动原语 + 3 个清扫生命周期原语 + 自动驱动入口（一一对应 `formal/tla/README.md §4.4`）

| TLA+ 动作 | `gc_rt.ts` 导出函数 & `Runtime` 包装签名 | 职责与游标转换 |
| :--- | :--- | :--- |
| `S2_2_MarkAndFreeze` / `S5` 标记冻结 | `gcSweepBegin(host, domain, site, opts?: { traceFilter?; initialFaultCount?; emitEmptySweepEvents? }): GcSweepState` | 校验静止安全点（或 `S2.7-2` 域结束态）；置 `inFinalizer = true`；调唯一 `gcMarkFromRoots(..., { clearMarksAfter: false })`；冻结 `W`（未标且未 `DEAD`，按 `id` 升序）。`W` 非空则发 `gc_sweep(begin)` 并设 `subStep = "WeakInval"`；`W` 为空则直入 `subStep = "Reset"` |
| `Sweep_InvalidateWeak` | `sweepInvalidateWeak(host, domain, site): void` | 校验 `subStep === "WeakInval"`；对 `W` 全部对象调 `gcWeakInvalidate`（不置 `DEAD`）；设 `weakInvalidated = true, subStep = "Detach", itemCursor = 0, fieldCursor = 0` |
| `Sweep_DetachEdge(o>0, k>0)` | `sweepDetachEdge(host, domain, objId: number, edgeIdx: number, opts?: { injectFault?: boolean; site?: string }): GcSweepStepResult` | **驱动原语 1**：校验 `subStep === "Detach" && weakInvalidated`、`objId ∈ W`、`edgeIdx === plan.detachEdgeCursor + 1`（禁重做/禁跳槽）。首次进入该对象时调唯一 `detachByDesc` 收集槽位；若 `edgeIdx > slots.length`（空槽）则推进游标返回 `"OK"`；否则按目标分流：黑集 `M` → `rc--` 恰好一次（归零即 `host.assertion`）+ 发 `gc_release` + `gc_sweep(detach)` + 立即 `clearSlot()`；白集 `W` → 不动 `rc` + 发 `gc_sweep(detach)` + 立即 `clearSlot()`；未知目标 → `host.assertion`。**清槽并推进游标后**才处理 `opts.injectFault`（保证续做绝不重复 `release`） |
| `Sweep_DetachEdge(o>0, 0)` | `sweepSkipNonWhiteDetach(host, domain, objId: number, site?: string): GcSweepStepResult` | **驱动原语 2**：校验 `subStep === "Detach"` 且 `objId ∉ W`（若在 `W` 立即 `host.assertion`），无拆边动作，归零 `fieldCursor` 返回 `"OK"` |
| `Sweep_DetachEdge(0, 0)` | `sweepFinishDetachPass(host, domain, site?: string): GcSweepStepResult` | **驱动原语 3**：校验 `subStep === "Detach"` 且 `W` 中每个对象所有非空强出边均已拆完（未拆完即 `host.assertion`），切入 `subStep = "Teardown", itemCursor = 0, fieldCursor = 0` |
| `Sweep_TeardownField(o>0, f>0)` | `sweepTeardownField(host, domain, objId: number, fieldIdx: number, opts?: { injectFault?: boolean; site?: string }): GcSweepStepResult` | **驱动原语 4**：校验 `subStep === "Teardown"`、`objId ∈ W`、`!plan.committed`、`fieldIdx === plan.teardownFieldCursor + 1`。首次进入时调 `host.buildTeardownSteps` 建步骤表；执行单字段步骤及可选 `injectFault`：成功且为末字段即 `commitWhiteObj`；首次可恢复 `Fault` 记首因、推进游标（末字段仍提交）、返 `"RECOVERABLE_FAULT"`；二次可恢复 `Fault` 立即升格 `FAULT_DURING_TEARDOWN` 进 `Fatal` 且**不提交**；致命级故障照报原名进 `Fatal` |
| `Sweep_TeardownField(o>0, 0)` | `sweepSkipNonWhiteTeardown(host, domain, objId: number, site?: string): GcSweepStepResult` | **驱动原语 5**：校验 `subStep === "Teardown"` 且 `objId ∉ W`，无 teardown 动作，归零 `fieldCursor` 返回 `"OK"` |
| `Sweep_TeardownField(0, 0)` | `sweepFinishTeardownPass(host, domain, site?: string): GcSweepStepResult` | **驱动原语 6**：校验 `subStep === "Teardown"` 且 `W` 全部对象均已 `committed` 且 `DEAD`（遗漏即 `host.assertion`），切入 `subStep = "Reset", itemCursor = 0, fieldCursor = 0` |
| `Sweep_ResetFlags` | `sweepResetFlags(host, domain, site?: string): GcSweepResetSummary` | 校验 `subStep === "Reset"`；清零 `markedSet` 全部 `MARKED` 位并断言 `liveObjs` 全员 `MARKED === 0`（`K7-D8`）；恢复 `inFinalizer = prevInFinalizer`；若 `W` 非空发 `gc_sweep(end)`；设 `subStep = "Done"`、清 `domain.sweepState = null`、复位 `allocsSinceCollect` 与动态阈值 |
| 自动后备追踪入口 | `gcCollectCycles(host, domain, site, opts?): GcCollectResult` | **薄循环复用上述全部原语**：`gcSweepBegin` → 若 `W` 非空则 `sweepInvalidateWeak` → 逐白对象逐边 `sweepDetachEdge` → `sweepFinishDetachPass` → 逐白对象逐字段 `sweepTeardownField`（0 字段对象直接 `commitWhiteObj`；遇 `Fatal` 立即抛 `fatalFault`）→ `sweepFinishTeardownPass` → `sweepResetFlags` → 若 `firstFault !== null` 在分配安全点抛出 `firstFault` |

---

### 0.7 必做失败关闭防线清单（`FC-S271-1`～`FC-S271-12`，SOP §4.2 第 4 项、交接单 §0 第 5 条）

按运行时全部消费点（4 个分配入口、弱引用入口、9 个清扫状态机原语、拆边回调、`buildTeardownSteps` 全部 `Value.k` 种类、黄金流校验）系统清点，G4 逐号回填 `文件:行号`：

| 编号 | 防线领域 | 必须拦截的失败形态 | 失败关闭动作（报错 / 断言） |
| :-: | :--- | :--- | :--- |
| **`FC-S271-1`** | 触发门控与防重入 | `gcPolicy !== "cyclic"`、`closed` / `destroying` / `inFinalizer` / `destroyQueue.length > 0`（非静止态）、`sweepState !== null`（清扫重入）、`traceableLiveCount === 0` 时误触发自动收集；或 `gcCollectThreshold < 1` / `gcCollectGrowthFactor < 1` 非法选项 | `shouldTriggerFallbackCollect` 严格返回 `false`；非法构造选项立即抛 `Error`；`gcCollectCycles` 在非静止/已关域/重入时按门控安全跳过或抛 `Violation("UAF")` / `host.assertion` |
| **`FC-S271-2`** | 在途分配操作数保根 | `gcAlloc` / `gcFn` 在 `typeIdx > 0`（`envTypeIdx > 0`）触发自动收集时，尚未入堆的操作数 `v` / `env` 未挂复合根导致活子对象被误清扫；或收集抛 `Fault` 后 `v` 泄漏 | 收集期间以 `withTransientCompositeRoot` 临时挂接 `stack_temp` 复合根，`finally` 摘除；收集在分配前抛 `Fault` 时清理在途 `v` / `env`（`gcAllocFromLoc`/`gcFnFromLoc` 保留 `vLoc`/`hfnLoc` 在 `rt.temps`；实测 `jrt` 故障出口不回收 `rt.temps`，见 `probes/p6.jn`、`probes/p7.jn`，与 `origin/develop` 基线一致，归 `D333` 同片区交 `S2.7-2` 第 0 步一并评估） |
| **`FC-S271-3`** | 单一引擎与 `FC-11` | 出现第二套标记或拆边遍历；或在 `detachByDesc` / `sweepDetachEdge` / `visitGcObj` 遇到非 `GcObj`（如 `Box`、`Rec`） | `git grep` 门禁 + `isGcObjEntity` 断言失败即抛 `host.assertion("FC-11: ...")` |
| **`FC-S271-4`** | `K7-D7` 拆边前弱项必失效 | 未执行 `sweepInvalidateWeak` 即进入 `sweepDetachEdge`；或失效后对 `W` 对象 `upgrade()` / `is_alive()` 仍返回存活 | `sweepDetachEdge` 断言 `state.weakInvalidated === true`，否则抛 `host.assertion`；`gcWeakInvalidate` 立即清 `entry.obj = null` 并递增 `gen`（或退役），在 `DEAD` 置位前已让 `upgrade()` 必得 `null` |
| **`FC-S271-5`** | `K7-D7` 未知目标与存活 `rc` 归零 | `onEdge` 遇未知目标（非 `GcObj`、跨域、或既不在 `markedSet` 也不在 `whiteSet`）；或指向存活已标记对象 `rc--` 后 `rc <= 0`（内部计数不变式破坏，绝不允许静默触发 `gcRelease`） | 立即抛 `host.assertion(...)`（致命内部不变式违例） |
| **`FC-S271-6`** | `K7-D7` `W` 内不动 `rc` 与防重放 | 指向 `W` 内目标误做 `rc--`；或在 `slot.clearSlot()` / 游标推进前注入故障导致续做时对存活出边二次 `release` | 仅 `markedSet.has(target)` 分支做 `rc--`；先 `slot.clearSlot()` 并推进 `detachEdgeCursor` 再检查 `injectFault`；重访 `edgeIdx <= detachEdgeCursor` 抛 `host.assertion` |
| **`FC-S271-7`** | `G-48` 提交时才置 `DEAD` | 冻结 `W`、弱项失效、拆边遍或 teardown 中途提前置 `JN_GC_FLAG_DEAD`；或二次故障致命终止时误提交当前未完成对象 | `commitWhiteObj` 为清扫路径唯一置 `JN_GC_FLAG_DEAD` 处，且仅在对象末字段完成后调用；`Fatal` 路径不调用 `commitWhiteObj` |
| **`FC-S271-8`** | 状态机阶段与游标单调性 | 错阶段调用驱动原语、`sweepSkipNonWhite*` 传入白对象、`sweepDetachEdge`/`sweepTeardownField` 跳号/倒退/传入非白对象、已提交对象再次 teardown、`sweepFinish*Pass` 存在未完成白对象 | 每处前置校验失败均立即抛 `host.assertion(...)`，绝不静默跳过 |
| **`FC-S271-9`** | `K7-D8` 非致命出口全量复位 | 离开清扫（含空白集合与单故障续做完成）后残留任一存活对象 `MARKED !== 0`、`inFinalizer` 未恢复、或 `domain.sweepState` 未清 | `sweepResetFlags` 清除 `markedSet` 后复查全部 `domain.liveObjs` 断言 `(o.flags & JN_GC_FLAG_MARKED) === 0`，恢复 `inFinalizer = prevInFinalizer` 并清空 `domain.sweepState = null` |
| **`FC-S271-10`** | 故障分级、二次升格与全值类覆盖 | 二次可恢复故障未立即升格 `FAULT_DURING_TEARDOWN`；自身致命故障被错改写为 `FAULT_DURING_TEARDOWN`；`buildTeardownSteps` 遇未知 `Value.k` 静默跳过；嵌套 `Rec` 字段在已有故障时继续跑后续字段 | 按 `FATAL_FAULT_CODES` 精确分流；`buildTeardownSteps` `default` 分支抛 `host.assertion`；`dropValue("rec")` 在 `sweepState !== null && teardownFaulting` 时遇二次故障立即中止 |
| **`FC-S271-11`** | 黄金事件流 v1 合同（`FC-16`） | 改动 `golden_stream.ts` schema、泄露地址字段、`W = ∅` 时向既有夹具写入 `gc_sweep` 噪音导致既有 `.ndjson` 漂移 | 零改动 `golden_stream.ts`；仅 `W.length > 0` 发 `gc_sweep`；既有 3 份夹具逐字一致校验 |
| **`FC-S271-12`** | 架构与边界守卫（`E37` / `E43` / `T17` / 无手动 API） | 新增未登记模块级可变状态、`gc_rt.ts` 导入 `src/`、误删 `T17`、给 `.jn` 暴露手动收集内建 | 过 `E37` `state_guard`、`E43` `lower_import_guard`、既有 `T17` 双测试保持通过、`builtin-check` 零漂移 |

---

### 0.8 探针维度与测试规划（G2 先红 + G4 撤回变异 + Fuzz 种子）

1. **`E18`（`compiler/tests/runtime/jrt_tests.ts`）**：
   - 逐步调用 6 个 K7 驱动原语 + 3 个生命周期原语，锁死 `K7-D7` / `K7-D8`：① 存活出边精确 `rc--` 一次、白内边只清槽不动 `rc`；② 拆边前弱项已失效（`upgrade() === null`）；③ 拆边中途 `injectFault: true` 续做绝不重复 `release`；④ 拆边遍与 teardown 中途白对象 `JN_GC_FLAG_DEAD === 0`，仅末字段提交时置 `DEAD`（`G-48`）；⑤ teardown 首次钩子故障续做完成全 `W` 并复位 `MARKED == 0` / `inFinalizer == false` 后抛首因；⑥ 二次钩子故障立即升格 `FAULT_DURING_TEARDOWN` 且未完成对象不置 `DEAD`；⑦ 自身致命故障（如 `OUT_OF_MEMORY`）照报原名；⑧ 非静止态（`inFinalizer`、`destroyQueue` 非空）与 `gcPolicy: "rc_only"` 均不触发收集；⑨ `onEdge` 遇未知目标 / 存活 `rc` 归零 / 错阶段 / 游标重访均抛断言。
2. **`E20`（`compiler/tests/runtime/exec_tests.ts`，默认档 + `"stress"` 两档，每夹具前置 `jenny check` 零诊断）**：
   - ① 运行中途失根的 `gc` 自环（钩子/分配计数验证已收集、退出不触发 `T17`）；
   - ② 双对象互指强环（`a <-> b`）；
   - ③ 跨 `heap` 盒的强环（`gc A -> heap B -> gc A`）；
   - ④ 环上非 `gc` 字段带用户 `drop` 钩子（断言精确钩子次数）；
   - ⑤ 环指向存活对象且存活对象另有引用（断言收集后存活对象仍可读、退出时精确析构 1 次）；
   - ⑥ 环外 `gc(weak)` 引用（断言收集前 `is_alive() == true`，收集后 `is_alive() == false` 且 `upgrade() == null`）；
   - ⑦ 运行中途收集钩子首次可恢复故障传播与二次故障升格 `FAULT_DURING_TEARDOWN`；
   - ⑧ `gc_policy = "rc_only"` 下运行中途即使分配超阈值也不收集（退出仍触 `T17`）。
3. **黄金事件流合同夹具**：新增 `compiler/tests/golden_events/gc/04_fallback_sweep_cycle.{jn,ndjson}`，覆盖 `gc_sweep`（`begin` / `detach` / `end`）+ `gc_weak(invalidate)` + `gc_dead(cause: "sweep")` + `drop_event`；既有 `01`～`03` 夹具逐字不动。
4. **7 刀撤回变异（G4 在导出副本上实测）**：严格对应交接单 §5 第 4 条 `V1`～`V7`（每刀必红并记实测输出行）。
5. **新种子 Fuzz 规划（编排模式批次号段）**：
   - 本批次号段 `[538787000, 538788000)`；已核对全局 `docs/tests/fuzz_seeds.json`（已用最大分配号 `20280030`，历史号无冲突），本批次 `docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/fuzz_seeds.json` 当前尚未创建；
   - 实施阶段按约定新建该表并领取 **`538787000`**（`phase: "IMPLEMENTING"`），分别跑默认档与 `--gc-audit=stress` 各一次（`--n 3000 --seed 538787000 --show 0`），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

### 0.9 影响预测（交接单 §0 第 6 条）

#### 论证：现有被接受程序零可观察变化

1. **静态检查零变化**：本单不修改任何前端、解析、语义或借用检查代码，`impact_scan` 预期严格为 0；`docs/design/specs/{next/03,runtime/04,runtime/README}` 不在四方真值源（`next/00`/`08`/`09`/`library/builtin/*.jni`）哈希范围内，四个 `*-check` 零漂移。
2. **现有通过的执行程序零可观察变化**：
   - 在 `T17` 仍生效的基线上，凡能通过 `E20` / `E23` / `E24` 的程序在退出前不可能残留不可达强环（否则 `endGcDomain` 已判 `fail`）；
   - 对于全部无环程序，所有不可达对象在最后一个强引用消失时已由 `rc == 0` 立即析构，后备追踪即使在超过默认阈值（64 次分配）时触发，也只会标记全部存活对象、冻结出**空白集合 `W = ∅`**，仅复位 `MARKED` 位且**不发射 `gc_sweep` 事件**，对输出、析构事件序、故障码与黄金事件流零可观察影响；
   - 实扫 `compiler/tests/spec_corpus/` 中含 `new gc` 的全部语料：单文件最多仅 5 次 `new gc` 且无 `new gc` 分配循环；既有 3 份 `golden_events/gc/*.jn` 夹具仅含 1～2 次分配；既有 2 处 `T17` 强环回归测试（`exec_tests.ts:5362`、`exec_tests.ts:8197`）仅分配 2 个对象且成环后未脱根再分配，仍稳定触达 `T17` 归 `fail`。
3. **显式列出的边界例外**：
   - **例外 1（pre-`S2.6` 直接 API 万级单测 `jrt_tests.ts:3431`）**：该用例直接用 JS 变量循环调 `rt.gcAlloc("Link", rec, S)` 10,000 次而未调 `defineGcType` / `gcShadowPush`（全部 `typeIdx === 0`）；已由 `traceableLiveCount > 0` 数学必要门控自然豁免，零行为变化；
   - **例外 2（运行中途形成不可达强环且后续继续触发 ≥ 64 次可追踪托管分配的新程序）**：此前在 `T17` 下域结束报 `fail`，本单起会在分配安全点被后备收集回收（预期新增能力，无既有语料落入此情形）。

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

1. **运行中途收集故障语义与 `S2.4-3` / `S2.7-2` 的分工口径**（依据：`next/03 §4.2, §6.4, §11`、`core/04 §7.1, §7.6`、`next/02 §11.3 #4/#6`、`GcTeardownK7.tla` `K7-D4`）：
   - `gcCollectCycles` 与 K7 清扫状态机严格按 `core/04 §7.6` + `B3` `K7-D4` 处理：首次可恢复故障记录首因、逐对象完成剩余字段与 `W` 余项、复位 `MARKED` 与 `inFinalizer` 后在分配安全点抛出；二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 并中止（不提交当前未完成对象）；自身致命级故障照报原名并立即中止；
   - 不改动 `S2.4-3` `gcRelease` 既有 `destroyQueue` 二次故障排空行为（保护 `jrt_tests.ts:3524` 既有断言）；
   - `gcCollectCycles` 抛出 `firstFault` 后，若外层调用栈 `rt.exit` 析构局部时再次发生故障，跨栈帧域级 `TeardownCursor` 升格归 `S2.7-2`（同步域结束与三层拆除续点）统一接管。请确认此边界划分。
2. **默认触发阈值 `64` / `2×` 与 `traceableLiveCount > 0` 必要门控**（依据：`next/03 §6.1` 阈值属实现、交接单 §0 第 2 条、`jrt_tests.ts:3431` 实测）：
   - `RuntimeOptions` 新增 `gcPolicy`（默认 `"cyclic"`）、`gcCollectThreshold`（默认 `64`）、`gcCollectGrowthFactor`（默认 `2`，上限 `65536`，有回收时按 `max(initial, liveObjs.size * growthFactor)` 回落）；
   - `shouldTriggerFallbackCollect` 检查 `traceableLiveCount > 0`（无任何 `typeIdx > 0` 存活对象时图上不可能成环），既作无环程序 O(1) 快路径，又无痛兼容未注册影子帧/类型表的 pre-`S2.6` 直接 API 单测 `jrt_tests.ts:3431`（显式测试入口 `gcCollectNowForTest` 不受此限制）。请确认。
3. **空白集合 `W = ∅` 不发 `gc_sweep` 黄金事件**（依据：交接单 §2.2 #1“W 为空时只复位 `MARKED` 后返回”、§2.4 #3“现有夹具逐字不变”、`golden_stream.ts` v1 schema）：
   - 仅当 `W.length > 0` 时发射 `gc_sweep`（`begin` / `detach` / `end`）；`W.length === 0` 仅复位 `MARKED` 与 `inFinalizer`（K7 逐步驱动下 `gcSweepBegin` 仍可生成 `subStep: "Reset"` 态供 `sweepResetFlags` 收口）。请确认。
4. **`compiler/src/jenny.ts:422-432, 461` 透传有效 `gcPolicy`**（依据：交接单 §2.3 #1“`gc_policy = "rc_only"` 下运行中途不触发”、`next/03 §13.2`）：
   - 仅在 `cmdRun` 处把有效 `gcPolicy`（`gcCli.opts.gcPolicy ?? pkg?.build.gcPolicy ?? "cyclic"`）透传给 `load(...)` 的 `RuntimeOptions`（及 `goldenHeader`），不触碰 `gen.ts` 与 `run.ts`。请确认。

---

## 需留意事项（告知）

1. **留给 `S2.7-2` 的清扫驱动原语签名与续点游标结构**（见下方 `§6 没做 / 交接给 S2.7-2`）：本单在 `compiler/runtime/gc_rt.ts`（及 `Runtime` 薄包装）已一次性落齐 3 个生命周期原语（`gcSweepBegin` / `sweepInvalidateWeak` / `sweepResetFlags`）、6 个 K7 驱动原语（`sweepDetachEdge` / `sweepSkipNonWhiteDetach` / `sweepFinishDetachPass` / `sweepTeardownField` / `sweepSkipNonWhiteTeardown` / `sweepFinishTeardownPass`）、总入口 `gcCollectCycles` 及完整 `GcSweepState` / `GcSweepObjPlan` 续点游标；`gcSweepBegin` 支持 `initialFaultCount` 衔接 `S2.7-2` 跨阶段累计故障预算，可直接用于 `formal/vectors/gc_teardown_k7_vectors.json` 回放，无需重写清扫状态机。
2. **新登记台账（`D332` / `D333` / `D334`，已通过 `node tools/ledger_seq.ts alloc D` 取号并登记于 `docs/ledger/compiler.md`）**：
   - **`D332`（待裁定）**：`gcRelease`（`S2.4-3`）归零级联析构遇二次可恢复故障后仍排空剩余 `destroyQueue`（`jrt_tests.ts:3524` 锁死），与 `core/04 §7.6` / `B3` `K7-D4` 及 `gcCollectCycles`“二次故障立即升格中止”存在路径差异；本单不动 `gcRelease` 既有行为，待用户裁定是否统一。
   - **`D333`（开放，点名交 `S2.7-2` 第 0 步第 2 条评估）**：首次可恢复故障抛出后，外层 `rt.exit` / `rt.tend` 栈展开期间若局部析构钩子再次发生可恢复故障，当前尚无单元级 `TeardownCursor` 升格为 `FAULT_DURING_TEARDOWN`（通用缺口：`next/02 §11.3` 第 1 条 / `core/04 §7.6`）。
   - **`D334`（开放，基线既有）**：实施期新种子差分模糊（`seed=538787000`，默认档与 `--gc-audit=stress` 档）在检查器已拒变异体 `E0345/E0345-P105.jn`（`形参模态 → mut`）上暴露 `run.ts:889-890` `<驱动持有 g>` 被绕过检查器强跑 `own g` 置 `moved` 后未摘除复合根，报 `GC_AUDIT_DANGLING_ROOT [STALE_COMPOSITE_NOT_CLEARED]`；**已在 `origin/develop`（`f965b620`）导出副本上逐字 1:1 复现**（完全相同审计缺陷 #1 与 239173 步统计），非本单引入，健全性缺陷 0/0。
3. **顺手连带修复（实施 SOP §4.3，`claude-acceptance` 核对补充 2）**：`compiler/src/jenny.ts:424` 统一使用唯一解析入口 `resolveEffectiveGcPolicy(pkg, gcCli.opts).effectivePolicy` 透传给 `load(...)` 的 `RuntimeOptions.gcPolicy` 与 `goldenHeader.gc_policy`（同时修正原先 `goldenHeader` 忽略 `Tapestry.toml [build] gc_policy` 的漏透传）；现有 3 份黄金夹具无 `Tapestry.toml`，不受影响；已补 `exec_tests.ts` #149 断言。
4. **`P-12` 提案草案残留旧措辞未改（核对补充 G-48 裁断）**：`docs/design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md:83, :128` 仍含“DEAD → detach_fn → pending_free”旧次序措辞；该文件系待评审提案草案而非现行规范，本单不改，供后续评审 `P-12` 时同步。
5. **Pre-`S2.6` 直接 API 单测保护（`jrt_tests.ts:3431`）**：`S2.4-3` 万级深链单测未登记 `defineGcType` / 影子帧（全为 `typeIdx === 0`）；`shouldTriggerFallbackCollect` 的 `traceableLiveCount > 0` 数学必要条件自然豁免，零修改既有测试。

---

## 流程摩擦

无

---

## 实施交付记录（2026-12-01，`agy-code`）

> 第 0 步核对（`claude-acceptance`，提交 `4eaaa495`）结论 `PASS_WITH_NOTES`，答复确认 4 项请确认项并追加 7 项工程/验证补充（补充 1～7），本实施阶段全部落实。

### §1 做了什么

1. **落地 `G-48` 规范与台账同步（6 处清单，根本解决）**：
   - `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`：更新 §2.1 `JN_GC_FLAG_DEAD` 注释与 §3.2 两遍清扫次序（`WeakInval → Pass 1 拆边 → Pass 2 原生 teardown + 逐对象提交置 DEAD 入 pending_free → Reset 清 MARKED`），与 `next/03 §6.4` 完全一致。
   - `docs/design/specs/runtime/README.md`：更新 `RT-Vol.4` 摘要行。
   - `docs/design/specs/next/03_gc_and_managed_heap.md`：§6.4 明确标注“逐对象提交”（拆边遍中不提前置 `DEAD`）。
   - `docs/ledger/spec_gap_ledger.md`：`G-48` 状态列追加 `→ 已回填，待独立验收`。
   - `docs/ledger/compiler.md`：通过 `node tools/ledger_seq.ts alloc D` 取号登记 `D332`、`D333`、`D334`。
2. **`gc_rt.ts` 后备追踪状态机、K7 驱动原语与触发控制（根本解决）**：
   - `compiler/runtime/gc_rt.ts`：
     - 新增常量 `JN_GC_COLLECT_DEFAULT_THRESHOLD = 64`、`JN_GC_COLLECT_DEFAULT_GROWTH = 2`、`JN_GC_COLLECT_MAX_THRESHOLD = 65_536` 与**镜像常量** `JN_GC_FATAL_FAULT_CODES`（严格对应 `registry.gen.ts` `PANIC_LEVELS` 全部 5 个致命故障名，受 `E43` 导入方向约束，并由 `E18` #125 漂移守卫锁死，见核对补充 1）。
     - 扩展 `GcDomainOptions` / `JnGcHeapDomain` / `GcHost`：`gcPolicy`（默认 `"cyclic"`）、`gcCollectThreshold`（默认 `64`）、`gcCollectGrowthFactor`（默认 `2`）、`traceableLiveCount`（在 `gcAlloc` / `gcRelease` / `commitWhiteObj` 全部增删点同步维护，见核对补充 6）、`allocsSinceCollect`、`sweepState`、`sweepStats`；`createGcDomain` 对非法选项失败关闭；`closeGcDomain` 支持 `Fatal` 出口残留 `sweepState`/`inFinalizer`/`MARKED` 无二次断言干净关域（见核对补充 7）。
     - 实现 `assertTraceableLiveCountConsistent`、`shouldTriggerFallbackCollect`、3 个生命周期原语（`gcSweepBegin` / `sweepInvalidateWeak` / `sweepResetFlags`）、6 个 K7 驱动原语（`sweepDetachEdge` / `sweepSkipNonWhiteDetach` / `sweepFinishDetachPass` / `sweepTeardownField` / `sweepSkipNonWhiteTeardown` / `sweepFinishTeardownPass`）及高层入口 `gcCollectCycles`。
     - **唯一引擎复用**：标记唯一调用 `gcMarkFromRoots(host, domain, { clearMarksAfter: false })`，拆边唯一调用 `detachByDesc(...)`（`git grep` 验证整个 `compiler/runtime/` 仅有 1 处 `gcMarkFromRoots`、1 处 `detachByDesc`、1 处 `walkDescSlotsIterative`）。
   - `compiler/runtime/gc_audit.ts`：`verifyGcTruthConservation` 增加 `assertTraceableLiveCountConsistent` 校验（核对补充 6）。
3. **`jrt.ts` 安全点接入与单一步骤生成器重构（根本解决）**：
   - `compiler/runtime/jrt.ts`：
     - 扩展 `RuntimeOptions`（`gcPolicy` / `gcCollectThreshold` / `gcCollectGrowthFactor`），暴露 `gcCollectNowForTest`、K7 驱动薄包装、`getUserDropHookCallsForTest`、`withInFlightValue`。
     - 全部 4 处托管分配入口（`gcAllocFromLoc` / `gcFnFromLoc` / `gcAlloc` / `gcFn`）保持“**先审计（`runGcSafepointAudit`），后收集（`shouldTriggerFallbackCollect` → `gcCollectCycles`）**”；`gcAlloc` / `gcFn` 在 `withInFlightValue` 保护下收集，并在收集抛出首次故障时释放已预分配的瞬态宿主（防泄漏）。
     - 落实核对补充 3：抽取 `buildValueTeardownSteps(v, site)` 单一析构步骤生成器，`dropValue` 与后备清扫共用同一生成器；嵌套 `Rec` 在 `sweepState !== null` 下按 `K7-D4` 遇自身致命故障照报原名即停、遇二次可恢复故障立即升格即停，同时保留 `S2.4-3` `gcRelease` 既有排空行为（见 `D332`）。
4. **`jenny.ts` 有效策略透传（核对补充 2，实施 SOP §4.3 连带修复）**：
   - `compiler/src/jenny.ts`：`cmdRun` 统一调用 `resolveEffectiveGcPolicy(pkg, gcCli.opts).effectivePolicy`，同步传给 `load(...)` 的 `RuntimeOptions.gcPolicy` 与 `goldenHeader.gc_policy`。
5. **测试与黄金夹具（先红后绿）**：
   - G2 跑红实测：实现前新增 `04_fallback_sweep_cycle.jn` 与 `exec_tests.ts` 端到端强环用例，`jenny check` 0 诊断，`jenny run` 报 `fail assert 失败 @...:41:3`（`w.is_alive()` 仍为真），`exec_tests.ts` 新用例报 `T17` 残余 `#1:SelfNode(rc=1)`（既有 146 项全绿）。
   - `compiler/tests/runtime/jrt_tests.ts`：新增 5 组单元测试（#125～#129，含 `FC-16` `UNGATED` 同步为 `buildValueTeardownSteps`），覆盖补充 1 漂移守卫、K7 6 原语逐拍与拆边注入故障、补充 3 `rc_zero` vs `sweep` 等价探针、补充 4 全 9 类容器先拆边后原生 teardown、补充 6 `traceableLiveCount`、补充 7 `Fatal` 出口与非 `Fault` 即抛、`FC-S271-1`/`5`/`8` 及 `V6` 独立锁死。
   - `compiler/tests/runtime/exec_tests.ts`：新增 4 组端到端测试（#147～#150），覆盖运行中途自环/双环/跨 `heap` 盒环（默认与 `stress` 档）、钩子首次传播与二次升格 `FAULT_DURING_TEARDOWN`、`Tapestry.toml [build] gc_policy = "rc_only"` 与 `--golden-events` 流头一致、以及夹具 `04` 逐字合同与 `01`～`03` 零改动验证。
   - `compiler/tests/golden_events/gc/04_fallback_sweep_cycle.{jn,ndjson}`：新增 1 份黄金夹具，覆盖 `gc_sweep(begin/detach/end)` + `gc_weak(invalidate)` + `gc_dead(cause:"sweep")` + `drop_event`。

### §2 提交记录

- `a7796ecd`：`[agy-code] docs(tasks): S2.7-1 第 0 步设计卡`
- `4eaaa495`：`[claude-acceptance] docs(handoff): 第 0 步核对补充（PASS_WITH_NOTES）`
- `62dae896`：`[agy-code] feat(compiler): S2.7-1 后备追踪 gcCollectCycles 两遍清扫、K7 驱动原语与 G-48 规范/台账同步`
- `8c2a5ad9`：`[agy-code] test(compiler): 补强 V6 inFinalizer 独立触发门控断言`

### §3 实测验证结果（提交态 `8c2a5ad9`，导出副本实测）

1. **全量回归 + `--catalog` + 同机墙钟对比（`origin/develop` `f965b620` vs `HEAD` `8c2a5ad9`）**：

| 项目 | 基线 `f965b620`（导出副本） | 本单 `8c2a5ad9`（导出副本） | 对比 |
| :--- | --: | --: | :--- |
| `regress.ts` 总项 | 44 / 44 ✅ | 44 / 44 ✅ | 零退化 |
| `regress.ts` 墙钟总耗时 | `333.7s` | `330.4s`（E1–E44 分项之和；作业墙钟 `331s`） | `-3.3s`（无回退） |
| `E18`（`jrt_tests.ts`） | `2.0s`（124 passed） | `2.0s`（129 passed） | `+0.0s`（+5 组单测） |
| `E20`（`exec_tests.ts`） | `37.8s`（146 passed） | `37.7s`（150 passed） | `-0.1s`（+4 组端到端） |
| `E23`（`ref_exec.ts`） | `20.3s`（接受干净 544 / 健全性 0/0 / 审计 0） | `20.3s`（接受干净 544 / 健全性 0/0 / 审计 0） | 计数逐项相同 |
| `E24`（`fuzz.ts` 回归种子） | `13.5s`（接受 116 / 拒绝 564 / 健全性 0/0 / 审计 0） | `13.3s`（接受 116 / 拒绝 564 / 健全性 0/0 / 审计 0） | 计数逐项相同 |
| `regress.ts --catalog` | 309 / 309 一致 | 309 / 309 一致 | 一致 |
| `E1`/`E2`/`E3`/`E26`（4 `*-check`） | 零漂移 | 零漂移 | 一致 |
| `E37`（`state_guard`） | 15 项一致 | 15 项一致 | 一致 |
| `E43`（`lower_import_guard`） | 24 文件 0 违规（29/29） | 24 文件 0 违规（29/29） | 一致 |
| `tools` typecheck | 0 错误 | 0 错误 | 一致 |

2. **`impact_scan` & `zero_diff`（导出副本，对比 `origin/develop`）**：
   - `impact_scan.ts`：当前树 6866 文件，可比 6865，只在当前有 1（`compiler/tests/golden_events/gc/04_fallback_sweep_cycle.jn`）；**相同 6865 / 新增拒绝 0 / 新增接受 0 / 其他诊断变化 0**（退出码 `0`）。
   - `zero_diff.ts --base origin/develop --cur HEAD`：`file` 3469 项 0 差、`unit` 2879 项 0 差、`probe` 4477 项 0 差、`matrix` 5681 项 0 差、`fuzz` 1989 项 0 差、`catalog` 1 项 0 差；**总差异 0**（退出码 `0`）。

3. **全量 `ref_exec --gc-audit=stress` 与新种子差分模糊（批次号段 `538787000`，登记于 `docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/fuzz_seeds.json`，全局表未动）**：
   - `node tools/ref_exec.ts --gc-audit=stress`：退出码 `0`；单元 2879，接受且干净 544、健全性缺陷 `0 / 0`、**审计缺陷 `0`**（与默认档逐项相同）。
   - `node tools/fuzz.ts --n 3000 --seed 538787000 --show 0`（默认档）与 `--gc-audit=stress`（压力档）：两档均报告接受 339（干净 244，未验证 95，**健全性缺陷 `0 / 0`**）、拒绝 1753、参考执行 239173 步，并在同一检查器已拒变异体 `E0345/E0345-P105.jn`（`形参模态 → mut`）上触发 1 条基线既有审计缺陷（已登记为 **`D334`**；在 `origin/develop` `f965b620` 导出副本上重放两档均逐字 1:1 复现相同缺陷与 239173 步统计，本单新增缺陷 `0`）。

4. **7 刀撤回变异（导出副本 `8c2a5ad9` 上逐刀实测，全部 7/7 必红）**：
   - **V1**（存活出边 `rc--` 两次）：`exit=1 RED ✅` — `Error: jrt 内部断言：FC-S271-5：GC 后备追踪拆边内部不变式破坏：存活已标记对象 K7Node#1 拆边后 rc 归零（0）@s271_k7_step:1:1`
   - **V2**（`W -> W` 边也 `rc--`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: K7-D7：W 内边拆边绝不得修改 w2.rc`
   - **V3**（跳过拆边前弱项失效）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: K7-D7：拆边前弱项必须已失效`
   - **V4**（拆边开始即置 `JN_GC_FLAG_DEAD`，违反 `G-48`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: G-48：弱项失效后 w1 仍不得置 DEAD`
   - **V5**（`sweepResetFlags` 不清存活对象 `MARKED` 位）：`exit=1 RED ✅` — `Error: jrt 内部断言：FC-S271-9：sweepResetFlags 后存活对象 K7Node#1 仍残留 MARKED 位 @s271_k7_step:1:1`
   - **V6**（`inFinalizer` 期间允许触发自动收集）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: FC-S271-1 / V6：仅 inFinalizer=true 时也绝不得触发自动收集`
   - **V7**（跳过白对象原生 teardown，钩子不执行）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: 非 gc 字段钩子须按声明逆序各执行 1 次`

5. **核对补充 5：零变化强探针（一次性，在导出副本临时设 `gcCollectThreshold=1, gcCollectGrowthFactor=1`，探针未提交）**：
   - `ref_exec.ts`（默认档，全部 2879 语料单元）：`exit=0`，结果与基线逐项相同；共触发 **`9`** 次收集，非空 `W` 次数 **`0`**。
   - `ref_exec.ts --gc-audit=stress`（压力档，全部 2879 语料单元）：`exit=0`，结果与基线逐项相同；共触发 **`9`** 次收集，非空 `W` 次数 **`0`**。
   - `exec_tests.ts`（`E20` 既有 146 项 + 新增 4 项）：既有 #1～#146 与新增 #147～#149 全部通过；共触发 **`245`** 次收集，非空 `W` 次数 **`9`**，且全部 9 次非空 `W` 均落在本单新增强环用例（`s271_self_cycle` / `s271_two_cycle_live` / `s271_cross_heap_cycle` / `s271_one_fault` / `04_fallback_sweep_cycle`），既有 146 项（含 `01`～`03` 黄金夹具）非空 `W` 为 **`0`**（仅 #150 因 `th=1` 提前收集改变了 `04` 夹具内 `objId` 属预期）。
   - 既有 3 份黄金夹具（`01_lifecycle_shadow_weak` / `02_composite_drop_hook` / `03_guard_ka_kb`）在 `th=1, growth=1` 下分别以 `--gc-audit=normal` 与 `--gc-audit=stress` 实跑：6/6 `exit=0` 且与 `.ndjson` **逐字节完全一致**。

### §4 防线清单回填（`FC-S271-1`～`FC-S271-12`）

| 编号 | 落地位置（`文件:行号`） | 说明 |
| :-: | :--- | :--- |
| `FC-S271-1` | `compiler/runtime/gc_rt.ts:440-457, 2337-2343, 2450-2461` | 触发门控禁重入（`closed`/`destroying`/`inFinalizer`/`destroyQueue`/`sweepState`/`rc_only`/`traceableLiveCount<=0`）、`createGcDomain` 非法选项校验 + `gcSweepBegin` 重入断言 |
| `FC-S271-2` | `compiler/runtime/jrt.ts:1981-2003, 2020-2042` + `compiler/tests/runtime/jrt_tests.ts` (#130) | `gcAlloc`/`gcFn` 触发收集期间以 `withTransientCompositeRoot` 保护在途操作数/环境盒并在非 `Fatal` 收集故障时 `dropValue` 清理；`gcAllocFromLoc`/`gcFnFromLoc` 保留 `vLoc`/`hfnLoc` 在 `rt.temps`（实测 `jrt` 故障出口不回收 `rt.temps`，与基线一致） |
| `FC-S271-3` | `compiler/runtime/gc_rt.ts:2377, 2466, 2584` | 唯一复用 `gcMarkFromRoots(..., { clearMarksAfter: false })` 与 `detachByDesc(...)`，非 `GcObj` 目标失败关闭 |
| `FC-S271-4` | `compiler/runtime/gc_rt.ts:2524-2539, 2554-2556` | 拆边前必先完成 `sweepInvalidateWeak`，未完成时 `sweepDetachEdge` 抛内部断言 |
| `FC-S271-5` | `compiler/runtime/gc_rt.ts:2586-2605` | 跨堆域 / 未知目标 / 已标记存活目标拆边后 `rc <= 0` 一律抛内部断言，绝不静默调 `gcRelease` |
| `FC-S271-6` | `compiler/runtime/gc_rt.ts:2632-2636` | 先 `slot.clearSlot()` 并推进 `detachEdgeCursor` 再返回故障/继续，确保续做不重复 `release` |
| `FC-S271-7` | `compiler/runtime/gc_rt.ts:2403-2434, 2528-2530, 2561-2563, 2698-2700` | `G-48` 唯一置 `DEAD` 点在 `commitWhiteObj`；弱项失效、拆边遍中与拆边结束均断言白对象 `DEAD == 0` |
| `FC-S271-8` | `compiler/runtime/gc_rt.ts:2351-2366, 2558-2574, 2672-2674, 2692-2697, 2722-2746, 2826-2828, 2846-2848` | K7 6 个驱动原语严格校验子阶段、目标在 `W` / 非 `W`、游标连续性与未提交约束，违序即断言 |
| `FC-S271-9` | `compiler/runtime/gc_rt.ts:2867-2877` + `compiler/runtime/gc_audit.ts:277` | `sweepResetFlags` 复查全部存活对象 `MARKED == 0` 与 `traceableLiveCount` 一致性；`gc_audit.ts` 同步校验 `traceableLiveCount` |
| `FC-S271-10` | `compiler/runtime/jrt.ts:3619-3801` | `buildValueTeardownSteps` 与 `dropValue` 共用单一步骤生成器，未知 `Value.k` 抛内部断言 |
| `FC-S271-11` | `compiler/runtime/gc_rt.ts:60-66, 2765-2804` + `compiler/runtime/jrt.ts:1072, 3823-3835` + `compiler/tests/runtime/jrt_tests.ts` (#125) | 致命故障码采用“镜像常量 `JN_GC_FATAL_FAULT_CODES` + `E18` 相对 `registry.gen.ts` `PANIC_LEVELS` 漂移守卫”；自身致命照报原名即停，二次可恢复立即升格即停，非 `Fault` 异常原样即抛 |
| `FC-S271-12` | `compiler/runtime/gc_rt.ts:509-528` + `compiler/runtime/jrt.ts:1940-2040` | `closeGcDomain` 干净清理 `Fatal` 出口残留状态；4 处分配安全点严格先审计后收集，收集抛故障时释放瞬态宿主 |

### §5 修法性质与 `patch_census`

- **修法性质汇总**：
  1. `gcCollectCycles` 与两遍清扫状态机 / K7 驱动原语 / `buildValueTeardownSteps` 单一析构步骤重构 / `G-48` 规范对齐：**根本解决**。
  2. `JN_GC_FATAL_FAULT_CODES`（核对补充 1）：**镜像常量 + `E18` 漂移守卫**（受 `E43` 架构边界禁止 `runtime/` 导入 `src/diagnostics/` 约束，非临时补丁；若未来 `PANIC_LEVELS` 增删致命码，`E18` #125 立即红灯阻断）。
  3. `jenny.ts` `resolveEffectiveGcPolicy` 透传（核对补充 2）：**根本解决**（§4.3 连带修复）。
  4. 未新增任何临时补丁（`TEMP` 新增 `0`，`T17` 按范围保持不动交 `S2.7-2` 退役）。
- **`patch_census` 增量（`python3 docs/tests/patch_census.py compiler /tmp/jenny_s271_base/compiler`）**：
  - 全 7 列增量均为 **`0`**（合计保持 `S=66, F=27, T=9, R=277, W=125, K=39, G=10`，零新增轮次补丁或 `TEMP` 标记）。

### §6 没做 / 交接给 `S2.7-2`

- **按范围留给 `S2.7-2` 的事项**：退役 `T17`（`gc_rt.ts:410`、`run.ts:301-320`）、域结束第 2～7 步协议（2.1 → 2.2 → 2.3 → 5）、`rc_only` 第 5 步强环检出与 `GC_CYCLE_LEAK_DETECTED`、`--strict-gc-cycles`、`formal/vectors/gc_teardown_k7_vectors.json` 全量回放，以及 `D333` 评估。
- **留给 `S2.7-2` 的驱动原语签名（均已导出于 `compiler/runtime/gc_rt.ts`，并在 `Runtime` 暴露薄包装）**：
  - `gcSweepBegin(host, domain, site, opts?: { traceFilter?, initialFaultCount?, allowInFinalizer? }): GcSweepState`
  - `sweepInvalidateWeak(host, domain, site?): void`
  - `sweepDetachEdge(host, domain, objId, edgeIdx, opts?: { injectFault?, site? }): GcSweepStepResult`（对应 `Sweep_DetachEdge(o>0, k>0)`）
  - `sweepSkipNonWhiteDetach(host, domain, objId, site?): GcSweepStepResult`（对应 `Sweep_DetachEdge(o>0, 0)`）
  - `sweepFinishDetachPass(host, domain, site?): GcSweepStepResult`（对应 `Sweep_DetachEdge(0, 0)`）
  - `sweepTeardownField(host, domain, objId, fieldIdx, opts?: { injectFault?, site? }): GcSweepStepResult`（对应 `Sweep_TeardownField(o>0, f>0)`）
  - `sweepSkipNonWhiteTeardown(host, domain, objId, site?): GcSweepStepResult`（对应 `Sweep_TeardownField(o>0, 0)`）
  - `sweepFinishTeardownPass(host, domain, site?): GcSweepStepResult`（对应 `Sweep_TeardownField(0, 0)`）
  - `sweepResetFlags(host, domain, site?): GcCollectResult`
  - `gcCollectCycles(host, domain, site, opts?: { traceFilter?, initialFaultCount?, allowInFinalizer? }): GcCollectResult`
- **续点游标结构（`GcSweepState` & `GcSweepObjPlan`，`compiler/runtime/gc_rt.ts:206-248`）**：
  - `GcSweepState` 持有：`subStep: "WeakInval" | "Detach" | "Teardown" | "Reset" | "Done" | "Fatal"`、`itemCursor`、`fieldCursor`、`weakInvalidated`、`markedSet`、`whiteList`（按 `obj.id` 升序）、`whiteSet`、`planById`、`liveEdgeReleaseCounts`、`committedObjs`、`faultCount`、`firstFault`、`fatalCode`、`fatalFault`、`claimedFullCleanup`。
  - `GcSweepObjPlan` 持有：`obj`、`detachSlots`（延迟固化自 `detachByDesc`）、`detachEdgeCursor`（1-based 已拆计数）、`teardownSteps`（延迟固化自 `buildValueTeardownSteps`）、`teardownFieldCursor`（1-based 已拆字段计数）、`committed`（`G-48` 逐对象提交标志）。

---

## 返工交付记录（2026-12-02，返工 1，`agy-code`）

对应独立验收报告 [`2026-12-01_s2_7_1_fallback_trace_acceptance.md`](../../tests/2026-12-01_s2_7_1_fallback_trace_acceptance.md) §7 全部 3 条必改项，逐项完成并实测：

### R1-1 改动内容与修法性质

1. **`FC-S271-2` 补齐 `E18` 四路径回归锁（测试补强，提交 `70913315`）**：
   - `compiler/tests/runtime/jrt_tests.ts` 新增 #130，完整覆盖 `Runtime.gcAlloc` 与 `Runtime.gcFn` 两条直连 API 路径：
     - 阈值 `1` / 增长 `1` 下，仅由在途操作数（或环境盒 `env`）持有的无栈根 `gc` 子对象 `child` 在收集后仍存活且 `DEAD == 0`；
     - 收集期间环钩子抛首次可恢复故障（`DIVIDE_BY_ZERO`）时，在途操作数 / 环境盒必须被析构（钩子运行、所持 `anchor` 引用 `rc` 归还、`envCell.dead == true`、域退出零泄漏）。
2. **`buildValueTeardownSteps` 的 `vec` / `slotbuf` 分支恢复基线次序（根本解决，提交 `70913315`）**：
   - `compiler/runtime/jrt.ts:3702-3735`：去掉 `vec` 与 `slotbuf` 分支多余的 `try ... finally` 包裹，使 `this.release(buf.res, "buf", site)` 与 `this.release(v.res, "buf", site)` 仅在元素析构正常完成后执行，与 `origin/develop` 基线 `dropValue` 及第 0 步核对补充 3 严格等价（无故障路径可观察变化）。
   - `compiler/tests/runtime/jrt_tests.ts` 新增 #131（先红后绿：修复前在 `Vec` 断言 `buf.res.live === true` 变红），锁定 `Vec<Boom>`（同 `probes/p5.jn` 场景）与 `SlotBuf<Boom>` 在元素钩子抛 `DIVIDE_BY_ZERO` 时：`res.live === true`、exit 期间析构事件序列仅为 `["inst:Boom", "inst:Boom"]`（无末尾 `buf` 释放事件）、`rt.leaks()` 留 2 条（与基线一致）。
3. **日志 `FC-S271-2` 描述更正（文档纠偏）**：
   - 已将设计卡 `§0.7` `FC-S271-2` 与 `§4` 防线回填表中的“由栈展开正常析构”更正为实测事实：`gcAllocFromLoc` / `gcFnFromLoc` 保留 `vLoc` / `hfnLoc` 在 `rt.temps`，实测 `jrt` 故障出口不回收 `rt.temps`（`probes/p6.jn` 与 `probes/p7.jn` 在本单与 `origin/develop` 基线表现一致，属基线既有现象，与 `D333` 同片区交 `S2.7-2` 第 0 步一并评估，本单不另登记新台账）。

### R1-2 返工提交态实测（提交 `70913315`，导出副本实测）

1. **`FC-S271-2` 四刀撤回变异（`/tmp/jenny_s271_rw` 导出副本逐刀实测，4/4 必红）**：
   - **M-FC2-1**（`gcAlloc` 撤回 `withTransientCompositeRoot`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: FC-S271-2：gcAlloc 在途操作数内的 child 不得被清扫置 DEAD`
   - **M-FC2-2**（`gcAlloc` `catch` 撤回 `dropValue(v, site)`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: FC-S271-2：gcAlloc 在途操作数的钩子须运行，hooks=boom`
   - **M-FC2-3**（`gcFn` 撤回 `withTransientCompositeRoot`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: FC-S271-2：gcFn 在途环境盒内的 child 不得被清扫置 DEAD`
   - **M-FC2-4**（`gcFn` `catch` 撤回 `dropValue(hfn, site)`）：`exit=1 RED ✅` — `AssertionError [ERR_ASSERTION]: FC-S271-2：gcFn 在途环境盒的钩子须运行，hooks=boom`
2. **`probes/p5.jn` 基线对照（`origin/develop` `f965b620` vs `HEAD` `70913315` 导出副本）**：
   - 两侧逐字节完全一致（`p5.jn IDENTICAL: true`）：
     - `kind=fault fault=DIVIDE_BY_ZERO detail=DIVIDE_BY_ZERO: 除数为 0 @p5.jn:6:21`
     - `leaks=[{"kind":"LEAK","site":"p5.jn:14:10"},{"kind":"LEAK","site":"p5.jn:14:3"}]`
     - `events=buf:Vec<Boom>,buf:Vec<Boom>,buf:Vec<Boom>,inst:Boom,inst:Boom`
3. **全量回归与 `--catalog`（`70913315` 导出副本）**：
   - `node tools/regress.ts`：**44 / 44 ✅**，总耗时 **`336.7s`**（`E18` `2.0s` / **`131 passed`**，`E20` `38.0s` / `150 passed`，`E23` `20.1s` / 接受干净 544 / 健全性 `0/0` / 审计 `0`，`E24` `13.6s` / 接受 116 / 健全性 `0/0` / 审计 `0`，`E19` `tsc 0 错误`）。
   - `node tools/regress.ts --catalog`：**309 / 309 一致**。
   - `patch_census`：全 7 列增量保持 `0`（无新增 `TEMP` 或轮次补丁标记）。
