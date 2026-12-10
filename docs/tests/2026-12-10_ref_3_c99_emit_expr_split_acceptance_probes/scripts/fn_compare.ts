// 验收线独立脚本：基线 backend/c99 的 emit_expr/emit_stmt/emit_domains 顶层声明
// 与拆后 backend/c99/*.ts 顶层声明逐个归一化比对。
// 归一规则（仅以下两条）：ctx.emitOps.<name>( → <name>(；空白压缩。
// 用法：node fn_compare.ts <基线仓库根> <待验仓库根>
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type * as TS from "typescript";
const [baseRoot, curRoot] = process.argv.slice(2);
const ts = createRequire(join(curRoot, "compiler", "package.json"))("typescript") as typeof TS;
function decls(file: string): Map<string, string> {
  const src = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const m = new Map<string, string>();
  for (const st of sf.statements) {
    let name: string | null = null;
    if (ts.isFunctionDeclaration(st) && st.name) name = st.name.text;
    else if ((ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) name = st.name.text;
    else if (ts.isVariableStatement(st)) name = st.declarationList.declarations.map((d) => d.name.getText(sf)).join(",");
    if (name === null) continue;
    if (m.has(name)) name = name + "#" + m.size;
    m.set(name, st.getText(sf));
  }
  return m;
}
const norm = (s: string) =>
  s.replace(/ctx\.emitOps\.(\w+)\(/g, "$1(")
   .replace(/^export\s+/, "")
   .trim();
const normWs = (s: string) => norm(s).replace(/\s+/g, " ");
const c99 = (r: string) => join(r, "compiler", "src", "backend", "c99");
const baseFiles = ["emit_expr.ts", "emit_stmt.ts", "emit_domains.ts"];
const base = new Map<string, { f: string; t: string }>();
for (const f of baseFiles) for (const [n, t] of decls(join(c99(baseRoot), f))) base.set(n, { f, t });
const cur = new Map<string, { f: string; t: string }>();
const dupCur: string[] = [];
for (const f of readdirSync(c99(curRoot)).filter((x) => x.endsWith(".ts"))) {
  if (!["emit_expr.ts", "emit_stmt.ts", "emit_domains.ts", "emit_common.ts", "emit_coerce.ts", "emit_call.ts", "emit_agg.ts"].includes(f)) continue;
  for (const [n, t] of decls(join(c99(curRoot), f))) { if (cur.has(n)) dupCur.push(n); cur.set(n, { f, t }); }
}
let same = 0, exportOnly = 0; const wsOnly: string[] = [], diff: string[] = [], missing: string[] = [], added: string[] = [];
for (const [n, b] of base) {
  const c = cur.get(n);
  if (!c) { missing.push(`${n} (${b.f})`); continue; }
  if (b.t === c.t) { same++; continue; }
  if (norm(b.t) === norm(c.t)) { exportOnly++; continue; }
  if (normWs(b.t) === normWs(c.t)) { wsOnly.push(`${n} (${b.f} -> ${c.f})`); continue; }
  diff.push(`${n} (${b.f} -> ${c.f})`);
}
for (const [n, c] of cur) if (!base.has(n)) added.push(`${n} (${c.f})`);
console.log(`base decls=${base.size} cur decls=${cur.size} dupCur=${dupCur.length}`);
console.log(`byte-identical=${same} normalized-identical=${exportOnly} whitespace-only=${wsOnly.length} differ=${diff.length} missing=${missing.length} added=${added.length}`);
for (const d of wsOnly) console.log("WS-ONLY", d);
for (const d of diff) console.log("DIFF", d);
for (const d of missing) console.log("MISSING", d);
for (const d of added) console.log("ADDED", d);
if (process.env.SHOW) for (const n of process.env.SHOW.split(",")) { console.log("=== BASE", n); console.log(base.get(n)?.t); console.log("=== CUR", n); console.log(cur.get(n)?.t); }
