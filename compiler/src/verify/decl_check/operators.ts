// decl_check/operators.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { type CallInst, type Expr, type FnDecl, type Inst, type ResolvedCallee, type TypeExpr, type TypeName, type TypeParam, traitDeclKeyOfImpl } from "../../core/ast.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import { expandTypeParamConstraints, type ResolvedTraitBound } from "../../sema/bound_alias.ts";
import { isExclusiveViewType, uniqueMoveType } from "../../sema/predicates.ts";
import { operatorOf } from "../../core/operator_attr.ts";
import { decodeJennyStringLit } from "../../core/string_lit.ts";
import { hasBuiltinIeeeCmp, lookupBuiltinOperator } from "../../sema/builtin_index.ts";
import { E0345, E0515, E0112, E0317 } from "./codes.ts";
import {
  recvKeyOf,
  substTypeParams,
  substSelf,
  fullRet,
  typeHeadName,
  ALLOWED_OPERATORS,
  INT_RANGES,
  FLOATS,
  SCALARS,
  OPAQUE,
  BUILTIN_HOSTS,
  scalarOf,
  BINARY_ARITH_BIT_OPS,
} from "./type_utils.ts";
import { type ImplProvider, patVarsOf, implIdOf, type OpResolution, recvBucketOf } from "../../sema/impl_pat.ts";
import { assocTraitLookup, implInstOf, pickProvider } from "./decl_index.ts";
import { expandTypeAlias, diag, knownName, effect, writeCallInst, reportUndetInst, retUsesUndet, isBareUndetParam, type DeclCheckCtx } from "./context.ts";
import { showType } from "./ctfe.ts";
import { type InferTy, type ProbeInferPack, solveParamFallbackInfer, unifyInferForParam } from "./solver.ts";
import {
  abstractBoundsOf,
  extractCandidateSets,
  satisfiesCandidateSet,
  satisfiesTrait,
  implBoundFailures,
  findTraitBoundOperatorInSet,
  findTraitBoundOperatorWithTrait,
  hasUnresolvedTraitBound,
  hasUnresolvedTraitBoundInSet,
} from "./bounds.ts";

/** R3-B2：调用点泛型实参推导——按形参类型与实参类型结构合一，找 `tp` 的绑定。
 *  覆盖：裸名（`x: T`）、数组长度（`[N]u8`）、名义实参嵌套（`Gn<M>` → M:=3）、可空/切片/元组/Result 递归。 */
export const unifyForParam = (dc: DeclCheckCtx, pt: TypeExpr, at: TypeExpr | null, tp: TypeParam, span: SourceSpan): TypeExpr | null => {
  if (at === null) return null;
  const pte = expandTypeAlias(dc, pt) ?? pt;
  const ate = expandTypeAlias(dc, at) ?? at;
  const bareName = (t: TypeExpr): string | null =>
      t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 ? t.path[0]! : null;
  const bn = bareName(pte);
  if (bn === tp.name) {
    if (tp.isConst) {
      // 常量位（`Gn<M>` / `[M]u8` 的实参位形态）：实参按 TypeConstArg 绑定；常量形参名 TypeName 原样转发
      if (ate.kind === "TypeConstArg") return ate;
      if (ate.kind === "TypeName" && ate.path.length === 1 && dc.state.ctx.constParams.has(ate.path[0]!)) return ate;
      return null;
    }
    return ate;
  }
    if (pte.kind === "TypeArray" && ate.kind === "TypeArray") {
    if (tp.isConst && pte.lenExpr?.kind === "IdentExpr" && pte.lenExpr.name === tp.name) {
      const lenE: Expr | null = ate.lenExpr
        ?? (ate.len !== "" ? ({ kind: "LiteralExpr", litKind: "int", value: ate.len, span } as unknown as Expr) : null);
      if (lenE !== null) return { kind: "TypeConstArg", expr: lenE, span } as TypeExpr;
    }
    return unifyForParam(dc, pte.elem, ate.elem, tp, span);
    }
    if (pte.kind === "TypeName" && ate.kind === "TypeName") {
    // 泛型实参只附着在类型段上，模块前缀段没有（E0318）：两侧按末段对齐，不按下标——同一个类型 `W<T>` 在形参里写 `a.W<T>`（两段），
    // 在 `a` 模块的声明里是 `W<i64>`（一段），按下标配对会把模块段的空实参和类型段的实参错开（台账 D67）
    for (let k = 0; k < pte.segArgs.length && k < ate.segArgs.length; k++) {
      const pa = pte.segArgs[pte.segArgs.length - 1 - k]!, aa = ate.segArgs[ate.segArgs.length - 1 - k]!;
      for (let j = 0; j < pa.length && j < aa.length; j++) {
        const r = unifyForParam(dc, pa[j]!, aa[j]!, tp, span);
        if (r !== null) return r;
      }
    }
    return null;
    }
    if (pte.kind === "TypeNullable" && ate.kind === "TypeNullable") return unifyForParam(dc, pte.inner, ate.inner, tp, span);
  // P-25 VC-5 第 3 类：形参 `[]T` 只与 `[]U` 合一，不从 `[N]U` / `Vec<U>` 推导
  if (pte.kind === "TypeSlice" && ate.kind === "TypeSlice") return unifyForParam(dc, pte.elem, ate.elem, tp, span);
  if (pte.kind === "TypeResult" && ate.kind === "TypeResult") return unifyForParam(dc, pte.ok, ate.ok, tp, span);
  if (pte.kind === "TypeTuple" && ate.kind === "TypeTuple") {
    for (let i = 0; i < pte.items.length && i < ate.items.length; i++) {
      const r = unifyForParam(dc, pte.items[i]!, ate.items[i]!, tp, span);
      if (r !== null) return r;
    }
  }
    if (pte.kind === "TypeFn" && ate.kind === "TypeFn") {
    const pp = pte.params;
    const ap = ate.params;
    for (let i = 0; i < pp.length && i < ap.length; i++) {
      const r = unifyForParam(dc, pp[i]!, ap[i]!, tp, span);
      if (r !== null) return r;
    }
    if (pte.ret !== null && ate.ret !== null) return unifyForParam(dc, pte.ret.type, ate.ret.type, tp, span);
  }
  return null;
};

