// ============================================================================
// backend/c99/emit_stmt —— C99 语句、控制流、清理帧、契约与入口/测试驱动代码生成
//
// 覆盖：全部 17 类 Core Stmt、jn_cleanup_frame_t 同步清理帧、3 步覆盖赋值、
//       requires/ensures/old 契约、main/fn/all_fns/.jni jenny_test 入口生成。
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import {
  isArenaStrType,
  type ArenaRefType,
} from "../../core/arena_access.ts";
import {
  lastTypeArgs,
  parseTupleFieldIndex,
  type AssignStmt,
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type ContractClause,
  type Expr,
  type FnDecl,
  type ForStmt,
  type GuardStmt,
  type LValue,
  type OldExpr,
  type Pattern,
  type RcheckStmt,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type ValStmt,
  type VarStmt,
  type WhileStmt,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { BUILTIN_METHODS } from "../../sema/builtins.ts";
import { isViewType } from "../../sema/predicates.ts";
import { nomName } from "../../sema/type_names.ts";
import { structInvariantWeavePolicy } from "../../sema/type_subst.ts";
import {
  lowerReturnAbi,
  sanitizeCIdent,
  type CReturnAbi,
  type MonoFnInst,
} from "../lower/index.ts";
import {
  cConstPtr,
  C99CodegenCtx,
  cStringLiteral,
  unquoteJennyString,
  type ActiveFnState,
  type ClosureRecord,
} from "./context.ts";
import {
  ensureSlotBufHelperPrefix,
  isIntTypeName,
} from "./emit_builtin.ts";
import {
  emitNullableIsSomeExpr,
  emitNullableUnwrapExpr,
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDropFn,
  ensureEqFn,
  tryFindMonoOperator,
} from "./emit_decl.ts";
import {
  coerceValToExpected,
  condContainsIsTest,
  consumeMatchedScrutineeIfOwned,
  consumeValOwnership,
  emitActiveFnStructInvariantCheck,
  emitCheckedBinaryOp,
  emitExpr,
  emitExprWithArenaParent,
  emitUserOperatorCall,
  exprFinalTypeOf,
  exprTypeOf,
  flattenAndConjuncts,
  makeVoidVal,
  materializePtr,
  ownTempVal,
  stripOuterParen,
  type EmittedVal,
} from "./emit_expr.ts";
import {
  emitArenaByteRangeExprs,
  emitArenaErrToJnErrorExpr,
  emitArenaSafeDirectCheck,
  emitHandleErrToJnErrorExpr,
  emitRcheckAssertUnborrowedIfRoot,
  subtreeContainsNewStack,
} from "./emit_domains.ts";
import {
  bindLocalGcRoot,
  bindParamGcRoot,
  buildActiveGcGuardMap,
  compileShadowPlanIndex,
  emitGcClearRootRef,
  emitGcCompRootLinkWithId,
  emitGcGuardEnterSlot,
  emitGcNullifyPointsForNode,
  emitGcOverwriteRefreshForNode,
  emitGcSafepointAuditForNode,
  emitGcShadowSetSlot,
  emitGcUserDropSafepointAudit,
  emitGcWriteCheck,
  extractGcRawPtrExpr,
  isStrongGcType,
  lookupFnShadowPlan,
  typeMayContainStrongGc,
  verifyShadowPlanClosure,
} from "./emit_gc.ts";
import {
  bindPatternLocal,
  emitIrrefutablePatternBind,
  emitPatternTestAndBind,
  patternContainsOwn,
  promoteDeferredOwnBinds,
  type DeferredOwnBind,
} from "./emit_pat.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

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

/** 收集 `[startIdx..end)` 中位于 `depth` 且属于本次求值的 arena 守卫帧槽（不限 isTemp，统一覆盖直接 get()? 与控制流壳提升槽） */
function collectViewArenaGuardCandidates(
  ctx: C99CodegenCtx,
  startIdx: number,
  depth: number,
  excludeNames?: ReadonlySet<string>,
): { readonly fieldName: string; readonly accessExpr: string; readonly aliveFlagExpr: string; isTemp: boolean; scopeDepth: number }[] {
  const fn = ctx.activeFn!;
  const out: { readonly fieldName: string; readonly accessExpr: string; readonly aliveFlagExpr: string; isTemp: boolean; scopeDepth: number }[] = [];
  for (let i = startIdx; i < fn.frameSlots.length; i += 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.customDropFn !== "__jn_arena_guard_cleanup") continue;
    if (slot.scopeDepth !== depth) continue;
    if (excludeNames !== undefined && excludeNames.has(slot.fieldName)) continue;
    out.push({
      fieldName: slot.fieldName,
      accessExpr: `__fr.${slot.fieldName}`,
      aliveFlagExpr: `__fr.${slot.fieldName}_alive`,
      get isTemp() { return slot.isTemp; },
      set isTemp(v: boolean) { slot.isTemp = v; },
      get scopeDepth() { return slot.scopeDepth; },
      set scopeDepth(v: number) { slot.scopeDepth = v; },
    });
  }
  return out;
}

/**
 * 视图绑定接管临时 arena 借用守卫（设计卡 FC-12）：
 * 当 ValStmt / 同层非追踪视图重绑的目标类型满足三值 isViewType !== "no" 时，
 * 将初值/右值求值期间新建且位于当前作用域深度的临时 arena 守卫槽转为作用域级（isTemp = false），
 * 防止句末 emitTempDropsSince 提前释放；非视图绑定不接管，由句末 emitTempDropsSince 释放。
 */
export function adoptViewBindingArenaGuards(
  ctx: C99CodegenCtx,
  startIdx: number,
  ty: TypeExpr,
  targetDepth = ctx.currentScopeDepth(),
): void {
  if (isViewType(ctx.predIndex, ctx.substType(ty)) === "no") return;
  const fn = ctx.activeFn!;
  for (let i = startIdx; i < fn.frameSlots.length; i += 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.isTemp && slot.customDropFn === "__jn_arena_guard_cleanup" && slot.scopeDepth === targetDepth) {
      slot.isTemp = false;
    }
  }
}

/** 发射代码块（建立词法作用域、逐句求值、尾表达式求值与作用域出口 LIFO 析构；discardResult 为真时不消费尾值局部） */
export function emitBlock(ctx: C99CodegenCtx, blk: Block, expectedTy?: TypeExpr, discardResult = false): EmittedVal {
  ctx.pushScope();
  const depth = ctx.currentScopeDepth();
  for (const s of blk.stmts) {
    emitStmt(ctx, s);
  }
  let res: EmittedVal = makeVoidVal();
  if (blk.tail !== null) {
    const tailMark = ctx.activeFn!.frameSlots.length;
    const tv = emitExpr(ctx, blk.tail, discardResult ? undefined : expectedTy, false, discardResult);
    if (!discardResult && !ctx.isVoidOrNever(tv.ty)) {
      // 逃逸视图 arena 守卫提升至外层深度，避免下方 emitScopeExitDrops(ctx, depth) 提前释放
      promoteEscapingArenaViewGuards(ctx, tailMark, depth, tv.ty);
      // 若尾值需析构且将跨出本块作用域，先消费并托管到外层深度（depth - 1）的临时槽，
      // 严禁让随后的 emitTempDropsSince 误释放刚写入的 outerSlot！
      const owned = consumeValOwnership(ctx, tv);
      const dropAct = ctx.classifyDrop(tv.ty);
      const beforeOuterIdx = ctx.activeFn!.frameSlots.length;
      if (dropAct !== "none") {
        const curScope = ctx.popScope();
        const outerSlot = ctx.allocFrameSlot("blk", tv.ty, dropAct, true);
        ctx.emitLine(`${outerSlot.accessExpr} = ${owned};`);
        ctx.emitLine(`${outerSlot.aliveFlagExpr} = true;`);
        // D404 / FC-3：跨块托管到 depth-1 的含强 gc 临时槽须同步挂接复合根，防止内层块退栈后触发安全点丢根
        const outerCr = ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && typeMayContainStrongGc(ctx, tv.ty)
          ? emitGcCompRootLinkWithId(ctx, null, outerSlot.fieldName, `&(${outerSlot.accessExpr})`, tv.ty, "JN_GC_HOST_STACK_TEMP", ctx.siteLit(tv.ty.span))
          : null;
        if (outerCr !== null) {
          const fs = ctx.activeFn?.frameSlots.find((f) => f.fieldName === outerSlot.fieldName);
          if (fs !== undefined) {
            fs.gcCompRootAccessExpr = outerCr.accessExpr;
            fs.gcCompRootAliveFlagExpr = outerCr.aliveFlagExpr;
          }
        }
        ctx.activeFn!.scopeStack.push(curScope);
        res = {
          expr: outerSlot.accessExpr,
          ty: tv.ty,
          tempAliveFlag: outerSlot.aliveFlagExpr,
          addrExpr: `&(${outerSlot.accessExpr})`,
          sourceLocalAliveFlag: null,
          tempCompRootAliveFlag: outerCr?.aliveFlagExpr ?? null,
          tempCompRootAccessExpr: outerCr?.accessExpr ?? null,
        };
      } else {
        const d = ctx.lowerLayout(tv.ty);
        const tmp = ctx.nextTmp("__blk_");
        ctx.emitLine(`${d.cTypeName} ${tmp} = ${owned};`);
        res = { expr: tmp, ty: tv.ty, tempAliveFlag: null, addrExpr: `&${tmp}`, sourceLocalAliveFlag: null };
      }
      // 只清理尾表达式求值期间产生的旧临时槽，绝不碰 outerSlot，也不碰刚提升至外层深度（scopeDepth < depth）的逃逸视图守卫
      for (let i = beforeOuterIdx - 1; i >= tailMark; i -= 1) {
        const slot = ctx.activeFn!.frameSlots[i]!;
        if (!slot.isTemp || slot.scopeDepth < depth) continue;
        const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
        if (df !== null) {
          ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${df}(&__fr.${slot.fieldName}); }`);
        }
      }
    } else {
      emitTempDropsSince(ctx, tailMark);
    }
  }
  emitScopeExitDrops(ctx, depth);
  ctx.popScope();
  return res;
}

/** 发射单条语句（覆盖全部 17 类 Stmt；FC-1/FC-3/FC-11 失败关闭） */
export function emitStmt(ctx: C99CodegenCtx, s: Stmt): void {
  ctx.emitLineDirective(s.span);
  const stmtMark = ctx.activeFn!.frameSlots.length;

  switch (s.kind) {
    case "AnnotatedStmt":
      emitStmt(ctx, s.stmt);
      return;

    case "ValStmt":
      emitValStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "VarStmt":
      emitVarStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "AssignStmt":
      emitAssignStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "GuardStmt":
      emitGuardStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "WhileStmt":
      emitWhileStmt(ctx, s);
      return;

    case "ForStmt":
      emitForStmt(ctx, s);
      return;

    case "ReturnStmt":
      emitReturnStmt(ctx, s.value, s.span);
      return;

    case "RaiseStmt":
      emitRaiseStmt(ctx, s.value, s.span);
      return;

    case "BreakStmt":
      emitDivergeJump(ctx, "break", null, s.label, s.span);
      return;

    case "ContinueStmt":
      emitDivergeJump(ctx, "continue", null, s.label, s.span);
      return;

    case "DropStmt": {
      if (s.target.kind === "IdentExpr" || s.target.kind === "SelfExpr") {
        const name = s.target.kind === "SelfExpr" ? "self" : s.target.name;
        const site = ctx.siteLit(s.span);
        emitRcheckAssertUnborrowedIfRoot(ctx, name, s.span);
        // RT-Vol.4 §5：先 drop 再摘除（消费 FnShadowPlan.safepoints(user_drop_hook) 与 nullifyPoints(explicit_drop)）
        emitGcSafepointAuditForNode(ctx, s, "user_drop_hook", site);
        const loc = ctx.lookupLocal(name);
        if (loc !== null && loc.aliveFlagExpr !== null) {
          const dropFn = ensureDropFn(ctx, loc.ty);
          if (dropFn !== null) {
            ctx.emitLine(`if (${loc.aliveFlagExpr}) { ${loc.aliveFlagExpr} = false; ${dropFn}(&${loc.accessExpr}); }`);
          } else {
            ctx.emitLine(`${loc.aliveFlagExpr} = false;`);
          }
        }
        if (!emitGcNullifyPointsForNode(ctx, s, site, "explicit_drop")) {
          emitGcClearRootRef(ctx, loc?.gcRootRef, site);
        }
      }
      return;
    }

    case "UncheckStmt": {
      const added: string[] = [];
      for (const n of s.names) {
        if (!ctx.activeFn!.uncheckSeqs.has(n)) {
          ctx.activeFn!.uncheckSeqs.add(n);
          added.push(n);
        }
      }
      try {
        emitBlock(ctx, s.body, undefined, true);
      } finally {
        for (const n of added) ctx.activeFn!.uncheckSeqs.delete(n);
      }
      return;
    }

    case "MaskStmt":
      emitBlock(ctx, s.body, undefined, true);
      return;

    case "ExprStmt":
      emitExpr(ctx, s.expr, undefined, false, true);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "RcheckStmt":
      emitRcheckStmt(ctx, s);
      return;

    case "YieldStmt":
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", "yield", "v0.3", "生成器 yield 留待 v0.3 实现", s.span);
  }
}

/** 运行期借用围栏 `rcheck (a, b) { ... }`（FC-7：找不到根绑定立即失败关闭） */
function emitRcheckStmt(ctx: C99CodegenCtx, s: RcheckStmt): void {
  const fn = ctx.activeFn!;
  const saved = new Map<string, string | undefined>();
  for (const name of s.names) {
    const loc = ctx.lookupLocal(name);
    if (loc === null) {
      throw new C99CodegenError("RCHECK_UNKNOWN_ROOT", `rcheck 围栏找不到根绑定 \`${name}\``, s.span);
    }
    const addr = loc.passKind === "mut_ptr" || loc.passKind === "const_ptr"
      ? `(uintptr_t)(const void*)(${loc.accessExpr})`
      : `(uintptr_t)(const void*)&(${loc.accessExpr})`;
    saved.set(name, fn.rcheckRoots.get(name));
    fn.rcheckRoots.set(name, addr);
  }
  try {
    emitBlock(ctx, s.body, undefined, true);
  } finally {
    for (const [name, prev] of saved) {
      if (prev === undefined) fn.rcheckRoots.delete(name);
      else fn.rcheckRoots.set(name, prev);
    }
  }
}

/** 收集不可反驳模式中的所有绑定名（用于 val 解构登记影子槽与复合根） */
function collectPatternBindingNames(pat: import("../../core/ast.ts").Pattern, out: string[]): void {
  switch (pat.kind) {
    case "PatternBinding":
      out.push(pat.name);
      return;
    case "PatternTuple":
      for (const it of pat.items) collectPatternBindingNames(it, out);
      return;
    case "PatternVariant":
      if (pat.tuple !== null) for (const it of pat.tuple) collectPatternBindingNames(it, out);
      if (pat.record !== null) {
        for (const fp of pat.record) {
          if (fp.pattern !== null) collectPatternBindingNames(fp.pattern, out);
          else out.push(fp.name);
        }
      }
      return;
    default:
      return;
  }
}

/** 为刚绑定的局部绑定按 FnShadowPlan 登记 MODE == 3 影子帧槽或复合根（不重复登记已有 gcRootRef 的帧槽） */
function registerLocalGcRoots(ctx: C99CodegenCtx, name: string, span: SourceSpan, astNode?: object): void {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE !== 3) return;
  const loc = ctx.lookupLocal(name);
  if (loc === null || (loc.gcRootRef !== undefined && loc.gcRootRef !== null)) return;
  const site = ctx.siteLit(span);
  const valExpr = loc.passKind === "value" ? loc.accessExpr : `(*(${loc.accessExpr}))`;
  const addrExpr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
  const ref = bindLocalGcRoot(ctx, astNode ?? null, name, valExpr, addrExpr, loc.ty, loc.aliveFlagExpr !== null ? loc.cName : null, site);
  if (ref !== null) loc.gcRootRef = ref;
}

function emitValStmt(ctx: C99CodegenCtx, s: ValStmt): void {
  const initMark = ctx.activeFn!.frameSlots.length;
  const annTy = s.typeAnn !== null ? ctx.substType(s.typeAnn) : undefined;
  const res = emitExprWithArenaParent(ctx, s.value, { kind: "ValStmt", stmt: s }, annTy);
  const ty = annTy ?? res.val.ty;
  adoptViewBindingArenaGuards(ctx, initMark, ty);
  if (res.arenaInPlace && s.pattern.kind === "PatternBinding" && res.val.addrExpr !== null) {
    const isMut = res.arenaRole === "local_bind_mut";
    const desc = ctx.lowerLayout(ty);
    const ptrVar = ctx.nextTmp(`__ab_${sanitizeCIdent(s.pattern.name)}_`);
    ctx.emitLine(`${isMut ? "" : "const "}${desc.cTypeName}* ${ptrVar} = (${isMut ? "" : "const "}${desc.cTypeName}*)(${res.val.addrExpr});`);
    ctx.registerLocal({
      name: s.pattern.name,
      cName: ptrVar,
      accessExpr: ptrVar,
      aliveFlagExpr: null,
      ty,
      layout: desc,
      passKind: isMut ? "mut_ptr" : "const_ptr",
      dropAction: "none",
      isBorrowBinding: true,
      scopeDepth: ctx.currentScopeDepth(),
    });
    return;
  }
  const coercedVal = annTy !== undefined ? coerceValToExpected(ctx, res.val, annTy, s.span) : res.val;
  const owned = consumeValOwnership(ctx, coercedVal);
  emitIrrefutablePatternBind(ctx, s.pattern, owned, ty, true, s);
  if (patternContainsOwn(s.pattern) && s.value.kind !== "OwnExpr") {
    consumeMatchedScrutineeIfOwned(ctx, coercedVal, s.pattern, s, s.span);
  }
  const boundNames: string[] = [];
  collectPatternBindingNames(s.pattern, boundNames);
  for (const bn of boundNames) {
    registerLocalGcRoots(ctx, bn, s.span, s);
  }
}

