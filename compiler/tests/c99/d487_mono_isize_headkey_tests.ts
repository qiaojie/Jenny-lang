// ============================================================================
// tests/c99/d487_mono_isize_headkey_tests —— D487 isize/usize 宿主头键规范化双端与双字长回归套件
//
// 依据：docs/handoff/T-20261215-d487-mono-isize-headkey.md §2.2；
//       决策 Q1（选 A：同批根治 type_subst.ts + mono.ts + jrt.ts + decl_check/call_sig.ts）。
// 覆盖：64 位（targetPtrBytes: 8）与 32 位（targetPtrBytes: 4）双档单态化收集、C99 代码生成、
//       以及 64 位 jrt ↔ C99 原生双端实跑（含 auditAlloc == 0）：
//   1. 扩展 Trait 实例方法（仅经 isize/usize 调用定宽 impl，返回 bool / Self / Self?）；
//   2. 反向目标别名（impl for isize/usize 仅经 i64/u64 或 32 位 i32/u32 调用）；
//   3. 混合调用去重（isize + i64 / 32 位 isize + i32、usize + u64 / 32 位 usize + u32 仅生一份单态实例与唯一 C 符号）；
//   4. 扩展 Trait 静态关联函数（trait Mk { fn mk(v: Self) -> Self } 的 isize.mk / usize.mk 与反向调用）；
//   5. dyn 虚表擦除（val d: dyn Ext = isize / usize 与反向 impl for isize 的 dyn 擦除）；
//   6. Trait 默认方法（trait WithDef { fn twice(self) -> Self { ... } } 经 isize/usize 调用）；
//   7. 泛型结构体包裹 @operator("+") 与 Display（Wrap<isize> 命中 impl Wrap<i64>/Wrap<i32>）。
// 既可独立运行：`cd compiler && node tests/c99/d487_mono_isize_headkey_tests.ts`
// 亦导出 `runD487MonoIsizeHeadkeyTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T22）。
// 约束：零模块级可变状态（E37 安全）；全部正例内置 prepareCheckedCoreProgram 零诊断前置校验。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";

export interface D487TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

function formatCheckDiags(prepared: ReturnType<typeof prepareCheckedCoreProgram>): string {
  const lines: string[] = [];
  for (const r of prepared.checks) {
    for (const fd of r.current.fenceDiags) lines.push(`[fence] ${fd.file}:${fd.line} ${fd.message}`);
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) lines.push(`${r.file}:${d.span.startLine}:${d.span.startCol} ${d.code ?? ""} ${d.message}`);
    }
    for (const p of r.paired) lines.push(`${p.diag.span.file}:${p.diag.span.startLine} ${p.diag.code ?? ""} ${p.diag.message}`);
  }
  return lines.join("\n");
}

function unwrapJrtInt(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (v !== null && typeof v === "object" && "v" in v && typeof (v as { v: unknown }).v === "bigint") {
    return (v as { v: bigint }).v;
  }
  throw new Error(`无法提取 jrt 整数返回值：${String(v)}`);
}

function extractMonoFnLines(lowerDump: string): readonly string[] {
  const lines = lowerDump.split("\n");
  const start = lines.findIndex((l) => l.startsWith("[MonoFns]"));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i]!;
    if (l.startsWith("[")) break;
    if (l.trim() !== "") out.push(l.trim());
  }
  return out;
}

function extractVTableLines(lowerDump: string): readonly string[] {
  const lines = lowerDump.split("\n");
  const start = lines.findIndex((l) => l.startsWith("[VTables]"));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i]!;
    if (l.startsWith("[")) break;
    if (l.trim() !== "") out.push(l.trim());
  }
  return out;
}

type GeneratedC99 = ReturnType<typeof generateC99Program>;

function checkAndGenC99(
  entryFile: string,
  targetPtrBytes: 4 | 8,
  fnName = "main",
): { readonly prepared: ReturnType<typeof prepareCheckedCoreProgram>; readonly gen: GeneratedC99 } {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes });
  assert.equal(
    prepared.totalErrors,
    0,
    `[ptrBytes=${targetPtrBytes}] 前置 check 报错：\n${formatCheckDiags(prepared)}`,
  );
  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes,
    },
    { entryMode: { kind: "fn", fnName }, auditAlloc: true },
  );
  return { prepared, gen };
}

