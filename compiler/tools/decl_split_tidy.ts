// decl_check 拆分：入口文件收尾（第 5 段）——删掉入口里已经没人用的 import 说明符（codemod 搬走代码后留下的）。
// 用法（在 compiler/ 下）：node tools/decl_split_tidy.ts      只改 src/verify/decl_check.ts
import ts from "typescript";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const path = join(process.cwd(), "src/verify/decl_check.ts");
const program = ts.createProgram([path], {
  target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true, types: ["node"],
});
const checker = program.getTypeChecker();
const sf = program.getSourceFile(path)!;
const text = sf.getFullText();
const used = new Set<ts.Symbol>();
const visit = (n: ts.Node): void => {
  if (ts.isImportDeclaration(n)) return;
  if (ts.isIdentifier(n)) {
    let s = checker.getSymbolAtLocation(n);
    if (ts.isShorthandPropertyAssignment(n.parent)) s = checker.getShorthandAssignmentValueSymbol(n.parent);
    if (s) used.add(s);
  }
  ts.forEachChild(n, visit);
};
visit(sf);
type Edit = { pos: number; end: number; repl: string };
const edits: Edit[] = [];
let dropped = 0;
for (const d of sf.statements.filter(ts.isImportDeclaration)) {
  const nb = d.importClause?.namedBindings;
  if (!nb || !ts.isNamedImports(nb)) continue;
  const keep = nb.elements.filter((e) => { const s = checker.getSymbolAtLocation(e.name); return s !== undefined && used.has(s); });
  dropped += nb.elements.length - keep.length;
  if (keep.length === nb.elements.length) continue;
  const mod = (d.moduleSpecifier as ts.StringLiteral).text;
  if (keep.length === 0 && !d.importClause?.name) { edits.push({ pos: d.getFullStart(), end: d.getEnd(), repl: "" }); continue; }
  const kind = d.importClause!.isTypeOnly ? "import type " : "import ";
  const body = keep.map((e) => (d.importClause!.isTypeOnly ? "" : e.isTypeOnly ? "type " : "") + (e.propertyName ? e.propertyName.text + " as " + e.name.text : e.name.text));
  const one = kind + "{ " + body.join(", ") + ' } from "' + mod + '";';
  edits.push({ pos: d.getStart(sf), end: d.getEnd(), repl: one.length <= 150 ? one : kind + "{\n" + body.map((b) => "  " + b + ",").join("\n") + '\n} from "' + mod + '";' });
}
edits.sort((a, b) => b.pos - a.pos);
let out = text;
for (const e of edits) out = out.slice(0, e.pos) + e.repl + out.slice(e.end);
writeFileSync(path, out.replace(/\n{3,}/g, "\n\n"));
console.log("入口 import：删掉 " + dropped + " 个无人使用的说明符，" + text.split("\n").length + " 行 → " + out.replace(/\n{3,}/g, "\n\n").split("\n").length + " 行");
