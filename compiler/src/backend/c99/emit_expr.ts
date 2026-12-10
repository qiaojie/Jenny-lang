// ============================================================================
// backend/c99/emit_expr —— C99 表达式、隐式转换、调用分派、闭包与构造事务代码生成
//
// 覆盖：全部 29 类 Core Expr、8 类 Coercion、6 类调用路径、ConstructTxnPlan 回滚、
//       零 UB 溢出检查、右值物化、栈/堆闭包与临时值帧槽零泄漏托管。
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import {
  classifyArenaGetRole,
  isArenaRef,
  isArenaSliceType,
  isArenaStrType,
  matchArenaBorrowCall,
  type ArenaGetParent,
  type ArenaGetRole,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import {
  lastTypeArgs,
  parseTupleFieldIndex,
  splitPkgModKey,
  stdMemIntrinsicOf,
  type ArrayLitExpr,
  type BinaryExpr,
  type CallArg,
  type CallExpr,
  type CastExpr,
  type CatchExpr,
  type ClosureExpr,
  type Coercion,
  type ConstructExpr,
  type EnumDecl,
  type Expr,
  type FieldExpr,
  type FnDecl,
  type IdentExpr,
  type IfExpr,
  type IndexExpr,
  type MatchExpr,
  type NewExpr,
  type OptChainExpr,
  type Pattern,
  type PropagateExpr,
  type StructDecl,
  type TupleExpr,
  type TypeExpr,
  type TypeName,
  type TypeQueryExpr,
  type UnaryExpr,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { collectUserTraitSupertraits } from "../../sema/bound_alias.ts";
import { PRELUDE_BUILTIN_NAMES } from "../../sema/builtins.ts";
import { isViewType, sharedValueType } from "../../sema/predicates.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import { isConcreteAssocProj, resolveStaticTypePathHead } from "../../sema/type_subst.ts";
import {
  inferFnValueTypeArgs,
  lowerParamAbi,
  lowerReturnAbi,
  sanitizeCIdent,
  type CLayoutDesc,
  type CParamAbi,
  type CReturnAbi,
  type MonoFnInst,
  type MonoVTableInst,
  type RootSlotRef,
  type SafepointReason,
} from "../lower/index.ts";
import {
  cConstPtr,
  C99CodegenCtx,
  cStringLiteral,
  FAULT_CODE_MAP,
  unquoteJennyChar,
  unquoteJennyString,
  type C99ParamInfo,
  type ClosureRecord,
  type EmittedVal,
  type ErrorVariantMeta,
} from "./context.ts";
import {
  ensureSlotBufHelperPrefix,
  ensureVecHelperPrefix,
  intBitWidth,
  isFloatTypeName,
  isIntTypeName,
  isSignedIntName,
  isUnsignedIntName,
  tryEmitBuiltinFreeCall,
  tryEmitBuiltinInstanceCall,
  tryEmitBuiltinStaticCall,
  type BuiltinCallArg,
} from "./emit_builtin.ts";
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
  ensureCloneFn,
  ensureDefaultFn,
  ensureDropFn,
  ensureEqFn,
  ensureOrdFn,
  lookupErrorVariantMeta,
  traitVTableStructName,
  tryFindMonoOperator,
} from "./emit_decl.ts";
import {
  emitArenaPropagatedBorrow,
  emitArenaSafeDirectCheck,
  emitNewArenaExpr,
  emitNewGcExpr,
  emitNewHandleExpr,
  emitNewStackExpr,
  emitRcheckAssertUnborrowedIfRoot,
  tryEmitArenaRefInstanceCall,
  tryEmitBumpArenaInstanceCall,
  tryEmitBumpArenaStaticCall,
  tryEmitGcInstanceCall,
  tryEmitHandleInstanceCall,
  type DomainExprBridge,
} from "./emit_domains.ts";
import {
  bindClosureEnvGcRoot,
  emitGcClearRootRef,
  emitGcCompRootLinkWithId,
  emitGcCompRootUnlinkBySlotId,
  emitGcGuardEnterSlot,
  emitGcGuardUpgradeSlot,
  emitGcNullifyPointsForNode,
  emitGcSafepointAuditForNode,
  emitGcShadowSetSlot,
  extractGcRawPtrExpr,
  isOwnConsumedArgExpr,
  isStrongGcType,
  registerGcClosureEnvType,
  typeMayContainStrongGc,
} from "./emit_gc.ts";
import {
  emitPatternTestAndBind,
  formatCIntConst,
  parseJennyIntLit,
  patternContainsOwn,
  promoteDeferredOwnBinds,
  type DeferredOwnBind,
} from "./emit_pat.ts";
import {
  emitArenaTempGuardDropsSince,
  emitBlock,
  emitClosureBodyDef,
  emitDivergeJump,
  emitScopeExitDrops,
  emitTempDropsSince,
  promoteEscapingArenaViewGuards,
} from "./emit_stmt.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

export type { EmittedVal } from "./context.ts";

const VOID_TY: TypeName = {
  kind: "TypeName",
  path: ["void"],
  segArgs: [[]],
  span: { file: "<builtin>", startLine: 0, startCol: 0, endLine: 0, endCol: 0 },
};

export function makeVoidVal(): EmittedVal {
  return { expr: "/*void*/0", ty: VOID_TY, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

/** 将新产生的值托管到临时帧槽（仅当需要析构时），以防后续子式故障或被丢弃时泄漏 */
export function ownTempVal(ctx: C99CodegenCtx, expr: string, rawTy: TypeExpr, hint = "tmp"): EmittedVal {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return makeVoidVal();
  const dropAct = ctx.classifyDrop(ty);
  if (dropAct !== "none") {
    const slot = ctx.allocFrameSlot(hint, ty, dropAct, true);
    ctx.emitLine(`${slot.accessExpr} = ${expr};`);
    ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
    const cr = ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && typeMayContainStrongGc(ctx, ty)
      ? emitGcCompRootLinkWithId(ctx, null, slot.fieldName, `&(${slot.accessExpr})`, ty, "JN_GC_HOST_STACK_TEMP", ctx.siteLit(ty.span))
      : null;
    if (cr !== null) {
      const fs = ctx.activeFn?.frameSlots.find((f) => f.fieldName === slot.fieldName);
      if (fs !== undefined) {
        fs.gcCompRootAccessExpr = cr.accessExpr;
        fs.gcCompRootAliveFlagExpr = cr.aliveFlagExpr;
      }
    }
    return {
      expr: slot.accessExpr,
      ty,
      tempAliveFlag: slot.aliveFlagExpr,
      addrExpr: `&(${slot.accessExpr})`,
      sourceLocalAliveFlag: null,
      tempCompRootAliveFlag: cr?.aliveFlagExpr ?? null,
      tempCompRootAccessExpr: cr?.accessExpr ?? null,
    };
  }
  const desc = ctx.lowerLayout(ty);
  const v = ctx.nextTmp(`__${sanitizeCIdent(hint)}_`);
  ctx.emitLine(`${desc.cTypeName} ${v} = ${expr};`);
  return {
    expr: v,
    ty,
    tempAliveFlag: null,
    addrExpr: `&(${v})`,
    sourceLocalAliveFlag: null,
  };
}

/** 剥去最外层多余圆括号（消除 clang -Wparentheses-equality 警告） */
export function stripOuterParen(expr: string): string {
  const s = expr.trim();
  if (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let balanced = true;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i]!;
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          balanced = false;
          break;
        }
      }
    }
    if (balanced && depth === 0) return s.slice(1, -1);
  }
  return s;
}

/** 消费者接管一个值的所有权（失活其临时帧槽并摘除临时复合根；活局部独占资源失活原槽并清零影子根；共享拷贝类型按 retain/clone 增持） */
export function consumeValOwnership(ctx: C99CodegenCtx, val: EmittedVal): string {
  if (val.tempAliveFlag !== null) {
    if (
      val.tempCompRootAliveFlag !== null &&
      val.tempCompRootAliveFlag !== undefined &&
      val.tempCompRootAccessExpr !== null &&
      val.tempCompRootAccessExpr !== undefined
    ) {
      ctx.emitLine(`if (${val.tempCompRootAliveFlag}) { ${val.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${val.tempCompRootAccessExpr}); }`);
    }
    ctx.emitLine(`${val.tempAliveFlag} = false;`);
    if (val.tempShadowSlotIdx !== null && val.tempShadowSlotIdx !== undefined) {
      emitGcShadowSetSlot(ctx, val.tempShadowSlotIdx, "NULL", `"consume_temp"`);
    }
    return val.expr;
  }
  const t = ctx.substType(val.ty);
  if (ctx.classifyDrop(t) !== "none") {
    if (sharedValueType(ctx.predIndex, t) === "yes") {
      // 非临时槽的共享拷贝值（活局部绑定、借用形参、字段/下标读）进入需要所有权的位置，按共享 RC retain / 复合 clone 增持
      if (t.kind === "TypeName" && nomName(t) === "String") {
        const tmp = ctx.nextTmp("__sret_");
        ctx.emitLine(`jn_str_t ${tmp} = ${val.expr}; __jn_str_retain(${tmp});`);
        return tmp;
      }
      if (t.kind === "TypeRef" && t.ctor === "gc" && !t.params.includes("weak")) {
        const desc = ctx.lowerLayout(t);
        const tmp = ctx.nextTmp("__gret_");
        ctx.emitLine(`${desc.cTypeName} ${tmp} = ${val.expr};`);
        const rp = extractGcRawPtrExpr(ctx, tmp, t);
        ctx.emitLine(`if (${rp} != NULL) (void)__jn_gc_retain_reason(${rp}, JN_GOLDEN_RETAIN_COPY, "<copy>");`);
        return tmp;
      }
      const cloneFn = ensureCloneFn(ctx, t);
      const ptr = materializePtr(ctx, val, false);
      const desc = ctx.lowerLayout(t);
      const tmp = ctx.nextTmp("__cret_");
      ctx.emitLine(`${desc.cTypeName} ${tmp} = ${cloneFn}(${ptr});`);
      return tmp;
    }
    // D404 / FC-1..FC-3：非 SharedValue 独占资源（如 Vec / SlotBuf / BumpArena / heap T / 含 Drop 结构体）自活局部隐式移出时，
    // 统一失活原局部帧槽并清零直接/复合 GC 影子根，彻底杜绝作用域出口重复释放（double-free）
    if (val.sourceLocalAliveFlag !== null) {
      ctx.emitLine(`${val.sourceLocalAliveFlag} = false;`);
      if (val.sourceLocalGcRootRef !== null && val.sourceLocalGcRootRef !== undefined) {
        emitGcClearRootRef(ctx, val.sourceLocalGcRootRef, `"consume_local"`);
      }
    }
  }
  return val.expr;
}

/** 为只读/可变借用物化右值到具名临时变量并返回指针表达式 */
export function materializePtr(ctx: C99CodegenCtx, val: EmittedVal, isMut: boolean): string {
  if (val.addrExpr !== null) {
    return isMut ? val.addrExpr : `(${cConstPtr(ctx.lowerLayout(val.ty).cTypeName)})(${val.addrExpr})`;
  }
  const desc = ctx.lowerLayout(val.ty);
  const tmp = ctx.nextTmp("__mat_");
  ctx.emitLine(`${desc.cTypeName} ${tmp} = ${val.expr};`);
  return isMut ? `&${tmp}` : `(${cConstPtr(desc.cTypeName)})&${tmp}`;
}

/** 辅助：从 AST 节点读取具体化后的类型 */
export function exprTypeOf(ctx: C99CodegenCtx, e: Expr, fallback?: TypeExpr): TypeExpr {
  const raw = e.ty ?? fallback;
  if (raw === undefined) {
    throw new C99CodegenError("MISSING_EXPR_TYPE", `表达式 ${e.kind} 缺少类型标注`, e.span);
  }
  return ctx.substType(raw);
}

/** 辅助：从 AST 节点读取经隐式转换链后的最终类型 */
export function exprFinalTypeOf(ctx: C99CodegenCtx, e: Expr, fallback?: TypeExpr): TypeExpr {
  const raw = e.coerce !== undefined && e.coerce.length > 0 ? e.coerce[e.coerce.length - 1]!.to : (e.ty ?? fallback);
  if (raw === undefined) {
    throw new C99CodegenError("MISSING_EXPR_TYPE", `表达式 ${e.kind} 缺少最终类型标注`, e.span);
  }
  return ctx.substType(raw);
}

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

/** Result 变体间显式结构体转换（T ! E1 -> T ! E2；保留单值求值与所有权移交，设计卡 FC-1） */
export function emitResultConvertExpr(
  ctx: C99CodegenCtx,
  val: EmittedVal,
  fromTy: Extract<TypeExpr, { kind: "TypeResult" }>,
  toTy: Extract<TypeExpr, { kind: "TypeResult" }>,
  span: SourceSpan,
): EmittedVal {
  const fromDesc = ctx.lowerLayout(fromTy);
  const toDesc = ctx.lowerLayout(toTy);
  if (fromDesc.cTypeName === toDesc.cTypeName) {
    return { ...val, ty: toTy };
  }
  const fromOkVoid = ctx.isVoidOrNever(fromTy.ok);
  const toOkVoid = ctx.isVoidOrNever(toTy.ok);
  if (fromOkVoid !== toOkVoid) {
    throw new C99CodegenError(
      "RESULT_CONVERT_MISMATCH",
      `Result 转换 Ok 载荷不兼容：${fromDesc.cTypeName} -> ${toDesc.cTypeName}`,
      span,
    );
  }
  const ownedSrc = consumeValOwnership(ctx, val);
  const srcVar = ctx.nextTmp("__rcvs_");
  const dstVar = ctx.nextTmp("__rcvd_");
  ctx.emitLine(`${fromDesc.cTypeName} ${srcVar} = ${ownedSrc};`);
  ctx.emitLine(`${toDesc.cTypeName} ${dstVar}; memset(&${dstVar}, 0, sizeof(${dstVar}));`);
  ctx.emitLine(`if (${emitResultIsOkExpr(srcVar)}) {`);
  ctx.activeFn!.indent += 1;
  if (toOkVoid) {
    ctx.emitLine(`${dstVar} = ${emitResultOkExpr(null, toDesc)};`);
  } else {
    const rawOk = emitResultExtractOkExpr(srcVar, fromDesc);
    const okVal: EmittedVal = {
      expr: rawOk,
      ty: ctx.substType(fromTy.ok),
      tempAliveFlag: null,
      addrExpr: fromDesc.resultOkIsVoidOrZst ? null : `(&(${srcVar}.u.ok))`,
      sourceLocalAliveFlag: null,
    };
    const coercedOk = coerceValToExpected(ctx, okVal, toTy.ok, span);
    const fromOkDesc = ctx.lowerLayout(coercedOk.ty);
    const toOkDesc = ctx.lowerLayout(toTy.ok);
    if (fromOkDesc.cTypeName !== toOkDesc.cTypeName) {
      throw new C99CodegenError(
        "RESULT_CONVERT_MISMATCH",
        `Result 转换 Ok C 类型不兼容：${fromOkDesc.cTypeName} -> ${toOkDesc.cTypeName}`,
        span,
      );
    }
    const okExpr = coercedOk.tempAliveFlag !== null ? consumeValOwnership(ctx, coercedOk) : coercedOk.expr;
    ctx.emitLine(`${dstVar} = ${emitResultOkExpr(okExpr, toDesc)};`);
  }
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`} else {`);
  ctx.activeFn!.indent += 1;
  const errExpr = emitResultExtractErrExpr(srcVar, fromDesc);
  ctx.emitLine(`${dstVar} = ${emitResultErrExpr(errExpr, toDesc)};`);
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);
  return ownTempVal(ctx, dstVar, toTy, "rcvt");
}

