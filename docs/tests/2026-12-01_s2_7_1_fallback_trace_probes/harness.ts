// 验收探针运行器：jenny check 零诊断前置 + 以不同 RuntimeOptions 运行零参函数
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const ROOT = process.env.ACC_ROOT ?? new URL("../../../compiler", import.meta.url).pathname;
const { checkerVerdict } = await import(`${ROOT}/src/backend/js/corpus.ts`);
const { parseSource, load, runOne } = await import(`${ROOT}/src/backend/js/run.ts`);
const file = process.argv[2]!;
const fns = process.argv.slice(3);
const src = readFileSync(file, "utf8");
const v = checkerVerdict({ id: basename(file), corpus: "spec_corpus", files: [{ name: basename(file), text: src }], knownGap: false });
if (v.verdict !== "accepted") { console.log(`CHECK ${v.verdict} ${JSON.stringify(v.codes)}`); process.exit(2); }
const show = (x: any): string => JSON.stringify(x, (_k, y) => (typeof y === "bigint" ? `${y}n` : y));
const configs: [string, any][] = [
  ["nocollect/normal", { gcAuditMode: "normal", gcCollectThreshold: Infinity }],
  ["th1/normal", { gcAuditMode: "normal", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 }],
  ["th1/stress", { gcAuditMode: "stress", gcCollectThreshold: 1, gcCollectGrowthFactor: 1 }],
  ["default/normal", { gcAuditMode: "normal" }],
];
for (const fn of fns) {
  for (const [name, opts] of configs) {
    const { inputs } = parseSource(src, basename(file));
    const ld = load(inputs, 1_000_000, null, opts);
    let ret = "";
    const out = runOne(ld, fn, () => { const r = ld.fns[fn]!(); ret = show(r); return r; });
    const st = ld.rt.gcDomain.sweepStats;
    const drops = ld.rt.events.map((e: any) => `${e.what}:${e.type}`).join(",");
    console.log(`${fn} [${name}] kind=${out.kind} fault=${out.fault ?? ""} ret=${ret} coll=${st.collections} nonEmpty=${st.nonEmptyCollections} collected=${st.totalCollected} detail=${(out.detail ?? "").slice(0, 300)}`);
    if (process.env.ACC_DROPS) console.log(`   drops=${drops}`);
  }
}
