// usage: node h1.mjs <root> <file.jn> <optsJSON> fn1 fn2 ...
// 打印：kind / fault / 用户钩子次数 / 存活 gc / fault 级 diag_event 条数 / 游标终态 / claimedFullCleanup / 是否带“原故障” / drop_event 序列
import { readFileSync } from "node:fs";
const [root, file, optsJson, ...fns] = process.argv.slice(2);
const { checkerVerdict } = await import(`${root}/compiler/src/backend/js/corpus.ts`);
const { load, runOne } = await import(`${root}/compiler/src/backend/js/run.ts`);
const src = readFileSync(file, "utf8");
const opts = { ...JSON.parse(optsJson), goldenStream: true };
for (const fn of fns) {
  const v = checkerVerdict({ id: file, corpus: "spec_corpus", files: [{ name: file.split("/").pop(), text: src }], knownGap: false });
  if (v.verdict !== "accepted") { console.log(`${fn}: CHECK ${v.verdict} ${v.codes.join(",")}`); continue; }
  const ld = load(v.asts.map((a) => ({ file: a.span.file, ast: a })), 1_000_000, null, opts);
  const rt = ld.rt;
  const h0 = rt.getUserDropHookCallsForTest();
  let o;
  try { o = runOne(ld, fn, () => ld.fns[fn]()); } catch (e) { o = { kind: "THROW", detail: String(e && e.message || e) }; }
  const h1 = rt.getUserDropHookCallsForTest();
  const ev = rt.getGoldenEvents();
  const faultDiags = ev.filter((e) => e.kind === "diag_event" && e.level === "fault").map((e) => e.code);
  const drops = ev.filter((e) => e.kind === "drop_event").map((e) => `${e.what}:${e.type}`).join(" ");
  const audits = ev.filter((e) => e.kind === "gc_safepoint_audit" && (e.missedRoots || e.danglingRoots || e.missedTraces || e.missedDetaches)).length;
  const c = rt.gcDomain.teardownCursor;
  const orig = /原故障/.test(o.detail ?? "") ? "带原故障名" : "无原故障名";
  console.log(`${fn}: kind=${o.kind} fault=${o.fault ?? ""} hooks=${h1 - h0} faultDiag=[${faultDiags}] phase=${c.phase} claimedFull=${c.claimedFullCleanup} auditBad=${audits} ${o.kind === "fault" ? orig : ""}\n    drops: ${drops}\n    detail: ${(o.detail ?? "").slice(0, 200)}`);
}
