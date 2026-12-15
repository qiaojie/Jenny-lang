// ============================================================================
// C1 准出验收（C1.4 收官）：node tests/c1_gate/run_tests.ts
// ① seed_10 全 20 文件解析零诊断（默认门禁 = parse + feature_gate 双双干净）
// ② 往返恒等：corpus + seed_10 全部文件 parse(print(ast)) ≡ ast（结构等价）
// ③ 门禁正反例：deferred 构造报 E0109 且 fix_recipe 非空；MVP 近邻构造不误报
// ④ grammar-check exit 0
// 零依赖（node:assert / node:child_process 内置），Node v24 原生 TS 直接运行。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { printModule, astEquivalent } from "../../src/frontend/ast_printer.ts";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { E0109, featureGate, validateGateRules } from "../../src/frontend/feature_gate.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../../src/frontend/surface_ast.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..");
const repoDir = join(compilerDir, "..");
const seedDir = join(repoDir, "benchmarks", "seed_10");
const corpusDir = join(compilerDir, "tests", "parser", "corpus");

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 文件 → 段列表（含 fence 提取），每段独立 lex+parse */
function parseFileSegments(file: string): { seg: string; ast: ModuleFile; problems: string[] }[] {
  const src = readFileSync(file, "utf8");
  const { segments, diagnostics: fenceDiags } = extractSegments(src, file);
  assert.deepEqual(fenceDiags, [], `${file} 围栏提取诊断`);
  return segments.map((s) => {
    const lr = lex(s.code, file);
    const pr = parseTokens(lr.tokens, file);
    const problems = [
      ...lr.diagnostics.map((d) => `[词法] ${d.message} @${d.span.startLine + s.lineOffset - 1}`),
      ...pr.diagnostics.map((d) => `${d.message} @${d.span.startLine + s.lineOffset - 1}:${d.span.startCol}`),
    ];
    return { seg: s.fenceKind, ast: pr.file, problems };
  });
}

const seed10Files = readdirSync(seedDir)
  .flatMap((d) => [join(seedDir, d, `${d.slice(4)}.jn`), join(seedDir, d, `${d.slice(4)}.jni`)])
  .filter((f) => {
    try {
      readFileSync(f);
      return true;
    } catch {
      return false;
    }
  });
const corpusFiles = ["full_constructs.jn", "sample.jni"].map((f) => join(corpusDir, f));
const lexerCorpus = join(compilerDir, "tests", "lexer", "corpus", "mvp_sample.jn");

