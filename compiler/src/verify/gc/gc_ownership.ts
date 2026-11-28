// ============================================================================
// verify/gc/gc_ownership —— GC 托管堆所有权、穿透可写、E0208 与 E0215 判定
//
// 规范依据：core/02 §2.3.1、§2.5、§3.1、§3.5；core/03 §3.7；
// next/03 §8.1、§8.4、§8.6、§9；next/01 §2.1（G-43 方案 A）。
// 零平行表，无模块级可变状态（E37 安全），严禁导入 backend/。
// ============================================================================

import type { CoreType, FnSig } from "../../core/types.ts";
import { BUILTIN_METHODS, type BuiltinSig } from "../../sema/builtins.ts";
import type { BcExpr } from "../borrow_cfg/ir.ts";

/** GC 族核心类型哨兵名（取代历史 deferred unknown） */
export const GC_REF = "<gc>";
export const GC_WEAK = "<gc_weak>";
export const GC_DYN = "<gc_dyn>";
export const GC_FN = "<gc_fn>";

export function isGcSentinel(name: string): boolean {
  return name === GC_REF || name === GC_WEAK || name === GC_DYN || name === GC_FN;
}

export function isStrongGcSentinel(name: string): boolean {
  return name === GC_REF || name === GC_DYN || name === GC_FN;
}

function peelNullableCore(ty: CoreType | null): CoreType | null {
  let cur = ty;
  while (cur !== null && cur.kind === "nullable") cur = cur.inner;
  return cur;
}

export function isStrongGcCore(ty: CoreType | null): boolean {
  const p = peelNullableCore(ty);
  return p !== null && p.kind === "name" && isStrongGcSentinel(p.name);
}

export function isGcWeakCore(ty: CoreType | null): boolean {
  const p = peelNullableCore(ty);
  return p !== null && p.kind === "name" && p.name === GC_WEAK;
}

export function isGcCore(ty: CoreType | null): boolean {
  const p = peelNullableCore(ty);
  return p !== null && p.kind === "name" && isGcSentinel(p.name);
}

/**
 * 经 BUILTIN_METHODS 消费 domains.jni 生成的 gc / gc(weak) 内建方法核心签名（零平行表）。
 * 在 borrow_cfg/types.ts 的 builtinSig 中优先于 autoDeref 匹配，防止 `g.clone()` 误命中 `T.clone(own self)` 报 E0211。
 */
export function gcBuiltinCoreSig(
  rt: CoreType,
  methodName: string,
): { readonly sig: FnSig; readonly builtin: BuiltinSig; readonly substEnv: ReadonlyMap<string, CoreType> } | null {
  const p = peelNullableCore(rt);
  if (p === null || p.kind !== "name" || !isGcSentinel(p.name)) return null;
  const host = p.name === GC_WEAK ? "gc(weak) T" : "gc T";
  const bi = BUILTIN_METHODS.get(`${host}.${methodName}`);
  if (bi !== undefined) {
    const substEnv = new Map<string, CoreType>();
    const tp0 = bi.sig.typeParams[0];
    const arg0 = p.args[0];
    if (tp0 !== undefined && arg0 !== undefined) substEnv.set(tp0, arg0);
    return { sig: bi.sig, builtin: bi, substEnv };
  }
  // `impl<T: Boxable> Clone for GcWeak<T>`（domains.jni）
  if (p.name === GC_WEAK && methodName === "clone") {
    const sig: FnSig = {
      typeParams: [],
      params: [{ name: "self", isSelf: true, mode: null, ty: p }],
      ret: p,
    };
    const builtin: BuiltinSig = {
      sig,
      err: null,
      retView: null,
      typeParamBounds: {},
      doc: "next/03 §5.1",
      isIter: false,
    };
    return { sig, builtin, substEnv: new Map() };
  }
  return null;
}

/**
 * Q1（core/02 §2.5、§3.1 第 9 条、§3.5）：判定写路径是否真正跨越一条强 `gc` 共享边。
 * - `val g: gc S; g = g2` / `bar(mut g)` / `outer.g = g2`（未跨越 `g` 边）→ false（仍报 E0106）；
 * - `g.x = 1` / `g[i] = v` / `*g = rhs` / `bar(mut *g)` / `g.mut_m()` / `outer.g.x = 1` / `@tls static G` 穿透写 → true；
 * - 调用方在返回 true 后仍继续向内扫描剩余投影段，以拦截穿过 `gc` 后的只读 guard / 视图字段（E0106）。
 */
