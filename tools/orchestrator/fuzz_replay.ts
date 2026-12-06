#!/usr/bin/env node
// ============================================================================
// fuzz_replay —— 主控 fuzz 缺陷程序在指定源码树上重放判定（T-20261127-orch-fuzz-baseline-replay，A-gate）
//
// 用法：
//   node tools/orchestrator/fuzz_replay.ts --tree <树根> --manifest <defects.json> [--kinds soundness|audit] [--gc-audit <off|normal|stress>] --json <结果.json>
//   node tools/orchestrator/fuzz_replay.ts --tree <树根> --file <a.jn> [--file <b.jn> ...] --json <结果.json>
//
// 脚本随编排器走（基线导出树里不一定有它），判定一律用 --tree 那棵树**自己的**检查器与参考执行：
// 按绝对路径动态加载 <树根>/compiler/src/backend/js/corpus.ts 与 run.ts，逐条照抄 compiler/tools/fuzz.ts evaluate() 的口径——
//   内存单元（不带 src，同 fuzz withMain）→ checkerVerdict；接受才 load(asts, 50_000)，
//   逐函数 drive(·, k < VARIANTS)、逐测试 runOne，遇 isBad 即停；unitOutcome = bad → memory，illtyped → type。
// 复现 = 检查器接受 ∧ 参考执行出 bad 或 illtyped，并记下实测的类 cls（memory / type）。不按清单 kind 判：fuzz minimize() 只要
// “接受 ∧ (bad | ill)”就保留删除、分类沿用最小化前的结果，内存缺陷最小化后可能只剩 illtyped（第 0 步核对补充 1）。
// 两侧类是否一致由调用方（gates.ts triageFuzzDefects）判：基线侧要与待验侧实测的类一致才算基线既有。
// fuzz 记 skip 的情形（TyCoverageError、parse / vnext、load 抛异常）：parse / vnext 记 not_reproduced，抛异常记 error。
// 每条缺陷独立 try/catch（抛异常记 error）；树的接口加载失败或导出不全，整体写 { ok: false, reason } 并以 2 退出。
// --kinds audit（T-20261202-orch-wave2-friction）：只重放清单 auditDefects[]（GC 审计缺陷，程序未最小化），照抄 evaluate() 的审计口径——
//   检查器结论为 accepted 或 rejected 都装载（D334 类缺陷来自被拒程序），load 透传 gcAuditMode（不给 --gc-audit 时与 fuzz 默认同口径），
//   逐函数 / 逐测试运行，先查 isGcAuditViolation（复现，cls = audit），再查 isBad（停下，未复现）。
//   树没有 isGcAuditViolation 导出时只把审计条判 error（失败关闭），不连累内存 / 类型条。
// 一棵树一个进程：两棵树的模块图互不污染，超时由调用方（runner.runCommand）兜底。
// ============================================================================

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type DefectKind = "memory" | "type" | "audit";
export type ReplayGcPolicy = "cyclic" | "rc_only" | "forbid";
const REPLAY_GC_POLICIES: readonly string[] = ["cyclic", "rc_only", "forbid"];
export interface ReplayDefect {
  readonly id: string;
  readonly kind: DefectKind | "any";
  readonly files: readonly { name: string; text: string }[];
  /** FC-7：产自 rc_only / forbid 等非默认策略的缺陷保留原策略供忠实重放 */
  readonly gcPolicy?: ReplayGcPolicy;
  readonly strictGcCycles?: boolean;
}
export interface ReplayResult {
  readonly id: string;
  readonly kind: DefectKind | "any";
  /** reproduced：检查器接受且参考执行出同类缺陷；not_reproduced：检查器拒绝 / 干净 / 未验证 / 类不符；error：判定抛异常 */
  readonly verdict: "reproduced" | "not_reproduced" | "error";
  /** 复现时实测的类；未复现 / 出错为 null */
  readonly cls: DefectKind | null;
  /** 检查器结论与执行结论，如 "accepted/bad"、"rejected"、"accepted/clean" */
  readonly outcome: string;
  readonly detail: string;
}
export interface ReplayReport { readonly ok: boolean; readonly tree: string; readonly reason?: string; readonly results: ReplayResult[] }

/** fuzz.ts evaluate() 的参考执行预算 */
const STEP_BUDGET = 50_000;

function argList(argv: readonly string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) if (argv[i] === name && argv[i + 1] !== undefined) out.push(argv[++i]!);
  return out;
}

