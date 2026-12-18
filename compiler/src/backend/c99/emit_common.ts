// ============================================================================
// backend/c99/emit_common —— C99 底层共享帧槽清理、守卫提升与值/类型辅助
//
// 职责：承接 emit_domains / emit_coerce / emit_call / emit_agg / emit_expr / emit_stmt
//       共用的无环底层辅助（LIFO 帧槽析构、临时守卫释放与逃逸提升、值封装、类型查询与结构不变式）。
// 约束：Layer 5（严格位于 emit_domains 之下）；零模块级可变状态（E37 安全）；严守 E43 规则 7。
// ============================================================================

import { matchArenaBorrowCall } from "../../core/arena_access.ts";
import {
  lastTypeArgs,
  parseTupleFieldIndex,
  type Expr,
  type Pattern,
  type PropagateExpr,
  type TypeExpr,
  type TypeName,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { isViewType, sharedValueType } from "../../sema/predicates.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  lowerParamAbi,
  lowerReturnAbi,
  sanitizeCIdent,
  type CReturnAbi,
  type MonoVTableInst,
} from "../lower/index.ts";
import {
  C99CodegenCtx,
  cConstPtr,
  cStringLiteral,
  type C99ParamInfo,
  type EmittedVal,
} from "./context.ts";
import { ensureCloneFn, ensureDropFn } from "./emit_decl.ts";
import {
  emitGcClearRootRef,
  emitGcCompRootLinkWithId,
  emitGcGuardEnterSlot,
  emitGcNullifyPointsForNode,
  emitGcShadowSetSlot,
  emitGcUserDropSafepointAudit,
  extractGcRawPtrExpr,
  isStrongGcType,
  typeMayContainStrongGc,
} from "./emit_gc.ts";
import { patternContainsOwn } from "./emit_pat.ts";
import { C99CodegenError } from "./types.ts";

/** 按 LIFO 逆序清理当前函数中所有 `scopeDepth >= minDepth` 的仍存活帧槽（RT-Vol.4 §5：先 drop 再摘除直接影子槽与复合根） */
export function emitScopeExitDrops(ctx: C99CodegenCtx, minDepth: number): void {
  const fn = ctx.activeFn!;
  const hasScopeUserDropSp =
    ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 &&
    (fn.gcShadowIndex?.safepointsByReason.get("user_drop_hook")?.some((sp) => sp.detail.startsWith("scope_exit drop ")) ?? false);
  // 第一遍（LIFO）：先 drop 全部值/守卫槽，紧随其后摘除该槽绑定的直接影子槽与复合根
  for (let i = fn.frameSlots.length - 1; i >= 0; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.scopeDepth < minDepth) continue;
    if (slot.customDropFn === "__jn_gc_comp_cleanup") continue;
    const dropFn = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
    if (dropFn === null) continue;
    if (hasScopeUserDropSp && slot.customDropFn === undefined && slot.ty !== null && slot.dropAction !== "none") {
      ctx.emitLine(`if (__fr.${slot.fieldName}_alive) {`);
      fn.indent += 1;
      emitGcUserDropSafepointAudit(ctx, null, `"scope_exit_drop"`);
      ctx.emitLine(`__fr.${slot.fieldName}_alive = false; ${dropFn}(&__fr.${slot.fieldName});`);
      fn.indent -= 1;
      ctx.emitLine(`}`);
    } else {
      ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${dropFn}(&__fr.${slot.fieldName}); }`);
    }
    if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && slot.gcShadowSlotIdx !== undefined && slot.gcShadowSlotIdx !== null) {
      ctx.emitLine(`if (__fr.__gc_sf_active) __jn_gc_shadow_set(&__fr.__gc_sf, ${slot.gcShadowSlotIdx}u, (void*)(NULL), "scope_exit");`);
    }
    if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && slot.gcCompRootAliveFlagExpr != null && slot.gcCompRootAccessExpr != null) {
      ctx.emitLine(`if (${slot.gcCompRootAliveFlagExpr}) { ${slot.gcCompRootAliveFlagExpr} = false; __jn_gc_comp_cleanup(&${slot.gcCompRootAccessExpr}); }`);
    }
  }
  // 第二遍（LIFO）：摘除其余独立复合根（如借用复合形参 stack_param）
  for (let i = fn.frameSlots.length - 1; i >= 0; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.scopeDepth < minDepth || slot.customDropFn !== "__jn_gc_comp_cleanup") continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; __jn_gc_comp_cleanup(&__fr.${slot.fieldName}); }`);
  }
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && fn.tempShadowCleanups.length > 0) {
    for (let i = fn.tempShadowCleanups.length - 1; i >= 0; i -= 1) {
      const tc = fn.tempShadowCleanups[i]!;
      if (tc.scopeDepth < minDepth) continue;
      ctx.emitLine(`if (__fr.__gc_sf_active) __jn_gc_shadow_set(&__fr.__gc_sf, ${tc.slotIdx}u, (void*)(NULL), "scope_exit_temp");`);
    }
  }
}

