// ============================================================================
// tests/c99/std_found_2b_tests —— Std-Found-2b（P-42 v1.1）硬件内建真化与 4 组 76 原语双端套件
//
// 覆盖：C-01..C-08、FC-1..FC-12、32/64 位 target_alias 代码生成、-O2 防 -ffp-contract 对照探针、
//       §4.3 连带修复（i8/i16 负数 wrapping_shr / checked_shr / overflowing_shr）。
// 既可独立运行：`cd compiler && node tests/c99/std_found_2b_tests.ts`
// 亦导出 `runStdFound2bTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T16）。
// 约束：零模块级可变状态（E37 安全）。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { coreOf } from "../../src/core/lower.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { evalTupleLayoutDetail, type TypeQueryContext } from "../../src/sema/type_id.ts";
import type { FnDecl, TypeTuple } from "../../src/core/ast.ts";

export interface StdFound2bTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly sanitizerUsed: boolean;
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

function runJrtFn(entryFile: string, fnName: string): bigint {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `jrt 前置 check 报错：\n${formatCheckDiags(prepared)}`);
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
  assert.equal(out.kind, "pass", `jrt 执行失败（${fnName}）：${out.kind} ${out.detail}`);
  return unwrapJrtInt(retVal);
}

function buildAndRunC99Fn(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  opts: {
    readonly sanitize?: readonly string[];
    readonly release?: boolean;
  } = {},
) {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `C99 前置 check 报错：\n${formatCheckDiags(prepared)}`);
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
      auditAlloc: true,
      release: opts.release ?? false,
      lineDirectives: false,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const binPath = join(workDir, `bin_${Math.random().toString(16).slice(2, 10)}${exeExt}`);
  const build = buildC99Binary(gen, {
    outputPath: binPath,
    cacheDir,
    release: opts.release ?? false,
    sanitize: opts.sanitize,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  if (opts.sanitize !== undefined && opts.sanitize.length > 0) {
    assert.ok(
      !run.stderr.includes("ERROR: AddressSanitizer") &&
        !run.stderr.includes("ERROR: LeakSanitizer") &&
        !run.stderr.includes("runtime error:"),
      `消毒器告警（${fnName}）：\n${run.stderr}`,
    );
  }
  assert.equal(run.exitCode, 0, `C99 非零退出（${fnName}）：code=${run.exitCode}\nstderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `C99 活块泄漏（${fnName}）：${String(run.auditLiveAllocs)}`);
  return { gen, run };
}

function assertDualPass(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: bigint,
  sanFlags?: readonly string[],
  release = false,
): void {
  const jv = runJrtFn(entryFile, fnName);
  assert.equal(jv, expected, `jrt 返回值不符（${fnName}）：got=${String(jv)} want=${String(expected)}`);
  const { run } = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize: sanFlags, release });
  assert.equal(run.stdout.trim(), String(expected), `C99 输出不符（${fnName}）：got=${run.stdout.trim()} want=${String(expected)}`);
}

function parseTupleType(src: string): TypeTuple {
  const { tokens, diagnostics: ld } = lex(`fn _t(x: ${src}) -> void {}\n`, "<t>");
  assert.equal(ld.length, 0);
  const { file, diagnostics: pd } = parseTokens(tokens, "<t>");
  assert.equal(pd.length, 0);
  const fn = coreOf(file).items.find((i): i is FnDecl => i.kind === "FnDecl")!;
  const ty = fn.params[0]!.type!;
  assert.equal(ty.kind, "TypeTuple");
  return ty;
}

export function runStdFound2bTests(quiet = false): StdFound2bTestSummary {
  const t0 = Date.now();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-std-found-2b-"));
  const sharedCache = defaultC99TestCacheDir();
  const tc = detectC99Toolchain();
  const sanFlags: readonly string[] | undefined =
    process.platform === "linux" && tc !== null ? ["address", "undefined"] : undefined;

  const results: Array<{ readonly name: string; readonly ok: boolean; readonly detail: string }> = [];
  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      results.push({ name, ok: true, detail: "" });
    } catch (err) {
      results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  try {
    // 1. FC-12：生成 C 源码（含 jn_common.c 前导段）零软件逐位循环、零已删旧辅助符号，且真实调用 RT-Arith / math.h 硬件原语
    runCase("FC12_emit_c_zero_sw_loops_and_hw_intrinsics", () => {
      const dir = mkdtempSync(join(rootTmp, "fc12-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn entry() -> i64 {
  val a64: u64 = 0x123456789ABCDEF0
  val b64: u64 = 0xFEDCBA9876543210
  val c1: isize = a64.count_ones() + a64.count_zeros() + a64.leading_zeros() + a64.trailing_zeros() + a64.leading_ones() + a64.trailing_ones()
  val r1: u64 = a64.rotate_left(7).rotate_right(7).swap_bytes().reverse_bits()
  val (wm_lo, wm_hi): (u64, u64) = a64.widening_mul(b64)
  val (ca_v, ca_c): (u64, bool) = wm_lo.carrying_add(wm_hi, true)
  val (bs_v, bs_b): (u64, bool) = ca_v.borrowing_sub(b64, ca_c)
  val (ov_v, ov_f): (i64, bool) = i64.MAX.overflowing_add(1)
  val chk: i64? = i64.MAX.checked_mul(2)
  val sat: i64 = i64.MAX.saturating_mul(2)
  val f64v: f64 = 1.5.mul_add(2.0, 0.5).round_ties_even()
  val x32: f32 = 2.5
  val y32: f32 = 1.0
  val z32: f32 = 0.0
  val f32v: f32 = x32.mul_add(y32, z32).round_ties_even()
  if ov_f && chk == null && sat == i64.MAX && f64v == 4.0 && f32v == 2.0 && r1 != 0 && bs_v != 0 && ov_v == i64.MIN {
    return c1.as<i64>() + (if bs_b { 1 } else { 0 })
  }
  return 0
}
`,
        "utf8",
      );
      const { gen } = buildAndRunC99Fn(dir, sharedCache, f, "entry", { sanitize: sanFlags });
      const allC = [...gen.headers, ...gen.units].map((u) => `/* ${u.filename} */\n${u.content}`).join("\n");
      // 严禁残留任何已删除的旧软件循环或旧 checked 辅助符号（含 jn_common.c 前导段）
      for (const banned of [
        "__jn_clz_n",
        "__jn_ctz_n",
        "__jn_rotl_n",
        "__jn_rotr_n",
        "__jn_s64_add_checked",
        "__jn_s64_sub_checked",
        "__jn_s64_mul_checked",
        "__jn_u64_add_checked",
        "__jn_u64_sub_checked",
        "__jn_u64_mul_checked",
        "for (int __k =",
      ]) {
        assert.ok(!allC.includes(banned), `生成 C 源码（含 jn_common.c）不得残留旧软件实现 ${banned}`);
      }
      assert.ok(!/while\s*\([^)]*\)\s*\{[^}]*>>=\s*1/.test(allC), "生成 C 源码不得残留逐位 while >>= 1 循环");
      // 必须调用 RT-Arith 与 C99 math.h 原语
      for (const required of [
        "__jn_popcount64(",
        "__jn_clz64(",
        "__jn_ctz64(",
        "__jn_bswap64(",
        "__jn_rotl64(",
        "__jn_rotr64(",
        "__jn_bitreverse64(",
        "__jn_u64_widening_mul(",
        "__jn_carrying_add_u64(",
        "__jn_borrowing_sub_u64(",
        "__jn_ovf_add_i64(",
        "__jn_ovf_mul_i64(",
        "fma(",
        "fmaf(",
        "nearbyint(",
        "nearbyintf(",
      ]) {
        assert.ok(allC.includes(required), `生成 C 源码应包含硬件原语调用 ${required}`);
      }
    });

    // 2. 32 位与 64 位 target_alias（isize/usize）布局与代码生成对称性
    runCase("TargetBits32_and_64_isize_usize_tuple_layout_and_codegen", () => {
      const emptyQuery = (ptrBytes: 4 | 8): TypeQueryContext => ({
        targetPtrBytes: ptrBytes,
        structs: new Map(),
        enums: new Map(),
        errors: new Map(),
      });
      const uu = parseTupleType("(usize, usize)");
      const ib = parseTupleType("(isize, bool)");
      assert.equal(evalTupleLayoutDetail(uu.items, emptyQuery(4))!.size, 8);
      assert.equal(evalTupleLayoutDetail(uu.items, emptyQuery(8))!.size, 16);
      assert.equal(evalTupleLayoutDetail(ib.items, emptyQuery(4))!.size, 8);
      assert.equal(evalTupleLayoutDetail(ib.items, emptyQuery(8))!.size, 16);

      const dir = mkdtempSync(join(rootTmp, "bits32-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn entry() -> usize {
  val a: usize = 100
  val b: usize = 200
  val (lo, hi): (usize, usize) = a.widening_mul(b)
  val (s, c): (usize, bool) = lo.carrying_add(hi, false)
  val (d, br): (usize, bool) = s.borrowing_sub(1, c)
  val (sh, ov1): (usize, bool) = d.overflowing_shl(3)
  val x: isize = -42
  val (ax, ov2): (isize, bool) = x.overflowing_abs()
  val (ad, ov3): (isize, bool) = ax.overflowing_add(1)
  if br || ov1 || ov2 || ov3 || ad == 0 { return 0 }
  return sh.reverse_bits()
}
`,
        "utf8",
      );
      const prep32 = prepareCheckedCoreProgram(f, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, `32 位前置 check 报错：\n${formatCheckDiags(prep32)}`);
      const gen32 = generateC99Program(
        {
          files: prep32.coreFiles,
          blueprintFiles: prep32.blueprintFiles,
          entryBlueprintFiles: prep32.entryBlueprintFiles,
          entryFile: f,
          targetPtrBytes: 4,
        },
        { entryMode: { kind: "fn", fnName: "entry" }, lineDirectives: false },
      );
      const main32 = gen32.units.filter((u) => u.filename !== "jn_common.c").map((u) => u.content).join("\n");
      assert.ok(!main32.includes("__jn_u64_widening_mul("), "32 位 usize.widening_mul 不应走 __jn_u64_widening_mul");
      assert.ok(main32.includes("__jn_carrying_add_u32("), "32 位 usize.carrying_add 应走 u32 原语");
      assert.ok(main32.includes("__jn_borrowing_sub_u32("), "32 位 usize.borrowing_sub 应走 u32 原语");
      assert.ok(main32.includes("__jn_ovf_add_i32("), "32 位 isize.overflowing_add 应走 i32 原语");
      assert.ok(main32.includes("__jn_bitreverse32("), "32 位 usize.reverse_bits 应走 32 位原语");
    });

    // 3. C-01 零值/全1位计数防 UB + 位反转 + 循环移位 + 字节交换双端对拍
    runCase("P42_C01_hw_bitops_zero_and_all1_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "c01-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn entry() -> i64 {
  val z8: u8 = 0
  val f8: u8 = 255
  val z16: u16 = 0
  val z32: u32 = 0
  val z64: u64 = 0
  val f64_u: u64 = 0xFFFFFFFFFFFFFFFF
  val ni8: i8 = -1
  val ni64: i64 = -1
  assert(z8.leading_zeros() == 8 && z8.trailing_zeros() == 8 && z8.count_ones() == 0 && z8.count_zeros() == 8)
  assert(f8.leading_ones() == 8 && f8.trailing_ones() == 8 && f8.count_ones() == 8 && f8.count_zeros() == 0)
  assert(z16.leading_zeros() == 16 && z16.trailing_zeros() == 16)
  assert(z32.leading_zeros() == 32 && z32.trailing_zeros() == 32)
  assert(z64.leading_zeros() == 64 && z64.trailing_zeros() == 64)
  assert(f64_u.leading_ones() == 64 && f64_u.trailing_ones() == 64)
  assert(ni8.leading_ones() == 8 && ni8.trailing_ones() == 8 && ni8.count_ones() == 8)
  assert(ni64.leading_ones() == 64 && ni64.trailing_ones() == 64 && ni64.count_ones() == 64)
  val x8: u8 = 0xB1
  assert(x8.reverse_bits() == 0x8D && x8.reverse_bits().reverse_bits() == x8)
  assert(x8.rotate_left(0) == x8 && x8.rotate_right(8) == x8 && x8.rotate_left(1) == 0x63)
  val x64: u64 = 0x0123456789ABCDEF
  assert(x64.swap_bytes() == 0xEFCDAB8967452301)
  assert(x64.reverse_bits() == 0xF7B3D591E6A2C480)
  return 1
}
`,
        "utf8",
      );
      assertDualPass(dir, sharedCache, f, "entry", 1n, sanFlags);
    });

    // 4. C-02/C-03 浮点 FMA 单舍入与 round_ties_even 逐位对拍 + -O2 防 -ffp-contract 对照探针（核对项 8）
    runCase("P42_C02_C03_fma_ties_even_and_fp_contract_control_O2", () => {
      const dir = mkdtempSync(join(rootTmp, "c02-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn entry() -> i64 {
  // 1) a = 1 + 2^-52, b = 1 - 2^-52
  val a: f64 = f64.from_bits(0x3FF0000000000001)
  val b: f64 = f64.from_bits(0x3FEFFFFFFFFFFFFE)
  val fma_v: f64 = a.mul_add(b, -1.0)
  // 单舍入精确得 -2^-104 (0xB970000000000000)
  assert(fma_v.to_bits() == 0xB970000000000000)
  // 核对项 8 对照探针：普通 (a * b) + (-1.0) 即使在 Clang -O2 下也必须保持双舍入得 0.0
  val plain_v: f64 = (a * b) + (-1.0)
  assert(plain_v.to_bits() == 0)

  // 2) 中间乘积溢出抵消：MAX.mul_add(2.0, -MAX) == MAX
  val cancel: f64 = f64.MAX.mul_add(2.0, -f64.MAX)
  assert(cancel.to_bits() == f64.MAX.to_bits())

  // 3) 负零符号律
  val neg0: f64 = f64.from_bits(0x8000000000000000)
  assert(neg0.mul_add(0.0, neg0).to_bits() == 0x8000000000000000)
  assert((0.0).mul_add(0.0, neg0).to_bits() == 0)

  // 4) f32 FMA 与 round_ties_even
  val a32: f32 = f32.from_bits(0x3F800001)
  val b32: f32 = f32.from_bits(0x3F7FFFFE)
  assert(a32.mul_add(b32, -1.0).to_bits() == 0xA8800000)
  assert(((a32 * b32) + (-1.0)).to_bits() == 0)

  // 5) round_ties_even 银行家舍入与 -0.0 保留
  assert((2.5).round_ties_even() == 2.0)
  assert((3.5).round_ties_even() == 4.0)
  assert((-2.5).round_ties_even() == -2.0)
  assert((-3.5).round_ties_even() == -4.0)
  assert((0.5).round_ties_even().to_bits() == 0)
  assert((-0.5).round_ties_even().to_bits() == 0x8000000000000000)
  assert((-0.4).round_ties_even().to_bits() == 0x8000000000000000)
  val f32_neg_half: f32 = -0.5
  assert(f32_neg_half.round_ties_even().to_bits() == 0x80000000)
  return 1
}
`,
        "utf8",
      );
      // 同时验证 Debug + ASan/UBSan 与 Release (-O2) 两档！
      assertDualPass(dir, sharedCache, f, "entry", 1n, sanFlags, false);
      assertDualPass(dir, sharedCache, f, "entry", 1n, undefined, true);
    });

    // 5. C-04/C-05/C-06/C-08 多字链式算术、overflowing 全家桶与类型集泛型双端对拍
    runCase("P42_C04_C05_C06_C08_multiword_overflowing_and_typesets_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "c04-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn mul_add_gen<T: Float>(a: T, b: T, c: T) -> T {
  return a.mul_add(b, c).round_ties_even()
}
fn add_2word<T: UnsignedInt>(a0: T, a1: T, b0: T, b1: T) -> (T, T, bool) {
  val (s0, c0): (T, bool) = a0.carrying_add(b0, false)
  val (s1, c1): (T, bool) = a1.carrying_add(b1, c0)
  return (s0, s1, c1)
}
fn sub_2word<T: UnsignedInt>(a0: T, a1: T, b0: T, b1: T) -> (T, T, bool) {
  val (d0, br0): (T, bool) = a0.borrowing_sub(b0, false)
  val (d1, br1): (T, bool) = a1.borrowing_sub(b1, br0)
  return (d0, d1, br1)
}
fn wide_mul_gen<T: UnsignedInt>(a: T, b: T) -> (T, T) {
  return a.widening_mul(b)
}
fn abs_ovf_gen<T: SignedInt>(x: T) -> (T, bool) {
  return x.overflowing_abs()
}
fn ovf_sh_gen<T: Int>(x: T, n: u32) -> (T, bool) {
  val (r1, o1): (T, bool) = x.overflowing_shl(n)
  val (r2, o2): (T, bool) = r1.reverse_bits().overflowing_shr(n)
  return (r2, o1 && o2)
}
fn entry() -> i64 {
  // 128 位 (u64.MAX, 1) + (2, u64.MAX) = (1, 1, carry=true)
  val (s0, s1, c): (u64, u64, bool) = add_2word<u64>(u64.MAX, 1, 2, u64.MAX)
  assert(s0 == 1 && s1 == 1 && c)
  val (d0, d1, br): (u64, u64, bool) = sub_2word<u64>(1, 1, 2, 0)
  assert(d0 == u64.MAX && d1 == 0 && !br)
  // P42-Q1=A: (low, high)
  val (lo64, hi64): (u64, u64) = wide_mul_gen<u64>(u64.MAX, u64.MAX)
  assert(lo64 == 1 && hi64 == u64.MAX - 1)
  val (lo8, hi8): (u8, u8) = wide_mul_gen<u8>(255, 255)
  assert(lo8 == 1 && hi8 == 254)
  // SignedInt overflowing_abs
  val (ai8, ao8): (i8, bool) = abs_ovf_gen<i8>(i8.MIN)
  assert(ai8 == i8.MIN && ao8)
  val (ai64, ao64): (i64, bool) = abs_ovf_gen<i64>(-99)
  assert(ai64 == 99 && !ao64)
  // Float generic
  assert(mul_add_gen<f64>(1.5, 2.0, -0.5) == 2.0)
  assert(mul_add_gen<f32>(1.5, 2.0, 0.5) == 4.0)
  // Int generic overflowing_shl/shr + reverse_bits
  val (shv, sho): (u8, bool) = ovf_sh_gen<u8>(0x81, 8)
  assert(shv == 0x81 && sho)
  return 1
}
`,
        "utf8",
      );
      assertDualPass(dir, sharedCache, f, "entry", 1n, sanFlags);
    });

    // 6. §4.3 连带修复：i8 / i16 负数 wrapping_shr / checked_shr / overflowing_shr 双端一致
    runCase("P42_incidental_narrow_signed_i8_i16_shr_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "shr-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn entry() -> i64 {
  val a8: i8 = -128
  val b8: i8 = -1
  val c8: i8 = -17
  assert(a8.wrapping_shr(1) == -64)
  assert(a8.wrapping_shr(7) == -1)
  assert(a8.wrapping_shr(9) == -64)
  assert(b8.wrapping_shr(3) == -1)
  assert(c8.wrapping_shr(2) == -5)
  assert(a8.checked_shr(1) == -64)
  assert(a8.checked_shr(7) == -1)
  assert(a8.checked_shr(8) == null)
  val (o8v1, o8f1): (i8, bool) = a8.overflowing_shr(1)
  val (o8v2, o8f2): (i8, bool) = a8.overflowing_shr(9)
  assert(o8v1 == -64 && !o8f1)
  assert(o8v2 == -64 && o8f2)

  val a16: i16 = -32768
  val c16: i16 = -1000
  assert(a16.wrapping_shr(1) == -16384)
  assert(a16.wrapping_shr(15) == -1)
  assert(a16.wrapping_shr(17) == -16384)
  assert(c16.wrapping_shr(3) == -125)
  assert(a16.checked_shr(1) == -16384)
  assert(a16.checked_shr(16) == null)
  val (o16v1, o16f1): (i16, bool) = a16.overflowing_shr(1)
  val (o16v2, o16f2): (i16, bool) = a16.overflowing_shr(17)
  assert(o16v1 == -16384 && !o16f1)
  assert(o16v2 == -16384 && o16f2)
  return 1
}
`,
        "utf8",
      );
      assertDualPass(dir, sharedCache, f, "entry", 1n, sanFlags);
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(`std_found_2b_tests：${passed} / ${results.length} 通过（${Date.now() - t0}ms）`);
  }
  return {
    passed,
    failed,
    total: results.length,
    elapsedMs: Date.now() - t0,
    sanitizerUsed: sanFlags !== undefined,
  };
}

if (process.argv[1] !== undefined && process.argv[1].endsWith("std_found_2b_tests.ts")) {
  const summary = runStdFound2bTests(false);
  if (summary.failed > 0) process.exit(1);
}
