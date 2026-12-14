# T-20261202-d342-shell-implicit-move：根治 `D342` 控制流壳与可空短路隐式移交 `UniqueMove` 绑定任务日志

- **任务 ID**：`T-20261202-d342-shell-implicit-move`（批次 [`B-20261202-d342-shell-implicit-move`](../../orchestrator/batches/B-20261202-d342-shell-implicit-move/plan.md)）
- **交接单**：[`docs/handoff/T-20261202-d342-shell-implicit-move.md`](../../handoff/T-20261202-d342-shell-implicit-move.md)
- **关联规范与台账**：[`core/02 §3.1`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)（第 4–6 条）、[`core/04 §5.4`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)（`DropEff`）、[`D342`](../../ledger/compiler.md#d342)（本单目标）；本步新登记外围基线 🔴 Major [`D359`](../../ledger/compiler.md#d359)～[`D362`](../../ledger/compiler.md#d362)
- **工作分支**：`orch/T-20261202-d342-shell-implicit-move`（对照基准 `develop`）
- **基准 `HEAD`**：`bb865254`
- **当前阶段**：编码与 G4 提交态自检完成（🔎 自检通过，待独立验收）
- **实现提交**：`71e9ed96`（`feat(compiler)`）
- **用户裁定记录**：[`Q1` 选 A](../../orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md)（2026-12-03 `human` 拍板：不改 `gen.ts`，`catch` 成功边即使在 `return` 内亦要求显式 `own`，`catch` 臂尾仍免写 `own`）

---

## 第 0 步设计卡（触点核对与结构方案）

### 0.1 基线现状与实测复现（`HEAD` @ `bb865254`）

全部基线与原型探针已固化至 [`docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/README.md)。

1. **`D342` 五类产值壳 / 短路点位基线实测（[`baseline_d342_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_d342_repro.jn)）**：
   - `node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_d342_repro.jn`：**`check：零诊断通过`（0 错误，0 警告）**；
   - `node compiler/src/jenny.ts run docs/design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_d342_repro.jn`：**11 项全部违例（0 通过，11 violation）**：
     - 点位 ① 值位 / 只读实参 / 字段目标 `if`/`match`：`1_val_if_read_moved`、`2_peek_if_read_moved`、`11_field_on_if_read_moved` 均报 `[READ_MOVED] 槽 r1 已移交`（`ownership_checker.ts:1354` `checkBranch` 仅在 `tail.kind === "branch"` 时下传 `dest`，其余臂尾在 `:1646` 走 `checkExpr(st.expr, "discard")` 只读路径，且 `:1051` `checkBlock` 与 `:1603` `case "block"` 均未下传 `tailDest` 致嵌套块内壳亦丢失 `dest`）；
     - 点位 ② `return` 位置非拥有绑定：`3_ret_if_ro_double_drop`（只读形参 `r1: Res`）与 `4_ret_match_borrow_double_drop`（借用模式绑定 `r`）均报 `[DOUBLE_DROP]`（`ownership_checker.ts:2293-2298` `checkReturn` 遇 `branch` 直接调 `checkExpr(value, "ret")` 返回，而 `checkBranch` 未对臂尾执行 `checkReturn` 消费与所有权校验）；
     - 点位 ③ `catch` 表达式（`valueFromCond === true`）：`8_catch_no_own_cond_double_drop`（`val y = r catch _ { own r2 }`）与 `9_discard_catch_double_drop`（`r catch _ { r2 };`）均报 `[DOUBLE_DROP]`；**关键实测冲突**：`5_ret_catch_owned_uaf_gen_conflict`（`return r catch _ { r2 }`，本地拥有 `r: Res ! MyErr` 不写 `own`）报 **`[UAF] 堆块 ? 已释放`**！根因在 `backend/js/gen.ts:4212-4213` 对 `CatchExpr.inner` 恒发射 `rt.use(vr.code)` 复制而非移交，函数出口 `rt.unwindTo` 释放 `r` 导致返回值悬垂（对照 `return (own r) catch _ { r2 }` 经 `rt.take(r)` 与 `rt.retBinding(r2)` 在 `jrt` 实测通过）；
     - 点位 ④ 二元 `a ?? b`（`seq` 且 `op === "??"`）：`6_ret_qq_owned_uaf`（`return o1 ?? r2`）报 `[UAF]`、`10_discard_qq_double_drop`（`o1 ?? r2;`）报 `[DOUBLE_DROP]`（`ownership_checker.ts:5044` 仅对 `e.exprs` 逐项 `checkExpr` 只读求值，既未校验消费又未按短路分支处理右操作数——实测 `val y = (own o) ?? (own r2)` 还将 `r2.mayLive` 错误置 `false` 造成 `D133` `DropEff` 漏报 `E0204`）；
     - 点位 ⑤ 发散 `o ?? return/break/continue`（`coalesce`）：`7_coalesce_twice_double_drop`（两次 `o ?? return 0`）报 `[DOUBLE_DROP]`（`ownership_checker.ts:4674` `checkCoalesce` 仅调 `this.checkExpr(e.left)` 只读检查）。

2. **外围全 `BcExpr` 扫描新照出的 4 项基线既有独立 🔴 Major（[`baseline_extra_major_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn)）**：
   - 基线 `check`：**零诊断通过**；基线 `run`：**6 项全部违例（0 通过，6 violation）**，均已按规则从 `origin/meta/ledger-seq` 领号登记到 [`docs/ledger/compiler.md`](../../ledger/compiler.md)：
     - **`D359`**：`PropagateExpr`（`o?` / `r?`）作用于具名 `UniqueMove` 绑定——`D359a`（`peek(o?)`）报 `[UAF]`，`D359b`（`return o?`）报 `[DOUBLE_DROP]`，`D359c`（`r?.n`，`D96` 改写为 `FieldExpr(PropagateExpr(r), n)`）报 `[DOUBLE_DROP]`；
     - **`D360`**：`gen.ts:2666,2680`（`block(b, null)` / `loopBodyStmts`）对无分号丢弃块尾嵌套 `IfExpr` 调 `gp` 而非 `exprStmt`——`D360` 报 `[READ_MOVED]`；
     - **`D361`**：`val` 解构借用语句级临时值（`val (a, b) = mk_pair()`）未拦且不延寿——`D361` 报 `[UAF]`（且 `borrow_cfg/build.ts:486` 将非消费壳宿主降为普通 `ExprStmt`）；
     - **`D362`**：`CatchExpr` 擦除为栈 `dyn`（`val d: dyn Show = r catch _ { r2 }`）经语句临时 `$v` 调 `rt.dynOf`——`D362` 报 `[UAF]`。

---

### 0.2 全量触点扫描与流水线逐阶段核对

#### A. 检索目录与关键词 / 正则（供验收线同口径复核）

- 检索 1（消费位与壳入口）：`git grep -nE 'armTailExpr|valueFromCond|"coalesce"|"\\?\\?"|copyPlace|consumeInit|checkReturn|checkBranch|checkCoalesce|BranchDest' compiler/src/verify/`
- 检索 2（`branch` / `coalesce` / `??` 全生产与消费点）：`git grep -nE 'kind: "branch"|kind: "coalesce"|op === "\?\?"|op: "\?\?"' compiler/src/verify/`
- 检索 3（参考后端对应求值语义核对）：`grep -n "case \"IfExpr\"\|case \"MatchExpr\"\|case \"CatchExpr\"\|\"??\"\|case \"ReturnStmt\"\|case \"RaiseStmt\"" compiler/src/backend/js/gen.ts` 与 `private exprStmt(` / `private block(` / `private armTail(` / `private retValue(`。

#### B. `borrow_cfg/ir.ts` 全部 20 种 `BcExpr` 消费点系统清点

| # | `BcExpr.kind` | 对应 Core AST | 是否从子位置产出新值 | `ownership_checker.ts` 现行落点与本单处置 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `ident` / `self` | `IdentExpr` / `SelfExpr` | 叶子位置 | `consumeInit` → `copyPlace`；`checkReturn` → 拥有移交/借用 `E0211`；`checkExpr` → 只读。**不动** |
| 2 | `literal` / `opaque` | 字面量 / 路径常量 | 否 | 叶子。**不动** |
| 3 | `own` | `OwnExpr` / `DropStmt` / 模式宿主 | 显式移交 | `ownPlace` + `noteTemp`（`checkExpr`）。**本单经 `evalProducedValue` 补 `redundantOwn`（`W0203`）并保 `noteTemp`** |
| 4 | `deref` | `UnaryExpr("*")` | 叶子位置（`rootPath` 透明） | `consumeInit` / `checkReturn` → `copyPlace`（`E0211`/`E0208`）。**本单壳臂尾与 `??` 同口径复用** |
| 5 | `field` | `FieldExpr` / `OptChainExpr` | 叶子位置 | `consumeInit` / `checkReturn` → `copyPlace`。`o?.p` 已报 `E0211`；`r?.n`（`D96`）归 `D359` |
| 6 | `index` | `IndexExpr` | 叶子位置（非算符/区间） | 算符调用/区间切片走 `checkExpr`，其余 `copyPlace`。**本单 `evalProducedValue` 同口径豁免 `indexOpCall`/`isRangeIndex`** |
| 7 | `unwrap` | `PropagateExpr` / `AwaitExpr` | **是**（`e?` 解包） | 涉及 `PropagateExpr` + `D96` + `gen.ts:4202,4482`，已登记 **`D359`** 另单处理 |
| 8 | `call` | `CallExpr` | 实参 / 接收者 | `checkCall` / `evalSiblings`。只读实参传入壳时走 `checkExpr(expr, "value")` → **本单 `branch` 消费收口自动覆盖 `peek(if ...)`** |
| 9 | `closure` | `ClosureExpr` | 捕获表 / 体尾 `return` | `checkExpr` `closure` 分支；体尾在 `build.ts:938` 已脱糖为 `return`，**自动继承 `checkReturn` 壳规则** |
| 10 | `struct` / `alloc` | 结构体 / 变体 / `new heap` 记录 | 字段位 | `evalSiblings` 调 `consumeInit`。字段为壳时走 `checkExpr(shell, "value")` → **本单自动覆盖** |
| 11 | `arrlit` | 数组字面量 / `[n]T { ... }` | 元素 / `fill` 位 | `evalSiblings` + `consumeInit(fill)` → **本单自动覆盖** |
| 12 | `stackalloc` | `new stack [n]T { fill: v }` | `fill` 须 `TrivialCopy` | `decl_check` 已限 `TrivialCopy`。**不动** |
| 13 | `loop` | `WhileStmt` / `ForStmt` | 否（`void`） | `checkLoop`。**不动** |
| 14 | `unscopedOwn` | 非作用域 `is own` | 否（`bool`，恒报 `E0211`） | `checkExpr` `unscopedOwn`。**不动** |
| 15 | **`branch`** | 见下表 C 全部 7 类生产者 | **是**（`IfExpr`/`MatchExpr`/`CatchExpr`/`SpinExpr`） | **本单核心收口**：`checkBranch` + `checkBlock`/`fence` 透传 `tailDest` + `isLogicBin` 豁免 `&&`/`||` + `evalProducedValue` / `checkReturnArmTail` |
| 16 | **`seq`（`op === "??"`）** | `BinaryExpr("??")`（非发散右式） | **是**（左右两侧均产值且右式短路） | **本单核心收口**：改为真短路分支（左 `evalProducedValue`，右克隆栈 `evalProducedValue` + `phiMoved` 合并 `mayLive`） |
| 17 | **`coalesce`** | `BinaryExpr("??")`（发散右式） | **是**（成功边解包 `e.left`） | **本单核心收口**：`checkCoalesce` 将 `this.checkExpr(e.left)` 改为 `this.evalProducedValue(e.left)` |
| 18 | `seq`（`op === undefined`） | 元组 / `new ...` / 其他构造 | 元素 / 操作数位 | `evalSiblings` 调 `consumeInit` → **本单自动覆盖** |
| 19 | `seq`（其他 `op`） | 一元/二元算符、`is` 值位 | 算符操作数（按签名或只读） | `checkExpr` `seq`。**不动** |
| 20 | `BcStmt` 顶层出口 | `ValStmt`/`VarStmt`/`AssignStmt`/`ReturnStmt`/`RaiseStmt`/`ExprStmt`/`Block`/`Fence` | 消费者入口 | `consumeInit`（绑定/赋值/字面量）与 `checkExpr(e, "value")`（只读实参/目标/条件）与 `checkReturn`（`return`/`raise`）全部汇总至上述唯一入口；非消费 `val` 解构宿主归 **`D361`** |

#### C. `borrow_cfg/build.ts` 全部 7 类 `kind: "branch"` 生产者核对

| # | 位置 | 源语法 | `valueFromCond` | `fallthrough` | 本单 `checkBranch` 有效去向 `effDest` |
| :-: | :--- | :--- | :-: | :-: | :--- |
| 1 | `build.ts:625` | `&&`（`andBranch`） | — | `true` | **`"discard"`**（`isLogicBin`：右侧可能是 `is own` 降出的被测宿主 `ident`，绝非产值臂！） |
| 2 | `build.ts:741` | `\|\|` | — | `false` | **`"discard"`**（`isLogicBin`：布尔短路） |
| 3 | `build.ts:858` | `IfExpr` | — | `else === null` | 沿用入参 `dest`（`"discard"` / `"value"` / `"ret"` / `"raise"`） |
| 4 | `build.ts:863` | `MatchExpr` | — | `false` | 沿用入参 `dest` |
| 5 | `build.ts:903` | `CatchExpr` | `true` | `true` | 成功边 `e.cond` 走 `evalProducedValue`（`Q1 = A` 已拍板：含 `return` 内亦要求显式 `own`）；臂尾在 `dest === "discard"` 时升为 `"value"`（与 `gen.ts:2913,4223` 始终求值一致），其余沿用 `dest`（`return` 内臂尾仍免写 `own`） |
| 6 | `build.ts:960` | `SpinExpr` | — | `else === null` | 沿用入参 `dest` |
| 7 | `build.ts:1110` | `GuardStmt` | — | `true` | 恒为语句位 `"discard"`（`elseBlock` 发散） |

#### D. 流水线逐阶段核对（对照 `compiler_architecture_guide.md` §1）

- **前端 / Core 去糖 / Resolver / `decl_check`**：零改动，不新增 AST 字段，零浅拷贝丢键风险；
- **`verify/borrow_cfg/`（`ir.ts` / `build.ts` / `types.ts`）**：零改动；
- **`verify/ownership_checker.ts`**：唯一修改文件。不新增模块级可变状态（`E37` `state_guard` 登记数不变），不新增平行状态表、旁注表或侧信道字段（`patch_census` `T`/`K`/`W` 预期净增 `0`）；仅通过 `BranchDest` 传参下推消费语义并收敛至唯一消费助手 `evalProducedValue` 与 `checkReturnConsume`；
- **`verify/effect_inferencer.ts`**：零改动，自动受益于更精确的 `DropFact`（`mayLive` 与 `fwd` 认领）；
- **`backend/js/gen.ts` 与 `runtime/jrt.ts`**：按 `Q1 = A` 零改动。

---

### 0.3 改什么 / 不改什么

#### 改什么（全部为“根本”修法：收敛于 `ownership_checker.ts` 唯一消费判定入口）

1. **`BranchDest` 扩展与全路径透传（`ownership_checker.ts:231, :1051, :1334, :1603-1646`）**：
   - `type BranchDest = "discard" | "value" | "ret" | "raise";`
   - `checkBlock(stmts, tailDest?: BranchDest)` 透传 `tailDest` 至 `checkStmts(stmts, tailDest)`；`case "block"` 与 `case "fence"` 同步传 `tailDest`，彻底根治嵌套块内控制流壳（如 `if c1 { if c2 { r1 } else { r2 } } else { r3 }`、`match x { A -> { r1 } }`、`rcheck(v) { ... }`）丢失外层去向的问题；
   - `checkBranch` 对 `isLogicBin`（`&&` / `||`）强制 `effDest = "discard"`；对 `e.valueFromCond === true`（`CatchExpr`），在 `dest === "discard"` 时升格 `effDest = "value"`（匹配 `gen.ts:2913,4223`），且按 `Q1 = A` 对 `e.cond` 统一走 `evalProducedValue`；将 `effDest`（非 `"discard"` 时）统一传给 `checkStmts(arm, ...)`，不再局限于 `tail.kind === "branch"`。
2. **非返回产值消费统一入口 `evalProducedValue(expr)`（与 `consumeInitBody` 同口径、保 `D133` 临时认领）**：
   - `expr.kind === "branch"` → `this.checkExpr(expr, "value")`；
   - `peelOwn(expr)` → 命中 `redundantOwn` 报 `W0203` 并按无 `own` 继续；否则 `this.checkExpr(expr, "value")`（同时执行 `ownPlace`、`noteStmtHook`、`noteErasure`、`noteTemp`，使外层 `fwd` 精确区分 `val y = ...` 认领与 `peek(...)` 语句末析构）；
   - `toDyn(expr) !== null` → `this.checkExpr(expr, "value")`（保栈 `dyn` 就地借用擦除不误报 `E0211`）；
   - `index` 且 `indexOpCall !== null || isRangeIndex` → `this.checkExpr(expr, "value")`；
   - `rootPath(expr) !== null` → `this.copyPlace(expr)` + `noteStmtHook(expr)` + `noteErasure(expr)`（对 `UniqueMove` / 无约束泛型 `T` / `gc` 路径精准报 `E0211` / `E0208`，对 `TrivialCopy` / `SharedValue` / 视图 / `dyn` 放行）；
   - 其余右值 → `this.checkExpr(expr, "value")`。
3. **返回位壳臂尾统一入口 `checkReturnArmTail(value, isRaise)` + 共用 `checkReturnConsume(value, span, skipView)`**：
   - 顶层 `checkReturn` 与 `return`/`raise` 壳臂尾共用唯一 `checkReturnConsume`（含 `peelOwn` + `W0203`、`isViewTy(curRet)` 视图/擦除转发、`indexOpCall`/`isRangeIndex`、`heapUnbox`、拥有绑定 `markMoved(b)` + 非拥有绑定 `E0211` + 已移交 `E0201`、投影/解引用 `copyPlace`）；
   - `R4` 局部 `BumpArena` 检查去重：顶层 `checkReturn` 仅在 `value.kind !== "branch"` 时跑 `emitLocalArenaEscapeIfUnmoved`，分支臂尾在 `checkReturnArmTail` 内跑（同时覆盖臂内局部 `BumpArena`，且在 `CatchExpr` 处补查 `e.cond`），零双报 `E0322`；
   - `RcheckGuard` 围栏叶子在 `checkReturnArmTail` 走 `checkExpr` 避免叠报 `E0211`（`E0227` 仍由外层 `checkReturn` 统一报出）；`guardFlowOut` 与 `checkRetView` 复用既有 `blockExit` / 外层 `checkReturn`，零重复诊断。
4. **二元 `??`（`seq` 且 `op === "??"`）真短路分支 + 两侧消费校验（`ownership_checker.ts:4991`）**：
   - 登记 `fwd: [...e.exprs]`；先对 `e.exprs[0]` 调 `evalProducedValue`；若 `flow === "fall"`，克隆栈对 `e.exprs[1]` 调 `evalProducedValue`，然后以 `[parent, rightStack]`（`right` 未发散时）经 `phiMoved` 汇合——同时闭合 `??` 隐式移交 `E0211` 与 `(own o1) ?? (own r2)` 的 `D133` `mayLive` 漏报。
5. **发散 `coalesce`（`o ?? return/break/continue`）消费校验（`ownership_checker.ts:4674`）**：
   - 将 `this.checkExpr(e.left)` 改为 `this.evalProducedValue(e.left)`，保持 `tmpMark`、失败边克隆/还原与 `fwd: [e.left]` 不变。
6. **测试与台账收口（IMPLEMENTING 阶段）**：
   - 新增 `compiler/tests/spec_corpus/E0211/` 独立单文件正反例（逐子分支一文件，满足 SOP §5 G2 ②）；
   - 新增 `compiler/tests/runtime/ownership_tests.ts` 运行回归与 `D133` `DropEff` 分支/短路回归；
   - 更新 `docs/ledger/compiler.md` 中 `D342` 状态为“已修，待验收线关闭”；
   - 按规则 4b 在批次文件 `docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json` 登记本批次首个未用种子 **`684224000`**（范围 `[684224000, 684225000)`，已与全局 `docs/tests/fuzz_seeds.json` 全部 `historical_used_seeds` 与 `allocations` 去重，绝不修改全局 `docs/tests/fuzz_seeds.json`）。

#### 不改什么

- 不改任何语言规范卷、文法/诊断/属性/内建真值源或生成物；
- 不碰 `ownership_checker.ts` 中 `elemFrozen` / `D335` / `D337`（归 `Builtin-Prep-3`）；
- 不改 `compiler/src/backend/js/gen.ts` 与 `compiler/runtime/jrt.ts`（`Q1 = A` 已锁定）；
- 外围基线独立 🔴 Major 缺陷 `D359`（`PropagateExpr` `o?` / `r?.n`）、`D360`（`gen.ts` 无分号嵌套丢弃块尾）、`D361`（`val` 解构借用语句临时）、`D362`（`CatchExpr` 栈 `dyn` 临时擦除）不混入本单，已全部领号入账呈报高优排期。

---

### 0.4 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线目标 | AST / `BcExpr` 消费点 | 失败关闭行为 |
| :-: | :--- | :--- | :--- |
| **FC-1** | 值位壳臂尾零漏放 | `if` / `match` / `catch` / `spin` 在 `dest === "value"`（含 `val`/`var`/赋值/字段/数组/元组/只读实参 `peek(...)`/成员目标）及任意层嵌套 `block`/`fence` | 未写 `own` 的具名 `UniqueMove` / 无约束泛型 `T` 走 `copyPlace` 必报 `E0211`（`gc` 路径报 `E0208`），不静默滑入只读 `checkExpr` |
| **FC-2** | 返回位壳臂尾零漏放 | `return` / `raise` 下的 `if` / `match` / `catch` 及其任意层嵌套块臂尾 | 全部归口 `checkReturnConsume`：非拥有绑定（只读/`mut` 形参、模式借用绑定、`static`）必报 `E0211`；投影/解引用走 `copyPlace` 报 `E0211`/`E0208`；拥有绑定必经唯一助手 `markMoved` 同步置 `state = "moved"` 与 `mayLive = false` |
| **FC-3** | `catch` 成功边消费收口 | `branch` 且 `e.valueFromCond === true`（`val`、只读实参、丢弃语句、及方案 A 下的 `return`） | `e.cond` 必经 `evalProducedValue` 校验消费，缺 `own` 报 `E0211`，绝不以 `checkExpr` 放行 |
| **FC-4** | `??` 双侧消费与短路 `mayLive` 守恒 | `seq` 且 `e.op === "??"`（`e.exprs.length === 2`） | 左右两侧均经 `evalProducedValue`；右侧在克隆栈求值并经 `phiMoved` 汇合，保证 `mayLive` 不因短路丢失 |
| **FC-5** | `coalesce` 左侧消费收口 | `coalesce`（`o ?? return/break/continue`） | `e.left` 经 `evalProducedValue` 校验，缺 `own` 报 `E0211`；失败边克隆/还原与 `tmpMark` 隔离保持不变 |
| **FC-6** | `&&` / `||` 不误伤 | `branch` 且 `e.src.kind === "BinaryExpr" && (op === "&&" \|\| op === "\|\|")` | 强制 `effDest = "discard"`，绝不对 `is own` 链降出的被测宿主误报 `E0211` |
| **FC-7** | 视图 / 栈 `dyn` / 丢弃位 `if`/`match` 不误伤 | `toDyn(e) !== null`、`isViewTy`、`<T: TrivialCopy>`、`<T: SharedValue>`、顶层 `if`/`match` 语句丢弃位 | `evalProducedValue` 对 `toDyn` 放行借用；`copyPlace` 对 `trivial`/`shared`/视图/`dyn` 放行；`dest === "discard"` 的 `if`/`match` 不消费臂尾 |
| **FC-8** | `D133` 临时值 `fwd` / `claimTemp` 零泄漏零双计 | `peek(if c { own r1 } else { own r2 })`、`val y = if c { own r1 } else { own r2 }`、`return if c { val x = mk(); x } else { mk() }` | `evalProducedValue` 对 `own` 走 `checkExpr` 记 `noteTemp` 而不提前 `claimTemp`，外层借用位语句末计入临时析构、移交位经 `fwd` 认领；臂内局部返还前 `markMoved` 防 `dropFrame` 误计 |
| **FC-9** | 诊断零叠报 | `return if c { ... }` 下的 `E0322`（R4）、`E0227`（围栏）、`E0202`/`W0201`（guard）、`E0207`（视图） | 各检查各只有唯一发射点（R4 仅在非 `branch` 顶层或臂尾发射，`RcheckGuard` 叶子不叠 `E0211`） |
| **FC-10** | `BcStmt` / `BranchDest` 穷尽性 | `checkStmtBody` 与 `checkBranch` | 不新增未处理 `BranchDest` 落空分支，保持原有 `never` 穷尽检查 |

---

### 0.5 导出副本原型改动摘要与实测数据

> 原型仅在 `git archive HEAD` 临时导出副本上验证后删除，**未提交任何编译器代码**。

- **原型改动摘要**（仅 `compiler/src/verify/ownership_checker.ts` 1 个文件）：
  1. `BranchDest`（`:231`）增加 `"raise"`；
  2. `checkBlock`（`:1051`）新增可选参数 `tailDest?: BranchDest` 并传给 `checkStmts`；`checkStmtBody` 的 `block`/`fence`（`:1603-1615`）下传 `tailDest`；`expr` 分支（`:1645`）按 `tailDest` 分派至 `evalProducedValue` / `checkReturnArmTail` / `checkExpr(..., "discard")`；
  3. `checkBranch`（`:1334`）加 `isLogicBin` 判别、`CatchExpr` 丢弃位升格 `"value"`、`valueFromCond` 调 `evalProducedValue(e.cond)`、对全部非 `"discard"` 臂下传 `effDest`；
  4. 新增 `evalProducedValue`、`checkReturnArmTail`，从 `checkReturn`（`:2284`）抽出共用 `checkReturnConsume`；
  5. `checkCoalesce`（`:4674`）改用 `evalProducedValue(e.left)`；`checkExpr` `seq` 分支（`:4991`）对 `e.op === "??"` 实现短路克隆栈 + `evalProducedValue` + `phiMoved`。
- **导出副本实测结果**：
  - `npm run typecheck`（`tsc -p .`）：**0 错误**；
  - `spec_corpus --only E0204`：**94/94 通过**（`gap 0`、`known 0`）；
  - `spec_corpus --only E0211`：**104/104 通过**（`gap 0`、`known 0`）；
  - `node --test tests/runtime/ownership_tests.ts`：**15/15 通过**；
  - [`proto_neg_e0211.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/proto_neg_e0211.jn)（16 组负例）：精确产出 **24 条错误（23 `E0211` + 1 `E0201`），0 警告**；
  - [`proto_pos_run.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/proto_pos_run.jn)（9 组正例）：`check` 零诊断，**`run` 9/9 通过，0 违例**；
  - `D133` `DropEff` 6 组专项对照（基线 vs 原型）：
    - `return if c { r } else { r }`：基线误报 `E0204` → 原型 **0 误报**；
    - `return if c { r } else { mk() }`：基线/原型均精确报 **`E0204`**；
    - `val y = (own o) ?? (own r2); return own y`：基线漏报（0 诊断）→ 原型精确报 **`E0204`**；
    - `peek(if c { own r1 } else { own r2 })`：基线/原型均精确报 **`E0204`（语句级临时值）**；
    - `val y = if c { own r } else { own r }; return own y`：基线/原型均 **0 误报**；
    - `return if c { val x = mk(); x } else { mk() }`：基线误报 `E0204` → 原型 **0 误报**；
  - **全仓 `impact_scan.ts` 实测（7,382 个 `.jn`/`.jni` 文件，总耗时 80.2s）**：
    - `相同 7380`；**`新增拒绝 0`**；**`新增接受 0`**；**`其他诊断变化 2`**（均为既有负例探针文件补齐此前漏报的 `E0211`）：
      1. `docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r07_two_traits_host_tc_ok.jn:22:32`（错误 `1→2`）：该文件第 21 行 `val f: E<C> = e` 基线已报 `E0211`（歧义关联类型保守按 `UniqueMove` 判），第 22 行 `return match e { E.P(x) -> { x } _ -> { 0 } }` 补报同源 `E0211`；
      2. `docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f1_local.jn:41:32, :42:18`（错误 `12→14`）：该负例探针 `fn c9(f: heap? fn(i64) -> i64)` 将只读 `UniqueMove` 形参 `f` 连续两次用于 `f ?? mk(...)` 无 `own`，补报 2 条 `E0211`。

---

### 0.6 探针维度、正交矩阵与撤回变异规划

- **正交维度**：四壳（`if` / `match` / `catch` / `??`+`coalesce`）× 五位置（`val` 初始化 / 赋值与字段元素 / 只读实参 `peek(...)` 与接收者 / `return`+`raise` / 顶层丢弃语句）× 六类型类（具体 `UniqueMove` / 无约束泛型 `T` / `TrivialCopy` / `SharedValue` / 视图 `str`+`[]T` / 栈 `dyn` 擦除）× 三所有权来源（本地拥有 / 只读形参 / 模式借用绑定）× 嵌套组合（块内嵌套壳、臂尾 `??`、`(if ...).own_self()`、`D133` 自定义 `drop`）。
- **G4 三刀撤回变异（导出副本上执行）**：
  - **M1**：撤回 `evalProducedValue` 中 `copyPlace` 分支 → `val y = if c { r1 } else { r2 }` 与 `peek(if c { r1 } else { r2 })` 漏报 `E0211` 变红；
  - **M2**：撤回 `checkReturnArmTail` 分派 → `return if c { ro_r1 } else { r2 }` 与 `return match w { One(r) -> r ... }` 漏报 `E0211` 变红；
  - **M3**：撤回 `??` / `coalesce` 的 `evalProducedValue` 调用 → `(own o1) ?? r2` 与 `o ?? return 0` 漏报 `E0211` 变红。
- **Fuzz 种子规划**：批次号段 `[684224000, 684225000)` 首个未用种子 **`684224000`**，实施阶段新建 `docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json` 登记（`phase: "IMPLEMENTING"`），跑 `--n 3000 --seed 684224000 --show 0` 及 `--gc-audit=stress`。

---

### 0.7 影响面预测（`impact-predict`）

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r07_two_traits_host_tc_ok.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f1_local.jn"
  ]
}
```

---

## 待用户裁定项

无。（原 `Q1` 已于 2026-12-03 经用户拍板选 A——不改 `gen.ts`，`catch` 成功边即使在 `return` 内亦要求显式 `own`，`catch` 臂尾仍免写 `own`；详见决策单 [`T-20261202-d342-shell-implicit-move_Q1.md`](../../orchestrator/batches/B-20261202-d342-shell-implicit-move/decisions/T-20261202-d342-shell-implicit-move_Q1.md)。）

---

## 请验收线确认项

1. **`&&` / `||` 逻辑短路分支强制 `effDest = "discard"`**：依据 `borrow_cfg/build.ts:625,741`，`&&` 链中的 `b is P(own w)` 被 `buildCondBcExpr` 降为裸宿主 `ident("b")`，其臂尾并非产值槽；强制 `"discard"` 可避免误报 `E0211`（导出副本实测可消除 4 个既有 `is-own` 探针误拒，使全仓 7,382 文件新增拒绝降为 `0`）。
2. **二元 `??` 改为真短路分支（克隆栈 + `phiMoved`）**：依据 `core/02 §3.1` 第 6 条与 `core/04 §5.4` 第 1 行，`a ?? b` 在 `a` 非空时不求值 `b`；将 `seq("??")` 从顺序遍历改为短路汇合可同步堵住 `(own o) ?? (own r2)` 的 `D133` `mayLive` 漏报（实测基线漏报 `E0204`，原型精确报出）。
3. **`R4` 局部 `BumpArena` `E0322` 去重落点**：依据 `arena_provenance.ts:292-299`，`r4LocalsOf(branch)` 已遍历臂尾；实施时仅在顶层 `checkReturn`（`value.kind !== "branch"`）与 `checkReturnArmTail`（以及 `CatchExpr.cond`）各查一次，避免 `return if c { p } else { q }` 双报 `E0322`，并顺带覆盖臂内局部 `BumpArena`。

---

## 需留意事项（告知）

1. **新登记 4 项基线既有独立 🔴 Major 健全性缺陷（已通过 `ledger_seq.ts` 领号写入 [`docs/ledger/compiler.md`](../../ledger/compiler.md)，全部附可复现探针 [`baseline_extra_major_repro.jn`](../../design/archive/v0.2-acceptance-probes/2026-12-03_d342_shell_implicit_move_step0/baseline_extra_major_repro.jn)，请单独高优排期）**：
   - **`D359`**：`PropagateExpr`（`o?` / `r?`）作用于具名 `UniqueMove` 绑定时，`peek(o?)` 漏报致 `[UAF]`、`return o?` 检查器置 `moved` 但 `gen.ts` 退回 `rt.use` 复制致 `[DOUBLE_DROP]`、`r?.n`（`Res ! E` 经 `D96` 改写）致 `[DOUBLE_DROP]`；
   - **`D360`**：`gen.ts:2666,2680`（`block(b, null)` / `loopBodyStmts`）对无分号丢弃块尾嵌套 `IfExpr`/`MatchExpr` 调 `gp` 而非 `exprStmt`，触发 `[READ_MOVED]`；
   - **`D361`**：`val` 解构借用语句级临时值（`val (a, b) = mk_pair()`）未拦且不延寿，触发 `[UAF]`（且 `borrow_cfg/build.ts:486` 将非消费壳宿主降为 `discard`）；
   - **`D362`**：`CatchExpr` 擦除为栈 `dyn`（`val d: dyn Show = r catch _ { r2 }`）经语句临时 `$v` 调 `rt.dynOf`，触发 `[UAF]`。
2. **`D133` `DropEff` 精度顺带收益**：统一收口 `return` 壳消费（`markMoved` + `phiMoved`）与 `??` 真短路分支后，实测消除 2 处基线 `E0204` 误报（`return if c { r } else { r }` 与臂内局部返还）及 1 处 `E0204` 漏报（`(own o) ?? (own r2)` 短路未移出 `r2`）。
3. **`impact-predict` 2 个既有负例探针变化**：`docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/r07_two_traits_host_tc_ok.jn`（`1→2`）与 `docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/F_fnval/f1_local.jn`（`12→14`）均为基线已拒负例文件，补齐此前漏报的 `E0211`；全仓其余 7,380 个文件零变化（新增拒绝 `0`、新增接受 `0`）。
4. **批次 Fuzz 种子登记**：已从本批次号段 `[684224000, 684225000)` 分配 `684224000` 写入 [`docs/orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json`](../../orchestrator/batches/B-20261202-d342-shell-implicit-move/fuzz_seeds.json)（`phase: "IMPLEMENTING"`，未改全局 `docs/tests/fuzz_seeds.json`）。
5. **语句丢弃位 `catch` 口径与回归用例**：`r catch _ { r2 };`（`UniqueMove` 具名绑定缺 `own`）因 `gen.ts:2913,4212` 恒按值求值并 `rt.discard`，静态统一报 `E0211`（`E0211-N105.jn`）；补齐 `(own r) catch _ { own r2 };` 后正常运行 0 违例（`E0211-P21.jn`），`void ! E` 与 `i64 ! NErr` 语句位 `catch` 零误伤。
6. **既有 M1 单测夹具同步**：`compiler/tests/sema/run_tests.ts:825-875` 中 2 条早期 M1 `?? return/break/continue` 单测夹具此前把 `x: heap? Node`（只读 `UniqueMove` 形参）无 `own` 传入 `??`（恰属 `D342` 缺陷形态），已同步改写为 `own x: heap? Node` + `(own x) ?? return p` 与 `x: i64?`，保持原测试意图并恢复 `E9` 全绿。
7. **`&&` / `||` 短路分支不登记 `D133` 临时透传**：`checkBranch` 中 `isLogicBin` 强制 `effDest = "discard"` 后不再向 `this.tmps` 写入布尔短路分支的 `fwd` 条目（仅涉 `bool`，不影响析构记账）。

---

## 实施与 G4 提交态自检记录（`71e9ed96`）

### 1. 做了什么与修法性质汇总

| 项目 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 值位控制流壳消费收口 | `checkBranch` 未下传非 `branch` 臂尾去向、`checkBlock`/`fence` 吞 `tailDest` | `if` / `match` / `catch` / `spin` 在绑定、赋值、字段、数组、只读实参、成员目标及任意层嵌套块 | `BranchDest` 经 `checkBlock`/`fence` 透传；所有非返回产值槽收敛至唯一入口 `evalProducedValue` | **根本**（唯一消费判定入口，零平行表） | `E0211-N95`～`N98`、`N102`、`N103`、`N105`、`N110`、`P18`、`P21`～`P23`、`E0201-N84` |
| `return` / `raise` 壳臂尾消费与 R4 去重 | `checkReturn` 遇 `branch` 跳过臂尾所有权消费校验 | `return` / `raise` 下的 `if` / `match` / `catch` 及其嵌套块臂尾 | 顶层与臂尾共用唯一 `checkReturnConsume`；R4 `E0322` 由非 `branch` 顶层与臂尾/`catch.cond` 各查一次 | **根本**（与顶层 `checkReturn` 单一定义处合并） | `E0211-N99`～`N101`、`N104`、`N111`、`P19`、`P25`、`E0203-N60`、`E0322-N7`、`E0204-N64`/`P35`/`P36` |
| `??` / `coalesce` 消费与短路 `mayLive` | `seq("??")` 顺序只读遍历、`checkCoalesce` 只读求 `e.left` | 二元 `a ?? b` 与发散 `o ?? return/break/continue` | 两侧与 `e.left` 统一调 `evalProducedValue`；`??` 右侧改为克隆栈 + `phiMoved`（发散 `isNeverCall` 不入汇合） | **根本**（消除顺序遍历与短路语义背离） | `E0211-N106`～`N109`、`P20`、`E0201-N85`、`E0204-N65` |
| 臂尾 `never` 发散回归防线 | `case "expr"` 原仅在 `tailDest === undefined` 判 `never` 调用 | `value`/`ret`/`raise`/`discard` 臂尾与 `??` 右侧 `never` 调用 | 抽 `isNeverCall` 对全部去向臂尾及 `??` 右侧统一生效 | **根本**（单一谓词入口） | `E0211-P24`、`ownership_tests.ts` #16 |

- **修法性质统计**：根本 4 项 / 补丁 0 项 / 临时措施 0 项（无新登记临时措施）。
- **补丁指标（`python3 docs/tests/patch_census.py compiler <origin/develop>/compiler`）**：
  - `verify/ownership_checker.ts`：`S 19（+2）`、`F 5（+0）`、`T 1（+0）`、`R 26（-1）`、`W 14（+0）`、`K 22（+0）`、`G 0（+0）`；
  - 合计：`S 69（+2）`、`F 27（+0）`、`T 9（+0）`、`R 276（-1）`、`W 125（+0）`、`K 41（+0）`、`G 10（+0）`；
  - `S +2` 理由：1 处 `isLogicBin`（`e.src?.kind === "BinaryExpr"` 区分布尔短路与产值分支，FC-6）与 1 处 `evalProducedValue` 中 `expr.kind === "branch"` / `expr.kind === "index"` 复用既有分支/下标算符入口；`T`/`W`/`F`/`K` 均为 `0`，`R` 净减 `1`。

### 2. G2 先红与 G4 提交态实测数据

- **G2 先写用例跑红（改动 `ownership_checker.ts` 前实测）**：
  - 新增 33 条语料：`run 14/33 通过`，**19 条红**（`E0211-N95`～`N111` 共 17 条缺 `E0211`、`E0204-N65` 缺 `E0204`、`E0204-P35` 多 `E0204`）；
  - `tests/runtime/ownership_tests.ts` 新增 3 组测试跑红（`R4` 臂内局部与 `catch` `E0322` 计数不符）。
- **G4 提交态导出副本全量回归（`git archive 71e9ed96` 干净副本实测）**：
  - `node tools/regress.ts`：**45 / 45 项通过**（总耗时 733.9s）：
    - `E1`/`E2`/`E3`/`E26` 四个 `*-check`：零漂移；
    - `E9` 语义：52/52 + 全部子套件通过（含 `FC-10 Checker`）；
    - `E16` 规范语料：共 2926 条，`run 2904/2904 通过`（`gap 18`、`known 4`）；
    - `E19` 类型检查：`tsc 0 错误`；
    - `E21` 参考执行·所有权：`18 passed`；
    - `E23` 参考执行·差分：健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`；
    - `E24` 差分模糊：健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`；
    - `E34` 能力缺口门禁：`3010 个单元，接受 859，capability 跳过 0 次`；
    - `E36` `typeOf` 写入冲突：`冲突 0 个`；
    - `E37` 状态登记守卫：`16 / 16 一致`；
    - `E42` 形式化预言机差分：`predicate 120/120, matrix 198/198 (formal_lags=0)`。
  - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致**。
- **新种子差分模糊实测（`seed = 684224000`，登记于批次 `fuzz_seeds.json`）**：
  - `node tools/fuzz.ts --n 3000 --seed 684224000 --show 0`：变异体 1959，接受 333（干净 257，未验证 76），**健全性缺陷 `0（内存）/ 0（类型）`**，**审计缺陷 `0`**，R5b 不可达变多 `0`；
  - `node tools/fuzz.ts --n 3000 --seed 684224000 --gc-audit=stress --show 0`：同种子 stress 审计 **健全性缺陷 `0 / 0`，审计缺陷 `0`**。
- **G4 导出副本撤回变异（4 刀全红）**：
  - **M1**（撤回 `evalProducedValue` 中 `copyPlace`）：`E0211-N95`、`E0211-N97` 均报 `❌ 失败（缺 E0211）`（`run 0/2`，退出码 `1`）；
  - **M2**（撤回 `checkReturnArmTail` 分派）：`E0211-N99`、`E0211-N100`、`E0211-N101`、`E0211-N111` 均报 `❌ 失败（缺 E0211）`（`run 0/4`，退出码 `1`）；
  - **M3**（撤回 `??` / `coalesce` 的 `evalProducedValue` 调用）：`E0211-N106`～`N109` 均报 `❌ 失败（缺 E0211）`（`run 0/4`，退出码 `1`）；
  - **M4**（恢复 `isNeverCall` 的 `tailDest === undefined` 守卫）：`E0211-P24` 报 `❌ 失败（多 E0201）`（`run 0/1`，退出码 `1`）。

### 3. 必做失败关闭防线逐号落点核对（`FC-1`～`FC-10`）

| 编号 | 落点（`文件:行号`） | 核实结论 |
| :-: | :--- | :--- |
| **FC-1** | `ownership_checker.ts:1051` (`checkBlock`), `:1334-1375` (`checkBranch`), `:1615-1668` (`checkStmtBody`), `:2307-2336` (`evalProducedValue`) | 已落实，M1 变异验证有效 |
| **FC-2** | `ownership_checker.ts:2339-2435` (`checkReturnArmTail` / `checkReturn` / `checkReturnConsume`) | 已落实，M2 变异验证有效 |
| **FC-3** | `ownership_checker.ts:1338-1344` (`checkBranch` `e.valueFromCond === true`) | 已落实，`Q1 = A`，`E0211-N102`/`N104`/`N105` 覆盖 |
| **FC-4** | `ownership_checker.ts:5067-5085` (`checkExpr` `seq` `e.op === "??"`) | 已落实，M3 变异与 `E0204-N65` / `E0201-N85` 验证有效 |
| **FC-5** | `ownership_checker.ts:4747-4768` (`checkCoalesce`) | 已落实，M3 变异与 `E0211-N109` 验证有效 |
| **FC-6** | `ownership_checker.ts:1336-1337` (`isLogicBin`) | 已落实，全仓 7,382 文件新增拒绝 0 |
| **FC-7** | `ownership_checker.ts:2322-2335` (`toDyn` / `copyPlace`), `:1358` (`discarded`) | 已落实，`E0211-P22`/`P23` 运行通过 |
| **FC-8** | `ownership_checker.ts:2318-2321` (`own` 走 `checkExpr` 保 `noteTemp`), `:1351-1354` (`fwd`) | 已落实，`E0204-P35`/`P36`、`E0204-N64`/`N65` 全过 |
| **FC-9** | `ownership_checker.ts:2344-2353`, `:2359-2361`, `:1341-1343` | 已落实，`ownership_tests.ts` #17/#18 精确计数断言通过 |
| **FC-10** | `ownership_checker.ts:231` (`BranchDest`), `:1657-1680` (`checkStmtBody` 穷尽) | 已落实，`tsc` 0 错误 |

### 4. 没做 / 交接

- **提交号**：实现提交 `71e9ed96`（`feat(compiler)`），本日志与交接汇总随 `docs(tasks)` 提交。
- **声称关闭 / 达成**：[`D342`](../../ledger/compiler.md#d342)（已更新为“已修，待验收线关闭”）；全部第 0 步核对补充（7 项）与交接单完成标准 1～5 项均已落实。
- **已知未做（范围外独立台账）**：外围基线 🔴 Major `D359`（`PropagateExpr` `o?` / `r?.n`）、`D360`（`gen.ts` 嵌套无分号丢弃块尾）、`D361`（`val` 解构借用语句临时）、`D362`（`CatchExpr` 栈 `dyn` 临时擦除）按 SOP §4.3 另单高优排期；本单状态为 **🔎 自检通过，待独立验收**。

---

## 流程摩擦

- 交接单 [`docs/handoff/T-20261202-d342-shell-implicit-move.md`](../../handoff/T-20261202-d342-shell-implicit-move.md) §“用户已定”第 2 条要求 `return` 位控制流壳的 `catch` 成功边免写 `own`（按 `checkReturn` 置 `Moved`），同时 §3 禁止修改 `gen.ts`；但基线实测 `gen.ts:4212-4213` 对 `CatchExpr.inner` 恒发射 `rt.use` 复制而非移交，两条交接要求互斥且放行必致 `[UAF]`，因此第 0 步只能挂 `Q1` 触发 `NEED_HUMAN` 请用户拍板（起草期未对 `return r catch _ { r2 }` 跑 `jrt` 复测即锁定“不改 `gen.ts`”）。
