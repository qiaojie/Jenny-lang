// ============================================================================
// backend/js/corpus —— 参考执行的语料单元与检查器结论（R5 / R6 共用）
//
// 语料：规范语料（compiler/tests/spec_corpus）、35 号、seed_10。检查器结论在进程内按
// jenny check 同序计算：解析、门禁、语义。
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { coreOf } from "../../core/lower.ts";
import { featureGate } from "../../frontend/feature_gate.ts";
import { importedParseDiagnostics, loadPackage, loadPackageFromMemory } from "../../module/package.ts";
import type { ModuleFile } from "../../frontend/surface_ast.ts";
import { blocksSema, checkMissingEnsures, checkMissingImpls, checkModule, checkPrivateInBlueprint, type GcPolicyOptions, isWarningCode } from "../../sema/check.ts";
import type { GcAuditMode } from "../../../runtime/gc_rt.ts";
import { type TestOutcome } from "./run.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..", "..");
const repo = join(compilerDir, "..");

export interface Unit {
  readonly id: string;
  readonly corpus: "spec_corpus" | "35 号" | "seed_10";
  readonly files: readonly { name: string; text: string }[];
  /** 单元是否为“规则尚未实现”的反例（现行检查器放行属预期） */
  readonly knownGap: boolean;
  /**
   * S5b0（S5 设计 §3.3“装载”）：单元在磁盘上的位置——目录单元为目录、单文件单元为文件。
   * 有它时按 jenny check 同样的方式以入口文件装载包（子目录模块、依赖包的 .jni），探针等内存单元没有
   */
  readonly src?: string;
}

export type Verdict = "accepted" | "rejected" | "vnext" | "parse";


// ---- 语料收集 --------------------------------------------------------------------

export function specCorpus(): Unit[] {
  const root = join(compilerDir, "tests", "spec_corpus");
  const out: Unit[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        const main = join(p, "case.jn");
        if (existsSync(main)) {
          const files = readdirSync(p)
            .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
            .map((f) => ({ name: f, text: readFileSync(join(p, f), "utf8") }));
          out.push({ ...unitOf(relative(root, p).replace(/\\/g, "/"), files), src: p });
        } else walk(p);
      } else if (name.endsWith(".jn")) {
        out.push({ ...unitOf(relative(root, p).replace(/\\/g, "/"), [{ name, text: readFileSync(p, "utf8") }]), src: p });
      }
    }
  };
  walk(root);
  return out;
}

function unitOf(id: string, files: { name: string; text: string }[]): Unit {
  const main = files.find((f) => f.name === "case.jn") ?? files[0];
  const head = main?.text ?? "";
  const mode = /^\/\/\s*mode:\s*(\S+)/m.exec(head)?.[1] ?? "";
  const isNeg = /^\/\/\s*case:\s*[EW]\d{4}-N/m.test(head);
  return { id, corpus: "spec_corpus", files, knownGap: isNeg && (mode === "gap" || mode === "known") };
}

/** 围栏信息串：`mode=<…> expect=<…>` 之后可带其他属性（如运行级驱动 `rt=<名>`，S2.2-4）；漏掉它们会让单元悄悄退出 ref_exec / fuzz / E34 */
export function corpus35(): Unit[] {
  const text = readFileSync(join(repo, "docs", "design", "specs", "tests", "35_k0_axiom_examples.md"), "utf8");
  const out: Unit[] = [];
  for (const m of text.matchAll(/^```jenny k0 (\S+) mode=(\S+) expect=(\S+)(?: [^\n]*)?\n([\s\S]*?)^```/gm)) {
    const [, id = "", mode = "", expect = "", body = ""] = m;
    out.push({
      id,
      corpus: "35 号",
      files: [{ name: `${id}.jn`, text: body }],
      knownGap: mode !== "run" && expect !== "-",
    });
  }
  return out;
}

