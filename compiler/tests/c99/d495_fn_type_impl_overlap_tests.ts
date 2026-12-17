// ============================================================================
// tests/c99/d495_fn_type_impl_overlap_tests —— D495：impl 目标重叠判定、诊断打印与双端分派计入函数类型形参模态与错误域
//
// 依据：docs/handoff/T-20261216-d495-fn-type-impl-overlap.md §2；
//       docs/ledger/compiler.md#d495。
// 覆盖：
//   1. 形参模态三态（默认只读 / mut / own 及多参位不同、heap fn 嵌套）固有 impl 方法，jrt + C99（64 位执行 + 32 位代码生成）零诊断、精准分派；
//   2. 错误域全矩阵（无错误域 / ! E1 / ! E2 / ! (E1 | E2) / ! / ! (E1 | AnyError)）与等价换序/全写调用点匹配，双端一致；
//   3. 泛型特化 impl<T> W<fn(...)> + Trait impl（含关联类型 type Out 与关联函数期望类型消歧），双端一致；
//   4. 跨模块同名异源错误域（m1.E1 vs m2.E1）及配对 .jni/.jn 蓝图模块零误报且双端精准分派；跨模块同源错误域（m1.E1 vs 导入 E1）重叠必报 E0317；
//   5. 真实重叠反例与诊断打印文案锁（联合换序、! 与 ! AnyError、同模态泛化+具体、错误别名、重复联合错误均报 E0317，且文案清晰呈现模态与错误域）；
//   6. computeImplId 与 implIdOf 逐 impl 恒等锁 + tsDictKeyOf 与 dictCode 逐形态同构锁 + 组合模态×错误域与非线性 Pair<T, T> 双端分派。
//
// 既可独立运行：`cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`
// 亦导出 `runD495FnTypeImplOverlapTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T25）。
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
import { tsDictKeyOf } from "../../src/backend/js/gen.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { coreOf } from "../../src/core/lower.ts";
import { buildBoundAliasContextFromFiles } from "../../src/sema/bound_alias.ts";
import { computeImplId } from "../../src/sema/type_subst.ts";
import { buildIndex } from "../../src/verify/decl_check/decl_index.ts";
import { implIdOf } from "../../src/verify/decl_check/impl_pat.ts";

export interface D495TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

function collectDiags(prepared: ReturnType<typeof prepareCheckedCoreProgram>): readonly { code: string; message: string }[] {
  const out: { code: string; message: string }[] = [];
  for (const r of prepared.checks) {
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) {
        if (d.code !== undefined && d.code !== null) out.push({ code: d.code, message: d.message });
      }
    }
    for (const p of r.paired) {
      if (p.diag.code !== undefined && p.diag.code !== null) out.push({ code: p.diag.code, message: p.diag.message });
    }
  }
  return out;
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
): { readonly prepared: ReturnType<typeof prepareCheckedCoreProgram>; readonly gen: GeneratedC99 } {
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
  return { prepared, gen };
}

