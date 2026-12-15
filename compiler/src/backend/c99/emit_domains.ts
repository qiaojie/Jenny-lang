// ============================================================================
// backend/c99/emit_domains —— 四类高级同步存储域代码生成（RT-05 / RT-06 / RT-07 / RT-08 入口）
//
// 覆盖：
//   - RT-05：new stack [n]T { fill: v } -> mut []T（函数级 + 循环级两级水位回拨，对齐参考规范 10 §3/§4）
//   - RT-06：BumpArena / arena T / arena(mut) T / arena []T / arena str 安全轨与 @safe 直访
//            （唯一消费 core/arena_access.ts 与 core/safe_scope.ts）
//   - RT-07：handle(own) T / handle T / borrow T / borrow(mut) T / rcheck 四标签守卫与写前断言
//   - RT-08：new gc T / new gc fn[...] / gc(weak) / gc 方法分发
//
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7（零 verify/、backend/js/、runtime/ 导入）。
// ============================================================================

import {
  isArenaSliceType,
  isArenaStrType,
  type ArenaGetRole,
  type ArenaRefType,
  type MatchedArenaBorrowCall,
} from "../../core/arena_access.ts";
import {
  NON_CHILD_KEYS,
  type Block,
  type ClosureExpr,
  type Expr,
  type NewExpr,
  type TypeExpr,
} from "../../core/ast.ts";
import { findInnermostSafeScope } from "../../core/safe_scope.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { sanitizeCIdent } from "../lower/index.ts";
import { cStringLiteral, C99CodegenCtx } from "./context.ts";
import {
  emitNullableNullExpr,
  emitNullableWrapExpr,
  emitResultErrExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDropFn,
  lookupErrorVariantMeta,
} from "./emit_decl.ts";
import { emitScopeExitDrops } from "./emit_common.ts";
import {
  emitGcSafepointAuditForNode,
  ensureGcTypeIdx,
  typeMayContainStrongGc,
} from "./emit_gc.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

export interface DomainEmittedVal {
  readonly expr: string;
  readonly ty: TypeExpr;
  readonly tempAliveFlag: string | null;
  readonly addrExpr: string | null;
  readonly sourceLocalAliveFlag: string | null;
}

export interface DomainExprBridge {
  readonly evalExpr: (ctx: C99CodegenCtx, e: Expr, expectedTy?: TypeExpr) => DomainEmittedVal;
  readonly consumeOwn: (ctx: C99CodegenCtx, val: DomainEmittedVal) => string;
  readonly ownTemp: (ctx: C99CodegenCtx, expr: string, ty: TypeExpr, hint: string) => DomainEmittedVal;
  readonly emitClosure: (
    ctx: C99CodegenCtx,
    e: ClosureExpr,
    mode: "stack" | "heap" | "gc",
    outerTy?: TypeExpr,
  ) => DomainEmittedVal;
  readonly exprTypeOf: (ctx: C99CodegenCtx, e: Expr, fallback?: TypeExpr) => TypeExpr;
  readonly wrapDynPtr?: (
    ctx: C99CodegenCtx,
    traitName: string,
    concreteTy: TypeExpr,
    ptrExpr: string,
    span: SourceSpan,
  ) => string;
}

/** 静态扫描 AST 子树是否包含 new stack 表达式（严格供函数级与循环级两级水位判定，不跨闭包边界） */
export function subtreeContainsNewStack(node: unknown): boolean {
  if (node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) {
    for (const it of node) {
      if (subtreeContainsNewStack(it)) return true;
    }
    return false;
  }
  const rec = node as Record<string, unknown>;
  if (rec.kind === "ClosureExpr") return false;
  if (rec.kind === "NewExpr") {
    const head = rec.head as { readonly ctor?: string } | undefined;
    if (head?.ctor === "stack") return true;
  }
  for (const [k, v] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    if (subtreeContainsNewStack(v)) return true;
  }
  return false;
}

/** 判断类型是否内部可达 BumpArena（供 __jn_handle_set_gc_info 第 7 步防御保留判定） */
export function typeReachesArena(ctx: C99CodegenCtx, rawTy: TypeExpr, seen = new Set<string>()): boolean {
  const ty = ctx.substType(rawTy);
  switch (ty.kind) {
    case "TypeName": {
      const n = nomName(ty);
      if (n === "BumpArena") return true;
      if (seen.has(n)) return false;
      seen.add(n);
      const st = ctx.structs.get(n);
      if (st !== undefined) {
        return st.members.some((m) => m.kind === "FieldDecl" && typeReachesArena(ctx, m.type, seen));
      }
      const en = ctx.enums.get(n);
      if (en !== undefined) {
        return en.variants.some(
          (v) =>
            (v.tuplePayload?.some((t) => typeReachesArena(ctx, t, seen)) ?? false) ||
            (v.recordPayload?.some((f) => typeReachesArena(ctx, f.type, seen)) ?? false),
        );
      }
      for (const seg of ty.segArgs) {
        for (const a of seg) {
          if (a.kind !== "TypeConstArg" && typeReachesArena(ctx, a, seen)) return true;
        }
      }
      return false;
    }
    case "TypeRef":
      if (ty.ctor === "arena") return true;
      return typeReachesArena(ctx, ty.inner, seen);
    case "TypeNullable":
      return typeReachesArena(ctx, ty.inner, seen);
    case "TypeArray":
    case "TypeSlice":
      return typeReachesArena(ctx, ty.elem, seen);
    case "TypeTuple":
      return ty.items.some((x) => typeReachesArena(ctx, x, seen));
    case "TypeResult":
      return typeReachesArena(ctx, ty.ok, seen);
    default:
      return false;
  }
}

/** 查询最内层 @safe("reason") 站点与理由（唯一消费 core/safe_scope.ts，零 verify/ 依赖） */
export function lookupSafeSiteAndReason(
  ctx: C99CodegenCtx,
  span: SourceSpan,
): { readonly safeSiteLit: string; readonly safeReasonLit: string } {
  const scopes = ctx.safeScopesByFile.get(span.file) ?? [];
  const hit = findInnermostSafeScope(scopes, span);
  if (hit === null) {
    return { safeSiteLit: "NULL", safeReasonLit: "NULL" };
  }
  const fileShort = hit.attrSpan.file === "" ? "<jenny>" : hit.attrSpan.file.replace(/.*[/\\]/, "");
  return {
    safeSiteLit: cStringLiteral(`${fileShort}:${hit.attrSpan.startLine}:${hit.attrSpan.startCol}`),
    safeReasonLit: cStringLiteral(hit.reason),
  };
}

// ============================================================================
// 1. RT-05：new stack [n]T { fill: v } -> mut []T
// ============================================================================

