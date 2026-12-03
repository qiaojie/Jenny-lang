// usage: node harness.ts <compilerDir> <file.jn> [--unchecked] [--stress] fn1 fn2 ...
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const [compilerDir, file, ...rest] = process.argv.slice(2);
const unchecked = rest.includes("--unchecked");
const stress = rest.includes("--stress");
const fns = rest.filter((x) => !x.startsWith("--"));
const run = await import(`${compilerDir}/src/backend/js/run.ts`);
const corpus = await import(`${compilerDir}/src/backend/js/corpus.ts`);
const src = readFileSync(file, "utf8");
const opts = stress ? { gcAuditMode: "stress" } : {};
let ld;
if (!unchecked) {
  const v = corpus.checkerVerdict({ id: basename(file), corpus: "spec_corpus", files: [{ name: basename(file), text: src }], knownGap: false });
  if (v.verdict !== "accepted") { console.log(`CHECK ${v.verdict} [${v.codes.join(",")}]`); }
  ld = run.load(v.asts.map((ast: any) => ({ file: ast.span.file, ast })), 1_000_000, null, opts);
} else {
  const { inputs, parseErrors } = run.parseSource(src, basename(file));
  if (parseErrors.length) { console.log("PARSE", JSON.stringify(parseErrors)); process.exit(2); }
  ld = run.load(inputs, 1_000_000, null, opts);
}
if (ld.unsupported.length) console.log("UNSUPPORTED", ld.unsupported.join("; "));
for (const name of fns) {
  const f = ld.fns[name];
  if (!f) { console.log(`${name}: MISSING`); continue; }
  const ev0 = ld.rt.events.length;
  let o;
  try { o = run.runOne(ld, name, () => f()); } catch (e: any) { o = { kind: "THROW", detail: String(e?.message ?? e) }; }
  const leaks = ld.rt.leaks(0);
  const evs = ld.rt.events.slice(ev0).map((e: any) => `${e.what}:${e.type}`);
  console.log(`${name}: ${o.kind}${o.fault ? " " + o.fault : ""} | leaks=${JSON.stringify(leaks)} | ${String(o.detail ?? "").slice(0, 220)}`);
  if (rest.includes("--ev")) console.log(`   events: ${evs.join(" ")}`);
}
