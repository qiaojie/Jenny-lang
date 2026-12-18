// ============================================================================
// backend/c99/emit_expr —— C99 表达式轻量主分派与标量/算术/短路/控制流发射
//
// 职责：emitExpr / emitExprRaw（全部 29 类 Core Expr 主分派）/ emitExprWithArenaParent、
//       标量与字面量、一元/二元/受检算术/比较、??/&&/|| 短路、if/match/catch/?/new 控制流。
// 约束：Layer 10；零转发壳；零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import {
  classifyArenaGetRole,
  isArenaSliceType,
  isArenaStrType,
  type ArenaGetParent,
  type ArenaGetRole,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import type {
  BinaryExpr,
  CatchExpr,
  Expr,
  IdentExpr,
  IfExpr,
  MatchExpr,
  NewExpr,
  Pattern,
  PropagateExpr,
  TypeExpr,
  TypeName,
  TypeQueryExpr,
  UnaryExpr,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { evalSpinGenericCond, isRetainedGenericSpinIf, isViewType, sharedValueType } from "../../sema/predicates.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  C99CodegenCtx,
  unquoteJennyChar,
  unquoteJennyString,
  type EmittedVal,
} from "./context.ts";
import {
  emitArrayLitExpr,
  emitConstructExpr,
  emitFieldExpr,
  emitIndexExpr,
  emitOptChainExpr,
  emitTupleExpr,
} from "./emit_agg.ts";
import {
  intBitWidth,
  isFloatTypeName,
  isIntTypeName,
  isSignedIntName,
} from "./emit_builtin.ts";
import {
  emitCallExpr,
  emitClosureExpr,
  emitNamedFnValue,
  emitUserOperatorCall,
} from "./emit_call.ts";
import {
  applyCoercions,
  coerceValToExpected,
  emitCastExpr,
  emitOwnExpr,
} from "./emit_coerce.ts";
import {
  VOID_TY,
  anchorTempRootIfPlanned,
  condContainsIsTest,
  consumeMatchedScrutineeIfOwned,
  consumeValOwnership,
  emitActiveFnStructInvariantCheck,
  emitArgGcGuards,
  emitScopeExitDrops,
  emitTempDropsSince,
  exprFinalTypeOf,
  exprTypeOf,
  findArenaPlaceChainRoot,
  findVTable,
  flattenAndConjuncts,
  intHelperTag,
  makeVoidVal,
  materializePtr,
  ownTempVal,
  peelExpectedForValue,
  promoteEscapingArenaViewGuards,
  recordBodyExprEmitted,
  resolveShellResultType,
  stripOuterParen,
  unsignedCTypeForWidth,
} from "./emit_common.ts";
import { emitConstValC99 } from "./emit_const.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableNullExpr,
  emitNullableUnwrapExpr,
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  ensureDisplayFn,
  ensureDropFn,
  ensureEqFn,
  ensureFmtDispatchHelpers,
  ensureOrdFn,
  tryFindMonoOperator,
} from "./emit_decl.ts";
import {
  emitArenaPropagatedBorrow,
  emitArenaSafeDirectCheck,
  emitNewArenaExpr,
  emitNewGcExpr,
  emitNewHandleExpr,
  emitNewStackExpr,
  type DomainExprBridge,
} from "./emit_domains.ts";
import {
  emitGcClearRootRef,
  emitGcGuardUpgradeSlot,
  emitGcSafepointAuditForNode,
  emitGcShadowSetSlot,
} from "./emit_gc.ts";
import {
  emitPatternTestAndBind,
  formatCIntConst,
  parseJennyIntLit,
  patternContainsOwn,
  promoteDeferredOwnBinds,
  type DeferredOwnBind,
} from "./emit_pat.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

export function makeDomainExprBridge(): DomainExprBridge {
  return {
    evalExpr: (c, ex, exp) => emitExpr(c, ex, exp),
    consumeOwn: (c, v) => consumeValOwnership(c, v),
    ownTemp: (c, ex, ty, h) => ownTempVal(c, ex, ty, h),
    emitClosure: (c, cl, mode, outer) => emitClosureExpr(c, cl, mode, outer),
    exprTypeOf: (c, ex, fb) => exprTypeOf(c, ex, fb),
    wrapDynPtr: (c, traitName, concreteTy, ptrExpr, span) => {
      const vt = findVTable(c, traitName, concreteTy, span);
      return `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`;
    },
  };
}

/** 带父语境分类的表达式发射：供 ValStmt / VarStmt / CallArg / MethodRecv 唯一消费 core/arena_access.classifyArenaGetRole */
export function emitExprWithArenaParent(
  ctx: C99CodegenCtx,
  e: Expr,
  parent: ArenaGetParent,
  expectedTy?: TypeExpr,
  arenaForceTempGuard?: boolean,
): { readonly val: EmittedVal; readonly arenaRole: ArenaGetRole | null; readonly arenaInPlace: boolean } {
  if (e.ext !== undefined) {
    throw new C99UnsupportedError("EXT_OPAQUE_UNSUPPORTED", `ext(${e.ext})`, "v0.3", `不支持外部不透明表达式（${e.ext}）`, e.span);
  }
  const classified = classifyArenaGetRole(
    parent,
    e,
    (x) => (x.ty !== undefined ? ctx.substType(x.ty) : null),
    (t) => (t !== null ? ctx.resolveType(t) : null),
  );
  if (classified !== null && classified.call.unwrapped) {
    const rawVal = emitArenaPropagatedBorrow(
      ctx,
      classified.call,
      classified.role,
      exprTypeOf(ctx, e, expectedTy),
      makeDomainExprBridge(),
      e.span,
      arenaForceTempGuard,
    );
    const coerced = e.coerce !== undefined && e.coerce.length > 0
      ? applyCoercions(ctx, rawVal, e.coerce, e.span)
      : rawVal;
    const finalVal = anchorTempRootIfPlanned(ctx, e, coerced);
    recordBodyExprEmitted(ctx, e, finalVal, rawVal);
    const isInPlace =
      (classified.role === "local_bind_read" || classified.role === "local_bind_mut") &&
      !isArenaSliceType(classified.call.recvTy, (x) => (x !== null ? ctx.resolveType(x) : null)) &&
      !isArenaStrType(classified.call.recvTy, (x) => (x !== null ? ctx.resolveType(x) : null)) &&
      finalVal.addrExpr !== null &&
      (e.coerce === undefined || e.coerce.length === 0);
    return { val: finalVal, arenaRole: classified.role, arenaInPlace: isInPlace };
  }
  // 调用接收者链或只读实参链（如 p.get_mut()?.sub.bump(4) / s.get_mut()?[0].bump(6)）：下传 arenaForceTempGuard
  const chainForce =
    arenaForceTempGuard !== undefined &&
    (parent.kind === "MethodRecv" || (parent.kind === "CallArg" && parent.mode === null)) &&
    findArenaPlaceChainRoot(ctx, e) !== null
      ? arenaForceTempGuard
      : undefined;
  return { val: emitExpr(ctx, e, expectedTy, false, false, chainForce), arenaRole: classified?.role ?? null, arenaInPlace: false };
}

/** 发射带完整 Coercion 链与 FnShadowPlan.tempRootByExpr 锚定的表达式 */
export function emitExpr(
  ctx: C99CodegenCtx,
  e: Expr,
  expectedTy?: TypeExpr,
  allowReemitExternal = false,
  discardResult = false,
  arenaChainForceTemp?: boolean,
  suppressToDyn = false,
): EmittedVal {
  // FC-5：严禁生成外部不透明节点代码
  if (e.ext !== undefined) {
    throw new C99UnsupportedError("EXT_OPAQUE_UNSUPPORTED", `ext(${e.ext})`, "v0.3", `C99-2a 不支持外部不透明表达式（${e.ext}）`, e.span);
  }
  const fn = ctx.activeFn;
  if (allowReemitExternal && fn !== null) fn.externalExprDepth += 1;
  try {
    const rawVal = emitExprRaw(ctx, e, expectedTy, discardResult, arenaChainForceTemp);
    const skipCoerceOnDiscard =
      discardResult && (e.kind === "IfExpr" || e.kind === "MatchExpr" || e.kind === "CatchExpr" || (e.kind === "SpinExpr" && e.form === "if"));
    const effCoercions = suppressToDyn && e.coerce !== undefined
      ? e.coerce.filter((c) => c.kind !== "ToDyn")
      : e.coerce;
    const finalVal = skipCoerceOnDiscard || effCoercions === undefined || effCoercions.length === 0
      ? rawVal
      : applyCoercions(ctx, rawVal, effCoercions, e.span);
    const anchored = anchorTempRootIfPlanned(ctx, e, finalVal);
    recordBodyExprEmitted(ctx, e, anchored, rawVal);
    return anchored;
  } finally {
    if (allowReemitExternal && fn !== null) fn.externalExprDepth -= 1;
  }
}

