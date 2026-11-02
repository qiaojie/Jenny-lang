// ============================================================================
// C2 / M1 准出（C2.4）：node tests/sema/m1_gate.ts
// 每个准出码一条反例必须命中，一条近邻正例必须不命中。
// seed_10 按 jenny check 配对，20 个文件退出码 0。
// 未配对 E0108 断言非零（证明计数器在数）。视图、E0202、E0216 不在本准出。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
const compilerDir = join(here, "..", "..");
const seedRoot = join(compilerDir, "..", "benchmarks", "seed_10");

const E0101 = "E0101_FORBIDDEN_REF_SYNTAX";
const E0102 = "E0102_FORBIDDEN_LET_BINDING";
const E0103 = "E0103_FORBIDDEN_RUST_CAST_AS";
const E0104 = "E0104_MISSING_FUNCTION_IMPLEMENTATION";
const E0105_JN = "E0105_JN_PARSE_ERROR";
const E0105_JNI = "E0105_JNI_PARSE_ERROR";
const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0107 = "E0107_FORBIDDEN_RUST_OPTION_RESULT";
const E0108 = "E0108_MISSING_ENSURES_FIELD_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0214 = "E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP";

const M1_CODES = [
  E0101,
  E0102,
  E0103,
  E0104,
  E0105_JN,
  E0105_JNI,
  E0106,
  E0107,
  E0108,
  E0201,
  E0211,
  E0214,
];

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function jni(body: string): string {
  return "```jenny_decl\n" + body.trim() + "\n```\n";
}

/** 与 CLI 相同的顺序：词法、语法、门禁、语义。带 E0105 的段不跑语义。 */
function codesOf(src: string, file = "t.jn", blueprints: readonly ModuleFile[] = []): string[] {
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
    for (const g of featureGate(pr.file)) {
      assert.ok(g.fixRecipe.length > 0, g.code);
      out.push(g.code);
    }
    for (const s of checkModule(pr.file, blueprints)) {
      assert.ok(s.message.length > 0 && s.fixRecipe.length > 0, s.code);
      out.push(s.code);
    }
  }
  return out;
}

function parseOne(src: string, file: string): ModuleFile {
  const extracted = extractSegments(src, file);
  assert.deepEqual(extracted.diagnostics.map((d) => d.message), []);
  assert.equal(extracted.segments.length, 1, file);
  const seg = extracted.segments[0];
  if (seg === undefined) throw new Error(file);
  const lx = lex(seg.code, file);
  const pr = parseTokens(lx.tokens, file);
  assert.deepEqual(
    [...lx.diagnostics.map((d) => d.message), ...pr.diagnostics.map((d) => d.message)],
    [],
    file,
  );
  return pr.file;
}

interface Arm {
  readonly code: string;
  readonly positive: () => string[];
  readonly negative: () => string[];
}