/** 语句末尾清理该语句期间新分配的且未被消费的临时帧槽（按 LIFO 逆序，RT-Vol.4 §5 先 drop 再摘除影子槽与复合根，FC-18） */
export function emitTempDropsSince(ctx: C99CodegenCtx, startIdx: number): void {
  const fn = ctx.activeFn!;
  for (let i = fn.frameSlots.length - 1; i >= startIdx; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (!slot.isTemp || slot.customDropFn === "__jn_gc_comp_cleanup") continue;
    const dropFn = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
    if (dropFn === null) continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${dropFn}(&__fr.${slot.fieldName}); }`);
    if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && slot.gcShadowSlotIdx !== undefined && slot.gcShadowSlotIdx !== null) {
      ctx.emitLine(`if (__fr.__gc_sf_active) __jn_gc_shadow_set(&__fr.__gc_sf, ${slot.gcShadowSlotIdx}u, (void*)(NULL), "temp_drop");`);
    }
    if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && slot.gcCompRootAliveFlagExpr != null && slot.gcCompRootAccessExpr != null) {
      ctx.emitLine(`if (${slot.gcCompRootAliveFlagExpr}) { ${slot.gcCompRootAliveFlagExpr} = false; __jn_gc_comp_cleanup(&${slot.gcCompRootAccessExpr}); }`);
    }
  }
  for (let i = fn.frameSlots.length - 1; i >= startIdx; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (!slot.isTemp || slot.customDropFn !== "__jn_gc_comp_cleanup") continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; __jn_gc_comp_cleanup(&__fr.${slot.fieldName}); }`);
  }
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && fn.tempShadowCleanups.length > 0) {
    for (let i = fn.tempShadowCleanups.length - 1; i >= 0; i -= 1) {
      const tc = fn.tempShadowCleanups[i]!;
      if (tc.frameMark < startIdx) continue;
      ctx.emitLine(`if (__fr.__gc_sf_active) __jn_gc_shadow_set(&__fr.__gc_sf, ${tc.slotIdx}u, (void*)(NULL), "temp_drop_slot");`);
      fn.tempShadowCleanups.splice(i, 1);
    }
  }
}

