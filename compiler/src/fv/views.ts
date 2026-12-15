// ============================================================================
// fv/views —— 视图别名描述符 (root, off, len)、立即写穿与路径局部 S6/F3 门控（FVM-3b）
//
// 职责（严格无环 L5b，零模块级可变状态，E37 / E43 第 9 条合规）：
//   1. ViewRootTree 静态根溯源树代数与跨根合并失败关闭（设计卡 FC-2）；
//   2. 底层序列根存储 VirRootStorage 分配（切片形参 / 局部或形参定长数组 [N]T）；
//   3. 立即写穿（v[i] = val、v[i] op= val、v.swap(i, j) 全部落根 elemsVar[root]，闭环 S9/x10）；
//   4. 切片故障精准分账（slice_bad_length vs slice_index_bounds，闭环 MC1/x19）；
//   5. S6 无量词路径局部元素值域 assume 合成（Int/BitVec 双档合规，严守 F3 路径门控）。
// ============================================================================

import type { Expr, IndexExpr } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  FvLowerError,
  enumVariantAdtIds,
  isVirIntType,
  optionAdtIds,
  registerOptionAdt,
  registerTupleAdt,
  registerViewSliceAdt,
  structAdtIds,
  tupleAdtIds,
  virTypeContainsView,
} from "./adt.ts";
import {
  type FnLowerCtx,
  ROOT_TREE_NONE,
  coerceExprToType,
  freshTmp,
  getExprRoot,
  isInSpec,
  isizeType,
  lookupLocal,
  makeGoal,
  pushSpecWfCond,
  setExprRoot,
} from "./vir_ctx.ts";
import {
  type RootId,
  VIEW_SLICE_ADT_ID,
  VIEW_SLICE_CTOR,
  VIEW_SLICE_LEN_SEL,
  VIEW_SLICE_OFF_SEL,
  type ViewRootTree,
  type VirAdtDef,
  type VirExpr,
  type VirIntType,
  type VirRootStorage,
  type VirStmt,
  type VirType,
  intTypeBounds,
  isMathExpr,
  virExprTy,
} from "./vir.ts";

// ============================================================================
// 1. ViewRootTree 静态根溯源树代数（设计卡 FC-2：跨根合并一律失败关闭）
// ============================================================================

export function rootTreeSlice(root: RootId): ViewRootTree {
  return { kind: "slice", root };
}

export function rootTreeTuple(items: readonly ViewRootTree[]): ViewRootTree {
  return items.every((it) => it.kind === "none") ? ROOT_TREE_NONE : { kind: "tuple", items };
}

export function rootTreeOption(inner: ViewRootTree): ViewRootTree {
  return inner.kind === "none" ? ROOT_TREE_NONE : { kind: "option", inner };
}

export function rootTreeOptionNone(): ViewRootTree {
  return { kind: "option_none" };
}

export function rootTreeContainsSlice(tree: ViewRootTree): boolean {
  switch (tree.kind) {
    case "none":
    case "option_none":
      return false;
    case "slice":
      return true;
    case "tuple":
      return tree.items.some(rootTreeContainsSlice);
    case "option":
      return rootTreeContainsSlice(tree.inner);
  }
}

/** 合并两分支或重绑目标与源的静态根溯源树；任一视图分量指向不同 RootId 一律失败关闭 */
export function unifyViewRootTrees(a: ViewRootTree, b: ViewRootTree, span: SourceSpan): ViewRootTree {
  if (a.kind === "none" && b.kind === "none") return ROOT_TREE_NONE;
  if (a.kind === "option_none") {
    if (b.kind === "option_none" || b.kind === "option" || b.kind === "none") return b;
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法静态合并可空空值与非可空视图根", span);
  }
  if (b.kind === "option_none") {
    if (a.kind === "option" || a.kind === "none") return a;
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法静态合并非可空视图根与可空空值", span);
  }
  if (a.kind === "slice" && b.kind === "slice") {
    if (a.root !== b.root) {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `无法静态确定唯一底层视图根：分支或重绑合并了不同根 \`${a.root}\` 与 \`${b.root}\`（设计卡 FC-2 失败关闭）`,
        span,
      );
    }
    return a;
  }
  if (a.kind === "tuple" && b.kind === "tuple" && a.items.length === b.items.length) {
    const merged: ViewRootTree[] = [];
    for (let i = 0; i < a.items.length; i += 1) {
      merged.push(unifyViewRootTrees(a.items[i]!, b.items[i]!, span));
    }
    return rootTreeTuple(merged);
  }
  if (a.kind === "option" && b.kind === "option") {
    return rootTreeOption(unifyViewRootTrees(a.inner, b.inner, span));
  }
  throw new FvLowerError(
    "FV_UNSUPPORTED_CONSTRUCT",
    `无法静态合并异构视图根溯源形态（${a.kind} vs ${b.kind}，设计卡 FC-2 失败关闭）`,
    span,
  );
}

