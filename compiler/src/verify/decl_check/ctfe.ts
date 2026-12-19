// decl_check/ctfe.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import {
  type Block,
  type ConstBlockExpr,
  type ConstDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  lastTypeArgs,
  NON_CHILD_KEYS,
  typeChildren,
} from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { BUILTIN_CONST_EXPR_MAP } from "../../sema/builtins.ts";
import { displayName, identName, nomName, unameOfKey } from "../../sema/type_names.ts";
import { trivialCopyType, isViewType } from "../../sema/predicates.ts";
import { evalConstTypeQuery, evalLayout, evalTypeId, UnresolvedConstArgError } from "../../sema/type_id.ts";
import {
  evalConstBlock,
  evalConstExpr,
  fitConstIntVal,
  resolveConstHostAlias,
  sameConstSourceFile,
  wrapConstInt as wrapConstIntNeutral,
  type ConstEvalEnv,
  type ConstEvalErr,
  type ConstIntErr,
} from "../../sema/const_eval.ts";
import { evalBuiltinConstVal, isBuiltinConstMethod } from "../../sema/const_eval_builtins.ts";
import { E0344, E0342, E0343, E0346, E0355 } from "./codes.ts";
import { AUTO_MARKER_TRAITS } from "../../sema/builtins.ts";
import { aliasBoundTargetsOf } from "../../sema/bound_alias.ts";
import {
  computeImplId,
  concreteAssocProjDeclSegs,
  concreteAssocProjHostName,
  expandAliasWithMap,
  intLitValue,
  isAbstractAssocProj,
  pickMatchingImplDecl,
  resolveImplTargetType,
  substTypeParamsStatic,
} from "../../sema/type_subst.ts";
import { SCALARS, INT_RANGES, scalarOf, FLOATS, ISIZE, typeHeadName, errorNamesOf } from "./type_utils.ts";
import { implIdOf } from "../../sema/impl_pat.ts";
import { isAutoDeriveBlocked } from "../../sema/impl_providers.ts";
import { pickProvider, resolveAssocChain, resolveStaticAssocConst } from "./decl_index.ts";
import {
  expandTypeAlias,
  type ConstVal,
  commitConstVal,
  diag,
  effect,
  errReportedAt,
  resolveTypeHost,
  scalarOfResolved,
  hostNameOf,
  uOf,
  type DeclCheckCtx,
} from "./context.ts";

/** 递归判定类型是否包含当前泛型上下文中未实例化的类型形参（泛型 const fn 定义处据此推迟可提升性检查到具体实例化点） */
export const typeContainsTypeParam = (dc: DeclCheckCtx, t0: TypeExpr | null, extraTps?: ReadonlySet<string>): boolean => {
  const t = expandTypeAlias(dc, t0);
  if (t === null) return false;
  if (t.kind === "TypeName") {
    if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
      const n = t.path[0]!;
      if (dc.state.ctx.typeParams.has(n) || (extraTps !== undefined && extraTps.has(n))) return true;
    }
    return t.segArgs.some((sa) => sa.some((a) => typeContainsTypeParam(dc, a, extraTps)));
  }
  return typeChildren(t).some((ch) => typeContainsTypeParam(dc, ch, extraTps));
};

/**
 * S3-Spin-3 编译期可回填/可提升类型判定（R01 §1.4、R19 §3.2）：
 * 唯一真值公式 `(TrivialCopy ∧ ¬IsView) ∨ literal`，递归覆盖可空 `T?`、定长数组、元组、纯值结构体与枚举；
 * 显式排除视图类型 `str`、`[]T`、`mut []T`、堆/托管/句柄类型 `String`、`Vec<T>`、`heap T`、`gc T` 等。
 */
export const isLiftableConstType = (
  dc: DeclCheckCtx,
  t0: TypeExpr | null,
  seen: ReadonlySet<string> = new Set(),
): boolean => {
  const t = expandTypeAlias(dc, t0);
  if (t === null) return false;
  if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
    const n = t.path[0]!;
    if (n === "literal") return true;
    if (n === "str" || n === "String" || n === "void" || n === "never") return false;
    if (SCALARS.has(n)) return true;
  }
  if (isViewType(dc.in.predIx, t) === "yes") return false;
  if (trivialCopyType(dc.in.predIx, t) === "yes") return true;
  // 处理嵌套 literal 字段/元素（例如 `(literal, i64)`、`[2]literal`、`literal?`、含 literal 字段的纯值 struct/enum）
  if (t.kind === "TypeArray") return isLiftableConstType(dc, t.elem, seen);
  if (t.kind === "TypeTuple") return t.items.every((it) => isLiftableConstType(dc, it, seen));
  if (t.kind === "TypeNullable") return isLiftableConstType(dc, t.inner, seen);
  if (t.kind === "TypeName") {
    const k = nomName(t);
    if (seen.has(k)) return false;
    const nextSeen = new Set(seen);
    nextSeen.add(k);
    const st = dc.in.idx.structs.get(k);
    if (st !== undefined) {
      const fds = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
      const args = t.segArgs.flat();
      return fds.every((fd) =>
        isLiftableConstType(dc, args.length > 0 ? substTypeParamsStatic(fd.type, st.typeParams, args) : fd.type, nextSeen),
      );
    }
    const en = dc.in.idx.onlyEnums.get(k);
    if (en !== undefined) {
      const args = t.segArgs.flat();
      return en.variants.every((v) => {
        if (v.tuplePayload !== null) {
          return v.tuplePayload.every((pt) =>
            isLiftableConstType(dc, args.length > 0 ? substTypeParamsStatic(pt, en.typeParams, args) : pt, nextSeen),
          );
        }
        if (v.recordPayload !== null) {
          return v.recordPayload.every((fd) =>
            isLiftableConstType(dc, args.length > 0 ? substTypeParamsStatic(fd.type, en.typeParams, args) : fd.type, nextSeen),
          );
        }
        return true;
      });
    }
  }
  return false;
};

export const isValidConstType = isLiftableConstType;

export const wrapConstInt = (v: bigint, ty: string, ptrBytes: 4 | 8 = 8): bigint =>
  wrapConstIntNeutral(v, ty, ptrBytes);

const emitConstIntErr = (dc: DeclCheckCtx, err: ConstIntErr, emitDiag: boolean): null => {
  if (!emitDiag) return null;
  switch (err.errKind) {
    case "overflow":
      diag(
        dc,
        E0344,
        `编译期常量求值整数溢出：\`${err.detail?.v}\` 超出 \`${err.detail?.ty}\` 表示范围 [${err.detail?.lo}, ${err.detail?.hi}]`,
        err.span,
      );
      break;
    case "div_by_zero":
      diag(dc, E0344, `编译期常量整数除零错误`, err.span);
      break;
    case "mod_by_zero":
      diag(dc, E0344, `编译期常量整数取模除零错误`, err.span);
      break;
    case "mod_min_neg1":
      diag(dc, E0344, `编译期常量求值整数溢出：\`${err.detail?.ty}.MIN % -1\``, err.span);
      break;
    case "shift_out_of_range":
      diag(
        dc,
        E0344,
        `编译期常量移位位数 \`${err.detail?.v}\` 超出 \`${err.detail?.ty}\` 位宽范围 [0, ${err.detail?.bitWidth})`,
        err.span,
      );
      break;
    default:
      break;
  }
  return null;
};