export interface InstResult {
  readonly args: readonly TypeExpr[];
  readonly undet: readonly boolean[];
}

export const instantiateSig = (dc: DeclCheckCtx, 
  span: SourceSpan,
  label: string,
  typeParams: readonly TypeParam[],
  explicitArgs: readonly TypeExpr[] | undefined,
  paramPats: readonly (TypeExpr | null)[],
  argTys: readonly (TypeExpr | null)[],
  retPat: TypeExpr | null,
  expected: TypeExpr | null,
  argHard?: readonly boolean[],
  argFromCall?: readonly boolean[],
  fallbackArgTys?: ProbeInferPack,
): InstResult => {
  const out: (TypeExpr | undefined)[] = new Array<TypeExpr | undefined>(typeParams.length).fill(undefined);
  /** 显式给出的类型实参位：已定，不再与实参推断合一（D81）；实参按兼容判定进代换后的形参位置（含可空提升） */
  const given = typeParams.map(() => false);
  // 1) 显式实参：种类（常量位/类型位）与未知名逐位校验
  if (explicitArgs !== undefined) {
    for (let i = 0; i < Math.min(explicitArgs.length, typeParams.length); i++) {
      const tp = typeParams[i]!, ta = explicitArgs[i]!;
      // P-17 §2.5（m1）：常量位实参允许 TypeConstArg 或裸外层常量形参名（`cn<N>()` 的 N 是常量转发）
      const kindOk = tp.isConst === true
          ? ta.kind === "TypeConstArg" ||
          (ta.kind === "TypeName" && ta.path.length === 1 && dc.state.ctx.constParams.has(ta.path[0] ?? ""))
          : ta.kind !== "TypeConstArg" &&
          !(ta.kind === "TypeName" && ta.path.length === 1 && dc.state.ctx.constParams.has(ta.path[0] ?? ""));
      if (!kindOk) {
        diag(dc, E0345, `\`${label}\` 的泛型形参 \`${tp.name}\` 是${tp.isConst === true ? "常量位，实参须为常量表达式" : "类型位，实参须为类型"}`, ta.span);
        continue;
      }
        if (ta.kind !== "TypeConstArg") {
        const tn = expandTypeAlias(dc, ta) ?? ta;
        if (tn.kind === "TypeName" && !dc.state.ctx.typeParams.has(nomName(tn)) && !dc.state.ctx.constParams.has(nomName(tn)) && !knownName(dc, nomName(tn))) {
          // 未声明的类型名由名字解析报 E0347（resolver 的类型位置遍历，台账 D63），这里不重复；该位当作未给出
          continue;
        }
      }
      out[i] = ta;
      given[i] = true;
    }
  }
  // 2) 期望类型对返回模式合一（优先于按实参推导）
  // 台账 D116（用户 2026-11-15 裁定）：去向是 `T?` 而返回模式本身不可空时，那一层 `?` 不属于 `T`——值先按 `T` 定型、再经 NullLift 提升到可空
  // （与 `val k: i64? = v` 同口径），所以期望只作为后备：先让实参绑定，没绑出来的形参再用去掉可空层的期望合一（步骤 3 之后）。
  // 期望类型对泛型推断的影响只在这一处：去通道（`okWant`，D106）与去可空层都在这里取，不另开路径
  const expN = expected !== null ? (expandTypeAlias(dc, expected) ?? expected) : null;
  const retN = retPat !== null ? (expandTypeAlias(dc, retPat) ?? retPat) : null;
  const liftedWant = expN !== null && expN.kind === "TypeNullable" && retN !== null && retN.kind !== "TypeNullable" ? expN.inner : null;
  if (retPat !== null && expected !== null && liftedWant === null) {
    const expE = expandTypeAlias(dc, expected) ?? expected;
    for (let i = 0; i < typeParams.length; i++) {
      if (out[i] !== undefined) continue;
      const f = unifyForParam(dc, retPat, expE, typeParams[i]!, span);
      if (f !== null) out[i] = f;
    }
  }
  // 3) 按实参合一。字面量的自然类型不参与冲突（`O.S(1)` 进 `O<i32>` 仍按 i32）。
  // 已有静态类型的实参再绑出不同类型才是冲突（`ap(idd, c)` 的 T）。
  const sameInst = (a: TypeExpr, b: TypeExpr): boolean => {
    const ae = expandTypeAlias(dc, a) ?? a;
    const be = expandTypeAlias(dc, b) ?? b;
    return showType(dc, ae) === showType(dc, be);
  };
  const soft = typeParams.map(() => false);
  for (let i = 0; i < typeParams.length; i++) {
    if (given[i]) continue;
    const tp = typeParams[i]!;
    for (let pi = 0; pi < paramPats.length; pi++) {
      const pt = paramPats[pi], at = argTys[pi];
      if (pt === null || pt === undefined || at === null || at === undefined) continue;
      const f = unifyForParam(dc, pt, at, tp, span);
      if (f === null) continue;
      const unsolved = (t: TypeExpr): boolean =>
        t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 &&
        typeParams.some((x) => x.name === t.path[0]);
      const prev = out[i];
      const hard = argHard?.[pi] === true;
      // 字面量先占住的绑定让给后面的硬类型，再按硬类型回头定型字面量。
      if (prev === undefined || unsolved(prev) || (soft[i] === true && hard && !unsolved(f))) {
        if (prev === undefined || !unsolved(f) || (soft[i] === true && hard)) out[i] = f;
        soft[i] = !hard;
        if (argHard === undefined) break;
        continue;
      }
      // 调用实参只覆盖字面量留下的软绑定，不参与冲突（冲突会让 r8/p_nest 变红）。
      if (!argFromCall?.[pi] && hard && !unsolved(f) && !sameInst(prev, f)) {
          diag(dc, E0345, `\`${label}\` 的泛型形参 \`${tp.name}\` 绑定冲突：\`${showType(dc, prev)}\` 与 \`${showType(dc, f)}\``, span);
        break;
      }
    }
  }
  // 3′) D116：去掉可空层的期望只补实参没绑出来的形参（步骤 2 的说明）
  if (retPat !== null && liftedWant !== null) {
    for (let i = 0; i < typeParams.length; i++) {
      if (out[i] !== undefined) continue;
      const f = unifyForParam(dc, retPat, expandTypeAlias(dc, liftedWant) ?? liftedWant, typeParams[i]!, span);
      if (f !== null) out[i] = f;
    }
  }
  // 3b) 切片 C-2（确认项 2，过渡至 C-3 单趟实例化）：经 solver.ts 探阶段 InferTy + unifyJoin 合并无约束兜底候选
  if (fallbackArgTys !== undefined) {
    for (let i = 0; i < typeParams.length; i++) {
      if (out[i] !== undefined) continue;
      const tp = typeParams[i]!;
      const cands: InferTy[] = [];
      for (let pi = 0; pi < paramPats.length; pi++) {
        const pt = paramPats[pi], at = fallbackArgTys.tys[pi];
        if (pt === null || pt === undefined || at === null || at === undefined) continue;
        const f = unifyInferForParam(fallbackArgTys.session, pt, at, tp, span);
        if (f !== null) cands.push(f);
      }
      const chosen = solveParamFallbackInfer(fallbackArgTys, cands, span);
      if (chosen !== null) out[i] = chosen;
    }
  }
  // 4) 约束校验：代入实参须满足形参 bound / 类型集（含显式实参——`g<i64>` 对 `T: Tr` 也拒）
  const candSets = extractCandidateSets(dc, typeParams, undefined, false);
  const boundsMap = new Map<string, readonly ResolvedTraitBound[]>();
  for (const tp of typeParams) {
    const exp = expandTypeParamConstraints(tp, dc.in.idx.boundAliasCtx);
    if (exp.traits.length > 0) boundsMap.set(tp.name, exp.traits);
  }
  for (let i = 0; i < typeParams.length; i++) {
    const a = out[i];
    if (a === undefined || a.kind === "TypeConstArg") continue;
    const aE = expandTypeAlias(dc, a) ?? a;
    if (aE.kind === "TypeName" && !dc.state.ctx.typeParams.has(nomName(aE)) && !knownName(dc, nomName(aE))) continue; // 占位/未知名不校验
    // P-38 Q10（D370）：全语言所有泛型类型参数隐式携带 ¬IsExclusiveView，显式与隐式推断均拒报 E0515
    if (isExclusiveViewType(dc.in.predIx, aE) === "yes") {
      diag(
        dc,
        E0515,
        `\`${label}\` 的泛型实参 \`${showType(dc, aE)}\` 是独占视图，违反泛型形参 \`${typeParams[i]!.name}\` 的隐式 \`¬IsExclusiveView\` 约束（P-38 Q10）；请改用具体签名或函数类型 \`fn(mut []T)\``,
        span,
      );
      continue;
    }
    const reqSet = candSets.get(typeParams[i]!.name);
    if (reqSet !== undefined && !satisfiesCandidateSet(dc, aE, reqSet, dc.state.ctx.typeParamSets)) {
        diag(dc, E0515, `\`${label}\` 的泛型实参 \`${showType(dc, aE)}\` 不在形参 \`${typeParams[i]!.name}\` 的候选类型集内`, span);
    }
    for (const tr of boundsMap.get(typeParams[i]!.name) ?? []) {
      if (!satisfiesTrait(dc, aE, tr.key, dc.state.ctx.typeParams)) {
        const srcNote = tr.sourceAlias !== null ? `（来自约束别名 \`${tr.sourceAlias}\`）` : "";
        diag(dc, E0515, `\`${label}\` 的泛型实参 \`${showType(dc, aE)}\` 不满足形参 \`${typeParams[i]!.name}: ${tr.displayName}\` 约束${srcNote}`, span);
      }
    }
  }
  const undet = out.map((a) => a === undefined);
  const args = out.map((a, i) => a ?? ({ kind: "TypeName", path: [typeParams[i]!.name], segArgs: [[]], span } as TypeExpr));
  return { args, undet };
};

