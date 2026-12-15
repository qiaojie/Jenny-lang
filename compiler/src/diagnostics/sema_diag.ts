// ============================================================================
// diagnostics/sema_diag —— 语义阶段统一诊断类型定义（纯类型，零 verify/ 依赖）
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";

export interface RelatedSpan {
  readonly label: string;
  readonly span: SourceSpan;
}

export interface SemaDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
  /** 关联源码位置（如 `.spun/` 展开产物的模板定义位置与实例化调用点回溯） */
  readonly related?: readonly RelatedSpan[];
}
