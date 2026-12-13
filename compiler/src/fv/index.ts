// ============================================================================
// fv/index —— `jenny verify` 独立形式化验证子命令入口（FVM-2；P-41 / §6.2）
//
// 仅由 `src/jenny_cli.ts` 在命中 `verify` 子命令时以静态字面量动态 `import("./fv/index.ts")`
// 懒加载；常规 `check` / `run` / `build` / `test` 路径零加载开销（E38 / E43 第 9 条）。
// 零模块级可变状态（E37 合规）。
// ============================================================================

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type FrontendResult, prepareCheckedCoreProgram } from "../check_file.ts";
import { decodeCounterexample } from "./counterexample.ts";
import { cutLoopsToCfg } from "./loop_cut.ts";
import { emitSmtScript } from "./smt_emit.ts";
import {
  DEFAULT_RLIMIT,
  DEFAULT_TIMEOUT_MS,
  probeZ3,
  solveEmittedScript,
} from "./solver_proc.ts";
import type {
  FunctionVerifyReport,
  FvDiagnostic,
  GoalReport,
  TcbEntry,
  VerificationReport,
  VerificationStatus,
  VerifyLevel,
  VerifyOptions,
} from "./types.ts";
import { generatePassiveVc } from "./vcgen.ts";
import { lowerProgramToVir } from "./vir_lower.ts";

export type {
  FunctionVerifyReport,
  FvDiagnostic,
  GoalReport,
  TcbEntry,
  VerificationReport,
  VerifyLevel,
  VerifyOptions,
};

const VALID_LEVELS: ReadonlySet<string> = new Set(["panic_free", "contracts", "full"]);

/** 解析 `jenny verify` 命令行参数（无状态纯函数，非法选项失败关闭） */
export function parseVerifyArgs(args: readonly string[]): VerifyOptions {
  let target: string | null = null;
  let level: VerifyLevel | undefined;
  let all = false;
  let fn: string | undefined;
  let targetBits: 32 | 64 | undefined;
  let timeoutMs: number | undefined;
  let rlimit: number | undefined;
  let z3Bin: string | undefined;
  let tcbReport = false;
  let json = false;
  let parseError: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === "--all") {
      all = true;
    } else if (a === "--tcb-report") {
      tcbReport = true;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--fn") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("-")) {
        parseError = "参数错误：--fn 缺少函数名";
        break;
      }
      fn = next;
      i += 1;
    } else if (a.startsWith("--fn=")) {
      const v = a.slice("--fn=".length);
      if (v.length === 0) {
        parseError = "参数错误：--fn 不能为空";
        break;
      }
      fn = v;
    } else if (a === "--level") {
      const next = args[i + 1];
      if (next === undefined || !VALID_LEVELS.has(next)) {
        parseError = `参数错误：--level 仅允许 panic_free | contracts | full（收到 "${next ?? ""}"）`;
        break;
      }
      level = next as VerifyLevel;
      i += 1;
    } else if (a.startsWith("--level=")) {
      const v = a.slice("--level=".length);
      if (!VALID_LEVELS.has(v)) {
        parseError = `参数错误：--level 仅允许 panic_free | contracts | full（收到 "${v}"）`;
        break;
      }
      level = v as VerifyLevel;
    } else if (a === "--target-bits") {
      const next = args[i + 1];
      if (next !== "32" && next !== "64") {
        parseError = `参数错误：--target-bits 仅允许 32 或 64（收到 "${next ?? ""}"）`;
        break;
      }
      targetBits = Number(next) as 32 | 64;
      i += 1;
    } else if (a.startsWith("--target-bits=")) {
      const v = a.slice("--target-bits=".length);
      if (v !== "32" && v !== "64") {
        parseError = `参数错误：--target-bits 仅允许 32 或 64（收到 "${v}"）`;
        break;
      }
      targetBits = Number(v) as 32 | 64;
    } else if (a === "--timeout-ms") {
      const next = args[i + 1];
      const n = Number(next);
      if (next === undefined || !Number.isFinite(n) || n <= 0) {
        parseError = `参数错误：--timeout-ms 必须为正整数（收到 "${next ?? ""}"）`;
        break;
      }
      timeoutMs = n;
      i += 1;
    } else if (a.startsWith("--timeout-ms=")) {
      const raw = a.slice("--timeout-ms=".length);
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) {
        parseError = `参数错误：--timeout-ms 必须为正整数（收到 "${raw}"）`;
        break;
      }
      timeoutMs = n;
    } else if (a === "--rlimit") {
      const next = args[i + 1];
      const n = Number(next);
      if (next === undefined || !Number.isFinite(n) || n <= 0) {
        parseError = `参数错误：--rlimit 必须为正整数（收到 "${next ?? ""}"）`;
        break;
      }
      rlimit = n;
      i += 1;
    } else if (a.startsWith("--rlimit=")) {
      const raw = a.slice("--rlimit=".length);
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) {
        parseError = `参数错误：--rlimit 必须为正整数（收到 "${raw}"）`;
        break;
      }
      rlimit = n;
    } else if (a === "--z3-bin") {
      const next = args[i + 1];
      if (next === undefined || next.length === 0) {
        parseError = "参数错误：--z3-bin 缺少路径";
        break;
      }
      z3Bin = next;
      i += 1;
    } else if (a.startsWith("--z3-bin=")) {
      z3Bin = a.slice("--z3-bin=".length);
    } else if (a.startsWith("-")) {
      parseError = `未知选项：${a}`;
      break;
    } else if (target === null) {
      target = a;
    } else {
      parseError = `多余的位置参数：${a}（每次仅接受单个目标文件或目录）`;
      break;
    }
  }

  return {
    target,
    ...(level !== undefined ? { level } : {}),
    ...(all ? { all } : {}),
    ...(fn !== undefined ? { fn } : {}),
    ...(targetBits !== undefined ? { targetBits } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(rlimit !== undefined ? { rlimit } : {}),
    ...(z3Bin !== undefined ? { z3Bin } : {}),
    ...(tcbReport ? { tcbReport } : {}),
    ...(json ? { json } : {}),
    ...(parseError !== undefined ? { parseError } : {}),
  };
}

