// decl_check 拆分：搬迁等价性核对（设计卡 §6.0 (b)、防线 FC-10；任务 T-20261119-decl-check-split-impl）。
// 用法（在 compiler/ 下）：node tools/decl_split_equiv.ts --prev <上一段副本>/compiler --cur <本段副本>/compiler
// 对归属清单里每个符号：在 --prev 与 --cur 两棵树里各找到它的声明（顶层或 checkDeclRules 闭包内部），
// 去掉注释与 export 修饰后用 TypeScript 打印器规范化再逐字比较。允许的差异（设计卡 §6.0）：
//   1. 闭包变量改成 dc.<分组>.<字段>；2. 新增的 dc 形参与实参；3. import / export 头。
// 此外 FC-3 的只读标注（清单 ANNOTATE 表里的 9 项）比较时去掉类型标注，单独计数，不算“不同”。
// 第 1 段只搬顶层符号，没有 dc 改写，所以只做第 3 类；第 2 段起在本文件补 dc 还原规则（清单里的 dc 路径表）。
import ts from "typescript";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ANNOTATE, ASSIGN } from "./decl_split_manifest.ts";

const args = process.argv.slice(2);
const opt = (k: string): string => { const i = args.indexOf(k); if (i < 0 || !args[i + 1]) { console.error("用法：decl_split_equiv.ts --prev <dir> --cur <dir>"); process.exit(2); } return args[i + 1]; };
const prevRoot = opt("--prev"), curRoot = opt("--cur");

type Found = { node: ts.Node; sf: ts.SourceFile; file: string; where: "top" | "inner" };
function filesOf(root: string): string[] {
  const out = [join(root, "src/verify/decl_check.ts")];
  const d = join(root, "src/verify/decl_check");
  if (existsSync(d)) for (const f of readdirSync(d).sort()) if (f.endsWith(".ts")) out.push(join(d, f));
  return out;
}
function collect(root: string): Map<string, Found[]> {
  const m = new Map<string, Found[]>();
  const add = (n: string, f: Found): void => { (m.get(n) ?? m.set(n, []).get(n)!).push(f); };
  for (const file of filesOf(root)) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
    const names = (st: ts.Statement): string[] =>
      ts.isFunctionDeclaration(st) && st.name ? [st.name.text]
        : ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) ? [st.name.text]
        : ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText(sf)) : [];
    for (const st of sf.statements) {
      for (const n of names(st)) add(n, { node: st, sf, file, where: "top" });
      if (ts.isFunctionDeclaration(st) && st.name?.text === "checkDeclRules" && st.body)
        for (const s2 of st.body.statements) for (const n of names(s2)) add(n, { node: s2, sf, file, where: "inner" });
    }
  }
  return m;
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
function normalize(f: Found, name: string): string {
  const ann = ANNOTATE[name] !== undefined;
  const tf: ts.TransformerFactory<ts.Node> = (ctx) => (root) => {
    const visit = (n: ts.Node): ts.Node => {
      if (ann && ts.isVariableDeclaration(n) && n.name.getText(f.sf) === name) {
        return ctx.factory.updateVariableDeclaration(n, n.name, n.exclamationToken, undefined, n.initializer ? ts.visitNode(n.initializer, visit) as ts.Expression : undefined);
      }
      return ts.visitEachChild(n, visit, ctx);
    };
    return ts.visitNode(root, visit)!;
  };
  const res = ts.transform(f.node, [tf]);
  let node = res.transformed[0];
  // 去掉 export 修饰
  if (ts.canHaveModifiers(node)) {
    const mods = ts.getModifiers(node)?.filter((x) => x.kind !== ts.SyntaxKind.ExportKeyword);
    const f2 = ts.factory;
    if (ts.isFunctionDeclaration(node)) node = f2.updateFunctionDeclaration(node, mods, node.asteriskToken, node.name, node.typeParameters, node.parameters, node.type, node.body);
    else if (ts.isInterfaceDeclaration(node)) node = f2.updateInterfaceDeclaration(node, mods, node.name, node.typeParameters, node.heritageClauses, node.members);
    else if (ts.isTypeAliasDeclaration(node)) node = f2.updateTypeAliasDeclaration(node, mods, node.name, node.typeParameters, node.type);
    else if (ts.isVariableStatement(node)) node = f2.updateVariableStatement(node, mods, node.declarationList);
  }
  let out = printer.printNode(ts.EmitHint.Unspecified, node, f.sf);
  if (ann) out = out.replace(/ as const\b/g, "");
  res.dispose();
  return out;
}

const prev = collect(prevRoot), cur = collect(curRoot);
let same = 0, annOnly = 0, relocated = 0;
const diffs: string[] = [];
const symbols = Object.keys(ASSIGN).filter((n) => prev.has(n) || cur.has(n));
for (const n of symbols) {
  const p = prev.get(n) ?? [], c = cur.get(n) ?? [];
  if (p.length !== 1) { diffs.push(n + "：--prev 里有 " + p.length + " 处定义（应恰好 1 处）"); continue; }
  if (c.length !== 1) { diffs.push(n + "：--cur 里有 " + c.length + " 处定义（应恰好 1 处" + (c.length ? "：" + c.map((x) => x.file.replace(curRoot + "/", "")).join("、") : "") + "）"); continue; }
  const a = normalize(p[0], n), b = normalize(c[0], n);
  const rel = (x: Found, r: string): string => x.file.slice(r.length) + (x.where === "inner" ? "#inner" : "");
  if (rel(p[0], prevRoot) !== rel(c[0], curRoot)) relocated++;
  if (a === b) { same++; if (ANNOTATE[n] !== undefined && printer.printNode(ts.EmitHint.Unspecified, p[0].node, p[0].sf) !== printer.printNode(ts.EmitHint.Unspecified, c[0].node, c[0].sf)) annOnly++; continue; }
  const al = a.split("\n"), bl = b.split("\n");
  const first = al.findIndex((l, i) => l !== bl[i]);
  diffs.push(n + "：规范化后不同（首个不同行 " + (first + 1) + "）\n    --prev: " + (al[first] ?? "(无)").trim().slice(0, 160) + "\n    --cur : " + (bl[first] ?? "(无)").trim().slice(0, 160));
}
for (const d of diffs) console.log("不同 " + d);
console.log("等价性核对：相同 " + same + " / 不同 " + diffs.length + "（本段位置变动 " + relocated + " 个，其余原地未动）" + (annOnly ? "（其中 " + annOnly + " 项仅补了只读标注）" : ""));
process.exit(diffs.length ? 1 : 0);
