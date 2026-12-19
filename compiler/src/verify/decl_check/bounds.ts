// decl_check/bounds.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import {
  type ErrorDecl,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type StructDecl,
  type TraitDecl,
  type TypeDyn,
  type TypeExpr,
  type TypeParam,
  typeChildren,
  NON_CHILD_KEYS,
} from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { nomName, unameOfKey } from "../../sema/type_names.ts";
import {
  arenaStorableType,
  boxableType,
  ffiSafeType,
  isExclusiveViewType,
  isViewType,
  nonViewType,
  sendType,
  sharedValueType,
  syncType,
  treeOnlyType,
  trivialCopyType,
  uniqueMoveType,
  type PredAnswer,
  type PredIndex,
} from "../../sema/predicates.ts";
import { checkArenaStorableArg, isAbstractTypeForArena } from "../arena/index.ts";
import { isStrongGc } from "../../core/gc_type.ts";
import { checkGcNullableAlias, checkGcWeakInner } from "../gc/index.ts";
import { checkRawInnerWellformed } from "../ffi/index.ts";
import { AUTO_MARKER_TRAITS, BUILTIN_CONST_MAP, BUILTIN_TYPE_SET_ALIASES, INTERNAL_BUILTIN_TYPES, NOMINAL_BUILTIN_TYPES, type BuiltinSig } from "../../sema/builtins.ts";
import {
  BASE_BUILTIN_INDEX,
  builtinHostKeyAndArgs,
  lookupBuiltinTraitImpl,
} from "../../sema/builtin_index.ts";
import {
  expandAssocTypeBounds,
  expandTraitSelfBounds,
  expandTypeParamConstraints,
  resolveAbstractTypeBounds,
  type ResolvedAbstractBounds,
} from "../../sema/bound_alias.ts";
import { concreteAssocProjDeclSegs, intLitValue, isAbstractAssocProj, isConcreteAssocProj, resolveImplTargetType } from "../../sema/type_subst.ts";
import { operatorOf } from "../../core/operator_attr.ts";
import { E0301 } from "../type_wellformed.ts";
import { alignUp, constArgToExpr, evalArrayLen, evalLayout } from "../../sema/type_id.ts";
import { constIntRangeOf } from "../../sema/const_eval.ts";
import { type FixCode, E0218, E0217, E0203, E0323, E0327, E0331, E0335, E0515, E0512, E0344, E0343, E0345, E0304, E0340, E0339, E0713 } from "./codes.ts";
import { checkExpandedHostTree, checkPostInstantiation, checkRefCtorTreeOnlyHost, checkThreadLocalDomainBound, hasDiagAt } from "./post_inst.ts";
import {
  INT_BYTES,
  intBytesOf,
  SCALARS,
  BUILTIN_HOSTS,
  lastSeg,
  typeHeadName,
  candTypes,
  substTypeParams,
  type CandSet,
  keyOf,
  scalarOf,
  INT_RANGES,
  TYPE_KINDS,
  isRefCtor,
  nullableInner,
  ISIZE,
  OPAQUE_SPAN,
  isUnresolvedConcreteProj,
} from "./type_utils.ts";
import { type ImplEntity } from "../../sema/impl_pat.ts";
import { type DeclIndex, assocTraitLookup, traitImplMatch, pickProvider, dropProviderFor, explicitEqFor, resolveAssocChainResult } from "./decl_index.ts";
import { diag, errReportedAt, knownName, expandTypeAlias, scalarOfResolved, uOf, type DeclCheckCtx } from "./context.ts";
import { showType, expandTargetAlias, evalConstVal, evalConstDeclByKey, fitConstInt, normalizeTy } from "./ctfe.ts";

export function checkErrorDecl(
  d: ErrorDecl,
  idx: DeclIndex,
  diag: (code: FixCode, msg: string, span: SourceSpan) => void,
): void {
  const isErrorTypeName = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && (nomName(t) === "AnyError" || idx.enums.get(nomName(t))?.kind === "ErrorDecl");
  const isStringField = (t: TypeExpr): boolean =>
    t.kind === "TypeName" && nomName(t) === "String";
  const isViewType = (t: TypeExpr): boolean =>
    (t.kind === "TypeName" && nomName(t) === "str") || t.kind === "TypeSlice";

  const byteOf = (t: TypeExpr, depth = 0): number | null => {
    if (depth > 6) return null;
    switch (t.kind) {
      case "TypeName": {
        const n = nomName(t);
        if (n in INT_BYTES) return intBytesOf(n, idx.typeQueryContext.targetPtrBytes ?? 8)!;
        if (n === "String") return 0;
        const st = idx.structs.get(n);
        if (st) {
          let sum = 0;
          for (const m of st.members) {
            if (m.kind !== "FieldDecl") continue;
            const b = byteOf(m.type, depth + 1);
            if (b === null) return null;
            sum += b;
          }
          return sum;
        }
        if (idx.enums.has(n)) return 16;
        return null;
      }
      case "TypeArray": {
        const n = intLitValue(t.len);
        const e = byteOf(t.elem, depth + 1);
        return n !== null && e !== null ? Number(n) * e : null;
      }
      case "TypeTuple": {
        let sum = 0;
        for (const i of t.items) {
          const b = byteOf(i, depth + 1);
          if (b === null) return null;
          sum += b;
        }
        return sum;
      }
      default: return null;
    }
  };
  const isNonTier1 = (t: TypeExpr): boolean => {
    if (isViewType(t) || isStringField(t)) return false;
    if (t.kind === "TypeRef") return true;
    if (t.kind === "TypeName") {
      const n = nomName(t);
      if (SCALARS.has(n)) return false;
      if (n === "Vec" || n === "AnyError") return true;
      const st = idx.structs.get(n);
      if (st) return st.members.some((m) => m.kind === "FieldDecl" && isNonTier1(m.type));
      if (idx.enums.has(n)) return true;
      return false;
    }
    if (t.kind === "TypeTuple") return t.items.some(isNonTier1);
    if (t.kind === "TypeArray") return isNonTier1(t.elem);
    return false;
  };

  for (const v of d.variants) {
    const fields: { readonly name: string; readonly type: TypeExpr; readonly span: SourceSpan }[] = [
      ...(v.tuplePayload ?? []).map((t, i) => ({ name: `#${i}`, type: t, span: t.span })),
      ...(v.recordPayload ?? []).map((f) => ({ name: f.name, type: f.type, span: f.span })),
    ];
    for (const f of fields) {
      if (f.name === "parent") {
        if (!isErrorTypeName(f.type)) {
          diag(E0218, `\`${d.name}.${v.name}\` 的 parent 字段类型 \`${f.type.kind === "TypeName" ? lastSeg(f.type) : typeHeadName(f.type)}\` 不是错误类型`, f.span);
        }
        continue;
      }
      if (isStringField(f.type)) continue;
      if (isViewType(f.type)) {
        diag("E0203_VIEW_STRUCT_ESCAPE", `\`${d.name}.${v.name}\` 的载荷含视图类型（视图不能随错误逃逸）`, f.span);
        continue;
      }
      if (isNonTier1(f.type)) {
        diag(E0217, `\`${d.name}.${v.name}\` 的载荷字段 \`${f.name}\` 不是 Tier-1 纯值`, f.span);
      }
    }
    let budget = 0;
    let unknown = false;
    for (const f of fields) {
      if (f.name === "parent" || isStringField(f.type) || isViewType(f.type)) continue;
      const b = byteOf(f.type);
      if (b === null) { unknown = true; break; }
      budget += b;
    }
    if (!unknown && budget > 8) {
      diag(E0217, `\`${d.name}.${v.name}\` 的载荷总宽 ${budget}B 超出 Tier-1 8B 预算`, v.span);
    }
  }
}

export const DISCRETE_CONST_SCALARS: ReadonlySet<string> = new Set([
    "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "bool", "char",
]);

/** 擦除去向：剥掉 `T ! E`、`T?` 后的 `dyn` / `heap dyn` / `heap fn` / `gc dyn` / `gc fn` 位。 */
export const erasureWant = (want: TypeExpr): { wantU: TypeExpr; heapWrap: boolean; dynWant: TypeDyn | null; heapFnWant: boolean } | null => {
  let wantU = want.kind === "TypeResult" ? want.ok : want;
  if (wantU.kind === "TypeNullable") wantU = wantU.inner;
  const ref = wantU.kind === "TypeRef" && (wantU.ctor === "heap" || isStrongGc(wantU)) ? wantU : null;
  const heapWrap = ref !== null;
  const dynWant: TypeDyn | null = wantU.kind === "TypeDyn" ? wantU
    : ref !== null && ref.inner.kind === "TypeDyn" ? ref.inner : null;
  const heapFnWant = ref !== null && ref.inner.kind === "TypeFn";
  return dynWant === null && !heapFnWant ? null : { wantU, heapWrap, dynWant, heapFnWant };
};

/**
 * S5b1-9：擦除校验在叶子上（S5 设计 §4“叶子……在这里校验 E0203、E0512、E0515”）。由 `assertCompat`
 * 在叶子上调用：`want` 已经过壳下推和元组 / 数组逐位拆分，`act` 是叶子自己的类型。
 * - 视图（含 heap/gc 壳里的视图）擦进 `heap dyn` 报 E0203（`heap fn` 不是这条禁令）；
 * - 具体类型擦除为 `dyn` / `heap dyn` 须存在 `impl Trait for T`：目标能匹配而约束不满足报 E0515，都不匹配报 E0512
 *   （裁定 2026-10-30，只查关系存在）。dyn 续传和类型未知不查。
 * 字面量叶子不经这里：`literalCompatCo` 只收能定型为实现了该 trait 的标量的字面量。
 */
