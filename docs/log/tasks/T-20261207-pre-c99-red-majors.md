# T-20261207-pre-c99-red-majors：`C99-0`（及 `P39-1`）前红牌清零单（关 🔴 `D381` + 🔴 `D386` + 顺带 🟡 `D387`）

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步设计卡已提交，待核对线放行）
- **来源：** [`docs/handoff/T-20261207-pre-c99-red-majors.md`](../../handoff/T-20261207-pre-c99-red-majors.md)、[`docs/ledger/compiler.md`](../../ledger/compiler.md)（`D381`、`D386`、`D387`）
- **批次：** `B-20261207-pre-c99-red-majors`
- **分支和起点：** `orch/T-20261207-pre-c99-red-majors`，基准 `HEAD` = `85ab3753`（对照基准：`develop`）

---

## 0. 第 0 步设计卡

### 0.1 基线复现与现状断言（`HEAD @ 85ab3753` 导出副本实测）

| 台账 | 严重度 | 复现命令 / 探针 | 基线实测输出（verbatim 摘录） | 精准落点（`文件:行号`） |
| :--- | :-: | :--- | :--- | :--- |
| **`D381`** | 🔴 Major | `node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn` 与 `run --fn u_vec_drop` / `u_stack_loop` / `u_vec_realloc`；另加 [`d381_local_and_expr_gc_view.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/d381_local_and_expr_gc_view.jn) | 官方探针：`check：零诊断通过。`；三函数运行全报 `violation [STALE_REF] 切片视图的缓冲区……已重新分配或释放`（`:12:10`、`:25:31`、`:37:10`）。扩展探针中，仅签名形参/返回值报 `E0203`，函数体内 `val b1 = new gc Box { … }`、实参位、丢弃位、分支位、`var h: heap? Box = null`、`var g: gc? []i64 = null`、`var gw: gc(weak) Box = null` 及 `new heap own raw_box` 均漏报 `E0203` | `compiler/src/verify/decl_check/bounds.ts:504,559-566,1250,1459,1508-1511`（`inFnWithBody === true` 跳过 `heap`/`gc` 与 `Vec`/`SlotBuf`/`SlotPut` 的 `E0203`）；`compiler/src/verify/decl_check/check.ts:948`（`checkNewExprRules` 传 `inFnWithBody = true`）；`compiler/src/verify/ownership_checker.ts:1948-1959`（`checkBind` 将 `checkViewContainer` 放在 `if (this.isViewTy(ty))` 内，而 `borrow_cfg/types.ts:644,665` 中 `star` 与 `isRefSentinel` 均非视图；`alloc:5780` 仅覆盖 `new heap Struct { … }`） |
| **`D386`** | 🔴 Major | [`d386_const_generic_methods.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/d386_const_generic_methods.jn) 与 [`d386_const_generic_adv.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/d386_const_generic_adv.jn)；另测跨包 `ConstRes<4, i64>.drop` 效果传导 | `d386_const_generic_methods.jn`：`check：零诊断通过。`；`run --fn u_double_own` 报 `violation [READ_MOVED] 槽 ro 已移交 @:16:3`；`run --fn u_stale_slice` 报 `violation [STALE_REF] 切片视图的缓冲区……已重新分配或释放 @:23:10`。`d386_const_generic_adv.jn`（`<const N, T>`、`const CAP`、trait 默认方法、`@operator("[]")`）：`check：零诊断通过。`。跨包 `ConstRes<4, i64>.drop` 漏报调用包 `E0204` | `compiler/src/verify/borrow_cfg/build.ts:118,136,143-144,158,169,196,226-227,230,672-673,1262,1566,1585`（`coreType` 过滤 `TypeConstArg` 却留住标识符形 `N`/`CAP`，且 `structInfo`/`EnumDecl`/`implTps` 过滤 `!tp.isConst`，致 `ConstBuf<T, N>` 为 2 参而 `ConstBuf<i64, 4>` 为 1 参、`N` 不在 `implTps`）；`compiler/src/verify/borrow_cfg/types.ts:113,1113,1150,1160,1176`（`matchCorePattern` 全返 `null`）；`compiler/src/verify/effect_inferencer.ts:236,574,725-731,1428-1447,2160,2198-2200`（`implTpNames` 与 `structTypeParams` 过滤 `!tp.isConst` 致 `unifyImplTarget` 对 `const` 实参失败、`structTypeParams` 错位） |
| **连带项（`D386` 同触点）** | — | `borrow_cfg/build.ts:1587` vs `:1680` 代码核对 | Pass 1 `:1587` 生成 `implId = "${traitName ?? ""}\|${serCore(target)}${canonImplBoundsSuffix(item, boundCtx)}"`，Pass 2 `:1680` 生成 `implId = "${traitName ?? ""}\|${serCore(target)}"`（漏拼约束后缀），致带约束 `impl<T: NonView, const N: isize> ConstBuf<T, N>` 在 `ownership_checker.ts:3884` `calleeKey` 查不到 `FlowImpl`、静默回退 `FlowContract` | `compiler/src/verify/borrow_cfg/build.ts:1587,1680` |
| **`D387`** | 🟡 Minor | [`d387_ensures_excl_view.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/d387_ensures_excl_view.jn)（`t_slice_reborrow_and_release` / `t_dyn_reborrow_and_release` / `t_fallible` / `t_ensures_fail`） | `check：零诊断通过。`；基线运行 `t_slice` / `t_slice_len` / `t_dyn` / `t_fallible` 四例全部报 `fault EXCLUSIVE_VIOLATION: 经已释放的独占借用标签 #1（创建于 …）执行读访问` | `compiler/src/backend/js/gen.ts:2679-2690`（`rt.decl("result", ${v}, false, ${st})` 将返回值放入临时 `ensures` 作用域，退出时 `rt.exit(st)`）；`compiler/runtime/jrt.ts:4739,4859`（`exit` / `discardScopesAndTempsTo` 对所有 `wasAlive` 槽无条件执行 `releaseExclTagsInValue(c.value)`，提前释放了返回值携带的独占标签） |

---

### 0.2 编译器全流水线逐阶段触点扫描（对照 `compiler_architecture_guide.md` §1）

