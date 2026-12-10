// ============================================================================
// tools/std_test/c99_gate.ts —— C6 原生 C99 双字长与零泄漏硬门禁（落实 R-Std-6）
//
// 约束：
//   - 零修改 compiler/src/（只读复用 compiler/src/backend/c99/index.ts 与 check_file.ts）；
//   - 零模块级可变状态；
//   - 严格落实设计卡 FC-5 ~ FC-10 及第 0 步核对补充 3（多重集合 assert 对拍）与确认项 1~3。
// ============================================================================

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  C99CodegenError,
  C99UnsupportedError,
  detectC99Toolchain,
  probeHost32BitSupport,
  runC99BlueprintTests,
  type C99CodegenInput,
} from "../../compiler/src/backend/c99/index.ts";
import { LowerUnsupportedError } from "../../compiler/src/backend/lower/index.ts";
import {
  loadFile,
  prepareCheckedCoreProgram,
  type CheckedCoreProgram,
} from "../../compiler/src/check_file.ts";
import type { ModuleFile as CoreModuleFile } from "../../compiler/src/core/ast.ts";
import { coreOf } from "../../compiler/src/core/lower.ts";
import { isBlueprintFence } from "../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../compiler/src/frontend/lexer.ts";
import { segBlueprints } from "../../compiler/src/frontend/module_scope.ts";
import { parseTokens } from "../../compiler/src/frontend/rd_parser.ts";
import type { ModuleFile as SurfaceModuleFile } from "../../compiler/src/frontend/surface_ast.ts";
import { loadPackage } from "../../compiler/src/module/package.ts";
import { blocksSema, checkModuleReport, isWarningCode } from "../../compiler/src/sema/check.ts";
import type {
  C6Bits32Status,
  C6C99Report,
  C6CaseRecord,
  C6SanitizeStatus,
  C6SuiteOutcome,
  C6TargetRunReport,
  TestCaseRecord,
  TriStateMode,
} from "./types.ts";

const DEFAULT_C99_TIMEOUT_MS = 30_000;
const LINUX_SANITIZERS: readonly string[] = ["address", "undefined"];

/**
 * 归一化单条用例名以对齐 jrt 与 C99 对顶层裸 BlueprintAssert 的命名格式差异
 * （临时适配措施，待 compiler/src/ 解禁后由编译器统一命名，详见任务日志）：
 * - C99 裸断言 `assert#<n>@L<line>` -> `assert@L<line>`
 * - jrt 裸断言 `<file>:<line>` -> `assert@L<line>`
 * - `test "..."` 块保留原名不变。
 */
export function normalizeCaseKey(name: string, backend: "jrt" | "c99"): string {
  if (backend === "c99") {
    const m = /^assert#\d+@L(\d+)$/.exec(name);
    if (m !== null) return `assert@L${m[1]!}`;
    return name;
  }
  const m = /^(?:.+):(\d+)$/.exec(name);
  if (m !== null && (name.includes(".jni:") || name.includes(".jn:"))) {
    return `assert@L${m[1]!}`;
  }
  return name;
}

export interface ParityCaseView {
  readonly name: string;
  readonly passed: boolean;
}

/**
 * 双后端（jrt ↔ C99）多重集合对拍（核对补充 3）：
 * - 对归一化键按出现次数（总计与通过次数）精确比对，绝不用普通 Set 去重掩盖同行多 assert；
 * - 校验总数、通过数、每个归一化键的计数及通过态 100% 一致。
 */
