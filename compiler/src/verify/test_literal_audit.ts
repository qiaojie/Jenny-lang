// ============================================================================
// test_literal_audit —— surface/02 §6 蓝图测试字面量过拟合审计（E0905，S1.4）
//
// 过拟合签名：实现函数里同时出现 jenny_test 的【输入字面量】（调用实参）与
// 【期望字面量】（`=>` 右侧 / assert_eq / assert 比较右值）——"判住测试输入、
// 写死测试输出"。两类集合分采：
//   argLits      —— BlueprintAssert.expr 内调用实参、test 块里的调用/构造实参；
//   expectedLits —— BlueprintAssert.expected、assert/assert_eq 调用里的比较字面量。
// 判定：impl 某 fn 含 expectedLit ∧（含 argLit ∨ 测试无 argLits）→ 该 fn 中
//   每个命中的字面量报一条 E0905。平凡字面量（0/1/true/false/null/空串）不采。
// ============================================================================

import type { Expr, FnDecl, ModuleFile, Stmt } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

export const E0905 = "E0905_TEST_LITERAL_OVERFITTING";
const FIX = "实现不应复刻 jenny_test 断言里的字面量；写通用逻辑，或若确属正常常量重叠请改用已命名常量并加注释。";

export interface AuditDiag {
  readonly code: string;
  readonly message: string;
  readonly fixRecipe: string;
  readonly span: SourceSpan;
}

const TRIVIAL = new Set(["0", "1", "true", "false", "null", "\"\""]);

const lit = (x: Expr | null, out: Set<string>): void => {
  if (x === null) return;
  if (x.kind === "LiteralExpr") {
    if (!TRIVIAL.has(x.value)) out.add(x.value);
    return;
  }
  for (const v of Object.values(x)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
      const k = (v as { kind: string }).kind;
      if (k.endsWith("Expr")) lit(v as Expr, out);
      else if (k === "Block") litBlock(v as { stmts: readonly Stmt[] }, out);
    } else if (Array.isArray(v)) {
      for (const it of v) {
        if (it !== null && typeof it === "object" && "kind" in it) {
          const k = (it as { kind: string }).kind;
          if (k === "CallArg") lit((it as { value: Expr }).value, out);
          else if (k.endsWith("Expr")) lit(it as Expr, out);
        }
      }
    }
  }
};

function litBlock(b: { stmts: readonly Stmt[] }, out: Set<string>): void {
  for (const s of b.stmts) {
    for (const v of Object.values(s)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) lit(v as Expr, out);
        else if (k === "Block") litBlock(v as { stmts: readonly Stmt[] }, out);
      }
    }
  }
}

/** `assert(...)` / `assert_eq(...)` / `expect(...)` 调用里的字面量按期望侧采 */
const EXPECT_CALLS = new Set(["assert", "assert_eq", "expect", "assertEq"]);

interface LitSets {
  readonly args: Set<string>;
  readonly expected: Set<string>;
}

/** 蓝图 jenny_test 段 → { 输入字面量, 期望字面量 } */
export function testLiterals(testAsts: readonly ModuleFile[]): LitSets {
  const args = new Set<string>();
  const expected = new Set<string>();
  const walkStmt = (s: Stmt): void => {
    // 语句里的字面量：assert/expect 调用 → expected；其余调用实参 → args
    const visit = (x: Expr | null): void => {
      if (x === null) return;
      if (x.kind === "CallExpr" && x.callee.kind === "IdentExpr" && EXPECT_CALLS.has(x.callee.name)) {
        for (const a of x.args) lit(a.value, expected);
        return;
      }
      lit(x, args);
    };
    for (const v of Object.values(s)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) visit(v as Expr);
        else if (k === "Block") for (const st of (v as { stmts: readonly Stmt[] }).stmts) walkStmt(st);
      }
    }
  };
  for (const ast of testAsts) {
    for (const it of ast.items) {
      if (it.kind === "BlueprintAssert") {
        lit(it.expr, args); // `answer(7) => 42`：左式调用实参是输入
        lit(it.expected, expected);
      } else if (it.kind === "BlueprintTestBlock") {
        for (const s of it.body.stmts) walkStmt(s);
      } else if (it.kind === "FnDecl" && it.body !== null) {
        for (const s of it.body.stmts) walkStmt(s);
      }
    }
  }
  for (const v of expected) args.delete(v); // 期望侧优先（两侧同字面量时期望语义为准）
  return { args, expected };
}

