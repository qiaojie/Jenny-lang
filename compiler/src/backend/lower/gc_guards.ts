// ============================================================================
// backend/lower/gc_guards —— 引理 W O 定位、方法 self 模态判定与 next/03 §8.6 #10 守卫点位审计报告
//
// 依据：docs/plan/archive/s2_6_lower_layer_design.md v3 §3.5 第 5 条、§4.5；
//       docs/handoff/T-20261201-s2-6-2a-lower-layer.md §2.1 第 4 条、§2.2；
//       docs/design/specs/reference/13_gc_and_managed_heap.md §8.3、§8.5 第 1/10 条。
//
// 迁移自 backend/js/gen.ts 的 11 个纯分析函数（保持判定分支逐条一致，仅将 this.xxx 改为 ctx 参数）：
//   1. asStrongGcForProjection     (gen.ts:5218)
//   2. peelLastGcEdge              (gen.ts:5231)
//   3. peelGcForIter               (gen.ts:5331)
//   4. peelGcForPrefix             (gen.ts:5340)
//   5. resolveMethodSelfMode       (gen.ts:5440)
//   6. findTraitNamesMethodSelfMode(gen.ts:5497)
//   7. advanceLValueTy             (gen.ts:5585)
//   8. peelLastGcEdgeInLValue      (gen.ts:5608)
//   9. isNarrowPlacePath           (gen.ts:5694)
//  10. extractGcNarrowTarget       (gen.ts:5712)
//  11. closureHasGcBorrowCaptures  (gen.ts:5763)
// ============================================================================

import { isArenaRef, lastArenaIndirectionInExpr } from "../../core/arena_access.ts";
import {
  parseTupleFieldIndex,
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type ConstDecl,
  type EnumDecl,
  type ErrorDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ImplDecl,
  type LValue,
  type ModuleFile,
  type Pattern,
  type Stmt,
  type StructDecl,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  inherentMethodCoversTraitImpl,
} from "../../core/ast.ts";
import { isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import { operatorOf, traitMemberOf } from "../../core/operator_attr.ts";
import { printExpr, printType } from "../../frontend/ast_printer.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { expandTypeParamConstraints, type BoundAliasContext } from "../../sema/bound_alias.ts";
import { builtinHostKeyAndArgs, lookupBuiltinMethod } from "../../sema/builtin_index.ts";
import { isRetainedGenericSpinIf, uniqueMoveType, withTypeParams, type PredIndex } from "../../sema/predicates.ts";
import { identName, nomName, unameOfKey, variantPathOf } from "../../sema/type_names.ts";
import { expandAliasWithMap, resolveImplTargetType, substTypeParamsStatic } from "../../sema/type_subst.ts";
import { LowerUnsupportedError, substSelfType } from "./gc_typeinfo.ts";

/** 与 gen.ts:284 保持一致的标量集合 */
const SCALARS: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "f32", "f64", "bool", "char",
]);

/** GcRef 内建闭集（命中时不脱壳内层类型，与 gen.ts:289 同源） */
export function isGcRefBuiltinMethod(name: string): boolean {
  return name === "weak" || name === "clone" || name === "eq" || name === "hash";
}

export interface LowerMethodInfo {
  readonly decl: FnDecl;
  readonly owner: string;
  readonly implDecl?: ImplDecl;
  readonly implId?: string;
  readonly implModKey?: string;
  readonly traitDeclKey?: string | null;
  readonly viaDefault?: boolean;
}

export interface LowerVariantInfo {
  readonly owner: string;
  readonly name: string;
  readonly tupleTypes: readonly TypeExpr[] | null;
  readonly recordTypes: readonly FieldDecl[] | null;
}

export type GcGuardSiteKind =
  | "method_recv"
  | "call_arg_read"
  | "call_arg_mut"
  | "match_pat_borrow"
  | "nullable_narrow"
  | "closure_capture"
  | "for_unique_iter"
  | "write_checkpoint";

export type GcGuardCapability = "KA" | "KB_Read" | "KB_Reserve" | "KB_Write" | "KB_WriteCheck";

export interface GcGuardAuditEntry {
  readonly fnName: string;
  readonly site: string;
  readonly kind: GcGuardSiteKind;
  readonly pathText: string;
  readonly targetGcType: string;
  readonly capabilities: readonly GcGuardCapability[];
  readonly elided: boolean;
  readonly elideReason: "v0.2_no_elision" | "e1_never_elided" | "e2_proven_no_alias_write" | "e3_owning_local";
}

export interface GcGuardAuditReport {
  readonly schemaVersion: 1;
  readonly entries: readonly GcGuardAuditEntry[];
  readonly summary: { readonly total: number; readonly elided: number; readonly active: number };
}

export type PeeledGcSuffixSeg =
  | { readonly kind: "field"; readonly name: string; readonly targetTy: TypeExpr | null }
  | { readonly kind: "optField"; readonly name: string; readonly targetTy: TypeExpr | null }
  | { readonly kind: "index"; readonly index: Expr; readonly unchk: boolean }
  | { readonly kind: "deref" };

export interface PeeledGcEdge {
  readonly gcExpr: Expr;
  readonly gcTy: Extract<TypeExpr, { kind: "TypeRef" }>;
  readonly nullable: boolean;
  readonly suffix: readonly PeeledGcSuffixSeg[];
}

export type PeeledGcForPrefixSeg =
  | { readonly kind: "field"; readonly targetTy: TypeExpr | null; readonly name: string }
  | { readonly kind: "deref" }
  | { readonly kind: "index"; readonly index: Expr; readonly unchk: boolean };

export interface PeeledGcForPrefix {
  readonly root: Expr;
  readonly segs: readonly PeeledGcForPrefixSeg[];
}

export interface PeeledLValueGcEdge {
  readonly lastGcIdx: number;
  readonly pointeeTy: TypeExpr | null;
  readonly isDerefEnd: boolean;
}

export interface GcNarrowTarget {
  readonly expr: Expr;
  readonly negated: boolean;
  readonly peeled: PeeledGcEdge;
}

export interface GcGuardSiteInfo {
  readonly ownerFn: FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert;
  /** 仅当站点来自按 impl 展开的 trait 默认方法（或其内闭包）时设置，用于多 impl 隔离 */
  readonly ownerImpl?: ImplDecl;
  readonly astNode: object;
  readonly kind: GcGuardSiteKind;
  readonly capabilities: readonly GcGuardCapability[];
  readonly peeled?: PeeledGcEdge;
  readonly lvaluePeeled?: PeeledLValueGcEdge;
  readonly selfMode?: "Read" | "Reserve" | "Dynamic";
  readonly narrowNegated?: boolean;
  readonly span: SourceSpan;
  readonly entry: GcGuardAuditEntry;
}

export interface GcForIterPlan {
  readonly ownerImpl?: ImplDecl;
  readonly peeled: PeeledGcEdge;
  readonly prefix: PeeledGcForPrefix;
  readonly needsGuard: boolean;
  /** P-23b v1.2：借用用户 `iter fn` 额外经 `gc` 路径传入的只读实参整循环 `KB_Read` 守卫计划 */
  readonly extraGuards?: readonly { readonly peeled: PeeledGcEdge; readonly prefix: PeeledGcForPrefix }[];
}

export interface GcMatchAnchorPlan {
  readonly ownerImpl?: ImplDecl;
  readonly peeled: PeeledGcEdge;
}

export interface GcGuardSiteIndex {
  readonly sites: readonly GcGuardSiteInfo[];
  readonly byNode: ReadonlyMap<object, readonly GcGuardSiteInfo[]>;
  readonly byFn: ReadonlyMap<FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert, readonly GcGuardSiteInfo[]>;
  /** 按 impl 展开的 trait 默认方法守卫点位索引（ImplDecl → 默认 FnDecl / 内层 ClosureExpr → 守卫列表） */
  readonly byDefaultMethod: ReadonlyMap<ImplDecl, ReadonlyMap<FnDecl | Extract<Expr, { kind: "ClosureExpr" }>, readonly GcGuardSiteInfo[]>>;
  /** 经 gc 路径的 for §8.4 按槽位下标循环计划（含静态排除守卫的非 UniqueMove 容器，供 gen.ts 零副本消费） */
  readonly forGcIterByStmt?: ReadonlyMap<object, readonly GcForIterPlan[]>;
  /** 模式匹配经 gc 路径单次求值锚定计划（供 gen.ts 零副本消费） */
  readonly matchGcAnchorByExpr?: ReadonlyMap<object, readonly GcMatchAnchorPlan[]>;
}

/** 不依赖 JsGen 实例的只读分析上下文 */
export interface GcGuardCtx {
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly rawTypeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly simpleTypeAliases: ReadonlyMap<string, TypeExpr>;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly methods: ReadonlyMap<string, ReadonlyMap<string, readonly LowerMethodInfo[]>>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly userTraitSupertraits: ReadonlyMap<string, readonly string[]>;
  readonly constKeys: ReadonlySet<string>;
  readonly implConstKeys: ReadonlySet<string>;
  readonly implConstNames?: ReadonlySet<string>;
  readonly variants: ReadonlyMap<string, LowerVariantInfo>;
  readonly curFnDecl: FnDecl | null;
  readonly implTps: readonly TypeParam[];
  readonly implSelf: TypeExpr | null;
  readonly traitTps?: readonly TypeParam[];
  readonly traitArgs?: readonly TypeExpr[];
  readonly fnTypeParamNames: ReadonlySet<string>;
  readonly fnTypeSetParamNames: ReadonlySet<string>;
  readonly uncheckSeqs: ReadonlySet<string>;
  readonly lookupLocalType: (name: string) => TypeExpr | null;
  readonly hasLocal: (name: string) => boolean;
}

// ============================================================================
// 基础只读辅助（与 gen.ts 严格同口径）
// ============================================================================

export function isRangeExpr(e: Expr): boolean {
  return e.kind === "BinaryExpr" && (e.op === ".." || e.op === "..=");
}

export function resolveTypeInCtx(
  ctx: Pick<GcGuardCtx, "simpleTypeAliases" | "traitTps" | "traitArgs">,
  t: TypeExpr | null,
  seen: Set<string> = new Set(),
): TypeExpr | null {
  if (t === null) return null;
  const cur =
    ctx.traitTps !== undefined && ctx.traitTps.length > 0 && ctx.traitArgs !== undefined && ctx.traitArgs.length > 0
      ? substTypeParamsStatic(t, ctx.traitTps, ctx.traitArgs)
      : t;
  if (cur.kind === "TypeName" && (cur.segArgs[cur.segArgs.length - 1]?.length ?? 0) === 0) {
    const name = nomName(cur);
    const target = ctx.simpleTypeAliases.get(name);
    if (target !== undefined && !seen.has(name)) {
      seen.add(name);
      return resolveTypeInCtx(ctx, target, seen);
    }
  }
  return cur;
}

export function resolveTypeFullInCtx(
  ctx: Pick<GcGuardCtx, "simpleTypeAliases" | "rawTypeAliases" | "implSelf" | "traitTps" | "traitArgs">,
  t: TypeExpr,
): TypeExpr {
  const t0 =
    ctx.traitTps !== undefined && ctx.traitTps.length > 0 && ctx.traitArgs !== undefined && ctx.traitArgs.length > 0
      ? substTypeParamsStatic(t, ctx.traitTps, ctx.traitArgs)
      : t;
  const s = substSelfType(t0, ctx.implSelf);
  const x = expandAliasWithMap(s, ctx.rawTypeAliases);
  return resolveTypeInCtx(ctx, x) ?? x;
}

export function resolveOwnerNameInCtx(
  ctx: Pick<GcGuardCtx, "simpleTypeAliases"> & Partial<Pick<GcGuardCtx, "rawTypeAliases" | "boundAliasCtx">>,
  name: string,
): string {
  const seen = new Set<string>();
  let cur = name;
  while (!seen.has(cur)) {
    seen.add(cur);
    const t = ctx.simpleTypeAliases.get(cur);
    if (t !== undefined && t.kind === "TypeName" && t.path.length >= 1) {
      cur = nomName(t);
      continue;
    }
    if (ctx.boundAliasCtx?.boundAliases.has(cur)) break;
    const rawAl = ctx.rawTypeAliases?.get(cur);
    if (rawAl !== undefined && rawAl.targets.length === 1 && rawAl.targets[0]?.kind === "TypeName" && rawAl.targets[0].path.length >= 1) {
      cur = nomName(rawAl.targets[0]);
      continue;
    }
    break;
  }
  return cur;
}

