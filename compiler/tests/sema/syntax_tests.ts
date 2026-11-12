// ============================================================================
// sema 层自检语料（C2.2）：node tests/sema/syntax_tests.ts
// E0101–E0105、E0107、E0108 的正反例。E0106 仍由 run_tests.ts 覆盖。
// seed_10：解析零诊断，E0107 必须为零；配对 E0104 / E0108 必须为零；未配对 E0108 断言非零。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { parseErrorCode } from "../../src/frontend/forbid.ts";
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../../src/frontend/surface_ast.ts";
import { blocksSema, checkMissingImpls, checkModule } from "../../src/sema/check.ts";

const here = dirname(fileURLToPath(import.meta.url));
const seedRoot = join(here, "..", "..", "..", "benchmarks", "seed_10");

const E0101 = "E0101_FORBIDDEN_REF_SYNTAX";
const E0102 = "E0102_FORBIDDEN_LET_BINDING";
const E0103 = "E0103_FORBIDDEN_RUST_CAST_AS";
const E0104 = "E0104_MISSING_FUNCTION_IMPLEMENTATION";
const E0105_JN = "E0105_JN_PARSE_ERROR";
const E0105_JNI = "E0105_JNI_PARSE_ERROR";
const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0107 = "E0107_FORBIDDEN_RUST_OPTION_RESULT";
const E0108 = "E0108_MISSING_ENSURES_FIELD_MUTATION";
const E0109 = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";

/** 片段的副产物：未声明名字、无标注绑定、字面量类型不定、类型推不出、成员不存在、类型不符（见 codesOf） */
const INCIDENTAL: ReadonlySet<string> = new Set([
  "E0347_UNDECLARED_NAME", "E0311_DECL_TYPE_NOT_VISIBLE", "E0312_LITERAL_TYPE_UNDETERMINED",
  "E0348_TYPE_NOT_PROVABLE", "E0339_UNKNOWN_MEMBER_OR_METHOD", "E0345_TYPE_MISMATCH",
]);

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 与 CLI 相同的顺序：词法、语法、门禁、语义。E0105 挡住语义。 */
function codesOf(src: string, file = "t.jn"): string[] {
  const extracted = extractSegments(src, file);
  const out: string[] = [];
  for (const _fd of extracted.diagnostics) out.push(parseErrorCode(file));
  for (const seg of extracted.segments) {
    const lx = lex(seg.code, file);
    const pr = parseTokens(lx.tokens, file);
    const prelim: string[] = [];
    for (const _d of lx.diagnostics) prelim.push(parseErrorCode(file));
    for (const d of pr.diagnostics) {
      const code = d.code ?? parseErrorCode(file);
      prelim.push(code);
    }
    out.push(...prelim);
    if (prelim.some((code) => blocksSema(code))) continue;
    for (const g of featureGate(pr.file)) out.push(g.code);
    for (const s of checkModule(pr.file)) {
      assert.ok(s.message.length > 0 && s.fixRecipe.length > 0, s.code);
      // 本语料是“禁用写法 / 结构良构”的片段（`a & b`、`let x = …` 里的名字不声明、`val` 不标注）：名字解析与定型诊断是片段的副产物，
      // 不是被测的码（它们在各自的语料里测）；S2.1b-4 第 8 步（台账 D45）起过滤，否则片段必须逐个补全成完整程序
      if (INCIDENTAL.has(s.code)) continue;
      out.push(s.code);
    }
  }
  return out;
}

function expectCodes(name: string, src: string, expected: readonly string[], file = "t.jn"): void {
  test(name, () => {
    assert.deepEqual(codesOf(src, file), expected);
  });
}

function parseOk(src: string, file: string): ModuleFile {
  const extracted = extractSegments(src, file);
  assert.deepEqual(extracted.diagnostics.map((d) => d.message), []);
  assert.equal(extracted.segments.length, 1, file);
  const seg = extracted.segments[0];
  const lx = lex(seg.code, file);
  const pr = parseTokens(lx.tokens, file);
  assert.deepEqual(
    [...lx.diagnostics.map((d) => d.message), ...pr.diagnostics.map((d) => d.message)],
    [],
    file,
  );
  return pr.file;
}

