// ============================================================================
// tests/c99/core_tests —— C99-2a 核心同步代码生成器、原生驱动与 CLI 端到端测试套件
//
// 既可独立运行：`cd compiler && node tests/c99/core_tests.ts`
// 亦导出 `runC99CoreTests()` 接入 E49（T09）统一回归。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  C99UnsupportedError,
  generateC99Program,
  probeHost32BitSupport,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { runJennySync } from "../../src/jenny_cli.ts";

export interface CoreTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

/** 格式化前端检查诊断，便于测试失败时一眼定位 */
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

/** 捕获同步 CLI 调用的 stdout/stderr 与返回码 */
function captureCli(argv: readonly string[]): { readonly code: number; readonly stdout: string; readonly stderr: string } {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origStderrWrite = process.stderr.write.bind(process.stderr);

  console.log = (...xs: unknown[]) => { outChunks.push(`${xs.map(String).join(" ")}\n`); };
  console.error = (...xs: unknown[]) => { errChunks.push(`${xs.map(String).join(" ")}\n`); };
  (process.stdout as { write: unknown }).write = (chunk: string | Uint8Array) => {
    outChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  };
  (process.stderr as { write: unknown }).write = (chunk: string | Uint8Array) => {
    errChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  };

  let code = 1;
  try {
    code = runJennySync(argv);
  } finally {
    console.log = origLog;
    console.error = origErr;
    (process.stdout as { write: unknown }).write = origStdoutWrite;
    (process.stderr as { write: unknown }).write = origStderrWrite;
  }
  return { code, stdout: outChunks.join(""), stderr: errChunks.join("") };
}

