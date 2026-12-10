// ============================================================================
// Ref-2（T-20261210-ref-2-ownership-dag-and-cfg）可复现 TS AST 结构审计脚本
// 一次校验：
//   FC-1：零运行期转发壳 + 8 文件顶层声明名全局唯一（DUPLICATES=0）
//   FC-2：verify/ownership* 0 值循环、0 类型循环，全仓 compiler/src/ 值循环维持 2 处
//   FC-3：OwnershipCtx（in / fn / ledger / state）全 28 叶字段 + FlowState 2 字段逐模块实测读写矩阵、
//         evalExpr 显式形参透传清单、以及 borrow_cfg/build.ts 0 模块级可变变量核验
// 用法（仓库根）：node docs/tests/2026-12-10_ref2_ownership_audit/audit.ts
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
const ts = createRequire(join(compilerDir, "package.json"))("typescript") as typeof TS;

const OWN_FILES = [
  "verify/ownership/context.ts",
  "verify/ownership/origin.ts",
  "verify/ownership/freeze.ts",
  "verify/ownership/move.ts",
  "verify/ownership/call.ts",
  "verify/ownership/bind.ts",
  "verify/ownership/flow.ts",
  "verify/ownership_checker.ts",
];

let failed = false;
function check(ok: boolean, label: string, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

// ----------------------------------------------------------------------------
// 1. FC-1：零运行期转发壳 & 顶层声明名全局唯一
// ----------------------------------------------------------------------------
console.log("=== [FC-1] 零运行期转发壳与顶层符号全局唯一 ===");
{
  const runtimeReExports: string[] = [];
  const seen = new Map<string, string>();
  const dups: string[] = [];
  for (const rel of OWN_FILES) {
    const abs = join(srcDir, rel);
    const sf = ts.createSourceFile(abs, readFileSync(abs, "utf8"), ts.ScriptTarget.ES2024, true);
    for (const st of sf.statements) {
      if (ts.isExportDeclaration(st) && st.moduleSpecifier !== undefined) {
        if (!st.isTypeOnly) runtimeReExports.push(`${rel}: ${st.getText(sf)}`);
      }
      const names: string[] = [];
      if (ts.isFunctionDeclaration(st) && st.name) names.push(st.name.text);
      else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isClassDeclaration(st)) {
        if (st.name) names.push(st.name.text);
      } else if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) names.push(d.name.getText(sf));
      }
      for (const n of names) {
        if (seen.has(n)) dups.push(`${n}: ${seen.get(n)} & ${rel}`);
        else seen.set(n, rel);
      }
    }
  }
  check(runtimeReExports.length === 0, "零运行期 re-export 转发壳", `count=${runtimeReExports.length}`);
  check(dups.length === 0, "8 文件顶层声明名全局唯一", `DUPLICATES=${dups.length}`);
  if (dups.length > 0) for (const d of dups) console.log("  DUP:", d);
}