const emitConstEvalErr = (
  dc: DeclCheckCtx,
  err: ConstEvalErr,
  emitDiag: boolean,
  forceE0355 = false,
  deferUnresolvedFieldToTypeCheck = false,
): null => {
  if (!emitDiag) return null;
  if (err.errKind === "cycle") {
    const key = err.detail?.key ?? err.message;
    if (!dc.ledger.reportedConstCycles.has(key)) {
      effect(() => {
        dc.ledger.reportedConstCycles.add(key);
        diag(dc, E0342, err.message, err.detail?.declSpan ?? err.span);
      });
    }
    return null;
  }
  if (err.errKind === "unresolved_query" && !err.isInsideConstFnOrBlock && !forceE0355) {
    // 非 const fn / const {} 直接常量里的 TypeQueryExpr 合法性交由 checkRulesAt 统一报 E0340（不抢报 E0344 遮盖 E0340）
    return null;
  }
  if (err.errKind === "unresolved_field" && deferUnresolvedFieldToTypeCheck && !err.isInsideConstFnOrBlock && !forceE0355) {
    // 非 const fn / const {} 的 ConstDecl 初值里访问不存在/私有字段或关联常量，交由 checkTopDecls 统一报 E0339（避免 K05 等叠报 E0344）
    return null;
  }
  const useE0355 =
    forceE0355 ||
    err.isInsideConstFnOrBlock ||
    err.errKind === "step_limit" ||
    err.errKind === "depth_limit" ||
    err.errKind === "invariant_failed" ||
    err.errKind === "contract_violation" ||
    err.errKind === "bodyless_const_fn" ||
    err.errKind === "non_liftable" ||
    err.errKind === "return_in_const_block" ||
    err.errKind === "index_out_of_bounds";
  if (!errReportedAt(dc, err.span)) {
    diag(dc, useE0355 ? E0355 : E0344, err.message, err.span);
  }
  return null;
};

export const fitConstInt = (
  dc: DeclCheckCtx,
  v: bigint,
  ty: string | null,
  span: SourceSpan,
  emitDiag: boolean,
): ConstVal | null => {
  const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  const effTy = ty !== null && ty in INT_RANGES ? ty : null;
  const res = fitConstIntVal(v, effTy, span, pb);
  if (res.kind === "err") return emitConstIntErr(dc, res, emitDiag);
  return { kind: "int", v: res.v, ty };
};

export const evalBuiltinConst = (host: string, name: string, ptrBytes: 4 | 8 = 8): ConstVal | null => {
  void BUILTIN_CONST_EXPR_MAP;
  return evalBuiltinConstVal(host, name, ptrBytes);
};