export function memberTyInCtx(ctx: GcGuardCtx, host: TypeExpr, name: string): TypeExpr | null {
  let t = resolveTypeFullInCtx(ctx, host);
  while (t.kind === "TypeRef" || t.kind === "TypeNullable") t = resolveTypeFullInCtx(ctx, t.inner);
  if (t.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(name);
    return idx !== null ? (t.items[idx] ?? null) : null;
  }
  if (t.kind !== "TypeName") return null;
  const st = ctx.structs.get(nomName(t));
  const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === name);
  if (st === undefined || f?.kind !== "FieldDecl") return null;
  if (f.type.kind === "TypeName" && f.type.path.length === 1) {
    const i = st.typeParams.findIndex((tp) => tp.name === (f.type as TypeName).path[0]);
    if (i >= 0) return t.segArgs[t.segArgs.length - 1]?.[i] ?? null;
  }
  return f.type;
}

function visibleTypeParamInCtx(ctx: GcGuardCtx, name: string): TypeParam | null {
  const own = ctx.curFnDecl?.typeParams.find((tp) => tp.name === name && !tp.isConst);
  return own ?? ctx.implTps.find((tp) => tp.name === name && !tp.isConst) ?? null;
}

function staticOwnerOfInCtx(ctx: GcGuardCtx, t: Expr): { readonly raw: string; readonly owner: string } | null {
  if (t.kind === "IdentExpr") {
    return !ctx.hasLocal(t.name) ? { raw: t.name, owner: resolveOwnerNameInCtx(ctx, identName(t)) } : null;
  }
  if (t.kind === "FieldExpr" && t.declKey !== undefined) {
    return { raw: t.name, owner: resolveOwnerNameInCtx(ctx, unameOfKey(t.declKey)) };
  }
  return null;
}

/** 与 gen.ts:4064 staticPath(e) !== null 逐分支一致的纯判定 */
export function isStaticPathInCtx(ctx: GcGuardCtx, e: Extract<Expr, { kind: "FieldExpr" }>): boolean {
  const so = staticOwnerOfInCtx(ctx, e.target);
  if (so === null) return false;
  const rawName = so.raw;
  const identOwner = e.target.kind === "IdentExpr";
  if (identOwner && ctx.fnTypeSetParamNames.has(rawName)) return true;
  const owner = so.owner;
  const implId = e.inst?.call?.implId;
  if (
    implId !== undefined &&
    (ctx.implConstKeys.has(`${implId}#${e.name}`) ||
      (ctx.implConstNames !== undefined && (ctx.implConstNames.has(`${owner}.${e.name}`) || ctx.implConstNames.has(`${rawName}.${e.name}`))))
  ) {
    return true;
  }
  if (ctx.constKeys.has(`${owner}.${e.name}`) || ctx.constKeys.has(`${rawName}.${e.name}`)) return true;
  if (SCALARS.has(owner)) return true;
  if (identOwner && ctx.fnTypeParamNames.has(rawName)) return true;
  if (ctx.variants.has(`${owner}.${e.name}`) || ctx.variants.has(`${rawName}.${e.name}`)) return true;
  return false;
}

/** 与 gen.ts:5176 resolveExprGcTy 逐分支一致 */
export function resolveExprGcTyInCtx(ctx: GcGuardCtx, x: Expr): TypeExpr | null {
  const t = x.ty ?? null;
  if (t !== null) return resolveTypeInCtx(ctx, t);
  if (x.kind === "IdentExpr") {
    const dt = ctx.lookupLocalType(x.name);
    if (dt !== null) return resolveTypeInCtx(ctx, dt);
    return null;
  }
  if (x.kind === "SelfExpr") {
    const dt = ctx.lookupLocalType("self");
    if (dt !== null) return resolveTypeInCtx(ctx, dt);
    return null;
  }
  if (x.kind === "FieldExpr" && !isStaticPathInCtx(ctx, x)) {
    const tt = resolveExprGcTyInCtx(ctx, x.target);
    return tt !== null ? resolveTypeInCtx(ctx, memberTyInCtx(ctx, tt, x.name)) : null;
  }
  if (x.kind === "OptChainExpr") {
    const tt = resolveExprGcTyInCtx(ctx, x.target);
    const mt = tt !== null ? resolveTypeInCtx(ctx, memberTyInCtx(ctx, tt, x.name)) : null;
    if (mt === null) return null;
    return mt.kind === "TypeNullable" ? mt : ({ kind: "TypeNullable", inner: mt, span: x.span } as TypeExpr);
  }
  if (x.kind === "UnaryExpr" && x.op === "*") {
    let ot = resolveExprGcTyInCtx(ctx, x.operand);
    if (ot !== null && ot.kind === "TypeNullable") ot = resolveTypeInCtx(ctx, ot.inner);
    return ot !== null && ot.kind === "TypeRef" ? resolveTypeInCtx(ctx, ot.inner) : null;
  }
  if (x.kind === "IndexExpr" && !isRangeExpr(x.index)) {
    let tt = resolveExprGcTyInCtx(ctx, x.target);
    while (tt !== null && (tt.kind === "TypeNullable" || tt.kind === "TypeRef")) tt = resolveTypeInCtx(ctx, tt.inner);
    if (tt === null) return null;
    if (tt.kind === "TypeArray" || tt.kind === "TypeSlice") return resolveTypeInCtx(ctx, tt.elem);
    if (tt.kind === "TypeName" && (nomName(tt) === "Vec" || nomName(tt) === "InlineBuf")) {
      return resolveTypeInCtx(ctx, tt.segArgs[tt.segArgs.length - 1]?.[0] ?? null);
    }
    return null;
  }
  return null;
}

/** 与 gen.ts:426 resolveExprArenaTy 一致 */
function resolveExprArenaTyInCtx(ctx: GcGuardCtx, x: Expr): TypeExpr | null {
  const t = x.ty ?? null;
  if (t !== null) return resolveTypeInCtx(ctx, t);
  if (x.kind === "IdentExpr") {
    const dt = ctx.lookupLocalType(x.name);
    if (dt !== null) return resolveTypeInCtx(ctx, dt);
  }
  return null;
}

function isNullLitExpr(e: Expr): boolean {
  return e.kind === "NullExpr" || (e.kind === "LiteralExpr" && (e.litKind as string) === "null");
}

// ============================================================================
// 迁自 backend/js/gen.ts 的 11 个纯分析函数（判定分支逐条一致）
// ============================================================================

/** 1. 原 gen.ts:5218 —— 判定类型在投影位置是否作为强 gc 共享边（含窄化后的 gc? T 与 OptChainExpr 左侧 gc? T，排除 gc(weak)） */
export function asStrongGcForProjection(
  ctx: Pick<GcGuardCtx, "simpleTypeAliases">,
  ty: TypeExpr | null,
): Extract<TypeExpr, { kind: "TypeRef" }> | null {
  const r = resolveTypeInCtx(ctx, ty);
  if (r === null) return null;
  if (isStrongGc(r)) return r;
  if (isGcWeak(r)) return null;
  if (r.kind === "TypeNullable") {
    const inner = resolveTypeInCtx(ctx, r.inner);
    if (inner !== null && isStrongGc(inner)) return inner;
  }
  return null;
}

/** 2. 原 gen.ts:5231 —— 引理 W 统一 O 定位算法（覆盖 FieldExpr / OptChainExpr / IndexExpr / UnaryExpr("*")，失败关闭） */
export function peelLastGcEdge(ctx: GcGuardCtx, e: Expr): PeeledGcEdge | null {
  const revSuffix: PeeledGcSuffixSeg[] = [];
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "FieldExpr") {
      if (isStaticPathInCtx(ctx, cur)) return null;
      const tt = resolveExprGcTyInCtx(ctx, cur.target);
      const gcTy = asStrongGcForProjection(ctx, tt);
      revSuffix.push({ kind: "field", name: cur.name, targetTy: tt });
      if (gcTy !== null) {
        return { gcExpr: cur.target, gcTy, nullable: false, suffix: revSuffix.reverse() };
      }
      cur = cur.target;
      continue;
    }
    if (cur.kind === "OptChainExpr") {
      const tt = resolveExprGcTyInCtx(ctx, cur.target);
      const gcTy = asStrongGcForProjection(ctx, tt);
      revSuffix.push({ kind: "optField", name: cur.name, targetTy: tt });
      if (gcTy !== null) {
        return { gcExpr: cur.target, gcTy, nullable: true, suffix: revSuffix.reverse() };
      }
      cur = cur.target;
      continue;
    }
    if (cur.kind === "IndexExpr") {
      if (isRangeExpr(cur.index)) return null;
      const tt = resolveExprGcTyInCtx(ctx, cur.target);
      const gcTy = asStrongGcForProjection(ctx, tt);
      const unchk = cur.target.kind === "IdentExpr" && ctx.uncheckSeqs.has(cur.target.name);
      revSuffix.push({ kind: "index", index: cur.index, unchk });
      if (gcTy !== null) {
        return { gcExpr: cur.target, gcTy, nullable: false, suffix: revSuffix.reverse() };
      }
      cur = cur.target;
      continue;
    }
    if (cur.kind === "UnaryExpr" && cur.op === "*") {
      const tt = resolveExprGcTyInCtx(ctx, cur.operand);
      const gcTy = asStrongGcForProjection(ctx, tt);
      if (gcTy !== null) {
        return { gcExpr: cur.operand, gcTy, nullable: false, suffix: revSuffix.reverse() };
      }
      revSuffix.push({ kind: "deref" });
      cur = cur.operand;
      continue;
    }
    switch (cur.kind) {
      case "IdentExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "OldExpr":
      case "CallExpr":
      case "ConstructExpr":
      case "NewExpr":
      case "LiteralExpr":
      case "InterpStringExpr":
      case "NullExpr":
      case "ArrayLitExpr":
      case "TupleExpr":
      case "ClosureExpr":
      case "IfExpr":
      case "MatchExpr":
      case "CatchExpr":
      case "CastExpr":
      case "BinaryExpr":
      case "PropagateExpr":
      case "UnaryExpr":
      case "IsTestExpr":
      case "TypeQueryExpr":
      case "OwnExpr":
      case "DivergeExpr":
      case "AwaitExpr":
      case "SpinExpr":
      case "ConstBlockExpr":
      case "ErrorExpr":
        return null;
      default:
        // 设计卡 FC-13：未识别的表达式投影节点绝不静默跳过守卫
        throw new LowerUnsupportedError(
          "UNKNOWN_EXPR_NODE",
          `gc O 定位遇到未识别表达式节点 ${(cur as { kind?: string }).kind ?? "?"}`,
          e.span,
        );
    }
  }
}

/** 3. 原 gen.ts:5331 —— `for` §8.4 迭代源 O 定位：顶层本身为强 gc 或经 gc 路径到达的容器 */
export function peelGcForIter(ctx: GcGuardCtx, e: Expr): PeeledGcEdge | null {
  const directGc = asStrongGcForProjection(ctx, resolveExprGcTyInCtx(ctx, e));
  if (directGc !== null) {
    return { gcExpr: e, gcTy: directGc, nullable: false, suffix: [] };
  }
  return peelLastGcEdge(ctx, e);
}