function jni(body: string): string {
  return "```jenny_decl\n" + body.trim() + "\n```\n";
}

expectCodes(
  "正例：按位与和逻辑与不是引用",
  `
fn good() {
  val y = a & b
  val z = a && b
}
`,
  [],
);

expectCodes(
  "正例：import c 的 as 与 .as / .try_as 不是截断转换",
  `
import c "libfoo.so" as foo
fn good() {
  val y = x.as<i64>()
  val z = x.try_as<i64>()
}
`,
  [],
);

expectCodes(
  "正例：val / var / if is 不是 let",
  `
fn good(x: i64?) {
  val n = 1
  var m = 2
  if x is some(v) {
    val y = v
  }
}
`,
  [],
);

expectCodes(
  "正例：T?、T ! E、EvalResult 和 ok() 不是 Option/Result",
  `
struct EvalResult { v: i64 }
fn good() -> EvalResult ! ParseError {
  val x: i64? = null
  val y = ok(1)
  return EvalResult { v: 1 }
}
`,
  [],
);

expectCodes(
  "正例：有 ensures 的 pub mut self 不报 E0108",
  `
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self)
    ensures self.n == old(self.n) + 1
  {
    self.n += 1
  }
}
`,
  [],
);

expectCodes(
  "正例：私有函数、pkg fn、不改字段的 pub mut self 不报 E0108",
  `
struct Counter { n: i64 }
impl Counter {
  fn hidden(mut self) {
    self.n += 1
  }
  pkg fn also(mut self) {
    self.n = 1
  }
  pub fn look(mut self) -> i64 {
    return self.n
  }
}
`,
  [],
);

expectCodes(
  "正例：只读 self 改字段是 E0106，不是 E0108",
  `
struct Counter { n: i64 }
impl Counter {
  pub fn bump(self) {
    self.n += 1
  }
}
`,
  [E0106],
);

expectCodes("反例：&T", "fn good(x: &i64) {}\n", [E0101]);
expectCodes("反例：&mut T", "fn good(x: &mut i64) {}\n", [E0101]);
expectCodes("反例：&heap T", "fn good(x: &heap Node) {}\n", [E0101]);
expectCodes("反例：&gc T 同时留着 deferred 门禁", "fn good(x: &gc Node) {}\n", [E0101, E0109]);
expectCodes("反例：&self", "fn good(&self) {}\n", [E0101]);
expectCodes("反例：&mut self", "fn good(&mut self) {}\n", [E0101]);
expectCodes(
  "反例：取地址 &expr / &mut expr",
  `
fn good() {
  val y = &x
  val z = &mut x
}
`,
  [E0101, E0101],
);

expectCodes(
  "反例：let 绑定",
  `
fn good() {
  let n = 1
}
`,
  [E0102],
);

expectCodes(
  "反例：let mut",
  `
fn good() {
  let mut n = 1
}
`,
  [E0102],
);

expectCodes(
  "反例：顶层 let",
  `
let n = 1
fn good() {}
`,
  [E0102],
);

expectCodes(
  "反例：if let",
  `
fn good(p: i64?) {
  if let some(v) = p {
    val y = v
  }
}
`,
  [E0102],
);

expectCodes(
  "反例：x as T",
  `
fn good() {
  val y = x as i64
}
`,
  [E0103],
);

expectCodes(
  "反例：Option<T>",
  `
fn good() {
  val x: Option<i64> = null
}
`,
  [E0107],
);

expectCodes(
  "反例：Result<T, E>",
  `
fn good() -> Result<i64, ParseError> {
  return null
}
`,
  [E0107],
);

expectCodes(
  "反例：pub mut self 改字段且没有 ensures",
  `
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self) {
    self.n += 1
  }
}
`,
  [E0108],
);

expectCodes(
  "反例：self 下标赋值同样算改状态",
  `
struct Buf { data: i64 }
impl Buf {
  pub fn put(mut self) {
    self.data[0] = 1
  }
}
`,
  [E0108],
);

test("已知缺口：有 ensures 但单分支漏赋值，本片不报 E0108", () => {
  assert.deepEqual(
    codesOf(`
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self, flag: bool)
    ensures self.n == old(self.n) + 1
  {
    if flag {
      self.n += 1
    }
  }
}
`),
    [],
  );
});

