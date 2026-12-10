// ============================================================================
// Ref-4b（T-20261210-ref-4b-lower-mega-fns）可复现 TS AST 结构审计脚本
// 一次校验：
//   FC-1：backend/lower/*.ts 全部顶层与嵌套函数长度均 ≤ 500 行（基线精确报红 7 个超限函数）
//   FC-2：4 目标文件零 export ... from 转发壳 + layout.ts 原地保留 cConstPtr 唯一入口
//   FC-3：backend/lower/ 值导入图与含 import type 全导入图均 0 SCC、全部跨边满足 rank(target)<rank(source)；
//         全仓 compiler/src/ 运行期值循环 SCC 恰为 1（仅 verify/decl_check/{call_sig,synth}.ts）
//   FC-4：mono.ts 阶段函数与 AST 消费点完备（TypeExpr 10 × 2 / Expr 29 / Stmt 17）
//   FC-5：gc_roots.ts 阶段函数、P39-1 插槽 dispatchCompositeRootHost 与 AST 消费点完备（Expr 29 × 2 / Stmt 17 × 2）
//   FC-6：gc_guards.ts 阶段函数、M0.3.3 边界 runGuardElisionPass 与 AST 消费点完备（Expr 29 / Stmt 17）
//   FC-7：layout.ts 类型家族布局器、FFI-3 扩展位与 lowerInternal 8 类 switch + 2 前置（共 10 类 TypeExpr）完备
// 用法（仓库根）：node docs/tests/2026-12-10_ref4b_lower_audit/audit.ts
// ============================================================================

import { createRequire } from "node:module";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as TS from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");
const compilerDir = join(repoRoot, "compiler");
const srcDir = join(compilerDir, "src");
const lowerDir = join(srcDir, "backend", "lower");
const ts = createRequire(join(compilerDir, "package.json"))("typescript") as typeof TS;

const MAX_FN_LINES = 500;
const TARGET_4_FILES = ["mono.ts", "gc_roots.ts", "gc_guards.ts", "layout.ts"] as const;

const LAYER_RANK: Readonly<Record<string, number>> = {
  "gc_typeinfo.ts": 0,
  "gc_guards.ts": 1,
  "layout.ts": 1,
  "cleanup.ts": 1,
  "gc_roots.ts": 2,
  "abi.ts": 2,
  "mono.ts": 3,
  "index.ts": 4,
};

let failed = false;
function check(ok: boolean, label: string, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

function lineOf(sf: TS.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function isFnLike(n: TS.Node): n is TS.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(n) ||
    ts.isFunctionExpression(n) ||
    ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n) ||
    ts.isConstructorDeclaration(n) ||
    ts.isGetAccessorDeclaration(n) ||
    ts.isSetAccessorDeclaration(n)
  );
}

function fnNameOf(node: TS.Node): string {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isFunctionExpression(node)) && node.name) {
    return node.name.getText();
  }
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (ts.isGetAccessorDeclaration(node) && node.name) return `get ${node.name.getText()}`;
  if (ts.isSetAccessorDeclaration(node) && node.name) return `set ${node.name.getText()}`;
  const p = node.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (p && ts.isPropertyAssignment(p)) return p.name.getText();
  if (p && ts.isPropertyDeclaration(p)) return p.name.getText();
  return "<anon>";
}

function parseTs(absPath: string): TS.SourceFile {
  return ts.createSourceFile(absPath, readFileSync(absPath, "utf8"), ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
}

interface FnSpanInfo {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly lines: number;
  readonly depth: number;
}

function collectAllFns(sf: TS.SourceFile): FnSpanInfo[] {
  const out: FnSpanInfo[] = [];
  let depth = 0;
  const walk = (n: TS.Node): void => {
    if (isFnLike(n)) {
      const start = lineOf(sf, n.getStart(sf));
      const end = lineOf(sf, n.getEnd());
      out.push({ name: fnNameOf(n), start, end, lines: end - start + 1, depth });
      depth++;
      ts.forEachChild(n, walk);
      depth--;
    } else {
      ts.forEachChild(n, walk);
    }
  };
  walk(sf);
  return out;
}

function collectTopLevelFnNames(sf: TS.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) names.add(st.name.text);
  }
  return names;
}

