// decl_check/call_sig.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import {
  type CallArg,
  type CallInst,
  type ConstDecl,
  type Expr,
  type FnDecl,
  type ForIterMeta,
  type ResolvedCallee,
  type Stmt,
  type TypeExpr,
  type TypeParam,
  lastTypeArgs,
  armValue,
  parseTupleFieldIndex,
  stdMemIntrinsicOf,
  traitDeclKeyOfImpl,
} from "../../core/ast.ts";
import { identName, nomName } from "../../sema/type_names.ts";
import { isAbstractAssocProj, isConcreteAssocProj } from "../../sema/type_subst.ts";
import { isGcRef, isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import { isRawRef, RAW_UNSAFE_METHODS } from "../../core/raw_type.ts";
import { rawBuiltinMethodSig } from "../ffi/index.ts";
import { isBuiltinAssertCall } from "../../core/builtin_assert.ts";
import { BUILTIN_FUNCS, BUILTIN_METHODS, NOMINAL_BUILTIN_TYPES, type BuiltinSig } from "../../sema/builtins.ts";
import { lookupBuiltinOp, lookupBuiltinTraitImpl } from "../../sema/builtin_index.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { E0339, E0345, E0348, E0106, E0515, E0518 } from "./codes.ts";
import {
  type CandSet,
  fullRet,
  substTypeParams,
  coreToTypeExprOpt,
  wrapBuiltinRet,
  handleMethodSig,
  recvKeyOf,
  U64,
  exprShellOf,
  candTypes,
  typeHeadName,
  substSelfOrName,
  substSelf,
  candHeadsOpt,
  placeKey,
  OPAQUE,
  errorNamesOf,
  SCALARS,
  STR_NAMES,
  coreToTypeExpr,
  BUILTIN_HOSTS,
} from "./type_utils.ts";
import { normHead, recvBucketOf, type ImplProvider, matchPat, patOfType, unifyPat, implIdOf, patVarsOf } from "../../sema/impl_pat.ts";
import { assocTraitLookup, filterStaticAssocProviders, pickProvider, implInstOf, variantOwnerTypeName } from "./decl_index.ts";
import { expandTypeAlias, knownName, writeCallInst, modFnOf, diag, typeHostNameOf, resolveAssignTarget, resolveNominalHost, resolveTypeHost, writeCtorInst, reportUndetInst, retUsesUndet, isBareUndetParam, type DeclCheckCtx } from "./context.ts";
import { showType } from "./ctfe.ts";
import { abstractBoundsOf, checkBuiltinSigBounds, findTraitBoundMethodInSet, findTraitBoundMethodWithTrait, implBoundFailures, substCand, satisfiesTrait } from "./bounds.ts";
import { literalCompat } from "./literals.ts";
import { checkErrorChannel, derefOf, errorSpecSame, typeSame } from "./compat.ts";
import { type ProbeInferPack } from "./solver.ts";
import { instantiateSig, boundMemberSig, memberCallSig, opCallOf } from "./operators.ts";
import { synth, resolveExprType, collectArgInfers, shellArmEnv } from "./synth.ts";
import {
  arenaBuiltinMethodSig,
  arenaPlaceCallType,
  checkArenaStorableArg,
  isArenaMut,
  isArenaRef,
  lookupBumpArenaMethod,
} from "../arena/index.ts";
import { gcBuiltinMethodSig } from "../gc/index.ts";

/** 切片 C-2（确认项 2）：泛型调用实参两阶段类型——constrained 仅含约束实参，fallback 为 solver.ts 探阶段 InferTy 收集包 */
const callArgTys = (
  dc: DeclCheckCtx,
  args: readonly { readonly value: Expr }[],
  env: ReadonlyMap<string, TypeExpr>,
): { constrained: (TypeExpr | null)[]; fallback: ProbeInferPack } => ({
  constrained: args.map((a) => expandTypeAlias(dc, resolveExprType(dc, a.value, env, { allowFallback: false })) ?? null),
  fallback: collectArgInfers(dc, args.map((a) => a.value), env),
});

export const memCallKind = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>): "swap" | "replace" | "take" | null => {
  const c = e.callee;
    if (c.kind === "IdentExpr") {
      const intr = stdMemIntrinsicOf(c.name, dc.in.file.pkgId);
      if (intr !== null) return intr;
      if (c.name === "swap" || c.name === "replace" || c.name === "take") {
      const fn = dc.in.idx.fns.get(identName(c));
      if (fn === undefined || fn.typeParams.length === 1) return c.name;
    }
  }
    if (c.kind === "FieldExpr") {
    const isMemTarget =
      (c.target.kind === "IdentExpr" && c.target.name === "mem") ||
      (c.target.kind === "FieldExpr" &&
        c.target.target.kind === "IdentExpr" &&
        c.target.target.name === "std" &&
        c.target.name === "mem");
    if (isMemTarget && (c.name === "swap" || c.name === "replace" || c.name === "take")) {
      return c.name;
    }
  }
  return null;
};

/**
 * 设计卡 D305 + D299（Q1 选 A）：函数值被调解析的唯一入口。
 * - `callable`：非空 `TypeFn` 或任意 `TypeRef` 包裹的非空 `TypeFn`（不收窄原 `fnTypeOfBinding` 覆盖的引用构造子集合）；
 * - `nullable_fn`：未窄化的可空函数值 `TypeNullable(TypeFn)` 或 `TypeNullable(TypeRef(..., TypeFn))`（如 `heap? fn` / `(fn)?`）；
 * - `not_callable`：确定是非函数类型的值（含普通 `T?`、标量、非函数结构体字段、数组下标元素等）；
 * - `other`：具名函数 / 方法 / 关联函数 / 模块函数 / 类型名 / 未知或抽象类型（交原有具名函数与方法路径处理）。
 */
export type CalleeFnResolution =
  | { readonly kind: "callable"; readonly fn: Extract<TypeExpr, { kind: "TypeFn" }> }
  | { readonly kind: "nullable_fn"; readonly ty: Extract<TypeExpr, { kind: "TypeNullable" }>; readonly innerFn: Extract<TypeExpr, { kind: "TypeFn" }> }
  | { readonly kind: "not_callable"; readonly ty: TypeExpr }
  | { readonly kind: "other" };

const classifyFnType = (dc: DeclCheckCtx, t0: TypeExpr | null | undefined): CalleeFnResolution => {
  if (t0 === null || t0 === undefined) return { kind: "other" };
  const t = expandTypeAlias(dc, t0) ?? t0;
  if (t.kind === "TypeFn") return { kind: "callable", fn: t };
  if (t.kind === "TypeRef") {
    if (t.ctor === "raw" || t.ctor === "handle" || (t.ctor === "gc" && t.params.includes("weak"))) {
      return { kind: "not_callable", ty: t };
    }
    const inner = expandTypeAlias(dc, t.inner) ?? t.inner;
    if (inner.kind === "TypeFn") return { kind: "callable", fn: inner };
    return { kind: "not_callable", ty: t };
  }
  if (t.kind === "TypeNullable") {
    const inner0 = expandTypeAlias(dc, t.inner) ?? t.inner;
    const inner = inner0.kind === "TypeRef" ? (expandTypeAlias(dc, inner0.inner) ?? inner0.inner) : inner0;
    if (inner.kind === "TypeFn") return { kind: "nullable_fn", ty: t, innerFn: inner };
    return { kind: "not_callable", ty: t };
  }
  if (t.kind === "TypeDyn") return { kind: "other" };
  if (t.kind === "TypeName") {
    const n = nomName(t);
    if (n === "<opaque>" || !knownName(dc, n) || dc.state.ctx.typeParams.has(n)) return { kind: "other" };
    return { kind: "not_callable", ty: t };
  }
  return { kind: "not_callable", ty: t };
};

/** 仅查询结构体显式声明字段或元组分量（不含内建方法），供 `resolveCalleeFnValue` 与 `memberTyOf` 共用 */
const fieldDeclTyOf = (dc: DeclCheckCtx, bt0: TypeExpr | null, name: string): TypeExpr | null => {
  let bt = expandTypeAlias(dc, bt0);
  while (bt !== null && bt.kind === "TypeRef") {
    if (bt.ctor === "handle" || bt.ctor === "raw") return null;
    bt = expandTypeAlias(dc, bt.inner);
  }
  if (bt !== null && bt.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(name);
    return idx !== null && idx < bt.items.length ? expandTypeAlias(dc, bt.items[idx]!) : null;
  }
  if (bt === null || bt.kind !== "TypeName" || isConcreteAssocProj(bt) || isAbstractAssocProj(bt)) return null;
  const tname = nomName(bt);
  if (dc.state.ctx.typeParams.has(tname)) {
    const cands = dc.state.ctx.typeParamSets.get(tname);
    if (cands !== undefined && cands.size > 0) {
      const res = resolveTypeSetField(dc, cands, bt, name);
      if (res.kind === "ok") return res.type;
      return null;
    }
  }
  const st = dc.in.idx.structs.get(tname);
  const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === name);
  if (f === undefined || f.kind !== "FieldDecl") return null;
  const ft = expandTypeAlias(dc, f.type);
  const targs = bt.segArgs[bt.segArgs.length - 1] ?? [];
  if (ft !== null && st!.typeParams.length > 0 && targs.length === st!.typeParams.length) {
    return substTypeParams(ft, st!.typeParams, [...targs], assocTraitLookup(dc.in.idx));
  }
  return ft;
};

/**
 * 被调表达式函数值类型唯一解析入口（D305 + D299）：
 * - 标识符：读 `env` 绑定类型（窄化后已是非空）；
 * - 字段路径：优先读 `env.get(placeKey(c))` 的路径窄化类型（如 `if h.f != null` / `if a.b.f != null`），
 *   再查显式声明字段类型（不抢占模块函数、静态关联宿主、`handle`/`arena` 内建方法或普通方法）；
 * - 其余任意表达式（下标 `a[0]`、调用结果 `mk()`、方法返回闭包 `h.get_f()`、去糖后括号等）：经 `synth` 统一按静态类型分类。
 */
export const resolveCalleeFnValue = (
  dc: DeclCheckCtx,
  c: Expr,
  env: ReadonlyMap<string, TypeExpr>,
): CalleeFnResolution => {
  if (c.kind === "IdentExpr") {
    return env.has(c.name) ? classifyFnType(dc, env.get(c.name)) : { kind: "other" };
  }
  if (c.kind === "FieldExpr") {
    if (modFnOf(dc, c) !== null || typeHostNameOf(dc, c.target, env) !== null) return { kind: "other" };
    const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
    if (bt0 === null) return { kind: "other" };
    if (bt0.kind === "TypeRef" && (bt0.ctor === "handle" || bt0.ctor === "raw")) return { kind: "other" };
    if (isArenaRef(bt0)) return { kind: "other" };
    const pk =
      c.target.kind === "IdentExpr" || c.target.kind === "SelfExpr" || c.target.kind === "FieldExpr"
        ? placeKey(c)
        : null;
    if (pk !== null && env.has(pk)) return classifyFnType(dc, env.get(pk));
    const ft = fieldDeclTyOf(dc, bt0, c.name);
    return ft !== null ? classifyFnType(dc, ft) : { kind: "other" };
  }
  return classifyFnType(dc, synth(dc, c, env));
};

/**
 * 具名 `error` 的合成方法族（core/04 §1.1 第 3、4 条；蓝图 `library/builtin/marker.jni` 的 `<error>` / `<error_parent>` 宿主）：
 * 成员查找与签名推导共用这一处（台账 D68）。`into_parent` 只在有变体带 `parent` 字段时合成；不是错误类型返回 undefined
 */
export const errorSynthMethod = (dc: DeclCheckCtx, host: string, name: string): ReturnType<typeof BUILTIN_METHODS.get> => {
  const d = dc.in.idx.enums.get(host);
  if (d === undefined || d.kind !== "ErrorDecl") return undefined;
  const own = BUILTIN_METHODS.get(`<error>.${name}`);
  if (own !== undefined) return own;
  const hasParent = d.variants.some((v) => v.recordPayload?.some((f) => f.name === "parent") ?? false);
  return hasParent ? BUILTIN_METHODS.get(`<error_parent>.${name}`) : undefined;
};

export interface SigResult {
  readonly params: readonly (TypeExpr | null)[];
  readonly paramModes?: readonly ("mut" | "own" | null)[];
  readonly ret: TypeExpr | null;
  readonly callee?: ResolvedCallee;
  readonly hasUndet?: boolean;
  readonly retHasUndet?: boolean;
  readonly overlappingProviders?: boolean;
}