export function seed10(): Unit[] {
  const root = join(repo, "benchmarks", "seed_10");
  return readdirSync(root)
    .sort()
    .map((d) => ({
      id: d,
      corpus: "seed_10" as const,
      files: readdirSync(join(root, d))
        .filter((f) => f.endsWith(".jn") || f.endsWith(".jni"))
        .map((f) => ({ name: f, text: readFileSync(join(root, d, f), "utf8") })),
      knownGap: false,
    }));
}

// ---- 检查器结论（R2a：磁盘与内存单元统一经 loadPackage / loadPackageFromMemory → CanonicalModule） -------------------

export function checkerVerdict(
  u: Unit,
  gcOpts?: GcPolicyOptions,
): { verdict: Verdict; codes: string[]; asts: ModuleFile[]; warnings: string[] } {
  const codes: string[] = [];
  const asts: ModuleFile[] = [];
  const stemOf = (n: string): string => n.replace(/\.(jn|jni)$/, "");
  const diskPath = (name: string): string | null =>
    u.src === undefined ? null : u.files.length === 1 && !statSync(u.src).isDirectory() ? u.src : join(u.src, name);

  // 按模块干归并：同干 .jni + .jn 只经 CanonicalModule 装载检查一次（优先取 .jn 为入口，与 jenny check 同口径）
  const entryByStem = new Map<string, string>();
  for (const f of u.files) {
    if (!f.name.endsWith(".jn") && !f.name.endsWith(".jni")) continue;
    const st = stemOf(f.name);
    const prev = entryByStem.get(st);
    if (prev === undefined || (prev.endsWith(".jni") && f.name.endsWith(".jn"))) {
      entryByStem.set(st, f.name);
    }
  }

  const hasManifest = u.files.some((f) => f.name === "Tapestry.toml" || f.name.endsWith("/Tapestry.toml"));
  const loadedPkgs: { readonly entryName: string; readonly pkg: ReturnType<typeof loadPackage>; readonly passPkg: boolean }[] = [];
  for (const entryName of entryByStem.values()) {
    const dp = diskPath(entryName);
    const pkg = dp !== null
      ? loadPackage(dp)
      : loadPackageFromMemory({
          entryName,
          files: u.files,
          preserveFileNames: !hasManifest,
          allowStdMount: hasManifest,
        });
    const entry = pkg.entry;
    if (entry === null || (entry.parseDiags?.length ?? 0) > 0 || importedParseDiagnostics(pkg).length > 0) {
      return { verdict: "parse", codes: ["E0105"], asts, warnings: [] };
    }
    const rawSurfaces: ModuleFile[] = [
      ...(entry.bpFile != null ? [entry.bpFile] : []),
      ...(entry.implFile != null ? [entry.implFile] : []),
      ...(entry.canonical?.testSegs ?? []),
    ];
    for (const s of rawSurfaces) {
      asts.push(s);
      if (featureGate(s).length > 0) {
        return { verdict: "vnext", codes: ["E0109"], asts, warnings: [] };
      }
    }
    loadedPkgs.push({ entryName, pkg, passPkg: dp !== null || hasManifest });
  }

  for (const { entryName, pkg, passPkg } of loadedPkgs) {
    const entry = pkg.entry!;
    const fileStem = stemOf(entryName).replace(/.*[\\/]/, "");
    for (const w of entry.parseWarnings ?? []) codes.push(w.code);
    const mainAst = (entry.canonical?.core ?? entry.file) as unknown as ModuleFile;
    const pkgArg = passPkg ? pkg : null;
    if (!passPkg) {
      if (entry.bpFile != null) {
        for (const d of checkPrivateInBlueprint(entry.bpFile)) codes.push(d.code);
      }
      for (const mm of entry.canonical?.pairDiagnostics ?? []) codes.push(mm.code);
    }
    for (const d of checkModule(mainAst, [], fileStem, pkgArg, false, gcOpts, 8, undefined, entry.spinDiags, !passPkg ? entry.canonical : undefined)) {
      codes.push(d.code);
    }
    for (const tSeg of entry.canonical?.testSegs ?? []) {
      const bpList = entry.bpFile != null ? [entry.bpFile] : [];
      for (const d of checkModule(tSeg, bpList, fileStem, pkgArg, false, gcOpts)) {
        codes.push(d.code);
      }
    }
    if (entry.bpFile != null && entry.implFile != null) {
      const extraCores = pkg.modules.map((m) => coreOf(m.file));
      for (const d of checkMissingImpls([entry.bpFile], [entry.implFile], extraCores)) codes.push(d.code);
      for (const d of checkMissingEnsures(entry.implFile, [entry.bpFile], extraCores)) codes.push(d.code);
    }
  }
  const errors = codes.filter((c) => !isWarningCode(c) && !blocksSema(c));
  // 告警码单列（T-20261117 D152：矩阵要能断言 W0201 这类告警出现 / 不出现；codes 仍只含错误码，各工具的判定口径不变）
  return { verdict: errors.length > 0 ? "rejected" : "accepted", codes: [...new Set(errors)], asts, warnings: [...new Set(codes.filter((c) => isWarningCode(c)))] };
}

