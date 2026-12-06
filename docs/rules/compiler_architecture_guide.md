# 编译器架构图纸与 Agent 检索避坑指南

> **何时读**：定位编译器 bug、实施语义/后端切片、审查跨阶段影响面、写结构设计卡（[实施 SOP](./implementation_sop.md) §4.2）时。
> **目标**：让 Agent 在 **1.9 MB（约 4.8 万行）** 编译器源码中，每次只加载 **1%～3%（200～800 行）** 上下文即可精准定位，并避免重复踩入历史高频陷阱。
> **行号**：2026-11-11 在 `develop`（`d1bc779`）上用 `node tools/sym.ts` 和 `grep` 实测。行号会漂移，定位以 `sym.ts <符号>` 为准，下表只作地标。

---

## 1. 编译器全链路流水线（Pipeline & Data Flow）

```mermaid
flowchart TD
  subgraph Frontend["1. 前端解析与门禁 (check_file.ts)"]
    A[".jn / .jni 源码"] --> B["fence_extractor.ts<br/>提取代码段"]
    B --> C["lexer.ts → rd_parser.ts<br/>生成 Surface ModuleFile"]
    C --> D["feature_gate.ts<br/>延迟特性门禁 (E0109)"]
    C --> E["syntax_checker.ts (Surface)<br/>禁用类型 E0107/E0108、缺 ensures E0104"]
  end

  subgraph CoreIR["2. Core 去糖与名字解析 (sema/check.ts)"]
    C --> F["core/lower.ts: coreOf(file)<br/>剥 GroupExpr(记 grouped)、降 PipeExpr(记 pipe)、展字段简写"]
    F --> G["resolve/resolver.ts: resolveModule<br/>词法作用域、点分路径分类、未声明名 E0347、遮蔽 E0316、同层重名 E0317<br/>类型名写身份键 TypeName.declKey"]
    P["resolve/module_paths.ts: ModulePaths<br/>模块路径单一解析入口（unloaded / module / member / missing）"] --> G
  end

  subgraph SemaVerify["3. 类型、所有权与证明 (sema/check.ts)"]
    G --> H["verify/type_wellformed.ts<br/>引用构造器良构 E0301-E0303 / W0301-W0302"]
    G --> I["verify/decl_check.ts: checkDeclRules（薄编排）→ verify/decl_check/*.ts<br/>buildIndex（按 DeclKey 唯一名建表）、synth / check 双向定型、Trait/Impl 匹配、CTFE、契约核对（模块表见 §2.4）"]
    I --> J["verify/borrow_cfg/build.ts → ownership_checker.ts<br/>借用/移动状态机、视图 Origin 逃逸 E02xx"]
    I --> K["verify/bounds_prover.ts & effect_inferencer.ts<br/>下标越界证明 E0711、包级依赖/孤儿规则/效果推导"]
  end

  subgraph Backend["4. 参考后端执行 (backend/js/)"]
    I --> L["backend/js/gen.ts: generateJs<br/>从 Core AST + 定型注解生成 JS"]
    L --> M["backend/js/run.ts (jrt)<br/>运行期盒/视图代际校验与契约断言"]
  end
```

### 关键调度入口
- **CLI 总入口：** [`compiler/src/jenny.ts`](../../compiler/src/jenny.ts)（无条件薄入口）→ [`compiler/src/jenny_cli.ts`](../../compiler/src/jenny_cli.ts)（零副作用主体实现，`runJennySync` / `runJennyCli`；单元测试进程内隔离调用辅助见 [`compiler/tests/cli_inproc.ts`](../../compiler/tests/cli_inproc.ts)）
- **单文件前端 + 配对 `.jni`/`.jn` 调度：** [`compiler/src/check_file.ts`](../../compiler/src/check_file.ts)（`loadFile` `:88`、`frontendRun` `:123`）
- **模块语义主干（必读，149 行）：** [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)（`checkModuleReport` `:52`）
- **包与多模块依赖装载：** [`compiler/src/module/package.ts`](../../compiler/src/module/package.ts)（`loadPackage` `:530`、`checkOrphanImpls` `:857`、`checkModuleGraph` `:1011`）

---

## 2. 核心文件与大文件内部行号地标（禁止整篇读取大文件）

> **铁律：** 超过 1,000 行的文件（特别是 `decl_check/check.ts`、`ownership_checker.ts`、`gen.ts`、`rd_parser.ts`、`borrow_cfg/build.ts`、`package.ts`、`core/ast.ts`），**严禁整篇读入上下文**。先用 `node tools/sym.ts <符号>`（`--in decl_check` 覆盖 `decl_check/` 全部模块）或下表行号地标定位，再读目标上下 100～200 行。

### 2.1 数据结构与单一真值源（优先读）

