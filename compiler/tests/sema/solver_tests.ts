// ============================================================================
// solver_tests —— 切片 C-1 局部双向约束求解器底座单测（regress E47）
//
// 依据：docs/plan/archive/slice_c_inference_engine_design.md v3 §3.1–§3.2、§4（FC-1/FC-3/FC-4/FC-5/FC-12）、§5.4（M1-1～M1-3）。
// 运行：cd compiler && node tests/sema/solver_tests.ts
// ============================================================================

import assert from "node:assert/strict";
import { coreOf } from "../../src/core/lower.ts";
import { NON_CHILD_KEYS, type Expr, type ModuleFile as CoreFile, type TypeExpr, type TypeName, type TypeParam } from "../../src/core/ast.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { type SourceSpan } from "../../src/frontend/span.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import { checkDeclRules } from "../../src/verify/decl_check.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import { probeBegin, probeEnd, skipEvents } from "../../src/verify/skip_audit.ts";
import { createDeclCheckCtx, type DeclCheckCtx } from "../../src/verify/decl_check/context.ts";
import { inSettleExtent, settleOptChains, SOLVER_EXPR_HOOKS, synth } from "../../src/verify/decl_check/synth.ts";
import { checkNode } from "../../src/verify/decl_check/check.ts";
import { E0312, E0313, E0339, E0345, E0348, E0518, NULL_ARG_FIX } from "../../src/verify/decl_check/codes.ts";
import { showType } from "../../src/verify/decl_check/ctfe.ts";
import { patOfType } from "../../src/verify/decl_check/impl_pat.ts";
import { nameTy, type CandSet } from "../../src/verify/decl_check/type_utils.ts";
import {
  addConstraint,
  assertNoInferVar,
  collectIter,
  commitSession,
  createSolveSession,
  findRoot,
  freshFloatVar,
  freshGeneralVar,
  freshIntVar,
  freshNullVar,
  hasNaturalType,
  inferArray,
  inferNominal,
  inferNullable,
  inferTuple,
  inferVar,
  recordExprSlot,
  resolveTy,
  solveSession,
  unifyJoin,
  zonk,
  type InferTy,
  type SolveSession,
} from "../../src/verify/decl_check/solver.ts";
import { compareSnaps } from "../../tools/solver_diff.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

let spanSeq = 1;
function mkSpan(line?: number, col = 1): SourceSpan {
  const l = line ?? spanSeq++;
  return { file: "solver_test.jn", startLine: l, startCol: col, endLine: l, endCol: col + 3 };
}

function mkIntLit(value: string, grouped?: true): Expr {
  const sp = mkSpan();
  return { kind: "LiteralExpr", litKind: "int", value, span: sp, ...(grouped ? { grouped } : {}) } as Expr;
}

function mkFloatLit(value: string): Expr {
  return { kind: "LiteralExpr", litKind: "float", value, span: mkSpan() } as Expr;
}

function mkNullLit(): Expr {
  return { kind: "NullExpr", span: mkSpan() } as Expr;
}

function mkDummyExpr(name = "x"): Expr {
  return { kind: "IdentExpr", name, span: mkSpan() } as Expr;
}

function mkNegExpr(lit: Expr): Expr {
  return { kind: "UnaryExpr", op: "-", operand: lit, span: mkSpan() } as Expr;
}

function tyNullable(inner: TypeExpr): TypeExpr {
  return { kind: "TypeNullable", inner, span: mkSpan() } as TypeExpr;
}

function tyTuple(items: readonly TypeExpr[]): TypeExpr {
  return { kind: "TypeTuple", items, span: mkSpan() } as TypeExpr;
}

function tyArray(len: string, elem: TypeExpr): TypeExpr {
  return { kind: "TypeArray", len, elem, span: mkSpan() } as TypeExpr;
}

function tyGeneric(name: string, args: readonly TypeExpr[]): TypeName {
  return { kind: "TypeName", path: [name], segArgs: [[...args]], span: mkSpan() } as TypeName;
}

function mkTp(name: string): TypeParam {
  return { name, bounds: [], unionBounds: [], isConst: false, span: mkSpan() } as unknown as TypeParam;
}

function makeDc(src = "fn dummy() -> i64 { return 0 }\n"): DeclCheckCtx {
  const lx = lex(src, "solver_test.jn");
  const pr = parseTokens(lx.tokens, "solver_test.jn");
  assert.equal(lx.diagnostics.length, 0);
  assert.equal(pr.diagnostics.length, 0);
  const core: CoreFile = coreOf(pr.file);
  return createDeclCheckCtx(core, [], [], new Map());
}

function codesOf(dc: DeclCheckCtx): string[] {
  return dc.ledger.out.map((d) => d.code);
}

function countCode(dc: DeclCheckCtx, code: string): number {
  return dc.ledger.out.filter((d) => d.code === code).length;
}

function normShow(dc: DeclCheckCtx, s: SolveSession, t: InferTy): string {
  const r = resolveTy(s, t);
  if (r.kind === "InferVar") {
    const node = s.vars[findRoot(s, r.id)]!;
    return node.state.tag === "free" ? `?${node.state.kind.tag}` : "?";
  }
  if (r.kind === "InferTuple") return `(${r.items.map((x) => normShow(dc, s, x)).join(", ")})`;
  if (r.kind === "InferArray") return `[${r.len}]${normShow(dc, s, r.elem)}`;
  if (r.kind === "InferNullable") return `${normShow(dc, s, r.inner)}?`;
  if (r.kind === "InferResult") return `${normShow(dc, s, r.ok)}!`;
  if (r.kind === "InferNominal") return `${r.base.path.join(".")}<${r.args.map((x) => normShow(dc, s, x)).join(",")}>`;
  return showType(dc, r);
}

// ============================================================================
// 1. 并查集路径压缩与 occurs check
// ============================================================================

test("并查集：多跳链接路径压缩到根且合并保持一致", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const vs = [0, 1, 2, 3, 4].map((i) => freshGeneralVar(s, mkDummyExpr(`v${i}`), "shell_result"));
  // 串联成链 v0 -> v1 -> v2 -> v3 -> v4
  for (let i = 0; i < 4; i++) {
    unifyJoin(s, inferVar(vs[i]!), inferVar(vs[i + 1]!), { span: mkSpan(), where: "chain" });
  }
  const r0 = findRoot(s, vs[0]!);
  for (const v of vs) {
    assert.equal(findRoot(s, v), r0);
  }
  // 路径压缩后非根节点应直接指向 r0
  for (const v of vs) {
    if (v === r0) continue;
    const st = s.vars[v]!.state;
    assert.equal(st.tag, "link");
    if (st.tag === "link") assert.equal(st.target, r0);
  }
  // 绑定任意成员为 Fixed(i64)，整条等价类立即定型为 i64
  unifyJoin(s, inferVar(vs[0]!), nameTy("i64", mkSpan()), { span: mkSpan(), where: "bind" });
  for (const v of vs) {
    assert.equal(showType(dc, zonk(s, inferVar(v))), "i64");
  }
  assert.deepEqual(codesOf(dc), []);
});

test("并查集：occurs check 阻止循环类型绑定并报 E0345（unifyJoin + applyCompat want 侧 + InferNullable 自引用）", () => {
  // 1) unifyJoin / unifyFreeWithOther 侧 occurs check
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const v = freshGeneralVar(s, mkDummyExpr("rec"), "shell_result");
    const cyc = inferTuple([inferVar(v), nameTy("i64", mkSpan())], mkSpan());
    unifyJoin(s, inferVar(v), cyc, { span: mkSpan(), where: "occurs" });
    assert.equal(countCode(dc, E0345), 1);
    const root = findRoot(s, v);
    assert.equal(s.vars[root]!.state.tag, "free");
  }
  // 2) applyCompat want 侧 occurs check（锁定 V6）：want = ?v, act = (?v, i64)
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkDummyExpr("compat_cyc");
    const v = freshGeneralVar(s, e, "shell_result");
    const cyc = inferTuple([inferVar(v), nameTy("i64", mkSpan())], mkSpan());
    addConstraint(s, { kind: "Compat", want: inferVar(v), act: cyc, leaf: e, where: "compat_occurs" });
    solveSession(s);
    assert.equal(countCode(dc, E0345), 1);
    assert.equal(s.vars[findRoot(s, v)]!.state.tag, "free");
    assert.equal(s.vars[findRoot(s, v)]!.errored, true);
  }
  // 3) unifyFreeWithOther InferNullable 分支自引用 occurs check：vOpt = InferNullable(vOpt)
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const vOpt = unifyJoin(s, inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1"))), { span: mkSpan(), where: "opt" })!;
    unifyJoin(s, vOpt, inferNullable(vOpt, mkSpan()), { span: mkSpan(), where: "opt_self_nullable" });
    assert.equal(countCode(dc, E0345), 1);
    // 绝不栈溢出
    assert.doesNotThrow(() => solveSession(s));
  }
});

// ============================================================================
// 2. unifyJoin 交换律、结合律与表 1 全组合（含 FC-3 与 commitSession 逐叶子注解一致）
// ============================================================================

function leafAnnOf(dc: DeclCheckCtx, leaves: readonly { readonly tag: string; readonly expr: Expr }[]): string {
  return leaves
    .map((x) => `${x.tag}:${x.expr.ty === undefined ? "<无>" : showType(dc, x.expr.ty)}/${(x.expr.coerce ?? []).map((c) => c.kind).join("+") || "-"}`)
    .sort()
    .join(",");
}

test("unifyJoin 交换律：表 1 全部自由/固定组合两序结果、诊断与 commitSession 逐叶子注解完全同构", () => {
  type Spec = "int" | "float" | "null" | "opt_int" | "opt_float" | "gen" | "i64" | "f64" | "i64?" | "f64?" | "never";
  const all: readonly Spec[] = ["int", "float", "null", "opt_int", "opt_float", "gen", "i64", "f64", "i64?", "f64?", "never"];
  const build = (s: SolveSession, sp: Spec, side: string, leaves: { tag: string; expr: Expr }[]): InferTy => {
    switch (sp) {
      case "int": {
        const e = mkIntLit("1");
        const v = freshIntVar(s, e);
        recordExprSlot(s, e, inferVar(v));
        leaves.push({ tag: `${side}:int`, expr: e });
        return inferVar(v);
      }
      case "float": {
        const e = mkFloatLit("1.5");
        const v = freshFloatVar(s, e);
        recordExprSlot(s, e, inferVar(v));
        leaves.push({ tag: `${side}:float`, expr: e });
        return inferVar(v);
      }
      case "null": {
        const e = mkNullLit();
        const v = freshNullVar(s, e);
        recordExprSlot(s, e, inferVar(v));
        leaves.push({ tag: `${side}:null`, expr: e });
        return inferVar(v);
      }
      case "opt_int": {
        const en = mkNullLit();
        const ei = mkIntLit("1");
        const vn = freshNullVar(s, en);
        const vi = freshIntVar(s, ei);
        recordExprSlot(s, en, inferVar(vn));
        recordExprSlot(s, ei, inferVar(vi));
        leaves.push({ tag: `${side}:opt_n`, expr: en }, { tag: `${side}:opt_i`, expr: ei });
        return unifyJoin(s, inferVar(vn), inferVar(vi), { span: mkSpan(), where: "mk_opt_int" })!;
      }
      case "opt_float": {
        const en = mkNullLit();
        const ef = mkFloatLit("1.5");
        const vn = freshNullVar(s, en);
        const vf = freshFloatVar(s, ef);
        recordExprSlot(s, en, inferVar(vn));
        recordExprSlot(s, ef, inferVar(vf));
        leaves.push({ tag: `${side}:opt_n`, expr: en }, { tag: `${side}:opt_f`, expr: ef });
        return unifyJoin(s, inferVar(vn), inferVar(vf), { span: mkSpan(), where: "mk_opt_float" })!;
      }
      case "gen": return inferVar(freshGeneralVar(s, mkDummyExpr("g"), "shell_result"));
      case "i64": return nameTy("i64", mkSpan());
      case "f64": return nameTy("f64", mkSpan());
      case "i64?": return tyNullable(nameTy("i64", mkSpan()));
      case "f64?": return tyNullable(nameTy("f64", mkSpan()));
      case "never": return nameTy("never", mkSpan());
    }
  };
  for (const a of all) {
    for (const b of all) {
      const dc1 = makeDc();
      const s1 = createSolveSession(dc1);
      const l1: { tag: string; expr: Expr }[] = [];
      const r1 = unifyJoin(s1, build(s1, a, "A", l1), build(s1, b, "B", l1), { span: mkSpan(), where: "comm" });

      const dc2 = makeDc();
      const s2 = createSolveSession(dc2);
      const l2: { tag: string; expr: Expr }[] = [];
      const r2 = unifyJoin(s2, build(s2, b, "B", l2), build(s2, a, "A", l2), { span: mkSpan(), where: "comm" });

      assert.deepEqual(
        codesOf(dc1).sort(),
        codesOf(dc2).sort(),
        `交换律诊断不一致：(${a}, ${b}) vs (${b}, ${a})`,
      );
      if (codesOf(dc1).length === 0) {
        assert.ok(r1 !== null && r2 !== null, `无诊断时结果非空：(${a}, ${b})`);
        assert.equal(
          normShow(dc1, s1, r1),
          normShow(dc2, s2, r2),
          `交换律结果类型不一致：(${a}, ${b})=${normShow(dc1, s1, r1)} vs (${b}, ${a})=${normShow(dc2, s2, r2)}`,
        );
        // 对可完全定型（hasNaturalType 或已具体）的组合执行 solveSession + commitSession，逐叶子比较 ty/coerce
        if (hasNaturalType(s1, r1)) {
          solveSession(s1);
          solveSession(s2);
          commitSession(s1);
          commitSession(s2);
          assert.equal(
            leafAnnOf(dc1, l1),
            leafAnnOf(dc2, l2),
            `交换律逐叶子注解不一致：(${a}, ${b})=${leafAnnOf(dc1, l1)} vs (${b}, ${a})=${leafAnnOf(dc2, l2)}`,
          );
        }
      }
    }
  }
});

