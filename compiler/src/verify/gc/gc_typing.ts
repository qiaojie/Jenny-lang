// ============================================================================
// verify/gc/gc_typing —— GC 托管堆族定型、内建方法、自动特征与静态规则
//
// 规范依据：next/03 §1、§5、§8、§9、§11；core/02 §2.2.1、§2.3.1、§2.5、§3.5；
// next/00 §1.7、§1.7.1、§6.3；next/01 §1.2、§1.5 IT-2、§2.1、§2.2、§4.3。
// 单一真值源：全部 gc / gc(weak) 内建方法与 trait impl 经 BASE_BUILTIN_INDEX
// 消费 library/builtin/domains.jni，零平行表，无模块级可变状态（E37 安全）。
// ============================================================================

import type { Expr, FnDecl, TypeExpr, TypeParam } from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  builtinHostKeyAndArgs,
  lookupBuiltinMethod,
  lookupBuiltinTraitImpl,
} from "../../sema/builtin_index.ts";
import { mayContainStrongGcType, treeOnlyType } from "../predicates.ts";
import {
  E0205,
  E0213,
  E0215,
  E0304,
  E0335,
  E0339,
  E0345,
  E0353,
  E0515,
} from "../decl_check/codes.ts";
import { diag, expandTypeAlias, type DeclCheckCtx } from "../decl_check/context.ts";
import { hasDiagAt } from "../decl_check/post_inst.ts";
import { showType } from "../decl_check/ctfe.ts";
import {
  OPAQUE,
  fullRet,
  isRefCtor,
  nullableInner,
  substTypeParams,
} from "../decl_check/type_utils.ts";
import { nomName } from "../type_names.ts";

export type GcRefType = Extract<TypeExpr, { kind: "TypeRef" }> & { readonly ctor: "gc" };

export function isGcRef(t: TypeExpr | null | undefined): t is GcRefType {
  return t !== null && t !== undefined && t.kind === "TypeRef" && t.ctor === "gc";
}

export function isGcWeak(t: TypeExpr | null | undefined): boolean {
  return isGcRef(t) && t.params.includes("weak");
}

export function isStrongGc(t: TypeExpr | null | undefined): t is GcRefType {
  return isGcRef(t) && !t.params.includes("weak");
}

export function isGcDyn(dc: DeclCheckCtx, t: TypeExpr | null | undefined): boolean {
  if (!isStrongGc(t)) return false;
  const inner = expandTypeAlias(dc, t.inner) ?? t.inner;
  return inner.kind === "TypeDyn";
}

export function isGcFn(dc: DeclCheckCtx, t: TypeExpr | null | undefined): boolean {
  if (!isStrongGc(t)) return false;
  const inner = expandTypeAlias(dc, t.inner) ?? t.inner;
  return inner.kind === "TypeFn";
}

export interface GcBuiltinMethodInfo {
  readonly host: string;
  readonly params: readonly (TypeExpr | null)[];
  readonly ret: TypeExpr | null;
  readonly requiredBounds: readonly string[];
}

/** 经 BASE_BUILTIN_INDEX 消费 domains.jni 声明的 GcRef / GcWeak 内建方法（零平行表） */
export function gcBuiltinMethodInfo(
  dc: DeclCheckCtx,
  recv: GcRefType,
  name: string,
  span: SourceSpan,
): GcBuiltinMethodInfo | null {
  const h = builtinHostKeyAndArgs(recv as unknown as import("../../frontend/surface_ast.ts").TypeExpr);
  if (h === null) return null;
  const m = lookupBuiltinMethod(h.host, name);
  if (m !== undefined) {
    const fn = m.decl as unknown as FnDecl;
    const tps: readonly TypeParam[] = h.args.length > 0
      ? [{ kind: "TypeParam", name: "T", bounds: null, span }]
      : [];
    const args = h.args as readonly TypeExpr[];
    const params = fn.params
      .filter((p) => !p.isSelf)
      .map((p) => (p.type ? (tps.length > 0 ? substTypeParams(p.type, tps, args) : p.type) : null));
    const rawRet = fullRet(fn.ret, span);
    const ret = rawRet !== null && tps.length > 0 ? substTypeParams(rawRet, tps, args) : rawRet;
    return {
      host: h.host,
      params,
      ret,
      requiredBounds: m.typeParamBounds["T"] ?? [],
    };
  }
  if (name === "clone") {
    const ti = lookupBuiltinTraitImpl(h.host, "Clone");
    if (ti !== undefined) {
      return {
        host: h.host,
        params: [],
        ret: recv,
        requiredBounds: ti.typeParamBounds["T"] ?? [],
      };
    }
  }
  return null;
}