test("已知缺口：只经 self.method() 改字段，本片不报 E0108", () => {
  assert.deepEqual(
    codesOf(`
struct Counter { n: i64 }
impl Counter {
  fn add(mut self) {
    self.n += 1
  }
  pub fn bump(mut self) {
    self.add()
  }
}
`),
    [],
  );
});

test("配对：蓝图上的 ensures 盖住 .jn 里没有契约的函数体", () => {
  const blue = parseOk(
    jni(`
impl Counter {
  pub fn bump(mut self)
    ensures self.n == old(self.n) + 1
}
`),
    "b.jni",
  );
  const impl = parseOk(
    `
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self) {
    self.n += 1
  }
}
`,
    "b.jn",
  );
  assert.deepEqual(checkModule(impl).map((d) => d.code), [E0108]);
  assert.deepEqual(checkModule(impl, [blue]).map((d) => d.code), []);
  assert.deepEqual(checkMissingImpls([blue], [impl]).map((d) => d.code), []);
});

test("配对：impl Trait for T 用 for 的类型做键", () => {
  const blue = parseOk(
    jni(`
impl Act for Counter {
  pub fn bump(mut self)
}
`),
    "b.jni",
  );
  const impl = parseOk(
    `
impl Act for Counter {
  pub fn bump(mut self) {}
}
`,
    "b.jn",
  );
  assert.deepEqual(checkMissingImpls([blue], [impl]).map((d) => d.code), []);
});

test("反例：蓝图 pub fn / pkg fn 缺体；trait 和私有函数不要求", () => {
  const blue = parseOk(
    jni(`
trait Act {
  pub fn go(mut self)
}
impl Counter {
  pub fn bump(mut self)
  pkg fn reset(mut self)
  fn hidden(mut self)
}
pub fn free()
`),
    "b.jni",
  );
  const impl = parseOk(
    `
impl Counter {
  pub fn bump(flag: bool, mut self) {}
}
`,
    "b.jn",
  );
  const diags = checkMissingImpls([blue], [impl]);
  for (const d of diags) assert.ok(d.fixRecipe.length > 0, d.code);
  assert.deepEqual(
    diags.map((d) => d.message),
    [
      "蓝图里的 pkg fn Counter.reset 在 .jn 里没有函数体",
      "蓝图里的 pub fn free 在 .jn 里没有函数体",
    ],
  );
  assert.deepEqual(diags.map((d) => d.code), [E0104, E0104]);
});

test("残缺函数只报 E0105_JN，不跑语义", () => {
  const codes = codesOf("fn {\n");
  assert.ok(codes.length > 0);
  assert.deepEqual(codes.filter((c) => c !== E0105_JN), []);
});

test("残缺蓝图只报 E0105_JNI", () => {
  const codes = codesOf("```jenny_decl\nfn {\n```\n", "t.jni");
  assert.ok(codes.length > 0);
  assert.deepEqual(codes.filter((c) => c !== E0105_JNI), []);
});

test("loop 不单独立码（loop 不是关键字，loop { } 目前是结构体字面量）", () => {
  assert.deepEqual(codesOf("fn good() {\n  loop { }\n}\n"), []);
});

test("++ 仍是普通语法错误，不新造诊断码", () => {
  const codes = codesOf("fn good() {\n  ++n\n}\n");
  assert.ok(codes.length > 0);
  assert.deepEqual(codes.filter((c) => c !== E0105_JN), []);
});

test("跳转标签不匹配任何外层循环：E0105_JN，不新造诊断码", () => {
  const a = codesOf("fn f() {\n  while flag {\n    break :nope\n  }\n}\n");
  assert.ok(a.length > 0);
  assert.deepEqual(a.filter((c) => c !== E0105_JN), []);
  const b = codesOf("fn f(x: i64?) {\n  while flag {\n    x ?? continue :nope\n  }\n}\n");
  assert.ok(b.length > 0);
  assert.deepEqual(b.filter((c) => c !== E0105_JN), []);
});

test("跳转标签匹配外层循环：零诊断", () => {
  assert.deepEqual(
    codesOf("fn f() {\n  :outer while flag {\n    while flag2 {\n      break :outer\n    }\n  }\n}\n"),
    [],
  );
});

