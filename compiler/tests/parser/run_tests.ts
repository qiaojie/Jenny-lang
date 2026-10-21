// ============================================================================
// parser 层自检语料（C1.3）：node tests/parser/run_tests.ts
// 正例：附录 A 105 条产生式每条至少一个可解析片段（A.8 六条词法元素由
//       tests/lexer 覆盖），全构造语料与 .jni 双区语料零诊断；
// 反例：非法 token 序列 → 带 span 诊断；错误恢复 → 多诊断且好声明存活。
// 零依赖（node:assert / node:child_process 为内置模块），Node v24 原生 TS 直接运行。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens, type ParseDiagnostic } from "../../src/frontend/rd_parser.ts";
import { countNodeKinds, type ModuleFile } from "../../src/frontend/surface_ast.ts";
import { PRODUCTIONS } from "../../src/grammar/jenny_grammar.spec.ts";
import { coveredProductions } from "../../src/syntax/index.gen.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..");
const corpusDir = join(here, "corpus");

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

// ---------------------------------------------------------------------------
// 覆盖表：附录 A 每条非词法产生式至少一个正例片段（A.8 词法元素见 tests/lexer）
// 包装器：M = 模块文件；FN = fn 体语句；EX = val 绑定右侧表达式。
// 注意：`c` 是 §1.2 保留关键字（import c），不可用作标识符。
// ---------------------------------------------------------------------------
const M = (body: string) => `module t\n${body}\n`;
const FN = (body: string) => M(`fn __f() {\n${body}\n}`);
const EX = (expr: string) => FN(`val __v = ${expr}`);

