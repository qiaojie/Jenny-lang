// ============================================================================
// tests/c99/p23b_p39_2_iter_fn_tests —— P-23b v1.2 用户 iter fn / yield 与 P39-2 into_iterate 双后端回归套件
//
// 覆盖：
//   - T20_1：P1/P2 单 yield 隐式/显式、二元 iter fn、泛型 RingBuf<T> 与泛型调用方 fn sum<T: Int>；
//   - T20_2：m >= 2 多 yield 控制流（break / continue / return / raise / ?）与三层嵌套带标签跳转（3->1 / 4->0 / 5->3->1）；
//   - T20_3：P3 消费迭代（Vec / [N]T / InlineBuf / 用户 Bag.into_iterate 隐式与显式）与 D476 提前 return ASan/LSan 零泄漏；
//   - T20_4：for own（InlineBuf / Vec / 用户 into_iterate）中途故障拆栈双端零泄漏；
//   - T20_5：gc 路径 P4 只读通过、N6 别名写回双端报 RUNTIME_BORROW_VIOLATION，以及 MODE=3 强 gc 元素 for own；
//   - T20_6：跨模块 pub iter fn 引用定义模块私有自由函数与私有方法，验证 <mod>.h 零污染与 <mod>.iter.internal.h 按需生成且多 TU 链接通过；
//   - T20_7：m=0 空 iter fn 与 iter fn 委托调用多 yield iter fn 的早停传播；
//   - T20_8：32 位目标（targetPtrBytes: 4）检查与 C99 生成，以及 tyCoverageGaps 隐式 for 源节点定型守卫（第 0 步核对补充 #1a / 返工 F3）；
//   - T20_9：单 yield 直联嵌套委托三场景（单 yield 委托链、iter fn 内隐式协议 for 条件 yield、多 yield 包单 yield，返工 F1）；
//   - T20_10：含顶层自由 iter fn 的文件在 C99 all_fns 与 jrt --all 双端均排除 iter fn 入口（返工 F2）；
//   - T20_11：跨模块三层嵌套委托外提（lib 私有单 yield base → Ring.iterate → pub twice_each）的 TU 归属与公共头隔离（返工 F4）；
//   - T20_12：函数/展开边界收拢正交矩阵 {closure, nested iter, hoisted body, direct-inline body} × {return, raise/?, break, continue} × {jrt, C99}（返工轮 3 F5）。
// 既可独立运行：`cd compiler && node tests/c99/p23b_p39_2_iter_fn_tests.ts`
// 亦导出 `runP23bP392IterFnTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T20）。
// 约束：零模块级可变状态（E37 安全）；不引用 docs/tests/ 目录。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import type { ForStmt, Stmt } from "../../src/core/ast.ts";
import { tyCoverageGaps } from "../../src/verify/ty_coverage.ts";

export interface P23bP392TestSummary {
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

function runDualInt(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: bigint,
  opts?: { readonly sanitize?: readonly ("address" | "undefined")[]; readonly auditGc?: boolean },
): ReturnType<typeof generateC99Program> {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
  let rv: unknown;
  const out = runOne(ld, fnName, () => {
    rv = f();
    return rv as never;
  });
  assert.equal(out.kind, "pass", `jrt ${fnName} 失败：${out.kind} ${out.detail}`);
  const jrtVal = unwrapJrtInt(rv);
  assert.equal(jrtVal, expected, `jrt ${fnName} 返回 ${jrtVal}，期望 ${expected}`);

  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: 8,
    },
    { entryMode: { kind: "fn", fnName }, auditAlloc: true, auditGc: opts?.auditGc ?? false },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_${fnName}${exeExt}`),
    cacheDir,
    ...(opts?.sanitize !== undefined ? { sanitizers: [...opts.sanitize] } : {}),
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.equal(run.exitCode, 0, `C99 ${fnName} 退出码 ${run.exitCode}：stdout=${run.stdout} stderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 活块泄漏：${run.stderr}`);
  const c99Val = BigInt(run.stdout.trim());
  assert.equal(c99Val, expected, `C99 ${fnName} 返回 ${c99Val}，期望 ${expected}`);
  assert.equal(jrtVal, c99Val, `双端分叉 ${fnName}：jrt=${jrtVal} vs c99=${c99Val}`);
  return gen;
}

function runDualFault(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expectedFault: string,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
  const out = runOne(ld, fnName, () => f() as never);
  assert.equal(out.kind, "fault", `jrt ${fnName} 期望 fault(${expectedFault})，实际 ${out.kind} ${out.detail}`);
  assert.ok(out.detail.includes(expectedFault), `jrt ${fnName} 故障码不符：${out.detail}`);

  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: 8,
    },
    { entryMode: { kind: "all_fns" }, auditAlloc: true },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_fault_${fnName}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.ok(
    run.stdout.includes(`${fnName} => fault(${expectedFault})`),
    `C99 ${fnName} 期望 fault(${expectedFault})，实得 stdout=${run.stdout} stderr=${run.stderr}`,
  );
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 故障拆栈活块泄漏：${run.stderr}`);
}