function collectTargetEntries(targetPath: string): readonly string[] {
  const abs = resolve(targetPath);
  const st = statSync(abs);
  if (!st.isDirectory()) return [abs];

  const jnFiles: string[] = [];
  const jniFiles: string[] = [];
  const walk = (dir: string): void => {
    const names = readdirSync(dir).sort();
    for (const name of names) {
      if (name === "node_modules" || name === ".git" || name.startsWith(".")) continue;
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) {
        walk(p);
      } else if (name.endsWith(".jn")) {
        jnFiles.push(p);
      } else if (name.endsWith(".jni")) {
        jniFiles.push(p);
      }
    }
  };
  walk(abs);

  const jnSet = new Set(jnFiles);
  const out = [...jnFiles];
  for (const jni of jniFiles) {
    const pairedJn = jni.slice(0, -1);
    if (!jnSet.has(pairedJn)) out.push(jni);
  }
  return out.sort();
}

function collectStaticDiagnostics(checks: readonly FrontendResult[]): readonly FvDiagnostic[] {
  const out: FvDiagnostic[] = [];
  for (const c of checks) {
    for (const fd of c.current.fenceDiags) {
      out.push({ code: "FV_STATIC_CHECK_FAILED", message: `[FENCE] ${fd.message}` });
    }
    for (const s of c.current.segs) {
      for (const d of s.diagnostics) {
        if (d.code !== null && d.code.startsWith("W")) continue;
        const prefix = d.code !== null ? `[${d.code}] ` : "";
        out.push({ code: "FV_STATIC_CHECK_FAILED", message: `${prefix}${d.message}`, span: d.span });
      }
    }
    for (const p of c.paired) {
      const d = p.diag;
      if (d.code !== null && d.code.startsWith("W")) continue;
      const prefix = d.code !== null ? `[${d.code}] ` : "";
      out.push({ code: "FV_STATIC_CHECK_FAILED", message: `${prefix}${d.message}`, span: d.span });
    }
  }
  return out;
}