test("unifyJoin 结合律：(a ⊔ b) ⊔ c 与 a ⊔ (b ⊔ c) 结果、诊断与 commitSession 逐叶子注解一致", () => {
  const triples: readonly (readonly [string, string, string])[] = [
    ["int", "float", "null"],
    ["int", "null", "i64?"],
    ["int", "int", "i64?"],
    ["int", "float", "f64?"],
    ["int", "u8", "null"],
    ["float", "null", "f64?"],
    ["never", "int", "float"],
    ["int", "int", "f32"],
  ];
  const mk = (s: SolveSession, tag: string, slotName: string, leaves: { tag: string; expr: Expr }[]): InferTy => {
    if (tag === "int") {
      const e = mkIntLit("1");
      const v = freshIntVar(s, e);
      recordExprSlot(s, e, inferVar(v));
      leaves.push({ tag: slotName, expr: e });
      return inferVar(v);
    }
    if (tag === "float") {
      const e = mkFloatLit("1.5");
      const v = freshFloatVar(s, e);
      recordExprSlot(s, e, inferVar(v));
      leaves.push({ tag: slotName, expr: e });
      return inferVar(v);
    }
    if (tag === "null") {
      const e = mkNullLit();
      const v = freshNullVar(s, e);
      recordExprSlot(s, e, inferVar(v));
      leaves.push({ tag: slotName, expr: e });
      return inferVar(v);
    }
    if (tag.endsWith("?")) return tyNullable(nameTy(tag.slice(0, -1), mkSpan()));
    return nameTy(tag, mkSpan());
  };
  for (const [a, b, c] of triples) {
    const dcL = makeDc();
    const sL = createSolveSession(dcL);
    const leavesL: { tag: string; expr: Expr }[] = [];
    const ab = unifyJoin(sL, mk(sL, a, "A", leavesL), mk(sL, b, "B", leavesL), { span: mkSpan(), where: "assocL1" });
    const rL = ab === null ? null : unifyJoin(sL, ab, mk(sL, c, "C", leavesL), { span: mkSpan(), where: "assocL2" });

    const dcR = makeDc();
    const sR = createSolveSession(dcR);
    const leavesR: { tag: string; expr: Expr }[] = [];
    const bc = unifyJoin(sR, mk(sR, b, "B", leavesR), mk(sR, c, "C", leavesR), { span: mkSpan(), where: "assocR1" });
    const rR = bc === null ? null : unifyJoin(sR, mk(sR, a, "A", leavesR), bc, { span: mkSpan(), where: "assocR2" });

    assert.deepEqual(codesOf(dcL).sort(), codesOf(dcR).sort(), `结合律诊断不一致：(${a},${b},${c})`);
    if (codesOf(dcL).length === 0) {
      assert.ok(rL !== null && rR !== null);
      assert.equal(normShow(dcL, sL, rL), normShow(dcR, sR, rR), `结合律结果不一致：(${a},${b},${c})`);
      if (hasNaturalType(sL, rL)) {
        solveSession(sL);
        solveSession(sR);
        commitSession(sL);
        commitSession(sR);
        assert.equal(
          leafAnnOf(dcL, leavesL),
          leafAnnOf(dcR, leavesR),
          `结合律逐叶子注解不一致：(${a},${b},${c}) 左=${leafAnnOf(dcL, leavesL)} 右=${leafAnnOf(dcR, leavesR)}`,
        );
      }
    }
  }
});

test("FC-3：Fixed(Int) ⊔ Free(?float) 两序直接报 E0313，绝不宽化为 f64", () => {
  for (const rev of [false, true]) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const flt = inferVar(freshFloatVar(s, mkFloatLit("2.5")));
    const fixed = nameTy("i64", mkSpan());
    const r = rev
      ? unifyJoin(s, flt, fixed, { span: mkSpan(), where: "fc3" })
      : unifyJoin(s, fixed, flt, { span: mkSpan(), where: "fc3" });
    assert.deepEqual(codesOf(dc), [E0313]);
    if (r !== null) assert.notEqual(normShow(dc, s, r), "f64", "FC-3 禁止将 Fixed(i64) 宽化为 f64");
  }
});

test("LiteralCheck：范围、负整数字面量 -128/-129、-(128) 括号与 f32 精度", () => {
  // -128 进 i8 合法
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const lit = mkIntLit("128");
    const neg = mkNegExpr(lit);
    const v = freshIntVar(s, lit, { negExpr: neg, digits: "128" });
    addConstraint(s, { kind: "Compat", want: nameTy("i8", mkSpan()), act: inferVar(v), leaf: neg, where: "neg_ok" });
    addConstraint(s, { kind: "LiteralCheck", varId: v });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(v))), "i8");
  }
  // -129 进 i8 报 E0313
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const lit = mkIntLit("129");
    const neg = mkNegExpr(lit);
    const v = freshIntVar(s, lit, { negExpr: neg, digits: "129" });
    addConstraint(s, { kind: "Compat", want: nameTy("i8", mkSpan()), act: inferVar(v), leaf: neg, where: "neg_bad" });
    addConstraint(s, { kind: "LiteralCheck", varId: v });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
  // -(128)（grouped = true，按正数 128 检查）进 i8 报 E0313
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const lit = mkIntLit("128", true);
    const v = freshIntVar(s, lit);
    addConstraint(s, { kind: "Compat", want: nameTy("i8", mkSpan()), act: inferVar(v), leaf: lit, where: "grouped_128" });
    addConstraint(s, { kind: "LiteralCheck", varId: v });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
  // 16777217 进 f32 精度不足报 E0313；16777216 合法
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const okV = freshIntVar(s, mkIntLit("16777216"));
    const badV = freshIntVar(s, mkIntLit("16777217"));
    addConstraint(s, { kind: "Compat", want: nameTy("f32", mkSpan()), act: inferVar(okV), leaf: mkDummyExpr(), where: "f32_ok" });
    addConstraint(s, { kind: "Compat", want: nameTy("f32", mkSpan()), act: inferVar(badV), leaf: mkDummyExpr(), where: "f32_bad" });
    addConstraint(s, { kind: "LiteralCheck", varId: okV });
    addConstraint(s, { kind: "LiteralCheck", varId: badV });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
});

// ============================================================================
// 3. 容器嵌套递归合流与 hasNaturalType 门控
// ============================================================================

test("容器嵌套合流：(1, x:u8) ⊔ (2.5, 3) 得 (f64, u8)；长度/元数不等报 E0345", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const t1 = inferTuple([inferVar(freshIntVar(s, mkIntLit("1"))), nameTy("u8", mkSpan())], mkSpan());
  const t2 = inferTuple([inferVar(freshFloatVar(s, mkFloatLit("2.5"))), inferVar(freshIntVar(s, mkIntLit("3")))], mkSpan());
  const res = freshGeneralVar(s, mkDummyExpr("tup"), "shell_result");
  addConstraint(s, { kind: "Join", res, members: [t1, t2], hasOuterWant: false, span: mkSpan(), where: "tup_join" });
  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(res))), "(f64, u8)");

  // 元数不等报 E0345
  const dc2 = makeDc();
  const s2 = createSolveSession(dc2);
  unifyJoin(
    s2,
    inferTuple([nameTy("i64", mkSpan())], mkSpan()),
    inferTuple([nameTy("i64", mkSpan()), nameTy("i64", mkSpan())], mkSpan()),
    { span: mkSpan(), where: "tup_arity" },
  );
  assert.deepEqual(codesOf(dc2), [E0345]);

  // 定长数组长度不等报 E0345
  const dc3 = makeDc();
  const s3 = createSolveSession(dc3);
  unifyJoin(
    s3,
    inferArray("2", nameTy("i64", mkSpan()), mkSpan()),
    inferArray("3", nameTy("i64", mkSpan()), mkSpan()),
    { span: mkSpan(), where: "arr_len" },
  );
  assert.deepEqual(codesOf(dc3), [E0345]);
});

test("hasNaturalType 门控谓词：全部基本态与嵌套容器形态", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const vInt = inferVar(freshIntVar(s, mkIntLit("1")));
  const vFlt = inferVar(freshFloatVar(s, mkFloatLit("1.5")));
  const vNull = inferVar(freshNullVar(s, mkNullLit()));
  const vOptInt = unifyJoin(s, inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("2"))), { span: mkSpan(), where: "opti" })!;
  const vOptFlt = unifyJoin(s, inferVar(freshNullVar(s, mkNullLit())), inferVar(freshFloatVar(s, mkFloatLit("2.5"))), { span: mkSpan(), where: "optf" })!;
  const vEmpty = inferVar(freshGeneralVar(s, mkDummyExpr("empty"), "empty_array_elem"));
  const vGen = inferVar(freshGeneralVar(s, mkDummyExpr("tp"), "generic_param", { label: "f", tp: mkTp("T"), span: mkSpan() }));

  assert.equal(hasNaturalType(s, nameTy("i64", mkSpan())), true);
  assert.equal(hasNaturalType(s, vInt), true);
  assert.equal(hasNaturalType(s, vFlt), true);
  assert.equal(hasNaturalType(s, vNull), false);
  assert.equal(hasNaturalType(s, vOptInt), false);
  assert.equal(hasNaturalType(s, vOptFlt), false);
  assert.equal(hasNaturalType(s, vEmpty), false);
  assert.equal(hasNaturalType(s, vGen), false);

  assert.equal(hasNaturalType(s, inferTuple([vInt, vFlt], mkSpan())), true);
  assert.equal(hasNaturalType(s, inferTuple([vInt, vNull], mkSpan())), false);
  assert.equal(hasNaturalType(s, inferArray("2", vInt, mkSpan())), true);
  assert.equal(hasNaturalType(s, inferArray("2", vOptInt, mkSpan())), false);
  assert.equal(hasNaturalType(s, inferNullable(vInt, mkSpan())), true);
  assert.equal(hasNaturalType(s, inferNullable(vNull, mkSpan())), false);
});

test("FC-4：无约束无自然型字面量（null / [] / (null,1) / [null] / [[]]）必报 E0312", () => {
  // 1) 裸 null
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkNullLit();
    recordExprSlot(s, e, inferVar(freshNullVar(s, e)));
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0312]);
  }
  // 2) 空数组 []
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkDummyExpr("empty_arr");
    const elem = freshGeneralVar(s, e, "empty_array_elem");
    recordExprSlot(s, e, inferArray("0", inferVar(elem), mkSpan()));
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0312]);
  }
  // 3) (null, 1)
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkDummyExpr("tup");
    recordExprSlot(s, e, inferTuple([inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1")))], mkSpan()));
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0312]);
  }
  // 4) [[ ]]
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const innerE = mkDummyExpr("inner_empty");
    const elem = freshGeneralVar(s, innerE, "empty_array_elem");
    recordExprSlot(s, mkDummyExpr("outer"), inferArray("1", inferArray("0", inferVar(elem), mkSpan()), mkSpan()));
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0312]);
  }
});

// ============================================================================
// 4. 14 格约束模型（r01～r10、s01～s04）+ D349
// ============================================================================

