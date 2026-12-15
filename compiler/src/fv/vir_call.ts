// ============================================================================
// fv/vir_call —— 函数/方法模块化调用摘要、私有助手有界内联、枚举元组构造器
//                与封闭 char 标量内建建模（FVM-3a）
//
// 严格遵循第 0 步核对补充 1/2/3 与设计卡 FC-7：
//   - 有效契约统一取自 call_graph.ts 的 ModuleFnEntry.effectiveContracts（经
//     sema/type_subst.ts#resolveEffectiveFnContracts 合并 .jni/.jn 与 Trait 继承契约）；
//   - 互递归 SCC 一律失败关闭；
//   - 私有非递归无契约未标 @verify/@trusted 助手执行有界内联（MAX_INLINE_DEPTH = 4）；
//   - mut / mut self / 嵌套字段 mut 实参写回转为 havoc / 根变量 assign，自动纳入
//     loop_cut.ts Modifies(body) 彻底闭环 S3；
//   - 调用方 BitVec 档按调用方当前上下文实时重译被调方 Core AST 契约（MVP-Q2）；
//   - 跨档组合 TCB（含 panic_free 调用方未检调用点不变式时的 unverified_ensures，补充 3）。
//
// 仅依赖 core/ast.ts、frontend/span.ts、fv/{types,vir,adt,call_graph,vir_ctx}.ts，
// 零循环依赖与零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type CallExpr,
  type Expr,
  type Param,
  type TypeExpr,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  FvLowerError,
  applyTypeParamSubstMap,
  buildStructFieldUpdate,
  defaultDummyExpr,
  enumVariantAdtIds,
  lowerTypeToVir,
  registerOrderingAdt,
  sanitizeSmtIdent,
  structAdtIds,
  typeContainsInvariantStruct,
  virTypeContainsView,
} from "./adt.ts";
import { lowerClosedBuiltinCall } from "./builtins_model.ts";
import { MAX_INLINE_DEPTH, type ModuleFnEntry } from "./call_graph.ts";
import {
  type FnLowerCtx,
  type LocalVarEntry,
  ROOT_TREE_NONE,
  coerceExprToType,
  declareLocal,
  exprResultType,
  freshTmp,
  getExprRoot,
  isInSpec,
  lookupLocal,
  makeGoal,
  makeLexLtExpr,
  registerUfDecl,
  rejectMathExprForFixedWidth,
  setExprRoot,
} from "./vir_ctx.ts";
import {
  type RootId,
  type ViewRootTree,
  type VirEnumType,
  type VirExpr,
  type VirIntType,
  type VirStmt,
  type VirStructType,
  type VirType,
  buildViewBoundsExpr,
  virExprTy,
} from "./vir.ts";
import {
  allocRootStorage,
  buildElemRangeConstraintExpr,
  buildRootTreeForSingleRoot,
  collectAllSliceRoots,
  extractMutSliceRoots,
  unifyViewRootTrees,
} from "./views.ts";

// ============================================================================
// 可变实参路径抽取与纯函数式写回（裸局部与嵌套结构体字段路径均自动入 S3 Modifies）
// ============================================================================

interface MutPlaceTarget {
  readonly root: LocalVarEntry;
  readonly fieldPath: readonly string[];
}

function extractMutPlace(e: Expr, ctx: FnLowerCtx, span: SourceSpan): MutPlaceTarget {
  const pathRev: string[] = [];
  let cur: Expr = e;
  while (cur.kind === "FieldExpr") {
    pathRev.push(cur.name);
    cur = cur.target;
  }
  if (cur.kind === "SelfExpr") {
    const loc = lookupLocal(ctx, "self");
    if (loc === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "找不到可写接收者 `self`", span);
    }
    return { root: loc, fieldPath: pathRev.reverse() };
  }
  if (cur.kind === "IdentExpr" && cur.declKey === undefined) {
    const loc = lookupLocal(ctx, cur.name);
    if (loc === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `找不到可变实参根变量 \`${cur.name}\``, span);
    }
    return { root: loc, fieldPath: pathRev.reverse() };
  }
  throw new FvLowerError(
    "FV_UNSUPPORTED_CONSTRUCT",
    "FVM-3a 的 mut / mut self 实参仅支持局部变量或纯结构体字段路径",
    span,
  );
}

/** 递归纯函数式更新结构体字段路径（保留所有兄弟字段） */
export function buildNestedStructUpdate(
  rootExpr: VirExpr,
  rootTy: VirType,
  fieldPath: readonly string[],
  newValue: VirExpr,
  span: SourceSpan,
): VirExpr {
  if (fieldPath.length === 0) return newValue;
  if (rootTy.kind !== "struct") {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `嵌套字段写回仅支持纯值 struct（遇到 ${rootTy.kind}）`,
      span,
    );
  }
  const sTy: VirStructType = rootTy;
  const fieldName = fieldPath[0]!;
  const fld = sTy.fields.find((f) => f.name === fieldName);
  if (fld === undefined) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `结构体 \`${sTy.displayName ?? sTy.id}\` 不存在字段 \`${fieldName}\``,
      span,
    );
  }
  if (fieldPath.length === 1) {
    return buildStructFieldUpdate(rootExpr, sTy, fieldName, coerceExprToType(newValue, fld.ty, span), span);
  }
  const ids = structAdtIds(sTy.id);
  const subExpr: VirExpr = {
    kind: "adt_field",
    adtId: sTy.id,
    selectorName: ids.fieldSel(fieldName),
    target: rootExpr,
    ty: fld.ty,
  };
  const updatedSub = buildNestedStructUpdate(subExpr, fld.ty, fieldPath.slice(1), newValue, span);
  return buildStructFieldUpdate(rootExpr, sTy, fieldName, updatedSub, span);
}

