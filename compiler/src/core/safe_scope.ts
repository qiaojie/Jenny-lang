// ============================================================================
// core/safe_scope —— `@safe("...")` 作用域收集、理由提取与最内层匹配（中立层单一真值源）
//
// 规范依据：next/09 `@safe`、next/04 §4.1 / §4.7 / §6.6、next/05 §5.2、P-07 §3.4、P-35 Q10。
// 依赖边界：只依赖 `core/ast.ts` 与 `frontend/span.ts`（严禁 import `verify/` 或 `sema/`）。
// 消费方：`verify/safe_attr.ts`（消警与 W0307）与 `backend/js/arena_emit.ts`（ARENA_STALE_ACCESS 元数据）。
// ============================================================================

import {
  NON_CHILD_KEYS,
  type AnnotatedStmt,
  type Attribute,
  type FnDecl,
  type ModuleFile as CoreModuleFile,
  type Stmt,
} from "./ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { decodeJennyStringLit } from "./string_lit.ts";

/** P-07 §3.4.3：语句级 `@safe` 合法附着的 6 类简单语句 */
export const STMT_SAFE_ALLOWED: ReadonlySet<Stmt["kind"]> = new Set([
  "ValStmt",
  "VarStmt",
  "AssignStmt",
  "ReturnStmt",
  "DropStmt",
  "ExprStmt",
]);

export interface SafeScopeInfo {
  readonly kind: "fn" | "stmt";
  readonly attrSpan: SourceSpan;
  readonly coverSpan: SourceSpan;
  /** 函数级与语句级 `@safe` 均不进入内部嵌套的 `ClosureExpr.body`（P-35 Q10 / P-07 §3.4.3） */
  readonly excludedSpans: readonly SourceSpan[];
  /** `@safe("...")` 申明理由（去掉外层引号后的原文） */
  readonly reason: string;
}

/** 合法 `@safe("非空申明")`：恰有 1 个字符串实参且解码后非空 */
export function isValidSafeAttr(a: Attribute): boolean {
  return (
    a.name === "safe" &&
    a.args.length === 1 &&
    a.args[0]?.kind === "string" &&
    decodeJennyStringLit(a.args[0].text) !== ""
  );
}

/** 从合法 `@safe("...")` 属性中提取申明理由文本（统一经 core/string_lit.ts 解码） */
export function extractSafeReason(a: Attribute): string {
  const arg = a.args[0];
  if (arg === undefined || arg.kind !== "string" || arg.text.length < 2) return "";
  return decodeJennyStringLit(arg.text);
}

function posLe(l1: number, c1: number, l2: number, c2: number): boolean {
  return l1 < l2 || (l1 === l2 && c1 <= c2);
}

export function spanContains(outer: SourceSpan, inner: SourceSpan): boolean {
  if (outer.file !== inner.file) return false;
  return (
    posLe(outer.startLine, outer.startCol, inner.startLine, inner.startCol) &&
    posLe(inner.endLine, inner.endCol, outer.endLine, outer.endCol)
  );
}

export function spanSize(s: SourceSpan): number {
  return (s.endLine - s.startLine) * 100_000 + (s.endCol - s.startCol);
}

