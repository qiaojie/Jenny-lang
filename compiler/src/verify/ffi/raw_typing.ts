// ============================================================================
// verify/ffi/raw_typing —— raw T / raw(mut) T 内层良构检查与封闭方法集（FFI-1）
//
// 规范依据：P-02 v3.2 §3.2–§3.3（R-1 = A）、R02 §8、R08 §2.5、R17（domains.jni）。
// 单一真值源：RawPtr<T> / RawMutPtr<T> 内建方法与 trait impl 经 BASE_BUILTIN_INDEX
// 消费 library/builtin/domains.jni，零平行表，零模块级可变状态（E37 安全）。
// ============================================================================

import { isRawMut, isRawRef, isVoidType, type RawRefType } from "../../core/raw_type.ts";
import type { FnDecl, TypeExpr, TypeParam } from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import {
  builtinHostKeyAndArgs,
  lookupBuiltinMethod,
  lookupBuiltinTraitImpl,
} from "../../sema/builtin_index.ts";
import { isViewType, trivialCopyType, type PredIndex } from "../../sema/predicates.ts";
import { E0203, E0304, E0339, E0340, E0346, E0515 } from "../decl_check/codes.ts";
import { diag, expandTypeAlias, type DeclCheckCtx } from "../decl_check/context.ts";
import { showType } from "../decl_check/ctfe.ts";
import { hasDiagAt } from "../decl_check/post_inst.ts";
import { fullRet, OPAQUE, substTypeParams } from "../decl_check/type_utils.ts";

export interface RawBuiltinMethodInfo {
  readonly host: string;
  readonly params: readonly (TypeExpr | null)[];
  readonly paramModes: readonly ("mut" | "own" | null)[];
  readonly ret: TypeExpr | null;
  readonly methodTypeParams: readonly TypeParam[];
}

/** 经 BASE_BUILTIN_INDEX 消费 domains.jni 声明的 RawPtr / RawMutPtr 封闭方法集（零平行表） */
export function rawBuiltinMethodInfo(
  dc: DeclCheckCtx,
  recv: RawRefType,
  name: string,
  callTypeArgs: readonly TypeExpr[],
  span: SourceSpan,
): RawBuiltinMethodInfo | null {
  const h = builtinHostKeyAndArgs(recv as unknown as import("../../frontend/surface_ast.ts").TypeExpr);
  if (h === null) return null;
  const m = lookupBuiltinMethod(h.host, name);
  if (m !== undefined) {
    const fn = m.decl as unknown as FnDecl;
    const ownerTps: readonly TypeParam[] = h.args.length > 0
      ? [{ kind: "TypeParam", name: "T", bounds: null, span }]
      : [];
    const ownerArgs = h.args as readonly TypeExpr[];
    const methodTps = fn.typeParams;
    const allTps = [...ownerTps, ...methodTps];
    const allArgs = [...ownerArgs, ...callTypeArgs.slice(0, methodTps.length)];
    const nonSelf = fn.params.filter((p) => !p.isSelf);
    const params = nonSelf.map((p) => (p.type ? (allTps.length > 0 ? substTypeParams(p.type, allTps, allArgs) : p.type) : null));
    const paramModes = nonSelf.map((p) => p.mode);
    const rawRet = fullRet(fn.ret, span);
    let ret = rawRet !== null && allTps.length > 0 ? substTypeParams(rawRet, allTps, allArgs) : rawRet;
    // `cast<U>()` 未给显式类型实参时，返回 OPAQUE 交由 E0346 / 上游处理，避免裸 U 泄漏
    if (name === "cast" && callTypeArgs.length === 0) {
      ret = OPAQUE;
    }
    return {
      host: h.host,
      params,
      paramModes,
      ret,
      methodTypeParams: methodTps,
    };
  }
  if (name === "clone") {
    const ti = lookupBuiltinTraitImpl(h.host, "Clone");
    if (ti !== undefined) {
      return {
        host: h.host,
        params: [],
        paramModes: [],
        ret: recv,
        methodTypeParams: [],
      };
    }
  }
  return null;
}

/** 供 call_sig.ts 消费：返回 raw / raw(mut) 封闭内建方法签名（不存在时返回 null，严禁脱壳） */
export function rawBuiltinMethodSig(
  dc: DeclCheckCtx,
  recv: RawRefType,
  name: string,
  callTypeArgs: readonly TypeExpr[],
  span: SourceSpan,
): {
  readonly params: readonly (TypeExpr | null)[];
  readonly paramModes: readonly ("mut" | "own" | null)[];
  readonly ret: TypeExpr | null;
  readonly methodTypeParams: readonly TypeParam[];
} | null {
  return rawBuiltinMethodInfo(dc, recv, name, callTypeArgs, span);
}

/**
 * 检查 `raw T` / `raw(mut) T` 的直接内层良构性（R-1 = A：`NonView ∨ void`）：
 * - `void` 合法；
 * - 另一引用构造器与 `(U?)` 合法；
 * - `dyn` / 栈 `fn` 报 `E0304`（由 `walkTypes` 或 `cast<U>` 调用处触发）；
 * - 具体视图（`str`、`[]T`、`mut []T`、含视图结构体等）报 `E0203`；
 * - 无 `NonView` 约束的开放泛型形参 / `Self` / 抽象关联投影报 `E0515`。
 */
