// 验收线独立脚本：核对拆后 7 个发射文件中每个导入名所解析到的“定义模块”与基线一致。
// 基线：emit_{expr,stmt,domains}.ts 的导入名 → 来源模块（三文件内部互导按“定义所在基线文件”记）。
// 拆后：导入名 → 来源模块；若来源为 7 个拆分文件之一，则按该名字在基线中的定义文件映射回基线来源再比较。
// 用法：node import_resolve.ts <基线仓库根> <待验仓库根>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import type * as TS from "typescript";
const [baseRoot, curRoot] = process.argv.slice(2);
const ts = createRequire(join(curRoot, "compiler", "package.json"))("typescript") as typeof TS;
const c99 = (r: string) => join(r, "compiler", "src", "backend", "c99");
function imports(file: string, root: string): Map<string, string> {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const m = new Map<string, string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const spec = (st.moduleSpecifier as TS.StringLiteral).text;
    const abs = resolve(dirname(file), spec).slice(root.length);
    const nb = st.importClause.namedBindings;
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) m.set(el.name.text, (el.propertyName?.text ?? el.name.text) + "@" + abs);
    if (st.importClause.name) m.set(st.importClause.name.text, "default@" + abs);
    if (nb && ts.isNamespaceImport(nb)) m.set(nb.name.text, "*@" + abs);
  }
  return m;
}
function declsOf(file: string): Set<string> {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const s = new Set<string>();
  for (const st of sf.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) s.add(st.name.text);
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) s.add(d.name.getText(sf));
  }
  return s;
}
const BASE3 = ["emit_expr.ts", "emit_stmt.ts", "emit_domains.ts"];
const NEW7 = ["emit_common.ts", "emit_domains.ts", "emit_coerce.ts", "emit_call.ts", "emit_agg.ts", "emit_expr.ts", "emit_stmt.ts"];
const baseDefFile = new Map<string, string>();
for (const f of BASE3) for (const n of declsOf(join(c99(baseRoot), f))) baseDefFile.set(n, f);
// 基线：name -> 解析结果（外部模块 or BASE:<定义文件>）
const baseRes = new Map<string, string>();
for (const f of BASE3) {
  for (const [n, src] of imports(join(c99(baseRoot), f), baseRoot)) {
    const [orig, mod] = src.split("@");
    const key = BASE3.some((b) => mod.endsWith("/c99/" + b)) ? "LOCAL:" + orig : orig + "@" + mod;
    if (baseRes.has(n) && baseRes.get(n) !== key) console.log("BASE-AMBIG", n, baseRes.get(n), key);
    baseRes.set(n, key);
  }
  for (const n of declsOf(join(c99(baseRoot), f))) baseRes.set(n, "LOCAL:" + n);
}
let ok = 0, bad = 0, fresh = 0;
for (const f of NEW7) {
  for (const [n, src] of imports(join(c99(curRoot), f), curRoot)) {
    const [orig, mod] = src.split("@");
    const key = NEW7.some((b) => mod.endsWith("/c99/" + b)) ? "LOCAL:" + orig : orig + "@" + mod;
    const b = baseRes.get(n);
    if (b === undefined) { fresh++; console.log("NEW-IMPORT", f, n, key); continue; }
    if (b === key) ok++; else { bad++; console.log("MISMATCH", f, n, "base=", b, "cur=", key); }
  }
}
console.log(`import names checked: ok=${ok} mismatch=${bad} new=${fresh}`);