| 流水线阶段 | 涉及模块 | 本单触点 | 平行状态表 / 裸名表核查 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `frontend/`、`syntax/`、`verify/syntax_checker.ts` | 无改动 | 无 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/` | 无改动 | 无 |
| 2b. Core 类型表示 | `core/types.ts` | **`D386`**：`CoreType` 增加 `{ readonly kind: "const"; readonly value: string }`；`coreTypeEq` 与 `matchCorePattern` 增 `case "const"` | **0 新增状态表**（结构值类型，无模块级状态） |
| 3a. 语义检查（类型与声明） | `verify/decl_check/bounds.ts`、`verify/decl_check/check.ts`、`verify/decl_check/type_utils.ts`（只读核查） | **`D381`**：消除 `inFnWithBody` 分流，将 `heap`/`gc`/`gc(weak)`/`handle`/`borrow` 具体视图载荷 `E0203` 与 `Vec`/`SlotBuf`/`SlotPut` 视图元素 `E0203` 统一收拢到 `bounds.ts`（`checkRefCtorInnerBoxable` + `walkTypes`）与 `check.ts`（`checkNewExprRules`）唯一定义处 | **0 新增状态表**（删除 `WalkFrame.inFnWithBody` 字段与平行分流） |
| 3b. 语义检查（借用与所有权） | `verify/borrow_cfg/build.ts`、`verify/borrow_cfg/types.ts`、`verify/ownership_checker.ts`、`verify/arena/arena_ownership.ts` | ① **`D381`**：删除 `ownership_checker.ts` 中平行实现的 `checkViewContainer` 及其 3 处调用（`:1052`/`:1054`/`:1958`）与 `alloc:5780` 重复 `E0203`；② **`D386`**：`build.ts` 保留 `TypeConstArg` 为 `{ kind: "const" }` 与 `structInfo`/`EnumDecl`/`ImplDecl`/`typeAliases` 全位位置对齐，修复 `:1680` `implId` 漏拼约束后缀；`borrow_cfg/types.ts`、`ownership_checker.ts`、`arena_ownership.ts` 补齐 `case "const"` | **0 新增状态表**（消除 1 套平行检查器，`ownership_checker.ts` `W` 净减 1；`E37` 零新增模块级状态） |
| 3c. 语义检查（效果推导） | `verify/effect_inferencer.ts` | **`D386`**：`structTypeParams` 保留 `(string \| null)[]` 位置对齐；`implTpNames`、`:2160`、`typeDropEff`（`:2198-2200`）与 `unifyImplTarget` 纳入 `const` 泛型形参匹配 | **0 新增状态表** |
| 4a. 共用降级层 | `backend/lower/` | 无改动（`E43` 导入方向不变） | 无 |
| 4b. 参考后端与运行时 | `backend/js/gen.ts`、`compiler/runtime/jrt.ts` | **`D387`**：`jrt.ts` `Cell` 增只读构造字段 `preserveExcl: boolean`（默认 `false`），`decl` 透传可选参数，`exit`（`:4739`）与 `discardScopesAndTempsTo`（`:4859`）对 `preserveExcl` 槽跳过 `releaseExclTagsInValue`；`gen.ts:2683` `ensures` 的 `"result"` 槽传 `preserveExcl = true` | **0 新增状态表**（不新增全局表或运行期原语） |
| 5. 真值源、生成物、形式化、库、语料 | 四大真值源、`*.gen.ts`、`formal/`、`library/`、`compiler/tests/`、`docs/ledger/compiler.md` | 四大真值源、`*.gen.ts`、`formal/`、`formal_diff.gaps.json`、`library/` **零改动**（`formal_diff` 已含 `mat.gc.str`/`mat.gcWeak.str`/`mat.gc.dyn`/`mat.gc.fn` 且 238/238 全绿）；仅新增 `spec_corpus` 正反例、`exec_tests`/`jrt_tests`/`type_tests` 回归、更新 `E0302-N1.jn` / `E0515-N40.jn` 的 `// expect`（见确认项 #1）及追加台账状态轨迹 | 无 |

#### 逐文件检索目录与关键词/正则清单（供验收线同口径复核）

- **`D381` 全部 `E0203` / `inFnWithBody` / `checkViewContainer` 入口检索**：
  - `grep -rn 'inFnWithBody\|checkViewContainer\|E0203-container' compiler/src/ compiler/tests/`
  - `cd compiler && node tools/sym.ts checkRefCtorInnerBoxable --callers && node tools/sym.ts checkViewContainer --callers`
  - `grep -n 'E0203' compiler/src/verify/decl_check/*.ts compiler/src/verify/ownership_checker.ts`
  - 核查结论：`checkRefCtorInnerBoxable` 仅 2 处调用（`bounds.ts:1250` `walkTypes`、`check.ts:948` `checkNewExprRules`）；`checkViewContainer` 仅 3 处调用（`ownership_checker.ts:1052,1054,1958`），测试无任何 `E0203-container` 依赖。
- **`D386` 全部 `isConst` / `TypeConstArg` / `implTps` / `matchCorePattern` / `CoreType` 消费点检索**：
  - `grep -rn -E 'isConst|implTps|matchCorePattern|selectMethodSig|selectOperator|TypeConstArg' compiler/src/verify/borrow_cfg/ compiler/src/verify/ownership_checker.ts compiler/src/verify/effect_inferencer.ts compiler/src/core/types.ts`
  - `grep -rn 'CoreType' compiler/src/ compiler/tests/ compiler/tools/`
  - `grep -n 'switch (.*\.kind)' compiler/src/verify/borrow_cfg/types.ts compiler/src/verify/ownership_checker.ts compiler/src/verify/arena/arena_ownership.ts compiler/tests/sema/type_tests.ts`
  - 核查结论：全仓 `CoreType` 详尽 `switch` 经 `tsc -p .` 实测确认覆盖 7 个文件（`core/types.ts`、`borrow_cfg/build.ts`、`borrow_cfg/types.ts`、`ownership_checker.ts`、`arena/arena_ownership.ts`、`decl_check/type_utils.ts`、`tests/sema/type_tests.ts`），无浅拷贝丢键风险。
- **`D387` 全部 `rt.decl` / `releaseExclTagsInValue` / `Cell` 构造点检索**：
  - `grep -n 'rt\.decl(' compiler/src/backend/js/gen.ts`（共 30 处，仅 `:2683` `"result"` 为返回契约只读观察槽；其余 `owned = false` 为 `mut`/接收者形参、闭包借用捕获、`val/var d: dyn/mut dyn` 与 const 参数，仍须在离开其词法作用域时释放独占标签）
  - `grep -n 'new Cell(\|releaseExclTagsInValue\|exclOwned' compiler/runtime/jrt.ts`（`new Cell` 仅由 `jrt.ts` 内部构造，无浅拷贝 `Cell` 的位置）。
  - 同类守卫核查：`borrow` / `handle` / `arena` 守卫返回值在 `ensures` 作用域中因 `c.owned === false` 本就不走 `dropValue`（不会误调 `dropGuard`）；而 `arena(mut) []T.get_mut()?` 产出守卫的 `view.exclTag` 在 `releaseExclTagsInValue` `:2079-2083` 处理，经 `preserveExcl = true` 一并受到保护。

---

### 0.3 改什么 / 不改什么

#### 改什么（3 条主项 + 1 条 SOP §4.3 连带修复项；全部为“根本”解决、0 临时补丁）

