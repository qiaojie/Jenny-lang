// ============================================================================
// core/gc_type —— 纯 GC 类型表达式谓词（S2.6-1 从 verify/gc/gc_typing.ts 下沉）
//
// 依赖边界：只依赖 `core/ast.ts` 的类型定义（严禁 import `sema/` 或 `verify/`）。
// ============================================================================

import type { TypeExpr } from "./ast.ts";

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
