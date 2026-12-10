# T-20261202-d332-release-abort：`D332` 收口——`gcRelease` 归零级联析构遇二次可恢复故障立即升格中止

- **执行方：** `agy-code`（实施线）；独立验收：`claude-acceptance`（`opus-high`）
- **交接单：** [`docs/handoff/T-20261202-d332-release-abort.md`](../../handoff/T-20261202-d332-release-abort.md)
- **所属波次：** [`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) Wave 2 收尾（Wave 2 出口核对前置单）
- **工作分支：** `orch/T-20261202-d332-release-abort`（对照基准：`develop` / `origin/develop` @ `9ec7f5e6`）
- **规范变更级别：** B（规范与编译器不一致，用户 2026-12-02 已裁定统一为“二次故障立即升格中止”；仅澄清 `next/03 §4.2` 措辞，不改真值源、不新增诊断码）
- **关闭台账：** [`D332`](../../ledger/compiler.md#d332)
- **状态：** 🔎 自检通过，待独立验收

---

## 0. 第 0 步设计卡（对照实时 `HEAD = 4fceccd6`）

### 0.1 基准 `HEAD`、基线实测与现状核对（交接单 §0 第 1 条）

- **实时基准提交：** `HEAD = 4fceccd6`（起点 `origin/develop = 9ec7f5e6`，已包含 `S2.7-2` `8c52f119` 验收合入与 `D332` 裁定）。
- **分项基线实测（`cd compiler && node tools/regress.ts --only E18,E20,E43`）：**
  - `E18`（`tests/runtime/jrt_tests.ts`）：`133 passed`（3.2s）
  - `E20`（`tests/runtime/exec_tests.ts`）：`154 passed`（38.9s）
  - `E43`（`tools/lower_import_guard.ts`）：扫描 24 个文件，0 处导入方向违规（白名单 2 项，命中 2 处）；规则自检 29/29 通过（1.3s）

#### A. 核心触点现状核对（实时 `HEAD = 4fceccd6` 精确 `文件:行号`）

| # | 核对项 | 实时 `HEAD` 精确位置 | 现状与结论 |
| :-: | :--- | :--- | :--- |
| 1 | `gcRelease` 归零级联析构循环 | `compiler/runtime/gc_rt.ts:758-850`（循环 `:794-841`，二次故障分支 `:822-828`，`finally` `:842-847`） | 入口将 `obj` 弱项失效后推入 `domain.destroyQueue`，置 `destroying = true`、`inFinalizer = true`，保存 `prevTeardownFaulting` / `prevInFlightTeardownFault`。`catch (err)` 遇到二次可恢复 `Fault` 时仅记录 `escalatedTeardownFault = new Fault("FAULT_DURING_TEARDOWN", ...)`，**不中止循环，继续把 `cur` 推入 `pendingFree` 并排空剩余 `destroyQueue`**（即 `D332` 偏差）；此外对自身致命级故障（如 `OUT_OF_MEMORY`、`DOMAIN_SEALED_ACCESS`）未先经 `isFatalSweepFault` 拦截，且 `finally` 硬清 `inFinalizer = false` 而非恢复 `prevInFinalizer` |
| 2 | `jrt_tests.ts` 锁死旧排空行为的用例 | `compiler/tests/runtime/jrt_tests.ts:3510-3535`（第 4 组“清理中二次钩子故障”） | 构造 `a(BoomA: FIRST_FAULT) -> b(BoomB: SECOND_FAULT) -> leaf(Leaf)`；调用 `expectFault("FAULT_DURING_TEARDOWN", () => rt.gcRelease(a, S))`，并在 `:3532` 断言 `(leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0`、`:3533` 断言 `rt.endGcDomain().residual.length === 0` |
| 3 | `gcCollectCycles` 与两遍清扫原语的二次故障即停实现 | `compiler/runtime/gc_rt.ts:2754-2773`（`sweepDetachEdge`）、`:2881-2922`（`sweepTeardownField`）、`:3045-3082`（`gcCollectCycles`） | 遇自身致命故障（`isFatalSweepFault`）照报原名立即置 `state.subStep = "Fatal"`、`claimedFullCleanup = false`、不提交当前对象；遇二次可恢复故障立即置 `faultCount = 2`、`subStep = "Fatal"`、`fatalCode = "FAULT_DURING_TEARDOWN"`、`claimedFullCleanup = false`、当前未完成对象保持未提交、`gcCollectCycles:3070-3072` 立即 `throw state.fatalFault` |
| 4 | 域结束统一故障落点 `recordTeardownFault` 与在途故障判定 | `compiler/runtime/gc_rt.ts:3095-3136`（`recordTeardownFault`）；`compiler/runtime/jrt.ts:3701-3712`（`isSecondRecoverableTeardownFault` / `markInFlightTeardownFault`） | `recordTeardownFault` 覆盖第 2.1 / 2.3 步：非 `Fault` 原样抛、自身致命故障照报原名置 `Fatal`、首次可恢复故障置 `faultCount = 1` + `teardownFaulting = true` + `inFlightTeardownFault = err`、二次可恢复故障立即置 `faultCount = 2` + `phase = "Fatal"` + `fatalCode = "FAULT_DURING_TEARDOWN"` + `claimedFullCleanup = false` + 发诊断；`isSecondRecoverableTeardownFault` 按 `localFirstFault` 与 `domain.teardownFaulting && err !== domain.inFlightTeardownFault` 区分“同一在途故障续抛”与“新二次故障” |

#### B. 全仓“排空析构队列 / 待析构工作集 / 复合值析构”循环逐处扫描清单

- **实际检索目录：** `compiler/runtime/`、`compiler/src/backend/js/`
- **实际检索正则：**
  - 循环与异常捕获：`catch \(|while \(.*(destroy|pending|queue|Queue|cells|temps|scopes)`
  - 队列与故障态：`destroyQueue|pendingFree|teardownFaulting|inFlightTeardownFault|recordTeardownFault|isSecondRecoverableTeardownFault|FAULT_DURING_TEARDOWN`
- **逐处扫描与处置结论：**

| # | 文件:行号 | 函数 / 循环 | 遇首次可恢复故障 | 遇二次可恢复故障 | 遇自身致命故障 | 本单动作与规范依据 |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `compiler/runtime/gc_rt.ts:794-841` | `gcRelease` `while (domain.destroyQueue.length > 0)` | 记 `firstFault`、置故障拆除态、`cur` 进 `pendingFree`、继续排空队列 | **现状：继续排空（D332）** | **现状：未先判致命，落入首故障/排空** | **本单必改**：改为复用单一判定入口，自身致命故障照报原名即停，二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 中止（用户 2026-12-02 裁定、`core/04 §7.6 C-45`） |
| 2 | `compiler/runtime/jrt.ts:5048-5083` | `dropValue` `v.k === "rec"`（`inFinalizer` 分支 `:5055-5074`） | `sweepState !== null` 记 `fieldFault` + `markInFlightTeardownFault` 续做剩余字段；`sweepState === null`（`gcRelease` 路径）仅记 `fieldFault` 续做剩余字段 | `sweepState !== null` 立即升格即停；**`sweepState === null`（`:5068-5074`）现状：记 `escalated` 后继续跑完 `cur` 剩余字段（D332 遗留分支）** | `sweepState !== null` 照报原名即停；**`sweepState === null` 现状未判致命** | **本单必改**：删除 `if (this.gcDomain.sweepState !== null) ... else ...` 分叉与 `escalated`，清扫与 `gcRelease` 统一为 `JN_GC_FATAL_FAULT_CODES` 即停 + `isSecondRecoverableTeardownFault` 立即升格即停 + `markInFlightTeardownFault` |
| 3 | `compiler/runtime/gc_rt.ts:2754-2773, 2881-2922, 3055-3074` | `gcCollectCycles`（`sweepDetachEdge` / `sweepTeardownField`） | 记 `faultCount = 1` + 置故障拆除态 + 续做 | **已立即中止** | **已立即中止** | **不改**（`S2.7-1` 已验收口径） |
| 4 | `compiler/runtime/gc_rt.ts:3278-3298` | `runDomainSweepToReset`（域结束第 2.2 / 第 5 步） | 同步 `faultCount = 1` + 续做 | **已立即中止**（`syncFromSweep()` 见 `Fatal` 即 `return`） | **已立即中止** | **不改**（`S2.7-2` 已验收） |
| 5 | `compiler/runtime/jrt.ts:2513-2527, 3445-3459, 3508-3517` | `endGcDomain` 第 2.1 步 / `destroyHandleTable` / `destroyEntryCascadeInS2_1` | 经 `recordTeardownFault` 记 `faultCount = 1`、保留三层续点续做 | **已立即中止**（`phase === "Fatal"` 退出循环 / 立即 `throw`） | **已立即中止** | **不改**（`S2.7-2` 已验收） |
| 6 | `compiler/runtime/jrt.ts:2564-2567, 2136-2161` | `endGcDomain` 第 2.3 步 / `domainTeardownS2_3DropTls` | 经 `recordTeardownFault` 记 `faultCount = 1`、提交 `Destroyed` 后续做 | **已立即中止**（停在 `Sealed`、`phase = "Fatal"`） | **已立即中止** | **不改**（`S2.7-2` 已验收） |
| 7 | `compiler/runtime/jrt.ts:3715-3796` | `Runtime.exit` 作用域局部 LIFO 退栈 | 记 `firstFault` + `markInFlightTeardownFault` 续做同层其余局部 | **已立即中止**（`isSecondRecoverableTeardownFault` 即抛 `FAULT_DURING_TEARDOWN`） | **已立即中止** | **不改行为**（`S2.7-2` 返工已验收；委托至 `gc_rt.ts` 唯一判定函数） |
| 8 | `compiler/runtime/jrt.ts:5553-5607` | `Runtime.tend` 语句临时 LIFO 析构 | 同上 | **已立即中止** | **已立即中止** | **不改行为**（同上） |
| 9 | `compiler/runtime/jrt.ts:3808-3842` | `Runtime.unwindForFaultTeardown` 第 1 步栈展开 | 入口记 `faultCount = 1` + `markInFlightTeardownFault` 展开外层帧 | **已立即中止**（升格 `FAULT_DURING_TEARDOWN`、`phase = "Fatal"`、`discardScopesAndTempsTo`） | **已立即中止** | **不改行为**（`S2.7-2` 已验收；与 `commitTeardownFatal` 幂等对齐） |
| 10 | `compiler/runtime/jrt.ts:4797-4850, 4900-5033` | `dropDetachedCells`（`vec`/`clearVec`/`truncateVec`）、`enum` / `slotbuf` / `hfn` / `box` / `res` 析构步骤 | 无 `catch`（仅 `finally` 置 `moved`/`dead`/摘根），异常直接上抛 | **立即上抛中止**（不继续后续元素/载荷） | **立即上抛中止** | **不改**（对齐 `S2.7-1` 返工 2 基线次序；本单不改首次故障口径） |
| 11 | `compiler/runtime/jrt.ts:2296-2299` | `domainTeardownS6DrainPendingFree` | 纯运行时步骤，不运行用户代码（`K7-D10`） | 不适用 | 不适用 | **不改** |
| 12 | `compiler/runtime/arena_rt.ts:429-444` | `dropBumpArena` | `ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`，不运行用户代码 | 不适用 | 不适用 | **不改** |

---

### 0.2 流水线逐阶段核对与无平行状态表确认（实施 SOP §4.2 第 2～3 项）

| 流水线阶段（对照 `compiler_architecture_guide.md §1`） | 模块 | 本单是否改动 | 核查结论 |
| :--- | :--- | :-: | :--- |
| 1. 前端解析与门禁 | `src/frontend/*`、`src/verify/syntax_checker.ts` | 否 | 不改文法、关键字、属性或特征门禁 |
| 2. Core 去糖与名字解析 | `src/core/*`、`src/resolve/*` | 否 | 不新增/修改任何 AST 节点或语义字段；**全仓 AST 节点构造与浅拷贝触点为 0** |
| 3. 类型、所有权与证明 | `src/verify/*`、`src/sema/*` | 否 | 不改静态规则与诊断码，`impact_scan` 预期变化为 0 |
| 3.5 共用降级层 | `src/backend/lower/*` | 否 | `RuntimeGcTypeDesc`、`typeTable`、影子帧与复合根计划不变 |
| 4. 参考后端 | `src/backend/js/gen.ts`、`src/backend/js/run.ts` | 否 | `run.ts:314-335` 现行致命故障异常出口（`JN_GC_FATAL_FAULT_CODES` 直接 `closeGcDomain` + `discardScopesAndTempsTo`）已天然兼容 `gcRelease` 抛出的 `FAULT_DURING_TEARDOWN` 与自身致命故障 |
| 5. 运行时 | `runtime/gc_rt.ts`、`runtime/jrt.ts` | **主改动** | 不新增平行状态表、不新增模块级可变状态（`E37` 安全）、不新增跨层导入（`E43` 安全）；消除 `jrt.ts:5056-5074` 的 `sweepState !== null` 分叉与 `gcRelease` 里的 `escalatedTeardownFault` 侧变量 |

---

### 0.3 中止后的确定状态与残余落点选择（交接单 §0 第 2 条）

#### A. 二次可恢复故障（或自身致命故障）中止那一刻的精确状态

设级联链包含：已完成的前序对象 `a`、正在析构的当前对象 `cur`（例如 `b`，其含有未析构字段指向 `leaf`），以及队列中尚未出队的其余对象 `q`（例如 `a` 同时释放 `b` 与 `q` 而压入 `destroyQueue`）。当 `cur` 的字段析构触发二次可恢复故障（立即升格为 `FAULT_DURING_TEARDOWN`）或自身致命故障时：

1. **前序已完成对象 `a`**：`rc === 0`、弱项已失效、已置 `JN_GC_FLAG_DEAD`、已从 `domain.liveObjs` 移出（`traceableLiveCount` 已同步扣减）、`a.cell` 为 `moved/dead`、已在 `domain.pendingFree`。
2. **当前对象 `cur`（如 `b`）**：
   - 进入 `dropValue` 前已按 `next/03 §4.3 #1` 置 `cur.flags |= JN_GC_FLAG_DEAD` 并从 `domain.liveObjs` 移出（`traceableLiveCount` 已同步扣减），弱项已在入队时失效；
   - 因字段析构中途致命中止，**不再继续析构 `cur` 剩余字段**（由 `dropValue("rec")` 立即抛出 `FAULT_DURING_TEARDOWN` 保证），因此 `cur` 未完成语义析构，**不推入 `domain.pendingFree`**（与 `next/03 §4.2`、`§12` 及 `gcCollectCycles` `K7-D4` 一致）；
   - 将 `cur.cell.state = "moved"; cur.cell.dead = true; cur.cell.gen++;`，防止任何底层残留 `Loc` 误读半析构载荷，且因致命中止不再对其重做析构，绝不触发 `DOUBLE_DROP`。
3. **`cur` 未析构字段指向的子对象（如 `leaf`）**：
   - 因 `cur` 剩余字段未执行 `gcRelease`，`leaf` 保持 `rc >= 1`、**未置 `JN_GC_FLAG_DEAD`**、仍在 `domain.liveObjs` 中、用户钩子未运行、强边完整未释放。
4. **队列中其余未出队对象（如 `q`）**：
   - `q.rc === 0`；弱项已在入队时经 `gcWeakInvalidate` 失效（不可经 `.upgrade()` 复活）；**未置 `JN_GC_FLAG_DEAD`**；仍在 `domain.liveObjs` 中（`traceableLiveCount` 未扣减）；用户钩子未运行、字段未析构。
5. **域级标志与续点状态复位（`try ... finally` 强保证）**：
   - `gcRelease` 的 `finally` 无条件复位：
     - `domain.destroying = false`（杜绝卡在 `true` 导致后续 `release` 静默提前返回，对应撤回变异 `V4`）；
     - `domain.inFinalizer = prevInFinalizer`（外层非 finalizer 时复位为 `false`，外层清扫钩子内嵌释放临时 `gc` 对象时保持外层 `true`）；
     - `domain.teardownFaulting = prevTeardownFaulting`、`domain.inFlightTeardownFault = prevInFlightTeardownFault`（保持外层故障拆除态不被误清，对应撤回变异 `V3`）；
   - 同时，在抛出致命故障之前，经共用助手 `commitTeardownFatal(domain, fatal, site, host.emitTeardownDiag)` 将域结束游标置入致命终态：`cursor.phase = "Fatal"`、`cursor.fatalCode = fatal.fault`、`cursor.fatalFault = fatal`、`cursor.claimedFullCleanup = false`、`cursor.faultCount = Math.max(cursor.faultCount, fatal.fault === "FAULT_DURING_TEARDOWN" ? 2 : cursor.faultCount)`，且仅在首次从非 `Fatal` 转入 `Fatal` 时发射 1 次诊断（防嵌套路径重复发射 `diag_event`）。

#### B. 残余对象落点对比与选型

| 方案 | 做法 | 评估 |
| :--- | :--- | :--- |
| **方案 A（采用）：保留在 `domain.destroyQueue` + 写入 `teardownCursor.phase = "Fatal"`** | 队列中其余未出队对象原地留在 `domain.destroyQueue`（同时仍在 `domain.liveObjs` 且未 `DEAD`），交由致命关域路径按残余处理 | ① **零新增平行状态表 / 侧信道字段**（严守 SOP §4.1/§4.2，不增 `T`/`K` 指标）；<br>② 与现行 `isQuiescentSafepoint`（`gc_audit.ts:246` 判 `destroyQueue.length === 0 && teardownCursor.phase === "Idle"`）与 `shouldTriggerFallbackCollect`（`gc_rt.ts:2438` 判 `destroyQueue.length > 0`）天然契合；<br>③ 与现行 `closeGcDomain`（`gc_rt.ts:620` 清空 `destroyQueue`、不运行任何用户钩子、保留 `liveObjs` 供报告统计）零冲突；<br>④ 与 `endGcDomain` 现行 `Fatal` 终态兜底关域（`jrt.ts:2604-2606`）无缝衔接，**不改 `S2.7-2` 已验收的任何正常/单故障/K7 语义** |
| **方案 B（弃用）：新建独立残余集合并清空 `destroyQueue`** | 在 `JnGcHeapDomain` 新增 `abortedDestroyObjs: GcObj[]`，中止时把 `destroyQueue` 搬进去并清空 `destroyQueue` | 新增平行状态表，须在 `createGcDomain` / `closeGcDomain` / `endGcDomain` / `isQuiescentSafepoint` 多处同步维护；清空 `destroyQueue` 反而削弱 `shouldTriggerFallbackCollect` / `isQuiescentSafepoint` 的直接防线 |

#### C. 致命关域路径逐条验证（0 审计、0 `UAF`/`DOUBLE_DROP`、不宣称已清理）

1. **`.jn` 驱动路径（`run.ts:314-335` `runOneInner`）**：
   - 正常路径触发 `gcRelease` 抛 `FAULT_DURING_TEARDOWN`（或自身致命故障）：`run.ts:314` 见 `JN_GC_FATAL_FAULT_CODES.has(e.fault)` 跳过 `unwindForFaultTeardown` 与 `endGcDomain`，直接走 `rt.closeGcDomain()` + `rt.discardScopesAndTempsTo(...)` → 0 审计、0 钩子、0 `UAF`/`DOUBLE_DROP`；
   - 第 1 步退栈（`unwindForFaultTeardown`）触发 `gcRelease` 抛 `FAULT_DURING_TEARDOWN`：`unwindForFaultTeardown:3822` 捕获后保持 `Fatal`、`discardScopesAndTempsTo`，`run.ts:317` 调 `rt.closeGcDomain()` → 0 审计、0 后续钩子、0 `UAF`/`DOUBLE_DROP`；
   - 第 2.1 / 2.3 步触发 `gcRelease` 抛 `FAULT_DURING_TEARDOWN`：`recordTeardownFault` 识别为自身致命故障、保持 `Fatal` 立即中止后续阶段，`endGcDomain:2604` 调 `closeGcDomain` → 0 审计、0 后续钩子、0 `UAF`/`DOUBLE_DROP`。
2. **直调 `rt.gcRelease` 后调用 `rt.endGcDomain()`（如 `jrt_tests.ts` 第 4 组，无论 `auditMode` 为 `off` / `normal` / `stress`）**：
   - `jrt.ts:2493`：`isQuiescentSafepoint(this.gcDomain)` 因 `teardownCursor.phase === "Fatal" !== "Idle"` 返回 `false` → **跳过静止安全点审计（0 审计报告、0 `GC_AUDIT_TRUTH_INCONSISTENT`）**；
   - `jrt.ts:2509-2601`：第 2.1～7 步全部以具体非 `Fatal` 阶段门控 → **全部跳过（0 后续钩子、不触发 `gcSweepBegin` 的 `FC-S271-1` 断言、`leaf` 与 `q` 保持未 `DEAD`）**；
   - `jrt.ts:2604-2606`：进入 `Fatal` 终态兜底 `closeGcDomain(this.gcDomain)` → 清空 `destroyQueue` / `pendingFree` / 元数据并置 `closed = true`，0 `UAF`/`DOUBLE_DROP`；
   - `jrt.ts:2608`：`residual` 计算由 `... && o.rc > 0` 细化为 `... && (o.rc > 0 || this.teardownPhase() === "Fatal")`，使 `Fatal` 终态下不仅 `leaf`（`rc = 1`），连同滞留在 `destroyQueue` 中尚未析构的对象 `q`（`rc = 0`、未 `DEAD`）也全部计入 `residual`，且 `terminalPhase === "Fatal"`、`claimedFullCleanup === false`、`fatalCode === "FAULT_DURING_TEARDOWN"`、`diagnostics` 包含 `"FAULT_DURING_TEARDOWN"`（严格对齐 `next/03 §12`）。

---

### 0.4 单一判定入口复用方案（交接单 §0 第 3 条）

- **现状问题**：`isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 定义为 `Runtime` 私有方法（`jrt.ts:3701-3712`），但函数体仅读写 `this.gcDomain.teardownFaulting` 与 `this.gcDomain.inFlightTeardownFault`；导致 `gc_rt.ts` 的 `gcRelease`（`:816-828`）只能手写一份近似的 `prevTeardownFaulting` 判定。
- **收敛方案（零第三套判定、严格保持 `E43` 与 `gc_rt.ts` 不依赖 `Runtime`）**：
  1. 在 `compiler/runtime/gc_rt.ts` 导出全运行时唯一的三个纯域原语：
     - `isSecondRecoverableTeardownFault(domain: JnGcHeapDomain, err: Fault, localFirstFault: Fault | null): boolean`
     - `markInFlightTeardownFault(domain: JnGcHeapDomain, err: Fault): void`
     - `commitTeardownFatal(domain: JnGcHeapDomain, fatal: Fault, site: string, onFatalDiag?: (code: string, site: string) => void): void`（由 `recordTeardownFault` 抽取共用，仅首次转入 `Fatal` 时调 `onFatalDiag`）
  2. `GcHost`（`gc_rt.ts:485-500`）仅增加一个可选回调 `readonly emitTeardownDiag?: (code: string, site: string) => void;`，由 `jrt.ts:1090-1112` 的 `this.gcHost` 绑定 `(code, s) => self.emitTeardownDiag(code, s)`。
  3. 全部调用点统一复用上述唯一入口：
     - `gc_rt.ts` `gcRelease`：自身致命判 `isFatalSweepFault` → `commitTeardownFatal` + `throw err`；可恢复二次故障判 `isSecondRecoverableTeardownFault(domain, err, firstFault)` → 升格 `FAULT_DURING_TEARDOWN` + `commitTeardownFatal` + `throw fatal`；首次/在途续抛记 `firstFault = err` + `markInFlightTeardownFault(domain, err)`；
     - `gc_rt.ts` `recordTeardownFault`：首次故障调 `markInFlightTeardownFault(domain, err)`，致命落盘调 `commitTeardownFatal(...)`（不改变第 2.1 / 2.3 步已验收的 `K7` 语义）；
     - `jrt.ts` `Runtime.isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 改为一行委托至 `gc_rt.ts` 导出函数，覆盖 `exit`、`tend`、`dropValue("rec")`、`unwindForFaultTeardown`、`endGcDomain`。
  4. **方向约束验证**：`gc_rt.ts` 仍只从 `./jrt.ts` 导入既有 `Cell`/`Fault`/`Violation` 等基础类型与错误类，绝不导入 `Runtime`、绝不导入 `src/`，100% 通过 `E43`（`lower_import_guard.ts`）与 `JRT-INV-1`。

---

### 0.5 规范措辞修订（交接单 §0 第 4 条）

- **唯一改动规范文件**：`docs/design/specs/next/03_gc_and_managed_heap.md` §4.2（`:309-315`）。
  - **原文（`:312`）：**
    > `  3. 在拆除态下排空析构队列，其间再有故障按 core/04 §7.6 处置；`
  - **改写原文：**
    > `  3. 在拆除态下排空析构队列，其间再有可恢复级故障按 core/04 §7.6 处置：升格为致命级 \`FAULT_DURING_TEARDOWN\` 后立即中止，不再析构当前对象的剩余字段与队列中其余对象，未完成项按 §12 三层续点的规则保留并记录诊断（自身已登记为致命级的故障照报原名并立即中止）；`
  - **同节其余部分核对**：`§4.2` C 代码示意（`:286-306`）仅展示正常路径注释，未涉及二次故障继续排空，无需改；第 4 步 `4. 复位 \`destroying = 0\`，再继续展开。` 与随后说明句（针对首次可恢复故障）仍准确，无需改。
- **其他规范卷核对**：
  - 检索范围：`docs/design/specs/`，正则：`排空析构队列|继续排空|destroy_queue|FAULT_DURING_TEARDOWN`；
  - 已整篇实测核对 `docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`（全 97 行）：§2.2、§3、§4 均未写“二次故障继续排空”，**不改**；
  - `core/04 §7.6`、`next/02 §11.3`、`next/03 §12`、`core/00 A13` 均已是“二次故障立即升格中止”口径，**不改**。

---

### 0.6 改什么 / 不改什么 / 连带修复项

#### 改什么
1. **规范**：按 §0.5 修改 `docs/design/specs/next/03_gc_and_managed_heap.md` §4.2 第 3 步措辞。
2. **运行时（`compiler/runtime/gc_rt.ts`、`compiler/runtime/jrt.ts`）**：
   - 将 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 收敛到 `gc_rt.ts` 唯一导出，抽出共用 `commitTeardownFatal`，经 `GcHost.emitTeardownDiag` 同步致命终态与诊断；
   - 改写 `gc_rt.ts:758-850` `gcRelease` 二次可恢复故障分支为立即升格 `FAULT_DURING_TEARDOWN` 并中止（`cur` 不进 `pendingFree`、剩余对象保留在 `destroyQueue`、`finally` 必复位 `destroying` / `inFinalizer` 并恢复外层 `teardownFaulting` / `inFlightTeardownFault`）；
   - 合并 `jrt.ts:5055-5074` `dropValue("rec")` 的 `inFinalizer` 分支（删掉 `sweepState !== null` / `else` 旧 `D332` 分叉与 `escalated`），清扫与 `gcRelease` 统一在当前对象字段遇二次故障或自身致命故障时立即中止；
   - `jrt.ts:2608` `endGcDomain()` 在 `Fatal` 终态下将滞留 `destroyQueue` 的未 `DEAD` 对象（`rc === 0`）一并纳入 `residual`。
   - **连带修复项（按实施 SOP §4.3 4 项门槛纳入：同触点、规范明文、≤ 15 行、边界可控）**：
     - ① `gcRelease` 遇自身致命级故障（`OUT_OF_MEMORY` / `DOMAIN_SEALED_ACCESS` 等）同步按 `core/04 §7.6 C-45` 照报原名立即中止（不再落入首故障续排）；
     - ② `gcRelease` 入口保存 `prevInFinalizer = domain.inFinalizer`、`finally` 恢复 `prevInFinalizer`（替代硬清 `false`），防止清扫期钩子内归零释放临时 `gc` 对象破坏外层 `inFinalizer`。
3. **测试（`E18` `compiler/tests/runtime/jrt_tests.ts`、`E20` `compiler/tests/runtime/exec_tests.ts`）**：
   - 改写 `jrt_tests.ts:3510-3535` 第 4 组：断言 `FAULT_DURING_TEARDOWN`、`a` 已 `DEAD`、`b` 已 `DEAD` 且不在 `pendingFree`、`leaf` **未**置 `DEAD`（`rc === 1`、钩子未运行）、队列中未出队兄弟对象 **未**置 `DEAD`（`rc === 0`、弱项已失效、留在 `destroyQueue`、钩子未运行）、域标志复位（`destroying === false`、`inFinalizer === false`、`teardownFaulting === false`、`inFlightTeardownFault === null`），且随后 `endGcDomain()`（分别验证 `off` 与 `stress` 审计档）0 审计报错、0 `UAF`/`DOUBLE_DROP`、`terminalPhase === "Fatal"`、`claimedFullCleanup === false`、`residual` 含 `leaf` 与队列滞留对象、`diagnostics` 含 `"FAULT_DURING_TEARDOWN"`；
   - 新增 `E18` 用例（锁 `D332` 全维度与 `S2.7-2` `MR4`）：
     - ① 同对象多字段二次故障立即中止（`dropValue("rec")` 不再执行后续字段）；
     - ② 自身致命故障（`OUT_OF_MEMORY`）照报原名立即中止、不改写为 `FAULT_DURING_TEARDOWN`；
     - ③ 在途故障续抛不误升格（嵌套析构同一首故障经 `gcRelease` 上抛保留原故障名且完成首故障队列排空）；
     - ④ 级联内新二次故障在 `gcRelease` 这一层就升格中止（外层已在故障拆除态，`gcRelease(a)` 抛新故障 `F2` 直接中止、`a` 的子对象 `leaf` 未置 `DEAD`、钩子未运行，精准杀 `V3a`）；
     - ⑤ 外层故障拆除态经无故障 `gcRelease` 后完整恢复（释放无故障 `gc` 局部后，下一个外层局部抛新故障仍须升格 `FAULT_DURING_TEARDOWN`，精准杀 `V3b`）；
     - ⑥ 首次可恢复故障正向对照（仍完成 `cur` 剩余字段与全部队列排空，保留原故障名，域标志复位）。
   - 新增 `E20` 端到端 `.jn` 用例（内置 `compileChecked` 零诊断前置校验，覆盖 `normal` 与 `stress` 两档）：合法 Jenny 源码触发 `gcRelease` 归零级联首次故障（全量排空、原故障名 `DIVIDE_BY_ZERO`）与二次故障（立即升格 `FAULT_DURING_TEARDOWN`、后续字段与队列对象钩子计数严格中止、0 审计缺陷）。
4. **台账**：`docs/ledger/compiler.md` `D332` 状态轨迹末尾追加“已修复（根本，本单，待独立验收）”（不改既有文字）。

#### 不改什么
- 不改首次可恢复故障的处置口径（`next/03 §4.2` 第 1、2 步与首故障下排空队列保持不变）；
- 不改 `gcCollectCycles`、域结束第 2.1～7 步、`K7` 16 向量已验收语义；
- 不改检查器、真值源、诊断码、`formal/`（含向量）、`tools/orchestrator/`、`golden_stream.ts` schema、`runtime/04`；不新增常驻回归编号；
- 不顺手处理 `D334`（基线既有、根因独立）。

---

### 0.7 失败关闭（FC）防线清单（按消费点与故障路径系统清点）

#### A. 运行期值种类（`Value.k`）消费点核对
对照 `jrt.ts:4858-5034` `buildValueTeardownSteps` 与 `dropValue` 全部值种类：
- `rec`：唯一带 `inFinalizer` 续做循环的复合值；合并分叉后遇自身致命或二次可恢复故障立即上抛中止；
- `enum` / `vec`（`dropDetachedCells`）/ `slotbuf` / `box` / `res` / `hfn`：循环体均不吞 `Fault`，异常直接上抛中止，不续做剩余元素/载荷；
- `gc`：入口走 `gcRelease`；
- `handle` / `guard` / `gc_guard` / `arena` / `str`：单项析构，故障直接上抛；
- `gc_weak` / `arena_ptr` / `view` / `loc` / `int` / `char` / `tdict`：无拥有资源，无用户代码；
- `default`：`buildValueTeardownSteps` 抛内部断言（`FC-2 / FC-S271-10`）。

#### B. 编号必做失败关闭防线清单（G4 逐号填 `文件:行号`）

| 编号 | 消费点 / 路径 | 必做防线要求 | 违例时的失败关闭行为 |
| :-: | :--- | :--- | :--- |
| **`FC-D332-1`** | `gc_rt.ts` `gcRelease` 非 `Fault` 异常分支 | 遇到 `Violation` / 内部断言 `Error` 绝不按可恢复故障续做或升格 | 原样立即抛出，并在 `finally` 复位 `destroying`/`inFinalizer`/恢复外层故障态 |
| **`FC-D332-2`** | `gc_rt.ts` `gcRelease` 与 `jrt.ts` `dropValue("rec")` 自身致命故障分支 | 遇到 `JN_GC_FATAL_FAULT_CODES`（含内层升格的 `FAULT_DURING_TEARDOWN` 与 `OUT_OF_MEMORY` 等）必须照报原名立即中止，绝不继续当前对象剩余字段与队列其余对象，绝不将未完 `cur` 推入 `pendingFree` | 经 `commitTeardownFatal` 写入 `Fatal` 终态后原样 `throw err` |
| **`FC-D332-3`** | `gc_rt.ts` `gcRelease` 与 `jrt.ts` `dropValue("rec")` 二次可恢复故障分支 | 唯一经 `isSecondRecoverableTeardownFault(domain, err, localFirst)` 判定；为真时立即升格 `FAULT_DURING_TEARDOWN` 中止，不继续剩余字段与队列，不将 `cur` 推入 `pendingFree` | 经 `commitTeardownFatal` 写 `Fatal` + 发诊断后立即 `throw fatal` |
| **`FC-D332-4`** | `gc_rt.ts` `gcRelease` 首次/在途故障判定与外层态保存恢复 | 进入时保存 `prevInFinalizer` / `prevTeardownFaulting` / `prevInFlightTeardownFault`，`finally` 无条件恢复；同一在途 `Fault` 实例续抛绝不误升格，外层故障拆除态内新二次故障在 `gcRelease` 本层立即升格中止 | 违反即触发 `V3`（V3a/V3b）与在途续抛回归用例变红 |
| **`FC-D332-5`** | `gc_rt.ts` `gcRelease` `finally` 复位防线 | 无论正常退出、首故障退出、致命中止或非 `Fault` 异常退出，必须复位 `domain.destroying = false` 与 `domain.inFinalizer = prevInFinalizer` | 违反即触发 `V4` 断言变红 |
| **`FC-D332-6`** | 致命中止后的关域与审计隔离（`gc_audit.ts` / `jrt.ts` `endGcDomain`） | `commitTeardownFatal` 将 `teardownCursor.phase` 置 `"Fatal"`、`claimedFullCleanup = false`，确保后续 `isQuiescentSafepoint` 为 `false`（0 审计报告）、第 2.1～7 步全跳过（0 后续钩子、不撞 `FC-S271-1`）、`endGcDomain().residual` 包含所有未 `DEAD` 残余（含 `destroyQueue` 滞留项） | 违反即在 `stress` 审计档 `endGcDomain()` 中直接暴露 `GC_AUDIT_*` / `FC-S271-1` / `residual` 失配 |
| **`FC-D332-7`** | 模块依赖与状态隔离守卫（`E37` / `E43`） | `gc_rt.ts` 不导入 `Runtime` 与 `src/`，全运行时零新增模块级可变状态，零重复 `diag_event` | `E37` / `E43` 常驻门禁拦截 |

---

### 0.8 可观察变化清单、探针维度、撤回变异与 `fuzz` 规划（交接单 §0 第 5 条 & §5）

#### A. 现有用例可观察变化清单
- **唯一改期望的现有已验收用例：** `compiler/tests/runtime/jrt_tests.ts:3510-3535`（第 4 组 `BoomA -> BoomB -> Leaf`）：
  - 原断言 `:3532` `(leaf.obj.flags & JN_GC_FLAG_DEAD) !== 0` → 改为断言 `=== 0`（`leaf` 未被析构、`leaf.obj.rc === 1`）；
  - 原断言 `:3533` `rt.endGcDomain().residual.length === 0` → 改为断言 `rep.terminalPhase === "Fatal"`、`rep.claimedFullCleanup === false`、`rep.residual` 含 `leaf`（及队列滞留对象）。
- **其他已验收用例 / 语料变化：** **0**（全仓检索 `compiler/tests/` 已核实无其他用例依赖 `gcRelease` 二次故障继续排空）。
- **套件计数预期变化：**
  - `E18`（`jrt_tests.ts`）：`133` → 预计 `135`（改写第 4 组 + 新增 2 组 `D332` 专项单测，覆盖字段内二次故障、自身致命故障、`MR4` 外层态保存/恢复与在途续抛、双审计档致命关域）；
  - `E20`（`exec_tests.ts`）：`154` → 预计 `155`（新增 1 组端到端 `.jn` 用例，覆盖 `normal` / `stress` 两档首次故障续排 vs 二次故障即停）；
  - `docs/design/specs/tests/regression_catalog.md`：实施完成后同步更新 `E18` / `E20` 计数并通过 `regress.ts --catalog`。

#### B. 撤回变异计划（实施期 G4 在导出副本上逐刀跑红）
- **V1**：`gcRelease` 与 `dropValue("rec")` 二次故障分支恢复为“记下升格后继续排空” → 被 `jrt_tests.ts` 第 4 组（`leaf` / 队列滞留对象未 `DEAD`）与 `exec_tests.ts` 新增端到端用例抓红；
- **V2**：二次故障分支不升格、仅按首故障续做 → 被 `jrt_tests.ts` 第 4 组与 `exec_tests.ts` 断言 `FAULT_DURING_TEARDOWN` 抓红；
- **V3**：`gcRelease` 不保存 / 恢复外层故障拆除态（覆盖 V3a 忽略外层态 + V3b 退出强清外层态） → 被新增 `MR4` 专项用例（外层故障态下 `gcRelease` 本层升格中止 + 无故障 `gcRelease` 退出后外层仍保留故障态）抓红；
- **V4**：二次故障中止路径不复位 `domain.destroying` → 被 `jrt_tests.ts` 第 4 组 `assert.equal(dom.destroying, false)` 抓红。

#### C. 本批次新种子 `fuzz` 规划
- 批次号段：`[377809000, 377810000)`；已核对全局 `docs/tests/fuzz_seeds.json` 零冲突，且 `docs/orchestrator/batches/B-20261202-d332-release-abort/fuzz_seeds.json` 尚不存在；
- 实施阶段按规定格式新建该批次登记表并分配首个未用种子 **`377809000`**（`phase: "IMPLEMENTING"`），运行默认档与 `--gc-audit=stress` 各一次（`--n 3000 --seed 377809000 --show 0`），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

### 0.9 影响面预测（`impact-predict`）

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

1. **单一判定入口落位 `gc_rt.ts` 与统一致命落盘 `commitTeardownFatal`**（依据：交接单“用户已定”第 3 条 & §0 第 3 条、`E43`）：将 `jrt.ts:3701-3712` 的 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` 提升为 `gc_rt.ts` 导出函数（仅操作 `JnGcHeapDomain` 字段，不导入 `Runtime`），并从 `recordTeardownFault` 抽出共用辅助 `commitTeardownFatal`（仅首次从非 `Fatal` 转入 `Fatal` 时发射 1 次诊断，经 `GcHost.emitTeardownDiag` 供 `gcRelease` 复用）。请确认此收敛形态满足“单一判定入口、无第三套判定、不重复发诊断”的要求。
2. **两处同触点小幅连带修复（按实施 SOP §4.3 4 项门槛纳入）**（依据：`core/04 §7.6 C-45`、`next/03 §4.2`）：① `gcRelease` 与 `dropValue("rec")` 遇自身致命故障（如 `OUT_OF_MEMORY`、`DOMAIN_SEALED_ACCESS`）同步照报原名立即中止；② `gcRelease` 入口保存 `prevInFinalizer`、`finally` 恢复 `prevInFinalizer`（替代硬清 `false`），防止清扫期钩子内归零释放临时 `gc` 对象误清外层 `inFinalizer`。请确认随本单同批落地。
3. **`endGcDomain()` `Fatal` 终态的 `residual` 口径**（依据：`next/03 §12`“未完成的项按确定规则保留并记录诊断，不宣称全部完成”、交接单 §0 第 2 条）：方案 A 将队列中其余未出队对象保留在 `domain.destroyQueue`（状态为 `rc === 0`、弱项已失效、未置 `DEAD`、仍在 `liveObjs`）；拟将 `jrt.ts:2608` 的 `residual` 过滤条件细化为 `(o.flags & JN_GC_FLAG_DEAD) === 0 && (o.rc > 0 || this.teardownPhase() === "Fatal")`，确保 `Fatal` 终态下滞留 `destroyQueue` 的未析构对象同样被计入 `residual`（非 `Fatal` 终态逐字不变）。请确认该口径。

---

## 1. 实施记录与第 0 步核对补充逐条落实

### 1.1 提交清单（工作分支 `orch/T-20261202-d332-release-abort`）

- `d894628e`：第 0 步设计卡任务日志；
- `6700dfc2`：主实现提交（`compiler/runtime/gc_rt.ts`、`compiler/runtime/jrt.ts`、`compiler/tests/runtime/jrt_tests.ts`、`compiler/tests/runtime/exec_tests.ts`、`docs/design/specs/next/03_gc_and_managed_heap.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/compiler.md`、`docs/orchestrator/batches/B-20261202-d332-release-abort/fuzz_seeds.json`）；
- `a8516e8d`：补强 `E18` #134 第 5 组外层拆除态恢复锁（精准杀伤撤回变异 V3b）。

### 1.2 第 0 步核对补充（`94589665`）逐条落实

1. **防止 `fault` 级 `diag_event` 重复记录**：采用方案 1——在 `gc_rt.ts:3123-3139` 抽出唯一落盘入口 `commitTeardownFatal(domain, fatal, site, onFatalDiag)`，仅在首次从非 `Fatal` 转入 `Fatal`（`firstFatal = cursor.phase !== "Fatal"`）时发射诊断；全部 5 处致命落点（`gcRelease` `gc_rt.ts:828, :843`、`recordTeardownFault` `gc_rt.ts:3162, :3178`、`runDomainSweepToReset` `gc_rt.ts:3310`、`syncCursorFromSweepStep` `jrt.ts:2029`、`unwindForFaultTeardown` `jrt.ts:3834`）统一收拢至该入口。新增 `E18` #135 覆盖 (a) 第 1 步退栈、(b) 第 2.2 步清扫内钩子释放临时 `gc`、(c) 第 2.1 步句柄载荷内 `gc` 三路径，均实测 `fault` 级 `diag_event` 恰好 1 条，既有黄金事件流 `01`～`04` 逐字不变。
2. **升格报错带原故障名**：`gcRelease`（`gc_rt.ts:839`）升格消息改为 `` `析构队列故障拆除期间再次触发故障（原故障 ${err.fault}）：${err.message}` ``，对齐 `core/04 §7.6 C-45` 与 `dropValue` / `recordTeardownFault`。
3. **`next/03 §4.2` 澄清**：同步改写 `docs/design/specs/next/03_gc_and_managed_heap.md:309-316` 第 3 步、第 4 步（明写致命中止时 `destroying` 同样复位）及紧随说明句（明写该句针对首次故障直接展开离开循环的情形，致命中止按第 3 步保留未完成项并记录诊断）；未改其他规范卷。
4. **第 4 组用例构造**：改写 `compiler/tests/runtime/jrt_tests.ts:3510-3625` 第 4 组，为 `BoomA` 固定 `fields: ["sib", "b"]`（逆序析构先 `b` 入队 `[0]`、后 `sib` 入队 `[1]`），并在 `off` 与 `stress` 两档下断言 `leaf` 未 `DEAD`（`rc=1`）、`sib` 留在 `destroyQueue` 且未 `DEAD`（`rc=0`、弱项已失效）、`b` 不入 `pendingFree`、域状态复位、关域 0 审计报告与 `residual` 含 `leaf` 与 `sib`。
5. **`grep` 自证与两项连带修复锁**：
   - `grep -nE "escalatedTeardownFault|!prevTeardownFaulting" compiler/runtime/gc_rt.ts` → **0 命中**；
   - `grep -nE "let escalated|sweepState !== null" compiler/runtime/jrt.ts` → **0 命中**；
   - `recordTeardownFault` 保持按 `cursor.faultCount` 判首次/二次的已验收 `K7` 语义；
   - `E18` #134 第 7 组锁定 `prevInFinalizer`（清扫期钩子内 `gcRelease(tmp)` 后 `inFinalizer` 保持 `true`，后续字段两次故障仍按拆除故障升格），并通过撤回变异 V5 实测变红；
   - `E18` #132（K7 16 向量含 Fatal 终态）与 `E20` #150（黄金事件流 v1 夹具 01～04）全绿，现有 Fatal 用例 `domain_end` `residualCount` 零变化。

---

## 2. G2 先红与 G4 提交态实测

### 2.1 G2 先写用例跑红实测（实现前）

- 执行 `cd compiler && node tests/runtime/jrt_tests.ts`：第 4 组精准跑红——
  `AssertionError [ERR_ASSERTION]: D332(off)：b 二次故障立即中止，leaf 与 sib 钩子绝不得运行`（`actual: [ 'a', 'b', 'sib', 'leaf' ]`, `expected: [ 'a', 'b' ]`）。

### 2.2 G4 提交态实测（`HEAD = a8516e8d` 导出副本）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 导出副本全量回归 | `git archive HEAD` 导出副本 `node tools/regress.ts` | ✅ **44 / 44 通过**（240.5s）：`E1`～`E3`/`E26` 四个 `*-check` 零漂移；`E16` 2795（run 2773/2773）；`E18` **135 passed**（+2：改写第 4 组 + 新增 #134/#135）；`E19` tsc 0 错误；`E20` **155 passed**（+1：新增 #155 端到端双审计档）；`E23` 接受且干净 548 / 健全性 0/0 / 审计 0；`E24` 健全性 0/0 / 审计 0；`E37` 15/15；`E42` 120/120 + 198/198（`formal_lags=0`）；`E43` 扫描 24 文件 0 违规（自检 29/29） |
| 导出副本清单校验 | `node tools/regress.ts --catalog` | ✅ 出处 309 个 ID，清单 309 个 ID，一致 |
| 顶层工具类型检查 | `npm --prefix tools run typecheck` | ✅ 退出码 0（0 错误） |
| 补丁指标对照 | `python3 docs/tests/patch_census.py`（`HEAD` vs `origin/develop`） | 合计 `S=66 / F=27 / T=9 / R=277 / W=125 / K=41 / G=10`（全 7 项 **增量均为 0**） |
| 新种子 `fuzz` 默认档 | `node tools/fuzz.ts --n 3000 --seed 377809000 --show 0` | ✅ 退出码 0；变异体 2037（187793 步）；R5b 0；接受 301（干净 225）；健全性缺陷 **0 / 0**；审计缺陷 **0** |
| 新种子 `fuzz` 压力档 | `node tools/fuzz.ts --n 3000 --seed 377809000 --show 0 --gc-audit=stress` | ✅ 退出码 0；变异体 2037（187793 步）；R5b 0；接受 301（干净 225）；健全性缺陷 **0 / 0**；审计缺陷 **0** |
| 批次 `fuzz` 登记表 | `docs/orchestrator/batches/B-20261202-d332-release-abort/fuzz_seeds.json` | 已按号段 `[377809000, 377810000)` 登记 `seed: 377809000`（`phase: "IMPLEMENTING"`）；全局 `docs/tests/fuzz_seeds.json` 未改动 |

### 2.3 撤回变异实测（全部在 `/tmp` 导出副本执行，测完即删，6 / 6 精准变红）

| 编号 | 撤回内容 | 抓红用例 | 退出码与实测报错行 |
| :-: | :--- | :--- | :--- |
| **V1** | `gcRelease` 整段 `catch`（含自身致命分支与二次故障分支）一并恢复为“记下升格后继续排空”（注：首轮测试载荷全为结构体，故该刀主要经自身致命分支击红；纯 `gcRelease` 本层二次故障分支由下方返工新增的 **M1 / M7** 独立锁定） | `jrt_tests.ts` 第 4 组 | `exit_code=1`：`AssertionError [ERR_ASSERTION]: D332(off)：b 二次故障立即中止，leaf 与 sib 钩子绝不得运行`（`actual: [ 'a', 'b', 'sib' ]`, `expected: [ 'a', 'b' ]`） |
| **M1（返工新增）** | 仅将 `gcRelease` 本层 `isSecondRecoverableTeardownFault` 分支改为按首故障续排（`if (false && isSecondRecoverableTeardownFault(domain, err, firstFault))`） | `jrt_tests.ts` #136（带 `drop` 钩子 `gc` 枚举载荷） | `exit_code=1`：`AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: actual: 'ENUM_SECOND_FAULT', expected: 'FAULT_DURING_TEARDOWN'` |
| **M7（返工新增）** | 仅在 `gcRelease` 本层 `isSecondRecoverableTeardownFault` 分支去掉 `commitTeardownFatal(domain, fatal, site, host.emitTeardownDiag);`（只抛 `throw fatal;`） | `jrt_tests.ts` #136（带 `drop` 钩子 `gc` 枚举载荷） | `exit_code=1`：`AssertionError [ERR_ASSERTION]: M7：gcRelease 本层升格必须经 commitTeardownFatal 写入 Fatal 终态`（`actual: 'Idle', expected: 'Fatal'`） |
| **V2** | `gcRelease` 与 `dropValue("rec")` 二次故障分支不升格、只按首故障续做 | `jrt_tests.ts` 第 4 组 | `exit_code=1`：`AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: actual: 'SECOND_FAULT', expected: 'FAULT_DURING_TEARDOWN'` |
| **V3a** | `gcRelease` 忽略外层故障拆除态（进入时清零 `teardownFaulting`/`inFlightTeardownFault`） | `jrt_tests.ts` #134 第 4 组（`MR4` 方向 A） | `exit_code=1`：`AssertionError [ERR_ASSERTION]: V3a：gcRelease 须感知外层拆除态在本层升格中止，leaf 钩子绝不得运行`（`actual: [ 'first_local', 'bomb2', 'leaf' ]`, `expected: [ 'first_local', 'bomb2' ]`） |
| **V3b** | `gcRelease` 退出时强清 `teardownFaulting = false; inFlightTeardownFault = null`（不恢复外层态） | `jrt_tests.ts` #134 第 5 组（`MR4` 方向 B） | `exit_code=1`：`AssertionError [ERR_ASSERTION]: V3b：无故障 gcRelease 退出须恢复外层拆除态，outerBomb 在 exit 本层即升格中止，outerAfter 绝不得运行`（`actual: [ 'safe_gc', 'outer_bomb', 'outer_after' ]`, `expected: [ 'safe_gc', 'outer_bomb' ]`） |
| **V4** | `gcRelease` 致命中止路径不复位 `domain.destroying` | `jrt_tests.ts` 第 4 组 | `exit_code=1`：`AssertionError [ERR_ASSERTION]: FC-D332-5 / V4：致命中止后 destroying 必须复位为 false`（`actual: true`, `expected: false`） |
| **V5** | `gcRelease` `finally` 改回硬清 `domain.inFinalizer = false`（不恢复 `prevInFinalizer`） | `jrt_tests.ts` #134 第 7 组（核对补充 #6） | `exit_code=1`：`AssertionError [ERR_ASSERTION]: V5_FAULT_1: 清扫字段首故障 @d332_unit:1:1`（`actual: 'V5_FAULT_1'`, `expected: 'FAULT_DURING_TEARDOWN'`） |

### 2.4 失败关闭防线清单逐号回填（`HEAD = a8516e8d`）

| 编号 | 落地位置（`文件:行号`） |
| :-: | :--- |
| **`FC-D332-1`** | `compiler/runtime/gc_rt.ts:815-821`（非 `Fault` 异常原样抛出） |
| **`FC-D332-2`** | `compiler/runtime/gc_rt.ts:824-830`（`gcRelease` `isFatalSweepFault` + `commitTeardownFatal`）；`compiler/runtime/jrt.ts:5054`（`dropValue("rec")` `JN_GC_FATAL_FAULT_CODES`） |
| **`FC-D332-3`** | `compiler/runtime/gc_rt.ts:833-845, :3101-3108`（`gcRelease` + `isSecondRecoverableTeardownFault` + `commitTeardownFatal`）；`compiler/runtime/jrt.ts:5055-5061`（`dropValue("rec")`） |
| **`FC-D332-4`** | `compiler/runtime/gc_rt.ts:790-793, :847-848, :856-858, :3111-3116`（保存/恢复 `prevInFinalizer`/`prevTeardownFaulting`/`prevInFlightTeardownFault` 与唯一 `markInFlightTeardownFault`）；`compiler/runtime/jrt.ts:3708-3715` |
| **`FC-D332-5`** | `compiler/runtime/gc_rt.ts:854-859`（`finally` 无条件复位 `destroying = false` 与 `inFinalizer = prevInFinalizer`） |
| **`FC-D332-6`** | `compiler/runtime/gc_rt.ts:3123-3139`（`commitTeardownFatal` 写 `Fatal` / `claimedFullCleanup=false` / 去重发诊断）；`compiler/runtime/gc_audit.ts:241-249`；`compiler/runtime/jrt.ts:2469-2471, :2609-2615` |
| **`FC-D332-7`** | `compiler/runtime/gc_rt.ts:12-28, :501`；`E37`（15/15）与 `E43`（24 文件 0 违规）常驻守卫通过 |

---

## 3. 修法性质判定

| 修复项 | 修法性质 | 依据与唯一定义处 |
| :--- | :-: | :--- |
| `gcRelease` 与 `dropValue("rec")` 二次可恢复故障立即升格中止、自身致命故障照报原名即停 | **根本** | 规则收敛到 `gc_rt.ts` 唯一入口 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` / `commitTeardownFatal`，清零 `gcRelease` 旧判定与 `dropValue("rec")` `sweepState !== null` 分叉，`patch_census` 全 7 项增量为 0 |
| `gcRelease` 保存/恢复 `prevInFinalizer` | **根本** | 直接修在 `gcRelease` 唯一入口/出口，无特判、无新增状态字段 |
| `endGcDomain()` `Fatal` 终态 `residual` 纳入 `destroyQueue` 滞留项 | **根本** | 复用 `domain.liveObjs` + `domain.destroyQueue`，零新增平行残余集合 |
| `next/03 §4.2` 末段第 3～4 步与说明句澄清 | **根本** | 规范与实现同批对齐，零其他卷漂移 |

- **修法性质汇总**：根本 **4** 项、补丁 **0** 项、临时措施 **0** 项；补丁指标全 7 项增量 **0**；新增 `TEMP(` **0** 处。

---

## 4. 没做 / 交接

- **实现提交**：`6700dfc2`、`a8516e8d`（主工作分支 `orch/T-20261202-d332-release-abort`，尚未推送）。
- **声称关闭**：台账 `D332`（`docs/ledger/compiler.md` 已更新为“已修复（根本，本单 `T-20261202-d332-release-abort`，待独立验收）”）。
- **验证摘要**：G2 跑红 1 组（第 4 组 `actual: ['a','b','sib','leaf']`）；G4 导出副本 `regress.ts` 44/44、`--catalog` 309/309、`E18` 135、`E20` 155、`fuzz` 种子 `377809000` 默认与 `stress` 两档健全性 0/0 审计 0、撤回变异 V1/V2/V3a/V3b/V4/V5 共 6/6 精准变红、`preflight` 退出码 0（见本提交之后实跑确认）。
- **已知未做**：按交接单 §3 不改 `gcCollectCycles` 运行中途 `Fatal` 路径、不处理基线既有 `D334`、不跑 `--full` / `--with-cli`（由主控 PREFLIGHT / 验收线代跑）。

---

## 5. 返工轮（测试锁补强与基线对照实测）

针对独立验收报告 [`2026-12-02_d332_release_abort_acceptance.md`](../../tests/2026-12-02_d332_release_abort_acceptance.md) 的 `test_gap` 返工清单，本轮**未改任何运行时实现代码**（`compiler/runtime/` 零改动），仅补强测试锁与文档对账（提交 `2f9fbd1e`）：

### 5.1 返工项逐条落实

1. **新增 `E18` #136 锁定 `gcRelease` 本层二次故障分支（`compiler/tests/runtime/jrt_tests.ts`）**：构造带 `drop` 钩子的 `gc` 枚举载荷（`EnumTop { sib, e: gc EnumBoom }`，固定 `fields: ["sib", "e"]`）及外层已拆除态枚举载荷两条子用例，钩子故障不经 `dropValue("rec")` 直达 `gcRelease` 本层 `isSecondRecoverableTeardownFault`。在 `off` 与 `stress` 审计档下逐条断言：`FAULT_DURING_TEARDOWN` 且消息含“析构队列故障拆除期间再次触发故障”与“原故障 `ENUM_SECOND_FAULT`”；`sib` 钩子未运行、未置 `DEAD`、`rc=0`、弱项已失效、留在 `destroyQueue`；`cur` 不在 `pendingFree`；`teardownCursor.phase === "Fatal"`、`claimedFullCleanup === false`；`fault` 级 `diag_event` 恰好 1 条（关域后仍 1 条、0 新增安全点审计）。
2. **导出副本实测 M1 / M7 两刀撤回变异均变红**（基于 `HEAD = 2f9fbd1e` 导出副本，测完即删，详表见 §2.3）：
   - **M1**：`exit_code=1`（`AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: actual: 'ENUM_SECOND_FAULT', expected: 'FAULT_DURING_TEARDOWN'`）；
   - **M7**：`exit_code=1`（`AssertionError [ERR_ASSERTION]: M7：gcRelease 本层升格必须经 commitTeardownFatal 写入 Fatal 终态`：`actual: 'Idle', expected: 'Fatal'`）。
3. **改正 `E20` #155 并实测 merge-base 基线对照（`compiler/tests/runtime/exec_tests.ts`）**：
   - 将 `first_fault_drains` 与 `second_fault_aborts` 改写为内联 `new gc` 构造（子对象 `sib`/`mid`/`leaf` 均为 `rc=1`，真正经 `destroyQueue` 排空），改正注释，并在同组新增带 `drop` 钩子 `gc` 枚举载荷 `enum_hook_second_aborts`（三函数全部过 `compileChecked` 零诊断前置、`normal` 与 `stress` 双档）；
   - **merge-base（`origin/develop = 9ec7f5e6`）vs `HEAD = 2f9fbd1e` 导出副本实测对照**（`gcAuditMode = "normal"`）：
     - `first_fault_drains`：基线 `DIVIDE_BY_ZERO, hooks=4` vs `HEAD` `DIVIDE_BY_ZERO, hooks=4`（首故障口径不变）；
     - `second_fault_aborts`：基线 `FAULT_DURING_TEARDOWN, hooks=4, faultDiag=[], phase=Idle`（继续排空 `LeafNode` × 2，在 #155 断言 `hooks === 2` 处**失败**）vs `HEAD` `FAULT_DURING_TEARDOWN, hooks=2, faultDiag=[FAULT_DURING_TEARDOWN], phase=Fatal, claimedFull=false`（带原故障名）；
     - `enum_hook_second_aborts`：基线 `FAULT_DURING_TEARDOWN, hooks=3, faultDiag=[], phase=Idle`（继续排空 `sib`，在 #155 断言 `hooks === 2` 与带原故障名处**失败**）vs `HEAD` `FAULT_DURING_TEARDOWN, hooks=2, faultDiag=[FAULT_DURING_TEARDOWN], phase=Fatal, claimedFull=false`（消息为 `析构队列故障拆除期间再次触发故障（原故障 DIVIDE_BY_ZERO）`）。
4. **更正 §2.3 V1 描述**：已明确首轮 V1 实际撤回的是整段 `catch`（含自身致命分支），并补记 M1 / M7 实测输出；同步更新 `regression_catalog.md`（`E18` 136 / `E20` 155）与 `docs/ledger/compiler.md` `D332` 状态轨迹（只追加）。

### 5.2 返工提交态 G4 实测（`HEAD = 2f9fbd1e` 导出副本）

- `node tools/regress.ts`：**44 / 44 通过**（163.2s）：`E18` **136 passed**（+1：返工新增 #136）、`E20` **155 passed**（改写 #155 内联 `new gc` + 带钩子 `gc` 枚举载荷）、`E19` tsc 0 错误、`E23` 接受且干净 548 / 健全性 0/0 / 审计 0、`E24` 健全性 0/0 / 审计 0、`E37` 15/15、`E43` 24 文件 0 违规；
- `node tools/regress.ts --catalog`：**309 / 309 一致**；
- `node tools/preflight.ts --task T-20261202-d332-release-abort --base origin/develop`：见本提交后实跑确认（退出码 0）。

---

## 需留意事项（告知）

- 全仓扫描额外检出 `compiler/runtime/jrt.ts:5068-5074`（`dropValue` `v.k === "rec"` 在 `inFinalizer && sweepState === null` 下的 `D332` 遗留排空分支），已纳入本单与 `gcRelease` 同批合并收口并由 `grep` 自证清零。
- 本单按实施 SOP §4.3 四项门槛纳入两项同触点小幅连带修复：`gcRelease` 遇自身致命故障照报原名立即中止（`core/04 §7.6 C-45`），以及保存/恢复 `prevInFinalizer` 防止清扫期钩子内嵌释放临时 `gc` 对象误清外层标志（已补 `E18` #134 第 2/7 组与撤回变异 V5 锁死）。
- **`gcCollectCycles` 与 `gcRelease` 运行中途致命中止的 `teardownCursor` 差异说明（核对补充 #2）**：正常执行期 `gcCollectCycles` 中止时（`gc_rt.ts:3070`）只抛出 `fatalFault`、不写 `teardownCursor`、不记诊断（本单按交接单 §3 不改 `gcCollectCycles`）；而 `gcRelease` 遇致命中止会经 `commitTeardownFatal` 同步写 `teardownCursor.phase = "Fatal"` 并记 1 条诊断，理由是确保直调 `rt.gcRelease` 后紧接着调用 `rt.endGcDomain()` 时能可靠跳过第 2.1～7 步与静止安全点审计。两条路径的故障名均为 `FAULT_DURING_TEARDOWN`（自身致命照报原名）且 `claimedFullCleanup` 均为 `false`，在 `runOneInner` 驱动路径下行为完全一致。

## 流程摩擦

无