function makeDeclConstEvalEnv(
  dc: DeclCheckCtx,
  visiting: ReadonlySet<string>,
  constParams: ReadonlyMap<string, TypeExpr>,
  inConstFnOrBlock = false,
): ConstEvalEnv {
  const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  // 把已成功的非空常量缓存透传给统一引擎（单次 check 局部缓存，零模块状态）
  const okCache = new Map<string, ConstVal>();
  for (const [k, v] of dc.cache.constValCache) {
    if (v !== null) okCache.set(k, v);
  }
  return {
    targetPtrBytes: pb,
    typeAliases: dc.in.idx.typeAliases,
    constCache: okCache,
    initialVisitingConsts: visiting,
    inConstFnOrBlock,
    resolveConstParam: (name) => {
      const cpTy = constParams.get(name);
      if (cpTy === undefined) return null;
      return { kind: "abstract", ty: scalarOfResolved(dc, cpTy) };
    },
    lookupTopConst: (declKey, bareName, refSpan) => {
      const key = declKey !== undefined ? unameOfKey(declKey) : bareName;
      const pubDecl = dc.in.idx.constDecls.get(key);
      if (pubDecl !== undefined) return { cycleKey: key, decl: pubDecl };
      // 设计卡 FC-R2-8：.jn 私有常量仅允许由同一源文件中的 AST 表达式引用（含 const fn / 嵌套 const {} / 私有 invariant）
      const privDecl =
        (declKey !== undefined ? dc.in.idx.constPrivateConsts.get(declKey) : undefined) ??
        dc.in.idx.constPrivateConsts.get(key);
      if (privDecl !== undefined && sameConstSourceFile(refSpan, privDecl.span)) {
        return { cycleKey: declKey ?? key, decl: privDecl };
      }
      return null;
    },
    resolveHostName: (target) => {
      const hostRaw =
        hostNameOf(dc, target) ??
        (target.kind === "FieldExpr" && target.declKey !== undefined ? unameOfKey(target.declKey) : null);
      if (hostRaw === null) return null;
      return resolveConstHostAlias(hostRaw, dc.in.idx.typeAliases);
    },
    lookupAssocConst: (target, memberName, refSpan) => {
      const hostRaw =
        hostNameOf(dc, target) ??
        (target.kind === "FieldExpr" && target.declKey !== undefined ? unameOfKey(target.declKey) : null);
      if (hostRaw === null) return null;
      const resolvedHost = resolveTypeHost(dc, hostRaw);
      const hit = resolveStaticAssocConst(dc.in.idx, resolvedHost, memberName);
      if (hit.kind === "impl") {
        return { cycleKey: `${implIdOf(hit.entity)}#${memberName}`, decl: hit.decl };
      }
      if (hit.kind === "struct_body") {
        return { cycleKey: `${resolvedHost.host}.${memberName}`, decl: hit.decl };
      }
      if (resolvedHost.exactType === null && resolvedHost.genericAlias === null) {
        const host = resolveConstHostAlias(hostRaw, dc.in.idx.typeAliases);
        const assocKey = `${host}.${memberName}`;
        const d = dc.in.idx.constPrivateConsts.get(assocKey);
        if (d !== undefined && sameConstSourceFile(refSpan, d.span)) {
          return { cycleKey: assocKey, decl: d };
        }
      }
      return null;
    },
    lookupConstFn: (declKey, bareName) => {
      const key = declKey !== undefined ? unameOfKey(declKey) : bareName;
      const bodyFn =
        dc.in.idx.constFnBodies.get(key) ??
        (declKey !== undefined ? dc.in.idx.constFnBodies.get(declKey) : undefined);
      if (bodyFn !== undefined) {
        return { cycleKey: `fn:${key}`, decl: bodyFn, isConst: true };
      }
      const sigFn = dc.in.idx.fns.get(key);
      if (sigFn !== undefined) {
        return { cycleKey: `fn:${key}`, decl: sigFn, isConst: sigFn.isConst === true };
      }
      return null;
    },
    lookupConstMethod: (hostKey, methodName, hostType) => {
      const effHost = resolveConstHostAlias(hostKey, dc.in.idx.typeAliases);
      const uHost = unameOfKey(effHost);
      const implList = dc.in.idx.implConstMethods.get(methodName) ?? [];
      if (hostType !== null && hostType !== undefined) {
        const exactTy = expandAliasWithMap(hostType, dc.in.idx.typeAliases);
        const matched = pickMatchingImplDecl(implList, exactTy, {
          typeAliases: dc.in.idx.typeAliases,
          targetPtrBytes: pb,
          evalConstInt: dc.in.idx.typeQueryContext.evalConstInt,
          strictMatch: true,
        });
        if (matched !== undefined) {
          return {
            cycleKey: `method:${matched.hostKey}#${methodName}@${matched.impl.span.startLine}`,
            decl: matched.fn,
            isConst: true,
            hostKey: matched.hostKey,
            implTypeParams: matched.impl.typeParams,
          };
        }
        const provHit = pickProvider(dc.in.idx, { kind: "member", name: methodName }, exactTy);
        if (provHit !== null) {
          const ent = provHit.prov.entity;
          return {
            cycleKey: `method:${implIdOf(ent)}#${methodName}`,
            decl: provHit.prov.fn,
            isConst: ent.trait === null && provHit.prov.fn.isConst === true,
            hostKey: uHost,
            implTypeParams: ent.trait === null ? ent.decl.typeParams : undefined,
          };
        }
        const isInstantiated = exactTy.kind !== "TypeName" || lastTypeArgs(exactTy).length > 0;
        if (isInstantiated) return null;
      }
      if (implList.length > 0) {
        const hostEntries = implList.filter((x) => x.hostKey === uHost || x.hostKey === effHost);
        const bodyDecls = new Set(
          hostEntries.map((x) =>
            computeImplId(x.impl, {
              typeAliases: dc.in.idx.typeAliases,
              boundAliasCtx: dc.in.idx.boundAliasCtx,
              targetPtrBytes: pb,
              evalConstInt: dc.in.idx.typeQueryContext.evalConstInt,
            }),
          ),
        );
        if (bodyDecls.size > 1) return null;
        if (hostEntries.length >= 1) {
          const hit = hostEntries[0]!;
          return {
            cycleKey: `method:${hit.hostKey}#${methodName}@${hit.impl.span.startLine}`,
            decl: hit.fn,
            isConst: true,
            hostKey: hit.hostKey,
            implTypeParams: hit.impl.typeParams,
          };
        }
      }
      const mk = `${uHost}.${methodName}`;
      const bodyM = dc.in.idx.constMethodBodies.get(mk) ?? dc.in.idx.constMethodBodies.get(`${effHost}.${methodName}`);
      if (bodyM !== undefined) {
        const implDecl = dc.in.idx.constMethodImpls.get(mk) ?? dc.in.idx.constMethodImpls.get(`${effHost}.${methodName}`);
        return {
          cycleKey: `method:${mk}`,
          decl: bodyM,
          isConst: true,
          hostKey: uHost,
          implTypeParams: implDecl?.typeParams,
        };
      }
      const sigM = dc.in.idx.methods.get(mk);
      if (sigM !== undefined) {
        const implDecl = dc.in.idx.methodImpls.get(mk);
        if (implDecl !== undefined && implDecl.forType !== null) {
          return { cycleKey: `method:${mk}`, decl: sigM, isConst: false, hostKey: uHost };
        }
        return {
          cycleKey: `method:${mk}`,
          decl: sigM,
          isConst: sigM.isConst === true,
          hostKey: uHost,
          implTypeParams: implDecl?.typeParams,
        };
      }
      return null;
    },
    hasExplicitEq: (typeKey) => {
      const eff = resolveConstHostAlias(typeKey, dc.in.idx.typeAliases);
      const u = unameOfKey(eff);
      return (
        dc.in.idx.explicitEq.has(u) ||
        dc.in.idx.explicitEq.has(eff) ||
        isAutoDeriveBlocked(dc.in.idx.providerTable, eff, "Eq") ||
        isAutoDeriveBlocked(dc.in.idx.providerTable, u, "Eq")
      );
    },
    lookupStruct: (typeKey) => {
      const eff = resolveConstHostAlias(typeKey, dc.in.idx.typeAliases);
      const u = unameOfKey(eff);
      const decl = dc.in.idx.structs.get(u) ?? dc.in.idx.constPrivateStructs.get(u);
      if (decl === undefined) return null;
      const invariants =
        dc.in.idx.mergedStructInvariants.get(u) ??
        decl.members.flatMap((m) =>
          m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : [],
        );
      return { typeKey: u, decl, invariants };
    },
    lookupEnum: (typeKey) => {
      const eff = resolveConstHostAlias(typeKey, dc.in.idx.typeAliases);
      const u = unameOfKey(eff);
      return dc.in.idx.onlyEnums.get(u) ?? dc.in.idx.constPrivateEnums.get(u) ?? null;
    },
    evalTypeQuery: (tq, typeSubst) => {
      let targetTy = tq.targetType;
      if (typeSubst.size > 0) {
        const tps = [...typeSubst.keys()].map((name) => ({ kind: "TypeParam" as const, name, bounds: null, span: tq.span }));
        targetTy = substTypeParamsStatic(targetTy, tps, [...typeSubst.values()], undefined, { substConstArgs: true });
      }
      const tpNames = new Set(constParams.keys());
      if (tq.op === "typeid") {
        if (isViewType(dc.in.predIx, targetTy) === "yes") return null;
        try {
          const r = evalTypeId(targetTy, dc.in.idx.typeQueryContext);
          return { kind: "int", v: r.id, ty: "u64" };
        } catch (err) {
          if (err instanceof UnresolvedConstArgError) return null;
          throw err;
        }
      }
      const layout = evalLayout(targetTy, dc.in.idx.typeQueryContext, tpNames);
      if (layout === null) return null;
      return { kind: "int", v: BigInt(tq.op === "sizeof" ? layout.size : layout.align), ty: "usize" };
    },
  };
}

export function evalConstDecl(
  dc: DeclCheckCtx,
  key: string,
  decl: ConstDecl,
  visiting: Set<string>,
  emitDiag: boolean,
): ConstVal | null {
  if (dc.cache.constValCache.has(key)) return dc.cache.constValCache.get(key)!;
  if (visiting.has(key)) {
    if (emitDiag && !dc.ledger.reportedConstCycles.has(key)) {
      effect(() => {
        dc.ledger.reportedConstCycles.add(key);
        diag(dc, E0342, `编译期常量 \`const ${key}\` 的初始化依赖图存在循环引用`, decl.span);
      });
    }
    return null;
  }
  const nextVisiting = new Set(visiting);
  nextVisiting.add(key);
  const val = evalConstVal(dc, decl.value, expandTypeAlias(dc, decl.type), nextVisiting, new Map(), emitDiag, true);
  dc.cache.constValCache.set(key, val);
  if (val !== null) {
    commitConstVal(dc, decl, val);
  }
  return val;
}

export function evalConstDeclByKey(
  dc: DeclCheckCtx,
  key: string,
  visiting: Set<string>,
  emitDiag: boolean,
): ConstVal | null {
  if (dc.cache.constValCache.has(key)) return dc.cache.constValCache.get(key)!;
  const decl = dc.in.idx.constDecls.get(key);
  if (decl === undefined) return null;
  return evalConstDecl(dc, key, decl, visiting, emitDiag);
}