/** 收集类型中全部可变切片（mut []T）位置对应的底层 RootId（闭环 x15 与 @trusted 写回） */
export function extractMutSliceRoots(ty: VirType, tree: ViewRootTree, out: Set<RootId>): void {
  if (ty.kind === "slice") {
    if (ty.mutable) {
      if (tree.kind !== "slice") {
        throw new Error("内部错误：mut []T 值缺少静态 RootId 溯源");
      }
      out.add(tree.root);
    }
    return;
  }
  if (ty.kind === "tuple" && tree.kind === "tuple") {
    for (let i = 0; i < ty.items.length && i < tree.items.length; i += 1) {
      extractMutSliceRoots(ty.items[i]!, tree.items[i]!, out);
    }
    return;
  }
  if (ty.kind === "option" && tree.kind === "option") {
    extractMutSliceRoots(ty.inner, tree.inner, out);
  }
}

/** 收集视图根树中出现的全部 RootId（含只读与可变，供返回视图唯一根溯源） */
export function collectAllSliceRoots(tree: ViewRootTree, out: Set<RootId>): void {
  switch (tree.kind) {
    case "none":
    case "option_none":
      return;
    case "slice":
      out.add(tree.root);
      return;
    case "tuple":
      for (const it of tree.items) collectAllSliceRoots(it, out);
      return;
    case "option":
      collectAllSliceRoots(tree.inner, out);
      return;
  }
}

/** 为返回含视图类型按唯一 RootId 构造结构匹配的 ViewRootTree */
export function buildRootTreeForSingleRoot(ty: VirType, root: RootId): ViewRootTree {
  switch (ty.kind) {
    case "slice":
      return rootTreeSlice(root);
    case "tuple":
      return rootTreeTuple(ty.items.map((it) => buildRootTreeForSingleRoot(it, root)));
    case "option":
      return rootTreeOption(buildRootTreeForSingleRoot(ty.inner, root));
    default:
      return ROOT_TREE_NONE;
  }
}

// ============================================================================
// 2. 底层根存储 VirRootStorage 分配与描述符构造
// ============================================================================

export function allocRootStorage(
  ctx: FnLowerCtx,
  nameHint: string,
  elemTy: VirType,
  opts: {
    readonly fixedLen?: number;
    readonly isParam?: boolean;
    readonly paramSourceName?: string;
    readonly elemsVarOverride?: string;
  } = {},
): VirRootStorage {
  ctx.rootSeq += 1;
  const clean = nameHint.replace(/[^A-Za-z0-9_]/g, "_");
  const root: RootId = `root_${clean}_${ctx.rootSeq}`;
  const lenVar = `$root_len_${clean}_${ctx.rootSeq}`;
  const elemsVar = opts.elemsVarOverride ?? `$root_elems_${clean}_${ctx.rootSeq}`;
  const storage: VirRootStorage = {
    root,
    elem: elemTy,
    lenVar,
    elemsVar,
    ...(opts.fixedLen !== undefined ? { fixedLen: opts.fixedLen } : {}),
    ...(opts.isParam !== undefined ? { isParam: opts.isParam } : {}),
    ...(opts.paramSourceName !== undefined ? { paramSourceName: opts.paramSourceName } : {}),
  };
  ctx.roots.set(root, storage);
  if (opts.paramSourceName !== undefined) {
    ctx.sourceNames.set(lenVar, `${opts.paramSourceName}.len()`);
  }
  return storage;
}

export function makeViewSliceExpr(
  off: VirExpr,
  len: VirExpr,
  sliceTy: Extract<VirType, { kind: "slice" }>,
  root: RootId,
  ctx: FnLowerCtx,
): VirExpr {
  registerViewSliceAdt(ctx.adtState);
  const expr: VirExpr = {
    kind: "adt_ctor",
    adtId: VIEW_SLICE_ADT_ID,
    ctorName: VIEW_SLICE_CTOR,
    args: [off, len],
    ty: sliceTy,
  };
  return setExprRoot(ctx, expr, rootTreeSlice(root));
}

export function viewOffExpr(viewExpr: VirExpr, ctx: FnLowerCtx): VirExpr {
  return {
    kind: "adt_field",
    adtId: VIEW_SLICE_ADT_ID,
    selectorName: VIEW_SLICE_OFF_SEL,
    target: viewExpr,
    ty: isizeType(ctx),
  };
}

export function viewLenExpr(viewExpr: VirExpr, ctx: FnLowerCtx): VirExpr {
  return {
    kind: "adt_field",
    adtId: VIEW_SLICE_ADT_ID,
    selectorName: VIEW_SLICE_LEN_SEL,
    target: viewExpr,
    ty: isizeType(ctx),
  };
}