function emitVarStmt(ctx: C99CodegenCtx, s: VarStmt): void {
  const initMark = ctx.activeFn!.frameSlots.length;
  const annTy = s.typeAnn !== null ? ctx.substType(s.typeAnn) : undefined;
  const res = emitExprWithArenaParent(ctx, s.value, { kind: "VarStmt", stmt: s }, annTy);
  const ty = annTy ?? res.val.ty;
  const declDepth = ctx.currentScopeDepth();
  if (res.arenaInPlace && res.arenaRole === "local_bind_mut" && res.val.addrExpr !== null) {
    adoptViewBindingArenaGuards(ctx, initMark, ty);
    const desc = ctx.lowerLayout(ty);
    const ptrVar = ctx.nextTmp(`__abm_${sanitizeCIdent(s.name)}_`);
    ctx.emitLine(`${desc.cTypeName}* ${ptrVar} = (${desc.cTypeName}*)(${res.val.addrExpr});`);
    ctx.registerLocal({
      name: s.name,
      cName: ptrVar,
      accessExpr: ptrVar,
      aliveFlagExpr: null,
      ty,
      layout: desc,
      passKind: "mut_ptr",
      dropAction: "none",
      isBorrowBinding: true,
      scopeDepth: declDepth,
    });
    return;
  }
  const coercedVal = annTy !== undefined ? coerceValToExpected(ctx, res.val, annTy, s.span) : res.val;
  // D411 / 设计卡 FC-1：为 var 视图绑定建立声明作用域深度专属守卫槽组，移交初值守卫并清原槽
  let viewGuardSlots: { readonly fieldName: string; readonly accessExpr: string; readonly aliveFlagExpr: string }[] | undefined;
  if (isViewType(ctx.predIndex, ctx.substType(ty)) !== "no") {
    const cands = collectViewArenaGuardCandidates(ctx, initMark, declDepth);
    viewGuardSlots = [];
    for (let i = 0; i < cands.length; i += 1) {
      const vg = ctx.allocCustomFrameSlot(`vguard_${s.name}`, "jn_arena_guard_t", "__jn_arena_guard_cleanup", false, declDepth);
      viewGuardSlots.push(vg);
      const c = cands[i]!;
      ctx.emitLine(`if (${c.aliveFlagExpr}) { ${vg.accessExpr} = ${c.accessExpr}; ${vg.aliveFlagExpr} = true; ${c.aliveFlagExpr} = false; }`);
      c.isTemp = true;
    }
  } else {
    adoptViewBindingArenaGuards(ctx, initMark, ty);
  }
  const owned = consumeValOwnership(ctx, coercedVal);
  bindPatternLocal(ctx, s.name, owned, ty, true, { matchVar: null, patNode: s, span: s.span });
  if (viewGuardSlots !== undefined) {
    const regLoc = ctx.lookupLocal(s.name);
    if (regLoc !== null) regLoc.arenaGuardSlots = viewGuardSlots;
  }
  registerLocalGcRoots(ctx, s.name, s.span, s);
}

/** 3 步覆盖赋值与复合赋值（支持 handle/arena PlaceCall .get_mut()?、GC KB 写检查点、rcheck 写前断言与 D405 用户 []= / op=） */
function emitAssignStmt(ctx: C99CodegenCtx, s: AssignStmt): void {
  const site = ctx.siteLit(s.span);
  // 1. rcheck 根写前断言
  emitRcheckAssertUnborrowedIfRoot(ctx, s.target.base, s.span);

  // 2. D405 / FC-10：若最末段为下标写入，先解析前缀路径以识别用户 `@operator("[]=")`（避免前缀 PlaceCall 二次求值）
  const lvGuardStart = ctx.activeFn!.frameSlots.length;
  const lastSeg = s.target.path.length > 0 ? s.target.path[s.target.path.length - 1] : undefined;
  let lv: ReturnType<typeof resolveLValue>;
  if (s.op === "=" && lastSeg !== undefined && lastSeg.kind === "index") {
    const prefixLv = resolveLValue(ctx, { ...s.target, path: s.target.path.slice(0, -1) }, s.span);
    if (s.inst?.opCall !== undefined || tryFindMonoOperator(ctx, prefixLv.ty, "[]=", 3) !== null) {
      const lvGuardEnd = ctx.activeFn!.frameSlots.length;
      if (prefixLv.lastGcObjPtr !== null) {
        emitGcWriteCheck(ctx, prefixLv.lastGcObjPtr, site);
      }
      const idxVal = emitExpr(ctx, lastSeg.index);
      const rhsVal = emitExpr(ctx, s.value);
      const recvVal: EmittedVal = {
        expr: `(*(${prefixLv.ptrExpr}))`,
        ty: prefixLv.ty,
        tempAliveFlag: null,
        addrExpr: prefixLv.ptrExpr,
        sourceLocalAliveFlag: null,
      };
      const voidTy: TypeName = { kind: "TypeName", path: ["void"], segArgs: [[]], span: s.span };
      emitUserOperatorCall(ctx, "[]=", recvVal, null, [idxVal, rhsVal], [lastSeg.index, s.value], voidTy, s.inst?.opCall, s.span, s);
      for (let i = lvGuardEnd - 1; i >= lvGuardStart; i -= 1) {
        const slot = ctx.activeFn!.frameSlots[i]!;
        if (!slot.isTemp) continue;
        const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
        if (df !== null) {
          ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${df}(&__fr.${slot.fieldName}); }`);
        }
      }
      return;
    }
    lv = resolveLValueFrom(ctx, prefixLv, [lastSeg], s.target.base, s.span);
  } else {
    lv = resolveLValue(ctx, s.target, s.span);
  }
  const lvGuardEnd = ctx.activeFn!.frameSlots.length;

  // 3. 若经强 gc 路径写入，触发 KB 写检查点（冲突立即报 RUNTIME_BORROW_VIOLATION）
  if (lv.lastGcObjPtr !== null) {
    emitGcWriteCheck(ctx, lv.lastGcObjPtr, site);
  }

  const releasePlaceCallGuards = (): void => {
    for (let i = lvGuardEnd - 1; i >= lvGuardStart; i -= 1) {
      const slot = ctx.activeFn!.frameSlots[i]!;
      if (!slot.isTemp) continue;
      const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
      if (df !== null) {
        ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${df}(&__fr.${slot.fieldName}); }`);
      }
    }
  };

  const emitOverwriteWith = (rhsVal: EmittedVal): void => {
    // 3 步覆盖：1. 消费右值所有权 2. 保存旧值并写入新值 3. 刷新影子槽 + 释放 PlaceCall guard + 析构旧值
    const emitOverwriteShadowRefresh = (): void => {
      const ptrVal = extractGcRawPtrExpr(ctx, `(*(${lv.ptrExpr}))`, lv.ty);
      if (!emitGcOverwriteRefreshForNode(ctx, s, ptrVal, site) && s.target.path.length === 0) {
        const rootLoc = ctx.lookupLocal(s.target.base);
        if (rootLoc?.gcRootRef?.kind === "direct") {
          emitGcShadowSetSlot(ctx, rootLoc.gcRootRef.slotIdx, ptrVal, site);
        }
      }
    };
    const ownedR = consumeValOwnership(ctx, rhsVal);
    const dropFn = ensureDropFn(ctx, lv.ty);
    if (dropFn !== null) {
      const desc = ctx.lowerLayout(lv.ty);
      const oldVar = ctx.nextTmp("__old_");
      if (lv.rootAliveFlag !== null && s.target.path.length === 0) {
        ctx.emitLine(`${desc.cTypeName} ${oldVar} = *(${lv.ptrExpr});`);
        ctx.emitLine(`bool __was_${oldVar} = ${lv.rootAliveFlag};`);
        ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
        ctx.emitLine(`${lv.rootAliveFlag} = true;`);
        emitOverwriteShadowRefresh();
        releasePlaceCallGuards();
        emitGcSafepointAuditForNode(ctx, s, "user_drop_hook", site);
        ctx.emitLine(`if (__was_${oldVar}) { ${dropFn}(&${oldVar}); }`);
      } else {
        ctx.emitLine(`${desc.cTypeName} ${oldVar} = *(${lv.ptrExpr});`);
        ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
        releasePlaceCallGuards();
        ctx.emitLine(`${dropFn}(&${oldVar});`);
      }
    } else {
      ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
      if (lv.rootAliveFlag !== null && s.target.path.length === 0) {
        ctx.emitLine(`${lv.rootAliveFlag} = true;`);
        emitOverwriteShadowRefresh();
      }
      releasePlaceCallGuards();
    }
  };

  if (s.op === "=") {
    const rhsMark = ctx.activeFn!.frameSlots.length;
    const rawRhs = emitExpr(ctx, s.value, lv.ty);
    const rhs = coerceValToExpected(ctx, rawRhs, lv.ty, s.span);
    // D411 / 设计卡 FC-1 & FC-2：视图赋值三步覆盖——先求值 rhs，再保存旧 vguard → 按目标声明深度移交新 aguard → 写新值 → 立即释放旧 vguard
    if (isViewType(ctx.predIndex, ctx.substType(lv.ty)) !== "no") {
      const curDepth = ctx.currentScopeDepth();
      const rootLoc = ctx.lookupLocal(s.target.base);
      const exclude = rootLoc?.arenaGuardSlots !== undefined
        ? new Set(rootLoc.arenaGuardSlots.map((g) => g.fieldName))
        : undefined;
      const cands = collectViewArenaGuardCandidates(ctx, rhsMark, curDepth, exclude);
      if (s.target.path.length === 0 && rootLoc !== null && rootLoc.arenaGuardSlots !== undefined) {
        const targetSlots = rootLoc.arenaGuardSlots;
        const savedOld: { readonly varName: string; readonly aliveVar: string }[] = [];
        for (const vg of targetSlots) {
          const ov = ctx.nextTmp("__old_vg_");
          const oa = ctx.nextTmp("__old_vga_");
          ctx.emitLine(`jn_arena_guard_t ${ov} = ${vg.accessExpr}; bool ${oa} = ${vg.aliveFlagExpr}; ${vg.aliveFlagExpr} = false;`);
          savedOld.push({ varName: ov, aliveVar: oa });
        }
        // 按本次赋值点静态候选数按需扩充 targetSlots（均挂于 rootLoc.scopeDepth，绝不丢弃真实守卫）
        while (targetSlots.length < cands.length) {
          targetSlots.push(
            ctx.allocCustomFrameSlot(`vguard_${rootLoc.name}`, "jn_arena_guard_t", "__jn_arena_guard_cleanup", false, rootLoc.scopeDepth),
          );
        }
        for (let i = 0; i < cands.length; i += 1) {
          const c = cands[i]!;
          const vg = targetSlots[i]!;
          ctx.emitLine(`if (${c.aliveFlagExpr}) { ${vg.accessExpr} = ${c.accessExpr}; ${vg.aliveFlagExpr} = true; ${c.aliveFlagExpr} = false; }`);
          c.isTemp = true;
        }
        emitOverwriteWith(rhs);
        for (const old of savedOld) {
          ctx.emitLine(`if (${old.aliveVar}) { __jn_arena_guard_cleanup(&${old.varName}); }`);
        }
        return;
      }
      if (cands.length > 0) {
        if (rootLoc !== null && rootLoc.scopeDepth < curDepth) {
          throw new C99CodegenError(
            "VIEW_REBIND_GUARD_UNTRACKED",
            `跨层视图重绑目标 \`${s.target.base}\`（depth=${rootLoc.scopeDepth} < ${curDepth}）缺少专属 arena 守卫槽，拒绝按内层深度接管`,
            s.span,
          );
        }
        adoptViewBindingArenaGuards(ctx, rhsMark, lv.ty);
      }
    } else {
      adoptViewBindingArenaGuards(ctx, rhsMark, lv.ty);
    }
    emitOverwriteWith(rhs);
    return;
  }

  // 复合赋值 += -= *= /= %= &= |= ^= <<= >>=
  const baseOp = s.op.slice(0, -1);
  // D405 / FC-10：只读 self 用户二元 @operator 复合赋值 `a op= b`（单次求值左值 + 调用 @operator(baseOp) + 3 步覆盖）
  if (s.inst?.opCall !== undefined || tryFindMonoOperator(ctx, lv.ty, baseOp, 2) !== null) {
    const rhs = emitExpr(ctx, s.value);
    const lhsVal: EmittedVal = {
      expr: `(*(${lv.ptrExpr}))`,
      ty: lv.ty,
      tempAliveFlag: null,
      addrExpr: lv.ptrExpr,
      sourceLocalAliveFlag: null,
    };
    const resVal = emitUserOperatorCall(ctx, baseOp, lhsVal, null, [rhs], [s.value], lv.ty, s.inst?.opCall, s.span, s);
    emitOverwriteWith(resVal);
    return;
  }
  const rhs = emitExpr(ctx, s.value, lv.ty);
  const lvName = lv.ty.kind === "TypeName" ? nomName(lv.ty) : "";
  if (baseOp === "+" && lvName === "String") {
    const oldS = ctx.nextTmp("__sc_old_");
    const newS = ctx.nextTmp("__sc_new_");
    ctx.emitLine(`jn_str_t ${oldS} = *(${lv.ptrExpr});`);
    ctx.emitLine(`jn_str_t ${newS} = __jn_str_concat(${oldS}, ${rhs.expr});`);
    ctx.emitLine(`*(${lv.ptrExpr}) = ${newS};`);
    releasePlaceCallGuards();
    ctx.emitLine(`__jn_str_release(${oldS});`);
    return;
  }
  const newVal = emitCheckedBinaryOp(ctx, baseOp, `(*(${lv.ptrExpr}))`, rhs.expr, lvName, site);
  ctx.emitLine(`*(${lv.ptrExpr}) = ${newVal};`);
  releasePlaceCallGuards();
}

function resolveLValue(ctx: C99CodegenCtx, lv: LValue, assignSpan: SourceSpan): {
  readonly ptrExpr: string;
  readonly ty: TypeExpr;
  readonly rootAliveFlag: string | null;
  readonly lastGcObjPtr: string | null;
} {
  const loc = ctx.lookupLocal(lv.base);
  if (loc === null) {
    throw new C99CodegenError("LVALUE_UNKNOWN_BASE", `未找到左值基础绑定 \`${lv.base}\``, lv.span);
  }
  const curPtr = loc.passKind === "mut_ptr" || loc.passKind === "const_ptr" ? loc.accessExpr : `&(${loc.accessExpr})`;
  const curTy = ctx.substType(loc.ty);
  return resolveLValueFrom(
    ctx,
    { ptrExpr: curPtr, ty: curTy, rootAliveFlag: loc.aliveFlagExpr, lastGcObjPtr: null },
    lv.path,
    lv.base,
    assignSpan,
  );
}

