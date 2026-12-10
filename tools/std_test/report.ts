// ============================================================================
// tools/std_test/report.ts —— 指标聚合、原子写盘、commit 读取与分阶段终端摘要渲染
// ============================================================================

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FnHotspotEntry, LoopHotspotEntry, ProfileCounterSet } from "../../compiler/runtime/profiler.ts";
import type { C5BudgetKey, StdStepReport } from "./types.ts";

function cmpCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sha256File(filePath: string | null): string | null {
  if (filePath === null || !existsSync(filePath)) return null;
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

/**
 * 读取所在目录的 git 短哈希；导出副本或无 `.git` 目录时严格回退 `"unknown"`
 * （检查目录自身 `.git` 文件/目录，防止临时目录误向上爬到父级仓库）。
 */
export function resolveCompilerCommit(repoRoot: string): string {
  if (!existsSync(join(repoRoot, ".git"))) return "unknown";
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 5_000,
    windowsHide: true,
  });
  if (r.status !== 0) return "unknown";
  const hash = (r.stdout ?? "").trim();
  return hash !== "" ? hash : "unknown";
}

/**
 * 多测试 ProfileCounterSet 聚合：
 * - 可加项（T1 全部计数、T2 步数/调用/循环/扩容）累加；
 * - 水位项（maxCallDepth / peakLiveSemanticRes / peakTempCells）取最大值；
 * - memoryDomain 取 simPeakFootprintBytes 最大的峰值快照（守住五分量加和恒等式），
 *   并将 localityScore 按累加后的 L1–L4 重算。
 */
