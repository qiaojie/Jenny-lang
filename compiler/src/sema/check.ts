// ============================================================================
// sema/check —— C2 语义入口
// 解析成功后的模块走到这里：直线所有权，再加上 E0107 / E0108 与类型良构（E03xx / W03xx）。
// E0104 要两份文件，由调用方把蓝图和实现分开传入。
// 带 E0105 的段不应调用这里。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { desugarModule } from "../hir/desugar.ts";
import { checkOwnership, type SemaDiagnostic } from "../verify/ownership_checker.ts";
import { checkForbiddenTypes, checkMissingEnsures, checkMissingImpls } from "../verify/syntax_checker.ts";
import { checkTypeWellformed, isWarningCode } from "../verify/type_wellformed.ts";

export type { SemaDiagnostic };
export { checkMissingEnsures, checkMissingImpls, checkForbiddenTypes, checkTypeWellformed, isWarningCode };

/** 词法/语法诊断（含尚未打码的 null）不跑语义。E0109 与 E0101–E0103 不挡。 */
export function blocksSema(code: string | null): boolean {
  return code === null || code.startsWith("E0105");
}

export function checkModule(file: ModuleFile, blueprints: readonly ModuleFile[] = []): SemaDiagnostic[] {
  return [
    ...checkOwnership(desugarModule(file)),
    ...checkForbiddenTypes(file),
    ...checkTypeWellformed(file),
    ...checkMissingEnsures(file, blueprints),
  ];
}