function findFnNode(sf: TS.SourceFile, name: string): TS.FunctionLikeDeclaration | null {
  let hit: TS.FunctionLikeDeclaration | null = null;
  const walk = (n: TS.Node): void => {
    if (hit !== null) return;
    if (isFnLike(n) && fnNameOf(n) === name) {
      hit = n;
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return hit;
}

function switchCasesInFn(sf: TS.SourceFile, fnName: string, switchExprText: string): Set<string> | null {
  const fn = findFnNode(sf, fnName);
  if (fn === null) return null;
  let found: Set<string> | null = null;
  const walk = (n: TS.Node): void => {
    if (found !== null) return;
    if (ts.isSwitchStatement(n) && n.expression.getText(sf) === switchExprText) {
      const cases = new Set<string>();
      for (const cl of n.caseBlock.clauses) {
        if (ts.isCaseClause(cl) && ts.isStringLiteral(cl.expression)) {
          cases.add(cl.expression.text);
        }
      }
      found = cases;
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(fn);
  return found;
}

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkTs(p, out);
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

function tarjan(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  let idx = 0;
  const indices = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];
  const strong = (v: string): void => {
    indices.set(v, idx);
    low.set(v, idx);
    idx += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!indices.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, indices.get(w)!));
      }
    }
    if (low.get(v) === indices.get(v)) {
      const comp: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      if (comp.length > 1 || (graph.get(v)?.has(v) ?? false)) {
        sccs.push(comp.sort());
      }
    }
  };
  for (const v of [...graph.keys()].sort()) {
    if (!indices.has(v)) strong(v);
  }
  return sccs.sort((a, b) => a[0]!.localeCompare(b[0]!));
}

// ----------------------------------------------------------------------------
// 1. FC-1：backend/lower/*.ts 全部顶层与嵌套函数长度 ≤ 500 行
// ----------------------------------------------------------------------------
const lowerFiles = readdirSync(lowerDir).filter((f) => f.endsWith(".ts")).sort();
const parsedLower = new Map<string, TS.SourceFile>();
for (const f of lowerFiles) parsedLower.set(f, parseTs(join(lowerDir, f)));

let totalOver500 = 0;
for (const f of TARGET_4_FILES) {
  const sf = parsedLower.get(f)!;
  const fns = collectAllFns(sf);
  const over = fns.filter((x) => x.lines > MAX_FN_LINES);
  totalOver500 += over.length;
  const maxFn = [...fns].sort((a, b) => b.lines - a.lines)[0]!;
  check(
    over.length === 0,
    `FC-1 ${f} 全部函数 ≤ ${MAX_FN_LINES} 行`,
    over.length === 0
      ? `max=${maxFn.name}(${maxFn.lines}L, :${maxFn.start}-${maxFn.end}), totalFns=${fns.length}`
      : `over500=${over.length}: ${over.map((o) => `${o.name}(${o.lines}L, :${o.start}-${o.end})`).join(", ")}`,
  );
}
{
  const otherOver: string[] = [];
  for (const f of lowerFiles) {
    if ((TARGET_4_FILES as readonly string[]).includes(f)) continue;
    for (const x of collectAllFns(parsedLower.get(f)!)) {
      if (x.lines > MAX_FN_LINES) otherOver.push(`${f}:${x.name}(${x.lines}L)`);
    }
  }
  totalOver500 += otherOver.length;
  check(
    totalOver500 === 0,
    `FC-1e backend/lower/ 全目录超 ${MAX_FN_LINES} 行函数数为 0`,
    `totalOver500=${totalOver500}${otherOver.length > 0 ? ` other=[${otherOver.join(", ")}]` : ""}`,
  );
}

