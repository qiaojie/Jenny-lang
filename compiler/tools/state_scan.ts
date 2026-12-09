// ============================================================================
// state_scan —— compiler/src 模块级可变状态的自动扫描（T-20261114-compiler-state-reset 第 3 步）
//
// 用项目已有的 `typescript` 解析整个 src/，找出“跨一次检查存活、可能带到下一次检查”的模块级状态，
// 供 tools/state_guard.ts 与 src/state_reset.ts 的登记表比对。**扫描规则全部写在本文件里**：
//
// 一、扫描的形态（每种形态一个 form）
//   let        顶层 `let` / `var`（含 `export let`）。无条件算状态，哪怕只在加载时写一次——要豁免就在登记表里写理由。
//   container  顶层 `const`，初值是容器（`new Map/Set/WeakMap/WeakSet/Array`、数组字面量、对象字面量、`Object.create`），
//              且声明类型不是只读类型（`ReadonlyMap` / `ReadonlySet` / `readonly T[]` / `Readonly<…>` / `as const`），
//              且在**运行期上下文**里被写入或逃逸（见二）。只在加载时写的常量表不算。
//   instance   顶层 `const x = new <自定义类>(…)`：实例内部状态扫不到，一律算状态，要豁免写理由。
//   iife       顶层 `const x = (() => { … })()` 一类立即调用的闭包，且闭包体里声明了 `let` 或容器：闭包状态，一律算状态。
//   static     顶层 `class` 的非 `readonly` 静态字段。
//   global     函数体里对 `globalThis` / `process.env` / `process.<属性>` 的写入。
//
// 二、写入与逃逸的判定（只对 container 形态；用 TypeChecker 解析符号，所以别名导入、同名遮蔽都按符号认）
//   运行期上下文：节点的祖先里有函数 / 方法 / 构造器 / 访问器，且该函数不是顶层立即调用的 IIFE。
//   写入：  X.set/add/delete/clear/push/pop/shift/unshift/splice/sort/reverse/fill/copyWithin(…)；
//           X.p = … / X[k] = … / X.p++ / delete X[k]；Object.assign(X, …) / Object.defineProperty(X, …)。
//   逃逸：  （对象字面量初值的常量只认写入，不认逃逸——它们是整体传递的值单例，如 decl_check 的 BOOL / ISIZE）
//           X 作为裸标识符出现在这些位置之外：属性访问或下标的接收者、for…of 的迭代对象、展开项、
//           `new Set/Map(X)` / `Array.from(X)` / `Object.keys|values|entries(X)` / `JSON.stringify(X)` 的实参、
//           `typeof X`、比较与逻辑运算的操作数。逃逸可能被别名到别处写，保守算状态。
//
// 三、扫不到的形态（写在这里，登记表与日志引用本节）
//   1. 状态藏在类实例里、而实例又被某个函数局部变量持有——不是模块级，不扫。
//   2. `instance` / `iife` 形态只能整体登记，扫描不知道里面具体有什么。
//   3. 经 `require` / 动态 `import()` 取得的模块对象上的写入、对第三方对象（`process.env` 之外）的写入不扫。
//   4. 只在加载时（顶层语句）写入、之后只读的状态（如 builtins.ts 的 `methodEntries`）不算——这类状态每次检查结果相同，
//      不会带出跨检查差异；若某次改动让它在运行期被写，本扫描会立刻报出来。
//   5. 写在 `tools/` / `tests/` 里的状态不在本扫描范围（`state_guard.ts` 同时扫描 `compiler/src` 与 `compiler/runtime`）。
//      `runtime/` 原则上必须零模块级可变状态（不接入 `src/state_reset.ts`，遵守 E43 导入方向约束）；`src/backend/js/` 在 src 里，照常扫描。
//   6. 缓存挂在 AST 节点自己的字段上（`node.ty = …`）不是模块级状态；节点随每次检查重新解析，不跨检查。
// ============================================================================

