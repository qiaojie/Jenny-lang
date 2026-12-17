// ============================================================================
// tests/c99/p0_safety_tests —— C99-P0 运行期内存安全与静默错码全清零端到端回归矩阵
//
// 既可独立运行：`cd compiler && node tests/c99/p0_safety_tests.ts`
// 亦导出 `runC99P0SafetyTests()` 接入 E49（T11）统一回归。
//
// 约束：零模块级可变状态（E37 安全）；所有正例内置 `jenny check` 零诊断前置校验；
// 含 `jrt ↔ C99` 双后端对拍、Linux ASan+UBSan+LSan 消毒器实跑与真 32 位 `--target-bits=32` 活块审计。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { C99CodegenCtx } from "../../src/backend/c99/context.ts";
import { ensureEqFn, ensureOrdFn } from "../../src/backend/c99/emit_decl.ts";
import {
  buildC99Binary,
  C99CodegenError,
  detectC99Toolchain,
  generateC99Program,
  probeHost32BitSupport,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import type { TypeExpr } from "../../src/core/ast.ts";

export interface P0SafetyTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly sanitizerUsed: boolean;
  readonly bits32Used: boolean;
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

function unwrapJrtInt(v: unknown): number {
  if (typeof v === "bigint" || typeof v === "number") return Number(v);
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("ok" in o && o["ok"] === true && "v" in o) return unwrapJrtInt(o["v"]);
    if ("ok" in o && o["ok"] === true && "value" in o) return unwrapJrtInt(o["value"]);
    if ("ok" in o && o["ok"] === true && "val" in o) return unwrapJrtInt(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "val" in o) return unwrapJrtInt(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "value" in o) return unwrapJrtInt(o["value"]);
    if ("v" in o && (typeof o["v"] === "bigint" || typeof o["v"] === "number")) return Number(o["v"]);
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

function runJrtBlueprintTests(files: readonly string[]): readonly { readonly name: string; readonly kind: string; readonly detail: string }[] {
  const inputs = [];
  for (const f of files) {
    const p = parseSource(readFileSync(f, "utf8"), f);
    assert.equal(p.parseErrors.length, 0, `jrt 解析失败：${p.parseErrors.join("; ")}`);
    inputs.push(...p.inputs);
  }
  const ld = load(inputs);
  assert.equal(ld.unsupported.length, 0, `jrt 含不可执行声明：${ld.unsupported.join("; ")}`);
  return ld.tests.map((t) => {
    const o = runOne(ld, t.name, t.fn);
    return { name: o.name, kind: o.kind, detail: o.detail };
  });
}

function buildAndRunC99Fn(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  opts: {
    readonly targetPtrBytes?: 4 | 8;
    readonly sanitize?: readonly string[];
    readonly auditAlloc?: boolean;
    readonly entryMode?: { readonly kind: "fn"; readonly fnName: string } | { readonly kind: "all_fns" };
  } = {},
) {
  const ptrBytes: 4 | 8 = opts.targetPtrBytes ?? 8;
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: ptrBytes });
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
      targetPtrBytes: ptrBytes,
    },
    {
      entryMode: opts.entryMode ?? { kind: "fn", fnName },
      auditAlloc,
      release: false,
      lineDirectives: true,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const binPath = join(workDir, `bin_${ptrBytes * 8}_${Math.random().toString(16).slice(2, 8)}${exeExt}`);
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
      `消毒器报错（${entryFile}::${fnName}）：\n${run.stderr}`,
    );
  }
  if (auditAlloc && run.exitCode === 0) {
    assert.equal(run.auditLiveAllocs, 0, `活块审计应为 0（${entryFile}::${fnName}），stderr=${run.stderr}`);
  }
  return { prepared, gen, build, run };
}

function assertDualPassInt(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: number,
  sanitize: readonly string[] | undefined,
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "pass", `jrt 期望 pass（${fnName}），实得 ${jrt.kind}: ${jrt.detail}`);
  assert.equal(unwrapJrtInt(jrt.value), expected, `jrt 返回值不符（${fnName}），期望 ${expected}，实得 ${String(jrt.value)}`);

  const { run } = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize, auditAlloc: true });
  assert.equal(run.exitCode, 0, `C99 期望退出码 0（${fnName}），实得 ${run.exitCode}，stderr=${run.stderr}`);
  assert.equal(run.stdout.trim(), String(expected), `C99 返回值不符（${fnName}），期望 ${expected}，实得 ${run.stdout.trim()}`);
}

function assertDualFault(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expectedFault: string,
  sanitize: readonly string[] | undefined,
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "fault", `jrt 期望 fault(${expectedFault})（${fnName}），实得 ${jrt.kind}: ${jrt.detail}`);
  assert.ok(jrt.detail.includes(expectedFault), `jrt 故障码不符（${fnName}），期望含 ${expectedFault}，实得 ${jrt.detail}`);

  const { run } = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, { sanitize, auditAlloc: false });
  assert.notEqual(run.exitCode, 0, `C99 期望非零故障退出（${fnName}），实得 exit=0 stdout=${run.stdout}`);
  assert.ok(
    run.stderr.includes(expectedFault),
    `C99 故障码不符（${fnName}），期望 stderr 含 ${expectedFault}，实得：${run.stderr}`,
  );
}

