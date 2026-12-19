// ============================================================================
// fv/index —— `jenny verify` 独立形式化验证子命令入口（FVM-2/3a；P-41 / §6.2）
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
  Z3IncrementalSession,
  probeZ3,
} from "./solver_proc.ts";
import { buildTcbSummary, formatTcbReportLines } from "./tcb.ts";
import type {
  FunctionVerifyReport,
  FunctionVerifyStatus,
  FvDiagnostic,
  FvWarning,
  GoalReport,
  InlineRecord,
  StructVerifyReport,
  StructVerifyStatus,
  TcbEntry,
  TcbSummary,
  VacuityStatus,
  VerificationReport,
  VerificationStatus,
  VerifyLevel,
  VerifyOptions,
} from "./types.ts";
import {
  isBlockingVacuityWarning,
  resolveTopVerificationStatus,
  runVacuityCheckOnSession,
  shouldRunVacuityCheck,
} from "./vacuity.ts";
import { generatePassiveVc } from "./vcgen.ts";
import type { VirExpr, VirFn, VirStmt, VirType } from "./vir.ts";
import type { CalleeVerifyOutcome } from "./vir_ctx.ts";
import { analyzeProgramForVerify, lowerPlannedTarget } from "./vir_lower.ts";

export type {
  FunctionVerifyReport,
  FvDiagnostic,
  FvWarning,
  GoalReport,
  InlineRecord,
  StructVerifyReport,
  TcbEntry,
  TcbSummary,
  VacuityStatus,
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
  let denyVacuous = false;
  let json = false;
  let parseError: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === "--all") {
      all = true;
    } else if (a === "--tcb-report") {
      tcbReport = true;
    } else if (a === "--deny-vacuous") {
      denyVacuous = true;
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
    ...(denyVacuous ? { denyVacuous } : {}),
    ...(json ? { json } : {}),
    ...(parseError !== undefined ? { parseError } : {}),
  };
}

// ============================================================================
// 设计卡 FC-10（Q1=A）：校验 never 仅出现在顶层函数返回类型，其余位置一律失败关闭
// ============================================================================

function virTypeContainsNever(ty: VirType): boolean {
  switch (ty.kind) {
    case "never":
      return true;
    case "slice":
    case "array":
    case "array_storage":
      return virTypeContainsNever(ty.elem);
    case "option":
      return virTypeContainsNever(ty.inner);
    case "tuple":
      return ty.items.some(virTypeContainsNever);
    case "struct":
      return ty.fields.some((f) => virTypeContainsNever(f.ty));
    case "enum":
      return ty.variants.some((v) => v.payload.some(virTypeContainsNever));
    default:
      return false;
  }
}

function virExprContainsNever(e: VirExpr): boolean {
  switch (e.kind) {
    case "int_lit":
    case "math_int":
    case "bool_lit":
    case "char_lit":
      return false;
    case "var":
    case "opaque_dummy":
      return virTypeContainsNever(e.ty);
    case "unary":
    case "int_wrap":
      return virTypeContainsNever(e.ty) || virExprContainsNever(e.operand);
    case "binary":
      return virTypeContainsNever(e.ty) || virExprContainsNever(e.left) || virExprContainsNever(e.right);
    case "cast":
      return (
        virTypeContainsNever(e.ty) ||
        virTypeContainsNever(e.fromTy) ||
        virTypeContainsNever(e.toTy) ||
        virExprContainsNever(e.operand)
      );
    case "ite":
      return (
        virTypeContainsNever(e.ty) ||
        virExprContainsNever(e.cond) ||
        virExprContainsNever(e.thenExpr) ||
        virExprContainsNever(e.elseExpr)
      );
    case "adt_ctor":
      return virTypeContainsNever(e.ty) || e.args.some(virExprContainsNever);
    case "adt_field":
      return virTypeContainsNever(e.ty) || virExprContainsNever(e.target);
    case "adt_is":
      return virExprContainsNever(e.target);
    case "array_select":
      return virTypeContainsNever(e.ty) || virExprContainsNever(e.array) || virExprContainsNever(e.index);
    case "array_store":
      return (
        virTypeContainsNever(e.ty) ||
        virExprContainsNever(e.array) ||
        virExprContainsNever(e.index) ||
        virExprContainsNever(e.value)
      );
    case "array_const":
      return virTypeContainsNever(e.ty) || virTypeContainsNever(e.elemTy) || virExprContainsNever(e.value);
    case "uf_call":
      return (
        virTypeContainsNever(e.ty) ||
        e.argTys.some(virTypeContainsNever) ||
        e.args.some(virExprContainsNever)
      );
    case "bit_op":
      return virTypeContainsNever(e.ty) || e.args.some(virExprContainsNever);
  }
}