/** 按期望目标类型做后端兼容转换（Result 扩宽/提升、Nullable 包装、dyn 透传与 heap/gc dyn 适配，严禁与 e.coerce 重复执行） */
export function coerceValToExpected(
  ctx: C99CodegenCtx,
  val: EmittedVal,
  expectedTy: TypeExpr | undefined,
  span: SourceSpan,
): EmittedVal {
  if (expectedTy === undefined) return val;
  const exp = ctx.substType(expectedTy);
  const curTy = ctx.substType(val.ty);
  if (ctx.isVoidOrNever(curTy) || ctx.isVoidOrNever(exp)) return val;

  // 1. 目标是 Result：同为 Result 做显式结构体扩宽，否则先对齐 Ok 类型再 ResultLift
  if (exp.kind === "TypeResult") {
    if (curTy.kind === "TypeResult") {
      return emitResultConvertExpr(ctx, val, curTy, exp, span);
    }
    const okVal = coerceValToExpected(ctx, val, exp.ok, span);
    const toDesc = ctx.lowerLayout(exp);
    const ownedInner = ctx.isVoidOrNever(exp.ok) ? null : consumeValOwnership(ctx, okVal);
    return ownTempVal(ctx, emitResultOkExpr(ownedInner, toDesc), exp, "res");
  }

  // 2. 目标是 Nullable：若来源尚非 Nullable，对齐内层后包装（含原 coerceValIfNullableExpected 能力）
  if (exp.kind === "TypeNullable") {
    if (curTy.kind === "TypeNullable") {
      return val;
    }
    const innerVal = coerceValToExpected(ctx, val, exp.inner, span);
    const optDesc = ctx.lowerLayout(exp);
    const ownedInner = consumeValOwnership(ctx, innerVal);
    return ownTempVal(ctx, emitNullableWrapExpr(ownedInner, optDesc), exp, "opt");
  }

  // 3. 目标是非拥有 dyn Trait：仅允许已是 dyn 或 heap/gc dyn 直通（D182）；具体类型擦除单一依赖前端 ToDyn 转换链（D424）
  if (exp.kind === "TypeDyn") {
    if (curTy.kind === "TypeDyn") return val;
    if (
      curTy.kind === "TypeRef" &&
      (curTy.ctor === "heap" || (curTy.ctor === "gc" && !curTy.params.includes("weak"))) &&
      curTy.inner.kind === "TypeDyn"
    ) {
      // heap dyn / gc dyn 物理布局同为 jn_dyn_t，作为非拥有借用视图透传（不偷走原 tempAliveFlag 以免泄漏）
      return { expr: val.expr, ty: exp, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    throw new C99CodegenError(
      "MISSING_TODYN_COERCION",
      `擦除为栈 dyn 目标 \`${nomName(exp.target)}\` 缺少前端 ToDyn 隐式转换链（来源类型：${curTy.kind}）`,
      span,
    );
  }

  // 4. 目标是 heap dyn Trait / gc dyn Trait，来源尚未擦除
  if (
    exp.kind === "TypeRef" &&
    (exp.ctor === "heap" || (exp.ctor === "gc" && !exp.params.includes("weak"))) &&
    exp.inner.kind === "TypeDyn"
  ) {
    if (curTy.kind === "TypeRef" && curTy.ctor === exp.ctor && curTy.inner.kind === "TypeDyn") {
      return val;
    }
    if (curTy.kind === "TypeRef" && curTy.ctor === exp.ctor && curTy.inner.kind !== "TypeDyn") {
      const eraseTy = ctx.substType(curTy.inner);
      const vt = findVTable(ctx, nomName(exp.inner.target), eraseTy, span);
      if (exp.ctor === "gc") {
        let ptrExpr = val.expr;
        if (val.tempAliveFlag !== null) {
          ctx.emitLine(`${val.tempAliveFlag} = false;`);
        } else {
          const pTmp = ctx.nextTmp("__gdt_");
          ctx.emitLine(`void* ${pTmp} = (void*)(${val.expr});`);
          ctx.emitLine(`if (${pTmp} != NULL) (void)__jn_gc_retain_reason(${pTmp}, JN_GOLDEN_RETAIN_COPY, ${ctx.siteLit(span)});`);
          ptrExpr = pTmp;
        }
        return ownTempVal(ctx, `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`, exp, "gdyn");
      }
      let ownsDyn = false;
      if (val.tempAliveFlag !== null) {
        if (val.tempCompRootAliveFlag && val.tempCompRootAccessExpr) {
          ctx.emitLine(`if (${val.tempCompRootAliveFlag}) { ${val.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${val.tempCompRootAccessExpr}); }`);
        }
        ctx.emitLine(`${val.tempAliveFlag} = false;`);
        if (val.tempShadowSlotIdx !== null && val.tempShadowSlotIdx !== undefined) {
          emitGcShadowSetSlot(ctx, val.tempShadowSlotIdx, "NULL", ctx.siteLit(span));
        }
        ownsDyn = true;
      } else if (val.sourceLocalAliveFlag !== null) {
        ctx.emitLine(`${val.sourceLocalAliveFlag} = false;`);
        if (val.sourceLocalGcRootRef !== null && val.sourceLocalGcRootRef !== undefined) {
          emitGcClearRootRef(ctx, val.sourceLocalGcRootRef, ctx.siteLit(span));
        }
        ownsDyn = true;
      }
      const dExpr = `((jn_dyn_t){ (void*)(${val.expr}), &(${vt.mangledName}.hdr) })`;
      return ownsDyn
        ? ownTempVal(ctx, dExpr, exp, "hdyn")
        : { expr: dExpr, ty: exp, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
  }

  return val;
}

/** 解析控制流壳（if / match / catch / ??）的最终承载类型，兼容前端把 ResultLift 留在分支而非壳上的场景 */
function resolveShellResultType(ctx: C99CodegenCtx, e: Expr, expectedTy?: TypeExpr): TypeExpr {
  const rawTy = refineExpectedNominal(ctx, exprTypeOf(ctx, e, expectedTy), expectedTy);
  if (expectedTy === undefined) return rawTy;
  const exp = ctx.substType(expectedTy);
  if (ctx.isVoidOrNever(exp)) return rawTy;
  if (exp.kind === "TypeResult") {
    if (rawTy.kind === "TypeResult" || !ctx.isVoidOrNever(rawTy) || ctx.isVoidOrNever(exp.ok)) {
      return exp;
    }
  }
  if (exp.kind === "TypeNullable" && rawTy.kind !== "TypeNullable" && !ctx.isVoidOrNever(rawTy)) {
    return exp;
  }
  if (exp.kind === "TypeDyn" && rawTy.kind !== "TypeDyn" && !ctx.isVoidOrNever(rawTy)) {
    return exp;
  }
  if (
    exp.kind === "TypeRef" &&
    (exp.ctor === "heap" || (exp.ctor === "gc" && !exp.params.includes("weak"))) &&
    exp.inner.kind === "TypeDyn" &&
    rawTy.kind === "TypeRef" &&
    rawTy.ctor === exp.ctor &&
    rawTy.inner.kind !== "TypeDyn"
  ) {
    return exp;
  }
  return rawTy;
}

/**
 * 在 MODE == 3 下统一锚定 FnShadowPlan.tempRootByExpr / tempSlotByNode（FC-15）：
 * 记录已发射 Expr 供 finalizeFunctionDef 闭环校验，并将命中计划的表达式锚定到指定直接槽或复合根。
 */
function anchorTempRootIfPlanned(ctx: C99CodegenCtx, e: Expr, val: EmittedVal): EmittedVal {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return val;
  const fn = ctx.activeFn;
  const idx = fn?.gcShadowIndex ?? null;
  if (fn === null || idx === null) return val;
  idx.emittedExprs.add(e);
  const ref = idx.tempSlotByNode.get(e);
  if (ref === undefined || idx.anchoredTempNodes.has(e)) return val;
  if (ctx.isVoidOrNever(val.ty)) {
    idx.anchoredTempNodes.add(e);
    return val;
  }

  const site = ctx.siteLit(e.span);
  if (ref.kind === "direct") {
    emitGcShadowSetSlot(ctx, ref.slotIdx, extractGcRawPtrExpr(ctx, val.expr, val.ty), site);
    idx.anchoredTempNodes.add(e);
    if (val.tempAliveFlag !== null) {
      const fs = fn.frameSlots.find((s) => `__fr.${s.fieldName}_alive` === val.tempAliveFlag);
      if (fs !== undefined && (fs.gcShadowSlotIdx === undefined || fs.gcShadowSlotIdx === null)) {
        fs.gcShadowSlotIdx = ref.slotIdx;
      } else {
        fn.tempShadowCleanups.push({ slotIdx: ref.slotIdx, frameMark: fn.frameSlots.length, scopeDepth: ctx.currentScopeDepth() });
      }
    } else {
      fn.tempShadowCleanups.push({ slotIdx: ref.slotIdx, frameMark: fn.frameSlots.length, scopeDepth: ctx.currentScopeDepth() });
    }
    return { ...val, tempShadowSlotIdx: ref.slotIdx };
  }

  // ref.kind === "composite"
  idx.anchoredTempNodes.add(e);
  idx.consumedCompositeRootIds.add(ref.rootSlotId);
  if (
    val.tempCompRootAliveFlag !== null &&
    val.tempCompRootAliveFlag !== undefined &&
    val.tempCompRootAccessExpr !== null &&
    val.tempCompRootAccessExpr !== undefined
  ) {
    fn.gcCompRootBySlotId.set(ref.rootSlotId, {
      rootSlotId: ref.rootSlotId,
      fieldName: val.tempCompRootAccessExpr.replace(/^__fr\./, ""),
      accessExpr: val.tempCompRootAccessExpr,
      aliveFlagExpr: val.tempCompRootAliveFlag,
    });
    return { ...val, tempCompRootSlotId: ref.rootSlotId };
  }
  if (val.addrExpr !== null) {
    const cr = emitGcCompRootLinkWithId(ctx, ref.rootSlotId, `tmp_${ref.rootSlotId}`, val.addrExpr, val.ty, "JN_GC_HOST_STACK_TEMP", site);
    return {
      ...val,
      tempCompRootAliveFlag: cr?.aliveFlagExpr ?? null,
      tempCompRootAccessExpr: cr?.accessExpr ?? null,
      tempCompRootSlotId: ref.rootSlotId,
    };
  }
  const desc = ctx.lowerLayout(val.ty);
  const mat = ctx.nextTmp("__tcr_");
  ctx.emitLine(`${desc.cTypeName} ${mat} = ${val.expr};`);
  const cr = emitGcCompRootLinkWithId(ctx, ref.rootSlotId, `tmp_${ref.rootSlotId}`, `&${mat}`, val.ty, "JN_GC_HOST_STACK_TEMP", site);
  return {
    ...val,
    expr: mat,
    addrExpr: `&${mat}`,
    tempCompRootAliveFlag: cr?.aliveFlagExpr ?? null,
    tempCompRootAccessExpr: cr?.accessExpr ?? null,
    tempCompRootSlotId: ref.rootSlotId,
  };
}

function recordBodyExprEmitted(
  ctx: C99CodegenCtx,
  e: Expr,
  finalVal: EmittedVal,
  rawVal: EmittedVal,
): void {
  const fn = ctx.activeFn;
  if (fn === null || fn.externalExprDepth > 0) return;
  if (fn.emittedExprVals.has(e)) {
    fn.duplicateEmittedExprs.push(e);
  } else {
    fn.emittedExprVals.set(e, { val: finalVal, rawVal });
  }
}

/** 沿 FieldExpr（无 declKey）与单元素非区间 IndexExpr 下钻检查是否以解包 arena get()/get_mut() 为叶 */
function isRangeIndexExpr(ctx: C99CodegenCtx, idxExpr: Expr): boolean {
  if (idxExpr.ty === undefined) return false;
  const it = ctx.substType(idxExpr.ty);
  return it.kind === "TypeName" && (nomName(it) === "Range" || nomName(it) === "RangeInclusive");
}

function findArenaPlaceChainRoot(ctx: C99CodegenCtx, e: Expr): PropagateExpr | null {
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "PropagateExpr") {
      const m = matchArenaBorrowCall(cur, (x) => (x.ty !== undefined ? ctx.substType(x.ty) : null));
      if (m !== null && m.unwrapped && (m.method === "get" || m.method === "get_mut")) {
        return cur;
      }
      return null;
    }
    if (cur.kind === "FieldExpr" && cur.declKey === undefined) {
      cur = cur.target;
      continue;
    }
    if (cur.kind === "IndexExpr" && !isRangeIndexExpr(ctx, cur.index)) {
      cur = cur.target;
      continue;
    }
    return null;
  }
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
      discardResult && (e.kind === "IfExpr" || e.kind === "MatchExpr" || e.kind === "CatchExpr");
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

/** 按序应用全部 8 类隐式转换（FC-6：HeapUnbox / RcheckGuard / gc ToHeapDyn 失败关闭） */
export function applyCoercions(
  ctx: C99CodegenCtx,
  input: EmittedVal,
  coercions: readonly Coercion[],
  span: SourceSpan,
): EmittedVal {
  let cur = input;
  for (const c of coercions) {
    const toTy = ctx.substType(c.to);
    ctx.checkTypeSupported(toTy, span);
    switch (c.kind) {
      case "NumWiden":
      case "LitWiden": {
        const toDesc = ctx.lowerLayout(toTy);
        const fromName = cur.ty.kind === "TypeName" ? nomName(cur.ty) : "";
        const toName = toTy.kind === "TypeName" ? nomName(toTy) : "";
        if ((fromName === "literal" || fromName === "str") && toName === "String") {
          cur = ownTempVal(ctx, `__jn_str_from_view(${cur.expr})`, toTy, "wstr");
        } else if ((fromName === "String" || fromName === "literal") && toName === "str") {
          cur = { expr: `__jn_str_as_view(${cur.expr})`, ty: toTy, tempAliveFlag: cur.tempAliveFlag, addrExpr: null, sourceLocalAliveFlag: null };
        } else if (cur.ty.kind === "TypeArray" && toTy.kind === "TypeSlice") {
          const ptr = materializePtr(ctx, cur, Boolean(toTy.mutable));
          const arrDesc = ctx.lowerLayout(cur.ty);
          const elemDesc = ctx.lowerLayout(cur.ty.elem);
          const n = arrDesc.arrayLen ?? 0;
          const dPtr = arrDesc.isZst || n === 0 ? `(void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u` : `(void*)((${ptr})->items)`;
          cur = { expr: `((jn_slice_t){ ${dPtr}, (uintptr_t)${n}u })`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        } else if (toDesc.kind === "scalar") {
          cur = { expr: `((${toDesc.cTypeName})(${cur.expr}))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        } else {
          cur = {
            expr: cur.expr,
            ty: toTy,
            tempAliveFlag: cur.tempAliveFlag,
            addrExpr: cur.addrExpr,
            sourceLocalAliveFlag: cur.sourceLocalAliveFlag,
            sourceLocalGcRootRef: cur.sourceLocalGcRootRef,
          };
        }
        break;
      }

      case "NullLift": {
        if (cur.ty.kind === "TypeNullable") {
          // NullExpr 已按目标可空类型直接生成 null 值，禁止二次装箱
          break;
        }
        const toDesc = ctx.lowerLayout(toTy);
        const ownedInner = consumeValOwnership(ctx, cur);
        cur = ownTempVal(ctx, emitNullableWrapExpr(ownedInner, toDesc), toTy, "opt");
        break;
      }

      case "ResultLift": {
        if (cur.ty.kind === "TypeResult" && toTy.kind === "TypeResult") {
          cur = emitResultConvertExpr(ctx, cur, cur.ty, toTy, span);
          break;
        }
        const toDesc = ctx.lowerLayout(toTy);
        const ownedInner = ctx.isVoidOrNever(cur.ty) ? null : consumeValOwnership(ctx, cur);
        cur = ownTempVal(ctx, emitResultOkExpr(ownedInner, toDesc), toTy, "res");
        break;
      }

      case "ToDyn": {
        const rawErase = ctx.substType(c.eraseTy);
        // gc T -> gc dyn Trait（compat.ts:123 产出 ToDyn 且 to 为 gc dyn Trait）
        if (toTy.kind === "TypeRef" && toTy.ctor === "gc") {
          if (cur.ty.kind === "TypeRef" && cur.ty.ctor === "gc" && cur.ty.inner.kind === "TypeDyn") break;
          const eraseTy = rawErase.kind === "TypeRef" && rawErase.ctor === "gc" ? ctx.substType(rawErase.inner) : rawErase;
          const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
          let ptrExpr = cur.expr;
          if (cur.tempAliveFlag !== null) {
            ctx.emitLine(`${cur.tempAliveFlag} = false;`);
          } else {
            const pTmp = ctx.nextTmp("__gdt_");
            ctx.emitLine(`void* ${pTmp} = (void*)(${cur.expr});`);
            ctx.emitLine(`if (${pTmp} != NULL) (void)__jn_gc_retain_reason(${pTmp}, JN_GOLDEN_RETAIN_COPY, ${ctx.siteLit(span)});`);
            ptrExpr = pTmp;
          }
          const dExpr = `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`;
          cur = ownTempVal(ctx, dExpr, toTy, "gdyn");
          break;
        }
        if (cur.ty.kind === "TypeDyn") break;
        const eraseTy =
          rawErase.kind === "TypeRef" &&
          (rawErase.ctor === "heap" || rawErase.ctor === "gc" || rawErase.ctor === "borrow" || rawErase.ctor === "arena")
            ? ctx.substType(rawErase.inner)
            : rawErase;
        const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
        let ptr: string;
        if (cur.ty.kind === "TypeRef" && (cur.ty.ctor === "heap" || (cur.ty.ctor === "gc" && !cur.ty.params.includes("weak")))) {
          ptr = `(void*)(${cur.expr})`;
        } else if (cur.ty.kind === "TypeRef" && cur.ty.ctor === "borrow") {
          ptr = `(${cur.expr}).ptr`;
        } else if (cur.ty.kind === "TypeRef" && cur.ty.ctor === "arena") {
          ptr = `(${cur.expr}).obj`;
        } else {
          ptr = materializePtr(ctx, cur, c.mut);
        }
        const dExpr = `((jn_dyn_t){ (void*)(${ptr}), &(${vt.mangledName}.hdr) })`;
        // 栈 dyn 为非拥有借用视图，不得偷走原临时槽 tempAliveFlag（由原语句临时槽在语句末释放）
        cur = { expr: dExpr, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        break;
      }

      case "ToHeapDyn": {
        const isGcDyn = toTy.kind === "TypeRef" && toTy.ctor === "gc";
        const isHeapDyn = toTy.kind === "TypeRef" && toTy.ctor === "heap";
        if (!isGcDyn && !isHeapDyn) {
          throw new C99CodegenError("TO_HEAP_DYN_BAD_TARGET", `ToHeapDyn 仅支持 heap dyn 或 gc dyn 目标`, span);
        }
        if (cur.ty.kind === "TypeRef" && cur.ty.ctor === toTy.ctor && cur.ty.inner.kind === "TypeDyn") {
          break;
        }
        const rawErase = ctx.substType(c.eraseTy);
        const eraseTy =
          rawErase.kind === "TypeRef" && (rawErase.ctor === "heap" || rawErase.ctor === "gc")
            ? ctx.substType(rawErase.inner)
            : rawErase;
        const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
        let ptrExpr = cur.expr;
        if (isGcDyn) {
          // gc T -> gc dyn Trait：若来源为局部/借用形参未 own 移出则 retain，若为临时移出则转移所有权
          if (cur.tempAliveFlag !== null) {
            ctx.emitLine(`${cur.tempAliveFlag} = false;`);
          } else {
            const pTmp = ctx.nextTmp("__gdt_");
            ctx.emitLine(`void* ${pTmp} = (void*)(${cur.expr});`);
            ctx.emitLine(`if (${pTmp} != NULL) (void)__jn_gc_retain_reason(${pTmp}, JN_GOLDEN_RETAIN_COPY, ${ctx.siteLit(span)});`);
            ptrExpr = pTmp;
          }
          const dExpr = `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`;
          cur = ownTempVal(ctx, dExpr, toTy, "gdyn");
          break;
        }
        // heap T -> heap dyn Trait：仅当拥有所有权（临时槽或活局部）才转移所有权并托管，借用形参不挂 ownTempVal 防双重释放
        let ownsDyn = false;
        if (cur.tempAliveFlag !== null) {
          if (
            cur.tempCompRootAliveFlag !== null &&
            cur.tempCompRootAliveFlag !== undefined &&
            cur.tempCompRootAccessExpr !== null &&
            cur.tempCompRootAccessExpr !== undefined
          ) {
            ctx.emitLine(`if (${cur.tempCompRootAliveFlag}) { ${cur.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${cur.tempCompRootAccessExpr}); }`);
          }
          ctx.emitLine(`${cur.tempAliveFlag} = false;`);
          if (cur.tempShadowSlotIdx !== null && cur.tempShadowSlotIdx !== undefined) {
            emitGcShadowSetSlot(ctx, cur.tempShadowSlotIdx, "NULL", ctx.siteLit(span));
          }
          ownsDyn = true;
        } else if (cur.sourceLocalAliveFlag !== null) {
          ctx.emitLine(`${cur.sourceLocalAliveFlag} = false;`);
          if (cur.sourceLocalGcRootRef !== null && cur.sourceLocalGcRootRef !== undefined) {
            emitGcClearRootRef(ctx, cur.sourceLocalGcRootRef, ctx.siteLit(span));
          }
          ownsDyn = true;
        }
        const dExpr = `((jn_dyn_t){ (void*)(${ptrExpr}), &(${vt.mangledName}.hdr) })`;
        cur = ownsDyn
          ? ownTempVal(ctx, dExpr, toTy, "hdyn")
          : { expr: dExpr, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        break;
      }

      case "HeapUnbox":
        throw new C99CodegenError("COERCE_HEAP_UNBOX", `非法 HeapUnbox 隐式转换不应到达代码生成阶段`, span);

      case "RcheckGuard": {
        const rootAddr = ctx.activeFn?.rcheckRoots.get(c.root);
        if (rootAddr === undefined) {
          throw new C99CodegenError("RCHECK_ROOT_MISSING", `rcheck 围栏内未找到清单根 \`${c.root}\``, span);
        }
        const elemPtr = materializePtr(ctx, cur, false);
        const gExpr = `__jn_rcheck_acquire((void*)(${elemPtr}), ${rootAddr}, ${ctx.siteLit(span)})`;
        cur = ownTempVal(ctx, gExpr, toTy, "rcg");
        break;
      }
    }
  }
  return cur;
}

/** 查找 (traitKey, concreteType) 对应的单态化虚表（失败关闭，严格按 `${cKey}=>${traitKey}` 唯一键命中） */
function findVTable(ctx: C99CodegenCtx, traitKey: string, concreteTy: TypeExpr, span: SourceSpan): MonoVTableInst {
  const cKey = ctx.serializeTypeKey(concreteTy);
  const direct = ctx.vtableByKey.get(`${cKey}=>${traitKey}`);
  if (direct !== undefined) return direct;
  throw new C99CodegenError("VTABLE_NOT_FOUND", `找不到 (${traitKey}, ${cKey}) 对应的虚表`, span);
}

/** 剥离期望类型外层的 Result.ok 与 Nullable 壳，供构造/单元枚举上下文推断使用 */
function peelExpectedForValue(ctx: C99CodegenCtx, exp: TypeExpr | undefined): TypeExpr | null {
  if (exp === undefined) return null;
  let cur = ctx.substType(exp);
  while (cur.kind === "TypeResult" || cur.kind === "TypeNullable") {
    cur = ctx.substType(cur.kind === "TypeResult" ? cur.ok : cur.inner);
  }
  return cur;
}

/** 在构造式/单元枚举变体省略型参或含未固化自然整数字面量差异时，按剥壳后的同名期望类型落定泛型实参 */
function refineExpectedNominal(ctx: C99CodegenCtx, cur: TypeExpr, expectedTy: TypeExpr | undefined): TypeExpr {
  const exp = peelExpectedForValue(ctx, expectedTy);
  if (exp === null || cur.kind !== "TypeName" || exp.kind !== "TypeName") return cur;
  if (nomName(cur) !== nomName(exp)) return cur;
  const expArgs = lastTypeArgs(exp);
  if (expArgs.length === 0) return cur;
  const declName = nomName(cur);
  const st = ctx.structs.get(declName);
  const en = ctx.enums.get(declName);
  const declTps = st?.typeParams ?? en?.typeParams;
  if (declTps === undefined || declTps.length === 0 || expArgs.length < declTps.length) return cur;
  return exp;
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
      emitDivergeJump(ctx, e.form, e.value, e.label, e.span);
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
      throw new C99UnsupportedError("C99_UNSUPPORTED_EXPR", "@spin", "v0.3", "编译期 @spin 表达式暂不支持 C99 生成", e.span);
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

function emitIdentExpr(ctx: C99CodegenCtx, e: IdentExpr, expectedTy?: TypeExpr): EmittedVal {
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

  // 2. 顶层 const 常量（已带 declKey 时严格按唯一名查表，绝不回退裸名防串台）
  const cd = e.declKey !== undefined ? ctx.constDecls.get(unameOfKey(e.declKey)) : ctx.constDecls.get(e.name);
  if (cd !== undefined) {
    return emitExpr(ctx, cd.value, cd.type, true);
  }

  // 3. 顶层具名函数作为一等函数值（只认前端身份键 declKey，精确单态匹配 + 统一 TypeFn ABI 桥接，设计卡 FC-7/FC-8）
  if (e.declKey !== undefined) {
    const fnDecl = ctx.fns.get(unameOfKey(e.declKey));
    if (fnDecl !== undefined && fnDecl.body !== null) {
      return emitNamedFnValue(ctx, fnDecl, e, expectedTy);
    }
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

/** 擦除后的 `TypeFn` 单一 ABI 降级入口（供闭包体、间接调用点与具名函数值 thunk 三处唯一共用，不动 P-01 lowerFnSignature） */
function lowerFnTypeAbi(
  ctx: C99CodegenCtx,
  fnTy: Extract<TypeExpr, { kind: "TypeFn" }>,
  paramNames?: readonly string[],
): { readonly params: readonly C99ParamInfo[]; readonly ret: CReturnAbi } {
  const params: C99ParamInfo[] = fnTy.params.map((pt, idx) => {
    const concrete = ctx.substType(pt);
    ctx.checkTypeSupported(concrete, pt.span);
    const abi = lowerParamAbi(
      {
        name: paramNames?.[idx] ?? `p${idx}`,
        mode: fnTy.paramModes[idx] ?? null,
        concreteType: concrete,
        declaredAsTypeParamOrAssoc: false,
      },
      ctx.abiCtx,
    );
    return {
      ...abi,
      concreteType: concrete,
      layout: concrete.kind === "TypeDyn" ? null : ctx.lowerLayout(concrete),
    };
  });
  const subRet = fnTy.ret !== null
    ? { ...fnTy.ret, type: ctx.substType(fnTy.ret.type) }
    : null;
  if (subRet !== null) ctx.checkTypeSupported(subRet.type, subRet.span);
  const ret = lowerReturnAbi(subRet, ctx.abiCtx);
  return { params, ret };
}

/** 具名顶层/跨模块函数作为一等函数值唯一入口（消除全部 [0] 盲取，设计卡 FC-7/FC-8） */
function emitNamedFnValue(
  ctx: C99CodegenCtx,
  fnDecl: FnDecl,
  e: Extract<Expr, { kind: "IdentExpr" | "FieldExpr" }>,
  expectedTy?: TypeExpr,
): EmittedVal {
  const fnTy = ctx.substType(exprTypeOf(ctx, e, expectedTy));
  if (fnTy.kind !== "TypeFn") {
    throw new C99CodegenError("FNVAL_NON_FN_TYPE", `具名函数值 \`${fnDecl.name}\` 的类型非 TypeFn（实得 ${fnTy.kind}）`, e.span);
  }
  let typeArgs: TypeExpr[];
  if (fnDecl.typeParams.length === 0) {
    typeArgs = [];
  } else if (e.inst?.call?.dictArgs !== undefined && e.inst.call.dictArgs.length === fnDecl.typeParams.length) {
    typeArgs = e.inst.call.dictArgs.map((t) => ctx.substType(t));
  } else {
    const inferred = inferFnValueTypeArgs(fnDecl, fnTy);
    if (inferred === null) {
      throw new C99CodegenError("FNVAL_TYPE_ARGS_UNRESOLVED", `无法唯一确定泛型函数值 \`${fnDecl.name}\` 的单态化类型实参`, e.span);
    }
    typeArgs = inferred.map((t) => ctx.substType(t));
  }
  const targetMono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
  const thunk = ensureFreeFnClosureThunk(ctx, targetMono, fnTy, e.span);
  return {
    expr: `((jn_fn_stack_t){ NULL, (void*)${thunk} })`,
    ty: fnTy,
    tempAliveFlag: null,
    addrExpr: null,
    sourceLocalAliveFlag: null,
  };
}

/**
 * 为顶层具名函数生成符合擦除后 TypeFn 栈闭包调用约定 `(void* __env, ...)` 的 ABI 桥接包装（归属当前 TU，设计卡 FC-8）。
 * 外壳严格按 expectedFnTy 的 lowerFnTypeAbi 生成，内部逐参桥接至 P-01 锁定的 lowerFnSignature(mono)（绝不修改 lowerFnSignature）。
 */
function ensureFreeFnClosureThunk(
  ctx: C99CodegenCtx,
  mono: MonoFnInst,
  expectedFnTy: Extract<TypeExpr, { kind: "TypeFn" }>,
  span?: SourceSpan,
): string {
  const ubuf = ctx.getUnitBuf(ctx.activeUnitKey);
  const outerSig = lowerFnTypeAbi(ctx, expectedFnTy);
  const innerSig = ctx.lowerFnSignature(mono);
  if (outerSig.params.length !== innerSig.params.length) {
    throw new C99CodegenError(
      "FNVAL_THUNK_ARITY_MISMATCH",
      `函数值 thunk \`${mono.decl.name}\` 参数个数不匹配（outer=${outerSig.params.length}, inner=${innerSig.params.length}）`,
      span,
    );
  }
  if (outerSig.ret.isVoid !== innerSig.ret.isVoid || outerSig.ret.cReturnType !== innerSig.ret.cReturnType) {
    throw new C99CodegenError(
      "FNVAL_THUNK_RET_MISMATCH",
      `函数值 thunk \`${mono.decl.name}\` 返回 ABI 不匹配（outer=${outerSig.ret.cReturnType}, inner=${innerSig.ret.cReturnType}）`,
      span,
    );
  }
  const bridgedArgs: string[] = [];
  for (let i = 0; i < outerSig.params.length; i += 1) {
    const op = outerSig.params[i]!;
    const ip = innerSig.params[i]!;
    if (op.passKind === ip.passKind) {
      bridgedArgs.push(`__p${i}`);
    } else if (op.passKind === "by_value" && ip.passKind === "by_const_ptr") {
      bridgedArgs.push(`(&__p${i})`);
    } else if (op.passKind === "by_const_ptr" && ip.passKind === "by_value") {
      bridgedArgs.push(`(*__p${i})`);
    } else {
      throw new C99CodegenError(
        "FNVAL_THUNK_ABI_MISMATCH",
        `函数值 thunk \`${mono.decl.name}\` 第 ${i} 参 ABI 不可桥接（outer=${op.passKind}, inner=${ip.passKind}）`,
        span,
      );
    }
  }
  const abiTag = outerSig.params.map((p) => p.passKind).join("_");
  const sameAbi = outerSig.params.every((p, i) => p.passKind === innerSig.params[i]!.passKind);
  const thunkName = sameAbi
    ? `__jn_fnval_${mono.mangledName}`
    : `__jn_fnval_${mono.mangledName}_b_${sanitizeCIdent(abiTag || "v")}`;
  const decl = `static ${outerSig.ret.cReturnType} ${thunkName}(${["void* __env", ...outerSig.params.map((p, i) => `${p.cParamType} __p${i}`)].join(", ")});`;
  if (!ubuf.privateFwdDecls.includes(decl)) {
    ubuf.privateFwdDecls.push(decl);
    const call = `${mono.mangledName}(${bridgedArgs.join(", ")})`;
    ubuf.helpers.push(
      `static ${outerSig.ret.cReturnType} ${thunkName}(${["void* __env", ...outerSig.params.map((p, i) => `${p.cParamType} __p${i}`)].join(", ")}) {`,
      `  (void)__env;`,
      outerSig.ret.isVoid ? `  ${call};` : `  return ${call};`,
      `}`,
    );
  }
  return thunkName;
}

/** 唯一 `own *p` heap 拆箱辅助（由 emitOwnExpr 形态 1 与公共实参管线 emitSingleCallArg 共用，设计卡 FC-1/FC-2） */
function emitOwnUnboxHeap(
  ctx: C99CodegenCtx,
  derefExpr: UnaryExpr,
  astNodeForNullify: object,
  span: SourceSpan,
  isCallArgSite: boolean,
): EmittedVal {
  const rootName = extractRootIdentName(derefExpr.operand);
  if (rootName !== null) {
    emitRcheckAssertUnborrowedIfRoot(ctx, rootName, span);
  }
  const ptrVal = emitExpr(ctx, derefExpr.operand);
  const ptrTy = ctx.substType(ptrVal.ty);
  if (ptrTy.kind !== "TypeRef" || ptrTy.ctor !== "heap") {
    throw new C99UnsupportedError("OWN_DEREF_NON_HEAP", `own *(${ptrTy.kind})`, "C99-2b", "own * 拆箱仅允许作用于 heap T", span);
  }
  const innerTy = ctx.substType(ptrTy.inner);
  const innerDesc = ctx.lowerLayout(innerTy);
  const rawPtr = ctx.nextTmp("__unboxp_");
  ctx.emitLine(`void* ${rawPtr} = ${ptrVal.expr};`);
  if (ptrVal.tempAliveFlag !== null) {
    if (
      ptrVal.tempCompRootAliveFlag !== null &&
      ptrVal.tempCompRootAliveFlag !== undefined &&
      ptrVal.tempCompRootAccessExpr !== null &&
      ptrVal.tempCompRootAccessExpr !== undefined
    ) {
      ctx.emitLine(`if (${ptrVal.tempCompRootAliveFlag}) { ${ptrVal.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${ptrVal.tempCompRootAccessExpr}); }`);
    }
    ctx.emitLine(`${ptrVal.tempAliveFlag} = false;`);
    if (ptrVal.tempShadowSlotIdx !== null && ptrVal.tempShadowSlotIdx !== undefined) {
      emitGcShadowSetSlot(ctx, ptrVal.tempShadowSlotIdx, "NULL", ctx.siteLit(span));
    }
  }
  if (ptrVal.sourceLocalAliveFlag !== null) ctx.emitLine(`${ptrVal.sourceLocalAliveFlag} = false;`);
  // CallArg 场景下 astNodeForNullify(CallArg) 的 own_move 点归属拆箱后临时值在调用交接时消费，此处优先清理源 heap 局部根
  if (isCallArgSite) {
    emitGcClearRootRef(ctx, ptrVal.sourceLocalGcRootRef, ctx.siteLit(span));
  } else if (!emitGcNullifyPointsForNode(ctx, astNodeForNullify, ctx.siteLit(span), "own_move")) {
    emitGcClearRootRef(ctx, ptrVal.sourceLocalGcRootRef, ctx.siteLit(span));
  }
  let outVal: EmittedVal;
  if (innerDesc.isZst) {
    ctx.emitLine(`__jn_free(${rawPtr}, (size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u);`);
    outVal = ownTempVal(ctx, `((${innerDesc.cTypeName}){ 0u })`, innerTy, "unbox");
  } else {
    outVal = ownTempVal(ctx, `(*(${innerDesc.cTypeName}*)${rawPtr})`, innerTy, "unbox");
    ctx.emitLine(`__jn_free(${rawPtr}, (size_t)${innerDesc.cSize}u, (size_t)${innerDesc.align}u);`);
  }
  if (isCallArgSite) {
    const coerced = derefExpr.coerce !== undefined && derefExpr.coerce.length > 0
      ? applyCoercions(ctx, outVal, derefExpr.coerce, derefExpr.span)
      : outVal;
    const anchored = anchorTempRootIfPlanned(ctx, derefExpr, coerced);
    recordBodyExprEmitted(ctx, derefExpr, anchored, outVal);
    return anchored;
  }
  return outVal;
}

/** `own expr` 表达式（支持局部绑定易主、`own *p` 拆箱释放 heap 壳、rcheck 写前断言与 FnShadowPlan.nullifyPoints 死槽清零） */
function emitOwnExpr(ctx: C99CodegenCtx, ownExpr: Extract<Expr, { kind: "OwnExpr" }>): EmittedVal {
  const inner = ownExpr.inner;
  const span = ownExpr.span;
  // 形态 1：`own *p`（消费 heap T，取出值 T 并立即释放 heap 壳；与 CallArg 共享 emitOwnUnboxHeap）
  if (inner.kind === "UnaryExpr" && inner.op === "*") {
    return emitOwnUnboxHeap(ctx, inner, ownExpr, span, false);
  }

  // 形态 2：普通局部/表达式易主
  if (inner.kind === "IdentExpr") {
    emitRcheckAssertUnborrowedIfRoot(ctx, inner.name, span);
  }
  const val = emitExpr(ctx, inner);
  if (val.sourceLocalAliveFlag !== null) {
    ctx.emitLine(`${val.sourceLocalAliveFlag} = false;`);
    if (!emitGcNullifyPointsForNode(ctx, ownExpr, ctx.siteLit(span), "own_move")) {
      emitGcClearRootRef(ctx, val.sourceLocalGcRootRef, ctx.siteLit(span));
    }
    // 将接管的所有权托管进临时槽，避免如果外部未使用或中途故障而泄漏
    return ownTempVal(ctx, val.expr, val.ty, "own");
  }
  return val;
}

function intHelperTag(typeName: string, ptrBytes: 4 | 8): string {
  if (typeName === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (typeName === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return typeName;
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

function unsignedCTypeForWidth(bits: number): string {
  if (bits === 8) return "uint8_t";
  if (bits === 16) return "uint16_t";
  if (bits === 32) return "uint32_t";
  return "uint64_t";
}

function signedMinMacro(bits: number): string {
  if (bits === 8) return "INT8_MIN";
  if (bits === 16) return "INT16_MIN";
  if (bits === 32) return "INT32_MIN";
  return "INT64_MIN";
}

function signedMaxMacro(bits: number): string {
  if (bits === 8) return "INT8_MAX";
  if (bits === 16) return "INT16_MAX";
  if (bits === 32) return "INT32_MAX";
  return "INT64_MAX";
}

function unsignedMaxMacro(bits: number): string {
  if (bits === 8) return "UINT8_MAX";
  if (bits === 16) return "UINT16_MAX";
  if (bits === 32) return "UINT32_MAX";
  return "UINT64_MAX";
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
    emitTempDropsSince(ctx, mark);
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
  if (instBinop !== undefined && ctx.activeFn?.typeEnv.has(instBinop)) {
    const subB = ctx.substType(ctx.activeFn.typeEnv.get(instBinop)!);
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

/** 共享 helper：消费 lowerModuleGc 在表达式节点登记的 call_arg_read / call_arg_mut 守卫，返回进入 Reserve 模式的守卫槽供两阶段升级（设计卡 FC-6） */
function emitArgGcGuards(ctx: C99CodegenCtx, argExpr: Expr | null, val: EmittedVal): string[] {
  if (argExpr === null) return [];
  const reserveSlots: string[] = [];
  const argGuards = (ctx.activeFn?.activeGcGuardSites.get(argExpr) ?? []).filter(
    (gs) => (gs.kind === "call_arg_read" || gs.kind === "call_arg_mut") && !gs.entry.elided,
  );
  for (const gs of argGuards) {
    const gMode = gs.capabilities.includes("KB_Write") || gs.capabilities.includes("KB_Reserve")
      ? "JN_GC_GUARD_RESERVE"
      : "JN_GC_GUARD_READ";
    if (gs.peeled !== undefined) {
      let gVal: EmittedVal;
      if (gs.peeled.suffix.length === 0 && gs.peeled.gcExpr === argExpr) {
        const cached = ctx.activeFn?.emittedExprVals.get(argExpr);
        gVal = isStrongGcType(ctx, val.ty) ? val : (cached?.rawVal ?? val);
      } else {
        const cached = ctx.activeFn?.emittedExprVals.get(gs.peeled.gcExpr);
        if (cached === undefined) {
          throw new C99CodegenError(
            "GC_GUARD_BASE_NOT_EMITTED",
            `call_arg 守卫基址表达式（${gs.peeled.gcExpr.kind}）尚未求值，拒绝重复 emitExpr`,
            gs.span,
          );
        }
        gVal = isStrongGcType(ctx, cached.val.ty) ? cached.val : cached.rawVal;
      }
      const rp = extractGcRawPtrExpr(ctx, gVal.expr, gVal.ty);
      const entered = emitGcGuardEnterSlot(ctx, rp, gMode, ctx.siteLit(gs.span), true, gs.astNode);
      if (entered !== null && gMode === "JN_GC_GUARD_RESERVE") {
        reserveSlots.push(entered.accessExpr);
      }
    }
  }
  return reserveSlots;
}

/** D405 / FC-9：查找单态化用户 @operator 方法（未命中立即抛 MONO_OPERATOR_NOT_FOUND 失败关闭） */
export function findMonoOperator(
  ctx: C99CodegenCtx,
  rawRecvTy: TypeExpr,
  op: string,
  arity: number,
  span: SourceSpan,
): MonoFnInst {
  const hit = tryFindMonoOperator(ctx, rawRecvTy, op, arity);
  if (hit !== null) return hit;
  throw new C99CodegenError(
    "MONO_OPERATOR_NOT_FOUND",
    `找不到类型 \`${ctx.serializeTypeKey(ctx.substType(rawRecvTy))}\` 的 @operator("${op}")/${arity} 单态化实例`,
    span,
  );
}

/** D405 / FC-9：发射用户 @operator 调用（支持全部 14 串 / 15 形态 + 自动解引用 + 实参真实模态 + GC KA/KB 守卫） */
export function emitUserOperatorCall(
  ctx: C99CodegenCtx,
  op: string,
  recv: EmittedVal,
  recvExpr: Expr | null,
  argVals: readonly EmittedVal[],
  argExprs: readonly (Expr | null)[],
  resTy: TypeExpr,
  opCall: NonNullable<NonNullable<Expr["inst"]>["opCall"]> | undefined,
  span: SourceSpan,
  opNode?: object,
): EmittedVal {
  const opReserveGuards: string[] = [...emitArgGcGuards(ctx, recvExpr, recv)];
  argVals.forEach((v, i) => opReserveGuards.push(...emitArgGcGuards(ctx, argExprs[i] ?? null, v)));

  // 自动解引用 heap / gc / borrow / arena 接收者（`==` 仅解引用 heap，不剥离 gc/handle/arena）
  let effRecv = recv;
  let rTy = ctx.substType(recv.ty);
  if (rTy.kind === "TypeRef") {
    if (rTy.ctor === "heap" || (op !== "==" && rTy.ctor === "gc" && !rTy.params.includes("weak"))) {
      const innerTy = ctx.substType(rTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__oprc_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${recv.expr});`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      rTy = innerTy;
    } else if (op !== "==" && rTy.ctor === "borrow") {
      const innerTy = ctx.substType(rTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__opbc_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${recv.expr}).ptr);`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      rTy = innerTy;
    } else if (op !== "==" && rTy.ctor === "arena") {
      const aTmp = ctx.nextTmp("__opac_");
      const aDesc = ctx.lowerLayout(rTy);
      ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${recv.expr};`);
      const innerTy = ctx.substType(rTy.inner);
      const peekOp = tryFindMonoOperator(ctx, innerTy, op, 1 + argVals.length);
      const isMutSelf = peekOp?.decl.params[0]?.isSelf === true && peekOp.decl.params[0].mode === "mut";
      emitArenaSafeDirectCheck(ctx, aTmp, rTy as ArenaRefType, isMutSelf ? "write_single" : "read_field", span);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__opao_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${aTmp}.obj);`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      rTy = innerTy;
    }
  }

  const lookupTy = opCall?.recvTy !== undefined && opCall.recvTy !== null ? ctx.substType(opCall.recvTy) : rTy;
  const target = findMonoOperator(ctx, lookupTy, op, 1 + argVals.length, span);
  const actualModes = target.decl.params.map((p) => p.mode);
  const selfMode = actualModes[0] ?? null;
  if ((selfMode === "mut" || selfMode === "own") && recvExpr !== null) {
    const rn = extractRootIdentName(recvExpr);
    if (rn !== null) emitRcheckAssertUnborrowedIfRoot(ctx, rn, span);
  }
  return emitMonoFnCall(
    ctx,
    target,
    [effRecv, ...argVals],
    actualModes,
    [null, ...argVals.map(() => null)],
    resTy,
    span,
    opNode,
    "user_op",
    opReserveGuards,
  );
}

/** 标量关联常量求值（按 32/64 位 ptrBytes 精确生成） */
function tryEmitScalarAssocConst(ctx: C99CodegenCtx, typeName: string, member: string, resTy: TypeExpr): string | null {
  const P = ctx.ptrBytes;
  if (isIntTypeName(typeName)) {
    const bits = intBitWidth(typeName, P);
    const signed = isSignedIntName(typeName);
    if (member === "BITS") {
      const cT = ctx.lowerLayout(resTy).cTypeName;
      return `((${cT})${bits}u)`;
    }
    if (member === "MIN") {
      if (!signed) return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})0)`;
      return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})${signedMinMacro(bits)})`;
    }
    if (member === "MAX") {
      return `((${ctx.lowerLayout({ kind: "TypeName", path: [typeName], segArgs: [[]], span: VOID_TY.span }).cTypeName})${signed ? signedMaxMacro(bits) : unsignedMaxMacro(bits)})`;
    }
  }
  if (typeName === "f32") {
    if (member === "MIN") return `(-FLT_MAX)`;
    if (member === "MAX") return `FLT_MAX`;
    if (member === "MIN_POSITIVE") return `FLT_MIN`;
    if (member === "EPSILON") return `FLT_EPSILON`;
    if (member === "INFINITY") return `((float)INFINITY)`;
    if (member === "NEG_INFINITY") return `((float)-INFINITY)`;
    if (member === "NAN") return `((float)NAN)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})32u)`;
  }
  if (typeName === "f64") {
    if (member === "MIN") return `(-DBL_MAX)`;
    if (member === "MAX") return `DBL_MAX`;
    if (member === "MIN_POSITIVE") return `DBL_MIN`;
    if (member === "EPSILON") return `DBL_EPSILON`;
    if (member === "INFINITY") return `((double)INFINITY)`;
    if (member === "NEG_INFINITY") return `((double)-INFINITY)`;
    if (member === "NAN") return `((double)NAN)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})64u)`;
  }
  if (typeName === "char") {
    if (member === "MIN") return `((uint32_t)0u)`;
    if (member === "MAX") return `((uint32_t)0x10FFFFu)`;
    if (member === "REPLACEMENT_CHAR") return `((uint32_t)0xFFFDu)`;
    if (member === "BITS") return `((${ctx.lowerLayout(resTy).cTypeName})32u)`;
  }
  return null;
}

function emitFieldExpr(
  ctx: C99CodegenCtx,
  e: FieldExpr,
  expectedTy?: TypeExpr,
  arenaChainForceTemp?: boolean,
): EmittedVal {
  const hintResTy = e.ty !== undefined || expectedTy !== undefined ? exprTypeOf(ctx, e, expectedTy) : undefined;

  // 1. 模块限定常量 / 函数值（declKey；精确单态匹配 + 统一 TypeFn ABI 桥接，设计卡 FC-7/FC-8）
  if (e.declKey !== undefined) {
    const un = unameOfKey(e.declKey);
    const cd = ctx.constDecls.get(un);
    if (cd !== undefined) return emitExpr(ctx, cd.value, cd.type, true);
    const fnDecl = ctx.fns.get(un) ?? ctx.fns.get(e.name);
    if (fnDecl !== undefined && fnDecl.body !== null) {
      return emitNamedFnValue(ctx, fnDecl, e, expectedTy);
    }
  }

  // 2. 类型名作为接收者的静态路径（经中立层 resolveStaticTypePathHead 展开类型别名，关闭 D407 / 设计卡 FC-3）
  const staticPath = tryExtractStaticTypePath(e.target);
  const isLocalShadowed = staticPath !== null && ctx.lookupLocal(staticPath[0]!) !== null;
  if (staticPath !== null && !isLocalShadowed) {
    const resTy = hintResTy ?? exprTypeOf(ctx, e, expectedTy);
    const headName = staticPath[staticPath.length - 1]!;
    const targetDeclKey = exprDeclKeyOf(e.target);
    const resolvedHead = resolveStaticTypePathHead(
      staticPath,
      targetDeclKey,
      [],
      e.target.span,
      ctx.typeAliases,
      (t) => ctx.substType(t, undefined, undefined, undefined, undefined, false),
    );
    const resolvedHeadName = resolvedHead.kind === "TypeName" ? nomName(resolvedHead) : headName;
    const resolvedHeadShort =
      resolvedHead.kind === "TypeName" && resolvedHead.path.length > 0
        ? resolvedHead.path[resolvedHead.path.length - 1]!
        : headName;

    const scalarC = tryEmitScalarAssocConst(ctx, resolvedHeadShort, e.name, resTy);
    if (scalarC !== null) {
      return { expr: scalarC, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (resolvedHeadShort === "FaultCode" && FAULT_CODE_MAP[e.name] !== undefined) {
      return { expr: `((uint8_t)${FAULT_CODE_MAP[e.name]!})`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (resolvedHeadShort === "Ordering") {
      const tag = e.name === "Less" ? 0 : e.name === "Equal" ? 1 : 2;
      return { expr: `((uint8_t)${tag}u)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    // 关联常量 Struct.CONST / Enum.CONST（含经类型别名访问）
    const assocConst =
      ctx.constDecls.get(`${resolvedHeadName}.${e.name}`) ??
      (targetDeclKey !== undefined ? ctx.constDecls.get(`${unameOfKey(targetDeclKey)}.${e.name}`) : undefined) ??
      ctx.constDecls.get(`${resolvedHeadShort}.${e.name}`) ??
      ctx.constDecls.get(`${headName}.${e.name}`);
    if (assocConst !== undefined) {
      return emitExpr(ctx, assocConst.value, assocConst.type, true);
    }
    // 无载荷错误变体 ErrorType.Variant（含经类型别名访问）
    const errKey = targetDeclKey !== undefined ? unameOfKey(targetDeclKey) : headName;
    const errMeta =
      ctx.errorMetaByName.get(`${resolvedHeadName}.${e.name}`) ??
      ctx.errorMetaByName.get(`${errKey}.${e.name}`) ??
      ctx.errorMetaByName.get(`${resolvedHeadShort}.${e.name}`) ??
      ctx.errorMetaByName.get(`${headName}.${e.name}`);
    if (errMeta !== undefined) {
      return {
        expr: `((jn_error_t){ 0x${errMeta.code.toString(16).padStart(16, "0")}ULL, 0LL })`,
        ty: resTy,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }
    // 无载荷枚举变体 EnumType.Variant（唯一信任检查器写入的 resTy.declKey，用户枚举缺键失败关闭）
    if (resTy.kind === "TypeName" && ctx.enums.has(nomName(resTy))) {
      const refinedEnumTy = refineExpectedNominal(ctx, resTy, expectedTy);
      const enName = nomName(refinedEnumTy as TypeName);
      if (!PRELUDE_BUILTIN_NAMES.has(enName) && (refinedEnumTy as TypeName).declKey === undefined) {
        throw new C99CodegenError("ENUM_MISSING_DECL_KEY", `用户枚举 \`${enName}\` 的无载荷变体结果类型缺少前端 declKey`, e.span);
      }
      const desc = ctx.lowerLayout(refinedEnumTy);
      const vl = desc.enumVariants?.find((v) => v.name === e.name);
      if (vl !== undefined) {
        const isStructEnum = desc.enumHasNonZstPayload === true || (desc.cTypeDef !== null && desc.cTypeDef.includes("struct"));
        if (!isStructEnum) {
          return { expr: `((${desc.cTypeName})${vl.tagValue}u)`, ty: refinedEnumTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
        }
        return ownTempVal(ctx, `((${desc.cTypeName}){ .tag = ${vl.tagValue}u })`, refinedEnumTy, "ev");
      }
    }
    // 设计卡 FC-3：若路径头确为已知类型名却未命中任何静态成员/变体，立即失败关闭（禁掉入 emitIdentExpr 报假 UNRESOLVED_IDENT）
    const isKnownStaticTypeHead =
      ctx.structs.has(resolvedHeadName) ||
      ctx.enums.has(resolvedHeadName) ||
      ctx.errors.has(resolvedHeadName) ||
      isIntTypeName(resolvedHeadShort) ||
      isFloatTypeName(resolvedHeadShort) ||
      resolvedHeadShort === "char" ||
      resolvedHeadShort === "FaultCode" ||
      resolvedHeadShort === "Ordering";
    const isModuleConstHead =
      (targetDeclKey !== undefined && ctx.constDecls.has(unameOfKey(targetDeclKey))) ||
      ctx.constDecls.has(headName);
    if (isKnownStaticTypeHead && !isModuleConstHead) {
      throw new C99CodegenError(
        "UNKNOWN_STATIC_MEMBER",
        `类型 \`${resolvedHeadName}\` 不存在静态成员或无载荷变体 \`${e.name}\``,
        e.span,
      );
    }
  }

  // 3. 实例字段访问（支持窄化可空解包、heap/gc/borrow/arena @safe 自动解引用、元组 .p0、Range .start/.end、结构体字段）
  let base = emitExpr(ctx, e.target, undefined, false, false, arenaChainForceTemp);
  let baseTy = ctx.substType(base.ty);
  if (baseTy.kind === "TypeNullable") {
    const optDesc = ctx.lowerLayout(baseTy);
    const innerTy = ctx.substType(baseTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const unExpr = emitNullableUnwrapExpr(base.expr, optDesc);
    const unAddr =
      optDesc.kind === "nullable_tagged"
        ? (!optDesc.nullableInnerIsZst && base.addrExpr !== null ? `(&((${base.addrExpr})->val))` : null)
        : (optDesc.niche !== "bool_2" && base.addrExpr !== null && optDesc.cTypeName === innerDesc.cTypeName ? base.addrExpr : null);
    base = { expr: unExpr, ty: innerTy, tempAliveFlag: null, addrExpr: unAddr, sourceLocalAliveFlag: null };
    baseTy = innerTy;
  }
  if (baseTy.kind === "TypeRef" && (baseTy.ctor === "heap" || (baseTy.ctor === "gc" && !baseTy.params.includes("weak")))) {
    const innerTy = ctx.substType(baseTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__hd_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${base.expr});`);
    base = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    baseTy = innerTy;
  } else if (baseTy.kind === "TypeRef" && baseTy.ctor === "borrow") {
    const innerTy = ctx.substType(baseTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__bd_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${base.expr}).ptr);`);
    base = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    baseTy = innerTy;
  } else if (baseTy.kind === "TypeRef" && baseTy.ctor === "arena") {
    const aTmp = ctx.nextTmp("__afd_");
    const aDesc = ctx.lowerLayout(baseTy);
    ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${base.expr};`);
    emitArenaSafeDirectCheck(ctx, aTmp, baseTy as ArenaRefType, "read_field", e.span);
    const innerTy = ctx.substType(baseTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__apf_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${aTmp}.obj);`);
    base = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    baseTy = innerTy;
  }

  const baseDesc = ctx.lowerLayout(baseTy);
  const declaredFieldTy = lookupDeclaredFieldType(ctx, baseTy, e.name);
  const resTy = hintResTy ?? declaredFieldTy ?? exprTypeOf(ctx, e, expectedTy);
  // 若结构体/元组字段声明类型为 T? 但前端在该控制流分支已窄化为非空 T，物理 C 成员仍为 opt_T，须在此同步解包并保留原位 addrExpr
  const unwrapNarrowedFieldIfNeeded = (exprStr: string, addrStr: string | null): EmittedVal => {
    if (declaredFieldTy !== null && declaredFieldTy.kind === "TypeNullable" && resTy.kind !== "TypeNullable") {
      const optDesc = ctx.lowerLayout(declaredFieldTy);
      const innerTy = ctx.substType(declaredFieldTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const unExpr = emitNullableUnwrapExpr(exprStr, optDesc);
      const unAddr =
        optDesc.kind === "nullable_tagged"
          ? (!optDesc.nullableInnerIsZst && addrStr !== null ? `(&((${addrStr})->val))` : null)
          : (optDesc.niche !== "bool_2" && addrStr !== null && optDesc.cTypeName === innerDesc.cTypeName ? addrStr : null);
      return { expr: unExpr, ty: innerTy, tempAliveFlag: null, addrExpr: unAddr, sourceLocalAliveFlag: null };
    }
    return { expr: exprStr, ty: resTy, tempAliveFlag: null, addrExpr: addrStr, sourceLocalAliveFlag: null };
  };
  // 元组分量 .p0, .p1, ...
  if (baseTy.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(e.name);
    if (idx === null) throw new C99CodegenError("INVALID_TUPLE_FIELD", `非法元组字段：.${e.name}`, e.span);
    const cf = baseDesc.fields?.find((f) => f.declIndex === idx);
    if (cf === undefined || cf.omittedInC) {
      const fDesc = ctx.lowerLayout(resTy);
      return { expr: `((${fDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${cf.cFieldName})` : `((${base.expr}).${cf.cFieldName})`;
    const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${cf.cFieldName}))` : null;
    return unwrapNarrowedFieldIfNeeded(exprStr, addrStr);
  }

  // Range / RangeInclusive .start / .end
  if (baseTy.kind === "TypeName" && (nomName(baseTy) === "Range" || nomName(baseTy) === "RangeInclusive") && (e.name === "start" || e.name === "end")) {
    const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${e.name})` : `((${base.expr}).${e.name})`;
    const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${e.name}))` : null;
    return { expr: exprStr, ty: resTy, tempAliveFlag: null, addrExpr: addrStr, sourceLocalAliveFlag: null };
  }

  // 普通结构体字段
  const cf = baseDesc.fields?.find((f) => f.name === e.name);
  if (cf === undefined || cf.omittedInC) {
    const fDesc = ctx.lowerLayout(resTy);
    return { expr: `((${fDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const exprStr = base.addrExpr !== null ? `((${base.addrExpr})->${cf.cFieldName})` : `((${base.expr}).${cf.cFieldName})`;
  const addrStr = base.addrExpr !== null ? `(&((${base.addrExpr})->${cf.cFieldName}))` : null;
  return unwrapNarrowedFieldIfNeeded(exprStr, addrStr);
}

/** 查询结构体/元组/Range 成员的声明具体类型（供可选链逐跳投影、2c 函数字段直发与 .jni 契约缺 .ty 补齐共用） */
function lookupDeclaredFieldType(ctx: C99CodegenCtx, baseTy: TypeExpr, fieldName: string): TypeExpr | null {
  const bt = ctx.substType(baseTy);
  if (bt.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(fieldName);
    if (idx !== null && idx >= 0 && idx < bt.items.length) return ctx.substType(bt.items[idx]!);
    return null;
  }
  if (bt.kind === "TypeName") {
    const n = nomName(bt);
    if ((n === "Range" || n === "RangeInclusive") && (fieldName === "start" || fieldName === "end")) {
      const elem = lastTypeArgs(bt)[0];
      return elem !== undefined ? ctx.substType(elem) : null;
    }
    const st = ctx.structs.get(n);
    if (st !== undefined) {
      const fDecl = st.members.find((m) => m.kind === "FieldDecl" && m.name === fieldName);
      if (fDecl !== undefined && fDecl.kind === "FieldDecl") {
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(bt);
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        return ctx.substType(fDecl.type, env, bt, st.typeParams);
      }
    }
  }
  return null;
}

function exprDeclKeyOf(e: Expr): string | undefined {
  if (e.kind === "IdentExpr" || e.kind === "FieldExpr") return e.declKey;
  return undefined;
}

function tryExtractStaticTypePath(e: Expr): string[] | null {
  if (e.kind === "IdentExpr") {
    // 若局部作用域存在同名变量，则不是静态类型头
    return [e.name];
  }
  if (e.kind === "FieldExpr") {
    const p = tryExtractStaticTypePath(e.target);
    return p !== null ? [...p, e.name] : null;
  }
  return null;
}

/** 可选链 `a?.b?.c`（链式摊平按指针原地走跳防 UniqueMove 双重释放；支持左值 `T? ! E` 先传播 Result 与末段 `T?` 压平） */
function emitOptChainExpr(ctx: C99CodegenCtx, e: OptChainExpr): EmittedVal {
  // 1. 收集连续 OptChainExpr 链（不跨越中间带 coerce 或被 MODE=3 单独锚定临时根的节点）
  const chain: OptChainExpr[] = [];
  let rootExpr: Expr = e;
  while (rootExpr.kind === "OptChainExpr") {
    if (rootExpr !== e) {
      if (rootExpr.coerce !== undefined && rootExpr.coerce.length > 0) break;
      if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && ctx.activeFn?.gcShadowIndex?.tempSlotByNode.has(rootExpr)) break;
    }
    chain.unshift(rootExpr);
    rootExpr = rootExpr.target;
  }
  for (let i = 0; i < chain.length - 1; i += 1) {
    ctx.activeFn?.gcShadowIndex?.emittedExprs.add(chain[i]!);
  }

  const resTy = exprTypeOf(ctx, e);
  const resDesc = ctx.lowerLayout(resTy);

  // 2. 求值链根（若链根为 T? ! E，先执行 Result 早退传播并在 Ok 路径原地投影，不复制 UniqueMove）
  const rootVal = emitExpr(ctx, rootExpr);
  let curExpr = rootVal.expr;
  let curAddr: string | null = rootVal.addrExpr;
  let curTy = ctx.substType(rootVal.ty);

  if (curTy.kind === "TypeResult") {
    const iDesc = ctx.lowerLayout(curTy);
    const fn = ctx.activeFn!;
    const fnRetDesc = fn.retAbi.layout;
    ctx.emitLine(`if (!${emitResultIsOkExpr(rootVal.expr)}) {`);
    ctx.activeFn!.indent += 1;
    const errVar = ctx.nextTmp("__ocerr_");
    ctx.emitLine(`jn_error_t ${errVar} = ${emitResultExtractErrExpr(rootVal.expr, iDesc)};`);
    if (rootVal.tempAliveFlag !== null) {
      if (rootVal.tempCompRootAliveFlag && rootVal.tempCompRootAccessExpr) {
        ctx.emitLine(`if (${rootVal.tempCompRootAliveFlag}) { ${rootVal.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${rootVal.tempCompRootAccessExpr}); }`);
      }
      ctx.emitLine(`${rootVal.tempAliveFlag} = false;`);
      if (rootVal.tempShadowSlotIdx !== null && rootVal.tempShadowSlotIdx !== undefined) {
        emitGcShadowSetSlot(ctx, rootVal.tempShadowSlotIdx, "NULL", ctx.siteLit(e.span));
      }
    } else if (rootVal.sourceLocalAliveFlag !== null) {
      ctx.emitLine(`${rootVal.sourceLocalAliveFlag} = false;`);
      if (rootVal.sourceLocalGcRootRef !== null && rootVal.sourceLocalGcRootRef !== undefined) {
        emitGcClearRootRef(ctx, rootVal.sourceLocalGcRootRef, ctx.siteLit(e.span));
      }
    }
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
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    const okTy = ctx.substType(curTy.ok);
    curExpr = emitResultExtractOkExpr(rootVal.expr, iDesc);
    curAddr = !iDesc.resultOkIsVoidOrZst && rootVal.addrExpr !== null ? `(&((${rootVal.addrExpr})->u.ok))` : null;
    curTy = okTy;
  }

  if (curTy.kind !== "TypeNullable") {
    throw new C99CodegenError("OPT_CHAIN_BAD_TARGET", `可选链左值非可空类型（实得 ${curTy.kind}）`, chain[0]!.span);
  }

  const out = ownTempVal(ctx, emitNullableNullExpr(ctx, resDesc), resTy, "och");
  let openIfs = 0;

  for (let hopIdx = 0; hopIdx < chain.length; hopIdx += 1) {
    const hop = chain[hopIdx]!;
    if (curTy.kind === "TypeNullable") {
      const tDesc = ctx.lowerLayout(curTy);
      const isSome = emitNullableIsSomeExpr(ctx, curExpr, tDesc);
      ctx.emitLine(`if (${isSome}) {`);
      ctx.activeFn!.indent += 1;
      openIfs += 1;
      const innerTy = ctx.substType(curTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      if (tDesc.kind === "nullable_tagged") {
        if (curAddr === null) {
          const mat = ctx.nextTmp("__ocm_");
          ctx.emitLine(`${tDesc.cTypeName} ${mat} = ${curExpr};`);
          curAddr = `(&${mat})`;
        }
        if (tDesc.nullableInnerIsZst) {
          curAddr = null;
          curExpr = `((${innerDesc.cTypeName}){ 0u })`;
        } else {
          curAddr = `(&((${curAddr})->val))`;
          curExpr = `(*(${curAddr}))`;
        }
      } else if (tDesc.niche === "bool_2") {
        const iv = ctx.nextTmp("__oci_");
        ctx.emitLine(`bool ${iv} = ${emitNullableUnwrapExpr(curExpr, tDesc)};`);
        curExpr = iv;
        curAddr = `(&${iv})`;
      } else if (curAddr !== null && tDesc.cTypeName === innerDesc.cTypeName) {
        curExpr = `(*(${curAddr}))`;
      } else {
        const iv = ctx.nextTmp("__oci_");
        ctx.emitLine(`${innerDesc.cTypeName} ${iv} = ${emitNullableUnwrapExpr(curExpr, tDesc)};`);
        curExpr = iv;
        curAddr = `(&${iv})`;
      }
      curTy = innerTy;
    }

    // 自动解引用 heap / gc / borrow / arena
    if (curTy.kind === "TypeRef" && (curTy.ctor === "heap" || (curTy.ctor === "gc" && !curTy.params.includes("weak")))) {
      const innerTy = ctx.substType(curTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__ocp_");
      ctx.emitLine(`${cConstPtr(innerDesc.cTypeName)} ${p} = (${cConstPtr(innerDesc.cTypeName)})(${curExpr});`);
      curExpr = `(*${p})`;
      curAddr = p;
      curTy = innerTy;
    } else if (curTy.kind === "TypeRef" && curTy.ctor === "borrow") {
      const innerTy = ctx.substType(curTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__ocp_");
      ctx.emitLine(`${cConstPtr(innerDesc.cTypeName)} ${p} = (${cConstPtr(innerDesc.cTypeName)})((${curExpr}).ptr);`);
      curExpr = `(*${p})`;
      curAddr = p;
      curTy = innerTy;
    } else if (curTy.kind === "TypeRef" && curTy.ctor === "arena") {
      const aTmp = ctx.nextTmp("__oca_");
      const aDesc = ctx.lowerLayout(curTy);
      ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${curExpr};`);
      emitArenaSafeDirectCheck(ctx, aTmp, curTy as ArenaRefType, "read_field", hop.span);
      const innerTy = ctx.substType(curTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__ocp_");
      ctx.emitLine(`${cConstPtr(innerDesc.cTypeName)} ${p} = (${cConstPtr(innerDesc.cTypeName)})(${aTmp}.obj);`);
      curExpr = `(*${p})`;
      curAddr = p;
      curTy = innerTy;
    }

    // 投影当前跳字段（查声明字段真值类型，精确区分 Res 与 Res?）
    const baseDesc = ctx.lowerLayout(curTy);
    const declFieldTy = lookupDeclaredFieldType(ctx, curTy, hop.name);
    const hopResTy = exprTypeOf(ctx, hop);
    const fTy = declFieldTy ?? (hopResTy.kind === "TypeNullable" ? ctx.substType(hopResTy.inner) : hopResTy);
    const fDesc = ctx.lowerLayout(fTy);
    if (curTy.kind === "TypeTuple") {
      const idx = parseTupleFieldIndex(hop.name);
      const cf = idx !== null ? baseDesc.fields?.find((f) => f.declIndex === idx) : undefined;
      if (cf === undefined || cf.omittedInC) {
        curExpr = `((${fDesc.cTypeName}){ 0u })`;
        curAddr = null;
      } else if (curAddr !== null) {
        curAddr = `(&((${curAddr})->${cf.cFieldName}))`;
        curExpr = `(*(${curAddr}))`;
      } else {
        curExpr = `((${curExpr}).${cf.cFieldName})`;
        curAddr = null;
      }
    } else if (curTy.kind === "TypeName" && (nomName(curTy) === "Range" || nomName(curTy) === "RangeInclusive") && (hop.name === "start" || hop.name === "end")) {
      if (curAddr !== null) {
        curAddr = `(&((${curAddr})->${hop.name}))`;
        curExpr = `(*(${curAddr}))`;
      } else {
        curExpr = `((${curExpr}).${hop.name})`;
        curAddr = null;
      }
    } else {
      const cf = baseDesc.fields?.find((f) => f.name === hop.name);
      if (cf === undefined || cf.omittedInC) {
        curExpr = `((${fDesc.cTypeName}){ 0u })`;
        curAddr = null;
      } else if (curAddr !== null) {
        curAddr = `(&((${curAddr})->${cf.cFieldName}))`;
        curExpr = `(*(${curAddr}))`;
      } else {
        curExpr = `((${curExpr}).${cf.cFieldName})`;
        curAddr = null;
      }
    }
    curTy = fTy;
  }

  // 3. 末段赋值：若末段字段本身已是 TypeNullable 则直接压平赋入 out，否则包装一层 Nullable
  const termVal: EmittedVal = {
    expr: curExpr,
    ty: curTy,
    tempAliveFlag: null,
    addrExpr: curAddr,
    sourceLocalAliveFlag: null,
  };
  if (curTy.kind === "TypeNullable") {
    const coerced = coerceValToExpected(ctx, termVal, resTy, e.span);
    const owned = consumeValOwnership(ctx, coerced);
    ctx.emitLine(`${out.expr} = ${owned};`);
  } else {
    const innerResTy = resTy.kind === "TypeNullable" ? ctx.substType(resTy.inner) : resTy;
    const coerced = coerceValToExpected(ctx, termVal, innerResTy, e.span);
    const owned = consumeValOwnership(ctx, coerced);
    ctx.emitLine(`${out.expr} = ${emitNullableWrapExpr(owned, resDesc)};`);
  }

  for (let k = 0; k < openIfs; k += 1) {
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
  }
  return out;
}

function emitIndexExpr(ctx: C99CodegenCtx, e: IndexExpr, arenaChainForceTemp?: boolean): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);
  if (
    e.inst?.opCall !== undefined ||
    (e.target.ty !== undefined && tryFindMonoOperator(ctx, exprTypeOf(ctx, e.target), "[]", 2) !== null)
  ) {
    const target = emitExpr(ctx, e.target);
    const idx = emitExpr(ctx, e.index);
    return emitUserOperatorCall(ctx, "[]", target, e.target, [idx], [e.index], resTy, e.inst?.opCall, e.span, e);
  }

  const targetForce = arenaChainForceTemp !== undefined && !isRangeIndexExpr(ctx, e.index) ? arenaChainForceTemp : undefined;
  const target = emitExpr(ctx, e.target, undefined, false, false, targetForce);
  const idx = emitExpr(ctx, e.index);
  const tTy = ctx.substType(target.ty);
  const iTy = ctx.substType(idx.ty);

  // 范围切片 target[a..b] / target[a..=b]
  if (iTy.kind === "TypeName" && (nomName(iTy) === "Range" || nomName(iTy) === "RangeInclusive")) {
    const isInc = nomName(iTy) === "RangeInclusive";
    const r = ctx.nextTmp("__ir_");
    const rDesc = ctx.lowerLayout(iTy);
    ctx.emitLine(`${rDesc.cTypeName} ${r} = ${idx.expr};`);
    const st = ctx.nextTmp("__ist_");
    const ed = ctx.nextTmp("__ied_");
    ctx.emitLine(`int64_t ${st} = (int64_t)${r}.start;`);
    if (isInc) {
      ctx.emitLine(`if ((int64_t)${r}.end == INT64_MAX) __jn_panic_oob((int64_t)${r}.end, 0, ${site});`);
      ctx.emitLine(`int64_t ${ed} = (int64_t)${r}.end + 1;`);
    } else {
      ctx.emitLine(`int64_t ${ed} = (int64_t)${r}.end;`);
    }
    if (tTy.kind === "TypeRef" && tTy.ctor === "arena") {
      const aRefTy = tTy as ArenaRefType;
      const aVar = ctx.nextTmp("__iasl_");
      ctx.emitLine(`jn_arena_slice_ref_t ${aVar} = ${target.expr};`);
      ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, (int64_t)${aVar}.len, ${site});`);
      if (isArenaStrType(aRefTy, (x) => (x !== null ? ctx.resolveType(x) : null))) {
        const tmpS = ctx.nextTmp("__iastr_");
        ctx.emitLine(`jn_str_t ${tmpS} = { ${aVar}.len > 0u ? (const uint8_t*)${aVar}.ptr : __jn_str_empty().ptr, (uintptr_t)${aVar}.len };`);
        ctx.emitLine(`if (!__jn_str_is_char_boundary(${tmpS}, ${st}) || !__jn_str_is_char_boundary(${tmpS}, ${ed})) __jn_panic_oob(${st}, (int64_t)${aVar}.len, ${site});`);
        const newPtr = `((${ed} > ${st}) ? (void*)((uint8_t*)${aVar}.ptr + (size_t)${st}) : ${aVar}.ptr)`;
        return {
          expr: `((jn_arena_slice_ref_t){ ${aVar}.idx, ${aVar}.gen, ${newPtr}, (size_t)(${ed} - ${st}) })`,
          ty: resTy,
          tempAliveFlag: null,
          addrExpr: null,
          sourceLocalAliveFlag: null,
        };
      }
      const elemTy = aRefTy.inner.kind === "TypeSlice" ? ctx.substType(aRefTy.inner.elem) : ctx.substType(aRefTy.inner);
      const eDesc = ctx.lowerLayout(elemTy);
      const stride = eDesc.isZst ? 1 : eDesc.cSize;
      const newPtr = `((${ed} > ${st}) ? (void*)((uint8_t*)${aVar}.ptr + (size_t)${st} * (size_t)${stride}u) : ${aVar}.ptr)`;
      return {
        expr: `((jn_arena_slice_ref_t){ ${aVar}.idx, ${aVar}.gen, ${newPtr}, (size_t)(${ed} - ${st}) })`,
        ty: resTy,
        tempAliveFlag: null,
        addrExpr: null,
        sourceLocalAliveFlag: null,
      };
    }
    if (tTy.kind === "TypeName" && (nomName(tTy) === "String" || nomName(tTy) === "str" || nomName(tTy) === "literal")) {
      const s = ctx.nextTmp("__iss_");
      ctx.emitLine(`jn_str_t ${s} = ${target.expr};`);
      ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, (int64_t)jn_str_len(${s}), ${site});`);
      ctx.emitLine(`if (!__jn_str_is_char_boundary(${s}, ${st}) || !__jn_str_is_char_boundary(${s}, ${ed})) __jn_panic_oob(${st}, (int64_t)jn_str_len(${s}), ${site});`);
      const out = ctx.nextTmp("__isso_");
      const slen = ctx.nextTmp("__slen_");
      const sasc = ctx.nextTmp("__sasc_");
      const kIdx = ctx.nextTmp("__sk_");
      ctx.emitLine(`size_t ${slen} = (size_t)(${ed} - ${st});`);
      ctx.emitLine(`bool ${sasc} = jn_str_is_ascii(${s});`);
      ctx.emitLine(`if (!${sasc}) { ${sasc} = true; for (size_t ${kIdx} = 0u; ${kIdx} < ${slen}; ${kIdx}++) { if (${s}.ptr[(size_t)${st} + ${kIdx}] >= 0x80u) { ${sasc} = false; break; } } }`);
      ctx.emitLine(`jn_str_t ${out} = { ${slen} > 0u ? (${s}.ptr + (size_t)${st}) : __jn_str_empty().ptr, (${sasc} ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)${slen} };`);
      return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    // 切片/Vec/数组范围切片
    let baseDataPtr = "";
    let baseLenExpr = "";
    let elemTy: TypeExpr;
    if (tTy.kind === "TypeSlice") {
      elemTy = ctx.substType(tTy.elem);
      baseDataPtr = `(${target.expr}).data`;
      baseLenExpr = `(int64_t)(${target.expr}).meta`;
    } else if (tTy.kind === "TypeName" && nomName(tTy) === "Vec") {
      elemTy = ctx.substType(lastTypeArgs(tTy)[0]!);
      baseDataPtr = `(${target.expr}).data`;
      baseLenExpr = `(int64_t)(${target.expr}).len`;
    } else if (tTy.kind === "TypeArray") {
      elemTy = ctx.substType(tTy.elem);
      const ad = ctx.lowerLayout(tTy);
      const ptr = materializePtr(ctx, target, false);
      baseDataPtr = ad.isZst || (ad.arrayLen ?? 0) === 0 ? "NULL" : `(void*)((${ptr})->items)`;
      baseLenExpr = `(int64_t)${ad.arrayLen ?? 0}`;
    } else {
      throw new C99CodegenError("INDEX_SLICE_TARGET", `不支持的范围切片目标类型`, e.span);
    }
    const eDesc = ctx.lowerLayout(elemTy);
    const stride = eDesc.isZst ? 0 : eDesc.cSize;
    ctx.emitLine(`__jn_check_slice_range(${st}, ${ed}, ${baseLenExpr}, ${site});`);
    const slicePtr = stride === 0
      ? `(void*)(uintptr_t)${Math.max(eDesc.align, 1)}u`
      : `((${ed} > ${st}) ? (void*)((uint8_t*)(${baseDataPtr}) + (size_t)${st} * (size_t)${stride}u) : (void*)(uintptr_t)${Math.max(eDesc.align, 1)}u)`;
    return {
      expr: `((jn_slice_t){ ${slicePtr}, (uintptr_t)(${ed} - ${st}) })`,
      ty: resTy,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  // 标量下标索引（若目标绑定位于 R04 §5.3 uncheck 围栏列出集合内，走免检下标访问）
  let effTarget = target;
  let effTy = tTy;
  if (effTy.kind === "TypeRef" && effTy.ctor === "arena" && effTy.inner.kind === "TypeSlice") {
    const aVar = ctx.nextTmp("__aisl_");
    const iVar = ctx.nextTmp("__idx_");
    const elemTy = ctx.substType(effTy.inner.elem);
    const eDesc = ctx.lowerLayout(elemTy);
    const stride = eDesc.isZst ? 1 : eDesc.cSize;
    ctx.emitLine(`jn_arena_slice_ref_t ${aVar} = ${effTarget.expr};`);
    ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${aVar}.len, ${site});`);
    const elemRef = ctx.nextTmp("__aiel_");
    ctx.emitLine(`jn_arena_ref_t ${elemRef} = { ${aVar}.idx, ${aVar}.gen, (void*)((uint8_t*)${aVar}.ptr + (size_t)${iVar} * (size_t)${stride}u) };`);
    emitArenaSafeDirectCheck(ctx, elemRef, { kind: "TypeRef", ctor: "arena", params: effTy.params, inner: elemTy, span: e.span } as ArenaRefType, "read_copy", e.span);
    if (eDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const p = `((${eDesc.cTypeName}*)${elemRef}.obj)`;
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  if (effTy.kind === "TypeRef" && (effTy.ctor === "heap" || (effTy.ctor === "gc" && !effTy.params.includes("weak")))) {
    const innerTy = ctx.substType(effTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__igdrf_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${effTarget.expr});`);
    effTarget = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    effTy = innerTy;
  } else if (effTy.kind === "TypeRef" && effTy.ctor === "borrow") {
    const innerTy = ctx.substType(effTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__ibdrf_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${effTarget.expr}).ptr);`);
    effTarget = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    effTy = innerTy;
  } else if (effTy.kind === "TypeRef" && effTy.ctor === "arena") {
    const aTmp = ctx.nextTmp("__iadrf_");
    const aDesc = ctx.lowerLayout(effTy);
    ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${effTarget.expr};`);
    emitArenaSafeDirectCheck(ctx, aTmp, effTy as ArenaRefType, "read_field", e.span);
    const innerTy = ctx.substType(effTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    const p = ctx.nextTmp("__iapdrf_");
    ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${aTmp}.obj);`);
    effTarget = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    effTy = innerTy;
  }
  const isUncheckedSeq = e.target.kind === "IdentExpr" && ctx.activeFn!.uncheckSeqs.has(e.target.name);
  if (effTy.kind === "TypeArray") {
    const aDesc = ctx.lowerLayout(effTy);
    const eDesc = ctx.lowerLayout(effTy.elem);
    const n = aDesc.arrayLen ?? 0;
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${n}, ${site});`,
    );
    if (aDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    if (effTarget.addrExpr !== null) {
      const p = `(&((${effTarget.addrExpr})->items[${iVar}]))`;
      return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
    }
    return { expr: `((${effTarget.expr}).items[${iVar}])`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  if (effTy.kind === "TypeSlice") {
    const eDesc = ctx.lowerLayout(effTy.elem);
    const sl = ctx.nextTmp("__isl_");
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(`jn_slice_t ${sl} = ${effTarget.expr};`);
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${sl}.meta, ${site});`,
    );
    if (eDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const p = `(&((${eDesc.cTypeName}*)${sl}.data)[${iVar}])`;
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  if (effTy.kind === "TypeName" && nomName(effTy) === "Vec") {
    const elemTy = lastTypeArgs(effTy)[0]!;
    const eDesc = ctx.lowerLayout(elemTy);
    const v = ctx.nextTmp("__ivc_");
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(`jn_vec_t ${v} = ${effTarget.expr};`);
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)${v}.len, ${site});`,
    );
    if (eDesc.isZst) return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    const p = `(&((${eDesc.cTypeName}*)${v}.data)[${iVar}])`;
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }
  if (effTy.kind === "TypeName" && nomName(effTy) === "SlotBuf") {
    const elemTy = lastTypeArgs(effTy)[0]!;
    const eDesc = ctx.lowerLayout(elemTy);
    const prefix = ensureSlotBufHelperPrefix(ctx, elemTy);
    const sbPtr = materializePtr(ctx, effTarget, false);
    const p = ctx.nextTmp("__sbp_");
    ctx.emitLine(`${eDesc.cTypeName}* ${p} = ${prefix}_index_ptr(${sbPtr}, (int64_t)(${idx.expr}), ${site});`);
    return { expr: `(*${p})`, ty: resTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
  }

  throw new C99CodegenError("INDEX_UNSUPPORTED_TARGET", `不支持的索引目标类型`, e.span);
}

/** 显式标量转换 as<T>() / try_as<T>()（零 C11 浮点转整数 UB） */
function emitCastExpr(ctx: C99CodegenCtx, e: CastExpr): EmittedVal {
  const src = emitExpr(ctx, e.target);
  const srcTy = ctx.substType(src.ty);
  const toTy = ctx.substType(e.toType);
  const resTy = exprTypeOf(ctx, e);
  const srcName = srcTy.kind === "TypeName" ? nomName(srcTy) : "";
  const dstName = toTy.kind === "TypeName" ? nomName(toTy) : "";
  const dstDesc = ctx.lowerLayout(toTy);

  if (!e.checked) {
    // x.as<T>()
    if (isFloatTypeName(srcName) && isIntTypeName(dstName)) {
      const f = ctx.nextTmp("__cf_");
      const out = ctx.nextTmp("__ci_");
      const bits = intBitWidth(dstName, ctx.ptrBytes);
      const signed = isSignedIntName(dstName);
      const minExpr = signed ? `(double)${signedMinMacro(bits)}` : "0.0";
      const maxExpr = signed ? `(double)${signedMaxMacro(bits)}` : `(double)${unsignedMaxMacro(bits)}`;
      ctx.emitLine(`double ${f} = (double)(${src.expr}); ${dstDesc.cTypeName} ${out} = 0;`);
      ctx.emitLine(`if (isnan(${f})) ${out} = 0; else if (${f} <= ${minExpr}) ${out} = ${signed ? signedMinMacro(bits) : "0"}; else if (${f} >= ${maxExpr}) ${out} = ${signed ? signedMaxMacro(bits) : unsignedMaxMacro(bits)}; else ${out} = (${dstDesc.cTypeName})${f};`);
      return { expr: out, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    if (srcName === "bool" && isIntTypeName(dstName)) {
      return { expr: `((${dstDesc.cTypeName})((${src.expr}) ? 1 : 0))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    return { expr: `((${dstDesc.cTypeName})(${src.expr}))`, ty: toTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // x.try_as<T>() -> T ! CastError（失败返回 CastError.OutOfRange）
  const resDesc = ctx.lowerLayout(resTy);
  const out = ctx.nextTmp("__ta_");
  const errMeta = lookupErrorVariantMeta(ctx, "CastError", "OutOfRange");
  const errInit = `((jn_error_t){ 0x${errMeta.code.toString(16).padStart(16, "0")}ULL, 0LL })`;
  ctx.emitLine(`${resDesc.cTypeName} ${out} = ${emitResultErrExpr(errInit, resDesc)};`);
  const sv = ctx.nextTmp("__tas_");
  const srcDesc = ctx.lowerLayout(srcTy);
  ctx.emitLine(`${srcDesc.cTypeName} ${sv} = (${src.expr});`);

  if (dstName === "char") {
    if (isSignedIntName(srcName)) {
      ctx.emitLine(`if (${sv} >= 0 && (uint64_t)${sv} <= 0x10FFFFULL && !((uint64_t)${sv} >= 0xD800ULL && (uint64_t)${sv} <= 0xDFFFULL)) { uint32_t __c = (uint32_t)${sv}; ${out} = ${emitResultOkExpr("__c", resDesc)}; }`);
    } else if (isUnsignedIntName(srcName)) {
      ctx.emitLine(`if ((uint64_t)${sv} <= 0x10FFFFULL && !((uint64_t)${sv} >= 0xD800ULL && (uint64_t)${sv} <= 0xDFFFULL)) { uint32_t __c = (uint32_t)${sv}; ${out} = ${emitResultOkExpr("__c", resDesc)}; }`);
    }
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  if (isIntTypeName(srcName) && isIntTypeName(dstName)) {
    const srcSigned = isSignedIntName(srcName);
    const dstSigned = isSignedIntName(dstName);
    const dstBits = intBitWidth(dstName, ctx.ptrBytes);
    if (srcSigned && dstSigned) {
      ctx.emitLine(`if ((int64_t)${sv} >= (int64_t)${signedMinMacro(dstBits)} && (int64_t)${sv} <= (int64_t)${signedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else if (srcSigned && !dstSigned) {
      ctx.emitLine(`if (${sv} >= 0 && (uint64_t)${sv} <= (uint64_t)${unsignedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else if (!srcSigned && dstSigned) {
      ctx.emitLine(`if ((uint64_t)${sv} <= (uint64_t)${signedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    } else {
      ctx.emitLine(`if ((uint64_t)${sv} <= (uint64_t)${unsignedMaxMacro(dstBits)}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    }
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  if (isFloatTypeName(srcName) && isIntTypeName(dstName)) {
    const dstBits = intBitWidth(dstName, ctx.ptrBytes);
    const dstSigned = isSignedIntName(dstName);
    const lo = dstSigned ? `(double)${signedMinMacro(dstBits)}` : "0.0";
    const hi = dstSigned ? `(double)${signedMaxMacro(dstBits)}` : `(double)${unsignedMaxMacro(dstBits)}`;
    ctx.emitLine(`if (isfinite((double)${sv}) && (double)${sv} >= ${lo} && (double)${sv} <= ${hi}) { ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
    return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 其余标量 try_as 视为总是成功
  ctx.emitLine(`{ ${dstDesc.cTypeName} __v = (${dstDesc.cTypeName})${sv}; ${out} = ${emitResultOkExpr("__v", resDesc)}; }`);
  return { expr: out, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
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
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    if (fn.isTestFn) {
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
    ? emitBlock(ctx, e.body, skipResult ? undefined : resTy, discardResult)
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

/** 将 `a && b && c` 按原 AST 对象身份摊平为合取项列表（零浅拷贝） */
export function flattenAndConjuncts(c: Expr): Expr[] {
  return c.kind === "BinaryExpr" && c.op === "&&"
    ? [...flattenAndConjuncts(c.left), ...flattenAndConjuncts(c.right)]
    : [c];
}

/** 判断条件表达式顶层或 `&&` 合取链中是否包含 `IsTestExpr` */
export function condContainsIsTest(c: Expr): boolean {
  return flattenAndConjuncts(c).some((q) => q.kind === "IsTestExpr");
}

/**
 * 消费型 own 模式（`some(own x)` / `ok(own x)` / `E.V(own x)` 等）在整条匹配命中后统一失活宿主并清零 GC 根（R08 §4.3、FC-17）。
 * 严守 FnShadowPlan.nullifyPoints 单一真值源：若 MODE==3 下具名宿主存在 GC 根却查不到 own_move 点，立即抛 GC_OWN_MOVE_NULLIFY_MISSING 失败关闭。
 */
export function consumeMatchedScrutineeIfOwned(
  ctx: C99CodegenCtx,
  scrut: EmittedVal,
  pat: Pattern,
  astNode: object,
  span: SourceSpan,
): void {
  if (!patternContainsOwn(pat)) return;
  const site = ctx.siteLit(span);
  if (scrut.tempAliveFlag !== null) {
    if (
      scrut.tempCompRootAliveFlag !== null &&
      scrut.tempCompRootAliveFlag !== undefined &&
      scrut.tempCompRootAccessExpr !== null &&
      scrut.tempCompRootAccessExpr !== undefined
    ) {
      ctx.emitLine(`if (${scrut.tempCompRootAliveFlag}) { ${scrut.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${scrut.tempCompRootAccessExpr}); }`);
    }
    ctx.emitLine(`${scrut.tempAliveFlag} = false;`);
    if (scrut.tempShadowSlotIdx !== null && scrut.tempShadowSlotIdx !== undefined) {
      emitGcShadowSetSlot(ctx, scrut.tempShadowSlotIdx, "NULL", site);
    }
  }
  if (scrut.sourceLocalAliveFlag !== null) {
    ctx.emitLine(`${scrut.sourceLocalAliveFlag} = false;`);
  }
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && ctx.activeFn?.gcShadowIndex !== null) {
    const nullified = emitGcNullifyPointsForNode(ctx, astNode, site, "own_move");
    if (!nullified && scrut.sourceLocalGcRootRef !== null && scrut.sourceLocalGcRootRef !== undefined) {
      throw new C99CodegenError(
        "GC_OWN_MOVE_NULLIFY_MISSING",
        `消费型 own 模式缺少具名宿主 \`${scrut.sourceLocalName ?? "<scrut>"}\` 的 FnShadowPlan.nullifyPoints(own_move)`,
        span,
      );
    }
  }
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
    const tv = emitBlock(ctx, e.then, isVoid ? undefined : resTy, discardResult);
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
        ? emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult)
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
  const tv = emitBlock(ctx, e.then, isVoid ? undefined : resTy, discardResult);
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
      ? emitBlock(ctx, e.elseBranch, isVoid ? undefined : resTy, discardResult)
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
      ? emitBlock(ctx, arm.body, isVoid ? undefined : resTy, discardResult)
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

/** 构造表达式（结构体、枚举记录变体、错误记录变体、标量、数组），内置部分构造事务回滚与结构体 invariant 检查 */
function emitConstructExpr(ctx: C99CodegenCtx, e: ConstructExpr, expectedTy?: TypeExpr): EmittedVal {
  let resTy = exprTypeOf(ctx, e, expectedTy);
  if (e.head.kind === "RecordHead") {
    resTy = refineExpectedNominal(ctx, resTy, expectedTy);
  }

  // 1. 标量构造 i64 { 1 }
  if (e.head.kind === "ScalarHead") {
    const desc = ctx.lowerLayout(resTy);
    if (e.init.kind === "PosInits" && e.init.items.length > 0) {
      const v = emitExpr(ctx, e.init.items[0]!, resTy);
      return { expr: `((${desc.cTypeName})(${v.expr}))`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    return { expr: `((${desc.cTypeName})0)`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }

  // 2. 数组构造 [N]T { fill } 或 [N]T { a, b, ... }
  if (e.head.kind === "ArrayHead") {
    const desc = ctx.lowerLayout(resTy);
    const n = desc.arrayLen ?? 0;
    const elemTy = resTy.kind === "TypeArray" ? ctx.substType(resTy.elem) : ctx.substType(e.head.elem);
    const out = ownTempVal(ctx, `((${desc.cTypeName}){ 0 })`, resTy, "arr");
    // 事务期间如果部分元素已构造成，后续元素可能触发故障/传播，逐项先存在临时槽（自动受帧清理保护！）
    if (e.init.kind === "FillInit") {
      if (n > 0 && !desc.isZst) {
        const fv = coerceValToExpected(ctx, emitExpr(ctx, e.init.value, elemTy), elemTy, e.init.value.span);
        const cloneFn = ctx.classifyDrop(elemTy) !== "none" ? ensureCloneFn(ctx, elemTy) : null;
        for (let i = 0; i < n; i += 1) {
          if (i === n - 1) {
            ctx.emitLine(`${out.expr}.items[${i}] = ${consumeValOwnership(ctx, fv)};`);
          } else if (cloneFn !== null) {
            const fp = materializePtr(ctx, fv, false);
            ctx.emitLine(`${out.expr}.items[${i}] = ${cloneFn}(${fp});`);
          } else {
            ctx.emitLine(`${out.expr}.items[${i}] = ${fv.expr};`);
          }
        }
      }
      return out;
    }
    if (e.init.kind === "PosInits") {
      // 先逐项求值进临时帧槽（中途失败/传播时已构槽自动逆序析构！），全部成功后再一次性搬入目标数组！
      const evaluated: EmittedVal[] = [];
      for (const it of e.init.items) {
        evaluated.push(coerceValToExpected(ctx, emitExpr(ctx, it, elemTy), elemTy, it.span));
      }
      if (!desc.isZst) {
        evaluated.forEach((ev, idx) => {
          ctx.emitLine(`${out.expr}.items[${idx}] = ${consumeValOwnership(ctx, ev)};`);
        });
      }
      return out;
    }
    return out;
  }

  // 3. RecordHead：可能是 错误记录变体 / 枚举记录变体 / 结构体
  const headPath = e.head.type.path;
  // 3a. 错误记录变体（经中立层 resolveStaticTypePathHead 展开错误类型别名，关闭 D407 / 设计卡 FC-5）
  if (resTy.kind === "TypeName" && (ctx.errors.has(nomName(resTy)) || nomName(resTy) === "AnyError")) {
    const vName = headPath[headPath.length - 1]!;
    let ownerName = headPath.length >= 2 ? headPath[headPath.length - 2]! : nomName(resTy);
    if (headPath.length >= 2) {
      const ownerPath = headPath.slice(0, -1);
      const ownerDeclKey =
        e.head.type.declKey !== undefined && (e.head.type.declSegs === undefined || e.head.type.declSegs === ownerPath.length)
          ? e.head.type.declKey
          : undefined;
      const resolvedOwner = resolveStaticTypePathHead(
        ownerPath,
        ownerDeclKey,
        [],
        e.head.type.span,
        ctx.typeAliases,
        (t) => ctx.resolveType(t),
      );
      if (resolvedOwner.kind === "TypeName") {
        ownerName = nomName(resolvedOwner);
      }
    }
    const meta =
      ctx.errorMetaByName.get(`${nomName(resTy)}.${vName}`) ??
      ctx.errorMetaByName.get(`${ownerName}.${vName}`) ??
      lookupErrorVariantMeta(ctx, ownerName, vName);
    return emitErrorRecordConstruct(ctx, meta, e.init, resTy, e.span);
  }

  // 3b. 枚举记录变体（唯一信任检查器写入的 resTy.declKey，用户枚举缺键失败关闭）
  if (resTy.kind === "TypeName" && ctx.enums.has(nomName(resTy))) {
    const enName = nomName(resTy);
    if (!PRELUDE_BUILTIN_NAMES.has(enName) && resTy.declKey === undefined) {
      throw new C99CodegenError("ENUM_MISSING_DECL_KEY", `用户枚举 \`${enName}\` 的记录变体结果类型缺少前端 declKey`, e.span);
    }
    const en = ctx.enums.get(enName)!;
    const vName = headPath[headPath.length - 1]!;
    const vIdx = en.variants.findIndex((v) => v.name === vName);
    const desc = ctx.lowerLayout(resTy);
    const vl = desc.enumVariants?.[vIdx];
    if (vIdx < 0 || vl === undefined) {
      throw new C99CodegenError("ENUM_VARIANT_NOT_FOUND", `找不到枚举变体：${vName}`, e.span);
    }
    const vDecl = en.variants[vIdx]!;
    const env = new Map<string, TypeExpr>();
    const args = lastTypeArgs(resTy);
    en.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });
    const fieldVals = new Map<string, EmittedVal>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) {
        const rf = vDecl.recordPayload?.find((r) => r.name === fi.name);
        const ft = rf !== undefined ? ctx.substType(rf.type, env, resTy, en.typeParams) : undefined;
        // 关键：所有字段先求值托管在临时帧槽，全部成功后再搬入结果结构体——实现零泄漏部分构造回滚！
        fieldVals.set(fi.name, coerceValToExpected(ctx, emitExpr(ctx, fi.value, ft), ft, fi.value.span));
      }
    }
    // 补齐枚举记录变体省略字段默认值（对齐结构体 3c 的部分构造事务回滚模型，设计卡 FC-10）
    ctx.withSubstScope({ typeEnv: env, typeParams: en.typeParams, selfType: resTy }, () => {
      for (const rf of vDecl.recordPayload ?? []) {
        if (fieldVals.has(rf.name)) continue;
        const ft = ctx.substType(rf.type, env, resTy, en.typeParams);
        if (rf.default !== null) {
          fieldVals.set(rf.name, coerceValToExpected(ctx, emitExpr(ctx, rf.default, ft, true), ft, rf.default.span));
        } else {
          const defFn = ensureDefaultFn(ctx, ft);
          fieldVals.set(rf.name, ownTempVal(ctx, `${defFn}()`, ft, `df_${rf.name}`));
        }
      }
    });
    const tmp = ctx.nextTmp("__evc_");
    ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
    ctx.emitLine(`${tmp}.tag = ${vl.tagValue}u;`);
    for (const [fname, fval] of fieldVals) {
      const cf = vl.fields.find((f) => f.name === fname);
      const owned = consumeValOwnership(ctx, fval);
      if (cf !== undefined && !cf.omittedInC) {
        ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${owned};`);
      }
    }
    return ownTempVal(ctx, tmp, resTy, "evr");
  }

  // 3c. 结构体构造（支持字段默认值、部分构造回滚、结构体 invariant 契约检查）
  if (resTy.kind === "TypeName" && ctx.structs.has(nomName(resTy))) {
    const st = ctx.structs.get(nomName(resTy))!;
    const desc = ctx.lowerLayout(resTy);
    const env = new Map<string, TypeExpr>();
    const args = lastTypeArgs(resTy);
    st.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });

    const provided = new Map<string, Expr>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) provided.set(fi.name, fi.value);
    }

    // 严格按求值序计算全部字段（显式给出按字面序，缺失字段按默认表达式）——所有中间结果托管在临时帧槽，
    // 任意字段触发 `?` 或故障时，之前已构造的临时槽按 LIFO 逆序自动析构，实现 ConstructTxnPlan 零泄漏回滚！
    const evaled = new Map<string, EmittedVal>();
    if (e.init.kind === "FieldInits") {
      for (const fi of e.init.items) {
        const declF = st.members.find((m) => m.kind === "FieldDecl" && m.name === fi.name);
        const ft = declF !== undefined && declF.kind === "FieldDecl" ? ctx.substType(declF.type, env, resTy, st.typeParams) : undefined;
        evaled.set(fi.name, coerceValToExpected(ctx, emitExpr(ctx, fi.value, ft), ft, fi.value.span));
      }
    }
    ctx.withSubstScope({ typeEnv: env, typeParams: st.typeParams, selfType: resTy }, () => {
      for (const m of st.members) {
        if (m.kind !== "FieldDecl") continue;
        if (evaled.has(m.name)) continue;
        const ft = ctx.substType(m.type, env, resTy, st.typeParams);
        if (m.default !== null) {
          evaled.set(m.name, coerceValToExpected(ctx, emitExpr(ctx, m.default, ft, true), ft, m.default.span));
        } else {
          const defFn = ensureDefaultFn(ctx, ft);
          evaled.set(m.name, ownTempVal(ctx, `${defFn}()`, ft, `df_${m.name}`));
        }
      }
    });

    // 全部字段求值成功后一次性组装，并将各字段临时槽移交给结果槽
    const tmp = ctx.nextTmp("__stc_");
    ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
    for (const m of st.members) {
      if (m.kind !== "FieldDecl") continue;
      const fv = evaled.get(m.name)!;
      const owned = consumeValOwnership(ctx, fv);
      const cf = desc.fields?.find((f) => f.name === m.name);
      if (cf !== undefined && !cf.omittedInC) {
        ctx.emitLine(`${tmp}.${cf.cFieldName} = ${owned};`);
      }
    }
    const result = ownTempVal(ctx, tmp, resTy, "st");

    // 结构体 invariant 契约检查（如果失败，result 已托管在帧槽中，故障拆栈时自动释放；严格切换并还原类型环境，FC-9）
    const invExprs: Expr[] = [];
    for (const m of st.members) {
      if (m.kind === "InvariantClause") invExprs.push(m.expr);
      else if (m.kind === "InvariantBlock") invExprs.push(...m.exprs);
    }
    if (invExprs.length > 0) {
      ctx.pushScope();
      ctx.registerLocal({
        name: "self",
        cName: result.expr,
        accessExpr: result.expr,
        aliveFlagExpr: null,
        ty: resTy,
        layout: desc,
        passKind: "value",
        dropAction: "none",
        isBorrowBinding: true,
        scopeDepth: ctx.currentScopeDepth(),
      });
      ctx.withSubstScope({ typeEnv: env, typeParams: st.typeParams, selfType: resTy }, () => {
        for (const inv of invExprs) {
          const iv = emitExpr(ctx, inv, undefined, true);
          ctx.emitLine(`if (!(${iv.expr})) __jn_contract_fail("invariant", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(st.name)}, "invariant", ${ctx.siteLit(inv.span)}, "ensure struct invariant holds");`);
        }
      });
      ctx.popScope();
    }
    return result;
  }

  throw new C99CodegenError("CONSTRUCT_UNRESOLVED", `无法解析构造表达式`, e.span);
}

/**
 * 关闭 D418：在当前 `pub` 实例方法入口 / 正常出口 / `mut self` 错误出口（raise / ?）检查宿主结构体 `invariant` 断言。
 * 复用 `structInvariantWeavePolicy` 唯一判定；`externalExpr = true` 防 GC 模式重复求值误报。
 */
export function emitActiveFnStructInvariantCheck(
  ctx: C99CodegenCtx,
  phase: "entry" | "exit" | "raise",
): void {
  const fn = ctx.activeFn;
  if (fn === null || fn.structInvariant === undefined || fn.structInvariant === null) return;
  const { st, invExprs, selfType, policy } = fn.structInvariant;
  const shouldRun = phase === "entry" ? policy.entry : phase === "exit" ? policy.exit : policy.raiseExit;
  if (!shouldRun || invExprs.length === 0) return;
  const selfArgs = selfType.kind === "TypeName" ? lastTypeArgs(selfType) : [];
  const env = new Map<string, TypeExpr>();
  st.typeParams.forEach((tp, idx) => {
    if (selfArgs[idx] !== undefined) env.set(tp.name, ctx.substType(selfArgs[idx]!));
  });
  ctx.withSubstScope({ typeEnv: env, typeParams: st.typeParams, selfType }, () => {
    for (const inv of invExprs) {
      const mark = ctx.activeFn!.frameSlots.length;
      const iv = emitExpr(ctx, inv, undefined, true);
      ctx.emitLine(
        `if (!(${iv.expr})) __jn_contract_fail("invariant", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(st.name)}, "invariant", ${ctx.siteLit(inv.span)}, "ensure struct invariant holds");`,
      );
      emitTempDropsSince(ctx, mark);
    }
  });
}

/** 构造错误记录变体（节点分配或 <=8B 标量位打包；在堆节点分配前先补齐全部字段默认值，设计卡 FC-10） */
function emitErrorRecordConstruct(
  ctx: C99CodegenCtx,
  meta: ErrorVariantMeta,
  init: ConstructExpr["init"],
  resTy: TypeExpr,
  span: SourceSpan,
): EmittedVal {
  const expectedByName = new Map<string, TypeExpr>();
  for (const sf of meta.scalarFields) expectedByName.set(sf.name, sf.ty);
  for (const stf of meta.stringFields) expectedByName.set(stf.name, stf.ty);

  const vals = new Map<string, EmittedVal>();
  if (init.kind === "FieldInits") {
    for (const fi of init.items) {
      vals.set(fi.name, emitExpr(ctx, fi.value, expectedByName.get(fi.name)));
    }
  }
  // 事务安全：全部缺失字段默认值先求值到临时槽（堆节点分配之前），任一默认表达式故障时零泄漏
  for (const sf of meta.scalarFields) {
    if (vals.has(sf.name)) continue;
    if (sf.defaultExpr !== null) {
      vals.set(sf.name, emitExpr(ctx, sf.defaultExpr, sf.ty, true));
    }
  }
  for (const stf of meta.stringFields) {
    if (vals.has(stf.name)) continue;
    if (stf.defaultExpr !== null) {
      vals.set(stf.name, emitExpr(ctx, stf.defaultExpr, stf.ty, true));
    } else {
      const defFn = ensureDefaultFn(ctx, stf.ty);
      vals.set(stf.name, ownTempVal(ctx, `${defFn}()`, stf.ty, `df_${stf.name}`));
    }
  }
  if (meta.hasParent && meta.parentFieldName !== null && !vals.has(meta.parentFieldName) && meta.parentDefaultExpr !== null) {
    vals.set(meta.parentFieldName, emitExpr(ctx, meta.parentDefaultExpr, undefined, true));
  }

  const codeLit = `0x${meta.code.toString(16).padStart(16, "0")}ULL`;
  if (!meta.hasNode) {
    if (meta.scalarFields.length === 0) {
      return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, 0LL })`, resTy, "err");
    }
    const buf = ctx.nextTmp("__epb_");
    const raw = ctx.nextTmp("__epr_");
    ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
    let off = 0;
    for (const sf of meta.scalarFields) {
      const sz = ctx.lowerLayout(sf.ty).logicalSize;
      const fv = vals.get(sf.name);
      if (fv !== undefined) {
        const t = ctx.nextTmp("__eps_");
        ctx.emitLine(`${sf.cType} ${t} = ${fv.expr}; memcpy(${buf} + ${off}u, &${t}, (size_t)${sz}u);`);
      }
      off += sz;
    }
    ctx.emitLine(`int64_t ${raw} = 0LL; memcpy(&${raw}, ${buf}, 8u);`);
    return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, ${raw} })`, resTy, "err");
  }

  // 节点堆分配
  const nodeName = meta.nodeStructName!;
  const np = ctx.nextTmp("__enp_");
  ctx.emitLine(`${nodeName}* ${np} = (${nodeName}*)__jn_alloc_at(sizeof(${nodeName}), _Alignof(${nodeName}), ${ctx.siteLit(span)});`);
  ctx.emitLine(`memset(${np}, 0, sizeof(${nodeName}));`);
  for (const sf of meta.scalarFields) {
    const fv = vals.get(sf.name);
    if (fv !== undefined) ctx.emitLine(`${np}->${sanitizeCIdent(sf.name)} = ${fv.expr};`);
  }
  for (const stf of meta.stringFields) {
    const fv = vals.get(stf.name);
    if (fv !== undefined) {
      const owned = consumeValOwnership(ctx, fv);
      ctx.emitLine(`${np}->${sanitizeCIdent(stf.name)} = ${owned};`);
    }
  }
  if (meta.hasParent && meta.parentFieldName !== null) {
    const pv = vals.get(meta.parentFieldName);
    if (pv !== undefined) {
      const owned = consumeValOwnership(ctx, pv);
      ctx.emitLine(`${np}->parent = ${owned};`);
    }
  }
  return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, (int64_t)(intptr_t)${np} })`, resTy, "err");
}

function emitArrayLitExpr(ctx: C99CodegenCtx, e: ArrayLitExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const desc = ctx.lowerLayout(resTy);
  const elemTy = resTy.kind === "TypeArray" ? ctx.substType(resTy.elem) : (e.items[0]?.ty ?? VOID_TY);
  // 事务安全：全部元素先求值到临时槽，全部成功后再写入结果数组
  const evals: EmittedVal[] = [];
  for (const it of e.items) evals.push(coerceValToExpected(ctx, emitExpr(ctx, it, elemTy), elemTy, it.span));
  const tmp = ctx.nextTmp("__alit_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  if (!desc.isZst) {
    evals.forEach((ev, idx) => {
      ctx.emitLine(`${tmp}.items[${idx}] = ${consumeValOwnership(ctx, ev)};`);
    });
  }
  return ownTempVal(ctx, tmp, resTy, "arrl");
}

function emitTupleExpr(ctx: C99CodegenCtx, e: TupleExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  if (e.items.length === 0) return makeVoidVal();
  const desc = ctx.lowerLayout(resTy);
  const evals: EmittedVal[] = [];
  e.items.forEach((it, idx) => {
    const itTy = resTy.kind === "TypeTuple" ? resTy.items[idx] : undefined;
    evals.push(coerceValToExpected(ctx, emitExpr(ctx, it, itTy), itTy, it.span));
  });
  const tmp = ctx.nextTmp("__tup_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  evals.forEach((ev, idx) => {
    const owned = consumeValOwnership(ctx, ev);
    const cf = desc.fields?.find((f) => f.declIndex === idx);
    if (cf !== undefined && !cf.omittedInC) {
      ctx.emitLine(`${tmp}.${cf.cFieldName} = ${owned};`);
    }
  });
  return ownTempVal(ctx, tmp, resTy, "tup");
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

/** 栈闭包 `fn[...]`、堆闭包 `new heap fn[...]` 与托管闭包 `new gc fn[...]` */
function emitClosureExpr(ctx: C99CodegenCtx, e: ClosureExpr, mode: "stack" | "heap" | "gc", outerTy?: TypeExpr): EmittedVal {
  const isOwnedEnv = mode !== "stack";
  const isHeap = mode === "heap";
  const isGc = mode === "gc";
  const fnTy = outerTy !== undefined ? ctx.substType(outerTy) : exprTypeOf(ctx, e);
  const innerFnTy = fnTy.kind === "TypeRef" && (fnTy.ctor === "heap" || fnTy.ctor === "gc") ? ctx.substType(fnTy.inner) : fnTy;
  if (innerFnTy.kind !== "TypeFn") {
    throw new C99CodegenError("CLOSURE_BAD_TYPE", `闭包表达式类型非 TypeFn`, e.span);
  }

  const cid = ctx.nextClosureId();
  const envStructName = `__jn_clenv_${cid}_t`;
  const fnName = `__jn_clfn_${cid}`;
  const dropFnName = isHeap ? `__jn_cldrop_${cid}` : null;
  const ubuf = ctx.getUnitBuf(ctx.activeUnitKey);

  const captures: {
    readonly name: string;
    readonly fieldName: string;
    readonly mode: "mut" | "own" | "copy" | null;
    readonly ty: TypeExpr;
    readonly cFieldType: string;
    readonly isPtrField: boolean;
    readonly dropAction: ReturnType<C99CodegenCtx["classifyDrop"]>;
    readonly initExpr: string;
  }[] = [];

  for (const cap of e.captures) {
    const fieldName = `c_${sanitizeCIdent(cap.name)}`;
    let capTy: TypeExpr;
    let initExpr: string;
    if (cap.init !== null) {
      const iv = emitExpr(ctx, cap.init);
      capTy = iv.ty;
      // 显式捕获初值（含栈闭包 `fn[s = q]`）在环境结构体内按拥有值字段存放并参与析构，须统一 consumeValOwnership（修 E0345-P63 ASan UAF）
      initExpr = consumeValOwnership(ctx, iv);
      emitGcNullifyPointsForNode(ctx, cap.init, ctx.siteLit(cap.init.span), "own_move");
    } else {
      const loc = ctx.lookupLocal(cap.name);
      if (loc === null) throw new C99CodegenError("CLOSURE_CAP_MISSING", `未找到闭包捕获变量 \`${cap.name}\``, cap.span);
      capTy = loc.ty;
      if (cap.mode === "mut") {
        emitRcheckAssertUnborrowedIfRoot(ctx, cap.name, cap.span);
        initExpr = loc.passKind === "mut_ptr" ? loc.accessExpr : `&(${loc.accessExpr})`;
      } else if (cap.mode === "own") {
        emitRcheckAssertUnborrowedIfRoot(ctx, cap.name, cap.span);
        if (loc.aliveFlagExpr !== null) ctx.emitLine(`${loc.aliveFlagExpr} = false;`);
        if (!emitGcNullifyPointsForNode(ctx, cap, ctx.siteLit(cap.span), "own_move")) {
          emitGcClearRootRef(ctx, loc.gcRootRef, ctx.siteLit(cap.span));
        }
        initExpr = loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`;
      } else if (cap.mode === "copy") {
        const val = loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`;
        const cl = ensureCloneFn(ctx, capTy);
        const ptr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
        initExpr = ctx.classifyDrop(capTy) !== "none" ? `${cl}(${ptr})` : val;
      } else {
        // 默认只读捕获：栈闭包按 const T*，堆/GC 闭包默认按值/拷贝
        if (isOwnedEnv) {
          const ptr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
          const cl = ensureCloneFn(ctx, capTy);
          initExpr = ctx.classifyDrop(capTy) !== "none" ? `${cl}(${ptr})` : (loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`);
        } else {
          initExpr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
        }
      }
    }
    const cDesc = ctx.lowerLayout(capTy);
    const isPtrField = !isOwnedEnv && (cap.mode === "mut" || (cap.mode === null && cap.init === null));
    const cFieldType = isPtrField ? (cap.mode === "mut" ? `${cDesc.cTypeName}*` : `${cConstPtr(cDesc.cTypeName)}`) : cDesc.cTypeName;
    const dropAct = isPtrField ? "none" : ctx.classifyDrop(capTy);
    captures.push({ name: cap.name, fieldName, mode: cap.mode, ty: capTy, cFieldType, isPtrField, dropAction: dropAct, initExpr });
  }

  // 环境结构体定义放公共头（jn_common.c 里的 gc 闭包 trace/detach 需要见到 typedef）
  const structLines = [`typedef struct ${envStructName} {`];
  if (captures.length === 0) {
    structLines.push(`  uint8_t _empty;`);
  } else {
    for (const c of captures) structLines.push(`  ${c.cFieldType} ${c.fieldName};`);
  }
  structLines.push(`} ${envStructName};`);
  ctx.bufTypedefs.push(structLines.join("\n"));

  // 参数与返回 ABI（复用单一 lowerFnTypeAbi 真值）
  const { params: paramAbis, ret: retAbi } = lowerFnTypeAbi(
    ctx,
    innerFnTy,
    e.params.map((p) => p.name),
  );

  const cParams = ["void* __env_raw", ...paramAbis.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`)];
  ubuf.privateFwdDecls.push(`static ${retAbi.cReturnType} ${fnName}(${cParams.join(", ")});`);

  if (isHeap && dropFnName !== null) {
    ubuf.privateFwdDecls.push(`static void ${dropFnName}(void* __env_raw);`);
    const dLines: string[] = [
      `static void ${dropFnName}(void* __env_raw) {`,
      `  ${envStructName}* __e = (${envStructName}*)__env_raw;`,
      `  if (__e == NULL) return;`,
    ];
    for (let i = captures.length - 1; i >= 0; i -= 1) {
      const c = captures[i]!;
      const df = ensureDropFn(ctx, c.ty);
      if (df !== null && c.dropAction !== "none") {
        dLines.push(`  ${df}(&__e->${c.fieldName});`);
      }
    }
    dLines.push(`  __jn_free(__e, sizeof(${envStructName}), _Alignof(${envStructName}));`, `}`);
    ubuf.helpers.push(dLines.join("\n"));
  }

  const record: ClosureRecord = {
    id: cid,
    expr: e,
    envStructName,
    fnName,
    dropFnName,
    isHeap: isOwnedEnv,
    captures,
    paramAbis,
    retAbi,
    typeEnv: new Map(ctx.activeFn?.typeEnv ?? []),
    selfType: ctx.activeFn?.selfType ?? null,
  };
  ctx.emittedClosures.push(record);
  emitClosureBodyDef(ctx, record);

  if (isGc) {
    emitGcSafepointAuditForNode(ctx, e, "gc_alloc", ctx.siteLit(e.span), true);
    const typeIdx = registerGcClosureEnvType(ctx, record);
    const envPtr = ctx.nextTmp("__genv_");
    ctx.emitLine(
      `${envStructName}* ${envPtr} = (${envStructName}*)__jn_gc_alloc_fn((uint16_t)${typeIdx}u, sizeof(${envStructName}), _Alignof(${envStructName}), ${ctx.siteLit(e.span)});`,
    );
    ctx.emitLine(`memset(${envPtr}, 0, sizeof(${envStructName}));`);
    for (const c of captures) ctx.emitLine(`${envPtr}->${c.fieldName} = ${c.initExpr};`);
    return ownTempVal(ctx, `((jn_fn_gc_t){ (void*)${envPtr}, (void*)${fnName} })`, fnTy, "gfn");
  }

  if (isHeap) {
    const envPtr = ctx.nextTmp("__henv_");
    ctx.emitLine(`${envStructName}* ${envPtr} = (${envStructName}*)__jn_alloc_at(sizeof(${envStructName}), _Alignof(${envStructName}), ${ctx.siteLit(e.span)});`);
    ctx.emitLine(`memset(${envPtr}, 0, sizeof(${envStructName}));`);
    for (const c of captures) ctx.emitLine(`${envPtr}->${c.fieldName} = ${c.initExpr};`);
    return ownTempVal(ctx, `((jn_fn_heap_t){ (void*)${envPtr}, (void*)${fnName}, ${dropFnName!} })`, fnTy, "hfn");
  }

  // 栈闭包：若存在 own/copy 等需析构捕获，或 MODE=3 下值捕获含强 GC，将 env 结构体托管至当前词法作用域清理帧
  const hasGcValCap =
    ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 &&
    captures.some((c) => c.dropAction !== "none" && typeMayContainStrongGc(ctx, c.ty));
  const needsStackEnvDrop = captures.some((c) => c.dropAction !== "none");
  if (needsStackEnvDrop || hasGcValCap) {
    const stackDropFn = `__jn_sclenv_drop_${cid}`;
    ubuf.privateFwdDecls.push(`static void ${stackDropFn}(${envStructName}* __e);`);
    const sdLines: string[] = [
      `static void ${stackDropFn}(${envStructName}* __e) {`,
      `  if (__e == NULL) return;`,
    ];
    for (let i = captures.length - 1; i >= 0; i -= 1) {
      const c = captures[i]!;
      if (c.dropAction === "none") continue;
      const df = ensureDropFn(ctx, c.ty);
      if (df !== null) {
        sdLines.push(`  ${df}(&__e->${c.fieldName});`);
      }
    }
    sdLines.push(`}`);
    ubuf.helpers.push(sdLines.join("\n"));

    const slot = ctx.allocCustomFrameSlot("clenv", envStructName, stackDropFn, false);
    ctx.emitLine(`memset(&(${slot.accessExpr}), 0, sizeof(${slot.accessExpr}));`);
    for (const c of captures) ctx.emitLine(`${slot.accessExpr}.${c.fieldName} = ${c.initExpr};`);
    ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
    if (hasGcValCap) {
      const envTypeIdx = registerGcClosureEnvType(ctx, record);
      bindClosureEnvGcRoot(ctx, e, slot.accessExpr, envStructName, envTypeIdx, ctx.siteLit(e.span));
    }
    return {
      expr: `((jn_fn_stack_t){ (void*)&(${slot.accessExpr}), (void*)${fnName} })`,
      ty: fnTy,
      tempAliveFlag: null,
      addrExpr: null,
      sourceLocalAliveFlag: null,
    };
  }

  const envVar = ctx.nextTmp("__senv_");
  ctx.emitLine(`${envStructName} ${envVar}; memset(&${envVar}, 0, sizeof(${envVar}));`);
  for (const c of captures) ctx.emitLine(`${envVar}.${c.fieldName} = ${c.initExpr};`);
  return {
    expr: `((jn_fn_stack_t){ (void*)&${envVar}, (void*)${fnName} })`,
    ty: fnTy,
    tempAliveFlag: null,
    addrExpr: null,
    sourceLocalAliveFlag: null,
  };
}

/** 公共实参管线阶段 A：单个 CallArg 统一求值（rcheck 写前断言 + own *p 拆箱 + 调用期 arena ro_arg 链 + GC KA/KB 守卫与两阶段 Reserve 槽收集，设计卡 FC-1..FC-3/FC-6） */
function emitSingleCallArg(
  ctx: C99CodegenCtx,
  a: CallArg,
  targetParamMode: "mut" | "own" | null,
  arenaCallScoped: boolean,
  expectedTy?: TypeExpr,
  reserveGuardSlots?: string[],
): EmittedVal {
  const effMode = a.mode ?? targetParamMode ?? null;
  if (effMode === "mut" || effMode === "own") {
    const rn = extractRootIdentName(a.value);
    if (rn !== null) emitRcheckAssertUnborrowedIfRoot(ctx, rn, a.span);
  }
  // 形态 1：`f(own *p)` 拆箱（与 emitOwnExpr 共享 emitOwnUnboxHeap；若已被 OwnExpr 包裹则不重复拆箱）
  let v: EmittedVal;
  if (a.mode === "own" && a.value.kind === "UnaryExpr" && a.value.op === "*") {
    v = emitOwnUnboxHeap(ctx, a.value, a, a.span, true);
  } else {
    v = emitExprWithArenaParent(ctx, a.value, { kind: "CallArg", mode: a.mode }, expectedTy, arenaCallScoped).val;
  }
  if (effMode !== "mut") {
    v = coerceValToExpected(ctx, v, expectedTy, a.span);
  }
  const enteredReserve = emitArgGcGuards(ctx, a.value, v);
  if (reserveGuardSlots !== undefined && enteredReserve.length > 0) {
    reserveGuardSlots.push(...enteredReserve);
  }
  return v;
}

/** 公共实参管线阶段 B：按 ABI 编排实参、执行两阶段 Reserve→Write 守卫升级与安全点审计后原子移交 own 所有权与清零 GC 根（设计卡 FC-3/FC-6） */
function marshalAndHandoffCallArgs(
  ctx: C99CodegenCtx,
  argVals: readonly EmittedVal[],
  argModes: readonly ("mut" | "own" | null)[],
  callArgs: readonly (CallArg | null)[],
  paramAbis: readonly (Pick<CParamAbi, "passKind" | "mode"> | null)[],
  leadingCArgs: readonly string[],
  callNode: object | null,
  safepointReason: SafepointReason,
  span: SourceSpan,
  calleeName: string,
  reserveGuardSlots: readonly string[] = [],
): string[] {
  const cArgs: string[] = [...leadingCArgs];
  const pendingOwnHandoffs: { readonly av: EmittedVal; readonly arg: CallArg | null }[] = [];
  for (let idx = 0; idx < argVals.length; idx += 1) {
    const av = argVals[idx];
    if (av === undefined) throw new C99CodegenError("CALL_ARITY_MISMATCH", `调用 \`${calleeName}\` 参数个数不匹配`, span);
    const pAbi = paramAbis[idx] ?? null;
    const callArg = callArgs[idx] ?? null;
    if (pAbi?.passKind === "by_mut_ptr") {
      cArgs.push(materializePtr(ctx, av, true));
    } else if (pAbi?.passKind === "by_const_ptr") {
      cArgs.push(materializePtr(ctx, av, false));
    } else {
      const isOwn =
        pAbi?.mode === "own" ||
        argModes[idx] === "own" ||
        (callArg !== null && isOwnConsumedArgExpr(ctx, callArg.value));
      if (isOwn) {
        if (av.tempAliveFlag === null && av.sourceLocalAliveFlag === null && ctx.classifyDrop(av.ty) !== "none" && sharedValueType(ctx.predIndex, av.ty) === "yes") {
          const retained = ownTempVal(ctx, consumeValOwnership(ctx, av), av.ty, "ownret");
          pendingOwnHandoffs.push({ av: retained, arg: callArg });
          cArgs.push(retained.expr);
        } else {
          pendingOwnHandoffs.push({ av, arg: callArg });
          cArgs.push(av.expr);
        }
      } else {
        cArgs.push(av.expr);
      }
    }
  }

  // 两阶段 GC 守卫升级（Reserve -> Write，设计卡 FC-6）：全部实参求值完毕、真正进入被调前按进入顺序逐条升级
  if (reserveGuardSlots.length > 0) {
    const upgradeSite = ctx.siteLit(span);
    for (const gAccess of reserveGuardSlots) {
      emitGcGuardUpgradeSlot(ctx, gAccess, upgradeSite);
    }
  }
  // 安全点审计先于所有权交接（交接后立即入被调帧，中间无分配安全点；被调方释放该对象时主调影子槽已为 NULL）
  emitGcSafepointAuditForNode(ctx, callNode, safepointReason, ctx.siteLit(span), true);
  for (const h of pendingOwnHandoffs) {
    const hSite = ctx.siteLit(h.arg?.span ?? span);
    if (h.av.tempAliveFlag !== null) {
      if (h.av.tempCompRootAliveFlag !== null && h.av.tempCompRootAliveFlag !== undefined && h.av.tempCompRootAccessExpr !== null && h.av.tempCompRootAccessExpr !== undefined) {
        ctx.emitLine(`if (${h.av.tempCompRootAliveFlag}) { ${h.av.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${h.av.tempCompRootAccessExpr}); }`);
      }
      ctx.emitLine(`${h.av.tempAliveFlag} = false;`);
    } else if (h.av.sourceLocalAliveFlag !== null) {
      ctx.emitLine(`${h.av.sourceLocalAliveFlag} = false;`);
      if (h.av.sourceLocalGcRootRef !== null && h.av.sourceLocalGcRootRef !== undefined) {
        emitGcClearRootRef(ctx, h.av.sourceLocalGcRootRef, hSite);
      }
    }
    if (h.av.tempShadowSlotIdx !== null && h.av.tempShadowSlotIdx !== undefined) {
      emitGcShadowSetSlot(ctx, h.av.tempShadowSlotIdx, "NULL", hSite);
    }
    if (h.av.tempCompRootSlotId !== null && h.av.tempCompRootSlotId !== undefined) {
      emitGcCompRootUnlinkBySlotId(ctx, h.av.tempCompRootSlotId, hSite);
    }
    if (h.arg !== null) {
      emitGcNullifyPointsForNode(ctx, h.arg, ctx.siteLit(h.arg.span), "own_move");
    }
  }
  return cArgs;
}

/** 从单态化函数声明推算具体返回类型（供外部 .jni 契约表达式缺 e.ty 时兜底） */
function monoReturnTypeOf(ctx: C99CodegenCtx, mono: MonoFnInst): TypeExpr {
  const ret = mono.decl.ret;
  if (ret === null) return VOID_TY;
  const monoTypeParams = mono.typeParams ?? [...(mono.implDecl?.typeParams ?? []), ...mono.decl.typeParams];
  const okTy = ctx.substType(ret.type, mono.typeEnv ?? new Map(), mono.selfType, monoTypeParams);
  if (ret.error !== null) {
    return {
      kind: "TypeResult",
      ok: okTy,
      error: ret.error,
      span: ret.span,
    };
  }
  return okTy;
}

/** 6 路径统一调用分派（外层统一管理调用期 arena 守卫水位；三值 isViewType === "no" 才允许调用返回即释，设计卡 FC-11） */
function emitCallExpr(ctx: C99CodegenCtx, e: CallExpr): EmittedVal {
  const hintResTy = e.ty !== undefined ? ctx.substType(e.ty) : undefined;
  const callGuardMark = ctx.activeFn!.frameSlots.length;
  const callScopedHint = hintResTy !== undefined ? isViewType(ctx.predIndex, hintResTy) === "no" : false;
  const out = emitCallExprInner(ctx, e, hintResTy, callScopedHint);
  if (isViewType(ctx.predIndex, out.ty) === "no") {
    emitArenaTempGuardDropsSince(ctx, callGuardMark);
  }
  return out;
}

function emitCallExprInner(ctx: C99CodegenCtx, e: CallExpr, hintResTy: TypeExpr | undefined, arenaCallScoped: boolean): EmittedVal {
  const site = ctx.siteLit(e.span);
  const requireResTy = (): TypeExpr => hintResTy ?? exprTypeOf(ctx, e);

  // 路径 1：裸标识符调用（局部函数值变量 / ok / err / 内建自由函数 / 用户顶层函数；设计卡 FC-13 用户声明优先于内建）
  if (e.callee.kind === "IdentExpr") {
    const name = e.callee.name;
    // 1b. 先检查是否是局部函数值/闭包变量（遮蔽同名顶层函数及内建名）
    const loc = ctx.lookupLocal(name);
    if (loc !== null) {
      const fnVal = emitIdentExpr(ctx, e.callee);
      return emitIndirectFnCall(ctx, fnVal, e.args, requireResTy(), e.span, e, arenaCallScoped);
    }

    // 1a. ok(v) / err(e)（仅无用户 declKey 且返回 TypeResult 时走内建构造，遵循用户裁定 D268）
    if (name === "ok" && e.callee.declKey === undefined && hintResTy?.kind === "TypeResult") {
      const rDesc = ctx.lowerLayout(hintResTy);
      if (e.args.length === 0) return ownTempVal(ctx, emitResultOkExpr(null, rDesc), hintResTy, "rok");
      const v = emitSingleCallArg(ctx, e.args[0]!, "own", arenaCallScoped, hintResTy.ok);
      return ownTempVal(ctx, emitResultOkExpr(consumeValOwnership(ctx, v), rDesc), hintResTy, "rok");
    }
    if (name === "err" && e.callee.declKey === undefined && hintResTy?.kind === "TypeResult") {
      const rDesc = ctx.lowerLayout(hintResTy);
      const ev = emitSingleCallArg(ctx, e.args[0]!, "own", arenaCallScoped);
      return ownTempVal(ctx, emitResultErrExpr(consumeValOwnership(ctx, ev), rDesc), hintResTy, "rerr");
    }

    // 1c-0. std.mem 原语（__jn_mem_swap / __jn_mem_replace / __jn_mem_take，仅限官方 std 包且无用户 declKey）
    const stdMemIntr =
      e.callee.declKey === undefined && ctx.activeFn !== null
        ? stdMemIntrinsicOf(name, splitPkgModKey(ctx.activeFn.modKey).pkgId)
        : null;
    if (stdMemIntr === "swap") {
      const memReserve: string[] = [];
      const a = emitSingleCallArg(ctx, e.args[0]!, "mut", arenaCallScoped, undefined, memReserve);
      const b = emitSingleCallArg(ctx, e.args[1]!, "mut", arenaCallScoped, undefined, memReserve);
      for (const gAccess of memReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
      const aDesc = ctx.lowerLayout(a.ty);
      if (!aDesc.isZst) {
        const pa = materializePtr(ctx, a, true);
        const pb = materializePtr(ctx, b, true);
        const tmp = ctx.nextTmp("__mswp_");
        ctx.emitLine(`${aDesc.cTypeName} ${tmp} = *(${pa}); *(${pa}) = *(${pb}); *(${pb}) = ${tmp};`);
      }
      return makeVoidVal();
    }
    if (stdMemIntr === "replace") {
      const resTy = requireResTy();
      const memReserve: string[] = [];
      const dst = emitSingleCallArg(ctx, e.args[0]!, "mut", arenaCallScoped, undefined, memReserve);
      const src = emitSingleCallArg(ctx, e.args[1]!, "own", arenaCallScoped, undefined, memReserve);
      for (const gAccess of memReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
      const dDesc = ctx.lowerLayout(dst.ty);
      const ownedSrc = consumeValOwnership(ctx, src);
      if (dDesc.isZst) {
        return { expr: `((${dDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
      }
      const pd = materializePtr(ctx, dst, true);
      const oldVar = ctx.nextTmp("__mrep_");
      ctx.emitLine(`${dDesc.cTypeName} ${oldVar} = *(${pd});`);
      ctx.emitLine(`*(${pd}) = ${ownedSrc};`);
      return ownTempVal(ctx, oldVar, resTy, "mrep");
    }
    if (stdMemIntr === "take") {
      const resTy = requireResTy();
      const memReserve: string[] = [];
      const dst = emitSingleCallArg(ctx, e.args[0]!, "mut", arenaCallScoped, undefined, memReserve);
      for (const gAccess of memReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
      const dDesc = ctx.lowerLayout(dst.ty);
      const pd = materializePtr(ctx, dst, true);
      const oldVar = ctx.nextTmp("__mtak_");
      ctx.emitLine(`${dDesc.cTypeName} ${oldVar} = *(${pd});`);
      ctx.emitLine(`*(${pd}) = ${emitNullableNullExpr(ctx, dDesc)};`);
      return ownTempVal(ctx, oldVar, resTy, "mtak");
    }

    // 1c. 内建自由函数（仅在无用户声明 declKey 时走内建分派，遵循用户裁定 D268，设计卡 FC-13）
    if (
      e.callee.declKey === undefined &&
      ["print", "println", "assert", "dyn_type_id", "enable_dynamic_pool", "get_literal", "create_literal", "panic", "unreachable"].includes(name)
    ) {
      const resTy = requireResTy();
      const bReserve: string[] = [];
      const bArgs: BuiltinCallArg[] = e.args.map((a) => {
        const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped, undefined, bReserve);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty, mode: a.mode };
      });
      for (const gAccess of bReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
      const r = tryEmitBuiltinFreeCall(ctx, name, bArgs, resTy, e.span);
      if (r !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, r, resTy, "bfn");
      }
    }

    // 1d. 用户顶层具名函数（严格依赖前端 declKey，禁用裸名回退，防止跨模块同名碰撞）
    if (e.callee.declKey === undefined) {
      throw new C99CodegenError("UNRESOLVED_IDENT", `用户函数调用 \`${name}\` 缺少前端 declKey`, e.span);
    }
    const fnKey = unameOfKey(e.callee.declKey);
    const fnDecl = ctx.fns.get(fnKey);
    if (fnDecl !== undefined) {
      const typeArgs = (e.inst?.call?.dictArgs ?? e.typeArgs ?? []).map((t) => ctx.substType(t));
      const mono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
      const resTy = hintResTy ?? monoReturnTypeOf(ctx, mono);
      return emitCallWithNamedReorder(ctx, mono, null, e.args, resTy, e.span, e, arenaCallScoped);
    }
    throw new C99CodegenError("UNRESOLVED_IDENT", `找不到函数声明 \`${fnKey}\``, e.span);
  }

  // 路径 2/3/4/5：成员路径调用 `target.method(...)`
  if (e.callee.kind === "FieldExpr") {
    const fieldName = e.callee.name;
    const targetExpr = e.callee.target;

    // 2a. 模块限定自由函数 `mod.foo(...)`（declKey 在 FieldExpr 上）
    if (e.callee.declKey !== undefined) {
      const fnKey = unameOfKey(e.callee.declKey);
      const fnDecl = ctx.fns.get(fnKey);
      if (fnDecl !== undefined) {
        const typeArgs = (e.inst?.call?.dictArgs ?? e.typeArgs ?? []).map((t) => ctx.substType(t));
        const mono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
        const resTy = hintResTy ?? monoReturnTypeOf(ctx, mono);
        return emitCallWithNamedReorder(ctx, mono, null, e.args, resTy, e.span, e, arenaCallScoped);
      }
    }

    // 2b. 静态类型头调用（经中立层 resolveStaticTypePathHead 展开类型别名，关闭 D407 / 设计卡 FC-4）
    const staticPath = tryExtractStaticTypePath(targetExpr);
    const isLocalShadowed = staticPath !== null && ctx.lookupLocal(staticPath[0]!) !== null;
    if (staticPath !== null && !isLocalShadowed) {
      const headShort = staticPath[staticPath.length - 1]!;
      const targetDeclKey = exprDeclKeyOf(targetExpr);
      const subImplArgs = (e.inst?.call?.implArgs ?? []).map((t) => ctx.substType(t));
      const resolvedHead = resolveStaticTypePathHead(
        staticPath,
        targetDeclKey,
        subImplArgs,
        targetExpr.span,
        ctx.typeAliases,
        (t) => ctx.substType(t, undefined, undefined, undefined, undefined, false),
      );
      const resolvedHeadName = resolvedHead.kind === "TypeName" ? nomName(resolvedHead) : headShort;
      const resolvedHeadShort =
        resolvedHead.kind === "TypeName" && resolvedHead.path.length > 0
          ? resolvedHead.path[resolvedHead.path.length - 1]!
          : headShort;

      // SlotPut.Placed / SlotPut.Full
      if (resolvedHeadShort === "SlotPut" && (fieldName === "Placed" || fieldName === "Full")) {
        const resTy = requireResTy();
        const desc = ctx.lowerLayout(resTy);
        const v0 = emitSingleCallArg(ctx, e.args[0]!, fieldName === "Full" ? "own" : null, arenaCallScoped);
        const tmp = ctx.nextTmp("__sp_");
        ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
        if (fieldName === "Placed") {
          ctx.emitLine(`${tmp}.tag = 0u; ${tmp}.u.placed = (intptr_t)(${v0.expr});`);
        } else {
          ctx.emitLine(`${tmp}.tag = 1u;`);
          const elemTy = resTy.kind === "TypeName" ? lastTypeArgs(resTy)[0] : undefined;
          if (elemTy === undefined || !ctx.lowerLayout(elemTy).isZst) {
            ctx.emitLine(`${tmp}.u.full = ${consumeValOwnership(ctx, v0)};`);
          }
        }
        return ownTempVal(ctx, tmp, resTy, "sput");
      }

      // 错误元组变体构造 E.V(...)（含经类型别名 EA.V(...)）
      const errKey = targetDeclKey !== undefined ? unameOfKey(targetDeclKey) : headShort;
      const errMeta =
        ctx.errorMetaByName.get(`${resolvedHeadName}.${fieldName}`) ??
        ctx.errorMetaByName.get(`${errKey}.${fieldName}`) ??
        ctx.errorMetaByName.get(`${resolvedHeadShort}.${fieldName}`) ??
        ctx.errorMetaByName.get(`${headShort}.${fieldName}`);
      if (errMeta !== undefined) {
        return emitErrorTupleConstruct(ctx, errMeta, e.args, requireResTy(), e.span, arenaCallScoped);
      }

      // 枚举元组变体构造 Enum.V(...)（唯一信任检查器写入的 resTy.declKey，用户枚举缺键失败关闭）
      if (hintResTy !== undefined && hintResTy.kind === "TypeName" && ctx.enums.has(nomName(hintResTy))) {
        const enName = nomName(hintResTy);
        if (!PRELUDE_BUILTIN_NAMES.has(enName) && hintResTy.declKey === undefined) {
          throw new C99CodegenError("ENUM_MISSING_DECL_KEY", `用户枚举 \`${enName}\` 的元组变体结果类型缺少前端 declKey`, e.span);
        }
        const en = ctx.enums.get(enName)!;
        const vIdx = en.variants.findIndex((v) => v.name === fieldName);
        if (vIdx >= 0) {
          return emitEnumTupleConstruct(ctx, en, vIdx, hintResTy, e.args, e.span, arenaCallScoped);
        }
      }

      // 静态关联函数（先试用户单态化方法，再试内建静态方法；若 hostTy 为未归约的具体关联形态如 `f64.NAN`，则是值常量而非类型头，跳过静态分派直落 2c 实例调用）
      const hostTy: TypeExpr =
        e.inst?.call?.recvTy !== undefined && e.inst.call.recvTy !== null
          ? ctx.substType(e.inst.call.recvTy)
          : resolvedHead;
      if (!isConcreteAssocProj(hostTy)) {
        const hostImplArgs = subImplArgs.length > 0 ? subImplArgs : (hostTy.kind === "TypeName" ? lastTypeArgs(hostTy) : []);

        const userStatic = tryFindMonoMethod(ctx, hostTy, fieldName, hostImplArgs, e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span);
        if (userStatic !== null) {
          const resTy = hintResTy ?? monoReturnTypeOf(ctx, userStatic);
          return emitCallWithNamedReorder(ctx, userStatic, null, e.args, resTy, e.span, e, arenaCallScoped);
        }

        const resTy = requireResTy();
        const bStaticReserve: string[] = [];
        const bArgs: BuiltinCallArg[] = e.args.map((a) => {
          const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped, undefined, bStaticReserve);
          return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty, mode: a.mode };
        });
        for (const gAccess of bStaticReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
        if (resolvedHeadShort === "BumpArena") {
          const aStatic = tryEmitBumpArenaStaticCall(ctx, fieldName, bArgs, e.span);
          if (aStatic !== null) {
            return ownTempVal(ctx, aStatic, resTy, "bar");
          }
        }
        const bStatic = tryEmitBuiltinStaticCall(ctx, hostTy, fieldName, bArgs, resTy, e.span);
        if (bStatic !== null) {
          if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
          return ownTempVal(ctx, bStatic, resTy, "bst");
        }
      }
      // 设计卡 FC-4：已知静态类型头未命中任何静态调用时失败关闭（不掉入 2c 实例求值报假 UNRESOLVED_IDENT）
      const isKnownStaticCallHead =
        ctx.structs.has(resolvedHeadName) ||
        ctx.enums.has(resolvedHeadName) ||
        ctx.errors.has(resolvedHeadName) ||
        resolvedHeadShort === "BumpArena" ||
        resolvedHeadShort === "SlotPut";
      const isModuleConstHead =
        (targetDeclKey !== undefined && ctx.constDecls.has(unameOfKey(targetDeclKey))) ||
        ctx.constDecls.has(headShort);
      if (isKnownStaticCallHead && !isModuleConstHead) {
        throw new C99CodegenError(
          "UNKNOWN_STATIC_CALL",
          `类型 \`${resolvedHeadName}\` 不存在静态关联函数或变体构造器 \`${fieldName}\``,
          e.span,
        );
      }
    }

    // 2c. 实例方法调用 `recv.method(...)`（消费 MethodRecv arena 角色并传递调用期守卫策略 arenaCallScoped）
    // 注：窄化后的局部可空变量与结构体可空字段已在 emitIdentExpr / emitFieldExpr 处解包为非空值与原槽地址
    const recvWrap = emitExprWithArenaParent(ctx, targetExpr, { kind: "MethodRecv" }, undefined, arenaCallScoped);
    let recvVal = recvWrap.val;
    let recvTy = ctx.substType(recvVal.ty);

    // 2c-0. 先处理四大域自身的内建方法（含 gc dyn 的 clone/eq/hash、gc 的 weak/clone/eq/hash、gc(weak)、handle、BumpArena、arena）
    if (recvTy.kind === "TypeName" && nomName(recvTy) === "BumpArena") {
      const resTy = requireResTy();
      const dArgs = e.args.map((a) => {
        const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty };
      });
      const r = tryEmitBumpArenaInstanceCall(ctx, recvVal.expr, recvVal.addrExpr, fieldName, dArgs, resTy, e.span);
      if (r !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, r, resTy, "ba");
      }
    }
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "arena") {
      const resTy = requireResTy();
      const dArgs = e.args.map((a) => {
        const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty };
      });
      const r = tryEmitArenaRefInstanceCall(ctx, recvVal.expr, recvTy as ArenaRefType, fieldName, dArgs, resTy, e.span, null);
      if (r !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, r, resTy, "aref");
      }
    }
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "handle") {
      const resTy = requireResTy();
      const dArgs = e.args.map((a) => {
        const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped);
        return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty };
      });
      const r = tryEmitHandleInstanceCall(ctx, recvVal.expr, recvTy, fieldName, dArgs, resTy, e.span);
      if (r !== null) {
        if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
        return ownTempVal(ctx, r, resTy, "hndm");
      }
    }
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "gc") {
      if (recvTy.params.includes("weak") || ["weak", "downgrade", "clone", "eq", "hash"].includes(fieldName)) {
        const resTy = requireResTy();
        const dArgs = e.args.map((a) => {
          const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped);
          return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty };
        });
        const r = tryEmitGcInstanceCall(ctx, recvVal.expr, recvTy, fieldName, dArgs, resTy, e.span);
        if (r !== null) {
          if (ctx.isVoidOrNever(resTy)) return makeVoidVal();
          return ownTempVal(ctx, r, resTy, "gcm");
        }
      }
    }

    // 若 lowerModuleGc 标记了本方法调用点的 method_recv KA/KB 守卫，挂入临时清理帧槽并收集 Reserve 槽供两阶段升级（设计卡 FC-6）
    const methodGuardSites = (ctx.activeFn?.activeGcGuardSites.get(e) ?? []).filter(
      (gs) => gs.kind === "method_recv" && !gs.entry.elided,
    );
    const enterMethodGcGuards = (directGcPtrExpr: string | null): string[] => {
      const reserveSlots: string[] = [];
      for (const gs of methodGuardSites) {
        const gMode = gs.capabilities.includes("KB_Write") || gs.capabilities.includes("KB_Reserve")
          ? "JN_GC_GUARD_RESERVE"
          : "JN_GC_GUARD_READ";
        if (gs.peeled !== undefined && gs.peeled.suffix.length === 0 && directGcPtrExpr !== null) {
          const entered = emitGcGuardEnterSlot(ctx, directGcPtrExpr, gMode, ctx.siteLit(gs.span), true, gs.astNode);
          if (entered !== null && gMode === "JN_GC_GUARD_RESERVE") reserveSlots.push(entered.accessExpr);
        } else if (gs.peeled !== undefined) {
          const cached = ctx.activeFn?.emittedExprVals.get(gs.peeled.gcExpr);
          if (cached === undefined) {
            throw new C99CodegenError(
              "GC_GUARD_BASE_NOT_EMITTED",
              `method_recv 守卫基址表达式（${gs.peeled.gcExpr.kind}）尚未求值，拒绝重复 emitExpr`,
              gs.span,
            );
          }
          const gVal = isStrongGcType(ctx, cached.val.ty) ? cached.val : cached.rawVal;
          const rp = extractGcRawPtrExpr(ctx, gVal.expr, gVal.ty);
          const entered = emitGcGuardEnterSlot(ctx, rp, gMode, ctx.siteLit(gs.span), true, gs.astNode);
          if (entered !== null && gMode === "JN_GC_GUARD_RESERVE") reserveSlots.push(entered.accessExpr);
        }
      }
      return reserveSlots;
    };

    // 2c-i. `dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 动态分派（统一经公共实参管线，设计卡 FC-3/FC-6）
    const isHeapDyn = recvTy.kind === "TypeRef" && recvTy.ctor === "heap" && recvTy.inner.kind === "TypeDyn";
    const isGcDyn = recvTy.kind === "TypeRef" && recvTy.ctor === "gc" && !recvTy.params.includes("weak") && recvTy.inner.kind === "TypeDyn";
    if (recvTy.kind === "TypeDyn" || isHeapDyn || isGcDyn) {
      const resTy = requireResTy();
      if (fieldName === "dyn_type_id") {
        return {
          expr: `((${recvVal.expr}).vtable != NULL ? ((const jn_vtable_hdr_t*)(${recvVal.expr}).vtable)->type_id : 0ULL)`,
          ty: resTy,
          tempAliveFlag: null,
          addrExpr: null,
          sourceLocalAliveFlag: null,
        };
      }
      const dynReserveGuards: string[] = isGcDyn ? enterMethodGcGuards(`(${recvVal.expr}).data_ptr`) : [];
      const traitName = recvTy.kind === "TypeDyn"
        ? nomName(recvTy.target)
        : nomName(((recvTy as Extract<TypeExpr, { kind: "TypeRef" }>).inner as Extract<TypeExpr, { kind: "TypeDyn" }>).target);
      const vtStruct = traitVTableStructName(traitName);
      const traitMethod = findTraitMethodDecl(ctx, traitName, fieldName);
      const nonSelfTraitParams = traitMethod?.params.filter((p) => !p.isSelf) ?? [];
      const evalArgs = e.args.map((a, idx) => {
        const tp = nonSelfTraitParams[idx];
        const expParamTy = tp !== undefined && tp.type !== null ? ctx.substType(tp.type) : undefined;
        return emitSingleCallArg(ctx, a, tp?.mode ?? null, arenaCallScoped, expParamTy, dynReserveGuards);
      });
      const dynParamAbis = e.args.map((_, idx) => {
        const tp = nonSelfTraitParams[idx];
        return tp !== undefined && tp.type !== null
          ? lowerParamAbi({ name: tp.name, mode: tp.mode, concreteType: ctx.substType(tp.type) }, ctx.abiCtx)
          : null;
      });
      // 若为 own self 消费方法，失活原 heap dyn 局部绑定或临时槽
      const selfIsOwn = traitMethod?.params[0]?.isSelf === true && traitMethod.params[0].mode === "own";
      if (isHeapDyn && selfIsOwn) {
        if (recvVal.tempAliveFlag !== null) ctx.emitLine(`${recvVal.tempAliveFlag} = false;`);
        if (recvVal.sourceLocalAliveFlag !== null) ctx.emitLine(`${recvVal.sourceLocalAliveFlag} = false;`);
      }
      const cArgs = marshalAndHandoffCallArgs(
        ctx,
        evalArgs,
        e.args.map((a) => a.mode),
        e.args,
        dynParamAbis,
        [`(${recvVal.expr}).data_ptr`],
        e,
        "call",
        e.span,
        `${traitName}.${fieldName}`,
        dynReserveGuards,
      );
      const callStr = `((${cConstPtr(vtStruct)})((${recvVal.expr}).vtable))->m_${sanitizeCIdent(fieldName)}(${cArgs.join(", ")})`;
      if (ctx.isVoidOrNever(resTy)) {
        ctx.emitLine(`${callStr};`);
        return makeVoidVal();
      }
      return ownTempVal(ctx, callStr, resTy, "dyn");
    }

    // 2c-ii. 接收者自动解引用（heap / gc / borrow / arena @safe 直访；handle / gc(weak) 不解引用）
    let effRecv = recvVal;
    let directGcPtrForGuard: string | null = null;
    if (recvTy.kind === "TypeRef" && (recvTy.ctor === "heap" || (recvTy.ctor === "gc" && !recvTy.params.includes("weak")))) {
      const innerTy = ctx.substType(recvTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__hrec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${recvVal.expr});`);
      if (recvTy.ctor === "gc") directGcPtrForGuard = `(void*)${p}`;
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    } else if (recvTy.kind === "TypeRef" && recvTy.ctor === "borrow") {
      const innerTy = ctx.substType(recvTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__brec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${recvVal.expr}).ptr);`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    } else if (recvTy.kind === "TypeRef" && recvTy.ctor === "arena") {
      const aTmp = ctx.nextTmp("__arec_");
      const aDesc = ctx.lowerLayout(recvTy);
      ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${recvVal.expr};`);
      const innerTy = ctx.substType(recvTy.inner);
      const peekMethod = tryFindMonoMethod(ctx, innerTy, fieldName, e.inst?.call?.implArgs ?? [], e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span);
      const isMutSelf = peekMethod?.decl.params[0]?.isSelf === true && peekMethod.decl.params[0].mode === "mut";
      emitArenaSafeDirectCheck(ctx, aTmp, recvTy as ArenaRefType, isMutSelf ? "write_single" : "read_field", e.span);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__aprec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${aTmp}.obj);`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    }

    const methodReserveGuards: string[] = methodGuardSites.length > 0 ? enterMethodGcGuards(directGcPtrForGuard) : [];

    // 2c-iii. 查找用户单态化实例方法
    const userMethod = tryFindMonoMethod(ctx, recvTy, fieldName, e.inst?.call?.implArgs ?? [], e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span);
    if (userMethod !== null) {
      // 若为 mut self / own self 且接收者是 rcheck 根变量，调用前强制写前断言
      const selfMode = userMethod.decl.params[0]?.isSelf ? userMethod.decl.params[0].mode : null;
      if (selfMode === "mut" || selfMode === "own") {
        const rootName = extractRootIdentName(targetExpr);
        if (rootName !== null) emitRcheckAssertUnborrowedIfRoot(ctx, rootName, e.span);
      }
      const resTy = hintResTy ?? monoReturnTypeOf(ctx, userMethod);
      return emitCallWithNamedReorder(ctx, userMethod, effRecv, e.args, resTy, e.span, e, arenaCallScoped, methodReserveGuards);
    }

    // 2c-iii-b. 结构体函数字段直发（对齐 jrt fnCalleeType 口径：剥 TypeNullable 与 heap/gc 后为 TypeFn；直接复用 effRecv 零二次求值）
    if (recvTy.kind === "TypeName" && ctx.structs.has(nomName(recvTy))) {
      const fTy = lookupDeclaredFieldType(ctx, recvTy, fieldName);
      if (fTy !== null) {
        const fNonNull = fTy.kind === "TypeNullable" ? ctx.substType(fTy.inner) : fTy;
        const fCore =
          fNonNull.kind === "TypeRef" && (fNonNull.ctor === "heap" || (fNonNull.ctor === "gc" && !fNonNull.params.includes("weak")))
            ? ctx.substType(fNonNull.inner)
            : fNonNull;
        if (fCore.kind === "TypeFn") {
          const baseDesc = ctx.lowerLayout(recvTy);
          const cf = baseDesc.fields?.find((f) => f.name === fieldName);
          if (cf === undefined || cf.omittedInC) {
            throw new C99CodegenError("FN_FIELD_OMITTED", `函数字段 \`${fieldName}\` 缺少 C 布局成员`, e.span);
          }
          const fExpr = effRecv.addrExpr !== null
            ? `((${effRecv.addrExpr})->${cf.cFieldName})`
            : `((${effRecv.expr}).${cf.cFieldName})`;
          const fAddr = effRecv.addrExpr !== null ? `(&((${effRecv.addrExpr})->${cf.cFieldName}))` : null;
          const fieldVal: EmittedVal = { expr: fExpr, ty: fTy, tempAliveFlag: null, addrExpr: fAddr, sourceLocalAliveFlag: null };
          const resTy = hintResTy ?? (fCore.ret !== null ? ctx.substType(fCore.ret.type) : VOID_TY);
          return emitIndirectFnCall(ctx, fieldVal, e.args, resTy, e.span, e, arenaCallScoped);
        }
      }
    }

    // 2c-iv. 查找内建实例方法（统一经 emitSingleCallArg 覆盖 own *p / rcheck / GC 守卫）
    const isOwnArgAt = (idx: number): boolean => {
      if (e.args[idx]?.mode === "own") return true;
      if (e.inst?.callParamModes?.[idx] === "own") return true;
      const hn = recvTy.kind === "TypeName" ? nomName(recvTy) : "";
      if (hn === "Vec" && ((fieldName === "push" && idx === 0) || (fieldName === "insert" && idx === 1))) return true;
      if (hn === "SlotBuf" && ((fieldName === "put" && idx === 0) || (fieldName === "set" && idx === 1))) return true;
      return false;
    };
    const isOwnSelfBuiltin =
      recvTy.kind === "TypeName" &&
      (fieldName === "into_parent" || fieldName === "to_any_error") &&
      (nomName(recvTy) === "AnyError" || ctx.errors.has(nomName(recvTy)) || ctx.errorCodeSetByOwner.has(nomName(recvTy)));
    if (isOwnSelfBuiltin) {
      if (effRecv.tempAliveFlag !== null) ctx.emitLine(`${effRecv.tempAliveFlag} = false;`);
      if (effRecv.sourceLocalAliveFlag !== null) ctx.emitLine(`${effRecv.sourceLocalAliveFlag} = false;`);
    }
    const builtinInstReserveGuards: string[] = [...methodReserveGuards];
    const bArgs: BuiltinCallArg[] = e.args.map((a, idx) => {
      const takeOwn = isOwnArgAt(idx) || isOwnConsumedArgExpr(ctx, a.value);
      const v = emitSingleCallArg(ctx, a, takeOwn ? "own" : a.mode, arenaCallScoped, undefined, builtinInstReserveGuards);
      if (takeOwn) {
        if (v.tempAliveFlag === null && a.mode !== "own" && ctx.classifyDrop(v.ty) !== "none" && sharedValueType(ctx.predIndex, v.ty) === "yes") {
          const retained = consumeValOwnership(ctx, v);
          return { expr: retained, ty: v.ty, mode: "own" };
        }
        if (v.tempAliveFlag !== null) {
          if (v.tempCompRootAliveFlag !== null && v.tempCompRootAliveFlag !== undefined && v.tempCompRootAccessExpr !== null && v.tempCompRootAccessExpr !== undefined) {
            ctx.emitLine(`if (${v.tempCompRootAliveFlag}) { ${v.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${v.tempCompRootAccessExpr}); }`);
          }
          ctx.emitLine(`${v.tempAliveFlag} = false;`);
        }
        if (v.sourceLocalAliveFlag !== null && (a.mode === "own" || sharedValueType(ctx.predIndex, v.ty) !== "yes")) {
          ctx.emitLine(`${v.sourceLocalAliveFlag} = false;`);
          if (v.sourceLocalGcRootRef !== null && v.sourceLocalGcRootRef !== undefined) {
            emitGcClearRootRef(ctx, v.sourceLocalGcRootRef, ctx.siteLit(a.span));
          }
        }
        if (v.tempShadowSlotIdx !== null && v.tempShadowSlotIdx !== undefined) {
          emitGcShadowSetSlot(ctx, v.tempShadowSlotIdx, "NULL", ctx.siteLit(a.span));
        }
        if (v.tempCompRootSlotId !== null && v.tempCompRootSlotId !== undefined) {
          emitGcCompRootUnlinkBySlotId(ctx, v.tempCompRootSlotId, ctx.siteLit(a.span));
        }
        emitGcNullifyPointsForNode(ctx, a, ctx.siteLit(a.span), "own_move");
      }
      return { expr: v.expr, ty: v.ty, mode: takeOwn ? "own" : a.mode };
    });
    for (const gAccess of builtinInstReserveGuards) emitGcGuardUpgradeSlot(ctx, gAccess, site);
    const builtinFallbackResTy: TypeExpr | undefined =
      hintResTy !== undefined
        ? hintResTy
        : (fieldName === "len" || fieldName === "cap" || fieldName === "byte_len"
            ? { kind: "TypeName", path: ["isize"], segArgs: [[]], span: e.span }
            : fieldName === "is_empty" || fieldName === "eq" || fieldName === "contains"
              ? { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span }
              : undefined);
    const resTyForBuiltin = builtinFallbackResTy ?? VOID_TY;
    const bInst = tryEmitBuiltinInstanceCall(ctx, effRecv.expr, effRecv.addrExpr, recvTy, fieldName, bArgs, resTyForBuiltin, e.span);
    if (bInst !== null) {
      const finalResTy = builtinFallbackResTy ?? requireResTy();
      if (ctx.isVoidOrNever(finalResTy)) return makeVoidVal();
      return ownTempVal(ctx, bInst, finalResTy, "bcall");
    }

    // FC-8：未识别的宿主/方法失败关闭（已废除重复求值 2c-v 补丁，结构体函数字段统一在 2c-iii-b 复用 effRecv 处理）
    throw new C99UnsupportedError("BUILTIN_METHOD_UNSUPPORTED", `${ctx.serializeTypeKey(recvTy)}.${fieldName}`, "C99-2a", `未支持的实例方法调用：${fieldName}（${site}）`, e.span);
  }

  // 路径 6：任意闭包 / 函数值表达式调用 `(get_cb())(x)`
  const calleeVal = emitExpr(ctx, e.callee);
  return emitIndirectFnCall(ctx, calleeVal, e.args, requireResTy(), e.span, e, arenaCallScoped);
}

function findTraitMethodDecl(ctx: C99CodegenCtx, traitKey: string, methodName: string): FnDecl | null {
  const superMap = collectUserTraitSupertraits(ctx.traits);
  const seen = new Set<string>();
  const walk = (tk: string): FnDecl | null => {
    if (seen.has(tk)) return null;
    seen.add(tk);
    const td = ctx.traits.get(tk);
    if (td === undefined) return null;
    for (const m of td.members) {
      if (m.kind === "FnDecl" && m.name === methodName) return m;
    }
    for (const sup of superMap.get(tk) ?? []) {
      const hit = walk(sup);
      if (hit !== null) return hit;
    }
    return null;
  };
  return walk(traitKey);
}

function emitIndirectFnCall(
  ctx: C99CodegenCtx,
  fnVal: EmittedVal,
  args: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
  callNode?: object,
  arenaCallScoped = true,
): EmittedVal {
  let fTy = ctx.substType(fnVal.ty);
  let fnExpr = fnVal.expr;
  if (fTy.kind === "TypeNullable") {
    const fDesc = ctx.lowerLayout(fTy);
    fnExpr = emitNullableUnwrapExpr(fnExpr, fDesc);
    fTy = ctx.substType(fTy.inner);
  }
  const isGcFn = fTy.kind === "TypeRef" && fTy.ctor === "gc";
  const innerFnTy = fTy.kind === "TypeRef" && (fTy.ctor === "heap" || fTy.ctor === "gc") ? ctx.substType(fTy.inner) : fTy;
  if (innerFnTy.kind !== "TypeFn") {
    throw new C99CodegenError("INDIRECT_CALL_NON_FN", `间接调用目标非函数类型`, span);
  }
  const { params: paramAbis, ret: retAbi } = lowerFnTypeAbi(ctx, innerFnTy);
  const fnPtrType = `${retAbi.cReturnType} (*)(${["void*", ...paramAbis.map((p) => p.cParamType)].join(", ")})`;

  // 统一走公共实参管线阶段 A + 阶段 B（覆盖 own *p 拆箱、rcheck 断言、GC KA/KB 守卫与两阶段升级、安全点后原子交接，设计卡 FC-3/FC-6）
  const indirectReserveGuards: string[] = [];
  const evalArgs = args.map((a, idx) =>
    emitSingleCallArg(ctx, a, paramAbis[idx]?.mode ?? null, arenaCallScoped, paramAbis[idx]?.concreteType, indirectReserveGuards),
  );
  const envField = isGcFn ? `(${fnExpr}).gc_env` : `(${fnExpr}).env`;
  const cArgs = marshalAndHandoffCallArgs(
    ctx,
    evalArgs,
    args.map((a) => a.mode),
    args,
    paramAbis,
    [envField],
    callNode ?? null,
    "call",
    span,
    "<indirect_fn>",
    indirectReserveGuards,
  );
  const callStr = `((${fnPtrType})((${fnExpr}).call))(${cArgs.join(", ")})`;
  if (retAbi.isVoid) {
    ctx.emitLine(`${callStr};`);
    return makeVoidVal();
  }
  return ownTempVal(ctx, callStr, resTy, "icall");
}

function emitEnumTupleConstruct(
  ctx: C99CodegenCtx,
  en: EnumDecl,
  vIdx: number,
  resTy: TypeName,
  args: readonly CallArg[],
  span: SourceSpan,
  arenaCallScoped = true,
): EmittedVal {
  const desc = ctx.lowerLayout(resTy);
  const vl = desc.enumVariants?.[vIdx];
  if (vl === undefined) throw new C99CodegenError("ENUM_TUP_MISSING", `缺少枚举变体布局`, span);
  const vDecl = en.variants[vIdx]!;
  const env = new Map<string, TypeExpr>();
  const tArgs = lastTypeArgs(resTy);
  en.typeParams.forEach((tp, i) => { if (tArgs[i] !== undefined) env.set(tp.name, tArgs[i]!); });

  const evals: EmittedVal[] = args.map((a, idx) => {
    const pt = vDecl.tuplePayload?.[idx];
    return emitSingleCallArg(ctx, a, "own", arenaCallScoped, pt !== undefined ? ctx.substType(pt, env, resTy, en.typeParams) : undefined);
  });
  const tmp = ctx.nextTmp("__evt_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  ctx.emitLine(`${tmp}.tag = ${vl.tagValue}u;`);
  evals.forEach((ev, idx) => {
    const owned = consumeValOwnership(ctx, ev);
    const cf = vl.fields.find((f) => f.declIndex === idx);
    if (cf !== undefined && !cf.omittedInC) {
      ctx.emitLine(`${tmp}.u.${vl.cVariantName}.${cf.cFieldName} = ${owned};`);
    }
  });
  return ownTempVal(ctx, tmp, resTy, "ev");
}

function emitErrorTupleConstruct(
  ctx: C99CodegenCtx,
  meta: ErrorVariantMeta,
  args: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
  arenaCallScoped = true,
): EmittedVal {
  const evals = args.map((a, idx) => emitSingleCallArg(ctx, a, "own", arenaCallScoped, meta.tupleFields[idx]?.ty));
  const codeLit = `0x${meta.code.toString(16).padStart(16, "0")}ULL`;
  if (!meta.hasNode) {
    if (meta.tupleFields.length === 0) return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, 0LL })`, resTy, "err");
    const buf = ctx.nextTmp("__etb_");
    const raw = ctx.nextTmp("__etr_");
    ctx.emitLine(`uint8_t ${buf}[8]; memset(${buf}, 0, 8u);`);
    let off = 0;
    meta.tupleFields.forEach((tf, idx) => {
      const sz = ctx.lowerLayout(tf.ty).logicalSize;
      const ev = evals[idx];
      if (ev !== undefined) {
        const t = ctx.nextTmp("__ets_");
        ctx.emitLine(`${tf.cType} ${t} = ${ev.expr}; memcpy(${buf} + ${off}u, &${t}, (size_t)${sz}u);`);
      }
      off += sz;
    });
    ctx.emitLine(`int64_t ${raw} = 0LL; memcpy(&${raw}, ${buf}, 8u);`);
    return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, ${raw} })`, resTy, "err");
  }
  const nodeName = meta.nodeStructName!;
  const np = ctx.nextTmp("__etp_");
  ctx.emitLine(`${nodeName}* ${np} = (${nodeName}*)__jn_alloc_at(sizeof(${nodeName}), _Alignof(${nodeName}), ${ctx.siteLit(span)});`);
  ctx.emitLine(`memset(${np}, 0, sizeof(${nodeName}));`);
  meta.tupleFields.forEach((tf, idx) => {
    const ev = evals[idx];
    if (ev !== undefined) {
      const owned = tf.isString ? consumeValOwnership(ctx, ev) : ev.expr;
      ctx.emitLine(`${np}->p${idx} = ${owned};`);
    }
  });
  return ownTempVal(ctx, `((jn_error_t){ ${codeLit}, (int64_t)(intptr_t)${np} })`, resTy, "err");
}

function findMonoFreeFn(ctx: C99CodegenCtx, decl: FnDecl, typeArgs: readonly TypeExpr[], span: SourceSpan): MonoFnInst {
  const list = ctx.monoFnByDecl.get(decl) ?? [];
  const wantKeys = typeArgs.map((t) => ctx.serializeTypeKey(t));
  const exact = list.filter(
    (m) => m.typeArgs.length === wantKeys.length && m.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === wantKeys[i]),
  );
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) {
    throw new C99CodegenError("MONO_FN_AMBIGUOUS", `函数 \`${decl.name}\` 命中多个单态化实例（args=[${wantKeys.join(",")}]）`, span);
  }
  // 仅当函数本身无泛型形参且恰好只有唯一非泛型实例时放行
  if (decl.typeParams.length === 0 && wantKeys.length === 0 && list.length === 1 && list[0]!.typeArgs.length === 0) {
    return list[0]!;
  }
  throw new C99CodegenError("MONO_FN_NOT_FOUND", `找不到函数 \`${decl.name}\` 的单态化实例（args=[${wantKeys.join(",")}]）`, span);
}

function tryFindMonoMethod(
  ctx: C99CodegenCtx,
  recvTy: TypeExpr,
  methodName: string,
  implArgs: readonly TypeExpr[],
  dictArgs: readonly TypeExpr[],
  span?: SourceSpan,
): MonoFnInst | null {
  const selfKey = ctx.serializeTypeKey(recvTy);
  const subDict = dictArgs.map((t) => ctx.serializeTypeKey(t));
  const subImpl = implArgs.map((t) => ctx.serializeTypeKey(t));
  const cands = ctx.mono.fns.filter(
    (f) =>
      f.decl.name === methodName &&
      ((f.selfType !== null && ctx.serializeTypeKey(f.selfType) === selfKey) ||
        (f.selfType === null && f.ownerTypeKey === selfKey)),
  );
  if (cands.length === 0) {
    if (recvTy.kind === "TypeSlice" && recvTy.mutable) {
      return tryFindMonoMethod(ctx, { kind: "TypeSlice", elem: recvTy.elem, span: recvTy.span }, methodName, implArgs, dictArgs, span);
    }
    return null;
  }
  const allWant = [...subImpl, ...subDict];
  const matchArgs = (c: MonoFnInst): boolean =>
    (c.typeArgs.length === subDict.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === subDict[i])) ||
    (allWant.length > 0 && c.typeArgs.length === allWant.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === allWant[i]));

  const matched = cands.filter(matchArgs);
  if (matched.length === 1) return matched[0]!;
  if (matched.length > 1) {
    const inherent = matched.filter((c) => c.traitKey === null);
    if (inherent.length === 1) return inherent[0]!;
    throw new C99CodegenError(
      "MONO_METHOD_AMBIGUOUS",
      `方法 \`${selfKey}.${methodName}\` 匹配到多个候选单态化实例（count=${matched.length}）`,
      span,
    );
  }
  // 零泛型参数且存在唯一非泛型实例（允许 impl 级类型参数已折叠进 selfType）
  if (subDict.length === 0 && cands.length === 1 && cands[0]!.decl.typeParams.length === 0) {
    return cands[0]!;
  }
  return null;
}

function findMonoMethod(
  ctx: C99CodegenCtx,
  recvTy: TypeExpr,
  methodName: string,
  implArgs: readonly TypeExpr[],
  dictArgs: readonly TypeExpr[],
  span: SourceSpan,
): MonoFnInst {
  const hit = tryFindMonoMethod(ctx, recvTy, methodName, implArgs, dictArgs, span);
  if (hit === null) {
    throw new C99CodegenError("MONO_METHOD_NOT_FOUND", `找不到方法 \`${ctx.serializeTypeKey(recvTy)}.${methodName}\` 的单态化实例`, span);
  }
  return hit;
}

/** 提取表达式的根局部标识符名（用于 rcheck 写前断言） */
export function extractRootIdentName(e: Expr): string | null {
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "IdentExpr") return cur.name;
    if (cur.kind === "FieldExpr") { cur = cur.target; continue; }
    if (cur.kind === "IndexExpr") { cur = cur.target; continue; }
    if (cur.kind === "UnaryExpr" && cur.op === "*") { cur = cur.operand; continue; }
    if (cur.kind === "OwnExpr") { cur = cur.inner; continue; }
    return null;
  }
}

/** 按具名实参重排、补充形参默认值并按 ABI 三态调用单态化函数（统一经公共实参管线，设计卡 FC-3/FC-6） */
function emitCallWithNamedReorder(
  ctx: C99CodegenCtx,
  mono: MonoFnInst,
  recv: EmittedVal | null,
  rawArgs: readonly CallArg[],
  resTy: TypeExpr,
  span: SourceSpan,
  _callExpr?: CallExpr,
  arenaCallScoped = true,
  leadingReserveGuards: readonly string[] = [],
): EmittedVal {
  const params = mono.decl.params;
  const nonSelfParams = params.filter((p) => !p.isSelf);
  const sig = ctx.lowerFnSignature(mono);
  const hasSelfParam = params.length > 0 && params[0]!.isSelf;
  const orderedSlots: (EmittedVal | null)[] = new Array(nonSelfParams.length).fill(null);
  const orderedModes: ("mut" | "own" | null)[] = new Array(nonSelfParams.length).fill(null);
  const orderedCallArgs: (CallArg | null)[] = new Array(nonSelfParams.length).fill(null);
  const reserveGuards: string[] = [...leadingReserveGuards];

  // 按调用点源序经 emitSingleCallArg 求值实参（保副作用顺序，覆盖 rcheck / own *p / arena ro_arg / GC KA/KB 守卫与两阶段 Reserve 收集）
  let posCursor = 0;
  for (const a of rawArgs) {
    let slotIdx: number;
    if (a.name !== null) {
      slotIdx = nonSelfParams.findIndex((p) => p.name === a.name);
      if (slotIdx < 0) throw new C99CodegenError("UNKNOWN_NAMED_ARG", `未知具名实参 \`${a.name}\``, a.span);
    } else {
      slotIdx = posCursor++;
    }
    const targetParam = nonSelfParams[slotIdx];
    const expectedParamTy = sig.params[slotIdx + (hasSelfParam ? 1 : 0)]?.concreteType;
    const v = emitSingleCallArg(ctx, a, targetParam?.mode ?? null, arenaCallScoped, expectedParamTy, reserveGuards);
    orderedSlots[slotIdx] = v;
    orderedModes[slotIdx] = a.mode;
    orderedCallArgs[slotIdx] = a;
  }

  // 缺失槽填充形参默认值
  for (let i = 0; i < nonSelfParams.length; i += 1) {
    if (orderedSlots[i] !== null) continue;
    const p = nonSelfParams[i]!;
    if (p.default === null) {
      throw new C99CodegenError("MISSING_CALL_ARG", `调用 \`${mono.decl.name}\` 缺少必需实参 \`${p.name}\``, span);
    }
    const expectedParamTy = sig.params[i + (hasSelfParam ? 1 : 0)]?.concreteType;
    const monoTypeParams = mono.typeParams ?? [...(mono.implDecl?.typeParams ?? []), ...mono.decl.typeParams];
    orderedSlots[i] = ctx.withSubstScope(
      { typeEnv: mono.typeEnv ?? new Map(), typeParams: monoTypeParams, selfType: mono.selfType, traitKey: mono.traitKey },
      () => emitExpr(ctx, p.default!, expectedParamTy, true),
    );
  }

  const allVals: EmittedVal[] = [];
  const allModes: ("mut" | "own" | null)[] = [];
  const allCallArgs: (CallArg | null)[] = [];
  if (params[0]?.isSelf) {
    if (recv === null) throw new C99CodegenError("MISSING_SELF_RECV", `实例方法 \`${mono.decl.name}\` 缺少接收者`, span);
    allVals.push(recv);
    allModes.push(params[0].mode);
    allCallArgs.push(null);
  }
  for (let i = 0; i < orderedSlots.length; i += 1) {
    allVals.push(orderedSlots[i]!);
    allModes.push(orderedModes[i]!);
    allCallArgs.push(orderedCallArgs[i]!);
  }
  return emitMonoFnCall(ctx, mono, allVals, allModes, allCallArgs, resTy, span, _callExpr, "call", reserveGuards);
}

function emitMonoFnCall(
  ctx: C99CodegenCtx,
  mono: MonoFnInst,
  argVals: readonly EmittedVal[],
  argModes: readonly ("mut" | "own" | null)[],
  callArgs: readonly (CallArg | null)[],
  resTy: TypeExpr,
  span: SourceSpan,
  callNode?: object,
  safepointReason: SafepointReason = "call",
  reserveGuardSlots: readonly string[] = [],
): EmittedVal {
  const sig = ctx.lowerFnSignature(mono);
  if (argVals.length !== sig.params.length) {
    throw new C99CodegenError("CALL_ARITY_MISMATCH", `调用 \`${mono.decl.name}\` 参数个数不匹配`, span);
  }
  const cArgs = marshalAndHandoffCallArgs(
    ctx,
    argVals,
    argModes,
    callArgs,
    sig.params,
    [],
    callNode ?? null,
    safepointReason,
    span,
    mono.decl.name,
    reserveGuardSlots,
  );
  const callStr = `${mono.mangledName}(${cArgs.join(", ")})`;
  if (sig.ret.isVoid) {
    ctx.emitLine(`${callStr};`);
    return makeVoidVal();
  }
  return ownTempVal(ctx, callStr, resTy, "call");
}