/**
 * 成员调用签名的唯一定义处（用户算符调用统一判定设计卡 §3.4）：选中 impl 提供者之后，
 * impl 约束（E0515）→ impl 形参代入 → Self 代入 → 方法级类型形参实例化 → 注解 → fullRet。
 * 方法调用与用户算符共用。`recv.ty` 是已规范化的接收者（剥 heap / borrow、展开别名），`noteTy` 只作注解 recvTy 的回退；
 * `call.node === null`（算符调用）不写 noteCall；`argTys` 惰性，只在有方法级类型形参时求值。
 * `report === false`：只判不报（附录 C `C-m1`），约束不满足返回 null，不报诊断、不写注解。
 */
export const memberCallSig = (dc: DeclCheckCtx, 
  sel: { prov: ImplProvider; theta: ReadonlyMap<string, TypeExpr>; inhTheta?: ReadonlyMap<string, TypeExpr> },
  recv: { ty: TypeExpr | null | undefined; noteTy?: TypeExpr | null | undefined },
  call: {
    node: Expr | null;
    typeArgs: readonly TypeExpr[] | undefined;
    argTys: () => readonly (TypeExpr | null)[];
    fallbackArgTys?: () => ProbeInferPack;
    expected: TypeExpr | null;
    commit?: boolean;
  },
  span: SourceSpan,
  report: boolean,
): { fn: FnDecl; params: readonly (TypeExpr | null)[]; paramModes: readonly ("mut" | "own" | null)[]; ret: TypeExpr | null; hasUndet?: boolean; retHasUndet?: boolean } | null => {
  const m = sel.prov.fn;
  const bt = recv.ty;
  const label = recvKeyOf(bt);
  // R8：impl 形参列表顺序即注解 implArgs 序（算符站点共用同一处，台账 D176）
  const { implTps, implArgs } = implInstOf(sel, span);
  // R5-B11：impl 层约束在方法调用处校验——接收者实参须满足 impl 形参 bound / 类型集
  // S5b1-11（台账 D5）：与擦除、`<T: Tr>` 实参同一个校验（implBoundFailures）
  const fails = implBoundFailures(dc, sel.prov.entity, sel.theta, dc.state.ctx.typeParams, -1, true);
  if (!report) {
    if (fails.length > 0) return null;
    if (m.typeParams.length > 0 || call.node !== null) throw new Error("内部错误：memberCallSig 只判不报模式只用于无方法级类型形参的算符调用");
  }
  for (const f of fails) {
    diag(dc, E0515, f.bound === null
        ? `接收者 \`${label}\` 的实参 \`${showType(dc, f.arg)}\` 不在 impl 形参 \`${f.tp.name}\` 的候选类型集内`
        : `接收者 \`${label}\` 的实参 \`${showType(dc, f.arg)}\` 不满足 impl 形参 \`${f.tp.name}: ${f.bound}\` 约束`, span);
  }
  const projLookup = assocTraitLookup(dc.in.idx);
  const sub = (t: TypeExpr | null): TypeExpr | null => {
    if (t === null || bt === undefined) return t;
    const s1 = implTps.length > 0
      ? substTypeParams(t, implTps, implArgs, projLookup)
      : t;
    return bt !== null ? substSelf(s1, bt, traitDeclKeyOfImpl(sel.prov.entity.decl) ?? sel.prov.entity.trait ?? undefined) ?? s1 : s1;
  };
  const nonSelfParams = m.params.filter((p) => !p.isSelf);
  const subbedParams = nonSelfParams.map((p) => sub(p.type));
  const paramModes = nonSelfParams.map((p) => p.mode);
  const subbedRet = sub(m.ret?.type ?? null);
  if (m.typeParams.length > 0) {
    // §10.7 第 2 项：方法级类型形参走统一实例化——显式实参 > 期望类型 > 实参合一
    const mInst = instantiateSig(dc, span, `${label}.${m.name}`, m.typeParams, call.typeArgs,
      subbedParams,
      call.argTys(),
      subbedRet, call.expected,
      undefined, undefined,
      call.fallbackArgTys?.());
    const mArgs = mInst.args;
    // 静态可解的方法调用——impl 层实参与方法层实参单趟直接写入 e.inst.call（__td 序）
    const implPh = implTps.map((tp) => sel.theta.get(tp.name) === undefined && patVarsOf(sel.prov.entity.target).has(tp.name));
    const allPh = [...implPh, ...mInst.undet];
    const hasUndet = allPh.some((x) => x);
    const retHasUndet =
      retUsesUndet(subbedRet, m.typeParams, mInst.undet) ||
      retUsesUndet(m.ret?.type ?? null, implTps, implPh);
    if (call.commit === true && call.node !== null) {
      if (!reportUndetInst(dc, call.node, allPh)) {
        const effEntity = sel.prov.coveredByInherent?.entity ?? sel.prov.entity;
        writeCallInst(call.node, {
          recvTy: bt ?? recv.noteTy ?? null,
          implArgs,
          dictArgs: mArgs,
          recvDicts: false,
          implId: implIdOf(effEntity),
          implModKey: sel.prov.entity.modKey,
          traitDeclKey: traitDeclKeyOfImpl(sel.prov.entity.decl),
          viaDefault: sel.prov.viaDefault,
          ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
        });
      }
    }
    return {
      fn: m,
      params: subbedParams.map((pt) => (pt !== null ? (isBareUndetParam(pt, m.typeParams, mInst.undet) ? OPAQUE : substTypeParams(pt, m.typeParams, mArgs, projLookup)) : null)),
      paramModes,
      ret: fullRet(m.ret !== null
        ? { ...m.ret, type: subbedRet !== null ? substTypeParams(subbedRet, m.typeParams, mArgs, projLookup) : m.ret.type }
        : null, span),
      ...(hasUndet ? { hasUndet: true } : {}),
      ...(retHasUndet ? { retHasUndet: true } : {}),
    };
  }
  // P-24：非泛型方法单趟直接写入 e.inst.call（recvDicts + implId + 稳定 implModKey/traitDeclKey 定位发射体）
  if (call.commit === true && call.node !== null) {
    const effEntity = sel.prov.coveredByInherent?.entity ?? sel.prov.entity;
    writeCallInst(call.node, {
      recvTy: bt ?? recv.noteTy ?? null,
      implArgs: [],
      dictArgs: [],
      recvDicts: true,
      implId: implIdOf(effEntity),
      implModKey: sel.prov.entity.modKey,
      traitDeclKey: traitDeclKeyOfImpl(sel.prov.entity.decl),
      viaDefault: sel.prov.viaDefault,
      ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
    });
  }
  return {
    fn: m,
    params: subbedParams,
    paramModes,
    ret: fullRet(m.ret !== null ? { ...m.ret, type: subbedRet ?? m.ret.type } : null, span),
  };
};

