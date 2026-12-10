# 任务日志：T-20261205-jrt-profiler-a2

- **任务**：`JrtProfiler` 切片 A2 —— `gen.ts` 可选函数帧/循环标签后退栈钩子、`targetInclusive` 归属剥离与热点榜
- **交接单**：[`docs/handoff/T-20261205-jrt-profiler-a2.md`](../../handoff/T-20261205-jrt-profiler-a2.md)
- **所属方案**：[`docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](../../plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3` 定稿）§3.1–§3.3、§3.6、§6.1 切片 `A2`、§6.3
- **关联复核**：[`docs/tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md`](../../tests/2026-12-02_jrt_profiler_a1_acceptance_rework.md)
- **工作分支**：`orch/T-20261205-jrt-profiler-a2`
- **对照基准**：`develop`（`1182a735`）；本轮开工 `HEAD`：`3e290842`；第 0 步提交：`b0d62258`；功能实现提交：`ae277352`
- **当前阶段**：实施与提交态自检完成（待独立验收）
- **状态**：🔎 自检通过，待独立验收

---

## 1. 第 0 步实测基线与触点扫描

### 1.1 开工实测基线（`HEAD` @ `3e290842`）

- `cd compiler && node tests/runtime/profiler_tests.ts`（`E45`）：✅ **`14 / 14` 通过**
- `cd compiler && node tools/state_guard.ts`（`E37`）：✅ `src` 扫描 `16` 项（登记 `16` 项：复位 `13`、豁免 `3`），`runtime` 扫描 `0` 项（豁免 `0` 项），一致；`self-test` `27 / 27` 通过
- `cd compiler && node tools/lower_import_guard.ts`（`E43`）：✅ 扫描 `25` 个文件，0 处导入方向违规（白名单 `2` 项，命中 `2` 处）；规则自检 `30 / 30` 通过

### 1.2 逐阶段流水线触点与平行状态表核查（对照 `compiler_architecture_guide.md` §1）

| 编译器阶段 / 模块 | 本单是否触及 | 核查结论与平行状态表确认 |
| :--- | :-: | :--- |
| 前端（`frontend/`、`grammar/`、`syntax/`） | 否 | 零改动 |
| 规范与四大真值源生成物（`E1`/`E2`/`E3`/`E26`） | 否 | 零改动（仅实施阶段同步更新 `docs/design/specs/tests/regression_catalog.md` 的 `E45` 实测行） |
| `core/`、`resolve/`、`sema/`、`verify/`、`module/` | 否 | 零改动（与切片 `C` `verify/decl_check/` 100% 零重叠）；`impact-predict` 三列表为空 |
| `backend/lower/`、`formal/`、`library/` | 否 | 零改动 |
| `backend/js/gen.ts` | 是 | 新增 `GenOptions.emitProfileHooks?: boolean`（默认 `false` 逐字节 `0 diff`）与 `GenResult.fileModKeys`；仅在 `emitProfileHooks === true` 时发射函数/方法/算符/闭包帧钩子与循环标签后退栈钩子；模块键复用既有单一入口 `modKeyIn(inp.ast, modHead)`，不新增模块级或平行声明表 |
| `backend/js/arena_emit.ts` | 是 | `ArenaEmitter` 构造新增可选 `emitProfileHooks = false`；作为 `rt.profArenaElided()` 唯一发射点，在 `emitProfileHooks === true` 且满足与 `arena_rt.ts:1059-1066` 严格互补的消除条件时包裹调用；关态逐字节 `0 diff` |
| `runtime/profiler.ts` | 是 | 将 `whole` 与 `target` 收口至统一 `CounterBucket` 抽象（无平行计数代码）；维护函数栈 `fnStack`、循环栈 `loopStack`、重入计数 `activeFnCounts`/`activeLoopCounts`、资源 `createdByTarget` 标记与稳定排序热点榜；严守 `E37`（零模块级可变状态）与 `E43`（零 `src/` 导入、零 `node:*` 值导入） |
| `runtime/jrt.ts` | 是 | 新增 `profEnter` / `profExit` / `profLoopEnter` / `profLoopIter` / `profLoopExit` / `profArenaElided`（全部在 `this.prof === null` 时零开销早退）；扩展 `profBeginTest` 接收可选 `targetModKeys`；在 `Runtime.exit()` 挂载作用域退栈自动弹帧钩子；不改 `arena_rt.ts`/`gc_rt.ts` 及任何既有安全语义 |
| `backend/js/run.ts` | 是 | `Loaded` 暴露 `emitProfileHooks`、`fileModKeys`、可选 `targetModKeys`；`load` / `runOne` / `drive` / `driveRet` 透传可选 `targetModKeys` 给 `rt.profBeginTest`（仅 `ld.emitProfileHooks === true` 且非空时激活 `targetInclusive`） |
| `src/jenny.ts` | 是 | `jenny run --profile` 时传 `emitProfileHooks: true` 并基于 `ld.fileModKeys` 构造入口文件（含配对 `.jni`/`.jn`）的 `targetModKeys`；`formatProfileSummary` 精简追加 `targetInclusive` 与前 3 项热点摘要；不传 `--profile` 逐字符零变化 |
| `tests/runtime/profiler_tests.ts`（`E45`） | 是 | 扩充 5 组 A2 常驻回归锁（正例均经 `frontendRun` 零诊断前置校验） |

### 1.3 `HEAD`（`3e290842`）精确发射点与调用点全量清单

检索目录与关键词/正则：
- 目录：`compiler/src/backend/js/`、`compiler/runtime/`、`compiler/src/jenny.ts`、`compiler/tools/`、`compiler/tests/`
- 检索正则：
  1. 函数/闭包/测试根作用域入口：`rt\.enter\(true\)`（`gen.ts` 全文共命中 **3 处**）
  2. 函数退出退栈出口：`emitFnExitUnwind|unwindToWithHeld|emitReturn|return rt\.err`
  3. 循环语句发射点：`whileStmt|forStmt|forOwn|loopCtx|BreakStmt|ContinueStmt`
  4. Arena 访问发射点：`arenaEmit\.emitAccess`（`gen.ts` 全文共命中 **20 处**，全部经单一出口 `ArenaEmitter.emitAccess`）
  5. `ArenaEmitter` / `profBeginTest` / `profEndTest` / `load(` / `runOne(` 全仓消费点

#### (A) 函数 / 方法 / `@operator` / 闭包 / 蓝图测试发射点全集（`gen.ts` 共 3 处 `rt.enter(true)`）

| 入口 | `gen.ts` 精确位置 | 覆盖语法构造 | 帧钩子策略（仅 `emitProfileHooks === true`） |
| :--- | :--- | :--- | :--- |
| `emitFn`（普通函数与方法路径） | `:2020`, `rt.enter(true)` @ `:2055`; 调用点 `:654`（自由函数）、`:1928`（`emitMethodAndOp`，含固有方法、trait 方法、用户 `drop` 钩子、`@operator` 算符、`:2012` trait 默认方法展开） | 自由函数、固有/trait 方法、`@operator`（复用 `emitFn` 函数体，不在 `defineOperator` 另包防双计）、用户 `drop` 钩子、trait 默认方法 | `rt.enter(true)` 后发射 `const __pf = rt.profEnter(fnKey, modKey, site, false);`；正常尾（`fallOffEnd` `:2128` 经 `emitReturnCode(..., true)`）在 `return` 前发 `rt.profExit(__pf);`；显式 `return` / `?` / `raise` / `requires else` 走 `rt.unwindTo(f.d0)` 由 `Runtime.exit()` 自动弹帧 |
| `emitFn`（`emitTest` 路径） | `:2673` `emitTest` → `:2692` `this.emitFn(fake, null, t)` | 蓝图 `test "..." { ... }` 块 | **包装壳本身不发 `profEnter`/`profExit`**（避免污染 `totalCalls`/`topFunctions` 及误触 `targetDepth`）；在 `:660` 置 `this.curModKey = "<test>"` 供测试体内闭包继承 |
| `closure` | `:2391`, `rt.enter(true)` @ `:2510` | 栈闭包（`boxed = false`）、堆闭包 `new heap fn` / `gc fn`（`boxed = true`） | `rt.enter(true)` 后发射 `const __pf = rt.profEnter("closure@L:C", curModKey, st, true);`；闭合尾 `:2546` / `:2548` 经 `emitReturnCode(..., true)` 发 `rt.profExit(__pf);`；内部显式 `return` / `?` / `raise` 经 `Runtime.exit()` 自动弹帧 |
| `emitAssert` | `:2697`, `rt.enter(true)` @ `:2711` | 蓝图顶层 `assert(...)` | 同 `emitTest`，**包装壳本身不发 `profEnter`/`profExit`**，`curModKey = "<test>"` |

#### (B) 循环发射点全集（`gen.ts` 共 3 个方法、11 条循环发射分支）

> **关键避坑点**：`forStmt`（`:3407`）顶部无条件调用 `const lp = this.loopCtx(s.label);`，但分支 2b（`:3480` `lp2`）和分支 2d（`:3660` `lpV`）会重新建内层 `loopCtx`。因此**严禁在 `loopCtx()` 中发射 `profLoopEnter`**，必须在每条分支实际 `this.open(`${actualLp.js}: ...`)` 紧前方成对发射 `profLoopEnter`，在其 `this.close()` 紧后方成对发射 `profLoopExit`！

| 方法 | 分支 | `gen.ts` 行号 | `profLoopEnter` 落点 | `profLoopIter` 落点（入口退出判定通过后） | `profLoopExit` 落点 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `whileStmt` | 1a. `IsTestExpr` 无绑定 | `:3280–3294` | `:3275` `while (true)` 紧前 | `:3288` `if (mm === null) ... break;` 之后 | `:3293` `close()` 紧后 |
| `whileStmt` | 1b. `IsTestExpr` 有绑定 | `:3296–3320` | 同上（共享 `:3275`） | `:3303` `if (mm === null) ... break;` 之后 | `:3319` `close()` 紧后 |
| `whileStmt` | 1c. `&&` 无绑定合取链 | `:3324–3338` | 同上 | `:3330` `seqCond` + `tend` 之后 | `:3337` `close()` 紧后 |
| `whileStmt` | 1d. `&&` 有绑定合取链 | `:3340–3355` | 同上 | `:3347` `seqCond` 之后 | `:3354` `close()` 紧后 |
| `whileStmt` | 1e. `gc` `nullable_narrow` | `:3360–3380` | 同上 | `:3367` `if (!hit) ... break;` 之后 | `:3379` `close()` 紧后 |
| `whileStmt` | 1f. 普通 `while cond` | `:3382–3392` | 同上 | `:3386` `if (!$c...) ... break;` 之后 | `:3392` `close()` 紧后 |
| `forStmt` | 2a. 区间 `..` / `..=` | `:3420–3466` | `:3438` `for (;;)` 紧前 | `:3440` 边界 `break` 之后 | `:3465` `close()` 紧后 |
| `forStmt` | 2b. `arena` 切片/串 | `:3471–3528` | `:3485` `for (;;)` 紧前（外层 `rt.enter()` 后） | `:3501` 长度与 `strNextChar` 退出检查之后 | `:3525` `close()` 紧后、`:3526` 外层 `rt.exit` 之前 |
| `forStmt` | 2c. `gc` 路径遍历 | `:3535–3655` | `:3574` `for (;;)` 紧前（`needOuterScope` 外层 `rt.enter()` 后） | `:3606` 长度与 `strNextChar` 退出检查之后 | `:3652` `close()` 紧后、`:3653` 外层 `rt.exit` 之前 |
| `forStmt` | 2d. 普通容器/视图/串 | `:3656–3723` | `:3665` `for (;;)` 紧前（外层 `rt.enter()` 后） | `:3682` 长度与 `strNextChar` 退出检查之后 | `:3721` `close()` 紧后、`:3722` 外层 `rt.exit` 之前 |
| `forOwn` | 3a. `for own x in own c` | `:3726–3783` | `:3744` `for (;;)` 紧前（外层 `rt.enter()` 后） | `:3746` `if (i >= len) break;` 之后 | `:3780` `close()` 紧后、`:3782` 外层 `rt.exit` 之前 |

> 注：`whileStmt` 6 条分支可由外层小包装函数统一在 `while (true)` 前发 `profLoopEnter`、返回前统一发 `profLoopExit`，从结构上杜绝任意分支漏发。

#### (C) Arena 动态消检唯一记账点与精确互补校验

- 全 `gen.ts` 共 20 处静态 `arena` 访问（`:3060, 3071, 3083, 3126, 3474, 4424, 4474, 4490, 4539, 5932, 5969, 5983, 6250, 6264, 6296, 6747, 6804, 6989, 7033, 7045`），全部经单一出口 `ArenaEmitter.emitAccess`（`arena_emit.ts:144`）发射。
- 现有 `arena_rt.ts:1059-1066` 记账规则：
  ```ts
  if (
    opts.elideCheck !== true ||
    (opts.elideBorrow !== true && op !== "read_field") ||
    op === "read_copy" ||
    op === "write_single"
  ) {
    host.onProfArenaCheck?.();
  }
  ```
- **唯一记账点定案**：由 `ArenaEmitter.emitAccess`（`arena_emit.ts:184-185`）作为唯一记账点（`arena_rt.ts` / `jrt.ts` 内部绝不重复记账）。当 `this.emitProfileHooks === true` 且满足严格互补条件：
  ```ts
  const fullyElided =
    elideCheck &&
    (elideBorrow || req.op === "read_field") &&
    req.op !== "read_copy" &&
    req.op !== "write_single";
  ```
  时，发射 `(rt.profArenaElided(), rt.arenaAccess(...))`；否则原样发射 `rt.arenaAccess(...)`。
- **守恒性质**：对任意合法程序恒有 `arenaRtChecks(elide=true) + arenaDynamicElidedHits(elide=true) === arenaRtChecks(elide=false)`（`elide=false` 时 `arenaDynamicElidedHits === 0`；半消除点仍计入 `arenaRtChecks`、不重计 `arenaDynamicElidedHits`）。

#### (D) `Runtime` 退栈与 `Vec` 抽象步数收口点

- `compiler/runtime/jrt.ts`：
  - `Runtime.exit(site)`（`:4662`）：
    1. 入口（`:4664` 后、`try` 之前）：若 `this.prof !== null`，调 `this.prof.onScopeExiting(this.scopes.length)`，弹出所有 `loop.scopeDepth >= exitingDepth` 的循环帧（防止循环所在块开始析构同块循环外局部时误计 `inLoop*`）；
    2. `finally` 块 `this.scopes.pop()`（`:4750`）之后：若 `this.prof !== null`，调 `this.prof.onScopeExited(this.scopes.length)`，弹出所有 `loop.scopeDepth > newDepth` 的循环帧与 `frame.scopeDepth > newDepth` 的函数帧（并连带弹出该帧 `loopBase` 之上的残余循环帧）。
  - `unwindTo`（`:4763`）、`unwindToWithHeld`（`:3623`）、`unwindForFaultTeardown`（`:4772`）全部经由 `this.exit(site)` 逐层退栈，自动覆盖 `return`、`?` 错误传播、`raise`、`requires else` 及可恢复故障第 1 步展开。
- `compiler/runtime/profiler.ts` 步数单一收口点：
  - 核查发现 `A1` 中 `this.abstractSteps` 在 5 处累加：`onAbstractStepOnly`（`:491`）、`onVecPush`（`:676, 678`）、`onVecReserve`（`:704`）、`onVecExtend`（`:727`）、`onVecInsert`（`:759, 761`）。
  - `A2` 统一收口至单一私有方法 `addAbstractSteps(cost)`，确保循环内与目标帧内的 `Vec` 操作步数绝不漏计 `inLoopAbstractSteps`、`targetInclusive.t2.abstractSteps` 与热点榜。

---

## 2. 设计卡（改什么 / 不改什么 / 失败关闭防线 / 探针维度）

### 2.1 改什么

1. **`compiler/src/backend/js/gen.ts` 与 `compiler/src/backend/js/arena_emit.ts`**：
   - `GenOptions` 新增 `readonly emitProfileHooks?: boolean`（默认 `false`）；`GenResult` 新增 `readonly fileModKeys: Readonly<Record<string, string>>`（在 `generate()` 中 `stampInputs` 之后，用单一真值源 `modKeyIn(inp.ast, modHead)` 为每个输入文件记录精确模块键）。
   - `JsGen` 新增 `private readonly emitProfileHooks: boolean`、`private profTmpN = 0`（独立于 `tmpN`，防任何变量编号漂移）、`private curModKey = "<main>"`。
   - `ArenaEmitter` 构造新增可选第二参数 `emitProfileHooks = false`（兼容既有调用点 `jrt_tests.ts:2333`）；开启且满足互补 `fullyElided` 条件时返回 `(rt.profArenaElided(), rt.arenaAccess(...))`。
   - 仅当 `this.emitProfileHooks === true` 时：
     - `emitFn`（非 `BlueprintTestBlock`）与 `closure` 在 `rt.enter(true);` 后发射 `const __pf = rt.profEnter(fnKey, modKey, site, isClosure);`（其中自由函数 `fnKey = dn`，方法/算符/用户 `drop` `fnKey = `${owner}.${d.name}``，闭包 `fnKey = `closure@${e.span.startLine}:${e.span.startCol}``）；正常函数/闭包尾（`fallOffEnd` 与 `closure` 尾经 `emitReturnCode(..., true)`）在 `return` 前发射 `rt.profExit(__pf);`。
     - 全部 11 条循环发射分支（`whileStmt` 6 分支、`forStmt` 4 分支、`forOwn` 1 分支）在标签块紧前发射 `const __plN = rt.profLoopEnter(st);`，入口退出判定后发射 `rt.profLoopIter(__plN);`，标签块紧后显式发射 `rt.profLoopExit(__plN);`。
     - 关态 `emitProfileHooks !== true` 时不消耗 `tmpN`、不改变任何发射字符，与 `HEAD` 逐字节 `0 diff`。
2. **`compiler/runtime/profiler.ts`**：
   - 抽离 `CounterBucket`（复用同一套计数与 8 槽 LRU / 4 槽流表逻辑）同时承载 `whole` 与可选 `target`（`targetBucket: CounterBucket | null`）：
     - `beginTest(name, tempMark0, targetModKeys?)`：复位全部状态；仅当 `targetModKeys !== undefined && targetModKeys.length > 0` 时建 `targetModKeySet` 与 `targetBucket`，否则 `targetBucket = null`（产 `targetInclusive: null`）。
     - 维护 `fnStack: ActiveFnFrame[]`、`loopStack: ActiveLoopFrame[]`、`activeFnCounts: Map<string, number>`、`activeLoopCounts: Map<string, number>`、`fnHotspots: Map<string, FnHotspotAcc>`、`loopHotspots: Map<string, LoopHotspotAcc>`，以及 `targetDepth`、`targetCallDepth`、`targetLoopDepth`、`targetTempMarkBase`。
     - `liveRes` / `liveGcObjs` 条目携带 `readonly createdByTarget: boolean`（`upsertRes` 与 `rebindVecBuf` 严格保留原 `createdByTarget`，绝不因外层传入的 `Vec` 在目标函数内扩容而误污染 `target` 空间效率）。
     - 统一方法 `addAbstractSteps`、语义分配与 `inLoop*` 记账（`whole` 按 `loopStack.length > 0`，`target` 按 `targetDepth > 0 && targetLoopDepth > 0`）、`onArenaElidedHit`、`onFnEnter`/`onFnExit`/`onLoopEnter`/`onLoopIter`/`onLoopExit`/`onScopeExiting`/`onScopeExited`。
     - `endTest` 先逐帧弹出并结算所有残余循环帧与函数帧（使异常/超时中断仍保留热点线索），按码点序（`<` / `>`，禁 `localeCompare`）稳定排序产 `topFunctions`（`selfSteps↓ → inclusiveSteps↓ → fnKey↑ → site↑ → modKey↑`）与 `topLoops`（`steps↓ → trips↓ → site↑`），再彻底 `resetAll()` 清栈复位。
   - 严守 `E37`（零模块级可变状态）与 `E43`（零 `src/` 导入、零 `node:*` 值导入）。
3. **`compiler/runtime/jrt.ts`**：
   - `profBeginTest(name, tempMark0 = this.temps.length, targetModKeys?: readonly string[])` 透传 `targetModKeys`；
   - 新增 6 个公开方法 `profEnter`、`profExit`、`profLoopEnter`、`profLoopIter`、`profLoopExit`、`profArenaElided`（全部在 `this.prof === null` 时零开销早退）；
   - 在 `Runtime.exit()` 入口调 `onScopeExiting(this.scopes.length)`、在 `finally` 中 `this.scopes.pop()` 后调 `onScopeExited(this.scopes.length)`。
4. **`compiler/src/backend/js/run.ts` 与 `compiler/src/jenny.ts`**：
   - `Loaded` 新增 `emitProfileHooks: boolean`、`fileModKeys: Readonly<Record<string, string>>`、`targetModKeys?: readonly string[]`；
   - `load`、`runOne`、`drive`、`driveRet` 均新增可选末参 `targetModKeys?: readonly string[]`（完全向后兼容）；`runOneInner` 仅在 `ld.emitProfileHooks === true` 且有效 `targetModKeys` 非空时传给 `rt.profBeginTest`；
   - `jenny.ts` `cmdRun` 在 `profile === true` 时传 `emitProfileHooks: true` 并用入口文件（含配对文件）在 `ld.fileModKeys` 里的去重模块键作为 `targetModKeys`；`formatProfileSummary` 同步精简展示 `targetInclusive` 与前 3 项热点函数/循环摘要；不传 `--profile` 时保持 `emitProfileHooks: false`，输出逐字符零变化。
5. **`compiler/tests/runtime/profiler_tests.ts`（`E45`）与 `docs/design/specs/tests/regression_catalog.md`**：
   - 保留既有 14 项 `A1` 断言（验证未开 `emitProfileHooks` 时 `targetInclusive === null`、向后兼容），新增 5 大维度 `A2` 常驻回归锁，并在 `regression_catalog.md` 更新 `E45` 实测。

### 2.2 不改什么

1. **不实现** `tools/std_test.ts`、`check_file.ts` 效果/`@safe` 摘要导出或 `benchmarks/std_probes/`（均留待切片 `B`）；
2. **绝不修改 `jrt` 任何既有运行期安全语义**（`Vec` 最坏情况重分配、`this.steps` 预算、`nextId`/`gen`、故障/违例判定 100% 保持原样）；
3. 不修改 `compiler/runtime/arena_rt.ts`、`compiler/runtime/gc_rt.ts`、`compiler/src/verify/`、`compiler/src/core/`、`compiler/src/sema/`、`compiler/src/resolve/`、`library/`、`formal/` 及现行语言规范（除 `regression_catalog.md` 的 `E45` 行）；
4. 不修改全局 `docs/tests/fuzz_seeds.json`；不新增 `TEMP(Txx)` 或任何模块级可变状态。

### 2.3 必做失败关闭防线清单（Fail-Closed Checklist，按 AST / 代码发射 / 运行期消费点系统清点）

| 编号 | 防线名称 | 覆盖消费点全集 | 失败关闭判定与验证方式 |
| :-: | :--- | :--- | :--- |
| **`FC-A2-1`** | 关态零字节差异铁律 | `gen.ts` 全部 `emitProfileHooks` 分支、`arena_emit.ts` `emitAccess`、`jenny.ts` 不传 `--profile` | `emitProfileHooks !== true` 时不消耗 `tmpN`、不增删任何字符；对含函数/方法/算符/闭包/6 类 `while`/5 类 `for`/Arena 的综合程序断言 `generateJs(..., { emitProfileHooks: false }).code === generateJs(...).code` 且与基线一致；`E41 arena_elide_diff` 零分歧 |
| **`FC-A2-2`** | 开/关态运行期语义零差异 | `emitProfileHooks: false` vs `true` 下的全部 `TestOutcome`、`events`、`minorEvents`、`leaks`、`stepCount` | 同一批程序（正常返回、`?`、循环、`break`、带标签 `break`、闭包、递归、Arena 消检、异常中断）开/关钩子运行，`TestOutcome`（除 `profile`）、`events`、`minorEvents`、`leaks`、`rawJrtBudgetSteps` 逐项全等 |
| **`FC-A2-3`** | 全部函数与循环发射路径零漏钩子 / 零幽灵钩子 | `emitFn`（自由函数/方法/`@operator`/用户 `drop`/trait 默认方法）、`closure`（栈/堆）、`emitTest`/`emitAssert`（不发壳帧且 `curModKey="<test>"`）、`whileStmt` 6 分支 + `forStmt` 4 分支 + `forOwn` 1 分支 | `loopCtx()` 绝不发射 `profLoopEnter`；每条循环分支 `open` 前与 `close` 后严格成对；`break` / 带标签跨层 `break` 后同块语句 `inLoop*` 增量为 `0`；撤回变异 #1（撤循环后 `profLoopExit`）`E45` 必红 |
| **`FC-A2-4`** | `Runtime.exit()` 双重自动弹帧与异常清栈 | `return`、`?`（4 处）、`raise`、`requires else`、`unwindForFaultTeardown`、`Fault`/`Violation`/`StepLimit` 异常中断 | `exit()` 入口先弹 `loop.scopeDepth >= exitingDepth`，`finally` 弹栈后弹 `frame.scopeDepth > newDepth`（连带清该帧未退循环）；`profExit`/`profLoopExit` 均按帧 `id` 幂等定位；异常中断后 `endTest` 结算并彻底 `resetAll()`，紧接空测全零；撤回变异 #2（撤 `exit()` 的 `scopeDepth` 自动弹帧）`E45` 必红 |
| **`FC-A2-5`** | `targetInclusive` 全维度噪声隔离（`createdByTarget` + `targetLoopDepth` + 独立局部性窗口） | `liveRes`、`liveGcObjs`、`upsertRes`、`rebindVecBuf`、8 槽/4 槽局部性窗口、`inLoop*`、`peakTempCells`、`maxCallDepth` | 仅 `emitProfileHooks === true && targetModKeys.length > 0` 时产出非空 `targetInclusive`；外层 `test` 体构造并传入目标模块的 `heap`/`Vec`/`handle` 标 `createdByTarget = false`（含扩容迁移保留），绝不污染 `targetInclusive.t2.memoryDomain`；外层 `test` 循环不污染 `targetLoopDepth`；外层 `test` 访存不污染 `target` 局部性窗口；撤回变异 #3（撤 `createdByTarget` 过滤）`E45` 必红 |
| **`FC-A2-6`** | `Vec` 旁路步数统一收口与递归热点去重 | `onAbstractStepOnly` + `onVecPush`/`onVecReserve`/`onVecExtend`/`onVecInsert` 5 处；`activeFnCounts` / `activeLoopCounts`；热点榜排序比较器 | 全部抽象步数统一走 `addAbstractSteps`；直接递归与互递归仅在最外层同名帧退出时计入 `inclusiveSteps`（循环同理防递归同 `site` 双计 `steps`）；热点榜用码点比较（禁 `localeCompare`），连续独立运行 `JSON.stringify` 逐字符全等 |
| **`FC-A2-7`** | Arena 动态消检唯一记账点与精确守恒 | `ArenaEmitter.emitAccess`（唯一发射点）与 `arena_rt.ts:1059-1066` 严格互补；`arena_rt.ts`/`jrt.ts` 不重复记账 | `elideArenaChecks: true` + `emitProfileHooks: true` 下 `arenaDynamicElidedHits > 0` 且精确满足 `arenaDynamicElidedHits === arenaRtChecks(off) - arenaRtChecks(on)` |
| **`FC-A2-8`** | `E37` + `E43` 守卫零违规 | `compiler/runtime/profiler.ts`、`jrt.ts`、`src/backend/js/{gen,arena_emit,run}.ts` | `runtime/` 0 模块级可变状态；`profiler.ts` 0 `src/` 导入与 0 `node:*` 值导入；`gen.ts`/`arena_emit.ts` 不新增任何白名单或 `verify/` 导入 |

### 2.4 探针维度、门禁与撤回变异计划

1. **`compiler/tests/runtime/profiler_tests.ts`（`E45`）新增 5 组对抗测试（全部正例内置 `jenny check` 零诊断前置校验）**：
   - **维度 A（关态逐字节 `0 diff` 锁）**：含自由函数、方法、`@operator`、栈/堆闭包、多形态 `while`/`for`、Arena 检查消除的综合单元，断言 `generateJs(..., { emitProfileHooks: false }).code === generateJs(...).code`（含 `elideArenaChecks: true` 组合下仍逐字节全等）。
   - **维度 B（开/关态语义零差异锁）**：同一组程序（正常返回、`?` 传播、`raise`、嵌套循环、`break`、带标签跨层 `break`、闭包、递归、Arena 检查消除、`Fault`/`Violation`/`StepLimit` 异常中断）分别以 `emitProfileHooks: false` 与 `true` 运行，断言全部 `TestOutcome`（除 `profile`）、`events`、`minorEvents`、`leaks`、`rawJrtBudgetSteps` 逐项全等。
   - **维度 C（栈平衡对抗锁）**：
     - 普通 `break`、带标签跨层 `break`、`for ..`、`for x in xs`、`while` 条件自然结束之后同块立即执行步数/分配/显式 `.clone()`/句柄守卫，精确断言循环后语句**零增 `inLoopAbstractSteps`/`inLoopSemanticAllocs`/`inLoopClones`/`inLoopHandleGuards`**；
     - 显式 `return`、`?` 错误早退、`raise`、递归、嵌套闭包（含 `closureCalls` 校验）与循环内 `return`/`?` 早退，断言退栈后 `maxCallDepth`、`targetDepth`、同块循环外局部 `drop` 钩子归属精确平衡；
     - `Fault` / `StepLimit` 在深递归循环内中断后，紧接同一 `Loaded` 上下一条纯标量测试全零且 `topFunctions === []`、`topLoops === []`。
   - **维度 D（`targetInclusive` 全维度隔离锁）**：
     - 外层 `test` 体构造大 `heap` 链表与大 `Vec`（含循环构造与遍历预热），将其传入目标模块（跨模块或配对 `.jni`/`.jn`）纯计算函数（内部零分配），断言 `wholeTest` 含外层高分配与低空间效率，而 `targetInclusive` 精确剥离外层构造噪声（`totalSemanticAllocs === 0`、`simPeakFootprintBytes === 0`、`spaceEfficiency === null`、`inLoop* === 0`）；
     - 进一步验证目标函数内部主动分配 `Vec`/`heap` 时 `targetInclusive.t2.memoryDomain` 仅反映目标内部分配（不含外层传入的 `heap`/`Vec`），以及外层 `test` 体对目标函数传入 `mut Vec` 并 `push` 时不把外层 `Vec` 物理字节计入 `targetInclusive.t2.memoryDomain`；
     - 验证外层 `test` 体循环内调用无循环目标函数时 `targetInclusive.t2.inLoopAbstractSteps === 0`、`targetInclusive.t2.totalLoopTrips === 0`；
     - 验证未传 `targetModKeys` 或未开 `emitProfileHooks` 时 `targetInclusive === null`。
   - **维度 E（热点榜 + 动态 Arena 消检 + CLI 端到端锁）**：
     - `topFunctions`：验证 `selfSteps` / `inclusiveSteps` 精确性、直接递归与互递归不双计 `inclusiveSteps`、同步数按 `fnKey` / `site` 码点序稳定 tie-break，以及连续两次运行 `JSON.stringify` 逐字全等；
     - `topLoops`：验证嵌套循环与多循环 `steps↓ → trips↓ → site↑` 稳定排序与 0 迭代循环 `trips === 0`；
     - 动态 Arena 消检：在包含可消除 `@safe` Arena 访问（`read_field` 与可消除 `borrow_read_obj`）及不可消除访问的程序上，对照 `(elideArenaChecks: false, emitProfileHooks: true)` vs `(elideArenaChecks: true, emitProfileHooks: true)`，断言 `arenaDynamicElidedHits > 0` 且精确等于 `arenaRtChecks(off) - arenaRtChecks(on)`，且 `targetInclusive` 同步记录；
     - 真实 CLI 子进程：`jenny run file.jni --json --profile` 产出非空 `targetInclusive`、`topFunctions`、`topLoops`；不带 `--profile` 输出逐字符零变化；文本模式 `--profile` 含 `target` 与热点摘要且前置保留原汇总输出。
2. **提交态验证与门禁（实施阶段）**：
   - `cd compiler && node tests/runtime/profiler_tests.ts`（`E45`）；
   - 导出副本上执行 `node tools/regress.ts`（含 `E19`、`E37`、`E41`、`E43`、`E45` 等全部 46 项）与 `node tools/regress.ts --catalog`；
   - `node tools/impact_scan.ts` 预测外差异 `0`；
   - `python3 docs/tests/patch_census.py` 记录补丁指标增减；
   - 新种子 fuzz（按实施 SOP §5 涉及 `jrt` 改动）：已核实种子 `289949000` 在全局 `docs/tests/fuzz_seeds.json` 未使用且落在本批次号段 `[289949000, 289950000)` 内，实施阶段运行 `node tools/fuzz.ts --n 3000 --seed 289949000 --show 0` 并登记至 `docs/orchestrator/batches/B-20261205-jrt-profiler-a2/fuzz_seeds.json`（`phase: "IMPLEMENTING"`）；
   - 导出副本上执行 **3 刀撤回变异**：
     1. 撤回循环后显式 `profLoopExit` → `break` 后循环外语句误入 `inLoop*`，`E45` 变红；
     2. 撤回 `Runtime.exit()` 的 `scopeDepth` 自动弹帧 → `return`/`?` 早退泄漏帧，`E45` 变红；
     3. 撤回 `createdByTarget` 过滤 → 外层 `test` 体 `heap`/`Vec` 对象污染 `targetInclusive.t2.memoryDomain`，`E45` 变红；
   - `node tools/preflight.ts --task T-20261205-jrt-profiler-a2 --base develop` 退出码 `0`。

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

1. **`BlueprintTestBlock` / `BlueprintAssert` 包装壳不发 `profEnter` 且 `curModKey = "<test>"`**（依据：方案 `v3` §3.2 第 2 节与交接单 §1.2 剥离 `test` 体构造噪声）：`emitTest`（调 `emitFn(fake, ...)`）与 `emitAssert` 的包装壳本身不发射 `profEnter`/`profExit`，避免将内部测试壳 `T_0_0` 计入 `totalCalls`/`maxCallDepth`/`topFunctions` 或在同模块 `.jni` 测试体进入瞬间误将 `targetDepth` 置 `1`；同时将 `curModKey` 置为 `"<test>"`，使测试体内闭包直接调用不触发 `targetDepth`、但作为回调传给目标模块函数时自然计入 `targetInclusive`，而测试体内循环照常发循环钩子计入 `wholeTest` 和 `topLoops`。请确认。
2. **`arenaDynamicElidedHits` 唯一记账点与严格互补条件**（依据：交接单 §1.1.3“避免双处重复记账；第 0 步明确唯一记账点”、§1.4 第 5 条“与 `elideArenaChecks: false` 的 `arenaRtChecks` 差值精确吻合”，及既有 `arena_rt.ts:1059-1066`）：拟将 `ArenaEmitter.emitAccess` 作为唯一记账点（`arena_rt.ts`/`jrt.ts` 不重复记账），在 `emitProfileHooks === true` 且满足与 `arena_rt.ts:1059-1066` 严格互补条件 `elideCheck && (elideBorrow || req.op === "read_field") && req.op !== "read_copy" && req.op !== "write_single"` 时发射 `(rt.profArenaElided(), rt.arenaAccess(...))`，确保恒等式 `arenaRtChecks(elide=true) + arenaDynamicElidedHits(elide=true) === arenaRtChecks(elide=false)` 精确成立（仅消域校验但保留侧表借用校验的半消除点仍归 `arenaRtChecks`、不重复计入 `arenaDynamicElidedHits`）。请确认。
3. **`targetInclusive` 的 `targetLoopDepth` 与独立局部性窗口隔离**（依据：方案 `v3` §3.2、交接单 §1.2）：① 每个循环帧记录 `inTarget = (targetDepth > 0)` 并维护 `targetLoopDepth`，使外层 `test` 体循环调用无循环目标函数时不会污染 `targetInclusive` 的 `inLoop*` 与 `totalLoopTrips`；② `target` 桶持独立 8 槽 64B LRU 窗口与 4 槽流步进表，避免外层 `test` 体预热/驱逐扭曲 `targetInclusive.t2.memoryDomain.localityScore`。请确认。
4. **`modKey` 精确匹配与 `GenResult.fileModKeys` 透传**（依据：架构指南 §2.1 `D56`/`D60`、`gen.ts:573` `modKeyIn`）：`gen.ts` 发射的 `modKey` 直接复用 `stampInputs` 后的单一真值源 `modKeyIn(inp.ast, modHead)`（有包时含 `<pkgId>::` 前缀），`GenResult`/`Loaded` 暴露 `fileModKeys` 供 `jenny.ts` 为入口文件（含配对 `.jni`/`.jn`）无损构造 `targetModKeys`；`JrtProfiler` 做严格精确集合匹配（不做裸名后缀剥离，防跨包同名模块串扰）。请确认。
5. **`Runtime.exit()` 双重退栈与热点榜去重/码点排序口径**（依据：交接单 §1.2）：① `exit()` 入口先弹 `loop.scopeDepth >= exitingDepth` 的循环帧（防同块循环外局部析构误入 `inLoop*`），`finally` 弹栈后再弹 `frame.scopeDepth > newDepth` 的函数帧及帧内残余循环帧；② `topFunctions` / `topLoops` 使用码点比较（禁 `localeCompare`）确保跨平台逐比特确定性，并分别经 `activeFnCounts` / `activeLoopCounts` 防止直接/互递归双计 `inclusiveSteps` 与同循环位点 `steps`。请确认。

---

## 4. 实施详情与第 0 步核对补充落实（提交 `ae277352`）

- **改动性质**：根本实现（无临时补丁，无需登记退役计划；旁路代价模型按方案 §6.3 定性为长期方案，不登记 `TEMP(Txx)`）。
- **台账同步**：无需更新台账（本单不涉及既有 `D`/`T`/`G` 台账编号）。
- **提案同步**：无（本单落地的是工程方案 `2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md` v3，非 `docs/design/specs/proposal/` 提案）。

### 4.1 交付清单

| 文件 | 变更 | 说明 |
| :--- | :--- | :--- |
| `compiler/src/backend/js/gen.ts` | 修改（+100 / -12） | 新增 `GenOptions.emitProfileHooks?: boolean`（默认 `false` 逐字节 `0 diff`）与 `GenResult.fileModKeys`；新增 `emitProfileHooks`、`profTmpN`、`curModKey`；在 `generate()` 中逐输入设 `curModKey = modKeyIn(inp.ast, modHead)`、测试循环切 `"<test>"`；`emitFn`（按 `planKeyOverride?.kind === "BlueprintTestBlock"` 排除测试壳）与 `closure` 在 `rt.enter(true)` 后发射 `rt.profEnter(...)`、正常尾（`fallOffEnd` 与闭包尾经 `emitReturnCode(..., true)`）在 `unwindTo`/`stackRestore` 之后、`return` 紧前发射 `rt.profExit(__pf)`；全部 11 条循环发射分支（`whileStmt` 6 分支、`forStmt` 4 分支、`forOwn` 1 分支）成对发射 `profLoopEnter` / `profLoopIter` / 标签块后 `profLoopExit` |
| `compiler/src/backend/js/arena_emit.ts` | 修改（+16 / -2） | `ArenaEmitter` 构造新增可选 `emitProfileHooks = false`；作为 `rt.profArenaElided()` 唯一发射点，用经过 `siteCollisions` 回退后的最终 `elideCheck`/`elideBorrow` 按与 `arena_rt.ts:1059-1066` 严格互补条件包裹调用 |
| `compiler/runtime/profiler.ts` | 修改（+732 / -280） | 抽离 `CounterBucket` 统一承载 `whole` 与可选 `target`（各持独立 8 槽 64B LRU 窗口与 4 槽连续流步进表）；实现 `onFnEnter`/`onFnExit`/`onLoopEnter`/`onLoopIter`/`onLoopExit`/`onScopeExiting`/`onScopeExited`/`onArenaElidedHit`、`targetDepth`/`targetCallDepth`/`targetLoopDepth`/`targetTempMarkBase`、`createdByTarget` 空间归属隔离（`upsertRes`/`rebindVecBuf`/`onGcAlloc` 全路径保留）、`addAbstractSteps` 统一收口 5 处步数累加、直接/互递归去重 `inclusiveSteps`（`activeFnCounts`/`activeLoopCounts`）及码点序（`cmpCodePoint`）稳定排序 `topFunctions`/`topLoops`；严守 `E37` 与 `E43` |
| `compiler/runtime/jrt.ts` | 修改（+36 / -2） | 新增 `profEnter`/`profExit`/`profLoopEnter`/`profLoopIter`/`profLoopExit`/`profArenaElided`（全部 `this.prof === null` 零开销早退、零安全状态扰动）；扩展 `profBeginTest` 透传 `targetModKeys`；在 `Runtime.exit()` 入口调 `onScopeExiting(this.scopes.length)`、在 `finally` `this.scopes.pop()` 后调 `onScopeExited(this.scopes.length)` |
| `compiler/src/backend/js/run.ts` | 修改（+56 / -13） | `Loaded` 新增 `emitProfileHooks`、`fileModKeys`、可选 `targetModKeys`；`load`/`runOne`/`drive`/`driveRet` 透传可选 `targetModKeys` 给 `rt.profBeginTest`（仅 `ld.emitProfileHooks && effTargets.length > 0` 时激活 `targetInclusive`） |
| `compiler/src/jenny.ts` | 修改（+50 / -6） | `jenny run --profile` 时向 `load` 传 `emitProfileHooks: true` 并使用与 `inputs[].file` 完全一致的入口/配对路径从 `ld.fileModKeys` 构造去重 `targetModKeys`；`formatProfileSummary` 追加 `target(...)` 与前 3 项 `topFns`/`topLoops` 摘要；不传 `--profile` 输出逐字符零变化 |
| `compiler/tests/runtime/profiler_tests.ts` | 修改（+953 / -27） | 保留全部 14 项 `A1` 用例，新增 8 项 `A2` 对抗锁（共 22 项，全部正例内置 `frontendRun` 零诊断前置校验） |
| `docs/design/specs/tests/regression_catalog.md` | 修改（+1 / -1） | 同步更新 `E45` 说明、目标（`22 / 22`）与实测记录 |

### 4.2 第 0 步核对补充逐项落实（`claude-acceptance` `55eef456`）

1. **确认项 1（测试壳不建帧、`curModKey = "<test>"`）**：`gen.ts:660` 逐输入设置 `this.curModKey = modKeyIn(inp.ast, modHead)`，`gen.ts:670` 切到 `"<test>"`；`emitConst`/`emitImplConst` 未发帧钩子；`emitFn` 以 `planKeyOverride?.kind === "BlueprintTestBlock"` 判断测试壳。
2. **确认项 2（Arena 唯一记账点）**：`arena_emit.ts:190-198` 在 `siteCollisions` 回退之后的最终 `elideCheck`/`elideBorrow` 上判定 `fullyElided`；`E45` 用例 `12b` 对可通过程序精确验证 `arenaRtChecks(on) + arenaDynamicElidedHits(on) === arenaRtChecks(off)`。
3. **确认项 3（`targetLoopDepth` 与独立局部性窗口）**：`CounterBucket` 为 `whole` 与 `target` 各自维护独立 8 槽 LRU 窗口与 4 槽流步进表；`LoopFrame.inTarget` 与 `targetLoopDepth` 隔离外层测试循环（`E45` 用例 `11` 实测锁定）。
4. **确认项 4（`modKey` 精确匹配与 `fileModKeys`）**：`gen.ts:585-591` 以 `inp.file` 为键生成 `fileModKeys`；`jenny.ts:515-525` 以与 `inputs[].file` 完全一致的路径取键去重；`E45` 用例 `12b` 实测配对 `arena_cli.jni` + `arena_cli.jn` 经 CLI `--json --profile` 产出非空 `targetInclusive` 并剥离外层 `heap` 噪声。
5. **确认项 5（`exit()` 双重退栈与码点排序）**：`onLoopExit`/`onFnExit` 幂等弹出 `id` 及上方残余帧（`onFnExit` 连带弹出 `loopBase` 之上循环帧）；2b/2d/3a 与 2c `needOuterScope` 的 `profLoopEnter`/`profLoopExit` 严格位于外层 `rt.enter()` 后、`rt.exit()` 前，2c `!needOuterScope` 放在 `for` 紧前。
6. **`profExit` 落点与目标局部 `drop` 归属**：`gen.ts:2709-2711` 置于 `rt.unwindTo`/`rt.stackRestore` 后、`return` 紧前；`E45` 用例 `11` 精确断言 `work_with_local_drop` 的自有局部 `GuardDrop.drop` 计入 `targetInclusive.t1.traffic.userDropHooks === 1`；撤回变异 #2 经显式 `return`/`?`/`raise` 路径精准变红。
7. **零扰动与异常双路径覆盖**：全部 `prof*` 方法不调 `tick`/`tickBudgetOnly`、不推进 `nextId`、不新建资源或作用域；`E45` 用例 `10c` 同时覆盖 `unwindForFaultTeardown`（可恢复 `Fault`）与 `discardScopesAndTempsTo`（`Violation` 与 `StepLimit`）后紧接纯标量测试全零。

---

## 5. 失败关闭防线落点核对（`FC-A2-1`～`FC-A2-8`）

| 编号 | 落点（`文件:行号`） | 核对结论 |
| :-: | :--- | :--- |
| **`FC-A2-1`** | `gen.ts:129,533,550-551,2079,2543,2709,3317-3329`；`arena_emit.ts:112,120-122,191`；`jenny.ts:512` | 关态不消耗 `tmpN`、不增删任何字符；`E45` 用例 `8` 断言 `emitProfileHooks: false` 与默认省略选项逐字节全等（含 `elideArenaChecks: true` 组合） |
| **`FC-A2-2`** | `jrt.ts:1410-1449`（全部 `prof*` 零触碰 `steps`/`nextId`/`res`/`events`）；`profiler.ts` | `E45` 用例 `9` 断言开/关 `emitProfileHooks` 下 `TestOutcome`（除 `profile`）、`events`、`minorEvents`、`leaks`、`stepCount` 与 `rawJrtBudgetSteps` 逐项全等 |
| **`FC-A2-3`** | `gen.ts:660-675,2077-2085,2541-2549,3316-3842`（3 入口 + 11 循环分支） | `loopCtx()` 零钩子发射；全部 11 循环分支成对发 `profLoopEnter`/`profLoopIter`/`profLoopExit`；`E45` 用例 `10a` 锁定 `break` 与带标签跨层 `break` 后同块语句零增 `inLoop*`；撤回变异 #1 / #1b 变红 |
| **`FC-A2-4`** | `jrt.ts:4697,4784`；`profiler.ts:703-708,828-968` | `exit()` 入口 `onScopeExiting` + `finally` `onScopeExited` 自动平衡 `return`/`?`/`raise`；`endTest` 结算并彻底 `resetAll()`；`E45` 用例 `10b`、`10c` 覆盖双异常路径；撤回变异 #2 变红 |
| **`FC-A2-5`** | `profiler.ts:43-46,271-599,620-624,1000-1035,1150-1157,1535-1567`；`run.ts:315-320` | `createdByTarget` 全路径（含 `Vec` 重分配迁移与 `gc`）严格保持、`targetLoopDepth` 隔离外层循环、`target` 独立 8 槽/4 槽窗口；`E45` 用例 `11` 全覆盖；撤回变异 #3 变红 |
| **`FC-A2-6`** | `profiler.ts:243-245,711-740,845-866,920-938,972-990,1183-1274` | 5 处抽象步数统一经 `addAbstractSteps` 收口；直接/互递归去重 `inclusiveSteps`；码点序稳定排序；`E45` 用例 `12a` 断言连续两次运行 `JSON.stringify` 逐字全等 |
| **`FC-A2-7`** | `arena_emit.ts:190-198`（唯一记账点，严格互补 `arena_rt.ts:1059-1066`） | `E45` 用例 `12b` 断言 `arenaDynamicElidedHits > 0` 且 `arenaRtChecks(on) + arenaDynamicElidedHits(on) === arenaRtChecks(off)`（`wholeTest` 与 `targetInclusive` 均成立） |
| **`FC-A2-8`** | `profiler.ts`（零模块级可变状态、零 `src/` 与 `node:*` 导入）；`gen.ts`/`arena_emit.ts` | `E37` `state_guard`（`runtime` 0 项，自检 27/27）与 `E43` `lower_import_guard`（25 文件 0 违规，自检 30/30）全绿 |

---

## 6. 提交态实测与门禁验证（G2 / G4）

以下均为导出副本 / 提交态 `ae277352` 的实测数字：

### 6.1 G2 红灯复现（先写用例跑红）

在未实现 `emitProfileHooks` 时先将 8 组 A2 新用例（`8`、`9`、`10a`、`10b`、`10c`、`11`、`12a`、`12b`，共 `22` 条）写入 `compiler/tests/runtime/profiler_tests.ts`，前置 `jenny check` 全部零诊断通过，于用例 `8` 精准变红：`AssertionError: emitProfileHooks: true 必须注入钩子`。

### 6.2 单项门禁与全量回归（导出副本 `ae277352`）

| 项目 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 类型检查（`E19`） | `cd compiler && npm run typecheck` | `tsc 0 错误` |
| `JrtProfiler` 单测（`E45`） | `cd compiler && node tests/runtime/profiler_tests.ts` | **`22 / 22` 通过**（A1 原 14 条 + A2 新 8 条） |
| 模块级状态守卫（`E37`） | `cd compiler && node tools/state_guard.ts` | `src 16/16`，`runtime 0/0`，规则自检 `27/27` 通过 |
| 导入方向守卫（`E43`） | `cd compiler && node tools/lower_import_guard.ts` | `25` 文件 `0` 违规（白名单 `2/2`），规则自检 `30/30` 通过 |
| Arena 消除差分（`E41`） | 包含于全量 `regress.ts` | `79` 例分歧 `0`，访问点 `150`，消除 ① `31` / ② `13`，碰撞 `0`，E-M1～E-M4 与 CLI 开关全通过 |
| 全量回归（导出副本 `ae277352`） | `cd $D/compiler && node tools/regress.ts` | **`45 / 46` 通过**（`E1`～`E37`、`E39`～`E46` 全绿；仅墙钟耗时守卫 `E38` 因宿主机 2 核并发编排批次负载 `load average 5.47–6.08` 报 `2/3` 超阈值：`opt16 2.65s`、`add500 3.87s`、`meth400 10.73s`；同负载下 `develop` `1182a735` 导出副本 1:1 复现同样 `2/3` 超阈值：`opt16 2.42s`、`add500 3.72s`、`meth400 10.80s`，且本单未改动任何检查器路径） |
| 回归目录一致性 | `cd compiler && node tools/regress.ts --catalog` | **通过**（出处 `314` 个 ID，清单 `314` 个 ID，一致） |
| 补丁普查（`patch_census`） | `python3 docs/tests/patch_census.py compiler <develop>/compiler` | `S=78(+0), F=28(+0), T=9(+0), R=264(+0), W=128(+0), K=47(+2), G=11(+0)`（`K +2` 为 `gen.ts` 新增实例字段 `profTmpN` 与 `curModKey`，均按设计卡与第 0 步确认项 1 引入，零模块级可变状态） |

### 6.3 导出副本撤回变异实测（3 刀 + 1 刀精细化，全红）

在独立导出副本（`git archive ae277352`）上逐项撤回并实跑 `node tests/runtime/profiler_tests.ts`，变异均只作用于导出副本、未污染工作区：

1. **撤回变异 #1（禁用 `emitProfLoopExit`）**：`gen.ts` `emitProfLoopExit` 置空 → 用例 `8` 立即变红：`AssertionError: emitProfileHooks: true 必须发射 profLoopExit`。
2. **撤回变异 #1b（仅删除 `whileStmt` 的 `emitProfLoopExit`）**：绕开用例 `8` 源码串检测 → 用例 `10a` 精准变红：`AssertionError: 普通 break 后同块语句绝不计入 inLoopAbstractSteps`（`actual: 20, expected: 12`）。
3. **撤回变异 #2（删除 `Runtime.exit()` 的 `onScopeExiting`/`onScopeExited`）**：`jrt.ts` `exit()` 移除自动弹帧钩子 → 用例 `10b` 精准变红：`AssertionError: 早退后帧必须弹净，最大调用深度应严格为 2`（`actual: 6, expected: 2`）。
4. **撤回变异 #3（`createdByTarget` 去掉 `this.targetDepth > 0`）**：`profiler.ts` `createdByTarget` 恒为 `true` → 用例 `11` 精准变红：`AssertionError: 外层 heap/Vec 绝不污染 targetInclusive 空间占用`（`actual: 2600, expected: 0`）。

### 6.4 新种子差分模糊实测（`seed=289949000`）

- 批次号段：`[289949000, 289950000)`，已登记于 [`docs/orchestrator/batches/B-20261205-jrt-profiler-a2/fuzz_seeds.json`](../../orchestrator/batches/B-20261205-jrt-profiler-a2/fuzz_seeds.json)（未触碰全局 `docs/tests/fuzz_seeds.json`）。
- 导出副本 `ae277352` 实测（`node tools/fuzz.ts --n 3000 --seed 289949000 --show 0`）：
  - 语料种子 `2705`，变异体 `2007`（跳过 `993`），参考执行累计 `88644` 步；
  - `R5b = 0`；接受 `300`（干净 `218`、未验证 `82`、**健全性缺陷 `0`（内存）/ `0`（类型）**）；拒绝 `1706`；审计缺陷 `1`（种子 `E0345/E0345-P105.jn` 经「去掉类型标注」删去 `: gc? Node`，`jenny check` 已按 `E0311`/`E0312`/`E0345` 拒绝，绕过检查器强跑报 `[GC_AUDIT_MISSED_ROOT]`）。
- **`develop`（`1182a735`）导出副本 1:1 基线对照**：运行同命令 `node tools/fuzz.ts --n 3000 --seed 289949000 --show 5`，产出完全逐字相同的 `88644` 步、变异体 `2007`、接受 `300`（健全性缺陷 `0/0`）、拒绝 `1706` 及同一条 `[GC_AUDIT_MISSED_ROOT]` 审计缺陷 #1。已通过 `node tools/ledger_seq.ts alloc D 1 --task T-20261205-jrt-profiler-a2` 领号并作为基线既有 `🟡 Minor` 登记于 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d384)（**`D384`**），与本单根因完全独立。

---

## 7. 收口汇总与交接

- **本单提交**：
  - `b0d62258`：第 0 步设计卡、触点扫描、`FC-A2-1`～`FC-A2-8` 与 `impact-predict`
  - `55eef456`：独立验收第 0 步核对补充（`claude-acceptance`）
  - `ae277352`：`JrtProfiler` 切片 A2 完整实现与 `E45` 22/22 回归锁（8 个文件）
  - 后续收口提交：本任务日志、交接单完成汇总、批次 `fuzz_seeds.json` 与基线既有缺陷台账 `D384`
- **修复/实现性质**：全部为**根本解决**，零 `TEMP(Txx)` 临时补丁，零 `runtime/` 模块级可变状态。
- **台账更新说明**：本单无交接单点名的既有缺陷条目；因新种子 fuzz 检出基线既有检查器已拒强跑 GC 审计噪声，新增登记 `D384`（`🟡 Minor`）于 `docs/ledger/compiler.md`。
- **已知未做 / 后续承接**：按交接单明确不做切片 B（`tools/std_test.ts`、`check_file.ts` 效应/`@safe` 导出、`benchmarks/std_probes/`），留待后续任务承接；`docs/plan/todo.md` 对应勾选由独立验收通过后统一执行。

---

## 8. 返工轮 R1（补锁 `E45` 3 处、4 刀撤回变异实测与低负载 `46/46` 回归）

针对独立验收报告 [`2026-12-05_jrt_profiler_a2_acceptance.md`](../../tests/2026-12-05_jrt_profiler_a2_acceptance.md) §6 的 5 条返工清单，本轮仅补测试锁，未修改任何编译器/运行时实现代码（`c45ff462`）：

### 8.1 新增 `E45` 用例与变更（`22/22 → 25/25`）

1. **`10d`（补锁 `Runtime.exit()` 入口 `onScopeExiting`，撤回 `V3`）**：构造带用户 `drop` 局部（`StepDrop.drop` 内含循环外算术与 3 轮小循环），并在 `while` 循环内分别以 `return`、`?`、`raise` 三种路径早退；逐一精确断言被打断循环在 `topLoops` 中的 `steps`（`return` `6`、`?` `7`、`raise` `6`）、`StepDrop.drop` 内部循环 `steps`（`10`）以及 `wholeTest.t2.inLoopAbstractSteps` 与 `targetInclusive.t2.inLoopAbstractSteps` 精确值（`16` / `17` / `16`）；同时移除 `10b` 中原先对不分配 `drop` 的空转 `inLoopSemanticAllocs` 断言。
2. **`11b`（补锁测试体 `curModKey = "<test>"`，撤回 `V4`）**：在非空 `targetModKeys = ["a2.test_closure_mod"]` 下，`t_closure_direct` 定义并直接调用测试体闭包，断言 `wholeTest.t2.closureCalls === 1` 而 `targetInclusive.t2.abstractSteps === 0`、`totalCalls === 0`、`closureCalls === 0`；`t_closure_cb` 将同一闭包作为回调传入目标函数 `apply_cb`，断言 `targetInclusive.t2.abstractSteps > 0`、`totalCalls === 2`、`closureCalls === 1`。
3. **`12c`（补锁热点榜次级排序键，撤回 `V6` / `V7`）**：构造 `selfSteps` 严格相等、字典序靠后且后调用但 `inclusiveSteps` 更大的 `fn_z_caller` 对照 `fn_a_leaf`，断言 `idxZ < idxA`；构造 `steps` 同为 `13`、行号更大且后执行但 `trips` 更高（`4 > 2`）的循环对照低 `trips` 循环，断言 `idxHigh < idxLow`。
4. 同步更新 [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) `E45` 行至 `25 / 25`。

### 8.2 返工轮 4 刀撤回变异实测（导出副本 `c45ff462`，全红）

| 刀 | 撤回内容 | 变红断言原文（实测） |
| :-: | :--- | :--- |
| **`V3`** | `compiler/runtime/jrt.ts:4697` 删除 `if (this.prof !== null) this.prof.onScopeExiting(this.scopes.length);` | `AssertionError [ERR_ASSERTION]: return 早退: 被打断循环 steps 不得吸收外层 StepDrop.drop 步数（got=20, dropLoop=10, wholeInLoop=20, targetInLoop=20）`（`20 !== 6`） |
| **`V4`** | `compiler/src/backend/js/gen.ts:680` 删除 `this.curModKey = "<test>";` | `AssertionError [ERR_ASSERTION]: 测试体直接调用闭包不得被归入 targetInclusive.abstractSteps（curModKey 须为 <test>）`（`14 !== 0`） |
| **`V6`** | `compiler/runtime/profiler.ts:734` 删除 `b.trips - a.trips \|\|` | `AssertionError [ERR_ASSERTION]: topLoops 次级排序键 trips↓ 必须让高 trips 循环排在低 trips 循环前（实际 idxHigh=2, idxLow=1）` |
| **`V7`** | `compiler/runtime/profiler.ts:718` 删除 `b.inclusiveSteps - a.inclusiveSteps \|\|` | `AssertionError [ERR_ASSERTION]: topFunctions 次级排序键 inclusiveSteps↓ 必须让 fn_z_caller 排在 fn_a_leaf 前（实际 idxZ=3, idxA=2）` |

### 8.3 低负载 `E38` 与全量回归实测（导出副本 `c45ff462`）

- **单跑 `E38`（`check_perf_guard.ts`）**：`uptime` 实测 `load average: 1.43, 1.88, 3.16` → `ok opt16 0.84 秒（阈值 3 秒）`、`ok add500 1.26 秒（阈值 2 秒）`、`ok meth400 3.73 秒（阈值 5 秒）`，**3 / 3 全部在阈值内**。
- **全量 `regress.ts` + `--catalog`（导出副本 `c45ff462`）**：起始 `load average: 1.51, 1.89, 3.15`，结束 `load average: 2.51, 1.94, 2.59` → **`46 / 46` 项全部通过**（总耗时 `513.3s`，含 `E38` `6.5s` 3/3 通过、`E45` `25 / 25` 通过、`E19` `tsc 0 错误`、`E37` 与 `E43` 全绿）；`regress.ts --catalog` 通过（出处 `314` 个 ID，清单 `314` 个 ID，一致）。
- **修法性质与台账**：全部为**根本解决**（纯测试锁补强，零 `TEMP`），本轮无需新增或修改台账（`D384` 已于首轮登记）。
- **主控预检与 Q2 拍板补记**：`afbef839` 触发主控预检第 1 次重试得 `45 / 46`（仅 `E38` 报 `1/3` 超阈值，`E45` `25/25` 通过），随后因实施线无代码可改返回无新提交触发决策单 `Q2`；用户于 `2026-12-06 01:30` 拍板 `Q2` 选 A 并明确指示“先不用管 E38 了，等任务结束之后另行修复这个测试”。因当前宿主机仍有其他任务运行 `spec_corpus.ts --cross-check --with-cli`（`load average 5.48`），通过 `NEED_HUMAN` 提供 `next_stage: "ACCEPTING"` 直通选项以落实用户 `Q2` 拍板、避免再次在 `E38` 主控预检浪费 ~12 分钟。

---

## 需留意事项（告知）

1. **新登记基线既有台账 `D384`（`🟡 Minor`，`docs/ledger/compiler.md`）**：实施期新种子差分模糊（`seed=289949000`）命中 `E0345/E0345-P105.jn` 经「去掉类型标注」变异后检查器已拒（`E0311`/`E0312`/`E0345`）、`fuzz.ts` 绕过检查器强跑触发 `[GC_AUDIT_MISSED_ROOT]`，在 `develop`（`1182a735`）导出副本 1:1 逐字复现（健全性缺陷 `0/0`），与本单 `JrtProfiler A2` 无关，已按 `ledger_seq.ts alloc D` 领号独立登记待排期。
2. **宿主机并发负载导致 `E38` 墙钟超时波动**：全量 `regress.ts` 中 `E1`～`E37`、`E39`～`E46`（45/46）及 `--catalog`（314/314）全部通过；仅墙钟耗时守卫 `E38`（`check_perf_guard.ts`）因宿主机 2 核并发编排批次负载（`load average 5.47–7.46`）在待验分支与 `develop` 基线两侧均呈现 1:1 同幅超阈值（主控预检第 1 次重试同样 `45/46`、仅 `E38` `1/3` 超阈值；补充 `/usr/bin/time -p` 实测 `meth400` 探针 `HEAD 0ab1c28c` 为 `real 8.24s / user 4.81s / sys 0.35s`，`develop 1182a735` 为 `real 7.72s / user 5.39s / sys 0.36s`，本单 `user` 耗时反而略低于基线且未改动任何检查器代码），建议在低负载窗口复测 `E38` 或直接放行进入独立验收。

## 流程摩擦

1. `compiler/tools/check_perf_guard.ts`（`regress E38`）与 `tools/orchestrator.ts` 并行批执行机制冲突：`E38` 要求在单机 2 核空闲口径下的固定墙钟阈值内通过（`add500 ≤ 2s`、`meth400 ≤ 5s`），且编排器主控预检在 `IMPLEMENTING → ACCEPTING` 间强制要求 `regress.ts` 46/46 全绿，实际多批次（`B-20261205-spec-clean-cutover`、`B-20261205-slice-c-solver`、`B-20261205-jrt-profiler-a2`）在 2 核宿主机上并发跑 `regress.ts` 使 `load average` 达 `5.5–7.5`，连未改动的 `develop`（`1182a735`）都稳定触发 `E38` 失败导致主控预检卡住；因严禁越界修改测试基建，已补充 `HEAD` 与 `develop` 同负载 `/usr/bin/time -p` 对照证据并通过 `NEED_HUMAN`（`RUNTIME_ERROR`）上报请用户裁定放行或错峰重跑。
2. `tools/orchestrator.ts` 主控预检退回与无新提交熔断口径叠加：主控预检因环境瞬时负载波动（`E38`）打回 `IMPLEMENTING` 时，实施线本身无须改代码，若不制造空提交直接回 `PASS` 会触发“实施线声称完成，但没有产生新提交”的 `RUNTIME_ERROR` 熔断（`Q2`），且该自动熔断单默认仅提供回到 `IMPLEMENTING` 的 `resume` 选项而无直接放行到 `ACCEPTING` 的选项；本轮已补记 `Q2` 文档提交并经 `NEED_HUMAN` 提供 `next_stage: "ACCEPTING"` 选项以承接用户“先不用管 E38”的拍板。