export function currentElemsVarForRoot(ctx: FnLowerCtx, root: RootId): string {
  if (ctx.inOldExpr) {
    if (ctx.specRootSubst !== null) {
      const mapped = ctx.specRootSubst.get(root);
      if (mapped !== undefined) return mapped;
    }
    const oldElems = ctx.oldRootElems.get(root);
    if (oldElems !== undefined) return oldElems;
  }
  const storage = ctx.roots.get(root);
  if (storage === undefined) {
    throw new Error(`内部错误：找不到根存储 ${root}`);
  }
  return storage.elemsVar;
}

export function arrayStorageRef(ctx: FnLowerCtx, root: RootId): VirExpr {
  const storage = ctx.roots.get(root);
  if (storage === undefined) {
    throw new Error(`内部错误：找不到根存储 ${root}`);
  }
  return {
    kind: "var",
    name: currentElemsVarForRoot(ctx, root),
    ty: { kind: "array_storage", elem: storage.elem },
  };
}

// ============================================================================
// 3. S6 路径局部元素值域约束（零量词、Int/BitVec 双档合规、严守 F3）
// ============================================================================

function andOpt(a: VirExpr | null, b: VirExpr | null): VirExpr | null {
  if (a === null) return b;
  if (b === null) return a;
  return { kind: "binary", op: "&&", left: a, right: b, ty: { kind: "bool" } };
}

function impliesExpr(cond: VirExpr, body: VirExpr): VirExpr {
  return {
    kind: "binary",
    op: "||",
    left: { kind: "unary", op: "!", operand: cond, ty: { kind: "bool" } },
    right: body,
    ty: { kind: "bool" },
  };
}

/** 构造适用于 Int 与 BitVec 双档的纯 VirExpr 元素值域约束（封堵 S6；即使后续切 BitVec 仍 100% 良构） */
export function buildElemRangeConstraintExpr(
  elemExpr: VirExpr,
  ty: VirType,
  adtDefs: ReadonlyMap<string, VirAdtDef>,
): VirExpr | null {
  switch (ty.kind) {
    case "int": {
      const [minV, maxV] = intTypeBounds(ty);
      const lo: VirExpr = {
        kind: "binary",
        op: "<=",
        left: { kind: "int_lit", value: minV, ty },
        right: elemExpr,
        ty: { kind: "bool" },
      };
      const hi: VirExpr = {
        kind: "binary",
        op: "<=",
        left: elemExpr,
        right: { kind: "int_lit", value: maxV, ty },
        ty: { kind: "bool" },
      };
      return { kind: "binary", op: "&&", left: lo, right: hi, ty: { kind: "bool" } };
    }
    case "char": {
      const lo1: VirExpr = { kind: "binary", op: "<=", left: { kind: "char_lit", value: 0 }, right: elemExpr, ty: { kind: "bool" } };
      const hi1: VirExpr = { kind: "binary", op: "<=", left: elemExpr, right: { kind: "char_lit", value: 0xd7ff }, ty: { kind: "bool" } };
      const lo2: VirExpr = { kind: "binary", op: "<=", left: { kind: "char_lit", value: 0xe000 }, right: elemExpr, ty: { kind: "bool" } };
      const hi2: VirExpr = { kind: "binary", op: "<=", left: elemExpr, right: { kind: "char_lit", value: 0x10ffff }, ty: { kind: "bool" } };
      return {
        kind: "binary",
        op: "||",
        left: { kind: "binary", op: "&&", left: lo1, right: hi1, ty: { kind: "bool" } },
        right: { kind: "binary", op: "&&", left: lo2, right: hi2, ty: { kind: "bool" } },
        ty: { kind: "bool" },
      };
    }
    case "struct": {
      const ids = structAdtIds(ty.id);
      let acc: VirExpr | null = null;
      for (const f of ty.fields) {
        const fExpr: VirExpr = { kind: "adt_field", adtId: ty.id, selectorName: ids.fieldSel(f.name), target: elemExpr, ty: f.ty };
        acc = andOpt(acc, buildElemRangeConstraintExpr(fExpr, f.ty, adtDefs));
      }
      return acc;
    }
    case "tuple": {
      const ids = tupleAdtIds(ty.items);
      let acc: VirExpr | null = null;
      for (let i = 0; i < ty.items.length; i += 1) {
        const it = ty.items[i]!;
        const fExpr: VirExpr = { kind: "adt_field", adtId: ids.adtId, selectorName: ids.selName(i), target: elemExpr, ty: it };
        acc = andOpt(acc, buildElemRangeConstraintExpr(fExpr, it, adtDefs));
      }
      return acc;
    }
    case "option": {
      const ids = optionAdtIds(ty.inner);
      const innerExpr: VirExpr = { kind: "adt_field", adtId: ids.adtId, selectorName: ids.valSel, target: elemExpr, ty: ty.inner };
      const sub = buildElemRangeConstraintExpr(innerExpr, ty.inner, adtDefs);
      if (sub === null) return null;
      const isSome: VirExpr = { kind: "adt_is", adtId: ids.adtId, ctorName: ids.someCtor, target: elemExpr };
      return impliesExpr(isSome, sub);
    }
    case "enum": {
      const def = adtDefs.get(ty.id);
      if (def === undefined) return null;
      let acc: VirExpr | null = null;
      for (const v of ty.variants) {
        if (v.payload.length === 0) continue;
        const vids = enumVariantAdtIds(ty.id, v.name);
        let subAcc: VirExpr | null = null;
        for (let i = 0; i < v.payload.length; i += 1) {
          const pTy = v.payload[i]!;
          const key = v.fieldNames?.[i] ?? i;
          const pExpr: VirExpr = { kind: "adt_field", adtId: ty.id, selectorName: vids.payloadSel(key), target: elemExpr, ty: pTy };
          subAcc = andOpt(subAcc, buildElemRangeConstraintExpr(pExpr, pTy, adtDefs));
        }
        if (subAcc !== null) {
          const isV: VirExpr = { kind: "adt_is", adtId: ty.id, ctorName: vids.ctorName, target: elemExpr };
          acc = andOpt(acc, impliesExpr(isV, subAcc));
        }
      }
      return acc;
    }
    default:
      return null;
  }
}

