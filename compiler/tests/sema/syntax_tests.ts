// ============================================================================
// sema 层自检语料（C2.2）：node tests/sema/syntax_tests.ts
// E0101–E0105、E0107、E0108 的正反例。E0106 仍由 run_tests.ts 覆盖。
// seed_10：解析零诊断，E0107 必须为零；配对 E0104 / E0108 必须为零；未配对 E0108 断言非零。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSegments } from "../../src/frontend/fence_extractor.ts";
import { parseErrorCode } from "../../src/frontend/forbid.ts";
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { implEntityKey, type ImplDecl, type ModuleFile } from "../../src/frontend/surface_ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { blueprintSignatureMismatches } from "../../src/frontend/blueprint_signature.ts";
import { blocksSema, checkMissingImpls, checkModule } from "../../src/sema/check.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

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
    for (const d of lx.diagnostics) prelim.push(d.code ?? parseErrorCode(file));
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
expectCodes("反例：&gc T（2026-11-28 S2.4-1 放开 gc 后不再叠报 E0109）", "fn good(x: &gc Node) {}\n", [E0101]);
expectCodes("反例：&shared T 同时留着 deferred 门禁", "fn good(x: &shared Node) {}\n", [E0101, E0109]);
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
pub struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self)
    ensures self.n == old(self.n) + 1
}
`),
    "b.jni",
  );
  const impl = parseOk(
    `
