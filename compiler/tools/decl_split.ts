// decl_check 拆分 codemod（设计卡 docs/plan/archive/decl_check_split_design.md §6.0 (a)；任务 T-20261119-decl-check-split-impl）。
// 用法（在 compiler/ 下）：
//   node tools/decl_split.ts plan  --segment N    # 只列出本段要搬的符号、dc 改写与问题，不写文件
//   node tools/decl_split.ts apply --segment N    # 搬迁并改写，写 src/verify/decl_check/*.ts 与 src/verify/decl_check.ts
// 机制：基于 TypeScript AST 与 TypeChecker 的符号解析，取声明的原始文本（含前导注释）按清单搬迁；
// 对共享绑定与搬出闭包的内部函数做 dc 改写（不手改）；import 头按“引用符号 → 所在模块”自动生成。
// 归属清单、共享绑定表、配方只在 tools/decl_split_manifest.ts。
// 第 1 段只搬顶层符号；第 2 段起搬闭包内部符号、做 dc 改写、生成 createDeclCheckCtx。
import ts from "typescript";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALIASES, ALLOWED_UPWARD, ANNOTATE, ASSIGN, FACTORY_MAINS, MODULE_LAYER, MODULE_SEGMENT, RECIPES, SHARED } from "./decl_split_manifest.ts";

const ENTRY = "src/verify/decl_check.ts";
const DIR = "src/verify/decl_check";
function fail(msg: string): never { console.error("decl_split：" + msg); process.exit(1); }

const args = process.argv.slice(2);
const cmd = args[0];
const segIdx = args.indexOf("--segment");
const seg = segIdx >= 0 ? Number(args[segIdx + 1]) : NaN;
if ((cmd !== "plan" && cmd !== "apply") || !Number.isInteger(seg)) fail("用法：decl_split.ts plan|apply --segment N");

const root = process.cwd();
const entryPath = join(root, ENTRY);
const program = ts.createProgram([entryPath], {
  target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true, types: ["node"],
});
const checker = program.getTypeChecker();
const sf = program.getSourceFile(entryPath)!;
const text = sf.getFullText();

// ---- 条目：顶层与闭包内部的声明 ----
type Item = { stmt: ts.Statement; name: string; scope: "top" | "inner"; kind: "fn" | "val" | "type"; module?: string; effSeg?: number };
const closureFn = sf.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === "checkDeclRules")!;
const closureBody = closureFn.body!;
const items: Item[] = [];
const itemsOfStmt = new Map<ts.Node, Item[]>();
const byName = new Map<string, Item>();
const addItem = (it: Item): void => {
  items.push(it); (itemsOfStmt.get(it.stmt) ?? itemsOfStmt.set(it.stmt, []).get(it.stmt)!).push(it);
  if (byName.has(it.name)) fail("名字重复：" + it.name);
  byName.set(it.name, it);
};
const declItems = (st: ts.Statement, scope: "top" | "inner"): void => {
  if (ts.isFunctionDeclaration(st) && st.name) addItem({ stmt: st, name: st.name.text, scope, kind: "fn" });
  else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) addItem({ stmt: st, name: st.name.text, scope, kind: "type" });
  else if (ts.isVariableStatement(st)) {
    if (st.declarationList.declarations.length !== 1) fail("变量语句含多个声明符：" + st.getText(sf).slice(0, 60));
    const d = st.declarationList.declarations[0];
    const isFn = !!d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
    addItem({ stmt: st, name: d.name.getText(sf), scope, kind: isFn ? "fn" : "val" });
  }
};
for (const st of sf.statements) if (st !== closureFn) declItems(st, "top");
for (const st of closureBody.statements) declItems(st, "inner");
const isDeclStmt = (st: ts.Statement): boolean => itemsOfStmt.has(st);
const mains = closureBody.statements.filter((s) => !isDeclStmt(s));
const itemOfDecl = (d: ts.Node): Item | undefined => {
  let cur: ts.Node = d;
  while (cur.parent && cur.parent !== sf && cur.parent !== closureBody) cur = cur.parent;
  return itemsOfStmt.get(cur)?.[0];
};

for (const it of items) {
  const m = ASSIGN[it.name];
  if (m !== undefined) { it.module = m; it.effSeg = it.scope === "inner" ? Math.max(MODULE_SEGMENT[m], 2) : MODULE_SEGMENT[m]; }
}
const layerOf = (m: string): number => MODULE_LAYER.indexOf(m);
const upwardOk = (from: string, to: string): boolean => ALLOWED_UPWARD.some(([a, b]) => a === from && b === to);

// ---- 本段要搬的条目 ----
const recipes = RECIPES[seg] ?? [];
const recipeDecls = new Set(recipes.flatMap((r) => r.parts.flatMap((p) => ("decl" in p ? [p.decl] : []))));
const recipeMains = new Set(recipes.flatMap((r) => r.parts.flatMap((p) => ("main" in p ? [p.main] : []))));
const factoryMains = new Set(FACTORY_MAINS[seg] ?? []);
const sharedDeclNames = new Set(Object.keys(SHARED).filter((n) => !n.includes(".")).concat(["notes"]));
const moved: Item[] = items.filter((it) => it.module !== undefined && it.module !== "decl_check.ts" && it.effSeg === seg &&
  !sharedDeclNames.has(it.name) && !recipeDecls.has(it.name) && !(it.name in ALIASES));
const movedSet = new Set(moved);
const movedByStmt = new Map<ts.Node, Item>(moved.map((m) => [m.stmt, m]));

