// decl_check/member_access.ts —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。
import { parseTupleFieldIndex, type Expr, type TypeExpr } from "../../core/ast.ts";
import { identName, nomName } from "../../sema/type_names.ts";
import { isAbstractAssocProj } from "../../sema/type_subst.ts";
import { isGcRef, isGcWeak, isStrongGc } from "../../core/gc_type.ts";
import { isRawRef } from "../../core/raw_type.ts";
import { checkRawMethodCall } from "../ffi/index.ts";
import { autoMarkerFailMsg } from "./bounds.ts";
import { BUILTIN_CONST_MAP, BUILTIN_FUNCS, BUILTIN_METHODS, OPAQUE_BUILTIN_STRUCTS } from "../../sema/builtins.ts";
import { lookupBuiltinTraitImpl } from "../../sema/builtin_index.ts";
import { skip } from "../skip_audit.ts";
import { E0343, E0339, E0345, E0515 } from "./codes.ts";
import { candTypes, typeHeadName, BUILTIN_HOSTS, handleMethodSig, siteOf, SCALARS, candHeadsOpt, isUnresolvedConcreteProj } from "./type_utils.ts";
import { filterStaticAssocProviders, pickProvider, resolveStaticAssocConst } from "./decl_index.ts";
import { modFnOf, typeHostNameOf, diag, resolveTypeHost, memberVisible, expandTypeAlias, isExternalType, checkFieldVisible, type DeclCheckCtx } from "./context.ts";
import { showType } from "./ctfe.ts";
import {
  abstractBoundsOf,
  findTraitBoundMethodInSet,
  hasUnresolvedTraitBound,
  hasUnresolvedTraitBoundInSet,
  findTraitBoundMethod,
  checkBuiltinTraitImplBounds,
  implBoundFailures,
} from "./bounds.ts";
import { iterCallInfo, isTraitValueMethodAllowed, candidateSupportsMethod, errorSynthMethod, candConstDecl, resolveTypeSetField } from "./call_sig.ts";
import { resolveExprType, synth } from "./synth.ts";
import { unresolvedHost } from "./unprovable.ts";
import {
  checkArenaMethodCall,
  checkArenaMutReceiver,
  isArenaRef,
  lookupBumpArenaMethod,
  reportArenaDirectFieldRead,
} from "../arena/index.ts";
import { checkGcMethodCall, isGcDyn, isGcFn } from "../gc/index.ts";
import { satisfiesTrait } from "./bounds.ts";