const COVERAGE: ReadonlyArray<readonly [string, string]> = [
  // ---- A.1 模块与导入
  ["ModuleFile", M(`fn f() {}`)],
  ["ModuleDecl", `module a::b::cc\n`],
  ["ModulePath", `module a::b::cc\n`],
  ["ImportDecl", M(`import std::io::{read, write}\npub import std::vec::{Vec}\nimport c "libfoo.so" as foo`)],
  ["IdentList", M(`import std::io::{read, write}`)],
  ["TopLevelDecl", M(`fn f() {}`)],
  // ---- A.2 类型与契约声明
  ["Visibility", M(`pub fn a() {}\npkg fn b() {}`)],
  ["ErrorDecl", M(`pub error LexError {\n  Eof\n  BadChar(i64, u32)\n  At { line: i64, col: i64 }\n}`)],
  ["ErrorVariant", M(`error E {\n  A\n  B(i64)\n  C { code: i64 }\n}`)],
  ["EnumDecl", M(`pub enum Option<T> {\n  Some(T)\n  None\n}`)],
  ["EnumVariant", M(`enum E {\n  A\n  B(i64, bool)\n  C { x: i64 }\n}`)],
  ["StructDecl", M(`pub struct Point {\n  x: i64\n  pub y: i64 = 0\n  invariant x >= 0\n}`)],
  ["FieldDecl", M(`struct S {\n  pub a: i64 = 1\n  b: []i64\n}`)],
  ["FieldList", M(`error E {\n  A { code: i64, msg: String }\n}`)],
  ["InvariantClause", M(`struct S {\n  x: i64\n  invariant x > 0\n}`)],
  ["DelegateClause", M(`struct S {\n  inner: R\n  delegate Read to self.inner\n}`)],
  ["TraitDecl", M(`pub trait Show {\n  fn show(self) -> String\n}`)],
  ["AssocTypeDecl", M(`trait Iter {\n  type Item: Clone + Send\n}`)],
  ["TraitMethodDecl", M(`trait T {\n  fn a(self) -> i64\n  fn b(self) -> i64 {\n    return 1\n  }\n}`)],
  ["ImplDecl", M(`impl<T> Vec<T> {\n  fn len(self) -> i64 {\n    return 0\n  }\n}\nimpl Show for Point {\n  fn show(self) -> String {\n    return "p"\n  }\n}`)],
  // ---- A.3 函数、参数与契约
  ["FnDecl", M(`fn add(a: i64, b: i64) -> i64 {\n  return a + b\n}`)],
  ["FnHeader", M(`fn f(a: i64) -> i64 requires a > 0 ensures result > 0 {\n  return a\n}`)],
  ["ParamList", M(`fn f(a: i64, b: String, ...rest: i64) {}`)],
  ["Param", M(`fn f(mut a: i64, own s: String, d: i64 = 3) {}\nimpl S {\n  fn m(mut self) {}\n}`)],
  ["ParamMode", M(`fn f(mut a: i64, own b: i64) {}`)],
  ["VariadicParam", M(`fn f(...args: i64) {}`)],
  ["ReturnSpec", M(`fn f() -> i64 ! LexError {\n  return 1\n}`)],
  ["ErrorSpec", M(`fn a() -> i64 ! (LexError | IoError) {\n  return 1\n}\nfn b() -> i64! {\n  return 2\n}`)],
  ["MaskClause", M(`fn f() -> i64 mask [Sync, AllocNative] {\n  return 0\n}`)],
  ["ContractClause", M(`fn f(x: i64) -> i64 requires x > 0 else 0 ensures result >= x {\n  return x\n}`)],
  // ---- A.4 类型表达式
  ["TypeParams", M(`fn f<T: Clone + Send, U>(x: T, y: U) -> T {\n  return x\n}`)],
  ["TypeParam", M(`fn f<T>(x: T) {}`)],
  ["TraitBounds", M(`trait A {\n  type T: Clone + Send + Sync\n}`)],
  ["TypeExpr", M(`fn f(x: i64?) {}`)],
  ["BaseType", M(`fn f(a: *i64, b: *in(arena) Node, cc: ^Node, d: weak ^Node, e: [4]i64, f: []i64, g: dyn Show, h: mut dyn Show, i: *dyn Show, t: (i64, bool), cb: *fn(i64) -> i64, p: Iterator.Item) {}`)],
  ["TypePath", M(`fn f(v: std::vec::Vec<i64>) {}`)],
  ["TypeList", M(`fn f(v: Vec<(i64, bool), String>) {}`)],
  ["ScalarType", M(`fn f(a: i8, b: u128, cc: f64, d: bool, e: char, s: str, g: String, h: literal) -> void {}`)],
  // ---- A.5 语句与控制流
  ["Block", M(`fn f() -> i64 {\n  42\n}`)],
  ["Stmt", FN(`var a = 1\na += 1`)],
  ["ValStmt", FN(`val x = 1\nval own y = x\nval Point { a, b: 0 } = p`)],
  ["VarStmt", FN(`var y: i64 = 0`)],
  ["AssignStmt", FN(`a.b[0] += 1\nx = 2`)],
  ["AssignOp", FN(`a += 1\na -= 1\na *= 2\na /= 2\na %= 2\na = 0`)],
  ["LValue", FN(`a.b[1].cc = 3`)],
  ["GuardStmt", M(`fn f(x: i64?) -> i64 {\n  guard x is Some(v) else {\n    return 0\n  }\n  return v\n}`)],
  ["ForStmt", FN(`:outer for own k, v in own map {\n  break :outer\n}\nfor i in 0..10 {\n}`)],
  ["WhileStmt", FN(`:w while x < 10 {\n  continue :w\n}`)],
  ["Label", FN(`:outer for i in xs {\n  break :outer\n}`)],
  ["ReturnStmt", M(`fn f() -> i64 {\n  return 1\n}\nfn g() {\n  return\n}`)],
  ["RaiseStmt", FN(`raise LexError::Eof`)],
  ["YieldStmt", M(`iter fn gen(n: i64) -> i64 {\n  for i in 0..n {\n    yield i\n  }\n}`)],
  ["BreakStmt", FN(`for i in xs {\n  break\n}\n:outer for i in xs {\n  break :outer\n}`)],
  ["ContinueStmt", FN(`while true {\n  continue\n}`)],
  ["MaskStmt", FN(`mask [Sync] {\n  x += 1\n}`)],
  ["UncheckStmt", FN(`uncheck (foo, bar) {\n  foo()\n}`)],
  ["ExprStmt", FN(`foo(1, 2);\nbar()`)],
  // ---- A.6 表达式、模式与闭包
  ["Expr", EX(`1 + 2`)],
  ["CatchExpr", FN(`val a = mayFail() catch e {\n  return 0\n}\nval b = mayFail() catch 42`)],
  ["PipeExpr", EX(`src |> len(_)`)],
  ["PipeRhs", EX(`src |> len(_) |> add(1, _)`)],
  ["PipeArg", EX(`src |> add(1, y: _) |> f(_)`)],
  ["NullCoalesceExpr", EX(`a ?? 0 ?? b`)],
  ["CoalesceRhs", M(`fn f(x: i64?) -> i64 {\n  val a = x ?? return 0\n  for i in xs {\n    val b = x ?? break\n    val cc = x ?? continue\n  }\n  return a\n}`)],
  ["LogicOrExpr", EX(`a || b || cc`)],
  ["LogicAndExpr", EX(`x is Some(v) && v > 0`)],
  ["CompareExpr", EX(`a == b\nval cc = 1`)],
  ["RangeExpr", EX(`0..10\nval b = 0..=9`)],
  ["BitOrExpr", EX(`a | b ^ cc`)],
  ["BitAndExpr", EX(`a & b`)],
  ["ShiftExpr", EX(`a << 2 >> 1`)],
  ["AddExpr", EX(`a + b - cc`)],
  ["MulExpr", EX(`a * b / cc % d`)],
  ["UnaryExpr", EX(`-x + !flag + ~bits`)],
  ["AllocLiteral", EX(`^Point { x: 1, y: 2 }\nval b = *Node { v: 0 }\nval cc = *in(local) Node { v: 0 }\nval d = *in(arena) Node { v: 0 }`)],
  ["PostfixExpr", EX(`a.b[0](1, 2)?.cc?`)],
  ["PostfixOp", EX(`task.await\nval b = a.b\nval cc = a[0]\nval d = f(1)\nval e = x?.y\nval g = z?`)],
  ["ArgList", EX(`f(1, name: 2, 3)`)],
  ["Arg", EX(`f(label: 42)`)],
  ["CallExpr", EX(`f(x)(y)`)],
  ["PrimaryExpr", M(`impl S {\n  fn f(self, x: i64) -> i64 requires x > 0 ensures result > old(x) {\n    val a = null\n    val b = (1, 2)\n    return self.x\n  }\n}`)],
  ["Literal", EX(`true\nval b = false\nval cc = 1_000\nval d = 0xFF\nval e = 1.5e-3\nval f = "s"\nval g = 'x'`)],
  ["ArrayLit", EX(`[1, 2, 3]`)],
  ["StructInitExpr", EX(`Point { x: 1, y }`)],
  ["FieldInitList", EX(`Point { x: 1, y: 2 }`)],
  ["FieldInit", EX(`Point { x, y: 2 }`)],
  ["IfExpr", EX(`if cc { 1 } else if d { 2 } else { 3 }`)],
  ["MatchExpr", EX(`match x {\n  Some(v) if v > 0 -> v\n  _ -> 0\n}`)],
  ["MatchArm", EX(`match x {\n  0 -> 1\n  Point { a, b: 2 } -> a\n  _ -> {\n    3\n  }\n}`)],
  ["ClosureExpr", EX(`fn(x: i64) => x + 1\nval b = fn[cc](y: i64) -> i64 {\n  return cc + y\n}\nval d = ^fn[own s]() => 0\nval e = *in(local) fn() => 0`)],
  ["CaptureList", EX(`fn[own a, mut b, copy cc = 1]() => a`)],
  ["CaptureItem", EX(`fn[copy x, own y = foo()]() => x`)],
  ["Pattern", EX(`match x {\n  _ -> 0\n}\nval a = match y {\n  0 -> 0\n  null -> 1\n  val v -> v\n  own w -> 0\n  Some(s) -> s\n  Point { px, py: 0 } -> px\n  some(z) -> z\n  ok(o) -> o\n  err(e) -> 0\n}`)],
  ["PatternList", EX(`match x {\n  Pair(a, b) -> a\n  _ -> 0\n}`)],
  ["FieldPatternList", EX(`match x {\n  Point { x, own y, z: 0 } -> x\n  _ -> 0\n}`)],
  ["FieldPattern", EX(`match x {\n  Point { val a, b: _ } -> a\n  _ -> 0\n}`)],
  // ---- A.7 @spin 元编程与 .jni 验收测试
  ["SpinDecl", M(`@spin fn gen(x: i64) -> i64 {\n  return x\n}\n@spin dsl rules {\n  foo => bar { baz }\n}`)],
  ["SpinExpr", EX(`@spin if cond {\n  1\n} else {\n  2\n}\nval b = @spin expr {\n  3\n}`)],
  ["BlueprintTest", M(`fn add(a: i64, b: i64) -> i64 {\n  return a + b\n}\nadd(1, 2) => 3\nbomb() => err(LexError)\ntest "smoke" {\n  val x = 1\n}`)],
];