/** 类型形参接收者的约束成员签名（设计卡 §3.4）：只代入 Self；返回类型不包装 */
export const boundMemberSig = (fn: FnDecl, recvTy: TypeExpr, traitKey?: string): { params: (TypeExpr | null)[]; ret: TypeExpr | null } => ({
  params: fn.params.filter((p) => !p.isSelf).map((p) => substSelf(p.type, recvTy, traitKey)),
  ret: substSelf(fn.ret?.type ?? null, recvTy, traitKey),
});

/** 比较算符：存在性由 `judge` 的 `satisfiesTrait(…, Eq / Ord)` 判（台账 D144），用户名义类型无提供者时不是“缺失”（可自动合成 Eq） */
export const CMP_OPS: ReadonlySet<string> = new Set(["==", "!=", "<", "<=", ">", ">="]);

/** 提供者的签名形态是否非法（与声明处 `validateOperatorMethod` 同一谓词；默认体按 trait 成员口径判） */
export function providerShapeBad(dc: DeclCheckCtx, p: ImplProvider, op: string): boolean {
  const a = p.fn.attrs.find((x) => x.name === "operator");
  const attrSpan = a?.span ?? p.fn.span;
  if (p.viaDefault) return operatorShapeError(dc, p.fn, op, attrSpan, null, "Self") !== null;
  const selfT = p.entity.forType;
  return operatorShapeError(dc, p.fn, op, attrSpan, selfT, selfT.kind === "TypeName" ? nomName(selfT) : typeHeadName(selfT)) !== null;
}