export const sigOf = (
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  expected: TypeExpr | null = null,
  commit = false,
): SigResult | null => {
    if (e.kind !== "CallExpr") return null;
  const mk = memCallKind(dc, e);
  if (mk !== null) {
    const t0 = e.args[0]?.value ? synth(dc, e.args[0].value, env) : null;
    if (mk === "swap") {
      if (commit && t0 !== null) writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: [t0], recvDicts: false });
      return {
        params: [t0, t0],
        paramModes: ["mut", "mut"],
        ret: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr,
        callee: { kind: "builtin", recvMode: null, impure: true, label: "std.mem.swap" },
      };
    }
    if (mk === "replace") {
      if (commit && t0 !== null) writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: [t0], recvDicts: false });
      return { params: [t0, t0], paramModes: ["mut", "own"], ret: t0, callee: { kind: "builtin", recvMode: null, impure: true, label: "std.mem.replace" } };
    }
    if (t0 !== null) {
      const exp = expandTypeAlias(dc, t0) ?? t0;
      const inner = exp.kind === "TypeNullable" ? exp.inner : null;
      if (commit && inner !== null) writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: [inner], recvDicts: false });
    }
    return { params: [t0], paramModes: ["mut"], ret: t0, callee: { kind: "builtin", recvMode: null, impure: true, label: "std.mem.take" } };
  }
  const c = e.callee; // 模块限定的类型成员（`io.IoError.new()`）与本地 `IoError.new()` 同判：宿主经 hostNameOf 取
  if (c.kind === "IdentExpr") {
    // S1.6 B2 + D299：局部闭包 / fn 形参调用经唯一入口取非空函数签名（未窄化可空 fn 或非函数局部绑定不落入顶层同名函数）
    if (env.has(c.name)) {
      const localFn = resolveCalleeFnValue(dc, c, env);
      return localFn.kind === "callable" ? { params: localFn.fn.params, paramModes: localFn.fn.paramModes, ret: fullRet(localFn.fn.ret, e.span), callee: { kind: "indirect" } } : null;
    }
    const d = dc.in.idx.fns.get(identName(c));
    if (d) {
      const dModes = d.params.map((p) => p.mode);
      if (d.typeParams.length > 0) {
        // §10.7 第 2 项 + G-41：两阶段统一实例化——显式实参 > 期望类型 > 约束实参合一 > D116 可空回退 > 自然型回退
        const argInfo = callArgTys(dc, e.args, env);
        const inst = instantiateSig(dc, 
          e.span, c.name, d.typeParams, e.typeArgs,
          d.params.map((p) => p.type),
          argInfo.constrained,
          d.ret?.type ?? null, expected,
          argInfo.constrained.map((t) => t !== null),
          e.args.map((a) => {
              const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
            return v.kind === "CallExpr";
          }),
          argInfo.fallback,
        );
        const inferredArgs = inst.args;
        const hasUndet = inst.undet.some((x) => x);
        const retHasUndet = retUsesUndet(d.ret?.type ?? null, d.typeParams, inst.undet);
        if (commit && !reportUndetInst(dc, e, inst.undet)) {
          writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: inferredArgs, recvDicts: false });
        }
        const projLookup = assocTraitLookup(dc.in.idx);
        return {
          params: d.params.map((p) => (p.type ? (isBareUndetParam(p.type, d.typeParams, inst.undet) ? OPAQUE : substTypeParams(p.type, d.typeParams, inferredArgs, projLookup)) : null)),
          paramModes: dModes,
          ret: fullRet(d.ret && d.ret.type ? { ...d.ret, type: substTypeParams(d.ret.type, d.typeParams, inferredArgs, projLookup) } : null, e.span),
          callee: { kind: "fn", fn: d },
          ...(hasUndet ? { hasUndet: true } : {}),
          ...(retHasUndet ? { retHasUndet: true } : {}),
        };
      }
      return { params: d.params.map((p) => p.type), paramModes: dModes, ret: fullRet(d.ret, e.span), callee: { kind: "fn", fn: d } };
    }
    const b = BUILTIN_FUNCS.get(c.name);
    if (b) {
      checkBuiltinSigBounds(dc, b, "", "", c.name, e.typeArgs ?? [], e.span, true);
      const okRet = coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span);
      const bNonSelf = b.sig.params.filter((p) => !p.isSelf);
      return {
        params: bNonSelf.map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
        paramModes: bNonSelf.map((p) => p.mode ?? null),
        ret: wrapBuiltinRet(okRet, b.err, e.span),
        callee: { kind: "builtin", recvMode: null, label: c.name },
      };
    }
    // 测试区/驱动内建 `assert(c)`（台账 D268 / D269）：经单一判定确认未决议到局部绑定或用户声明
    if (isBuiltinAssertCall(e, env.has(c.name))) {
        return {
        params: [{ kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeExpr],
        paramModes: [null],
          ret: { kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr,
          callee: { kind: "builtin", recvMode: null, impure: true, label: "assert" },
      };
    }
      return null;
  }
  if (c.kind === "FieldExpr") {
    // S5b0-3：模块限定调用 `alias.f(...)` / `a.b.f(...)`——按 import 别名与已装载模块声明
    // 解析自由函数签名（原按外部不透明兜底，std.io.println 等 33 处语料假外部点）
    const mf = modFnOf(dc, c);
    if (mf !== null) {
      const mfModes = mf.params.map((p) => p.mode);
      if (mf.typeParams.length > 0) {
        const argInfo = callArgTys(dc, e.args, env);
        const inst = instantiateSig(dc, 
          e.span, c.name, mf.typeParams, e.typeArgs,
          mf.params.map((p) => p.type),
          argInfo.constrained,
          mf.ret?.type ?? null, expected,
          argInfo.constrained.map((t) => t !== null),
          e.args.map((a) => {
            const v = a.value.kind === "OwnExpr" ? a.value.inner : a.value;
            return v.kind === "CallExpr";
          }),
          argInfo.fallback,
        );
        const inferredArgs = inst.args;
        const hasUndet = inst.undet.some((x) => x);
        const retHasUndet = retUsesUndet(mf.ret?.type ?? null, mf.typeParams, inst.undet);
        if (commit && !reportUndetInst(dc, e, inst.undet)) {
          writeCallInst(e, { recvTy: null, implArgs: [], dictArgs: inferredArgs, recvDicts: false });
        }
        const projLookup = assocTraitLookup(dc.in.idx);
        return {
          params: mf.params.map((p) => (p.type ? (isBareUndetParam(p.type, mf.typeParams, inst.undet) ? OPAQUE : substTypeParams(p.type, mf.typeParams, inferredArgs, projLookup)) : null)),
          paramModes: mfModes,
          ret: fullRet(mf.ret && mf.ret.type ? { ...mf.ret, type: substTypeParams(mf.ret.type, mf.typeParams, inferredArgs, projLookup) } : null, e.span),
          callee: { kind: "fn", fn: mf },
          ...(hasUndet ? { hasUndet: true } : {}),
          ...(retHasUndet ? { retHasUndet: true } : {}),
        };
      }
      return { params: mf.params.map((p) => p.type), paramModes: mfModes, ret: fullRet(mf.ret, e.span), callee: { kind: "fn", fn: mf } };
    }
    // 二次复验 R-M4：字面量接收者按自然型取宿主（`"abc".len()` → literal）
    const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
    // 句柄不脱壳：只有闭集内建方法；`borrow T`（guard）透明投射到 `T`（next/05 §4.1，P-20 裁定 4）
    if (bt0?.kind === "TypeRef" && bt0.ctor === "handle") {
      if (c.name === "fmt_debug") {
        const outTy: TypeExpr = { kind: "TypeDyn", mode: "mut", target: { kind: "TypeName", path: ["FmtWrite"], segArgs: [[]], span: e.span }, span: e.span };
        return { params: [outTy], paramModes: ["mut"], ret: wrapBuiltinRet({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, "FmtError", e.span), callee: { kind: "builtin", recvMode: null, label: "fmt_debug" } };
      }
      const hs = handleMethodSig(bt0, c.name, e.span);
      return hs !== null
        ? { ...hs, callee: { kind: "builtin", recvMode: null, ...(c.name === "get_mut" ? { impure: true } : {}), label: `handle.${c.name}` } }
        : null;
    }
    // S2.3-1a/1b/1d：arena 胖指针方法经 BASE_BUILTIN_INDEX 消费 arena.jni（内建闭集优先；非内建方法在下方剥壳解析 T 签名）
    if (isArenaRef(bt0)) {
      const asig = arenaBuiltinMethodSig(dc, bt0, c.name, e.span);
      if (asig !== null) {
        return {
          params: asig.params,
          paramModes: asig.paramModes,
          ret: asig.ret,
          callee: { kind: "builtin", recvMode: null, ...(c.name === "get_mut" || c.name === "set" ? { impure: true } : {}), label: `arena.${c.name}` },
        };
      }
      // 只读 arena 调 get_mut/set 已由 checkArenaMethodCall 报 E0324/E0323，仍合成等价返回签名避免外层链式调用级联误报 E0348
      if (!isArenaMut(bt0) && (c.name === "get_mut" || c.name === "set")) {
        const mutSig = arenaBuiltinMethodSig(dc, { ...bt0, params: ["mut"] }, c.name, e.span);
        if (mutSig !== null) {
          return {
            params: mutSig.params,
            paramModes: mutSig.paramModes,
            ret: mutSig.ret,
            callee: { kind: "builtin", recvMode: null, impure: true, label: `arena.${c.name}` },
          };
        }
        return null;
      }
    }
    if (isGcRef(bt0)) {
      const gsig = gcBuiltinMethodSig(dc, bt0, c.name, e.span, (inner, bound) =>
        satisfiesTrait(dc, inner, bound, dc.state.ctx.typeParams, dc.state.ctx.typeParamSets),
      );
      if (gsig !== null) return { ...gsig, callee: { kind: "builtin", recvMode: null, label: `gc.${c.name}` } };
      if (isGcWeak(bt0)) return null;
    }
    if (isRawRef(bt0)) {
      const rsig = rawBuiltinMethodSig(dc, bt0, c.name, e.typeArgs ?? [], e.span);
      return rsig !== null
        ? {
            params: rsig.params,
            paramModes: rsig.paramModes,
            ret: rsig.ret,
            callee: { kind: "builtin", recvMode: null, ...(RAW_UNSAFE_METHODS.has(c.name) ? { impure: true } : {}), label: `raw.${c.name}` },
          }
        : null;
    }
    // S2.3-1a：prelude BumpArena 实例方法经 BASE_BUILTIN_INDEX 消费 arena.jni（用户同名 struct 遮蔽时走上方用户路径）
    if (bt0?.kind === "TypeName" && nomName(bt0) === "BumpArena" && !dc.in.idx.structs.has("BumpArena")) {
      const bm = lookupBumpArenaMethod(c.name, false);
      if (bm !== null) {
        const bmNonSelf = bm.params.filter((p) => !p.isSelf);
        const rawParams = bmNonSelf.map((p) => p.type);
        const bmModes = bmNonSelf.map((p) => p.mode);
        const rawRet = bm.ret?.type ?? null;
        if (bm.typeParams.length > 0) {
          // 去重口径（P-33 §9.3 / §9.6 #6）：先不带约束合一出 T，再用 checkArenaStorableArg 区分具体 E0327（同行不双报）与泛型 E0515
          const unBoundedTps = bm.typeParams.map((tp) => ({ ...tp, bounds: null, unionBounds: null }));
          const argInfo = callArgTys(dc, e.args, env);
          const mArgs = instantiateSig(
            dc,
            e.span,
            `BumpArena.${c.name}`,
            unBoundedTps,
            e.typeArgs,
            rawParams,
            argInfo.constrained,
            rawRet,
            expected,
            undefined,
            undefined,
            argInfo.fallback,
          ).args;
          if (mArgs.length > 0 && mArgs[0] !== undefined) {
            checkArenaStorableArg(
              dc,
              mArgs[0],
              e.span,
              dc.state.ctx.typeParams,
              dc.in.predIx,
              (ty) => satisfiesTrait(dc, ty, "ArenaStorable", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets),
              `\`BumpArena.${c.name}\` 的元素类型`,
              true,
            );
          }
          const bmSelfMode = bm.params.find((p) => p.isSelf)?.mode ?? null;
          return {
            params: rawParams.map((pt) => (pt !== null ? substTypeParams(pt, bm.typeParams, mArgs) : null)),
            paramModes: bmModes,
            ret: fullRet(bm.ret !== null && rawRet !== null ? { ...bm.ret, type: substTypeParams(rawRet, bm.typeParams, mArgs) } : bm.ret, e.span),
            callee: { kind: "builtin", recvMode: bmSelfMode, impure: true, label: `BumpArena.${c.name}` },
          };
        }
        return {
          params: rawParams,
          paramModes: bmModes,
          ret: fullRet(bm.ret, e.span),
          callee: { kind: "builtin", recvMode: bm.params.find((p) => p.isSelf)?.mode ?? null, impure: true, label: `BumpArena.${c.name}` },
        };
      }
    }
    const bt = bt0?.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow" || bt0.ctor === "arena" || isStrongGc(bt0)) ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
    const recvKey: string | null = recvKeyOf(bt);
    let recvTargs: readonly TypeExpr[] = [];
    let dynTrait: string | null = null;
    if (bt?.kind === "TypeName") {
      recvTargs = bt.segArgs[bt.segArgs.length - 1] ?? [];
    } else if (bt?.kind === "TypeSlice") {
      recvTargs = [bt.elem];
    } else if (bt?.kind === "TypeArray") {
      recvTargs = [bt.elem];
    } else if (bt?.kind === "TypeNullable") {
      recvTargs = [bt.inner];
    } else if (bt?.kind === "TypeDyn") {
      dynTrait = nomName(bt.target);
    }
    // S1.3：dyn/heap dyn 接收者 → trait 成员签名（self 已剔除）
      if (dynTrait !== null) {
      if (c.name === "dyn_type_id") return { params: [], paramModes: [], ret: U64, callee: { kind: "builtin", recvMode: null, label: "dyn.dyn_type_id" } };
      const tm = dc.in.idx.traits.get(dynTrait)?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === c.name);
      if (tm) {
        const tmNonSelf = tm.params.filter((p) => !p.isSelf);
        const tmModes = tmNonSelf.map((p) => p.mode);
        // R7-B2：dyn 分派的泛型方法也走统一实例化——方法层字典由调用点注解传给 rt.call，
        // impl 层字典运行期取自接收者值（recvDicts）
        if (tm.typeParams.length > 0) {
          const subbedP = tmNonSelf.map((p) => p.type);
          const subbedR = tm.ret?.type ?? null;
          const argInfo = callArgTys(dc, e.args, env);
          const mInst = instantiateSig(dc, e.span, `dyn ${dynTrait}.${c.name}`, tm.typeParams, e.typeArgs,
            subbedP,
            argInfo.constrained,
            subbedR, expected, undefined, undefined, argInfo.fallback);
          const mArgs = mInst.args;
          const hasUndet = mInst.undet.some((x) => x);
          const retHasUndet = retUsesUndet(subbedR, tm.typeParams, mInst.undet);
          if (commit && !reportUndetInst(dc, e, mInst.undet)) {
            writeCallInst(e, { recvTy: bt0 ?? bt ?? null, implArgs: [], dictArgs: mArgs, recvDicts: true, traitDeclKey: dc.in.idx.traitDeclKeys.get(dynTrait) ?? dynTrait });
          }
          const projLookup = assocTraitLookup(dc.in.idx);
          return {
            params: subbedP.map((pt) => (pt !== null ? (isBareUndetParam(pt, tm.typeParams, mInst.undet) ? OPAQUE : substTypeParams(pt, tm.typeParams, mArgs, projLookup)) : null)),
            paramModes: tmModes,
            ret: fullRet(tm.ret !== null
              ? { ...tm.ret, type: subbedR !== null ? substTypeParams(subbedR, tm.typeParams, mArgs, projLookup) : tm.ret.type }
              : null, e.span),
            callee: { kind: "trait_method", fn: tm, traitKey: dynTrait, isDyn: true },
            ...(hasUndet ? { hasUndet: true } : {}),
            ...(retHasUndet ? { retHasUndet: true } : {}),
          };
        }
        // 非泛型 dyn 方法单趟直接写注解（dictArgs 空；设计卡 FC-R3-4 携带稳定 traitDeclKey）
        if (commit) writeCallInst(e, { recvTy: bt0 ?? bt ?? null, implArgs: [], dictArgs: [], recvDicts: true, traitDeclKey: dc.in.idx.traitDeclKeys.get(dynTrait) ?? dynTrait });
        return { params: tmNonSelf.map((p) => p.type), paramModes: tmModes, ret: fullRet(tm.ret, e.span), callee: { kind: "trait_method", fn: tm, traitKey: dynTrait, isDyn: true } };
      }
    }
    const absRecv = bt !== null && bt !== undefined ? abstractBoundsOf(dc, bt) : null;
    if (absRecv !== null && bt !== null && bt !== undefined && bt0 !== null && bt0 !== undefined) {
      if (c.name === "dyn_type_id") return { params: [], paramModes: [], ret: U64, callee: { kind: "builtin", recvMode: null, label: "dyn_type_id" } };
      const tmHit = findTraitBoundMethodInSet(dc, absRecv.traitKeys, c.name, false);
      if (tmHit !== null) {
        const tm = tmHit.fn;
        const tmModes = tm.params.filter((p) => !p.isSelf).map((p) => p.mode);
        const tmStableTrait = dc.in.idx.traitDeclKeys.get(tmHit.traitKey) ?? tmHit.traitKey;
        const { params: subbedP, ret: okRet } = boundMemberSig(tm, bt, tmStableTrait);
        const recvLabel = showType(dc, bt);
        // R7-B2：bound 接收者的泛型方法统一实例化并记注解（impl 字典取自接收者值）
        if (tm.typeParams.length > 0) {
          const argInfo = callArgTys(dc, e.args, env);
          const mInst = instantiateSig(dc, e.span, `${recvLabel}.${c.name}`, tm.typeParams, e.typeArgs,
            subbedP,
            argInfo.constrained,
            okRet, expected, undefined, undefined, argInfo.fallback);
          const mArgs = mInst.args;
          const hasUndet = mInst.undet.some((x) => x);
          const retHasUndet = retUsesUndet(okRet, tm.typeParams, mInst.undet);
          if (commit && !reportUndetInst(dc, e, mInst.undet)) {
            writeCallInst(e, { recvTy: bt0, implArgs: [], dictArgs: mArgs, recvDicts: true, traitDeclKey: dc.in.idx.traitDeclKeys.get(tmHit.traitKey) ?? tmHit.traitKey });
          }
          const projLookup = assocTraitLookup(dc.in.idx);
          return {
            params: subbedP.map((pt) => (pt !== null ? (isBareUndetParam(pt, tm.typeParams, mInst.undet) ? OPAQUE : substTypeParams(pt, tm.typeParams, mArgs, projLookup)) : null)),
            paramModes: tmModes,
            ret: fullRet(tm.ret !== null
              ? { ...tm.ret, type: okRet !== null ? substTypeParams(okRet, tm.typeParams, mArgs, projLookup) : tm.ret.type }
              : null, e.span),
            callee: { kind: "trait_method", fn: tm, traitKey: tmHit.traitKey, isDyn: false },
            ...(hasUndet ? { hasUndet: true } : {}),
            ...(retHasUndet ? { retHasUndet: true } : {}),
          };
        }
        const ret = tm.ret?.error && okRet
          ? ({ kind: "TypeResult", ok: okRet, error: tm.ret.error, span: e.span } as TypeExpr)
          : okRet;
        // 非泛型 bound 方法（含 trait 默认体内的抽象 Self.m()）单趟直接写注解（dictArgs 空 + 稳定 traitDeclKey）
        if (commit) writeCallInst(e, { recvTy: bt0, implArgs: [], dictArgs: [], recvDicts: true, traitDeclKey: dc.in.idx.traitDeclKeys.get(tmHit.traitKey) ?? tmHit.traitKey });
        return {
          params: subbedP,
          paramModes: tmModes,
          ret,
          callee: { kind: "trait_method", fn: tm, traitKey: tmHit.traitKey, isDyn: false },
        };
      }
      const cs = !absRecv.isProj && recvKey !== null ? dc.state.ctx.typeParamSets.get(recvKey) : undefined;
      if (cs !== undefined && cs.size > 0) {
        const tsRes = typeSetMethodSig(dc, e, c.name, recvKey!, cs, bt0, env, expected, commit);
        if (tsRes.hit) return tsRes.sig;
      }
    }
    if (recvKey !== null) {
      // P-24/R8：impl 实体级选择——按完整目标模式匹配接收者类型（`impl Pr<Y,X>`、嵌套/数组/元组目标）
      const recvTySel = bt ?? bt0;
      const sel = recvTySel !== null && recvTySel !== undefined ? pickProvider(dc.in.idx, { kind: "member", name: c.name }, recvTySel) : null;
      const m = sel?.prov.fn ?? null;
      if (sel !== null && m !== null) {
        // 设计卡 §3.4：选中提供者之后的成员调用签名只有一处（方法调用与用户算符共用）
        const ms = memberCallSig(dc, sel, { ty: bt, noteTy: bt0 },
          {
            node: e,
            typeArgs: e.typeArgs,
            argTys: () => callArgTys(dc, e.args, env).constrained,
            fallbackArgTys: () => callArgTys(dc, e.args, env).fallback,
            expected,
            commit,
          },
          e.span, true)!;
        return { ...ms, callee: { kind: "fn", fn: ms.fn } };
      }
      if (sel === null && recvTySel !== null && recvTySel !== undefined) {
        const rb = recvBucketOf(recvTySel, dc.in.idx.typeAliases, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);
        const hasCands =
          (rb !== null && (dc.in.idx.memberCands.get(`${rb}.${c.name}`)?.length ?? 0) > 0) ||
          (dc.in.idx.memberCands.get(`*.${c.name}`)?.length ?? 0) > 0;
          if (hasCands) {
            diag(dc, E0339, `类型 \`${showType(dc, recvTySel)}\` 没有方法 \`${c.name}\`（已声明的 impl 目标不覆盖本实例）`, e.span);
          // 台账 D191：E0339 是唯一报点，返回“签名不可见”（null：调用处不再按实参个数判 E0346，实参按 OPAQUE 判），与算符路径一致
          return null;
          }
      }
      const b = BUILTIN_METHODS.get(`${recvKey}.${c.name}`) ?? errorSynthMethod(dc, recvKey, c.name);
      if (b) {
        const allTargs = [...recvTargs, ...(e.typeArgs ?? [])];
        const recvLabel = bt !== null && bt !== undefined ? showType(dc, bt) : recvKey;
        checkBuiltinSigBounds(dc, b, recvKey, recvLabel, c.name, allTargs, e.span, true);
        const okRet = coreToTypeExprOpt(b.sig.ret, allTargs, b.sig.typeParams, e.span);
        const bNonSelf = b.sig.params.filter((p) => !p.isSelf);
        const bSelfMode = b.sig.params.find((p) => p.isSelf)?.mode ?? null;
        return {
          params: bNonSelf.map((p) => coreToTypeExprOpt(p.ty, allTargs, b.sig.typeParams, e.span)),
          paramModes: bNonSelf.map((p) => p.mode ?? null),
          ret: wrapBuiltinRet(okRet, b.err, e.span),
          callee: {
            kind: "builtin",
            recvMode: bSelfMode,
            ...(c.name === "as_ptr" || c.name === "as_mut_ptr" ? { impure: true } : {}),
            label: `${recvKey}.${c.name}`,
          },
        };
      }
    }
    if (bt0 !== null && bt0 !== undefined) {
      if (c.name === "hash" && satisfiesTrait(dc, bt0, "Hash", dc.state.ctx.typeParams)) {
        return { params: [], paramModes: [], ret: { kind: "TypeName", path: ["u32"], segArgs: [[]], span: e.span } as TypeExpr, callee: { kind: "builtin", recvMode: null, label: "hash" } };
      }
      if (c.name === "eq" && satisfiesTrait(dc, bt0, "Eq", dc.state.ctx.typeParams)) {
        return { params: [bt0], paramModes: [null], ret: { kind: "TypeName", path: ["bool"], segArgs: [[]], span: e.span } as TypeExpr, callee: { kind: "builtin", recvMode: null, label: "eq" } };
      }
      if (c.name === "cmp" && satisfiesTrait(dc, bt0, "Ord", dc.state.ctx.typeParams)) {
        return { params: [bt0], paramModes: [null], ret: { kind: "TypeName", path: ["Ordering"], segArgs: [[]], span: e.span } as TypeExpr, callee: { kind: "builtin", recvMode: null, label: "cmp" } };
      }
      if (c.name === "clone" && satisfiesTrait(dc, bt0, "Clone", dc.state.ctx.typeParams)) {
        return { params: [], paramModes: [], ret: bt0, callee: { kind: "builtin", recvMode: null, label: "clone" } };
      }
      if (c.name === "fmt_display" && satisfiesTrait(dc, bt0, "Display", dc.state.ctx.typeParams)) {
        const outTy: TypeExpr = { kind: "TypeDyn", mode: "mut", target: { kind: "TypeName", path: ["FmtWrite"], segArgs: [[]], span: e.span }, span: e.span };
        return { params: [outTy], paramModes: ["mut"], ret: wrapBuiltinRet({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, "FmtError", e.span), callee: { kind: "builtin", recvMode: null, label: "fmt_display" } };
      }
      if (c.name === "to_string" && satisfiesTrait(dc, bt0, "Display", dc.state.ctx.typeParams)) {
        return { params: [], paramModes: [], ret: { kind: "TypeName", path: ["String"], segArgs: [[]], span: e.span } as TypeExpr, callee: { kind: "builtin", recvMode: null, label: "to_string" } };
      }
      if (c.name === "fmt_debug" && satisfiesTrait(dc, bt0, "Debug", dc.state.ctx.typeParams)) {
        const outTy: TypeExpr = { kind: "TypeDyn", mode: "mut", target: { kind: "TypeName", path: ["FmtWrite"], segArgs: [[]], span: e.span }, span: e.span };
        return { params: [outTy], paramModes: ["mut"], ret: wrapBuiltinRet({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, "FmtError", e.span), callee: { kind: "builtin", recvMode: null, label: "fmt_debug" } };
      }
      if (c.name === "write_str" && satisfiesTrait(dc, bt0, "FmtWrite", dc.state.ctx.typeParams)) {
        return { params: [{ kind: "TypeName", path: ["str"], segArgs: [[]], span: e.span } as TypeExpr], paramModes: [null], ret: wrapBuiltinRet({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, "FmtError", e.span), callee: { kind: "builtin", recvMode: "mut", label: "write_str" } };
      }
      if (c.name === "write_char" && satisfiesTrait(dc, bt0, "FmtWrite", dc.state.ctx.typeParams)) {
        return { params: [{ kind: "TypeName", path: ["char"], segArgs: [[]], span: e.span } as TypeExpr], paramModes: [null], ret: wrapBuiltinRet({ kind: "TypeName", path: ["void"], segArgs: [[]], span: e.span } as TypeExpr, "FmtError", e.span), callee: { kind: "builtin", recvMode: "mut", label: "write_char" } };
      }
      // S2.1b-3 复验 B5 + D299：fn 类型字段被调（`w.hf(n)` / 窄化后的 `h.f(n)`）经唯一入口取非空函数签名
      const fieldFn = resolveCalleeFnValue(dc, c, env);
      if (fieldFn.kind === "callable") return { params: fieldFn.fn.params, paramModes: fieldFn.fn.paramModes, ret: fullRet(fieldFn.fn.ret, e.span), callee: { kind: "indirect" } };
    }
    // 关联路径调用 E.V(...) / Vec.new() / T.default()：先试变体载荷，再试类型形参关联函数与内建关联函数
    const hostName0 = typeHostNameOf(dc, c.target, env);
    if (hostName0 !== null) {
      const resolvedHost = resolveTypeHost(dc, hostName0);
      const host = resolvedHost.host;
      const exactArgs =
        resolvedHost.exactType !== null && resolvedHost.exactType.kind === "TypeName"
          ? lastTypeArgs(resolvedHost.exactType)
          : [];
      if (dc.state.ctx.typeParams.has(host)) {
        const tpTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: e.span };
        const tmHit = findTraitBoundMethodWithTrait(dc, host, c.name, true);
        if (tmHit !== null) {
          const tm = tmHit.fn;
          const tmModes = tm.params.map((p) => p.mode);
          const projLookup = assocTraitLookup(dc.in.idx);
          // R8：方法层泛型 `T.mg<U>()` 同走统一实例化——字典实参记 dictArgs，
          // impl 层由运行期从 td.instanceDicts 恢复（recvDicts）
          const tmStableTrait = dc.in.idx.traitDeclKeys.get(tmHit.traitKey) ?? tmHit.traitKey;
          const patParams = tm.params.map((p) => substSelf(p.type, tpTy, tmStableTrait));
          const retPat = substSelf(tm.ret?.type ?? null, tpTy, tmStableTrait);
          const mInst = tm.typeParams.length > 0
            ? (() => {
                const argInfo = callArgTys(dc, e.args, env);
                return instantiateSig(dc, 
                  e.span, `${host}.${c.name}`, tm.typeParams, e.typeArgs,
                  patParams,
                  argInfo.constrained,
                  retPat, expected, undefined, undefined, argInfo.fallback);
              })()
            : { args: [] as readonly TypeExpr[], undet: [] as readonly boolean[] };
          const mArgs = mInst.args;
          const hasUndet = mInst.undet.some((x) => x);
          const retHasUndet = retUsesUndet(retPat, tm.typeParams, mInst.undet);
          if (commit && !reportUndetInst(dc, e, mInst.undet)) {
            writeCallInst(e, { recvTy: tpTy, implArgs: [], dictArgs: mArgs, recvDicts: true, traitDeclKey: dc.in.idx.traitDeclKeys.get(tmHit.traitKey) ?? tmHit.traitKey });
          }
          const okRet0 = retPat !== null ? substTypeParams(retPat, tm.typeParams, mArgs, projLookup) : null;
          const okRet = tm.ret !== null && retPat !== null && okRet0 === null
            ? substSelf(tm.ret.type ?? null, tpTy, tmStableTrait)
            : okRet0 ?? retPat;
          const ret = tm.ret?.error && okRet
            ? ({ kind: "TypeResult", ok: okRet, error: tm.ret.error, span: e.span } as TypeExpr)
            : okRet;
          return {
            params: patParams.map((pt) => (pt !== null ? (isBareUndetParam(pt, tm.typeParams, mInst.undet) ? OPAQUE : substTypeParams(pt, tm.typeParams, mArgs, projLookup)) : null)),
            paramModes: tmModes,
            ret,
            callee: { kind: "trait_method", fn: tm, traitKey: tmHit.traitKey, isDyn: false },
            ...(hasUndet ? { hasUndet: true } : {}),
            ...(retHasUndet ? { retHasUndet: true } : {}),
          };
        }
        const csAssoc = dc.state.ctx.typeParamSets.get(host);
        if (csAssoc !== undefined && csAssoc.size > 0) {
          const tsAssoc = typeSetAssocFuncSig(dc, e, c.name, host, csAssoc, tpTy);
          if (tsAssoc.hit) return tsAssoc.sig;
        }
      }
      const v = dc.in.idx.variants.get(`${host}.${c.name}`) ?? dc.in.idx.variants.get(c.name);
      if (v?.variant.tuplePayload) {
        const payload = v.variant.tuplePayload;
        const ownerTps = v.owner.kind === "EnumDecl" ? v.owner.typeParams : [];
        if (ownerTps.length === 0) {
            return {
            params: payload,
            ret: variantOwnerTypeName(v, [], e.span),
            callee: { kind: "ctor" },
          };
        }
        // §10.7 第 2 项（R5-B5）：变体实参按统一实例化——期望类型优先（`O.S(1)` 进 `O<u8>` 字面量按 u8 定向），
        // 部分推出只填对应形参位（`Q<A,C>` 的 `Q.X(true)` 进 `Q<i64,bool>` 由期望类型全绑）
        const ownerPat: TypeExpr = variantOwnerTypeName(
          v,
          ownerTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr)),
          e.span,
        );
          const argInfo = callArgTys(dc, e.args, env);
          const explicitVariantArgs =
            (e.typeArgs?.length ?? 0) > 0
              ? e.typeArgs
              : exactArgs.length === ownerTps.length
                ? exactArgs
                : e.typeArgs;
          const inst = instantiateSig(dc, 
            e.span, `${v.ownerName}.${c.name}`, ownerTps, explicitVariantArgs,
            payload,
            argInfo.constrained,
            ownerPat, expected, undefined, undefined, argInfo.fallback,
          );
        const resolved = inst.args;
        const hasUndet = inst.undet.some((x) => x);
        const retHasUndet = retUsesUndet(ownerPat, ownerTps, inst.undet);
        // 元组变体构造的属主实参单趟直接写入 e.inst.ctor
        if (commit && !reportUndetInst(dc, e, inst.undet)) {
          writeCtorInst(e, resolved);
        }
        const projLookup = assocTraitLookup(dc.in.idx);
        return {
          params: payload.map((p) => (isBareUndetParam(p, ownerTps, inst.undet) ? OPAQUE : substTypeParams(p, ownerTps, resolved, projLookup))),
          ret: variantOwnerTypeName(v, resolved, e.span),
          callee: { kind: "ctor" },
          ...(hasUndet ? { hasUndet: true } : {}),
          ...(retHasUndet ? { retHasUndet: true } : {}),
        };
      }
      // S1.6 B2 + D494 / D454：用户关联函数 T.f(...)（经统一入口 filterStaticAssocProviders 按完整别名类型实参筛选并绑定 theta）
      {
        // P-24 IT-5（用户裁定 2026-11-04）：`W.mk()` 不写类型实参（现行文法不接受 `W<u8>.mk()`）。
        // 候选包括固有 impl 与 trait impl 的提供者（viaDefault 默认体除外，仍报 E0348）——
        // 当类型头为具体值别名（`type B = Bx<bool>`）时按完整目标类型严格筛选并绑定 impl 形参 theta（同时关闭 D494 与 D454）；
        // 唯一候选按期望类型绑定余下 impl 形参；多候选按期望类型与返回类型筛选，仍不唯一 → E0518
        let selProv: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> } | null = null;
        let soloProv: ImplProvider | null = null;
        const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
        const hostBucket = normHead(host, pb);
        const filtered = filterStaticAssocProviders(dc.in.idx, resolvedHost, c.name);
        if (filtered.length > 1) {
          const expE = expandTypeAlias(dc, expected);
          const fitting: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr> }[] = [];
          for (const hit of filtered) {
            const prov = hit.prov;
            const r = prov.fn.ret?.type ?? null;
            if (r === null || expE === null) continue;
            const rS = substSelf(r, prov.entity.forType) ?? r;
            const tpSet = new Set(prov.entity.tps);
            const theta = new Map<string, TypeExpr>(hit.theta);
            const evc = dc.in.idx.typeQueryContext.evalConstInt;
            if (matchPat(patOfType(rS, tpSet, dc.in.idx.typeAliases, undefined, undefined, pb, evc), expE, theta, tpSet, dc.in.idx.typeAliases, pb, evc)) {
              fitting.push({ prov, theta });
            }
          }
          if (fitting.length !== 1) {
            // 设计卡 FC-10（单趟多候选关联函数失败关闭）：期望收敛后不唯一，非两两重叠当场报 E0518，重叠不叠报
            const ents = filtered.map((h) => h.prov.entity);
            let overlap = ents.length >= 2;
            for (let i = 0; overlap && i < ents.length; i++) {
              for (let j = i + 1; j < ents.length; j++) {
                if (!unifyPat(ents[i]!.target, ents[j]!.target, new Map())) {
                  overlap = false;
                  break;
                }
              }
            }
            if (commit) {
              if (!overlap) {
                const disp = resolvedHost.exactType !== null ? showType(dc, resolvedHost.exactType) : host;
                diag(dc, E0518, `经类型头 \`${disp}\` 调用关联函数 \`${c.name}\` 时有 ${filtered.length} 个 impl 目标可匹配，期望类型与返回类型不能唯一选定其中一个`, e.callee.span);
              } else {
                return { params: [], ret: null, overlappingProviders: true };
              }
            }
            return null;
          }
          selProv = fitting[0]!;
        } else if (filtered.length === 1) {
          const hit = filtered[0]!;
          if (resolvedHost.exactType !== null || hit.prov.entity.tps.length === 0) {
            selProv = { prov: hit.prov, theta: hit.theta };
          } else {
            soloProv = hit.prov;
          }
        }
        // 具体值别名或泛型别名模板未命中任何 impl 提供者时严禁回退扁平 idx.methods（防错选不匹配的 impl）
        const am =
          selProv !== null
            ? selProv.prov.fn
            : soloProv !== null
              ? soloProv.fn
              : resolvedHost.exactType === null && resolvedHost.genericAlias === null
                ? (dc.in.idx.methods.get(`${host}.${c.name}`) ?? dc.in.idx.methods.get(`${hostBucket}.${c.name}`))
                : undefined;
        if (am !== undefined && !am.params.some((p) => p.isSelf)) {
          const amModes = am.params.map((p) => p.mode);
          // R5-B2：关联函数同样实例化——`Self` 优先按选定 impl 的目标类型展开，再代入 impl 形参
          const impl = selProv !== null ? selProv.prov.entity.decl : soloProv?.entity.decl ?? dc.in.idx.methodImpls.get(`${host}.${c.name}`) ?? dc.in.idx.methodImpls.get(`${hostBucket}.${c.name}`);
          const ownerDecl2 = dc.in.idx.structs.get(host) ?? dc.in.idx.enums.get(host);
          const implTps = impl !== undefined && impl.typeParams.length > 0
            ? impl.typeParams
            : (ownerDecl2 !== undefined && "typeParams" in ownerDecl2 ? ownerDecl2.typeParams : []);
          const hostInst: TypeExpr =
            selProv !== null
              ? selProv.prov.entity.forType
              : soloProv !== null
                ? soloProv.entity.forType
                : ({
                    kind: "TypeName", path: [host],
                    segArgs: [implTps.map((tp) => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))],
                    span: e.span,
                  } as TypeExpr);
          const projLookup = assocTraitLookup(dc.in.idx);
          const implTraitKey = impl !== undefined && impl.forType !== null ? nomName(impl.target) : undefined;
          const patParams = am.params.map((p) => substSelf(p.type, hostInst, implTraitKey));
          const retPat = substSelf(am.ret?.type ?? null, hostInst, implTraitKey);
          const combined = [
            ...am.typeParams,
            ...implTps.filter((tp) => !am.typeParams.some((a) => a.name === tp.name)),
          ];
          if (selProv !== null) {
            // 宿主实参已定 impl 实体：impl 形参取实体 tps（与方法路径一致——`impl W<i32>` 的
            // 派生名是 `i32`，非宿主结构体的 `T`）+ 匹配环境 theta，只实例化方法层形参；
            // 具体 impl（entity.tps 空）的 impl 层字典即宿主实参本身（`W<i32>.mk()` → [i32]）
            const entity = selProv.prov.entity;
            if (commit && entity.tps.length > 0 && resolvedHost.exactType !== null) {
              const boundFails = implBoundFailures(dc, entity, selProv.theta, dc.state.ctx.typeParams, -1, true);
              const hostDisp = showType(dc, resolvedHost.exactType);
              for (const f of boundFails) {
                diag(
                  dc,
                  E0515,
                  f.bound === null
                    ? `类型头 \`${hostDisp}\` 的实参 \`${showType(dc, f.arg)}\` 不在 impl 形参 \`${f.tp.name}\` 的候选类型集内`
                    : `类型头 \`${hostDisp}\` 的实参 \`${showType(dc, f.arg)}\` 不满足 impl 形参 \`${f.tp.name}: ${f.bound}\` 约束`,
                  e.span,
                );
              }
            }
            const eTps: readonly TypeParam[] = entity.tps.map(
              (n) => impl?.typeParams.find((tp) => tp.name === n) ?? ({ kind: "TypeParam", name: n, bounds: [], span: e.span } as TypeParam));
            const iArgs: TypeExpr[] = eTps.length > 0
              ? eTps.map((tp) =>
                  selProv.theta.get(tp.name) ??
                  ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: e.span } as TypeExpr))
              : [...(entity.forType.kind === "TypeName" ? lastTypeArgs(entity.forType) : [])];
            const subI = (pt: TypeExpr | null): TypeExpr | null =>
              pt !== null ? substTypeParams(pt, eTps, iArgs, projLookup) : pt;
            const mInst = am.typeParams.length > 0
              ? (() => {
                  const argInfo = callArgTys(dc, e.args, env);
                  return instantiateSig(dc, 
                    e.span, `${host}.${c.name}`, am.typeParams, e.typeArgs,
                    patParams.map(subI),
                    argInfo.constrained,
                    subI(retPat), expected, undefined, undefined, argInfo.fallback);
                })()
              : { args: [] as readonly TypeExpr[], undet: [] as readonly boolean[] };
            const mArgs = mInst.args;
            const implPh = eTps.length > 0
              ? eTps.map((tp) => selProv.theta.get(tp.name) === undefined && patVarsOf(entity.target).has(tp.name))
              : iArgs.map(() => false);
            const phAll = [
              ...implPh,
              ...mInst.undet,
            ];
            const hasUndet = phAll.some((x) => x);
            const retHasUndet =
              retUsesUndet(subI(retPat), am.typeParams, mInst.undet) ||
              (eTps.length > 0 && retUsesUndet(retPat, eTps, implPh));
            if (commit && !reportUndetInst(dc, e, phAll)) {
              writeCallInst(e, {
                recvTy: null,
                implArgs: iArgs,
                dictArgs: mArgs,
                recvDicts: false,
                implId: implIdOf(selProv.prov.coveredByInherent?.entity ?? entity),
                implModKey: entity.modKey,
                traitDeclKey: traitDeclKeyOfImpl(entity.decl),
                viaDefault: selProv.prov.viaDefault,
                ...(selProv.prov.providerFn !== undefined ? { providerFn: selProv.prov.providerFn } : {}),
              });
            }
            return {
              params: patParams.map((pt) => {
                const s = subI(pt);
                return s !== null ? (isBareUndetParam(s, am.typeParams, mInst.undet) ? OPAQUE : substTypeParams(s, am.typeParams, mArgs, projLookup)) : null;
              }),
              paramModes: amModes,
              ret: fullRet(am.ret !== null
                ? { ...am.ret, type: (() => { const s = subI(retPat); return s !== null ? substTypeParams(s, am.typeParams, mArgs, projLookup) : am.ret.type; })() }
                : null, e.span),
              callee: { kind: "fn", fn: am },
              ...(hasUndet ? { hasUndet: true } : {}),
              ...(retHasUndet ? { retHasUndet: true } : {}),
            };
          }
          if (combined.length > 0) {
            const argInfo = callArgTys(dc, e.args, env);
            const inst = instantiateSig(dc, 
              e.span, `${host}.${c.name}`, combined, e.typeArgs,
              patParams,
              argInfo.constrained,
              retPat, expected, undefined, undefined, argInfo.fallback,
            );
            const resolved = inst.args;
            // 关联函数的 combined 序是 [方法形参, impl 形参]——注解按 __td 序重排为 impl 在前
            const phAll = [...inst.undet.slice(am.typeParams.length), ...inst.undet.slice(0, am.typeParams.length)];
            const hasUndet = phAll.some((x) => x);
            const retHasUndet = retUsesUndet(retPat, combined, inst.undet);
            if (commit && !reportUndetInst(dc, e, phAll)) {
              writeCallInst(e, {
                recvTy: null,
                implArgs: resolved.slice(am.typeParams.length),
                dictArgs: resolved.slice(0, am.typeParams.length),
                recvDicts: false,
                ...(soloProv !== null
                  ? {
                      implId: implIdOf(soloProv.coveredByInherent?.entity ?? soloProv.entity),
                      implModKey: soloProv.entity.modKey,
                      traitDeclKey: traitDeclKeyOfImpl(soloProv.entity.decl),
                      viaDefault: soloProv.viaDefault,
                      ...(soloProv.providerFn !== undefined ? { providerFn: soloProv.providerFn } : {}),
                    }
                  : {}),
              });
            }
            return {
              params: patParams.map((pt) => (pt !== null ? (isBareUndetParam(pt, combined, inst.undet) ? OPAQUE : substTypeParams(pt, combined, resolved, projLookup)) : null)),
              paramModes: amModes,
              ret: fullRet(am.ret !== null
                ? { ...am.ret, type: retPat !== null ? substTypeParams(retPat, combined, resolved, projLookup) : am.ret.type }
                : null, e.span),
              callee: { kind: "fn", fn: am },
              ...(hasUndet ? { hasUndet: true } : {}),
              ...(retHasUndet ? { retHasUndet: true } : {}),
            };
          }
          if (commit && soloProv !== null) {
            writeCallInst(e, {
              recvTy: null,
              implArgs: [],
              dictArgs: [],
              recvDicts: false,
              implId: implIdOf(soloProv.coveredByInherent?.entity ?? soloProv.entity),
              implModKey: soloProv.entity.modKey,
              traitDeclKey: traitDeclKeyOfImpl(soloProv.entity.decl),
              viaDefault: soloProv.viaDefault,
              ...(soloProv.providerFn !== undefined ? { providerFn: soloProv.providerFn } : {}),
            });
          }
          const hostTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: e.span };
          return { params: am.params.map((p) => substSelf(p.type, hostTy, implTraitKey)), paramModes: amModes, ret: fullRet(am.ret ? { ...am.ret, type: substSelf(am.ret.type, hostTy, implTraitKey) ?? am.ret.type } : null, e.span), callee: { kind: "fn", fn: am } };
        }
      }
      if (host === "BumpArena" && !dc.in.idx.structs.has("BumpArena")) {
        const bm = lookupBumpArenaMethod(c.name, true);
        if (bm !== null) {
          return {
            params: bm.params.map((p) => p.type),
            paramModes: bm.params.map((p) => p.mode),
            ret: fullRet(bm.ret, e.span),
            callee: { kind: "builtin", recvMode: null, impure: true, label: `BumpArena.${c.name}` },
          };
        }
      }
      const b = BUILTIN_FUNCS.get(`${host}.${c.name}`);
      if (b) {
        let assocTargs: readonly TypeExpr[] = e.typeArgs ?? [];
        let ctorArgs: readonly TypeExpr[] | null = null;
        // 设计卡 FC-11（D282 / D331 / P-39）：Vec.new / Vec.with_capacity / SlotBuf.new / InlineBuf.new 是泛型构造，
        // 显式实参或期望类型单趟定向，直接写入 e.inst.ctor 并构造精确返回类型 Vec<T> / SlotBuf<T> / InlineBuf<T, N>
        if ((host === "Vec" || host === "SlotBuf") && (c.name === "new" || c.name === "with_capacity")) {
          const ea = e.typeArgs?.[0] ?? exactArgs[0];
          const expE = expected !== null ? expandTypeAlias(dc, expected) ?? expected : null;
          const expArg = expE?.kind === "TypeName" && nomName(expE) === host
            ? expE.segArgs[expE.segArgs.length - 1]?.[0] ?? null
            : null;
          const elem = ea ?? expArg;
          if (elem !== undefined && elem !== null) {
            if (commit) writeCtorInst(e, [elem]);
            assocTargs = [elem];
            ctorArgs = [elem];
          }
        } else if (host === "InlineBuf" && c.name === "new") {
          const expE = expected !== null ? expandTypeAlias(dc, expected) ?? expected : null;
          const expSeg = expE?.kind === "TypeName" && nomName(expE) === "InlineBuf"
            ? expE.segArgs[expE.segArgs.length - 1]
            : undefined;
          const elem = e.typeArgs?.[0] ?? exactArgs[0] ?? expSeg?.[0] ?? null;
          const cap = e.typeArgs?.[1] ?? exactArgs[1] ?? expSeg?.[1] ?? null;
          if (elem !== null && cap !== null) {
            if (commit) writeCtorInst(e, [elem, cap]);
            assocTargs = [elem, cap];
            ctorArgs = [elem, cap];
          }
        }
        checkBuiltinSigBounds(dc, b, host, host, c.name, assocTargs, e.span, true);
        const okRet = ctorArgs !== null
          ? ({ kind: "TypeName", path: [host], segArgs: [ctorArgs], span: e.span } as TypeExpr)
          : coreToTypeExprOpt(b.sig.ret, [], b.sig.typeParams, e.span);
        const bNonSelf = b.sig.params.filter((p) => !p.isSelf);
        return {
          params: bNonSelf.map((p) => coreToTypeExprOpt(p.ty, [], b.sig.typeParams, e.span)),
          paramModes: bNonSelf.map((p) => p.mode ?? null),
          ret: wrapBuiltinRet(okRet, b.err, e.span),
          callee: { kind: "builtin", recvMode: null, label: `${host}.${c.name}` },
        };
      }
      // P-31 / P-39：内建类型 Default.default() 关联函数调用（如 i64.default() / String.default() / str.default() / Vec.default() / InlineBuf.default()）
      if (c.name === "default" && lookupBuiltinTraitImpl(host, "Default") !== undefined) {
        const defCallee: ResolvedCallee = { kind: "builtin", recvMode: null, label: `${host}.default` };
        if (host === "Vec") {
          const ea = e.typeArgs?.[0] ?? exactArgs[0];
          const expE = expected !== null ? expandTypeAlias(dc, expected) ?? expected : null;
          const expArg = expE?.kind === "TypeName" && nomName(expE) === "Vec"
            ? expE.segArgs[expE.segArgs.length - 1]?.[0] ?? null
            : null;
          const elem = ea ?? expArg;
          if (elem !== undefined && elem !== null) {
            if (commit) writeCtorInst(e, [elem]);
            return { params: [], paramModes: [], ret: { kind: "TypeName", path: ["Vec"], segArgs: [[elem]], span: e.span } as TypeExpr, callee: defCallee };
          }
        }
        if (host === "InlineBuf") {
          const expE = expected !== null ? expandTypeAlias(dc, expected) ?? expected : null;
          const expSeg = expE?.kind === "TypeName" && nomName(expE) === "InlineBuf"
            ? expE.segArgs[expE.segArgs.length - 1]
            : undefined;
          const elem = e.typeArgs?.[0] ?? exactArgs[0] ?? expSeg?.[0] ?? null;
          const cap = e.typeArgs?.[1] ?? exactArgs[1] ?? expSeg?.[1] ?? null;
          if (elem !== null && cap !== null) {
            if (commit) writeCtorInst(e, [elem, cap]);
            return { params: [], paramModes: [], ret: { kind: "TypeName", path: ["InlineBuf"], segArgs: [[elem, cap]], span: e.span } as TypeExpr, callee: defCallee };
          }
          return { params: [], paramModes: [], ret: { kind: "TypeName", path: ["InlineBuf"], segArgs: [[OPAQUE, OPAQUE]], span: e.span } as TypeExpr, callee: defCallee };
        }
        return { params: [], paramModes: [], ret: { kind: "TypeName", path: [host], segArgs: [[]], span: e.span } as TypeExpr, callee: defCallee };
      }
    }
  }
  // S2.1b-3 复验 B5 + D305 + D299：任意被调（`a[0](n)`、`mkf()(n)`、`(expr)(args)`）经唯一入口取非空 fn 签名
  const exprFn = resolveCalleeFnValue(dc, c, env);
  if (exprFn.kind === "callable") return { params: exprFn.fn.params, paramModes: exprFn.fn.paramModes, ret: fullRet(exprFn.fn.ret, e.span), callee: { kind: "indirect" } };
  return null;
};

