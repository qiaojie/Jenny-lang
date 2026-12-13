# GRAMMAR_CHECKLIST —— 语法特性实现清单

> **生成物，禁止手改**。由 `compiler/src/grammar/ebnf_sync.ts` 生成（证据列取自 `checklist_evidence.ts`）；
> 真值源：`docs/design/specs/reference/14_grammar_reference.md`（sha256 前 12 位: ce65b5634568）。
> 重新生成 / 校验：`cd compiler && node src/jenny.ts grammar-sync` / `grammar-check`（E1）。证据列变化（某个产生式第一次有正例、门禁规则增删）也会让 grammar-check 报漂移，跑一次 grammar-sync 即可。

- 产生式总数：**151**（附录 A 全量）；关键字 **49** 个（§1.2）；运算符优先级 **14** 级（§1.5）
- vnext（整个 deferred）产生式：`ConstFnDecl`、`DelegateClause`、`YieldStmt`、`NewHeadRecovery`、`ConstBlockExpr`
- 各列口径（2026-11-17 起按证据生成，台账 D163；此前 Printer 以后各列写死 ⬜，从未回填）：
  - **tier**：附录 A 注释整体 deferred 的为 `vnext`，其余 `mvp`；词法全部由词法器表驱动覆盖，不单列；
  - **门禁**：`syntax/*/index.ts` 的 gate 规则（`feature_gate` 同一数据源，命中报 `E0109`）：🚫 整个产生式门禁（vnext），◐ 部分分支门禁（明细见文末），— 无门禁；
  - **Parser**：特性模块 `covers` 登记且 `tests/parser/coverage_table.ts` 有正例；A.8 词法元素记 —；
  - **检查器**：`spec_corpus` 里有用到该产生式的 `mode: run` 正例（E16 保证被检查器接受；带 `vnext: true` 的用例是放开门禁检查的，不计入）；
  - **jrt**：上述正例里有不带 `// exec:` 豁免的（E16 保证在 `jrt` 上执行干净）；
  - **C99**：后端未开工（总计划 `S4.2`），一律 —；
  - 选择产生式（`Expr`、`Stmt` 等）与词法元素在证据列记 —，看各备选；产生式识别只在 `src/grammar/production_probes.ts` 定义，grammar-check 用 coverage_table 正例自检。
  - 只记“有没有”，不记条数；✅ 表示至少有一个被接受（并执行干净）的程序用到它，**不等于该产生式的全部语义规则都已实现**——规则层面的进度看 next/08 诊断码与 `spec_corpus` 的 `gap` 条目。

