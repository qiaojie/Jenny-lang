// decl_check 拆分 codemod（设计卡 docs/plan/decl_check_split_design.md §6.0 (a)；任务 T-20261119-decl-check-split-impl）。
// 用法（在 compiler/ 下）：
//   node tools/decl_split.ts plan  --segment N    # 只列出本段要搬的符号与目标模块，不写文件
//   node tools/decl_split.ts apply --segment N    # 搬迁并改写 import，写 src/verify/decl_check/*.ts 与 src/verify/decl_check.ts
// 机制：基于 TypeScript AST 与 TypeChecker 的符号解析，取符号声明的原始文本（含前导注释）原样搬迁，
// import 头按“引用符号 → 所在模块”自动生成，不手改。归属清单只在 tools/decl_split_manifest.ts。
// 第 1 段只搬顶层符号（不含 dc 改写）；闭包内部符号与 dc 改写从第 2 段起，到时在本文件补充。
import ts from "typescript";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ANNOTATE, ASSIGN, MODULE_SEGMENT } from "./decl_split_manifest.ts";

const ENTRY = "src/verify/decl_check.ts";
const DIR = "src/verify/decl_check";

function fail(msg: string): never {
  console.error("decl_split：" + msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const cmd = args[0];
const segIdx = args.indexOf("--segment");
const seg = segIdx >= 0 ? Number(args[segIdx + 1]) : NaN;
if ((cmd !== "plan" && cmd !== "apply") || !Number.isInteger(seg)) fail("用法：decl_split.ts plan|apply --segment N");
if (seg !== 1) fail("第 " + seg + " 段的闭包内部符号搬迁与 dc 改写尚未实现（第 2 段起补充）");

const root = process.cwd();
const entryPath = join(root, ENTRY);
const program = ts.createProgram([entryPath], {
  target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true, types: ["node"],
});
const checker = program.getTypeChecker();
const sf = program.getSourceFile(entryPath)!;
const text = sf.getFullText();

type Top = { stmt: ts.Statement; names: string[]; isType: boolean };
const tops: Top[] = [];
for (const st of sf.statements) {
  if (ts.isFunctionDeclaration(st) && st.name) tops.push({ stmt: st, names: [st.name.text], isType: false });
  else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) tops.push({ stmt: st, names: [st.name.text], isType: true });
  else if (ts.isVariableStatement(st)) tops.push({ stmt: st, names: st.declarationList.declarations.map((d) => d.name.getText(sf)), isType: false });
}
const topOf = new Map<ts.Node, Top>(tops.map((t) => [t.stmt, t]));
const nameTop = new Map<string, Top>();
for (const t of tops) for (const n of t.names) nameTop.set(n, t);

/** 本段要搬的顶层语句：它声明的名字在清单里、目标模块落在本段 */
const moved: Top[] = [];
const modOfTop = new Map<Top, string>();
for (const t of tops) {
  const mods = new Set(t.names.map((n) => ASSIGN[n]).filter((m) => m !== undefined));
  if (mods.size === 0) continue;
  if (mods.size > 1) fail("语句 " + t.names.join(",") + " 的名字分属多个模块，请先拆开声明");
  const m = [...mods][0];
  if (MODULE_SEGMENT[m] !== seg || m === "decl_check.ts") continue;
  moved.push(t); modOfTop.set(t, m);
}
const movedSet = new Set(moved);

const planBy = new Map<string, string[]>();
for (const t of moved) { const m = modOfTop.get(t)!; (planBy.get(m) ?? planBy.set(m, []).get(m)!).push(t.names.join(",")); }
if (cmd === "plan") {
  for (const [m, ns] of planBy) console.log(m + "（" + ns.length + "）：" + ns.join(" "));
  console.log("共 " + moved.length + " 条顶层语句");
  process.exit(0);
}

// ---- 引用分析 ----
type ImportSpec = { decl: ts.ImportDeclaration; spec: ts.ImportSpecifier; typeOnly: boolean };
function importSpecOf(top: ts.Node): ts.ImportDeclaration | null { return ts.isImportDeclaration(top) ? top : null; }

/** 一条语句里的引用：外部 import 说明符、同文件其它顶层语句 */
function refsOf(root: ts.Node): { imports: Set<ts.ImportSpecifier>; tops: Set<Top> } {
  const imports = new Set<ts.ImportSpecifier>(); const tops2 = new Set<Top>();
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const skip = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isQualifiedName(p) && p.right === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n) ||
        (ts.isMethodSignature(p) && p.name === n) || (ts.isImportSpecifier(p)) || (ts.isBindingElement(p) && p.propertyName === n);
      if (!skip) {
        let sym = checker.getSymbolAtLocation(n);
        if (ts.isShorthandPropertyAssignment(p)) sym = checker.getShorthandAssignmentValueSymbol(p);
        const d = sym?.declarations?.[0];
        if (d && d.getSourceFile() === sf) {
          if (ts.isImportSpecifier(d)) imports.add(d);
          else {
            let cur: ts.Node = d;
            while (cur.parent && cur.parent !== sf) cur = cur.parent;
            const t = topOf.get(cur);
            if (t !== undefined) tops2.add(t);
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
  return { imports, tops: tops2 };
}
const specTypeOnly = (s: ts.ImportSpecifier): boolean => s.isTypeOnly || (s.parent.parent.isTypeOnly ?? false);
const specText = (s: ts.ImportSpecifier): string => (s.propertyName ? s.propertyName.text + " as " + s.name.text : s.name.text);
const modFile = (m: string): string => m.replace("decl_check/", "");
/** 生成 import 行：一行放得下（≤150 字符）就一行，否则每个说明符一行 */
function mkImport(specs: string[], mod: string): string {
  const one = "import { " + specs.join(", ") + ' } from "' + mod + '";';
  return one.length <= 150 ? one : "import {\n" + specs.map((s) => "  " + s + ",").join("\n") + '\n} from "' + mod + '";';
}

// ---- 生成目标模块 ----
const header = (m: string): string =>
  "// " + m + " —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl 第 " + seg + " 段；设计卡 docs/plan/decl_check_split_design.md §3.2）。\n";

function annotate(stmt: ts.VariableStatement, full: string, base: number): string {
  // 对 ANNOTATE 里的名字补只读标注（FC-3）；full 是语句原文，base 是它在 text 中的起点
  const d = stmt.declarationList.declarations[0];
  const a = ANNOTATE[d.name.getText(sf)];
  if (a === undefined) return full;
  const edits: { pos: number; end: number; repl: string }[] = [];
  if (a.type !== undefined) {
    if (d.type) edits.push({ pos: d.type.getStart(sf) - base, end: d.type.getEnd() - base, repl: a.type });
    else edits.push({ pos: d.name.getEnd() - base, end: d.name.getEnd() - base, repl: ": " + a.type });
  }
  if (a.asConst && d.initializer) edits.push({ pos: d.initializer.getEnd() - base, end: d.initializer.getEnd() - base, repl: " as const" });
  edits.sort((x, y) => y.pos - x.pos);
  let out = full;
  for (const e of edits) out = out.slice(0, e.pos) + e.repl + out.slice(e.end);
  return out;
}

const outFiles = new Map<string, string>();
const importedByMovedFrom = new Set<ts.ImportSpecifier>();
for (const [m, _ns] of planBy) {
  const stmts = moved.filter((t) => modOfTop.get(t) === m);
  const extImports = new Map<ts.ImportDeclaration, Set<ts.ImportSpecifier>>();
  const internal = new Map<string, Map<string, boolean>>(); // 模块 → (名字 → 仅类型)
  const bodies: string[] = [];
  for (const t of stmts) {
    const r = refsOf(t.stmt);
    for (const s of r.imports) {
      const decl = s.parent.parent.parent as ts.ImportDeclaration;
      (extImports.get(decl) ?? extImports.set(decl, new Set()).get(decl)!).add(s);
      importedByMovedFrom.add(s);
    }
    for (const o of r.tops) {
      if (o === t) continue;
      const om = modOfTop.get(o) ?? (o.names.map((n) => ASSIGN[n]).find((x) => x !== undefined) ?? "decl_check.ts");
      if (om === m) continue; // 同模块内，不用 import
      if (om === "decl_check.ts" || MODULE_SEGMENT[om] > seg) fail("上行引用：" + t.names.join(",") + " 引用了尚未落地的 " + o.names.join(",") + "（" + om + "）");
      const per = internal.get(om) ?? internal.set(om, new Map()).get(om)!;
      for (const n of o.names) per.set(n, o.isType);
    }
    // 语句原文（含前导注释），补 export 与只读标注
    const fs = t.stmt.getFullStart(), st = t.stmt.getStart(sf), en = t.stmt.getEnd();
    let full = text.slice(fs, en);
    if (ts.isVariableStatement(t.stmt)) full = annotate(t.stmt, full, fs);
    const rel = st - fs;
    const hasExport = ts.getModifiers(t.stmt as ts.HasModifiers)?.some((x) => x.kind === ts.SyntaxKind.ExportKeyword) ?? false;
    if (!hasExport) full = full.slice(0, rel) + "export " + full.slice(rel);
    bodies.push(full.replace(/^\s*\n/, "").replace(/^\n+/, ""));
  }
  const lines: string[] = [];
  for (const [decl, specs] of extImports) {
    let mod = (decl.moduleSpecifier as ts.StringLiteral).text;
    if (mod.startsWith("./")) mod = "../" + mod.slice(2); else if (mod.startsWith("../")) mod = "../" + mod;
    const sorted = [...specs].sort((a, b) => a.getStart(sf) - b.getStart(sf));
    lines.push(mkImport(sorted.map((s) => (specTypeOnly(s) ? "type " : "") + specText(s)), mod));
  }
  for (const [om, per] of [...internal].sort((a, b) => MODULE_SEGMENT[a[0]] - MODULE_SEGMENT[b[0]] || a[0].localeCompare(b[0]))) {
    lines.push(mkImport([...per].map(([n, ty]) => (ty ? "type " : "") + n), "./" + modFile(om)));
  }
  outFiles.set(m, header(m) + lines.join("\n") + (lines.length ? "\n\n" : "\n") + bodies.join("\n\n") + "\n");
}

// ---- 改写入口文件 ----
const remaining = tops.filter((t) => !movedSet.has(t)).map((t) => t.stmt);
const usedByRemaining = new Set<ts.ImportSpecifier>();
const needFromMoved = new Map<string, Map<string, boolean>>();
const remainingRoots = sf.statements.filter((s) => !movedSet.has(topOf.get(s) as Top) && !ts.isImportDeclaration(s));
for (const s of remainingRoots) {
  const r = refsOf(s);
  for (const i of r.imports) usedByRemaining.add(i);
  for (const o of r.tops) {
    if (!movedSet.has(o)) continue;
    const om = modOfTop.get(o)!;
    const per = needFromMoved.get(om) ?? needFromMoved.set(om, new Map()).get(om)!;
    for (const n of o.names) per.set(n, o.isType);
  }
}
// 删除搬走的语句（含前导注释），并整理 import
const cuts: { pos: number; end: number; repl: string }[] = [];
for (const t of moved) cuts.push({ pos: t.stmt.getFullStart(), end: t.stmt.getEnd(), repl: "" });
const importDecls = sf.statements.filter(ts.isImportDeclaration);
for (const decl of importDecls) {
  const nb = decl.importClause?.namedBindings;
  if (!nb || !ts.isNamedImports(nb)) continue;
  const drop = nb.elements.filter((e) => importedByMovedFrom.has(e) && !usedByRemaining.has(e));
  if (drop.length === 0) continue;
  const keep = nb.elements.filter((e) => !drop.includes(e));
  if (keep.length === 0 && !decl.importClause?.name) { cuts.push({ pos: decl.getStart(sf), end: decl.getEnd(), repl: "" }); continue; }
  const kind = decl.importClause!.isTypeOnly ? "import type " : "import ";
  const body = keep.map((e) => (decl.importClause!.isTypeOnly ? "" : e.isTypeOnly ? "type " : "") + specText(e));
  const one = kind + "{ " + body.join(", ") + ' } from "' + (decl.moduleSpecifier as ts.StringLiteral).text + '";';
  const rep = one.length <= 150 ? one : kind + "{\n" + body.map((b) => "  " + b + ",").join("\n") + '\n} from "' + (decl.moduleSpecifier as ts.StringLiteral).text + '";';
  cuts.push({ pos: decl.getStart(sf), end: decl.getEnd(), repl: rep });
}
const lastImport = importDecls[importDecls.length - 1];
const newImports = [...needFromMoved].sort((a, b) => MODULE_SEGMENT[a[0]] - MODULE_SEGMENT[b[0]] || a[0].localeCompare(b[0]))
  .map(([om, per]) => mkImport([...per].map(([n, ty]) => (ty ? "type " : "") + n), "./decl_check/" + modFile(om))).join("\n");
cuts.push({ pos: lastImport.getEnd(), end: lastImport.getEnd(), repl: "\n" + newImports });
cuts.sort((a, b) => b.pos - a.pos || b.end - a.end);
let outText = text;
for (const c of cuts) outText = outText.slice(0, c.pos) + c.repl + outText.slice(c.end);
outText = outText.replace(/\n{3,}/g, "\n\n");

mkdirSync(join(root, DIR), { recursive: true });
for (const [m, content] of outFiles) writeFileSync(join(root, "src/verify", m), content);
writeFileSync(entryPath, outText);
for (const [m, ns] of planBy) console.log(m + "：" + ns.length + " 条语句");
console.log("入口 " + ENTRY + "：" + text.split("\n").length + " 行 → " + outText.split("\n").length + " 行；import 回灌 " + needFromMoved.size + " 个模块");