/** §1.5.1：被调自身声明的类型形参与常量形参总数——非泛型按 0，解析不出（外部/能力域）按 null */
export const genericArityOf = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): number | null => {
  const c = e.callee;
  if (memCallKind(dc, e) !== null) return 0;
  if (resolveCalleeFnValue(dc, c, env).kind === "callable") return 0;
    if (c.kind === "IdentExpr") {
    const d = dc.in.idx.fns.get(identName(c));
    if (d !== undefined) return d.typeParams.length;
    const b = BUILTIN_FUNCS.get(c.name);
    if (b !== undefined) return b.sig.typeParams.length;
    return env.has(c.name) ? 0 : null; // 局部值确知非泛型；未知名留能力域
    }
  if (c.kind === "FieldExpr") {
    const hostName2 = typeHostNameOf(dc, c.target, env);
    if (hostName2 !== null) {
      const resolvedHost2 = resolveTypeHost(dc, hostName2);
      const host = resolvedHost2.host;
      if (resolvedHost2.exactType !== null || resolvedHost2.genericAlias !== null) {
        const hits2 = filterStaticAssocProviders(dc.in.idx, resolvedHost2, c.name);
        if (hits2.length === 1) return hits2[0]!.prov.fn.typeParams.length;
        const v = dc.in.idx.variants.get(`${host}.${c.name}`) ?? dc.in.idx.variants.get(c.name);
        if (v !== undefined) return v.owner.kind === "EnumDecl" ? v.owner.typeParams.length : 0;
        const bf = BUILTIN_FUNCS.get(`${host}.${c.name}`);
        if (bf !== undefined) return bf.sig.typeParams.length;
        return null;
      }
      const hostBucket = normHead(host, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);
      const am = dc.in.idx.methods.get(`${host}.${c.name}`) ?? dc.in.idx.methods.get(`${hostBucket}.${c.name}`);
      if (am !== undefined && !am.params.some((p) => p.isSelf)) return am.typeParams.length;
      const v = dc.in.idx.variants.get(`${host}.${c.name}`) ?? dc.in.idx.variants.get(c.name);
      if (v !== undefined) return v.owner.kind === "EnumDecl" ? v.owner.typeParams.length : 0;
      const bf = BUILTIN_FUNCS.get(`${host}.${c.name}`);
      if (bf !== undefined) return bf.sig.typeParams.length;
      return null;
    }
    const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
      const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
    if (bt?.kind === "TypeName" && dc.state.ctx.typeParams.has(nomName(bt))) return null;
      const recvKey = bt?.kind === "TypeName" ? nomName(bt)
      : bt?.kind === "TypeSlice" ? (bt.mutable ? "mut []T" : "[]T")
      : bt?.kind === "TypeArray" ? "[N]T"
        : bt?.kind === "TypeNullable" ? "T?"
        : bt?.kind === "TypeDyn" ? "dyn" : null;
    if (recvKey === null) return null;
    const recvBucket = bt?.kind === "TypeName" ? normHead(nomName(bt), dc.in.idx.typeQueryContext.targetPtrBytes ?? 8) : recvKey;
    const m = dc.in.idx.methods.get(`${recvKey}.${c.name}`) ?? dc.in.idx.methods.get(`${recvBucket}.${c.name}`);
    if (m !== undefined) return m.typeParams.length;
    const bm = BUILTIN_METHODS.get(`${recvKey}.${c.name}`);
    if (bm !== undefined) return bm.sig.typeParams.length;
    return null;
  }
  return 0;
};

