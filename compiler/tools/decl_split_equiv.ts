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
const seg = segArg === undefined ? 0 : Number(segArg); // 0 = 不带段号：没有配方与工厂，只核对符号、执行块次序与清单覆盖

type Found = { node: ts.Node; sf: ts.SourceFile; file: string; where: "top" | "inner" | "nested" };
const entryName = "checkDeclRules";
function filesOf(root: string): string[] {
  const out = [join(root, "src/verify/decl_check.ts")];
  const d = join(root, "src/verify/decl_check");
  if (existsSync(d)) for (const f of readdirSync(d).sort()) if (f.endsWith(".ts")) out.push(join(d, f));
  return out;
}
const recipeNames = new Set(Object.values(RECIPES).flatMap((rs) => rs.map((r) => r.name)));
type Tree = { defs: Map<string, Found[]>; sfs: Map<string, ts.SourceFile>; closure?: ts.Block; entrySf?: ts.SourceFile; checker: ts.TypeChecker; root: string; topNames: { name: string; file: string; scope: "top" | "inner" | "nested" }[] };
const declNames = (st: ts.Statement, sf: ts.SourceFile): string[] =>
  ts.isFunctionDeclaration(st) && st.name ? [st.name.text]
    : ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) ? [st.name.text]
    : ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText(sf)) : [];
