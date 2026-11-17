// usage: node vrun.ts <compilerDir> <file.jn> fn1 fn2 ...  [--unchecked]
import { readFileSync } from "node:fs";
const [cdir, file, ...rest] = process.argv.slice(2);
const unchecked = rest.includes("--unchecked");
const fns = rest.filter((x) => !x.startsWith("--"));
const run = await import(cdir + "/src/backend/js/run.ts");
const corpus = await import(cdir + "/src/backend/js/corpus.ts");
const src = readFileSync(file, "utf8");
const v = corpus.checkerVerdict({ name: "probe", files: [{ name: "t.jn", text: src }] });
console.log("CHECK", v.verdict, v.codes.join(","), (v.warnings ?? []).join(","));
const { inputs, parseErrors } = run.parseSource(src, "t.jn");
const ld = run.load(inputs);
if (ld.unsupported.length) console.log("UNSUPPORTED", JSON.stringify(ld.unsupported).slice(0, 300));
const show = (x) => { if (x && typeof x === "object" && "k" in x) { if (x.k === "int") return String(x.v); if (x.k === "res") return (x.ok ? "ok(" : "err(") + show(x.v) + ")"; if (x.k==="enum") return x.t+"."+x.v; return x.k; } return String(x); };
for (const fn of fns) {
  if (!unchecked && v.verdict !== "accepted") { console.log(fn, "SKIP(not accepted)"); continue; }
  const f = ld.fns[fn];
  if (!f) { console.log(fn, "NOFN"); continue; }
  let val = "?";
  const o = run.runOne(ld, fn, () => { const r = f(); val = show(r); return r; });
  console.log(fn, o.kind, "=", val, (o.detail ?? "").slice(0, 200), o.minor ? JSON.stringify(o.minor).slice(0,150) : "");
}