export function emitNewStackExpr(
  ctx: C99CodegenCtx,
  e: NewExpr,
  bridge: DomainExprBridge,
): DomainEmittedVal {
  const fn = ctx.activeFn!;
  // 激活函数级水位（函数入口 __jn_stack_save + 全退出/故障拆栈 __jn_stack_restore）
  fn.usesFrameStackMark = true;
  fn.usesCleanupFrame = true;

  const site = ctx.siteLit(e.span);
  const resTy = bridge.exprTypeOf(ctx, e);
  if (e.operand.kind !== "ConstructExpr" || e.operand.head.kind !== "ArrayHead") {
    throw new C99CodegenError("STACK_ALLOC_BAD_FORM", `new stack 仅支持 [n]T { fill: v } 或 [n]T { ... } 构造形态`, e.span);
  }
  const cExpr = e.operand;
  const arrHead = e.operand.head;
  const elemTy = ctx.substType(arrHead.elem);
  const elemDesc = ctx.lowerLayout(elemTy);
  const countVal = bridge.evalExpr(ctx, arrHead.len);
  const cntVar = ctx.nextTmp("__stlen_");
  ctx.emitLine(`int64_t ${cntVar} = (int64_t)(${countVal.expr});`);

  const elemSize = elemDesc.isZst ? 0 : elemDesc.cSize;
  const elemAlign = Math.max(elemDesc.align, 1);
  const ptrVar = ctx.nextTmp("__stptr_");
  ctx.emitLine(`void* ${ptrVar} = __jn_stack_alloc(${cntVar}, (size_t)${elemSize}u, (size_t)${elemAlign}u, ${site});`);

  const elemDrop = ensureDropFn(ctx, elemTy);
  let dropSlotStruct: string | null = null;
  let dropSlotAccess: string | null = null;
  let dropSlotAlive: string | null = null;
  if (elemDrop !== null) {
    // 为非平凡元素栈切片注册逆序析构槽：保证构造中途 ?/故障回滚及词法退出先析构元素、后恢复栈水位
    const slug = sanitizeCIdent(elemDesc.cTypeName);
    dropSlotStruct = `__jn_stkdrop_${slug}_t`;
    const dropFnName = `__jn_stkdrop_fn_${slug}`;
    const ubuf = ctx.getUnitBuf(ctx.activeUnitKey);
    const guardKey = `stkdrop:${ctx.activeUnitKey}:${slug}`;
    if (!ctx.emittedDropFns.has(guardKey)) {
      ctx.emittedDropFns.set(guardKey, dropFnName);
      ubuf.typedefs.push(`typedef struct ${dropSlotStruct} { void* data; intptr_t init_len; } ${dropSlotStruct};`);
      const dLines: string[] = [
        `static void ${dropFnName}(${dropSlotStruct}* __s) {`,
        `  if (__s == NULL || __s->init_len <= 0) return;`,
        `  for (intptr_t __i = __s->init_len - 1; __i >= 0; __i--) {`,
      ];
      if (elemDesc.isZst) {
        dLines.push(`    ${elemDesc.cTypeName} __z = { 0u }; ${elemDrop}(&__z);`);
      } else {
        dLines.push(`    ${elemDrop}(&((${elemDesc.cTypeName}*)__s->data)[__i]);`);
      }
      dLines.push(`  }`, `  __s->init_len = 0;`, `}`);
      ubuf.helpers.push(dLines.join("\n"));
    }
    const slot = ctx.allocCustomFrameSlot("stdrop", dropSlotStruct, dropFnName, false);
    ctx.emitLine(`${slot.accessExpr}.data = ${ptrVar}; ${slot.accessExpr}.init_len = 0; ${slot.aliveFlagExpr} = true;`);
    dropSlotAccess = slot.accessExpr;
    dropSlotAlive = slot.aliveFlagExpr;
  }

  if (cExpr.init.kind === "FillInit") {
    const idxVar = ctx.nextTmp("__sti_");
    if (elemDrop !== null) {
      // 非平凡 fill：每次迭代求值/克隆并递增加入 init_len（中途故障/错误精确逆序回滚）
      ctx.emitLine(`for (int64_t ${idxVar} = 0; ${idxVar} < ${cntVar}; ${idxVar}++) {`);
      fn.indent += 1;
      const fv = bridge.evalExpr(ctx, cExpr.init.value, elemTy);
      const owned = bridge.consumeOwn(ctx, fv);
      if (!elemDesc.isZst) {
        ctx.emitLine(`((${elemDesc.cTypeName}*)${ptrVar})[${idxVar}] = ${owned};`);
      }
      ctx.emitLine(`${dropSlotAccess!}.init_len = (intptr_t)(${idxVar} + 1);`);
      fn.indent -= 1;
      ctx.emitLine(`}`);
    } else {
      const fv = bridge.evalExpr(ctx, cExpr.init.value, elemTy);
      const fvVar = ctx.nextTmp("__stfill_");
      ctx.emitLine(`${elemDesc.cTypeName} ${fvVar} = ${fv.expr};`);
      if (!elemDesc.isZst) {
        ctx.emitLine(`for (int64_t ${idxVar} = 0; ${idxVar} < ${cntVar}; ${idxVar}++) { ((${elemDesc.cTypeName}*)${ptrVar})[${idxVar}] = ${fvVar}; }`);
      }
    }
  } else if (cExpr.init.kind === "PosInits") {
    cExpr.init.items.forEach((it, i) => {
      const ev = bridge.evalExpr(ctx, it, elemTy);
      const owned = bridge.consumeOwn(ctx, ev);
      if (!elemDesc.isZst) {
        ctx.emitLine(`((${elemDesc.cTypeName}*)${ptrVar})[${i}] = ${owned};`);
      }
      if (dropSlotAccess !== null) {
        ctx.emitLine(`${dropSlotAccess}.init_len = (intptr_t)${i + 1};`);
      }
    });
  } else {
    throw new C99CodegenError("STACK_ALLOC_BAD_FORM", `new stack 不支持的初始化形态：${cExpr.init.kind}`, e.span);
  }

  void dropSlotAlive;
  const slVar = ctx.nextTmp("__stsl_");
  ctx.emitLine(`jn_slice_t ${slVar} = { ${ptrVar}, (uintptr_t)${cntVar} };`);
  return {
    expr: slVar,
    ty: resTy,
    tempAliveFlag: null,
    addrExpr: `&${slVar}`,
    sourceLocalAliveFlag: null,
  };
}

// ============================================================================
// 2. RT-07：new handle / new handle(own)
// ============================================================================