/**
 * 具名 `error` / `AnyError` 上比较运算符的提示后缀（台账 D73 / D137）：说明依据（next/01 §1.2 第 23 条不自动合成 `Eq` / `Ord` / `Hash`），
 * `==` / `!=` 一侧是 `Lm.A` 这样的变体写法、另一侧是简单位置（名字 / 字段路径）时，按实际操作数文本给 `is` 改写；其余给通用写法。
 * 不是 error / AnyError 的类型返回空串
 */
export const errorCmpHint = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "BinaryExpr" }>, tname: string): string => {
  if (!dc.in.idx.errors.has(tname) && tname !== "AnyError") return "";
    const base = `；${tname === "AnyError" ? "`AnyError`" : `具名 error \`${tname}\``} 不自动合成 \`Eq\` / \`Ord\`（next/01 §1.2 第 23 条）`;
  if (e.op !== "==" && e.op !== "!=") return `${base}，判变体写 \`x is ${tname}.Variant\` 或用 \`match\``;
  const variantOf2 = (x: Expr): string | null => (x.kind === "FieldExpr" && x.target.kind === "IdentExpr" && x.target.name === tname ? `${tname}.${x.name}` : null);
  const lv = variantOf2(e.left);
  const rv = variantOf2(e.right);
  const place = rv !== null ? placeKey(e.left) : lv !== null ? placeKey(e.right) : null;
  const variant = rv ?? lv;
  if (place !== null && variant !== null) return `${base}，改写成 \`${e.op === "==" ? `${place} is ${variant}` : `!(${place} is ${variant})`}\``;
    return `${base}，判变体写 \`x is ${tname}.Variant\` 或用 \`match\``;
};