test("r01：return (if c { null } else { 1 }) ?? 2（-> i64）零诊断接受，壳定型 i64?", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const nullE = mkNullLit();
  const oneE = mkIntLit("1");
  const twoE = mkIntLit("2");
  const ifE = mkDummyExpr("if");
  const coalE = mkDummyExpr("coal");

  const vNull = freshNullVar(s, nullE);
  const vOne = freshIntVar(s, oneE);
  const vTwo = freshIntVar(s, twoE);
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  const vCoal = freshGeneralVar(s, coalE, "shell_result");

  recordExprSlot(s, nullE, inferVar(vNull));
  recordExprSlot(s, oneE, inferVar(vOne));
  recordExprSlot(s, twoE, inferVar(vTwo));
  recordExprSlot(s, ifE, inferVar(vIf));
  recordExprSlot(s, coalE, inferVar(vCoal));

  addConstraint(s, { kind: "Join", res: vIf, members: [inferVar(vNull), inferVar(vOne)], shellForm: "if", hasOuterWant: false, span: ifE.span, where: "if 分支" });
  addConstraint(s, { kind: "Coalesce", res: vCoal, left: inferVar(vIf), right: inferVar(vTwo), leftExpr: ifE, rightExpr: twoE, span: coalE.span });
  addConstraint(s, { kind: "Compat", want: nameTy("i64", mkSpan()), act: inferVar(vCoal), leaf: coalE, where: "return" });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vIf))), "i64?");
  assert.equal(showType(dc, zonk(s, inferVar(vCoal))), "i64");
  assert.equal(showType(dc, zonk(s, inferVar(vTwo))), "i64");
  commitSession(s);
  assert.equal(showType(dc, oneE.ty!), "i64");
  assert.equal(oneE.coerce?.some((c) => c.kind === "NullLift"), true);
});

test("r02：return (if c { 1 } else { null }) ?? 2（反序对称）零诊断接受", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const oneE = mkIntLit("1");
  const nullE = mkNullLit();
  const twoE = mkIntLit("2");
  const ifE = mkDummyExpr("if");
  const coalE = mkDummyExpr("coal");

  const vOne = freshIntVar(s, oneE);
  const vNull = freshNullVar(s, nullE);
  const vTwo = freshIntVar(s, twoE);
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  const vCoal = freshGeneralVar(s, coalE, "shell_result");

  addConstraint(s, { kind: "Join", res: vIf, members: [inferVar(vOne), inferVar(vNull)], shellForm: "if", hasOuterWant: false, span: ifE.span, where: "if 分支" });
  addConstraint(s, { kind: "Coalesce", res: vCoal, left: inferVar(vIf), right: inferVar(vTwo), leftExpr: ifE, rightExpr: twoE, span: coalE.span });
  addConstraint(s, { kind: "Compat", want: nameTy("i64", mkSpan()), act: inferVar(vCoal), leaf: coalE, where: "return" });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vIf))), "i64?");
  assert.equal(showType(dc, zonk(s, inferVar(vCoal))), "i64");
});

test("r03：return (match c { true -> { null } false -> { 1 } }) ?? 5 零诊断接受", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const nullE = mkNullLit();
  const oneE = mkIntLit("1");
  const fiveE = mkIntLit("5");
  const matchE = mkDummyExpr("match");
  const coalE = mkDummyExpr("coal");

  const vNull = freshNullVar(s, nullE);
  const vOne = freshIntVar(s, oneE);
  const vFive = freshIntVar(s, fiveE);
  const vMatch = freshGeneralVar(s, matchE, "shell_result");
  const vCoal = freshGeneralVar(s, coalE, "shell_result");

  addConstraint(s, { kind: "Join", res: vMatch, members: [inferVar(vNull), inferVar(vOne)], shellForm: "match", hasOuterWant: false, span: matchE.span, where: "match 分支" });
  addConstraint(s, { kind: "Coalesce", res: vCoal, left: inferVar(vMatch), right: inferVar(vFive), leftExpr: matchE, rightExpr: fiveE, span: coalE.span });
  addConstraint(s, { kind: "Compat", want: nameTy("i64", mkSpan()), act: inferVar(vCoal), leaf: coalE, where: "return" });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vMatch))), "i64?");
  assert.equal(showType(dc, zonk(s, inferVar(vCoal))), "i64");
});

test("r04：(if c { null } else { 1 }) == null → 精确 E0312 ×2", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const nullL = mkNullLit();
  const oneE = mkIntLit("1");
  const ifE = mkDummyExpr("if");
  const nullR = mkNullLit();

  const vIf = freshGeneralVar(s, ifE, "shell_result");
  addConstraint(s, {
    kind: "Join",
    res: vIf,
    members: [inferVar(freshNullVar(s, nullL)), inferVar(freshIntVar(s, oneE))],
    shellForm: "if",
    hasOuterWant: false,
    span: ifE.span,
    where: "if 分支",
  });
  const vNullR = freshNullVar(s, nullR);
  addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: inferVar(vNullR), lhsExpr: ifE, rhsExpr: nullR, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0312, E0312]);
});

test("r05：[null, 1] == [null, 1] → 精确 E0312 ×2", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const mkArr = (): { expr: Expr; ty: InferTy } => {
    const arrE = mkDummyExpr("arr");
    const elemV = freshGeneralVar(s, arrE, "container_elem");
    addConstraint(s, {
      kind: "Join",
      res: elemV,
      members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1")))],
      hasOuterWant: false,
      span: arrE.span,
      where: "数组元素",
    });
    return { expr: arrE, ty: inferArray("2", inferVar(elemV), arrE.span) };
  };
  const L = mkArr();
  const R = mkArr();
  addConstraint(s, { kind: "PeerEq", lhs: L.ty, rhs: R.ty, lhsExpr: L.expr, rhsExpr: R.expr, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0312, E0312]);
});

test("r06：[[null], [1]] == [[null], [1]] → 精确 E0312 ×2", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const mkNested = (): { expr: Expr; ty: InferTy } => {
    const outerE = mkDummyExpr("outer");
    const a1 = inferArray("1", inferVar(freshNullVar(s, mkNullLit())), mkSpan());
    const a2 = inferArray("1", inferVar(freshIntVar(s, mkIntLit("1"))), mkSpan());
    const outerElem = freshGeneralVar(s, outerE, "container_elem");
    addConstraint(s, { kind: "Join", res: outerElem, members: [a1, a2], hasOuterWant: false, span: outerE.span, where: "数组元素" });
    return { expr: outerE, ty: inferArray("2", inferVar(outerElem), outerE.span) };
  };
  const L = mkNested();
  const R = mkNested();
  addConstraint(s, { kind: "PeerEq", lhs: L.ty, rhs: R.ty, lhsExpr: L.expr, rhsExpr: R.expr, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0312, E0312]);
});

test("r07：[1, null] == [1, 2] → 精确 E0345 ×1（不叠报 E0312）", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const lE = mkDummyExpr("arrL");
  const lElem = freshGeneralVar(s, lE, "container_elem");
  addConstraint(s, {
    kind: "Join",
    res: lElem,
    members: [inferVar(freshIntVar(s, mkIntLit("1"))), inferVar(freshNullVar(s, mkNullLit()))],
    hasOuterWant: false,
    span: lE.span,
    where: "数组元素",
  });
  const rE = mkDummyExpr("arrR");
  const rElem = freshGeneralVar(s, rE, "container_elem");
  addConstraint(s, {
    kind: "Join",
    res: rElem,
    members: [inferVar(freshIntVar(s, mkIntLit("1"))), inferVar(freshIntVar(s, mkIntLit("2")))],
    hasOuterWant: false,
    span: rE.span,
    where: "数组元素",
  });
  addConstraint(s, {
    kind: "PeerEq",
    lhs: inferArray("2", inferVar(lElem), lE.span),
    rhs: inferArray("2", inferVar(rElem), rE.span),
    lhsExpr: lE,
    rhsExpr: rE,
    span: mkSpan(),
  });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0345]);
});

test("r08 / s01：(if c { null } else { 1 }) == 1 → 精确 E0345 ×1（不叠报 E0312）", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const ifE = mkDummyExpr("if");
  const rhsE = mkIntLit("1");
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  addConstraint(s, {
    kind: "Join",
    res: vIf,
    members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1")))],
    shellForm: "if",
    hasOuterWant: false,
    span: ifE.span,
    where: "if 分支",
  });
  const vR = freshIntVar(s, rhsE);
  addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: inferVar(vR), lhsExpr: ifE, rhsExpr: rhsE, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0345]);
});

test("r09：(if c { null } else { 1 }) == o（o: i64?）→ 零诊断接受", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const ifE = mkDummyExpr("if");
  const oE = mkDummyExpr("o");
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  addConstraint(s, {
    kind: "Join",
    res: vIf,
    members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1")))],
    shellForm: "if",
    hasOuterWant: false,
    span: ifE.span,
    where: "if 分支",
  });
  addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: tyNullable(nameTy("i64", mkSpan())), lhsExpr: ifE, rhsExpr: oE, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vIf))), "i64?");
});

test("r10：(null ?? 1) == 1 → 零诊断接受（left 为纯字面量 null 复用 right）", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const nullE = mkNullLit();
  const oneL = mkIntLit("1");
  const oneR = mkIntLit("1");
  const coalE = mkDummyExpr("coal");

  const vNull = freshNullVar(s, nullE);
  const vOneL = freshIntVar(s, oneL);
  const vOneR = freshIntVar(s, oneR);
  const vCoal = freshGeneralVar(s, coalE, "shell_result");

  addConstraint(s, { kind: "Coalesce", res: vCoal, left: inferVar(vNull), right: inferVar(vOneL), leftExpr: nullE, rightExpr: oneL, span: coalE.span });
  addConstraint(s, { kind: "PeerEq", lhs: inferVar(vCoal), rhs: inferVar(vOneR), lhsExpr: coalE, rhsExpr: oneR, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vCoal))), "i64");
  assert.equal(showType(dc, zonk(s, inferVar(vNull))), "i64?");
});

test("无外层期望且 !literalOnly(left) 的 (if c { null } else { 1 }) ?? 2 → E0312 ×1", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const ifE = mkDummyExpr("if");
  const twoE = mkIntLit("2");
  const coalE = mkDummyExpr("coal");
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  const vCoal = freshGeneralVar(s, coalE, "shell_result");
  addConstraint(s, {
    kind: "Join",
    res: vIf,
    members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshIntVar(s, mkIntLit("1")))],
    shellForm: "if",
    hasOuterWant: false,
    span: ifE.span,
    where: "if 分支",
  });
  addConstraint(s, { kind: "Coalesce", res: vCoal, left: inferVar(vIf), right: inferVar(freshIntVar(s, twoE)), leftExpr: ifE, rightExpr: twoE, span: coalE.span });
  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0312]);
});

test("s02：(if c { null } else { null }) == 1 → 精确 E0345 ×2（不叠报 E0312）", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const ifE = mkDummyExpr("if");
  const rhsE = mkIntLit("1");
  const vIf = freshGeneralVar(s, ifE, "shell_result");
  addConstraint(s, {
    kind: "Join",
    res: vIf,
    members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshNullVar(s, mkNullLit()))],
    shellForm: "if",
    hasOuterWant: false,
    span: ifE.span,
    where: "if 分支",
  });
  addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: inferVar(freshIntVar(s, rhsE)), lhsExpr: ifE, rhsExpr: rhsE, span: mkSpan() });

  solveSession(s);
  assert.deepEqual(codesOf(dc), [E0345, E0345]);
});

test("s03（Q1 选 A）：(if c { (x:i64, 1) } else { (2.5, 3) }) → 精确 E0313 ×1（两序一致）", () => {
  for (const rev of [false, true]) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const ifE = mkDummyExpr("if");
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    const arm1 = inferTuple([nameTy("i64", mkSpan()), inferVar(freshIntVar(s, mkIntLit("1")))], mkSpan());
    const arm2 = inferTuple([inferVar(freshFloatVar(s, mkFloatLit("2.5"))), inferVar(freshIntVar(s, mkIntLit("3")))], mkSpan());
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: rev ? [arm2, arm1] : [arm1, arm2],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
});