/** 读取数组元素并路径局部注入 S6 元素值域 assume（严守 F3 路径链） */
export function emitSelectWithS6Range(
  root: RootId,
  absIndex: VirExpr,
  elemTy: VirType,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const selExpr: VirExpr = {
    kind: "array_select",
    array: arrayStorageRef(ctx, root),
    index: absIndex,
    ty: elemTy,
  };
  if (isInSpec(ctx)) {
    const rangeExpr = buildElemRangeConstraintExpr(selExpr, elemTy, ctx.adtState.defs);
    if (rangeExpr !== null && ctx.specElemAssumes !== null) {
      ctx.specElemAssumes.push(rangeExpr);
    }
    return selExpr;
  }
  const tmp = freshTmp(ctx, "elem");
  out.push({ kind: "decl", name: tmp, ty: elemTy, init: selExpr, span });
  const tmpRef: VirExpr = { kind: "var", name: tmp, ty: elemTy };
  const rangeExpr = buildElemRangeConstraintExpr(tmpRef, elemTy, ctx.adtState.defs);
  if (rangeExpr !== null) {
    out.push({ kind: "assume", expr: rangeExpr, span });
  }
  return tmpRef;
}

// ============================================================================
// 4. 序列统一访问解析（切片视图 / 顶层根定长数组）
// ============================================================================

export interface ResolvedSeqTarget {
  readonly kind: "slice" | "array";
  readonly root: RootId;
  readonly off: VirExpr;
  readonly len: VirExpr;
  readonly elemTy: VirType;
  readonly mutable: boolean;
}

/** 仅允许对带 RootId 的切片视图或顶层形参/局部定长数组 [N]T 做序列访问（补充 FC：非根数组一律失败关闭） */
export function resolveSeqTarget(targetExpr: Expr, out: VirStmt[], ctx: FnLowerCtx): ResolvedSeqTarget {
  const isizeTy = isizeType(ctx);

  // 1. 优先识别顶层局部/形参定长数组（仅 IdentExpr 且具有 arrayRoot，拒非根数组如 st.arr / t.p0 / 临时字面量）
  if (targetExpr.kind === "IdentExpr" && targetExpr.declKey === undefined) {
    const loc = lookupLocal(ctx, targetExpr.name);
    if (loc !== null && loc.ty.kind === "array") {
      if (loc.arrayRoot === undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `定长数组 \`${targetExpr.name}\` 缺少底层根存储`, targetExpr.span);
      }
      return {
        kind: "array",
        root: loc.arrayRoot,
        off: { kind: "int_lit", value: 0n, ty: isizeTy },
        len: { kind: "int_lit", value: BigInt(loc.ty.len), ty: isizeTy },
        elemTy: loc.ty.elem,
        mutable: loc.mutable,
      };
    }
  }

  // 2. 常规切片表达式（含变量、字段元组 .p0、slice/slice_mut 返回值等）
  const lowered = ctx.ops.lowerExpr(targetExpr, out, ctx);
  const ty = virExprTy(lowered);
  if (ty.kind === "slice") {
    const rt = getExprRoot(ctx, lowered);
    if (rt.kind !== "slice") {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        "无法静态解析切片表达式的唯一底层根存储（设计卡 FC-2 失败关闭）",
        targetExpr.span,
      );
    }
    return {
      kind: "slice",
      root: rt.root,
      off: viewOffExpr(lowered, ctx),
      len: viewLenExpr(lowered, ctx),
      elemTy: ty.elem,
      mutable: ty.mutable,
    };
  }
  if (ty.kind === "array") {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      "Phase 1 仅支持在具名局部/形参定长数组 [N]T 上执行下标/切片/swap 操作（非根数组表达式失败关闭）",
      targetExpr.span,
    );
  }
  throw new FvLowerError(
    "FV_UNSUPPORTED_CONSTRUCT",
    `Phase 1 仅支持对 []T / mut []T / [N]T 执行序列操作（遇到 ${ty.kind}）`,
    targetExpr.span,
  );
}

