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
  type VirExpr,
  type VirGoal,
  type VirIntType,
  type VirOptionType,
  type VirParam,
  type VirStmt,
  type VirType,
  intTypeBounds,
  virExprTy,
} from "./vir.ts";

export interface CalleeVerifyOutcome {
  readonly status: FunctionVerifyStatus;
  readonly level: VerifyLevel;
}

export interface LocalVarEntry {
  readonly virName: string;
  readonly sourceName: string;
  readonly ty: VirType;
  readonly mutable: boolean;
}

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
    shadowedParamsAtReturn?: ReadonlySet<string> | null,
    specSelfType?: TypeExpr | null,
    resultVarTy?: VirType | null,
  ) => VirExpr;
  readonly emitStructInvariantsForValue: (
    val: VirExpr,
    ty: VirType,
    span: SourceSpan,
    labelPrefix: string,
    mode: "assert" | "assume",
    assumeAfter: boolean,
    out: VirStmt[],
    ctx: FnLowerCtx,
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
  readonly fnDecEntryVars: readonly string[];
  readonly tcbEntries: TcbEntry[];
  readonly inlineRecords: InlineRecord[];
  readonly inlineStack: string[];

  goalSeq: number;
  tmpSeq: number;
  usesBitwise: boolean;
  inSpecExpr: boolean;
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
): LocalVarEntry {
  const virName = allocVarName(ctx, sourceName);
  const entry: LocalVarEntry = { virName, sourceName, ty, mutable };
  ctx.scopes[ctx.scopes.length - 1]!.set(sourceName, entry);
  return entry;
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

export function coerceExprToType(expr: VirExpr, toTy: VirType, span: SourceSpan): VirExpr {
  const fromTy = virExprTy(expr);
  if (virTypeEquals(fromTy, toTy)) return expr;
  if (isVirIntType(fromTy) && isVirIntType(toTy)) {
    if (sameIntType(fromTy, toTy)) return expr;
    if (expr.kind === "int_lit") {
      return { kind: "int_lit", value: expr.value, ty: toTy };
    }
    return { kind: "cast", operand: expr, fromTy, toTy, ty: toTy };
  }
  // 支持 T -> T? 隐式提升（容错兜底）
  if (toTy.kind === "option" && virTypeEquals(fromTy, toTy.inner)) {
    const ids = optionAdtIds(toTy.inner);
    return { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [expr], ty: toTy };
  }
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法将类型 ${fromTy.kind} 隐式转换至 ${toTy.kind}`, span);
}

/** 设计卡 FC-11：放行 NumWiden / LitWiden / NullLift，其余 5 类 Coercion 失败关闭 */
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
        cur = coerceExprToType(cur, toTy, span);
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
          cur = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy };
          curIsNull = false;
        } else {
          const innerVal = coerceExprToType(cur, optTy.inner, span);
          cur = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [innerVal], ty: optTy };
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
          `FVM-3a 暂不支持隐式转换 \`${c.kind}\``,
          span,
        );
    }
  }
  return cur;
}

/** 构造仅包含函数签名层形参的代入表（保留 D474 遮蔽防线） */
export function buildSignatureParamSubst(ctx: FnLowerCtx): ReadonlyMap<string, VirExpr> {
  const m = new Map<string, VirExpr>();
  for (const p of ctx.paramEntries) {
    m.set(p.name, { kind: "var", name: p.name, ty: p.ty });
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