// ---- 共享绑定 / 参数 / 别名的符号 ----
const paramSyms = new Map<ts.Symbol, string>();
for (const p of closureFn.parameters) { const s = checker.getSymbolAtLocation(p.name); if (s) paramSyms.set(s, p.name.getText(sf)); }
const sharedVarSyms = new Map<ts.Symbol, string>();
for (const it of items) if (it.scope === "inner" && (it.name in SHARED || it.name === "notes")) {
  const d = (it.stmt as ts.VariableStatement).declarationList.declarations[0];
  const s = checker.getSymbolAtLocation(d.name); if (s) sharedVarSyms.set(s, it.name);
}
// 第 2 段之后闭包里有唯一的 const dc；引用它的函数也算“碰共享状态”（需要 dc），但读写已经是 dc.<分组>.<字段> 写法，不再改写
let closureDcSym: ts.Symbol | undefined;
for (const st of closureBody.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (d.name.getText(sf) === "dc") closureDcSym = checker.getSymbolAtLocation(d.name);
const sharedOfSymbol = (sym: ts.Symbol | undefined): string | undefined => {
  if (!sym) return undefined;
  if (sym === closureDcSym) return "<dc>";
  const p = paramSyms.get(sym); if (p !== undefined && p in SHARED) return p;
  return sharedVarSyms.get(sym);
};
const nonSharedParams = new Set(["fileStem", "pkgLabels"]);

function fnNodeOf(it: Item): ts.FunctionLikeDeclaration {
  const st = it.stmt;
  if (ts.isFunctionDeclaration(st)) return st;
  if (ts.isVariableStatement(st)) { const init = st.declarationList.declarations[0].initializer; if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return init; }
  return fail("找不到函数节点：" + it.name);
}

// ---- 分析一棵子树：引用的 import 说明符、条目、共享绑定，并收集 dc 改写 ----
type Edit = { pos: number; end: number; repl: string };
type Analysis = {
  imports: Set<ts.ImportSpecifier>; items: Set<Item>; shared: Set<string>; edits: Edit[]; problems: string[];
  callsDc: Set<Item>; // 被引用且需要 dc 的搬迁函数
  wrapped: string[]; // 非调用引用，已包成箭头
};
const needsDc = new Set<Item>(); // 稍后由不动点算出

function analyze(rootNode: ts.Node, opts: { rewrite: boolean; skipDeclName?: ts.Node }): Analysis {
  const a: Analysis = { imports: new Set(), items: new Set(), shared: new Set(), edits: [], problems: [], callsDc: new Set(), wrapped: [] };
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n !== opts.skipDeclName) {
      const p = n.parent;
      const isDeclName = ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) && p.name === n) ||
        (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isQualifiedName(p) && p.right === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n) || (ts.isMethodSignature(p) && p.name === n) ||
        ts.isImportSpecifier(p) || (ts.isBindingElement(p) && p.propertyName === n) || (ts.isTypeParameterDeclaration(p) && p.name === n) ||
        (ts.isLabeledStatement(p) && p.label === n) || (ts.isBreakOrContinueStatement(p) && p.label === n);
      if (!isDeclName || (n.text === "dc" && !ts.isPropertyAccessExpression(p))) {
        // 与 dc 同名的既有局部变量（checkPattern / bindPattern / checkPatternShape 里的向下转型结果）改名 dcast，免得遮蔽 dc 形参
        if (n.text === "dc" && opts.rewrite && !(ts.isPropertyAccessExpression(p) && p.name === n) && checker.getSymbolAtLocation(n) !== closureDcSym) a.edits.push({ pos: n.getStart(sf), end: n.getEnd(), repl: "dcast" });
      }
      if (!isDeclName) {
        let sym = checker.getSymbolAtLocation(n);
        const shorthand = ts.isShorthandPropertyAssignment(p) && p.name === n;
        if (shorthand) sym = checker.getShorthandAssignmentValueSymbol(p as ts.ShorthandPropertyAssignment);
        const d = sym?.declarations?.[0];
        const sh = sharedOfSymbol(sym);
        if (sh !== undefined) {
          a.shared.add(sh);
          if (opts.rewrite && sh !== "<dc>") {
            if (sh === "notes") {
              const pa = p;
              if (ts.isPropertyAccessExpression(pa) && pa.expression === n && (pa.name.text === "callInst" || pa.name.text === "ctorInst")) {
                a.edits.push({ pos: n.getStart(sf), end: pa.getEnd(), repl: "dc." + SHARED["notes." + pa.name.text] });
              } else a.problems.push("notes 的非 callInst / ctorInst 用法：" + p.getText(sf).slice(0, 60));
            } else if (shorthand) a.edits.push({ pos: n.getStart(sf), end: n.getEnd(), repl: n.text + ": dc." + SHARED[sh] });
            else a.edits.push({ pos: n.getStart(sf), end: n.getEnd(), repl: "dc." + SHARED[sh] });
          }
        } else if (d && d.getSourceFile() === sf) {
          if (ts.isImportSpecifier(d)) a.imports.add(d);
          else if (ts.isParameter(d) && d.parent === closureFn) {
            const pn = d.name.getText(sf);
            if (nonSharedParams.has(pn)) a.items.add({ stmt: closureFn, name: "<param:" + pn + ">", scope: "inner", kind: "val" });
          } else if (d.pos >= rootNode.pos && d.end <= rootNode.end && d !== rootNode &&
            !(ts.isVariableStatement(rootNode) && d === rootNode.declarationList.declarations[0])) {
            // 根语句内部的局部声明（形参、局部变量、内层函数）：不是对条目的引用
          } else {
            const it = itemOfDecl(d);
            if (it !== undefined) {
              // 别名：改成原函数
              const aliasTo = ALIASES[it.name];
              const target = aliasTo !== undefined ? byName.get(aliasTo)! : it;
              if (!(target.stmt === rootNode && target.name === it.name)) a.items.add(target);
              const isCall = ts.isCallExpression(p) && p.expression === n;
              if (aliasTo !== undefined && opts.rewrite && (isCall || target.kind !== "fn" || !needsDc.has(target) || ts.isTypeQueryNode(p))) a.edits.push({ pos: n.getStart(sf), end: n.getEnd(), repl: aliasTo });
              if (target.kind === "fn" && movedSet.has(target) && target.scope === "inner" && needsDc.has(target)) {
                a.callsDc.add(target);
                if (opts.rewrite) {
                  if (isCall) {
                    const call = p as ts.CallExpression;
                    a.edits.push({ pos: call.arguments.pos, end: call.arguments.pos, repl: "dc" + (call.arguments.length > 0 ? ", " : "") });
                  } else if (!ts.isTypeQueryNode(p)) {
                    // 非调用引用（当回调传递等）：包一层箭头，参数照原函数的形参表原样转发；等价性核对会还原这种包装
                    const fnNode = fnNodeOf(target);
                    const ps = fnNode.parameters;
                    if (ps.some((x) => x.dotDotDotToken !== undefined || !ts.isIdentifier(x.name))) a.problems.push("非调用引用 " + target.name + " 的形参含剩余 / 解构，无法自动包装");
                    const names = ps.map((x, i) => (x.name as ts.Identifier).text + (ps.some((y, j) => j !== i && (y.name as ts.Identifier).text === (x.name as ts.Identifier).text) ? String(i) : ""));
                    const sig = names.map((nm, i) => {
                      if (ps[i].questionToken === undefined && ps[i].initializer === undefined) return nm;
                      // 可选形参没有上下文类型时会变成隐式 any：标上原类型（只支持关键字类型，其余报问题）
                      const tt = ps[i].type?.getText(sf) ?? "";
                      if (!/^(string|number|boolean|bigint)$/.test(tt)) a.problems.push("非调用引用 " + target.name + " 的可选形参类型 " + tt + " 无法自动标注");
                      return nm + "?: " + tt;
                    });
                    const wrapped = "(" + sig.join(", ") + ") => " + (aliasTo !== undefined ? aliasTo : n.text) + "(dc" + (names.length ? ", " : "") + names.join(", ") + ")";
                    a.edits.push({ pos: n.getStart(sf), end: n.getEnd(), repl: wrapped });
                    a.wrapped.push(target.name + "（第 " + (sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1) + " 行：" + p.getText(sf).replace(/\s+/g, " ").slice(0, 60) + "）");
                  }
                }
              }
            }
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(rootNode);
  return a;
}

// 先对每个搬迁条目做一遍不带改写的分析，算 needsDc 不动点
const baseAn = new Map<Item, Analysis>();
for (const m of moved) baseAn.set(m, analyze(m.stmt, { rewrite: false }));
const sharedTouch = new Set<Item>(moved.filter((m) => m.kind === "fn" && baseAn.get(m)!.shared.size > 0));
for (const m of sharedTouch) needsDc.add(m);
for (let changed = true; changed; ) {
  changed = false;
  for (const m of moved) {
    if (m.kind !== "fn" || needsDc.has(m)) continue;
    for (const r of baseAn.get(m)!.items) if (needsDc.has(r)) { needsDc.add(m); changed = true; break; }
  }
}
// 配方入口一律带 dc
const recipeItems: { r: (typeof recipes)[number] }[] = recipes.map((r) => ({ r }));

// ---- 计划输出 ----
const planBy = new Map<string, string[]>();
for (const m of moved) (planBy.get(m.module!) ?? planBy.set(m.module!, []).get(m.module!)!).push(m.name + (needsDc.has(m) ? "(dc)" : ""));
for (const r of recipes) (planBy.get(r.module) ?? planBy.set(r.module, []).get(r.module)!).push(r.name + "(配方)");
if (cmd === "plan") {
  for (const [m, ns] of planBy) console.log(m + "（" + ns.length + "）：" + ns.join(" "));
  console.log("搬迁 " + moved.length + " 条声明，" + recipes.length + " 个配方入口；需要 dc 的函数 " + needsDc.size + " 个");
  process.exit(0);
}

// ---- 取一个条目的改写后文本 ----
const specTypeOnly = (s: ts.ImportSpecifier): boolean => s.isTypeOnly || (s.parent.parent.isTypeOnly ?? false);
const specText = (s: ts.ImportSpecifier): string => (s.propertyName ? s.propertyName.text + " as " + s.name.text : s.name.text);
const modFile = (m: string): string => m.replace("decl_check/", "");

function applyEdits(src: string, base: number, edits: Edit[]): string {
  const es = edits.map((e) => ({ pos: e.pos - base, end: e.end - base, repl: e.repl })).sort((x, y) => y.pos - x.pos || y.end - x.end);
  let out = src;
  for (const e of es) out = out.slice(0, e.pos) + e.repl + out.slice(e.end);
  return out;
}
function fillDc(s: string): string {
  // @@DC@@ + 被调函数名占位：被调函数需要 dc 才写入 "dc"，否则删掉实参（含紧跟的逗号）
  return s.replace(/@@DC@@(, )?@@(\w+)@@/g, (_m, comma: string | undefined, name: string) => (needsDc.has(byName.get(name)!) ? "dc" + (comma ?? "") : ""));
}
function annotateVar(st: ts.VariableStatement, full: string, base: number): string {
  const d = st.declarationList.declarations[0];
  const a = ANNOTATE[d.name.getText(sf)];
  if (a === undefined) return full;
  const edits: Edit[] = [];
  if (a.type !== undefined) {
    if (d.type) edits.push({ pos: d.type.getStart(sf), end: d.type.getEnd(), repl: a.type });
    else edits.push({ pos: d.name.getEnd(), end: d.name.getEnd(), repl: ": " + a.type });
  }
  if (a.asConst && d.initializer) edits.push({ pos: d.initializer.getEnd(), end: d.initializer.getEnd(), repl: " as const" });
  return applyEdits(full, base, edits);
}
/** 去掉闭包内缩进的两个空格（模板字符串里的行不动，免得改了字符串内容） */
function deindent(item: ts.Node, s: string, base: number): string {
  const skip: [number, number][] = [];
  const walk = (n: ts.Node): void => {
    if (ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || ts.isStringLiteral(n) || ts.isRegularExpressionLiteral(n)) skip.push([n.getStart(sf) - base, n.getEnd() - base]);
    ts.forEachChild(n, walk);
  };
  walk(item);
  let pos = 0;
  const out: string[] = [];
  for (const line of s.split("\n")) {
    const inStr = skip.some(([a, b]) => pos > a && pos <= b);
    out.push(!inStr && line.startsWith("  ") ? line.slice(2) : line);
    pos += line.length + 1;
  }
  return out.join("\n");
}

/** 一个声明条目 → 目标模块里的文本 */
function emitItem(it: Item): { text: string; an: Analysis } {
  const an = analyze(it.stmt, { rewrite: true });
  const st = it.stmt;
  const fs = st.getFullStart(), en = st.getEnd(), start = st.getStart(sf);
  const edits = [...an.edits];
  // 签名里加 dc 形参
  if (needsDc.has(it)) {
    const fnNode = fnNodeOf(it);
    const ps = fnNode.parameters;
    const afterParen = text.slice(ps.pos - 1, ps.pos) === "(";
    if (ts.isArrowFunction(fnNode) && !afterParen) {
      edits.push({ pos: ps[0].getStart(sf), end: ps[0].getEnd(), repl: "(dc: DeclCheckCtx, " + ps[0].getText(sf) + ")" });
    } else edits.push({ pos: ps.pos, end: ps.pos, repl: "dc: DeclCheckCtx" + (ps.length > 0 ? ", " : "") });
  }
  let full = text.slice(fs, en);
  full = fillDc(applyEdits(full, fs, edits));
  // 补标注（只对变量语句）。annotateVar 的位置按原文，先于 dc 改写不会冲突（容器常量没有 dc 改写）
  if (ts.isVariableStatement(st) && ANNOTATE[it.name] !== undefined) full = annotateVar(st, text.slice(fs, en), fs);
  const rel = start - fs;
  const hasExport = ts.getModifiers(st as ts.HasModifiers)?.some((x) => x.kind === ts.SyntaxKind.ExportKeyword) ?? false;
  if (!hasExport) full = full.slice(0, rel) + "export " + full.slice(rel);
  if (it.scope === "inner") full = deindent(st, full, fs);
  return { text: full.replace(/^\s*\n/, "").replace(/^\n+/, ""), an };
}

// ---- 组装目标模块 ----
type ModBuild = { bodies: string[]; ext: Map<ts.ImportDeclaration, Set<ts.ImportSpecifier>>; internal: Map<string, Map<string, boolean>>; needCtx: boolean };
const mods = new Map<string, ModBuild>();
const mod = (m: string): ModBuild => mods.get(m) ?? (mods.set(m, { bodies: [], ext: new Map(), internal: new Map(), needCtx: false }), mods.get(m)!);
const problems: string[] = [];
const wrappedLog: string[] = [];
const importedByMoved = new Set<ts.ImportSpecifier>();

const noteRefs = (m: string, an: Analysis, self: Set<Item>, ignoreParams = false): void => {
  const b = mod(m);
  for (const s of an.imports) {
    const decl = s.parent.parent.parent as ts.ImportDeclaration;
    importedByMoved.add(s);
    const ms = (decl.moduleSpecifier as ts.StringLiteral).text;
    const mm = ms.match(/^\.\/decl_check\/(\w+)\.ts$/);
    if (mm) {
      // 入口里早先落地的模块的 import：对新文件来说是同目录兄弟（或自己）
      const om = "decl_check/" + mm[1] + ".ts";
      if (om === m) continue;
      if (layerOf(om) > layerOf(m) && !upwardOk(m, om)) { problems.push("上行 import：" + m + " → " + om + "（" + specText(s) + "）"); continue; }
      const per = b.internal.get(om) ?? b.internal.set(om, new Map()).get(om)!;
      per.set(specText(s), specTypeOnly(s));
      continue;
    }
    (b.ext.get(decl) ?? b.ext.set(decl, new Set()).get(decl)!).add(s);
  }
  for (const o of an.items) {
    if (self.has(o) || o.name.startsWith("<param:")) { if (o.name.startsWith("<param:") && !ignoreParams) problems.push(m + " 引用了闭包形参 " + o.name); continue; }
    if (o.module === undefined) { problems.push(m + " 引用了清单里没有的 " + o.name + "（" + o.scope + "）"); continue; }
    if (o.module === m) continue;
    if (o.module === "decl_check.ts" || (o.effSeg ?? 99) > seg) { problems.push("上行引用：" + m + " 引用了尚未落地的 " + o.name + "（" + o.module + "，第 " + o.effSeg + " 段）"); continue; }
    if (layerOf(o.module) > layerOf(m) && !upwardOk(m, o.module)) { problems.push("上行 import：" + m + " → " + o.module + "（" + o.name + "）"); continue; }
    const per = b.internal.get(o.module) ?? b.internal.set(o.module, new Map()).get(o.module)!;
    per.set(o.name, o.kind === "type");
  }
  if (an.shared.size > 0 && m !== "decl_check/context.ts") b.needCtx = true;
};

for (const it of moved) {
  const { text: t, an } = emitItem(it);
  problems.push(...an.problems);
  for (const w of an.wrapped) wrappedLog.push(it.name + "：" + w);
  mod(it.module!).bodies.push(t);
  noteRefs(it.module!, an, new Set([it]));
  if (needsDc.has(it) && it.module !== "decl_check/context.ts") mod(it.module!).needCtx = true;
}
// 配方入口
function partText(p: { decl: string } | { main: number }): { text: string; stmt: ts.Statement } {
  const st = "decl" in p ? byName.get(p.decl)?.stmt : mains[p.main];
  if (!st) fail("配方里找不到：" + JSON.stringify(p));
  return { text: "", stmt: st };
}
const recipeStmts = new Set<ts.Statement>();
const recipeEmit = new Map<string, string>();
for (const r of recipes) {
  const bodyParts: string[] = [];
  const an: Analysis = { imports: new Set(), items: new Set(), shared: new Set(), edits: [], problems: [], callsDc: new Set(), wrapped: [] };
  for (const p of r.parts) {
    const st = partText(p).stmt;
    recipeStmts.add(st);
    const a = analyze(st, { rewrite: true });
    for (const k of ["imports", "items", "shared"] as const) for (const v of a[k] as Set<unknown>) (an[k] as Set<unknown>).add(v);
    problems.push(...a.problems); an.wrapped.push(...a.wrapped);
    const fs = st.getFullStart(), en = st.getEnd();
    bodyParts.push(fillDc(applyEdits(text.slice(fs, en), fs, a.edits)).replace(/^\s*\n/, "").replace(/^\n+/, ""));
  }
  const body = bodyParts.join("\n\n");
  const full = "export function " + r.name + "(dc: DeclCheckCtx" + (r.params ?? []).map(([n, t]) => ", " + n + ": " + t).join("") + "): void {\n" + body.replace(/^\n+/, "") + "\n}";
  mod(r.module).bodies.push(full);
  noteRefs(r.module, an, new Set(r.parts.flatMap((p) => ("decl" in p ? [byName.get(p.decl)!] : []))), (r.params ?? []).length > 0);
  for (const w of an.wrapped) wrappedLog.push(r.name + "：" + w);
  if (r.module !== "decl_check/context.ts") mod(r.module).needCtx = true;
  recipeEmit.set(r.name, r.module);
}

// ---- createDeclCheckCtx（context.ts） ----
const factoryStmts: ts.Statement[] = [];
for (const it of items) if (it.scope === "inner" && (sharedDeclNames.has(it.name) || recipeDecls.has(it.name) && false)) factoryStmts.push(it.stmt);
for (const k of factoryMains) factoryStmts.push(mains[k]);
factoryStmts.sort((x, y) => x.getStart(sf) - y.getStart(sf));
// anyTypeParamNames 等“只读集合”也是 sharedDeclNames 的成员（SHARED 里无点的键），上面已含
const factoryAn: Analysis = { imports: new Set(), items: new Set(), shared: new Set(), edits: [], problems: [], callsDc: new Set(), wrapped: [] };
const factoryBodies: string[] = [];
for (const st of factoryStmts) {
  const a = analyze(st, { rewrite: false });
  for (const k of ["imports", "items"] as const) for (const v of a[k] as Set<unknown>) (factoryAn[k] as Set<unknown>).add(v);
  const fs = st.getFullStart(), en = st.getEnd();
  let t = text.slice(fs, en).replace(/^\s*\n/, "").replace(/^\n+/, "");
  if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Let) !== 0) t = t.replace(/^(\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*)let /, "$1const ");
  factoryBodies.push(deindent(st, t, fs));
}
if (factoryStmts.length > 0) {
  const sharedNames = Object.keys(SHARED).map((n) => n);
  const field = (n: string): string => {
    const [g, f] = SHARED[n].split(".");
    return g + "|" + f + "|" + n;
  };
  const groups: Record<string, string[]> = { in: [], ledger: [], state: [], cache: [] };
  for (const n of sharedNames) { const [g, f, src] = field(n).split("|"); groups[g].push("    " + f + (src === f ? "" : ": " + src) + ","); }
  const ret = "  return {\n" + (["in", "ledger", "state", "cache"] as const).map((g) => "    " + g + ": {\n" + groups[g].map((l) => "  " + l).join("\n") + "\n    },").join("\n") + "\n  };";
  const fac = "export function createDeclCheckCtx(\n  file: ModuleFile,\n  blueprints: readonly ModuleFile[],\n  priorDiags: readonly SemaDiagnostic[],\n  declRefs: ReadonlyMap<object, DeclRef>,\n  pkgLabels?: ReadonlyMap<string, string>,\n): DeclCheckCtx {\n" +
    factoryBodies.join("\n\n") + "\n\n" + ret + "\n}";
  // 工厂放在接口之后、其它搬迁条目之前
  mod("decl_check/context.ts").bodies.unshift(fac);
  noteRefs("decl_check/context.ts", factoryAn, new Set(), true);
}
if (problems.length > 0) { for (const p of problems) console.error("问题：" + p); fail(problems.length + " 个问题，未写任何文件"); }

