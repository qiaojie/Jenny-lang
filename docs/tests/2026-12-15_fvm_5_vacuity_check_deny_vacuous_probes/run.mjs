// usage: node run.mjs <compilerDir> <entry> [extra args...]
import { execFileSync } from "node:child_process";
const [compilerDir, entry, ...extra] = process.argv.slice(2);
let status = 0, out = "";
try { out = execFileSync(process.execPath, [compilerDir + "/src/jenny.ts", "verify", entry, "--json", ...extra], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
catch (e) { status = e.status; out = e.stdout ?? ""; if (!out) console.log("STDERR", e.stderr?.slice(0, 800)); }
let r; try { r = JSON.parse(out); } catch { console.log(`exit=${status} NONJSON ${out.slice(0, 500)}`); process.exit(0); }
console.log(`exit=${status} status=${r.status} denied=${r.vacuousDeniedCount}`);
for (const f of r.functions) {
  const ws = (f.warnings ?? []).map((w) => w.code + (w.exemptReason ? "[" + w.exemptReason + "]" : "") + (w.tcbAttribution ? "{tcb:" + w.tcbAttribution.map((t) => t.calleeFnKey ?? t.kind).join(",") + "}" : ""));
  const errs = (f.errors ?? []).map((e) => e.code + ":" + e.message.slice(0, 80));
  const failed = (f.goals ?? []).filter((g) => g.status !== "verified").map((g) => g.kind + ":" + g.status);
  console.log(`  ${f.fnKey} st=${f.status} vac=${f.vacuityStatus} w=[${ws.join(" ")}] ${errs.length ? "errs=" + errs.join("|") : ""} ${failed.length ? "fail=" + failed.join(",") : ""}`);
}
for (const e of r.errors ?? []) console.log("  TOPERR", e.code, e.message.slice(0, 120));