function writeBackMutPlace(
  place: MutPlaceTarget,
  newValue: VirExpr,
  span: SourceSpan,
  out: VirStmt[],
  ctx?: FnLowerCtx,
): void {
  if (place.fieldPath.length === 0) {
    out.push({
      kind: "assign",
      target: place.root.virName,
      value: coerceExprToType(newValue, place.root.ty, span, ctx),
      span,
    });
    return;
  }
  const rootRef: VirExpr = { kind: "var", name: place.root.virName, ty: place.root.ty };
  const updatedRoot = buildNestedStructUpdate(rootRef, place.root.ty, place.fieldPath, newValue, span);
  out.push({
    kind: "assign",
    target: place.root.virName,
    value: updatedRoot,
    span,
  });
}

// ============================================================================
// 1. 枚举元组变体构造器（e.inst.callee.kind === "ctor"）
// ============================================================================

function lowerEnumTupleCtor(e: CallExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const resTy = exprResultType(e, ctx);
  if (resTy.kind !== "enum") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 仅支持纯值枚举构造器（收到 ${resTy.kind}）`, e.span);
  }
  const eTy: VirEnumType = resTy;
  let variantName: string | null = null;
  if (e.callee.kind === "FieldExpr") variantName = e.callee.name;
  else if (e.callee.kind === "IdentExpr") variantName = e.callee.name;
  if (variantName === null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法识别枚举变体构造器名", e.span);
  }
  const variant = eTy.variants.find((v) => v.name === variantName);
  if (variant === undefined || variant.payload.length !== e.args.length) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `枚举变体 \`${variantName}\` 载荷数量不匹配`, e.span);
  }
  const args: VirExpr[] = [];
  for (let i = 0; i < e.args.length; i += 1) {
    const a = e.args[i]!;
    if (a.name !== null || a.mode === "mut") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "枚举变体构造器不支持具名或 mut 实参", a.span);
    }
    const v = ctx.ops.lowerExpr(a.value, out, ctx);
    rejectMathExprForFixedWidth(v, `枚举构造器 ${variantName} 实参`, a.span);
    args.push(coerceExprToType(v, variant.payload[i]!, a.span));
  }
  const vids = enumVariantAdtIds(eTy.id, variantName);
  return {
    kind: "adt_ctor",
    adtId: eTy.id,
    ctorName: vids.ctorName,
    args,
    ty: eTy,
  };
}

// ============================================================================
// 2. 协议 Trait 零公理未解释函数分派（Elem_T 上 Eq / Clone / Ord / Hash）
// ============================================================================

function lowerOpaqueTraitMethodCall(
  e: CallExpr,
  resolved: Extract<NonNullable<NonNullable<CallExpr["inst"]>["callee"]>, { kind: "trait_method" }>,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  if (resolved.isDyn) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `Phase 1 不支持 dyn 动态分发方法调用 \`${resolved.fn.name}\``,
      e.span,
    );
  }
  if (e.callee.kind !== "FieldExpr") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Trait 方法 \`${resolved.fn.name}\` 缺少接收者`, e.span);
  }
  if (resolved.fn.ret !== null && resolved.fn.ret.error !== null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 不支持带错误通道的 Trait 方法 \`${resolved.fn.name}\``, e.span);
  }
  if (e.args.some((a) => a.mode === "mut" || a.name !== null)) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 协议 Trait 方法 \`${resolved.fn.name}\` 不支持 mut 或具名实参`, e.span);
  }

  const recv = ctx.ops.lowerExpr(e.callee.target, out, ctx);
  const recvTy = virExprTy(recv);
  if (recvTy.kind !== "opaque_param") {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `Phase 1 的 Trait 方法 \`${resolved.traitKey}.${resolved.fn.name}\` 仅支持不透明泛型元素 Elem_T（收到 ${recvTy.kind}）`,
      e.span,
    );
  }

  const traitName = resolved.traitKey.split(/::|\./).pop() ?? resolved.traitKey;
  const method = resolved.fn.name;
  const tClean = sanitizeSmtIdent(recvTy.name);

  const recordFullTerminationTcb = (): void => {
    if (ctx.level === "full") {
      ctx.tcbEntries.push({
        kind: "assumes_termination",
        fnKey: ctx.fnKey,
        calleeFnKey: `${resolved.traitKey}.${method}<${recvTy.name}>`,
        span: e.span,
        reason: `full 档假设泛型约束协议方法 ${traitName}.${method}<${recvTy.name}> 必然停机（零公理未解释函数建模）`,
      });
    }
  };

  if (traitName === "Eq" && method === "eq" && e.args.length === 1) {
    const rhs = coerceExprToType(ctx.ops.lowerExpr(e.args[0]!.value, out, ctx), recvTy, e.args[0]!.span, ctx);
    const ufName = `uf_eq_Elem_${tClean}`;
    const argTys = [recvTy, recvTy] as const;
    registerUfDecl(ctx, { name: ufName, argTys, retTy: { kind: "bool" } });
    recordFullTerminationTcb();
    return { kind: "uf_call", fnName: ufName, argTys, args: [recv, rhs], ty: { kind: "bool" } };
  }

  if (traitName === "Clone" && method === "clone" && e.args.length === 0) {
    const ufName = `uf_clone_Elem_${tClean}`;
    const argTys = [recvTy] as const;
    registerUfDecl(ctx, { name: ufName, argTys, retTy: recvTy });
    recordFullTerminationTcb();
    return { kind: "uf_call", fnName: ufName, argTys, args: [recv], ty: recvTy };
  }

  if (traitName === "Ord" && method === "cmp" && e.args.length === 1) {
    const rhs = coerceExprToType(ctx.ops.lowerExpr(e.args[0]!.value, out, ctx), recvTy, e.args[0]!.span, ctx);
    const ordTy = registerOrderingAdt(ctx.adtState);
    const ufName = `uf_cmp_Elem_${tClean}`;
    const argTys = [recvTy, recvTy] as const;
    registerUfDecl(ctx, { name: ufName, argTys, retTy: ordTy });
    recordFullTerminationTcb();
    return { kind: "uf_call", fnName: ufName, argTys, args: [recv, rhs], ty: ordTy };
  }

  if (traitName === "Hash" && method === "hash" && e.args.length === 0) {
    const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };
    const ufName = `uf_hash_Elem_${tClean}`;
    const argTys = [recvTy] as const;
    registerUfDecl(ctx, { name: ufName, argTys, retTy: u32Ty });
    recordFullTerminationTcb();
    const res: VirExpr = { kind: "uf_call", fnName: ufName, argTys, args: [recv], ty: u32Ty };
    const rangePred = buildElemRangeConstraintExpr(res, u32Ty, ctx.adtState.defs);
    if (rangePred !== null) {
      if (isInSpec(ctx)) {
        if (ctx.specElemAssumes !== null) ctx.specElemAssumes.push(rangePred);
      } else {
        out.push({ kind: "assume", expr: rangePred, span: e.span });
      }
    }
    return res;
  }

  throw new FvLowerError(
    "FV_UNSUPPORTED_CONSTRUCT",
    `Phase 1 暂不支持泛型 Trait 方法 \`${resolved.traitKey}.${method}\`（仅开放 Eq.eq / Clone.clone / Ord.cmp / Hash.hash）`,
    e.span,
  );
}