export function evalConstVal(
  dc: DeclCheckCtx,
  e: Expr,
  expected: TypeExpr | null,
  visiting: Set<string>,
  constParams: ReadonlyMap<string, TypeExpr>,
  emitDiag: boolean,
  deferUnresolvedFieldToTypeCheck = false,
): ConstVal | null {
  // 对 `typeid<T>()` 保留原 E0344 UnresolvedConstArgError 精确文案与视角
  if (e.kind === "TypeQueryExpr" && e.op === "typeid") {
    if (isViewType(dc.in.predIx, e.targetType) === "yes") return null;
    try {
      const r = evalTypeId(e.targetType, dc.in.idx.typeQueryContext);
      const expScalar = scalarOf(expandTypeAlias(dc, expected));
      const targetTy = expScalar !== null && expScalar in INT_RANGES ? expScalar : "u64";
      return fitConstInt(dc, r.id, targetTy, e.span, emitDiag);
    } catch (err) {
      if (!(err instanceof UnresolvedConstArgError)) throw err;
      if (emitDiag) diag(dc, E0344, `\`typeid<${showType(dc, e.targetType)}>()\` 含无法在编译期求值的常量泛型实参`, e.span);
      return null;
    }
  }
  const env = makeDeclConstEvalEnv(dc, visiting, constParams, false);
  const res = evalConstExpr(e, env, expandTypeAlias(dc, expected));
  if (res.kind === "err") {
    return emitConstEvalErr(dc, res, emitDiag, false, deferUnresolvedFieldToTypeCheck);
  }
  return res.val;
}

/** S3-Spin-3：对 `const { ... }` 块执行统一 ConstEval 求值并提交 `e.constVal`（失败报 E0355） */
export function evalConstBlockForCheck(
  dc: DeclCheckCtx,
  e: ConstBlockExpr,
  expected: TypeExpr | null,
  emitDiag: boolean,
): ConstVal | null {
  const env = makeDeclConstEvalEnv(dc, new Set(), dc.state.ctx.constParams, true);
  const res = evalConstBlock(e.body, env, expandTypeAlias(dc, expected));
  if (res.kind === "err") {
    return emitConstEvalErr(dc, res, emitDiag, true);
  }
  commitConstVal(dc, e, res.val);
  return res.val;
}

/**
 * S3-Spin-3 单一纯粹性检查器（设计卡 FC-5；R19 §3.2 / §3.3）：
 * 统一校验 `const fn` 签名/函数体 与 `const { ... }` 块的纯粹性禁令，违背一律报 `E0355_SPIN_EVAL_ERROR`。
 */