/** 表达式核心分发（全部 29 种 Expr 节点穷尽） */
function emitExprRaw(
  ctx: C99CodegenCtx,
  e: Expr,
  expectedTy?: TypeExpr,
  discardResult = false,
  arenaChainForceTemp?: boolean,
): EmittedVal {
  switch (e.kind) {
    case "LiteralExpr":
      return emitLiteralExpr(ctx, e, expectedTy);
    case "InterpStringExpr":
      return emitInterpStringExpr(ctx, e, expectedTy);
    case "IdentExpr":
      return emitIdentExpr(ctx, e, expectedTy);
    case "SelfExpr":
      return emitSelfExpr(ctx, e);
    case "ResultExpr": {
      const retFallback = ctx.activeFn?.retSpec !== null && ctx.activeFn?.retSpec !== undefined
        ? ctx.substType(ctx.activeFn.retSpec.type)
        : undefined;
      const ty = exprTypeOf(ctx, e, expectedTy ?? retFallback);
      return { expr: "__result", ty, tempAliveFlag: null, addrExpr: "&__result", sourceLocalAliveFlag: null };
    }
    case "NullExpr": {
      let ty = exprFinalTypeOf(ctx, e, expectedTy);
      if (ty.kind === "TypeResult") {
        ty = ctx.substType(ty.ok);
      }
      if (ty.kind === "TypeName" && nomName(ty) === "null") {
        if (expectedTy !== undefined) {
          ty = ctx.substType(expectedTy);
          if (ty.kind === "TypeResult") ty = ctx.substType(ty.ok);
        } else {
          throw new C99CodegenError("NULL_UNRESOLVED_TYPE", `null 表达式缺少具体目标可空类型`, e.span);
        }
      }
      const desc = ctx.lowerLayout(ty);
      return { expr: emitNullableNullExpr(ctx, desc), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    case "OldExpr": {
      const snap = ctx.activeFn?.oldSnapshots.get(e);
      if (snap === undefined) {
        throw new C99CodegenError("OLD_SNAPSHOT_MISSING", `未找到 ensures 中 old(...) 的入口快照`, e.span);
      }
      return { expr: snap.varName, ty: snap.ty, tempAliveFlag: null, addrExpr: `&${snap.varName}`, sourceLocalAliveFlag: null };
    }
    case "OwnExpr":
      return emitOwnExpr(ctx, e);
    case "UnaryExpr":
      return emitUnaryExpr(ctx, e);
    case "BinaryExpr":
      return emitBinaryExpr(ctx, e, expectedTy);
    case "IsTestExpr": {
      const scrut = emitExpr(ctx, e.target);
      const mVar = ctx.nextTmp("__is_");
      ctx.emitLine(`bool ${mVar} = true;`);
      ctx.pushScope();
      emitPatternTestAndBind(ctx, e.pattern, scrut.expr, scrut.ty, mVar, { owning: false });
      ctx.popScope();
      const boolTy: TypeName = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span };
      return { expr: mVar, ty: boolTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    case "DivergeExpr": {
      ctx.emitOps.emitDivergeJump(ctx, e.form, e.value, e.label, e.span);
      return makeVoidVal();
    }
    case "FieldExpr":
      return emitFieldExpr(ctx, e, expectedTy, arenaChainForceTemp);
    case "OptChainExpr":
      return emitOptChainExpr(ctx, e);
    case "IndexExpr":
      return emitIndexExpr(ctx, e, arenaChainForceTemp);
    case "CastExpr":
      return emitCastExpr(ctx, e);
    case "TypeQueryExpr":
      return emitTypeQueryExpr(ctx, e);
    case "PropagateExpr":
      return emitPropagateExpr(ctx, e, arenaChainForceTemp);
    case "CatchExpr":
      return emitCatchExpr(ctx, e, discardResult, expectedTy);
    case "IfExpr":
      return emitIfExpr(ctx, e, expectedTy, discardResult);
    case "MatchExpr":
      return emitMatchExpr(ctx, e, expectedTy, discardResult);
    case "ConstructExpr":
      return emitConstructExpr(ctx, e, expectedTy);
    case "ArrayLitExpr":
      return emitArrayLitExpr(ctx, e, expectedTy);
    case "TupleExpr":
      return emitTupleExpr(ctx, e, expectedTy);
    case "NewExpr":
      return emitNewExpr(ctx, e, expectedTy);
    case "ClosureExpr":
      return emitClosureExpr(ctx, e, "stack");
    case "CallExpr":
      return emitCallExpr(ctx, e);
    case "AwaitExpr":
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", "await", "v0.4", "异步 await 留待 v0.4 实现", e.span);
    case "SpinExpr":
      return emitSpinIfExpr(ctx, e, expectedTy, discardResult);
    case "ConstBlockExpr": {
      if (e.constVal === undefined) {
        throw new C99CodegenError("UNFOLDED_CONST_BLOCK", "编译期 const {} 块缺少折叠后的 constVal", e.span);
      }
      return emitConstValC99(ctx, e.constVal, exprTypeOf(ctx, e, expectedTy), e.span);
    }
    case "ErrorExpr":
      throw new C99CodegenError("AST_ERROR_NODE", `AST 含解析错误占位节点 ErrorExpr，拒绝生成代码`, e.span);
  }
}

function emitLiteralExpr(ctx: C99CodegenCtx, e: Extract<Expr, { kind: "LiteralExpr" }>, expectedTy?: TypeExpr): EmittedVal {
  const ty = exprTypeOf(ctx, e, expectedTy);
  if (e.litKind === "bool") {
    return { expr: e.value === "true" ? "true" : "false", ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "char") {
    const cp = unquoteJennyChar(e.value);
    return { expr: `((uint32_t)${cp}u)`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "string") {
    const text = unquoteJennyString(e.value);
    const litExpr = ctx.staticStringExpr(text);
    const tn = ty.kind === "TypeName" ? nomName(ty) : "";
    if (tn === "String") {
      return ownTempVal(ctx, `__jn_str_from_view(${litExpr})`, ty, "slit");
    }
    return { expr: litExpr, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.litKind === "int") {
    const desc = ctx.lowerLayout(ty);
    const val = parseJennyIntLit(e.value);
    return { expr: formatCIntConst(val, desc.cTypeName), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // float
  const desc = ctx.lowerLayout(ty);
  const clean = e.value.replace(/_/g, "").replace(/f(?:32|64)$/, "");
  const suf = desc.cTypeName === "float" ? "f" : "";
  return { expr: `((${desc.cTypeName})${clean}${suf})`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** P-06 v2.2 §3.1.2 #3：插值字符串发射（0 槽退化为静态 literal；≥1 槽写 StringBuf，FmtError 转 FORMAT_ERROR_IN_MEMORY） */
function emitInterpStringExpr(
  ctx: C99CodegenCtx,
  e: Extract<Expr, { kind: "InterpStringExpr" }>,
  expectedTy?: TypeExpr,
): EmittedVal {
  const ty = exprTypeOf(ctx, e, expectedTy);
  const tn = ty.kind === "TypeName" ? nomName(ty) : "";
  if (e.slots.length === 0) {
    const text = e.parts[0] ?? "";
    const litExpr = ctx.staticStringExpr(text);
    if (tn === "String") {
      return ownTempVal(ctx, `__jn_str_from_view(${litExpr})`, ty, "slit");
    }
    return { expr: litExpr, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const { fmtResC } = ensureFmtDispatchHelpers(ctx);
  // ① 第一阶段：按左到右先求值全部插值槽（具名位置借用，右值进语句临时栈帧）
  const evalSlots: { readonly tmpVar: string; readonly dispFn: string; readonly span: SourceSpan }[] = [];
  for (const slot of e.slots) {
    const sv = emitExpr(ctx, slot);
    const sTy = ctx.substType(sv.ty);
    const sDesc = ctx.lowerLayout(sTy);
    const dispFn = ensureDisplayFn(ctx, sTy);
    const sTmp = ctx.nextTmp("__islot_");
    ctx.emitLine(`${sDesc.cTypeName} ${sTmp} = ${sv.expr};`);
    evalSlots.push({ tmpVar: sTmp, dispFn, span: slot.span });
  }
  // ② 第二阶段：构造 StringBuf 并顺序写出
  const sbTy: TypeExpr = { kind: "TypeName", path: ["StringBuf"], segArgs: [[]], span: e.span };
  const sbOwned = ownTempVal(ctx, "__jn_strbuf_new()", sbTy, "isb");
  const sbVar = sbOwned.expr;
  const outVar = ctx.nextTmp("__iout_");
  ctx.emitLine(`jn_dyn_t ${outVar} = { &${sbVar}, &__jn_strbuf_fmtwrite_vt.hdr };`);
  for (let i = 0; i < e.parts.length; i++) {
    const part = e.parts[i]!;
    if (part.length > 0) {
      const litExpr = ctx.staticStringExpr(part);
      ctx.emitLine(`__jn_strbuf_push_str(&${sbVar}, ${litExpr});`);
    }
    if (i < evalSlots.length) {
      const es = evalSlots[i]!;
      const rTmp = ctx.nextTmp("__ires_");
      ctx.emitLine(`${fmtResC} ${rTmp} = ${es.dispFn}(&${es.tmpVar}, &${outVar});`);
      ctx.emitLine(`if (!${emitResultIsOkExpr(rTmp)}) {`);
      ctx.emitLine(`  __jn_fault_recoverable(JN_FAULT_FORMAT_ERROR_IN_MEMORY, "Display.fmt_display returned FmtError in interpolation", ${ctx.siteLit(es.span)});`);
      ctx.emitLine(`}`);
    }
  }
  if (tn === "str") {
    // Temp_stmt：StringBuf 保持 stmt temp 至语句末释放，返回 0 拷贝借用视图 str
    return { expr: `__jn_strbuf_as_str(&${sbVar})`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // 默认 String：解除 StringBuf 清理旗标并执行收缩冻结（关 G-62）
  if (sbOwned.tempAliveFlag !== null) {
    ctx.emitLine(`${sbOwned.tempAliveFlag} = false;`);
  }
  const strTy: TypeExpr = { kind: "TypeName", path: ["String"], segArgs: [[]], span: e.span };
  return ownTempVal(ctx, `__jn_strbuf_into_string(${sbVar})`, strTy, "istr");
}

export function emitIdentExpr(ctx: C99CodegenCtx, e: IdentExpr, expectedTy?: TypeExpr): EmittedVal {
  // 0. D516：携带前端声明身份键 declKey 的标识符已由解析器静态绑定到模块级声明，
  // 严格按声明身份解析顶层常量或顶层具名函数，跳过局部绑定与常量泛型形参；未命中即失败关闭不回退局部
  if (e.declKey !== undefined) {
    const un = unameOfKey(e.declKey);
    const cd = ctx.constDecls.get(un);
    if (cd !== undefined) {
      if (cd.constVal !== undefined) {
        return emitConstValC99(ctx, cd.constVal, cd.type, e.span);
      }
      return emitExpr(ctx, cd.value, cd.type, true);
    }
    const fnDecl = ctx.fns.get(un);
    if (fnDecl !== undefined && fnDecl.body !== null) {
      return emitNamedFnValue(ctx, fnDecl, e, expectedTy);
    }
    throw new C99CodegenError("UNRESOLVED_IDENT", `未解析标识符 \`${e.name}\``, e.span);
  }

  // 1. 局部作用域绑定（若声明类型为 T? 但前端在该控制流分支已窄化为非空 T，同步解包并保留原位 addrExpr）
  const loc = ctx.lookupLocal(e.name);
  if (loc !== null) {
    const baseExpr = loc.passKind === "const_ptr" || loc.passKind === "mut_ptr" ? `(*(${loc.accessExpr}))` : loc.accessExpr;
    const baseAddr = loc.passKind === "const_ptr" || loc.passKind === "mut_ptr" ? loc.accessExpr : `&(${loc.accessExpr})`;
    const locTy = ctx.substType(loc.ty);
    const exprTy = e.ty !== undefined ? ctx.substType(e.ty) : null;
    if (locTy.kind === "TypeNullable" && exprTy !== null && exprTy.kind !== "TypeNullable") {
      const optDesc = ctx.lowerLayout(locTy);
      const innerTy = ctx.substType(locTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const unExpr = emitNullableUnwrapExpr(baseExpr, optDesc);
      const unAddr =
        optDesc.kind === "nullable_tagged"
          ? (!optDesc.nullableInnerIsZst ? `(&((${baseAddr})->val))` : null)
          : (optDesc.niche !== "bool_2" && optDesc.cTypeName === innerDesc.cTypeName ? baseAddr : null);
      return {
        expr: unExpr,
        ty: innerTy,
        tempAliveFlag: null,
        addrExpr: unAddr,
        sourceLocalAliveFlag: loc.aliveFlagExpr,
        sourceLocalGcRootRef: loc.gcRootRef ?? null,
        sourceLocalName: loc.name,
      };
    }
    return {
      expr: baseExpr,
      ty: loc.ty,
      tempAliveFlag: null,
      addrExpr: baseAddr,
      sourceLocalAliveFlag: loc.aliveFlagExpr,
      sourceLocalGcRootRef: loc.gcRootRef ?? null,
      sourceLocalName: loc.name,
    };
  }

  // 1.5. 单态化常量泛型形参（const N: isize 等）
  const constParamVal = ctx.activeFn?.typeEnv.get(e.name);
  if (constParamVal !== undefined && constParamVal.kind === "TypeConstArg") {
    return emitExpr(ctx, constParamVal.expr, exprTypeOf(ctx, e), true);
  }

  // 2. 兜底裸名顶层 const 常量（仅限未盖戳的合成 AST）
  const cd = ctx.constDecls.get(e.name);
  if (cd !== undefined) {
    if (cd.constVal !== undefined) {
      return emitConstValC99(ctx, cd.constVal, cd.type, e.span);
    }
    return emitExpr(ctx, cd.value, cd.type, true);
  }

  throw new C99CodegenError("UNRESOLVED_IDENT", `未解析标识符 \`${e.name}\``, e.span);
}

function emitSelfExpr(ctx: C99CodegenCtx, e: Extract<Expr, { kind: "SelfExpr" }>): EmittedVal {
  const loc = ctx.lookupLocal("self");
  if (loc === null) {
    throw new C99CodegenError("UNRESOLVED_SELF", `当前上下文中无 self 绑定`, e.span);
  }
  if (loc.passKind === "const_ptr" || loc.passKind === "mut_ptr") {
    return {
      expr: `(*(${loc.accessExpr}))`,
      ty: loc.ty,
      tempAliveFlag: null,
      addrExpr: loc.accessExpr,
      sourceLocalAliveFlag: loc.aliveFlagExpr,
      sourceLocalGcRootRef: loc.gcRootRef ?? null,
      sourceLocalName: loc.name,
    };
  }
  return {
    expr: loc.accessExpr,
    ty: loc.ty,
    tempAliveFlag: null,
    addrExpr: `&(${loc.accessExpr})`,
    sourceLocalAliveFlag: loc.aliveFlagExpr,
    sourceLocalGcRootRef: loc.gcRootRef ?? null,
    sourceLocalName: loc.name,
  };
}

function emitUnaryExpr(ctx: C99CodegenCtx, e: UnaryExpr): EmittedVal {
  // D405 / FC-9：用户 @operator 一元重载（`-` / `~`，经 mono.operatorFns 唯一真值分派）
  if (
    (e.op === "-" || e.op === "~") &&
    (e.inst?.opCall !== undefined || (e.operand.ty !== undefined && tryFindMonoOperator(ctx, exprTypeOf(ctx, e.operand), e.op, 1) !== null))
  ) {
    const opVal = emitExpr(ctx, e.operand);
    return emitUserOperatorCall(ctx, e.op, opVal, e.operand, [], [], exprTypeOf(ctx, e), e.inst?.opCall, e.span, e);
  }

  const boolFallback: TypeName = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span };
  const ty = e.op === "!" ? exprTypeOf(ctx, e, boolFallback) : (e.ty !== undefined ? exprTypeOf(ctx, e) : undefined);
  const site = ctx.siteLit(e.span);

  // 常量折叠：负整数字面量（如 `-128` / `-32768` / `-2147483648` / `-9223372036854775808`）直接生成最小负值常量，
  // 避免先按正字面量截断再对 MIN 求负触发误报 INTEGER_OVERFLOW
  if (e.op === "-" && e.operand.kind === "LiteralExpr" && !e.operand.grouped && ty !== undefined) {
    const n = ty.kind === "TypeName" ? nomName(ty) : "i64";
    if (e.operand.litKind === "int" && isSignedIntName(n)) {
      const desc = ctx.lowerLayout(ty);
      const negVal = -parseJennyIntLit(e.operand.value);
      return { expr: formatCIntConst(negVal, desc.cTypeName), ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (e.operand.litKind === "float" && isFloatTypeName(n)) {
      const desc = ctx.lowerLayout(ty);
      const clean = e.operand.value.replace(/_/g, "").replace(/f(?:32|64)$/, "");
      const suf = desc.cTypeName === "float" ? "f" : "";
      return { expr: `((${desc.cTypeName})-${clean}${suf})`, ty, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
  }

  const opVal = emitExpr(ctx, e.operand);

  if (e.op === "!") {
    return { expr: `(!(${opVal.expr}))`, ty: ty ?? boolFallback, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "~") {
    const effTy = ty ?? opVal.ty;
    const desc = ctx.lowerLayout(effTy);
    const n = effTy.kind === "TypeName" ? nomName(effTy) : "i64";
    const uT = unsignedCTypeForWidth(intBitWidth(n, ctx.ptrBytes));
    return { expr: `((${desc.cTypeName})(~((${uT})(${opVal.expr}))))`, ty: effTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "-") {
    const effTy = ty ?? opVal.ty;
    const n = effTy.kind === "TypeName" ? nomName(effTy) : "i64";
    if (isFloatTypeName(n)) {
      return { expr: `(-(${opVal.expr}))`, ty: effTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const desc = ctx.lowerLayout(effTy);
    if (isSignedIntName(n)) {
      const tag = intHelperTag(n, ctx.ptrBytes);
      return { expr: `((${desc.cTypeName})__jn_neg_${tag}((${desc.cTypeName})(${opVal.expr}), ${site}))`, ty: effTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const uT = unsignedCTypeForWidth(intBitWidth(n, ctx.ptrBytes));
    return { expr: `((${desc.cTypeName})((${uT})0 - (${uT})(${opVal.expr})))`, ty: effTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (e.op === "*") {
    const ptrTy = ctx.substType(opVal.ty);
    if (ptrTy.kind === "TypeRef") {
      if (ptrTy.ctor === "heap" || (ptrTy.ctor === "gc" && !ptrTy.params.includes("weak"))) {
        const innerTy = ctx.substType(ptrTy.inner);
        if (innerTy.kind === "TypeFn") {
          const envField = ptrTy.ctor === "gc" ? "gc_env" : "env";
          const fnTmp = ctx.nextTmp("__fdrf_");
          const ptrDesc = ctx.lowerLayout(ptrTy);
          ctx.emitLine(`${ptrDesc.cTypeName} ${fnTmp} = ${opVal.expr};`);
          return {
            expr: `((jn_fn_stack_t){ ${fnTmp}.${envField}, ${fnTmp}.call })`,
            ty: innerTy,
            tempAliveFlag: null,
            addrExpr: null,
            sourceLocalAliveFlag: null,
          };
        }
        const innerDesc = ctx.lowerLayout(innerTy);
        const p = ctx.nextTmp("__drf_");
        ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${opVal.expr});`);
        return { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      }
      if (ptrTy.ctor === "borrow") {
        const innerTy = ctx.substType(ptrTy.inner);
        const innerDesc = ctx.lowerLayout(innerTy);
        const p = ctx.nextTmp("__bdrf_");
        ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${opVal.expr}).ptr);`);
        return { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      }
      if (ptrTy.ctor === "arena") {
        // @safe 直访解引用：按 read_copy 做域校验与活跃可变借用冲突校验
        const aTmp = ctx.nextTmp("__adrf_");
        const aDesc = ctx.lowerLayout(ptrTy);
        ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${opVal.expr};`);
        emitArenaSafeDirectCheck(ctx, aTmp, ptrTy as ArenaRefType, "read_copy", e.span);
        const innerTy = ctx.substType(ptrTy.inner);
        const innerDesc = ctx.lowerLayout(innerTy);
        const p = ctx.nextTmp("__apdrf_");
        ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${aTmp}.obj);`);
        return { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      }
    }
    throw new C99UnsupportedError("DEREF_NON_HEAP", `*(${ptrTy.kind})`, "v0.3", "不支持对该引用类型执行解引用", e.span);
  }
  throw new C99CodegenError("UNKNOWN_UNARY_OP", `未知一元算符：${e.op}`, e.span);
}

/** 二元表达式（严格短路 && / || / ??，检查溢出，支持区间、字符串拼接、结构/枚举比较与 @operator 重载） */
function emitBinaryExpr(ctx: C99CodegenCtx, e: BinaryExpr, expectedTy?: TypeExpr): EmittedVal {
  const isBoolOp =
    e.op === "&&" || e.op === "||" || e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=";
  const boolFallback: TypeName = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span };
  const resTy =
    e.op === "??"
      ? resolveShellResultType(ctx, e, expectedTy)
      : isBoolOp
        ? exprTypeOf(ctx, e, boolFallback)
        : (e.ty !== undefined ? exprTypeOf(ctx, e) : (expectedTy !== undefined ? ctx.substType(expectedTy) : undefined));
  const site = ctx.siteLit(e.span);

  // 1. 逻辑短路 && / ||（若 && 链任一合取项含 IsTestExpr，将其模式绑定作用域延续至所有后续合取项求值）
  if (e.op === "&&" || e.op === "||") {
    const out = ctx.nextTmp("__log_");
    const logResTy = resTy ?? boolFallback;
    if (e.op === "&&" && condContainsIsTest(e)) {
      const parts = flattenAndConjuncts(e);
      ctx.emitLine(`bool ${out} = false;`);
      ctx.pushScope();
      const patDepth = ctx.currentScopeDepth();
      const deferredOwnBinds: DeferredOwnBind[] = [];
      const pendingConsumes: { readonly scrut: EmittedVal; readonly pat: Pattern; readonly astNode: object; readonly span: SourceSpan }[] = [];
      for (let i = 0; i < parts.length; i += 1) {
        const q = parts[i]!;
        const isLast = i === parts.length - 1;
        if (q.kind === "IsTestExpr") {
          const scrut = emitExpr(ctx, q.target);
          const mVar = ctx.nextTmp("__andis_");
          ctx.emitLine(`bool ${mVar} = true;`);
          const hasOwn = patternContainsOwn(q.pattern);
          const deferOwn = hasOwn && !isLast;
          emitPatternTestAndBind(ctx, q.pattern, scrut.expr, scrut.ty, mVar, {
            owning: false,
            deferOwn,
            deferredOwnBinds,
          });
          if (hasOwn) {
            pendingConsumes.push({ scrut, pat: q.pattern, astNode: q, span: q.span });
          }
          ctx.emitLine(`if (${mVar}) {`);
          ctx.activeFn!.indent += 1;
        } else {
          const qMark = ctx.activeFn!.frameSlots.length;
          const cv = emitExpr(ctx, q);
          const cVar = ctx.nextTmp("__andc_");
          ctx.emitLine(`bool ${cVar} = (${stripOuterParen(cv.expr)});`);
          emitTempDropsSince(ctx, qMark);
          ctx.emitLine(`if (${cVar}) {`);
          ctx.activeFn!.indent += 1;
        }
      }
      ctx.emitLine(`${out} = true;`);
      promoteDeferredOwnBinds(ctx, deferredOwnBinds);
      for (const pc of pendingConsumes) {
        consumeMatchedScrutineeIfOwned(ctx, pc.scrut, pc.pat, pc.astNode, pc.span);
      }
      for (let i = 0; i < parts.length; i += 1) {
        ctx.activeFn!.indent -= 1;
        ctx.emitLine(`}`);
      }
      emitScopeExitDrops(ctx, patDepth);
      ctx.popScope();
      return { expr: out, ty: logResTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const lhs = emitExpr(ctx, e.left);
    ctx.emitLine(`bool ${out} = (${lhs.expr});`);
    ctx.emitLine(e.op === "&&" ? `if (${out}) {` : `if (!${out}) {`);
    ctx.activeFn!.indent += 1;
    const mark = ctx.activeFn!.frameSlots.length;
    const rhs = emitExpr(ctx, e.right);
    ctx.emitLine(`${out} = (${rhs.expr});`);
    emitTempDropsSince(ctx, mark);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    return { expr: out, ty: logResTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 2. 空合并 ??（右侧短路，可为 DivergeExpr；若前端将 ToDyn 标在可空左壳上，先按可空解包再对内层原地擦除）
  if (e.op === "??") {
    const coalResTy = resTy ?? exprTypeOf(ctx, e, expectedTy);
    const deferredLeftToDyn =
      e.left.ty !== undefined && ctx.substType(e.left.ty).kind === "TypeNullable" && e.left.coerce !== undefined
        ? e.left.coerce.filter((c) => c.kind === "ToDyn")
        : [];
    const deferLeftToDyn = deferredLeftToDyn.length > 0;
    const lhs = emitExpr(ctx, e.left, undefined, false, false, undefined, deferLeftToDyn);
    const lDesc = ctx.lowerLayout(lhs.ty);
    const isVoid = ctx.isVoidOrNever(coalResTy);
    const dropAct = isVoid ? "none" : ctx.classifyDrop(coalResTy);
    let outExpr = "/*void*/0";
    let outAlive: string | null = null;
    if (!isVoid) {
      if (dropAct !== "none") {
        const slot = ctx.allocFrameSlot("coal", coalResTy, dropAct, true);
        outExpr = slot.accessExpr;
        outAlive = slot.aliveFlagExpr;
      } else {
        const rDesc = ctx.lowerLayout(coalResTy);
        outExpr = ctx.nextTmp("__coal_");
        ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
      }
    }
    const isSome = emitNullableIsSomeExpr(ctx, lhs.expr, lDesc);
    ctx.emitLine(`if (${isSome}) {`);
    ctx.activeFn!.indent += 1;
    if (!isVoid) {
      const inner = emitNullableUnwrapExpr(lhs.expr, lDesc);
      const lhsInnerTy = lhs.ty.kind === "TypeNullable" ? ctx.substType(lhs.ty.inner) : coalResTy;
      const lhsInnerDesc = ctx.lowerLayout(lhsInnerTy);
      let unAddr: string | null = null;
      if (lDesc.kind === "nullable_tagged") {
        unAddr = !lDesc.nullableInnerIsZst && lhs.addrExpr !== null ? `(&((${lhs.addrExpr})->val))` : null;
      } else if (lDesc.niche !== "bool_2" && lhs.addrExpr !== null && lDesc.cTypeName === lhsInnerDesc.cTypeName) {
        unAddr = lhs.addrExpr;
      }
      const unwrappedL: EmittedVal = {
        expr: inner,
        ty: lhsInnerTy,
        tempAliveFlag: lhs.tempAliveFlag,
        addrExpr: unAddr,
        sourceLocalAliveFlag: lhs.sourceLocalAliveFlag,
        sourceLocalGcRootRef: lhs.sourceLocalGcRootRef,
        tempShadowSlotIdx: lhs.tempShadowSlotIdx,
        tempCompRootAliveFlag: lhs.tempCompRootAliveFlag,
        tempCompRootAccessExpr: lhs.tempCompRootAccessExpr,
      };
      const dynAppliedL = deferLeftToDyn ? applyCoercions(ctx, unwrappedL, deferredLeftToDyn, e.left.span) : unwrappedL;
      const coercedL = coerceValToExpected(ctx, dynAppliedL, coalResTy, e.left.span);
      const ownedL = consumeValOwnership(ctx, coercedL);
      ctx.emitLine(`${outExpr} = ${ownedL};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`} else {`);
    ctx.activeFn!.indent += 1;
    const mark = ctx.activeFn!.frameSlots.length;
    const rhs = emitExpr(ctx, e.right, coalResTy);
    if (!isVoid && e.right.kind !== "DivergeExpr") {
      const coercedR = coerceValToExpected(ctx, rhs, coalResTy, e.right.span);
      const ownedR = consumeValOwnership(ctx, coercedR);
      ctx.emitLine(`${outExpr} = ${ownedR};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    if (isVoid || isViewType(ctx.predIndex, ctx.substType(coalResTy)) === "no") {
      emitTempDropsSince(ctx, mark);
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    return { expr: outExpr, ty: coalResTy, tempAliveFlag: outAlive, addrExpr: isVoid ? null : `&(${outExpr})`, sourceLocalAliveFlag: null };
  }

  // 3. 区间 .. / ..=
  if (e.op === ".." || e.op === "..=") {
    const rngResTy = resTy ?? exprTypeOf(ctx, e, expectedTy);
    const lhs = emitExpr(ctx, e.left);
    const rhs = emitExpr(ctx, e.right);
    const desc = ctx.lowerLayout(rngResTy);
    return ownTempVal(ctx, `((${desc.cTypeName}){ ${lhs.expr}, ${rhs.expr} })`, rngResTy, "rng");
  }

  // 4. D405 / FC-9：用户 @operator 二元重载（覆盖 11 算术/位运算 + == + != 取反；排除与 null 判空）
  if (e.op === "==" || e.op === "!=") {
    if (e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr") {
      const hasUserEq =
        e.inst?.opCall !== undefined ||
        (e.left.ty !== undefined && tryFindMonoOperator(ctx, exprTypeOf(ctx, e.left), "==", 2) !== null);
      if (hasUserEq) {
        const lhs = emitExpr(ctx, e.left);
        const rhs = emitExpr(ctx, e.right);
        const eqRes = emitUserOperatorCall(ctx, "==", lhs, e.left, [rhs], [e.right], resTy ?? boolFallback, e.inst?.opCall, e.span, e);
        return e.op === "!=" ? { ...eqRes, expr: `(!(${eqRes.expr}))` } : eqRes;
      }
    }
  } else if (["+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>"].includes(e.op)) {
    const hasUserBin =
      e.inst?.opCall !== undefined ||
      (e.left.ty !== undefined && tryFindMonoOperator(ctx, exprTypeOf(ctx, e.left), e.op, 2) !== null);
    if (hasUserBin) {
      const lhs = emitExpr(ctx, e.left);
      const rhs = emitExpr(ctx, e.right);
      return emitUserOperatorCall(ctx, e.op, lhs, e.left, [rhs], [e.right], resTy ?? lhs.ty, e.inst?.opCall, e.span, e);
    }
  }

  // 4.5. 与 null 字面量的相等/不等比较（覆盖 T? 可空、arena/handle/gc(weak) 内建可空与 C15 失效归一）
  if ((e.op === "==" || e.op === "!=") && (e.left.kind === "NullExpr" || e.right.kind === "NullExpr")) {
    const nonNullExpr = e.left.kind === "NullExpr" ? e.right : e.left;
    const val = emitExpr(ctx, nonNullExpr);
    const vt = ctx.substType(val.ty);
    let isSome: string;
    if (vt.kind === "TypeRef" && vt.ctor === "arena") {
      const aTmp = ctx.nextTmp("__anl_");
      const ad = ctx.lowerLayout(vt);
      ctx.emitLine(`${ad.cTypeName} ${aTmp} = ${val.expr};`);
      isSome = `__jn_arena_ref_is_live(${aTmp}.idx, ${aTmp}.gen)`;
    } else if (vt.kind === "TypeRef" && vt.ctor === "handle") {
      const hTmp = ctx.nextTmp("__hnl_");
      const nullTmp = ctx.nextTmp("__hnz_");
      const tid = Number(ctx.computeTypeId(vt.inner) & 0xffffffffn);
      ctx.emitLine(`jn_handle_t ${hTmp} = ${val.expr}; jn_handle_t ${nullTmp} = JN_HANDLE_NULL;`);
      isSome = `(!__jn_handle_eq_weak(&${hTmp}, &${nullTmp}, (uint32_t)${tid}u))`;
    } else if (vt.kind === "TypeRef" && vt.ctor === "gc" && vt.params.includes("weak")) {
      const wTmp = ctx.nextTmp("__wnl_");
      ctx.emitLine(`jn_gc_weak_ref_t ${wTmp} = ${val.expr};`);
      isSome = `__jn_gc_weak_is_alive(&${wTmp}, ${site})`;
    } else {
      const desc = ctx.lowerLayout(vt);
      isSome = emitNullableIsSomeExpr(ctx, val.expr, desc);
    }
    return {
      expr: e.op === "==" ? `(!(${isSome}))` : `(${isSome})`,
      ty: resTy ?? boolFallback,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  const lhs = emitExpr(ctx, e.left);
  const rhs = emitExpr(ctx, e.right);

  // 5. 字符串拼接 + 与字符串比较
  const lName = lhs.ty.kind === "TypeName" ? nomName(lhs.ty) : "";
  const rName = rhs.ty.kind === "TypeName" ? nomName(rhs.ty) : "";
  if (e.op === "+" && (lName === "String" || lName === "str" || lName === "literal")) {
    const strTy: TypeExpr = resTy ?? { kind: "TypeName", path: ["String"], segArgs: [[]], span: e.span };
    return ownTempVal(ctx, `__jn_str_concat(${lhs.expr}, ${rhs.expr})`, strTy, "scat");
  }

  // 6. 比较运算 == != < <= > >=
  if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
    return emitComparisonOp(ctx, e.op, lhs, rhs, resTy ?? boolFallback, e);
  }

  // 7. 数值算术 / 位运算 / 移位（支持 e.inst?.binop 指定运算宽及类型集泛型形参代换；R04 §5.3 算术溢出检查恒开）
  let instBinop = e.inst?.binop;
  if (instBinop !== undefined) {
    const subB = ctx.substType({ kind: "TypeName", path: [instBinop], segArgs: [[]], span: e.span });
    if (subB.kind === "TypeName") instBinop = nomName(subB);
  }
  const opTypeName = instBinop ?? (isIntTypeName(lName) || isFloatTypeName(lName) ? lName : rName);
  const opTy: TypeName = { kind: "TypeName", path: [opTypeName], segArgs: [[]], span: e.span };
  const valExpr = emitCheckedBinaryOp(ctx, e.op, lhs.expr, rhs.expr, opTypeName, site);
  return { expr: valExpr, ty: opTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** 公共零 UB 数值二元运算发射（同时供 BinaryExpr 与复合赋值 `+=` 等复用；唯一真值源委派至 emit_decl.ts 预置原语） */
export function emitCheckedBinaryOp(
  ctx: C99CodegenCtx,
  op: string,
  lhsExpr: string,
  rhsExpr: string,
  typeName: string,
  site: string,
): string {
  const cT = ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName;

  if (isFloatTypeName(typeName)) {
    const a = ctx.nextTmp("__fa_");
    const b = ctx.nextTmp("__fb_");
    ctx.emitLine(`${cT} ${a} = (${cT})(${lhsExpr}); ${cT} ${b} = (${cT})(${rhsExpr});`);
    if (op === "%") return typeName === "f32" ? `fmodf(${a}, ${b})` : `fmod(${a}, ${b})`;
    return `((${cT})(${a} ${op} ${b}))`;
  }

  const bits = intBitWidth(typeName, ctx.ptrBytes);
  const uT = unsignedCTypeForWidth(bits);
  const tag = intHelperTag(typeName, ctx.ptrBytes);
  const a = ctx.nextTmp("__ia_");
  const b = ctx.nextTmp("__ib_");
  ctx.emitLine(`${cT} ${a} = (${cT})(${lhsExpr});`);

  // 位运算 & | ^ 绝不溢出
  if (op === "&" || op === "|" || op === "^") {
    ctx.emitLine(`${cT} ${b} = (${cT})(${rhsExpr});`);
    return `((${cT})((${uT})${a} ${op} (${uT})${b}))`;
  }

  // 移位 << >>（委派单真值源 __jn_shl_* / __jn_shr_*）
  if (op === "<<" || op === ">>") {
    ctx.emitLine(`int64_t ${b} = (int64_t)(${rhsExpr});`);
    const fn = op === "<<" ? `__jn_shl_${tag}` : `__jn_shr_${tag}`;
    return `((${cT})${fn}(${a}, ${b}, ${site}))`;
  }

  ctx.emitLine(`${cT} ${b} = (${cT})(${rhsExpr});`);
  const helperPrefix =
    op === "+" ? "__jn_add_"
      : op === "-" ? "__jn_sub_"
        : op === "*" ? "__jn_mul_"
          : op === "/" ? "__jn_div_"
            : "__jn_rem_";
  return `((${cT})${helperPrefix}${tag}(${a}, ${b}, ${site}))`;
}

function emitComparisonOp(
  ctx: C99CodegenCtx,
  op: string,
  lhs: EmittedVal,
  rhs: EmittedVal,
  resTy: TypeExpr,
  opExpr?: BinaryExpr,
): EmittedVal {
  let lVal = lhs;
  let rVal = rhs;
  let lTy = ctx.substType(lVal.ty);
  let rTy = ctx.substType(rVal.ty);

  // 若一侧是可空 T? 而另一侧是内层 T（如 `cb == 120` 或 `fpos == 6`），自动将内层侧装箱成 T? 再比较
  if (lTy.kind === "TypeNullable" && rTy.kind !== "TypeNullable") {
    const optDesc = ctx.lowerLayout(lTy);
    const wrapped = emitNullableWrapExpr(rVal.expr, optDesc);
    rVal = { expr: wrapped, ty: lTy, tempAliveFlag: rVal.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
    rTy = lTy;
  } else if (rTy.kind === "TypeNullable" && lTy.kind !== "TypeNullable") {
    const optDesc = ctx.lowerLayout(rTy);
    const wrapped = emitNullableWrapExpr(lVal.expr, optDesc);
    lVal = { expr: wrapped, ty: rTy, tempAliveFlag: lVal.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
    lTy = rTy;
  }

  const lDesc = ctx.lowerLayout(lTy);

  // 标量与裸指针直接 C 比较
  if (lDesc.kind === "scalar" || lDesc.kind === "ptr") {
    return { expr: `((${lVal.expr}) ${op} (${rVal.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // 字符串比较
  if (lDesc.kind === "str") {
    if (op === "==") return { expr: `__jn_str_eq(${lVal.expr}, ${rVal.expr})`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    if (op === "!=") return { expr: `(!__jn_str_eq(${lVal.expr}, ${rVal.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const ordFn = ensureOrdFn(ctx, lTy);
    const pa = materializePtr(ctx, lVal, false);
    const pb = materializePtr(ctx, rVal, false);
    const ord = ctx.nextTmp("__scmp_");
    ctx.emitLine(`uint8_t ${ord} = ${ordFn}(${pa}, ${pb});`);
    return { expr: ordPredicateExpr(ord, op), ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  // 其他复合类型（结构体、枚举、元组、数组、可空、错误）统一走合成 Eq / Ord（若含用户 Eq/Ord 须发 GC 守卫、两阶段升级与 user_op 安全点审计，设计卡 FC-6）
  if (opExpr !== undefined) {
    const cmpReserveGuards = [
      ...emitArgGcGuards(ctx, opExpr.left, lhs),
      ...emitArgGcGuards(ctx, opExpr.right, rhs),
    ];
    const cmpSite = ctx.siteLit(opExpr.span);
    for (const gAccess of cmpReserveGuards) emitGcGuardUpgradeSlot(ctx, gAccess, cmpSite);
    emitGcSafepointAuditForNode(ctx, opExpr, "user_op", cmpSite, true);
  }
  const pa = materializePtr(ctx, lVal, false);
  const pb = materializePtr(ctx, rTy.kind === lTy.kind ? rVal : { ...rVal, ty: lTy }, false);
  if (op === "==" || op === "!=") {
    const eqFn = ensureEqFn(ctx, lTy);
    const e = `${eqFn}(${pa}, ${pb})`;
    return { expr: op === "==" ? e : `(!(${e}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const ordFn = ensureOrdFn(ctx, lTy);
  const ord = ctx.nextTmp("__cmp_");
  ctx.emitLine(`uint8_t ${ord} = ${ordFn}(${pa}, ${pb});`);
  return { expr: ordPredicateExpr(ord, op), ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

function ordPredicateExpr(ordVar: string, op: string): string {
  if (op === "<") return `(${ordVar} == 0u)`;
  if (op === "<=") return `(${ordVar} != 2u)`;
  if (op === ">") return `(${ordVar} == 2u)`;
  return `(${ordVar} != 0u)`;
}

function emitTypeQueryExpr(ctx: C99CodegenCtx, e: TypeQueryExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  if (e.op === "typeid") {
    const tid = ctx.computeTypeId(e.targetType);
    return { expr: `0x${tid.toString(16).padStart(16, "0")}ULL`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const l = ctx.evalConcreteLayout(e.targetType);
  const num = e.op === "sizeof" ? l.size : l.align;
  return { expr: `((jn_usize_t)${num}u)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** `expr?` 错误/可空早退传播（执行全部当前活跃帧槽的 LIFO 清理后返回错误/null；非临时左值走原地位置投影不误消费，设计卡 FC-4/FC-5） */
function emitPropagateExpr(ctx: C99CodegenCtx, e: PropagateExpr, arenaChainForceTemp?: boolean): EmittedVal {
  // 若直接对 arena get()/get_mut() 解包且未被外层 emitExprWithArenaParent 拦截，按 Other 语境委派统一原语
  const arenaClassified = classifyArenaGetRole(
    { kind: "Other" },
    e,
    (x) => (x.ty !== undefined ? ctx.substType(x.ty) : null),
    (t) => (t !== null ? ctx.resolveType(t) : null),
  );
  if (arenaClassified !== null && arenaClassified.call.unwrapped) {
    return emitArenaPropagatedBorrow(
      ctx,
      arenaClassified.call,
      arenaClassified.role,
      exprTypeOf(ctx, e),
      makeDomainExprBridge(),
      e.span,
      arenaChainForceTemp,
    );
  }

  const inner = emitExpr(ctx, e.inner);
  const innerTy = ctx.substType(inner.ty);
  const resTy = exprTypeOf(ctx, e);
  const fn = ctx.activeFn!;

  if (innerTy.kind === "TypeResult") {
    const iDesc = ctx.lowerLayout(innerTy);
    const fnRetDesc = fn.retAbi.layout;
    ctx.emitLine(`if (!${emitResultIsOkExpr(inner.expr)}) {`);
    ctx.activeFn!.indent += 1;
    const errVar = ctx.nextTmp("__prop_err_");
    ctx.emitLine(`jn_error_t ${errVar} = ${emitResultExtractErrExpr(inner.expr, iDesc)};`);
    if (inner.tempAliveFlag !== null) {
      if (inner.tempCompRootAliveFlag !== null && inner.tempCompRootAliveFlag !== undefined && inner.tempCompRootAccessExpr !== null && inner.tempCompRootAccessExpr !== undefined) {
        ctx.emitLine(`if (${inner.tempCompRootAliveFlag}) { ${inner.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${inner.tempCompRootAccessExpr}); }`);
      }
      ctx.emitLine(`${inner.tempAliveFlag} = false;`);
      if (inner.tempShadowSlotIdx !== null && inner.tempShadowSlotIdx !== undefined) {
        emitGcShadowSetSlot(ctx, inner.tempShadowSlotIdx, "NULL", ctx.siteLit(e.span));
      }
    } else if (inner.sourceLocalAliveFlag !== null) {
      ctx.emitLine(`${inner.sourceLocalAliveFlag} = false;`);
      if (inner.sourceLocalGcRootRef !== null && inner.sourceLocalGcRootRef !== undefined) {
        emitGcClearRootRef(ctx, inner.sourceLocalGcRootRef, ctx.siteLit(e.span));
      }
    }
    const hoisted = fn.hoistedYBody ?? null;
    if (hoisted !== null) {
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      if (hoisted.outerIsTestFn) {
        ctx.emitLine(`__jn_err_drop(${errVar});`);
        if (hoisted.outFailPtrExpr !== null) {
          ctx.emitLine(`if (${hoisted.outFailPtrExpr} != NULL) { *(${hoisted.outFailPtrExpr}) = "propagated Result error in test"; }`);
        }
      } else if (hoisted.retSlotPtrExpr !== null) {
        ctx.emitLine(`*(${hoisted.retSlotPtrExpr}) = ${emitResultErrExpr(errVar, hoisted.outerRetAbi.layout!)};`);
      }
      ctx.emitLine(`return 2;`);
    } else {
      emitActiveFnStructInvariantCheck(ctx, "raise");
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      if (fn.isTestFn) {
        ctx.emitLine(`__jn_err_drop(${errVar});`);
        ctx.emitLine(`if (out_fail != NULL) { *out_fail = "propagated Result error in test"; }`);
        ctx.emitLine(`return false;`);
      } else {
        ctx.emitLine(`return ${emitResultErrExpr(errVar, fnRetDesc!)};`);
      }
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    if (ctx.isVoidOrNever(resTy)) {
      if (inner.tempAliveFlag !== null) ctx.emitLine(`${inner.tempAliveFlag} = false;`);
      else if (inner.sourceLocalAliveFlag !== null && sharedValueType(ctx.predIndex, innerTy) !== "yes") {
        ctx.emitLine(`${inner.sourceLocalAliveFlag} = false;`);
        if (inner.sourceLocalGcRootRef !== null && inner.sourceLocalGcRootRef !== undefined) {
          emitGcClearRootRef(ctx, inner.sourceLocalGcRootRef, ctx.siteLit(e.span));
        }
      }
      return makeVoidVal();
    }
    const okExpr = emitResultExtractOkExpr(inner.expr, iDesc);
    // 设计卡 FC-4（对齐 jrt unwrapLoc）：非临时左值返回原地位置投影视图，保留 sourceLocalAliveFlag 与 sourceLocalGcRootRef
    if (inner.tempAliveFlag === null) {
      const okAddrExpr = !iDesc.resultOkIsVoidOrZst && inner.addrExpr !== null
        ? `(&((${inner.addrExpr})->u.ok))`
        : null;
      return {
        expr: okExpr,
        ty: resTy,
        tempAliveFlag: null,
        addrExpr: okAddrExpr,
        sourceLocalAliveFlag: inner.sourceLocalAliveFlag,
        sourceLocalGcRootRef: inner.sourceLocalGcRootRef,
        sourceLocalName: inner.sourceLocalName,
      };
    }
    const ownedOk = consumeValOwnership(ctx, {
      expr: okExpr,
      ty: resTy,
      tempAliveFlag: inner.tempAliveFlag,
      addrExpr: null,
      sourceLocalAliveFlag: inner.sourceLocalAliveFlag,
      sourceLocalGcRootRef: inner.sourceLocalGcRootRef,
      tempShadowSlotIdx: inner.tempShadowSlotIdx,
      tempCompRootAliveFlag: inner.tempCompRootAliveFlag,
      tempCompRootAccessExpr: inner.tempCompRootAccessExpr,
    });
    return ownTempVal(ctx, ownedOk, resTy, "prok");
  }

  if (innerTy.kind === "TypeNullable") {
    const iDesc = ctx.lowerLayout(innerTy);
    const fnRetDesc = fn.retAbi.layout!;
    ctx.emitLine(`if (!${emitNullableIsSomeExpr(ctx, inner.expr, iDesc)}) {`);
    ctx.activeFn!.indent += 1;
    if (inner.tempAliveFlag !== null) {
      if (inner.tempCompRootAliveFlag !== null && inner.tempCompRootAliveFlag !== undefined && inner.tempCompRootAccessExpr !== null && inner.tempCompRootAccessExpr !== undefined) {
        ctx.emitLine(`if (${inner.tempCompRootAliveFlag}) { ${inner.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${inner.tempCompRootAccessExpr}); }`);
      }
      ctx.emitLine(`${inner.tempAliveFlag} = false;`);
      if (inner.tempShadowSlotIdx !== null && inner.tempShadowSlotIdx !== undefined) {
        emitGcShadowSetSlot(ctx, inner.tempShadowSlotIdx, "NULL", ctx.siteLit(e.span));
      }
    }
    const hoistedNull = fn.hoistedYBody ?? null;
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    if (hoistedNull !== null) {
      if (hoistedNull.outerIsTestFn) {
        if (hoistedNull.outFailPtrExpr !== null) {
          ctx.emitLine(`if (${hoistedNull.outFailPtrExpr} != NULL) { *(${hoistedNull.outFailPtrExpr}) = "propagated null in test"; }`);
        }
      } else if (hoistedNull.retSlotPtrExpr !== null) {
        if (hoistedNull.outerRetAbi.isResult) {
          const okTy = hoistedNull.outerRetSpec !== null ? ctx.substType(hoistedNull.outerRetSpec.type) : null;
          if (okTy === null || okTy.kind !== "TypeNullable") {
            throw new C99CodegenError(
              "PROPAGATE_NULL_RET_MISMATCH",
              `\`?\` 可空早退传播要求函数返回 T? 或 T? ! E`,
              e.span,
            );
          }
          const okNullExpr = emitNullableNullExpr(ctx, ctx.lowerLayout(okTy));
          ctx.emitLine(`*(${hoistedNull.retSlotPtrExpr}) = ${emitResultOkExpr(okNullExpr, hoistedNull.outerRetAbi.layout!)};`);
        } else {
          ctx.emitLine(`*(${hoistedNull.retSlotPtrExpr}) = ${emitNullableNullExpr(ctx, hoistedNull.outerRetAbi.layout!)};`);
        }
      }
      ctx.emitLine(`return 2;`);
    } else if (fn.isTestFn) {
      ctx.emitLine(`if (out_fail != NULL) { *out_fail = "propagated null in test"; }`);
      ctx.emitLine(`return false;`);
    } else if (fn.retAbi.isResult) {
      const okTy = fn.retSpec !== null ? ctx.substType(fn.retSpec.type) : null;
      if (okTy === null || okTy.kind !== "TypeNullable") {
        throw new C99CodegenError(
          "PROPAGATE_NULL_RET_MISMATCH",
          `\`?\` 可空早退传播要求函数返回 T? 或 T? ! E`,
          e.span,
        );
      }
      const okNullExpr = emitNullableNullExpr(ctx, ctx.lowerLayout(okTy));
      ctx.emitLine(`return ${emitResultOkExpr(okNullExpr, fnRetDesc)};`);
    } else {
      ctx.emitLine(`return ${emitNullableNullExpr(ctx, fnRetDesc)};`);
    }
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    const un = emitNullableUnwrapExpr(inner.expr, iDesc);
    // 设计卡 FC-4：非临时左值返回原地位置投影视图（bool_2 空位指针类型异构禁取址，其余同 C 型空位可透传）
    if (inner.tempAliveFlag === null) {
      const resDesc = ctx.lowerLayout(resTy);
      let unAddrExpr: string | null = null;
      if (iDesc.kind === "nullable_tagged") {
        unAddrExpr = !iDesc.nullableInnerIsZst && inner.addrExpr !== null
          ? `(&((${inner.addrExpr})->val))`
          : null;
      } else if (iDesc.niche !== "bool_2" && inner.addrExpr !== null && iDesc.cTypeName === resDesc.cTypeName) {
        unAddrExpr = inner.addrExpr;
      }
      return {
        expr: un,
        ty: resTy,
        tempAliveFlag: null,
        addrExpr: unAddrExpr,
        sourceLocalAliveFlag: inner.sourceLocalAliveFlag,
        sourceLocalGcRootRef: inner.sourceLocalGcRootRef,
        sourceLocalName: inner.sourceLocalName,
      };
    }
    const ownedUn = consumeValOwnership(ctx, {
      expr: un,
      ty: resTy,
      tempAliveFlag: inner.tempAliveFlag,
      addrExpr: null,
      sourceLocalAliveFlag: inner.sourceLocalAliveFlag,
      sourceLocalGcRootRef: inner.sourceLocalGcRootRef,
      tempShadowSlotIdx: inner.tempShadowSlotIdx,
      tempCompRootAliveFlag: inner.tempCompRootAliveFlag,
      tempCompRootAccessExpr: inner.tempCompRootAccessExpr,
    });
    return ownTempVal(ctx, ownedUn, resTy, "prsm");
  }

  throw new C99CodegenError("PROPAGATE_BAD_TYPE", `\`?\` 操作数既非 Result 也非可空类型`, e.span);
}

/** `expr catch [err] body`（支持 discardResult 丢弃位防 UAF 且区分 valueIsVoid 防临时 Result 泄漏，设计卡 FC-6/FC-12） */
function emitCatchExpr(ctx: C99CodegenCtx, e: CatchExpr, discardResult = false, expectedTy?: TypeExpr): EmittedVal {
  const deferredInnerToDyn =
    e.inner.ty !== undefined && ctx.substType(e.inner.ty).kind === "TypeResult" && e.inner.coerce !== undefined
      ? e.inner.coerce.filter((c) => c.kind === "ToDyn")
      : [];
  const deferInnerToDyn = deferredInnerToDyn.length > 0;
  const inner = emitExpr(ctx, e.inner, undefined, false, false, undefined, deferInnerToDyn);
  const iDesc = ctx.lowerLayout(inner.ty);
  const resTy = resolveShellResultType(ctx, e, expectedTy);
  const valueIsVoid = ctx.isVoidOrNever(resTy);
  const skipResult = discardResult || valueIsVoid;
  const dropAct = skipResult ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!skipResult) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("cat", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__cat_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  ctx.emitLine(`if (${emitResultIsOkExpr(inner.expr)}) {`);
  ctx.activeFn!.indent += 1;
  if (!skipResult) {
    const okVal = emitResultExtractOkExpr(inner.expr, iDesc);
    const innerOkTy = inner.ty.kind === "TypeResult" ? ctx.substType(inner.ty.ok) : resTy;
    const okAddrExpr = !iDesc.resultOkIsVoidOrZst && inner.addrExpr !== null ? `(&((${inner.addrExpr})->u.ok))` : null;
    const rawOk: EmittedVal = {
      expr: okVal,
      ty: innerOkTy,
      tempAliveFlag: inner.tempAliveFlag,
      addrExpr: okAddrExpr,
      sourceLocalAliveFlag: inner.sourceLocalAliveFlag,
      sourceLocalGcRootRef: inner.sourceLocalGcRootRef,
      tempShadowSlotIdx: inner.tempShadowSlotIdx,
      tempCompRootAliveFlag: inner.tempCompRootAliveFlag,
      tempCompRootAccessExpr: inner.tempCompRootAccessExpr,
    };
    const dynAppliedOk = deferInnerToDyn ? applyCoercions(ctx, rawOk, deferredInnerToDyn, e.inner.span) : rawOk;
    const coercedOk = coerceValToExpected(ctx, dynAppliedOk, resTy, e.inner.span);
    const ownedOk = consumeValOwnership(ctx, coercedOk);
    ctx.emitLine(`${outExpr} = ${ownedOk};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  } else if (valueIsVoid) {
    if (inner.tempAliveFlag !== null) {
      ctx.emitLine(`${inner.tempAliveFlag} = false;`);
    } else if (inner.sourceLocalAliveFlag !== null && sharedValueType(ctx.predIndex, inner.ty) !== "yes") {
      ctx.emitLine(`${inner.sourceLocalAliveFlag} = false;`);
      if (inner.sourceLocalGcRootRef !== null && inner.sourceLocalGcRootRef !== undefined) {
        emitGcClearRootRef(ctx, inner.sourceLocalGcRootRef, ctx.siteLit(e.span));
      }
    }
  }
  // 注：discardResult && !valueIsVoid 时不动 inner，让临时 Result 由语句末 emitTempDropsSince 释放 Ok 载荷，活局部保持存活
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`} else {`);
  ctx.activeFn!.indent += 1;
  ctx.pushScope();
  const scopeDepth = ctx.currentScopeDepth();
  const errVal = emitResultExtractErrExpr(inner.expr, iDesc);
  if (inner.tempAliveFlag !== null) {
    if (inner.tempCompRootAliveFlag !== null && inner.tempCompRootAliveFlag !== undefined && inner.tempCompRootAccessExpr !== null && inner.tempCompRootAccessExpr !== undefined) {
      ctx.emitLine(`if (${inner.tempCompRootAliveFlag}) { ${inner.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${inner.tempCompRootAccessExpr}); }`);
    }
    ctx.emitLine(`${inner.tempAliveFlag} = false;`);
  } else if (inner.sourceLocalAliveFlag !== null && sharedValueType(ctx.predIndex, inner.ty) !== "yes") {
    ctx.emitLine(`${inner.sourceLocalAliveFlag} = false;`);
    if (inner.sourceLocalGcRootRef !== null && inner.sourceLocalGcRootRef !== undefined) {
      emitGcClearRootRef(ctx, inner.sourceLocalGcRootRef, ctx.siteLit(e.span));
    }
  }
  const errTy: TypeExpr = e.binderTy !== undefined ? ctx.substType(e.binderTy) : { kind: "TypeName", path: ["AnyError"], segArgs: [[]], span: e.span };
  const errSlot = ctx.allocFrameSlot(e.binder ?? "_cerr", errTy, "runtime_release", false);
  ctx.emitLine(`${errSlot.accessExpr} = ${errVal};`);
  ctx.emitLine(`${errSlot.aliveFlagExpr} = true;`);
  if (e.binder !== null) {
    ctx.registerLocal({
      name: e.binder,
      cName: errSlot.fieldName,
      accessExpr: errSlot.accessExpr,
      aliveFlagExpr: errSlot.aliveFlagExpr,
      ty: errTy,
      layout: errSlot.layout,
      passKind: "value",
      dropAction: "runtime_release",
      isBorrowBinding: false,
      scopeDepth,
    });
  }
  const bodyGuardMark = ctx.activeFn!.frameSlots.length;
  const bodyVal = e.body.kind === "Block"
    ? ctx.emitOps.emitBlock(ctx, e.body, skipResult ? undefined : resTy, discardResult)
    : emitExpr(ctx, e.body, skipResult ? undefined : resTy, false, discardResult);
  if (!skipResult && !ctx.isVoidOrNever(bodyVal.ty)) {
    promoteEscapingArenaViewGuards(ctx, bodyGuardMark, scopeDepth, resTy);
    const coercedBody = coerceValToExpected(ctx, bodyVal, resTy, e.body.span);
    const owned = consumeValOwnership(ctx, coercedBody);
    ctx.emitLine(`${outExpr} = ${owned};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  }
  emitScopeExitDrops(ctx, scopeDepth);
  ctx.popScope();
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);

  if (skipResult) return makeVoidVal();
  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/**
 * S3-Spin-2（R19 §2.7 / 设计卡 FC-9 / step0_notes #7）：
 * C99 单态化阶段在当前具体 `typeEnv` 下编译期折叠普通泛型 `@spin if T is <Pred>`：
 * - 不生成任何 C `if` 分支语句，未命中死分支零生成（零临时变量、零符号引用、零 drop）；
 * - 复用 `emitIfExpr` 同款结果槽 / `alive` 标记 / `coerceValToExpected` / `consumeValOwnership` / `emitBlock` 作用域清理协议，
 *   确保值位 `own x`、临时值托管与作用域退出析构与 `IfExpr` 严格等价；
 * - 若当前类型环境无法求值谓词条件（`evalSpinGenericCond === null`），抛 `C99CodegenError` 失败关闭。
 */
function emitSpinIfExpr(
  ctx: C99CodegenCtx,
  e: Extract<Expr, { kind: "SpinExpr" }>,
  expectedTy?: TypeExpr,
  discardResult = false,
): EmittedVal {
  if (!isRetainedGenericSpinIf(e)) {
    throw new C99UnsupportedError("C99_UNSUPPORTED_EXPR", `@spin ${e.form}`, "v0.3", `编译期 @spin ${e.form} 表达式暂不支持 C99 生成`, e.span);
  }
  const branchVal = evalSpinGenericCond(e.cond!, ctx.currentTypeEnv(), ctx.predIndex);
  if (branchVal === null) {
    throw new C99CodegenError("SPIN_PRED_UNRESOLVED", `C99 单态化阶段无法求值 \`@spin if\` 泛型谓词条件`, e.span);
  }
  const resTy = resolveShellResultType(ctx, e, expectedTy);
  const isVoid = discardResult || ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  const emitChosenBlock = (blk: Extract<Expr, { kind: "SpinExpr" }>["then"]): EmittedVal => {
    if (isVoid) {
      ctx.emitOps.emitBlock(ctx, blk, undefined, discardResult);
      return makeVoidVal();
    }
    let outExpr = "/*void*/0";
    let outAlive: string | null = null;
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("spv", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__spv_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
    const bv = ctx.emitOps.emitBlock(ctx, blk, resTy, false);
    if (!ctx.isVoidOrNever(bv.ty)) {
      const coerced = coerceValToExpected(ctx, bv, resTy, blk.span);
      const owned = consumeValOwnership(ctx, coerced);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: `&(${outExpr})`, sourceLocalAliveFlag: null };
  };

  if (branchVal) {
    return emitChosenBlock(e.then);
  }
  if (e.elseBranch === null) {
    return makeVoidVal();
  }
  if (e.elseBranch.kind === "SpinExpr") {
    return emitSpinIfExpr(ctx, e.elseBranch, expectedTy, discardResult);
  }
  return emitChosenBlock(e.elseBranch);
}

/** `if cond { ... } [else ...]`（含顶层 `if x is Pattern`、discardResult 递归透传与逃逸视图守卫提升，设计卡 FC-6/FC-12） */
function emitIfExpr(ctx: C99CodegenCtx, e: IfExpr, expectedTy?: TypeExpr, discardResult = false): EmittedVal {
  const resTy = resolveShellResultType(ctx, e, expectedTy);
  const isVoid = discardResult || ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!isVoid) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("ifv", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__ifv_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  // 条件窄化：支持顶层 `x is P` 与任意 `&&` 链 `a && x is P(own v) && pred(v)`（严格短路、零 AST 浅拷贝）
  if (condContainsIsTest(e.cond)) {
    const parts = flattenAndConjuncts(e.cond);
    const condOkVar = ctx.nextTmp("__ifok_");
    ctx.emitLine(`bool ${condOkVar} = false;`);
    ctx.pushScope();
    const patDepth = ctx.currentScopeDepth();
    const deferredOwnBinds: DeferredOwnBind[] = [];
    const pendingConsumes: { readonly scrut: EmittedVal; readonly pat: Pattern; readonly astNode: object; readonly span: SourceSpan }[] = [];

    for (let i = 0; i < parts.length; i += 1) {
      const q = parts[i]!;
      const isLast = i === parts.length - 1;
      if (q.kind === "IsTestExpr") {
        const scrut = emitExpr(ctx, q.target);
        const mVar = ctx.nextTmp("__ifis_");
        ctx.emitLine(`bool ${mVar} = true;`);
        const hasOwn = patternContainsOwn(q.pattern);
        const deferOwn = hasOwn && !isLast;
        emitPatternTestAndBind(ctx, q.pattern, scrut.expr, scrut.ty, mVar, {
          owning: false,
          deferOwn,
          deferredOwnBinds,
        });
        if (hasOwn) {
          pendingConsumes.push({ scrut, pat: q.pattern, astNode: q, span: q.span });
        }
        ctx.emitLine(`if (${mVar}) {`);
        ctx.activeFn!.indent += 1;
      } else {
        const qMark = ctx.activeFn!.frameSlots.length;
        const cv = emitExpr(ctx, q);
        const cVar = ctx.nextTmp("__ifc_");
        ctx.emitLine(`bool ${cVar} = (${stripOuterParen(cv.expr)});`);
        emitTempDropsSince(ctx, qMark);
        ctx.emitLine(`if (${cVar}) {`);
        ctx.activeFn!.indent += 1;
      }
    }

    ctx.emitLine(`${condOkVar} = true;`);
    promoteDeferredOwnBinds(ctx, deferredOwnBinds);
    for (const pc of pendingConsumes) {
      consumeMatchedScrutineeIfOwned(ctx, pc.scrut, pc.pat, pc.astNode, pc.span);
    }
    const patThenMark = ctx.activeFn!.frameSlots.length;
    const tv = ctx.emitOps.emitBlock(ctx, e.then, isVoid ? undefined : resTy, discardResult);
    if (!isVoid && !ctx.isVoidOrNever(tv.ty)) {
      // step0_notes P0-8 第 4 提升点：emitBlock 将守卫提至 patDepth，此处再提至 patDepth - 1，防 patDepth 退栈提前释放
      promoteEscapingArenaViewGuards(ctx, patThenMark, patDepth, resTy);
      const coercedTv = coerceValToExpected(ctx, tv, resTy, e.then.span);
      const owned = consumeValOwnership(ctx, coercedTv);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }

    for (let i = 0; i < parts.length; i += 1) {
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    emitScopeExitDrops(ctx, patDepth);
    ctx.popScope();

    if (e.elseBranch !== null) {
      ctx.emitLine(`if (!${condOkVar}) {`);
      ctx.activeFn!.indent += 1;
      const ev = e.elseBranch.kind === "Block"
        ? ctx.emitOps.emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult)
        : emitIfExpr(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult);
      if (!isVoid && !ctx.isVoidOrNever(ev.ty)) {
        const coercedEv = coerceValToExpected(ctx, ev, resTy, e.elseBranch.span);
        const owned = consumeValOwnership(ctx, coercedEv);
        ctx.emitLine(`${outExpr} = ${owned};`);
        if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
      }
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    if (isVoid) return makeVoidVal();
    return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: `&(${outExpr})`, sourceLocalAliveFlag: null };
  }

  const cond = emitExpr(ctx, e.cond);
  ctx.emitLine(`if (${stripOuterParen(cond.expr)}) {`);
  ctx.activeFn!.indent += 1;
  const tv = ctx.emitOps.emitBlock(ctx, e.then, isVoid ? undefined : resTy, discardResult);
  if (!isVoid && !ctx.isVoidOrNever(tv.ty)) {
    const coercedTv = coerceValToExpected(ctx, tv, resTy, e.then.span);
    const owned = consumeValOwnership(ctx, coercedTv);
    ctx.emitLine(`${outExpr} = ${owned};`);
    if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
  }
  ctx.activeFn!.indent -= 1;
  if (e.elseBranch !== null) {
    ctx.emitLine(`} else {`);
    ctx.activeFn!.indent += 1;
    const ev = e.elseBranch.kind === "Block"
      ? ctx.emitOps.emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult)
      : emitIfExpr(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult);
    if (!isVoid && !ctx.isVoidOrNever(ev.ty)) {
      const coercedEv = coerceValToExpected(ctx, ev, resTy, e.elseBranch.span);
      const owned = consumeValOwnership(ctx, coercedEv);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    ctx.activeFn!.indent -= 1;
  }
  ctx.emitLine(`}`);
  if (isVoid) return makeVoidVal();
  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/** `match scrut { pat [if guard] -> body, ... }`（支持 discardResult 递归透传与逃逸视图守卫提升，设计卡 FC-6/FC-12） */
function emitMatchExpr(ctx: C99CodegenCtx, e: MatchExpr, expectedTy?: TypeExpr, discardResult = false): EmittedVal {
  const scrut = emitExpr(ctx, e.scrutinee);
  const resTy = resolveShellResultType(ctx, e, expectedTy);
  const isVoid = discardResult || ctx.isVoidOrNever(resTy);
  const dropAct = isVoid ? "none" : ctx.classifyDrop(resTy);

  let outExpr = "/*void*/0";
  let outAlive: string | null = null;
  if (!isVoid) {
    if (dropAct !== "none") {
      const slot = ctx.allocFrameSlot("mres", resTy, dropAct, true);
      outExpr = slot.accessExpr;
      outAlive = slot.aliveFlagExpr;
    } else {
      const rDesc = ctx.lowerLayout(resTy);
      outExpr = ctx.nextTmp("__mres_");
      ctx.emitLine(`${rDesc.cTypeName} ${outExpr}; memset(&${outExpr}, 0, sizeof(${outExpr}));`);
    }
  }

  const doneLabel = ctx.nextLabel("__match_done");
  for (const arm of e.arms) {
    ctx.emitLine(`{`);
    ctx.activeFn!.indent += 1;
    ctx.pushScope();
    const armDepth = ctx.currentScopeDepth();
    const mVar = ctx.nextTmp("__marm_");
    ctx.emitLine(`bool ${mVar} = true;`);
    const armHasOwn = patternContainsOwn(arm.pattern);
    const deferOwn = arm.guard !== null && armHasOwn;
    const deferredOwnBinds: DeferredOwnBind[] = [];
    let wholeConsumed = false;
    emitPatternTestAndBind(ctx, arm.pattern, scrut.expr, scrut.ty, mVar, {
      owning: false,
      onConsumeWhole: () => { wholeConsumed = true; },
      deferOwn,
      deferredOwnBinds,
    });
    if (arm.guard !== null) {
      ctx.emitLine(`if (${mVar}) {`);
      ctx.activeFn!.indent += 1;
      const gMark = ctx.activeFn!.frameSlots.length;
      const gv = emitExpr(ctx, arm.guard);
      ctx.emitLine(`${mVar} = (${gv.expr});`);
      emitTempDropsSince(ctx, gMark);
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    ctx.emitLine(`if (${mVar}) {`);
    ctx.activeFn!.indent += 1;
    promoteDeferredOwnBinds(ctx, deferredOwnBinds);
    if (armHasOwn || wholeConsumed) {
      consumeMatchedScrutineeIfOwned(ctx, scrut, arm.pattern, arm, arm.span);
    }
    const armBodyMark = ctx.activeFn!.frameSlots.length;
    const bv = arm.body.kind === "Block"
      ? ctx.emitOps.emitBlock(ctx, arm.body, isVoid ? undefined : resTy, discardResult)
      : emitExpr(ctx, arm.body, isVoid ? undefined : resTy, false, discardResult);
    if (!isVoid && !ctx.isVoidOrNever(bv.ty)) {
      promoteEscapingArenaViewGuards(ctx, armBodyMark, armDepth, resTy);
      const coercedBv = coerceValToExpected(ctx, bv, resTy, arm.body.span);
      const owned = consumeValOwnership(ctx, coercedBv);
      ctx.emitLine(`${outExpr} = ${owned};`);
      if (outAlive !== null) ctx.emitLine(`${outAlive} = true;`);
    }
    emitScopeExitDrops(ctx, armDepth);
    ctx.emitLine(`goto ${doneLabel};`);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    emitScopeExitDrops(ctx, armDepth);
    ctx.popScope();
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
  }
  ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "non-exhaustive match", ${ctx.siteLit(e.span)});`);
  ctx.emitLine(`${doneLabel}: ;`);
  if (isVoid) return makeVoidVal();
  return { expr: outExpr, ty: resTy, tempAliveFlag: outAlive, addrExpr: `&(${outExpr})`, sourceLocalAliveFlag: null };
}

/** `new stack` / `new arena(a)` / `new handle` / `new gc` / `new heap`（FC-1：其余全部域拒绝） */
function emitNewExpr(ctx: C99CodegenCtx, e: NewExpr, expectedTy?: TypeExpr): EmittedVal {
  if (e.head.ctor === "stack") {
    return emitNewStackExpr(ctx, e, makeDomainExprBridge());
  }
  if (e.head.ctor === "arena") {
    return emitNewArenaExpr(ctx, e, makeDomainExprBridge());
  }
  if (e.head.ctor === "handle") {
    return emitNewHandleExpr(ctx, e, makeDomainExprBridge());
  }
  if (e.head.ctor === "gc") {
    return emitNewGcExpr(ctx, e, makeDomainExprBridge());
  }
  if (e.head.ctor !== "heap") {
    const target = e.head.ctor === "shared" ? "v0.4" : "v0.3";
    throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_4", `new ${e.head.ctor}`, target, `new ${e.head.ctor} 留待 ${target} 实现`, e.span);
  }
  // 堆闭包 `new heap fn[...]`
  if (e.operand.kind === "ClosureExpr") {
    return emitClosureExpr(ctx, e.operand, "heap", exprTypeOf(ctx, e, expectedTy));
  }
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const peeled = peelExpectedForValue(ctx, expectedTy);
  const innerExpected =
    peeled?.kind === "TypeRef" && peeled.inner.kind !== "TypeDyn"
      ? peeled.inner
      : (resTy.kind === "TypeRef" && resTy.inner.kind !== "TypeDyn" ? resTy.inner : undefined);
  // 先求值内层操作数（若中途故障/传播不会泄漏堆壳！）
  const inner = emitExpr(ctx, e.operand, innerExpected);
  const innerDesc = ctx.lowerLayout(inner.ty);
  const ptr = ctx.nextTmp("__hp_");
  ctx.emitLine(`void* ${ptr} = __jn_alloc_at((size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u, ${ctx.siteLit(e.span)});`);
  const owned = consumeValOwnership(ctx, inner);
  if (!innerDesc.isZst) {
    ctx.emitLine(`*(${innerDesc.cTypeName}*)${ptr} = ${owned};`);
  } else {
    ctx.emitLine(`*(uint8_t*)${ptr} = 0u;`);
  }
  if (resTy.kind === "TypeRef" && resTy.ctor === "heap" && resTy.inner.kind === "TypeDyn") {
    const vt = findVTable(ctx, nomName(resTy.inner.target), inner.ty, e.span);
    const dExpr = `((jn_dyn_t){ (void*)(${ptr}), &(${vt.mangledName}.hdr) })`;
    return ownTempVal(ctx, dExpr, resTy, "hdyn");
  }
  return ownTempVal(ctx, ptr, resTy, "heap");
}
