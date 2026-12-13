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
  buildStructFieldUpdate,
  defaultDummyExpr,
  enumVariantAdtIds,
  lowerTypeToVir,
  optionAdtIds,
  registerOptionAdt,
  structAdtIds,
  typeContainsInvariantStruct,
} from "./adt.ts";
import { MAX_INLINE_DEPTH, type ModuleFnEntry } from "./call_graph.ts";
import {
  type FnLowerCtx,
  type LocalVarEntry,
  coerceExprToType,
  declareLocal,
  effectiveSelfType,
  exprResultType,
  freshTmp,
  lookupLocal,
  makeGoal,
  makeLexLtExpr,
} from "./vir_ctx.ts";
import {
  type VirEnumType,
  type VirExpr,
  type VirIntType,
  type VirStmt,
  type VirStructType,
  type VirType,
  virExprTy,
} from "./vir.ts";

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
): void {
  if (place.fieldPath.length === 0) {
    out.push({
      kind: "assign",
      target: place.root.virName,
      value: coerceExprToType(newValue, place.root.ty, span),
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
// 2. 封闭 char 纯标量内建方法表（R02 §1.3 第 9 条，未入表内建一律失败关闭）
// ============================================================================

function charToU32Expr(ch: VirExpr): VirExpr {
  const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };
  return { kind: "cast", operand: ch, fromTy: { kind: "char" }, toTy: u32Ty, ty: u32Ty };
}

function u32Const(n: number): VirExpr {
  return { kind: "int_lit", value: BigInt(n), ty: { kind: "int", signed: false, bits: 32 } };
}

function u32Bin(op: "==" | "<=" | "<" | ">=" | ">", l: VirExpr, r: VirExpr): VirExpr {
  return { kind: "binary", op, left: l, right: r, ty: { kind: "bool" } };
}

function lowerBuiltinCall(e: CallExpr, label: string, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };

  if (label === "char.from_u32") {
    if (e.args.length !== 1) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "char.from_u32 期望 1 个 u32 实参", e.span);
    }
    const rawArg = ctx.ops.lowerExpr(e.args[0]!.value, out, ctx);
    const v = coerceExprToType(rawArg, u32Ty, e.args[0]!.span);
    const optTy = registerOptionAdt({ kind: "char" }, ctx.adtState);
    const ids = optionAdtIds({ kind: "char" });
    const loRange = u32Bin("<=", v, u32Const(0xd7ff));
    const hiRange: VirExpr = {
      kind: "binary",
      op: "&&",
      left: u32Bin("<=", u32Const(0xe000), v),
      right: u32Bin("<=", v, u32Const(0x10ffff)),
      ty: { kind: "bool" },
    };
    const valid: VirExpr = { kind: "binary", op: "||", left: loRange, right: hiRange, ty: { kind: "bool" } };
    const asChar: VirExpr = { kind: "cast", operand: v, fromTy: u32Ty, toTy: { kind: "char" }, ty: { kind: "char" } };
    const someExpr: VirExpr = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [asChar], ty: optTy };
    const noneExpr: VirExpr = { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy };
    return { kind: "ite", cond: valid, thenExpr: someExpr, elseExpr: noneExpr, ty: optTy };
  }

  if (e.callee.kind === "FieldExpr" && label.startsWith("char.")) {
    const methodName = label.slice("char.".length);
    const recvVal = ctx.ops.lowerExpr(e.callee.target, out, ctx);
    if (virExprTy(recvVal).kind !== "char") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内建方法 \`${label}\` 接收者非 char`, e.span);
    }
    const u = charToU32Expr(recvVal);

    if (methodName === "len_utf8" && e.args.length === 0) {
      const isizeTy: VirIntType = { kind: "int", signed: true, bits: ctx.targetBits, isPlatform: true };
      const lit = (n: bigint): VirExpr => ({ kind: "int_lit", value: n, ty: isizeTy });
      return {
        kind: "ite",
        cond: u32Bin("<=", u, u32Const(0x7f)),
        thenExpr: lit(1n),
        elseExpr: {
          kind: "ite",
          cond: u32Bin("<=", u, u32Const(0x7ff)),
          thenExpr: lit(2n),
          elseExpr: {
            kind: "ite",
            cond: u32Bin("<=", u, u32Const(0xffff)),
            thenExpr: lit(3n),
            elseExpr: lit(4n),
            ty: isizeTy,
          },
          ty: isizeTy,
        },
        ty: isizeTy,
      };
    }

    if (methodName === "is_ascii" && e.args.length === 0) {
      return u32Bin("<=", u, u32Const(0x7f));
    }

    if (methodName === "is_ascii_digit" && e.args.length === 0) {
      return {
        kind: "binary",
        op: "&&",
        left: u32Bin("<=", u32Const(0x30), u),
        right: u32Bin("<=", u, u32Const(0x39)),
        ty: { kind: "bool" },
      };
    }

    if (methodName === "is_ascii_alphabetic" && e.args.length === 0) {
      const upper: VirExpr = {
        kind: "binary",
        op: "&&",
        left: u32Bin("<=", u32Const(0x41), u),
        right: u32Bin("<=", u, u32Const(0x5a)),
        ty: { kind: "bool" },
      };
      const lower: VirExpr = {
        kind: "binary",
        op: "&&",
        left: u32Bin("<=", u32Const(0x61), u),
        right: u32Bin("<=", u, u32Const(0x7a)),
        ty: { kind: "bool" },
      };
      return { kind: "binary", op: "||", left: upper, right: lower, ty: { kind: "bool" } };
    }

    if (methodName === "is_ascii_whitespace" && e.args.length === 0) {
      // 严格按 R02 §1.3 第 9 条：{0x09, 0x0A, 0x0C, 0x0D, 0x20}，不含 0x0B
      const codes = [0x09, 0x0a, 0x0c, 0x0d, 0x20];
      let acc: VirExpr = u32Bin("==", u, u32Const(codes[0]!));
      for (let i = 1; i < codes.length; i += 1) {
        acc = {
          kind: "binary",
          op: "||",
          left: acc,
          right: u32Bin("==", u, u32Const(codes[i]!)),
          ty: { kind: "bool" },
        };
      }
      return acc;
    }
  }

  throw new FvLowerError(
    "FV_UNSUPPORTED_CONSTRUCT",
    `FVM-3a 暂不支持内建方法 \`${label}\`（切片/数组与 P-42 原语留待 FVM-3b）`,
    e.span,
  );
}