test("s04（Q2 选 A）：(if c { null } else { x:i64 }) == 1 保持 E0345 ×2；对 o:i64? 为 ×1；无外层为 E0345+E0312", () => {
  // 情形 A：s04 == 1 → E0345 ×2
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const ifE = mkDummyExpr("if");
    const rhsE = mkIntLit("1");
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: [inferVar(freshNullVar(s, mkNullLit())), nameTy("i64", mkSpan())],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: inferVar(freshIntVar(s, rhsE)), lhsExpr: ifE, rhsExpr: rhsE, span: mkSpan() });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0345, E0345]);
  }
  // 情形 B：== o: i64? → E0345 ×1
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const ifE = mkDummyExpr("if");
    const oE = mkDummyExpr("o");
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: [inferVar(freshNullVar(s, mkNullLit())), nameTy("i64", mkSpan())],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    addConstraint(s, { kind: "PeerEq", lhs: inferVar(vIf), rhs: tyNullable(nameTy("i64", mkSpan())), lhsExpr: ifE, rhsExpr: oE, span: mkSpan() });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0345]);
  }
  // 情形 C：无外层约束 → E0345 + E0312
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const ifE = mkDummyExpr("if");
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: [inferVar(freshNullVar(s, mkNullLit())), nameTy("i64", mkSpan())],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc).sort(), [E0312, E0345]);
  }
});

test("D349（Q3 选 A）：?opt_float 遇 i64? 报 E0313（不叠报 E0312）；遇 f64? 零诊断接受", () => {
  // 进 i64? → E0313 ×1
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const ifE = mkDummyExpr("if");
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(freshFloatVar(s, mkFloatLit("1.5")))],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("i64", mkSpan())), act: inferVar(vIf), leaf: ifE, where: "val r" });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
  // 进 f64? → 零诊断接受，1.5 落 f64 + NullLift
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const fltE = mkFloatLit("1.5");
    const ifE = mkDummyExpr("if");
    const vFlt = freshFloatVar(s, fltE);
    const vIf = freshGeneralVar(s, ifE, "shell_result");
    recordExprSlot(s, fltE, inferVar(vFlt));
    recordExprSlot(s, ifE, inferVar(vIf));
    addConstraint(s, {
      kind: "Join",
      res: vIf,
      members: [inferVar(freshNullVar(s, mkNullLit())), inferVar(vFlt)],
      shellForm: "if",
      hasOuterWant: false,
      span: ifE.span,
      where: "if 分支",
    });
    addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("f64", mkSpan())), act: inferVar(vIf), leaf: ifE, where: "val r" });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(vIf))), "f64?");
    commitSession(s);
    assert.equal(showType(dc, fltE.ty!), "f64");
    assert.equal(fltE.coerce?.some((c) => c.kind === "NullLift"), true);
  }
});

// ============================================================================
// 5. FC-5 / D347（D122）、InstCall / InstCtor / D116 / E0518 / Shift
// ============================================================================

test("FC-5 / D347（Q1 选 A）：generic_param 遇 ?null / ?opt_int / ?opt_float 禁绑定，报 E0345（附 NULL_ARG_FIX）且不叠报 E0312", () => {
  for (const kind of ["null", "opt_int", "opt_float"] as const) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const callE = mkDummyExpr("id_call");
    const argE = mkNullLit();
    const tp = mkTp("T");
    const vT = freshGeneralVar(s, callE, "generic_param", { label: "id", tp, span: callE.span });
    const vRet = freshGeneralVar(s, callE, "call_ret");
    let argTy: InferTy;
    if (kind === "null") {
      argTy = inferVar(freshNullVar(s, argE));
    } else if (kind === "opt_int") {
      argTy = unifyJoin(s, inferVar(freshNullVar(s, argE)), inferVar(freshIntVar(s, mkIntLit("1"))), { span: mkSpan(), where: "opt" })!;
    } else {
      argTy = unifyJoin(s, inferVar(freshNullVar(s, argE)), inferVar(freshFloatVar(s, mkFloatLit("1.5"))), { span: mkSpan(), where: "opt" })!;
    }
    const tPat = nameTy("T", mkSpan());
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: {
        label: "id",
        span: callE.span,
        typeParams: [tp],
        paramPats: [tPat],
        retPat: tPat,
        paramVars: [vT],
        retVar: vRet,
        argExprs: [argE],
      },
      argTys: [argTy],
      expected: null,
    });
    // 同时模拟比较位 id(null) == 5（D347：不得自绑定或静默放行）
    addConstraint(s, {
      kind: "PeerEq",
      lhs: inferVar(vRet),
      rhs: inferVar(freshIntVar(s, mkIntLit("5"))),
      lhsExpr: callE,
      rhsExpr: mkIntLit("5"),
      span: mkSpan(),
    });
    solveSession(s);
    assert.ok(countCode(dc, E0345) >= 1, `${kind}: 必须报 E0345`);
    assert.equal(countCode(dc, E0312), 0, `${kind}: 绝不叠报 E0312`);
    assert.ok(dc.ledger.out.some((d) => d.code === E0345 && d.fixRecipe === NULL_ARG_FIX), `${kind}: 应带 NULL_ARG_FIX`);
  }
});

test("InstCall D116：去向为 i64? 时实参 i32 优先绑 T:=i32；无实参时剥 ? 后绑 T:=i64", () => {
  // 有实参 i32，去向 i64? → T := i32
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const callE = mkDummyExpr("id");
    const tp = mkTp("T");
    const vT = freshGeneralVar(s, callE, "generic_param", { label: "id", tp, span: callE.span });
    const vRet = freshGeneralVar(s, callE, "call_ret");
    const tPat = nameTy("T", mkSpan());
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: { label: "id", span: callE.span, typeParams: [tp], paramPats: [tPat], retPat: tPat, paramVars: [vT], retVar: vRet },
      argTys: [nameTy("i32", mkSpan())],
      expected: tyNullable(nameTy("i64", mkSpan())),
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(vT))), "i32");
  }
  // 无实参，去向 i64? → 剥 ? 后 T := i64
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const callE = mkDummyExpr("mk");
    const tp = mkTp("T");
    const vT = freshGeneralVar(s, callE, "generic_param", { label: "mk", tp, span: callE.span });
    const vRet = freshGeneralVar(s, callE, "call_ret");
    const tPat = nameTy("T", mkSpan());
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: { label: "mk", span: callE.span, typeParams: [tp], paramPats: [], retPat: tPat, paramVars: [vT], retVar: vRet },
      argTys: [],
      expected: tyNullable(nameTy("i64", mkSpan())),
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(vT))), "i64");
  }
});

test("InstCtor：Bag<i64> = Bag { items: Vec.new(), n: 1 } 单趟双向推导", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const ctorE = mkDummyExpr("bag");
  const vecNewE = mkDummyExpr("vec_new");
  const nE = mkIntLit("1");
  const tp = mkTp("T");
  const vT = freshGeneralVar(s, ctorE, "generic_param", { label: "Bag", tp, span: ctorE.span });
  const vRes = freshGeneralVar(s, ctorE, "call_ret");
  const vVecT = freshGeneralVar(s, vecNewE, "generic_param", { label: "Vec.new", tp: mkTp("E"), span: vecNewE.span });
  const vN = freshIntVar(s, nE);

  const bagBase = tyGeneric("Bag", []);
  const vecBase = tyGeneric("Vec", []);
  addConstraint(s, {
    kind: "InstCtor",
    ctor: ctorE,
    spec: {
      label: "Bag",
      span: ctorE.span,
      base: bagBase,
      typeParams: [tp],
      fieldPats: [
        ["items", tyGeneric("Vec", [nameTy("T", mkSpan())])],
        ["n", nameTy("T", mkSpan())],
      ],
      paramVars: [vT],
      resVar: vRes,
      fieldExprs: [["items", vecNewE], ["n", nE]],
    },
    fieldTys: [
      ["items", inferNominal(vecBase, [inferVar(vVecT)])],
      ["n", inferVar(vN)],
    ],
    expected: tyGeneric("Bag", [nameTy("i64", mkSpan())]),
  });

  solveSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, zonk(s, inferVar(vT))), "i64");
  assert.equal(showType(dc, zonk(s, inferVar(vVecT))), "i64");
  assert.equal(showType(dc, zonk(s, inferVar(vN))), "i64");
  assert.equal(showType(dc, zonk(s, inferVar(vRes))), "Bag<i64>");
});

test("FC-10 多候选关联函数：有期望选唯一 implId；非重叠歧义报 E0518；重叠不叠报", () => {
  const dc1 = makeDc();
  const emptyAliases = new Map();
  const patI32 = patOfType(tyGeneric("W", [nameTy("i32", mkSpan())]), new Set(), emptyAliases);
  const patU8 = patOfType(tyGeneric("W", [nameTy("u8", mkSpan())]), new Set(), emptyAliases);
  const patT = patOfType(tyGeneric("W", [nameTy("T", mkSpan())]), new Set(["T"]), emptyAliases);
  const candsDisjoint = [
    { implId: "impl_i32", retPat: tyGeneric("W", [nameTy("i32", mkSpan())]), targetPat: patI32, typeParams: [], paramPats: [] },
    { implId: "impl_u8", retPat: tyGeneric("W", [nameTy("u8", mkSpan())]), targetPat: patU8, typeParams: [], paramPats: [] },
  ];
  // 有期望 W<u8> → 选中 impl_u8，零诊断
  {
    const s = createSolveSession(dc1);
    const callE = mkDummyExpr("w_mk");
    const vRet = freshGeneralVar(s, callE, "call_ret");
    recordExprSlot(s, callE, inferVar(vRet));
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: { label: "W.mk", span: callE.span, typeParams: [], paramPats: [], retPat: null, paramVars: [], retVar: vRet, assocCandidates: candsDisjoint },
      argTys: [],
      expected: tyGeneric("W", [nameTy("u8", mkSpan())]),
    });
    solveSession(s);
    commitSession(s);
    assert.deepEqual(codesOf(dc1), []);
    assert.equal(callE.inst?.call?.implId, "impl_u8");
  }
  // 无期望且非重叠 → 报 E0518
  {
    const dc2 = makeDc();
    const s = createSolveSession(dc2);
    const callE = mkDummyExpr("w_mk");
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: { label: "W.mk", span: callE.span, typeParams: [], paramPats: [], retPat: null, paramVars: [], assocCandidates: candsDisjoint },
      argTys: [],
      expected: null,
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc2), [E0518]);
  }
  // 无期望但两两重叠（W<T> vs W<i32>）→ 不叠报 E0518
  {
    const dc3 = makeDc();
    const s = createSolveSession(dc3);
    const callE = mkDummyExpr("w_mk");
    addConstraint(s, {
      kind: "InstCall",
      call: callE,
      spec: {
        label: "W.mk",
        span: callE.span,
        typeParams: [],
        paramPats: [],
        retPat: null,
        paramVars: [],
        assocCandidates: [
          { implId: "impl_T", retPat: tyGeneric("W", [nameTy("T", mkSpan())]), targetPat: patT, typeParams: [mkTp("T")], paramPats: [] },
          { implId: "impl_i32", retPat: tyGeneric("W", [nameTy("i32", mkSpan())]), targetPat: patI32, typeParams: [], paramPats: [] },
        ],
      },
      argTys: [],
      expected: null,
    });
    solveSession(s);
    assert.deepEqual(codesOf(dc3), []);
  }
});

test("Shift 约束：期望下推 lhs、lhs 整数型下推 rhs 及移位量越界报 E0313", () => {
  // 1 << 7 进 u8 → 合法，lhs/rhs 均定型 u8
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const vL = freshIntVar(s, mkIntLit("1"));
    const vR = freshIntVar(s, mkIntLit("7"));
    const vRes = freshGeneralVar(s, mkDummyExpr("shl"), "shell_result");
    addConstraint(s, { kind: "Shift", res: vRes, lhs: inferVar(vL), rhs: inferVar(vR), optWant: nameTy("u8", mkSpan()), span: mkSpan() });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(vL))), "u8");
    assert.equal(showType(dc, zonk(s, inferVar(vR))), "u8");
  }
  // 1 << 8 进 u8 → 移位量越界报 E0313
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const vL = freshIntVar(s, mkIntLit("1"));
    const vR = freshIntVar(s, mkIntLit("8"));
    const vRes = freshGeneralVar(s, mkDummyExpr("shl"), "shell_result");
    addConstraint(s, { kind: "Shift", res: vRes, lhs: inferVar(vL), rhs: inferVar(vR), optWant: nameTy("u8", mkSpan()), span: mkSpan() });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
  }
});

// ============================================================================
// 6. TypeSetLit（D86 / D308）
// ============================================================================

