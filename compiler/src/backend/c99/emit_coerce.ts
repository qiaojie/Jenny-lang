// ============================================================================
// backend/c99/emit_coerce —— C99 隐式转换链、可空/Result/dyn 擦除与显式转型
//
// 职责：applyCoercions（全部 8 类 Coercion）、coerceValToExpected、emitResultConvertExpr、
//       CastExpr 与 OwnExpr / heap 解壳发射。
// 约束：Layer 7；零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import type {
  CastExpr,
  Coercion,
  Expr,
  TypeExpr,
  UnaryExpr,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { C99CodegenCtx, type EmittedVal } from "./context.ts";
import {
  intBitWidth,
  isFloatTypeName,
  isIntTypeName,
  isSignedIntName,
  isUnsignedIntName,
} from "./emit_builtin.ts";
import {
  anchorTempRootIfPlanned,
  consumeValOwnership,
  exprTypeOf,
  extractRootIdentName,
  findVTable,
  materializePtr,
  ownTempVal,
  recordBodyExprEmitted,
  signedMaxMacro,
  signedMinMacro,
  unsignedMaxMacro,
} from "./emit_common.ts";
import {
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  lookupErrorVariantMeta,
} from "./emit_decl.ts";
import { emitRcheckAssertUnborrowedIfRoot } from "./emit_domains.ts";
import { emitGcClearRootRef, emitGcNullifyPointsForNode, emitGcShadowSetSlot } from "./emit_gc.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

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
        const isDebugTrait = nomName(c.trait) === "Debug";
        const eraseTy =
          rawErase.kind === "TypeRef" &&
          (isDebugTrait
            ? rawErase.ctor === "heap"
            : (rawErase.ctor === "heap" || rawErase.ctor === "gc" || rawErase.ctor === "borrow" || rawErase.ctor === "arena"))
            ? ctx.substType(rawErase.inner)
            : rawErase;
        const vt = findVTable(ctx, nomName(c.trait), eraseTy, span);
        let ptr: string;
        if (cur.ty.kind === "TypeRef" && cur.ty.ctor === "heap") {
          ptr = `(void*)(${cur.expr})`;
        } else if (!isDebugTrait && cur.ty.kind === "TypeRef" && cur.ty.ctor === "gc" && !cur.ty.params.includes("weak")) {
          ptr = `(void*)(${cur.expr})`;
        } else if (!isDebugTrait && cur.ty.kind === "TypeRef" && cur.ty.ctor === "borrow") {
          ptr = `(${cur.expr}).ptr`;
        } else if (!isDebugTrait && cur.ty.kind === "TypeRef" && cur.ty.ctor === "arena") {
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

/** 唯一 `own *p` heap 拆箱辅助（由 emitOwnExpr 形态 1 与公共实参管线 emitSingleCallArg 共用，设计卡 FC-1/FC-2） */
export function emitOwnUnboxHeap(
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
  const ptrVal = ctx.emitOps.emitExpr(ctx, derefExpr.operand);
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
export function emitOwnExpr(ctx: C99CodegenCtx, ownExpr: Extract<Expr, { kind: "OwnExpr" }>): EmittedVal {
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
  const val = ctx.emitOps.emitExpr(ctx, inner);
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

/** 显式标量转换 as<T>() / try_as<T>()（零 C11 浮点转整数 UB） */
export function emitCastExpr(ctx: C99CodegenCtx, e: CastExpr): EmittedVal {
  const src = ctx.emitOps.emitExpr(ctx, e.target);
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