export function checkBackendParity(
  suiteLabel: string,
  jrtCases: readonly ParityCaseView[],
  c99Cases: readonly ParityCaseView[],
): string[] {
  const mismatches: string[] = [];
  if (jrtCases.length !== c99Cases.length) {
    mismatches.push(
      `${suiteLabel} 双端用例总数不一致：jrt=${jrtCases.length}，c99=${c99Cases.length}`,
    );
  }
  const jrtPassed = jrtCases.filter((c) => c.passed).length;
  const c99Passed = c99Cases.filter((c) => c.passed).length;
  if (jrtPassed !== c99Passed) {
    mismatches.push(
      `${suiteLabel} 双端通过数分叉：jrt=${jrtPassed}/${jrtCases.length}，c99=${c99Passed}/${c99Cases.length}`,
    );
  }

  const buildCounts = (
    list: readonly ParityCaseView[],
    backend: "jrt" | "c99",
  ): Map<string, { total: number; passed: number }> => {
    const m = new Map<string, { total: number; passed: number }>();
    for (const item of list) {
      const key = normalizeCaseKey(item.name, backend);
      const prev = m.get(key) ?? { total: 0, passed: 0 };
      prev.total += 1;
      if (item.passed) prev.passed += 1;
      m.set(key, prev);
    }
    return m;
  };

  const jMap = buildCounts(jrtCases, "jrt");
  const cMap = buildCounts(c99Cases, "c99");
  const allKeys = [...new Set([...jMap.keys(), ...cMap.keys()])].sort();

  for (const key of allKeys) {
    const jc = jMap.get(key) ?? { total: 0, passed: 0 };
    const cc = cMap.get(key) ?? { total: 0, passed: 0 };
    if (jc.total !== cc.total) {
      mismatches.push(
        `${suiteLabel} 用例 "${key}" 双端出现次数不一致：jrt=${jc.total}，c99=${cc.total}`,
      );
    } else if (jc.passed !== cc.passed) {
      mismatches.push(
        `${suiteLabel} 用例 "${key}" 双端通过结果分叉：jrt=${jc.passed}/${jc.total}，c99=${cc.passed}/${cc.total}`,
      );
    }
  }
  return mismatches;
}

