// 用法：node run_all.ts <compiler 目录> <cases 目录> [--unchecked]
// 对目录里每个 .jn：打印检查器结论（诊断码、告警）；文件头 `// run: f1 f2` 列出的零参函数在 jrt 上逐个运行，打印结果种类与返回值（值按结构展开）。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const [cdir, dir, ...rest] = process.argv.slice(2);
const unchecked = rest.includes("--unchecked");
const run = await import(cdir + "/src/backend/js/run.ts");
const corpus = await import(cdir + "/src/backend/js/corpus.ts");
const show = (x: any, d = 0): string => {
  if (x === null) return "null";
  if (typeof x === "bigint" || typeof x === "number" || typeof x === "boolean") return String(x);
  if (typeof x !== "object") return String(x);
  if (d > 4) return "…";
  switch (x.k) {
    case "int": return String(x.v);
    case "res": return (x.ok ? "ok(" : "err(") + show(x.v, d + 1) + ")";
    case "enum": return x.t + "." + x.v + (x.p?.length ? "(" + x.p.map((y: any) => show(y, d + 1)).join(", ") + ")" : "");
    case "rec": return x.t + "{" + Object.entries(x.f).map(([k, v]) => k + ": " + show(v, d + 1)).join(", ") + "}";
    case "vec": return "vec";
    case "str": return "str";
    case "char": return "char";
    default: return String(x.k);
  }
};
for (const f of readdirSync(dir).filter((n) => n.endsWith(".jn")).sort()) {
  const src = readFileSync(join(dir, f), "utf8");
  let v: any;
  try {
    v = corpus.checkerVerdict({ id: f, corpus: "spec_corpus", files: [{ name: f, text: src }], knownGap: false });
  } catch (e) {
    console.log(`== ${f}  检查器：内部错误 ${(e as Error).name}：${String((e as Error).message).slice(0, 220)}`);
    continue;
  }
  console.log(`== ${f}  检查器：${v.verdict} [${v.codes.join(",")}]${v.warnings?.length ? " 告警 [" + v.warnings.join(",") + "]" : ""}`);
  const m = src.match(/^\/\/ run: (.*)$/m);
  if (!m) continue;
  const fns = m[1].trim().split(/\s+/);
  const { inputs, parseErrors } = run.parseSource(src, f);
  if (parseErrors.length) { console.log("   （解析失败，不运行）"); continue; }
  let ld: any;
  try { ld = run.load(inputs); } catch (e) { console.log("   load 失败：" + String((e as Error).message).slice(0, 160)); continue; }
  if (ld.unsupported.length) console.log("   UNSUPPORTED " + JSON.stringify(ld.unsupported).slice(0, 200));
  for (const fn of fns) {
    if (!unchecked && v.verdict !== "accepted") { console.log(`   ${fn}: 跳过（检查器没接受；加 --unchecked 强行运行）`); continue; }
    const fnv = ld.fns[fn];
    if (!fnv) { console.log(`   ${fn}: 没有这个函数`); continue; }
    let val = "?";
    const o = run.runOne(ld, fn, () => { const r = fnv(); val = show(r); return r; });
    console.log(`   ${fn}: ${o.kind} = ${val} ${(o.detail ?? "").slice(0, 160)}`);
  }
}