/** 供 call_sig.ts 消费：返回 gc 内建方法签名；若 G-44 约束不满足，返回 OPAQUE 抑制下游级联报错 */
export function gcBuiltinMethodSig(
  dc: DeclCheckCtx,
  recv: GcRefType,
  name: string,
  span: SourceSpan,
  satisfiesBound?: (inner: TypeExpr, bound: string) => boolean,
): { readonly params: readonly (TypeExpr | null)[]; readonly ret: TypeExpr | null } | null {
  const info = gcBuiltinMethodInfo(dc, recv, name, span);
  if (info === null) return null;
  if (satisfiesBound !== undefined) {
    for (const b of info.requiredBounds) {
      if (!satisfiesBound(recv.inner, b)) {
        return { params: info.params, ret: OPAQUE };
      }
    }
  }
  return { params: info.params, ret: info.ret };
}

/**
 * Q6 + D297 + G-44 方法存在性与约束校验（core/02 §2.5、next/01 §1.5 IT-2 / §2.1、next/03 §5.2）：
 * - 返回 true 表示已处理（命中内建闭集，或已报 E0515 / E0339）；
 * - 返回 false 表示为强 gc T 或 gc dyn Trait 且未命中内建闭集，由调用方自动脱壳一层查内层方法。
 */
export function checkGcMethodCall(
  dc: DeclCheckCtx,
  recv: GcRefType,
  name: string,
  span: SourceSpan,
  satisfiesBound: (inner: TypeExpr, bound: string) => boolean,
): boolean {
  const info = gcBuiltinMethodInfo(dc, recv, name, span);
  if (info !== null) {
    for (const b of info.requiredBounds) {
      if (!satisfiesBound(recv.inner, b)) {
        const inner = expandTypeAlias(dc, recv.inner) ?? recv.inner;
        const why = inner.kind === "TypeDyn" || inner.kind === "TypeFn"
          ? "（`gc dyn` / `gc fn` 不满足 `Boxable`，不可派生弱引用，next/03 §5.2）"
          : `（请在泛型形参上补写 \`${b}\` 约束，next/01 §1.5 IT-2）`;
        diag(
          dc,
          E0515,
          `\`${showType(dc, recv)}\` 调用内建方法 \`${name}\` 要求内层类型 \`${showType(dc, recv.inner)}\` 满足 \`${b}\` 约束${why}`,
          span,
        );
        return true;
      }
    }
    return true;
  }
  if (isGcWeak(recv)) {
    diag(
      dc,
      E0339,
      `弱托管引用 \`${showType(dc, recv)}\` 没有方法 \`${name}\`（\`gc(weak) T\` 不自动脱壳，请先 \`.upgrade()\` 并判空窄化；内建方法：upgrade / is_alive / eq / clone）`,
      span,
    );
    return true;
  }
  if (isGcFn(dc, recv)) {
    diag(
      dc,
      E0339,
      `托管闭包 \`${showType(dc, recv)}\` 没有方法 \`${name}\`（内建方法：clone / eq / hash）`,
      span,
    );
    return true;
  }
  // 强 gc T 与 gc dyn Trait：未命中内建闭集则自动脱壳一层（gc T 查 T 方法，gc dyn 走 trait 虚表方法）
  return false;
}

