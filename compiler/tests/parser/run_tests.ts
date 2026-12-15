// ============================================================================
// parser 层自检语料（C1.3）：node tests/parser/run_tests.ts
// 正例：附录 A 112 条产生式每条至少一个可解析片段（A.8 六条词法元素由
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
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { parseTokens, type ParseDiagnostic } from "../../src/frontend/rd_parser.ts";
import { countNodeKinds, type ModuleFile } from "../../src/frontend/surface_ast.ts";
import { astEquivalent, printModule } from "../../src/frontend/ast_printer.ts";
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

// 覆盖表数据已抽至 ./coverage_table.ts（c1_gate / 工具链共用）
import { COVERAGE, LEXICAL_PRODUCTIONS } from "./coverage_table.ts";

const M = (body: string) => `module t\n${body}\n`;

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

// ---- 正例 1：覆盖表完备性（157 条产生式无一遗漏；2026-12-15 S3-Spin-4 增 MetaIdent / SpinErrorStmt；此前 155：P-06 v2.2 P06-2 增 InterpStringExpr） ---------
test("覆盖表条目 = 157 条产生式全集（A.8 词法元素豁免）", () => {
  const all = new Set(PRODUCTIONS.map((p) => p.name));
  assert.equal(all.size, 157);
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

// ---- 正例 2：覆盖表 100 个片段全部零诊断解析 ---------------------------------
test("覆盖表 100 个正例片段全部零诊断", () => {
  const failures: string[] = [];
  for (const [name, src] of COVERAGE) {
    const { ast, diagnostics } = parse(src, `<${name}>`);
    if (diagnostics.length > 0) failures.push(`${name}:\n${fmtDiags(diagnostics)}`);
    else assert.ok(ast.items.length > 0 || ast.module !== null, `${name} 应解析出至少一个节点`);
  }
  assert.deepEqual(failures, [], failures.join("\n\n"));
});

// ---- 正例 3：deferred 构造可解析（new gc T{...} / .await / iter fn / fn[own x] / dyn / heap fn）
test("deferred 构造解析出对应 AST 节点", () => {
  const src = M(
    `fn f(cb: heap fn(i64) -> i64, d: dyn Show, w: gc(weak) Node) -> i64 {\n` +
      `  val heap = new gc Point { x: 1 }\n` +
      `  val done = task.await\n` +
      `  val cl = fn[own w](x: i64) => x\n` +
      `  return 0\n` +
      `}\n` +
      `iter fn gen(n: i64) -> i64 {\n  yield n\n}`,
  );
  const { ast, diagnostics } = parse(src, "<deferred>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  for (const k of ["NewExpr", "AwaitExpr", "YieldStmt", "ClosureExpr", "CaptureItem", "TypeDyn", "TypeFn", "TypeRef"]) {
    assert.ok((kinds.get(k) ?? 0) > 0, `缺少 ${k} 节点`);
  }
  const iter = ast.items.find((d) => d.kind === "FnDecl" && d.name === "gen");
  assert.ok(iter && iter.kind === "FnDecl" && iter.isIter, "gen 应是 iter fn");
});

test("栈闭包接口类型 fn(A) -> B：TypeFn（无 RefCtor 包裹），返回 B? 归返回类型，不触发门禁", () => {
  const { ast, diagnostics } = parse(M(`fn apply(f: fn(i64) -> i64?, x: i64) -> i64 {\n  return x\n}`), "<stack-fn>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const decl = ast.items[0];
  assert.ok(decl.kind === "FnDecl");
  const t = decl.params[0];
  const ty = t.type;
  assert.ok(ty !== null && ty.kind === "TypeFn", "形参应是栈闭包 TypeFn");
  assert.ok(ty.ret.type.kind === "TypeNullable", "fn(A) -> B? 的 ? 属于返回类型（提案 §3 P3 第 3 条）");
  assert.deepEqual(featureGate(ast), [], "栈闭包类型是 MVP 构造");
});

test("RefCtor 可空挂载：heap? T = Option<heap T>，heap T? = heap Option<T>（P3）", () => {
  const { ast, diagnostics } = parse(M(`fn f(a: heap? Node, b: heap Node?, c: shared(mutex, weak)? Node) {}`), "<refctor>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const decl = ast.items[0];
  assert.ok(decl.kind === "FnDecl");
  const [a, b, c] = decl.params.map((p) => p.type);
  assert.ok(a !== null && a.kind === "TypeNullable" && a.inner.kind === "TypeRef" && a.inner.ctor === "heap");
  assert.ok(b !== null && b.kind === "TypeRef" && b.inner.kind === "TypeNullable");
  assert.ok(c !== null && c.kind === "TypeNullable" && c.inner.kind === "TypeRef" && c.inner.params.join(",") === "mutex,weak");
});

test("构造器参数表错误给出针对性诊断：shared 参数顺序 / 第二参数非 weak / 参数写错构造器", () => {
  const order = parse(M(`fn f(a: shared(weak, mutex) Node) {}`), "<order>").diagnostics;
  assert.ok(order.some((d) => d.message.includes("Mode 在前")), fmtDiags(order));
  const second = parse(M(`fn f(a: shared(mutex, rwlock) Node) {}`), "<second>").diagnostics;
  assert.ok(second.some((d) => d.message.includes("第二参数只能是")), fmtDiags(second));
  const misplaced = parse(M(`fn f(a: heap(weak) Node) {}`), "<misplaced>").diagnostics;
  assert.ok(misplaced.some((d) => d.message.includes("`heap` 不接受构造器参数")), fmtDiags(misplaced));
  const wrongParam = parse(M(`fn f(a: gc(mut) Node) {}`), "<wrong>").diagnostics;
  assert.ok(wrongParam.some((d) => d.message.includes("只接受 `gc(weak)`")), fmtDiags(wrongParam));
});

test("值命名空间不保留域词：heap / gc / weak / c 可作标识符，.weak() 可作方法名", () => {
  const src = M(
    `fn f(c: i64) -> i64 {\n` +
      `  val heap = PriorityQueue.new()\n` +
      `  heap.push(c)\n` +
      `  val weak = obj.weak()\n` +
      `  val gc = new heap Node { v: 1 }\n` +
      `  return c\n` +
      `}`,
  );
  const { ast, diagnostics } = parse(src, "<names>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  assert.equal(kinds.get("NewExpr"), 1, "只有 new heap Node { ... } 是对象创建");
});

test("类型命名空间保留域词：struct heap / 泛型形参 shared 报诊断", () => {
  const d1 = parse(M(`struct heap {\n  x: i64\n}`), "<s>").diagnostics;
  assert.ok(d1.some((d) => d.message.includes("类型命名空间保留")), fmtDiags(d1));
  const d2 = parse(M(`fn f<shared>(x: i64) {}`), "<g>").diagnostics;
  assert.ok(d2.some((d) => d.message.includes("类型命名空间保留")), fmtDiags(d2));
});

test("嵌套泛型 >> 闭合与无品牌 Arena：Vec<Vec<i64>> / BumpArena / arena Node", () => {
  const { ast, diagnostics } = parse(M(`fn f(v: Vec<Vec<i64>>, mut a: BumpArena, n: arena Node) -> shared Atomic<i64> {\n  return x.as<Vec<i64>>()\n}`), "<nest>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  assert.equal(kinds.get("TypeRef"), 2);
});

test("arena(mut) 往返打印；P-35 移除品牌后 BumpArena<'a> / arena('a) / arena(mut, 'a) 各恰报 1 条词法 E0105 且零级联解析错", () => {
  const { ast, diagnostics } = parse(M(`fn f(a: arena(mut) Cell, n: arena Node) {}`), "<arena>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const out = printModule(ast);
  assert.ok(out.includes("arena(mut) Cell") && out.includes("arena Node"), out);
  for (const [label, code] of [
    ["BumpArena<'a>", M(`fn f(a: BumpArena<'a>) {}`)],
    ["arena('a) Node", M(`fn f(n: arena('a) Node) {}`)],
    ["arena(mut, 'a) Cell", M(`fn f(c: arena(mut, 'a) Cell) {}`)],
    ["arena('a, mut) Cell", M(`fn f(c: arena('a, mut) Cell) {}`)],
  ] as const) {
    const r = parse(code, `<${label}>`);
    assert.equal(r.diagnostics.length, 1, `${label} 应恰报 1 条迁移诊断，实际：${fmtDiags(r.diagnostics)}`);
    assert.ok(r.diagnostics[0]!.message.includes("P-35"), fmtDiags(r.diagnostics));
  }
});

test("import c 仅在其后为字符串时是 C 导入；import c.x 是普通模块路径", () => {
  const { ast, diagnostics } = parse(`module t\nimport c "libfoo.so" as foo\nimport c.util\n`, "<importc>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  assert.deepEqual(ast.items.map((d) => d.kind), ["ImportCDecl", "ImportDecl"]);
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
    "ClosureExpr", "NewExpr", "PipeExpr", "MaskStmt", "UncheckStmt", "YieldStmt",
    "TypeDyn", "TypeRef", "TypeFn", "BreakStmt",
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

// ---- 正例 6：.as<T>() / .try_as<T>() 显式转换（C1.4 回填，MVP） --------------
test("正例：.as/.try_as 解析为 CastExpr；`m.try_as < n` 消歧为比较而非 cast", () => {
  const src = M(
    `fn f(x: i64, m: i64, n: i64) -> i64 {\n` +
      `  val a = x.as<i64>()\n` +
      `  val b = x.try_as<u8>()?\n` +
      `  val cmp = m.try_as < n\n` +
      `  return a\n}`,
  );
  const { ast, diagnostics } = parse(src, "<cast>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  assert.equal(kinds.get("CastExpr"), 2, "应有 2 个 CastExpr（as + try_as 各一）");
  const fn = ast.items[0];
  assert.ok(fn.kind === "FnDecl" && fn.body !== null);
  const cmpStmt = fn.body.stmts[2];
  assert.ok(cmpStmt.kind === "ValStmt", "第三句应是 val 绑定");
  const cmp = cmpStmt.value;
  assert.ok(
    cmp.kind === "BinaryExpr" && cmp.op === "<" && cmp.left.kind === "FieldExpr" && cmp.left.name === "try_as",
    "`m.try_as < n` 应解析为 FieldExpr(try_as) < n 的比较，而非 cast",
  );
});

// ---- 反例 1：非法 token 序列 → 带 span 诊断 ----------------------------------
// ---- 1C 文法缺口（2026-10-25）-------------------------------------------------
test("1C 正例：async fn / 接口类型参数模式 / T ! E 实参 / static / 成员逗号与尾逗号 / 闭包省略参数类型", () => {
  const src = M(
    `pub async fn scope(body: fn(mut FiberScope) -> void ! TaskError) -> void ! TaskError {}\n` +
      `fn spawn(own f: Fiber<void ! AnyError>, c: CompletionSender<i64 ! (IoError | NetError)>) {}\n` +
      `static MAX: i64 = 1024\n` +
      `struct P { x: i64, y: i64, }\n` +
      `enum E { A, B, }\n` +
      `fn g(xs: []i64) -> i64 {\n  return reduce(xs, fn(acc, x) => acc + x)\n}`,
  );
  const { ast, diagnostics } = parse(src, "<1c-pos>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const scope = ast.items.find((d) => d.kind === "FnDecl" && d.name === "scope");
  if (scope === undefined || scope.kind !== "FnDecl") throw new Error("缺少 scope 声明");
  assert.ok(scope.isAsync, "scope 应是 async fn");
  const ty = scope.params[0].type;
  assert.ok(ty !== null && ty.kind === "TypeFn" && ty.paramModes[0] === "mut", "接口类型参数模式 mut");
  const kinds = countNodeKinds(ast);
  for (const k of ["TypeResult", "StaticDecl"]) assert.ok((kinds.get(k) ?? 0) > 0, `缺少 ${k} 节点`);
  const gate = featureGate(ast);
  assert.ok(gate.some((g) => g.production === "FnHeader" && g.message.includes("async")), "async fn 须报 E0109");
  assert.ok(!gate.some((g) => g.production === "StaticDecl"), "static 常量是 MVP 构造");
});

test("1C 反例：属性按 next/09 校验（未登记 / 退役 / 位置 / 参数形态），vnext 属性走 E0109 门禁", () => {
  const cases: [string, string][] = [
    [`@foo fn f() {}`, "未在 next/09 登记"],
    [`@derive(Eq) struct S {}`, "已退役"],
    [`@tls fn f() {}`, "不能附着在此处"],
    [`@safe fn f() {}`, "参数形态不符"],
    [`@apply fn f() {}`, "保留名"],
  ];
  for (const [body, want] of cases) {
    const { diagnostics } = parse(M(body), "<1c-attr>");
    assert.ok(
      diagnostics.some((d) => d.code === "E0112_UNKNOWN_ATTRIBUTE" && d.message.includes(want)),
      `${body} 应报 E0112（${want}）：\n${fmtDiags(diagnostics)}`,
    );
  }
  const ok = parse(M(`@safe("guard 随会话表归还")\npub fn f() {}\n@tls static C: i64 = 0`), "<1c-attr-ok>");
  assert.deepEqual(ok.diagnostics, [], fmtDiags(ok.diagnostics));
  const fn = ok.ast.items[0];
  assert.ok(fn.kind === "FnDecl" && fn.attrs.length === 1 && fn.vis === "pub", "属性在可见性之前");
  assert.equal(featureGate(ok.ast).filter((g) => g.production === "Attribute").length, 1, "只有 @tls 仍为 vnext（@safe 随 S2.2-2 转现行，门禁放开）");
});

test("1C 反例：具名函数形参仍须写类型；static 须写类型与初始化式", () => {
  for (const body of [`fn f(a) {}`, `static X = 1`, `static X: i64`]) {
    const { diagnostics } = parse(M(body), "<1c-neg>");
    assert.ok(diagnostics.length > 0, `${body} 应报诊断`);
  }
});

// ---- 错误类型补充 E1 / E3（2026-10-25）--------------------------------------------
test("E1：some / ok / err 是上下文关键字——可作 catch 绑定与变量名，后跟 ( 时仍是模式 / 构造", () => {
  const src = M(
    `fn f(o: i64?) -> i64 {\n` +
      `  val err: i64 = 1\n` +
      `  val v: i64 = load() catch err {\n    return err.error_code()\n  }\n` +
      `  if o is some(x) {\n    return x\n  }\n` +
      `  return v + err\n}`,
  );
  const { ast, diagnostics } = parse(src, "<e1>");
  assert.deepEqual(diagnostics, [], fmtDiags(diagnostics));
  const kinds = countNodeKinds(ast);
  assert.ok((kinds.get("CatchExpr") ?? 0) === 1 && (kinds.get("PatternSome") ?? 0) === 1);
});

test("E3：错误变体文案 = \"…\"；enum 变体写文案报诊断", () => {
  const ok = parse(M(`pub error IoError {\n  TimedOut(i64) = "操作超时"\n  NotFound { path: String } = "文件不存在"\n}`), "<e3>");
  assert.deepEqual(ok.diagnostics, [], fmtDiags(ok.diagnostics));
  const decl = ok.ast.items[0];
  assert.ok(decl.kind === "ErrorDecl" && decl.variants[1].message === '"文件不存在"');
  const bad = parse(M(`enum Color {\n  Red = "红"\n}`), "<e3-neg>");
  assert.ok(bad.diagnostics.some((d) => d.message.includes("只有 `error` 变体")), fmtDiags(bad.diagnostics));
});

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

test("反例：`.as<>()` 空类型实参 → 诊断", () => {
  const { diagnostics } = parse(M(`fn f(x: i64) {\n  val v = x.as<>()\n}`), "<bad-cast1>");
  assert.ok(diagnostics.length > 0, "空类型实参应产出诊断");
});

test("反例：`.as<i64>` 缺少空实参列表 `()` → 诊断", () => {
  const { diagnostics } = parse(M(`fn f(x: i64) {\n  val v = x.as<i64>\n}`), "<bad-cast2>");
  assert.ok(diagnostics.length > 0, "缺少 `()` 应产出诊断");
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
test("CLI：parse full_constructs.jn --allow-vnext 人类可读输出零诊断退出 0", () => {
  // full_constructs.jn 故意含 deferred 构造（gc T{...}/iter fn/dyn/delegate 等）：
  // 默认门禁下 exit 1 且报 E0109（门禁正反例归 c1_gate），此处走旁路验证纯解析。
  const out = execFileSync(
    process.execPath,
    [join(compilerDir, "src", "jenny.ts"), "parse", join(corpusDir, "full_constructs.jn"), "--allow-vnext"],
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

test("打印器往返（台账 D26，P-27）：类型打印后再解析得到同一个 AST；裸写的 []T? 首次解析报 W0304（按产生式次数），打印出来的写法再解析零诊断", () => {
  // [类型写法, 首次解析的 W0304 次数]：次数按 P-27 NS-4 的产生式口径——元素由后缀 ? 直接产出才报，括号包住 T? 或前缀 []? 产出的不报
  const types: readonly (readonly [string, number])[] = [
    ["([]i64)?", 0], ["[]i64?", 1], ["([3]u8)?", 0], ["[3]u8?", 1], ["(fn(i64) -> i64)?", 0], ["fn(i64?) -> i64?", 0], ["([]i64?)?", 1], ["(i64?)?", 0],
    ["heap? Node", 0], ["heap Node?", 0], ["heap ([]i64)?", 0], ["[]heap? Node", 0], ["([](i64?))?", 0], ["(i64, bool?)?", 0], ["dyn Show?", 0], ["Vec<([]u8)?>", 0],
    ["[]([]u8)?", 1], ["([][]u8)?", 0], ["[3]([]u8)?", 1], ["(Vec<i64>)?", 0],
    // P-27 新写法与组合
    ["[]? i64", 0], ["[3]? u8", 0], ["[][]? u8", 0], ["[]? []u8", 0], ["[]? i64?", 1], ["[][]? u8?", 1], ["[]? (u8?)", 0], ["[][]? (u8?)", 0],
    ["[](i64, i64)?", 1], ["[]((i64, i64)?)", 0], ["[](([]u8)?)", 0], ["[]((fn(i64) -> i64)?)", 0], ["[](fn(i64) -> i64)?", 1], ["[](i64?)", 0], ["[3](i64?)", 0],
  ];
  for (const [ty, warns] of types) {
    const src = M(`fn f(a: ${ty}) {}`);
    const first = parse(src, "<rt1>");
    assert.deepEqual(first.diagnostics.filter((d) => d.code !== "W0304_AMBIGUOUS_NULLABLE_ELEMENT"), [], `${ty}：${fmtDiags(first.diagnostics)}`);
    assert.equal(first.diagnostics.length, warns, `${ty}：W0304 应 ${warns} 次：${fmtDiags(first.diagnostics)}`);
    const printed = printModule(first.ast);
    const second = parse(printed, "<rt2>");
    assert.deepEqual(second.diagnostics, [], `${ty} 打印成 ${printed}：${fmtDiags(second.diagnostics)}`);
    assert.ok(astEquivalent(first.ast, second.ast), `${ty} 往返后 AST 不同：打印成\n${printed}`);
  }
  // 打印结果：可空切片 / 数组显示前缀形（与 heap? T 同构），元素可空显示 [](T?)；不能退化成另一个类型
  const printedOf = (ty: string): string => printModule(parse(M(`fn f(a: ${ty}) {}`), "<p>").ast);
  const shows: readonly (readonly [string, string])[] = [
    ["([]i64)?", "a: []? i64"], ["[]? i64", "a: []? i64"], ["[]i64?", "a: [](i64?)"], ["([3]u8)?", "a: [3]? u8"], ["[3]u8?", "a: [3](u8?)"],
    ["[]([]u8)?", "a: [][]? u8"], ["[][]? u8?", "a: [][]? (u8?)"], ["[](fn(i64) -> i64)?", "a: []((fn(i64) -> i64)?)"], ["[]heap? Node", "a: []heap? Node"],
    ["[](i64, i64)?", "a: []((i64, i64)?)"],
  ];
  for (const [ty, want] of shows) assert.ok(printedOf(ty).includes(want), `${ty} 应打印成 ${want}：${printedOf(ty)}`);
  // 前缀可空与括号可空是同一棵语法树（`[]? T` 不加语法树标记）
  assert.ok(astEquivalent(parse(M("fn f(a: []? i64) {}"), "<a>").ast, parse(M("fn f(a: ([]i64)?) {}"), "<b>").ast));
  assert.ok(astEquivalent(parse(M("fn f(a: [3]? u8) {}"), "<a>").ast, parse(M("fn f(a: ([3]u8)?) {}"), "<b>").ast));
  // 数组构造头不接受 ?：[N]? T { … } 给针对性 E0105，不级联
  const head = parse(M("fn f() { val a = [3]? i64 { 1, 2, 3 } }"), "<h>").diagnostics.map((d) => d.code);
  assert.deepEqual(head, ["E0105_JN_PARSE_ERROR"], `构造头可空：${head.join(",")}`);
  // 构造头里元素由后缀 ? 直接产出同报 W0304；new stack 的操作数同
  const bare = parse(M("fn f(n: i64) { val a = [3]i64? { 1, null, 3 }\n val s = new stack [n]u8? { fill: null } }"), "<n>").diagnostics.map((d) => d.code);
  assert.deepEqual(bare, ["W0304_AMBIGUOUS_NULLABLE_ELEMENT", "W0304_AMBIGUOUS_NULLABLE_ELEMENT"], `构造头：${bare.join(",")}`);
});

test("P-28 打印器往返：前缀 * 表达式与递归左值打印后再解析得到同一个 AST（*p.f 与 (*p).f 的括号还原）", () => {
  const body = [
    "val a: i64 = *p",
    "val b: i64 = (*p).f + *p.f",
    "val c: Node = own *p",
    "foo(*p, mut *q)",
    "*p = v",
    "*p.next = v",
    "(*p).f = v",
    "(*p).f.g[1] = v",
    "*arr[i] = v",
    "*h.get_mut()?.f = v",
    "*(h.get_mut()?) = v",
    "*p += 1",
    "(*p).v += 2",
  ];
  const src = M(`fn f() {\n${body.map((l) => "  " + l).join("\n")}\n}`);
  const first = parse(src, "<d1>");
  assert.deepEqual(first.diagnostics, [], fmtDiags(first.diagnostics));
  const printed = printModule(first.ast);
  const second = parse(printed, "<d2>");
  assert.deepEqual(second.diagnostics, [], `打印成 ${printed}：${fmtDiags(second.diagnostics)}`);
  assert.ok(astEquivalent(first.ast, second.ast), `往返后 AST 不同：打印成\n${printed}`);
  assert.ok(printed.includes("(*p).f = v"), printed);
  assert.ok(printed.includes("*p.next = v"), printed);
  assert.ok(!printed.includes("(*p.next)"), printed);
});

test("P-32 打印器往返：约束别名 + 与 2B 混写（A | B + Tr）往返恒等，反向混写与非 TypePath 报 E0105", () => {
  const src = M(
    `pub type EH = Eq + Hash\n` +
      `pub type SmallHash = i32 | i64 + Hash\n` +
      `pub fn f<T: i32 | i64 + Hash>(x: T) -> T {\n  return x\n}`,
  );
  const first = parse(src, "<p32-1>");
  assert.deepEqual(first.diagnostics, [], fmtDiags(first.diagnostics));
  const printed = printModule(first.ast);
  const second = parse(printed, "<p32-2>");
  assert.deepEqual(second.diagnostics, [], `打印成 ${printed}：${fmtDiags(second.diagnostics)}`);
  assert.ok(astEquivalent(first.ast, second.ast), `往返后 AST 不同：打印成\n${printed}`);
  assert.ok(printed.includes("pub type EH = Eq + Hash"), printed);
  assert.ok(printed.includes("pub type SmallHash = i32 | i64 + Hash"), printed);
  assert.ok(printed.includes("<T: i32 | i64 + Hash>"), printed);
  for (const bad of [`type Bad1 = Hash + i32 | i64`, `type Bad2 = [2]i64 + Eq`, `fn g<T: Hash + i32 | i64>(x: T) {}`]) {
    const r = parse(M(bad), "<p32-neg>");
    assert.ok(r.diagnostics.length > 0 && r.diagnostics.some((d) => (!d.code || d.code.startsWith("E0105")) && d.message.includes("+")), `${bad} 应报 E0105`);
  }
});

test("FVM-1 打印器往返：while/for invariant/decreases、fn decreases 与 @verify/@trusted 往返恒等", () => {
  const src = M(
    `@verify("full")\n` +
      `struct Counter {\n  v: i64\n}\n` +
      `@verify("contracts")\n` +
      `@trusted("审计算法")\n` +
      `fn sum(n: i64) -> i64\n  requires n >= 0\n  decreases n, n + 1\n{\n` +
      `  var i: i64 = 0\n` +
      `  var acc: i64 = 0\n` +
      `  while i < n\n    invariant 0 <= i && i <= n\n    invariant acc >= 0\n    decreases n - i\n  {\n` +
      `    @trusted("已知不溢出")\n    acc = acc + i\n    i = i + 1\n  }\n` +
      `  for k in 0..n\n    invariant 0 <= k\n    decreases n - k\n  {\n` +
      `    acc = acc + k\n  }\n` +
      `  return acc\n}`,
  );
  const first = parse(src, "<fvm1-1>");
  assert.deepEqual(first.diagnostics, [], fmtDiags(first.diagnostics));
  const printed = printModule(first.ast);
  const second = parse(printed, "<fvm1-2>");
  assert.deepEqual(second.diagnostics, [], `打印成 ${printed}：${fmtDiags(second.diagnostics)}`);
  assert.ok(astEquivalent(first.ast, second.ast), `往返后 AST 不同：打印成\n${printed}`);
  assert.ok(printed.includes("invariant 0 <= i && i <= n"), printed);
  assert.ok(printed.includes("decreases n, n + 1"), printed);
  assert.ok(printed.includes("decreases n - i"), printed);
  assert.ok(printed.includes("decreases n - k"), printed);
});

test("FVM-2 CLI：jenny verify 懒加载入口对缺失目标返回退出码 1（含 --json VerificationReport）", () => {
  let status = 0;
  let out = "";
  try {
    out = execFileSync(process.execPath, [join(compilerDir, "src", "jenny.ts"), "verify", "--json", "demo.jn"], {
      cwd: compilerDir,
      encoding: "utf8",
    });
  } catch (e) {
    status = (e as { status: number }).status;
    out = (e as { stdout: string }).stdout;
  }
  assert.equal(status, 1, "FVM-2 verify 子命令对不存在的目标文件应返回退出码 1");
  const report = JSON.parse(out);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.status, "static_error");
  assert.equal(report.target, "demo.jn");
  assert.equal(report.errors[0]?.code, "FV_TARGET_NOT_FOUND");
});

test("P06-1 非 Literal 位置（import c / ErrorVariant / BlueprintTest）拒收反引号串报 E0105", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["import c", M("import c `libfoo.so` as foo")],
    ["ErrorVariant", M("error E {\n  Bad = `msg`\n}")],
    ["BlueprintTest", M("test `case` {\n  val x = 1\n}")],
  ];
  for (const [label, src] of cases) {
    const r = parse(src, `<p06-1-${label}>.jn`);
    assert.ok(
      r.diagnostics.some((d) => (d.code ?? "").startsWith("E0105") || d.message.includes("双引号")),
      `${label} 收到反引号串应报 E0105，实得：${fmtDiags(r.diagnostics)}`,
    );
  }
});

test("P06-1 打印器往返恒等（E8）：单/多行反引号串含换行、反斜杠、双引号、反引号、控制符与 emoji 往返 AST 全等", () => {
  const ctrl = "\x01\x1b\x7f";
  const src = M(
    `@verify(\`contracts\`)\n` +
      `@trusted(\`TCB: 含"引号"与\\反斜杠与\`\`反引号\`\`与中文\`)\n` +
      `fn f(s: str) -> literal {\n` +
      `  val a: literal = \`C:\\dir\\"a"\\\`\`ok\`\`\`\n` +
      `  val b: literal = \`${ctrl}中文🚀\`\n` +
      `  val m: literal = \`\n` +
      `    SELECT "id"\n` +
      `\n` +
      `    FROM t\n` +
      `  \`\n` +
      `  val k: i64 = match s {\n` +
      `    \`x\\y\` -> 1\n` +
      `    _ -> 0\n` +
      `  }\n` +
      `  return m\n` +
      `}`,
  );
  const first = parse(src, "<p06-rt-1>.jn");
  assert.deepEqual(first.diagnostics, [], fmtDiags(first.diagnostics));
  const printed = printModule(first.ast);
  const second = parse(printed, "<p06-rt-2>.jn");
  assert.deepEqual(second.diagnostics, [], `打印结果回读报错：\n${printed}\n${fmtDiags(second.diagnostics)}`);
  assert.ok(astEquivalent(first.ast, second.ast), `往返后 AST 不等价：\n${printed}`);
});

test("P06-1 同行多语句交互：多行反引号串后同行无 `;` 报 E0105，换行接下条语句零诊断", () => {
  const bad = M("fn f() -> i64 {\n  val a: literal = `\n    hi\n  ` val b: i64 = 1\n  return b\n}");
  const rb = parse(bad, "<p06-semi-bad>.jn");
  assert.ok(rb.diagnostics.some((d) => (d.code ?? "").startsWith("E0105")), fmtDiags(rb.diagnostics));

  const ok = M("fn f() -> i64 {\n  val a: literal = `\n    hi\n  `\n  val b: i64 = 1\n  return b\n}");
  const ro = parse(ok, "<p06-semi-ok>.jn");
  assert.deepEqual(ro.diagnostics, [], fmtDiags(ro.diagnostics));
});

test("P06-2 插值解析、AST 往返恒等与非表达式位拒收（E0105）", () => {
  const src = M(
    `fn show(x: i32, s: str) -> String {\n` +
      `  val a: str = f"static {{ok}}"\n` +
      `  val b: String = f"x={x + 1}, s={s}"\n` +
      `  val c: String = f"nest={f"in={x}"}"\n` +
      `  val d: String = f\`\n` +
      `    line1 {x}\n` +
      `    C:\\path\\{s}\n` +
      `  \`\n` +
      `  return d\n` +
      `}`,
  );
  const first = parse(src, "<p06-2-rt-1>.jn");
  assert.deepEqual(first.diagnostics, [], fmtDiags(first.diagnostics));
  const printed = printModule(first.ast);
  const second = parse(printed, "<p06-2-rt-2>.jn");
  assert.deepEqual(second.diagnostics, [], `插值打印回读报错：\n${printed}\n${fmtDiags(second.diagnostics)}`);
  assert.ok(astEquivalent(first.ast, second.ast), `插值往返后 AST 不等价：\n${printed}`);

  // 非表达式位拒收 f"..." / f`...`
  const badCases: readonly (readonly [string, string])[] = [
    ["import c", M(`import c f"libfoo.so" as foo`)],
    ["ErrorVariant", M(`error E {\n  Bad = f"msg"\n}`)],
    ["BlueprintTest", M(`test f"case" {\n  val x = 1\n}`)],
    ["empty slot", M(`fn bad() -> String { return f"{}" }`)],
  ];
  for (const [label, code] of badCases) {
    const r = parse(code, `<p06-2-bad-${label}>.jn`);
    assert.ok(r.diagnostics.length > 0, `${label} 应拒收插值字面量并报诊断`);
  }
});

console.log(`\n${passed} 个自检用例全部通过。`);
