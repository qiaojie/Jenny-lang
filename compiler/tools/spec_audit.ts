// ============================================================================
// spec_audit —— 规范一致性审计薄 CLI 入口
// 主体实现位于 tools/spec_audit_lib.ts（无条件直调，规避 F1 路径守卫）。
// ============================================================================

import { runSpecAudit } from "./spec_audit_lib.ts";

process.exit(runSpecAudit(process.argv.slice(2)));