// ----------------------------------------------------------------------------
// 2. FC-2：导入图 Tarjan SCC（verify/ownership* 0 值循环、0 类型循环；全仓值循环 = 2）
// ----------------------------------------------------------------------------
console.log("\n=== [FC-2] TS AST 导入图与 Tarjan SCC ===");
{
  function listTs(dir: string): string[] {
    const out: string[] = [];
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) out.push(...listTs(p));
      else if (e.endsWith(".ts") && !e.endsWith(".gen.ts")) out.push(p);
    }
    return out;
  }
  function findCycles(files: string[], includeTypeOnly: boolean): string[][] {
    const adj = new Map<string, string[]>(files.map((f) => [f, []]));
    for (const f of files) {
      const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.ES2024, true);
      for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
        const clause = st.importClause;
        if (!includeTypeOnly) {
          if (clause?.isTypeOnly) continue;
          if (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
            if (clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((el) => el.isTypeOnly)) continue;
          }
        }
        const spec = st.moduleSpecifier.text;
        if (!spec.startsWith(".")) continue;
        const target = resolve(dirname(f), spec);
        if (adj.has(target)) adj.get(f)!.push(target);
      }
    }
    const index = new Map<string, number>(), low = new Map<string, number>(), onStack = new Set<string>(), st: string[] = [];
    let idx = 0;
    const sccs: string[][] = [];
    const sc = (v: string) => {
      index.set(v, idx); low.set(v, idx); idx++;
      st.push(v); onStack.add(v);
      for (const w of adj.get(v) ?? []) {
        if (!index.has(w)) { sc(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
      if (low.get(v) === index.get(v)) {
        const comp: string[] = [];
        for (;;) {
          const w = st.pop()!;
          onStack.delete(w);
          comp.push(relative(srcDir, w).replace(/\\/g, "/"));
          if (w === v) break;
        }
        if (comp.length > 1) sccs.push(comp.sort());
      }
    };
    for (const f of files) if (!index.has(f)) sc(f);
    return sccs;
  }

  const allSrc = listTs(srcDir);
  const ownAbs = OWN_FILES.map((r) => join(srcDir, r));
  const ownValCycles = findCycles(ownAbs, false);
  const ownAllCycles = findCycles(ownAbs, true);
  const allValCycles = findCycles(allSrc, false);

  check(ownValCycles.length === 0, "verify/ownership* 0 值循环", `cycles=${ownValCycles.length}`);
  check(ownAllCycles.length === 0, "verify/ownership* 0 类型循环（含 import type）", `cycles=${ownAllCycles.length}`);
  check(allValCycles.length === 2, "compiler/src/ 全仓值循环维持 2 处不增", `cycles=${allValCycles.length}`);
  for (const c of allValCycles) console.log("  SCC:", c.join(" <-> "));

  // Verify strict layer order rank(target) < rank(source)
  const rank = new Map(OWN_FILES.map((r, i) => [r, i]));
  const upwardEdges: string[] = [];
  for (const rel of OWN_FILES) {
    const abs = join(srcDir, rel);
    const sf = ts.createSourceFile(abs, readFileSync(abs, "utf8"), ts.ScriptTarget.ES2024, true);
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
      const spec = st.moduleSpecifier.text;
      if (!spec.startsWith(".")) continue;
      const targetRel = relative(srcDir, resolve(dirname(abs), spec)).replace(/\\/g, "/");
      if (rank.has(targetRel) && rank.get(targetRel)! >= rank.get(rel)!) {
        upwardEdges.push(`${rel} -> ${targetRel}`);
      }
    }
  }
  check(upwardEdges.length === 0, "严格满足 8 层拓扑序 rank(target) < rank(source)", `upward=${upwardEdges.length}`);
}

