// ============================================================================
// tests/c99/d491_const_recv_method_tests —— D491 C99 常量/无载变体接收者方法分派与实参单次求值回归套件
//
// 依据：docs/handoff/T-20261216-d491-c99-const-recv-method.md §2.1–§2.2；
//       docs/ledger/compiler.md#d491。
// 覆盖：64 位（targetPtrBytes: 8）jrt ↔ C99 原生双端实跑（含 auditLiveAllocs == 0）
//       与 32 位（targetPtrBytes: 4）单态化 + C99 代码生成校验：
//   1. 模块常量作接收者（用户扩展 Trait 方法、内建实例方法 abs/clamp、链式调用 PI.to_degrees().approx_eq）；
//   2. 跨模块限定常量作接收者（import pkg.m 的 m.PI.to_degrees() 与 import pkg.m.{PI} 的 PI.to_degrees()）；
//   3. 标量/结构体关联常量作接收者（f64.MAX / i64.MAX / isize.MAX 64+32 位 / S.K 调扩展 Trait 与固有实例方法）；
//   4. 枚举无载变体与错误无载变体作接收者（Ordering.Less / Mode.Fast.code() / MyErr.NotFound.message() / .to_any_error()）；
//   5. 实参单次求值防退化锁（PI.clamp(bump_lo(), bump_hi()) / f64.MAX.clamp(...) / PI.add_scaled(bump()) 精确计数 1 次）；
//   6. 结构体/元组常量字段访问（emit_agg.ts：ORIGIN.x / ORIGIN.sum() / PAIR.p0 / S.ORIGIN.x / 跨模块 m.ORIGIN.x）；
//   7. 反向守护（Vec.new / String.from_str / BumpArena.new / T.default / T.mk / i64.mk / isize.mk / Enum.Payload / Err.Code 与 UNKNOWN_STATIC_CALL / UNKNOWN_STATIC_MEMBER 失败关闭）；
//   8. 32 位代码生成校验（const / isize.MAX / 无载变体接收者 / 常量字段访问在 targetPtrBytes: 4 零错误生成）；
//   9. 配对 .jni 蓝图契约（requires / ensures 中使用模块常量作接收者调方法与读结构体常量字段，兜底未定型 AST）。
//
// 既可独立运行：`cd compiler && node tests/c99/d491_const_recv_method_tests.ts`
// 亦导出 `runD491ConstRecvMethodTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T23）。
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
  C99CodegenError,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import type { CallExpr, FieldExpr, FnDecl, ReturnStmt } from "../../src/core/ast.ts";