function validateStmtsNoNever(
  stmts: readonly VirStmt[],
  fnIsNeverRet: boolean,
  inInlineScope: boolean,
): { readonly reason: string; readonly span: VirFn["span"] } | null {
  for (const st of stmts) {
    switch (st.kind) {
      case "decl":
        if (virTypeContainsNever(st.ty) || virExprContainsNever(st.init)) {
          return { reason: `局部声明 \`${st.name}\` 含 never 类型`, span: st.span };
        }
        break;
      case "assign":
        if (virExprContainsNever(st.value)) {
          return { reason: `赋值目标 \`${st.target}\` 右值含 never 类型`, span: st.span };
        }
        break;
      case "havoc":
        for (const t of st.targets) {
          if (virTypeContainsNever(t.ty)) {
            return { reason: `调用返回值或 havoc 变量 \`${t.name}\` 含 never 类型`, span: st.span };
          }
        }
        break;
      case "assert":
        if (virExprContainsNever(st.goal.expr)) {
          return { reason: `断言目标 \`${st.goal.label}\` 含 never 类型`, span: st.goal.span };
        }
        break;
      case "assume":
        if (virExprContainsNever(st.expr)) {
          return { reason: "路径 assume 表达式含 never 类型", span: st.span };
        }
        break;
      case "if": {
        if (virExprContainsNever(st.cond)) {
          return { reason: "if 条件表达式含 never 类型", span: st.span };
        }
        const tBad = validateStmtsNoNever(st.thenStmts, fnIsNeverRet, inInlineScope);
        if (tBad !== null) return tBad;
        const eBad = validateStmtsNoNever(st.elseStmts, fnIsNeverRet, inInlineScope);
        if (eBad !== null) return eBad;
        break;
      }
      case "block": {
        const bBad = validateStmtsNoNever(st.stmts, fnIsNeverRet, inInlineScope);
        if (bBad !== null) return bBad;
        break;
      }
      case "inline_scope": {
        if (st.retTy !== null && virTypeContainsNever(st.retTy)) {
          return { reason: "有界内联被调函数返回类型含 never", span: st.span };
        }
        const iBad = validateStmtsNoNever(st.body, fnIsNeverRet, true);
        if (iBad !== null) return iBad;
        break;
      }
      case "while": {
        const cBad = validateStmtsNoNever(st.condStmts, fnIsNeverRet, inInlineScope);
        if (cBad !== null) return cBad;
        if (virExprContainsNever(st.cond)) {
          return { reason: "while 条件表达式含 never 类型", span: st.span };
        }
        for (const inv of st.invariants) {
          if (virExprContainsNever(inv.expr) || (inv.wf !== undefined && inv.wf !== null && virExprContainsNever(inv.wf))) {
            return { reason: "循环 invariant 含 never 类型", span: inv.span };
          }
        }
        for (const dec of st.decreases ?? []) {
          if (virExprContainsNever(dec.expr) || (dec.wf !== undefined && dec.wf !== null && virExprContainsNever(dec.wf))) {
            return { reason: "循环 decreases 含 never 类型", span: dec.span };
          }
        }
        const bBad = validateStmtsNoNever(st.body, fnIsNeverRet, inInlineScope);
        if (bBad !== null) return bBad;
        break;
      }
      case "for_range": {
        if (virTypeContainsNever(st.itemTy)) {
          return { reason: "for 循环变量类型含 never", span: st.span };
        }
        const lBad = validateStmtsNoNever(st.loStmts, fnIsNeverRet, inInlineScope);
        if (lBad !== null) return lBad;
        const hBad = validateStmtsNoNever(st.hiStmts, fnIsNeverRet, inInlineScope);
        if (hBad !== null) return hBad;
        if (virExprContainsNever(st.lo) || virExprContainsNever(st.hi)) {
          return { reason: "for 区间端点含 never 类型", span: st.span };
        }
        for (const inv of st.invariants) {
          if (virExprContainsNever(inv.expr) || (inv.wf !== undefined && inv.wf !== null && virExprContainsNever(inv.wf))) {
            return { reason: "for 循环 invariant 含 never 类型", span: inv.span };
          }
        }
        for (const dec of st.decreases ?? []) {
          if (virExprContainsNever(dec.expr) || (dec.wf !== undefined && dec.wf !== null && virExprContainsNever(dec.wf))) {
            return { reason: "for 循环 decreases 含 never 类型", span: dec.span };
          }
        }
        const bBad = validateStmtsNoNever(st.body, fnIsNeverRet, inInlineScope);
        if (bBad !== null) return bBad;
        break;
      }
      case "return":
        if (!inInlineScope && fnIsNeverRet && st.value !== null) {
          return { reason: "-> never 函数体中存在带值 return/尾表达式", span: st.span };
        }
        if (st.value !== null && virExprContainsNever(st.value)) {
          return { reason: "return 表达式含 never 类型", span: st.span };
        }
        break;
      case "break":
      case "continue":
        break;
    }
  }
  return null;
}

