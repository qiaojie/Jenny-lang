// ============================================================================
// diagnostics/sema_diag —— 语义阶段统一诊断类型定义（纯类型，零 verify/ 依赖）
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";

export interface SemaDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}