/** E0339：方法或关联函数调用存在性核查（仅当接收者或关联宿主为已知类型时检查；Q4 未知类型跳过） */
export const checkMethodOrAssocCall = (
  dc: DeclCheckCtx,
  c: Extract<Expr, { kind: "FieldExpr" }>,
  env: ReadonlyMap<string, TypeExpr>,
  callTypeArgs: readonly TypeExpr[] = [],
): void => {
  // P-23：iter fn 调用的链式/宿主位由 E0349 覆盖——非值调用不再级联 E0339/E0348
  if (iterCallInfo(dc, c.target, env) !== null) return;
  // 模块限定调用 `io.println(…)` / `std.io.println(…)`：已装载模块里查得到的 pub 自由函数，签名由调用定型消费；未知成员 resolver 已报 E0347
  if (modFnOf(dc, c) !== null) return;
  const hostName0 = typeHostNameOf(dc, c.target, env);
  if (hostName0 !== null) {
    if (dc.in.idx.typeSets.has(hostName0)) {
        diag(dc, E0343, `类型集别名 \`${hostName0}\` 仅允许用于泛型约束位，禁止作为关联调用宿主`, c.span);
      return;
    }
    const baHost = dc.in.idx.boundAliases.get(hostName0);
    if (baHost !== undefined) {
      diag(dc, E0343, `约束别名 \`${hostName0}\`（展开为 \`${baHost.display}\`）仅允许用于泛型约束位，禁止作为关联调用宿主`, c.span);
      return;
    }
    const resolvedHost = resolveTypeHost(dc, hostName0);
    const host = resolvedHost.host;
    if (dc.state.ctx.typeParams.has(host)) {
      const cands = dc.state.ctx.typeParamSets.get(host);
      if (cands !== undefined) {
        const allHaveAssoc =
          cands.size > 0 &&
          candTypes(cands).every(
            (cand) =>
              BUILTIN_FUNCS.has(`${typeHeadName(cand)}.${c.name}`) ||
              pickProvider(dc.in.idx, { kind: "member", name: c.name }, cand) !== null ||
              (c.name === "default" && satisfiesTrait(dc, cand, "Default", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets)),
          );
        if (!allHaveAssoc && !hasUnresolvedTraitBound(dc, host) && findTraitBoundMethod(dc, host, c.name, true) === null) {
            diag(dc, E0339, `类型形参 \`${host}\` 的候选集或 Trait 约束未声明关联函数 \`${c.name}\``, c.span);
        }
        return;
      }
      if (!hasUnresolvedTraitBound(dc, host) && findTraitBoundMethod(dc, host, c.name, true) === null) {
        const aliasList = dc.state.ctx.typeParamAliases?.get(host);
        const aliasNote = aliasList && aliasList.length > 0 ? `（来自约束别名 ${aliasList.map((a) => `\`${a}\``).join(" + ")}）` : "";
        diag(dc, E0339, `类型形参 \`${host}\` 的 Trait 约束${aliasNote}未声明关联函数 \`${c.name}\``, c.span);
      }
      return;
    }
    if (BUILTIN_HOSTS.has(host) && !dc.in.idx.structs.has(host) && !dc.in.idx.enums.has(host)) {
      if (host === "BumpArena") {
        if (lookupBumpArenaMethod(c.name, true) === null) {
          diag(dc, E0339, `内建类型 \`BumpArena\` 没有关联函数 \`${c.name}\``, c.span);
        }
        return;
      }
      const hasDefault = c.name === "default" && lookupBuiltinTraitImpl(host, "Default") !== undefined;
      const hostTy: TypeExpr = resolvedHost.exactType ?? ({ kind: "TypeName", path: [host], segArgs: [[]], span: c.span } as TypeExpr);
      const hasStaticUser =
        resolvedHost.exactType !== null || resolvedHost.genericAlias !== null
          ? filterStaticAssocProviders(dc.in.idx, resolvedHost, c.name, { includeDefaults: true }).length > 0
          : dc.in.idx.methods.has(`${host}.${c.name}`) || pickProvider(dc.in.idx, { kind: "member", name: c.name }, hostTy) !== null;
      if (
        !hasDefault &&
        !BUILTIN_FUNCS.has(`${host}.${c.name}`) &&
        !dc.in.idx.variants.has(`${host}.${c.name}`) &&
        !hasStaticUser
      ) {
        diag(dc, E0339, `内建类型 \`${resolvedHost.exactType !== null ? showType(dc, resolvedHost.exactType) : host}\` 没有关联函数 \`${c.name}\``, c.span);
      }
    } else if (dc.in.idx.structs.has(host) || dc.in.idx.enums.has(host)) {
      // S2.1b-4 第 3 步（P-22 §2.6）：用户结构体、枚举、错误类型的关联函数 / 变体构造查不到报 E0339
      // trait 默认体提供的关联函数（`impl Mk for P {}` 之后的 `P.mk()`）是存在的成员，只是现行不开启——由调用定型按 E0348 收口，不是 E0339
      if (resolvedHost.exactType !== null || resolvedHost.genericAlias !== null) {
        const hasVariant = dc.in.idx.variants.has(`${host}.${c.name}`);
        const hasStaticImpl = filterStaticAssocProviders(dc.in.idx, resolvedHost, c.name, { includeDefaults: true }).length > 0;
        if (!hasVariant && !hasStaticImpl) {
          const disp = resolvedHost.exactType !== null ? showType(dc, resolvedHost.exactType) : showType(dc, resolvedHost.genericAlias!.template);
          diag(dc, E0339, `类型 \`${disp}\` 没有关联函数或变体 \`${c.name}\``, c.span);
        }
      } else {
        const hostTy: TypeExpr = { kind: "TypeName", path: [host], segArgs: [[]], span: c.span } as TypeExpr;
        if (!memberVisible(dc, host, c.name) && pickProvider(dc.in.idx, { kind: "member", name: c.name }, hostTy) === null) {
          diag(dc, E0339, `类型 \`${host}\` 没有关联函数或变体 \`${c.name}\``, c.span);
        }
      }
    } else if (resolvedHost.exactType !== null) {
      if (filterStaticAssocProviders(dc.in.idx, resolvedHost, c.name, { includeDefaults: true }).length === 0) {
        diag(dc, E0339, `类型 \`${showType(dc, resolvedHost.exactType)}\` 没有关联函数或变体 \`${c.name}\``, c.span);
      }
    } else if (dc.in.idx.traits.has(host)) {
      const tr = dc.in.idx.traits.get(host)!;
      if (!tr.members.some((m) => m.kind === "FnDecl" && m.name === c.name)) {
          diag(dc, E0339, `Trait \`${host}\` 没有关联函数 \`${c.name}\``, c.span);
      }
    } else if (dc.in.idx.fns.has(host)) {
      // 函数没有成员（surface/02 §7 第 7 条第 2 款，台账 D58）：成员导入的 `println.x()`、本地 `g.x()`
        diag(dc, E0339, `函数 \`${host}\` 没有成员 \`${c.name}\``, c.span);
    } else {
      // 宿主不是用户类型 / Trait：外部成员（surface/02 §7 第 7 条）、门禁内、E0347 已报三类按归因记账，归不了类的 fail-closed
      unresolvedHost(dc, c.target, env, c.span, "关联调用宿主");
    }
    return;
  }
  const bt0 = expandTypeAlias(dc, synth(dc, c.target, env) ?? resolveExprType(dc, c.target, env, { allowFallback: true }));
  // 接收者类型推不出：归因（外部 / 门禁内 / 已报）或 E0348，不再以能力缺口放行
  if (bt0 === null) { unresolvedHost(dc, c.target, env, c.span, "方法接收者"); return; }
  if (bt0.kind === "TypeRef" && bt0.ctor === "handle") {
    // P-20 裁定 4（next/05 §2.3、§4.1）：句柄不自动脱壳，成员只有闭集内建方法；弱柄另按 P-31 #12A 实现 Clone.clone；P-06 v2.2 实现 Debug.fmt_debug
    const isWeakClone = c.name === "clone" && !bt0.params.includes("own");
    const isDebug = c.name === "fmt_debug";
    if (!isWeakClone && !isDebug && handleMethodSig(bt0, c.name, c.span) === null) {
      diag(dc, E0339, `句柄 \`${showType(dc, bt0)}\` 没有方法 \`${c.name}\`（句柄不自动脱壳，先 \`h.get()?\` 或 \`h.get_mut()?\` 取 guard；内建方法：${bt0.params.includes("own") ? "weak / " : ""}get / get_mut / is_borrowed${bt0.params.includes("own") ? "" : " / eq / clone"}）`, c.span);
    }
    return;
  }
  if (isArenaRef(bt0)) {
    if (c.name === "fmt_debug") return;
    checkArenaMethodCall(dc, bt0, c.name, c.span, (inner, mName) => {
      const prov = pickProvider(dc.in.idx, { kind: "member", name: mName }, inner);
      if (prov !== null) {
        const selfParam = prov.prov.fn.params.find((p) => p.isSelf);
        return { exists: true, isMutSelf: selfParam?.mode === "mut" };
      }
      if (inner.kind === "TypeName") {
        const tn = nomName(inner);
        const bm = BUILTIN_METHODS.get(`${tn}.${mName}`);
        if (bm !== undefined) {
          const selfParam = bm.sig.params.find((p) => p.isSelf);
          return { exists: true, isMutSelf: selfParam?.mode === "mut" };
        }
        const mDecl = dc.in.idx.methods.get(`${tn}.${mName}`);
        if (mDecl !== undefined) {
          const selfParam = mDecl.params.find((p) => p.isSelf);
          return { exists: true, isMutSelf: selfParam?.mode === "mut" };
        }
        if (isTraitValueMethodAllowed(dc, inner, mName)) {
          return { exists: true, isMutSelf: false };
        }
      }
      if (inner.kind === "TypeSlice") {
        const sk = inner.mutable ? "mut []T" : "[]T";
        const bm = BUILTIN_METHODS.get(`${sk}.${mName}`);
        if (bm !== undefined) {
          const selfParam = bm.sig.params.find((p) => p.isSelf);
          return { exists: true, isMutSelf: selfParam?.mode === "mut" };
        }
        if (isTraitValueMethodAllowed(dc, inner, mName)) {
          return { exists: true, isMutSelf: false };
        }
      }
      return { exists: false, isMutSelf: false };
    });
    return;
  }
  if (isGcRef(bt0)) {
    if (c.name === "fmt_debug") return;
    if (checkGcMethodCall(dc, bt0, c.name, c.span, (inner, bound) => satisfiesTrait(dc, inner, bound, dc.state.ctx.typeParams))) {
      return;
    }
  }
  if (isRawRef(bt0)) {
    if (c.name === "fmt_debug") return;
    checkRawMethodCall(
      dc,
      bt0,
      c.name,
      callTypeArgs,
      c.span,
      { ...dc.in.predIx, typeParams: dc.state.ctx.typeParams },
      (t) => satisfiesTrait(dc, t, "NonView", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets),
      (arg) => autoMarkerFailMsg(dc, arg, "NonView", `\`${showType(dc, bt0)}.cast<${showType(dc, arg)}>()\` 的目标类型`, ""),
    );
    return;
  }
  if (bt0.kind === "TypeName" && nomName(bt0) === "BumpArena" && !dc.in.idx.structs.has("BumpArena")) {
    if (lookupBumpArenaMethod(c.name, false) === null) {
      diag(dc, E0339, `内建类型 \`BumpArena\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  if (bt0.kind === "TypeRef" && bt0.ctor !== "heap" && bt0.ctor !== "borrow" && bt0.ctor !== "gc") {
      if (c.name === "eq" || c.name === "cmp" || c.name === "hash") {
        diag(dc, E0339, `引用/句柄类型 \`${bt0.ctor} ${typeHeadName(bt0.inner)}\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  // `borrow T`（guard）与强 `gc T` / `gc dyn` 透明投射：未命中内建闭集时成员查找落到内层一层
  const bt = bt0.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow" || isStrongGc(bt0)) ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner) : bt0;
  if (bt.kind === "TypeSlice") {
    const sk = bt.mutable ? "mut []T" : "[]T";
    if (
      !BUILTIN_METHODS.has(`${sk}.${c.name}`) &&
      !dc.in.idx.methods.has(`${sk}.${c.name}`) &&
      pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) === null &&
      !isTraitValueMethodAllowed(dc, bt0, c.name)
    ) {
      diag(dc, E0339, `切片类型 \`${sk}\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  if (bt.kind === "TypeArray") {
    if (
      !BUILTIN_METHODS.has(`[N]T.${c.name}`) &&
      !dc.in.idx.methods.has(`[N]T.${c.name}`) &&
      pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) === null &&
      !isTraitValueMethodAllowed(dc, bt0, c.name)
    ) {
      diag(dc, E0339, `定长数组类型 \`[N]T\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  if (bt.kind === "TypeTuple") {
    if (pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) === null && !isTraitValueMethodAllowed(dc, bt0, c.name)) {
      diag(dc, E0339, `类型 \`${showType(dc, bt)}\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  if (bt.kind === "TypeNullable") {
    if (
      !BUILTIN_METHODS.has(`T?.${c.name}`) &&
      pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) === null &&
      !isTraitValueMethodAllowed(dc, bt0, c.name)
    ) {
      diag(dc, E0339, `可空类型 \`T?\` 没有方法 \`${c.name}\``, c.span);
    }
    return;
  }
  if (bt.kind === "TypeDyn") {
    const tname = nomName(bt.target);
    const tr = dc.in.idx.traits.get(tname);
    if (tr !== undefined) {
        const has = tr.members.some((m) => m.kind === "FnDecl" && m.name === c.name)
        || c.name === "to_string"
        || c.name === "dyn_type_id";
        if (!has) diag(dc, E0339, `\`dyn ${tname}\` 未声明方法 \`${c.name}\``, c.span);
      }
    return;
  }
  if (bt.kind === "TypeName") {
    const absRecv = abstractBoundsOf(dc, bt);
    if (absRecv !== null) {
      const label = showType(dc, bt);
      if (!absRecv.isProj) {
        const tname = nomName(bt);
        if (tname === "Self") return;
        const cands = dc.state.ctx.typeParamSets.get(tname);
        if (cands !== undefined) {
          const allOk = cands.size > 0 && candTypes(cands).every((cand) => candidateSupportsMethod(dc, cand, c.name));
          if (!allOk && !hasUnresolvedTraitBoundInSet(dc, absRecv.traitKeys) && c.name !== "dyn_type_id" && findTraitBoundMethodInSet(dc, absRecv.traitKeys, c.name, false) === null) {
            diag(dc, E0339, `类型形参 \`${tname}\` 的候选集并非所有成员都支持方法 \`${c.name}\``, c.span);
          }
          return;
        }
        if (!hasUnresolvedTraitBoundInSet(dc, absRecv.traitKeys) && c.name !== "dyn_type_id" && findTraitBoundMethodInSet(dc, absRecv.traitKeys, c.name, false) === null) {
          const aliasList = dc.state.ctx.typeParamAliases?.get(tname);
          const aliasNote = aliasList && aliasList.length > 0 ? `（来自约束别名 ${aliasList.map((a) => `\`${a}\``).join(" + ")}）` : "";
          diag(dc, E0339, `类型形参 \`${tname}\` 的 Trait 约束${aliasNote}未声明方法 \`${c.name}\``, c.span);
        }
        return;
      }
      if (absRecv.rawUnionTypes !== null && absRecv.rawUnionTypes.length > 0) {
        const allOk = absRecv.rawUnionTypes.every((cand) => candidateSupportsMethod(dc, cand, c.name));
        if (allOk) return;
      }
      if (!hasUnresolvedTraitBoundInSet(dc, absRecv.traitKeys) && c.name !== "dyn_type_id" && findTraitBoundMethodInSet(dc, absRecv.traitKeys, c.name, false) === null) {
        diag(dc, E0339, `关联类型投影 \`${label}\` 的 Trait 约束未声明方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (isAbstractAssocProj(bt) || isUnresolvedConcreteProj(bt)) {
      diag(dc, E0339, `关联类型投影 \`${showType(dc, bt)}\` 未声明方法 \`${c.name}\``, c.span);
      return;
    }
    const tname = nomName(bt);
    if (tname === "<opaque>" || tname === "Self") return;
    if (BUILTIN_HOSTS.has(tname)) {
      const ok = BUILTIN_METHODS.has(`${tname}.${c.name}`)
        || dc.in.idx.methods.has(`${tname}.${c.name}`)
        || pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) !== null
        || isTraitValueMethodAllowed(dc, bt0, c.name)
        || errorSynthMethod(dc, tname, c.name) !== undefined;
      if (!ok) {
        // P-31 §5 #6（t23b）：内建条件 Trait impl（如 impl<T: Clone> Clone for Vec<T>）在实参不满足约束时报 E0515
        const traitForMethod =
          c.name === "clone" ? "Clone"
          : c.name === "eq" ? "Eq"
          : c.name === "cmp" ? "Ord"
          : c.name === "hash" ? "Hash"
          : c.name === "fmt_display" || c.name === "to_string" ? "Display"
          : c.name === "fmt_debug" ? "Debug"
          : c.name === "write_str" || c.name === "write_char" ? "FmtWrite"
          : null;
        if (traitForMethod !== null) {
          const bi = checkBuiltinTraitImplBounds(dc, bt0, traitForMethod, dc.state.ctx.typeParams);
          if (bi.hasImpl && !bi.satisfied && bi.failedArg && bi.failedBound) {
            diag(dc, E0515, `\`${showType(dc, bt0)}\` 调用 \`${traitForMethod}.${c.name}\` 要求类型实参 \`${showType(dc, bi.failedArg)}\` 满足 \`${bi.failedBound}\` 约束`, c.span);
            return;
          }
        }
        diag(dc, E0339, `内建类型 \`${tname}\` 没有方法 \`${c.name}\``, c.span);
      }
      return;
    }
    if (dc.in.idx.structs.has(tname) || dc.in.idx.enums.has(tname)) {
      if (
        (c.name === "hash" || c.name === "eq" || c.name === "cmp") &&
        !dc.in.idx.methods.has(`${tname}.${c.name}`) &&
        !isTraitValueMethodAllowed(dc, bt0, c.name)
        ) {
        diag(dc, E0339, `类型 \`${tname}\` 未实现或已被抑制 \`${c.name}\` 方法`, c.span);
      } else if (
        !memberVisible(dc, tname, c.name) &&
        !isTraitValueMethodAllowed(dc, bt0, c.name) &&
        errorSynthMethod(dc, tname, c.name) === undefined &&
        pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt) === null
      ) {
        // S2.1b-4 第 3 步（P-22 §2.6）：用户结构体、枚举、错误类型的方法 / 字段（字段里的函数值与方法共享成员命名空间，
        // surface/02 §7 第 3 条）查不到报 E0339。泛型 impl（P-24 模式匹配）提供的成员经 pickProvider；
        // 错误类型的合成方法族经 errorSynthMethod（台账 D68：此前错误类型落到下面的外部成员分支）
        diag(dc, E0339, `类型 \`${tname}\` 没有方法或字段 \`${c.name}\``, c.span);
      } else {
        // P-26 站点 5（FV-3 #5）：结构体函数类型字段调用先判存在，再判可见；方法名不是 FieldDecl 不触发
        if (dc.in.idx.structs.has(tname)) checkFieldVisible(dc, tname, c.name, c.span);
        // P-35 FC-3：经 `(*p).mut_m()` / `p.f.mut_m()` / `s[0].mut_m()` 调 `mut self` 方法且末级 arena 只读 → 唯一 E0324
        const prov = pickProvider(dc.in.idx, { kind: "member", name: c.name }, bt);
        const mDecl = prov?.prov.fn ?? dc.in.idx.methods.get(`${tname}.${c.name}`);
        if (mDecl !== undefined && mDecl.params.find((p) => p.isSelf)?.mode === "mut") {
          checkArenaMutReceiver(dc, c.target, c.name, (x) => synth(dc, x, env), c.span);
        }
      }
    } else {
      // 其余具名类型：蓝图不可用模块上的外部类型、`<ext_opaque>` 是 surface/02 §7 第 7 条外部成员，不判成员；
      // 不是外部类型却走到这里（本地或已装载模块上的类型没有并进成员查找）是能力缺口，记 capability 让 E34 看见（台账 D68、决策 R4b）
      skip("E0339", isExternalType(dc, bt) ? "external" : "capability", siteOf(c.span));
    }
  }
};

