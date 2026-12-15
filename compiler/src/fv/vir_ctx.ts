// ============================================================================
// fv/vir_ctx —— 单函数降级上下文、无环回调接口 LowerOps 与纯辅助函数（FVM-3a）
//
// 仅依赖 core/ast.ts、frontend/span.ts、sema/const_eval.ts 与 fv/{types,vir,adt,call_graph}.ts，
// 切断 vir_pat / vir_call 与 vir_lower 间的循环依赖（0 值循环、0 类型循环，E37/E43 合规）。
// ============================================================================

import {
  type Block,
  type Coercion,
  type Expr,
  type FnDecl,
  type Stmt,
  type TypeExpr,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { ConstIntIndex } from "../sema/const_eval.ts";
import {
  type AdtLoweringState,
  FvLowerError,
  type ProgramTypeIndex,
  isVirIntType,
  lowerTypeToVir,
  optionAdtIds,
  sameIntType,
  virTypeEquals,
} from "./adt.ts";
import type { ModuleCallGraphPlan, ModuleFnEntry } from "./call_graph.ts";
import type {
  FunctionVerifyStatus,
  GoalKind,
  InlineRecord,
  TcbEntry,
  VerifyLevel,
} from "./types.ts";
import {
  type RootId,
  type ViewRootTree,
  type VirExpr,
  type VirGoal,
  type VirIntType,
  type VirOptionType,
  type VirParam,
  type VirRootStorage,
  type VirStmt,
  type VirType,
  type VirUfDecl,
  intTypeBounds,
  isMathExpr,
  virExprTy,
} from "./vir.ts";

/** 规约表达式两类分层模式（设计卡 §2.1 / fv_hardening v2.1 组件 1B） */
export type SpecLowerMode = "none" | "runtime_contract" | "math_erased";

/** 规约表达式降级产物：纯表达式 + 短路守卫良定义谓词 wf（无偏函数/溢出条件时为 null） */
export interface LoweredSpecExpr {
  readonly expr: VirExpr;
  readonly wf: VirExpr | null;
}

export interface CalleeVerifyOutcome {
  readonly status: FunctionVerifyStatus;
  readonly level: VerifyLevel;
}

export interface LocalVarEntry {
  readonly virName: string;
  readonly sourceName: string;
  readonly ty: VirType;
  readonly mutable: boolean;
  /** 静态视图根溯源树（非视图类型为 { kind: "none" }） */
  readonly rootTree: ViewRootTree;
  /** 定长数组 [N]T 的底层根标识（仅顶层形参/局部数组绑定非空） */
  readonly arrayRoot?: RootId;
}

export const ROOT_TREE_NONE: ViewRootTree = { kind: "none" };

/** 注入给 vir_pat / vir_call 的单向回调接口（零循环导入） */
export interface LowerOps {
  readonly lowerExpr: (e: Expr, out: VirStmt[], ctx: FnLowerCtx) => VirExpr;
  readonly lowerBlock: (block: Block, out: VirStmt[], ctx: FnLowerCtx) => VirExpr | null;
  readonly lowerStmt: (st: Stmt, out: VirStmt[], ctx: FnLowerCtx) => void;
  readonly lowerSpecExprWithSubst: (
    expr: Expr,
    subst: ReadonlyMap<string, VirExpr> | null,
    oldSubst: ReadonlyMap<string, VirExpr> | null,
    inEnsures: boolean,
    resultVarName: string | null,
    ctx: FnLowerCtx,
    specMode: "runtime_contract" | "math_erased",
    shadowedParamsAtReturn?: ReadonlySet<string> | null,
    specSelfType?: TypeExpr | null,
    resultVarTy?: VirType | null,
    assumeOut?: VirStmt[],
  ) => LoweredSpecExpr;
  readonly emitStructInvariantsForValue: (
    val: VirExpr,
    ty: VirType,
    span: SourceSpan,
    labelPrefix: string,
    mode: "assert" | "assume",
    assumeAfter: boolean,
    out: VirStmt[],
    ctx: FnLowerCtx,
    specWfOnly?: boolean,
  ) => void;
}

export interface FnLowerCtx {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly fnName: string;
  readonly fnEntry: ModuleFnEntry;
  readonly currentFnDecl: FnDecl;
  readonly pairedBpDecl: FnDecl | null;
  readonly selfType: TypeExpr | null;
  readonly level: VerifyLevel;
  readonly targetBits: 32 | 64;
  readonly ptrBytes: 4 | 8;
  readonly constIndex: ConstIntIndex;
  readonly evalConstBigInt: (e: Expr) => bigint | null;
  readonly staticKeys: ReadonlySet<string>;
  readonly constKeys: ReadonlySet<string>;
  readonly typeIndex: ProgramTypeIndex;
  readonly adtState: AdtLoweringState;
  readonly callPlan: ModuleCallGraphPlan;
  readonly calleeOutcomes: ReadonlyMap<string, CalleeVerifyOutcome>;
  readonly ops: LowerOps;

  readonly scopes: Map<string, LocalVarEntry>[];
  readonly nameCounter: Map<string, number>;
  readonly sourceNames: Map<string, string>;
  readonly oldParamNames: Map<string, string>;
  readonly paramEntries: readonly VirParam[];
  readonly retTy: VirType;
  readonly rawRequires: readonly { readonly expr: Expr; readonly span: SourceSpan }[];
  readonly rawEnsures: readonly { readonly expr: Expr; readonly span: SourceSpan }[];
  readonly rawDecreases: readonly Expr[] | null;
  readonly fnDecEntryVars: { readonly name: string; readonly ty: VirType }[];
  readonly tcbEntries: TcbEntry[];
  readonly inlineRecords: InlineRecord[];
  readonly inlineStack: string[];

  /** 底层序列根存储表（切片形参 / 局部或形参定长数组 [N]T） */
  readonly roots: Map<RootId, VirRootStorage>;
  /** 含视图变量的静态根溯源映射（供 loop_cut 在 Havoc 后重注入路径局部区间不变式） */
  readonly viewVarRoots: Map<string, ViewRootTree>;
  /** 表达式实例 -> 静态视图根溯源树（实例级局部状态，零模块全局变量） */
  readonly exprRoots: Map<VirExpr, ViewRootTree>;
  /** Elem_T 协议 Trait 零公理未解释函数声明表 */
  readonly ufDecls: Map<string, VirUfDecl>;
  /** 函数不透明回调形参名集合（TypeFn，仅允许作顶层 @trusted ExprStmt(CallExpr) 被调方） */
  readonly opaqueFnParams: Set<string>;
  /** 入口 mut []T / mut 形参根存储的入前 elemsVar 快照映射（供 ensures old(s[i]) 读取） */
  readonly oldRootElems: Map<RootId, string>;
  /** 契约求值时将 RootId 映射到指定 elemsVar 的代换表（调用摘要 pre/post 区分） */
  specRootSubst: ReadonlyMap<RootId, string> | null;
  /** 规约表达式内 array_select 产生的 S6 元素值域约束收集槽（由调用点路径局部 assume 发射） */
  specElemAssumes: VirExpr[] | null;
  /** 是否正处于 old(...) 内部求值 */
  inOldExpr: boolean;
  /** 内联助手期间收集全部 return 路径的视图根树（校验跨路径同根） */
  readonly inlineRetRootsStack: ViewRootTree[][];
  rootSeq: number;

  goalSeq: number;
  tmpSeq: number;
  usesBitwise: boolean;
  specMode: SpecLowerMode;
  /** 短路守卫良定义条件作用域隔离栈（与 specElemAssumes 职责分离，不混淆） */
  specWfStack: VirExpr[][];
  inEnsures: boolean;
  allowResult: boolean;
  resultVarName: string | null;
  resultVarTy: VirType | null;
  /** 正在降级契约或被调方契约时的形参代入表 */
  substMap: ReadonlyMap<string, VirExpr> | null;
  oldSubstMap: ReadonlyMap<string, VirExpr> | null;
  /** 返回点处被内层块遮蔽的函数形参名集合（D474 失败关闭防线，本单必须保留） */
  shadowedParamsAtReturn: ReadonlySet<string> | null;
  /** 当前有效 Self 类型（进入内联私有方法时可临时切换） */
  activeSelfType: TypeExpr | null;
  /** 契约求值时覆盖当前 Self 类型（例如跨模块/跨类型调用摘要或 struct invariant 求值） */
  specSelfTypeOverride: TypeExpr | null;
  /** 内联私有助手期间的返回类型（用于 inline_scope 内 return 类型转换，不检查外层 ensures） */
  inlineRetTyStack: VirType[];
}

export function isInSpec(ctx: FnLowerCtx): boolean {
  return ctx.specMode !== "none";
}

export function isMathSpec(ctx: FnLowerCtx): boolean {
  return ctx.specMode === "math_erased";
}

export function conjoinVirExprs(items: readonly VirExpr[]): VirExpr | null {
  if (items.length === 0) return null;
  let acc = items[0]!;
  for (let i = 1; i < items.length; i += 1) {
    acc = { kind: "binary", op: "&&", left: acc, right: items[i]!, ty: { kind: "bool" } };
  }
  return acc;
}

export function makeImpliesVir(cond: VirExpr, body: VirExpr): VirExpr {
  return {
    kind: "binary",
    op: "||",
    left: { kind: "unary", op: "!", operand: cond, ty: { kind: "bool" } },
    right: body,
    ty: { kind: "bool" },
  };
}

export function pushSpecWfCond(ctx: FnLowerCtx, cond: VirExpr): void {
  if (ctx.specWfStack.length === 0) return;
  ctx.specWfStack[ctx.specWfStack.length - 1]!.push(cond);
}

/** 在独立帧内降级子表达式并回收该子树的局部 wf 条件（短路与条件分支防泄漏核心原语） */
export function withSpecWfScope<T>(ctx: FnLowerCtx, fn: () => T): { readonly value: T; readonly wf: VirExpr | null } {
  const frame: VirExpr[] = [];
  ctx.specWfStack.push(frame);
  try {
    const value = fn();
    return { value, wf: conjoinVirExprs(frame) };
  } finally {
    ctx.specWfStack.pop();
  }
}

/** 设计卡 FC-9：固定位宽消费点禁止直接接收数学整数表达式 */
export function rejectMathExprForFixedWidth(expr: VirExpr, site: string, span: SourceSpan): void {
  if (isMathExpr(expr)) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `${site} 需要固定位宽值，暂不支持直接传入规约数学整数表达式（请显式调用 .as<U>() 定宽）`,
      span,
    );
  }
}