/** 4. 原 gen.ts:5340 —— 将 `for` §8.4 迭代源的 gcExpr 剥离为“循环稳定根 + 每轮重走的投影前缀” */
export function peelGcForPrefix(ctx: GcGuardCtx, e: Expr): PeeledGcForPrefix {
  const rev: PeeledGcForPrefixSeg[] = [];
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "FieldExpr" && !isStaticPathInCtx(ctx, cur)) {
      const tgtArena = resolveExprArenaTyInCtx(ctx, cur.target);
      if (tgtArena !== null && isArenaRef(tgtArena)) break;
      rev.push({ kind: "field", targetTy: resolveExprGcTyInCtx(ctx, cur.target), name: cur.name });
      cur = cur.target;
      continue;
    }
    if (cur.kind === "UnaryExpr" && cur.op === "*") {
      rev.push({ kind: "deref" });
      cur = cur.operand;
      continue;
    }
    if (cur.kind === "IndexExpr") {
      const tgtArena = resolveExprArenaTyInCtx(ctx, cur.target);
      if (tgtArena !== null && isArenaRef(tgtArena)) break;
      const unchk = cur.target.kind === "IdentExpr" && ctx.uncheckSeqs.has(cur.target.name);
      rev.push({ kind: "index", index: cur.index, unchk });
      cur = cur.target;
      continue;
    }
    break;
  }
  return { root: cur, segs: rev.reverse() };
}

/** 5. 原 gen.ts:5440 —— 统一方法 self 模态判定（含 T?.take() 走 Reserve → Write） */
export function resolveMethodSelfMode(
  ctx: GcGuardCtx,
  recvTy: TypeExpr | null,
  methodName: string,
  callExpr: Extract<Expr, { kind: "CallExpr" }>,
): "Read" | "Reserve" | "Dynamic" {
  let r = resolveTypeInCtx(ctx, recvTy);
  if (r !== null && r.kind === "TypeNullable" && methodName === "take") {
    return "Reserve";
  }
  if (r !== null && r.kind === "TypeNullable") {
    r = resolveTypeInCtx(ctx, r.inner);
  }
  if (r !== null && r.kind === "TypeRef" && (r.ctor === "heap" || (isStrongGc(r) && !isGcRefBuiltinMethod(methodName)))) {
    r = resolveTypeInCtx(ctx, r.inner);
  }
  if (r !== null) {
    // 1) 内建方法表单一真值源（sema/builtin_index.ts）
    const hk = builtinHostKeyAndArgs(r);
    if (hk !== null) {
      const bm = lookupBuiltinMethod(hk.host, methodName);
      if (bm !== undefined) return bm.recvMode === "mut" ? "Reserve" : "Read";
    }
    // 2) 用户方法表（按 implId 或单候选或全候选一致模态）
    if (r.kind === "TypeName") {
      const owner = resolveOwnerNameInCtx(ctx, nomName(r));
      const infos = ctx.methods.get(owner)?.get(methodName);
      if (infos !== undefined && infos.length > 0) {
        const ci = callExpr.inst?.call;
        let pool: readonly LowerMethodInfo[] = infos;
        if (ci?.traitDeclKey !== undefined) {
          if (ci.traitDeclKey === null) {
            const inh = infos.filter((i) => i.traitDeclKey === null);
            const byMod = ci.implModKey !== undefined ? inh.filter((i) => i.implModKey === ci.implModKey) : [];
            pool = byMod.length > 0 ? byMod : (inh.length > 0 ? inh : infos);
          } else {
            const tk = ci.traitDeclKey;
            const byTrait = infos.filter((i) => i.traitDeclKey === tk && i.viaDefault !== true);
            if (byTrait.length > 0) {
              const byMod = ci.implModKey !== undefined ? byTrait.filter((i) => i.implModKey === ci.implModKey) : [];
              pool = byMod.length > 0 ? byMod : byTrait;
            } else {
              const cov =
                ci.viaDefault !== true
                  ? infos.filter((i) => i.traitDeclKey === null && inherentMethodCoversTraitImpl(i.implModKey ?? "", i.decl.vis, ci.implModKey ?? ""))
                  : [];
              if (cov.length > 0) {
                pool = cov;
              } else {
                const def = infos.filter((i) => i.traitDeclKey === tk && i.viaDefault === true);
                const byMod = ci.implModKey !== undefined ? def.filter((i) => i.implModKey === ci.implModKey) : [];
                pool = byMod.length > 0 ? byMod : (def.length > 0 ? def : infos);
              }
            }
          }
        }
        const implId = ci?.implId;
        const byId = implId !== undefined && implId !== "" ? pool.filter((i) => i.implId === implId) : [];
        const hit = byId.length === 1 ? byId[0] : (pool.length === 1 ? pool[0] : undefined);
        if (hit !== undefined) {
          return hit.decl.params.find((p) => p.isSelf)?.mode === "mut" ? "Reserve" : "Read";
        }
        const modes = new Set(pool.map((i) => i.decl.params.find((p) => p.isSelf)?.mode === "mut"));
        if (modes.size === 1) return modes.has(true) ? "Reserve" : "Read";
      }
      // 泛型形参约束上的方法
      const fnTp = visibleTypeParamInCtx(ctx, nomName(r));
      if (fnTp !== null && !fnTp.isConst) {
        const exp = expandTypeParamConstraints(fnTp, ctx.boundAliasCtx);
        const tm = findTraitNamesMethodSelfMode(ctx, exp.traits.map((tr) => tr.key), methodName);
        if (tm !== null) return tm;
      }
    }
    // 3) gc dyn Trait 虚调用（查 TraitDecl 及其 supertrait）
    if (r.kind === "TypeDyn") {
      const tm = findTraitNamesMethodSelfMode(ctx, [nomName(r.target)], methodName);
      if (tm !== null) return tm;
    }
    // 4) 通用只读观测方法
    if (methodName === "dyn_type_id" || methodName === "format" || methodName === "clone" || methodName === "eq" || methodName === "hash") {
      return "Read";
    }
  }
  return "Dynamic";
}

/** 6. 原 gen.ts:5497 —— 沿 trait 及其 supertrait 链查方法 self 模态 */
export function findTraitNamesMethodSelfMode(
  ctx: Pick<GcGuardCtx, "traits" | "userTraitSupertraits" | "simpleTypeAliases">,
  traitNames: readonly string[],
  methodName: string,
): "Read" | "Reserve" | null {
  const visited = new Set<string>();
  const queue = [...traitNames];
  while (queue.length > 0) {
    const tn = queue.shift()!;
    if (visited.has(tn)) continue;
    visited.add(tn);
    const td = ctx.traits.get(tn) ?? ctx.traits.get(resolveOwnerNameInCtx(ctx, tn));
    if (td !== undefined) {
      const m = td.members.find((x): x is FnDecl => x.kind === "FnDecl" && x.name === methodName);
      if (m !== undefined) {
        return m.params.find((p) => p.isSelf)?.mode === "mut" ? "Reserve" : "Read";
      }
      const sups = ctx.userTraitSupertraits.get(td.name) ?? ctx.userTraitSupertraits.get(tn) ?? [];
      for (const s of sups) queue.push(s);
    }
  }
  return null;
}

/** 7. 原 gen.ts:5585 —— LValue 写路径步进类型跟踪 */
export function advanceLValueTy(ctx: GcGuardCtx, ty: TypeExpr | null, seg: LValue["path"][number]): TypeExpr | null {
  if (ty === null) return null;
  if (seg.kind === "field") return memberTyInCtx(ctx, ty, seg.name);
  if (seg.kind === "index") {
    let r = resolveTypeInCtx(ctx, ty);
    while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = resolveTypeInCtx(ctx, r.inner);
    if (r === null) return null;
    if (r.kind === "TypeArray" || r.kind === "TypeSlice") return r.elem;
    if (r.kind === "TypeName" && (nomName(r) === "Vec" || nomName(r) === "InlineBuf")) return r.segArgs[r.segArgs.length - 1]?.[0] ?? null;
    return null;
  }
  if (seg.kind === "deref") {
    let r = resolveTypeInCtx(ctx, ty);
    if (r !== null && r.kind === "TypeNullable") r = resolveTypeInCtx(ctx, r.inner);
    return r !== null && r.kind === "TypeRef" ? (resolveTypeInCtx(ctx, r.inner) ?? r.inner) : null;
  }
  if (seg.kind === "PlaceCall") {
    const r = resolveTypeInCtx(ctx, ty);
    return r !== null && r.kind === "TypeRef" ? (resolveTypeInCtx(ctx, r.inner) ?? r.inner) : null;
  }
  return null;
}

/** 8. 原 gen.ts:5608 —— LValue 写路径的 O 定位 */
export function peelLastGcEdgeInLValue(
  ctx: GcGuardCtx,
  t: LValue,
  baseCell: string,
): PeeledLValueGcEdge | null {
  let ty: TypeExpr | null = ctx.lookupLocalType(baseCell);
  let lastGcIdx = -1;
  let pointeeTy: TypeExpr | null = null;
  for (let i = 0; i < t.path.length; i++) {
    const seg = t.path[i]!;
    if (seg.kind !== "PlaceCall") {
      const gcTy = asStrongGcForProjection(ctx, ty);
      if (gcTy !== null) {
        lastGcIdx = i;
        pointeeTy = resolveTypeInCtx(ctx, gcTy.inner) ?? gcTy.inner;
      }
    }
    ty = advanceLValueTy(ctx, ty, seg);
  }
  if (lastGcIdx < 0) return null;
  const isDerefEnd = lastGcIdx === t.path.length - 1 && t.path[lastGcIdx]!.kind === "deref";
  return { lastGcIdx, pointeeTy, isDerefEnd };
}

/** 9. 原 gen.ts:5694 —— 与 decl_check placeKey 严格同口径：仅 IdentExpr / SelfExpr / FieldExpr 链可形成静态可空窄化区间 */
export function isNarrowPlacePath(ctx: GcGuardCtx, e: Expr): boolean {
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "IdentExpr" || cur.kind === "SelfExpr") return true;
    if (cur.kind === "FieldExpr") {
      if (isStaticPathInCtx(ctx, cur)) return false;
      cur = cur.target;
      continue;
    }
    return false;
  }
}

/** 10. 原 gen.ts:5712 —— 提取经 gc 路径的可空窄化条件（排除 OptChainExpr、栈局部 gc? T 与 gc(weak)） */
export function extractGcNarrowTarget(ctx: GcGuardCtx, c: Expr): GcNarrowTarget | null {
  if (c.kind === "UnaryExpr" && c.op === "!") {
    const inner = extractGcNarrowTarget(ctx, c.operand);
    return inner !== null ? { ...inner, negated: !inner.negated } : null;
  }
  if (c.kind !== "BinaryExpr" || (c.op !== "!=" && c.op !== "==")) return null;
  let target: Expr | null = null;
  if (isNullLitExpr(c.right)) target = c.left;
  else if (isNullLitExpr(c.left)) target = c.right;
  if (target === null || !isNarrowPlacePath(ctx, target)) return null;
  const tgtTy = resolveExprGcTyInCtx(ctx, target);
  if (tgtTy === null || tgtTy.kind !== "TypeNullable") return null;
  const peeled = peelLastGcEdge(ctx, target);
  if (peeled === null || peeled.nullable) return null;
  return { expr: target, negated: c.op === "==", peeled };
}

/** 11. 原 gen.ts:5763 —— 判断闭包是否存在经 gc 路径的借用捕获（排除 copy / own 与 arena mut 路径） */
export function closureHasGcBorrowCaptures(ctx: GcGuardCtx, e: Extract<Expr, { kind: "ClosureExpr" }>): boolean {
  const arenaResolver = (x: Expr): TypeExpr | null => resolveExprArenaTyInCtx(ctx, x);
  return e.captures.some((c) => {
    if (c.init === null || c.mode === "copy" || c.mode === "own") return false;
    if (c.mode === "mut" && lastArenaIndirectionInExpr(c.init, arenaResolver) !== null) return false;
    const peeled = peelLastGcEdge(ctx, c.init);
    return peeled !== null && !peeled.nullable;
  });
}

// ============================================================================
// 全模块隐式守卫点位分析与 next/03 §8.6 #10 调试审计报告生成
// ============================================================================

