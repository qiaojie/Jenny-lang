// ============================================================================
// tools/std_test/runner.ts —— 标准库正式版硬门禁与观测流水线（C1~C6 + R-Std-7）
//
// 依据：
//   - docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 (§2.1, §3.4-§3.5, §4)
//   - docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md §3.4（Std-Found-3）
//   - docs/rules/std_production_bar.md（R-Std-3 / R-Std-6 / R-Std-7）
// ============================================================================

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ArenaEmitterStats } from "../../compiler/src/backend/js/arena_emit.ts";
import type { GenInput } from "../../compiler/src/backend/js/gen.ts";
import { load, parseSource, runOne, type Loaded, type TestOutcome } from "../../compiler/src/backend/js/run.ts";
import { inspectModuleStaticSummary, loadFile } from "../../compiler/src/check_file.ts";
import { isBlueprintFence } from "../../compiler/src/frontend/fence_extractor.ts";
import { segBlueprints } from "../../compiler/src/frontend/module_scope.ts";
import { collectRunFiles, RUN_NOT_PASS } from "../../compiler/src/jenny_cli.ts";
import type { LoadedPackage } from "../../compiler/src/module/package.ts";
import { blocksSema, checkModuleReport, isWarningCode } from "../../compiler/src/sema/check.ts";
import type { ProfileCounterSet } from "../../compiler/runtime/profiler.ts";
import { evaluateC5Budget, loadBlueprintHeaderMeta } from "./budget.ts";
import { runC6C99Gate } from "./c99_gate.ts";
import { DEFAULT_SCALE_TIME_LIMIT_MS, STD_TEST_REPO_ROOT } from "./cli.ts";
import { evaluateEnglishGate } from "./english_gate.ts";
import { fitScalingGroup, parseScaleTestName, type ScalePointInput } from "./ols.ts";
import { buildPureViewFnMap, evaluateTestPerfTags, mergeAllPerfTags } from "./perf_tags.ts";
import {
  aggregateCounterSets,
  mergeTopFunctions,
  mergeTopLoops,
  resolveCompilerCommit,
  sha256File,
} from "./report.ts";
import { runRevDeps } from "./revdeps.ts";
import type {
  PerfTagCode,
  PerTestProfileEntry,
  RevDepReport,
  ScalingGroupReport,
  StdStepReport,
  StdTestCliOptions,
  TestCaseRecord,
} from "./types.ts";

const DEFAULT_FUNC_BUDGET = 1_000_000;

const ZERO_ARENA_STATS: ArenaEmitterStats = {
  totalChecks: 0,
  elidedDomainChecks: 0,
  elidedBorrowEntries: 0,
  siteCollisions: 0,
};

function cmpCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 从 gen.ts 发射的 `site`（`<file>:<line>:<col>`）提取规范化绝对文件路径 */
export function extractSiteFile(site: string): string {
  const m = /^(.*):(\d+):(\d+)$/.exec(site);
  return m !== null ? resolve(m[1]!) : "";
}

function dedupeResolvedFiles(files: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const abs = resolve(f);
    if (seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
  }
  return out;
}

function parseFilesToInputs(files: readonly string[]): {
  readonly inputs: GenInput[];
  readonly parseErrors: string[];
} {
  const inputs: GenInput[] = [];
  const parseErrors: string[] = [];
  for (const f of files) {
    const abs = resolve(f);
    const p = parseSource(readFileSync(abs, "utf8"), abs);
    inputs.push(...p.inputs);
    parseErrors.push(...p.parseErrors);
  }
  return { inputs, parseErrors };
}

function resolveTargetModKeys(ld: Loaded, targetPaths: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const p of targetPaths) {
    const mk = ld.fileModKeys[resolve(p)];
    if (mk !== undefined) keys.add(mk);
  }
  return [...keys];
}

/**
 * 外部探针（--holdout / --scale-probe）装载装配：
 * ① inputs 取探针文件并上 collectRunFiles(target).files（以及探针自身可达依赖），按 resolve 去重；
 * ② 若探针位于独立清单包内用探针包，否则（如 /tmp 或 benchmarks/std_probes/ 无清单探针）复用目标模块包；
 * ③ 后续仅执行并统计 ld.tests 中 site 属于探针文件的用例，绝不混入目标蓝图测试。
 */