| 项 | 根因类 | 唯一定义处 | 修法摘要 | 修法性质 |
| :--- | :--- | :--- | :--- | :--- |
| **1. `D381`（🔴 Major）** | 平行实现切分（`inFnWithBody` + `checkViewContainer`）导致函数体内局部标注与表达式位 `new gc`/`new heap` 漏检 `E0203` | `compiler/src/verify/decl_check/bounds.ts`（`checkRefCtorInnerBoxable` + `walkTypes`）与 `decl_check/check.ts`（`checkNewExprRules`） | 删除 `bounds.ts` 的 `inFnWithBody` 标志与分支，令 `checkRefCtorInnerBoxable` 对全部非 `shared`/`raw`/`arena` 引用构造器（`heap`/`gc`/`gc(weak)`/`handle`/`borrow`）的具体视图载荷一律报 `E0203`（`dedupSameLine = true` 时按 `hasDiagAt(dc, E0203, span, true)` 避免 `val b: gc Box = new gc Box { … }` 同行双报），令 `walkTypes` 对 `Vec`/`SlotBuf`/`SlotPut` 的具体视图实参一律报 `E0203`（含 `exclusiveRejectedIdx` 分支，保 `E0515-N84`）；同步删除 `ownership_checker.ts` 中平行实现的 `checkViewContainer` 及其 3 处调用与 `alloc:5780` 重复判断；同步更新 `E0302-N1.jn`（`E0203, E0302`，对齐 Lean 4 `formal_diff` 11 格）与 `E0515-N40.jn`（`E0203, E0515`，补齐第 11 行 `new heap s.as_str()` 按 `R02 §8.2` 应报的 `E0203`） | **根本**（消除平行实现，规则回到唯一定义处，`ownership_checker.ts` `W` 净减 1） |
| **2. `D386`（🔴 Major）** | `borrow_cfg` 与 `effect_inferencer` 剥离 `TypeConstArg` / `!tp.isConst` 致常量泛型实参与 `impl` 模式长度/变量集失配 | `compiler/src/core/types.ts`、`borrow_cfg/build.ts`、`borrow_cfg/types.ts`、`effect_inferencer.ts` | ① `CoreType` 增 `{ kind: "const"; value: string }`，`coreTypeEq`/`matchCorePattern` 精确比对常量实参；② `build.ts` 中 `coreType`/`expandSurfaceTypeAlias`/`structInfo`/`EnumDecl`/`ImplDecl` 停止过滤 `TypeConstArg` 与 `!tp.isConst`，保持全部形参/实参 1-to-1 位置对齐与 `implTps` 包含常量变量位（`BcFn.typeParams` 与 `FnSig.typeParams` 仍只保留类型形参，绝不把常量形参误当视图或未知类型形参）；③ `borrow_cfg/types.ts`、`ownership_checker.ts`、`arena_ownership.ts`、`type_tests.ts` 全量处理 `case "const"`；④ `effect_inferencer.ts` 修复 `structTypeParams`（`(string \| null)[]` 位置对齐）、`implTpNames`、`:2160`、`typeDropEff`（`:2198-2200`）与 `unifyImplTarget`（含 `TypeConstArg` 与 `const` 形参匹配） | **根本**（常量泛型实参成为 `CoreType` 一等变体，固有方法/trait impl/trait 默认方法/算符/关联类型/自定义 `drop`/效果推导一次全通） |
| **连带项（SOP §4.3）** | `borrow_cfg/build.ts` Pass 1 (`:1587`) 与 Pass 2 (`:1680`) 构造 `implId` 不一致（Pass 2 漏拼 `canonImplBoundsSuffix`） | `compiler/src/verify/borrow_cfg/build.ts` | 抽取共享函数 `coreImplId(traitName, target, item, boundCtx)` 供 `:1587` 与 `:1680` 共用（4 项门槛全满足：① 同文件同入口；② 规范明文 `R09 §4` `FlowImpl` 精确摘要；③ 改动 2 行；④ 0 预测外 `impact_scan` 变化），确保带约束 `impl<T: NonView, const N: isize> ConstBuf<T, N>` 在 `ownership_checker.ts:3884` 精确命中 `FlowImpl` | **根本**（消除同一文件内两处 `implId` 拼接漂移） |
| **3. `D387`（🟡 Minor）** | `ensures` 临时作用域的 `"result"` 观察槽退出时误触发 `releaseExclTagsInValue`，提前销毁返回值的独占借用标签 | `compiler/runtime/jrt.ts`（`Cell`/`decl`/`exit`/`discardScopesAndTempsTo`）与 `compiler/src/backend/js/gen.ts`（`emitReturnCode:2683`） | `Cell` 增只读标志 `preserveExcl: boolean`（默认 `false`），`decl` 增可选尾参 `preserveExcl = false`，`exit`（`:4739`）与 `discardScopesAndTempsTo`（`:4859`）对 `c.preserveExcl === true` 跳过 `releaseExclTagsInValue(c.value)`；`gen.ts:2683` `ensures` `"result"` 槽传 `preserveExcl = true`；契约失败抛 `CONTRACT_VIOLATION` 时继续由 `abortReturnOnFault`（`jrt.ts:3639`）统一释放返回值的独占标签与 GC 根，正常返回时标签完整移交调用方并在调用方作用域出口归还 | **根本**（区分“持有标签的借用绑定”与“透传返回值的契约观察槽”，同时覆盖 `mut []T`、`mut dyn`、`mut []T ! E`、元组 `(mut []T, ...)` 与 `arena` 守卫返回值） |

#### 不改什么

- 不改语言规范卷（`docs/design/specs/`）、四大真值源或任何 `*.gen.ts` 生成物；
- 不改 `formal/` 或 `compiler/tools/formal_diff.gaps.json`（`formal_diff` 已有 `mat.gc.str` / `mat.gcWeak.str` / `mat.gc.dyn` / `mat.gc.fn` 且 238/238 全绿；不动 `D126 ②` 的 `shared`/`raw` 登记项）；
- 不处理 `D385`（`--allow-vnext` `raw` 脱壳穿透，已排入 `v0.3 M0.3.1` `FFI-1`）及无关 Minor 项；
- 不改动 `C99` 后端或 `library/std/`；
- 不修改全局 `docs/tests/fuzz_seeds.json`——本单实施期新建本批次 `docs/orchestrator/batches/B-20261207-pre-c99-red-majors/fuzz_seeds.json`（号段 `[618269000, 618270000)`，已核对全局 `docs/tests/fuzz_seeds.json` 未占用 `618269000`，规划顺序取用 `618269000` 并记 `phase: "IMPLEMENTING"`）。

---