/** 探测当前宿主在指定字长下是否可编译并正常运行给定 sanitizer 列表（零模块级状态） */
export function probeHostSanitizerSupport(
  targetPtrBytes: 4 | 8,
  sanitizers: readonly string[] = LINUX_SANITIZERS,
): boolean {
  if (process.platform !== "linux" || sanitizers.length === 0) return false;
  let tc: ReturnType<typeof detectC99Toolchain>;
  try {
    tc = detectC99Toolchain();
  } catch {
    return false;
  }
  const dir = mkdtempSync(join(tmpdir(), "jenny-san-probe-"));
  try {
    const src = join(dir, "t.c");
    const bin = join(dir, "t.out");
    writeFileSync(src, "#include <stdio.h>\nint main(void){return 0;}\n", "utf8");
    const targetFlags = targetPtrBytes === 4 ? ["-m32"] : [];
    const comp = spawnSync(
      tc.cc,
      ["-std=c11", ...targetFlags, `-fsanitize=${sanitizers.join(",")}`, "-fno-omit-frame-pointer", src, "-o", bin],
      { encoding: "utf8", timeout: 15_000, windowsHide: true },
    );
    if (comp.status !== 0) return false;
    const run = spawnSync(bin, [], { encoding: "utf8", timeout: 10_000, windowsHide: true });
    return run.status === 0;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 按物理行号偏移重建 Surface AST，确保仓外探针 BlueprintAssert 行号与 jrt 1:1 对齐 */
function parseFileCoordsAst(segCode: string, lineOffset: number, fenceKind: string, file: string): SurfaceModuleFile {
  const off = fenceKind === "jn" ? 0 : Math.max(0, lineOffset - 1);
  const src = off > 0 ? "\n".repeat(off) + segCode : segCode;
  const lexed = lex(src, file);
  return parseTokens(lexed.tokens, file).file;
}

/**
 * 装配仓外 `--holdout` 留出探针的 C99 输入（临时适配措施，待 compiler/src/ 解禁后由编译器统一提供包覆盖入口）：
 * 1. 若探针位于独立清单包或自身 `prepareCheckedCoreProgram` 零错误通过（如 `library/std/` 仓外探针），直接采用；
 * 2. 否则按物理行号解析探针各段，复用目标模块 `targetPrepared.pkg` 运行 `checkModuleReport` 注入 `e.ty`，
 *    并与目标 `coreFiles` / `blueprintFiles` 合并，且 `entryBlueprintFiles` 严格只放探针自身段。
 */
function prepareHoldoutC99Input(
  holdoutPath: string,
  targetPrepared: CheckedCoreProgram,
  targetPtrBytes: 4 | 8,
): { readonly ok: true; readonly input: C99CodegenInput } | { readonly ok: false; readonly error: string } {
  const holdoutAbs = resolve(holdoutPath);
  const probePkg = loadPackage(holdoutAbs);

  // 路径 1：探针自身完整可解析（独立清单包，或仅导入 library/std/* 且无错误）
  if (!probePkg.isManifestLess) {
    const hoPrep = prepareCheckedCoreProgram(holdoutAbs, {
      gcOpts: { gcPolicy: "forbid" },
      targetPtrBytes,
    });
    if (hoPrep.totalErrors > 0) {
      return { ok: false, error: `C6(${targetPtrBytes * 8}-bit) 留出探针前端检查失败（${hoPrep.totalErrors} 错误）` };
    }
    return {
      ok: true,
      input: {
        files: hoPrep.coreFiles,
        blueprintFiles: hoPrep.blueprintFiles,
        entryBlueprintFiles: hoPrep.entryBlueprintFiles,
        entryFile: holdoutAbs,
        targetPtrBytes,
      },
    };
  }

  // 路径 2：仓外无清单探针先尝试原生解析（覆盖导入 library/std/* 的仓外探针），
  // 仅当原生解析 0 错误且确实把目标模块解析进了包模块图（避免把未知包静默当 ext(package)）才直接采用
  const directTry = prepareCheckedCoreProgram(holdoutAbs, {
    gcOpts: { gcPolicy: "forbid" },
    targetPtrBytes,
  });
  const targetEntryAbs = resolve(targetPrepared.entryFile);
  const directHitsTarget =
    directTry.totalErrors === 0 &&
    directTry.pkg !== null &&
    directTry.pkg.modules.some(
      (m) =>
        resolve(m.path) === targetEntryAbs ||
        (m.bpPath != null && resolve(m.bpPath) === targetEntryAbs) ||
        (m.implPath != null && resolve(m.implPath) === targetEntryAbs),
    );
  if (directHitsTarget) {
    return {
      ok: true,
      input: {
        files: directTry.coreFiles,
        blueprintFiles: directTry.blueprintFiles,
        entryBlueprintFiles: directTry.entryBlueprintFiles,
        entryFile: holdoutAbs,
        targetPtrBytes,
      },
    };
  }

  // 路径 3：仓外无清单探针导入非 std 自定义包（如临时包 mini_std.a）——复用目标包上下文跑语义检查
  const loadedHo = loadFile(holdoutAbs, false);
  if (loadedHo.fenceDiags.length > 0) {
    return { ok: false, error: `C6(${targetPtrBytes * 8}-bit) 留出探针围栏错误：${loadedHo.fenceDiags[0]!.message}` };
  }
  for (const s of loadedHo.segs) {
    const blocking = s.diagnostics.find((d) => blocksSema(d.code));
    if (blocking !== undefined) {
      return { ok: false, error: `C6(${targetPtrBytes * 8}-bit) 留出探针解析失败：${blocking.message}` };
    }
  }

  const fileAsts = loadedHo.segs.map((s) =>
    parseFileCoordsAst(s.segment.code, s.segment.lineOffset, s.segment.fenceKind, holdoutAbs),
  );
  const segInputs = loadedHo.segs.map((s, i) => ({ fenceKind: s.segment.fenceKind, ast: fileAsts[i]! }));
  const localBps = loadedHo.segs.flatMap((s, i) => (isBlueprintFence(s.segment.fenceKind) ? [fileAsts[i]!] : []));
  const stem = holdoutAbs.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");

  const semaErrors: string[] = [];
  for (let i = 0; i < loadedHo.segs.length; i += 1) {
    const ast = fileAsts[i]!;
    const bps = segBlueprints(holdoutAbs, segInputs, ast, localBps);
    const rep = checkModuleReport(ast, bps, stem, targetPrepared.pkg, false, { gcPolicy: "forbid" }, targetPtrBytes);
    for (const d of rep.diagnostics) {
      if (!isWarningCode(d.code)) {
        semaErrors.push(`[${d.code}] ${d.message}`);
      }
    }
  }
  if (semaErrors.length > 0) {
    return {
      ok: false,
      error: `C6(${targetPtrBytes * 8}-bit) 留出探针静态检查失败（${semaErrors.length} 错误）：${semaErrors[0]}`,
    };
  }

  const hoCores: CoreModuleFile[] = fileAsts.map((ast) => coreOf(ast));
  return {
    ok: true,
    input: {
      files: [...hoCores, ...targetPrepared.coreFiles],
      blueprintFiles: [...hoCores, ...targetPrepared.blueprintFiles],
      entryBlueprintFiles: hoCores,
      entryFile: holdoutAbs,
      targetPtrBytes,
    },
  };
}

function executeC99Suite(
  input: C99CodegenInput,
  sanitizers: readonly string[],
  cacheDir: string,
  requireNonEmpty: boolean,
): C6SuiteOutcome {
  let binaryDirToClean: string | null = null;
  try {
    const suite = runC99BlueprintTests(
      input,
      {
        entryOnly: true,
        gcPolicy: "forbid",
        strictHandles: true,
        auditAlloc: true,
      },
      {
        sanitize: sanitizers,
        cacheDir,
      },
      {
        auditAlloc: true,
        timeoutMs: DEFAULT_C99_TIMEOUT_MS,
      },
    );
    binaryDirToClean = dirname(suite.build.binaryPath);

    const cases: C6CaseRecord[] = suite.cases.map((c) => ({
      name: c.name,
      passed: c.passed,
      detail: c.detail,
    }));

    const errors: string[] = [];
    if (requireNonEmpty && suite.total === 0) {
      errors.push("C99 未检出任何可执行留出测试用例（total=0）");
    }
    if (suite.run.exitCode !== 0) {
      errors.push(`原生进程非零退出（exit=${suite.run.exitCode}）`);
    }
    if (suite.failed > 0 || suite.passed !== suite.total) {
      const firstFail = suite.cases.find((c) => !c.passed);
      errors.push(
        `用例未全部通过（${suite.passed}/${suite.total}${firstFail !== undefined ? `，首个失败 "${firstFail.name}"${firstFail.detail !== "" ? `: ${firstFail.detail}` : ""}` : ""}）`,
      );
    }
    if (suite.run.auditLiveAllocs === null) {
      errors.push("缺失 JENNY_AUDIT_LIVE_ALLOCS 内存审计输出（失败关闭）");
    } else if (suite.run.auditLiveAllocs !== 0) {
      errors.push(`存在原生内存存活泄漏（auditLiveAllocs=${suite.run.auditLiveAllocs}）`);
    }
    // 消毒器告警兜底：若 stderr 含 Sanitizer 报错行，同样视为失败
    if (/(?:ERROR|SUMMARY):\s*(?:AddressSanitizer|UndefinedBehaviorSanitizer|LeakSanitizer)/.test(suite.run.stderr)) {
      errors.push("检测到 Sanitizer 运行期告警");
    }

    return {
      ran: true,
      passed: errors.length === 0,
      total: suite.total,
      passed_count: suite.passed,
      failed_count: suite.failed,
      exit_code: suite.run.exitCode,
      audit_live_allocs: suite.run.auditLiveAllocs,
      compile_ms: suite.build.compileMs,
      rt_cache_hit: suite.build.rtCacheHit,
      error: errors.length > 0 ? errors.join("；") : null,
      cases,
    };
  } catch (err) {
    const msg =
      err instanceof LowerUnsupportedError
        ? `[${err.code}] ${err.message}`
        : err instanceof C99UnsupportedError || err instanceof C99CodegenError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
    return {
      ran: true,
      passed: false,
      total: 0,
      passed_count: 0,
      failed_count: 0,
      exit_code: null,
      audit_live_allocs: null,
      compile_ms: null,
      rt_cache_hit: null,
      error: msg,
      cases: [],
    };
  } finally {
    if (binaryDirToClean !== null) {
      rmSync(binaryDirToClean, { recursive: true, force: true });
    }
  }
}

function runC99ForTargetBits(params: {
  readonly targetPtrBytes: 4 | 8;
  readonly runEntryPath: string;
  readonly holdoutPath: string | null;
  readonly sanitizers: readonly string[];
  readonly cacheDir: string;
  readonly jrtBlueprintCases: readonly ParityCaseView[];
  readonly jrtHoldoutCases: readonly ParityCaseView[];
}): C6TargetRunReport {
  const bits: 64 | 32 = params.targetPtrBytes === 4 ? 32 : 64;
  const parityMismatches: string[] = [];

  const targetPrepared = prepareCheckedCoreProgram(params.runEntryPath, {
    gcOpts: { gcPolicy: "forbid" },
    targetPtrBytes: params.targetPtrBytes,
  });

  if (targetPrepared.totalErrors > 0) {
    return {
      target_bits: bits,
      passed: false,
      sanitizers: params.sanitizers,
      blueprint: {
        ran: false,
        passed: false,
        total: 0,
        passed_count: 0,
        failed_count: 0,
        exit_code: null,
        audit_live_allocs: null,
        compile_ms: null,
        rt_cache_hit: null,
        error: `C6(${bits}-bit) 前端静态检查失败（${targetPrepared.totalErrors} 错误）`,
        cases: [],
      },
      holdout: null,
      parity_mismatches: [],
    };
  }

  const bpInput: C99CodegenInput = {
    files: targetPrepared.coreFiles,
    blueprintFiles: targetPrepared.blueprintFiles,
    entryBlueprintFiles: targetPrepared.entryBlueprintFiles,
    entryFile: params.runEntryPath,
    targetPtrBytes: params.targetPtrBytes,
  };
  const blueprintOutcome = executeC99Suite(bpInput, params.sanitizers, params.cacheDir, false);
  if (blueprintOutcome.ran && blueprintOutcome.exit_code !== null) {
    parityMismatches.push(
      ...checkBackendParity(`C6(${bits}-bit) 蓝图`, params.jrtBlueprintCases, blueprintOutcome.cases),
    );
  }

  let holdoutOutcome: C6SuiteOutcome | null = null;
  if (params.holdoutPath !== null) {
    const hoPrep = prepareHoldoutC99Input(params.holdoutPath, targetPrepared, params.targetPtrBytes);
    if (!hoPrep.ok) {
      holdoutOutcome = {
        ran: false,
        passed: false,
        total: 0,
        passed_count: 0,
        failed_count: 0,
        exit_code: null,
        audit_live_allocs: null,
        compile_ms: null,
        rt_cache_hit: null,
        error: hoPrep.error,
        cases: [],
      };
    } else {
      holdoutOutcome = executeC99Suite(hoPrep.input, params.sanitizers, params.cacheDir, true);
      if (holdoutOutcome.ran && holdoutOutcome.exit_code !== null) {
        parityMismatches.push(
          ...checkBackendParity(`C6(${bits}-bit) 留出探针`, params.jrtHoldoutCases, holdoutOutcome.cases),
        );
      }
    }
  }

  const passed =
    blueprintOutcome.passed &&
    (holdoutOutcome === null || holdoutOutcome.passed) &&
    parityMismatches.length === 0;

  return {
    target_bits: bits,
    passed,
    sanitizers: params.sanitizers,
    blueprint: blueprintOutcome,
    holdout: holdoutOutcome,
    parity_mismatches: parityMismatches,
  };
}

export interface RunC6GateInput {
  readonly enabled: boolean;
  readonly staticErrors: number;
  readonly jrtBlueprintTimeouts: number;
  readonly jrtHoldoutTimeouts: number;
  readonly runEntryPath: string;
  readonly holdoutPath: string | null;
  readonly bits32Mode: TriStateMode;
  readonly sanitizeMode: TriStateMode;
  readonly repoRoot: string;
  readonly jrtTestRecords: readonly TestCaseRecord[];
}

export interface RunC6GateOutput {
  readonly report: C6C99Report;
  readonly failures: readonly string[];
}

function toParityViews(records: readonly TestCaseRecord[], source: "blueprint" | "holdout"): ParityCaseView[] {
  return records
    .filter((r) => r.source === source)
    .map((r) => ({
      name: r.name,
      passed: r.kind === "pass" && (r.minor ?? 0) === 0,
    }));
}

export function runC6C99Gate(input: RunC6GateInput): RunC6GateOutput {
  if (!input.enabled) {
    return {
      report: {
        ran: false,
        passed: true,
        skipped_reason: "disabled",
        bits32_mode: input.bits32Mode,
        bits32_status: "not_run",
        sanitize_mode: input.sanitizeMode,
        sanitize_status: "not_run",
        sanitizers_applied: [],
        bits64: null,
        bits32: null,
      },
      failures: [],
    };
  }

  if (input.staticErrors > 0) {
    return {
      report: {
        ran: false,
        passed: false,
        skipped_reason: "c1_static_errors",
        bits32_mode: input.bits32Mode,
        bits32_status: "not_run",
        sanitize_mode: input.sanitizeMode,
        sanitize_status: "not_run",
        sanitizers_applied: [],
        bits64: null,
        bits32: null,
      },
      failures: [],
    };
  }

  if (input.jrtBlueprintTimeouts > 0 || input.jrtHoldoutTimeouts > 0) {
    const reason = input.jrtBlueprintTimeouts > 0 ? "jrt_timeout" : "jrt_holdout_timeout";
    const msg = `C6 跳过原生执行并失败关闭（${reason}：jrt 阶段已发生死循环超时）`;
    return {
      report: {
        ran: false,
        passed: false,
        skipped_reason: reason,
        bits32_mode: input.bits32Mode,
        bits32_status: "not_run",
        sanitize_mode: input.sanitizeMode,
        sanitize_status: "not_run",
        sanitizers_applied: [],
        bits64: null,
        bits32: null,
      },
      failures: [msg],
    };
  }

  const failures: string[] = [];

  // 1. 探测 32 位工具链（按 --c99-bits32=auto|on|off）
  let run32 = false;
  let bits32Status: C6Bits32Status = "disabled";
  if (input.bits32Mode === "off") {
    bits32Status = "disabled";
  } else {
    const has32 = probeHost32BitSupport();
    if (has32) {
      run32 = true;
    } else if (input.bits32Mode === "on") {
      bits32Status = "failed_no_toolchain";
      failures.push(
        `C6 失败关闭：已指定 --c99-bits32 on，但当前宿主（${process.platform}/${process.arch}）不具备 32 位原生 C 工具链`,
      );
    } else {
      bits32Status = "skipped_no_toolchain";
    }
  }

  // 2. 分别探测 64 位与 32 位 sanitizer（核对确认项 3）
  let san64: readonly string[] = [];
  let san32: readonly string[] = [];
  let sanitizeStatus: C6SanitizeStatus = "disabled";

  if (input.sanitizeMode === "off") {
    sanitizeStatus = "disabled";
  } else {
    const sup64 = probeHostSanitizerSupport(8, LINUX_SANITIZERS);
    const sup32 = run32 ? probeHostSanitizerSupport(4, LINUX_SANITIZERS) : true;
    if (input.sanitizeMode === "on") {
      if (!sup64 || (run32 && !sup32)) {
        sanitizeStatus = "failed_unsupported";
        failures.push(
          `C6 失败关闭：已指定 --c99-sanitize on，但当前宿主（${process.platform}/${process.arch}）不支持 ${!sup64 ? "64-bit" : "32-bit"} ${LINUX_SANITIZERS.join(",")} sanitizer`,
        );
      } else {
        san64 = LINUX_SANITIZERS;
        san32 = run32 ? LINUX_SANITIZERS : [];
        sanitizeStatus = "enabled";
      }
    } else {
      // auto
      if (sup64) {
        san64 = LINUX_SANITIZERS;
        san32 = run32 && sup32 ? LINUX_SANITIZERS : [];
        sanitizeStatus = "enabled";
      } else {
        sanitizeStatus = "skipped_unsupported";
      }
    }
  }

  // 若前置硬要求（bits32=on 或 sanitize=on）已失败关闭，立即返回失败不盲跑
  if (bits32Status === "failed_no_toolchain" || sanitizeStatus === "failed_unsupported") {
    return {
      report: {
        ran: false,
        passed: false,
        skipped_reason: bits32Status === "failed_no_toolchain" ? "failed_no_toolchain" : "failed_unsupported_sanitizer",
        bits32_mode: input.bits32Mode,
        bits32_status: bits32Status,
        sanitize_mode: input.sanitizeMode,
        sanitize_status: sanitizeStatus,
        sanitizers_applied: [],
        bits64: null,
        bits32: null,
      },
      failures,
    };
  }

  const cacheDir = join(input.repoRoot, ".jenny-cache");
  const jrtBp = toParityViews(input.jrtTestRecords, "blueprint");
  const jrtHo = toParityViews(input.jrtTestRecords, "holdout");

  // 3. 必跑 64 位 C99
  const bits64 = runC99ForTargetBits({
    targetPtrBytes: 8,
    runEntryPath: input.runEntryPath,
    holdoutPath: input.holdoutPath,
    sanitizers: san64,
    cacheDir,
    jrtBlueprintCases: jrtBp,
    jrtHoldoutCases: jrtHo,
  });
  collectTargetFailures("64-bit", bits64, failures);

  // 4. 宿主支持且未 off 时必跑 32 位 C99
  let bits32: C6TargetRunReport | null = null;
  if (run32) {
    bits32 = runC99ForTargetBits({
      targetPtrBytes: 4,
      runEntryPath: input.runEntryPath,
      holdoutPath: input.holdoutPath,
      sanitizers: san32,
      cacheDir,
      jrtBlueprintCases: jrtBp,
      jrtHoldoutCases: jrtHo,
    });
    bits32Status = bits32.passed ? "passed" : "failed";
    collectTargetFailures("32-bit", bits32, failures);
  }

  const passed = failures.length === 0 && bits64.passed && (bits32 === null || bits32.passed);
  return {
    report: {
      ran: true,
      passed,
      skipped_reason: null,
      bits32_mode: input.bits32Mode,
      bits32_status: bits32Status,
      sanitize_mode: input.sanitizeMode,
      sanitize_status: sanitizeStatus,
      sanitizers_applied: san64,
      bits64,
      bits32,
    },
    failures,
  };
}

function collectTargetFailures(label: string, res: C6TargetRunReport, out: string[]): void {
  if (res.blueprint !== null && !res.blueprint.passed) {
    out.push(`C6(${label}) 蓝图测试失败：${res.blueprint.error ?? "未知失败"}`);
  }
  if (res.holdout !== null && !res.holdout.passed) {
    out.push(`C6(${label}) 留出探针失败：${res.holdout.error ?? "未知失败"}`);
  }
  for (const mm of res.parity_mismatches) {
    out.push(`C6(${label}) 双端分叉：${mm}`);
  }
}
