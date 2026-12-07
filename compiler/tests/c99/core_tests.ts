// ============================================================================
// tests/c99/core_tests —— C99-2a 核心同步代码生成器、原生驱动与 CLI 端到端测试套件
//
// 既可独立运行：`cd compiler && node tests/c99/core_tests.ts`
// 亦导出 `runC99CoreTests()` 接入 E49（T09）统一回归。
// ============================================================================

import assert from "node:assert/strict";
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
  const binPath = join(workDir, `app_${ptrBytes * 8}_${Math.random().toString(16).slice(2, 8)}`);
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
  const sharedCache = join(rootTmp, ".jenny-cache");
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
          "pub fn uncheck_sum(xs: []i64) -> i64",
          "pub fn scalar_suite() -> i64",
          "```",
          "```jenny_test",
          "add_checked(10, 32) => 42",
          "uncheck_sum([3]i64 { 10, 20, 12 }.as_slice()) => 42",
          "scalar_suite() => 1",
          'test "overflow_fault" {',
          "    val _: i64 = add_checked(i64.MAX, 1)",
          "}",
          'test "divzero_fault" {',
          "    val _: i64 = div_checked(10, 0)",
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

      assert.equal(suite.total, 5, "C01 应有 5 条测试");
      assert.equal(suite.passed, 3, `C01 应 3 条通过（实际：${JSON.stringify(suite.cases)}）`);
      assert.equal(suite.failed, 2, "C01 应 2 条故障用例按 fault 失败");
      const ovCase = suite.cases.find((c) => c.name === "overflow_fault");
      const dzCase = suite.cases.find((c) => c.name === "divzero_fault");
      assert.ok(ovCase !== undefined && !ovCase.passed && ovCase.detail.includes("INTEGER_OVERFLOW"), `overflow_fault 应报 INTEGER_OVERFLOW，实际：${ovCase?.detail}`);
      assert.ok(dzCase !== undefined && !dzCase.passed && dzCase.detail.includes("DIVIDE_BY_ZERO"), `divzero_fault 应报 DIVIDE_BY_ZERO，实际：${dzCase?.detail}`);
      assert.equal(jrtOut.filter((o) => o.kind === "pass").length, 3, `jrt C01 pass 数一致，实际：${JSON.stringify(jrtOut)}`);
      assert.equal(jrtOut.filter((o) => o.kind === "fault").length, 2, "jrt C01 fault 数一致");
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
      const outBin1 = join(dir, "cli_bin1");
      const cliCache = join(dir, "cli-cache");
      const b1 = captureCli(["build", jn, "-o", outBin1, `--emit-c=${emitDir1}`, `--cache-dir=${cliCache}`, "--rt-audit=alloc"]);
      assert.equal(b1.code, 0, `build 1 失败：${b1.stderr}`);
      assert.ok(b1.stdout.includes("rtCache=miss"), `首次构建应 miss：${b1.stdout}`);
      assert.ok(existsSync(join(emitDir1, "program.c")) && existsSync(join(emitDir1, "jenny_build_cfg.h")));
      assert.ok(readFileSync(join(emitDir1, "program.c"), "utf8").includes("#line "), "默认 debug 应含 #line 指令");

      // 记录 libjenny_rt.a mtime
      const rtSub = join(cliCache, "rt");
      const hashes = readdirSync(rtSub).filter((x) => !x.startsWith("."));
      assert.equal(hashes.length, 1);
      const libPath = join(rtSub, hashes[0]!, "libjenny_rt.a");
      const mtime1 = statSync(libPath).mtimeMs;

      // 二次构建 + --no-line-directives
      const emitDir2 = join(dir, "emit2");
      const outBin2 = join(dir, "cli_bin2");
      const b2 = captureCli(["build", jn, "-o", outBin2, `--emit-c=${emitDir2}`, `--cache-dir=${cliCache}`, "--rt-audit=alloc", "--no-line-directives"]);
      assert.equal(b2.code, 0, `build 2 失败：${b2.stderr}`);
      assert.ok(b2.stdout.includes("rtCache=hit"), `二次构建应命中缓存：${b2.stdout}`);
      assert.equal(statSync(libPath).mtimeMs, mtime1, "缓存命中时 libjenny_rt.a mtime 应严格不变");
      assert.ok(!readFileSync(join(emitDir2, "program.c"), "utf8").includes("#line "), "--no-line-directives 应无 #line");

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

      // 5. jenny test --backend=c99 与 --backend=js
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
      assert.ok(probeHost32BitSupport(), "当前 Linux 宿主应支持 -m32 32 位原生编译");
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
    // C11：失败关闭防线（C99-2b 高级域与 v0.3 特性拒绝）
    // -----------------------------------------------------------------------
    runCase("C11_fail_closed_deferred_domains", () => {
      const dir = mkdtempSync(join(rootTmp, "c11-"));
      const cases: readonly { readonly name: string; readonly code: string; readonly expectPhase: string }[] = [
        {
          name: "new_stack",
          code: "fn main() { val s = new stack [4]i64 { fill: 0 }; assert(s.len() == 4) }\n",
          expectPhase: "C99-2b",
        },
        {
          name: "arena",
          code: "fn main() { val a = BumpArena.new(64); val p = new arena(a) i64 { 1 }; assert(*p == 1) }\n",
          expectPhase: "C99-2b",
        },
        {
          name: "handle",
          code: "fn main() { val h = new handle i64 { 1 }; assert(true) }\n",
          expectPhase: "C99-2b",
        },
        {
          name: "gc",
          code: "fn main() { val g: gc i64 = new gc i64 { 1 }; assert(*g == 1) }\n",
          expectPhase: "C99-2b",
        },
      ];
      for (const tc of cases) {
        const f = join(dir, `${tc.name}.jn`);
        writeFileSync(f, tc.code, "utf8");
        const prepared = prepareCheckedCoreProgram(f, { gcOpts: { gcPolicy: "cyclic" } });
        assert.throws(
          () => generateC99Program({ files: prepared.coreFiles, blueprintFiles: prepared.blueprintFiles, entryFile: f }),
          (err: unknown) => err instanceof C99UnsupportedError && err.phase === tc.expectPhase,
          `${tc.name} 应抛 C99UnsupportedError(${tc.expectPhase})`,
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