/** Q6（core/02 §2.5）：`g.m(...)` 命中 `gc T` 内建闭集且内层 `T` 存在同名方法时，为 E0345/E0346 附 `(*g).m(...)` 提示 */
export function gcShadowHintOfCall(
  dc: DeclCheckCtx,
  recv: TypeExpr | null,
  methodName: string,
  hasInnerMethod: (inner: TypeExpr, name: string) => boolean,
): string {
  if (!isStrongGc(recv)) return "";
  if (gcBuiltinMethodInfo(dc, recv, methodName, recv.span) === null) return "";
  const inner = expandTypeAlias(dc, recv.inner) ?? recv.inner;
  if (!hasInnerMethod(inner, methodName)) return "";
  return `（\`gc T\` 优先匹配内建闭集方法 \`${methodName}\`；若要调用内层 \`${showType(dc, inner)}\` 的同名方法，请显式解引用写 \`(*g).${methodName}(...)\`，core/02 §2.5）`;
}

/** Q5（next/03 §5.1、next/00 §1.7.1）：源码位 `gc(weak) dyn` / `gc(weak) fn` 报 E0304 */
export function checkGcWeakInner(
  dc: DeclCheckCtx,
  t: TypeExpr,
  innerResolved: TypeExpr,
  span: SourceSpan,
): boolean {
  if (!isGcWeak(t)) return false;
  if (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn") {
    diag(
      dc,
      E0304,
      `引用构造器 \`gc(weak)\` 的直接内层不得为 \`${innerResolved.kind === "TypeDyn" ? "dyn" : "fn"}\`（\`gc(weak) T\` 要求 \`T: Boxable\`，next/03 §5.1、next/00 §1.7.1）`,
      span,
    );
    return true;
  }
  return false;
}

/** Q5（next/03 §5.1）：单目标非泛型别名展开后的 `W?`（`W = gc(weak) T`）报 E0353（直接写出的由 type_wellformed 报） */
export function checkGcNullableAlias(
  dc: DeclCheckCtx,
  t: Extract<TypeExpr, { kind: "TypeNullable" }>,
  innerResolved: TypeExpr,
): boolean {
  if (t.inner.kind !== "TypeRef" && isGcWeak(innerResolved)) {
    diag(
      dc,
      E0353,
      "gc(weak)? T 叠加了冗余的可空：gc(weak) T 已内建 null（类型别名展开后同样检查，next/03 §5.1）",
      t.span,
    );
    return true;
  }
  return false;
}

/** Q4（next/01 §1.2、next/03 §1/§5.1）：gc / gc(weak) 比较规则（禁 Ord 报 E0339；与值 T 混写 == 报 E0345 提示 *a == *b） */
export function checkGcComparison(
  dc: DeclCheckCtx,
  op: string,
  lt0: TypeExpr | null,
  rt0: TypeExpr | null,
  leftExpr: Expr,
  rightExpr: Expr,
  span: SourceSpan,
): boolean {
  const isOrd = op === "<" || op === "<=" || op === ">" || op === ">=";
  const isEq = op === "==" || op === "!=";
  if (!isOrd && !isEq) return false;
  const lt = lt0 !== null ? (expandTypeAlias(dc, lt0) ?? lt0) : null;
  const rt = rt0 !== null ? (expandTypeAlias(dc, rt0) ?? rt0) : null;
  const lGc = isGcRef(lt) ? lt : null;
  const rGc = isGcRef(rt) ? rt : null;
  if (lGc === null && rGc === null) return false;

  if (isOrd) {
    const g = lGc ?? rGc!;
    diag(
      dc,
      E0339,
      `类型 \`${showType(dc, g)}\` 不实现 \`Ord\`，不支持有序比较运算符 \`${op}\`（\`gc\` / \`gc(weak)\` 仅按指针身份支持 \`Eq\`，next/01 §1.2、next/03 §1/§5.1）`,
      span,
    );
    return true;
  }

  // `==` / `!=`
  if (leftExpr.kind === "NullExpr" || rightExpr.kind === "NullExpr") {
    // gc(weak) T == null / != null 合法（不窄化）；强 gc T == null 由外层 compat 报 E0345
    return isGcWeak(lGc) || isGcWeak(rGc);
  }
  const isOpaque = (x: TypeExpr | null): boolean => x !== null && x.kind === "TypeName" && nomName(x) === "<opaque>";
  if (lGc !== null && rt !== null && !isOpaque(rt)) {
    const rtIsNullableGc = rt.kind === "TypeNullable" && isStrongGc(expandTypeAlias(dc, rt.inner) ?? rt.inner);
    if (isStrongGc(lGc) && !isStrongGc(rt) && !rtIsNullableGc) {
      const hint = !isGcWeak(rt) ? `；按内容比较请显式解引用写 \`*a ${op} *b\`` : "";
      diag(
        dc,
        E0345,
        `不能将 \`${showType(dc, lGc)}\` 与 \`${showType(dc, rt)}\` 直接做 \`${op}\` 比较（\`gc\` 只按指针身份判等${hint}，next/01 §1.2）`,
        span,
      );
      return true;
    }
    if (isGcWeak(lGc) && !isGcWeak(rt)) {
      diag(
        dc,
        E0345,
        `不能将弱托管引用 \`${showType(dc, lGc)}\` 与 \`${showType(dc, rt)}\` 直接做 \`${op}\` 比较（\`gc(weak)\` 只与同型弱引用或 \`null\` 判等，next/03 §5.1）`,
        span,
      );
      return true;
    }
  }
  if (rGc !== null && lt !== null && !isOpaque(lt)) {
    const ltIsNullableGc = lt.kind === "TypeNullable" && isStrongGc(expandTypeAlias(dc, lt.inner) ?? lt.inner);
    if (isStrongGc(rGc) && !isStrongGc(lt) && !ltIsNullableGc) {
      const hint = !isGcWeak(lt) ? `；按内容比较请显式解引用写 \`*a ${op} *b\`` : "";
      diag(
        dc,
        E0345,
        `不能将 \`${showType(dc, lt)}\` 与 \`${showType(dc, rGc)}\` 直接做 \`${op}\` 比较（\`gc\` 只按指针身份判等${hint}，next/01 §1.2）`,
        span,
      );
      return true;
    }
    if (isGcWeak(rGc) && !isGcWeak(lt)) {
      diag(
        dc,
        E0345,
        `不能将 \`${showType(dc, lt)}\` 与弱托管引用 \`${showType(dc, rGc)}\` 直接做 \`${op}\` 比较（\`gc(weak)\` 只与同型弱引用或 \`null\` 判等，next/03 §5.1）`,
        span,
      );
      return true;
    }
  }
  return false;
}