// ============================================================================
// 3. 实参对齐（泛型实例化 + 接收者 + 位置/具名实参 + 缺省默认实参 + 视图根追踪）
// ============================================================================

interface BoundCallArg {
  readonly param: Param;
  readonly paramTy: VirType;
  readonly value: VirExpr;
  readonly preSnap: VirExpr;
  readonly rootTree: ViewRootTree;
  readonly mutSliceRoots: ReadonlySet<RootId>;
  readonly mutPlace: MutPlaceTarget | null;
}

function collectMutSliceRootsChecked(ty: VirType, tree: ViewRootTree, span: SourceSpan): Set<RootId> {
  const roots = new Set<RootId>();
  try {
    extractMutSliceRoots(ty, tree, roots);
  } catch {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法静态确定可变切片实参的唯一底层视图根", span);
  }
  return roots;
}

function bindCallArguments(
  e: CallExpr,
  callee: ModuleFnEntry,
  out: VirStmt[],
  ctx: FnLowerCtx,
): {
  readonly bound: readonly BoundCallArg[];
  readonly calleeRetTy: VirType;
  readonly calleeTypeSubst: ReadonlyMap<string, TypeExpr> | null;
} {
  const fn = callee.declFn;
  if (fn.variadic !== null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持变参函数 \`${callee.displayName}\``, e.span);
  }
  if (fn.isAsync || fn.isIter) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持 async/iter 函数 \`${callee.displayName}\``, e.span);
  }
  if (fn.ret !== null && fn.ret.error !== null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持错误返回类型调用 \`${callee.displayName}\``, e.span);
  }

  // 泛型函数调用实例化：构建被调方类型形参 -> 调用方类型实参映射（兼容嵌套内联代换）
  let calleeTypeSubst: Map<string, TypeExpr> | null = null;
  if (fn.typeParams.length > 0) {
    for (const tp of fn.typeParams) {
      if (tp.isConst || tp.isPack) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 暂不支持 const/pack 泛型函数调用 \`${callee.displayName}\``,
          e.span,
        );
      }
    }
    const rawTypeArgs: readonly TypeExpr[] = e.inst?.call?.dictArgs ?? e.typeArgs ?? [];
    if (rawTypeArgs.length !== fn.typeParams.length) {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `泛型函数 \`${callee.displayName}\` 类型实参数量不匹配（期望 ${fn.typeParams.length}，收到 ${rawTypeArgs.length}）`,
        e.span,
      );
    }
    calleeTypeSubst = new Map<string, TypeExpr>();
    for (let i = 0; i < fn.typeParams.length; i += 1) {
      const mapped = applyTypeParamSubstMap(rawTypeArgs[i]!, ctx.adtState.typeParamSubst);
      calleeTypeSubst.set(fn.typeParams[i]!.name, mapped);
    }
  }

  const prevTypeSubst = ctx.adtState.typeParamSubst;
  ctx.adtState.typeParamSubst = calleeTypeSubst;
  let calleeRetTy: VirType;
  let paramTypes: VirType[];
  try {
    calleeRetTy =
      fn.ret !== null ? lowerTypeToVir(fn.ret.type, ctx.adtState, fn.ret.span, callee.selfType) : { kind: "unit" };
    if (calleeRetTy.kind === "array") {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `Phase 1 暂不支持返回定长数组 [N]T 的函数调用 \`${callee.displayName}\`（设计卡补充 FC）`,
        e.span,
      );
    }
    paramTypes = fn.params.map((p) => {
      const rawT: TypeExpr | null = p.isSelf ? callee.selfType : p.type;
      if (rawT === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法确定被调方 \`${callee.displayName}\` 形参 \`${p.name}\` 类型`, p.span);
      }
      return lowerTypeToVir(rawT, ctx.adtState, p.span, callee.selfType);
    });
  } finally {
    ctx.adtState.typeParamSubst = prevTypeSubst;
  }

  const hasReceiver = fn.params.length > 0 && fn.params[0]!.isSelf;
  const slots: (BoundCallArg | undefined)[] = new Array(fn.params.length).fill(undefined);

  // 1. 若为实例方法，最先求值接收者（规范 R01 §2.4）
  if (hasReceiver) {
    if (e.callee.kind !== "FieldExpr") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `方法 \`${callee.displayName}\` 缺少接收者表达式`, e.span);
    }
    const selfParam = fn.params[0]!;
    const selfTy = paramTypes[0]!;
    const recvVal = coerceExprToType(ctx.ops.lowerExpr(e.callee.target, out, ctx), selfTy, e.callee.target.span, ctx);
    const rootTree = getExprRoot(ctx, recvVal);
    const mutSliceRoots = collectMutSliceRootsChecked(selfTy, rootTree, e.callee.target.span);
    const preTmp = freshTmp(ctx, "pre_self");
    out.push({ kind: "decl", name: preTmp, ty: selfTy, init: recvVal, span: e.callee.target.span });
    if (rootTree.kind !== "none") ctx.viewVarRoots.set(preTmp, rootTree);
    const preSnap: VirExpr = setExprRoot(ctx, { kind: "var", name: preTmp, ty: selfTy }, rootTree);
    const mutPlace = selfParam.mode === "mut" ? extractMutPlace(e.callee.target, ctx, e.callee.target.span) : null;
    slots[0] = {
      param: selfParam,
      paramTy: selfTy,
      value: recvVal,
      preSnap,
      rootTree,
      mutSliceRoots,
      mutPlace,
    };
  }

  // 2. 按源码书写顺序求值所有显式实参（支持具名重排）
  let nextPosIdx = hasReceiver ? 1 : 0;
  for (const arg of e.args) {
    let targetIdx: number;
    if (arg.name !== null) {
      targetIdx = fn.params.findIndex((p, idx) => (!hasReceiver || idx > 0) && p.name === arg.name);
      if (targetIdx < 0) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `被调方 \`${callee.displayName}\` 不存在具名形参 \`${arg.name}\``, arg.span);
      }
    } else {
      targetIdx = nextPosIdx;
      nextPosIdx += 1;
    }
    if (targetIdx >= fn.params.length || slots[targetIdx] !== undefined) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `调用 \`${callee.displayName}\` 实参位置冲突或越界`, arg.span);
    }
    const param = fn.params[targetIdx]!;
    const pTy = paramTypes[targetIdx]!;
    const val = coerceExprToType(ctx.ops.lowerExpr(arg.value, out, ctx), pTy, arg.span, ctx);
    const rootTree = getExprRoot(ctx, val);
    const mutSliceRoots = collectMutSliceRootsChecked(pTy, rootTree, arg.span);
    const preTmp = freshTmp(ctx, `pre_${param.name}`);
    out.push({ kind: "decl", name: preTmp, ty: pTy, init: val, span: arg.span });
    if (rootTree.kind !== "none") ctx.viewVarRoots.set(preTmp, rootTree);
    const preSnap: VirExpr = setExprRoot(ctx, { kind: "var", name: preTmp, ty: pTy }, rootTree);
    const mutPlace = param.mode === "mut" ? extractMutPlace(arg.value, ctx, arg.span) : null;
    slots[targetIdx] = {
      param,
      paramTy: pTy,
      value: val,
      preSnap,
      rootTree,
      mutSliceRoots,
      mutPlace,
    };
  }

  // 3. 补齐省略的默认实参
  for (let i = 0; i < fn.params.length; i += 1) {
    if (slots[i] !== undefined) continue;
    const param = fn.params[i]!;
    if (param.default === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `调用 \`${callee.displayName}\` 缺少必填实参 \`${param.name}\``, e.span);
    }
    const pTy = paramTypes[i]!;
    const savedSelf = ctx.specSelfTypeOverride;
    const savedSubst = ctx.adtState.typeParamSubst;
    ctx.specSelfTypeOverride = callee.selfType;
    ctx.adtState.typeParamSubst = calleeTypeSubst;
    let defVal: VirExpr;
    try {
      defVal = coerceExprToType(ctx.ops.lowerExpr(param.default, out, ctx), pTy, param.default.span, ctx);
    } finally {
      ctx.specSelfTypeOverride = savedSelf;
      ctx.adtState.typeParamSubst = savedSubst;
    }
    const rootTree = getExprRoot(ctx, defVal);
    const mutSliceRoots = collectMutSliceRootsChecked(pTy, rootTree, e.span);
    const preTmp = freshTmp(ctx, `pre_${param.name}`);
    out.push({ kind: "decl", name: preTmp, ty: pTy, init: defVal, span: e.span });
    if (rootTree.kind !== "none") ctx.viewVarRoots.set(preTmp, rootTree);
    const preSnap: VirExpr = setExprRoot(ctx, { kind: "var", name: preTmp, ty: pTy }, rootTree);
    slots[i] = {
      param,
      paramTy: pTy,
      value: defVal,
      preSnap,
      rootTree,
      mutSliceRoots,
      mutPlace: null,
    };
  }

  return { bound: slots as BoundCallArg[], calleeRetTy, calleeTypeSubst };
}