function assembleProbeInputs(
  probePath: string,
  targetFiles: readonly string[],
  targetPkg: LoadedPackage | null,
): {
  readonly probeAbs: string;
  readonly files: readonly string[];
  readonly pkg: LoadedPackage | null;
} {
  const probeAbs = resolve(probePath);
  const probeCollected = collectRunFiles(probeAbs);
  const files = dedupeResolvedFiles([probeAbs, ...probeCollected.files, ...targetFiles]);
  const pkg =
    probeCollected.pkg !== null && !probeCollected.pkg.isManifestLess
      ? probeCollected.pkg
      : targetPkg;
  return { probeAbs, files, pkg };
}

/** 对留出探针执行静态检查（拦截 E0106 等静态错误，避免绕过 check 直接进 jrt 误报运行期违例） */
function checkHoldoutStatic(
  holdoutAbs: string,
  pkg: LoadedPackage | null,
): readonly string[] {
  const loadedHo = loadFile(holdoutAbs, false);
  const errors: string[] = [];
  if (loadedHo.fenceDiags.length > 0) {
    errors.push(loadedHo.fenceDiags[0]!.message);
    return errors;
  }
  for (const s of loadedHo.segs) {
    const blocking = s.diagnostics.find((d) => blocksSema(d.code));
    if (blocking !== undefined) {
      errors.push(`[${blocking.code}] ${blocking.message}`);
      return errors;
    }
  }
  const segInputs = loadedHo.segs.map((s) => ({ fenceKind: s.segment.fenceKind, ast: s.ast }));
  const localBps = loadedHo.segs.flatMap((s) => (isBlueprintFence(s.segment.fenceKind) ? [s.ast] : []));
  const stem = holdoutAbs.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");
  for (const s of loadedHo.segs) {
    const bps = segBlueprints(holdoutAbs, segInputs, s.ast, localBps);
    const rep = checkModuleReport(s.ast, bps, stem, pkg, false, { gcPolicy: "forbid" });
    for (const d of rep.diagnostics) {
      if (!isWarningCode(d.code)) {
        errors.push(`[${d.code}] ${d.message}`);
      }
    }
  }
  return errors;
}

function runFilteredTestsWithTimeoutReload(
  makeLoaded: () => Loaded,
  allowedSiteFiles: ReadonlySet<string>,
  targetPaths: readonly string[],
  withTargetModKeys: boolean,
): {
  readonly ld: Loaded;
  readonly targetModKeys: readonly string[];
  readonly outcomes: readonly TestOutcome[];
} {
  let ld = makeLoaded();
  const initialLd = ld;
  let targetModKeys = withTargetModKeys ? resolveTargetModKeys(ld, targetPaths) : [];
  const indices: number[] = [];
  for (let i = 0; i < ld.tests.length; i += 1) {
    const t = ld.tests[i]!;
    if (allowedSiteFiles.has(extractSiteFile(t.site))) indices.push(i);
  }
  const outcomes: TestOutcome[] = [];
  for (let pos = 0; pos < indices.length; pos += 1) {
    // 逐用例隔离 jrt 计步预算与运行时状态，杜绝多用例共享单份 100 万步预算产生与顺序相关的超时
    if (pos > 0) {
      ld = makeLoaded();
      targetModKeys = withTargetModKeys ? resolveTargetModKeys(ld, targetPaths) : [];
    }
    const idx = indices[pos]!;
    const t = ld.tests[idx]!;
    const o = runOne(ld, t.name, t.fn, targetModKeys.length > 0 ? targetModKeys : undefined);
    outcomes.push(o);
  }
  return { ld: initialLd, targetModKeys, outcomes };
}