// ============================================================================
// 3. 实参对齐（接收者 + 位置/具名实参 + 缺省默认实参，保持源码从左到右求值顺序）
// ============================================================================

interface BoundCallArg {
  readonly param: Param;
  readonly paramTy: VirType;
  readonly value: VirExpr;
  readonly preSnap: VirExpr;
  readonly mutPlace: MutPlaceTarget | null;
}

function bindCallArguments(
  e: CallExpr,
  callee: ModuleFnEntry,
  out: VirStmt[],
  ctx: FnLowerCtx,
): { readonly bound: readonly BoundCallArg[]; readonly calleeRetTy: VirType } {
  const fn = callee.declFn;
  if (fn.typeParams.length > 0) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持调用泛型函数 \`${callee.displayName}\``, e.span);
  }
  if (fn.variadic !== null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持变参函数 \`${callee.displayName}\``, e.span);
  }
  if (fn.isAsync || fn.isIter) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持 async/iter 函数 \`${callee.displayName}\``, e.span);
  }
  if (fn.ret !== null && fn.ret.error !== null) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持错误返回类型调用 \`${callee.displayName}\``, e.span);
  }

  const calleeRetTy: VirType =
    fn.ret !== null ? lowerTypeToVir(fn.ret.type, ctx.adtState, fn.ret.span, callee.selfType) : { kind: "unit" };

  const paramTypes: VirType[] = fn.params.map((p) => {
    const rawT: TypeExpr | null = p.isSelf ? callee.selfType : p.type;
    if (rawT === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法确定被调方 \`${callee.displayName}\` 形参 \`${p.name}\` 类型`, p.span);
    }
    return lowerTypeToVir(rawT, ctx.adtState, p.span, callee.selfType);
  });

  const hasReceiver = fn.params.length > 0 && fn.params[0]!.isSelf;
  const slots: (BoundCallArg | undefined)[] = new Array(fn.params.length).fill(undefined);

  // 1. 若为实例方法，最先求值接收者（R01 §2.4）
  if (hasReceiver) {
    if (e.callee.kind !== "FieldExpr") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `方法 \`${callee.displayName}\` 缺少接收者表达式`, e.span);
    }
    const selfParam = fn.params[0]!;
    const selfTy = paramTypes[0]!;
    const recvVal = coerceExprToType(ctx.ops.lowerExpr(e.callee.target, out, ctx), selfTy, e.callee.target.span);
    const preTmp = freshTmp(ctx, "pre_self");
    out.push({ kind: "decl", name: preTmp, ty: selfTy, init: recvVal, span: e.callee.target.span });
    const mutPlace = selfParam.mode === "mut" ? extractMutPlace(e.callee.target, ctx, e.callee.target.span) : null;
    slots[0] = {
      param: selfParam,
      paramTy: selfTy,
      value: recvVal,
      preSnap: { kind: "var", name: preTmp, ty: selfTy },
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
    const val = coerceExprToType(ctx.ops.lowerExpr(arg.value, out, ctx), pTy, arg.span);
    const preTmp = freshTmp(ctx, `pre_${param.name}`);
    out.push({ kind: "decl", name: preTmp, ty: pTy, init: val, span: arg.span });
    const mutPlace = param.mode === "mut" ? extractMutPlace(arg.value, ctx, arg.span) : null;
    slots[targetIdx] = {
      param,
      paramTy: pTy,
      value: val,
      preSnap: { kind: "var", name: preTmp, ty: pTy },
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
    ctx.specSelfTypeOverride = callee.selfType;
    let defVal: VirExpr;
    try {
      defVal = coerceExprToType(ctx.ops.lowerExpr(param.default, out, ctx), pTy, param.default.span);
    } finally {
      ctx.specSelfTypeOverride = savedSelf;
    }
    const preTmp = freshTmp(ctx, `pre_${param.name}`);
    out.push({ kind: "decl", name: preTmp, ty: pTy, init: defVal, span: e.span });
    slots[i] = {
      param,
      paramTy: pTy,
      value: defVal,
      preSnap: { kind: "var", name: preTmp, ty: pTy },
      mutPlace: null,
    };
  }

  return { bound: slots as BoundCallArg[], calleeRetTy };
}