export function checkConstPurity(
  dc: DeclCheckCtx,
  target: FnDecl | ConstBlockExpr,
  mode: "const_fn" | "const_block",
  enclosingTypeParams?: readonly TypeParam[],
): void {
  const report = (msg: string, span: SourceSpan): void => {
    if (!errReportedAt(dc, span)) {
      diag(dc, E0355, msg, span);
    }
  };

  if (mode === "const_fn") {
    const fn = target as FnDecl;
    if (fn.isAsync) report(`\`const fn ${fn.name}\` 不允许与 \`async\` 组合（R19 §3.2）`, fn.span);
    if (fn.isIter) report(`\`const fn ${fn.name}\` 不允许与 \`iter\` 组合（R19 §3.2）`, fn.span);
    if (fn.mask !== null && fn.mask.length > 0) {
      report(`\`const fn ${fn.name}\` 禁止声明效果掩码 \`mask [${fn.mask.join(", ")}]\`（R19 §3.2）`, fn.span);
    }
    if (fn.ret !== null && fn.ret.error !== null) {
      report(`\`const fn ${fn.name}\` 禁止声明可失败返回 \`! E\`（R19 §3.2）`, fn.ret.span);
    }
    if (fn.attrs.some((a) => a.name === "ffi" || a.name === "extern")) {
      report(`\`const fn ${fn.name}\` 禁止标注外部 FFI 属性（R19 §3.2）`, fn.span);
    }
    if (fn.ret !== null) {
      const retTy = expandTypeAlias(dc, fn.ret.type);
      const isVoid = retTy !== null && retTy.kind === "TypeName" && retTy.path.length === 1 && retTy.path[0] === "void";
      const encTps = (enclosingTypeParams ?? []).filter((tp) => !tp.isConst).map((tp) => tp.name);
      const fnTpSet = new Set([
        ...fn.typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name),
        ...encTps,
        ...(encTps.length > 0 ? ["Self"] : []),
      ]);
      if (!isVoid && retTy !== null && !typeContainsTypeParam(dc, retTy, fnTpSet) && !isLiftableConstType(dc, retTy)) {
        report(
          `\`const fn ${fn.name}\` 的返回类型 \`${showType(dc, fn.ret.type)}\` 不在编译期可回填值域 \`(TrivialCopy ∧ ¬IsView) ∨ literal\` 内（R19 §3.2）`,
          fn.ret.type.span,
        );
      }
    }
    if (fn.body === null) return;
  }

  const rootBlock: Block = mode === "const_fn" ? (target as FnDecl).body! : (target as ConstBlockExpr).body;
  const ctxLabel = mode === "const_fn" ? `\`const fn ${(target as FnDecl).name}\`` : "`const { ... }`";
  const localNames = new Set<string>();
  if (mode === "const_fn") {
    for (const p of (target as FnDecl).params) localNames.add(p.name);
  }

  const checkResolvedCallee = (e: { readonly kind: string; readonly inst?: Expr["inst"]; readonly span: SourceSpan }): void => {
    const c = e.inst?.callee;
    if (c === undefined) return;
    if (c.kind === "fn") {
      if (c.fn.isConst !== true) {
        report(`${ctxLabel} 禁止调用非 \`const\` 函数 \`${c.fn.name}\`（R19 §3.2）`, e.span);
      }
      return;
    }
    if (c.kind === "fns") {
      const bad = c.fns.find((f) => f.isConst !== true);
      if (bad !== undefined) {
        report(`${ctxLabel} 禁止调用非 \`const\` 函数 \`${bad.name}\`（R19 §3.2）`, e.span);
      }
      return;
    }
    if (c.kind === "trait_method") {
      report(`${ctxLabel} 禁止调用 trait 方法 \`${c.fn.name}\`（当前切片不支持 \`const trait\`，R19 §3.2）`, e.span);
      return;
    }
    if (c.kind === "indirect") {
      report(`${ctxLabel} 禁止间接函数值或闭包调用（R19 §3.2）`, e.span);
      return;
    }
    if (c.kind === "builtin") {
      // 二元/一元/下标内建算符在 CallExpr 之外，CallExpr 仅放行在 scalars.jni 标为 const fn 的内建方法
      if (e.kind === "CallExpr") {
        const dot = c.label.lastIndexOf(".");
        if (dot > 0) {
          const host = c.label.slice(0, dot);
          const mName = c.label.slice(dot + 1);
          if (isBuiltinConstMethod(host, mName)) return;
        }
        report(`${ctxLabel} 禁止调用非 \`const\` 内建函数/方法 \`${c.label}\`（R19 §3.2）`, e.span);
      }
    }
  };

  const walkNode = (node: unknown, locals: ReadonlySet<string>): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const it of node) walkNode(it, locals);
      return;
    }
    const rec = node as Record<string, unknown>;
    const kind = typeof rec.kind === "string" ? rec.kind : "";

    switch (kind) {
      case "Block": {
        const b = node as Block;
        const inner = new Set(locals);
        for (const st of b.stmts) {
          walkNode(st, inner);
          let cur: Stmt = st;
          while (cur.kind === "AnnotatedStmt") cur = cur.stmt;
          if (cur.kind === "VarStmt") inner.add(cur.name);
          else if (cur.kind === "ValStmt") {
            const collectPat = (p: unknown): void => {
              if (p === null || typeof p !== "object") return;
              const pr = p as Record<string, unknown>;
              if (pr.kind === "PatternBinding" && typeof pr.name === "string") inner.add(pr.name);
              for (const k of Object.keys(pr)) if (!NON_CHILD_KEYS.has(k)) collectPat(pr[k]);
            };
            collectPat(cur.pattern);
          }
        }
        if (b.tail !== null) walkNode(b.tail, inner);
        return;
      }
      case "NewExpr":
        report(`${ctxLabel} 禁止堆/栈域 \`new\` 动态分配（R19 §3.2）`, (node as Expr).span);
        return;
      case "MaskStmt":
        report(`${ctxLabel} 禁止使用 \`mask\` 效果声明（R19 §3.2）`, (node as Stmt).span);
        return;
      case "UncheckStmt":
        report(`${ctxLabel} 禁止使用 \`uncheck\` 不安全块（R19 §3.2）`, (node as Stmt).span);
        return;
      case "RcheckStmt":
        report(`${ctxLabel} 禁止使用运行期 \`rcheck\` 围栏（R19 §3.2）`, (node as Stmt).span);
        return;
      case "RaiseStmt":
        report(`${ctxLabel} 禁止 \`raise\` 抛出运行期错误（R19 §3.2）`, (node as Stmt).span);
        return;
      case "YieldStmt":
        report(`${ctxLabel} 禁止 \`yield\` 迭代器语句（R19 §3.2）`, (node as Stmt).span);
        return;
      case "PropagateExpr":
        report(`${ctxLabel} 禁止使用可失败错误传播 \`?\`（R19 §3.2）`, (node as Expr).span);
        return;
      case "CatchExpr":
        report(`${ctxLabel} 禁止使用 \`catch\` 运行期错误捕获（R19 §3.2）`, (node as Expr).span);
        return;
      case "AwaitExpr":
        report(`${ctxLabel} 禁止使用 \`await\` 异步操作（R19 §3.2）`, (node as Expr).span);
        return;
      case "ClosureExpr":
        report(`${ctxLabel} 禁止定义闭包表达式（R19 §3.2）`, (node as Expr).span);
        return;
      case "CastExpr": {
        const ce = node as Extract<Expr, { kind: "CastExpr" }>;
        if (ce.checked) {
          report(`${ctxLabel} 禁止使用可失败转换 \`.try_as<T>()\`（请改用 \`.as<T>()\`，R19 §3.2）`, ce.span);
        }
        walkNode(ce.target, locals);
        return;
      }
      case "ReturnStmt": {
        const rs = node as Extract<Stmt, { kind: "ReturnStmt" }>;
        if (mode === "const_block") {
          report("`const { ... }` 块内禁止使用 `return` 穿透外层函数（R19 §3.2）", rs.span);
        }
        if (rs.value !== null) walkNode(rs.value, locals);
        return;
      }
      case "DivergeExpr": {
        const de = node as Extract<Expr, { kind: "DivergeExpr" }>;
        if (mode === "const_block" && de.form === "return") {
          report("`const { ... }` 块内禁止使用 `return` 穿透外层函数（R19 §3.2）", de.span);
        }
        if (de.value !== null) walkNode(de.value, locals);
        return;
      }
      case "IdentExpr": {
        const ie = node as Extract<Expr, { kind: "IdentExpr" }>;
        if (!locals.has(ie.name)) {
          const k = identName(ie);
          if (dc.in.idx.statics.has(k)) {
            report(`${ctxLabel} 禁止读写全局 \`static\` 变量 \`${ie.name}\`（R19 §3.2）`, ie.span);
          }
        }
        return;
      }
      case "FieldExpr": {
        const fe = node as Extract<Expr, { kind: "FieldExpr" }>;
        if (fe.declKey !== undefined && dc.in.idx.statics.has(unameOfKey(fe.declKey))) {
          report(`${ctxLabel} 禁止读写全局 \`static\` 变量 \`${fe.name}\`（R19 §3.2）`, fe.span);
          return;
        }
        walkNode(fe.target, locals);
        return;
      }
      case "AssignStmt": {
        const as = node as Extract<Stmt, { kind: "AssignStmt" }>;
        if (!locals.has(as.target.base) && dc.in.idx.statics.has(uOf(dc, as.target.base))) {
          report(`${ctxLabel} 禁止修改全局 \`static\` 变量 \`${as.target.base}\`（R19 §3.2）`, as.span);
        }
        if (as.inst?.callee !== undefined) {
          checkResolvedCallee(as);
        }
        for (const seg of as.target.path) {
          if (seg.kind === "index") walkNode(seg.index, locals);
        }
        walkNode(as.value, locals);
        return;
      }
      case "CallExpr": {
        const ce = node as Extract<Expr, { kind: "CallExpr" }>;
        checkResolvedCallee(ce);
        walkNode(ce.callee, locals);
        for (const a of ce.args) walkNode(a.value, locals);
        return;
      }
      case "BinaryExpr":
      case "UnaryExpr":
      case "IndexExpr": {
        checkResolvedCallee(node as Expr);
        break;
      }
      default:
        break;
    }

    for (const k of Object.keys(rec)) {
      if (NON_CHILD_KEYS.has(k)) continue;
      walkNode(rec[k], locals);
    }
  };

  walkNode(rootBlock, localNames);
}

// --- P-17 / S3-Spin-3：顶层与成员 ConstDecl 编译期求值验证（E0342 / E0344 / E0355） ---
export const verifyConstDecl = (dc: DeclCheckCtx, key: string, d: ConstDecl): void => {
  if (!isLiftableConstType(dc, d.type)) {
    diag(
      dc,
      E0344,
      `\`const ${d.name}\` 的类型 \`${showType(dc, d.type)}\` 不在编译期常量允许的可回填值域 \`(TrivialCopy ∧ ¬IsView) ∨ literal\` 内（禁止 \`str\` / 视图 / 堆或托管类型）`,
      d.type.span,
    );
    return;
  }
  evalConstDecl(dc, key, d, new Set(), true);
};

/** S2.1b-3 复验 B3：数组构造头的长度求值——可求值归一十进制原文，求不出返回 null */
export const evalArrayLenExpr = (dc: DeclCheckCtx, len: Expr): string | null => {
  const L = len;
    if (L.kind === "LiteralExpr" && L.litKind === "int") {
    const v = intLitValue(L.value);
    return v === null ? null : String(v);
  }
    if (L.kind === "TypeQueryExpr") {
    const qn = evalConstTypeQuery(L, dc.in.idx.typeQueryContext, new Set(dc.state.ctx.typeParams.keys()));
    return qn === null ? null : String(qn);
  }
  const cv = evalConstVal(dc, L, ISIZE, new Set(), dc.state.ctx.constParams, false);
  return cv !== null && cv.kind === "int" ? String(cv.v) : null;
};

/** 定长数组的长度求值：优先 `lenExpr` 走 CTFE（`[sizeof<T>()]`/`const N`），求不出按 `len` 原文取整，再不行返回 null */
export const lenValOf = (dc: DeclCheckCtx, t: Extract<TypeExpr, { kind: "TypeArray" }>): bigint | null => {
  if (t.lenExpr !== undefined && t.lenExpr !== null) {
    const s = evalArrayLenExpr(dc, t.lenExpr);
    if (s !== null) return intLitValue(s);
  }
  return intLitValue(t.len);
};