/** 执行完整单进程正式版硬门禁流水线并产出 StdStepReport */
export function runStdTestPipeline(opts: StdTestCliOptions): StdStepReport {
  const t0 = Date.now();
  const gateFailures: string[] = [];

  const targetPaths: string[] = [];
  if (opts.targetJniPath !== null) targetPaths.push(resolve(opts.targetJniPath));
  if (opts.targetJnPath !== null) targetPaths.push(resolve(opts.targetJnPath));
  const targetFileSet = new Set<string>(targetPaths);

  // ---- Step 0: 蓝图头部元数据解析与 R-Std-7 全英文零 CJK 静态门禁 ----
  const blueprintMeta = loadBlueprintHeaderMeta(opts.targetJniPath);
  const englishGate = evaluateEnglishGate({
    mode: opts.englishOnlyMode,
    normalizedModule: opts.targetModule,
    headerTier: blueprintMeta.tier,
    targetFiles: targetPaths,
    repoRoot: STD_TEST_REPO_ROOT,
  });
  if (!englishGate.passed) {
    const first = englishGate.violations[0];
    gateFailures.push(
      `R-Std-7 英文门禁失败：检出 ${englishGate.total_hits} 处 CJK/全角字符` +
        (first !== undefined ? `（首处 ${first.file}:${first.line}:${first.col} "${first.snippet}"）` : ""),
    );
  }

  // ---- Step 1: C1 静态契约与域洁净度（硬门禁） ----
  const staticSum = inspectModuleStaticSummary(opts.primaryCheckPath, {
    allowVnext: false,
    gcOpts: { gcPolicy: "forbid" },
    allowedEffects: opts.allowEffects,
  });

  if (staticSum.errors > 0) {
    const errCodes = [...new Set(staticSum.diagCodes.filter((c) => !c.startsWith("W")))].slice(0, 8);
    gateFailures.push(
      `C1 静态检查存在 ${staticSum.errors} 个错误${errCodes.length > 0 ? `（${errCodes.join(", ")}）` : ""}`,
    );
  }
  if (!staticSum.gcForbidOk) {
    gateFailures.push("C1 违反 --gc-policy=forbid 策略（存在 E0520）");
  }
  if (staticSum.disallowedEffects.length > 0) {
    gateFailures.push(
      `C1 检出禁止的宿主/非安全能力效果：${staticSum.disallowedEffects.join(", ")}`,
    );
  }
  if (!opts.allowUnsafe && staticSum.unsafeSites.length > 0) {
    gateFailures.push(
      `C1 检出 ${staticSum.unsafeSites.length} 处 @unsafe 位点（unsafe_sites > 0）`,
    );
  }
  if (opts.stage === "accepting" && staticSum.warnings > 0) {
    const warnCodes = [...new Set(staticSum.diagCodes.filter((c) => c.startsWith("W")))].slice(0, 8);
    gateFailures.push(
      `C1 accepting 阶段要求零警告，实得 ${staticSum.warnings} 条警告${warnCodes.length > 0 ? `（${warnCodes.join(", ")}）` : ""}`,
    );
  }

  const pureViewFnMap = buildPureViewFnMap(staticSum.fnSignatures);

  // 收集目标运行装载清单（复用 jenny_cli.ts 唯一入口）
  const runEntryPath = opts.targetJniPath ?? opts.primaryCheckPath;
  const { files: targetCollectedFiles, pkg: targetPkg } = collectRunFiles(runEntryPath);
  const targetRunFiles = dedupeResolvedFiles(targetCollectedFiles);

  // ---- Step 2: C2 + C3 + C5 蓝图测试 + 旁路计数 ----
  const testRecords: TestCaseRecord[] = [];
  let blueprintTotal = 0;
  let blueprintPassed = 0;
  let holdoutRan = false;
  let holdoutTotal = 0;
  let holdoutPassed = 0;
  let unsupportedCount = 0;

  let leaks = 0;
  let violations = 0;
  let faults = 0;
  let minorEvents = 0;
  let timeouts = 0;
  let blueprintTimeouts = 0;
  let holdoutTimeouts = 0;
  let illtyped = 0;
  let unrunnable = 0;

  let arenaStats: ArenaEmitterStats = ZERO_ARENA_STATS;
  const perTestEntries: PerTestProfileEntry[] = [];
  const targetCounterSets: ProfileCounterSet[] = [];
  const wholeCounterSets: ProfileCounterSet[] = [];
  const perTestTags: PerfTagCode[][] = [];
  const allTopFns = [];
  const allTopLoops = [];
  let totalExternCalls = 0;

  const tallySafety = (o: TestOutcome, source: "blueprint" | "holdout"): void => {
    if (o.kind === "leak") leaks += 1;
    else if (o.kind === "violation") violations += 1;
    else if (o.kind === "fault") faults += 1;
    else if (o.kind === "timeout") {
      timeouts += 1;
      if (source === "blueprint") blueprintTimeouts += 1;
      else holdoutTimeouts += 1;
    } else if (o.kind === "illtyped") illtyped += 1;
    else if (o.kind === "unrunnable") unrunnable += 1;
    if (o.minor !== undefined && o.minor > 0) minorEvents += o.minor;
  };

  if (staticSum.errors === 0) {
    const parsedTarget = parseFilesToInputs(targetRunFiles);
    if (parsedTarget.parseErrors.length > 0) {
      gateFailures.push(`C2 蓝图解析失败：${parsedTarget.parseErrors[0]}`);
    } else {
      const makeBlueprintLoaded = (): Loaded =>
        load(
          parsedTarget.inputs,
          DEFAULT_FUNC_BUDGET,
          targetPkg,
          { strict: true, gcPolicy: "forbid", profile: true },
          { elideArenaChecks: true, emitProfileHooks: true, testEntryFiles: targetFileSet },
        );
      const bpRun = runFilteredTestsWithTimeoutReload(
        makeBlueprintLoaded,
        targetFileSet,
        targetPaths,
        true,
      );
      arenaStats = bpRun.ld.arenaStats;
      unsupportedCount += bpRun.ld.unsupported.length;
      if (bpRun.ld.unsupported.length > 0) {
        gateFailures.push(`C2 存在 ${bpRun.ld.unsupported.length} 个不可执行声明`);
      }
      const targetModKeySet = new Set<string>(bpRun.targetModKeys);
      blueprintTotal = bpRun.outcomes.length;
      for (const o of bpRun.outcomes) {
        const isPass = !RUN_NOT_PASS.includes(o.kind) && (o.minor ?? 0) === 0;
        if (isPass) blueprintPassed += 1;
        tallySafety(o, "blueprint");
        testRecords.push({
          source: "blueprint",
          name: o.name,
          kind: o.kind,
          detail: o.detail,
          ...(o.fault !== undefined ? { fault: o.fault } : {}),
          ...(o.minor !== undefined ? { minor: o.minor } : {}),
        });
        if (!isPass) {
          gateFailures.push(
            `C2 蓝图测试 "${o.name}" 未通过（${o.kind}${o.detail !== "" ? `: ${o.detail}` : ""}${o.minor !== undefined ? `, minor=${o.minor}` : ""}）`,
          );
        }
        if (o.profile !== undefined) {
          const rep = o.profile;
          totalExternCalls += rep.externCalls;
          wholeCounterSets.push(rep.wholeTest);
          if (rep.targetInclusive !== null) targetCounterSets.push(rep.targetInclusive);
          const tags = evaluateTestPerfTags(rep, targetModKeySet, pureViewFnMap);
          perTestTags.push(tags);
          allTopFns.push(rep.topFunctions);
          allTopLoops.push(rep.topLoops);
          perTestEntries.push({
            name: o.name,
            kind: o.kind,
            aborted: rep.aborted,
            extern_calls: rep.externCalls,
            has_extern_stubs: rep.hasExternStubs,
            raw_jrt_budget_steps: rep.rawJrtBudgetSteps,
            targetInclusive: rep.targetInclusive,
            wholeTest: rep.wholeTest,
            top_functions: rep.topFunctions,
            top_loops: rep.topLoops,
            perf_notes: tags,
          });
        }
      }
    }

    // ---- Step 3a: 验收留出对抗探针（仅 accepting 阶段，硬门禁；先跑静态 check 再进 jrt） ----
    if (opts.stage === "accepting" && opts.holdoutPath !== null) {
      holdoutRan = true;
      const assembled = assembleProbeInputs(opts.holdoutPath, targetRunFiles, targetPkg);
      const holdoutStaticErrors = checkHoldoutStatic(assembled.probeAbs, assembled.pkg);
      if (holdoutStaticErrors.length > 0) {
        gateFailures.push(
          `C2 留出探针静态检查失败（${holdoutStaticErrors.length} 错误）：${holdoutStaticErrors[0]}`,
        );
      } else {
        const parsedHoldout = parseFilesToInputs(assembled.files);
        if (parsedHoldout.parseErrors.length > 0) {
          gateFailures.push(`C2 留出探针解析失败：${parsedHoldout.parseErrors[0]}`);
        } else {
          const holdoutFileSet = new Set<string>([assembled.probeAbs]);
          const makeHoldoutLoaded = (): Loaded =>
            load(
              parsedHoldout.inputs,
              DEFAULT_FUNC_BUDGET,
              assembled.pkg,
              { strict: true, gcPolicy: "forbid" },
              { elideArenaChecks: true, testEntryFiles: holdoutFileSet },
            );
          const hoRun = runFilteredTestsWithTimeoutReload(
            makeHoldoutLoaded,
            holdoutFileSet,
            targetPaths,
            false,
          );
          unsupportedCount += hoRun.ld.unsupported.length;
          if (hoRun.ld.unsupported.length > 0) {
            gateFailures.push(`C2 留出探针存在 ${hoRun.ld.unsupported.length} 个不可执行声明`);
          }
          holdoutTotal = hoRun.outcomes.length;
          if (holdoutTotal === 0) {
            gateFailures.push("C2 留出探针文件未包含任何可执行测试");
          }
          for (const o of hoRun.outcomes) {
            const isPass = !RUN_NOT_PASS.includes(o.kind) && (o.minor ?? 0) === 0;
            if (isPass) holdoutPassed += 1;
            tallySafety(o, "holdout");
            testRecords.push({
              source: "holdout",
              name: o.name,
              kind: o.kind,
              detail: o.detail,
              ...(o.fault !== undefined ? { fault: o.fault } : {}),
              ...(o.minor !== undefined ? { minor: o.minor } : {}),
            });
            if (!isPass) {
              gateFailures.push(
                `C2 留出探针 "${o.name}" 未通过（${o.kind}${o.detail !== "" ? `: ${o.detail}` : ""}）`,
              );
            }
          }
        }
      }
    }
  }

  // ---- Step 3b: 专用 @N= 规模探针（逐规模点独立 load()；未声明硬预算时纯记录零拦截） ----
  const scalingGroups: ScalingGroupReport[] = [];
  if (staticSum.errors === 0 && opts.scaleProbePath !== null) {
    const assembled = assembleProbeInputs(opts.scaleProbePath, targetRunFiles, targetPkg);
    const parsedScale = parseFilesToInputs(assembled.files);
    if (parsedScale.parseErrors.length === 0) {
      const scaleFileSet = new Set<string>([assembled.probeAbs]);
      const probeCatalog = load(
        parsedScale.inputs,
        opts.scaleBudget,
        assembled.pkg,
        { strict: true, gcPolicy: "forbid", profile: true },
        { elideArenaChecks: true, emitProfileHooks: true, testEntryFiles: scaleFileSet },
      );
      const scaleSpecs: Array<{ readonly index: number; readonly group: string; readonly n: number; readonly name: string }> = [];
      for (let i = 0; i < probeCatalog.tests.length; i += 1) {
        const t = probeCatalog.tests[i]!;
        if (!scaleFileSet.has(extractSiteFile(t.site))) continue;
        const parsedName = parseScaleTestName(t.name);
        if (parsedName === null) continue;
        scaleSpecs.push({ index: i, group: parsedName.group, n: parsedName.n, name: t.name });
      }

      // 按 (group, n 升序) 排序，确保同组较小 N 优先运行，命中超时后可对更大 N 组内早停（修复 D459）
      scaleSpecs.sort((a, b) => {
        const g = cmpCodePoint(a.group, b.group);
        return g !== 0 ? g : a.n - b.n;
      });

      const scaleTimeLimitMs = opts.scaleTimeLimitMs ?? DEFAULT_SCALE_TIME_LIMIT_MS;
      const scaleStartMs = Date.now();
      const timedOutGroups = new Set<string>();
      const grouped = new Map<string, ScalePointInput[]>();
      for (const spec of scaleSpecs) {
        let pt: ScalePointInput;
        if (timedOutGroups.has(spec.group)) {
          pt = {
            n: spec.n,
            kind: "timeout",
            detail: "组内早停：同组较小规模点已超时",
            aborted_timeout: true,
            abstract_steps: null,
            total_semantic_allocs: null,
          };
        } else if (scaleTimeLimitMs > 0 && Date.now() - scaleStartMs >= scaleTimeLimitMs) {
          timedOutGroups.add(spec.group);
          pt = {
            n: spec.n,
            kind: "timeout",
            detail: `超出规模探针墙钟上限（${Math.round(scaleTimeLimitMs / 1000)}s）`,
            aborted_timeout: true,
            abstract_steps: null,
            total_semantic_allocs: null,
          };
        } else {
          const freshLd = load(
            parsedScale.inputs,
            opts.scaleBudget,
            assembled.pkg,
            { strict: true, gcPolicy: "forbid", profile: true },
            { elideArenaChecks: true, emitProfileHooks: true, testEntryFiles: scaleFileSet },
          );
          const tModKeys = resolveTargetModKeys(freshLd, targetPaths);
          const testEntry = freshLd.tests[spec.index]!;
          const o = runOne(freshLd, testEntry.name, testEntry.fn, tModKeys.length > 0 ? tModKeys : undefined);
          const ti = o.profile?.targetInclusive ?? null;
          const isTimeout = o.kind === "timeout";
          if (isTimeout) timedOutGroups.add(spec.group);
          pt = {
            n: spec.n,
            kind: o.kind,
            detail: o.detail,
            aborted_timeout: isTimeout,
            abstract_steps: o.kind === "pass" && ti !== null ? ti.t2.abstractSteps : null,
            total_semantic_allocs: o.kind === "pass" && ti !== null ? ti.t1.totalSemanticAllocs : null,
          };
        }
        const arr = grouped.get(spec.group) ?? [];
        arr.push(pt);
        grouped.set(spec.group, arr);
      }

      for (const groupName of [...grouped.keys()].sort(cmpCodePoint)) {
        scalingGroups.push(fitScalingGroup(groupName, grouped.get(groupName)!));
      }
    }
  }

  // ---- Step 3c: C5 可声明硬预算守卫（落实 R-Std-3；未声明时严格零拦截向后兼容） ----
  const c5Budget = evaluateC5Budget({
    stage: opts.stage,
    staticErrors: staticSum.errors,
    blueprintMeta,
    cliBudget: opts.cliBudget,
    blueprintTests: testRecords,
    perTestEntries,
    scalingGroups,
  });
  if (!c5Budget.passed) {
    for (const v of c5Budget.violations) {
      gateFailures.push(v.message);
    }
  }

  // ---- Step 4: C4 包内反向依赖增量联调（preflight / accepting 必跑，硬门禁） ----
  let revdeps: RevDepReport;
  if (opts.runRevdeps) {
    revdeps = runRevDeps(opts.primaryCheckPath, STD_TEST_REPO_ROOT);
    if (!revdeps.all_passed) {
      for (const fm of revdeps.failed_modules) {
        gateFailures.push(`C4 反向依赖 ${fm.module_path} 失败：${fm.reason}`);
      }
    }
  } else {
    revdeps = {
      ran: false,
      checked: 0,
      passed: 0,
      failed: 0,
      all_passed: true,
      checked_modules: [],
      failed_modules: [],
    };
  }

  // ---- Step 5: C6 原生 C99 双字长与零泄漏硬门禁（落实 R-Std-6） ----
  const c6Result = runC6C99Gate({
    enabled: opts.runC99,
    staticErrors: staticSum.errors,
    jrtBlueprintTimeouts: blueprintTimeouts,
    jrtHoldoutTimeouts: holdoutTimeouts,
    runEntryPath,
    holdoutPath: opts.stage === "accepting" ? opts.holdoutPath : null,
    bits32Mode: opts.c99Bits32Mode,
    sanitizeMode: opts.c99SanitizeMode,
    repoRoot: STD_TEST_REPO_ROOT,
    jrtTestRecords: testRecords,
  });
  if (!c6Result.report.passed) {
    if (c6Result.failures.length > 0) {
      for (const f of c6Result.failures) gateFailures.push(f);
    } else if (c6Result.report.skipped_reason !== "c1_static_errors") {
      gateFailures.push("C6 原生 C99 门禁未通过");
    }
  }

  const blueprintPassRate = blueprintTotal > 0 ? blueprintPassed / blueprintTotal : 1;
  const holdoutPassRate = holdoutRan
    ? (holdoutTotal > 0 ? holdoutPassed / holdoutTotal : 0)
    : null;
  const overfitGap = holdoutPassRate !== null ? blueprintPassRate - holdoutPassRate : null;

  const perfNotes = mergeAllPerfTags(perTestTags, scalingGroups);
  const gatePassed = gateFailures.length === 0;
  const durationMs = Date.now() - t0;

  return {
    schema_version: 1,
    timestamp: new Date().toISOString(),
    compiler_commit: resolveCompilerCommit(STD_TEST_REPO_ROOT),
    cost_model_version: 1,
    metric_source: "jrt_reference",
    target_module: opts.targetModule,
    stage: opts.stage,
    jn_sha256: sha256File(opts.targetJnPath),
    jni_sha256: sha256File(opts.targetJniPath),
    gate_passed: gatePassed,
    gate_failures: gateFailures,
    duration_ms: durationMs,
    c1_static: {
      errors: staticSum.errors,
      warnings: staticSum.warnings,
      gc_forbid_ok: staticSum.gcForbidOk,
      disallowed_effects: staticSum.disallowedEffects,
      safe_sites: staticSum.safeSites.length,
      unsafe_sites: staticSum.unsafeSites.length,
      diag_codes: staticSum.diagCodes,
      inferred_effects: staticSum.inferredEffects,
      safe_site_list: staticSum.safeSites,
      unsafe_site_list: staticSum.unsafeSites,
    },
    c2_correctness: {
      blueprint_total: blueprintTotal,
      blueprint_passed: blueprintPassed,
      blueprint_pass_rate: blueprintPassRate,
      holdout_ran: holdoutRan,
      holdout_total: holdoutTotal,
      holdout_passed: holdoutPassed,
      holdout_pass_rate: holdoutPassRate,
      overfit_gap: overfitGap,
      unsupported_count: unsupportedCount,
      tests: testRecords,
    },
    c3_safety: {
      leaks,
      violations,
      faults,
      minor_events: minorEvents,
      timeouts,
      illtyped,
      unrunnable,
    },
    c4_revdeps: revdeps,
    c5_profile: {
      cost_model_version: 1,
      metric_source: "jrt_reference",
      scope: "targetInclusive",
      has_extern_stubs: totalExternCalls > 0,
      extern_calls: totalExternCalls,
      arena_static_stats: arenaStats,
      targetInclusive: aggregateCounterSets(targetCounterSets),
      wholeTest: aggregateCounterSets(wholeCounterSets),
      scaling_groups: scalingGroups,
      perf_notes: perfNotes,
      top_functions: mergeTopFunctions(allTopFns),
      top_loops: mergeTopLoops(allTopLoops),
      per_test: perTestEntries,
    },
    c5_budget: c5Budget,
    c6: c6Result.report,
    english_gate: englishGate,
    m3_static: {
      jn_loc: staticSum.jnLoc,
      jni_decl_loc: staticSum.jniDeclLoc,
      jn_ast_nodes: staticSum.jnAstNodes,
      jni_decl_ast_nodes: staticSum.jniDeclAstNodes,
      impl_bloat_ratio: staticSum.implBloatRatio,
    },
  };
}
