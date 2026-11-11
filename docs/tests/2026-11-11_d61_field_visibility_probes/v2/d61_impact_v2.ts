// P-26 v2：在 v1 基础上按种类（access / write / construct / fncall / typeset / pattern）汇总钩子命中。D61 影响面测量（只读；导出副本里的插桩版 decl_check 把字段访问 / 写入 / 构造记到 globalThis.__d61）
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkerVerdict, corpus35, seed10, specCorpus, type Unit } from "../src/backend/js/corpus.ts";
import { parseSource } from "../src/backend/js/run.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
type Obj = Record<string, any>;
function* walk(n: unknown): Generator<Obj> {
  if (n === null || typeof n !== "object") return;
  if (Array.isArray(n)) { for (const x of n) yield* walk(x); return; }
  const o = n as Obj;
  if (typeof o.kind === "string") yield o;
  for (const v of Object.values(o)) if (v !== null && typeof v === "object") yield* walk(v);
}

function dirUnit(corpus: Unit["corpus"], id: string, dir: string): Unit {
  const files = readdirSync(dir).filter((f) => f.endsWith(".jn") || f.endsWith(".jni")).map((f) => ({ name: f, text: readFileSync(join(dir, f), "utf8") }));
  return { id, corpus, files, knownGap: false, src: join(dir, files.find((f) => f.name.endsWith(".jn"))?.name ?? files[0]!.name) };
}
const units: { set: string; u: Unit }[] = [];
for (const u of specCorpus()) units.push({ set: "规范语料", u });
for (const u of corpus35()) units.push({ set: "35 号", u });
for (const u of seed10()) units.push({ set: "seed_10", u });
// 库：builtin 展示蓝图（每个 .jni 一个单元）、std 各模块（mod.jni + mod.jn）
for (const f of readdirSync(join(repo, "library", "builtin")).filter((f) => f.endsWith(".jni"))) {
  units.push({ set: "library/builtin", u: { id: f, corpus: "seed_10", files: [{ name: f, text: readFileSync(join(repo, "library", "builtin", f), "utf8") }], knownGap: false, src: join(repo, "library", "builtin", f) } });
}
const stdRoot = join(repo, "library", "std");
for (const d of ["", ...readdirSync(stdRoot).filter((x) => statSync(join(stdRoot, x)).isDirectory())]) {
  if (existsSync(join(stdRoot, d, "mod.jn"))) units.push({ set: "library/std", u: dirUnit("seed_10", `std/${d || "."}`, join(stdRoot, d)) });
}
// 基准 stage*：每个子目录一个单元
for (const st of readdirSync(join(repo, "benchmarks")).filter((x) => x.startsWith("stage"))) {
  const root = join(repo, "benchmarks", st);
  for (const d of readdirSync(root)) if (statSync(join(root, d)).isDirectory()) units.push({ set: `benchmarks/${st}`, u: dirUnit("seed_10", `${st}/${d}`, join(root, d)) });
}

interface Hit { k: string; struct: string; sv: string | null; field: string; fv: string | null; local: boolean; site: string; mod: string | undefined; head: string }
const pkgOf = (m: string): string => m.split(".")[0]!;
const out: Obj = {};
const rows: Obj[] = [];
for (const { set, u } of units) {
  (globalThis as any).__d61 = [];
  let verdict = "?";
  let asts: any[] = [];
  try { const r = checkerVerdict(u); verdict = r.verdict; asts = r.asts; } catch (e) { verdict = "crash"; }
  const raw = ((globalThis as any).__d61 as Hit[]).filter((h) => h.mod !== undefined);
  const seen = new Set<string>();
  const hits = raw.filter((h) => { const k = `${h.k}|${h.site}|${h.field}|${h.struct}`; if (seen.has(k)) return false; seen.add(k); return true; });
  // 声明侧统计
  let structs = 0, fields = 0, fieldsPub = 0, fieldsPkg = 0, fieldsNone = 0, invStructs = 0, jniStructs = 0, jniFieldsNone = 0, modules = new Set<string>();
  for (const f of u.files) {
    const p = parseSource(f.text, f.name);
    for (const inp of p.inputs) {
      const m = (inp.ast as any).module; if (m) modules.add(m.path.join("."));
      for (const n of walk(inp.ast)) {
        if (n.kind === "StructDecl") {
          structs++;
          const fs = (n.members as Obj[]).filter((x) => x.kind === "FieldDecl");
          if ((n.members as Obj[]).some((x) => x.kind === "InvariantClause" || x.kind === "InvariantBlock")) invStructs++;
          for (const x of fs) { fields++; if (x.vis === "pub") fieldsPub++; else if (x.vis === "pkg") fieldsPkg++; else fieldsNone++; }
          if (f.name.endsWith(".jni") && inp.fenceKind === "jenny_decl") { jniStructs++; jniFieldsNone += fs.filter((x) => x.vis === null).length; }
        }
      }
    }
  }
  const nonLocal = hits.filter((h) => !h.local && h.mod !== h.head && !(h.head === "<main>" && modules.has(h.mod!)));
  rows.push({ set, id: u.id, verdict, modules: modules.size, structs, fields, fieldsPub, fieldsPkg, fieldsNone, invStructs, jniStructs, jniFieldsNone,
    accesses: hits.length, nonLocal: nonLocal.length, kinds: hits.reduce((m: Obj, h) => { m[h.k] = (m[h.k] ?? 0) + 1; return m; }, {}),
    nl: nonLocal.map((h) => ({ k: h.k, f: h.field, fv: h.fv, xpkg: pkgOf(h.mod!) !== pkgOf(h.head), site: h.site, st: h.struct, mod: h.mod, head: h.head })) });
}
console.log(JSON.stringify(rows));