function makeReport(params: {
  readonly target: string | null;
  readonly targetBits: 32 | 64;
  readonly z3Version: string | null;
  readonly z3Path: string | null;
  readonly status: VerificationStatus;
  readonly exitCode: 0 | 1 | 2;
  readonly elapsedMs: number;
  readonly functions: readonly FunctionVerifyReport[];
  readonly tcb: readonly TcbEntry[];
  readonly errors: readonly FvDiagnostic[];
}): VerificationReport {
  let verifiedCount = 0;
  let falsifiedCount = 0;
  let unknownCount = 0;
  let unsupportedCount = 0;
  let trustedCount = 0;
  for (const fn of params.functions) {
    if (fn.status === "verified") verifiedCount += 1;
    else if (fn.status === "falsified") falsifiedCount += 1;
    else if (fn.status === "inconclusive") unknownCount += 1;
    else if (fn.status === "unsupported") unsupportedCount += 1;
    else if (fn.status === "trusted") trustedCount += 1;
  }
  return {
    schemaVersion: 1,
    target: params.target,
    targetBits: params.targetBits,
    z3Version: params.z3Version,
    z3Path: params.z3Path,
    status: params.status,
    exitCode: params.exitCode,
    verifiedCount,
    falsifiedCount,
    unknownCount,
    unsupportedCount,
    trustedCount,
    elapsedMs: params.elapsedMs,
    functions: params.functions,
    tcb_assumptions: params.tcb,
    errors: params.errors,
  };
}