// ============================================================================
// 5. 全部序列与视图原语降级
// ============================================================================

function makeIndexBoundsExpr(idx: VirExpr, len: VirExpr): VirExpr {
  const geZero: VirExpr = {
    kind: "binary",
    op: "<=",
    left: { kind: "math_int", value: 0n },
    right: idx,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const ltLen: VirExpr = {
    kind: "binary",
    op: "<",
    left: idx,
    right: len,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  return { kind: "binary", op: "&&", left: geZero, right: ltLen, ty: { kind: "bool" } };
}

function toFixedIsize(expr: VirExpr, isizeTy: VirIntType): VirExpr {
  return isMathExpr(expr) ? { kind: "int_wrap", operand: expr, ty: isizeTy } : expr;
}

function addOffset(off: VirExpr, delta: VirExpr, ctx: FnLowerCtx): VirExpr {
  const isizeTy = isizeType(ctx);
  if (off.kind === "int_lit" && off.value === 0n) return delta;
  return { kind: "binary", op: "+", left: off, right: delta, ty: isizeTy };
}

/** 降级 IndexExpr：单点下标 v[i]（含 index_bounds + S6 元素值域）与半开区间切分 v[lo..hi] */
export function lowerIndexExpr(e: IndexExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  if (e.inst?.opCall !== undefined || (e.inst?.callee !== undefined && e.inst.callee.kind !== "builtin")) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持用户自定义下标重载 `@operator(\"[]\")`", e.span);
  }
  const seq = resolveSeqTarget(e.target, out, ctx);
  const isizeTy = isizeType(ctx);

  // 1. 区间切片 v[lo..hi]（只读 []T；v[lo..=hi] 失败关闭）
  if (e.index.kind === "BinaryExpr" && (e.index.op === ".." || e.index.op === "..=")) {
    if (e.index.op === "..=") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持闭区间切片语法 `v[lo..=hi]`", e.span);
    }
    const loVal = coerceExprToType(ctx.ops.lowerExpr(e.index.left, out, ctx), isizeTy, e.index.left.span, ctx);
    const hiVal = coerceExprToType(ctx.ops.lowerExpr(e.index.right, out, ctx), isizeTy, e.index.right.span, ctx);
    const c1: VirExpr = { kind: "binary", op: "<=", left: { kind: "math_int", value: 0n }, right: loVal, ty: { kind: "bool" }, mathOnly: true };
    const c2: VirExpr = { kind: "binary", op: "<=", left: loVal, right: hiVal, ty: { kind: "bool" }, mathOnly: true };
    const c3: VirExpr = { kind: "binary", op: "<=", left: hiVal, right: seq.len, ty: { kind: "bool" }, mathOnly: true };
    const bounds: VirExpr = {
      kind: "binary",
      op: "&&",
      left: { kind: "binary", op: "&&", left: c1, right: c2, ty: { kind: "bool" } },
      right: c3,
      ty: { kind: "bool" },
    };
    if (isInSpec(ctx)) {
      pushSpecWfCond(ctx, bounds);
    } else {
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "slice_index_bounds", e.span, "区间切片边界检查: 0 <= lo <= hi <= len", bounds),
      });
    }
    const loFixed = toFixedIsize(loVal, isizeTy);
    const hiFixed = toFixedIsize(hiVal, isizeTy);
    const newOff = addOffset(seq.off, loFixed, ctx);
    const newLen: VirExpr = { kind: "binary", op: "-", left: hiFixed, right: loFixed, ty: isizeTy };
    const roSliceTy: Extract<VirType, { kind: "slice" }> = { kind: "slice", elem: seq.elemTy, mutable: false };
    return makeViewSliceExpr(newOff, newLen, roSliceTy, seq.root, ctx);
  }

  // 2. 单点下标 v[i]
  const idxVal = coerceExprToType(ctx.ops.lowerExpr(e.index, out, ctx), isizeTy, e.index.span, ctx);
  const idxBounds = makeIndexBoundsExpr(idxVal, seq.len);
  if (isInSpec(ctx)) {
    pushSpecWfCond(ctx, idxBounds);
  } else {
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "index_bounds", e.span, "下标越界检查: 0 <= i < len", idxBounds),
    });
  }
  const absIdx = addOffset(seq.off, toFixedIsize(idxVal, isizeTy), ctx);
  return emitSelectWithS6Range(seq.root, absIdx, seq.elemTy, e.span, out, ctx);
}

