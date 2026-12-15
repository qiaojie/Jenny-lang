// ============================================================================
// ref_exec —— M2b-1 参考执行差分统计（R5），只读
//
// 依据：docs/plan/archive/m2b_reference_execution_plan.md §3.2。
// 主体差分聚合与执行函数在 `tools/ref_exec_lib.ts`，供本独立 CLI 与 `tools/corpus_bundle.ts` 共用。
//
// 运行：node tools/ref_exec.ts [--verbose] [--neg] [--neg-arena] [--gc-audit=<off|normal|stress>]
// 退出码：健全性缺陷（内存或类型）或 GC 审计缺陷非 0 即为 1。
// ============================================================================

import {
  checkerVerdict,
  classifyNegOutcomes,
  corpus35,
  parseGcAuditCliArg,
  seed10,
  specCorpus,
  type NegClass,
  type Unit,
  type Verdict,
} from "../src/backend/js/corpus.ts";
import type { GcAuditMode } from "../runtime/gc_rt.ts";
import { type TestOutcome, VARIANTS } from "../src/backend/js/run.ts";
import { createRefExecAccumulator, executeRefExecUnit, printRefExecReport } from "./ref_exec_lib.ts";

// ---- S2.2-4：反例的运行级归类 -----------------------------------------------------

/** 算 jrt 独立捕获后果的标签（S2.2-4 句柄口径；严禁收录任何 GC_AUDIT_*）；不在其中的违例标签单列为“其他违例” */
const CAPTURE_TAGS: ReadonlySet<string> = new Set(["RUNTIME_BORROW_VIOLATION", "EXCLUSIVE_VIOLATION", "FENCE_ESCAPE", "HandleError.Invalid", "DOUBLE_DROP", "READ_MOVED", "UAF", "STALE_REF", "illtyped"]);

/** S2.3-3 Arena 反例捕获标签（严禁收录任何 GC_AUDIT_*）：涵盖 Arena 失效/借用故障、ArenaError、以及非 ArenaStorable 入域导致的 LEAK 与内存/类型违例 */
const ARENA_CAPTURE_TAGS: ReadonlySet<string> = new Set([
  "ARENA_STALE_ACCESS",
  "RUNTIME_BORROW_VIOLATION",
  "EXCLUSIVE_VIOLATION",
  "BAD_LENGTH",
  "ArenaError.Invalid",
  "ArenaError.Borrowed",
  "DOUBLE_DROP",
  "READ_MOVED",
  "UAF",
  "LEAK",
  "illtyped",
]);

function consequence(outcomes: readonly TestOutcome[], captureTags: ReadonlySet<string> = CAPTURE_TAGS): { cls: NegClass; tags: string[]; note: string } {
  return classifyNegOutcomes(outcomes, captureTags);
}

function isHandleNegative(u: Unit): boolean {
  const base = u.id.split("/").pop()!.replace(/\.jn$/, "");
  const neg = u.corpus === "spec_corpus" ? /-N\d+$/.test(base) : u.corpus === "35 号" ? /-N\d+$/.test(u.id) : false;
  if (!neg) return false;
  return /\bhandle\b|\brcheck\b|\bborrow\b/.test(u.files.map((f) => f.text).join("\n"));
}

function isArenaNegative(u: Unit): boolean {
  const base = u.id.split("/").pop()!.replace(/\.jn$/, "");
  const neg = u.corpus === "spec_corpus" ? /-N\d+$/.test(base) : u.corpus === "35 号" ? /-N\d+$/.test(u.id) : false;
  if (!neg) return false;
  return /\barena\b|\bBumpArena\b|\bArenaError\b/.test(u.files.map((f) => f.text).join("\n"));
}