/**
 * 被调用户声明（自由函数 / 关联函数 / 实例方法）的 `FnDecl`，只给诊断提示用（台账 D122）：解析口径同 `genericArityOf`，
 * 解析不出（内建、外部、类型形参接收者）返回 null
 */
export const calleeDeclOf = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): FnDecl | null => {
  const c = e.callee;
  if (memCallKind(dc, e) !== null) return null;
    if (c.kind === "IdentExpr") return env.has(c.name) ? null : (dc.in.idx.fns.get(identName(c)) ?? null);
    if (c.kind === "FieldExpr") {
    const hostName2 = typeHostNameOf(dc, c.target, env);
    if (hostName2 !== null) {
      const resolvedHost2 = resolveTypeHost(dc, hostName2);
      const host = resolvedHost2.host;
      if (resolvedHost2.exactType !== null || resolvedHost2.genericAlias !== null) {
        const hits2 = filterStaticAssocProviders(dc.in.idx, resolvedHost2, c.name);
        return hits2.length === 1 ? hits2[0]!.prov.fn : null;
      }
      const hostBucket = normHead(host, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);
      return dc.in.idx.methods.get(`${host}.${c.name}`) ?? dc.in.idx.methods.get(`${hostBucket}.${c.name}`) ?? null;
    }
    const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
      const bt = bt0?.kind === "TypeRef" && bt0.ctor === "heap" ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
      if (bt?.kind !== "TypeName" || dc.state.ctx.typeParams.has(nomName(bt))) return null;
    const rawName = nomName(bt);
    const normName = normHead(rawName, dc.in.idx.typeQueryContext.targetPtrBytes ?? 8);
    return dc.in.idx.methods.get(`${rawName}.${c.name}`) ?? dc.in.idx.methods.get(`${normName}.${c.name}`) ?? null;
  }
  return null;
};

export const nullArgTypeParamHint = (dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>, a: CallArg, i: number, want: TypeExpr, env: ReadonlyMap<string, TypeExpr>): string | null => {
  if (a.value.kind !== "NullExpr" || (e.typeArgs?.length ?? 0) > 0) return null;
  if (want === OPAQUE || want.kind === "TypeNullable" || literalCompat(dc, want, "null")) return null;
  const d = calleeDeclOf(dc, e, env);
  if (d === null || d.typeParams.length === 0) return null;
  const ps = d.params.filter((p) => !p.isSelf);
  const pt = ps[i]?.type ?? null;
  if (pt === null || pt.kind !== "TypeName" || pt.path.length !== 1 || (pt.segArgs[0]?.length ?? 0) > 0) return null;
  if (!d.typeParams.some((tp) => tp.name === pt.path[0])) return null;
  const tps = d.typeParams.map((tp) => (tp.name === pt.path[0] ? `${showType(dc, want)}?` : "_")).join(", ");
    return `\`null\` 不参与类型实参推断：形参 \`${pt.path[0]}\` 在这次调用里已按去向或别的实参定成 \`${showType(dc, want)}\`，\`null\` 进不去；类型实参只能由 \`null\` 决定时必须显式写，如 \`${d.name}<${tps}>(…)\``;
};

export const isTraitValueMethodAllowed = (dc: DeclCheckCtx, recv: TypeExpr, methodName: string): boolean => {
  if (methodName === "hash") return satisfiesTrait(dc, recv, "Hash", dc.state.ctx.typeParams);
  if (methodName === "eq") return satisfiesTrait(dc, recv, "Eq", dc.state.ctx.typeParams);
  if (methodName === "cmp") return satisfiesTrait(dc, recv, "Ord", dc.state.ctx.typeParams);
  if (methodName === "clone") return satisfiesTrait(dc, recv, "Clone", dc.state.ctx.typeParams);
  if (methodName === "fmt_display" || methodName === "to_string") return satisfiesTrait(dc, recv, "Display", dc.state.ctx.typeParams);
  if (methodName === "fmt_debug") return satisfiesTrait(dc, recv, "Debug", dc.state.ctx.typeParams);
  if (methodName === "write_str" || methodName === "write_char") return satisfiesTrait(dc, recv, "FmtWrite", dc.state.ctx.typeParams);
  return false;
};

/**
 * 类型集候选是否有该方法 / 关联函数（台账 D189）：内建类型按头名查内建表；其余按**完整候选类型**经 `pickProvider` 选 impl 提供者（实例各看各的目标模式，
 * `impl W<i64>` 的方法不给 `W<bool>`）；`hash` / `eq` / `cmp` 由 Hash / Eq / Ord 满足性判。
 */
export const candidateSupportsMethod = (dc: DeclCheckCtx, cand: TypeExpr, methodName: string): boolean =>
    BUILTIN_METHODS.has(`${typeHeadName(cand)}.${methodName}`) ||
  pickProvider(dc.in.idx, { kind: "member", name: methodName }, cand) !== null ||
  isTraitValueMethodAllowed(dc, cand, methodName);

/** 候选类型上名为 name 的关联常量声明：impl 常量按候选实例匹配目标模式，结构体体内常量属类型头（对所有实例成立） */
export const candConstDecl = (dc: DeclCheckCtx, cand: TypeExpr, name: string): ConstDecl | null => {
  const pb = dc.in.idx.typeQueryContext.targetPtrBytes ?? 8;
  const evc = dc.in.idx.typeQueryContext.evalConstInt;
  const fromImpl = (dc.in.idx.implConsts.get(name) ?? []).find((cp) => matchPat(cp.entity.target, cand, new Map(), new Set(cp.entity.tps), dc.in.idx.typeAliases, pb, evc));
  if (fromImpl !== undefined) return fromImpl.decl;
  const st = dc.in.idx.structs.get(typeHeadName(cand));
  const inBody = st?.members.find((m): m is ConstDecl => m.kind === "ConstDecl" && m.name === name);
  return inBody ?? null;
};

/** 位置类型：base 沿 field/index 段下钻（用于赋值目标约束） */
/**
 * 位置调用前缀 `.name()?` 的类型规则（core/02 §3.5、next/05 §2.3，S2.2-2）：位置的形成只收内建白名单——接收者是句柄（主柄 / 弱柄）、
 * 方法是返回写 guard 的 `get_mut`（登记表 `STAGE2_HANDLE_METHODS` 里 `ret` 为 `guard_mut` 的项，不手写方法名）；`?` 按 `expr?` 的通道规则
 * （`HandleError` 须被当前函数的错误通道接收）；结果位置是 guard 之后的 `T`（字段 / 下标继续往下走）。
 * 返回 null 表示已报诊断（或接收者类型推不出，由赋值目标那一层的 E0348 兜底），调用方停止沿路径往下走。
 * 只读 `get()` 的 guard 不形成可写位置（`E0106`，与“经只读 guard 写字段”同判）；句柄上不是 guard 的内建方法与非句柄接收者：
 * 规范只说“仅内建白名单”、没有给诊断码，**失败关闭 `E0348`，登记待用户裁定**；句柄没有的方法名 `E0339`。
 */
export const placeCallType = (dc: DeclCheckCtx, cur: TypeExpr | null, seg: { readonly name: string; readonly span: SourceSpan }): TypeExpr | null => {
  const rc = cur === null ? null : expandTypeAlias(dc, cur);
  if (rc === null) return null;
    if (rc.kind === "TypeNullable") {
    // 与普通方法调用同判（next/05 §1.5 第 2 条：可空主柄未窄化不能调方法）
      diag(dc, E0339, `可空类型 \`T?\` 没有方法 \`${seg.name}\`（先窄化再调用，next/05 §1.5）`, seg.span);
    return null;
  }
    if (isArenaRef(rc)) {
      return arenaPlaceCallType(dc, rc, seg, (where, errs, sp) => checkErrorChannel(dc, where, errs, sp), true);
    }
    if (rc.kind !== "TypeRef" || rc.ctor !== "handle") {
      diag(dc, E0348, `位置调用 \`.${seg.name}()?\` 的接收者不是句柄：位置调用前缀只收内建白名单（core/02 §3.5），规范未规定其余写法的诊断码，检查器失败关闭`, seg.span);
    return null;
  }
  const sig = handleMethodSig(rc, seg.name, seg.span);
  if (sig === null) {
      diag(dc, E0339, `句柄没有方法 \`${seg.name}\`（句柄不自动脱壳，成员只有内建闭集，next/05 §4.1）`, seg.span);
    return null;
  }
  const rt = sig.ret === null ? null : expandTypeAlias(dc, sig.ret);
  const guard = rt?.kind === "TypeResult" ? expandTypeAlias(dc, rt.ok) : null;
  if (guard === null || guard === undefined || guard.kind !== "TypeRef" || guard.ctor !== "borrow") {
      diag(dc, E0348, `位置调用 \`.${seg.name}()?\` 不是返回 guard 的内建方法：位置调用前缀只收内建白名单（core/02 §3.5），规范未规定其余写法的诊断码，检查器失败关闭`, seg.span);
    return null;
  }
  if (!guard.params.includes("mut")) {
      diag(dc, E0106, `\`.${seg.name}()?\` 返回只读 guard \`borrow T\`，不能经它形成可写位置（写要 \`get_mut()\`，core/02 §3.5、next/05 §4.1）`, seg.span);
    return null;
  }
    if (rt?.kind === "TypeResult") checkErrorChannel(dc, `位置调用 \`.${seg.name}()?\``, errorNamesOf(rt.error), seg.span);
  return expandTypeAlias(dc, guard.inner) ?? guard.inner;
};

export const lvalueType = (
  dc: DeclCheckCtx,
  t: Extract<Stmt, { kind: "AssignStmt" }>["target"],
  env: ReadonlyMap<string, TypeExpr>,
  dropLast = false,
): TypeExpr | null => {
  const resolved = resolveAssignTarget(dc, t, env);
  let cur = resolved.rootTy;
  const segs = dropLast ? resolved.path.slice(0, -1) : resolved.path;
  let prevPlaceCall = false;
  for (const seg of segs) {
    if (cur === null) return null;
      if (seg.kind !== "PlaceCall" && seg.kind !== "deref") prevPlaceCall = false;
      if (seg.kind === "field") {
      // `borrow(mut) T` guard 透明投射字段（next/05 §4.1）：赋值目标 `g.f = v` 的 `f` 属于 `T`
      // P-28 成对同构探针：`heap T` 的字段写 `p.x = v` 与 `(*p).x = v` 同判——起点上 `p.x` 在这里被当成“推不出”（E0348），`(*p).x` 却能定型
      if (cur.kind === "TypeRef" && (cur.ctor === "borrow" || cur.ctor === "heap" || cur.ctor === "arena" || isStrongGc(cur))) cur = expandTypeAlias(dc, cur.inner) ?? cur.inner;
      if (cur.kind === "TypeTuple") {
        const idx = parseTupleFieldIndex(seg.name);
        cur = idx !== null && idx < cur.items.length ? expandTypeAlias(dc, cur.items[idx]!) : null;
        continue;
      }
      if (cur.kind !== "TypeName" || isConcreteAssocProj(cur) || isAbstractAssocProj(cur)) return null;
      const st = dc.in.idx.structs.get(nomName(cur));
      const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === seg.name);
      cur = f?.kind === "FieldDecl" ? expandTypeAlias(dc, f.type) : null;
    } else if (seg.kind === "deref") {
      // P-28：前缀 `*`——类型取内层；诊断由 AssignStmt 的逐段检查报，这里只推类型（失败静默）。
      // 紧跟 PlaceCall 的 `*`（`*h.get_mut()? = v`）是对 guard 解引用：PlaceCall 一段已经给出 guard 覆盖位置的类型 T，这里不再变
      if (prevPlaceCall) { prevPlaceCall = false; continue; }
      cur = derefOf(dc, cur, seg.span, false)?.inner ?? null;
    } else if (seg.kind === "PlaceCall") {
      // 位置调用前缀：诊断由 AssignStmt 的逐段检查（placeCallType）报，这里只推类型（失败静默，不叠报）
      if (isArenaRef(cur)) {
        cur = arenaPlaceCallType(dc, cur, seg, () => {}, false);
        prevPlaceCall = true;
        continue;
      }
      const sig = cur.kind === "TypeRef" && cur.ctor === "handle" ? handleMethodSig(cur, seg.name, seg.span) : null;
      const rt = sig?.ret === null || sig === null ? null : expandTypeAlias(dc, sig.ret);
      const g = rt?.kind === "TypeResult" ? expandTypeAlias(dc, rt.ok) : null;
      cur = g !== null && g !== undefined && g.kind === "TypeRef" && g.ctor === "borrow" && g.params.includes("mut") ? expandTypeAlias(dc, g.inner) ?? g.inner : null;
      prevPlaceCall = true;
    } else if (seg.kind === "index") {
      if (cur.kind === "TypeRef" && (cur.ctor === "heap" || cur.ctor === "borrow" || isStrongGc(cur))) cur = expandTypeAlias(dc, cur.inner) ?? cur.inner;
      if (cur.kind === "TypeName") {
        // 设计卡 §3.5：用户 `[]` 经唯一入口 opCallOf（约束校验、代入都在 memberCallSig）
        const gr = opCallOf(dc, cur, "[]", 2, seg.span);
          if (gr.k === "user") {
          cur = expandTypeAlias(dc, gr.ret?.kind === "TypeResult" ? gr.ret.ok : gr.ret);
          continue;
        }
          if (gr.k === "declBad") {
          cur = OPAQUE;
          continue;
        }
        const tn = nomName(cur);
        if (gr.k === "builtin" && BUILTIN_HOSTS.has(tn) && lookupBuiltinOp(tn, "index_mut_place") === undefined) {
          cur = OPAQUE;
          continue;
        }
      }
      cur = indexElemOf(dc, cur);
    } else {
      return null;
    }
  }
  return cur;
};

