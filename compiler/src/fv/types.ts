// ============================================================================
// fv/types —— 独立形式化验证通道公共类型定义（FVM-1 最小骨架；P-41 / MVP-Q5）
//
// 本目录仅向 core/、sema/、check_file.ts、frontend/span.ts 与 node:* 单向依赖，
// 严禁导入 verify/、backend/、runtime/ 与 jenny*（由 E43 第 9 条守卫强制）。
// ============================================================================

/** `@verify` 支持的三档验证目标（R16 §2、P-41 §2.1） */
export type VerifyLevel = "panic_free" | "contracts" | "full";

/** `jenny verify` CLI 选项（骨架字段对齐 formal_verifier_mvp_design §6.3 FVM-1） */
export interface VerifyOptions {
  readonly target: string | null;
  readonly level?: VerifyLevel;
  readonly all?: boolean;
  readonly fn?: string;
  readonly targetBits?: 32 | 64;
  readonly timeoutMs?: number;
  readonly rlimit?: number;
  readonly z3Bin?: string;
  readonly tcbReport?: boolean;
  readonly json?: boolean;
}

/** `FVM-1` 占位入口 `--json` 结构化输出 */
export interface VerifyCliPlaceholderResult {
  readonly status: "unimplemented";
  readonly phase: "FVM-1";
  readonly plannedPhase: "FVM-2";
  readonly target: string | null;
  readonly message: string;
}
