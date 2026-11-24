// ============================================================================
// verify/safe_attr —— `@safe("...")` 消警与 `W0307_UNUSED_SAFE_ATTR` 单一入口
//
// 规范依据：next/09 `@safe`、next/04 §4.7 / §6.6、next/05 §5.2、P-07 §3.4。
// 设计原则：
//   1. 所有可放行直访 / 可消除警告（E0329 / W0201 / W0306）在产生点无条件发出，不就地放行或消警；
//   2. `sema/check.ts` 汇总全部模块诊断后唯一调用一次 `applySafeSuppressions`（覆盖不变式门控亦复用同一函数且 `emitUnused: false`）；
//   3. 函数级（FnDecl）与语句级（AnnotatedStmt）共用同一套作用域收集与最内层匹配；
//   4. 函数级与语句级 `@safe` 均不进入内部嵌套的 `ClosureExpr.body`（P-35 Q10 / P-07 §3.4.3）；
//   5. 已因语法/位置非法而报 `E0112` 的 `@safe` 不收集，避免叠加误报 `W0307`。
// ============================================================================

import {
  NON_CHILD_KEYS,
  type AnnotatedStmt,
  type Attribute,
  type FnDecl,
  type ModuleFile as CoreModuleFile,
  type Stmt,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import type { SemaDiagnostic } from "./ownership_checker.ts";

export const W0307 = "W0307_UNUSED_SAFE_ATTR";

/** 封闭的 `@safe("...")` 可放行直访 / 可消除警告集合（next/09，P-35 S2.3-1d：W0204 退役，增 E0329） */
export const SAFE_SUPPRESSIBLE: ReadonlySet<string> = new Set([
  "E0329_ARENA_ACCESS_UNPROVEN",
  "W0201_GUARD_ESCAPE",
  "W0306_ARENA_MUT_SLICE_NARROWING",
]);

/** P-07 §3.4.3：语句级 `@safe` 合法附着的 6 类简单语句 */
const STMT_SAFE_ALLOWED: ReadonlySet<Stmt["kind"]> = new Set([
  "ValStmt",
  "VarStmt",
  "AssignStmt",
  "ReturnStmt",
  "DropStmt",
  "ExprStmt",
]);

export interface SafeSuppressionOptions {
  /** 是否收集语句级 `@safe` 作用域（S2.3-1a 放开 `AnnotatedStmt` 后开启） */
  readonly enableStmt?: boolean;
  /** 是否对覆盖范围内未消除任何可消除警告的合法 `@safe` 发出 `W0307` */
  readonly emitUnused?: boolean;
}

interface SafeScope {
  readonly kind: "fn" | "stmt";
  readonly attrSpan: SourceSpan;
  readonly coverSpan: SourceSpan;
  /** 语句级 `@safe` 不进入内部闭包体（P-07 §3.4.3） */
  readonly excludedSpans: readonly SourceSpan[];
  used: boolean;
}

/** 合法 `@safe("非空申明")`：恰有 1 个字符串实参且去掉首尾引号后非空 */
export function isValidSafeAttr(a: Attribute): boolean {
  return (
    a.name === "safe" &&
    a.args.length === 1 &&
    a.args[0]?.kind === "string" &&
    a.args[0].text.length > 2
  );
}

function posLe(l1: number, c1: number, l2: number, c2: number): boolean {
  return l1 < l2 || (l1 === l2 && c1 <= c2);
}

function spanContains(outer: SourceSpan, inner: SourceSpan): boolean {
  if (outer.file !== inner.file) return false;
  return (
    posLe(outer.startLine, outer.startCol, inner.startLine, inner.startCol) &&
    posLe(inner.endLine, inner.endCol, outer.endLine, outer.endCol)
  );
}

function spanSize(s: SourceSpan): number {
  return (s.endLine - s.startLine) * 100_000 + (s.endCol - s.startCol);
}

/** 收集语句子树内所有 `ClosureExpr.body.span`（用于语句级 `@safe` 排除闭包体） */
function collectClosureBodySpans(node: unknown, out: SourceSpan[]): void {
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

/** 沿 Core AST 语法子树递归收集全部 `AnnotatedStmt` 里的合法语句级 `@safe` 作用域 */
function walkAstForStmtSafe(node: unknown, scopes: SafeScope[]): void {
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
          used: false,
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

function collectFnSafeScope(fn: FnDecl, scopes: SafeScope[], enableStmt: boolean): void {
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
      used: false,
    });
  }
  if (enableStmt) walkAstForStmtSafe(fn.body, scopes);
}

function collectSafeScopes(core: CoreModuleFile, enableStmt: boolean): SafeScope[] {
  const scopes: SafeScope[] = [];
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

function coversDiag(scope: SafeScope, span: SourceSpan): boolean {
  if (!spanContains(scope.coverSpan, span)) return false;
  for (const ex of scope.excludedSpans) {
    if (spanContains(ex, span)) return false;
  }
  return true;
}

/**
 * 统一执行 `@safe("...")` 消警与 `W0307_UNUSED_SAFE_ATTR` 报告。
 * 仅处理当前模块文件 `core` 内的可消除警告；跨文件诊断原样透传。
 */
export function applySafeSuppressions(
  core: CoreModuleFile,
  diagnostics: readonly SemaDiagnostic[],
  opts: SafeSuppressionOptions = {},
): SemaDiagnostic[] {
  const enableStmt = opts.enableStmt ?? true;
  const emitUnused = opts.emitUnused ?? true;
  const scopes = collectSafeScopes(core, enableStmt);
  if (scopes.length === 0) return [...diagnostics];

  // 过滤已因位置/语法非法被报 E0112 的 @safe（同一 span 已报 E0112 则不计入合法作用域）
  const e0112Spans = diagnostics
    .filter((d) => d.code.startsWith("E0112"))
    .map((d) => d.span);
  const validScopes = scopes.filter(
    (sc) => !e0112Spans.some((es) => spanContains(es, sc.attrSpan) || spanContains(sc.attrSpan, es)),
  );
  if (validScopes.length === 0) return [...diagnostics];

  const kept: SemaDiagnostic[] = [];
  for (const d of diagnostics) {
    if (!SAFE_SUPPRESSIBLE.has(d.code)) {
      kept.push(d);
      continue;
    }
    // 选取覆盖该警告的**最内层**合法 `@safe` 作用域
    let best: SafeScope | null = null;
    for (const sc of validScopes) {
      if (!coversDiag(sc, d.span)) continue;
      if (best === null || spanSize(sc.coverSpan) < spanSize(best.coverSpan)) {
        best = sc;
      }
    }
    if (best !== null) {
      best.used = true;
    } else {
      kept.push(d);
    }
  }

  if (emitUnused) {
    for (const sc of validScopes) {
      if (!sc.used) {
        kept.push({
          code: W0307,
          message: `${sc.kind === "fn" ? "函数" : "语句"}上的 \`@safe\` 标注覆盖范围内没有放行任何直访（E0329）也未消除任何可消除警告（W0201 / W0306）`,
          fixRecipe: "移除多余的 `@safe(...)` 标注，或确认其位置是否覆盖了目标直访或警告所在语句",
          span: sc.attrSpan,
        });
      }
    }
  }

  return kept;
}
