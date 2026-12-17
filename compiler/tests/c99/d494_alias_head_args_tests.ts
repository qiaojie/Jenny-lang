// ============================================================================
// tests/c99/d494_alias_head_args_tests —— D494（含同根 D454）指向已实例化泛型的别名作类型头双端回归套件
//
// 依据：docs/handoff/T-20261216-d494-alias-head-args.md §2；
//       docs/ledger/compiler.md#d494 与 #d454。
// 覆盖：
//   1. 唯一但不匹配的 impl（impl Bx<i64> 配 type B = Bx<bool>）：B.C / B.tg() 及嵌套/泛型别名实例化链静态报 E0339（零 E0348）；
//   2. 两个不相交 impl（impl Bx<i64> 与 impl Bx<bool> 均提供 C 与 tg()）：经 BI / BB / 嵌套别名精准命中各自 impl，含顶层 const 与数组长度 CTFE，双端一致；
//   3. 泛型 impl<T> Bx<T>（含常量 77、依赖 T 的 sizeof<T>()、关联函数 tg()、D454 make() -> Bx<T>、make_self() -> Self 与方法级泛型）：双端一致；
//   4. Trait impl 关联函数经具体别名消歧 + 受约束泛型 impl<T: Tag> 经不满足约束的别名报 E0515；
//   5. 跨模块包（dep.jni + dep.jn + main.jn）：dep.BB.C / dep.BI.C / dep.BB.tg() / dep.BI.make().v（限定与成员导入双形态）双端一致，跨模块不匹配报 E0339；
//   6. 成对同构与非名义/裸泛型别名对照（含 32 位 C99 代码生成校验）。
//
// 既可独立运行：`cd compiler && node tests/c99/d494_alias_head_args_tests.ts`
// 亦导出 `runD494AliasHeadArgsTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T24）。
// 约束：零模块级可变状态（E37 安全）；全部正例内置 prepareCheckedCoreProgram 零诊断前置校验。
// ============================================================================

import assert from "node:assert/strict";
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

export interface D494TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

function collectDiagCodes(prepared: ReturnType<typeof prepareCheckedCoreProgram>): string[] {
  const codes: string[] = [];
  for (const r of prepared.checks) {
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) {
        if (d.code !== undefined && d.code !== null) codes.push(d.code);
      }
    }
    for (const p of r.paired) {
      if (p.diag.code !== undefined && p.diag.code !== null) codes.push(p.diag.code);
    }
  }
  return codes;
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