export function emitNewHandleExpr(
  ctx: C99CodegenCtx,
  e: NewExpr,
  bridge: DomainExprBridge,
): DomainEmittedVal {
  const site = ctx.siteLit(e.span);
  const resTy = bridge.exprTypeOf(ctx, e);
  const inner = bridge.evalExpr(ctx, e.operand);
  const innerTy = ctx.substType(inner.ty);
  const innerDesc = ctx.lowerLayout(innerTy);
  const owned = bridge.consumeOwn(ctx, inner);

  let dropWrapName = "NULL";
  const innerDrop = ensureDropFn(ctx, innerTy);
  if (innerDrop !== null) {
    const slug = sanitizeCIdent(innerDesc.cTypeName);
    const wrapKey = `hdrop:${slug}`;
    const existing = ctx.emittedDropFns.get(wrapKey);
    if (existing !== undefined) {
      dropWrapName = existing;
    } else {
      dropWrapName = `__jn_hdrop_${slug}`;
      ctx.emittedDropFns.set(wrapKey, dropWrapName);
      ctx.bufCommonExterns.push(`extern void ${dropWrapName}(void* __raw);`);
      ctx.bufHelpers.push(
        `void ${dropWrapName}(void* __raw) { if (__raw != NULL) ${innerDrop}((${innerDesc.cTypeName}*)__raw); }`,
      );
    }
  }

  const tid = Number(ctx.computeTypeId(innerTy) & 0xffffffffn);
  const ptrVar = ctx.nextTmp("__hptr_");
  const hVar = ctx.nextTmp("__hnd_");
  ctx.emitLine(`void* ${ptrVar} = NULL;`);
  ctx.emitLine(
    `jn_handle_t ${hVar} = __jn_handle_new((size_t)${innerDesc.isZst ? 0 : innerDesc.cSize}u, (size_t)${Math.max(innerDesc.align, 1)}u, (uint32_t)${tid}u, ${dropWrapName}, &${ptrVar}, ${site});`,
  );
  if (!innerDesc.isZst) {
    ctx.emitLine(`*(${innerDesc.cTypeName}*)${ptrVar} = ${owned};`);
  }

  // RT-07 <-> RT-08 协同（第 5 类句柄表复合根 + B3 K7 逐字段续做）
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE >= 1 && ctx.loweredGc !== null) {
    const lowerPayloadIdx = ctx.loweredGc.handlePayloadTypeIdx.get(e) ?? 0;
    const mayGc = lowerPayloadIdx > 0 || typeMayContainStrongGc(ctx, innerTy);
    const reachesArena = typeReachesArena(ctx, innerTy);
    if (mayGc || reachesArena) {
      const cTypeIdx = mayGc ? ensureGcTypeIdx(ctx, innerTy, e.span) : 0;
      const ent = ctx.gcTypeEntries[cTypeIdx];
      ctx.emitLine(
        `__jn_handle_set_gc_info(${hVar}, (uint16_t)${cTypeIdx}u, ${cStringLiteral(ctx.serializeTypeKey(innerTy))}, ${reachesArena ? "true" : "false"});`,
      );
      if (ent !== undefined && ent.teardownFieldCount > 0 && ent.teardownFieldFnName !== null) {
        ctx.emitLine(
          `__jn_handle_set_field_dropper(${hVar}, ${ent.teardownFieldCount}u, ${ent.teardownFieldFnName});`,
        );
      }
    }
  }

  return bridge.ownTemp(ctx, hVar, resTy, "hnd");
}