export interface D491TestSummary {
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

export function runD491ConstRecvMethodTests(quiet = false): D491TestSummary {
  const t0 = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), "jenny_d491_const_recv_"));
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
    // 1. 模块常量作接收者：扩展 Trait 方法、内建实例方法与链式调用
    // -----------------------------------------------------------------------
    runCase("1 模块常量作接收者：PI.to_degrees().approx_eq(...) 与 PI.abs()/NEG_PI.abs()", () => {
      const src = [
        "const PI: f64 = 3.141592653589793",
        "const NEG_PI: f64 = -3.141592653589793",
        "trait FloatMathExt {",
        "  fn to_degrees(self) -> f64",
        "  fn approx_eq(self, other: f64, eps: f64) -> bool",
        "}",
        "impl FloatMathExt for f64 {",
        "  pub fn to_degrees(self) -> f64 { return self * (180.0 / PI) }",
        "  pub fn approx_eq(self, other: f64, eps: f64) -> bool { return (self - other).abs() <= eps }",
        "}",
        "fn main() -> i64 {",
        "  var acc: i64 = 0",
        "  if PI.to_degrees().approx_eq(180.0, 1e-12) { acc = acc + 100 }",
        "  if NEG_PI.abs().approx_eq(PI, 1e-12) { acc = acc + 20 }",
        "  val c: f64 = PI.clamp(0.0, 3.0)",
        "  if c.approx_eq(3.0, 1e-12) { acc = acc + 3 }",
        "  return acc",
        "}",
      ].join("\n");
      const file = join(tmp, "c1_mod_const.jn");
      writeFileSync(file, src, "utf8");
      runDual64(tmp, cacheDir, "c1", file, 123n);
    });

    // -----------------------------------------------------------------------
    // 2. 跨模块限定常量作接收者（import pkg.m 与 import pkg.m.{TAU}）
    // -----------------------------------------------------------------------
    runCase("2 跨模块限定常量作接收者：m.PI.to_deg() 与直接导入 TAU.to_deg()", () => {
      const pkgDir = join(tmp, "c2_pkg");
      mkdirSync(join(pkgDir, "src"), { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), '[package]\nname = "d491_xmod"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(pkgDir, "src", "m.jni"),
        [
          "```jenny_decl",
          "module m",
          "pub const PI: f64 = 3.141592653589793",
          "pub const TAU: f64 = 6.283185307179586",
          "pub trait AngleExt {",
          "  fn to_deg(self) -> f64",
          "  fn near(self, target: f64) -> bool",
          "}",
          "impl AngleExt for f64 {",
          "  pub fn to_deg(self) -> f64",
          "  pub fn near(self, target: f64) -> bool",
          "}",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "m.jn"),
        [
          "module m",
          "impl AngleExt for f64 {",
          "  pub fn to_deg(self) -> f64 { return self * (180.0 / PI) }",
          "  pub fn near(self, target: f64) -> bool { return (self - target).abs() <= 1e-9 }",
          "}",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(pkgDir, "src", "main.jn");
      writeFileSync(
        mainFile,
        [
          "import d491_xmod.m",
          "import d491_xmod.m.{TAU, AngleExt}",
          "fn main() -> i64 {",
          "  var acc: i64 = 0",
          "  if m.PI.to_deg().near(180.0) { acc = acc + 100 }",
          "  if TAU.to_deg().near(360.0) { acc = acc + 20 }",
          "  if m.PI.clamp(0.0, 2.0).near(2.0) { acc = acc + 3 }",
          "  return acc",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "c2", mainFile, 123n);
    });

    // -----------------------------------------------------------------------
    // 3. 标量/结构体关联常量作接收者（f64.MAX / i64.MAX / isize.MAX / S.K）
    // -----------------------------------------------------------------------
    runCase("3 标量与结构体关联常量作接收者：f64.MAX / i64.MAX / isize.MAX / S.K（64+32 位）", () => {
      const src = [
        "trait FloatCheck { fn is_pos_huge(self) -> bool }",
        "impl FloatCheck for f64 {",
        "  pub fn is_pos_huge(self) -> bool { return self > 1e100 }",
        "}",
        "trait IntTag { fn tag_val(self) -> i64 }",
        "impl IntTag for i64 {",
        "  pub fn tag_val(self) -> i64 { return if self > 0 { 64 } else { 0 } }",
        "}",
        "impl IntTag for i32 {",
        "  pub fn tag_val(self) -> i64 { return if self > 0 { 32 } else { 0 } }",
        "}",
        "struct Metric { v: i64 }",
        "impl Metric {",
        "  pub const BASE: Metric = Metric { v: 7 }",
        "  pub fn doubled(self) -> i64 { return self.v * 2 }",
        "}",
        "trait MetricExt { fn plus_ten(self) -> i64 }",
        "impl MetricExt for Metric {",
        "  pub fn plus_ten(self) -> i64 { return self.v + 10 }",
        "}",
        "fn main() -> i64 {",
        "  var acc: i64 = 0",
        "  if f64.MAX.is_pos_huge() { acc = acc + 1000 }",
        "  acc = acc + i64.MAX.tag_val()",
        "  acc = acc + isize.MAX.tag_val()",
        "  acc = acc + Metric.BASE.doubled()",
        "  acc = acc + Metric.BASE.plus_ten()",
        "  return acc",
        "}",
      ].join("\n");
      const file = join(tmp, "c3_assoc_const.jn");
      writeFileSync(file, src, "utf8");
      // 64 位：1000 + 64 + 64 + 14 + 17 = 1159
      runDual64(tmp, cacheDir, "c3", file, 1159n);
      // 32 位代码生成零错误
      checkAndGenC99(file, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 4. 枚举无载变体与错误无载变体作接收者
    // -----------------------------------------------------------------------
    runCase("4 枚举/错误无载变体作接收者：Ordering.Less / Mode.Fast.code() / MyErr.NotFound.message() / .to_any_error()", () => {
      const src = [
        "trait OrdRank { fn rank(self) -> i64 }",
        "impl OrdRank for Ordering {",
        "  pub fn rank(self) -> i64 {",
        "    return match self {",
        "      Ordering.Less -> 1",
        "      Ordering.Equal -> 2",
        "      Ordering.Greater -> 3",
        "    }",
        "  }",
        "}",
        "struct Fast { v: i64 }",
        "enum Mode { Fast, Safe }",
        "impl Mode {",
        "  pub fn code(self) -> i64 {",
        "    return match self {",
        "      Mode.Fast -> 10",
        "      Mode.Safe -> 20",
        "    }",
        "  }",
        "}",
        "error MyErr { NotFound, Code(i64) }",
        "fn main() -> i64 {",
        "  var acc: i64 = 0",
        "  acc = acc + Ordering.Less.rank() + Ordering.Greater.rank()",
        "  acc = acc + Mode.Fast.code() + Mode.Safe.code()",
        "  val msg: String = MyErr.NotFound.message()",
        "  if msg.len() > 0 { acc = acc + 100 }",
        "  val ae: AnyError = MyErr.NotFound.to_any_error()",
        "  if ae.message().len() > 0 { acc = acc + 200 }",
        "  return acc",
        "}",
      ].join("\n");
      const file = join(tmp, "c4_unit_variant.jn");
      writeFileSync(file, src, "utf8");
      // (1 + 3) + (10 + 20) + 100 + 200 = 334
      runDual64(tmp, cacheDir, "c4", file, 334n);
      checkAndGenC99(file, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 5. 实参单次求值防退化锁（防 2b 落空回退 2c 二次求值副作用实参）
    // -----------------------------------------------------------------------
    runCase("5 实参单次求值锁：PI.clamp(bump_lo(), bump_hi()) / f64.MAX.clamp(...) / PI.add_scaled(bump()) 精确求值 1 次", () => {
      // 5a：纯内建实例方法（不触发 MISSING_SELF_RECV，直接锁定 2b 落空二次求值漏洞）
      const srcBuiltin = [
        "const PI: f64 = 3.141592653589793",
        "struct Counter { n: i64 }",
        "impl Counter {",
        "  fn bump_f(mut self, v: f64) -> f64 {",
        "    self.n = self.n + 1",
        "    return v",
        "  }",
        "}",
        "fn main() -> i64 {",
        "  var c: Counter = Counter { n: 0 }",
        "  val r1: f64 = PI.clamp(c.bump_f(0.0), c.bump_f(2.5))",
        "  val r2: f64 = f64.MAX.clamp(c.bump_f(1.0), c.bump_f(10.0))",
        "  var ok_sum: i64 = 0",
        "  if (r1 - 2.5).abs() <= 1e-12 { ok_sum = ok_sum + 100 }",
        "  if (r2 - 10.0).abs() <= 1e-12 { ok_sum = ok_sum + 200 }",
        "  return ok_sum + c.n",
        "}",
      ].join("\n");
      const fileBuiltin = join(tmp, "c5a_single_eval_builtin.jn");
      writeFileSync(fileBuiltin, srcBuiltin, "utf8");
      // 若 2b 提前求值实参再回退 2c，c.n 会翻倍成 8；正确应为 4，总计 304
      runDual64(tmp, cacheDir, "c5a", fileBuiltin, 304n);

      // 5b：叠加用户扩展 Trait 方法（同时锁住实例分派与单次求值）
      const srcExt = [
        "const PI: f64 = 3.141592653589793",
        "struct Counter { n: i64 }",
        "impl Counter {",
        "  fn bump_f(mut self, v: f64) -> f64 {",
        "    self.n = self.n + 1",
        "    return v",
        "  }",
        "}",
        "trait FloatScale { fn add_scaled(self, delta: f64) -> f64 }",
        "impl FloatScale for f64 {",
        "  pub fn add_scaled(self, delta: f64) -> f64 { return self + delta }",
        "}",
        "fn main() -> i64 {",
        "  var c: Counter = Counter { n: 0 }",
        "  val r1: f64 = PI.clamp(c.bump_f(0.0), c.bump_f(2.5))",
        "  val r2: f64 = f64.MAX.clamp(c.bump_f(1.0), c.bump_f(10.0))",
        "  val r3: f64 = PI.add_scaled(c.bump_f(0.5))",
        "  var ok_sum: i64 = 0",
        "  if (r1 - 2.5).abs() <= 1e-12 { ok_sum = ok_sum + 100 }",
        "  if (r2 - 10.0).abs() <= 1e-12 { ok_sum = ok_sum + 200 }",
        "  if (r3 - (PI + 0.5)).abs() <= 1e-12 { ok_sum = ok_sum + 300 }",
        "  return ok_sum + c.n",
        "}",
      ].join("\n");
      const fileExt = join(tmp, "c5b_single_eval_ext.jn");
      writeFileSync(fileExt, srcExt, "utf8");
      runDual64(tmp, cacheDir, "c5b", fileExt, 605n);
    });

    // -----------------------------------------------------------------------
    // 6. 结构体/元组常量字段访问（emit_agg.ts 同步收口：本地、关联常量与跨模块）
    // -----------------------------------------------------------------------
    runCase("6 结构体/元组常量字段访问：ORIGIN.x / ORIGIN.sum() / PAIR.p0 / S.ORIGIN.x / m.ORIGIN.x", () => {
      const pkgDir = join(tmp, "c6_pkg");
      mkdirSync(join(pkgDir, "src"), { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), '[package]\nname = "d491_agg"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(pkgDir, "src", "m.jni"),
        [
          "```jenny_decl",
          "module m",
          "pub struct Point { pub x: i64, pub y: i64 }",
          "impl Point {",
          "  pub fn sum(self) -> i64",
          "}",
          "pub const ORIGIN: Point = Point { x: 3, y: 4 }",
          "pub const PAIR: (i64, i64) = (10, 20)",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(pkgDir, "src", "m.jn"),
        [
          "module m",
          "impl Point {",
          "  pub fn sum(self) -> i64 { return self.x + self.y }",
          "}",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(pkgDir, "src", "main.jn");
      writeFileSync(
        mainFile,
        [
          "import d491_agg.m",
          "import d491_agg.m.{Point, ORIGIN, PAIR}",
          "struct Holder { tag: i64 }",
          "impl Holder {",
          "  const REF_PT: Point = Point { x: 5, y: 6 }",
          "  const Point: Point = Point { x: 7, y: 8 }",
          "}",
          "fn main() -> i64 {",
          "  val a: i64 = ORIGIN.x + ORIGIN.y + ORIGIN.sum()",
          "  val b: i64 = m.ORIGIN.x + m.ORIGIN.sum()",
          "  val c: i64 = PAIR.p0 + PAIR.p1 + m.PAIR.p1",
          "  val d: i64 = Holder.REF_PT.x + Holder.REF_PT.y + Holder.REF_PT.sum() + Holder.Point.x",
          "  return a + b + c + d",
          "}",
        ].join("\n"),
        "utf8",
      );
      // a = 3+4+7 = 14; b = 3+7 = 10; c = 10+20+20 = 50; d = 5+6+11+7 = 29 => 103
      runDual64(tmp, cacheDir, "c6", mainFile, 103n);
      checkAndGenC99(mainFile, 4, "main");
    });

    // -----------------------------------------------------------------------
    // 7. 反向守护：静态调用零退化 + UNKNOWN_STATIC_CALL / UNKNOWN_STATIC_MEMBER 失败关闭
    // -----------------------------------------------------------------------
    runCase("7 反向守护：Vec/String/BumpArena/T.default/T.mk/i64.mk/isize.mk/Enum.Payload/Err.Code 与静态失败关闭", () => {
      const src = [
        "trait Mk { fn mk(v: Self) -> Self }",
        "impl Mk for i64 { pub fn mk(v: Self) -> Self { return v + 1 } }",
        "impl Mk for i32 { pub fn mk(v: Self) -> Self { return v + 1 } }",
        "struct Boxed { v: i64 }",
        "impl Boxed { pub fn new(v: i64) -> Boxed { return Boxed { v: v } } }",
        "impl Default for Boxed { pub fn default() -> Boxed { return Boxed { v: 40 } } }",
        "impl Mk for Boxed { pub fn mk(v: Boxed) -> Boxed { return Boxed { v: v.v + 2 } } }",
        "enum Shape { Unit, Val(i64) }",
        "error Bad { Missing, Code(i64) }",
        "fn make_def<T: Default>() -> T { return T.default() }",
        "fn make_via<T: Mk>(x: T) -> T { return T.mk(x) }",
        "fn main() -> i64 {",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(5)",
        "  val s: String = String.from_str(\"abc\")",
        "  val ba: BumpArena = BumpArena.new(isize { 64 })",
        "  val ar: arena str = ba.alloc_str(\"hello\")",
        "  val d: Boxed = make_def()",
        "  val b1: Boxed = Boxed.new(3)",
        "  val b2: Boxed = make_via(b1)",
        "  val k1: i64 = i64.mk(6)",
        "  val k2: isize = isize.mk(isize { 8 })",
        "  val sh: Shape = Shape.Val(11)",
        "  val sh_v: i64 = match sh {",
        "    Shape.Unit -> 0",
        "    Shape.Val(x) -> x",
        "  }",
        "  val e: Bad = Bad.Code(9)",
        "  val e_ok: i64 = if e.message().len() > 0 { 1 } else { 0 }",
        "  val ar_v: i64 = if ar != null { 10 } else { 0 }",
        "  return v.len().as<i64>() + s.len().as<i64>() + ar_v + d.v + b2.v + k1 + k2.as<i64>() + sh_v + e_ok",
        "}",
      ].join("\n");
      const file = join(tmp, "c7_static_guard.jn");
      writeFileSync(file, src, "utf8");
      // 1 + 3 + 10 + 40 + 5 + 7 + 9 + 11 + 1 = 87
      runDual64(tmp, cacheDir, "c7", file, 87n);
      checkAndGenC99(file, 4, "main");

      // 失败关闭守护：手工构造未知静态调用/未知静态成员 AST，确认仍抛 UNKNOWN_STATIC_CALL / UNKNOWN_STATIC_MEMBER
      const fcSrc = [
        "struct S { x: i64 }",
        "impl S { pub fn new() -> S { return S { x: 1 } } }",
        "fn main() -> i64 { val s: S = S.new(); return s.x }",
      ].join("\n");
      const fcFile = join(tmp, "c7_fc_call.jn");
      writeFileSync(fcFile, fcSrc, "utf8");
      const prepCall = prepareCheckedCoreProgram(fcFile, { targetPtrBytes: 8 });
      assert.equal(prepCall.totalErrors, 0);
      const mainDeclCall = prepCall.coreFiles[0]!.items.find((it): it is FnDecl => it.kind === "FnDecl" && it.name === "main")!;
      const bindStmt = mainDeclCall.body!.stmts[0]!;
      assert.equal(bindStmt.kind, "ValStmt");
      const callExpr = bindStmt.value as CallExpr;
      (callExpr.callee as { name: string }).name = "no_such_static_fn";
      assert.throws(
        () =>
          generateC99Program(
            { files: prepCall.coreFiles, entryFile: fcFile, targetPtrBytes: 8 },
            { entryMode: { kind: "fn", fnName: "main" } },
          ),
        (err: unknown) => err instanceof C99CodegenError && err.code === "UNKNOWN_STATIC_CALL",
        "未知静态调用应抛 UNKNOWN_STATIC_CALL 失败关闭",
      );

      const fcMemSrc = [
        "struct S { x: i64 }",
        "impl S { pub const K: i64 = 1 }",
        "fn main() -> i64 { return S.K }",
      ].join("\n");
      const fcMemFile = join(tmp, "c7_fc_mem.jn");
      writeFileSync(fcMemFile, fcMemSrc, "utf8");
      const prepMem = prepareCheckedCoreProgram(fcMemFile, { targetPtrBytes: 8 });
      assert.equal(prepMem.totalErrors, 0);
      const mainDeclMem = prepMem.coreFiles[0]!.items.find((it): it is FnDecl => it.kind === "FnDecl" && it.name === "main")!;
      const retStmt = mainDeclMem.body!.stmts[0] as ReturnStmt;
      const fldExpr = retStmt.value as FieldExpr;
      (fldExpr as { name: string }).name = "NO_SUCH_MEMBER";
      assert.throws(
        () =>
          generateC99Program(
            { files: prepMem.coreFiles, entryFile: fcMemFile, targetPtrBytes: 8 },
            { entryMode: { kind: "fn", fnName: "main" } },
          ),
        (err: unknown) => err instanceof C99CodegenError && err.code === "UNKNOWN_STATIC_MEMBER",
        "未知静态成员应抛 UNKNOWN_STATIC_MEMBER 失败关闭",
      );
    });

    // -----------------------------------------------------------------------
    // 8. 32 位代码生成综合校验（const / isize.MAX / 无载变体 / 结构体常量字段）
    // -----------------------------------------------------------------------
    runCase("8 32 位代码生成综合校验：targetPtrBytes=4 覆盖 const / isize.MAX / 无载变体 / 常量字段", () => {
      const src = [
        "const PI: f64 = 3.141592653589793",
        "struct Pt { x: isize, y: isize }",
        "const P0: Pt = Pt { x: isize { 3 }, y: isize { 4 } }",
        "trait FExt { fn twice(self) -> f64 }",
        "impl FExt for f64 { pub fn twice(self) -> f64 { return self * 2.0 } }",
        "trait IExt { fn is_pos(self) -> bool }",
        "impl IExt for i32 { pub fn is_pos(self) -> bool { return self > 0 } }",
        "impl IExt for i64 { pub fn is_pos(self) -> bool { return self > 0 } }",
        "enum Flag { On, Off }",
        "impl Flag {",
        "  pub fn bit(self) -> i64 {",
        "    return match self {",
        "      Flag.On -> 1",
        "      Flag.Off -> 0",
        "    }",
        "  }",
        "}",
        "fn main() -> i64 {",
        "  var r: i64 = 0",
        "  if PI.twice() > 6.0 { r = r + 1 }",
        "  if isize.MAX.is_pos() { r = r + 2 }",
        "  r = r + Flag.On.bit() + P0.x.as<i64>() + P0.y.as<i64>()",
        "  return r",
        "}",
      ].join("\n");
      const file = join(tmp, "c8_bits32.jn");
      writeFileSync(file, src, "utf8");
      const { gen: gen32 } = checkAndGenC99(file, 4, "main");
      assert.ok(gen32.cSource.length > 0, "32 位 C99 源码应非空");
      runDual64(tmp, cacheDir, "c8", file, 11n);
    });

    // -----------------------------------------------------------------------
    // 9. 配对 .jni 蓝图契约兜底（requires/ensures 表达式未挂 e.ty 时仍正确识别模块常量接收者）
    // -----------------------------------------------------------------------
    runCase("9 配对 .jni 蓝图契约：requires/ensures 中模块常量接收者调方法与常量结构体字段访问", () => {
      const bpDir = join(tmp, "c9_bp");
      mkdirSync(bpDir, { recursive: true });
      const jniFile = join(bpDir, "angle.jni");
      const jnFile = join(bpDir, "angle.jn");
      writeFileSync(
        jniFile,
        [
          "# angle",
          "",
          "```jenny_decl",
          "pub const PI: f64 = 3.141592653589793",
          "pub struct Limit { pub hi: i64 }",
          "pub const LIM: Limit = Limit { hi: 10 }",
          "pub trait AngleCheck {",
          "  fn half(self) -> f64",
          "}",
          "impl AngleCheck for f64 {",
          "  pub fn half(self) -> f64",
          "}",
          "pub fn check_angle(x: i64) -> i64",
          "  requires PI.half() > 1.0",
          "  requires x <= LIM.hi",
          "  ensures result == x + LIM.hi",
          "pub fn main() -> i64",
          "  ensures result == 15",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jnFile,
        [
          "impl AngleCheck for f64 {",
          "  pub fn half(self) -> f64 { return self * 0.5 }",
          "}",
          "pub fn check_angle(x: i64) -> i64 { return x + LIM.hi }",
          "pub fn main() -> i64 { return check_angle(5) }",
        ].join("\n"),
        "utf8",
      );
      runDual64(tmp, cacheDir, "c9", jnFile, 15n);
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`d491_const_recv_method_tests：${passed} / ${passed + failed} 通过（${elapsedMs} ms）`);
  }
  return { passed, failed, total: passed + failed, elapsedMs };
}

const isDirectMain =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectMain) {
  const s = runD491ConstRecvMethodTests(false);
  if (s.failed > 0) process.exit(1);
}
