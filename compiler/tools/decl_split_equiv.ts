// decl_check 拆分：搬迁等价性核对（设计卡 §6.0 (b)、防线 FC-10；任务 T-20261119-decl-check-split-impl）。
// 用法（在 compiler/ 下）：node tools/decl_split_equiv.ts --prev <上一段副本>/compiler --cur <本段副本>/compiler [--segment N]
// 对归属清单里每个符号：在 --prev 与 --cur 两棵树里各找到它的声明（顶层、checkDeclRules 闭包内部、配方入口函数内部），
// 去掉注释与 export 修饰后用 TypeScript 打印器规范化再逐字比较。允许的差异（设计卡 §6.0）：
//   1. 闭包变量改成 dc.<分组>.<字段>；2. 新增的 dc 形参与实参；3. import / export 头。
// 比较前对新侧做的还原（都只对应上面三类的机械后果，清单是 tools/decl_split_manifest.ts）：
//   dc.<分组>.<字段> → 旧闭包变量（SHARED）；删首位形参 dc；删调用首位实参 dc；回调包装 (a, b) => F(dc, a, b) → F；
//   旧侧：别名 normalize → normalizeTy（ALIASES），与 dc 同名的局部变量 dc → dcast（RENAME_LOCAL）。
// 另有：FC-3 补只读标注（清单 ANNOTATE）比较时去掉类型标注并单独计数；简写属性 { x } 与 { x: x } 视为相同。
// --segment N 给出时，还核对：配方入口函数体 = 配方各原语句按序拼接；createDeclCheckCtx 的声明 / 执行块 = 旧闭包里对应语句；
// 返回对象的 30 个叶字段与清单一一对应；闭包里余下的执行块逐个与旧侧对应。
import ts from "typescript";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ALIASES, ANNOTATE, ASSIGN, FACTORY_MAINS, RECIPES, RENAME_LOCAL, SHARED } from "./decl_split_manifest.ts";

const args = process.argv.slice(2);
const opt = (k: string, req = true): string | undefined => { const i = args.indexOf(k); if (i < 0 || !args[i + 1]) { if (req) { console.error("用法：decl_split_equiv.ts --prev <dir> --cur <dir> [--segment N]"); process.exit(2); } return undefined; } return args[i + 1]; };
const prevRoot = opt("--prev")!, curRoot = opt("--cur")!;
const segArg = opt("--segment", false);
const seg = segArg === undefined ? undefined : Number(segArg);

type Found = { node: ts.Node; sf: ts.SourceFile; file: string; where: "top" | "inner" | "nested" };
const entryName = "checkDeclRules";
function filesOf(root: string): string[] {
  const out = [join(root, "src/verify/decl_check.ts")];
  const d = join(root, "src/verify/decl_check");
  if (existsSync(d)) for (const f of readdirSync(d).sort()) if (f.endsWith(".ts")) out.push(join(d, f));
  return out;
}
const recipeNames = new Set(Object.values(RECIPES).flatMap((rs) => rs.map((r) => r.name)));
type Tree = { defs: Map<string, Found[]>; sfs: Map<string, ts.SourceFile>; closure?: ts.Block; entrySf?: ts.SourceFile };
const declNames = (st: ts.Statement, sf: ts.SourceFile): string[] =>
  ts.isFunctionDeclaration(st) && st.name ? [st.name.text]
    : ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) ? [st.name.text]
    : ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText(sf)) : [];