function resolveLValueFrom(
  ctx: C99CodegenCtx,
  start: {
    readonly ptrExpr: string;
    readonly ty: TypeExpr;
    readonly rootAliveFlag: string | null;
    readonly lastGcObjPtr: string | null;
  },
  path: LValue["path"],
  baseName: string,
  assignSpan: SourceSpan,
): {
  readonly ptrExpr: string;
  readonly ty: TypeExpr;
  readonly rootAliveFlag: string | null;
  readonly lastGcObjPtr: string | null;
} {
  let curPtr = start.ptrExpr;
  let curTy = start.ty;
  const rootAliveFlag = start.rootAliveFlag;
  let lastGcObjPtr: string | null = start.lastGcObjPtr;
  const fn = ctx.activeFn!;

  const emitPlaceCallEarlyErr = (errExpr: string, span: SourceSpan): void => {
    const ae = ctx.nextTmp("__pcerr_");
    ctx.emitLine(`jn_error_t ${ae} = ${errExpr};`);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    if (fn.isTestFn) {
      ctx.emitLine(`__jn_err_drop(${ae});`);
      ctx.emitLine(`if (out_fail != NULL) { *out_fail = "propagated PlaceCall error in test"; }`);
      ctx.emitLine(`return false;`);
    } else {
      ctx.emitLine(`return ${emitResultErrExpr(ae, fn.retAbi.layout!)};`);
    }
    void span;
  };

  const autoDerefIfRef = (span: SourceSpan): void => {
    if (curTy.kind === "TypeNullable") {
      const optDesc = ctx.lowerLayout(curTy);
      const innerTy = ctx.substType(curTy.inner);
      if (optDesc.kind === "nullable_tagged" && !optDesc.nullableInnerIsZst) {
        curPtr = `(&((${curPtr})->val))`;
      }
      curTy = innerTy;
    }
    if (curTy.kind !== "TypeRef") return;
    if (curTy.ctor === "heap") {
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvp_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)(*(${curPtr}));`);
      curPtr = p;
      return;
    }
    if (curTy.ctor === "gc" && !curTy.params.includes("weak")) {
      const gcRaw = ctx.nextTmp("__lvgc_");
      ctx.emitLine(`void* ${gcRaw} = (void*)(*(${curPtr}));`);
      lastGcObjPtr = gcRaw;
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvgp_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)${gcRaw};`);
      curPtr = p;
      return;
    }
    if (curTy.ctor === "borrow") {
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvbp_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)((${curPtr})->ptr);`);
      curPtr = p;
      return;
    }
    if (curTy.ctor === "arena") {
      const aTmp = ctx.nextTmp("__lvap_");
      const aDesc = ctx.lowerLayout(curTy);
      ctx.emitLine(`${aDesc.cTypeName} ${aTmp} = *(${curPtr});`);
      emitArenaSafeDirectCheck(ctx, aTmp, curTy as ArenaRefType, "write_single", span);
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvaop_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)(${aTmp}.obj);`);
      curPtr = p;
    }
  };

  for (const seg of path) {
    if (seg.kind === "PlaceCall") {
      const segSite = ctx.siteLit(seg.span);
      if (seg.name !== "get_mut") {
        throw new C99UnsupportedError("LVALUE_PLACE_CALL", `.${seg.name}()`, "v0.3", `左值 PlaceCall 仅支持 handle/arena 的 .get_mut()?`, seg.span);
      }
      if (curTy.kind === "TypeRef" && curTy.ctor === "handle") {
        const isWeak = !curTy.params.includes("own");
        const tid = Number(ctx.computeTypeId(curTy.inner) & 0xffffffffn);
        const borrowTy: TypeExpr = { kind: "TypeRef", ctor: "borrow", params: ["mut"], inner: curTy.inner, span: seg.span };
        const gSlot = ctx.allocFrameSlot("pchg", borrowTy, "runtime_release", true);
        const errVar = ctx.nextTmp("__pcherr_");
        ctx.emitLine(
          `jn_handle_err_t ${errVar} = __jn_handle_get_mut(${curPtr}, ${isWeak ? "true" : "false"}, (uint32_t)${tid}u, &(${gSlot.accessExpr}), ${segSite});`,
        );
        ctx.emitLine(`if (${errVar} != JN_HANDLE_OK) {`);
        ctx.activeFn!.indent += 1;
        emitPlaceCallEarlyErr(emitHandleErrToJnErrorExpr(ctx, errVar), seg.span);
        ctx.activeFn!.indent -= 1;
        ctx.emitLine(`}`);
        ctx.emitLine(`${gSlot.aliveFlagExpr} = true;`);
        curTy = borrowTy;
        curPtr = `&(${gSlot.accessExpr})`;
        continue;
      }
      if (curTy.kind === "TypeRef" && curTy.ctor === "arena") {
        const arenaTy = curTy as ArenaRefType;
        const aDesc = ctx.lowerLayout(arenaTy);
        const pVar = ctx.nextTmp("__pca_");
        ctx.emitLine(`${aDesc.cTypeName} ${pVar} = *(${curPtr});`);
        const range = emitArenaByteRangeExprs(ctx, pVar, arenaTy);
        const guardKind = range.isSlice ? "JN_ARENA_GUARD_SLICE_MUT" : "JN_ARENA_GUARD_OBJ_MUT";
        const gSlot = ctx.allocCustomFrameSlot("pcag", "jn_arena_guard_t", "__jn_arena_guard_cleanup", true);
        const errVar = ctx.nextTmp("__pcaerr_");
        ctx.emitLine(
          `jn_arena_err_t ${errVar} = __jn_arena_enter_borrow(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, ${guardKind}, JN_ARENA_TRACK_DEFAULT_ERR, ${segSite}, NULL, NULL, &(${gSlot.accessExpr}));`,
        );
        ctx.emitLine(`if (${errVar} != JN_ARENA_OK) {`);
        ctx.activeFn!.indent += 1;
        emitPlaceCallEarlyErr(emitArenaErrToJnErrorExpr(ctx, errVar), seg.span);
        ctx.activeFn!.indent -= 1;
        ctx.emitLine(`}`);
        ctx.emitLine(`${gSlot.aliveFlagExpr} = true;`);
        if (range.isSlice) {
          const slVar = ctx.nextTmp("__pcsl_");
          const elemDesc = ctx.lowerLayout(range.elemTy);
          const dataExpr = `${pVar}.len > 0u ? ${pVar}.ptr : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u`;
          ctx.emitLine(`jn_slice_t ${slVar} = { ${dataExpr}, (uintptr_t)${pVar}.len };`);
          curTy = ctx.substType(arenaTy.inner);
          curPtr = `&${slVar}`;
        } else {
          curTy = ctx.substType(arenaTy.inner);
          const id = ctx.lowerLayout(curTy);
          const p = ctx.nextTmp("__pcaop_");
          ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)(${pVar}.obj);`);
          curPtr = p;
        }
        continue;
      }
      throw new C99UnsupportedError("LVALUE_PLACE_CALL", `.${seg.name}()`, "v0.3", `不支持在该类型上使用左值 PlaceCall .${seg.name}()`, seg.span);
    }

    if (seg.kind === "deref") {
      if (
        curTy.kind !== "TypeRef" ||
        (curTy.ctor !== "heap" && curTy.ctor !== "borrow" && curTy.ctor !== "arena" && !(curTy.ctor === "gc" && !curTy.params.includes("weak")))
      ) {
        throw new C99UnsupportedError("LVALUE_DEREF_NON_HEAP", `*${baseName}`, "v0.3", `不支持对该引用类型执行左值解引用`, seg.span);
      }
      autoDerefIfRef(seg.span);
      continue;
    }

    // 字段访问前自动解引用 heap / gc / borrow / arena
    if (seg.kind === "field") {
      autoDerefIfRef(seg.span);
      const desc = ctx.lowerLayout(curTy);
      if (curTy.kind === "TypeTuple") {
        const idx = parseTupleFieldIndex(seg.name);
        if (idx === null) throw new C99CodegenError("LVALUE_BAD_TUPLE", `非法左值元组字段 .${seg.name}`, seg.span);
        const cf = desc.fields?.find((f) => f.declIndex === idx);
        curTy = ctx.substType(curTy.items[idx]!);
        if (cf !== undefined && !cf.omittedInC) curPtr = `(&((${curPtr})->${cf.cFieldName}))`;
      } else if (curTy.kind === "TypeName" && ctx.structs.has(nomName(curTy))) {
        const st = ctx.structs.get(nomName(curTy))!;
        const df = st.members.find((m) => m.kind === "FieldDecl" && m.name === seg.name);
        const cf = desc.fields?.find((f) => f.name === seg.name);
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(curTy);
        st.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });
        if (df !== undefined && df.kind === "FieldDecl") curTy = ctx.substType(df.type, env, null);
        if (cf !== undefined && !cf.omittedInC) curPtr = `(&((${curPtr})->${cf.cFieldName}))`;
      } else {
        throw new C99CodegenError("LVALUE_BAD_FIELD", `无法解析左值字段 .${seg.name}`, seg.span);
      }
      continue;
    }

    // seg.kind === "index"
    const idxVal = emitExpr(ctx, seg.index);
    const site = ctx.siteLit(seg.span);
    if (curTy.kind === "TypeRef" && curTy.ctor === "arena" && curTy.inner.kind === "TypeSlice") {
      const elemTy = ctx.substType(curTy.inner.elem);
      const ed = ctx.lowerLayout(elemTy);
      const stride = ed.isZst ? 1 : ed.cSize;
      const aVar = ctx.nextTmp("__lvais_");
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_arena_slice_ref_t ${aVar} = *(${curPtr});`);
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)${aVar}.len, ${site});`);
      const elemRef = ctx.nextTmp("__lvael_");
      ctx.emitLine(`jn_arena_ref_t ${elemRef} = { ${aVar}.idx, ${aVar}.gen, (void*)((uint8_t*)${aVar}.ptr + (size_t)${iVar} * (size_t)${stride}u) };`);
      emitArenaSafeDirectCheck(ctx, elemRef, { kind: "TypeRef", ctor: "arena", params: curTy.params, inner: elemTy, span: seg.span } as ArenaRefType, "write_single", seg.span);
      curTy = elemTy;
      curPtr = `((${ed.cTypeName}*)${elemRef}.obj)`;
      continue;
    }
    autoDerefIfRef(seg.span);
    if (curTy.kind === "TypeArray") {
      const ad = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)${ad.arrayLen ?? 0}, ${site});`);
      curTy = ctx.substType(curTy.elem);
      curPtr = `(&((${curPtr})->items[${iVar}]))`;
    } else if (curTy.kind === "TypeSlice") {
      curTy = ctx.substType(curTy.elem);
      const ed = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)((${curPtr})->meta), ${site});`);
      curPtr = `(&((${ed.cTypeName}*)((${curPtr})->data))[${iVar}])`;
    } else if (curTy.kind === "TypeName" && nomName(curTy) === "Vec") {
      curTy = ctx.substType(lastTypeArgs(curTy)[0]!);
      const ed = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)((${curPtr})->len), ${site});`);
      curPtr = `(&((${ed.cTypeName}*)((${curPtr})->data))[${iVar}])`;
    } else if (curTy.kind === "TypeName" && nomName(curTy) === "SlotBuf") {
      curTy = ctx.substType(lastTypeArgs(curTy)[0]!);
      const ed = ctx.lowerLayout(curTy);
      const prefix = ensureSlotBufHelperPrefix(ctx, curTy);
      const p = ctx.nextTmp("__lvsbp_");
      ctx.emitLine(`${ed.cTypeName}* ${p} = ${prefix}_index_ptr((${curPtr}), (int64_t)(${idxVal.expr}), ${site});`);
      curPtr = p;
    } else {
      throw new C99CodegenError("LVALUE_BAD_INDEX", `不支持的左值索引类型`, seg.span);
    }
  }
  void assignSpan;
  return { ptrExpr: curPtr, ty: curTy, rootAliveFlag, lastGcObjPtr };
}

/** `guard cond else { ... }`（支持顶层 `guard x is P` 与 `&&` 链窄化及延迟 own 宿主消费，绑定留在当前作用域，FC-17） */
function emitGuardStmt(ctx: C99CodegenCtx, s: GuardStmt): void {
  if (condContainsIsTest(s.cond)) {
    // 设计卡 FC-9（E0211-P12）：经单一 __grd_else 标签只发射 1 次 s.elseBlock，杜绝 GC_EXPR_DUPLICATE_EMIT
    const parts = flattenAndConjuncts(s.cond);
    const elseLbl = ctx.nextLabel("__grd_else");
    const okLbl = ctx.nextLabel("__grd_ok");
    const deferredOwnBinds: DeferredOwnBind[] = [];
    const pendingConsumes: { readonly scrut: EmittedVal; readonly pat: Pattern; readonly astNode: object; readonly span: SourceSpan }[] = [];

    for (let i = 0; i < parts.length; i += 1) {
      const q = parts[i]!;
      const isLast = i === parts.length - 1;
      if (q.kind === "IsTestExpr") {
        const scrut = emitExpr(ctx, q.target);
        const mVar = ctx.nextTmp("__grd_");
        ctx.emitLine(`bool ${mVar} = true;`);
        const hasOwn = patternContainsOwn(q.pattern);
        const deferOwn = hasOwn && !isLast;
        // 在当前作用域注册模式绑定（供后续合取项与 guard 延续语句使用；FC-16 保证 !mVar 时拥有槽不置 alive）
        emitPatternTestAndBind(ctx, q.pattern, scrut.expr, scrut.ty, mVar, {
          owning: false,
          deferOwn,
          deferredOwnBinds,
        });
        if (hasOwn) {
          pendingConsumes.push({ scrut, pat: q.pattern, astNode: q, span: q.span });
        }
        ctx.emitLine(`if (!${mVar}) goto ${elseLbl};`);
      } else {
        const qMark = ctx.activeFn!.frameSlots.length;
        const cv = emitExpr(ctx, q);
        const cVar = ctx.nextTmp("__grdc_");
        ctx.emitLine(`bool ${cVar} = (${stripOuterParen(cv.expr)});`);
        emitTempDropsSince(ctx, qMark);
        ctx.emitLine(`if (!${cVar}) goto ${elseLbl};`);
      }
    }
    promoteDeferredOwnBinds(ctx, deferredOwnBinds);
    for (const pc of pendingConsumes) {
      consumeMatchedScrutineeIfOwned(ctx, pc.scrut, pc.pat, pc.astNode, pc.span);
    }
    ctx.emitLine(`goto ${okLbl};`);
    ctx.emitLine(`${elseLbl}: ;`);
    emitBlock(ctx, s.elseBlock, undefined, true);
    ctx.emitLine(`${okLbl}: ;`);
    return;
  }
  const cond = emitExpr(ctx, s.cond);
  ctx.emitLine(`if (!(${cond.expr})) {`);
  ctx.activeFn!.indent += 1;
  emitBlock(ctx, s.elseBlock, undefined, true);
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);
}

function emitWhileStmt(ctx: C99CodegenCtx, s: WhileStmt): void {
  const contLbl = ctx.nextLabel("__wcont");
  const brkLbl = ctx.nextLabel("__wbrk");
  const baseDepth = ctx.currentScopeDepth();
  const hasLoopStack = subtreeContainsNewStack(s.body);
  ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

  ctx.emitLine(`${contLbl}: ;`);
  if (condContainsIsTest(s.cond)) {
    const parts = flattenAndConjuncts(s.cond);
    const iterOkVar = ctx.nextTmp("__wok_");
    ctx.emitLine(`bool ${iterOkVar} = false;`);
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    if (hasLoopStack) {
      const lsmSlot = ctx.allocCustomFrameSlot("lsm", "uintptr_t", "__jn_stack_mark_drop", false);
      ctx.emitLine(`${lsmSlot.accessExpr} = __jn_stack_save(); ${lsmSlot.aliveFlagExpr} = true;`);
    }
    const deferredOwnBinds: DeferredOwnBind[] = [];
    const pendingConsumes: { readonly scrut: EmittedVal; readonly pat: Pattern; readonly astNode: object; readonly span: SourceSpan }[] = [];

    for (let i = 0; i < parts.length; i += 1) {
      const q = parts[i]!;
      const isLast = i === parts.length - 1;
      if (q.kind === "IsTestExpr") {
        const scrut = emitExpr(ctx, q.target);
        const mVar = ctx.nextTmp("__wis_");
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
        const cVar = ctx.nextTmp("__wc_");
        ctx.emitLine(`bool ${cVar} = (${stripOuterParen(cv.expr)});`);
        emitTempDropsSince(ctx, qMark);
        ctx.emitLine(`if (${cVar}) {`);
        ctx.activeFn!.indent += 1;
      }
    }

    ctx.emitLine(`${iterOkVar} = true;`);
    promoteDeferredOwnBinds(ctx, deferredOwnBinds);
    for (const pc of pendingConsumes) {
      consumeMatchedScrutineeIfOwned(ctx, pc.scrut, pc.pat, pc.astNode, pc.span);
    }
    emitBlock(ctx, s.body, undefined, true);

    for (let i = 0; i < parts.length; i += 1) {
      ctx.activeFn!.indent -= 1;
      ctx.emitLine(`}`);
    }
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();
    ctx.emitLine(`if (!${iterOkVar}) goto ${brkLbl};`);
    ctx.emitLine(`goto ${contLbl};`);
    ctx.emitLine(`${brkLbl}: ;`);
    ctx.activeFn!.loopStack.pop();
    return;
  }

  const condMark = ctx.activeFn!.frameSlots.length;
  const cond = emitExpr(ctx, s.cond);
  const condVar = ctx.nextTmp("__wc_");
  ctx.emitLine(`bool ${condVar} = (${stripOuterParen(cond.expr)});`);
  emitTempDropsSince(ctx, condMark);
  ctx.emitLine(`if (!${condVar}) goto ${brkLbl};`);
  if (hasLoopStack) {
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    const lsmSlot = ctx.allocCustomFrameSlot("lsm", "uintptr_t", "__jn_stack_mark_drop", false);
    ctx.emitLine(`${lsmSlot.accessExpr} = __jn_stack_save(); ${lsmSlot.aliveFlagExpr} = true;`);
    emitBlock(ctx, s.body, undefined, true);
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();
  } else {
    emitBlock(ctx, s.body, undefined, true);
  }
  ctx.emitLine(`goto ${contLbl};`);
  ctx.emitLine(`${brkLbl}: ;`);

  ctx.activeFn!.loopStack.pop();
}

/** 依据 ForStmt.iterFn 唯一真值与 sema/builtins.gen.ts#BUILTIN_METHODS 判定内建 .iterate()/.enumerate()（R01 §6.2 / R17 §4 MVP，设计卡 FC-11） */
function classifyBuiltinForIter(
  ctx: C99CodegenCtx,
  s: ForStmt,
): { readonly kind: "builtin"; readonly underlyingExpr: Expr; readonly isEnumerate: boolean } | { readonly kind: "user_iter_fn" } | null {
  if (s.iterFn === undefined) return null;
  if (s.iter.kind === "CallExpr" && s.iter.callee.kind === "FieldExpr" && s.iter.args.length === 0) {
    const recvExpr = s.iter.callee.target;
    const rawTargetTy = recvExpr.ty !== undefined ? ctx.substType(recvExpr.ty) : null;
    const peeled = rawTargetTy !== null && rawTargetTy.kind === "TypeRef"
      ? ctx.substType(rawTargetTy.inner)
      : rawTargetTy;
    let hostKey: string | null = null;
    if (peeled !== null) {
      if (peeled.kind === "TypeName") hostKey = nomName(peeled);
      else if (peeled.kind === "TypeSlice") hostKey = peeled.mutable ? "mut []T" : "[]T";
      else if (peeled.kind === "TypeArray") hostKey = "[N]T";
    }
    if (hostKey !== null && BUILTIN_METHODS.get(`${hostKey}.${s.iter.callee.name}`)?.isIter === true) {
      return { kind: "builtin", underlyingExpr: recvExpr, isEnumerate: s.iter.callee.name === "enumerate" };
    }
  }
  return { kind: "user_iter_fn" };
}