/** A.8 词法元素（由 tests/lexer 的语料覆盖，parser 层不重复） */
const LEXICAL_PRODUCTIONS = new Set(["IntLit", "FloatLit", "StringLit", "CharLit", "EscapeSeq", "Ident"]);

function parse(src: string, file: string): { ast: ModuleFile; diagnostics: ParseDiagnostic[] } {
  const lr = lex(src, file);
  const pr = parseTokens(lr.tokens, file);
  return {
    ast: pr.file,
    diagnostics: [
      ...lr.diagnostics.map((d) => ({ message: `[词法] ${d.message}`, span: d.span })),
      ...pr.diagnostics,
    ],
  };
}

const fmtDiags = (ds: readonly ParseDiagnostic[]): string =>
  ds.map((d) => `${d.message} @${d.span.startLine}:${d.span.startCol}`).join("\n");

// ---- 正例 1：覆盖表完备性（105 条产生式无一遗漏） ---------------------------
test("覆盖表条目 = 105 条产生式全集（A.8 六条词法元素豁免）", () => {
  const all = new Set(PRODUCTIONS.map((p) => p.name));
  assert.equal(all.size, 105);
  const covered = new Set(COVERAGE.map(([n]) => n));
  for (const [name] of COVERAGE) {
    assert.ok(all.has(name), `覆盖表条目 ${name} 不是附录 A 产生式名`);
    assert.ok(!LEXICAL_PRODUCTIONS.has(name), `词法产生式 ${name} 不应出现在覆盖表`);
  }
  const missing = [...all].filter((n) => !covered.has(n) && !LEXICAL_PRODUCTIONS.has(n));
  assert.deepEqual(missing, [], `以下产生式缺少正例片段：${missing.join(", ")}`);
  assert.deepEqual([...LEXICAL_PRODUCTIONS].filter((n) => !all.has(n)), [], "A.8 豁免集必须全在附录 A 中");
});