function negReport(units: readonly Unit[], full: boolean, mode: "handle" | "arena" = "handle", gcAuditMode?: GcAuditMode): number {
  const rows: { id: string; verdict: Verdict; codes: string; c: ReturnType<typeof consequence> }[] = [];
  let gated = 0;
  let parseRej = 0;
  const pred = mode === "arena" ? isArenaNegative : isHandleNegative;
  const captureTags = mode === "arena" ? ARENA_CAPTURE_TAGS : CAPTURE_TAGS;
  for (const u of units) {
    if (!pred(u)) continue;
    const { verdict, codes, asts, wovenCores } = checkerVerdict(u);
    if (verdict !== "accepted" && verdict !== "rejected") {
      if (verdict === "parse") parseRej += 1;
      else gated += 1;
      continue;
    }
    rows.push({ id: u.id, verdict, codes: [...new Set(codes.map((c) => c.slice(0, 5)))].join(","), c: consequence(executeRefExecUnit(u, asts, VARIANTS, gcAuditMode, wovenCores), captureTags) });
  }
  const by = new Map<NegClass, typeof rows>();
  for (const r of rows) by.set(r.c.cls, [...(by.get(r.c.cls) ?? []), r]);
  const name: Record<NegClass, string> = {
    auditDefect: "GC 审计缺陷（GC_AUDIT_*，不算捕获，必失败）",
    captured: "jrt 独立捕获后果", otherViolation: "其他违例（不在口径内）", minorOnly: "仅轻微事件（不算捕获、不算干净）",
    otherFault: "别的故障（边界检查等，与反例的规则无关）", noConsequence: "无后果（程序跑完且无任何事件）", unrunnable: "不可执行",
  };
  const label = mode === "arena" ? "Arena 形态的反例" : "句柄 / 围栏 / 借用形态的反例";
  const skippedNote = mode === "arena" ? `门禁拦下 ${gated}、解析阶段拒绝 ${parseRej}` : `门禁拦下未执行 ${gated + parseRej}`;
  console.log(`${label}：${rows.length} 个（${skippedNote}）；检查器拒绝 ${rows.filter((r) => r.verdict === "rejected").length}、接受 ${rows.filter((r) => r.verdict === "accepted").length}。`);
  for (const cls of Object.keys(name) as NegClass[]) {
    const g = by.get(cls) ?? [];
    console.log(`  ${name[cls]}：${g.length}`);
    if (cls === "captured") {
      const t = new Map<string, number>();
      for (const r of g) for (const x of r.c.tags) t.set(x, (t.get(x) ?? 0) + 1);
      console.log(`    按标签（一个单元可有多个）：${[...t.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("、")}`);
    }
    if (full || cls !== "captured") for (const r of g) console.log(`    - ${r.id} 检查器=${r.verdict}(${r.codes}) ${r.c.tags.join("+")}${r.c.note !== "" ? ` [${r.c.note}]` : ""}`);
  }
  const auditCount = by.get("auditDefect")?.length ?? 0;
  if (auditCount > 0) return 1;
  return mode === "arena" && (by.get("otherViolation")?.length ?? 0) > 0 ? 1 : 0;
}

function main(argv: readonly string[]): number {
  const verbose = argv.includes("--verbose");
  const auditCli = parseGcAuditCliArg(argv);
  if (!auditCli.ok) {
    console.error(auditCli.error);
    return 1;
  }
  const gcAuditMode = auditCli.mode;
  if (argv.includes("--neg-arena")) return negReport([...specCorpus(), ...corpus35()], verbose, "arena", gcAuditMode);
  if (argv.includes("--neg")) return negReport([...specCorpus(), ...corpus35()], verbose, "handle", gcAuditMode);
  const acc = createRefExecAccumulator(gcAuditMode);
  for (const u of [...specCorpus(), ...corpus35(), ...seed10()]) {
    const { verdict, codes, asts, wovenCores } = checkerVerdict(u);
    acc.feed(u, verdict, codes, asts, wovenCores);
  }
  const res = acc.finish();
  printRefExecReport(res, { verbose, details: argv.includes("--details") });
  return res.ok ? 0 : 1;
}

process.exit(main(process.argv.slice(2)));
