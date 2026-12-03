# T-20261203-jrt-fault-teardown-fixes：根治 `D352`～`D358`（`jrt` 故障拆除与 GC 审计 7 条 🔴 Major）并退役 `T19`

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步设计卡完成，待核对线放行）
- **来源：** [交接单](../../handoff/T-20261203-jrt-fault-teardown-fixes.md) · [批次计划](../../orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md) · [台账 `D352`～`D358` 与 `T19`](../../ledger/compiler.md#d352)
- **分支和起点：** `orch/T-20261203-jrt-fault-teardown-fixes`，基准 `HEAD` = `6b248469`（自 `origin/develop` 拉出）

---

## 0. 第 0 步：触点扫描与结构设计卡

### 0.1 基准 `HEAD` 与 7 条缺陷 + `T19` 全开基线实测复现

以下全部实测均在基准 `HEAD`（`6b248469`）的干净 `git archive` 导出副本上执行（未改动工作区任何源码）：

#### (a) `D352`～`D358` 确定性最小复现实测（`checkFaultLeaks: true, gcAudit: "stress"`）

| 台账 | 静态检查 (`jenny check`) | 基线 `6b248469` 导出副本实测现象 | 精确代码定位 |
| :--- | :--- | :--- | :--- |
| **D352** | `accepted []` | `violation`: `[GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1（真实持有槽 scope[2].anchor）未被影子帧或复合根登记` | `gen.ts:2099,2467,2679,1143,2568`（函数体/出口 JS `finally` 先于 `rt.scopes` 弹出影子帧）；`jrt.ts:5221,5255`（钩子抛故障时未先展开钩子自身 `rt.scopes`） |
| **D353** | `accepted []` | 抛出内部断言：`GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#2 rc=1 != TrueTotalInDeg=0 [漏记(TrueTotalInDeg < rc)]` | `jrt.ts:5400`（`dropValue` 仅 `inFinalizer` 才续拆剩余字段）、`jrt.ts:5160-5186`（`dropDetachedCells` 无首故障续拆）、`gen.ts:2565-2570`（`emitReturnCode` `finally` 未析构未交出返值 `v` 即弹 `returnTransit`） |
| **D354** | `accepted []` | `leak`: `故障拆除后泄漏：[LEAK] stackbuf stack[] 结束时仍存活` | `jrt.ts:4122-4172`（`unwindForFaultTeardown` 与 `discardScopesAndTempsTo` 未调用 `stackRestore` 回收 `stackAllocs`） |
| **D355** | `accepted []` | `leak`: `故障拆除后泄漏：[LEAK] buf Vec<Boom> 结束时仍存活`（`SlotBuf` 同理见下方 fuzz 样本 #4） | `jrt.ts:5295-5296`（`vec` `dropDetachedCells` 后 `release(buf.res)` 未在可恢复故障时执行）、`jrt.ts:5304-5317`（`slotbuf` 循环中断且跳过 `release(v.res)`） |
| **D356** | `accepted []` | `leak`: `故障拆除后泄漏：[LEAK] box i64 结束时仍存活`（`hobj`/`inst` 同理见下方 fuzz 样本 #2/#3） | `jrt.ts:5400`（`inFinalizer === false` 时 `rec`/`enum`/`hfn` 首故障直接中止跳第 2 阶段）、`jrt.ts:5283`（`box` 跳 `release(v.res)`）、`jrt.ts:3910`（`finishHandleDestroy` 跳 `commitHandleEntry`） |
| **D357** | `accepted []` | `illtyped`: `jrt：gc fn 上没有内建方法 take` | `jrt.ts:7711-7713`（`call`）、`jrt.ts:7813-7815`（`callForType`）、`jrt.ts:3521-3523`（`gcEnterMethodGuard`）：三处 `v0.obj.isFn` 均在 `.take()` 之前直接抛 `TypeConfusion` |
| **D358** | `rejected [E0202]`（加 `@safe` 为 `accepted []`） | `leak`: `故障拆除后泄漏：[LEAK] buf Vec<T> 结束时仍存活` | `jrt.ts:4268`（`assign`）、`jrt.ts:4320-4330`（`lwrite`）、`jrt.ts:4476`（`swapWriteLoc`）、`jrt.ts:7108`（`indexSet`）及 `gen.ts:3069`（`holdRhs` 未保护非 `PlaceCall` 路径右值） |

#### (b) 基线 `fuzz.ts --gc-fault --n 300 --seed 42 --show 10` 导出副本复现实测

在 `6b248469` 导出副本上使用历史已登记种子 `42` 实测，命中 5 类样本（退出码 1，R5b 0），印证上述全部根因且额外捕获 **`p03_ret_ensures.jn` 钩子帧未展开**与 **`h01_slotbuf_hook.jn` / `h02_phases.jn` / `h03_nested_variants.jn`**：
1. **审计缺陷 #1**（`p03_ret_ensures.jn`，`rc_only`）：`Hook.drop` 内先 `val a: gc Leaf = new gc Leaf ...` 再 `Vec.with_capacity(-1)` 抛 `BAD_LENGTH`；`Hook.drop` 的 JS `finally` 提前弹出其影子帧，而 `while` 块 `exit()` 未先展开 `Hook.drop` 留下的 `scope[6]` 即继续析构同层下一局部 `h2`，`h2.drop` 分配触发 `[GC_AUDIT_MISSED_ROOT] scope[6].a`（`D352` 完整根因的重要一半：用户 `drop` 钩子首故障须按 `core/04 §7.6` 17/D-3 先展开钩子帧再继续外层/第 2 阶段）；
2. **内存缺陷 #1**（`v6_vec_scope_exit.jn`）：`[LEAK] buf Vec<Wrap>`（`D355`）；
3. **内存缺陷 #2**（`h03_nested_variants.jn`）：`[LEAK] inst Outer; [LEAK] hobj HHold`（`D356`）；
4. **内存缺陷 #3**（`h02_phases.jn`，`rc_only`）：`[LEAK] hobj HOk`（`D356`）；
5. **内存缺陷 #4**（`h01_slotbuf_hook.jn`）：`[LEAK] buf SlotBuf<?>; [LEAK] inst HookRes`（`D355` + `D356`）。

#### (c) 全局放开 `checkFaultLeaks`（模拟退役 `T19`）基线回归扫描实测

在 `6b248469` 导出副本上将 `compiler/src/backend/js/run.ts:342` 的 `ld.checkFaultLeaks === true && ` 临时去掉，运行 `node tools/regress.ts --only E16,E18,E20,E23,E24,E27` 实测结果：

| 门禁 | 实测结果 | 失败项明细（全部属于本单范围内的 `D354` / `D358`，**0 条既有合法用例误报**） |
| :--- | :---: | :--- |
| `E16` 规范语料 | ❌ 2977/2978 | 仅 1 条：`E0106-P9.jn`（`from_new_stack(0)` 分配 0 长 `stackbuf` 后下标越界，`D354`） |
| `E18` 参考执行运行时 | ✅ 140 passed | 无失败 |
| `E20` 参考执行 | ❌ | 仅 1 条：`exec_tests.ts:1621` `NV-2 整体覆写`（`[LEAK] buf Vec<T>`，`D358`） |
| `E23` 参考执行·差分 | ✅ 0 缺陷 / 0 审计 | 接受且干净 629 / 未验证 245，无失败 |
| `E24` 差分模糊 | ✅ 0 缺陷 / 0 审计 | 接受 74（干净 58），无失败 |
| `E27` 视图逃逸矩阵 | ❌ | 仅 1 格：`new_stack/subslice/local_use`（期望 `f:fault`，实得 `f:leak`，`D354`） |

结论：**退役 `T19` 后，`E16`/`E18`/`E20`/`E23`/`E24`/`E27` 无任何范围外既有合法用例误报故障后置泄漏。**

---

### 0.2 编译器全流水线触点扫描与平行状态表核查

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 四阶段逐段核查：

| 流水线阶段 | 模块 / 文件 | 是否改动 | 平行状态表 / E37 / E43 核查 |
| :--- | :--- | :---: | :--- |
| 1. 前端解析与门禁 | `fence_extractor` / `lexer` / `rd_parser` / `feature_gate` / `syntax_checker` | 否 | 不触碰 |
| 2. Core IR 与名字解析 | `core/ast` / `core/lower` / `resolve/*` | 否 | 不触碰；不增改 AST 节点字段，无需查 AST 浅拷贝点 |
| 3. 语义、类型、所有权与证明 | `verify/type_wellformed` / `verify/decl_check/*` / `verify/borrow_cfg/*` / `verify/ownership_checker` / `verify/bounds_prover` / `verify/effect_inferencer` / `state_reset.ts` | 否 | 不触碰；零新增模块级可变状态（`E37` 守卫不变） |
| 4a. 共用降级层 | `backend/lower/gc_guards.ts` | 否 | 已核实 `:537` 与 `:1106`：`gc? fn` 经解析为 `TypeNullable(TypeRef(gc, TypeFn))`，`c.cb.take()` 已命中 Case A `T?.take()` 并正确发射 `KA + KB_Reserve -> KB_Write` 守卫点位；无需改动（`E43` 零变化） |
| 4b. JS 代码生成 | `compiler/src/backend/js/gen.ts` | **是** | 仅改帧入口/出口（`emitFn`、 `closure`、`emitAssert`、`emitFnExitUnwind`、`emitReturnCode`）与 `holdRhs`，不新增平行表 |
| 4c. 参考执行与驱动 | `compiler/runtime/jrt.ts`、`compiler/src/backend/js/run.ts` | **是** | `shadowFrame` / `stackMark` / `retCompRoot` 直接挂在既有唯一 `Runtime.scopes` 栈项（`jrt.ts:1043`）上，**不新增平行状态表**；复用于 `gc_rt.ts` 既有的 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` / `commitTeardownFatal` 唯一入口（`gc_rt.ts` 预计零改动） |
| 4d. 工具与测试/文档 | `compiler/tools/fuzz.ts`、`compiler/tests/runtime/{jrt_tests,exec_tests,fuzz_ops_tests}.ts`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/compiler.md`、`docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json` | **是** | 删除 `T19` 门控并补齐回归锁与批次新种子记录 |

#### 逐文件清理清单检索口径（供验收线同口径复核）

- **检索目录**：`compiler/`
- **检索正则**：`TEMP\(T19\)|checkFaultLeaks`（命令：`cd compiler && git grep -n -E 'TEMP\(T19\)|checkFaultLeaks' src/ runtime/ tools/ tests/`）
- **基线 `6b248469` 实测命中（共 3 文件 21 行）**：
  1. `compiler/src/backend/js/run.ts`（6 处：`:230, :231, :238, :263, :341, :342`）→ 全部删除，`runOneInner` 无条件执行 `rep.terminalPhase === "Done"` 故障后置泄漏守卫；
  2. `compiler/tools/fuzz.ts`（3 处：`:1907, :1960, :2282`）→ 全部删除 `checkFaultLeaks` 配置项与透传；
  3. `compiler/tests/runtime/fuzz_ops_tests.ts`（12 处：`:170, :189, :195, :218, :224, :228, :237, :246, :273, :279` 传参/标题，及 `:279-289` `FC-4e (T19)` 用例整体）→ 删除 `FC-4e` 与全部 `checkFaultLeaks` 传参，保留 `FC-4a`～`FC-4d` 改测默认无参 `load()` 行为（另 `:7` 文件头注释同步去掉 `T19`）。
- **实施后预期命中**：`git grep -E 'TEMP\(T19\)|checkFaultLeaks' compiler/` 为 **0 命中**。

---

### 0.3 四簇单一入口根本设计方案

#### 改什么（修复表）

| 簇 / 台账 | 根因类 | 唯一定义处（单一入口） | 根本方案 | 修法性质 |
| :--- | :--- | :--- | :--- | :--- |
| **簇 A：`D352`** | 影子帧生命周期与 `rt.scopes` 退栈脱节；用户 `drop` 钩子抛故障未先展开钩子帧 | `jrt.ts` `scopes` 栈项（`:1043`）+ `exit()`（`:4029`）+ `discardScopesAndTempsTo()`（`:4155`）+ `invokeUserDropHook()` | ① `Scope` 栈项增挂可选 `shadowFrame?: JnGcShadowFrame`、`stackMark?: number`、`retCompRoot?: JnGcCompositeRoot \| null`；`gen.ts` 3 处帧入口（`emitFn` `:2046`、`closure` `:2422`、`emitAssert` `:2618`）调 `rt.enter(true)` 与 `rt.gcShadowPush(..., true)` 绑定到根作用域，**删去全部外层及出口 JS `try/finally { gcShadowPop }` 包装**。② `exit()` 成为影子帧正常/故障退栈唯一弹栈点：全部 `top.cells` 析构摘根后、`stackRestore` 后、且仅当 `scopes[top] === top` 时弹出 `top.shadowFrame`（若内层因致命/非可恢复异常中止导致 `scopes[top] !== top`，不越序弹栈，交由 `discardScopesAndTempsTo` 严格 LIFO 清理）。③ 抽出 `invokeUserDropHook(hookFn, site)` 统一包 `rec`（`:5221`）与 `enum`（`:5255`）用户 `drop` 钩子：调用前记 `(hookScopeDepth, hookTempMark)`；若钩子抛二次可恢复故障则直接升格 `FAULT_DURING_TEARDOWN` 即停，若抛首次可恢复故障则按 `core/04 §7.6` 17/D-3 **先展开钩子帧回 `(hookScopeDepth, hookTempMark)`**（自动弹钩子影子帧，期间遇二次故障即升格中止），再把首次故障交给外层继续第 2 阶段。 | **根本**（消除 `gen.ts` 与 `rt.scopes` 两套平行帧退栈时序，收敛至 `Scope` 单一真值源） |
| **簇 B：`D353` + `D355` + `D356`** | `dropValue`/`dropDetachedCells`/容器与句柄析构及 `emitReturnCode` 缺少统一的首次可恢复故障续拆与外层资源释放协议 | `jrt.ts` `runTeardownSteps()`、`dropDetachedCells()`（`:5141`）、`runThenReleaseOnRecoverable()`、`abortReturnOnFault()` | ① 在 `dropValue`（`:5388`）抽出唯一多步骤执行器 `runTeardownSteps(steps, site, label)`，覆盖**全部多步骤值种（`rec`、`enum`、`hfn`）且不限 `inFinalizer`**；复用 `gc_rt.ts` 唯一入口 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault`：首故障登记在途故障并**保持 `inFlightOwners` 存活**继续完成第 2 阶段剩余字段/载荷/捕获单元析构，二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 中止，致命/非 `Fault` 原样即停。② `dropDetachedCells`（`:5141`）接入同一首故障续拆/二次升格循环，未析构单元持续保有 `mirrorRoots` 与 `inFlightOwners` 登记直至各自 `finally` 摘链。③ `buildValueTeardownSteps` 的 `slotbuf` 分支（`:5300`）先调 `resolveVecElemDesc(v)` 再摘槽并统一委托 `dropDetachedCells(elems, site, true, ...)`（保持原逆序与 `JRT-INV-1` 互斥完备）。④ 抽出唯一辅助 `runThenReleaseOnRecoverable(body, releaseFn)` 统一承接 `box`（`:5283` `release("box")`）、`vec`（`:5296` `release("buf")`）、`slotbuf`（`:5317` `release("buf")`）与 `finishHandleDestroy`（`:3910` `commitHandleEntry`）：正常或非致命可恢复故障完成内部清理后执行外层释放，致命/非 `Fault` 不继续提交/释放。⑤ `emitReturnCode`（`gen.ts:2518`）在 `code !== null` 时对 `ensures` + `unwindTo` 包唯一 `catch ($re) { rt.abortReturnOnFault(...); }`（同时 `retCompNode` 挂至 `S_F.retCompRoot`，正常退出保持 `stackRestore → gcCompUnlink → gcShadowPop` 100% 原黄金事件序；可恢复故障时在 `S_F.exit()` 保留 `retCompNode`，由 `abortReturnOnFault` 先登记在途故障、直返 `gc` 先清 `__ret_slot` 防悬根、调用 `dropValue(v, st, hasTransit)` 析构未交出返值、最后摘链并弹 `returnTransit`；`emitFnExitUnwind` 携带 `?`/`raise`/`requires else` 错误值时同理防漏）。 | **根本**（全值种/全容器/全返值收敛至唯一故障续拆协议与 `D332` 单一二次故障判据） |
| **簇 C：`D354` + `D358`** | 故障退栈漏回收 `stackbuf`；写前检查失败泄漏已求值拥有右值 | `jrt.ts` `exit()` / `unwindForFaultTeardown()` / `discardScopesAndTempsTo()`；`jrt.ts` `discardValuesOnRecoverableFault()` + `gen.ts` `holdRhs()` | ① `D354`：`enter(true)` 记 `top.stackMark = this.stackAllocs.length`，`exit()` 在 `top.cells` 全部析构与围栏检查后幂等调用 `stackRestore(top.stackMark, site)`；`runOneInner`（`run.ts:280`）同时记录 `stackMark0 = rt.stackMark()` 传给 `unwindForFaultTeardown` 与 `discardScopesAndTempsTo` 做顶层兜底（含全部 `new stack` 单元置 `dead=true; gen++` 与资源释放）。② `D358`：在 `jrt.ts` 抽出唯一辅助 `discardValuesOnRecoverableFault(vals, err, site)`（仅对非致命可恢复故障且 `!isLoc(v)` 的已接管拥有值在在途拆除态下 `dropValue`，期间二次故障升格 `FAULT_DURING_TEARDOWN`；正常状态返回后恢复 `!prevFaulting` 兼容单测复用 `rt`），接入全部写前检查点：`assign`（`:4266`，失败先复位 `syncDirectShadowBindings`）、`lwrite`（`:4319`）、`swapWriteLoc`（`:4469`，`memReplace` 传 `dropRhsOnFault=true`，`memSwap` 预检双端 `writeGate` 且 `dropRhsOnFault=false` 绝不误释活槽）、`indexSet`（`:7089`）、`push`（`:5573`）、`slotPut`（`:7909`）、`slotSet`（`:7927`）以及 `call`/`callForType` 的 `mut self` `writeGate` 失败出口；同步将 `gen.ts` `holdRhs`（`:3069`）从仅 `PlaceCall` 放宽为 `t.path.length > 0` 全部停放非位置右值到 `rt.temps`，堵住左值下标求值/越界故障路径。 | **根本**（作用域资源统一归口 `exit()`+水位兜底，写前右值/实参清理统一归口单一辅助） |
| **簇 D：`D357`** | `gc fn` 内建方法分派拦截 `Nullable.take()` | `jrt.ts` `dispatchGcRefBuiltin()`（合并 `call` `:7703` 与 `callForType` `:7805`）+ `gcEnterMethodGuard()`（`:3517`） | 合并 `call` 与 `callForType` 的 `isGcRef` 重复内建分派为单一辅助 `dispatchGcRefBuiltin`；在 `v0.obj.isFn` 分支内对 `name === "take" && args.length === 0 && isLoc(recv)` 统一转交 `this.memTake(recv, site)`，其余方法名或非位置右值继续报 `TypeConfusion`；在 `gcEnterMethodGuard` 的 `v0.obj.isFn` 分支对 `name === "take"` 返回 `this.gcEnterGuard(gcRef, "Reserve", site)`。配合既有 `gc_guards.ts:1106` Case A，完整落实 `next/03 §8.6` 第 8 条写检查点。 | **根本**（消除 `call`/`callForType` 重复分派，统一 `gc? fn` `.take()` 与 `next/03 §8.6` #8） |
| **`T19` 退役** | `runOneInner` 故障后置泄漏门控退役 | `run.ts` `runOneInner`（`:342`）、`fuzz.ts`、`fuzz_ops_tests.ts` | 全量删除 `Loaded.checkFaultLeaks` 开关、全部 `// TEMP(T19)`、`fuzz.ts` 透传与 `E46` `FC-4e` 用例，故障后置泄漏守卫全量默认强制生效；更新 `regression_catalog.md` `E46` 计数（`20 / 20` → `19 / 19`）。 | **根本**（临时措施正式退役） |

#### 不改什么

- 不改语言规范卷、四大真值源（`next/00`/`08`/`09`/`10`、`library/builtin/*.jni`）及生成物；
- 不改 `ownership_checker.ts`、`decl_check/*`、`borrow_cfg/*`、`gc_guards.ts`、`gc_rt.ts`（复现与分析已确认 `gc_rt.ts` 既有 `isSecondRecoverableTeardownFault` / `markInFlightTeardownFault` / `commitTeardownFatal` / `gcShadowPush` / `gcShadowPop` 均已完备；若实施期发现确需改动 `gc_rt.ts` 将如实记入日志）；
- 不碰 `D359`～`D362`、`D367` 及 `tools/orchestrator/gates.ts`；
- 不改全局 `docs/tests/fuzz_seeds.json`。

---

### 0.4 `T19` 退役核查、`E46` 更新计划与本批次 Fuzz 种子规划

1. **`T19` 退役核查**：见 §0.1 (c) 实测，放开 `checkFaultLeaks` 后全量 `E16`/`E18`/`E20`/`E23`/`E24`/`E27` 仅暴露本单目标 `D354`（`E0106-P9`、`E27` `new_stack/subslice/local_use`）与 `D358`（`E20` `NV-2`），零既有合法用例误报。
2. **`E46` 更新计划**：
   - 删除 `compiler/tests/runtime/fuzz_ops_tests.ts:279-289` 的 `FC-4e (T19)` 用例；
   - 移除 `FC-5e`（`:170, :189, :195`）与 `FC-4a`～`FC-4d`（`:218, :228, :246, :273`）中的 `checkFaultLeaks: true` 传参，改为直接验证默认 `runOne` 强制启用故障后置泄漏守卫；
   - 同步更新 `docs/design/specs/tests/regression_catalog.md` `E46` 行目标与实测计数为 `19 / 19`。
3. **本批次 Fuzz 种子规划（编排模式）**：
   - 核查全局 `docs/tests/fuzz_seeds.json` 确认号段 `[675988000, 675989000)` 零冲突（`git grep '675988' docs/tests/fuzz_seeds.json` 0 命中）；
   - 实施阶段新建 `docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json`（`schema_version: 1`），按序登记 5 个新种子（`phase: "IMPLEMENTING"`）：
     - `675988000`：常规档 `fuzz.ts --n 3000 --seed 675988000 --show 0`
     - `675988001`：GC 压力审计档 `fuzz.ts --gc-audit=stress --n 3000 --seed 675988001 --show 0`
     - `675988002`、`675988003`、`675988004`：3 × 3000 `--gc-fault` 压力复测。

---

### 0.5 必做失败关闭防线清单（Fail-Closed Checklist，按 AST / 运行时消费点清点）

| 编号 | 覆盖消费点全集 | 失败关闭判定 / 不变量 |
| :--- | :--- | :--- |
| **FC-1** | `gen.ts` 全部 3 处帧入口（`emitFn`、`closure`、`emitAssert`）+ 2 处帧出口（`emitFnExitUnwind`、`emitReturnCode`）+ `jrt.ts` `exit` / `discardScopesAndTempsTo` | 影子帧与根 `Scope` 1:1 绑定，禁止任何 JS `finally` 提前 `gcShadowPop`；仅当 `scopes[top] === top` 时由 `exit()` 在全量 `top.cells` 析构摘根后弹栈；内层因致命/非可恢复异常未弹时留交 `discardScopesAndTempsTo` 严格 LIFO 清理，重复/乱序弹出仍抛 `gcShadowPop` 内部断言。 |
| **FC-2** | 全部两类带用户 `drop` 钩子的构造（`rec`、`enum`）× 全部调用方（`dropValue`、`gcRelease`、`K7-D1`、`sweepTeardownField`） | `invokeUserDropHook` 捕获非 `Fault` / 致命故障原样即停；捕获已处于拆除态的二次可恢复故障立即升格 `FAULT_DURING_TEARDOWN` 即停（不跑钩子帧局部）；捕获首次可恢复故障必先按 `core/04 §7.6` 展开钩子自身 `scopes`/`temps` 回 `(hookScopeDepth, hookTempMark)` 再续做外层/第 2 阶段，钩子帧展开期遇二次故障立即升格 `FAULT_DURING_TEARDOWN`。 |
| **FC-3** | `ReturnStmt`（直接 `gc` / 复合含 `gc` / 非 `gc` 拥有 / `void` / fallible `T ! E`）、`RaiseStmt`、`PropagateExpr`（`?`）、`PlaceCall`（`?`）、`emitArenaPropagate`、`requires ... else` | 返回或错误传播路径的 `ensures`/`unwindTo` 抛可恢复故障时，经 `abortReturnOnFault` 析构未交出返回值/错误值后再摘链与弹出 `returnTransit`（直返 `gc` 先清 `__ret_slot` 防 `GC_AUDIT_DANGLING_ROOT`，复合返值保持 `retCompNode` 至 `dropValue` 完成）；期间遇二次故障升格 `FAULT_DURING_TEARDOWN`；非可恢复/致命故障仅摘链不跑用户钩子。 |
| **FC-4** | `buildValueTeardownSteps` 全部 19 种 `Value.k`（`rec`/`enum`/`hfn`/`box`/`vec`/`slotbuf`/`res`/`str`/`handle`/`arena`/`guard`/`gc`/`gc_guard`/7 无拥有值 + `default` 断言） | 多步骤值（`rec`/`enum`/`hfn`）无论 `inFinalizer` 真假均经唯一 `runTeardownSteps`：首次可恢复故障标记在途故障、保持 `inFlightOwners` 存活并完成剩余步骤，二次可恢复故障经 `isSecondRecoverableTeardownFault` 立即升格 `FAULT_DURING_TEARDOWN` 中止；`default` 未知 `Value.k` 仍抛内部断言。 |
| **FC-5** | `dropDetachedCells` 全部 6 处调用点（`dropValue("vec")`、`dropValue("slotbuf")`、`clearVec`、`truncateVec`、`cloneVec` 失败回滚、`slotClear`）+ 4 类外层资源宿（`box`/`vec`/`slotbuf`/`finishHandleDestroy`） | `dropDetachedCells` 首故障续拆剩余脱离单元且每单元直至自身 `finally` 才摘除 `mirrorRoot`、批次直至全完才弹出 `inFlightOwners`；`slotbuf` 须先 `resolveVecElemDesc` 再清槽；4 类外层资源宿经 `runThenReleaseOnRecoverable` 在正常或首可恢复故障后必释 `box`/`buf`/`hobj`，二次故障/致命/非 `Fault` 绝不继续释放或提交。 |
| **FC-6** | `new stack` 全帧/循环入口（`emitFn`、`closure`、`emitAssert`、`whileStmt`、`forStmt`）+ `runOneInner` `stackMark0` 顶层兜底 | 正常退出、可恢复故障退栈、致命/非可恢复异常退出均幂等释放全部 `stackbuf` 并将单元置 `dead=true; gen++`，残留视图继续访问仍报 `STALE_REF`/`UAF`。 |
| **FC-7** | 全部写入/变更 AST 与运行时消费点：`AssignStmt`（`store`/`assign`/`lwrite`/`lwriteDyn`/`indexSet`/`gcAssign*`/`holdRhs`）、`std.mem.{replace,swap}`、`Vec.push`、`SlotBuf.{put,set}`、`mut self` 方法调用（`call`/`callForType`） | `t.path.length > 0` 的非位置右值均经 `holdRhs` 停放至 `rt.temps`；所有接管非 `Loc` 拥有右值/实参的写前检查点失败抛可恢复故障时经 `discardValuesOnRecoverableFault` 析构未写入值（`assign` 先复位 `syncDirectShadowBindings`；`memSwap` 预检双端 `writeGate` 且 `dropRhsOnFault=false` 绝不误释活槽）；非可恢复/致命故障不跑用户钩子，清理期二次故障升格 `FAULT_DURING_TEARDOWN`。 |
| **FC-8** | `gc? fn` `.take()` 全分派消费点：`jrt.ts` `dispatchGcRefBuiltin`（`call` + `callForType`）、`gcEnterMethodGuard`、`gc_guards.ts:1106` | `v0.obj.isFn` 仅允许 `name === "take" && args.length === 0 && isLoc(recv)` 走 `memTake`（守卫兜底走 `Reserve`）；其它方法名或非 `Loc` 右值仍抛 `TypeConfusion`；经 `gc` 路径调用受 `next/03 §8.6` #8 写检查保护，活跃借用下抛 `RUNTIME_BORROW_VIOLATION` 且不破坏 `c.cb`。 |
| **FC-9** | `run.ts` `runOneInner` + `fuzz.ts` + `fuzz_ops_tests.ts` | `runOneInner` 无条件对 `rep.terminalPhase === "Done"` 校验 `leakedGuards`/`residualAccessCount` 与 `rt.leaks(mark)`；`terminalPhase === "Fatal"`（含 `FAULT_DURING_TEARDOWN`）不误报 `leak`；`compiler/` 内 `TEMP(T19)` 与 `checkFaultLeaks` 均为 0 命中。 |
| **FC-10** | `S2.6`/`S2.7` 黄金事件流、`K7` 16/16 形式化轨迹、`E37`、`E43` | 正常路径析构序与黄金事件流（含 `stackRestore → gcCompUnlink → gcShadowPop`）100% 守恒；`K7` 16/16 全绿；零新增模块级状态与反向导入。 |

---

### 0.6 探针维度与撤回变异计划（实施阶段 G2 / G4）

1. **确定性回归测试矩阵**（全部 `exec_tests` 正例内置 `jenny check` 零诊断前置校验，G2 先红后绿）：
   - `D352`：① 外层持有 `gc` 局部 + 内层调用抛故障时析构钩子做 `new gc`（`gcAudit: "stress"`）；② `p03_ret_ensures` 同构：钩子内先分配 `gc` 局部再抛故障、同层后续另一钩子做 `new gc`；③ 闭包帧与 `ensures` 失败路径的影子帧覆盖；
   - `D353`：① `Vec.truncate` 含 `{ g: gc Node, h: FaultHook }` 首元素钩子抛故障 + 剩余元素钩子做 `new gc`；② `emitReturnCode` `ensures` 失败退回 `gc` / 复合含 `gc` 返值；③ `h05_box_closure` 闭包环境 `hfn` 首故障续拆；
   - `D354`：`new stack` 后触发除零/越界故障（含循环内 `new stack`）断言返回 `fault` 且零 `stackbuf` 泄漏，且 `E16` `E0106-P9`、`E27` `new_stack/subslice/local_use` 全绿；
   - `D355`：`Vec<Boom>` 与 `SlotBuf<Wrap>` 作用域退出首元素钩子抛故障断言返回 `fault` 且零 `buf` 泄漏；
   - `D356`：① `Pr { a: heap i64 }` 钩子抛首次故障后第 2 阶段合成析构释放 `box`；② `enum` 带用户 `drop` 钩子抛首次故障后续拆载荷；③ `handle(own)` 与 `heap` 嵌套钩子抛首次故障后释放 `hobj`/`box`；④ **二次故障升格边界（`D332` + `D356`）**：钩子抛首次可恢复故障进入第 2 阶段后，第 2 个字段钩子再次抛可恢复故障，断言立即升格 `FAULT_DURING_TEARDOWN` 且第 3 个字段钩子**未执行**；
   - `D357`：① `c: gc Ctrl`（`cb: gc? fn() -> i64`）调用 `c.cb.take()` 返回原闭包可正常调用、`c.cb` 置空再取返回 `null`；② `c` 处于活跃读借用期间调用 `c.cb.take()` 按 `next/03 §8.6` #8 报 `RUNTIME_BORROW_VIOLATION` 且原 `c.cb` 完好；③ 非法方法名与右值 `.take()` 仍报 `TypeConfusion`；
   - `D358`：① `rcheck(v)` 下整体覆写 `v = Vec.new()`（`E20` `NV-2`）、字段覆写 `s.v = Vec.new()`、下标覆写 `xs[99] = Vec.new()` / `xs[1/z] = Vec.new()`、`mem.replace`、`v.push(own b)`、`mut self` 方法 `own` 实参均断言返回对应 `fault` 且零泄漏；② `mem.swap` 借用冲突不破坏/不误释活槽。
2. **G4 导出副本 4 刀撤回变异**：严格按交接单 §4.4 执行 M1（恢复 `gen.ts` 提前 `gcShadowPop`）、M2（分别撤回 `inFlightOwners` 保持、`buf` 释放、第 2 阶段续拆）、M3（分别撤回 `unwindForFaultTeardown` 释放 `stackbuf`、覆写冲突释放右值）、M4（撤回 `gc fn` `.take()` 分派），确认每刀必红。

---

### 0.7 影响面预测（`impact-predict`）

本单不修改静态检查器（解析、名字解析、`decl_check`、`ownership_checker` 等）、不修改规范语料与内建蓝图，预期 `impact_scan` 全量零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

## 请验收线确认项

1. **`D352` / `D353` 同源子触点纳入本单**：在基线 `6b248469` 实测 `fuzz --gc-fault --seed 42` 命中 `p03_ret_ensures.jn` 时确认，除交接单列出的 `gen.ts` `try/finally` 提前 `gcShadowPop` 外，还存在两处同文件同根因缺口——① 用户 `drop` 钩子抛首次可恢复故障后须先按 `core/04 §7.6`（17/D-3“钩子帧与其他帧一样展开”）展开钩子自身 `rt.scopes`/`rt.temps` 再继续第 2 阶段或外层槽；② `emitReturnCode` 在 `ensures`/`rt.unwindTo` 抛可恢复故障时须析构未交出返值 `v` 再弹出 `returnTransit`（否则同为 `D353` 种子 `p03_ret_ensures.jn` 的 `GC_AUDIT_TRUTH_INCONSISTENT` 与返值泄漏）。依据 `core/04 §7.6` 17/D-3 与台账 `D352`/`D353` 原文，已纳入簇 A / 簇 B 统一设计，请核对线确认口径。
2. **`E46` 用例计数随 `T19` 退役同步下调为 `19 / 19`**：按交接单 §0.2 / §2.2 删去仅测旧门控关闭态的 `FC-4e` 并移除 `run.ts`、`fuzz.ts`、`fuzz_ops_tests.ts` 全部 `checkFaultLeaks` 传参（`FC-4a`～`FC-4d` 直接覆盖默认无参 `load()` 行为），`regression_catalog.md` `E46` 行同步由 `20 / 20` 更新为 `19 / 19`，请核对线确认。

---

## 做了什么

- 完成第 0 步触点扫描、7 条缺陷（`D352`～`D358`）+ `fuzz --gc-fault` + 全局开启 `checkFaultLeaks` 实测复现与四簇单一入口结构设计卡编写（见 §0）。尚未编写实现代码。

## 提交

- 第 0 步设计卡提交（见 `git log --grep='^Task: T-20261203-jrt-fault-teardown-fixes'`）。

## 验证

- 基准 `6b248469` 导出副本实测：
  - `D352`～`D358` 7/7 确定性最小复现全部命中预期违例/泄漏/`illtyped`；
  - `fuzz.ts --gc-fault --n 300 --seed 42 --show 10` 复现 1 审计缺陷（`p03_ret_ensures.jn`）+ 4 内存缺陷（`v6_vec_scope_exit`、`h03_nested_variants`、`h02_phases`、`h01_slotbuf_hook`）；
  - 导出副本模拟退役 `T19` 后 `regress.ts --only E16,E18,E20,E23,E24,E27` 实测：`E18`（140/140）、`E23`（0/0）、`E24`（0/0）全绿，仅 `E16` `E0106-P9`、`E20` `NV-2`、`E27` `new_stack/subslice/local_use` 失败（全部属 `D354`/`D358`，零误报）。

## 没做 / 交接

- 第 0 步只写设计卡，未改动任何编译器源码、测试或台账；待核对线确认后进入实施阶段。

## 需留意事项（告知）

1. 复现 `fuzz --gc-fault --seed 42` 命中 `p03_ret_ensures.jn` 照出 `D352` 的另一半同源根因：用户 `drop` 钩子抛首次可恢复故障时，其自身函数帧（`rt.scopes`/`rt.temps`）未先按 `core/04 §7.6` 17/D-3 展开即继续外层析构；同步在 `emitReturnCode` 确认 `ensures`/`unwindTo` 抛故障时会直接弹 `returnTransit` 而漏析构返值 `v`（对应 `D353` 种子 `p03_ret_ensures.jn`），两处均已纳入本单第 0 步设计卡一并根治。
2. 退役 `T19` 清理范围除交接单点名的 `run.ts` 与 `fuzz_ops_tests.ts` 外，还包含 `compiler/tools/fuzz.ts` 3 处 `checkFaultLeaks` 透传（`:1907, :1960, :2282`），实施阶段一并清除至 `compiler/` 全仓 0 命中。

## 流程摩擦

无。