export function validateNeverReturnOnly(fn: VirFn): FvDiagnostic | null {
  const fail = (reason: string, span: VirFn["span"]): FvDiagnostic => ({
    code: "FV_UNSUPPORTED_CONSTRUCT",
    message: `Phase 1 仅支持 \`never\` 作为函数顶层返回类型（${reason}）`,
    span,
    fnKey: fn.fnKey,
  });

  for (const p of fn.params) {
    if (virTypeContainsNever(p.ty)) return fail(`形参 \`${p.name}\` 含 never 类型`, p.span);
  }
  for (const r of fn.roots) {
    if (virTypeContainsNever(r.elem)) return fail(`底层存储根 \`${r.root}\` 元素含 never 类型`, fn.span);
  }
  for (const uf of fn.ufDecls) {
    if (virTypeContainsNever(uf.retTy) || uf.argTys.some(virTypeContainsNever)) {
      return fail(`未解释函数 \`${uf.name}\` 签名含 never 类型`, fn.span);
    }
  }
  for (const def of fn.adtDefs) {
    for (const ctor of def.ctors) {
      for (const f of ctor.fields) {
        if (virTypeContainsNever(f.ty)) return fail(`ADT \`${def.displayName}\` 字段 \`${f.fieldName}\` 含 never 类型`, fn.span);
      }
    }
  }
  for (const req of fn.requires) {
    if (virExprContainsNever(req.expr)) return fail("requires 子句含 never 类型", req.span);
  }
  for (const ens of fn.ensures) {
    if (virExprContainsNever(ens.expr)) return fail("ensures 子句含 never 类型", ens.span);
  }
  for (const dec of fn.decreases ?? []) {
    if (virExprContainsNever(dec.expr)) return fail("decreases 子句含 never 类型", dec.span);
  }
  const bodyBad = validateStmtsNoNever(fn.body, fn.retTy.kind === "never", false);
  if (bodyBad !== null) return fail(bodyBad.reason, bodyBad.span);
  return null;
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
  readonly tcbEntries: readonly TcbEntry[];
  readonly inlineRecords: readonly InlineRecord[];
  readonly structs?: readonly StructVerifyReport[];
  readonly denyVacuous?: boolean;
  readonly errors: readonly FvDiagnostic[];
}): VerificationReport {
  let verifiedCount = 0;
  let falsifiedCount = 0;
  let unknownCount = 0;
  let unsupportedCount = 0;
  let trustedCount = 0;
  let vacuousCount = 0;
  let vacuousDeniedCount = 0;
  const allWarnings: FvWarning[] = [];
  for (const fn of params.functions) {
    if (fn.status === "verified") verifiedCount += 1;
    else if (fn.status === "falsified") falsifiedCount += 1;
    else if (fn.status === "inconclusive") unknownCount += 1;
    else if (fn.status === "unsupported") unsupportedCount += 1;
    else if (fn.status === "trusted") trustedCount += 1;
    if (fn.vacuityStatus === "vacuous") vacuousCount += 1;
    for (const w of fn.warnings ?? []) {
      allWarnings.push(w);
      if (isBlockingVacuityWarning(w)) vacuousDeniedCount += 1;
    }
  }
  const tcb = buildTcbSummary(params.tcbEntries, params.inlineRecords);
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
    warningCount: allWarnings.length,
    vacuousCount,
    vacuousDeniedCount,
    ...(params.denyVacuous ? { denyVacuous: true } : {}),
    elapsedMs: params.elapsedMs,
    functions: params.functions,
    tcb_assumptions: params.tcbEntries,
    tcb,
    ...(params.structs !== undefined && params.structs.length > 0 ? { structs: params.structs } : {}),
    warnings: allWarnings,
    errors: params.errors,
  };
}