export interface GuardAnalysisInput {
  readonly files: readonly ModuleFile[];
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl | ErrorDecl>;
  readonly rawTypeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly simpleTypeAliases: ReadonlyMap<string, TypeExpr>;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly methods: ReadonlyMap<string, ReadonlyMap<string, readonly LowerMethodInfo[]>>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly userTraitSupertraits: ReadonlyMap<string, readonly string[]>;
  readonly constKeys: ReadonlySet<string>;
  readonly implConstKeys: ReadonlySet<string>;
  readonly implConstNames?: ReadonlySet<string>;
  readonly variants: ReadonlyMap<string, LowerVariantInfo>;
  readonly predIndex: PredIndex;
}

function formatSite(span: SourceSpan): string {
  return `${span.file}:${span.startLine}:${span.startCol}`;
}

function printLValue(lv: LValue): string {
  let out = lv.base;
  for (const seg of lv.path) {
    if (seg.kind === "field") out = `${out}.${seg.name}`;
    else if (seg.kind === "index") out = `${out}[${printExpr(seg.index, 0, "")}]`;
    else if (seg.kind === "deref") out = `*${out}`;
    else if (seg.kind === "PlaceCall") out = `${out}.${seg.name}()?`;
  }
  return out;
}

/**
 * D406 / FC-6 闭世界用户 Eq / Ord / `@operator("==")` 收集索引（单一真值源，供 gc_guards 与 gc_roots 共用）：
 * 扫描全部输入文件中的 ImplDecl（展开目标别名后取类型头），纳入：
 * - `impl Eq for T` / `impl Ord for T`（含泛型 `impl<T> Eq for W<T>` 的类型头 `W`）；
 * - 固有或 trait impl 成员（含 trait 默认方法织入）上的 `@operator("==")`。
 */
export interface ManualEqOrdIndex {
  readonly eqTypes: ReadonlySet<string>;
  readonly ordTypes: ReadonlySet<string>;
}

export function collectManualEqOrdTypes(
  files: readonly ModuleFile[],
  traits: ReadonlyMap<string, TraitDecl>,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
): ManualEqOrdIndex {
  const eqTypes = new Set<string>();
  const ordTypes = new Set<string>();
  for (const f of files) {
    for (const it of f.items) {
      if (it.kind !== "ImplDecl") continue;
      const target = resolveImplTargetType(it, typeAliases);
      const owner =
        target.kind === "TypeName"
          ? nomName(target)
          : target.kind === "TypeSlice"
            ? (target.mutable ? "mut []" : "[]")
            : target.kind === "TypeArray"
              ? "arr"
              : nomName(it.target);
      if (it.forType !== null) {
        const trName = nomName(it.target);
        if (trName === "Eq") eqTypes.add(owner);
        if (trName === "Ord") ordTypes.add(owner);
        const trait = traits.get(trName);
        for (const m of it.members) {
          if (m.kind === "FnDecl" && operatorOf(m, traitMemberOf(trait, m)) === "==") {
            eqTypes.add(owner);
          }
        }
        if (trait !== undefined) {
          for (const tm of trait.members) {
            if (tm.kind === "FnDecl" && tm.body !== null && operatorOf(tm, null) === "==") {
              eqTypes.add(owner);
            }
          }
        }
      } else {
        for (const m of it.members) {
          if (m.kind === "FnDecl" && operatorOf(m, null) === "==") {
            eqTypes.add(owner);
          }
        }
      }
    }
  }
  return { eqTypes, ordTypes };
}

/**
 * D406 / FC-6 失败关闭判等/比较安全点谓词：判定 `==`/`!=`（mode="eq"）或 `< <= > >=`（mode="ord"）
 * 在给定操作数类型上是否可能触发用户代码（自定义 `impl Eq`/`impl Ord`/`@operator("==")` 或其嵌套字段/变体载荷）。
 * 规则：不剥离 `gc`/`weak`/`handle`/`arena`（指针/句柄判等不调用户算符）；未知类型/泛型形参/`dyn`/递归环一律返回 true（fail-closed）。
 */
export function typeMayHaveUserEqOrOrd(
  ty: TypeExpr | null,
  mode: "eq" | "ord",
  structs: ReadonlyMap<string, StructDecl>,
  enums: ReadonlyMap<string, EnumDecl | ErrorDecl>,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  manualEqOrd: ManualEqOrdIndex,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  if (ty === null) return true;
  const r = expandAliasWithMap(ty, typeAliases);
  switch (r.kind) {
    case "TypeNullable":
      return typeMayHaveUserEqOrOrd(r.inner, mode, structs, enums, typeAliases, manualEqOrd, seen);
    case "TypeArray":
    case "TypeSlice":
      return typeMayHaveUserEqOrOrd(r.elem, mode, structs, enums, typeAliases, manualEqOrd, seen);
    case "TypeTuple":
      return r.items.some((x) => typeMayHaveUserEqOrOrd(x, mode, structs, enums, typeAliases, manualEqOrd, seen));
    case "TypeRef":
      // gc / weak / handle / arena 判等为句柄/指针身份比较，不触发用户 Eq/Ord；heap 值可能解引用比较
      if (r.ctor === "heap") {
        return typeMayHaveUserEqOrOrd(r.inner, mode, structs, enums, typeAliases, manualEqOrd, seen);
      }
      return false;
    case "TypeResult":
      return typeMayHaveUserEqOrOrd(r.ok, mode, structs, enums, typeAliases, manualEqOrd, seen);
    case "TypeFn":
      return false;
    case "TypeDyn":
      return true;
    case "TypeName": {
      const n = nomName(r);
      if (
        SCALARS.has(n) ||
        n === "str" ||
        n === "String" ||
        n === "StringBuf" ||
        n === "FmtError" ||
        n === "literal" ||
        n === "void" ||
        n === "never" ||
        n === "Ordering" ||
        n === "FaultCode"
      ) {
        return false;
      }
      const args = r.segArgs[r.segArgs.length - 1] ?? [];
      if (
        (n === "Vec" || n === "SlotBuf" || n === "InlineBuf" || n === "Range" || n === "RangeInclusive" || n === "SlotPut") &&
        !structs.has(n) &&
        !enums.has(n)
      ) {
        if (args.length === 0) return true;
        const checkArgs = n === "InlineBuf" ? args.slice(0, 1) : args;
        return checkArgs.some((a) => typeMayHaveUserEqOrOrd(a, mode, structs, enums, typeAliases, manualEqOrd, seen));
      }
      if (mode === "eq" && manualEqOrd.eqTypes.has(n)) return true;
      if (mode === "ord" && manualEqOrd.ordTypes.has(n)) return true;
      if (seen.has(n)) return true;
      const nextSeen = new Set(seen);
      nextSeen.add(n);
      const st = structs.get(n);
      if (st !== undefined) {
        const tps = st.typeParams.filter((tp) => !tp.isConst);
        if (tps.length > 0 && args.length !== st.typeParams.length) return true;
        for (const m of st.members) {
          if (m.kind !== "FieldDecl") continue;
          const ft = st.typeParams.length > 0 ? substTypeParamsStatic(m.type, st.typeParams, args) : m.type;
          if (typeMayHaveUserEqOrOrd(ft, mode, structs, enums, typeAliases, manualEqOrd, nextSeen)) return true;
        }
        return false;
      }
      const en = enums.get(n);
      if (en !== undefined) {
        if (en.kind === "ErrorDecl") return false;
        const tps = en.typeParams.filter((tp) => !tp.isConst);
        if (tps.length > 0 && args.length !== en.typeParams.length) return true;
        for (const v of en.variants) {
          if (v.tuplePayload !== null) {
            for (const p of v.tuplePayload) {
              const pt = en.typeParams.length > 0 ? substTypeParamsStatic(p, en.typeParams, args) : p;
              if (typeMayHaveUserEqOrOrd(pt, mode, structs, enums, typeAliases, manualEqOrd, nextSeen)) return true;
            }
          }
          if (v.recordPayload !== null) {
            for (const f of v.recordPayload) {
              const ft = en.typeParams.length > 0 ? substTypeParamsStatic(f.type, en.typeParams, args) : f.type;
              if (typeMayHaveUserEqOrOrd(ft, mode, structs, enums, typeAliases, manualEqOrd, nextSeen)) return true;
            }
          }
        }
        return false;
      }
      // 未识别名（泛型形参 T、抽象投影 T.Item 或外部未载入类型）：失败关闭
      return true;
    }
    default:
      return true;
  }
}

export function hasUserBinaryOperatorInCtx(
  ctx: GcGuardCtx,
  left: Expr,
  right: Expr,
  op: string,
  manualEqOrd: ManualEqOrdIndex,
): boolean {
  if (op === "&&" || op === "||" || op === ".." || op === "..=" || op === "??") return false;
  if (op === "==" || op === "!=") {
    if (left.kind === "NullExpr" || right.kind === "NullExpr") return false;
    const lt = resolveExprGcTyInCtx(ctx, left);
    const rt = resolveExprGcTyInCtx(ctx, right);
    return (
      typeMayHaveUserEqOrOrd(lt, "eq", ctx.structs, ctx.enums, ctx.rawTypeAliases, manualEqOrd) ||
      typeMayHaveUserEqOrOrd(rt, "eq", ctx.structs, ctx.enums, ctx.rawTypeAliases, manualEqOrd)
    );
  }
  if (op === "<" || op === "<=" || op === ">" || op === ">=") {
    const lt = resolveExprGcTyInCtx(ctx, left);
    return typeMayHaveUserEqOrOrd(lt, "ord", ctx.structs, ctx.enums, ctx.rawTypeAliases, manualEqOrd);
  }
  let r = resolveExprGcTyInCtx(ctx, left);
  while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = resolveTypeInCtx(ctx, r.inner);
  if (r === null) return true;
  if (r.kind !== "TypeName") return false;
  const owner = resolveOwnerNameInCtx(ctx, nomName(r));
  if (SCALARS.has(owner) || owner === "String" || owner === "str") return false;
  return true;
}

export function hasUserUnaryOperatorInCtx(ctx: GcGuardCtx, ty: TypeExpr | null, op: string): boolean {
  if (op === "*") return false;
  let r = resolveTypeInCtx(ctx, ty);
  while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = resolveTypeInCtx(ctx, r.inner);
  if (r === null) return op === "-" || op === "~";
  if (r.kind !== "TypeName") return false;
  const owner = resolveOwnerNameInCtx(ctx, nomName(r));
  if (SCALARS.has(owner)) return false;
  return ctx.structs.has(owner) || ctx.enums.has(owner) || !SCALARS.has(owner);
}

/** D406 / FC-5：判定下标宿主类型是否可能触发用户 `@operator("[]")` / `@operator("[]=")`（内置序列/容器返回 false，未知类型失败关闭 true） */
export function hasUserIndexTargetInCtx(ctx: GcGuardCtx, targetTy: TypeExpr | null): boolean {
  let r = resolveTypeInCtx(ctx, targetTy);
  while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = resolveTypeInCtx(ctx, r.inner);
  if (r === null) return true;
  if (r.kind === "TypeArray" || r.kind === "TypeSlice") return false;
  if (r.kind === "TypeName") {
    const owner = resolveOwnerNameInCtx(ctx, nomName(r));
    if (SCALARS.has(owner) || owner === "String" || owner === "str") return false;
    if ((owner === "Vec" || owner === "SlotBuf" || owner === "InlineBuf") && !ctx.structs.has(owner)) return false;
    return true;
  }
  return false;
}

/** D406 / FC-5：判定 AssignStmt 是否含用户 `@operator("[]")` / `@operator("[]=")` 或用户复合赋值 `op=` */
export function hasUserAssignOpInCtx(
  ctx: GcGuardCtx,
  s: Extract<Stmt, { kind: "AssignStmt" }>,
): { readonly hasUserAssignOp: boolean; readonly userIndexSegs: readonly boolean[] } {
  let curTy: TypeExpr | null = ctx.lookupLocalType(s.target.base);
  const userIndexSegs: boolean[] = [];
  for (const seg of s.target.path) {
    if (seg.kind === "index") {
      userIndexSegs.push(hasUserIndexTargetInCtx(ctx, curTy));
    } else {
      userIndexSegs.push(false);
    }
    curTy = advanceLValueTy(ctx, curTy, seg);
  }
  let compoundIsUser = false;
  if (s.op !== "=") {
    let r = resolveTypeInCtx(ctx, curTy);
    while (r !== null && (r.kind === "TypeNullable" || r.kind === "TypeRef")) r = resolveTypeInCtx(ctx, r.inner);
    if (r === null) {
      compoundIsUser = true;
    } else if (r.kind === "TypeName") {
      const owner = resolveOwnerNameInCtx(ctx, nomName(r));
      compoundIsUser = !(SCALARS.has(owner) || owner === "String" || owner === "str");
    }
  }
  const lastSegIsUserIdx = userIndexSegs.length > 0 && userIndexSegs[userIndexSegs.length - 1] === true;
  return {
    hasUserAssignOp: compoundIsUser || lastSegIsUserIdx,
    userIndexSegs,
  };
}