### 0.4 失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 归属 | AST 消费点 / 路径 | 失败关闭不变量与触发条件 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `D381` | `decl_check/bounds.ts:walkTypes` 全部 `TypeRef` 节点（函数形参、返回值、局部 `val`/`var` 标注、结构体字段、枚举载荷、类型别名、元组/数组/可空/函数类型内层、`sizeof<T>()`、泛型实参） | 凡 `ctor ∈ {heap, gc, handle, borrow}` 且展开别名后的直接内层 `innerResolved` 满足 `isViewType === "yes"`（豁免强 `heap`/`gc` 的 `TypeDyn`/`TypeFn`、`isRefCtor`、`nullableInner`），一律报 `E0203`，不再按 `inFnWithBody` 跳过 |
| **FC-2** | `D381` | `decl_check/check.ts:checkNewExprRules` 全部 `NewExpr` 消费点（局部无标注绑定、调用实参、返回表达式、弃值语句、控制流壳 `if`/`match`/`??`/`catch` 分支尾、记录/元组/数组元素初始化） | 凡 `head.ctor ∈ {heap, gc, handle}`（非 `ClosureExpr`、非目标 `heap dyn`/`gc dyn` 擦除位——擦除位由 `checkErasureLeaf` 报 `E0203`）且 `opTy` 满足 `isViewType === "yes"`，一律经 `checkRefCtorInnerBoxable(..., dedupSameLine = true)` 报 `E0203`（覆盖 `Vec` 切片、`new stack` `mut []T`、视图结构体、视图元组与 `new heap own v`），且同行标注与 `new` 不叠报双份 `E0203` |
| **FC-3** | `D381` | `decl_check/bounds.ts:walkTypes` 内建容器 `Vec<T>` / `SlotBuf<T>` / `SlotPut<T>`（含具体视图与独占视图 `mut []T` / `mut dyn`） | 凡容器实参具体满足 `isViewType === "yes"`（含经 `exclusiveRejectedIdx` 已报 `E0515` 的独占视图），一律在 `walkTypes` 唯一处报 `E0203`；未约束泛型形参 `Vec<T>` 继续报 `E0515` 不混码；`gc dyn`/`gc fn`/`heap dyn`/`heap fn`/`arena []T` 豁免项 0 误拒 |
| **FC-4** | `D381` | 平行实现清除（`ownership_checker.ts`）与形式化预言机对齐（`formal_diff.ts`） | `ownership_checker.ts` 零残留 `checkViewContainer` 与 `alloc:5780` 平行判定；`formal_diff.ts` 维持 `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`，`skip_gate.ts` `capability = 0` |
| **FC-5** | `D386` | `borrow_cfg/build.ts` 全部 `TypeName` 转换点（`coreType` 7 处 `lastTypeArgs`、`typeAliases` 展开、`expandSurfaceTypeAlias`、`structInfo`、`EnumDecl`、`ImplDecl`） | 绝不剥离 `TypeConstArg` 与 `isConst` 形参；`TypeConstArg` 统一映射为 `{ kind: "const", value }`，`struct`/`enum`/`alias`/`impl` 全部保持形参与实参 1-to-1 位置对齐（含 `<const N, T>` 常量前置、多常量 `<T, const N, const M>`、顶层 `const CAP`、嵌套 `Wrap<ConstBuf<T, N>>`） |
| **FC-6** | `D386` | `core/types.ts:matchCorePattern` 全部 7 处调用点（`selectMethodSig`、`selectOperator`、`hasCustomDrop`、`resolveConcreteCoreAssoc`、`build.ts:1619` trait 默认覆盖判定）与 `coreImplId` | `implTps` 含 `const` 形参名以绑定常量实参（`{ kind: "const" }` 或 `const` 标识符）；特化常量（如 `impl<T> S<T, 4>` vs `S<T, 8>`）按值精确区分不误匹配；`coreImplId` 在 Pass 1/Pass 2 统一拼接 `canonImplBoundsSuffix`，保证 `FlowImpl` 精确命中 |
| **FC-7** | `D386` | `BcFn.typeParams` / `FnSig.typeParams` 与 `CoreType` 全部消费 `switch`（`subst`、`storageClass`、`containsGuard`、`hasUnknown`、`isView`、`containsArenaPtr`、`containsTypeParamLocal`、`typeEq`、`openGeneric`、`deferredIn`） | `const` 形参绝不进入 `BcFn.typeParams` / `FnSig.typeParams` / `viewParams` / `curTypeParams`（绝不误判为视图或未知类型形参）；`{ kind: "const" }` 在 `isView`/`containsGuard`/`hasUnknown`/`containsArenaPtr`/`containsTypeParamLocal`/`deferredIn` 一律返回 `false`，在 `storageClass` 返回 `"trivial"`，在 `subst` 原样透传 |
| **FC-8** | `D386` | `effect_inferencer.ts` 全部常量泛型触点（`structTypeParams`、`implTpNames`、`unifyImplTarget`、`buildDropTables`、`:2160` 默认体 `Self` 析构、`typeDropEff` `:2198-2200`） | 字段类型推导按 `(string \| null)[]` 保持位置对齐；`unifyImplTarget` 识别 `const` 形参且对 `TypeConstArg` 失败关闭（不因未匹配而静默丢弃 `drop` 钩子或 trait 效果边）；跨包 `ConstRes<N, T>.drop` 效果准确传导并触发 `E0204` |
| **FC-9** | `D387` | `gen.ts:emitReturnCode`（`:2679-2690`）与 `jrt.ts`（`Cell`/`decl`/`exit`/`discardScopesAndTempsTo`）的正常返回路径 | 仅 `ensures` `"result"` 观察槽设 `preserveExcl = true`（其余所有 `decl(..., false)` 维持 `preserveExcl = false` 绝不泄漏标签）；正常退出 `ensures` 作用域时保留 `$v` 携带的独占标签（覆盖 `mut []T`、`mut dyn`、`mut []T ! E`、元组 `(mut []T, ...)` 与 `arena` 守卫返回值），仅释放 `ensures` 表达式自身产生的临时子标签；调用方接收槽离开作用域后精确释放标签、存活期二次独占冲突仍触发 `EXCLUSIVE_VIOLATION` |
| **FC-10** | `D387` | `gen.ts:emitReturnCode` `catch` 分支与 `jrt.ts:abortReturnOnFault`（`:3639`）的契约失败拆栈路径 | `ensures` 条件为假抛 `CONTRACT_VIOLATION` 时，`abortReturnOnFault` 的 `finally` 必然调用 `releaseExclTagsInValue(v)` 并清理 `retCompNode`/`sf`/`returnTransit`，外层退栈展开 `ensures` 作用域与函数体 `old(...)` 槽，退栈后 `activeExclTags.size === 0` 且 GC 根零残留 |

---

### 0.5 导出副本原型改动摘要与实测证据（原型代码未提交工作区）

在干净导出副本（`HEAD @ 85ab3753`）上完整验证了设计卡方案，改动摘要如下：

1. **`compiler/src/verify/decl_check/bounds.ts`**：删除 `WalkFrame.inFnWithBody` 与 `checkRefCtorInnerBoxable` 的 `inFnWithBody` 参数及两处 `if (!inFnWithBody)` 分流；`checkRefCtorInnerBoxable` 具体视图分支补 `if (dedupSameLine && hasDiagAt(dc, E0203, span, true)) return;`；`walkTypes` `exclusiveRejectedIdx` 提前返回前对 `Vec`/`SlotBuf`/`SlotPut` 补发 `E0203`。
2. **`compiler/src/verify/decl_check/check.ts`**：`checkNewExprRules`（`:948`）调用 `checkRefCtorInnerBoxable` 去掉 `inFnWithBody` 实参、保留 `dedupSameLine = true`。
3. **`compiler/src/verify/ownership_checker.ts`**：删除 `checkViewContainer` 方法及其 3 处调用（`checkFn:1052,1054`、`checkBind:1958`）和 `alloc:5780` 重复 `E0203`；`containsTypeParamLocal` 增 `case "const":`。
4. **`compiler/src/core/types.ts`**：`CoreType` 增 `{ readonly kind: "const"; readonly value: string }`；`coreTypeEq` 与 `matchCorePattern` 增 `case "const"`。
5. **`compiler/src/verify/borrow_cfg/build.ts`**：增 `constExprKey`；`coreType` 7 处与 `expandSurfaceTypeAlias` 移除 `.filter((a) => a.kind !== "TypeConstArg")` 与 `alias.typeParams.filter((tp) => !tp.isConst)`，`case "TypeConstArg"` 返回 `{ kind: "const", value: constExprKey(t.expr) }`；`structInfo`、`EnumDecl`、`ImplDecl` 保留完整 `typeParams` / `implTps`；`serCore` 增 `case "const"`；`:1680` `implId` 补齐 `canonImplBoundsSuffix(item, boundCtx)`。
6. **`compiler/src/verify/borrow_cfg/types.ts`、`verify/arena/arena_ownership.ts`、`tests/sema/type_tests.ts`**：在全部 `CoreType.kind` 分支补 `case "const"`。
7. **`compiler/src/verify/effect_inferencer.ts`**：`structTypeParams` 改为 `Map<string, readonly (string | null)[]>` 保位置对齐；`implTpNames`、`:2160`、`typeDropEff`（`:2198-2200`）保留全部 `typeParams`（含 `const` 形参）。
8. **`compiler/runtime/jrt.ts` + `compiler/src/backend/js/gen.ts`**：`Cell` 增 `readonly preserveExcl: boolean`（默认 `false`），`decl` 增可选参数 `preserveExcl = false`，`exit:4739` 与 `discardScopesAndTempsTo:4859` 判 `!c.preserveExcl`；`gen.ts:2683` `"result"` 槽传 `preserveExcl = true`。