function collect(root: string): Tree {
  const files0 = filesOf(root);
  const program = ts.createProgram(files0, { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true, types: ["node"] });
  const tree: Tree = { defs: new Map(), sfs: new Map(), checker: program.getTypeChecker(), root, topNames: [] };
  const add = (n: string, f: Found): void => { (tree.defs.get(n) ?? tree.defs.set(n, []).get(n)!).push(f); tree.topNames.push({ name: n, file: f.file, scope: f.where }); };
  for (const file of files0) {
    const sf = program.getSourceFile(file)!;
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
  // 函数里若有名为 dc 的局部变量（第 2 段之前的 dynDowncast 结果），整个函数里的 dc 都先改名 dcast，再做 dc 还原（两侧都做：第 1 段的新侧还没改名，第 2 段起新侧已经是 dcast）
  const renameDc = hasLocalDc(node);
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
          return f.createIdentifier(Object.hasOwn(ALIASES, callee) ? ALIASES[callee] : callee);
        }
      }
      if (ts.isIdentifier(n)) {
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


// ---- S2：绑定等价（验收线要求）----
// 对被比较的节点，用 TypeChecker 把其中每个非局部标识符引用解析到“原始声明”：清单里的符号 → sym:名字；外部模块的导出 → ext:<相对路径>#名字；
// 全局 → global:名字。新旧两侧按出现次序逐个对照。局部变量、共享绑定、dc 本身不在此列（共享绑定由 dc 还原那一步按清单核对）。
function bindingKeys(nodes: ts.Node[], tree: Tree, side: "old" | "new"): string[] {
  const out: string[] = [];
  const ck = tree.checker;
  const relPath = (f: string): string => f.slice(tree.root.length + 1);
  const isSplitFile = (f: string): boolean => f.startsWith(join(tree.root, "src/verify/decl_check/")) || f === join(tree.root, "src/verify/decl_check.ts");
  const visit = (n: ts.Node, rootNode: ts.Node): void => {
    // 补只读标注的变量：类型标注不算（单独计数）
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && Object.hasOwn(ANNOTATE, n.name.text)) { if (n.initializer) visit(n.initializer, rootNode); return; }
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const skip = ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p) || ts.isTypeParameterDeclaration(p)) && p.name === n) ||
        (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isQualifiedName(p) && p.right === n) || (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isPropertySignature(p) && p.name === n) || (ts.isMethodSignature(p) && p.name === n) || ts.isImportSpecifier(p) || (ts.isBindingElement(p) && p.propertyName === n) ||
        (ts.isLabeledStatement(p) && p.label === n) || (ts.isBreakOrContinueStatement(p) && p.label === n) || ts.isPropertyDeclaration(p) && p.name === n;
      // dc 形参的类型标注里的名字不算
      let inDcType = false;
      for (let c: ts.Node | undefined = n; c && c !== rootNode; c = c.parent) if (ts.isParameter(c) && ts.isIdentifier(c.name) && c.name.text === "dc") { inDcType = c.type !== undefined && n.pos >= c.type.pos && n.end <= c.type.end; break; }
      if (!skip && !inDcType) {
        let sym = ck.getSymbolAtLocation(n);
        if (ts.isShorthandPropertyAssignment(p)) sym = ck.getShorthandAssignmentValueSymbol(p);
        let name = n.text;
        if (Object.hasOwn(ALIASES, name)) name = ALIASES[name];
        if (sym) {
          let d = sym.declarations?.[0];
          if (d && ts.isImportSpecifier(d)) {
            const al = ck.getAliasedSymbol(sym);
            const ad = al.declarations?.[0];
            if (ad) { const f = ad.getSourceFile().fileName; out.push(name + "→" + (isSplitFile(f) ? "sym:" + al.name : f.includes("node_modules/") || f.includes("/typescript/lib/") ? "global:" + al.name : "ext:" + relPath(f) + "#" + al.name)); }
            else out.push(name + "→ext?");
          } else if (d) {
            const inside = d.getSourceFile() === rootNode.getSourceFile() && d.pos >= rootNode.pos && d.end <= rootNode.end;
            const isSelf = d === rootNode || (ts.isVariableStatement(rootNode) && d === rootNode.declarationList.declarations[0]);
            const f = d.getSourceFile().fileName;
            if (inside && !isSelf) { /* 局部 */ }
            else if (f.includes("node_modules/") || f.includes("/typescript/lib/") || !f.startsWith(tree.root)) out.push(name + "→global:" + sym.name);
            else if (ts.isParameter(d)) { /* 闭包形参（共享绑定 / fileStem / dc 形参）：不在此列 */ }
            else {
              let cur: ts.Node = d;
              while (cur.parent && !ts.isSourceFile(cur.parent) && !(ts.isBlock(cur.parent) && cur.parent.parent && ts.isFunctionDeclaration(cur.parent.parent) && ["checkDeclRules", ...recipeNames, "createDeclCheckCtx"].includes((cur.parent.parent as ts.FunctionDeclaration).name?.text ?? ""))) cur = cur.parent;
              const nm = ts.isVariableStatement(cur) ? cur.declarationList.declarations[0].name.getText() : (cur as ts.FunctionDeclaration).name?.getText() ?? sym.name;
              if (side === "new" && nm === "dc") { /* dc 本身 */ }
              else if (Object.hasOwn(SHARED, nm) || nm === "notes" || nm === "dc") { /* 共享绑定 */ }
              else out.push(name + "→sym:" + (Object.hasOwn(ALIASES, nm) ? ALIASES[nm] : nm));
            }
          }
        } else if (!ts.isPropertyAccessExpression(p)) out.push(name + "→unresolved");
      }
    }
    ts.forEachChild(n, (c) => visit(c, rootNode));
  };
  for (const nd of nodes) visit(nd, nd);
  return out;
}
let bindN = 0;
const keyDiffs = (label: string, a: string[], b: string[]): void => {
  bindN++;
  const n = Math.max(a.length, b.length);
  if (process.env.EQUIV_DEBUG === label) console.error("PREV", a.join(" | "), "\nCUR ", b.join(" | "));
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) { diffs.push(label + "：绑定不同（第 " + (i + 1) + " 个非局部引用）\n    --prev: " + (a[i] ?? "(无)") + "\n    --cur : " + (b[i] ?? "(无)")); return; }
};