/** 发射 `new arena(a) expr` / `new arena(a, mut) expr`（RT-06 单对象域内分配） */
export function emitNewArenaExpr(
  ctx: C99CodegenCtx,
  e: NewExpr,
  bridge: DomainExprBridge,
): DomainEmittedVal {
  const resTy = bridge.exprTypeOf(ctx, e);
  const arenaName = e.head.arena;
  if (arenaName === null) {
    throw new C99CodegenError("ARENA_NEW_MISSING_BINDING", `new arena 缺少 BumpArena 绑定名`, e.span);
  }
  const loc = ctx.lookupLocal(arenaName);
  if (loc === null) {
    throw new C99CodegenError("ARENA_NEW_BINDING_NOT_FOUND", `找不到 BumpArena 绑定 \`${arenaName}\``, e.span);
  }
  const aPtr = loc.passKind === "value" ? `&(${loc.accessExpr})` : loc.accessExpr;
  // 先求值内层操作数（中途故障不留脏偏移），再向 BumpArena 申请槽位
  const inner = bridge.evalExpr(ctx, e.operand);
  const innerDesc = ctx.lowerLayout(inner.ty);
  const refVar = ctx.nextTmp("__anew_");
  ctx.emitLine(
    `jn_arena_ref_t ${refVar} = __jn_arena_alloc_obj(${aPtr}, (size_t)${innerDesc.isZst ? 0 : innerDesc.cSize}u, (size_t)${Math.max(innerDesc.align, 1)}u, ${ctx.siteLit(e.span)});`,
  );
  const owned = bridge.consumeOwn(ctx, inner);
  if (!innerDesc.isZst) {
    ctx.emitLine(`*(${innerDesc.cTypeName}*)${refVar}.obj = ${owned};`);
  }
  return { expr: refVar, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
}

// ============================================================================
// 3. RT-08：new gc T / new gc fn[...]
// ============================================================================

export function emitNewGcExpr(
  ctx: C99CodegenCtx,
  e: NewExpr,
  bridge: DomainExprBridge,
): DomainEmittedVal {
  if (ctx.buildCfgMacros.JENNY_RT_GC_MODE < 1) {
    throw new C99UnsupportedError("GC_FORBIDDEN_BY_POLICY", "new gc", "C99-2b", "当前构建模式已裁剪 GC（JENNY_RT_GC_MODE == 0）", e.span);
  }
  const resTy = bridge.exprTypeOf(ctx, e);
  if (e.operand.kind === "ClosureExpr") {
    return bridge.emitClosure(ctx, e.operand, "gc", resTy);
  }
  const site = ctx.siteLit(e.span);
  // 构造事务（R08 §3.2）：先求值载荷并锚定 temp_ctor_field 临时根，再在 __jn_gc_alloc 安全点前审计，分配完成后才消费移入载荷（零分配安全点间隙）
  const inner = bridge.evalExpr(ctx, e.operand);
  const innerTy = ctx.substType(inner.ty);
  const innerDesc = ctx.lowerLayout(innerTy);
  const typeIdx = ensureGcTypeIdx(ctx, innerTy, e.span);
  emitGcSafepointAuditForNode(ctx, e, "gc_alloc", site, true);

  const ptrVar = ctx.nextTmp("__gcp_");
  ctx.emitLine(
    `void* ${ptrVar} = __jn_gc_alloc((uint16_t)${typeIdx}u, (size_t)${innerDesc.isZst ? 0 : innerDesc.cSize}u, (size_t)${Math.max(innerDesc.align, 1)}u, ${site});`,
  );
  const owned = bridge.consumeOwn(ctx, inner);
  if (!innerDesc.isZst) {
    ctx.emitLine(`*(${innerDesc.cTypeName}*)${ptrVar} = ${owned};`);
  }
  if (resTy.kind === "TypeRef" && resTy.ctor === "gc" && resTy.inner.kind === "TypeDyn" && bridge.wrapDynPtr !== undefined) {
    const dExpr = bridge.wrapDynPtr(ctx, nomName(resTy.inner.target), innerTy, ptrVar, e.span);
    return bridge.ownTemp(ctx, dExpr, resTy, "gdyn");
  }
  return bridge.ownTemp(ctx, ptrVar, resTy, "gc");
}

// ============================================================================
// 4. RT-06：BumpArena & arena 胖指针安全轨 / @safe 直访原语
// ============================================================================

export function emitArenaByteRangeExprs(
  ctx: C99CodegenCtx,
  ptrExpr: string,
  arenaTy: ArenaRefType,
): { readonly loExpr: string; readonly hiExpr: string; readonly isSlice: boolean; readonly elemTy: TypeExpr } {
  const isStr = isArenaStrType(arenaTy, (x) => (x !== null ? ctx.resolveType(x) : null));
  const isSl = isArenaSliceType(arenaTy, (x) => (x !== null ? ctx.resolveType(x) : null));
  if (isStr) {
    const u8Ty: TypeExpr = { kind: "TypeName", path: ["u8"], segArgs: [[]], span: arenaTy.span };
    return {
      loExpr: `(uintptr_t)(${ptrExpr}).ptr`,
      hiExpr: `((${ptrExpr}).len == 0u ? (uintptr_t)(${ptrExpr}).ptr : (uintptr_t)(${ptrExpr}).ptr + (${ptrExpr}).len)`,
      isSlice: true,
      elemTy: u8Ty,
    };
  }
  if (isSl) {
    const inner = ctx.resolveType(arenaTy.inner) as Extract<TypeExpr, { kind: "TypeSlice" }>;
    const elemTy = ctx.substType(inner.elem);
    const elemDesc = ctx.lowerLayout(elemTy);
    const stride = elemDesc.isZst ? 1 : elemDesc.cSize;
    return {
      loExpr: `(uintptr_t)(${ptrExpr}).ptr`,
      hiExpr: `((${ptrExpr}).len == 0u ? (uintptr_t)(${ptrExpr}).ptr : (uintptr_t)(${ptrExpr}).ptr + (${ptrExpr}).len * (size_t)${stride}u)`,
      isSlice: true,
      elemTy,
    };
  }
  const innerTy = ctx.substType(arenaTy.inner);
  const innerDesc = ctx.lowerLayout(innerTy);
  const sz = Math.max(innerDesc.isZst ? 1 : innerDesc.cSize, 1);
  return {
    loExpr: `(uintptr_t)(${ptrExpr}).obj`,
    hiExpr: `((${ptrExpr}).obj == NULL ? (uintptr_t)0u : (uintptr_t)(${ptrExpr}).obj + (size_t)${sz}u)`,
    isSlice: false,
    elemTy: innerTy,
  };
}

/** 构造 ArenaError 的 jn_error_t 映射表达式 */
export function emitArenaErrToJnErrorExpr(ctx: C99CodegenCtx, errVar: string): string {
  const invMeta = lookupErrorVariantMeta(ctx, "ArenaError", "Invalid");
  const borMeta = lookupErrorVariantMeta(ctx, "ArenaError", "Borrowed");
  const invCode = `0x${invMeta.code.toString(16).padStart(16, "0")}ULL`;
  const borCode = `0x${borMeta.code.toString(16).padStart(16, "0")}ULL`;
  return `((jn_error_t){ ((${errVar}) == JN_ARENA_ERR_BORROWED ? ${borCode} : ${invCode}), 0LL })`;
}

/** 构造 HandleError 的 jn_error_t 映射表达式 */
export function emitHandleErrToJnErrorExpr(ctx: C99CodegenCtx, errVar: string): string {
  const invMeta = lookupErrorVariantMeta(ctx, "HandleError", "Invalid");
  const borMeta = lookupErrorVariantMeta(ctx, "HandleError", "Borrowed");
  const invCode = `0x${invMeta.code.toString(16).padStart(16, "0")}ULL`;
  const borCode = `0x${borMeta.code.toString(16).padStart(16, "0")}ULL`;
  return `((jn_error_t){ ((${errVar}) == JN_HANDLE_ERR_BORROWED ? ${borCode} : ${invCode}), 0LL })`;
}

/** BumpArena.new() / BumpArena.new(cap) / BumpArena.with_capacity(cap)（惰性求值实参，未命中零发射） */
export function tryEmitBumpArenaStaticCall(
  ctx: C99CodegenCtx,
  methodName: string,
  argCount: number,
  emitArgs: () => readonly { readonly expr: string; readonly ty: TypeExpr }[],
  span: SourceSpan,
): string | null {
  const site = ctx.siteLit(span);
  if (methodName === "new" || methodName === "with_capacity") {
    const args = emitArgs();
    const capExpr = argCount > 0 ? `(int64_t)(${args[0]!.expr})` : `0LL`;
    return `__jn_arena_new(${capExpr}, ${site})`;
  }
  return null;
}

/** BumpArena 实例方法：alloc / alloc_mut / alloc_slice / alloc_slice_mut / alloc_slice_from / alloc_str */
export function tryEmitBumpArenaInstanceCall(
  ctx: C99CodegenCtx,
  recvExpr: string,
  recvAddrExpr: string | null,
  methodName: string,
  args: readonly { readonly expr: string; readonly ty: TypeExpr }[],
  resTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const site = ctx.siteLit(span);
  const aPtr = recvAddrExpr ?? (() => {
    const t = ctx.nextTmp("__ba_");
    ctx.emitLine(`jn_bump_arena_t ${t} = ${recvExpr};`);
    return `&${t}`;
  })();

  if (methodName === "alloc" || methodName === "alloc_mut") {
    const valArg = args[0]!;
    const innerTy = resTy.kind === "TypeRef" ? ctx.substType(resTy.inner) : ctx.substType(valArg.ty);
    const innerDesc = ctx.lowerLayout(innerTy);
    const refVar = ctx.nextTmp("__aref_");
    ctx.emitLine(
      `jn_arena_ref_t ${refVar} = __jn_arena_alloc_obj(${aPtr}, (size_t)${innerDesc.isZst ? 0 : innerDesc.cSize}u, (size_t)${Math.max(innerDesc.align, 1)}u, ${site});`,
    );
    if (!innerDesc.isZst) {
      ctx.emitLine(`*(${innerDesc.cTypeName}*)${refVar}.obj = ${valArg.expr};`);
    }
    return refVar;
  }

  if (methodName === "alloc_str") {
    const sArg = args[0]!;
    const sVar = ctx.nextTmp("__astr_");
    ctx.emitLine(`jn_str_t ${sVar} = ${sArg.expr};`);
    return `__jn_arena_alloc_str(${aPtr}, ${sVar}.ptr, jn_str_len(${sVar}), ${site})`;
  }

  if (methodName === "alloc_slice" || methodName === "alloc_slice_mut") {
    const srcArg = args[0]!;
    const elemTy = resTy.kind === "TypeRef" && resTy.inner.kind === "TypeSlice"
      ? ctx.substType(resTy.inner.elem)
      : (srcArg.ty.kind === "TypeSlice" ? ctx.substType(srcArg.ty.elem) : ctx.substType(srcArg.ty));
    const elemDesc = ctx.lowerLayout(elemTy);
    const slVar = ctx.nextTmp("__assrc_");
    const refVar = ctx.nextTmp("__asref_");
    ctx.emitLine(`jn_slice_t ${slVar} = ${srcArg.expr};`);
    ctx.emitLine(
      `jn_arena_slice_ref_t ${refVar} = __jn_arena_alloc_slice(${aPtr}, (int64_t)${slVar}.meta, (size_t)${elemDesc.isZst ? 0 : elemDesc.cSize}u, (size_t)${Math.max(elemDesc.align, 1)}u, ${site});`,
    );
    if (!elemDesc.isZst) {
      ctx.emitLine(`JN_SAFE_MEMCPY(${refVar}.ptr, ${slVar}.data, ${refVar}.len * (size_t)${elemDesc.cSize}u);`);
    }
    return refVar;
  }

  if (methodName === "alloc_slice_fill") {
    const cntArg = args[0]!;
    const fillArg = args[1]!;
    const elemTy = resTy.kind === "TypeRef" && resTy.inner.kind === "TypeSlice"
      ? ctx.substType(resTy.inner.elem)
      : ctx.substType(fillArg.ty);
    const elemDesc = ctx.lowerLayout(elemTy);
    const cntVar = ctx.nextTmp("__ascnt_");
    const fvVar = ctx.nextTmp("__asfill_");
    const refVar = ctx.nextTmp("__asref_");
    ctx.emitLine(`int64_t ${cntVar} = (int64_t)(${cntArg.expr});`);
    ctx.emitLine(`${elemDesc.cTypeName} ${fvVar} = ${fillArg.expr};`);
    ctx.emitLine(
      `jn_arena_slice_ref_t ${refVar} = __jn_arena_alloc_slice(${aPtr}, ${cntVar}, (size_t)${elemDesc.isZst ? 0 : elemDesc.cSize}u, (size_t)${Math.max(elemDesc.align, 1)}u, ${site});`,
    );
    if (!elemDesc.isZst) {
      const idxVar = ctx.nextTmp("__asi_");
      ctx.emitLine(`for (size_t ${idxVar} = 0u; ${idxVar} < ${refVar}.len; ${idxVar}++) { ((${elemDesc.cTypeName}*)${refVar}.ptr)[${idxVar}] = ${fvVar}; }`);
    }
    return refVar;
  }

  if (methodName === "empty_slice") {
    const elemTy = resTy.kind === "TypeRef" && resTy.inner.kind === "TypeSlice"
      ? ctx.substType(resTy.inner.elem)
      : resTy;
    const elemDesc = ctx.lowerLayout(elemTy);
    return `__jn_arena_alloc_slice(${aPtr}, 0LL, (size_t)${elemDesc.isZst ? 0 : elemDesc.cSize}u, (size_t)${Math.max(elemDesc.align, 1)}u, ${site})`;
  }

  return null;
}

/** 发射带 `?` 解包的 arena 借用调用（p.get()? / p.get_mut()? / s.get()? / s.get_mut()?），单对象直接返回指向 arena 槽位的 addrExpr */
export function emitArenaPropagatedBorrow(
  ctx: C99CodegenCtx,
  matched: MatchedArenaBorrowCall,
  role: ArenaGetRole,
  resTy: TypeExpr,
  bridge: DomainExprBridge,
  span: SourceSpan,
  forceTempGuard?: boolean,
): DomainEmittedVal {
  const site = ctx.siteLit(span);
  const fn = ctx.activeFn!;
  const arenaTy = ctx.substType(matched.recvTy) as ArenaRefType;
  const recvVal = bridge.evalExpr(ctx, matched.recv);
  const refDesc = ctx.lowerLayout(arenaTy);
  const pVar = ctx.nextTmp("__apb_");
  ctx.emitLine(`${refDesc.cTypeName} ${pVar} = ${recvVal.expr};`);
  const range = emitArenaByteRangeExprs(ctx, pVar, arenaTy);
  const isMut = matched.method === "get_mut";
  const isStr = isArenaStrType(arenaTy, (x) => (x !== null ? ctx.resolveType(x) : null));

  const emitEarlyErrReturn = (errVar: string): void => {
    const ae = ctx.nextTmp("__aperr_");
    ctx.emitLine(`jn_error_t ${ae} = ${emitArenaErrToJnErrorExpr(ctx, errVar)};`);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    if (fn.isTestFn) {
      ctx.emitLine(`__jn_err_drop(${ae});`);
      ctx.emitLine(`if (out_fail != NULL) { *out_fail = "propagated ArenaError in test"; }`);
      ctx.emitLine(`return false;`);
    } else {
      ctx.emitLine(`return ${emitResultErrExpr(ae, fn.retAbi.layout!)};`);
    }
  };

  // copy_slot 且非切片/非 get_mut：单对象按位复制，零留存守卫
  if (!range.isSlice && !isMut && role === "copy_slot") {
    const errVar = ctx.nextTmp("__aerr_");
    ctx.emitLine(
      `jn_arena_err_t ${errVar} = __jn_arena_check_read_copy(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, JN_ARENA_TRACK_DEFAULT_ERR, ${site}, NULL, NULL);`,
    );
    ctx.emitLine(`if (${errVar} != JN_ARENA_OK) {`);
    ctx.activeFn!.indent += 1;
    emitEarlyErrReturn(errVar);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    const innerDesc = ctx.lowerLayout(range.elemTy);
    const valExpr = innerDesc.isZst ? `((${innerDesc.cTypeName}){ 0u })` : `(*(${innerDesc.cTypeName}*)${pVar}.obj)`;
    return bridge.ownTemp(ctx, valExpr, resTy, "acpy");
  }

  // 借用轨：登记 jn_arena_guard_t 入清理帧
  const guardKind = range.isSlice
    ? (isMut ? "JN_ARENA_GUARD_SLICE_MUT" : "JN_ARENA_GUARD_SLICE_READ")
    : (isMut ? "JN_ARENA_GUARD_OBJ_MUT" : "JN_ARENA_GUARD_OBJ_READ");
  const isTempGuard = forceTempGuard !== undefined ? forceTempGuard : (role === "ro_arg" || role === "method_recv");
  const gSlot = ctx.allocCustomFrameSlot("aguard", "jn_arena_guard_t", "__jn_arena_guard_cleanup", isTempGuard);
  const errVar = ctx.nextTmp("__aerr_");
  ctx.emitLine(
    `jn_arena_err_t ${errVar} = __jn_arena_enter_borrow(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, ${guardKind}, JN_ARENA_TRACK_DEFAULT_ERR, ${site}, NULL, NULL, &(${gSlot.accessExpr}));`,
  );
  ctx.emitLine(`if (${errVar} != JN_ARENA_OK) {`);
  ctx.activeFn!.indent += 1;
  emitEarlyErrReturn(errVar);
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);
  ctx.emitLine(`${gSlot.aliveFlagExpr} = true;`);

  if (isStr) {
    const sVar = ctx.nextTmp("__astrv_");
    const ascVar = ctx.nextTmp("__asasc_");
    const kVar = ctx.nextTmp("__ask_");
    ctx.emitLine(`bool ${ascVar} = true; for (size_t ${kVar} = 0u; ${kVar} < ${pVar}.len; ${kVar}++) { if (((const uint8_t*)${pVar}.ptr)[${kVar}] >= 0x80u) { ${ascVar} = false; break; } }`);
    ctx.emitLine(`jn_str_t ${sVar} = { ${pVar}.len > 0u ? (const uint8_t*)${pVar}.ptr : __jn_str_empty().ptr, (${ascVar} ? JN_STR_IS_ASCII_MASK : (uintptr_t)0u) | (uintptr_t)${pVar}.len };`);
    return { expr: sVar, ty: resTy, tempAliveFlag: null, addrExpr: `&${sVar}`, sourceLocalAliveFlag: null };
  }
  if (range.isSlice) {
    const slVar = ctx.nextTmp("__aslv_");
    const elemDesc = ctx.lowerLayout(range.elemTy);
    const dataExpr = `${pVar}.len > 0u ? ${pVar}.ptr : (void*)(uintptr_t)${Math.max(elemDesc.align, 1)}u`;
    ctx.emitLine(`jn_slice_t ${slVar} = { ${dataExpr}, (uintptr_t)${pVar}.len };`);
    return { expr: slVar, ty: resTy, tempAliveFlag: null, addrExpr: `&${slVar}`, sourceLocalAliveFlag: null };
  }
  // 单对象原地借用：直接返回指向 arena 槽位的指针！
  const innerDesc = ctx.lowerLayout(range.elemTy);
  if (innerDesc.isZst) {
    return { expr: `((${innerDesc.cTypeName}){ 0u })`, ty: resTy, tempAliveFlag: null, addrExpr: null, sourceLocalAliveFlag: null };
  }
  const objPtr = ctx.nextTmp("__aobj_");
  ctx.emitLine(`${innerDesc.cTypeName}* ${objPtr} = (${innerDesc.cTypeName}*)${pVar}.obj;`);
  return { expr: `(*${objPtr})`, ty: resTy, tempAliveFlag: null, addrExpr: objPtr, sourceLocalAliveFlag: null };
}

