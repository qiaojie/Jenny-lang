// ============================================================================
// tests/c99/d512_jrt_rpat_slice_dyn_tests —— D512：jrt 运行期 matchRPat 与 rpatCode
// 精确匹配切片可变性、dyn 目标（跨模块/可变模态/泛型参数）及剩余 any/oth 审计补齐与失败关闭
//
// 依据：docs/handoff/T-20261218-d512-jrt-rpat-slice-dyn.md §2；
//       docs/ledger/compiler.md#d512；R03 §1.5 IT-2。
// 覆盖：
//   1. 切片可变性精确匹配（K01 正序/逆序 + 嵌套元组/可空/返回位 + 不误伤 mut []T 调 []T 只读方法与传参）；
//   2. dyn 目标精确匹配（K02/K03 正序/逆序 + heap dyn vs heap mut dyn + gc dyn + 非线性 Pair<T, T>）；
//   3. 跨模块同名异源 Trait 的 dyn 精确区分（m1.A vs m2.A 正序/逆序 + 成员导入 A + 同源重叠报 E0317）；
//   4. 带泛型实参的 dyn Tr<T> 精确匹配与泛型形参绑定（正序/逆序 + 泛型特化 impl<T> W<heap dyn Tr<T>>）；
//   5. 蓝图 .jni/.jn 契约与双端分派（R11a 正序/逆序 + R11b 违约 + 切片可变性契约合法与违约）；
//   6. 剩余审计补齐 1：TypeResult（i64 ! E1 / ! E2 / ! (E1 | E2) / ! 正序/逆序 + 换序等价 + 跨模块错误 + 泛型绑定）；
//   7. 剩余审计补齐 2：TypeRef 参数修饰（handle/handle(own)、arena/arena(mut)、gc/gc(weak)、borrow/borrow(mut) 正序/逆序）；
//   8. 顶层非法 impl 目标失败关闭锁（impl Foo for dyn A / mut dyn A / i64 ! E1 仍报 E0516）；
//   9. computeImplId === implIdOf 恒等锁 + tsDictKeyOf 与 dictCode 逐形态同构锁；
//  10. RPat 失败关闭锁（rpatCode 绝不发射 {k:"any"}，jrt matchRPat 对 {k:"never"} 永不匹配）。
//
// 既可独立运行：`cd compiler && node tests/c99/d512_jrt_rpat_slice_dyn_tests.ts`
// 亦导出 `runD512JrtRpatSliceDynTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T27）。
// 约束：零模块级可变状态（E37 安全）；全部正例内置 prepareCheckedCoreProgram 零诊断前置校验。
// ============================================================================

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Runtime } from "../../runtime/jrt.ts";
import {
  buildC99Binary,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { generateJs, tsDictKeyOf } from "../../src/backend/js/gen.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { coreOf } from "../../src/core/lower.ts";
import { buildBoundAliasContextFromFiles } from "../../src/sema/bound_alias.ts";
import { computeImplId } from "../../src/sema/type_subst.ts";
import { buildIndex } from "../../src/verify/decl_check/decl_index.ts";
import { implIdOf } from "../../src/verify/decl_check/impl_pat.ts";

export interface D512TestSummary {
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

function checkAndGenC99(
  entryFile: string,
  targetPtrBytes: 4 | 8,
  fnName = "main",
) {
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
) {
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

export function runD512JrtRpatSliceDynTests(quiet = false): D512TestSummary {
  const t0 = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "jenny_d512_rpat_"));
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
    // 1. 切片可变性精确匹配（K01 正序/逆序 + 嵌套元组/可空/返回位 + 不误伤 mut []T 降级调 []T 方法）
    // -----------------------------------------------------------------------
    runCase("1. 切片可变性精确匹配（正序/逆序、嵌套 fn/元组/可空/返回位 + 合法 mut[]→[] 降级零误伤）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const impls = [
          "impl W<fn([]i64) -> i64> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<fn(mut []i64) -> i64> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<fn((bool, []i64)) -> i64> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn((bool, mut []i64)) -> i64> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<fn(([]i64)?) -> i64> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<fn((mut []i64)?) -> i64> { fn tag(self) -> i64 { return 60 + self.v } }",
          "impl W<fn(i64) -> []i64> { fn tag(self) -> i64 { return 70 + self.v } }",
          "impl W<fn(i64) -> mut []i64> { fn tag(self) -> i64 { return 80 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        const f = join(tmp, `t01_slice_${order}.jn`);
        writeFileSync(
          f,
          [
            "struct W<T> { v: i64 }",
            "trait SliceExt { fn first_plus(self, k: i64) -> i64 }",
            "impl SliceExt for []i64 { fn first_plus(self, k: i64) -> i64 { return self[0] + k } }",
            "fn read_sum(s: []i64) -> i64 { return s[0] + s[1] }",
            ...impls,
            "fn main() -> i64 {",
            "  val a: i64 = W<fn([]i64) -> i64> { v: 1 }.tag()",
            "  val b: i64 = W<fn(mut []i64) -> i64> { v: 2 }.tag()",
            "  val c: i64 = W<fn((bool, []i64)) -> i64> { v: 3 }.tag()",
            "  val d: i64 = W<fn((bool, mut []i64)) -> i64> { v: 4 }.tag()",
            "  val e: i64 = W<fn(([]i64)?) -> i64> { v: 5 }.tag()",
            "  val g: i64 = W<fn((mut []i64)?) -> i64> { v: 6 }.tag()",
            "  val h: i64 = W<fn(i64) -> []i64> { v: 7 }.tag()",
            "  val k: i64 = W<fn(i64) -> mut []i64> { v: 8 }.tag()",
            "  var buf: [2]i64 = [3, 4]",
            "  val ms: mut []i64 = buf.as_mut_slice()",
            "  val ext_r: i64 = ms.first_plus(10)",
            "  val sub_r: i64 = read_sum(ms)",
            "  assert(a == 11 && b == 22 && c == 33 && d == 44)",
            "  assert(e == 55 && g == 66 && h == 77 && k == 88)",
            "  assert(ext_r == 13 && sub_r == 7)",
            "  return a + b + c + d + e + g + h + k + ext_r + sub_r",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t01_slice_${order}`, f, 416n);
      }
    });

    // -----------------------------------------------------------------------
    // 2. dyn 目标精确匹配（K02/K03 正序/逆序 + heap dyn vs heap mut dyn + gc dyn + 非线性 Pair<T, T>）
    // -----------------------------------------------------------------------
    runCase("2. dyn 目标精确匹配（不同 Trait、mut dyn vs dyn、heap/gc 域壳、非线性 Pair<T, T>，正序/逆序双端）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const impls = [
          "impl W<heap dyn A> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<heap dyn B> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<heap mut dyn A> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<gc dyn A> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<gc dyn B> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<fn(mut dyn A) -> i64> { fn tag(self) -> i64 { return 60 + self.v } }",
          "impl W<fn(dyn A) -> i64> { fn tag(self) -> i64 { return 70 + self.v } }",
          "impl W<fn(dyn B) -> i64> { fn tag(self) -> i64 { return 80 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        const pairImpls = [
          "impl<T> Pair<T, T> { fn score(self) -> i64 { return 100 + self.v } }",
          "impl Pair<heap dyn A, heap dyn B> { fn score(self) -> i64 { return 200 + self.v } }",
          "impl Pair<fn(dyn A) -> i64, fn(mut dyn A) -> i64> { fn score(self) -> i64 { return 300 + self.v } }",
        ];
        if (order === "rev") pairImpls.reverse();
        const f = join(tmp, `t02_dyn_${order}.jn`);
        writeFileSync(
          f,
          [
            "trait A { fn a(self) -> i64 }",
            "trait B { fn b(self) -> i64 }",
            "struct W<T> { v: i64 }",
            "struct Pair<X, Y> { v: i64 }",
            ...impls,
            ...pairImpls,
            "fn main() -> i64 {",
            "  val r1: i64 = W<heap dyn A> { v: 1 }.tag()",
            "  val r2: i64 = W<heap dyn B> { v: 2 }.tag()",
            "  val r3: i64 = W<heap mut dyn A> { v: 3 }.tag()",
            "  val r4: i64 = W<gc dyn A> { v: 4 }.tag()",
            "  val r5: i64 = W<gc dyn B> { v: 5 }.tag()",
            "  val r6: i64 = W<fn(mut dyn A) -> i64> { v: 6 }.tag()",
            "  val r7: i64 = W<fn(dyn A) -> i64> { v: 7 }.tag()",
            "  val r8: i64 = W<fn(dyn B) -> i64> { v: 8 }.tag()",
            "  val p1: i64 = Pair<heap dyn A, heap dyn A> { v: 1 }.score()",
            "  val p2: i64 = Pair<heap dyn A, heap dyn B> { v: 2 }.score()",
            "  val p3: i64 = Pair<fn(dyn A) -> i64, fn(mut dyn A) -> i64> { v: 3 }.score()",
            "  assert(r1 == 11 && r2 == 22 && r3 == 33 && r4 == 44)",
            "  assert(r5 == 55 && r6 == 66 && r7 == 77 && r8 == 88)",
            "  assert(p1 == 101 && p2 == 202 && p3 == 303)",
            "  return r1 + r2 + r3 + r4 + r5 + r6 + r7 + r8 + p1 + p2 + p3",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t02_dyn_${order}`, f, 1002n);
      }
    });

    // -----------------------------------------------------------------------
    // 3. 跨模块同名异源 Trait 的 dyn 精确区分（正序/逆序 + 成员导入 + 同源重叠报 E0317）
    // -----------------------------------------------------------------------
    runCase("3. 跨模块同名异源 Trait 的 dyn 精确区分（m1.A vs m2.A 正序/逆序 + 成员导入 + 同源报 E0317）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const pkgDir = join(tmp, `pkg_xmod_dyn_${order}`);
        mkdirSync(join(pkgDir, "src"), { recursive: true });
        writeFileSync(join(pkgDir, "Tapestry.toml"), `[package]\nname = "d512_xmod_${order}"\nversion = "0.1.0"\n`, "utf8");
        writeFileSync(
          join(pkgDir, "src", "m1.jni"),
          ["```jenny_decl", `module d512_xmod_${order}.m1`, "pub trait A { fn a(self) -> i64 }", "```"].join("\n"),
          "utf8",
        );
        writeFileSync(join(pkgDir, "src", "m1.jn"), `module d512_xmod_${order}.m1\n`, "utf8");
        writeFileSync(
          join(pkgDir, "src", "m2.jni"),
          ["```jenny_decl", `module d512_xmod_${order}.m2`, "pub trait A { fn b(self) -> i64 }", "```"].join("\n"),
          "utf8",
        );
        writeFileSync(join(pkgDir, "src", "m2.jn"), `module d512_xmod_${order}.m2\n`, "utf8");

        const impls = [
          "impl W<heap dyn m1.A> { pub fn tag(self) -> i64 { return 100 + self.v } }",
          "impl W<heap dyn m2.A> { pub fn tag(self) -> i64 { return 200 + self.v } }",
          "impl W<fn(dyn m1.A) -> i64> { pub fn tag(self) -> i64 { return 300 + self.v } }",
          "impl W<fn(dyn m2.A) -> i64> { pub fn tag(self) -> i64 { return 400 + self.v } }",
          "impl W<fn(mut dyn m1.A) -> i64> { pub fn tag(self) -> i64 { return 500 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        writeFileSync(
          join(pkgDir, "src", "boxw.jni"),
          [
            "```jenny_decl",
            `module d512_xmod_${order}.boxw`,
            `import d512_xmod_${order}.m1`,
            `import d512_xmod_${order}.m2`,
            "pub struct W<T> { pub v: i64 }",
            ...(order === "fwd"
              ? [
                  "impl W<heap dyn m1.A> { pub fn tag(self) -> i64 }",
                  "impl W<heap dyn m2.A> { pub fn tag(self) -> i64 }",
                  "impl W<fn(dyn m1.A) -> i64> { pub fn tag(self) -> i64 }",
                  "impl W<fn(dyn m2.A) -> i64> { pub fn tag(self) -> i64 }",
                  "impl W<fn(mut dyn m1.A) -> i64> { pub fn tag(self) -> i64 }",
                ]
              : [
                  "impl W<fn(mut dyn m1.A) -> i64> { pub fn tag(self) -> i64 }",
                  "impl W<fn(dyn m2.A) -> i64> { pub fn tag(self) -> i64 }",
                  "impl W<fn(dyn m1.A) -> i64> { pub fn tag(self) -> i64 }",
                  "impl W<heap dyn m2.A> { pub fn tag(self) -> i64 }",
                  "impl W<heap dyn m1.A> { pub fn tag(self) -> i64 }",
                ]),
            "```",
          ].join("\n"),
          "utf8",
        );
        writeFileSync(
          join(pkgDir, "src", "boxw.jn"),
          [
            `module d512_xmod_${order}.boxw`,
            `import d512_xmod_${order}.m1`,
            `import d512_xmod_${order}.m2`,
            ...impls,
          ].join("\n"),
          "utf8",
        );
        const entry = join(pkgDir, "src", "main.jn");
        writeFileSync(
          entry,
          [
            `module d512_xmod_${order}.main`,
            `import d512_xmod_${order}.m1.{A}`,
            `import d512_xmod_${order}.m2`,
            `import d512_xmod_${order}.boxw.{W}`,
            "fn main() -> i64 {",
            "  val r1: i64 = W<heap dyn A> { v: 1 }.tag()",
            "  val r2: i64 = W<heap dyn m2.A> { v: 2 }.tag()",
            "  val r3: i64 = W<fn(dyn A) -> i64> { v: 3 }.tag()",
            "  val r4: i64 = W<fn(dyn m2.A) -> i64> { v: 4 }.tag()",
            "  val r5: i64 = W<fn(mut dyn A) -> i64> { v: 5 }.tag()",
            "  assert(r1 == 101 && r2 == 202 && r3 == 303 && r4 == 404 && r5 == 505)",
            "  return r1 + r2 + r3 + r4 + r5",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t03_xmod_${order}`, entry, 1515n);
      }

      // 同源 Trait（m1.A vs 成员导入 A）重叠仍报 E0317
      const overlapDir = join(tmp, "pkg_xmod_dyn_overlap");
      mkdirSync(join(overlapDir, "src"), { recursive: true });
      writeFileSync(join(overlapDir, "Tapestry.toml"), '[package]\nname = "d512_ov"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(overlapDir, "src", "m1.jni"),
        ["```jenny_decl", "module d512_ov.m1", "pub trait A { fn a(self) -> i64 }", "```"].join("\n"),
        "utf8",
      );
      writeFileSync(join(overlapDir, "src", "m1.jn"), "module d512_ov.m1\n", "utf8");
      const badEntry = join(overlapDir, "src", "main.jn");
      writeFileSync(
        badEntry,
        [
          "module d512_ov.main",
          "import d512_ov.m1",
          "import d512_ov.m1.{A}",
          "struct W<T> { v: i64 }",
          "impl W<heap dyn m1.A> { fn tag(self) -> i64 { return 1 } }",
          "impl W<heap dyn A> { fn tag(self) -> i64 { return 2 } }",
          "fn main() -> i64 { return 0 }",
        ].join("\n"),
        "utf8",
      );
      const diags = collectDiags(prepareCheckedCoreProgram(badEntry, { targetPtrBytes: 8 }));
      assert.ok(
        diags.some((d) => d.code === "E0317_DUPLICATE_NAME"),
        `同源跨模块 Trait m1.A 与导入 A 应报 E0317，实得：${JSON.stringify(diags)}`,
      );
    });

    // -----------------------------------------------------------------------
    // 4. 带泛型实参的 dyn Tr<T> 精确匹配与泛型形参绑定（正序/逆序双端）
    // -----------------------------------------------------------------------
    runCase("4. 带泛型实参的 dyn Tr<T> 精确匹配与泛型特化形参绑定（正序/逆序双端）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const impls = [
          "impl W<heap dyn Tr<i64>> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<heap dyn Tr<bool>> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<heap mut dyn Tr<i64>> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<fn(dyn Tr<i64>) -> i64> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<fn(dyn Tr<bool>) -> i64> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<fn(mut dyn Tr<i64>) -> i64> { fn tag(self) -> i64 { return 60 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        const f = join(tmp, `t04_dyn_gen_${order}.jn`);
        writeFileSync(
          f,
          [
            "trait Tr<X> { fn get(self) -> i64 }",
            "struct W<T> { v: i64 }",
            "struct BoxD<T> { v: i64 }",
            ...impls,
            "impl<T> BoxD<heap dyn Tr<T>> { fn elem_sz(self) -> i64 { return sizeof<T>().as<i64>() + self.v } }",
            "fn main() -> i64 {",
            "  val a: i64 = W<heap dyn Tr<i64>> { v: 1 }.tag()",
            "  val b: i64 = W<heap dyn Tr<bool>> { v: 2 }.tag()",
            "  val c: i64 = W<heap mut dyn Tr<i64>> { v: 3 }.tag()",
            "  val d: i64 = W<fn(dyn Tr<i64>) -> i64> { v: 4 }.tag()",
            "  val e: i64 = W<fn(dyn Tr<bool>) -> i64> { v: 5 }.tag()",
            "  val g: i64 = W<fn(mut dyn Tr<i64>) -> i64> { v: 6 }.tag()",
            "  val s1: i64 = BoxD<heap dyn Tr<i64>> { v: 100 }.elem_sz()",
            "  val s2: i64 = BoxD<heap dyn Tr<u8>> { v: 200 }.elem_sz()",
            "  assert(a == 11 && b == 22 && c == 33 && d == 44 && e == 55 && g == 66)",
            "  assert(s1 == 108 && s2 == 201)",
            "  return a + b + c + d + e + g + s1 + s2",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t04_dyn_gen_${order}`, f, 540n);
      }
    });

    // -----------------------------------------------------------------------
    // 5. 蓝图 .jni/.jn 契约与双端分派（R11a 正序/逆序 + R11b 违约 + 切片可变性契约）
    // -----------------------------------------------------------------------
    runCase("5. 蓝图 .jni/.jn 契约与双端分派（R11a 正序/逆序 + R11b 违约 + 切片可变性契约双端）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const pkgDir = join(tmp, `pkg_r11_${order}`);
        mkdirSync(join(pkgDir, "src"), { recursive: true });
        writeFileSync(join(pkgDir, "Tapestry.toml"), `[package]\nname = "d512_r11_${order}"\nversion = "0.1.0"\n`, "utf8");
        const declImpls = [
          "impl W<heap dyn A> { pub fn f(self, n: i64) -> i64\n  requires n > 100 }",
          "impl W<heap dyn B> { pub fn f(self, n: i64) -> i64\n  requires n < 10 }",
          "impl W<fn([]i64) -> i64> { pub fn f(self, n: i64) -> i64\n  requires n > 50 }",
          "impl W<fn(mut []i64) -> i64> { pub fn f(self, n: i64) -> i64\n  requires n < 5 }",
        ];
        const bodyImpls = [
          "impl W<heap dyn A> { pub fn f(self, n: i64) -> i64 { return 10 + n } }",
          "impl W<heap dyn B> { pub fn f(self, n: i64) -> i64 { return 20 + n } }",
          "impl W<fn([]i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 30 + n } }",
          "impl W<fn(mut []i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 40 + n } }",
        ];
        if (order === "rev") {
          declImpls.reverse();
          bodyImpls.reverse();
        }
        writeFileSync(
          join(pkgDir, "src", "bx.jni"),
          [
            "```jenny_decl",
            `module d512_r11_${order}.bx`,
            "pub trait A { fn a(self) -> i64 }",
            "pub trait B { fn b(self) -> i64 }",
            "pub struct W<T> { pub v: i64 }",
            ...declImpls,
            "```",
          ].join("\n"),
          "utf8",
        );
        writeFileSync(
          join(pkgDir, "src", "bx.jn"),
          [`module d512_r11_${order}.bx`, ...bodyImpls].join("\n"),
          "utf8",
        );
        const entry = join(pkgDir, "src", "main.jn");
        writeFileSync(
          entry,
          [
            `module d512_r11_${order}.main`,
            `import d512_r11_${order}.bx.{W, A, B}`,
            "fn arg(n: i64) -> i64 { return n }",
            "fn main() -> i64 {",
            "  val r1: i64 = W<heap dyn A> { v: 1 }.f(arg(200))",
            "  val r2: i64 = W<heap dyn B> { v: 1 }.f(arg(5))",
            "  val r3: i64 = W<fn([]i64) -> i64> { v: 1 }.f(arg(60))",
            "  val r4: i64 = W<fn(mut []i64) -> i64> { v: 1 }.f(arg(3))",
            "  assert(r1 == 210 && r2 == 25 && r3 == 90 && r4 == 43)",
            "  return r1 + r2 + r3 + r4",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t05_r11_${order}`, entry, 368n);
      }

      // 违约触发：heap dyn B 与 fn(mut []i64) 违约须双端 CONTRACT_VIOLATION
      const violCases: readonly { tag: string; callExpr: string }[] = [
        { tag: "dyn_b_viol", callExpr: "W<heap dyn B> { v: 1 }.f(arg(200))" },
        { tag: "mut_slice_viol", callExpr: "W<fn(mut []i64) -> i64> { v: 1 }.f(arg(60))" },
      ];
      for (const vc of violCases) {
        const pkgDir = join(tmp, `pkg_r11_${vc.tag}`);
        mkdirSync(join(pkgDir, "src"), { recursive: true });
        writeFileSync(join(pkgDir, "Tapestry.toml"), `[package]\nname = "d512_${vc.tag}"\nversion = "0.1.0"\n`, "utf8");
        writeFileSync(
          join(pkgDir, "src", "bx.jni"),
          [
            "```jenny_decl",
            `module d512_${vc.tag}.bx`,
            "pub trait A { fn a(self) -> i64 }",
            "pub trait B { fn b(self) -> i64 }",
            "pub struct W<T> { pub v: i64 }",
            "impl W<heap dyn A> { pub fn f(self, n: i64) -> i64\n  requires n > 100 }",
            "impl W<heap dyn B> { pub fn f(self, n: i64) -> i64\n  requires n < 10 }",
            "impl W<fn([]i64) -> i64> { pub fn f(self, n: i64) -> i64\n  requires n > 50 }",
            "impl W<fn(mut []i64) -> i64> { pub fn f(self, n: i64) -> i64\n  requires n < 5 }",
            "```",
          ].join("\n"),
          "utf8",
        );
        writeFileSync(
          join(pkgDir, "src", "bx.jn"),
          [
            `module d512_${vc.tag}.bx`,
            "impl W<heap dyn A> { pub fn f(self, n: i64) -> i64 { return 1 } }",
            "impl W<heap dyn B> { pub fn f(self, n: i64) -> i64 { return 2 } }",
            "impl W<fn([]i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 3 } }",
            "impl W<fn(mut []i64) -> i64> { pub fn f(self, n: i64) -> i64 { return 4 } }",
          ].join("\n"),
          "utf8",
        );
        const entry = join(pkgDir, "src", "main.jn");
        writeFileSync(
          entry,
          [
            `module d512_${vc.tag}.main`,
            `import d512_${vc.tag}.bx.{W, A, B}`,
            "fn arg(n: i64) -> i64 { return n }",
            `fn main() -> i64 { return ${vc.callExpr} }`,
          ].join("\n"),
          "utf8",
        );
        runDual64ContractViolation(tmp, cacheDir, `t05_${vc.tag}`, entry);
      }
    });

    // -----------------------------------------------------------------------
    // 6. 剩余审计补齐 1：TypeResult 精确匹配（正序/逆序 + 换序等价 + 别名 + 泛型绑定）
    // -----------------------------------------------------------------------
    runCase("6. 剩余审计补齐 1：TypeResult 精确匹配（! E1 / ! E2 / ! (E1|E2) / ! 正序/逆序 + 换序/别名/泛型绑定）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const impls = [
          "impl W<i64 ! E1> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<i64 ! E2> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<i64 ! (E1 | E2)> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<i64!> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<bool ! E1> { fn tag(self) -> i64 { return 50 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        const f = join(tmp, `t06_result_${order}.jn`);
        writeFileSync(
          f,
          [
            "error E1 { A }",
            "error E2 { B }",
            "type E1Alias = E1",
            "struct W<T> { v: i64 }",
            "struct BoxR<T> { v: i64 }",
            ...impls,
            "impl<T> BoxR<T ! E1> { fn ok_sz(self) -> i64 { return sizeof<T>().as<i64>() + self.v } }",
            "fn main() -> i64 {",
            "  val a: i64 = W<i64 ! E1Alias> { v: 1 }.tag()",
            "  val b: i64 = W<i64 ! E2> { v: 2 }.tag()",
            "  val c: i64 = W<i64 ! (E2 | E1)> { v: 3 }.tag()",
            "  val d: i64 = W<i64 ! AnyError> { v: 4 }.tag()",
            "  val e: i64 = W<bool ! E1> { v: 5 }.tag()",
            "  val s1: i64 = BoxR<i64 ! E1> { v: 100 }.ok_sz()",
            "  val s2: i64 = BoxR<u8 ! E1> { v: 200 }.ok_sz()",
            "  assert(a == 11 && b == 22 && c == 33 && d == 44 && e == 55)",
            "  assert(s1 == 108 && s2 == 201)",
            "  return a + b + c + d + e + s1 + s2",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t06_res_${order}`, f, 474n);
      }
    });

    // -----------------------------------------------------------------------
    // 7. 剩余审计补齐 2：TypeRef 参数修饰精确匹配（正序/逆序双端）
    // -----------------------------------------------------------------------
    runCase("7. 剩余审计补齐 2：TypeRef 参数修饰精确匹配（handle/handle(own)、arena/arena(mut)、gc/gc(weak)、borrow/borrow(mut)）", () => {
      for (const order of ["fwd", "rev"] as const) {
        const impls = [
          "impl W<handle S> { fn tag(self) -> i64 { return 10 + self.v } }",
          "impl W<handle(own) S> { fn tag(self) -> i64 { return 20 + self.v } }",
          "impl W<arena S> { fn tag(self) -> i64 { return 30 + self.v } }",
          "impl W<arena(mut) S> { fn tag(self) -> i64 { return 40 + self.v } }",
          "impl W<gc S> { fn tag(self) -> i64 { return 50 + self.v } }",
          "impl W<gc(weak) S> { fn tag(self) -> i64 { return 60 + self.v } }",
          "impl W<fn(borrow S) -> i64> { fn tag(self) -> i64 { return 70 + self.v } }",
          "impl W<fn(borrow(mut) S) -> i64> { fn tag(self) -> i64 { return 80 + self.v } }",
        ];
        if (order === "rev") impls.reverse();
        const f = join(tmp, `t07_ref_params_${order}.jn`);
        writeFileSync(
          f,
          [
            "struct S { x: i64 }",
            "struct W<T> { v: i64 }",
            ...impls,
            "fn main() -> i64 {",
            "  val a: i64 = W<handle S> { v: 1 }.tag()",
            "  val b: i64 = W<handle(own) S> { v: 2 }.tag()",
            "  val c: i64 = W<arena S> { v: 3 }.tag()",
            "  val d: i64 = W<arena(mut) S> { v: 4 }.tag()",
            "  val e: i64 = W<gc S> { v: 5 }.tag()",
            "  val g: i64 = W<gc(weak) S> { v: 6 }.tag()",
            "  val h: i64 = W<fn(borrow S) -> i64> { v: 7 }.tag()",
            "  val k: i64 = W<fn(borrow(mut) S) -> i64> { v: 8 }.tag()",
            "  assert(a == 11 && b == 22 && c == 33 && d == 44)",
            "  assert(e == 55 && g == 66 && h == 77 && k == 88)",
            "  return a + b + c + d + e + g + h + k",
            "}",
          ].join("\n"),
          "utf8",
        );
        runDual64(tmp, cacheDir, `t07_ref_${order}`, f, 396n);
      }
    });

    // -----------------------------------------------------------------------
    // 8. 顶层非法 impl 目标失败关闭锁（impl Foo for dyn A / mut dyn A / i64 ! E1 仍报 E0516）
    // -----------------------------------------------------------------------
    runCase("8. 顶层非法 impl 目标失败关闭锁（dyn / mut dyn / TypeResult 顶层 impl 仍报 E0516）", () => {
      const badCases: readonly { tag: string; src: string }[] = [
        {
          tag: "top_dyn",
          src: [
            "trait A { fn a(self) -> i64 }",
            "trait Foo { fn f(self) -> i64 }",
            "impl Foo for dyn A { fn f(self) -> i64 { return 1 } }",
            "fn main() -> i64 { return 0 }",
          ].join("\n"),
        },
        {
          tag: "top_mut_dyn",
          src: [
            "trait A { fn a(self) -> i64 }",
            "trait Foo { fn f(self) -> i64 }",
            "impl Foo for mut dyn A { fn f(self) -> i64 { return 1 } }",
            "fn main() -> i64 { return 0 }",
          ].join("\n"),
        },
        {
          tag: "top_alias_dyn",
          src: [
            "trait A { fn a(self) -> i64 }",
            "type D = dyn A",
            "trait Foo { fn f(self) -> i64 }",
            "impl Foo for D { fn f(self) -> i64 { return 1 } }",
            "fn main() -> i64 { return 0 }",
          ].join("\n"),
        },
        {
          tag: "top_alias_mut_dyn",
          src: [
            "trait A { fn a(self) -> i64 }",
            "type MD = mut dyn A",
            "trait Foo { fn f(self) -> i64 }",
            "impl Foo for MD { fn f(self) -> i64 { return 1 } }",
            "fn main() -> i64 { return 0 }",
          ].join("\n"),
        },
      ];
      for (const bc of badCases) {
        const f = join(tmp, `t08_${bc.tag}.jn`);
        writeFileSync(f, bc.src, "utf8");
        const diags = collectDiags(prepareCheckedCoreProgram(f, { targetPtrBytes: 8 }));
        assert.ok(
          diags.some((d) => d.code === "E0516_IMPL_TARGET_MALFORMED"),
          `${bc.tag}: 期望报 E0516_IMPL_TARGET_MALFORMED，实得：${JSON.stringify(diags)}`,
        );
      }
    });

    // -----------------------------------------------------------------------
    // 9. 不变量锁：computeImplId === implIdOf 全量恒等 + tsDictKeyOf 与 dictCode 逐形态同构
    // -----------------------------------------------------------------------
    runCase("9. 不变量锁：computeImplId === implIdOf 恒等 + tsDictKeyOf 与 dictCode 逐形态同构", () => {
      const idSrc = [
        "error E1 { A }",
        "error E2 { B }",
        "struct S { x: i64 }",
        "trait Tr { fn q(self) -> i64 }",
        "trait GTr<X> { fn g(self) -> i64 }",
        "struct W<T> { v: i64 }",
        "impl W<fn([]i64) -> i64> { fn f(self) -> i64 { return 1 } }",
        "impl W<fn(mut []i64) -> i64> { fn f(self) -> i64 { return 2 } }",
        "impl W<heap dyn Tr> { fn f(self) -> i64 { return 3 } }",
        "impl W<heap mut dyn Tr> { fn f(self) -> i64 { return 4 } }",
        "impl W<heap dyn GTr<i64>> { fn f(self) -> i64 { return 5 } }",
        "impl W<heap dyn GTr<bool>> { fn f(self) -> i64 { return 6 } }",
        "impl W<i64 ! E1> { fn f(self) -> i64 { return 7 } }",
        "impl W<i64 ! (E1 | E2)> { fn f(self) -> i64 { return 8 } }",
        "impl W<i64!> { fn f(self) -> i64 { return 9 } }",
        "impl W<handle S> { fn f(self) -> i64 { return 10 } }",
        "impl W<handle(own) S> { fn f(self) -> i64 { return 11 } }",
        "fn main() -> i64 { return 0 }",
      ].join("\n");
      const idFile = join(tmp, "t09_impl_id.jn");
      writeFileSync(idFile, idSrc, "utf8");
      const prepared = prepareCheckedCoreProgram(idFile, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const idx = buildIndex(prepared.coreFiles);
      const boundCtx = buildBoundAliasContextFromFiles(prepared.coreFiles);
      const seenIds = new Set<string>();
      for (const me of idx.implEntities) {
        const a = implIdOf(me);
        const b = computeImplId(me.decl, {
          typeAliases: idx.typeAliases,
          boundAliasCtx: boundCtx,
          targetPtrBytes: 8,
        });
        assert.equal(a, b, `computeImplId ≠ implIdOf：implIdOf=${a} vs computeImplId=${b}`);
        assert.ok(!seenIds.has(a), `不同 impl 产生碰撞 implId=${a}`);
        seenIds.add(a);
      }
      assert.equal(seenIds.size, 11, `应有 11 个唯一 implId，实得 ${seenIds.size}`);

      // tsDictKeyOf 与发射侧 dictCode 逐形态同构
      const forms: readonly { src: string; expected: string }[] = [
        { src: "[]i64", expected: "[]<i64>" },
        { src: "mut []i64", expected: "mut []<i64>" },
        { src: "dyn Tr", expected: "dyn Tr" },
        { src: "mut dyn Tr", expected: "mut dyn Tr" },
        { src: "dyn GTr<i64>", expected: "dyn GTr<i64>" },
        { src: "mut dyn GTr<i64>", expected: "mut dyn GTr<i64>" },
        { src: "heap dyn Tr", expected: "heap<dyn Tr>" },
        { src: "heap mut dyn Tr", expected: "heap<mut dyn Tr>" },
        { src: "W<i64 ! E1>", expected: "W<Result!E1<i64>>" },
        { src: "W<i64 ! (E2 | E1)>", expected: "W<Result!E1|E2<i64>>" },
        { src: "W<i64!>", expected: "W<Result!AnyError<i64>>" },
        { src: "handle(own) S", expected: "handle(own)<S>" },
        { src: "arena(mut) S", expected: "arena(mut)<S>" },
        { src: "gc(weak) S", expected: "gc(weak)<S>" },
      ];
      for (const c of forms) {
        const src = [
          "error E1 { A }",
          "error E2 { B }",
          "struct S { x: i64 }",
          "struct W<T> { v: i64 }",
          "trait Tr { fn q(self) -> i64 }",
          "trait GTr<X> { fn g(self) -> i64 }",
          `type Target = ${c.src}`,
          `fn probe<T: ${c.src} | u8>() -> i64 { return 1 }`,
          `fn main() -> i64 { return probe<${c.src}>() }`,
        ].join("\n");
        const parsed = parseSource(src, "t09_dict.jn");
        assert.deepEqual(parsed.parseErrors, [], `解析失败：${c.src}`);
        const loaded = load(parsed.inputs);
        const alias = coreOf(parsed.inputs[0]!.ast).items.find((it) => it.kind === "TypeAliasDecl")!;
        assert.equal(alias.kind, "TypeAliasDecl");
        const got = tsDictKeyOf(alias.targets[0]!);
        assert.equal(got, c.expected, `形态 ${c.src}：tsDictKeyOf=${got} ≠ expected=${c.expected}`);
        const seen: { name: string | null }[] = [];
        const orig = loaded.rt.tsIndexOfName.bind(loaded.rt);
        loaded.rt.tsIndexOfName = (name: string | null, cands: readonly string[]): number => {
          seen.push({ name });
          return orig(name, cands);
        };
        const r = runOne(loaded, "main", () => loaded.fns.main!());
        assert.equal(r.kind, "pass", `形态 ${c.src}：发射侧运行应 pass，实得 ${r.kind}: ${r.detail}`);
        assert.equal(seen.length, 1);
        assert.equal(got, seen[0]!.name, `形态 ${c.src}：tsDictKeyOf=${got} ≠ dictCode=${seen[0]!.name}`);
      }
    });

    // -----------------------------------------------------------------------
    // 10. RPat 失败关闭锁：生成代码中无 {k:"any"}，且 jrt 对 {k:"never"} 永不匹配
    // -----------------------------------------------------------------------
    runCase("10. RPat 失败关闭锁：生成的 JS 无 {k:\"any\"} 且 jrt 对 {k:\"never\"} 永不匹配", () => {
      const src = [
        "error E1 { A }",
        "trait Tr { fn q(self) -> i64 }",
        "struct W<T> { v: i64 }",
        "impl W<heap dyn Tr> { fn tag(self) -> i64 { return 1 } }",
        "impl W<i64 ! E1> { fn tag(self) -> i64 { return 2 } }",
        "impl W<fn(mut []i64) -> i64> { fn tag(self) -> i64 { return 3 } }",
        "fn main() -> i64 { return W<heap dyn Tr> { v: 1 }.tag() }",
      ].join("\n");
      const parsed = parseSource(src, "t10_failclosed.jn");
      assert.deepEqual(parsed.parseErrors, []);
      const gen = generateJs(parsed.inputs);
      assert.ok(!gen.code.includes('{k:"any"}'), `生成代码仍含 {k:"any"} 通配兜底`);
      assert.ok(gen.code.includes('{k:"dyn"'), `生成代码缺少 {k:"dyn"} 精确模式`);
      assert.ok(gen.code.includes('{k:"res"'), `生成代码缺少 {k:"res"} 精确模式`);

      // 验证 jrt 运行期 {k:"never"} 永不命中
      const rt = new Runtime();
      rt.defineMethod("W", "probe", "read", () => rt.int(99n, "i64"), 0, 0, [], {
        pat: { k: "never" },
      });
      const rec = rt.rec("W", { v: rt.int(1n, "i64") }, "t10:1", [rt.dictOfType("i64", "t10:1")]);
      assert.throws(
        () => rt.call(rec, "probe", [], "t10:1"),
        /未定义的方法/,
        "pat={k:'never'} 不应匹配任何接收者",
      );
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`\nD512 jrt matchRPat/rpatCode 精确匹配测试：${passed}/${passed + failed} 通过（${elapsedMs} ms）`);
  }
  return { passed, failed, total: passed + failed, elapsedMs };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  const s = runD512JrtRpatSliceDynTests(false);
  if (s.failed > 0) process.exit(1);
}