test("覆盖表每条产生式均在生成式注册表 covers 中登记", () => {
  for (const [name] of COVERAGE) {
    assert.ok(coveredProductions.has(name), `产生式 ${name} 未被任何特性 covers 登记`);
  }
});

// ---- 正例 2：覆盖表 99 个片段全部零诊断解析 ---------------------------------
test("覆盖表 99 个正例片段全部零诊断", () => {
  const failures: string[] = [];
  for (const [name, src] of COVERAGE) {
    const { ast, diagnostics } = parse(src, `<${name}>`);
    if (diagnostics.length > 0) failures.push(`${name}:\n${fmtDiags(diagnostics)}`);
    else assert.ok(ast.items.length > 0 || ast.module !== null, `${name} 应解析出至少一个节点`);
  }
  assert.deepEqual(failures, [], failures.join("\n\n"));
});

// ---- 正例 3：deferred 构造可解析（^T{...} / .await / iter fn / fn[own x] / dyn / *in）
test("deferred 构造解析出对应 AST 节点", () => {
  const src = M(
    `fn f(cb: *fn(i64) -> i64, d: dyn Show, w: weak ^Node) -> i64 {\n` +
      `  val heap = ^Point { x: 1 }\n` +
      `  val native = *in(arena) Node { v: 0 }\n` +
      `  val done = task.await\n` +
      `  val cl = fn[own w](x: i64) => x\n` +
      `  return 0\n` +
      `}\n` +
      `iter fn gen(n: i64) -> i64 {\n  yield n\n}`,
  );
  const { ast, diagnostics } = parse(src, "<deferred>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  for (const k of ["AllocLiteralExpr", "AwaitExpr", "YieldStmt", "ClosureExpr", "CaptureItem", "TypeDyn", "TypeFn", "TypeCaret"]) {
    assert.ok((kinds.get(k) ?? 0) > 0, `缺少 ${k} 节点`);
  }
  const iter = ast.items.find((d) => d.kind === "FnDecl" && d.name === "gen");
  assert.ok(iter && iter.kind === "FnDecl" && iter.isIter, "gen 应是 iter fn");
});