// ============================================================================
// 4. 私有非递归无契约助手有界内联（MVP-Q8 / MM10 / 第 0 步补充 2）
// ============================================================================

function lowerBoundedInlineCall(
  e: CallExpr,
  callee: ModuleFnEntry,
  bound: readonly BoundCallArg[],
  calleeRetTy: VirType,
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

  // 在独立作用域中绑定被调方形参（不泄露调用方局部名，同时保留模块级常量与类型索引）
  const savedScopes = ctx.scopes.splice(0, ctx.scopes.length);
  const savedActiveSelf = ctx.activeSelfType;
  const calleeScope = new Map<string, LocalVarEntry>();
  ctx.scopes.push(calleeScope);
  ctx.activeSelfType = callee.selfType;
  ctx.inlineStack.push(callee.fnKey);
  ctx.inlineRetTyStack.push(calleeRetTy);

  const inlinedBody: VirStmt[] = [];
  const mutParamLocals: { readonly place: MutPlaceTarget; readonly local: LocalVarEntry }[] = [];

  try {
    for (const arg of bound) {
      const loc = declareLocal(ctx, arg.param.name, arg.paramTy, arg.param.mode === "mut");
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
      inlinedBody.push({
        kind: "return",
        value: coerceExprToType(tail, calleeRetTy, body.span),
        span: body.span,
      });
    }
  } finally {
    ctx.inlineRetTyStack.pop();
    ctx.inlineStack.pop();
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
    writeBackMutPlace(m.place, { kind: "var", name: m.local.virName, ty: m.local.ty }, e.span, out);
  }

  return retVar !== null ? { kind: "var", name: retVar, ty: calleeRetTy } : { kind: "bool_lit", value: true };
}

// ============================================================================
// 5. 自递归与模块化调用摘要（含跨档 AST 契约重译、S3 写回与跨档组合 TCB）
// ============================================================================