/**
 * 用户算符调用的唯一入口（用户算符调用统一判定设计卡 §3.3）：规范化接收者（剥一层 heap、展开别名，`!=` 映射为 `==`）之后，
 * 给出分类——`user`（提供者命中，签名经 memberCallSig 代入、校验 impl 约束）、`declBad`（命中的提供者签名形态非法，声明处已报 E0112）、
 * `missing`（失败关闭：站点报 E0339，synth 给 null）、`tpOk`（类型形参的候选集全部支持）、`builtin`（交内建规则）、`opaque`（不判）。
 * 本函数自身不报诊断；唯一的诊断是 memberCallSig 的 E0515，`opts.probe` 时也关掉（附录 C `C-m1`，候选判定只判不报）。
 */
export function opCallOf(dc: DeclCheckCtx, recv0: TypeExpr | null, op: string, arity: 1 | 2 | 3, span: SourceSpan, opts?: { probe?: boolean; node?: { inst?: Inst } }): OpResolution {
  const putOpCallee = (callee: ResolvedCallee): void => {
    const node = opts?.node;
    if (node !== undefined && opts?.probe !== true) {
      effect(() => { node.inst = { ...node.inst, callee }; });
    }
  };
  if (recv0 === null) return { k: "opaque" };
  const r1 = recv0.kind === "TypeRef" && recv0.ctor === "heap" ? recv0.inner : recv0;
  const recv = expandTypeAlias(dc, r1) ?? r1;
  const lop = op === "!=" ? "==" : op;
  if (recv.kind !== "TypeName" || !ALLOWED_OPERATORS.has(lop)) {
    if (recv.kind === "TypeName" && (op === "<" || op === "<=" || op === ">" || op === ">=")) {
      const cmpSel = pickProvider(dc.in.idx, { kind: "member", name: "cmp" }, recv);
      if (cmpSel !== null) {
        putOpCallee({ kind: "fn", fn: cmpSel.prov.fn });
      } else {
        putOpCallee({ kind: "builtin", recvMode: null, label: op });
      }
    } else {
      putOpCallee({ kind: "builtin", recvMode: null, label: op });
    }
    return { k: "builtin", recv };
  }
  const sel = pickProvider(dc.in.idx, { kind: "op", op: lop, arity }, recv);
  if (sel !== null) {
    if (providerShapeBad(dc, sel.prov, lop)) return { k: "declBad" };
    // R5：方法级类型形参由签名形态谓词拒绝；谓词放行却带类型形参说明谓词被改坏
    if (sel.prov.fn.typeParams.length > 0) throw new Error(`内部错误：算符提供者 ${sel.prov.fn.name} 带方法级类型形参，签名形态谓词未拒绝`);
    const sig = memberCallSig(dc, sel, { ty: recv }, { node: null, typeArgs: undefined, argTys: () => [], expected: null }, span, opts?.probe !== true);
    if (sig === null) return { k: "missing", recv, why: "bound" };
    // 台账 D133 返工 B2 / 设计卡 FC-R3-4：算符调用点的 impl 实例化与稳定 implModKey/traitDeclKey 记在 `inst.opCall`；
    // 同时将单源选中的提供者写入 `inst.callee`，供规约纯度检查直接消费（零平行查表）
    const effEntity = sel.prov.coveredByInherent?.entity ?? sel.prov.entity;
    const inst: CallInst = {
      recvTy: recv,
      implArgs: implInstOf(sel, span).implArgs,
      dictArgs: [],
      recvDicts: true,
      implId: implIdOf(effEntity),
      implModKey: sel.prov.entity.modKey,
      traitDeclKey: traitDeclKeyOfImpl(sel.prov.entity.decl),
      viaDefault: sel.prov.viaDefault,
      ...(sel.prov.providerFn !== undefined ? { providerFn: sel.prov.providerFn } : {}),
    };
    const node = opts?.node;
    if (node !== undefined && opts?.probe !== true) {
      effect(() => { node.inst = { ...node.inst, opCall: inst, callee: { kind: "fn", fn: sig.fn } }; });
    }
    return { k: "user", fn: sig.fn, params: sig.params, ret: sig.ret, inst };
  }
  const name = nomName(recv);
  const absRecv = abstractBoundsOf(dc, recv);
  if (absRecv !== null) {
    const boundHit = findTraitBoundOperatorInSet(dc, absRecv.traitKeys, lop, arity);
    if (boundHit !== null) {
      const bound = boundHit.fn;
      // 约束里的算符成员同样过签名形态谓词（声明处已报 E0112 的，调用点不叠报）
      const bAttr = bound.attrs.find((x) => x.name === "operator");
      if (operatorShapeError(dc, bound, lop, bAttr?.span ?? bound.span, null, "Self") !== null) return { k: "declBad" };
      const s = boundMemberSig(bound, recv, dc.in.idx.traitDeclKeys.get(boundHit.traitKey) ?? boundHit.traitKey);
      const node = opts?.node;
      if (node !== undefined && opts?.probe !== true) {
        const boundInst: CallInst = {
          recvTy: recv,
          implArgs: [],
          dictArgs: [],
          recvDicts: false,
          implId: "",
          traitDeclKey: dc.in.idx.traitDeclKeys.get(boundHit.traitKey) ?? boundHit.traitKey,
        };
        effect(() => { node.inst = { ...node.inst, opCall: boundInst, callee: { kind: "trait_method", fn: bound, traitKey: boundHit.traitKey, isDyn: false } }; });
      }
      return { k: "user", fn: bound, params: s.params, ret: fullRet(bound.ret !== null ? { ...bound.ret, type: s.ret ?? bound.ret.type } : null, span) };
    }
    if (!absRecv.isProj && name === "Self") return { k: "opaque" };
    if (CMP_OPS.has(op)) {
      putOpCallee({ kind: "builtin", recvMode: null, label: op });
      return { k: "builtin", recv };
    }
    if (lop === "[]" || lop === "[]=") return hasUnresolvedTraitBoundInSet(dc, absRecv.traitKeys) ? { k: "opaque" } : { k: "missing", recv, why: "tp" };
    const resolveCandCallee = (candList: readonly TypeExpr[]): void => {
      if (opts?.node === undefined || opts?.probe === true) return;
      const userFns: FnDecl[] = [];
      for (const c of candList) {
        const cr = opCallOf(dc, c, lop, arity, span, { probe: true });
        if (cr.k === "user") userFns.push(cr.fn);
        else if (cr.k !== "builtin") return; // 任一候选未明确解析则留空失败关闭
      }
      putOpCallee(userFns.length > 0 ? { kind: "fns", fns: userFns } : { kind: "builtin", recvMode: null, label: op });
    };
    const cands = !absRecv.isProj ? dc.state.ctx.typeParamSets.get(name) : undefined;
    if (cands !== undefined && cands.size > 0 && [...cands.values()].every((c) => candOk(dc, c, lop, arity, span))) {
      resolveCandCallee([...cands.values()]);
      return { k: "tpOk" };
    }
    if (absRecv.isProj && absRecv.rawUnionTypes !== null && absRecv.rawUnionTypes.length > 0 && absRecv.rawUnionTypes.every((c) => candOk(dc, c, lop, arity, span))) {
      resolveCandCallee(absRecv.rawUnionTypes);
      return { k: "tpOk" };
    }
    return hasUnresolvedTraitBoundInSet(dc, absRecv.traitKeys) ? { k: "opaque" } : { k: "missing", recv, why: "tp" };
  }
    if (name === "<opaque>" || name === "Self") return { k: "opaque" };
  if ((dc.in.idx.structs.has(name) || dc.in.idx.enums.has(name)) && !CMP_OPS.has(op)) {
    const b = recvBucketOf(recv, dc.in.idx.typeAliases);
    const anyImpl = (b !== null && (dc.in.idx.opCands.get(`${b}.${lop}.${arity}`)?.length ?? 0) > 0) || (dc.in.idx.opCands.get(`*.${lop}.${arity}`)?.length ?? 0) > 0;
    return { k: "missing", recv, why: anyImpl ? "inst" : "none" };
  }
  if ((op === "==" || op === "!=") && (dc.in.idx.structs.has(name) || dc.in.idx.enums.has(name))) {
    const eqSel = pickProvider(dc.in.idx, { kind: "member", name: "eq" }, recv);
    if (eqSel !== null) {
      putOpCallee({ kind: "fn", fn: eqSel.prov.fn });
    } else {
      putOpCallee({ kind: "builtin", recvMode: null, label: op });
    }
  } else {
    putOpCallee({ kind: "builtin", recvMode: null, label: op });
  }
  return { k: "builtin", recv };
}