const COND_OPS = new Set(["==", "!=", "<", "<=", ">", ">="]);

interface Hit {
  readonly argCond: SourceSpan[]; // argLit 在判别位（比较运算内）
  readonly expResult: SourceSpan[]; // expectedLit 在产出位（非比较运算内）
}

function fnHits(f: FnDecl, sets: LitSets): Hit | null {
  if (f.body === null) return null;
  const hit: Hit = { argCond: [], expResult: [] };
  const walkExpr = (x: Expr | null, inCond: boolean): void => {
    if (x === null) return;
    if (x.kind === "LiteralExpr") {
      if (inCond && sets.args.has(x.value)) hit.argCond.push(x.span);
      else if (!inCond && sets.expected.has(x.value)) hit.expResult.push(x.span);
      return;
    }
    // 比较运算的操作数进入"判别位"
    const inner = inCond || (x.kind === "BinaryExpr" && COND_OPS.has(x.op));
    for (const v of Object.values(x)) {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
        const k = (v as { kind: string }).kind;
        if (k.endsWith("Expr")) walkExpr(v as Expr, inner);
        else if (k === "Block") walkBlock(v as { stmts: readonly Stmt[] });
      } else if (Array.isArray(v)) {
        for (const it of v) {
          if (it !== null && typeof it === "object" && "kind" in it) {
            const k = (it as { kind: string }).kind;
            if (k === "CallArg") walkExpr((it as { value: Expr }).value, inCond);
            else if (k.endsWith("Expr")) walkExpr(it as Expr, inner);
          }
        }
      }
    }
  };
  const walkBlock = (b: { stmts: readonly Stmt[] }): void => {
    for (const s of b.stmts) {
      for (const v of Object.values(s)) {
        if (v !== null && typeof v === "object" && !Array.isArray(v) && "kind" in v) {
          const k = (v as { kind: string }).kind;
          if (k.endsWith("Expr")) walkExpr(v as Expr, false);
          else if (k === "Block") walkBlock(v as { stmts: readonly Stmt[] });
        }
      }
    }
  };
  walkBlock(f.body);
  return hit;
}

/** 实现 AST：fn 判别位命中 argLit 且产出位命中 expectedLit（测试零参时只查产出位）→ 每处报 E0905 */
export function auditTestLiterals(implAsts: readonly ModuleFile[], testAsts: readonly ModuleFile[]): AuditDiag[] {
  const sets = testLiterals(testAsts);
  if (sets.args.size === 0 && sets.expected.size === 0) return [];
  const diags: AuditDiag[] = [];
  const checkFn = (f: FnDecl): void => {
    const hit = fnHits(f, sets);
    if (hit === null || hit.expResult.length === 0) return;
    if (sets.args.size > 0 && hit.argCond.length === 0) return; // 无判别位输入命中——正常常量重叠不报
    for (const span of [...hit.argCond, ...hit.expResult]) {
      diags.push({
        code: E0905,
        message: `fn ${f.name} 中出现 jenny_test 断言字面量——疑似"判住测试输入、写死测试输出"（字面量过拟合）`,
        fixRecipe: FIX,
        span,
      });
    }
  };
  for (const ast of implAsts) {
    for (const it of ast.items) {
      if (it.kind === "FnDecl") checkFn(it);
      else if (it.kind === "ImplDecl") {
        for (const m of it.members) if (m.kind === "FnDecl") checkFn(m);
      }
    }
  }
  return diags;
}