/** arena 胖指针内建方法：len / at / eq / clone / set / get / get_opt / get_mut */
export function tryEmitArenaRefInstanceCall(
  ctx: C99CodegenCtx,
  recvExpr: string,
  arenaTy: ArenaRefType,
  methodName: string,
  args: readonly { readonly expr: string; readonly ty: TypeExpr }[],
  resTy: TypeExpr,
  span: SourceSpan,
  borrowRole: "local_bind_read" | "local_bind_mut" | "ro_arg" | "method_recv" | "view_borrow" | "copy_slot" | null,
): string | null {
  const site = ctx.siteLit(span);
  const refDesc = ctx.lowerLayout(arenaTy);
  const pVar = ctx.nextTmp("__aptr_");
  ctx.emitLine(`${refDesc.cTypeName} ${pVar} = ${recvExpr};`);
  const range = emitArenaByteRangeExprs(ctx, pVar, arenaTy);

  if (methodName === "len") {
    return `(jn_isize_t)(${pVar}.len)`;
  }

  if (methodName === "at") {
    const idxVar = ctx.nextTmp("__aidx_");
    ctx.emitLine(`int64_t ${idxVar} = (int64_t)(${args[0]!.expr});`);
    ctx.emitLine(`if (${idxVar} < 0 || (uint64_t)${idxVar} >= (uint64_t)${pVar}.len) __jn_panic_oob(${idxVar}, (int64_t)${pVar}.len, ${site});`);
    const elemDesc = ctx.lowerLayout(range.elemTy);
    const stride = elemDesc.isZst ? 1 : elemDesc.cSize;
    return `((jn_arena_ref_t){ ${pVar}.idx, ${pVar}.gen, (void*)((uint8_t*)${pVar}.ptr + (size_t)${idxVar} * (size_t)${stride}u) })`;
  }

  if (methodName === "eq") {
    return range.isSlice
      ? `__jn_arena_slice_eq(${pVar}, ${args[0]!.expr})`
      : `__jn_arena_ref_eq(${pVar}, ${args[0]!.expr})`;
  }

  if (methodName === "clone") {
    return pVar;
  }

  if (methodName === "set") {
    const resDesc = ctx.lowerLayout(resTy);
    const errVar = ctx.nextTmp("__aerr_");
    const outVar = ctx.nextTmp("__aset_");
    const elemDesc = ctx.lowerLayout(range.elemTy);
    ctx.emitLine(
      `jn_arena_err_t ${errVar} = __jn_arena_check_write_single(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, JN_ARENA_TRACK_DEFAULT_ERR, ${site}, NULL, NULL);`,
    );
    ctx.emitLine(`${resDesc.cTypeName} ${outVar};`);
    ctx.emitLine(`if (${errVar} == JN_ARENA_OK) {`);
    if (!elemDesc.isZst) {
      ctx.emitLine(`  *(${elemDesc.cTypeName}*)${pVar}.obj = ${args[0]!.expr};`);
    }
    ctx.emitLine(`  ${outVar} = ${emitResultOkExpr(null, resDesc)};`);
    ctx.emitLine(`} else {`);
    ctx.emitLine(`  jn_error_t __ae = ${emitArenaErrToJnErrorExpr(ctx, errVar)};`);
    ctx.emitLine(`  ${outVar} = ${emitResultErrExpr("__ae", resDesc)};`);
    ctx.emitLine(`}`);
    return outVar;
  }

  if (methodName === "get" || methodName === "get_mut" || methodName === "get_opt") {
    const isOpt = methodName === "get_opt";
    const isMut = methodName === "get_mut";
    const resDesc = ctx.lowerLayout(resTy);
    const track = isOpt ? "JN_ARENA_TRACK_DEFAULT_OPT" : "JN_ARENA_TRACK_DEFAULT_ERR";
    const isStr = isArenaStrType(arenaTy, (x) => (x !== null ? ctx.resolveType(x) : null));

    // copy_slot 且非切片/非 get_mut：走 __jn_arena_check_read_copy 后按值复制，零残留守卫
    if (!range.isSlice && !isMut && borrowRole === "copy_slot") {
      const errVar = ctx.nextTmp("__aerr_");
      const outVar = ctx.nextTmp("__aget_");
      const innerDesc = ctx.lowerLayout(range.elemTy);
      ctx.emitLine(
        `jn_arena_err_t ${errVar} = __jn_arena_check_read_copy(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, ${track}, ${site}, NULL, NULL);`,
      );
      ctx.emitLine(`${resDesc.cTypeName} ${outVar};`);
      ctx.emitLine(`if (${errVar} == JN_ARENA_OK) {`);
      const valExpr = innerDesc.isZst ? `((${innerDesc.cTypeName}){ 0u })` : `(*(${innerDesc.cTypeName}*)${pVar}.obj)`;
      if (isOpt) {
        ctx.emitLine(`  ${outVar} = ${emitNullableWrapExpr(valExpr, resDesc)};`);
      } else {
        ctx.emitLine(`  ${outVar} = ${emitResultOkExpr(valExpr, resDesc)};`);
      }
      ctx.emitLine(`} else {`);
      if (isOpt) {
        ctx.emitLine(`  ${outVar} = ${emitNullableNullExpr(ctx, resDesc)};`);
      } else {
        ctx.emitLine(`  jn_error_t __ae = ${emitArenaErrToJnErrorExpr(ctx, errVar)};`);
        ctx.emitLine(`  ${outVar} = ${emitResultErrExpr("__ae", resDesc)};`);
      }
      ctx.emitLine(`}`);
      return outVar;
    }

    // 借用轨：登记 jn_arena_guard_t 入清理帧（local_bind_* 随词法作用域释放，ro_arg/method_recv 随临时槽释放）
    const guardKind = range.isSlice
      ? (isMut ? "JN_ARENA_GUARD_SLICE_MUT" : "JN_ARENA_GUARD_SLICE_READ")
      : (isMut ? "JN_ARENA_GUARD_OBJ_MUT" : "JN_ARENA_GUARD_OBJ_READ");
    const isTempGuard = borrowRole === "ro_arg" || borrowRole === "method_recv";
    const gSlot = ctx.allocCustomFrameSlot("aguard", "jn_arena_guard_t", "__jn_arena_guard_cleanup", isTempGuard);
    const errVar = ctx.nextTmp("__aerr_");
    const outVar = ctx.nextTmp("__aget_");
    ctx.emitLine(
      `jn_arena_err_t ${errVar} = __jn_arena_enter_borrow(${pVar}.idx, ${pVar}.gen, ${range.loExpr}, ${range.hiExpr}, ${guardKind}, ${track}, ${site}, NULL, NULL, &(${gSlot.accessExpr}));`,
    );
    ctx.emitLine(`${resDesc.cTypeName} ${outVar};`);
    ctx.emitLine(`if (${errVar} == JN_ARENA_OK) {`);
    ctx.emitLine(`  ${gSlot.aliveFlagExpr} = true;`);
    let okValExpr: string;
    if (isStr) {
      okValExpr = `((jn_str_t){ (const uint8_t*)${pVar}.ptr, (uintptr_t)${pVar}.len })`;
    } else if (range.isSlice) {
      okValExpr = `((jn_slice_t){ ${pVar}.ptr, (uintptr_t)${pVar}.len })`;
    } else {
      const innerDesc = ctx.lowerLayout(range.elemTy);
      okValExpr = innerDesc.isZst ? `((${innerDesc.cTypeName}){ 0u })` : `(*(${innerDesc.cTypeName}*)${pVar}.obj)`;
    }
    if (isOpt) {
      ctx.emitLine(`  ${outVar} = ${emitNullableWrapExpr(okValExpr, resDesc)};`);
    } else {
      ctx.emitLine(`  ${outVar} = ${emitResultOkExpr(okValExpr, resDesc)};`);
    }
    ctx.emitLine(`} else {`);
    if (isOpt) {
      ctx.emitLine(`  ${outVar} = ${emitNullableNullExpr(ctx, resDesc)};`);
    } else {
      ctx.emitLine(`  jn_error_t __ae = ${emitArenaErrToJnErrorExpr(ctx, errVar)};`);
      ctx.emitLine(`  ${outVar} = ${emitResultErrExpr("__ae", resDesc)};`);
    }
    ctx.emitLine(`}`);
    return outVar;
  }

  return null;
}