export function pathCrossesGcEdge(
  rootTy: CoreType | null,
  steps: readonly ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[],
  deref: boolean,
  mutSelfRecv: boolean,
  isWholeAssign: boolean,
  fieldTypeFn: (ty: CoreType, field: string) => CoreType | null,
  elemTypeFn: (ty: CoreType) => CoreType | null,
): boolean {
  if (isWholeAssign || rootTy === null) return false;
  let cur: CoreType | null = rootTy;
  for (let i = 0; i < steps.length; i++) {
    if (cur === null) return false;
    if (isStrongGcCore(cur)) return true;
    const seg = steps[i]!;
    cur = seg.kind === "field" ? fieldTypeFn(cur, seg.name) : elemTypeFn(cur);
  }
  if ((deref || mutSelfRecv) && isStrongGcCore(cur)) return true;
  return false;
}

export interface GcBindingView {
  readonly ty: CoreType | null;
  readonly fromGc?: boolean;
}

/**
 * 统一来源判别（设计卡 FC-5 / FC-6；G-43 方案 A、core/02 §2.3.1 第 4 条、next/03 §8.1/§8.4）：
 * 判断表达式 `expr` 是否经由至少一条强 `gc` 共享边到达（如 `*g`、`g.btn`、`g.a.b`、`g.arr[i]`、
 * 或由 `match *g` / `if *g is` / `for item in g.items`（`UniqueMove` 元素）产生的 `fromGc` 借用绑定）。
 * 注意：裸 `g: gc T` 自身不计入本函数（由 `isStrongGcCore(tyOf(e))` 单独识别），以便区分：
 * - `val x = g`（共享 retain 复制，合法） vs `val x = *g`（跨越 `gc` 边读取，UniqueMove 报 E0208）；
 * - `use_dyn(g)`（直接 `gc` 擦除，报 E0215）与 `use_dyn(g.btn)`（经 `gc` 路径，报 E0215）。
 */
export function exprCrossesGcEdge(
  expr: BcExpr,
  lookup: (name: string) => GcBindingView | null,
  tyOf: (e: BcExpr) => CoreType | null,
  fieldTypeFn: (ty: CoreType, field: string) => CoreType | null,
  elemTypeFn: (ty: CoreType) => CoreType | null,
): boolean {
  const steps: ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[] = [];
  let derefSeen = false;
  let cur: BcExpr = expr;
  for (;;) {
    if (cur.kind === "field") {
      if (isStrongGcCore(tyOf(cur.target))) return true;
      steps.unshift({ kind: "field", name: cur.name });
      cur = cur.target;
    } else if (cur.kind === "index") {
      if (isStrongGcCore(tyOf(cur.target))) return true;
      steps.unshift({ kind: "index" });
      cur = cur.target;
    } else if (cur.kind === "deref") {
      if (isStrongGcCore(tyOf(cur.inner))) return true;
      derefSeen = true;
      cur = cur.inner;
    } else if (cur.kind === "unwrap" || cur.kind === "own") {
      cur = cur.inner;
    } else {
      break;
    }
  }
  if (cur.kind === "ident" || cur.kind === "self") {
    const nm = cur.kind === "self" ? "self" : cur.name;
    const b = lookup(nm);
    if (b === null) return false;
    if (b.fromGc === true) return true;
    if (steps.length === 0 && !derefSeen) return false;
    return pathCrossesGcEdge(b.ty, steps, derefSeen, false, false, fieldTypeFn, elemTypeFn);
  }
  return false;
}

/** 表达式是否本身是强 gc 引用，或经由强 gc 路径到达（用于 E0215 全部 3 个检查点） */
export function exprInvolvesGc(
  expr: BcExpr,
  lookup: (name: string) => GcBindingView | null,
  tyOf: (e: BcExpr) => CoreType | null,
  fieldTypeFn: (ty: CoreType, field: string) => CoreType | null,
  elemTypeFn: (ty: CoreType) => CoreType | null,
): boolean {
  if (isStrongGcCore(tyOf(expr))) return true;
  return exprCrossesGcEdge(expr, lookup, tyOf, fieldTypeFn, elemTypeFn);
}