export function nextGoalId(ctx: FnLowerCtx): string {
  ctx.goalSeq += 1;
  return `${ctx.fnKey}#G${ctx.goalSeq}`;
}

export function freshTmp(ctx: FnLowerCtx, prefix: string): string {
  ctx.tmpSeq += 1;
  return `$${prefix}_${ctx.tmpSeq}`;
}

export function allocVarName(ctx: FnLowerCtx, sourceName: string): string {
  const prev = ctx.nameCounter.get(sourceName) ?? 0;
  ctx.nameCounter.set(sourceName, prev + 1);
  const virName = prev === 0 ? sourceName : `${sourceName}$${prev + 1}`;
  ctx.sourceNames.set(virName, sourceName);
  return virName;
}

export function lookupLocal(ctx: FnLowerCtx, name: string): LocalVarEntry | null {
  for (let i = ctx.scopes.length - 1; i >= 0; i -= 1) {
    const found = ctx.scopes[i]!.get(name);
    if (found !== undefined) return found;
  }
  return null;
}

export function declareLocal(
  ctx: FnLowerCtx,
  sourceName: string,
  ty: VirType,
  mutable: boolean,
  rootTree: ViewRootTree = ROOT_TREE_NONE,
  arrayRoot?: RootId,
): LocalVarEntry {
  const virName = allocVarName(ctx, sourceName);
  const entry: LocalVarEntry = {
    virName,
    sourceName,
    ty,
    mutable,
    rootTree,
    ...(arrayRoot !== undefined ? { arrayRoot } : {}),
  };
  ctx.scopes[ctx.scopes.length - 1]!.set(sourceName, entry);
  if (rootTree.kind !== "none") {
    ctx.viewVarRoots.set(virName, rootTree);
  }
  return entry;
}