/** 同步 `for` 循环（Range / RangeInclusive / []T / [N]T / Vec<T> / String / str / literal / arena []T / arena str 及 heap/gc/borrow 自动解引用，含内建 .iterate()/.enumerate()） */
function emitForStmt(ctx: C99CodegenCtx, s: ForStmt): void {
  const iterClass = classifyBuiltinForIter(ctx, s);
  if (iterClass !== null && iterClass.kind === "user_iter_fn") {
    throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", "iter fn", "v0.3", "用户 iter fn 迭代源留待 v0.3 实现", s.span);
  }
  const iterMark = ctx.activeFn!.frameSlots.length;
  const hasLoopStack = subtreeContainsNewStack(s.body);
  const site = ctx.siteLit(s.span);

  // 严守设计卡 FC-11：仅对经前端 s.iterFn 标定的内建 .iterate()/.enumerate() 剥离外层调用，绝不按方法名启发式剥离用户同名方法（E0349-P3）
  const actualIterExpr: Expr = iterClass !== null ? iterClass.underlyingExpr : s.iter;
  let expectedIterTy: TypeExpr | undefined;
  if (actualIterExpr.kind === "BinaryExpr" && (actualIterExpr.op === ".." || actualIterExpr.op === "..=")) {
    const elemAnn = s.second !== null ? s.secondTy : s.itemTy;
    if (elemAnn !== undefined) {
      expectedIterTy = {
        kind: "TypeName",
        path: [actualIterExpr.op === "..=" ? "RangeInclusive" : "Range"],
        segArgs: [[ctx.substType(elemAnn)]],
        span: actualIterExpr.span,
      };
    }
  }
  let iterVal = emitExpr(ctx, actualIterExpr, expectedIterTy);

  // 若 lowerModuleGc 标记了本 for 语句的 GC 唯一移出/读借用守卫（for_unique_iter），复用已求值的基址挂入临时守卫帧槽
  const forGcPlans = ctx.loweredGc?.guardSites.forGcIterByStmt?.get(s);
  for (const forGcPlan of forGcPlans ?? []) {
    if (!forGcPlan.needsGuard) continue;
    let gVal: EmittedVal;
    if (forGcPlan.peeled.gcExpr === actualIterExpr) {
      const cached = ctx.activeFn?.emittedExprVals.get(actualIterExpr);
      gVal = isStrongGcType(ctx, iterVal.ty) ? iterVal : (cached?.rawVal ?? iterVal);
    } else {
      const cached = ctx.activeFn?.emittedExprVals.get(forGcPlan.peeled.gcExpr);
      if (cached === undefined) {
        throw new C99CodegenError(
          "GC_GUARD_BASE_NOT_EMITTED",
          `for_iter 守卫基址表达式（${forGcPlan.peeled.gcExpr.kind}）尚未求值，拒绝重复 emitExpr`,
          s.span,
        );
      }
      gVal = isStrongGcType(ctx, cached.val.ty) ? cached.val : cached.rawVal;
    }
    const rp = extractGcRawPtrExpr(ctx, gVal.expr, gVal.ty);
    // 设计卡 R3：由中立层 capabilities 推导守卫模式（for_unique_iter 恒为 ["KA","KB_Read"] -> JN_GC_GUARD_READ，绝不进入 Reserve 或升级）
    const forSite = (ctx.activeFn?.activeGcGuardSites.get(s) ?? []).find(
      (gs) => gs.kind === "for_unique_iter" && !gs.entry.elided,
    );
    const gMode =
      forSite !== undefined && (forSite.capabilities.includes("KB_Write") || forSite.capabilities.includes("KB_Reserve"))
        ? "JN_GC_GUARD_RESERVE"
        : "JN_GC_GUARD_READ";
    emitGcGuardEnterSlot(ctx, rp, gMode, site, true, s);
  }

  // 设计卡 FC-11（E0211-P7 / E0345-P13）：对 heap / 强 gc / borrow 包裹的可迭代容器执行自动解引用
  const isOwnIter = s.iterMode === "own" || s.itemMode === "own";
  let iterTy = ctx.substType(iterVal.ty);
  let ownHeapShellCleanup: { readonly ptrVar: string; readonly size: number; readonly align: number } | null = null;
  if (
    iterTy.kind === "TypeRef" &&
    (iterTy.ctor === "heap" || iterTy.ctor === "borrow" || (iterTy.ctor === "gc" && !iterTy.params.includes("weak")))
  ) {
    const innerTy = ctx.substType(iterTy.inner);
    const innerDesc = ctx.lowerLayout(innerTy);
    if (iterTy.ctor === "heap" && isOwnIter) {
      const ownedHeapPtr = consumeValOwnership(ctx, iterVal);
      emitGcNullifyPointsForNode(ctx, s, site, "own_move");
      const hpVar = ctx.nextTmp("__fhp_");
      ctx.emitLine(`void* ${hpVar} = ${ownedHeapPtr};`);
      ownHeapShellCleanup = { ptrVar: hpVar, size: innerDesc.cSize, align: Math.max(innerDesc.align, 1) };
      const pVar = ctx.nextTmp("__fhi_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${pVar} = (${innerDesc.cTypeName}*)${hpVar};`);
      iterVal = { expr: `(*${pVar})`, ty: innerTy, tempAliveFlag: null, addrExpr: pVar, sourceLocalAliveFlag: null };
      iterTy = innerTy;
    } else if (iterTy.ctor === "borrow") {
      const pVar = ctx.nextTmp("__fbi_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${pVar} = (${innerDesc.cTypeName}*)((${iterVal.expr}).ptr);`);
      iterVal = { expr: `(*${pVar})`, ty: innerTy, tempAliveFlag: null, addrExpr: pVar, sourceLocalAliveFlag: null };
      iterTy = innerTy;
    } else {
      const pVar = ctx.nextTmp("__fri_");
      ctx.emitLine(`${innerDesc.cTypeName}* ${pVar} = (${innerDesc.cTypeName}*)(${iterVal.expr});`);
      iterVal = { expr: `(*${pVar})`, ty: innerTy, tempAliveFlag: null, addrExpr: pVar, sourceLocalAliveFlag: null };
      iterTy = innerTy;
    }
  }
  const contLbl = ctx.nextLabel("__fcont");
  const brkLbl = ctx.nextLabel("__fbrk");
  const baseDepth = ctx.currentScopeDepth();

  const emitLoopIterStackSave = (): void => {
    if (!hasLoopStack) return;
    const lsmSlot = ctx.allocCustomFrameSlot("lsm", "uintptr_t", "__jn_stack_mark_drop", false);
    ctx.emitLine(`${lsmSlot.accessExpr} = __jn_stack_save(); ${lsmSlot.aliveFlagExpr} = true;`);
  };

  const bindLoopVars = (idxExpr: string | null, itemExpr: string, itemTy: TypeExpr, owningItem: boolean): void => {
    const idxTy: TypeName = { kind: "TypeName", path: ["isize"], segArgs: [[]], span: s.span };
    if (s.itemPattern !== null) {
      emitIrrefutablePatternBind(ctx, s.itemPattern, itemExpr, itemTy, owningItem, null);
      const boundNames: string[] = [];
      collectPatternBindingNames(s.itemPattern, boundNames);
      for (const bn of boundNames) registerLocalGcRoots(ctx, bn, s.span, s);
    } else if (s.second !== null) {
      if (s.item !== null && idxExpr !== null) bindPatternLocal(ctx, s.item, idxExpr, s.itemTy ?? idxTy, false, { matchVar: null, patNode: s, span: s.span });
      bindPatternLocal(ctx, s.second, itemExpr, s.secondTy ?? itemTy, owningItem, { matchVar: null, patNode: s, span: s.span });
      if (s.second !== null) registerLocalGcRoots(ctx, s.second, s.span, s);
    } else if (s.item !== null) {
      bindPatternLocal(ctx, s.item, itemExpr, s.itemTy ?? itemTy, owningItem, { matchVar: null, patNode: s, span: s.span });
      registerLocalGcRoots(ctx, s.item, s.span, s);
    }
  };

  // 1. Range / RangeInclusive
  if (iterTy.kind === "TypeName" && (nomName(iterTy) === "Range" || nomName(iterTy) === "RangeInclusive")) {
    const isInc = nomName(iterTy) === "RangeInclusive";
    const elemTy = lastTypeArgs(iterTy)[0] ?? s.itemTy ?? { kind: "TypeName", path: ["isize"], segArgs: [[]], span: s.span };
    const eDesc = ctx.lowerLayout(elemTy);
    const rDesc = ctx.lowerLayout(iterTy);
    const rVar = ctx.nextTmp("__frng_");
    const curVar = ctx.nextTmp("__fcur_");
    const stepIdx = ctx.nextTmp("__fidx_");
    const doneFlag = ctx.nextTmp("__fdone_");
    ctx.emitLine(`${rDesc.cTypeName} ${rVar} = ${iterVal.expr};`);
    ctx.emitLine(`${eDesc.cTypeName} ${curVar} = ${rVar}.start;`);
    ctx.emitLine(`jn_isize_t ${stepIdx} = 0;`);
    ctx.emitLine(`bool ${doneFlag} = (${isInc ? `${rVar}.start > ${rVar}.end` : `${rVar}.start >= ${rVar}.end`});`);
    ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

    const loopHead = ctx.nextLabel("__fh");
    ctx.emitLine(`${loopHead}: ;`);
    emitGcSafepointAuditForNode(ctx, s, "for_iter", site);
    ctx.emitLine(`if (${doneFlag}) goto ${brkLbl};`);
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    emitLoopIterStackSave();
    bindLoopVars(stepIdx, curVar, elemTy, false);
    emitBlock(ctx, s.body, undefined, true);
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();

    ctx.emitLine(`${contLbl}: ;`);
    if (isInc) {
      ctx.emitLine(`if (${curVar} == ${rVar}.end) { ${doneFlag} = true; } else { ${curVar} += 1; ${stepIdx} += 1; }`);
    } else {
      ctx.emitLine(`${curVar} += 1; ${stepIdx} += 1; if (${curVar} >= ${rVar}.end) ${doneFlag} = true;`);
    }
    ctx.emitLine(`goto ${loopHead};`);
    ctx.emitLine(`${brkLbl}: ;`);
    ctx.activeFn!.loopStack.pop();
    emitTempDropsSince(ctx, iterMark);
    return;
  }

  // 2. String / str / literal / arena str（按 UTF-8 码点 char 迭代）
  const isArenaStr =
    iterTy.kind === "TypeRef" &&
    iterTy.ctor === "arena" &&
    isArenaStrType(iterTy as ArenaRefType, (x) => (x !== null ? ctx.resolveType(x) : null));
  if (
    isArenaStr ||
    (iterTy.kind === "TypeName" && (nomName(iterTy) === "String" || nomName(iterTy) === "str" || nomName(iterTy) === "literal"))
  ) {
    const sVar = ctx.nextTmp("__fstr_");
    const posVar = ctx.nextTmp("__fpos_");
    const lenVar = ctx.nextTmp("__flen_");
    const idxVar = ctx.nextTmp("__fci_");
    const chVar = ctx.nextTmp("__fch_");
    const charTy: TypeName = { kind: "TypeName", path: ["char"], segArgs: [[]], span: s.span };
    if (isArenaStr) {
      const aVar = ctx.nextTmp("__fas_");
      ctx.emitLine(`jn_arena_slice_ref_t ${aVar} = ${iterVal.expr};`);
      const range = emitArenaByteRangeExprs(ctx, aVar, iterTy as ArenaRefType);
      const gSlot = ctx.allocCustomFrameSlot("fagrd", "jn_arena_guard_t", "__jn_arena_guard_cleanup", true);
      ctx.emitLine(
        `(void)__jn_arena_enter_borrow(${aVar}.idx, ${aVar}.gen, ${range.loExpr}, ${range.hiExpr}, JN_ARENA_GUARD_SLICE_READ, JN_ARENA_TRACK_SAFE_DIRECT, ${site}, NULL, NULL, &(${gSlot.accessExpr}));`,
      );
      ctx.emitLine(`${gSlot.aliveFlagExpr} = true;`);
      ctx.emitLine(`jn_str_t ${sVar} = { ${aVar}.len > 0u ? (const uint8_t*)${aVar}.ptr : __jn_str_empty().ptr, (uintptr_t)${aVar}.len };`);
    } else {
      ctx.emitLine(`jn_str_t ${sVar} = ${iterVal.expr};`);
    }
    ctx.emitLine(`size_t ${posVar} = 0u, ${lenVar} = jn_str_len(${sVar}); jn_isize_t ${idxVar} = 0;`);
    ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

    const loopHead = ctx.nextLabel("__fsh");
    ctx.emitLine(`${loopHead}: ;`);
    emitGcSafepointAuditForNode(ctx, s, "for_iter", site);
    ctx.emitLine(`if (${posVar} >= ${lenVar}) goto ${brkLbl};`);
    ctx.emitLine(`uint32_t ${chVar} = __jn_utf8_next_char(${sVar}.ptr, ${lenVar}, &${posVar});`);
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    emitLoopIterStackSave();
    bindLoopVars(idxVar, chVar, charTy, false);
    emitBlock(ctx, s.body, undefined, true);
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();

    ctx.emitLine(`${contLbl}: ;`);
    ctx.emitLine(`${idxVar} += 1; goto ${loopHead};`);
    ctx.emitLine(`${brkLbl}: ;`);
    ctx.activeFn!.loopStack.pop();
    emitTempDropsSince(ctx, iterMark);
    return;
  }

  // 3. 切片 []T / 数组 [N]T / Vec<T> / arena []T / arena(mut) []T
  let elemTy: TypeExpr;
  let dataPtrExpr = "";
  let lenExpr = "";
  let ownVecCleanup: { vecVar: string; elemDesc: ReturnType<C99CodegenCtx["lowerLayout"]>; elemDrop: string | null } | null = null;
  let ownArrayCleanup: { dataPtrExpr: string; elemDesc: ReturnType<C99CodegenCtx["lowerLayout"]>; elemDrop: string | null } | null = null;

  if (iterTy.kind === "TypeRef" && iterTy.ctor === "arena" && iterTy.inner.kind === "TypeSlice") {
    elemTy = ctx.substType(iterTy.inner.elem);
    const aVar = ctx.nextTmp("__fasl_");
    ctx.emitLine(`jn_arena_slice_ref_t ${aVar} = ${iterVal.expr};`);
    const range = emitArenaByteRangeExprs(ctx, aVar, iterTy as ArenaRefType);
    const gSlot = ctx.allocCustomFrameSlot("fagrd", "jn_arena_guard_t", "__jn_arena_guard_cleanup", true);
    ctx.emitLine(
      `(void)__jn_arena_enter_borrow(${aVar}.idx, ${aVar}.gen, ${range.loExpr}, ${range.hiExpr}, JN_ARENA_GUARD_SLICE_READ, JN_ARENA_TRACK_SAFE_DIRECT, ${site}, NULL, NULL, &(${gSlot.accessExpr}));`,
    );
    ctx.emitLine(`${gSlot.aliveFlagExpr} = true;`);
    dataPtrExpr = `${aVar}.ptr`;
    lenExpr = `(intptr_t)${aVar}.len`;
  } else if (iterTy.kind === "TypeSlice") {
    elemTy = ctx.substType(iterTy.elem);
    const slVar = ctx.nextTmp("__fsl_");
    ctx.emitLine(`jn_slice_t ${slVar} = ${iterVal.expr};`);
    dataPtrExpr = `${slVar}.data`;
    lenExpr = `(intptr_t)${slVar}.meta`;
  } else if (iterTy.kind === "TypeArray") {
    elemTy = ctx.substType(iterTy.elem);
    const ad = ctx.lowerLayout(iterTy);
    if (isOwnIter) {
      let arrPtrExpr: string;
      if (ownHeapShellCleanup !== null && iterVal.addrExpr !== null) {
        arrPtrExpr = iterVal.addrExpr;
      } else {
        const ownedArr = consumeValOwnership(ctx, iterVal);
        emitGcNullifyPointsForNode(ctx, s, site, "own_move");
        const arrVar = ctx.nextTmp("__farr_");
        ctx.emitLine(`${ad.cTypeName} ${arrVar} = ${ownedArr};`);
        arrPtrExpr = `&${arrVar}`;
      }
      dataPtrExpr = ad.isZst || (ad.arrayLen ?? 0) === 0 ? "NULL" : `(void*)((${arrPtrExpr})->items)`;
      lenExpr = `(intptr_t)${ad.arrayLen ?? 0}`;
      ownArrayCleanup = { dataPtrExpr, elemDesc: ctx.lowerLayout(elemTy), elemDrop: ensureDropFn(ctx, elemTy) };
    } else {
      const ptr = materializePtr(ctx, iterVal, false);
      dataPtrExpr = ad.isZst || (ad.arrayLen ?? 0) === 0 ? "NULL" : `(void*)((${ptr})->items)`;
      lenExpr = `(intptr_t)${ad.arrayLen ?? 0}`;
    }
  } else if (iterTy.kind === "TypeName" && nomName(iterTy) === "Vec") {
    elemTy = ctx.substType(lastTypeArgs(iterTy)[0]!);
    const vVar = ctx.nextTmp("__fvc_");
    if (isOwnIter) {
      const ownedV = ownHeapShellCleanup !== null ? iterVal.expr : consumeValOwnership(ctx, iterVal);
      if (ownHeapShellCleanup === null) {
        emitGcNullifyPointsForNode(ctx, s, site, "own_move");
      }
      ctx.emitLine(`jn_vec_t ${vVar} = ${ownedV};`);
      ownVecCleanup = { vecVar: vVar, elemDesc: ctx.lowerLayout(elemTy), elemDrop: ensureDropFn(ctx, elemTy) };
    } else {
      ctx.emitLine(`jn_vec_t ${vVar} = ${iterVal.expr};`);
    }
    dataPtrExpr = `${vVar}.data`;
    lenExpr = `${vVar}.len`;
  } else {
    throw new C99UnsupportedError("FOR_ITER_UNSUPPORTED", `for in ${ctx.serializeTypeKey(iterTy)}`, "C99-2b", "不支持的 for 迭代源类型", s.span);
  }

  const eDesc = ctx.lowerLayout(elemTy);
  const idxVar = ctx.nextTmp("__fi_");
  const lenVar = ctx.nextTmp("__fl_");
  ctx.emitLine(`intptr_t ${idxVar} = 0, ${lenVar} = ${lenExpr};`);
  ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

  const loopHead = ctx.nextLabel("__flh");
  ctx.emitLine(`${loopHead}: ;`);
  emitGcSafepointAuditForNode(ctx, s, "for_iter", site);
  ctx.emitLine(`if (${idxVar} >= ${lenVar}) goto ${brkLbl};`);
  ctx.pushScope();
  const iterDepth = ctx.currentScopeDepth();
  emitLoopIterStackSave();
  const itemExpr = eDesc.isZst ? `((${eDesc.cTypeName}){ 0u })` : `((${cConstPtr(eDesc.cTypeName)})${dataPtrExpr})[${idxVar}]`;
  bindLoopVars(`((jn_isize_t)${idxVar})`, itemExpr, elemTy, ownVecCleanup !== null || ownArrayCleanup !== null);
  emitBlock(ctx, s.body, undefined, true);
  emitScopeExitDrops(ctx, iterDepth);
  ctx.popScope();

  ctx.emitLine(`${contLbl}: ;`);
  ctx.emitLine(`${idxVar} += 1; goto ${loopHead};`);
  ctx.emitLine(`${brkLbl}: ;`);
  ctx.activeFn!.loopStack.pop();

  if (ownVecCleanup !== null) {
    // 若循环提前 break，清理剩余未消费元素并释放 Vec 缓冲区
    const { vecVar, elemDesc, elemDrop } = ownVecCleanup;
    if (elemDrop !== null && !elemDesc.isZst) {
      ctx.emitLine(`for (intptr_t __rem = ${lenVar} - 1; __rem > ${idxVar}; __rem--) { ${elemDrop}(&((${elemDesc.cTypeName}*)${vecVar}.data)[__rem]); }`);
    }
    const stride = elemDesc.isZst ? 0 : elemDesc.cSize;
    if (stride > 0) {
      ctx.emitLine(`if (${vecVar}.data != NULL && ${vecVar}.cap > 0) __jn_free(${vecVar}.data, (size_t)${vecVar}.cap * (size_t)${stride}u, (size_t)${Math.max(elemDesc.align, 1)}u);`);
    }
  }
  if (ownArrayCleanup !== null) {
    // 消费式 for own x in own [N]T / heap [N]T：提前 break 时清理剩余未消费元素
    const { dataPtrExpr: aPtr, elemDesc, elemDrop } = ownArrayCleanup;
    if (elemDrop !== null && !elemDesc.isZst) {
      ctx.emitLine(`for (intptr_t __rem = ${lenVar} - 1; __rem > ${idxVar}; __rem--) { ${elemDrop}(&((${elemDesc.cTypeName}*)${aPtr})[__rem]); }`);
    }
  }
  if (ownHeapShellCleanup !== null) {
    ctx.emitLine(`if (${ownHeapShellCleanup.ptrVar} != NULL) __jn_free(${ownHeapShellCleanup.ptrVar}, (size_t)${ownHeapShellCleanup.size}u, (size_t)${ownHeapShellCleanup.align}u);`);
  }
  emitTempDropsSince(ctx, iterMark);
}

/** 发射 return 语句（含 ensures 契约检查、MODE == 3 __ret_slot 返回中转根、清理帧卸载与 LIFO 清理） */
function emitReturnStmt(ctx: C99CodegenCtx, value: Expr | null, span: SourceSpan): void {
  const fn = ctx.activeFn!;
  const retAbi = fn.retAbi;
  if (retAbi.isVoid) {
    if (value !== null) emitExpr(ctx, value, undefined, false, true);
    emitActiveFnStructInvariantCheck(ctx, "exit");
    emitEnsuresChecks(ctx, null);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    ctx.emitLine(`return;`);
    return;
  }

  let retExpr: string;
  let retValTy: TypeExpr | null = null;
  if (value !== null) {
    const expectedRetTy = fn.retSpec !== null
      ? fn.retSpec.error !== null
        ? { kind: "TypeResult" as const, ok: ctx.substType(fn.retSpec.type), error: fn.retSpec.error, span: fn.retSpec.span }
        : ctx.substType(fn.retSpec.type)
      : undefined;
    const rawV = emitExpr(ctx, value, expectedRetTy);
    if (ctx.isVoidOrNever(rawV.ty) && (!retAbi.isResult || (rawV.ty.kind === "TypeName" && nomName(rawV.ty) === "never"))) {
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "reached end of non-void function", ${ctx.siteLit(span)});`);
      return;
    }
    const v = expectedRetTy !== undefined ? coerceValToExpected(ctx, rawV, expectedRetTy, span) : rawV;
    const owned = consumeValOwnership(ctx, v);
    retValTy = expectedRetTy ?? v.ty;
    if (retAbi.isResult && v.ty.kind !== "TypeResult") {
      retExpr = emitResultOkExpr(ctx.isVoidOrNever(v.ty) ? null : owned, retAbi.layout!);
    } else {
      retExpr = owned;
    }
  } else if (retAbi.isResult) {
    retExpr = emitResultOkExpr(null, retAbi.layout!);
  } else {
    throw new C99CodegenError("RETURN_MISSING_VALUE", `非 void 函数 \`${fn.fnName}\` 缺少返回值`, span);
  }

  const resVar = ctx.nextTmp("__ret_");
  ctx.emitLine(`${retAbi.cReturnType} ${resVar} = ${retExpr};`);
  // MODE == 3：消费 FnShadowPlan.returnTransitRoot（direct 直接槽 + composite 返回中转复合根 __ret_cr，跨用户 drop 钩子保活且拆栈安全）
  let retCompRoot: { readonly accessExpr: string; readonly aliveFlagExpr: string } | null = null;
  const retTransit = fn.gcShadowIndex?.returnTransitRoot ?? null;
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 && fn.gcShadowIndex !== null && retTransit !== null && retValTy !== null) {
    const retSite = ctx.siteLit(span);
    if (retTransit.kind === "direct") {
      const slotIdx = retTransit.slotIdx;
      const st = ctx.substType(retValTy);
      if (st.kind === "TypeRef" && st.ctor === "gc" && !st.params.includes("weak")) {
        const rp = extractGcRawPtrExpr(ctx, resVar, st);
        emitGcShadowSetSlot(ctx, slotIdx, rp, retSite);
        fn.gcShadowIndex.returnTransitConsumed = true;
      } else if (st.kind === "TypeNullable" && st.inner.kind === "TypeRef" && st.inner.ctor === "gc" && !st.inner.params.includes("weak")) {
        const rp = extractGcRawPtrExpr(ctx, resVar, st.inner);
        emitGcShadowSetSlot(ctx, slotIdx, rp, retSite);
        fn.gcShadowIndex.returnTransitConsumed = true;
      } else if (st.kind === "TypeResult" && st.ok.kind === "TypeRef" && st.ok.ctor === "gc" && !st.ok.params.includes("weak")) {
        const okExpr = emitResultExtractOkExpr(resVar, retAbi.layout!);
        const rp = extractGcRawPtrExpr(ctx, okExpr, st.ok);
        ctx.emitLine(`if (${emitResultIsOkExpr(resVar)}) {`);
        fn.indent += 1;
        emitGcShadowSetSlot(ctx, slotIdx, rp, retSite);
        fn.indent -= 1;
        ctx.emitLine(`}`);
        fn.gcShadowIndex.returnTransitConsumed = true;
      }
    } else {
      // retTransit.kind === "composite"：以 scopeDepth = -1 挂入清理帧，跳过 emitScopeExitDrops(0) 保护跨 drop 钩子存活，异常拆栈由 __jn_cln_* 自动摘链
      const cr = emitGcCompRootLinkWithId(
        ctx,
        retTransit.rootSlotId,
        "__ret_slot",
        `&(${resVar})`,
        retValTy,
        "JN_GC_HOST_STACK_TEMP",
        retSite,
        -1,
      );
      retCompRoot = cr;
      fn.gcShadowIndex.returnTransitConsumed = true;
    }
  }
  emitActiveFnStructInvariantCheck(ctx, "exit");
  emitEnsuresChecks(ctx, resVar);
  emitScopeExitDrops(ctx, 0);
  if (retCompRoot !== null) {
    ctx.emitLine(`if (${retCompRoot.aliveFlagExpr}) { ${retCompRoot.aliveFlagExpr} = false; if (!(${retCompRoot.accessExpr}).unlinked) __jn_gc_comp_unlink(&(${retCompRoot.accessExpr}), ${ctx.siteLit(span)}); }`);
  }
  ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
  ctx.emitLine(`return ${resVar};`);
}