// ---- 写模块文件 ----
const CTX_TYPES = `/**
 * 检查上下文（设计卡 §2.2）：按生命周期与写权限分四个只读子对象，叶字段共 30 个（上限 32，FC-4）。
 * 每个共享绑定只在这里出现一次，不在闭包里留镜像变量（FC-2）。
 */
export interface DeclCheckInputs {
  readonly file: ModuleFile;
  readonly blueprints: readonly ModuleFile[];
  readonly priorDiags: readonly SemaDiagnostic[];
  readonly declRefs: ReadonlyMap<object, DeclRef>;
  readonly idx: DeclIndex;
  readonly curModKey: string;
  readonly predIx: PredIndex;
  readonly anyTypeParamNames: ReadonlySet<string>;
  readonly importedNames: ReadonlySet<string>;
  readonly importPathSegs: ReadonlySet<string>;
  readonly importCAliases: ReadonlySet<string>;
  readonly moduleGated: boolean;
  readonly fnTypeidParams: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 效应账本：只经 effect(dc, …) 写入；每一项都受 probeGuard 监控 */
export interface DeclCheckLedger {
  readonly out: SemaDiagnostic[];
  readonly callInst: Map<Expr, Noted<CallInstNote>>;
  readonly ctorInst: Map<Expr, Noted<readonly TypeExpr[]>>;
  readonly assocAmbig: Map<Expr, string>;
  readonly assocOverlap: Set<Expr>;
  readonly typeIdEntries: TypeIdEntry[];
  readonly gatedPending: { readonly span: SourceSpan; readonly where: string }[];
  readonly reportedConstCycles: Set<string>;
  instUndet: readonly boolean[];
}

/** 栈式动态遍历状态：进入作用域前保存、退出时（含 try/finally）成对恢复 */
export interface DeclCheckState {
  ctx: FnCtx;
  activeCandidateSets: ReadonlyMap<string, CandSet>;
  settleCover: Set<object> | null;
  pendingUnprovable: { msg: string; span: SourceSpan }[] | null;
  newStackOperand: Expr | null;
  lastGatedOwner: string;
}

/** 幂等求值缓存 */
export interface DeclCheckCache {
  readonly constValCache: Map<string, ConstVal | null>;
  probeAll: Expr[] | null;
}

export interface DeclCheckCtx {
  readonly in: DeclCheckInputs;
  readonly ledger: DeclCheckLedger;
  readonly state: DeclCheckState;
  readonly cache: DeclCheckCache;
}`;