/** 独立形式化验证编程入口（按调用图被调优先拓扑序逐函数降级+Z3求解，零模块级状态） */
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
      tcbEntries: [],
      inlineRecords: [],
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
      tcbEntries: [],
      inlineRecords: [],
      errors: [
        {
          code: "FV_INVALID_ARGS",
          message:
            "用法：jenny verify <file-or-dir> [--level=panic_free|contracts|full] [--all] [--fn <name>] [--target-bits=32|64] [--timeout-ms=<n>] [--rlimit=<n>] [--z3-bin=<path>] [--tcb-report] [--deny-vacuous] [--json]",
        },
      ],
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
      tcbEntries: [],
      inlineRecords: [],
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
      tcbEntries: [],
      inlineRecords: [],
      errors: [{ code: "FV_TARGET_NOT_FOUND", message: `目录中未找到 .jn/.jni 源文件：${opts.target}` }],
    });
  }

  const allStaticErrors: FvDiagnostic[] = [];
  const allTopErrors: FvDiagnostic[] = [];
  const allTcb: TcbEntry[] = [];
  const allInlines: InlineRecord[] = [];
  const fnReports: FunctionVerifyReport[] = [];
  const structReports: StructVerifyReport[] = [];

  // 1. 前置类型/所有权检查 + 调用图分析（若任一入口静态检查失败，立即中止并返回退出码 1）
  const analyzedEntries: ReturnType<typeof analyzeProgramForVerify>[] = [];
  for (const entry of entryFiles) {
    const checked = prepareCheckedCoreProgram(entry, { targetPtrBytes });
    if (checked.totalErrors > 0) {
      allStaticErrors.push(...collectStaticDiagnostics(checked.checks));
      continue;
    }
    const cachedProviderTable = checked.pkg?.implProviderTables?.[targetPtrBytes];
    const analysis = analyzeProgramForVerify({
      coreFiles: checked.coreFiles,
      blueprintFiles: checked.blueprintFiles,
      entryBlueprintFiles: checked.entryBlueprintFiles,
      targetBits,
      ...(opts.level !== undefined ? { levelOverride: opts.level } : {}),
      verifyAll: opts.all ?? false,
      ...(opts.fn !== undefined ? { filterFn: opts.fn } : {}),
      ...(cachedProviderTable !== undefined ? { providerTable: cachedProviderTable } : {}),
    });
    allTopErrors.push(...analysis.callPlan.topErrors);
    analyzedEntries.push(analysis);
  }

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
      tcbEntries: allTcb,
      inlineRecords: allInlines,
      errors: [...allStaticErrors, ...allTopErrors],
    });
  }

  // 2. Z3 按需延迟探测（显式传 --z3-bin 时先行探测校验）
  let z3Version: string | null = null;
  let z3Path: string | null = null;
  let z3Probed = false;

  const ensureZ3 = (): { readonly ok: true; readonly bin: string } | { readonly ok: false; readonly err: FvDiagnostic } => {
    if (z3Probed && z3Path !== null) return { ok: true, bin: z3Path };
    z3Probed = true;
    const z3 = probeZ3(opts.z3Bin !== undefined ? { z3Bin: opts.z3Bin } : {});
    z3Version = z3.versionString;
    z3Path = z3.binPath;
    if (!z3.ok) {
      return { ok: false, err: { code: z3.code, message: z3.message } };
    }
    return { ok: true, bin: z3.binPath! };
  };

  if (opts.z3Bin !== undefined) {
    const z3Check = ensureZ3();
    if (!z3Check.ok) {
      return makeReport({
        target: opts.target,
        targetBits,
        z3Version,
        z3Path,
        status: "solver_error",
        exitCode: 2,
        elapsedMs: Date.now() - t0,
        functions: fnReports,
        tcbEntries: allTcb,
        inlineRecords: allInlines,
        errors: [...allTopErrors, z3Check.err],
      });
    }
  }

  // 3. 按被调优先拓扑序逐函数降级 + Z3 增量求解，实时维护 calleeOutcomes 供调用方精确记 TCB
  for (const analysis of analyzedEntries) {
    const calleeOutcomes = new Map<string, CalleeVerifyOutcome>();

    for (const target of analysis.callPlan.orderedTargets) {
      const fnT0 = Date.now();
      const item = lowerPlannedTarget(target, analysis, calleeOutcomes);

      if (item.outcome.kind === "trusted") {
        allTcb.push(item.outcome.tcb);
        calleeOutcomes.set(item.fnKey, { status: "trusted", level: item.level });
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
          warnings: [],
          vacuityStatus: "skipped",
        });
        continue;
      }

      if (item.outcome.kind === "error") {
        calleeOutcomes.set(item.fnKey, { status: "unsupported", level: item.level });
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
          warnings: [],
          vacuityStatus: "skipped",
        });
        continue;
      }

      const vir = item.outcome.vir;
      // 设计卡 FC-10（Q1=A）：拦截非顶层返回位的 never，确保绝不在后续通道触发内部断言
      const neverErr = validateNeverReturnOnly(vir);
      if (neverErr !== null) {
        calleeOutcomes.set(item.fnKey, { status: "unsupported", level: item.level });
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
          errors: [neverErr],
          warnings: [],
          vacuityStatus: "skipped",
        });
        continue;
      }

      allTcb.push(...vir.tcbEntries);
      allInlines.push(...vir.inlineRecords);

      const cfg = cutLoopsToCfg(vir);
      const vc = generatePassiveVc(cfg);
      const smt = emitSmtScript(vc);
      const needsVacuity = shouldRunVacuityCheck(vc);

      if (smt.goals.length === 0) {
        let vacStatus: VacuityStatus = "skipped";
        let vacWarnings: readonly FvWarning[] = [];
        let vacElapsedMs: number | undefined;
        // 零目标路径（如无 invariant 的 -> never 带 ensures）：按需探测 Z3；无 Z3 时仅记 inconclusive，绝不把整份报告判 solver_error
        if (needsVacuity) {
          const z3Check = ensureZ3();
          if (!z3Check.ok) {
            vacStatus = "inconclusive";
          } else {
            const session = new Z3IncrementalSession(
              { z3Bin: z3Check.bin, timeoutMs, rlimit },
              smt.preambleLines,
            );
            try {
              const vacRes = await runVacuityCheckOnSession(vc, session);
              vacStatus = vacRes.vacuityStatus;
              vacWarnings = vacRes.warnings;
              vacElapsedMs = vacRes.elapsedMs;
            } finally {
              session.close();
            }
          }
        }
        calleeOutcomes.set(item.fnKey, { status: "verified", level: item.level });
        fnReports.push({
          fnKey: item.fnKey,
          moduleKey: item.moduleKey,
          name: item.name,
          span: item.span,
          level: item.level,
          encoding: smt.encoding,
          status: "verified",
          elapsedMs: Date.now() - fnT0,
          goals: [],
          errors: [],
          warnings: vacWarnings,
          vacuityStatus: vacStatus,
          ...(vacElapsedMs !== undefined ? { vacuityElapsedMs: vacElapsedMs } : {}),
          ...(vir.inlineRecords.length > 0 ? { inlinedHelpers: vir.inlineRecords } : {}),
        });
        continue;
      }

      const z3Check = ensureZ3();
      if (!z3Check.ok) {
        return makeReport({
          target: opts.target,
          targetBits,
          z3Version,
          z3Path,
          status: "solver_error",
          exitCode: 2,
          elapsedMs: Date.now() - t0,
          functions: fnReports,
          tcbEntries: allTcb,
          inlineRecords: allInlines,
          structs: structReports,
          ...(opts.denyVacuous ? { denyVacuous: true } : {}),
          errors: [...allTopErrors, z3Check.err],
        });
      }

      const session = new Z3IncrementalSession(
        { z3Bin: z3Check.bin, timeoutMs, rlimit },
        smt.preambleLines,
      );
      const rawResults = [];
      let vacStatus: VacuityStatus = "skipped";
      let vacWarnings: readonly FvWarning[] = [];
      let vacElapsedMs: number | undefined;
      try {
        for (const g of smt.goals) {
          rawResults.push(await session.queryGoal(g.goal.id, g.assertionLine));
        }
        const allGoalsVerified = rawResults.every((r) => r.status === "verified");
        if (allGoalsVerified && needsVacuity) {
          const vacRes = await runVacuityCheckOnSession(vc, session);
          vacStatus = vacRes.vacuityStatus;
          vacWarnings = vacRes.warnings;
          vacElapsedMs = vacRes.elapsedMs;
        }
      } finally {
        session.close();
      }

      const goalReports: GoalReport[] = [];
      let hasFalsified = false;
      let hasInconclusive = false;

      for (let i = 0; i < smt.goals.length; i += 1) {
        const emittedGoal = smt.goals[i]!;
        const raw = rawResults[i]!;
        if (raw.status === "falsified") {
          hasFalsified = true;
          const ce =
            raw.rawModel !== undefined
              ? decodeCounterexample(raw.rawModel, vc, emittedGoal.goal)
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

      const fnStatus: FunctionVerifyStatus = hasFalsified
        ? "falsified"
        : hasInconclusive
          ? "inconclusive"
          : "verified";
      calleeOutcomes.set(item.fnKey, { status: fnStatus, level: item.level });
      fnReports.push({
        fnKey: item.fnKey,
        moduleKey: item.moduleKey,
        name: item.name,
        span: item.span,
        level: item.level,
        encoding: smt.encoding,
        status: fnStatus,
        elapsedMs: Date.now() - fnT0,
        goals: goalReports,
        errors: [],
        warnings: vacWarnings,
        vacuityStatus: vacStatus,
        ...(vacElapsedMs !== undefined ? { vacuityElapsedMs: vacElapsedMs } : {}),
        ...(vir.inlineRecords.length > 0 ? { inlinedHelpers: vir.inlineRecords } : {}),
      });
    }

    // 汇总 @verify struct 整体覆盖状态（第 0 步确认项 2：有遗漏或任一必验函数未证毕时绝不判 verified）
    for (const sp of analysis.callPlan.verifiedStructs) {
      const checked: string[] = [];
      let stStatus: StructVerifyStatus = sp.omittedFnKeys.length > 0 ? "partial" : "verified";
      for (const rk of sp.requiredFnKeys) {
        if (sp.omittedFnKeys.includes(rk)) continue;
        checked.push(rk);
        const out = calleeOutcomes.get(rk);
        if (out === undefined) {
          stStatus = "partial";
        } else if (out.status === "falsified") {
          stStatus = "falsified";
        } else if (out.status === "unsupported" && stStatus !== "falsified") {
          stStatus = "unsupported";
        } else if (out.status === "inconclusive" && stStatus !== "falsified" && stStatus !== "unsupported") {
          stStatus = "inconclusive";
        }
      }
      structReports.push({
        structKey: sp.info.declKey,
        name: sp.info.name,
        span: sp.info.span,
        level: sp.level,
        status: stStatus,
        checkedFunctions: checked,
        omittedFunctions: sp.omittedFnKeys,
      });
    }
  }

  // 4. 汇总顶层状态与退出码（优先级：falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1) > verified(0)）
  const hasUnsupported = allTopErrors.length > 0 || fnReports.some((f) => f.status === "unsupported");
  const hasFalsified = fnReports.some((f) => f.status === "falsified");
  const hasInconclusive = fnReports.some((f) => f.status === "inconclusive");
  let vacuousDeniedCount = 0;
  for (const f of fnReports) {
    for (const w of f.warnings ?? []) {
      if (isBlockingVacuityWarning(w)) vacuousDeniedCount += 1;
    }
  }
  const { status, exitCode } = resolveTopVerificationStatus({
    hasFalsified,
    hasUnsupported,
    hasInconclusive,
    denyVacuous: opts.denyVacuous ?? false,
    vacuousDeniedCount,
  });

  return makeReport({
    target: opts.target,
    targetBits,
    z3Version,
    z3Path,
    status,
    exitCode,
    elapsedMs: Date.now() - t0,
    functions: fnReports,
    tcbEntries: allTcb,
    inlineRecords: allInlines,
    structs: structReports,
    ...(opts.denyVacuous ? { denyVacuous: true } : {}),
    errors: allTopErrors,
  });
}