function emitRaiseStmt(ctx: C99CodegenCtx, value: Expr, _span: SourceSpan): void {
  const fn = ctx.activeFn!;
  const ev = emitExpr(ctx, value);
  const owned = consumeValOwnership(ctx, ev);
  const errVar = ctx.nextTmp("__rerr_");
  ctx.emitLine(`jn_error_t ${errVar} = ${owned};`);
  emitActiveFnStructInvariantCheck(ctx, "raise");
  emitScopeExitDrops(ctx, 0);
  ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
  ctx.emitLine(`return ${emitResultErrExpr(errVar, fn.retAbi.layout!)};`);
}

export function emitDivergeJump(
  ctx: C99CodegenCtx,
  form: "return" | "break" | "continue",
  value: Expr | null,
  label: string | null,
  span: SourceSpan,
): void {
  if (form === "return") {
    emitReturnStmt(ctx, value, span);
    return;
  }
  const loops = ctx.activeFn!.loopStack;
  let target: (typeof loops)[number] | undefined = loops[loops.length - 1];
  if (label !== null) {
    target = [...loops].reverse().find((l) => l.label === label);
  }
  if (target === undefined) {
    throw new C99CodegenError("DIVERGE_NO_LOOP", `找不到 ${form} 目标循环`, span);
  }
  emitScopeExitDrops(ctx, target.scopeDepth + 1);
  ctx.emitLine(`goto ${form === "break" ? target.breakLabel : target.continueLabel};`);
}

/** 收集函数（含配对 .jni 蓝图）上的全部契约子句 */
function collectFnContracts(ctx: C99CodegenCtx, decl: FnDecl, ownerKey: string | null): readonly ContractClause[] {
  const out: ContractClause[] = [...decl.contracts];
  const bp = (ownerKey !== null ? ctx.blueprintContracts.get(`${ownerKey}.${decl.name}`) : undefined)
    ?? ctx.blueprintContracts.get(decl.name);
  if (bp !== undefined && bp !== decl) {
    for (const c of bp.contracts) out.push(c);
  }
  return out;
}

/** 递归收集表达式树中的全部 OldExpr 节点 */
function collectOldExprs(node: unknown, out: OldExpr[]): void {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectOldExprs(item, out);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (rec.kind === "OldExpr") {
    out.push(rec as unknown as OldExpr);
    return;
  }
  for (const [k, v] of Object.entries(rec)) {
    if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
    collectOldExprs(v, out);
  }
}

/** 在 return 前执行全部 ensures 契约检查（Result 函数仅在 ok 时检查 ensures） */
function emitEnsuresChecks(ctx: C99CodegenCtx, retVar: string | null): void {
  const fn = ctx.activeFn!;
  if (fn.decl === null) return;
  const contracts = collectFnContracts(ctx, fn.decl, fn.selfType !== null && fn.selfType.kind === "TypeName" ? nomName(fn.selfType) : null);
  const ensures = contracts.filter((c) => c.kind === "EnsuresClause");
  if (ensures.length === 0) return;

  const isResult = fn.retAbi.isResult;
  if (isResult && retVar !== null) {
    ctx.emitLine(`if (${emitResultIsOkExpr(retVar)}) {`);
    ctx.activeFn!.indent += 1;
  }
  if (retVar !== null && fn.retSpec !== null && !ctx.isVoidOrNever(fn.retSpec.type)) {
    const okTy = ctx.substType(fn.retSpec.type);
    const okDesc = ctx.lowerLayout(okTy);
    const okVal = isResult ? emitResultExtractOkExpr(retVar, fn.retAbi.layout!) : retVar;
    ctx.emitLine(`${okDesc.cTypeName} __result = ${okVal};`);
  }
  for (const ens of ensures) {
    const mark = ctx.activeFn!.frameSlots.length;
    const cond = emitExpr(ctx, ens.expr, undefined, true);
    ctx.emitLine(`if (!(${cond.expr})) __jn_contract_fail("ensures", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(fn.fnName)}, "ensures", ${ctx.siteLit(ens.span)}, "ensure postcondition holds");`);
    emitTempDropsSince(ctx, mark);
  }
  if (isResult && retVar !== null) {
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
  }
}

/** 组装函数完整定义（自动前置 __fr 结构体与清理回调，支持 MODE == 3 影子帧，写入所属模块 TU 缓冲） */
function finalizeFunctionDef(
  ctx: C99CodegenCtx,
  headerSig: string,
  fnState: ActiveFnState,
): void {
  // 运行期记账闭环校验（确认所有已发射的 tempRootByExpr 均已锚定，防 RR1/RR3 类漏消费）
  verifyShadowPlanClosure(ctx, fnState);
  const ubuf = ctx.getUnitBuf(fnState.modKey);
  const shadowSlotCount =
    ctx.buildCfgMacros.JENNY_RT_GC_MODE === 3 &&
    fnState.gcShadowPlan !== null &&
    fnState.gcShadowPlan.needsShadowFrame
      ? fnState.gcShadowPlan.directSlots.length
      : 0;
  const usesShadow = shadowSlotCount > 0;
  if (usesShadow) {
    fnState.usesCleanupFrame = true;
  }

  const out: string[] = [];
  if (fnState.usesCleanupFrame) {
    const frLines: string[] = [`typedef struct ${fnState.frameStructName} {`];
    for (const slot of fnState.frameSlots) {
      frLines.push(`  ${slot.cTypeName} ${slot.fieldName};`);
      frLines.push(`  bool ${slot.fieldName}_alive;`);
    }
    if (usesShadow) {
      frLines.push(`  jn_gc_shadow_frame_t __gc_sf;`);
      frLines.push(`  void* __gc_slots[${shadowSlotCount}];`);
      frLines.push(`  bool __gc_sf_active;`);
    }
    if (fnState.frameSlots.length === 0 && !usesShadow) {
      frLines.push(`  uint8_t _empty;`);
    }
    frLines.push(`} ${fnState.frameStructName};`);
    ubuf.helpers.push(frLines.join("\n"));

    const clnLines: string[] = [
      `static void ${fnState.frameCleanupFnName}(void* __raw_fr) {`,
      `  ${fnState.frameStructName}* __fr = (${fnState.frameStructName}*)__raw_fr;`,
    ];
    for (let i = fnState.frameSlots.length - 1; i >= 0; i -= 1) {
      const slot = fnState.frameSlots[i]!;
      if (slot.customDropFn === "__jn_gc_comp_cleanup") continue;
      const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
      if (df !== null) {
        clnLines.push(`  if (__fr->${slot.fieldName}_alive) { __fr->${slot.fieldName}_alive = false; ${df}(&__fr->${slot.fieldName}); }`);
      }
      if (usesShadow && slot.gcShadowSlotIdx !== undefined && slot.gcShadowSlotIdx !== null) {
        clnLines.push(`  if (__fr->__gc_sf_active) __jn_gc_shadow_set(&__fr->__gc_sf, ${slot.gcShadowSlotIdx}u, (void*)(NULL), "unwind");`);
      }
      if (slot.gcCompRootAliveFlagExpr != null && slot.gcCompRootAccessExpr != null) {
        const aPtr = slot.gcCompRootAliveFlagExpr.replace(/^__fr\./, "__fr->");
        const cPtr = slot.gcCompRootAccessExpr.replace(/^__fr\./, "__fr->");
        clnLines.push(`  if (${aPtr}) { ${aPtr} = false; __jn_gc_comp_cleanup(&${cPtr}); }`);
      }
    }
    for (let i = fnState.frameSlots.length - 1; i >= 0; i -= 1) {
      const slot = fnState.frameSlots[i]!;
      if (slot.customDropFn !== "__jn_gc_comp_cleanup") continue;
      clnLines.push(`  if (__fr->${slot.fieldName}_alive) { __fr->${slot.fieldName}_alive = false; __jn_gc_comp_cleanup(&__fr->${slot.fieldName}); }`);
    }
    if (usesShadow) {
      clnLines.push(`  if (__fr->__gc_sf_active) { __fr->__gc_sf_active = false; __jn_gc_shadow_pop(&__fr->__gc_sf, "unwind"); }`);
    }
    clnLines.push(`}`);
    ubuf.helpers.push(clnLines.join("\n"));
  }

  out.push(`${headerSig} {`);
  if (fnState.usesCleanupFrame) {
    out.push(`  ${fnState.frameStructName} __fr;`);
    out.push(`  memset(&__fr, 0, sizeof(__fr));`);
    out.push(`  jn_cleanup_frame_t __cframe = { NULL, ${fnState.frameCleanupFnName}, &__fr };`);
    out.push(`  __jn_cleanup_push(&__cframe);`);
  }
  if (usesShadow) {
    out.push(`  __jn_gc_shadow_push(&__fr.__gc_sf, ${cStringLiteral(fnState.fnName)}, __fr.__gc_slots, ${shadowSlotCount}u, ${cStringLiteral(fnState.fnName)});`);
    out.push(`  __fr.__gc_sf_active = true;`);
  }
  const popReplacement = usesShadow
    ? `if (__fr.__gc_sf_active) { __fr.__gc_sf_active = false; __jn_gc_shadow_pop(&__fr.__gc_sf, "exit"); } __jn_cleanup_pop(&__cframe);`
    : fnState.usesCleanupFrame
      ? `__jn_cleanup_pop(&__cframe);`
      : ``;
  for (const line of fnState.bodyLines) {
    out.push(line.replaceAll(`/*__JN_CLEANUP_POP__*/`, popReplacement));
  }
  out.push(`}`);
  ubuf.defs.push(out.join("\n"));
}

/** 发射全部单态化用户函数与方法体 */
export function emitAllMonoFnDefs(ctx: C99CodegenCtx): void {
  for (const inst of ctx.mono.fns) {
    if (inst.decl.name === "__jn_bp_test_seed__") continue;
    emitMonoFnDef(ctx, inst);
  }
}