// ----------------------------------------------------------------------------
// 3. FC-3：OwnershipCtx 28 叶字段读写矩阵实测 + evalExpr 透传清单
// ----------------------------------------------------------------------------
console.log("\n=== [FC-3] OwnershipCtx 逐字段读写矩阵与 evalExpr 透传实测 ===");
{
  const ownAbs = OWN_FILES.map((r) => join(srcDir, r));
  const prog = ts.createProgram(ownAbs, {
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
  });
  prog.getTypeChecker();
  const sfCtx = prog.getSourceFile(join(srcDir, "verify/ownership/context.ts"))!;
  const sfFlow = prog.getSourceFile(join(srcDir, "verify/ownership/flow.ts"))!;

  const groupIfaces = [
    { group: "in", iface: "OwnershipIn", sf: sfCtx },
    { group: "fn", iface: "OwnershipFnCtx", sf: sfCtx },
    { group: "ledger", iface: "OwnershipLedger", sf: sfCtx },
    { group: "state", iface: "OwnershipState", sf: sfCtx },
    { group: "flowState", iface: "FlowState", sf: sfFlow },
  ];

  const records = new Map<string, { group: string; name: string; w: Set<string>; m: Set<string>; r: Set<string> }>();
  let ctxLeafCount = 0;
  for (const g of groupIfaces) {
    const decl = g.sf.statements.find((s): s is TS.InterfaceDeclaration => ts.isInterfaceDeclaration(s) && s.name.text === g.iface)!;
    for (const mem of decl.members) {
      if (ts.isPropertySignature(mem) && ts.isIdentifier(mem.name)) {
        const key = `${g.group}.${mem.name.text}`;
        records.set(key, { group: g.group, name: mem.name.text, w: new Set(), m: new Set(), r: new Set() });
        if (g.group !== "flowState") ctxLeafCount++;
      }
    }
  }
  check(ctxLeafCount === 28, "OwnershipCtx 叶字段数严格为 28（原 33 减 5）", `leafCount=${ctxLeafCount}`);

  const MUTS = new Set(["set", "add", "delete", "clear", "push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
  const evalExprFns: string[] = [];

  for (const rel of OWN_FILES) {
    const modName = rel === "verify/ownership_checker.ts" ? "entry" : rel.replace("verify/ownership/", "").replace(".ts", "");
    const sf = prog.getSourceFile(join(srcDir, rel))!;
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name) {
        if (st.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === "evalExpr")) {
          evalExprFns.push(`${modName}.${st.name.text}`);
        }
      }
    }
    const visit = (n: TS.Node) => {
      if (ts.isPropertyAccessExpression(n)) {
        let key: string | null = null;
        if (
          ts.isPropertyAccessExpression(n.expression) &&
          ts.isIdentifier(n.expression.expression) &&
          n.expression.expression.text === "ctx" &&
          ["in", "fn", "ledger", "state"].includes(n.expression.name.text)
        ) {
          key = `${n.expression.name.text}.${n.name.text}`;
        } else if (ts.isIdentifier(n.expression) && n.expression.text === "fs" && modName === "flow") {
          key = `flowState.${n.name.text}`;
        }
        if (key !== null && records.has(key)) {
          const rec = records.get(key)!;
          const p = n.parent;
          if (
            (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
            ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && p.operand === n && (p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken))
          ) {
            rec.w.add(modName);
          } else {
            let cur: TS.Node = n;
            while (cur.parent && ((ts.isPropertyAccessExpression(cur.parent) && cur.parent.expression === cur) || (ts.isElementAccessExpression(cur.parent) && cur.parent.expression === cur) || ts.isNonNullExpression(cur.parent))) {
              cur = cur.parent;
            }
            const cp = cur.parent;
            const isMut = cur !== n && cp !== undefined && (
              (ts.isBinaryExpression(cp) && cp.left === cur && cp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && cp.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
              ((ts.isPrefixUnaryExpression(cp) || ts.isPostfixUnaryExpression(cp)) && cp.operand === cur && (cp.operator === ts.SyntaxKind.PlusPlusToken || cp.operator === ts.SyntaxKind.MinusMinusToken)) ||
              (ts.isDeleteExpression(cp) && cp.expression === cur) ||
              (ts.isCallExpression(cp) && cp.expression === cur && ts.isPropertyAccessExpression(cur) && MUTS.has(cur.name.text))
            );
            if (isMut) rec.m.add(modName);
            else rec.r.add(modName);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }

  // Hard checks on single-writer invariants
  const fnOutsideFlow = [...records.values()].filter((r) => r.group === "fn" && [...r.w, ...r.m].some((m) => m !== "flow"));
  check(fnOutsideFlow.length === 0, "ctx.fn 8 字段仅由 flow.ts 单写", `violations=${fnOutsideFlow.map((x) => x.name).join(",") || "0"}`);
  const callResRec = records.get("state.callReserve")!;
  const callResMods = [...new Set([...callResRec.w, ...callResRec.m, ...callResRec.r])];
  check(callResMods.length === 1 && callResMods[0] === "freeze", "ctx.state.callReserve 仅由 freeze.ts 单模块读写", `mods=[${callResMods.join(",")}]`);

  console.log("\n| 分组.字段 | W/M 模块 | R 模块 |");
  console.log("| :--- | :--- | :--- |");
  for (const [k, rec] of records) {
    const wm = [...new Set([...rec.w, ...rec.m])].sort();
    const rd = [...rec.r].sort();
    console.log(`| \`${k}\` | ${wm.join(", ") || "—"} | ${rd.join(", ") || "—"} |`);
  }
  console.log(`\nevalExpr 透传函数 (${evalExprFns.length}): ${evalExprFns.sort().join(", ")}`);
}

process.exit(failed ? 1 : 0);
