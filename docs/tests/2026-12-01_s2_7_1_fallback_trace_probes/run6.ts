import { readFileSync } from "node:fs";
const ROOT = process.env.ACC_ROOT!;
const { checkerVerdict } = await import(`${ROOT}/src/backend/js/corpus.ts`);
const { parseSource, load, runOne } = await import(`${ROOT}/src/backend/js/run.ts`);
const src = readFileSync(process.argv[2]!, "utf8");
const v = checkerVerdict({ id: "p6.jn", corpus: "spec_corpus", files: [{ name: "p6.jn", text: src }], knownGap: false });
console.log(`check=${v.verdict} ${JSON.stringify(v.codes)}`);
for (const opts of [{ gcAuditMode: "normal" }, { gcAuditMode: "stress" }, { gcAuditMode: "normal", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 }]) {
  const { inputs } = parseSource(src, "p6.jn");
  const ld = load(inputs, 1_000_000, null, opts);
  const out = runOne(ld, process.argv[3]!, () => ld.fns[process.argv[3]!]!());
  console.log(`${JSON.stringify(opts)} kind=${out.kind} fault=${out.fault ?? ""} detail=${(out.detail ?? "").slice(0, 200)} leaks=${JSON.stringify(ld.rt.leaks())} anc=${[...ld.rt.gcDomain.liveObjs].map((o:any)=>o.typeName+":"+o.rc).join("|")} boomDrops=${ld.rt.events.filter((e: any) => e.what === "inst").length}`);
}