export function checkRawInnerWellformed(
  dc: DeclCheckCtx,
  innerTy: TypeExpr,
  span: SourceSpan,
  predIx: PredIndex,
  satisfiesNonView: (t: TypeExpr) => boolean,
  nonViewFailMsg: (arg: TypeExpr) => string,
  dedupSameLine = false,
  emitDynFnE0304 = false,
): void {
  const innerResolved = expandTypeAlias(dc, innerTy) ?? innerTy;
  if (isVoidType(innerResolved)) return;
  if (innerResolved.kind === "TypeDyn" || innerResolved.kind === "TypeFn") {
    if (emitDynFnE0304) {
      diag(
        dc,
        E0304,
        `引用构造器 \`raw\` 的直接内层不得为 \`${innerResolved.kind === "TypeDyn" ? "dyn" : "fn"}\`（C 函数指针请使用 \`extern("C") fn\`）`,
        span,
      );
    }
    return;
  }
  if (innerResolved.kind === "TypeNullable") {
    const ni = expandTypeAlias(dc, innerResolved.inner) ?? innerResolved.inner;
    // `(dyn Trait)?` 已由 walkTypes 报 E0302，不叠报 E0203（与 formal F1 opt_dyn 一致）
    if (ni.kind === "TypeDyn") return;
  }
  if (isViewType(predIx, innerResolved) === "yes") {
    if (dedupSameLine && hasDiagAt(dc, E0203, span, true)) return;
    diag(
      dc,
      E0203,
      `\`raw\` 原生指针的目标类型不得是视图类型 \`${showType(dc, innerResolved)}\`（视图不可跨裸指针驻留）`,
      span,
    );
    return;
  }
  if (!satisfiesNonView(innerResolved)) {
    diag(dc, E0515, nonViewFailMsg(innerTy), span);
  }
}

/**
 * 检查 `raw T` / `raw(mut) T` 实例方法调用（关闭 D385 / FFI-P6）：
 * - 严禁自动脱壳访问内层 `T` 的方法（封闭集合外一律报 `E0339`）；
 * - `offset` / `read` / `write` 作用于 `raw void` / `raw(mut) void` 报 `E0340`；
 * - `read` / `write` 要求 `T: TrivialCopy`（否则报 `E0515`）；
 * - `cast<U>()` 校验目标 `U` 满足 `NonView ∨ void`（`E0203` / `E0304` / `E0515`）。
 */
export function checkRawMethodCall(
  dc: DeclCheckCtx,
  recv: RawRefType,
  name: string,
  callTypeArgs: readonly TypeExpr[],
  span: SourceSpan,
  predIx: PredIndex,
  satisfiesNonView: (t: TypeExpr) => boolean,
  nonViewFailMsg: (arg: TypeExpr) => string,
): void {
  const info = rawBuiltinMethodInfo(dc, recv, name, callTypeArgs, span);
  if (info === null) {
    const isMut = isRawMut(recv);
    const closed = isMut
      ? "addr / cast / as_const / offset / byte_offset / read / write / eq / hash / clone"
      : "addr / cast / offset / byte_offset / read / eq / hash / clone";
    diag(
      dc,
      E0339,
      `原生指针 \`${showType(dc, recv)}\` 不支持自动脱壳且没有方法 \`${name}\`（封闭方法集：${closed}；读写内容请在 \`mask [Unsafe]\` 块内显式调用 \`.read()\` / \`.write()\`）`,
      span,
    );
    return;
  }
  const innerResolved = expandTypeAlias(dc, recv.inner) ?? recv.inner;
  if (name === "offset" || name === "read" || name === "write") {
    if (isVoidType(innerResolved)) {
      diag(
        dc,
        E0340,
        `\`${showType(dc, recv)}.${name}()\` 要求指向类型具有静态定长，\`void\` 无定长大小（请改用 \`.byte_offset()\` 或先 \`.cast<U>()\`）`,
        span,
      );
      return;
    }
  }
  if (name === "read" || name === "write") {
    if (trivialCopyType(predIx, innerResolved) === "no") {
      diag(
        dc,
        E0515,
        `\`${showType(dc, recv)}.${name}()\` 要求指向类型 \`${showType(dc, recv.inner)}\` 满足 \`TrivialCopy\`（非平凡或需析构类型不得直接按位读写）`,
        span,
      );
    }
  }
  if (name === "cast") {
    if (callTypeArgs.length !== 1) {
      diag(
        dc,
        E0346,
        `\`${showType(dc, recv)}.cast<U>()\` 需要 1 个显式类型实参，得到 ${callTypeArgs.length} 个`,
        span,
      );
      return;
    }
    const targetU = callTypeArgs[0]!;
    checkRawInnerWellformed(dc, targetU, targetU.span, predIx, satisfiesNonView, nonViewFailMsg, false, true);
  } else if (callTypeArgs.length > 0) {
    diag(
      dc,
      E0346,
      `\`${showType(dc, recv)}.${name}()\` 不接受类型实参，得到 ${callTypeArgs.length} 个`,
      span,
    );
  }
}

export { isRawRef, isRawMut };