/** 收集子树内所有 `ClosureExpr.body.span`（用于 `@safe` 排除内部嵌套闭包体） */
export function collectClosureBodySpans(node: unknown, out: SourceSpan[]): void {
  if (node === null || node === undefined || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectClosureBodySpans(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.kind === "ClosureExpr" && obj.body && typeof obj.body === "object") {
    // 捕获初始化器中也可能嵌套闭包：先遍历 captures，再排除本闭包体
    if (obj.captures !== undefined) collectClosureBodySpans(obj.captures, out);
    const body = obj.body as { span?: SourceSpan };
    if (body.span) out.push(body.span);
    return; // 外层闭包体 span 已覆盖其内部嵌套闭包
  }
  for (const [k, v] of Object.entries(obj)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    collectClosureBodySpans(v, out);
  }
}

function walkAstForStmtSafe(node: unknown, scopes: SafeScopeInfo[]): void {
  if (node === null || node === undefined || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAstForStmtSafe(item, scopes);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.kind === "AnnotatedStmt") {
    const ann = obj as unknown as AnnotatedStmt;
    if (isValidSafeAttr(ann.attr) && STMT_SAFE_ALLOWED.has(ann.stmt.kind)) {
      const isForbiddenExprStmt =
        ann.stmt.kind === "ExprStmt" &&
        (ann.stmt.expr.kind === "IfExpr" || ann.stmt.expr.kind === "MatchExpr");
      if (!isForbiddenExprStmt) {
        const excludedSpans: SourceSpan[] = [];
        collectClosureBodySpans(ann.stmt, excludedSpans);
        scopes.push({
          kind: "stmt",
          attrSpan: ann.attr.span,
          coverSpan: ann.stmt.span,
          excludedSpans,
          reason: extractSafeReason(ann.attr),
        });
      }
    }
    walkAstForStmtSafe(ann.stmt, scopes);
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (NON_CHILD_KEYS.has(k)) continue;
    walkAstForStmtSafe(v, scopes);
  }
}

function collectFnSafeScope(fn: FnDecl, scopes: SafeScopeInfo[], enableStmt: boolean): void {
  if (fn.body === null) return;
  const safeAttr = fn.attrs.find(isValidSafeAttr);
  if (safeAttr !== undefined) {
    // P-35 Q10：函数级 `@safe` 与语句级一致，不进入内部嵌套的 `ClosureExpr.body`
    const excludedSpans: SourceSpan[] = [];
    collectClosureBodySpans(fn.body, excludedSpans);
    scopes.push({
      kind: "fn",
      attrSpan: safeAttr.span,
      coverSpan: fn.body.span,
      excludedSpans,
      reason: extractSafeReason(safeAttr),
    });
  }
  if (enableStmt) walkAstForStmtSafe(fn.body, scopes);
}

/** 收集单份 CoreModuleFile 内的全部合法 `@safe("...")` 作用域 */
export function collectSafeScopes(core: CoreModuleFile, enableStmt = true): SafeScopeInfo[] {
  const scopes: SafeScopeInfo[] = [];
  for (const item of core.items) {
    if (item.kind === "FnDecl") {
      collectFnSafeScope(item, scopes, enableStmt);
    } else if (item.kind === "ImplDecl") {
      for (const m of item.members) {
        if (m.kind === "FnDecl") collectFnSafeScope(m, scopes, enableStmt);
      }
    } else if (item.kind === "TraitDecl") {
      for (const m of item.members) {
        if (m.kind === "FnDecl") collectFnSafeScope(m, scopes, enableStmt);
      }
    } else if (item.kind === "BlueprintTestBlock" || item.kind === "SpinFnDecl") {
      if (enableStmt) walkAstForStmtSafe(item.body, scopes);
    } else if (item.kind === "ConstDecl" || item.kind === "StaticDecl") {
      if (enableStmt) walkAstForStmtSafe(item.value, scopes);
    }
  }
  return scopes;
}

/** 判断某 `@safe` 作用域是否覆盖目标 span（已排除内部嵌套闭包体） */
export function coversSpan(scope: SafeScopeInfo, span: SourceSpan): boolean {
  if (!spanContains(scope.coverSpan, span)) return false;
  for (const ex of scope.excludedSpans) {
    if (spanContains(ex, span)) return false;
  }
  return true;
}

/** 查找覆盖目标 span 的最内层合法 `@safe` 作用域 */
export function findInnermostSafeScope<T extends SafeScopeInfo>(
  scopes: readonly T[],
  span: SourceSpan,
): T | null {
  let best: T | null = null;
  for (const sc of scopes) {
    if (!coversSpan(sc, span)) continue;
    if (best === null || spanSize(sc.coverSpan) < spanSize(best.coverSpan)) {
      best = sc;
    }
  }
  return best;
}