function runDual64(
  dir: string,
  cacheDir: string,
  tag: string,
  entryFile: string,
  expected: bigint,
): GeneratedC99 {
  const { prepared, gen } = checkAndGenC99(entryFile, 8, "main");

  // 1. jrt 实跑
  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns["main"];
  assert.ok(f !== undefined, `${tag}: jrt 未生成 main`);
  let rv: unknown;
  const out = runOne(ld, "main", () => {
    rv = f();
    return rv as never;
  });
  assert.equal(out.kind, "pass", `${tag}: jrt main 失败：${out.kind} ${out.detail}`);
  const jrtVal = unwrapJrtInt(rv);
  assert.equal(jrtVal, expected, `${tag}: jrt 返回 ${jrtVal}，期望 ${expected}`);

  // 2. C99 原生编译 + 实跑 + 活块审计
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_${tag}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.equal(run.exitCode, 0, `${tag}: C99 退出码 ${run.exitCode}：stdout=${run.stdout} stderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `${tag}: C99 活块泄漏：${run.stderr}`);
  const c99Val = BigInt(run.stdout.trim());
  assert.equal(c99Val, expected, `${tag}: C99 返回 ${c99Val}，期望 ${expected}`);
  assert.equal(jrtVal, c99Val, `${tag}: 双端分叉 jrt=${jrtVal} vs c99=${c99Val}`);
  return gen;
}

export function runD487MonoIsizeHeadkeyTests(quiet = false): D487TestSummary {
  const t0 = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "jenny_d487_mono_"));
  const cacheDir = defaultC99TestCacheDir();
  mkdirSync(cacheDir, { recursive: true });
  let passed = 0;
  let failed = 0;

  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`PASS ${name}`);
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`FAIL ${name}\n  -> ${msg}`);
    }
  };

  try {
    // -----------------------------------------------------------------------
    // 1. 扩展 Trait 实例方法（仅在 isize/usize 上调用，64 位命中 i64/u64，32 位命中 i32/u32）
    // -----------------------------------------------------------------------
    runCase("1 扩展 Trait 实例方法：仅经 isize/usize 调用定宽 impl（bool / Self / Self?，64+32 位）", () => {
      const src = [
        "trait SignedExt {",
        "  fn is_pow2(self) -> bool",
        "  fn next_pow2(self) -> Self?",
        "  fn plus_tag(self) -> Self",
        "}",
        "impl SignedExt for i32 {",
        "  pub fn is_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_pow2(self) -> Self? {",
        "    if self <= 0 { return null }",
        "    var p: i32 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "  pub fn plus_tag(self) -> Self { return self + 32 }",
        "}",
        "impl SignedExt for i64 {",
        "  pub fn is_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_pow2(self) -> Self? {",
        "    if self <= 0 { return null }",
        "    var p: i64 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "  pub fn plus_tag(self) -> Self { return self + 64 }",
        "}",
        "trait UnsignedExt {",
        "  fn is_u_pow2(self) -> bool",
        "  fn next_u_pow2(self) -> Self?",
        "}",
        "impl UnsignedExt for u32 {",
        "  pub fn is_u_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_u_pow2(self) -> Self? {",
        "    if self == 0 { return null }",
        "    var p: u32 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "}",
        "impl UnsignedExt for u64 {",
        "  pub fn is_u_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_u_pow2(self) -> Self? {",
        "    if self == 0 { return null }",
        "    var p: u64 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "}",
        "fn main() -> i64 {",
        "  val s1: isize = isize { 16 }",
        "  val s2: isize = isize { 17 }",
        "  val s0: isize = isize { 0 }",
        "  val u1: usize = usize { 8 }",
        "  val u2: usize = usize { 9 }",
        "  var acc: i64 = 0",
        "  if s1.is_pow2() { acc = acc + 100 }",
        "  if !s2.is_pow2() { acc = acc + 10 }",
        "  val np: isize = s2.next_pow2() ?? isize { 0 }",
        "  val np0: isize = s0.next_pow2() ?? isize { 7 }",
        "  val pt: isize = s1.plus_tag()",
        "  if u1.is_u_pow2() { acc = acc + 1000 }",
        "  val unp: usize = u2.next_u_pow2() ?? usize { 0 }",
        "  return acc + np.as<i64>() + np0.as<i64>() + pt.as<i64>() + unp.as<i64>()",
        "}",
      ].join("\n");
      const file = join(tmp, "c1_ext_inst.jn");
      writeFileSync(file, src, "utf8");

      // 64 位双端实跑：100 + 10 + 32 + 7 + (16+64) + 1000 + 16 = 1245
      const gen64 = runDual64(tmp, cacheDir, "c1", file, 1245n);
      const fns64 = extractMonoFnLines(gen64.lowerDump);
      assert.ok(fns64.some((l) => l.includes("i64:SignedExt#is_pow2[i64]<>")), `64 位应命中 i64:SignedExt#is_pow2：\n${fns64.join("\n")}`);
      assert.ok(fns64.some((l) => l.includes("i64:SignedExt#next_pow2[i64]<>")), "64 位应命中 i64:SignedExt#next_pow2");
      assert.ok(fns64.some((l) => l.includes("i64:SignedExt#plus_tag[i64]<>")), "64 位应命中 i64:SignedExt#plus_tag");
      assert.ok(fns64.some((l) => l.includes("u64:UnsignedExt#is_u_pow2[u64]<>")), "64 位应命中 u64:UnsignedExt#is_u_pow2");
      assert.ok(fns64.some((l) => l.includes("u64:UnsignedExt#next_u_pow2[u64]<>")), "64 位应命中 u64:UnsignedExt#next_u_pow2");
      assert.ok(!fns64.some((l) => l.includes("i32:SignedExt#") || l.includes("u32:UnsignedExt#")), "64 位不应误收集 32 位实例");

      // 32 位单态化与 C99 代码生成
      const { gen: gen32 } = checkAndGenC99(file, 4, "main");
      const fns32 = extractMonoFnLines(gen32.lowerDump);
      assert.ok(fns32.some((l) => l.includes("i32:SignedExt#is_pow2[i32]<>")), `32 位应命中 i32:SignedExt#is_pow2：\n${fns32.join("\n")}`);
      assert.ok(fns32.some((l) => l.includes("i32:SignedExt#next_pow2[i32]<>")), "32 位应命中 i32:SignedExt#next_pow2");
      assert.ok(fns32.some((l) => l.includes("i32:SignedExt#plus_tag[i32]<>")), "32 位应命中 i32:SignedExt#plus_tag");
      assert.ok(fns32.some((l) => l.includes("u32:UnsignedExt#is_u_pow2[u32]<>")), "32 位应命中 u32:UnsignedExt#is_u_pow2");
      assert.ok(fns32.some((l) => l.includes("u32:UnsignedExt#next_u_pow2[u32]<>")), "32 位应命中 u32:UnsignedExt#next_u_pow2");
      assert.ok(!fns32.some((l) => l.includes("i64:SignedExt#") || l.includes("u64:UnsignedExt#")), "32 位不应误收集 64 位实例");
    });

    // -----------------------------------------------------------------------
    // 2. 反向别名：impl for isize/usize 仅经 i64/u64（32 位经 i32/u32）调用
    // -----------------------------------------------------------------------
    runCase("2 反向别名：impl for isize/usize 经定宽整型调用（64+32 位）", () => {
      const src64 = [
        "trait RevS { fn rev_s(self) -> isize }",
        "trait RevU { fn rev_u(self) -> usize }",
        "impl RevS for isize { pub fn rev_s(self) -> isize { return self * isize { 3 } + isize { 1 } } }",
        "impl RevU for usize { pub fn rev_u(self) -> usize { return self + usize { 5 } } }",
        "fn main() -> i64 {",
        "  val a: i64 = 10",
        "  val b: u64 = 20",
        "  return a.rev_s().as<i64>() + b.rev_u().as<i64>()",
        "}",
      ].join("\n");
      const f64 = join(tmp, "c2_rev_64.jn");
      writeFileSync(f64, src64, "utf8");
      const gen64 = runDual64(tmp, cacheDir, "c2_64", f64, 56n);
      const fns64 = extractMonoFnLines(gen64.lowerDump);
      assert.ok(fns64.some((l) => l.includes("i64:RevS#rev_s[i64]<>")), "64 位反向 impl for isize 应落入 i64 键");
      assert.ok(fns64.some((l) => l.includes("u64:RevU#rev_u[u64]<>")), "64 位反向 impl for usize 应落入 u64 键");

      const src32 = [
        "trait RevS { fn rev_s(self) -> isize }",
        "trait RevU { fn rev_u(self) -> usize }",
        "impl RevS for isize { pub fn rev_s(self) -> isize { return self * isize { 3 } + isize { 1 } } }",
        "impl RevU for usize { pub fn rev_u(self) -> usize { return self + usize { 5 } } }",
        "fn main() -> i64 {",
        "  val a: i32 = 10",
        "  val b: u32 = 20",
        "  return a.rev_s().as<i64>() + b.rev_u().as<i64>()",
        "}",
      ].join("\n");
      const f32 = join(tmp, "c2_rev_32.jn");
      writeFileSync(f32, src32, "utf8");
      const { gen: gen32 } = checkAndGenC99(f32, 4, "main");
      const fns32 = extractMonoFnLines(gen32.lowerDump);
      assert.ok(fns32.some((l) => l.includes("i32:RevS#rev_s[i32]<>")), "32 位反向 impl for isize 应落入 i32 键");
      assert.ok(fns32.some((l) => l.includes("u32:RevU#rev_u[u32]<>")), "32 位反向 impl for usize 应落入 u32 键");
    });

    // -----------------------------------------------------------------------
    // 3. 混合调用去重：isize + i64（32 位 isize + i32）与 usize + u64（32 位 u32）只生一份单态实例
    // -----------------------------------------------------------------------
    runCase("3 混合调用去重：isize+i64/i32 与 usize+u64/u32 仅生一份实例且 C 符号唯一（64+32 位）", () => {
      const makeMixSrc = (sFixed: "i64" | "i32", uFixed: "u64" | "u32") => [
        "trait MixS { fn bump(self) -> Self }",
        "trait MixU { fn ubump(self) -> Self }",
        `impl MixS for ${sFixed} { pub fn bump(self) -> Self { return self + 7 } }`,
        `impl MixU for ${uFixed} { pub fn ubump(self) -> Self { return self + 9 } }`,
        "fn main() -> i64 {",
        "  val s1: isize = isize { 10 }",
        `  val s2: ${sFixed} = 20`,
        "  val u1: usize = usize { 3 }",
        `  val u2: ${uFixed} = 4`,
        "  return s1.bump().as<i64>() + s2.bump().as<i64>() + u1.ubump().as<i64>() + u2.ubump().as<i64>()",
        "}",
      ].join("\n");

      const f64 = join(tmp, "c3_mix_64.jn");
      writeFileSync(f64, makeMixSrc("i64", "u64"), "utf8");
      // (10+7) + (20+7) + (3+9) + (4+9) = 17 + 27 + 12 + 13 = 69
      const gen64 = runDual64(tmp, cacheDir, "c3_64", f64, 69n);
      const fns64 = extractMonoFnLines(gen64.lowerDump);
      assert.equal(fns64.filter((l) => l.includes("MixS#bump")).length, 1, `64 位 MixS#bump 应去重为 1 份：\n${fns64.join("\n")}`);
      assert.equal(fns64.filter((l) => l.includes("MixU#ubump")).length, 1, `64 位 MixU#ubump 应去重为 1 份：\n${fns64.join("\n")}`);

      const f32 = join(tmp, "c3_mix_32.jn");
      writeFileSync(f32, makeMixSrc("i32", "u32"), "utf8");
      const { gen: gen32 } = checkAndGenC99(f32, 4, "main");
      const fns32 = extractMonoFnLines(gen32.lowerDump);
      assert.equal(fns32.filter((l) => l.includes("MixS#bump")).length, 1, `32 位 MixS#bump 应去重为 1 份：\n${fns32.join("\n")}`);
      assert.equal(fns32.filter((l) => l.includes("MixU#ubump")).length, 1, `32 位 MixU#ubump 应去重为 1 份：\n${fns32.join("\n")}`);
    });

    // -----------------------------------------------------------------------
    // 4. 扩展 Trait 静态关联函数：trait Mk { fn mk(v: Self) -> Self } 的 isize.mk / usize.mk（含反向与混合去重）
    // -----------------------------------------------------------------------
    runCase("4 扩展 Trait 静态关联函数：isize.mk / usize.mk（Self 签名 + 双向 + 去重，64+32 位）", () => {
      const srcCommon = [
        "trait Mk { fn mk(v: Self) -> Self }",
        "impl Mk for i32 { pub fn mk(v: Self) -> Self { return v + 11 } }",
        "impl Mk for i64 { pub fn mk(v: Self) -> Self { return v + 22 } }",
        "impl Mk for u32 { pub fn mk(v: Self) -> Self { return v + 33 } }",
        "impl Mk for u64 { pub fn mk(v: Self) -> Self { return v + 44 } }",
        "trait MkRev { fn mk_rev(v: Self) -> Self }",
        "impl MkRev for isize { pub fn mk_rev(v: Self) -> Self { return v + isize { 5 } } }",
        "fn main() -> i64 {",
        "  val a: isize = isize.mk(isize { 10 })",
        "  val b: usize = usize.mk(usize { 20 })",
        "  val c: isize = isize.mk_rev(isize { 3 })",
        "  return a.as<i64>() + b.as<i64>() + c.as<i64>()",
        "}",
      ].join("\n");
      const fBoth = join(tmp, "c4_static.jn");
      writeFileSync(fBoth, srcCommon, "utf8");

      // 64 位：(10+22) + (20+44) + (3+5) = 32 + 64 + 8 = 104
      const gen64 = runDual64(tmp, cacheDir, "c4_64", fBoth, 104n);
      const fns64 = extractMonoFnLines(gen64.lowerDump);
      assert.ok(fns64.some((l) => l.includes("i64:Mk#mk[i64]<>")), `64 位应命中 i64:Mk#mk：\n${fns64.join("\n")}`);
      assert.ok(fns64.some((l) => l.includes("u64:Mk#mk[u64]<>")), "64 位应命中 u64:Mk#mk");
      assert.ok(fns64.some((l) => l.includes("i64:MkRev#mk_rev[i64]<>")), "64 位应命中 i64:MkRev#mk_rev");

      // 32 位应命中 i32/u32 静态实例
      const { gen: gen32 } = checkAndGenC99(fBoth, 4, "main");
      const fns32 = extractMonoFnLines(gen32.lowerDump);
      assert.ok(fns32.some((l) => l.includes("i32:Mk#mk[i32]<>")), `32 位应命中 i32:Mk#mk：\n${fns32.join("\n")}`);
      assert.ok(fns32.some((l) => l.includes("u32:Mk#mk[u32]<>")), "32 位应命中 u32:Mk#mk");
      assert.ok(fns32.some((l) => l.includes("i32:MkRev#mk_rev[i32]<>")), "32 位应命中 i32:MkRev#mk_rev");

      // 混合静态调用去重（isize.mk + i64.mk，及 impl MkRev for isize 经 i64.mk_rev 调用）
      const srcMix = [
        "trait Mk { fn mk(v: Self) -> Self }",
        "impl Mk for i64 { pub fn mk(v: Self) -> Self { return v + 22 } }",
        "trait MkRev { fn mk_rev(v: Self) -> Self }",
        "impl MkRev for isize { pub fn mk_rev(v: Self) -> Self { return v + isize { 5 } } }",
        "fn main() -> i64 {",
        "  val a: isize = isize.mk(isize { 10 })",
        "  val b: i64 = i64.mk(100)",
        "  val c: i64 = i64.mk_rev(7)",
        "  return a.as<i64>() + b + c",
        "}",
      ].join("\n");
      const fMix = join(tmp, "c4_static_mix.jn");
      writeFileSync(fMix, srcMix, "utf8");
      // 32 + 122 + 12 = 166
      const genMix = runDual64(tmp, cacheDir, "c4_mix", fMix, 166n);
      const fnsMix = extractMonoFnLines(genMix.lowerDump);
      assert.equal(fnsMix.filter((l) => l.includes("Mk#mk")).length, 1, `混合 isize.mk + i64.mk 应去重为 1 份：\n${fnsMix.join("\n")}`);
    });

    // -----------------------------------------------------------------------
    // 5. dyn 虚表擦除（isize/usize 擦除定宽 impl + 反向 impl for isize 擦除 i64/i32）
    // -----------------------------------------------------------------------
    runCase("5 dyn 虚表擦除：isize/usize 与反向 impl for isize 的 dyn Trait（64+32 位）", () => {
      const srcForward = [
        "trait DynExt { fn score(self) -> i64 }",
        "impl DynExt for i32 { pub fn score(self) -> i64 { return self.as<i64>() + 32 } }",
        "impl DynExt for i64 { pub fn score(self) -> i64 { return self + 64 } }",
        "impl DynExt for u32 { pub fn score(self) -> i64 { return self.as<i64>() + 132 } }",
        "impl DynExt for u64 { pub fn score(self) -> i64 { return self.as<i64>() + 164 } }",
        "fn call_dyn(d: dyn DynExt) -> i64 { return d.score() }",
        "fn main() -> i64 {",
        "  val x: isize = isize { 16 }",
        "  val y: usize = usize { 8 }",
        "  val dx: dyn DynExt = x",
        "  val dy: dyn DynExt = y",
        "  return call_dyn(dx) + call_dyn(dy)",
        "}",
      ].join("\n");
      const fFwd = join(tmp, "c5_dyn_fwd.jn");
      writeFileSync(fFwd, srcForward, "utf8");
      // (16+64) + (8+164) = 80 + 172 = 252
      const gen64 = runDual64(tmp, cacheDir, "c5_fwd", fFwd, 252n);
      const vt64 = extractVTableLines(gen64.lowerDump);
      assert.ok(vt64.some((l) => l.includes("jn_vt_i64_DynExt") && l.includes("methods=[score]")), `64 位缺 i64 DynExt 虚表：\n${vt64.join("\n")}`);
      assert.ok(vt64.some((l) => l.includes("jn_vt_u64_DynExt") && l.includes("methods=[score]")), `64 位缺 u64 DynExt 虚表：\n${vt64.join("\n")}`);

      const { gen: gen32 } = checkAndGenC99(fFwd, 4, "main");
      const vt32 = extractVTableLines(gen32.lowerDump);
      assert.ok(vt32.some((l) => l.includes("jn_vt_i32_DynExt") && l.includes("methods=[score]")), `32 位缺 i32 DynExt 虚表：\n${vt32.join("\n")}`);
      assert.ok(vt32.some((l) => l.includes("jn_vt_u32_DynExt") && l.includes("methods=[score]")), `32 位缺 u32 DynExt 虚表：\n${vt32.join("\n")}`);

      // 反向：impl RevDyn for isize，用 i64（32 位用 i32）擦除为 dyn RevDyn（原基线直接报 VTABLE_MISSING_METHOD）
      const makeRevDyn = (fixed: "i64" | "i32") => [
        "trait RevDyn { fn tag(self) -> isize }",
        "impl RevDyn for isize { pub fn tag(self) -> isize { return self + isize { 1 } } }",
        "fn main() -> i64 {",
        `  val x: ${fixed} = 16`,
        "  val d: dyn RevDyn = x",
        "  return d.tag().as<i64>()",
        "}",
      ].join("\n");
      const fRev64 = join(tmp, "c5_dyn_rev64.jn");
      writeFileSync(fRev64, makeRevDyn("i64"), "utf8");
      runDual64(tmp, cacheDir, "c5_rev64", fRev64, 17n);

      const fRev32 = join(tmp, "c5_dyn_rev32.jn");
      writeFileSync(fRev32, makeRevDyn("i32"), "utf8");
      const { gen: genRev32 } = checkAndGenC99(fRev32, 4, "main");
      const vtRev32 = extractVTableLines(genRev32.lowerDump);
      assert.ok(vtRev32.some((l) => l.includes("jn_vt_i32_RevDyn") && l.includes("methods=[tag]")), `32 位缺反向 i32 RevDyn 虚表：\n${vtRev32.join("\n")}`);
    });

    // -----------------------------------------------------------------------
    // 6. Trait 默认方法：trait WithDef { fn twice(self) -> Self { ... } } 经 isize/usize 调用
    // -----------------------------------------------------------------------
    runCase("6 Trait 默认方法：impl WithDef for i64/i32/u64/u32 经 isize/usize 调用（64+32 位）", () => {
      const src = [
        "trait WithDef: NonView {",
        "  fn step(self) -> Self",
        "  fn twice(self) -> Self { return self.step().step() }",
        "}",
        "impl WithDef for i32 { pub fn step(self) -> Self { return self + 2 } }",
        "impl WithDef for i64 { pub fn step(self) -> Self { return self + 3 } }",
        "impl WithDef for u32 { pub fn step(self) -> Self { return self + 4 } }",
        "impl WithDef for u64 { pub fn step(self) -> Self { return self + 5 } }",
        "fn main() -> i64 {",
        "  val a: isize = isize { 10 }.twice()",
        "  val b: usize = usize { 20 }.twice()",
        "  return a.as<i64>() + b.as<i64>()",
        "}",
      ].join("\n");
      const file = join(tmp, "c6_default.jn");
      writeFileSync(file, src, "utf8");

      // 64 位：(10+3+3) + (20+5+5) = 16 + 30 = 46
      const gen64 = runDual64(tmp, cacheDir, "c6", file, 46n);
      const fns64 = extractMonoFnLines(gen64.lowerDump);
      assert.ok(fns64.some((l) => l.includes("i64:WithDef#twice[i64]<>")), "64 位应收集 i64:WithDef#twice");
      assert.ok(fns64.some((l) => l.includes("u64:WithDef#twice[u64]<>")), "64 位应收集 u64:WithDef#twice");

      const { gen: gen32 } = checkAndGenC99(file, 4, "main");
      const fns32 = extractMonoFnLines(gen32.lowerDump);
      assert.ok(fns32.some((l) => l.includes("i32:WithDef#twice[i32]<>")), "32 位应收集 i32:WithDef#twice");
      assert.ok(fns32.some((l) => l.includes("u32:WithDef#twice[u32]<>")), "32 位应收集 u32:WithDef#twice");
    });

    // -----------------------------------------------------------------------
    // 7. 规范合法复合包裹：泛型结构体 Wrap<isize> 命中 impl Wrap<i64>/Wrap<i32> 的 @operator("+") 与 Display
    // -----------------------------------------------------------------------
    runCase("7 复合包裹 @operator(\"+\") 与 Display：Wrap<isize> 对齐 impl Wrap<i64>/Wrap<i32>（64+32 位）", () => {
      const src = [
        "struct Wrap<T: NonView> { v: T }",
        "impl Wrap<i32> {",
        '  @operator("+")',
        "  pub fn add(self, rhs: Wrap<i32>) -> Wrap<i32> { return Wrap { v: self.v + rhs.v } }",
        "}",
        "impl Wrap<i64> {",
        '  @operator("+")',
        "  pub fn add(self, rhs: Wrap<i64>) -> Wrap<i64> { return Wrap { v: self.v + rhs.v } }",
        "}",
        "impl Display for Wrap<i32> {",
        "  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError {",
        '    out.write_str("w32:")?',
        "    return self.v.fmt_display(out)",
        "  }",
        "}",
        "impl Display for Wrap<i64> {",
        "  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError {",
        '    out.write_str("w64:")?',
        "    return self.v.fmt_display(out)",
        "  }",
        "}",
        "fn main() -> i64 {",
        "  val a: Wrap<isize> = Wrap { v: isize { 12 } }",
        "  val b: Wrap<isize> = Wrap { v: isize { 30 } }",
        "  val c: Wrap<isize> = a + b",
        "  val s: String = c.to_string()",
        "  return c.v.as<i64>() * 10 + s.len().as<i64>()",
        "}",
      ].join("\n");
      const file = join(tmp, "c7_wrap_op_disp.jn");
      writeFileSync(file, src, "utf8");

      // 64 位：c.v = 42，s = "w64:42" (len 6) => 42 * 10 + 6 = 426
      runDual64(tmp, cacheDir, "c7", file, 426n);
      checkAndGenC99(file, 4, "main");
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const total = passed + failed;
  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`d487_mono_isize_headkey_tests：${passed} / ${total} 通过（${elapsedMs} ms）`);
  }
  return { passed, failed, total, elapsedMs };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = runD487MonoIsizeHeadkeyTests(false);
  if (s.failed > 0) process.exit(1);
}