impl Counter {
  pub fn bump(mut self) {
    self.n += 1
  }
}
`,
    "b.jn",
  );
  const soloImpl = parseOk(
    `
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self) {
    self.n += 1
  }
}
`,
    "solo.jn",
  );
  assert.deepEqual(checkModule(soloImpl).map((d) => d.code), [E0108]);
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
  const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
  const E0301 = "E0301_REDUNDANT_HANDLE_NULLABLE";
  const E0302 = "E0302_NULLABLE_DYN";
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
  // D381 统一移除 inFnWithBody 后，.jn 与 .jni / Lean 4 mat.heap.opt.dyn 口径一致：heap dyn Show? 报 E0302 + E0203，仍不叠加 E0304
  expectCodes("E0302 反例：heap dyn P? 报 E0302 + E0203，不叠加 E0304", "fn f(a: heap dyn Show?) {}\n", [E0302, E0203]); // `heap dyn` 已不在 E0109 门禁内
  expectCodes("E0302 近邻：heap? dyn P 合法", "fn f(a: heap? dyn Show) {}\n", []);
  expectCodes("P-35 品牌移除：Vec<'a> / BumpArena<'a> / arena('a) 均在词法层报 E0105_JN_PARSE_ERROR（原 E0303 已退役）", "fn f(a: Vec<'a>) {}\n", [E0105_JN]);
  expectCodes("P-35 品牌移除：BumpArena 与 arena T 合法零诊断", "fn f(mut a: BumpArena, n: arena Node) {}\n", []);
  expectCodes("P-35 品牌移除：.jni 中品牌写法报 E0105_JNI_PARSE_ERROR", "```jenny_decl\npub fn f(a: BumpArena<'a>) -> i64\n```\n", [E0105_JNI], "t.jni");
  expectCodes("W0302 反例：shared(readonly) T 非规范形", "fn f(a: shared(readonly) Node) {}\n", [G, W0302]);
  expectCodes("W0302 反例：shared Atomic<T> 非规范形", "fn f(a: shared Atomic<i64>) {}\n", [G, W0302, G]); // Atomic 属主名同上也计 E0109
  expectCodes("W0302 近邻：shared(atomic) T 规范形", "fn f(a: shared(atomic) i64) {}\n", [G]);
  // P-27：切片 / 定长数组 / 数组构造头的直接元素由后缀 ? 直接产出报 W0304（解析器直接发）；前缀形与括号形不报
  const W0304 = "W0304_AMBIGUOUS_NULLABLE_ELEMENT";
  expectCodes("W0304 反例：裸写 []u8?（元素可空，不是可空切片）", "fn f(a: []u8?) {}\n", [W0304]);
  expectCodes("W0304 反例：裸写 [3]i64?", "fn f(a: [3]i64?) {}\n", [W0304]);
  expectCodes("W0304 反例：构造头 [3]i64? { … } 与 new stack [n]u8? { … } 各报一次", "fn f(n: i64) { val a = [3]i64? { 1, null, 3 }\n val s = new stack [n]u8? { fill: null } }\n", [W0304, W0304]);
  expectCodes("W0304 反例：[]? u8? 与 [][]? u8? 只在最内层元素上报 1 次", "fn f(a: []? u8?, b: [][]? u8?) {}\n", [W0304, W0304]);
  expectCodes("W0304 反例：括号只包内层 [](i64, i64)?、[]([]u8)?", "fn f(a: [](i64, i64)?, b: []([]u8)?) {}\n", [W0304, W0304]);
  expectCodes("W0304 近邻：[]? u8、([]u8)?、[3]? i64、[][]? u8 前缀 / 括号形不报", "fn f(a: []? u8, b: ([]u8)?, c: [3]? i64, d: [][]? u8) {}\n", []);
  expectCodes("W0304 近邻：[](u8?)、[]((i64, i64)?)、[]? (u8?)、[]heap? Node 元素已写清不报", "fn f(a: [](u8?), b: []((i64, i64)?), c: []? (u8?), d: []heap? Node) {}\n", []);
  expectCodes("E0105 针对性报文：[N]? T { … } 不是构造头（不级联 E0311 / E0314）", "fn f() { val a = [3]? i64 { 1, 2, 3 } }\n", ["E0105_JN_PARSE_ERROR"]);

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

  // 台账 D94（P-27 附录 C #10 = B）：impl 实体键对可空无歧义——([]u8)? 与 [](u8?)、([3]i64)? 与 [3](i64?)、(fn() -> i64)? 与 fn() -> i64? 是不同的键
  test("D94：implEntityKey 对可空无歧义（前缀包裹），同一类型的两种拼写同键", () => {
    const keyOf = (target: string): string => {
      const pr = parseTokens(lex(`module t\nimpl W<${target}> { pub fn f(self) -> i64 { return 0 } }\n`, "<k>").tokens, "<k>");
      return implEntityKey(pr.file.items.find((i) => i.kind === "ImplDecl") as ImplDecl);
    };
    assert.notEqual(keyOf("([]u8)?"), keyOf("[](u8?)"));
    assert.notEqual(keyOf("([3]i64)?"), keyOf("[3](i64?)"));
    assert.notEqual(keyOf("(fn() -> i64)?"), keyOf("fn() -> i64?"));
    assert.equal(keyOf("([]u8)?"), keyOf("[]? u8"), "前缀形与括号形是同一个类型");
    assert.equal(keyOf("([3]i64)?"), keyOf("[3]? i64"));
  });

  test("D94：导入方看到 .jni 里不相交的特化块（mergePairedAst 不再因键碰撞误删）", () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-d94-"));
    const w = (rel: string, text: string): void => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text);
    };
    w("Tapestry.toml", '[package]\nname = "app"\n\n[dependencies]\nlib = { path = "lib" }\n');
    w("lib/Tapestry.toml", '[package]\nname = "lib"\n\n[modules]\nb = { path = "b.jn", vis = "pub" }\n');
    w("lib/mod.jni", "```jenny_decl\nmodule lib\n\npub import lib.b\n```\n");
    w("lib/b.jni", "```jenny_decl\nmodule lib.b\n\npub struct W<T> { pub v: T }\n\nimpl W<([]u8)?> {\n  pub fn f(self) -> i64\n}\n\nimpl W<[](u8?)> {\n  pub fn h(self) -> i64\n}\n```\n");
    w("lib/b.jn", "module lib.b\n\nimpl W<[](u8?)> {\n  pub fn h(self) -> i64 { return 7 }\n}\n");
    w("app.jn", "module app\nimport lib.b\nfn t() -> i64 { val w: b.W<([]u8)?> = b.W { v: null }; return w.f() }\n");
    const report = runJennyInProcess(["check", join(dir, "app.jn"), "--ai-json"]).stdout;
    assert.ok(!report.includes("E0339"), "起点上 .jni 的 W<([]u8)?> 块被误删，导入方报 E0339“没有方法 f”");
  });

  // 附录 C #3、#4：诊断里的类型显示按结合规则，不再把 ([]u8)? 与 [](u8?)、heap? P 与 heap P?、(fn) -> R)? 与 fn -> R? 拼成同一个串
  test("P-27：诊断显示可空切片 / 数组前缀形，元素可空显示 [](T?)；heap? P 与可空函数类型各自区分", () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-show-"));
    const file = join(dir, "show.jn");
    writeFileSync(file, [
      "module show",
      "struct P { v: i64 }",
      "fn a(p: ([]u8)?) -> i64 { val x: i64 = p\n return x }",
      "fn b(p: [](u8?)) -> i64 { val x: i64 = p\n return x }",
      "fn c(p: heap? P) -> i64 { val x: i64 = p\n return x }",
      "fn d(p: (fn(i64) -> i64)?) -> i64 { val x: i64 = p\n return x }",
      "fn e(p: fn(i64) -> i64?) -> i64 { val x: i64 = p\n return x }",
      "fn f(p: ([3]i64)?) -> i64 { val x: i64 = p\n return x }",
      "fn g(p: [3](i64?)) -> i64 { val x: i64 = p\n return x }",
      "",
    ].join("\n"));
    const out = runJennyInProcess(["check", file, "--ai-json"]).stdout;
    const msgs: string[] = JSON.parse(out).segments.flatMap((s: { diagnostics: { message: string }[] }) => s.diagnostics.map((d) => d.message));
    for (const want of ["`[]? u8`", "`[](u8?)`", "`heap? P`", "`(fn(i64) -> i64)?`", "`fn(i64) -> i64?`", "`[3]? i64`", "`[3](i64?)`"]) {
      assert.ok(msgs.some((m) => m.includes(want)), `诊断里应显示 ${want}：\n${msgs.join("\n")}`);
    }
  });

  // P-28 成对同构探针（SOP G2）：同一件事的两种写法，结论必须一致——(*p).f 与 p.f、*p.next 与 *(p.next)、*h.get_mut()? = v 与先绑 guard 再 *g = v
  test("P-28 成对同构：(*p).f 与 p.f、*p.next 与 *(p.next)、内联临时卫兵与具名卫兵，诊断码一致", () => {
    const pre = "struct Inner { v: i64 }\nstruct Node { x: i64, inner: Inner }\nstruct L { next: heap Node }\nfn read_inner(i: Inner) -> i64 { return i.v }\nfn mut_inner(mut i: Inner) { i.v += 1 }\nfn mk(x: i64) -> Node { return Node { x: x, inner: Inner { v: 1 } } }\n";
    const dir = mkdtempSync(join(tmpdir(), "jenny-p28-"));
    const codes = (body: string, n: number): string => {
      const f = join(dir, `pp${n}.jn`);
      writeFileSync(f, `module pp${n}\n${pre}${body}\n`);
      const out = runJennyInProcess(["check", f, "--ai-json"]).stdout;
      const rep = JSON.parse(out) as { segments: { diagnostics: { code: string }[] }[] };
      return rep.segments.flatMap((s) => s.diagnostics.map((d) => d.code)).sort().join(",");
    };
    const pairs: readonly (readonly [string, string, string])[] = [
      ["读：(*p).inner 与 p.inner（var p）", "fn f(var p: heap Node) -> i64 { return read_inner((*p).inner) }", "fn f(var p: heap Node) -> i64 { return read_inner(p.inner) }"],
      ["可变借出：mut (*p).inner 与 mut p.inner（只读形参，都 E0106）", "fn f(p: heap Node) { mut_inner(mut (*p).inner) }", "fn f(p: heap Node) { mut_inner(mut p.inner) }"],
      ["可变借出：mut (*p).inner 与 mut p.inner（mut 形参，都通过）", "fn f(mut p: heap Node) { mut_inner(mut (*p).inner) }", "fn f(mut p: heap Node) { mut_inner(mut p.inner) }"],
      ["写字段：(*p).x = v 与 p.x = v（val 局部，都 E0106）", "fn f() { val p: heap Node = new heap mk(1)\n (*p).x = 2 }", "fn f() { val p: heap Node = new heap mk(1)\n p.x = 2 }"],
      ["写字段：(*p).x = v 与 p.x = v（var 局部，都通过）", "fn f() { var p: heap Node = new heap mk(1)\n (*p).x = 2 }", "fn f() { var p: heap Node = new heap mk(1)\n p.x = 2 }"],
      ["*l.next = v 与 *(l.next) = v", "fn f(mut l: L) { *l.next = mk(2) }", "fn f(mut l: L) { *(l.next) = mk(2) }"],
      ["内联临时卫兵与具名卫兵：*h.get_mut()? = v 与 var g = h.get_mut()?; *g = v", "fn f(h: handle(own) Node) -> i64 ! HandleError { *h.get_mut()? = mk(3)\n return 0 }", "fn f(h: handle(own) Node) -> i64 ! HandleError { var g: borrow(mut) Node = h.get_mut()?\n *g = mk(3)\n return 0 }"],
    ];
    const bad: string[] = [];
    pairs.forEach(([what, a, b], i) => {
      const ca = codes(a, i * 2), cb = codes(b, i * 2 + 1);
      if (ca !== cb) bad.push(`${what}：${ca === "" ? "通过" : ca} ≠ ${cb === "" ? "通过" : cb}`);
    });
    assert.deepEqual(bad, [], bad.join("\n"));
  });

  test("W0304 是警告：jenny check 退出码 0，且不阻断同文件里的语义错误（E0345 照报）", () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-w0304-"));
    const warnOnly = join(dir, "w0304.jn");
    const withErr = join(dir, "w0304e.jn");
    writeFileSync(warnOnly, "module w0304\nfn f(a: []u8?) -> i64 { return 0 }\n");
    writeFileSync(withErr, "module w0304e\nfn f(p: []u8) -> i64 { val o: []u8? = p\n return 0 }\n");
    const rWarn = runJennyInProcess(["check", warnOnly, "--ai-json"]);
    assert.equal(rWarn.status, 0, rWarn.stderr);
    const report = JSON.parse(rWarn.stdout);
    assert.equal(report.warningCount, 1);
    assert.equal(report.errorCount, 0);
    const rErr = runJennyInProcess(["check", withErr, "--ai-json"]);
    assert.equal(rErr.status, 1, "含 E0345 时退出 1");
    const rep2 = JSON.parse(rErr.stdout);
    assert.ok(rep2.warningCount >= 1 && rep2.errorCount >= 1, "警告与错误同时给出");
  });
}

