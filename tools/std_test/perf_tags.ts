// ============================================================================
// tools/std_test/perf_tags.ts —— jrt 抽象机观测参考异味标签（全部 9 项，纯记录零拦截）
//
// 依据：docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 §3.5
//       与第 0 步核对补充（答复确认项 2 / 4）
// ============================================================================

import type { FnSignatureSummary } from "../../compiler/src/check_file.ts";
import type { TestProfileReport } from "../../compiler/runtime/profiler.ts";
import type { PerfTagCode, ScalingGroupReport } from "./types.ts";

/**
 * 归一化 A2 topFunctions.fnKey 中的生成器唯一名后缀（如 `work~case` -> `work`、`Calc~m.add` -> `Calc.add`），
 * 与 FnSignatureSummary.name（源码声明名 / `Type.method`）精确对齐。
 */
export function normalizeProfileFnKey(fnKey: string): string {
  return fnKey.replace(/~[^.]+/g, "");
}

/** 针对单条测试的 targetInclusive 报告计算全部测试级 PERF_* 参考标签（纯记录，永不阻断退出码） */
export function evaluateTestPerfTags(
  rep: TestProfileReport | undefined,
  targetModKeySet: ReadonlySet<string>,
  pureViewFnMap: ReadonlyMap<string, boolean>,
): PerfTagCode[] {
  const out = new Set<PerfTagCode>();
  const target = rep?.targetInclusive ?? null;
  if (rep === undefined || target === null) return [];

  const { t1, t2 } = target;
  const md = t2.memoryDomain;

  if (t2.simVecReallocs >= 3 && t2.simVecCopiedElems >= 16) {
    out.add("PERF_VEC_REALLOC_CHURN");
  }
  if (t1.traffic.inLoopClones > 0) {
    out.add("PERF_CLONE_IN_LOOP");
  }
  if (t1.traffic.inLoopAggCopyFields >= 64) {
    out.add("PERF_AGG_COPY_IN_LOOP");
  }
  if (
    t1.safetyChecks.inLoopHandleGuards >= 16 ||
    t1.safetyChecks.inLoopArenaChecks >= 32
  ) {
    out.add("PERF_GUARD_IN_HOT_LOOP");
  }
  if (t1.totalSemanticAllocs > 0) {
    // 仅当本测试实际命中了目标模块函数（排除闭包占位名），且命中的全部目标函数均为纯标量/只读视图签名时触发
    const invokedTargetFns = rep.topFunctions.filter(
      (f) => targetModKeySet.has(f.modKey) && !f.fnKey.startsWith("closure@"),
    );
    if (
      invokedTargetFns.length > 0 &&
      invokedTargetFns.every((f) => pureViewFnMap.get(normalizeProfileFnKey(f.fnKey)) === true)
    ) {
      out.add("PERF_ALLOC_IN_PURE_VIEW");
    }
  }
  if (
    md.localityScore !== null &&
    md.localityScore < 0.35 &&
    t1.topology.l3SingleHopChases + t1.topology.l4DoubleHopHandleChases >= 32
  ) {
    out.add("PERF_LOW_LOCALITY_POINTER_CHASE");
  }
  if (
    md.spaceEfficiency !== null &&
    md.spaceEfficiency < 0.30 &&
    md.simPeakFootprintBytes >= 512
  ) {
    out.add("PERF_HIGH_DOMAIN_SPACE_OVERHEAD");
  }

  return [...out].sort();
}

export function buildPureViewFnMap(sigs: readonly FnSignatureSummary[]): ReadonlyMap<string, boolean> {
  const m = new Map<string, boolean>();
  for (const s of sigs) m.set(s.name, s.pureView);
  return m;
}

/** 结合单测级标签与规模探针组，汇总去重且按码点序稳定的完整 PERF_* 标签列表 */
export function mergeAllPerfTags(
  perTestTags: readonly (readonly PerfTagCode[])[],
  scalingGroups: readonly ScalingGroupReport[],
): PerfTagCode[] {
  const out = new Set<PerfTagCode>();
  for (const list of perTestTags) {
    for (const tag of list) out.add(tag);
  }
  for (const g of scalingGroups) {
    if (g.scale_class === "superlinear") out.add("PERF_SUPERLINEAR_STEPS");
    if (g.aborted_timeout) out.add("PERF_STEP_BUDGET_EXCEEDED");
  }
  return [...out].sort();
}