/**
 * 类型集候选是否支持该算符（设计卡 §3.3 第 6 步、§3.6）：按候选的**完整类型**调 opCallOf（只判不报），
 * 或候选是内建标量且内建规则支持。比较算符的内建部分按完整类型判 Eq / Ord。
 */
export function candOk(dc: DeclCheckCtx, c: TypeExpr, op: string, arity: number, span: SourceSpan): boolean {
  const r = opCallOf(dc, c, op, arity === 1 ? 1 : 2, span, { probe: true });
  if (r.k === "user") return true;
  if (r.k !== "builtin") return false;
  const cand = typeHeadName(c);
  if (arity === 1) {
    return lookupBuiltinOperator(cand, op, 1) !== undefined;
  }
  if (op === "==" || op === "!=") return hasBuiltinIeeeCmp(cand) || satisfiesTrait(dc, c, "Eq", new Map());
  if (op === "<" || op === "<=" || op === ">" || op === ">=") return hasBuiltinIeeeCmp(cand) || satisfiesTrait(dc, c, "Ord", new Map());
  return lookupBuiltinOperator(cand, op, 2) !== undefined;
}

/** `missing` 分类的 E0339 文案（IT-2 第 6 条：已有 impl 目标不覆盖本实例时点明；设计卡 m12） */
export function missingOpMsg(dc: DeclCheckCtx, r: Extract<OpResolution, { k: "missing" }>, op: string, plain: string): string {
  if (r.why === "inst" || r.why === "bound") return `类型 \`${showType(dc, r.recv)}\` 没有算符 \`${op}\`（已声明的 impl 目标不覆盖本实例）`;
  return plain;
}