const arms: readonly Arm[] = [
  {
    code: E0101,
    positive: () => codesOf("fn good() {\n  val y = a & b\n  val z = a && b\n}\n"),
    negative: () => codesOf("fn good(x: &i64) {}\n"),
  },
  {
    code: E0102,
    positive: () => codesOf("fn good() {\n  val n = 1\n}\n"),
    negative: () => codesOf("fn good() {\n  let n = 1\n}\n"),
  },
  {
    code: E0103,
    positive: () => codesOf("fn good(x: i64) {\n  val y = x.as<i64>()\n}\n"),
    negative: () => codesOf("fn good() {\n  val y = x as i64\n}\n"),
  },
  {
    code: E0104,
    positive: () => {
      const blue = parseOne(jni("impl Counter {\n  pub fn bump(mut self)\n}\n"), "b.jni");
      const impl = parseOne("impl Counter {\n  pub fn bump(mut self) {}\n}\n", "b.jn");
      return checkMissingImpls([blue], [impl]).map((d) => d.code);
    },
    negative: () => {
      const blue = parseOne(jni("pub fn free()\n"), "b.jni");
      const impl = parseOne("fn other() {}\n", "b.jn");
      const diags = checkMissingImpls([blue], [impl]);
      for (const d of diags) assert.ok(d.fixRecipe.length > 0, d.code);
      return diags.map((d) => d.code);
    },
  },
  {
    code: E0105_JN,
    positive: () => codesOf("fn good() {}\n"),
    negative: () => codesOf("fn {\n"),
  },
  {
    code: E0105_JNI,
    positive: () => codesOf(jni("pub fn good()\n"), "t.jni"),
    negative: () => codesOf("```jenny_decl\nfn {\n```\n", "t.jni"),
  },
  {
    code: E0106,
    positive: () => codesOf("fn good(mut n: i64) {\n  n = 1\n}\n"),
    negative: () => codesOf("fn bad(n: i64) {\n  n = 1\n}\n"),
  },
  {
    code: E0107,
    positive: () => codesOf("fn good() {\n  val x: i64? = null\n}\n"),
    negative: () => codesOf("fn good() {\n  val x: Option<i64> = null\n}\n"),
  },
  {
    code: E0108,
    positive: () =>
      codesOf(`
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self)
    ensures self.n == old(self.n) + 1
  {
    self.n += 1
  }
}
`),
    negative: () =>
      codesOf(`
struct Counter { n: i64 }
impl Counter {
  pub fn bump(mut self) {
    self.n += 1
  }
}
`),
  },
  {
    code: E0201,
    positive: () =>
      codesOf(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn good(own p: heap Node) {
  take(own p)
}
`),
    negative: () =>
      codesOf(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn bad(own p: heap Node) {
  take(own p)
  use(p)
}
`),
  },
  {
    code: E0211,
    positive: () =>
      codesOf(`
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn good(own p: heap Node) {
  take(own p)
}
`),
    negative: () =>
      codesOf(`
struct Node { v: i64 }
fn use(p: heap Node) {}
fn bad(p: heap Node) {
  val q = p
  use(p)
}
`),
  },
  {
    code: E0214,
    positive: () =>
      codesOf(`
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
`),
    negative: () =>
      codesOf(`
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
fn bad(own b: Buf) {
  val p = own b.ptr
}
`),
  },
];

test("准出码各有一条反例命中、一条近邻正例不命中", () => {
  assert.deepEqual(
    arms.map((a) => a.code),
    M1_CODES,
  );
  for (const arm of arms) {
    const positive = arm.positive();
    const negative = arm.negative();
    assert.ok(!positive.includes(arm.code), `${arm.code} 正例误报 ${positive.join(",")}`);
    assert.ok(negative.includes(arm.code), `${arm.code} 反例未拦截 ${negative.join(",") || "（无诊断）"}`);
  }
});

test("有 ensures 但单分支没赋值，不报 E0108", () => {
  const codes = codesOf(`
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
`);
  assert.ok(!codes.includes(E0108), codes.join(","));
});

test("只经 self.method() 改字段，不报 E0108", () => {
  const codes = codesOf(`
struct Counter { n: i64 }
impl Counter {
  fn add(mut self) {
    self.n += 1
  }
  pub fn bump(mut self) {
    self.add()
  }
}
`);
  assert.ok(!codes.includes(E0108), codes.join(","));
});

test("B1：给未声明绑定赋值只报 E0347、不抛（lookup 返回 null 而非 undefined；S1.6）", () => {
  assert.deepEqual(codesOf("fn f() {\n  x = 1\n}\n"), ["E0347_UNDECLARED_NAME"]);
});

test("jenny_test 段的声明不参与蓝图配对", () => {
  const src = "```jenny_decl\npub fn need()\n```\n```jenny_test\npub fn ghost()\n```\n";
  const extracted = extractSegments(src, "b.jni");
  const decls: ModuleFile[] = [];
  for (const seg of extracted.segments) {
    const lx = lex(seg.code, "b.jni");
    const pr = parseTokens(lx.tokens, "b.jni");
    assert.deepEqual(
      pr.diagnostics.map((d) => d.message),
      [],
    );
    if (isBlueprint(seg.fenceKind)) decls.push(pr.file);
  }
  const diags = checkMissingImpls(decls, []);
  assert.deepEqual(
    diags.map((d) => d.code),
    [E0104],
  );
  assert.ok(diags[0].message.includes("need"), diags[0].message);
});

function seedFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".jn") || name.endsWith(".jni")) files.push(p);
    }
  };
  walk(seedRoot);
  return files;
}

function isBlueprint(kind: string): boolean {
  return kind === "jenny_decl" || kind === "jenny";
}

interface LoadedSeg {
  readonly fenceKind: string;
  readonly ast: ModuleFile | null;
  readonly codes: string[];
  readonly runSema: boolean;
}