/**
 * S5b0：`Ty` 的规范化（S5 设计 §3.2），全部类型比较与 `e.ty` 写入共用这一个函数：
 * 用户 `type` 别名（全部路径段实参、`dyn` 目标实参、错误规格）、透明目标别名（`isize`/`usize`）展开；
 * 定长数组长度与常量实参能按编译期常量求值的，统一写成十进制（core/01 §1.4 第 2 条：`[0x3]T` 与 `[3]T` 相等）。
 * `Self` 由各定型点先 `substSelf` 代入（依赖宿主，不在这里）。纯函数，不报诊断。
 */
export function normalizeTy(dc: DeclCheckCtx, t: TypeExpr | null): TypeExpr | null {
  if (t === null) return null;
  const lens = (x: TypeExpr): TypeExpr => {
    switch (x.kind) {
      case "TypeName": {
        const segArgs = x.segArgs.map((sa) => sa.map(lens));
        const cur: TypeName = segArgs.every((sa, i) => sa.every((a, j) => a === x.segArgs[i]![j])) ? x : { ...x, segArgs };
        const curSegs = concreteAssocProjDeclSegs(cur);
        if (curSegs !== null) {
          const base: TypeExpr = {
            ...cur,
            path: cur.path.slice(0, curSegs),
            segArgs: cur.segArgs.slice(0, curSegs),
            declSegs: curSegs,
            projTrait: undefined,
          };
          const resolved = resolveAssocChain(dc.in.idx, base, cur.path.slice(curSegs), cur.projTrait);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        } else if (cur.declKey === undefined && cur.path.length >= 2 && cur.path[0] === "Self" && dc.state.ctx.selfImpl != null) {
          const resolved = resolveAssocChain(dc.in.idx, dc.state.ctx.selfImpl, cur.path.slice(1), cur.projTrait ?? dc.state.ctx.selfTraitKey ?? undefined);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        } else if (cur.declKey === undefined && cur.path.length >= 2 && cur.path[0] !== "Self" && !dc.state.ctx.typeParams.has(cur.path[0]!)) {
          const base: TypeExpr = {
            ...cur,
            path: cur.path.slice(0, 1),
            segArgs: cur.segArgs.slice(0, 1),
            projTrait: undefined,
          };
          const resolved = resolveAssocChain(dc.in.idx, base, cur.path.slice(1), cur.projTrait);
          if (resolved !== null) return lens(expandTargetAlias(expandTypeAlias(dc, resolved) ?? resolved, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
        }
        return cur;
      }
      case "TypeArray": {
        const elem = lens(x.elem);
        // 长度未写定（`len` 为空、`lenExpr` 求不出）时保持未定，不能落成 `BigInt("") = 0`
        const ev = x.lenExpr !== undefined && x.lenExpr !== null ? evalArrayLenExpr(dc, x.lenExpr) : null;
        const v = ev !== null ? intLitValue(ev) : x.len !== "" ? intLitValue(x.len) : null;
        if (v !== null) {
          const { lenExpr: _drop, ...rest } = x;
          return { ...rest, len: String(v), elem };
        }
        return elem === x.elem ? x : { ...x, elem };
        }
      case "TypeConstArg": {
        const v = evalArrayLenExpr(dc, x.expr);
        if (v === null || (x.expr.kind === "LiteralExpr" && x.expr.value === v)) return x;
        return { ...x, expr: { kind: "LiteralExpr", litKind: "int", value: v, span: x.expr.span } as Expr };
      }
      case "TypeDyn": {
        const target = lens(x.target);
        return target === x.target || target.kind !== "TypeName" ? x : { ...x, target };
        }
      case "TypeNullable": case "TypeRef": {
        const inner = lens(x.inner);
        return inner === x.inner ? x : { ...x, inner };
        }
      case "TypeSlice": {
        const elem = lens(x.elem);
        return elem === x.elem ? x : { ...x, elem };
        }
      case "TypeTuple": return { ...x, items: x.items.map(lens) };
      case "TypeResult": return { ...x, ok: lens(x.ok) };
      case "TypeFn": return { ...x, params: x.params.map(lens), ret: { ...x.ret, type: lens(x.ret.type) } };
      default: return x;
    }
  };
  return lens(expandTargetAlias(expandTypeAlias(dc, t) ?? t, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8));
}

/** 类型里含 OPAQUE 哨兵（`<opaque>`：自下而上推导没定下来的位置，如 `Vec.new()` 的元素类型） */
export function tyHasOpaque(t: TypeExpr | null | undefined): boolean {
  if (t === null || t === undefined) return false;
  switch (t.kind) {
    case "TypeName":
      return nomName(t) === "<opaque>" || t.segArgs.some((sa) => sa.some(tyHasOpaque));
    case "TypeNullable":
    case "TypeRef":
      return tyHasOpaque(t.inner);
    case "TypeSlice":
    case "TypeArray":
      return tyHasOpaque(t.elem);
    case "TypeTuple":
      return t.items.some(tyHasOpaque);
    case "TypeResult":
      return tyHasOpaque(t.ok);
    default:
      return false;
  }
}

/** 含占位的类型实参列表留空（`Vec<<opaque>>` → `Vec`），整体就是占位的返回 null；只用来判外形 */
export function stripOpaque(t: TypeExpr): TypeExpr | null {
  switch (t.kind) {
    case "TypeName":
      if (nomName(t) === "<opaque>") return null;
      return t.segArgs.some((sa) => sa.some(tyHasOpaque)) ? { ...t, segArgs: t.segArgs.map(() => []) } as TypeExpr : t;
    case "TypeNullable": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
    case "TypeRef": { const i = stripOpaque(t.inner); return i === null ? null : { ...t, inner: i }; }
    case "TypeSlice": case "TypeArray": return tyHasOpaque(t.elem) ? null : t;
    case "TypeTuple": return t.items.some(tyHasOpaque) ? null : t;
    case "TypeResult": { const i = stripOpaque(t.ok); return i === null ? null : { ...t, ok: i }; }
    default: return t;
  }
}

/**
 * S5e（台账 D37，S5 设计 §4“期望类型下传到泛型构造的类型实参”）：叶子与期望类型兼容时，`act` 里 OPAQUE 的位置
 * 取期望类型的对应位置（`Vec.new()` 进 `Vec<i64>` 位定型为 `Vec<i64>`）。可空、`! E` 的外层由 coerce 表达，按内层对齐。
 */
export function fillOpaque(dc: DeclCheckCtx, act: TypeExpr, want0: TypeExpr): TypeExpr {
  const want = expandTypeAlias(dc, want0) ?? want0;
    if (act.kind === "TypeName" && nomName(act) === "<opaque>") return want;
    if (want.kind === "TypeNullable" && act.kind !== "TypeNullable") return fillOpaque(dc, act, want.inner);
    if (want.kind === "TypeResult" && act.kind !== "TypeResult") return fillOpaque(dc, act, want.ok);
  if (act.kind === "TypeName" && want.kind === "TypeName" && nomName(act) === nomName(want)) {
    const aa = act.segArgs[act.segArgs.length - 1] ?? [];
    const wa = want.segArgs[want.segArgs.length - 1] ?? [];
    if (aa.length !== wa.length || aa.length === 0) return act;
    return { ...act, segArgs: [...act.segArgs.slice(0, -1), aa.map((x, i) => fillOpaque(dc, x, wa[i]!))] };
    }
  if (act.kind === "TypeNullable" && want.kind === "TypeNullable") return { ...act, inner: fillOpaque(dc, act.inner, want.inner) };
  if (act.kind === "TypeRef" && want.kind === "TypeRef" && act.ctor === want.ctor && act.params.join(",") === want.params.join(",")) return { ...act, inner: fillOpaque(dc, act.inner, want.inner) };
  if (act.kind === "TypeSlice" && want.kind === "TypeSlice") return { ...act, elem: fillOpaque(dc, act.elem, want.elem) };
    if (act.kind === "TypeArray" && want.kind === "TypeArray") return { ...act, elem: fillOpaque(dc, act.elem, want.elem) };
    if (act.kind === "TypeTuple" && want.kind === "TypeTuple" && act.items.length === want.items.length) {
    return { ...act, items: act.items.map((x, i) => fillOpaque(dc, x, want.items[i]!)) };
  }
  return act;
}

/**
 * S5b1-12（覆盖不变式，S5 设计 §3.3）：`synth` 不定型的值节点在 `check` 里补写 `ty`——字面量按定向结果、
 * `null` 记 `null`（到达可空位的转换记在 `coerce` 的 NullLift）、`is` 测试记 `bool`、语句位的壳与 `void` 调用记 `void`。
 */
export const commitTy = (dc: DeclCheckCtx, e: Expr, t: TypeExpr | null): void => {
  if (t === null) return;
  effect(() => { (e as { ty?: TypeExpr }).ty = normalizeTy(dc, t) ?? t; });
};

/** 递归展开透明目标别名（R02 §1：64 位 `isize`→`i64`/`usize`→`u64`，32 位 `isize`→`i32`/`usize`→`u32`） */
export function expandTargetAlias(t: TypeExpr, ptrBytes: 4 | 8 = 8): TypeExpr {
  const iT = ptrBytes === 4 ? "i32" : "i64";
  const uT = ptrBytes === 4 ? "u32" : "u64";
  switch (t.kind) {
    case "TypeName": {
      const n = nomName(t);
      const target = n === "isize" ? iT : n === "usize" ? uT : null;
      const expandedArgs = t.segArgs.map((sa) => sa.map((a) => expandTargetAlias(a, ptrBytes)));
      if (target !== null && t.path.length === 1) {
        return { ...t, path: [target], segArgs: [[]] } as TypeExpr;
      }
      if (expandedArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs: expandedArgs };
    }
    case "TypeDyn": {
      const target = expandTargetAlias(t.target, ptrBytes);
      return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
    }
    case "TypeNullable": return { ...t, inner: expandTargetAlias(t.inner, ptrBytes) };
    case "TypeRef": return { ...t, inner: expandTargetAlias(t.inner, ptrBytes) };
    case "TypeArray": case "TypeSlice": return { ...t, elem: expandTargetAlias(t.elem, ptrBytes) };
    case "TypeTuple": return { ...t, items: t.items.map((x) => expandTargetAlias(x, ptrBytes)) };
    case "TypeResult": return { ...t, ok: expandTargetAlias(t.ok, ptrBytes) };
    case "TypeFn": return {
      ...t,
      params: t.params.map((x) => expandTargetAlias(x, ptrBytes)),
      ret: { ...t.ret, type: expandTargetAlias(t.ret.type, ptrBytes) },
    };
    default: return t;
  }
}

/** P-27 NS-7：元素可空且显示以后缀 `?` 结尾时加一层分组括号（`[](i64?)`），前缀形元素不加（`[]heap? Node`、`[][]? u8`），与 ast_printer 的 printElem 对偶 */
export function showElem(dc: DeclCheckCtx, e: TypeExpr): string {
  const s = showType(dc, e);
    return e.kind === "TypeNullable" && s.endsWith("?") ? `(${s})` : s;
}

export function showType(dc: DeclCheckCtx, t: TypeExpr | null): string {
  if (t === null) return "?";
  switch (t.kind) {
    case "TypeName": {
      const showArg = (a: TypeExpr): string => {
        if (a.kind === "TypeConstArg") {
          const v = evalArrayLenExpr(dc, a.expr);
          if (v !== null) return v.toString();
          return a.expr.kind === "IdentExpr" ? a.expr.name : "…";
        }
        return showType(dc, a);
      };
      const tSegs = concreteAssocProjDeclSegs(t);
      if (tSegs !== null) {
        const hostArgs = t.segArgs[tSegs - 1] ?? [];
        const hostName = displayName(concreteAssocProjHostName(t, tSegs));
        const hostStr = hostArgs.length === 0 ? hostName : `${hostName}<${hostArgs.map(showArg).join(", ")}>`;
        return `${hostStr}.${t.path.slice(tSegs).join(".")}`;
      }
      if (isAbstractAssocProj(t)) {
        return t.path
          .map((seg, i) => {
            const sa = t.segArgs[i] ?? [];
            return sa.length === 0 ? seg : `${seg}<${sa.map(showArg).join(", ")}>`;
          })
          .join(".");
      }
      // m1：诊断显示实例实参（`O<i64>` 而非 `O`）——常量实参按其标识符名显示，不可求值表达式显示原文本
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      if (args.length === 0) return displayName(nomName(t));
      return `${displayName(nomName(t))}<${args.map(showArg).join(", ")}>`;
    }
    case "TypeNullable": {
      // P-27 NS-7 / 附录 C #3、#4：可空按结合规则显示——`?` 紧跟构造器：`heap? P`、`[]? T`、`[N]? T`；函数类型与双重可空整体加括号
      const x = t.inner;
      if (x.kind === "TypeRef") {
        const ps = x.params.length > 0 ? `(${x.params.join(", ")})` : "";
        const innerStr = x.ctor === "raw" ? showElem(dc, x.inner) : showType(dc, x.inner);
        return `${x.ctor}${ps}? ${innerStr}`;
      }
      if (x.kind === "TypeSlice") return `${x.mutable ? "mut " : ""}[]? ${showElem(dc, x.elem)}`;
      if (x.kind === "TypeArray") return `[${x.len === "" ? "_" : x.len}]? ${showElem(dc, x.elem)}`;
      if (x.kind === "TypeFn" || x.kind === "TypeNullable") return `(${showType(dc, x)})?`;
      return `${showType(dc, x)}?`;
    }
    case "TypeResult": {
      const en = errorNamesOf(t.error);
        return `${showType(dc, t.ok)} ! ${en === "any" ? "AnyError" : en.length === 1 ? displayName(en[0]!) : `(${en.map(displayName).join(" | ")})`}`;
      }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${showElem(dc, t.elem)}`;
      case "TypeArray": return `[${t.len === "" ? "_" : t.len}]${showElem(dc, t.elem)}`;
    case "TypeRef": {
      const ps = t.params.length > 0 ? `(${t.params.join(", ")})` : "";
      const innerStr = t.ctor === "raw" ? showElem(dc, t.inner) : showType(dc, t.inner);
      return `${t.ctor}${ps} ${innerStr}`;
    }
      case "TypeTuple": return `(${t.items.map((t) => showType(dc, t)).join(", ")})`;
      case "TypeDyn": return `${t.mode === "mut" ? "mut " : ""}dyn ${showType(dc, t.target)}`;
      case "TypeFn": {
        const ps = t.params.map((p, i) => {
          const mode = t.paramModes[i];
          const pStr = showType(dc, p);
          if (mode === null || mode === undefined) return pStr;
          const needParen = mode === "mut" && (p.kind === "TypeSlice" || p.kind === "TypeDyn");
          return needParen ? `${mode} (${pStr})` : `${mode} ${pStr}`;
        }).join(", ");
        let errSuffix = "";
        if (t.ret.error !== null) {
          const en = errorNamesOf(t.ret.error);
          errSuffix = ` ! ${en === "any" ? "AnyError" : en.length === 1 ? displayName(en[0]!) : `(${en.map(displayName).join(" | ")})`}`;
        }
        const retStr = t.ret.type.kind === "TypeFn" ? `(${showType(dc, t.ret.type)})` : showType(dc, t.ret.type);
        return `fn(${ps}) -> ${retStr}${errSuffix}`;
      }
    default: return typeHeadName(t);
  }
}

export function checkAliasCycles(dc: DeclCheckCtx): void {
  // --- P-17 + P-32：type 别名循环检测（E0342）与成员/形参合法性检查（E0343 / E0346） ---
  {
    const collectRefAliases = (t: TypeExpr, acc: Set<string>): void => {
      if (t.kind === "TypeName" && dc.in.idx.rawTypeAliases.has(nomName(t))) acc.add(nomName(t));
      for (const c of typeChildren(t)) collectRefAliases(c, acc);
    };
    const hasAliasCycle = (start: string, cur: string, visited: Set<string>): boolean => {
      const decl = dc.in.idx.rawTypeAliases.get(cur);
      if (decl === undefined) return false;
      const nexts = new Set<string>();
      for (const ut of decl.targets) collectRefAliases(ut, nexts);
      for (const bt of aliasBoundTargetsOf(decl)) collectRefAliases(bt, nexts);
      for (const nx of nexts) {
        if (nx === start) return true;
        if (!visited.has(nx)) {
          visited.add(nx);
          if (hasAliasCycle(start, nx, visited)) return true;
        }
      }
      return false;
    };
    for (const d of dc.in.file.items) {
      if (d.kind === "TypeAliasDecl") {
        const uk = uOf(dc, d.name);
        if (hasAliasCycle(uk, uk, new Set())) {
          diag(dc, E0342, `\`type ${d.name}\` 的别名展开图存在循环引用`, d.span);
        }
        const ba = dc.in.idx.boundAliases.get(uk);
        if (ba !== undefined) {
          if (d.typeParams.length > 0) {
            diag(dc, E0343, `约束别名 \`type ${d.name}\` 不允许带泛型形参`, d.span);
          }
          for (const bad of ba.invalidUnionBoundItems) {
            diag(dc, E0343, `类型并集 \`|\` 中禁止出现 trait 或约束别名 \`${showType(dc, bad)}\``, bad.span);
          }
          for (const bad of ba.invalidConcrete) {
            if (!errReportedAt(dc, bad.span)) {
              diag(
                dc,
                E0343,
                `\`${bad.path.join(".")}\` 不是 trait、类型集别名或约束别名，不能参与 \`+\` 约束组合；具体类型请改用 \`|\` 类型集别名`,
                bad.span,
              );
            }
          }
          for (const raw of ba.rawBoundItems) {
            const tr = dc.in.idx.traits.get(nomName(raw));
            if (tr !== undefined && tr.typeParams.length > 0) {
              const got = raw.segArgs[raw.path.length - 1]?.length ?? 0;
              if (got !== tr.typeParams.length) {
                diag(
                  dc,
                  E0346,
                  `泛型 trait \`${raw.path.join(".")}\` 需要 ${tr.typeParams.length} 个类型实参，实际传入 ${got} 个`,
                  raw.span,
                );
              }
            }
          }
        } else {
          if (d.targets.length > 1 && d.typeParams.length > 0) {
            diag(dc, E0343, `类型集别名 \`type ${d.name}\` 不允许带泛型形参`, d.span);
          }
          // P-32 规则 1：纯 `|` 类型集并集中禁止出现 trait 或约束别名
          if (d.targets.length > 1) {
            for (const ut of d.targets) {
              if (ut.kind === "TypeName") {
                const utk = nomName(ut);
                if (dc.in.idx.traits.has(utk) || AUTO_MARKER_TRAITS.has(utk) || dc.in.idx.boundAliases.has(utk)) {
                  diag(dc, E0343, `类型并集 \`|\` 中禁止出现 trait 或约束别名 \`${ut.path.join(".")}\``, ut.span);
                }
              }
            }
          }
        }
      }
    }
  }
}

