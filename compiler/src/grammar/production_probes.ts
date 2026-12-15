// ============================================================================
// production_probes —— 附录 A 产生式 → Surface AST 识别谓词（手写，非生成物）
// T-20261117-grammar-checklist-evidence（台账 D163）：GRAMMAR_CHECKLIST 的“检查器”“jrt”两列
// 按语料里出现过的产生式回填，判定“这棵 AST 里有没有用到产生式 P”只在这里定义。
//
// 每条产生式三类之一：
//   - nodes：任一节点满足 [kind, 谓词] 即算用到（谓词缺省 = 该 kind 全部）；
//   - union：纯选择产生式（Expr / Stmt …），本身不承载语义，清单记“—”，看各备选；
//   - lexical：A.8 词法元素，由 lexer 持有，清单记“—”。
// 正确性由 grammar-check 自检兜底：每条 nodes 产生式都要在 tests/parser/coverage_table.ts
// 的自身正例片段里命中（checklist_evidence.ts 的 probeSelfTest），新增产生式未登记即报错。
// ============================================================================

import { NON_CHILD_KEYS } from "../core/ast.ts";

type N = Record<string, unknown>;
type Pred = (n: N) => boolean;
export type Probe =
  | { readonly kind: "nodes"; readonly nodes: readonly (readonly [string, Pred?])[] }
  | { readonly kind: "union" }
  | { readonly kind: "lexical" };