/** 提取模式中的全部绑定及其推导类型（与 gen.ts:3059 patNames 同口径） */
export function extractPatternBindings(
  ctx: GcGuardCtx,
  p: Pattern,
  hostTy: TypeExpr | null,
  inheritOwn = false,
): { readonly name: string; readonly own: boolean; readonly ty: TypeExpr | null; readonly node: Pattern }[] {
  const rty = resolveTypeInCtx(ctx, hostTy);
  switch (p.kind) {
    case "PatternBinding":
      return [{ name: p.name, own: p.mode === "own" || inheritOwn, ty: rty, node: p }];
    case "PatternSome":
      return extractPatternBindings(ctx, p.inner, rty !== null && rty.kind === "TypeNullable" ? rty.inner : null);
    case "PatternOk":
      return extractPatternBindings(ctx, p.inner, rty !== null && rty.kind === "TypeResult" ? rty.ok : null);
    case "PatternErr":
      return extractPatternBindings(ctx, p.inner, null);
    case "PatternTuple": {
      const out: { readonly name: string; readonly own: boolean; readonly ty: TypeExpr | null; readonly node: Pattern }[] = [];
      p.items.forEach((it, i) => {
        const itemTy = rty !== null && rty.kind === "TypeTuple" ? (rty.items[i] ?? null) : null;
        out.push(...extractPatternBindings(ctx, it, itemTy));
      });
      return out;
    }
    case "PatternVariant": {
      const out: { readonly name: string; readonly own: boolean; readonly ty: TypeExpr | null; readonly node: Pattern }[] = [];
      const pv = variantPathOf(p.type);
      const vName = pv.member;
      let ownerName: string | null =
        pv.owner !== null
          ? resolveOwnerNameInCtx(ctx, pv.owner)
          : rty !== null && rty.kind === "TypeName"
            ? resolveOwnerNameInCtx(ctx, nomName(rty))
            : null;
      if (ownerName === null) {
        for (const v of ctx.variants.values()) {
          if (v.name === vName) {
            ownerName = v.owner;
            break;
          }
        }
      }
      const vInfo = ownerName !== null ? ctx.variants.get(`${ownerName}.${vName}`) : undefined;
      const enumDecl = ownerName !== null ? ctx.enums.get(ownerName) : undefined;
      const enumArgs = rty !== null && rty.kind === "TypeName" ? (rty.segArgs[rty.segArgs.length - 1] ?? []) : [];
      const sub = (t: TypeExpr | null): TypeExpr | null =>
        t !== null && enumDecl !== undefined && enumDecl.kind === "EnumDecl" && enumDecl.typeParams.length > 0 && enumArgs.length > 0
          ? substTypeParamsStatic(t, enumDecl.typeParams, enumArgs)
          : t;
      (p.tuple ?? []).forEach((t, i) => {
        let pt = sub(vInfo?.tupleTypes?.[i] ?? null);
        if (pt === null && vInfo === undefined && rty !== null && isStrongGc(rty) && rty.inner.kind === "TypeDyn") {
          pt = { kind: "TypeRef", ctor: "gc", params: [], inner: p.type, span: p.span } as unknown as TypeExpr;
        }
        out.push(...extractPatternBindings(ctx, t, pt));
      });
      for (const f of p.record ?? []) {
        const ft =
          sub(vInfo?.recordTypes?.find((x) => x.name === f.name)?.type ?? null) ??
          (rty !== null ? memberTyInCtx(ctx, rty, f.name) : null);
        if (f.pattern === null) out.push({ name: f.name, own: f.mode === "own", ty: ft, node: p });
        else out.push(...extractPatternBindings(ctx, f.pattern, ft, f.mode === "own"));
      }
      return out;
    }
    default:
      return [];
  }
}

/** 推导 LValue 路径上末个强 gc 对象的类型文本（供审计报告 targetGcType 使用） */
function lvalueTargetGcType(ctx: GcGuardCtx, lv: LValue, lastGcIdx: number): TypeExpr | null {
  let ty: TypeExpr | null = ctx.lookupLocalType(lv.base);
  for (let i = 0; i < lastGcIdx; i++) {
    ty = advanceLValueTy(ctx, ty, lv.path[i]!);
  }
  return asStrongGcForProjection(ctx, ty);
}

/** 从迭代容器类型推导元素类型（供 for_unique_iter 与循环绑定兜底） */
export function inferIterElemType(ctx: GcGuardCtx, iterExpr: Expr): TypeExpr | null {
  let t = resolveExprGcTyInCtx(ctx, iterExpr);
  while (t !== null && (t.kind === "TypeNullable" || t.kind === "TypeRef")) t = resolveTypeInCtx(ctx, t.inner);
  if (t === null) return null;
  if (t.kind === "TypeArray" || t.kind === "TypeSlice") return resolveTypeInCtx(ctx, t.elem);
  if (t.kind === "TypeName") {
    const n = nomName(t);
    if (((n === "Vec" || n === "SlotBuf" || n === "InlineBuf") && !ctx.structs.has(n)) || n === "Range" || n === "RangeInclusive") {
      return resolveTypeInCtx(ctx, t.segArgs[t.segArgs.length - 1]?.[0] ?? null);
    }
  }
  return null;
}

type ScopeStack = Map<string, TypeExpr | null>[];

type GuardOwnerFn = FnDecl | Extract<Expr, { kind: "ClosureExpr" }> | BlueprintTestBlock | BlueprintAssert;

/** 文件内私有全模块守卫分析共享上下文 */
interface GuardAnalysisCtx {
  readonly input: GuardAnalysisInput;
  readonly manualEqOrd: ManualEqOrdIndex;
  readonly allSites: GcGuardSiteInfo[];
  readonly byNode: Map<object, GcGuardSiteInfo[]>;
  readonly byFn: Map<GuardOwnerFn, GcGuardSiteInfo[]>;
  readonly byDefaultMethod: Map<ImplDecl, Map<FnDecl | Extract<Expr, { kind: "ClosureExpr" }>, GcGuardSiteInfo[]>>;
  readonly forGcIterByStmt: Map<object, GcForIterPlan[]>;
  readonly matchGcAnchorByExpr: Map<object, GcMatchAnchorPlan[]>;
}

/** 文件内私有单函数体守卫分析上下文 */
interface GuardBodyCtx {
  readonly analysis: GuardAnalysisCtx;
  readonly ownerFn: GuardOwnerFn;
  readonly fnName: string;
  readonly scopes: ScopeStack;
  readonly uncheckSeqs: Set<string>;
  readonly curFnDecl: FnDecl | null;
  readonly implTps: readonly TypeParam[];
  readonly implSelf: TypeExpr | null;
  readonly ownerImpl: ImplDecl | undefined;
  readonly traitTps: readonly TypeParam[] | undefined;
  readonly traitArgs: readonly TypeExpr[] | undefined;
  readonly allTps: readonly TypeParam[];
  readonly guardCtx: GcGuardCtx;
}

function createGuardAnalysisCtx(input: GuardAnalysisInput): GuardAnalysisCtx {
  return {
    input,
    manualEqOrd: collectManualEqOrdTypes(input.files, input.traits, input.rawTypeAliases),
    allSites: [],
    byNode: new Map(),
    byFn: new Map(),
    byDefaultMethod: new Map(),
    forGcIterByStmt: new Map(),
    matchGcAnchorByExpr: new Map(),
  };
}

function recordForIter(analysis: GuardAnalysisCtx, stmt: object, plan: GcForIterPlan): void {
  const list = analysis.forGcIterByStmt.get(stmt) ?? [];
  list.push(plan);
  analysis.forGcIterByStmt.set(stmt, list);
}

function recordMatchAnchor(analysis: GuardAnalysisCtx, expr: object, plan: GcMatchAnchorPlan): void {
  const list = analysis.matchGcAnchorByExpr.get(expr) ?? [];
  list.push(plan);
  analysis.matchGcAnchorByExpr.set(expr, list);
}

function recordGuardSite(analysis: GuardAnalysisCtx, info: GcGuardSiteInfo): void {
  analysis.allSites.push(info);
  const nList = analysis.byNode.get(info.astNode) ?? [];
  nList.push(info);
  analysis.byNode.set(info.astNode, nList);
  const fList = analysis.byFn.get(info.ownerFn) ?? [];
  fList.push(info);
  analysis.byFn.set(info.ownerFn, fList);
  if (info.ownerImpl !== undefined && (info.ownerFn.kind === "FnDecl" || info.ownerFn.kind === "ClosureExpr")) {
    let im = analysis.byDefaultMethod.get(info.ownerImpl);
    if (im === undefined) {
      im = new Map();
      analysis.byDefaultMethod.set(info.ownerImpl, im);
    }
    const dList = im.get(info.ownerFn) ?? [];
    dList.push(info);
    im.set(info.ownerFn, dList);
  }
}

function makeGuardCtx(
  input: GuardAnalysisInput,
  scopes: ScopeStack,
  uncheckSeqs: ReadonlySet<string>,
  curFnDecl: FnDecl | null,
  implTps: readonly TypeParam[],
  implSelf: TypeExpr | null,
  traitTps?: readonly TypeParam[],
  traitArgs?: readonly TypeExpr[],
): GcGuardCtx {
  const fnTps = [...(curFnDecl?.typeParams ?? []), ...implTps].filter((tp) => !tp.isConst);
  const fnTypeParamNames = new Set(fnTps.map((tp) => tp.name));
  const fnTypeSetParamNames = new Set<string>();
  for (const tp of fnTps) {
    const exp = expandTypeParamConstraints(tp, input.boundAliasCtx);
    if (exp.rawUnionTypes !== null && exp.rawUnionTypes.length > 0) {
      fnTypeSetParamNames.add(tp.name);
    }
  }
  return {
    structs: input.structs,
    enums: input.enums,
    rawTypeAliases: input.rawTypeAliases,
    simpleTypeAliases: input.simpleTypeAliases,
    traits: input.traits,
    methods: input.methods,
    boundAliasCtx: input.boundAliasCtx,
    userTraitSupertraits: input.userTraitSupertraits,
    constKeys: input.constKeys,
    implConstKeys: input.implConstKeys,
    implConstNames: input.implConstNames,
    variants: input.variants,
    curFnDecl,
    implTps,
    implSelf,
    ...(traitTps !== undefined && traitTps.length > 0 ? { traitTps, traitArgs } : {}),
    fnTypeParamNames,
    fnTypeSetParamNames,
    uncheckSeqs,
    lookupLocalType: (name: string): TypeExpr | null => {
      for (let i = scopes.length - 1; i >= 0; i--) {
        if (scopes[i]!.has(name)) return scopes[i]!.get(name) ?? null;
      }
      return null;
    },
    hasLocal: (name: string): boolean => {
      for (let i = scopes.length - 1; i >= 0; i--) {
        if (scopes[i]!.has(name)) return true;
      }
      return false;
    },
  };
}

function isPossiblyUnique(input: GuardAnalysisInput, ty: TypeExpr | null, tps: readonly TypeParam[]): boolean {
  if (ty === null) return false;
  const ix = tps.length > 0 ? withTypeParams(input.predIndex, tps) : input.predIndex;
  const ans = uniqueMoveType(ix, ty);
  return ans === "yes" || ans === "deferred";
}

