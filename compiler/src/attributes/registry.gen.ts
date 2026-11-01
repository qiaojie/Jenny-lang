// ============================================================================
// registry.gen.ts —— 由 docs/design/specs/next/09_attributes_registry.md 生成，禁止手改
// 重新生成：cd compiler && node src/jenny.ts attr-sync
// 校验漂移：cd compiler && node src/jenny.ts attr-check
// ============================================================================

export type AttrStatus = "现行" | "vnext" | "预留" | "退役" | "保留名";
export type AttrPosition = "FnDecl" | "StructDecl" | "EnumDecl" | "ErrorDecl" | "TraitDecl" | "TypeAliasDecl" | "ConstDecl" | "StaticDecl";
export type AttrArgShape = "none" | "string" | "ident" | "kv";

export interface AttrSpec {
  readonly name: string;
  readonly status: AttrStatus;
  readonly positions: readonly AttrPosition[];
  readonly arg: AttrArgShape | null;
}

export const ATTRIBUTES: readonly AttrSpec[] = [
  { name: "tls", status: "vnext", positions: ["StaticDecl"], arg: "none" },
  { name: "safe", status: "vnext", positions: ["FnDecl"], arg: "string" },
  { name: "operator", status: "现行", positions: ["FnDecl"], arg: "string" },
  { name: "builtin", status: "现行", positions: ["FnDecl", "StructDecl", "EnumDecl", "ErrorDecl", "TraitDecl", "TypeAliasDecl"], arg: "kv" },
  { name: "dynamic", status: "vnext", positions: ["FnDecl"], arg: "none" },
  { name: "non_suspendable", status: "vnext", positions: ["StructDecl"], arg: "none" },
  { name: "repr", status: "vnext", positions: ["StructDecl"], arg: "ident" },
  { name: "example", status: "预留", positions: [], arg: null },
  { name: "derive", status: "退役", positions: [], arg: null },
  { name: "spin", status: "保留名", positions: [], arg: null },
  { name: "apply", status: "保留名", positions: [], arg: null },
];