/**
 * 一元 `-` / `~` 的单一判定（设计卡 §3.5，M2）：synth 取 `ty`，checkRulesAt 报 `err`，两边出自同一次分类。
 * 用户名义类型无提供者 → ty 为 null 且报 E0339；内建接收者沿用现有内建规则（ty 为操作数类型）。
 */
export function unaryOp(dc: DeclCheckCtx, ot: TypeExpr, op: "-" | "~", span: SourceSpan, node?: { inst?: Inst }): { ty: TypeExpr | null; res: OpResolution; err: string | null } {
  const res = opCallOf(dc, ot, op, 1, span, node !== undefined ? { node } : undefined);
  const base = ot.kind === "TypeRef" && ot.ctor === "heap" ? ot.inner : ot;
  switch (res.k) {
    case "user": return { ty: res.ret, res, err: null };
    case "declBad": return { ty: OPAQUE, res, err: null };
    case "missing": {
      const tn = nomName(res.recv as TypeName);
      const plain = res.why === "tp"
          ? `类型形参 \`${tn}\` 的候选集或 Trait 约束未定义一元运算符 \`${op}\``
          : `类型 \`${tn}\` 未定义一元运算符 \`${op}\``;
      return { ty: null, res, err: missingOpMsg(dc, res, op, plain) };
      }
    case "tpOk": case "opaque": return { ty: base, res, err: null };
    case "builtin": {
      const t = res.recv;
      if (t.kind !== "TypeName") return { ty: base, res, err: `类型 \`${typeHeadName(base)}\` 未定义一元运算符 \`${op}\`` };
      const tname = nomName(t);
      const okBuiltin = lookupBuiltinOperator(tname, op, 1) !== undefined;
      return { ty: base, res, err: !okBuiltin && BUILTIN_HOSTS.has(tname) ? `类型 \`${tname}\` 未定义一元运算符 \`${op}\`` : null };
    }
  }
}

/**
 * `@operator` 方法签名形态的唯一判定（用户算符调用统一判定设计卡 §3.7）：声明处 `validateOperatorMethod` 按它报 E0112，
 * 算符调用点 `opCallOf` 按它判提供者是否可用。返回第一条违例（文案与位置），合法返回 null。
 * 不含同一 impl 内的重复判定（E0317，`seenOps`）与属性实参形态（属性层，非签名）。
 */
