// ============================================================================
// tools/std_test/types.ts —— std_test.ts 运行器核心类型与 StdStepReport Schema
//
// 依据：
//   - docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 (§2.1, §3.4-§3.5, §4, §5.1)
//   - docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md §3.4（Std-Found-3）
//   - docs/rules/std_production_bar.md（R-Std-3 / R-Std-6 / R-Std-7）
// ============================================================================

import type { ArenaEmitterStats } from "../../compiler/src/backend/js/arena_emit.ts";
import type { TestOutcome } from "../../compiler/src/backend/js/run.ts";
import type { SafeSiteSummary, UnsafeSiteSummary } from "../../compiler/src/check_file.ts";
import type { FnHotspotEntry, LoopHotspotEntry, ProfileCounterSet } from "../../compiler/runtime/profiler.ts";

export type StdStage = "coding" | "preflight" | "accepting";

export type TriStateMode = "auto" | "on" | "off";

export type StdMaturityTier = "Stub" | "Prototype" | "Frozen-Blueprint" | "Production";

export type EffectiveMaturityTier = StdMaturityTier | "unlisted_std" | "external";

export type ScaleClass =
  | "sublinear_or_const"
  | "linear_or_nlogn"
  | "superlinear"
  | "unclassified";

export type PerfTagCode =
  | "PERF_VEC_REALLOC_CHURN"
  | "PERF_CLONE_IN_LOOP"
  | "PERF_AGG_COPY_IN_LOOP"
  | "PERF_GUARD_IN_HOT_LOOP"
  | "PERF_ALLOC_IN_PURE_VIEW"
  | "PERF_SUPERLINEAR_STEPS"
  | "PERF_LOW_LOCALITY_POINTER_CHASE"
  | "PERF_HIGH_DOMAIN_SPACE_OVERHEAD"
  | "PERF_STEP_BUDGET_EXCEEDED";

export type C5BudgetKey =
  | "max_allocs"
  | "max_steps"
  | "max_scale_alpha"
  | "max_step_ratio";

export type C5BudgetFieldSource = "none" | "blueprint" | "cli";

export interface C5BudgetLimits {
  readonly max_allocs: number | null;
  readonly max_steps: number | null;
  readonly max_scale_alpha: number | null;
  readonly max_step_ratio: number | null;
}

export interface StdTestCliOptions {
  readonly targetArg: string;
  readonly targetModule: string;
  readonly targetJniPath: string | null;
  readonly targetJnPath: string | null;
  readonly primaryCheckPath: string;
  readonly stage: StdStage;
  readonly holdoutPath: string | null;
  readonly scaleProbePath: string | null;
  readonly scaleBudget: number;
  /** Step 3b 规模探针总墙钟上限（毫秒；0 表示不限，默认 300_000ms，防 D459 死循环变异空转） */
  readonly scaleTimeLimitMs?: number;
  readonly reportOutPath: string | null;
  readonly allowEffects: readonly string[];
  readonly allowUnsafe: boolean;
  readonly runRevdeps: boolean;
  readonly runC99: boolean;
  readonly c99Bits32Mode: TriStateMode;
  readonly c99SanitizeMode: TriStateMode;
  readonly cliBudget: C5BudgetLimits;
  readonly englishOnlyMode: TriStateMode;
}

export interface TestCaseRecord {
  readonly source: "blueprint" | "holdout";
  readonly name: string;
  readonly kind: TestOutcome["kind"];
  readonly detail: string;
  readonly fault?: string;
  readonly minor?: number;
}

export interface ScalingPointReport {
  readonly n: number;
  readonly kind: TestOutcome["kind"];
  readonly detail: string;
  readonly aborted_timeout: boolean;
  readonly abstract_steps: number | null;
  readonly total_semantic_allocs: number | null;
}

export interface ScalingGroupReport {
  readonly group: string;
  readonly points: readonly number[];
  readonly alpha_step: number | null;
  readonly r2_step: number | null;
  readonly beta_alloc: number | null;
  readonly scale_class: ScaleClass;
  readonly aborted_timeout: boolean;
  readonly point_results: readonly ScalingPointReport[];
}

export interface PerTestProfileEntry {
  readonly name: string;
  readonly kind: TestOutcome["kind"];
  readonly aborted: boolean;
  readonly extern_calls: number;
  readonly has_extern_stubs: boolean;
  readonly raw_jrt_budget_steps: number;
  readonly targetInclusive: ProfileCounterSet | null;
  readonly wholeTest: ProfileCounterSet;
  readonly top_functions: readonly FnHotspotEntry[];
  readonly top_loops: readonly LoopHotspotEntry[];
  readonly perf_notes: readonly PerfTagCode[];
}

export interface RevDepFailureDetail {
  readonly module_path: string;
  readonly reason: string;
}

export interface RevDepReport {
  readonly ran: boolean;
  readonly checked: number;
  readonly passed: number;
  readonly failed: number;
  readonly all_passed: boolean;
  readonly checked_modules: readonly string[];
  readonly failed_modules: readonly RevDepFailureDetail[];
}

export interface C5BudgetViolation {
  readonly scope: "metadata" | "blueprint" | "scale";
  readonly metric: C5BudgetKey | "metadata";
  readonly target_name: string;
  readonly actual: number | null;
  readonly limit: number | null;
  readonly message: string;
}