export function aggregateCounterSets(sets: readonly ProfileCounterSet[]): ProfileCounterSet | null {
  if (sets.length === 0) return null;

  let totalSemanticAllocs = 0;
  let inLoopSemanticAllocs = 0;
  let heapBoxes = 0;
  let vecInstances = 0;
  let strBufs = 0;
  let slotBufs = 0;
  let stackBufs = 0;
  let stackSlots = 0;
  let arenaInstances = 0;
  let arenaChunks = 0;
  let arenaBytes = 0;
  let handleFreshSlots = 0;
  let handleReusedSlots = 0;
  let gcObjs = 0;

  let aggCopyInstances = 0;
  let aggCopyFields = 0;
  let inLoopAggCopyFields = 0;
  let explicitClones = 0;
  let inLoopClones = 0;
  let userDropHooks = 0;

  let handleGuardAcquires = 0;
  let inLoopHandleGuards = 0;
  let arenaRtChecks = 0;
  let inLoopArenaChecks = 0;
  let arenaDynamicElidedHits = 0;
  let fenceBorrows = 0;
  let gcKaGuards = 0;
  let gcKbGuards = 0;
  let boundsChecks = 0;

  let l1 = 0;
  let l2 = 0;
  let l3 = 0;
  let l4 = 0;

  let abstractSteps = 0;
  let inLoopAbstractSteps = 0;
  let totalCalls = 0;
  let closureCalls = 0;
  let maxCallDepth = 0;
  let totalLoopTrips = 0;
  let simVecReallocs = 0;
  let simVecCopiedElems = 0;
  let peakLiveSemanticRes = 0;
  let peakTempCells = 0;

  let peakMd = sets[0]!.t2.memoryDomain;

  for (const s of sets) {
    const { t1, t2 } = s;
    totalSemanticAllocs += t1.totalSemanticAllocs;
    inLoopSemanticAllocs += t1.inLoopSemanticAllocs;
    heapBoxes += t1.byDomain.heapBoxes;
    vecInstances += t1.byDomain.vecInstances;
    strBufs += t1.byDomain.strBufs;
    slotBufs += t1.byDomain.slotBufs;
    stackBufs += t1.byDomain.stackBufs;
    stackSlots += t1.byDomain.stackSlots;
    arenaInstances += t1.byDomain.arenaInstances;
    arenaChunks += t1.byDomain.arenaChunks;
    arenaBytes += t1.byDomain.arenaBytes;
    handleFreshSlots += t1.byDomain.handleFreshSlots;
    handleReusedSlots += t1.byDomain.handleReusedSlots;
    gcObjs += t1.byDomain.gcObjs;

    aggCopyInstances += t1.traffic.aggCopyInstances;
    aggCopyFields += t1.traffic.aggCopyFields;
    inLoopAggCopyFields += t1.traffic.inLoopAggCopyFields;
    explicitClones += t1.traffic.explicitClones;
    inLoopClones += t1.traffic.inLoopClones;
    userDropHooks += t1.traffic.userDropHooks;

    handleGuardAcquires += t1.safetyChecks.handleGuardAcquires;
    inLoopHandleGuards += t1.safetyChecks.inLoopHandleGuards;
    arenaRtChecks += t1.safetyChecks.arenaRtChecks;
    inLoopArenaChecks += t1.safetyChecks.inLoopArenaChecks;
    arenaDynamicElidedHits += t1.safetyChecks.arenaDynamicElidedHits;
    fenceBorrows += t1.safetyChecks.fenceBorrows;
    gcKaGuards += t1.safetyChecks.gcKaGuards;
    gcKbGuards += t1.safetyChecks.gcKbGuards;
    boundsChecks += t1.safetyChecks.boundsChecks;

    l1 += t1.topology.l1WindowOrSeqHits;
    l2 += t1.topology.l2ContigRandomJumps;
    l3 += t1.topology.l3SingleHopChases;
    l4 += t1.topology.l4DoubleHopHandleChases;

    abstractSteps += t2.abstractSteps;
    inLoopAbstractSteps += t2.inLoopAbstractSteps;
    totalCalls += t2.totalCalls;
    closureCalls += t2.closureCalls;
    if (t2.maxCallDepth > maxCallDepth) maxCallDepth = t2.maxCallDepth;
    totalLoopTrips += t2.totalLoopTrips;
    simVecReallocs += t2.simVecReallocs;
    simVecCopiedElems += t2.simVecCopiedElems;
    if (t2.peakLiveSemanticRes > peakLiveSemanticRes) peakLiveSemanticRes = t2.peakLiveSemanticRes;
    if (t2.peakTempCells > peakTempCells) peakTempCells = t2.peakTempCells;

    if (t2.memoryDomain.simPeakFootprintBytes > peakMd.simPeakFootprintBytes) {
      peakMd = t2.memoryDomain;
    }
  }

  const nMem = l1 + l2 + l3 + l4;
  const localityScore =
    nMem === 0 ? null : nMem / (1 * l1 + 3 * l2 + 8 * l3 + 12 * l4);

  return {
    t1: {
      totalSemanticAllocs,
      inLoopSemanticAllocs,
      byDomain: {
        heapBoxes,
        vecInstances,
        strBufs,
        slotBufs,
        stackBufs,
        stackSlots,
        arenaInstances,
        arenaChunks,
        arenaBytes,
        handleFreshSlots,
        handleReusedSlots,
        gcObjs,
      },
      traffic: {
        aggCopyInstances,
        aggCopyFields,
        inLoopAggCopyFields,
        explicitClones,
        inLoopClones,
        userDropHooks,
      },
      safetyChecks: {
        handleGuardAcquires,
        inLoopHandleGuards,
        arenaRtChecks,
        inLoopArenaChecks,
        arenaDynamicElidedHits,
        fenceBorrows,
        gcKaGuards,
        gcKbGuards,
        boundsChecks,
      },
      topology: {
        l1WindowOrSeqHits: l1,
        l2ContigRandomJumps: l2,
        l3SingleHopChases: l3,
        l4DoubleHopHandleChases: l4,
      },
    },
    t2: {
      abstractSteps,
      inLoopAbstractSteps,
      totalCalls,
      closureCalls,
      maxCallDepth,
      totalLoopTrips,
      simVecReallocs,
      simVecCopiedElems,
      peakLiveSemanticRes,
      peakTempCells,
      memoryDomain: {
        simPeakPayloadBytes: peakMd.simPeakPayloadBytes,
        simPeakLinkBytes: peakMd.simPeakLinkBytes,
        simPeakHeaderTaxBytes: peakMd.simPeakHeaderTaxBytes,
        simPeakSlackBytes: peakMd.simPeakSlackBytes,
        simPeakPaddingBytes: peakMd.simPeakPaddingBytes,
        simPeakFootprintBytes: peakMd.simPeakFootprintBytes,
        spaceEfficiency: peakMd.spaceEfficiency,
        localityScore,
      },
    },
  };
}

export function mergeTopFunctions(lists: readonly (readonly FnHotspotEntry[])[]): FnHotspotEntry[] {
  const acc = new Map<
    string,
    { fnKey: string; modKey: string; site: string; calls: number; selfSteps: number; inclusiveSteps: number }
  >();
  for (const list of lists) {
    for (const e of list) {
      const k = `${e.modKey}\u0000${e.fnKey}\u0000${e.site}`;
      const prev = acc.get(k);
      if (prev === undefined) {
        acc.set(k, { ...e });
      } else {
        prev.calls += e.calls;
        prev.selfSteps += e.selfSteps;
        prev.inclusiveSteps += e.inclusiveSteps;
      }
    }
  }
  return [...acc.values()].sort(
    (a, b) =>
      b.selfSteps - a.selfSteps ||
      b.inclusiveSteps - a.inclusiveSteps ||
      cmpCodePoint(a.fnKey, b.fnKey) ||
      cmpCodePoint(a.site, b.site) ||
      cmpCodePoint(a.modKey, b.modKey),
  );
}