/**
 * Q11（core/02 §2.2.1 第 3 条；连带根本修复 `new handle own p`）：
 * `new <gc|handle|arena> own p` 当 `p: heap T` 或其他非 `Boxable` 引用构造器/可空载荷时，
 * 不再隐式拆盒，直接报 `E0515` 并提示改写 `own *p`。
 */
export function checkNewRefOwnPayloadBoxable(
  dc: DeclCheckCtx,
  ctor: string,
  isOwn: boolean,
  payloadTy: TypeExpr,
  span: SourceSpan,
): boolean {
  if (ctor !== "gc" && ctor !== "handle" && ctor !== "arena") return false;
  const res = expandTypeAlias(dc, payloadTy) ?? payloadTy;
  if (isRefCtor(res)) {
    const heapTip = res.ctor === "heap"
      ? "（跨存储域移入不再隐式拆盒，请改写 `own *p`，core/02 §2.2.1 第 3 条）"
      : "（引用构造器不得直接嵌套，请经具名 struct 字段包装）";
    diag(
      dc,
      E0515,
      `\`new ${ctor}${isOwn ? " own" : ""}\` 的载荷 \`${showType(dc, payloadTy)}\` 不满足 \`Boxable\` 约束${heapTip}`,
      span,
    );
    return true;
  }
  if (nullableInner(ctor, res)) {
    diag(
      dc,
      E0515,
      `\`new ${ctor}${isOwn ? " own" : ""}\` 的载荷 \`${showType(dc, payloadTy)}\` 为可空类型，不满足 \`Boxable\` 约束（可空指针请写外层 \`?\` 或经具名 struct 字段包装）`,
      span,
    );
    return true;
  }
  return false;
}