test("词法级错误同样归 E0105：未闭合字符串", () => {
  const codes = codesOf('fn f() {\n  val s = "abc\n}\n');
  assert.ok(codes.length > 0);
  assert.deepEqual(codes.filter((c) => c !== E0105_JN), []);
});

test("seed_10 解析仍为零诊断，E0107 为零，配对 E0104/E0108 为零", () => {
  const files: string[] = [];
  const walkDir = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walkDir(p);
      else if (name.endsWith(".jn") || name.endsWith(".jni")) files.push(p);
    }
  };
  walkDir(seedRoot);
  assert.ok(files.length >= 20, `seed 文件过少：${files.length}`);

  const byStem = new Map<string, { jn?: string; jni?: string }>();
  for (const file of files) {
    const stem = file.endsWith(".jni") ? file.slice(0, -4) : file.slice(0, -3);
    const slot = byStem.get(stem) ?? {};
    if (file.endsWith(".jni")) slot.jni = file;
    else slot.jn = file;
    byStem.set(stem, slot);
  }

  const failures: string[] = [];
  let segments = 0;
  let e0107 = 0;
  let e0104 = 0;
  let pairedE0108 = 0;
  let unpairedE0108 = 0;
  const e0104Msgs: string[] = [];
  const e0108Msgs: string[] = [];

  for (const [stem, pair] of byStem) {
    const parsed = new Map<string, ModuleFile[]>();
    for (const [kind, file] of [["jn", pair.jn], ["jni", pair.jni]] as const) {
      if (file === undefined) continue;
      const src = readFileSync(file, "utf8");
      const extracted = extractSegments(src, file);
      if (extracted.diagnostics.length > 0) {
        failures.push(`${file} 围栏 ${extracted.diagnostics.map((d) => d.message).join("; ")}`);
      }
      const decls: ModuleFile[] = [];
      const impls: ModuleFile[] = [];
      for (const seg of extracted.segments) {
        const lx = lex(seg.code, file);
        const pr = parseTokens(lx.tokens, file);
        const parseDiags = [...lx.diagnostics, ...pr.diagnostics];
        if (parseDiags.length > 0) {
          failures.push(`${file}#${seg.fenceKind}\n${parseDiags.map((d) => d.message).join("\n")}`);
          continue;
        }
        segments += 1;
        e0107 += checkModule(pr.file).filter((d) => d.code === E0107).length;
        if (kind === "jn") {
          impls.push(pr.file);
          unpairedE0108 += checkModule(pr.file).filter((d) => d.code === E0108).length;
        } else if (seg.fenceKind === "jenny_decl" || seg.fenceKind === "jenny") {
          decls.push(pr.file);
        }
      }
      parsed.set(kind, kind === "jn" ? impls : decls);
    }
    const decls = parsed.get("jni") ?? [];
    const impls = parsed.get("jn") ?? [];
    if (decls.length === 0 || impls.length === 0) continue;
    for (const d of checkMissingImpls(decls, impls)) {
      e0104 += 1;
      e0104Msgs.push(`${stem} ${d.message}`);
    }
    for (const impl of impls) {
      for (const d of checkModule(impl, decls)) {
        if (d.code !== E0108) continue;
        pairedE0108 += 1;
        e0108Msgs.push(`${stem} ${d.message}`);
      }
    }
  }

  assert.deepEqual(failures, [], failures.join("\n\n"));
  assert.equal(e0107, 0, "seed_10 不应误报 E0107");
  assert.equal(e0104, 0, "seed_10 配对不应误报 E0104");
  assert.equal(pairedE0108, 0, "seed_10 配对不应误报 E0108");
  assert.ok(unpairedE0108 > 0, "未配对 .jn 的 E0108 计数必须非零，证明计数器真的在数");
  console.log(
    `  seed_10 语法冒烟：${segments} 段，E0107 ${e0107}，E0104 ${e0104}，配对 E0108 ${pairedE0108}，未配对 E0108 ${unpairedE0108}`,
  );
  if (e0104Msgs.length > 0) console.log(e0104Msgs.join("\n"));
  if (e0108Msgs.length > 0) console.log(e0108Msgs.join("\n"));
});

