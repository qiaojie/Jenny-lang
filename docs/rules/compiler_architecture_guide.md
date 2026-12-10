# 编译器架构图纸与 Agent 检索避坑指南

> **何时读**：定位编译器 bug、实施语义/降级/双后端切片、开展结构重构（[`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)）、审查跨阶段影响面、写结构设计卡（[实施 SOP](./implementation_sop.md) §4.2）时。
> **目标**：让 Agent 在当前 **约 15.9 万行非生成源码**（`compiler/src` 132 文件 104,086 行、`compiler/runtime` 6 文件 19,172 行、`compiler/tools` 42 文件 25,482 行、`runtime/c99` 22 文件 10,347 行；含生成物总计 ~7.6 MB）中，每次只加载 **1%～2%（200～600 行）** 上下文即可精准定位，并避免重复踩入历史高频陷阱。
> **行号基线**：2026-12-09 在 `develop`（`bb6373c6`）上经 TypeScript AST 实测。行号会随提交漂移，精确定位以 `node compiler/tools/sym.ts <符号>` 为准，下表只作地标。

---

## 1. 编译器全链路流水线（Pipeline & Data Flow）

```mermaid
flowchart TD
  subgraph Frontend["1. 前端解析与门禁 (check_file.ts)"]
    A[".jn / .jni 源码"] --> B["fence_extractor.ts<br/>提取 jenny_decl / jenny_test"]
    B --> C["lexer.ts → rd_parser.ts<br/>生成 Surface ModuleFile"]
    C --> D["feature_gate.ts<br/>延迟特性门禁 E0109"]
    C --> E["syntax_checker.ts<br/>禁用名 E0107/E0108、缺 ensures E0104"]
  end

  subgraph CoreIR["2. Core 去糖、包与名字解析 (sema/check.ts)"]
    C --> F["core/lower.ts: coreOf(file)<br/>剥 GroupExpr、降 PipeExpr、展字段简写"]
    F --> G["resolve/resolver.ts + resolve/module_paths.ts<br/>词法作用域、模块路径单一入口、写 TypeName.declKey"]
    M["module/package.ts<br/>Tapestry.toml、多模块装载、孤儿 impl、.jnsum"] --> G
  end

  subgraph Neutral["3. 中立纯语义层 (sema/* · E43 守卫零 verify/ 依赖)"]
    N["type_names / bound_alias / predicates / type_subst<br/>type_id / drop_eff / param_placement / builtins*"]
  end

  subgraph SemaVerify["4. 静态验证层 (verify/*)"]
    G --> H["verify/type_wellformed.ts<br/>引用构造器良构 E0301-E0303"]
    G --> I["verify/decl_check.ts → verify/decl_check/* (20 模块)<br/>buildIndex / solver 局部双向求解 / synth & check / CTFE / post_inst"]
    I --> A_GC["verify/arena/* (4 模块) & verify/gc/* (5 模块)<br/>Arena 可存性/逃逸与借用溯源、GC 策略与强引用环 G_S"]
    I --> J["verify/borrow_cfg/* → verify/ownership/* (7 层无环 DAG)<br/>借用/移动 σ 状态机、Origin 溯源、冻结锁 E02xx"]
    I --> K["verify/bounds_prover.ts & verify/effect_inferencer.ts<br/>下标证明 E0711、全函数图 Effect 推导 E0204"]
  end

  subgraph Lower["5. 后端中立共用降级层 (backend/lower/* · E43 严禁 import verify/)"]
    L["abi / layout / cleanup / mono<br/>gc_typeinfo / gc_roots / gc_guards"]
  end

  subgraph Backends["6. 双后端与运行期（独立审计预言机 vs 原生机器码）"]
    I --> JS["参考后端 backend/js/*<br/>gen.ts / run.ts / arena_elide.ts"]
    L --> JS
    JS --> JRT["TS 审计运行时 compiler/runtime/*<br/>jrt / gc_rt / gc_audit / arena_rt / golden_stream / profiler"]

    I --> C99["C99 原生后端 backend/c99/* (16 模块 · 0 值循环 DAG)<br/>context / emit_{decl,gc,builtin,modules,pat,common,domains,coerce,call,agg,expr,stmt} / driver"]
    L --> C99
    C99 --> RT["纯 C 运行时 runtime/c99/ (libjenny_rt v1)<br/>rt_{core,stack,arena,handle,gc,golden}.c"]
  end

  Neutral -.-> SemaVerify
  Neutral -.-> Lower
  Neutral -.-> Backends
```

### 关键调度入口

- **CLI 总入口**：[`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)（薄入口）→ [`compiler/src/jenny_cli.ts`](../../compiler/src/jenny_cli.ts)（零副作用主体 `runJennySync` / `runJennyCli`；进程内隔离测试辅助见 [`compiler/tests/cli_inproc.ts`](../../compiler/tests/cli_inproc.ts)）
- **单文件前端 + 配对 `.jni`/`.jn` 调度**：[`compiler/src/check_file.ts`](../../compiler/src/check_file.ts)（1,132 行：`loadFile` `:151`、`frontendRun` `:485`、`checkFile` `:497`）
- **模块语义主干**：[`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)（385 行：`checkModule` `:67`、`checkModuleReport` `:79`）
- **包与多模块依赖装载**：[`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)（1,866 行：`loadPackage` `:970`、`checkOrphanImpls` `:1353`、`checkModuleGraph` `:1685`）

---

## 2. 核心子系统与大文件行号地标（禁止整篇读入大文件）

> **检索铁律**：超过 1,000 行的文件（特别是 `jrt.ts`、`gen.ts`、`c99/emit_expr.ts`、`c99/emit_stmt.ts`、`decl_check/solver.ts`、`decl_check/check.ts`、`lower/mono.ts`、`rd_parser.ts`、`package.ts`），**严禁整篇读入上下文**。先用 `node compiler/tools/sym.ts <符号>`（支持 `--in decl_check`、`--in ownership`、`--in c99`、`--in lower`）或下表地标定位，再只读目标上下 100～200 行。

### 2.1 数据结构、身份键与中立纯语义层（优先读）