/** @safe 直访校验：read_field / read_copy / write_single（失败触发 ARENA_STALE_ACCESS / RUNTIME_BORROW_VIOLATION） */
export function emitArenaSafeDirectCheck(
  ctx: C99CodegenCtx,
  ptrExpr: string,
  arenaTy: ArenaRefType,
  op: "read_field" | "read_copy" | "write_single",
  span: SourceSpan,
): void {
  const site = ctx.siteLit(span);
  const { safeSiteLit, safeReasonLit } = lookupSafeSiteAndReason(ctx, span);
  const range = emitArenaByteRangeExprs(ctx, ptrExpr, arenaTy);
  const fnName =
    op === "read_field"
      ? "__jn_arena_check_read_field"
      : op === "read_copy"
        ? "__jn_arena_check_read_copy"
        : "__jn_arena_check_write_single";
  ctx.emitLine(
    `(void)${fnName}((${ptrExpr}).idx, (${ptrExpr}).gen, ${range.loExpr}, ${range.hiExpr}, JN_ARENA_TRACK_SAFE_DIRECT, ${site}, ${safeSiteLit}, ${safeReasonLit});`,
  );
}

// ============================================================================
// 5. RT-07：handle(own) / handle / rcheck 内建方法与写前断言
// ============================================================================

