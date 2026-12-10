// ============================================================================
// Ref-3（T-20261210-ref-3-c99-emit-expr-split）可复现 TS AST 结构审计脚本
// 一次校验：
//   FC-1：拆分模块零 export ... from 转发壳 + 7 发射文件顶层声明名全局唯一（DUPLICATES=0）
//   FC-2：backend/c99/ 值导入图与含 import type 全导入图均 0 SCC、全部跨边严格满足 rank(target)<rank(source)；
//         全仓 compiler/src/ 运行期值循环 SCC 恰为 1（仅 verify/decl_check/{call_sig,synth}.ts）
//   FC-3：emit_coerce / emit_call / emit_agg / emit_expr（及 emit_common）全部存在且单文件 ≤ 1,600 行
//   FC-4：context.ts 仅导入 ./types.ts，C99EmitOps 恰含 6 个 readonly 回调且 get emitOps() 失败关闭抛 EMIT_OPS_UNBOUND
//   FC-5：AST 消费点完备性（Expr 29 种 / Coercion 8 种 / Stmt 17 种 switch 分支零漏失）
// 用法（仓库根）：node docs/tests/2026-12-10_ref3_c99_audit/audit.ts
// ============================================================================

import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as TS from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");
const compilerDir = join(repoRoot, "compiler");
const srcDir = join(compilerDir, "src");
const c99Dir = join(srcDir, "backend", "c99");
const ts = createRequire(join(compilerDir, "package.json"))("typescript") as typeof TS;

const TARGET_4_FILES = [
  "emit_coerce.ts",
  "emit_call.ts",
  "emit_agg.ts",
  "emit_expr.ts",
] as const;

const SPLIT_7_FILES = [
  "emit_common.ts",
  "emit_domains.ts",
  "emit_coerce.ts",
  "emit_call.ts",
  "emit_agg.ts",
  "emit_expr.ts",
  "emit_stmt.ts",
] as const;

const LAYER_RANK: Readonly<Record<string, number>> = {
  "types.ts": 0,
  "context.ts": 1,
  "driver.ts": 1,
  "emit_decl.ts": 2,
  "emit_gc.ts": 3,
  "emit_builtin.ts": 3,
  "emit_modules.ts": 3,
  "emit_pat.ts": 4,
  "emit_common.ts": 5,
  "emit_domains.ts": 6,
  "emit_coerce.ts": 7,
  "emit_call.ts": 8,
  "emit_agg.ts": 9,
  "emit_expr.ts": 10,
  "emit_stmt.ts": 11,
  "index.ts": 12,
};

let failed = false;
function check(ok: boolean, label: string, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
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
// 1. FC-3：目标文件存在性与单文件 ≤ 1,600 行
// ----------------------------------------------------------------------------
console.log("=== [FC-3] 文件存在性与单文件 ≤ 1,600 行 ===");
{
  const missing: string[] = [];
  const oversized: string[] = [];
  const summary: string[] = [];
  for (const name of ["emit_common.ts", ...TARGET_4_FILES]) {
    const abs = join(c99Dir, name);
    if (!existsSync(abs)) {
      missing.push(name);
      continue;
    }
    const lineCount = readFileSync(abs, "utf8").split("\n").length - (readFileSync(abs, "utf8").endsWith("\n") ? 1 : 0);
    summary.push(`${name}=${lineCount}L`);
    if (lineCount > 1600) oversized.push(`${name}(${lineCount}L)`);
  }
  check(missing.length === 0, "FC-3a 拆分目标文件全部存在", missing.length ? `缺失: ${missing.join(", ")}` : summary.join(", "));
  check(oversized.length === 0 && missing.length === 0, "FC-3b 目标文件均 ≤ 1,600 行", oversized.length ? `超限: ${oversized.join(", ")}` : summary.join(", "));
}

// ----------------------------------------------------------------------------
// 2. FC-1：零 export ... from 转发壳 & 顶层声明名全局唯一
// ----------------------------------------------------------------------------
console.log("\n=== [FC-1] 零转发壳与顶层符号全局唯一 ===");
{
  const reExports: string[] = [];
  const declOwners = new Map<string, string[]>();
  for (const name of SPLIT_7_FILES) {
    const abs = join(c99Dir, name);
    if (!existsSync(abs)) continue;
    const content = readFileSync(abs, "utf8");
    const sf = ts.createSourceFile(abs, content, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
    for (const stmt of sf.statements) {
      if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier !== undefined) {
        const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
        reExports.push(`${name}:${line}: ${stmt.getText(sf)}`);
      }
      const addName = (n: string) => {
        const list = declOwners.get(n) ?? [];
        list.push(name);
        declOwners.set(n, list);
      };
      if (ts.isFunctionDeclaration(stmt) && stmt.name) addName(stmt.name.text);
      else if (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isClassDeclaration(stmt)) {
        if (stmt.name) addName(stmt.name.text);
      } else if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) addName(d.name.text);
        }
      }
    }
  }
  const dups = [...declOwners.entries()].filter(([, owners]) => owners.length > 1).map(([k, o]) => `${k}(${o.join(",")})`);
  check(reExports.length === 0, "FC-1a 7 发射文件零 export ... from 转发壳", reExports.join("; "));
  check(dups.length === 0, "FC-1b 7 发射文件顶层声明名全局唯一 (DUPLICATES=0)", dups.length ? `DUPLICATES=${dups.length}: ${dups.join(", ")}` : `共 ${declOwners.size} 项, DUPLICATES=0`);
}