let extra = 0;
// 1. 符号逐个比较
const symbols = Object.keys(ASSIGN).filter((n) => prev.defs.has(n) || cur.defs.has(n));
for (const n of symbols) {
  const p = prev.defs.get(n) ?? [], c = cur.defs.get(n) ?? [];
  if (p.length !== 1) { diffs.push(n + "：--prev 里有 " + p.length + " 处定义（应恰好 1 处）"); continue; }
  if (c.length !== 1) { diffs.push(n + "：--cur 里有 " + c.length + " 处定义（应恰好 1 处" + (c.length ? "：" + c.map((x) => rel(x, curRoot)).join("、") : "") + "）"); continue; }
  const a = normalize(p[0].node, p[0].sf, "old", n), b = normalize(c[0].node, c[0].sf, "new", n);
  if (rel(p[0], prevRoot) !== rel(c[0], curRoot)) relocated++;
  keyDiffs(n, bindingKeys([p[0].node], prev, "old"), bindingKeys([c[0].node], cur, "new"));
  if (a === b) { same++; if (ANNOTATE[n] !== undefined && printer.printNode(ts.EmitHint.Unspecified, p[0].node, p[0].sf) !== printer.printNode(ts.EmitHint.Unspecified, c[0].node, c[0].sf)) annOnly++; continue; }
  showDiff(n, a, b);
}

// 2. 第 N 段：配方、工厂、余下执行块、返回对象
if (true) {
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
    keyDiffs("配方 " + r.name, bindingKeys(oldStmts, prev, "old"), bindingKeys([...f.node.body.statements], cur, "new"));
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
    keyDiffs("createDeclCheckCtx", bindingKeys(oldStmts, prev, "old"), bindingKeys(newStmts, cur, "new"));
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
  // S2：余下执行块的绑定
  const oldMainNodes: ts.Node[] = [], newMainNodes: ts.Node[] = [];
  for (const st of prev.closure!.statements) { if (partIdx.has(st) || declNames(st, prev.entrySf!).length > 0 || factorySet.has(st) || isRecipeCall(st) !== null) continue; oldMainNodes.push(st); }
  for (const st of cur.closure!.statements) { if (declNames(st, cur.entrySf!).length > 0 || isRecipeCall(st) !== null) continue; newMainNodes.push(st); }
  keyDiffs("闭包里余下的执行块", bindingKeys(oldMainNodes, prev, "old"), bindingKeys(newMainNodes, cur, "new"));
}

// ---- S3：反向覆盖（验收线要求）：两棵树里每个顶层声明、闭包内部声明、配方 / 工厂入口里的直接声明，都必须在清单里 ----
const allowedNames = new Set<string>([
  ...Object.keys(ASSIGN), ...recipeNames, ...Object.values(RECIPES).flatMap((rs) => rs.flatMap((r) => r.parts.flatMap((p) => ("decl" in p ? [p.decl] : [])))),
  "checkDeclRules", "createDeclCheckCtx", "dc", "notes", "DeclCheckInputs", "DeclCheckLedger", "DeclCheckState", "DeclCheckCache", "DeclCheckCtx",
  ...Object.keys(SHARED).filter((n) => !n.includes(".")), ...Object.keys(ALIASES),
]);
let s3Checked = 0;
for (const [label, tree, root] of [["--prev", prev, prevRoot], ["--cur", cur, curRoot]] as const) {
  for (const t of tree.topNames) {
    s3Checked++;
    if (!allowedNames.has(t.name)) diffs.push("清单外的声明 " + t.name + "（" + label + "：" + t.file.slice(root.length + 1) + "，" + t.scope + "）：搬迁不许夹带清单外的声明");
  }
}

for (const d of diffs) console.log("不同 " + d);
console.log("等价性核对：相同 " + same + " / 不同 " + diffs.length + "（本段位置变动 " + relocated + " 个符号" + (extra ? "，另核对配方 / 工厂 / 执行次序 " + extra + " 项" : "") + "，其余原地未动；绑定等价 " + bindN + " 项；清单覆盖 " + s3Checked + " 个声明）" +
  (annOnly ? "（其中 " + annOnly + " 项仅补了只读标注）" : "") + (wrapCount ? "（含回调包装还原 " + wrapCount + " 处）" : ""));
process.exit(diffs.length ? 1 : 0);