import ts from "typescript";
import { readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const compilerDir = join(here, "..");
export const srcDir = join(compilerDir, "src");
export const runtimeDir = join(compilerDir, "runtime");

export type StateForm = "let" | "container" | "instance" | "iife" | "static" | "global";

export interface StateFinding {
  /** 登记键：`<相对 src 的路径>#<标识符>`（`global` 形态为 `<路径>#global:<目标>`） */
  readonly key: string;
  readonly file: string;
  readonly name: string;
  readonly line: number;
  readonly form: StateForm;
  /** 人读的依据：写入 / 逃逸的位置，或形态说明 */
  readonly detail: string;
}

const MUTATORS = new Set(["set", "add", "delete", "clear", "push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
const READONLY_ARG_CALLEES = new Set(["Array.from", "Object.keys", "Object.values", "Object.entries", "JSON.stringify", "Object.freeze", "Array.isArray"]);
const READONLY_NEW = new Set(["Set", "Map", "WeakSet", "WeakMap"]);
const CONTAINER_NEW = new Set(["Map", "Set", "WeakMap", "WeakSet", "Array"]);

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listTs(p));
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

function unwrap(e: ts.Expression): ts.Expression {
  let cur = e;
  for (;;) {
    if (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isNonNullExpression(cur) || ts.isTypeAssertionExpression(cur)) {
      cur = cur.expression;
    } else return cur;
  }
}

/** 类型节点是只读类型：字面写法，或类型别名（含导入的、别名链）经 TypeChecker 展开后是只读类型（台账 D206） */
function typeNodeReadonly(t: ts.TypeNode, checker: ts.TypeChecker, seen: Set<ts.Node> = new Set()): boolean {
  if (ts.isParenthesizedTypeNode(t)) return typeNodeReadonly(t.type, checker, seen);
  if (ts.isTypeOperatorNode(t) && t.operator === ts.SyntaxKind.ReadonlyKeyword) return true;
  if (!ts.isTypeReferenceNode(t)) return false;
  const n = t.typeName.getText();
  if (n === "ReadonlyMap" || n === "ReadonlySet" || n === "ReadonlyArray" || n === "Readonly") return true;
  let sym = checker.getSymbolAtLocation(t.typeName);
  if (sym !== undefined && (sym.flags & ts.SymbolFlags.Alias) !== 0) sym = checker.getAliasedSymbol(sym);
  for (const decl of sym?.declarations ?? []) {
    if (!ts.isTypeAliasDeclaration(decl) || seen.has(decl)) continue;
    seen.add(decl);
    if (typeNodeReadonly(decl.type, checker, seen)) return true;
  }
  return false;
}

/** 声明类型（别名展开后）或 `as const` 把容器标成只读 */
function declaredReadonly(d: ts.VariableDeclaration, checker: ts.TypeChecker): boolean {
  const init = d.initializer;
  if (init !== undefined) {
    let cur: ts.Expression = init;
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) {
      if (ts.isAsExpression(cur) && ts.isTypeReferenceNode(cur.type) && cur.type.typeName.getText() === "const") return true;
      cur = cur.expression;
    }
  }
  return d.type !== undefined && typeNodeReadonly(d.type, checker);
}

function isFnLike(n: ts.Node): boolean {
  return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) ||
    ts.isConstructorDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n);
}

/** 顶层立即调用的 IIFE 算加载期代码，不算运行期上下文 */
function isTopLevelIife(fn: ts.Node): boolean {
  const p = fn.parent;
  let call: ts.Node | undefined;
  if (ts.isCallExpression(p) && p.expression === fn) call = p;
  else if (ts.isParenthesizedExpression(p) && ts.isCallExpression(p.parent) && p.parent.expression === p) call = p.parent;
  return call !== undefined;
}

function inRuntimeContext(n: ts.Node): boolean {
  for (let cur: ts.Node | undefined = n.parent; cur !== undefined; cur = cur.parent) {
    if (ts.isSourceFile(cur)) return false;
    if (isFnLike(cur) && !isTopLevelIife(cur)) return true;
  }
  return false;
}

function calleeText(c: ts.CallExpression | ts.NewExpression): string {
  return c.expression.getText();
}

/** 将路径统一为 POSIX 斜杠；Windows 下不区分大小写，供 TS SourceFile.fileName 比对 */
export function canonScanPath(p: string, isWin: boolean = process.platform === "win32"): string {
  const norm = p.replace(/\\/g, "/").replace(/\/+$/, "");
  return isWin ? norm.toLowerCase() : norm;
}

/** 从绝对基目录裁剪出相对 POSIX 路径（兼容 Windows 反斜杠与盘符大小写差异） */
export function relPosixPath(baseDir: string, filePath: string, isWin: boolean = process.platform === "win32"): string {
  const normBase = baseDir.replace(/\\/g, "/").replace(/\/+$/, "");
  const normFile = filePath.replace(/\\/g, "/");
  const prefix = `${normBase}/`;
  const matches = isWin
    ? normFile.length >= prefix.length && normFile.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    : normFile.startsWith(prefix);
  return matches ? normFile.slice(prefix.length) : relative(baseDir, filePath).replace(/\\/g, "/");
}