type ImpMap = Map<string, Map<string, boolean>>; // 模块说明符 → (说明符文本 → 仅类型)
const CTX_EXTRA: [string, string[]][] = [
  ["../../core/ast.ts", ["type ModuleFile", "type Expr", "type TypeExpr", "type CallInst as CallInstNote"]],
  ["../../frontend/span.ts", ["type SourceSpan"]],
  ["../ownership_checker.ts", ["type SemaDiagnostic"]],
  ["../../resolve/module_paths.ts", ["type DeclRef"]],
  ["../predicates.ts", ["type PredIndex"]],
  ["../../sema/type_id.ts", ["type TypeIdEntry"]],
  ["./decl_index.ts", ["type DeclIndex"]],
  ["./type_utils.ts", ["type CandSet"]],
];
function addImp(map: ImpMap, mod0: string, spec: string): void {
  const typeOnly = spec.startsWith("type ");
  const text0 = typeOnly ? spec.slice(5) : spec;
  const per = map.get(mod0) ?? map.set(mod0, new Map()).get(mod0)!;
  const prev = per.get(text0);
  per.set(text0, prev === undefined ? typeOnly : prev && typeOnly); // 任一处是值导入就是值导入
}
function importsOfBuild(b: ModBuild): ImpMap {
  const map: ImpMap = new Map();
  for (const [decl, specs] of b.ext) {
    let m = (decl.moduleSpecifier as ts.StringLiteral).text;
    if (m.startsWith("./")) m = "../" + m.slice(2); else if (m.startsWith("../")) m = "../" + m;
    for (const s of [...specs].sort((x, y) => x.getStart(sf) - y.getStart(sf))) addImp(map, m, (specTypeOnly(s) ? "type " : "") + specText(s));
  }
  for (const [om, per] of [...b.internal].sort((x, y) => layerOf(x[0]) - layerOf(y[0]))) for (const [n, ty] of per) addImp(map, "./" + modFile(om), (ty ? "type " : "") + n);
  return map;
}
function renderImports(map: ImpMap): string[] {
  const out: string[] = [];
  const mk = (specs: string[], m: string): string => {
    const one = "import { " + specs.join(", ") + ' } from "' + m + '";';
    return one.length <= 150 ? one : "import {\n" + specs.map((s) => "  " + s + ",").join("\n") + '\n} from "' + m + '";';
  };
  for (const [m, per] of map) out.push(mk([...per].map(([t, ty]) => (ty ? "type " : "") + t), m));
  return out;
}

