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
//   5. 真实重叠反例与诊断打印文案锁（联合换序、! 与 ! AnyError、同模态泛化+具体、F4 mut []i64 vs mut ([]i64) 及 mut dyn vs mut (dyn) 括号化打印）；
//   6. computeImplId === implIdOf 全量恒等锁 + implEntityKey / canonicalImplPairKey 键不撞车锁（含 F1/F3）+ tsDictKeyOf 与 dictCode 逐形态同构锁；
//   7. F1 键歧义对双端分派与所有权健全性锁（H02/H03/H04/H17 + N09 E0211 / N10 E0201 / N12 E0201）；
//   8. F2 配对身份与别名展开（P01 跨模块限定 vs 成员导入、P10 错误别名、P07 乱序配对 + mergePairedAst）与 F3 缺实现反例（P08/P09 E0104、P05 E0115）；
//   9. F3 V7 联合错误去重与等价实例单态化互通锁（H19 !(E1|E1)≡!E1、H20 !(E2|E1|E2)≡!(E1|E2) 双端 + 32 位代码生成）；
//   10. D514 蓝图契约查键覆盖函数类型（Q01 合法三路分派 + Q02/Q15/Q17/Q18 双端 CONTRACT_VIOLATION 违约触发锁）；
//   11. W5/W6 锁：pairKeyOf 跨模块普通类型别名展开（Q22）与 check_file 包内第三模块错误别名配对（Q23）双端通过。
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
import { implEntityKey, type ImplDecl as SurfaceImplDecl } from "../../src/frontend/surface_ast.ts";
import { buildBoundAliasContextFromFiles } from "../../src/sema/bound_alias.ts";
import { blueprintImplTargetKey, canonicalImplPairKey, computeImplId } from "../../src/sema/type_subst.ts";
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