/** 降级下标写 v[i] = rhs / v[i] op= rhs（立即写穿落根 elemsVar[root]，闭环 S9/x10） */
export function lowerIndexAssign(
  baseName: string,
  indexExpr: Expr,
  op: string,
  rhsRaw: VirExpr,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
  lowerCompound: (binOp: string, lhs: VirExpr, rhs: VirExpr, ty: VirIntType, sp: SourceSpan, o: VirStmt[], c: FnLowerCtx) => VirExpr,
): void {
  const loc = lookupLocal(ctx, baseName);
  if (loc === null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `找不到下标赋值目标 \`${baseName}\``, span);
  }
  const isizeTy = isizeType(ctx);
  let root: RootId;
  let off: VirExpr;
  let len: VirExpr;
  let elemTy: VirType;

  if (loc.ty.kind === "slice") {
    if (!loc.ty.mutable) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `禁止对只读切片 \`${baseName}\` 执行下标写入`, span);
    }
    if (loc.rootTree.kind !== "slice") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `可变切片 \`${baseName}\` 缺少静态 RootId`, span);
    }
    root = loc.rootTree.root;
    const varRef: VirExpr = { kind: "var", name: loc.virName, ty: loc.ty };
    off = viewOffExpr(varRef, ctx);
    len = viewLenExpr(varRef, ctx);
    elemTy = loc.ty.elem;
  } else if (loc.ty.kind === "array") {
    if (!loc.mutable) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `禁止对不可变定长数组 \`${baseName}\` 执行下标写入`, span);
    }
    if (loc.arrayRoot === undefined) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `定长数组 \`${baseName}\` 缺少底层根存储`, span);
    }
    root = loc.arrayRoot;
    off = { kind: "int_lit", value: 0n, ty: isizeTy };
    len = { kind: "int_lit", value: BigInt(loc.ty.len), ty: isizeTy };
    elemTy = loc.ty.elem;
  } else {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 下标赋值仅支持 mut []T 与局部可变 [N]T（遇到 ${loc.ty.kind}）`, span);
  }

  const idxVal = coerceExprToType(ctx.ops.lowerExpr(indexExpr, out, ctx), isizeTy, indexExpr.span, ctx);
  out.push({
    kind: "assert",
    goal: makeGoal(ctx, "index_bounds", span, "下标写入越界检查: 0 <= i < len", makeIndexBoundsExpr(idxVal, len)),
  });
  const absIdx = addOffset(off, idxVal, ctx);

  let newVal: VirExpr;
  if (op === "=") {
    newVal = coerceExprToType(rhsRaw, elemTy, span, ctx);
  } else {
    const binOp = op.slice(0, -1);
    if (!isVirIntType(elemTy)) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `下标复合赋值 \`${op}\` 仅支持整数元素`, span);
    }
    const oldElem = emitSelectWithS6Range(root, absIdx, elemTy, span, out, ctx);
    newVal = lowerCompound(binOp, oldElem, rhsRaw, elemTy, span, out, ctx);
  }

  const storage = ctx.roots.get(root)!;
  const arrTy: VirType = { kind: "array_storage", elem: storage.elem };
  out.push({
    kind: "assign",
    target: storage.elemsVar,
    value: {
      kind: "array_store",
      array: { kind: "var", name: storage.elemsVar, ty: arrTy },
      index: absIdx,
      value: newVal,
      ty: arrTy,
    },
    span,
  });
}