// ---- ① seed_10 全 20 文件解析零诊断（默认门禁） -------------------------------
test("① seed_10 全 20 文件：解析零诊断且门禁零 E0109", () => {
  assert.equal(seed10Files.length, 20, `seed_10 应有 20 个 .jn/.jni，实际 ${seed10Files.length}`);
  const failures: string[] = [];
  for (const f of seed10Files) {
    for (const { seg, ast, problems } of parseFileSegments(f)) {
      if (problems.length > 0) failures.push(`${f}#${seg}:\n  ${problems.join("\n  ")}`);
      const gate = featureGate(ast);
      if (gate.length > 0) {
        failures.push(`${f}#${seg}: 门禁命中 vnext ${gate.map((g) => g.production).join(",")}（seed_10 是 MVP 基线语料，不应含 deferred 构造）`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});

// ---- ② 往返恒等：corpus + seed_10 全部文件 parse(print(ast)) ≡ ast ----------
test("② 往返恒等：corpus + seed_10 全部文件/段 parse(print(ast)) ≡ ast", () => {
  const targets = [...corpusFiles, lexerCorpus, ...seed10Files];
  let total = 0;
  const failures: string[] = [];
  for (const f of targets) {
    for (const { seg, ast, problems } of parseFileSegments(f)) {
      total += 1;
      const label = `${f}#${seg}`;
      if (problems.length > 0) {
        failures.push(`${label} 首遍解析即有诊断：${problems[0]}`);
        continue;
      }
      const printed = printModule(ast);
      const lr2 = lex(printed, `${label}（打印）`);
      const pr2 = parseTokens(lr2.tokens, `${label}（打印）`);
      if (lr2.diagnostics.length + pr2.diagnostics.length > 0) {
        failures.push(`${label} 回读诊断：${[...lr2.diagnostics, ...pr2.diagnostics][0].message}`);
        continue;
      }
      if (!astEquivalent(ast, pr2.file)) failures.push(`${label} 结构不等价`);
    }
  }
  console.log(`  往返恒等实测：${total - failures.length}/${total} 段通过`);
  assert.deepEqual(failures, [], failures.join("\n"));
});

// ---- ③ 门禁正反例 -----------------------------------------------------------
const M = (body: string) => `module t\n${body}\n`;
const GATE_NEGATIVES: ReadonlyArray<readonly [string, string, string]> = [
  // [用例名, 源码, 命中的产生式]
  ["new shared(mutex) 共享分配", M(`fn f() {\n  val c = new shared(mutex) Point { x: 1 }\n}`), "NewHead"],
  ["new gc(weak) 错误恢复形态", M(`fn f() {\n  val w = new gc(weak) Node { id: 1 }\n}`), "NewHeadRecovery"],
  [".await 后缀", M(`fn f() {\n  val v = task.await\n}`), "PostfixOp"],
  ["iter fn mut self 接收者", M(`impl S {\n  iter fn gen(mut self) -> i64 {\n    yield 1\n  }\n}`), "IterFnDecl"],
  ["iter fn 非接收者 mut 形参", M(`iter fn gen(mut n: i64) -> i64 {\n  yield n\n}`), "IterFnDecl"],
  ["iter fn 非接收者 own 形参", M(`iter fn gen(own s: String) -> i64 {\n  yield 1\n}`), "IterFnDecl"],
  ["shared(weak) T 类型", M(`fn f(w: shared(weak) Node) {}`), "RefCtor"],
  ["shared dyn 共享擦除载体", M(`fn f(w: shared dyn Show) {}`), "RefCtor"],
  ["delegate 委托", M(`struct S {\n  inner: R\n  delegate Read to self.inner\n}`), "DelegateClause"],
]; // 2026-11-12 S2.2-1 放开 handle/borrow/rcheck/PlaceCall；2026-11-23 S2.3-1a 放开无品牌 arena / new arena(a) / AnnotatedStmt；2026-11-24 S2.3-1b / P-35 移除品牌系统；2026-11-28 S2.4-1 放开 gc 族；2026-12-11 FFI-1 放开 raw / raw(mut) / raw? / raw(mut)?

test("③ 门禁反例：deferred 构造各报 E0109 且 fix_recipe 非空", () => {
  for (const [name, src, production] of GATE_NEGATIVES) {
    const pr = parseTokens(lex(src, `<${name}>`).tokens, `<${name}>`);
    assert.deepEqual(pr.diagnostics, [], `${name} 应可解析（门禁 ≠ 语法错误）`);
    const gate = featureGate(pr.file);
    const hit = gate.find((g) => g.production === production);
    assert.ok(hit, `${name} 应命中产生式 ${production} 的门禁规则`);
    assert.equal(hit.code, E0109);
    assert.ok(hit.fixRecipe.length > 0, `${name} fix_recipe 不得为空`);
    assert.ok(hit.message.length > 0 && hit.span.startLine >= 1, `${name} 须附原因与凶案现场 span`);
  }
});

test("③ 门禁正例：MVP+S1.3+S2.1 近邻构造不误报（new heap T{...} / new stack / new(...) 选项 / fn[x] / own 捕获 / dyn / heap dyn / heap fn / new heap fn / 栈闭包 / 裸错误签名）", () => {
  const src = M(
    `trait D { fn x(self) -> void }\n` +
      `fn f(p: heap Node, n: i64, d: dyn D, hd: heap dyn D, cb: heap fn(i64) -> i64) -> i64! {\n` +
      `  val heap = new heap Node { v: 0 }\n` +
      `  val st = new stack [n]u8 { fill: 0 }\n` +
      `  val c = new(level: 3) heap Node { v: 0 }\n` +
      `  val a = fn[x](y: i64) => x + y\n` +
      `  val b = fn[mut z]() {\n    z += 1\n  }\n` +
      `  val cl = fn[own n]() => n\n` +
      `  val hb = new heap fn[own n]() => n\n` +
      `  val r0 = g(n)?\n` +
      `  return r0\n}`,
  );
  const pr = parseTokens(lex(src, "<mvp>").tokens, "<mvp>");
  assert.deepEqual(pr.diagnostics, []);
  assert.deepEqual(featureGate(pr.file), [], "MVP 构造不得触发 E0109");
});

test("③ 门禁放开（S2.2-1 + S2.3-1a/1b + S2.4-1 + FFI-1 + S3-Spin-3 + S3-Spin-4）：handle / borrow / arena / gc / raw 族 / AnnotatedStmt / const fn / const {} / @spin fn / @spin for / @spin error 不再命中 E0109；shared / new gc(weak) 仍拦", () => {
  const open = M(
    `const fn double(x: i64) -> i64 {\n  return x + x\n}\n` +
      `pub @spin fn gen<T>(x: T) -> T {\n  @spin for $i in 0..2 {\n    val _ = $i\n  }\n  @spin if T is TrivialCopy {\n    return x\n  } else {\n    @spin error("unsupported")\n  }\n}\n` +
      `fn f(w: handle Node, o: handle(own) Node, g: borrow Node, m: borrow(mut) Node, n: handle(own)? Node, a: BumpArena, p: arena Node, q: arena(mut) Node, s: arena str, sl: arena []i64, ms: arena(mut) []i64, gr: gc Node, go: gc? Node, gw: gc(weak) Node, gd: gc dyn Show, gf: gc fn(i64) -> i64, rp: raw Node, rmp: raw(mut) Node, rpo: raw? Node, rmpo: raw(mut)? Node) -> void ! HandleError {\n` +
      `  val h = new handle Node { v: 0 }\n` +
      `  val an = new arena(a) Node { v: 0 }\n` +
      `  val gn = new gc Node { v: 0 }\n` +
      `  val gcb = new gc fn[own gn](x: i64) => x\n` +
      `  val c: i64 = const {\n    double(21)\n  }\n` +
      `  @safe("测试语句级标注")\n` +
      `  val ro: arena []i64 = ms\n` +
      `  rcheck(v) {\n    val x = 1\n  }\n` +
      `  w.get_mut()?.v = 1\n}\n` +
      `iter fn gen_borrow(n: i64) -> i64 {\n  yield n\n}\n` +
      `impl Boxed {\n  iter fn into_iterate(own self) -> i64 {\n    yield self.v\n  }\n}`,
  );
  const pr = parseTokens(lex(open, "<open>").tokens, "<open>");
  assert.deepEqual(pr.diagnostics, [], pr.diagnostics.map((d) => d.message).join("\n"));
  assert.deepEqual(featureGate(pr.file), [], "S2.2-1 / S2.3-1a/1b / S2.4-1 / S3-Spin-3 / S3-Spin-4 放开的构造不得触发 E0109");
  for (const [name, src] of [
    ["shared", "fn f(p: shared Node) {}"],
    ["new shared", "fn f() {\n  val n = new shared Node { v: 0 }\n}"],
    ["new gc(weak)", "fn f() {\n  val n = new gc(weak) Node { v: 0 }\n}"],
  ] as const) {
    const q = parseTokens(lex(M(src), `<${name}>`).tokens, `<${name}>`);
    assert.deepEqual(q.diagnostics, [], `${name} 应零语法错误解析`);
    assert.ok(featureGate(q.file).length > 0, `${name} 仍须被门禁拦下`);
  }
  const retiredSpinExpr = parseTokens(lex(M(`fn f() -> i64 {\n  return @spin expr { 1 + 2 }\n}`), "<retired>.jn").tokens, "<retired>.jn");
  assert.equal(retiredSpinExpr.diagnostics.length, 1);
  assert.equal(retiredSpinExpr.diagnostics[0]?.code, "E0105_JN_PARSE_ERROR");
  assert.ok((retiredSpinExpr.diagnostics[0]?.fixRecipe ?? "").includes("const {"));
});

test("③ 迁移诊断：new arena(mut a) 报一条 E0105（带修复建议、不连锁），普通调用作赋值目标仍拒（2026-10-28 B4）", () => {
  const old = parseTokens(lex(M(`fn f(a: BumpArena) {\n  val n = new arena(mut a) Node { k: 1 }\n  val m = 2\n}`), "<old>.jn").tokens, "<old>.jn");
  assert.equal(old.diagnostics.length, 1, old.diagnostics.map((d) => d.message).join("\n"));
  assert.equal(old.diagnostics[0]?.code, "E0105_JN_PARSE_ERROR");
  assert.ok((old.diagnostics[0]?.fixRecipe ?? "").includes("new arena(a)"));
  const call = parseTokens(lex(M(`fn f() {\n  g().x = 1\n  h(1)?.y = 2\n}`), "<call>.jn").tokens, "<call>.jn");
  assert.equal(call.diagnostics.length, 2, "有实参或无 `?` 的调用不是内建位置前缀");
});

test("③ 门禁规则自洽：production 全在 FEATURE_TIERS 且 vnext 产生式全覆盖", () => {
  assert.deepEqual(validateGateRules(), []);
});

// ---- ④ grammar-check exit 0 --------------------------------------------------
test("④ grammar-check 退出码 0（四方一致 + 注册表交叉校验）", () => {
  const out = execFileSync(process.execPath, [join(compilerDir, "src", "jenny.ts"), "grammar-check"], {
    cwd: compilerDir,
    encoding: "utf8",
  });
  assert.ok(out.includes("零漂移"), out);
});

console.log(`\n${passed} 个准出用例全部通过。`);
