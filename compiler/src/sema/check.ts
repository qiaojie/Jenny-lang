// ============================================================================
// sema/check —— C2.1 语义入口
// 解析成功后的模块走到这里，只跑直线所有权。
// 该段已有词法或语法诊断时，调用方不要进来。
// ============================================================================

import type { ModuleFile } from "../frontend/surface_ast.ts";
import { desugarModule } from "../hir/desugar.ts";
import { checkOwnership, type SemaDiagnostic } from "../verify/ownership_checker.ts";

export type { SemaDiagnostic };

export function checkModule(file: ModuleFile): SemaDiagnostic[] {
  return checkOwnership(desugarModule(file));
}