test("TypeSetLit（D308）：全候选通过绑定为类型集形参 T（非 i64）；超范围/浮点进整型点名候选报 E0313", () => {
  const mkCand = (names: readonly string[]): CandSet =>
    new Map(names.map((n) => [n, nameTy(n, mkSpan())]));

  const setTypeSetParam = (dc: DeclCheckCtx, name: string, cands: CandSet): void => {
    const tps = new Map(dc.state.ctx.typeParams);
    tps.set(name, new Set());
    const sets = new Map(dc.state.ctx.typeParamSets);
    sets.set(name, cands);
    dc.state.ctx = { ...dc.state.ctx, typeParams: tps, typeParamSets: sets };
  };

  // 全候选（i64 | u8 | f64）接受 1 → 绑为 T（非 i64）
  {
    const dc = makeDc();
    const cands = mkCand(["i64", "u8", "f64"]);
    setTypeSetParam(dc, "T", cands);
    const s = createSolveSession(dc);
    const lit = mkIntLit("1");
    const v = freshIntVar(s, lit);
    recordExprSlot(s, lit, inferVar(v));
    addConstraint(s, { kind: "TypeSetLit", tpName: "T", candSet: cands, litVar: v, span: lit.span });
    solveSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(showType(dc, zonk(s, inferVar(v))), "T");
    commitSession(s);
    assert.equal(showType(dc, lit.ty!), "T");
  }
  // 300 遇 <T: i64 | u8> → 报 E0313 并点名 u8
  {
    const dc = makeDc();
    const cands = mkCand(["i64", "u8"]);
    setTypeSetParam(dc, "T", cands);
    const s = createSolveSession(dc);
    const lit = mkIntLit("300");
    const v = freshIntVar(s, lit);
    addConstraint(s, { kind: "TypeSetLit", tpName: "T", candSet: cands, litVar: v, span: lit.span });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
    assert.ok(dc.ledger.out[0]!.message.includes("u8"));
  }
  // 1.5 遇 <T: i64 | f64> → 报 E0313 并点名 i64
  {
    const dc = makeDc();
    const cands = mkCand(["i64", "f64"]);
    setTypeSetParam(dc, "T", cands);
    const s = createSolveSession(dc);
    const lit = mkFloatLit("1.5");
    const v = freshFloatVar(s, lit);
    addConstraint(s, { kind: "TypeSetLit", tpName: "T", candSet: cands, litVar: v, span: lit.span });
    solveSession(s);
    assert.deepEqual(codesOf(dc), [E0313]);
    assert.ok(dc.ledger.out[0]!.message.includes("i64"));
  }
});

// ============================================================================
// 7. FC-1 / FC-2 / FC-12 失败关闭断言
// ============================================================================

test("FC-1：assertNoInferVar 与严格 zonk 拦截任何 InferVar 泄露入 Core AST", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const v = freshIntVar(s, mkIntLit("1"));
  assert.throws(() => assertNoInferVar(inferVar(v)), /InferVar/);
  assert.throws(() => assertNoInferVar(inferTuple([nameTy("i64", mkSpan()), inferVar(v)], mkSpan())), /InferVar/);
  assert.throws(() => assertNoInferVar({ kind: "TypeTuple", items: [inferVar(v)], span: mkSpan() }), /InferVar/);
  assert.throws(() => zonk(s, inferVar(v)), /InferVar/);
  // 合法 TypeExpr 零异常
  assert.doesNotThrow(() => assertNoInferVar(tyTuple([nameTy("i64", mkSpan()), tyArray("2", nameTy("u8", mkSpan()))])));
});

test("FC-2 / FC-12：commitSession 单节点冲突拦截且探阶段经 effect() 零写入", () => {
  // 探阶段屏蔽写入（FC-12）
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkIntLit("42");
    const v = freshIntVar(s, e);
    recordExprSlot(s, e, inferVar(v));
    solveSession(s);
    probeBegin();
    try {
      commitSession(s);
    } finally {
      probeEnd();
    }
    assert.equal(e.ty, undefined, "探阶段不得写入 AST 节点 ty");
  }
  // 正常提交写入，同节点写入不同规范化类型抛内部错误（FC-2）
  {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const e = mkIntLit("42");
    recordExprSlot(s, e, nameTy("i64", mkSpan()));
    commitSession(s);
    assert.equal(showType(dc, e.ty!), "i64");

    const s2 = createSolveSession(dc);
    recordExprSlot(s2, e, nameTy("u8", mkSpan()));
    assert.throws(() => commitSession(s2), /冲突/);
  }
});

// ============================================================================
// 8. solver_diff 核心比对与白名单（含 M1-4 注入 ty 差异检测）
// ============================================================================

test("solver_diff compareSnaps：零差异返回 null，注入 ty 差异精准检出且支持白名单", () => {
  const base = {
    id: "spec_corpus/E0313/demo.jn",
    set: "spec_corpus" as const,
    diags: ["demo.jn:1:10 E0313_LITERAL_OUT_OF_RANGE"],
    nodes: [{ p: "f0.items[0].body.stmts[0].value", k: "LiteralExpr", ty: { kind: "TypeName", path: ["i64"], segArgs: [[]] } }],
  };
  const same = structuredClone(base);
  assert.equal(compareSnaps(base, same, []), null);

  // M1-4：注入一处 ty 差异（i64 -> f64）须被精准检出且未进白名单
  const mutatedTy = {
    ...base,
    nodes: [{ p: "f0.items[0].body.stmts[0].value", k: "LiteralExpr", ty: { kind: "TypeName", path: ["f64"], segArgs: [[]] } }],
  };
  const d1 = compareSnaps(base, mutatedTy, []);
  assert.ok(d1 !== null && d1.whitelisted === false && d1.nodeDiff !== null && d1.diagDiff === null);

  // 注入诊断条数差异须被精准检出
  const mutatedDiag = { ...base, diags: [...base.diags, "demo.jn:1:10 E0345_TYPE_MISMATCH"] };
  const d2 = compareSnaps(base, mutatedDiag, []);
  assert.ok(d2 !== null && d2.whitelisted === false && d2.diagDiff !== null);

  // 命中白名单后标记 whitelisted = true
  const d3 = compareSnaps(base, mutatedTy, [{ match: "E0313/demo.jn", kind: "node", reason: "预期修正" }]);
  assert.ok(d3 !== null && d3.whitelisted === true);
});

// ============================================================================
// 9. 多数值叶子等价类顺序无关与 InferNullable 解耦（覆盖 H01/H02/H09/H12/H13）
// ============================================================================

function permsOf<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [xs.slice()];
  const out: T[][] = [];
  xs.forEach((x, i) => {
    for (const p of permsOf([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...p]);
  });
  return out;
}

test("H01：[1, 2, null] 六种合流顺序进 i64? → 零诊断，全部整数叶子均 i64+NullLift、null 为 i64?", () => {
  type Spec = { tag: "i" | "n"; val: string };
  const items: Spec[] = [{ tag: "i", val: "1" }, { tag: "i", val: "2" }, { tag: "n", val: "" }];
  for (const order of permsOf(items)) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const sh = mkDummyExpr("match");
    const leaves: { tag: string; expr: Expr }[] = [];
    const members: InferTy[] = [];
    for (const it of order) {
      const e = it.tag === "i" ? mkIntLit(it.val) : mkNullLit();
      const v = it.tag === "i" ? freshIntVar(s, e) : freshNullVar(s, e);
      recordExprSlot(s, e, inferVar(v));
      leaves.push({ tag: `${it.tag}${it.val}`, expr: e });
      members.push(inferVar(v));
    }
    const vRes = freshGeneralVar(s, sh, "shell_result");
    recordExprSlot(s, sh, inferVar(vRes));
    addConstraint(s, { kind: "Join", res: vRes, members, shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
    addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("i64", mkSpan())), act: inferVar(vRes), leaf: sh, where: "val 标注" });
    solveSession(s);
    commitSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(leafAnnOf(dc, leaves), "i1:i64/NullLift,i2:i64/NullLift,n:i64?/-");
  }
});

test("H02：[1, 2.5, null] 六种合流顺序进 f64? → 零诊断，全部数值叶子均 f64+NullLift", () => {
  type Spec = { tag: "i" | "f" | "n"; val: string };
  const items: Spec[] = [{ tag: "i", val: "1" }, { tag: "f", val: "2.5" }, { tag: "n", val: "" }];
  for (const order of permsOf(items)) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const sh = mkDummyExpr("match");
    const leaves: { tag: string; expr: Expr }[] = [];
    const members: InferTy[] = [];
    for (const it of order) {
      const e = it.tag === "i" ? mkIntLit(it.val) : it.tag === "f" ? mkFloatLit(it.val) : mkNullLit();
      const v = it.tag === "i" ? freshIntVar(s, e) : it.tag === "f" ? freshFloatVar(s, e) : freshNullVar(s, e);
      recordExprSlot(s, e, inferVar(v));
      leaves.push({ tag: `${it.tag}${it.val}`, expr: e });
      members.push(inferVar(v));
    }
    const vRes = freshGeneralVar(s, sh, "shell_result");
    recordExprSlot(s, sh, inferVar(vRes));
    addConstraint(s, { kind: "Join", res: vRes, members, shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
    addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("f64", mkSpan())), act: inferVar(vRes), leaf: sh, where: "val 标注" });
    solveSession(s);
    commitSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(leafAnnOf(dc, leaves), "f2.5:f64/NullLift,i1:f64/NullLift,n:f64?/-");
  }
});

test("无 null 多数值叶子 [1, 2] 两序进 i64? → 两叶子均 i64+NullLift", () => {
  for (const order of [["1", "2"], ["2", "1"]] as const) {
    const dc = makeDc();
    const s = createSolveSession(dc);
    const sh = mkDummyExpr("if");
    const e1 = mkIntLit(order[0]);
    const e2 = mkIntLit(order[1]);
    const v1 = freshIntVar(s, e1);
    const v2 = freshIntVar(s, e2);
    recordExprSlot(s, e1, inferVar(v1));
    recordExprSlot(s, e2, inferVar(v2));
    const vRes = freshGeneralVar(s, sh, "shell_result");
    recordExprSlot(s, sh, inferVar(vRes));
    addConstraint(s, { kind: "Join", res: vRes, members: [inferVar(v1), inferVar(v2)], shellForm: "if", hasOuterWant: false, span: sh.span, where: "if 分支" });
    addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("i64", mkSpan())), act: inferVar(vRes), leaf: sh, where: "val 标注" });
    solveSession(s);
    commitSession(s);
    assert.deepEqual(codesOf(dc), []);
    assert.equal(leafAnnOf(dc, [{ tag: `i${order[0]}`, expr: e1 }, { tag: `i${order[1]}`, expr: e2 }]), "i1:i64/NullLift,i2:i64/NullLift");
  }
});

test("H09：嵌套壳 if c { if d { 1 } else { 2 } } else { null } 进 i64? → 1、2 均 i64+NullLift", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const n = mkNullLit();
  const one = mkIntLit("1");
  const two = mkIntLit("2");
  const vn = freshNullVar(s, n);
  const v1 = freshIntVar(s, one);
  const v2 = freshIntVar(s, two);
  recordExprSlot(s, n, inferVar(vn));
  recordExprSlot(s, one, inferVar(v1));
  recordExprSlot(s, two, inferVar(v2));
  const inner = mkDummyExpr("inner");
  const outer = mkDummyExpr("outer");
  const vi = freshGeneralVar(s, inner, "shell_result");
  const vo = freshGeneralVar(s, outer, "shell_result");
  addConstraint(s, { kind: "Join", res: vi, members: [inferVar(v1), inferVar(v2)], shellForm: "if", hasOuterWant: false, span: inner.span, where: "内层 if" });
  addConstraint(s, { kind: "Join", res: vo, members: [inferVar(vi), inferVar(vn)], shellForm: "if", hasOuterWant: false, span: outer.span, where: "外层 if" });
  addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("i64", mkSpan())), act: inferVar(vo), leaf: outer, where: "val 标注" });
  solveSession(s);
  commitSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(leafAnnOf(dc, [{ tag: "i1", expr: one }, { tag: "i2", expr: two }, { tag: "n", expr: n }]), "i1:i64/NullLift,i2:i64/NullLift,n:i64?/-");
});