## A.1 模块与导入

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `ModuleFile` | mvp | — | ✅ | ✅ | ✅ | — |
| `ModuleDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `ModulePath` | mvp | — | ✅ | ✅ | ✅ | — |
| `ImportDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `IdentList` | mvp | — | ✅ | ✅ | ✅ | — |
| `TopLevelDecl` | mvp | — | ✅ | — | — | — |
| `ConstFnDecl` | vnext | 🚫 | ✅ | ⬜ | ⬜ | — |
| `ConstDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeAliasDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `StaticDecl` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `AttributeList` | mvp | — | ✅ | ✅ | ✅ | — |
| `Attribute` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `AttrArg` | mvp | — | ✅ | ✅ | ✅ | — |

## A.2 类型与契约声明

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `Visibility` | mvp | — | ✅ | ✅ | ✅ | — |
| `ErrorDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `ErrorVariant` | mvp | — | ✅ | ✅ | ✅ | — |
| `EnumDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `EnumVariant` | mvp | — | ✅ | ✅ | ✅ | — |
| `StructDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `FieldDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `VariantField` | mvp | — | ✅ | ✅ | ✅ | — |
| `FieldList` | mvp | — | ✅ | ✅ | ✅ | — |
| `InvariantClause` | mvp | — | ✅ | ✅ | ✅ | — |
| `InvariantBlock` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `DelegateClause` | vnext | 🚫 | ✅ | ⬜ | ⬜ | — |
| `TraitDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `AssocTypeDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `TraitMethodDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `ImplDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `AssocTypeBinding` | mvp | — | ✅ | ✅ | ✅ | — |

## A.3 函数、参数与契约

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `FnDecl` | mvp | — | ✅ | ✅ | ✅ | — |
| `FnHeader` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `ParamList` | mvp | — | ✅ | ✅ | ✅ | — |
| `Param` | mvp | — | ✅ | ✅ | ✅ | — |
| `ParamMode` | mvp | — | ✅ | ✅ | ✅ | — |
| `VariadicParam` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `ReturnSpec` | mvp | — | ✅ | ✅ | ✅ | — |
| `ErrorSpec` | mvp | — | ✅ | ✅ | ✅ | — |
| `MaskClause` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `ContractClause` | mvp | — | ✅ | ✅ | ✅ | — |
| `DecreasesClause` | mvp | — | ✅ | ✅ | ✅ | — |

## A.4 类型表达式

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `TypeParams` | mvp | — | ✅ | ✅ | ✅ | — |
| `GenericParam` | mvp | — | ✅ | ✅ | ✅ | — |
| `PackGenericParam` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `ConstGenericParam` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeParam` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeParamConstraint` | mvp | — | ✅ | ✅ | ✅ | — |
| `TraitBounds` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeUnionBound` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeExpr` | mvp | — | ✅ | — | — | — |
| `BaseType` | mvp | — | ✅ | — | — | — |
| `RefCtor` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `SharedArgs` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `SharedMode` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `TypePath` | mvp | — | ✅ | ✅ | ✅ | — |
| `PathHead` | mvp | — | ✅ | ✅ | ✅ | — |
| `PathSeg` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeArgList` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeArg` | mvp | — | ✅ | ✅ | ✅ | — |
| `ConstArgExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `FnTypeParam` | mvp | — | ✅ | ✅ | ✅ | — |
| `TypeList` | mvp | — | ✅ | ✅ | ✅ | — |
| `ScalarType` | mvp | — | ✅ | ✅ | ✅ | — |

## A.5 语句与控制流

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `Block` | mvp | — | ✅ | ✅ | ✅ | — |
| `Stmt` | mvp | — | ✅ | — | — | — |
| `AnnotatedStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `ValStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `VarStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `AssignStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `AssignOp` | mvp | — | ✅ | ✅ | ✅ | — |
| `LValue` | mvp | — | ✅ | ✅ | ✅ | — |
| `PlaceCall` | mvp | — | ✅ | ✅ | ✅ | — |
| `GuardStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `ForStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `ForBinding` | mvp | — | ✅ | ✅ | ✅ | — |
| `WhileStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `Label` | mvp | — | ✅ | ✅ | ⬜ | — |
| `ReturnStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `RaiseStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `YieldStmt` | vnext | 🚫 | ✅ | ⬜ | ⬜ | — |
| `BreakStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `ContinueStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `MaskStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `UncheckStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `RcheckStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `DropStmt` | mvp | — | ✅ | ✅ | ✅ | — |
| `ExprStmt` | mvp | — | ✅ | ✅ | ✅ | — |