/** 独立形式化验证编程入口（零模块级状态） */
export async function verifyProgram(opts: VerifyOptions): Promise<VerificationReport> {
  const t0 = Date.now();
  const targetBits: 32 | 64 = opts.targetBits ?? 64;
  const targetPtrBytes: 4 | 8 = targetBits === 32 ? 4 : 8;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const rlimit = opts.rlimit ?? DEFAULT_RLIMIT;

  if (opts.parseError !== undefined) {
    return makeReport({
      target: opts.target,
      targetBits,
      z3Version: null,
      z3Path: null,
      status: "static_error",
      exitCode: 1,
      elapsedMs: Date.now() - t0,
      functions: [],
      tcb: [],
      errors: [{ code: "FV_INVALID_ARGS", message: opts.parseError }],
    });
  }

  if (opts.target === null || opts.target.trim() === "") {
    return makeReport({
      target: null,
      targetBits,
      z3Version: null,
      z3Path: null,
      status: "static_error",
      exitCode: 1,
      elapsedMs: Date.now() - t0,
      functions: [],
      tcb: [],
      errors: [{ code: "FV_INVALID_ARGS", message: "用法：jenny verify <file-or-dir> [--level=panic_free|contracts|full] [--all] [--fn <name>] [--target-bits=32|64] [--timeout-ms=<n>] [--rlimit=<n>] [--z3-bin=<path>] [--tcb-report] [--json]" }],
    });
  }

  const absTarget = resolve(opts.target);
  if (!existsSync(absTarget)) {
    return makeReport({
      target: opts.target,
      targetBits,
      z3Version: null,
      z3Path: null,
      status: "static_error",
      exitCode: 1,
      elapsedMs: Date.now() - t0,
      functions: [],
      tcb: [],
      errors: [{ code: "FV_TARGET_NOT_FOUND", message: `目标文件或目录不存在：${opts.target}` }],
    });
  }

  const entryFiles = collectTargetEntries(absTarget);
  if (entryFiles.length === 0) {
    return makeReport({
      target: opts.target,
      targetBits,
      z3Version: null,
      z3Path: null,
      status: "static_error",
      exitCode: 1,
      elapsedMs: Date.now() - t0,
      functions: [],
      tcb: [],
      errors: [{ code: "FV_TARGET_NOT_FOUND", message: `目录中未找到 .jn/.jni 源文件：${opts.target}` }],
    });
  }

  const allStaticErrors: FvDiagnostic[] = [];
  const allTopErrors: FvDiagnostic[] = [];
  const allTcb: TcbEntry[] = [];
  const fnReports: FunctionVerifyReport[] = [];

  type PendingSolve = {
    readonly fnKey: string;
    readonly moduleKey: string;
    readonly name: string;
    readonly span: FunctionVerifyReport["span"];
    readonly level: VerifyLevel;
    readonly vc: ReturnType<typeof generatePassiveVc>;
    readonly smt: ReturnType<typeof emitSmtScript>;
  };
  const pendingSolves: PendingSolve[] = [];

  // 1. 前置类型/所有权检查 + VIR 降级（若前置检查有错误则立即中止该入口，绝不在病态 AST 上运行验证）
  for (const entry of entryFiles) {
    const checked = prepareCheckedCoreProgram(entry, { targetPtrBytes });
    if (checked.totalErrors > 0) {
      allStaticErrors.push(...collectStaticDiagnostics(checked.checks));
      continue;
    }

    const lowered = lowerProgramToVir({
      coreFiles: checked.coreFiles,
      blueprintFiles: checked.blueprintFiles,
      entryBlueprintFiles: checked.entryBlueprintFiles,
      targetBits,
      ...(opts.level !== undefined ? { levelOverride: opts.level } : {}),
      verifyAll: opts.all ?? false,
      ...(opts.fn !== undefined ? { filterFn: opts.fn } : {}),
    });

    allTopErrors.push(...lowered.topErrors);

    for (const item of lowered.items) {
      if (item.outcome.kind === "trusted") {
        allTcb.push(item.outcome.tcb);
        fnReports.push({
          fnKey: item.fnKey,
          moduleKey: item.moduleKey,
          name: item.name,
          span: item.span,
          level: item.level,
          encoding: "int",
          status: "trusted",
          elapsedMs: 0,
          goals: [],
          errors: [],
        });
      } else if (item.outcome.kind === "error") {
        fnReports.push({
          fnKey: item.fnKey,
          moduleKey: item.moduleKey,
          name: item.name,
          span: item.span,
          level: item.level,
          encoding: "int",
          status: "unsupported",
          elapsedMs: 0,
          goals: [],
          errors: [item.outcome.diag],
        });
      } else {
        const vir = item.outcome.vir;
        allTcb.push(...vir.tcbEntries);
        const cfg = cutLoopsToCfg(vir);
        const vc = generatePassiveVc(cfg);
        const smt = emitSmtScript(vc);
        pendingSolves.push({
          fnKey: item.fnKey,
          moduleKey: item.moduleKey,
          name: item.name,
          span: item.span,
          level: item.level,
          vc,
          smt,
        });
      }
    }
  }

  // 若前置静态检查有错，立即返回退出码 1（不拉起 Z3）
  if (allStaticErrors.length > 0) {
    return makeReport({
      target: opts.target,
      targetBits,
      z3Version: null,
      z3Path: null,
      status: "static_error",
      exitCode: 1,
      elapsedMs: Date.now() - t0,
      functions: fnReports,
      tcb: allTcb,
      errors: [...allStaticErrors, ...allTopErrors],
    });
  }

  // 2. 探测并校验 Z3 >= 4.12.0（需执行求解或显式传了 --z3-bin 时必检）
  let z3Version: string | null = null;
  let z3Path: string | null = null;
  const needSolver = pendingSolves.some((p) => p.smt.goals.length > 0) || opts.z3Bin !== undefined;

  if (needSolver) {
    const z3 = probeZ3(opts.z3Bin !== undefined ? { z3Bin: opts.z3Bin } : {});
    if (!z3.ok) {
      return makeReport({
        target: opts.target,
        targetBits,
        z3Version: z3.versionString,
        z3Path: z3.binPath,
        status: "solver_error",
        exitCode: 2,
        elapsedMs: Date.now() - t0,
        functions: fnReports,
        tcb: allTcb,
        errors: [...allTopErrors, { code: z3.code, message: z3.message }],
      });
    }
    z3Version = z3.versionString;
    z3Path = z3.binPath;
  }

  // 3. 逐函数执行 Z3 增量求解与反例解码
  for (const p of pendingSolves) {
    const fnT0 = Date.now();
    if (p.smt.goals.length === 0) {
      fnReports.push({
        fnKey: p.fnKey,
        moduleKey: p.moduleKey,
        name: p.name,
        span: p.span,
        level: p.level,
        encoding: p.smt.encoding,
        status: "verified",
        elapsedMs: Date.now() - fnT0,
        goals: [],
        errors: [],
      });
      continue;
    }

    const rawResults = await solveEmittedScript(p.smt, {
      z3Bin: z3Path!,
      timeoutMs,
      rlimit,
    });

    const goalReports: GoalReport[] = [];
    let hasFalsified = false;
    let hasInconclusive = false;

    for (let i = 0; i < p.smt.goals.length; i += 1) {
      const emittedGoal = p.smt.goals[i]!;
      const raw = rawResults[i]!;
      if (raw.status === "falsified") {
        hasFalsified = true;
        const ce =
          raw.rawModel !== undefined
            ? decodeCounterexample(raw.rawModel, p.vc, emittedGoal.goal)
            : { inputs: {}, stateAtGoal: {}, rawBindings: {} };
        goalReports.push({
          id: emittedGoal.goal.id,
          kind: emittedGoal.goal.kind,
          span: emittedGoal.goal.span,
          label: emittedGoal.goal.label,
          status: "falsified",
          elapsedMs: raw.elapsedMs,
          ...(raw.rlimitUsed !== undefined ? { rlimitUsed: raw.rlimitUsed } : {}),
          counterexample: ce,
        });
      } else if (raw.status === "verified") {
        goalReports.push({
          id: emittedGoal.goal.id,
          kind: emittedGoal.goal.kind,
          span: emittedGoal.goal.span,
          label: emittedGoal.goal.label,
          status: "verified",
          elapsedMs: raw.elapsedMs,
          ...(raw.rlimitUsed !== undefined ? { rlimitUsed: raw.rlimitUsed } : {}),
        });
      } else {
        hasInconclusive = true;
        goalReports.push({
          id: emittedGoal.goal.id,
          kind: emittedGoal.goal.kind,
          span: emittedGoal.goal.span,
          label: emittedGoal.goal.label,
          status: raw.status,
          elapsedMs: raw.elapsedMs,
          ...(raw.rlimitUsed !== undefined ? { rlimitUsed: raw.rlimitUsed } : {}),
          ...(raw.reasonUnknown !== undefined ? { reasonUnknown: raw.reasonUnknown } : {}),
        });
      }
    }

    const fnStatus = hasFalsified ? "falsified" : hasInconclusive ? "inconclusive" : "verified";
    fnReports.push({
      fnKey: p.fnKey,
      moduleKey: p.moduleKey,
      name: p.name,
      span: p.span,
      level: p.level,
      encoding: p.smt.encoding,
      status: fnStatus,
      elapsedMs: Date.now() - fnT0,
      goals: goalReports,
      errors: [],
    });
  }

  // 4. 汇总顶层状态与退出码（0 全证毕；1 证伪/静态错/不支持；2 Z3 缺失/超时/unknown）
  const hasUnsupported = allTopErrors.length > 0 || fnReports.some((f) => f.status === "unsupported");
  const hasFalsified = fnReports.some((f) => f.status === "falsified");
  const hasInconclusive = fnReports.some((f) => f.status === "inconclusive");

  let status: VerificationStatus;
  let exitCode: 0 | 1 | 2;
  if (hasFalsified) {
    status = "falsified";
    exitCode = 1;
  } else if (hasUnsupported) {
    status = "unsupported";
    exitCode = 1;
  } else if (hasInconclusive) {
    status = "inconclusive";
    exitCode = 2;
  } else {
    status = "verified";
    exitCode = 0;
  }

  return makeReport({
    target: opts.target,
    targetBits,
    z3Version,
    z3Path,
    status,
    exitCode,
    elapsedMs: Date.now() - t0,
    functions: fnReports,
    tcb: allTcb,
    errors: allTopErrors,
  });
}

