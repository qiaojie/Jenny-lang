// ============================================================================
// core/raw_type —— 纯原生指针（raw / raw(mut)）与 Phantom 类型辅助（FFI-1）
//
// 依赖边界：只依赖 `core/ast.ts` 的类型定义（严禁 import `sema/` 或 `verify/`）。
// ============================================================================

import type { TypeExpr } from "./ast.ts";

export type RawRefType = Extract<TypeExpr, { kind: "TypeRef" }> & { readonly ctor: "raw" };

export function isRawRef(t: TypeExpr | null | undefined): t is RawRefType {
  return t !== null && t !== undefined && t.kind === "TypeRef" && t.ctor === "raw";
}

export function isRawMut(t: TypeExpr | null | undefined): boolean {
  return isRawRef(t) && t.params.includes("mut");
}

export function isRawOrNullableRaw(t: TypeExpr | null | undefined): boolean {
  if (t === null || t === undefined) return false;
  if (isRawRef(t)) return true;
  return t.kind === "TypeNullable" && isRawRef(t.inner);
}

export function isVoidType(t: TypeExpr | null | undefined): boolean {
  return t !== null && t !== undefined && t.kind === "TypeName" && t.path.length === 1 && t.path[0] === "void" && (t.segArgs[0]?.length ?? 0) === 0;
}

/** 须位于词法 `mask [Unsafe] { ... }` 块内的 raw / raw(mut) 内建方法（P-02 §3.3） */
export const RAW_UNSAFE_METHODS: ReadonlySet<string> = new Set(["read", "write", "offset", "byte_offset"]);

/** 无需 `mask [Unsafe]` 的 raw / raw(mut) 纯方法（P-02 §3.3） */
export const RAW_PURE_METHODS: ReadonlySet<string> = new Set(["addr", "cast", "as_const", "eq", "hash", "clone"]);

/** 允许调用 `.as_ptr()` 的内建宿主名集合（须词法 `mask [Unsafe]`） */
export const BUILTIN_AS_PTR_HOSTS: ReadonlySet<string> = new Set(["[]T", "mut []T", "[N]T", "Vec", "String", "str", "literal"]);

/** 允许调用 `.as_mut_ptr()` 的内建宿主名集合（须词法 `mask [Unsafe]`） */
export const BUILTIN_AS_MUT_PTR_HOSTS: ReadonlySet<string> = new Set(["mut []T", "[N]T", "Vec"]);