mkdirSync(join(root, DIR), { recursive: true });
const header = (m: string): string => "// " + m + " —— 自 verify/decl_check.ts 搬出（T-20261119-decl-check-split-impl；设计卡 docs/plan/archive/decl_check_split_design.md §3.2）。\n";
const written: string[] = [];
for (const [m, b] of mods) {
  const path = join(root, "src/verify", m);
  if (b.needCtx && m !== "decl_check/context.ts") {
    const per = b.internal.get("decl_check/context.ts") ?? b.internal.set("decl_check/context.ts", new Map()).get("decl_check/context.ts")!;
    per.set("DeclCheckCtx", true);
  }
  const map = importsOfBuild(b);
  if (m === "decl_check/context.ts") for (const [mm, specs] of CTX_EXTRA) for (const s of specs) addImp(map, mm, s);
  let content: string;
  if (existsSync(path)) {
    // 已有模块（第 1 段落地的 codes / type_utils 等）：把已有 import 与新 import 并起来重新生成，再把本段条目接在后面
    const old = readFileSync(path, "utf8");
    const osf = ts.createSourceFile(path, old, ts.ScriptTarget.ES2024, true);
    const oldImports = osf.statements.filter(ts.isImportDeclaration);
    const merged: ImpMap = new Map();
    for (const d of oldImports) {
      const nb = d.importClause?.namedBindings;
      const mod0 = (d.moduleSpecifier as ts.StringLiteral).text;
      if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) addImp(merged, mod0, (d.importClause!.isTypeOnly || e.isTypeOnly ? "type " : "") + (e.propertyName ? e.propertyName.text + " as " + e.name.text : e.name.text));
    }
    for (const [mm, per] of map) for (const [t, ty] of per) addImp(merged, mm, (ty ? "type " : "") + t);
    const first = oldImports.length ? oldImports[0].getFullStart() : old.indexOf("\n") + 1;
    const last = oldImports.length ? oldImports[oldImports.length - 1].getEnd() : first;
    content = old.slice(0, first).replace(/\s*$/, "\n") + renderImports(merged).join("\n") + old.slice(last).replace(/\s*$/, "\n") + "\n" + b.bodies.join("\n\n") + "\n";
  } else {
    const lines = renderImports(map);
    const ctxTypes = m === "decl_check/context.ts" ? CTX_TYPES.trim() + "\n\n" : "";
    content = header(m) + lines.join("\n") + (lines.length ? "\n\n" : "\n") + ctxTypes + b.bodies.join("\n\n") + "\n";
  }
  writeFileSync(path, content);
  written.push(m + "：" + b.bodies.length + " 条");
}