export function tryEmitHandleInstanceCall(
  ctx: C99CodegenCtx,
  recvExpr: string,
  handleTy: Extract<TypeExpr, { kind: "TypeRef" }>,
  methodName: string,
  args: readonly { readonly expr: string; readonly ty: TypeExpr }[],
  resTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const site = ctx.siteLit(span);
  const isWeak = !handleTy.params.includes("own");
  const tid = Number(ctx.computeTypeId(handleTy.inner) & 0xffffffffn);
  const hVar = ctx.nextTmp("__hrec_");
  ctx.emitLine(`jn_handle_t ${hVar} = ${recvExpr};`);

  if (methodName === "weak") {
    return `__jn_handle_weak(${hVar})`;
  }
  if (methodName === "is_borrowed") {
    return `__jn_handle_is_borrowed(&${hVar}, ${isWeak ? "true" : "false"}, (uint32_t)${tid}u)`;
  }
  if (methodName === "eq") {
    const bVar = ctx.nextTmp("__hb_");
    ctx.emitLine(`jn_handle_t ${bVar} = ${args[0]!.expr};`);
    return `__jn_handle_eq_weak(&${hVar}, &${bVar}, (uint32_t)${tid}u)`;
  }
  if (methodName === "clone") {
    return hVar;
  }
  if (methodName === "get" || methodName === "get_mut") {
    const resDesc = ctx.lowerLayout(resTy);
    const gVar = ctx.nextTmp("__hg_");
    const errVar = ctx.nextTmp("__herr_");
    const outVar = ctx.nextTmp("__hres_");
    const fnCall = methodName === "get_mut" ? "__jn_handle_get_mut" : "__jn_handle_get";
    ctx.emitLine(`jn_borrow_guard_t ${gVar} = { NULL, 0u };`);
    ctx.emitLine(
      `jn_handle_err_t ${errVar} = ${fnCall}(&${hVar}, ${isWeak ? "true" : "false"}, (uint32_t)${tid}u, &${gVar}, ${site});`,
    );
    ctx.emitLine(`${resDesc.cTypeName} ${outVar};`);
    ctx.emitLine(`if (${errVar} == JN_HANDLE_OK) {`);
    ctx.emitLine(`  ${outVar} = ${emitResultOkExpr(gVar, resDesc)};`);
    ctx.emitLine(`} else {`);
    ctx.emitLine(`  jn_error_t __he = ${emitHandleErrToJnErrorExpr(ctx, errVar)};`);
    ctx.emitLine(`  ${outVar} = ${emitResultErrExpr("__he", resDesc)};`);
    ctx.emitLine(`}`);
    return outVar;
  }
  return null;
}

