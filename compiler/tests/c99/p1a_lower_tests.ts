// ============================================================================
// tests/c99/p1a_lower_tests —— C99-P1a 中立层与 lower 单态化 / 布局闭环端到端矩阵
//
// 既可独立运行：`cd compiler && node tests/c99/p1a_lower_tests.ts`
// 亦导出 `runC99P1aLowerTests()` 接入 E49 统一回归。
//
// 约束：零模块级可变状态（E37 安全）；所有正例内置 `jenny check` 零诊断前置校验；
// 含 `jrt ↔ C99` 双后端对拍、Linux ASan+UBSan+LSan 消毒器实跑与活块审计，
// 以及决策单 Q1 选项 A（D414/T21）三条 `Holder.Item` 探针与 Ref-1b（REF-Q1=A / D413）聚合内栈 dyn 布局三端 32/64 位对拍锁。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { C99CodegenCtx } from "../../src/backend/c99/context.ts";
import {
  buildC99Binary,
  C99CodegenError,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { LowerUnsupportedError } from "../../src/backend/lower/index.ts";
import { collectMonoProgram } from "../../src/backend/lower/mono.ts";
import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import type { FnDecl, ModuleFile, TypeExpr } from "../../src/core/ast.ts";
import {
  buildConstIntIndex,
  evalBuiltinIntConst,
  evalConstIntBinary,
  evalConstIntCast,
  evalConstIntExpr,
  evalConstIntUnary,
  makeEvalConstInt,
} from "../../src/sema/const_eval.ts";
import {
  canonicalTypeParts,
  evalLayout,
  type TypeQueryContext,
} from "../../src/sema/type_id.ts";

export interface P1aLowerTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly sanitizerUsed: boolean;
}

const COMPILER_ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));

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
    readonly entryMode?: { readonly kind: "fn"; readonly fnName: string } | { readonly kind: "all_fns" };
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
      entryMode: opts.entryMode ?? { kind: "fn", fnName },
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