// ----------------------------------------------------------------------------
// 3. FC-2：全仓 compiler/src 值循环恰为 1 & backend/c99 零值循环/零类型循环/严格 DAG
// ----------------------------------------------------------------------------
console.log("\n=== [FC-2] 全仓与 backend/c99 导入图无环校验 ===");
{
  const allSrcFiles = walkTs(srcDir).sort();
  const relOf = (abs: string) => relative(srcDir, abs).replaceAll("\\", "/");
  const allValGraph = new Map<string, Set<string>>();
  const allImpGraph = new Map<string, Set<string>>();
  for (const f of allSrcFiles) {
    const rf = relOf(f);
    allValGraph.set(rf, new Set());
    allImpGraph.set(rf, new Set());
  }
  for (const f of allSrcFiles) {
    const rf = relOf(f);
    const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
    const visit = (node: TS.Node): void => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        if (spec.startsWith(".")) {
          const target = relOf(resolve(dirname(f), spec));
          if (allImpGraph.has(target)) {
            allImpGraph.get(rf)!.add(target);
            const ic = node.importClause;
            let isTypeOnly = false;
            if (ic) {
              if (ic.isTypeOnly) isTypeOnly = true;
              else if (!ic.name && ic.namedBindings && ts.isNamedImports(ic.namedBindings)) {
                if (ic.namedBindings.elements.length > 0 && ic.namedBindings.elements.every((e) => e.isTypeOnly)) {
                  isTypeOnly = true;
                }
              }
            }
            if (!isTypeOnly) allValGraph.get(rf)!.add(target);
          }
        }
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        if (spec.startsWith(".")) {
          const target = relOf(resolve(dirname(f), spec));
          if (allImpGraph.has(target)) {
            allImpGraph.get(rf)!.add(target);
            let isTypeOnly = node.isTypeOnly;
            if (!isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
              if (node.exportClause.elements.length > 0 && node.exportClause.elements.every((e) => e.isTypeOnly)) {
                isTypeOnly = true;
              }
            }
            if (!isTypeOnly) allValGraph.get(rf)!.add(target);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const wholeValSccs = tarjan(allValGraph);
  const expectOnly = wholeValSccs.length === 1 &&
    wholeValSccs[0]!.length === 2 &&
    wholeValSccs[0]![0] === "verify/decl_check/call_sig.ts" &&
    wholeValSccs[0]![1] === "verify/decl_check/synth.ts";
  check(expectOnly, "FC-2a 全仓 compiler/src/ 值循环 SCC 恰为 1（仅 call_sig <-> synth）", JSON.stringify(wholeValSccs));

  const c99ValGraph = new Map<string, Set<string>>();
  const c99AllGraph = new Map<string, Set<string>>();
  const upward: string[] = [];
  const unknownFiles: string[] = [];
  for (const [k, set] of allValGraph) {
    if (!k.startsWith("backend/c99/")) continue;
    const base = k.slice("backend/c99/".length);
    if (LAYER_RANK[base] === undefined) unknownFiles.push(base);
    const vSet = new Set<string>();
    const aSet = new Set<string>();
    for (const t of set) {
      if (t.startsWith("backend/c99/")) vSet.add(t.slice("backend/c99/".length));
    }
    for (const t of allImpGraph.get(k)!) {
      if (t.startsWith("backend/c99/")) {
        const tb = t.slice("backend/c99/".length);
        aSet.add(tb);
        if (LAYER_RANK[base] !== undefined && LAYER_RANK[tb] !== undefined && LAYER_RANK[tb]! >= LAYER_RANK[base]!) {
          upward.push(`${base}(L${LAYER_RANK[base]}) -> ${tb}(L${LAYER_RANK[tb]})`);
        }
      }
    }
    c99ValGraph.set(base, vSet);
    c99AllGraph.set(base, aSet);
  }
  const c99ValSccs = tarjan(c99ValGraph);
  const c99AllSccs = tarjan(c99AllGraph);
  check(c99ValSccs.length === 0, "FC-2b backend/c99/ 值导入图 0 SCC", JSON.stringify(c99ValSccs));
  check(c99AllSccs.length === 0, "FC-2c backend/c99/ 全导入图（含 import type）0 SCC", JSON.stringify(c99AllSccs));
  check(unknownFiles.length === 0 && upward.length === 0, "FC-2d backend/c99/ 全部 16 文件严格满足 rank(target) < rank(source)", upward.length ? `upward=${upward.join(", ")}` : `${c99AllGraph.size} 文件, upward=0`);
}

// ----------------------------------------------------------------------------
// 4. FC-4：context.ts C99EmitOps 6 回调只读注入与失败关闭校验
// ----------------------------------------------------------------------------
console.log("\n=== [FC-4] C99EmitOps 只读接口与失败关闭 ===");
{
  const ctxPath = join(c99Dir, "context.ts");
  const content = readFileSync(ctxPath, "utf8");
  const sf = ts.createSourceFile(ctxPath, content, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const c99Imports: string[] = [];
  let opsMembers: string[] = [];
  let allReadonly = false;
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const spec = stmt.moduleSpecifier.text;
      if (spec.startsWith("./")) c99Imports.push(spec);
    }
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === "C99EmitOps") {
      opsMembers = stmt.members
        .filter(ts.isPropertySignature)
        .map((m) => m.name.getText(sf));
      allReadonly = stmt.members.every(
        (m) => ts.isPropertySignature(m) && (m.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ReadonlyKeyword) ?? false),
      );
    }
  }
  const expectOps = ["emitExpr", "emitExprWithArenaParent", "emitIdentExpr", "emitBlock", "emitDivergeJump", "emitClosureBodyDef"];
  check(c99Imports.length === 1 && c99Imports[0] === "./types.ts", "FC-4a context.ts 仅导入 ./types.ts（零 c99 兄弟循环）", JSON.stringify(c99Imports));
  check(
    opsMembers.length === expectOps.length && expectOps.every((m) => opsMembers.includes(m)) && allReadonly,
    "FC-4b C99EmitOps 恰含 6 个 readonly 回调",
    JSON.stringify(opsMembers),
  );
  check(
    content.includes("private readonly boundEmitOps") && content.includes("EMIT_OPS_UNBOUND"),
    "FC-4c C99CodegenCtx 持有 private readonly boundEmitOps 且未绑定抛 EMIT_OPS_UNBOUND",
  );
}