/** 内存安全规则：其拒绝才参与差分（其余为语法、名字、契约、类型良构等，参考执行不判） */
export const MEMORY_CODES = new Set([
  "E0106", "E0201", "E0202", "E0203", "E0205", "E0207", "E0211", "E0214", "E0219", "E0220", "E0225", "E0226", "E0310",
]);

// ---- 执行结论 --------------------------------------------------------------------

/** 内存违例类结果（健全性判定所用） */
export const BAD: ReadonlySet<string> = new Set(["violation", "leak"]);

/**
 * S2.6-3（设计卡 §4.2 C）：判定一次参考执行结果是否为编译器/运行时 GC 审计违例（`GC_AUDIT_*`）。
 * 审计违例必须始终单列为 `auditDefect` 并硬失败，绝不混入 `rejectedBad`、`knownGap` 或 `CAPTURE_TAGS`/`captured`。
 */
export function isGcAuditViolation(o: TestOutcome): boolean {
  return o.kind === "violation" && /^\[GC_AUDIT_[A-Z_]+\]/.test(o.detail);
}

/** 一次单元运行集合里是否出现任意 `GC_AUDIT_*` 审计违例 */
export function hasGcAuditViolation(outcomes: readonly TestOutcome[]): boolean {
  return outcomes.some(isGcAuditViolation);
}

/** 提取 `outcomes` 中出现的所有 `GC_AUDIT_*` 标签（去重排序） */
export function gcAuditViolationTags(outcomes: readonly TestOutcome[]): string[] {
  const tags = new Set<string>();
  for (const o of outcomes) {
    if (!isGcAuditViolation(o)) continue;
    const m = /^\[(GC_AUDIT_[A-Z_]+)\]/.exec(o.detail);
    if (m?.[1] !== undefined) tags.add(m[1]);
  }
  return [...tags].sort();
}

/**
 * 一次运行是否算内存违例：`BAD` 类、不是桩的产物、且不是 `GC_AUDIT_*` 编译器/运行时审计违例；
 * P-38 Q16=A：静态检查通过的合法程序绝不应触发 `EXCLUSIVE_VIOLATION`，一旦触发即检查器别名健全性退化，恒判违例（且绝不进 `EXPECTED_INJECTED_FAULTS`）。
 * 台账 D103：外部函数桩返回 `undefined`，不是抽象机里真实存在的值，依赖它的 `READ_UNINIT` 不判违例（`TestOutcome.viaExtern`），
 * 这样的运行既不是干净也不是缺陷，单元归入“未验证”。
 */
