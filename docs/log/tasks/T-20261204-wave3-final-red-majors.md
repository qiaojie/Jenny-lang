# 任务日志：T-20261204-wave3-final-red-majors

- **任务**：Wave 3 出口前最后 5 条 🔴 Major（`D372`～`D376`）全清零 + 同区近邻 `D377`/`D378`（+ 第 0 步新检出连带修复 `D379` 🔴 Major）
- **批次**：`B-20261204-wave3-final-red-majors`
- **分支**：`orch/T-20261204-wave3-final-red-majors`（对照基准：`develop`）
- **交接单**：[`docs/handoff/T-20261204-wave3-final-red-majors.md`](../../handoff/T-20261204-wave3-final-red-majors.md)
- **阶段**：第 0 步（触点扫描、基线复现、结构设计卡与 `impact-predict`）
- **基准 `HEAD`**：`eb381c62`

---

## 0. 第 0 步设计卡

### 0.1 基线复现与现状断言（`HEAD @ eb381c62` 实测）

| 台账 | 严重度 | 复现命令 / 探针 | 基线实测输出（verbatim 摘录） | 精准落点（`文件:行号`） |
| :--- | :-: | :--- | :--- | :--- |
| **`D372`** | 🔴 Major | `bash docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/run_probes.sh "$PWD/compiler"`（`H05`/`H05b`/`H05c`） | `t_local: illtyped \| jrt：gc fn 上没有内建方法 take`；`t_plain_field: illtyped \| 同上`；`t_null_take: illtyped \| gcRefVal 期望 gc 引用，得到 null`；`t_gc_t_local` / `t_gc_t_plain_field: illtyped \| 未定义的方法 rec.take`；`t_gc_field` / `t_gc_t_gc_field` / `t_heap_fn_local: pass` | `compiler/src/backend/lower/gc_guards.ts:1106-1155`（Case A 在 `peelLastGcEdge === null` 时未设 `handledAsMethod = true`，落入 Case B 并经 `asStrongGcForProjection` `:396-399` 剥去 `TypeNullable` 按直接强 `gc` 发射 `isDirectAutoDeref`）；`compiler/src/backend/js/gen.ts:6352-6366`；`compiler/runtime/jrt.ts:4122-4172` |
| **`D373`** | 🔴 Major | `node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（`D373a`/`b`/`c`） | `D373a` / `D373b` / `D373c` 均 `check` 零诊断、`run` 报 `violation [UAF] 位置 <临时> 的存储已释放`（分别于 `:20:3`、`:30:3`、`:41:22`） | `compiler/src/backend/js/gen.ts:3205-3237`（`IsTestExpr` 分支 `:3209` 在 `declareMatches` `:3214` 与 `loopBodyStmts` `:3216` 前提前 `rt.tend(m)`，且漏发 `rt.consumeMatchHost` + `J.compUnlinkIfMoved` + `exclMark`；`&&` 分支 `:3228` 在 `loopBodyStmts` `:3230` 前提前 `rt.tend(m)`） |
| **`D374a`** | 🔴 Major | 同上探针 `D374a_optchain_unique_arg_double_drop` + 新增探针 [`step0_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn) `D374a_mid` | `D374a`：`check` 零诊断、`run` 报 `violation [DOUBLE_DROP] 堆块 ? 被重复释放 @:50:3`；对照 `val x: Res? = w?.r` 已报 `E0211`；多跳中间段 `w?.r?.n` 基线偶然 `pass`（仅因 `gen.ts:4335` 未把 `w?.r` 挂入 `rt.tmp`） | `compiler/src/verify/ownership_checker.ts:5367-5378`（`checkExpr` `case "field"` 对 `optional === true` 未检查结果/中间段 `UniqueMove`）；`compiler/src/backend/js/gen.ts:4333-4342` / `:6293-6296`；`compiler/runtime/jrt.ts:5364-5367` |
| **`D374b`** | 🔴 Major | 同上探针 `D374b_optchain_temp_leak` | `check` 零诊断、`run` 报 `leak [LEAK] box ? 结束时仍存活`（2 处堆块泄漏） | `compiler/src/backend/js/gen.ts:4335`（`const t = this.gp(e.target).code` 未经 `this.gplace(e.target)`，右值临时宿主 `mk_wrap()` 未登记 `rt.tmp`） |
| **`D375`** | 🔴 Major | 同上探针 `D375_heap_closure_own_init_double_drop` | `check` 零诊断、`run` 报 `violation [DOUBLE_DROP] 堆块 ? 被重复释放 @:60:47` | `compiler/src/backend/js/gen.ts:2345-2354`（`c.mode === "own"` 且 `c.init !== null` 时调用 `this.gv(c.init)` 发 `rt.use` 复制而非 `OwnExpr` / `rt.take` 移交与清根）；`compiler/src/backend/lower/gc_roots.ts:775-780`（`nullifyPoints` 漏计 `cap.mode === "own" && cap.init !== null` 的具名位置） |
| **`D376`** | 🔴 Major | [`step0_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn) `D376a`（`val (c, d) = own tmp`）& `D376b`（`guard (own opt) is some(x) else`） | `D376a` / `D376b` 均 `check` 零诊断、`run` 报 `violation [UAF] 位置 <临时> 的存储已释放`（`:25:15`、`:31:15`）；对照 `val (own c, d) = own tmp`、`val (c, d) = tmp`、`if (own opt) is some(x)`、`match (own opt)` 均 `pass` | `compiler/src/verify/ownership_checker.ts:3204`（`placeRoots` 无条件剥离 `cur.kind === "own"`，将 `own tmp` 返回为 `local:tmp@seq` 而非 `["temp"]`，致 `checkBind:1858` 的 `E0207` 守卫漏判） |
| **`D377`** | 🟡 Minor | `cd compiler && node tools/fuzz.ts --n 3000 --seed 180747009 --gc-audit=stress --show 2` | **实测核正**：变异体 `fn wire(c: gc Ctrl) { c.on_ev = make_cb(own c) }` **已被 `jenny check` 拒绝报 `E0211_IMPLICIT_MOVE_FORBIDDEN`**（原台账误记为“`check` 零诊断放行”）；但 `fuzz` 仍将拒绝体送 `jrt` 且 `corpus.ts:405` 对所有 `GC_AUDIT_*` 判 `auditDefect`，触发 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #4(stack_local:<驱动持有 c>)` | `compiler/src/backend/js/gen.ts:4237-4243`（`OwnExpr` 对 `IdentExpr`/`SelfExpr` 走 `emitClearRoot(cellJs, this.lookupBindSlot(nm), st)`，当 `c` 为只读/mut 形参时 `lookupBindSlot` 为 `null` 致清根空操作且跳过 `else` 的 `J.compUnlinkIfMoved`；同构点 `gen.ts:2352` 闭包无初值 `own` 捕获） |
| **`D378`** | 🟡 Minor | `grep -rn "放入内层块" compiler/ docs/tests/` | 命中 4 处，全在 `ownership_checker.ts`（`:140`、`:142`、`:3357`、`:3668`）；`compiler/tests/` 与 `docs/tests/` 中 0 处文案断言引用“放入内层块” | `compiler/src/verify/ownership_checker.ts:140, :142, :3357, :3668` |
| **`D379`**（第 0 步新检出，连带修复） | 🔴 Major | [`step0_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn) `D379a`（`own b.s`）、`D379b`（`own a[0]`）、`D379c`（`own w.c`） | 3 项均 `check` 零诊断、`run` 报 `violation [READ_MOVED]`（`字段 BoxS.s 已移出`、`字段 [].0 已移出`、`字段 WrapGc.c 已移出`） | `compiler/src/backend/js/gen.ts:4235-4244`（非 `drop` 钩子内结构性 `SharedValue` 字段/元素按 `core/02 §3.3` 与 `E0214-P2.jn` 放行并保持宿主 `Alive`，但 `OwnExpr` 统一发射 `rt.take` → `jrt.ts:7324` `moveField` 标为已移出） |

---

### 0.2 编译器全流水线逐阶段触点扫描（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 涉及模块 | 本单触点 | 平行状态表核查 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/`、`verify/syntax_checker.ts` | 无改动 | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/` | 无改动 | 无 |
| 3. 语义检查（类型与声明） | `verify/decl_check/`、`verify/type_wellformed.ts` | 无改动 | 无 |
| 3b. 语义检查（所有权与借用） | `verify/borrow_cfg/build.ts`（只读核查）、`verify/ownership_checker.ts` | ① `D376`：`placeRoots`（`:3185-3219`）；② `D374a`：`checkExpr` `case "field"`（`:5367-5378`，已按 Q1 拍板方案 A2 锁定）；③ `D378`：4 处文案（`:140`/`:142`/`:3357`/`:3668`） | **0 新增状态表**（不新增模块级状态，`E37` 零新增；`placeRoots` 复用唯一 `ownMoves` 谓词） |
| 3c. 语义中立层 | `sema/predicates.ts`（只读复用 `sharedValueType`）、`core/drop_hook.ts`（只读复用 `isDropHook`） | 无改动（只读复用单一真值源） | 无 |
| 4a. 共用降级层 | `backend/lower/gc_guards.ts`、`backend/lower/gc_roots.ts` | ① `D372`：`gc_guards.ts:1106-1120` Case A 无条件置 `handledAsMethod = true`；② `D375`：`gc_roots.ts:775-780` 补记 `cap.mode === "own" && cap.init !== null` 的 `nullifyPoints` | **0 新增状态表**（沿用现有 `guardSites` 与 `nullifyPoints`） |
| 4b. 参考后端与运行时 | `backend/js/gen.ts`、`backend/js/run.ts`、`runtime/jrt.ts` | ① `D373`：`gen.ts` `whileStmt`（`:3196-3272`）与 `seqCond`（`:3768-3815`）；② `D374b`（及 A2 链式下钻）：`gen.ts` `OptChainExpr`（`:4333-4342`）/`emitGcSuffixFromObj`（`:6293-6296`）+ `jrt.ts` `optChainPath`/`optChain`（`:5364-5367`）；③ `D375`：`gen.ts` `closure`（`:2345-2354`）复用 `OwnExpr`；④ `D377`：`gen.ts` `OwnExpr`（`:4237-4243`）+ `closure`（`:2352`）按 `slot !== null` 分流并兜底 `J.compUnlinkIfMoved`；⑤ `D379`：`gen.ts` `OwnExpr`（`:4223-4245`）按 `sharedValueType` + `isDropHook` 区分非钩子结构性 `SharedValue` 投影发 `rt.use` | **0 新增状态表**（`D373` 直接利用 `jrt.ts:4613-4665` 既有 `rt.enter()`/`rt.exit()` `tmp0` 机制；不新增 `runtime` 新原语，不改 `E43` 导入方向） |
| 5. 真值源、生成物、库、语料 | 四大真值源与 `*.gen.ts`、`library/` | 四大真值源与 `library/` **零改动**；仅增补 `compiler/tests/spec_corpus/` 与 `compiler/tests/runtime/{exec_tests,jrt_tests,ownership_tests}.ts` 正反例回归及 `docs/ledger/compiler.md` 状态更新 | 无 |

#### 逐文件检索目录与关键词/正则清单（供验收线同口径复核）

- **`D378` 文案清零检索**：
  - 命令：`grep -rn "放入内层块\|内层块 \`{ \.\.\. }\`" compiler/src/ compiler/tests/ docs/tests/`
  - 基线结果：仅 `compiler/src/verify/ownership_checker.ts` 4 行（`:140`、`:142`、`:3357`、`:3668`）；其余文件 `0` 处命中（注：`resolve/resolver.ts:361` 写的是“放进内层块”且不带 `{ ... }`，属遮蔽语境、不在 `D378` 范围）。
- **`D372` `gc?` 方法降级检索**：
  - 命令：`grep -n "method_recv\|asStrongGcForProjection\|isGcRefBuiltinMethod\|resolveMethodSelfMode" compiler/src/backend/lower/gc_guards.ts`
  - 命令：`grep -rn "gcEnterMethodGuard" compiler/src/ compiler/runtime/ compiler/tests/`
  - 核查结论：`Nullable<T>`（`library/builtin/scalars.jni:1469-1478`）实例方法闭集为 `{ take, eq, hash, clone }`，其中 `{ eq, hash, clone }` 已在 `isGcRefBuiltinMethod` 闭集中走 `peelLastGcEdge` 不发 `isDirectAutoDeref`，唯独 `take` 在 Case A `peeled === null` 时穿透到 Case B 触发 `D372`。
- **`D374` `OptChainExpr` 全消费点检索**：
  - 命令：`grep -rn "OptChainExpr" compiler/src/` 与 `grep -rn "\.optional" compiler/src/verify/`
  - 命令：`grep -rn "\?\." compiler/tests/spec_corpus/ | grep -v "get()\?\.\|get_mut()\?\.\|//\|! "`
- **`D376` `placeRoots` 全调用点检索**：
  - 命令：`grep -n "placeRoots(\|placeRootsOrTemp(" compiler/src/verify/ownership_checker.ts`（共 8 处调用：`erasedOrigin:799`、`checkBind:1858`、`originOf:3031/3039/3149`、`hostLockTokens:3282/3287`、`callApply:3992`）。
- **`D375` / `D377` / `D379` `OwnExpr` & 清根全点位检索**：
  - 命令：`grep -n "emitClearRoot\|compUnlinkIfMoved\|case \"OwnExpr\"\|closure(" compiler/src/backend/js/gen.ts`
  - 命令：`grep -n "captures\|case \"OwnExpr\"" compiler/src/backend/lower/gc_roots.ts`

---

### 0.3 改什么 / 不改什么

#### 改什么（7 条主项 + 1 条 SOP §4.3 连带修复项，全部“根本”修法、0 临时补丁）

1. **`D372`（`gc_guards.ts` + `E20`/`E18` 回归锁）**：
   - 在 `compiler/src/backend/lower/gc_guards.ts:1106-1120` Case A（`c.name === "take" && tgtTy !== null && tgtTy.kind === "TypeNullable"`）入口**无条件置 `handledAsMethod = true`**——仅当 `peeled !== null && !peeled.nullable`（经 `gc` 宿主字段/路径到达的 `c.cb.take()`、`c.n.take()`、`c.plain.cb.take()`、`c.arr[0].take()`）发射 `method_recv`（`selfMode: "Reserve"`）；非 `gc` 宿主位置（局部 `f.take()`、普通结构体字段 `p.cb.take()`、`p.n.take()`、元组/数组元素）不发 `gc` 守卫，`gen.ts:5821` 走 `this.gplace(c.target)` 直接将 `Loc` 交给 `rt.call(..., "take")` → `memTake` → `swapWriteLoc`（已内置 `syncDirectShadowBindings` 同步影子槽）。
   - 窄化边界核对：经 `if f != null { f.take() }` 窄化后，`decl_check` 提交给 `f` 的静态类型为 `gc Node`（非 `TypeNullable`），不命中 Case A，照常走 Case B 调用户 `Node.take`。
   - `gcEnterMethodGuard` `take → Reserve` 分支处置核实：该分支仅在 `selfMode === "Dynamic"`（`--unchecked` 或动态泛型字段路径无静态 `TypeNullable` 信息）下经 `gen.ts:6373` 可达，已由 `E18`（`jrt_tests.ts:8329-8346`）单元锁死；在 `E20`（`exec_tests.ts`）补 12 格全矩阵回归（局部 / 普通结构体字段 / `gc` 宿主字段 × `gc? T` / `gc? fn` × 空 / 非空，均开 `gcAudit: "stress"`）+ 嵌套普通结构体/元组/数组元素格，并在 `E20` 补 `--unchecked` 动态接收者 `.take()` 用例锁死 `gcEnterMethodGuard` 的 `take → Reserve` 分支（确保撤回该分支时 `E20` 与 `E18` 双双变红，不留死分支）。
2. **`D373`（`gen.ts` `whileStmt` + `seqCond`）**：
   - 精确区分 `core/02 §3.4` 第 9 条边界（以 `condHasIsTest(cond)` 判定 `while` 条件本身或其 `&&` 合取链是否含 `IsTestExpr`）：
     - **不含 `IsTestExpr`**（普通 `while cond`、普通 `while a && b`、`while g.opt != null`）：维持 `rt.tend(m, st)` 在 `loopBodyStmts` 之前执行，确保普通 `while` 条件里带 `drop` 钩子的临时值每轮条件后立刻析构，不阻塞循环体内改写源（100% 保持 `core/02 §3.4` 第 9 条）。
     - **含 `IsTestExpr`**（`while expr is pat` 与含 `is` 的 `while c1 && e1 is p1 && ...`）：利用 `jrt.ts:4613-4665` 既有的 `rt.enter()`（记录 `tmp0`）/ `rt.exit()`（先 `tend(tmp0)` 再逆序析构本帧 `cells`）两层作用域机制：
       - 单 `IsTestExpr`：外层 `rt.enter()` 托管条件临时宿主 → 求值并 `rt.match`（未命中则 `rt.unwindTo(lp.outer)` + `stackRestore` + `break`）→ 内层 `rt.enter()` + `this.pushScope()` 声明 GC 模式守卫与 `declareMatches` → 若 `hasOwnBinding(cond.pattern)` 补发 `rt.consumeMatchHost(p, st)` + `J.compUnlinkIfMoved(rt, p, st)` → `emitReleaseExclFrom(wMark, boundCells)` → 执行 `loopBodyStmts` → `this.popScope()` → `rt.unwindTo(lp.outer, st)` + `stackRestore`。
       - 含 `IsTestExpr` 的 `&&` 链：通过 `seqCond` 可选参数 `perIsTempScope: true`，对每个 `IsTestExpr` 合取项先推一层临时托管作用域（`rt.enter()`）再推一层绑定作用域（`rt.enter()`），而对普通非 `IsTestExpr` 合取项独立包一层 `const $qm = rt.tmark(); ... rt.tend($qm, qst);`（既保持非 `is` 条件临时立刻析构，又让每个 `is` 临时宿主活过本轮循环体并在其绑定的外层严格 LIFO 释放）；循环正常回边、未命中 `fail`、`break`、`continue`、带标签 `break`/`continue`、`return`、`raise`、`?` 及可恢复故障退栈均经 `rt.unwindTo` 按严格 LIFO 展开全部内/外层作用域与临时，零 UAF、零泄漏、零悬空 GC 守卫。
3. **`D374`（`D374b` + `D374a` 已按用户决策 Q1 拍板方案 A2 锁定，[决策单](../../orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md)）**：
   - **`D374b`**：`gen.ts:4333-4342` `OptChainExpr` 改经 `this.gplace(root)` 托管根宿主（右值临时 `mk_wrap()` 登记入 `rt.tmp`，语句末自动释放，零 `[LEAK]`）。
   - **`D374a`（已拍板方案 A2，2026-12-04 用户决策 Q1）**：① `ownership_checker.ts:5367-5378`（`checkExpr` `case "field"`）：对 `e.optional === true` 且结果类型为 `UniqueMove` 的**最外层** `OptChainExpr`（覆盖 `peek_opt(w?.r)`、`if w?.r != null` 等全部只读/条件消费点；赋值/绑定/返回位已由 `copyPlace` 报 `E0211`），统一报 `E0211_IMPLICIT_MOVE_FORBIDDEN`（提示改用 `if w is some(x)` / `match w` 窄化借用）；② 对多跳链中间段含 `UniqueMove`、最终叶子非 `UniqueMove` 的写法（如 `w?.r?.n` 终得 `i64?`、`mk_wrap()?.r?.n`），静态放行，后端将连续 `OptChainExpr` 链整体展平为 `(root, [fk1, fk2, ...])` 调 `rt.optChainPath(this.gplace(root), [...], st)`（`gen.ts:6293` `emitGcSuffixFromObj` 的连续 `optField` 同步复用 `rt.optChainPath`），逐段判空走 `subLoc` 下钻、仅在最终非 `UniqueMove` 叶子调用一次 `rt.use`，中间 `UniqueMove` 绝不浅复制也不入 `rt.tmp`；`rt.optChain(p, name, site)` 退化为 `optChainPath(p, [name], site)` 单一入口包装。
4. **`D375`（`gen.ts` `closure` + `gc_roots.ts` `ClosureExpr`）**：
   - `gen.ts:2345-2354`：`c.mode === "own"` 且 `c.init !== null` 时，与 `arg()`（`:6050`）完全同源——将 `c.init` 包装为 `OwnExpr`（若已为 `OwnExpr` 则不重包）经 `this.gv(initExpr)` 求值，统一走 `OwnExpr` 的 `rt.take` / `rt.takeDeref` / `emitClearRoot` / `J.compUnlinkIfMoved` / `D379` 规则（同时覆盖 `new heap fn[own x = r]()`、`new gc fn[own x = r]()`、`own x = *p`、`own x = mk()`、`own x = s.f`）；无初值分支 `:2350-2353` 同步按 `slot !== null` 分流兜底 `J.compUnlinkIfMoved`。
   - `gc_roots.ts:775-780`：`isBoxed && cap.mode === "own" && cap.init !== null` 且 `cap.init` 为 `IdentExpr`（非已由 `walkExpr` 记账的 `OwnExpr`）时，同步向 `nullifyPoints` 登记 `own_move` 死槽清零点。
5. **`D376`（`ownership_checker.ts` `placeRoots`）**：
   - `ownership_checker.ts:3204`：`placeRoots` 遇到 `cur.kind === "own"` 时，检查 `this.ownMoves(cur.inner)`——为真（`NeedsDrop` / 未定泛型，移出到语句级临时 `Temp_stmt`）直接返回 `["temp"]`；为假（`TrivialCopy` / 视图 `W0203` 空操作，对齐 `D118`）照常穿透 `cur = cur.inner`。
   - 单一真值源同时修复 `val (c, d) = own tmp`（`D376a`）、`guard (own opt) is some(x) else`（`D376b`）、`fn[x = own tmp]()` 等所有经 `placeRoots`/`placeRootsOrTemp` 的消费点；正例 `val (own c, d) = own tmp`、`val (c, d) = tmp`、`if (own opt) is some(x)`、`match (own opt)` 均不受误伤。
6. **`D377`（`gen.ts` `OwnExpr` + `run.ts` `J.compUnlinkIfMoved`）**：
   - `gen.ts:4237-4243`（及 `closure:2352`）：改为先取 `slot = this.lookupBindSlot(nm)`，仅当 `slot !== null` 时调用 `this.emitClearRoot(cellJs, slot, st)`；当 `slot === null`（非局部绑定，如驱动/外层调用方借入的只读/mut 形参，在被拒变异体或 `--unchecked` 下被 `rt.take` 置 `moved`）时统一走 `J.compUnlinkIfMoved(rt, p, st)`。
   - 同时检查 `J.compUnlinkIfMoved`（`run.ts:138-149`）：仅在 `gen.ts` 显式调用的动态移交清根点上，若 `loc.cell` 已置 `moved` 且挂在外层宿主复合根（或外层影子帧 `boundCells`），同步摘除复合根 / 置空外层绑定影子槽（绝不放进 `rt.take` 内部，确保 `gen.ts` 漏清局部根仍被 `STALE_SLOT_NOT_NULLED` 100% 捕获）。
7. **`D378`（`ownership_checker.ts` 4 处文案）**：
   - 将 `ownership_checker.ts` `:140`、`:142`、`:3357`、`:3668` 的“放入内层块 `{ ... }`”统一改为“改为行内临时值传参（如 `f(v.as_mut_slice())`）或抽成小函数以缩窄借用作用域”，零语义变化。
8. **`D379`（SOP §4.3 第 0 步显式连带修复，🔴 Major）**：
   - **4 项门槛逐条核对**：
     1. **同触点**：落在 `gen.ts:4223-4245` `case "OwnExpr"`——与本单 `D377` 完全同一入口；
     2. **规范明文**：`core/02 §3.3` 第 1 条 + 现行语料 `E0214-P2.jn`（`E0214` 仅约束 `UniqueMove`，非 `drop` 钩子内结构性 `SharedValue` 字段/元素允许 `own` 且宿主保持 `Alive`；仅 `drop` 钩子内 `own self.<field>` 标记部分移出）；
     3. **小改动**：~12 行（复用 `sema/predicates.ts` `sharedValueType` + `core/drop_hook.ts` `isDropHook` 判定非 `drop` 钩子 `self` 路径上的带投影 `SharedValue` `OwnExpr`，发射 `rt.use(p, st)`）+ 3 条运行回归 + 1 条 `drop` 钩子对照；
     4. **边界可控**：`impact-predict` 0 语料变化，不扩散跨模块，且直接保障 Wave 3 出口全仓开放 🔴 Major 真正清零（= 0）。

#### 不改什么

- 不改语言规范卷、四大真值源（`next/00`、`next/08`、`next/09`、`library/builtin/*.jni`）或任何 `*.gen.ts` 生成物（若用户拍板要求回填规范文字则按裁定另行确认）；
- 不碰 `decl_check/` 推导引擎重构（切片 C）与 `tools/orchestrator/gates.ts`；
- 不做 `S2.8-Z` 三卷升格状态翻转；
- 不修改全局 `docs/tests/fuzz_seeds.json`（只使用本批次 `docs/orchestrator/batches/B-20261204-wave3-final-red-majors/fuzz_seeds.json`）。

---

### 0.4 失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 归属 | AST 消费点 / 路径 | 失败关闭不变量与触发条件 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `D372` | `gc_guards.ts` `CallExpr`（`FieldExpr` 方法接收者：Case A / B / C） | 当 `tgtTy.kind === "TypeNullable"` 且方法名为 `take` 时，必须无条件置 `handledAsMethod = true`，**绝不**滑入 Case B 按 `asStrongGcForProjection` 发射 `isDirectAutoDeref`；所有未识别投影节点沿用 `peelLastGcEdge` 的 `LowerUnsupportedError("UNKNOWN_EXPR_NODE")` 失败关闭 |
| **FC-2** | `D372` | `jrt.ts` `gcEnterMethodGuard` & `dispatchGcRefBuiltin` | 非 `Nullable` / 非 `GcRef` / 未知方法名（含 `gc fn` 非 `take` 方法与 `null` 非可空方法）一律立即抛 `TypeConfusion`，绝不静默放行或跳过守卫；`E20` 与 `E18` 双向锁死 `gcEnterMethodGuard` `take → Reserve` 分支 |
| **FC-3** | `D373` | `gen.ts` `WhileStmt`（`IsTestExpr` / `&&` 含 `is` / `&&` 无 `is` / `nullable_narrow` / 普通条件）× 全部出口（正常回边 / `fail` / `break` / `continue` / 带标签跳转 / `return` / `raise` / `?` / 可恢复故障） | 所有含 `IsTestExpr` 的条件临时宿主必须挂入迭代外层作用域、经 `rt.unwindTo` 在绑定与 GC 守卫之后严格 LIFO 销毁；不含 `IsTestExpr` 的普通条件临时维持在循环体前 `rt.tend`；`hasOwnBinding` 路径必发 `rt.consumeMatchHost` + `J.compUnlinkIfMoved`，绝不出现 `[UAF]` / `[LEAK]` / `[DOUBLE_DROP]` |
| **FC-4** | `D374b` | `gen.ts` `OptChainExpr` 与 `emitGcSuffixFromObj`（`optField`） | 连续 `OptChainExpr` 链的根表达式必须经 `this.gplace(root)` 求值入 `rt.tmp`（若为右值临时），且整个链仅在最终叶子求值复制；嵌套 `a?.b?.c`（含临时宿主 `mk()?.b?.c`、`gc` 宿主 `g.opt?.b?.c`）零泄漏、零中间浅复制 |
| **FC-5** | `D374a` | `ownership_checker.ts` `checkExpr` `case "field"`（`optional: true`）与 `copyPlace`（赋值 / 绑定 / 返回 / 构造字段 / 只读实参 / 条件判等 / `??` 左侧） | 按 Q1 已拍板方案 A2 在全部消费点一致拦截：所有最外层结果为 `UniqueMove` 的 `T?` `OptChainExpr` 一律报 `E0211`，绝不静默浅复制；非 `UniqueMove` 终点的多跳链走 `rt.optChainPath` 零浅复制 |
| **FC-6** | `D375` | `gen.ts` `closure`（`boxed = true`，`c.mode === "own"`，含 `c.init !== null` 与 `c.init === null`；覆盖 `IdentExpr` / `SelfExpr` / `UnaryExpr("*")` / `FieldExpr` / `IndexExpr` / `CallExpr` / `OwnExpr`）+ `gc_roots.ts` `ClosureExpr` | 所有带初值 `own` 捕获统一经 `OwnExpr` 路径移交并清零源槽 GC 根，同步在 `gc_roots.ts` 登记 `nullifyPoints` 与 `ensureTempRoot`；栈闭包 `boxed = false` 的 `c.mode === "own"` 继续抛 `Unsupported` 失败关闭 |
| **FC-7** | `D376` | `ownership_checker.ts` `placeRoots` / `placeRootsOrTemp` 全部 8 处调用点（`checkBind` `val` 解构 / `guard is` / `erasedOrigin` / `originOf` / `hostLockTokens` / `callApply`） | 凡 `cur.kind === "own"` 且 `this.ownMoves(cur.inner)` 为真，一律返回 `["temp"]`，禁止把移出后的临时宿主误判为原局部位置；`TrivialCopy` / 视图 `W0203` 空操作保持穿透 `cur.inner`（对齐 `D118`） |
| **FC-8** | `D377` | `gen.ts` `OwnExpr` 与 `closure` 无初值 `own` 捕获 | 清根分流以 `this.lookupBindSlot(nm) !== null` 为唯一判据而非仅看语法 `IdentExpr`/`SelfExpr`；非局部槽统一走 `J.compUnlinkIfMoved`，绝不放任 `state === "moved"` 槽残留复合根或外层绑定影子槽；且绝不在 `rt.take` 内静默清根，保证漏清局部根继续被 `STALE_SLOT_NOT_NULLED` 捕获 |
| **FC-9** | `D379` | `gen.ts` `OwnExpr`（结构性投影 `FieldExpr` / `IndexExpr` × `SharedValue` × 是否当前 `drop` 钩子 `self` 路径） | 非 `drop` 钩子 `self` 路径上的结构性 `SharedValue` 投影（`sharedValueType === "yes"`）发 `rt.use(p, st)`；`drop` 钩子内 `own self.<field>` 保持 `rt.take` 标记部分移出以让第 2 阶段跳过；`UniqueMove` / 未定泛型绝不误入 `rt.use` 分支 |
| **FC-10** | `D378` | `ownership_checker.ts` 诊断文案与 `FIX` 映射 | 全仓 `compiler/src/` 零残留“放入内层块 `{ ... }`”引导，且不改变任何诊断码或触发条件 |

---

### 0.5 探针维度、原型实测摘要与撤回变异规划

#### 原型实测摘要（导出副本 `/tmp`，原型代码未提交；探针已提交至 [`docs/design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/step0_repro.jn)）

- **原型改动**：仅在导出副本修改 `compiler/src/verify/ownership_checker.ts` 两处——① `placeRoots`（`:3204`）对 `cur.kind === "own" && this.ownMoves(cur.inner)` 返回 `["temp"]`（`D376`）；② `checkExpr` `case "field"`（`:5367-5378`）对最外层 `e.optional && classify(tyOf(e)) === "unique"` 报 `E0211` 并对链式 `e.optional` 穿透中间段（`D374a` 推荐方案 A2）。
- **全仓 `impact_scan.ts` 实测（8,050 个 `.jn`/`.jni` 文件，耗时 79.6 秒）**：
  - 可比文件：8,050；相同：**8,049**；新增拒绝：**1**；新增接受：**0**；其他诊断变化：**0**。
  - 唯一新增拒绝：`docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（错误 0→2，精确命中第 50 行两处 `peek_opt(w?.r)` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）。全仓既有语料 **0 误拒、0 回归**。

#### 撤回变异规划（实施阶段在导出副本逐刀执行，每刀必红）

- **M1（`D372`）**：撤回 `gc_guards.ts:1106` Case A 无条件 `handledAsMethod = true` → `H05`/`H05c` `E20` 回归报 `illtyped` 变红（另附 M1b 撤回 `gcEnterMethodGuard` `take → Reserve` 分支验证 `E20`+`E18` 变红）；
- **M2（`D373`）**：将 `whileStmt` 含 `is` 路径的 `rt.tend` 移回循环体之前（并撤回 `consumeMatchHost`）→ `D373a`/`b`/`c` 运行回归报 `[UAF]` 变红；
- **M3（`D374`）**：撤回 `OptChainExpr` 的 `gplace` 托管与 `D374a` 裁定修复 → `D374a`/`b` 及 `w?.r?.n` 报 `[DOUBLE_DROP]`/`[LEAK]` 变红；
- **M4（`D375`）**：将 `closure` 带初值 `own` 捕获改回 `this.gv(c.init)` → `D375` 运行回归报 `[DOUBLE_DROP]` 变红；
- **M5（`D376`）**：撤回 `ownership_checker.ts` `placeRoots` 对 `own` 的 `["temp"]` 判定 → `val (c, d) = own tmp` 与 `guard (own opt) is some(x)` 漏报 `E0207` 变红；
- **M6（`D377`）**：撤回 `gen.ts` `OwnExpr` 对 `lookupBindSlot === null` 的 `J.compUnlinkIfMoved` 兜底 → `make_cb(own c)` 在 `stress` 审计下报 `[STALE_COMPOSITE_NOT_CLEARED]` 变红；
- **M7（`D379` 连带修复）**：撤回 `gen.ts` `OwnExpr` 对非 `drop` 钩子结构性 `SharedValue` 投影的 `rt.use` 分流 → `D379a`/`b`/`c` 报 `[READ_MOVED]` 变红。

#### 本批次 Fuzz 种子规划（按编排器号段规范）

- 本批次号段：`[643230000, 643231000)`（已核对全局 `docs/tests/fuzz_seeds.json` 与 `docs/orchestrator/batches/`，零碰撞）。
- 实施阶段拟新建 `docs/orchestrator/batches/B-20261204-wave3-final-red-majors/fuzz_seeds.json`，按序登记 `643230000`（常规档）、`643230001`（`--gc-audit=stress` 档）、`643230002`（`--gc-fault` 档），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

### 0.6 `impact-predict`（按 Q1 已拍板方案 A2）

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

### 0.7 已拍板裁定

- **Q1（`D374a` 规范裁定，2026-12-04 用户拍板选 A2）**：见 [`T-20261204-wave3-final-red-majors_Q1.md`](../../orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md)——最外层结果为 `UniqueMove` 的 `T?` 可选链统一报 `E0211_IMPLICIT_MOVE_FORBIDDEN`（覆盖 `peek_opt(w?.r)`、`val x = w?.r`、`return w?.r`、`if w?.r != null` 等全部消费点），多跳链中终点非 `UniqueMove`（如 `w?.r?.n`、`mk_wrap()?.r?.n`）允许经 `rt.optChainPath` 无拷贝链式下钻。

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`D372` `gcEnterMethodGuard` `take → Reserve` 分支锁死口径**：核实 `gcEnterMethodGuard` 仅在 `selfMode === "Dynamic"`（`--unchecked` 或无静态 `TypeNullable` 信息路径）可达；拟在保留 `E18`（`jrt_tests.ts:8329`）单测基础上，于 `E20`（`exec_tests.ts`）补一条 `--unchecked` 动态接收者 `.take()` 用例，使撤回该分支时 `E20` 与 `E18` 双红。依据：交接单 §0 第 1 条及 `docs/ledger/compiler.md#d372` 关闭条件。
2. **`D377` 台账事实核正**：实测 `seed=180747009` 变异体 `make_cb(own c)` 已被检查器报 `E0211` 拒绝（非原台账所写“`check` 零诊断放行”），审计缺陷根因是 `gen.ts:4237-4243`（及 `:2352`）对 `lookupBindSlot(nm) === null` 的非局部形参槽漏走 `J.compUnlinkIfMoved`。拟在实施阶段仅修 `gen.ts` / `J.compUnlinkIfMoved` 并在 `D377` 轨迹补记事实核正，不改动检查器 `E0211` 判定。依据：`core/02 §2.1`、`§3.1` 第 4 条与 `corpus.ts:405`（`exec_tests.ts:8136`）。
3. **`D379` 按 SOP §4.3 纳入本单连带修复**：第 0 步 `OwnExpr` 全分类审计新检出的基线既有 🔴 Major `D379`（结构性 `SharedValue` 字段/元素非 `drop` 钩子内 `own` 触发 `[READ_MOVED]`）满足 SOP §4.3 全部 4 项门槛，拟随本单一次根治，确保本单合入后全仓开放 🔴 Major 真正归零（= 0）解锁 `S2.8-Z`。依据：`docs/rules/implementation_sop.md §4.3`、`core/02 §3.3` 第 1 条与 `E0214-P2.jn`。

---

## 需留意事项（告知）

1. **新登记基线既有 🔴 Major `D379` 并作为 SOP §4.3 连带修复一并闭环**：第 0 步对 `OwnExpr` 全分类审计时在基线 `eb381c62` 检出：非 `drop` 钩子内对 `SharedValue` 投影（结构字段/元组分量/定长数组/`Vec` 元素/非 `drop` `own self.s`）写 `own`，检查器按 `core/02 §3.3` 与 `E0214-P2.jn` 放行并保持宿主 `Alive`，但 `gen.ts` 发射 `rt.take` → `jrt.moveField` 标为已移出，后续读取触发 `[READ_MOVED]`。已领号 `D379` 并随本单同入口根治；实施期经 `S2.8-4` 绕检测试 `s2_8_bypass_tests.ts:412` 校验进一步确认：经强 `gc` 边的投影（`own g1.s`）静态属 `E0208` 拒绝，绕检运行期须保留 `rt.take` 以稳定触发 `[READ_MOVED]`，已在 `gen.ts` `placeCrossesGc` 与 `ownership_checker.ts:4260` 精确对齐。
2. **`D377` 台账事实核正**：实测 `seed=180747009` 原样复现体 `make_cb(own c)` 在基线已由 `jenny check` 报 `E0211` 拒绝（非原台账记录的“零诊断放行”），原记录种子 `180747003` 因语料扩充偏移不再命中；审计缺陷根因是 `gen.ts` `OwnExpr`（及闭包无初值 `own` 捕获）对借入形参仅清本帧影子槽而漏对 `rt.place(c)` 底层宿主槽调 `J.compUnlinkIfMoved`，已在台账 `D377` 状态轨迹追加核正并补全双轨回归。
3. **`D376` 同类路径扩展覆盖**：除 `val (c, d) = own tmp` 外，`guard (own opt) is some(x) else { ... }` 存在同源漏报 `E0207` + 运行 `[UAF]`；在 `ownership_checker.ts` `placeRoots` 单一定义处修复后两路径同步根治（已补 `E0207-N89`/`E0207-N90`）。
4. **`patch_census.py` `F` 项 `+1` 说明**：`backend/js/gen.ts` 新增 `FnCtx.isDropHook?: boolean`（只读帧级元信息，用于 `D379` 区分 `drop` 钩子内 `own self.<field>`），不属平行状态表，且 `S/T/R/W/K/G` 全部 `+0`。

---

## 流程摩擦

无。

---

## 实施记录（G2–G5，2026-12-04，`agy-code`）

### 1. G2 先写用例跑红实录（实施前基线）

- 新增 10 个规范语料（1 反例分支 = 1 文件）：`E0211-N125/N126/N127/N128/P29`、`E0207-N89/N90/P40`、`E0214-N11/P4`；实现前在基线上实测 `E0211-N125/N126/N127` 与 `E0207-N89/N90` 均零诊断放行（跑红）。
- 新增 2 个拆分复现探针（不改历史 `step0_new_majors_repro.jn`）：`docs/design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_step0/d373_d374b_d375_pos_repro.jn` 与 `d374a_neg_repro.jn`。
- 新增 `E20` 7 组端到端执行回归（`exec_tests.ts` #192–#198）与 `E18` 1 组 `gcEnterMethodGuard` 三分支单测（`jrt_tests.ts` #144）；实现前在基线上即于 `D372` `local_fn_some: illtyped` 跑红。

### 2. G3 改动清单与 FC 落点映射（提交 `d73ba929`）

| 缺陷 | 解决性质 | 修改文件与核心落点 | 对应失败关闭防线 |
| :--- | :-: | :--- | :--- |
| `D372` | 根本 | `compiler/src/backend/lower/gc_guards.ts`（Case A `c.name === "take" && tgtTy.kind === "TypeNullable"` 无条件置 `handledAsMethod = true`）；`compiler/tests/runtime/jrt_tests.ts` #144 + `exec_tests.ts` #192 锁死 `jrt.ts` `gcEnterMethodGuard` 三处 `take → Reserve` 分支（`v0 === null` `:4131`、`v0.obj.isFn` `:4142`、通用 `Node` 兜底 `:4160`） | `FC-1`、`FC-9` |
| `D373` | 根本 | `compiler/src/backend/js/gen.ts`（`isTestHasBinding` + `whileStmt` / `seqCond`：含绑定 `IsTestExpr` 采用双层作用域 `rt.enter()` 托管条件临时宿主 + `rt.consumeMatchHost` + `J.compUnlinkIfMoved` + 全退出路径 `rt.unwindTo(lp.outer)`；无绑定 `some(_)`/`null` 仍于循环体前 `rt.tend`，严格对齐 `core/02 §3.4` 第 9 条） | `FC-2`、`FC-10` |
| `D374` | 根本 | `compiler/src/verify/ownership_checker.ts`（`checkExpr` `field` 对最外层 `e.optional && classify(tyOf(e)) === "unique"` 一律报 `E0211`，跳过多跳中间 `optional` 段不误报）；`compiler/src/backend/js/gen.ts`（`OptChainExpr` 展平连续 `?.` 段并经 `this.gplace(root)` 托管临时宿主）+ `compiler/runtime/jrt.ts`（新增 `optChainPath`，`optChain` 委托其实现） | `FC-3`、`FC-4` |
| `D375` | 根本 | `compiler/src/backend/js/gen.ts`（`isOwnablePlaceExpr` 仅对位置型初值包装 `OwnExpr`，右值初值保持 `gv`）；`compiler/src/backend/lower/gc_roots.ts`（`OwnExpr` 与 `ClosureExpr` 带初值 `own` 捕获统一覆盖 `IdentExpr` 与 `SelfExpr` 置空点） | `FC-5` |
| `D376` | 根本 | `compiler/src/verify/ownership_checker.ts`（`placeRoots` 在 `cur.kind === "own"` 且 `this.ownMoves(cur.inner)` 为真时返回 `["temp"]`，TrivialCopy/视图 `W0203` 空操作保持穿透） | `FC-6` |
| `D377` | 根本 | `compiler/src/backend/js/gen.ts`（`OwnExpr` 与闭包无初值 `own` 捕获均先按本帧槽 `emitClearRoot`，再无条件对 `p` 底层宿主槽调 `J.compUnlinkIfMoved`）；`compiler/src/backend/js/run.ts`（`J.compUnlinkIfMoved` 同步调 `rt.gcClearMovedCellRoot`）；`compiler/runtime/jrt.ts`（新增 `gcClearMovedCellRoot` 清理已 `moved` 宿主槽对应的外层影子槽） | `FC-7` |
| `D378` | 根本 | `compiler/src/verify/ownership_checker.ts`（`:140`/`:142` `fixRecipe` 及 `:3357`/`:3668` 冻结/独占借用正文全部改为推荐行内临时传参或抽成小函数） | `FC-8` |
| `D379` | 根本 | `compiler/src/backend/js/gen.ts`（`FnCtx.isDropHook` + `isSharedValueExprType` 复用 `sema/predicates.ts:sharedValueType` + `placeCrossesGc` 对齐 `ownership_checker.ts:4260` `E0208`；非 `drop` 钩子 `self` 且不跨强 `gc` 边的 `SharedValue` 投影发射 `rt.use`，`drop` 钩子 `own self.<field>` 与跨 `gc` 边投影保持 `rt.take`） | `FC-7` |

- **临时措施**：无新增 `// TEMP(...)`，8 项均为**根本解决**。

### 3. G4 提交态实测结果（`d73ba929` 导出副本 `/tmp/jenny-g4-curr-d73ba929`）

- **类型检查**：`(cd compiler && npm run typecheck && npx tsc -p .) && npm --prefix tools run typecheck` → **0 错误**。
- **全量回归 `node tools/regress.ts`**：**46 / 46 项通过**（总耗时 205.8s），关键分项：
  - `E1` grammar-check ✅、`E2` diag-check ✅、`E3` attr-check ✅、`E26` builtin-check ✅
  - `E16` spec_corpus：**3093 / 3093 通过**（总 3115 条，128/128 码具正反例，gap 18，known 4）
  - `E18` jrt_tests：**144 passed**；`E20` exec_tests：**198 passed**；`E21` ownership_tests：**22 passed**；`E22` view_closure_tests：**17 passed**
  - `E23` 参考执行差分：**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**
  - `E24` 差分模糊：**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**
  - `E36` typeOf 写入冲突：**冲突 0 个**；`E37` 模块级状态登记守卫：**一致（runtime 0 项）**；`E43` 导入方向守卫：**0 违规**；`E44` gc_lower_tests：**29 / 29**；`E46` fuzz_ops_tests：**21 / 21**
- **回测清单 `node tools/regress.ts --catalog`**：出处 **314** 个 ID，清单 **314** 个 ID，一致。
- **影响面扫描 `node tools/impact_scan.ts "$BASE" "$CURR"`**：
  - 可比文件 8,050 个：**相同 8,049，新增拒绝 1，新增接受 0，其他诊断变化 0**。
  - 唯一新增拒绝：`docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn:50:19` 与 `:50:36`（`E0211_IMPLICIT_MOVE_FORBIDDEN`）——与第 0 步 `impact-predict` 100% 一致，**预测外影响 0**。
- **补丁统计 `python3 docs/tests/patch_census.py "$CURR/compiler" "$BASE/compiler"`**：
  - 合计：`S=78 (+0)`、`F=28 (+1，gen.ts FnCtx.isDropHook)`、`T=9 (+0)`、`R=264 (+0)`、`W=128 (+0)`、`K=45 (+0)`、`G=11 (+0)`。
- **文档审计 `node compiler/tools/docs_audit.ts`**：`AGENTS.md` 5.3 KB、`MEMORY.md` 37.0 KB（§1 4.3 KB）、失效链接 **0 个**（223 个文件）。
- **定向探针与基线复现 100% 清零**：
  - `H05`/`H05b`/`H05c`（`bash docs/design/archive/v0.2-acceptance-probes/2026-12-03_jrt_fault_teardown_fixes_probes/run_probes.sh "$PWD/compiler"`）：全部 `pass | leaks=[]`。
  - 拆分探针 `d373_d374b_d375_pos_repro.jn`：`run：5 项，通过 5，未通过 0`。
  - 拆分探针 `d374a_neg_repro.jn`：`check：共 2 条诊断（2 错误，0 警告）`（两处 `E0211_IMPLICIT_MOVE_FORBIDDEN`）。
  - `D378` 零残留复核：`grep -rn "放入内层块\|内层块 \`{ \.\.\. }\`" compiler/src/ compiler/tests/ docs/tests/` → `compiler/src/` 与 `docs/tests/` **0 命中**（仅 `exec_tests.ts:12149/12151` 反向断言串本身）。
  - `D377` 历史复现种子 `180747009`（`--n 3000 --gc-audit=stress`）：变异体 2000，290,543 步，R5b 0，**健全性缺陷 0 / 审计缺陷 0**。
- **本批 3 档 3000 次新种子 Fuzz（`docs/orchestrator/batches/B-20261204-wave3-final-red-majors/fuzz_seeds.json`）**：
  - 标准档 `seed=643230000`（`--n 3000`）：变异体 2061，253,851 步，R5b 0，**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**。
  - `--gc-audit=stress` `seed=643230001`（`--n 3000`）：变异体 2078，356,033 步，R5b 0，**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**。
  - `--gc-fault` `seed=643230002`（`--n 3000`）：变异体 1589，1,520,569 步，R5b 0，**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**（`rc_only` 评估 165 次，域结束检出预期残余强环 14 次）。

### 4. G4 撤回变异实测（导出副本 `/tmp/jenny-g4-curr-d73ba929`，全部变红后已清理 `/tmp`）

| 编号 | 撤回目标 | 靶标命令 | 实测红灯输出原行 |
| :-: | :--- | :--- | :--- |
| **M1** | `gc_guards.ts` Case A `handledAsMethod = true` 移回 `if (peeled && !peeled.nullable)` | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: local_fn_some 须正常运行通过，实得 illtyped: jrt：gc fn 上没有内建方法 take @d372_gc_nullable_take.jn:11:28` |
| **M1b-1** | `jrt.ts:4131` `gcEnterMethodGuard` `v0 === null` `take → Reserve` | `jrt_tests.ts` | `TypeConfusion [Error]: jrt：null 上未定义方法 take @t`（`jrt_tests.ts:8664`） |
| **M1b-2** | `jrt.ts:4142` `gcEnterMethodGuard` `v0.obj.isFn` `take → Reserve` | `jrt_tests.ts` | `TypeConfusion [Error]: jrt：gc fn 上没有内建方法 take @t`（`jrt_tests.ts:8338`） |
| **M1b-3** | `jrt.ts:4160` `gcEnterMethodGuard` 通用 `Node` 兜底 `take → Reserve` | `jrt_tests.ts` | `TypeConfusion [Error]: jrt：gcEnterMethodGuard 未找到方法 Node.take @t`（`jrt_tests.ts:8664`） |
| **M1b-exec** | `jrt.ts:4142` `gcEnterMethodGuard` `v0.obj.isFn` `take → Reserve` | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: hit_gc_fn 被 gcEnterMethodGuard 误拒：jrt：gc fn 上没有内建方法 take @d372_unchecked_dyn_guard.jn:5:10` |
| **M2** | `gen.ts` `whileStmt` 含绑定分支在循环体前提前 `rt.tend` | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: w_borrow_and_continue 须正常运行通过，实得 violation: [UAF] 位置 <临时> 的存储已释放 @d373_while_is_temp.jn:34:3` |
| **M3a** | `ownership_checker.ts` 最外层 `e.optional && classify === "unique"` 报 `E0211` | `spec_corpus.ts` | `E0211-N125 / E0211-N126 / E0211-N127 ❌ 失败（缺 E0211）` |
| **M3b** | `gen.ts` `OptChainExpr` `gplace(root)` 撤回为 `gv(root)` | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: run_optchains 须正常运行通过，实得 leak: [LEAK] strbuf String（分配于 d374_optchain_a2.jn:5:74）结束时仍存活 ...` |
| **M4** | `gen.ts` `closure` 带初值 `own` 捕获撤回为 `this.gv(c.init)` | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: run_d375 须正常运行通过，实得 violation: [DOUBLE_DROP] 堆块 i64（分配于 d375_closure_own_init.jn:10:40）被重复释放 @d375_closure_own_init.jn:18:3` |
| **M5** | `ownership_checker.ts` `placeRoots` `ownMoves(cur.inner)` 返回 `["temp"]` | `spec_corpus.ts` | `E0207-N89 / E0207-N90 ❌ 失败（缺 E0207）` |
| **M6** | `gen.ts` `OwnExpr` 无条件 `J.compUnlinkIfMoved` 撤回 | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: D377 不得触发 GC 审计违例，实得 violation: [GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED] 复合根 #4(stack_local:<驱动持有 c>) 宿主槽 <驱动持有 c> 已移交（moved），但 trace_fn 仍返回 1 条残留强边 @d377_rej.jn:4:10` |
| **M7** | `gen.ts` `OwnExpr` 非 `drop` 钩子 `SharedValue` 投影 `rt.use` 分流撤回 | `exec_tests.ts` | `AssertionError [ERR_ASSERTION]: run_d375 须正常运行通过，实得 violation: [READ_MOVED] 字段 BoxS.s 已移出 @d375_closure_own_init.jn:18:38` |

### 5. 没做 / 交接

- **未做项**：无（交接单与第 0 步核对补充全部要求均已落实；不改规范、四真值源、`library/`、`decl_check/`、`gates.ts`、历史 `step0_new_majors_repro.jn`、`view_conversion_and_dyn_origin_proposal.md` 与全局 `docs/tests/fuzz_seeds.json`）。
- **交接给 `claude-acceptance`**：
  - `docs/ledger/compiler.md` 中 `D372`～`D379` 已全部推进至 `待验收`（仅追加状态轨迹，未改写历史行）。
  - 本单当前状态：**🔎 自检通过，待独立验收**；验收通过后由验收线将 `D372`～`D379` 推进为 `已验收` 并核对全仓开放 🔴 Major 正式归零（= 0）以解锁 `S2.8-Z`。