| 文件 | 行数 | 核心职责与行号地标 |
| :--- | ---: | :--- |
| [`core/ast.ts`](../../compiler/src/core/ast.ts) | 1,069 | **语义与后端唯一消费的 AST 定义**：`NON_CHILD_KEYS` (`:78`)、`TypeExpr` (`:133`)、`TypeName` (`:152`，含 `declKey` / `declSegs`)、`implEntityKey` (`:209`)、`Expr` (`:329`)、`Pattern` (`:595`)、`Stmt` (`:652`)、`TopDecl` (`:956`)、`ModuleFile` (`:973`) |
| [`core/lower.ts`](../../compiler/src/core/lower.ts) | 101 | `Surface → Core` 去糖：`coreOf(file)` (`:99`，按 WeakMap 记忆化，保证各通道拿到同一批 Core 节点引用) |
| 节点字段 `ty` / `coerce` / `inst` / `iterFn` / `ext` 等（定义在 `core/ast.ts` 的 `Expr`） | — | 检查器写、下游只读的标注。原跨通道旁注表 `sema/sema_notes.ts` 在 S5c-3 删除，`types.ts` 的推导（`inferType`）在 S5e 删除 |
| **`DeclKey` 声明身份键**（[`core/ast.ts`](../../compiler/src/core/ast.ts)、[`sema/type_names.ts`](../../compiler/src/sema/type_names.ts)） | — | S2.1b-4 `D56`（`S2.6-1` 下沉至 `sema/`）。类型 / 值声明的身份是 `<模块键>:<声明名>`：唯一拼法 `declKeyOf` (`ast.ts:170`)，模块键 `moduleKeyOf` (`:175`，无 `module` 头取 `<main>`)，取键唯一入口 `keyOf` (`:183`)，唯一写入点 `stampDeclKey` (`:188`，只由名字解析调用)。检查器内的字符串索引表经 `sema/type_names.ts` 换成“唯一名”：`declKeyOfDecl` (`:44`)、`unameOfKey` (`:39`)，同名异源的唯一名带模块（`Msg~lib·a`）。**约定：** 新建任何按类型 / 声明索引的表都用这两层入口，不按末段裸名（`lastSeg`）建表、也不做路径改写（[`lessons.md`](./lessons.md) 第 13 条）。键里还不含 `pkg_id`（台账 `D60`，S2.1c T3 承接；`declKeyOf` 的注释写明只改这一处） |
| 中立纯语义层（[`core/gc_type.ts`](../../compiler/src/core/gc_type.ts)、[`sema/type_names.ts`](../../compiler/src/sema/type_names.ts)、[`sema/bound_alias.ts`](../../compiler/src/sema/bound_alias.ts)、[`sema/predicates.ts`](../../compiler/src/sema/predicates.ts)、[`sema/type_subst.ts`](../../compiler/src/sema/type_subst.ts)） | — | `S2.6-1` 下沉，零 `verify/` 检查器依赖，供前端、检查器、降级层 `backend/lower/` 与后端共用；导入方向由 `tools/lower_import_guard.ts`（`E43`）常驻守卫 |
| [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts) | 262 | S2.1b-4 `D48`。**模块路径的单一解析入口** `ModulePaths` (`:49`)：模块限定路径、成员导入名、`import` 本身都在这里逐段解析到蓝图声明，结果只有 `unloaded`（蓝图不可用，外部成员）、`module`、`member`、`missing` 四种；resolver 用它报 `E0347` / `E0350`，把 `DeclRef` 交给 `decl_check`，**`decl_check` 不再自己解析路径**。可见性（`D57`）也在这里判（`pub` / `pkg` / 模块私有） |
| [`diagnostics/registry.gen.ts`](../../compiler/src/diagnostics/registry.gen.ts) | 生成物 | 全部诊断码真值源（由 `R15` 经 `registry_sync.ts` 生成，**禁手改**） |
| [`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts) | 生成物 | 内建类型、方法、关联常量真值源（由 `library/builtin/*.jni` 经 `builtin_sync.ts` 生成并回填 `R17`，**禁手改**） |

### 2.2 [`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)（1,622 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:266–392` | 顶层声明 `parseModuleFile`、`dispatchDecl` (`:322`)、蓝图断言尾 `parseBlueprintAssertTail` (`:331`) |
| `:393–500` | 语句解析 `parseStmt` (`:393`) 与块尾值判定 `parseBlock` (`:461`，ASI 分号与尾表达式消歧) |
| `:501–622` | Pratt 表达式解析 `parseExpr`、条件表达式 `parseCondExpr` (`:571`) |
| `:623–896` | **类型表达式 `parseTypeExpr`**：`parseBaseType` (`:643`)、点分 `parseTypeName` (`:706`)、`parseTypeFn` (`:797`)、`RefCtor` 的 `parseRefType` (`:825`)、`parseTypeDyn` (`:890`) |
| `:897–1215` | 泛型形参 `parseTypeParams`、返回错误域 `parseErrorSpecAfterBang` (`:960`) / `parseReturnSpec` (`:979`)、参数三态 `parseParam` (`:1032`)、函数 `parseFnDecl` (`:1066`)、属性 `parseAttributeList` (`:1136`) |
| `:1216–1422` | 模式 `parsePattern`、`parseFieldPattern` (`:1330`)、构造实参 `parseInitList` (`:1350`)、调用实参 `parseCallArgs` (`:1393`) |

### 2.3 [`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts)（841 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:57` | `stampTypes`：只写类型身份键、不报诊断的入口（包装载用） |
| `:108–259` | `resolveModule` 入口；模块级声明登记 `declareModuleLevel` (`:137`，同层重名 `E0317`)；导入解析（`:190–210`，导入处查不到报 `E0347`）；局部绑定 `bind` (`:234`，`E0316` / `E0317`) |
| `:260–385` | 类型名写身份键 `stampTypeName` (`:260`)、类型名检查 `checkTypeName` (`:292`，`E0347` / `E0350` / `E0318`)；`walkReturn` (`:319`) 与 `stampLoose` (`:333`) 只写身份、不报 `E0347`（台账 `D63` 的六处类型位置） |
| `:386–467` | 未声明名字 `undeclared` (`:387`，`E0347`) 与点分路径分类 `classify` (`:400`)：经 `ModulePaths` 区分模块前缀、类型关联成员、值字段与外部成员 |
| `:468–796` | 表达式 / 模式 / 语句 / 函数 / 顶层遍历：`walkExpr` (`:468`)、`bindPattern` (`:627`)、`walkStmt` (`:650`)、`walkFn` (`:715`)、`walkTop` (`:735`) |

### 2.4 [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)（131 行）与 [`verify/decl_check/`](../../compiler/src/verify/decl_check/)（18 个模块，共 11,062 行）

`decl_check.ts` 现在只是薄编排入口：`checkDeclRules` (`:108`) 先造检查上下文 `dc = createDeclCheckCtx(…)`，再按固定次序调各模块的入口函数（别名环 → CTFE 挂接 → 模块配对 → 错误声明与类型树 → 常量声明 → `typeid` 登记 → 顶层声明 → 模块末尾结算），最后返回 `dc.ledger.out`；文件里另有 `typedCore` 与包级 `impl` 重叠检查 `checkPackageImplOverlap` (`:48`, `E0317`)。规则本体分在 `decl_check/` 的 18 个模块里，**按层序只能 import 层号更小的模块**（表里从上到下就是层序；唯一例外是 `call_sig.ts` → `synth.ts`，`sigOf ↔ synth` 是语言层面的互递归，函数声明提升，加载期零求值）。

| 模块 | 行数 | 负责内容 | 入口符号 |
| :--- | ---: | :--- | :--- |
| [`decl_check/codes.ts`](../../compiler/src/verify/decl_check/codes.ts) | 201 | 60 个诊断码常量、封闭修复建议表 `FIX` / `FixCode` | `FIX` (`:130`) |
| [`decl_check/type_utils.ts`](../../compiler/src/verify/decl_check/type_utils.ts) | 427 | 类型工具、标量 / 内建常量集、`keyOf`（纯别名展开与静态代换 7 符号已于 `S2.6-1` 迁出至 [`sema/type_subst.ts`](../../compiler/src/sema/type_subst.ts)） | `substSelf`、`nullableInner`、`coreToTypeExpr`、`keyOf` |
| [`decl_check/impl_pat.ts`](../../compiler/src/verify/decl_check/impl_pat.ts) | 322 | **P-24 `impl` 实体与目标模式**（`gen.ts` 也用 `patOfType` / `serPat`） | `patOfType` (`:81`)、`matchPat` (`:173`)、`unifyPat` (`:248`)、`serPat` (`:157`)、`implIdOf` (`:294`) |
| [`decl_check/decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts) | 605 | **声明索引 `buildIndex`**（按 `DeclKey` 唯一名建表）与 `impl` 提供者选择 | `buildIndex` (`:129`)、`pickProvider` (`:520`)、`traitImplMatch` (`:564`)、`inherentProviderFor` (`:580`) |
| [`decl_check/context.ts`](../../compiler/src/verify/decl_check/context.ts) | 672 | **`DeclCheckCtx`（`in` / `ledger` / `state` / `cache` 四组，30 个叶字段）与 `createDeclCheckCtx`**；唯一效应出口 `effect`、诊断 `diag`、调用 / 构造实例化记账、名字与模块路径的基础查询 | `createDeclCheckCtx` (`:86`)、`effect` (`:284`)、`diag` (`:289`)、`noteCall` (`:366`)、`noteCtor` (`:396`)、`resolveTypeName` (`:528`) |
| [`decl_check/ctfe.ts`](../../compiler/src/verify/decl_check/ctfe.ts) | 707 | **别名环与 CTFE 常量求值**（`E0342` / `E0344`）、唯一规范化入口 `normalizeTy`、提交写入 `commitTy`、`showType` | `checkAliasCycles` (`:650`)、`evalConstVal` (`:98`)、`normalizeTy` (`:458`)、`commitTy` (`:568`)、`showType` (`:611`) |
| [`decl_check/bounds.ts`](../../compiler/src/verify/decl_check/bounds.ts) | 853 | **泛型约束与类型树良构**（`E0304` / `E0305` / `E0515`）、擦除叶子 `E0203` / `E0512`、错误声明 `E0701` | `satisfiesTrait` (`:236`)、`implBoundsOk` (`:553`)、`checkErasureLeaf` (`:161`)、`checkErrorDeclsAndTypeTree` (`:665`)、`checkErrorDecl` (`:35`) |
| [`decl_check/literals.ts`](../../compiler/src/verify/decl_check/literals.ts) | 269 | 字面量家族、范围与精度（`E0312` / `E0313`） | `literalCompat` (`:55`)、`litRangeCheck` (`:74`)、`literalCompatCo` (`:133`) |
| [`decl_check/compat.ts`](../../compiler/src/verify/decl_check/compat.ts) | 497 | 类型兼容与相等（`E0345`）、隐式脱壳拦截 `E0216`、**显式解引用的唯一判定 `derefOf`** | `compat` (`:45`)、`compatCo` (`:55`)、`typeSame` (`:270`)、`reportHeapUnbox` (`:449`)、`derefOf` (`:476`) |
| [`decl_check/operators.ts`](../../compiler/src/verify/decl_check/operators.ts) | 538 | 泛型签名合一与实例化、**用户算符解析唯一入口 `opCallOf`**、算符形态校验 | `instantiateSig` (`:97`)、`memberCallSig` (`:242`)、`opCallOf` (`:333`)、`validateOperatorMethod` (`:488`) |
| [`decl_check/call_sig.ts`](../../compiler/src/verify/decl_check/call_sig.ts) | 960 | **调用与成员签名推导 `sigOf`**、左值与位置调用类型、`iterCallInfo` | `sigOf` (`:94`)、`lvalueType` (`:759`)、`iterCallInfo` (`:848`)、`memberTyOf` (`:895`) |
| [`decl_check/synth.ts`](../../compiler/src/verify/decl_check/synth.ts) | 828 | **自底向上定型 `synth`**、`?.` 入口去糖、壳臂作用域 `shellArmEnv`、无副作用探测 `probeType`、发散与返回出口（`E0336`） | `synth` (`:206`)、`synthRaw` (`:316`)、`shellArmEnv` (`:122`)、`probeType` (`:244`)、`checkReturnExits` (`:818`) |
| [`decl_check/unprovable.ts`](../../compiler/src/verify/decl_check/unprovable.ts) | 316 | 失败关闭收口 `reportUnprovable` / `probeRef`（`E0348`）、泛型函数作值 | `reportUnprovable` (`:153`)、`probeRef` (`:56`)、`noteGenericFnValue` (`:211`) |
| [`decl_check/probe_guard.ts`](../../compiler/src/verify/decl_check/probe_guard.ts) | 69 | 探阶段纯性自检：`probeGuard` 监控 `dc.ledger` 九项与 `newStackOperand` | `probeGuard` (`:31`)、`probeSelfCheck` (`:66`) |
| [`decl_check/member_access.ts`](../../compiler/src/verify/decl_check/member_access.ts) | 280 | 成员与字段存在性（`E0339`） | `checkMethodOrAssocCall` (`:18`)、`checkFieldAccess` (`:184`) |
| [`decl_check/patterns.ts`](../../compiler/src/verify/decl_check/patterns.ts) | 474 | 模式（`E0319`）、穷尽性（`E0337`）、构造核查（`E0311` / `E0314` / `E0315`） | `checkPattern` (`:43`)、`checkPatternShape` (`:125`)、`checkExhaustive` (`:257`)、`checkConstruct` (`:320`)、`isNominal` (`:447`) |
| [`decl_check/check.ts`](../../compiler/src/verify/decl_check/check.ts) | 2,127 | **自顶向下核对 `check`**、逐节点规则 `checkRules` / `checkRulesAt`、叶子兼容、语句 `stmtCheck` | `check` (`:1629`)、`checkNode` (`:1663`)、`checkRulesAt` (`:558`)、`leafCompat` (`:203`)、`stmtCheck` (`:1704`) |
| [`decl_check/decl_rules.ts`](../../compiler/src/verify/decl_check/decl_rules.ts) | 781 | 顶层与声明级检查（模块配对 `E0501`、`impl` 孤儿 / 重叠 / `drop` / `Eq`）、**Trait 实现契约核对 `checkTraitImpl`**（`E0507` / `E0508` / `E0511`）、模块末尾结算 | `checkModulePairing` (`:351`)、`registerNominalTypeIds` (`:364`)、`checkTopDecls` (`:376`)、`settleModuleChecks` (`:657`)、`checkTraitImpl` (`:211`) |

**新增规则放哪：** 先找上表里职责对得上的模块；规则要读写检查状态时，函数第一个形参是 `dc: DeclCheckCtx`，共享状态只经 `dc.in`（只读输入）、`dc.ledger`（效应账本，只经 `effect` 写，`probeGuard` 监控）、`dc.state`（栈式状态，进入作用域前保存、退出时成对恢复，`try … finally`）、`dc.cache`（幂等缓存）。**不要**在模块顶层加可变状态（`E37` 守卫），不要往 `DeclCheckCtx` 加函数类型字段，叶字段总数上限 32。不留转发层、同名定义只能有一处（`compiler/tools/decl_split_equiv.ts` 与设计卡 [`decl_check_split_design.md`](../plan/archive/decl_check_split_design.md) 的 `FC-1` 判据）。

**`shellArmEnv` 壳臂作用域共用规则：** `if` / `match` / `catch` / `??` 这类控制流壳的每个臂（块尾或表达式臂）处在什么 env 里——条件窄化、模式绑定、`catch` 绑定名，块臂再加块内绑定——只由 `shellArmEnv`（`decl_check/synth.ts`）算。定型（`synthShell`）、核对（`checkShellRules`）、发散和出口判断都要从这里取臂的 env，不要各自重建一份窄化逻辑（台账 `D69`：`exprDiverges` / `blockDiverges` 还没走它，S2.1c T4 承接）。

### 2.5 [`verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)（1,278 行）与 [`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（2,901 行）

| 文件与行号区间 | 负责内容 |
| :--- | :--- |
| `borrow_cfg/build.ts:246–438` | 模式解构绑定 `patternBinds` (`:262`)、`if x != null` / `guard` 窄化锁 `narrowPlace` (`:359`) / `narrowHosts` (`:372`) / `narrowBind` (`:405`) |
| `borrow_cfg/build.ts:439–929` | `buildBcExpr` (`:439`)、`buildBcExprNode` (`:450`) 与 `desugarStmt` (`:710`)：将 Core AST 降为借用检查 CFG IR (`BcModule`)；入口 `buildBorrowCfg` (`:1099`) |
| `ownership_checker.ts:187–427` | `Checker` 类 (`:187`)：`erasedOrigin` (`:281`)、存储分类 `classify` (`:317`: `TrivialCopy` / `SharedValue` / `UniqueMove`) |
| `ownership_checker.ts:428–1222` | 函数/分支/循环/绑定/赋值/返回主检查：`checkFn` (`:428`)、`checkBranch` (`:599`)、`checkLoop` (`:668`)、`checkBind` (`:819`)、`checkAssign` (`:912`)、`checkReturn` (`:1130`, `E0207` 视图逃逸)、`checkRetView` (`:1185`) |
| `ownership_checker.ts:1223–1431` | 视图 `Origin`：`originSet` (`:1223`)、`originOf` (`:1249`) |
| `ownership_checker.ts:1432–1982` | 视图冻结锁与同根写入冲突：`frozenPlace` (`:1546`, `E0202`)、`rejectSameRootValue` (`:1743`)、`containsUserDrop` (`:1757`)、`checkFrozen` (`:1800`)、预约 `reserveConflict` (`:1915`) |
| `ownership_checker.ts:1983–2900` | 调用预约与消费移动：`callApply` (`:1983`)、`applyCallAbsorb` (`:2117`)、`checkViewContainer` (`:2140`)、`ownPlace` (`:2225`, `E0201`/`E0211`/`E0214`)、`checkArg` (`:2324`)、`checkCall` (`:2489`)、`checkCallModes` (`:2528`)、`checkExpr` (`:2619`)；入口 `checkOwnership` (`:2876`) |

### 2.6 [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)（3,424 行）行号地标

| 行号区间 | 负责内容 |
| :--- | :--- |
| `:84` | 类型字典模板 `dictTmpl` |
| `:229–532` | `JsGen` 类、`generate` (`:286`)、内建初始化 `initBuiltins` (`:354`)、RAII 作用域帧 `pushScope` / `popScope` (`:507`) |
| `:533–1648` | 类型参数与常量、类型 / 枚举 / 错误 / `impl` 发射（`emitType` `:933`、`emitEnum` `:958`、`emitImpl` `:1127`）、函数体 `emitFn` (`:1175`)、闭包 `closure` (`:1419`)、契约与测试 |
| `:1649–2236` | 语句代码生成：`block` (`:1649`)、`stmt` (`:1676`)、赋值 `assign` (`:1832`)、`whileStmt` (`:1891`)、`forStmt` (`:1939`)、`guardStmt` (`:2052`)、模式 `pat` (`:2108`)、`matchExpr` (`:2199`) |
| `:2237–3421` | 表达式代码生成：`gp` (`:2237`)、`dyn` 擦除 `dynOfExpr` (`:2586`)、算术 `binary` (`:2655`)、调用 `call` (`:3129`) 与三态传参 `arg` (`:3327`)、构造 `construct` (`:3346`)；入口 `generateJs` (`:3422`) |

### 2.7 S2.1b 新增的两道门禁

| 门禁 | 工具 | 守什么 |
| :--- | :--- | :--- |
| **E34 能力缺口门禁** | [`tools/skip_gate.ts`](../../compiler/tools/skip_gate.ts)（名单 `skip_gate.known.json`，S2.1b-4 准出时为空） | 规范语料、35 号、`seed_10` 逐单元跑检查器，**被接受单元里 `capability` 类 `skip()` 必须为 0**（“接受 = 证明过”）。已装载模块上的外部成员放行记 `capability`，所以“已装载模块上 `external` 放行为 0”也由它守住；未装载模块的外部成员记 `external`（`surface/02` §7 第 7 条允许）。S2.1c T2 起（决策 `R4b`，台账 `D68`）口径扩到本地类型：单元没有任何蓝图不可用的导入（`import c` 或不在已装载模块里的 `import`）时，它的每一次 `external` 都按违规计（`unitHasUnloadedImport`，不读 `decl_check` 的归类；局限是单元级判定，带任一不可用导入的单元里本地类型上的 `external` 看不见）。依赖流摘要环节（`sema/check.ts`）先对依赖实现做定型再推导，不再静音 skip（台账 `D72` 已于 2026-11-22 根本解决，`withSkipsMuted` 已删除）。`--census` 列 `skip()` 四类（`reported`、`gated`、`external`、`capability`）计数，每片验收与上一片对照（[总计划](../plan/next_full_implementation_plan.md) §3.4 第 11 条）。`skip()` 本身在 [`verify/skip_audit.ts`](../../compiler/src/verify/skip_audit.ts) |
| **E36 定型写入冲突** | [`tools/ty_audit.ts`](../../compiler/tools/ty_audit.ts) `--gate` | 同一 Core 节点被多次定型且写入的 `ty` 不同的次数，必须为 0（每个节点只提交一次定型，见 §5 坑 3）。不带 `--gate` 时还统计 `ty` 覆盖与外部不透明节点 |

两道都在 `node tools/regress.ts` 里（E34、E36），撤回相关修复时应变红。

### 2.8 模块级状态与统一复位（E37）

同一进程连续检查多个文件时，模块级可变状态会把上一次的残留带进下一次。统一做法：[`src/state_reset.ts`](../../compiler/src/state_reset.ts) 的 `STATE_REGISTRY` 登记每一处模块级可变状态——要么所属模块导出复位函数、由 `resetCompilerState()` 调用（`check_file.ts` 的 `frontendRun` 每次检查开头调），要么写理由豁免（目前只有以 AST / 包对象为键的 `WeakMap` / `WeakSet`）。**新增模块级 `let`、会被运行期写入的顶层 `Map` / `Set` / 数组、类静态字段时，同批接复位并登记**；[`tools/state_scan.ts`](../../compiler/tools/state_scan.ts)（扫描规则与扫不到的形态写在文件头）+ [`tools/state_guard.ts`](../../compiler/tools/state_guard.ts)（regress E37）会拦住漏登记、登记过期、复位函数漏写某个变量。复位后的初值必须与声明处一致。语料交叉校验（`--full`）在进程内换顺序跑，查的是复位有没有漏。

---

## 3. 诊断码前缀 → 源码定位速查表

看到诊断码时，无需全仓搜索，直接按下表跳转：

| 诊断码段 | 所属领域 | 唯一发射文件 |
| :--- | :--- | :--- |
| `E0101`–`E0103`, `E0105`, `E0110`, `E0112` | 禁用语法（`&`、`as`、`::`）、语法错误、未知属性 | [`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts)、[`frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts) |
| `E0104`, `E0107`, `E0108` | 蓝图缺 `ensures`、禁用 `Option`/`Result`/`Box`/`Arc` 名 | [`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts) |
| `E0109` | Deferred 特性门禁（`gc`/`arena`/`shared`/`async` 等） | [`frontend/feature_gate.ts`](../../compiler/src/frontend/feature_gate.ts)、[`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) |
| `E0111`, `E0316`–`E0318`, `E0347`, `E0350` | 变量遮蔽、模块/类型/值路径段混用、同层重名、未声明名、模块名歧义 | [`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts)（路径解析经 [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts)） |
| `E0106`, `E0201`–`E0226` | 可变性、所有权移动、借用冻结、视图逃逸、`drop` 规则 | [`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（注：`E0203`/`E0205` 在 `decl_check/` 亦有构造期拦截） |
| `E0301`–`E0303`, `W0301`–`W0302` | 引用构造器可空/品牌良构与 `heap T?` 告警 | [`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts) |
| `E0304`–`E0315`, `E0319`–`E0349`, `W0303` | 类型嵌套、名义可见性 `E0311`、字面量 `E0312`/`E0313`、兼容 `E0345`、可证性 `E0348` | [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts)（入口）与 [`verify/decl_check/`](../../compiler/src/verify/decl_check/) 各模块（§2.4） |
| `E0501`–`E0504`, `E0513` | 模块配对、循环依赖、包外孤儿 `impl` | [`module/package.ts`](../../compiler/src/module/package.ts)、[`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts) |
| `E0505`–`E0512`, `E0514`–`E0517` | 契约强化/弱化、Trait 实现匹配、泛型约束 `E0515`、`impl` 重叠 | [`verify/decl_check/`](../../compiler/src/verify/decl_check/)（`decl_rules.ts`、`bounds.ts`；入口 [`decl_check.ts`](../../compiler/src/verify/decl_check.ts)） |
| `E0701`–`E0710`, `W0708`–`W0710` | 错误声明、未声明错误传播、`mask`/效果推导 | [`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) |
| `E0711` | `uncheck` 围栏内下标边界证明失败 | [`verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts) |

---

## 4. Agent 高效检索四步法

1. **先查生成物与接口，不盲扫实现：**
   - 查内建签名读 [`sema/builtins.gen.ts`](../../compiler/src/sema/builtins.gen.ts)；查 AST 字段读 [`core/ast.ts`](../../compiler/src/core/ast.ts) 的类型定义段（§2.1）。
2. **用精准符号检索代替宽泛搜索：**
   - 定位 TS 符号用 `node tools/sym.ts <符号>`（`--sig`、`--callers`、`--in`）；搜索诊断码常量（如 `E0345`）或 AST `kind` 字符串（如 `"ConstructExpr"`、`"TypeNullable"`），拿到行号后只读该处上下 100 行。
3. **修改规则前必查“同类路径全集”（[实施 SOP](./implementation_sop.md) §3）：**
   - 语言里的“调用”有 **6 条代码路径**：① 自由函数 `f(x)`、② 实例方法 `x.m()`、③ 类型关联函数 `T.f()`、④ 枚举/错误变体构造 `E.V(x)`、⑤ 运算符重载 `@operator`（二元/一元/下标）、⑥ 管道 `x |> f()`。改任何调用/泛型/模态规则时，必须用 `grep` 核对这 6 条路径是否已收敛到同一函数。
4. **全局统计靠导出副本跑脚本，不靠肉眼通读：**
   - 需要回答“全仓有多少处某种模式”或验证重构零 diff 时，在 `git archive HEAD` 导出的临时副本上写 20 行 Node/Python 脚本实测，跑完即删副本。

---

## 5. 历史高频踩坑与防复发铁律（必看）

### 坑 1：在零拷贝 AST 上写 `Object.keys / entries / values` 反射遍历
- **现象：** `core/lower.ts` 对未去糖子树是零拷贝复用的，且 `CoreExpr` 上带有元数据属性（`span`、`grouped`、`pipe`，以及检查器挂载的 `ty`、`coerce`、`inst`、`declKey` 等）。编译器内有多处通用反射遍历（如 `decl_check/type_utils.ts` 的 `keyOf`、`type_wellformed.ts`、`feature_gate.ts`、`bounds_prover.ts`、resolver 的 `stampLoose`）。若只跳过 `k === "span"`，会把 `ty: TypeExpr` 当成语法子树遍历（误报 `W0301`）或把 `ty`/`grouped` 拼进契约比较键（误报 `E0507`）。
- **铁律：** 任何通用 AST 反射遍历或序列化函数，**必须统一跳过 `core/ast.ts` 导出的 `NON_CHILD_KEYS`**（`:78`），不要自己再抄一份键集合；新增标注字段时同步加进这一个集合。

### 坑 2：在消费者处打局部特判补丁，而非在唯一生产者处规范化
- **现象：** S2.1b-3 曾经历 8 轮验收不收敛（`R7`～`R14`），根因是每次发现“某个位置没剥括号 / 没展开别名 / 没代入泛型形参”，就在那个消费点加一行 `if` 特判，结果换个嵌套位置（如元组内层、数组元素、分支尾）立刻复发。
- **铁律：**
  1. **括号透明：** S4 起 `GroupExpr` 已在 `core/lower.ts` 统一剥除，下游禁止再写剥括号逻辑（仅 S4/S5 明确列出的语法位置读取 `e.grouped`）；
  2. **类型规范化：** 类型别名展开（含 `TypeFn.ret.error`）、`isize`/`usize` 展开、`[N]T` 常量长度十进制归一、`Self` 代换，必须在类型产生处（`normalizeTy`）一次性完成，禁止在 `compat`/`typeSame` 的消费分支里散落修补；
  3. **身份与路径：** 类型 / 声明身份只经 `keyOf` / `unameOfKey` 取，模块路径只经 `ModulePaths` 解析（§2.1），不另建按裸名索引的表（`b-4` 的 `canonChain` 就是这样被退回的）。

### 坑 3：探测求值（Probe）污染全局状态或发射重复诊断
- **现象：** 在二元运算联合定型、分支合流或泛型实参试推导时，需要先试探子表达式的类型。如果直接调用带副作用的定型函数，会在试探失败的分支上误发 `diag`、污染 `callGraph`（`noteCall`）或写入 `assocAmbig`。
- **铁律：** 探测模式（`probeType` / `probing = true`）必须**严格无副作用**（不写 `e.ty`/`e.coerce`/`e.inst`、不发诊断、不记调用图）；每个 AST 节点全生命周期只执行唯一一次 `commit` 模式的定型（`commitTy`，E36 门禁守住）。

### 坑 4：`.jni` 蓝图与 `.jn` 实现双侧 AST 的遍历不对称
- **现象：** `checkDeclRules` 的主循环只遍历当前 `.jn` 的 `file.items`，而配对 `.jni` 中的 `TraitDecl` / `StructDecl` 是作为只读外部声明（`allExternalDecls`）传入的，未经过 `.jn` 的函数体/表达式定型遍历。
- **铁律：** 在比对 `.jni` 与 `.jn` 的契约（`requires`/`ensures`）或签名时，比较函数必须对定型元数据免疫，不可假设 `.jni` 侧的表达式节点已被挂载 `e.ty`。

### 坑 5：控制流壳（`if` / `match` / `catch` / `??`）与叶子节点的转换挂点错位
- **现象：** 把 `ToDyn`（动态擦除）或 `ArrayToSlice` 挂在 `if` / `match` / `??` 外层壳上，会导致后端先把分支值拷进语句临时槽再做擦除/切片，制造悬垂指针（`UAF`）或二次析构（`DOUBLE_DROP`，见 R15 台账 `D8`、`D9`）。
- **铁律：** 控制流壳本身不产生运行期转换；期望类型 `want` 必须下推到各分支尾，隐式转换链 `e.coerce` 只挂在真正产生值的各分支尾叶子节点上。各臂的 env 统一取 `shellArmEnv`（§2.4）。

### 坑 6：把“发散（Diverges）”等同于“表达式值类型为 `never`”
- **现象：** `x catch err { return 0 }` 的 handler 块发散，因此当它位于函数体末尾时整条语句不落出（无需再写 `return`）；但该 `CatchExpr` 本身的值类型是成功路径解包出的 `T`（非 `never`）。反之，非穷尽的 `match` 即使已有分支全为 `never`，整体仍可能落出。
- **铁律：** `MatchExpr` 只有满足 **`matchExhaustive` 且全分支为 `never`** 时才能定型为 `never`；`CatchExpr` 的值类型恒为成功路径类型，控制流出口检查需单独识别其 handler 发散。

### 坑 7：推不出类型时静默 `return`（Fail-Open 漏报）或下游重写“影子类型推导”
- **现象：** 早期代码遇到 `typeOf(e) === null` 就调 `skip()` 放行，或由 `ownership_checker.ts` / `gen.ts` 自己写简化版 `inferType` 猜类型，导致泛型字段移动、视图逃逸、算符重载大量漏检。
- **铁律：**
  1. 遵循 `core/01 §1.4` 第 5 条 **Fail-Closed**：除外部模块未解析成员（`surface/02 §7` 第 7 条）与延迟门禁特性外，定型推不出一律报 `E0348` 并填显式哨兵 `OPAQUE`；确实只能放行的点必须调 `skip(规则, 类别, 位置)` 记入四类之一，**不许裸 `return`**（E34 只能数到经过 `skip()` 的放行）；
  2. 下游（`ownership_checker`、`bounds_prover`、`gen`）**只读前端产出的 `e.ty` / `e.coerce` / `e.inst`**，严禁在下游新建第二套类型推导逻辑。