export function mergeTopLoops(lists: readonly (readonly LoopHotspotEntry[])[]): LoopHotspotEntry[] {
  const acc = new Map<string, { site: string; entries: number; trips: number; steps: number }>();
  for (const list of lists) {
    for (const e of list) {
      const prev = acc.get(e.site);
      if (prev === undefined) {
        acc.set(e.site, { ...e });
      } else {
        prev.entries += e.entries;
        prev.trips += e.trips;
        prev.steps += e.steps;
      }
    }
  }
  return [...acc.values()].sort(
    (a, b) => b.steps - a.steps || b.trips - a.trips || cmpCodePoint(a.site, b.site),
  );
}

/** 原子写入单份独立 StdStepReport JSON（先写同目录临时文件再 renameSync，杜绝并发残缺） */
export function writeReportAtomic(outPath: string, report: StdStepReport): void {
  const dir = dirname(outPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmpPath = `${outPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 10)}`;
  writeFileSync(tmpPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  renameSync(tmpPath, outPath);
}

function formatBudgetRelaxNotice(report: StdStepReport): string | null {
  const keys = report.c5_budget.cli_relaxed_keys;
  if (keys.length === 0) return null;
  const details = keys.map((k: C5BudgetKey) => {
    const bpVal = report.c5_budget.blueprint_budget[k];
    const cliVal = report.c5_budget.cli_budget[k];
    return `${k}: 蓝图=${bpVal} -> CLI 覆盖放宽=${cliVal}`;
  });
  return `  ⚠ C5 预算覆盖提示（CLI 放宽了蓝图声明）：${details.join("；")}`;
}

/**
 * 按阶段渲染终端摘要：
 * - coding 阶段严守 Q3 / FC-3 / FC-12：仅输出黑盒相容精简摘要与脱敏蓝图级预算诊断，绝不泄露留出信息，也不混入规模探针结果；
 * - preflight / accepting 阶段输出完整 C1~C6 + C5 硬预算 + R-Std-7 英文门禁摘要，且对 bits32_status=skipped_no_toolchain
 *   与 CLI 预算放宽覆盖单独打印醒目提示行（核对补充 4 / 5）。
 */
export function formatTerminalSummary(report: StdStepReport): string {
  const lines: string[] = [];
  if (report.stage === "coding") {
    lines.push(
      `std_test [coding] ${report.target_module}：${report.gate_passed ? "通过" : "未通过"}（${report.duration_ms}ms）`,
    );
    lines.push(
      `  C1 静态：errors=${report.c1_static.errors}, warnings=${report.c1_static.warnings}, gc_forbid=${report.c1_static.gc_forbid_ok}, disallowed_effects=${report.c1_static.disallowed_effects.length}, unsafe_sites=${report.c1_static.unsafe_sites}`,
    );
    lines.push(
      `  C2 蓝图：${report.c2_correctness.blueprint_passed}/${report.c2_correctness.blueprint_total} 通过`,
    );
    lines.push(
      `  C3 安全：leaks=${report.c3_safety.leaks}, violations=${report.c3_safety.violations}, faults=${report.c3_safety.faults}, minor=${report.c3_safety.minor_events}`,
    );
    if (report.c5_budget.enforced) {
      lines.push(
        `  C5 硬预算：${report.c5_budget.passed ? "通过" : `未通过（${report.c5_budget.violations.length} 项超标）`}（source=${report.c5_budget.declared_source}）`,
      );
      const relax = formatBudgetRelaxNotice(report);
      if (relax !== null) lines.push(relax);
    }
    if (report.c6.ran) {
      lines.push(
        `  C6 C99：${report.c6.passed ? "通过" : "未通过"}（bits32=${report.c6.bits32_status}, sanitize=${report.c6.sanitize_status}）`,
      );
    }
    if (report.english_gate.enforced) {
      lines.push(
        `  R-Std-7 英文：${report.english_gate.passed ? "通过" : `未通过（${report.english_gate.total_hits} 处 CJK）`}`,
      );
    }
    if (!report.gate_passed) {
      for (const f of report.gate_failures) lines.push(`  ✘ ${f}`);
    }
    return lines.join("\n");
  }

  lines.push(
    `std_test [${report.stage}] ${report.target_module}：${report.gate_passed ? "PASS" : "FAIL"}（${report.duration_ms}ms，commit=${report.compiler_commit}）`,
  );
  lines.push(
    `  C1 静态：errors=${report.c1_static.errors}, warnings=${report.c1_static.warnings}, gc_forbid=${report.c1_static.gc_forbid_ok}, effects=[${report.c1_static.inferred_effects.join(",")}], disallowed=[${report.c1_static.disallowed_effects.join(",")}], safe=${report.c1_static.safe_sites}, unsafe=${report.c1_static.unsafe_sites}`,
  );
  const hoPart = report.c2_correctness.holdout_ran
    ? `，holdout=${report.c2_correctness.holdout_passed}/${report.c2_correctness.holdout_total}（overfit_gap=${report.c2_correctness.overfit_gap?.toFixed(3)}）`
    : "";
  lines.push(
    `  C2 正确性：blueprint=${report.c2_correctness.blueprint_passed}/${report.c2_correctness.blueprint_total}${hoPart}`,
  );
  lines.push(
    `  C3 安全：leaks=${report.c3_safety.leaks}, violations=${report.c3_safety.violations}, faults=${report.c3_safety.faults}, minor=${report.c3_safety.minor_events}, timeouts=${report.c3_safety.timeouts}`,
  );
  lines.push(
    `  C4 反向依赖：${report.c4_revdeps.ran ? `checked=${report.c4_revdeps.checked}, passed=${report.c4_revdeps.passed}, failed=${report.c4_revdeps.failed}` : "skipped"}`,
  );
  const ti = report.c5_profile.targetInclusive;
  const sp = ti?.t2.memoryDomain.spaceEfficiency;
  const loc = ti?.t2.memoryDomain.localityScore;
  const c5ModeTag = report.c5_budget.enforced
    ? `硬预算已启用=${report.c5_budget.passed ? "PASS" : "FAIL"}，source=${report.c5_budget.declared_source}`
    : "纯记录零拦截";
  lines.push(
    `  C5 jrt参考计数（jrt_reference，costModelVersion=1，${c5ModeTag}）：steps=${ti?.t2.abstractSteps ?? 0}, allocs=${ti?.t1.totalSemanticAllocs ?? 0}, space=${sp == null ? "n/a" : sp.toFixed(3)}, locality=${loc == null ? "n/a" : loc.toFixed(3)}, scaling=${report.c5_profile.scaling_groups.length} 组, perf_notes=[${report.c5_profile.perf_notes.join(",")}]`,
  );
  const relaxNotice = formatBudgetRelaxNotice(report);
  if (relaxNotice !== null) lines.push(relaxNotice);

  // C6 原生 C99 双字长摘要（核对补充 4：bits32_status=skipped_no_toolchain 单独打一行醒目提示）
  if (report.c6.ran) {
    const b64 = report.c6.bits64;
    const b64Text = b64 === null
      ? "n/a"
      : `${b64.passed ? "PASS" : "FAIL"}(bp=${b64.blueprint?.passed_count ?? 0}/${b64.blueprint?.total ?? 0},live=${b64.blueprint?.audit_live_allocs ?? "n/a"}${b64.holdout !== null ? `,ho=${b64.holdout.passed_count}/${b64.holdout.total}` : ""})`;
    const b32Text = report.c6.bits32 !== null
      ? `${report.c6.bits32.passed ? "PASS" : "FAIL"}(bp=${report.c6.bits32.blueprint?.passed_count ?? 0}/${report.c6.bits32.blueprint?.total ?? 0})`
      : report.c6.bits32_status;
    lines.push(
      `  C6 C99原生：${report.c6.passed ? "PASS" : "FAIL"}，64-bit=${b64Text}，32-bit=${b32Text}，sanitize=${report.c6.sanitize_status}${report.c6.sanitizers_applied.length > 0 ? `[${report.c6.sanitizers_applied.join(",")}]` : ""}`,
    );
    if (report.c6.bits32_status === "skipped_no_toolchain") {
      lines.push(
        "  ⚠ C6 32-bit 跳过（skipped_no_toolchain）：当前宿主无 32 位原生工具链；按 R-Std-6 升 Production 前须在具备 32 位工具链的宿主上以 --c99-bits32 on 复验",
      );
    }
  } else {
    lines.push(
      `  C6 C99原生：未运行（${report.c6.skipped_reason ?? "skipped"}，bits32=${report.c6.bits32_status}，sanitize=${report.c6.sanitize_status}）`,
    );
  }

  // R-Std-7 全英文零 CJK 门禁摘要
  const eg = report.english_gate;
  const relaxTag = eg.header_relax_ignored ? "，已拦截头部放宽" : "";
  lines.push(
    `  R-Std-7 英文：${eg.enforced ? (eg.passed ? "PASS" : "FAIL") : "INFO"}（mode=${eg.mode}, tier=${eg.tier}${relaxTag}, hits=${eg.total_hits}）`,
  );

  if (!report.gate_passed) {
    for (const f of report.gate_failures) lines.push(`  ✘ ${f}`);
  }
  return lines.join("\n");
}