// ============================================================================
// 4. 私有非递归无契约助手有界内联（MVP-Q8 / MM10 / 第 0 步补充 2）
// ============================================================================

function lowerBoundedInlineCall(
  e: CallExpr,
  callee: ModuleFnEntry,
  bound: readonly BoundCallArg[],
  calleeRetTy: VirType,
  calleeTypeSubst: ReadonlyMap<string, TypeExpr> | null,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const depth = ctx.inlineStack.length;
  if (depth > MAX_INLINE_DEPTH || ctx.inlineStack.includes(callee.fnKey)) {
    const chain = [...ctx.inlineStack, callee.fnKey].join(" -> ");
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `私有助手 \`${callee.displayName}\` 有界内联深度 ${depth} 超过上限 ${MAX_INLINE_DEPTH} 或命中递归（调用链：${chain}），请为该助手补写 requires/ensures 契约或标 @verify`,
      e.span,
    );
  }

  ctx.inlineRecords.push({
    callerFnKey: ctx.fnKey,
    calleeFnKey: callee.fnKey,
    callSite: e.span,
    depth,
    chain: [...ctx.inlineStack, callee.fnKey],
  });

  const retVar = calleeRetTy.kind !== "unit" ? freshTmp(ctx, `inl_${callee.name}`) : null;
  if (retVar !== null) {
    out.push({
      kind: "decl",
      name: retVar,
      ty: calleeRetTy,
      init: defaultDummyExpr(calleeRetTy, ctx.adtState.defs),
      span: e.span,
    });
  }

  // 在独立作用域中绑定被调方形参（透传 ViewRootTree 与泛型代换，同时保留模块级常量与类型索引）
  const savedScopes = ctx.scopes.splice(0, ctx.scopes.length);
  const savedActiveSelf = ctx.activeSelfType;
  const savedTypeSubst = ctx.adtState.typeParamSubst;
  const calleeScope = new Map<string, LocalVarEntry>();
  ctx.scopes.push(calleeScope);
  ctx.activeSelfType = callee.selfType;
  ctx.adtState.typeParamSubst = calleeTypeSubst;
  ctx.inlineStack.push(callee.fnKey);
  ctx.inlineRetTyStack.push(calleeRetTy);
  const retRoots: ViewRootTree[] = [];
  ctx.inlineRetRootsStack.push(retRoots);

  const inlinedBody: VirStmt[] = [];
  const mutParamLocals: { readonly place: MutPlaceTarget; readonly local: LocalVarEntry }[] = [];

  try {
    for (const arg of bound) {
      let loc: LocalVarEntry;
      if (arg.paramTy.kind === "array") {
        const baseLoc = declareLocal(ctx, arg.param.name, arg.paramTy, arg.param.mode === "mut", ROOT_TREE_NONE);
        const storage = allocRootStorage(ctx, arg.param.name, arg.paramTy.elem, {
          fixedLen: arg.paramTy.len,
          elemsVarOverride: baseLoc.virName,
        });
        loc = { ...baseLoc, arrayRoot: storage.root };
        ctx.scopes[ctx.scopes.length - 1]!.set(arg.param.name, loc);
      } else {
        loc = declareLocal(ctx, arg.param.name, arg.paramTy, arg.param.mode === "mut", arg.rootTree);
      }
      inlinedBody.push({
        kind: "decl",
        name: loc.virName,
        ty: arg.paramTy,
        init: arg.preSnap,
        span: e.span,
      });
      if (arg.mutPlace !== null) {
        mutParamLocals.push({ place: arg.mutPlace, local: loc });
      }
    }

    const body = callee.implFn!.body!;
    const tail = ctx.ops.lowerBlock(body, inlinedBody, ctx);
    if (tail !== null && retVar !== null) {
      const coercedTail = coerceExprToType(tail, calleeRetTy, body.span, ctx);
      if (virTypeContainsView(calleeRetTy)) {
        retRoots.push(getExprRoot(ctx, coercedTail));
      }
      inlinedBody.push({
        kind: "return",
        value: coercedTail,
        span: body.span,
      });
    }
  } finally {
    ctx.inlineRetRootsStack.pop();
    ctx.inlineRetTyStack.pop();
    ctx.inlineStack.pop();
    ctx.adtState.typeParamSubst = savedTypeSubst;
    ctx.activeSelfType = savedActiveSelf;
    ctx.scopes.splice(0, ctx.scopes.length, ...savedScopes);
  }

  out.push({
    kind: "inline_scope",
    retVar,
    retTy: retVar !== null ? calleeRetTy : null,
    body: inlinedBody,
    span: e.span,
  });

  // 将 mut 形参终值写回调用方位置（根变量 assign，自动纳入 loop_cut S3 Modifies）
  for (const m of mutParamLocals) {
    if (m.place.fieldPath.length === 0 && virTypeContainsView(m.place.root.ty)) {
      unifyViewRootTrees(m.place.root.rootTree, m.local.rootTree, e.span);
    }
    writeBackMutPlace(m.place, { kind: "var", name: m.local.virName, ty: m.local.ty }, e.span, out, ctx);
  }

  if (retVar === null) {
    return { kind: "bool_lit", value: true };
  }
  const retExpr: VirExpr = { kind: "var", name: retVar, ty: calleeRetTy };
  if (virTypeContainsView(calleeRetTy)) {
    if (retRoots.length === 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内联助手 \`${callee.displayName}\` 返回视图缺少静态根溯源`, e.span);
    }
    let unified = retRoots[0]!;
    for (let i = 1; i < retRoots.length; i += 1) {
      unified = unifyViewRootTrees(unified, retRoots[i]!, e.span);
    }
    if (unified.kind !== "none") {
      ctx.viewVarRoots.set(retVar, unified);
      setExprRoot(ctx, retExpr, unified);
    }
  }
  return retExpr;
}