**导出副本原型实测结果**：
- `npm run typecheck`：**0 错误**；
- `node tools/formal_diff.ts`：**`predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`**；
- `node --test tests/sema/type_tests.ts`：**24/24 通过**；
- `node --test tests/sema/flow_summary_tests.ts`：**62/62 通过**；
- `node --test tests/runtime/exec_tests.ts`：**198/198 通过**；
- `node tools/skip_gate.ts`：**3238 单元，接受 903，capability 跳过 0 次**；
- `python3 docs/tests/patch_census.py`：`ownership_checker.ts` `W` 16→15（`-1`），`borrow_cfg/build.ts` `W` 14→15（`+1`，新增纯函数 `constExprKey`），S/F/T/R/W/K/G 合计净增均为 **0**；
- `node tools/spec_corpus.ts`：初始原型 3124/3127，定位并消除 `E0515-N84` 差错后，仅余 `E0302-N1`（预期对齐 Lean 4 `["E0203","E0302"]`）与 `E0515-N40`（预期补齐 `new heap s.as_str()` 的 `E0203`）；
- `node tools/impact_scan.ts`（8,367 文件全仓对比）：**相同 8339；新增拒绝 1（`D381_gc_view_struct.jn`）；新增接受 0；其他诊断变化 27**（全部分类说明见 §0.7）；
- **已提交的 Step 0 探针文件**（[`docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/`](../../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_step0/)）：
  - `d381_local_and_expr_gc_view.jn`（D381 局部与表达式位反例：基线仅 2 处 `E0203`，原型全部 11 处 `E0203` 全拦）
  - `d381_gc_erased_pos.jn`（D381 正例对照：原型 0 诊断且 `run --fn ok_gc_erased` `pass`）
  - `d386_const_generic_methods.jn`（D386 基线复现：基线 0 诊断且运行期 `[READ_MOVED]`/`[STALE_REF]`，原型 3 条精准报错 `E0106`/`E0201`/`E0202`）
  - `d386_const_generic_adv.jn`（D386 对抗：`<const N, T>` + `const CAP` + trait 默认方法 + `@operator("[]")` 冻结，基线 0 诊断，原型 3 条精准报错 `E0106`/`E0106`/`E0202` 且正例 0 诊断）
  - `d387_ensures_excl_view.jn`（D387 含 `mut []i64` / `mut dyn` / `mut []i64 ! E` / `old(...)` / 多条 `ensures` / 释放后重借 / `CONTRACT_VIOLATION`：基线 4 例全报 `EXCLUSIVE_VIOLATION`，原型 3 正例全 `pass` 且失败例精准报 `CONTRACT_VIOLATION`）。

---

### 0.6 实施期探针维度、正反例计划与撤回变异（M1 / M2 / M3）

1. **`D381` 新增语料（反例一分支一文件，位于 `compiler/tests/spec_corpus/E0203/`）**：
   - 反例（`E0203-N69`～`N77`）：`new gc Box`（无标注绑定位、调用实参位、返回位、丢弃位、控制流 `if` 分支位）、局部 `val b: gc Box`（`Vec` 切片与 `new stack` 产出的 `mut []T` 双来源）、局部 `var k: gc? Box = null`、`var k: gc? []i64 = null`、`var h: heap? Box = null`、`var gw: gc(weak) Box = null`、`new heap own box`；
   - 正例（`E0203-P17`）：`gc dyn`、`gc fn`、`gc PlainStruct`、`gc String`、`heap dyn`、`heap fn`、`arena []i64`（带 `jrt` 运行校验）。
2. **`D386` 新增语料与执行回归**：
   - 独立反例文件：`E0106`（常量泛型 `val ro` 调 `mut self`、trait 默认 `mut self`）、`E0201`（常量泛型双 `own self` 消费）、`E0202`（常量泛型 `as_slice()` 返回视图冻结、`@operator("[]")` 返回视图冻结）；
   - 正例与 `E20` / `type_tests` / `flow_summary_tests` 回归：`<const N: isize, T>` 常量前置、多常量 `<T, const N: isize, const M: isize>`、`const CAP` 实参、嵌套 `Wrap<ConstBuf<T, N>>`、跨模块导入/限定、自定义 `drop` 跨包 `effect_inferencer` 效果传导（`E0204`）。
3. **`D387` 运行回归（`compiler/tests/runtime/exec_tests.ts` `E20` 与 `jrt_tests.ts` `E18`）**：
   - 正例：`ensures` + `mut []T`（单条/多条 `result.len()`/`result[0]`/`old(...)`）、`ensures` + `mut dyn`（含 `result.get()`）、`ensures` + `mut []T ! E`、元组 `(mut []T, mut []T)` + `ensures`，均断言调用方写入生效、块出口后标签真正归还（可再次独占借用）且存活期二次独占冲突仍触发 `EXCLUSIVE_VIOLATION`；
   - 契约失败对照：`ensures` 失败抛 `CONTRACT_VIOLATION` 后断言 `activeExclTags.size === 0` 且 GC 根零泄漏。
4. **撤回变异（G4 导出副本实测，每刀必红）**：
   - **M1（`D381`）**：还原 `bounds.ts` 的 `inFnWithBody` 跳过分支，验证新增 `E0203` 局部/`new gc` 反例全红；
   - **M2（`D386`）**：还原 `borrow_cfg/build.ts` 对 `TypeConstArg`/`!tp.isConst` 的过滤，验证常量泛型 `E0106`/`E0201`/`E0202` 与跨包 `E0204` 回归全红；
   - **M3（`D387`）**：撤回 `gen.ts:2683` 的 `preserveExcl = true`（恢复 `false`），验证 `E20`/`E18` `ensures` + `mut []T`/`mut dyn` 回归报 `EXCLUSIVE_VIOLATION` 变红。
5. **新种子 Fuzz**：在 `docs/orchestrator/batches/B-20261207-pre-c99-red-majors/fuzz_seeds.json` 登记 `618269000`（号段 `[618269000, 618270000)`，已与全局 `docs/tests/fuzz_seeds.json` 去重），跑 `node tools/fuzz.ts --n 3000 --seed 618269000 --show 0` 与 `--gc-audit=stress` 两档均须 0 健全性缺陷、0 审计缺陷、0 R5b。

---

### 0.7 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0203/E0203-N1.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N25.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N3.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N42.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N45.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N46.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N64.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N65.jn",
    "compiler/tests/spec_corpus/E0203/E0203-N68.jn",
    "compiler/tests/spec_corpus/E0302/E0302-N1.jn",
    "compiler/tests/spec_corpus/E0515/E0515-N40.jn",
    "compiler/tests/spec_corpus/E0515/E0515-N84.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/proto/p12_vec_arg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/proto/p16_vec_arg_control.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_d233_acceptance_probes/h05_nested_slice_mut.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h03.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p11_concrete_heap_str.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p12_concrete_vec_str.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p14_box_str_uaf.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h02_view_escape.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/h21_concrete_view_in_vec.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/h23b_concrete_view_vec_leak_read.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r09_view_concrete_in_heap.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r11_xpkg_view/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/cases/h24_d266_ambig_in_alias_and_nested/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_2_acceptance_probes/H25_vec_of_views/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/local/H16_generic_opt.jn"
  ]
}
```

**变化逐类依据（8,367 文件全仓实测，0 预测外回归）**：
1. **`expected_new_reject`（1 个）**：`D381_gc_view_struct.jn`——本单直接目标（0 错 → 4 条 `E0203`，分别位于 `:10`/`:17`/`:21`/`:32`）。
2. **`expected_other_change`（27 个，全为已拒绝反例文件，0 正例受影响）**：
   - **落点列号更精准（21 个，同文件/同行/同错数/同码 `E0203`）**：`E0203-N1/N25/N42/N45/N46/N64/N65/N68`、`E0515-N84`、`H16_generic_opt`、`p12_vec_arg`、`p16_vec_arg_control`、`h05_nested_slice_mut`、`p11_concrete_heap_str`、`p12_concrete_vec_str`、`h02_view_escape`、`h21_concrete_view_in_vec`、`h23b_concrete_view_vec_leak_read`、`r09_view_concrete_in_heap`、`r11_xpkg_view/case`、`H25_vec_of_views/case`——统一归口 `decl_check/bounds.ts` 后，列号由 `ownership_checker` 的语句首列精确移至 offending `TypeExpr` 起始列；
   - **补齐原本漏报的 `new heap <视图>` `E0203`（4 个，均属 `D381` 同源漏报）**：`E0203-N3.jn`（第 10 行 `return new heap h`）、`E0515-N40.jn`（第 11 行 `new heap s.as_str()`）、`h03.jn`（第 3 行 `new heap s`）、`p14_box_str_uaf.jn`（第 4 行 `new heap s.as_str()`）；
   - **对齐 Lean 4 形式化预言机（1 个）**：`E0302-N1.jn`（`fn bad(a: heap dyn Show?) {}` 由仅 `E0302` 对齐为 `["E0203", "E0302"]`，与 `formal/vectors/f1_predicates.json` `mat.heap.opt.dyn` 等 11 格完全一致）；注：实施期更新 `E0302-N1.jn` 与 `E0515-N40.jn` 的 `// expect` 注释后，此二文件在 `impact_scan` 将归入“内容不同”；
   - **消除歧义关联投影多余叠报（1 个）**：`h24_d266_ambig_in_alias_and_nested/case.jn:22`（`Vec<Holder.Item>` 已有 `E0345` 歧义投影 + `E0515` 不满足 `NonView`，不再叠报第 3 条 `E0203`，仍以 4 错拒绝）。