/** P-23 §2.1/§2.3 第 5·6 条：「`for x in c` 能作借用迭代源」⇔ c 的类型拥有
 *  `iter fn iterate(self)` 声明条目（按条目判定，不按方法名）——泛型类型形参
 *  不论约束一律不可迭代（Q6）；未知名/导入名归能力域放行待 b-4 收紧 */
export const mayBeIterable = (dc: DeclCheckCtx, t0: TypeExpr): boolean => {
  // R4-M2：剥 heap/引用形——`for x in heap Vec<T>` 与 `Vec<T>` 同规（core/01 §1.4 第 1 条）；
  // 可空不剥——`for x in v?` 仍判不可迭代（R3-M2 裁定）
  let t = expandTypeAlias(dc, t0) ?? t0;
    if (t.kind === "TypeRef" && t.ctor !== "raw" && t.ctor !== "handle" && !(t.ctor === "gc" && t.params.includes("weak"))) {
      t = expandTypeAlias(dc, t.inner) ?? t.inner;
    }
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return true; // [N]T/[]T 登记表已配 iter fn iterate
    if (t.kind !== "TypeName") return false;
  const n = nomName(t);
  if (dc.state.ctx.typeParams.has(n)) return false; // Q6：泛型类型形参不论约束一律不可迭代
  const b = BUILTIN_METHODS.get(`${n}.iterate`);
  if (b !== undefined) return b.isIter; // 登记表条目判定（§2.3 第 6 条）
  // 用户自定义类型：查固有 impl 的 iter fn iterate(self)（零附加实参，普通 fn iterate 不算）
  const sel = pickProvider(dc.in.idx, { kind: "member", name: "iterate" }, t);
  if (sel !== null && sel.prov.entity.trait === null && sel.prov.fn.isIter === true) {
    const sp = sel.prov.fn.params.find((p) => p.isSelf);
    const nonSelf = sel.prov.fn.params.filter((p) => !p.isSelf);
    if (sp !== undefined && sp.mode === null && nonSelf.length === 0) return true;
  }
  const imp = dc.in.idx.methodImpls.get(`${n}.iterate`);
  const um = imp?.members.find((mm) => mm.kind === "FnDecl" && mm.name === "iterate");
  if (um !== undefined && um.kind === "FnDecl") return um.isIter === true;
  if (SCALARS.has(n) || STR_NAMES.has(n) || dc.in.idx.structs.has(n) || dc.in.idx.enums.has(n)) return false;
  // R6-A3：内建名义兜底——已知内建类无登记表 iterate 条目即不可迭代（SlotBuf/SlotPut 等），
  // 不走「未知名归能力域」放行（R6-B5 末行 `for x in b` 须 E0345）
  if (NOMINAL_BUILTIN_TYPES.has(n)) return false;
  return true; // 未知名/导入名归能力域（b-4 收紧 E0347）
};

export const elemOf = (dc: DeclCheckCtx, t0: TypeExpr | null): TypeExpr | null => {
  let t = expandTypeAlias(dc, t0);
    if (t?.kind === "TypeRef" && t.ctor !== "raw" && t.ctor !== "handle" && !(t.ctor === "gc" && t.params.includes("weak"))) {
      t = expandTypeAlias(dc, t.inner); // R4-M2：heap Vec<T> 元素位与 Vec<T> 同规；严禁剥 raw/handle/gc(weak)
    }
  if (t === null) return null;
    if (t.kind === "TypeArray" || t.kind === "TypeSlice") return expandTypeAlias(dc, t.elem);
    if (t.kind === "TypeName" && (nomName(t) === "Vec" || nomName(t) === "InlineBuf" || nomName(t) === "Range" || nomName(t) === "RangeInclusive")) {
    return expandTypeAlias(dc, t.segArgs[t.segArgs.length - 1]?.[0] ?? null);
  }
    if (t.kind === "TypeName" && STR_NAMES.has(nomName(t))) {
    // str/String/literal 的 iter fn iterate 登记返回 char（按 UTF-8 标量值产出）
      return { kind: "TypeName", path: ["char"], segArgs: [[]], span: t.span } as TypeExpr;
  }
  return null;
};

/** 单元素下标元素类型（P-37 Q8=A）：涵盖 `SlotBuf<T>` 与全部可索引容器，不扩入 `elemOf` 以免污染 `for` 迭代判定 */
export const indexElemOf = (dc: DeclCheckCtx, t0: TypeExpr | null): TypeExpr | null => {
  let t = expandTypeAlias(dc, t0);
  if (t?.kind === "TypeRef" && t.ctor !== "raw" && t.ctor !== "handle" && !(t.ctor === "gc" && t.params.includes("weak"))) {
    t = expandTypeAlias(dc, t.inner);
  }
  if (t !== null && t.kind === "TypeName" && nomName(t) === "SlotBuf") {
    return expandTypeAlias(dc, t.segArgs[t.segArgs.length - 1]?.[0] ?? null);
  }
  return elemOf(dc, t0);
};

/** P-23b v1.2 / P39-2：`iter fn` 显式调用或隐式协议解析结果 */
export interface IterCallResult {
  readonly payloadTy: TypeExpr | null;
  readonly binary: boolean;
  readonly consuming: boolean;
  readonly kind: "builtin" | "user_free" | "user_method";
  readonly name: string;
  readonly hostKey?: string;
  readonly builtinSig?: BuiltinSig;
  readonly targs?: readonly TypeExpr[];
  readonly fnDecl?: FnDecl;
  readonly sig?: SigResult | null;
  readonly meta: ForIterMeta;
}

/**
 * 判断 `iter fn` 声明是否为二元产出（P-23b §3.2.2 #1）：
 * 仅借用 `iter fn` 且声明返回类型在泛型代入与别名展开前语法写成顶层二元组 `-> (A, B)` 时为 true；
 * 消费 `iter fn (own self)` 统一按一元载荷处理（调用点写 `for own (k, v) in own c`）。
 */
export const isIterDeclBinary = (fn: FnDecl, consuming: boolean): boolean =>
  !consuming && fn.ret !== null && fn.ret.type.kind === "TypeTuple" && fn.ret.type.items.length === 2;

/** P-23 / P-23b v1.2：判断调用 `e` 是否命中内建或用户（自由函数 / 固有方法）`iter fn` 声明 */
export const iterCallInfo = (
  dc: DeclCheckCtx,
  e: Expr,
  env: ReadonlyMap<string, TypeExpr>,
  commit = false,
): IterCallResult | null => {
  if (e.kind !== "CallExpr") return null;
  const c = e.callee;
  // 1. 自由 `iter fn`（本地或成员导入）
  if (c.kind === "IdentExpr") {
    if (env.has(c.name)) return null;
    const d = dc.in.idx.fns.get(identName(c));
    if (d === undefined || !d.isIter) return null;
    const consuming = false;
    const binary = isIterDeclBinary(d, consuming);
    const sig = commit ? sigOf(dc, e, env, null, true) : null;
    const callInst = e.inst?.call;
    const declKey = identName(c);
    const modKey = dc.in.declRefs.get(c)?.member.modKey ?? dc.in.curModKey;
    return {
      payloadTy: sig?.ret ?? d.ret?.type ?? null,
      binary,
      consuming,
      kind: "user_free",
      name: d.name,
      fnDecl: d,
      sig,
      meta: {
        binary,
        kind: "user_free",
        consuming,
        declKey,
        methodName: d.name,
        modKey,
        ...(callInst !== undefined ? { callInst } : {}),
      },
    };
  }
  if (c.kind !== "FieldExpr") return null;
  // 2. 模块限定自由 `iter fn`（`mod.gen(...)`）
  const mf = modFnOf(dc, c);
  if (mf !== null) {
    if (!mf.isIter) return null;
    const consuming = false;
    const binary = isIterDeclBinary(mf, consuming);
    const sig = commit ? sigOf(dc, e, env, null, true) : null;
    const callInst = e.inst?.call;
    const modKey = dc.in.declRefs.get(c)?.member.modKey ?? dc.in.curModKey;
    const declKey = `${modKey}::${mf.name}`;
    return {
      payloadTy: sig?.ret ?? mf.ret?.type ?? null,
      binary,
      consuming,
      kind: "user_free",
      name: mf.name,
      fnDecl: mf,
      sig,
      meta: {
        binary,
        kind: "user_free",
        consuming,
        declKey,
        methodName: mf.name,
        modKey,
        ...(callInst !== undefined ? { callInst } : {}),
      },
    };
  }
  const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
  const bt =
    bt0?.kind === "TypeRef" && bt0.ctor !== "raw" && bt0.ctor !== "handle" && !(bt0.ctor === "gc" && bt0.params.includes("weak"))
      ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner)
      : bt0;
  let key: string | null = null;
  let targs: readonly TypeExpr[] = [];
  if (bt?.kind === "TypeName") {
    key = nomName(bt);
    targs = bt.segArgs[bt.segArgs.length - 1] ?? [];
  } else if (bt?.kind === "TypeSlice" || bt?.kind === "TypeArray") {
    key = bt.kind === "TypeSlice" ? (bt.mutable ? "mut []T" : "[]T") : "[N]T";
    targs = [bt.elem];
  }
  // 3. 内建 `iter fn` 方法（`iterate` / `enumerate` / `into_iterate`）
  if (key !== null && e.args.length === 0) {
    const b = BUILTIN_METHODS.get(`${key}.${c.name}`);
    if (b !== undefined && b.isIter) {
      const consuming = b.sig.params.some((p) => p.isSelf && p.mode === "own");
      const binary = !consuming && b.sig.ret?.kind === "tuple";
      return {
        payloadTy: b.sig.ret === null ? null : coreToTypeExprOpt(b.sig.ret, targs, b.sig.typeParams, e.span),
        binary,
        consuming,
        kind: "builtin",
        name: c.name,
        hostKey: key,
        builtinSig: b,
        targs,
        meta: {
          binary,
          kind: "builtin",
          consuming,
          ownerKey: key,
          methodName: c.name,
        },
      };
    }
  }
  // 4. 用户固有 `impl` 中的 `iter fn` 方法（支持泛型 `impl<T>` 与附加只读参数）
  const recvTySel = bt ?? bt0;
  if (recvTySel !== null && recvTySel !== undefined) {
    const sel = pickProvider(dc.in.idx, { kind: "member", name: c.name }, recvTySel);
    if (sel !== null && sel.prov.entity.trait === null && sel.prov.fn.isIter === true) {
      const fn = sel.prov.fn;
      const sp = fn.params.find((p) => p.isSelf);
      if (sp !== undefined) {
        const consuming = sp.mode === "own";
        const binary = isIterDeclBinary(fn, consuming);
        const sig = commit ? sigOf(dc, e, env, null, true) : null;
        const { implArgs } = implInstOf(sel, e.span);
        const callInst: CallInst = e.inst?.call ?? {
          recvTy: bt0 ?? recvTySel,
          implArgs,
          dictArgs: [],
          recvDicts: false,
          implId: implIdOf(sel.prov.entity),
          ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
        };
        const ownerKey = recvTySel.kind === "TypeName" ? nomName(recvTySel) : (key ?? "");
        const implId = implIdOf(sel.prov.entity);
        const modKey = sel.prov.entity.modKey ?? dc.in.curModKey;
        return {
          payloadTy: sig?.ret ?? fn.ret?.type ?? null,
          binary,
          consuming,
          kind: "user_method",
          name: fn.name,
          fnDecl: fn,
          sig,
          meta: {
            binary,
            kind: "user_method",
            consuming,
            ownerKey,
            methodName: fn.name,
            implId,
            modKey,
            callInst,
          },
        };
      }
    }
  }
  return null;
};

/**
 * 隐式协议迭代解析（`for x in c` → `iterate(self)`；`for own pat in own c` → `into_iterate(own self)`）：
 * - 内建借用容器（`Vec`/`[N]T`/`[]T`/`mut []T`/`InlineBuf`/`Range`/`RangeInclusive`/`String`/`str`/`literal`）返回 null，
 *   保持 `ForStmt.iterFn === undefined` 零干扰既有内建与 FV 路径；
 * - 用户类型的隐式 `iterate(self)` 与所有类型的隐式 `into_iterate(own self)` 返回带 `implicit: true` 的 `IterCallResult`。
 */
export const resolveImplicitIterMethod = (
  dc: DeclCheckCtx,
  recvTy0: TypeExpr | null,
  methodName: "iterate" | "into_iterate",
  span: SourceSpan,
  commit = true,
): IterCallResult | null => {
  if (recvTy0 === null) return null;
  const rt = expandTypeAlias(dc, recvTy0) ?? recvTy0;
  if (methodName === "iterate") {
    const bt =
      rt.kind === "TypeRef" && rt.ctor !== "raw" && rt.ctor !== "handle" && !(rt.ctor === "gc" && rt.params.includes("weak"))
        ? (expandTypeAlias(dc, rt.inner) ?? rt.inner)
        : rt;
    if (bt.kind === "TypeArray" || bt.kind === "TypeSlice") return null;
    if (bt.kind !== "TypeName") return null;
    const rn = nomName(bt);
    if (dc.state.ctx.typeParams.has(rn)) return null;
    if (BUILTIN_METHODS.get(`${rn}.iterate`)?.isIter === true) return null;
    const sel = pickProvider(dc.in.idx, { kind: "member", name: "iterate" }, bt);
    if (sel === null || sel.prov.entity.trait !== null || sel.prov.fn.isIter !== true) return null;
    const fn = sel.prov.fn;
    const sp = fn.params.find((p) => p.isSelf);
    const nonSelf = fn.params.filter((p) => !p.isSelf);
    if (sp === undefined || sp.mode !== null || nonSelf.length !== 0 || fn.typeParams.length !== 0) return null;
    const ms = memberCallSig(
      dc,
      sel,
      { ty: bt, noteTy: recvTy0 },
      { node: null, typeArgs: undefined, argTys: () => [], expected: null, commit: false },
      span,
      commit,
    );
    const { implArgs } = implInstOf(sel, span);
    const binary = isIterDeclBinary(fn, false);
    const implId = implIdOf(sel.prov.entity);
    const modKey = sel.prov.entity.modKey ?? dc.in.curModKey;
    const callInst: CallInst = {
      recvTy: recvTy0,
      implArgs,
      dictArgs: [],
      recvDicts: false,
      implId,
      ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
    };
    return {
      payloadTy: ms?.ret ?? fn.ret?.type ?? null,
      binary,
      consuming: false,
      kind: "user_method",
      name: "iterate",
      fnDecl: fn,
      meta: {
        binary,
        kind: "user_method",
        consuming: false,
        implicit: true,
        ownerKey: rn,
        methodName: "iterate",
        implId,
        modKey,
        callInst,
      },
    };
  }
  // into_iterate(own self)：仅剥至多一层 heap（P39-2 / R08 §4.5；不剥 gc / borrow / arena / handle / raw）
  const unwrapped = rt.kind === "TypeRef" && rt.ctor === "heap" ? (expandTypeAlias(dc, rt.inner) ?? rt.inner) : rt;
  if (unwrapped.kind === "TypeArray") {
    const b = BUILTIN_METHODS.get("[N]T.into_iterate");
    return {
      payloadTy: expandTypeAlias(dc, unwrapped.elem) ?? unwrapped.elem,
      binary: false,
      consuming: true,
      kind: "builtin",
      name: "into_iterate",
      hostKey: "[N]T",
      ...(b !== undefined ? { builtinSig: b } : {}),
      targs: [unwrapped.elem],
      meta: { binary: false, kind: "builtin", consuming: true, implicit: true, ownerKey: "[N]T", methodName: "into_iterate" },
    };
  }
  if (unwrapped.kind === "TypeName") {
    const rn = nomName(unwrapped);
    if (rn === "Vec" || rn === "InlineBuf") {
      const targs = unwrapped.segArgs[unwrapped.segArgs.length - 1] ?? [];
      const elem = expandTypeAlias(dc, targs[0] ?? null) ?? (targs[0] ?? null);
      const b = BUILTIN_METHODS.get(`${rn}.into_iterate`);
      return {
        payloadTy: elem,
        binary: false,
        consuming: true,
        kind: "builtin",
        name: "into_iterate",
        hostKey: rn,
        ...(b !== undefined ? { builtinSig: b } : {}),
        targs,
        meta: { binary: false, kind: "builtin", consuming: true, implicit: true, ownerKey: rn, methodName: "into_iterate" },
      };
    }
    if (dc.state.ctx.typeParams.has(rn)) return null;
    const sel = pickProvider(dc.in.idx, { kind: "member", name: "into_iterate" }, unwrapped);
    if (sel === null || sel.prov.entity.trait !== null || sel.prov.fn.isIter !== true) return null;
    const fn = sel.prov.fn;
    const sp = fn.params.find((p) => p.isSelf);
    const nonSelf = fn.params.filter((p) => !p.isSelf);
    if (sp === undefined || sp.mode !== "own" || nonSelf.length !== 0 || fn.typeParams.length !== 0) return null;
    const ms = memberCallSig(
      dc,
      sel,
      { ty: unwrapped, noteTy: recvTy0 },
      { node: null, typeArgs: undefined, argTys: () => [], expected: null, commit: false },
      span,
      commit,
    );
    const { implArgs } = implInstOf(sel, span);
    const implId = implIdOf(sel.prov.entity);
    const modKey = sel.prov.entity.modKey ?? dc.in.curModKey;
    const callInst: CallInst = {
      recvTy: recvTy0,
      implArgs,
      dictArgs: [],
      recvDicts: false,
      implId,
      ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
    };
    return {
      payloadTy: ms?.ret ?? fn.ret?.type ?? null,
      binary: false,
      consuming: true,
      kind: "user_method",
      name: "into_iterate",
      fnDecl: fn,
      meta: {
        binary: false,
        kind: "user_method",
        consuming: true,
        implicit: true,
        ownerKey: rn,
        methodName: "into_iterate",
        implId,
        modKey,
        callInst,
      },
    };
  }
  return null;
};