export const checkErasureLeaf = (dc: DeclCheckCtx, want: TypeExpr, leaf: Expr, act: TypeExpr): void => {
  const ew = erasureWant(want);
  if (ew === null) return;
  const { wantU, heapWrap, dynWant, heapFnWant } = ew;
  /** 变异点 (b2)：视图（含 heap/gc 壳里的视图）擦进 heap dyn 报 E0203。heap fn 不是这条禁令。清空函数体则放行。 */
  const rejectHeapViewErasure = (src0: TypeExpr): boolean => {
    if (heapFnWant) return false;
    let src = src0;
    // 台账 D93：已经是 `heap dyn` / `gc dyn` 的值自己就是堆（托管）盒，不是擦除入口，不是视图；
    // 只有裸 `dyn`（栈借用胖指针）才是视图。不能先剥壳再问内层：剥掉 `heap` 的 `dyn Tr` 会被当成栈视图
      if (src.kind === "TypeRef" && (src.ctor === "heap" || src.ctor === "gc")) {
      if (src.inner.kind === "TypeDyn") return false;
      src = src.inner;
    }
      if (src.kind === "TypeFn") return false;
    return isViewType(dc.in.predIx, src) === "yes";
  };
  const wrapCtor = wantU.kind === "TypeRef" ? wantU.ctor : "heap";
  if (heapWrap && rejectHeapViewErasure(act)) {
      diag(dc, E0203, `视图值不得擦除进 \`${wrapCtor} ${heapFnWant ? "fn" : "dyn"}\`（视图借用在装箱后失效）`, leaf.span);
    return;
  }
  if (dynWant === null) return;
  // S2.4-1 Q3（next/01 §2.1）：强 gc / gc dyn 严禁擦除为栈 dyn，由所有权检查器统一报 E0215，此处不叠报 E0512/E0515
  if (!heapWrap && isStrongGc(act)) return;
  // next/05 §5.3（旁路清单：持有 guard 的类型擦除为 `heap dyn` / `gc dyn`）：`TreeOnly` 值（guard、冷 Fiber 及含它们的类型）在擦除点报 E0335，`@safe` 不豁免；
  // 于是四种擦除类型的 TreeOnly 恒为假。已经是 dyn 的值续传不是擦除
    if (heapWrap && act.kind !== "TypeDyn" && treeOnlyType(dc.in.predIx, act) === "yes") {
      diag(dc, E0335, `\`${showType(dc, act)}\` 含 \`TreeOnly\` 值（guard 等），不能擦除进 \`${wrapCtor} dyn\`（next/05 §5.3，\`@safe\` 不豁免）`, leaf.span);
    return;
  }
  const traitName0 = nomName(dynWant.target);
  // 关闭 D385：擦除叶子仅剥 heap / 强 gc / borrow 壳，严禁剥 raw / handle / gc(weak)
  const eraseTy =
    act.kind === "TypeRef" && (act.ctor === "heap" || act.ctor === "borrow" || (act.ctor === "gc" && !act.params.includes("weak")))
      ? act.inner
      : act;
  const dynPass = eraseTy.kind === "TypeDyn"
    || (eraseTy.kind === "TypeName" && (nomName(eraseTy) === "dyn" || nomName(eraseTy) === "mutdyn"));
  const unknown = eraseTy.kind === "TypeName" && (eraseTy.path[0] === "<opaque>" || (!knownName(dc, nomName(eraseTy)) && !dc.state.ctx.typeParams.has(nomName(eraseTy))));
  const isBareTypeParam = eraseTy.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(eraseTy));
  const hasTraitImpl =
    traitImplFor(dc, traitName0, eraseTy) !== null ||
    (!isBareTypeParam && satisfiesTrait(dc, eraseTy, traitName0, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets)) ||
    (!isBareTypeParam && traitName0 === "Debug" && act !== eraseTy && satisfiesTrait(dc, act, "Debug", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets));
  if (!dynPass && !unknown && !hasTraitImpl) {
    // IT-2 第 5、6 条：目标模式能匹配而约束不满足报 E0515（与方法调用、`<T: Tr>` 实参同码）；目标都不匹配报 E0512
    const byPattern = traitImplMatch(dc.in.idx, traitName0, eraseTy, null);
    const bi = checkBuiltinTraitImplBounds(dc, eraseTy, traitName0, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets);
      if (byPattern !== null) {
        diag(dc, E0515, `\`${showType(dc, eraseTy)}\` 匹配 \`impl ${traitName0} for ${showType(dc, byPattern.forType)}\` 的目标，但不满足该 impl 的形参约束，不能擦除为 \`${wantU.kind === "TypeRef" ? `${wrapCtor} ` : ""}dyn ${traitName0}\``, leaf.span);
      } else if (bi.hasImpl && !bi.satisfied && bi.failedArg && bi.failedBound) {
        diag(dc, E0515, `\`${showType(dc, eraseTy)}\` 的类型实参 \`${showType(dc, bi.failedArg)}\` 不满足 \`${bi.failedBound}\` 约束，不能擦除为 \`${wantU.kind === "TypeRef" ? `${wrapCtor} ` : ""}dyn ${traitName0}\``, leaf.span);
      } else {
        diag(dc, E0512, `\`${showType(dc, eraseTy)}\` 未实现 trait \`${traitName0}\`，不能擦除为 \`${wantU.kind === "TypeRef" ? `${wrapCtor} ` : ""}dyn ${traitName0}\``, leaf.span);
    }
  }
};

export const extractBounds = (dc: DeclCheckCtx, tps: readonly TypeParam[], base?: ReadonlyMap<string, ReadonlySet<string>>): Map<string, ReadonlySet<string>> => {
  const outMap = new Map<string, ReadonlySet<string>>(base);
  for (const tp of tps) {
    if (tp.isConst) continue;
    const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
    outMap.set(tp.name, new Set(exp.traitKeys));
  }
  return outMap;
};

/** 收集每个泛型形参直接引用的约束别名展示串（供 member_access / check E0339 9A 诊断） */
export const extractBoundAliasInfo = (
  dc: DeclCheckCtx,
  tps: readonly TypeParam[],
  base?: ReadonlyMap<string, readonly string[]>,
): Map<string, readonly string[]> => {
  const outMap = new Map<string, readonly string[]>(base);
  for (const tp of tps) {
    if (tp.isConst) continue;
    const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
    if (exp.aliasDisplays.length > 0) outMap.set(tp.name, exp.aliasDisplays);
  }
  return outMap;
};

export const extractConstParams = (dc: DeclCheckCtx, 
  tps: readonly TypeParam[],
  base?: ReadonlyMap<string, TypeExpr>,
): Map<string, TypeExpr> => {
  const outMap = new Map<string, TypeExpr>(base);
  for (const tp of tps) {
    if (tp.isConst && tp.constType !== undefined && tp.constType !== null) {
      outMap.set(tp.name, expandTypeAlias(dc, tp.constType) ?? tp.constType);
    }
  }
  return outMap;
};

/**
 * 查 `BASE_BUILTIN_INDEX.traitImpls` 判断内建宿主 `host`（附带类型实参 `args`）是否满足 `traitName`；
 * 若宿主存在该条件 impl 但某个类型实参不满足其 `typeParamBounds`，返回失败的实参与约束名，供直接调用点报 `E0515`。
 */
export const checkBuiltinTraitImplBounds = (
  dc: DeclCheckCtx,
  t0: TypeExpr,
  traitName: string,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
  depth = 0,
  visiting: ReadonlySet<string> = new Set(),
): { readonly hasImpl: boolean; readonly satisfied: boolean; readonly failedArg?: TypeExpr; readonly failedBound?: string } => {
  const t = expandTypeAlias(dc, t0) ?? t0;
  const h = builtinHostKeyAndArgs(t as unknown as import("../../frontend/surface_ast.ts").TypeExpr);
  if (h === null) return { hasImpl: false, satisfied: false };
  const ti = lookupBuiltinTraitImpl(h.host, traitName);
  if (ti === undefined) return { hasImpl: false, satisfied: false };
  for (let i = 0; i < ti.typeParams.length; i++) {
    const tpName = ti.typeParams[i]!;
    const reqBounds = ti.typeParamBounds[tpName];
    if (!reqBounds || reqBounds.length === 0) continue;
    if (i >= h.args.length) continue;
    const arg = h.args[i]! as unknown as TypeExpr;
    for (const b of reqBounds) {
      if (!satisfiesTrait(dc, arg, b, tpBounds, tpSets, depth + 1, visiting)) {
        return { hasImpl: true, satisfied: false, failedArg: arg, failedBound: b };
      }
    }
  }
  return { hasImpl: true, satisfied: true };
};

/**
 * D338 前半（P-37 §3.6，设计卡 FC-1～FC-4 + 第 0 步核对补充确认项 3）：
 * 内建方法 / 关联函数 / iter fn 泛型约束通用校验单一定义处。
 * - 从 `BASE_BUILTIN_INDEX.decls` 读取宿主自身声明的约束集合，仅校验方法层额外约束（避免在类型形成处已由 `walkTypes` 报错的语料上新行列叠报 `E0515`，并自然满足 `P-33 Q2-A` 具体视图豁免）；
 * - 命中 `BUILTIN_TYPE_SET_ALIASES`（如 `Int`）分流至 `satisfiesCandidateSet`，其余走 `satisfiesTrait`；
 * - 任一额外约束不满足且 `report === true` 时统一报 `E0515`。
 */