---

## 待用户裁定项

无。

## 请验收线确认项

1. **两份存量反例语料 `// expect` 注释同步（不改任何 Jenny 源码）**：
   - `compiler/tests/spec_corpus/E0302/E0302-N1.jn`（`fn bad(a: heap dyn Show?) {}`）：现行形式化预言机 `formal/vectors/f1_predicates.json` 的 `mat.heap.opt.dyn`（及同族共 11 格）已将 `heap (dyn P?)` 预期锁定为 `["E0203", "E0302"]`。原 `E0302-N1.jn` 仅报 `E0302` 是因 `inFnWithBody` 跳过了 `bounds.ts` 且 `ownership_checker.ts:4163` 跳过了 `nullable`。统一归口 `decl_check` 后（同时保证 `formal_diff` 238/238 全绿），拟将其第 3 行 `// expect: E0302` 同步为 `// expect: E0203, E0302`；
   - `compiler/tests/spec_corpus/E0515/E0515-N40.jn`（第 11 行 `return Box { v: new heap s.as_str() }`）：按现行规范 `R02 §8.2`（`heap × str → E0203`），具体 `new heap s.as_str()` 须报 `E0203`；此前未报系 `D381` 同源 `inFnWithBody` 跳过所致。拟将其第 3 行 `// expect: E0515` 同步为 `// expect: E0203, E0515`。
   - 请核对线确认上述两处 `// expect` 同步口径。
2. **`D381` 彻底移除 `ownership_checker.checkViewContainer` 与 `alloc:5780` 平行实现**：
   - 依据交接单“消除函数体内/外两套判定并避免叠报”与实施 SOP §4.1 根本修法判据，将具体视图入 `heap`/`gc`/`handle`/`borrow` 及 `Vec`/`SlotBuf`/`SlotPut` 的 `E0203` 全部收归 `decl_check/bounds.ts`（+ `check.ts:checkNewExprRules`），移除 `inFnWithBody` 与 `ownership_checker.checkViewContainer`，全仓 8,367 文件影响面已由 §0.7 实测闭合。请核对线确认。
3. **`borrow_cfg/build.ts:1680` 补齐 `canonImplBoundsSuffix` 连带修复**：
   - 满足实施 SOP §4.3 4 项门槛（同文件同入口、规范明文 `R09 §4`、2 行改动、0 扩散），确保带约束常量泛型 `impl<T: NonView, const N: isize> ConstBuf<T, N>` 在 `ownership_checker.ts:3884` 精确命中 `FlowImpl` 而非静默退化到 `FlowContract`。请核对线确认纳入本单。

---

## 做了什么

- **第 0 步**（`001c25e1`）：完成 `D381`、`D386`、`D387` 基线导出副本复现、全流水线触点扫描、导出副本原型验证、Step 0 探针提交与设计卡落盘；核对线在 `c6e928c2` 通过并附 7 条核对补充。
- **G2 先写用例跑红（实现前实测）**：
  - 新增 25 条 `spec_corpus` 语料（一分支一文件：`E0203-N69`～`N84` + `P17`、`E0106-N104/N105/P30`、`E0201-N86`、`E0202-N155/N156/N157/P33`）与 `flow_summary_tests` `T63`。
  - 在实现前基线上实跑：25 条新语料中 **21 条跑红**（`E0106-N104/N105`、`E0201-N86`、`E0202-N155/N156/P33`、`E0203-N69`～`N78`、`E0203-N80`～`N84`；其余 4 条 `E0203-N79` 此前由待删 `alloc:5780` 拦截、`E0202-N157` 此前由 `FlowContract` 拦截、`E0203-P17`/`E0106-P30` 为正例），`flow_summary_tests` `T63` 跑红（缺失 `E0202`/`E0204`）。
- **G3 根本修复实现（`c5a5deb9` + `eeb03cf4`）**：
  1. **`D381`（根本解决，0 补丁）**：删除 `decl_check/bounds.ts` 的 `inFnWithBody` 分流及 `ownership_checker.ts` 的 `checkViewContainer` 与 `alloc:5780` 平行实现；将 `heap`/`gc`/`handle`/`borrow` 及 `Vec`/`SlotBuf`/`SlotPut` 具体视图 `E0203` 统一归口至 `bounds.ts:checkRefCtorInnerBoxable` + `walkTypes` + `check.ts:checkNewExprRules`（`dedupSameLine = true` 防同行标注与 `new` 叠报）；同步两份存量反例语料 `E0302-N1.jn`（`E0203, E0302`）、`E0515-N40.jn`（`E0203, E0515`）及 `syntax_tests.ts:579`（`[E0302, E0203]`，对齐 Lean 4 `mat.heap.opt.dyn` 与 `.jni` 口径，仍不叠加 `E0304`）。
  2. **`D386`（根本解决 + 同源连带修复，0 补丁）**：`core/types.ts` 新增 `CoreType { kind: "const"; value: string }` 并补齐 `coreTypeEq`/`matchCorePattern`；`borrow_cfg/build.ts` 新增 `constExprKey` 与 `coreImplId`（统一 Pass 1 `:1604` 与 Pass 2 `:1697` 均拼 `canonImplBoundsSuffix`），停止在 `coreType`/`expandSurfaceTypeAlias`/`structInfo`/`EnumDecl`/`ImplDecl` 中剥离 `TypeConstArg` 与 `!tp.isConst`（同时按设计卡 FC-7 在 `FnSig.typeParams` `:1384` 与 `BcFn.typeParams` `:1441` 保留过滤）；补齐 `borrow_cfg/types.ts`、`arena/arena_ownership.ts`、`ownership_checker.ts`、`type_tests.ts` 的 `case "const"` 全覆盖；`effect_inferencer.ts` 将 `structTypeParams` 改为按位置对齐（`const` 位占 `null`），`implTpNames`/`:2160`/`typeDropEff` 纳入常量形参，并在 `unifyImplTarget` 中支持 `TypeConstArg` 匹配。
  3. **`D387`（根本解决，0 补丁）**：`jrt.ts` `Cell` 新增只读标志 `preserveExcl: boolean`（默认 `false`），`exit`（`:4742`）与 `discardScopesAndTempsTo`（`:4862`）仅在 `!c.preserveExcl` 时释放槽位独占标签；`backend/js/gen.ts:2683` 仅为 `ensures` 隐藏 `"result"` 观察槽透传 `preserveExcl = true`（若 `ensures` 失败拆栈，仍由 `abortReturnOnFault` 统一释放标签，0 泄漏）。
  4. **测试、模糊种子与台账**：补齐 25 条 `spec_corpus`、`flow_summary_tests` `T63`、`exec_tests` #199（D386）与 #200（D387，含 `result[0] >= 0` 只读重借、`old(...)`、`mut dyn`、`mut []i64 ! E`、元组、普通 `mut` 形参/闭包借用捕获反向对照、`CONTRACT_VIOLATION` 零泄漏与 `--unchecked` 双独占冲突）、`jrt_tests` #145；在 `docs/orchestrator/batches/B-20261207-pre-c99-red-majors/fuzz_seeds.json` 登记新种子 `618269000`；在 `docs/ledger/compiler.md` 将 `D381`、`D386`、`D387` 标为“待验收”并追加状态轨迹。

