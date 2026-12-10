// ============================================================================
// tests/c99/p1b_codegen_tests —— C99-P1b 代码生成收口、关闭 D411 与 REM-Q2 端到端矩阵
//
// 既可独立运行：`cd compiler && node tests/c99/p1b_codegen_tests.ts`
// 亦导出 `runC99P1bCodegenTests()` 接入 E49 统一回归（T13）。
//
// 约束：零模块级可变状态（E37 安全）；所有正例内置 `jenny check` 零诊断前置校验；
// 含 `jrt ↔ C99` 双后端对拍、Linux ASan+UBSan+LSan 消毒器实跑与活块审计。
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  C99UnsupportedError,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { LowerUnsupportedError } from "../../src/backend/lower/index.ts";
import { LayoutRegistry } from "../../src/backend/lower/layout.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import type { Expr, FnDecl, TypeExpr } from "../../src/core/ast.ts";
import { runJennyInProcess } from "../cli_inproc.ts";
import { evalLayout, type TypeQueryContext } from "../../src/sema/type_id.ts";

export interface P1bCodegenTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly sanitizerUsed: boolean;
}

const COMPILER_ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const REPO_ROOT = resolve(COMPILER_ROOT, "..");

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

function unwrapJrtScalar(v: unknown): number | boolean {
  if (typeof v === "bigint" || typeof v === "number" || typeof v === "boolean") {
    return typeof v === "bigint" ? Number(v) : v;
  }
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("ok" in o && o["ok"] === true && "v" in o) return unwrapJrtScalar(o["v"]);
    if ("ok" in o && o["ok"] === true && "value" in o) return unwrapJrtScalar(o["value"]);
    if ("ok" in o && o["ok"] === true && "val" in o) return unwrapJrtScalar(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "val" in o) return unwrapJrtScalar(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "value" in o) return unwrapJrtScalar(o["value"]);
    if ("v" in o && (typeof o["v"] === "bigint" || typeof o["v"] === "number" || typeof o["v"] === "boolean")) {
      return typeof o["v"] === "bigint" ? Number(o["v"]) : (o["v"] as number | boolean);
    }
  }
  return Number.NaN;
}

function runJrtFn(entryFile: string, fnName: string): { readonly kind: string; readonly value: unknown; readonly detail: string } {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(
    prepared.totalErrors,
    0,
    `jrt 前置 jenny check 应零错误（${entryFile}），实际错误数=${prepared.totalErrors}：\n${formatCheckDiags(prepared)}`,
  );
  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  assert.equal(ld.unsupported.length, 0, `jrt 含不可执行声明：${ld.unsupported.join("; ")}`);
  const fn = ld.fns[fnName];
  assert.ok(fn !== undefined, `jrt 未找到入口函数 ${fnName}`);
  let retVal: unknown = undefined;
  const out = runOne(ld, fnName, () => {
    retVal = fn();
    return retVal as never;
  });
  return { kind: out.kind, value: retVal, detail: out.detail };
}

function buildAndRunC99Fn(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  opts: {
    readonly sanitize?: readonly string[];
    readonly auditAlloc?: boolean;
  } = {},
) {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(
    prepared.totalErrors,
    0,
    `前置 jenny check 应零错误（${entryFile}），实际错误数=${prepared.totalErrors}：\n${formatCheckDiags(prepared)}`,
  );
  const auditAlloc = opts.auditAlloc ?? true;
  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: 8,
    },
    {
      entryMode: { kind: "fn", fnName },
      auditAlloc,
      release: false,
      lineDirectives: true,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const binPath = join(workDir, `bin_${Math.random().toString(16).slice(2, 10)}${exeExt}`);
  const build = buildC99Binary(gen, {
    outputPath: binPath,
    cacheDir,
    release: false,
    sanitize: opts.sanitize,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc });
  if (opts.sanitize !== undefined && opts.sanitize.length > 0) {
    assert.ok(
      !run.stderr.includes("ERROR: AddressSanitizer") &&
        !run.stderr.includes("ERROR: LeakSanitizer") &&
        !run.stderr.includes("runtime error:"),
      `消毒器告警（${entryFile}::${fnName}）：\n${run.stderr}`,
    );
  }
  return { prepared, gen, build, run };
}

function assertDualPassVoid(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  sanFlags?: readonly string[],
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "pass", `jrt 执行失败（${entryFile}::${fnName}）：${jrt.kind} ${jrt.detail}`);
  const c99 = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize: sanFlags, auditAlloc: true });
  assert.equal(c99.run.exitCode, 0, `C99 退出码非 0（${entryFile}::${fnName}）：${c99.run.exitCode}\nstderr=${c99.run.stderr}`);
  assert.equal(c99.run.auditLiveAllocs, 0, `C99 活块审计泄漏（${entryFile}::${fnName}）：${String(c99.run.auditLiveAllocs)}\n${c99.run.stderr}`);
}

function assertDualPassInt(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: number,
  sanFlags?: readonly string[],
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "pass", `jrt 执行失败（${entryFile}::${fnName}）：${jrt.kind} ${jrt.detail}`);
  const jv = unwrapJrtScalar(jrt.value);
  assert.equal(jv, expected, `jrt 返回值不符（${entryFile}::${fnName}）：got=${String(jv)} want=${expected}`);

  const c99 = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize: sanFlags, auditAlloc: true });
  assert.equal(c99.run.exitCode, 0, `C99 退出码非 0（${entryFile}::${fnName}）：${c99.run.exitCode}\nstderr=${c99.run.stderr}`);
  assert.equal(c99.run.stdout.trim(), String(expected), `C99 输出不符（${entryFile}::${fnName}）：got=${c99.run.stdout.trim()} want=${expected}`);
  assert.equal(c99.run.auditLiveAllocs, 0, `C99 活块审计泄漏（${entryFile}::${fnName}）：${String(c99.run.auditLiveAllocs)}\n${c99.run.stderr}`);
}

function assertDualPassAutoInt(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  sanFlags?: readonly string[],
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "pass", `jrt 执行失败（${entryFile}::${fnName}）：${jrt.kind} ${jrt.detail}`);
  const jv = unwrapJrtScalar(jrt.value);
  assert.ok(!Number.isNaN(jv), `jrt 返回值非标量（${entryFile}::${fnName}）：${String(jrt.value)}`);
  const c99 = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize: sanFlags, auditAlloc: true });
  assert.equal(c99.run.exitCode, 0, `C99 退出码非 0（${entryFile}::${fnName}）：${c99.run.exitCode}\nstderr=${c99.run.stderr}`);
  assert.equal(c99.run.stdout.trim(), String(jv), `C99 与 jrt 输出不一致（${entryFile}::${fnName}）：c99=${c99.run.stdout.trim()} jrt=${String(jv)}`);
  assert.equal(c99.run.auditLiveAllocs, 0, `C99 活块审计泄漏（${entryFile}::${fnName}）：${String(c99.run.auditLiveAllocs)}\n${c99.run.stderr}`);
}