type AnyFn = (...a: never[]) => unknown;
interface TreeApi {
  checkerVerdict: (u: unknown, opts?: { gcPolicy?: string }) => { verdict: string; codes: string[]; asts: { span: { file: string } }[] };
  unitOutcome: (o: readonly unknown[]) => string;
  isBad: (o: unknown) => boolean;
  load: (inputs: unknown[], budget: number, ext?: unknown, opts?: { gcAuditMode?: string; gcPolicy?: string; strictGcCycles?: boolean }) => { tests: { name: string; fn: unknown }[] };
  collectDecls: (asts: unknown[]) => { fns: Map<string, unknown> };
  drive: (ld: unknown, decl: unknown, d: unknown, k: number) => { kind: string; detail: string };
  runOne: (ld: unknown, name: string, fn: unknown) => { kind: string; detail: string };
  VARIANTS: number;
  /** 旧树可能没有（审计条判 error） */
  isGcAuditViolation?: (o: unknown) => boolean;
}

export async function loadTreeApi(tree: string): Promise<TreeApi> {
  const corpusPath = join(tree, "compiler/src/backend/js/corpus.ts");
  const runPath = join(tree, "compiler/src/backend/js/run.ts");
  if (!existsSync(corpusPath) || !existsSync(runPath)) throw new Error("树里没有 compiler/src/backend/js/corpus.ts 或 run.ts：" + tree);
  const corpus = await import(pathToFileURL(corpusPath).href) as Record<string, unknown>;
  const run = await import(pathToFileURL(runPath).href) as Record<string, unknown>;
  const need: [Record<string, unknown>, string, string][] = [
    [corpus, "checkerVerdict", "function"], [corpus, "unitOutcome", "function"], [corpus, "isBad", "function"],
    [run, "load", "function"], [run, "collectDecls", "function"], [run, "drive", "function"], [run, "runOne", "function"], [run, "VARIANTS", "number"],
  ];
  const missing = need.filter(([m, k, ty]) => typeof m[k] !== ty).map(([, k]) => k);
  if (missing.length > 0) throw new Error("树的判定接口与 fuzz 口径不符，缺少导出：" + missing.join("、"));
  return {
    checkerVerdict: corpus["checkerVerdict"] as TreeApi["checkerVerdict"], unitOutcome: corpus["unitOutcome"] as TreeApi["unitOutcome"], isBad: corpus["isBad"] as TreeApi["isBad"],
    load: run["load"] as TreeApi["load"], collectDecls: run["collectDecls"] as TreeApi["collectDecls"], drive: run["drive"] as TreeApi["drive"], runOne: run["runOne"] as TreeApi["runOne"],
    VARIANTS: run["VARIANTS"] as number,
    ...(typeof corpus["isGcAuditViolation"] === "function" ? { isGcAuditViolation: corpus["isGcAuditViolation"] as (o: unknown) => boolean } : {}),
  };
}

/** 照抄 fuzz evaluate() 的审计判定：接受或拒绝都装载运行，遇审计违例即复现 */
function judgeAudit(api: TreeApi, d: ReplayDefect, gcAuditMode: string | undefined): ReplayResult {
  const base = { id: d.id, kind: d.kind, cls: null };
  const isAudit = api.isGcAuditViolation;
  if (isAudit === undefined) return { ...base, verdict: "error", outcome: "error", detail: "树的 corpus.ts 没有 isGcAuditViolation 导出，无法判定 GC 审计缺陷" };
  try {
    const unit = { id: "replay/" + d.id, corpus: "spec_corpus", files: d.files.map((f) => ({ name: f.name, text: f.text })), knownGap: false };
    const cv = d.gcPolicy !== undefined ? api.checkerVerdict(unit, { gcPolicy: d.gcPolicy }) : api.checkerVerdict(unit);
    if (cv.verdict !== "accepted" && cv.verdict !== "rejected") return { ...base, verdict: "not_reproduced", outcome: cv.verdict, detail: "检查器结论 " + cv.verdict + "（fuzz 记跳过）" };
    const asts = cv.asts;
    const loadOpts: { gcAuditMode?: string; gcPolicy?: string; strictGcCycles?: boolean } = {
      ...(gcAuditMode !== undefined ? { gcAuditMode } : {}),
      ...(d.gcPolicy !== undefined ? { gcPolicy: d.gcPolicy } : {}),
      ...(d.strictGcCycles === true ? { strictGcCycles: true } : {}),
    };
    const ld = api.load(asts.map((ast) => ({ file: ast.span.file, ast })), STEP_BUDGET, null, loadOpts);
    if (!Array.isArray(ld.tests)) throw new Error("load() 结果没有 tests 数组，与 fuzz 口径不符");
    const decls = api.collectDecls(asts);
    const check = (o: { kind: string; detail: string }): ReplayResult | "bad" | null => {
      if (isAudit(o)) return { ...base, cls: "audit", verdict: "reproduced", outcome: cv.verdict + "/audit", detail: o.detail };
      return api.isBad(o) ? "bad" : null;
    };
    for (const decl of decls.fns.values()) {
      for (let k = 0; k < api.VARIANTS; k++) {
        const r = check(api.drive(ld, decl, decls, k));
        if (r === "bad") return { ...base, verdict: "not_reproduced", outcome: cv.verdict + "/bad", detail: "参考执行先出健全性违例，未出审计违例" };
        if (r !== null) return r;
      }
    }
    for (const t of ld.tests) {
      const r = check(api.runOne(ld, t.name, t.fn));
      if (r === "bad") return { ...base, verdict: "not_reproduced", outcome: cv.verdict + "/bad", detail: "参考执行先出健全性违例，未出审计违例" };
      if (r !== null) return r;
    }
    return { ...base, verdict: "not_reproduced", outcome: cv.verdict + "/no-audit", detail: "检查器" + (cv.verdict === "accepted" ? "接受" : "拒绝") + "，参考执行未出审计违例" };
  } catch (e) {
    return { ...base, verdict: "error", outcome: "error", detail: "判定抛异常：" + String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 300) };
  }
}