// ---- 正例 4：全构造语料 full_constructs.jn 零诊断 ----------------------------
test("语料 full_constructs.jn：零诊断，关键节点齐全", () => {
  const file = join(corpusDir, "full_constructs.jn");
  const { ast, diagnostics } = parse(readFileSync(file, "utf8"), file);
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  for (const k of [
    "ModuleDecl", "ImportDecl", "ImportCDecl", "ErrorDecl", "EnumDecl", "StructDecl",
    "InvariantClause", "DelegateClause", "TraitDecl", "AssocTypeDecl", "ImplDecl",
    "RequiresClause", "EnsuresClause", "GuardStmt", "ForStmt", "WhileStmt", "MatchExpr",
    "ClosureExpr", "AllocLiteralExpr", "PipeExpr", "MaskStmt", "UncheckStmt", "YieldStmt",
    "TypeDyn", "TypeStar", "TypeCaret", "TypeFn", "BreakStmt",
  ]) {
    assert.ok((kinds.get(k) ?? 0) > 0, `full_constructs.jn 缺少 ${k} 节点`);
  }
});

// ---- 正例 5：sample.jni 双区经 fence 管线零诊断 ------------------------------
test("语料 sample.jni：jenny_decl / jenny_test 双区提取并零诊断解析", () => {
  const file = join(corpusDir, "sample.jni");
  const { segments, diagnostics: fenceDiags } = extractSegments(readFileSync(file, "utf8"), file);
  assert.deepEqual(fenceDiags, []);
  assert.deepEqual(segments.map((s) => s.fenceKind), ["jenny_decl", "jenny_test"]);
  const [declSeg, testSeg] = segments;
  const decl = parse(declSeg.code, file);
  assert.deepEqual(decl.diagnostics, [], fmtDiags(decl.diagnostics));
  assert.deepEqual(
    decl.ast.items.map((d) => d.kind),
    ["ErrorDecl", "FnDecl", "FnDecl"],
  );
  const tst = parse(testSeg.code, file);
  assert.deepEqual(tst.diagnostics, [], fmtDiags(tst.diagnostics));
  assert.deepEqual(
    tst.ast.items.map((d) => d.kind),
    ["BlueprintAssert", "BlueprintAssert", "BlueprintAssert", "BlueprintTestBlock"],
  );
  const errAssert = tst.ast.items[2];
  assert.ok(errAssert.kind === "BlueprintAssert" && errAssert.errorType !== null, "第三条断言应为 err(E) 形态");
});

// ---- 反例 1：非法 token 序列 → 带 span 诊断 ----------------------------------
test("反例：非法 token 序列产出带 span 的诊断", () => {
  const { diagnostics } = parse(M(`fn f( -> i64 {}`), "<bad1>");
  assert.ok(diagnostics.length > 0, "应产出诊断");
  const d = diagnostics[0];
  assert.ok(d.span.startLine >= 2 && d.span.startCol >= 1, `span 应定位到 fn 头内部，实际 ${d.span.startLine}:${d.span.startCol}`);
});