/** 裸 `iter fn` 函数名作值检测（`val f = my_iter` / `val f = mod.my_iter` → E0349） */
export const isIterFnValueRef = (dc: DeclCheckCtx, x: Expr, env: ReadonlyMap<string, TypeExpr>): boolean => {
  if (x.kind === "IdentExpr" && !env.has(x.name)) {
    return dc.in.idx.fns.get(identName(x))?.isIter === true;
  }
  if (x.kind === "FieldExpr") {
    return modFnOf(dc, x)?.isIter === true;
  }
  return false;
};

/** P-23：表达式内是否含 iter fn 调用或裸 iter fn 名（剥壳、被调链宿主、if/match 分支尾值）——
    含则该表达式的相容/定型级联一律跳过（E0349 已在调用点上报） */
export const containsIterCall = (dc: DeclCheckCtx, x: Expr, env: ReadonlyMap<string, TypeExpr>, d = 0): boolean => {
  if (d > 12) return false;
  if (iterCallInfo(dc, x, env) !== null || isIterFnValueRef(dc, x, env)) return true;
  switch (x.kind) {
    case "UnaryExpr": return containsIterCall(dc, x.operand, env, d + 1);
    case "CallExpr":
      return (x.callee.kind === "FieldExpr" && iterCallInfo(dc, x.callee.target, env) !== null) ||
        x.args.some((a) => containsIterCall(dc, a.value, env, d + 1));
    default: {
      // S5b2：分支值位经通用壳拆解（任一臂的值含 iter 调用）
      const sh = exprShellOf(x);
      // 臂内的 `p.m()` 要按臂的作用域求值（`if p != null { p.iter() }` 里 p 已窄化）：同一节点只按一种环境求值，不先按外层可空类型写一遍（S2.1b-5 第 3 步，typeOf 写入冲突）
      return sh !== null && sh.arms.some((a) => { const v = armValue(a); return v !== null && containsIterCall(dc, v, shellArmEnv(dc, a, env, x.span), d + 1); });
    }
  }
};

/** D296：签名位置的类型严格相等（不忽略 TypeRef.params / TypeDyn.mode / 泛型实参，支持方法泛型规范化占位 `__ts_mp_N`） */
const isVoidLike = (dc: DeclCheckCtx, t: TypeExpr | null): boolean => {
  if (t === null) return true;
  const e = expandTypeAlias(dc, t) ?? t;
  return e.kind === "TypeName" && nomName(e) === "void";
};

function sigTypeSame(dc: DeclCheckCtx, w0: TypeExpr | null, a0: TypeExpr | null): boolean {
  if (isVoidLike(dc, w0) && isVoidLike(dc, a0)) return true;
  if (w0 === null || a0 === null) return false;
  const w = expandTypeAlias(dc, w0) ?? w0;
  const a = expandTypeAlias(dc, a0) ?? a0;
  if (w.kind !== a.kind) return false;
  switch (w.kind) {
    case "TypeName": {
      const aa = a as Extract<TypeExpr, { kind: "TypeName" }>;
      if (
        (w.path.length === 1 && w.path[0]!.startsWith("__ts_mp_")) ||
        (aa.path.length === 1 && aa.path[0]!.startsWith("__ts_mp_"))
      ) {
        return w.path.length === 1 && aa.path.length === 1 && w.path[0] === aa.path[0];
      }
      if (isAbstractAssocProj(w) || isAbstractAssocProj(aa) || isConcreteAssocProj(w) || isConcreteAssocProj(aa)) {
        return w.path.length === aa.path.length && w.path.every((s, i) => s === aa.path[i]);
      }
      if (nomName(w) !== nomName(aa)) return false;
      const wa = lastTypeArgs(w), aaArgs = lastTypeArgs(aa);
      return wa.length === aaArgs.length && wa.every((x, i) => sigTypeSame(dc, x, aaArgs[i]!));
    }
    case "TypeRef": {
      const aa = a as Extract<TypeExpr, { kind: "TypeRef" }>;
      if (w.ctor !== aa.ctor) return false;
      if (w.params.length !== aa.params.length) return false;
      const wp = [...w.params].sort().join(","), ap = [...aa.params].sort().join(",");
      return wp === ap && sigTypeSame(dc, w.inner, aa.inner);
    }
    case "TypeDyn": {
      const aa = a as Extract<TypeExpr, { kind: "TypeDyn" }>;
      return w.mode === aa.mode && sigTypeSame(dc, w.target, aa.target);
    }
    case "TypeNullable":
      return sigTypeSame(dc, w.inner, (a as Extract<TypeExpr, { kind: "TypeNullable" }>).inner);
    case "TypeSlice": {
      const aa = a as Extract<TypeExpr, { kind: "TypeSlice" }>;
      return Boolean(w.mutable) === Boolean(aa.mutable) && sigTypeSame(dc, w.elem, aa.elem);
    }
    case "TypeArray": {
      const aa = a as Extract<TypeExpr, { kind: "TypeArray" }>;
      return (w.len === aa.len || typeSame(dc, w, aa)) && sigTypeSame(dc, w.elem, aa.elem);
    }
    case "TypeTuple": {
      const aa = a as Extract<TypeExpr, { kind: "TypeTuple" }>;
      return w.items.length === aa.items.length && w.items.every((x, i) => sigTypeSame(dc, x, aa.items[i]!));
    }
    case "TypeResult": {
      const aa = a as Extract<TypeExpr, { kind: "TypeResult" }>;
      return sigTypeSame(dc, w.ok, aa.ok) && errorSpecSame(w.error, aa.error);
    }
    case "TypeFn": {
      const aa = a as Extract<TypeExpr, { kind: "TypeFn" }>;
      return w.params.length === aa.params.length
        && w.paramModes.length === aa.paramModes.length
        && w.paramModes.every((m, i) => m === aa.paramModes[i])
        && sigTypeSame(dc, w.ret.type, aa.ret.type)
        && errorSpecSame(w.ret.error, aa.ret.error)
        && w.params.every((p, i) => sigTypeSame(dc, p, aa.params[i]!));
    }
    default:
      return typeSame(dc, w, a);
  }
}

/** 将方法级泛型形参按位置规范化为 `__ts_mp_0`..`__ts_mp_n`，允许各候选使用不同形参名（如 `<U>` vs `<K>`） */
function canonMethodTp(t: TypeExpr | null, mTps: readonly TypeParam[], span: SourceSpan): TypeExpr | null {
  if (t === null || mTps.length === 0) return t;
  const canonArgs: TypeExpr[] = mTps.map((_, j) => ({ kind: "TypeName", path: [`__ts_mp_${j}`], segArgs: [[]], span } as TypeExpr));
  return substTypeParams(t, mTps, canonArgs);
}

/** 类型集跨候选单槽类型统一（D296）：先按候选自替换（Self/cand → T）比较，再按具体类型（Self → cand）比较 */
function unifyTypeSetSlot(
  dc: DeclCheckCtx,
  rawTypes: readonly (TypeExpr | null)[],
  cands: readonly TypeExpr[],
  tpTy: TypeExpr,
): { readonly ok: true; readonly mode: "self" | "concrete" } | { readonly ok: false; readonly badIdx: number } {
  const subs = rawTypes.map((t, k) => substCand(dc, t, cands[k]!, tpTy));
  let firstSubBad = -1;
  for (let k = 1; k < subs.length; k++) {
    if (!sigTypeSame(dc, subs[0]!, subs[k]!)) {
      firstSubBad = k;
      break;
    }
  }
  if (firstSubBad === -1) return { ok: true, mode: "self" };
  const concs = rawTypes.map((t, k) => substSelf(t, cands[k]!));
  if (concs.every((ct, k) => k === 0 || sigTypeSame(dc, concs[0]!, ct))) {
    return { ok: true, mode: "concrete" };
  }
  return { ok: false, badIdx: firstSubBad };
}

export type TypeSetFieldResult =
  | { readonly kind: "ok"; readonly type: TypeExpr | null }
  | { readonly kind: "missing" }
  | { readonly kind: "mismatch"; readonly cand0: TypeExpr; readonly badCand: TypeExpr; readonly ty0: TypeExpr | null; readonly badTy: TypeExpr | null };

/** 类型集跨候选字段类型一致性判定（D296：`memberTyOf` 与 `checkFieldAccess` 共用） */
export function resolveTypeSetField(dc: DeclCheckCtx, cands: CandSet, tpTy: TypeExpr, fieldName: string): TypeSetFieldResult {
  const cts = candTypes(cands);
  if (cts.length === 0) return { kind: "missing" };
  const rawFields: (TypeExpr | null)[] = [];
  const projLookup = assocTraitLookup(dc.in.idx);
  for (const cand of cts) {
    const st = dc.in.idx.structs.get(typeHeadName(cand));
    const f = st?.members.find((m) => m.kind === "FieldDecl" && m.name === fieldName);
    if (f?.kind !== "FieldDecl") return { kind: "missing" };
    // 台账 D189：泛型字段按候选的实例实参代入（`W<i64>.v` 得 `i64`，不是泛型形参名 `T`）
    const ft = expandTypeAlias(dc, f.type);
    const cargs = cand.kind === "TypeName" ? (cand.segArgs[cand.segArgs.length - 1] ?? []) : [];
    const inst = ft !== null && st!.typeParams.length > 0 && cargs.length === st!.typeParams.length
      ? substTypeParams(ft, st!.typeParams, [...cargs], projLookup)
      : ft;
    rawFields.push(inst);
  }
  const u = unifyTypeSetSlot(dc, rawFields, cts, tpTy);
  if (!u.ok) {
    return { kind: "mismatch", cand0: cts[0]!, badCand: cts[u.badIdx]!, ty0: rawFields[0]!, badTy: rawFields[u.badIdx]! };
  }
  return { kind: "ok", type: u.mode === "self" ? substCand(dc, rawFields[0]!, cts[0]!, tpTy) : substSelf(rawFields[0]!, cts[0]!) };
}

type TypeSetSigResult =
  | { readonly hit: false }
  | { readonly hit: true; readonly sig: SigResult | null };