/** 降级 v.slice(start, count) / v.slice_mut(start, count)（精确分账 slice_bad_length vs slice_index_bounds，闭环 MC1/x19） */
export function lowerViewSliceOp(
  recvExpr: Expr,
  startExpr: Expr,
  countExpr: Expr,
  resultMutable: boolean,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const seq = resolveSeqTarget(recvExpr, out, ctx);
  if (resultMutable && !seq.mutable) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "只读视图不支持 slice_mut", span);
  }
  const isizeTy = isizeType(ctx);
  const startVal = coerceExprToType(ctx.ops.lowerExpr(startExpr, out, ctx), isizeTy, startExpr.span, ctx);
  const countVal = coerceExprToType(ctx.ops.lowerExpr(countExpr, out, ctx), isizeTy, countExpr.span, ctx);

  // 1. BAD_LENGTH：0 <= count
  const badLenPred: VirExpr = {
    kind: "binary",
    op: "<=",
    left: { kind: "math_int", value: 0n },
    right: countVal,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  // 2. INDEX_OUT_OF_BOUNDS：0 <= start && start <= v.len && start + count <= v.len
  const cStartGe0: VirExpr = {
    kind: "binary",
    op: "<=",
    left: { kind: "math_int", value: 0n },
    right: startVal,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const cStartLeLen: VirExpr = {
    kind: "binary",
    op: "<=",
    left: startVal,
    right: seq.len,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const sumStartCount: VirExpr = {
    kind: "binary",
    op: "+",
    left: startVal,
    right: countVal,
    ty: isizeTy,
    mathOnly: true,
  };
  const cEndLeLen: VirExpr = {
    kind: "binary",
    op: "<=",
    left: sumStartCount,
    right: seq.len,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const idxBoundsPred: VirExpr = {
    kind: "binary",
    op: "&&",
    left: { kind: "binary", op: "&&", left: cStartGe0, right: cStartLeLen, ty: { kind: "bool" } },
    right: cEndLeLen,
    ty: { kind: "bool" },
  };

  if (isInSpec(ctx)) {
    pushSpecWfCond(ctx, badLenPred);
    pushSpecWfCond(ctx, idxBoundsPred);
  } else {
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "slice_bad_length", span, "切片长度非负检查: 0 <= count (BAD_LENGTH)", badLenPred),
    });
    out.push({
      kind: "assert",
      goal: makeGoal(
        ctx,
        "slice_index_bounds",
        span,
        "切片区间越界检查: 0 <= start <= len && start + count <= len (INDEX_OUT_OF_BOUNDS)",
        idxBoundsPred,
      ),
    });
  }

  const startFixed = toFixedIsize(startVal, isizeTy);
  const countFixed = toFixedIsize(countVal, isizeTy);
  const newOff = addOffset(seq.off, startFixed, ctx);
  const resTy: Extract<VirType, { kind: "slice" }> = { kind: "slice", elem: seq.elemTy, mutable: resultMutable };
  return makeViewSliceExpr(newOff, countFixed, resTy, seq.root, ctx);
}

/** 降级 v.split_at_mut(mid) -> (mut []T, mut []T) */
export function lowerViewSplitAtMut(
  recvExpr: Expr,
  midExpr: Expr,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const seq = resolveSeqTarget(recvExpr, out, ctx);
  if (!seq.mutable) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "split_at_mut 要求独占可变视图 mut []T", span);
  }
  const isizeTy = isizeType(ctx);
  const midVal = coerceExprToType(ctx.ops.lowerExpr(midExpr, out, ctx), isizeTy, midExpr.span, ctx);

  const cGe0: VirExpr = { kind: "binary", op: "<=", left: { kind: "math_int", value: 0n }, right: midVal, ty: { kind: "bool" }, mathOnly: true };
  const cLeLen: VirExpr = { kind: "binary", op: "<=", left: midVal, right: seq.len, ty: { kind: "bool" }, mathOnly: true };
  const splitBounds: VirExpr = { kind: "binary", op: "&&", left: cGe0, right: cLeLen, ty: { kind: "bool" } };
  if (isInSpec(ctx)) {
    pushSpecWfCond(ctx, splitBounds);
  } else {
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "slice_index_bounds", span, "split_at_mut 分割点越界检查: 0 <= mid <= len", splitBounds),
    });
  }

  const midFixed = toFixedIsize(midVal, isizeTy);
  const mutSliceTy: Extract<VirType, { kind: "slice" }> = { kind: "slice", elem: seq.elemTy, mutable: true };
  const head = makeViewSliceExpr(seq.off, midFixed, mutSliceTy, seq.root, ctx);
  const tailOff = addOffset(seq.off, midFixed, ctx);
  const tailLen: VirExpr = { kind: "binary", op: "-", left: seq.len, right: midFixed, ty: isizeTy };
  const tail = makeViewSliceExpr(tailOff, tailLen, mutSliceTy, seq.root, ctx);

  const tupTy = registerTupleAdt([mutSliceTy, mutSliceTy], ctx.adtState);
  const ids = tupleAdtIds([mutSliceTy, mutSliceTy]);
  const tupExpr: VirExpr = {
    kind: "adt_ctor",
    adtId: ids.adtId,
    ctorName: ids.ctorName,
    args: [head, tail],
    ty: tupTy,
  };
  return setExprRoot(ctx, tupExpr, rootTreeTuple([rootTreeSlice(seq.root), rootTreeSlice(seq.root)]));
}