## A.6 表达式、模式与闭包

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `Expr` | mvp | — | ✅ | — | — | — |
| `CatchExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `PipeExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `PipeRhs` | mvp | — | ✅ | ✅ | ✅ | — |
| `PipeArg` | mvp | — | ✅ | ✅ | ✅ | — |
| `NullCoalesceExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `CoalesceRhs` | mvp | — | ✅ | ✅ | ✅ | — |
| `LogicOrExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `LogicAndExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `CompareExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `RangeExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `BitOrExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `BitAndExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `ShiftExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `AddExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `MulExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `UnaryExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `NewExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `NewOption` | mvp | — | ✅ | ⬜ | ⬜ | — |
| `NewHead` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `NewHeadRecovery` | vnext | 🚫 | ✅ | ⬜ | ⬜ | — |
| `NewOperand` | mvp | — | ✅ | ✅ | ✅ | — |
| `PostfixExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `PostfixOp` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `ArgList` | mvp | — | ✅ | ✅ | ✅ | — |
| `Arg` | mvp | — | ✅ | ✅ | ✅ | — |
| `PrimaryExpr` | mvp | — | ✅ | — | — | — |
| `ConstBlockExpr` | vnext | 🚫 | ✅ | ⬜ | ⬜ | — |
| `TypeQueryExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `Literal` | mvp | — | ✅ | ✅ | ✅ | — |
| `ArrayLit` | mvp | — | ✅ | ✅ | ✅ | — |
| `ConstructExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `ConstructHead` | mvp | — | ✅ | ✅ | ✅ | — |
| `ConstructableScalar` | mvp | — | ✅ | ✅ | ✅ | — |
| `ArrayHead` | mvp | — | ✅ | ✅ | ✅ | — |
| `InitList` | mvp | — | ✅ | ✅ | ✅ | — |
| `FieldInit` | mvp | — | ✅ | ✅ | ✅ | — |
| `PosInit` | mvp | — | ✅ | ✅ | ✅ | — |
| `IfExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `MatchExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `MatchArm` | mvp | — | ✅ | ✅ | ✅ | — |
| `ClosureExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `ClosureParamList` | mvp | — | ✅ | ✅ | ✅ | — |
| `ClosureParam` | mvp | — | ✅ | ✅ | ✅ | — |
| `CaptureList` | mvp | — | ✅ | ✅ | ✅ | — |
| `CaptureItem` | mvp | — | ✅ | ✅ | ✅ | — |
| `Pattern` | mvp | — | ✅ | — | — | — |
| `TuplePattern` | mvp | — | ✅ | ✅ | ✅ | — |
| `PatternList` | mvp | — | ✅ | ✅ | ✅ | — |
| `FieldPatternList` | mvp | — | ✅ | ✅ | ✅ | — |
| `FieldPattern` | mvp | — | ✅ | ✅ | ✅ | — |

## A.7 @spin 元编程与 .jni 验收测试

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `SpinDecl` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `TopSpinIf` | mvp | — | ✅ | ✅ | ✅ | — |
| `TopDeclBlock` | mvp | — | ✅ | ✅ | ✅ | — |
| `SpinExpr` | mvp | ◐ | ✅ | ✅ | ✅ | — |
| `SpinIfExpr` | mvp | — | ✅ | ✅ | ✅ | — |
| `BlueprintTest` | mvp | — | ✅ | ✅ | ✅ | — |

## A.8 词法元素（示意）

| 产生式 | tier | 门禁 | Parser | 检查器 | jrt | C99 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `IntLit` | mvp | — | — | — | — | — |
| `FloatLit` | mvp | — | — | — | — | — |
| `StringLit` | mvp | — | — | — | — | — |
| `CharLit` | mvp | — | — | — | — | — |
| `EscapeSeq` | mvp | — | — | — | — | — |
| `Ident` | mvp | — | — | — | — | — |
| `MetaIdent` | mvp | — | — | — | — | — |

## 门禁明细（gate 规则原因）