### 失败关闭防线（FC-1～FC-10）落点核对表

| 编号 | 对应问题 | 代码落点（`文件:行号`） | 守卫验证 |
| :--- | :--- | :--- | :--- |
| **FC-1** | D381：函数体内 `gc`/`gc?`/`gc(weak)`/`heap`/`heap?` 标注 | `compiler/src/verify/decl_check/bounds.ts:497-575, 1245-1248` | `E0203-N69..N73, N78, N81..N84` + M1a |
| **FC-2** | D381：无标注 `new gc` / `new heap` 表达式位（含分支壳与推断泛型 `new heap/gc W`） | `compiler/src/verify/decl_check/check.ts:948` | `E0203-N74..N77, N79, N80` + M1b |
| **FC-3** | D381：不误拒 `gc dyn`/`gc fn`/`heap dyn`/`heap fn`/`arena []T` 与无重复叠报 | `compiler/src/verify/decl_check/bounds.ts:504, 559`（`dedupSameLine`） | `E0203-P17` + `E0203-N69` 单条去重 |
| **FC-4** | D381：彻底移除 `ownership_checker.checkViewContainer` 与 `alloc` 平行分支 | `compiler/src/verify/ownership_checker.ts`（删除 `checkViewContainer` 与 `alloc:5780`） | `skip_gate` `E0203-container = 0` + `E0203-N79..N84` |
| **FC-5** | D386：`CoreType` 增 `{ kind: "const" }` 全分支穷举 | `compiler/src/core/types.ts:95, 147`；`verify/borrow_cfg/types.ts:84, 187, 335, 412, 473, 645, 1424`；`verify/arena/arena_ownership.ts:104`；`verify/ownership_checker.ts:5415` | `npm run typecheck` 0 错 + `type_tests` 24/24 |
| **FC-6** | D386：`borrow_cfg/build.ts` 保留 `TypeConstArg` 与 `isConst` 位置对齐 | `compiler/src/verify/borrow_cfg/build.ts:59-68, 242-243, 1262, 1566, 1602` | `E0106-N104/N105/P30`、`E0201-N86`、`E0202-N155/N156` + M2a |
| **FC-7** | D386：`FnSig.typeParams`/`BcFn.typeParams` 保持过滤 `!tp.isConst` | `compiler/src/verify/borrow_cfg/build.ts:1384, 1441` | `E0106-P30`、`E0202-P33` + `flow_summary_tests` T63 |
| **FC-8** | D386：Pass 2 `coreImplId` 统一拼 `canonImplBoundsSuffix` + `effect_inferencer.ts` 全入口普查 | `compiler/src/verify/borrow_cfg/build.ts:70, 1604, 1697`；`compiler/src/verify/effect_inferencer.ts:236, 573, 725, 1429-1446, 2160, 2198` | `E0202-N157/P33`、`flow_summary_tests` T63 + M2b |
| **FC-9** | D387：`ensures` `"result"` 槽保活返回独占标签 | `compiler/runtime/jrt.ts:315, 354, 4663, 4742, 4862`；`compiler/src/backend/js/gen.ts:2683` | `exec_tests` #200 + `jrt_tests` #145 + M3 |
| **FC-10** | D387：`preserveExcl` 绝不误扩散至普通 `mut` 形参/闭包借用槽，且 `ensures` 失败零泄漏 | `compiler/runtime/jrt.ts:4663`（默认 `false`）+ `abortReturnOnFault` | `exec_tests` #200 反向对照 & `CONTRACT_VIOLATION` + `jrt_tests` #145 |

### 第 0 步核对补充 #4 逐处普查结果（`effect_inferencer.ts` & `borrow_cfg/build.ts`）

| 位置 | 处理 | 理由（实测核验） |
| :--- | :-: | :--- |
| `effect_inferencer.ts:236`（`structTypeParams`）+ `:725-731` | **已改** | 原 `.filter(!tp.isConst)` 会在 `<const N, T>` 中把 `T` 压到索引 0 与实参列表错位；改为 `(string \| null)[]`（`const` 位占 `null`），按位置一一对齐跳过 `null` |
| `effect_inferencer.ts:332`、`366/371`、`386/390`（`FnNode.typeParams` / `typeParamDecls`） | **保留** | `FnNode.typeParams` 仅供抽象类型参数集合判别（不含 `const`），`typeParamDecls` 按 `.find(tp => tp.name === ...)` 按名查询，而调用映射经 `implArgNames` 按完整位置对齐，不发生位置错位 |
| `effect_inferencer.ts:573`（`implTpNames`）、`:2160`、`:2198-2200`（`typeDropEff`） | **已改** | 保留 `const` 形参名进 `impl` 匹配集合，使 `unifyImplTarget` / `matchImplTarget` 识别 `impl<const N: isize, T>` 中的 `N` |
| `effect_inferencer.ts:820/822`（`instTyMapping`）、`:1419`（`declArgMap`） | **保留** | 核查 `decl_check/decl_index.ts:531`、`post_inst.ts`、`solver.ts`：`inst.dictArgs` 与 `inst.implArgs` 均包含 `const` 形参槽位（长度 `=== decl.typeParams.length` / `impl.typeParams.length`），两处循环按完整下标对齐并跳过 `tp.isConst === true`，不会因长度不等静默丢边 |
| `effect_inferencer.ts:1429-1446`（`unifyImplTarget`） | **已改** | 补充 `p.kind === "TypeConstArg" \|\| a.kind === "TypeConstArg"` 返回 `true`，使 `ConstRes<4, i64>` 精确匹配 `impl<const N: isize, T> Drop for ConstRes<N, T>`（实测 `T63` 跨包 `E0204` 命中） |
| `borrow_cfg/build.ts:1262`（`structInfo`）、`:1566`（`EnumDecl`）、`:1602`（`ImplDecl`） | **已改** | 保留全部形参位置（含 `const`），与实参列表及 `matchCorePattern` 精确对齐 |
| `borrow_cfg/build.ts:1384`（`FnSig.typeParams`）、`:1441`（`BcFn.typeParams`） | **保留** | 按设计卡 FC-7 仅保留类型形参，防止 `const N` 误入 `viewParams`/`curTypeParams`/`flowContractEdges` |

### 修复性质登记（实施 SOP §4.1）

| 缺陷 | 修复性质 | 说明 |
| :--- | :-: | :--- |
| `D381` | **根本解决** | 删除 `inFnWithBody` 分流与 `checkViewContainer`/`alloc:5780` 平行实现，统一归口 `decl_check/bounds.ts` 单一真值入口（0 补丁，0 临时措施） |
| `D386` | **根本解决** | 为 `CoreType` 补齐原生 `const` 变体并在 `borrow_cfg` / `effect_inferencer` 统一位置对齐与 `coreImplId` 约束后缀（0 补丁，0 临时措施） |
| `D387` | **根本解决** | 在 `jrt.ts` `Cell` 明确区分 `ensures` 返回值观察槽的 `preserveExcl` 语义，避免提前撤销返回独占视图标签且不改动正常出栈/故障拆栈释放契约（0 补丁，0 临时措施） |

## 提交