export function isBad(o: TestOutcome): boolean {
  if (o.viaExtern === true || isGcAuditViolation(o)) return false;
  if (BAD.has(o.kind)) return true;
  return o.kind === "fault" && o.fault === "EXCLUSIVE_VIOLATION";
}

/** 设计卡 FC-5：故障注入 / 借用冲突算子允许的预期故障码白名单（仅对 accepted 变异体生效，绝不放行 rejected 或非白名单致命故障） */
export const EXPECTED_INJECTED_FAULTS: ReadonlySet<string> = new Set([
  "DIVIDE_BY_ZERO",
  "INDEX_OUT_OF_BOUNDS",
  "INTEGER_OVERFLOW",
  "BAD_LENGTH",
  "CONTRACT_VIOLATION",
  "FAULT_DURING_TEARDOWN",
  "RUNTIME_BORROW_VIOLATION",
]);

/** 判定是否为 `rc_only` + `--strict-gc-cycles` 域结束第 5 步预期的残余强环失败结果 */
export function isCycleLeakFail(o: TestOutcome): boolean {
  return o.kind === "fail" && o.detail.startsWith("GC_CYCLE_LEAK_DETECTED");
}

export interface UnitOutcomeOptions {
  /** 允许白名单内的预期故障（`EXPECTED_INJECTED_FAULTS`）视为该函数执行完成（仅限 fuzz 故障/冲突算子的 accepted 变异体，设计卡 FC-5） */
  readonly acceptExpectedFaults?: boolean;
  /** 允许 `rc_only` + `--strict-gc-cycles` 的预期环检出失败（`GC_CYCLE_LEAK_DETECTED`）视为该函数完成清理 */
  readonly acceptCycleLeak?: boolean;
}

/**
 * 单元的执行结论（2026-10-29 独立复验 M1；2026-10-30 验收 M6 增 "illtyped"）：任一运行
 * 违例或泄漏为 "bad"（内存健全性缺陷）；任一运行 illtyped 为 "illtyped"（类型健全性缺陷，
 * 检查器接受但参考执行报类型混淆）；否则每个函数与测试至少有一次运行为 pass 才为 "clean"；
 * 其余（含无任何运行）为 "unverified"；任一运行依赖外部桩结果（`viaExtern`，台账 D103）也是 "unverified"。
 * 无参调用保持 100% 既有语义；可选 `opts` 仅用于故障注入 / `rc_only` 差分模糊评估。
 */
export function unitOutcome(
  outcomes: readonly TestOutcome[],
  opts?: UnitOutcomeOptions,
): "bad" | "illtyped" | "clean" | "unverified" {
  if (outcomes.some(isBad)) return "bad";
  if (outcomes.some((o) => o.kind === "illtyped")) return "illtyped";
  if (outcomes.length === 0) return "unverified";
  // 台账 D103：任一运行的违例依赖外部桩结果（viaExtern）——这个单元的行为不能由参考执行确认，不算干净，也不是缺陷；
  // 别的输入组恰好通过也不改变这一点（桩的结果没有真实值，通过的那几组只是没走到桩）
  if (outcomes.some((o) => o.viaExtern === true)) return "unverified";
  const acceptFault = opts?.acceptExpectedFaults === true;
  const acceptCycle = opts?.acceptCycleLeak === true;
  const passed = new Map<string, boolean>();
  for (const o of outcomes) {
    const ok =
      o.kind === "pass" ||
      (acceptFault && o.kind === "fault" && o.fault !== undefined && EXPECTED_INJECTED_FAULTS.has(o.fault)) ||
      (acceptCycle && isCycleLeakFail(o));
    passed.set(o.name, (passed.get(o.name) ?? false) || ok);
  }
  return [...passed.values()].every((p) => p) ? "clean" : "unverified";
}

// ---- S2.6-3：差分 / 反例 / 模糊的纯函数分流（设计卡 §4.2 C，供 ref_exec / fuzz 与单测共用） ----

