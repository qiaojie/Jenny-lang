// P-26 v2（评审 M3）：声明侧统计重做。与 v1 的 d61_impact.ts 同一批单元，但
//  (1) 目录单元递归扫描全部 .jn / .jni（含依赖包子目录 lib/ 等），v1 只扫入口文件；
//  (2) 配对 .jni / .jn 里同一模块同名的 struct 只计一次（以 .jni 为准），另计“双端声明”数；v1 双计。
// 用法：cd compiler && node ../docs/tests/2026-11-11_d61_field_visibility_probes/v2/d61_decls_v2.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { corpus35, seed10, specCorpus } from "../../../../compiler/src/backend/js/corpus.ts";
import { parseSource } from "../../../../compiler/src/backend/js/run.ts";

const repo = join(import.meta.dirname, "..", "..", "..", "..");
type Obj = Record<string, any>;
function* walk(n: unknown): Generator<Obj> {
  if (n === null || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) yield* walk(x); return; }
  const o = n as Obj;
  if (typeof o.kind === "string") yield o;
  for (const v of Object.values(o)) if (v !== null && typeof v === "object") yield* walk(v);
}
function filesUnder(d: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) out.push(...filesUnder(p)); else if (n.endsWith(".jn") || n.endsWith(".jni")) out.push(p); }
  return out;
}
interface FileSrc { path: string; text: string }
const sets: { set: string; units: FileSrc[][] }[] = [];
const fromDisk = (paths: string[]): FileSrc[] => paths.map((p) => ({ path: p, text: readFileSync(p, "utf8") }));
// 规范语料：单文件单元只有它自己；目录单元（含 case.jn）递归
const sc: FileSrc[][] = [];
const unitDir = new Map<FileSrc[], string>();
for (const u of specCorpus()) {
  const isDir = statSync(u.src).isDirectory();
  const fs = isDir ? fromDisk(filesUnder(u.src)) : fromDisk([u.src]);
  unitDir.set(fs, isDir ? u.src : dirname(u.src));
  sc.push(fs);
}
sets.push({ set: "规范语料", units: sc });
sets.push({ set: "35 号", units: corpus35().map((u) => u.files.map((f) => ({ path: `${u.id}/${f.name}`, text: f.text }))) });
sets.push({ set: "seed_10", units: seed10().map((u) => u.files.map((f) => ({ path: `${u.id}/${f.name}`, text: f.text }))) });
const bi = join(repo, "library", "builtin");
sets.push({ set: "library/builtin", units: readdirSync(bi).filter((f) => f.endsWith(".jni")).map((f) => fromDisk([join(bi, f)])) });
sets.push({ set: "library/std", units: [fromDisk(filesUnder(join(repo, "library", "std")))] });
const stg: FileSrc[][] = [];
for (const st of readdirSync(join(repo, "benchmarks")).filter((x) => x.startsWith("stage"))) stg.push(fromDisk(filesUnder(join(repo, "benchmarks", st))));
sets.push({ set: "benchmarks/stage*", units: stg });

for (const { set, units } of sets) {
  let structs = 0, none = 0, pkg = 0, pub = 0, inv = 0, paired = 0, files = 0;
  const lib = { structs: 0, none: 0, pub: 0, pkg: 0, where: new Set<string>() };
  for (const u of units) {
    // 键：目录 + 模块名（或文件茎）+ 结构体名；.jni 先登记
    const seen = new Map<string, string>();
    const ordered = [...u].sort((a, b) => Number(b.path.endsWith(".jni")) - Number(a.path.endsWith(".jni")));
    for (const f of ordered) {
      files++;
      const p = parseSource(f.text, f.path);
      for (const inp of p.inputs) {
        const mod = (inp.ast as any).module?.path?.join(".") ?? basename(f.path).replace(/\.jni?$/, "");
        for (const n of walk(inp.ast)) {
          if (n.kind !== "StructDecl") continue;
          const key = `${dirname(f.path)}|${mod}|${n.name}`;
          if (seen.has(key)) { if (seen.get(key) !== f.path) paired++; continue; }
          seen.set(key, f.path);
          structs++;
          if ((n.members as Obj[]).some((x) => x.kind === "InvariantClause" || x.kind === "InvariantBlock")) inv++;
          const inLib = set === "规范语料" && dirname(f.path) !== unitDir.get(u);
          for (const x of (n.members as Obj[]).filter((m) => m.kind === "FieldDecl")) {
            if (x.vis === "pub") pub++; else if (x.vis === "pkg") pkg++; else none++;
            if (inLib) { if (x.vis === "pub") lib.pub++; else if (x.vis === "pkg") lib.pkg++; else { lib.none++; lib.where.add(relative(repo, f.path)); } }
          }
          if (inLib) lib.structs++;
        }
      }
    }
  }
  const extra = set === "规范语料" ? `；其中依赖包子目录 struct ${lib.structs}，字段 无/pkg/pub ${lib.none}/${lib.pkg}/${lib.pub}，无修饰符字段所在 ${[...lib.where].join("、")}` : "";
  console.log(`${set}\t单元 ${units.length}\t文件 ${files}\tstruct ${structs}\t字段 无/pkg/pub ${none}/${pkg}/${pub}\t含 invariant ${inv}\t配对双端声明 ${paired}${extra}`);
}
