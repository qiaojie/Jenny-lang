// ============================================================================
// tests/ffi/run_tests —— FFI-1 综合单测与双后端（jrt + C99）运行探针
//
// 覆盖：
//   1. D385 封堵（FFI-P1..P6）、ptr<T> 退役（E0347）、raw(mut) 协变与封闭方法集；
//   2. E0612 唯一报出防重（核对补充 #6）、配对 .jni/.jn @unsafe_api 一致性（E0114）与 trait 禁令（E0112）；
//   3. verify/ffi/ffi_safe.ts（E0601 含顶层数组拒斥，用户决策 Q1(3)）；
//   4. Phantom<T> 静态语义（0B 布局、Eq/Hash/条件 Clone、无 Default/Ord、DropEff、TreeOnly、MayContainStrongGc、用户同名遮蔽）；
//   5. Phantom<T> + Vec<Phantom<i64>> + [4]Phantom<i64> + heap Phantom<i64> + RawBox<heap i64> + FaultCode.FfiBoundaryFault 双后端（jrt + C99）运行探针（核对补充 #2/#8）；
//   6. jrt 对 raw 操作与 import c 返回 raw 的显式失败关闭（核对补充 #7）与 C99 raw 失败关闭。
// ============================================================================

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { coreOf } from "../../src/core/lower.ts";
import type { FnDecl } from "../../src/core/ast.ts";
import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { checkModule } from "../../src/sema/check.ts";
import { baseIndex } from "../../src/sema/predicates.ts";
import { buildIndex } from "../../src/verify/decl_check/decl_index.ts";
import { checkFfiSignatureType, checkFfiSignatureTypes } from "../../src/verify/ffi/index.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import {
  buildC99Binary,
  C99UnsupportedError,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";

const hasCode = (codes: readonly string[], short: string): boolean => codes.some((c) => c === short || c.startsWith(`${short}_`));
let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok ${passed} - ${name}`);
}

function checkRawCodes(src: string, filename = "ffi_test.jn", allowVnext = false): string[] {
  const { tokens, diagnostics: ld } = lex(src, filename);
  assert.deepEqual(ld, [], `词法错误：${ld.map((d) => d.message).join("; ")}`);
  const { file, diagnostics: pd } = parseTokens(tokens, filename);
  const all = [
    ...pd.map((d) => d.code ?? "NULL"),
    ...checkModule(file, [], null, null, allowVnext).map((d) => d.code ?? "NULL"),
  ];
  return all;
}

function checkPkg(
  files: Record<string, string>,
  entryRel: string,
  allowVnext = false,
): { readonly codes: string[]; readonly counts: Map<string, number> } {
  const dir = mkdtempSync(join(tmpdir(), "jenny-ffi1-pkg-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    }
    const r = checkFile(join(dir, entryRel), allowVnext);
    const codes: string[] = [];
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) codes.push(d.code ?? "NULL");
    }
    for (const p of r.paired) {
      codes.push(p.diag.code ?? "NULL");
    }
    const counts = new Map<string, number>();
    for (const c of codes) counts.set(c, (counts.get(c) ?? 0) + 1);
    return { codes, counts };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runJrtFn(src: string, fnName: string, toml?: string): { readonly kind: string; readonly detail: string } {
  const dir = mkdtempSync(join(tmpdir(), "jenny-ffi1-jrt-"));
  try {
    if (toml !== undefined) writeFileSync(join(dir, "Tapestry.toml"), toml, "utf8");
    const entry = join(dir, "main.jn");
    writeFileSync(entry, src, "utf8");
    const prepared = prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
    const diagMsgs = prepared.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics.map((d) => `${d.span.startLine}:${d.code}:${d.message}`)));
    assert.equal(
      prepared.totalErrors,
      0,
      `jrt 探针应先通过静态检查（${fnName}），实际错误数=${prepared.totalErrors}：${diagMsgs.join(" | ")}`,
    );
    const parsed = parseSource(src, entry);
    assert.equal(parsed.parseErrors.length, 0, `jrt 解析失败：${parsed.parseErrors.join("; ")}`);
    const ld = load(parsed.inputs);
    const fn = ld.fns[fnName];
    assert.ok(fn !== undefined, `未找到函数 ${fnName}（unsupported=${JSON.stringify(ld.unsupported)}）`);
    const outcome = runOne(ld, fnName, () => {
      const r = fn();
      if (r !== undefined && typeof r === "object" && r !== null && "k" in r && (r as { k: string }).k === "int" && (r as { v: bigint }).v !== 0n) {
        throw new Error(`函数 ${fnName} 返回非零码：${String((r as { v: bigint }).v)}`);
      }
      return r;
    });
    return { kind: outcome.kind, detail: outcome.detail };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 1. D385 封堵、ptr<T> 退役、raw(mut) 协变与封闭方法集
// ---------------------------------------------------------------------------
test("FFI-1 T1：ptr<T> 退役报 E0347，raw(mut) -> raw 隐式协变且反向报 E0345", () => {
  const ptrCodes = checkRawCodes(`fn bad(p: ptr<i32>) -> void {}\n`);
  assert.ok(ptrCodes.includes("E0347_UNDECLARED_NAME"), `ptr<i32> 应报 E0347，实得 ${JSON.stringify(ptrCodes)}`);

  const covOk = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `
fn accept_ro(p: raw i32) -> usize { return p.addr() }
fn accept_ro_opt(p: raw? i32) -> bool { return p is null }
fn ok(pm: raw(mut) i32, pmo: raw(mut)? i32, a: raw i32, b: raw i32) -> bool {
  val r1: raw i32 = pm
  val r2: raw? i32 = pm
  val r3: raw? i32 = pmo
  val _u: usize = accept_ro(pm)
  val _b: bool = accept_ro_opt(pmo)
  return a == b && a != r1 && r2 is some(_) && r3 is null
}
`,
    },
    "main.jn",
  );
  assert.deepEqual(covOk.codes, [], `raw(mut) 协变正例应零诊断，实得 ${JSON.stringify(covOk.codes)}`);

  const revErr = checkRawCodes(`fn bad(p: raw i32) -> raw(mut) i32 { return p }\n`);
  assert.ok(revErr.includes("E0345_TYPE_MISMATCH"), `raw -> raw(mut) 应报 E0345，实得 ${JSON.stringify(revErr)}`);

  // 内建 as_ptr / as_mut_ptr 精确返回 TypeRef("raw", T)，拒绝错元素类型或只读转可写
  const ptrRetBad = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `fn bad(v: Vec<i32>) -> void { mask [Unsafe] { val _p: raw u8 = v.as_ptr() } }\n`,
    },
    "main.jn",
  );
  assert.ok(hasCode(ptrRetBad.codes, "E0345"), `Vec<i32>.as_ptr() 赋给 raw u8 应报 E0345，实得 ${JSON.stringify(ptrRetBad.codes)}`);

  const mutPtrRetBad = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `fn bad(v: Vec<i32>) -> void { mask [Unsafe] { val _p: raw(mut) i32 = v.as_ptr() } }\n`,
    },
    "main.jn",
  );
  assert.ok(hasCode(mutPtrRetBad.codes, "E0345"), `Vec<i32>.as_ptr() 赋给 raw(mut) i32 应报 E0345，实得 ${JSON.stringify(mutPtrRetBad.codes)}`);

  // F2 控制流壳正交矩阵（SOP §5 G2 ④）：非可空 raw / raw(mut) / raw (i32?) 在 == / != / 对称 null == p / 绑定 / if / match / catch 拒收 null
  const nullNonNullableCases: readonly (readonly [string, string])[] = [
    ["raw == null", `fn f(p: raw i32) -> bool { return p == null }\n`],
    ["null == raw", `fn f(p: raw i32) -> bool { return null == p }\n`],
    ["raw(mut) != null", `fn f(p: raw(mut) i32) -> bool { return p != null }\n`],
    ["raw (i32?) == null", `fn f(p: raw (i32?)) -> bool { return p == null }\n`],
    ["bind null to raw", `fn f() -> void { val _p: raw i32 = null }\n`],
    ["if shell null -> raw", `fn f(c: bool, q: raw i32) -> raw i32 { return if c { q } else { null } }\n`],
    ["match shell null -> raw", `fn f(k: i64, q: raw i32) -> raw i32 { return match k { 0 -> q _ -> null } }\n`],
    ["catch shell null -> raw", `error E { Bad }\nfn mk(q: raw i32) -> raw i32 ! E { return q }\nfn f(q: raw i32) -> raw i32 { return mk(q) catch { null } }\n`],
  ];
  for (const [label, src] of nullNonNullableCases) {
    const codes = checkRawCodes(src);
    assert.ok(hasCode(codes, "E0345"), `[${label}] 须报 E0345，实得 ${JSON.stringify(codes)}`);
  }

  // 可空 raw? / raw(mut)? 在控制流壳与判空窄化中合法
  const nullNullableOk = checkRawCodes(`