export type RefExecBucket =
  | "vnext"
  | "parse"
  | "auditDefect"
  | "acceptedClean"
  | "acceptedUnverified"
  | "soundness"
  | "typeSoundness"
  | "knownGap"
  | "rejectedBad"
  | "rejectedIlltyped"
  | "rejectedUnverified"
  | "suspectedFalseReject"
  | "nonMemoryReject";

/**
 * 主差分（`ref_exec`）单单元纯函数分流：
 *   1. `vnext` / `parse` 直接跳过；
 *   2. 任一运行出现 `GC_AUDIT_*`，不论检查器结论是接受、拒绝还是 `knownGap`，一律先分流进 `auditDefect`；
 *   3. 其余按既有差分矩阵归类。
 */
export function classifyRefExecUnit(
  verdict: Verdict,
  knownGap: boolean,
  codes: readonly string[],
  outcomes: readonly TestOutcome[],
): RefExecBucket {
  if (verdict === "vnext") return "vnext";
  if (verdict === "parse") return "parse";
  if (hasGcAuditViolation(outcomes)) return "auditDefect";
  const u = unitOutcome(outcomes);
  if (verdict === "accepted") {
    if (u === "clean") return "acceptedClean";
    if (u === "illtyped") return "typeSoundness";
    if (u === "unverified") return "acceptedUnverified";
    if (knownGap) return "knownGap";
    return "soundness";
  }
  if (u === "bad") return "rejectedBad";
  if (u === "illtyped") return "rejectedIlltyped";
  if (!codes.some((c) => MEMORY_CODES.has(c.slice(0, 5)))) return "nonMemoryReject";
  if (u === "unverified") return "rejectedUnverified";
  return "suspectedFalseReject";
}

export type NegClass =
  | "auditDefect"
  | "captured"
  | "otherViolation"
  | "minorOnly"
  | "otherFault"
  | "noConsequence"
  | "unrunnable";

/**
 * 反例运行级分流（`ref_exec --neg` / `--neg-arena`）：
 *   任一运行出现 `GC_AUDIT_*` 时一律优先判 `auditDefect`（绝不算 `captured`），无论 `captureTags` 内容如何。
 */
export function classifyNegOutcomes(
  outcomes: readonly TestOutcome[],
  captureTags: ReadonlySet<string>,
): { cls: NegClass; tags: string[]; note: string } {
  const auditTags = gcAuditViolationTags(outcomes);
  if (auditTags.length > 0) {
    return { cls: "auditDefect", tags: auditTags, note: "GC_AUDIT 编译器/运行时缺陷" };
  }
  const tags = new Set<string>();
  const other = new Set<string>();
  let minor = 0;
  let unrunnable = 0;
  for (const o of outcomes) {
    minor += o.minor ?? 0;
    if (o.kind === "illtyped") tags.add("illtyped");
    else if (o.kind === "violation" || o.kind === "leak") {
      const m = /^\[([A-Z_]+)\]/.exec(o.detail);
      const t = m?.[1] ?? (o.kind === "leak" ? "LEAK" : "违例");
      (captureTags.has(t) ? tags : other).add(t);
    } else if (o.kind === "fault") {
      const t = o.fault ?? "故障";
      (captureTags.has(t) ? tags : other).add(t);
    } else if (o.kind === "fail" || o.kind === "pass") {
      if (o.detail.includes("HandleError.Invalid") && captureTags.has("HandleError.Invalid")) tags.add("HandleError.Invalid");
      if (o.detail.includes("ArenaError.Invalid") && captureTags.has("ArenaError.Invalid")) tags.add("ArenaError.Invalid");
      if (o.detail.includes("ArenaError.Borrowed") && captureTags.has("ArenaError.Borrowed")) tags.add("ArenaError.Borrowed");
    } else if (o.kind === "unrunnable" || o.kind === "timeout") unrunnable += 1;
  }
  if (tags.size > 0) return { cls: "captured", tags: [...tags].sort(), note: [...other].sort().join("/") };
  if (other.size > 0) {
    const onlyFault = [...other].every((t) => !/^[A-Z_]+$/.test(t) || t === "INDEX_OUT_OF_BOUNDS" || t === "BORROW_COUNT_OVERFLOW");
    return { cls: onlyFault ? "otherFault" : "otherViolation", tags: [], note: [...other].sort().join("/") };
  }
  if (minor > 0) return { cls: "minorOnly", tags: [], note: `轻微事件 ${minor}` };
  // 有非泛型函数跑不了（生成器不支持的构造、超时）：同文件里别的函数通过不能说明反例的后果为零，归“不可执行”
  if (outcomes.length === 0 || unrunnable > 0) {
    return {
      cls: "unrunnable",
      tags: [],
      note: [
        ...new Set(
          outcomes
            .filter((o) => o.kind === "unrunnable" || o.kind === "timeout")
            .map((o) => o.detail.replace(/（[^（）]*\.jn:\d+）/, "").replace(/^[^：]*：/, "").slice(0, 30)),
        ),
      ].join("/"),
    };
  }
  return { cls: "noConsequence", tags: [], note: "" };
}