/** 用 jrt 执行 .jn/.jni 的全部蓝图测试并返回每条用例的结果种类 */
function runJrtTests(files: readonly string[]): readonly { readonly name: string; readonly kind: string; readonly detail: string }[] {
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

/** 公共编译运行封装：先 check（断言 0 错）→ C99 生成 → 编译 → 带活块审计运行（断言 live_allocs == 0） */
function buildAndRunC99(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  opts: {
    readonly entryMode?: { readonly kind: "main" } | { readonly kind: "fn"; readonly fnName: string } | { readonly kind: "all_fns" };
    readonly targetPtrBytes?: 4 | 8;
    readonly sanitize?: readonly string[];
    readonly release?: boolean;
    readonly auditAlloc?: boolean;
    readonly emitCDir?: string | null;
    readonly lineDirectives?: boolean;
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
      entryFile,
      targetPtrBytes: ptrBytes,
    },
    {
      entryMode: opts.entryMode ?? { kind: "main" },
      auditAlloc,
      release: opts.release ?? false,
      lineDirectives: opts.lineDirectives ?? true,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const binPath = join(workDir, `app_${ptrBytes * 8}_${Math.random().toString(16).slice(2, 8)}${exeExt}`);
  const build = buildC99Binary(gen, {
    outputPath: binPath,
    cacheDir,
    release: opts.release ?? false,
    sanitize: opts.sanitize,
    emitCDir: opts.emitCDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc });
  if (auditAlloc && run.exitCode === 0) {
    assert.equal(run.auditLiveAllocs, 0, `活块审计应为 0（${entryFile}），stderr=${run.stderr}`);
  }
  return { gen, build, run };
}

export function runC99CoreTests(quiet = false): CoreTestSummary {
  const t0 = Date.now();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-c99-core-"));
  const sharedCache = defaultC99TestCacheDir();
  let passed = 0;
  let failed = 0;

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
    // C01：标量、整数溢出/除零、浮点、char/UTF-8、cast、uncheck 与 jrt 一致性
    // -----------------------------------------------------------------------
    runCase("C01_scalars_arith_overflow_float_char_cast", () => {
      const dir = mkdtempSync(join(rootTmp, "c01-"));
      const jn = join(dir, "scalars.jn");
      const jni = join(dir, "scalars.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub fn add_checked(a: i64, b: i64) -> i64",
          "pub fn div_checked(a: i64, b: i64) -> i64",
          "pub fn rem_checked(a: i64, b: i64) -> i64",
          "pub fn div32_checked(a: i32, b: i32) -> i32",
          "pub fn rem32_checked(a: i32, b: i32) -> i32",
          "pub fn uncheck_sum(xs: []i64) -> i64",
          "pub fn scalar_suite() -> i64",
          "pub fn min_lit_suite() -> i64",
          "```",
          "```jenny_test",
          "add_checked(10, 32) => 42",
          "uncheck_sum([3]i64 { 10, 20, 12 }.as_slice()) => 42",
          "scalar_suite() => 1",
          "min_lit_suite() => 1",
          'test "overflow_fault" {',
          "    val _: i64 = add_checked(i64.MAX, 1)",
          "}",
          'test "divzero_fault" {',
          "    val _: i64 = div_checked(10, 0)",
          "}",
          'test "i32_min_div_fault" {',
          "    val a: i32 = -2147483648",
          "    val _: i32 = div32_checked(a, -1)",
          "}",
          'test "i32_min_rem_fault" {',
          "    val a: i32 = -2147483648",
          "    val _: i32 = rem32_checked(a, -1)",
          "}",
          'test "i64_min_div_fault" {',
          "    val a: i64 = -9223372036854775808",
          "    val _: i64 = div_checked(a, -1)",
          "}",
          'test "i64_min_rem_fault" {',
          "    val a: i64 = -9223372036854775808",
          "    val _: i64 = rem_checked(a, -1)",
          "}",
          'test "i8_min_neg_fault" {',
          "    val a: i8 = -128",
          "    val _: i8 = -a",
          "}",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub fn add_checked(a: i64, b: i64) -> i64 {",
          "    return a + b",
          "}",
          "pub fn div_checked(a: i64, b: i64) -> i64 {",
          "    return a / b",
          "}",
          "pub fn rem_checked(a: i64, b: i64) -> i64 {",
          "    return a % b",
          "}",
          "pub fn div32_checked(a: i32, b: i32) -> i32 {",
          "    return a / b",
          "}",
          "pub fn rem32_checked(a: i32, b: i32) -> i32 {",
          "    return a % b",
          "}",
          "fn take_i8(x: i8) -> i64 { return x.as<i64>() }",
          "fn ret_i16_min() -> i16 { return -32768 }",
          "pub fn min_lit_suite() -> i64 {",
          "    val a8: i8 = -128",
          "    val a16: i16 = ret_i16_min()",
          "    val a32: i32 = -2147483648",
          "    val a64: i64 = -9223372036854775808",
          "    assert(a8 == i8.MIN && take_i8(-128) == -128)",
          "    assert(a16 == i16.MIN)",
          "    assert(a32 == i32.MIN)",
          "    assert(a64 == i64.MIN)",
          "    return 1",
          "}",
          "pub fn uncheck_sum(xs: []i64) -> i64 {",
          "    var total: i64 = 0",
          "    var i: isize = 0",
          "    while i < xs.len() {",
          "        uncheck (xs) {",
          "            total += xs[i]",
          "        }",
          "        i += 1",
          "    }",
          "    return total",
          "}",
          "pub fn scalar_suite() -> i64 {",
          "    val a8: i8 = 120",
          "    val b8: i8 = 20",
          "    val w: i8 = a8.wrapping_add(b8)",
          "    assert(w == -116)",
          "    val u1: u8 = 250",
          "    val u2: u8 = 20",
          "    val sat: u8 = u1.saturating_add(u2)",
          "    assert(sat == 255)",
          "    val ca: i8? = a8.checked_add(b8)",
          "    assert(ca == null)",
          "    val c100: i8 = 100",
          "    val cb: i8? = c100.checked_add(b8)",
          "    assert(cb == 120)",
          "    val v16: u16 = 0x1234",
          "    val le: [2]u8 = v16.to_le_bytes()",
          "    assert(le[0] == 0x34 && le[1] == 0x12)",
          "    assert(u16.from_le_bytes(le) == 0x1234)",
          "    val bits: u32 = 0b10110",
          "    assert(bits.count_ones() == 3)",
          "    val f: f64 = 9.0",
          "    assert(f.sqrt() == 3.0)",
          "    assert(f64.NAN.is_nan())",
          "    val big: i64 = 300",
          "    val ok200: i64 = 200",
          "    val neg1: i64 = -1",
          "    assert(big.try_as<u8>() is err(CastError.OutOfRange))",
          "    val u200: u8 = ok200.try_as<u8>() catch _ { 0 }",
          "    assert(u200 == 200)",
          "    assert(neg1.try_as<u8>() is err(CastError.OutOfRange))",
          "    val cp: u32 = 0x4E2D",
          "    val ch: char? = char.from_u32(cp)",
          "    assert(ch != null)",
          "    val ws_ok: char = ' '",
          "    val vtab: char = '\\u{0b}'",
          "    assert(ws_ok.is_ascii_whitespace())",
          "    assert(!vtab.is_ascii_whitespace())",
          "    return 1",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );

      const prepared = prepareCheckedCoreProgram(jn);
      assert.equal(prepared.totalErrors, 0, `C01 check 应零错误：\n${formatCheckDiags(prepared)}`);
      const suite = runC99BlueprintTests(
        { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile: jn, targetPtrBytes: 8 },
        { auditAlloc: true },
        { cacheDir: sharedCache },
        { auditAlloc: true },
      );
      const jrtOut = runJrtTests([jni, jn]);

      assert.equal(suite.total, 11, "C01 应有 11 条测试");
      assert.equal(suite.passed, 4, `C01 应 4 条通过（实际：${JSON.stringify(suite.cases)}）`);
      assert.equal(suite.failed, 7, "C01 应 7 条故障用例按 fault 失败");
      for (const [faultName, expectedCode] of [
        ["overflow_fault", "INTEGER_OVERFLOW"],
        ["divzero_fault", "DIVIDE_BY_ZERO"],
        ["i32_min_div_fault", "INTEGER_OVERFLOW"],
        ["i32_min_rem_fault", "INTEGER_OVERFLOW"],
        ["i64_min_div_fault", "INTEGER_OVERFLOW"],
        ["i64_min_rem_fault", "INTEGER_OVERFLOW"],
        ["i8_min_neg_fault", "INTEGER_OVERFLOW"],
      ] as const) {
        const fc = suite.cases.find((c) => c.name === faultName);
        assert.ok(fc !== undefined && !fc.passed && fc.detail.includes(expectedCode), `${faultName} 应报 ${expectedCode}，实际：${fc?.detail}`);
      }
      assert.equal(jrtOut.filter((o) => o.kind === "pass").length, 4, `jrt C01 pass 数一致，实际：${JSON.stringify(jrtOut)}`);
      assert.equal(jrtOut.filter((o) => o.kind === "fault").length, 7, "jrt C01 fault 数一致");
      assert.equal(suite.run.auditLiveAllocs, 0, "C01 活块审计为 0");
    });

    // -----------------------------------------------------------------------
    // C02：String/str/literal、UTF-8、动态池与 P-40 哈希逐位一致（M3 靶点）
    // -----------------------------------------------------------------------
    runCase("C02_strings_utf8_and_p40_hash_jrt_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "c02-"));
      const jn = join(dir, "strings.jn");
      const jni = join(dir, "strings.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub struct Pair { pub a: i64, pub b: String }",
          "pub fn hash_empty() -> u32",
          "pub fn hash_ascii() -> u32",
          "pub fn hash_utf8() -> u32",
          "pub fn hash_int_neg() -> u32",
          "pub fn hash_struct() -> u32",
          "pub fn string_ops_ok() -> bool",
          "```",
          "```jenny_test",
          "string_ops_ok() => true",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub fn hash_empty() -> u32 { return \"\".hash() }",
          "pub fn hash_ascii() -> u32 { return String.from_str(\"hello-jenny\").hash() }",
          "pub fn hash_utf8() -> u32 { return String.from_str(\"你好世界\").hash() }",
          "pub fn hash_int_neg() -> u32 { val x: i64 = -42; return x.hash() }",
          "pub fn hash_struct() -> u32 {",
          "    val p = Pair { a: 7, b: String.from_str(\"abc\") }",
          "    return p.hash()",
          "}",
          "pub fn string_ops_ok() -> bool {",
          "    var s: String = String.from_str(\"  hello\")",
          "    s.push_str(\" world\\u{0b} \")",
          "    val trimmed: str = s.trim()",
          "    assert(trimmed == \"hello world\")",
          "    assert(trimmed.starts_with(\"hello\"))",
          "    assert(trimmed.ends_with(\"world\"))",
          "    assert(trimmed.contains(\"o w\"))",
          "    val fpos: isize? = trimmed.find(\"world\")",
          "    assert(fpos == 6)",
          "    val u: String = String.from_str(\"A中B\")",
          "    var cp_count: i64 = 0",
          "    for c in u {",
          "        cp_count += 1",
          "    }",
          "    assert(cp_count == 3)",
          "    val ok_u8: String = String.from_utf8(u.as_bytes()) catch _ { return false }",
          "    assert(ok_u8 == \"A中B\")",
          "    val bad_bytes = [2]u8 { 0xFF, 0xFE }",
          "    val bad_res: String ! StrError = String.from_utf8(bad_bytes.as_slice())",
          "    assert(bad_res is err(StrError.InvalidUtf8))",
          "    val lossy: String = String.from_utf8_lossy(bad_bytes.as_slice())",
          "    assert(lossy.len() > 0)",
          "    return true",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );

      // 运行 --all 入口打印 6 个自由函数返回值，再与 jrt 逐项精确比对（含 5 项 P-40 哈希）
      const { run } = buildAndRunC99(dir, sharedCache, jn, { entryMode: { kind: "all_fns" } });
      assert.equal(run.exitCode, 0, `C02 运行失败：stderr=${run.stderr}`);
      const c99Map = new Map<string, string>();
      for (const line of run.stdout.trim().split(/\r?\n/)) {
        const m = /^(\S+)\s*=>\s*(.+)$/.exec(line.trim());
        if (m !== null) c99Map.set(m[1]!, m[2]!.trim());
      }
      assert.equal(c99Map.get("string_ops_ok"), "true");

      const p1 = parseSource(readFileSync(jni, "utf8"), jni);
      const p2 = parseSource(readFileSync(jn, "utf8"), jn);
      const ld = load([...p1.inputs, ...p2.inputs]);
      const fnNames = ["hash_empty", "hash_ascii", "hash_utf8", "hash_int_neg", "hash_struct"];
      const fnsRec = ld.fns as Record<string, () => unknown>;
      for (const fnName of fnNames) {
        const raw = fnsRec[fnName]!() as { readonly v?: unknown } | unknown;
        const jrtVal = String(raw !== null && typeof raw === "object" && "v" in raw ? (raw as { v: unknown }).v : raw);
        assert.equal(c99Map.get(fnName), jrtVal, `P-40 哈希不一致（${fnName}）：C99=${c99Map.get(fnName)} vs jrt=${jrtVal}`);
      }
    });

    // -----------------------------------------------------------------------
    // C03：结构体/枚举/元组/数组/切片/可空/泛型单态化/模式匹配/控制流
    // -----------------------------------------------------------------------
    runCase("C03_aggregates_generics_patterns_control_flow", () => {
      const dir = mkdtempSync(join(rootTmp, "c03-"));
      const jn = join(dir, "agg.jn");
      writeFileSync(
        jn,
        [
          "struct Box<T: NonView> { pub v: T, pub tag: i64 = 10 }",
          "enum Shape {",
          "    Empty,",
          "    Circle(i64),",
          "    Rect { w: i64, h: i64 }",
          "}",
          "fn id<T: NonView>(own x: T) -> T { return own x }",
          "fn area(s: Shape) -> i64 {",
          "    return match s {",
          "        Shape.Empty -> 0",
          "        Shape.Circle(r) if r > 0 -> r * r * 3",
          "        Shape.Circle(_) -> -1",
          "        Shape.Rect { w, h } -> w * h",
          "    }",
          "}",
          "fn main() -> i64 {",
          "    val b1 = Box<i64> { v: 5 }",
          "    assert(b1.v == 5 && b1.tag == 10)",
          "    val b2: String = id<String>(String.from_str(\"generic-ok\"))",
          "    assert(b2 == \"generic-ok\")",
          "    assert(area(Shape.Empty) == 0)",
          "    assert(area(Shape.Circle(4)) == 48)",
          "    assert(area(Shape.Circle(-2)) == -1)",
          "    assert(area(Shape.Rect { w: 6, h: 7 }) == 42)",
          "    val tup: (i64, String) = (10, String.from_str(\"hi\"))",
          "    assert(tup.p0 == 10 && tup.p1 == \"hi\")",
          "    val (ta, tb) = tup",
          "    assert(ta == 10 && tb == \"hi\")",
          "    var opt: String? = String.from_str(\"opt-val\")",
          "    val taken: String? = opt.take()",
          "    assert(opt == null)",
          "    val unwrapped: String = taken ?? String.from_str(\"fallback\")",
          "    assert(unwrapped == \"opt-val\")",
          "    var arr = [4]i64 { 1, 2, 3, 4 }",
          "    assert(arr[1..3].len() == 2 && arr[1..3][0] == 2 && arr[1..3][1] == 3)",
          "    arr.swap(0, 3)",
          "    assert(arr[0] == 4 && arr[3] == 1)",
          "    var sum: i64 = 0",
          "    :outer for i in 0..5 {",
          "        for j in 0..=3 {",
          "            if j == 2 { continue }",
          "            if i == 3 { break :outer }",
          "            sum += i * 10 + j",
          "        }",
          "    }",
          "    assert(sum == 102)",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `C03 失败：stderr=${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C04：Vec/SlotBuf/heap/own *p + Drop LIFO + ConstructTxnPlan 部分构造回滚（M2 靶点）
    // -----------------------------------------------------------------------
    runCase("C04_vec_slotbuf_heap_drop_and_construct_rollback", () => {
      const dir = mkdtempSync(join(rootTmp, "c04-"));
      const jn = join(dir, "mem.jn");
      writeFileSync(
        jn,
        [
          "error MakeErr { Boom }",
          "struct Res {",
          "    pub id: i64,",
          "    pub label: String",
          "}",
          "impl Res {",
          "    pub fn drop(own self) {",
          "        val _: isize = self.label.len()",
          "    }",
          "}",
          "struct PairRes {",
          "    pub first: Res,",
          "    pub second: Res",
          "}",
          "fn mk_res(id: i64, fail: bool) -> Res ! MakeErr {",
          "    if fail { raise MakeErr.Boom }",
          "    return Res { id: id, label: String.from_str(\"res-\") + id.to_string() }",
          "}",
          "fn partial_construct() -> PairRes ! MakeErr {",
          "    val p = PairRes {",
          "        first: mk_res(101, fail: false)?,",
          "        second: mk_res(102, fail: true)?",
          "    }",
          "    return p",
          "}",
          "fn drop_scope_test() -> void {",
          "    val a = Res { id: 1, label: String.from_str(\"one\") }",
          "    val b = Res { id: 2, label: String.from_str(\"two\") }",
          "    drop a",
          "    assert(b.id == 2)",
          "}",
          "fn main() -> i64 {",
          "    var v: Vec<String> = Vec.new()",
          "    v.push(String.from_str(\"a\"))",
          "    v.push(String.from_str(\"b\"))",
          "    v.push(String.from_str(\"c\"))",
          "    v.insert(1, String.from_str(\"X\"))",
          "    assert(v.len() == 4 && v[1] == \"X\")",
          "    val rem: String = v.remove(1)",
          "    assert(rem == \"X\" && v.len() == 3)",
          "    val popped: String? = v.pop()",
          "    assert(popped != null)",
          "    v.truncate(1)",
          "    assert(v.len() == 1 && v[0] == \"a\")",
          "    v.clear()",
          "    assert(v.is_empty())",
          "    var sb: SlotBuf<String> = SlotBuf.new(2)",
          "    val p0: SlotPut<String> = sb.put(String.from_str(\"s0\"))",
          "    val p1: SlotPut<String> = sb.put(String.from_str(\"s1\"))",
          "    val p2: SlotPut<String> = sb.put(String.from_str(\"overflow\"))",
          "    assert(p0 is SlotPut.Placed(0))",
          "    assert(p1 is SlotPut.Placed(1))",
          "    assert(p2 is SlotPut.Full(_))",
          "    assert(sb.len() == 2 && sb.is_occupied(0))",
          "    val t0: String? = sb.take(0)",
          "    assert(t0 != null && sb.len() == 1 && !sb.is_occupied(0))",
          "    sb.clear()",
          "    assert(sb.len() == 0)",
          "    val hp: heap String = new heap String.from_str(\"boxed\")",
          "    assert((*hp).len() == 5)",
          "    val unboxed: String = own *hp",
          "    assert(unboxed == \"boxed\")",
          "    val pr: PairRes ! MakeErr = partial_construct()",
          "    assert(pr is err(MakeErr.Boom))",
          "    drop_scope_test()",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `C04 失败：stderr=${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C05：错误系统（节点、parent 链、自定义 message、format、into_parent）
    // -----------------------------------------------------------------------
    runCase("C05_errors_nodes_parent_chain_and_format", () => {
      const dir = mkdtempSync(join(rootTmp, "c05-"));
      const jn = join(dir, "errs.jn");
      writeFileSync(
        jn,
        [
          "error LowErr {",
          "    DiskFull = \"disk full\"",
          "}",
          "error AppErr {",
          "    Wrapped { detail: String, parent: AnyError } = \"app wrapped\"",
          "}",
          "fn low() -> i64 ! LowErr {",
          "    raise LowErr.DiskFull",
          "}",
          "fn high() -> i64 ! AppErr {",
          "    val x: i64 = low() catch e {",
          "        raise AppErr.Wrapped { detail: String.from_str(\"ctx-info\"), parent: e.to_any_error() }",
          "    }",
          "    return x",
          "}",
          "fn main() -> i64 {",
          "    val v: i64 = high() catch e {",
          "        val fmt: String = e.format()",
          "        assert(fmt.contains(\"app wrapped\"))",
          "        assert(fmt.contains(\"disk full\"))",
          "        assert(e is AppErr.Wrapped { detail, parent: _ } && detail == \"ctx-info\")",
          "        val par: AnyError? = e.into_parent()",
          "        assert(par != null)",
          "        99",
          "    }",
          "    assert(v == 99)",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `C05 失败：stderr=${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C06：Trait、dyn / heap dyn（own self 消费 thunk + 向下转型）与栈/堆闭包
    // -----------------------------------------------------------------------
    runCase("C06_traits_dyn_vtable_and_closures", () => {
      const dir = mkdtempSync(join(rootTmp, "c06-"));
      const jn = join(dir, "dyn_cl.jn");
      writeFileSync(
        jn,
        [
          "trait Speaker {",
          "    fn speak(self) -> i64",
          "    fn finish(own self) -> i64",
          "}",
          "struct Dog { pub bark: i64, pub name: String }",
          "impl Speaker for Dog {",
          "    fn speak(self) -> i64 { return self.bark }",
          "    fn finish(own self) -> i64 { return self.bark + self.name.len().as<i64>() }",
          "}",
          "fn call_dyn(d: dyn Speaker) -> i64 {",
          "    val tid_match: bool = (d.dyn_type_id() == typeid<Dog>())",
          "    assert(tid_match)",
          "    if d is Dog(v) {",
          "        assert(v.bark == 7)",
          "    }",
          "    return d.speak()",
          "}",
          "fn apply(f: fn(i64) -> i64, x: i64) -> i64 { return f(x) }",
          "fn make_heap_adder(base: i64) -> heap fn(i64) -> i64 {",
          "    val tag: String = String.from_str(\"tag\")",
          "    return new heap fn[copy base, own tag](x: i64) -> i64 => x + base + tag.len().as<i64>()",
          "}",
          "fn main() -> i64 {",
          "    val d = Dog { bark: 7, name: String.from_str(\"rex\") }",
          "    assert(call_dyn(d) == 7)",
          "    val hd: heap dyn Speaker = new heap Dog { bark: 10, name: String.from_str(\"fido\") }",
          "    assert(hd.speak() == 10)",
          "    val fin: i64 = hd.finish()",
          "    assert(fin == 14)",
          "    var acc: i64 = 5",
          "    val st_cl = fn[mut acc](x: i64) -> i64 { acc += x; return acc }",
          "    assert(apply(st_cl, 3) == 8)",
          "    assert(acc == 8)",
          "    val hfn: heap fn(i64) -> i64 = make_heap_adder(100)",
          "    assert(hfn(20) == 123)",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `C06 失败：stderr=${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C07：契约（requires / else err / ensures + old / invariant）与 .jni 蓝图测试
    // -----------------------------------------------------------------------
    runCase("C07_contracts_old_invariant_and_blueprint_tests", () => {
      const dir = mkdtempSync(join(rootTmp, "c07-"));
      const jn = join(dir, "contracts.jn");
      const jni = join(dir, "contracts.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub error ArgErr { Negative }",
          "pub fn safe_inc(x: i64) -> i64 ! ArgErr",
          "    requires x >= 0 else ArgErr.Negative",
          "    ensures result == old(x) + 1",
          "pub fn strict_pos(x: i64) -> i64",
          "    requires x > 0",
          "```",
          "```jenny_test",
          "safe_inc(41) => 42",
          "safe_inc(-1) => err(ArgErr.Negative)",
          "strict_pos(5) => 5",
          'test "contract_violation_isolated" {',
          "    val _: i64 = strict_pos(0)",
          "}",
          'test "runs_after_fault" {',
          "    assert(strict_pos(9) == 9)",
          "}",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub fn safe_inc(x: i64) -> i64 ! ArgErr {",
          "    return x + 1",
          "}",
          "pub fn strict_pos(x: i64) -> i64 {",
          "    return x",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const prepared = prepareCheckedCoreProgram(jn);
      assert.equal(prepared.totalErrors, 0, `C07 check 应零错误：\n${formatCheckDiags(prepared)}`);
      const suite = runC99BlueprintTests(
        { files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile: jn, targetPtrBytes: 8 },
        { auditAlloc: true },
        { cacheDir: sharedCache },
        { auditAlloc: true },
      );
      assert.equal(suite.total, 5, `C07 应 5 条，实际 stdout=${suite.run.stdout} stderr=${suite.run.stderr} exit=${suite.run.exitCode}`);
      assert.equal(suite.passed, 4, `C07 应 4 条通过，实际：${JSON.stringify(suite.cases)}`);
      assert.equal(suite.failed, 1);
      const viol = suite.cases.find((c) => c.name === "contract_violation_isolated");
      assert.ok(viol !== undefined && !viol.passed && viol.detail.includes("CONTRACT_VIOLATION"), `应报 CONTRACT_VIOLATION：${viol?.detail}`);
      assert.equal(suite.run.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // C08：真实 CLI 贯通（build / run --backend=c99 / test / 4 层诊断 / 缓存命中）
    // -----------------------------------------------------------------------
    runCase("C08_cli_build_run_test_diagnostics_and_rt_cache_hit", () => {
      const dir = mkdtempSync(join(rootTmp, "c08-"));
      const jn = join(dir, "cli_app.jn");
      const jni = join(dir, "cli_app.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub fn twice(x: i64) -> i64",
          "```",
          "```jenny_test",
          "twice(21) => 42",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub fn twice(x: i64) -> i64 { return x * 2 }",
          "fn main() -> i64 {",
          "    assert(twice(21) == 42)",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );

      // 1. --dump-lower
      const dumpRes = captureCli(["build", jn, "--dump-lower"]);
      assert.equal(dumpRes.code, 0, `dump-lower 失败：${dumpRes.stderr}`);
      assert.ok(dumpRes.stdout.includes("[Layouts]") && dumpRes.stdout.includes("[MonoFns]") && dumpRes.stdout.includes("[BuildCfg]"));

      // 2. build + --emit-c + 缓存未命中 -> 二次构建缓存命中且 mtime 不变
      const emitDir1 = join(dir, "emit1");
      const exeExt = process.platform === "win32" ? ".exe" : "";
      const outBin1 = join(dir, `cli_bin1${exeExt}`);
      const cliCache = join(dir, "cli-cache");
      const b1 = captureCli(["build", jn, "-o", outBin1, `--emit-c=${emitDir1}`, `--cache-dir=${cliCache}`, "--rt-audit=alloc"]);
      assert.equal(b1.code, 0, `build 1 失败：${b1.stderr}`);
      assert.ok(b1.stdout.includes("rtCache=miss"), `首次构建应 miss：${b1.stdout}`);
      assert.ok(
        existsSync(join(emitDir1, "jn_common.h")) &&
          existsSync(join(emitDir1, "jn_common.c")) &&
          existsSync(join(emitDir1, "jn_entry.c")) &&
          existsSync(join(emitDir1, "jenny_build_cfg.h")),
      );
      const emitCFiles1 = readdirSync(emitDir1).filter((f) => f.endsWith(".c")).map((f) => readFileSync(join(emitDir1, f), "utf8")).join("\n");
      assert.ok(emitCFiles1.includes("#line "), "默认 debug 应含 #line 指令");

      // 记录 libjenny_rt.a mtime
      const rtSub = join(cliCache, "rt");
      const hashes = readdirSync(rtSub).filter((x) => !x.startsWith("."));
      assert.equal(hashes.length, 1);
      const libPath = join(rtSub, hashes[0]!, "libjenny_rt.a");
      const mtime1 = statSync(libPath).mtimeMs;

      // 二次构建 + --no-line-directives
      const emitDir2 = join(dir, "emit2");
      const outBin2 = join(dir, `cli_bin2${exeExt}`);
      const b2 = captureCli(["build", jn, "-o", outBin2, `--emit-c=${emitDir2}`, `--cache-dir=${cliCache}`, "--rt-audit=alloc", "--no-line-directives"]);
      assert.equal(b2.code, 0, `build 2 失败：${b2.stderr}`);
      assert.ok(b2.stdout.includes("rtCache=hit"), `二次构建应命中缓存：${b2.stdout}`);
      assert.equal(statSync(libPath).mtimeMs, mtime1, "缓存命中时 libjenny_rt.a mtime 应严格不变");
      const emitCFiles2 = readdirSync(emitDir2).filter((f) => f.endsWith(".c")).map((f) => readFileSync(join(emitDir2, f), "utf8")).join("\n");
      assert.ok(!emitCFiles2.includes("#line "), "--no-line-directives 应无 #line");

      // 运行编译出的二进制
      const runBin = runC99Binary(outBin1, { auditAlloc: true });
      assert.equal(runBin.exitCode, 0);
      assert.equal(runBin.auditLiveAllocs, 0);

      // 3. jenny run --backend=c99
      const runC99 = captureCli(["run", jn, "--backend=c99", `--cache-dir=${cliCache}`]);
      assert.equal(runC99.code, 0, `run --backend=c99 失败：${runC99.stderr}`);

      // 4. jenny run 默认 --backend=js（向后兼容 100% 保持）
      const runJs = captureCli(["run", jni]);
      assert.equal(runJs.code, 0, `默认 run(js) 失败：${runJs.stderr}`);
      assert.ok(runJs.stdout.includes("通过 1"));

      // 5. jenny test 默认走 js（jrt），显式 --backend=c99 与 --backend=js 均通过
      const testDefault = captureCli(["test", jni]);
      assert.equal(testDefault.code, 0, `默认 test(js/jrt) 失败：${testDefault.stderr}`);
      assert.ok(testDefault.stdout.includes("通过 1"), `默认 test 应走 jrt 输出通过数，实得：${testDefault.stdout}`);

      const testC99 = captureCli(["test", jni, "--backend=c99", `--cache-dir=${cliCache}`, "--json"]);
      assert.equal(testC99.code, 0, `test --backend=c99 失败：${testC99.stderr}`);
      const parsedTest = JSON.parse(testC99.stdout) as { passed: number; failed: number; auditLiveAllocs: number };
      assert.equal(parsedTest.passed, 1);
      assert.equal(parsedTest.failed, 0);
      assert.equal(parsedTest.auditLiveAllocs, 0);

      const testJs = captureCli(["test", jni, "--backend=js"]);
      assert.equal(testJs.code, 0, `test --backend=js 失败：${testJs.stderr}`);

      // 6. 未知选项失败关闭
      const badFlag = captureCli(["build", jn, "--nonexistent-flag"]);
      assert.equal(badFlag.code, 1, "未知选项应返回退出码 1");
    });

    // -----------------------------------------------------------------------
    // C09：真实 32 位原生编译与运行（--target-bits=32 / -m32）
    // -----------------------------------------------------------------------
    runCase("C09_true_32bit_native_build_and_run", () => {
      if (!probeHost32BitSupport()) {
        if (process.platform === "linux" && process.arch !== "x64") {
          console.log(`  SKIP C09（当前 Linux ${process.arch} 宿主不支持 -m32 32 位原生编译）`);
          return;
        }
        assert.fail("当前宿主应支持 32 位原生编译（-m32 / i686）");
      }
      const dir = mkdtempSync(join(rootTmp, "c09-"));
      const jn = join(dir, "bits32.jn");
      writeFileSync(
        jn,
        [
          "fn main() -> i64 {",
          "    assert(isize.BITS == 32)",
          "    assert(isize.MAX == 2147483647)",
          "    assert(sizeof<isize>() == 4)",
          "    assert(sizeof<String>() == 8)",
          "    assert(sizeof<Vec<i64>>() == 12)",
          "    val n: isize = 42",
          "    val x: i32 = n",
          "    val s: String = String.from_str(\"32bit-ok-\") + x.to_string()",
          "    assert(s == \"32bit-ok-42\")",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn, { targetPtrBytes: 4 });
      assert.equal(run.exitCode, 0, `32 位运行失败：stderr=${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C10：Linux --sanitize=address,undefined（ASan + UBSan 零告警）
    // -----------------------------------------------------------------------
    runCase("C10_asan_ubsan_clean", () => {
      if (process.platform !== "linux") return;
      const dir = mkdtempSync(join(rootTmp, "c10-"));
      const jn = join(dir, "san.jn");
      writeFileSync(
        jn,
        [
          "error E { Fail { msg: String } = \"fail\" }",
          "struct Item { pub n: i64, pub s: String }",
          "fn mk(fail: bool) -> Item ! E {",
          "    if fail { raise E.Fail { msg: String.from_str(\"boom\") } }",
          "    return Item { n: 7, s: String.from_str(\"ok\") }",
          "}",
          "fn main() -> i64 {",
          "    var v: Vec<Item> = Vec.new()",
          "    for i in 0..8 {",
          "        v.push(Item { n: i, s: String.from_str(\"v\") + i.to_string() })",
          "    }",
          "    v.swap(0, 7)",
          "    val r: Item = mk(fail: true) catch e {",
          "        assert(e.format().contains(\"fail\"))",
          "        Item { n: 0, s: String.from_str(\"recovered\") }",
          "    }",
          "    assert(r.s == \"recovered\")",
          "    assert(v.len() == 8)",
          "    val hp: heap String = new heap String.from_str(\"san-heap\")",
          "    val u: String = own *hp",
          "    assert(u == \"san-heap\")",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = buildAndRunC99(dir, sharedCache, jn, {
        sanitize: ["address", "undefined"],
        auditAlloc: true,
      });
      assert.equal(run.exitCode, 0, `ASan/UBSan 失败：stderr=${run.stderr}`);
      assert.ok(!run.stderr.includes("ERROR: AddressSanitizer") && !run.stderr.includes("runtime error:"), `检测到 Sanitizer 告警：${run.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C11：失败关闭防线（forbid GC 策略与 v0.3/v0.4 延期特性拒绝）
    // -----------------------------------------------------------------------
    runCase("C11_fail_closed_deferred_domains", () => {
      const dir = mkdtempSync(join(rootTmp, "c11-"));
      // 1. gc_policy=forbid 下使用 gc 须失败关闭
      const fGc = join(dir, "gc_forbid.jn");
      writeFileSync(fGc, "fn main() { val g: gc i64 = new gc i64 { 1 }; assert(*g == 1) }\n", "utf8");
      const prepGc = prepareCheckedCoreProgram(fGc, { gcOpts: { gcPolicy: "cyclic" } });
      assert.throws(
        () => generateC99Program({ files: prepGc.coreFiles, blueprintFiles: prepGc.blueprintFiles, entryFile: fGc }, { gcPolicy: "forbid" }),
        (err: unknown) => err instanceof C99UnsupportedError && err.code === "GC_FORBIDDEN_BY_POLICY",
        "gcPolicy=forbid 下使用 gc 应抛 C99UnsupportedError(GC_FORBIDDEN_BY_POLICY)",
      );
      // 2. P-23b 放开后用户 iter fn 可正常生成 C99；仍延期的 v0.4 async fn 须失败关闭
      const fIter = join(dir, "iter_open.jn");
      writeFileSync(fIter, "iter fn gen() -> i64 { yield 1 }\nfn main() { for x in gen() { assert(x == 1) } }\n", "utf8");
      const prepIter = prepareCheckedCoreProgram(fIter, { gcOpts: { gcPolicy: "cyclic" } });
      const genIter = generateC99Program({ files: prepIter.coreFiles, blueprintFiles: prepIter.blueprintFiles, entryFile: fIter });
      assert.ok(genIter.cSource.length > 0, "P-23b 用户 iter fn 应成功生成 C99 源码");
      const fAsync = join(dir, "async_v04.jn");
      writeFileSync(fAsync, "async fn work() -> i64 { return 1 }\nfn main() {}\n", "utf8");
      const prepAsync = prepareCheckedCoreProgram(fAsync, { gcOpts: { gcPolicy: "cyclic" } });
      assert.throws(
        () => generateC99Program({ files: prepAsync.coreFiles, blueprintFiles: prepAsync.blueprintFiles, entryFile: fAsync }),
        (err: unknown) => err instanceof C99UnsupportedError && err.phase === "v0.4",
        "async fn 应抛 C99UnsupportedError(v0.4)",
      );
    });

    // -----------------------------------------------------------------------
    // C12：返工全回归（F1-F11：栈闭包 own 析构/拆栈、关联函数、泛型 impl/const/类型集/特化、
    //      Ordering 模式、多串切片、i64?.hash & 元组可空、Vec<heap fn>/Vec<heap dyn>、
    //      浮点 to_string 对齐 jrt、--all 故障隔离与 LowerUnsupportedError 结构化报错）
    // -----------------------------------------------------------------------
    runCase("C12_rework_f1_to_f12_parity_and_cli_isolation", () => {
      const dir = mkdtempSync(join(rootTmp, "c12-"));
      // 1. jrt 对照模块（F3/F4/F5/F6/F7/F8/F9/F10）
      const jn = join(dir, "parity.jn");
      const jni = join(dir, "parity.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub fn t_assoc() -> i64",
          "pub fn t_generic_impl_const_typeset_spec() -> i64",
          "pub fn t_ordering_str_slice_nullable_hash() -> i64",
          "pub fn t_vec_heap_fn_and_dyn() -> i64",
          "pub fn t_float_to_string_parity() -> i64",
          "```",
          "```jenny_test",
          "t_assoc() => 55",
          "t_generic_impl_const_typeset_spec() => 1",
          "t_ordering_str_slice_nullable_hash() => 1",
          "t_vec_heap_fn_and_dyn() => 1",
          "t_float_to_string_parity() => 1",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "struct Cnt { pub v: i64 }",
          "impl Cnt {",
          "    fn new() -> Cnt { return Cnt { v: 0 } }",
          "    fn with(v: i64) -> Cnt { return Cnt { v: v } }",
          "    fn bump(mut self) -> void { self.v += 1 }",
          "}",
          "struct W<T> { pub v: T, pub n: i64 }",
          "impl<T> W<T> {",
          "    fn make(own v: T, n: i64) -> W<T> { return W<T> { v: own v, n: n } }",
          "    fn count(self) -> i64 { return self.n }",
          "    fn elem_sz(self) -> isize { return sizeof<T>().as<isize>() }",
          "}",
          "trait Sizer { fn sz(self) -> isize }",
          "impl<T> Sizer for W<T> { fn sz(self) -> isize { return sizeof<T>().as<isize>() } }",
          "impl W<i64> { fn spec_tag(self) -> i64 { return 100 } }",
          "impl W<bool> { fn spec_tag(self) -> i64 { return 200 } }",
          "fn arr_len_const<T: NonView, const N: isize>(xs: [N]T) -> isize { return N }",
          "fn add_signed<T: SignedInt>(a: T, b: T) -> T { return a + b }",
          "trait Shape { fn area(self) -> i64; fn label(self) -> String }",
          "struct Sq { pub s: i64 }",
          "impl Shape for Sq {",
          "    fn area(self) -> i64 { return self.s * self.s }",
          "    fn label(self) -> String { return String.from_str(\"sq\") }",
          "}",
          "pub fn t_assoc() -> i64 {",
          "    var c: Cnt = Cnt.new()",
          "    c.bump()",
          "    val d: Cnt = Cnt.with(12)",
          "    val w: W<i64> = W.make(40, 2)",
          "    return c.v + d.v + w.v + w.count()",
          "}",
          "pub fn t_generic_impl_const_typeset_spec() -> i64 {",
          "    val w8 = W<i8> { v: 1, n: 3 }",
          "    val w64 = W<i64> { v: 9, n: 4 }",
          "    val wb = W<bool> { v: true, n: 5 }",
          "    assert(w8.count() == 3 && w8.elem_sz() == 1 && w8.sz() == 1)",
          "    assert(w64.sz() == 8 && w64.spec_tag() == 100 && wb.spec_tag() == 200)",
          "    val a = [5]i64 { 1, 2, 3, 4, 5 }",
          "    val b = [2]i8 { 1, 2 }",
          "    assert(arr_len_const(a) == 5 && arr_len_const(b) == 2)",
          "    val x: i32 = 200",
          "    val y: i32 = 40",
          "    assert(add_signed(x, y) == 240)",
          "    return 1",
          "}",
          "pub fn t_ordering_str_slice_nullable_hash() -> i64 {",
          "    val o1: Ordering = \"abc\".cmp(\"abd\")",
          "    val o2: Ordering = \"abc\".cmp(\"abc\")",
          "    val o3: Ordering = \"abd\".cmp(\"abc\")",
          "    val k1: i64 = match o1 {",
          "        Ordering.Less -> 1",
          "        Ordering.Equal -> 2",
          "        Ordering.Greater -> 3",
          "    }",
          "    val k2: i64 = match o2 {",
          "        Ordering.Less -> 1",
          "        Ordering.Equal -> 2",
          "        Ordering.Greater -> 3",
          "    }",
          "    val k3: i64 = match o3 {",
          "        Ordering.Less -> 1",
          "        Ordering.Equal -> 2",
          "        Ordering.Greater -> 3",
          "    }",
          "    assert(k1 == 1 && k2 == 2 && k3 == 3)",
          "    val s: String = String.from_str(\"abcdef\")",
          "    val p1: str = s[0..3]",
          "    val p2: str = s[3..=5]",
          "    assert(p1 == \"abc\" && p2 == \"def\")",
          "    val na: i64? = null",
          "    val nb: i64? = 4",
          "    assert(na.hash() != nb.hash())",
          "    val xs = [4](i64, i64?) { (1, null), (2, 5), (3, null), (0, 7) }",
          "    var acc: i64 = 0",
          "    for p in xs {",
          "        acc = acc * 10 + match p {",
          "            (0, some(v)) -> v",
          "            (n, null) if n > 2 -> 8",
          "            (n, null) -> n",
          "            (_, some(v)) -> v - 3",
          "            _ -> 9",
          "        }",
          "    }",
          "    assert(acc == 1287)",
          "    return 1",
          "}",
          "pub fn t_vec_heap_fn_and_dyn() -> i64 {",
          "    var fns: Vec<heap fn(i64) -> i64> = Vec.new()",
          "    val k1: i64 = 10",
          "    val k2: i64 = 20",
          "    fns.push(new heap fn[copy k1](x: i64) -> i64 => x + k1)",
          "    fns.push(new heap fn[copy k2](x: i64) -> i64 => x * k2)",
          "    var sum: i64 = 0",
          "    for f in fns { sum += f(3) }",
          "    assert(sum == 73)",
          "    var shapes: Vec<heap dyn Shape> = Vec.new()",
          "    shapes.push(new heap Sq { s: 4 })",
          "    shapes.push(new heap Sq { s: 5 })",
          "    var tot: i64 = 0",
          "    for d in shapes { tot += d.area() + d.label().len().as<i64>() }",
          "    assert(tot == 45)",
          "    return 1",
          "}",
          "pub fn t_float_to_string_parity() -> i64 {",
          "    val f1: f64 = 0.1 + 0.2",
          "    assert(f1.to_string() == \"0.30000000000000004\")",
          "    val f2: f64 = 1.0e21",
          "    assert(f2.to_string() == \"1e+21\")",
          "    val f3: f64 = 100.0",
          "    assert(f3.to_string() == \"100\")",
          "    val f4: f64 = 3.0",
          "    assert(f4.to_string() == \"3\")",
          "    val f5: f64 = 0.000001",
          "    assert(f5.to_string() == \"0.000001\")",
          "    val f6: f32 = 1.1",
          "    assert(f6.to_string() == \"1.1\")",
          "    assert(f64.NAN.to_string() == \"NaN\")",
          "    assert(f64.INFINITY.to_string() == \"Infinity\")",
          "    assert(f64.NEG_INFINITY.to_string() == \"-Infinity\")",
          "    val nz: f64 = -0.0",
          "    assert(nz.to_string() == \"0\")",
          "    return 1",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const prep = prepareCheckedCoreProgram(jn);
      assert.equal(prep.totalErrors, 0, `C12 parity check 应零错误：\n${formatCheckDiags(prep)}`);
      const suite = runC99BlueprintTests(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryFile: jn, targetPtrBytes: 8 },
        { auditAlloc: true },
        { cacheDir: sharedCache },
        { auditAlloc: true },
      );
      assert.equal(suite.failed, 0, `C12 C99 蓝图测试应全绿：${JSON.stringify(suite.cases)}`);
      assert.equal(suite.passed, 5, "C12 应有 5 条 C99 通过");
      assert.equal(suite.run.auditLiveAllocs, 0, "C12 活块审计应为 0");
      const jrtRes = runJrtTests([jni, jn]);
      assert.equal(jrtRes.filter((r) => r.kind === "pass").length, 5, `C12 jrt 应 5/5 全绿：${JSON.stringify(jrtRes)}`);

      // 2. F2（栈闭包 own 捕获：正常调用 / 未使用 / 早退 return / 故障拆栈均 live_allocs == 0）+ F11（--all 故障隔离）
      const ownClJn = join(dir, "own_cl_all.jn");
      writeFileSync(
        ownClJn,
        [
          "fn c_called() -> i64 {",
          "    val s: String = String.from_str(\"captured-called\")",
          "    val f = fn[own s]() -> i64 { return s.len().as<i64>() }",
          "    return f()",
          "}",
          "fn c_unused() -> i64 {",
          "    val s: String = String.from_str(\"captured-unused\")",
          "    val _f = fn[own s]() -> i64 { return s.len().as<i64>() }",
          "    return 3",
          "}",
          "fn c_early_return(flag: bool) -> i64 {",
          "    val s: String = String.from_str(\"captured-early\")",
          "    val f = fn[own s]() -> i64 { return s.len().as<i64>() }",
          "    if flag { return 7 }",
          "    return f()",
          "}",
          "fn c_early_wrap() -> i64 { return c_early_return(true) * 100 + c_early_return(false) }",
          "fn c_fault_unwind() -> i64 {",
          "    val s: String = String.from_str(\"captured-fault\")",
          "    val _f = fn[own s]() -> i64 { return s.len().as<i64>() }",
          "    val a: i8 = 127",
          "    val b: i8 = a + 1",
          "    return b.as<i64>()",
          "}",
          "fn c_after_fault() -> i64 { return 99 }",
          "",
        ].join("\n"),
        "utf8",
      );
      const allRun = captureCli(["run", ownClJn, "--backend=c99", "--all", "--rt-audit=alloc", `--cache-dir=${sharedCache}`]);
      assert.equal(allRun.code, 1, `存在故障函数时 --all 应返回退出码 1，stdout=${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("c_called => 15"), `c_called 输出不符：${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("c_unused => 3"), `c_unused 输出不符：${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("c_early_wrap => 714"), `c_early_wrap 输出不符：${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("c_fault_unwind => fault(INTEGER_OVERFLOW)"), `c_fault_unwind 应隔离故障：${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("c_after_fault => 99"), `故障后续函数应继续执行：${allRun.stdout}`);
      assert.ok(allRun.stdout.includes("SUMMARY pass=4 fail=1 total=5"), `汇总不符：${allRun.stdout}`);
      assert.ok(allRun.stderr.includes("JENNY_AUDIT_LIVE_ALLOCS(all_fns)=0"), `栈闭包 own 捕获（含早退/未使用/故障拆栈）应零泄漏：${allRun.stderr}`);

      // 3. F9：CLI 捕获 LowerUnsupportedError 返回结构化错误 + 退出码 1（无原始 Node 栈跟踪）
      const recMonoJn = join(dir, "rec_mono.jn");
      writeFileSync(
        recMonoJn,
        [
          "struct Boxed<T> { pub v: T }",
          "fn rec<T>(n: i64, own x: T) -> i64 {",
          "    if n <= 0 { return 0 }",
          "    return rec(n - 1, own Boxed<T> { v: own x })",
          "}",
          "fn main() -> i64 { return rec(1, own 0) }",
          "",
        ].join("\n"),
        "utf8",
      );
      const lowErrCli = captureCli(["build", recMonoJn, `-o`, join(dir, "rec_mono.out"), `--cache-dir=${sharedCache}`]);
      assert.equal(lowErrCli.code, 1, `LowerUnsupportedError 应退出码 1`);
      assert.ok(lowErrCli.stderr.includes("MONO_RECURSION_LIMIT"), `应输出结构化错误码：${lowErrCli.stderr}`);
      assert.ok(!lowErrCli.stderr.includes("    at "), `不应泄漏原始 Node 栈跟踪：${lowErrCli.stderr}`);
    });

    // -----------------------------------------------------------------------
    // C13：bool? 空位（0/1/2 uint8_t 承载）在 --release(-O2) 与 ASan+UBSan 下零 UB 且与 jrt 一致（R1 回归锁）
    // -----------------------------------------------------------------------
    runCase("C13_bool_nullable_niche_release_and_ubsan_clean", () => {
      const dir = mkdtempSync(join(rootTmp, "c13-"));
      const jn = join(dir, "bool_opt.jn");
      const jni = join(dir, "bool_opt.jni");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub fn p_boolopt_local() -> i64",
          "pub fn p_boolopt_tuple() -> i64",
          "pub fn p_boolopt_vec() -> i64",
          "pub fn p_boolopt_hash() -> i64",
          "pub fn p_struct_niche_fields() -> i64",
          "pub fn p_boolopt_take() -> i64",
          "pub fn p_boolopt_coalesce_and_eq() -> i64",
          "```",
          "```jenny_test",
          "p_boolopt_local() => 10",
          "p_boolopt_tuple() => 7",
          "p_boolopt_vec() => 12",
          "p_boolopt_hash() => 4294967295",
          "p_struct_niche_fields() => 111",
          "p_boolopt_take() => 11",
          "p_boolopt_coalesce_and_eq() => 111",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "enum Color { Red, Green, Blue }",
          "struct Holder { pub c: Color?, pub b: bool?, pub ch: char? }",
          "pub fn p_boolopt_local() -> i64 {",
          "    val a: bool? = null",
          "    val b: bool? = true",
          "    val c: bool? = false",
          "    var r: i64 = 0",
          "    if a is some(_) { r += 1 }",
          "    if b is some(y) { if y { r += 10 } }",
          "    if c is some(z) { if z { r += 100 } }",
          "    return r",
          "}",
          "pub fn p_boolopt_tuple() -> i64 {",
          "    val t: (i64, bool?) = (1, null)",
          "    if t.p1 is some(_) { return 5 }",
          "    return 7",
          "}",
          "pub fn p_boolopt_vec() -> i64 {",
          "    var v: Vec<bool?> = Vec.new()",
          "    v.push(null)",
          "    v.push(false)",
          "    var r: i64 = 0",
          "    for x in v { r = r * 10 + (if x == null { 1 } else { 2 }) }",
          "    return r",
          "}",
          "pub fn p_boolopt_hash() -> i64 {",
          "    val a: bool? = null",
          "    val b: bool? = false",
          "    assert(a.hash() != b.hash())",
          "    return a.hash().as<i64>()",
          "}",
          "pub fn p_struct_niche_fields() -> i64 {",
          "    val h = Holder { c: null, b: null, ch: null }",
          "    var r: i64 = 0",
          "    if h.c == null { r += 1 }",
          "    if h.b == null { r += 10 }",
          "    if h.ch == null { r += 100 }",
          "    return r",
          "}",
          "pub fn p_boolopt_take() -> i64 {",
          "    var a: bool? = true",
          "    val t: bool? = a.take()",
          "    var r: i64 = 0",
          "    if a == null { r += 1 }",
          "    if t is some(v) { if v { r += 10 } }",
          "    return r",
          "}",
          "pub fn p_boolopt_coalesce_and_eq() -> i64 {",
          "    val a: bool? = null",
          "    val b: bool? = false",
          "    val c: bool? = true",
          "    val d: bool = a ?? false",
          "    var r: i64 = 0",
          "    if !d { r += 1 }",
          "    if b == false && b != null { r += 10 }",
          "    if c == true && c != b { r += 100 }",
          "    return r",
          "}",
          "fn main() -> i64 {",
          "    assert(sizeof<bool?>() == 1)",
          "    assert(p_boolopt_local() == 10)",
          "    assert(p_boolopt_tuple() == 7)",
          "    assert(p_boolopt_vec() == 12)",
          "    assert(p_boolopt_hash() == 4294967295)",
          "    assert(p_struct_niche_fields() == 111)",
          "    assert(p_boolopt_take() == 11)",
          "    assert(p_boolopt_coalesce_and_eq() == 111)",
          "    return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );

      // 1. jrt 对照 7/7 全绿
      const jrtRes = runJrtTests([jni, jn]);
      assert.equal(jrtRes.filter((r) => r.kind === "pass").length, 7, `C13 jrt 应 7/7 通过：${JSON.stringify(jrtRes)}`);

      // 2. --release (-O2) 编译运行（clang -O2 下若 bool? 仍用 _Bool 承载 2 将把 null 误判为 true！）
      const rel = buildAndRunC99(dir, sharedCache, jn, { release: true, auditAlloc: true });
      assert.equal(rel.run.exitCode, 0, `C13 --release 失败：stderr=${rel.run.stderr}`);
      assert.ok(!rel.gen.cSource.includes("__jn_bool_null"), "C 源码不应残留 __jn_bool_null UB 辅助");

      // 3. Linux ASan + UBSan 零告警（捕获任何 load of value 2 for type 'bool'）
      if (process.platform === "linux") {
        const san = buildAndRunC99(dir, sharedCache, jn, {
          sanitize: ["address", "undefined"],
          auditAlloc: true,
        });
        assert.equal(san.run.exitCode, 0, `C13 ASan+UBSan 失败：stderr=${san.run.stderr}`);
        assert.ok(
          !san.run.stderr.includes("ERROR: AddressSanitizer") && !san.run.stderr.includes("runtime error:"),
          `C13 检测到 Sanitizer 告警：${san.run.stderr}`,
        );
      }
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  return { passed, failed, total: passed + failed, elapsedMs: Date.now() - t0 };
}

// 直接运行入口
const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  console.log("=== C99-2a Core Sync Codegen & CLI Tests ===");
  const res = runC99CoreTests(false);
  console.log(`=== 结果：${res.passed} / ${res.total} 通过，${res.failed} 失败（${res.elapsedMs}ms）===`);
  process.exit(res.failed === 0 ? 0 : 1);
}
