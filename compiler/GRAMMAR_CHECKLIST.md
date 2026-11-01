# GRAMMAR_CHECKLIST —— 语法特性实现清单

> **生成物，禁止手改**。由 `compiler/src/grammar/ebnf_sync.ts` 生成；
> 真值源：`docs/design/specs/next/00_syntax_and_control_flow.md`（sha256 前 12 位: 1b17a83c63e6）。
> 重新生成 / 校验：`cd compiler && node src/jenny.ts grammar-sync` / `grammar-check`。

- 产生式总数：**142**（附录 A 全量）
- 关键字：**50** 个（§1.2）；运算符优先级：**14** 级（§1.5）
- vnext（deferred）产生式：`DelegateClause`、`PlaceCall`、`YieldStmt`、`RcheckStmt`、`NewOption`、`NewHeadRecovery`
- 状态列回填规则（C1.4 起）：**Lexer** = 词法器表驱动全覆盖（✅ 全部）；
  **Parser** = 产生式已被特性模块 covers 登记且 `tests/parser/coverage_table.ts` 有正例 → ✅
  （A.8 词法元素 Parser 列记 `—`，由 lexer 持有）；其余列保持 ⬜，随 C2+ 切片回填。

## A.1 模块与导入

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `ModuleFile` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ModuleDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ModulePath` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ImportDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `IdentList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TopLevelDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeAliasDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `StaticDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AttributeList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Attribute` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AttrArg` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.2 类型与契约声明

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `Visibility` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ErrorDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ErrorVariant` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `EnumDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `EnumVariant` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `StructDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FieldDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FieldList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `InvariantClause` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `InvariantBlock` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `DelegateClause` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TraitDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AssocTypeDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TraitMethodDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ImplDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AssocTypeBinding` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.3 函数、参数与契约

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `FnDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FnHeader` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ParamList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Param` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ParamMode` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `VariadicParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ReturnSpec` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ErrorSpec` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `MaskClause` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ContractClause` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.4 类型表达式

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `TypeParams` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `GenericParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstGenericParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeParamConstraint` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TraitBounds` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeUnionBound` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `BaseType` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `RefCtor` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ArenaArgs` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `SharedArgs` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `SharedMode` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypePath` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PathHead` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PathSeg` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeArgList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeArg` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstArgExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FnTypeParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ScalarType` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.5 语句与控制流

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `Block` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Stmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ValStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `VarStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AssignStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AssignOp` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `LValue` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PlaceCall` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `GuardStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ForStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ForBinding` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `WhileStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Label` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ReturnStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `RaiseStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `YieldStmt` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `BreakStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ContinueStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `MaskStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `UncheckStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `RcheckStmt` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `DropStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ExprStmt` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.6 表达式、模式与闭包

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `Expr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CatchExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PipeExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PipeRhs` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PipeArg` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NullCoalesceExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CoalesceRhs` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `LogicOrExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `LogicAndExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CompareExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `RangeExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `BitOrExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `BitAndExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ShiftExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `AddExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `MulExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `UnaryExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NewExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NewOption` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NewHead` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NewHeadRecovery` | ✅ | vnext | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `NewOperand` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PostfixExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PostfixOp` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ArgList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Arg` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PrimaryExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `TypeQueryExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Literal` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ArrayLit` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstructExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstructHead` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ConstructableScalar` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ArrayHead` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `InitList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FieldInit` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PosInit` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `IfExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `MatchExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `MatchArm` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ClosureExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ClosureParamList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `ClosureParam` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CaptureList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CaptureItem` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Pattern` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `PatternList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FieldPatternList` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FieldPattern` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.7 @spin 元编程与 .jni 验收测试

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `SpinDecl` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `SpinExpr` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `BlueprintTest` | ✅ | mvp | ✅ | ✅ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## A.8 词法元素（示意）

| 产生式 | EBNF 对齐 | tier | Lexer | Parser | Printer | Desugar | TypeCheck | Ownership | Codegen | 正反例 | 验证 |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `IntLit` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `FloatLit` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `StringLit` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `CharLit` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `EscapeSeq` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Ident` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |
| `Brand` | ✅ | mvp | ✅ | — | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | — |

## 已知留白与白名单（ebnf_sync 内置，附规范出处）

- 保留字 `try` 未在 EBNF 引用（§1.2 脚注：保留待用，附录 B.2 待裁定 1）
- 上下文关键字 / 词法示意字面量（非 §1.2 保留字）：`heap` `gc` `raw` `arena` `handle` `borrow` `shared` `new` `stack` `drop` `fill` `weak` `readonly` `mutex` `rwlock` `atomic` `c` `to` `copy` `dsl` `expr` `await` `async` `static` `rcheck` `some` `ok` `err` `sizeof` `alignof` `typeid` `e` `E` `n` `t` `r`
- `FnHeader` 部分 deferred："iter" 前缀 deferred（产生式尾注）
- `BaseType` 部分 deferred：heap 以外的 RefCtor / heap dyn / heap fn / dyn 两态 deferred（行内注释）
- `RefCtor` 部分 deferred：heap 为 MVP，gc/raw/arena/handle/borrow/shared deferred（门禁按构造器判定）
- `TypeArg` 部分 deferred：Brand 实参 deferred（行尾注释）
- `NewHead` 部分 deferred：heap 为 MVP；gc / shared / handle / arena / stack deferred（行尾注释，门禁按类型头判定）
- `PostfixOp` 部分 deferred：".await" 后缀 deferred（行内注释）
- `ScalarType` 部分 deferred：i128 / u128 / f16 deferred（尾注）