function runDual64ContractViolation(
  dir: string,
  cacheDir: string,
  tag: string,
  entryFile: string,
): void {
  const { prepared, gen } = checkAndGenC99(entryFile, 8, "main");
  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns["main"];
  assert.ok(f !== undefined, `${tag}: jrt 未生成 main`);
  const out = runOne(ld, "main", () => f() as never);
  assert.equal(out.kind, "fault", `${tag}: jrt 期望 CONTRACT_VIOLATION 故障，实得 ${out.kind}: ${out.detail}`);
  assert.equal(out.fault, "CONTRACT_VIOLATION", `${tag}: jrt 故障名不符：${out.fault ?? out.detail}`);

  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_${tag}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.notEqual(run.exitCode, 0, `${tag}: C99 期望违约非零退出，实得退出码 0（stdout=${run.stdout}）`);
  assert.ok(
    `${run.stdout}\n${run.stderr}`.includes("CONTRACT_VIOLATION"),
    `${tag}: C99 输出缺少 CONTRACT_VIOLATION：stdout=${run.stdout} stderr=${run.stderr}`,
  );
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
    // 5. 真实重叠反例 + 诊断打印文案锁（呈现 mut/own 模态、错误域与 F4 切片/dyn 括号化打印）
    // -----------------------------------------------------------------------
    runCase("5. 真实重叠反例与 F4 诊断打印文案锁（含 mut []i64 vs mut ([]i64) 与 mut dyn vs mut (dyn)）", () => {
      const cases: readonly {
        name: string;
        src: string;
        expectSnippets: readonly string[];
        forbidSnippets?: readonly string[];
      }[] = [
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
        {
          name: "f4_mut_slice_type_n01",
          src: [
            "struct W<T> { v: i64 }",
            "impl<T> W<fn(T) -> i64> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(mut []i64) -> i64> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(mut []i64) -> i64>", "W<fn(T) -> i64>"],
          forbidSnippets: ["W<fn(mut ([]i64)) -> i64>"],
        },
        {
          name: "f4_mut_mode_ro_slice_n02",
          src: [
            "struct W<T> { v: i64 }",
            "impl<T> W<fn(mut T) -> i64> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(mut ([]i64)) -> i64> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(mut ([]i64)) -> i64>", "W<fn(mut T) -> i64>"],
          forbidSnippets: ["W<fn(mut []i64) -> i64>"],
        },
        {
          name: "f4_mut_dyn_type",
          src: [
            "trait Tr { fn q(self) -> i64 }",
            "struct W<T> { v: i64 }",
            "impl<T> W<fn(T) -> i64> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(mut dyn Tr) -> i64> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(mut dyn Tr) -> i64>", "W<fn(T) -> i64>"],
          forbidSnippets: ["W<fn(mut (dyn Tr)) -> i64>"],
        },
        {
          name: "f4_mut_mode_ro_dyn",
          src: [
            "trait Tr { fn q(self) -> i64 }",
            "struct W<T> { v: i64 }",
            "impl<T> W<fn(mut T) -> i64> { fn tag(self) -> i64 { return 1 } }",
            "impl W<fn(mut (dyn Tr)) -> i64> { fn tag(self) -> i64 { return 2 } }",
          ].join("\n"),
          expectSnippets: ["W<fn(mut (dyn Tr)) -> i64>", "W<fn(mut T) -> i64>"],
          forbidSnippets: ["W<fn(mut dyn Tr) -> i64>"],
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
        for (const bad of c.forbidSnippets ?? []) {
          assert.ok(!joined.includes(bad), `${c.name}: E0317 诊断文案不应出现 \`${bad}\`，实得：\n${joined}`);
        }
      }
    });

    // -----------------------------------------------------------------------
    // 6. 不变量锁：computeImplId === implIdOf + implEntityKey/canonicalImplPairKey 不撞车（含 F1/F3）+ tsDictKeyOf 同构
    // -----------------------------------------------------------------------
    runCase("6. 不变量锁：computeImplId === implIdOf 恒等 + F1/F3 全键不撞车 + tsDictKeyOf 同构", () => {
      const f = join(tmp, "t06_invariants.jn");
      const invSrc = [
        "error E1 { A }",
        "error E2 { B }",
        "trait Tr { fn q(self) -> i64 }",
        "struct W<T> { v: i64 }",
        "impl W<fn(i64) -> i64> { fn tag(self) -> i64 { return 1 } }",
        "impl W<fn(mut i64) -> i64> { fn tag(self) -> i64 { return 2 } }",
        "impl W<fn(own i64, mut bool) -> i64 ! (E2 | E1)> { fn tag(self) -> i64 { return 3 } }",
        "impl W<fn(i64) -> i64!> { fn tag(self) -> i64 { return 4 } }",
        "impl W<fn() -> (fn() -> i64 ! E1)> { fn tag(self) -> i64 { return 5 } }",
        "impl W<fn() -> (fn() -> i64) ! E1> { fn tag(self) -> i64 { return 6 } }",
        "impl W<fn(mut []i64) -> i64> { fn tag(self) -> i64 { return 7 } }",
        "impl W<fn(mut ([]i64)) -> i64> { fn tag(self) -> i64 { return 8 } }",
        "impl W<fn([]i64) -> i64> { fn tag(self) -> i64 { return 9 } }",
        "impl W<fn(mut dyn Tr) -> i64> { fn tag(self) -> i64 { return 10 } }",
        "impl W<fn(mut (dyn Tr)) -> i64> { fn tag(self) -> i64 { return 11 } }",
        "fn main() -> i64 { return 0 }",
      ].join("\n");
      writeFileSync(f, invSrc, "utf8");
      const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, `t06 前置 check 失败：\n${formatCheckDiags(prep)}`);
      const idx = buildIndex(prep.coreFiles);
      const boundCtx = buildBoundAliasContextFromFiles(prep.coreFiles);
      const seenIds = new Set<string>();
      const seenPairKeys = new Set<string>();
      const seenBpKeys = new Set<string>();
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
        const pk = canonicalImplPairKey(ent.decl, idx.typeAliases);
        assert.ok(!seenPairKeys.has(pk), `不同 fn 目标 canonicalImplPairKey 撞车：${pk}`);
        seenPairKeys.add(pk);
        const bpk = blueprintImplTargetKey(ent.forType, ent.decl.typeParams, idx.typeAliases);
        assert.ok(bpk !== null && !bpk.includes("?"), `blueprintImplTargetKey 含未知占位：${String(bpk)}`);
        assert.ok(!seenBpKeys.has(bpk), `不同 fn 目标 blueprintImplTargetKey 撞车：${bpk}`);
        seenBpKeys.add(bpk);
      }
      assert.equal(seenIds.size, 11, `期望 11 个互异 implId，实得 ${seenIds.size}`);
      assert.equal(seenPairKeys.size, 11, `期望 11 个互异 canonicalImplPairKey，实得 ${seenPairKeys.size}`);
      assert.equal(seenBpKeys.size, 11, `期望 11 个互异 blueprintImplTargetKey，实得 ${seenBpKeys.size}`);

      // F1 + F3 锁：surface_ast.ts#implEntityKey 对全部 11 个 impl 亦互异（防 mut []i64 撞车及模态/错误域退化）
      const parsedInv = parseSource(invSrc, "t06_surface.jn");
      assert.deepEqual(parsedInv.parseErrors, []);
      const surfaceImpls = parsedInv.inputs[0]!.ast.items.filter((it): it is SurfaceImplDecl => it.kind === "ImplDecl");
      const seenEntityKeys = new Set(surfaceImpls.map(implEntityKey));
      assert.equal(seenEntityKeys.size, 11, `期望 11 个互异 implEntityKey，实得 ${seenEntityKeys.size}`);

      // 显式核对 F1 歧义对（mut []i64 vs mut ([]i64) 与 mut dyn Tr vs mut (dyn Tr)）与 F3 模态/错误域对
      const parsedPairs = parseSource(
        [
          "error E1 { A }",
          "trait Tr { fn q(self) -> i64 }",
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64> {}",
          "impl W<fn(mut i64) -> i64> {}",
          "impl W<fn(own i64) -> i64> {}",
          "impl W<fn(i64) -> i64 ! E1> {}",
          "impl W<fn(i64) -> i64!> {}",
          "impl W<fn(mut []i64) -> i64> {}",
          "impl W<fn(mut ([]i64)) -> i64> {}",
          "impl W<fn(mut dyn Tr) -> i64> {}",
          "impl W<fn(mut (dyn Tr)) -> i64> {}",
        ].join("\n"),
        "t06_pairs.jn",
      );
      const pImpls = parsedPairs.inputs[0]!.ast.items.filter((it): it is SurfaceImplDecl => it.kind === "ImplDecl");
      const keys = pImpls.map(implEntityKey);
      assert.notEqual(keys[0], keys[1], "implEntityKey 必须区分只读与 mut 模态");
      assert.notEqual(keys[0], keys[2], "implEntityKey 必须区分只读与 own 模态");
      assert.notEqual(keys[0], keys[3], "implEntityKey 必须区分无错误域与 ! E1");
      assert.notEqual(keys[0], keys[4], "implEntityKey 必须区分无错误域与 !");
      assert.notEqual(keys[5], keys[6], "implEntityKey 必须区分 fn(mut []i64) 与 fn(mut ([]i64))");
      assert.notEqual(keys[7], keys[8], "implEntityKey 必须区分 fn(mut dyn Tr) 与 fn(mut (dyn Tr))");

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

    // -----------------------------------------------------------------------
    // 7. F1 键歧义对（mut []i64 vs mut ([]i64) 与 mut dyn vs mut (dyn)）双端分派与所有权健全性锁
    // -----------------------------------------------------------------------
    runCase("7. F1 键歧义对关联函数/别名头/Trait 双端分派 + 所有权健全性（E0211 / E0201）锁", () => {
      const f = join(tmp, "t07_f1_dispatch.jn");
      writeFileSync(
        f,
        [
          "struct W<T> { v: i64 }",
          "trait Tr { fn q(self) -> i64 }",
          "trait Tag { fn label(self) -> i64 }",
          "type A = W<fn(mut []i64) -> i64>",
          "type B = W<fn(mut ([]i64)) -> i64>",
          "impl W<fn(mut []i64) -> i64> {",
          "  const C: i64 = 11",
          "  fn mk() -> W<fn(mut []i64) -> i64> { return W<fn(mut []i64) -> i64> { v: 1 } }",
          "}",
          "impl W<fn(mut ([]i64)) -> i64> {",
          "  const C: i64 = 22",
          "  fn mk() -> W<fn(mut ([]i64)) -> i64> { return W<fn(mut ([]i64)) -> i64> { v: 2 } }",
          "}",
          "impl W<fn(mut dyn Tr) -> i64> { fn mk() -> W<fn(mut dyn Tr) -> i64> { return W<fn(mut dyn Tr) -> i64> { v: 3 } } }",
          "impl W<fn(mut (dyn Tr)) -> i64> { fn mk() -> W<fn(mut (dyn Tr)) -> i64> { return W<fn(mut (dyn Tr)) -> i64> { v: 4 } } }",
          "impl Tag for W<fn(mut []i64) -> i64> { fn label(self) -> i64 { return 100 + self.v } }",
          "impl Tag for W<fn(mut ([]i64)) -> i64> { fn label(self) -> i64 { return 200 + self.v } }",
          "fn g<T: Tag>(x: T) -> i64 { return x.label() }",
          "fn main() -> i64 {",
          "  val a: W<fn(mut []i64) -> i64> = W.mk()",
          "  val b: W<fn(mut ([]i64)) -> i64> = W.mk()",
          "  val d1: W<fn(mut dyn Tr) -> i64> = W.mk()",
          "  val d2: W<fn(mut (dyn Tr)) -> i64> = W.mk()",
          "  assert(a.v == 1 && b.v == 2 && d1.v == 3 && d2.v == 4)",
          "  assert(A.mk().v == 1 && B.mk().v == 2 && A.C == 11 && B.C == 22)",
          "  assert(g(a) == 101 && g(b) == 202)",
          "  return a.v + b.v + d1.v + d2.v + A.C + B.C + g(a) + g(b)",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t07_f1", f, 346n);

      // 所有权健全性反例：N09（漏写 own → E0211）、N10 / N12（own 移交后再用 → E0201）
      const ownCases: readonly { name: string; code: string; src: string }[] = [
        {
          name: "n09_e0211",
          code: "E0211_IMPLICIT_MOVE_FORBIDDEN",
          src: [
            "struct W<T> { v: i64 }",
            "impl W<fn(mut []i64) -> i64> { fn f(x: Vec<i64>) -> i64 { return 1 } }",
            "impl W<fn(mut ([]i64)) -> i64> { fn f(own x: Vec<i64>) -> i64 { return 2 } }",
            "type BB = W<fn(mut ([]i64)) -> i64>",
            "fn main() -> i64 { var a: Vec<i64> = Vec.new(); return BB.f(a) }",
          ].join("\n"),
        },
        {
          name: "n10_e0201",
          code: "E0201_USE_AFTER_OWN",
          src: [
            "struct W<T> { v: i64 }",
            "impl W<fn(mut []i64) -> i64> { fn f(x: Vec<i64>) -> i64 { return 1 } }",
            "impl W<fn(mut ([]i64)) -> i64> { fn f(own x: Vec<i64>) -> i64 { return 2 } }",
            "type BB = W<fn(mut ([]i64)) -> i64>",
            "fn main() -> i64 { var a: Vec<i64> = Vec.new(); val n: i64 = BB.f(own a); return n + a.len() }",
          ].join("\n"),
        },
        {
          name: "n12_e0201",
          code: "E0201_USE_AFTER_OWN",
          src: [
            "struct W<T> { v: i64 }",
            "impl W<fn(mut []i64) -> i64> { fn mk(x: Vec<i64>) -> W<fn(mut []i64) -> i64> { return W<fn(mut []i64) -> i64> { v: 1 } } }",
            "impl W<fn(mut ([]i64)) -> i64> { fn mk(own x: Vec<i64>) -> W<fn(mut ([]i64)) -> i64> { return W<fn(mut ([]i64)) -> i64> { v: 2 } } }",
            "fn main() -> i64 { var a: Vec<i64> = Vec.new(); val b: W<fn(mut ([]i64)) -> i64> = W.mk(own a); return b.v + a.len() }",
          ].join("\n"),
        },
      ];
      for (const oc of ownCases) {
        const cf = join(tmp, `t07_${oc.name}.jn`);
        writeFileSync(cf, oc.src, "utf8");
        const prep = prepareCheckedCoreProgram(cf, { targetPtrBytes: 8 });
        const diags = collectDiags(prep);
        assert.ok(
          diags.some((d) => d.code === oc.code),
          `${oc.name}: 期望报 ${oc.code}，实得：\n${formatCheckDiags(prep)}`,
        );
      }
    });

    // -----------------------------------------------------------------------
    // 8. F2 配对声明身份与别名展开（P01/P10/P07）+ F3 缺实现锁（P08/P09 E0104、P05 E0115）
    // -----------------------------------------------------------------------
    runCase("8. F2 配对身份与别名展开（P01/P10/P07）+ F3 V1/V2 缺实现反例（P08/P09/P05）锁", () => {
      // P01：.jni 写 m.E1，.jn 成员导入 E1，跨包调用双端通过
      const p01Dir = join(tmp, "pkg_p01");
      mkdirSync(join(p01Dir, "src"), { recursive: true });
      writeFileSync(join(p01Dir, "Tapestry.toml"), '[package]\nname = "pk_p01"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(join(p01Dir, "src", "m.jni"), "```jenny_decl\nmodule pk_p01.m\npub error E1 { A }\n```\n", "utf8");
      writeFileSync(join(p01Dir, "src", "m.jn"), "module pk_p01.m\n", "utf8");
      writeFileSync(
        join(p01Dir, "src", "bx.jni"),
        [
          "```jenny_decl",
          "module pk_p01.bx",
          "import pk_p01.m",
          "pub struct W<T> { pub v: i64 }",
          "impl W<fn(i64) -> i64 ! m.E1> { pub fn tag(self) -> i64 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(p01Dir, "src", "bx.jn"),
        [
          "module pk_p01.bx",
          "import pk_p01.m",
          "import pk_p01.m.{E1}",
          "impl W<fn(i64) -> i64 ! E1> { pub fn tag(self) -> i64 { return 30 + self.v } }",
        ].join("\n"),
        "utf8",
      );
      const p01Entry = join(p01Dir, "src", "main.jn");
      writeFileSync(
        p01Entry,
        [
          "module pk_p01.main",
          "import pk_p01.m.{E1}",
          "import pk_p01.bx.{W}",
          "fn main() -> i64 { return W<fn(i64) -> i64 ! E1> { v: 3 }.tag() }",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t08_p01", p01Entry, 33n);

      // P10 + P07：.jni 声明只读、mut、! E1，.jn 乱序实现且用错误别名 EA 实现 ! E1，导入方三路全通（同步锁住 mergePairedAst 的 implEntityKey）
      const p10Dir = join(tmp, "pkg_p10");
      mkdirSync(join(p10Dir, "src"), { recursive: true });
      writeFileSync(join(p10Dir, "Tapestry.toml"), '[package]\nname = "pk_p10"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(p10Dir, "src", "bx.jni"),
        [
          "```jenny_decl",
          "module pk_p10.bx",
          "pub error E1 { A }",
          "pub type EA = E1",
          "pub struct W<T> { pub v: i64 }",
          "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 }",
          "impl W<fn(mut i64) -> i64> { pub fn tag(self) -> i64 }",
          "impl W<fn(i64) -> i64 ! E1> { pub fn tag(self) -> i64 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(p10Dir, "src", "bx.jn"),
        [
          "module pk_p10.bx",
          "impl W<fn(i64) -> i64 ! EA> { pub fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn(mut i64) -> i64> { pub fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 { return 10 + self.v } }",
        ].join("\n"),
        "utf8",
      );
      const p10Entry = join(p10Dir, "src", "main.jn");
      writeFileSync(
        p10Entry,
        [
          "module pk_p10.main",
          "import pk_p10.bx.{W, E1}",
          "fn main() -> i64 {",
          "  val a: i64 = W<fn(i64) -> i64> { v: 1 }.tag()",
          "  val b: i64 = W<fn(mut i64) -> i64> { v: 2 }.tag()",
          "  val c: i64 = W<fn(i64) -> i64 ! E1> { v: 3 }.tag()",
          "  assert(a == 11 && b == 22 && c == 33)",
          "  return a + b + c",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t08_p10_p07", p10Entry, 66n);

      // P08（缺 ! E1 实现 → E0104）、P09（缺 mut 模态实现 → E0104）、P05（mut []i64 vs mut ([]i64) → E0115）
      const pairNegs: readonly { name: string; code: string; jni: string; jn: string }[] = [
        {
          name: "p08_missing_err",
          code: "E0104_MISSING_FUNCTION_IMPLEMENTATION",
          jni: [
            "```jenny_decl",
            "module pk_p08.bx",
            "pub error E1 { A }",
            "pub struct W<T> { pub v: i64 }",
            "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 }",
            "impl W<fn(i64) -> i64 ! E1> { pub fn tag(self) -> i64 }",
            "```",
          ].join("\n"),
          jn: [
            "module pk_p08.bx",
            "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 { return 1 } }",
          ].join("\n"),
        },
        {
          name: "p09_missing_mut",
          code: "E0104_MISSING_FUNCTION_IMPLEMENTATION",
          jni: [
            "```jenny_decl",
            "module pk_p09.bx",
            "pub struct W<T> { pub v: i64 }",
            "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 }",
            "impl W<fn(mut i64) -> i64> { pub fn tag(self) -> i64 }",
            "```",
          ].join("\n"),
          jn: [
            "module pk_p09.bx",
            "impl W<fn(i64) -> i64> { pub fn tag(self) -> i64 { return 1 } }",
          ].join("\n"),
        },
        {
          name: "p05_mut_slice_mismatch",
          code: "E0115_PUB_ITEM_NOT_IN_BLUEPRINT",
          jni: [
            "```jenny_decl",
            "module pk_p05.bx",
            "pub struct W<T> { pub v: i64 }",
            "impl W<fn(mut []i64) -> i64> { pub fn tag(self) -> i64 }",
            "```",
          ].join("\n"),
          jn: [
            "module pk_p05.bx",
            "impl W<fn(mut ([]i64)) -> i64> { pub fn tag(self) -> i64 { return 1 } }",
          ].join("\n"),
        },
      ];
      for (const pn of pairNegs) {
        const d = join(tmp, `pkg_${pn.name}`);
        mkdirSync(join(d, "src"), { recursive: true });
        writeFileSync(join(d, "Tapestry.toml"), `[package]\nname = "pk_${pn.name.slice(0, 3)}"\nversion = "0.1.0"\n`, "utf8");
        writeFileSync(join(d, "src", "bx.jni"), pn.jni, "utf8");
        const jnFile = join(d, "src", "bx.jn");
        writeFileSync(jnFile, pn.jn, "utf8");
        const prep = prepareCheckedCoreProgram(jnFile, { targetPtrBytes: 8 });
        const diags = collectDiags(prep);
        assert.ok(
          diags.some((x) => x.code === pn.code),
          `${pn.name}: 期望报 ${pn.code}，实得：\n${formatCheckDiags(prep)}`,
        );
      }
    });

    // -----------------------------------------------------------------------
    // 9. F3 V7 联合错误去重与等价实例单态化互通锁（H19 !(E1|E1)≡!E1、H20 !(E2|E1|E2)≡!(E1|E2)）
    // -----------------------------------------------------------------------
    runCase("9. F3 V7 联合错误去重与等价实例单态化互通锁（H19/H20 双端 + 32 位代码生成）", () => {
      const f = join(tmp, "t09_union_err_dedup.jn");
      writeFileSync(
        f,
        [
          "error E1 { A }",
          "error E2 { B }",
          "struct W<T> { v: i64 }",
          "impl W<fn(i64) -> i64 ! E1> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<fn(i64) -> i64 ! (E1 | E2)> { fn tag(self) -> i64 { return 20 + self.v } }",
          "fn g1(x: W<fn(i64) -> i64 ! E1>) -> i64 { return x.tag() }",
          "fn g2(x: W<fn(i64) -> i64 ! (E1 | E2)>) -> i64 { return x.tag() }",
          "fn main() -> i64 {",
          "  val a: W<fn(i64) -> i64 ! (E1 | E1)> = W<fn(i64) -> i64 ! (E1 | E1)> { v: 7 }",
          "  val b: W<fn(i64) -> i64 ! (E2 | E1 | E2)> = W<fn(i64) -> i64 ! (E2 | E1 | E2)> { v: 8 }",
          "  assert(g1(a) == 17)",
          "  assert(g2(b) == 28)",
          "  return g1(a) + g2(b)",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t09_dedup", f, 45n);
      checkAndGenC99(f, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 10. D514：蓝图契约查键覆盖函数类型（Q01 合法三路分派 + Q02/Q15/Q17/Q18 双端 CONTRACT_VIOLATION 锁）
    // -----------------------------------------------------------------------
    runCase("10. D514 蓝图契约查键覆盖函数类型（Q01 合法三路 + Q02/Q15/Q17/Q18 双端 CONTRACT_VIOLATION 锁）", () => {
      // Q01：只读 / mut / ! E1 三个 impl 各有不同 requires，合法调用按各自契约双端通过
      const q01Dir = join(tmp, "pkg_q01");
      mkdirSync(join(q01Dir, "src"), { recursive: true });
      writeFileSync(join(q01Dir, "Tapestry.toml"), '[package]\nname = "pk_q01"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(q01Dir, "src", "bx.jni"),
        [
          "```jenny_decl",
          "module pk_q01.bx",
          "pub error E1 { A }",
          "pub struct W<T> { pub v: i64 }",
          "impl W<fn(i64) -> i64> { pub fn f(self, n: i64) -> i64",
          "  requires n > 100 }",
          "impl W<fn(mut i64) -> i64> { pub fn f(self, n: i64) -> i64",
          "  requires n < 10 }",
          "impl W<fn(i64) -> i64 ! E1> { pub fn f(self, n: i64) -> i64",
          "  requires n == 50 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(q01Dir, "src", "bx.jn"),
        [
          "module pk_q01.bx",
          "impl W<fn(i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 1 } }",
          "impl W<fn(mut i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 2 } }",
          "impl W<fn(i64) -> i64 ! E1> { pub fn f(self, n: i64) -> i64 { return 3 } }",
        ].join("\n"),
        "utf8",
      );
      const q01Entry = join(q01Dir, "src", "main.jn");
      writeFileSync(
        q01Entry,
        [
          "module pk_q01.main",
          "import pk_q01.bx.{W, E1}",
          "fn main() -> i64 {",
          "  val a: i64 = W<fn(i64) -> i64> { v: 1 }.f(200)",
          "  val b: i64 = W<fn(mut i64) -> i64> { v: 1 }.f(5)",
          "  val c: i64 = W<fn(i64) -> i64 ! E1> { v: 1 }.f(50)",
          "  assert(a == 1 && b == 2 && c == 3)",
          "  return a + b + c",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t10_q01", q01Entry, 6n);

      // Q02（模态）、Q15（形参类型）、Q17（错误域）、Q18（Vec<heap fn> 嵌套）：先写 impl 的 requires 不被后写盖掉，违约必触发双端 CONTRACT_VIOLATION
      const faultCases: readonly { name: string; t1: string; t2: string }[] = [
        { name: "q02_mode", t1: "fn(i64) -> i64", t2: "fn(mut i64) -> i64" },
        { name: "q15_param", t1: "fn(i64) -> i64", t2: "fn(bool) -> i64" },
        { name: "q17_err", t1: "fn(i64) -> i64 ! E1", t2: "fn(i64) -> i64 ! E2" },
        { name: "q18_vec_heap_fn", t1: "Vec<heap fn(i64) -> i64>", t2: "Vec<heap fn(bool) -> i64>" },
      ];
      for (const fc of faultCases) {
        const d = join(tmp, `pkg_${fc.name}`);
        mkdirSync(join(d, "src"), { recursive: true });
        writeFileSync(join(d, "Tapestry.toml"), `[package]\nname = "pk_${fc.name}"\nversion = "0.1.0"\n`, "utf8");
        writeFileSync(
          join(d, "src", "bx.jni"),
          [
            "```jenny_decl",
            `module pk_${fc.name}.bx`,
            "pub error E1 { A }",
            "pub error E2 { B }",
            "pub struct W<T> { pub v: i64 }",
            `impl W<${fc.t1}> { pub fn f(self, n: i64) -> i64`,
            "  requires n > 100 }",
            `impl W<${fc.t2}> { pub fn f(self, n: i64) -> i64`,
            "  requires n < 10 }",
            "```",
          ].join("\n"),
          "utf8",
        );
        writeFileSync(
          join(d, "src", "bx.jn"),
          [
            `module pk_${fc.name}.bx`,
            `impl W<${fc.t1}> { pub fn f(self, n: i64) -> i64 { return 1 } }`,
            `impl W<${fc.t2}> { pub fn f(self, n: i64) -> i64 { return 2 } }`,
          ].join("\n"),
          "utf8",
        );
        const entry = join(d, "src", "main.jn");
        writeFileSync(
          entry,
          [
            `module pk_${fc.name}.main`,
            `import pk_${fc.name}.bx.{W, E1, E2}`,
            "fn arg(n: i64) -> i64 { return n }",
            `fn main() -> i64 { return W<${fc.t1}> { v: 1 }.f(arg(5)) }`,
          ].join("\n"),
          "utf8",
        );
        runDual64ContractViolation(tmp, cacheDir, `t10_${fc.name}`, entry);
      }
    });

    // -----------------------------------------------------------------------
    // 11. W5/W6 锁：pairKeyOf 跨模块别名展开（Q22）与 check_file 包内第三模块错误别名配对（Q23）
    // -----------------------------------------------------------------------
    runCase("11. W5/W6 锁：pairKeyOf 跨模块普通类型别名展开（Q22）与包内第三模块错误别名配对（Q23）双端通过", () => {
      // Q22（锁 W5）：.jni 写 impl W<m.S1>，.jn 写私有 type SA = S1; impl W<SA>，含关联函数/常量/私有方法/trait impl
      const q22Dir = join(tmp, "pkg_q22");
      mkdirSync(join(q22Dir, "src"), { recursive: true });
      writeFileSync(join(q22Dir, "Tapestry.toml"), '[package]\nname = "pk_q22"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(join(q22Dir, "src", "m.jni"), "```jenny_decl\nmodule pk_q22.m\npub struct S1 { pub a: i64 }\n```\n", "utf8");
      writeFileSync(join(q22Dir, "src", "m.jn"), "module pk_q22.m\n", "utf8");
      writeFileSync(
        join(q22Dir, "src", "bx.jni"),
        [
          "```jenny_decl",
          "module pk_q22.bx",
          "import pk_q22.m",
          "pub trait Tr { fn q(self) -> i64 }",
          "pub struct W<T> { pub v: i64 }",
          "impl W<m.S1> {",
          "  pub const C: i64 = 9",
          "  pub fn mk(v: i64) -> W<m.S1>",
          "  pub fn tag(self) -> i64",
          "}",
          "impl Tr for W<m.S1> { pub fn q(self) -> i64 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(q22Dir, "src", "bx.jn"),
        [
          "module pk_q22.bx",
          "import pk_q22.m",
          "import pk_q22.m.{S1}",
          "type SA = S1",
          "impl W<SA> {",
          "  fn helper(self) -> i64 { return self.v + 1 }",
          "  pub fn mk(v: i64) -> W<S1> { return W<S1> { v: v } }",
          "  pub fn tag(self) -> i64 { return self.helper() }",
          "}",
          "impl Tr for W<S1> { pub fn q(self) -> i64 { return 8 } }",
        ].join("\n"),
        "utf8",
      );
      const q22Entry = join(q22Dir, "src", "main.jn");
      writeFileSync(
        q22Entry,
        [
          "module pk_q22.main",
          "import pk_q22.m",
          "import pk_q22.bx.{W, Tr}",
          "type X = W<m.S1>",
          "fn g<T: Tr>(x: T) -> i64 { return x.q() }",
          "fn main() -> i64 {",
          "  val w: W<m.S1> = W.mk(4)",
          "  val r1: i64 = w.tag()",
          "  val r2: i64 = X.C",
          "  val r3: i64 = g(w)",
          "  assert(r1 == 5 && r2 == 9 && r3 == 8)",
          "  return r1 + r2 + r3",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t11_q22", q22Entry, 22n);

      // Q23（锁 W6）：别名 pub type EA = E1 声明在第三模块 m，bx.jni 写 ! m.EA、bx.jn 写成员导入 ! E1
      const q23Dir = join(tmp, "pkg_q23");
      mkdirSync(join(q23Dir, "src"), { recursive: true });
      writeFileSync(join(q23Dir, "Tapestry.toml"), '[package]\nname = "pk_q23"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(q23Dir, "src", "m.jni"),
        "```jenny_decl\nmodule pk_q23.m\npub error E1 { A }\npub type EA = E1\n```\n",
        "utf8",
      );
      writeFileSync(join(q23Dir, "src", "m.jn"), "module pk_q23.m\n", "utf8");
      writeFileSync(
        join(q23Dir, "src", "bx.jni"),
        [
          "```jenny_decl",
          "module pk_q23.bx",
          "import pk_q23.m",
          "pub struct W<T> { pub v: i64 }",
          "impl W<fn(i64) -> i64 ! m.EA> { pub fn tag(self) -> i64 }",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(q23Dir, "src", "bx.jn"),
        [
          "module pk_q23.bx",
          "import pk_q23.m",
          "import pk_q23.m.{E1}",
          "impl W<fn(i64) -> i64 ! E1> { pub fn tag(self) -> i64 { return 30 + self.v } }",
        ].join("\n"),
        "utf8",
      );
      const q23Entry = join(q23Dir, "src", "main.jn");
      writeFileSync(
        q23Entry,
        [
          "module pk_q23.main",
          "import pk_q23.m.{E1}",
          "import pk_q23.bx.{W}",
          "fn main() -> i64 { return W<fn(i64) -> i64 ! E1> { v: 3 }.tag() }",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "t11_q23", q23Entry, 33n);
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
