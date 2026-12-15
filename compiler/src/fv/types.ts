// ============================================================================
// fv/types —— 独立形式化验证通道公共类型定义（FVM-2/3a；P-41 / MVP-Q5）
//
// 仅依赖 frontend/span.ts（纯类型导入），零模块级可变状态（E37 / E43 第 9 条）。
// 100% 向后兼容 FVM-2 VerificationReport JSON Schema，补充 FVM-3a TCB 汇总、
// 有界内联记录与 @verify struct 覆盖状态。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";

/** `@verify` 支持的三档验证目标（属性规范参考卷 16 §2、P-41 §3.1.1） */
export type VerifyLevel = "panic_free" | "contracts" | "full";

/** 整函数 SMT 编码策略（MVP-Q2 = A） */
export type SmtEncodingMode = "int" | "bitvec";

/** 验证器报告层与 CLI 错误码（不修改诊断规范参考卷 15 编译器诊断表） */
export type FvErrorCode =
  | "FV_UNSUPPORTED_CONSTRUCT"
  | "FV_GOAL_FALSIFIED"
  | "FV_MISSING_DECREASES"
  | "FV_SOLVER_MISSING"
  | "FV_SOLVER_VERSION_TOO_OLD"
  | "FV_SOLVER_TIMEOUT"
  | "FV_SOLVER_UNKNOWN"
  | "FV_SOLVER_ERROR"
  | "FV_STATIC_CHECK_FAILED"
  | "FV_INVALID_ARGS"
  | "FV_TARGET_NOT_FOUND";

/** 报告层空洞警告码（FVH-Q7 = b：归属报告层，不修改诊断规范参考卷 15 编译器诊断表） */
export type FvWarningCode =
  | "FV_VACUOUS_REQUIRES"
  | "FV_VACUOUS_NO_RETURN"
  | "FV_VACUOUS_LOOP_BODY";

/** 空洞检测豁免归因（RC5） */
export type FvVacuityExemptReason = "explicit_divergence_contracts";

/** 报告层结构化警告条目 */
export interface FvWarning {
  readonly code: FvWarningCode;
  readonly span: SourceSpan;
  readonly message: string;
  readonly fnKey?: string;
  readonly exemptReason?: FvVacuityExemptReason;
  readonly tcbAttribution?: readonly TcbEntry[];
}

/** 单函数空洞检测状态 */
export type VacuityStatus = "checked" | "vacuous" | "inconclusive" | "skipped";

/** `jenny verify` CLI 选项（对齐 formal_verifier_mvp_design §6.2 + FVM-5） */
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
  readonly denyVacuous?: boolean;
  readonly json?: boolean;
  readonly parseError?: string;
}

/** 验证目标分类（对齐设计文档 §3.2 + 附录 D MC1 + fv_hardening v2.1 组件 1B） */
export type GoalKind =
  | "arith_overflow"
  | "div_by_zero"
  | "shift_bounds"
  | "index_bounds"
  | "slice_index_bounds"
  | "slice_bad_length"
  | "uncheck_bounds"
  | "builtin_precond"
  | "spec_wf"
  | "callee_requires"
  | "loop_inv_base"
  | "loop_inv_inductive"
  | "decreases_nonneg"
  | "decreases_strict"
  | "fn_ensures"
  | "struct_invariant";

/** 反例模型（经 SSA 反向映射表还原） */
export interface CounterexampleModel {
  /** 函数入参值（源码参数名 -> 格式化字面量） */
  readonly inputs: Readonly<Record<string, string>>;
  /** 目标失败点可见局部变量状态（源码变量名 -> 格式化字面量） */
  readonly stateAtGoal: Readonly<Record<string, string>>;
  /** 原始 SMT 绑定（供调试与高级审计） */
  readonly rawBindings: Readonly<Record<string, string>>;
}

/** 单个验证目标的求解结果 */
export type GoalStatus = "verified" | "falsified" | "unknown" | "timeout";

export interface GoalReport {
  readonly id: string;
  readonly kind: GoalKind;
  readonly span: SourceSpan;
  readonly label: string;
  readonly status: GoalStatus;
  readonly rlimitUsed?: number;
  readonly elapsedMs: number;
  readonly reasonUnknown?: string;
  readonly counterexample?: CounterexampleModel;
}

