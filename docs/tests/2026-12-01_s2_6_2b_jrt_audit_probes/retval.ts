// 用法：node retval.ts <树根> <探针...>：打印 main 的 outcome 与返回值（gcTruthCheckOnly）
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const root = process.argv[2]!;
const { load, runOne } = await import(`${root}/compiler/src/backend/js/run.ts`);
const { checkerVerdict } = await import(`${root}/compiler/src/backend/js/corpus.ts`);
for (const f of process.argv.slice(3)) {
  const v = checkerVerdict({ id: f, corpus: "spec_corpus", files: [{ name: basename(f), text: readFileSync(f, "utf8") }], knownGap: false });
  if (v.verdict !== "accepted") { console.log(basename(f), "check", v.verdict, v.codes.join(",")); continue; }
  const ld = load(v.asts.map((a: any) => ({ file: a.span.file, ast: a })), 1_000_000, null, { gcTruthCheckOnly: true });
  let ret: any;
  const out = runOne(ld, "main", () => { ret = ld.fns["main"](); return ret; });
  const rv = ret !== null && typeof ret === "object" && ret.k === "int" ? ret.v : ret;
  console.log(basename(f), out.kind, String(rv), (out.detail ?? "").slice(0, 120), "checks=" + ld.rt.getGcDomainForTest().auditStats.safepointChecks);
}