/** 将带参语料文件附加一段无参驱动函数后在双后端精确对拍 */
function assertWrappedCorpusDualInt(
  workDir: string,
  cacheDir: string,
  corpusRelPath: string,
  wrapperCode: string,
  wrapperFnName: string,
  expected: number,
  sanFlags?: readonly string[],
): void {
  const origPath = resolve(COMPILER_ROOT, corpusRelPath);
  const origSrc = readFileSync(origPath, "utf8");
  const tmpFile = join(workDir, `wrap_${corpusRelPath.replace(/[^A-Za-z0-9]/g, "_")}.jn`);
  writeFileSync(tmpFile, `${origSrc}\n\n${wrapperCode}\n`, "utf8");
  assertDualPassInt(workDir, cacheDir, tmpFile, wrapperFnName, expected, sanFlags);
}

export function runC99P1bCodegenTests(quiet = false): P1bCodegenTestSummary {
  const started = Date.now();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-c99-p1b-"));
  const sharedCache = join(rootTmp, "rt-cache");
  const tc = detectC99Toolchain();
  const sanFlags = process.platform === "linux" && tc.cc.includes("clang") ? ["address", "undefined"] : undefined;

  let passed = 0;
  let failed = 0;
  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  try {
    // =========================================================================
    // 1. D411：跨层/同层/循环/早退视图重绑 arena 守卫生命周期与旧守卫释放
    // =========================================================================
    runCase("D411_x02_outer_view_rebind_rb_rf", () => {
      const dir = mkdtempSync(join(rootTmp, "d411-x02-"));
      const probePath = resolve(REPO_ROOT, "docs/tests/2026-12-08_c99_p0_safety_acceptance_probes/d411/x02_outer_view_rebind.jn");
      assertDualPassVoid(dir, sharedCache, probePath, "rb", sanFlags);
      assertDualPassVoid(dir, sharedCache, probePath, "rf", sanFlags);
    });

    runCase("D411_h01_no_init_guard_match_for_nested_rebind", () => {
      const dir = mkdtempSync(join(rootTmp, "d411-h01-"));
      const holdoutPath = resolve(REPO_ROOT, "docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/h01_d411_holdout.jn");
      for (const fnName of ["rb", "ra", "ra0", "rc", "rd", "re"] as const) {
        assertDualPassVoid(dir, sharedCache, holdoutPath, fnName, sanFlags);
      }
    });

    runCase("D411_extended_rebind_matrix_old_release_loop_nested_early_err", () => {
      const dir = mkdtempSync(join(rootTmp, "d411-ext-"));
      const f = join(dir, "d411_ext.jn");
      writeFileSync(
        f,
        [
          "fn try_mut(s: arena(mut) []i64) -> i64 ! ArenaError {",
          "  val m: mut []i64 = s.get_mut()?",
          "  return m[0]",
          "}",
          "fn probe(s: arena(mut) []i64) -> i64 {",
          "  return try_mut(s) catch e {",
          "    match e {",
          "      ArenaError.Borrowed -> 100",
          "      ArenaError.Invalid -> -1",
          "    }",
          "  }",
          "}",
          "// 1. 同层重绑：旧 s2 守卫立即释放（probe(s2)==20），新 s1 守卫存活（probe(s1)==100）",
          "pub fn same_scope_old_released() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  var v: []i64 = s2.get()?",
          "  v = s1.get()?",
          "  return probe(s2) * 1000 + probe(s1) + v[0]",
          "}",
          "// 2. 跨 2 层嵌套块重绑（直接 + 控制流壳）",
          "pub fn multi_nested_rebind() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  var v: []i64 = s2.get()?",
          "  if true {",
          "    if true {",
          "      v = if true { s1.get()? } else { s2.get()? }",
          "    }",
          "  }",
          "  return probe(s1) * 1000 + probe(s2) + v[0]",
          "}",
          "// 3. 循环体内 s1/s2 交替重绑 5 轮：末轮持 s1，s2 已释放，零泄漏",
          "pub fn loop_rebind_5_rounds() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  var v: []i64 = s2.get()?",
          "  var i: i64 = 0",
          "  while i < 5 {",
          "    if i % 2 == 0 {",
          "      v = s1.get()?",
          "    } else {",
          "      v = s2.get()?",
          "    }",
          "    i = i + 1",
          "  }",
          "  return probe(s1) * 1000 + probe(s2) + v[0]",
          "}",
          "// 4. 重绑为普通非 arena 切片：旧 s2 读守卫立即释放",
          "pub fn rebind_to_plain_slice() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val arr: [2]i64 = [7, 8]",
          "  var v: []i64 = s2.get()?",
          "  if true {",
          "    v = arr.as_slice()",
          "  }",
          "  return probe(s2) * 1000 + v[0]",
          "}",
          "// 5. rhs 含 `?` 早退时旧 vguard 与新 aguard 均正确释放、LSan live_allocs == 0",
          "fn early_err_inner() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  var v: []i64 = s2.get()?",
          "  val m1: mut []i64 = s1.get_mut()?",
          "  if true {",
          "    v = s1.get()?",
          "  }",
          "  return m1[0] + v[0]",
          "}",
          "pub fn rebind_rhs_early_err() -> i64 {",
          "  return early_err_inner() catch e {",
          "    match e {",
          "      ArenaError.Borrowed -> 777",
          "      ArenaError.Invalid -> -1",
          "    }",
          "  }",
          "}",
          "// 6. 元组多视图 var 重绑（2 叶守卫均活在外层深度，旧守卫均释放）",
          "pub fn tuple_view_rebind() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val s3: arena(mut) []i64 = a.alloc_slice_fill(3, 30)",
          "  var p: ([]i64, []i64) = (s1.get()?, s2.get()?)",
          "  if true {",
          "    p = (s2.get()?, s3.get()?)",
          "  }",
          "  return probe(s1) * 10000 + probe(s2) * 100 + probe(s3) + p.p0[0] + p.p1[0]",
          "}",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "same_scope_old_released", 20110, sanFlags);
      assertDualPassInt(dir, sharedCache, f, "multi_nested_rebind", 100030, sanFlags);
      assertDualPassInt(dir, sharedCache, f, "loop_rebind_5_rounds", 100030, sanFlags);
      assertDualPassInt(dir, sharedCache, f, "rebind_to_plain_slice", 20007, sanFlags);
      assertDualPassInt(dir, sharedCache, f, "rebind_rhs_early_err", 777, sanFlags);
      assertDualPassInt(dir, sharedCache, f, "tuple_view_rebind", 10 * 10000 + 100 * 100 + 100 + 20 + 30, sanFlags);
    });

    // =========================================================================
    // 2. P1-E：Result / Optional 通道拓宽、?. 压平、T? ! E 传播、f64? 模式（10 项）
    // =========================================================================
    for (const [id, rel, fn] of [
      ["E0345-P48", "tests/spec_corpus/E0345/E0345-P48.jn", "go"],
      ["E0345-P64", "tests/spec_corpus/E0345/E0345-P64.jn", "go"],
      ["E0351-P5", "tests/spec_corpus/E0351/E0351-P5.jn", "go"],
      ["E0211-P29", "tests/spec_corpus/E0211/E0211-P29.jn", "good"],
      ["E0211-P28", "tests/spec_corpus/E0211/E0211-P28.jn", "entry"],
      ["E0345-P47", "tests/spec_corpus/E0345/E0345-P47.jn", "go"],
    ] as const) {
      runCase(`P1E_${id}`, () => {
        const dir = mkdtempSync(join(rootTmp, `p1e-${id}-`));
        assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, rel), fn, sanFlags);
      });
    }

    runCase("P1E_E0202-P16_handle_idx_max", () => {
      const dir = mkdtempSync(join(rootTmp, "p1e-e0202-p16-"));
      assertDualPassVoid(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0202/E0202-P16.jn"), "run", sanFlags);
    });

    runCase("P1E_E0345-P11_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1e-p11-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0345/E0345-P11.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  val r1: i64 = good(Na { b: Nb { x: 10 } }, Na2 { b: 20 }, 99)",
          "  val r2: i64 = good(Na { b: null }, Na2 { b: null }, 7)",
          "  val r3: i64 = good(null, null, 5)",
          "  return r1 * 1000 + r2 * 10 + r3",
          "}",
        ].join("\n"),
        "p1b_drv",
        30 * 1000 + 14 * 10 + 10,
        sanFlags,
      );
    });

    runCase("P1E_E0348-P2_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1e-e0348-p2-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0348/E0348-P2.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  return good(Na { b: Nb { x: 42 } }, 1) * 100 + good(Na { b: null }, 3) * 10 + good(null, 5)",
          "}",
        ].join("\n"),
        "p1b_drv",
        4235,
        sanFlags,
      );
    });

    runCase("P1E_E0345-P103_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1e-p103-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0345/E0345-P103.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  val a: i64 = m_opt(2.0) + m_opt(null) + m_opt(3.5)",
          "  val b: i64 = m_f64(1.0) + m_f64(2.5) + is_f64(1.0)",
          "  val c: i64 = m_tup((1.0, 2)) + m_ev(Ev.V(1.0)) + m_ev(Ev.W(1))",
          "  return a + b + c + check_dyn_and_alias()",
          "}",
        ].join("\n"),
        "p1b_drv",
        (13 + 14 + 0) + (10 + 20 + 11) + (12 + 15 + 16) + (10 + 11 + 12 + 13 + 14 + 15 + 18 + 19 + 20),
        sanFlags,
      );
    });

    // =========================================================================
    // 3. P1-F：局部栈 dyn、void* ↔ jn_dyn_t 与无实例 dyn 虚表 typedef（8 项 + 守卫）
    // =========================================================================
    runCase("P1F_E0207-P39_all_three_fns", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-p39-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0207/E0207-P39.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  val a: i64 = good_catch_dyn()",
          "  val b: i64 = good_prop_dyn_opt() ?? -1",
          "  val c: i64 = good_prop_dyn_res() catch _ { -1 }",
          "  return a * 10000 + b * 100 + c",
          "}",
        ].join("\n"),
        "p1b_drv",
        844242,
        sanFlags,
      );
    });

    for (const [id, rel, fn] of [
      ["E0211-P22", "tests/spec_corpus/E0211/E0211-P22.jn", "entry"],
      ["E0345-P78", "tests/spec_corpus/E0345/E0345-P78.jn", "good"],
      ["E0345-P49", "tests/spec_corpus/E0345/E0345-P49.jn", "go"],
    ] as const) {
      runCase(`P1F_${id}`, () => {
        const dir = mkdtempSync(join(rootTmp, `p1f-${id}-`));
        assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, rel), fn, sanFlags);
      });
    }

    runCase("P1F_E0207-P4_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-p4-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0207/E0207-P4.jn",
        "pub fn p1b_drv() -> i64 { var g: Good = Good { n: 37 }; val d: mut dyn Show = good(mut g); return d.show() }",
        "p1b_drv",
        37,
        sanFlags,
      );
    });

    runCase("P1F_E0207-P5_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-p5-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0207/E0207-P5.jn",
        'pub fn p1b_drv() -> i64 { val s: String = String.from_str("hi"); val d: dyn Show = good(s); return d.show() }',
        "p1b_drv",
        7,
        sanFlags,
      );
    });

    runCase("P1F_E0203-P4_borrowed_heap_to_dyn_no_double_free", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-e0203-p4-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0203/E0203-P4.jn",
        [
          "// 核对项 2：只读借用 heap C 传入 take(heap dyn D) 与 show(dyn D) 后原值仍存活无 double free",
          "pub fn p1b_drv() -> i64 {",
          "  val c: heap C = new heap C { k: 88 }",
          "  caller(c)",
          "  return c.k",
          "}",
        ].join("\n"),
        "p1b_drv",
        88,
        sanFlags,
      );
    });

    runCase("P1F_E0335-P2_no_local_erasure_vtable_typedef", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-e0335-p2-"));
      const p = resolve(COMPILER_ROOT, "tests/spec_corpus/E0335/E0335-P2.jn");
      // 1. 原文件无本地具体擦除：生成 + 编译不报 unknown type name '__jn_vt_struct_Show_t'
      const prep = prepareCheckedCoreProgram(p, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, formatCheckDiags(prep));
      const gen = generateC99Program(
        {
          files: prep.coreFiles,
          blueprintFiles: prep.blueprintFiles,
          entryBlueprintFiles: prep.entryBlueprintFiles,
          entryFile: p,
          targetPtrBytes: 8,
        },
        { entryMode: { kind: "all_fns" }, auditAlloc: true },
      );
      assert.ok(gen.cSource.includes("typedef struct __jn_vt_struct_Show_t"), "应发射无实例 dyn Trait 的虚表结构体 typedef");
      const exeExt = process.platform === "win32" ? ".exe" : "";
      buildC99Binary(gen, { outputPath: join(dir, `e0335_p2_bin${exeExt}`), cacheDir: sharedCache, sanitize: sanFlags });
      // 2. 带驱动运行对拍
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0335/E0335-P2.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  val n: gc Node = new gc Node { v: 19 }",
          "  val w: gc(weak) Node = n.weak()",
          "  val d: G<dyn Show> = new gc Node { v: 23 }",
          "  val h: gc Holder = good(w, d)",
          "  val up: (gc Node)? = h.w.upgrade()",
          "  return if up is some(x) { x.v } else { -1 }",
          "}",
        ].join("\n"),
        "p1b_drv",
        19,
        sanFlags,
      );
    });

    runCase("P1F_T20_top_level_dyn_layout_and_sizeof_lock", () => {
      const dir = mkdtempSync(join(rootTmp, "p1f-t20-lock-"));
      const f = join(dir, "sizeof_dyn.jn");
      writeFileSync(f, "trait Show { fn show(self) -> i64 }\nfn f() -> usize { return sizeof<dyn Show>() }\n", "utf8");
      const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      const codes = prep.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)));
      assert.ok(codes.includes("E0340_INVALID_TYPE_QUERY_TARGET"), "顶层 sizeof<dyn Show>() 必须继续报 E0340");
      const dynTy: TypeExpr = {
        kind: "TypeDyn",
        mode: null,
        target: { kind: "TypeName", path: ["Show"], segArgs: [[]], span: { file: f, startLine: 1, startCol: 1, endLine: 1, endCol: 1 } },
        span: { file: f, startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
      };
      const emptyQuery: TypeQueryContext = {
        targetPtrBytes: 8,
        structs: new Map(),
        enums: new Map(),
        errors: new Map(),
      };
      assert.equal(evalLayout(dynTy, emptyQuery), null, "顶层 evalLayout(TypeDyn) 必须仍返回 null");
      const reg = new LayoutRegistry({ query: emptyQuery });
      assert.throws(
        () => reg.lower(dynTy),
        (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_UNRESOLVED",
        "顶层 LayoutRegistry.lower(TypeDyn) 必须继续抛 LAYOUT_UNRESOLVED（守护 R03 §2.2 / E49）",
      );
    });

    // =========================================================================
    // 4. P1-G + 原 P1-D 归正两项（6 项 + 2c-v 摘除反例）
    // =========================================================================
    for (const [id, rel, fn] of [
      ["E0317-P4", "tests/spec_corpus/E0317/E0317-P4.jn", "f"],
      ["E0339-P4", "tests/spec_corpus/E0339/E0339-P4.jn", "good"],
      ["E0345-P100", "tests/spec_corpus/E0345/E0345-P100.jn", "main"],
      ["E0106-P27", "tests/spec_corpus/E0106/E0106-P27.jn", "good"],
      ["E0114-P25", "tests/spec_corpus/E0114/E0114-P25/case.jn", "good"],
    ] as const) {
      runCase(`P1G_${id}`, () => {
        const dir = mkdtempSync(join(rootTmp, `p1g-${id}-`));
        assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, rel), fn, sanFlags);
      });
    }

    runCase("P1G_E0211-P12_guard_single_else_no_dup_emit", () => {
      const dir = mkdtempSync(join(rootTmp, "p1g-e0211-p12-"));
      assertDualPassVoid(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0211/E0211-P12.jn"), "good", sanFlags);
    });

    // =========================================================================
    // 5. P1-I：统一 for-in 迭代源（6 项 + 反向探针 + break 消费泄漏验证）
    // =========================================================================
    runCase("P1I_E0349-P4_direct", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-p4-"));
      assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0349/E0349-P4.jn"), "good", sanFlags);
    });

    runCase("P1I_E0349-P1_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-p1-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0349/E0349-P1.jn",
        [
          'pub fn p1b_drv() -> i64 { var v: Vec<i64> = Vec.new(); v.push(10); v.push(20); return good(v, "abc") }',
        ].join("\n"),
        "p1b_drv",
        30 + (0 + 10 + 1 + 20) + 3 + (0 + 1 + 2),
        sanFlags,
      );
    });

    runCase("P1I_E0349-P6_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-p6-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0349/E0349-P6.jn",
        [
          'pub fn p1b_drv() -> i64 { var v: Vec<i64> = Vec.new(); v.push(3); v.push(4); val a: [2]i64 = [5, 6]; return good(v, a.as_slice(), a, String.from_str("xyz"), "pq") }',
        ].join("\n"),
        "p1b_drv",
        7 + 11 + 11 + 3 + 2 + 2 + 2,
        sanFlags,
      );
    });

    runCase("P1I_E0345-P13_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-p13-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0345/E0345-P13.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  var v: Vec<i64> = Vec.new(); v.push(10); v.push(20)",
          "  val bs: [2]u8 = [3, 4]",
          "  var hv_inner: Vec<i64> = Vec.new(); hv_inner.push(5); hv_inner.push(6)",
          "  val hv: heap Vec<i64> = new heap own hv_inner",
          "  return good(v, bs.as_slice(), hv)",
          "}",
        ].join("\n"),
        "p1b_drv",
        (0 + 10 + 1 + 20) + (0 + 3 + 1 + 4) + (5 + 6),
        sanFlags,
      );
    });

    runCase("P1I_E0349-P3_user_enumerate_iterate_wrapped", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-p3-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0349/E0349-P3.jn",
        "pub fn p1b_drv() -> i64 { return good(Q { n: 10 }) }",
        "p1b_drv",
        20 + 21,
        sanFlags,
      );
    });

    runCase("P1I_E0211-P7_for_own_heap_containers_and_early_break", () => {
      const dir = mkdtempSync(join(rootTmp, "p1i-e0211-p7-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0211/E0211-P7.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  var v: Vec<i64> = Vec.new(); v.push(1); v.push(2)",
          "  var hv: Vec<i64> = Vec.new(); hv.push(3); hv.push(4)",
          "  val h: heap Vec<i64> = new heap own hv",
          "  val a: [2]i64 = [5, 6]",
          "  val ha: heap [2]i64 = new heap [7, 8]",
          "  return good(own v, own h, own a, own ha)",
          "}",
        ].join("\n"),
        "p1b_drv",
        36,
        sanFlags,
      );
      // 消费式 heap 容器含 UniqueMove 元素提前 break 不泄漏不二次释放
      const fBrk = join(dir, "for_own_break.jn");
      writeFileSync(
        fBrk,
        [
          "struct Boxed { p: heap i64 }",
          "pub fn test_break() -> i64 {",
          "  var v: Vec<Boxed> = Vec.new()",
          "  v.push(Boxed { p: new heap 10 })",
          "  v.push(Boxed { p: new heap 20 })",
          "  v.push(Boxed { p: new heap 30 })",
          "  val hv: heap Vec<Boxed> = new heap own v",
          "  var sum: i64 = 0",
          "  for own x in own hv {",
          "    sum = sum + *x.p",
          "    if sum >= 10 { break }",
          "  }",
          "  val ha: heap [2]Boxed = new heap [Boxed { p: new heap 40 }, Boxed { p: new heap 50 }]",
          "  for own y in own ha {",
          "    sum = sum + *y.p",
          "    break",
          "  }",
          "  return sum",
          "}",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, fBrk, "test_break", 50, sanFlags);
      // 反向探针：真用户 iter fn 仍抛 DOMAIN_DEFERRED_TO_V0_3
      const fIter = join(dir, "user_iter.jn");
      writeFileSync(fIter, "iter fn gen() -> i64 { yield 1 }\nfn main() { for x in gen() { assert(x == 1) } }\n", "utf8");
      const prepIter = prepareCheckedCoreProgram(fIter, { targetPtrBytes: 8 });
      assert.throws(
        () => generateC99Program({ files: prepIter.coreFiles, blueprintFiles: prepIter.blueprintFiles, entryFile: fIter }),
        (err: unknown) =>
          err instanceof C99UnsupportedError &&
          (err.code === "DOMAIN_DEFERRED_TO_V0_3" || err.code === "C99_UNSUPPORTED_FN"),
        "用户自定义 iter fn 必须继续抛 DOMAIN_DEFERRED_TO_V0_3 / C99_UNSUPPORTED_FN",
      );
    });

    // =========================================================================
    // 6. P1-H：5 组小型后端收口（9 项 + 结构体空位 Vec.pop 探针）
    // =========================================================================
    runCase("P1H_E0202-P18_borrow_guard_vec_pop", () => {
      const dir = mkdtempSync(join(rootTmp, "p1h-p18-"));
      assertDualPassVoid(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0202/E0202-P18.jn"), "run", sanFlags);
    });

    runCase("P1H_E0515-P36_null_arena_slice_args", () => {
      const dir = mkdtempSync(join(rootTmp, "p1h-p36-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0515/E0515-P36.jn",
        "pub fn p1b_drv() -> i64 { return ok(null, null, null).as<i64>() }",
        "p1b_drv",
        0,
        sanFlags,
      );
    });

    runCase("P1H_E0205-P5_and_E0216-P19_deref_heap_fn", () => {
      const dir = mkdtempSync(join(rootTmp, "p1h-hfn-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0205/E0205-P5.jn",
        "pub fn p1b_drv() -> i64 { return good(true) * 10 + good(false) }",
        "p1b_drv",
        56,
        sanFlags,
      );
      assertDualPassVoid(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0216/E0216-P19.jn"), "good", sanFlags);
    });

    for (const [id, rel, fn] of [
      ["E0202-P24", "tests/spec_corpus/E0202/E0202-P24.jn", "good"],
      ["E0202-P25", "tests/spec_corpus/E0202/E0202-P25.jn", "good"],
      ["E0339-P63", "tests/spec_corpus/E0339/E0339-P63/case.jn", "good"],
    ] as const) {
      runCase(`P1H_${id}`, () => {
        const dir = mkdtempSync(join(rootTmp, `p1h-${id}-`));
        assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, rel), fn, sanFlags);
      });
    }

    runCase("P1H_E0322-P2_and_E0322-P3_arena_vec_pop", () => {
      const dir = mkdtempSync(join(rootTmp, "p1h-e0322-"));
      assertWrappedCorpusDualInt(
        dir,
        sharedCache,
        "tests/spec_corpus/E0322/E0322-P2.jn",
        [
          "pub fn p1b_drv() -> i64 {",
          "  var out: Vec<arena Node> = Vec.new()",
          "  assert(out.pop() == null)",
          "  val d: Doc = pack_after_store(mut out)",
          "  move_to_call(mut out)",
          "  val p1: arena Node = from_param(d.arena)",
          "  val _p2: arena Node = from_own_param(BumpArena.new(64))",
          "  val n: i64 = (p1.get() catch _ { Node { kind: -1 } }).kind",
          "  return out.len().as<i64>() * 10 + n",
          "}",
        ].join("\n"),
        "p1b_drv",
        23,
        sanFlags,
      );
      // E0322-P3 跨包目录编译运行
      const p3Entry = resolve(COMPILER_ROOT, "tests/spec_corpus/E0322/E0322-P3/case.jn");
      const prep3 = prepareCheckedCoreProgram(p3Entry, { targetPtrBytes: 8 });
      assert.equal(prep3.totalErrors, 0, formatCheckDiags(prep3));
      const gen3 = generateC99Program(
        { files: prep3.coreFiles, blueprintFiles: prep3.blueprintFiles, entryBlueprintFiles: prep3.entryBlueprintFiles, entryFile: p3Entry, targetPtrBytes: 8 },
        { entryMode: { kind: "all_fns" }, auditAlloc: true },
      );
      const exeExt = process.platform === "win32" ? ".exe" : "";
      buildC99Binary(gen3, { outputPath: join(dir, `e0322_p3_bin${exeExt}`), cacheDir: sharedCache, sanitize: sanFlags });
      // 覆盖全部结构体空位类型（borrow / arena / arena slice / handle / gc weak）的空 Vec.pop()
      const fPop = join(dir, "struct_niche_pops.jn");
      writeFileSync(
        fPop,
        [
          "struct S { v: i64 }",
          "pub fn test_pops() -> i64 {",
          "  var va: Vec<arena S> = Vec.new()",
          "  assert(va.pop() == null)",
          "  var vas: Vec<arena []i64> = Vec.new()",
          "  assert(vas.pop() == null)",
          "  var vh: Vec<handle(own) S> = Vec.new()",
          "  assert(vh.pop() == null)",
          "  var vw: Vec<gc(weak) S> = Vec.new()",
          "  assert(vw.pop() == null)",
          "  return 1",
          "}",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, fPop, "test_pops", 1, sanFlags);
    });

    // =========================================================================
    // 7. P2-B：测试收集器对齐 jrt（E0339-P54）与 REM-Q2 勘误（E0313-P5, E0339-P60）
    // =========================================================================
    runCase("P2B_E0339-P54_blueprint_tests_parity_and_dedup", () => {
      const dir = mkdtempSync(join(rootTmp, "p2b-p54-"));
      const p54 = resolve(COMPILER_ROOT, "tests/spec_corpus/E0339/E0339-P54/case.jn");
      const prep = prepareCheckedCoreProgram(p54, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, formatCheckDiags(prep));
      // 1. 用户决策 Q1=A（关闭 D416）：默认 runC99BlueprintTests 与 jrt 对齐仅收集入口模块自身蓝图测试（1 项全绿）
      const suiteDefault = runC99BlueprintTests(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: p54, targetPtrBytes: 8 },
        { auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
      );
      assert.equal(suiteDefault.total, 1, `Q1=A 默认应仅运行入口 1 条蓝图测试，实得 ${suiteDefault.total}: ${suiteDefault.cases.map((c) => c.name).join(", ")}`);
      assert.equal(suiteDefault.failed, 0, `蓝图测试失败：${suiteDefault.run.stdout}\n${suiteDefault.run.stderr}`);
      // 2. 显式 entryOnly=false 仍保留全依赖测试能力（动态汇总入口 + std.mem 全部蓝图测试项，防 std.mem 扩充测试时硬编码漂移）
      const seenBpTests = new Set<object>();
      for (const bp of prep.blueprintFiles) {
        for (const it of bp.items) {
          if (it.kind === "BlueprintTestBlock" || it.kind === "BlueprintAssert") seenBpTests.add(it);
        }
      }
      const expectedAllTotal = seenBpTests.size;
      assert.ok(expectedAllTotal > 1, `entryOnly=false 应含依赖 std.mem 测试（>1 条），实得 ${expectedAllTotal}`);
      const suiteAll = runC99BlueprintTests(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: p54, targetPtrBytes: 8 },
        { entryOnly: false, auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
      );
      assert.equal(suiteAll.total, expectedAllTotal, `entryOnly=false 应收集全依赖 ${expectedAllTotal} 条，实得 ${suiteAll.total}: ${suiteAll.cases.map((c) => c.name).join(", ")}`);
      assert.equal(suiteAll.failed, 0, `entryOnly=false 蓝图测试失败：${suiteAll.run.stdout}\n${suiteAll.run.stderr}`);
      // 3. 核对项 3 ①：jenny test --backend=js 与 --backend=c99 测试项数（默认均仅入口 1 条）与名称一致
      const cliJs = runJennyInProcess(["test", p54, "--backend=js"]);
      const cliC99 = runJennyInProcess(["test", p54, "--backend=c99"]);
      assert.equal(cliJs.status, 0, `jenny test --backend=js 失败：\n${cliJs.stdout}\n${cliJs.stderr}`);
      assert.equal(cliC99.status, 0, `jenny test --backend=c99 失败：\n${cliC99.stdout}\n${cliC99.stderr}`);
      const extractNames = (out: string): string[] =>
        out
          .split(/\r?\n/)
          .map((l) => l.match(/^[✓✗]\s+([^：\r\n]+)/)?.[1]?.trim() ?? l.match(/^(?:PASS|FAIL)\s+(.+)$/)?.[1]?.trim() ?? null)
          .filter((x): x is string => x !== null)
          .sort();
      const jsNames = extractNames(cliJs.stdout);
      const c99Names = extractNames(cliC99.stdout);
      assert.equal(jsNames.length, 1, `Q1=A jenny test --backend=js 默认应仅跑入口 1 条，实得 ${jsNames.length}: ${jsNames.join(", ")}`);
      assert.deepEqual(c99Names, jsNames, `jenny test --backend=c99 与 --backend=js 测试名列表不一致`);
      // 4. 核对项 3 ②：入口与依赖导入同一库时，显式 entryOnly=false 按 AST 对象身份去重，不重复执行同一测试
      const dupPkg = join(dir, "dup_pkg");
      mkdtempSync(join(dir, "tmp-"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "dup"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "shared.jni"),
        '```jenny_decl\nmodule dup.shared\npub fn one() -> i64\n  ensures result == 1\n```\n```jenny_test\ntest "shared_once" { assert(one() == 1) }\n```\n',
        "utf8",
      );
      writeFileSync(join(dir, "shared.jn"), "module dup.shared\npub fn one() -> i64 { return 1 }\n", "utf8");
      writeFileSync(
        join(dir, "mid.jni"),
        '```jenny_decl\nmodule dup.mid\nimport dup.shared\npub fn two() -> i64\n  ensures result == 2\n```\n```jenny_test\ntest "mid_once" { assert(two() == 2) }\n```\n',
        "utf8",
      );
      writeFileSync(join(dir, "mid.jn"), "module dup.mid\nimport dup.shared\npub fn two() -> i64 { return shared.one() + 1 }\n", "utf8");
      writeFileSync(
        join(dir, "dup.jni"),
        '```jenny_decl\nmodule dup\nimport dup.shared\nimport dup.mid\npub fn three() -> i64\n  ensures result == 3\n```\n```jenny_test\ntest "entry_once" { assert(three() == 3) }\n```\n',
        "utf8",
      );
      const entryFile = join(dir, "dup.jn");
      writeFileSync(entryFile, "module dup\nimport dup.shared\nimport dup.mid\npub fn three() -> i64 { return shared.one() + mid.two() }\n", "utf8");
      void dupPkg;
      const prepDup = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
      assert.equal(prepDup.totalErrors, 0, formatCheckDiags(prepDup));
      const suiteDup = runC99BlueprintTests(
        { files: prepDup.coreFiles, blueprintFiles: prepDup.blueprintFiles, entryBlueprintFiles: prepDup.entryBlueprintFiles, entryFile, targetPtrBytes: 8 },
        { entryOnly: false, auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
      );
      assert.equal(suiteDup.total, 3, `菱形重复导入（entryOnly=false）应去重为 3 条测试，实得 ${suiteDup.total}: ${suiteDup.cases.map((c) => c.name).join(", ")}`);
      assert.equal(suiteDup.failed, 0);
    });

    runCase("P2B_E0313-P5_rem_q2_1", () => {
      const dir = mkdtempSync(join(rootTmp, "p2b-p5-"));
      assertDualPassVoid(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0313/E0313-P5.jn"), "good", sanFlags);
    });

    runCase("P2B_E0339-P60_rem_q2_2_and_ext_check", () => {
      const dir = mkdtempSync(join(rootTmp, "p2b-p60-"));
      const extFile = resolve(COMPILER_ROOT, "tests/spec_corpus/E0339/E0339-P60/ext.jn");
      const extChk = runJennyInProcess(["check", extFile]);
      assert.equal(extChk.status, 0, `ext.jn 单独 jenny check 应 0 错误：\n${extChk.stdout}\n${extChk.stderr}`);
      assertDualPassAutoInt(dir, sharedCache, resolve(COMPILER_ROOT, "tests/spec_corpus/E0339/E0339-P60/case.jn"), "good", sanFlags);
    });

    runCase("P1G_and_P1I_enumerate_iterfn_and_non_fn_field_fail_closed", () => {
      const dir = mkdtempSync(join(rootTmp, "p1gi-rev-"));
      // 1. Vec / []T .enumerate() 走 iterFn 内建真值（非 "enumerate" 名字启发）且双后端一致
      const fEnum = join(dir, "enum_iter.jn");
      writeFileSync(
        fEnum,
        [
          "pub fn sum_enum() -> i64 {",
          "  var v: Vec<i64> = Vec.new()",
          "  v.push(10)",
          "  v.push(20)",
          "  v.push(30)",
          "  var acc: i64 = 0",
          "  for idx, x in v.enumerate() {",
          "    acc = acc + idx.as<i64>() * 100 + x",
          "  }",
          "  val arr: [2]i64 = [5, 7]",
          "  val sl: []i64 = arr.as_slice()",
          "  for i2, y in sl.enumerate() {",
          "    acc = acc + i2.as<i64>() * 10 + y",
          "  }",
          "  return acc",
          "}",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, fEnum, "sum_enum", 382, sanFlags);
    });

    // =========================================================================
    // Ref-1a（D424 / 退役 T22）：heap T -> dyn Trait 统一挂 ToDyn 与三端矩阵锁
    // =========================================================================
    runCase("Ref1a_D424_E0203-P4_ast_todyn_and_heap_dyn_passthrough_lock", () => {
      const collectExprs = (node: unknown, out: Expr[]): void => {
        if (node === null || node === undefined || typeof node !== "object") return;
        if (Array.isArray(node)) {
          for (const it of node) collectExprs(it, out);
          return;
        }
        const obj = node as Record<string, unknown>;
        if (typeof obj["kind"] === "string" && obj["kind"].endsWith("Expr")) {
          out.push(node as Expr);
        }
        for (const v of Object.values(obj)) collectExprs(v, out);
      };

      // 1. E0203-P4.jn：show(c) 实参必须挂 ToDyn（eraseTy = heap C, to = dyn D），take(c) 挂 ToHeapDyn
      const p4 = resolve(COMPILER_ROOT, "tests/spec_corpus/E0203/E0203-P4.jn");
      const prep4 = prepareCheckedCoreProgram(p4, { targetPtrBytes: 8 });
      assert.equal(prep4.totalErrors, 0, formatCheckDiags(prep4));
      const p4File = prep4.coreFiles.find((f) => resolve(f.span.file) === p4);
      assert.ok(p4File !== undefined, "未找到 E0203-P4 AST");
      const callerFn = p4File.items.find((d): d is FnDecl => d.kind === "FnDecl" && d.name === "caller");
      assert.ok(callerFn !== undefined && callerFn.body !== null, "未找到 caller 函数");
      const exprs4: Expr[] = [];
      collectExprs(callerFn.body, exprs4);
      const showCall = exprs4.find((e) => e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && e.callee.name === "show");
      assert.ok(showCall !== undefined && showCall.kind === "CallExpr", "未找到 show(c) 调用");
      const showArg = showCall.args[0]!.value;
      assert.ok(showArg.coerce !== undefined && showArg.coerce.length > 0, "E0203-P4 show(c) 实参 e.coerce 不得为 undefined");
      const toDynC = showArg.coerce.find((c) => c.kind === "ToDyn");
      assert.ok(toDynC !== undefined && toDynC.kind === "ToDyn", "E0203-P4 show(c) 实参必须含 ToDyn");
      assert.equal(toDynC.mut, false, "show(d: dyn D) 的 ToDyn.mut 应为 false");
      assert.equal(toDynC.to.kind, "TypeDyn", "ToDyn.to 应为 TypeDyn");
      assert.equal(toDynC.eraseTy.kind, "TypeRef", "ToDyn.eraseTy 应保留 heap C");
      if (toDynC.eraseTy.kind === "TypeRef") assert.equal(toDynC.eraseTy.ctor, "heap");
      const takeCall = exprs4.find((e) => e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && e.callee.name === "take");
      assert.ok(takeCall !== undefined && takeCall.kind === "CallExpr", "未找到 take(c) 调用");
      assert.ok(takeCall.args[0]!.value.coerce?.some((c) => c.kind === "ToHeapDyn") === true, "take(c) 实参应保持 ToHeapDyn");

      // 2. AST 细粒度锁定：mut dyn 挂 ToDyn(mut: true)、四壳叶子挂 ToDyn（壳本身无 ToDyn）、heap dyn -> dyn 直通不挂多余 ToDyn
      const dir = mkdtempSync(join(rootTmp, "ref1a-ast-"));
      const fAst = join(dir, "ast_todyn.jn");
      writeFileSync(
        fAst,
        [
          "error E { Fail }",
          "trait Tr { fn get(self) -> i64; fn inc(mut self) -> void }",
          "struct A { pub v: i64 }",
          "impl Tr for A { fn get(self) -> i64 { return self.v }; fn inc(mut self) -> void { self.v = self.v + 1 } }",
          "fn rd(d: dyn Tr) -> i64 { return d.get() }",
          "fn wr(d: mut dyn Tr) -> void { d.inc() }",
          "fn mk_res() -> (heap A) ! E { return new heap A { v: 1 } }",
          "fn check_sites(flag: bool, tag: i64, mut a1: heap A, a2: heap A, opt: (heap A)?, hd: heap dyn Tr) -> i64 {",
          "  wr(mut a1)",
          "  val _p: i64 = rd(hd)",
          "  val res: (heap A) ! E = mk_res()",
          "  val d_if: dyn Tr = if flag { a1 } else { a2 }",
          "  val d_mat: dyn Tr = match tag {",
          "    0 -> a1",
          "    _ -> a2",
          "  }",
          "  val d_coal: dyn Tr = opt ?? a2",
          "  val d_cat: dyn Tr = res catch _ { a2 }",
          "  return d_if.get() + d_mat.get() + d_coal.get() + d_cat.get() + _p",
          "}",
        ].join("\n"),
        "utf8",
      );
      const prepAst = prepareCheckedCoreProgram(fAst, { targetPtrBytes: 8 });
      assert.equal(prepAst.totalErrors, 0, formatCheckDiags(prepAst));
      const astFile = prepAst.coreFiles.find((f) => resolve(f.span.file) === resolve(fAst));
      assert.ok(astFile !== undefined);
      const fnSites = astFile.items.find((d): d is FnDecl => d.kind === "FnDecl" && d.name === "check_sites");
      assert.ok(fnSites !== undefined && fnSites.body !== null);
      const allExprs: Expr[] = [];
      collectExprs(fnSites.body, allExprs);

      // mut dyn 实参
      const wrCall = allExprs.find((e) => e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && e.callee.name === "wr");
      assert.ok(wrCall !== undefined && wrCall.kind === "CallExpr");
      const wrToDyn = wrCall.args[0]!.value.coerce?.find((c) => c.kind === "ToDyn");
      assert.ok(wrToDyn !== undefined && wrToDyn.kind === "ToDyn" && wrToDyn.mut === true, "mut heap A -> mut dyn Tr 应挂 ToDyn(mut: true)");

      // heap dyn Tr -> dyn Tr 直通不挂多余 ToDyn
      const rdCall = allExprs.find((e) => e.kind === "CallExpr" && e.callee.kind === "IdentExpr" && e.callee.name === "rd");
      assert.ok(rdCall !== undefined && rdCall.kind === "CallExpr");
      assert.equal(rdCall.args[0]!.value.coerce?.some((c) => c.kind === "ToDyn") ?? false, false, "heap dyn Tr -> dyn Tr 直通不得挂多余 ToDyn");

      // 四壳：壳自身无 ToDyn，叶子节点均挂 ToDyn
      const ifExpr = allExprs.find((e) => e.kind === "IfExpr");
      assert.ok(ifExpr !== undefined && ifExpr.kind === "IfExpr");
      assert.equal(ifExpr.coerce?.some((c) => c.kind === "ToDyn") ?? false, false, "IfExpr 壳本身不得挂 ToDyn");
      assert.ok(ifExpr.then.tail?.coerce?.some((c) => c.kind === "ToDyn") === true, "IfExpr then 叶子应挂 ToDyn");
      assert.ok(
        ifExpr.elseBranch?.kind === "Block" && ifExpr.elseBranch.tail?.coerce?.some((c) => c.kind === "ToDyn") === true,
        "IfExpr else 叶子应挂 ToDyn",
      );

      const matchExpr = allExprs.find((e) => e.kind === "MatchExpr");
      assert.ok(matchExpr !== undefined && matchExpr.kind === "MatchExpr");
      assert.equal(matchExpr.coerce?.some((c) => c.kind === "ToDyn") ?? false, false, "MatchExpr 壳本身不得挂 ToDyn");
      for (const arm of matchExpr.arms) {
        const leaf = arm.body.kind === "Block" ? arm.body.tail : arm.body;
        assert.ok(leaf?.coerce?.some((c) => c.kind === "ToDyn") === true, "MatchExpr 臂尾叶子应挂 ToDyn");
      }

      const coalExpr = allExprs.find((e) => e.kind === "BinaryExpr" && e.op === "??");
      assert.ok(coalExpr !== undefined && coalExpr.kind === "BinaryExpr");
      assert.equal(coalExpr.coerce?.some((c) => c.kind === "ToDyn") ?? false, false, "?? 壳本身不得挂 ToDyn");
      assert.ok(coalExpr.left.coerce?.some((c) => c.kind === "ToDyn") === true, "?? 左侧叶子应挂 ToDyn");
      assert.ok(coalExpr.right.coerce?.some((c) => c.kind === "ToDyn") === true, "?? 右侧叶子应挂 ToDyn");

      const catchExpr = allExprs.find((e) => e.kind === "CatchExpr");
      assert.ok(catchExpr !== undefined && catchExpr.kind === "CatchExpr");
      assert.equal(catchExpr.coerce?.some((c) => c.kind === "ToDyn") ?? false, false, "CatchExpr 壳本身不得挂 ToDyn");
      assert.ok(catchExpr.inner.coerce?.some((c) => c.kind === "ToDyn") === true, "CatchExpr 成功侧叶子应挂 ToDyn");
      const catchTail = catchExpr.body.kind === "Block" ? catchExpr.body.tail : catchExpr.body;
      assert.ok(catchTail?.coerce?.some((c) => c.kind === "ToDyn") === true, "CatchExpr 失败侧叶子应挂 ToDyn");

      // 3. 反例保护：D182（heap dyn Tr -> dyn Other 报 E0345）与 D97（heap A -> A 报 E0216）
      const fCross = join(dir, "cross_heap_dyn.jn");
      writeFileSync(
        fCross,
        [
          "trait T1 { fn a(self) -> i64 }",
          "trait T2 { fn b(self) -> i64 }",
          "fn take2(d: dyn T2) -> i64 { return d.b() }",
          "fn bad(hd: heap dyn T1) -> i64 { return take2(hd) }",
        ].join("\n"),
        "utf8",
      );
      const prepCross = prepareCheckedCoreProgram(fCross, { targetPtrBytes: 8 });
      const crossCodes = prepCross.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)));
      assert.ok(crossCodes.includes("E0345_TYPE_MISMATCH"), `heap dyn T1 -> dyn T2 应报 E0345，实得：${crossCodes.join(",")}`);

      const fUnbox = join(dir, "heap_unbox_e0216.jn");
      writeFileSync(
        fUnbox,
        [
          "struct S { pub k: i64 }",
          "fn take_s(s: S) -> i64 { return s.k }",
          "fn bad(hs: heap S) -> i64 { return take_s(hs) }",
        ].join("\n"),
        "utf8",
      );
      const prepUnbox = prepareCheckedCoreProgram(fUnbox, { targetPtrBytes: 8 });
      const unboxCodes = prepUnbox.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)));
      assert.ok(unboxCodes.includes("E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN"), `heap S -> S 应报 E0216，实得：${unboxCodes.join(",")}`);
    });

    runCase("Ref1a_D424_heap_to_dyn_dual_backend_matrix", () => {
      const dir = mkdtempSync(join(rootTmp, "ref1a-dual-"));
      const f = join(dir, "heap_to_dyn_matrix.jn");
      writeFileSync(
        f,
        [
          "error Bad { Oops }",
          "trait Counter {",
          "  fn read(self) -> i64",
          "  fn add(mut self, delta: i64) -> void",
          "}",
          "struct DropLog { pub count: i64 }",
          "fn bump_log(log: handle DropLog) -> void ! HandleError { log.get_mut()?.count += 1 }",
          "struct Tracked { pub v: i64, pub log: handle DropLog }",
          "impl Tracked {",
          "  pub fn drop(own self) -> void {",
          "    bump_log(self.log) catch _ {}",
          "  }",
          "}",
          "impl Counter for Tracked {",
          "  fn read(self) -> i64 { return self.v }",
          "  fn add(mut self, delta: i64) -> void { self.v = self.v + delta }",
          "}",
          "struct Alt { pub v: i64 }",
          "impl Counter for Alt {",
          "  fn read(self) -> i64 { return self.v * 10 }",
          "  fn add(mut self, delta: i64) -> void { self.v = self.v + delta }",
          "}",
          "struct Holder { pub d: dyn Counter }",
          "fn rd(d: dyn Counter) -> i64 { return d.read() }",
          "fn bump(d: mut dyn Counter, n: i64) -> void { d.add(n) }",
          "fn rd_via_mut_dyn(d: mut dyn Counter) -> i64 { return rd(d) }",
          "fn as_dyn(c: heap Tracked) -> dyn Counter { return c }",
          "fn mk_opt_tracked(some_flag: bool, v: i64, log: handle DropLog) -> (heap Tracked)? {",
          "  if some_flag { return new heap Tracked { v: v, log: log } }",
          "  return null",
          "}",
          "fn mk_res_tracked(ok_flag: bool, v: i64, log: handle DropLog) -> (heap Tracked) ! Bad {",
          "  if ok_flag { return new heap Tracked { v: v, log: log } }",
          "  raise Bad.Oops",
          "}",
          "fn run_core(log: handle DropLog) -> i64 {",
          "  var acc: i64 = 0",
          "  var t1: heap Tracked = new heap Tracked { v: 10, log: log }",
          "  val t2: heap Tracked = new heap Tracked { v: 20, log: log }",
          "  val a1: heap Alt = new heap Alt { v: 3 }",
          "  // 1. 自由函数借用 + mut dyn 原地修改 + mut dyn 只读降级",
          "  acc = acc + rd(t1)",
          "  bump(mut t1, 5)",
          "  acc = acc + t1.v",
          "  acc = acc + rd_via_mut_dyn(mut t1)",
          "  // 2. 结构体字段位与函数返回 dyn 位置",
          "  val h: Holder = Holder { d: t2 }",
          "  acc = acc + h.d.read()",
          "  val d_ret: dyn Counter = as_dyn(t2)",
          "  acc = acc + d_ret.read()",
          "  // 3. 控制流四壳：if（已有位置 + 右值临时）、match（双具体 heap 类型）、??、catch",
          "  val d_if1: dyn Counter = if true { t1 } else { t2 }",
          "  val d_if2: dyn Counter = if false { t1 } else { t2 }",
          "  acc = acc + d_if1.read() + d_if2.read()",
          "  acc = acc + rd(if true { new heap Tracked { v: 7, log: log } } else { new heap Tracked { v: 8, log: log } })",
          "  acc = acc + rd(if false { new heap Tracked { v: 7, log: log } } else { new heap Tracked { v: 8, log: log } })",
          "  val d_m1: dyn Counter = match 0 {",
          "    0 -> t1",
          "    _ -> a1",
          "  }",
          "  val d_m2: dyn Counter = match 1 {",
          "    0 -> t1",
          "    _ -> a1",
          "  }",
          "  acc = acc + d_m1.read() + d_m2.read()",
          "  val opt_some: (heap Tracked)? = mk_opt_tracked(true, 4, log)",
          "  val opt_none: (heap Tracked)? = mk_opt_tracked(false, 9, log)",
          "  acc = acc + rd(opt_some ?? t2)",
          "  acc = acc + rd(opt_none ?? t2)",
          "  val res_ok: (heap Tracked) ! Bad = mk_res_tracked(true, 6, log)",
          "  val res_err: (heap Tracked) ! Bad = mk_res_tracked(false, 9, log)",
          "  acc = acc + rd(res_ok catch _ { t2 })",
          "  acc = acc + rd(res_err catch _ { t2 })",
          "  // 4. heap dyn Counter -> dyn Counter 透传",
          "  val hd: heap dyn Counter = new heap Tracked { v: 11, log: log }",
          "  acc = acc + rd(hd)",
          "  // 5. 语句丢弃位控制流壳",
          "  if true { rd(t1) } else { rd(t2) }",
          "  // 6. 此时仅 2 个右值临时 if 分支内的 Tracked 已析构，其余 5 个活对象尚未析构",
          "  val mid_drops: i64 = if log.get() is ok(g) { g.count } else { -999 }",
          "  return acc * 100 + mid_drops",
          "}",
          "pub fn entry() -> i64 {",
          "  val log_own: handle(own) DropLog = new handle DropLog { count: 0 }",
          "  val log: handle DropLog = log_own.weak()",
          "  val part: i64 = run_core(log)",
          "  // run_core 退出后：t1, t2, opt_some, res_ok, hd 这 5 个 Tracked 均精确析构 1 次，总计 2 + 5 = 7 次",
          "  val total_drops: i64 = if log.get() is ok(g) { g.count } else { -999 }",
          "  return part * 100 + total_drops",
          "}",
        ].join("\n"),
        "utf8",
      );
      // acc = 10 + 15 + 15 + 20 + 20 + (15 + 20) + 7 + 8 + (15 + 30) + (4 + 20) + (6 + 20) + 11 = 236
      // mid_drops = 2 (2 个右值临时 if 臂尾), total_drops = 7 (2 + 5)
      // 返回 = (236 * 100 + 2) * 100 + 7 = 2360207
      assertDualPassInt(dir, sharedCache, f, "entry", 2360207, sanFlags);
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  const elapsedMs = Date.now() - started;
  if (!quiet) {
    console.log(`p1b_codegen_tests：${passed} / ${passed + failed} 通过（${elapsedMs}ms；sanitize=${String(sanFlags !== undefined)}）`);
  }
  return { passed, failed, total: passed + failed, elapsedMs, sanitizerUsed: sanFlags !== undefined };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const s = runC99P1bCodegenTests(false);
  if (s.failed > 0) process.exit(1);
}