error E { Bad }
fn mk(q: raw i32) -> raw i32 ! E { return q }
fn ok(c: bool, k: i64, p: raw? i32, pm: raw(mut)? i32, q: raw i32) -> usize {
  val _a: raw? i32 = if c { q } else { null }
  val _b: raw? i32 = match k { 0 -> q _ -> null }
  val _c: raw? i32 = mk(q) catch { null }
  if p != null && pm != null {
    val ro: raw i32 = p
    val rw: raw(mut) i32 = pm
    return ro.addr() + rw.addr()
  }
  return 0
}
`);
  assert.deepEqual(nullNullableOk, [], `可空 raw?/raw(mut)? 壳与窄化应零诊断，实得 ${JSON.stringify(nullNullableOk)}`);

  // F1 多跳别名 + 跨模块导出别名（m.Al.make / import sub.m.{Al}）
  const multiHopAliasBad = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "sub/m.jn": `module sub.m\npub struct S { pub v: i64 }\nimpl S {\n  @unsafe_api("pre")\n  pub fn make() -> S { return S { v: 1 } }\n}\npub type ExportAl = S\n`,
      "main.jn": `module main\nimport sub.m.{ExportAl}\nimport sub.m\ntype Hop2 = ExportAl\nfn a() -> i64 { return ExportAl.make().v }\nfn b() -> i64 { return m.ExportAl.make().v }\nfn c() -> i64 { return Hop2.make().v }\n`,
    },
    "main.jn",
  );
  assert.equal(
    multiHopAliasBad.codes.filter((c) => c.startsWith("E0611")).length,
    3,
    `多跳与跨模块别名调用 @unsafe_api 须各报 1 次 E0611，实得 ${JSON.stringify(multiHopAliasBad.codes)}`,
  );
});

test("FFI-1 T2：raw 杂项语义边界（非 TrivialCopy read/write、drop、own、new raw、impl raw、dyn 擦除、模式匹配）", () => {
  const nonTrivRead = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `
fn bad(p: raw String) -> String {
  mask [Unsafe] {
    return p.read()
  }
}
`,
    },
    "main.jn",
  );
  assert.ok(hasCode(nonTrivRead.codes, "E0515"), `raw String.read() 应报 E0515，实得 ${JSON.stringify(nonTrivRead.codes)}`);

  const dropRaw = checkRawCodes(`fn bad(p: raw i32) -> void { drop p }\n`);
  assert.ok(hasCode(dropRaw, "E0221"), `drop raw 应报 E0221，实得 ${JSON.stringify(dropRaw)}`);

  const ownRaw = checkRawCodes(`fn bad(p: raw i32) -> raw i32 { return own p }\n`);
  assert.ok(hasCode(ownRaw, "W0203"), `own raw 应报 W0203，实得 ${JSON.stringify(ownRaw)}`);

  const newRaw = checkRawCodes(`fn bad() -> void { val p: raw i32 = new raw 1 }\n`);
  assert.ok(hasCode(newRaw, "E0307"), `new raw 应报 E0307，实得 ${JSON.stringify(newRaw)}`);

  const dynRaw = checkRawCodes(`trait Tr { fn m(self) -> void }\nfn bad(p: raw i32) -> void { val d: dyn Tr = p }\n`);
  assert.ok(hasCode(dynRaw, "E0512"), `raw -> dyn 应报 E0512，实得 ${JSON.stringify(dynRaw)}`);

  const patRaw = checkRawCodes(`fn bad(p: raw i32) -> i64 { return match p { 0 -> 1 _ -> 2 } }\n`);
  assert.ok(hasCode(patRaw, "E0345"), `raw 非 null 字面量模式应报 E0345，实得 ${JSON.stringify(patRaw)}`);

  const rawDefault = checkRawCodes(`fn mk<T: Default>() -> T { return T.default() }\nfn bad() -> raw i32 { return mk<raw i32>() }\n`);
  assert.ok(hasCode(rawDefault, "E0515"), `raw 不应满足 Default，实得 ${JSON.stringify(rawDefault)}`);

  const rawOptDefault = checkRawCodes(`fn mk<T: Default>() -> T { return T.default() }\nfn ok() -> raw? i32 { return mk<raw? i32>() }\n`);
  assert.deepEqual(rawOptDefault, [], `raw? 经 T? 应满足 Default，实得 ${JSON.stringify(rawOptDefault)}`);
});

// ---------------------------------------------------------------------------
// 2. E0612 单一报出防重（核对补充 #6）与属性附着/配对规则
// ---------------------------------------------------------------------------
test("FFI-1 T3（核对补充 #6）：E0612 同一属性仅报一次不重复；@unsafe_api 禁 trait/impl Trait、空串报 E0112、配对 .jni/.jn 报 E0114", () => {
  const countCode = (codes: readonly string[], short: string): number =>
    codes.filter((c) => c === short || c.startsWith(`${short}_`)).length;

  const singleUnsafeApi = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = []\n`,
      "main.jn": `@unsafe_api("前置条件")\nfn danger() -> i64 { return 0 }\n`,
    },
    "main.jn",
  );
  assert.equal(countCode(singleUnsafeApi.codes, "E0612"), 1, `单个 @unsafe_api 须恰报 1 次 E0612，实得 ${JSON.stringify(singleUnsafeApi.codes)}`);

  const singleSafeSend = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = []\n`,
      "main.jn": `@safe_send("独占")\nstruct H { p: raw u8 }\n`,
    },
    "main.jn",
  );
  assert.equal(countCode(singleSafeSend.codes, "E0612"), 1, `单个 @safe_send 须恰报 1 次 E0612，实得 ${JSON.stringify(singleSafeSend.codes)}`);

  const onTrait = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `trait T {\n  @unsafe_api("禁止")\n  fn f(self) -> void\n}\n`,
    },
    "main.jn",
  );
  assert.ok(hasCode(onTrait.codes, "E0112"), `@unsafe_api 附着 trait 应报 E0112，实得 ${JSON.stringify(onTrait.codes)}`);

  const onImplTrait = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "main.jn": `trait T { fn f(self) -> void }\nstruct S { x: i64 }\nimpl T for S {\n  @unsafe_api("禁止")\n  fn f(self) -> void {}\n}\n`,
    },
    "main.jn",
  );
  assert.ok(hasCode(onImplTrait.codes, "E0112"), `@unsafe_api 附着 impl Trait 应报 E0112，实得 ${JSON.stringify(onImplTrait.codes)}`);

  const emptyStr = checkRawCodes(`@unsafe_api("")\nfn f() -> void {}\n`);
  assert.ok(hasCode(emptyStr, "E0112"), `@unsafe_api("") 应报 E0112，实得 ${JSON.stringify(emptyStr)}`);

  // 配对 .jni/.jn（D195）：.jni 未标 @unsafe_api 而 .jn 新增 -> E0114
  const mismatch = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "mod.jni": "```jenny\nmodule mod\npub fn danger(x: i64) -> i64\n```\n",
      "mod.jn": `module mod\n@unsafe_api("前置条件")\npub fn danger(x: i64) -> i64 { return x }\n`,
    },
    "mod.jn",
  );
  assert.ok(mismatch.codes.includes("E0114_BLUEPRINT_SIGNATURE_MISMATCH"), `配对 .jni 未标而 .jn 新增 @unsafe_api 应报 E0114，实得 ${JSON.stringify(mismatch.codes)}`);

  // 配对 .jni/.jn（D195）：.jni 标 @unsafe_api 而 .jn 省略 -> .jn 自动沿用，块外调用仍报 E0611
  const inheritBp = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = ["Unsafe"]\n`,
      "mod.jni": "```jenny\nmodule mod\n@unsafe_api(\"前置条件\")\npub fn danger(x: i64) -> i64\n```\n",
      "mod.jn": `module mod\npub fn danger(x: i64) -> i64 { return x }\nfn caller() -> i64 { return danger(1) }\n`,
    },
    "mod.jn",
  );
  assert.ok(hasCode(inheritBp.codes, "E0611"), `.jn 省略 @unsafe_api 须沿用 .jni 声明并在块外调用报 E0611，实得 ${JSON.stringify(inheritBp.codes)}`);

  // 配对 .jni/.jn：仅 .jni 写 @unsafe_api 且无 Unsafe 授予 -> 全包仅报 1 次 E0612（不叠报）
  const pairedDedup = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = []\n`,
      "mod.jni": "```jenny\nmodule mod\n@unsafe_api(\"前置条件\")\npub fn danger(x: i64) -> i64\n```\n",
      "mod.jn": `module mod\npub fn danger(x: i64) -> i64 { return x }\n`,
    },
    "mod.jn",
  );
  assert.equal(countCode(pairedDedup.codes, "E0612"), 1, `配对 .jni 单侧 @unsafe_api 须恰报 1 次 E0612，实得 ${JSON.stringify(pairedDedup.codes)}`);
});