export function runP23bP392IterFnTests(quiet = false): P23bP392TestSummary {
  const t0 = Date.now();
  detectC99Toolchain();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny_p23b_p39_2_"));
  const cacheDir = defaultC99TestCacheDir();
  mkdirSync(cacheDir, { recursive: true });

  let passed = 0;
  let failed = 0;
  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (e) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  try {
    // 1. P1 / P2：单 yield 隐式与显式、二元 iter fn、泛型容器与泛型调用方 fn sum<T: Int>
    runCase("T20_1_P1_P2_single_binary_and_generic_caller", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_1_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct RingBuf<T: NonView> {",
          "  data: Vec<T>,",
          "}",
          "impl<T: NonView> RingBuf<T> {",
          "  iter fn iterate(self) -> T {",
          "    var i: isize = 0",
          "    while i < self.data.len() {",
          "      yield self.data[i]",
          "      i = i + 1",
          "    }",
          "  }",
          "  iter fn pairs(self) -> (isize, T) {",
          "    var i: isize = 0",
          "    while i < self.data.len() {",
          "      yield (i, self.data[i])",
          "      i = i + 1",
          "    }",
          "  }",
          "}",
          "fn sum_generic<T: Int>(r: RingBuf<T>, zero: T) -> T {",
          "  var acc: T = zero",
          "  for x in r {",
          "    acc = acc + x",
          "  }",
          "  return acc",
          "}",
          "fn run() -> i64 {",
          "  var d: Vec<i64> = Vec.new()",
          "  d.push(10)",
          "  d.push(20)",
          "  d.push(30)",
          "  val r = RingBuf<i64> { data: own d }",
          "  val gsum: i64 = sum_generic<i64>(r, 0)",
          "  var psum: i64 = 0",
          "  for idx, v in r.pairs() {",
          "    if idx == 1 { continue }",
          "    psum = psum + (idx.as<i64>() + 1) * v",
          "  }",
          "  return gsum * 1000 + psum",
          "}",
        ].join("\n"),
        "utf8",
      );
      // gsum = 60, psum = 1*10 + 3*30 = 100 => 60100
      runDualInt(dir, cacheDir, f, "run", 60100n);
    });

    // 2. m >= 2 多 yield 控制流：break / continue / return / raise / ? 与三层嵌套带标签控制码平移（3->1 / 4->0 / 5->3->1）
    runCase("T20_2_multi_yield_control_flow_and_3level_nested_labels", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_2_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "error MyErr { Boom }",
          "iter fn triple(a: i64, b: i64, c: i64) -> i64 {",
          "  yield a",
          "  yield b",
          "  yield c",
          "}",
          "fn test_propagate(fail_at: i64) -> i64 ! MyErr {",
          "  var acc: i64 = 0",
          "  for x in triple(10, 20, 30) {",
          "    if x == fail_at {",
          "      raise MyErr.Boom",
          "    }",
          "    acc = acc + x",
          "  }",
          "  return acc",
          "}",
          "fn helper_opt(x: i64) -> i64? {",
          "  if x == 20 { return null }",
          "  return x",
          "}",
          "fn test_opt_prop() -> i64? {",
          "  var acc: i64 = 0",
          "  for x in triple(10, 20, 30) {",
          "    val v: i64 = helper_opt(x)?",
          "    acc = acc + v",
          "  }",
          "  return acc",
          "}",
          "fn run() -> i64 {",
          "  var acc: i64 = 0",
          "  // 四层多 yield 嵌套：测试 continue :mid (4->0)、continue :grand (6->4->0)、break :grand (5->3->1) 与外层 :root 保持继续",
          "  :root for r in triple(1, 2, 3) {",
          "    :grand for a in triple(10, 20, 30) {",
          "      :mid for b in triple(100, 200, 300) {",
          "        for c in triple(1, 2, 3) {",
          "          if c == 2 { continue :mid }",
          "          if a == 20 && b == 200 { continue :grand }",
          "          acc = acc + r + a + b + c",
          "          if a == 30 && b == 100 { break :grand }",
          "        }",
          "        acc = acc + 9999",
          "      }",
          "      acc = acc + 8888",
          "    }",
          "    acc = acc + 1",
          "  }",
          "  val r_err: i64 = test_propagate(20) catch _ { 7 }",
          "  val r_ok: i64 = test_propagate(99) catch _ { 0 }",
          "  val r_opt: i64 = test_opt_prop() ?? 5",
          "  return acc * 100 + r_err + r_ok + r_opt",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 每轮 r in {1, 2, 3}:
      //   a=10: b=100(c=1: r+111, c=2 continue :mid), b=200(c=1: r+211), b=300(c=1: r+311) + 8888
      //   a=20: b=100(c=1: r+121), b=200(c=1: continue :grand) -> 跳过 b=300 与 +8888
      //   a=30: b=100(c=1: r+131, break :grand) -> 退出 :grand 但留在 :root，随后 +1
      // 每轮 r 贡献: (5*r + 111+211+311+121+131) + 8888 + 1 = 5*r + 885 + 8889 = 5*r + 9774
      // r=1..3 合计: 5*(1+2+3) + 3*9774 = 30 + 29322 = 29352
      // acc*100 + 7 + 60 + 5 = 2935272
      runDualInt(dir, cacheDir, f, "run", 2935272n);
    });

    // 3. P3 消费迭代（Vec / [N]T / InlineBuf / 用户 Bag.into_iterate 隐式+显式）与 D476 提前 return ASan/LSan 零泄漏
    runCase("T20_3_P3_consuming_into_iterate_and_d476_early_return_asan", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_3_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct Box { v: i64 }",
          "struct Bag { k1: String, v1: i64, k2: String, v2: i64 }",
          "impl Bag {",
          "  iter fn into_iterate(own self) -> (String, i64) {",
          "    yield (own self.k1, self.v1)",
          "    yield (own self.k2, self.v2)",
          "  }",
          "}",
          "fn vec_early() -> i64 {",
          "  var v: Vec<heap Box> = Vec.new()",
          "  v.push(new heap Box { v: 10 })",
          "  v.push(new heap Box { v: 20 })",
          "  v.push(new heap Box { v: 30 })",
          "  for own b in own v {",
          "    if b.v == 20 { return b.v }",
          "  }",
          "  return 0",
          "}",
          "fn arr_early() -> i64 {",
          "  val a: [3]heap Box = [new heap Box { v: 1 }, new heap Box { v: 2 }, new heap Box { v: 3 }]",
          "  for own b in own a {",
          "    if b.v == 2 { return b.v }",
          "  }",
          "  return 0",
          "}",
          "fn ib_early() -> i64 {",
          "  var ib: InlineBuf<heap Box, 4> = InlineBuf.new()",
          "  ib.push(new heap Box { v: 7 })",
          "  ib.push(new heap Box { v: 8 })",
          "  ib.push(new heap Box { v: 9 })",
          "  for own b in own ib {",
          "    if b.v == 8 { return b.v }",
          "  }",
          "  return 0",
          "}",
          "fn bag_early() -> i64 {",
          "  val b = Bag { k1: String.from_str(\"alpha\"), v1: 11, k2: String.from_str(\"beta\"), v2: 22 }",
          "  for own (k, n) in own b {",
          "    return k.len().as<i64>() + n",
          "  }",
          "  return 0",
          "}",
          "fn run() -> i64 {",
          "  val b2 = Bag { k1: String.from_str(\"hi\"), v1: 3, k2: String.from_str(\"!\"), v2: 4 }",
          "  var s: i64 = 0",
          "  for own (k, n) in own b2.into_iterate() {",
          "    s = s + k.len().as<i64>() + n",
          "  }",
          "  return vec_early() + arr_early() + ib_early() + bag_early() + s",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 20 + 2 + 8 + (5+11=16) + (2+3+1+4=10) = 56
      runDualInt(dir, cacheDir, f, "run", 56n, { sanitize: ["address", "undefined"] });
    });

    // 4. for own 中途故障拆栈零泄漏（InlineBuf + Vec + 用户 into_iterate）
    runCase("T20_4_for_own_mid_loop_fault_unwind_zero_leak", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_4_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct Box { v: i64 }",
          "fn fault_ib() -> i64 {",
          "  var ib: InlineBuf<heap Box, 4> = InlineBuf.new()",
          "  ib.push(new heap Box { v: 1 })",
          "  ib.push(new heap Box { v: 0 })",
          "  ib.push(new heap Box { v: 3 })",
          "  var acc: i64 = 0",
          "  for own b in own ib {",
          "    acc = acc + 100 / b.v",
          "  }",
          "  return acc",
          "}",
          "fn fault_vec() -> i64 {",
          "  var v: Vec<heap Box> = Vec.new()",
          "  v.push(new heap Box { v: 1 })",
          "  v.push(new heap Box { v: 0 })",
          "  v.push(new heap Box { v: 3 })",
          "  var acc: i64 = 0",
          "  for own b in own v {",
          "    acc = acc + 100 / b.v",
          "  }",
          "  return acc",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDualFault(dir, cacheDir, f, "fault_ib", "DIVIDE_BY_ZERO");
      runDualFault(dir, cacheDir, f, "fault_vec", "DIVIDE_BY_ZERO");
    });

    // 5. gc 路径 P4 只读通过 + N6 别名写回双端 RUNTIME_BORROW_VIOLATION + MODE=3 强 gc 元素 for own
    runCase("T20_5_gc_P4_N6_and_gc_for_own_drain", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_5_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct Ring { data: Vec<i64> }",
          "impl Ring {",
          "  iter fn items(self) -> i64 {",
          "    var i: isize = 0",
          "    while i < self.data.len() {",
          "      yield self.data[i]",
          "      i = i + 1",
          "    }",
          "  }",
          "}",
          "struct Holder { ring: Ring, total: i64 }",
          "struct Node { v: i64 }",
          "fn p4_ok() -> i64 {",
          "  var d: Vec<i64> = Vec.new()",
          "  d.push(10)",
          "  d.push(20)",
          "  val g: gc Holder = new gc Holder { ring: Ring { data: own d }, total: 0 }",
          "  var acc: i64 = 0",
          "  for x in g.ring.items() {",
          "    acc = acc + x",
          "  }",
          "  return acc",
          "}",
          "fn n6_fault() -> i64 {",
          "  var d: Vec<i64> = Vec.new()",
          "  d.push(10)",
          "  d.push(20)",
          "  val g: gc Holder = new gc Holder { ring: Ring { data: own d }, total: 0 }",
          "  val g2: gc Holder = g",
          "  for x in g.ring.items() {",
          "    g2.total = g2.total + x",
          "  }",
          "  return g.total",
          "}",
          "fn gc_ib_for_own() -> i64 {",
          "  var ib: InlineBuf<gc Node, 4> = InlineBuf.new()",
          "  ib.push(new gc Node { v: 11 })",
          "  ib.push(new gc Node { v: 22 })",
          "  ib.push(new gc Node { v: 33 })",
          "  for own n in own ib {",
          "    if n.v == 22 { return n.v }",
          "  }",
          "  return 0",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDualInt(dir, cacheDir, f, "p4_ok", 30n, { auditGc: true });
      runDualFault(dir, cacheDir, f, "n6_fault", "RUNTIME_BORROW_VIOLATION");
      runDualInt(dir, cacheDir, f, "gc_ib_for_own", 22n, { auditGc: true });
    });

    // 6. 跨模块 pub iter fn 私有符号提升防火墙（P-23b §3.5：<mod>.h 零私有符号，<mod>.iter.internal.h 按需生成且多 TU 链接通过）
    runCase("T20_6_cross_module_pub_iter_fn_firewall", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_6_"));
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "iter_fw"\n`, "utf8");
      writeFileSync(
        join(dir, "ring.jni"),
        [
          "```jenny_decl",
          "module ring",
          "",
          "pub struct Ring {",
          "  data: Vec<i64>,",
          "}",
          "",
          "impl Ring {",
          "  pub fn make(a: i64, b: i64) -> Ring",
          "  pub iter fn scaled(self, factor: i64) -> i64",
          "}",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "ring.jn"),
        [
          "module ring",
          "",
          "fn secret_scale(x: i64, f: i64) -> i64 {",
          "  return x * f + 1",
          "}",
          "",
          "impl Ring {",
          "  pub fn make(a: i64, b: i64) -> Ring {",
          "    var d: Vec<i64> = Vec.new()",
          "    d.push(a)",
          "    d.push(b)",
          "    return Ring { data: own d }",
          "  }",
          "  fn priv_at(self, i: isize) -> i64 {",
          "    return self.data[i]",
          "  }",
          "  pub iter fn scaled(self, factor: i64) -> i64 {",
          "    var i: isize = 0",
          "    while i < self.data.len() {",
          "      yield secret_scale(self.priv_at(i), factor)",
          "      i = i + 1",
          "    }",
          "  }",
          "}",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(dir, "main.jn");
      writeFileSync(
        mainFile,
        [
          "import ring.{Ring}",
          "",
          "fn run() -> i64 {",
          "  val r: Ring = Ring.make(5, 7)",
          "  var s: i64 = 0",
          "  for x in r.scaled(10) {",
          "    s = s + x",
          "  }",
          "  return s",
          "}",
        ].join("\n"),
        "utf8",
      );
      // (5*10+1) + (7*10+1) = 51 + 71 = 122
      const gen = runDualInt(dir, cacheDir, mainFile, "run", 122n);
      const ringPubHdr = gen.headers.find((h) => h.filename.includes("ring") && h.filename.endsWith(".h") && !h.filename.endsWith(".iter.internal.h"));
      const ringIterHdr = gen.headers.find((h) => h.filename.includes("ring") && h.filename.endsWith(".iter.internal.h"));
      assert.ok(ringPubHdr !== undefined, `缺少 ring 模块公共头：${gen.headers.map((h) => h.filename).join(", ")}`);
      assert.ok(ringIterHdr !== undefined, `缺少 ring 模块 .iter.internal.h 辅头：${gen.headers.map((h) => h.filename).join(", ")}`);
      assert.ok(!ringPubHdr.content.includes("secret_scale"), `公共头 ${ringPubHdr.filename} 泄漏了私有自由函数 secret_scale`);
      assert.ok(!ringPubHdr.content.includes("priv_at"), `公共头 ${ringPubHdr.filename} 泄漏了私有方法 priv_at`);
      assert.ok(ringIterHdr.content.includes("secret_scale"), `辅头 ${ringIterHdr.filename} 未包含提升的 secret_scale`);
      assert.ok(ringIterHdr.content.includes("priv_at"), `辅头 ${ringIterHdr.filename} 未包含提升的 priv_at`);
    });

    // 7. m = 0 空 iter fn 与 iter fn 嵌套委托多 yield iter fn 的早停传播
    runCase("T20_7_zero_yield_and_nested_iter_delegation_break", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_7_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "iter fn empty_gen() -> i64 {",
          "  if false { return }",
          "}",
          "iter fn leaf() -> i64 {",
          "  yield 10",
          "  yield 20",
          "  yield 30",
          "}",
          "iter fn wrap() -> i64 {",
          "  for x in leaf() {",
          "    yield x + 1",
          "  }",
          "}",
          "fn run() -> i64 {",
          "  var s: i64 = 0",
          "  for e in empty_gen() {",
          "    s = s + e",
          "  }",
          "  for w in wrap() {",
          "    s = s + w",
          "    if w == 21 { break }",
          "  }",
          "  return s",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 11 + 21 = 32
      runDualInt(dir, cacheDir, f, "run", 32n);
    });

    // 8. 32 位目标代码生成检查 + tyCoverageGaps 隐式 for 源节点定型守卫（第 0 步核对补充 #1a / 返工 F3）
    runCase("T20_8_target32_codegen_and_implicit_for_ty_coverage", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_8_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "struct S { v: Vec<i64> }",
          "impl S {",
          "  iter fn iterate(self) -> i64 {",
          "    var i: isize = 0",
          "    while i < self.v.len() {",
          "      yield self.v[i]",
          "      i = i + 1",
          "    }",
          "  }",
          "}",
          "iter fn gen() -> i64 { yield 1 }",
          "fn run() -> i64 {",
          "  var d: Vec<i64> = Vec.new()",
          "  d.push(4)",
          "  val s = S { v: own d }",
          "  var acc: i64 = 0",
          "  for x in s { acc = acc + x }",
          "  var ib: InlineBuf<i64, 4> = InlineBuf.new()",
          "  ib.push(5)",
          "  for own y in own ib { acc = acc + y }",
          "  for z in gen() { acc = acc + z }",
          "  return acc",
          "}",
        ].join("\n"),
        "utf8",
      );
      const prep32 = prepareCheckedCoreProgram(f, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, `32 位检查失败：\n${formatCheckDiags(prep32)}`);
      const coreFile = prep32.coreFiles[0]!;
      const typeNames = new Set(["S", "Vec", "InlineBuf"]);
      assert.deepEqual(tyCoverageGaps(coreFile, new Set(), typeNames), [], "正常定型后不应有 tyCoverageGaps");
      const runFn = coreFile.items.find((it) => it.kind === "FnDecl" && it.name === "run");
      assert.ok(runFn !== undefined && runFn.kind === "FnDecl" && runFn.body !== null);
      const fors = runFn.body.stmts.filter((st): st is ForStmt => st.kind === "ForStmt");
      assert.equal(fors.length, 3);
      // 两个隐式 for 循环：清除 s.iter 的 ty 后 tyCoverageGaps 必须立即报出该节点（不能被 iterCalls 豁免）
      for (const fs of [fors[0]!, fors[1]!]) {
        assert.equal(fs.iterFn?.implicit, true, "隐式 for 循环必须标记 iterFn.implicit === true");
        assert.ok(fs.iter.ty !== undefined, "隐式 for 循环的 s.iter 表达式必须由检查器定型（ty !== undefined）");
        const savedTy = fs.iter.ty;
        delete (fs.iter as { ty?: unknown }).ty;
        try {
          const gaps = tyCoverageGaps(coreFile, new Set(), typeNames);
          assert.equal(gaps.length, 1, `清除隐式 for 源节点 ty 后应检出 1 个缺口，实得 ${gaps.length}`);
          assert.equal(gaps[0], fs.iter, "检出的缺口节点必须正是被清 ty 的隐式 for 源表达式");
        } finally {
          (fs.iter as { ty?: unknown }).ty = savedTy;
        }
      }
      // 显式 iter fn 调用 for z in gen()：CallExpr 保持豁免
      const explicitFor = fors[2]!;
      assert.notEqual(explicitFor.iterFn?.implicit, true, "显式 iter 调用不应标记 implicit");
      const savedExplicitTy = explicitFor.iter.ty;
      delete (explicitFor.iter as { ty?: unknown }).ty;
      try {
        assert.deepEqual(tyCoverageGaps(coreFile, new Set(), typeNames), [], "显式 for z in gen() 的 CallExpr 应保持豁免");
      } finally {
        if (savedExplicitTy !== undefined) (explicitFor.iter as { ty?: unknown }).ty = savedExplicitTy;
      }
      const gen32 = generateC99Program(
        { files: prep32.coreFiles, blueprintFiles: prep32.blueprintFiles, entryFile: f, targetPtrBytes: 4 },
        { entryMode: { kind: "fn", fnName: "run" } },
      );
      assert.ok(gen32.cSource.length > 0, "32 位目标 C99 生成应成功");
      void (fors as readonly Stmt[]);
    });

    // 9. 单 yield 直联嵌套委托三场景（返工 F1：h13 单 yield 委托链、h17 隐式协议条件 yield、h18 多 yield 包单 yield）
    runCase("T20_9_single_yield_delegation_chains", () => {
      // (a) 单 yield 委托链（wrap -> leaf 及多跳 d3 -> d2 -> d1 -> d0）
      {
        const dir = mkdtempSync(join(rootTmp, "t20_9a_"));
        const f = join(dir, "case.jn");
        writeFileSync(
          f,
          [
            "iter fn leaf() -> i64 { yield 7 }",
            "iter fn mid() -> i64 { for x in leaf() { yield x * 2 } }",
            "iter fn wrap() -> i64 { for x in mid() { yield x + 3 } }",
            "fn run() -> i64 {",
            "  var s: i64 = 0",
            "  for w in wrap() { s = s + w }",
            "  return s",
            "}",
          ].join("\n"),
          "utf8",
        );
        // 7 * 2 + 3 = 17
        runDualInt(dir, cacheDir, f, "run", 17n);
      }
      // (b) iter fn 体内通过隐式协议 for x in s 条件 yield
      {
        const dir = mkdtempSync(join(rootTmp, "t20_9b_"));
        const f = join(dir, "case.jn");
        writeFileSync(
          f,
          [
            "struct S { v: Vec<i64> }",
            "impl S {",
            "  iter fn iterate(self) -> i64 {",
            "    for x in self.v {",
            "      yield x * 2",
            "    }",
            "  }",
            "}",
            "iter fn evens(s: S) -> i64 {",
            "  for x in s {",
            "    if x % 4 == 0 { yield x }",
            "  }",
            "}",
            "fn run() -> i64 {",
            "  var v: Vec<i64> = Vec.new()",
            "  v.push(1)",
            "  v.push(2)",
            "  v.push(3)",
            "  val s = S { v: own v }",
            "  var t: i64 = 0",
            "  for x in s { t = t + x }",
            "  for x in evens(s) { t = t + x * 100 }",
            "  return t",
            "}",
          ].join("\n"),
          "utf8",
        );
        // (2 + 4 + 6) + 4 * 100 = 412
        runDualInt(dir, cacheDir, f, "run", 412n);
      }
      // (c) 多 yield 外层 iter fn 包裹单 yield 内层 iter fn（m=2 包 m=1）
      {
        const dir = mkdtempSync(join(rootTmp, "t20_9c_"));
        const f = join(dir, "case.jn");
        writeFileSync(
          f,
          [
            "iter fn leaf() -> i64 {",
            "  yield 10",
            "}",
            "iter fn wrap() -> i64 {",
            "  for x in leaf() {",
            "    yield x + 1",
            "  }",
            "  yield 5",
            "}",
            "fn run() -> i64 {",
            "  var s: i64 = 0",
            "  for w in wrap() {",
            "    s = s + w",
            "  }",
            "  return s",
            "}",
          ].join("\n"),
          "utf8",
        );
        // 11 + 5 = 16
        runDualInt(dir, cacheDir, f, "run", 16n);
      }
    });

    // 10. 含自由 iter fn 的文件在 C99 all_fns 与 jrt --all 双端均排除 iter fn 入口（返工 F2）
    runCase("T20_10_all_fns_excludes_free_iter_fn", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_10_"));
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        [
          "iter fn seq() -> i64 {",
          "  yield 10",
          "  yield 20",
          "}",
          "fn sum_seq() -> i64 {",
          "  var acc: i64 = 0",
          "  for x in seq() { acc = acc + x }",
          "  return acc",
          "}",
        ].join("\n"),
        "utf8",
      );
      // C99 all_fns 模式：编译并运行成功，仅执行 sum_seq，不包含 iter fn seq
      const prep = prepareCheckedCoreProgram(f, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, `check 失败：\n${formatCheckDiags(prep)}`);
      const gen = generateC99Program(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryFile: f, targetPtrBytes: 8 },
        { entryMode: { kind: "all_fns", structuredValues: true } },
      );
      const tc = detectC99Toolchain();
      assert.ok(tc !== null, "缺少 C99 工具链");
      const bin = join(dir, "all_fns_bin");
      const build = buildC99Binary(gen, { cc: tc.cc, outputPath: bin, cacheDir });
      const run = runC99Binary(build.binaryPath);
      assert.equal(run.exitCode, 0, `C99 all_fns 运行失败：\n${run.stdout}\n${run.stderr}`);
      assert.ok(run.stdout.includes("@@DIFF_FN sum_seq => ok int:30"), `C99 all_fns 缺少 sum_seq 输出：\n${run.stdout}`);
      assert.ok(!run.stdout.includes("@@DIFF_FN seq "), `C99 all_fns 不应驱动 iter fn seq：\n${run.stdout}`);

      // jrt `jenny run --all --json` 模式：仅执行 sum_seq，不驱动 iter fn seq
      const jennyEntry = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/jenny.ts");
      const cli = spawnSync(process.execPath, [jennyEntry, "run", f, "--all", "--json"], {
        encoding: "utf8",
        timeout: 60_000,
      });
      assert.equal(cli.status, 0, `jrt --all 运行失败：\n${cli.stdout}\n${cli.stderr}`);
      const parsed = JSON.parse(cli.stdout) as { outcomes: { name: string; kind: string }[] };
      assert.deepEqual(
        parsed.outcomes.map((o) => `${o.name}:${o.kind}`),
        ["sum_seq:pass"],
        `jrt --all 应仅执行 sum_seq，实得：${JSON.stringify(parsed.outcomes)}`,
      );
    });

    // 11. 跨模块三层嵌套委托外提（返工 F4：typedef/前向声明/外提函数定义统一落入调用方物理 TU，公共头零泄漏）
    runCase("T20_11_cross_module_nested_delegate_hoist_tu", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_11_"));
      writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "p23b_t20_11"\n`, "utf8");
      writeFileSync(
        join(dir, "lib.jni"),
        [
          "```jenny_decl",
          "module lib",
          "",
          "pub struct Ring {",
          "  data: Vec<i64>,",
          "}",
          "",
          "impl Ring {",
          "  pub fn make() -> Ring",
          "  pub iter fn iterate(self) -> i64",
          "}",
          "",
          "pub iter fn twice_each(r: Ring) -> i64",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "lib.jn"),
        [
          "module lib",
          "",
          "iter fn base(n: i64) -> i64 {",
          "  yield n",
          "}",
          "",
          "impl Ring {",
          "  pub fn make() -> Ring {",
          "    var d: Vec<i64> = Vec.new()",
          "    d.push(3)",
          "    d.push(4)",
          "    return Ring { data: own d }",
          "  }",
          "  pub iter fn iterate(self) -> i64 {",
          "    for x in self.data {",
          "      for y in base(x) {",
          "        yield y * 2",
          "      }",
          "    }",
          "  }",
          "}",
          "",
          "pub iter fn twice_each(r: Ring) -> i64 {",
          "  for x in r {",
          "    yield x + 1",
          "  }",
          "}",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(dir, "main.jn");
      writeFileSync(
        mainFile,
        [
          "import lib",
          "import lib.{Ring}",
          "",
          "fn run() -> i64 {",
          "  var s: i64 = 0",
          "  val r: Ring = Ring.make()",
          "  for x in lib.twice_each(r) {",
          "    s = s + x",
          "  }",
          "  return s",
          "}",
        ].join("\n"),
        "utf8",
      );
      // (3*2+1) + (4*2+1) = 7 + 9 = 16
      const gen = runDualInt(dir, cacheDir, mainFile, "run", 16n);
      const libPubHdr = gen.headers.find(
        (h) => h.filename.includes("lib") && h.filename.endsWith(".h") && !h.filename.endsWith(".iter.internal.h"),
      );
      assert.ok(libPubHdr !== undefined, `缺少 lib 模块公共头：${gen.headers.map((h) => h.filename).join(", ")}`);
      assert.ok(!libPubHdr.content.includes("base"), `公共头 ${libPubHdr.filename} 泄漏了私有 iter fn base`);
      assert.ok(!libPubHdr.content.includes("__jn_ybody_"), `公共头 ${libPubHdr.filename} 泄漏了外提函数 __jn_ybody_`);
      assert.ok(!libPubHdr.content.includes("__jn_yenv_"), `公共头 ${libPubHdr.filename} 泄漏了外提环境 __jn_yenv_`);
      const libUnit = gen.units.find((u) => u.filename.includes("lib") && u.filename.endsWith(".c"));
      assert.ok(libUnit !== undefined, `缺少 lib 模块实现文件：${gen.units.map((u) => u.filename).join(", ")}`);
      assert.ok(!libUnit.content.includes("__jn_ybody_"), `lib 模块 TU ${libUnit.filename} 不应包含调用方外提函数定义`);
    });

    // 12. 边界收拢正交矩阵：{closure, nested iter, hoisted body, direct-inline body} × {return, raise/?, break, continue} × {jrt, C99}（返工轮 3 F5）
    runCase("T20_12_boundary_consolidation_matrix", () => {
      const dir = mkdtempSync(join(rootTmp, "t20_12_"));
      const f = join(dir, "matrix.jn");
      writeFileSync(
        f,
        [
          "error Bad { Fail }",
          "",
          "fn may_fail(n: i64) -> i64 ! Bad {",
          "  if n < 0 { raise Bad.Fail }",
          "  return n * 10",
          "}",
          "",
          "// (A) iter fn 体内含闭包：{return, raise/?, break, continue}",
          "iter fn iter_with_closures(n: i64) -> i64 {",
          "  val f_ret = fn(y: i64) -> i64 {",
          "    return y * 3",
          "  }",
          "  val f_loop = fn(lim: i64) -> i64 {",
          "    var i: i64 = 0",
          "    var acc: i64 = 0",
          "    while i < lim {",
          "      i = i + 1",
          "      if i == 2 { continue }",
          "      if i == 5 { break }",
          "      acc = acc + i",
          "    }",
          "    return acc",
          "  }",
          "  val f_err = fn(k: i64) -> i64 ! Bad {",
          "    if k == 0 { raise Bad.Fail }",
          "    val r: i64 = may_fail(k)?",
          "    return r + 1",
          "  }",
          "  val e1: i64 = f_err(n) catch _ { -1 }",
          "  val e0: i64 = f_err(0) catch _ { 7 }",
          "  yield f_ret(n) + f_loop(6) + e1 + e0",
          "}",
          "",
          "// (B) 多 yield 与单 yield（体内带 while break/continue 与裸 return，检验嵌套进外层外提体时不被外层 activeHoist 劫持）",
          "iter fn multi2(n: i64) -> i64 {",
          "  yield n",
          "  yield n + 1",
          "}",
          "iter fn single_while(lim: i64) -> i64 {",
          "  var i: i64 = 0",
          "  while i < lim {",
          "    i = i + 1",
          "    if i == 2 { continue }",
          "    if i == 4 { break }",
          "    yield i",
          "  }",
          "}",
          "iter fn single_early_ret(n: i64) -> i64 {",
          "  if n < 0 { return }",
          "  yield n * 2",
          "}",
          "iter fn delegate_chain(n: i64) -> i64 {",
          "  for x in single_while(n) {",
          "    yield x + 10",
          "  }",
          "  yield 100",
          "}",
          "",
          "// 1. 闭包 × {return(i64/f64), raise/?, break, continue} 在 (a) iter fn 体内、(b) hoisted 体、(c) direct-inline 体",
          "fn row_closure() -> i64 {",
          "  var s: i64 = 0",
          "  // (a) iter fn 体内闭包：f_ret(2)=6, f_loop(6)=1+3+4=8, e1=21, e0=7 => 42",
          "  for x in iter_with_closures(2) { s = s + x }",
          "  // (b) 多 yield hoisted 体内闭包：f64 return + fallible raise/? + while break/continue",
          "  var sf: f64 = 0.0",
          "  for x in multi2(2) {",
          "    val f_f64 = fn(y: f64) -> f64 { return y * 5.0 }",
          "    val f_err = fn(k: i64) -> i64 ! Bad {",
          "      if k == 2 { raise Bad.Fail }",
          "      val q: i64 = may_fail(k)?",
          "      return q",
          "    }",
          "    val f_lp = fn(lim: i64) -> i64 {",
          "      var i: i64 = 0",
          "      var a: i64 = 0",
          "      while i < lim {",
          "        i = i + 1",
          "        if i == 1 { continue }",
          "        if i == 3 { break }",
          "        a = a + i",
          "      }",
          "      return a",
          "    }",
          "    sf = sf + f_f64(x.as<f64>())",
          "    s = s + (f_err(x) catch _ { 5 }) + f_lp(4)",
          "  }",
          "  // sf = 10+15 = 25; f_err(2)=>5, f_err(3)=>30; f_lp(4)=>2 twice => 4; subtotal s = 42+35+4 = 81",
          "  // (c) 单 yield direct-inline 体内闭包：return + raise/? + while break/continue",
          "  for x in single_early_ret(3) {",
          "    val f_r = fn(v: i64) -> i64 { return v + 4 }",
          "    val f_q = fn(v: i64) -> i64 ! Bad {",
          "      val t: i64 = may_fail(v)?",
          "      if t > 50 { raise Bad.Fail }",
          "      return t",
          "    }",
          "    val f_w = fn() -> i64 {",
          "      var j: i64 = 0",
          "      var a: i64 = 0",
          "      while j < 5 {",
          "        j = j + 1",
          "        if j == 2 { continue }",
          "        if j == 4 { break }",
          "        a = a + j",
          "      }",
          "      return a",
          "    }",
          "    s = s + f_r(x) + (f_q(x) catch _ { 9 }) + f_w()",
          "  }",
          "  // x=6 => f_r(6)=10, f_q(6)=>Bad=>9, f_w()=1+3=4 => +23; total = 81 + 25 + 23 = 129",
          "  return s + sf.as<i64>()",
          "}",
          "",
          "// 2. 嵌套 iter（外层 hoisted 体包内层带 while break/continue 与裸 return 的 iter fn）+ 委托链 × {return, raise/?, break, continue}",
          "fn row_nested_ret(flag: i64) -> i64 ! Bad {",
          "  var acc: i64 = 0",
          "  :outer for a in multi2(1) {",
          "    // single_while(5) 内部 while 有 continue(2) 和 break(4)，产出 1, 3；不得被外层 multi2 的 activeHoist 劫持！",
          "    for b in single_while(5) {",
          "      if b == 1 && flag == 1 { continue }",
          "      if b == 3 && flag == 2 { break }",
          "      if a == 2 && b == 1 && flag == 3 { return acc + 700 }",
          "      if a == 2 && b == 1 && flag == 4 { raise Bad.Fail }",
          "      if a == 2 && b == 1 && flag == 5 { val _: i64 = may_fail(-1)? }",
          "      if a == 1 && b == 3 && flag == 6 { continue :outer }",
          "      if a == 1 && b == 3 && flag == 7 { break :outer }",
          "      acc = acc + a * 10 + b",
          "    }",
          "    for c in single_early_ret(-1) { acc = acc + c }",
          "    for d in delegate_chain(5) {",
          "      if d == 13 { break }",
          "      acc = acc + d",
          "    }",
          "  }",
          "  return acc",
          "}",
          "",
          "// 3. hoisted body × {return, raise, ?, break, continue}",
          "fn row_hoisted(mode: i64) -> i64 ! Bad {",
          "  var acc: i64 = 0",
          "  for x in multi2(10) {",
          "    if mode == 1 && x == 10 { continue }",
          "    if mode == 2 && x == 11 { break }",
          "    if mode == 3 && x == 11 { return acc + 500 }",
          "    if mode == 4 && x == 10 { raise Bad.Fail }",
          "    if mode == 5 && x == 11 { val _: i64 = may_fail(-1)? }",
          "    acc = acc + x",
          "  }",
          "  return acc",
          "}",
          "",
          "// 4. direct-inline body × {return, raise, ?, break, continue}",
          "fn row_direct(mode: i64) -> i64 ! Bad {",
          "  var acc: i64 = 0",
          "  for x in single_while(5) {",
          "    if mode == 1 && x == 1 { continue }",
          "    if mode == 2 && x == 3 { break }",
          "    if mode == 3 && x == 3 { return acc + 300 }",
          "    if mode == 4 && x == 1 { raise Bad.Fail }",
          "    if mode == 5 && x == 3 { val _: i64 = may_fail(-1)? }",
          "    acc = acc + x",
          "  }",
          "  return acc",
          "}",
          "",
          "fn run() -> i64 {",
          "  var total: i64 = row_closure()",
          "  // nested: flag 0..7",
          "  total = total + (row_nested_ret(0) catch _ { -1000 })",
          "  total = total + (row_nested_ret(1) catch _ { -1000 })",
          "  total = total + (row_nested_ret(2) catch _ { -1000 })",
          "  total = total + (row_nested_ret(3) catch _ { -1000 })",
          "  total = total + (row_nested_ret(4) catch _ { 44 })",
          "  total = total + (row_nested_ret(5) catch _ { 55 })",
          "  total = total + (row_nested_ret(6) catch _ { -1000 })",
          "  total = total + (row_nested_ret(7) catch _ { -1000 })",
          "  // hoisted: mode 1..5",
          "  total = total + (row_hoisted(1) catch _ { -1000 })",
          "  total = total + (row_hoisted(2) catch _ { -1000 })",
          "  total = total + (row_hoisted(3) catch _ { -1000 })",
          "  total = total + (row_hoisted(4) catch _ { 40 })",
          "  total = total + (row_hoisted(5) catch _ { 50 })",
          "  // direct-inline: mode 1..5",
          "  total = total + (row_direct(1) catch _ { -1000 })",
          "  total = total + (row_direct(2) catch _ { -1000 })",
          "  total = total + (row_direct(3) catch _ { -1000 })",
          "  total = total + (row_direct(4) catch _ { 4 })",
          "  total = total + (row_direct(5) catch _ { 5 })",
          "  return total",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 手工核对各行精确和：
      // - row_closure = 129
      // - row_nested_ret:
      //   * flag=0: a=1 => b=1(+11), b=3(+13), delegate(+11) = 35; a=2 => b=1(+21), b=3(+23), delegate(+11) = 55; total=90
      //   * flag=1: skip b=1 => a=1(+13+11=24), a=2(+23+11=34) => 58
      //   * flag=2: break at b=3 => a=1(+11+11=22), a=2(+21+11=32) => 54
      //   * flag=3: a=1(35), a=2 b=1 => return 35+700 = 735
      //   * flag=4: raise => catch 44
      //   * flag=5: ? => catch 55
      //   * flag=6: a=1 b=3 continue :outer (skip delegate for a=1: 11); a=2 (55) => 66
      //   * flag=7: a=1 b=3 break :outer => 11
      //   nested sum = 90 + 58 + 54 + 735 + 44 + 55 + 66 + 11 = 1113
      // - row_hoisted: m1=11, m2=10, m3=510, m4=40, m5=50 => 621
      // - row_direct: m1=3, m2=1, m3=301, m4=4, m5=5 => 314
      // total = 129 + 1113 + 621 + 314 = 2177
      runDualInt(dir, cacheDir, f, "run", 2177n, { sanitize: ["address", "undefined"] });
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  const total = passed + failed;
  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    console.log(`p23b_p39_2_iter_fn_tests: ${passed}/${total} passed (${elapsedMs}ms)`);
  }
  return { passed, failed, total, elapsedMs };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = runP23bP392IterFnTests(false);
  if (s.failed > 0) process.exit(1);
}