- `001c25e1`：`[agy-code] docs(tasks): T-20261207-pre-c99-red-majors 第 0 步设计卡与探针（D381/D386/D387）`
- `c5a5deb9`：`[agy-code] feat(compiler): 根本修复 D381/D386/D387 并补齐回归与台账`
- `eeb03cf4`：`[agy-code] test(compiler): 对齐 syntax_tests.ts E0302 用例至 D381 与 Lean 4 口径`
- （本轮最后追加一笔纯文档收口提交 `docs(tasks)`，不触碰代码文件以供 `PREFLIGHT` 复用 `eeb03cf4` 的 `verify` 缓存）

## 验证

所有数字均为提交态（`eeb03cf4`）实测：

1. **主控预检与全量回归（`node tools/orchestrator.ts verify`，提交 `eeb03cf4`，耗时 253.1s）**：
   - `preflight`（`--skip-closure`）：**通过**；
   - `impact_scan` 预测比对：**PASS**（0 预测外变化；`E0302-N1.jn` 与 `E0515-N40.jn` 归入“内容不同”）；
   - `regress`：**48 / 48 全部通过**（`E1`–`E48`，含 `E16` 规范语料 `3174 条：run 3152/3152 通过`、`E18` `jrt_tests 145 passed`、`E19` `tsc 0 错误`、`E20` `exec_tests 200 passed`、`E23` 差分 `健全性缺陷 0/0，审计缺陷 0`、`E24` 默认模糊 `健全性缺陷 0/0，审计缺陷 0`、`E34` `skip_gate` `3263 单元，接受 906，capability 跳过 0 次`，原 `E0203-container` 能力计数随删除归零、`E35` `syntax_tests 66 passed`、`E42` `formal_diff` `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)`）；
   - `regress --catalog`：**一致**。
2. **定向探针与单测复核**：
   - `D381_gc_view_struct.jn`：4 条 `E0203_VIEW_STRUCT_ESCAPE`（`:10`/`:17`/`:21`/`:32`，与预期完全一致）；
   - `flow_summary_tests.ts`：`T1`–`T63` 全通过；`type_tests.ts`：`24 passed`。
3. **补丁形态普查（`python3 docs/tests/patch_census.py` `HEAD` vs `develop` 导出副本）**：
   - `合计`：`S=78 (+0) F=29 (+0) T=5 (+0) R=237 (+0) W=123 (+0) K=47 (+0) G=12 (+0)`（`verify/borrow_cfg/build.ts` `W +1`、`verify/ownership_checker.ts` `W -1`，全指标净增量 0）。
4. **新种子差分模糊（`seed = 618269000`，`--n 3000 --show 0`，登记于批次 `fuzz_seeds.json`）**：
   - **常规档**：语料种子 2763，变异体 2052（跳过 948），参考执行 455,706 步，R5b 不可达语句变多 **0**，接受 315（干净 229，未验证 86，健全性缺陷 **0（内存）/ 0（类型）**），拒绝 1737（违例 254，illtyped 493），**审计缺陷 0**；
   - **`--gc-audit=stress` 档**：语料种子 2763，变异体 2052（跳过 948），参考执行 455,706 步，R5b **0**，接受 315（干净 229，未验证 86，健全性缺陷 **0（内存）/ 0（类型）**），拒绝 1737（违例 254，illtyped 493），**审计缺陷 0**。
5. **5 项撤回变异自检（全部在 `git archive HEAD` 独立 `/tmp` 导出副本执行并立即清理）**：
   - **M1a**（恢复 `bounds.ts` `inFnWithBody` 分流，保留 `checkNewExprRules` 开启以独立隔离）：`spec_corpus` 17 条失败（`E0203-N1/N25/N45/N46/N64/N65/N68/N71/N72/N73/N78/N81/N82/N83/N84`、`E0302-N1`、`E0515-N84`，3135/3152）→ **杀伤有效**；
   - **M1b**（撤除 `check.ts:948` `checkNewExprRules` 对 `checkRefCtorInnerBoxable` 的调用）：`spec_corpus` 7 条失败（`E0203-N74/N75/N76/N77/N79/N80`、`E0515-N40`，3145/3152）→ **杀伤有效**；
   - **M2a**（恢复 `borrow_cfg/build.ts` 对 `TypeConstArg` 与 `!tp.isConst` 的过滤）：`spec_corpus` 5 条失败（`E0106-N104/N105`、`E0201-N86`、`E0202-N155/N156`，3147/3152）→ **杀伤有效**；
   - **M2b**（撤除 `borrow_cfg/build.ts:1697` Pass 2 `coreImplId` 的 `canonImplBoundsSuffix`）：`spec_corpus` `E0202-P33` 失败（多报 `E0202`，3151/3152）且 `flow_summary_tests.ts`（`T63`）失败 → **杀伤有效**；
   - **M3**（将 `gen.ts:2683` `preserveExcl` 改回 `false`）：`exec_tests.ts` 失败（#200 D387 触发 `EXCLUSIVE_VIOLATION`）→ **杀伤有效**。

## 没做 / 交接

- 按交接单范围，未触及语言规范（`docs/design/specs/`）、四类真值源及生成物、`formal/`、`formal_diff.gaps.json`、`D385`、`D126` ② 其余行、C99 后端、`library/std/` 与全局 `docs/tests/fuzz_seeds.json`。
- 当前状态：**🔎 自检通过，待独立验收**（`D381`、`D386`、`D387` 已在 `docs/ledger/compiler.md` 标为“待验收”，待独立验收通过后正式关闭）。

## 需留意事项（告知）

- **连带修复 `borrow_cfg/build.ts:1697`（Pass 2 `coreImplId` 补齐 `canonImplBoundsSuffix`）的影响面**：该修复作用于所有 `forType === null` 且带泛型约束的固有 `impl`（不限于常量泛型），使其在 `ownership_checker.ts:3884` 精确命中 `FlowImpl` 而非静默退化到保守的 `FlowContract`；本单已补非常量泛型对照语料 `E0202-N157`（活跃视图期间 `clear()` 仍精确报 `E0202`）与 `E0202-P33`（不误冻结无关实参，0 诊断），且 `impact_scan` 全仓 8,367 文件实测 **0 条新增接受（`new_accept = 0`）**。
- **存量测试与语料口径对齐**：移除 `inFnWithBody` 后，有体函数签名位与 `.jni` 及 Lean 4 `formal/vectors/f1_predicates.json`（`mat.heap.opt.dyn` 等 11 格）彻底一致，故同步更新了 `E0302-N1.jn`（`E0203, E0302`）、`E0515-N40.jn`（`E0203, E0515`，两份文件在 `impact_scan` 归入“内容不同”）及 `compiler/tests/sema/syntax_tests.ts:579`（`[E0302, E0203]`，仍不叠加 `E0304`）；`skip_gate` 原 `E0203-container` 能力计数随 `ownership_checker.checkViewContainer` 删除归零（`capability 跳过 0 次`）。
- **`D386` 同源修复**：`effect_inferencer.ts` 同步完成常量泛型形参的位置对齐与 `unifyImplTarget` 常量实参匹配，已实测补齐跨包 `ConstRes<4, i64>.drop` 效果传导 `E0204`（见 `flow_summary_tests` `T63`）。
- **编码期观察到的无关基线现象（不属本单范围）**：在 `trait` 默认方法体中调用返回 `void` 的同 trait 方法（如 `self.reset()` 且 `fn reset(mut self)` 无返回类型）时，`decl_check/unprovable.ts` 的 `fillExtOpaque` 会在已接受单文件上产生 `E0345/external-without-unloaded-import` 跳过（仅当方法返回 `void` 时触发，返回 `i64` 如 `E0339-P62.jn` 与 `E0106-P30.jn` 则正常）；特此告知留待后续 `decl_check` 排期关注。

## 流程摩擦

无。