function emitMonoFnDef(ctx: C99CodegenCtx, inst: MonoFnInst): void {
  const sig = ctx.lowerFnSignature(inst);
  const env = inst.typeEnv ?? new Map<string, TypeExpr>();
  const paramStr = sig.params.length === 0
    ? "void"
    : sig.params.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`).join(", ");
  const isExt = ctx.isExternalFn(inst);
  const headerSig = `${isExt ? "" : "static "}${sig.ret.cReturnType} ${inst.mangledName}(${paramStr})`;

  const instTypeParams = inst.typeParams ?? [...(inst.implDecl?.typeParams ?? []), ...inst.decl.typeParams];
  const subRet = inst.decl.ret !== null
    ? { ...inst.decl.ret, type: ctx.substType(inst.decl.ret.type, env, inst.selfType, instTypeParams, inst.traitKey) }
    : null;

  const gcShadowPlan = lookupFnShadowPlan(ctx, inst.decl, null);
  const activeGcGuardSites = buildActiveGcGuardMap(ctx, inst.decl, null);
  const usesFrameStackMark = subtreeContainsNewStack(inst.decl.body);

  const ownerKeyForInv = inst.selfType !== null && inst.selfType.kind === "TypeName" ? nomName(inst.selfType) : null;
  const ownerStructForInv = ownerKeyForInv !== null ? ctx.structs.get(ownerKeyForInv) : undefined;
  const ownerInvExprs: Expr[] = [];
  if (ownerStructForInv !== undefined) {
    for (const m of ownerStructForInv.members) {
      if (m.kind === "InvariantClause") ownerInvExprs.push(m.expr);
      else if (m.kind === "InvariantBlock") ownerInvExprs.push(...m.exprs);
    }
  }
  const bpDeclForInv =
    (ownerKeyForInv !== null ? ctx.blueprintContracts.get(`${ownerKeyForInv}.${inst.decl.name}`) : undefined) ??
    ctx.blueprintContracts.get(inst.decl.name);
  const invPolicy = structInvariantWeavePolicy(inst.decl, bpDeclForInv, inst.implDecl ?? null, ownerInvExprs.length > 0);
  const structInvariant =
    invPolicy.weave && ownerStructForInv !== undefined && inst.selfType !== null
      ? { st: ownerStructForInv, invExprs: ownerInvExprs, selfType: inst.selfType, policy: invPolicy }
      : null;

  const fnState: ActiveFnState = {
    fnName: inst.decl.name,
    mangledName: inst.mangledName,
    modKey: inst.modKey,
    decl: inst.decl,
    implDecl: inst.implDecl ?? null,
    selfType: inst.selfType,
    structInvariant,
    typeEnv: env,
    typeParams: instTypeParams,
    traitKey: inst.traitKey,
    retAbi: sig.ret,
    retSpec: subRet,
    isTestFn: false,
    cleanupPlan: ctx.cleanup.plans.get(inst.decl) ?? null,
    gcShadowPlan,
    gcShadowIndex: compileShadowPlanIndex(gcShadowPlan),
    gcCompRootBySlotId: new Map(),
    gcCompRootFieldNames: [],
    tempShadowCleanups: [],
    emittedExprVals: new Map(),
    duplicateEmittedExprs: [],
    externalExprDepth: 0,
    activeGcGuardSites,
    rcheckRoots: new Map(),
    usesFrameStackMark,
    frameStructName: `__jn_fr_${inst.mangledName}_t`,
    frameCleanupFnName: `__jn_cln_${inst.mangledName}`,
    frameSlots: [],
    scopeStack: [new Map()],
    loopStack: [],
    catchStack: [],
    oldSnapshots: new Map(),
    uncheckSeqs: new Set(),
    bodyLines: [],
    indent: 1,
    usesCleanupFrame: false,
  };

  const prevFn = ctx.activeFn;
  const prevUnit = ctx.activeUnitKey;
  ctx.activeFn = fnState;
  ctx.activeUnitKey = inst.modKey;
  try {
    // 0. 函数级 new stack 水位保存（先于任何局部槽入帧，故 LIFO 最后执行回拨）
    if (fnState.usesFrameStackMark) {
      const fsmSlot = ctx.allocCustomFrameSlot("fsm", "uintptr_t", "__jn_stack_mark_drop", false);
      ctx.emitLine(`${fsmSlot.accessExpr} = __jn_stack_save(); ${fsmSlot.aliveFlagExpr} = true;`);
    }

    // 1. 注册形参到第 0 层作用域（own 形参进入清理帧接管所有权，但用户 drop(own self) 钩子本体的 self 由外层 ensureDropFn 负责析构字段，防无限递归！）
    const isUserDropHookFn = inst.decl.name === "drop" && inst.traitKey === null && inst.selfType !== null && inst.decl.params.length === 1 && inst.decl.params[0]?.isSelf === true;
    const fnSite = ctx.siteLit(inst.decl.span);
    sig.params.forEach((p, i) => {
      const argName = `__arg_${i}_${sanitizeCIdent(p.name)}`;
      const isOwnDrop = !(isUserDropHookFn && p.name === "self") && p.mode === "own" && p.passKind === "by_value" && ctx.classifyDrop(p.concreteType) !== "none";
      if (isOwnDrop) {
        const slot = ctx.allocFrameSlot(p.name, p.concreteType, ctx.classifyDrop(p.concreteType), false);
        ctx.emitLine(`${slot.accessExpr} = ${argName};`);
        ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
        const pDecl = inst.decl.params[i];
        const pRootRef = bindParamGcRoot(ctx, pDecl, p.name, slot.accessExpr, `&(${slot.accessExpr})`, p.concreteType, slot.fieldName, fnSite);
        ctx.registerLocal({
          name: p.name,
          cName: slot.fieldName,
          accessExpr: slot.accessExpr,
          aliveFlagExpr: slot.aliveFlagExpr,
          ty: p.concreteType,
          layout: slot.layout,
          passKind: "value",
          dropAction: ctx.classifyDrop(p.concreteType),
          isBorrowBinding: false,
          scopeDepth: 0,
          gcRootRef: pRootRef,
        });
      } else {
        const passKind = p.passKind === "by_mut_ptr" ? "mut_ptr" : p.passKind === "by_const_ptr" ? "const_ptr" : "value";
        const valExpr = passKind === "value" ? argName : `(*(${argName}))`;
        const addrExpr = passKind === "value" ? `&(${argName})` : argName;
        const pDecl = inst.decl.params[i];
        const pRootRef = bindParamGcRoot(ctx, pDecl, p.name, valExpr, addrExpr, p.concreteType, null, fnSite);
        ctx.registerLocal({
          name: p.name,
          cName: argName,
          accessExpr: argName,
          aliveFlagExpr: null,
          ty: p.concreteType,
          layout: p.layout,
          passKind,
          dropAction: "none",
          isBorrowBinding: p.mode !== "own",
          scopeDepth: 0,
          gcRootRef: pRootRef,
        });
      }
    });

    // 2. 函数入口 struct invariant + requires 契约检查 + old(...) 快照采集
    emitActiveFnStructInvariantCheck(ctx, "entry");
    const ownerKey = inst.selfType !== null && inst.selfType.kind === "TypeName" ? nomName(inst.selfType) : null;
    const contracts = collectFnContracts(ctx, inst.decl, ownerKey);
    for (const c of contracts) {
      if (c.kind !== "RequiresClause") continue;
      const mark = fnState.frameSlots.length;
      const cond = emitExpr(ctx, c.expr);
      ctx.emitLine(`if (!(${cond.expr})) {`);
      fnState.indent += 1;
      if (c.elseExpr !== null && sig.ret.isResult) {
        const ev = emitExpr(ctx, c.elseExpr);
        const owned = consumeValOwnership(ctx, ev);
        const evar = ctx.nextTmp("__reqe_");
        ctx.emitLine(`jn_error_t ${evar} = ${owned};`);
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
        ctx.emitLine(`return ${emitResultErrExpr(evar, sig.ret.layout!)};`);
      } else {
        ctx.emitLine(`__jn_contract_fail("requires", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(inst.decl.name)}, "requires", ${ctx.siteLit(c.span)}, "satisfy precondition");`);
      }
      fnState.indent -= 1;
      ctx.emitLine(`}`);
      emitTempDropsSince(ctx, mark);
    }

    const oldNodes: OldExpr[] = [];
    for (const c of contracts) {
      if (c.kind === "EnsuresClause") collectOldExprs(c.expr, oldNodes);
    }
    for (const oldE of oldNodes) {
      const ov = emitExpr(ctx, oldE.inner);
      const oDesc = ctx.lowerLayout(ov.ty);
      const snapName = ctx.nextTmp("__oldsnap_");
      const clFn = ctx.classifyDrop(ov.ty) !== "none" ? ensureCloneFn(ctx, ov.ty) : null;
      if (clFn !== null) {
        const slot = ctx.allocFrameSlot("oldsnap", ov.ty, ctx.classifyDrop(ov.ty), false);
        const ptr = materializePtr(ctx, ov, false);
        ctx.emitLine(`${slot.accessExpr} = ${clFn}(${ptr});`);
        ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
        fnState.oldSnapshots.set(oldE, { varName: slot.accessExpr, ty: ov.ty });
      } else {
        ctx.emitLine(`${oDesc.cTypeName} ${snapName} = ${ov.expr};`);
        fnState.oldSnapshots.set(oldE, { varName: snapName, ty: ov.ty });
      }
    }

    // 3. 发射函数体
    const body = inst.decl.body!;
    for (const st of body.stmts) {
      emitStmt(ctx, st);
    }
    if (body.tail !== null) {
      emitReturnStmt(ctx, body.tail, body.tail.span);
    } else if (sig.ret.isVoid) {
      emitActiveFnStructInvariantCheck(ctx, "exit");
      emitEnsuresChecks(ctx, null);
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    } else if (sig.ret.isResult && (subRet === null || ctx.isVoidOrNever(subRet.type))) {
      const okVar = ctx.nextTmp("__okv_");
      ctx.emitLine(`${sig.ret.cReturnType} ${okVar} = ${emitResultOkExpr(null, sig.ret.layout!)};`);
      emitActiveFnStructInvariantCheck(ctx, "exit");
      emitEnsuresChecks(ctx, okVar);
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      ctx.emitLine(`return ${okVar};`);
    } else {
      // 发散函数结尾防编译器无返回警告
      ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "reached end of non-void function", ${ctx.siteLit(inst.decl.span)});`);
    }
  } finally {
    ctx.activeFn = prevFn;
    ctx.activeUnitKey = prevUnit;
  }

  finalizeFunctionDef(ctx, headerSig, fnState);
}

/** 发射栈/堆/GC 闭包函数体定义 */
export function emitClosureBodyDef(ctx: C99CodegenCtx, rec: ClosureRecord): void {
  const cParams = ["void* __env_raw", ...rec.paramAbis.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`)];
  const headerSig = `static ${rec.retAbi.cReturnType} ${rec.fnName}(${cParams.join(", ")})`;
  const gcShadowPlan = lookupFnShadowPlan(ctx, rec.expr, null);
  const activeGcGuardSites = buildActiveGcGuardMap(ctx, rec.expr, null);
  const usesFrameStackMark = subtreeContainsNewStack(rec.expr.body);

  const fnState: ActiveFnState = {
    fnName: rec.fnName,
    mangledName: rec.fnName,
    modKey: ctx.activeUnitKey,
    decl: null,
    implDecl: null,
    selfType: rec.selfType,
    typeEnv: rec.typeEnv,
    retAbi: rec.retAbi,
    retSpec: rec.expr.ret,
    isTestFn: false,
    cleanupPlan: null,
    gcShadowPlan,
    gcShadowIndex: compileShadowPlanIndex(gcShadowPlan),
    gcCompRootBySlotId: new Map(),
    gcCompRootFieldNames: [],
    tempShadowCleanups: [],
    emittedExprVals: new Map(),
    duplicateEmittedExprs: [],
    externalExprDepth: 0,
    activeGcGuardSites,
    rcheckRoots: new Map(),
    usesFrameStackMark,
    frameStructName: `__jn_fr_${rec.fnName}_t`,
    frameCleanupFnName: `__jn_cln_${rec.fnName}`,
    frameSlots: [],
    scopeStack: [new Map()],
    loopStack: [],
    catchStack: [],
    oldSnapshots: new Map(),
    uncheckSeqs: new Set(),
    bodyLines: [],
    indent: 1,
    usesCleanupFrame: false,
  };

  const prevFn = ctx.activeFn;
  ctx.activeFn = fnState;
  try {
    if (fnState.usesFrameStackMark) {
      const fsmSlot = ctx.allocCustomFrameSlot("fsm", "uintptr_t", "__jn_stack_mark_drop", false);
      ctx.emitLine(`${fsmSlot.accessExpr} = __jn_stack_save(); ${fsmSlot.aliveFlagExpr} = true;`);
    }
    ctx.emitLine(`${rec.envStructName}* __env = (${rec.envStructName}*)__env_raw; (void)__env;`);
    // 注册捕获变量（仅栈闭包的 mut / 默认只读捕获以指针存放在 env 中；堆/GC 闭包一律按值存放！）
    for (const c of rec.captures) {
      const isPtrField = !rec.isHeap && (c.mode === "mut" || (c.mode === null && c.isPtrField));
      ctx.registerLocal({
        name: c.name,
        cName: c.fieldName,
        accessExpr: `__env->${c.fieldName}`,
        aliveFlagExpr: null,
        ty: c.ty,
        layout: ctx.lowerLayout(c.ty),
        passKind: isPtrField ? (c.mode === "mut" ? "mut_ptr" : "const_ptr") : "value",
        dropAction: "none",
        isBorrowBinding: true,
        scopeDepth: 0,
      });
    }
    // 注册闭包形参
    const clSite = ctx.siteLit(rec.expr.span);
    rec.paramAbis.forEach((p, i) => {
      const argName = `__arg_${i}_${sanitizeCIdent(p.name)}`;
      const isOwnDrop = p.mode === "own" && p.passKind === "by_value" && ctx.classifyDrop(p.concreteType) !== "none";
      if (isOwnDrop) {
        const slot = ctx.allocFrameSlot(p.name, p.concreteType, ctx.classifyDrop(p.concreteType), false);
        ctx.emitLine(`${slot.accessExpr} = ${argName}; ${slot.aliveFlagExpr} = true;`);
        const cpDecl = rec.expr.params[i];
        const cpRootRef = bindParamGcRoot(ctx, cpDecl, p.name, slot.accessExpr, `&(${slot.accessExpr})`, p.concreteType, slot.fieldName, clSite);
        ctx.registerLocal({
          name: p.name,
          cName: slot.fieldName,
          accessExpr: slot.accessExpr,
          aliveFlagExpr: slot.aliveFlagExpr,
          ty: p.concreteType,
          layout: slot.layout,
          passKind: "value",
          dropAction: ctx.classifyDrop(p.concreteType),
          isBorrowBinding: false,
          scopeDepth: 0,
          gcRootRef: cpRootRef,
        });
      } else {
        const passKind = p.passKind === "by_mut_ptr" ? "mut_ptr" : p.passKind === "by_const_ptr" ? "const_ptr" : "value";
        const valExpr = passKind === "value" ? argName : `(*(${argName}))`;
        const addrExpr = passKind === "value" ? `&(${argName})` : argName;
        const cpDecl = rec.expr.params[i];
        const cpRootRef = bindParamGcRoot(ctx, cpDecl, p.name, valExpr, addrExpr, p.concreteType, null, clSite);
        ctx.registerLocal({
          name: p.name,
          cName: argName,
          accessExpr: argName,
          aliveFlagExpr: null,
          ty: p.concreteType,
          layout: p.layout,
          passKind,
          dropAction: "none",
          isBorrowBinding: p.mode !== "own",
          scopeDepth: 0,
          gcRootRef: cpRootRef,
        });
      }
    });

    if (rec.expr.body.kind === "Block") {
      for (const st of rec.expr.body.stmts) emitStmt(ctx, st);
      if (rec.expr.body.tail !== null) {
        emitReturnStmt(ctx, rec.expr.body.tail, rec.expr.body.tail.span);
      } else if (rec.retAbi.isVoid) {
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      }
    } else {
      emitReturnStmt(ctx, rec.expr.body, rec.expr.body.span);
    }
  } finally {
    ctx.activeFn = prevFn;
  }

  finalizeFunctionDef(ctx, headerSig, fnState);
}

/** 发射 C 入口函数 `int main(void)`（支持 main / fn / all_fns / tests 四模式） */
export function emitEntryPoint(ctx: C99CodegenCtx): void {
  const prevUnit = ctx.activeUnitKey;
  ctx.activeUnitKey = "__entry__";
  try {
    if (ctx.entryMode.kind === "tests") {
      emitBlueprintTestsEntry(ctx);
      return;
    }
    if (ctx.entryMode.kind === "fn") {
      emitSingleFnEntry(ctx, ctx.entryMode.fnName, ctx.entryMode.structuredValues === true);
      return;
    }
    if (ctx.entryMode.kind === "all_fns") {
      emitAllFnsEntry(ctx, ctx.entryMode.structuredValues === true);
      return;
    }
    emitMainEntry(ctx);
  } finally {
    ctx.activeUnitKey = prevUnit;
  }
}

function emitGoldenSinkHelperLines(): string[] {
  return [
    `#if JENNY_RT_GOLDEN_STREAM`,
    `static FILE* __jn_golden_fp = NULL;`,
    `static void __jn_golden_file_sink(const char* line_with_nl, void* ctx) {`,
    `  FILE* fp = (FILE*)ctx;`,
    `  if (fp != NULL && line_with_nl != NULL) { fputs(line_with_nl, fp); }`,
    `}`,
    `#endif`,
  ];
}

function emitDomainBootstrapLines(ctx: C99CodegenCtx, unitName: string): string[] {
  const strictHandles = ctx.opts.strictHandles === true ? "true" : "false";
  const strictGcCycles = ctx.opts.strictGcCycles === true ? "true" : "false";
  const gcPolicy = ctx.opts.gcPolicy ?? "cyclic";
  return [
    `  __jn_error_registry_set(__jn_error_registry, __jn_error_registry_count);`,
    `  __jn_current_domain()->strict_handles = ${strictHandles};`,
    `  __jn_current_domain()->strict_gc_cycles = ${strictGcCycles};`,
    `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
    `  __jn_gc_register_type_table(g_jn_gc_type_table, g_jn_gc_type_table_len);`,
    `#endif`,
    `#if JENNY_RT_GOLDEN_STREAM`,
    `  {`,
    `    const char* __gout = getenv("JENNY_GOLDEN_OUT");`,
    `    if (__gout != NULL && __gout[0] != '\\0') {`,
    `      __jn_golden_fp = fopen(__gout, "wb");`,
    `      if (__jn_golden_fp != NULL) __jn_golden_set_sink(__jn_golden_file_sink, __jn_golden_fp);`,
    `    }`,
    `    __jn_golden_begin(${cStringLiteral(unitName)}, ${cStringLiteral(gcPolicy)});`,
    `  }`,
    `#endif`,
  ];
}