export function isizeType(ctx: FnLowerCtx): VirIntType {
  return { kind: "int", signed: true, bits: ctx.targetBits, isPlatform: true };
}

export function getExprRoot(ctx: FnLowerCtx, expr: VirExpr): ViewRootTree {
  return ctx.exprRoots.get(expr) ?? ROOT_TREE_NONE;
}

export function setExprRoot<T extends VirExpr>(ctx: FnLowerCtx, expr: T, tree: ViewRootTree): T {
  if (tree.kind !== "none") {
    ctx.exprRoots.set(expr, tree);
  }
  return expr;
}

export function registerUfDecl(ctx: FnLowerCtx, decl: VirUfDecl): void {
  if (!ctx.ufDecls.has(decl.name)) {
    ctx.ufDecls.set(decl.name, decl);
  }
}

export function makeGoal(
  ctx: FnLowerCtx,
  kind: GoalKind,
  span: SourceSpan,
  label: string,
  expr: VirExpr,
  assumeAfter = true,
): VirGoal {
  return {
    id: nextGoalId(ctx),
    kind,
    span,
    label,
    expr,
    assumeAfter,
  };
}

export function makeRangeGoalExpr(
  op: "+" | "-" | "*",
  left: VirExpr,
  right: VirExpr,
  ty: VirIntType,
): VirExpr {
  const [minV, maxV] = intTypeBounds(ty);
  const mathExpr: VirExpr = {
    kind: "binary",
    op,
    left,
    right,
    ty,
    mathOnly: true,
  };
  const loCheck: VirExpr = {
    kind: "binary",
    op: "<=",
    left: { kind: "math_int", value: minV },
    right: mathExpr,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const hiCheck: VirExpr = {
    kind: "binary",
    op: "<=",
    left: mathExpr,
    right: { kind: "math_int", value: maxV },
    ty: { kind: "bool" },
    mathOnly: true,
  };
  return {
    kind: "binary",
    op: "&&",
    left: loCheck,
    right: hiCheck,
    ty: { kind: "bool" },
  };
}

/** 构造字典序严格递减谓词：dCall <_lex dEntry */
export function makeLexLtExpr(dCall: readonly VirExpr[], dEntry: readonly VirExpr[]): VirExpr {
  if (dCall.length === 0) return { kind: "bool_lit", value: false };
  let acc: VirExpr = { kind: "bool_lit", value: false };
  for (let i = dCall.length - 1; i >= 0; i -= 1) {
    const lt: VirExpr = {
      kind: "binary",
      op: "<",
      left: dCall[i]!,
      right: dEntry[i]!,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    if (i === dCall.length - 1) {
      acc = lt;
    } else {
      const eq: VirExpr = {
        kind: "binary",
        op: "==",
        left: dCall[i]!,
        right: dEntry[i]!,
        ty: { kind: "bool" },
        mathOnly: true,
      };
      acc = {
        kind: "binary",
        op: "||",
        left: lt,
        right: {
          kind: "binary",
          op: "&&",
          left: eq,
          right: acc,
          ty: { kind: "bool" },
        },
        ty: { kind: "bool" },
      };
    }
  }
  return acc;
}

export function coerceExprToType(
  expr: VirExpr,
  toTy: VirType,
  span: SourceSpan,
  ctx?: FnLowerCtx,
): VirExpr {
  if (isMathExpr(expr)) {
    if (ctx !== undefined && isMathSpec(ctx) && (isVirIntType(toTy) || toTy.kind === "math_int")) {
      return expr;
    }
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `规约数学整数表达式不支持隐式转换至目标类型 ${toTy.kind}（请显式调用 .as<U>()）`,
      span,
    );
  }
  const fromTy = virExprTy(expr);
  if (virTypeEquals(fromTy, toTy)) return expr;
  const origRoot = ctx !== undefined ? getExprRoot(ctx, expr) : ROOT_TREE_NONE;
  const withRoot = <T extends VirExpr>(res: T, rt: ViewRootTree = origRoot): T => {
    if (ctx !== undefined && rt.kind !== "none") setExprRoot(ctx, res, rt);
    return res;
  };
  if (isVirIntType(fromTy) && isVirIntType(toTy)) {
    if (sameIntType(fromTy, toTy)) return expr;
    if (expr.kind === "int_lit") {
      return { kind: "int_lit", value: expr.value, ty: toTy };
    }
    return { kind: "cast", operand: expr, fromTy, toTy, ty: toTy };
  }
  // 规范 R02 §1.4：切片单向只读降级 mut []T ⪯ []T（保持底层 ViewSlice(off, len) 与 ViewRootTree 不变）
  if (
    fromTy.kind === "slice" &&
    toTy.kind === "slice" &&
    fromTy.mutable &&
    !toTy.mutable &&
    virTypeEquals(fromTy.elem, toTy.elem)
  ) {
    return withRoot(expr, origRoot);
  }
  // 规范 R02 §1.4：可空协变（如 mut []? T ⪯ []? T）
  if (fromTy.kind === "option" && toTy.kind === "option") {
    const fIds = optionAdtIds(fromTy.inner);
    const tIds = optionAdtIds(toTy.inner);
    const innerExtract: VirExpr = {
      kind: "adt_field",
      adtId: fIds.adtId,
      selectorName: fIds.valSel,
      target: expr,
      ty: fromTy.inner,
    };
    const coercedInner = coerceExprToType(innerExtract, toTy.inner, span, ctx);
    const res: VirExpr = {
      kind: "ite",
      cond: { kind: "adt_is", adtId: fIds.adtId, ctorName: fIds.someCtor, target: expr },
      thenExpr: { kind: "adt_ctor", adtId: tIds.adtId, ctorName: tIds.someCtor, args: [coercedInner], ty: toTy },
      elseExpr: { kind: "adt_ctor", adtId: tIds.adtId, ctorName: tIds.noneCtor, args: [], ty: toTy },
      ty: toTy,
    };
    return withRoot(res, origRoot);
  }
  // 支持 T -> T? 隐式提升（含视图与含视图元组，无损包裹 ViewRootTree）
  if (toTy.kind === "option") {
    const coercedInner = coerceExprToType(expr, toTy.inner, span, ctx);
    const ids = optionAdtIds(toTy.inner);
    const res: VirExpr = {
      kind: "adt_ctor",
      adtId: ids.adtId,
      ctorName: ids.someCtor,
      args: [coercedInner],
      ty: toTy,
    };
    const wrappedRoot: ViewRootTree = origRoot.kind !== "none" ? { kind: "option", inner: origRoot } : ROOT_TREE_NONE;
    return withRoot(res, wrappedRoot);
  }
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法将类型 ${fromTy.kind} 隐式转换至 ${toTy.kind}`, span);
}

/** 设计卡 FC-13：放行 NumWiden / LitWiden / NullLift（透传 ViewRootTree），其余 5 类 Coercion 失败关闭 */
export function applyCoercions(
  expr: VirExpr,
  coercions: readonly Coercion[] | undefined,
  ctx: FnLowerCtx,
  span: SourceSpan,
  isNullLiteral = false,
): VirExpr {
  if (coercions === undefined || coercions.length === 0) return expr;
  const effSelf = ctx.specSelfTypeOverride ?? ctx.selfType;
  let cur = expr;
  let curIsNull = isNullLiteral;

  for (const c of coercions) {
    switch (c.kind) {
      case "NumWiden":
      case "LitWiden": {
        const toTy = lowerTypeToVir(c.to, ctx.adtState, span, effSelf);
        cur = coerceExprToType(cur, toTy, span, ctx);
        curIsNull = false;
        break;
      }
      case "NullLift": {
        const toTy = lowerTypeToVir(c.to, ctx.adtState, span, effSelf);
        if (toTy.kind !== "option") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "NullLift 目标类型非可空 T?", span);
        }
        const optTy: VirOptionType = toTy;
        const ids = optionAdtIds(optTy.inner);
        if (curIsNull) {
          const noneRes: VirExpr = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy };
          cur = setExprRoot(ctx, noneRes, { kind: "option_none" });
          curIsNull = false;
        } else {
          const curRoot = getExprRoot(ctx, cur);
          const innerVal = coerceExprToType(cur, optTy.inner, span, ctx);
          const someRes: VirExpr = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [innerVal], ty: optTy };
          cur = curRoot.kind !== "none" ? setExprRoot(ctx, someRes, { kind: "option", inner: curRoot }) : someRes;
        }
        break;
      }
      case "ResultLift":
      case "ToDyn":
      case "ToHeapDyn":
      case "HeapUnbox":
      case "RcheckGuard":
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 暂不支持隐式转换 \`${c.kind}\``,
          span,
        );
    }
  }
  return cur;
}