/** E0339：非调用位字段访问存在性核查（仅当宿主为已知内建或无委托声明的同域结构体时检查） */
export const checkFieldAccess = (dc: DeclCheckCtx, e0: Extract<Expr, { kind: "FieldExpr" | "OptChainExpr" }>, env: ReadonlyMap<string, TypeExpr>): void => {
  // 模块限定路径（D48）：成员那一节点本身由 resolver 按蓝图解析过；类型成员之后的一段与本地类型同判（宿主经 hostNameOf）
  const e = e0;
  if (dc.in.declRefs.get(e0)?.rest.length === 0) return;
  // P-23：iter fn 调用的链式位由 E0349 覆盖——非值调用不再级联 E0339
  if (iterCallInfo(dc, e.target, env) !== null) return;
  const hostName0 = e.kind === "FieldExpr" ? typeHostNameOf(dc, e.target, env) : null;
  if (e.kind === "FieldExpr" && hostName0 !== null) {
    if (dc.in.idx.typeSets.has(hostName0)) {
        diag(dc, E0343, `类型集别名 \`${hostName0}\` 仅允许用于泛型约束位，禁止作为关联常量宿主`, e.span);
      return;
    }
    const baConstHost = dc.in.idx.boundAliases.get(hostName0);
    if (baConstHost !== undefined) {
      diag(dc, E0343, `约束别名 \`${hostName0}\`（展开为 \`${baConstHost.display}\`）仅允许用于泛型约束位，禁止作为关联常量宿主`, e.span);
      return;
    }
    const resolvedHost = resolveTypeHost(dc, hostName0);
    const host = resolvedHost.host;
    if (dc.state.ctx.typeParams.has(host)) {
      const cands = dc.state.ctx.typeParamSets.get(host);
      if (cands !== undefined && cands.size > 0) {
        const allHaveConst = candTypes(cands).every(
          (cand) => BUILTIN_CONST_MAP[`${typeHeadName(cand)}.${e.name}`] !== undefined || candConstDecl(dc, cand, e.name) !== null,
        );
        if (!allHaveConst) {
            diag(dc, E0339, `类型形参 \`${host}\` 的候选集并非所有成员都具有关联常量 \`${e.name}\``, e.span);
        }
        return;
      }
        diag(dc, E0339, `类型形参 \`${host}\` 没有关联常量或变体 \`${e.name}\``, e.span);
      return;
    }
    const assocHit = resolveStaticAssocConst(dc.in.idx, resolvedHost, e.name);
    const checkAssocImplBounds = (): void => {
      if (assocHit.kind !== "impl" || resolvedHost.exactType === null || assocHit.entity.tps.length === 0) return;
      const fails = implBoundFailures(dc, assocHit.entity, assocHit.theta, dc.state.ctx.typeParams, -1, true);
      const disp = showType(dc, resolvedHost.exactType);
      for (const f of fails) {
        diag(
          dc,
          E0515,
          f.bound === null
            ? `类型头 \`${disp}\` 的实参 \`${showType(dc, f.arg)}\` 不在 impl 形参 \`${f.tp.name}\` 的候选类型集内`
            : `类型头 \`${disp}\` 的实参 \`${showType(dc, f.arg)}\` 不满足 impl 形参 \`${f.tp.name}: ${f.bound}\` 约束`,
          e.span,
        );
      }
    };
    const hostDisp = resolvedHost.exactType !== null ? showType(dc, resolvedHost.exactType) : resolvedHost.genericAlias !== null ? showType(dc, resolvedHost.genericAlias.template) : host;
    if (SCALARS.has(host)) {
      if (BUILTIN_CONST_MAP[`${host}.${e.name}`] === undefined && assocHit.kind === "missing") {
        diag(dc, E0339, `标量类型 \`${hostDisp}\` 没有关联常量 \`${e.name}\``, e.span);
      } else {
        checkAssocImplBounds();
      }
      return;
    }
    if (dc.in.idx.structs.has(host)) {
      if (assocHit.kind === "missing") {
        diag(dc, E0339, `结构体类型 \`${hostDisp}\` 没有关联常量 \`${e.name}\``, e.span);
      } else {
        checkAssocImplBounds();
      }
      return;
    }
    if (dc.in.idx.enums.has(host)) {
      if (!dc.in.idx.variants.has(`${host}.${e.name}`) && assocHit.kind === "missing") {
        diag(dc, E0339, `枚举或错误类型 \`${hostDisp}\` 没有变体 \`${e.name}\``, e.span);
      } else {
        checkAssocImplBounds();
      }
      return;
    }
    if (OPAQUE_BUILTIN_STRUCTS.has(host) || host === "str" || host === "literal") {
      if (assocHit.kind === "missing") {
        diag(dc, E0339, `内建类型 \`${hostDisp}\` 没有关联常量或字段 \`${e.name}\``, e.span);
      } else {
        checkAssocImplBounds();
      }
      return;
    }
    if (resolvedHost.exactType !== null) {
      if (assocHit.kind === "missing") {
        diag(dc, E0339, `类型 \`${hostDisp}\` 没有关联常量 \`${e.name}\``, e.span);
      } else {
        checkAssocImplBounds();
      }
      return;
    }
  }
  // D50：`p?.zz` 的成员存在性与 `p.zz` 同判——可空接收者先剥掉 `?`（`T?` 是接收者的可空包，成员属于 `T`）
  const bt00 = expandTypeAlias(dc, synth(dc, e.target, env) ?? resolveExprType(dc, e.target, env, { allowFallback: true }));
    const bt0 = e.kind === "OptChainExpr" && bt00?.kind === "TypeNullable" ? expandTypeAlias(dc, bt00.inner) : bt00;
  if (bt0 === null) { unresolvedHost(dc, e.target, env, e.span, "字段访问接收者"); return; }
  if (bt0.kind === "TypeRef" && bt0.ctor === "handle") {
      diag(dc, E0339, `句柄 \`${showType(dc, bt0)}\` 没有字段 \`${e.name}\`（句柄不自动脱壳，先 \`h.get()?\` 或 \`h.get_mut()?\` 取 guard，P20-R4）`, e.span);
    return;
  }
  if (isGcWeak(bt0)) {
    diag(dc, E0339, `弱托管引用 \`${showType(dc, bt0)}\` 没有字段 \`${e.name}\`（\`gc(weak) T\` 不自动脱壳，请先 \`.upgrade()\` 并判空窄化）`, e.span);
    return;
  }
  if (isGcDyn(dc, bt0) || isGcFn(dc, bt0)) {
    diag(dc, E0339, `\`${showType(dc, bt0)}\` 没有字段 \`${e.name}\``, e.span);
    return;
  }
  if (isRawRef(bt0)) {
    diag(
      dc,
      E0339,
      `原生指针 \`${showType(dc, bt0)}\` 没有字段 \`${e.name}\`（\`raw\` 不自动脱壳，请在 \`mask [Unsafe]\` 块内显式调用 \`.read()\` / \`.write()\`；关闭 D385）`,
      e.span,
    );
    return;
  }
  // P-35 FC-1：arena 指针字段读先查内层字段存在性（缺字段直接报 E0339 不报 E0329），存在时再报 E0329（由 @safe 统一放行）
  const arenaRecv = isArenaRef(bt0) ? bt0 : null;
  const bt = bt0.kind === "TypeRef" && (bt0.ctor === "heap" || bt0.ctor === "borrow" || bt0.ctor === "arena" || isStrongGc(bt0))
    ? (expandTypeAlias(dc, bt0.inner) ?? bt0.inner)
    : bt0;
  if (arenaRecv !== null && bt.kind !== "TypeName" && bt.kind !== "TypeTuple") {
    diag(dc, E0339, `\`${showType(dc, arenaRecv)}\` 没有字段 \`${e.name}\``, e.span);
    return;
  }
  if (bt.kind === "TypeTuple") {
    const idx = parseTupleFieldIndex(e.name);
    if (idx === null || idx >= bt.items.length) {
      diag(dc, E0339, `类型 \`${showType(dc, bt)}\` 没有字段或成员 \`${e.name}\``, e.span);
    } else if (arenaRecv !== null) {
      reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
    }
    return;
  }
  if (bt.kind === "TypeName") {
    const absRecv = abstractBoundsOf(dc, bt);
    if (absRecv !== null) {
      if (!absRecv.isProj) {
        const tname = nomName(bt);
        if (tname === "Self") {
          if (arenaRecv !== null) reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
          return;
        }
        const cs = dc.state.ctx.typeParamSets.get(tname);
        if (cs !== undefined && cs.size > 0) {
          const fieldRes = resolveTypeSetField(dc, cs, bt, e.name);
          if (fieldRes.kind === "mismatch") {
            diag(
              dc,
              E0345,
              `类型形参 \`${tname}\` 的候选 \`${showType(dc, fieldRes.cand0)}\` 与 \`${showType(dc, fieldRes.badCand)}\` 的字段 \`${e.name}\` 类型不一致（\`${fieldRes.ty0 ? showType(dc, fieldRes.ty0) : "void"}\` vs \`${fieldRes.badTy ? showType(dc, fieldRes.badTy) : "void"}\`）`,
              e.span,
            );
            return;
          }
          if (fieldRes.kind === "ok") {
            // P-26 站点 6（FV-3 #6 / FV-6）：类型集投影要求全部候选均可见，任一不可见即报 E0519
            for (const cand of candHeadsOpt(cs)!) {
              if (!checkFieldVisible(dc, cand, e.name, e.span)) break;
            }
            if (arenaRecv !== null) reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
            return;
          }
        }
        diag(dc, E0339, `类型形参 \`${tname}\` 不支持直接访问字段 \`${e.name}\`（Trait 约束仅提供方法）`, e.span);
        return;
      }
      diag(dc, E0339, `关联类型投影 \`${showType(dc, bt)}\` 不支持直接访问字段 \`${e.name}\`（Trait 约束仅提供方法）`, e.span);
      return;
    }
    if (isAbstractAssocProj(bt) || isUnresolvedConcreteProj(bt)) {
      diag(dc, E0339, `关联类型投影 \`${showType(dc, bt)}\` 不支持直接访问字段 \`${e.name}\`（Trait 约束仅提供方法）`, e.span);
      return;
    }
    const tname = nomName(bt);
    if (tname === "<opaque>" || tname === "Self") {
      if (tname === "Self" && dc.state.ctx.selfImpl?.kind === "TypeName") {
        checkFieldVisible(dc, nomName(dc.state.ctx.selfImpl), e.name, e.span);
      }
      if (arenaRecv !== null) reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
      return;
    }
    if (tname === "Range" || tname === "RangeInclusive") {
      if (e.name !== "start" && e.name !== "end") {
          diag(dc, E0339, `\`${tname}\` 没有字段 \`${e.name}\``, e.span);
      } else if (arenaRecv !== null) {
        reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
      }
      return;
    }
    if (tname === "Tuple" && !dc.in.idx.structs.has("Tuple")) {
      // 内部哨兵类型 Tuple 已在类型位置报 E0339，不再对其字段访问级联 E0348
      return;
    }
    if (BUILTIN_HOSTS.has(tname) && !dc.in.idx.structs.has(tname) && !dc.in.idx.enums.has(tname)) {
        diag(dc, E0339, `内建类型 \`${tname}\` 没有公开字段 \`${e.name}\`（若为方法调用请补括号 \`()\`）`, e.span);
    } else if (dc.in.idx.structs.has(tname) || dc.in.idx.enums.has(tname)) {
      // S2.1b-4 第 3 步（P-22 §2.6）：用户类型（结构体、枚举、错误类型）的字段 / 成员查不到报 E0339（与方法调用同一个命名空间）
      if (!memberVisible(dc, tname, e.name) && pickProvider(dc.in.idx, { kind: "member", name: e.name }, bt) === null) {
          diag(dc, E0339, `类型 \`${tname}\` 没有字段或成员 \`${e.name}\``, e.span);
      } else {
        // P-26 站点 1（FV-3 #1）：先判存在再判可见；仍触发 arena 直访登记以防 @safe 函数误报 W0307
        if (dc.in.idx.structs.has(tname)) checkFieldVisible(dc, tname, e.name, e.span);
        if (arenaRecv !== null) reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
      }
    } else if (!isExternalType(dc, bt)) {
      // 不是外部成员（名字解析已指到声明、索引里却没有它，或丢了身份）：不放行（失败关闭，设计 §5.1 第 5 条）
      unresolvedHost(dc, e.target, env, e.span, "字段访问接收者");
      } else {
      if (arenaRecv !== null) reportArenaDirectFieldRead(dc, arenaRecv, e.name, e.span);
      else skip("E0339", "external", siteOf(e.span)); // 外部类型（蓝图不可用）：surface/02 §7 第 7 条
    }
  }
};