/** 可信计算基（TCB）假设记账条目 */
export type TcbKind =
  | "trusted_fn"
  | "trusted_stmt"
  | "unverified_ensures"
  | "assumes_termination";

export interface TcbEntry {
  readonly kind: TcbKind;
  readonly fnKey: string;
  readonly span: SourceSpan;
  readonly reason: string;
  /** 跨函数调用类 TCB（unverified_ensures / assumes_termination）记录被调函数键 */
  readonly calleeFnKey?: string;
}

/** 私有非递归无契约助手有界内联展开记录（MM10 / MVP-Q8） */
export interface InlineRecord {
  readonly callerFnKey: string;
  readonly calleeFnKey: string;
  readonly callSite: SourceSpan;
  readonly depth: number;
  readonly chain: readonly string[];
}

/** 完整 TCB 汇总表（供 --tcb-report 与 --json 消费） */
export interface TcbSummary {
  readonly total: number;
  readonly trustedFnCount: number;
  readonly trustedStmtCount: number;
  readonly unverifiedEnsuresCount: number;
  readonly assumesTerminationCount: number;
  readonly entries: readonly TcbEntry[];
  readonly inlinedHelpers: readonly InlineRecord[];
}

/** `@verify struct` 整体覆盖与不变式验证状态（第 0 步确认项 2） */
export type StructVerifyStatus = "verified" | "falsified" | "inconclusive" | "unsupported" | "partial";

export interface StructVerifyReport {
  readonly structKey: string;
  readonly name: string;
  readonly span: SourceSpan;
  readonly level: VerifyLevel;
  readonly status: StructVerifyStatus;
  readonly checkedFunctions: readonly string[];
  readonly omittedFunctions: readonly string[];
}

/** 验证器结构化诊断条目（不支持构造、静态错误、求解器故障等） */
export interface FvDiagnostic {
  readonly code: FvErrorCode;
  readonly message: string;
  readonly span?: SourceSpan;
  readonly fnKey?: string;
}

/** 单函数验证结果 */
export type FunctionVerifyStatus =
  | "verified"
  | "falsified"
  | "inconclusive"
  | "unsupported"
  | "trusted";

export interface FunctionVerifyReport {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly span: SourceSpan;
  readonly level: VerifyLevel;
  readonly encoding: SmtEncodingMode;
  readonly status: FunctionVerifyStatus;
  readonly elapsedMs: number;
  readonly goals: readonly GoalReport[];
  readonly errors: readonly FvDiagnostic[];
  readonly warnings?: readonly FvWarning[];
  readonly vacuityStatus?: VacuityStatus;
  readonly vacuityElapsedMs?: number;
  readonly inlinedHelpers?: readonly InlineRecord[];
}

/** 顶层验证状态（--deny-vacuous 触发阻断项且无更高优先级失败时为 "vacuous"） */
export type VerificationStatus =
  | "verified"
  | "vacuous"
  | "falsified"
  | "inconclusive"
  | "unsupported"
  | "static_error"
  | "solver_error";

/** 机器可读 `VerificationReport` JSON Schema（向后兼容 FVM-2/3a/4，增量扩展 FVM-5 空洞告警） */
export interface VerificationReport {
  readonly schemaVersion: 1;
  readonly target: string | null;
  readonly targetBits: 32 | 64;
  readonly z3Version: string | null;
  readonly z3Path: string | null;
  readonly status: VerificationStatus;
  readonly exitCode: 0 | 1 | 2;
  readonly verifiedCount: number;
  readonly falsifiedCount: number;
  readonly unknownCount: number;
  readonly unsupportedCount: number;
  readonly trustedCount: number;
  readonly warningCount?: number;
  readonly vacuousCount?: number;
  readonly vacuousDeniedCount?: number;
  readonly denyVacuous?: boolean;
  readonly elapsedMs: number;
  readonly functions: readonly FunctionVerifyReport[];
  readonly tcb_assumptions: readonly TcbEntry[];
  readonly tcb: TcbSummary;
  readonly structs?: readonly StructVerifyReport[];
  readonly warnings?: readonly FvWarning[];
  readonly errors: readonly FvDiagnostic[];
}