test("H12：match { null, 1, 2.5 } 合流后经 Equal(InferNullable(?T)) 再进 f64? → 零诊断、不成环，两数值叶子均 f64+NullLift", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const n = mkNullLit();
  const one = mkIntLit("1");
  const flt = mkFloatLit("2.5");
  const sh = mkDummyExpr("match");
  const g = mkDummyExpr("g");
  const vn = freshNullVar(s, n);
  const v1 = freshIntVar(s, one);
  const vf = freshFloatVar(s, flt);
  recordExprSlot(s, n, inferVar(vn));
  recordExprSlot(s, one, inferVar(v1));
  recordExprSlot(s, flt, inferVar(vf));
  const vs = freshGeneralVar(s, sh, "shell_result");
  const vg = freshGeneralVar(s, g, "shell_result");
  addConstraint(s, { kind: "Join", res: vs, members: [inferVar(vn), inferVar(v1), inferVar(vf)], shellForm: "match", hasOuterWant: false, span: sh.span, where: "match 分支" });
  addConstraint(s, { kind: "Equal", a: inferVar(vs), b: inferNullable(inferVar(vg), g.span), span: g.span, where: "结构等同" });
  addConstraint(s, { kind: "Compat", want: tyNullable(nameTy("f64", mkSpan())), act: inferVar(vs), leaf: sh, where: "val 标注" });
  solveSession(s);
  commitSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(leafAnnOf(dc, [{ tag: "i1", expr: one }, { tag: "f2.5", expr: flt }, { tag: "n", expr: n }]), "f2.5:f64/NullLift,i1:f64/NullLift,n:f64?/-");
});

test("H13：?opt_int 与 InferNullable(?int) 合流（无外部期望）→ 零诊断、不成环，外壳 i64?，内层 1 得 i64+NullLift", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const n = mkNullLit();
  const one = mkIntLit("1");
  const two = mkIntLit("2");
  const sh = mkDummyExpr("if");
  const outer = mkDummyExpr("match");
  const vn = freshNullVar(s, n);
  const v1 = freshIntVar(s, one);
  const v2 = freshIntVar(s, two);
  recordExprSlot(s, n, inferVar(vn));
  recordExprSlot(s, one, inferVar(v1));
  recordExprSlot(s, two, inferVar(v2));
  const vs = freshGeneralVar(s, sh, "shell_result");
  const vo = freshGeneralVar(s, outer, "shell_result");
  recordExprSlot(s, outer, inferVar(vo));
  addConstraint(s, { kind: "Join", res: vs, members: [inferVar(vn), inferVar(v1)], shellForm: "if", hasOuterWant: false, span: sh.span, where: "if 分支" });
  addConstraint(s, { kind: "Join", res: vo, members: [inferVar(vs), inferNullable(inferVar(v2), two.span)], shellForm: "match", hasOuterWant: false, span: outer.span, where: "match 分支" });
  solveSession(s);
  commitSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, outer.ty!), "i64?");
  assert.equal(leafAnnOf(dc, [{ tag: "i1", expr: one }, { tag: "i2", expr: two }, { tag: "n", expr: n }]), "i1:i64/NullLift,i2:i64/-,n:i64?/-");
});

test("C-2 确认项 3：同一叶子同时有 ToDyn（pendingCoerces）与 InferNullable/NullLift（slot）→ 合并单次写入、无覆写、FC-2 不误报", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const n = mkNullLit();
  const one = mkIntLit("1");
  const two = mkIntLit("2");
  const sh = mkDummyExpr("if");
  const outer = mkDummyExpr("match");

  let coerceWrites = 0;
  let storedCoerce: unknown;
  Object.defineProperty(one, "coerce", {
    configurable: true,
    enumerable: true,
    get() { return storedCoerce; },
    set(v: unknown) { coerceWrites += 1; storedCoerce = v; },
  });

  const vn = freshNullVar(s, n);
  const v1 = freshIntVar(s, one);
  const v2 = freshIntVar(s, two);
  recordExprSlot(s, n, inferVar(vn));
  recordExprSlot(s, one, inferVar(v1));
  recordExprSlot(s, two, inferVar(v2));
  const vs = freshGeneralVar(s, sh, "shell_result");
  const vo = freshGeneralVar(s, outer, "shell_result");
  recordExprSlot(s, outer, inferVar(vo));
  addConstraint(s, { kind: "Join", res: vs, members: [inferVar(vn), inferVar(v1)], shellForm: "if", hasOuterWant: false, span: sh.span, where: "if 分支" });
  addConstraint(s, { kind: "Join", res: vo, members: [inferVar(vs), inferNullable(inferVar(v2), two.span)], shellForm: "match", hasOuterWant: false, span: outer.span, where: "match 分支" });
  // 模拟同一叶子在 pendingCoerces 挂有叶子级 ToDyn 转换，同时经 InferNullable 需补挂 NullLift
  const showName = nameTy("Show", mkSpan()) as TypeName;
  const dynTy = { kind: "TypeDyn", target: showName, mode: null, span: mkSpan() } as unknown as TypeExpr;
  s.pendingCoerces.push({
    expr: one,
    coerce: [{ kind: "ToDyn", trait: showName, mut: false, eraseTy: nameTy("i64", mkSpan()), to: dynTy }],
  });

  solveSession(s);
  commitSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(coerceWrites, 1, "同一叶子 coerce 只能写入一次，不得先后二次覆写");
  assert.deepEqual(
    (one.coerce ?? []).map((c) => c.kind),
    ["ToDyn", "NullLift"],
    "合并写入须同时保留 ToDyn 与 NullLift，不得丢弃前者或被后者覆盖",
  );
});

// ---------------------------------------------------------------------------
// 41) C-2 二轮返工：Shift 数值期望下推（含浮点期望 f64/f32 不可静默丢弃）与结果/左操作数同型
// ---------------------------------------------------------------------------

test("C-2 二轮返工：Shift 遇浮点期望 f64 下推至左操作数并同步定型 res，不静默回落 i64", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const one = mkIntLit("1");
  const amt = mkIntLit("1");
  const sh = mkDummyExpr("sh_f64");
  const v1 = freshIntVar(s, one);
  const vAmt = freshIntVar(s, amt);
  const vRes = freshGeneralVar(s, sh, "container_elem");
  recordExprSlot(s, one, inferVar(v1));
  recordExprSlot(s, sh, inferVar(vRes));
  addConstraint(s, { kind: "Shift", res: vRes, lhs: inferVar(v1), rhs: inferVar(vAmt), optWant: nameTy("f64", mkSpan()), span: mkSpan() });
  solveSession(s);
  commitSession(s);
  assert.deepEqual(codesOf(dc), []);
  assert.equal(showType(dc, one.ty!), "f64", "浮点期望须下推至移位左操作数，以便 check.ts 按 R03 §1.2 报 E0339");
  assert.equal(showType(dc, sh.ty!), "f64", "移位结果类型须与左操作数一致");

  const dc2 = makeDc();
  const s2 = createSolveSession(dc2);
  const a1 = mkIntLit("1");
  const a2 = mkIntLit("3");
  const sh2 = mkDummyExpr("sh_u8");
  const va1 = freshIntVar(s2, a1);
  const va2 = freshIntVar(s2, a2);
  const vr2 = freshGeneralVar(s2, sh2, "container_elem");
  recordExprSlot(s2, a1, inferVar(va1));
  recordExprSlot(s2, sh2, inferVar(vr2));
  addConstraint(s2, { kind: "Shift", res: vr2, lhs: inferVar(va1), rhs: inferVar(va2), optWant: nameTy("u8", mkSpan()), span: mkSpan() });
  solveSession(s2);
  commitSession(s2);
  assert.deepEqual(codesOf(dc2), []);
  assert.equal(showType(dc2, a1.ty!), "u8");
  assert.equal(showType(dc2, sh2.ty!), "u8");
});

// ---------------------------------------------------------------------------
// 42) 切片 C-3 端到端 AST 断言与 jrt 实跑：D308（TypeSetLit -> e.ty = T）
// ---------------------------------------------------------------------------

test("C-3 D308：类型集泛型体内字面量 e.ty 精确落为 TypeName(T)（含 x+1 / x==1 / x.total_cmp(1) / -1 / [1,x] / if）且 jrt 实跑通过", () => {
  const src = [
    "type SF = i64 | f64",
    "fn generic_numeric<T: Numeric>(x: T) -> T {",
    "  val y: T = x + 1",
    "  if x == 1 { return y }",
    "  if x < 2 { return y }",
    "  return x",
    "}",
    "fn generic_float<T: Float>(x: T) -> T {",
    "  val y: T = x + 1",
    "  if x == 1 { return y }",
    "  assert(x.total_cmp(1) == Ordering.Greater)",
    "  return y",
    "}",
    "fn generic_sf<T: SF>(x: T, c: bool) -> T {",
    "  val neg: T = -1",
    "  val arr: [2]T = [1, x]",
    "  val sh: T = if c { 1 } else { x }",
    "  return arr[0] + sh + neg",
    "}",
    "fn run_d308() -> i64 {",
    "  assert(generic_numeric(1) == 2)",
    "  assert(generic_numeric(1.as<u8>()) == 2)",
    "  assert(generic_numeric(1.0) == 2.0)",
    "  assert(generic_float(2.5.as<f32>()) == 3.5)",
    "  assert(generic_float(2.5) == 3.5)",
    "  assert(generic_sf(2.5, false) == 2.5)",
    "  assert(generic_sf(2.5, true) == 1.0)",
    "  assert(generic_sf(5, false) == 5)",
    "  assert(generic_sf(5, true) == 1)",
    "  return 42",
    "}",
    "",
  ].join("\n");
  const parsed = parseSource(src, "d308_ast_test.jn");
  assert.equal(parsed.parseErrors.length, 0, parsed.parseErrors.join("\n"));
  const ast = parsed.inputs[0]!.ast;
  const rep = checkModuleReport(ast);
  assert.deepEqual(rep.diagnostics.map((d) => `${d.code}:${d.message}`), [], "D308 端到端检查应零诊断");

  const core = coreOf(ast);
  const targetFns = new Set(["generic_numeric", "generic_float", "generic_sf"]);
  const litTys: { fn: string; raw: string; ty: string }[] = [];
  const walk = (fnName: string, node: unknown): void => {
    if (node === null || node === undefined || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const x of node) walk(fnName, x); return; }
    const o = node as Record<string, unknown>;
    if (o.kind === "TypeArray" || o.kind === "IndexExpr") {
      if (o.kind === "IndexExpr") walk(fnName, o.target);
      return;
    }
    if (o.kind === "LiteralExpr" && (o.litKind === "int" || o.litKind === "float")) {
      const ty = o.ty as TypeExpr | undefined;
      const tyStr = ty?.kind === "TypeName" ? ty.path.join(".") : String(ty?.kind);
      litTys.push({ fn: fnName, raw: String(o.value), ty: tyStr });
    }
    for (const [k, v] of Object.entries(o)) {
      if (!NON_CHILD_KEYS.has(k)) walk(fnName, v);
    }
  };
  for (const item of core.items) {
    if (item.kind === "FnDecl" && targetFns.has(item.name) && item.body !== null) {
      walk(item.name, item.body);
    }
  }
  assert.equal(litTys.length, 9, `应采集到 9 个受 T 约束的数值字面量，实得 ${JSON.stringify(litTys)}`);
  for (const entry of litTys) {
    assert.equal(entry.ty, "T", `D308 断言失败：${entry.fn} 中的字面量 ${entry.raw} 的 e.ty 应为 T，实得 ${entry.ty}`);
  }

  const ld = load(parsed.inputs);
  const out = runOne(ld, "run_d308", () => ld.fns.run_d308!());
  assert.equal(out.kind, "pass", `D308 jrt 实跑失败：${JSON.stringify(out)}`);
});

test("C-3 D347 端到端：比较位泛型 null 实参（f1/f2/f3）各报 E0345 且零叠报 E0312", () => {
  const cases = [
    "fn id<T>(x: T) -> T { return x }\nfn f() -> i64 { val b: bool = id(null) == null\n return 0 }\n",
    "fn id<T>(x: T) -> T { return x }\nfn f() -> i64 { val b: bool = id(null) == 5\n return 0 }\n",
    "fn id<T>(x: T) -> T { return x }\nfn f(o: i64?) -> i64 { val b: bool = id(null) == o\n return 0 }\n",
  ];
  for (let i = 0; i < cases.length; i++) {
    const parsed = parseSource(cases[i]!, `d347_f${i + 1}.jn`);
    assert.equal(parsed.parseErrors.length, 0);
    const rep = checkModuleReport(parsed.inputs[0]!.ast);
    const codes = rep.diagnostics.map((d) => d.code);
    assert.ok(codes.includes(E0345), `f${i + 1} 应报 E0345，实得 ${codes.join(",")}`);
    assert.equal(codes.includes(E0312), false, `f${i + 1} 不应叠报 E0312，实得 ${codes.join(",")}`);
  }
});