/** 构造仅包含函数签名层形参的代入表（保留 D474 遮蔽防线，并透传视图形参的根溯源） */
export function buildSignatureParamSubst(ctx: FnLowerCtx): ReadonlyMap<string, VirExpr> {
  const m = new Map<string, VirExpr>();
  for (const p of ctx.paramEntries) {
    const v: VirExpr = { kind: "var", name: p.name, ty: p.ty };
    const rootTree = ctx.viewVarRoots.get(p.name);
    if (rootTree !== undefined && rootTree.kind !== "none") {
      setExprRoot(ctx, v, rootTree);
    }
    m.set(p.name, v);
  }
  return m;
}

/** 检测在返回点当前词法作用域中被内层块遮蔽的函数形参（D474 失败关闭防线，绝不提前放宽） */
export function collectShadowedParamsAtReturn(ctx: FnLowerCtx): ReadonlySet<string> | null {
  const shadowed = new Set<string>();
  for (const p of ctx.paramEntries) {
    const active = lookupLocal(ctx, p.name);
    if (active !== null && active.virName !== p.name) {
      shadowed.add(p.name);
    }
  }
  return shadowed.size > 0 ? shadowed : null;
}

export function effectiveSelfType(ctx: FnLowerCtx): TypeExpr | null {
  return ctx.specSelfTypeOverride ?? ctx.activeSelfType ?? ctx.selfType;
}

export function exprResultType(e: Expr, ctx: FnLowerCtx): VirType {
  if (e.ty === undefined) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `表达式节点 \`${e.kind}\` 缺少前端类型标注`, e.span);
  }
  return lowerTypeToVir(e.ty, ctx.adtState, e.span, effectiveSelfType(ctx));
}