function loadSegs(file: string): LoadedSeg[] {
  const src = readFileSync(file, "utf8");
  const extracted = extractSegments(src, file);
  const out: LoadedSeg[] = [];
  for (const fd of extracted.diagnostics) {
    out.push({ fenceKind: "fence", ast: null, codes: [`${parseErrorCode(file)} ${fd.message}`], runSema: false });
  }
  for (const seg of extracted.segments) {
    const lx = lex(seg.code, file);
    const pr = parseTokens(lx.tokens, file);
    const codes: string[] = [];
    for (const d of lx.diagnostics) codes.push(parseErrorCode(file));
    for (const d of pr.diagnostics) codes.push(d.code ?? parseErrorCode(file));
    const runSema = !codes.some((code) => blocksSema(code));
    if (runSema) {
      for (const g of featureGate(pr.file)) codes.push(g.code);
    }
    out.push({ fenceKind: seg.fenceKind, ast: pr.file, codes, runSema });
  }
  return out;
}

test("seed_10 配对后 jenny check 零诊断", () => {
  const files = seedFiles();
  assert.equal(files.length, 20, `seed_10 应有 20 个 .jn/.jni，实际 ${files.length}`);
  const byStem = new Map<string, { jn?: string; jni?: string }>();
  for (const file of files) {
    const stem = file.endsWith(".jni") ? file.slice(0, -4) : file.slice(0, -3);
    const slot = byStem.get(stem) ?? {};
    if (file.endsWith(".jni")) slot.jni = file;
    else slot.jn = file;
    byStem.set(stem, slot);
  }
  assert.equal(byStem.size, 10);

  const failures: string[] = [];
  let segments = 0;
  let unpairedE0108 = 0;
  for (const [stem, pair] of byStem) {
    if (pair.jn === undefined || pair.jni === undefined) {
      failures.push(`${stem} 缺配对文件`);
      continue;
    }
    const jn = loadSegs(pair.jn);
    const jniSegs = loadSegs(pair.jni);
    const decls = jniSegs.flatMap((s) => (s.runSema && s.ast !== null && isBlueprint(s.fenceKind) ? [s.ast] : []));
    const impls = jn.flatMap((s) => (s.runSema && s.ast !== null && s.fenceKind === "jn" ? [s.ast] : []));
    const codes: string[] = [];
    for (const seg of [...jn, ...jniSegs]) {
      segments += seg.fenceKind === "fence" ? 0 : 1;
      codes.push(...seg.codes);
    }
    for (const seg of jn) {
      if (!seg.runSema || seg.ast === null) continue;
      const sema = checkModule(seg.ast, decls);
      if (seg.fenceKind === "jn") {
        unpairedE0108 += checkModule(seg.ast).filter((d) => d.code === E0108).length;
      }
      codes.push(...sema.map((d) => d.code));
    }
    for (const seg of jniSegs) {
      if (!seg.runSema || seg.ast === null) continue;
      codes.push(...checkModule(seg.ast, decls.filter((d) => d !== seg.ast)).map((d) => d.code));
    }
    codes.push(...checkMissingImpls(decls, impls).map((d) => d.code));
    if (codes.length > 0) failures.push(`${stem} ${codes.join(",")}`);
  }
  assert.equal(segments, 30, `seed 段数 ${segments}`);
  assert.deepEqual(failures, [], failures.join("\n"));
  console.log(`  seed_10 准出：20 文件 / ${segments} 段，配对诊断 0，未配对 E0108 ${unpairedE0108}`);
  assert.ok(unpairedE0108 > 0, "未配对 .jn 的 E0108 计数必须非零，证明计数器真的在数");

  const runFailures: string[] = [];
  for (const file of files) {
    let out = "";
    try {
      out = execFileSync(process.execPath, [join(compilerDir, "src", "jenny.ts"), "check", file], {
        cwd: compilerDir,
        encoding: "utf8",
      });
    } catch (e) {
      const err = e as { status?: number; stdout?: string; stderr?: string };
      runFailures.push(`${file} 退出 ${err.status ?? "?"}\n${err.stdout ?? ""}\n${err.stderr ?? ""}`);
      continue;
    }
    if (!out.includes("零诊断通过")) runFailures.push(`${file} 没有零诊断通过：\n${out}`);
  }
  assert.deepEqual(runFailures, [], runFailures.join("\n\n"));
});

console.log(`\n${passed} passed`);