test("C-3 返工：同名形参 D347（c12/c13/c14/c15/c16）与 FC-4 顺序对称（null == id(null) 精确 1 条 E0345）", () => {
  const rejectCases: { name: string; src: string; exactCount?: number }[] = [
    { name: "c12", src: "fn wrap<T>(x: T?) -> T? { return x }\nfn g<T>(a: T) -> bool { return wrap(null) == null }\n", exactCount: 1 },
    { name: "c13", src: "fn wrap<T>(x: T?) -> T? { return x }\nfn g<K>(a: K) -> bool { return wrap(null) == null }\n", exactCount: 1 },
    { name: "c14", src: "fn wrap<T>(x: T?) -> T? { return x }\nfn g<T>(a: T) -> bool { return wrap(null) == wrap(null) }\n", exactCount: 2 },
    { name: "c15", src: "fn wrap<T>(x: T?) -> T? { return x }\nfn g<K>(a: K) -> bool { return wrap(null) == wrap(null) }\n", exactCount: 2 },
    { name: "c16_f1", src: "fn id<T>(x: T) -> T { return x }\nfn f1<T>(a: T) -> i64 { val b: bool = id(null) == null\n return 0 }\n", exactCount: 1 },
    { name: "c16_f2", src: "fn id<T>(x: T) -> T { return x }\nfn f2<T>(a: T) -> i64 { val b: bool = id(null) == 5\n return 0 }\n", exactCount: 1 },
    { name: "c16_f3", src: "fn id<T>(x: T) -> T { return x }\nfn f3<T>(a: T, o: i64?) -> i64 { val b: bool = id(null) == o\n return 0 }\n", exactCount: 1 },
    { name: "c01_f1", src: "fn id<T>(x: T) -> T { return x }\nfn f1() -> i64 { val b: bool = null == id(null)\n return 0 }\n", exactCount: 1 },
    { name: "c01_f2", src: "fn id<T>(x: T) -> T { return x }\nfn f2() -> i64 { val b: bool = 5 != id(null)\n return 0 }\n", exactCount: 1 },
  ];
  for (const tc of rejectCases) {
    const parsed = parseSource(tc.src, `${tc.name}.jn`);
    assert.equal(parsed.parseErrors.length, 0, `${tc.name} parse error`);
    const rep = checkModuleReport(parsed.inputs[0]!.ast);
    const codes = rep.diagnostics.map((d) => d.code);
    assert.ok(codes.length > 0 && codes.every((c) => c === E0345), `${tc.name} 应只报 E0345，实得 ${codes.join(",")}`);
    if (tc.exactCount !== undefined) {
      assert.equal(codes.length, tc.exactCount, `${tc.name} 应精确报 ${tc.exactCount} 条 E0345，实得 ${codes.length}: ${rep.diagnostics.map((d) => d.message).join(" | ")}`);
    }
  }
  const okCases = [
    `fn id<T>(x: T) -> T { return x }\nfn run() -> i64 {\n  val o: i64? = null\n  assert(id<i64?>(null) == null)\n  assert(id(o) == null)\n  assert(id(5) == 5)\n  val p: i64? = 7\n  assert(id(p) != null)\n  return 0\n}\n`,
    `enum Opt<T> { S(T), N }\nfn run() -> i64 {\n  assert(Opt.S(1) == Opt.S(1))\n  assert(Opt.S(1) != Opt.S(2))\n  return 0\n}\n`,
    `fn id<T>(x: T) -> T { return x }\nfn run() -> i64 {\n  assert(id(1) == id(1))\n  assert(id(1) == 1)\n  assert(1 == id(1))\n  return 0\n}\n`,
  ];
  for (let i = 0; i < okCases.length; i++) {
    const parsed = parseSource(okCases[i]!, `c_ok_${i}.jn`);
    assert.equal(parsed.parseErrors.length, 0);
    const rep = checkModuleReport(parsed.inputs[0]!.ast);
    assert.deepEqual(rep.diagnostics.map((d) => d.code), [], `okCase ${i} 应零诊断`);
  }
});

// ---------------------------------------------------------------------------
// 45–46) 切片 C-4 D139 显式工作栈深度单测（锁 M4-1、M4-2 与去 d > 24 截断）
// ---------------------------------------------------------------------------

function checkDeclOnly(src: string, filename: string): { diags: string[]; core: CoreFile } {
  resetCompilerState();
  const lx = lex(src, filename);
  assert.equal(lx.diagnostics.length, 0, `${filename} lex errors: ${lx.diagnostics.map((e) => e.message).join("; ")}`);
  const pr = parseTokens(lx.tokens, filename);
  assert.equal(pr.diagnostics.length, 0, `${filename} parse errors: ${pr.diagnostics.map((e) => e.message).join("; ")}`);
  const core = coreOf(pr.file);
  const diags = checkDeclRules(core, []);
  return { diags: diags.map((d) => `${d.code}:${d.message}`), core };
}

test("C-4 D139（M4-1 锁）：左深加法链 2000 项、纯字面量加法链 120 项与逻辑链 1500 项在 decl_check 不爆栈且零诊断", () => {
  const add2000 = `fn f(a: i64) -> i64 { return ${Array(2000).fill("a").join(" + ")} }\nfn main() -> i64 { return 0 }\n`;
  const r1 = checkDeclOnly(add2000, "d139_add2000.jn");
  assert.deepEqual(r1.diags, [], "2000 项左深加法链应零诊断且不爆栈");

  const lit120 = `fn f() -> i64 { return ${Array(120).fill("1").join(" + ")} }\nfn main() -> i64 { return 0 }\n`;
  const r2 = checkDeclOnly(lit120, "d139_lit120.jn");
  assert.deepEqual(r2.diags, [], "120 项纯字面量左深加法链不得因 d > 24 截断误报 E0348");

  const and1500 = `fn f(b: bool) -> bool { return ${Array(1500).fill("b").join(" && ")} }\nfn main() -> i64 { return 0 }\n`;
  const r3 = checkDeclOnly(and1500, "d139_and1500.jn");
  assert.deepEqual(r3.diags, [], "1500 项左深逻辑链应零诊断且不爆栈");
});

test("C-4 D139（M4-2 锁）：深层方法链 1000 层、字段链 2000 层与可空/传播链 1200 层在 decl_check 不爆栈且零诊断", () => {
  const meth1000 =
    `struct S { x: i64 }\nimpl S { fn inc(self) -> S { return S { x: self.x + 1 } } }\n` +
    `fn f(s: S) -> S { return s${".inc()".repeat(1000)} }\nfn main() -> i64 { return 0 }\n`;
  const r1 = checkDeclOnly(meth1000, "d139_meth1000.jn");
  assert.deepEqual(r1.diags, [], "1000 层方法链应零诊断且不爆栈");

  const field2000 =
    `struct N { next: N }\nfn f(n: N) -> N { return n${".next".repeat(2000)} }\nfn main() -> i64 { return 0 }\n`;
  const r2 = checkDeclOnly(field2000, "d139_field2000.jn");
  assert.deepEqual(r2.diags, [], "2000 层字段链应零诊断且不爆栈");

  const opt1200 =
    `struct N { next: N?, v: i64 }\nfn f(n: N?) -> i64? { return n${"?.next".repeat(1200)}?.v }\nfn main() -> i64 { return 0 }\n`;
  const r3 = checkDeclOnly(opt1200, "d139_opt1200.jn");
  assert.deepEqual(r3.diags, [], "1200 层可空链（含 settleOptChains 遍历）应零诊断且不爆栈");

  const resOpt1200 =
    `error E { Fail }\nstruct R { next: R, v: i64 }\nimpl R { fn get(self) -> R ! E { return self } }\n` +
    `fn f(r: R) -> i64 ! E { return r${".get()?.next".repeat(800)}.v }\nfn main() -> i64 { return 0 }\n`;
  const r4 = checkDeclOnly(resOpt1200, "d139_res_opt800.jn");
  assert.deepEqual(r4.diags, [], "800 层 T ! E 传播可空链（settleOptChains 改写）应零诊断且不爆栈");

  // 直接锁死 settleOptChains 显式栈（12000 层深链，切回递归 visit 必爆 RangeError，对应撤回刀 M4-2）
  const baseOpt = coreOf(
    parseTokens(lex("struct N { next: N?, v: i64 }\nfn f(n: N?) -> i64? { return n?.v }\n", "d139_settle_12k.jn").tokens, "d139_settle_12k.jn").file,
  );
  const dcOpt = createDeclCheckCtx(baseOpt, [], [], new Map());
  const fnOpt = baseOpt.items[1] as Extract<(typeof baseOpt.items)[number], { kind: "FnDecl" }>;
  const retOpt = fnOpt.body!.stmts[0] as Extract<NonNullable<typeof fnOpt.body>["stmts"][number], { kind: "ReturnStmt" }>;
  const outerOpt = retOpt.value as Extract<Expr, { kind: "OptChainExpr" }>;
  let curOpt: Expr = outerOpt.target;
  for (let i = 0; i < 12000; i++) {
    curOpt = { kind: "OptChainExpr", target: curOpt, name: "next", span: curOpt.span } as Expr;
  }
  (outerOpt as { target: Expr }).target = curOpt;
  const optEnv = new Map<string, TypeExpr>([["n", fnOpt.params[0]!.type!]]);
  inSettleExtent(dcOpt, () => settleOptChains(dcOpt, outerOpt, optEnv));
});

// ---------------------------------------------------------------------------
// 47–51) Ref-4a（D393）：线性化等价类合并、FC-R4A-1 / FC-R4A-2 / FC-R4A-4 / FC-R4A-5 锁与五维 N=900 深链等价
// ---------------------------------------------------------------------------

test("Ref-4a D393（P1）：VarIdList 300 项等价类合并保持左到右去重序与精确 E0313 诊断位置", () => {
  const dc = makeDc();
  const s = createSolveSession(dc);
  const leaves: Expr[] = [];
  for (let i = 0; i < 300; i++) {
    const val = i === 120 ? "256" : i === 250 ? "300" : "1";
    leaves.push({ kind: "LiteralExpr", litKind: "int", value: val, span: mkSpan(10, i + 1) } as Expr);
  }
  let acc: InferTy = inferVar(freshIntVar(s, leaves[0]!));
  for (let i = 1; i < leaves.length; i++) {
    const nxt = inferVar(freshIntVar(s, leaves[i]!));
    acc = unifyJoin(s, acc, nxt, { span: leaves[i]!.span, where: "加法" })!;
  }
  addConstraint(s, { kind: "Compat", want: nameTy("u8", mkSpan(10, 1)), act: acc, leaf: leaves[0]!, where: "u8" });
  solveSession(s);
  assert.equal(dc.ledger.out.length, 2, `应精确报 2 条 E0313，实得 ${dc.ledger.out.length}`);
  assert.equal(dc.ledger.out[0]!.code, E0313);
  assert.equal(dc.ledger.out[0]!.span.startCol, 121);
  assert.equal(dc.ledger.out[1]!.code, E0313);
  assert.equal(dc.ledger.out[1]!.span.startCol, 251);
});

test("Ref-4a D393（FC-R4A-1 锁）：allowSummary 严禁在非探阶段启用或逃逸出 withProbe 进入 solveSession/commitSession", () => {
  const core = coreOf(parseTokens(lex("fn f() -> i64 { return 1 + 1 }\n", "fc_r4a_1.jn").tokens, "fc_r4a_1.jn").file);
  const dc = createDeclCheckCtx(core, [], [], new Map());
  const fn = core.items[0] as Extract<(typeof core.items)[number], { kind: "FnDecl" }>;
  const ret = fn.body!.stmts[0] as Extract<NonNullable<typeof fn.body>["stmts"][number], { kind: "ReturnStmt" }>;
  const binExpr = ret.value!;
  const env = new Map<string, TypeExpr>();

  // 1) 非探阶段调 allowSummary=true 立即抛内部错误
  const sNonProbe = createSolveSession(dc);
  assert.throws(
    () => inSettleExtent(dc, () => collectIter(sNonProbe, binExpr, env, SOLVER_EXPR_HOOKS, { allowSummary: true })),
    /FC-R4A-1/,
    "非探阶段启用 allowSummary 必须触发 FC-R4A-1 内部错误",
  );

  // 2) 探阶段内使用摘要的会话若逃逸出 withProbe 进 solveSession / commitSession 必须抛内部错误
  const sEscaped = createSolveSession(dc);
  inSettleExtent(dc, () => {
    probeBegin();
    try {
      collectIter(sEscaped, binExpr, env, SOLVER_EXPR_HOOKS, { allowSummary: true });
    } finally {
      probeEnd();
    }
  });
  assert.equal(sEscaped.summaryUsed, true);
  assert.throws(() => solveSession(sEscaped), /FC-R4A-1/, "带摘要会话逃逸进 solveSession 必须抛内部错误");
  assert.throws(() => commitSession(sEscaped), /FC-R4A-1/, "带摘要会话逃逸进 commitSession 必须抛内部错误");
});