- `ConstFnDecl`（整个）：`const fn` 编译期纯常量函数暂未在当前版本开放（R19 §1，留待 S3-Spin-3）
- `Attribute`（部分）：该属性随 vNext 特性回归（状态见 next/09 属性登记表）
- `DelegateClause`（整个）：`delegate T to self.x` 委托 deferred（随 next/01 卷回归，附录 B.3）
- `FnHeader`（部分）：`iter fn` 生成器为 vNext deferred（next/00 §7，S1-PATCH-10）；`async fn` 为 vNext deferred（next/02 §1.1）
- `RefCtor`（部分）：`shared` 存储/引用构造器 deferred（随 C01 回归）
- `YieldStmt`（整个）：`yield` 仅 `iter fn` 体内合法，`iter fn` 为 vNext deferred（next/00 §7）
- `NewHead`（部分）：`new` 的 shared 类型头 deferred（随 next/02 卷回归）
- `NewHeadRecovery`（整个）：弱引用 / guard / 外来指针不能经 new 创建（new 提案 §2.3）
- `PostfixOp`（部分）：`.await` 后缀 deferred（随 next/02 并发卷回归）
- `ConstBlockExpr`（整个）：`const { ... }` 内联编译期求值块暂未在当前版本开放（R19 §1，留待 S3-Spin-3）
- `SpinDecl`（部分）：`@spin fn` 编译期过程宏暂未在当前版本开放（R19 §4，留待 S3-Spin-4）
- `SpinExpr`（部分）：`@spin for` 编译期循环暂未在当前版本开放（R19 §4，留待 S3-Spin-4）

## 规范注释与门禁对照

附录 A 注释标了 deferred 的产生式与门禁规则逐条对照。规范注 deferred 却没有门禁规则的，要么该写法已经放开、注释过时，要么是门禁缺口，需要人工分诊（台账 D161 / D162）。

- `YieldStmt`：规范注释“附录 A 注释：仅 iter fn 体内合法，deferred，§7”；有门禁规则
- `DelegateClause`：规范注释“附录 A 行内注释：deferred，随 next/01 卷回归（原 B.3 承诺缺口已于 C1.1 回填）”；有门禁规则
- `NewHeadRecovery`：规范注释“附录 A 行尾注释：仅为错误恢复，deferred（new 提案 §2.3 / §6）”；有门禁规则
- `ConstFnDecl`：规范注释“附录 A 行尾注释：编译期纯常量函数，deferred，留待 S3-Spin-3 放开”；有门禁规则
- `ConstBlockExpr`：规范注释“附录 A 行尾注释：内联编译期求值块，deferred，留待 S3-Spin-3 放开”；有门禁规则
- `FnHeader`：规范注释“"iter" 前缀 deferred（产生式尾注）”；有门禁规则
- `BaseType`：规范注释“heap 以外的 RefCtor / heap dyn / heap fn / dyn 两态 deferred（行内注释）”；**没有门禁规则**
- `RefCtor`：规范注释“heap 为 MVP，gc/raw/arena/handle/borrow/shared deferred（门禁按构造器判定）”；有门禁规则
- `NewHead`：规范注释“heap / stack 已实现；gc / shared / handle / arena deferred（行尾注释，门禁按类型头判定）”；有门禁规则
- `PostfixOp`：规范注释“".await" 后缀 deferred（行内注释）”；有门禁规则
- `ScalarType`：规范注释“i128 / u128 / f16 deferred（尾注）”；**没有门禁规则**
- `SpinDecl`：规范注释“@spin fn 模板函数 deferred（留待 S3-Spin-4 放开）；TopSpinIf 现行”；有门禁规则
- `SpinExpr`：规范注释“@spin for 编译期循环展开 deferred（留待 S3-Spin-4 放开）；SpinIfExpr 静态/平台现行”；有门禁规则
- `SpinIfExpr`：规范注释“第二类泛型谓词 T is <Pred> deferred（留待 S3-Spin-2 放开）；第一类静态/平台现行”；**没有门禁规则**

## 已知留白与白名单（ebnf_sync 内置，附规范出处）

- 上下文关键字 / 词法示意字面量（非 §1.2 保留字）：`heap` `gc` `raw` `arena` `handle` `borrow` `shared` `new` `stack` `drop` `fill` `weak` `readonly` `mutex` `rwlock` `atomic` `c` `to` `copy` `await` `async` `static` `rcheck` `some` `ok` `err` `sizeof` `alignof` `typeid` `decreases` `e` `E` `n` `t` `r`
