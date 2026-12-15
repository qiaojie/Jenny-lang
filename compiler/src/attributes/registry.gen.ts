// ============================================================================
// registry.gen.ts —— 由 docs/design/specs/reference/16_attributes_registry.md 生成，禁止手改
// 重新生成：cd compiler && node src/jenny.ts attr-sync
// 校验漂移：cd compiler && node src/jenny.ts attr-check
// ============================================================================

export type AttrStatus = "现行" | "vnext" | "预留" | "退役" | "保留名";
export type AttrCategory = "声明" | "实现" | "待定";
export type AttrPosition = "FnDecl" | "StructDecl" | "EnumDecl" | "ErrorDecl" | "TraitDecl" | "TypeAliasDecl" | "ConstDecl" | "StaticDecl" | "Stmt";
export type AttrArgShape = "none" | "string" | "opt_string" | "ident" | "kv";

export interface AttrSpec {
  readonly name: string;
  readonly status: AttrStatus;
  readonly category: AttrCategory | null;
  readonly positions: readonly AttrPosition[];
  readonly arg: AttrArgShape | null;
}

export const ATTRIBUTES: readonly AttrSpec[] = [
  { name: "tls", status: "vnext", category: "声明", positions: ["StaticDecl"], arg: "none" },
  { name: "safe", status: "现行", category: "实现", positions: ["FnDecl", "Stmt"], arg: "string" },
  { name: "operator", status: "现行", category: "声明", positions: ["FnDecl"], arg: "string" },
  { name: "builtin", status: "现行", category: "声明", positions: ["FnDecl", "StructDecl", "EnumDecl", "ErrorDecl", "TraitDecl", "TypeAliasDecl"], arg: "kv" },
  { name: "std_fmt_sink", status: "现行", category: "声明", positions: ["FnDecl"], arg: "string" },
  { name: "dynamic", status: "vnext", category: "待定", positions: ["FnDecl"], arg: "none" },
  { name: "non_suspendable", status: "vnext", category: "声明", positions: ["StructDecl"], arg: "none" },
  { name: "repr", status: "vnext", category: "声明", positions: ["StructDecl"], arg: "ident" },
  { name: "unsafe_api", status: "现行", category: "声明", positions: ["FnDecl"], arg: "string" },
  { name: "safe_send", status: "现行", category: "声明", positions: ["StructDecl"], arg: "string" },
  { name: "safe_sync", status: "现行", category: "声明", positions: ["StructDecl"], arg: "string" },
  { name: "verify", status: "现行", category: "声明", positions: ["FnDecl", "StructDecl"], arg: "opt_string" },
  { name: "trusted", status: "现行", category: "实现", positions: ["FnDecl", "Stmt"], arg: "string" },
  { name: "export_c", status: "vnext", category: "声明", positions: ["FnDecl"], arg: "opt_string" },
  { name: "extern", status: "vnext", category: "声明", positions: ["FnDecl"], arg: "string" },
  { name: "example", status: "预留", category: null, positions: [], arg: null },
  { name: "derive", status: "退役", category: null, positions: [], arg: null },
  { name: "spin", status: "保留名", category: null, positions: [], arg: null },
  { name: "apply", status: "保留名", category: null, positions: [], arg: null },
];