// ---------------------------------------------------------------------------
// 3. verify/ffi/ffi_safe.ts（E0601 入口单测，用户决策 Q1(3)）
// ---------------------------------------------------------------------------
test("FFI-1 T4（用户决策 Q1(3)）：verify/ffi/ffi_safe.ts 精确拦截非 FfiSafe 与顶层 [N]U（E0601）", () => {
  const parseParamTypes = (sigParams: string) => {
    const src = `struct Plain { x: i32 }\nenum Kind { A, B }\nfn f(${sigParams}) -> void {}\n`;
    const { tokens } = lex(src, "ffi_safe_probe.jn");
    const { file } = parseTokens(tokens, "ffi_safe_probe.jn");
    const core = coreOf(file);
    const ix = baseIndex(buildIndex([core]));
    const fn = core.items.find((it): it is FnDecl => it.kind === "FnDecl")!;
    return { ix, params: fn.params.map((p) => p.type!) };
  };

  // 正例：12 数值标量 + isize/usize + raw void + raw(mut) u8 + raw? i32 + raw(mut)? void + raw [4]u8
  const ok = parseParamTypes("a: i8, b: u64, c: f32, d: f64, e: isize, f: usize, g: raw void, h: raw(mut) u8, i: raw? i32, j: raw(mut)? void, k: raw [4]u8");
  const okDiags = checkFfiSignatureTypes(ok.ix, ok.params, null);
  assert.deepEqual(okDiags, [], `合法 FFI 签名类型不应报 E0601，实得 ${JSON.stringify(okDiags)}`);

  // 反例：bool / char / enum / struct(无 repr(C)) / Phantom<i64> / String / 顶层 [4]u8
  const badCases = [
    ["bool", "x: bool"],
    ["char", "x: char"],
    ["enum", "x: Kind"],
    ["struct", "x: Plain"],
    ["Phantom<i64>", "x: Phantom<i64>"],
    ["String", "x: String"],
    ["顶层 [4]u8", "x: [4]u8"],
  ] as const;
  for (const [label, sig] of badCases) {
    const { ix, params } = parseParamTypes(sig);
    const d = checkFfiSignatureType(ix, params[0]!, false, "extern 函数参数");
    assert.ok(d !== null && d.code === "E0601_NOT_FFI_SAFE", `${label} 应触发 E0601，实得 ${JSON.stringify(d)}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Phantom<T> 静态语义：协议、DropEff、TreeOnly、用户同名遮蔽
// ---------------------------------------------------------------------------
test("FFI-1 T5（用户决策 Q1(2)）：Phantom<T> 协议（Eq/Hash/条件 Clone，无 Default/Ord）、DropEff、TreeOnly 与用户遮蔽", () => {
  // Phantom<NoClone> 不满足 Clone（条件实现）
  const noClone = checkRawCodes(`
struct NoClone { h: heap i64 }
fn need_clone<T: Clone>(x: T) -> T { return x.clone() }
fn bad(m: Phantom<NoClone>) -> Phantom<NoClone> { return need_clone<Phantom<NoClone>>(m) }
`);
  assert.ok(hasCode(noClone, "E0515"), `Phantom<NoClone> 不应满足 Clone，实得 ${JSON.stringify(noClone)}`);

  // Phantom<i64> 不满足 Default，也不满足 Ord
  const noDef = checkRawCodes(`fn mk<T: Default>() -> T { return T.default() }\nfn bad() -> Phantom<i64> { return mk<Phantom<i64>>() }\n`);
  assert.ok(hasCode(noDef, "E0515"), `Phantom<i64> 不应满足 Default，实得 ${JSON.stringify(noDef)}`);
  const noOrd = checkRawCodes(`fn cmp<T: Ord>(a: T, b: T) -> Ordering { return a.compare(b) }\nfn bad(a: Phantom<i64>, b: Phantom<i64>) -> Ordering { return cmp<Phantom<i64>>(a, b) }\n`);
  assert.ok(hasCode(noOrd, "E0515"), `Phantom<i64> 不应满足 Ord，实得 ${JSON.stringify(noOrd)}`);

  // Phantom<borrow i64> 穿透 TreeOnly -> 装入 handle 报 E0335
  const treeOnlyHandle = checkRawCodes(`
struct Wrap { m: Phantom<borrow i64> }
fn bad(x: Vec<i64>) -> void {
  rcheck(x) {
    val _h: handle(own) Wrap = new handle Wrap { m: Phantom {} }
  }
}
`);
  assert.ok(hasCode(treeOnlyHandle, "E0335"), `Phantom<borrow i64> 进 handle 应报 E0335，实得 ${JSON.stringify(treeOnlyHandle)}`);

  // Phantom<FileCloser> 穿透 DropEff -> 触发 E0204
  const dropEff = checkPkg(
    {
      "Tapestry.toml": `[package]\nallow_effects = []\n\n[dependencies]\nstd = { allow_effects = ["IO"] }\n`,
      "main.jn": `
import std.io.{println}
struct FileCloser { fd: i64 }
impl FileCloser {
  fn drop(own self) {
    println("close")
  }
}
struct GhostHolder { m: Phantom<FileCloser> }
fn bad() -> void {
  val _g: GhostHolder = GhostHolder { m: Phantom {} }
}
`,
    },
    "main.jn",
  );
  assert.ok(dropEff.codes.includes("E0204_EFFECT_GRANT_VIOLATION"), `Phantom<FileCloser> 应传导 DropEff 报 E0204，实得 ${JSON.stringify(dropEff.codes)}`);

  // 预导入内建类型重名保护：用户顶层声明 struct Phantom<T> 报 E0317_DUPLICATE_NAME
  const dupPhantom = checkRawCodes(`struct Phantom<T> { pub tag: i64 }\n`);
  assert.ok(hasCode(dupPhantom, "E0317"), `用户重名 struct Phantom<T> 应报 E0317，实得 ${JSON.stringify(dupPhantom)}`);
});

// ---------------------------------------------------------------------------
// 5. Phantom<T> 0B 布局 + ZST 容器（Vec / [4] / heap）+ RawBox + FaultCode 双后端实跑（核对补充 #2/#8）
// ---------------------------------------------------------------------------
test("FFI-1 T6（核对补充 #2/#8）：Phantom<T> 0B 布局、Vec/[4]/heap 0 大小元素与 FaultCode.FfiBoundaryFault 双后端（jrt + C99）一致通过", () => {
  const prog = `
struct EmptyE {}
struct WrapE { a: i64, e: EmptyE }
struct WrapP { a: i64, m: Phantom<i64> }
struct RawBox<T: NonView> { tag: i64, _marker: Phantom<T> }

fn main() -> i64 {
  // 1) 0B 布局与空 struct E {} 完全同构
  if sizeof<EmptyE>() != 0 { return 1 }
  if alignof<EmptyE>() != 1 { return 2 }
  if sizeof<Phantom<i64>>() != 0 { return 3 }
  if alignof<Phantom<i64>>() != 1 { return 4 }
  if sizeof<WrapE>() != 8 { return 5 }
  if sizeof<WrapP>() != 8 { return 6 }
  if sizeof<RawBox<heap i64>>() != 8 { return 7 }

  // 2) Phantom<i64> 构造、Eq / Hash / Clone
  val p1: Phantom<i64> = Phantom {}
  val p2: Phantom<i64> = p1.clone()
  if p1 != p2 { return 8 }
  if p1.hash() != p2.hash() { return 9 }

  // 3) RawBox<heap i64>（UniqueMove 透传，运行期析构 0B 无副作用）
  val rb: RawBox<heap i64> = RawBox { tag: 99, _marker: Phantom {} }
  if rb.tag != 99 { return 10 }

  // 4) Vec<Phantom<i64>>：with_capacity / push / len / pop / clear（防除零、防 malloc(0)）
  var vp: Vec<Phantom<i64>> = Vec.with_capacity(4)
  vp.push(Phantom {})
  vp.push(Phantom {})
  vp.push(Phantom {})
  vp.push(Phantom {})
  vp.push(Phantom {})
  if vp.len() != 5 { return 11 }
  val popped: Phantom<i64>? = vp.pop()
  if popped is null { return 12 }
  if vp.len() != 4 { return 13 }
  vp.clear()
  if vp.len() != 0 { return 14 }

  // 5) [4]Phantom<i64>：0B 数组构造、len、下标与 for 遍历
  val ap: [4]Phantom<i64> = [Phantom {}, Phantom {}, Phantom {}, Phantom {}]
  if ap.len() != 4 { return 15 }
  if ap[2] != p1 { return 16 }
  var cnt: i64 = 0
  for item in ap {
    if item == p1 { cnt += 1 }
  }
  if cnt != 4 { return 17 }

  // 6) heap Phantom<i64>：堆分配与释放（防 malloc(0) UB）
  val hp: heap Phantom<i64> = new heap Phantom<i64> {}
  if *hp != p1 { return 18 }

  // 7) FaultCode.FfiBoundaryFault 名称映射（核对补充 #2）
  if FaultCode.FfiBoundaryFault.name() != "FFI_BOUNDARY_FAULT" { return 19 }

  return 0
}
`;
  // (a) jrt 执行
  const jrtRes = runJrtFn(prog, "main");
  assert.equal(jrtRes.kind, "pass", `jrt 双后端探针应通过，实得 ${JSON.stringify(jrtRes)}`);

  // (b) C99 编译与带活块审计运行（64 位）
  const workDir = mkdtempSync(join(tmpdir(), "jenny-ffi1-c99-"));
  const cacheDir = join(workDir, "cache");
  try {
    const entryFile = join(workDir, "main.jn");
    writeFileSync(entryFile, prog, "utf8");
    const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
    assert.equal(prepared.totalErrors, 0, `C99 探针前置检查应 0 错`);
    const gen = generateC99Program(
      { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile, targetPtrBytes: 8 },
      { entryMode: { kind: "main" }, auditAlloc: true, release: false, lineDirectives: true },
    );
    const build = buildC99Binary(gen, { outputPath: join(workDir, "phantom_probe"), cacheDir });
    const run = runC99Binary(build.binaryPath, { auditAlloc: true });
    assert.equal(run.exitCode, 0, `C99 Phantom 探针退出码应为 0，实得 ${run.exitCode}，stderr=${run.stderr}`);
    assert.equal(run.auditLiveAllocs, 0, `C99 Phantom 探针活块审计应为 0，实得 ${run.auditLiveAllocs}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 6. jrt 与 C99 对 raw 指针运行期显式失败关闭探针（核对补充 #7）
// ---------------------------------------------------------------------------
test("FFI-1 T7（核对补充 #7）：jrt 对 as_ptr/as_mut_ptr/read/write/offset/addr/cast/import c raw 显式失败关闭，C99 拒 raw", () => {
  const tomlBase = `[package]\nname = "app"\nallow_effects = ["Unsafe"]\n`;
  const tomlFfi = `[package]\nname = "app"\nallow_effects = ["Unsafe"]\n\n[ffi]\nc = { headers = ["libc.so"], effects = [] }\n`;

  const cases: readonly (readonly [string, string, string])[] = [
    [
      "Vec.as_ptr",
      `fn probe() -> usize {\n  var v: Vec<i32> = Vec.new()\n  v.push(1)\n  var p: raw? i32 = null\n  mask [Unsafe] {\n    p = v.as_ptr()\n  }\n  return 0\n}\n`,
      tomlBase,
    ],
    [
      "Vec.as_mut_ptr",
      `fn probe() -> usize {\n  var v: Vec<i32> = Vec.new()\n  v.push(1)\n  var p: raw(mut)? i32 = null\n  mask [Unsafe] {\n    p = v.as_mut_ptr()\n  }\n  return 0\n}\n`,
      tomlBase,
    ],
    [
      "import c raw",
      `import c "libc.so" as c\nfn probe() -> usize {\n  var p: raw? i32 = null\n  mask [Unsafe] {\n    p = c.make_ptr()\n  }\n  return 0\n}\n`,
      tomlFfi,
    ],
    [
      "raw.addr / read via as_ptr",
      `fn helper(p: raw i32) -> i32 {\n  var v: i32 = 0\n  mask [Unsafe] {\n    v = p.read()\n  }\n  return v\n}\nfn probe() -> i32 {\n  var v: Vec<i32> = Vec.new()\n  v.push(7)\n  var out: i32 = 0\n  mask [Unsafe] {\n    val p: raw i32 = v.as_ptr()\n    out = helper(p)\n  }\n  return out\n}\n`,
      tomlBase,
    ],
  ];

  for (const [label, src, cfg] of cases) {
    const res = runJrtFn(src, "probe", cfg);
    assert.equal(res.kind, "unrunnable", `jrt 探针 [${label}] 必须显式失败关闭为 unrunnable，实得 ${JSON.stringify(res)}`);
    assert.ok(res.detail.includes("FFI-2"), `jrt 探针 [${label}] 须注明留待 FFI-2，实得 ${res.detail}`);
  }

  // 直接触发 raw 方法分支（通过外部传入 raw 参数并调用 p.addr() / p.read() / p.cast<u8>() / p == p）
  const rawMethodProg = `
fn use_raw_addr(p: raw i32) -> usize { return p.addr() }
fn use_raw_cast(p: raw i32) -> raw u8 { return p.cast<u8>() }
fn use_raw_eq(a: raw i32, b: raw i32) -> bool { return a == b }
fn use_raw_read(p: raw i32) -> i32 {
  var r: i32 = 0
  mask [Unsafe] { r = p.read() }
  return r
}
`;
  const dir = mkdtempSync(join(tmpdir(), "jenny-ffi1-jrt-rawm-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), tomlBase, "utf8");
    const entry = join(dir, "main.jn");
    writeFileSync(entry, rawMethodProg, "utf8");
    const prepared = prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
    assert.equal(prepared.totalErrors, 0);
    const parsed = parseSource(rawMethodProg, entry);
    const ld = load(parsed.inputs);
    for (const [fnName, arity] of [["use_raw_addr", 1], ["use_raw_cast", 1], ["use_raw_eq", 2], ["use_raw_read", 1]] as const) {
      const f = ld.fns[fnName];
      assert.ok(f !== undefined, `未找到 ${fnName}`);
      const o = runOne(ld, fnName, () => (arity === 2 ? f(null as never, null as never) : f(null as never)));
      assert.equal(o.kind, "unrunnable", `jrt [${fnName}] 必须显式失败关闭为 unrunnable，实得 ${JSON.stringify(o)}`);
      assert.ok(o.detail.includes("FFI-2"), `jrt [${fnName}] 须注明留待 FFI-2，实得 ${o.detail}`);
    }

    // C99 显式拒绝 raw 类型
    assert.throws(
      () =>
        generateC99Program(
          { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile: entry, targetPtrBytes: 8 },
          { entryMode: { kind: "all_fns" }, auditAlloc: false },
        ),
      (err: unknown) => err instanceof C99UnsupportedError && err.code === "DOMAIN_DEFERRED_TO_V0_3",
      "C99 后端遇到 raw 类型应显式抛 C99UnsupportedError(DOMAIN_DEFERRED_TO_V0_3)",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`FFI-1 综合单测与双后端探针：${passed} 项全部通过。`);