function emitGuardSite(
  analysis: GuardAnalysisCtx,
  ownerFn: GuardOwnerFn,
  fnName: string,
  astNode: object,
  kind: GcGuardSiteKind,
  pathText: string,
  targetGcTy: TypeExpr | null,
  capabilities: readonly GcGuardCapability[],
  span: SourceSpan,
  extra?: {
    readonly peeled?: PeeledGcEdge;
    readonly lvaluePeeled?: PeeledLValueGcEdge;
    readonly selfMode?: "Read" | "Reserve" | "Dynamic";
    readonly narrowNegated?: boolean;
    readonly ownerImpl?: ImplDecl;
  },
): void {
  const entry: GcGuardAuditEntry = {
    fnName,
    site: formatSite(span),
    kind,
    pathText,
    targetGcType: targetGcTy !== null ? printType(targetGcTy) : "gc ?",
    capabilities,
    elided: false,
    elideReason: kind === "write_checkpoint" ? "e1_never_elided" : "v0.2_no_elision",
  };
  recordGuardSite(analysis, {
    ownerFn,
    ...(extra?.ownerImpl !== undefined ? { ownerImpl: extra.ownerImpl } : {}),
    astNode,
    kind,
    capabilities,
    peeled: extra?.peeled,
    lvaluePeeled: extra?.lvaluePeeled,
    selfMode: extra?.selfMode,
    ...(extra?.narrowNegated !== undefined ? { narrowNegated: extra.narrowNegated } : {}),
    span,
    entry,
  });
}

function emitBodyGuard(
  b: GuardBodyCtx,
  astNode: object,
  kind: GcGuardSiteKind,
  pathText: string,
  targetGcTy: TypeExpr | null,
  capabilities: readonly GcGuardCapability[],
  span: SourceSpan,
  extra?: {
    readonly peeled?: PeeledGcEdge;
    readonly lvaluePeeled?: PeeledLValueGcEdge;
    readonly selfMode?: "Read" | "Reserve" | "Dynamic";
    readonly narrowNegated?: boolean;
  },
): void {
  emitGuardSite(b.analysis, b.ownerFn, b.fnName, astNode, kind, pathText, targetGcTy, capabilities, span, {
    ...extra,
    ...(b.ownerImpl !== undefined ? { ownerImpl: b.ownerImpl } : {}),
  });
}

/**
 * 检查可空窄化条件（U3 对齐 gen.ts 运行期 site）：
 * - allowNegated：仅 IfExpr 有 elseBranch 时允许 negated（`== null` 在 else 块登记守卫）
 * - outerStmtSpan：WhileStmt / GuardStmt 非 `&&` 顶层条件沿用语句 span；`&&` 合取链内各合取项沿用自身 span
 */
function checkNarrowCond(b: GuardBodyCtx, cond: Expr, allowNegated: boolean, outerStmtSpan?: SourceSpan): void {
  if (cond.kind === "BinaryExpr" && cond.op === "&&") {
    checkNarrowCond(b, cond.left, allowNegated);
    checkNarrowCond(b, cond.right, allowNegated);
    return;
  }
  const narrow = extractGcNarrowTarget(b.guardCtx, cond);
  if (narrow !== null && (!narrow.negated || allowNegated)) {
    emitBodyGuard(
      b,
      cond,
      "nullable_narrow",
      printExpr(narrow.expr, 0, ""),
      narrow.peeled.gcTy,
      ["KA", "KB_Read"],
      outerStmtSpan ?? cond.span,
      { peeled: narrow.peeled, narrowNegated: narrow.negated },
    );
  }
}

function checkPatBorrow(
  b: GuardBodyCtx,
  siteNode: object,
  target: Expr,
  pat: Pattern,
  mode: "all" | "borrowAll",
  span: SourceSpan,
): { readonly name: string; readonly own: boolean; readonly ty: TypeExpr | null; readonly node: Pattern }[] {
  const targetTy = resolveExprGcTyInCtx(b.guardCtx, target);
  const binds = extractPatternBindings(b.guardCtx, pat, targetTy);
  const peeled = peelLastGcEdge(b.guardCtx, target);
  if (peeled !== null && !peeled.nullable) {
    recordMatchAnchor(b.analysis, target, { ...(b.ownerImpl !== undefined ? { ownerImpl: b.ownerImpl } : {}), peeled });
    const hasBorrowedUnique = binds.some((bind) => (mode === "borrowAll" || !bind.own) && isPossiblyUnique(b.analysis.input, bind.ty, b.allTps));
    if (hasBorrowedUnique) {
      emitBodyGuard(
        b,
        siteNode,
        "match_pat_borrow",
        printExpr(target, 0, ""),
        peeled.gcTy,
        ["KA", "KB_Read"],
        span,
        { peeled },
      );
    }
  }
  return binds;
}

function isFieldFnValueCall(ctx: GcGuardCtx, fe: Extract<Expr, { kind: "FieldExpr" }>): boolean {
  const tt = resolveExprGcTyInCtx(ctx, fe.target);
  if (tt === null) return false;
  const ft = memberTyInCtx(ctx, tt, fe.name);
  if (ft === null) return false;
  let r = resolveTypeInCtx(ctx, ft);
  if (r !== null && r.kind === "TypeNullable") r = resolveTypeInCtx(ctx, r.inner);
  if (r !== null && r.kind === "TypeRef") r = resolveTypeInCtx(ctx, r.inner);
  return r !== null && r.kind === "TypeFn";
}

/** 阶段 1a：CallExpr 共享路径方法接收者与调用实参守卫识别 */
function walkCallExprGuards(b: GuardBodyCtx, e: Extract<Expr, { kind: "CallExpr" }>): void {
  const ctx = b.guardCtx;
  let handledAsMethod = false;
  if (e.callee.kind === "FieldExpr" && !isStaticPathInCtx(ctx, e.callee) && !isFieldFnValueCall(ctx, e.callee)) {
    const c = e.callee;
    const tgtTy = resolveExprGcTyInCtx(ctx, c.target);
    // Case A: T?.take()（D372：可空位置上的 Nullable.take 无条件置 handledAsMethod，绝不滑入 Case B 按直接强 gc 解引用）
    if (c.name === "take" && tgtTy !== null && tgtTy.kind === "TypeNullable") {
      handledAsMethod = true;
      const peeled = peelLastGcEdge(ctx, c.target);
      if (peeled !== null && !peeled.nullable) {
        emitBodyGuard(
          b,
          e,
          "method_recv",
          printExpr(c.target, 0, ""),
          peeled.gcTy,
          ["KA", "KB_Reserve", "KB_Write"],
          e.span,
          { peeled, selfMode: "Reserve" },
        );
      }
    }
    // Case B: 接收者本身为强 gc
    if (!handledAsMethod) {
      const directGc = asStrongGcForProjection(ctx, tgtTy);
      if (directGc !== null) {
        handledAsMethod = true;
        if (isGcRefBuiltinMethod(c.name)) {
          const peeled = peelLastGcEdge(ctx, c.target);
          if (peeled !== null) {
            emitBodyGuard(
              b,
              e,
              "method_recv",
              printExpr(c.target, 0, ""),
              peeled.gcTy,
              ["KA", "KB_Read"],
              e.span,
              { peeled, selfMode: "Read" },
            );
          }
        } else {
          const sm = resolveMethodSelfMode(ctx, directGc.inner, c.name, e);
          const caps: readonly GcGuardCapability[] = sm === "Read"
            ? ["KA", "KB_Read"]
            : ["KA", "KB_Reserve", "KB_Write"];
          emitBodyGuard(
            b,
            e,
            "method_recv",
            printExpr(c.target, 0, ""),
            directGc,
            caps,
            e.span,
            { peeled: { gcExpr: c.target, gcTy: directGc, nullable: false, suffix: [] }, selfMode: sm },
          );
        }
      }
    }
    // Case C: 经 gc 路径到达的子位置方法调用
    if (!handledAsMethod) {
      const peeled = peelLastGcEdge(ctx, c.target);
      if (peeled !== null && !peeled.nullable) {
        handledAsMethod = true;
        const sm = resolveMethodSelfMode(ctx, tgtTy, c.name, e);
        const caps: readonly GcGuardCapability[] = sm === "Read"
          ? ["KA", "KB_Read"]
          : ["KA", "KB_Reserve", "KB_Write"];
        emitBodyGuard(
          b,
          e,
          "method_recv",
          printExpr(c.target, 0, ""),
          peeled.gcTy,
          caps,
          e.span,
          { peeled, selfMode: sm },
        );
      }
    }
    walkExprGuards(b, c.target);
  } else {
    // 经 gc 路径的函数值被调者（如 g.cb(1)）：对齐 gen.ts:4849
    if (e.callee.kind !== "ClosureExpr") {
      const peeledCallee = peelLastGcEdge(ctx, e.callee);
      if (peeledCallee !== null) {
        emitBodyGuard(
          b,
          e.callee,
          "call_arg_read",
          printExpr(e.callee, 0, ""),
          peeledCallee.gcTy,
          ["KA", "KB_Read"],
          e.span,
          { peeled: peeledCallee },
        );
      }
    }
    walkExprGuards(b, e.callee);
  }

  // 调用实参：call_arg_read / call_arg_mut（span 对齐 gen.ts:5016 arg.value.span）
  for (const arg of e.args) {
    if (arg.mode !== "own" && arg.value.kind !== "OwnExpr") {
      const peeled = peelLastGcEdge(ctx, arg.value);
      if (peeled !== null) {
        if (arg.mode === "mut" && !peeled.nullable) {
          emitBodyGuard(
            b,
            arg.value,
            "call_arg_mut",
            printExpr(arg.value, 0, ""),
            peeled.gcTy,
            ["KA", "KB_Reserve", "KB_Write"],
            arg.value.span,
            { peeled },
          );
        } else if (arg.mode !== "mut") {
          emitBodyGuard(
            b,
            arg.value,
            "call_arg_read",
            printExpr(arg.value, 0, ""),
            peeled.gcTy,
            ["KA", "KB_Read"],
            arg.value.span,
            { peeled },
          );
        }
      }
    }
    walkExprGuards(b, arg.value);
  }
}