export type FuzzBucket =
  | "auditDefect"
  | "acceptedClean"
  | "acceptedUnverified"
  | "memoryDefect"
  | "typeDefect"
  | "rejectedBad"
  | "rejectedIlltyped"
  | "memRejectedUnverified"
  | "memRejectedClean"
  | "nonMemReject";

export interface FuzzEvalSummary {
  readonly verdict: "accepted" | "rejected";
  readonly memoryReject: boolean;
  readonly audit: TestOutcome | null;
  readonly bad: TestOutcome | null;
  readonly ill: TestOutcome | null;
  readonly unverified: boolean;
}

/**
 * 差分模糊（`fuzz.ts`）单变异体纯函数分流：
 *   `ev.audit !== null` 一律优先判 `auditDefect`（无论 `accepted` 还是 `rejected`，不进 `rejectedBad`）。
 */
export function classifyFuzzEval(ev: FuzzEvalSummary): FuzzBucket {
  if (ev.audit !== null) return "auditDefect";
  if (ev.verdict === "accepted") {
    if (ev.bad !== null) return "memoryDefect";
    if (ev.ill !== null) return "typeDefect";
    return ev.unverified ? "acceptedUnverified" : "acceptedClean";
  }
  if (ev.bad !== null) return "rejectedBad";
  if (ev.ill !== null) return "rejectedIlltyped";
  if (ev.memoryReject && ev.unverified) return "memRejectedUnverified";
  if (ev.memoryReject) return "memRejectedClean";
  return "nonMemReject";
}

/** 解析工具 CLI 的 `--gc-audit=<off|normal|stress>`（兼容空格分隔，默认 undefined 跟随运行时默认 `"normal"`） */
export function parseGcAuditCliArg(
  argv: readonly string[],
): { readonly ok: true; readonly mode: GcAuditMode | undefined } | { readonly ok: false; readonly error: string } {
  let mode: GcAuditMode | undefined;
  const isMode = (v: string): v is GcAuditMode => v === "off" || v === "normal" || v === "stress";
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--gc-audit") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        return { ok: false, error: "--gc-audit 缺少取值（可选：off | normal | stress）" };
      }
      if (!isMode(next)) {
        return { ok: false, error: `非法 --gc-audit 取值 "${next}"（可选：off | normal | stress）` };
      }
      mode = next;
      i += 1;
    } else if (a.startsWith("--gc-audit=")) {
      const val = a.slice("--gc-audit=".length);
      if (!isMode(val)) {
        return { ok: false, error: `非法 --gc-audit 取值 "${val}"（可选：off | normal | stress）` };
      }
      mode = val;
    }
  }
  return { ok: true, mode };
}
