// ============================================================================
// backend/c99/emit_agg —— C99 聚合构造（结构体/枚举/错误/数组/元组）与字段/?. /下标发射
//
// 职责：ConstructExpr、错误记录构造、数组/元组字面量、字段访问、可选链 ?. 与下标发射。
// 扩展 Seam：预留 P39-1（InlineBuf<T, const N>）与 FFI-3（@repr(C) union / 位域）。
// 约束：Layer 9；零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import { isArenaStrType, type ArenaRefType } from "../../core/arena_access.ts";
import {
  lastTypeArgs,
  parseTupleFieldIndex,
  type ArrayLitExpr,
  type ConstructExpr,
  type Expr,
  type FieldExpr,
  type IndexExpr,
  type OptChainExpr,
  type TupleExpr,
  type TypeExpr,
  type TypeName,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { PRELUDE_BUILTIN_NAMES } from "../../sema/builtins.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  matchImplTargetPattern,
  pickMatchingImplDecl,
  resolveImplTargetType,
  resolveStaticTypePathHead,
} from "../../sema/type_subst.ts";
import { sanitizeCIdent } from "../lower/index.ts";
import { emitConstValC99 } from "./emit_const.ts";
import {
  C99CodegenCtx,
  FAULT_CODE_MAP,
  cConstPtr,
  cStringLiteral,
  type EmittedVal,
  type ErrorVariantMeta,
} from "./context.ts";
import {
  ensureSlotBufHelperPrefix,
  intBitWidth,
  isFloatTypeName,
  isIntTypeName,
  isSignedIntName,
} from "./emit_builtin.ts";
import { emitNamedFnValue, emitUserOperatorCall } from "./emit_call.ts";
import { coerceValToExpected } from "./emit_coerce.ts";
import {
  VOID_TY,
  consumeValOwnership,
  emitActiveFnStructInvariantCheck,
  emitScopeExitDrops,
  exprDeclKeyOf,
  exprTypeOf,
  isRangeIndexExpr,
  lookupDeclaredFieldType,
  makeVoidVal,
  materializePtr,
  ownTempVal,
  refineExpectedNominal,
  signedMaxMacro,
  signedMinMacro,
  tryExtractStaticTypeHead,
  unsignedMaxMacro,
} from "./emit_common.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableNullExpr,
  emitNullableUnwrapExpr,
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  ensureCloneFn,
  ensureDefaultFn,
  lookupErrorVariantMeta,
  tryFindMonoOperator,
} from "./emit_decl.ts";
import { emitArenaSafeDirectCheck } from "./emit_domains.ts";
import { emitGcClearRootRef, emitGcShadowSetSlot } from "./emit_gc.ts";
import { C99CodegenError } from "./types.ts";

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