// ----------------------------------------------------------------------------
// 5. FC-5：AST 消费点完备性（Expr 29 / Coercion 8 / Stmt 17）
// ----------------------------------------------------------------------------
console.log("\n=== [FC-5] AST 消费点 switch 分支完备性 ===");
{
  function extractSwitchCases(fileName: string, fnName: string, switchExpr: string): string[] {
    const abs = join(c99Dir, fileName);
    if (!existsSync(abs)) return [];
    const sf = ts.createSourceFile(abs, readFileSync(abs, "utf8"), ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
    const out: string[] = [];
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === fnName) {
        const visit = (n: TS.Node): void => {
          if (ts.isSwitchStatement(n) && n.expression.getText(sf) === switchExpr) {
            for (const cl of n.caseBlock.clauses) {
              if (ts.isCaseClause(cl) && ts.isStringLiteral(cl.expression)) out.push(cl.expression.text);
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(stmt);
      }
    }
    return out;
  }

  const exprCases = extractSwitchCases("emit_expr.ts", "emitExprRaw", "e.kind");
  const coerceCases = extractSwitchCases("emit_coerce.ts", "applyCoercions", "c.kind");
  const stmtCases = extractSwitchCases("emit_stmt.ts", "emitStmt", "s.kind");
  check(exprCases.length === 29, "FC-5a emit_expr.ts#emitExprRaw 覆盖全部 29 种 Expr", `实测 ${exprCases.length}`);
  check(coerceCases.length === 8, "FC-5b emit_coerce.ts#applyCoercions 覆盖全部 8 种 Coercion", `实测 ${coerceCases.length}`);
  check(stmtCases.length === 17, "FC-5c emit_stmt.ts#emitStmt 覆盖全部 17 种 Stmt", `实测 ${stmtCases.length}`);
}

console.log(`\n审计总评：${failed ? "❌ 存在失败项" : "✅ 全部通过"}`);
process.exit(failed ? 1 : 0);