// ---- 改写入口文件 ----
const movedStmts = new Set<ts.Node>([...moved.map((m) => m.stmt)]);
const removeStmts = new Set<ts.Statement>();
for (const it of items) if (it.scope === "inner" && (sharedDeclNames.has(it.name) || it.name in ALIASES || recipeDecls.has(it.name))) removeStmts.add(it.stmt);
for (const m of moved) removeStmts.add(m.stmt as ts.Statement);
for (const k of factoryMains) removeStmts.add(mains[k]);
for (const s of recipeStmts) removeStmts.add(s);
// 闭包外的顶层条目也可能被搬走（如 Noted、checkErrorDecl）：已含在 moved 里
const cuts: Edit[] = [];
const outerEdits: Edit[] = [];
const needFromMoved = new Map<string, Map<string, boolean>>();
const remainingAn: Analysis = { imports: new Set(), items: new Set(), shared: new Set(), edits: [], problems: [], callsDc: new Set(), wrapped: [] };
const remainingStmts: ts.Statement[] = [];
const isDcDecl = (s: ts.Statement): boolean => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.name.getText(sf) === "dc");
for (const st of sf.statements) {
  if (ts.isImportDeclaration(st)) continue;
  if (st === closureFn) { for (const s2 of closureBody.statements) if (!removeStmts.has(s2) && !isDcDecl(s2)) remainingStmts.push(s2); continue; }
  if (!removeStmts.has(st)) remainingStmts.push(st);
}
for (const s2 of closureBody.statements) if (isDcDecl(s2)) for (const v of analyze(s2, { rewrite: false }).imports) remainingAn.imports.add(v); // dc 声明本身不改写，只算它用到的 import
for (const st of remainingStmts) {
  const a = analyze(st, { rewrite: true });
  problems.push(...a.problems);
  for (const w of a.wrapped) wrappedLog.push("<闭包余下>：" + w);
  for (const v of a.imports) remainingAn.imports.add(v);
  for (const e of a.edits) outerEdits.push(e);
  for (const o of a.items) {
    if (!movedSet.has(o) && !recipeEmit.has(o.name)) continue;
    const per = needFromMoved.get(o.module!) ?? needFromMoved.set(o.module!, new Map()).get(o.module!)!;
    per.set(o.name, o.kind === "type");
  }
}
if (problems.length > 0) { for (const p of problems) console.error("问题：" + p); fail(problems.length + " 个问题（入口文件），已写的模块文件请人工回滚"); }
// 配方入口与 createDeclCheckCtx 在闭包里的引用
for (const r of recipes) { const per = needFromMoved.get(r.module) ?? needFromMoved.set(r.module, new Map()).get(r.module)!; per.set(r.name, false); }
if (!closureBody.statements.some((s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.name.getText(sf) === "dc"))) { const per = needFromMoved.get("decl_check/context.ts") ?? needFromMoved.set("decl_check/context.ts", new Map()).get("decl_check/context.ts")!; per.set("createDeclCheckCtx", false); }
// 被删语句：整段（含前导注释）删除；配方入口调用留在 at 指定的 part 原位
for (const st of removeStmts) cuts.push({ pos: st.getFullStart(), end: st.getEnd(), repl: "" });
const firstStmt = closureBody.statements[0];
const closureHasDc = closureBody.statements.some((s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.name.getText(sf) === "dc"));
// 闭包第一句前插入 dc 创建（第 2 段；之后的段闭包里已经有）
if (!closureHasDc) cuts.push({ pos: closureBody.getStart(sf) + 1, end: closureBody.getStart(sf) + 1, repl: "\n  const dc = createDeclCheckCtx(file, blueprints, priorDiags, declRefs, pkgLabels);" });
void firstStmt;
for (const r of recipes) {
  const at = r.at ?? 0;
  const p = r.parts[at];
  const st = partText(p).stmt;
  cuts.push({ pos: st.getEnd(), end: st.getEnd(), repl: "\n  " + r.name + "(dc" + (r.params ?? []).map(([n]) => ", " + n).join("") + ");" });
}
// 其余语句里的 dc 改写
const allEdits = [...outerEdits];
const importDecls = sf.statements.filter(ts.isImportDeclaration);
const usedByRemaining = new Set<ts.ImportSpecifier>(remainingAn.imports);
const existingInternalSet = new Set(importDecls.filter((d) => /^\.\/decl_check\//.test((d.moduleSpecifier as ts.StringLiteral).text)));
for (const decl of importDecls) {
  if (existingInternalSet.has(decl)) continue; // 内部 import 整体重新生成（见下）
  const nb = decl.importClause?.namedBindings;
  if (!nb || !ts.isNamedImports(nb)) continue;
  const drop = nb.elements.filter((e) => importedByMoved.has(e) && !usedByRemaining.has(e));
  if (drop.length === 0) continue;
  const keep = nb.elements.filter((e) => !drop.includes(e));
  if (keep.length === 0 && !decl.importClause?.name) { cuts.push({ pos: decl.getStart(sf), end: decl.getEnd(), repl: "" }); continue; }
  const kind = decl.importClause!.isTypeOnly ? "import type " : "import ";
  const body = keep.map((e) => (decl.importClause!.isTypeOnly ? "" : e.isTypeOnly ? "type " : "") + specText(e));
  const mod0 = (decl.moduleSpecifier as ts.StringLiteral).text;
  const one = kind + "{ " + body.join(", ") + ' } from "' + mod0 + '";';
  cuts.push({ pos: decl.getStart(sf), end: decl.getEnd(), repl: one.length <= 150 ? one : kind + "{\n" + body.map((b) => "  " + b + ",").join("\n") + '\n} from "' + mod0 + '";' });
}
// 已有的 ./decl_check/*.ts import（第 1 段加的）与本段新增的合并：重新生成这些行
const existingInternal = importDecls.filter((d) => /^\.\/decl_check\//.test((d.moduleSpecifier as ts.StringLiteral).text));
const merged = new Map<string, Map<string, boolean>>();
for (const d of existingInternal) {
  const m = "decl_check/" + (d.moduleSpecifier as ts.StringLiteral).text.replace("./decl_check/", "");
  const nb = d.importClause?.namedBindings;
  if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) if (usedByRemaining.has(e)) (merged.get(m) ?? merged.set(m, new Map()).get(m)!).set(e.name.text, specTypeOnly(e));
  cuts.push({ pos: d.getFullStart(), end: d.getEnd(), repl: "" });
}
for (const [m, per] of needFromMoved) { const mm = merged.get(m) ?? merged.set(m, new Map()).get(m)!; for (const [n, ty] of per) mm.set(n, ty); }
const mkImp = (specs: string[], m: string): string => {
  const one = "import { " + specs.join(", ") + ' } from "' + m + '";';
  return one.length <= 150 ? one : "import {\n" + specs.map((s) => "  " + s + ",").join("\n") + '\n} from "' + m + '";';
};
const lastImport = importDecls.filter((d) => !existingInternal.includes(d)).at(-1)!;
const newImports = [...merged].sort((a, b) => layerOf(a[0]) - layerOf(b[0])).map(([m, per]) => mkImp([...per].map(([n, ty]) => (ty ? "type " : "") + n), "./decl_check/" + modFile(m))).join("\n");
cuts.push({ pos: lastImport.getEnd(), end: lastImport.getEnd(), repl: "\n" + newImports });
// 应用：先去掉落在被删范围里的改写，再倒序应用
const inCut = (e: Edit): boolean => [...removeStmts].some((s) => e.pos >= s.getFullStart() && e.end <= s.getEnd());
const finalEdits = [...allEdits.filter((e) => !inCut(e)), ...cuts].sort((x, y) => y.pos - x.pos || y.end - x.end);
if (process.env.DECL_SPLIT_DEBUG) {
  const lo = text.indexOf("S5a 审计钩子") - 400, hi = lo + 900;
  for (const e of finalEdits) if (e.end >= lo && e.pos <= hi) console.error("EDIT", e.pos, e.end, JSON.stringify(e.repl.slice(0, 60)));
}
let outText = text;
for (const e of finalEdits) outText = outText.slice(0, e.pos) + e.repl + outText.slice(e.end);
outText = fillDc(outText).replace(/\n{3,}/g, "\n\n");
writeFileSync(entryPath, outText);
for (const w of written) console.log(w);
for (const w of wrappedLog) console.log("回调包装：" + w);
console.log("入口 " + ENTRY + "：" + text.split("\n").length + " 行 → " + outText.split("\n").length + " 行");