// ============================================================================
// 5. 自递归与模块化调用摘要（含默认模式 mut []T 写回 x15/S3、视图返回 F3 与跨档 TCB）
// ============================================================================

function lowerModularOrSelfCall(
  e: CallExpr,
  callee: ModuleFnEntry,
  bound: readonly BoundCallArg[],
  calleeRetTy: VirType,
  calleeTypeSubst: ReadonlyMap<string, TypeExpr> | null,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const isSelfCall = callee.fnKey === ctx.fnKey;
  const savedTypeSubst = ctx.adtState.typeParamSubst;
  ctx.adtState.typeParamSubst = calleeTypeSubst;

  try {
    // 1. 模块内 pub 调用点 struct_invariant 校验（Site 4；全三档均检 spec_wf，contracts/full 续检 struct_invariant）
    if (
      callee.moduleKey === ctx.moduleKey &&
      callee.isPubInvariantBoundary
    ) {
      for (const arg of bound) {
        ctx.ops.emitStructInvariantsForValue(
          arg.preSnap,
          arg.paramTy,
          e.span,
          `模块内 pub 调用点不变式 (${callee.displayName}.${arg.param.name})`,
          "assert",
          true,
          out,
          ctx,
          ctx.level === "panic_free",
        );
      }
    }

    const preSubst = new Map<string, VirExpr>();
    const allMutSliceRoots = new Set<RootId>();
    const allArgRoots = new Set<RootId>();
    for (const arg of bound) {
      preSubst.set(arg.param.name, arg.preSnap);
      for (const r of arg.mutSliceRoots) allMutSliceRoots.add(r);
      collectAllSliceRoots(arg.rootTree, allArgRoots);
    }

    // 默认模式 mut []T 实参入前快照（供被调方 ensures 内的 old(s[i]) 读取，闭环 x15）
    const preRootElems = new Map<RootId, string>();
    for (const root of allMutSliceRoots) {
      const storage = ctx.roots.get(root);
      if (storage === undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `找不到可变切片实参对应的根存储 ${root}`, e.span);
      }
      const preElemsName = freshTmp(ctx, "pre_elems");
      const arrTy: VirType = { kind: "array_storage", elem: storage.elem };
      out.push({
        kind: "decl",
        name: preElemsName,
        ty: arrTy,
        init: { kind: "var", name: storage.elemsVar, ty: arrTy },
        span: e.span,
      });
      preRootElems.set(root, preElemsName);
    }

    // 2. 拆分被调方有效契约（requires / ensures，按调用方当前编码实时从 Core AST 降级，闭环 MVP-Q2）
    const rawReqs: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    const rawEnss: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    for (const c of callee.effectiveContracts) {
      if (c.kind === "RequiresClause") {
        if (c.elseExpr !== null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持被调方 \`${callee.displayName}\` 带 else 的 requires`, c.span);
        }
        rawReqs.push({ expr: c.expr, span: c.span });
      } else {
        rawEnss.push({ expr: c.expr, span: c.span });
      }
    }

    // 2b. 调用点按序检查被调方 requires（RC3：无论被调方是否标 @verify，均先发 spec_wf 再发 callee_requires）
    for (let i = 0; i < rawReqs.length; i += 1) {
      const req = rawReqs[i]!;
      const loweredReq = ctx.ops.lowerSpecExprWithSubst(
        req.expr,
        preSubst,
        null,
        false,
        null,
        ctx,
        "runtime_contract",
        null,
        callee.selfType,
        null,
        out,
      );
      if (loweredReq.wf !== null) {
        out.push({
          kind: "assert",
          goal: makeGoal(
            ctx,
            "spec_wf",
            e.span,
            `${isSelfCall ? "自递归" : "调用"}前置良构性 spec_wf: requires #${i + 1} (${callee.displayName})`,
            loweredReq.wf,
            true,
          ),
        });
      }
      out.push({
        kind: "assert",
        goal: makeGoal(
          ctx,
          "callee_requires",
          e.span,
          `${isSelfCall ? "自递归" : "调用"}前置 requires #${i + 1} (${callee.displayName})`,
          loweredReq.expr,
          true,
        ),
      });
    }

    // 3. 自递归 full 档停机度量检验（Class II math_erased + spec_wf + math_int 快照比较）
    if (isSelfCall && ctx.level === "full") {
      if (ctx.rawDecreases === null || ctx.rawDecreases.length === 0) {
        throw new FvLowerError(
          "FV_MISSING_DECREASES",
          `full 档自递归函数 \`${ctx.fnName}\` 必须声明 decreases 停机度量`,
          e.span,
        );
      }
      const callDecs: VirExpr[] = [];
      for (let i = 0; i < ctx.rawDecreases.length; i += 1) {
        const loweredDec = ctx.ops.lowerSpecExprWithSubst(
          ctx.rawDecreases[i]!,
          preSubst,
          null,
          false,
          null,
          ctx,
          "math_erased",
          null,
          callee.selfType,
          null,
          out,
        );
        if (loweredDec.wf !== null) {
          out.push({
            kind: "assert",
            goal: makeGoal(ctx, "spec_wf", e.span, `自递归停机度量良构性 spec_wf #${i + 1}`, loweredDec.wf, true),
          });
        }
        callDecs.push(loweredDec.expr);
        const nonneg: VirExpr = {
          kind: "binary",
          op: "<=",
          left: { kind: "math_int", value: 0n },
          right: loweredDec.expr,
          ty: { kind: "bool" },
          mathOnly: true,
        };
        out.push({
          kind: "assert",
          goal: makeGoal(ctx, "decreases_nonneg", e.span, `自递归停机度量非负 #${i + 1}`, nonneg),
        });
      }
      const entryDecs: VirExpr[] = ctx.fnDecEntryVars.map((v) => ({
        kind: "var",
        name: v.name,
        ty: v.ty,
      }));
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "decreases_strict", e.span, `自递归停机度量严格递减 (${ctx.fnName})`, makeLexLtExpr(callDecs, entryDecs)),
      });
    }

    // 4. Havoc 返回值、全部 mut 实参及默认模式 mut []T 底层 elemsVar（保留 rootLen 不变，闭环 x15/S3）
    let retTmp: string | null = null;
    const havocTargets: { readonly name: string; readonly ty: VirType }[] = [];
    if (calleeRetTy.kind !== "unit") {
      retTmp = freshTmp(ctx, "callret");
      out.push({
        kind: "decl",
        name: retTmp,
        ty: calleeRetTy,
        init: defaultDummyExpr(calleeRetTy, ctx.adtState.defs),
        span: e.span,
      });
      havocTargets.push({ name: retTmp, ty: calleeRetTy });
    }

    const postMutExprs = new Map<string, VirExpr>();
    const nestedWriteBacks: { readonly place: MutPlaceTarget; readonly postVar: string; readonly ty: VirType }[] = [];
    const havocSeen = new Set<string>();
    if (retTmp !== null) havocSeen.add(retTmp);

    for (const arg of bound) {
      if (arg.mutPlace === null) continue;
      if (arg.mutPlace.fieldPath.length === 0) {
        if (!havocSeen.has(arg.mutPlace.root.virName)) {
          havocTargets.push({ name: arg.mutPlace.root.virName, ty: arg.mutPlace.root.ty });
          havocSeen.add(arg.mutPlace.root.virName);
        }
        const postRef: VirExpr = setExprRoot(
          ctx,
          { kind: "var", name: arg.mutPlace.root.virName, ty: arg.paramTy },
          arg.rootTree,
        );
        postMutExprs.set(arg.param.name, postRef);
      } else {
        const postTmp = freshTmp(ctx, `mutpost_${arg.param.name}`);
        out.push({
          kind: "decl",
          name: postTmp,
          ty: arg.paramTy,
          init: defaultDummyExpr(arg.paramTy, ctx.adtState.defs),
          span: e.span,
        });
        havocTargets.push({ name: postTmp, ty: arg.paramTy });
        havocSeen.add(postTmp);
        postMutExprs.set(arg.param.name, setExprRoot(ctx, { kind: "var", name: postTmp, ty: arg.paramTy }, arg.rootTree));
        nestedWriteBacks.push({ place: arg.mutPlace, postVar: postTmp, ty: arg.paramTy });
      }
    }

    // x15 核心闭环：对默认模式 mut []T 实参指向的所有底层 elemsVar 执行 havoc（绝不 havoc rootLen）
    for (const root of allMutSliceRoots) {
      const storage = ctx.roots.get(root)!;
      if (!havocSeen.has(storage.elemsVar)) {
        havocTargets.push({ name: storage.elemsVar, ty: { kind: "array_storage", elem: storage.elem } });
        havocSeen.add(storage.elemsVar);
      }
    }

    if (havocTargets.length > 0) {
      out.push({ kind: "havoc", targets: havocTargets, span: e.span });
    }
    for (const wb of nestedWriteBacks) {
      writeBackMutPlace(wb.place, { kind: "var", name: wb.postVar, ty: wb.ty }, e.span, out, ctx);
    }

    // F3 路径局部视图区间不变式：对被 havoc 的 mut 视图参数与含视图返回值在当前路径发射 assume
    for (const arg of bound) {
      if (arg.mutPlace !== null && virTypeContainsView(arg.paramTy)) {
        const postE = postMutExprs.get(arg.param.name)!;
        const bnd = buildViewBoundsExpr(postE, arg.paramTy, arg.rootTree, ctx.roots, ctx.targetBits);
        if (bnd !== null) out.push({ kind: "assume", expr: bnd, span: e.span });
      }
    }

    let retRootTree: ViewRootTree = ROOT_TREE_NONE;
    if (retTmp !== null && virTypeContainsView(calleeRetTy)) {
      if (allArgRoots.size !== 1) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `返回视图的被调方 \`${callee.displayName}\` 必须有且仅有唯一输入视图根（当前识别到 ${allArgRoots.size} 个根，设计卡 FC-2 失败关闭）`,
          e.span,
        );
      }
      const onlyRoot = [...allArgRoots][0]!;
      retRootTree = buildRootTreeForSingleRoot(calleeRetTy, onlyRoot);
      ctx.viewVarRoots.set(retTmp, retRootTree);
      const retBounds = buildViewBoundsExpr(
        { kind: "var", name: retTmp, ty: calleeRetTy },
        calleeRetTy,
        retRootTree,
        ctx.roots,
        ctx.targetBits,
      );
      if (retBounds !== null) {
        out.push({ kind: "assume", expr: retBounds, span: e.span });
      }
    }

    // 5. 注入后置假设 assume(callee.ensures) 与 pub 输出不变式 + 跨档组合 TCB 记账（MM4 / 补充 3）
    const postSubst = new Map<string, VirExpr>(preSubst);
    const oldSubst = new Map<string, VirExpr>(preSubst);
    for (const [pName, postExpr] of postMutExprs.entries()) {
      postSubst.set(pName, postExpr);
    }

    const prevSpecRootSubst = ctx.specRootSubst;
    ctx.specRootSubst = preRootElems.size > 0 ? preRootElems : null;
    try {
      if (isSelfCall) {
        // 自递归仅在同次正在验证自身 ensures 时注入归纳假设（对称合取 wf(E') ∧ E'）
        if ((ctx.level === "contracts" || ctx.level === "full") && rawEnss.length > 0) {
          for (const ens of rawEnss) {
            const loweredEns = ctx.ops.lowerSpecExprWithSubst(
              ens.expr,
              postSubst,
              oldSubst,
              true,
              retTmp,
              ctx,
              "runtime_contract",
              null,
              callee.selfType,
              calleeRetTy,
              out,
            );
            const assumedEns: VirExpr =
              loweredEns.wf !== null
                ? { kind: "binary", op: "&&", left: loweredEns.wf, right: loweredEns.expr, ty: { kind: "bool" } }
                : loweredEns.expr;
            out.push({ kind: "assume", expr: assumedEns, span: e.span });
          }
        }
        return retTmp !== null
          ? setExprRoot(ctx, { kind: "var", name: retTmp, ty: calleeRetTy }, retRootTree)
          : { kind: "bool_lit", value: true };
      }

      // 非自递归被调方：查询本次运行的真实证毕状态 calleeOutcomes
      const outcome = ctx.calleeOutcomes.get(callee.fnKey);
      const isCalleeTrusted = callee.trustedAttr !== undefined;
      const calleeContractsVerified =
        !isCalleeTrusted &&
        outcome !== undefined &&
        outcome.status === "verified" &&
        (outcome.level === "contracts" || outcome.level === "full");
      const calleeTermVerified =
        !isCalleeTrusted &&
        outcome !== undefined &&
        outcome.status === "verified" &&
        outcome.level === "full";

      // 第 0 步补充 3：panic_free 调用方未检调用点 struct_invariant，若同模块 pub 被调方入口依赖 S.invariant，
      // 即使被调方已以 contracts 证毕，其 ensures/输出不变式仍须记 unverified_ensures TCB！
      const calleeReliesOnEntryInvariant =
        callee.moduleKey === ctx.moduleKey &&
        callee.isPubInvariantBoundary &&
        bound.some((arg) => typeContainsInvariantStruct(arg.paramTy, ctx.typeIndex));
      const panicFreeUncheckedEntryInv = ctx.level === "panic_free" && calleeReliesOnEntryInvariant;

      let assumedAnyPost = false;

      // 无论被调方是否已证，均注入合取良定义守卫 assume(wf(E') ∧ E')（根治 D479 / FB1 #3 跨档假通过）
      for (const ens of rawEnss) {
        const loweredEns = ctx.ops.lowerSpecExprWithSubst(
          ens.expr,
          postSubst,
          oldSubst,
          true,
          retTmp,
          ctx,
          "runtime_contract",
          null,
          callee.selfType,
          calleeRetTy,
          out,
        );
        const assumedEns: VirExpr =
          loweredEns.wf !== null
            ? { kind: "binary", op: "&&", left: loweredEns.wf, right: loweredEns.expr, ty: { kind: "bool" } }
            : loweredEns.expr;
        out.push({ kind: "assume", expr: assumedEns, span: e.span });
        assumedAnyPost = true;
      }

      // pub 被调方的含不变式输出（返回值与 mut 实参）可 assume(S.invariant)，若未证毕则记入 TCB
      if (callee.isPubInvariantBoundary) {
        if (retTmp !== null && typeContainsInvariantStruct(calleeRetTy, ctx.typeIndex)) {
          ctx.ops.emitStructInvariantsForValue(
            { kind: "var", name: retTmp, ty: calleeRetTy },
            calleeRetTy,
            e.span,
            `被调方返回不变式 (${callee.displayName})`,
            "assume",
            true,
            out,
            ctx,
          );
          assumedAnyPost = true;
        }
        for (const arg of bound) {
          if (arg.mutPlace === null) continue;
          if (typeContainsInvariantStruct(arg.paramTy, ctx.typeIndex)) {
            const postE = postMutExprs.get(arg.param.name)!;
            ctx.ops.emitStructInvariantsForValue(
              postE,
              arg.paramTy,
              e.span,
              `被调方 mut 输出不变式 (${callee.displayName}.${arg.param.name})`,
              "assume",
              true,
              out,
              ctx,
            );
            assumedAnyPost = true;
          }
        }
      }

      if (assumedAnyPost && (!calleeContractsVerified || panicFreeUncheckedEntryInv)) {
        let reason: string;
        if (panicFreeUncheckedEntryInv) {
          reason = `panic_free 调用方未检验调用点 struct_invariant，被调方 ${callee.displayName} 的 ensures/输出不变式依赖入口不变式假设`;
        } else if (isCalleeTrusted) {
          reason = `被调方 ${callee.displayName} 标注了 @trusted，其 ensures 未经 SMT 证明`;
        } else if (outcome === undefined) {
          reason = `被调方 ${callee.displayName} 未纳入本次验证（或属外部声明），其 ensures 未经证明`;
        } else {
          reason = `被调方 ${callee.displayName} 本次仅以 ${outcome.level} 档结束（状态=${outcome.status}），未以 >= contracts 档证毕`;
        }
        ctx.tcbEntries.push({
          kind: "unverified_ensures",
          fnKey: ctx.fnKey,
          calleeFnKey: callee.fnKey,
          span: e.span,
          reason,
        });
      }

      if (ctx.level === "full" && !calleeTermVerified) {
        const reason = isCalleeTrusted
          ? `full 档假设 @trusted 被调方 ${callee.displayName} 必然停机`
          : outcome === undefined
            ? `full 档假设未验证被调方 ${callee.displayName} 必然停机`
            : `full 档假设被调方 ${callee.displayName}（本次 ${outcome.level}/${outcome.status}）必然停机`;
        ctx.tcbEntries.push({
          kind: "assumes_termination",
          fnKey: ctx.fnKey,
          calleeFnKey: callee.fnKey,
          span: e.span,
          reason,
        });
      }

      return retTmp !== null
        ? setExprRoot(ctx, { kind: "var", name: retTmp, ty: calleeRetTy }, retRootTree)
        : { kind: "bool_lit", value: true };
    } finally {
      ctx.specRootSubst = prevSpecRootSubst;
    }
  } finally {
    ctx.adtState.typeParamSubst = savedTypeSubst;
  }
}