export function operatorShapeError(dc: DeclCheckCtx, m: FnDecl, op: string, attrSpan: SourceSpan, selfT: TypeExpr | null, ownerName: string): { msg: string; span: SourceSpan } | null {
  if (!ALLOWED_OPERATORS.has(op)) {
      return { msg: `\`@operator("${op}")\` 不在允许重载的 14 个运算符白名单内（next/01 §1.8.1）`, span: attrSpan };
  }
  if (m.params.length === 0 || !m.params[0].isSelf) {
      return { msg: `\`@operator("${op}")\` 方法的首形参必须为 \`self\` 或 \`own self\` / \`mut self\``, span: m.span };
  }
  const arity = m.params.length;
  const selfMode = m.params[0].mode;
  const retType = m.ret?.type ?? null;
  const retErr = m.ret?.error ?? null;
  const isNonVoidRet = retType !== null && scalarOf(retType) !== "void";

  let validSig = false;
  if ((op === "-" || op === "~") && arity === 1) {
    validSig = (selfMode === null || selfMode === "own") && isNonVoidRet;
  } else if (BINARY_ARITH_BIT_OPS.has(op) && arity === 2) {
    validSig = (selfMode === null || selfMode === "own") && m.params[1].mode !== "mut" && isNonVoidRet;
    } else if (op === "==" && arity === 2) {
    const p1t = m.params[1].type;
    const isSameRhs = p1t?.kind === "TypeName" && (nomName(p1t) === "Self" || nomName(p1t) === ownerName);
    validSig =
      selfMode === null &&
      m.params[1].mode === null &&
      isSameRhs &&
      retType !== null &&
      scalarOf(retType) === "bool";
    } else if (op === "[]" && arity === 2) {
    const concreteRet = selfT !== null ? substSelf(retType, selfT) : retType;
    const isUniqueRet = concreteRet !== null && uniqueMoveType(dc.in.predIx, concreteRet) === "yes";
    validSig = selfMode === null && m.params[1].mode !== "mut" && isNonVoidRet && !isUniqueRet;
    } else if (op === "[]=" && arity === 3) {
    validSig =
        selfMode === "mut" &&
      m.params[1].mode !== "mut" &&
      m.params[2].mode !== "mut" &&
      (retType === null || scalarOf(retType) === "void");
  }

  if (!validSig) {
      return { msg: `\`@operator("${op}")\` 在函数 \`${m.name}\` 上的形参个数、参数模式或返回类型不符合规范（next/01 §1.8）`, span: m.span };
  }
  // 台账 D187（用户裁定 R7：按规范）：next/01 §1.2 第 3 条——二元、一元、`==`、`[]`、`[]=` 的返回都无 `! E` 错误通道
  // （`==` 原来单独判的 retErr 并进这一条，不留两份）
  if (retErr !== null) {
      return { msg: `\`@operator("${op}")\` 在函数 \`${m.name}\` 上不能带错误通道 \`! E\`（next/01 §1.2 第 3 条）`, span: m.span };
  }
  // 用户裁定 R5（台账 D184）：算符调用点没有写类型实参的位置，`@operator` 方法不能带方法级类型形参（next/01 §1.2 第 3 条的签名形态）
  if (m.typeParams.length > 0) {
      return { msg: `\`@operator("${op}")\` 方法 \`${m.name}\` 不能带方法级类型形参（算符调用点没有写类型实参的位置，next/01 §1.2 第 3 条）`, span: m.span };
  }
  return null;
}

export const validateOperatorMethod = (dc: DeclCheckCtx, 
  m: FnDecl,
  ownerName: string,
  selfT: TypeExpr | null,
  seenOps: Set<string> | null,
  implKey: string = ownerName,
  /** impl 方法实现的 trait 成员（台账 D192：算符属性随 trait 声明，impl 不必重写） */
  traitMember: FnDecl | null = null,
): void => {
  const opAttrs = m.attrs.filter((a) => a.name === "operator");
  const traitOp = traitMember !== null ? operatorOf(traitMember, null) : null;
  let op: string;
  let attrSpan: SourceSpan;
  if (opAttrs.length === 0) {
    // impl 方法没写 @operator、它实现的 trait 成员写了：按 trait 的算符校验 impl 方法的签名形态与重复（它就是该算符的提供者）
    if (traitOp === null) return;
    op = traitOp;
    attrSpan = m.span;
  } else {
    if (opAttrs.length > 1) {
        diag(dc, E0112, `函数 \`${m.name}\` 不允许重复标注 \`@operator\``, opAttrs[1].span);
    }
    const attr = opAttrs[0];
    if (attr.args.length !== 1 || attr.args[0].kind !== "string") {
        diag(dc, E0112, `\`@operator\` 须且仅须接收单个字符串字面量参数（如 \`@operator("+")\`）`, attr.span);
      return;
    }
    op = decodeJennyStringLit(attr.args[0].text);
    attrSpan = attr.span;
    // 台账 D192（用户裁定 A）：impl 写了与 trait 声明不同的算符属于签名形态违例
    if (traitOp !== null && traitOp !== op) {
        diag(dc, E0112, `函数 \`${m.name}\` 的 \`@operator("${op}")\` 与它实现的 trait 成员声明的 \`@operator("${traitOp}")\` 不同（算符属性随 trait 声明，next/01 §1.2 第 3 条）`, attr.span);
      return;
    }
  }
  const shapeErr = operatorShapeError(dc, m, op, attrSpan, selfT, ownerName);
  if (shapeErr !== null) {
    diag(dc, E0112, shapeErr.msg, shapeErr.span);
    return;
  }
  const arity = m.params.length;

  if (seenOps !== null) {
    // P-24：重复判定按 impl 实体（结构目标）而非裸头——`impl W<i32>`/`impl W<u8>` 同 op 合法
      const opKey = `${implKey}.${op}.${arity}`;
    if (seenOps.has(opKey)) {
        diag(dc, E0317, `类型 \`${ownerName}\` 重复定义了运算符 \`@operator("${op}")\`（arity=${arity}）`, m.span);
    }
    seenOps.add(opKey);
  }
};