function emitDomainTeardownMainLines(site: string): string[] {
  return [
    `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
    `  {`,
    `    jn_gc_domain_end_report_t __gtd_rep;`,
    `    memset(&__gtd_rep, 0, sizeof(__gtd_rep));`,
    `    __jn_gc_domain_teardown(${cStringLiteral(site)}, &__gtd_rep);`,
    `#if JENNY_RT_GOLDEN_STREAM`,
    `    __jn_golden_end();`,
    `    if (__jn_golden_fp != NULL) { fclose(__jn_golden_fp); __jn_golden_fp = NULL; }`,
    `#endif`,
    `    if (__gtd_rep.has_first_fault) {`,
    `      __jn_fault_recoverable(__gtd_rep.first_fault_code, "domain teardown fault", ${cStringLiteral(site)});`,
    `    }`,
    `    if (__jn_current_domain()->strict_gc_cycles && __gtd_rep.cycle_leak_detected) {`,
    `      __jn_fault_recoverable(JN_FAULT_GC_CYCLE_LEAK_DETECTED, "strict gc cycles failed on domain end", ${cStringLiteral(site)});`,
    `    }`,
    `  }`,
    `#else`,
    `#if JENNY_RT_ENABLE_HANDLE`,
    `  __jn_handle_table_destroy(${cStringLiteral(site)});`,
    `  __jn_handle_table_release_meta();`,
    `#endif`,
    `#if JENNY_RT_ENABLE_ARENA`,
    `  __jn_arena_domain_teardown(${cStringLiteral(site)});`,
    `#endif`,
    `#if JENNY_RT_GOLDEN_STREAM`,
    `  __jn_golden_emit_domain_end(0u, 0u, JN_GOLDEN_OUTCOME_PASS);`,
    `  __jn_golden_end();`,
    `  if (__jn_golden_fp != NULL) { fclose(__jn_golden_fp); __jn_golden_fp = NULL; }`,
    `#endif`,
    `#endif`,
    `#if JENNY_RT_ENABLE_FRAME_STACK`,
    `  __jn_stack_domain_teardown();`,
    `#endif`,
  ];
}

/** 仅供 tests / all_fns 测试驱动在单个用例结束后关闭域，再重开干净空白域（main 绝不调用！） */
function emitTestCaseDomainTeardownLines(site: string): string[] {
  return [
    `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
    `      __jn_gc_domain_teardown(${cStringLiteral(site)}, NULL);`,
    `#else`,
    `#if JENNY_RT_ENABLE_HANDLE`,
    `      __jn_handle_table_destroy(${cStringLiteral(site)});`,
    `      __jn_handle_table_release_meta();`,
    `#endif`,
    `#if JENNY_RT_ENABLE_ARENA`,
    `      __jn_arena_domain_teardown(${cStringLiteral(site)});`,
    `#endif`,
    `#endif`,
    `#if JENNY_RT_ENABLE_FRAME_STACK`,
    `      __jn_stack_domain_teardown();`,
    `#endif`,
  ];
}

function emitTestCaseDomainReopenLines(ctx: C99CodegenCtx): string[] {
  const strictHandles = ctx.opts.strictHandles === true ? "true" : "false";
  const strictGcCycles = ctx.opts.strictGcCycles === true ? "true" : "false";
  return [
    `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
    `    __jn_gc_domain_reopen("test:reopen");`,
    `#endif`,
    `#if JENNY_RT_ENABLE_HANDLE`,
    `    __jn_handle_table_reopen("test:reopen");`,
    `#endif`,
    `    __jn_domain_reset_for_next_test(${strictHandles}, ${strictGcCycles});`,
  ];
}

function emitAuditCheckSnippet(label: string): string[] {
  return [
    `#if JENNY_RT_AUDIT_ALLOC`,
    `  {`,
    `    const char* __aud = getenv("JENNY_RT_AUDIT_ALLOC");`,
    `    if (__aud != NULL && __aud[0] == '1') {`,
    `      size_t __live = __jn_audit_live_allocs();`,
    `      fprintf(stderr, "JENNY_AUDIT_LIVE_ALLOCS(${label})=%zu\\n", __live);`,
    `      if (__live > 0u) { __jn_audit_dump_leaks(); return 99; }`,
    `    }`,
    `  }`,
    `#endif`,
  ];
}

function emitMainEntry(ctx: C99CodegenCtx): void {
  const mainInst = ctx.mono.fns.find((f) => f.decl.name === "main" && f.ownerTypeKey === null && f.typeArgs.length === 0);
  if (mainInst === undefined) {
    throw new C99CodegenError("NO_MAIN_FN", `程序缺少顶层 \`fn main()\``);
  }
  const sig = ctx.lowerFnSignature(mainInst);
  const lines: string[] = [
    ...emitGoldenSinkHelperLines(),
    `int main(void) {`,
    ...emitDomainBootstrapLines(ctx, ctx.headKey),
    `  int __exit_code = 0;`,
  ];
  if (sig.ret.isVoid) {
    lines.push(`  ${mainInst.mangledName}();`);
  } else if (sig.ret.isResult) {
    lines.push(`  ${sig.ret.cReturnType} __mr = ${mainInst.mangledName}();`);
    lines.push(`  if (!${emitResultIsOkExpr("__mr")}) {`);
    lines.push(`    jn_error_t __me = ${emitResultExtractErrExpr("__mr", sig.ret.layout!)};`);
    lines.push(`    jn_str_t __mf = __jn_err_format(__me);`);
    lines.push(`    fprintf(stderr, "error: %.*s\\n", (int)jn_str_len(__mf), (const char*)__mf.ptr);`);
    lines.push(`    __jn_str_release(__mf);`);
    lines.push(`    __jn_err_drop(__me);`);
    lines.push(`    __exit_code = 1;`);
    lines.push(`  } else {`);
    if (mainInst.decl.ret !== null && !ctx.isVoidOrNever(mainInst.decl.ret.type)) {
      const okTy = ctx.substType(mainInst.decl.ret.type);
      const okDrop = ensureDropFn(ctx, okTy);
      if (okDrop !== null && !sig.ret.layout!.resultOkIsVoidOrZst) {
        lines.push(`    ${okDrop}(&__mr.u.ok);`);
      }
    }
    lines.push(`  }`);
  } else {
    const retTy = mainInst.decl.ret !== null ? ctx.substType(mainInst.decl.ret.type) : null;
    lines.push(`  ${sig.ret.cReturnType} __mv = ${mainInst.mangledName}();`);
    if (retTy !== null && retTy.kind === "TypeName" && isIntTypeName(nomName(retTy))) {
      lines.push(`  __exit_code = (int)__mv;`);
    } else if (retTy !== null) {
      const df = ensureDropFn(ctx, retTy);
      if (df !== null) lines.push(`  ${df}(&__mv);`);
    }
  }
  lines.push(...emitDomainTeardownMainLines("main:domain_end"));
  lines.push(...emitAuditCheckSnippet("main"));
  lines.push(`  return __exit_code;`, `}`);
  ctx.bufEntry.push(lines.join("\n"));
}

function emitPrintValueLines(ctx: C99CodegenCtx, varName: string, rawTy: TypeExpr): string[] {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return [`  printf("void\\n");`];
  if (ty.kind === "TypeName") {
    const n = nomName(ty);
    if (n === "bool") return [`  printf("%s\\n", (${varName}) ? "true" : "false");`];
    if (n === "char") return [`  printf("'%u'\\n", (unsigned)(${varName}));`];
    if (["i8", "i16", "i32", "i64", "isize"].includes(n)) return [`  printf("%lld\\n", (long long)(${varName}));`];
    if (["u8", "u16", "u32", "u64", "usize"].includes(n)) return [`  printf("%llu\\n", (unsigned long long)(${varName}));`];
    if (n === "f32" || n === "f64") return [`  { jn_str_t __fs = __jn_str_to_string_f64((double)(${varName})); __jn_print_str(__fs, true); __jn_str_release(__fs); }`];
    if (n === "String" || n === "str" || n === "literal") {
      return [`  __jn_print_str(${varName}, true);`];
    }
  }
  return [`  printf("<value>\\n");`];
}

/** 确定性结构化值序列化（设计卡 FC-8：零 "<value>" 占位，覆盖标量/浮点位精确/串字节十六进制/可空/Result/元组/数组/切片/Vec/结构体/枚举/引用，与 c99_diff.ts jrt 序列化 1:1 同构） */
function emitStructuredValueInline(ctx: C99CodegenCtx, varExpr: string, rawTy: TypeExpr, depth = 0): string[] {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return [`printf("void");`];
  if (depth > 4) return [`printf("depth_cap");`];

  if (ty.kind === "TypeName") {
    const n = nomName(ty);
    const shortN = ty.path[ty.path.length - 1] ?? n;
    if (n === "bool") return [`printf("%s", (${varExpr}) ? "true" : "false");`];
    if (n === "char") return [`printf("char:%u", (unsigned)(${varExpr}));`];
    if (["i8", "i16", "i32", "i64", "isize"].includes(n)) return [`printf("int:%lld", (long long)(${varExpr}));`];
    if (["u8", "u16", "u32", "u64", "usize"].includes(n)) return [`printf("uint:%llu", (unsigned long long)(${varExpr}));`];
    if (n === "f32") {
      return [
        `{ float __fv = (float)(${varExpr}); if (isnan(__fv)) printf("f32:NaN"); else if (isinf(__fv)) printf("f32:%sInf", __fv < 0.0f ? "-" : "+"); else { float __fz = (__fv == 0.0f) ? 0.0f : __fv; uint32_t __fu = 0u; memcpy(&__fu, &__fz, 4u); printf("f32:%08x", (unsigned)__fu); } }`,
      ];
    }
    if (n === "f64") {
      return [
        `{ double __dv = (double)(${varExpr}); if (isnan(__dv)) printf("f64:NaN"); else if (isinf(__dv)) printf("f64:%sInf", __dv < 0.0 ? "-" : "+"); else { double __dz = (__dv == 0.0) ? 0.0 : __dv; uint64_t __du = 0ULL; memcpy(&__du, &__dz, 8u); printf("f64:%016llx", (unsigned long long)__du); } }`,
      ];
    }
    if (n === "String" || n === "str" || n === "literal") {
      return [
        `{ jn_str_t __sv = (${varExpr}); size_t __sl = jn_str_len(__sv); printf("str:%zu:", __sl); for (size_t __si = 0u; __si < __sl; __si++) printf("%02x", (unsigned)(uint8_t)__sv.ptr[__si]); }`,
      ];
    }
    if (n === "Ordering") {
      return [`printf("ord:%u", (unsigned)(${varExpr}));`];
    }
    if (n === "FaultCode") {
      return [`printf("fault_code:%u", (unsigned)(${varExpr}));`];
    }
    if (n === "AnyError" || ctx.errors.has(n)) {
      return [
        `{ jn_str_t __es = __jn_err_format((${varExpr})); printf("err:%.*s", (int)jn_str_len(__es), (const char*)__es.ptr); __jn_str_release(__es); }`,
      ];
    }
    if (n === "BumpArena") return [`printf("arena");`];
    if (n === "Range" || n === "RangeInclusive") {
      const elem = lastTypeArgs(ty)[0];
      if (elem !== undefined) {
        const vTmp = `__sv_${depth}_${ctx.nextTmp("rg")}`;
        const desc = ctx.lowerLayout(ty);
        return [
          `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("range(");`,
          ...emitStructuredValueInline(ctx, `${vTmp}.start`, elem, depth + 1),
          `printf(",");`,
          ...emitStructuredValueInline(ctx, `${vTmp}.end`, elem, depth + 1),
          `printf(")"); }`,
        ];
      }
      return [`printf("range");`];
    }
    if (n === "Vec") {
      const elem = lastTypeArgs(ty)[0];
      if (elem !== undefined) {
        const elemDesc = ctx.lowerLayout(elem);
        const vTmp = `__sv_${depth}_${ctx.nextTmp("vc")}`;
        const iTmp = `__si_${depth}_${ctx.nextTmp("vi")}`;
        const desc = ctx.lowerLayout(ty);
        const lines: string[] = [
          `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("vec[");`,
          `for (size_t ${iTmp} = 0u; ${iTmp} < (size_t)${vTmp}.len; ${iTmp}++) {`,
          `  if (${iTmp} > 0u) printf(",");`,
        ];
        if (elemDesc.isZst) {
          lines.push(`  printf("void");`);
        } else {
          lines.push(...emitStructuredValueInline(ctx, `((${cConstPtr(elemDesc.cTypeName)})${vTmp}.data)[${iTmp}]`, elem, depth + 1).map((l) => `  ${l}`));
        }
        lines.push(`} printf("]"); }`);
        return lines;
      }
      return [`printf("vec[]");`];
    }
    if (n === "SlotBuf") {
      const vTmp = `__sv_${depth}_${ctx.nextTmp("sb")}`;
      const desc = ctx.lowerLayout(ty);
      return [`{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("slotbuf(cap=%zu)", (size_t)${vTmp}.cap); }`];
    }
    const st = ctx.structs.get(n);
    if (st !== undefined) {
      const desc = ctx.lowerLayout(ty);
      const vTmp = `__sv_${depth}_${ctx.nextTmp("st")}`;
      const env = new Map<string, TypeExpr>();
      const tArgs = lastTypeArgs(ty);
      st.typeParams.forEach((tp, i) => { if (tArgs[i] !== undefined) env.set(tp.name, tArgs[i]!); });
      const lines: string[] = [`{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("struct:${shortN}{");`];
      let first = true;
      for (const m of st.members) {
        if (m.kind !== "FieldDecl") continue;
        if (!first) lines.push(`printf(",");`);
        first = false;
        lines.push(`printf("${m.name}=");`);
        const fTy = ctx.substType(m.type, env, ty, st.typeParams);
        const cf = desc.fields?.find((f) => f.name === m.name);
        if (cf === undefined || cf.omittedInC) {
          lines.push(`printf("void");`);
        } else {
          lines.push(...emitStructuredValueInline(ctx, `${vTmp}.${cf.cFieldName}`, fTy, depth + 1));
        }
      }
      lines.push(`printf("}"); }`);
      return lines;
    }
    const en = ctx.enums.get(n);
    if (en !== undefined) {
      const desc = ctx.lowerLayout(ty);
      const vTmp = `__sv_${depth}_${ctx.nextTmp("en")}`;
      const env = new Map<string, TypeExpr>();
      const tArgs = lastTypeArgs(ty);
      en.typeParams.forEach((tp, i) => { if (tArgs[i] !== undefined) env.set(tp.name, tArgs[i]!); });
      const isStructEnum = desc.enumHasNonZstPayload === true || (desc.cTypeDef !== null && desc.cTypeDef.includes("struct"));
      const tagExpr = isStructEnum ? `${vTmp}.tag` : vTmp;
      const lines: string[] = [`{ ${desc.cTypeName} ${vTmp} = (${varExpr}); switch ((unsigned)(${tagExpr})) {`];
      en.variants.forEach((vd, vi) => {
        const vl = desc.enumVariants?.[vi];
        if (vl === undefined) return;
        lines.push(`  case ${vl.tagValue}u: { printf("enum:${shortN}.${vd.name}");`);
        if (vd.tuplePayload !== null && vd.tuplePayload.length > 0) {
          lines.push(`    printf("(");`);
          vd.tuplePayload.forEach((pt, pi) => {
            if (pi > 0) lines.push(`    printf(",");`);
            const pTy = ctx.substType(pt, env, ty, en.typeParams);
            const cf = vl.fields.find((f) => f.declIndex === pi);
            if (cf === undefined || cf.omittedInC) {
              lines.push(`    printf("void");`);
            } else {
              lines.push(...emitStructuredValueInline(ctx, `${vTmp}.u.${vl.cVariantName}.${cf.cFieldName}`, pTy, depth + 1).map((l) => `    ${l}`));
            }
          });
          lines.push(`    printf(")");`);
        } else if (vd.recordPayload !== null && vd.recordPayload.length > 0) {
          lines.push(`    printf("{");`);
          vd.recordPayload.forEach((rf, ri) => {
            if (ri > 0) lines.push(`    printf(",");`);
            lines.push(`    printf("${rf.name}=");`);
            const fTy = ctx.substType(rf.type, env, ty, en.typeParams);
            const cf = vl.fields.find((f) => f.name === rf.name);
            if (cf === undefined || cf.omittedInC) {
              lines.push(`    printf("void");`);
            } else {
              lines.push(...emitStructuredValueInline(ctx, `${vTmp}.u.${vl.cVariantName}.${cf.cFieldName}`, fTy, depth + 1).map((l) => `    ${l}`));
            }
          });
          lines.push(`    printf("}");`);
        }
        lines.push(`    break; }`);
      });
      lines.push(`  default: printf("enum:${shortN}.#%u", (unsigned)(${tagExpr})); break;`, `} }`);
      return lines;
    }
  }

  if (ty.kind === "TypeNullable") {
    const desc = ctx.lowerLayout(ty);
    const inner = ctx.substType(ty.inner);
    const vTmp = `__sv_${depth}_${ctx.nextTmp("op")}`;
    return [
      `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); if (${emitNullableIsSomeExpr(ctx, vTmp, desc)}) { printf("some(");`,
      ...emitStructuredValueInline(ctx, emitNullableUnwrapExpr(vTmp, desc), inner, depth + 1),
      `printf(")"); } else { printf("null"); } }`,
    ];
  }

  if (ty.kind === "TypeResult") {
    const desc = ctx.lowerLayout(ty);
    const okTy = ctx.substType(ty.ok);
    const vTmp = `__sv_${depth}_${ctx.nextTmp("rs")}`;
    const okLines = ctx.isVoidOrNever(okTy) || desc.resultOkIsVoidOrZst
      ? [`printf("void");`]
      : emitStructuredValueInline(ctx, emitResultExtractOkExpr(vTmp, desc), okTy, depth + 1);
    return [
      `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); if (${emitResultIsOkExpr(vTmp)}) { printf("ok(");`,
      ...okLines,
      `printf(")"); } else { jn_error_t __er = ${emitResultExtractErrExpr(vTmp, desc)}; jn_str_t __es = __jn_err_format(__er); printf("err(%.*s)", (int)jn_str_len(__es), (const char*)__es.ptr); __jn_str_release(__es); } }`,
    ];
  }

  if (ty.kind === "TypeTuple") {
    const desc = ctx.lowerLayout(ty);
    const vTmp = `__sv_${depth}_${ctx.nextTmp("tp")}`;
    const lines: string[] = [`{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("tuple(");`];
    ty.items.forEach((it, idx) => {
      if (idx > 0) lines.push(`printf(",");`);
      const cf = desc.fields?.find((f) => f.declIndex === idx);
      if (cf === undefined || cf.omittedInC) {
        lines.push(`printf("void");`);
      } else {
        lines.push(...emitStructuredValueInline(ctx, `${vTmp}.${cf.cFieldName}`, it, depth + 1));
      }
    });
    lines.push(`printf(")"); }`);
    return lines;
  }

  if (ty.kind === "TypeArray") {
    const desc = ctx.lowerLayout(ty);
    const elemDesc = ctx.lowerLayout(ty.elem);
    const n = desc.arrayLen ?? 0;
    const vTmp = `__sv_${depth}_${ctx.nextTmp("ar")}`;
    const iTmp = `__si_${depth}_${ctx.nextTmp("ai")}`;
    const lines: string[] = [
      `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("arr[");`,
      `for (size_t ${iTmp} = 0u; ${iTmp} < (size_t)${n}u; ${iTmp}++) {`,
      `  if (${iTmp} > 0u) printf(",");`,
    ];
    if (desc.isZst || elemDesc.isZst) {
      lines.push(`  printf("void");`);
    } else {
      lines.push(...emitStructuredValueInline(ctx, `${vTmp}.items[${iTmp}]`, ty.elem, depth + 1).map((l) => `  ${l}`));
    }
    lines.push(`} printf("]"); }`);
    return lines;
  }

  if (ty.kind === "TypeSlice") {
    const desc = ctx.lowerLayout(ty);
    const elemDesc = ctx.lowerLayout(ty.elem);
    const vTmp = `__sv_${depth}_${ctx.nextTmp("sl")}`;
    const iTmp = `__si_${depth}_${ctx.nextTmp("li")}`;
    const lines: string[] = [
      `{ ${desc.cTypeName} ${vTmp} = (${varExpr}); printf("slice[");`,
      `for (size_t ${iTmp} = 0u; ${iTmp} < (size_t)${vTmp}.meta; ${iTmp}++) {`,
      `  if (${iTmp} > 0u) printf(",");`,
    ];
    if (elemDesc.isZst) {
      lines.push(`  printf("void");`);
    } else {
      lines.push(...emitStructuredValueInline(ctx, `((${cConstPtr(elemDesc.cTypeName)})${vTmp}.data)[${iTmp}]`, ty.elem, depth + 1).map((l) => `  ${l}`));
    }
    lines.push(`} printf("]"); }`);
    return lines;
  }

  if (ty.kind === "TypeRef") {
    if (ty.ctor === "gc" && ty.params.includes("weak")) return [`printf("gc_weak");`];
    if (ty.ctor === "handle") return [ty.params.includes("own") ? `printf("handle_own");` : `printf("handle_weak");`];
    if (ty.ctor === "borrow") return [`printf("borrow");`];
    if (ty.ctor === "arena") return [`printf("arena_ref");`];
    if (ty.ctor === "heap" || ty.ctor === "gc") {
      const inner = ctx.substType(ty.inner);
      if (inner.kind === "TypeDyn") return [`printf("${ty.ctor}_dyn");`];
      if (inner.kind === "TypeFn") return [`printf("${ty.ctor}_fn");`];
      const innerDesc = ctx.lowerLayout(inner);
      const pTmp = `__sp_${depth}_${ctx.nextTmp("rf")}`;
      return [
        `{ ${cConstPtr(innerDesc.cTypeName)} ${pTmp} = (${cConstPtr(innerDesc.cTypeName)})(${varExpr}); if (${pTmp} == NULL) printf("null"); else { printf("${ty.ctor}(");`,
        ...(innerDesc.isZst ? [`printf("void");`] : emitStructuredValueInline(ctx, `(*${pTmp})`, inner, depth + 1)),
        `printf(")"); } }`,
      ];
    }
  }
  if (ty.kind === "TypeFn") return [`printf("fn");`];
  if (ty.kind === "TypeDyn") return [`printf("dyn");`];
  return [`printf("opaque:${ty.kind}");`];
}

function emitSingleFnEntry(ctx: C99CodegenCtx, fnName: string, structuredValues = false): void {
  const inst = ctx.mono.fns.find((f) => f.decl.name === fnName && f.ownerTypeKey === null && f.typeArgs.length === 0);
  if (inst === undefined) {
    throw new C99CodegenError("ENTRY_FN_NOT_FOUND", `未找到目标入口函数 \`${fnName}\``);
  }
  const sig = ctx.lowerFnSignature(inst);
  const lines: string[] = [
    ...emitGoldenSinkHelperLines(),
    `int main(void) {`,
    ...emitDomainBootstrapLines(ctx, `${ctx.headKey}::${fnName}`),
  ];
  const valPrefix = structuredValues ? `  printf("@@DIFF_VAL ");\n` : "";
  if (sig.ret.isVoid) {
    lines.push(`  ${inst.mangledName}();`);
    if (structuredValues) lines.push(`  printf("@@DIFF_VAL void\\n");`);
  } else if (sig.ret.isResult) {
    lines.push(`  ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
    if (structuredValues) {
      lines.push(`  printf("@@DIFF_VAL ");`);
      const resTy: TypeExpr = { kind: "TypeResult", ok: inst.decl.ret!.type, error: inst.decl.ret!.error!, span: inst.decl.span };
      lines.push(...emitStructuredValueInline(ctx, "__rv", resTy).map((l) => `  ${l}`));
      lines.push(`  printf("\\n");`);
      const df = ensureDropFn(ctx, resTy);
      if (df !== null) lines.push(`  ${df}(&__rv);`);
    } else {
      lines.push(`  if (${emitResultIsOkExpr("__rv")}) {`);
      if (inst.decl.ret !== null && !ctx.isVoidOrNever(inst.decl.ret.type)) {
        const okTy = ctx.substType(inst.decl.ret.type);
        const okDesc = ctx.lowerLayout(okTy);
        lines.push(`    ${okDesc.cTypeName} __ok = ${emitResultExtractOkExpr("__rv", sig.ret.layout!)};`);
        lines.push(...emitPrintValueLines(ctx, "__ok", okTy).map((l) => `  ${l}`));
        const df = ensureDropFn(ctx, okTy);
        if (df !== null) lines.push(`    ${df}(&__ok);`);
      } else {
        lines.push(`    printf("ok\\n");`);
      }
      lines.push(`  } else {`);
      lines.push(`    jn_error_t __er = ${emitResultExtractErrExpr("__rv", sig.ret.layout!)};`);
      lines.push(`    jn_str_t __ef = __jn_err_format(__er);`);
      lines.push(`    printf("err(%.*s)\\n", (int)jn_str_len(__ef), (const char*)__ef.ptr);`);
      lines.push(`    __jn_str_release(__ef); __jn_err_drop(__er);`);
      lines.push(`  }`);
    }
  } else {
    const retTy = ctx.substType(inst.decl.ret!.type);
    lines.push(`  ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
    if (structuredValues) {
      lines.push(`${valPrefix.trimEnd()}`);
      lines.push(...emitStructuredValueInline(ctx, "__rv", retTy).map((l) => `  ${l}`));
      lines.push(`  printf("\\n");`);
    } else {
      lines.push(...emitPrintValueLines(ctx, "__rv", retTy));
    }
    const df = ensureDropFn(ctx, retTy);
    if (df !== null) lines.push(`  ${df}(&__rv);`);
  }
  lines.push(...emitDomainTeardownMainLines(`${fnName}:domain_end`));
  lines.push(...emitAuditCheckSnippet(fnName));
  lines.push(`  return 0;`, `}`);
  ctx.bufEntry.push(lines.join("\n"));
}

function emitAllFnsEntry(ctx: C99CodegenCtx, structuredValues = false): void {
  const fns = ctx.mono.fns.filter((f) => f.ownerTypeKey === null && f.typeArgs.length === 0 && f.decl.params.length === 0);
  const lines: string[] = [
    ...emitGoldenSinkHelperLines(),
    `int main(void) {`,
    ...emitDomainBootstrapLines(ctx, ctx.headKey),
    `  int __pass = 0, __fail = 0;`,
  ];
  for (const inst of fns) {
    const sig = ctx.lowerFnSignature(inst);
    lines.push(
      `  {`,
      `    jmp_buf __tbuf;`,
      ...(structuredValues ? [] : [`    printf("${inst.decl.name} => ");`, `    fflush(stdout);`]),
      `    __jn_test_trap_begin(&__tbuf);`,
      `    if (setjmp(__tbuf) == 0) {`,
    );
    if (sig.ret.isVoid) {
      lines.push(
        structuredValues
          ? `      ${inst.mangledName}(); printf("@@DIFF_FN ${inst.decl.name} => ok void\\n");`
          : `      ${inst.mangledName}(); printf("void\\n");`,
      );
    } else if (sig.ret.isResult) {
      lines.push(`      ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
      if (structuredValues) {
        const resTy: TypeExpr = { kind: "TypeResult", ok: inst.decl.ret!.type, error: inst.decl.ret!.error!, span: inst.decl.span };
        lines.push(`      printf("@@DIFF_FN ${inst.decl.name} => ok ");`);
        lines.push(...emitStructuredValueInline(ctx, "__rv", resTy).map((l) => `      ${l}`));
        lines.push(`      printf("\\n");`);
        const df = ensureDropFn(ctx, resTy);
        if (df !== null) lines.push(`      ${df}(&__rv);`);
      } else {
        lines.push(`      if (${emitResultIsOkExpr("__rv")}) {`);
        if (inst.decl.ret !== null && !ctx.isVoidOrNever(inst.decl.ret.type)) {
          const okTy = ctx.substType(inst.decl.ret.type);
          const okDesc = ctx.lowerLayout(okTy);
          lines.push(`        ${okDesc.cTypeName} __ok = ${emitResultExtractOkExpr("__rv", sig.ret.layout!)};`);
          lines.push(...emitPrintValueLines(ctx, "__ok", okTy).map((l) => `      ${l}`));
          const df = ensureDropFn(ctx, okTy);
          if (df !== null) lines.push(`        ${df}(&__ok);`);
        } else {
          lines.push(`        printf("ok\\n");`);
        }
        lines.push(`      } else { jn_error_t __er = ${emitResultExtractErrExpr("__rv", sig.ret.layout!)}; jn_str_t __ef = __jn_err_format(__er); printf("err(%.*s)\\n", (int)jn_str_len(__ef), (const char*)__ef.ptr); __jn_str_release(__ef); __jn_err_drop(__er); }`);
      }
    } else {
      const retTy = ctx.substType(inst.decl.ret!.type);
      lines.push(`      ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
      if (structuredValues) {
        lines.push(`      printf("@@DIFF_FN ${inst.decl.name} => ok ");`);
        lines.push(...emitStructuredValueInline(ctx, "__rv", retTy).map((l) => `      ${l}`));
        lines.push(`      printf("\\n");`);
      } else {
        lines.push(...emitPrintValueLines(ctx, "__rv", retTy).map((l) => `    ${l}`));
      }
      const df = ensureDropFn(ctx, retTy);
      if (df !== null) lines.push(`      ${df}(&__rv);`);
    }
    lines.push(
      ...emitTestCaseDomainTeardownLines(`${inst.decl.name}:domain_end`),
      `      __jn_test_trap_end();`,
      `      __pass += 1;`,
      `    } else {`,
      `      __jn_test_trap_end();`,
      `      const char* __fc = __jn_fault_code_name(__jn_current_domain()->last_fault.code);`,
      structuredValues
        ? `      printf("@@DIFF_FN ${inst.decl.name} => fault %s\\n", __fc);`
        : `      printf("fault(%s)\\n", __fc);`,
      `      __fail += 1;`,
      `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
      `      { jn_gc_domain_end_report_t __er; __jn_gc_domain_teardown("all_fns:fault_teardown", &__er); }`,
      `#else`,
      `#if JENNY_RT_ENABLE_HANDLE`,
      `      __jn_handle_table_destroy("all_fns:fault_teardown");`,
      `      __jn_handle_table_release_meta();`,
      `#endif`,
      `#if JENNY_RT_ENABLE_ARENA`,
      `      __jn_arena_domain_teardown("all_fns:fault_teardown");`,
      `#endif`,
      `#endif`,
      `#if JENNY_RT_ENABLE_FRAME_STACK`,
      `      __jn_stack_domain_teardown();`,
      `#endif`,
      `    }`,
      ...emitTestCaseDomainReopenLines(ctx),
      `  }`,
    );
  }
  lines.push(
    `#if JENNY_RT_GOLDEN_STREAM`,
    `  __jn_golden_end();`,
    `  if (__jn_golden_fp != NULL) { fclose(__jn_golden_fp); __jn_golden_fp = NULL; }`,
    `#endif`,
    `  printf("SUMMARY pass=%d fail=%d total=%d\\n", __pass, __fail, __pass + __fail);`,
    ...emitAuditCheckSnippet("all_fns"),
    `  return __fail == 0 ? 0 : 1;`,
    `}`,
  );
  ctx.bufEntry.push(lines.join("\n"));
}

/** 发射 `.jni` 蓝图 `jenny_test` 驱动（用户决策 Q1=A：默认 entryOnly=true 仅收集入口模块蓝图测试，显式 entryOnly=false 收集全依赖并按 AST 身份去重） */
function emitBlueprintTestsEntry(ctx: C99CodegenCtx): void {
  const cases: { readonly kind: "assert"; readonly node: BlueprintAssert; readonly name: string }[] = [];
  const blocks: { readonly kind: "block"; readonly node: BlueprintTestBlock; readonly name: string }[] = [];

  const entryOnly = ctx.entryMode.kind === "tests" && ctx.entryMode.entryOnly !== false;
  const targetBlueprints = entryOnly
    ? (ctx.input.entryBlueprintFiles ?? ctx.input.blueprintFiles ?? [])
    : (ctx.input.blueprintFiles ?? []);
  const seenNodes = new Set<object>();
  for (const bp of targetBlueprints) {
    for (const it of bp.items) {
      if (it.kind === "BlueprintAssert" || it.kind === "BlueprintTestBlock") {
        if (seenNodes.has(it)) continue;
        seenNodes.add(it);
      }
      if (it.kind === "BlueprintAssert") {
        const idx = cases.length + blocks.length;
        cases.push({ kind: "assert", node: it, name: `assert#${idx + 1}@L${it.span.startLine}` });
      } else if (it.kind === "BlueprintTestBlock") {
        blocks.push({ kind: "block", node: it, name: unquoteJennyString(it.desc) });
      }
    }
  }

  const allCases: ({ readonly kind: "assert"; readonly node: BlueprintAssert; readonly name: string } | { readonly kind: "block"; readonly node: BlueprintTestBlock; readonly name: string })[] = [
    ...cases,
    ...blocks,
  ];

  const entryUnitBuf = ctx.getUnitBuf("__entry__");
  const runnerCalls: string[] = [];
  allCases.forEach((tc, idx) => {
    const fnName = `__jn_test_case_${idx}`;
    ctx.generatedTests.push({
      index: idx,
      name: tc.name,
      kind: tc.kind === "block" ? "test_block" : "assert",
      cFnName: fnName,
      site: `${tc.node.span.file}:${tc.node.span.startLine}`,
    });
    entryUnitBuf.privateFwdDecls.push(`static bool ${fnName}(const char** out_fail);`);

    const voidRetAbi: CReturnAbi = {
      isVoid: false,
      isResult: false,
      cReturnType: "bool",
      layout: ctx.lowerLayout({ kind: "TypeName", path: ["bool"], segArgs: [[]], span: tc.node.span }),
    };
    const gcShadowPlan = lookupFnShadowPlan(ctx, tc.node, null);
    const activeGcGuardSites = buildActiveGcGuardMap(ctx, tc.node, null);
    const usesFrameStackMark = tc.kind === "block" ? subtreeContainsNewStack(tc.node.body) : subtreeContainsNewStack(tc.node.expr);
    const fnState: ActiveFnState = {
      fnName,
      mangledName: fnName,
      modKey: "__entry__",
      decl: null,
      implDecl: null,
      selfType: null,
      typeEnv: new Map(),
      retAbi: voidRetAbi,
      retSpec: null,
      isTestFn: true,
      cleanupPlan: null,
      gcShadowPlan,
      gcShadowIndex: compileShadowPlanIndex(gcShadowPlan),
      gcCompRootBySlotId: new Map(),
      gcCompRootFieldNames: [],
      tempShadowCleanups: [],
      emittedExprVals: new Map(),
      duplicateEmittedExprs: [],
      externalExprDepth: 0,
      activeGcGuardSites,
      rcheckRoots: new Map(),
      usesFrameStackMark,
      frameStructName: `__jn_fr_${fnName}_t`,
      frameCleanupFnName: `__jn_cln_${fnName}`,
      frameSlots: [],
      scopeStack: [new Map()],
      loopStack: [],
      catchStack: [],
      oldSnapshots: new Map(),
      uncheckSeqs: new Set(),
      bodyLines: [],
      indent: 1,
      usesCleanupFrame: false,
    };

    const prevFn = ctx.activeFn;
    ctx.activeFn = fnState;
    try {
      if (fnState.usesFrameStackMark) {
        const fsmSlot = ctx.allocCustomFrameSlot("fsm", "uintptr_t", "__jn_stack_mark_drop", false);
        ctx.emitLine(`${fsmSlot.accessExpr} = __jn_stack_save(); ${fsmSlot.aliveFlagExpr} = true;`);
      }
      ctx.emitLine(`*out_fail = NULL;`);
      if (tc.kind === "block") {
        emitBlock(ctx, tc.node.body, undefined, true);
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
        ctx.emitLine(`return true;`);
      } else {
        const a = tc.node;
        if (a.errorType !== null) {
          // expr => err(E) 或 expr => err(E.V)
          const got = emitExpr(ctx, a.expr);
          const gDesc = ctx.lowerLayout(got.ty);
          ctx.emitLine(`if (${emitResultIsOkExpr(got.expr)}) {`);
          fnState.indent += 1;
          ctx.emitLine(`*out_fail = "expected err, got ok";`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return false;`);
          fnState.indent -= 1;
          ctx.emitLine(`}`);
          const errV = ctx.nextTmp("__terr_");
          ctx.emitLine(`jn_error_t ${errV} = ${emitResultExtractErrExpr(got.expr, gDesc)};`);
          const p = a.errorType.path;
          let cond = "true";
          if (p.length >= 2) {
            const vName = p[p.length - 1]!;
            const oShort = p[p.length - 2]!;
            const meta = ctx.errorMetaByName.get(`${oShort}.${vName}`);
            if (meta !== undefined) cond = `(${errV}.code == 0x${meta.code.toString(16).padStart(16, "0")}ULL)`;
          } else if (p.length === 1) {
            const codes = ctx.errorCodeSetByOwner.get(p[0]!);
            if (codes !== undefined && codes.length > 0) {
              cond = codes.map((c) => `(${errV}.code == 0x${c.toString(16).padStart(16, "0")}ULL)`).join(" || ");
            }
          }
          ctx.emitLine(`bool __matched = (${cond});`);
          ctx.emitLine(`if (!__matched) { *out_fail = "error variant mismatch"; }`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return __matched;`);
        } else if (a.expected !== null) {
          // expr => expected（若 expr 返回 T ! E，先断言 is_ok 再比 ok 载荷）
          const got = emitExpr(ctx, a.expr);
          let actualExpr = got.expr;
          let actualTy = got.ty;
          if (got.ty.kind === "TypeResult") {
            const gDesc = ctx.lowerLayout(got.ty);
            ctx.emitLine(`if (!${emitResultIsOkExpr(got.expr)}) {`);
            fnState.indent += 1;
            ctx.emitLine(`*out_fail = "expected ok, got err";`);
            emitScopeExitDrops(ctx, 0);
            ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
            ctx.emitLine(`return false;`);
            fnState.indent -= 1;
            ctx.emitLine(`}`);
            actualTy = ctx.substType(got.ty.ok);
            const okD = ctx.lowerLayout(actualTy);
            const okTmp = ctx.nextTmp("__tok_");
            ctx.emitLine(`${okD.cTypeName} ${okTmp} = ${emitResultExtractOkExpr(got.expr, gDesc)};`);
            actualExpr = okTmp;
          }
          const exp = emitExpr(ctx, a.expected, actualTy);
          const eqFn = ensureEqFn(ctx, actualTy);
          const d = ctx.lowerLayout(actualTy);
          const lv = ctx.nextTmp("__tl_");
          const rv = ctx.nextTmp("__tr_");
          ctx.emitLine(`${d.cTypeName} ${lv} = ${actualExpr}; ${d.cTypeName} ${rv} = ${exp.expr};`);
          ctx.emitLine(`bool __eq = ${eqFn}(&${lv}, &${rv});`);
          ctx.emitLine(`if (!__eq) { *out_fail = "assertion value mismatch"; }`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return __eq;`);
        }
      }
    } finally {
      ctx.activeFn = prevFn;
    }

    finalizeFunctionDef(ctx, `static bool ${fnName}(const char** out_fail)`, fnState);

    const nameLit = cStringLiteral(tc.name);
    runnerCalls.push(
      `  {`,
      `    jmp_buf __tbuf;`,
      `    const char* __fail_msg = NULL;`,
      `#if JENNY_RT_AUDIT_ALLOC`,
      `    size_t __before_allocs = __jn_audit_live_allocs();`,
      `#endif`,
      `    __jn_test_trap_begin(&__tbuf);`,
      `    if (setjmp(__tbuf) == 0) {`,
      `      bool __ok = ${fnName}(&__fail_msg);`,
      ...emitTestCaseDomainTeardownLines(`test:${tc.name}:domain_end`),
      `      __jn_test_trap_end();`,
      `#if JENNY_RT_AUDIT_ALLOC`,
      `      size_t __after_allocs = __jn_audit_live_allocs();`,
      `      if (__ok && __after_allocs != __before_allocs) {`,
      `        __ok = false; __fail_msg = "memory leak detected"; __jn_audit_dump_leaks();`,
      `      }`,
      `#endif`,
      `      if (__ok) { __pass += 1; printf("PASS %s\\n", ${nameLit}); }`,
      `      else { __fail += 1; printf("FAIL %s %s\\n", ${nameLit}, __fail_msg != NULL ? __fail_msg : "failed"); }`,
      `    } else {`,
      `      __jn_test_trap_end();`,
      `      const char* __fc = __jn_fault_code_name(__jn_current_domain()->last_fault.code);`,
      `      __fail += 1;`,
      `      printf("FAIL %s fault(%s)\\n", ${nameLit}, __fc);`,
      `#if JENNY_RT_GC_MODE >= JN_GC_MODE_RC_ONLY_RELEASE`,
      `      { jn_gc_domain_end_report_t __er; __jn_gc_domain_teardown("test:fault_teardown", &__er); }`,
      `#else`,
      `#if JENNY_RT_ENABLE_HANDLE`,
      `      __jn_handle_table_destroy("test:fault_teardown");`,
      `      __jn_handle_table_release_meta();`,
      `#endif`,
      `#if JENNY_RT_ENABLE_ARENA`,
      `      __jn_arena_domain_teardown("test:fault_teardown");`,
      `#endif`,
      `#endif`,
      `#if JENNY_RT_ENABLE_FRAME_STACK`,
      `      __jn_stack_domain_teardown();`,
      `#endif`,
      `    }`,
      ...emitTestCaseDomainReopenLines(ctx),
      `  }`,
    );
  });

  const mainLines: string[] = [
    ...emitGoldenSinkHelperLines(),
    `int main(void) {`,
    ...emitDomainBootstrapLines(ctx, ctx.headKey),
    `  int __pass = 0, __fail = 0;`,
    ...runnerCalls,
    `#if JENNY_RT_GOLDEN_STREAM`,
    `  __jn_golden_end();`,
    `  if (__jn_golden_fp != NULL) { fclose(__jn_golden_fp); __jn_golden_fp = NULL; }`,
    `#endif`,
    `  printf("SUMMARY pass=%d fail=%d total=%d\\n", __pass, __fail, __pass + __fail);`,
    ...emitAuditCheckSnippet("tests"),
    `  return __fail == 0 ? 0 : 1;`,
    `}`,
  ];
  ctx.bufEntry.push(mainLines.join("\n"));
}