// 台账 D202 / P-35：E0304 对 arena 的修复建议指引 `arena T`（已内建可空，不建议 `arena? T` 或已移除的品牌），其余构造器指引 `<ctor>? T`
{
  const e304Msgs = (params: string): string[] => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-e0304-"));
    const f = join(dir, "e304.jn");
    writeFileSync(f, `module e304\nfn f(a: ${params}) {}\n`);
    const out = runJennyInProcess(["check", f, "--allow-vnext", "--ai-json"]).stdout;
    const rep = JSON.parse(out) as { segments: { diagnostics: { code: string; message: string }[] }[] };
    return rep.segments.flatMap((s) => s.diagnostics).filter((d) => d.code.startsWith("E0304")).map((d) => d.message);
  };
  test("D202 / P-35：E0304 的修复建议——arena 指引 `arena T`（已内建可空、无品牌），heap 指引 `heap? T`", () => {
    const plain = e304Msgs("arena ([]u8)?");
    assert.equal(plain.length, 1, `arena 应恰有 1 条 E0304：${plain.join(" | ")}`);
    assert.ok(plain[0]!.includes("已内建可空") && plain[0]!.includes("`arena T`"), plain[0]);
    assert.ok(!plain[0]!.includes("'a"), `不应出现品牌：${plain[0]}`);
    const heap = e304Msgs("heap ([]u8)?");
    assert.equal(heap.length, 1, heap.join(" | "));
    assert.ok(heap[0]!.includes("可空指针写 `heap? T`"), heap[0]);
  });
}

