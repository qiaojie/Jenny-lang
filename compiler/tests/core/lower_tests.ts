// ============================================================================
// core/lower 去糖单元测试（R15 S4a）：node tests/core/lower_tests.ts
// 逐条覆盖 S4 设计 §4.2 的去糖规则：括号、管道、字段简写、InvariantBlock、ErrorAny、
// 类型里内嵌的表达式、其余节点一一对应且 span 共用、节点身份（同一 Surface 节点只降低一次）。
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type * as S from "../../src/frontend/surface_ast.ts";
import type * as C from "../../src/core/ast.ts";
import { coreOf, lowerExpr } from "../../src/core/lower.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function parse(src: string): S.ModuleFile {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  assert.deepEqual([...lx.diagnostics, ...pr.diagnostics].map((d) => d.message), [], "测试源应能解析");
  return pr.file;
}

function fnBody(m: { items: readonly unknown[] }, name = "f"): readonly unknown[] {
  const f = m.items.find((x) => (x as { kind: string; name?: string }).kind === "FnDecl" && (x as { name: string }).name === name) as
    { body: { stmts: readonly unknown[]; tail?: unknown } };
  return f.body.stmts;
}

/** 第 i 条语句的初值 / 返回值表达式 */
function valueOf(m: { items: readonly unknown[] }, i: number, name = "f"): unknown {
  const s = fnBody(m, name)[i] as { kind: string; value?: unknown };
  return s.value;
}

/** 递归收集所有 kind */
function kinds(v: unknown, out = new Set<string>(), seen = new Set<object>()): Set<string> {
  if (v === null || typeof v !== "object" || seen.has(v)) return out;
  seen.add(v);
  if (Array.isArray(v)) {
    for (const x of v) kinds(x, out, seen);
    return out;
  }
  const o = v as Record<string, unknown>;
  if (typeof o.kind === "string") out.add(o.kind);
  for (const [k, x] of Object.entries(o)) if (k !== "span") kinds(x, out, seen);
  return out;
}

test("括号：GroupExpr 剥除，内层节点记 grouped；多层括号只剩一个节点；未加括号的不记", () => {
  const m = parse("fn f() -> i64 {\n  val a = (1 + 2)\n  val b = ((x))\n  val c = 1 + 2\n  return a\n}\n");
  const c = coreOf(m);
  const a = valueOf(c, 0) as C.Expr;
  assert.equal(a.kind, "BinaryExpr");
  assert.equal(a.grouped, true);
  const b = valueOf(c, 1) as C.Expr;
  assert.equal(b.kind, "IdentExpr");
  assert.equal(b.grouped, true);
  const cc = valueOf(c, 2) as C.Expr;
  assert.equal(cc.grouped, undefined);
  // span 取内层节点自己的 span（括号外壳的 span 不保留）
  const sa = valueOf(m, 0) as S.GroupExpr;
  assert.equal(a.span, sa.inner.span);
  assert.ok(!kinds(c).has("GroupExpr"));
});

test("管道：x |> f(a, _) 降为 f(a, x)，leftIndex 为 _ 的下标；无 _ 时放首位；其余实参名字、顺序、span 不变", () => {
  const m = parse("fn g(a: i64, b: i64) -> i64 { return a }\nfn f() -> i64 {\n  val x = 1\n  val p = x |> g(2, _)\n  val q = x |> g(3)\n  return p\n}\n");
  const c = coreOf(m);
  const sp = valueOf(m, 1) as S.PipeExpr;
  const p = valueOf(c, 1) as C.CallExpr;
  assert.equal(p.kind, "CallExpr");
  assert.deepEqual(p.pipe, { leftIndex: 1 });
  assert.equal(p.span, sp.span);
  assert.equal(p.args.length, 2);
  assert.equal((p.args[0]!.value as C.LiteralExpr).kind, "LiteralExpr");
  assert.equal(p.args[0]!.span, sp.args[0]!.span);
  const left = p.args[1]!;
  assert.equal(left.name, null);
  assert.equal(left.mode, null);
  assert.equal((left.value as C.IdentExpr).name, "x");
  assert.equal(left.span, sp.left.span);
  const q = valueOf(c, 2) as C.CallExpr;
  assert.deepEqual(q.pipe, { leftIndex: 0 });
  assert.equal((q.args[0]!.value as C.IdentExpr).name, "x");
  assert.ok(!kinds(c).has("PipeExpr") && !kinds(c).has("PipeArg"));
});