export function emitFieldExpr(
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
    if (cd !== undefined) {
      if (cd.constVal !== undefined) return emitConstValC99(ctx, cd.constVal, cd.type, e.span);
      return ctx.emitOps.emitExpr(ctx, cd.value, cd.type, true);
    }
    const fnDecl = ctx.fns.get(un) ?? ctx.fns.get(e.name);
    if (fnDecl !== undefined && fnDecl.body !== null) {
      return emitNamedFnValue(ctx, fnDecl, e, expectedTy);
    }
  }

  // 2. 类型名作为接收者的静态路径（经单一入口 tryExtractStaticTypeHead 排除值基址，并经 resolveStaticTypePathHead 展开类型别名，关闭 D407 / D491 / 设计卡 FC-3）
  const staticPath = tryExtractStaticTypeHead(ctx, e.target);
  if (staticPath !== null) {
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
    // 关联常量 Struct.CONST / Enum.CONST / 固有 impl 关联常量（含经类型别名访问，关闭 D494）：
    // 优先使用检查器写入的 e.inst.call.implId 直接选定唯一 impl 实体，不再独立重选；
    // 仅当缺失 implId 注解时回退按展开后的完整目标类型精确匹配 implConstDecls
    const implConstCands = ctx.implConstDecls.get(e.name) ?? [];
    if (implConstCands.length > 0) {
      const matchOpts = {
        typeAliases: ctx.typeAliases,
        targetPtrBytes: ctx.ptrBytes,
        evalConstInt: ctx.query.evalConstInt,
        strictMatch: true,
      } as const;
      const annotatedImplId = e.inst?.call?.implId;
      const strictHit =
        (annotatedImplId !== undefined
          ? implConstCands.find((c) => c.implId === annotatedImplId)
          : undefined) ??
        pickMatchingImplDecl(implConstCands, resolvedHead, matchOpts);
      if (strictHit !== undefined) {
        if (strictHit.decl.constVal !== undefined) {
          return emitConstValC99(ctx, strictHit.decl.constVal, strictHit.decl.type, e.span);
        }
        const implEnv = new Map<string, TypeExpr>();
        if (strictHit.impl.typeParams.length > 0) {
          const annotatedArgs = e.inst?.call?.implArgs ?? [];
          if (annotatedArgs.length === strictHit.impl.typeParams.length) {
            for (let i = 0; i < strictHit.impl.typeParams.length; i++) {
              implEnv.set(strictHit.impl.typeParams[i]!.name, annotatedArgs[i]!);
            }
          } else {
            const targetPat = resolveImplTargetType(strictHit.impl, ctx.typeAliases);
            matchImplTargetPattern(
              targetPat,
              resolvedHead,
              new Set(strictHit.impl.typeParams.map((tp) => tp.name)),
              implEnv,
              matchOpts,
            );
          }
        }
        const selfForConst =
          annotatedImplId !== undefined && strictHit.impl.typeParams.length === 0
            ? resolveImplTargetType(strictHit.impl, ctx.typeAliases)
            : resolvedHead;
        return ctx.withSubstScope(
          { typeEnv: implEnv, typeParams: strictHit.impl.typeParams, selfType: selfForConst, traitKey: null },
          () => ctx.emitOps.emitExpr(ctx, strictHit.decl.value, ctx.substType(strictHit.decl.type), true),
        );
      }
    }
    const headIsInstantiated =
      resolvedHead.kind !== "TypeName" || lastTypeArgs(resolvedHead).length > 0;
    const assocConst = headIsInstantiated
      ? (ctx.structBodyConstDecls.get(`${resolvedHeadName}.${e.name}`) ??
        (targetDeclKey !== undefined ? ctx.structBodyConstDecls.get(`${unameOfKey(targetDeclKey)}.${e.name}`) : undefined) ??
        ctx.structBodyConstDecls.get(`${resolvedHeadShort}.${e.name}`) ??
        ctx.structBodyConstDecls.get(`${headName}.${e.name}`))
      : (ctx.constDecls.get(`${resolvedHeadName}.${e.name}`) ??
        (targetDeclKey !== undefined ? ctx.constDecls.get(`${unameOfKey(targetDeclKey)}.${e.name}`) : undefined) ??
        ctx.constDecls.get(`${resolvedHeadShort}.${e.name}`) ??
        ctx.constDecls.get(`${headName}.${e.name}`));
    if (assocConst !== undefined) {
      if (assocConst.constVal !== undefined) return emitConstValC99(ctx, assocConst.constVal, assocConst.type, e.span);
      return ctx.emitOps.emitExpr(ctx, assocConst.value, assocConst.type, true);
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
    if (isKnownStaticTypeHead) {
      throw new C99CodegenError(
        "UNKNOWN_STATIC_MEMBER",
        `类型 \`${resolvedHeadName}\` 不存在静态成员或无载荷变体 \`${e.name}\``,
        e.span,
      );
    }
  }

  // 3. 实例字段访问（支持窄化可空解包、heap/gc/borrow/arena @safe 自动解引用、元组 .p0、Range .start/.end、结构体字段）
  let base = ctx.emitOps.emitExpr(ctx, e.target, undefined, false, false, arenaChainForceTemp);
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

/** 可选链 `a?.b?.c`（链式摊平按指针原地走跳防 UniqueMove 双重释放；支持左值 `T? ! E` 先传播 Result 与末段 `T?` 压平） */
export function emitOptChainExpr(ctx: C99CodegenCtx, e: OptChainExpr): EmittedVal {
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
  const rootVal = ctx.emitOps.emitExpr(ctx, rootExpr);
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

export function emitIndexExpr(ctx: C99CodegenCtx, e: IndexExpr, arenaChainForceTemp?: boolean): EmittedVal {
  const resTy = exprTypeOf(ctx, e);
  const site = ctx.siteLit(e.span);
  if (
    e.inst?.opCall !== undefined ||
    (e.target.ty !== undefined && tryFindMonoOperator(ctx, exprTypeOf(ctx, e.target), "[]", 2) !== null)
  ) {
    const target = ctx.emitOps.emitExpr(ctx, e.target);
    const idx = ctx.emitOps.emitExpr(ctx, e.index);
    return emitUserOperatorCall(ctx, "[]", target, e.target, [idx], [e.index], resTy, e.inst?.opCall, e.span, e);
  }

  const targetForce = arenaChainForceTemp !== undefined && !isRangeIndexExpr(ctx, e.index) ? arenaChainForceTemp : undefined;
  const target = ctx.emitOps.emitExpr(ctx, e.target, undefined, false, false, targetForce);
  const idx = ctx.emitOps.emitExpr(ctx, e.index);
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
    } else if (tTy.kind === "TypeName" && nomName(tTy) === "InlineBuf") {
      elemTy = ctx.substType(lastTypeArgs(tTy)[0]!);
      const ibDesc = ctx.lowerLayout(tTy);
      const ptr = materializePtr(ctx, target, false);
      baseDataPtr = ibDesc.inlineBufHasDataField === true ? `(void*)((${ptr})->data)` : "NULL";
      baseLenExpr = `(int64_t)((${ptr})->len)`;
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
  if (effTy.kind === "TypeName" && nomName(effTy) === "InlineBuf") {
    const elemTy = ctx.substType(lastTypeArgs(effTy)[0]!);
    const eDesc = ctx.lowerLayout(elemTy);
    const ibDesc = ctx.lowerLayout(effTy);
    const ptr = materializePtr(ctx, effTarget, false);
    const iVar = ctx.nextTmp("__idx_");
    ctx.emitLine(
      isUncheckedSeq
        ? `jn_isize_t ${iVar} = (jn_isize_t)(${idx.expr});`
        : `jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idx.expr}), (int64_t)((${ptr})->len), ${site});`,
    );
    if (ibDesc.inlineBufHasDataField !== true || eDesc.isZst) {
      return { expr: `((${eDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
    }
    const p = `(&((${ptr})->data[${iVar}]))`;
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

/** 构造表达式（结构体、枚举记录变体、错误记录变体、标量、数组），内置部分构造事务回滚与结构体 invariant 检查 */
export function emitConstructExpr(ctx: C99CodegenCtx, e: ConstructExpr, expectedTy?: TypeExpr): EmittedVal {
  let resTy = exprTypeOf(ctx, e, expectedTy);
  if (e.head.kind === "RecordHead") {
    resTy = refineExpectedNominal(ctx, resTy, expectedTy);
  }

  // 1. 标量构造 i64 { 1 }
  if (e.head.kind === "ScalarHead") {
    const desc = ctx.lowerLayout(resTy);
    if (e.init.kind === "PosInits" && e.init.items.length > 0) {
      const v = ctx.emitOps.emitExpr(ctx, e.init.items[0]!, resTy);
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
        const fv = coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, e.init.value, elemTy), elemTy, e.init.value.span);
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
        evaluated.push(coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, it, elemTy), elemTy, it.span));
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
        fieldVals.set(fi.name, coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, fi.value, ft), ft, fi.value.span));
      }
    }
    // 补齐枚举记录变体省略字段默认值（对齐结构体 3c 的部分构造事务回滚模型，设计卡 FC-10）
    ctx.withSubstScope({ typeEnv: env, typeParams: en.typeParams, selfType: resTy }, () => {
      for (const rf of vDecl.recordPayload ?? []) {
        if (fieldVals.has(rf.name)) continue;
        const ft = ctx.substType(rf.type, env, resTy, en.typeParams);
        if (rf.default !== null) {
          fieldVals.set(rf.name, coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, rf.default, ft, true), ft, rf.default.span));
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
        evaled.set(fi.name, coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, fi.value, ft), ft, fi.value.span));
      }
    }
    ctx.withSubstScope({ typeEnv: env, typeParams: st.typeParams, selfType: resTy }, () => {
      for (const m of st.members) {
        if (m.kind !== "FieldDecl") continue;
        if (evaled.has(m.name)) continue;
        const ft = ctx.substType(m.type, env, resTy, st.typeParams);
        if (m.default !== null) {
          evaled.set(m.name, coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, m.default, ft, true), ft, m.default.span));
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
          const iv = ctx.emitOps.emitExpr(ctx, inv, undefined, true);
          ctx.emitLine(`if (!(${iv.expr})) __jn_contract_fail("invariant", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(st.name)}, "invariant", ${ctx.siteLit(inv.span)}, "ensure struct invariant holds");`);
        }
      });
      ctx.popScope();
    }
    return result;
  }

  throw new C99CodegenError("CONSTRUCT_UNRESOLVED", `无法解析构造表达式`, e.span);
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
      vals.set(fi.name, ctx.emitOps.emitExpr(ctx, fi.value, expectedByName.get(fi.name)));
    }
  }
  // 事务安全：全部缺失字段默认值先求值到临时槽（堆节点分配之前），任一默认表达式故障时零泄漏
  for (const sf of meta.scalarFields) {
    if (vals.has(sf.name)) continue;
    if (sf.defaultExpr !== null) {
      vals.set(sf.name, ctx.emitOps.emitExpr(ctx, sf.defaultExpr, sf.ty, true));
    }
  }
  for (const stf of meta.stringFields) {
    if (vals.has(stf.name)) continue;
    if (stf.defaultExpr !== null) {
      vals.set(stf.name, ctx.emitOps.emitExpr(ctx, stf.defaultExpr, stf.ty, true));
    } else {
      const defFn = ensureDefaultFn(ctx, stf.ty);
      vals.set(stf.name, ownTempVal(ctx, `${defFn}()`, stf.ty, `df_${stf.name}`));
    }
  }
  if (meta.hasParent && meta.parentFieldName !== null && !vals.has(meta.parentFieldName) && meta.parentDefaultExpr !== null) {
    vals.set(meta.parentFieldName, ctx.emitOps.emitExpr(ctx, meta.parentDefaultExpr, undefined, true));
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

export function emitArrayLitExpr(ctx: C99CodegenCtx, e: ArrayLitExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  const desc = ctx.lowerLayout(resTy);
  const elemTy = resTy.kind === "TypeArray" ? ctx.substType(resTy.elem) : (e.items[0]?.ty ?? VOID_TY);
  // 事务安全：全部元素先求值到临时槽，全部成功后再写入结果数组
  const evals: EmittedVal[] = [];
  for (const it of e.items) evals.push(coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, it, elemTy), elemTy, it.span));
  const tmp = ctx.nextTmp("__alit_");
  ctx.emitLine(`${desc.cTypeName} ${tmp}; memset(&${tmp}, 0, sizeof(${tmp}));`);
  if (!desc.isZst) {
    evals.forEach((ev, idx) => {
      ctx.emitLine(`${tmp}.items[${idx}] = ${consumeValOwnership(ctx, ev)};`);
    });
  }
  return ownTempVal(ctx, tmp, resTy, "arrl");
}

export function emitTupleExpr(ctx: C99CodegenCtx, e: TupleExpr, expectedTy?: TypeExpr): EmittedVal {
  const resTy = exprTypeOf(ctx, e, expectedTy);
  if (e.items.length === 0) return makeVoidVal();
  const desc = ctx.lowerLayout(resTy);
  const evals: EmittedVal[] = [];
  e.items.forEach((it, idx) => {
    const itTy = resTy.kind === "TypeTuple" ? resTy.items[idx] : undefined;
    evals.push(coerceValToExpected(ctx, ctx.emitOps.emitExpr(ctx, it, itTy), itTy, it.span));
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