export function runC99P0SafetyTests(quiet = false): P0SafetyTestSummary {
  const t0 = Date.now();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-c99-p0-"));
  const sharedCache = defaultC99TestCacheDir();
  let passed = 0;
  let failed = 0;

  const tc = detectC99Toolchain();
  const isLinux = process.platform === "linux";
  const sanFlags: readonly string[] | undefined = isLinux && tc !== null ? ["address", "undefined", "leak"] : undefined;
  if (sanFlags === undefined && !quiet) {
    console.log("  SKIP ASan/UBSan/LSan（非 Linux 宿主或无可用 C 编译器）");
  }
  const bits32Supported = probeHost32BitSupport();
  if (!bits32Supported && !quiet) {
    console.log("  SKIP 32 位原生目标（当前宿主不支持 -m32 / i686 编译）");
  }

  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  PASS ${name}`);
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.stack ?? err.message : String(err);
      console.error(`  FAIL ${name}\n${msg}`);
    }
  };

  try {
    // -----------------------------------------------------------------------
    // P0-1：own *p 实参拆箱 + 公共实参管线（直接 / 间接闭包 / dyn / 内建 / 变体 + rcheck + GC KA/KB）
    // -----------------------------------------------------------------------
    runCase("P0_01_own_unbox_heap_and_common_arg_pipeline", () => {
      const dir = mkdtempSync(join(rootTmp, "p01-"));
      const mainJn = join(dir, "p01_main.jn");
      writeFileSync(
        mainJn,
        [
          "struct UNode { v: Vec<i64> }",
          "struct GNode { n: i64 }",
          "struct GBox { g: gc GNode, tag: i64 }",
          "trait Consumer { fn take_u(self, own u: UNode) -> i64 }",
          "struct SinkImpl { bias: i64 }",
          "impl Consumer for SinkImpl {",
          "  fn take_u(self, own u: UNode) -> i64 { return self.bias + u.v.len() }",
          "}",
          "enum Wrap { Boxed(UNode), Empty }",
          "error MyErr { Fail }",
          "fn mk_u(n: i64) -> UNode {",
          "  var v: Vec<i64> = Vec.new()",
          "  v.push(n)",
          "  v.push(n + 1)",
          "  return UNode { v: own v }",
          "}",
          "fn sink_u(own u: UNode) -> i64 { return u.v.len() }",
          "fn sink_gbox(own b: GBox, extra: gc GNode) -> i64 { return b.g.n + b.tag + extra.n }",
          "fn wrap_ok(own p: heap UNode) -> UNode ! MyErr {",
          "  return own *p",
          "}",
          "fn run_all_unbox() -> i64 {",
          "  // 1. 直接调用 sink_u(own *p)（E0216-P6 同构）",
          "  val p1: heap UNode = new heap mk_u(10)",
          "  val a: i64 = sink_u(own *p1)",
          "  // 2. 间接闭包调用 g(own *p)",
          "  val g: fn(own UNode) -> i64 = fn[](own u: UNode) -> i64 { return u.v.len() * 10 }",
          "  val p2: heap UNode = new heap mk_u(20)",
          "  val b: i64 = g(own *p2)",
          "  // 3. dyn 虚表方法调用 d.take_u(own *p)",
          "  val imp: SinkImpl = SinkImpl { bias: 5 }",
          "  val d: dyn Consumer = imp",
          "  val p3: heap UNode = new heap mk_u(30)",
          "  val c: i64 = d.take_u(own *p3)",
          "  // 4. 内建容器 v.push(own *p)",
          "  var vec: Vec<UNode> = Vec.new()",
          "  val p4: heap UNode = new heap mk_u(40)",
          "  vec.push(own *p4)",
          "  val d1: i64 = vec.len()",
          "  // 5. 枚举元组变体构造 Wrap.Boxed(own *p)",
          "  val p5: heap UNode = new heap mk_u(50)",
          "  val w: Wrap = Wrap.Boxed(own *p5)",
          "  var e1: i64 = 0",
          "  if w is Wrap.Boxed(u) { e1 = u.v.len() }",
          "  // 6. ResultLift 经 own *p 返回（ok(...) 非现行自由函数，前端 E0347 已拦截）",
          "  val p6: heap UNode = new heap mk_u(60)",
          "  val res_u: UNode ! MyErr = wrap_ok(own p6)",
          "  var f1: i64 = 0",
          "  if res_u is ok(u2) { f1 = u2.v.len() }",
          "  // 7. 含强 GC 字段的 heap 拆箱 + 后续实参分配安全点",
          "  val pg: heap GBox = new heap GBox { g: new gc GNode { n: 7 }, tag: 3 }",
          "  val g1: i64 = sink_gbox(own *pg, new gc GNode { n: 11 })",
          "  return a + b + c + d1 + e1 + f1 + g1",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 2 + 20 + 7 + 1 + 2 + 2 + 21 = 55
      assertDualPassInt(dir, sharedCache, mainJn, "run_all_unbox", 55, sanFlags);

      // 间接闭包 mut 实参经过公共实参管线发射 __jn_rcheck_assert_unborrowed（drop r 后安全写入）
      const rcheckJn = join(dir, "p01_rcheck.jn");
      writeFileSync(
        rcheckJn,
        [
          "struct Box { x: i64 }",
          "fn run_rcheck_indirect() -> i64 {",
          "  var v: Vec<Box> = Vec.new()",
          "  v.push(Box { x: 11 })",
          "  val cb: fn(mut Vec<Box>) -> void = fn[](mut w: Vec<Box>) { w.push(Box { x: 22 }) }",
          "  var first: i64 = 0",
          "  rcheck (v) {",
          "    val r: borrow Box = v[0]",
          "    first = r.x",
          "    drop r",
          "    cb(mut v)",
          "  }",
          "  return first + v.len()",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, rcheckJn, "run_rcheck_indirect", 13, sanFlags);
      // 确认间接调用确实发射了 rcheck 写前断言（非旁路直传）
      const rcheckPrep = prepareCheckedCoreProgram(rcheckJn, { targetPtrBytes: 8 });
      const rcheckGen = generateC99Program(
        {
          files: rcheckPrep.coreFiles,
          blueprintFiles: rcheckPrep.blueprintFiles,
          entryBlueprintFiles: rcheckPrep.entryBlueprintFiles,
          entryFile: rcheckJn,
          targetPtrBytes: 8,
        },
        { entryMode: { kind: "fn", fnName: "run_rcheck_indirect" }, auditAlloc: true },
      );
      assert.ok(
        rcheckGen.units.some((u) => u.content.includes("__jn_rcheck_assert_unborrowed")),
        "间接闭包 mut 实参必须经公共实参管线发射 __jn_rcheck_assert_unborrowed",
      );

      // 间接闭包 GC KA/KB 实参借用守卫冲突（读期间经同根 gc 写）
      const gcGuardJn = join(dir, "p01_gc_guard.jn");
      writeFileSync(
        gcGuardJn,
        [
          "struct Cell { pub v: i64 }",
          "fn trigger_gc_guard() -> i64 {",
          "  val c: gc Cell = new gc Cell { v: 10 }",
          "  val cb: fn(i64, gc Cell) -> i64 = fn[](x: i64, b: gc Cell) -> i64 {",
          "    b.v = 99",
          "    return x + b.v",
          "  }",
          "  return cb(c.v, c)",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualFault(dir, sharedCache, gcGuardJn, "trigger_gc_guard", "RUNTIME_BORROW_VIOLATION", sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-2：? 借用投影全展开矩阵（{Result, Nullable} × {局部, 结构体字段, heap 解引用} × {1 次, 2 次}
    //       × {.n, .m(), 只读实参, [i]} + 临时宿主字段投影 + 反向 return o? / (own o)? / SharedValue / bool?）
    // -----------------------------------------------------------------------
    runCase("P0_02_propagate_borrow_projection_full_matrix", () => {
      const dir = mkdtempSync(join(rootTmp, "p02-"));
      const p02Jn = join(dir, "p02_matrix.jn");
      writeFileSync(
        p02Jn,
        [
          "struct Res { p: heap i64, n: i64 }",
          "error MyErr { Fail }",
          "impl Res {",
          "  fn val_of(self) -> i64 { return *self.p + self.n }",
          "}",
          "struct Holder { o: Res? }",
          "fn mk(base: i64) -> Res { return Res { p: new heap base, n: 7 } }",
          "fn mk_holder(base: i64) -> Holder { return Holder { o: mk(base + 1) } }",
          "fn peek(r: Res) -> i64 { return *r.p }",
          "fn peek_box(p: heap i64) -> i64 { return *p }",
          "",
          "// 1. Result × {局部, heap 解引用, Vec 索引} × {1次, 2次} × {.n, .m(), 只读实参, [i]}",
          "fn test_result_matrix() -> i64 ! MyErr {",
          "  val r: Res ! MyErr = mk(40)",
          "  val a1: i64 = r?.n + r?.n",
          "  val a2: i64 = r?.val_of() + r?.val_of()",
          "  val a3: i64 = peek_box(r?.p) + peek_box(r?.p)",
          "  val rp: (heap i64) ! MyErr = new heap 10",
          "  val c1: i64 = *(rp?) + *(rp?)",
          "  var v: Vec<Res> = Vec.new()",
          "  v.push(mk(3))",
          "  val rv: Vec<Res> ! MyErr = own v",
          "  val d1: i64 = peek(rv?[0]) + peek(rv?[0])",
          "  return a1 + a2 + a3 + c1 + d1",
          "}",
          "",
          "// 2. Nullable × {局部(q7), 字段(q8), heap 解引用, Vec 索引} × {1次, 2次} × {.n, .m(), 只读实参, [i]}",
          "fn test_nullable_matrix() -> i64? {",
          "  val o: Res? = mk(20)",
          "  val a1: i64 = (o?).n + (o?).n",
          "  val a2: i64 = (o?).val_of() + (o?).val_of()",
          "  val a3: i64 = peek_box((o?).p) + peek_box((o?).p)",
          "  val h: Holder = mk_holder(10)",
          "  val b1: i64 = (h.o?).n + (h.o?).n",
          "  val b2: i64 = (h.o?).val_of() + (h.o?).val_of()",
          "  val b3: i64 = peek_box((h.o?).p) + peek_box((h.o?).p)",
          "  val hp: heap Holder = new heap mk_holder(5)",
          "  val c1: i64 = (((*hp).o?).n) + (((*hp).o?).val_of()) + peek_box(((*hp).o?).p)",
          "  var v: Vec<Res> = Vec.new()",
          "  v.push(mk(4))",
          "  val ov: (Vec<Res>)? = own v",
          "  val d1: i64 = peek((ov?)[0]) + peek((ov?)[0])",
          "  // 临时宿主字段投影（零泄漏、零 Double-Free）",
          "  val t1: i64 = (mk_holder(2).o?).n",
          "  // bool? 空位可空投影",
          "  val bf: bool? = true",
          "  val bflag: i64 = if bf? { 1 } else { 0 }",
          "  return a1 + a2 + a3 + b1 + b2 + b3 + c1 + d1 + t1 + bflag",
          "}",
          "",
          "// 3. 反向回归：return o? / return r? / (own o)? / SharedValue 绑定 val s: String = r?",
          "fn ret_owned_opt() -> Res? {",
          "  val o: Res? = mk(12)",
          "  return o?",
          "}",
          "fn ret_owned_res() -> Res ! MyErr {",
          "  val r: Res ! MyErr = mk(13)",
          "  return r?",
          "}",
          "fn test_reverse_opt() -> i64? {",
          "  val o1: Res? = mk(9)",
          "  return peek((own o1)?)",
          "}",
          "fn test_reverse_res() -> i64 ! MyErr {",
          "  val rs: String ! MyErr = String.from_str(\"abc\")",
          "  val s1: String = rs?",
          "  val s2: String = rs?",
          "  val x1: i64 = if ret_owned_opt() is some(r) { r.val_of() } else { 0 }",
          "  val x2: i64 = ret_owned_res()?.val_of()",
          "  return s1.len() + s2.len() + x1 + x2",
          "}",
          "",
          "fn run_p02() -> i64 {",
          "  val r1: i64 = test_result_matrix() catch _e { return -1 }",
          "  val r2: i64 = test_nullable_matrix() ?? -2",
          "  val r3a: i64 = test_reverse_opt() ?? -3",
          "  val r3b: i64 = test_reverse_res() catch _e { return -4 }",
          "  return r1 + r2 + r3a + r3b",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // r1: (14)+(94)+(80) + (20) + (6) = 214
      // r2: (14)+(54)+(40) + (14)+(36)+(22) + (7+13+6) + (8) + (7) + (1) = 222
      // r3: 9 + 3 + 3 + (12+7) + (13+7) = 54
      // total = 490
      assertDualPassInt(dir, sharedCache, p02Jn, "run_p02", 490, sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-3：丢弃式 if / match / catch 控制流壳不消费 UniqueMove 局部，临时右值零泄漏
    // -----------------------------------------------------------------------
    runCase("P0_03_discard_control_flow_shells", () => {
      const dir = mkdtempSync(join(rootTmp, "p03-"));
      const p03Jn = join(dir, "p03_discard.jn");
      writeFileSync(
        p03Jn,
        [
          "struct Res { p: heap i64 }",
          "error E { Boom }",
          "fn mk(n: i64) -> Res { return Res { p: new heap n } }",
          "fn mk_res(fail: bool, n: i64) -> Res ! E {",
          "  if fail { raise E.Boom }",
          "  return mk(n)",
          "}",
          "fn peek(r: Res) -> i64 { return *r.p }",
          "fn discard_in_void_tail(c: bool) {",
          "  val r1: Res = mk(10)",
          "  val r2: Res = mk(20)",
          "  if c { r1 } else { r2 }",
          "}",
          "fn run_p03() -> i64 {",
          "  val r1: Res = mk(5)",
          "  val r2: Res = mk(6)",
          "  // 1. 顶层丢弃式 if / match",
          "  if true { r1 } else { r2 }",
          "  match false {",
          "    true -> r1",
          "    false -> r2",
          "  }",
          "  // 2. 嵌套丢弃式 if + match 块臂",
          "  if true {",
          "    if false { r1 } else { r2 }",
          "  } else {",
          "    match true {",
          "      true -> { r1 }",
          "      false -> { r2 }",
          "    }",
          "  }",
          "  // 3. 混合临时值与局部（临时值必须释放不泄漏，局部保持存活）",
          "  if true { mk(99) } else { r2 }",
          "  if false { mk(88) } else { r1 }",
          "  // 4. 丢弃式 catch：Ok 路径临时 Result 不泄漏，Err 路径臂尾临时值正常释放",
          "  mk_res(false, 77) catch _e { mk(1) }",
          "  mk_res(true, 66) catch _e { mk(2) }",
          "  discard_in_void_tail(true)",
          "  return peek(r1) + peek(r2)",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, p03Jn, "run_p03", 11, sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-4 + P0-7：泛型函数值多单态匹配 + 统一 TypeFn ABI 桥接 thunk + 跨模块泛型函数值
    // -----------------------------------------------------------------------
    runCase("P0_04_07_generic_fn_val_thunk_abi_and_cross_module", () => {
      const dir = mkdtempSync(join(rootTmp, "p0407-"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "p0407"\nversion = "0.1.0"\n', "utf8");
      const modJni = join(dir, "genops.jni");
      const modJn = join(dir, "genops.jn");
      const mainJn = join(dir, "main.jn");
      writeFileSync(
        modJni,
        [
          "```jenny_decl",
          "module genops",
          "pub fn xid<T>(a: T) -> T",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        modJn,
        [
          "module genops",
          "pub fn xid<T>(a: T) -> T { return a }",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        mainJn,
        [
          "import genops",
          "struct GVal { n: i64 }",
          "fn gid<T>(a: T) -> T { return a }",
          "fn szv<T>(a: T) -> usize { return sizeof<T>() }",
          "fn ap<T>(g: fn(T) -> usize, a: T) -> usize { return g(a) }",
          "fn take_own_id<T>(own a: T) -> T { return own a }",
          "fn run_p0407() -> i64 {",
          "  // 1. E0345-P17 同构：同一泛型函数多单态精确匹配",
          "  val g32: fn(i32) -> usize = szv",
          "  val n32: i32 = 1",
          "  val r1: usize = g32(n32)",
          "  val m8: u8 = 1",
          "  val r2: usize = ap(szv, m8)",
          "  // 2. E0345-P69 同构：数组与元组中标量泛型函数值间接调用",
          "  val arr: [2]fn(i64) -> i64 = [gid, gid]",
          "  val g64: fn(i64) -> i64 = arr[1]",
          "  val r3: i64 = g64(5)",
          "  val tup: (fn(i64) -> i64, fn(bool) -> bool) = (gid, gid)",
          "  val tf0: fn(i64) -> i64 = tup.p0",
          "  val tf1: fn(bool) -> bool = tup.p1",
          "  val r4: i64 = if tf1(true) { tf0(10) } else { 0 }",
          "  // 3. String / heap / gc 直接例外实参经 thunk by_value -> by_const_ptr 桥接",
          "  val gs: fn(String) -> String = gid",
          "  val s_out: String = gs(String.from_str(\"hello\"))",
          "  val gh: fn(own heap i64) -> heap i64 = take_own_id",
          "  val h_out: heap i64 = gh(own new heap 7)",
          "  val gg: fn(gc GVal) -> gc GVal = gid",
          "  val g_out: gc GVal = gg(new gc GVal { n: 9 })",
          "  // 4. 跨模块泛型函数值两处不同单态（step0_notes P0-7）",
          "  val xm1: fn(i64) -> i64 = genops.xid",
          "  val xm2: fn(String) -> String = genops.xid",
          "  val r5: i64 = xm1(13) + xm2(String.from_str(\"ab\")).len()",
          "  return r1.as<i64>() + r2.as<i64>() + r3 + r4 + s_out.len() + *h_out + g_out.n + r5",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 4 + 1 + 5 + 10 + 5 + 7 + 9 + (13 + 2) = 56
      assertDualPassInt(dir, sharedCache, mainJn, "run_p0407", 56, sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-5：ensureOrdFn 补齐 [N]T / []T + 删除全部 3 处静默兜底失败关闭
    // -----------------------------------------------------------------------
    runCase("P0_05_ord_array_slice_and_fail_closed_no_fallback", () => {
      const dir = mkdtempSync(join(rootTmp, "p05-"));
      const p05Jn = join(dir, "p05_ord.jn");
      writeFileSync(
        p05Jn,
        [
          "fn run_p05() -> i64 {",
          "  assert([1, 2] < [1, 3])",
          "  assert(!([1, 3] < [1, 2]))",
          "  assert([1, 2] <= [1, 2])",
          "  assert([2, 0] > [1, 9])",
          "  assert([(1, 2)] < [(1, 3)])",
          "  assert(([1, 2], 3) < ([1, 2], 4))",
          "  val a: [2]u8 = [1, 2]",
          "  assert(a < [1, 3])",
          "  assert([1, 1] < a)",
          "  val b1: [3]i64 = [1, 2, 3]",
          "  val b2: [2]i64 = [1, 2]",
          "  val b3: [3]i64 = [1, 2, 4]",
          "  val s1: []i64 = b1.as_slice()",
          "  val s2: []i64 = b2.as_slice()",
          "  val s3: []i64 = b3.as_slice()",
          "  val se: []i64 = b1.as_slice().slice(0, 0)",
          "  assert(se < s2)",
          "  assert(s2 < s1)",
          "  assert(s1 < s3)",
          "  assert(s3 > s1)",
          "  assert(s1 <= s1)",
          "  assert(s1 >= s2)",
          "  return 1",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, p05Jn, "run_p05", 1, sanFlags);

      // 确认 3 处静默兜底已删除：TypeNullable / TypeRef(heap) / TypeFn / TypeDyn 均显式失败关闭
      const prepared = prepareCheckedCoreProgram(p05Jn, { targetPtrBytes: 8 });
      const ctx = new C99CodegenCtx(
        { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile: p05Jn, targetPtrBytes: 8 },
        { entryMode: { kind: "fn", fnName: "run_p05" } },
      );
      const sp = { file: "p05_ord.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
      const i64Ty: TypeExpr = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: sp };
      const nullableI64: TypeExpr = { kind: "TypeNullable", inner: i64Ty, span: sp };
      const heapI64: TypeExpr = { kind: "TypeRef", ctor: "heap", params: [], inner: i64Ty, span: sp };
      const fnTy: TypeExpr = {
        kind: "TypeFn",
        params: [i64Ty],
        paramModes: [null],
        ret: { kind: "ReturnSpec", type: i64Ty, error: null, span: sp },
        span: sp,
      };
      const bumpArenaTy: TypeExpr = { kind: "TypeName", path: ["BumpArena"], segArgs: [[]], span: sp };

      assert.throws(
        () => ensureOrdFn(ctx, nullableI64),
        (err: unknown) => err instanceof C99CodegenError && err.code === "ORD_TYPE_UNSUPPORTED",
        "D142：TypeNullable 不得支持 Ord，必须抛 ORD_TYPE_UNSUPPORTED",
      );
      assert.throws(
        () => ensureOrdFn(ctx, heapI64),
        (err: unknown) => err instanceof C99CodegenError && err.code === "ORD_TYPE_UNSUPPORTED",
        "TypeRef(heap) 不得支持 Ord，必须抛 ORD_TYPE_UNSUPPORTED",
      );
      assert.throws(
        () => ensureOrdFn(ctx, bumpArenaTy),
        (err: unknown) => err instanceof C99CodegenError && err.code === "ORD_TYPE_UNSUPPORTED",
        "非 Ord TypeName 必须抛 ORD_TYPE_UNSUPPORTED",
      );
      assert.throws(
        () => ensureEqFn(ctx, fnTy),
        (err: unknown) => err instanceof C99CodegenError && err.code === "EQ_TYPE_UNSUPPORTED",
        "TypeFn 不得支持 Eq，必须抛 EQ_TYPE_UNSUPPORTED",
      );
    });

    // -----------------------------------------------------------------------
    // P0-6：枚举记录变体与错误记录变体（<=8B 标量位打包 + >8B 含 String 堆节点）默认值
    // -----------------------------------------------------------------------
    runCase("P0_06_enum_and_error_record_variant_defaults", () => {
      const dir = mkdtempSync(join(rootTmp, "p06-"));
      const p06Jn = join(dir, "p06_defaults.jn");
      writeFileSync(
        p06Jn,
        [
          "const BASE: i64 = 100",
          "fn seven() -> i64 { return 7 }",
          "enum Shape {",
          "  Rect { w: i64 = 3, h: i64 = 4 }",
          "  Tag { id: i64 = BASE, code: i64 = seven(), name: str = \"abc\" }",
          "  Unit",
          "}",
          "error SmallFail {",
          "  Bad { code: i32 = 9, line: i32 }",
          "}",
          "error BigFail {",
          "  Detail { code: i32 = 42, line: i32, msg: String = String.from_str(\"hello\") }",
          "}",
          "fn area(s: Shape) -> i64 {",
          "  if s is Shape.Rect { w, h } { return w * h }",
          "  if s is Shape.Tag { id, code, name } { return id * 1000 + code + name.len() }",
          "  return 0",
          "}",
          "fn check_small(e: SmallFail) -> i64 {",
          "  if e is SmallFail.Bad { code, line } { return code.as<i64>() * 100 + line.as<i64>() }",
          "  return -1",
          "}",
          "fn check_big(e: BigFail) -> i64 {",
          "  if e is BigFail.Detail { code, line, msg } { return code.as<i64>() * 100 + line.as<i64>() + msg.len() }",
          "  return -1",
          "}",
          "fn run_p06() -> i64 {",
          "  assert(area(Shape.Rect { }) == 12)",
          "  assert(area(Shape.Rect { w: 5 }) == 20)",
          "  assert(area(Shape.Rect { h: 2, w: 6 }) == 12)",
          "  assert(area(Shape.Tag { }) == 100010)",
          "  assert(area(Shape.Tag { code: 1 }) == 100004)",
          "  assert(check_small(SmallFail.Bad { line: 3 }) == 903)",
          "  assert(check_small(SmallFail.Bad { line: 3, code: 1 }) == 103)",
          "  assert(check_big(BigFail.Detail { line: 7 }) == 4212)",
          "  assert(check_big(BigFail.Detail { line: 7, code: 1, msg: String.from_str(\"xy\") }) == 109)",
          "  return 1",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, p06Jn, "run_p06", 1, sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-8：链式 arena 借用调用期守卫释放 + 同句双调 + 反向 L0 逃逸视图保护（if / if-is / match）
    // -----------------------------------------------------------------------
    runCase("P0_08_arena_chain_call_guards_and_escaping_view_l0_protection", () => {
      const dir = mkdtempSync(join(rootTmp, "p08-"));
      const p08Jn = join(dir, "p08_arena.jn");
      writeFileSync(
        p08Jn,
        [
          "struct Sub { v: i64 }",
          "impl Sub {",
          "  fn bump(mut self, d: i64) -> i64 {",
          "    self.v = self.v + d",
          "    return self.v",
          "  }",
          "}",
          "struct Node { kind: i64, sub: Sub }",
          "impl Node {",
          "  fn bump(mut self, d: i64) -> i64 {",
          "    self.kind = self.kind + d",
          "    return self.kind",
          "  }",
          "}",
          "fn try_mut_slice(s: arena(mut) []i64) -> i64 ! ArenaError {",
          "  val m: mut []i64 = s.get_mut()?",
          "  return m[0]",
          "}",
          "fn run_p08() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val p: arena(mut) Node = new arena(a) Node { kind: 10, sub: Sub { v: 3 } }",
          "  // 1. E0106-P17 同构链式调用",
          "  val r1: i64 = p.get_mut()?.bump(5)",
          "  val r2: i64 = p.get_mut()?.sub.bump(4)",
          "  // 2. 同句双调：首次调用退出即释放写守卫",
          "  val r_dbl: i64 = p.get_mut()?.bump(4) + p.get_mut()?.bump(1)",
          "  val s: arena(mut) []Node = a.alloc_slice_fill(2, Node { kind: 20, sub: Sub { v: 1 } })",
          "  val r3: i64 = s.get_mut()?[0].bump(6)",
          "  val r4: i64 = s.get_mut()?[0].sub.bump(2)",
          "  // 3. 反向 L0 视图保护 #1：if 分支逃逸切片视图",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(2, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(2, 20)",
          "  var c1: i64 = 0",
          "  if true {",
          "    val sl: []i64 = if true { s1.get()? } else { s2.get()? }",
          "    val hit: i64 = try_mut_slice(s1) catch e {",
          "      match e {",
          "        ArenaError.Borrowed -> 100",
          "        ArenaError.Invalid -> -1",
          "      }",
          "    }",
          "    c1 = hit + sl[0]",
          "  }",
          "  // 离开块后守卫应已释放，s1.get_mut()? 恢复可用",
          "  val after1: i64 = try_mut_slice(s1)?",
          "  // 4. 反向 L0 视图保护 #2：if <x> is <pat> 模式分支逃逸切片视图（step0_notes 补触点）",
          "  var c2: i64 = 0",
          "  val opt: i64? = 7",
          "  if true {",
          "    val sl2: []i64 = if opt is some(_) { s1.get()? } else { s2.get()? }",
          "    val hit2: i64 = try_mut_slice(s1) catch e {",
          "      match e {",
          "        ArenaError.Borrowed -> 200",
          "        ArenaError.Invalid -> -1",
          "      }",
          "    }",
          "    c2 = hit2 + sl2[0]",
          "  }",
          "  // 5. 反向 L0 视图保护 #3：match 臂逃逸切片视图",
          "  var c3: i64 = 0",
          "  if true {",
          "    val sl3: []i64 = match true {",
          "      true -> s1.get()?",
          "      false -> s2.get()?",
          "    }",
          "    val hit3: i64 = try_mut_slice(s1) catch e {",
          "      match e {",
          "        ArenaError.Borrowed -> 300",
          "        ArenaError.Invalid -> -1",
          "      }",
          "    }",
          "    c3 = hit3 + sl3[0]",
          "  }",
          "  return r1 + r2 + r_dbl + r3 + r4 + c1 + after1 + c2 + c3",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // r1=15, r2=7, r_dbl=(19+20)=39, r3=26, r4=3, c1=110, after1=10, c2=210, c3=310 => 730
      assertDualPassInt(dir, sharedCache, p08Jn, "run_p08", 730, sanFlags);

      // 6. 返工补齐：控制流壳临时视图不进入绑定时必须按语句/迭代释放（r01 五格 + 嵌套 if 绑定 + if 条件临时 + var 视图重绑）
      const p08R01Jn = join(dir, "p08_r01_view_promote.jn");
      writeFileSync(
        p08R01Jn,
        [
          "fn try_mut_slice(s: arena(mut) []i64) -> i64 ! ArenaError {",
          "  val m: mut []i64 = s.get_mut()?",
          "  return m[0]",
          "}",
          "fn probe(s: arena(mut) []i64) -> i64 {",
          "  val hit: i64 = try_mut_slice(s) catch e {",
          "    match e {",
          "      ArenaError.Borrowed -> 100",
          "      ArenaError.Invalid -> -1",
          "    }",
          "  }",
          "  return hit",
          "}",
          "fn sum2(x: []i64) -> i64 { return x[0] + x[1] }",
          "fn r01_cond_only() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var i: i64 = 0",
          "  while i < (if c { s1.get()? } else { s2.get()? })[0] {",
          "    i += 1",
          "  }",
          "  return i * 1000 + probe(s1)",
          "}",
          "fn r01_body_only() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var r: i64 = 0",
          "  var k: i64 = 0",
          "  while k < 3 {",
          "    r += (if c { s1.get()? } else { s2.get()? })[1]",
          "    k += 1",
          "  }",
          "  return r * 1000 + probe(s1)",
          "}",
          "fn r01_stmt_once() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  val x: i64 = (if c { s1.get()? } else { s2.get()? })[1]",
          "  return x * 1000 + probe(s1)",
          "}",
          "fn r01_arg_once() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  val x: i64 = sum2(match c {",
          "    true -> s1.get()?",
          "    false -> s2.get()?",
          "  })",
          "  return x * 1000 + probe(s1)",
          "}",
          "fn r01_cond_leak() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var i: i64 = 0",
          "  while i < (if c { s1.get()? } else { s2.get()? })[0] {",
          "    i += 1",
          "  }",
          "  return i",
          "}",
          "fn r01_nested_if_bind() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var r: i64 = 0",
          "  if true {",
          "    val v1: []i64 = if c { if c { s1.get()? } else { s2.get()? } } else { s2.get()? }",
          "    r += probe(s1) + v1[0]",
          "  }",
          "  r += probe(s1) * 1000",
          "  return r",
          "}",
          "fn r01_if_cond_temp() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var hit: i64 = 0",
          "  if (if c { s1.get()? } else { s2.get()? })[0] == 10 {",
          "    hit = 1",
          "  }",
          "  // if 语句结束后条件临时守卫必须已释放，probe(s1) 应恢复可读返回 10",
          "  return hit * 1000 + probe(s1)",
          "}",
          "fn r01_var_view_rebind() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(512)",
          "  val s1: arena(mut) []i64 = a.alloc_slice_fill(3, 10)",
          "  val s2: arena(mut) []i64 = a.alloc_slice_fill(3, 20)",
          "  val c: bool = true",
          "  var out: i64 = 0",
          "  if true {",
          "    var sl: []i64 = s2.get()?",
          "    sl = if c { s1.get()? } else { s2.get()? }",
          "    out = probe(s1) + sl[0]",
          "  }",
          "  return out + probe(s1) * 1000",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_cond_only", 10010, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_body_only", 30010, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_stmt_once", 10010, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_arg_once", 20010, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_cond_leak", 10, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_nested_if_bind", 10110, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_if_cond_temp", 1010, sanFlags);
      assertDualPassInt(dir, sharedCache, p08R01Jn, "r01_var_view_rebind", 10110, sanFlags);
    });

    // -----------------------------------------------------------------------
    // P0-9：用户 fn assert / ok / err 及局部绑定遮蔽内建自由函数（含 .jni 蓝图测试）
    // -----------------------------------------------------------------------
    runCase("P0_09_user_fn_shadows_builtin_free_fns", () => {
      const dir = mkdtempSync(join(rootTmp, "p09-"));
      // 1. E0317-P8 同构 + 用户 fn ok / fn err + 局部 val assert
      const p09aJn = join(dir, "p09_shadow.jn");
      writeFileSync(
        p09aJn,
        [
          "fn assert(mut acc: i64, delta: i64) -> void {",
          "  acc = acc + delta",
          "}",
          "fn ok(x: i64) -> i64 { return x * 2 }",
          "fn err(x: i64) -> i64 { return x + 5 }",
          "fn run_p09a() -> i64 {",
          "  var total: i64 = 10",
          "  assert(mut total, 32)",
          "  val a: i64 = ok(7)",
          "  val b: i64 = err(3)",
          "  return total + a + b",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 42 + 14 + 8 = 64
      assertDualPassInt(dir, sharedCache, p09aJn, "run_p09a", 64, sanFlags);

      // 2. E0317-P9 同构：配对 .jni / .jn 蓝图测试
      const p09bJni = join(dir, "case_p09.jni");
      const p09bJn = join(dir, "case_p09.jn");
      writeFileSync(
        p09bJni,
        [
          "```jenny_decl",
          "module case_p09",
          "pub fn assert(x: i64) -> i64",
          "pub fn use_assert() -> i64",
          "```",
          "```jenny_test",
          "assert(41) => 42",
          'test "user_assert_in_blueprint_test" {',
          "  val r: i64 = assert(41)",
          "  if r != 42 {",
          "    val a: [1]i64 = [0]",
          "    val i: isize = 5",
          "    val _boom: i64 = a[i]",
          "  }",
          "}",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        p09bJn,
        [
          "module case_p09",
          "pub fn assert(x: i64) -> i64 { return x + 1 }",
          "pub fn use_assert() -> i64 { return assert(41) }",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtBp = runJrtBlueprintTests([p09bJni, p09bJn]);
      assert.ok(jrtBp.length >= 2 && jrtBp.every((t) => t.kind === "pass"), `jrt 蓝图测试失败：${JSON.stringify(jrtBp)}`);
      const prepBp = prepareCheckedCoreProgram(p09bJn, { targetPtrBytes: 8 });
      assert.equal(prepBp.totalErrors, 0, `p09b check 失败：\n${formatCheckDiags(prepBp)}`);
      const c99Bp = runC99BlueprintTests(
        {
          files: prepBp.coreFiles,
          blueprintFiles: prepBp.blueprintFiles,
          entryBlueprintFiles: prepBp.entryBlueprintFiles,
          entryFile: p09bJn,
          targetPtrBytes: 8,
        },
        { auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
        { auditAlloc: true },
      );
      assert.equal(c99Bp.failed, 0, `C99 蓝图测试失败：${JSON.stringify(c99Bp.cases)} stderr=${c99Bp.run.stderr}`);
      assert.equal(c99Bp.passed, jrtBp.length);
      assert.equal(c99Bp.run.auditLiveAllocs, 0, `C99 蓝图测试活块应为 0，stderr=${c99Bp.run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // P0-10：真 32 位 `--target-bits=32` 旁路帧栈 `new stack` 域退出 0 泄漏（fn 与 all_fns 双入口）
    // -----------------------------------------------------------------------
    runCase("P0_10_bits32_rt_stack_domain_teardown_zero_leak", () => {
      const dir = mkdtempSync(join(rootTmp, "p10-"));
      const p10Jn = join(dir, "p10_stack32.jn");
      writeFileSync(
        p10Jn,
        [
          "fn use_stack_once() -> i64 {",
          "  val n: isize = 16",
          "  val buf: mut []i64 = new stack [n]i64 { fill: 3 }",
          "  val i0: isize = 0",
          "  val i15: isize = 15",
          "  buf[i0] = 10",
          "  return buf[i0] + buf[i15]",
          "}",
          "fn use_stack_big() -> i64 {",
          "  val n: isize = 10000",
          "  val buf: mut []i64 = new stack [n]i64 { fill: 1 }",
          "  val i0: isize = 0",
          "  val last: isize = 9999",
          "  return buf[i0] + buf[last]",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // 64 位先跑通
      assertDualPassInt(dir, sharedCache, p10Jn, "use_stack_once", 13, sanFlags);
      if (bits32Supported) {
        const r32Fn = buildAndRunC99Fn(dir, sharedCache, p10Jn, "use_stack_once", {
          targetPtrBytes: 4,
          auditAlloc: true,
        });
        assert.equal(r32Fn.run.exitCode, 0, `32 位 fn 入口退出码非 0：${r32Fn.run.exitCode} stderr=${r32Fn.run.stderr}`);
        assert.equal(r32Fn.run.stdout.trim(), "13");
        assert.equal(r32Fn.run.auditLiveAllocs, 0, `32 位 fn 入口 rt_stack 泄漏：${r32Fn.run.stderr}`);

        const r32All = buildAndRunC99Fn(dir, sharedCache, p10Jn, "use_stack_once", {
          targetPtrBytes: 4,
          auditAlloc: true,
          entryMode: { kind: "all_fns" },
        });
        assert.equal(r32All.run.exitCode, 0, `32 位 all_fns 入口退出码非 0：${r32All.run.exitCode} stderr=${r32All.run.stderr}`);
        assert.equal(r32All.run.auditLiveAllocs, 0, `32 位 all_fns 入口 rt_stack 泄漏：${r32All.run.stderr}`);
      }
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  return {
    passed,
    failed,
    total: passed + failed,
    elapsedMs: Date.now() - t0,
    sanitizerUsed: sanFlags !== undefined,
    bits32Used: bits32Supported,
  };
}

const isDirectEntry =
  process.argv[1] !== undefined && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isDirectEntry) {
  const s = runC99P0SafetyTests(false);
  console.log(
    `p0_safety_tests：${s.passed} / ${s.total} 通过（${s.elapsedMs}ms；sanitize=${String(s.sanitizerUsed)} bits32=${String(s.bits32Used)}）`,
  );
  if (s.failed > 0) process.exit(1);
}