// ============================================================================
// 公共入口：CallExpr 穷尽分派（设计卡 FC-7）
// ============================================================================

export function lowerCallExpr(e: CallExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const resolved = e.inst?.callee;
  if (resolved === undefined) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法解析调用目标（缺少前端 inst.callee 标注）", e.span);
  }

  switch (resolved.kind) {
    case "ctor":
      return lowerEnumTupleCtor(e, out, ctx);

    case "builtin":
      return lowerClosedBuiltinCall(e, resolved.label, out, ctx);

    case "fn": {
      if (isInSpec(ctx)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持在规约表达式中调用用户函数", e.span);
      }
      const callee = ctx.callPlan.fnByDecl.get(resolved.fn);
      if (callee === undefined) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `找不到被调函数 \`${resolved.fn.name}\` 的模块索引记录`,
          e.span,
        );
      }
      if (callee.isInMutualRecursionScc) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 不支持互递归调用环 SCC [${callee.sccMembers.join(", ")}]`,
          e.span,
        );
      }

      const { bound, calleeRetTy, calleeTypeSubst } = bindCallArguments(e, callee, out, ctx);
      if (callee.inlineEligible) {
        return lowerBoundedInlineCall(e, callee, bound, calleeRetTy, calleeTypeSubst, out, ctx);
      }
      return lowerModularOrSelfCall(e, callee, bound, calleeRetTy, calleeTypeSubst, out, ctx);
    }

    case "trait_method":
      return lowerOpaqueTraitMethodCall(e, resolved, out, ctx);

    case "fns":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持类型集联合多目标分派调用", e.span);

    case "indirect":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持闭包或函数值间接调用", e.span);
  }
}
