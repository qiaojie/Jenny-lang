// usage: node harness.mjs <root> <file.jn> <optsJSON> fn1 fn2 ...
import { readFileSync } from "node:fs";
const [root, file, optsJson, ...fns] = process.argv.slice(2);
const { checkerVerdict } = await import(`${root}/compiler/src/backend/js/corpus.ts`);
const { load, runOne } = await import(`${root}/compiler/src/backend/js/run.ts`);
const src = readFileSync(file, "utf8");
const opts = JSON.parse(optsJson);
for (const fn of fns) {
  const v = checkerVerdict({ id: file, corpus: "spec_corpus", files: [{ name: file.split("/").pop(), text: src }], knownGap: false });
  if (v.verdict !== "accepted") { console.log(`${fn}: CHECK ${v.verdict} ${v.codes.join(",")}`); continue; }
  const ld = load(v.asts.map((a) => ({ file: a.span.file, ast: a })), 1_000_000, null, opts);
  const rt = ld.rt;
  const h0 = typeof rt.getUserDropHookCallsForTest === "function" ? rt.getUserDropHookCallsForTest() : NaN;
  let o;
  try { o = runOne(ld, fn, () => ld.fns[fn]()); } catch (e) { o = { kind: "THROW", detail: String(e && e.message || e) }; }
  const h1 = typeof rt.getUserDropHookCallsForTest === "function" ? rt.getUserDropHookCallsForTest() : NaN;
  let alive = "?"; try { alive = rt.gcSnapshot().aliveIds.length; } catch {}
  const minors = rt.minorEvents.map((e) => e.kind).join(",");
  console.log(`${fn}: kind=${o.kind} fault=${o.fault ?? ""} minor=${o.minor ?? ""} hooks=${h1 - h0} aliveGc=${alive} minorEvents=[${minors}] detail=${(o.detail ?? "").slice(0, 160)}`);
}