/** Q10 + E0335：`new gc` 构造与 `new gc fn[...]` 捕获检查（next/00 §6.3、next/05 §5.3） */
export function checkGcNewExpr(
  dc: DeclCheckCtx,
  e: Extract<Expr, { kind: "NewExpr" }>,
  payloadTy: TypeExpr | null,
  env: ReadonlyMap<string, TypeExpr>,
  synthExpr: (x: Expr) => TypeExpr | null,
): void {
  if (e.head.ctor !== "gc") return;
  if (e.operand.kind === "ClosureExpr") {
    for (const c of e.operand.captures) {
      if (c.mode !== "own" && c.mode !== "copy") {
        diag(
          dc,
          E0205,
          `\`new gc fn\` 的捕获 \`${c.name}\` 是借用捕获；托管闭包只允许 \`own\` / \`copy\` 捕获（next/00 §6.3）`,
          c.span,
        );
        continue;
      }
      if (c.mode === "own") {
        const capTy = c.init !== null && c.init !== undefined ? synthExpr(c.init) : (env.get(c.name) ?? null);
        if (capTy !== null && treeOnlyType(dc.in.predIx, capTy) === "yes") {
          diag(
            dc,
            E0335,
            `\`new gc fn\` 的 \`own\` 捕获 \`${c.name}: ${showType(dc, capTy)}\` 含 \`TreeOnly\` 值，禁止进入托管闭包（next/05 §5.3、next/01 §4.3）`,
            c.span,
          );
        }
      }
    }
    return;
  }
  if (payloadTy !== null && treeOnlyType(dc.in.predIx, payloadTy) === "yes" && !hasDiagAt(dc, E0335, e.span, true)) {
    diag(
      dc,
      E0335,
      `\`${showType(dc, payloadTy)}\` 含 \`TreeOnly\` 值（guard 等），不能作为 \`new gc\` 托管对象载荷（next/05 §5.3，\`@safe\` 不豁免）`,
      e.span,
    );
  }
}

/** E0213（next/03 §11 第 2 条）：满足 `MayContainStrongGc ∨ TreeOnly` 的类型禁止定义用户 `drop` 钩子 */
export function checkDropHookGcOrTreeOnly(
  dc: DeclCheckCtx,
  ownerTy: TypeExpr,
  span: SourceSpan,
): boolean {
  if (mayContainStrongGcType(dc.in.predIx, ownerTy) === "yes") {
    diag(
      dc,
      E0213,
      `类型 \`${showType(dc, ownerTy)}\` 满足 \`MayContainStrongGc\`，不得定义用户 \`drop\` 钩子（next/03 §11 第 2 条）`,
      span,
    );
    return true;
  }
  if (treeOnlyType(dc.in.predIx, ownerTy) === "yes") {
    diag(
      dc,
      E0213,
      `类型 \`${showType(dc, ownerTy)}\` 满足 \`TreeOnly\`，不得定义用户 \`drop\` 钩子（next/03 §11 第 2 条）`,
      span,
    );
    return true;
  }
  return false;
}

/** Q2 + Q3（core/02 §2.3.1 第 2 条）：`*e` 作用在 `gc` 族上的解引用分流 */
export function derefGcRef(
  dc: DeclCheckCtx,
  t: GcRefType,
  span: SourceSpan,
  report: boolean,
): { inner: TypeExpr; ctor: "gc"; mut: boolean } | null {
  if (isGcWeak(t)) {
    if (report) {
      diag(
        dc,
        E0345,
        `弱托管引用 \`${showType(dc, t)}\` 不能直接解引用；请先调 \`.upgrade()\` 并判空窄化后再写 \`*p\`（core/02 §2.3.1）`,
        span,
      );
    }
    return null;
  }
  const inner = expandTypeAlias(dc, t.inner) ?? t.inner;
  if (inner.kind === "TypeDyn") {
    if (report) {
      diag(
        dc,
        E0345,
        `擦除特征对象 \`${showType(dc, t)}\` 无静态大小，不支持 \`*\`（core/02 §2.3.1、next/01 §2.1）`,
        span,
      );
    }
    return null;
  }
  if (inner.kind === "TypeFn") {
    if (report) {
      diag(
        dc,
        E0215,
        `不能对托管闭包 \`${showType(dc, t)}\` 写 \`*f\` 借出栈闭包视图 \`fn(...)\`（禁止跨 \`gc\` 产出栈视图载体，next/00 §6.3、next/01 §2.1）`,
        span,
      );
    }
    return null;
  }
  return { inner, ctor: "gc", mut: true };
}
