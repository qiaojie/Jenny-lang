// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：名字解析（E0111 / E0316–E0318，S4）先于 desugar，
// 再跑直线所有权，加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { desugarModule } from "../hir/desugar.ts";
import { resolveModule } from "../resolve/resolver.ts";
import { checkOwnership, type FlowImpl, type SemaDiagnostic } from "../verify/ownership_checker.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";
import { checkDeclRules } from "../verify/decl_check.ts";
import { checkBounds } from "../verify/bounds_prover.ts";
import { checkModuleGraph, checkOrphanImpls, type LoadedPackage } from "../module/package.ts";
import { inferEffects } from "../verify/effect_inferencer.ts";

export type { SemaDiagnostic };
export { checkMissingEnsures, checkMissingImpls, checkForbiddenTypes, checkTypeWellformed, isWarningCode };

/** 词法/语法诊断（含尚未打码的 null）不跑语义。E0109 与 E0101–E0103 不挡。 */
export function blocksSema(code: string | null): boolean {
  return code === null || code.startsWith("E0105");
}

export interface CheckReport {
  readonly diagnostics: SemaDiagnostic[];
  /** M2 §7 Q4：类型推不出而跳过的位置数（C3.1 类型底座上报，准出报告公开） */
  readonly unknownSites: number;
  /** C3.5 构建产物：每函数 FlowImpl 摘要（K-1 两层摘要实现侧） */
  readonly flowImpls: ReadonlyMap<string, FlowImpl>;
}

export function checkModule(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
): SemaDiagnostic[] {
  return checkModuleReport(file, blueprints, fileStem, pkg).diagnostics;
}

export function checkModuleReport(
  file: ModuleFile,
  blueprints: readonly ModuleFile[] = [],
  fileStem: string | null = null,
  pkg: LoadedPackage | null = null,
): CheckReport {
  const resolved = resolveModule(file, blueprints);
  const ownership = checkOwnership(desugarModule(file, resolved.opaque));
  const pkgDiags: SemaDiagnostic[] = [];
  if (pkg !== null) {
    for (const d of [...checkModuleGraph(pkg), ...checkOrphanImpls(pkg)]) {
      if (d.span.file === file.items[0]?.span.file || file.items.some((it) => it.span === d.span)) {
        pkgDiags.push({ code: d.code, message: d.message, fixRecipe: d.fixRecipe, span: d.span });
      }
    }
    for (const d of inferEffects(pkg).diags) {
      pkgDiags.push({ code: d.code, message: d.message, fixRecipe: d.fixRecipe, span: d.span });
    }
  }
  return {
    diagnostics: [
      ...resolved.diagnostics,
      ...ownership.diagnostics,
      ...checkForbiddenTypes(file),
      ...checkTypeWellformed(file),
      ...checkDeclRules(file, blueprints, fileStem),
      ...checkMissingEnsures(file, blueprints),
      ...checkBounds(file),
      ...pkgDiags,
    ],
    unknownSites: ownership.unknownSites,
    flowImpls: ownership.flowImpls,
  };
}