test("Ref-4a D393（FC-R4A-2 / FC-R4A-4 锁）：数组非探多叶精确 span、负字面量 -128/-(128) 与类型集边界等价", () => {
  // 1) solveArrayLitInfer 保持 allowSummary=false，保留每个浮点冲突叶子的精确 span（不能被压缩成 1 条）
  const rArr = checkDeclOnly("fn f(a: i32) -> [2]i32 { return [a, 1 + 1.5 + 2.5] }\n", "fc_r4a_2_arr.jn");
  const e313 = rArr.diags.filter((d) => d.startsWith(E0313));
  assert.ok(e313.length >= 2, `数组内 1 + 1.5 + 2.5 应保留两片浮点叶子的 E0313，实得 ${rArr.diags.join(" | ")}`);

  // 2) 负整数字面量 -128 合法 vs 括号 -(128) 越界 E0313（深链内保持 negLit 区分）
  const negOk = `fn f() -> i8 { return ${Array(60).fill("0").join(" + ")} + -128 }\n`;
  assert.deepEqual(checkDeclOnly(negOk, "fc_r4a_4_neg_ok.jn").diags, []);
  const negBad = `fn f() -> i8 { return ${Array(60).fill("0").join(" + ")} + -(128) }\n`;
  const rNegBad = checkDeclOnly(negBad, "fc_r4a_4_neg_bad.jn");
  assert.equal(rNegBad.diags.length, 1);
  assert.ok(rNegBad.diags[0]!.startsWith(E0313));

  // 3) 类型集约束 <T: u8 | u16> 范围越界点名 u8；<T: f32 | f64> 精度不足 16777217 + 1.0 点名 f32
  const tsInt = `fn f<T: u8 | u16>(x: T) -> T { return x + ${Array(60).fill("1").join(" + ")} + 300 }\n`;
  const rTsInt = checkDeclOnly(tsInt, "fc_r4a_4_ts_int.jn");
  assert.equal(rTsInt.diags.length, 1);
  assert.ok(rTsInt.diags[0]!.startsWith(E0313) && rTsInt.diags[0]!.includes("u8"));

  const tsFlt = `fn f<T: f32 | f64>(x: T) -> T { return x + ${Array(60).fill("1").join(" + ")} + 16777217 + 1.0 }\n`;
  const rTsFlt = checkDeclOnly(tsFlt, "fc_r4a_4_ts_flt.jn");
  assert.ok(rTsFlt.diags.some((d) => d.startsWith(E0313) && d.includes("f32")), `应点名 f32 精度不足，实得 ${rTsFlt.diags.join(" | ")}`);
});

test("Ref-4a D393（FC-R4A-5 锁）：NewExpr 操作数由占位转为具体后清 synthMemo/extentMemo，同范围后续 synth 不读陈旧占位", () => {
  const src = `struct Wrap<T> { v: T }\nfn take(own w: heap Wrap<i64>) -> i64 { return w.v }\nfn f() -> i64 { return take(own new heap Wrap { v: 1 }) }\n`;
  const rFull = checkDeclOnly(src, "fc_r4a_5_e2e.jn");
  assert.deepEqual(rFull.diags, [], `端到端 new heap 泛型构造应零诊断，实得 ${rFull.diags.join(" | ")}`);

  // 直接锁死同一 inSettleExtent 内：先 synth(OwnExpr(NewExpr(Vec.new()))) 缓存 heap Vec<<opaque>>，
  // 经 checkNode 按期望 heap Vec<i64> 定型操作数后，再 synth 必须读到具体 heap Vec<i64> 而非陈旧占位（撤回 FC-R4A-5 必红）
  const srcDirect = `fn f() -> heap Vec<i64> { return own new heap Vec.new() }\n`;
  const core = coreOf(parseTokens(lex(srcDirect, "fc_r4a_5_direct.jn").tokens, "fc_r4a_5_direct.jn").file);
  const dc = createDeclCheckCtx(core, [], [], new Map());
  const fn = core.items[0] as Extract<(typeof core.items)[number], { kind: "FnDecl" }>;
  const ret = fn.body!.stmts[0] as Extract<NonNullable<typeof fn.body>["stmts"][number], { kind: "ReturnStmt" }>;
  const ownNewExpr = ret.value!;
  const wantTy = fn.ret!.type;
  const env = new Map<string, TypeExpr>();
  inSettleExtent(dc, () => {
    const before = synth(dc, ownNewExpr, env);
    assert.ok(before !== null && showType(dc, before).includes("<opaque>"), `定型前应含 <opaque>，实得 ${showType(dc, before)}`);
    checkNode(dc, ownNewExpr, wantTy, env, "return");
    const after = synth(dc, ownNewExpr, env);
    assert.equal(showType(dc, after), "heap Vec<i64>", `FC-R4A-5 失效护栏生效后应返回具体 heap Vec<i64>，实得 ${showType(dc, after)}`);
  });
});

test("Ref-4a D393：五维左深链（N=900）等价性与零爆栈（纯字面量/溢出/浮混整/字段错/移位/禁算符/壳嵌套/别名/窄化同构）", () => {
  const rep = (n: number, s: string, sep: string) => Array(n).fill(s).join(sep);

  // 1) 纯字面量合法链 / d03 u8 溢出 / d02 浮混整 / lit_shift / vec_err / d17 字段错链（N=900）
  assert.deepEqual(checkDeclOnly(`fn f() -> i64 { return ${rep(900, "1", " + ")} }\n`, "d393_lit_ok_900.jn").diags, []);

  const rD03 = checkDeclOnly(`fn f() -> u8 { return ${rep(900, "1", " + ")} + 300 }\n`, "d393_d03_900.jn");
  assert.equal(rD03.diags.length, 1);
  assert.ok(rD03.diags[0]!.startsWith(E0313));

  const rD02 = checkDeclOnly(`fn f() -> i32 { return ${rep(900, "1", " + ")} + 1.5 }\n`, "d393_d02_900.jn");
  assert.equal(rD02.diags.length, 1);
  assert.ok(rD02.diags[0]!.startsWith(E0313));

  const rD17 = checkDeclOnly(`struct N { next: N?, v: i64 }\nfn f(n: N) -> i64 { return ${rep(900, "n.next.v", " + ")} }\n`, "d393_d17_900.jn");
  assert.equal(rD17.diags.length, 900);
  assert.ok(rD17.diags.every((d) => d.startsWith(E0345)));

  assert.deepEqual(checkDeclOnly(`fn f() -> u8 { return 1${" << 1".repeat(900)} }\n`, "d393_lit_shift_900.jn").diags, []);

  const rVec = checkDeclOnly(`fn f(v: Vec<i64>) -> i64 { return ${rep(900, "v", " + ")} }\n`, "d393_vec_err_900.jn");
  assert.equal(rVec.diags.length, 1);
  assert.ok(rVec.diags[0]!.startsWith(E0339));

  // 2) 类型别名期望 + 控制流壳嵌套 + 窄化同构（d16）
  const rAlias = checkDeclOnly(`type Byte = u8\nfn f() -> Byte { return ${rep(900, "1", " + ")} + 300 }\n`, "d393_alias_900.jn");
  assert.equal(rAlias.diags.length, 1);
  assert.ok(rAlias.diags[0]!.startsWith(E0313));

  const rShell = checkDeclOnly(`fn f(c: bool) -> u8 { return (if c { 1 } else { 2 }) + ${rep(900, "1", " + ")} + 300 }\n`, "d393_shell_900.jn");
  assert.equal(rShell.diags.length, 1);
  assert.ok(rShell.diags[0]!.startsWith(E0313));

  const rD16 = checkDeclOnly(
    `struct N { next: N?, v: i64 }\nfn f(n: N) -> i64 { if n.next != null { return ${rep(900, "n.next.v", " + ")} }\n return 0 }\n`,
    "d393_d16_900.jn",
  );
  assert.deepEqual(rD16.diags, []);
});

test("Ref-4a D393（FC-R4A-8 右操作数锁 / A7）：左子树 probeRef 为空且右操作数为外部名时须下探右侧，不报 E0348 且 r6.ty 为 bool", () => {
  const src = [
    "import nowhere",
    "struct S { v: i64 }",
    "fn r6(s: S) -> bool { return 1 + 2 + nowhere.k }",
    "fn r7() -> i64 { return 1 + 2 + nowhere.k + 3 }",
    "",
  ].join("\n");
  const r = checkDeclOnly(src, "fc_r4a_8_bin_right.jn");
  assert.ok(
    !r.diags.some((d) => d.startsWith(E0348)),
    `左子树为空而右侧为外部名时不得报 E0348，实得 ${r.diags.join(" | ")}`,
  );
  const dc = createDeclCheckCtx(r.core, [], [], new Map());
  const fnR6 = r.core.items.find(
    (it): it is Extract<(typeof r.core.items)[number], { kind: "FnDecl" }> => it.kind === "FnDecl" && it.name === "r6",
  );
  assert.ok(fnR6?.body, "应找到 fn r6");
  const retStmt = fnR6.body.stmts[0] as Extract<NonNullable<typeof fnR6.body>["stmts"][number], { kind: "ReturnStmt" }>;
  assert.ok(retStmt.value?.ty, "r6 返回表达式应已定型");
  assert.equal(showType(dc, retStmt.value.ty), "bool", `r6 返回表达式 e.ty 应为 bool，实得 ${showType(dc, retStmt.value.ty)}`);
  assert.equal(retStmt.value.ext, "package", `r6 返回表达式应标记 ext=package，实得 ${String(retStmt.value.ext)}`);
});

test("Ref-4a D393（FC-R4A-8 lastGatedOwner 还原锁 / A9）：probeRef 顶层与子树缓存命中均须还原归属切片", () => {
  // 1) 顶层命中还原（unprovable.ts:64）：外层 leafCompat 缓存 (tl.v + tl.v) 为 S3.4，
  //    随后 (*sh + *sh) 将 lastGatedOwner 覆盖为 S3.3，再检查内层 (tl.v + tl.v) 命中顶层缓存须还原为 S3.4
  checkDeclOnly(
    `fn g(tl: ThreadLocal<i64>, sh: shared(mutex) i64) -> i64 { return ((tl.v + tl.v) + tl.v) + (*sh + *sh) }\n`,
    "fc_r4a_8_gated_hit.jn",
  );
  const hitSkips = skipEvents().map((e) => `${e.category}/${e.rule}:${e.site}`);
  assert.deepEqual(
    hitSkips,
    [
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:67 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:68 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:93 [S3.3]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:69 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:84 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:69 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:76 [S3.4]",
      "gated/E0339:fc_r4a_8_gated_hit.jn:1:69 [S3.4]",
      "gated/E0339:fc_r4a_8_gated_hit.jn:1:76 [S3.4]",
      "gated/E0339:fc_r4a_8_gated_hit.jn:1:84 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:93 [S3.3]",
      "gated/E0345:fc_r4a_8_gated_hit.jn:1:99 [S3.3]",
    ],
    `顶层缓存命中须将 lastGatedOwner 从 S3.3 还原为 S3.4，实得 ${JSON.stringify(hitSkips)}`,
  );

  // 2) 子树命中还原（unprovable.ts:80）：下标内层 checkRules 先缓存左子链 (tl.v + tl.v) 为 S3.4，
  //    再经 (*sh + *sh) 覆盖为 S3.3；随后 reportUnprovable 对未缓存的外层下标和式调 probeRef，
  //    在 visit 帧命中左子链缓存时须将 lastGatedOwner 还原为 S3.4
  checkDeclOnly(
    `fn f(a: []i64, tl: ThreadLocal<i64>, sh: shared(mutex) i64) -> i64 { return a[(tl.v + tl.v) + (*sh + *sh)] }\n`,
    "fc_r4a_8_gated_cached.jn",
  );
  const cachedSkips = skipEvents().map((e) => `${e.category}/${e.rule}:${e.site}`);
  assert.deepEqual(
    cachedSkips,
    [
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:80 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:96 [S3.3]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:80 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:87 [S3.4]",
      "gated/E0339:fc_r4a_8_gated_cached.jn:1:80 [S3.4]",
      "gated/E0339:fc_r4a_8_gated_cached.jn:1:87 [S3.4]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:96 [S3.3]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:102 [S3.3]",
      "gated/E0345:fc_r4a_8_gated_cached.jn:1:79 [S3.4]",
    ],
    `子树缓存命中须将 lastGatedOwner 从 S3.3 还原为 S3.4，实得 ${JSON.stringify(cachedSkips)}`,
  );
});

console.log(`求解器底座单测：${passed} 项全部通过。`);
