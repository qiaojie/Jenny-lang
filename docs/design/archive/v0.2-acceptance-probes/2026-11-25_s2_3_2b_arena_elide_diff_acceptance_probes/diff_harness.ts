// 验收留出探针 harness：同一源码 OFF / ON 两次装载，比对结果
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Fault, Violation, TestFail, Unrunnable, TypeConfusion, StepLimit, type Value } from "../runtime/jrt.ts";
import { load, parseSource } from "../src/backend/js/run.ts";
import { loadFile } from "../src/check_file.ts";
import { createArenaElidePolicy } from "../src/backend/js/arena_elide.ts";
function canon(v: any, d = 0): string {
  if (d > 6) return "<deep>";
  if (v === null || v === undefined) return String(v);
  if (typeof v !== "object") return typeof v === "bigint" ? `${v}n` : JSON.stringify(v);
  if (v.k === "int") return `${v.v}`;
  if (v.k === "res") return (v.ok ? "ok(" : "err(") + canon(v.v, d + 1) + ")";
  if (v.k === "enum") return `${v.t}.${v.v}(${(v.p ?? []).map((x: any) => canon(x, d + 1)).join(",")})`;
  if (v.k === "rec") return `${v.t}{${Object.keys(v.f).sort().map((k) => k + ":" + canon(v.f[k], d + 1)).join(",")}}`;
  return `<${v.k}>`;
}
function snap(ld: any, entry: string): string {
  const fn = ld.fns[entry];
  if (!fn) return "NOENTRY";
  const m = ld.rt.mark();
  try {
    const r = fn();
    const s = canon(r);
    try { ld.rt.discard(r, "<p>"); } catch (e: any) { return s + " discardErr " + e.constructor.name; }
    const lk = ld.rt.leaks(m);
    return s + (lk.length ? " LEAK" : "") + (ld.rt.minorEvents.length ? ` minor${ld.rt.minorEvents.length}` : "");
  } catch (e: any) {
    if (e instanceof Fault) return `fault(${e.code ?? e.message})`;
    if (e instanceof Violation) return `violation(${e.kind ?? ""}:${String(e.message).slice(0, 80)})`;
    return `${e?.constructor?.name}(${String(e?.message).slice(0, 100)})`;
  }
}
const mutant = process.argv.find((a) => a.startsWith("--mutant="))?.slice(9);
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
let bad = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const p = parseSource(src, f);
  if (p.parseErrors.length) { console.log(`${f}: PARSE ${p.parseErrors.join(";")}`); bad++; continue; }
  const off = load(p.inputs, 1_000_000, null, {}, { elideArenaChecks: false });
  const on = load(p.inputs, 1_000_000, null, {}, mutant ? { arenaElidePolicy: createArenaElidePolicy({ mutant: mutant as any }) } : { elideArenaChecks: true });
  const a = snap(off, "run"), b = snap(on, "run");
  const st = on.arenaStats;
  const same = a === b;
  if (!same) bad++;
  console.log(`${same ? "SAME" : "DIFF"} ${f.split("/").pop()} off=${a} on=${b} [elide①${st.elidedDomainChecks} ②${st.elidedBorrowEntries}/${st.totalChecks} unsup=${on.unsupported.length}]`);
}
process.exit(bad ? 1 : 0);
