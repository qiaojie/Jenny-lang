// usage: node jrt_vals.ts <compilerDir> <file.jn> fn1 fn2 ...
const [compilerDir, file, ...fns] = process.argv.slice(2);
const run = await import(compilerDir + "/src/backend/js/run.ts");
import { readFileSync } from "node:fs";
const p = run.parseSource(readFileSync(file, "utf8"), file);
if (p.parseErrors.length) { console.log("PARSE", p.parseErrors); process.exit(2); }
const ld = run.load(p.inputs);
if (ld.unsupported.length) console.log("UNSUPPORTED", ld.unsupported.join("; "));
for (const name of fns) {
  let val: unknown;
  const o = run.runOne(ld, name, () => { val = ld.fns[name](); return val as never; });
  const show = (v: unknown): string => typeof v === "bigint" ? v.toString() : typeof v === "object" && v !== null && "v" in (v as object) ? show((v as {v:unknown}).v) : String(v);
  console.log(`${name} => ${o.kind === "pass" ? show(val) : o.kind + " " + (o.fault ?? o.detail)}`);
}