test("反例：val 缺少初始化表达式 → 诊断指向 `=` 之后", () => {
  const { diagnostics } = parse(M(`fn f() {\n  val x =\n}`), "<bad2>");
  assert.ok(diagnostics.length > 0);
  assert.equal(diagnostics[0].span.startLine, 4); // `=` 续行（规则①），错误落在下一行 `}`
});

test("反例：类型位置出现语句关键字 → 诊断", () => {
  const { diagnostics } = parse(M(`fn f(x: return) {}`), "<bad3>");
  assert.ok(diagnostics.length > 0);
});

// ---- 反例 2：错误恢复 —— 多诊断收集，好声明存活 -------------------------------
test("反例：两个坏声明 + 一个好声明 → ≥2 诊断且好声明仍在 AST", () => {
  const src = M(
    `fn broken1( -> {}\n` +
      `struct Broken2 {\n  x: \n}\n` +
      `fn good(a: i64) -> i64 {\n  return a\n}`,
  );
  const { ast, diagnostics } = parse(src, "<bad4>");
  assert.ok(diagnostics.length >= 2, `应收集 ≥2 条诊断，实际 ${diagnostics.length} 条：${fmtDiags(diagnostics)}`);
  const good = ast.items.find((d) => d.kind === "FnDecl" && d.name === "good");
  assert.ok(good, "恢复后好声明 good 应解析成功");
  const lines = new Set(diagnostics.map((d) => d.span.startLine));
  assert.ok(lines.size >= 2, "多条诊断应定位到不同行（非同点重复）");
});

test("反例：块内坏语句恢复后，后续语句与块尾值仍解析", () => {
  const src = M(`fn f() -> i64 {\n  val = 1\n  val y = 2\n  y\n}`);
  const { ast, diagnostics } = parse(src, "<bad5>");
  assert.ok(diagnostics.length >= 1);
  const fn = ast.items.find((d) => d.kind === "FnDecl");
  assert.ok(fn && fn.kind === "FnDecl" && fn.body !== null && fn.body.tail !== null, "块尾值 y 应保留");
});

// ---- CLI 冒烟：node src/jenny.ts parse（human + --ai-json） ------------------
test("CLI：parse full_constructs.jn 人类可读输出零诊断退出 0", () => {
  const out = execFileSync(
    process.execPath,
    [join(compilerDir, "src", "jenny.ts"), "parse", join(corpusDir, "full_constructs.jn")],
    { cwd: compilerDir, encoding: "utf8" },
  );
  assert.ok(out.includes("零诊断通过"), out);
  assert.ok(out.includes("FnDecl classify"), out);
});

test("CLI：parse sample.jni --ai-json 输出可解析 JSON 且段信息完整", () => {
  const out = execFileSync(
    process.execPath,
    [join(compilerDir, "src", "jenny.ts"), "parse", join(corpusDir, "sample.jni"), "--ai-json"],
    { cwd: compilerDir, encoding: "utf8" },
  );
  const report = JSON.parse(out);
  assert.equal(report.diagnosticCount, 0);
  assert.deepEqual(report.segments.map((s: { fenceKind: string }) => s.fenceKind), ["jenny_decl", "jenny_test"]);
  assert.ok(report.segments[0].nodeKinds.FnDecl >= 2);
  assert.ok(report.segments[1].nodeKinds.BlueprintAssert >= 3);
});

test("CLI：非法文件退出码 1，--ai-json 诊断带映射后 span", () => {
  const bad = join(corpusDir, "bad_sample.jn");
  let status = 0;
  let out = "";
  try {
    out = execFileSync(process.execPath, [join(compilerDir, "src", "jenny.ts"), "parse", bad, "--ai-json"], {
      cwd: compilerDir,
      encoding: "utf8",
    });
  } catch (e) {
    status = (e as { status: number }).status;
    out = (e as { stdout: string }).stdout;
  }
  assert.equal(status, 1, "非法文件应退出 1");
  const report = JSON.parse(out);
  assert.ok(report.diagnosticCount > 0);
  assert.ok(report.segments[0].diagnostics[0].span.startLine >= 1);
});

console.log(`\n${passed} 个自检用例全部通过。`);