function collect(root: string): Tree {
  const tree: Tree = { defs: new Map(), sfs: new Map() };
  const add = (n: string, f: Found): void => { (tree.defs.get(n) ?? tree.defs.set(n, []).get(n)!).push(f); };
  for (const file of filesOf(root)) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
    tree.sfs.set(file, sf);
    for (const st of sf.statements) {
      for (const n of declNames(st, sf)) add(n, { node: st, sf, file, where: "top" });
      if (ts.isFunctionDeclaration(st) && st.body) {
        if (st.name?.text === entryName) { tree.closure = st.body; tree.entrySf = sf; for (const s2 of st.body.statements) for (const n of declNames(s2, sf)) add(n, { node: s2, sf, file, where: "inner" }); }
        else if (st.name && (recipeNames.has(st.name.text) || st.name.text === "createDeclCheckCtx")) for (const s2 of st.body.statements) for (const n of declNames(s2, sf)) add(n, { node: s2, sf, file, where: "nested" });
      }
    }
  }
  return tree;
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const REV: Map<string, string> = new Map(Object.entries(SHARED).map(([n, p]) => [p, n])); // "state.ctx" → "ctx"
let wrapCount = 0;
function hasLocalDc(node: ts.Node): boolean {
  let found = false;
  const walk = (n: ts.Node): void => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === "dc") found = true; if (!found) ts.forEachChild(n, walk); };
  walk(node);
  return found;
}
function normalize(node: ts.Node, sf: ts.SourceFile, side: "old" | "new", name: string | null): string {
  const ann = name !== null && ANNOTATE[name] !== undefined;
  // 旧侧的函数里若有名为 dc 的局部变量（第 2 段之前的 dynDowncast 结果），整个函数里的 dc 都先改名 dcast，再做 dc 还原
  const renameDc = side === "old" && hasLocalDc(node);
  const f = ts.factory;
  const tf: ts.TransformerFactory<ts.Node> = (ctx) => (rootNode) => {
    const visit = (n: ts.Node): ts.Node => {
      if (renameDc && ts.isIdentifier(n) && n.text === "dc" && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) return f.createIdentifier(RENAME_LOCAL["dc"]);
      // 补只读标注
      if (ann && ts.isVariableDeclaration(n) && n.name.getText(sf) === name)
        return f.updateVariableDeclaration(n, n.name, n.exclamationToken, undefined, n.initializer ? ts.visitNode(n.initializer, visit) as ts.Expression : undefined);
      if (ann && ts.isAsExpression(n) && ts.isTypeReferenceNode(n.type) && n.type.typeName.getText(sf) === "const") return ts.visitNode(n.expression, visit)!;
      // 简写属性 → 完整写法（两侧都做）
      if (ts.isShorthandPropertyAssignment(n)) {
        const nm = n.name.text;
        const full = side === "old" ? nm : nm;
        return f.createPropertyAssignment(nm, f.createIdentifier(full));
      }
      if (!renameDc) {
        // dc.<分组>.<字段> → 旧名（两侧都做：第 2 段之后的上一段副本里已经是 dc 写法）
        if (ts.isPropertyAccessExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === "dc") {
          const key = n.expression.name.text + "." + n.name.text;
          const old = REV.get(key);
          if (old !== undefined) {
            if (old.includes(".")) { const [a, b] = old.split("."); return f.createPropertyAccessExpression(f.createIdentifier(a), b); }
            return f.createIdentifier(old);
          }
        }
        // 删调用首位实参 dc
        if (ts.isCallExpression(n) && n.arguments.length > 0 && ts.isIdentifier(n.arguments[0]) && n.arguments[0].text === "dc" && ts.isIdentifier(n.expression)) {
          return f.updateCallExpression(n, ts.visitNode(n.expression, visit) as ts.Expression, n.typeArguments, ts.visitNodes(f.createNodeArray(n.arguments.slice(1)), visit) as ts.NodeArray<ts.Expression>);
        }
        // 删首位形参 dc
        if ((ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && n.parameters.length > 0 && ts.isIdentifier(n.parameters[0].name) && n.parameters[0].name.text === "dc") {
          const rest = ts.visitNodes(f.createNodeArray(n.parameters.slice(1)), visit) as ts.NodeArray<ts.ParameterDeclaration>;
          const body = n.body ? ts.visitNode(n.body, visit) : undefined;
          if (ts.isFunctionDeclaration(n)) return f.updateFunctionDeclaration(n, n.modifiers as ts.ModifierLike[] | undefined, n.asteriskToken, n.name, n.typeParameters, rest, n.type, body as ts.Block);
          if (ts.isArrowFunction(n)) return f.updateArrowFunction(n, n.modifiers, n.typeParameters, rest, n.type, n.equalsGreaterThanToken, body as ts.ConciseBody);
          return f.updateFunctionExpression(n, n.modifiers, n.asteriskToken, n.name, n.typeParameters, rest, n.type, body as ts.Block);
        }
      }
      // 回调包装 / 手写的单层转发箭头 (a, b) => F([dc,] a, b) → F（两侧都做；新侧带 dc 实参的计入回调包装）
      if (ts.isArrowFunction(n) && ts.isCallExpression(n.body) && ts.isIdentifier(n.body.expression)) {
        const all = [...n.body.arguments];
        const hasDc = all.length > 0 && ts.isIdentifier(all[0]) && all[0].text === "dc";
        const args2 = hasDc ? all.slice(1) : all;
        if (args2.length === n.parameters.length && n.parameters.every((p, i) => ts.isIdentifier(p.name) && !p.dotDotDotToken && ts.isIdentifier(args2[i]) && (args2[i] as ts.Identifier).text === (p.name as ts.Identifier).text)) {
          if (hasDc && side === "new") wrapCount++;
          const callee = n.body.expression.text;
          return f.createIdentifier(side === "old" ? (Object.hasOwn(ALIASES, callee) ? ALIASES[callee] : callee) : callee);
        }
      }
      if (side === "old" && ts.isIdentifier(n)) {
        if (Object.hasOwn(ALIASES, n.text)) return f.createIdentifier(ALIASES[n.text]);
      }
      return ts.visitEachChild(n, visit, ctx);
    };
    return ts.visitNode(rootNode, visit)!;
  };
  const res = ts.transform(node, [tf]);
  let out = res.transformed[0];
  if (ts.canHaveModifiers(out)) {
    const mods = ts.getModifiers(out)?.filter((x) => x.kind !== ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(out)) out = f.updateFunctionDeclaration(out, mods, out.asteriskToken, out.name, out.typeParameters, out.parameters, out.type, out.body);
    else if (ts.isInterfaceDeclaration(out)) out = f.updateInterfaceDeclaration(out, mods, out.name, out.typeParameters, out.heritageClauses, out.members);
    else if (ts.isTypeAliasDeclaration(out)) out = f.updateTypeAliasDeclaration(out, mods, out.name, out.typeParameters, out.type);
    else if (ts.isVariableStatement(out)) out = f.updateVariableStatement(out, mods, out.declarationList);
  }
  let s = printer.printNode(ts.EmitHint.Unspecified, out, sf);
  res.dispose();
  // let / const 差异（工厂里 let 改 const）与行尾空白不算
  s = s.replace(/^let /, "const ");
  return s;
}

const prev = collect(prevRoot), cur = collect(curRoot);
let same = 0, annOnly = 0, relocated = 0;
const diffs: string[] = [];
const showDiff = (label: string, a: string, b: string): void => {
  const al = a.split("\n"), bl = b.split("\n");
  const first = al.findIndex((l, i) => l !== bl[i]);
  const k = first < 0 ? Math.min(al.length, bl.length) : first;
  diffs.push(label + "：规范化后不同（首个不同行 " + (k + 1) + "）\n    --prev: " + (al[k] ?? "(无)").trim().slice(0, 170) + "\n    --cur : " + (bl[k] ?? "(无)").trim().slice(0, 170));
};
const rel = (x: Found, r: string): string => x.file.slice(r.length) + (x.where !== "top" ? "#" + x.where : "");

// 1. 符号逐个比较
const symbols = Object.keys(ASSIGN).filter((n) => prev.defs.has(n) || cur.defs.has(n));
for (const n of symbols) {
  const p = prev.defs.get(n) ?? [], c = cur.defs.get(n) ?? [];
  if (p.length !== 1) { diffs.push(n + "：--prev 里有 " + p.length + " 处定义（应恰好 1 处）"); continue; }
  if (c.length !== 1) { diffs.push(n + "：--cur 里有 " + c.length + " 处定义（应恰好 1 处" + (c.length ? "：" + c.map((x) => rel(x, curRoot)).join("、") : "") + "）"); continue; }
  const a = normalize(p[0].node, p[0].sf, "old", n), b = normalize(c[0].node, c[0].sf, "new", n);
  if (rel(p[0], prevRoot) !== rel(c[0], curRoot)) relocated++;
  if (a === b) { same++; if (ANNOTATE[n] !== undefined && printer.printNode(ts.EmitHint.Unspecified, p[0].node, p[0].sf) !== printer.printNode(ts.EmitHint.Unspecified, c[0].node, c[0].sf)) annOnly++; continue; }
  showDiff(n, a, b);
}

// 2. 第 N 段：配方、工厂、余下执行块、返回对象
let extra = 0;
if (seg !== undefined) {
  const prevMains = (tree: Tree): ts.Statement[] => [...tree.closure!.statements].filter((s) => declNames(s, tree.entrySf!).length === 0);
  const pm = prevMains(prev);
  const listOf = (stmts: ts.Node[], sf: ts.SourceFile, side: "old" | "new"): string[] => stmts.map((s) => normalize(s, sf, side, null));
  const cmpLists = (label: string, a: string[], b: string[]): void => {
    extra++;
    if (a.length !== b.length) { diffs.push(label + "：语句数不同（--prev " + a.length + "，--cur " + b.length + "）"); return; }
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { showDiff(label + " 第 " + (i + 1) + " 条语句", a[i], b[i]); return; }
    same++;
  };
  const prevByName = (n: string): ts.Statement => (prev.defs.get(n) ?? [])[0]?.node as ts.Statement;
  for (const r of RECIPES[seg] ?? []) {
    const f = (cur.defs.get(r.name) ?? [])[0];
    if (!f || !ts.isFunctionDeclaration(f.node) || !f.node.body) { diffs.push("配方 " + r.name + "：--cur 里没有这个入口函数"); continue; }
    const oldStmts = r.parts.map((p) => ("decl" in p ? prevByName(p.decl) : pm[p.main]));
    if (oldStmts.some((s) => !s)) { diffs.push("配方 " + r.name + "：--prev 里找不到某个原语句"); continue; }
    cmpLists("配方 " + r.name, listOf(oldStmts, prev.entrySf!, "old"), listOf([...f.node.body.statements], f.sf, "new"));
  }
  // 工厂
  const fac = (cur.defs.get("createDeclCheckCtx") ?? [])[0];
  if ((FACTORY_MAINS[seg] ?? []).length > 0 && fac && ts.isFunctionDeclaration(fac.node) && fac.node.body) {
    const sharedDecl = new Set([...Object.keys(SHARED).filter((n) => !n.includes(".")), "notes"]);
    const oldDecls = [...prev.closure!.statements].filter((s) => declNames(s, prev.entrySf!).some((n) => sharedDecl.has(n)));
    const oldFactoryMains = (FACTORY_MAINS[seg] ?? []).map((k) => pm[k]);
    const oldStmts = [...oldDecls, ...oldFactoryMains].sort((x, y) => x.getStart(prev.entrySf!) - y.getStart(prev.entrySf!));
    const newStmts = [...fac.node.body.statements];
    const ret = newStmts.pop();
    cmpLists("createDeclCheckCtx 的声明与执行块", listOf(oldStmts, prev.entrySf!, "old"), listOf(newStmts, fac.sf, "new"));
    // 返回对象：30 个叶字段与清单一一对应
    extra++;
    const got = new Map<string, string>();
    if (ret && ts.isReturnStatement(ret) && ret.expression && ts.isObjectLiteralExpression(ret.expression)) {
      for (const g of ret.expression.properties) if (ts.isPropertyAssignment(g) && ts.isObjectLiteralExpression(g.initializer)) {
        for (const fld of g.initializer.properties) {
          if (ts.isShorthandPropertyAssignment(fld)) got.set(g.name.getText(fac.sf) + "." + fld.name.text, fld.name.text);
          else if (ts.isPropertyAssignment(fld)) got.set(g.name.getText(fac.sf) + "." + fld.name.getText(fac.sf), fld.initializer.getText(fac.sf));
        }
      }
    } else diffs.push("createDeclCheckCtx：最后一条不是返回对象字面量");
    const want = new Map(Object.entries(SHARED).map(([n, p]) => [p, n]));
    let bad = 0;
    for (const [p, n] of want) if (got.get(p) !== n) { diffs.push("返回对象字段 " + p + "：应为 " + n + "，实为 " + (got.get(p) ?? "(缺)")); bad++; }
    for (const p of got.keys()) if (!want.has(p)) { diffs.push("返回对象多出字段 " + p); bad++; }
    if (bad === 0) same++;
  } else if ((FACTORY_MAINS[seg] ?? []).length) diffs.push("createDeclCheckCtx：--cur 里没有");
  // 闭包里的执行次序：旧侧把每个配方的各部分折成“在 at 指定处调一次入口”，工厂拿走的执行块不留，其余执行块各自规范化，
  // 与新侧闭包里的语句序列（配方入口调用 + 余下执行块）逐项对照——入口函数的调用次序错了、余下执行块被改了，都在这里红
  const isRecipeCall = (s: ts.Statement): string | null => ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && ts.isIdentifier(s.expression.expression) && recipeNames.has(s.expression.expression.text) &&
    s.expression.arguments.length >= 1 && ts.isIdentifier(s.expression.arguments[0]) && s.expression.arguments[0].text === "dc" ? s.expression.expression.text : null;
  const factorySet = new Set((FACTORY_MAINS[seg] ?? []).map((k) => pm[k]));
  const partIdx = new Map<ts.Statement, { name: string; at: number; idx: number }>();
  for (const r of RECIPES[seg] ?? []) r.parts.forEach((p, idx) => { const st = "decl" in p ? prevByName(p.decl) : pm[p.main]; if (st) partIdx.set(st, { name: r.name, at: r.at ?? 0, idx }); });
  const oldTokens: string[] = [];
  for (const st of prev.closure!.statements) {
    const part = partIdx.get(st);
    if (part) { if (part.idx === part.at) oldTokens.push("调用 " + part.name); continue; }
    if (declNames(st, prev.entrySf!).length > 0 || factorySet.has(st)) continue;
    const rc = isRecipeCall(st);
    oldTokens.push(rc !== null ? "调用 " + rc : normalize(st, prev.entrySf!, "old", null));
  }
  const newTokens: string[] = [];
  for (const st of cur.closure!.statements) {
    if (declNames(st, cur.entrySf!).length > 0) continue;
    const rc = isRecipeCall(st);
    newTokens.push(rc !== null ? "调用 " + rc : normalize(st, cur.entrySf!, "new", null));
  }
  cmpLists("闭包里的执行次序（配方入口调用 + 余下执行块）", oldTokens, newTokens);
}

for (const d of diffs) console.log("不同 " + d);
console.log("等价性核对：相同 " + same + " / 不同 " + diffs.length + "（本段位置变动 " + relocated + " 个符号" + (extra ? "，另核对配方 / 工厂 / 余下执行块 " + extra + " 项" : "") + "，其余原地未动）" +
  (annOnly ? "（其中 " + annOnly + " 项仅补了只读标注）" : "") + (wrapCount ? "（含回调包装还原 " + wrapCount + " 处）" : ""));
process.exit(diffs.length ? 1 : 0);