/** 照抄 fuzz evaluate() 的单条判定 */
export function judgeOne(api: TreeApi, d: ReplayDefect, o: { gcAuditMode?: string } = {}): ReplayResult {
  if (d.kind === "audit") return judgeAudit(api, d, o.gcAuditMode);
  const base = { id: d.id, kind: d.kind, cls: null };
  try {
    // 内存单元：不带 src（fuzz withMain 去掉磁盘位置，checkerVerdict 以 pkg = null 运行）
    const unit = { id: "replay/" + d.id, corpus: "spec_corpus", files: d.files.map((f) => ({ name: f.name, text: f.text })), knownGap: false };
    const cv = d.gcPolicy !== undefined ? api.checkerVerdict(unit, { gcPolicy: d.gcPolicy }) : api.checkerVerdict(unit);
    if (cv.verdict !== "accepted") return { ...base, verdict: "not_reproduced", outcome: cv.verdict, detail: "检查器未接受（" + cv.verdict + (cv.codes.length > 0 ? "：" + [...new Set(cv.codes.map((c) => c.slice(0, 5)))].join(",") : "") + "）" };
    const asts = cv.asts;
    const loadOpts: { gcPolicy?: string; strictGcCycles?: boolean } = {
      ...(d.gcPolicy !== undefined ? { gcPolicy: d.gcPolicy } : {}),
      ...(d.strictGcCycles === true ? { strictGcCycles: true } : {}),
    };
    const ld = Object.keys(loadOpts).length > 0
      ? api.load(asts.map((ast) => ({ file: ast.span.file, ast })), STEP_BUDGET, null, loadOpts)
      : api.load(asts.map((ast) => ({ file: ast.span.file, ast })), STEP_BUDGET);
    if (!Array.isArray(ld.tests)) throw new Error("load() 结果没有 tests 数组，与 fuzz 口径不符");
    const decls = api.collectDecls(asts);
    const outcomes: { kind: string; detail: string }[] = [];
    let stop = false;
    for (const decl of decls.fns.values()) {
      for (let k = 0; k < api.VARIANTS && !stop; k++) {
        const o = api.drive(ld, decl, decls, k);
        outcomes.push(o);
        if (api.isBad(o)) stop = true;
      }
      if (stop) break;
    }
    if (!stop) {
      for (const t of ld.tests) {
        const o = api.runOne(ld, t.name, t.fn);
        outcomes.push(o);
        if (api.isBad(o)) break;
      }
    }
    const uo = api.unitOutcome(outcomes);
    const cls: DefectKind | null = uo === "bad" ? "memory" : uo === "illtyped" ? "type" : null;
    const first = outcomes.find((o) => api.isBad(o)) ?? outcomes.find((o) => o.kind === "illtyped");
    if (cls === null) return { ...base, verdict: "not_reproduced", outcome: "accepted/" + uo, detail: "检查器接受，参考执行结论 " + uo };
    return { ...base, cls, verdict: "reproduced", outcome: "accepted/" + uo, detail: (d.kind !== "any" && d.kind !== cls ? "（清单记 " + d.kind + "，最小化后实测 " + cls + "）" : "") + (first?.detail ?? uo) };
  } catch (e) {
    return { ...base, verdict: "error", outcome: "error", detail: "判定抛异常：" + String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 300) };
  }
}

