// ============================================================================
// tools/std_test/types.ts —— std_test.ts 运行器核心类型与 StdStepReport Schema
//
// 依据：
//   - docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 (§2.1, §3.4-§3.5, §4, §5.1)
//   - docs/handoff/T-20261206-std-lightweight-runner.md（含第 0 步核对补充）
// ============================================================================

import type { ArenaEmitterStats } from "../../compiler/src/backend/js/arena_emit.ts";
import type { TestOutcome } from "../../compiler/src/backend/js/run.ts";
import type { SafeSiteSummary, UnsafeSiteSummary } from "../../compiler/src/check_file.ts";
import type { FnHotspotEntry, LoopHotspotEntry, ProfileCounterSet } from "../../compiler/runtime/profiler.ts";

export type StdStage = "coding" | "preflight" | "accepting";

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
  readonly reportOutPath: string | null;
  readonly allowEffects: readonly string[];
  readonly allowUnsafe: boolean;
  readonly runRevdeps: boolean;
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
  readonly m3_static: {
    readonly jn_loc: number;
    readonly jni_decl_loc: number;
    readonly jn_ast_nodes: number;
    readonly jni_decl_ast_nodes: number;
    readonly impl_bloat_ratio: number | null;
  };
}