/** 阶段 1b：29 类 Expr 共享路径借用识别主分派 */
function walkExprGuards(b: GuardBodyCtx, e: Expr, inBoxedNewClosure = false): void {
  const ctx = b.guardCtx;
  switch (e.kind) {
    case "CallExpr":
      walkCallExprGuards(b, e);
      break;

    case "BinaryExpr": {
      const customOp = hasUserBinaryOperatorInCtx(ctx, e.left, e.right, e.op, b.analysis.manualEqOrd);
      if (customOp) {
        for (const side of [e.left, e.right]) {
          const peeled = peelLastGcEdge(ctx, side);
          if (peeled !== null) {
            emitBodyGuard(
              b,
              side,
              "call_arg_read",
              printExpr(side, 0, ""),
              peeled.gcTy,
              ["KA", "KB_Read"],
              e.span,
              { peeled },
            );
          }
        }
      }
      walkExprGuards(b, e.left);
      walkExprGuards(b, e.right);
      break;
    }

    case "UnaryExpr": {
      const ot = resolveExprGcTyInCtx(ctx, e.operand);
      if (hasUserUnaryOperatorInCtx(ctx, ot, e.op)) {
        const peeled = peelLastGcEdge(ctx, e.operand);
        if (peeled !== null) {
          emitBodyGuard(
            b,
            e.operand,
            "call_arg_read",
            printExpr(e.operand, 0, ""),
            peeled.gcTy,
            ["KA", "KB_Read"],
            e.span,
            { peeled },
          );
        }
      }
      walkExprGuards(b, e.operand);
      break;
    }

    case "IfExpr": {
      checkNarrowCond(b, e.cond, e.elseBranch !== null);
      walkExprGuards(b, e.cond);
      const condBinds: { readonly name: string; readonly ty: TypeExpr | null }[] = [];
      const collectCondIs = (c: Expr): void => {
        if (c.kind === "BinaryExpr" && c.op === "&&") {
          collectCondIs(c.left);
          collectCondIs(c.right);
          return;
        }
        if (c.kind === "IsTestExpr") {
          const bs = checkPatBorrow(b, c, c.target, c.pattern, "all", c.span);
          for (const bind of bs) condBinds.push({ name: bind.name, ty: bind.ty });
        }
      };
      collectCondIs(e.cond);
      b.scopes.push(new Map(condBinds.map((bind) => [bind.name, bind.ty])));
      walkBlockGuards(b, e.then);
      b.scopes.pop();
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") {
          b.scopes.push(new Map());
          walkBlockGuards(b, e.elseBranch);
          b.scopes.pop();
        } else {
          walkExprGuards(b, e.elseBranch);
        }
      }
      break;
    }

    case "MatchExpr": {
      walkExprGuards(b, e.scrutinee);
      const scrutPeeled = peelLastGcEdge(ctx, e.scrutinee);
      if (scrutPeeled !== null && !scrutPeeled.nullable) {
        recordMatchAnchor(b.analysis, e.scrutinee, { ...(b.ownerImpl !== undefined ? { ownerImpl: b.ownerImpl } : {}), peeled: scrutPeeled });
      }
      for (const arm of e.arms) {
        const bs = checkPatBorrow(b, arm, e.scrutinee, arm.pattern, arm.guard !== null ? "borrowAll" : "all", e.span);
        b.scopes.push(new Map(bs.map((bind) => [bind.name, bind.ty])));
        if (arm.guard !== null) {
          checkNarrowCond(b, arm.guard, false);
          walkExprGuards(b, arm.guard);
        }
        if (arm.body.kind === "Block") walkBlockGuards(b, arm.body);
        else walkExprGuards(b, arm.body);
        b.scopes.pop();
      }
      break;
    }

    case "IsTestExpr": {
      walkExprGuards(b, e.target);
      break;
    }

    case "ClosureExpr": {
      // 栈闭包经 gc 路径的只读 / mut 借用捕获（排除 copy / own 与 arena mut；span 对齐 gen.ts:1894）
      if (!inBoxedNewClosure && closureHasGcBorrowCaptures(ctx, e)) {
        const arenaResolver = (x: Expr): TypeExpr | null => resolveExprArenaTyInCtx(ctx, x);
        for (const cap of e.captures) {
          if (cap.init === null || cap.mode === "copy" || cap.mode === "own") continue;
          if (cap.mode === "mut" && lastArenaIndirectionInExpr(cap.init, arenaResolver) !== null) continue;
          const peeled = peelLastGcEdge(ctx, cap.init);
          if (peeled !== null && !peeled.nullable) {
            const caps: readonly GcGuardCapability[] = cap.mode === "mut"
              ? ["KA", "KB_Reserve", "KB_Write"]
              : ["KA", "KB_Read"];
            emitBodyGuard(
              b,
              cap,
              "closure_capture",
              printExpr(cap.init, 0, ""),
              peeled.gcTy,
              caps,
              e.span,
              { peeled },
            );
          }
        }
      }
      for (const cap of e.captures) {
        if (cap.init !== null) walkExprGuards(b, cap.init);
      }
      // 递归分析闭包体，以 ClosureExpr 自身作为 ownerFn（trait 默认方法内闭包透传 ownerImpl）
      const clScope = new Map<string, TypeExpr | null>();
      for (const cap of e.captures) {
        const cTy = cap.init !== null ? resolveExprGcTyInCtx(ctx, cap.init) : ctx.lookupLocalType(cap.name);
        clScope.set(cap.name, cTy);
      }
      for (const p of e.params) {
        clScope.set(p.name, p.type);
      }
      const clFnName = `${b.fnName}::closure@${e.span.startLine}:${e.span.startCol}`;
      analyzeGuardBody(
        b.analysis,
        e,
        clFnName,
        [...b.scopes, clScope],
        new Set(b.uncheckSeqs),
        b.curFnDecl,
        b.implTps,
        b.implSelf,
        e.body,
        b.ownerImpl,
        b.traitTps,
        b.traitArgs,
      );
      break;
    }

    case "NewExpr": {
      const isBoxedFn =
        (e.head.ctor === "heap" || e.head.ctor === "gc") &&
        e.operand.kind === "ClosureExpr";
      for (const o of e.options) walkExprGuards(b, o.value);
      walkExprGuards(b, e.operand, isBoxedFn);
      break;
    }

    case "FieldExpr":
      walkExprGuards(b, e.target);
      break;
    case "OptChainExpr":
      walkExprGuards(b, e.target);
      break;
    case "IndexExpr": {
      const tt = resolveExprGcTyInCtx(ctx, e.target);
      if (hasUserIndexTargetInCtx(ctx, tt)) {
        for (const side of [e.target, e.index]) {
          const peeled = peelLastGcEdge(ctx, side);
          if (peeled !== null) {
            emitBodyGuard(
              b,
              side,
              "call_arg_read",
              printExpr(side, 0, ""),
              peeled.gcTy,
              ["KA", "KB_Read"],
              e.span,
              { peeled },
            );
          }
        }
      }
      walkExprGuards(b, e.target);
      walkExprGuards(b, e.index);
      break;
    }
    case "PropagateExpr":
    case "OwnExpr":
    case "OldExpr":
    case "AwaitExpr":
      walkExprGuards(b, e.inner);
      break;
    case "CastExpr":
      walkExprGuards(b, e.target);
      break;
    case "CatchExpr": {
      walkExprGuards(b, e.inner);
      const cScope = new Map<string, TypeExpr | null>();
      if (e.binder !== null) cScope.set(e.binder, e.binderTy ?? null);
      b.scopes.push(cScope);
      if (e.body.kind === "Block") walkBlockGuards(b, e.body);
      else walkExprGuards(b, e.body);
      b.scopes.pop();
      break;
    }
    case "ConstructExpr": {
      if (e.head.kind === "ArrayHead") walkExprGuards(b, e.head.len);
      if (e.init.kind === "FieldInits") {
        for (const f of e.init.items) {
          if (f.value !== null) walkExprGuards(b, f.value);
        }
      } else if (e.init.kind === "PosInits") {
        for (const item of e.init.items) walkExprGuards(b, item);
      } else if (e.init.kind === "FillInit") {
        walkExprGuards(b, e.init.value);
      }
      break;
    }
    case "ArrayLitExpr":
    case "TupleExpr":
      for (const item of e.items) walkExprGuards(b, item);
      break;
    case "DivergeExpr":
      if (e.value !== null) walkExprGuards(b, e.value);
      break;
    case "SpinExpr":
      if (!isRetainedGenericSpinIf(e) && e.cond !== null) walkExprGuards(b, e.cond);
      if (e.forIter !== undefined) walkExprGuards(b, e.forIter);
      b.scopes.push(new Map());
      walkBlockGuards(b, e.then);
      b.scopes.pop();
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") {
          b.scopes.push(new Map());
          walkBlockGuards(b, e.elseBranch);
          b.scopes.pop();
        } else {
          walkExprGuards(b, e.elseBranch);
        }
      }
      break;
    case "ConstBlockExpr":
      // S3-Spin-3：已折叠的编译期常量块在运行期零 GC 守卫
      break;
    case "IdentExpr":
    case "SelfExpr":
    case "ResultExpr":
    case "LiteralExpr":
    case "NullExpr":
    case "TypeQueryExpr":
    case "ErrorExpr":
      break;
    case "InterpStringExpr":
      for (const slot of e.slots) walkExprGuards(b, slot);
      break;
  }
}

/** 阶段 1c：17 类 Stmt 共享路径借用与写检查点收集 */
function walkStmtGuards(b: GuardBodyCtx, s: Stmt): void {
  const ctx = b.guardCtx;
  switch (s.kind) {
    case "AnnotatedStmt":
      walkStmtGuards(b, s.stmt);
      break;
    case "ValStmt": {
      walkExprGuards(b, s.value);
      const valTy = s.typeAnn ?? resolveExprGcTyInCtx(ctx, s.value);
      const isDestructure = s.pattern.kind !== "PatternBinding";
      const binds = isDestructure
        ? checkPatBorrow(b, s, s.value, s.pattern, "all", s.span)
        : extractPatternBindings(ctx, s.pattern, valTy);
      const top = b.scopes[b.scopes.length - 1]!;
      for (const bind of binds) top.set(bind.name, bind.ty);
      break;
    }
    case "VarStmt": {
      walkExprGuards(b, s.value);
      const valTy = s.typeAnn ?? resolveExprGcTyInCtx(ctx, s.value);
      b.scopes[b.scopes.length - 1]!.set(s.name, valTy);
      break;
    }
    case "AssignStmt": {
      walkExprGuards(b, s.value);
      for (const seg of s.target.path) {
        if (seg.kind === "index") walkExprGuards(b, seg.index);
      }
      const peeled = peelLastGcEdgeInLValue(ctx, s.target, s.target.base);
      if (peeled !== null) {
        const targetGc = lvalueTargetGcType(ctx, s.target, peeled.lastGcIdx);
        emitBodyGuard(
          b,
          s,
          "write_checkpoint",
          printLValue(s.target),
          targetGc,
          ["KB_WriteCheck"],
          s.span,
          { lvaluePeeled: peeled },
        );
      }
      break;
    }
    case "GuardStmt": {
      checkNarrowCond(b, s.cond, false, s.span);
      walkExprGuards(b, s.cond);
      const guardBinds: { readonly name: string; readonly ty: TypeExpr | null }[] = [];
      const collectGuardIs = (c: Expr, topLevel: boolean): void => {
        if (c.kind === "BinaryExpr" && c.op === "&&") {
          collectGuardIs(c.left, false);
          collectGuardIs(c.right, false);
          return;
        }
        if (c.kind === "IsTestExpr") {
          const bs = checkPatBorrow(b, c, c.target, c.pattern, "all", topLevel ? s.span : c.span);
          for (const bind of bs) guardBinds.push({ name: bind.name, ty: bind.ty });
        }
      };
      collectGuardIs(s.cond, true);
      b.scopes.push(new Map());
      walkBlockGuards(b, s.elseBlock);
      b.scopes.pop();
      const top = b.scopes[b.scopes.length - 1]!;
      for (const bind of guardBinds) top.set(bind.name, bind.ty);
      break;
    }
    case "WhileStmt": {
      checkNarrowCond(b, s.cond, false, s.span);
      walkExprGuards(b, s.cond);
      const whileBinds: { readonly name: string; readonly ty: TypeExpr | null }[] = [];
      const collectWhileIs = (c: Expr, topLevel: boolean): void => {
        if (c.kind === "BinaryExpr" && c.op === "&&") {
          collectWhileIs(c.left, false);
          collectWhileIs(c.right, false);
          return;
        }
        if (c.kind === "IsTestExpr") {
          const bs = checkPatBorrow(b, c, c.target, c.pattern, "all", topLevel ? s.span : c.span);
          for (const bind of bs) whileBinds.push({ name: bind.name, ty: bind.ty });
        }
      };
      collectWhileIs(s.cond, true);
      b.scopes.push(new Map(whileBinds.map((bind) => [bind.name, bind.ty])));
      walkBlockGuards(b, s.body);
      b.scopes.pop();
      break;
    }
    case "ForStmt": {
      const meta = s.iterFn;
      const isUserIter = meta !== undefined && (meta.kind === "user_free" || meta.kind === "user_method");
      const isExplicitCall = meta !== undefined && meta.implicit !== true && s.iter.kind === "CallExpr";
      // 解包显式 .iterate() / .enumerate() / 用户方法 iter fn 调用；隐式协议与内建借用保留 s.iter
      let iterTarget: Expr | null = s.iter;
      const iterArgs: Expr[] = [];
      if (isExplicitCall) {
        const call = s.iter as Extract<Expr, { kind: "CallExpr" }>;
        if (meta.kind === "user_free") {
          iterTarget = null;
          for (const a of call.args) iterArgs.push(a.value);
        } else if (call.callee.kind === "FieldExpr") {
          iterTarget = call.callee.target;
          for (const a of call.args) iterArgs.push(a.value);
        }
      } else if (
        meta === undefined &&
        !s.iter.grouped &&
        s.iter.kind === "CallExpr" &&
        s.iter.args.length === 0 &&
        s.iter.callee.kind === "FieldExpr" &&
        (s.iter.callee.name === "iterate" || s.iter.callee.name === "enumerate")
      ) {
        iterTarget = s.iter.callee.target;
      }
      if (iterTarget !== null) walkExprGuards(b, iterTarget);
      for (const a of iterArgs) walkExprGuards(b, a);
      const itemTy = s.itemType ?? s.itemTy ?? (iterTarget !== null ? inferIterElemType(ctx, iterTarget) : null);
      const secondTy = s.secondType ?? s.secondTy ?? null;
      if (s.iterMode !== "own" && s.itemMode !== "own") {
        const peeled = iterTarget !== null ? peelGcForIter(ctx, iterTarget) : null;
        const extraGuards: { readonly peeled: PeeledGcEdge; readonly prefix: PeeledGcForPrefix }[] = [];
        if (isUserIter) {
          for (const arg of iterArgs) {
            const ap = peelGcForIter(ctx, arg);
            if (ap !== null && !ap.nullable) {
              const apPrefix = peelGcForPrefix(ctx, ap.gcExpr);
              extraGuards.push({ peeled: ap, prefix: apPrefix });
              emitBodyGuard(
                b,
                s,
                "for_unique_iter",
                printExpr(arg, 0, ""),
                ap.gcTy,
                ["KA", "KB_Read"],
                s.span,
                { peeled: ap },
              );
            }
          }
        }
        if (peeled !== null && !peeled.nullable) {
          const prefix = peelGcForPrefix(ctx, peeled.gcExpr);
          const elemTyForUnique = s.second !== null ? (secondTy ?? itemTy) : itemTy;
          // P-23b v1.2 P23b-Q2 / R13 §8.5：用户借用 iter fn 跨越 gc 路径时，无论产出元素是否 TrivialCopy，一律加整循环 KB_Read 守卫
          const needsGuard = isUserIter ? true : isPossiblyUnique(b.analysis.input, elemTyForUnique, b.allTps);
          recordForIter(b.analysis, s, {
            ...(b.ownerImpl !== undefined ? { ownerImpl: b.ownerImpl } : {}),
            peeled,
            prefix,
            needsGuard,
            ...(extraGuards.length > 0 ? { extraGuards } : {}),
          });
          if (needsGuard) {
            emitBodyGuard(
              b,
              s,
              "for_unique_iter",
              printExpr(iterTarget!, 0, ""),
              peeled.gcTy,
              ["KA", "KB_Read"],
              s.span,
              { peeled },
            );
          }
        } else if (extraGuards.length > 0) {
          const first = extraGuards[0]!;
          recordForIter(b.analysis, s, {
            ...(b.ownerImpl !== undefined ? { ownerImpl: b.ownerImpl } : {}),
            peeled: first.peeled,
            prefix: first.prefix,
            needsGuard: true,
            ...(extraGuards.length > 1 ? { extraGuards: extraGuards.slice(1) } : {}),
          });
        }
      }
      const fScope = new Map<string, TypeExpr | null>();
      if (s.item !== null) fScope.set(s.item, itemTy);
      if (s.second !== null) fScope.set(s.second, secondTy);
      if (s.itemPattern !== null) {
        for (const bind of extractPatternBindings(ctx, s.itemPattern, itemTy)) {
          fScope.set(bind.name, bind.ty);
        }
      }
      b.scopes.push(fScope);
      walkBlockGuards(b, s.body);
      b.scopes.pop();
      break;
    }
    case "ReturnStmt":
      if (s.value !== null) walkExprGuards(b, s.value);
      break;
    case "RaiseStmt":
    case "YieldStmt":
      walkExprGuards(b, s.value);
      break;
    case "DropStmt":
      walkExprGuards(b, s.target);
      break;
    case "ExprStmt":
      walkExprGuards(b, s.expr);
      break;
    case "MaskStmt":
      b.scopes.push(new Map());
      walkBlockGuards(b, s.body);
      b.scopes.pop();
      break;
    case "UncheckStmt": {
      const added: string[] = [];
      for (const seq of s.names) {
        if (!b.uncheckSeqs.has(seq)) {
          b.uncheckSeqs.add(seq);
          added.push(seq);
        }
      }
      b.scopes.push(new Map());
      walkBlockGuards(b, s.body);
      b.scopes.pop();
      for (const seq of added) b.uncheckSeqs.delete(seq);
      break;
    }
    case "RcheckStmt": {
      b.scopes.push(new Map());
      walkBlockGuards(b, s.body);
      b.scopes.pop();
      break;
    }
    case "BreakStmt":
    case "ContinueStmt":
      break;
  }
}