export function scanState(dir: string = srcDir): StateFinding[] {
  const absDir = resolve(dir);
  const files = listTs(absDir);
  const fileSet = new Set(files.map((f) => canonScanPath(resolve(f))));
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2024,
    lib: ["lib.es2024.d.ts"],
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
    typeRoots: [join(compilerDir, "node_modules", "@types")],
    strict: true,
  });
  const checker = program.getTypeChecker();
  const findings: StateFinding[] = [];
  const rel = (f: string): string => relPosixPath(absDir, resolve(f));
  const lineOf = (sf: ts.SourceFile, n: ts.Node): number => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  /** 容器候选：符号 → 声明信息 */
  interface Cand { readonly escapes: boolean; readonly key: string; readonly file: string; readonly name: string; readonly line: number; readonly sym: ts.Symbol; readonly hits: string[] }
  const cands: Cand[] = [];

  for (const sf of program.getSourceFiles()) {
    if (!fileSet.has(canonScanPath(resolve(sf.fileName)))) continue;
    for (const st of sf.statements) {
      if (ts.isVariableStatement(st)) {
        const isConst = (st.declarationList.flags & ts.NodeFlags.Const) !== 0;
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name)) {
            findings.push({ key: `${rel(sf.fileName)}#<解构@${lineOf(sf, d)}>`, file: rel(sf.fileName), name: "<解构>", line: lineOf(sf, d), form: "let", detail: "顶层解构声明，逐个标识符无法登记" });
            continue;
          }
          const name = d.name.text;
          const key = `${rel(sf.fileName)}#${name}`;
          if (!isConst) {
            findings.push({ key, file: rel(sf.fileName), name, line: lineOf(sf, d), form: "let", detail: "顶层 let / var" });
            continue;
          }
          if (d.initializer === undefined || declaredReadonly(d, checker)) continue;
          const init = unwrap(d.initializer);
          let containerInit = false;
          if (ts.isNewExpression(init)) {
            const callee = calleeText(init);
            if (CONTAINER_NEW.has(callee)) containerInit = true;
            else if (/^[A-Z]/.test(callee) && !["Error", "RegExp", "Date", "URL"].includes(callee)) {
              findings.push({ key, file: rel(sf.fileName), name, line: lineOf(sf, d), form: "instance", detail: `new ${callee}(…) 实例，内部状态扫不到` });
              continue;
            }
          } else if (ts.isArrayLiteralExpression(init) || ts.isObjectLiteralExpression(init)) containerInit = true;
          else if (ts.isCallExpression(init) && calleeText(init) === "Object.create") containerInit = true;
          else if (ts.isCallExpression(init) && (ts.isArrowFunction(unwrap(init.expression)) || ts.isFunctionExpression(unwrap(init.expression)))) {
            // 立即调用的闭包：体内声明了 let 或容器就算
            const fn = unwrap(init.expression) as ts.ArrowFunction | ts.FunctionExpression;
            let hasState = false;
            const visit = (n: ts.Node): void => {
              if (ts.isVariableDeclarationList(n) && (n.flags & ts.NodeFlags.Const) === 0) hasState = true;
              if (ts.isNewExpression(n) && CONTAINER_NEW.has(calleeText(n))) hasState = true;
              ts.forEachChild(n, visit);
            };
            visit(fn.body);
            if (hasState) {
              findings.push({ key, file: rel(sf.fileName), name, line: lineOf(sf, d), form: "iife", detail: "立即调用的闭包里有 let / 容器：闭包状态扫不进去" });
            }
            continue;
          }
          if (!containerInit) continue;
          const sym = checker.getSymbolAtLocation(d.name);
          if (sym === undefined) continue;
          cands.push({ escapes: !ts.isObjectLiteralExpression(init), key, file: rel(sf.fileName), name, line: lineOf(sf, d), sym, hits: [] });
        }
      } else if (ts.isClassDeclaration(st) && st.name !== undefined) {
        for (const m of st.members) {
          if (!ts.isPropertyDeclaration(m)) continue;
          const isStatic = m.modifiers?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword) ?? false;
          const isRO = m.modifiers?.some((x) => x.kind === ts.SyntaxKind.ReadonlyKeyword) ?? false;
          if (!isStatic || isRO) continue;
          const mname = m.name.getText();
          findings.push({ key: `${rel(sf.fileName)}#${st.name.text}.${mname}`, file: rel(sf.fileName), name: `${st.name.text}.${mname}`, line: lineOf(sf, m), form: "static", detail: "类的非 readonly 静态字段" });
        }
      }
    }
  }

  // 第二遍：全部引用点——容器候选的写入 / 逃逸，global 写入
  const candBySym = new Map<ts.Symbol, Cand>(cands.map((c) => [c.sym, c]));
  const resolveSym = (id: ts.Identifier): ts.Symbol | undefined => {
    let s = checker.getSymbolAtLocation(id);
    if (s !== undefined && (s.flags & ts.SymbolFlags.Alias) !== 0) s = checker.getAliasedSymbol(s);
    return s;
  };
  const isAssignTarget = (n: ts.Node): boolean => {
    const p = n.parent;
    if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return true;
    if ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && (p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken)) return true;
    if (ts.isDeleteExpression(p) && p.expression === n) return true;
    return false;
  };

  for (const sf of program.getSourceFiles()) {
    if (!fileSet.has(canonScanPath(resolve(sf.fileName)))) continue;
    const visit = (n: ts.Node): void => {
      // global 写入：函数体里 `globalThis.x = …` / `process.env.X = …`
      if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
        (ts.isPropertyAccessExpression(n.left) || ts.isElementAccessExpression(n.left)) && inRuntimeContext(n)) {
        const t = n.left.expression.getText();
        if (/^(globalThis|process)(\.|$)/.test(t)) {
          findings.push({ key: `${rel(sf.fileName)}#global:${t}`, file: rel(sf.fileName), name: `global:${t}`, line: lineOf(sf, n), form: "global", detail: `写入 ${n.left.getText()}` });
        }
      }
      if (ts.isIdentifier(n)) {
        const sym = resolveSym(n);
        const cand = sym === undefined ? undefined : candBySym.get(sym);
        if (cand !== undefined && n.parent !== undefined && !(ts.isVariableDeclaration(n.parent) && n.parent.name === n) &&
          !ts.isImportSpecifier(n.parent) && !ts.isExportSpecifier(n.parent) && inRuntimeContext(n)) {
          const p = n.parent;
          const where = `${rel(sf.fileName)}:${lineOf(sf, n)}`;
          if ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && p.expression === n) {
            // 写入：方法调用 / 赋值目标
            if (ts.isPropertyAccessExpression(p) && MUTATORS.has(p.name.text) && ts.isCallExpression(p.parent) && p.parent.expression === p) {
              cand.hits.push(`${where} 写入 .${p.name.text}()`);
            } else if (isAssignTarget(p)) {
              cand.hits.push(`${where} 写入 ${p.getText().slice(0, 40)}`);
            }
          } else if (ts.isSpreadElement(p) || ts.isSpreadAssignment(p) || ts.isTypeOfExpression(p) || ts.isNonNullExpression(p) && false) {
            // 读
          } else if (ts.isForOfStatement(p) && p.expression === n) {
            // 读
          } else if (ts.isBinaryExpression(p) && !(p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment)) {
            // 比较 / 逻辑运算
          } else if (ts.isCallExpression(p) && p.arguments.includes(n as ts.Expression) && READONLY_ARG_CALLEES.has(calleeText(p))) {
            // 只读使用
          } else if (ts.isNewExpression(p) && (p.arguments?.includes(n as ts.Expression) ?? false) && READONLY_NEW.has(calleeText(p))) {
            // 只读使用
          } else if (!cand.escapes) {
            // 对象字面量常量（如 decl_check 的类型单例 BOOL / ISIZE）：整体当值传递不算逃逸，只认上面的直接写入
          } else {
            cand.hits.push(`${where} 逃逸（${p.getText().slice(0, 40).replace(/\s+/g, " ")}）`);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }

  for (const c of cands) {
    if (c.hits.length === 0) continue;
    findings.push({ key: c.key, file: c.file, name: c.name, line: c.line, form: "container", detail: `${c.hits.length} 处：${c.hits.slice(0, 3).join("；")}` });
  }
  // global 形态按 key 去重（同一目标多处写入合并）
  const seen = new Set<string>();
  const out: StateFinding[] = [];
  for (const f of findings) {
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    out.push(f);
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

if (process.argv[1] !== undefined && process.argv[1].endsWith("state_scan.ts")) {
  const r = scanState();
  for (const f of r) console.log(`${f.key}\t${f.form}\t行 ${f.line}\t${f.detail}`);
  console.log(`共 ${r.length} 项。`);
}
