// ============================================================================
// sym —— TS 符号查看工具（docs/plan/archive/sym_tool_plan.md）
//
// 不建索引、不常驻、不加依赖：每次用项目已有的 `typescript` 解析现查。
// 只按名字匹配，不做类型解析；同名方法可能误报，输出里带文件和起止行。
//
// 运行（任意目录均可，扫描编译器根的 src/、runtime/、tools/）：
//   node tools/sym.ts compat typeOf assertBool      # 各符号的完整定义，带文件和起止行
//   node tools/sym.ts assertBool compat --callers   # 调用点：所在函数和行号
//   node tools/sym.ts typeOf --in decl_check        # 只查路径含 decl_check 的文件（可重复）
//   node tools/sym.ts typeOf --sig                  # 只输出签名和位置，不输出函数体
//   node tools/sym.ts bigFn --full                  # 定义超 200 行时输出全部（默认截前 200 行）
//
// 退出码：0 全部找到；1 有符号没找到（或无调用点）；2 参数错误。
// ============================================================================

import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_LINES = 200;
const FLAGS = new Set(["--callers", "--sig", "--full", "--help", "-h"]);

const usage = `用法：node tools/sym.ts <符号...> [--callers] [--in <路径子串>] [--sig] [--full]
  --callers   输出调用点（所在函数和行号），不输出定义
  --in <str>  只查路径含 str 的文件，可重复（命中任一即查）
  --sig       只输出签名和位置，不输出函数体
  --full      定义超 ${MAX_LINES} 行时输出全部（默认只输出前 ${MAX_LINES} 行）
  -h, --help  显示本帮助`;

// ---- 参数解析 ---------------------------------------------------------------

const args = process.argv.slice(2);
const syms: string[] = [];
const inFilters: string[] = [];
let callers = false, sig = false, full = false;
const argError = (msg: string): never => {
  console.error(`参数错误：${msg}\n${usage}`);
  process.exit(2);
};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--callers") callers = true;
  else if (a === "--sig") sig = true;
  else if (a === "--full") full = true;
  else if (a === "--help" || a === "-h") { console.log(usage); process.exit(0); }
  else if (a === "--in") {
    const v = args[++i];
    if (v === undefined || v.startsWith("--")) argError("--in 缺参数值");
    inFilters.push(v);
  } else if (a.startsWith("-")) argError(`未知参数 ${a}`);
  else syms.push(a);
}
if (syms.length === 0) argError("没有给出符号");
const want = new Set(syms);

// ---- 收集文件 ---------------------------------------------------------------

const files: string[] = [];
const walk = (d: string): void => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) {
      if (n !== "node_modules" && n !== "archive") walk(p);
    } else if (n.endsWith(".ts") && !n.endsWith(".gen.ts")) files.push(p);
  }
};
for (const d of ["src", "runtime", "tools"]) walk(join(ROOT, d));
files.sort();
const targets = inFilters.length
  ? files.filter((f) => inFilters.some((s) => f.includes(s)))
  : files;

// ---- 符号提取与打印 ----------------------------------------------------------

interface Def { node: ts.Node; kind: string; name: string; }

const nameText = (sf: ts.SourceFile, n: ts.Node | undefined): string | null => {
  if (!n) return null;
  if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n) || ts.isStringLiteral(n)) return n.text;
  return n.getText(sf);
};

// 覆盖：具名函数、（class/object）方法、get/set、变量或对象属性里的函数/箭头函数
const defOf = (sf: ts.SourceFile, n: ts.Node): Def | null => {
  if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name)
    return { node: n, kind: ts.isMethodDeclaration(n) ? "method" : "fn", name: nameText(sf, n.name)! };
  if ((ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n)) && n.name)
    return { node: n, kind: ts.isGetAccessorDeclaration(n) ? "get" : "set", name: nameText(sf, n.name)! };
  if ((ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) &&
      n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
    const name = nameText(sf, n.name);
    if (name) return { node: n, kind: ts.isVariableDeclaration(n) ? "var-fn" : "prop-fn", name };
  }
  return null;
};

// --sig 的截止位置：函数体的 { 之前；表达式体的箭头函数截至 =>
const sigEnd = (sf: ts.SourceFile, n: ts.Node): number => {
  if (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) {
    const init = n.initializer;
    if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
      if (ts.isBlock(init.body)) return init.body.getStart(sf);
      if (ts.isArrowFunction(init)) return init.equalsGreaterThanToken.getEnd();
    }
    return n.name.getEnd();
  }
  const body = (n as ts.FunctionLikeDeclaration).body;
  return body ? body.getStart(sf) : n.getEnd();
};

const printDef = (sf: ts.SourceFile, f: string, nm: string, d: Def): void => {
  const line = (p: number) => sf.getLineAndCharacterOfPosition(p).line + 1;
  const rel = relative(ROOT, f);
  const start = d.node.getStart(sf), end = d.node.getEnd();
  console.log(`=== ${nm} (${d.kind}) ${rel}:${line(start)}-${line(end)}`);
  const text = sig ? d.node.getText(sf).slice(0, sigEnd(sf, d.node) - start).trimEnd()
                   : d.node.getText(sf);
  const lines = text.split("\n");
  if (!full && lines.length > MAX_LINES) {
    console.log(lines.slice(0, MAX_LINES).join("\n"));
    console.log(`  …（共 ${lines.length} 行，只显示前 ${MAX_LINES} 行；加 --full 输出全部）`);
  } else {
    console.log(text);
  }
};

// ---- 扫描 ------------------------------------------------------------------

const hit = new Set<string>();
const defined = new Set<string>();
for (const f of targets) {
  const text = readFileSync(f, "utf8");
  if (![...want].some((s) => text.includes(s))) continue;
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
  const line = (p: number) => sf.getLineAndCharacterOfPosition(p).line + 1;
  const stack: string[] = [];
  const visit = (n: ts.Node): void => {
    const d = defOf(sf, n);
    const nm = d?.name ?? null;
    if (nm && want.has(nm)) {
      defined.add(nm);
      if (!callers) { printDef(sf, f, nm, d as Def); hit.add(nm); }
    }
    if (callers && ts.isCallExpression(n)) {
      const c = n.expression;
      const cn = ts.isIdentifier(c) ? c.text
               : ts.isPropertyAccessExpression(c) ? c.name.text : null;
      if (cn && want.has(cn)) {
        console.log(`${cn} ← ${stack[stack.length - 1] ?? "<top>"} ${relative(ROOT, f)}:${line(n.getStart(sf))}`);
        hit.add(cn);
      }
    }
    if (nm) stack.push(nm);
    ts.forEachChild(n, visit);
    if (nm) stack.pop();
  };
  visit(sf);
}

const missing = syms.filter((s) => !hit.has(s));
for (const s of missing) {
  const hint = defined.has(s)
    ? "有定义但无调用点" + (inFilters.length ? "（在 --in 范围内）" : "")
    : "未找到" + (inFilters.length ? `（--in 范围共 ${targets.length} 个文件）` : "");
  console.error(`找不到：${s}（${hint}）`);
}
if (missing.length) process.exit(1);