// ============================================================================
// 人类可读文本渲染 + CLI 主入口
// ============================================================================

export function formatVerificationReportText(report: VerificationReport, showTcbReport: boolean): string {
  const lines: string[] = [];
  const warnCount = report.warningCount ?? (report.warnings?.length ?? 0);
  const warnPart = warnCount > 0 ? `，警告 ${warnCount}` : "";
  lines.push(
    `jenny verify (${report.targetBits}-bit${report.z3Version !== null ? `, ${report.z3Version}` : ""})：状态=${report.status}，通过 ${report.verifiedCount}，证伪 ${report.falsifiedCount}，未决 ${report.unknownCount}，不支持 ${report.unsupportedCount}，信任 ${report.trustedCount}${warnPart}（${report.elapsedMs}ms）`,
  );

  for (const err of report.errors) {
    const loc = err.span !== undefined ? `${err.span.file}:${err.span.startLine}:${err.span.startCol} ` : "";
    lines.push(`[${err.code}] ${loc}${err.message}`);
  }

  if (report.structs !== undefined) {
    for (const s of report.structs) {
      const extra =
        s.omittedFunctions.length > 0
          ? `（未覆盖函数：${s.omittedFunctions.join(", ")}）`
          : `（已核函数 ${s.checkedFunctions.length} 个）`;
      lines.push(`  [struct ${s.name}] 状态=${s.status} [${s.level}] ${extra}`);
    }
  }

  for (const fn of report.functions) {
    if (fn.status === "verified") {
      const vacTag = fn.vacuityStatus === "inconclusive" ? " [空洞检测未决]" : "";
      lines.push(`  ✓ ${fn.fnKey} [${fn.level}/${fn.encoding}] (${fn.goals.length} 目标，${fn.elapsedMs}ms)${vacTag}`);
      for (const w of fn.warnings ?? []) {
        const loc = `${w.span.file}:${w.span.startLine}:${w.span.startCol}`;
        const exemptPart = w.exemptReason !== undefined ? ` [豁免: ${w.exemptReason}]` : "";
        lines.push(`    ⚠ [${w.code}] ${loc}${exemptPart} — ${w.message}`);
        if (w.tcbAttribution !== undefined && w.tcbAttribution.length > 0) {
          for (const t of w.tcbAttribution) {
            const calleePart = t.calleeFnKey !== undefined ? ` -> ${t.calleeFnKey}` : "";
            lines.push(
              `        TCB 归因：[${t.kind}] ${t.fnKey}${calleePart} (${t.span.file}:${t.span.startLine}:${t.span.startCol}) — "${t.reason}"`,
            );
          }
        }
      }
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

  lines.push(...formatTcbReportLines(report.tcb, showTcbReport));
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
