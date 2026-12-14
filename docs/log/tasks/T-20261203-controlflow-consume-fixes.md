# T-20261203-controlflow-consume-fixes：根治 `D359`～`D362`（控制流消费与 `gen.ts` 4 条 🔴 Major）及全 `BcExpr` 消费核对任务日志

- **任务 ID**：`T-20261203-controlflow-consume-fixes`（批次 [`B-20261203-wave3-red-major-cleanup`](../../orchestrator/batches/B-20261203-wave3-red-major-cleanup/plan.md) 第 2 单）
- **交接单**：[`docs/handoff/T-20261203-controlflow-consume-fixes.md`](../../handoff/T-20261203-controlflow-consume-fixes.md)
- **关联规范与台账**：[`core/01 §6`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)（第 4 条解包三分流）、[`core/02 §2.3.1 / §3.1 / §4.1 / §4.3 / §4.7`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)、[`core/03 §3.1 / §3.4`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`next/00 §3.4`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)（`D96`）；关闭 [`D359`](../../ledger/compiler.md#d359)～[`D362`](../../ledger/compiler.md#d362)（4 条 🔴 Major）及连带关闭同入口 [`D363`](../../ledger/compiler.md#d363)（🟡 Minor）；本步全 `BcExpr` 审计新登记外围基线 🔴 Major [`D373`](../../ledger/compiler.md#d373)～[`D375`](../../ledger/compiler.md#d375)
- **工作分支**：`orch/T-20261203-controlflow-consume-fixes`（对照基准 `develop`）
- **基准 `HEAD`**：`b76fa84e`
- **当前阶段**：🔎 自检通过，待独立验收（实现提交 `054f8a1f`，返工轮 1 提交 `2436c445`；第 0 步设计卡 `a2760f6e`，人工裁定 `Q1=A` `ab08243f`）

---

## 第 0 步设计卡（触点核对、全 `BcExpr` 审计与单一架构方案）

### 0.1 基线现状与实测复现（`HEAD` @ `b76fa84e`）

全部第 0 步探针已固化至 [`docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/`](../../design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/README.md)。

1. **`D359`～`D362` 基线复现（[`baseline_extra_major_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn)）**：
   - `node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`：**`check：零诊断通过`（0 错误，0 警告）**；
   - `node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`：**6 项全部违例（0 通过，6 violation）**：
     - `D359a_peek_prop_uaf`（`peek(o?)`）：`[UAF] 堆块 ? 已释放`——`ownership_checker.ts:5147` `case "unwrap"` 仅只读调用 `checkExpr(e.inner)`，而 `gen.ts:4250` 对 `e.inner` 调 `this.gv(e.inner)`（`rt.use(o)` 浅复制）进语句临时释放；
     - `D359b_ret_prop_double_drop`（`return o?`）：`[DOUBLE_DROP] 堆块 ? 被重复释放`——`ownership_checker.ts:2495` 经 `rootPath(o?)` 将拥有绑定 `o` 置 `moved`，但 `gen.ts:4530` `retValue` 仅识别 `IdentExpr`/`SelfExpr`，退回 `gv(PropagateExpr)` 浅复制 `o`，退出时 `o` 与返回值双重释放；
     - `D359c_optchain_result_double_drop`（`r?.n`，`D96` 改写为 `FieldExpr(PropagateExpr(r), n)`）：`[DOUBLE_DROP] 堆块 ? 被重复释放`——`gen.ts:4250` 返回 `{ isPlace: false }` 的浅复制 `Res`，`FieldExpr` 调 `gplace` 将其装入 `rt.tmp` 并在语句末释放，出口再次释放 `r`；同类还有 `r?.val_of()`、`peek_box(r?.p)`、`r?.bump()`、`r?.consume()`、`*(r?)`、`peek(r?[0])` 与 `val d: dyn Show = o?`/`r?` 全部复现 `[DOUBLE_DROP]` / `[UAF]`；
     - `D360_discard_nested_if_read_moved`（嵌套无分号丢弃块尾 `IfExpr`）：`[READ_MOVED] 槽 r1 已移交`——`gen.ts:2680` `block(b, null)` 与 `:2694` `loopBodyStmts` 直接发射 `rt.discard(this.gp(b.tail).code)` 而非 `this.exprStmt(b.tail)`，使内层 `IfExpr` 走产值路径移交并丢弃 `r1`；
     - `D361_val_destruct_temp_uaf`（`val (a, b) = mk_pair()`）：`[UAF] 位置 <临时> 的存储已释放`——`ownership_checker.ts:1760-1839` `checkBind` 未检查跨语句存活的借用绑定 / 视图绑定来自 `Temp_stmt`（同源探针 `val (s, _) = (mk_str().as_str(), one())` 与 `guard mk_opt() is some(a) else` / `guard (mk_str().as_str(), one()) is (s, _) else` 同样 `check` 0 诊断、`run` 报 `[UAF]`）；且 `borrow_cfg/build.ts:490, :1004` 将非消费 `val` 解构宿主（含全通配 `val (_, _) = if ...`）发为普通 `ExprStmt`（`dest = "discard"`），令 `val (a, b) = if true { p1 } else { p2 }` 与 `val (_, _) = if true { p1 } else { p2 }` 绕过 `D342` 消费检查触发 `[UAF]`/`[READ_MOVED]`；
     - `D362_dyn_catch_temp_uaf`（`val d: dyn Show = r catch _ { r2 }`）：`[UAF] 位置 <临时> 的存储已释放`——`gen.ts:4260-4261, :4277` 先经 `rt.use(vr.code)` 将 `r` 浅复制进临时 `$v` 再 `rt.dynOf(rt.unwrap($v))`，令胖指针借用语句临时而非 `r` 的成功槽。
2. **近邻 🟡 Minor `D363` 基线复现（[`d363_shell_heapfn_deref_r3.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn)）**：
   - 基线 `check` 仅报 `1` 错误（顶层 `val f = *p`），`sh`（`val f = if c { *p } else { *q }`）与 `sh_assign`（`f = if c { *p } else { g }`）共 3 处全部漏报 `E0205`——`ownership_checker.ts:2337-2346` 的 `R3` 检查仅剥 `own`，不下探控制流壳臂尾。
3. **全 `BcExpr` 审计新照出的 3 项独立基线 🔴 Major（[`step0_new_majors_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn)）**：
   - 基线 `check`：**`0` 诊断**；基线 `run`：**6 项全部失败（5 violation + 1 leak）**，已通过 `node tools/ledger_seq.ts alloc D 3 --task T-20261203-controlflow-consume-fixes` 领号登记至 [`docs/ledger/compiler.md`](../../ledger/compiler.md)：
     - **`D373`**：`gen.ts:3139, :3144, :3158` `whileStmt` 对 `while mk_opt() is some(a)` / `while mk_opt() is some(own a)` / `while true && (mk(), one()) is (a, _)` 在 `declareMatches` 与循环体之前执行 `rt.tend(m)` 提前销毁临时宿主（且 `IsTestExpr` 漏发 `rt.consumeMatchHost`）→ `[UAF]`；
     - **`D374`**：`gen.ts:4213-4219` + `jrt.ts:4783-4786` `OptChainExpr`（`T?` 可选链）：① `peek_opt(w?.r)` 经 `jrt.optChain` 浅复制 `UniqueMove` 字段 → `[DOUBLE_DROP]`；② `mk_wrap()?.n` 调 `gp` 而非 `gplace` 未将临时宿主挂入 `rt.tmp` → `[LEAK]`；
     - **`D375`**：`gen.ts:2322-2323` `closure` 对带初值的 `own` 捕获 `new heap fn[own x = r]()` 调 `this.gv(c.init)`（`rt.use` 浅复制）而非 `rt.take` → `[DOUBLE_DROP]`。

---

### 0.2 触点扫描、全 `BcExpr` 与 `gen.ts` 1:1 核对表及流水线核查

#### A. 实际检索目录与关键词 / 正则（供验收线同口径复核）

- 检索 1（`PropagateExpr` / `OptChainExpr` / `D96` 全链路）：`git grep -nE 'D96|OptChainExpr|PropagateExpr|case "unwrap"' compiler/src/verify/ compiler/src/core/ compiler/src/backend/js/`
- 检索 2（`gen.ts` 全部丢弃位与块尾发射点）：`git grep -nE 'rt\.discard|\.tail|exprStmt|this\.block\(' compiler/src/backend/js/gen.ts`
- 检索 3（模式解构与控制流语句生产/消费点）：`git grep -nE 'patternBindStmts|case "(ValStmt|GuardStmt|WhileStmt|ForStmt|CatchExpr)"|private (guardStmt|whileStmt|forStmt|retValue|closure)\(' compiler/src/verify/borrow_cfg/build.ts compiler/src/backend/js/gen.ts`
- 检索 4（`jrt.ts` `ResV` 位置读写与传播入口）：`git grep -nE 'k === "res"|unwrap\(|propagate\(|optChain\(|lwrite\(|retBinding\(' compiler/runtime/jrt.ts`

#### B. 全量 20 类 `BcExpr`（及关联 `BcStmt`）与 `gen.ts` 1:1 消费 / 临时寿命核对表

| # | `BcExpr` / `BcStmt` 节点 | 对应 Core AST | 静态消费 / 寿命语义（`ownership_checker`） | `gen.ts` / `jrt.ts` 对应实现 | 核对结论与处置 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `ident` / `self` | `IdentExpr` / `SelfExpr` | 消费位 `copyPlace`；`return` 拥有移交/借用 `E0211`；只读借用 `noteMoved` | `gp` 返 `{ isPlace: true }`；`retValue` 调 `rt.retBinding`；`gv` 调 `rt.use` | ✅ 1:1 对齐 |
| 2 | `literal` / `opaque` | `LiteralExpr` / `NullExpr` / 静态路径 | 无所有权消费；串字面量 `Origin = {Static}` | `{ isPlace: false }`；静态串 `dynOf` 取静态头 | ✅ 1:1 对齐 |
| 3 | `own` | `OwnExpr` / `DropStmt` / 消费模式宿主 | `ownPlace` 置 `moved` + `W0203` 冗余 `own` 空操作 | `rt.take` / `rt.takeDeref` + 清 GC 根，`{ isPlace: false }` | ✅ 1:1 对齐 |
| 4 | `deref` | `UnaryExpr("*")` | `rootPath` 透明；消费位 `copyPlace`；**`D363`**：存储位（含壳臂尾）`*p`（`heap fn`）报 `E0205`；**`D359`**：`*(r?)` 按位置读不误触发 `unwrap` 消费 | `rt.derefPlace(gplace(operand))` 返回 `{ isPlace: true }` | 🔧 **本单修 `D359`（`*(r?)` 路径透明）+ 连带修 `D363`** |
| 5 | `field` (`optional: false`) | `FieldExpr`（含 `D96` 改写的 `r?.n` / `r?.m()`） | `rootPath` 透明；只读位按位置读（`notePlaceFailEdges`），值位 `copyPlace` | `rt.subLoc(gplace(target), fk)` 返回 `{ isPlace: true }`；依赖 `PropagateExpr` 返回 `isPlace: true` | 🔧 **本单修 `D359`（`PropagateExpr` 就地 `unwrapLoc` 使 `r?.n` / `r?.p` / `r?.m()` 零复制）** |
| 6 | `field` (`optional: true`) | `OptChainExpr`（`T?` 可选链） | 值位 `val x = w?.r` 走 `copyPlace` 报 `E0211`；只读实参 `peek_opt(w?.r)` 未拦 | `gen.ts:4214` 调 `gp`（漏托管临时宿主→`[LEAK]`）；`jrt.optChain` 调 `use(subLoc)` 浅复制 `UniqueMove`（→`[DOUBLE_DROP]`） | 🆕 **新登记独立 🔴 Major `D374`**（本单不扩） |
| 7 | `index` | `IndexExpr` | 算符/区间走 `checkExpr`；单元素值位 `copyPlace`/`copyTempSliceIndex`；**`D359`**：`r?[0]` 目标为路径时按位置读不误触发 `unwrap` 消费 | `rt.index(gplace(target), ...)` 返回 `{ isPlace: true }`；依赖 `PropagateExpr` `unwrapLoc` | 🔧 **本单修 `D359`（`r?[0]` 路径透明 + `unwrapLoc`）** |
| 8 | `unwrap`（`PropagateExpr`） | `PropagateExpr`（`o?` / `r?`） | 直接产值/实参位 `o?` 漏检 `UniqueMove` 消费（`D359a`）；`return o?` 已对拥有绑定 `markMoved`、借用报 `E0211`；`val d: dyn = o?` 借用擦除 | `gen.ts:4250` 恒 `gv(e.inner)` 复制并返回 `{ isPlace: false }`；`retValue` 未识别 `PropagateExpr` 退回 `rt.use` | 🔧 **本单核心修复 `D359`** |
| 9 | `unwrap`（`AwaitExpr`） | `AwaitExpr`（deferred `E0109`） | 仅检 `noteAwaitWithGuards` | deferred | ✅ 门禁拦截，不动 |
| 10 | `call` | `CallExpr`（含管道、方法、变体构造） | `checkCall` / `checkReceiver` / `checkArg`；`r?.m()` 走 `checkReceiver` 不调 `checkExpr(unwrap)` | `gplace` 取接收者（`r?.m()` 受益于 `unwrapLoc`）；`mut self` 含 `self = ...` 写 `ResV` 需 `jrt.lwrite` 支持 `last === "0"` | 🔧 **本单随 `D359` 补 `jrt.lwrite` `ResV` 分支** |
| 11 | `closure` | `ClosureExpr`（栈闭包 & `new heap fn`） | 捕获清单 `own x = init` 对具名位置 `ownPlace` 置 `moved` | `gen.ts:2323` `c.mode === "own" && c.init !== null` 误调 `this.gv(c.init)` 浅复制 → `[DOUBLE_DROP]` | 🆕 **新登记独立 🔴 Major `D375`**（本单不扩） |
| 12 | `struct` / `alloc` / `arrlit` / `seq(tuple)` | 结构体 / 变体 / `new heap` / 数组 / 元组字面量 | `evalSiblings` 调 `consumeInit`；内嵌壳与 `o?` 字段已全部拦截（实测 `M9`/`R5`～`R8` 均精确报 `E0211`） | `held(gv(...))` 构造事务 | ✅ 1:1 对齐 |
| 13 | `stackalloc` | `new stack [n]T { fill: v }` | `fill` 限 `TrivialCopy` | `rt.stackAlloc` | ✅ 1:1 对齐 |
| 14 | `branch`（`IfExpr` / `MatchExpr` / `SpinExpr`） | `IfExpr` / `MatchExpr` / `SpinExpr` | `D342` 已收口值位/返回位；丢弃位不消费 | `gen.ts:2680,2694` `block(b, null)` / `loopBodyStmts` 调 `rt.discard(gp(b.tail))` 错走产值路径 | 🔧 **本单核心修复 `D360`** |
| 15 | `branch`（`CatchExpr`，`valueFromCond`） | `CatchExpr` | `D342`（`Q1=A`）已收口消费；`ToDyn` 放行借用并追踪 `Origin = PlaceRoot(r) ∪ Origin(r2)` | `gen.ts:4260-4261,4277` 对 `leafDyn(e.inner)` 误经 `rt.use` 复制进临时再 `dynOf` → `[UAF]`；`:4272` 表达式臂用 `retValue` 而非 `armTail` | 🔧 **本单核心修复 `D362`** |
| 16 | `seq("??")` / `coalesce` | `a ?? b` / `o ?? return/break/continue` | `D342` 已收口消费与短路 `phiMoved`；`ToDyn` 放行借用 | `gen.ts:4752` 已就地 `rt.dynOf(l)` 擦除（`P15_dyn_qq` 实测通过） | ✅ 1:1 对齐 |
| 17 | `loop`（`WhileStmt`） | `WhileStmt`（含 `while is` / `while &&`） | `while` 条件模式借用绑定在循环体内有效，无跨语句逃逸 | `gen.ts:3139,3158` 在 `declareMatches` 与 `loopBodyStmts` 前调 `rt.tend(m)` 销毁临时宿主（且漏 `consumeMatchHost`）→ `[UAF]` | 🆕 **新登记独立 🔴 Major `D373`**（本单不扩） |
| 18 | `loop`（`ForStmt`） | `ForStmt`（含 `for own`、临时宿主 `for x in mk_vec()`） | 迭代源按 `"value"` 求值（`for x in if c { v1 } else { v2 }` 已报 `E0211`）；临时宿主合法延寿（`core/03 §3.4` P-23） | `forStmt` 将临时宿主托管至循环外层作用域（`P6_for_temp` 实测通过） | ✅ 1:1 对齐 |
| 19 | `unscopedOwn` | 非作用域 `is own` | 恒报 `E0211` | 检查期已拦 | ✅ 1:1 对齐 |
| 20 | `BcStmt`：`ValStmt` 解构 & `GuardStmt` `is` | `val (a, b) = ...` / `val H { ... } = ...` / `guard ... is ... else` | ① `build.ts:490,1004` 非消费 `val` 解构宿主发成 `discard` 绕过 `D342`；② `checkBind` 未对跨语句存活的借用/视图绑定拦 `Temp_stmt`（`E0207`） | `gen.ts:2705-2721`、`3589-3606` 在语句末 `rt.tend(m)` 销毁临时宿主，绑定存活至块末 → `[UAF]` | 🔧 **本单核心修复 `D361`（含同源 `guard is` 临时借用/视图）** |

#### C. 流水线逐阶段核对（对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1）

- **前端 / Core 去糖 / Resolver / `decl_check`**：零改动，不新增 Core AST 字段，无 `NON_CHILD_KEYS` 或浅拷贝丢键风险；
- **`verify/borrow_cfg/`（`ir.ts`、`build.ts`）**：仅在 `BcStmt` 的 `expr` 变体增可选布尔字段 `produced?: true`（标记非消费 `val` 解构宿主按 `"value"` 求值）与在 `bind` 变体增可选布尔字段 `outlivesStmt?: true`（标记 `val` 解构与 `guard is` 绑定存活超本语句）。零平行状态表，零模块级可变状态；
- **`verify/ownership_checker.ts`**：不新增模块级可变状态（`E37` `state_guard` 登记数不变），不新增旁注表或侧信道字段（`patch_census` `T`/`K`/`W` 预期净增 `0`）；仅收敛消费/借用/R3 判定于唯一入口；
- **`verify/effect_inferencer.ts`**：零改动；`D359` `copyPlace(e)` 仍经 `notePlaceFailEdges` 记录 `?` 出口析构点，不破坏 `D133`；
- **`backend/js/gen.ts` 与 `runtime/jrt.ts`**：抽出唯一原语 `jrt.unwrapLoc(l, site)` 同时服务 `D359`（`PropagateExpr` 位置保活）与 `D362`（`CatchExpr` 栈 `dyn` 就地擦除），补 `jrt.propagate` 位置路径所有权与 `jrt.lwrite` `ResV` 整值覆写；`gen.ts` `block(b, null)` / `loopBodyStmts` 收敛至唯一丢弃入口 `exprStmt(b.tail)`；不新增任何平行状态表或旁注表。

---

### 0.3 改什么 / 不改什么

#### 改什么（全部为“根本”修法：单一原语与唯一入口，零补丁/零临时措施）

1. **`D359`（`PropagateExpr` 前后端 1:1 对齐）**：
   - **`compiler/runtime/jrt.ts`**：
     - 新增 `unwrapLoc(l: Loc, site: string): Loc`：读 `lread(l, site)`，若为 `ResV`（`T ! E`）返回 `this.subLoc(l, "0")`，否则（非空 `T?`）返回原 `l`（零复制、零临时）；
     - 修正 `propagate(v0, fallible, site)`：当 `isLoc(v0)` 且非 `null` 时，若为拥有根槽且非 `trivial` 则 `this.take(v0, site)` 移交，否则 `this.copy(v, site)`（堵死错误路径 `String` / `AnyError` 双重释放）；
     - 补齐 `lwrite(l, v, site)` 对 `dhost.k === "res" && last === "0"` 的原位覆写分支（对齐 `field` / `moveField` 的 `ResV` 处理，使 `r?.replace_self()` 健全）。
   - **`compiler/src/backend/js/gen.ts`**：
     - `gpPlain` `case "PropagateExpr"`（`:4249`）：改用 `const vr = this.gp(e.inner)`，保留 `vr.isPlace`；`isFail` 路径走 `rt.propagate` + `emitFnExitUnwind`；成功路径若 `vr.isPlace` 返回 `{ code: this.tmp(\`rt.unwrapLoc(${v}, ${st})\`), isPlace: true }`，否则返回 `{ code: this.tmp(\`rt.unwrap(${v}, ${st})\`), isPlace: false }`；
     - `retValue`（`:4527`）：识别 `PropagateExpr` 包裹 `IdentExpr`/`SelfExpr`（且在作用域内），先经 `rt.retBinding(pc, st)` 移交（并同步清 GC 影子帧/复合根）再跑 `isFail`/`propagate`/`unwrap`，对齐 `checkReturnConsume` 对拥有绑定的 `markMoved`。
   - **`compiler/src/verify/ownership_checker.ts`**：
     - `checkExpr` `case "unwrap"`（`:5147`）：对非 `await`、非 `ToDyn` 且 `this.rootPath(e.inner) !== null` 的直接解包（如 `peek(o?)`、`o?;`、`match o?`），调 `this.copyPlace(e)` 统一按消费位校验（`UniqueMove` / 无约束泛型 `T` 报 `E0211`，经 `gc` 报 `E0208`，同时由 `notePlaceFailEdges` 保留 `D133` 失败出口记录）；
     - `checkExpr` `case "deref"`（`:5156`）与 `case "index"`（`:5126`）：当为合法位置投影（`*(r?)`、`r?[0]` 非区间非算符）且 `rootPath` 非空时，仿 `case "field"` 走位置只读（`notePlaceFailEdges` + `noteMoved` + `exclusivePlace`，其中 `deref` 的 `noteMoved` 沿用 `e.inner.span` 保持既有 `E0201-N51` 诊断列号完全不变），既保护 `r?.n` / `r?.m()` / `*(r?)` / `r?[0]` 借用，又封死直接 `o?` 消费漏洞。
2. **`D360`（`gen.ts` 全部丢弃块尾统一归口 `exprStmt`）**：
   - `gen.ts:2680`（`block(b, null)`）与 `:2694`（`loopBodyStmts`）均改为 `this.exprStmt(b.tail)`，覆盖所有 `block(..., null)` 调用方（嵌套 `if`/`match`、`void` 函数体、`while`/`for` 循环体、`mask`/`uncheck`/`rcheck`、`guard else`）。
3. **`D361`（`val` 解构壳宿主消费校验 + 跨语句借用/视图 `Temp_stmt` 封锁，含同源 `guard is`）**：
   - **`compiler/src/verify/borrow_cfg/ir.ts` & `build.ts`**：
     - `patternBindStmts`（`:490`）与 `ValStmt` 空绑定分支（`:1004`）发 `{ kind: "expr", expr, produced: true, span }`，使非消费 `val` 解构与全通配 `val (_, _) = ...` 的宿主按 `"value"`（对齐 `MatchExpr`）求值，彻底封死壳宿主绕过 `D342`；
     - `ValStmt` 解构与 `GuardStmt` 延续绑定（`:1122`）均标注 `outlivesStmt: true`；
   - **`compiler/src/verify/ownership_checker.ts`**：
     - `checkStmtBody` `case "expr"`（`:1721`）：当 `tailDest === undefined && st.produced === true` 时调 `this.checkExpr(st.expr, "value")`；
     - `checkBind`（`:1811`）：对 `st.borrow === "borrow" && st.outlivesStmt === true`，严格落实 `core/02 §4.7` + `core/03 §3.4`：
       - 若 `storage === "unique"` 且 `this.placeRootsOrTemp(st.host)` 含 `"temp"` → 报 `E0207`（引导先绑定局部或写 `own`）；
       - 若 `this.isViewTy(ty)` 且 `origin` 含 `"temp"` → 报 `E0207`（同步闭合 `val (s, _) = (mk_str().as_str(), one())` 与 `guard` 视图临时 `[UAF]`）。
4. **`D362`（`CatchExpr` 栈 `dyn` 擦除就地借用 `r` 成功槽）**：
   - **`compiler/src/backend/js/gen.ts`**：
     - `gpPlain` `case "CatchExpr"`（`:4258-4281`）：当 `this.leafDyn(e.inner) !== null && vr.isPlace` 时，不经 `rt.use` 复制，直接保留 `vr.code`（`Loc`）：失败侧 `e.binder` 经 `rt.copy(rt.unwrap(v, st), st)` 取错误值，成功侧发 `rt.dynOf(rt.unwrapLoc(v, st), st, ...)` 就地借用 `r` 的成功槽（与 `??` 的 `gen.ts:4752` 及 `P-25 DO-1` 100% 同构）；
     - 同时 `:4272` 表达式形态 `catch` 臂由 `this.retValue(e.body)` 改为 `this.armTail(e.body)`，与块形态 `catch` 臂完全对齐。
5. **连带修复项——`D363`（控制流壳臂尾 `*p` `heap fn` 绕过 `R3` `E0205`，满足 SOP §4.3 全部 4 项门槛）**：
   - ① 同触点：`ownership_checker.ts:2335` `consumeInitBody`；② 规范明文：`core/02 §2.3.1` 第 6 条（P-28 附录 C `R3`），零争议；③ 小改动：约 20 行递归助手 `checkStoredHeapFnDeref`（沿 `own`/`branch`（含 `valueFromCond`）/`seq("??")`/`coalesce` 下探，仅作用于存储位不误伤调用实参 `call_it(if c { *p } else { *q })`）+ 2～3 条 `E0205` 语料；④ 边界可控：已完整写入 `impact-predict` 与防线 `FC-10`。
6. **测试、台账与批次 Fuzz 种子（IMPLEMENTING 阶段）**：
   - 补齐 `spec_corpus/{E0211,E0207,E0205}` 独立单文件正反例（逐子分支一文件，满足 SOP §5 G2 ②）；
   - 补齐 `compiler/tests/runtime/ownership_tests.ts` / `exec_tests.ts` 运行回归（内置 `jenny check` 零诊断前置校验，断言真实结果且 0 违例 0 泄漏）；
   - 更新 `docs/ledger/compiler.md` 中 `D359`～`D363` 为“已修，待验收线关闭”；
   - 在批次表 `docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json` 追加分配本批次首个未用种子 **`675988006`**（不改全局 `docs/tests/fuzz_seeds.json`），跑常规档、`--gc-audit=stress` 档与 `--gc-fault` 档。

#### 不改什么

- 不改任何语言规范卷、四大真值源或生成物；
- 不碰切片模型（`!ro`/`!ef`/`D367`，归 `P-38`）；
- 不碰 `jrt.ts` 故障拆除链（已由第 1 单 `T-20261203-jrt-fault-teardown-fixes` 收口）；
- 本步全 `BcExpr` 审计新照出的 3 条独立基线 🔴 Major——**`D373`**（`whileStmt` 模式条件提前 `rt.tend` 致 `[UAF]`）、**`D374`**（`T?` `OptChainExpr` 浅复制 `UniqueMove` 致 `[DOUBLE_DROP]` + 临时宿主 `[LEAK]`）、**`D375`**（`heap fn[own x = r]` 走 `rt.use` 复制致 `[DOUBLE_DROP]`）——均属独立根因，不扩单纳入，已领号入账并固化复现探针呈报高优排期。

---

### 0.4 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线目标 | AST / `BcExpr` / 后端消费点 | 失败关闭行为 |
| :-: | :--- | :--- | :--- |
| **FC-1** | 直接 `o?`/`r?` 消费位零漏报 | `checkExpr` `case "unwrap"`（`e.await !== true && toDyn(e) === null && rootPath(e.inner) !== null`）覆盖 `peek(o?)`、`o?;`、`match o?` 等全部非投影入口 | 经 `copyPlace(e)` 拦截 `UniqueMove`/无约束 `T` 报 `E0211`（`gc` 报 `E0208`），不滑进只读 `checkExpr`；`notePlaceFailEdges` 保持 `D133` 失败出口记账 |
| **FC-2** | `return o?` 前后端所有权对齐 | `checkReturnConsume` + `gen.ts` `retValue`（`PropagateExpr(IdentExpr/SelfExpr)`） | 借用/非拥有绑定静态报 `E0211`；拥有绑定静态 `markMoved` 且 `gen.ts` 同步 `rt.retBinding` 移交 + 清 GC 根，0 `[DOUBLE_DROP]` |
| **FC-3** | `PropagateExpr` 位置保活与错误路径零双释 | `jrt.unwrapLoc` + `jrt.propagate` + `jrt.lwrite(ResV)` + `gen.ts` `PropagateExpr` | `vr.isPlace` 时返回 `{ isPlace: true }` 指向原槽/`subLoc("0")`，`r?.n`/`r?.p`/`r?.m()`/`r?.mut_m()`/`r?.own_m()`/`*(r?)`/`r?[0]`/`val d: dyn = o?` 零临时零复制；错误路径拥有根 `take`、非拥有 `copy`，`String`/`AnyError` 0 `[UAF]`/`[DOUBLE_DROP]` |
| **FC-4** | `deref` / `index` 位置投影不误伤 `*(r?)` / `r?[0]` | `checkExpr` `case "deref"` 与 `case "index"`（非区间非算符且 `rootPath !== null`） | 按位置只读（`notePlaceFailEdges` + `noteMoved` + `exclusivePlace`），不误触发 `unwrap` 消费；`deref` 用 `e.inner.span` 保持诊断列号稳定 |
| **FC-5** | 全部丢弃块尾统一 `out = null` | `gen.ts` `block(b, null)`（`:2680`）与 `loopBodyStmts`（`:2694`） | 全部改走 `this.exprStmt(b.tail)`，多层嵌套无分号丢弃 `if`/`match`/循环体尾永不误入产值路径移交局部绑定 |
| **FC-6** | 非消费与通配 `val` 解构壳宿主消费防线 | `build.ts:490`（`patternBindStmts`）与 `:1004`（`binds.length === 0`）+ `checkStmtBody` `st.produced === true` | 宿主统一以 `checkExpr(st.expr, "value")` 求值，封死 `val (a, b) = if c { p1 } else { p2 }` 与 `val (_, _) = if c { p1 } else { p2 }` 绕过 `D342`，且不误伤具名借用宿主 `val (a, b) = pair` |
| **FC-7** | 跨语句模式借用绑定禁借 `Temp_stmt` | `build.ts` `ValStmt` 解构 + `GuardStmt` `trueStmts` 标 `outlivesStmt: true` + `checkBind` | `st.borrow === "borrow" && st.outlivesStmt === true` 时：`UniqueMove` 绑定若 `placeRootsOrTemp(host)` 含 `"temp"` 报 `E0207`；视图绑定若 `origin` 含 `"temp"` 报 `E0207`；`own` 绑定与 `TrivialCopy`/`SharedValue` 不误伤 |
| **FC-8** | `CatchExpr` 栈 `dyn` 就地借用零临时 | `gen.ts` `CatchExpr`（`inPlaceDyn = leafDyn(e.inner) !== null && vr.isPlace`）+ 表达式臂 `armTail` | 位置成功边经 `rt.dynOf(rt.unwrapLoc(v, st))` 就地借用 `r` 成功槽（零临时零 `[UAF]`），失败侧 `binder` 经 `rt.copy` 取错误值；右值源（`mk_res() catch _ { r2 }`）静态仍报 `E0207` |
| **FC-9** | `D363` 壳臂尾 `*p`（`heap fn`）存储逃逸防线 | `ownership_checker.ts` `consumeInitBody` → `checkStoredHeapFnDeref` | 沿 `own` / `branch`（含 `valueFromCond`） / `seq("??")` / `coalesce` 递归检查臂尾，命中 `deref` 指向 `heap fn` 必报 `E0205`；不拦截调用实参位 `call_it(if c { *p } else { *q })` |
| **FC-10** | 不新增模块级可变状态与平行表 | 全修改文件 | `E37` `state_guard` 登记不变，`patch_census` `T`/`K`/`W` 净增 `0` |
| **FC-11** | `D133` `DropEff` 零回退 | `E0204` 语料与带 `drop` 钩子 `o?`/`r?.n`/`catch` 组合 | `?` 失败边经 `notePlaceFailEdges` / `noteExitEdge` 维持原记账，无 `E0204` 误报/漏报 |

---

### 0.5 导出副本原型改动摘要与实测数据

> 原型仅在 `git archive HEAD` 临时导出副本上验证后删除，**本步未提交任何编译器代码**。

- **原型改动摘要（5 个文件，总改动约 100 行）**：
  1. `compiler/runtime/jrt.ts`：新增 `unwrapLoc`（`ResV → subLoc(l, "0")`，非空 `T? → l`）；`propagate` 对 `Loc` 补拥有 `take`/非拥有 `copy`；`lwrite` 补 `ResV` `last === "0"` 分支；
  2. `compiler/src/backend/js/gen.ts`：`block(b, null)` 与 `loopBodyStmts` 改调 `this.exprStmt(b.tail)`；`PropagateExpr` 保留 `vr.isPlace` 走 `rt.unwrapLoc`；`retValue` 支持 `PropagateExpr(IdentExpr/SelfExpr)` 经 `rt.retBinding` 真移交并清 GC 根；`CatchExpr` 对 `leafDyn(e.inner) && vr.isPlace` 走 `rt.unwrapLoc` 就地擦除并将表达式臂改走 `armTail`；
  3. `compiler/src/verify/borrow_cfg/ir.ts` & `build.ts`：`BcStmt` 增 `produced?: true` 与 `outlivesStmt?: true`，`patternBindStmts` / `ValStmt` 空绑定 / `GuardStmt` 接入；
  4. `compiler/src/verify/ownership_checker.ts`：`checkStmtBody` 处理 `st.produced`；`checkBind` 对 `outlivesStmt` 借用/视图绑定拦截 `temp` 报 `E0207`；`checkExpr` `unwrap` 直接位置解包调 `copyPlace`，`deref`/`index` 路径投影走只读位置；`consumeInitBody` 抽出 `checkStoredHeapFnDeref` 闭合 `D363`。
- **导出副本实测结果**：
  - `npm run typecheck`（`tsc -p .`）：**0 错误**；
  - `baseline_extra_major_repro.jn` `check`：精确产出 **3 条错误**（`D359a` 2 条 `E0211` + `D361` 1 条 `E0207`）；
  - `d363_shell_heapfn_deref_r3.jn` `check`：精确产出 **4 条 `E0205`**（`top` + `sh` 两臂 + `sh_assign`）；
  - [`step0_proto_pos_run.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_proto_pos_run.jn)（8 组正例含 `D359a/b/c`、`D359_err_str_read`、`D360`、`D361`、`D362`、`o?`/`r?` `dyn` 擦除）：`check` 0 诊断，**`run` 8/8 通过（0 违例、0 泄漏）**；
  - 靶向语料与运行套件：`spec_corpus --only E0211` **130/130**、`E0207` **115/115**、`E0205` **11/11**、`E0204` **98/98**（全部 `gap 0` / `known 0`），`ownership_tests.ts` **18/18 通过**；
  - **全仓 `impact_scan.ts` 实测（7,800 个 `.jn`/`.jni` 文件，耗时 77.2s）**：
    - `相同 7797`；**`新增拒绝 1`**（仅 [`baseline_extra_major_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn)，`0→3` 错误：`D359a` + `D361`）；**`新增接受 0`**；**`其他诊断变化 2`**（[`d363_shell_heapfn_deref_r3.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn) `1→4` 条 `E0205`，及原型 `deref` 传 `e.span` 导致的 `E0201-N51.jn` 列号 `31:24→31:23`——实施时按 `FC-4` 传 `e.inner.span` 后 `E0201-N51.jn` 归零无变化）。

---

### 0.6 探针维度、四刀撤回变异与批次 Fuzz 种子规划

- **正交测试维度**：
  - `D359`：`o?` / `r?` / `(own o)?` / `r?.n` / `r?.p` / `r?.m()` / `r?.mut_m()` / `r?.replace_self()` / `r?.own_m()` / `*(r?)` / `r?[0]` × 位置（只读实参、`val`、`return`、丢弃位、栈 `dyn`、嵌套壳）× 所有权来源（本地拥有 / 只读形参 / 借用绑定）× 类型类（`UniqueMove` / 无约束泛型 `T` / `TrivialCopy` / `SharedValue` / 错误载荷 `String` & `AnyError`）× `D133` 自定义 `drop`；
  - `D360`：2～3 层嵌套无分号丢弃 `if`/`match`/循环体尾/`void` 函数尾/`rcheck` 块尾，断言外层 `UniqueMove` 绑定存活无 `[READ_MOVED]`；
  - `D361`：壳宿主解构（`val (a, b) = if ...` / `val (_, _) = if ...`）× 临时宿主解构（`val (a, b) = mk_pair()` / `val H { v, n } = mk_h()` / `val (s, _) = (mk_str().as_str(), one())` / `guard mk_opt() is some(a) else` / `guard (mk_str().as_str(), one()) is (s, _) else`）× 合法对照（`val (own a, b) = mk_pair()`、`val tmp = mk_pair(); val (a, b) = tmp`、`TrivialCopy`/`SharedValue` 临时解构、`guard mk_opt() is some(own a) else`）；
  - `D362`：`val d: dyn Show = r catch _ { r2 }`（ok / err 路径、块形态与表达式形态、`mut dyn`、`return d` 仍报 `E0207`、覆写 `r` 仍报 `E0202`、临时 `mk_res() catch _ { r2 }` 仍报 `E0207`）；
  - `D363`：`if` / `match` / `??` / `catch` 臂尾 `*p`（`heap fn`）进入 `val` / 赋值 / 字段均报 `E0205`，调用实参 `call_it(if c { *p } else { *q })` 仍合法。
- **G4 四刀撤回变异（导出副本上执行，每刀必红）**：
  - **M1（`D359`）**：撤回 `checkExpr` `unwrap` 消费检查或 `gen.ts` `PropagateExpr`/`retValue` 修复 → 对应 `E0211` 语料或 `run` 回归变红；
  - **M2（`D360`）**：将 `block(b, null)` 改回 `rt.discard(this.gp(b.tail).code)` → 嵌套无分号丢弃壳 `run` 用例报 `[READ_MOVED]` 变红；
  - **M3（`D361`）**：撤回 `build.ts` `produced: true` 或 `checkBind` `outlivesStmt` `E0207` 检查 → 对应 `E0211`/`E0207` 语料变红；
  - **M4（`D362`）**：撤回 `CatchExpr` `inPlaceDyn` + `unwrapLoc` 修复 → `val d: dyn Show = r catch _ { r2 }` `run` 用例报 `[UAF]` 变红。
- **批次 Fuzz 种子规划（规则 4b）**：
  - 批次号段 `[675988000, 675989000)`，[`docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json`](../../orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json) 已用 `675988000`～`675988005`；
  - 经核对全局 `docs/tests/fuzz_seeds.json` 确认 **`675988006`** 未被占用（`grep -c` 为 `0`）；实施阶段往该批次 `fuzz_seeds.json` 的 `allocations` 末尾追加 `675988006`（`phase: "IMPLEMENTING"`），严禁修改全局 `docs/tests/fuzz_seeds.json`，跑常规档、`--gc-audit=stress` 档与 `--gc-fault` 档（各 `--n 3000`）。

---

### 0.7 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn"
  ]
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`D361` 临时宿主 `val` 借用解构采用静态报 `E0207`（而非延长临时寿命）**：
   - **依据**：[`core/02 §4.7`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（借用区间表第 420 行）明确定义 `Temp_stmt` 在当前语句出口析构；[`core/03 §3.4`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)（第 186～188 行）仅对 `for` 迭代头给予延寿豁免（P-23），其余语句级临时进入跨语句绑定一律报 `E0207`；[`core/02 §4.3`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（第 341 行）明确 `val` 解构借用绑定“与局部视图同寿”。静态报 `E0207` 是唯一**零规范变更**方案（同时无缝覆盖 `val (s, _) = (mk_str().as_str(), one())` 内层子临时场景，且 7,800 文件全仓实扫除复现探针本身外 0 既有文件受影响）；若改做隐式延寿将改变自定义 `drop` 析构时序与 `D133` `DropEff`，需走规范变更提案。请核对线确认按现行规范报 `E0207` 执行（若核对线认为需由用户二选一，请直接转 `NEED_HUMAN`）。
2. **`D362` `CatchExpr` 栈 `dyn` 擦除采用 `gen.ts` 经 `rt.unwrapLoc` 就地零临时借用 `r` 成功槽**：
   - **依据**：[`core/03 §3.1`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 第 2 条（`P-25 DO-1`）统一定义栈 `dyn` 擦除公式 $\text{Origin}(\text{dyn}(x)) = \text{PlaceRoot}(x) \cup \text{Origin}(x)$；`core/ast.ts:1139` `shellOf(CatchExpr)` 已将 `e.inner` 纳入壳臂；`gen.ts:4752` 对 `??` 已落实同构就地擦除（`P15_dyn_qq` 基线即通过）；`jrt.ts` 对 `ResV` 已有原位子位置 `subLoc(l, "0")`（与 C99 标签联合 `&r.ok` 同构）；`ownership_checker` 已正确记录 `Origin(d) = {local:r, local:r2}` 并冻结 `r`/`r2`。复用 `D359` 同一原语 `rt.unwrapLoc` 即可 0 新增拒绝、0 规范变更根治 `D362`（同时同步修复 `val d: dyn Show = o?`/`r?`）。请核对线确认（如判断需静态拒 `E0207` 裁定，请转 `NEED_HUMAN`）。
3. **同源合并 `guard ... is ... else` 临时宿主借用/视图 `E0207` 检查**：
   - **依据**：`GuardStmt` 与 `ValStmt` 解构是 `build.ts` 中仅有的两处把 `borrow: "borrow"` 绑定直接注入外层块的产生点，基线实测 `guard mk_opt() is some(a) else` 与 `guard (mk_str().as_str(), one()) is (s, _) else` 均触发同源 `[UAF]`；统一通过 `BcStmt.bind.outlivesStmt` 单点收口，7,800 文件全仓实扫 0 既有文件受影响。
4. **按 SOP §4.3 连带纳入同入口 🟡 Minor `D363`**：
   - **依据**：交接单 §0 明确指示第 0 步确认是否挂入 `D363`；实核满足 SOP §4.3 全部 4 项门槛（同入口 `consumeInitBody`、规范明文 `core/02 §2.3.1` 第 6 条、约 20 行 + 2～3 语料、全仓实扫仅 `d363_shell_heapfn_deref_r3.jn` 按预期从 1 增至 4 条 `E0205`）。
5. **`D359` `checkExpr` 对 `deref`/`index` 路径投影保持透明及 `E0201-N51.jn` 列号保真**：
   - **依据**：`*(r?)`、`r?[0]` 与 `r?.n`/`r?.m()` 同属经 `PropagateExpr` 借用内层成员/元素（`rootPath` 已对 `unwrap` 透明）；`case "deref"` 调 `noteMoved(dpath, e.inner.span)` 可与基线 `E0201-N51.jn`（`31:24`）保持 0 差分。

---

## 实施阶段（IMPLEMENTING）

### 1. 做了什么（核心实现提交 `054f8a1f`）

所有 5 项修复均为**根本解决**（无临时补丁，无需退役计划）：

| 问题 | 修法性质 | 变更文件与精确机制 |
| :--- | :---: | :--- |
| **`D359`**（`PropagateExpr` 消费检查、`D96` 链式借用、`return o?` 与只读形参错误路径） | **根本** | 1. [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L5161-L5220)：`checkExpr` `case "unwrap"` 对非 `await`、非栈 `dyn` 擦除的直接位置解包走 `this.copyPlace(e)`（执行 `UniqueMove` → `E0211`、`TrivialCopy`/`SharedValue` 放行、D133 失败边析构记录）；`case "deref"`（保留 `noteMoved(dpath, e.inner.span)` 确保 `E0201-N51.jn` 0 差分）与 `case "index"` 对路径目标按只读位置放行，使 `*(r?)`、`r?[0]` 与 `r?.n`/`r?.m()` 保持投影透明。<br>2. [`gen.ts`](../../../compiler/src/backend/js/gen.ts#L4249-L4259) 与 [`retValue`](../../../compiler/src/backend/js/gen.ts#L4532-L4565)：`PropagateExpr` 对位置实参返回 `{ code: rt.unwrapLoc(v, st), isPlace: true }`，消除浅复制临时；`retValue` 对 `PropagateExpr(IdentExpr/SelfExpr)` 经 `rt.retBinding` 移交拥有局部并同步解除 GC 影子根 / 复合根，再判失败传播或解包返回。<br>3. [`jrt.ts`](../../../compiler/runtime/jrt.ts#L9870-L9895)、[`copy`](../../../compiler/runtime/jrt.ts#L6040-L6065)、[`lwrite`](../../../compiler/runtime/jrt.ts#L4556-L4565)：新增 `unwrapLoc(l, site)` 返回 `subLoc(l, "0")`；修复 `propagate(v0, fallible, site)` 对位置实参走 `this.copy(v, site)`（避免误 `take` 调用方只读形参，并支持 `String` 载荷与带 `parent` 链的 `AnyError` 错误路径），同时在 `copy` `case "enum"` 保留 `anyError: true` 标志；`lwrite`（及内部重载）支持对 `ResV` `"0"` 槽就地覆写（如 `r?.replace_self()`）。 |
| **`D360`**（嵌套无分号丢弃块尾误移交外部绑定） | **根本** | [`gen.ts`](../../../compiler/src/backend/js/gen.ts#L2675-L2697)：`block(b, null)` 与 `loopBodyStmts` 对无目标丢弃块尾统一调用 `this.exprStmt(b.tail)`，沿用 `out = null` 不走产值移交路径。 |
| **`D361`**（`val` 解构 / `guard is` 临时宿主逃逸与壳宿主误按 `discard` 求值） | **根本** | 1. [`ir.ts`](../../../compiler/src/verify/borrow_cfg/ir.ts#L16-L32) 与 [`build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts#L486-L505)：为 `BcStmt.expr` 新增 `produced?: true`，为 `BcStmt.bind` 新增 `outlivesStmt?: true`；`patternBindStmts`、`ValStmt` 全通配解构与 `GuardStmt` 出语句绑定按单一真值源打标。<br>2. [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L1677-L1855)：`checkStmtBody` 对 `st.produced === true` 按 `"value"` 校验宿主表达式（封堵 `val (_, b) = if ...` 与 `val (_, _) = if ...` 隐式移交）；`checkBind` 对 `st.borrow === "borrow" && st.outlivesStmt === true` 统一拦截语句级临时宿主（`UniqueMove`）与临时视图（`origin` 含 `temp`），报 `E0207` 并给出 `own` 解构或绑定局部变量两条修复引导。 |
| **`D362`**（`CatchExpr` 栈 `dyn` 擦除就地借用，按用户裁定 `Q1 = A`） | **根本** | 1. [`gen.ts`](../../../compiler/src/backend/js/gen.ts#L4260-L4286)：`CatchExpr` 在 `inPlaceDyn = this.leafDyn(e.inner) !== null && vr.isPlace` 时直接用 `rt.unwrapLoc` 就地借用成功槽构造 `rt.dynOf`（零语句临时复制），错误分支经 `rt.copy(rt.unwrap(v, st), st)` 绑定错误值，并统一非块臂尾为 `this.armTail(e.body)`。<br>2. [`docs/design/specs/core/03_views_and_origin.md`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#L121)：按 `Q1 = A` 同批更新 §3.1 第 2 条，在栈 `dyn` 擦除壳清单中补入 `catch` 与后缀 `?`。 |
| **`D363`**（连带修复：经控制流壳转手 `*p`（`p: heap fn`）绕过 `E0205`） | **根本** | [`ownership_checker.ts`](../../../compiler/src/verify/ownership_checker.ts#L2353-L2385)：`consumeInitBody` 调用 `checkStoredHeapFnDeref(expr)`，沿控制流壳（`if`/`match`/`seq`/`coalesce`/`catch`）的产值叶子检查 `*p`（`p: heap fn`）并报 `E0205`，保持直接实参位 `call_it(if c { *p } else { *q })` 放行。 |

**`jrt.ts` 改动边界核对（与第 1 单 `T-20261203-jrt-fault-teardown-fixes` 隔离）**：
- 本单仅触碰 `jrt.ts` 3 处与 `ResV`/`OptV` 位置解包和传播直接相关的原语：`unwrapLoc`（新增，`:9870`）、`propagate`（位置参数走 `this.copy`，`:9877`）+ `copy` `case "enum"` 保留 `anyError`（`:6050`）、`lwrite` `ResV` `"0"` 槽就地覆写（`:4556`, `:4724`）；**完全未触碰第 1 单收口的故障拆除链**（`unwind` / 容器故障回滚 / GC 拆除队列），并通过 `--gc-fault` 1,482,099 步与 `jrt_tests` 141 项回归实测无回归。

---

### 2. 失败关闭（FC-1～FC-11）核对表（精确到 `file:line`）

| 编号 | 触点 / 消费路径 | 实际防线与源码坐标 | 实测覆盖 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `unwrap` 直接位置解包（`peek(o?)` / `o?;` / `match o?` / `if o? is ...` / 泛型 `<T>`） | [`ownership_checker.ts:5189-5202`](../../../compiler/src/verify/ownership_checker.ts#L5189-L5202) `case "unwrap"` 调 `copyPlace(e)` | `E0211-N113`～`N116`、`N118`、`P26`、`P27`；M1a 撤回 5 条翻红 |
| **FC-2** | `return o?`（只读形参 vs 拥有局部 + `gen.ts` 移交与 GC 根摘除） | [`ownership_checker.ts:2495`](../../../compiler/src/verify/ownership_checker.ts#L2495) + [`gen.ts:4535-4565`](../../../compiler/src/backend/js/gen.ts#L4535-L4565) `retValue` | `E0211-N117`、`P27`、`ownership_tests.ts` #19；M1b-ret 撤回翻红 |
| **FC-3** | `D96` 链式借用（`r?.n` / `r?.m()` / `r?.p` / `r?.replace_self()`）与只读形参错误路径（`String` / `AnyError+parent`） | [`gen.ts:4249-4259`](../../../compiler/src/backend/js/gen.ts#L4249-L4259) + [`jrt.ts:9870-9895`](../../../compiler/runtime/jrt.ts#L9870-L9895) + [`jrt.ts:4556,4724`](../../../compiler/runtime/jrt.ts#L4556) | `E0211-P27`、`ownership_tests.ts` #19；M1b 撤回翻红 |
| **FC-4** | `*(r?)` 与 `r?[0]` 经 `unwrap` 投影透明 + `E0201-N51.jn` 列号保真 | [`ownership_checker.ts:5161-5188`](../../../compiler/src/verify/ownership_checker.ts#L5161-L5188)（`index`）+ [`:5203-5220`](../../../compiler/src/verify/ownership_checker.ts#L5203-L5220)（`deref`，保留 `e.inner.span`） | `E0211-P27`、`ownership_tests.ts` #19、`impact_scan` 中 `E0201-N51.jn` 为“相同” |
| **FC-5** | 自定义 `drop`（`D133` `DropEff`）与 `(own o)?` 失败边效果传播 | [`ownership_checker.ts:5189-5202`](../../../compiler/src/verify/ownership_checker.ts#L5189-L5202) `noteExitEdge` / `copyPlace` | `E0204-N66/`（报 `E0204`）、`E0204-P37/`（零诊断） |
| **FC-6** | 嵌套无分号丢弃块尾（`if`/`match`/`while`/void 函数体尾） | [`gen.ts:2675-2697`](../../../compiler/src/backend/js/gen.ts#L2675-L2697) `block(b, null)` & `loopBodyStmts` → `exprStmt(b.tail)` | `ownership_tests.ts` #20；M2 撤回翻红 |
| **FC-7** | `val` 解构（含全通配 `val (_, _) = ...`）壳宿主消费校验 | [`ir.ts:24`](../../../compiler/src/verify/borrow_cfg/ir.ts#L24) + [`build.ts:493,1013`](../../../compiler/src/verify/borrow_cfg/build.ts#L493) `produced: true` + [`ownership_checker.ts:1681`](../../../compiler/src/verify/ownership_checker.ts#L1681) | `E0211-N119`、`N120`；M3a 撤回 2 条翻红 |
| **FC-8** | `val` 解构与 `guard is` 跨语句借用/视图绑定临时宿主逃逸（`E0207`） | [`ir.ts:20`](../../../compiler/src/verify/borrow_cfg/ir.ts#L20) + [`build.ts:489,498,1131`](../../../compiler/src/verify/borrow_cfg/build.ts#L489) `outlivesStmt: true` + [`ownership_checker.ts:1780-1812`](../../../compiler/src/verify/ownership_checker.ts#L1780-L1812) | `E0207-N84`～`N87`、`P38`（含 `if`/`match`/`while` 正例）、`ownership_tests.ts` #21；M3b 撤回 4 条翻红 |
| **FC-9** | `CatchExpr` 与 `PropagateExpr` 栈 `dyn` 擦除就地借用（`Q1 = A`） | [`gen.ts:4257,4261-4285`](../../../compiler/src/backend/js/gen.ts#L4257-L4285) + [`ownership_checker.ts:5192`](../../../compiler/src/verify/ownership_checker.ts#L5192)（`toDyn(e) === null`）+ [`core/03 §3.1`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#L121) | `E0207-P39`、`ownership_tests.ts` #19/#22；M4 撤回 `E0207-P39` 与 `ownership_tests.ts` 均翻红 |
| **FC-10** | `D363` 控制流壳（`if`/`match`/`??`/`catch`）臂尾 `*p`（`p: heap fn`）存储/赋值逃逸 | [`ownership_checker.ts:2353-2385`](../../../compiler/src/verify/ownership_checker.ts#L2353-L2385) `checkStoredHeapFnDeref` | `E0205-N8`～`N12`、`P5`、`ownership_tests.ts` #22；M5 撤回 6 条翻红 |
| **FC-11** | `jrt.ts` `propagate` 只读形参保护（`isLoc(v0)` 不 `take`）与 `AnyError` `parent` 链 | [`jrt.ts:9877-9895`](../../../compiler/runtime/jrt.ts#L9877-L9895) + [`jrt.ts:6050`](../../../compiler/runtime/jrt.ts#L6050) | `ownership_tests.ts` #19（只读形参 `String` 错误与 `AnyError+parent` 错误路径实跑 0 违例 0 泄漏） |

---

### 3. G2 先红后绿与新增用例清单

编码前先在基线 `ab08243f` 落入全部 24 条 `spec_corpus` 用例与 4 条 `ownership_tests.ts` 用例并跑红，编码 `054f8a1f` 后全绿：

| 用例集 | 新增条目 | G2 编码前（基线红灯） | G3/G4 编码后（`054f8a1f`） |
| :--- | :--- | :--- | :--- |
| `spec_corpus/E0211` | `N113`～`N120`（单文件单分支 8 反例）、`P26`～`P27`（2 正例） | `132/140`（8 红：`N113`～`N116`、`N118`～`N120` 漏报 `E0211`，`P27` `[UAF]`） | **`140/140` 通过** |
| `spec_corpus/E0207` | `N84`～`N87`（4 反例）、`P38`～`P39`（2 正例） | `116/121`（5 红：`N84`～`N87` 漏报 `E0207`，`P39` `[DOUBLE_DROP]`） | **`121/121` 通过** |
| `spec_corpus/E0205` | `N8`～`N12`（5 反例）、`P5`（1 正例） | `12/17`（5 红：`N8`～`N12` 漏报 `E0205`） | **`17/17` 通过** |
| `spec_corpus/E0204` | `N66/`（1 反例）、`P37/`（1 正例，验证自定义 `drop` `(own o)?` `D133`） | `100/100`（确认基线不退化） | **`100/100` 通过** |
| `tests/runtime/ownership_tests.ts` | #19（`D359`）、#20（`D360`）、#21（`D361`）、#22（`D362+D363`） | 红（#19 `[UAF]` 失败） | **`22/22` passed** |

---

### 4. G4 提交态实测结果（基于 `054f8a1f` 干净导出副本）

1. **全量回归（`node tools/regress.ts` + `--catalog`）**：
   - **`46 / 46` 项全部通过**（总耗时 `198.7s`）：
     - `E1`～`E3` + `E26`（四大真值源）：`grammar-check`、`diag-check`（144 码 / 28 别名 / 26 panic）、`attr-check`（11 属性）、`builtin-check`（56 类 / 3 错误 / 50 常量 / 553 方法）全部零漂移；
     - `E16` 规范语料：共 `3024` 条，`run 3002/3002` 通过，`gap 18`（待实现 18，已命中 0，误报 0），`known 4`（未修 4，已修 0）；
     - `E18` 参考执行运行时：`141 passed`；`E19` 类型检查：`tsc 0` 错误；`E20` 参考执行：`184 passed`；`E21` 所有权：`22 passed`；`E22` 视图与闭包：`17 passed`；
     - `E23` 参考执行·差分：接受且干净 `633`，**健全性缺陷 `0`（内存）/ `0`（类型），审计缺陷 `0`**；
     - `E24` 差分模糊：接受 `110`，**健全性缺陷 `0`（内存）/ `0`（类型），审计缺陷 `0`**；
     - `E27` 视图逃逸矩阵：`1206` 组合，异常 `0`；`E29` 规则矩阵：`960` 组合，异常 `0`；
     - `E34` 能力缺口门禁：`3109` 个单元，接受 `881`，`capability` 跳过 `0` 次；
     - `E36` `typeOf` 写入冲突：`7610` 个单元，`751762` 次求值，冲突 `0` 个。
   - `node tools/regress.ts --catalog`：**出处 `310` 个 ID，清单 `310` 个 ID，一致**。
2. **全仓影响面扫描（`node tools/impact_scan.ts` 对比 `origin/develop` 与 `054f8a1f` 导出副本）**：
   - 可比文件 `7800` 个：**相同 `7798`；新增拒绝 `1`；新增接受 `0`；其他诊断变化 `1`**（只在当前有 `31` 个为本单新增语料与第 0 步探针）；
   - 新增拒绝（1）：`docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn`（`0 → 3`：`D359a` `E0211` ×2、`D361` `E0207` ×1）——与 `impact-predict` 完全吻合；
   - 其他诊断变化（1）：`docs/design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/baseline_gap/d363_shell_heapfn_deref_r3.jn`（`1 → 4`：新增 3 条 `E0205`）——与 `impact-predict` 完全吻合；
   - `compiler/tests/spec_corpus/E0201/E0201-N51.jn`：**相同（0 差分）**；
   - **预测外变化：`0`**。
3. **第 0 步探针与原复现文件核验**：
   - `baseline_extra_major_repro.jn`：`check` 报 3 错（`D359a` ×2、`D361` ×1），剩余 `D359b`/`c`、`D360`、`D362` 全部不再“过检后运行违例”；
   - `step0_proto_neg.jn`：`check` 报 `14` 错误（9 类反例全拦）；
   - `step0_proto_pos_run.jn`：`check` 零诊断，`run` **`8/8` 通过**（0 违例 0 泄漏）。
4. **补丁普查（`python3 docs/tests/patch_census.py` 对比 `origin/develop` 与 `054f8a1f`）**：
   - `compiler/src/verify/ownership_checker.ts`：`S: 22 (+3)`、`F: 5 (+0)`、`T: 1 (+0)`、`R: 24 (-1)`、`W: 14 (+0)`、`K: 22 (+0)`、`G: 0 (+0)`；
   - 其余修改文件（`jrt.ts`、`gen.ts`、`build.ts`）：7 项指标全为 `+0`；
   - **合计**：`S: 72 (+3)`、`F: 27 (+0)`、`T: 9 (+0)`、`R: 272 (-1)`、`W: 125 (+0)`、`K: 41 (+0)`、`G: 11 (+0)`（`S +3` 为 `checkStoredHeapFnDeref` 与 `unwrap`/`index` 显式 AST 分支，无新增临时补丁或轮次标记）。
5. **三档模糊测试（批次去重种子 `675988006`，已登记于 [`docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json`](../../orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json)）**：
   - 常规档（`--n 3000 --seed 675988006 --show 0`）：变异体 `2108`（步数 `207216`），接受 `326`（干净 `249`），**健全性缺陷 `0/0`，审计缺陷 `0`，R5b `0`**；
   - `--gc-audit=stress` 档（`--n 3000 --seed 675988006 --show 0`）：变异体 `2108`（步数 `207216`），接受 `326`（干净 `249`），**健全性缺陷 `0/0`，审计缺陷 `0`，R5b `0`**；
   - `--gc-fault` 档（`--n 3000 --seed 675988006 --show 0`）：变异体 `1579`（步数 `1482099`），接受 `1408`（干净 `1193`），`rc_only` 策略评估 `163` 次（检出预期残余强环 `16` 次），**健全性缺陷 `0/0`，审计缺陷 `0`，R5b `0`**。
6. **独立单点撤回变异（`054f8a1f` 干净导出副本，每刀独立撤回并恢复，8/8 必红）**：
   - **M1a**（仅撤 `ownership_checker.ts` `case "unwrap"` `copyPlace`）：`spec_corpus --only E0211` `135/140` 翻红（`N113`/`N114`/`N115`/`N116`/`N118` 缺 `E0211`）；
   - **M1b**（仅撤 `gen.ts` `PropagateExpr` `unwrapLoc`）：`ownership_tests.ts` 翻红（#19 `D359` 违例）；
   - **M1b-ret**（仅撤 `gen.ts` `retValue` `PropagateExpr` 拥有移交）：`ownership_tests.ts` 翻红（#19 `D359` 违例）；
   - **M2**（仅撤 `gen.ts` `block(b, null)` / `loopBodyStmts` 回 `rt.discard(gv(b.tail))`）：`ownership_tests.ts` 翻红（#20 `D360` `[READ_MOVED]`）；
   - **M3a**（仅撤 `build.ts` `produced: true`）：`spec_corpus --only E0211` `138/140` 翻红（`N119`/`N120` 缺 `E0211`）；
   - **M3b**（仅撤 `ownership_checker.ts` `checkBind` `outlivesStmt` 检查）：`spec_corpus --only E0207` `117/121` 翻红（`N84`～`N87` 缺 `E0207`）；
   - **M4**（仅撤 `gen.ts` `CatchExpr` `inPlaceDyn`）：`ownership_tests.ts` 翻红且 `spec_corpus --only E0207` `120/121` 翻红（`E0207-P39` `[DOUBLE_DROP]`）；
   - **M5（`D363`）**（仅撤 `ownership_checker.ts` `consumeInitBody` `checkStoredHeapFnDeref`）：`spec_corpus --only E0205` `11/17` 翻红（`N6`/`N8`～`N12` 缺 `E0205`）。

---

### 5. G5 未做 / 交接与台账更新

- **台账更新**：[`docs/ledger/compiler.md`](../../ledger/compiler.md) 中 `D359`、`D360`、`D361`、`D362`、`D363` 已将总览表与详情卡片状态轨迹推进至“已修，待验收线关闭”（由独立验收线通过后关闭为“已验收”）。
- **未做（明确界外，已独立建账）**：第 0 步全 `BcExpr` 审计检出的 3 条基线既有独立 🔴 Major [`D373`](../../ledger/compiler.md#d373)（`while ... is ...` 临时宿主提前释放）、[`D374`](../../ledger/compiler.md#d374)（`T?` 可选链 `OptChainExpr` 浅复制/泄漏）、[`D375`](../../ledger/compiler.md#d375)（带初值 `heap fn` `own` 捕获浅复制）仍保持“开放”，供后续波次单独立项。
- **交接单收口**：[`docs/handoff/T-20261203-controlflow-consume-fixes.md`](../../handoff/T-20261203-controlflow-consume-fixes.md) 文末已追加 `## 完成情况汇总`（状态：`🔎 自检通过，待独立验收`）。

---

## 返工轮 1（处理首轮独立验收退回项 R1，提交 `2436c445`）

### 1. 退回项根因与修法（修法性质：**根本**）

- **退回项 R1（`D359` 泛型漏路径）**：无约束泛型函数（`fn f<T>(own o: T?) -> T?`、`fn f<T>(own o: T?, c: bool) -> T?`、`T ! E` 拥有局部）中，`T` 留在 `this.viewParams` 内导致 `isViewTy(curRet)` 为真；`checkReturnConsume` 与 `checkReturnArmTail` 在 `if (!skipView && this.isViewTy(rt))` 直接 `checkExpr(value)`，落入 `case "unwrap"` 的 `copyPlace` 判定，使拥有绑定的 `return o?` 与返回壳臂尾 `return if c { o? } else { null }` 误报 `E0211`。
- **修法（[`ownership_checker.ts:2511-2580`](../../../compiler/src/verify/ownership_checker.ts#L2511-L2580)）**：
  - 抽出共用辅助 `returnWholeBinding(value, path, span)`：与 `return o` 共用同一套整绑定返回消费判定（`b.state === "moved"` 报 `E0201`；`unique`/`shared` 非拥有报 `E0211`、拥有调用 `markMoved(b)`；随后调用 `notePlaceFailEdges(value)` 保留 `D133` 失败边）；
  - 在 `checkReturnConsume` 的 `if (!skipView && this.isViewTy(rt))` 分支内，对直接解包整绑定路径（`value.kind === "unwrap" && value.await !== true && this.toDyn(value) === null && (value.inner.kind === "ident" || value.inner.kind === "self")`）先调用 `returnWholeBinding`，保持栈 `dyn` 擦除（`toDyn !== null`）与混凝土视图（`str?` 为 `trivial`）原样放行，且不在 `case "unwrap"` 里按语法形状新增特判。

### 2. G2 先红后绿与正交覆盖（`2436c445`）

| 新增用例 | 覆盖内容 | 编码前（`65dcd9b2` 红灯） | 编码后（`2436c445` 全绿） |
| :--- | :--- | :--- | :--- |
| `E0211-P28.jn` | 泛型 `own o: T?` 的 `return o?`、`if` 臂尾、`match` 臂尾、`T?` 拥有局部、`T ! E` 拥有局部 `return r?`、`catch` 恢复臂 `r2?` 与 `str?` 正例 | `E0211` `144/145`（多 `E0211`） | **`145/145` 通过** |
| `E0211-N121.jn`～`N124.jn` | 泛型只读 `o: T?`（直接 / `if` 臂尾）、`mut o: T?`、只读 `Id<T ! MyErr>` 单分支反例 | 报 `E0211` | **均报 `E0211`（不能把借用的 o/r 当作拥有值返回）** |
| `ownership_tests.ts` #19 | 上述 5 个泛型返回函数在 `Res`（`heap i64`）上成功与 `null`/错误路径全量实跑 + `checkSrcDiags === 0` | 失败（5 条 `E0211`） | **`22/22` passed（0 违例 0 泄漏）** |
| `h02b_ret_prop_generic.jn` | 验收锁定探针（`docs/design/archive/v0.2-acceptance-probes/2026-12-03_controlflow_consume_fixes_acceptance_probes/local/h02b_ret_prop_generic.jn`） | `check` 2 条 `E0211` | **`check` 0 诊断、`run --fn entry` `1/1` pass** |

### 3. 提交态实测与撤回变异（基于 `2436c445` 干净导出副本）

- `node tools/regress.ts`：**`46 / 46` 项全部通过**（`197.9s`；`E16` 规范语料 `3029` 条 `run 3007/3007` 通过、`E21` `22 passed`、`E23` `0/0` 健全性缺陷、`E24` `0/0` 健全性缺陷、`E34` `capability 0`、`E36` `0` 冲突、四大真值源 0 漂移）；
- `node tools/regress.ts --catalog`：**出处 `310` 个 ID，清单 `310` 个 ID，一致**；
- `python3 docs/tests/patch_census.py`（对比 `develop`）：**合计 `S: 72 (+3)`、`F: 27`、`T: 9`、`R: 272 (-1)`、`W: 125`、`K: 41`、`G: 11`**（相对首轮实现 `054f8a1f` 零新增标记）；
- **独立撤回变异 M1c**（在导出副本上仅禁用 `isViewTy` 下的整绑定 `unwrap` 复用分支）：`spec_corpus --only E0211` `144/145` 翻红（`E0211-P28` 多 `E0211`）、`ownership_tests.ts` 翻红、`h02b_ret_prop_generic.jn` 翻红（2 条 `E0211`）。

---

## 需留意事项（告知）

1. **按用户裁定 `Q1 = A` 同批同步了现行规范一句话**：[`docs/design/specs/core/03_views_and_origin.md`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md#L121) §3.1 第 2 条壳清单已补入 `catch` 与后缀 `?`，与 `gen.ts` 就地 `rt.unwrapLoc` 栈 `dyn` 擦除语义一致。
2. **`jrt.ts` `propagate` 只读形参实测防线**：实施过程中发现 `jrt.place(只读形参)` 透传调用方 `Loc`（`cell.owned === true`），若 `propagate` 对位置实参调 `take` 会误移交调用方变量；现已统一对位置实参走 `this.copy` 并在 `copy` `case "enum"` 保留 `anyError: true` 标志，实测覆盖只读形参 `r?.n` 携带 `String` 错误与 `AnyError + parent` 链场景，且完全未触碰第 1 单的故障拆除链。
3. **全 `BcExpr` 审计新登记 3 条基线既有独立 🔴 Major（[`D373`](../../ledger/compiler.md#d373)～[`D375`](../../ledger/compiler.md#d375)）**：均在 [`step0_new_majors_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn) 固化复现，属本单界外，建议在后续波次高优排期；`E0207-P38.jn` 中的 `while mk_opt() is some(c)` 因运行时命中 `D373` 故包于 `if false { ... }` 仅验证静态通过，待 `D373` 修复后可放开运行。
4. **连带修复近邻 🟡 Minor `D363` 与同源 `guard is` 临时宿主逃逸**：两项均已纳入 `054f8a1f` 并完成撤回变异验证；全仓 7,800 文件 `impact_scan` `0` 预测外变化。
5. **批次 Fuzz 种子**：已从 `[675988000, 675989000)` 分配去重种子 `675988006` 写入 [`docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json`](../../orchestrator/batches/B-20261203-wave3-red-major-cleanup/fuzz_seeds.json)（未改全局 `docs/tests/fuzz_seeds.json`）。

---

## 流程摩擦

无。