/** 调用期立即释放 [startIdx, frameSlots.length) 内临时 arena 借用守卫（对齐 jrt wrapCallWithGuards，设计卡 FC-11） */
export function emitArenaTempGuardDropsSince(ctx: C99CodegenCtx, startIdx: number): void {
  const fn = ctx.activeFn!;
  for (let i = fn.frameSlots.length - 1; i >= startIdx; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (!slot.isTemp || slot.customDropFn !== "__jn_arena_guard_cleanup") continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; __jn_arena_guard_cleanup(&__fr.${slot.fieldName}); }`);
  }
}

/**
 * 逃逸视图守卫提升为外层临时守卫槽（设计卡 FC-12 / 返工统一生命周期模型）：
 * 当控制流块/分支臂向外部产出视图（三值 isViewType !== "no"，deferred 按视图保守处理）时，
 * 将该尾/臂表达式在 fromDepth 登记的 arena 守卫槽提升为外层深度 targetDepth = max(0, fromDepth - 1) 的**临时**守卫槽（isTemp = true）。
 * - 若外层仅作语句内临时消费（下标、算术、实参、while/if/guard 条件、for 迭代源），由外层 emitTempDropsSince / emitArenaTempGuardDropsSince 及时释放；
 * - 若外层真正进入 ValStmt / VarStmt / 视图重绑赋值，由 adoptViewBindingArenaGuards 收为作用域级（isTemp = false）。
 * 严格按 slot.scopeDepth === fromDepth 匹配，绝不误触内层已关闭作用域的局部守卫。
 */
export function promoteEscapingArenaViewGuards(
  ctx: C99CodegenCtx,
  startIdx: number,
  fromDepth: number,
  ty: TypeExpr,
): void {
  if (isViewType(ctx.predIndex, ctx.substType(ty)) === "no") return;
  const fn = ctx.activeFn!;
  const targetDepth = Math.max(0, fromDepth - 1);
  for (let i = startIdx; i < fn.frameSlots.length; i += 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.scopeDepth !== fromDepth) continue;
    if (slot.customDropFn === "__jn_arena_guard_cleanup") {
      slot.isTemp = true;
      slot.scopeDepth = targetDepth;
    } else if (slot.isTemp) {
      // 控制流臂尾擦除为借用视图（如 dyn Trait）时，被借用的右值语句临时（Temp_stmt）须随视图提升至外层深度，由语句末 emitTempDropsSince 释放
      slot.scopeDepth = targetDepth;
    }
  }
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && fn.tempShadowCleanups.length > 0) {
    for (let i = 0; i < fn.tempShadowCleanups.length; i += 1) {
      const tc = fn.tempShadowCleanups[i]!;
      if (tc.scopeDepth === fromDepth && tc.frameMark >= startIdx) {
        fn.tempShadowCleanups[i] = { ...tc, scopeDepth: targetDepth };
      }
    }
  }
}

export const VOID_TY: TypeName = {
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
    // D404 / FC-1..FC-3：非 SharedValue 独占资源（如 Vec / SlotBuf / InlineBuf / BumpArena / heap T / 含 Drop 结构体）自活局部隐式移出时，
    // 统一失活原局部帧槽并清零直接/复合 GC 影子根（含附着在同一表达式上的临时复合根/直接槽），彻底杜绝 double-free 与 GC_AUDIT_DANGLING_ROOT
    if (val.sourceLocalAliveFlag !== null) {
      if (
        val.tempCompRootAliveFlag !== null &&
        val.tempCompRootAliveFlag !== undefined &&
        val.tempCompRootAccessExpr !== null &&
        val.tempCompRootAccessExpr !== undefined
      ) {
        ctx.emitLine(`if (${val.tempCompRootAliveFlag}) { ${val.tempCompRootAliveFlag} = false; __jn_gc_comp_cleanup(&${val.tempCompRootAccessExpr}); }`);
      }
      if (val.tempShadowSlotIdx !== null && val.tempShadowSlotIdx !== undefined) {
        emitGcShadowSetSlot(ctx, val.tempShadowSlotIdx, "NULL", `"consume_local_temp"`);
      }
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

/** 解析控制流壳（if / match / catch / ??）的最终承载类型，兼容前端把 ResultLift 留在分支而非壳上的场景 */
export function resolveShellResultType(ctx: C99CodegenCtx, e: Expr, expectedTy?: TypeExpr): TypeExpr {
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
export function anchorTempRootIfPlanned(ctx: C99CodegenCtx, e: Expr, val: EmittedVal): EmittedVal {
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

export function recordBodyExprEmitted(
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
export function isRangeIndexExpr(ctx: C99CodegenCtx, idxExpr: Expr): boolean {
  if (idxExpr.ty === undefined) return false;
  const it = ctx.substType(idxExpr.ty);
  return it.kind === "TypeName" && (nomName(it) === "Range" || nomName(it) === "RangeInclusive");
}

export function findArenaPlaceChainRoot(ctx: C99CodegenCtx, e: Expr): PropagateExpr | null {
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

/** 查找 (traitKey, concreteType) 对应的单态化虚表（失败关闭，严格按 `${cKey}=>${traitKey}` 唯一键命中） */
export function findVTable(ctx: C99CodegenCtx, traitKey: string, concreteTy: TypeExpr, span: SourceSpan): MonoVTableInst {
  const cKey = ctx.serializeTypeKey(concreteTy);
  const direct = ctx.vtableByKey.get(`${cKey}=>${traitKey}`);
  if (direct !== undefined) return direct;
  throw new C99CodegenError("VTABLE_NOT_FOUND", `找不到 (${traitKey}, ${cKey}) 对应的虚表`, span);
}

/** 剥离期望类型外层的 Result.ok 与 Nullable 壳，供构造/单元枚举上下文推断使用 */
export function peelExpectedForValue(ctx: C99CodegenCtx, exp: TypeExpr | undefined): TypeExpr | null {
  if (exp === undefined) return null;
  let cur = ctx.substType(exp);
  while (cur.kind === "TypeResult" || cur.kind === "TypeNullable") {
    cur = ctx.substType(cur.kind === "TypeResult" ? cur.ok : cur.inner);
  }
  return cur;
}

/** 在构造式/单元枚举变体省略型参或含未固化自然整数字面量差异时，按剥壳后的同名期望类型落定泛型实参 */
export function refineExpectedNominal(ctx: C99CodegenCtx, cur: TypeExpr, expectedTy: TypeExpr | undefined): TypeExpr {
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

/** 擦除后的 `TypeFn` 单一 ABI 降级入口（供闭包体、间接调用点与具名函数值 thunk 三处唯一共用，不动 P-01 lowerFnSignature） */
export function lowerFnTypeAbi(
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

export function intHelperTag(typeName: string, ptrBytes: 4 | 8): string {
  if (typeName === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (typeName === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return typeName;
}

export function unsignedCTypeForWidth(bits: number): string {
  if (bits === 8) return "uint8_t";
  if (bits === 16) return "uint16_t";
  if (bits === 32) return "uint32_t";
  return "uint64_t";
}

export function signedMinMacro(bits: number): string {
  if (bits === 8) return "INT8_MIN";
  if (bits === 16) return "INT16_MIN";
  if (bits === 32) return "INT32_MIN";
  return "INT64_MIN";
}

export function signedMaxMacro(bits: number): string {
  if (bits === 8) return "INT8_MAX";
  if (bits === 16) return "INT16_MAX";
  if (bits === 32) return "INT32_MAX";
  return "INT64_MAX";
}

export function unsignedMaxMacro(bits: number): string {
  if (bits === 8) return "UINT8_MAX";
  if (bits === 16) return "UINT16_MAX";
  if (bits === 32) return "UINT32_MAX";
  return "UINT64_MAX";
}

/** 共享 helper：消费 lowerModuleGc 在表达式节点登记的 call_arg_read / call_arg_mut 守卫，返回进入 Reserve 模式的守卫槽供两阶段升级（设计卡 FC-6） */
export function emitArgGcGuards(ctx: C99CodegenCtx, argExpr: Expr | null, val: EmittedVal): string[] {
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

/** 查询结构体/元组/Range 成员的声明具体类型（供可选链逐跳投影、2c 函数字段直发与 .jni 契约缺 .ty 补齐共用） */
export function lookupDeclaredFieldType(ctx: C99CodegenCtx, baseTy: TypeExpr, fieldName: string): TypeExpr | null {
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

export function exprDeclKeyOf(e: Expr): string | undefined {
  if (e.kind === "IdentExpr" || e.kind === "FieldExpr") return e.declKey;
  return undefined;
}

export function tryExtractStaticTypePath(e: Expr): string[] | null {
  if (e.kind === "IdentExpr") {
    return [e.name];
  }
  if (e.kind === "FieldExpr") {
    const p = tryExtractStaticTypePath(e.target);
    return p !== null ? [...p, e.name] : null;
  }
  return null;
}

/**
 * 静态类型头路径唯一判据（供 emit_call.ts 与 emit_agg.ts 共用，关闭 D491）：
 * 若 `e` 表示静态类型头（非值接收者/基址），返回路径段数组；否则返回 `null`。
 * 统一排除：
 *   1. 前端类型检查器已定型为值表达式的节点（`e.ty !== undefined`：涵盖模块常量、关联常量、枚举/错误无载变体、局部/静态变量、const 泛型参数等）；
 *   2. 未经函数体定型的 `.jni` 蓝图契约 AST 中：局部绑定遮蔽、const 泛型参数与模块常量头（`constDecls`）。
 */
export function tryExtractStaticTypeHead(ctx: C99CodegenCtx, e: Expr): string[] | null {
  if (e.ty !== undefined) return null;
  const path = tryExtractStaticTypePath(e);
  if (path === null) return null;
  const dk = exprDeclKeyOf(e);
  if (dk !== undefined) {
    const un = unameOfKey(dk);
    if (ctx.constDecls.has(un) || ctx.fns.has(un)) return null;
    return path;
  }
  if (ctx.lookupLocal(path[0]!) !== null) return null;
  const constParam = ctx.activeFn?.typeEnv.get(path[0]!);
  if (constParam !== undefined && constParam.kind === "TypeConstArg") return null;
  const tail = path[path.length - 1]!;
  const isModuleConst =
    ctx.constDecls.has(tail) &&
    !ctx.structs.has(tail) &&
    !ctx.enums.has(tail) &&
    !ctx.errors.has(tail) &&
    !ctx.typeAliases.has(tail);
  if (isModuleConst) return null;
  return path;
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
      const iv = ctx.emitOps.emitExpr(ctx, inv, undefined, true);
      ctx.emitLine(
        `if (!(${iv.expr})) __jn_contract_fail("invariant", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(st.name)}, "invariant", ${ctx.siteLit(inv.span)}, "ensure struct invariant holds");`,
      );
      emitTempDropsSince(ctx, mark);
    }
  });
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