export interface C5BudgetReport {
  readonly declared_source: "none" | "blueprint" | "cli" | "blueprint+cli";
  readonly enforced: boolean;
  readonly passed: boolean;
  readonly parse_errors: readonly string[];
  readonly blueprint_budget: C5BudgetLimits;
  readonly cli_budget: C5BudgetLimits;
  readonly effective_budget: C5BudgetLimits;
  readonly field_sources: {
    readonly max_allocs: C5BudgetFieldSource;
    readonly max_steps: C5BudgetFieldSource;
    readonly max_scale_alpha: C5BudgetFieldSource;
    readonly max_step_ratio: C5BudgetFieldSource;
  };
  readonly cli_relaxed_keys: readonly C5BudgetKey[];
  readonly violations: readonly C5BudgetViolation[];
}

export interface C6CaseRecord {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface C6SuiteOutcome {
  readonly ran: boolean;
  readonly passed: boolean;
  readonly total: number;
  readonly passed_count: number;
  readonly failed_count: number;
  readonly exit_code: number | null;
  readonly audit_live_allocs: number | null;
  readonly compile_ms: number | null;
  readonly rt_cache_hit: boolean | null;
  readonly error: string | null;
  readonly cases: readonly C6CaseRecord[];
}

export interface C6TargetRunReport {
  readonly target_bits: 64 | 32;
  readonly passed: boolean;
  readonly sanitizers: readonly string[];
  readonly blueprint: C6SuiteOutcome | null;
  readonly holdout: C6SuiteOutcome | null;
  readonly parity_mismatches: readonly string[];
}

export type C6Bits32Status =
  | "passed"
  | "failed"
  | "skipped_no_toolchain"
  | "failed_no_toolchain"
  | "disabled"
  | "not_run";

export type C6SanitizeStatus =
  | "enabled"
  | "skipped_unsupported"
  | "failed_unsupported"
  | "disabled"
  | "not_run";

export interface C6C99Report {
  readonly ran: boolean;
  readonly passed: boolean;
  readonly skipped_reason: string | null;
  readonly bits32_mode: TriStateMode;
  readonly bits32_status: C6Bits32Status;
  readonly sanitize_mode: TriStateMode;
  readonly sanitize_status: C6SanitizeStatus;
  readonly sanitizers_applied: readonly string[];
  readonly bits64: C6TargetRunReport | null;
  readonly bits32: C6TargetRunReport | null;
}

export interface EnglishGateViolation {
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly snippet: string;
}

export interface EnglishGateReport {
  readonly mode: TriStateMode;
  readonly enforced: boolean;
  readonly passed: boolean;
  readonly tier: EffectiveMaturityTier;
  readonly checklist_tier: StdMaturityTier | "unlisted_std" | null;
  readonly header_tier: StdMaturityTier | null;
  readonly header_relax_ignored: boolean;
  readonly scanned_files: readonly string[];
  readonly total_hits: number;
  readonly violations: readonly EnglishGateViolation[];
}

export interface StdStepReport {
  readonly schema_version: 1;
  readonly timestamp: string;
  readonly compiler_commit: string;
  readonly cost_model_version: 1;
  readonly metric_source: "jrt_reference";
  readonly target_module: string;
  readonly stage: StdStage;
  readonly jn_sha256: string | null;
  readonly jni_sha256: string | null;
  readonly gate_passed: boolean;
  readonly gate_failures: readonly string[];
  readonly duration_ms: number;
  readonly c1_static: {
    readonly errors: number;
    readonly warnings: number;
    readonly gc_forbid_ok: boolean;
    readonly disallowed_effects: readonly string[];
    readonly safe_sites: number;
    readonly unsafe_sites: number;
    readonly diag_codes: readonly string[];
    readonly inferred_effects: readonly string[];
    readonly safe_site_list: readonly SafeSiteSummary[];
    readonly unsafe_site_list: readonly UnsafeSiteSummary[];
  };
  readonly c2_correctness: {
    readonly blueprint_total: number;
    readonly blueprint_passed: number;
    readonly blueprint_pass_rate: number;
    readonly holdout_ran: boolean;
    readonly holdout_total: number;
    readonly holdout_passed: number;
    readonly holdout_pass_rate: number | null;
    readonly overfit_gap: number | null;
    readonly unsupported_count: number;
    readonly tests: readonly TestCaseRecord[];
  };
  readonly c3_safety: {
    readonly leaks: number;
    readonly violations: number;
    readonly faults: number;
    readonly minor_events: number;
    readonly timeouts: number;
    readonly illtyped: number;
    readonly unrunnable: number;
  };
  readonly c4_revdeps: RevDepReport;
  readonly c5_profile: {
    readonly cost_model_version: 1;
    readonly metric_source: "jrt_reference";
    readonly scope: "targetInclusive";
    readonly has_extern_stubs: boolean;
    readonly extern_calls: number;
    readonly arena_static_stats: ArenaEmitterStats;
    readonly targetInclusive: ProfileCounterSet | null;
    readonly wholeTest: ProfileCounterSet | null;
    readonly scaling_groups: readonly ScalingGroupReport[];
    readonly perf_notes: readonly PerfTagCode[];
    readonly top_functions: readonly FnHotspotEntry[];
    readonly top_loops: readonly LoopHotspotEntry[];
    readonly per_test: readonly PerTestProfileEntry[];
  };
  readonly c5_budget: C5BudgetReport;
  readonly c6: C6C99Report;
  readonly english_gate: EnglishGateReport;
  readonly m3_static: {
    readonly jn_loc: number;
    readonly jni_decl_loc: number;
    readonly jn_ast_nodes: number;
    readonly jni_decl_ast_nodes: number;
    readonly impl_bloat_ratio: number | null;
  };
}