/** 降级 v.swap(i, j) / arr.swap(i, j)（双 index_bounds + 原地原子双 store 落根） */
export function lowerViewSwap(
  recvExpr: Expr,
  iExpr: Expr,
  jExpr: Expr,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  if (isInSpec(ctx)) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式内禁止调用有副作用的 swap", span);
  }
  const seq = resolveSeqTarget(recvExpr, out, ctx);
  if (!seq.mutable) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "swap 要求独占可变切片 mut []T 或可变定长数组 [N]T", span);
  }
  const isizeTy = isizeType(ctx);
  const iVal = coerceExprToType(ctx.ops.lowerExpr(iExpr, out, ctx), isizeTy, iExpr.span, ctx);
  const jVal = coerceExprToType(ctx.ops.lowerExpr(jExpr, out, ctx), isizeTy, jExpr.span, ctx);

  out.push({
    kind: "assert",
    goal: makeGoal(ctx, "index_bounds", span, "swap 第 1 下标越界检查: 0 <= i < len", makeIndexBoundsExpr(iVal, seq.len)),
  });
  out.push({
    kind: "assert",
    goal: makeGoal(ctx, "index_bounds", span, "swap 第 2 下标越界检查: 0 <= j < len", makeIndexBoundsExpr(jVal, seq.len)),
  });

  const absI = addOffset(seq.off, iVal, ctx);
  const absJ = addOffset(seq.off, jVal, ctx);
  const storage = ctx.roots.get(seq.root)!;
  const arrTy: VirType = { kind: "array_storage", elem: storage.elem };
  const arrRef: VirExpr = { kind: "var", name: storage.elemsVar, ty: arrTy };

  const ei: VirExpr = { kind: "array_select", array: arrRef, index: absI, ty: storage.elem };
  const ej: VirExpr = { kind: "array_select", array: arrRef, index: absJ, ty: storage.elem };
  const step1: VirExpr = { kind: "array_store", array: arrRef, index: absI, value: ej, ty: arrTy };
  const step2: VirExpr = { kind: "array_store", array: step1, index: absJ, value: ei, ty: arrTy };
  out.push({ kind: "assign", target: storage.elemsVar, value: step2, span });
  return { kind: "bool_lit", value: true };
}

/** 降级 v.get_opt(i) / arr.get_opt(i) -> T? */
export function lowerViewGetOpt(
  recvExpr: Expr,
  iExpr: Expr,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const seq = resolveSeqTarget(recvExpr, out, ctx);
  const isizeTy = isizeType(ctx);
  const iVal = coerceExprToType(ctx.ops.lowerExpr(iExpr, out, ctx), isizeTy, iExpr.span, ctx);
  const optTy = registerOptionAdt(seq.elemTy, ctx.adtState);
  const ids = optionAdtIds(seq.elemTy);
  const inBounds = makeIndexBoundsExpr(iVal, seq.len);
  const absIdx = addOffset(seq.off, toFixedIsize(iVal, isizeTy), ctx);

  if (isInSpec(ctx)) {
    const sel: VirExpr = { kind: "array_select", array: arrayStorageRef(ctx, seq.root), index: absIdx, ty: seq.elemTy };
    const rangeExpr = buildElemRangeConstraintExpr(sel, seq.elemTy, ctx.adtState.defs);
    if (rangeExpr !== null && ctx.specElemAssumes !== null) {
      ctx.specElemAssumes.push(impliesExpr(inBounds, rangeExpr));
    }
    return {
      kind: "ite",
      cond: inBounds,
      thenExpr: { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [sel], ty: optTy },
      elseExpr: { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy },
      ty: optTy,
    };
  }

  const resVar = freshTmp(ctx, "get_opt");
  const noneExpr: VirExpr = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy };
  out.push({ kind: "decl", name: resVar, ty: optTy, init: noneExpr, span });
  const thenStmts: VirStmt[] = [];
  const elemVal = emitSelectWithS6Range(seq.root, absIdx, seq.elemTy, span, thenStmts, ctx);
  thenStmts.push({
    kind: "assign",
    target: resVar,
    value: { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [elemVal], ty: optTy },
    span,
  });
  out.push({ kind: "if", cond: inBounds, thenStmts, elseStmts: [], span });
  return { kind: "var", name: resVar, ty: optTy };
}

/** 降级 [N]T.as_slice() / [N]T.as_mut_slice() 与 mut []T.as_slice() */
export function lowerAsSliceOp(
  recvExpr: Expr,
  resultMutable: boolean,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const seq = resolveSeqTarget(recvExpr, out, ctx);
  if (resultMutable && !seq.mutable) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "不可变数组或只读切片不支持 as_mut_slice()", span);
  }
  const resTy: Extract<VirType, { kind: "slice" }> = { kind: "slice", elem: seq.elemTy, mutable: resultMutable };
  return makeViewSliceExpr(seq.off, seq.len, resTy, seq.root, ctx);
}

/** 检查 VirType 是否含视图，供跨根合并与返回视图溯源判断 */
export function typeNeedsViewRoot(ty: VirType): boolean {
  return virTypeContainsView(ty);
}