const nodes = (...xs: (readonly [string, Pred?])[]): Probe => ({ kind: "nodes", nodes: xs });
const UNION: Probe = { kind: "union" };
const LEXICAL: Probe = { kind: "lexical" };
const nonEmpty = (v: unknown): boolean => Array.isArray(v) && v.length > 0;
const binOp = (...ops: string[]): Pred => (n) => ops.includes(n.op as string);
const VIS_DECLS = ["FnDecl", "StructDecl", "EnumDecl", "ErrorDecl", "TraitDecl", "ConstDecl", "TypeAliasDecl", "StaticDecl", "FieldDecl"];
const SCALARS = new Set([
  "i8", "i16", "i32", "i64", "i128", "isize", "u8", "u16", "u32", "u64", "u128", "usize",
  "f16", "f32", "f64", "bool", "char", "literal", "str", "String", "void", "never",
]);
const POSTFIX = ["CallExpr", "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "CastExpr", "AwaitExpr"].map((k) => [k] as const);

export const PRODUCTION_PROBES: Readonly<Record<string, Probe>> = {
  // ---- A.1 模块与导入
  ModuleFile: nodes(["ModuleFile"]),
  ModuleDecl: nodes(["ModuleDecl"]),
  ModulePath: nodes(["ModuleDecl"], ["ImportDecl"]),
  ImportDecl: nodes(["ImportDecl"], ["ImportCDecl"]),
  IdentList: nodes(["ImportDecl", (n) => n.names !== null], ["MaskStmt"], ["UncheckStmt"], ["RcheckStmt"], ["FnDecl", (n) => n.mask !== null]),
  TopLevelDecl: UNION,
  ConstFnDecl: nodes(["FnDecl", (n) => n.isConst === true]),
  ConstDecl: nodes(["ConstDecl"]),
  TypeAliasDecl: nodes(["TypeAliasDecl"]),
  StaticDecl: nodes(["StaticDecl"]),
  AttributeList: nodes(["Attribute"]),
  Attribute: nodes(["Attribute"]),
  AttrArg: nodes(["Attribute", (n) => nonEmpty(n.args)]),
  // ---- A.2 类型与契约声明
  Visibility: nodes(...VIS_DECLS.map((k) => [k, (n: N) => n.vis !== null && n.vis !== undefined] as const), ["ImportDecl", (n) => n.isPub === true]),
  ErrorDecl: nodes(["ErrorDecl"]),
  ErrorVariant: nodes(["ErrorDecl", (n) => nonEmpty(n.variants)]),
  EnumDecl: nodes(["EnumDecl"]),
  EnumVariant: nodes(["EnumDecl", (n) => nonEmpty(n.variants)]),
  StructDecl: nodes(["StructDecl"]),
  FieldDecl: nodes(["StructDecl", (n) => (n.members as N[]).some((m) => m.kind === "FieldDecl")]),
  VariantField: nodes(["VariantDecl", (n) => n.recordPayload !== null && nonEmpty(n.recordPayload)]),
  FieldList: nodes(["VariantDecl", (n) => n.recordPayload !== null]),
  InvariantClause: nodes(
    ["InvariantClause"],
    ["WhileStmt", (n) => nonEmpty(n.invariants)],
    ["ForStmt", (n) => nonEmpty(n.invariants)],
  ),
  InvariantBlock: nodes(["InvariantBlock"]),
  DelegateClause: nodes(["DelegateClause"]),
  TraitDecl: nodes(["TraitDecl"]),
  AssocTypeDecl: nodes(["AssocTypeDecl"]),
  TraitMethodDecl: nodes(["TraitDecl", (n) => (n.members as N[]).some((m) => m.kind === "FnDecl")]),
  ImplDecl: nodes(["ImplDecl"]),
  AssocTypeBinding: nodes(["AssocTypeBinding"]),
  // ---- A.3 函数、参数与契约
  FnDecl: nodes(["FnDecl"]),
  FnHeader: nodes(["FnDecl"]),
  IterFnDecl: nodes(["FnDecl", (n) => n.isIter === true]),
  IterReturnSpec: nodes(["FnDecl", (n) => n.isIter === true && n.ret !== null]),
  ParamList: nodes(["FnDecl", (n) => nonEmpty(n.params) || n.variadic !== null]),
  Param: nodes(["Param"]),
  ParamMode: nodes(["Param", (n) => n.mode !== null], ["TypeFn", (n) => (n.paramModes as unknown[]).some((m) => m !== null)]),
  VariadicParam: nodes(["VariadicParam"]),
  ReturnSpec: nodes(["ReturnSpec"]),
  ErrorSpec: nodes(["ReturnSpec", (n) => n.error !== null], ["TypeResult"]),
  MaskClause: nodes(["FnDecl", (n) => n.mask !== null]),
  ContractClause: nodes(["RequiresClause"], ["EnsuresClause"]),
  DecreasesClause: nodes(
    ["FnDecl", (n) => nonEmpty(n.decreases)],
    ["WhileStmt", (n) => nonEmpty(n.decreases)],
    ["ForStmt", (n) => nonEmpty(n.decreases)],
  ),
  // ---- A.4 类型表达式
  TypeParams: nodes(["TypeParam"]),
  GenericParam: nodes(["TypeParam"]),
  ConstGenericParam: nodes(["TypeParam", (n) => n.isConst === true]),
  PackGenericParam: nodes(["TypeParam", (n) => n.isPack === true]),
  TypeParam: nodes(["TypeParam", (n) => n.isConst !== true && n.isPack !== true]),
  TypeParamConstraint: nodes(["TypeParam", (n) => n.bounds !== null || nonEmpty(n.unionBounds)]),
  TraitBounds: nodes(["TypeParam", (n) => n.bounds !== null], ["AssocTypeDecl", (n) => n.bounds !== null]),
  TypeUnionBound: nodes(["TypeParam", (n) => nonEmpty(n.unionBounds)]),
  TypeExpr: UNION,
  BaseType: UNION,
  RefCtor: nodes(["TypeRef"]),
  SharedArgs: nodes(["TypeRef", (n) => n.ctor === "shared" && nonEmpty(n.params)]),
  SharedMode: nodes(
    ["TypeRef", (n) => n.ctor === "shared" && (n.params as string[]).some((p) => p !== "weak")],
    ["NewHead", (n) => n.ctor === "shared" && (n.params as string[]).some((p) => p !== "weak")],
  ),
  TypePath: nodes(["TypeName"]),
  PathHead: nodes(["TypeName"]),
  PathSeg: nodes(["TypeName"]),
  TypeArgList: nodes(["TypeName", (n) => (n.segArgs as unknown[][]).some((a) => a.length > 0)], ["CallExpr", (n) => nonEmpty(n.typeArgs)]),
  TypeArg: nodes(["TypeName", (n) => (n.segArgs as unknown[][]).some((a) => a.length > 0)], ["CallExpr", (n) => nonEmpty(n.typeArgs)]),
  ConstArgExpr: nodes(["TypeConstArg"]),
  FnTypeParam: nodes(["TypeFn", (n) => nonEmpty(n.params)]),
  TypeList: nodes(["VariantDecl", (n) => n.tuplePayload !== null]),
  ScalarType: nodes(["TypeName", (n) => (n.path as string[]).length === 1 && SCALARS.has((n.path as string[])[0] ?? "")]),
  // ---- A.5 语句与控制流
  Block: nodes(["Block"]),
  Stmt: UNION,
  ValStmt: nodes(["ValStmt"]),
  VarStmt: nodes(["VarStmt"]),
  AssignStmt: nodes(["AssignStmt"]),
  AssignOp: nodes(["AssignStmt"]),
  LValue: nodes(["LValue"]),
  PlaceCall: nodes(["PlaceCall"]),
  GuardStmt: nodes(["GuardStmt"]),
  ForStmt: nodes(["ForStmt"]),
  ForBinding: nodes(["ForStmt"]),
  WhileStmt: nodes(["WhileStmt"]),
  Label: nodes(
    ["ForStmt", (n) => n.label !== null], ["WhileStmt", (n) => n.label !== null],
    ["BreakStmt", (n) => n.label !== null], ["ContinueStmt", (n) => n.label !== null], ["DivergeExpr", (n) => n.label !== null],
  ),
  ReturnStmt: nodes(["ReturnStmt"]),
  RaiseStmt: nodes(["RaiseStmt"]),
  YieldStmt: nodes(["YieldStmt"]),
  BreakStmt: nodes(["BreakStmt"]),
  ContinueStmt: nodes(["ContinueStmt"]),
  MaskStmt: nodes(["MaskStmt"]),
  UncheckStmt: nodes(["UncheckStmt"]),
  RcheckStmt: nodes(["RcheckStmt"]),
  DropStmt: nodes(["DropStmt"]),
  AnnotatedStmt: nodes(["AnnotatedStmt"]),
  ExprStmt: nodes(["ExprStmt"]),
  // ---- A.6 表达式、模式与闭包
  Expr: UNION,
  CatchExpr: nodes(["CatchExpr"]),
  PipeExpr: nodes(["PipeExpr"]),
  PipeRhs: nodes(["PipeExpr"]),
  PipeArg: nodes(["PipeArg"]),
  NullCoalesceExpr: nodes(["BinaryExpr", binOp("??")]),
  CoalesceRhs: nodes(["BinaryExpr", binOp("??")]),
  LogicOrExpr: nodes(["BinaryExpr", binOp("||")]),
  LogicAndExpr: nodes(["BinaryExpr", binOp("&&")]),
  CompareExpr: nodes(["BinaryExpr", binOp("==", "!=", "<", "<=", ">", ">=")], ["IsTestExpr"]),
  RangeExpr: nodes(["BinaryExpr", binOp("..", "..=")]),
  BitOrExpr: nodes(["BinaryExpr", binOp("|", "^")]),
  BitAndExpr: nodes(["BinaryExpr", binOp("&")]),
  ShiftExpr: nodes(["BinaryExpr", binOp("<<", ">>")]),
  AddExpr: nodes(["BinaryExpr", binOp("+", "-")]),
  MulExpr: nodes(["BinaryExpr", binOp("*", "/", "%")]),
  UnaryExpr: nodes(["UnaryExpr"], ["OwnExpr"]),
  NewExpr: nodes(["NewExpr"]),
  NewOption: nodes(["NewOption"]),
  NewHead: nodes(["NewHead", (n) => n.recovery !== true]),
  NewHeadRecovery: nodes(["NewHead", (n) => n.recovery === true]),
  NewOperand: nodes(["NewExpr"]),
  PostfixExpr: nodes(...POSTFIX),
  PostfixOp: nodes(...POSTFIX),
  ArgList: nodes(["CallExpr", (n) => nonEmpty(n.args)]),
  Arg: nodes(["CallArg"]),
  PrimaryExpr: UNION,
  InterpStringExpr: nodes(["InterpStringExpr"]),
  ConstBlockExpr: nodes(["ConstBlockExpr"]),
  TypeQueryExpr: nodes(["TypeQueryExpr"]),
  Literal: nodes(["LiteralExpr"]),
  ArrayLit: nodes(["ArrayLitExpr"]),
  ConstructExpr: nodes(["ConstructExpr"]),
  ConstructHead: nodes(["ConstructExpr"]),
  ConstructableScalar: nodes(["ScalarHead"]),
  ArrayHead: nodes(["ArrayHead"]),
  InitList: nodes(["FieldInits", (n) => nonEmpty(n.items)], ["PosInits", (n) => nonEmpty(n.items)], ["FillInit"]),
  FieldInit: nodes(["FieldInit"]),
  PosInit: nodes(["PosInits", (n) => nonEmpty(n.items)]),
  IfExpr: nodes(["IfExpr"]),
  MatchExpr: nodes(["MatchExpr"]),
  MatchArm: nodes(["MatchArm"]),
  ClosureExpr: nodes(["ClosureExpr"]),
  ClosureParamList: nodes(["ClosureExpr", (n) => nonEmpty(n.params)]),
  ClosureParam: nodes(["ClosureExpr", (n) => nonEmpty(n.params)]),
  CaptureList: nodes(["ClosureExpr", (n) => nonEmpty(n.captures)]),
  CaptureItem: nodes(["CaptureItem"]),
  Pattern: UNION,
  TuplePattern: nodes(["PatternTuple"]),
  PatternList: nodes(["PatternVariant", (n) => n.tuple !== null]),
  FieldPatternList: nodes(["PatternVariant", (n) => n.record !== null]),
  FieldPattern: nodes(["FieldPattern"]),
  // ---- A.7 @spin 元编程与 .jni 验收测试
  SpinDecl: UNION,
  SpinFnDecl: nodes(["FnDecl", (n) => n.isSpin === true]),
  TopSpinIf: nodes(["SpinIfDecl"]),
  TopDeclBlock: nodes(["SpinIfDecl"]),
  SpinExpr: nodes(["SpinExpr"]),
  SpinIfExpr: nodes(["SpinExpr", (n) => n.form === "if"]),
  SpinErrorStmt: nodes(["SpinErrorStmt"]),
  BlueprintTest: nodes(["BlueprintAssert"], ["BlueprintTestBlock"]),
  // ---- A.8 词法元素
  IntLit: LEXICAL,
  FloatLit: LEXICAL,
  StringLit: LEXICAL,
  RawStringLit: LEXICAL,
  CharLit: LEXICAL,
  EscapeSeq: LEXICAL,
  Ident: LEXICAL,
  MetaIdent: LEXICAL,
};

/** kind → [产生式, 谓词] 索引（一次构建） */
const BY_KIND: ReadonlyMap<string, readonly (readonly [string, Pred | undefined])[]> = (() => {
  const m = new Map<string, [string, Pred | undefined][]>();
  for (const [prod, probe] of Object.entries(PRODUCTION_PROBES)) {
    if (probe.kind !== "nodes") continue;
    for (const [kind, pred] of probe.nodes) {
      const list = m.get(kind) ?? [];
      list.push([prod, pred]);
      m.set(kind, list);
    }
  }
  return m;
})();

/**
 * 把一棵 Surface AST 里用到的产生式并入 out。凡带 kind 的对象都看
 * （LValue 段、构造头、初始化表这类没有 span 的子节点也有 kind）；跳过 NON_CHILD_KEYS。
 */
export function collectProductions(root: unknown, out: Set<string>): void {
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    const rec = v as N;
    if (typeof rec.kind === "string") {
      for (const [prod, pred] of BY_KIND.get(rec.kind) ?? []) {
        if (!out.has(prod) && (pred === undefined || pred(rec))) out.add(prod);
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walk(val);
    }
  };
  walk(root);
}