/** 若绑定名位于当前 rcheck(...) 围栏清单中，写/移出/可变借用前强制执行 __jn_rcheck_assert_unborrowed */
export function emitRcheckAssertUnborrowedIfRoot(
  ctx: C99CodegenCtx,
  localName: string,
  span: SourceSpan,
): void {
  const fn = ctx.activeFn;
  if (fn === null) return;
  const rootAddr = fn.rcheckRoots.get(localName);
  if (rootAddr === undefined) return;
  ctx.emitLine(`__jn_rcheck_assert_unborrowed(${rootAddr}, ${ctx.siteLit(span)});`);
}

// ============================================================================
// 6. RT-08：gc / gc(weak) 内建方法分发
// ============================================================================

export function tryEmitGcInstanceCall(
  ctx: C99CodegenCtx,
  recvExpr: string,
  gcTy: Extract<TypeExpr, { kind: "TypeRef" }>,
  methodName: string,
  args: readonly { readonly expr: string; readonly ty: TypeExpr }[],
  resTy: TypeExpr,
  span: SourceSpan,
): string | null {
  const site = ctx.siteLit(span);
  const isWeak = gcTy.params.includes("weak");
  if (isWeak) {
    const wVar = ctx.nextTmp("__gw_");
    ctx.emitLine(`jn_gc_weak_ref_t ${wVar} = ${recvExpr};`);
    if (methodName === "upgrade") {
      const upVar = ctx.nextTmp("__gup_");
      ctx.emitLine(`void* ${upVar} = __jn_gc_weak_upgrade(&${wVar}, ${site});`);
      return upVar;
    }
    if (methodName === "is_alive") {
      return `__jn_gc_weak_is_alive(&${wVar}, ${site})`;
    }
    if (methodName === "eq") {
      const bVar = ctx.nextTmp("__gwb_");
      ctx.emitLine(`jn_gc_weak_ref_t ${bVar} = ${args[0]!.expr};`);
      return `__jn_gc_weak_eq(&${wVar}, &${bVar}, ${site})`;
    }
    if (methodName === "clone") {
      return wVar;
    }
    return null;
  }

  // 强 gc T / gc dyn / gc fn
  const inner = ctx.resolveType(gcTy.inner);
  const rawPtr = inner.kind === "TypeDyn"
    ? `(${recvExpr}).data_ptr`
    : inner.kind === "TypeFn"
      ? `(${recvExpr}).gc_env`
      : `(void*)(${recvExpr})`;

  if (methodName === "weak" || methodName === "downgrade") {
    return `__jn_gc_weak_create(${rawPtr}, ${site})`;
  }
  if (methodName === "clone") {
    const tmp = ctx.nextTmp("__gcl_");
    const desc = ctx.lowerLayout(gcTy);
    ctx.emitLine(`${desc.cTypeName} ${tmp} = ${recvExpr};`);
    const pExpr = inner.kind === "TypeDyn" ? `${tmp}.data_ptr` : inner.kind === "TypeFn" ? `${tmp}.gc_env` : `(void*)${tmp}`;
    ctx.emitLine(`if (${pExpr} != NULL) (void)__jn_gc_retain_reason(${pExpr}, JN_GOLDEN_RETAIN_COPY, ${site});`);
    return tmp;
  }
  if (methodName === "eq") {
    const otherRaw = inner.kind === "TypeDyn"
      ? `(${args[0]!.expr}).data_ptr`
      : inner.kind === "TypeFn"
        ? `(${args[0]!.expr}).gc_env`
        : `(void*)(${args[0]!.expr})`;
    return `__jn_gc_ref_eq(${rawPtr}, ${otherRaw}, ${site})`;
  }
  if (methodName === "hash") {
    return `__jn_gc_ref_hash(${rawPtr}, ${site})`;
  }
  void resTy;
  return null;
}