function walkBlockGuards(b: GuardBodyCtx, blk: Block): void {
  for (const st of blk.stmts) walkStmtGuards(b, st);
  if (blk.tail !== null) walkExprGuards(b, blk.tail);
}

/** 阶段 1d：构造单个可执行体的守卫分析上下文并遍历体 */
function analyzeGuardBody(
  analysis: GuardAnalysisCtx,
  ownerFn: GuardOwnerFn,
  fnName: string,
  scopes: ScopeStack,
  uncheckSeqs: Set<string>,
  curFnDecl: FnDecl | null,
  implTps: readonly TypeParam[],
  implSelf: TypeExpr | null,
  body: Block | Expr,
  ownerImpl?: ImplDecl,
  traitTps?: readonly TypeParam[],
  traitArgs?: readonly TypeExpr[],
): void {
  const allTps = [...(curFnDecl?.typeParams ?? []), ...implTps];
  const guardCtx = makeGuardCtx(analysis.input, scopes, uncheckSeqs, curFnDecl, implTps, implSelf, traitTps, traitArgs);
  const bodyCtx: GuardBodyCtx = {
    analysis,
    ownerFn,
    fnName,
    scopes,
    uncheckSeqs,
    curFnDecl,
    implTps,
    implSelf,
    ownerImpl,
    traitTps,
    traitArgs,
    allTps,
    guardCtx,
  };
  if (body.kind === "Block") walkBlockGuards(bodyCtx, body);
  else walkExprGuards(bodyCtx, body);
}

/** 阶段 1：遍历全模块可执行单元并收集全部保守守卫点位 */
function collectModuleGuardSites(analysis: GuardAnalysisCtx): void {
  const input = analysis.input;
  for (const f of input.files) {
    for (const it of f.items) {
      if (it.kind === "FnDecl" && it.body !== null) {
        const s0 = new Map<string, TypeExpr | null>();
        for (const p of it.params) s0.set(p.name, p.type);
        analyzeGuardBody(analysis, it, it.name, [s0], new Set(), it, [], null, it.body);
      } else if (it.kind === "ImplDecl") {
        const selfTy: TypeExpr = resolveImplTargetType(it, input.rawTypeAliases);
        const ownerName = selfTy.kind === "TypeName"
          ? nomName(selfTy)
          : selfTy.kind === "TypeSlice"
            ? "[]"
            : nomName(it.target);
        const overridden = new Set<string>();
        for (const m of it.members) {
          if (m.kind !== "FnDecl") continue;
          overridden.add(m.name);
          if (m.body === null) continue;
          const s0 = new Map<string, TypeExpr | null>();
          for (const p of m.params) s0.set(p.name, p.isSelf ? selfTy : p.type);
          analyzeGuardBody(analysis, m, `${ownerName}.${m.name}`, [s0], new Set(), m, it.typeParams, selfTy, m.body);
        }
        // 按每个 impl 展开未覆写的 trait 默认方法体（对齐 gen.ts:1523-1565 emitImplBody）
        const trait = it.forType !== null ? input.traits.get(nomName(it.target)) : undefined;
        if (trait !== undefined) {
          const traitTps = trait.typeParams;
          const traitArgs = it.target.segArgs[it.target.segArgs.length - 1] ?? [];
          for (const m of trait.members) {
            if (m.kind !== "FnDecl" || m.body === null || overridden.has(m.name)) continue;
            const s0 = new Map<string, TypeExpr | null>();
            for (const p of m.params) {
              let pTy: TypeExpr | null = p.isSelf ? selfTy : p.type;
              if (pTy !== null && traitTps.length > 0 && traitArgs.length > 0) {
                pTy = substTypeParamsStatic(pTy, traitTps, traitArgs);
              }
              if (pTy !== null) pTy = substSelfType(pTy, selfTy);
              s0.set(p.name, pTy);
            }
            analyzeGuardBody(analysis, m, `${ownerName}.${m.name}`, [s0], new Set(), m, it.typeParams, selfTy, m.body, it, traitTps, traitArgs);
          }
        }
      } else if (it.kind === "BlueprintTestBlock") {
        analyzeGuardBody(analysis, it, `test:${it.desc}`, [new Map()], new Set(), null, [], null, it.body);
      } else if (it.kind === "BlueprintAssert") {
        analyzeGuardBody(analysis, it, `assert@${it.span.startLine}:${it.span.startCol}`, [new Map()], new Set(), null, [], null, it.expr);
        if (it.expected !== null) {
          analyzeGuardBody(analysis, it, `assert@${it.span.startLine}:${it.span.startCol}`, [new Map()], new Set(), null, [], null, it.expected);
        }
      }
    }
  }
}

/**
 * 阶段 2：守卫区间合成与静态消检 Pass 边界（恒等直通）。
 * 扩展插槽（注释占位）：M0.3.3 接入 E-2（e2_proven_no_alias_write）/ E-3（e3_owning_local）静态消检时，
 * 仅在本 Pass 边界内消费 GuardAnalysisCtx 更新可消除位点（E-1 write_checkpoint 恒不可消除），
 * 不侵入阶段 1 AST 收集与阶段 3 报告合成。当前 v0.2 严格恒等直通，不复制、不重排、不改写任何条目。
 */
function runGuardElisionPass(_analysis: GuardAnalysisCtx): void {
  // v0.2 严格保守：零消检，恒等直通
}

/** 阶段 3：按确定性源码位置排序并合成 next/03 §8.6 #10 调试审计报告 */
function synthesizeGuardAuditReport(analysis: GuardAnalysisCtx): GcGuardAuditReport {
  const sortedEntries = analysis.allSites
    .map((s) => ({ s, sp: s.span }))
    .sort((a, b) => {
      if (a.sp.file !== b.sp.file) return a.sp.file < b.sp.file ? -1 : 1;
      if (a.sp.startLine !== b.sp.startLine) return a.sp.startLine - b.sp.startLine;
      if (a.sp.startCol !== b.sp.startCol) return a.sp.startCol - b.sp.startCol;
      if (a.s.kind !== b.s.kind) return a.s.kind < b.s.kind ? -1 : 1;
      if (a.s.entry.pathText !== b.s.entry.pathText) return a.s.entry.pathText < b.s.entry.pathText ? -1 : 1;
      return a.s.entry.fnName < b.s.entry.fnName ? -1 : a.s.entry.fnName > b.s.entry.fnName ? 1 : 0;
    })
    .map((x) => x.s.entry);

  return {
    schemaVersion: 1,
    entries: sortedEntries,
    summary: {
      total: sortedEntries.length,
      elided: 0,
      active: sortedEntries.length,
    },
  };
}

/** 全模块扫描全部隐式守卫点位，产出 guardSites 与 next/03 §8.6 #10 调试审计报告 */
export function analyzeGcGuards(input: GuardAnalysisInput): {
  readonly guardSites: GcGuardSiteIndex;
  readonly guardAuditReport: GcGuardAuditReport;
} {
  const analysis = createGuardAnalysisCtx(input);
  collectModuleGuardSites(analysis);
  runGuardElisionPass(analysis);
  const guardAuditReport = synthesizeGuardAuditReport(analysis);

  return {
    guardSites: {
      sites: analysis.allSites,
      byNode: analysis.byNode,
      byFn: analysis.byFn,
      byDefaultMethod: analysis.byDefaultMethod,
      forGcIterByStmt: analysis.forGcIterByStmt,
      matchGcAnchorByExpr: analysis.matchGcAnchorByExpr,
    },
    guardAuditReport,
  };
}