export const checkBuiltinSigBounds = (
  dc: DeclCheckCtx,
  b: BuiltinSig,
  hostName: string,
  hostLabel: string,
  methodName: string,
  typeArgs: readonly TypeExpr[],
  span: SourceSpan,
  report: boolean,
): { readonly ok: boolean; readonly failedTp?: string; readonly failedArg?: TypeExpr; readonly failedBound?: string } => {
  const entries = Object.entries(b.typeParamBounds);
  if (entries.length === 0) return { ok: true };
  const hostDecl = hostName !== "" ? (BASE_BUILTIN_INDEX.decls.structs[hostName] ?? BASE_BUILTIN_INDEX.decls.enums[hostName]) : undefined;
  const hostDeclared = hostDecl
    ? extractBounds(dc, hostDecl.typeParams as unknown as readonly TypeParam[])
    : new Map<string, ReadonlySet<string>>();
  const boundKeys = Object.keys(b.typeParamBounds);
  let ok = true;
  let firstFail: { readonly failedTp: string; readonly failedArg: TypeExpr; readonly failedBound: string } | undefined;
  const callLabel = hostLabel !== "" ? `${hostLabel}.${methodName}` : methodName;
  for (const [tpName, reqBounds] of entries) {
    const declaredSet = hostDeclared.get(tpName);
    const extraBounds = declaredSet ? reqBounds.filter((bn) => !declaredSet.has(bn)) : reqBounds;
    if (extraBounds.length === 0) continue;
    const tpIdx = b.sig.typeParams.indexOf(tpName);
    const argIdx = tpIdx >= 0 ? tpIdx : boundKeys.indexOf(tpName);
    if (argIdx < 0 || argIdx >= typeArgs.length) continue;
    const rawArg = typeArgs[argIdx]!;
    if (rawArg.kind === "TypeConstArg") continue;
    const arg = expandTypeAlias(dc, rawArg) ?? rawArg;
    if (arg.kind === "TypeName") {
      const an = nomName(arg);
      if (an === "<opaque>" || an === "Self") continue;
      if (!dc.state.ctx.typeParams.has(an) && !knownName(dc, an) && !BUILTIN_HOSTS.has(an) && !NOMINAL_BUILTIN_TYPES.has(an) && !SCALARS.has(an)) {
        continue;
      }
    }
    for (const bound of extraBounds) {
      const tsMembers = BUILTIN_TYPE_SET_ALIASES[bound];
      let satisfied: boolean;
      if (tsMembers !== undefined) {
        const candSet: CandSet = new Map(
          tsMembers.map((m) => [m, { kind: "TypeName", path: [m], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr] as const),
        );
        satisfied = satisfiesCandidateSet(dc, arg, candSet, dc.state.ctx.typeParamSets);
      } else {
        satisfied = satisfiesTrait(dc, arg, bound, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets);
      }
      if (!satisfied) {
        ok = false;
        firstFail ??= { failedTp: tpName, failedArg: arg, failedBound: bound };
        if (report) {
          const msg = AUTO_MARKER_TRAITS.has(bound)
            ? autoMarkerFailMsg(dc, arg, bound, `\`${callLabel}\` 的类型实参`, "")
            : `\`${callLabel}\` 要求类型实参 \`${showType(dc, arg)}\` 满足 \`${tpName}: ${bound}\` 约束`;
          diag(dc, E0515, msg, span);
        }
      }
    }
  }
  return firstFail !== undefined ? { ok, ...firstFail } : { ok };
};

const evalAutoMarker = (ix: PredIndex, t: TypeExpr, marker: string): PredAnswer => {
  switch (marker) {
    case "NonView": return nonViewType(ix, t, true);
    case "Boxable": return boxableType(ix, t, true);
    case "ArenaStorable": return arenaStorableType(ix, t);
    case "TrivialCopy": return trivialCopyType(ix, t);
    case "SharedValue": return sharedValueType(ix, t);
    case "UniqueMove": return uniqueMoveType(ix, t);
    case "Send": return sendType(ix, t);
    case "Sync": return syncType(ix, t);
    case "FfiSafe": return ffiSafeType(ix, t);
    default: return "deferred";
  }
};

const buildMarkerPredIx = (
  dc: DeclCheckCtx,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  tpSets: ReadonlyMap<string, CandSet>,
): PredIndex => {
  const merged = new Map<string, ReadonlySet<string>>();
  for (const [k, bs] of tpBounds) merged.set(k, bs);
  for (const [k, cands] of tpSets) {
    if (cands.size === 0) continue;
    const cts = candTypes(cands);
    const cur = new Set<string>(merged.get(k) ?? []);
    const emptyIx: PredIndex = { ...dc.in.predIx, typeParams: new Map() };
    for (const marker of AUTO_MARKER_TRAITS) {
      if (cur.has(marker)) continue;
      if (cts.every((c) => evalAutoMarker(emptyIx, c, marker) !== "no")) {
        cur.add(marker);
      }
    }
    merged.set(k, cur);
  }
  return { ...dc.in.predIx, typeParams: merged };
};

/** P-33：为 `NonView` / `Boxable` 及一般约束定制诊断文案与改写提示（含约束别名组合提示） */
export const autoMarkerFailMsg = (
  dc: DeclCheckCtx,
  arg: TypeExpr,
  traitName: string,
  contextLabel: string,
  srcNote: string,
): string => {
  const resolved = expandTypeAlias(dc, arg) ?? arg;
  const shown = showType(dc, arg);
  const viewPredIx = buildMarkerPredIx(dc, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets);
  if (traitName === "NonView") {
    if (resolved.kind === "TypeName" && resolved.path.length === 1 && nomName(resolved) === "Self") {
      return `${contextLabel}：\`Self\` 不满足 \`NonView\` 约束（视图不得存入容器）${srcNote}；请为 trait 声明加上 \`: NonView\`（如 \`trait Tr: NonView\`）`;
    }
    if (isViewType(viewPredIx, resolved) === "yes") {
      return `${contextLabel}：视图类型 \`${shown}\` 不满足 \`NonView\` 约束（视图不得存入容器）${srcNote}`;
    }
    if (isAbstractAssocProj(resolved)) {
      const seg = (resolved as Extract<TypeExpr, { kind: "TypeName" }>).path.slice(-1)[0]!;
      return `${contextLabel}不满足 \`NonView\` 约束（视图不得存入容器）${srcNote}；请在关联类型声明上补写 \`NonView\` 约束（如 \`type ${seg}: NonView\`）`;
    }
    return `${contextLabel}不满足 \`NonView\` 约束（视图不得存入容器）${srcNote}；请为泛型形参补写 \`NonView\` 约束（如 \`<${typeHeadName(arg)}: NonView>\`，常用组合可用约束别名如 \`type Key = NonView + Eq + Hash\`）`;
  }
  if (traitName === "Boxable") {
    if (isRefCtor(resolved)) {
      return `${contextLabel}：引用构造器 \`${shown}\` 不满足 \`Boxable\` 约束（引用构造器不得直接嵌套，请经具名 struct 字段包装）${srcNote}`;
    }
    if (resolved.kind === "TypeNullable") {
      return `${contextLabel}：可空类型 \`${shown}\` 不满足 \`Boxable\` 约束（引用构造器直接内层不得为 \`T?\`，可空引用请写外层 \`?\` 或经具名 struct 字段包装）${srcNote}`;
    }
    if (isViewType(viewPredIx, resolved) === "yes") {
      return `${contextLabel}：视图类型 \`${shown}\` 不满足 \`Boxable\` 约束（视图不得作为引用构造器载荷）${srcNote}`;
    }
    if (resolved.kind === "TypeName" && resolved.path.length === 1 && nomName(resolved) === "Self") {
      return `${contextLabel}：\`Self\` 不满足 \`Boxable\` 约束${srcNote}；请为 trait 声明加上 \`: Boxable\`（如 \`trait Tr: Boxable\`）`;
    }
    if (isAbstractAssocProj(resolved)) {
      const seg = (resolved as Extract<TypeExpr, { kind: "TypeName" }>).path.slice(-1)[0]!;
      return `${contextLabel}不满足 \`Boxable\` 约束${srcNote}；请在关联类型声明上补写 \`Boxable\` 约束（如 \`type ${seg}: Boxable\`）`;
    }
    return `${contextLabel}不满足 \`Boxable\` 约束${srcNote}；请为泛型形参补写 \`Boxable\` 约束（如 \`<${typeHeadName(arg)}: Boxable>\`，常用组合可用约束别名如 \`type Key = Boxable + Eq + Hash\`）`;
  }
  if (traitName === "ArenaStorable") {
    if (resolved.kind === "TypeName" && resolved.path.length === 1 && nomName(resolved) === "Self") {
      return `${contextLabel}：\`Self\` 不满足 \`ArenaStorable\` 约束（需不含析构、\`gc\` 与视图）${srcNote}；请为 trait 声明加上 \`: ArenaStorable\`（如 \`trait Node: ArenaStorable\`）`;
    }
    if (isViewType(viewPredIx, resolved) === "yes") {
      return `${contextLabel}：视图类型 \`${shown}\` 不满足 \`ArenaStorable\` 约束（文本用 \`arena str\`，动态序列用 \`arena []T\`）${srcNote}`;
    }
    if (!isAbstractTypeForArena(dc, resolved, dc.state.ctx.typeParams)) {
      return `${contextLabel}：\`${shown}\` 不满足 \`ArenaStorable\` 约束（需要析构、含 \`gc\` 内容或非可存类型，不能存入 Arena）${srcNote}`;
    }
    if (isAbstractAssocProj(resolved)) {
      const seg = (resolved as Extract<TypeExpr, { kind: "TypeName" }>).path.slice(-1)[0]!;
      return `${contextLabel}不满足 \`ArenaStorable\` 约束${srcNote}；请在关联类型声明上补写 \`ArenaStorable\` 约束（如 \`type ${seg}: ArenaStorable\`）`;
    }
    return `${contextLabel}不满足 \`ArenaStorable\` 约束${srcNote}；请为泛型形参补写 \`ArenaStorable\` 约束（如 \`<${typeHeadName(arg)}: ArenaStorable>\`，常用组合可用约束别名如 \`type ArenaObj = Boxable + ArenaStorable\`）`;
  }
  return `${contextLabel}不满足 \`${traitName}\` 约束${srcNote}`;
};

/**
 * P-33 + D381：引用构造器直接内层定义处唯一检查入口（`walkTypes` 的 `TypeRef` 与 `check.ts` 的 `NewExpr` 共用）：
 * - 豁免 `shared`/`raw`（`E0109` 门禁 / v0.4）、`heap`/`gc` 擦除载体（`dyn`/`fn`）与 `arena str`；
 * - 已触发 `E0304`/`E0306` 的嵌套引用构造器或内层 `T?` 不重报；
 * - 具体视图：`heap`/`gc`/`handle`/`borrow` 统一在此唯一定义处报 `E0203`（`dedupSameLine` 避免同行标注与 `new` 叠报）；
 * - 泛型形参 / `Self` / 关联类型投影不满足 `Boxable` 时在定义处直接报 `E0515`。
 */
export const checkRefCtorInnerBoxable = (
  dc: DeclCheckCtx,
  ctor: string,
  innerTy: TypeExpr,
  span: SourceSpan,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  tpSets: ReadonlyMap<string, CandSet>,
  dedupSameLine = false,
): void => {
  if (ctor === "shared") return;
  if (ctor === "raw") {
    checkRawInnerWellformed(
      dc,
      innerTy,
      span,
      buildMarkerPredIx(dc, tpBounds, tpSets),
      (t) => satisfiesTrait(dc, t, "NonView", tpBounds, tpSets),
      (arg) => autoMarkerFailMsg(dc, arg, "NonView", `原生指针 \`raw ${showType(dc, arg)}\` 的内层类型`, ""),
      dedupSameLine,
      false,
    );
    return;
  }
  const innerResolved = expandTypeAlias(dc, innerTy) ?? innerTy;
  if ((ctor === "heap" || ctor === "gc") && (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn")) return;
  if (ctor === "arena") {
    if (innerResolved.kind === "TypeName" && nomName(innerResolved) === "str") return;
    if (innerResolved.kind === "TypeSlice" && !innerResolved.mutable) {
      // P-33 §9.3：`arena []T` / `arena(mut) []T` 豁免 Boxable 与 E0203，仅查元素 T 满足 ArenaStorable（具体报 E0327、泛型报 E0515）
      checkArenaStorableArg(
        dc,
        innerResolved.elem,
        span,
        tpBounds,
        buildMarkerPredIx(dc, tpBounds, tpSets),
        (t) => satisfiesTrait(dc, t, "ArenaStorable", tpBounds, tpSets),
        `\`arena []${showType(dc, innerResolved.elem)}\` 的元素类型`,
      );
      return;
    }
    if (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn") return; // 已由 walkTypes 报 E0304，不叠报
    if (isRefCtor(innerResolved) || nullableInner(ctor, innerResolved)) return; // 已报 E0304，不叠报
    if (isAbstractTypeForArena(dc, innerResolved, tpBounds)) {
      const boxOk = satisfiesTrait(dc, innerResolved, "Boxable", tpBounds, tpSets);
      const storOk = satisfiesTrait(dc, innerResolved, "ArenaStorable", tpBounds, tpSets);
      if (!boxOk && !storOk) {
        const tn = typeHeadName(innerTy);
        diag(
          dc,
          E0515,
          `引用构造器 \`arena ${showType(dc, innerTy)}\` 的内层类型不满足 \`Boxable + ArenaStorable\` 约束；请补写 \`<${tn}: Boxable + ArenaStorable>\`（常用组合可用约束别名如 \`type ArenaObj = Boxable + ArenaStorable\`）`,
          span,
        );
      } else if (!boxOk) {
        diag(dc, E0515, autoMarkerFailMsg(dc, innerTy, "Boxable", `引用构造器 \`arena ${showType(dc, innerTy)}\` 的内层类型`, ""), span);
      } else if (!storOk) {
        diag(dc, E0515, autoMarkerFailMsg(dc, innerTy, "ArenaStorable", `引用构造器 \`arena ${showType(dc, innerTy)}\` 的内层类型`, ""), span);
      }
      return;
    }
    checkArenaStorableArg(
      dc,
      innerTy,
      span,
      tpBounds,
      buildMarkerPredIx(dc, tpBounds, tpSets),
      (t) => satisfiesTrait(dc, t, "ArenaStorable", tpBounds, tpSets),
      `\`arena ${showType(dc, innerTy)}\` 的对象类型`,
      dedupSameLine,
    );
    return;
  }
  if (isRefCtor(innerResolved) || nullableInner(ctor, innerResolved)) return;
  const predIx = buildMarkerPredIx(dc, tpBounds, tpSets);
  if (isViewType(predIx, innerResolved) === "yes") {
    if (dedupSameLine && hasDiagAt(dc, E0203, span, true)) return;
    if (ctor === "handle" || ctor === "borrow") {
      diag(dc, E0203, `\`${ctor}\` 的载荷不得是视图类型 \`${showType(dc, innerResolved)}\`（句柄表项与 guard 都不能指向借用视图）`, span);
    } else {
      diag(dc, E0203, `\`${ctor}\` 的载荷不得是视图类型 \`${showType(dc, innerResolved)}\`（视图不得驻留堆上）`, span);
    }
    return;
  }
  if (!satisfiesTrait(dc, innerResolved, "Boxable", tpBounds, tpSets)) {
    diag(dc, E0515, autoMarkerFailMsg(dc, innerTy, "Boxable", `引用构造器 \`${ctor} ${showType(dc, innerTy)}\` 的内层类型`, ""), span);
  }
};

export const satisfiesTrait = (dc: DeclCheckCtx, 
  t0: TypeExpr,
  traitName: string,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
  depth = 0,
  visiting: ReadonlySet<string> = new Set(),
): boolean => {
  if (traitName === "Debug" ? depth > 64 : depth > 8) return true;
  const t = expandTypeAlias(dc, t0) ?? t0;
  // P-33 + D231 + D255：全部内建自动标记（含裸形参、Self、抽象关联类型投影及复合包装）统一走 predicates.ts 单源谓词
  if (AUTO_MARKER_TRAITS.has(traitName)) {
    if (t.kind === "TypeName" && t.path.length === 1) {
      const n = nomName(t);
      if (n === "<opaque>") return true;
      // 第 0 步核对补充 #3：Self 收紧仅对 AUTO_MARKER_TRAITS 生效；协议 trait 与用户 trait 保持现状
      if (n === "Self") {
        return tpBounds.has("Self") ? tpBounds.get("Self")!.has(traitName) : true;
      }
    }
    const predIx = buildMarkerPredIx(dc, tpBounds, tpSets);
    return evalAutoMarker(predIx, t, traitName) !== "no";
  }
  switch (t.kind) {
    case "TypeName": {
      if (isUnresolvedConcreteProj(t)) return false;
      if (isAbstractAssocProj(t)) {
        const abs = resolveAbstractTypeBounds(t, tpBounds, dc.in.idx.traits, dc.in.idx.boundAliasCtx);
        if (abs === null) return false;
        if (abs.traitKeys.has(traitName)) return true;
        if (abs.rawUnionTypes !== null && abs.rawUnionTypes.length > 0) {
          return abs.rawUnionTypes.every((c) => satisfiesTrait(dc, c, traitName, new Map(), tpSets, depth + 1));
        }
        return false;
      }
      const n = nomName(t);
      if (n === "<opaque>" || n === "Self") return true;
      if (tpBounds.has(n)) {
        const bs = tpBounds.get(n)!;
        // 内建超 trait 闭包（Ord -> Eq）已在 bound_alias.ts 展开入口一次性完成，此处直接查闭包结果
        if (bs.has(traitName)) return true;
        const cands = tpSets.get(n);
        if (cands !== undefined && cands.size > 0) {
          // 台账 D189 / D209：逐候选按完整类型判 trait 满足，保留 tpSets 供嵌套类型集形参（如 W<U>）继续查候选集
          return candTypes(cands).every((c) => satisfiesTrait(dc, c, traitName, new Map(), tpSets, depth + 1));
        }
        return false;
      }
      // P-06 v2.2：所有错误类型（含内建错误与用户 error）与 AnyError 自动满足 Display / Debug；void 满足 Debug（供 void ! E）
      if ((traitName === "Display" || traitName === "Debug") && (dc.in.idx.errors.has(n) || n === "AnyError")) {
        return true;
      }
      if (traitName === "Debug" && n === "void") return true;
      // P-31：内建类型（标量、字符串族、容器、内建枚举、内建错误等）统一查 BASE_BUILTIN_INDEX.traitImpls；
      // 同时允许用户为内建类型编写本地 trait 的 impl（走 traitImplFor）
      const stCheck = dc.in.idx.structs.get(n);
      const isShadowedByUserStruct = stCheck !== undefined && !(stCheck.attrs?.some((a) => a.name === "builtin") ?? false);
      const isBuiltinNamed =
        !isShadowedByUserStruct &&
        (BUILTIN_HOSTS.has(n) ||
          NOMINAL_BUILTIN_TYPES.has(n) ||
          SCALARS.has(n) ||
          BASE_BUILTIN_INDEX.traitImpls[n] !== undefined);
      if (isBuiltinNamed) {
        const bi = checkBuiltinTraitImplBounds(dc, t, traitName, tpBounds, tpSets, depth, visiting);
        if (bi.hasImpl) return bi.satisfied;
        return traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null;
      }
      // 台账 D149：名义类型带 `@operator("==")`（按实例的提供者，与 explicitEqFor 同口径）满足 Eq，与 `impl Eq` 等价（next/01 §1.2 第 2 条“相等比较桥接”）；
      // 不自动带来 Hash（成组一致性规则 1），Ord 仍要求显式 impl Ord
      if (traitName === "Eq" && pickProvider(dc.in.idx, { kind: "op", op: "==", arity: 2 }, t) !== null) return true;
      if (dc.in.idx.errors.has(n)) {
        return traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null;
      }
      if (traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null) return true;
      const stDecl = dc.in.idx.structs.get(n);
      if (stDecl !== undefined) {
        if (traitName === "Ord") return false;
        if (traitName === "Eq") {
          // P-24：类型头已有显式 Eq impl 的实例族不再走自动派生（`impl Eq for W<i64>` 后 W<u8> 不白得 ==）
          if (dropProviderFor(dc.in.idx, t) !== null || dc.in.idx.explicitEq.has(n)) return false;
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const fields = stDecl.members.filter(
            (m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl",
          );
          const projLookup = assocTraitLookup(dc.in.idx);
          return fields.every((f) =>
            satisfiesTrait(dc, substTypeParams(f.type, stDecl.typeParams, args, projLookup), "Eq", tpBounds, tpSets, depth + 1),
          );
        }
        if (traitName === "Hash") {
          if (dropProviderFor(dc.in.idx, t) !== null || explicitEqFor(dc.in.idx, t) || dc.in.idx.explicitEq.has(n)) return false;
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const fields = stDecl.members.filter(
            (m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl",
          );
          const projLookup = assocTraitLookup(dc.in.idx);
          return fields.every((f) => {
            const ft = substTypeParams(f.type, stDecl.typeParams, args, projLookup);
            return (
              satisfiesTrait(dc, ft, "Eq", tpBounds, tpSets, depth + 1) &&
              satisfiesTrait(dc, ft, "Hash", tpBounds, tpSets, depth + 1)
            );
          });
        }
        if (traitName === "Debug") {
          if (dc.in.idx.explicitDebug.has(n)) return false;
          const ck = `Debug|${keyOf(t)}`;
          if (visiting.has(ck)) return true;
          const nextVisiting = new Set(visiting);
          nextVisiting.add(ck);
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const pubFields = stDecl.members.filter(
            (m): m is Extract<typeof m, { kind: "FieldDecl" }> => m.kind === "FieldDecl" && m.vis === "pub",
          );
          const projLookup = assocTraitLookup(dc.in.idx);
          return pubFields.every((f) =>
            satisfiesTrait(dc, substTypeParams(f.type, stDecl.typeParams, args, projLookup), "Debug", tpBounds, tpSets, depth + 1, nextVisiting),
          );
        }
        return false;
      }
      const enDecl = dc.in.idx.onlyEnums.get(n);
      if (enDecl !== undefined) {
        if (traitName === "Ord") return false;
        if (traitName === "Eq") {
          if (dropProviderFor(dc.in.idx, t) !== null || dc.in.idx.explicitEq.has(n)) return false;
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const payloads = enDecl.variants.flatMap((v) => [
            ...(v.tuplePayload ?? []),
            ...(v.recordPayload ?? []).map((f) => f.type),
          ]);
          const projLookup = assocTraitLookup(dc.in.idx);
          return payloads.every((pt) =>
            satisfiesTrait(dc, substTypeParams(pt, enDecl.typeParams, args, projLookup), "Eq", tpBounds, tpSets, depth + 1),
          );
        }
        if (traitName === "Hash") {
          if (dropProviderFor(dc.in.idx, t) !== null || explicitEqFor(dc.in.idx, t) || dc.in.idx.explicitEq.has(n)) return false;
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const payloads = enDecl.variants.flatMap((v) => [
            ...(v.tuplePayload ?? []),
            ...(v.recordPayload ?? []).map((f) => f.type),
          ]);
          const projLookup = assocTraitLookup(dc.in.idx);
          return payloads.every((pt) => {
            const ft = substTypeParams(pt, enDecl.typeParams, args, projLookup);
            return (
              satisfiesTrait(dc, ft, "Eq", tpBounds, tpSets, depth + 1) &&
              satisfiesTrait(dc, ft, "Hash", tpBounds, tpSets, depth + 1)
            );
          });
        }
        if (traitName === "Debug") {
          if (dc.in.idx.explicitDebug.has(n)) return false;
          if (enDecl.vis !== "pub") return true;
          const ck = `Debug|${keyOf(t)}`;
          if (visiting.has(ck)) return true;
          const nextVisiting = new Set(visiting);
          nextVisiting.add(ck);
          const args = t.segArgs[t.segArgs.length - 1] ?? [];
          const payloads = enDecl.variants.flatMap((v) => [
            ...(v.tuplePayload ?? []),
            ...(v.recordPayload ?? []).map((f) => f.type),
          ]);
          const projLookup = assocTraitLookup(dc.in.idx);
          return payloads.every((pt) =>
            satisfiesTrait(dc, substTypeParams(pt, enDecl.typeParams, args, projLookup), "Debug", tpBounds, tpSets, depth + 1, nextVisiting),
          );
        }
        return false;
      }
      return true;
    }
    case "TypeRef": {
      if (traitName === "Debug") {
        if (t.ctor === "heap") return satisfiesTrait(dc, t.inner, "Debug", tpBounds, tpSets, depth + 1, visiting);
        return true;
      }
      const bi = checkBuiltinTraitImplBounds(dc, t, traitName, tpBounds, tpSets, depth, visiting);
      if (bi.hasImpl) return bi.satisfied;
      return traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null;
    }
    case "TypeSlice":
    case "TypeArray":
    case "TypeNullable":
    case "TypeResult": {
      const bi = checkBuiltinTraitImplBounds(dc, t, traitName, tpBounds, tpSets, depth, visiting);
      if (bi.hasImpl) return bi.satisfied;
      return traitImplFor(dc, traitName, t, tpBounds, tpSets, depth) !== null;
    }
    case "TypeFn":
      return traitName === "Debug";
    case "TypeDyn":
      if (traitName === "Debug") return true;
      if (traitName === "Display" && nomName(t.target) === "Display") return true;
      if (traitName === "FmtWrite" && nomName(t.target) === "FmtWrite") return true;
      return false;
    // next/01 §1.2 第 2 条（P-29 附录 E #1/#3，原 T12 已转正、D153 已关）：匿名元组 `(T0, T1, ...)`（个数 >= 2，无上限）按分量归纳满足 Eq/Ord/Hash/Default/Clone/Debug
    case "TypeTuple":
      if (t.items.length < 2) return false;
      if (traitName === "Eq") return t.items.every((i) => satisfiesTrait(dc, i, "Eq", tpBounds, tpSets, depth + 1));
      if (traitName === "Ord") {
        return t.items.every(
          (i) =>
            satisfiesTrait(dc, i, "Eq", tpBounds, tpSets, depth + 1) &&
            satisfiesTrait(dc, i, "Ord", tpBounds, tpSets, depth + 1),
        );
      }
      if (traitName === "Hash") {
        return t.items.every(
          (i) =>
            satisfiesTrait(dc, i, "Eq", tpBounds, tpSets, depth + 1) &&
            satisfiesTrait(dc, i, "Hash", tpBounds, tpSets, depth + 1),
        );
      }
      if (traitName === "Default") return t.items.every((i) => satisfiesTrait(dc, i, "Default", tpBounds, tpSets, depth + 1));
      if (traitName === "Clone") return t.items.every((i) => satisfiesTrait(dc, i, "Clone", tpBounds, tpSets, depth + 1));
      if (traitName === "Debug") return t.items.every((i) => satisfiesTrait(dc, i, "Debug", tpBounds, tpSets, depth + 1, visiting));
      return false;
    default:
      return false;
  }
};

export const satisfiesOrd = (
  dc: DeclCheckCtx,
  t: TypeExpr,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
): boolean => satisfiesTrait(dc, t, "Ord", tpBounds, tpSets);

export const computeCandidateSet = (
  dc: DeclCheckCtx,
  tp: TypeParam,
  emitEmptyDiag: boolean,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
): CandSet | null => {
  if (tp.isConst) return null;
  const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
  if (emitEmptyDiag) {
    for (const bad of exp.invalidUnionBoundItems) {
      diag(dc, E0343, `类型并集 \`|\` 中禁止出现 trait 或约束别名 \`${showType(dc, bad)}\``, bad.span);
    }
  }
  let cands: Map<string, TypeExpr> | null = null;
  if (exp.rawUnionTypes !== null) {
    cands = new Map<string, TypeExpr>();
    for (const raw of exp.rawUnionTypes) {
      const resolved = expandTypeAlias(dc, raw) ?? raw;
      cands.set(keyOf(resolved), resolved);
    }
  }
  if (cands !== null && exp.traits.length > 0) {
    cands = new Map(
      [...cands].filter(([, t]) =>
        exp.traits.every((tr) =>
          // 台账 D189：按候选的完整类型判（不丢实例实参）
          satisfiesTrait(dc, t, tr.key, new Map(), tpSets),
        ),
      ),
    );
  }
  if (cands !== null && cands.size === 0 && emitEmptyDiag) {
    // P-32 #6A：若引用的约束别名已在声明处报过空集，使用处不重复级联 E0515
    const alreadyEmptyAtDecl = exp.referencedBoundAliases.some((k) => dc.in.idx.emptyBoundAliases.has(k));
    if (!alreadyEmptyAtDecl) {
      const traitDesc = exp.traits.length > 0 ? `与 Trait 约束 \`${exp.traits.map((tr) => tr.displayName).join(" + ")}\`` : "";
      diag(
        dc,
        E0515,
        `类型形参 \`${tp.name}\` 的候选类型集${traitDesc}交集为空`,
        tp.span,
      );
    }
  }
  return cands;
};

export const extractCandidateSets = (dc: DeclCheckCtx, 
  tps: readonly TypeParam[],
  base?: ReadonlyMap<string, CandSet>,
  emitEmptyDiag = false,
): Map<string, CandSet> => {
  const outMap = new Map<string, CandSet>(base);
  for (const tp of tps) {
    const s = computeCandidateSet(dc, tp, emitEmptyDiag);
    if (s !== null) outMap.set(tp.name, s);
  }
  return outMap;
};

/** 类型规范化后按身份键比较（`typeSame` 依赖函数声明提升后才就绪的上下文，这里在 walkTypes 期就会被调，所以用结构键） */
export const candNorm = (dc: DeclCheckCtx, t: TypeExpr): TypeExpr =>
  normalizeTy(dc, t) ?? expandTargetAlias(expandTypeAlias(dc, t) ?? t, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);

export const mentionsOpaqueTy = (t: TypeExpr): boolean =>
  (t.kind === "TypeName" && nomName(t) === "<opaque>") || typeChildren(t).some(mentionsOpaqueTy);

/** 候选集里是否有与 `t` 相同的候选：完整类型比较（`W<bool>` 不是 `W<i64>`）；`t` 里有不可证的占位（`<opaque>`）时按头名放行（能力域，与 typeSame 同口径） */
export const candHas = (dc: DeclCheckCtx, cands: CandSet, t: TypeExpr): boolean => {
  const tn = candNorm(dc, t);
  const tk = keyOf(tn);
  return candTypes(cands).some((c) => {
    const cn = candNorm(dc, c);
    return keyOf(cn) === tk || (mentionsOpaqueTy(tn) && typeHeadName(cn) === typeHeadName(tn));
  });
};

export const satisfiesCandidateSet = (dc: DeclCheckCtx, 
  arg0: TypeExpr,
  cands: CandSet,
  curSets: ReadonlyMap<string, CandSet>,
): boolean => {
  // P-23：isize/usize 是目标别名（isize→i64、usize→u64）——先规范化再查候选集
  const arg = candNorm(dc, arg0);
  if (arg.kind === "TypeName" && isAbstractAssocProj(arg)) {
    const abs = resolveAbstractTypeBounds(arg, dc.state.ctx.typeParams, dc.in.idx.traits, dc.in.idx.boundAliasCtx);
    if (abs !== null && abs.rawUnionTypes !== null && abs.rawUnionTypes.length > 0) {
      return abs.rawUnionTypes.every((x) => candHas(dc, cands, x));
    }
    return false;
  }
    if (arg.kind === "TypeName" && arg.path.length === 1 && (arg.segArgs[0]?.length ?? 0) === 0) {
    const n = arg.path[0]!;
    if ( n === "<opaque>" || n === "Self") return true;
    const subSet = curSets.get(n);
    // 台账 D189：类型形参逐候选按完整类型落在要求的候选集内
    if (subSet !== undefined) return candTypes(subSet).every((x) => candHas(dc, cands, x));
  }
  return candHas(dc, cands, arg);
};

/**
 * IT-2 第 5 条：目标匹配得出替换表之后，校验 impl 头部每个形参的全部约束——trait bound 和候选类型集，
 * 与方法调用处（R5-B11）同一口径。外层泛型形参是刚性的，按 `tpBounds` / 当前候选集判定（IT-2 第 3 条）。
 * 不引用 `knownName`：`walkTypes` 在它初始化之前就会经 `satisfiesTrait` 走到这里。
 * 未知类型名不放行（S2.1b 默认拒绝）；`<opaque>`、`Self` 由 `satisfiesTrait` / `satisfiesCandidateSet` 放行。
 */
/**
 * S5b1-11（台账 D5）：impl 形参约束的唯一校验——列出全部不满足项（`bound` 为 null 表示候选类型集不满足）。
 * 擦除、`<T: Tr>` 实参、内建能力判定（经 `implBoundsOk`）与方法调用处（R5-B11）共用。
 */
export const implBoundFailures = (dc: DeclCheckCtx, 
  e: ImplEntity,
  theta: ReadonlyMap<string, TypeExpr>,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  depth: number,
  all: boolean,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
): { tp: TypeParam; arg: TypeExpr; bound: string | null }[] => {
  const fails: { tp: TypeParam; arg: TypeExpr; bound: string | null }[] = [];
  for (const tp of e.decl.typeParams) {
    if (tp.isConst) continue;
    const arg = theta.get(tp.name);
    if (arg === undefined || arg.kind === "TypeConstArg") continue;
    const aE = expandTypeAlias(dc, arg) ?? arg;
    if (isExclusiveViewType(dc.in.predIx, aE) === "yes") {
      fails.push({ tp, arg: aE, bound: "¬IsExclusiveView" });
      if (!all) return fails;
      continue;
    }
    const reqSet = computeCandidateSet(dc, tp, false, tpSets);
    if (reqSet !== null && !satisfiesCandidateSet(dc, aE, reqSet, tpSets)) {
      fails.push({ tp, arg: aE, bound: null });
      if (!all) return fails;
    }
    const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
    for (const tr of exp.traits) {
      if (!satisfiesTrait(dc, aE, tr.key, tpBounds, tpSets, depth + 1)) {
        fails.push({ tp, arg: aE, bound: tr.key });
        if (!all) return fails;
      }
    }
  }
  return fails;
};

export const implBoundsOk = (dc: DeclCheckCtx, 
  e: ImplEntity,
  theta: ReadonlyMap<string, TypeExpr>,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>>,
  depth: number,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
): boolean => implBoundFailures(dc, e, theta, tpBounds, depth, false, tpSets).length === 0;

/** 检查器内的 trait impl 实例匹配：目标模式匹配且 impl 约束满足（擦除、`<T: Tr>` 实参、内建能力判定共用） */
export const traitImplFor = (dc: DeclCheckCtx, 
  trait: string,
  ty: TypeExpr,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>> = dc.state.ctx.typeParams,
  tpSets: ReadonlyMap<string, CandSet> = dc.state.ctx.typeParamSets,
  depth = 0,
): ImplEntity | null => traitImplMatch(dc.in.idx, trait, ty, (e, theta) => implBoundsOk(dc, e, theta, tpBounds, depth, tpSets));

export const checkConstGenericArg = (dc: DeclCheckCtx, 
  arg: TypeExpr,
  tp: TypeParam,
  curConstParams: ReadonlyMap<string, TypeExpr>,
  span: SourceSpan,
): void => {
  const wantType = expandTypeAlias(dc, tp.constType ?? null);
  const wantScalar = scalarOf(wantType);
    if (arg.kind === "TypeConstArg") {
    evalConstVal(dc, arg.expr, wantType, new Set(), curConstParams, true);
    return;
    }
  if (arg.kind === "TypeName" && arg.path.length <= 2 && (arg.segArgs[arg.path.length - 1]?.length ?? 0) === 0) {
    const ident = arg.path.join(".");
    const cpTy = arg.path.length === 1 ? curConstParams.get(ident) : undefined;
    if (cpTy !== undefined) {
      const gotScalar = scalarOfResolved(dc, cpTy);
      if (wantScalar !== null && gotScalar !== null && wantScalar !== gotScalar) {
          diag(dc, E0344, `const 泛型实参 \`${ident}\` 类型 \`${gotScalar}\` 与形参 \`const ${tp.name}: ${wantScalar}\` 不符`, span);
      }
      return;
    }
    if (BUILTIN_CONST_MAP[ident] !== undefined) {
      return;
    }
    const constKey = arg.declKey !== undefined ? unameOfKey(arg.declKey) : ident;
    if (dc.in.idx.constDecls.has(constKey)) {
      const cv = evalConstDeclByKey(dc, constKey, new Set(), true);
      if (cv !== null && cv.kind === "int" && wantScalar !== null && wantScalar in INT_RANGES) {
        fitConstInt(dc, cv.v, wantScalar, span, true);
      }
      return;
    }
    }
    if (errReportedAt(dc, span)) return;
    diag(dc, E0344, `泛型形参 \`const ${tp.name}\` 需要编译期常量实参，不能传入类型或运行期变量 \`${typeHeadName(arg)}\``, span);
};

export const abstractBoundsOf = (
  dc: DeclCheckCtx,
  t: TypeExpr | null | undefined,
  tpBounds: ReadonlyMap<string, ReadonlySet<string>> = dc.state.ctx.typeParams,
): ResolvedAbstractBounds | null => {
  if (t === null || t === undefined || t.kind !== "TypeName") return null;
  return resolveAbstractTypeBounds(t, tpBounds, dc.in.idx.traits, dc.in.idx.boundAliasCtx);
};

export const hasUnresolvedTraitBoundInSet = (dc: DeclCheckCtx, bs: ReadonlySet<string>): boolean => {
  for (const b of bs) {
    if (!dc.in.idx.traits.has(b) && !AUTO_MARKER_TRAITS.has(b)) return true;
  }
  return false;
};

export const hasUnresolvedTraitBound = (dc: DeclCheckCtx, tpName: string): boolean => {
  const bs = dc.state.ctx.typeParams.get(tpName);
  if (bs === undefined) return false;
  return hasUnresolvedTraitBoundInSet(dc, bs);
};

export const findTraitBoundMethodInSet = (
  dc: DeclCheckCtx,
  bs: ReadonlySet<string>,
  methodName: string,
  isAssoc: boolean,
): { fn: FnDecl; traitKey: string } | null => {
  for (const bName of bs) {
    const tr = dc.in.idx.traits.get(bName);
    if (tr === undefined) continue;
    for (const m of tr.members) {
      if (m.kind === "FnDecl" && m.name === methodName) {
        const hasSelf = m.params.length > 0 && m.params[0].isSelf;
        if (isAssoc ? !hasSelf : hasSelf) return { fn: m, traitKey: bName };
      }
    }
  }
  return null;
};

export const findTraitBoundMethodWithTrait = (dc: DeclCheckCtx, tpName: string, methodName: string, isAssoc: boolean): { fn: FnDecl; traitKey: string } | null => {
  const bs = dc.state.ctx.typeParams.get(tpName);
  if (bs === undefined) return null;
  return findTraitBoundMethodInSet(dc, bs, methodName, isAssoc);
};

export const findTraitBoundMethod = (dc: DeclCheckCtx, tpName: string, methodName: string, isAssoc: boolean): FnDecl | null =>
  findTraitBoundMethodWithTrait(dc, tpName, methodName, isAssoc)?.fn ?? null;

export const findTraitBoundOperatorInSet = (
  dc: DeclCheckCtx,
  bs: ReadonlySet<string>,
  op: string,
  arity: number,
): { fn: FnDecl; traitKey: string } | null => {
  for (const bName of bs) {
    const tr = dc.in.idx.traits.get(bName);
    if (tr === undefined) continue;
    for (const m of tr.members) {
      if (m.kind === "FnDecl" && m.params.length === arity && operatorOf(m, null) === op) return { fn: m, traitKey: bName };
    }
  }
  return null;
};

export const findTraitBoundOperatorWithTrait = (dc: DeclCheckCtx, tpName: string, op: string, arity: number): { fn: FnDecl; traitKey: string } | null => {
  const bs = dc.state.ctx.typeParams.get(tpName);
  if (bs === undefined) return null;
  return findTraitBoundOperatorInSet(dc, bs, op, arity);
};

export const findTraitBoundOperator = (dc: DeclCheckCtx, tpName: string, op: string, arity: number): FnDecl | null =>
  findTraitBoundOperatorWithTrait(dc, tpName, op, arity)?.fn ?? null;

/**
 * 类型集分派的方法签名里，把候选类型本身（按完整类型比较，`W<i64>` 不是 `W<bool>`）与 `Self` 换成类型形参（台账 D189；
 * 原 `substSelfOrName` 只认无实参的裸名，带实例实参的候选换不掉）
 */
export const substCand = (dc: DeclCheckCtx, t: TypeExpr | null, cand: TypeExpr, toType: TypeExpr): TypeExpr | null => {
  if (t === null) return null;
  const ck = keyOf(candNorm(dc, cand));
  const walk = (x: TypeExpr): TypeExpr => {
      if (x.kind === "TypeName" && x.path.length === 1 && x.path[0] === "Self" && (x.segArgs[0]?.length ?? 0) === 0) return toType;
    if (keyOf(candNorm(dc, x)) === ck) return toType;
    switch (x.kind) {
      case "TypeNullable": return { ...x, inner: walk(x.inner) };
      case "TypeResult": return { ...x, ok: walk(x.ok) };
        case "TypeSlice": case "TypeArray": return { ...x, elem: walk(x.elem) };
      case "TypeTuple": return { ...x, items: x.items.map(walk) };
      case "TypeRef": return { ...x, inner: walk(x.inner) };
      case "TypeFn": return { ...x, params: x.params.map(walk), ret: { ...x.ret, type: walk(x.ret.type) } };
      case "TypeName": return x.segArgs.some((sa) => sa.length > 0) ? { ...x, segArgs: x.segArgs.map((sa) => sa.map(walk)) } : x;
      default: return x;
    }
  };
  return walk(t);
};

export function checkErrorDeclsAndTypeTree(dc: DeclCheckCtx): void {
  // --- 声明级检查：错误载荷 ---
  for (const d of dc.in.file.items) {
    if (d.kind === "ErrorDecl") {
      checkErrorDecl(d, dc.in.idx, (code, msg, span, fix?: string) => diag(dc, code, msg, span, fix));
    }
  }

  // --- P-32 #6A：约束别名声明处空集检查（E0515）---
  for (const d of dc.in.file.items) {
    if (d.kind !== "TypeAliasDecl") continue;
    const uk = uOf(dc, d.name);
    const ba = dc.in.idx.boundAliases.get(uk);
    if (ba === undefined || ba.cyclic || ba.cands === null || ba.invalidUnionBoundItems.length > 0) continue;
    const filtered = ba.cands.filter((c) => ba.traits.every((tr) => satisfiesTrait(dc, c, tr.key, new Map())));
    if (filtered.length === 0) {
      dc.in.idx.emptyBoundAliases.add(uk);
      diag(
        dc,
        E0515,
        `约束别名 \`${d.name}\`（展开为 \`${ba.display}\`）的候选类型集与 Trait 约束交集为空`,
        d.span,
      );
    }
  }

  // --- TypeExpr 全树：E0304 / E0305 / E0340 / E0343 / E0344 / E0515 ---
  const seen = new Set<object>();
  const resolveSelfIn = (selfTy: TypeExpr | null, ty: TypeExpr): TypeExpr =>
    selfTy !== null
      ? substTypeParams(ty, [{ kind: "TypeParam", name: "Self", bounds: null, span: OPAQUE_SPAN }], [selfTy])
      : ty;

  interface WalkFrame {
    readonly v: unknown;
    readonly tpBounds: ReadonlyMap<string, ReadonlySet<string>>;
    readonly tpSets: ReadonlyMap<string, CandSet>;
    readonly constParams: ReadonlyMap<string, TypeExpr>;
    readonly inBoundOrAliasDef: boolean;
    readonly inTraitPos: boolean;
    readonly inImplTraitTarget: boolean;
    readonly inDynTarget: boolean;
    readonly inGenericAliasBody: boolean;
    readonly curSelfType: TypeExpr | null;
    readonly spanOverride: SourceSpan | null;
  }

  // 设计卡 §3.6（D139）：显式栈前序遍历整棵文件 AST，消除深层表达式树导致的 JS 调用栈溢出
  const walkTypes = (root: unknown): void => {
    const stack: WalkFrame[] = [
      {
        v: root,
        tpBounds: new Map(),
        tpSets: new Map(),
        constParams: new Map(),
        inBoundOrAliasDef: false,
        inTraitPos: false,
        inImplTraitTarget: false,
        inDynTarget: false,
        inGenericAliasBody: false,
        curSelfType: null,
        spanOverride: null,
      },
    ];
    while (stack.length > 0) {
      const frame = stack.pop()!;
      const {
        v,
        tpBounds,
        tpSets,
        constParams,
        inBoundOrAliasDef,
        inTraitPos,
        inImplTraitTarget,
        inDynTarget,
        inGenericAliasBody,
        curSelfType,
        spanOverride,
      } = frame;
      if (v === null || typeof v !== "object" || seen.has(v)) continue;
      seen.add(v);
      if (Array.isArray(v)) {
        for (let idx = v.length - 1; idx >= 0; idx--) {
          stack.push({ ...frame, v: v[idx] });
        }
        continue;
      }
    const rec = v as Record<string, unknown>;
    let curBounds = tpBounds;
    let curSets = tpSets;
    let curConstParams = constParams;
    let nextSelfType = curSelfType;
    let expandedAliasToWalk: { readonly node: TypeExpr; readonly span: SourceSpan } | null = null;
    if (
      Array.isArray(rec.typeParams) &&
      rec.typeParams.length > 0 &&
      typeof (rec.typeParams[0] as { kind?: string }).kind === "string" &&
      (rec.typeParams[0] as { kind: string }).kind === "TypeParam"
    ) {
      const tps = rec.typeParams as readonly TypeParam[];
      for (const tp of tps) {
        if (tp.isConst) {
          const ct = expandTypeAlias(dc, tp.constType ?? null);
          const sc = scalarOf(ct);
          if (sc === null || !DISCRETE_CONST_SCALARS.has(sc)) {
            diag(dc, 
              E0344,
              `\`const ${tp.name}\` 泛型形参类型必须为离散标量（整数、bool、char），禁止使用 \`${tp.constType ? typeHeadName(tp.constType) : "unknown"}\``,
              tp.span,
            );
          }
        }
      }
      curBounds = extractBounds(dc, tps, tpBounds);
      curSets = extractCandidateSets(dc, tps, tpSets, true);
      curConstParams = extractConstParams(dc, tps, constParams);
    }
    if (rec.kind === "StructDecl") {
      const sd = v as StructDecl;
      for (const m of sd.members) {
        if (m.kind !== "FieldDecl") continue;
        const fResolved = expandTypeAlias(dc, m.type) ?? m.type;
        if (isExclusiveViewType(dc.in.predIx, fResolved) === "yes") {
          diag(
            dc,
            E0203,
            `结构体 \`${sd.name}\` 的字段 \`${m.name}\` 不得持有独占视图类型 \`${showType(dc, m.type)}\`（首版仅允许元组持有独占视图，P-38 Q4）`,
            m.type.span,
          );
        }
      }
    } else if (rec.kind === "EnumDecl") {
      const ed = v as import("../../core/ast.ts").EnumDecl;
      for (const vr of ed.variants) {
        for (const pt of vr.tuplePayload ?? []) {
          const pResolved = expandTypeAlias(dc, pt) ?? pt;
          if (isExclusiveViewType(dc.in.predIx, pResolved) === "yes") {
            diag(
              dc,
              E0203,
              `枚举 \`${ed.name}.${vr.name}\` 的载荷不得持有独占视图类型 \`${showType(dc, pt)}\`（首版仅允许元组持有独占视图，P-38 Q4）`,
              pt.span,
            );
          }
        }
        for (const f of vr.recordPayload ?? []) {
          const fResolved = expandTypeAlias(dc, f.type) ?? f.type;
          if (isExclusiveViewType(dc.in.predIx, fResolved) === "yes") {
            diag(
              dc,
              E0203,
              `枚举 \`${ed.name}.${vr.name}\` 的字段 \`${f.name}\` 不得持有独占视图类型 \`${showType(dc, f.type)}\`（首版仅允许元组持有独占视图，P-38 Q4）`,
              f.type.span,
            );
          }
        }
      }
    }
    if (rec.kind === "TraitDecl") {
      const td = v as TraitDecl;
      const withSelf = new Map(curBounds);
      withSelf.set("Self", expandTraitSelfBounds(uOf(dc, td.name), td, dc.in.idx.boundAliasCtx));
      curBounds = withSelf;
      nextSelfType = null;
    } else if (rec.kind === "ImplDecl") {
      const id = v as ImplDecl;
      nextSelfType = resolveImplTargetType(id, dc.in.idx.typeAliases);
    }
    if (typeof rec.kind === "string" && TYPE_KINDS.has(rec.kind)) {
      const t = v as TypeExpr;
      const tSpan = spanOverride ?? t.span;
      const invalidUnionSpan = (t as { invalidUnionSpan?: SourceSpan }).invalidUnionSpan;
      if (invalidUnionSpan !== undefined) {
        diag(dc, E0343, `内联类型并集 \`A | B\` 仅允许出现在 \`type\` 别名右侧或泛型形参约束位 \`<T: A | B>\`，禁止直接用作值类型`, invalidUnionSpan);
      }
      if (isRefCtor(t)) {
        const innerResolved = expandTypeAlias(dc, t.inner) ?? t.inner;
        if (t.ctor !== "raw" && isRefCtor(innerResolved)) {
          diag(dc, E0304, `引用构造器 \`${t.ctor}\` 直接嵌套了引用构造器 \`${innerResolved.ctor}\``, tSpan);
        } else if (nullableInner(t.ctor, innerResolved)) {
          // 台账 D202 / P-35 / Wave 2 Q5：arena / 弱柄 handle / gc(weak) 自身已内建 null，其余引用构造器可空写 `<ctor>? T`
          const tip =
            t.ctor === "arena" || (t.ctor === "handle" && !t.params.includes("own")) || (t.ctor === "gc" && t.params.includes("weak"))
              ? `\`${t.ctor}${t.params.includes("weak") ? "(weak)" : ""}\` 已内建可空，直接写 \`${t.ctor}${t.params.includes("weak") ? "(weak)" : ""} T\`，要装可空值经具名 struct 字段`
              : `可空指针写 \`${t.ctor}? T\`，要装可空值经具名 struct 字段`;
          diag(dc, E0304, `引用构造器 \`${t.ctor}\` 的直接内层不得为 \`T?\`（含分组 \`(T?)\`）：${tip}`, tSpan);
        } else if (t.ctor === "raw" && (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn")) {
          diag(dc, E0304, `引用构造器 \`raw\` 的直接内层不得为 \`${innerResolved.kind === "TypeDyn" ? "dyn" : "fn"}\`（C 函数指针请使用 \`extern("C") fn\`）`, tSpan);
        } else if (t.ctor === "arena" && (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn")) {
          diag(dc, E0304, `引用构造器 \`arena\` 的直接内层不得为 \`${innerResolved.kind === "TypeDyn" ? "dyn" : "fn"}\`（next/00 §1.7.1）`, tSpan);
        } else if (checkGcWeakInner(dc, t, innerResolved, tSpan)) {
          // Q5：gc(weak) dyn / gc(weak) fn 报 E0304
        } else if (
          t.ctor === "arena" &&
          t.params.includes("mut") &&
          innerResolved.kind === "TypeName" &&
          nomName(innerResolved) === "str" &&
          !(t.inner.kind === "TypeName" && t.inner.path.length === 1 && t.inner.path[0] === "str")
        ) {
          // 别名展开后的 `arena(mut) str` 同样报 E0323（直接写出的由 type_wellformed 报，不重复）
          diag(dc, E0323, "`arena(mut) str` 不合法：`arena str` 恒只读（类型别名展开后同样检查，next/04 §6.5）", tSpan);
        }
        // P-33 + D89 + D381：统一走 checkRefCtorInnerBoxable 唯一定义处（泛型类型别名体在定义处豁免，展开使用点全检）
        if (!inGenericAliasBody) {
          checkRefCtorInnerBoxable(dc, t.ctor, resolveSelfIn(nextSelfType, t.inner), tSpan, curBounds, curSets);
        }
        // D301（设计卡 FC-1/FC-3/FC-4/FC-5）：handle / handle(own) / gc / gc(weak) 按类型位置统一判 TreeOnly，与 post_inst 共用单源入口
        const treeOnlyMsg = checkRefCtorTreeOnlyHost(dc, resolveSelfIn(nextSelfType, t));
        if (treeOnlyMsg !== null && !hasDiagAt(dc, E0335, tSpan)) {
          diag(dc, E0335, treeOnlyMsg, tSpan);
        }
      }
      if (t.kind === "TypeNullable") {
        // 裁定 P-20 第 6 项（附录 F；P-35 移除 arena('a)）：引用构造器外层 `?` 仅对 heap / gc / handle(own) / raw 合法；
        // `borrow? T`、`borrow(mut)? T`（含分组与别名展开）报 E0304（泛型实参代入后出现的由 nestedRefAfterSubst 报 E0305）
        const innerResolved = expandTypeAlias(dc, t.inner) ?? t.inner;
        // 裁定 P-20 第 11 项（别名展开同查）：别名展开后的 `handle? T`（弱柄）同样报 E0301；直接写出的由 type_wellformed 报，这里只补别名路径
        if (t.inner.kind !== "TypeRef" && isRefCtor(innerResolved) && innerResolved.ctor === "handle" && !innerResolved.params.includes("own")) {
          diag(dc, E0301, "handle? T 叠加了冗余的可空：弱柄自身已含 null（类型别名展开后同样检查）", t.span);
        }
        if (t.inner.kind !== "TypeRef" && isRefCtor(innerResolved) && innerResolved.ctor === "arena") {
          diag(dc, E0331, "arena 指针已内建 null，再叠加 `?` 冗余（类型别名展开后同样检查，next/04 §4.1）", t.span);
        }
        checkGcNullableAlias(dc, t, innerResolved);
        if (isRefCtor(innerResolved) && innerResolved.ctor === "borrow") {
          diag(dc, E0304, `引用构造器 \`borrow\` 不能有外层 \`?\`：guard 是栈帧内的借用锁，没有“空位”（引用构造器外层 \`?\` 仅对 heap / gc / handle(own) / raw 合法）`, t.span);
        }
      }
      if (t.kind === "TypeArray") {
        const elemResolved = expandTypeAlias(dc, t.elem) ?? t.elem;
        if (isExclusiveViewType(dc.in.predIx, elemResolved) === "yes") {
          diag(
            dc,
            E0203,
            `定长数组 \`${showType(dc, t)}\` 的元素不得为独占视图类型 \`${showType(dc, t.elem)}\`（首版仅允许元组持有独占视图，P-38 Q4）`,
            tSpan,
          );
        }
        if (t.lenExpr !== undefined) {
          if (t.lenExpr.kind === "TypeQueryExpr") {
            // D301（设计卡 FC-2）：定长数组长度表达式内 `sizeof<...>` / `alignof<...>` / `typeid<...>` 的目标类型同样走 walkTypes
            stack.push({
              v: t.lenExpr.targetType,
              tpBounds: curBounds,
              tpSets: curSets,
              constParams: curConstParams,
              inBoundOrAliasDef,
              inTraitPos,
              inImplTraitTarget,
              inDynTarget,
              inGenericAliasBody,
              curSelfType: nextSelfType,
              spanOverride,
            });
            if (evalArrayLen(t, dc.in.idx.typeQueryContext, new Set(curBounds.keys())) === null) {
              diag(dc, E0340, `定长数组长度 \`${t.len}\` 的目标类型无编译期静态定长布局（禁止 void/never/dyn 或开放泛型类型形参）`, t.lenExpr.span);
            }
          } else {
            const cv = evalConstVal(dc, t.lenExpr, ISIZE, new Set(), curConstParams, true);
            if (cv !== null && cv.kind === "int") {
              if (cv.v < 0n) {
                diag(dc, E0344, `定长数组长度必须 >= 0，当前求值结果为 \`${cv.v}\``, t.lenExpr.span);
              } else {
                (t as { len: string }).len = String(cv.v);
              }
            } else if (cv !== null && cv.kind !== "abstract") {
              diag(dc, E0344, `定长数组长度表达式必须为整数类型`, t.lenExpr.span);
            }
          }
        } else {
          const litN = intLitValue(t.len);
          if (litN !== null && litN < 0n) {
            diag(dc, E0344, `定长数组长度必须 >= 0，当前为 \`${litN}\``, t.span);
          }
        }
      }
      if (t.kind === "TypeName") {
        const head = t.path[t.path.length - 1];
        if (!inBoundOrAliasDef && t.path.length === 1 && dc.in.idx.typeSets.has(head)) {
          diag(dc, E0343, `类型集别名 \`${head}\` 仅允许用于泛型约束位 \`<T: ${head}>\`，禁止直接用作值类型`, t.span);
        }
        // P-32 #5A：约束别名（含单成员、跨模块导入与限定写法）仅允许出现在约束位或 type 右侧；
        // impl <BoundAlias> for S 交 checkTraitImpl 报 E0511（避免同处双报），其余（值位/dyn/查询/固有 impl/for/delegate）报 E0343
        const isBoundAliasRef = t.path.length === 1 || t.declKey !== undefined;
        const baKey = nomName(t);
        const ba = isBoundAliasRef ? dc.in.idx.boundAliases.get(baKey) : undefined;
        if (ba !== undefined && !inBoundOrAliasDef && !inImplTraitTarget) {
          const fullName = t.path.join(".");
          if (inDynTarget) {
            diag(
              dc,
              E0343,
              `约束别名 \`${fullName}\`（展开为 \`${ba.display}\`）不能用于 \`dyn\` 特征对象位置，Jenny 不支持多 trait 对象组合；请直接写单个 trait 名或改用泛型 \`<T: ${fullName}>\``,
              t.span,
            );
          } else {
            diag(
              dc,
              E0343,
              `约束别名 \`${fullName}\`（展开为 \`${ba.display}\`）仅允许用于泛型约束位 \`<T: ${fullName}>\`，禁止直接用作值类型`,
              t.span,
            );
          }
        }
        // P-33 Q5：内建自动标记（由 AUTO_MARKER_TRAITS 生成集驱动）不含方法表，禁止作 dyn 特征对象，报 E0343
        if (inDynTarget && t.path.length === 1 && AUTO_MARKER_TRAITS.has(head)) {
          diag(
            dc,
            E0343,
            `内建自动标记 \`${head}\` 不含方法表，不能用于 \`dyn\` 特征对象位置；请改用泛型约束 \`<T: ${head}>\``,
            tSpan,
          );
        }
        // 台账 D224（P-32 #5A）：trait 名（用户 trait、内建 trait、标记 trait，含模块限定写法 a.Tr / case.a.Tr）禁止用于值类型位置，与类型集同在 walkTypes 拦截
        const isSingleTrait =
          t.path.length === 1 &&
          (dc.in.idx.traits.has(nomName(t)) || dc.in.idx.traits.has(head) || AUTO_MARKER_TRAITS.has(head));
        const isQualTrait = t.path.length > 1 && t.declKey !== undefined && dc.in.idx.traits.has(nomName(t));
        if (!inTraitPos && (isSingleTrait || isQualTrait)) {
          const fullName = t.path.join(".");
          diag(
            dc,
            E0343,
            `\`${fullName}\` 是 trait，不是类型；trait 对象请写 \`dyn ${fullName}\`，泛型请写 \`<T: ${fullName}>\``,
            tSpan,
          );
        }
        if (INTERNAL_BUILTIN_TYPES.has(head) && head !== "Result" && head !== "Option") {
          diag(dc, E0339, `编译器内部哨兵类型 \`${head}\` 不允许在用户源码中直接引用`, tSpan);
        }
        // 台账 D266（用户决策 Q1 选 A、设计卡 FC-5）：具体关联类型投影存在多 impl 同名绑定歧义时，在声明/类型位直接报 E0345
        if (isUnresolvedConcreteProj(t) && !(t.declKey !== undefined && t.declKey.startsWith("?"))) {
          const concSegs = concreteAssocProjDeclSegs(t);
          const segs = concSegs ?? 1;
          const base: TypeExpr = {
            ...t,
            path: t.path.slice(0, segs),
            segArgs: t.segArgs.slice(0, segs),
            declSegs: concSegs ?? undefined,
            projTrait: undefined,
          };
          const ar = resolveAssocChainResult(dc.in.idx, base, t.path.slice(segs), t.projTrait);
          if (ar.kind === "ambiguous") {
            diag(
              dc,
              E0345,
              `具体关联类型投影 \`${t.path.join(".")}\` 存在歧义：宿主 \`${t.path.slice(0, segs).join(".")}\` 有 ${ar.count} 个 impl 绑定了同名关联类型 \`${ar.assocName}\`，无法按 next/01 §1.1 唯一归一（在 impl 内请改写 \`Self.${ar.assocName}\`）`,
              tSpan,
            );
          }
        }
        // D301（设计卡 FC-1/FC-4/FC-5）：ThreadLocal<T> 具体类型位置统一判 DomainBound，与 post_inst 共用单源入口
        const tlMsg = checkThreadLocalDomainBound(dc, resolveSelfIn(nextSelfType, t));
        if (tlMsg !== null && !hasDiagAt(dc, E0713, tSpan)) {
          diag(dc, E0713, tlMsg, tSpan);
        }
        const declKey = nomName(t);
        const decl =
          dc.in.idx.structs.get(declKey) ??
          dc.in.idx.onlyEnums.get(declKey) ??
          dc.in.idx.typeAliases.get(declKey) ??
          dc.in.idx.traits.get(declKey) ??
          (t.path.length === 1 ? (BASE_BUILTIN_INDEX.decls.structs[head] as unknown as StructDecl | undefined) : undefined);
        const args = t.segArgs[t.path.length - 1] ?? [];
        const failedBoxableParams = new Set<string>();
        // P-38 Q10（D370）：全语言所有泛型类型形参隐式携带 ¬IsExclusiveView 约束，禁止 mut []T / mut dyn 及含其复合类型作泛型类型实参
        const exclusiveRejectedIdx = new Set<number>();
        if (args.length > 0) {
          args.forEach((arg, idx) => {
            if (arg.kind === "TypeConstArg") return;
            const argForEx = resolveSelfIn(nextSelfType, arg);
            const argResolved = expandTypeAlias(dc, argForEx) ?? argForEx;
            if (isExclusiveViewType(dc.in.predIx, argResolved) === "yes") {
              exclusiveRejectedIdx.add(idx);
              diag(
                dc,
                E0515,
                `\`${head}<${showType(dc, arg)}>\` 的泛型类型实参为独占视图 \`${showType(dc, argResolved)}\`，违反隐式 \`¬IsExclusiveView\` 约束（P-38 Q10）；请改用具体签名或函数类型 \`fn(mut []T)\``,
                tSpan,
              );
            }
          });
        }
        if (decl && args.length === decl.typeParams.length && args.length > 0) {
          decl.typeParams.forEach((tp, i) => {
            if (exclusiveRejectedIdx.has(i)) {
              if (head === "Vec" || head === "SlotBuf" || head === "SlotPut") {
                diag(dc, E0203, `${head}<视图类型> 在 MVP 不得构造（视图元素容器 deferred，core/03 §1.3）`, tSpan);
              }
              return;
            }
            const arg = args[i]!;
            if (tp.isConst) {
              checkConstGenericArg(dc, arg, tp, curConstParams, spanOverride ?? arg.span);
              // P-39 Q2=A：InlineBuf<T, N> 容量必须 N >= 0 且物理总尺寸 <= isize.MAX（越界报 E0344）
              const isBuiltinInlineBuf =
                head === "InlineBuf" &&
                t.path.length === 1 &&
                !dc.in.idx.structs.has("InlineBuf") &&
                !dc.in.idx.onlyEnums.has("InlineBuf") &&
                !dc.in.idx.typeAliases.has("InlineBuf");
              if (isBuiltinInlineBuf && i === 1) {
                const capSpan = spanOverride ?? arg.span;
                const capExpr = constArgToExpr(arg);
                if (capExpr !== null) {
                  const cv = evalConstVal(dc, capExpr, ISIZE, new Set(), curConstParams, false);
                  if (cv !== null && cv.kind === "int") {
                    if (cv.v < 0n) {
                      diag(dc, E0344, `\`InlineBuf\` 容量 \`N\` 必须 >= 0，当前求值结果为 \`${cv.v}\``, capSpan);
                    } else {
                      const elemArg = resolveSelfIn(nextSelfType, args[0]!);
                      const elemLayout = evalLayout(elemArg, dc.in.idx.typeQueryContext, new Set(curBounds.keys()));
                      if (elemLayout !== null) {
                        const P = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
                        const maxIsize = constIntRangeOf("isize", P)![1];
                        const align = BigInt(Math.max(P, elemLayout.align));
                        const dataOffset = BigInt(alignUp(P, elemLayout.align));
                        const rawEnd = dataOffset + cv.v * BigInt(elemLayout.size);
                        const total = align <= 1n ? rawEnd : ((rawEnd + align - 1n) / align) * align;
                        if (total > maxIsize) {
                          diag(
                            dc,
                            E0344,
                            `\`InlineBuf<${showType(dc, elemArg)}, ${cv.v}>\` 物理布局总大小（${total} 字节）超过目标平台 \`isize.MAX\`（${maxIsize}）`,
                            tSpan,
                          );
                        }
                      }
                    }
                  }
                }
              }
              return;
            }
            if (arg.kind === "TypeConstArg") {
              diag(dc, E0344, `类型形参 \`${tp.name}\` 不能传入常量表达式实参`, spanOverride ?? arg.span);
              return;
            }
            const reqSet = computeCandidateSet(dc, tp, false, curSets);
            if (reqSet !== null && !satisfiesCandidateSet(dc, arg, reqSet, curSets)) {
              diag(dc, E0515, `\`${head}<${showType(dc, arg)}>\` 的类型实参不在形参 \`${tp.name}\` 的候选类型集内`, tSpan);
            }
            const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
            const argForCheck = resolveSelfIn(nextSelfType, arg);
            for (const tr of exp.traits) {
              if (inGenericAliasBody && (tr.key === "NonView" || tr.key === "Boxable" || tr.key === "ArenaStorable")) continue;
              if (!satisfiesTrait(dc, argForCheck, tr.key, curBounds, curSets)) {
                if (tr.key === "Boxable") failedBoxableParams.add(tp.name);
                // P-33 Q2-A + D381：内建容器 Vec/SlotBuf/SlotPut 的具体视图实参统一在 walkTypes 唯一定义处报 E0203
                if (
                  tr.key === "NonView" &&
                  (head === "Vec" || head === "SlotBuf" || head === "SlotPut")
                ) {
                  const argResolved = expandTypeAlias(dc, argForCheck) ?? argForCheck;
                  if (isViewType(dc.in.predIx, argResolved) === "yes") {
                    diag(dc, E0203, `${head}<视图类型> 在 MVP 不得构造（视图元素容器 deferred，core/03 §1.3）`, tSpan);
                    continue;
                  }
                }
                const srcNote = tr.sourceAlias !== null ? `（来自约束别名 \`${tr.sourceAlias}\`）` : "";
                if (tr.key === "NonView" || tr.key === "Boxable" || tr.key === "ArenaStorable") {
                  diag(dc, E0515, autoMarkerFailMsg(dc, arg, tr.key, `\`${head}<${showType(dc, arg)}>\` 的类型实参`, srcNote), tSpan);
                } else {
                  diag(dc, E0515, `\`${head}<${showType(dc, arg)}>\` 的类型实参不满足 \`${tr.displayName}\` 约束${srcNote}`, tSpan);
                }
              }
            }
          });
        }
        const isGenericValueAlias = decl !== undefined && decl.kind === "TypeAliasDecl" && decl.typeParams.length > 0;
        const reportedE0305 = args.length > 0
          ? checkPostInstantiation(
              dc,
              { kind: "type", type: t, failedBoxableParams },
              tSpan,
              undefined,
              (ty) => satisfiesTrait(dc, ty, "Boxable", curBounds, curSets),
            )
          : false;
        // D301（设计卡 FC-4）：跨模块导入的非泛型值类型别名未在当前文件走过其定义处 walkTypes，展开后补查宿主谓词
        if (
          decl !== undefined &&
          decl.kind === "TypeAliasDecl" &&
          decl.typeParams.length === 0 &&
          decl.targets.length === 1 &&
          decl.span.file !== t.span.file
        ) {
          const expExt = expandTypeAlias(dc, t);
          if (expExt !== null && expExt !== t) {
            checkExpandedHostTree(dc, expExt, tSpan);
          }
        }
        // P-33 §3.4 #4（第 0 步核对补充 #7）：泛型值类型别名在使用点复用 expandTypeAlias 展开后复走 walkTypes 全检
        if (!inGenericAliasBody && !reportedE0305 && isGenericValueAlias && args.length === decl.typeParams.length) {
          const expanded = expandTypeAlias(dc, t);
          if (expanded !== null && expanded !== t) expandedAliasToWalk = { node: expanded, span: tSpan };
        }
      }
    }
    const isAliasDecl = rec.kind === "TypeAliasDecl";
    const isTypeParam = rec.kind === "TypeParam";
    const isTypeName = rec.kind === "TypeName";
    const entries = Object.entries(rec);
    for (let idx = entries.length - 1; idx >= 0; idx--) {
      const [k, val] = entries[idx]!;
      if (NON_CHILD_KEYS.has(k) || k === "lenExpr" || k === "constType") continue;
      // S3-Spin-2：普通泛型 `@spin if` 条件含内建谓词名（`rd_parser.ts` 在 `{` 前按 PatternVariant.type 解析），由 checkSpinPredCond 专检 E0344，不走值位 TypeExpr 校验
      if (rec.kind === "SpinExpr" && rec.form === "if" && k === "cond") continue;
      // 豁免（bound_entry_guard）：walkTypes 按 AST 键名区分约束位与值位，不求约束语义集合
      const childInBoundOrAlias =
        isTypeName && k === "segArgs"
          ? false
          : inBoundOrAliasDef ||
            (isAliasDecl && (k === "targets" || k === "boundTargets")) ||
            (isTypeParam && (k === "bounds" || k === "unionBounds")) ||
            (rec.kind === "AssocTypeDecl" && k === "bounds");
      const childInImplTraitTarget = isTypeName && k === "segArgs" ? false : rec.kind === "ImplDecl" && rec.forType !== null && k === "target";
      const childInDynTarget = isTypeName && k === "segArgs" ? false : rec.kind === "TypeDyn" && k === "target";
      const childInTraitPos =
        isTypeName && k === "segArgs"
          ? false
          : childInBoundOrAlias ||
            inTraitPos ||
            childInImplTraitTarget ||
            childInDynTarget ||
            (rec.kind === "TraitDecl" && k === "supertraits") ||
            (rec.kind === "DelegateClause" && k === "target");
      const childInGenericAliasBody =
        inGenericAliasBody ||
        (isAliasDecl && Array.isArray(rec.typeParams) && rec.typeParams.length > 0 && k === "targets");
      stack.push({
        v: val,
        tpBounds: curBounds,
        tpSets: curSets,
        constParams: curConstParams,
        inBoundOrAliasDef: childInBoundOrAlias,
        inTraitPos: childInTraitPos,
        inImplTraitTarget: childInImplTraitTarget,
        inDynTarget: childInDynTarget,
        inGenericAliasBody: childInGenericAliasBody,
        curSelfType: nextSelfType,
        spanOverride,
      });
    }
    if (expandedAliasToWalk !== null) {
      stack.push({
        v: expandedAliasToWalk.node,
        tpBounds: curBounds,
        tpSets: curSets,
        constParams: curConstParams,
        inBoundOrAliasDef,
        inTraitPos,
        inImplTraitTarget,
        inDynTarget,
        inGenericAliasBody: false,
        curSelfType: nextSelfType,
        spanOverride: expandedAliasToWalk.span,
      });
    }
    }
  };

  walkTypes(dc.in.file);
}