export function runD495FnTypeImplOverlapTests(quiet = false): D495TestSummary {
  const t0 = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "jenny_d495_fn_overlap_"));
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
    // 1. 形参模态区分（只读 / mut / own / 多参位 / heap fn），64 位双端执行 + 32 位 C99 代码生成
    // -----------------------------------------------------------------------
    runCase("1. 形参模态三态与多参位差异（只读 / mut / own / heap fn）：双端精准分派 + 32 位代码生成", () => {
      const f = join(tmp, "t01_param_modes.jn");
      writeFileSync(
        f,
        [
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<fn(mut i64) -> i64> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<fn(own i64) -> i64> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn(i64, mut i64) -> i64> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<fn(mut i64, i64) -> i64> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<heap fn(i64) -> i64> { fn tag(self) -> i64 { return 60 + self.v } }",
          "impl W<heap fn(mut i64) -> i64> { fn tag(self) -> i64 { return 70 + self.v } }",
          "fn main() -> i64 {",
          "  val a: W<fn(i64) -> i64> = W<fn(i64) -> i64> { v: 1 }",
          "  val b: W<fn(mut i64) -> i64> = W<fn(mut i64) -> i64> { v: 2 }",
          "  val c: W<fn(own i64) -> i64> = W<fn(own i64) -> i64> { v: 3 }",
          "  val d: W<fn(i64, mut i64) -> i64> = W<fn(i64, mut i64) -> i64> { v: 4 }",
          "  val e: W<fn(mut i64, i64) -> i64> = W<fn(mut i64, i64) -> i64> { v: 5 }",
          "  val h1: W<heap fn(i64) -> i64> = W<heap fn(i64) -> i64> { v: 6 }",
          "  val h2: W<heap fn(mut i64) -> i64> = W<heap fn(mut i64) -> i64> { v: 7 }",
          "  assert(a.tag() == 11)",
          "  assert(b.tag() == 22)",
          "  assert(c.tag() == 33)",
          "  assert(d.tag() == 44)",
          "  assert(e.tag() == 55)",
          "  assert(h1.tag() == 66)",
          "  assert(h2.tag() == 77)",
          "  return a.tag() + b.tag() + c.tag() + d.tag() + e.tag() + h1.tag() + h2.tag()",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t01_modes", f, 308n);
      checkAndGenC99(f, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 2. 错误域全矩阵（无 / ! E1 / ! E2 / ! (E1 | E2) / ! / ! (E1 | AnyError)）+ 等价调用点匹配
    // -----------------------------------------------------------------------
    runCase("2. 错误域全矩阵与等价换序/全写调用点匹配：双端精准分派 + 32 位代码生成", () => {
      const f = join(tmp, "t02_error_domains.jn");
      writeFileSync(
        f,
        [
          "error E1 { A }",
          "error E2 { B }",
          "type E1Alias = E1",
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<fn(i64) -> i64 ! E1> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<fn(i64) -> i64 ! E2> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn(i64) -> i64 ! (E1 | E2)> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<fn(i64) -> i64!> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<fn(i64) -> i64 ! (E1 | AnyError)> { fn tag(self) -> i64 { return 60 + self.v } }",
          "impl W<fn(mut i64) -> i64 ! E1> { fn tag(self) -> i64 { return 70 + self.v } }",
          "fn main() -> i64 {",
          "  val a: W<fn(i64) -> i64> = W<fn(i64) -> i64> { v: 1 }",
          "  val b: W<fn(i64) -> i64 ! E1Alias> = W<fn(i64) -> i64 ! E1Alias> { v: 2 }",
          "  val c: W<fn(i64) -> i64 ! E2> = W<fn(i64) -> i64 ! E2> { v: 3 }",
          "  val d: W<fn(i64) -> i64 ! (E2 | E1)> = W<fn(i64) -> i64 ! (E2 | E1)> { v: 4 }",
          "  val e: W<fn(i64) -> i64 ! AnyError> = W<fn(i64) -> i64 ! AnyError> { v: 5 }",
          "  val g: W<fn(i64) -> i64 ! (AnyError | E1)> = W<fn(i64) -> i64 ! (AnyError | E1)> { v: 6 }",
          "  val h: W<fn(mut i64) -> i64 ! E1> = W<fn(mut i64) -> i64 ! E1> { v: 7 }",
          "  assert(a.tag() == 11)",
          "  assert(b.tag() == 22)",
          "  assert(c.tag() == 33)",
          "  assert(d.tag() == 44)",
          "  assert(e.tag() == 55)",
          "  assert(g.tag() == 66)",
          "  assert(h.tag() == 77)",
          "  return a.tag() + b.tag() + c.tag() + d.tag() + e.tag() + g.tag() + h.tag()",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t02_errs", f, 308n);
      checkAndGenC99(f, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 3. 泛型特化 + Trait impl + 关联类型 + 关联函数消歧 + 非线性 Pair<T, T>
    // -----------------------------------------------------------------------
    runCase("3. 泛型特化、Trait impl（含关联类型与关联函数消歧）与非线性 Pair<T, T>：双端一致", () => {
      const f = join(tmp, "t03_generic_trait_assoc.jn");
      writeFileSync(
        f,
        [
          "error E1 { A }",
          "error E2 { B }",
          "struct W<T> { v: i64 }",
          "struct Pair<A, B> { v: i64 }",
          "trait Codec {",
          "  type Out",
          "  fn code(self) -> Self.Out",
          "}",
          "impl<T> W<fn(T) -> T> {",
          "  fn mk(v: i64) -> W<fn(T) -> T> { return W<fn(T) -> T> { v: v } }",
          "  fn kind_id(self) -> i64 { return 100 + self.v }",
          "}",
          "impl<T> W<fn(mut T) -> T> {",
          "  fn mk(v: i64) -> W<fn(mut T) -> T> { return W<fn(mut T) -> T> { v: v + 10 } }",
          "  fn kind_id(self) -> i64 { return 200 + self.v }",
          "}",
          "impl<T> W<fn(T) -> T ! E1> {",
          "  fn mk(v: i64) -> W<fn(T) -> T ! E1> { return W<fn(T) -> T ! E1> { v: v + 20 } }",
          "  fn kind_id(self) -> i64 { return 300 + self.v }",
          "}",
          "impl Codec for W<fn(i64) -> i64> {",
          "  type Out = i64",
          "  fn code(self) -> i64 { return 1000 + self.v }",
          "}",
          "impl Codec for W<fn(mut i64) -> i64> {",
          "  type Out = i64",
          "  fn code(self) -> i64 { return 2000 + self.v }",
          "}",
          "impl Codec for W<fn(i64) -> i64 ! E1> {",
          "  type Out = i64",
          "  fn code(self) -> i64 { return 3000 + self.v }",
          "}",
          "impl<T> Pair<T, T> {",
          "  fn score(self) -> i64 { return 500 + self.v }",
          "}",
          "impl Pair<fn(i64) -> i64, fn(mut i64) -> i64> {",
          "  fn score(self) -> i64 { return 600 + self.v }",
          "}",
          "fn main() -> i64 {",
          "  val a: W<fn(i64) -> i64> = W.mk(1)",
          "  val b: W<fn(mut i64) -> i64> = W.mk(2)",
          "  val c: W<fn(i64) -> i64 ! E1> = W.mk(3)",
          "  val p1: Pair<fn(i64) -> i64 ! (E1 | E2), fn(i64) -> i64 ! (E2 | E1)> = Pair<fn(i64) -> i64 ! (E1 | E2), fn(i64) -> i64 ! (E2 | E1)> { v: 4 }",
          "  val p2: Pair<fn(i64) -> i64, fn(mut i64) -> i64> = Pair<fn(i64) -> i64, fn(mut i64) -> i64> { v: 5 }",
          "  assert(a.kind_id() == 101)",
          "  assert(b.kind_id() == 212)",
          "  assert(c.kind_id() == 323)",
          "  assert(a.code() == 1001)",
          "  assert(b.code() == 2012)",
          "  assert(c.code() == 3023)",
          "  assert(p1.score() == 504)",
          "  assert(p2.score() == 605)",
          "  return a.kind_id() + b.kind_id() + c.kind_id() + a.code() + b.code() + c.code() + p1.score() + p2.score()",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t03_gen_trait", f, 7781n);
    });

    // -----------------------------------------------------------------------
    // 4. 跨模块同名异源错误域 + 配对 .jni/.jn 蓝图不撞车；同源错误域仍报 E0317
    // -----------------------------------------------------------------------
    runCase("4. 跨模块同名异源错误域（m1.E1 vs m2.E1）与配对 .jni/.jn 蓝图双端分派 + 同源重叠报 E0317", () => {
      const pkgDir = join(tmp, "pkg_xmod");
      mkdirSync(join(pkgDir, "src"), { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), '[package]\nname = "d495_xmod"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(pkgDir, "src", "m1.jni"),
        ["```jenny_decl", "module d495_xmod.m1", "pub error E1 { A }", "```"].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "m1.jn"),
        ["module d495_xmod.m1"].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "m2.jni"),
        ["```jenny_decl", "module d495_xmod.m2", "pub error E1 { B }", "```"].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "m2.jn"),
        ["module d495_xmod.m2"].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "boxw.jni"),
        [
          "```jenny_decl",
          "module d495_xmod.boxw",
          "import d495_xmod.m1",
          "import d495_xmod.m2",
          "pub struct W<T> { pub v: i64 }",
          "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 }",
          "impl W<fn(mut i64) -> i64> { pub fn tag(self) -> i64 }",
          "impl W<fn(i64) -> i64 ! m1.E1> { pub fn tag(self) -> i64 }",
          "impl W<fn(i64) -> i64 ! m2.E1> { pub fn tag(self) -> i64 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "boxw.jn"),
        [
          "module d495_xmod.boxw",
          "import d495_xmod.m1",
          "import d495_xmod.m2",
          "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<fn(mut i64) -> i64> { pub fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<fn(i64) -> i64 ! m1.E1> { pub fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn(i64) -> i64 ! m2.E1> { pub fn tag(self) -> i64 { return 40 + self.v } }",
        ].join("\n"),
        "utf8",
      );
      const entry = join(pkgDir, "src", "main.jn");
      writeFileSync(
        entry,
        [
          "module d495_xmod.main",
          "import d495_xmod.m1",
          "import d495_xmod.m2",
          "import d495_xmod.boxw.{W}",
          "fn main() -> i64 {",
          "  val a: W<fn(i64) -> i64> = W<fn(i64) -> i64> { v: 1 }",
          "  val b: W<fn(mut i64) -> i64> = W<fn(mut i64) -> i64> { v: 2 }",
          "  val c: W<fn(i64) -> i64 ! m1.E1> = W<fn(i64) -> i64 ! m1.E1> { v: 3 }",
          "  val d: W<fn(i64) -> i64 ! m2.E1> = W<fn(i64) -> i64 ! m2.E1> { v: 4 }",
          "  assert(a.tag() == 11)",
          "  assert(b.tag() == 22)",
          "  assert(c.tag() == 33)",
          "  assert(d.tag() == 44)",
          "  return a.tag() + b.tag() + c.tag() + d.tag()",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t04_xmod", entry, 110n);

      // 反向：跨模块同源错误域（m1.E1 与成员导入 E1）重叠必须报 E0317
      const negPkgDir = join(tmp, "pkg_xmod_neg");
      mkdirSync(join(negPkgDir, "src"), { recursive: true });
      writeFileSync(join(negPkgDir, "Tapestry.toml"), '[package]\nname = "d495_xmod_neg"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(negPkgDir, "src", "m1.jni"),
        ["```jenny_decl", "module d495_xmod_neg.m1", "pub error E1 { A }", "```"].join("\n"),
        "utf8",
      );
      writeFileSync(join(negPkgDir, "src", "m1.jn"), "module d495_xmod_neg.m1\n", "utf8");
      const negEntry = join(negPkgDir, "src", "main.jn");
      writeFileSync(
        negEntry,
        [
          "module d495_xmod_neg.main",
          "import d495_xmod_neg.m1",
          "import d495_xmod_neg.m1.{E1}",
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64 ! m1.E1> { fn tag(self) -> i64 { return 1 } }",
          "impl W<fn(i64) -> i64 ! E1> { fn tag(self) -> i64 { return 2 } }",
          "fn main() -> i64 { return 0 }",
        ].join("\n"),
        "utf8",
      );
      const negPrep = prepareCheckedCoreProgram(negEntry, { targetPtrBytes: 8 });
      const negDiags = collectDiags(negPrep);
      assert.ok(
        negDiags.some((d) => d.code === "E0317_DUPLICATE_NAME"),
        `跨模块同源错误域重叠应报 E0317，实得：\n${formatCheckDiags(negPrep)}`,
      );
    });

    // -----------------------------------------------------------------------
    // 5. 真实重叠反例 + 诊断打印文案锁（呈现 mut/own 模态与 ! E / ! (E1 | E2) / ! AnyError 错误域）
    // -----------------------------------------------------------------------
    runCase("5. 真实重叠反例（换序联合 / !≡!AnyError / 同模态泛化+具体）必报 E0317 且诊断文案精准呈现模态与错误域", () => {
      const cases: readonly { name: string; src: string; expectSnippets: readonly string[] }[] = [
        {
          name: "union_order",
          src: [
            "error E1 { A }",
            "error E2 { B }",
            "struct W<T> { v: i64 }",
            "impl W<fn(i64) -> i64 ! (E1 | E2)> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(i64) -> i64 ! (E2 | E1)> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(i64) -> i64 ! (E2 | E1)>", "W<fn(i64) -> i64 ! (E1 | E2)>"],
        },
        {
          name: "any_error_shorthand",
          src: [
            "struct W<T> { v: i64 }",
            "impl W<fn(i64) -> i64!> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(i64) -> i64 ! AnyError> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(i64) -> i64 ! AnyError>"],
        },
        {
          name: "mut_mode_overlap",
          src: [
            "struct W<T> { v: i64 }",
            "impl<T> W<fn(mut T) -> i64> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(mut i64) -> i64> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(mut i64) -> i64>", "W<fn(mut T) -> i64>"],
        },
        {
          name: "own_mode_and_error",
          src: [
            "error E1 { A }",
            "struct W<T> { v: i64 }",
            "impl W<fn(own i64) -> i64 ! E1> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(own i64) -> i64 ! E1> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(own i64) -> i64 ! E1>"],
        },
      ];
      for (const c of cases) {
        const f = join(tmp, `t05_${c.name}.jn`);
        writeFileSync(f, c.src, "utf8");
        const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
        const e317 = collectDiags(prep).filter((d) => d.code === "E0317_DUPLICATE_NAME");
        assert.ok(e317.length > 0, `${c.name}: 期望报 E0317，实得：\n${formatCheckDiags(prep)}`);
        const joined = e317.map((d) => d.message).join("\n");
        for (const snip of c.expectSnippets) {
          assert.ok(joined.includes(snip), `${c.name}: E0317 诊断文案缺少 \`${snip}\`，实得：\n${joined}`);
        }
      }
    });

    // -----------------------------------------------------------------------
    // 6. 不变量锁：computeImplId === implIdOf（含模态、错误域与嵌套 fn）+ tsDictKeyOf 同构
    // -----------------------------------------------------------------------
    runCase("6. 不变量锁：computeImplId === implIdOf 全量恒等 + tsDictKeyOf 与 dictCode 逐形态同构", () => {
      const f = join(tmp, "t06_invariants.jn");
      writeFileSync(
        f,
        [
          "error E1 { A }",
          "error E2 { B }",
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64> { fn tag(self) -> i64 { return 1 } }",
          "impl W<fn(mut i64) -> i64> { fn tag(self) -> i64 { return 2 } }",
          "impl W<fn(own i64, mut bool) -> i64 ! (E2 | E1)> { fn tag(self) -> i64 { return 3 } }",
          "impl W<fn(i64) -> i64!> { fn tag(self) -> i64 { return 4 } }",
          "impl W<fn() -> (fn() -> i64 ! E1)> { fn tag(self) -> i64 { return 5 } }",
          "impl W<fn() -> (fn() -> i64) ! E1> { fn tag(self) -> i64 { return 6 } }",
          "fn main() -> i64 { return 0 }",
        ].join("\n"),
        "utf8",
      );
      const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, `t06 前置 check 失败：\n${formatCheckDiags(prep)}`);
      const idx = buildIndex(prep.coreFiles);
      const boundCtx = buildBoundAliasContextFromFiles(prep.coreFiles);
      const seenIds = new Set<string>();
      for (const ent of idx.implEntities) {
        const expectedId = implIdOf(ent);
        const computedId = computeImplId(ent.decl, {
          typeAliases: idx.typeAliases,
          boundAliasCtx: boundCtx,
          targetPtrBytes: 8,
          evalConstInt: idx.typeQueryContext.evalConstInt,
        });
        assert.equal(computedId, expectedId, `computeImplId ≠ implIdOf：${computedId} vs ${expectedId}`);
        assert.ok(!seenIds.has(expectedId), `不同 fn 目标 implId 撞车：${expectedId}`);
        seenIds.add(expectedId);
      }
      assert.equal(seenIds.size, 6, `期望 6 个互异 implId，实得 ${seenIds.size}`);

      // tsDictKeyOf 与发射侧 dictCode 运行期 TypeDict.name 同构
      const forms: readonly { src: string; expected: string }[] = [
        { src: "fn(i64) -> i64", expected: "fn<i64,i64>" },
        { src: "fn(mut i64) -> i64", expected: "fn(mut)<i64,i64>" },
        { src: "fn(own i64, mut bool) -> i64", expected: "fn(own,mut)<i64,bool,i64>" },
        { src: "fn(i64) -> i64 ! E1", expected: "fn(!E1)<i64,i64>" },
        { src: "fn(i64) -> i64 ! (E2 | E1)", expected: "fn(!E1|E2)<i64,i64>" },
        { src: "fn(i64) -> i64!", expected: "fn(!AnyError)<i64,i64>" },
        { src: "fn(mut i64) -> i64 ! E1", expected: "fn(mut!E1)<i64,i64>" },
      ];
      for (const c of forms) {
        const src = [
          "error E1 { A }",
          "error E2 { B }",
          `type Target = ${c.src}`,
          `fn probe<T: ${c.src} | u8>() -> i64 { return 1 }`,
          `fn main() -> i64 { return probe<${c.src}>() }`,
        ].join("\n");
        const parsed = parseSource(src, "d495_m2.jn");
        assert.deepEqual(parsed.parseErrors, [], `解析失败：${c.src}`);
        const ld = load(parsed.inputs);
        const alias = coreOf(parsed.inputs[0]!.ast).items.find((it) => it.kind === "TypeAliasDecl")!;
        assert.equal(alias.kind, "TypeAliasDecl");
        const got = tsDictKeyOf(alias.targets[0]!);
        assert.equal(got, c.expected, `形态 ${c.src}：tsDictKeyOf=${got} ≠ expected=${c.expected}`);
        const seen: { name: string | null }[] = [];
        const orig = ld.rt.tsIndexOfName.bind(ld.rt);
        ld.rt.tsIndexOfName = (name: string | null, cands: readonly string[]): number => {
          seen.push({ name });
          return orig(name, cands);
        };
        const r = runOne(ld, "main", () => ld.fns.main!());
        assert.equal(r.kind, "pass", `形态 ${c.src}：jrt 运行失败 ${r.kind}: ${r.detail}`);
        assert.equal(seen.length, 1);
        assert.equal(got, seen[0]!.name, `形态 ${c.src}：tsDictKeyOf=${got} ≠ dictCode=${seen[0]!.name}`);
      }
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`d495_fn_type_impl_overlap_tests：${passed} / ${passed + failed} 通过（${elapsedMs} ms）`);
  }
  return { passed, failed, total: passed + failed, elapsedMs };
}

const isEntry =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];
if (isEntry) {
  const s = runD495FnTypeImplOverlapTests(false);
  if (s.failed > 0) process.exit(1);
}
