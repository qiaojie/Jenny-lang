// ============================================================================
// verify/gc/gc_runtime_guard —— §2.7 S2.4-3 前运行时 Fail-Closed 判定
//
// 纯只读 AST / 类型分析，严禁导入 backend/，无模块级可变状态（E37 安全）。
// 供 backend/js/gen.ts 经既有 `Unsupported` / `this.unsupported` 通道挡住
// 真正进入运行时的 gc 程序（含 run.ts dependencyInputs 带入的依赖模块），
// 同时显式豁免编译期 TypeQueryExpr（如 sizeof<gc fn(...)>()）。
// 登记为临时措施 TEMP(T15)，随 S2.4-3 托管堆运行时落地退役。
// ============================================================================

import { NON_CHILD_KEYS } from "../../core/ast.ts";
import type { ModuleFile } from "../../frontend/surface_ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";

/** 检查一棵 AST / 类型子树是否直接出现 `gc` 构造或类型（显式跳过 TypeQueryExpr） */
function containsDirectGcNode(node: unknown, seen = new Set<object>()): SourceSpan | null {
  if (node === null || typeof node !== "object") return null;
  if (seen.has(node)) return null;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = containsDirectGcNode(item, seen);
      if (hit !== null) return hit;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  if (rec.kind === "TypeQueryExpr") return null;
  if (rec.kind === "TypeRef" && rec.ctor === "gc") {
    return (rec.span as SourceSpan) ?? null;
  }
  if (rec.kind === "NewExpr") {
    const head = rec.head as Record<string, unknown> | undefined;
    if (head?.ctor === "gc") return (rec.span as SourceSpan) ?? null;
  }
  for (const [k, v] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    const hit = containsDirectGcNode(v, seen);
    if (hit !== null) return hit;
  }
  return null;
}

/** 收集 AST 子树中出现的所有 TypeName 末尾名（跳过 TypeQueryExpr） */
function collectTypeNameHeads(node: unknown, out: Set<string>, seen = new Set<object>()): void {
  if (node === null || typeof node !== "object" || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) collectTypeNameHeads(item, out, seen);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (rec.kind === "TypeQueryExpr") return;
  if (rec.kind === "TypeName" && Array.isArray(rec.path) && rec.path.length > 0) {
    const last = rec.path[rec.path.length - 1];
    if (typeof last === "string") out.add(last);
  }
  for (const [k, v] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    collectTypeNameHeads(v, out, seen);
  }
}

/**
 * 跨全部输入模块（含 dependencyInputs 依赖模块）做不动点闭包，找出所有直接或间接持有 `gc` 类型
 * 的结构体 / 枚举 / 类型别名名。
 */
export function collectGcNominalDecls(asts: readonly ModuleFile[]): ReadonlySet<string> {
  const direct = new Set<string>();
  const deps = new Map<string, Set<string>>();
  for (const ast of asts) {
    for (const it of ast.items) {
      if (it.kind === "StructDecl" || it.kind === "EnumDecl" || it.kind === "TypeAliasDecl") {
        if (containsDirectGcNode(it) !== null) direct.add(it.name);
        const refs = deps.get(it.name) ?? new Set<string>();
        collectTypeNameHeads(it, refs);
        deps.set(it.name, refs);
      }
    }
  }
  const gcNames = new Set<string>(direct);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, refs] of deps) {
      if (gcNames.has(name)) continue;
      for (const r of refs) {
        if (gcNames.has(r)) {
          gcNames.add(name);
          changed = true;
          break;
        }
      }
    }
  }
  return gcNames;
}

/**
 * 检查单个函数 / 常量 / 测试 / 断言节点是否包含真正进入运行时的 `gc` 使用
 * （直接 `gc` 类型 / `new gc` 构造 / 含 `gc` 字段的跨模块或本模块名义类型），
 * 显式跳过编译期 `TypeQueryExpr`（`sizeof<gc ...>()` 等）。命中返回首个 span，否则 null。
 */
export function findRuntimeGcUsage(
  item: unknown,
  gcNominalNames: ReadonlySet<string>,
  seen = new Set<object>(),
): SourceSpan | null {
  if (item === null || typeof item !== "object" || seen.has(item)) return null;
  seen.add(item);
  if (Array.isArray(item)) {
    for (const x of item) {
      const hit = findRuntimeGcUsage(x, gcNominalNames, seen);
      if (hit !== null) return hit;
    }
    return null;
  }
  const rec = item as Record<string, unknown>;
  if (rec.kind === "TypeQueryExpr") return null;
  if (rec.kind === "TypeRef" && rec.ctor === "gc") {
    return (rec.span as SourceSpan) ?? null;
  }
  if (rec.kind === "NewExpr") {
    const head = rec.head as Record<string, unknown> | undefined;
    if (head?.ctor === "gc") return (rec.span as SourceSpan) ?? null;
  }
  if (gcNominalNames.size > 0) {
    if (rec.kind === "TypeName" && Array.isArray(rec.path) && rec.path.length > 0) {
      const last = rec.path[rec.path.length - 1];
      if (typeof last === "string" && gcNominalNames.has(last)) {
        return (rec.span as SourceSpan) ?? null;
      }
    }
    if (rec.kind === "RecordHead") {
      const t = rec.type as { path?: string[]; span?: SourceSpan } | undefined;
      const last = t?.path?.[t.path.length - 1];
      if (typeof last === "string" && gcNominalNames.has(last)) {
        return t?.span ?? (rec.span as SourceSpan) ?? null;
      }
    }
  }
  for (const [k, v] of Object.entries(rec)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    const hit = findRuntimeGcUsage(v, gcNominalNames, seen);
    if (hit !== null) return hit;
  }
  return null;
}