// ---- R05 §1 Q1-Q4/Q6 与 D497 专项单测（涵盖 pack 形参改名、D497 全部复合类型分支、.jni mask 防叠报与防级联锁）----
{
  const parseMod = (src: string, file: string): ModuleFile => {
    const lx = lex(src, file);
    assert.equal(lx.diagnostics.length, 0, `${file} 词法错误：${lx.diagnostics.map((d) => d.message).join("; ")}`);
    const pr = parseTokens(lx.tokens, file);
    assert.equal(pr.diagnostics.length, 0, `${file} 解析错误：${pr.diagnostics.map((d) => d.message).join("; ")}`);
    return pr.file;
  };
  const sigCodes = (bpSrc: string, imSrc: string): string[] =>
    blueprintSignatureMismatches(coreOf(parseMod(bpSrc, "t.jni")), coreOf(parseMod(imSrc, "t.jn"))).map((d) => d.code);

  test("Q1 泛型形参包名一致：<...T> vs <...U> 报 E0114，<...T> vs <...T> 零诊断", () => {
    assert.deepEqual(
      sigCodes(
        "module t\npub fn pack_fn<...T>(x: i64) -> i64\n",
        "module t\npub fn pack_fn<...U>(x: i64) -> i64 { return x }\n",
      ),
      ["E0114_BLUEPRINT_SIGNATURE_MISMATCH"],
    );
    assert.deepEqual(
      sigCodes(
        "module t\npub fn pack_fn<...T>(x: i64) -> i64\n",
        "module t\npub fn pack_fn<...T>(x: i64) -> i64 { return x }\n",
      ),
      [],
    );
  });

  test("D497 全复合 TypeExpr 分支括号化与 env/seen 透传（含 b01 / b05 探针形态）", () => {
    const cases: readonly (readonly [string, string, string])[] = [
      ["TypeSlice vs TypeNullable (b05)", "pub fn f(x: ([]u8)?) -> i64", "pub fn f(x: [](u8?)) -> i64 { return 0 }"],
      ["TypeArray vs TypeNullable", "pub fn f(x: ([4]i64)?) -> i64", "pub fn f(x: [4](i64?)) -> i64 { return 0 }"],
      ["TypeFn vs TypeNullable", "pub fn f(x: (fn() -> i64)?) -> i64", "pub fn f(x: fn() -> i64?) -> i64 { return 0 }"],
      ["TypeRef vs TypeNullable", "pub struct S { pub v: i64 }\npub fn f(x: heap? S) -> i64", "pub fn f(x: heap (S?)) -> i64 { return 0 }"],
      ["TypeDyn vs TypeSlice/Nullable", "pub trait Tr {}\npub fn f(x: []? (heap dyn Tr)) -> i64", "pub fn f(x: [](heap? dyn Tr)) -> i64 { return 0 }"],
      ["TypeTuple vs TypeNullable", "pub fn f(x: ((i64, i64))?) -> i64", "pub fn f(x: (i64, i64?)) -> i64 { return 0 }"],
      ["TypeResult vs TypeNullable", "pub error E { A }\npub fn f(x: (fn() -> i64 ! E)?) -> i64", "pub fn f(x: fn() -> (i64?) ! E) -> i64 { return 0 }"],
      ["TypeResult payload", "pub error E { A }\npub fn f() -> ([]u8)? ! E", "pub fn f() -> [](u8?) ! E { return [] }"],
    ];
    for (const [label, bpDecl, imDecl] of cases) {
      const got = sigCodes(`module t\n${bpDecl}\n`, `module t\n${imDecl}\n`);
      assert.ok(
        got.includes("E0114_BLUEPRINT_SIGNATURE_MISMATCH"),
        `D497 分支 [${label}] 必须报 E0114，实得：[${got.join(", ")}]`,
      );
    }
    // env 透传：全部复合类型分支内泛型形参归一（含 impl 目标改名配对后仅报 E0114 形参名不匹配，而非找不到 impl 报 E0115）
    const envTargetCases: readonly (readonly [string, string])[] = [
      ["TypeNullable", "T?"],
      ["TypeRef", "heap T"],
      ["TypeArray", "[4]T"],
      ["TypeSlice", "[]T"],
      ["TypeDyn", "heap dyn Tr<T>"],
      ["TypeTuple", "(T, i64)"],
      ["TypeFn", "fn(T) -> T"],
      ["TypeResult", "T ! E"],
    ];
    for (const [label, targ] of envTargetCases) {
      const bp = `module t\npub trait Tr<X> {}\npub error E { A }\npub struct Box<X> { pub v: i64 }\nimpl<T> Box<${targ}> {\n  pub fn get(self) -> i64\n}\n`;
      const im = `module t\nimpl<U> Box<${targ.replaceAll("T", "U").replaceAll("Ur", "Tr")}> {\n  pub fn get(self) -> i64 { return 0 }\n}\n`;
      const got = sigCodes(bp, im);
      assert.deepEqual(
        got,
        ["E0114_BLUEPRINT_SIGNATURE_MISMATCH"],
        `D497 env 透传 [${label}]：impl<T> vs impl<U> 须经 env 归一配对并仅报 E0114，实得：[${got.join(", ")}]`,
      );
    }
    // seen 透传：自引用别名嵌入全部复合类型分支均须安全终止（不爆栈）
    const seenCases: readonly (readonly [string, string])[] = [
      ["TypeNullable", "pub type Loop = Loop?"],
      ["TypeRef", "pub type Loop = heap Loop"],
      ["TypeArray", "pub type Loop = [2]Loop"],
      ["TypeSlice", "pub type Loop = []Loop"],
      ["TypeDyn", "pub trait Tr<X> {}\npub type Loop = heap dyn Tr<Loop>"],
      ["TypeTuple", "pub type Loop = (Loop, i64)"],
      ["TypeFn", "pub type Loop = fn(Loop) -> i64"],
      ["TypeResult", "pub error E { A }\npub struct Box<X> { pub v: i64 }\npub type Loop = Box<Loop ! E>"],
    ];
    for (const [label, decl] of seenCases) {
      assert.deepEqual(
        sigCodes(`module t\n${decl}\npub fn f(x: Loop) -> i64\n`, "module t\npub fn f(x: Loop) -> i64 { return 0 }\n"),
        [],
        `D497 seen 透传 [${label}]：自引用别名须安全终止`,
      );
    }
    // b01 基线形态：配对 .jn 重复契约 + 改名形参
    assert.ok(
      sigCodes(
        "module t\npub fn f(x: i64) -> i64\n  requires x >= 0\n",
        "module t\npub fn f(y: i64) -> i64\n  requires y >= 0\n{ return y }\n",
      ).includes("E0114_BLUEPRINT_SIGNATURE_MISMATCH"),
      "b01 形态配对 .jn 写 requires 必须报 E0114",
    );
  });

  test("Q3 .jni 函数头 mask [Unsafe] / mask [Lock] 只报 E0105_JNI_PARSE_ERROR，不叠报 E0611", () => {
    for (const eff of ["Unsafe", "Lock"]) {
      const src = `\`\`\`jenny_decl\nmodule t\npub fn f() -> i64 mask [${eff}]\n\`\`\`\n`;
      const ext = extractSegments(src, "m.jni");
      assert.equal(ext.diagnostics.length, 0);
      const seg = ext.segments[0]!;
      const lx = lex(seg.code, "m.jni");
      const pr = parseTokens(lx.tokens, "m.jni");
      const codes = [...lx.diagnostics, ...pr.diagnostics].map((d) => d.code);
      assert.deepEqual(codes, ["E0105_JNI_PARSE_ERROR"], `.jni mask [${eff}] 须只报 E0105_JNI_PARSE_ERROR，不得叠报 E0611`);
    }
  });

  test("Q6 防级联锁：被导入模块 .jni 存在但解析失败时只报 E0105，不叠报 E0501 或 E0115", () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny-q6-nocascade-"));
    writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "case"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, "dep.jni"), "```jenny_decl\nmodule case.dep\npub fn f( -> i64\n```\n");
    writeFileSync(join(dir, "dep.jn"), "module case.dep\npub fn f() -> i64 { return 1 }\n");
    const mainFile = join(dir, "case.jn");
    writeFileSync(mainFile, "module case\nimport case.dep.{f}\nfn run() -> i64 { return f() }\n");
    const res = runJennyInProcess(["check", mainFile, "--ai-json"]);
    assert.equal(res.status, 1);
    const rep = JSON.parse(res.stdout) as {
      segments: { diagnostics: { code: string }[] }[];
      pairedDiagnostics: { code: string }[];
    };
    const allCodes = [
      ...rep.segments.flatMap((s) => s.diagnostics.map((d) => d.code)),
      ...rep.pairedDiagnostics.map((d) => d.code),
    ];
    assert.ok(allCodes.includes("E0105_JNI_PARSE_ERROR"), `须报 E0105，实得：[${allCodes.join(", ")}]`);
    assert.ok(!allCodes.includes("E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE"), `不得叠报 E0501，实得：[${allCodes.join(", ")}]`);
    assert.ok(!allCodes.includes("E0115_PUB_ITEM_NOT_IN_BLUEPRINT"), `不得叠报 E0115，实得：[${allCodes.join(", ")}]`);
  });
}

console.log(`\n${passed} passed`);
