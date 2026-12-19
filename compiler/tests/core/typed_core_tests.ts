// ============================================================================
// 带类型 Core 单元测试（R15 S5a）：node tests/core/typed_core_tests.ts
// S5 设计 §3.1、§7 S5a 行：
//   - decl_check 把 synth 的结果写到 Core 节点的 `ty`，把调用点 / 构造点实例化写到 `inst`
//     （与 sema_notes 并行，下游尚不读取）；
//   - 这些字段不是语法子树：`NON_CHILD_KEYS` 列出它们，全部反射遍历跳过（附录 T S5-T1 的两个反例）。
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkerVerdict, specCorpus, type Unit } from "../../src/backend/js/corpus.ts";
import { parseSource } from "../../src/backend/js/run.ts";
import { countNodeKinds, NON_CHILD_KEYS, tyEquals, type Expr, type ModuleFile as CoreFile, type TypeExpr } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModule } from "../../src/sema/check.ts";
import { probeInvariantCheck } from "../../src/verify/decl_check/probe_guard.ts";
import { probeBegin, probeEnd, probing } from "../../src/verify/skip_audit.ts";
import { tyCoverageGaps } from "../../src/verify/ty_coverage.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function unit(files: { name: string; text: string }[]): Unit {
  return { id: "t", corpus: "spec_corpus", files, knownGap: false };
}

function check(files: { name: string; text: string }[]): { verdict: string; codes: string[]; cores: CoreFile[] } {
  const r = checkerVerdict(unit(files));
  return { verdict: r.verdict, codes: r.codes, cores: r.asts.map((a) => coreOf(a)) };
}

/** 收集 Core 文件里的表达式节点（跳过 NON_CHILD_KEYS） */
function exprs(root: unknown): Expr[] {
  const out: Expr[] = [];
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.kind === "string" && o.kind.endsWith("Expr")) out.push(o as unknown as Expr);
    for (const [k, x] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k)) walk(x);
  };
  walk(root);
  return out;
}

const tyName = (e: Expr): string | null =>
  e.ty?.kind === "TypeName" ? e.ty.path.join(".") : e.ty === undefined ? null : e.ty.kind;

test("NON_CHILD_KEYS：span、ty、coerce、constVal（S3-Spin-3）、inst、iterFn（S5c-3）、ext（S5e）、itemTy、secondTy、binderTy（S2.1b-4 第 2 步，台账 D44）、declKey、declSegs（S2.1b-4 D56，类型身份）、projTrait（D248/D257，投影归属 trait）、pkgId、pkgModKey（S2.1c T3b，模块身份，只写在 ModuleFile 上）、bpTargetUnresolved、bpHeadUnresolved（R2a CanonicalModule 坏蓝图头元数据）；S4 的 grouped、pipe 不在其中（S5a 不改它们的遍历）", () => {
  assert.deepEqual([...NON_CHILD_KEYS].sort(), ["binderTy", "bpHeadUnresolved", "bpTargetUnresolved", "coerce", "constVal", "declKey", "declSegs", "ext", "hiddenExplicitDebugDeclKeys", "hiddenExplicitEqDeclKeys", "inst", "itemTy", "iterFn", "pkgId", "pkgModKey", "projTrait", "secondTy", "span", "ty"]);
});