export function runD494AliasHeadArgsTests(quiet = false): D494TestSummary {
  const t0 = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "jenny_d494_alias_head_"));
  const cacheDir = join(tmp, "cc_cache");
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
    // 1. 唯一但不匹配的 impl（B = Bx<bool> 配 impl Bx<i64>）→ 严格报 E0339，无 E0348
    // -----------------------------------------------------------------------
    runCase("1 唯一不匹配 impl：B.C / B.tg() 及嵌套/泛型别名链静态报 E0339 且零 E0348", () => {
      const cases: readonly { readonly tag: string; readonly src: string }[] = [
        {
          tag: "mismatch_const",
          src: [
            "struct Bx<T> { pub v: T }",
            "impl Bx<i64> { pub const C: i64 = 77 }",
            "type B = Bx<bool>",
            "fn main() -> i64 { return B.C }",
          ].join("\n"),
        },
        {
          tag: "mismatch_fn",
          src: [
            "struct Bx<T> { pub v: T }",
            "impl Bx<i64> { pub fn tg() -> i64 { return 1 } }",
            "type B = Bx<bool>",
            "fn main() -> i64 { return B.tg() }",
          ].join("\n"),
        },
        {
          tag: "mismatch_nested_generic_alias",
          src: [
            "struct Bx<T> { pub v: T }",
            "impl Bx<i64> { pub const C: i64 = 77; pub fn tg() -> i64 { return 1 } }",
            "type MyBx<U> = Bx<U>",
            "type B1 = MyBx<bool>",
            "type B2 = B1",
            "fn main() -> i64 { return B2.C + B2.tg() }",
          ].join("\n"),
        },
      ];
      for (const c of cases) {
        const f = join(tmp, `${c.tag}.jn`);
        writeFileSync(f, `${c.src}\n`, "utf8");
        const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
        const codes = collectDiagCodes(prepared);
        assert.ok(
          codes.some((code) => code.startsWith("E0339")),
          `${c.tag}: 期望报 E0339，实得：[${codes.join(", ")}]\n${formatCheckDiags(prepared)}`,
        );
        assert.ok(
          !codes.some((code) => code.startsWith("E0348")),
          `${c.tag}: 不应级联 E0348，实得：[${codes.join(", ")}]\n${formatCheckDiags(prepared)}`,
        );
      }
    });

    // -----------------------------------------------------------------------
    // 2. 两不相交 impl（impl Bx<i64> & impl Bx<bool>）经具体别名精准命中 + CTFE + 32 位代码生成
    // -----------------------------------------------------------------------
    runCase("2 两不相交 impl：BI/BB/嵌套别名精准命中 C 与 tg() + CTFE 常量与数组长度（双端 + 32 位）", () => {
      const src = [
        "struct Bx<T> { pub v: T }",
        "impl Bx<i64> {",
        "  pub const C: i64 = 77",
        "  pub const LEN: isize = 2",
        "  pub fn tg() -> i64 { return 1 }",
        "}",
        "impl Bx<bool> {",
        "  pub const C: i64 = 88",
        "  pub const LEN: isize = 3",
        "  pub fn tg() -> i64 { return 2 }",
        "}",
        "type MyBx<U> = Bx<U>",
        "type BI = MyBx<i64>",
        "type BB = Bx<bool>",
        "type BB2 = BB",
        "const FOLD: i64 = BI.C * 10 + BB2.C",
        "fn main() -> i64 {",
        "  val a: [BI.LEN]i64 = [10, 20]",
        "  val b: [BB2.LEN]i64 = [1, 2, 3]",
        "  val arr_sum: i64 = a[0] + a[1] + b[0] + b[1] + b[2]",
        "  return BI.C + BB2.C + BI.tg() + BB2.tg() + FOLD + arr_sum",
        "}",
      ].join("\n");
      const f = join(tmp, "disjoint_dual.jn");
      writeFileSync(f, `${src}\n`, "utf8");
      // 77 + 88 + 1 + 2 + (770 + 88) + (10+20+1+2+3) = 168 + 858 + 36 = 1062
      runDual64(tmp, cacheDir, "disjoint_dual", f, 1062n);
      checkAndGenC99(f, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 3. 泛型 impl<T> Bx<T>：关联常量 + 关联函数 + D454 make()/make_self() + 方法级泛型
    // -----------------------------------------------------------------------
    runCase("3 泛型 impl<T> Bx<T>：别名访问常量、tg()、D454 make()/make_self() 与方法级泛型（双端）", () => {
      const src = [
        "struct Bx<T> { pub v: i64 }",
        "impl<T> Bx<T> {",
        "  pub const C: i64 = 77",
        "  pub fn tg() -> i64 { return 5 }",
        "  pub fn make() -> Bx<T> { return Bx<T> { v: 9 } }",
        "  pub fn make_self() -> Self { return Bx<T> { v: 11 } }",
        "  pub fn tag_with<U>(x: i64) -> i64 { return x + 3 }",
        "}",
        "type MyBx<U> = Bx<U>",
        "type BI = MyBx<i64>",
        "type BB = Bx<bool>",
        "type BB2 = BB",
        "fn main() -> i64 {",
        "  val xv: i64 = BI.make().v",
        "  val yv: i64 = BB2.make_self().v",
        "  val z: i64 = BI.tag_with<bool>(100)",
        "  return xv + yv + BI.C + BB2.C + BI.tg() + BB2.tg() + z",
        "}",
      ].join("\n");
      const f = join(tmp, "generic_impl_dual.jn");
      writeFileSync(f, `${src}\n`, "utf8");
      // xv=9, yv=11, BI.C=77, BB2.C=77, BI.tg=5, BB2.tg=5, z=103 => 287
      runDual64(tmp, cacheDir, "generic_impl_dual", f, 287n);
      checkAndGenC99(f, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 4. Trait impl 关联函数经别名消歧 + 受约束泛型 impl 不满足时报 E0515
    // -----------------------------------------------------------------------
    runCase("4 Trait impl 关联函数经具体别名消歧（双端）+ 受约束 impl 违例报 E0515", () => {
      const srcOk = [
        "trait Tag { fn tag() -> i64 }",
        "struct Bx<T> { pub v: T }",
        "impl Tag for Bx<i64> { pub fn tag() -> i64 { return 101 } }",
        "impl Tag for Bx<bool> { pub fn tag() -> i64 { return 202 } }",
        "type BI = Bx<i64>",
        "type BB = Bx<bool>",
        "fn main() -> i64 { return BI.tag() + BB.tag() }",
      ].join("\n");
      const fOk = join(tmp, "trait_assoc_dual.jn");
      writeFileSync(fOk, `${srcOk}\n`, "utf8");
      runDual64(tmp, cacheDir, "trait_assoc_dual", fOk, 303n);

      const badConstSrc = [
        "trait Mark { fn m(self) -> i64 }",
        "struct Bx<T> { pub v: T }",
        "impl<T: Mark> Bx<T> {",
        "  pub const C: i64 = 10",
        "}",
        "type BB = Bx<bool>",
        "fn main() -> i64 { return BB.C }",
      ].join("\n");
      const fBadConst = join(tmp, "bounded_impl_const_e0515.jn");
      writeFileSync(fBadConst, `${badConstSrc}\n`, "utf8");
      const preparedConst = prepareCheckedCoreProgram(fBadConst, { targetPtrBytes: 8 });
      const constCodes = collectDiagCodes(preparedConst);
      assert.ok(
        constCodes.some((code) => code.startsWith("E0515")),
        `bounded_impl_const_e0515: 期望报 E0515，实得：[${constCodes.join(", ")}]\n${formatCheckDiags(preparedConst)}`,
      );

      const badFnSrc = [
        "trait Mark { fn m(self) -> i64 }",
        "struct Bx<T> { pub v: T }",
        "impl<T: Mark> Bx<T> {",
        "  pub fn tg() -> i64 { return 20 }",
        "}",
        "type BB = Bx<bool>",
        "fn main() -> i64 { return BB.tg() }",
      ].join("\n");
      const fBadFn = join(tmp, "bounded_impl_fn_e0515.jn");
      writeFileSync(fBadFn, `${badFnSrc}\n`, "utf8");
      const preparedFn = prepareCheckedCoreProgram(fBadFn, { targetPtrBytes: 8 });
      const fnCodes = collectDiagCodes(preparedFn);
      assert.ok(
        fnCodes.some((code) => code.startsWith("E0515")),
        `bounded_impl_fn_e0515: 期望报 E0515，实得：[${fnCodes.join(", ")}]\n${formatCheckDiags(preparedFn)}`,
      );
    });

    // -----------------------------------------------------------------------
    // 5. 跨模块包（dep.jni + dep.jn + main.jn）：限定路径 dep.BB.C 与成员导入双形态 + 跨模块不匹配 E0339
    // -----------------------------------------------------------------------
    runCase("5 跨模块包：dep.BB.C / dep.BI.C / dep.BB.tg() / dep.BI.make() 双端一致 + 跨模块不匹配报 E0339", () => {
      const pkgDir = join(tmp, "xmod_pkg");
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), '[package]\nname = "d494_xmod"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(pkgDir, "dep.jni"),
        [
          "```jenny_decl",
          "module dep",
          "pub struct Bx<T> { pub v: i64 }",
          "impl Bx<i64> {",
          "  pub const C: i64 = 77",
          "  pub fn tg() -> i64",
          "}",
          "impl Bx<bool> {",
          "  pub const C: i64 = 88",
          "  pub fn tg() -> i64",
          "}",
          "pub struct Gx<T> { pub v: i64 }",
          "impl<T> Gx<T> {",
          "  pub const GC: i64 = 33",
          "  pub fn make() -> Gx<T>",
          "}",
          "pub struct OnlyI<T> { pub v: T }",
          "impl OnlyI<i64> {",
          "  pub const K: i64 = 99",
          "}",
          "pub type BI = Bx<i64>",
          "pub type BB = Bx<bool>",
          "pub type GI = Gx<i64>",
          "pub type OnlyB = OnlyI<bool>",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "dep.jn"),
        [
          "module dep",
          "impl Bx<i64> {",
          "  pub fn tg() -> i64 { return 1 }",
          "}",
          "impl Bx<bool> {",
          "  pub fn tg() -> i64 { return 2 }",
          "}",
          "impl<T> Gx<T> {",
          "  pub fn make() -> Gx<T> { return Gx<T> { v: 19 } }",
          "}",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(pkgDir, "main.jn");
      writeFileSync(
        mainFile,
        [
          "module main",
          "import d494_xmod.dep",
          "import d494_xmod.dep.{BI, GI}",
          "fn main() -> i64 {",
          "  val g1: i64 = dep.GI.make().v",
          "  val g2: i64 = GI.make().v",
          "  return dep.BB.C + dep.BB.tg() + BI.C + BI.tg() + dep.GI.GC + g1 + g2",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 88 + 2 + 77 + 1 + 33 + 19 + 19 = 239
      runDual64(pkgDir, cacheDir, "xmod_dual", mainFile, 239n);
      checkAndGenC99(mainFile, 4, "main");

      const badMain = join(pkgDir, "bad_xmod.jn");
      writeFileSync(
        badMain,
        [
          "module bad_xmod",
          "import d494_xmod.dep",
          "fn main() -> i64 { return dep.OnlyB.K }",
        ].join("\n"),
        "utf8",
      );
      const preparedBad = prepareCheckedCoreProgram(badMain, { targetPtrBytes: 8 });
      const badCodes = collectDiagCodes(preparedBad);
      assert.ok(
        badCodes.some((code) => code.startsWith("E0339")),
        `xmod_mismatch: 期望报 E0339，实得：[${badCodes.join(", ")}]\n${formatCheckDiags(preparedBad)}`,
      );
    });

    // -----------------------------------------------------------------------
    // 6. 成对同构（别名头 vs 直接改名特化）+ 裸泛型头与 D417 部分特化泛型别名对照
    // -----------------------------------------------------------------------
    runCase("6 成对同构与对照：别名头与独立类型结果一致，裸头两不相交仍报 E0518，D417 泛型别名不退化", () => {
      const srcPair = [
        "struct Bx<T> { pub v: T }",
        "impl Bx<i64> { pub const C: i64 = 77; pub fn tg() -> i64 { return 1 } }",
        "impl Bx<bool> { pub const C: i64 = 88; pub fn tg() -> i64 { return 2 } }",
        "type BB = Bx<bool>",
        "struct BxBool { pub v: bool }",
        "impl BxBool { pub const C: i64 = 88; pub fn tg() -> i64 { return 2 } }",
        "struct Pair<A, B> { pub a: A, pub b: B }",
        "impl<A, B> Pair<A, B> { pub fn mk(own a: A, own b: B) -> Self { return Pair { a: own a, b: own b } } }",
        "type IntPair<T> = Pair<i64, T>",
        "fn main() -> i64 {",
        "  val p: IntPair<bool> = IntPair.mk(7, true)",
        "  assert(BB.C == BxBool.C)",
        "  assert(BB.tg() == BxBool.tg())",
        "  return BB.C + BB.tg() + p.a",
        "}",
      ].join("\n");
      const fPair = join(tmp, "isomorphic_pair.jn");
      writeFileSync(fPair, `${srcPair}\n`, "utf8");
      // 88 + 2 + 7 = 97
      runDual64(tmp, cacheDir, "isomorphic_pair", fPair, 97n);

      const srcBare = [
        "struct Bx<T> { pub v: T }",
        "impl Bx<i64> { pub const C: i64 = 77 }",
        "impl Bx<bool> { pub const C: i64 = 88 }",
        "fn main() -> i64 { return Bx.C }",
      ].join("\n");
      const fBare = join(tmp, "bare_head_e0518.jn");
      writeFileSync(fBare, `${srcBare}\n`, "utf8");
      const preparedBare = prepareCheckedCoreProgram(fBare, { targetPtrBytes: 8 });
      const bareCodes = collectDiagCodes(preparedBare);
      assert.ok(
        bareCodes.some((code) => code.startsWith("E0518")),
        `bare_head_e0518: 期望报 E0518，实得：[${bareCodes.join(", ")}]\n${formatCheckDiags(preparedBare)}`,
      );
    });

    // -----------------------------------------------------------------------
    // 7. 常量泛型实参 + 非线性重复形参 impl<T> Pair<T, T> + const {} 块 + impl 体内消费 T（双端）
    // -----------------------------------------------------------------------
    runCase("7 常量泛型别名、非线性 impl<T> Pair<T, T>、const 块与 impl 体内消费 T（双端 + 不匹配 E0339）", () => {
      const srcOk = [
        "struct Buf<T, const N: isize> { pub v: [N]T }",
        "impl Buf<i64, 4> { pub const C: i64 = 40; pub fn tg() -> i64 { return 4 } }",
        "impl Buf<i64, 8> { pub const C: i64 = 80; pub fn tg() -> i64 { return 8 } }",
        "const K: isize = 4",
        "type B4 = Buf<i64, K>",
        "type B8 = Buf<i64, 8>",
        "struct Pair<A, B> { pub a: A, pub b: B }",
        "impl<T: Default> Pair<T, T> {",
        "  pub const C: i64 = 55",
        "  pub fn sz() -> i64 {",
        "    val d: T = T.default()",
        "    val _: T = d",
        "    return sizeof<T>().as<i64>()",
        "  }",
        "}",
        "type SameI = Pair<i64, i64>",
        "type SameB = Pair<bool, bool>",
        "fn main() -> i64 {",
        "  val folded: i64 = const { B4.C * 10 + B8.C }",
        "  return folded + B4.tg() + B8.tg() + SameI.C + SameI.sz() * 10 + SameB.sz()",
        "}",
      ].join("\n");
      const fOk = join(tmp, "const_gen_nonlinear_dual.jn");
      writeFileSync(fOk, `${srcOk}\n`, "utf8");
      // folded=480, B4.tg=4, B8.tg=8, SameI.C=55, SameI.sz*10=80, SameB.sz=1 => 628
      runDual64(tmp, cacheDir, "const_gen_nonlinear_dual", fOk, 628n);
      checkAndGenC99(fOk, 4, "main");

      const badCases: readonly { readonly tag: string; readonly src: string }[] = [
        {
          tag: "const_gen_mismatch",
          src: [
            "struct Buf<T, const N: isize> { pub v: [N]T }",
            "impl Buf<i64, 4> { pub const C: i64 = 40 }",
            "type B2 = Buf<i64, 2>",
            "fn main() -> i64 { return B2.C }",
          ].join("\n"),
        },
        {
          tag: "nonlinear_mismatch",
          src: [
            "struct Pair<A, B> { pub a: A, pub b: B }",
            "impl<T> Pair<T, T> { pub const C: i64 = 55 }",
            "type Diff = Pair<i64, bool>",
            "fn main() -> i64 { return Diff.C }",
          ].join("\n"),
        },
      ];
      for (const c of badCases) {
        const fb = join(tmp, `${c.tag}.jn`);
        writeFileSync(fb, `${c.src}\n`, "utf8");
        const prepared = prepareCheckedCoreProgram(fb, { targetPtrBytes: 8 });
        const codes = collectDiagCodes(prepared);
        assert.ok(
          codes.some((code) => code.startsWith("E0339")),
          `${c.tag}: 期望报 E0339，实得：[${codes.join(", ")}]\n${formatCheckDiags(prepared)}`,
        );
      }
    });

    // -----------------------------------------------------------------------
    // 8. 返工 F2 + D504：两不相交 impl 同名静态/实例 const fn（双序）经别名与实例求值（双端 + 32 位）
    // -----------------------------------------------------------------------
    runCase("8 返工 F2/D504：两不相交 impl 同名静态/实例 const fn（双序）CTFE 与数组长度双端一致", () => {
      const makeConstFnSrc = (rev: boolean): string => {
        const implBool = [
          "impl Bx<bool> {",
          "  pub const fn cf() -> isize { return 2 }",
          "  pub const fn m(self) -> i64 { return 11 }",
          "}",
        ];
        const implI64 = [
          "impl Bx<i64> {",
          "  pub const fn cf() -> isize { return 3 }",
          "  pub const fn m(self) -> i64 { return 22 }",
          "}",
        ];
        return [
          "struct Bx<T> { pub v: T }",
          ...(rev ? [...implI64, ...implBool] : [...implBool, ...implI64]),
          "type BB = Bx<bool>",
          "type BI = Bx<i64>",
          "const K1: isize = BB.cf()",
          "const K2: isize = BI.cf()",
          "const M1: i64 = Bx<bool> { v: true }.m()",
          "const M2: i64 = Bx<i64> { v: 7 }.m()",
          "fn main() -> i64 {",
          "  val a: [BB.cf()]i64 = [1, 2]",
          "  val b: [BI.cf()]i64 = [3, 4, 5]",
          "  val c1: i64 = const { Bx<bool> { v: false }.m() }",
          "  val c2: i64 = const { Bx<i64> { v: 9 }.m() }",
          "  assert(K1 == 2 && K2 == 3 && M1 == 11 && M2 == 22 && c1 == 11 && c2 == 22)",
          "  return K1.as<i64>() * 10 + K2.as<i64>() + M1 + M2 + c1 + c2 + a[1] + b[2]",
          "}",
        ].join("\n");
      };
      // K1*10+K2 = 23, M1+M2 = 33, c1+c2 = 33, a[1]+b[2] = 7 => 96
      for (const rev of [false, true]) {
        const tag = rev ? "constfn_disjoint_rev" : "constfn_disjoint";
        const f = join(tmp, `${tag}.jn`);
        writeFileSync(f, `${makeConstFnSrc(rev)}\n`, "utf8");
        runDual64(tmp, cacheDir, tag, f, 96n);
        checkAndGenC99(f, 4, "main");
      }
    });

    // -----------------------------------------------------------------------
    // 9. 返工 F3 + V6：泛型别名头读具体 impl 常量（C01/C03/H07/H08 双序双端 + 不可合一 E0339）
    // -----------------------------------------------------------------------
    runCase("9 返工 F3/V6：泛型别名头常量复用 implId（C01/C03/H07/H08 双序双端）+ 不可合一报 E0339", () => {
      const makeGaliasConstSrc = (rev: boolean): string => {
        const pairI = "impl Pair<i64, bool> { pub const C: i64 = 11 }";
        const pairB = "impl Pair<bool, bool> { pub const C: i64 = 22 }";
        return [
          "struct Pair<A, B> { pub a: A, pub b: B }",
          ...(rev ? [pairB, pairI] : [pairI, pairB]),
          "type IntPair<T> = Pair<i64, T>",
          "struct Bx<T> { pub v: T }",
          "impl Bx<i64> { pub const C: i64 = 33 }",
          "type My<T> = Bx<T>",
          "fn main() -> i64 {",
          "  assert(IntPair.C == 11)",
          "  assert(My.C == 33)",
          "  return IntPair.C + My.C",
          "}",
        ].join("\n");
      };
      for (const rev of [false, true]) {
        const tag = rev ? "galias_const_rev" : "galias_const";
        const f = join(tmp, `${tag}.jn`);
        writeFileSync(f, `${makeGaliasConstSrc(rev)}\n`, "utf8");
        runDual64(tmp, cacheDir, tag, f, 44n);
        checkAndGenC99(f, 4, "main");
      }

      const badGaliasSrc = [
        "struct Pair<A, B> { pub a: A, pub b: B }",
        "impl Pair<bool, bool> { pub const C: i64 = 22 }",
        "type IntPair<T> = Pair<i64, T>",
        "fn main() -> i64 { return IntPair.C }",
      ].join("\n");
      const fBad = join(tmp, "galias_const_mismatch_e0339.jn");
      writeFileSync(fBad, `${badGaliasSrc}\n`, "utf8");
      const preparedBad = prepareCheckedCoreProgram(fBad, { targetPtrBytes: 8 });
      const badCodes = collectDiagCodes(preparedBad);
      assert.ok(
        badCodes.some((code) => code.startsWith("E0339")),
        `galias_const_mismatch_e0339: 期望报 E0339，实得：[${badCodes.join(", ")}]\n${formatCheckDiags(preparedBad)}`,
      );
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const total = passed + failed;
  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`d494_alias_head_args_tests：${passed} / ${total} 通过（${elapsedMs} ms）`);
  }
  return { passed, failed, total, elapsedMs };
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const s = runD494AliasHeadArgsTests(false);
  if (s.failed > 0) process.exit(1);
}