export function readManifest(path: string, kinds: "soundness" | "audit" = "soundness"): ReplayDefect[] {
  type Row = { id?: unknown; kind?: unknown; files?: unknown; gcPolicy?: unknown; strictGcCycles?: unknown };
  const m = JSON.parse(readFileSync(path, "utf8")) as { defects?: Row[]; auditDefects?: Row[] };
  if (!Array.isArray(m.defects)) throw new Error("清单缺少 defects 数组：" + path);
  // 零审计缺陷时 fuzz 不写 auditDefects 字段，按空表
  const rows = kinds === "audit" ? (m.auditDefects === undefined ? [] : m.auditDefects) : m.defects;
  if (!Array.isArray(rows)) throw new Error("清单 auditDefects 不是数组：" + path);
  const okKind = (k: unknown): k is DefectKind => (kinds === "audit" ? k === "audit" : k === "memory" || k === "type");
  return rows.map((x, i) => {
    const label = "清单" + (kinds === "audit" ? " auditDefects" : "") + "第 " + (i + 1) + " 条";
    if (typeof x.id !== "string" || !okKind(x.kind) || !Array.isArray(x.files)) throw new Error(label + "格式不对（要 id / kind / files）");
    let gcPolicy: ReplayGcPolicy | undefined;
    if (x.gcPolicy !== undefined) {
      if (typeof x.gcPolicy !== "string" || !REPLAY_GC_POLICIES.includes(x.gcPolicy)) throw new Error(label + " gcPolicy 非法：" + JSON.stringify(x.gcPolicy));
      gcPolicy = x.gcPolicy as ReplayGcPolicy;
    }
    let strictGcCycles: boolean | undefined;
    if (x.strictGcCycles !== undefined) {
      if (typeof x.strictGcCycles !== "boolean") throw new Error(label + " strictGcCycles 必须是布尔值");
      strictGcCycles = x.strictGcCycles;
    }
    return {
      id: x.id,
      kind: x.kind,
      files: (x.files as { name: string; text: string }[]).map((f) => ({ name: String(f.name), text: String(f.text) })),
      ...(gcPolicy === undefined ? {} : { gcPolicy }),
      ...(strictGcCycles === undefined ? {} : { strictGcCycles }),
    };
  });
}

export async function replay(tree: string, defects: readonly ReplayDefect[], o: { gcAuditMode?: string } = {}): Promise<ReplayReport> {
  let api: TreeApi;
  try { api = await loadTreeApi(tree); } catch (e) { return { ok: false, tree, reason: String((e as Error)?.message ?? e).split("\n")[0]!, results: [] }; }
  return { ok: true, tree, results: defects.map((d) => judgeOne(api, d, o)) };
}

export async function main(argv: readonly string[]): Promise<number> {
  const tree = argList(argv, "--tree")[0];
  const out = argList(argv, "--json")[0];
  const manifest = argList(argv, "--manifest")[0];
  const files = argList(argv, "--file");
  const kindsArg = argList(argv, "--kinds")[0] ?? "soundness";
  const gcAuditMode = argList(argv, "--gc-audit")[0];
  if (tree === undefined || out === undefined || (manifest === undefined && files.length === 0)) {
    console.error("用法：node tools/orchestrator/fuzz_replay.ts --tree <树根> (--manifest <defects.json> [--kinds soundness|audit] | --file <x.jn>...) [--gc-audit <off|normal|stress>] --json <结果.json>");
    return 1;
  }
  if (kindsArg !== "soundness" && kindsArg !== "audit") { console.error("--kinds 只能是 soundness 或 audit：" + kindsArg); return 1; }
  const absTree = resolve(tree);
  let defects: ReplayDefect[];
  try {
    defects = manifest !== undefined ? readManifest(manifest, kindsArg) : files.map((f) => ({ id: basename(f), kind: "any" as const, files: [{ name: basename(f), text: readFileSync(f, "utf8") }] }));
  } catch (e) {
    const rep: ReplayReport = { ok: false, tree: absTree, reason: String((e as Error)?.message ?? e), results: [] };
    writeFileSync(out, JSON.stringify(rep, null, 2) + "\n");
    console.log("重放失败：" + rep.reason);
    return 2;
  }
  const rep = await replay(absTree, defects, gcAuditMode !== undefined ? { gcAuditMode } : {});
  writeFileSync(out, JSON.stringify(rep, null, 2) + "\n");
  if (!rep.ok) { console.log("重放失败：" + rep.reason); return 2; }
  for (const r of rep.results) console.log((r.verdict === "reproduced" ? "复现" : r.verdict === "error" ? "出错" : "未复现") + " " + r.id + "（" + r.kind + "）：" + r.outcome + " · " + r.detail);
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
