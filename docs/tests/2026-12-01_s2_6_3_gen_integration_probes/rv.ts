// 用法：node rv.ts <树根> <mode> <探针...>：jenny check 零诊断前置 + 指定 gcAuditMode 运行 main，打印 outcome 与返回值
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const root = process.argv[2]!;
const mode = process.argv[3]!;
const { load, runOne } = await import(`${root}/compiler/src/backend/js/run.ts`);
const { checkerVerdict } = await import(`${root}/compiler/src/backend/js/corpus.ts`);
for (const f of process.argv.slice(4)) {
  const v = checkerVerdict({ id: f, corpus: "spec_corpus", files: [{ name: basename(f), text: readFileSync(f, "utf8") }], knownGap: false });
  if (v.verdict !== "accepted") { console.log(basename(f), "check", v.verdict, v.codes.join(",")); continue; }
  const opts = mode === "default" ? {} : { gcAuditMode: mode };
  const ld = load(v.asts.map((a: any) => ({ file: a.span.file, ast: a })), 1_000_000, null, opts);
  let ret: any;
  const out = runOne(ld, "main", () => { ret = ld.fns["main"](); return ret; });
  const rv = ret !== null && typeof ret === "object" && ret.k === "int" ? ret.v : ret;
  console.log(`${basename(f)} [${mode}] ${out.kind} ret=${String(rv)} unsupported=${ld.unsupported.length} ${(out.detail ?? "").slice(0, 200)}`);
}