| 文件 | 行数 | 核心职责与行号地标 |
| :--- | ---: | :--- |
| [`core/ast.ts`](../../compiler/src/core/ast.ts) | 1,177 | **语义与双后端唯一消费的 AST 定义**：`NON_CHILD_KEYS` (`:95`)、`TypeExpr` (`:149`)、`TypeName` (`:167`，含 `declKey`/`declSegs`)、`STD_PKG_ID` (`:187`)、`stdMemIntrinsicOf` (`:200`)、`declKeyOf` (`:205`)、`moduleKeyOf` (`:231`)、`keyOf` (`:259`)、`stampDeclKey` (`:298`)、`Expr` (`:401`)、`Pattern` (`:670`)、`Stmt` (`:734`)、`TopDecl` (`:1059`)、`ModuleFile` (`:1076`) |
| [`core/lower.ts`](../../compiler/src/core/lower.ts) | 102 | `Surface → Core` 零拷贝去糖：`coreOf(file)` (`:99`，`WeakMap` 记忆化，保证各通道共享同一批 Core 节点引用) |
| [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) | 368 | **模块路径单一解析入口**：`canSeeInModule` (`:32`)、`ModulePaths` (`:104`，返回 `unloaded`/`module`/`member`/`missing` 四态与 `pub`/`pkg`/私有可见性判定，供 `resolver` 建 `DeclRef`，`decl_check` 不自行解析路径) |
| **中立纯语义层**（[`sema/type_names.ts`](../../compiler/src/sema/type_names.ts) 181L、[`sema/bound_alias.ts`](../../compiler/src/sema/bound_alias.ts)、[`sema/predicates.ts`](../../compiler/src/sema/predicates.ts)、[`sema/type_subst.ts`](../../compiler/src/sema/type_subst.ts)、[`sema/type_id.ts`](../../compiler/src/sema/type_id.ts)、[`sema/drop_eff.ts`](../../compiler/src/sema/drop_eff.ts)、[`sema/param_placement.ts`](../../compiler/src/sema/param_placement.ts)） | — | **零 `verify/` 依赖**（由 `E43` 常驻守卫），供前端、检查器、`backend/lower/` 与双后端共用。关键入口：`unameOfKey` (`type_names.ts:39`)、`declKeyOfDecl` (`:44`)、`nomName` (`:48`)；所有按类型/声明索引的表一律用 `DeclKey` / `unameOfKey`，禁按末段裸名建表（[`lessons.md`](./lessons.md) 第 13 条） |
| **语义诊断纯类型**（[`diagnostics/sema_diag.ts`](../../compiler/src/diagnostics/sema_diag.ts)） | 12 | `SemaDiagnostic` 接口唯一定义处（零 `verify/` 依赖；`sema/check.ts` 保留类型重导出，`ownership_checker.ts` 不留转发壳） |
| **四大单一真值源生成物**（[`syntax/index.gen.ts`](../../compiler/src/syntax/index.gen.ts)、[`diagnostics/registry.gen.ts`](../../compiler/src/diagnostics/registry.gen.ts)、[`attributes/registry.gen.ts`](../../compiler/src/attributes/registry.gen.ts)、[`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts) & [`sema/builtins_ast.gen.ts`](../../compiler/src/sema/builtins_ast.gen.ts)） | 生成物 | 分别由 `R14`、`R15`、`R16`、`library/builtin/*.jni`（回填 `R17`）经 `*-sync` 生成、由 `E1`/`E2`/`E3`/`E26` 校零漂移，**严禁手改** |

### 2.2 前端解析与名字解析（[`rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts) 1,921 行 · [`resolver.ts`](../../compiler/src/resolve/resolver.ts) 1,062 行）

| 文件与行号区间 | 负责内容 |
| :--- | :--- |
| `frontend/rd_parser.ts:297–423` | 顶层声明 `parseModuleFile` (`:297`)、`dispatchDecl` (`:353`)、蓝图断言尾 |
| `frontend/rd_parser.ts:424–676` | 语句 `parseStmt` (`:424`)、块尾值消歧 `parseBlock` (`:498`)、Pratt 表达式 `parseExpr` (`:555`)、`parseCondExpr` (`:625`) |
| `frontend/rd_parser.ts:677–988` | **类型表达式 `parseTypeExpr` (`:677`)**：`parseBaseType` (`:698`)、`parseTypeName` (`:783`)、`parseTypeFn` (`:884`)、`parseRefType` (`:914`)、`parseTypeDyn` (`:982`) |
| `frontend/rd_parser.ts:989–1401` | 泛型形参 `parseTypeParams` (`:989`)、返回与错误域 `parseReturnSpec` (`:1117`)、参数三态 `parseParam` (`:1170`)、函数 `parseFnDecl` (`:1204`)、属性 `parseAttributeList` (`:1317`) |
| `frontend/rd_parser.ts:1402–1921` | 模式 `parsePattern` (`:1402`)、构造实参 `parseInitList` (`:1556`)、调用实参 `parseCallArgs` (`:1599`)、`@builtin` 架构校验 |
| `resolve/resolver.ts:58–420` | `stampTypes` (`:58`)、`resolveModule` (`:110`)、`declareModuleLevel` (`:141`，同层重名 `E0317`)、导入解析、`bind` (`:395`，`E0316`/`E0317`) |
| `resolve/resolver.ts:421–642` | 类型名写键 `stampTypeName` (`:421`)、`checkTypeName` (`:453`)、`walkReturn` (`:488`)、`undeclared` (`:548`，含 `__jn_mem_*` 仅 `STD_PKG_ID` 放行)、路径分类 `classify` (`:571`) |
| `resolve/resolver.ts:643–1062` | `walkExpr` (`:643`)、`bindPattern` (`:807`)、`walkStmt` (`:833`)、`walkFn` (`:929`)、`walkTop` (`:949`) |

### 2.3 [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)（157 行）与 [`verify/decl_check/`](../../compiler/src/verify/decl_check/)（20 模块，共 19,393 行）

`decl_check.ts` 仅作薄编排入口（`typedCore` `:40`、`checkPackageImplOverlap` `:49`、`checkDeclRules` `:137`）。全部规则按层序落在 `verify/decl_check/` 的 20 个模块内，全员 **`K = 0`（零可变类字段）**，共享状态只经 `dc: DeclCheckCtx` 的四组字段（`in` / `ledger` / `state` / `cache`，叶字段上限 32）传递；唯一循环依赖为语言级互递归 `call_sig.ts ↔ synth.ts`（`sigOf ↔ synth`）。

| 模块 | 行数 | 负责内容 | 核心入口符号 |
| :--- | ---: | :--- | :--- |
| [`codes.ts`](../../compiler/src/verify/decl_check/codes.ts) | 241 | 诊断码常量与封闭修复建议表 `FIX` / `FixCode` | `FIX` (`:156`) |
| [`type_utils.ts`](../../compiler/src/verify/decl_check/type_utils.ts) | 457 | 类型辅助、标量/内建宿主表、`keyOf` | `substSelf` (`:171`)、`nullableInner` (`:242`)、`coreToTypeExpr` (`:265`)、`keyOf` (`:328`) |
| [`impl_pat.ts`](../../compiler/src/verify/decl_check/impl_pat.ts) | 334 | `impl` 目标模式与不相交特化匹配（`Ref-5b` 计划下沉至 `sema/`） | `patOfType` (`:87`)、`serPat` (`:164`)、`matchPat` (`:180`)、`unifyPat` (`:256`)、`implIdOf` (`:305`) |
| [`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts) | 765 | 按 `DeclKey` 唯一名建表 `buildIndex` 与 `impl` 提供者选择 | `buildIndex` (`:102`)、`pickProvider` (`:511`)、`traitImplMatch` (`:570`)、`inherentProviderFor` (`:716`) |
| [`context.ts`](../../compiler/src/verify/decl_check/context.ts) | 717 | `DeclCheckCtx` 构造、唯一效应写入 `effect`、诊断与名字查询 | `createDeclCheckCtx` (`:93`)、`effect` (`:268`)、`diag` (`:273`)、`resolveTypeName` (`:496`) |
| [`ctfe.ts`](../../compiler/src/verify/decl_check/ctfe.ts) | 828 | 别名环检测、CTFE 常量求值（`Ref-1d` 收敛 `D412` + `D419`）、唯一规范化 `normalizeTy` 与提交写入 `commitTy` | `evalConstVal` (`:105`)、`normalizeTy` (`:486`)、`commitTy` (`:620`)、`showType` (`:664`)、`checkAliasCycles` (`:722`) |
| [`bounds.ts`](../../compiler/src/verify/decl_check/bounds.ts) | 1,568 | 泛型约束与类型树良构（`E0304`/`E0305`/`E0515`）、擦除叶子、错误声明 `E0701` | `checkErrorDecl` (`:79`)、`checkErasureLeaf` (`:205`)、`satisfiesTrait` (`:573`)、`implBoundsOk` (`:894`)、`checkErrorDeclsAndTypeTree` (`:1047`) |
| [`literals.ts`](../../compiler/src/verify/decl_check/literals.ts) | 270 | 字面量家族、上下界与精度检验（`E0312`/`E0313`） | `literalCompat` (`:65`)、`litRangeCheck` (`:92`)、`literalCompatCo` (`:151`) |
| [`compat.ts`](../../compiler/src/verify/decl_check/compat.ts) | 594 | 类型兼容与相等（`E0345`）、隐式脱壳 `E0216`、显式解引用唯一判定 `derefOf` | `compat` (`:58`)、`compatCo` (`:68`)、`typeSame` (`:334`)、`reportHeapUnbox` (`:530`)、`derefOf` (`:567`) |
| [`operators.ts`](../../compiler/src/verify/decl_check/operators.ts) | 587 | 泛型签名合一与实例化、用户算符解析唯一入口 `opCallOf` | `instantiateSig` (`:107`)、`memberCallSig` (`:267`)、`opCallOf` (`:378`)、`validateOperatorMethod` (`:536`) |
| [`call_sig.ts`](../../compiler/src/verify/decl_check/call_sig.ts) | 1,714 | 调用与成员签名推导 `sigOf`、左值与位置调用类型、`iterCallInfo` | `sigOf` (`:223`)、`lvalueType` (`:1072`)、`iterCallInfo` (`:1194`)、`memberTyOf` (`:1658`) |
| [`synth.ts`](../../compiler/src/verify/decl_check/synth.ts) | 1,159 | 自底向上定型 `synth`、壳臂作用域唯一入口 `shellArmEnv`、无副作用探测 `probeType` | `shellArmEnv` (`:143`)、`synth` (`:317`)、`probeType` (`:386`)、`synthRaw` (`:595`)、`checkReturnExits` (`:1148`) |
| [`solver.ts`](../../compiler/src/verify/decl_check/solver.ts) | 3,341 | **Slice C 局部双向约束求解引擎**：显式栈收集、合一与自然型兜底、会话提交（注：[`D393`](../ledger/compiler.md#d393) 左深链线性化见 `Ref-4a`） | `createSolveSession` (`:255`)、`unifyJoin` (`:990`)、`runPhase2a` (`:1661`)、`solveSession` (`:1832`)、`commitSession` (`:2019`)、`solveInferExpr` (`:2801`) |
| [`unprovable.ts`](../../compiler/src/verify/decl_check/unprovable.ts) | 333 | 失败关闭收口 `E0348`、泛型函数作值记账 | `probeRef` (`:59`)、`reportUnprovable` (`:169`)、`noteGenericFnValue` (`:225`) |
| [`probe_guard.ts`](../../compiler/src/verify/decl_check/probe_guard.ts) | 69 | 探测阶段纯性自检（监控 `dc.ledger` 九项） | `probeGuard` (`:31`)、`probeSelfCheck` (`:65`) |
| [`member_access.ts`](../../compiler/src/verify/decl_check/member_access.ts) | 492 | 成员与字段存在性（`E0339`） | `checkMethodOrAssocCall` (`:36`)、`checkFieldAccess` (`:321`) |
| [`patterns.ts`](../../compiler/src/verify/decl_check/patterns.ts) | 774 | 模式（`E0319`）、穷尽性（`E0337`）、构造核查（`E0311`/`E0314`/`E0315`） | `checkPattern` (`:47`)、`checkPatternShape` (`:139`)、`checkExhaustive` (`:539`)、`checkConstruct` (`:612`)、`isNominal` (`:746`) |
| [`post_inst.ts`](../../compiler/src/verify/decl_check/post_inst.ts) | 1,011 | **泛型实例化后复查**：外层禁可空、`TreeOnly` 主机位、`ThreadLocal` `DomainBound`、多态递归截断 `POST_INST_MAX_DEPTH = 16` | `checkExpandedHostTree` (`:217`)、`checkPostInstantiation` (`:804`)、`settlePostInstantiations` (`:934`) |
| [`check.ts`](../../compiler/src/verify/decl_check/check.ts) | 3,120 | 自顶向下核对 `check`、逐节点规则 `checkRulesAt`、叶子兼容、语句 `stmtCheck` | `leafCompat` (`:376`)、`checkRulesAt` (`:1442`)、`check` (`:2459`)、`checkNode` (`:2549`)、`stmtCheck` (`:2557`) |
| [`decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) | 1,019 | 模块配对 `E0501`、`impl` 孤儿/重叠/契约、Trait 实现核对 `checkTraitImpl`、模块结算 | `checkTraitImpl` (`:252`)、`checkModulePairing` (`:461`)、`registerNominalTypeIds` (`:474`)、`checkTopDecls` (`:490`)、`settleModuleChecks` (`:953`) |

> **`shellArmEnv` 壳臂作用域共用规则**：`if` / `match` / `catch` / `??` 控制流壳各臂的 env（条件窄化、模式绑定、`catch` 绑定、块内绑定）一律从 `synth.ts:shellArmEnv` 取，不得在定型、核对或发散判断处各建一套。

### 2.4 存储域验证子模块、借用 CFG、所有权、边界与 Effect 检查

| 子模块 / 文件 | 行数 | 核心职责与地标 |
| :--- | ---: | :--- |
| [`verify/arena/`](../../compiler/src/verify/arena/)（4 模块） | 1,144 | `arena_typing.ts`（642L：`arenaBuiltinMethodSig` `:87`、`checkArenaStorableArg` `:133`、`arenaPlaceCallType` `:250`）、`arena_provenance.ts`（331L：`collectMovedOutLocalArenas` `:71`、`r4LocalSourcesOfExpr` `:242`）、`arena_ownership.ts`（167L：`stampArenaGuardOrigin` `:43`） |
| [`verify/gc/`](../../compiler/src/verify/gc/)（5 模块） | 2,254 | `gc_cycle_graph.ts`（1,383L：$G_S$ 强引用图 Tarjan SCC 报 `W0308`，`checkGcStrongCycles` `:430`）、`gc_typing.ts`（466L：`gcBuiltinMethodSig` `:107`、`checkGcWeakInner` `:194`）、`gc_ownership.ts`（178L：GC 哨兵与跨边判断）、`gc_policy.ts`（174L：`resolveEffectiveGcPolicy` `:43`、`checkGcForbidPolicy` `:131`） |
| [`verify/borrow_cfg/`](../../compiler/src/verify/borrow_cfg/)（3 模块） | 3,474 | `ir.ts`（`BcModule` 含只读 `typeEnv?: BcTypeEnv`、`BcFn`/`BcStmt`/`BcExpr`）、`types.ts`（借用阶段类型/签名查表）、`build.ts`（`patternBinds`、`narrowPlace`、`buildBcExprNode`、`desugarStmt`、`buildBorrowCfg`；显式 `BorrowCfgBuildCtx`，**0 模块级全局变量**） |
| [`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) + [`verify/ownership/`](../../compiler/src/verify/ownership/)（7 层严格无环 DAG，0 值循环 / 0 类型循环） | ~6,090 | **薄编排入口 `ownership_checker.ts`（41L：`checkOwnership`、`OwnershipReport` + 5 个公开 `type`）+ 7 层无环子模块（`K = 0`；`ctx.fn` 类型级锁定仅 `flow.ts` 单写，`evalExpr` 仅作显式形参注入）**：<br>• L1 `context.ts`：`OwnershipCtx` 四分组（`in`/`fn`/`ledger`/`state`）、`SemaCode`/`FIX`、`Binding` 帧栈、`classify`、`tyOf`、Drop 账本；<br>• L2 `origin.ts`：`Origin`/`Loan` 溯源、`erasedOrigin`、`callApply`/`calleeKey`（与 `originOfCore`/`loanOf` 构成 8 方法互递归 SCC，故按无环要求归入本层而非 `call.ts`）、`checkRetView`、`absorbDest`、Arena/Guard 溯源（**预留 `FFI-2` `FfiLoan`/`ffiLoanRet` Seam**）；<br>• L3 `freeze.ts`：视图冻结锁 `frozenPlace`/`E0202`、独占切片锁、语句析构锁、预约冲突 `reserveConflict` 与唯一 `callReserve` 封装 `withCallReserve`；<br>• L4 `move.ts`：`ownPlace`、`copyPlace`、`placeWriteError`、`consumeInit`、`checkReturn*`（**预留 `P39-2` `yield own` Seam**）；<br>• L5 `call.ts`：`checkArg`、`evalSiblings`、`checkReceiver`、`checkCall`、`checkCallModes`、`applyCallAbsorb`；<br>• L6 `bind.ts`：`borrowTy`、`checkBind`、`checkAssign`；<br>• L7 `flow.ts`：`runOwnership`、`checkFn`、`checkBranch`、`checkLoop`、`loopRollbackPoint`、`checkStmt`、`checkExpr`（私有持有 `FlowState`：`flow`/`stmtHookMarks`） |
| [`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts) | 2,118 | 全函数图 Effect 推导、析构钩子效果 `DropEff` 计入与边界授予 `E0204`：`dropEdgeGrant` (`:1490`)、`inferEffects` (`:1787`)、`inferSingle` (`:2092`) |
| [`verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts) | 964 | `uncheck` 围栏内朴素区间边界证明 `E0711`：`resetBoundsProverState` (`:97`)、`checkBounds` (`:874`) |

### 2.5 后端中立共用降级层（[`backend/lower/`](../../compiler/src/backend/lower/)，8 模块，10,432 行 · 0 值循环严格 DAG · 全函数 ≤ 500 行）

> **硬边界（`E43` 常驻守卫）**：本目录**严禁 import `verify/` 与 `backend/js/`**，仅可读取 `core/`、`frontend/span.ts` 与白名单内的中立 `sema/` 纯数据模块；产物同时服务于 `jrt`（GC 根/守卫/追踪描述符审计）与 C99 原生后端。

| 模块 | 行数 | 负责内容 | 核心入口符号 |
| :--- | ---: | :--- | :--- |
| [`index.ts`](../../compiler/src/backend/lower/index.ts) | 599 | 共用降级总入口与 GC 降级输入组装 | `buildLowerGcInput` (`:296`)、`lowerModuleGc` (`:475`) |
| [`abi.ts`](../../compiler/src/backend/lower/abi.ts) | 349 | 32/64 位形参/返回值调用约定（按 `R08 §2.6` 与 `P-01 §4`）与确定性符号改名 | `lowerParamAbi` (`:96`)、`lowerReturnAbi` (`:183`)、`mangleSymbol` (`:304`)、`createMangleTable` (`:326`) |
| [`layout.ts`](../../compiler/src/backend/lower/layout.ts) | 1,395 | 32/64 位物理结构体/枚举/胖指针布局注册表（按类型家族拆解，最大单函数 ≤ 201 行；**预留 `FFI-3` `@repr(C)` `union`/位域与 `P39-1` `InlineBuf` 扩展位**） | `cConstPtr` (`:43`)、`sanitizeCIdent` (`:203`)、`lowerRefCtorLayout` (`:386`)、`lowerBuiltinNominalLayout` (`:783`)、`lowerStructLayout` (`:990`)、`lowerEnumLayout` (`:1032`)、`LayoutRegistry` (`:1135`) |
| [`cleanup.ts`](../../compiler/src/backend/lower/cleanup.ts) | 1,197 | 词法作用域 LIFO 析构计划、早退清理、显式 `drop` 与分支失活位掩码 | `lowerModuleCleanup` (`:1162`) |
| [`mono.ts`](../../compiler/src/backend/lower/mono.ts) | 2,412 | 静态单态化收集器（深度上限 64）、自动合成 `Eq`/`Ord`/`Hash`、错误注册表与裁剪宏推导（`MonoCtx` 驱动 4 阶段，最大单函数 ≤ 291 行） | `inferFnValueTypeArgs` (`:386`)、`buildMonoDeclIndex` (`:517`)、`seedMonoRoots` (`:1369`)、`resolveCallAndOp` (`:1457`)、`scanExpr` (`:1815`)、`expandWorklist` (`:2186`)、`materializeMonoItems` (`:2243`)、`collectMonoProgram` (`:2273`)、`buildErrorRegistry` (`:2284`)、`analyzeBuildCfg` (`:2348`) |
| [`gc_typeinfo.ts`](../../compiler/src/backend/lower/gc_typeinfo.ts) | 712 | 五类复合根宿主的 `trace_fn`/`detach_fn` 描述符注册表 | `makeWhiteboxDesc` (`:146`)、`canonicalGcTypeKey` (`:195`)、`createGcTypeInfoRegistry` (`:263`) |
| [`gc_roots.ts`](../../compiler/src/backend/lower/gc_roots.ts) | 1,657 | 安全点活跃集、影子帧槽位布局与死槽提前置空（`RootsModuleCtx`+`UnitRootCtx` 分阶段，最大单函数 ≤ 284 行；**预留 `P39-1` 第 6 类 `InlineBuf` 复合根插槽 `dispatchCompositeRootHost`**） | `dispatchCompositeRootHost` (`:392`)、`allocRootForType` (`:405`)、`initUnitShadowFrame` (`:430`)、`exprMayHitSafepoint` (`:478`)、`walkExprRoots` (`:902`)、`walkStmtRoots` (`:1188`)、`lowerUnitRoots` (`:1474`)、`lowerModuleRoots` (`:1552`) |
| [`gc_guards.ts`](../../compiler/src/backend/lower/gc_guards.ts) | 2,111 | 共享路径 `KA`（借用保活）/`KB`（访问独占与两阶段升级）隐式守卫分析（3 阶段 Pass 化，最大单函数 ≤ 261 行；**预留 `M0.3.3` `E-2`/`E-3` 静态消检 Pass 边界 `runGuardElisionPass`**） | `peelLastGcEdge` (`:411`)、`walkCallExprGuards` (`:1366`)、`walkExprGuards` (`:1503`)、`walkStmtGuards` (`:1766`)、`collectModuleGuardSites` (`:2000`)、`runGuardElisionPass` (`:2061`)、`synthesizeGuardAuditReport` (`:2066`)、`analyzeGcGuards` (`:2091`) |

### 2.6 参考 JS 后端（[`backend/js/`](../../compiler/src/backend/js/) 11,303 行）与 TS 审计运行时（[`compiler/runtime/`](../../compiler/runtime/) 19,172 行）

> **独立预言机护栏（`E43`）**：`compiler/runtime/` 与 `backend/js/` 禁止 import `verify/` 结论（仅 `gen.ts` 暂留 2 条 `E43` 显式白名单，排在 `Ref-5b` 清理）；`jrt` 的真值校验独立计算，绝不消费 `backend/lower/mono.ts` 或 C99 代码生成。

| 文件 | 行数 | 核心职责与地标 |
| :--- | ---: | :--- |
| [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) | 7,217 | **⚠️ 热点巨石（`K=13, R=51`，排在 `Ref-5b` 拆薄）**：`dictTmpl` (`:158`)、`JsGen` (`:467`)、`generate` (`:575`)、`initBuiltins` (`:767`)、`pushScope` (`:930`)、`emitType` (`:1763`)、`emitEnum` (`:1805`)、`pat` (`:1889`)、`emitImpl` (`:1977`)、`emitFn` (`:2043`)、`closure` (`:2424`)、`block` (`:2822`)、`stmt` (`:2852`)、`assign` (`:3219`)、`whileStmt` (`:3333`)、`forStmt` (`:3477`)、`guardStmt` (`:3873`)、`matchExpr` (`:4377`)、`gp` (`:4443`)、`dynOfExpr` (`:5158`)、`binary` (`:5284`)、`call` (`:5878`)、`arg` (`:6369`)、`construct` (`:6503`)、`generateJs` (`:7214`) |
| [`backend/js/run.ts`](../../compiler/src/backend/js/run.ts) | 1,120 | 参考执行驱动、蓝图测试收集与参数合成：`load` (`:252`)、`runOne` (`:289`)、`drive` (`:1008`)、`driveRet` (`:1019`) |
| [`backend/js/arena_elide.ts`](../../compiler/src/backend/js/arena_elide.ts) | 2,318 | Arena 两类检查消除过程内分析器（零 JS 文本依赖；暂留 `backend/js/` 以守住 `E50` 独立预言机，不随 `Ref-4b` 平移，留待 `M0.3.3` 专项设计卡裁定）：`createArenaElidePolicy` (`:2315`) |
| [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) | 11,293 | **⚠️ 全仓最大单文件（`K=12, R=61`，排在 `Ref-5a` 拆模块）**：运行期盒/视图/切片独占标签、句柄表、`rcheck`、标量/集合内建与违例故障体系 |
| [`compiler/runtime/gc_rt.ts`](../../compiler/runtime/gc_rt.ts) / [`gc_audit.ts`](../../compiler/runtime/gc_audit.ts) | 3,365 + 905 | 单线程双模式 GC（`cyclic`/`rc_only`）、弱表、7 步域退出与独立四项真值根审计（`jrtExtractTrueGcSlots` `:120`） |
| [`compiler/runtime/arena_rt.ts`](../../compiler/runtime/arena_rt.ts) / [`golden_stream.ts`](../../compiler/runtime/golden_stream.ts) / [`profiler.ts`](../../compiler/runtime/profiler.ts) | 1,392 + 511 + 1,706 | 全局分段 Arena 运行期、`schema_version: 1` 13 类零裸地址黄金事件流协议、`JrtProfiler` 旁路步数/分配分析器（`:611`） |

### 2.7 第一版 C99 原生后端（[`backend/c99/`](../../compiler/src/backend/c99/) 16 模块，18,244 行 · 严格无环 DAG，0 值循环 / 0 类型循环）与同步运行时（[`runtime/c99/`](../../runtime/c99/) 7,618 行核心 C + 测试）

| 文件 | 行数 | 核心职责与地标 |
| :--- | ---: | :--- |
| [`c99/index.ts`](../../compiler/src/backend/c99/index.ts) / [`types.ts`](../../compiler/src/backend/c99/types.ts) | 174 + 159 | L12 总入口 `generateC99Program` (`:79`，一次性注入 `createC99EmitOps()`)、`dumpLowerSummary` (`:65`)、`runC99BlueprintTests` (`:133`) 与 L0 选项/错误类型 |
| [`c99/context.ts`](../../compiler/src/backend/c99/context.ts) | 1,665 | L1 `C99CodegenCtx`、只读 6 回调接口 `C99EmitOps` (`:502`，未绑定抛 `EMIT_OPS_UNBOUND`)、静态字符串池与 `P-40` `strHash32NonZeroBytes` (`:125`)、布局/局部槽管理 |
| [`c99/driver.ts`](../../compiler/src/backend/c99/driver.ts) | 503 | L1 Clang/GCC 工具链探测（64 位与真 32 位 `--target-bits=32`）、`libjenny_rt` 静态库缓存（`ensureRuntimeStaticLib` `:189`）、`buildC99Binary` (`:275`)、`runC99Binary` (`:402`) |
| [`c99/emit_decl.ts`](../../compiler/src/backend/c99/emit_decl.ts) | 2,113 | L2 运行期前导头 `renderRuntimePrelude`、`emitAllTypeDefs`、静态串池、可空原语与 `ensureDropFn` |
| [`c99/emit_gc.ts`](../../compiler/src/backend/c99/emit_gc.ts) | 1,299 | L3 `g_jn_gc_type_table`、`trace_fn`/`detach_fn` 生成、影子帧/复合根与 `KA`/`KB` 守卫发射 |
| [`c99/emit_builtin.ts`](../../compiler/src/backend/c99/emit_builtin.ts) | 1,747 | L3 标量位/硬件算术（`P-42`）、`Vec`/`SlotBuf`/`String` 辅助模板（`ensureVecHelperPrefix`、`ensureSlotBufHelperPrefix`） |
| [`c99/emit_modules.ts`](../../compiler/src/backend/c99/emit_modules.ts) | 255 | L3 多模块 `.jni → .h` 头文件防火墙组装 `assembleMultiModuleOutputs` (`:47`) |
| [`c99/emit_pat.ts`](../../compiler/src/backend/c99/emit_pat.ts) | 980 | L4 模式绑定与解构 `bindPatternLocal`、`emitIrrefutablePatternBind` |
| [`c99/emit_common.ts`](../../compiler/src/backend/c99/emit_common.ts) | 757 | L5 底层共享帧槽清理与守卫生命周期（`emitScopeExitDrops` `:52`、`emitTempDropsSince` `:97`、`promoteEscapingArenaViewGuards` `:145`）及低层值/类型/不变式辅助（彻底切断 `emit_domains -> emit_stmt`） |
| [`c99/emit_domains.ts`](../../compiler/src/backend/c99/emit_domains.ts) | 967 | L6 `new stack` (`:167`)、`handle` (`:281`)、`BumpArena` (`:345`) 与 `@safe` 直访发射（仅向下依赖 `emit_common`） |
| [`c99/emit_coerce.ts`](../../compiler/src/backend/c99/emit_coerce.ts) | 566 | L7 隐式转换链与转型：`emitResultConvertExpr` (`:53`)、`coerceValToExpected` (`:116`)、`applyCoercions` (`:219`，全部 8 类 `Coercion`)、`CastExpr`、`OwnExpr`/heap 解壳 |
| [`c99/emit_call.ts`](../../compiler/src/backend/c99/emit_call.ts) | 1,500 | L8 调用/闭包/算符分派与实参落点编排：`emitUserOperatorCall` (`:218`)、`emitClosureExpr` (`:290`)、`emitCallExpr` (`:619`)（**预留 `FFI-4` `import c`/`extern("C")` 与 `P-06 v2` `fmt.write` 扩展 Seam**） |
| [`c99/emit_agg.ts`](../../compiler/src/backend/c99/emit_agg.ts) | 1,113 | L9 聚合构造与成员访问：`emitFieldExpr` (`:128`)、`emitOptChainExpr`、`emitIndexExpr` (`:547`)、`emitConstructExpr` (`:766`)、数组/元组/错误记录（**预留 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域扩展 Seam**） |
| [`c99/emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts) | 1,483 | L10 轻量表达式主分派与标量/短路/控制流：`emitExprWithArenaParent` (`:147`)、`emitExpr` (`:197`)、`emitExprRaw`（全部 29 类 `Expr`）、`emitCheckedBinaryOp` (`:804`)、`if`/`match`/`catch`/`?`/`new` |
| [`c99/emit_stmt.ts`](../../compiler/src/backend/c99/emit_stmt.ts) | 2,963 | L11 块与语句发射 `emitBlock` (`:171`)、`emitStmt` (`:240`)、单态函数体 `emitAllMonoFnDefs` (`:1731`)、入口 `emitEntryPoint` (`:2080`) 与回调装配 `createC99EmitOps` (`:2954`) |
| [`runtime/c99/`](../../runtime/c99/jn_rt.h)（14 核心 `.c/.h` + `tests/`） | 7,618 + 2,729 | `libjenny_rt v1` 纯 C11 单线程同步运行时：`rt_config.h`（7 项物理裁剪宏）、`rt_core.{h,c}`（1,402L：对齐分配器、活块审计、`ptr - 8` 字符串 RC 与 `P-40`、`ErrorCode64`/清理链）、`rt_stack.{h,c}`（325L：旁路帧栈，64 位虚存/32 位分块）、`rt_arena.{h,c}`（779L）、`rt_handle.{h,c}`（945L）、`rt_gc.{h,c}`（2,449L：双模式 `cyclic`/`rc_only`）、`rt_golden.{h,c}`（534L：13 类 NDJSON 黄金流） |

### 2.8 核心常驻架构守卫与复位机制（`regress.ts` `E1`–`E50` 关键档）

| 门禁 | 工具 | 守什么 |
| :--- | :--- | :--- |
| **`E34` 能力缺口** | [`tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts) | 被接受单元里 `capability` 类 `skip()` 恒为 **0**；无不可用导入单元的 `external` 放行恒为 **0**（`skip()` 位于 [`verify/skip_audit.ts`](../../compiler/src/verify/skip_audit.ts)） |
| **`E36` 定型冲突** | [`tools/ty_audit.ts`](../../compiler/tools/ty_audit.ts) | 同一 Core 节点被多次定型且写入不同 `ty` 的次数恒为 **0** |
| **`E37` 全局状态复位** | [`src/state_reset.ts`](../../compiler/src/state_reset.ts) + [`tools/state_guard.ts`](../../compiler/tools/state_guard.ts) | 自动扫描 `compiler/src` 全部模块级可变状态，强制逐项登记复位函数或 `WeakMap` 豁免；新增模块级可变状态须同步登记 |
| **`E38` 检查耗时守卫** | [`tools/check_perf_guard.ts`](../../compiler/tools/check_perf_guard.ts) | 防止前端推导/检查出现指数或高次退化（`Ref-4a` 计划补加左深链锁） |
| **`E40` 约束展开入口** | [`tools/bound_entry_guard.ts`](../../compiler/tools/bound_entry_guard.ts) | 拦截绕过 `sema/bound_alias.ts` 直接读取原始 `TypeParam.bounds` 的未登记代码 |
| **`E41` Arena 消检差分** | [`tools/arena_elide_diff.ts`](../../compiler/tools/arena_elide_diff.ts) | 校验 Arena 消检开启/关闭前后行为等价与故障注入变异必杀 |
| **`E42` 形式化预言机** | [`tools/formal_diff.ts`](../../compiler/tools/formal_diff.ts) | Lean 派生向量与编译器谓词/矩阵 1:1 对账（波次出口硬门槛 `formal_lags == 0`） |
| **`E43` 导入方向守卫** | [`tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts) | TS AST 强制隔离 `backend/lower/**`、`backend/c99/**`、`compiler/runtime/**`、`core/**` 与已登记的中立 `sema/` 纯数据模块（`NEUTRAL_SEMA_GUARDED_FILES`）禁止 import `verify/` 或 `backend/js/` |
| **`E48` / `E49` / `E50`** | [`tests/c99_rt/run_tests.ts`](../../compiler/tests/c99_rt/run_tests.ts)、[`tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts)、[`tools/c99_diff.ts`](../../compiler/tools/c99_diff.ts) | `libjenny_rt v1` 纯 C 单测（32/64 位）、C99 ABI `_Static_assert` + 核心/域/多模块单测、多核并发 `jrt ↔ C99` 双后端黄金事件流差分与 5 档物理裁剪符号门禁 |

---

## 3. 诊断码前缀 $\rightarrow$ 源码定位速查表

看到诊断码时无需全仓搜索，直接按下表跳转（完整权威表见 [`R15`](../design/specs/reference/15_diagnostics_registry.md)）：

| 诊断码段 | 所属领域 | 唯一发射位置 |
| :--- | :--- | :--- |
| `E0101`–`E0103`, `E0105`, `E0110`, `E0112`, `E0116`–`E0118` | 禁用语法、语法错误、未知属性、变参/蓝图私有项 | [`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)、[`frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts)、[`verify/decl_check/decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) |
| `E0104`, `E0107`, `E0108`, `E0114`–`E0115` | 蓝图缺 `ensures`、禁用名、`.jni`/`.jn` 签名与成员配对 | [`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts)、[`verify/decl_check/decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) |
| `E0109` | 延迟特性门禁（`shared`/`raw`/`async` 等） | [`frontend/feature_gate.ts`](../../compiler/src/frontend/feature_gate.ts)、[`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) |
| `E0111`, `E0316`–`E0318`, `E0347`, `E0350` | 变量遮蔽、路径段混用、同层重名、未声明名（含 `__jn_mem_*` 越界）、模块名歧义 | [`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts)（经 [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts)） |
| `E0106`, `E0201`–`E0228`, `W0201`–`W0203` | 可变性、所有权移动、冻结锁、视图逃逸、`gc` 移动/视图禁令、`drop` 钩子 | [`verify/ownership/`](../../compiler/src/verify/ownership/)（`origin`/`freeze`/`move`/`call`/`bind`/`flow`）、[`verify/gc/`](../../compiler/src/verify/gc/)、[`verify/decl_check/`](../../compiler/src/verify/decl_check/)（`E0203`/`E0205`/`E0208`/`E0213`/`E0215`/`E0228`） |
| `E0301`–`E0303`, `W0302`–`W0308` | 引用构造器良构、非规范 `shared` 写法 `W0302`、可空括号/常量栈分配/未使用值警告、`@safe`/Arena 告警、GC 强环告警 `W0308` | [`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts)、[`verify/safe_attr.ts`](../../compiler/src/verify/safe_attr.ts)、[`verify/arena/`](../../compiler/src/verify/arena/)、[`verify/gc/gc_cycle_graph.ts`](../../compiler/src/verify/gc/gc_cycle_graph.ts) |
| `E0304`–`E0315`, `E0319`–`E0349`, `E0351`–`E0353` | 类型嵌套、声明可见性 `E0311`、字面量 `E0312`/`E0313`、Arena 规则 `E0321`–`E0329`、`TreeOnly` `E0335`、兼容 `E0345`、可证性 `E0348`、`gc(weak)?` `E0353` | [`verify/decl_check/`](../../compiler/src/verify/decl_check/)、[`verify/arena/`](../../compiler/src/verify/arena/)、[`verify/gc/`](../../compiler/src/verify/gc/) |
| `E0501`–`E0520` | 模块配对、循环依赖、孤儿 `impl`、`[ffi]` 登记、Trait 契约、泛型约束 `E0515`、不相交特化 `E0516`–`E0518`、字段可见性 `E0519`、`gc_policy = forbid` `E0520` | [`module/package.ts`](../../compiler/src/module/package.ts)、[`verify/decl_check/`](../../compiler/src/verify/decl_check/)、[`verify/gc/gc_policy.ts`](../../compiler/src/verify/gc/gc_policy.ts) |
| `E0701`–`E0713`, `W0708`, `W0710` | 错误声明、未声明错误传播、`mask`/Effect 推导、`uncheck` 下标证明 `E0711`、`ThreadLocal` `E0713` | [`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)、[`verify/decl_check/post_inst.ts`](../../compiler/src/verify/decl_check/post_inst.ts) |

---

## 4. Agent 高效检索四步法

1. **先查生成物与接口，不盲扫实现**：查内建签名读 [`library/builtin/*.jni`](../../library/builtin/) 或 [`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts)；查 AST 字段读 [`core/ast.ts`](../../compiler/src/core/ast.ts) 类型定义段；查 C99 运行时契约先读 [`runtime/c99/rt_*.h`](../../runtime/c99/jn_rt.h)。
2. **用精准符号检索代替宽泛通读**：定位 TS 符号优先跑 `node compiler/tools/sym.ts <符号>`（`--sig`、`--callers`、`--in decl_check|c99|lower`）；搜诊断码常量（如 `E0345`）或 AST `kind` 字符串定位后只读上下 100 行。
3. **改规则前必查“同类路径全集”（[实施 SOP](./implementation_sop.md) §3）**：语言里的“调用”有 **6 条路径**——① 自由函数 `f(x)`、② 实例方法 `x.m()`、③ 类型关联函数 `T.f()`、④ 枚举/错误变体构造 `E.V(x)`、⑤ `@operator` 运算符重载（二元/一元/下标）、⑥ 管道 `x |> f()`；涉及后端或跨字长规则时还须同时核查 **3 端（`verify/`、`backend/js/` + `jrt`、`backend/lower/` + `backend/c99/`）** 与 **32/64 位**。
4. **全局统计靠导出副本跑脚本，不靠肉眼通读**：需要统计全仓模式、循环依赖或验证纯重构零 diff 时，在 `git archive HEAD` 临时副本上跑短脚本实测，测完即删。

---

## 5. 历史高频踩坑与防复发铁律（必看）

### 坑 1：在零拷贝 AST 上写 `Object.keys / entries / values` 反射遍历
- **铁律**：任何通用 AST 反射遍历或序列化函数，**必须统一跳过 [`core/ast.ts`](../../compiler/src/core/ast.ts#L95) 导出的 `NON_CHILD_KEYS`**，绝不自抄键集合；新增 AST 标注字段时同步加入这一个集合，避免把 `ty`/`coerce`/`inst` 当成语法子树遍历。

### 坑 2：在消费者处打局部特判补丁，而非在唯一生产者处规范化
- **铁律**：
  1. **括号透明**：`GroupExpr` 已在 `core/lower.ts` 统一剥除，下游禁写剥括号逻辑（仅明确语法位置读 `e.grouped`）；
  2. **类型规范化**：别名展开（含 `TypeFn.ret.error`）、`isize`/`usize` 展开、`[N]T` 常量长度归一、`Self` 代换、具体关联投影归约必须在唯一入口（`normalizeTy` / `sema/type_subst.ts`）完成，禁止在 `compat`/`typeSame` 或后端消费点散落打补丁；
  3. **身份与路径**：类型/声明身份只经 `keyOf` / `unameOfKey` 取，模块路径只经 `ModulePaths` 解析，禁止按末段裸名建平行表。

### 坑 3：探测求值（Probe）污染全局状态或发射重复诊断
- **铁律**：探测模式（`probeType` / `probing = true`）必须**严格无副作用**（不写 `e.ty`/`e.coerce`/`e.inst`、不发诊断、不记调用图）；每个 AST 节点全生命周期只提交一次定型（`commitTy`，由 **`E36`** 守卫）。

### 坑 4：`.jni` 蓝图与 `.jn` 实现双侧 AST 遍历不对称
- **铁律**：配对 `.jni` 的 `TraitDecl`/`StructDecl` 作为只读外部声明传入，不经过 `.jn` 函数体定型遍历；比对 `.jni` 与 `.jn` 的签名或契约（`requires`/`ensures`/`invariant`）时，比较逻辑必须对定型元数据免疫，不可假设 `.jni` 侧表达式已挂 `e.ty`。

### 坑 5：控制流壳（`if` / `match` / `catch` / `??`）与叶子节点的转换挂点错位
- **铁律**：控制流壳本身不挂运行期隐式转换（`ToDyn`/`ArrayToSlice`）；期望类型 `want` 必须下推到分支尾叶子节点，各臂 env 统一从 `synth.ts:shellArmEnv` 获取，避免把分支值拷进临时槽再擦除引发 `UAF` / `DOUBLE_DROP`。

### 坑 6：把“发散（Diverges）”等同于“表达式值类型为 `never`”
- **铁律**：`MatchExpr` 仅当 `matchExhaustive` 且全分支为 `never` 时定型为 `never`；`CatchExpr` 值类型恒为成功路径解包类型 `T`，控制流出口分析单独识别 handler 发散。

### 坑 7：推不出类型时静默 `return`（Fail-Open）或下游重写“影子类型推导”
- **铁律**：遵循 [`R02`](../design/specs/reference/02_type_system.md) Fail-Closed 原则——除未装载外部成员与门禁特性外，定型推不出一律报 `E0348` 并填 `OPAQUE`；确需放行必须经 `skip(规则, 类别, 位置)` 记入四类（受 **`E34`** 守卫）。下游（`ownership_checker`、`bounds_prover`、`backend/lower`、`backend/js`、`backend/c99`）只消费前端标注，严禁新建第二套推导逻辑。

### 坑 8：降级层、C99 后端与参考运行时反向依赖检查器（破坏 `E43` 与预言机独立性）
- **铁律**：`backend/lower/**`、`backend/c99/**`、`compiler/runtime/**` 严禁 import `verify/`；`jrt` 与 C99 的代码生成/单态化保持独立，双后端差分（`E50`）才具备真值抓错能力。凡需三端共享的纯规则（如谓词、布局、别名代换、整型常量求值），一律下沉至中立层 `sema/` 并纳入 `E43` 反向守卫。

### 坑 9：结构重构混改语义、忽略现有热区与循环依赖
- **铁律**：实施结构重构切片（详见 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md)）时，**纯结构拆分与语义/清债单严格分开**——纯拆分必须满足 `impact_scan` 四类差异全 0、不留 `export ... from` 转发壳、不增值循环、不增 `patch_census` 指标；改动前先核对当前已知结构状态（`verify/ownership/`、`backend/c99/` 与 `backend/lower/` 均已达成 0 值循环严格 DAG，`backend/lower/` 全函数 ≤ 500 行，全仓 `TEMP(Txx)` 已归零；`jrt.ts` / `gen.ts` 延后至 `Ref-5` 评估）。
