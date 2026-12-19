// ============================================================================
// backend/c99/emit_call —— C99 调用分派、方法/关联函数/闭包/算符与实参落点编排
//
// 职责：CallExpr、方法/关联函数/自由函数/内建/间接闭包/算符调用、实参物化与命名参数重排。
// 扩展 Seam：预留 FFI-4（import c / extern("C") 调用分派）与 P-06 v2（fmt.write 流式插值）。
// 约束：Layer 8；零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import type { ArenaRefType } from "../../core/arena_access.ts";
import {
  lastTypeArgs,
  splitPkgModKey,
  stdFmtSinkKindOf,
  stdMemIntrinsicOf,
  type CallArg,
  type CallExpr,
  type CallInst,
  type ClosureExpr,
  type EnumDecl,
  type Expr,
  type FnDecl,
  type InterpStringExpr,
  type TypeExpr,
  type TypeName,
} from "../../core/ast.ts";
import { selectMethod } from "../../sema/impl_providers.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { collectUserTraitSupertraits } from "../../sema/bound_alias.ts";
import { PRELUDE_BUILTIN_NAMES } from "../../sema/builtins.ts";
import { isViewType, sharedValueType } from "../../sema/predicates.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  isConcreteAssocProj,
  resolveImplTargetType,
  resolveStaticTypePathHead,
  substTypeParamsStatic,
} from "../../sema/type_subst.ts";
import {
  inferFnValueTypeArgs,
  lowerParamAbi,
  sanitizeCIdent,
  type CParamAbi,
  type MonoFnInst,
  type SafepointReason,
} from "../lower/index.ts";
import {
  C99CodegenCtx,
  cConstPtr,
  type ClosureRecord,
  type EmittedVal,
  type ErrorVariantMeta,
} from "./context.ts";
import {
  tryEmitBuiltinFreeCall,
  tryEmitBuiltinInstanceCall,
  tryEmitBuiltinStaticCall,
  type BuiltinCallArg,
} from "./emit_builtin.ts";
import { coerceValToExpected, emitOwnUnboxHeap } from "./emit_coerce.ts";
import {
  VOID_TY,
  consumeValOwnership,
  emitArenaTempGuardDropsSince,
  emitArgGcGuards,
  exprDeclKeyOf,
  exprTypeOf,
  extractRootIdentName,
  lookupDeclaredFieldType,
  lowerFnTypeAbi,
  makeVoidVal,
  materializePtr,
  ownTempVal,
  tryExtractStaticTypeHead,
} from "./emit_common.ts";
import {
  emitNullableNullExpr,
  emitNullableUnwrapExpr,
  emitResultErrExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDisplayFn,
  ensureDropFn,
  ensureFmtDispatchHelpers,
  traitVTableStructName,
  tryFindMonoOperator,
} from "./emit_decl.ts";
import {
  emitArenaSafeDirectCheck,
  emitRcheckAssertUnborrowedIfRoot,
  tryEmitArenaRefInstanceCall,
  tryEmitBumpArenaInstanceCall,
  tryEmitBumpArenaStaticCall,
  tryEmitGcInstanceCall,
  tryEmitHandleInstanceCall,
} from "./emit_domains.ts";
import {
  bindClosureEnvGcRoot,
  emitGcClearRootRef,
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
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

/** 具名顶层/跨模块函数作为一等函数值唯一入口（消除全部 [0] 盲取，设计卡 FC-7/FC-8） */
export function emitNamedFnValue(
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

/** D405 / FC-9：查找单态化用户 @operator 方法（未命中立即抛 MONO_OPERATOR_NOT_FOUND 失败关闭） */
export function findMonoOperator(
  ctx: C99CodegenCtx,
  rawRecvTy: TypeExpr,
  op: string,
  arity: number,
  span: SourceSpan,
  opCall?: CallInst,
): MonoFnInst {
  const hit = tryFindMonoOperator(ctx, rawRecvTy, op, arity, opCall);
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
      const peekOp = tryFindMonoOperator(ctx, innerTy, op, 1 + argVals.length, opCall);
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
  const target = findMonoOperator(ctx, lookupTy, op, 1 + argVals.length, span, opCall);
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

/** 栈闭包 `fn[...]`、堆闭包 `new heap fn[...]` 与托管闭包 `new gc fn[...]` */
export function emitClosureExpr(ctx: C99CodegenCtx, e: ClosureExpr, mode: "stack" | "heap" | "gc", outerTy?: TypeExpr): EmittedVal {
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
      const iv = ctx.emitOps.emitExpr(ctx, cap.init);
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
  ctx.emitOps.emitClosureBodyDef(ctx, record);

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
    v = ctx.emitOps.emitExprWithArenaParent(ctx, a.value, { kind: "CallArg", mode: a.mode }, expectedTy, arenaCallScoped).val;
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
export function emitCallExpr(ctx: C99CodegenCtx, e: CallExpr): EmittedVal {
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
    // 1b. 先检查是否是局部函数值/闭包变量（仅无模块声明 declKey 时查局部，杜绝同名形参劫持跨模块契约函数调用）
    const loc = e.callee.declKey === undefined ? ctx.lookupLocal(name) : null;
    if (loc !== null) {
      const fnVal = ctx.emitOps.emitIdentExpr(ctx, e.callee);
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
      const sinkKind = stdFmtSinkKindOf(fnDecl, ctx.blueprintContracts.get(fnKey));
      if (sinkKind !== null && e.args.length === 2 && e.args[1]!.value.kind === "InterpStringExpr") {
        return emitStdFmtSinkInterpCall(ctx, sinkKind, e.args[0]!, e.args[1]!.value, requireResTy(), e.span, arenaCallScoped);
      }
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
        const sinkKind = stdFmtSinkKindOf(fnDecl, ctx.blueprintContracts.get(fnKey));
        if (sinkKind !== null && e.args.length === 2 && e.args[1]!.value.kind === "InterpStringExpr") {
          return emitStdFmtSinkInterpCall(ctx, sinkKind, e.args[0]!, e.args[1]!.value, requireResTy(), e.span, arenaCallScoped);
        }
        const typeArgs = (e.inst?.call?.dictArgs ?? e.typeArgs ?? []).map((t) => ctx.substType(t));
        const mono = findMonoFreeFn(ctx, fnDecl, typeArgs, e.span);
        const resTy = hintResTy ?? monoReturnTypeOf(ctx, mono);
        return emitCallWithNamedReorder(ctx, mono, null, e.args, resTy, e.span, e, arenaCallScoped);
      }
    }

    // 2b. 静态类型头调用（经单一入口 tryExtractStaticTypeHead 排除值接收者，并经 resolveStaticTypePathHead 展开类型别名，关闭 D407 / D491 / 设计卡 FC-4）
    const staticPath = tryExtractStaticTypeHead(ctx, targetExpr);
    if (staticPath !== null) {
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
      const annotatedImpl = e.inst?.call?.recvTy == null && e.inst?.call?.implId !== undefined
        ? ctx.implById.get(e.inst.call.implId)
        : undefined;
      const hostTy: TypeExpr =
        e.inst?.call?.recvTy !== undefined && e.inst.call.recvTy !== null
          ? ctx.substType(e.inst.call.recvTy)
          : annotatedImpl !== undefined
            ? (() => {
                const rawT = resolveImplTargetType(annotatedImpl, ctx.typeAliases);
                const instT = annotatedImpl.typeParams.length > 0 && subImplArgs.length >= annotatedImpl.typeParams.length
                  ? substTypeParamsStatic(rawT, annotatedImpl.typeParams, subImplArgs)
                  : rawT;
                return ctx.substType(instT);
              })()
            : resolvedHead;
      if (!isConcreteAssocProj(hostTy)) {
        const hostImplArgs = subImplArgs.length > 0 ? subImplArgs : (hostTy.kind === "TypeName" ? lastTypeArgs(hostTy) : []);

        const userStatic = tryFindMonoMethod(ctx, hostTy, fieldName, hostImplArgs, e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span, "static", e.inst?.call);
        if (userStatic !== null) {
          const resTy = hintResTy ?? monoReturnTypeOf(ctx, userStatic);
          return emitCallWithNamedReorder(ctx, userStatic, null, e.args, resTy, e.span, e, arenaCallScoped);
        }

        // 惰性实参求值：仅在确认命中 BumpArena 或内建静态调用分支后才发射实参语句，严禁落空回退 2c 前提前求值（关闭 D491）
        const emitStaticArgs = (): readonly BuiltinCallArg[] => {
          const bStaticReserve: string[] = [];
          const out: BuiltinCallArg[] = e.args.map((a) => {
            const v = emitSingleCallArg(ctx, a, a.mode, arenaCallScoped, undefined, bStaticReserve);
            return { expr: a.mode === "own" ? consumeValOwnership(ctx, v) : v.expr, ty: v.ty, mode: a.mode };
          });
          for (const gAccess of bStaticReserve) emitGcGuardUpgradeSlot(ctx, gAccess, site);
          return out;
        };
        if (resolvedHeadShort === "BumpArena") {
          const aStatic = tryEmitBumpArenaStaticCall(ctx, fieldName, e.args.length, emitStaticArgs, e.span);
          if (aStatic !== null) {
            return ownTempVal(ctx, aStatic, requireResTy(), "bar");
          }
        }
        const bStatic = tryEmitBuiltinStaticCall(ctx, hostTy, fieldName, e.args.length, emitStaticArgs, requireResTy, e.span);
        if (bStatic !== null) {
          const resTy = requireResTy();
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
      if (isKnownStaticCallHead) {
        throw new C99CodegenError(
          "UNKNOWN_STATIC_CALL",
          `类型 \`${resolvedHeadName}\` 不存在静态关联函数或变体构造器 \`${fieldName}\``,
          e.span,
        );
      }
    }

    // 2c. 实例方法调用 `recv.method(...)`（消费 MethodRecv arena 角色并传递调用期守卫策略 arenaCallScoped）
    // 注：窄化后的局部可空变量与结构体可空字段已在 emitIdentExpr / emitFieldExpr 处解包为非空值与原槽地址
    const recvWrap = ctx.emitOps.emitExprWithArenaParent(ctx, targetExpr, { kind: "MethodRecv" }, undefined, arenaCallScoped);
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
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "arena" && fieldName !== "fmt_debug") {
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
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "handle" && fieldName !== "fmt_debug") {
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
    if (recvTy.kind === "TypeRef" && recvTy.ctor === "gc" && fieldName !== "fmt_debug") {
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

    // 2c-ii. 接收者自动解引用（heap / gc / borrow / arena @safe 直访；handle / gc(weak) 不解引用；fmt_debug 对 gc/borrow/arena 不解引用）
    let effRecv = recvVal;
    let directGcPtrForGuard: string | null = null;
    if (recvTy.kind === "TypeRef" && (recvTy.ctor === "heap" || (recvTy.ctor === "gc" && !recvTy.params.includes("weak") && fieldName !== "fmt_debug"))) {
      const innerTy = ctx.substType(recvTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__hrec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)(${recvVal.expr});`);
      if (recvTy.ctor === "gc") directGcPtrForGuard = `(void*)${p}`;
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    } else if (recvTy.kind === "TypeRef" && recvTy.ctor === "borrow" && fieldName !== "fmt_debug") {
      const innerTy = ctx.substType(recvTy.inner);
      const innerDesc = ctx.lowerLayout(innerTy);
      const p = ctx.nextTmp("__brec_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${p} = (${innerDesc.cTypeName}*)((${recvVal.expr}).ptr);`);
      effRecv = { expr: `(*${p})`, ty: innerTy, tempAliveFlag: null, addrExpr: p, sourceLocalAliveFlag: null };
      recvTy = innerTy;
    } else if (recvTy.kind === "TypeRef" && recvTy.ctor === "arena" && fieldName !== "fmt_debug") {
      const aTmp = ctx.nextTmp("__arec_");
      const aDesc = ctx.lowerLayout(recvTy);
      ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = ${recvVal.expr};`);
      const innerTy = ctx.substType(recvTy.inner);
      const peekMethod = tryFindMonoMethod(ctx, innerTy, fieldName, e.inst?.call?.implArgs ?? [], e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span, "instance", e.inst?.call);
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
    const userMethod = tryFindMonoMethod(ctx, recvTy, fieldName, e.inst?.call?.implArgs ?? [], e.inst?.call?.dictArgs ?? e.typeArgs ?? [], e.span, "instance", e.inst?.call);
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
      if (
        hn === "InlineBuf" &&
        (((fieldName === "push" || fieldName === "try_push") && idx === 0) ||
          ((fieldName === "insert" || fieldName === "try_insert") && idx === 1))
      ) return true;
      return false;
    };
    const isOwnSelfBuiltin =
      recvTy.kind === "TypeName" &&
      (((fieldName === "into_parent" || fieldName === "to_any_error") &&
        (nomName(recvTy) === "AnyError" || ctx.errors.has(nomName(recvTy)) || ctx.errorCodeSetByOwner.has(nomName(recvTy)))) ||
        (nomName(recvTy) === "StringBuf" && fieldName === "into_string"));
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
  const calleeVal = ctx.emitOps.emitExpr(ctx, e.callee);
  return emitIndirectFnCall(ctx, calleeVal, e.args, requireResTy(), e.span, e, arenaCallScoped);
}

/** P-06 v2.2 §3.1.2 #5：@std_fmt_sink("write" | "writeln") 两阶段流式块值降级（先左到右全求值槽、再借 out 流式写出，0 中间 String，返回 void ! FmtError） */
function emitStdFmtSinkInterpCall(
  ctx: C99CodegenCtx,
  sinkKind: "write" | "writeln",
  outArg: CallArg,
  interp: InterpStringExpr,
  resTy: TypeExpr,
  span: SourceSpan,
  arenaCallScoped: boolean,
): EmittedVal {
  const { fmtResC, fmtResDesc } = ensureFmtDispatchHelpers(ctx);
  // ① 第一阶段：按左到右先求值全部插值槽（具名位置借用，右值进语句临时栈帧，LIFO 清理）
  const evalSlots: { readonly tmpVar: string; readonly ty: TypeExpr; readonly dispFn: string }[] = [];
  for (const slot of interp.slots) {
    const sv = ctx.emitOps.emitExpr(ctx, slot);
    const sTy = ctx.substType(sv.ty);
    const sDesc = ctx.lowerLayout(sTy);
    const dispFn = ensureDisplayFn(ctx, sTy);
    const sTmp = ctx.nextTmp("__fslot_");
    ctx.emitLine(`${sDesc.cTypeName} ${sTmp} = ${sv.expr};`);
    evalSlots.push({ tmpVar: sTmp, ty: sTy, dispFn });
  }
  // ② 第二阶段：取得 out: mut dyn FmtWrite 并顺序流式写出
  const outDynTy: TypeExpr = {
    kind: "TypeDyn",
    mode: "mut",
    target: { kind: "TypeName", path: ["FmtWrite"], segArgs: [[]], span },
    span,
  };
  const outVal = emitSingleCallArg(ctx, outArg, outArg.mode, arenaCallScoped, outDynTy);
  const outVar = ctx.nextTmp("__fsout_");
  const resVar = ctx.nextTmp("__fsres_");
  ctx.emitLine(`jn_dyn_t ${outVar} = ${outVal.expr};`);
  ctx.emitLine(`${fmtResC} ${resVar} = ${emitResultOkExpr(null, fmtResDesc)};`);
  for (let i = 0; i < interp.parts.length; i++) {
    const part = interp.parts[i]!;
    if (part.length > 0) {
      const litExpr = ctx.staticStringExpr(part);
      ctx.emitLine(`if (${emitResultIsOkExpr(resVar)}) { ${resVar} = __jn_fmt_write_str(&${outVar}, ${litExpr}); }`);
    }
    if (i < evalSlots.length) {
      const es = evalSlots[i]!;
      ctx.emitLine(`if (${emitResultIsOkExpr(resVar)}) { ${resVar} = ${es.dispFn}(&${es.tmpVar}, &${outVar}); }`);
    }
  }
  if (sinkKind === "writeln") {
    ctx.emitLine(`if (${emitResultIsOkExpr(resVar)}) { ${resVar} = __jn_fmt_write_cstr(&${outVar}, "\\n", 1u); }`);
  }
  return ownTempVal(ctx, resVar, resTy, "fsink");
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
  callKind: "any" | "static" | "instance" = "any",
  callInst?: CallInst,
): MonoFnInst | null {
  const selfKey = ctx.serializeTypeKey(recvTy);
  const subDict = dictArgs.map((t) => ctx.serializeTypeKey(t));
  const subImpl = implArgs.map((t) => ctx.serializeTypeKey(t));
  const cands = ctx.mono.fns.filter(
    (f) =>
      f.decl.name === methodName &&
      (callKind === "any" ||
        (callKind === "static" ? f.decl.params[0]?.isSelf !== true : f.decl.params[0]?.isSelf === true)) &&
      ((f.selfType !== null && ctx.serializeTypeKey(f.selfType) === selfKey) ||
        (f.selfType === null && f.ownerTypeKey === selfKey)),
  );
  if (cands.length === 0) {
    if (recvTy.kind === "TypeSlice" && recvTy.mutable) {
      return tryFindMonoMethod(ctx, { kind: "TypeSlice", elem: recvTy.elem, span: recvTy.span }, methodName, implArgs, dictArgs, span, callKind, callInst);
    }
    return null;
  }
  const allWant = [...subImpl, ...subDict];
  const matchArgs = (c: MonoFnInst): boolean =>
    (c.typeArgs.length === subDict.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === subDict[i])) ||
    (allWant.length > 0 && c.typeArgs.length === allWant.length && c.typeArgs.every((a, i) => ctx.serializeTypeKey(a) === allWant[i]));

  const matched = cands.filter(matchArgs);
  const pool =
    matched.length > 0
      ? matched
      : subDict.length === 0
        ? cands.filter((c) => c.decl.typeParams.length === 0)
        : [];
  if (pool.length === 0) return null;

  const callerModKey = ctx.activeFn?.modKey ?? ctx.headKey;
  const traitKeyOf = (c: MonoFnInst): string | null => c.traitDeclKey !== undefined ? c.traitDeclKey : c.traitKey;

  // R2p：优先直接按检查器写入的 providerFn 精确命中单态化实例
  if (callInst?.providerFn !== undefined) {
    const byPf = pool.filter((c) => c.providerFn === callInst.providerFn);
    if (byPf.length === 1) return byPf[0]!;
    if (byPf.length > 1) {
      if (callInst.traitDeclKey !== undefined) {
        const byTk = byPf.filter((c) => traitKeyOf(c) === callInst.traitDeclKey || c.traitKey === callInst.traitDeclKey);
        if (byTk.length >= 1) return byTk[0]!;
      }
      return byPf[0]!;
    }
  }

  if (callInst?.traitDeclKey === null) {
    const inh = pool.filter((c) => traitKeyOf(c) === null);
    if (inh.length === 0) return null;
    if (inh.length === 1) return inh[0]!;
    if (callInst.implModKey !== undefined && callInst.implModKey !== "") {
      const byMod = inh.filter((c) => (c.implModKey ?? c.modKey) === callInst.implModKey);
      if (byMod.length === 1) return byMod[0]!;
    }
    throw new C99CodegenError(
      "MONO_METHOD_AMBIGUOUS",
      `方法 \`${selfKey}.${methodName}\` 匹配到多个固有单态化实例（count=${inh.length}）`,
      span,
    );
  }

  if (callInst?.traitDeclKey !== undefined) {
    const tk = callInst.traitDeclKey;
    const sel = selectMethod(ctx.providerTable, recvTy, methodName, undefined, {
      view: "exec",
      traitDeclKeyHint: tk,
      implModKeyHint: callInst.implModKey,
    });
    if (sel.kind === "reported") {
      throw new C99CodegenError(
        "REPORTED_IMPL",
        `方法 \`${selfKey}.${methodName}\` 命中已被静态检查拒绝的 impl（${sel.entry.reportedReason ?? "reported"}），代码生成失败关闭`,
        span,
      );
    }
    if (sel.kind === "ok" && sel.slot.providerFn !== null) {
      const byPf = pool.filter((c) => c.providerFn === sel.slot.providerFn);
      if (byPf.length >= 1) {
        const byTk = byPf.filter((c) => traitKeyOf(c) === tk || c.traitKey === tk);
        return byTk[0] ?? byPf[0]!;
      }
    }
    const byTrait = pool.filter((c) => traitKeyOf(c) === tk || c.traitKey === tk);
    if (byTrait.length > 0) {
      const byMod =
        callInst.implModKey !== undefined && callInst.implModKey !== ""
          ? byTrait.filter((c) => (c.implModKey ?? c.modKey) === callInst.implModKey)
          : [];
      const narrowed = byMod.length > 0 ? byMod : byTrait;
      const nonDef = narrowed.filter((c) => c.kind !== "trait_default");
      const pick = nonDef.length > 0 ? nonDef : narrowed;
      if (pick.length >= 1) return pick[0]!;
    }
    const covDirect = ctx.mono.coveredTraitMethods?.get(`${tk}|${selfKey}|${methodName}`);
    if (covDirect !== undefined) {
      if (pool.includes(covDirect)) return covDirect;
      const byCovMod = pool.filter(
        (c) => traitKeyOf(c) === null && (c.implModKey ?? c.modKey) === (covDirect.implModKey ?? covDirect.modKey),
      );
      if (byCovMod.length === 1) return byCovMod[0]!;
    }
    // 超 trait 成员调用：回落其他 trait 候选
    const otherTrait = pool.filter((c) => traitKeyOf(c) !== null);
    if (otherTrait.length === 1) return otherTrait[0]!;
    if (otherTrait.length > 1) {
      const nonDef = otherTrait.filter((c) => c.kind !== "trait_default");
      if (nonDef.length === 1) return nonDef[0]!;
    }
    return null;
  }

  // 无 callInst 提示（如自动派生内建 Trait 调用或未注解契约表达式）：统一查 providerTable 执行视图
  const sel = selectMethod(ctx.providerTable, recvTy, methodName, { modKey: callerModKey }, { view: "exec" });
  if (sel.kind === "reported") {
    throw new C99CodegenError(
      "REPORTED_IMPL",
      `方法 \`${selfKey}.${methodName}\` 命中已被静态检查拒绝的 impl（${sel.entry.reportedReason ?? "reported"}），代码生成失败关闭`,
      span,
    );
  }
  if (sel.kind === "ok" && sel.slot.providerFn !== null) {
    const byPf = pool.filter((c) => c.providerFn === sel.slot.providerFn);
    if (byPf.length >= 1) return byPf[0]!;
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
      () => ctx.emitOps.emitExpr(ctx, p.default!, expectedParamTy, true),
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