/** 找出入口文件中所有无参、非泛型且返回整数/bool/void 的可执行入口函数名。 */
function findZeroArgEntryFn(files: readonly ModuleFile[], entryFile: string): { readonly name: string; readonly isIntLike: boolean } | null {
  const resolvedEntry = resolve(entryFile);
  const entryAst = files.find((f) => resolve(f.span.file) === resolvedEntry) ?? files[files.length - 1];
  if (entryAst === undefined) return null;
  const fns: FnDecl[] = [];
  for (const it of entryAst.items) {
    if (it.kind === "FnDecl" && it.body !== null && it.typeParams.length === 0 && it.params.length === 0) {
      fns.push(it);
    }
  }
  const preferred = fns.find((f) => f.name === "main") ?? fns.find((f) => f.name === "ok") ?? fns.find((f) => f.name === "f") ?? fns[0];
  if (preferred === undefined) return null;
  const retTy = preferred.ret?.type;
  const isIntLike =
    retTy !== undefined &&
    retTy.kind === "TypeName" &&
    retTy.path.length === 1 &&
    ["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "bool"].includes(retTy.path[0]!) &&
    preferred.ret?.error === null;
  return { name: preferred.name, isIntLike };
}

/** 46 条目标 spec_corpus + 1 条回归锁（E0345-P16）。 */
const TARGET_CORPUS_CASES: readonly { readonly id: string; readonly relPath: string }[] = [
  // P1-A 关联类型退化为宿主 (7)
  { id: "E0114-P11", relPath: "tests/spec_corpus/E0114/E0114-P11/case.jn" },
  { id: "E0114-P12", relPath: "tests/spec_corpus/E0114/E0114-P12/case.jn" },
  { id: "E0114-P16", relPath: "tests/spec_corpus/E0114/E0114-P16/case.jn" },
  { id: "E0114-P17", relPath: "tests/spec_corpus/E0114/E0114-P17/case.jn" },
  { id: "E0114-P18", relPath: "tests/spec_corpus/E0114/E0114-P18/case.jn" },
  { id: "E0114-P23", relPath: "tests/spec_corpus/E0114/E0114-P23/case.jn" },
  { id: "E0345-P83", relPath: "tests/spec_corpus/E0345/E0345-P83.jn" },
  // P1-A storage=deferred 形参 (4)
  { id: "E0114-P19", relPath: "tests/spec_corpus/E0114/E0114-P19/case.jn" },
  { id: "E0114-P20", relPath: "tests/spec_corpus/E0114/E0114-P20/case.jn" },
  { id: "E0203-P13", relPath: "tests/spec_corpus/E0203/E0203-P13.jn" },
  { id: "E0516-P1", relPath: "tests/spec_corpus/E0516/E0516-P1.jn" },
  // P1-A 关联类型路径/枚举载荷未解析 (3)
  { id: "E0211-P14", relPath: "tests/spec_corpus/E0211/E0211-P14.jn" },
  { id: "E0211-P15", relPath: "tests/spec_corpus/E0211/E0211-P15.jn" },
  { id: "E0345-P14", relPath: "tests/spec_corpus/E0345/E0345-P14.jn" },
  // P1-A 未替换泛型字段/类型布局 (7)
  { id: "E0104-P2", relPath: "tests/spec_corpus/E0104/E0104-P2/case.jn" },
  { id: "E0345-P10", relPath: "tests/spec_corpus/E0345/E0345-P10.jn" },
  { id: "E0512-P2", relPath: "tests/spec_corpus/E0512/E0512-P2.jn" },
  { id: "E0515-P28", relPath: "tests/spec_corpus/E0515/E0515-P28.jn" },
  { id: "E0515-P39", relPath: "tests/spec_corpus/E0515/E0515-P39.jn" },
  { id: "E0515-P40", relPath: "tests/spec_corpus/E0515/E0515-P40.jn" },
  { id: "W0203-P6", relPath: "tests/spec_corpus/W0203/W0203-P6.jn" },
  // P1-A 关联类型方法调用与算符重载 (3)
  { id: "E0207-P35", relPath: "tests/spec_corpus/E0207/E0207-P35.jn" },
  { id: "E0515-P38", relPath: "tests/spec_corpus/E0515/E0515-P38.jn" },
  { id: "E0339-P44", relPath: "tests/spec_corpus/E0339/E0339-P44.jn" },
  // P1-B 常量泛型 / 关联常量 / const N 扩展 Trait (9)
  { id: "E0106-P30", relPath: "tests/spec_corpus/E0106/E0106-P30.jn" },
  { id: "E0515-P11", relPath: "tests/spec_corpus/E0515/E0515-P11.jn" },
  { id: "E0515-P13", relPath: "tests/spec_corpus/E0515/E0515-P13.jn" },
  { id: "E0515-P14", relPath: "tests/spec_corpus/E0515/E0515-P14/case.jn" },
  { id: "E0515-P15", relPath: "tests/spec_corpus/E0515/E0515-P15/case.jn" },
  { id: "E0515-P16", relPath: "tests/spec_corpus/E0515/E0515-P16/case.jn" },
  { id: "E0515-P17", relPath: "tests/spec_corpus/E0515/E0515-P17.jn" },
  { id: "E0515-P18", relPath: "tests/spec_corpus/E0515/E0515-P18.jn" },
  { id: "E0339-P61", relPath: "tests/spec_corpus/E0339/E0339-P61/case.jn" },
  // P1-C 泛型结构体字面量上下文推断与省略型参 (9)
  { id: "E0317-P2", relPath: "tests/spec_corpus/E0317/E0317-P2.jn" },
  { id: "E0339-P2", relPath: "tests/spec_corpus/E0339/E0339-P2.jn" },
  { id: "E0339-P3", relPath: "tests/spec_corpus/E0339/E0339-P3.jn" },
  { id: "E0345-P67", relPath: "tests/spec_corpus/E0345/E0345-P67.jn" },
  { id: "E0517-P1", relPath: "tests/spec_corpus/E0517/E0517-P1.jn" },
  { id: "E0518-P1", relPath: "tests/spec_corpus/E0518/E0518-P1.jn" },
  { id: "E0203-P15", relPath: "tests/spec_corpus/E0203/E0203-P15.jn" },
  { id: "E0204-P27", relPath: "tests/spec_corpus/E0204/E0204-P27/case.jn" },
  { id: "E0204-P32", relPath: "tests/spec_corpus/E0204/E0204-P32/case.jn" },
  // 切片虚表 + invariant + 字段默认值回归锁 (4)
  { id: "E0106-P3", relPath: "tests/spec_corpus/E0106/E0106-P3.jn" },
  { id: "E0106-P29", relPath: "tests/spec_corpus/E0106/E0106-P29.jn" },
  { id: "E0515-P9", relPath: "tests/spec_corpus/E0515/E0515-P9.jn" },
  { id: "E0345-P16", relPath: "tests/spec_corpus/E0345/E0345-P16.jn" },
  // DEFERRED_HOSTS 按 declKey 判定 (1)
  { id: "E0713-P3", relPath: "tests/spec_corpus/E0713/E0713-P3.jn" },
];

export function runC99P1aLowerTests(quiet = false): P1aLowerTestSummary {
  const t0 = Date.now();
  let passed = 0;
  let failed = 0;
  const tc = detectC99Toolchain();
  assert.ok(tc.cc !== null, "未检测到可用 C99 编译器（clang/gcc），无法运行 P1a 端到端测试");
  const sanFlags: readonly string[] | undefined =
    process.platform === "linux" ? ["address", "undefined"] : undefined;

  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-c99-p1a-"));
  const sharedCache = defaultC99TestCacheDir();

  function test(name: string, fn: () => void): void {
    try {
      fn();
      passed++;
    } catch (err) {
      failed++;
      if (!quiet) {
        console.error(`[FAIL] ${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  try {
    // ------------------------------------------------------------------------
    // 1. D414 根治 / T21 退役三探针：sizeof/alignof/typeid<Holder.Item>() 三端归约一致
    // ------------------------------------------------------------------------
    test("D414/T21 探针 1：sizeof<Holder.Item>()（verify / jrt / C99 三端统一归约得 1）", () => {
      const dir = mkdtempSync(join(rootTmp, "q1_sizeof_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Tr { type Item }",
          "struct Holder { a: i64, b: i64, c: i64 }",
          "impl Tr for Holder { type Item = u8 }",
          "fn f() -> usize { return sizeof<Holder.Item>() }",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, `verify 应经中立归约放行 sizeof<Holder.Item>()，实得诊断：${formatCheckDiags(prepared)}`);
      const jrt = runJrtFn(f, "f");
      assert.equal(jrt.kind, "pass", `jrt 执行失败：${jrt.kind} ${jrt.detail}`);
      assert.equal(unwrapJrtScalar(jrt.value), 1, `jrt sizeof<Holder.Item>() 应为 1（u8），实得 ${String(jrt.value)}`);

      // 验证 C99 底层：经 C99CodegenCtx 中立层关联归约上下文，Holder.Item 归约为 u8（size=1, align=1）
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "f" } },
      );
      const fnDecl = prepared.coreFiles[0]!.items.find(
        (it): it is FnDecl => it.kind === "FnDecl" && it.name === "f",
      );
      assert.ok(fnDecl !== undefined && fnDecl.body !== null);
      const retStmt = fnDecl.body.stmts[0];
      assert.ok(retStmt !== undefined && retStmt.kind === "ReturnStmt" && retStmt.value !== null && retStmt.value.kind === "TypeQueryExpr");
      const targetTy = retStmt.value.targetType;
      const layout = ctx.lowerLayout(targetTy);
      assert.equal(layout.logicalSize, 1, `C99 底层归约 Holder.Item 后 sizeof 应为 1（u8），实得 ${layout.logicalSize}`);
      assert.equal(layout.align, 1, `C99 底层归约 Holder.Item 后 alignof 应为 1（u8），实得 ${layout.align}`);
    });

    test("D414/T21 探针 2：alignof<Holder.Item>()（verify / jrt / C99 三端统一归约得 1）", () => {
      const dir = mkdtempSync(join(rootTmp, "q1_alignof_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Tr { type Item }",
          "struct Holder { a: i64, b: i64, c: i64 }",
          "impl Tr for Holder { type Item = u8 }",
          "fn f() -> usize { return alignof<Holder.Item>() }",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, `verify 应经中立归约放行 alignof<Holder.Item>()，实得诊断：${formatCheckDiags(prepared)}`);
      const jrt = runJrtFn(f, "f");
      assert.equal(jrt.kind, "pass", `jrt 执行失败：${jrt.kind} ${jrt.detail}`);
      assert.equal(unwrapJrtScalar(jrt.value), 1, `jrt alignof<Holder.Item>() 应为 1（u8），实得 ${String(jrt.value)}`);
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "f" } },
      );
      const fnDecl = prepared.coreFiles[0]!.items.find(
        (it): it is FnDecl => it.kind === "FnDecl" && it.name === "f",
      );
      assert.ok(fnDecl !== undefined && fnDecl.body !== null);
      const retStmt = fnDecl.body.stmts[0];
      assert.ok(retStmt !== undefined && retStmt.kind === "ReturnStmt" && retStmt.value !== null && retStmt.value.kind === "TypeQueryExpr");
      const layout = ctx.lowerLayout(retStmt.value.targetType);
      assert.equal(layout.align, 1, `C99 底层归约 Holder.Item 后 alignof 应为 1（u8），实得 ${layout.align}`);
    });

    test("D414/T21 探针 3：typeid<Holder.Item>()（verify / jrt / C99 三端统一归约并与 u8 一致）", () => {
      const dir = mkdtempSync(join(rootTmp, "q1_typeid_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Tr { type Item }",
          "struct Holder { a: i64, b: i64, c: i64 }",
          "impl Tr for Holder { type Item = u8 }",
          "fn f() -> i64 { return if typeid<Holder.Item>() == typeid<u8>() { 1 } else { 0 } }",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, `verify 应经中立归约放行 typeid<Holder.Item>()，实得诊断：${formatCheckDiags(prepared)}`);
      const jrt = runJrtFn(f, "f");
      assert.equal(jrt.kind, "pass", `jrt 执行失败：${jrt.kind} ${jrt.detail}`);
      assert.equal(unwrapJrtScalar(jrt.value), 1, `jrt typeid<Holder.Item>() 应等于 typeid<u8>()，实得 ${String(jrt.value)}`);
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "f" } },
      );
      const fnDecl = prepared.coreFiles[0]!.items.find(
        (it): it is FnDecl => it.kind === "FnDecl" && it.name === "f",
      );
      assert.ok(fnDecl !== undefined && fnDecl.body !== null);
      const retStmt = fnDecl.body.stmts[0];
      assert.ok(retStmt !== undefined && retStmt.kind === "ReturnStmt" && retStmt.value !== null && retStmt.value.kind === "IfExpr");
      assert.ok(retStmt.value.cond.kind === "BinaryExpr" && retStmt.value.cond.left.kind === "TypeQueryExpr");
      const targetTy = retStmt.value.cond.left.targetType;
      const u8Ty: TypeExpr = { kind: "TypeName", path: ["u8"], segArgs: [[]], span: targetTy.span };
      const layoutProj = ctx.lowerLayout(targetTy);
      const layoutU8 = ctx.lowerLayout(u8Ty);
      assert.equal(layoutProj.key, layoutU8.key, "C99 底层归约 Holder.Item 后规范键应与 u8 一致");
    });

    // ------------------------------------------------------------------------
    // 2. P1-A：多跳具体关联类型投影、双 trait 消歧、字段/载荷、方法与算符、失败关闭
    // ------------------------------------------------------------------------
    test("P1-A 1/2/3 跳投影 + Self.Item + 双 trait 消歧 + 字段/载荷 + 方法与 @operator(+)", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_multihop_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait A1 { type Item }",
          "trait A2 { type Item }",
          "trait Step3 { fn val3(self) -> i64 }",
          "trait Step2 { type N3: Step3 }",
          "trait Step1 { type N2: Step2 }",
          "trait Addable { @operator(\"+\") fn add(self, o: Self) -> Self }",
          "trait HasAdd { type Item: Addable }",
          "",
          "struct Leaf { x: i64 }",
          "impl Step3 for Leaf { fn val3(self) -> i64 { return self.x } }",
          "struct Mid {}",
          "impl Step2 for Mid { type N3 = Leaf }",
          "struct Root {}",
          "impl Step1 for Root { type N2 = Mid }",
          "",
          "struct Num { v: i64 }",
          "impl Addable for Num { @operator(\"+\") fn add(self, o: Num) -> Num { return Num { v: self.v + o.v } } }",
          "struct Box1 {}",
          "impl A1 for Box1 { type Item = i64 }",
          "impl A2 for Box1 { type Item = u8 }",
          "impl HasAdd for Box1 { type Item = Num }",
          "",
          "struct Wrap<T: A1> { x: T.Item }",
          "enum Choice<T: A2> { Some(T.Item), None }",
          "",
          "fn take_a1<T: A1>(x: T.Item) -> T.Item { return x }",
          "fn take_a2<T: A2>(x: T.Item) -> T.Item { return x }",
          "fn hop3<T: Step1>(x: T.N2.N3) -> i64 { return x.val3() }",
          "fn sum_item<T: HasAdd>(a: T.Item, b: T.Item) -> T.Item { return a + b }",
          "",
          "fn ok() -> i64 {",
          "  val w: Wrap<Box1> = Wrap { x: take_a1<Box1>(10) }",
          "  val c: Choice<Box1> = Choice.Some(take_a2<Box1>(5.as<u8>()))",
          "  val cVal: i64 = match c {",
          "    Choice.Some(b) -> b.as<i64>()",
          "    Choice.None -> 0",
          "  }",
          "  val h: i64 = hop3<Root>(Leaf { x: 20 })",
          "  val s: Num = sum_item<Box1>(Num { v: 3 }, Num { v: 4 })",
          "  return w.x + cVal + h + s.v",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 42, sanFlags);
    });

    test("P1-A 失败关闭（FC-1）：无匹配 impl 或双 trait 缺 projTrait 歧义必显式抛错，绝不退化宿主", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_fc1_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait T1 { type Item }",
          "trait T2 { type Item }",
          "struct H { a: i64, b: i64 }",
          "impl T1 for H { type Item = i64 }",
          "impl T2 for H { type Item = u8 }",
          "fn main() -> i64 { return 0 }",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "ok" } },
      );
      const sp = prepared.coreFiles[0]!.span;
      // 歧义具体投影：H.Item 无 projTrait，有 T1 与 T2 两份不同绑定
      const ambigProj: TypeExpr = {
        kind: "TypeName",
        path: ["H", "Item"],
        segArgs: [[], []],
        declKey: "<main>:H",
        declSegs: 1,
        span: sp,
      };
      assert.throws(
        () => ctx.lowerLayout(ambigProj),
        (err: unknown) =>
          err instanceof LowerUnsupportedError ||
          err instanceof C99CodegenError ||
          (err instanceof Error && /ASSOC_PROJ_UNRESOLVED|LAYOUT_UNRESOLVED/.test(err.message)),
        "歧义具体投影 H.Item 必须失败关闭抛错，绝不能退化为宿主 H",
      );
      // 不存在的关联类型 H.Missing
      const missingProj: TypeExpr = {
        kind: "TypeName",
        path: ["H", "Missing"],
        segArgs: [[], []],
        declKey: "<main>:H",
        declSegs: 1,
        span: sp,
      };
      assert.throws(
        () => ctx.lowerLayout(missingProj),
        (err: unknown) =>
          err instanceof LowerUnsupportedError ||
          err instanceof C99CodegenError ||
          (err instanceof Error && /ASSOC_PROJ_UNRESOLVED|LAYOUT_UNRESOLVED/.test(err.message)),
        "无匹配 impl 的具体投影 H.Missing 必须失败关闭抛错，绝不能退化为宿主 H",
      );
    });

    // ------------------------------------------------------------------------
    // 3. P1-B：常量泛型、关联常量、内建常量、const N 扩展 Trait、设计卡 R2 越界失败关闭
    // ------------------------------------------------------------------------
    test("P1-B 顶层 const + 关联常量链 + 内建常量 + 形参转发 + 遮蔽 + [N]T const N 扩展 Trait", () => {
      const dir = mkdtempSync(join(rootTmp, "p1b_const_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "const CAP: isize = 3",
          "const SHIFT_N: isize = 1 << 2",
          "struct S {}",
          "impl S {",
          "  pub const A: isize = 2",
          "  pub const B: isize = S.A + 1",
          "}",
          "trait ArrayExt<T> { fn has_item(self, x: T) -> bool }",
          "impl<T: Eq, const N: isize> ArrayExt<T> for [N]T {",
          "  fn has_item(self, x: T) -> bool {",
          "    var i: isize = 0",
          "    while i < N {",
          "      if self[i] == x { return true }",
          "      i = i + 1",
          "    }",
          "    return false",
          "  }",
          "}",
          "fn arr_sum<const N: isize>(a: [N]i64) -> i64 {",
          "  var i: isize = 0",
          "  var s: i64 = 0",
          "  while i < N { s = s + a[i]; i = i + 1 }",
          "  return s",
          "}",
          "fn fwd<const M: isize>(a: [M]i64) -> i64 { return arr_sum<M>(a) }",
          "fn id_shadow<CAP>(x: CAP) -> CAP { return x }",
          "fn ok() -> i64 {",
          "  val a: [CAP]i64 = [10, 20, 30]",
          "  val b: [SHIFT_N]i64 = [1, 2, 3, 4]",
          "  val c: [S.B]i64 = [5, 6, 7]",
          "  val hit: i64 = if a.has_item(20) { 1 } else { 0 }",
          "  val sh: i64 = id_shadow<i64>(9)",
          "  return fwd<CAP>(a) + arr_sum<SHIFT_N>(b) + arr_sum<S.B>(c) + hit + sh",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 60 + 10 + 18 + 1 + 9, sanFlags);
    });

    test("P1-B 失败关闭（FC-5）：带类型常量溢出 / 除零 / 非法移位必须返回 null 并失败关闭", () => {
      const dir = mkdtempSync(join(rootTmp, "p1b_fc5_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "const OK_I8: i8 = 120",
          "fn main() -> i64 { return 0 }",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "ok" } },
      );
      const sp = prepared.coreFiles[0]!.span;
      // 除零 [1 / 0]i64 必须失败关闭
      const divZeroArr: TypeExpr = {
        kind: "TypeArray",
        len: "1 / 0",
        lenExpr: {
          kind: "BinaryExpr",
          op: "/",
          left: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp },
          right: { kind: "LiteralExpr", litKind: "int", value: "0", span: sp },
          span: sp,
        },
        elem: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
        span: sp,
      };
      assert.throws(
        () => ctx.lowerLayout(divZeroArr),
        (err: unknown) => err instanceof LowerUnsupportedError,
        "除零数组长度 [1 / 0]i64 必须失败关闭",
      );
      // 负移位 [1 << -1]i64 必须失败关闭
      const negShiftArr: TypeExpr = {
        kind: "TypeArray",
        len: "1 << -1",
        lenExpr: {
          kind: "BinaryExpr",
          op: "<<",
          left: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp },
          right: {
            kind: "UnaryExpr",
            op: "-",
            operand: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp },
            span: sp,
          },
          span: sp,
        },
        elem: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
        span: sp,
      };
      assert.throws(
        () => ctx.lowerLayout(negShiftArr),
        (err: unknown) => err instanceof LowerUnsupportedError,
        "负移位数组长度 [1 << -1]i64 必须失败关闭",
      );
      // 未知常量标识符 [NO_SUCH_CONST]i64 必须失败关闭
      const unknownConstArr: TypeExpr = {
        kind: "TypeArray",
        len: "NO_SUCH_CONST",
        lenExpr: { kind: "IdentExpr", name: "NO_SUCH_CONST", span: sp },
        elem: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
        span: sp,
      };
      assert.throws(
        () => ctx.lowerLayout(unknownConstArr),
        (err: unknown) => err instanceof LowerUnsupportedError,
        "未知常量标识符数组长度必须失败关闭",
      );
      // 直测中立层 makeEvalConstInt 与 verify/ctfe.ts 整型子集对齐（带类型溢出、MIN/-1、移位越界、32/64位 isize.BITS）
      const ovFile: ModuleFile = {
        kind: "ModuleFile",
        module: null,
        items: [
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "BAD_I8_OV",
            type: { kind: "TypeName", path: ["i8"], segArgs: [[]], span: sp },
            value: {
              kind: "BinaryExpr",
              op: "+",
              left: { kind: "LiteralExpr", litKind: "int", value: "120", span: sp },
              right: { kind: "LiteralExpr", litKind: "int", value: "20", span: sp },
              span: sp,
            },
            span: sp,
          },
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "BAD_I8_MIN_DIV",
            type: { kind: "TypeName", path: ["i8"], segArgs: [[]], span: sp },
            value: {
              kind: "BinaryExpr",
              op: "/",
              left: { kind: "FieldExpr", target: { kind: "IdentExpr", name: "i8", span: sp }, name: "MIN", span: sp },
              right: { kind: "UnaryExpr", op: "-", operand: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp }, span: sp },
              span: sp,
            },
            span: sp,
          },
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "BAD_I8_MIN_MOD",
            type: { kind: "TypeName", path: ["i8"], segArgs: [[]], span: sp },
            value: {
              kind: "BinaryExpr",
              op: "%",
              left: { kind: "FieldExpr", target: { kind: "IdentExpr", name: "i8", span: sp }, name: "MIN", span: sp },
              right: { kind: "UnaryExpr", op: "-", operand: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp }, span: sp },
              span: sp,
            },
            span: sp,
          },
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "BAD_SHIFT_64",
            type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
            value: {
              kind: "BinaryExpr",
              op: "<<",
              left: { kind: "LiteralExpr", litKind: "int", value: "1", span: sp },
              right: { kind: "LiteralExpr", litKind: "int", value: "64", span: sp },
              span: sp,
            },
            span: sp,
          },
        ],
        span: sp,
      };
      const ciIdx = buildConstIntIndex([ovFile]);
      const mkEval = (pb: 4 | 8) => {
        const q: TypeQueryContext = { targetPtrBytes: pb, structs: new Map(), enums: new Map(), errors: new Map() };
        return makeEvalConstInt(
          ciIdx,
          (tq) => {
            if (tq.op !== "sizeof" && tq.op !== "alignof") return null;
            const l = evalLayout(tq.targetType, q);
            return l !== null ? { kind: "int", v: BigInt(tq.op === "sizeof" ? l.size : l.align), ty: "usize" } : null;
          },
          () => pb,
        );
      };
      const eval64 = mkEval(8);
      const eval32 = mkEval(4);
      assert.equal(eval64({ kind: "IdentExpr", name: "BAD_I8_OV", span: sp }), null, "i8 常量 120+20 溢出必须返回 null");
      assert.equal(eval64({ kind: "IdentExpr", name: "BAD_I8_MIN_DIV", span: sp }), null, "i8.MIN / -1 溢出必须返回 null");
      assert.equal(eval64({ kind: "IdentExpr", name: "BAD_I8_MIN_MOD", span: sp }), null, "i8.MIN % -1 溢出必须返回 null");
      assert.equal(eval64({ kind: "IdentExpr", name: "BAD_SHIFT_64", span: sp }), null, "i64 移位量 64 越界必须返回 null");
      assert.equal(eval64({ kind: "FieldExpr", target: { kind: "IdentExpr", name: "i8", span: sp }, name: "MAX", span: sp }), 127);
      assert.equal(eval64({ kind: "FieldExpr", target: { kind: "IdentExpr", name: "isize", span: sp }, name: "BITS", span: sp }), 64);
      assert.equal(eval32({ kind: "FieldExpr", target: { kind: "IdentExpr", name: "isize", span: sp }, name: "BITS", span: sp }), 32);
    });

    test("Ref-1d（D412）：中立层 sema/const_eval.ts 32/64 位边界、位宽截断、歧义裸名失败关闭与防环", () => {
      const sp = { file: "synthetic.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
      // 1. 32/64 位 isize / usize 边界与移位
      assert.equal(evalBuiltinIntConst("isize", "MAX", 4)?.v, 2147483647n);
      assert.equal(evalBuiltinIntConst("isize", "MIN", 4)?.v, -2147483648n);
      assert.equal(evalBuiltinIntConst("usize", "MAX", 4)?.v, 4294967295n);
      assert.equal(evalBuiltinIntConst("isize", "BITS", 4)?.v, 32n);
      assert.equal(evalBuiltinIntConst("isize", "BITS", 8)?.v, 64n);
      assert.equal(evalBuiltinIntConst("f32", "BITS", 8)?.v, 32n);
      assert.equal(evalBuiltinIntConst("f64", "BITS", 8)?.v, 64n);
      assert.equal(evalBuiltinIntConst("char", "BITS", 8)?.v, 32n);
      assert.equal(evalBuiltinIntConst("f32", "MIN", 8), null, "浮点常量 f32.MIN 不可误算为整型");

      const oneIsize = { kind: "int", v: 1n, ty: "isize" } as const;
      const sh32 = { kind: "int", v: 32n, ty: null } as const;
      const sh64 = { kind: "int", v: 64n, ty: null } as const;
      const s32Fail = evalConstIntBinary("<<", oneIsize, sh32, "isize", sp, 4);
      assert.equal(s32Fail.kind, "err");
      if (s32Fail.kind === "err") assert.equal(s32Fail.errKind, "shift_out_of_range");
      const s64Ok = evalConstIntBinary("<<", oneIsize, sh32, "isize", sp, 8);
      assert.equal(s64Ok.kind, "int");
      if (s64Ok.kind === "int") assert.equal(s64Ok.v, 1n << 32n);
      const s64Fail = evalConstIntBinary("<<", oneIsize, sh64, "isize", sp, 8);
      assert.equal(s64Fail.kind, "err");

      // 32 位 isize.MAX + 1 溢出 & isize.MIN % -1 溢出
      const ov32 = evalConstIntBinary("+", { kind: "int", v: 2147483647n, ty: "isize" }, oneIsize, "isize", sp, 4);
      assert.equal(ov32.kind, "err");
      if (ov32.kind === "err") assert.equal(ov32.errKind, "overflow");
      const modMin32 = evalConstIntBinary("%", { kind: "int", v: -2147483648n, ty: "isize" }, { kind: "int", v: -1n, ty: null }, "isize", sp, 4);
      assert.equal(modMin32.kind, "err");
      if (modMin32.kind === "err") assert.equal(modMin32.errKind, "mod_min_neg1");

      // ~0 位宽截断与 .as<u8>() 截断
      const invU8 = evalConstIntUnary("~", { kind: "int", v: 0n, ty: "u8" }, "u8", sp, 8);
      assert.equal(invU8.kind, "int");
      if (invU8.kind === "int") assert.equal(invU8.v, 255n);
      const invI8 = evalConstIntUnary("~", { kind: "int", v: 0n, ty: "i8" }, "i8", sp, 8);
      assert.equal(invI8.kind, "int");
      if (invI8.kind === "int") assert.equal(invI8.v, -1n);
      assert.equal(evalConstIntCast(256n, "u8", 8).v, 0n);
      assert.equal(evalConstIntCast(255n, "i8", 8).v, -1n);

      // 2. 多模块同名 const K 歧义裸名失败关闭 + StructDecl 成员 const + 循环依赖检测
      const modA: ModuleFile = {
        kind: "ModuleFile",
        module: { kind: "ModuleDecl", path: ["case", "a"], span: sp },
        items: [
          {
            kind: "ConstDecl",
            attrs: [],
            vis: "pub",
            name: "K",
            type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
            value: { kind: "LiteralExpr", litKind: "int", value: "3", span: sp },
            span: sp,
          },
          {
            kind: "StructDecl",
            attrs: [],
            vis: "pub",
            name: "Boxed",
            typeParams: [],
            members: [
              {
                kind: "ConstDecl",
                attrs: [],
                vis: "pub",
                name: "N",
                type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
                value: { kind: "LiteralExpr", litKind: "int", value: "4", span: sp },
                span: sp,
              },
            ],
            span: sp,
          },
        ],
        span: sp,
      };
      const modRoot: ModuleFile = {
        kind: "ModuleFile",
        module: { kind: "ModuleDecl", path: ["case"], span: sp },
        items: [
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "K",
            type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
            value: { kind: "LiteralExpr", litKind: "int", value: "5", span: sp },
            span: sp,
          },
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "CYC_A",
            type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
            value: { kind: "IdentExpr", name: "CYC_B", declKey: "case:CYC_B", span: sp },
            span: sp,
          },
          {
            kind: "ConstDecl",
            attrs: [],
            vis: null,
            name: "CYC_B",
            type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp },
            value: { kind: "IdentExpr", name: "CYC_A", declKey: "case:CYC_A", span: sp },
            span: sp,
          },
        ],
        span: sp,
      };
      const idx = buildConstIntIndex([modRoot, modA]);
      const ev = makeEvalConstInt(idx, () => null, () => 8);
      assert.equal(ev({ kind: "IdentExpr", name: "K", declKey: "case.a:K", span: sp }), 3);
      assert.equal(ev({ kind: "IdentExpr", name: "K", declKey: "case:K", span: sp }), 5);
      assert.equal(ev({ kind: "IdentExpr", name: "K", span: sp }), null, "多模块同名 const K 缺 declKey 时必须失败关闭，绝不静默串台");
      assert.equal(ev({ kind: "IdentExpr", name: "K", declKey: "case.missing:K", span: sp }), null, "已带 declKey 缺失时绝不回退裸名");
      assert.equal(
        ev({ kind: "FieldExpr", target: { kind: "IdentExpr", name: "Boxed", declKey: "case.a:Boxed", span: sp }, name: "N", span: sp }),
        4,
        "StructDecl 成员 const 必须入索引",
      );
      const cycRes = evalConstIntExpr(
        { kind: "IdentExpr", name: "CYC_A", declKey: "case:CYC_A", span: sp },
        {
          targetPtrBytes: 8,
          lookupTopConst: (dk) => {
            if (dk === undefined) return null;
            const d = idx.topConstsByKey.get(dk);
            return d !== undefined ? { cycleKey: `const:${dk}`, decl: d } : null;
          },
        },
        null,
      );
      assert.equal(cycRes.kind, "err");
      if (cycRes.kind === "err") assert.equal(cycRes.errKind, "cycle");
    });

    test("Ref-1d（D419）：同包多模块同名顶层 const K、跨模块限定 a.K、关联常量与三端（check/jrt/C99）一致执行", () => {
      const dir = mkdtempSync(join(rootTmp, "ref1d_d419_"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "case"\n', "utf8");
      writeFileSync(
        join(dir, "b.jni"),
        [
          "```jenny_decl",
          "module case.b",
          "pub struct Base { pub v: i64 }",
          "impl Base {",
          "  pub const STEP: i64 = 4",
          "}",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "a.jni"),
        [
          "```jenny_decl",
          "module case.a",
          "import case.b",
          "pub const K: i64 = 3",
          "pub struct Lim { pub x: i64 }",
          "impl Lim {",
          "  pub const A: i64 = K * 2",
          "  pub const C: i64 = b.Base.STEP + K",
          "}",
          "pub struct Boxed {",
          "  pub const N: i64 = K + 1",
          "  pub v: i64",
          "}",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        [
          "module case",
          "import case.a",
          "import case.a.{Lim, Boxed}",
          "const K: i64 = 5",
          "struct Gn<const N: i64> { d: [N]u8 }",
          "struct Lim2 { x: i64 }",
          "impl Lim2 {",
          "  const A: i64 = K + 2",
          "  const B: i64 = a.K + K",
          "}",
          "fn main() -> i64 {",
          "  val arr_k: [K]u8 = [K]u8 { fill: 0 }",
          "  val arr_ak: [a.K]u8 = [a.K]u8 { fill: 0 }",
          "  val s1: usize = sizeof<Gn<Lim.A>>()",
          "  val s2: usize = sizeof<Gn<Lim.C>>()",
          "  val s3: usize = sizeof<Gn<Lim2.A>>()",
          "  val s4: usize = sizeof<Gn<Lim2.B>>()",
          "  val s5: usize = sizeof<Gn<Boxed.N>>()",
          "  val tid_ok: i64 = if typeid<Gn<Lim.A>>() == typeid<Gn<6>>() && typeid<Gn<Lim2.B>>() == typeid<Gn<8>>() { 1 } else { 0 }",
          "  return K + a.K + Lim.A + Lim.C + Lim2.A + Lim2.B + Boxed.N + arr_k.len().as<i64>() + arr_ak.len().as<i64>() + s1.as<i64>() + s2.as<i64>() + s3.as<i64>() + s4.as<i64>() + s5.as<i64>() + tid_ok",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 5 + 3 + 6 + 7 + 7 + 8 + 4 + 5 + 3 + 6 + 7 + 7 + 8 + 4 + 1 = 81
      assertDualPassInt(dir, sharedCache, entry, "main", 81, sanFlags);
    });

    // ------------------------------------------------------------------------
    // 4. P1-C：泛型结构体/单元枚举构造上下文推断矩阵（含控制流壳正交）
    // ------------------------------------------------------------------------
    test("P1-C 泛型结构体上下文推断正交矩阵（val/var/return/if/match/catch/实参/嵌套/省略/单元枚举）", () => {
      const dir = mkdtempSync(join(rootTmp, "p1c_infer_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct W<T> { v: T }",
          "struct Pr<A, B> { a: A, b: B }",
          "enum Gt<T> { V(T), N }",
          "error E { Bad }",
          "fn take_w32(x: W<i32>) -> i32 { return x.v }",
          "fn ret_w8(flag: bool) -> W<u8> ! E {",
          "  if !flag { raise E.Bad }",
          "  return W { v: 7 }",
          "}",
          "fn ok() -> i64 {",
          "  val a: W<i32> = W { v: 1 }",
          "  var b: W<u8> = W { v: 2 }",
          "  b = W { v: 3 }",
          "  val p: Pr<i32, u8> = Pr { a: 4, b: 5 }",
          "  val nested: W<W<u8>> = W { v: W { v: 6 } }",
          "  val arrw: W<[2]u8> = W { v: [1, 2] }",
          "  val from_if: W<i32> = if true { W { v: 8 } } else { W { v: 9 } }",
          "  val from_match: W<i32> = match 1 {",
          "    1 -> W { v: 10 }",
          "    _ -> W { v: 0 }",
          "  }",
          "  val from_catch: W<u8> = ret_w8(false) catch e { W { v: 11 } }",
          "  val from_arg: i32 = take_w32(W { v: 12 })",
          "  val en: Gt<i64> = Gt.N",
          "  val en_v: i64 = match en {",
          "    Gt.V(x) -> x",
          "    Gt.N -> 13",
          "  }",
          "  return a.v.as<i64>() + b.v.as<i64>() + p.a.as<i64>() + p.b.as<i64>() + nested.v.v.as<i64>() + arrw.v[0].as<i64>() + arrw.v[1].as<i64>() + from_if.v.as<i64>() + from_match.v.as<i64>() + from_catch.v.as<i64>() + from_arg.as<i64>() + en_v",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 1 + 3 + 4 + 5 + 6 + 1 + 2 + 8 + 10 + 11 + 12 + 13, sanFlags);
    });

    test("P1-C + invariant 锁定 lower/mono.ts#refineExpectedNominal（M3b 探针：W<T: i32 | u8> 构造对拍）", () => {
      const dir = mkdtempSync(join(rootTmp, "p1c_mono_refine_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Tr { fn t(self) -> bool }",
          "impl Tr for i32 { fn t(self) -> bool { return self > 0 } }",
          "impl Tr for u8 { fn t(self) -> bool { return self > 0 } }",
          "fn need<U: Tr>(u: U) -> bool { return u.t() }",
          "struct W<T: i32 | u8> {",
          "  v: T",
          "  invariant need(self.v)",
          "}",
          "fn ok() -> i64 {",
          "  val a: W<i32> = W { v: 1 }",
          "  val b: W<u8> = W { v: 2 }",
          "  return a.v.as<i64>() + b.v.as<i64>()",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 3, sanFlags);
    });

    // ------------------------------------------------------------------------
    // 5. 切片双 impl 不碰撞（含 M7 杀伤探针）、invariant、字段默认值、DEFERRED_HOSTS
    // ------------------------------------------------------------------------
    test("切片双 impl（[]i64 与 mut []i64 共存）虚表不碰撞 + vtableMap 键核验（M7 探针）", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_slice_vtable_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Tag { fn tag(self) -> i64 }",
          "impl Tag for []i64 { fn tag(self) -> i64 { return 100 + self[0] } }",
          "impl Tag for mut []i64 { fn tag(self) -> i64 { return 200 + self[0] } }",
          "fn ok() -> i64 {",
          "  var v: Vec<i64> = Vec.new()",
          "  v.push(7)",
          "  var sum: i64 = 0",
          "  if true {",
          "    val ro: []i64 = v.as_slice()",
          "    val d1: dyn Tag = ro",
          "    sum = sum + d1.tag()",
          "  }",
          "  if true {",
          "    val rw: mut []i64 = v.as_mut_slice()",
          "    val d2: dyn Tag = rw",
          "    sum = sum + d2.tag()",
          "  }",
          "  return sum",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 直查 mono.vtables 中两条虚表键互不碰撞且格式为 `${cKey}=>${traitKey}`
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "ok" } },
      );
      const tagVtables = ctx.mono.vtables.filter((vt) => vt.traitKey.endsWith("Tag"));
      assert.equal(tagVtables.length, 2, `同程序 []i64 与 mut []i64 应产生 2 张独立虚表，实得 ${tagVtables.length}`);
      const keys = new Set(tagVtables.map((vt) => `${vt.concreteTypeKey}=>${vt.traitKey}`));
      assert.equal(keys.size, 2, "[]i64 与 mut []i64 的虚表键必须互异");
      assertDualPassInt(dir, sharedCache, f, "ok", 107 + 207, sanFlags);
    });

    test("Ref-1b（REF-Q1=A / D413 关闭、T20 退役）：聚合内栈 dyn 32/64 位布局统一、顶层裸 dyn 仍拒绝、Pair/Hb/Ed 双后端对拍", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_ref1b_dyn_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "trait Show { fn show(self) -> i64 }",
          "struct Num { v: i64 }",
          "impl Show for Num { fn show(self) -> i64 { return self.v } }",
          "struct Pair { d: dyn Show }",
          "struct Hb { d: dyn Show, k: i64 }",
          "enum Ed { A(dyn Show), B }",
          "fn ok() -> i64 {",
          "  val n: Num = Num { v: 15 }",
          "  val p: Pair = Pair { d: n }",
          "  val h: Hb = Hb { d: n, k: 27 }",
          "  val e: Ed = Ed.A(n)",
          "  val ev: i64 = match e {",
          "    Ed.A(x) -> x.show()",
          "    Ed.B -> 0",
          "  }",
          "  return p.d.show() + h.d.show() + h.k + ev",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const sp = prepared.coreFiles[0]!.span;
      // 断言 1：无需任何开关，evalLayout(Pair) 在 64 位为 16/8、32 位为 8/4
      const structMap = new Map<string, Extract<ModuleFile["items"][number], { kind: "StructDecl" }>>();
      for (const it of prepared.coreFiles[0]!.items) {
        if (it.kind === "StructDecl") structMap.set(it.name, it);
      }
      const ctx64: TypeQueryContext = {
        targetPtrBytes: 8,
        structs: structMap,
        enums: new Map(),
        errors: new Map(),
        resolveType: (t) => t,
      };
      const ctx32: TypeQueryContext = {
        targetPtrBytes: 4,
        structs: structMap,
        enums: new Map(),
        errors: new Map(),
        resolveType: (t) => t,
      };
      const pairTy: TypeExpr = { kind: "TypeName", path: ["Pair"], segArgs: [[]], declKey: "<main>:Pair", declSegs: 1, span: sp };
      assert.deepEqual(evalLayout(pairTy, ctx64), { size: 16, align: 8 }, "REF-Q1=A：64 位 evalLayout(Pair) 应为 16/8");
      assert.deepEqual(evalLayout(pairTy, ctx32), { size: 8, align: 4 }, "REF-Q1=A：32 位 evalLayout(Pair) 应为 8/4");
      // 断言 2：顶层裸 TypeDyn / mut TypeDyn 经 evalLayout 返回 null、经 LayoutRegistry.lower 仍抛 LAYOUT_UNRESOLVED
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "ok" } },
      );
      const bareDyn: TypeExpr = {
        kind: "TypeDyn",
        mode: null,
        target: { kind: "TypeName", path: ["Show"], segArgs: [[]], declKey: "<main>:Show", declSegs: 1, span: sp },
        span: sp,
      };
      const bareMutDyn: TypeExpr = {
        kind: "TypeDyn",
        mode: "mut",
        target: { kind: "TypeName", path: ["Show"], segArgs: [[]], declKey: "<main>:Show", declSegs: 1, span: sp },
        span: sp,
      };
      assert.equal(evalLayout(bareDyn, ctx64), null, "顶层裸 evalLayout(dyn Show) 64 位必须仍返回 null");
      assert.equal(evalLayout(bareDyn, ctx32), null, "顶层裸 evalLayout(dyn Show) 32 位必须仍返回 null");
      assert.equal(evalLayout(bareMutDyn, ctx64), null, "顶层裸 evalLayout(mut dyn Show) 64 位必须仍返回 null");
      assert.throws(
        () => ctx.layoutRegistry.lower(bareDyn),
        (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_UNRESOLVED",
        "顶层裸 TypeDyn 必须继续抛 LAYOUT_UNRESOLVED",
      );
      assert.throws(
        () => ctx.layoutRegistry.lower(bareMutDyn),
        (err: unknown) => err instanceof LowerUnsupportedError && err.code === "LAYOUT_UNRESOLVED",
        "顶层裸 mut TypeDyn 必须继续抛 LAYOUT_UNRESOLVED",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 15 + 15 + 27 + 15, sanFlags);
    });

    test("Ref-1b（REF-Q1=A）：聚合含栈 dyn 的 sizeof/alignof 三端（check/jrt/C99）64/32 位对拍与顶层裸 dyn E0340 回归锁", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_ref1b_matrix_"));
      // 1. 64 位正例：check + jrt + C99（ASan/UBSan）三端实跑，覆盖 struct/mut struct/enum/tuple/array/nullable/Result/别名/泛型
      const f64 = join(dir, "agg64.jn");
      writeFileSync(
        f64,
        [
          "error QErr { Fail }",
          "trait Show { fn show(self) -> i64 }",
          "struct Num { v: i64 }",
          "impl Show for Num { fn show(self) -> i64 { return self.v } }",
          "struct Pair { d: dyn Show }",
          "struct Hb { d: dyn Show, k: i64 }",
          "enum Ed { A(dyn Show), B }",
          "struct Wrap<T> { d: T }",
          "type PairAlias = Pair",
          "fn sz<T>() -> usize { return sizeof<T>() }",
          "fn al<T>() -> usize { return alignof<T>() }",
          "fn ret_dyn(d: dyn Show, fail: bool) -> dyn Show ! QErr {",
          "  if fail { raise QErr.Fail }",
          "  return d",
          "}",
          "fn ok() -> i64 {",
          "  val s_pair: usize = sizeof<Pair>()",
          "  val a_pair: usize = alignof<Pair>()",
          "  val s_alias: usize = sizeof<PairAlias>()",
          "  val s_hb: usize = sizeof<Hb>()",
          "  val a_hb: usize = alignof<Hb>()",
          "  val s_ed: usize = sizeof<Ed>()",
          "  val a_ed: usize = alignof<Ed>()",
          "  val s_tup: usize = sizeof<(dyn Show, i64)>()",
          "  val a_tup: usize = alignof<(dyn Show, i64)>()",
          "  val s_mut_tup: usize = sizeof<(mut dyn Show, i64)>()",
          "  val a_mut_tup: usize = alignof<(mut dyn Show, i64)>()",
          "  val s_arr: usize = sizeof<[2]dyn Show>()",
          "  val a_arr: usize = alignof<[2]dyn Show>()",
          "  val s_opt: usize = sizeof<Pair?>()",
          "  val a_opt: usize = alignof<Pair?>()",
          "  val s_wrap: usize = sizeof<Wrap<dyn Show>>()",
          "  val s_res: usize = sizeof<dyn Show ! QErr>()",
          "  val a_res: usize = alignof<dyn Show ! QErr>()",
          "  val s_mut_res: usize = sizeof<mut dyn Show ! QErr>()",
          "  val buf: [sizeof<Pair>()]u8 = [16]u8 { fill: 0 }",
          "  assert(s_pair == 16 && a_pair == 8)",
          "  assert(s_alias == 16)",
          "  assert(s_hb == 24 && a_hb == 8)",
          "  assert(s_ed == 24 && a_ed == 8)",
          "  assert(s_tup == 24 && a_tup == 8)",
          "  assert(s_mut_tup == 24 && a_mut_tup == 8)",
          "  assert(s_arr == 32 && a_arr == 8)",
          "  assert(s_opt == 24 && a_opt == 8)",
          "  assert(s_wrap == 16)",
          "  assert(s_res == 24 && a_res == 8)",
          "  assert(s_mut_res == 24)",
          "  assert(buf.len() == 16)",
          "  assert(sz<Pair>() == 16 && al<Pair>() == 8)",
          "  assert(sz<Hb>() == 24 && al<Hb>() == 8)",
          "  assert(sz<Ed>() == 24 && al<Ed>() == 8)",
          "  assert(sz<(dyn Show, i64)>() == 24 && al<(dyn Show, i64)>() == 8)",
          "  val n: Num = Num { v: 11 }",
          "  val r: dyn Show = ret_dyn(n, false) catch { return -1 }",
          "  return (s_pair + a_pair + s_hb + s_ed + s_tup + s_mut_tup + s_arr + s_opt + s_wrap + s_res + s_mut_res).as<i64>() + r.show()",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f64, "ok", 16 + 8 + 24 + 24 + 24 + 24 + 32 + 24 + 16 + 24 + 24 + 11, sanFlags);

      // 2. 32 位对拍（targetPtrBytes = 4）：check 前端定长数组精确核验 + C99 降级与发射常数精确核验
      const f32 = join(dir, "agg32.jn");
      writeFileSync(
        f32,
        [
          "error QErr { Fail }",
          "trait Show { fn show(self) -> i64 }",
          "struct Pair { d: dyn Show }",
          "struct Hb { d: dyn Show, k: i64 }",
          "enum Ed { A(dyn Show), B }",
          "struct Wrap<T> { d: T }",
          "const A_PAIR: [sizeof<Pair>()]u8 = [8]u8 { fill: 0 }",
          "const AL_PAIR: [alignof<Pair>()]u8 = [4]u8 { fill: 0 }",
          "const A_HB: [sizeof<Hb>()]u8 = [16]u8 { fill: 0 }",
          "const AL_HB: [alignof<Hb>()]u8 = [8]u8 { fill: 0 }",
          "const A_ED: [sizeof<Ed>()]u8 = [12]u8 { fill: 0 }",
          "const AL_ED: [alignof<Ed>()]u8 = [4]u8 { fill: 0 }",
          "const A_TUP: [sizeof<(dyn Show, i64)>()]u8 = [16]u8 { fill: 0 }",
          "const AL_TUP: [alignof<(dyn Show, i64)>()]u8 = [8]u8 { fill: 0 }",
          "const A_MUT_TUP: [sizeof<(mut dyn Show, i64)>()]u8 = [16]u8 { fill: 0 }",
          "const AL_MUT_TUP: [alignof<(mut dyn Show, i64)>()]u8 = [8]u8 { fill: 0 }",
          "const A_ARR: [sizeof<[2]dyn Show>()]u8 = [16]u8 { fill: 0 }",
          "const AL_ARR: [alignof<[2]dyn Show>()]u8 = [4]u8 { fill: 0 }",
          "const A_OPT: [sizeof<Pair?>()]u8 = [12]u8 { fill: 0 }",
          "const AL_OPT: [alignof<Pair?>()]u8 = [4]u8 { fill: 0 }",
          "const A_WRAP: [sizeof<Wrap<dyn Show>>()]u8 = [8]u8 { fill: 0 }",
          "const A_RES: [sizeof<dyn Show ! QErr>()]u8 = [16]u8 { fill: 0 }",
          "const A_MUT_RES: [sizeof<mut dyn Show ! QErr>()]u8 = [16]u8 { fill: 0 }",
          "fn q32() -> usize {",
          "  return sizeof<Pair>() + alignof<Pair>() + sizeof<Hb>() + sizeof<Ed>() + sizeof<(mut dyn Show, i64)>()",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const r32 = checkFile(f32, false, undefined, 4);
      assert.equal(r32.errors, 0, `32 位聚合内栈 dyn 布局前端核验应零错，实得：${JSON.stringify(r32.current.segs.flatMap((s) => s.diagnostics))}`);
      const prep32 = prepareCheckedCoreProgram(f32, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, formatCheckDiags(prep32));
      const gen32 = generateC99Program(
        { files: prep32.coreFiles, entryFile: f32, targetPtrBytes: 4 },
        { entryMode: { kind: "fn", fnName: "q32" } },
      );
      const mainC32 = gen32.cSource;
      assert.ok(mainC32.includes("((jn_usize_t)8u)"), "32 位 C99 应发射 sizeof<Pair>() == 8u");
      assert.ok(mainC32.includes("((jn_usize_t)4u)"), "32 位 C99 应发射 alignof<Pair>() == 4u");
      assert.ok(mainC32.includes("((jn_usize_t)12u)"), "32 位 C99 应发射 sizeof<Ed>() == 12u");
      assert.ok(mainC32.includes("((jn_usize_t)16u)"), "32 位 C99 应发射 sizeof<Hb>() / (mut dyn Show, i64) == 16u");

      // 3. 反例锁：顶层裸 dyn / mut dyn / 别名裸 dyn / 泛型实参裸 dyn / 数组长度位裸 dyn / typeid<Pair>() 全部报 E0340
      const negCases: readonly [string, string][] = [
        ["bare_dyn_sizeof", "trait Show { fn show(self) -> i64 }\nfn f() -> usize { return sizeof<dyn Show>() }\n"],
        ["bare_dyn_alignof", "trait Show { fn show(self) -> i64 }\nfn f() -> usize { return alignof<dyn Show>() }\n"],
        ["bare_mut_dyn_sizeof", "trait Show { fn show(self) -> i64 }\nfn f() -> usize { return sizeof<mut dyn Show>() }\n"],
        ["bare_mut_dyn_alignof", "trait Show { fn show(self) -> i64 }\nfn f() -> usize { return alignof<mut dyn Show>() }\n"],
        ["alias_dyn_sizeof", "trait Show { fn show(self) -> i64 }\ntype Alias = dyn Show\nfn f() -> usize { return sizeof<Alias>() }\n"],
        ["alias_mut_dyn_alignof", "trait Show { fn show(self) -> i64 }\ntype MutAlias = mut dyn Show\nfn f() -> usize { return alignof<MutAlias>() }\n"],
        ["generic_dyn_sizeof", "trait Show { fn show(self) -> i64 }\nfn sz<T>() -> usize { return sizeof<T>() }\nfn f() -> usize { return sz<dyn Show>() }\n"],
        ["generic_mut_dyn_alignof", "trait Show { fn show(self) -> i64 }\nfn al<T>() -> usize { return alignof<T>() }\nfn f() -> usize { return al<mut dyn Show>() }\n"],
        ["arr_len_bare_dyn", "trait Show { fn show(self) -> i64 }\nfn f(a: [sizeof<dyn Show>()]u8) -> i64 { return 0 }\n"],
        ["view_pair_typeid", "trait Show { fn show(self) -> i64 }\nstruct Pair { d: dyn Show }\nfn f() -> u64 { return typeid<Pair>() }\n"],
      ];
      for (const [name, src] of negCases) {
        const nf = join(dir, `neg_${name}.jn`);
        writeFileSync(nf, src, "utf8");
        const np = prepareCheckedCoreProgram(nf, { targetPtrBytes: 8 });
        const codes = collectDiagCodes(np);
        assert.ok(
          codes.some((c) => c.startsWith("E0340")),
          `反例 ${name} 必须报 E0340，实得诊断：${formatCheckDiags(np)}`,
        );
      }
    });

    test("Ref-1b（返工补锁）：[]dyn Show 切片元素降级与 dyn Show ! QErr 三端（check/jrt/C99）实跑对拍", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_ref1b_slice_dyn_"));
      const f = join(dir, "slice_dyn.jn");
      writeFileSync(
        f,
        [
          "error QErr { Fail }",
          "trait Show { fn show(self) -> i64 }",
          "struct Num { v: i64 }",
          "impl Show for Num { fn show(self) -> i64 { return self.v } }",
          "fn total(xs: []dyn Show) -> i64 {",
          "  var s: i64 = 0",
          "  for x in xs { s = s + x.show() }",
          "  return s",
          "}",
          "fn pick(d: dyn Show, fail: bool) -> dyn Show ! QErr {",
          "  if fail { raise QErr.Fail }",
          "  return d",
          "}",
          "fn try_show(d: dyn Show, fail: bool) -> i64 {",
          "  val v: dyn Show = pick(d, fail) catch { return 500 }",
          "  return v.show()",
          "}",
          "fn ok() -> i64 {",
          "  val a: Num = Num { v: 3 }",
          "  val b: Num = Num { v: 40 }",
          "  val arr: [2]dyn Show = [a, b]",
          "  val t: i64 = total(arr[0..2])",
          "  val okv: dyn Show = pick(b, false) catch { return -1 }",
          "  val bad: i64 = try_show(a, true) + try_show(a, false)",
          "  assert(sizeof<[]dyn Show>() == 16 && alignof<[]dyn Show>() == 8)",
          "  assert(sizeof<dyn Show ! QErr>() == 24 && alignof<dyn Show ! QErr>() == 8)",
          "  val r: i64 = t * 1000 + okv.show() + bad",
          "  assert(r == 43000 + 40 + 503)",
          "  return r",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "ok", 43543, sanFlags);
    });

    test("DEFERRED_HOSTS：用户 struct ThreadLocal<T> 放行 + 内建 ThreadLocal<i64> 仍报 DOMAIN_DEFERRED_TO_V0_4", () => {
      const dir = mkdtempSync(join(rootTmp, "p1a_deferred_"));
      const userF = join(dir, "user_tl.jn");
      writeFileSync(
        userF,
        [
          "struct ThreadLocal<T> { v: T }",
          "fn ok() -> i64 {",
          "  val x: ThreadLocal<i64> = ThreadLocal { v: 77 }",
          "  return x.v",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, userF, "ok", 77, sanFlags);

      // 内建 ThreadLocal<i64>（无模块 declKey）仍由 lower/mono 判为 deferred
      const prepared = prepareCheckedCoreProgram(userF, { targetPtrBytes: 8 });
      const sp = prepared.coreFiles[0]!.span;
      const builtinTlFile: ModuleFile = {
        kind: "ModuleFile",
        module: null,
        items: [
          {
            kind: "FnDecl",
            attrs: [],
            vis: null,
            isIter: false,
            isAsync: false,
            name: "main",
            typeParams: [],
            params: [
              {
                kind: "Param",
                mode: null,
                name: "x",
                isSelf: false,
                type: {
                  kind: "TypeName",
                  path: ["ThreadLocal"],
                  segArgs: [[{ kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp }]],
                  span: sp,
                },
                default: null,
                span: sp,
              },
            ],
            variadic: null,
            ret: { kind: "ReturnSpec", type: { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp }, error: null, span: sp },
            mask: null,
            contracts: [],
            body: {
              kind: "Block",
              stmts: [{ kind: "ReturnStmt", value: { kind: "LiteralExpr", litKind: "int", value: "0", span: sp }, span: sp }],
              tail: null,
              span: sp,
            },
            span: sp,
          },
        ],
        span: sp,
      };
      const monoRes = collectMonoProgram({
        files: [builtinTlFile],
        query: {
          targetPtrBytes: 8,
          structs: new Map(),
          enums: new Map(),
          errors: new Map(),
          resolveType: (t) => t,
        },
        predIndex: {
          struct: () => undefined,
          enum: () => undefined,
          hasUserDrop: () => false,
          typeParams: new Map(),
        },
      });
      assert.equal(monoRes.usage.hasAsyncOrConcurrency, true, "无模块 declKey 的内建 ThreadLocal<i64> 仍须标记为 deferred");
    });

    // ------------------------------------------------------------------------
    // 6. 全部 46 条目标 spec_corpus + 1 条回归锁（E0345-P16）全量编译与双后端实跑
    // ------------------------------------------------------------------------
    for (const tcCase of TARGET_CORPUS_CASES) {
      test(`spec_corpus 目标项 ${tcCase.id}`, () => {
        const entryFile = join(COMPILER_ROOT, tcCase.relPath);
        const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
        assert.equal(
          prepared.totalErrors,
          0,
          `${tcCase.id} 前置 jenny check 应零错误：\n${formatCheckDiags(prepared)}`,
        );
        const entryInfo = findZeroArgEntryFn(prepared.coreFiles, entryFile);
        const dir = mkdtempSync(join(rootTmp, `corpus_${tcCase.id.replace(/[^a-zA-Z0-9]/g, "_")}_`));
        if (entryInfo !== null && entryInfo.isIntLike) {
          // 双后端执行对拍（jrt ↔ C99 + ASan/UBSan + live_allocs == 0）
          const jrt = runJrtFn(entryFile, entryInfo.name);
          const c99 = buildAndRunC99Fn(dir, sharedCache, entryFile, entryInfo.name, {
            sanitize: sanFlags,
            auditAlloc: true,
          });
          if (jrt.kind === "pass") {
            const jv = unwrapJrtScalar(jrt.value);
            assert.equal(c99.run.exitCode, 0, `${tcCase.id} C99 退出码非 0：${c99.run.exitCode}\n${c99.run.stderr}`);
            const wantStr = typeof jv === "boolean" ? (jv ? "true" : "false") : String(jv);
            if (!Number.isNaN(jv)) {
              assert.equal(c99.run.stdout.trim(), wantStr, `${tcCase.id} jrt↔C99 返回值不一致：jrt=${wantStr} c99=${c99.run.stdout.trim()}`);
            }
            assert.equal(c99.run.auditLiveAllocs, 0, `${tcCase.id} 活块审计泄漏：${String(c99.run.auditLiveAllocs)}`);
          } else {
            // 若 jrt 为预期 panic/error，至少验证 C99 成功编译
            assert.ok(c99.build.binaryPath.length > 0);
          }
        } else {
          // 无无参标量入口的语料：all_fns 全量编译验证 + 零活块运行验证
          const c99 = buildAndRunC99Fn(dir, sharedCache, entryFile, "main", {
            sanitize: sanFlags,
            auditAlloc: true,
            entryMode: { kind: "all_fns" },
          });
          assert.equal(c99.run.exitCode, 0, `${tcCase.id} all_fns 退出码非 0：${c99.run.exitCode}\n${c99.run.stderr}`);
          assert.equal(c99.run.auditLiveAllocs, 0, `${tcCase.id} all_fns 活块审计泄漏：${String(c99.run.auditLiveAllocs)}`);
        }
      });
    }
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  return {
    passed,
    failed,
    total: passed + failed,
    elapsedMs: Date.now() - t0,
    sanitizerUsed: sanFlags !== undefined,
  };
}

const isDirectEntry =
  process.argv[1] !== undefined && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isDirectEntry) {
  const s = runC99P1aLowerTests(false);
  console.log(
    `p1a_lower_tests：${s.passed} / ${s.total} 通过（${s.elapsedMs}ms；sanitize=${String(s.sanitizerUsed)}）`,
  );
  if (s.failed > 0) process.exit(1);
}