export function initCtfe(dc: DeclCheckCtx): void {
  (dc.in.idx.typeQueryContext as { evalConstInt?: (expr: Expr) => number | null }).evalConstInt = (expr: Expr): number | null => {
    const v = evalConstVal(dc, expr, ISIZE, new Set(), new Map(), false);
    return v !== null && v.kind === "int" ? Number(v.v) : null;
  };
}

export function checkConstDecls(dc: DeclCheckCtx): void {
  for (const d of dc.in.file.items) {
    if (d.kind === "ConstDecl") {
      verifyConstDecl(dc, uOf(dc, d.name), d);
    } else if (d.kind === "StructDecl") {
      for (const m of d.members) {
        if (m.kind === "ConstDecl") verifyConstDecl(dc, `${uOf(dc, d.name)}.${m.name}`, m);
      }
    } else if (d.kind === "ImplDecl") {
      // D396 / FC-20 + D494：两不相交 impl 的同名关联常量各自按唯一 implId#name 建缓存键并直接求值，防扁平 constDecls 互相覆盖
      const ent = dc.in.idx.implEntities.find((e) => e.decl === d);
      const ownerT = resolveImplTargetType(d, dc.in.idx.typeAliases);
      const owner = ownerT.kind === "TypeName" ? nomName(ownerT) : nomName(d.target);
      for (const m of d.members) {
        if (m.kind === "ConstDecl") {
          const cacheKey = ent !== undefined ? `${implIdOf(ent)}#${m.name}` : `${owner}.${m.name}`;
          verifyConstDecl(dc, cacheKey, m);
        }
      }
    }
  }
  // S3-Spin-3：对配对蓝图及导入依赖模块的 ConstDecl（含全部不相交 impl 常量）静默补齐 constVal 折叠（供双后端零运行期调用直接回填）
  for (const [key, decl] of dc.in.idx.constDecls) {
    if (decl.constVal === undefined && isLiftableConstType(dc, decl.type)) {
      evalConstDecl(dc, key, decl, new Set(), false);
    }
  }
  for (const [name, list] of dc.in.idx.implConsts) {
    for (const cp of list) {
      if (cp.decl.constVal === undefined && isLiftableConstType(dc, cp.decl.type)) {
        evalConstDecl(dc, `${implIdOf(cp.entity)}#${name}`, cp.decl, new Set(), false);
      }
    }
  }
}