// ============================================================================
// 人类可读文本渲染 + CLI 主入口
// ============================================================================

export function formatVerificationReportText(report: VerificationReport, showTcbReport: boolean): string {
  const lines: string[] = [];
  lines.push(
    `jenny verify (${report.targetBits}-bit${report.z3Version !== null ? `, ${report.z3Version}` : ""})：状态=${report.status}，通过 ${report.verifiedCount}，证伪 ${report.falsifiedCount}，未决 ${report.unknownCount}，不支持 ${report.unsupportedCount}，信任 ${report.trustedCount}（${report.elapsedMs}ms）`,
  );

  for (const err of report.errors) {
    const loc = err.span !== undefined ? `${err.span.file}:${err.span.startLine}:${err.span.startCol} ` : "";
    lines.push(`[${err.code}] ${loc}${err.message}`);
  }

  for (const fn of report.functions) {
    if (fn.status === "verified") {
      lines.push(`  ✓ ${fn.fnKey} [${fn.level}/${fn.encoding}] (${fn.goals.length} 目标，${fn.elapsedMs}ms)`);
      continue;
    }
    if (fn.status === "trusted") {
      lines.push(`  ~ ${fn.fnKey} [@trusted]`);
      continue;
    }
    if (fn.status === "unsupported") {
      for (const e of fn.errors) {
        const loc = e.span !== undefined ? `${e.span.file}:${e.span.startLine}:${e.span.startCol}` : fn.fnKey;
        lines.push(`  ✗ [${e.code}] ${loc} — ${e.message}`);
      }
      continue;
    }
    for (const g of fn.goals) {
      if (g.status === "verified") continue;
      const loc = `${g.span.file}:${g.span.startLine}:${g.span.startCol}`;
      if (g.status === "falsified") {
        lines.push(`  ✗ [FV_GOAL_FALSIFIED] ${loc} — ${g.label} (${g.kind})`);
        if (g.counterexample !== undefined) {
          const inpEntries = Object.entries(g.counterexample.inputs);
          if (inpEntries.length > 0) {
            lines.push("      反例输入：");
            for (const [k, v] of inpEntries) lines.push(`        ${k} = ${v}`);
          }
          const stEntries = Object.entries(g.counterexample.stateAtGoal);
          if (stEntries.length > 0) {
            lines.push(`      失败点状态（第 ${g.span.startLine} 行）：`);
            for (const [k, v] of stEntries) lines.push(`        ${k} = ${v}`);
          }
        }
      } else {
        lines.push(`  ? [${g.status === "timeout" ? "FV_SOLVER_TIMEOUT" : "FV_SOLVER_UNKNOWN"}] ${loc} — ${g.label} (${g.reasonUnknown ?? g.status})`);
      }
    }
  }

  if (report.tcb_assumptions.length > 0) {
    if (showTcbReport) {
      lines.push(`\nTCB 可信基审计清单（共 ${report.tcb_assumptions.length} 项）：`);
      for (const t of report.tcb_assumptions) {
        lines.push(`  - [${t.kind}] ${t.fnKey} (${t.span.file}:${t.span.startLine}:${t.span.startCol}) — "${t.reason}"`);
      }
    } else {
      lines.push(`  提示：本次验证包含 ${report.tcb_assumptions.length} 项 TCB 假设，使用 --tcb-report 查看完整审计表。`);
    }
  }

  return lines.join("\n");
}

/** `jenny verify` CLI 入口 */
export async function runVerifyCli(args: readonly string[]): Promise<number> {
  const opts = parseVerifyArgs(args);
  const report = await verifyProgram(opts);
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const text = formatVerificationReportText(report, opts.tcbReport ?? false);
    if (report.exitCode === 0) {
      console.log(text);
    } else {
      console.error(text);
    }
  }
  return report.exitCode;
}