/** 类型集跨候选实例方法签名校验与统一（D296；独立成函避免扩大 `sigOf` 递归栈帧） */
function typeSetMethodSig(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "CallExpr" }>,
  methodName: string,
  recvKey: string,
  cs: CandSet,
  bt0: TypeExpr,
  env: ReadonlyMap<string, TypeExpr>,
  expected: TypeExpr | null,
  commit: boolean,
): TypeSetSigResult {
  const cts = candTypes(cs);
  const cand0 = cts[0]!;
  const head0 = typeHeadName(cand0);
  const builtins = cts.map((cand) => BUILTIN_METHODS.get(`${typeHeadName(cand)}.${methodName}`));
  if (builtins.every((b) => b !== undefined)) {
    // 设计卡 FC-3：类型集形参调用内建方法前逐候选检查 BuiltinSig.typeParamBounds（任一候选不满足报 E0515 并返回 null）
    let allCandBoundsOk = true;
    for (let k = 0; k < cts.length; k++) {
      const cand = cts[k]!;
      const candArgs: readonly TypeExpr[] =
        cand.kind === "TypeName" ? (cand.segArgs[cand.segArgs.length - 1] ?? [])
        : cand.kind === "TypeSlice" || cand.kind === "TypeArray" ? [cand.elem]
        : cand.kind === "TypeNullable" ? [cand.inner]
        : [];
      const res = checkBuiltinSigBounds(dc, builtins[k]!, typeHeadName(cand), showType(dc, cand), methodName, [...candArgs, ...(e.typeArgs ?? [])], e.span, true);
      if (!res.ok) allCandBoundsOk = false;
    }
    if (!allCandBoundsOk) return { hit: true, sig: null };
    const b0 = builtins[0]!;
    const p0 = b0.sig.params.filter((p) => !p.isSelf);
    const selfMode0 = b0.sig.params.find((p) => p.isSelf)?.mode ?? null;
    for (let k = 1; k < cts.length; k++) {
      const bk = builtins[k]!;
      const pk = bk.sig.params.filter((p) => !p.isSelf);
      const selfModeK = bk.sig.params.find((p) => p.isSelf)?.mode ?? null;
      if (selfMode0 !== selfModeK) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的内建方法 \`${methodName}\` 的 self 模态不一致`, e.span);
        return { hit: true, sig: null };
      }
      if (b0.sig.typeParams.length !== bk.sig.typeParams.length) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的内建方法 \`${methodName}\` 的泛型形参个数不一致`, e.span);
        return { hit: true, sig: null };
      }
      if (p0.length !== pk.length) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的内建方法 \`${methodName}\` 的参数个数不一致（${p0.length} vs ${pk.length}）`, e.span);
        return { hit: true, sig: null };
      }
      for (let j = 0; j < p0.length; j++) {
        if ((p0[j]!.mode ?? null) !== (pk[j]!.mode ?? null)) {
          diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的内建方法 \`${methodName}\` 第 ${j + 1} 个参数模态不一致`, e.span);
          return { hit: true, sig: null };
        }
      }
      if ((b0.err ?? null) !== (bk.err ?? null)) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的内建方法 \`${methodName}\` 的错误通道不一致`, e.span);
        return { hit: true, sig: null };
      }
    }
    const unifiedParams: (TypeExpr | null)[] = [];
    for (let j = 0; j < p0.length; j++) {
      const rawSlot = builtins.map((bk) => coreToTypeExprOpt(bk!.sig.params.filter((p) => !p.isSelf)[j]!.ty, [], bk!.sig.typeParams, e.span));
      const u = unifyTypeSetSlot(dc, rawSlot, cts, bt0);
      if (!u.ok) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[u.badIdx]!)}\` 的内建方法 \`${methodName}\` 第 ${j + 1} 个参数类型不一致（\`${rawSlot[0] ? showType(dc, rawSlot[0]) : "void"}\` vs \`${rawSlot[u.badIdx] ? showType(dc, rawSlot[u.badIdx]!) : "void"}\`）`, e.span);
        return { hit: true, sig: null };
      }
      unifiedParams.push(u.mode === "self" ? substCand(dc, rawSlot[0]!, cand0, bt0) : substSelf(rawSlot[0]!, cand0));
    }
    const rawRets = builtins.map((bk) => coreToTypeExprOpt(bk!.sig.ret, [], bk!.sig.typeParams, e.span));
    const uRet = unifyTypeSetSlot(dc, rawRets, cts, bt0);
    if (!uRet.ok) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[uRet.badIdx]!)}\` 的内建方法 \`${methodName}\` 返回类型不一致（\`${rawRets[0] ? showType(dc, rawRets[0]) : "void"}\` vs \`${rawRets[uRet.badIdx] ? showType(dc, rawRets[uRet.badIdx]!) : "void"}\`）`, e.span);
      return { hit: true, sig: null };
    }
    const okRet = uRet.mode === "self" ? substCand(dc, rawRets[0]!, cand0, bt0) : substSelf(rawRets[0]!, cand0);
    return {
      hit: true,
      sig: {
        params: unifiedParams,
        paramModes: p0.map((p) => p.mode ?? null),
        ret: wrapBuiltinRet(okRet, b0.err, e.span),
        callee: { kind: "builtin", recvMode: selfMode0, label: `${head0}.${methodName}` },
      },
    };
  }
  // 台账 D189 / D296：按完整候选类型选 impl 提供者（实例各看各的目标模式）；校验全部候选的方法签名一致性后统一替换候选类型为类型形参
  const sels = cts.map((cand) => pickProvider(dc.in.idx, { kind: "member", name: methodName }, cand));
  if (!sels.every((s) => s !== null)) return { hit: false };
  const sel0 = sels[0]!;
  const m0 = sel0.prov.fn;
  const projLookup = assocTraitLookup(dc.in.idx);
  const m0HasSelf = m0.params[0]?.isSelf === true;
  const m0SelfMode = m0HasSelf ? (m0.params[0]!.mode ?? null) : null;
  const m0NonSelf = m0.params.filter((p) => !p.isSelf);
  const instRaw = (k: number, t: TypeExpr | null): TypeExpr | null => {
    if (t === null) return null;
    const { implTps, implArgs } = implInstOf(sels[k]!, e.span);
    return implTps.length === 0 ? t : substTypeParams(t, implTps, implArgs, projLookup);
  };
  const instCanon = (k: number, t: TypeExpr | null): TypeExpr | null => {
    const r = instRaw(k, t);
    return canonMethodTp(r, sels[k]!.prov.fn.typeParams, e.span);
  };
  for (let k = 1; k < cts.length; k++) {
    const mk = sels[k]!.prov.fn;
    const mkHasSelf = mk.params[0]?.isSelf === true;
    const mkSelfMode = mkHasSelf ? (mk.params[0]!.mode ?? null) : null;
    const mkNonSelf = mk.params.filter((p) => !p.isSelf);
    if (m0HasSelf !== mkHasSelf) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 接收者形式不一致`, e.span);
      return { hit: true, sig: null };
    }
    if (m0SelfMode !== mkSelfMode) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 的 self 模态不一致（\`${m0SelfMode ?? "self"}\` vs \`${mkSelfMode ?? "self"}\`）`, e.span);
      return { hit: true, sig: null };
    }
    if (m0.typeParams.length !== mk.typeParams.length || m0.typeParams.some((tp, j) => tp.isConst !== mk.typeParams[j]!.isConst)) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 的泛型形参声明不一致`, e.span);
      return { hit: true, sig: null };
    }
    if (m0NonSelf.length !== mkNonSelf.length) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 的参数个数不一致（${m0NonSelf.length} vs ${mkNonSelf.length}）`, e.span);
      return { hit: true, sig: null };
    }
    for (let j = 0; j < m0NonSelf.length; j++) {
      const pm0 = m0NonSelf[j]!.mode ?? null;
      const pmk = mkNonSelf[j]!.mode ?? null;
      if (pm0 !== pmk) {
        diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 第 ${j + 1} 个参数模态不一致（\`${pm0 ?? "默认只读"}\` vs \`${pmk ?? "默认只读"}\`）`, e.span);
        return { hit: true, sig: null };
      }
    }
    if (!errorSpecSame(m0.ret?.error ?? null, mk.ret?.error ?? null)) {
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的方法 \`${methodName}\` 的错误通道不一致`, e.span);
      return { hit: true, sig: null };
    }
  }
  const subbedP: (TypeExpr | null)[] = [];
  for (let j = 0; j < m0NonSelf.length; j++) {
    const canonSlot = sels.map((s, k) => instCanon(k, s!.prov.fn.params.filter((p) => !p.isSelf)[j]!.type));
    const u = unifyTypeSetSlot(dc, canonSlot, cts, bt0);
    if (!u.ok) {
      const raw0 = instRaw(0, m0NonSelf[j]!.type);
      const rawBad = instRaw(u.badIdx, sels[u.badIdx]!.prov.fn.params.filter((p) => !p.isSelf)[j]!.type);
      diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[u.badIdx]!)}\` 的方法 \`${methodName}\` 第 ${j + 1} 个参数类型不一致（\`${raw0 ? showType(dc, raw0) : "void"}\` vs \`${rawBad ? showType(dc, rawBad) : "void"}\`）`, e.span);
      return { hit: true, sig: null };
    }
    const raw0 = instRaw(0, m0NonSelf[j]!.type);
    subbedP.push(u.mode === "self" ? substCand(dc, raw0, cand0, bt0) : substSelf(raw0, cand0));
  }
  const canonRets = sels.map((s, k) => instCanon(k, s!.prov.fn.ret?.type ?? null));
  const uRet = unifyTypeSetSlot(dc, canonRets, cts, bt0);
  if (!uRet.ok) {
    const raw0 = instRaw(0, m0.ret?.type ?? null);
    const rawBad = instRaw(uRet.badIdx, sels[uRet.badIdx]!.prov.fn.ret?.type ?? null);
    diag(dc, E0345, `类型形参 \`${recvKey}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[uRet.badIdx]!)}\` 的方法 \`${methodName}\` 返回类型不一致（\`${raw0 ? showType(dc, raw0) : "void"}\` vs \`${rawBad ? showType(dc, rawBad) : "void"}\`）`, e.span);
    return { hit: true, sig: null };
  }
  const rawRet0 = instRaw(0, m0.ret?.type ?? null);
  const okRet = uRet.mode === "self" ? substCand(dc, rawRet0, cand0, bt0) : substSelf(rawRet0, cand0);
  // 泛型方法同样单趟实例化并直接写注解（impl 字典取自接收者值）
  if (m0.typeParams.length > 0) {
    const argInfo = callArgTys(dc, e.args, env);
    const mInst = instantiateSig(dc, e.span, `${head0}.${methodName}`, m0.typeParams, e.typeArgs,
      subbedP,
      argInfo.constrained,
      okRet, expected, undefined, undefined, argInfo.fallback);
    const mArgs = mInst.args;
    const hasUndet = mInst.undet.some((x) => x);
    const retHasUndet = retUsesUndet(okRet, m0.typeParams, mInst.undet);
    if (commit && !reportUndetInst(dc, e, mInst.undet)) {
      writeCallInst(e, { recvTy: bt0, implArgs: [], dictArgs: mArgs, recvDicts: true });
    }
    return {
      hit: true,
      sig: {
        params: subbedP.map((pt) => (pt !== null ? (isBareUndetParam(pt, m0.typeParams, mInst.undet) ? OPAQUE : substTypeParams(pt, m0.typeParams, mArgs, projLookup)) : null)),
        paramModes: m0NonSelf.map((p) => p.mode),
        ret: fullRet(m0.ret !== null
          ? { ...m0.ret, type: okRet !== null ? substTypeParams(okRet, m0.typeParams, mArgs, projLookup) : m0.ret.type }
          : null, e.span),
        callee: { kind: "fns", fns: sels.map((s) => s!.prov.fn) },
        ...(hasUndet ? { hasUndet: true } : {}),
        ...(retHasUndet ? { retHasUndet: true } : {}),
      },
    };
  }
  const ret = m0.ret?.error && okRet
    ? ({ kind: "TypeResult", ok: okRet, error: m0.ret.error, span: e.span } as TypeExpr)
    : okRet;
  // 非泛型类型集分派方法单趟直接写注解（dictArgs 空）
  if (commit) writeCallInst(e, { recvTy: bt0, implArgs: [], dictArgs: [], recvDicts: true });
  return {
    hit: true,
    sig: {
      params: subbedP,
      paramModes: m0NonSelf.map((p) => p.mode),
      ret,
      callee: { kind: "fns", fns: sels.map((s) => s!.prov.fn) },
    },
  };
}

/** 类型集跨候选内建关联函数签名校验与统一（D296；独立成函避免扩大 `sigOf` 递归栈帧） */
function typeSetAssocFuncSig(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "CallExpr" }>,
  funcName: string,
  host: string,
  csAssoc: CandSet,
  tpTy: TypeExpr,
): TypeSetSigResult {
  const cts = candTypes(csAssoc);
  const cand0 = cts[0]!;
  // 关闭 D442：类型集全体候选共同满足 Default（含内建标量/Vec/String 与用户 impl Default）时直接支持 T.default() -> T，无需叠写 + Default
  if (
    funcName === "default" &&
    cts.length > 0 &&
    cts.every((cand) => satisfiesTrait(dc, cand, "Default", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets))
  ) {
    const allBuiltinDefault = cts.every((cand) => lookupBuiltinTraitImpl(typeHeadName(cand), "Default") !== undefined);
    let defaultCallee: ResolvedCallee | undefined;
    if (allBuiltinDefault) {
      defaultCallee = { kind: "builtin", recvMode: null, label: `${host}.default` };
    } else {
      const userFns: FnDecl[] = [];
      let allResolved = true;
      for (const cand of cts) {
        if (lookupBuiltinTraitImpl(typeHeadName(cand), "Default") !== undefined) continue;
        const sel = pickProvider(dc.in.idx, { kind: "member", name: "default" }, cand);
        if (sel === null) {
          allResolved = false;
          break;
        }
        userFns.push(sel.prov.fn);
      }
      if (allResolved) defaultCallee = { kind: "fns", fns: userFns };
    }
    return {
      hit: true,
      sig: {
        params: [],
        paramModes: [],
        ret: tpTy,
        ...(defaultCallee !== undefined ? { callee: defaultCallee } : {}),
      },
    };
  }
  const builtins = cts.map((cand) => BUILTIN_FUNCS.get(`${typeHeadName(cand)}.${funcName}`));
  if (!builtins.every((b) => b !== undefined)) return { hit: false };
  // 设计卡 FC-3：类型集形参调用内建关联函数前逐候选检查 BuiltinSig.typeParamBounds
  let allAssocBoundsOk = true;
  for (let k = 0; k < cts.length; k++) {
    const cand = cts[k]!;
    const candArgs: readonly TypeExpr[] =
      cand.kind === "TypeName" ? (cand.segArgs[cand.segArgs.length - 1] ?? [])
      : cand.kind === "TypeSlice" || cand.kind === "TypeArray" ? [cand.elem]
      : cand.kind === "TypeNullable" ? [cand.inner]
      : [];
    const res = checkBuiltinSigBounds(dc, builtins[k]!, typeHeadName(cand), showType(dc, cand), funcName, [...candArgs, ...(e.typeArgs ?? [])], e.span, true);
    if (!res.ok) allAssocBoundsOk = false;
  }
  if (!allAssocBoundsOk) return { hit: true, sig: null };
  const b0 = builtins[0]!;
  const p0 = b0.sig.params.filter((p) => !p.isSelf);
  for (let k = 1; k < cts.length; k++) {
    const bk = builtins[k]!;
    const pk = bk.sig.params.filter((p) => !p.isSelf);
    if (b0.sig.typeParams.length !== bk.sig.typeParams.length) {
      diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的关联函数 \`${funcName}\` 的泛型形参个数不一致`, e.span);
      return { hit: true, sig: null };
    }
    if (p0.length !== pk.length) {
      diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的关联函数 \`${funcName}\` 的参数个数不一致（${p0.length} vs ${pk.length}）`, e.span);
      return { hit: true, sig: null };
    }
    for (let j = 0; j < p0.length; j++) {
      if ((p0[j]!.mode ?? null) !== (pk[j]!.mode ?? null)) {
        diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的关联函数 \`${funcName}\` 第 ${j + 1} 个参数模态不一致`, e.span);
        return { hit: true, sig: null };
      }
    }
    if ((b0.err ?? null) !== (bk.err ?? null)) {
      diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[k]!)}\` 的关联函数 \`${funcName}\` 的错误通道不一致`, e.span);
      return { hit: true, sig: null };
    }
  }
  const unifiedParams: (TypeExpr | null)[] = [];
  for (let j = 0; j < p0.length; j++) {
    const rawSlot = builtins.map((bk) => coreToTypeExprOpt(bk!.sig.params.filter((p) => !p.isSelf)[j]!.ty, [], bk!.sig.typeParams, e.span));
    const u = unifyTypeSetSlot(dc, rawSlot, cts, tpTy);
    if (!u.ok) {
      diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[u.badIdx]!)}\` 的关联函数 \`${funcName}\` 第 ${j + 1} 个参数类型不一致`, e.span);
      return { hit: true, sig: null };
    }
    unifiedParams.push(u.mode === "self" ? substCand(dc, rawSlot[0]!, cand0, tpTy) : substSelf(rawSlot[0]!, cand0));
  }
  const rawRets = builtins.map((bk) => coreToTypeExprOpt(bk!.sig.ret, [], bk!.sig.typeParams, e.span));
  const uRet = unifyTypeSetSlot(dc, rawRets, cts, tpTy);
  if (!uRet.ok) {
    diag(dc, E0345, `类型形参 \`${host}\` 的候选 \`${showType(dc, cand0)}\` 与 \`${showType(dc, cts[uRet.badIdx]!)}\` 的关联函数 \`${funcName}\` 返回类型不一致`, e.span);
    return { hit: true, sig: null };
  }
  const okRet = uRet.mode === "self" ? substCand(dc, rawRets[0]!, cand0, tpTy) : substSelf(rawRets[0]!, cand0);
  return {
    hit: true,
    sig: {
      params: unifiedParams,
      paramModes: p0.map((p) => p.mode ?? null),
      ret: wrapBuiltinRet(okRet, b0.err, e.span),
      callee: { kind: "builtin", recvMode: null, label: `${host}.${funcName}` },
    },
  };
}

/** S2.1b-3：TypeName 宿主上的字段/属性成员定型（FieldExpr 与 OptChainExpr 共用） */
export const memberTyOf = (dc: DeclCheckCtx, bt0: TypeExpr | null, name: string): TypeExpr | null => {
  let bt = expandTypeAlias(dc, bt0);
  // S2.1b-3 复验 B5：剥 heap 等 TypeRef——字段投影按宿主名义类型走；
  // 二次复验 R-B1：不剥 TypeNullable——`o.x` 于 `o: T?` 必须先窄化（core/01 §1.4 第 2 条）
  while (bt !== null && bt.kind === "TypeRef") {
      if (bt.ctor === "handle" || bt.ctor === "raw") return null; // 句柄与原生指针 raw 不自动脱壳（P-20 裁定 4；关闭 D385）
    bt = expandTypeAlias(dc, bt.inner);
  }
  if (bt !== null && bt.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(name);
    return idx !== null && idx < bt.items.length ? expandTypeAlias(dc, bt.items[idx]!) : null;
  }
  if (bt === null || bt.kind !== "TypeName" || isConcreteAssocProj(bt) || isAbstractAssocProj(bt)) return null;
  const tname = nomName(bt);
    if ((tname === "Range" || tname === "RangeInclusive") && (name === "start" || name === "end")) {
    return expandTypeAlias(dc, bt.segArgs[bt.segArgs.length - 1]?.[0] ?? null);
  }
  if (dc.state.ctx.typeParams.has(tname)) {
    const cands = dc.state.ctx.typeParamSets.get(tname);
    if (cands !== undefined && cands.size > 0) {
      const res = resolveTypeSetField(dc, cands, bt, name);
      if (res.kind === "ok") return res.type;
      return null;
    }
  }
  const bm = BUILTIN_METHODS.get(`${tname}.${name}`);
  if (bm !== undefined && bm.sig.params.length <= 1 && bm.sig.ret !== null) {
    return coreToTypeExpr(bm.sig.ret, [], [], bt.span);
  }
  return fieldDeclTyOf(dc, bt0, name);
};

/** 被调名解析为类型名（类型名不在值命名空间，`u64(x)`/`Vec(x)` 不是合法调用形态）——类型构造写 `T { v }`，转换写 `.as<T>()` */
export const typeNameCallee = (dc: DeclCheckCtx, name: string): boolean =>
  dc.state.ctx.typeParams.has(name) ||
  BUILTIN_HOSTS.has(resolveNominalHost(dc, name)) ||
  dc.in.idx.structs.has(name) || dc.in.idx.enums.has(name) || dc.in.idx.traits.has(name) ||
  dc.in.idx.typeSets.has(name) || dc.in.idx.errors.has(name);

/** 被调者解析到用户声明或任意非空函数值（设计卡 D305 + D299：所有非空 TypeFn 被调无论语法形状一律走 E0346 实参个数校验）。 */
export function userCallee(dc: DeclCheckCtx, e: Extract<Expr, { kind: "CallExpr" }>, env: ReadonlyMap<string, TypeExpr>): boolean {
  const c = e.callee;
  if (resolveCalleeFnValue(dc, c, env).kind === "callable") return true;
  if (c.kind === "IdentExpr") {
    if (env.has(c.name)) return false;
    return dc.in.idx.fns.has(identName(c));
  }
  if (c.kind !== "FieldExpr") return false;
  // 关联路径：用户类型与内建类型（内建签名来自 next/10 注册表，同样定长）
  if (c.target.kind === "IdentExpr" && !env.has(c.target.name)) return true;
  let rt = synth(dc, c.target, env);
  if (rt?.kind === "TypeRef" && rt.ctor === "raw") return true;
  if (rt?.kind === "TypeRef") rt = rt.inner;
  if (rt?.kind === "TypeNullable") rt = rt.inner;
  if (rt?.kind === "TypeDyn") return true;
  return rt !== null && rt !== undefined;
}