test("管道：被调和左端里的括号同样剥除", () => {
  const m = parse("fn g(a: i64) -> i64 { return a }\nfn f() -> i64 {\n  val p = (1 + 1) |> g()\n  return p\n}\n");
  const p = valueOf(coreOf(m), 0) as C.CallExpr;
  assert.equal(p.args[0]!.value.kind, "BinaryExpr");
  assert.equal(p.args[0]!.value.grouped, true);
});

test("字段简写：{ x } 降为 { x: x }，新 IdentExpr 的 span 取字段初始化项的 span；显式值不变", () => {
  const m = parse("struct P { x: i64, y: i64 }\nfn f() -> i64 {\n  val x = 1\n  val p = P { x, y: 2 }\n  return p.x\n}\n");
  const sp = valueOf(m, 1) as S.ConstructExpr;
  const p = valueOf(coreOf(m), 1) as C.ConstructExpr;
  assert.equal(p.init.kind, "FieldInits");
  const [fx, fy] = (p.init as Extract<C.InitList, { kind: "FieldInits" }>).items;
  const sfx = (sp.init as Extract<S.InitList, { kind: "FieldInits" }>).items[0]!;
  assert.equal(fx!.value.kind, "IdentExpr");
  assert.equal((fx!.value as C.IdentExpr).name, "x");
  assert.equal(fx!.value.span, sfx.span);
  assert.equal(fy!.value.kind, "LiteralExpr");
});

test("InvariantBlock 与 ErrorAny 保留为 Core 节点，内部表达式递归降低", () => {
  const m = parse("struct P {\n  x: i64\n  invariant { (self.x) > 0 }\n}\nfn g() -> i64! { return 1 }\nfn f() -> i64 { return 0 }\n");
  const c = coreOf(m);
  const ks = kinds(c);
  assert.ok(ks.has("InvariantBlock"));
  assert.ok(ks.has("ErrorAny"));
  assert.ok(!ks.has("GroupExpr"));
});

test("类型里内嵌的表达式一并降低：常量实参 (2 + 2)、数组长度表达式", () => {
  const m = parse("struct B<T, const N: isize> { v: T }\nfn f() -> i64 {\n  val b: B<i64, (2 + 2)> = B<i64, (2 + 2)> { v: 1 }\n  val a: [(1 + 2)]i64 = [3]i64 { fill: 0 }\n  return 0\n}\n");
  const c = coreOf(m);
  assert.ok(!kinds(c).has("GroupExpr"));
  // 常量实参的括号由解析器自己吃掉（Surface 上就没有 GroupExpr）；数组长度表达式保留 GroupExpr，降低时剥除
  const s0 = fnBody(c)[0] as { typeAnn: C.TypeName };
  const ca = s0.typeAnn.segArgs[0]![1] as C.TypeConstArg;
  assert.equal(ca.kind, "TypeConstArg");
  assert.equal(ca.expr.kind, "BinaryExpr");
  const s1 = fnBody(c)[1] as { typeAnn: C.TypeArray };
  assert.equal(s1.typeAnn.lenExpr?.kind, "BinaryExpr");
  assert.equal(s1.typeAnn.lenExpr?.grouped, true);
  assert.equal((fnBody(m)[1] as { typeAnn: S.TypeArray }).typeAnn.lenExpr?.kind, "GroupExpr");
});

test("其余节点一一对应：kind 集合只少了语法糖，span 对象共用", () => {
  const src = "enum E { A(i64), B }\nfn f() -> i64 {\n  var s = 0\n  for i in 0..3 { s = s + i }\n  val e = E.A(1)\n  return match e { E.A(n) -> { n + s } E.B -> { 0 } }\n}\n";
  const m = parse(src);
  const c = coreOf(m);
  assert.deepEqual([...kinds(c)].sort(), [...kinds(m)].sort());
  assert.equal(c.span, m.span);
  assert.notEqual(c, m as unknown);
});

test("节点身份：同一 Surface 节点只降低一次（重复 coreOf、经别的模块到达都得到同一个 Core 节点）", () => {
  const m = parse("fn f() -> i64 { return (1) }\n");
  assert.equal(coreOf(m), coreOf(m));
  const merged: S.ModuleFile = { kind: "ModuleFile", module: null, items: [...m.items], span: m.span };
  assert.equal(coreOf(merged).items[0], coreOf(m).items[0]);
  const ret = (m.items[0] as S.FnDecl).body!.stmts[0] as S.ReturnStmt;
  assert.equal(lowerExpr(ret.value!), (coreOf(m).items[0] as C.FnDecl).body!.stmts[0]!.kind === "ReturnStmt"
    ? ((coreOf(m).items[0] as C.FnDecl).body!.stmts[0] as C.ReturnStmt).value
    : null);
});

console.log(`\n${passed} passed`);