// ---- 命名统一 N2.5：存储/引用构造器结构良构（next/00 §1.7）---------------------
{
  const E0301 = "E0301_REDUNDANT_HANDLE_NULLABLE";
  const E0302 = "E0302_NULLABLE_DYN";
  const E0303 = "E0303_BRAND_OUTSIDE_BUMPARENA";
  const E0304 = "E0304_NESTED_REF_CTOR";
  const W0302 = "W0302_NONCANONICAL_SHARED";
  const G = "E0109_DEFERRED_FEATURE_NOT_IN_MVP";
  // 台账 D25（2026-11-09 用户裁定）：引用构造器的直接内层不得为 `T?`，原 W0301 警告退役，改为 E0304
  expectCodes("E0304 反例：heap T? 直接内层是 T?", "fn f(a: heap Node?) {}\n", [E0304]);
  expectCodes("E0304 近邻：heap? T 合法", "fn f(a: heap? Node) {}\n", []);
  expectCodes("E0304 反例：分组 heap (T?) 同样禁止，没有免报写法", "fn f(a: heap (Node?)) {}\n", [E0304]);
  expectCodes("E0304 反例：handle T? 同样禁止（2026-11-12 S2.2-1：handle 放开，不再叠报 E0109）", "fn f(a: handle Node?) {}\n", [E0304]);
  expectCodes("E0301 反例：handle? T 冗余可空", "fn f(a: handle? Node) {}\n", [E0301]);
  expectCodes("E0301 近邻：handle T 不报", "fn f(a: handle Node) {}\n", []);
  expectCodes("E0302 反例：heap dyn P? 只报 E0302 不叠加 E0304", "fn f(a: heap dyn Show?) {}\n", [E0302]); // `heap dyn` 已不在 E0109 门禁内
  expectCodes("E0302 近邻：heap? dyn P 合法", "fn f(a: heap? dyn Show) {}\n", []);
  expectCodes("E0303 反例：品牌实参不在 BumpArena 位置", "fn f(a: Vec<'a>) {}\n", [G, E0303]);
  expectCodes("E0303 近邻：BumpArena<'a> 与 arena('a) T 合法", "fn f(mut a: BumpArena<'a>, n: arena('a) Node) {}\n", [G, G, G]); // BumpArena 属主名自 S2.1b-3 复验起也计 E0109（延迟域属主类型名门禁）
  expectCodes("W0302 反例：shared(readonly) T 非规范形", "fn f(a: shared(readonly) Node) {}\n", [G, W0302]);
  expectCodes("W0302 反例：shared Atomic<T> 非规范形", "fn f(a: shared Atomic<i64>) {}\n", [G, W0302, G]); // Atomic 属主名同上也计 E0109
  expectCodes("W0302 近邻：shared(atomic) T 规范形", "fn f(a: shared(atomic) i64) {}\n", [G]);

  test("警告不计入 jenny check 退出码；错误照常退出 1", () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-wf-"));
    const warnOnly = join(dir, "warn.jn");
    const withErr = join(dir, "err.jn");
    // 台账 D25 起 `heap T?` 是 E0304 错误（W0301 退役），改用 W0303（`new stack` 常量长度）作警告来源；`module` 名须与文件主干同名（E0501）
    writeFileSync(warnOnly, "module warn\nfn g() { val s = new stack [3]u8 { fill: 0 } }\n");
    writeFileSync(withErr, "module err\nfn g() { val s = new stack [3]u8 { fill: 0 } }\nfn f(b: Option<i64>) {}\n");
    const cli = join(here, "..", "..", "src", "jenny.ts");
    const out = execFileSync(process.execPath, [cli, "check", warnOnly, "--ai-json"], { encoding: "utf8" });
    const report = JSON.parse(out);
    assert.equal(report.warningCount, 1);
    assert.equal(report.errorCount, 0);
    let status = 0;
    try {
      execFileSync(process.execPath, [cli, "check", withErr, "--ai-json"], { encoding: "utf8" });
    } catch (e) {
      status = (e as { status: number }).status;
    }
    assert.equal(status, 1, "含 E0107 时仍应退出 1");
  });
}

console.log(`\n${passed} passed`);
