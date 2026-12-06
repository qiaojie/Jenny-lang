// ============================================================================
// tools/std_test/ols.ts —— @N= 规模探针命名解析与双对数 OLS 渐近阶拟合器（方案 §3.4）
// ============================================================================

import type { TestOutcome } from "../../compiler/src/backend/js/run.ts";
import type { ScaleClass, ScalingGroupReport, ScalingPointReport } from "./types.ts";

export interface ParsedScaleTestName {
  readonly group: string;
  readonly n: number;
}

export interface ScalePointInput {
  readonly n: number;
  readonly kind: TestOutcome["kind"];
  readonly detail: string;
  readonly aborted_timeout: boolean;
  readonly abstract_steps: number | null;
  readonly total_semantic_allocs: number | null;
}

const SCALE_NAME_RE = /^(.+)@N=([1-9][0-9]*)$/;

/** 严格解析 `test "<group>@N=<正整数>"` 命名约定；不匹配返回 null */
export function parseScaleTestName(name: string): ParsedScaleTestName | null {
  const m = SCALE_NAME_RE.exec(name.trim());
  if (m === null) return null;
  const group = m[1]!.trim();
  if (group === "") return null;
  const n = Number(m[2]!);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return { group, n };
}

interface LogLogOls {
  readonly slope: number;
  readonly r2: number;
}

function logLogOls(xs: readonly number[], ys: readonly number[]): LogLogOls | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const lxs: number[] = [];
  const lys: number[] = [];
  for (let i = 0; i < xs.length; i += 1) {
    const x = xs[i]!;
    const y = ys[i]!;
    if (!(x > 0) || !(y > 0)) return null;
    lxs.push(Math.log(x));
    lys.push(Math.log(y));
  }
  const k = lxs.length;
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < k; i += 1) {
    meanX += lxs[i]!;
    meanY += lys[i]!;
  }
  meanX /= k;
  meanY /= k;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < k; i += 1) {
    const dx = lxs[i]! - meanX;
    const dy = lys[i]! - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (!(sxx > 0)) return null;
  if (syy === 0) return { slope: 0, r2: 1 };
  const slope = sxy / sxx;
  let ssRes = 0;
  for (let i = 0; i < k; i += 1) {
    const pred = meanY + slope * (lxs[i]! - meanX);
    const err = lys[i]! - pred;
    ssRes += err * err;
  }
  const rawR2 = 1 - ssRes / syy;
  const r2 = Math.max(0, Math.min(1, rawR2));
  if (!Number.isFinite(slope) || !Number.isFinite(r2)) return null;
  return { slope, r2 };
}

function classifySlope(alpha: number, r2: number, allConstOrLe16: boolean): ScaleClass {
  if (allConstOrLe16) return "sublinear_or_const";
  if (r2 < 0.90) return "unclassified";
  if (alpha <= 0.35) return "sublinear_or_const";
  if (alpha < 0.80) return "unclassified";
  if (alpha <= 1.35) return "linear_or_nlogn";
  if (alpha < 1.75) return "unclassified";
  return "superlinear";
}

function roundMetric(v: number): number {
  return Math.round(v * 1_000_000) / 1_000_000;
}

/**
 * 对同一 `<group>` 的 `@N=` 规模点执行双对数 OLS 回归与完整 6 档无空洞分类（方案 §3.4 / FC-B-8）。
 * 非 pass 规模点（timeout、fail、violation 等）逐点记录但不计入有效拟合点。
 */
export function fitScalingGroup(
  group: string,
  rawPoints: readonly ScalePointInput[],
): ScalingGroupReport {
  const sorted = [...rawPoints].sort((a, b) => a.n - b.n);
  const pointResults: ScalingPointReport[] = sorted.map((p) => ({
    n: p.n,
    kind: p.kind,
    detail: p.detail,
    aborted_timeout: p.aborted_timeout,
    abstract_steps: p.abstract_steps,
    total_semantic_allocs: p.total_semantic_allocs,
  }));
  const abortedTimeout = sorted.some((p) => p.aborted_timeout);
  const points = sorted.map((p) => p.n);

  // 仅收集通过且有有效 targetInclusive 步数的规模点；若存在重复 N，按不同 N 数量判别（须 >= 3 个互异 N）
  const valid = sorted.filter(
    (p): p is ScalePointInput & { readonly abstract_steps: number } =>
      p.kind === "pass" && p.abstract_steps !== null && Number.isFinite(p.abstract_steps),
  );
  const distinctNs = new Set(valid.map((p) => p.n));
  const hasDuplicateN = distinctNs.size < valid.length;

  let betaAlloc: number | null = null;
  if (valid.length >= 3 && distinctNs.size >= 3 && !hasDuplicateN) {
    const allocs = valid.map((p) => p.total_semantic_allocs ?? 0);
    if (allocs.every((a) => a === 0)) {
      betaAlloc = 0;
    } else if (allocs.every((a) => a > 0)) {
      const allocFit = logLogOls(
        valid.map((p) => p.n),
        allocs,
      );
      betaAlloc = allocFit !== null ? roundMetric(allocFit.slope) : null;
    }
  }

  if (valid.length < 3 || distinctNs.size < 3 || hasDuplicateN) {
    return {
      group,
      points,
      alpha_step: null,
      r2_step: null,
      beta_alloc: betaAlloc,
      scale_class: "unclassified",
      aborted_timeout: abortedTimeout,
      point_results: pointResults,
    };
  }

  const allLe16 = valid.every((p) => p.abstract_steps <= 16);
  const firstSteps = valid[0]!.abstract_steps;
  const allEqual = valid.every((p) => p.abstract_steps === firstSteps);
  if (allLe16 || allEqual) {
    return {
      group,
      points,
      alpha_step: 0,
      r2_step: 1,
      beta_alloc: betaAlloc,
      scale_class: "sublinear_or_const",
      aborted_timeout: abortedTimeout,
      point_results: pointResults,
    };
  }

  const fit = logLogOls(
    valid.map((p) => p.n),
    valid.map((p) => p.abstract_steps),
  );
  if (fit === null) {
    return {
      group,
      points,
      alpha_step: null,
      r2_step: null,
      beta_alloc: betaAlloc,
      scale_class: "unclassified",
      aborted_timeout: abortedTimeout,
      point_results: pointResults,
    };
  }

  const scaleClass = classifySlope(fit.slope, fit.r2, false);
  return {
    group,
    points,
    alpha_step: roundMetric(fit.slope),
    r2_step: roundMetric(fit.r2),
    beta_alloc: betaAlloc,
    scale_class: scaleClass,
    aborted_timeout: abortedTimeout,
    point_results: pointResults,
  };
}