function lowerModularOrSelfCall(
  e: CallExpr,
  callee: ModuleFnEntry,
  bound: readonly BoundCallArg[],
  calleeRetTy: VirType,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  const isSelfCall = callee.fnKey === ctx.fnKey;

  // 1. 模块内 pub 调用点 struct_invariant 校验（Site 4，封堵中途写坏不变式调同模块 pub fn）
  if (
    callee.moduleKey === ctx.moduleKey &&
    callee.isPubInvariantBoundary &&
    ctx.level !== "panic_free"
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
      );
    }
  }

  const preSubst = new Map<string, VirExpr>();
  for (const arg of bound) {
    preSubst.set(arg.param.name, arg.preSnap);
  }

  // 2. 拆分被调方有效契约（requires / ensures，按调用方当前编码实时从 Core AST 降级，闭环 MVP-Q2）
  const rawReqs: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
  const rawEnss: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
  for (const c of callee.effectiveContracts) {
    if (c.kind === "RequiresClause") {
      if (c.elseExpr !== null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持被调方 \`${callee.displayName}\` 带 else 的 requires`, c.span);
      }
      rawReqs.push({ expr: c.expr, span: c.span });
    } else {
      rawEnss.push({ expr: c.expr, span: c.span });
    }
  }

  for (let i = 0; i < rawReqs.length; i += 1) {
    const req = rawReqs[i]!;
    const reqExpr = ctx.ops.lowerSpecExprWithSubst(
      req.expr,
      preSubst,
      null,
      false,
      null,
      ctx,
      null,
      callee.selfType,
    );
    out.push({
      kind: "assert",
      goal: makeGoal(
        ctx,
        "callee_requires",
        e.span,
        `${isSelfCall ? "自递归" : "调用"}前置 requires #${i + 1} (${callee.displayName})`,
        reqExpr,
      ),
    });
  }

  // 3. 自递归 full 档停机度量检验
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
      const decExpr = ctx.ops.lowerSpecExprWithSubst(
        ctx.rawDecreases[i]!,
        preSubst,
        null,
        false,
        null,
        ctx,
        null,
        callee.selfType,
      );
      callDecs.push(decExpr);
      const nonneg: VirExpr = {
        kind: "binary",
        op: "<=",
        left: { kind: "math_int", value: 0n },
        right: decExpr,
        ty: { kind: "bool" },
        mathOnly: true,
      };
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "decreases_nonneg", e.span, `自递归停机度量非负 #${i + 1}`, nonneg),
      });
    }
    const entryDecs: VirExpr[] = ctx.fnDecEntryVars.map((v, i) => ({
      kind: "var",
      name: v,
      ty: virExprTy(callDecs[i]!),
    }));
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "decreases_strict", e.span, `自递归停机度量严格递减 (${ctx.fnName})`, makeLexLtExpr(callDecs, entryDecs)),
    });
  }

  // 4. Havoc 返回值与全部 mut 实参（含 mut self 与嵌套字段路径），自动入 loop_cut Modifies（闭环 S3）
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

  for (const arg of bound) {
    if (arg.mutPlace === null) continue;
    if (arg.mutPlace.fieldPath.length === 0) {
      havocTargets.push({ name: arg.mutPlace.root.virName, ty: arg.mutPlace.root.ty });
      postMutExprs.set(arg.param.name, { kind: "var", name: arg.mutPlace.root.virName, ty: arg.paramTy });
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
      postMutExprs.set(arg.param.name, { kind: "var", name: postTmp, ty: arg.paramTy });
      nestedWriteBacks.push({ place: arg.mutPlace, postVar: postTmp, ty: arg.paramTy });
    }
  }

  if (havocTargets.length > 0) {
    out.push({ kind: "havoc", targets: havocTargets, span: e.span });
  }
  for (const wb of nestedWriteBacks) {
    writeBackMutPlace(wb.place, { kind: "var", name: wb.postVar, ty: wb.ty }, e.span, out);
  }

  // 5. 注入后置假设 assume(callee.ensures) 与 pub 输出不变式 + 跨档组合 TCB 记账（MM4 / 补充 3）
  const postSubst = new Map<string, VirExpr>(preSubst);
  const oldSubst = new Map<string, VirExpr>(preSubst);
  for (const [pName, postExpr] of postMutExprs.entries()) {
    postSubst.set(pName, postExpr);
  }

  if (isSelfCall) {
    // 自递归仅在同次正在验证自身 ensures 时注入归纳假设
    if ((ctx.level === "contracts" || ctx.level === "full") && rawEnss.length > 0) {
      for (const ens of rawEnss) {
        const ensExpr = ctx.ops.lowerSpecExprWithSubst(
          ens.expr,
          postSubst,
          oldSubst,
          true,
          retTmp,
          ctx,
          null,
          callee.selfType,
        );
        out.push({ kind: "assume", expr: ensExpr, span: e.span });
      }
    }
    return retTmp !== null ? { kind: "var", name: retTmp, ty: calleeRetTy } : { kind: "bool_lit", value: true };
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

  for (const ens of rawEnss) {
    const ensExpr = ctx.ops.lowerSpecExprWithSubst(
      ens.expr,
      postSubst,
      oldSubst,
      true,
      retTmp,
      ctx,
      null,
      callee.selfType,
      calleeRetTy,
    );
    out.push({ kind: "assume", expr: ensExpr, span: e.span });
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

  return retTmp !== null ? { kind: "var", name: retTmp, ty: calleeRetTy } : { kind: "bool_lit", value: true };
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
      return lowerBuiltinCall(e, resolved.label, out, ctx);

    case "fn": {
      if (ctx.inSpecExpr) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持在规约表达式中调用用户函数", e.span);
      }
      if (e.typeArgs !== undefined && e.typeArgs.length > 0) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持显式泛型函数调用", e.span);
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

      const { bound, calleeRetTy } = bindCallArguments(e, callee, out, ctx);
      if (callee.inlineEligible) {
        return lowerBoundedInlineCall(e, callee, bound, calleeRetTy, out, ctx);
      }
      return lowerModularOrSelfCall(e, callee, bound, calleeRetTy, out, ctx);
    }

    case "trait_method":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-3a 暂不支持泛型 Trait 约束或 dyn 动态分发方法调用 \`${resolved.fn.name}\`（留待 FVM-3b / Phase 2）`,
        e.span,
      );

    case "fns":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持类型集联合多目标分派调用", e.span);

    case "indirect":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持闭包或函数值间接调用", e.span);
  }
}