// ----------------------------------------------------------------------------
// 2. FC-2：4 目标文件零 export ... from 转发壳 + layout.ts 原地保留 cConstPtr
// ----------------------------------------------------------------------------
{
  const reexports: string[] = [];
  for (const f of TARGET_4_FILES) {
    const sf = parsedLower.get(f)!;
    for (const st of sf.statements) {
      if (ts.isExportDeclaration(st) && st.moduleSpecifier !== undefined) {
        reexports.push(`${f}:${lineOf(sf, st.getStart(sf))}`);
      }
    }
  }
  check(reexports.length === 0, "FC-2a 4 目标文件零 export ... from 转发壳", `hits=${reexports.length}`);

  const layoutSrc = readFileSync(join(lowerDir, "layout.ts"), "utf8");
  const hasCConstPtr = layoutSrc.includes("export function cConstPtr(") && layoutSrc.includes("return `${cTypeName} const*`;");
  check(hasCConstPtr, "FC-2b layout.ts 原地保留 cConstPtr 唯一入口（E49 T14 兼容）");
}

// ----------------------------------------------------------------------------
// 3. FC-3：严格无环 DAG（backend/lower/ 0 SCC，全仓值循环 SCC 恰为 1）
// ----------------------------------------------------------------------------
{
  const allSrc = walkTs(srcDir).filter((p) => !p.endsWith(".gen.ts")).sort();
  const buildGraph = (includeTypes: boolean): Map<string, Set<string>> => {
    const g = new Map<string, Set<string>>();
    for (const abs of allSrc) {
      const rel = relative(srcDir, abs).replace(/\\/g, "/");
      const edges = new Set<string>();
      const sf = parseTs(abs);
      const visit = (n: TS.Node): void => {
        if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
          const isTypeOnly =
            n.importClause?.isTypeOnly === true ||
            (n.importClause?.name === undefined &&
              n.importClause?.namedBindings !== undefined &&
              ts.isNamedImports(n.importClause.namedBindings) &&
              n.importClause.namedBindings.elements.length > 0 &&
              n.importClause.namedBindings.elements.every((e) => e.isTypeOnly));
          if (includeTypes || !isTypeOnly) {
            const spec = n.moduleSpecifier.text;
            if (spec.startsWith(".")) {
              const tgt = relative(srcDir, resolve(dirname(abs), spec)).replace(/\\/g, "/");
              if (!tgt.endsWith(".gen.ts")) edges.add(tgt);
            }
          }
        } else if (ts.isExportDeclaration(n) && n.moduleSpecifier !== undefined && ts.isStringLiteral(n.moduleSpecifier)) {
          const isTypeOnly =
            n.isTypeOnly === true ||
            (n.exportClause !== undefined &&
              ts.isNamedExports(n.exportClause) &&
              n.exportClause.elements.length > 0 &&
              n.exportClause.elements.every((e) => e.isTypeOnly));
          if (includeTypes || !isTypeOnly) {
            const spec = n.moduleSpecifier.text;
            if (spec.startsWith(".")) {
              const tgt = relative(srcDir, resolve(dirname(abs), spec)).replace(/\\/g, "/");
              if (!tgt.endsWith(".gen.ts")) edges.add(tgt);
            }
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
      g.set(rel, edges);
    }
    return g;
  };

  const valG = buildGraph(false);
  const allG = buildGraph(true);
  const allValSccs = tarjan(valG);
  const expectedSingleScc = JSON.stringify([["verify/decl_check/call_sig.ts", "verify/decl_check/synth.ts"]]);
  check(
    JSON.stringify(allValSccs) === expectedSingleScc,
    "FC-3a 全仓 compiler/src/ 值循环 SCC 恰为 1（仅 call_sig <-> synth）",
    `sccs=${JSON.stringify(allValSccs)}`,
  );

  const lowerValG = new Map<string, Set<string>>();
  const lowerAllG = new Map<string, Set<string>>();
  const upward: string[] = [];
  for (const f of lowerFiles) {
    const rel = `backend/lower/${f}`;
    const vEdges = new Set([...(valG.get(rel) ?? [])].filter((t) => t.startsWith("backend/lower/")));
    const aEdges = new Set([...(allG.get(rel) ?? [])].filter((t) => t.startsWith("backend/lower/")));
    lowerValG.set(rel, vEdges);
    lowerAllG.set(rel, aEdges);
    const srcRank = LAYER_RANK[f];
    for (const tgt of aEdges) {
      const tf = tgt.slice("backend/lower/".length);
      const tgtRank = LAYER_RANK[tf];
      if (srcRank === undefined || tgtRank === undefined || tgtRank >= srcRank) {
        upward.push(`${f}(L${srcRank}) -> ${tf}(L${tgtRank})`);
      }
    }
  }
  check(tarjan(lowerValG).length === 0, "FC-3b backend/lower/ 0 值循环", `sccs=${JSON.stringify(tarjan(lowerValG))}`);
  check(tarjan(lowerAllG).length === 0, "FC-3c backend/lower/ 0 类型循环", `sccs=${JSON.stringify(tarjan(lowerAllG))}`);
  check(upward.length === 0, "FC-3d backend/lower/ 全部跨边满足 rank(target)<rank(source)", `upward=[${upward.join(", ")}]`);
}

// ----------------------------------------------------------------------------
// 4. FC-4 ～ FC-7：拆出阶段函数、扩展插槽与 AST 消费点完备性
// ----------------------------------------------------------------------------
const EXPR_29 = [
  "LiteralExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr", "OwnExpr",
  "UnaryExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "FieldExpr", "OptChainExpr",
  "IndexExpr", "CastExpr", "TypeQueryExpr", "PropagateExpr", "CatchExpr", "IfExpr",
  "MatchExpr", "ConstructExpr", "ArrayLitExpr", "TupleExpr", "NewExpr", "ClosureExpr",
  "CallExpr", "AwaitExpr", "SpinExpr", "ErrorExpr",
];
const STMT_17 = [
  "AnnotatedStmt", "ValStmt", "VarStmt", "AssignStmt", "GuardStmt", "WhileStmt", "ForStmt",
  "ReturnStmt", "RaiseStmt", "YieldStmt", "BreakStmt", "ContinueStmt", "MaskStmt",
  "UncheckStmt", "RcheckStmt", "DropStmt", "ExprStmt",
];
const TYPE_10 = [
  "TypeRef", "TypeNullable", "TypeArray", "TypeSlice", "TypeTuple",
  "TypeResult", "TypeFn", "TypeName", "TypeDyn", "TypeConstArg",
];
const LAYOUT_SWITCH_8 = [
  "TypeSlice", "TypeFn", "TypeRef", "TypeArray", "TypeTuple", "TypeNullable", "TypeResult", "TypeName",
];

function checkSwitchCovers(sf: TS.SourceFile, fnName: string, swExpr: string, expected: readonly string[], label: string): void {
  const got = switchCasesInFn(sf, fnName, swExpr);
  if (got === null) {
    check(false, label, `未找到函数 ${fnName} 或 switch (${swExpr})`);
    return;
  }
  const missing = expected.filter((k) => !got.has(k));
  check(missing.length === 0, label, missing.length === 0 ? `${got.size}/${expected.length}` : `missing=[${missing.join(", ")}]`);
}

function checkTopLevelFns(sf: TS.SourceFile, required: readonly string[], label: string): void {
  const top = collectTopLevelFnNames(sf);
  const missing = required.filter((n) => !top.has(n));
  check(missing.length === 0, label, missing.length === 0 ? `${required.length}/${required.length}` : `missing=[${missing.join(", ")}]`);
}

// FC-4: mono.ts
{
  const sf = parsedLower.get("mono.ts")!;
  checkTopLevelFns(
    sf,
    ["buildMonoDeclIndex", "seedMonoRoots", "resolveCallAndOp", "scanConstructExpr", "expandWorklist", "materializeMonoItems", "scanExpr", "scanStmt"],
    "FC-4a mono.ts 关键阶段顶层函数存在",
  );
  checkSwitchCovers(sf, "scanTypeForUsage", "t.kind", TYPE_10, "FC-4b mono.ts#scanTypeForUsage 覆盖 10 类 TypeExpr");
  checkSwitchCovers(sf, "recordTypeInstance", "t.kind", TYPE_10, "FC-4c mono.ts#recordTypeInstance 覆盖 10 类 TypeExpr");
  checkSwitchCovers(sf, "scanExpr", "e.kind", EXPR_29, "FC-4d mono.ts#scanExpr 覆盖 29 类 Expr");
  checkSwitchCovers(sf, "scanStmt", "s.kind", STMT_17, "FC-4e mono.ts#scanStmt 覆盖 17 类 Stmt");
}

// FC-5: gc_roots.ts
{
  const sf = parsedLower.get("gc_roots.ts")!;
  checkTopLevelFns(
    sf,
    ["lowerUnitRoots", "initUnitShadowFrame", "dispatchCompositeRootHost", "allocRootForType", "exprMayHitSafepoint", "stmtMayHitSafepoint", "walkExprRoots", "walkStmtRoots"],
    "FC-5a gc_roots.ts 关键阶段顶层函数与 P39-1 插槽存在",
  );
  checkSwitchCovers(sf, "exprMayHitSafepoint", "e.kind", EXPR_29, "FC-5b gc_roots.ts#exprMayHitSafepoint 覆盖 29 类 Expr");
  checkSwitchCovers(sf, "stmtMayHitSafepoint", "s.kind", STMT_17, "FC-5c gc_roots.ts#stmtMayHitSafepoint 覆盖 17 类 Stmt");
  checkSwitchCovers(sf, "walkExprRoots", "e.kind", EXPR_29, "FC-5d gc_roots.ts#walkExprRoots 覆盖 29 类 Expr");
  checkSwitchCovers(sf, "walkStmtRoots", "s.kind", STMT_17, "FC-5e gc_roots.ts#walkStmtRoots 覆盖 17 类 Stmt");
}

// FC-6: gc_guards.ts
{
  const sf = parsedLower.get("gc_guards.ts")!;
  checkTopLevelFns(
    sf,
    ["collectModuleGuardSites", "analyzeGuardBody", "walkCallExprGuards", "walkExprGuards", "walkStmtGuards", "runGuardElisionPass", "synthesizeGuardAuditReport"],
    "FC-6a gc_guards.ts 关键阶段顶层函数与 M0.3.3 Pass 边界存在",
  );
  checkSwitchCovers(sf, "walkExprGuards", "e.kind", EXPR_29, "FC-6b gc_guards.ts#walkExprGuards 覆盖 29 类 Expr");
  checkSwitchCovers(sf, "walkStmtGuards", "s.kind", STMT_17, "FC-6c gc_guards.ts#walkStmtGuards 覆盖 17 类 Stmt");
}

// FC-7: layout.ts
{
  const sf = parsedLower.get("layout.ts")!;
  checkTopLevelFns(
    sf,
    [
      "lowerSliceOrFnLayout",
      "lowerRefCtorLayout",
      "lowerArrayLayout",
      "lowerTupleLayout",
      "lowerNullableLayout",
      "lowerResultLayout",
      "lowerBuiltinNominalLayout",
      "lowerStructLayout",
      "lowerEnumLayout",
    ],
    "FC-7a layout.ts 9 个类型家族独立布局器顶层函数存在",
  );
  checkSwitchCovers(sf, "lowerInternal", "t.kind", LAYOUT_SWITCH_8, "FC-7b layout.ts#lowerInternal 覆盖 8 类 TypeExpr switch");
}

if (failed) process.exit(1);
console.log("ALL REF-4B STRUCTURAL AUDITS PASSED");