test("循环绑定与 catch 绑定的类型写到 Core 节点（S2.1b-4 第 2 步，台账 D44）：区间变量遍历、Vec 元素、双绑定、catch 错误类型", () => {
  const r = check([{ name: "t.jn", text: [
    "error Bad { A }",
    "fn rr() -> i64 ! Bad { return 1 }",
    "fn f(v: Vec<i64>) -> i64 {",
    "  var acc: i64 = 0",
    "  val r: Range<i64> = 0..3",
    "  for x in r { acc = acc + x }",
    "  for e in v { acc = acc + e }",
    "  for i, e in v.enumerate() { acc = acc + i + e }",
    "  val d: i64 = rr() catch err { return 0 }",
    "  return acc + d",
    "}",
    "",
  ].join("\n") }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const fors: { item: string; second: string | null; itemTy?: { kind: string; path?: string[] }; secondTy?: { kind: string; path?: string[] } }[] = [];
  const catches: { binderTy?: { kind: string; path?: string[] } }[] = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (typeof x !== "object" || x === null) return;
    const o = x as Record<string, unknown>;
    if (o.kind === "ForStmt") fors.push(o as never);
    if (o.kind === "CatchExpr") catches.push(o as never);
    for (const [k, v] of Object.entries(o)) if (!NON_CHILD_KEYS.has(k)) walk(v);
  };
  walk(r.cores[0]);
  const nm = (t: { kind: string; path?: string[] } | undefined): string | null => (t === undefined ? null : t.kind === "TypeName" ? t.path!.join(".") : t.kind);
  assert.deepEqual(fors.map((f) => [f.item, nm(f.itemTy), nm(f.secondTy)]), [["x", "i64", null], ["e", "i64", null], ["i", "i64", "i64"]]);
  // 绑定名的类型是被捕获调用的错误规格：单一错误取它的类型（S2.1c T6 R5a：`catch err { raise err }` 原样再抛要按真实源错误类型比较通道），`T!` 取 AnyError
  assert.deepEqual(catches.map((c) => nm(c.binderTy)), ["Bad"]);
});

test("ty：synth 推出的类型写到 Core 节点上（二元运算、局部名、调用）", () => {
  const r = check([{ name: "t.jn", text: "fn g(a: i64) -> i64 { return a }\nfn f(n: i64) -> i64 {\n  val b: i64 = n + 1\n  return g(b)\n}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const es = exprs(r.cores[0]);
  const bin = es.find((e) => e.kind === "BinaryExpr");
  assert.ok(bin !== undefined);
  assert.equal(tyName(bin), "i64");
  const call = es.find((e) => e.kind === "CallExpr");
  assert.ok(call !== undefined);
  assert.equal(tyName(call), "i64");
});

test("inst：泛型调用点的实例化写在调用节点上（S5c-3 起是唯一载体）", () => {
  const r = check([{ name: "t.jn", text: "fn id<T>(x: T) -> T { return x }\nfn f(n: i64) -> i64 {\n  return id(n)\n}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const call = exprs(r.cores[0]).find((e) => e.kind === "CallExpr");
  assert.ok(call !== undefined && call.inst?.call !== undefined, "调用点应带 inst.call");
  // S5c-3：sema_notes 已删除，inst 是唯一载体
  assert.deepEqual(call.inst.call.dictArgs.map((t) => (t.kind === "TypeName" ? t.path.join(".") : t.kind)), ["i64"]);
});

test("反射遍历跳过 ty：.jni 的 trait 契约没挂 ty、.jn 的 impl 契约挂了，关系域比较照旧，不误报 E0507（附录 T S5-T1 例一）", () => {
  // 同 E0507-P3 的关系：`x >= 1` 与 `x > 0` 在整数域等价；relBound 的左值键由 keyOf 求出。
  // 配对 .jni 里的 trait 不进 .jn 的表达式定型：先检查 .jn 时，trait 契约上还没有 ty，impl 侧的 `x` 带 ty
  // R2a Q8 / 决策 Q1=A 事项一：MyVal 设为 .jn 私有类型，使单侧 `impl Validator for MyVal` 合法留在 .jn，继续锁住 S5-T1 反射跳过 ty 不变式
  const jni = "```jenny_decl\npub trait Validator {\n  fn check(x: i64) -> bool\n    requires x > 0\n}\n```\n";
  const jn = "struct MyVal { k: i64 }\nimpl Validator for MyVal {\n  fn check(x: i64) -> bool requires x >= 1 { return x > 0 }\n}\n";
  const r = check([{ name: "m.jn", text: jn }, { name: "m.jni", text: jni }]);
  assert.equal(r.verdict, "accepted", `不应报错：${r.codes.join(",")}`);
});

test("反射遍历跳过 ty：new heap x 上挂的合成类型不被 type_wellformed 当成类型注解（附录 T S5-T1 例二）", () => {
  // 标注写了 heap (i64?)：源码写出的 `heap T?` 是 E0304（台账 D25，原 W0301 警告退役），标注只报 1 条；
  // 不加标注（合成类型 heap (i64?) 只挂在 new 节点的 ty 上，不是类型注解）：type_wellformed 与 E0304 都不当它是注解，0 条
  const e0304 = (src: string): number => {
    const p = parseSource(src, "t.jn");
    assert.equal(p.parseErrors.length, 0);
    return checkModule(p.inputs[0]!.ast, [], "t").filter((d) => d.code?.startsWith("E0304")).length;
  };
  assert.equal(e0304("fn f() -> i64 {\n  val x: i64? = 1\n  val p: heap (i64?) = new heap x\n  return 0\n}\n"), 1);
  assert.equal(e0304("fn f() -> i64 {\n  val x: i64? = 1\n  val p = new heap x\n  return 0\n}\n"), 0);
});

test("countNodeKinds 不把 ty 里的类型节点计入", () => {
  // 元组表达式的 ty 是 synth 新建的 TypeTuple；源码里只有绑定标注一处 TypeTuple
  const r = check([{ name: "t.jn", text: "fn f(n: i64) -> i64 {\n  val t: (i64, i64) = (n, n)\n  return n\n}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const tup = exprs(r.cores[0]).find((e) => e.kind === "TupleExpr");
  assert.equal(tup?.ty?.kind, "TypeTuple");
  assert.equal(countNodeKinds(r.cores[0]!).get("TypeTuple"), 1);
});

// ---- S5b0：规范化（S5 设计 §3.2） ----

const TN = (n: string, args: TypeExpr[] = []): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [args], span: SP } as TypeExpr);
const SP = { file: "x", startLine: 1, startCol: 1, endLine: 1, endCol: 1 } as TypeExpr["span"];

test("tyEquals：严格结构相等，不看 span / lenExpr，未知名与空实参不当通配", () => {
  const a: TypeExpr = { kind: "TypeArray", len: "3", elem: TN("i64"), span: SP } as TypeExpr;
  const b: TypeExpr = { ...a, span: { ...SP, startLine: 9 }, lenExpr: { kind: "LiteralExpr", litKind: "int", value: "0x3", span: SP } } as TypeExpr;
  assert.ok(tyEquals(a, b));
  assert.ok(!tyEquals(TN("Vec", [TN("i64")]), TN("Vec")));
  assert.ok(!tyEquals(TN("Unbound"), TN("i64")));
  assert.ok(!tyEquals({ kind: "TypeArray", len: "3", elem: TN("i64"), span: SP } as TypeExpr, { kind: "TypeArray", len: "4", elem: TN("i64"), span: SP } as TypeExpr));
});

test("ty 写规范化后的类型：isize 展开为 i64、[0x3] 长度写成十进制、用户别名展开", () => {
  const r = check([{ name: "t.jn", text: "type Len = isize\nfn f(n: Len) -> i64 {\n  val a: [0x3]i64 = [1, 2, 3]\n  val k: isize = n\n  val b: [3]i64 = a\n  return b[0]\n}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const es = exprs(r.cores[0]);
  const n = es.find((e) => e.kind === "IdentExpr" && (e as { name?: string }).name === "n" && e.ty !== undefined);
  assert.equal(tyName(n!), "i64");
  const a = es.find((e) => e.kind === "IdentExpr" && (e as { name?: string }).name === "a" && e.ty !== undefined);
  assert.equal(a?.ty?.kind, "TypeArray");
  assert.equal((a!.ty as { len: string }).len, "3");
});

test("substSelf 代入 fn 类型里的 Self：fn(Self) 形参收 fn(i64) 报 E0345，收 fn(P) 接受", () => {
  const src = (g: string): string =>
    `struct P { x: i64 }\nimpl P {\n  fn ap(self, k: fn(Self) -> i64) -> i64 { return k(self) }\n}\n${g}\nfn f() -> i64 {\n  val p = P { x: 7 }\n  return p.ap(g)\n}\n`;
  const ok = check([{ name: "t.jn", text: src("fn g(p: P) -> i64 { return p.x }") }]);
  assert.equal(ok.verdict, "accepted", ok.codes.join(","));
  const bad = check([{ name: "t.jn", text: src("fn g(p: i64) -> i64 { return p }") }]);
  assert.deepEqual(bad.codes, ["E0345_TYPE_MISMATCH"]);
});

test("S5b0-3：import std.io 的模块限定调用解析到真实签名（io.println → void，std.io.println 同径）", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-s5b03-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\nallow_effects = ["IO", "FileSystem"]\n\n[dependencies]\nstd = { allow_effects = ["IO", "FileSystem"] }\n`);
    const entry = join(dir, "main.jn");
    const src = `module main\nimport std.io\nimport std.fs\nfn go() -> bool {\n  io.println("x")\n  std.io.println("y")\n  return fs.exists("p")\n}\n`;
    writeFileSync(entry, src);
    const pkg = loadPackage(entry);
    const lx = lex(src, entry);
    const pr = parseTokens(lx.tokens, entry);
    assert.equal(pr.diagnostics.length, 0);
    const core = coreOf(pr.file);
    const diags = checkModule(pr.file, [], "main", pkg);
    assert.deepEqual(diags.map((d) => d.code), [], `std 模块限定调用不应报码：${diags.map((d) => `${d.code}:${d.message}`).join(" | ")}`);
    const calls = exprs(core).filter((e): e is Extract<Expr, { kind: "CallExpr" }> => e.kind === "CallExpr" && e.ty !== undefined);
    const byCallee = (n: string) =>
      calls.find((e) => e.callee.kind === "FieldExpr" && e.callee.name === n);
    assert.equal(tyName(byCallee("println")!), "void", "io.println 应定型 void 而非 <opaque>");
    assert.equal(tyName(byCallee("exists")!), "bool", "fs.exists 应定型 bool 而非 <opaque>");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("S5b0-3：模块限定调用的返回类型——io.read_line() 定型 String ! IoError", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-s5b03-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\nallow_effects = ["IO", "FileSystem"]\n\n[dependencies]\nstd = { allow_effects = ["IO", "FileSystem"] }\n`);
    const entry = join(dir, "main.jn");
    const src = `module main\nimport std.io\nfn go() -> i64 {\n  val s: String = io.read_line() catch { return 0 }\n  return s.len()\n}\n`;
    writeFileSync(entry, src);
    const pkg = loadPackage(entry);
    const lx = lex(src, entry);
    const pr = parseTokens(lx.tokens, entry);
    const core = coreOf(pr.file);
    const diags = checkModule(pr.file, [], "main", pkg);
    assert.deepEqual(diags.map((d) => d.code), [], `不应报码：${diags.map((d) => `${d.code}:${d.message}`).join(" | ")}`);
    const call = exprs(core).find((e) => e.kind === "CallExpr" && e.ty !== undefined);
    assert.equal(call?.ty?.kind, "TypeResult", "read_line 应定型 String ! IoError");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("S5b0-4：结构体 invariant 表达式参与检查（台账 D21）——self : Self<形参>，未知成员与类型不合照报", () => {
  const ok = check([{ name: "t.jn", text: "struct S { x: i64\n  invariant self.x >= 0\n  invariant {\n    self.x >= 0\n    self.x < 100\n  }\n}\nfn f() -> i64 { return 0 }\n" }]);
  assert.equal(ok.verdict, "accepted", ok.codes.join(","));
  const missing = check([{ name: "t.jn", text: "struct S { x: i64\n  invariant self.missing > 0\n}\nfn f() -> i64 { return 0 }\n" }]);
  assert.ok(missing.codes.length > 0, "invariant 里的未知成员应报码（此前漏检）");
  const mismatch = check([{ name: "t.jn", text: "struct S { x: i64\n  invariant self.x > \"abc\"\n}\nfn f() -> i64 { return 0 }\n" }]);
  assert.ok(mismatch.codes.some((c) => c.startsWith("E03")), `invariant 里的类型不合应报码：${mismatch.codes.join(",")}`);
  const generic = check([{ name: "t.jn", text: "struct W<T: Eq> { x: T\n  invariant self.x == self.x\n}\nfn f() -> i64 { return 0 }\n" }]);
  assert.equal(generic.verdict, "accepted", generic.codes.join(","));
});

test("S5b0-5：管道右侧双 `_` 占位报 E0113（台账 D24）——解析阶段报码，不再崩进 lower", () => {
  const src = "fn g(x: i64, y: i64) -> i64 { return x + y }\nfn f() -> i64 { return 1 |> g(_, _) }\n";
  const pr = parseTokens(lex(src, "t.jn").tokens, "t.jn");
  const codes = pr.diagnostics.map((d) => d.code);
  assert.ok(codes.includes("E0113_PIPE_MULTIPLE_PLACEHOLDERS"), `应报 E0113，实得 ${codes.join(",")}`);
  // 单占位与具名占位照常
  const ok = check([{ name: "t.jn", text: "fn g(x: i64, y: i64) -> i64 { return x + y }\nfn f() -> i64 { return 1 |> g(2, _) }\n" }]);
  assert.equal(ok.verdict, "accepted", ok.codes.join(","));
  // corpus 路径按解析诊断惯例归 E0105/parse，关键是不再抛异常崩进程
  const r = check([{ name: "t.jn", text: src }]);
  assert.equal(r.verdict, "parse");
});

test("错误规格里的别名展开：fn(i64) -> i64 ! E（type E = IoE）收 fn(i64) -> i64 ! IoE", () => {
  const r = check([{ name: "t.jn", text: "type E = IoE\nerror IoE { Bad }\nfn h(x: i64) -> i64 ! IoE { return x }\nfn f() -> i64 {\n  val k: fn(i64) -> i64 ! E = h\n  return k(7) catch e { 0 }\n}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
});

test("S5b1-1：probeBegin/probeEnd 成对且可嵌套，probing() 只在探阶段为真", () => {
  assert.equal(probing(), false);
  probeBegin();
  assert.equal(probing(), true);
  probeBegin();
  probeEnd();
  assert.equal(probing(), true); // 嵌套深度 2 → 仍探
  probeEnd();
  assert.equal(probing(), false);
});

test("S5b1-1：probeInvariantCheck——全文件 Expr 过探阶段后诊断/注解/记账/字段零变化", () => {
  probeInvariantCheck.on = true;
  try {
    // 接受路径：泛型调用（单趟 e.inst.call）、构造（单趟 e.inst.ctor）、typeid（typeIdEntries）、
    // range 迭代、?? 与管道——覆盖效应入口最密的一类程序
    const ok = check([{ name: "t.jn", text:
      "struct Point { x: i64\n  y: i64\n}\n" +
      "fn id<T>(x: T) -> T { return x }\n" +
      "fn f(n: i64) -> u64 {\n" +
      "  val p: Point = Point { x: n, y: n }\n" +
      "  val m: Point = id(p)\n" +
      "  val t: u64 = typeid<Point>()\n" +
      "  val q: i64? = null\n" +
      "  val z: i64 = q ?? n\n" +
      "  var s: i64 = 0\n" +
      "  for i in 0..3 { s = s + i }\n" +
      "  val w: i64 = n |> id(_)\n" +
      "  return t\n" +
      "}\n" }]);
    assert.equal(ok.verdict, "accepted", ok.codes.join(","));
    // 拒绝路径：常量环记账（reportedConstCycles 去重）在探阶段不得先记后压
    const cyc = check([{ name: "t.jn", text:
      "const A: i64 = B\nconst B: i64 = A\nfn f() -> i64 { return A }\n" }]);
    assert.ok(cyc.codes.some((c) => c.startsWith("E0342")), `应报 E0342，实得 ${cyc.codes.join(",")}`);
  } finally {
    probeInvariantCheck.on = false;
  }
});

const skipCorpusD33 = process.argv.includes("--skip-corpus-d33");
if (!skipCorpusD33) {
  test("S5b1-8（台账 D33）：全部规范语料单元在自检模式下过检查——探阶段零效应（写入计数 + 节点字段快照）", () => {
    probeInvariantCheck.on = true;
    let n = 0;
    try {
      for (const u of specCorpus()) {
        checkerVerdict(u); // 探阶段有效应时 probeGuard 抛内部错误
        n += 1;
      }
    } finally {
      probeInvariantCheck.on = false;
    }
    assert.ok(n > 400, `语料单元只有 ${n} 个`);
  });
}

test("S5b1-2：coerce 链写在叶子上——NumWiden/NullLift/LitWiden，last.to 即到达去向的类型", () => {
  const r = check([{ name: "t.jn", text:
    "fn f(s8: i8) -> i64 {\n" +
    "  val a: i64 = s8\n" +
    "  val b: i64? = s8\n" +
    "  val c: i64? = null\n" +
    "  val s: str = \"hi\"\n" +
    "  val s2: str? = \"hi\"\n" +
    "  return a\n" +
    "}\n" }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const es = exprs(r.cores[0]);
  const kinds = (e: Expr): string[] => e.coerce?.map((c) => c.kind) ?? [];
  const lastTo = (e: Expr): string => {
    const t = e.coerce?.at(-1)?.to;
    return t === undefined ? "" : t.kind === "TypeName" ? t.path.join(".") : t.kind;
  };
  // a 的初值 s8：i8 → i64
  const s8s = es.filter((e) => e.kind === "IdentExpr" && (e as { name: string }).name === "s8");
  assert.deepEqual(kinds(s8s[0]!), ["NumWiden"]);
  assert.equal(lastTo(s8s[0]!), "i64");
  // b 的初值 s8：i8 → i64（NumWiden）→ i64?（NullLift）
  assert.deepEqual(kinds(s8s[1]!), ["NumWiden", "NullLift"]);
  assert.equal(lastTo(s8s[1]!), "TypeNullable");
  // c 的 null：NullLift
  const nul = es.find((e) => e.kind === "NullExpr");
  assert.deepEqual(kinds(nul!), ["NullLift"]);
  assert.equal(lastTo(nul!), "TypeNullable");
  // "hi"：str 位 LitWiden；str? 位 LitWiden + NullLift
  const strs = es.filter((e) => e.kind === "LiteralExpr" && (e as { litKind: string }).litKind === "string");
  assert.deepEqual(kinds(strs[0]!), ["LitWiden"]);
  assert.equal(lastTo(strs[0]!), "str");
  assert.deepEqual(kinds(strs[1]!), ["LitWiden", "NullLift"]);
  assert.equal(lastTo(strs[1]!), "TypeNullable");
});


test("S5e 覆盖不变式：被接受程序的值位置全部带 ty；人为去掉一个就被断言抓到（S5 设计 §3.3）", () => {
  const src = `fn g(x: i64) -> i64 { return x }\nfn f() -> i64 {\n  val a: i64 = g(1) + 2\n  val b: f64 = -0.5\n  var n: i64 = 0\n  for i in 0..3 { n = n + i }\n  return a + n\n}\n`;
  const r = check([{ name: "t.jn", text: src }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const core = r.cores[0]!;
  assert.deepEqual(tyCoverageGaps(core, new Set(), new Set()).map((e) => e.kind), []);
  const victim = exprs(core).find((e) => e.kind === "BinaryExpr" && e.op === "+")!;
  const saved = victim.ty;
  delete (victim as { ty?: unknown }).ty;
  try {
    assert.deepEqual(tyCoverageGaps(core, new Set(), new Set()).map((e) => e.kind), ["BinaryExpr"]);
  } finally {
    (victim as { ty?: unknown }).ty = saved;
  }
});

test("P-23b / P39-2 覆盖不变式（返工 F3）：隐式 for 源节点清 ty 必被 tyCoverageGaps 抓到，显式 iter 调用保持豁免", () => {
  const src = [
    "struct S { v: Vec<i64> }",
    "impl S {",
    "  iter fn iterate(self) -> i64 {",
    "    for x in self.v { yield x }",
    "  }",
    "  iter fn into_iterate(own self) -> i64 {",
    "    val S { own v } = own self",
    "    for own x in own v { yield x }",
    "  }",
    "}",
    "iter fn gen() -> i64 { yield 1 }",
    "fn run() -> i64 {",
    "  var d1: Vec<i64> = Vec.new()",
    "  d1.push(1)",
    "  val s1 = S { v: own d1 }",
    "  var d2: Vec<i64> = Vec.new()",
    "  d2.push(2)",
    "  val s2 = S { v: own d2 }",
    "  var acc: i64 = 0",
    "  for x in s1 { acc = acc + x }",
    "  for own y in own s2 { acc = acc + y }",
    "  for z in gen() { acc = acc + z }",
    "  return acc",
    "}",
  ].join("\n");
  const r = check([{ name: "t.jn", text: src }]);
  assert.equal(r.verdict, "accepted", r.codes.join(","));
  const core = r.cores[0]!;
  const tnames = new Set(["S", "Vec"]);
  assert.deepEqual(tyCoverageGaps(core, new Set(), tnames), []);
  const runFn = core.items.find((it) => it.kind === "FnDecl" && it.name === "run");
  assert.ok(runFn !== undefined && runFn.kind === "FnDecl" && runFn.body !== null);
  const fors = runFn.body.stmts.filter((st) => st.kind === "ForStmt");
  assert.equal(fors.length, 3);
  for (const fs of [fors[0]!, fors[1]!]) {
    assert.equal(fs.iterFn?.implicit, true);
    const saved = fs.iter.ty;
    delete (fs.iter as { ty?: unknown }).ty;
    try {
      const gaps = tyCoverageGaps(core, new Set(), tnames);
      assert.equal(gaps.length, 1);
      assert.equal(gaps[0], fs.iter);
    } finally {
      (fs.iter as { ty?: unknown }).ty = saved;
    }
  }
  const explicitFor = fors[2]!;
  assert.notEqual(explicitFor.iterFn?.implicit, true);
  const savedExplicit = explicitFor.iter.ty;
  delete (explicitFor.iter as { ty?: unknown }).ty;
  try {
    assert.deepEqual(tyCoverageGaps(core, new Set(), tnames), []);
  } finally {
    if (savedExplicit !== undefined) (explicitFor.iter as { ty?: unknown }).ty = savedExplicit;
  }
});

test("D226（M5 锁死）：corpus.ts checkerVerdict 对导入闭包破损的目录语料返回 parse/['E0105']，未导入破损兄弟返回 accepted", () => {
  const byId = new Map(specCorpus().map((u) => [u.id.replace(/\\/g, "/"), u]));
  for (const id of ["E0105/E0105-N13", "E0105/E0105-N14", "E0105/E0105-N15"]) {
    const u = byId.get(id);
    assert.ok(u !== undefined, `缺少语料目录单元 ${id}`);
    const r = checkerVerdict(u);
    assert.equal(r.verdict, "parse", `${id} 应判 parse，实得 ${r.verdict} (${r.codes.join(",")})`);
    assert.deepEqual(r.codes, ["E0105"], `${id} 短码应与 parseFail 同口径为 ['E0105']，实得 [${r.codes.join(",")}]`);
  }
  const p2 = byId.get("E0105/E0105-P2");
  assert.ok(p2 !== undefined, "缺少语料目录单元 E0105/E0105-P2");
  const rP2 = checkerVerdict(p2);
  assert.equal(rP2.verdict, "accepted", `E0105-P2 应判 accepted，实得 ${rP2.verdict} (${rP2.codes.join(",")})`);
  assert.deepEqual(rP2.codes, []);
});

console.log(`\n${passed} passed${skipCorpusD33 ? " (D33 delegated)" : ""}`);
