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

import type { ModuleFile as CoreModuleFile } from "../core/ast.ts";
import {
  collectSafeScopes,
  findInnermostSafeScope,
  isValidSafeAttr,
  spanContains,
  type SafeScopeInfo,
} from "../core/safe_scope.ts";
import type { SemaDiagnostic } from "../diagnostics/sema_diag.ts";

export { isValidSafeAttr };

export const W0307 = "W0307_UNUSED_SAFE_ATTR";

/** 封闭的 `@safe("...")` 可放行直访 / 可消除警告集合（next/09，P-35 S2.3-1d：W0204 退役，增 E0329） */
export const SAFE_SUPPRESSIBLE: ReadonlySet<string> = new Set([
  "E0329_ARENA_ACCESS_UNPROVEN",
  "W0201_GUARD_ESCAPE",
  "W0306_ARENA_MUT_SLICE_NARROWING",
]);

export interface SafeSuppressionOptions {
  /** 是否收集语句级 `@safe` 作用域（S2.3-1a 放开 `AnnotatedStmt` 后开启） */
  readonly enableStmt?: boolean;
  /** 是否对覆盖范围内未消除任何可消除警告的合法 `@safe` 发出 `W0307` */
  readonly emitUnused?: boolean;
}

interface TrackedSafeScope extends SafeScopeInfo {
  used: boolean;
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
  const scopes: TrackedSafeScope[] = collectSafeScopes(core, enableStmt).map((sc) => ({
    ...sc,
    used: false,
  }));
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
    const best = findInnermostSafeScope(validScopes, d.span);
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
