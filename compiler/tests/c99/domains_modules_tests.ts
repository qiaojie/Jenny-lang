// ============================================================================
// tests/c99/domains_modules_tests —— C99-2b 四类高级同步存储域、多模块 .h 防火墙与 D79/D138 端到端回归
//
// 覆盖：
//   - D01：RT-05 new stack（函数级 + 循环级两级水位回拨、continue/break/早退/?/故障拆栈、非平凡元素、BAD_LENGTH、ZST）
//   - D02：RT-06 BumpArena / arena（安全轨 get/get_mut/get_opt/set、ArenaError、pending=1 延迟释放、@safe 直访与故障、
//          for KR 守卫、PlaceCall、C15 规范化、ZST 1B 步长）
//   - D03：RT-07 handle / borrow / rcheck（owner/weak/C15/is_borrowed、Deferred 延迟析构与 --strict-handles、
//          PlaceCall、rcheck 写前断言与故障拆栈）
//   - D04：RT-08 双模式 GC cyclic（强环回收、gc(weak)、gc dyn 6 槽虚表与向下转型、gc fn 闭包、KA/KB 写冲突、
//          五类复合根、B3 K7 拆域续做、--gc-audit=stress）
//   - D05：RT-08 rc_only Debug/Release 与 forbid/无 GC 符号物理裁剪门禁（nm 零残留）+ main 零 reopen 符号门禁
//   - D06：--golden-events NDJSON 契约校验（golden_stream.ts）与 jrt 双向等价比对
//   - D07：多模块 Tapestry.toml + .jni → .h 增量头文件防火墙 + 同名私有函数 static 跨 TU 隔离
//   - D08：benchmarks/seed_10 全部 10 项（64 位 + 32 位 + Linux ASan/UBSan + live_allocs=0）
//   - D09：library/std/math 与 library/std/mem（C99 vs jrt 双向一致）
//   - D10：D79 / D138 结构体记录模式（E0319-P4/P7、嵌套/own/空 {}、struct R vs enum E{R}、FC-10 / FC-11）
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildC99Binary,
  C99CodegenError,
  generateC99Program,
  probeHost32BitSupport,
  runC99Binary,
  runC99BlueprintTests,
  type C99CodegenOptions,
  type C99RunResult,
} from "../../src/backend/c99/index.ts";
import { FN_SHADOW_PLAN_CONSUMED_KEYS } from "../../src/backend/c99/emit_gc.ts";
import { load, parseSource } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { runJennySync } from "../../src/jenny_cli.ts";
import { validateGoldenEvent, validateGoldenHeader } from "../../runtime/golden_stream.ts";

const __here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__here, "../../..");

interface CaseOutcome {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

function captureCli(args: readonly string[]): { readonly code: number; readonly stdout: string; readonly stderr: string } {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origOutWrite = process.stdout.write.bind(process.stdout);
  const origErrWrite = process.stderr.write.bind(process.stderr);
  console.log = (...a: unknown[]) => { outChunks.push(`${a.map(String).join(" ")}\n`); };
  console.error = (...a: unknown[]) => { errChunks.push(`${a.map(String).join(" ")}\n`); };
  (process.stdout as { write: typeof process.stdout.write }).write = ((chunk: string | Uint8Array) => {
    outChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as typeof process.stdout.write;
  (process.stderr as { write: typeof process.stderr.write }).write = ((chunk: string | Uint8Array) => {
    errChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = runJennySync(args);
    return { code, stdout: outChunks.join(""), stderr: errChunks.join("") };
  } finally {
    console.log = origLog;
    console.error = origErr;
    (process.stdout as { write: typeof process.stdout.write }).write = origOutWrite;
    (process.stderr as { write: typeof process.stderr.write }).write = origErrWrite;
  }
}

function listBinarySymbols(binPath: string): string {
  let lastErr = "";
  for (const tool of ["nm", "llvm-nm"]) {
    const all = spawnSync(tool, [binPath], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (all.status === 0) return all.stdout;
    const nm = spawnSync(tool, ["-gU", binPath], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (nm.status === 0) return nm.stdout;
    lastErr = all.stderr || nm.stderr || all.error?.message || nm.error?.message || `exit=${all.status}`;
  }
  throw new Error(`nm / llvm-nm 执行失败：${lastErr}`);
}

function checkAndBuildRun(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  opts: {
    readonly codegen?: C99CodegenOptions;
    readonly targetPtrBytes?: 4 | 8;
    readonly release?: boolean;
    readonly sanitize?: readonly string[];
    readonly emitCDir?: string | null;
    readonly goldenOutPath?: string | null;
    readonly expectCheckErrors?: boolean;
    readonly keepBinary?: boolean;
  } = {},
): { readonly binaryPath: string; readonly run: C99RunResult; readonly gen: ReturnType<typeof generateC99Program> } {
  const gcPolicy = opts.codegen?.gcPolicy ?? "cyclic";
  const prepared = prepareCheckedCoreProgram(entryFile, {
    gcOpts: { gcPolicy },
    targetPtrBytes: opts.targetPtrBytes ?? 8,
  });
  if (!opts.expectCheckErrors) {
    const diags = prepared.checks.flatMap((c) => [
      ...c.current.segs.flatMap((s) => s.diagnostics.filter((d) => !d.code?.startsWith("W"))),
      ...c.paired.map((p) => p.diag).filter((d) => !d.code?.startsWith("W")),
    ]);
    assert.equal(
      prepared.totalErrors,
      0,
      `正例 ${entryFile} 必须零前端错误，实得：${diags.map((d) => `${d.code ?? "PARSE"}@${d.span.startLine}:${d.message}`).join(" | ")}`,
    );
  }
  const auditAlloc = opts.codegen?.auditAlloc ?? !opts.release;
  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: opts.targetPtrBytes ?? 8,
    },
    {
      auditAlloc,
      release: opts.release,
      ...opts.codegen,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const outPath = join(workDir, `bin_${Date.now()}_${Math.floor(Math.random() * 1e6)}${exeExt}`);
  const build = buildC99Binary(gen, {
    outputPath: outPath,
    cacheDir,
    release: opts.release,
    sanitize: opts.sanitize,
    emitCDir: opts.emitCDir ?? null,
  });
  const run = runC99Binary(build.binaryPath, {
    auditAlloc,
    goldenOutPath: opts.goldenOutPath ?? null,
  });
  if (!opts.keepBinary) {
    rmSync(build.binaryPath, { force: true });
  }
  return { binaryPath: build.binaryPath, run, gen };
}

export function runC99DomainsModulesTests(quiet = false): {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly outcomes: readonly CaseOutcome[];
} {
  const outcomes: CaseOutcome[] = [];
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-c99-2b-"));
  const sharedCache = defaultC99TestCacheDir();

  const runCase = (name: string, fn: () => void): void => {
    try {
      fn();
      outcomes.push({ name, ok: true, detail: "" });
      if (!quiet) console.log(`  PASS ${name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.stack ?? err.message : String(err);
      outcomes.push({ name, ok: false, detail: msg });
      if (!quiet) console.error(`  FAIL ${name}\n${msg}`);
    }
  };

  try {
    // -----------------------------------------------------------------------
    // D01：RT-05 new stack 两级水位回拨（函数级 + 循环级）、非平凡元素、早退/?/故障拆栈与 ZST
    // -----------------------------------------------------------------------
    runCase("D01_rt05_new_stack_two_level_restore_and_faults", () => {
      const dir = mkdtempSync(join(rootTmp, "d01-"));
      const jn = join(dir, "stack_ok.jn");
      writeFileSync(
        jn,
        [
          "error E { Stop }",
          "struct Empty {}",
          "",
          "fn sum_stack(n: isize) -> i64 {",
          "  val buf: mut []i64 = new stack [n]i64 { fill: 3 }",
          "  if n == 2 { return 6 }",
          "  var acc: i64 = 0",
          "  for i in 0..n {",
          "    buf[i] = buf[i] + i",
          "    acc += buf[i]",
          "  }",
          "  return acc",
          "}",
          "",
          "fn loop_restore() -> i64 {",
          "  var total: i64 = 0",
          "  var i: isize = 0",
          "  while i < 6500 {",
          "    val tmp: mut []u8 = new stack [4096]u8 { fill: 1 }",
          "    i += 1",
          "    if i % 3 == 0 { continue }",
          "    total += tmp[0].as<i64>()",
          "    if i == 6000 { break }",
          "  }",
          "  for j in 0..6000 {",
          "    val b: mut []u8 = new stack [4096]u8 { fill: 2 }",
          "    if j == 5000 { break }",
          "    total += b[4095].as<i64>()",
          "  }",
          "  return total",
          "}",
          "",
          "fn fail_step(k: i64) -> i64 ! E {",
          "  if k < 0 { raise E.Stop }",
          "  return k * 10",
          "}",
          "",
          "fn early_prop_and_local_drop(flag: bool) -> i64 ! E {",
          "  val tag: String = String.from_str(\"keep-clean\")",
          "  val buf: mut []i64 = new stack [4]i64 { fill: 5 }",
          "  buf[1] = fail_step(if flag { -1 } else { 7 })?",
          "  return buf[0] + buf[1] + tag.len()",
          "}",
          "",
          "fn fn_level_stack_call(n: isize) -> i64 {",
          "  val s: mut []i64 = new stack [n]i64 { fill: 1 }",
          "  var t: i64 = 0",
          "  for x in s { t += x }",
          "  return t",
          "}",
          "",
          "fn fn_level_stack_early_or_prop(n: isize, early: bool, fail: bool) -> i64 ! E {",
          "  val s: mut []i64 = new stack [n]i64 { fill: 2 }",
          "  if early { return s[0] }",
          "  if fail { val _x: i64 = fail_step(-1)?; return _x }",
          "  return s[0] + s[n - 1]",
          "}",
          "",
          "fn zst_stack() -> isize {",
          "  val zs: mut []Empty = new stack [8]Empty { fill: Empty {} }",
          "  return zs.len()",
          "}",
          "",
          "fn main() -> i64 {",
          "  assert(sum_stack(2) == 6)",
          "  assert(sum_stack(5) == 25)",
          "  val lt: i64 = loop_restore()",
          "  assert(lt > 3000)",
          "  // R2：函数级 new stack 水位回拨锁（10 万次常规调用 + 2 万次早退 + 2 万次 ? 传播，撤回函数入口 fsm 回拨必报 OUT_OF_MEMORY）",
          "  var fnAcc: i64 = 0",
          "  var k: i64 = 0",
          "  while k < 100000 {",
          "    fnAcc += fn_level_stack_call(1000)",
          "    k += 1",
          "  }",
          "  assert(fnAcc == 100000000)",
          "  var epAcc: i64 = 0",
          "  var m: i64 = 0",
          "  while m < 20000 {",
          "    val rEarly: i64 = fn_level_stack_early_or_prop(1000, true, false) catch { -1 }",
          "    val rProp: i64 = fn_level_stack_early_or_prop(1000, false, true) catch { 1 }",
          "    epAcc += rEarly + rProp",
          "    m += 1",
          "  }",
          "  assert(epAcc == 60000)",
          "  val okVal: i64 = early_prop_and_local_drop(false) catch { -1 }",
          "  assert(okVal == 85)",
          "  val errVal: i64 = early_prop_and_local_drop(true) catch { -99 }",
          "  assert(errVal == -99)",
          "  assert(zst_stack() == 8)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = checkAndBuildRun(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `D01 正例失败：stderr=${run.stderr}`);
      assert.equal(run.auditLiveAllocs, 0, "D01 存在内存泄漏");

      // 故障场景：负长度 BAD_LENGTH 与越界 INDEX_OUT_OF_BOUNDS 经 --all 隔离捕获且零泄漏
      const jnFault = join(dir, "stack_fault.jn");
      writeFileSync(
        jnFault,
        [
          "fn bad_len() -> i64 {",
          "  val n: isize = -3",
          "  val b: mut []i64 = new stack [n]i64 { fill: 0 }",
          "  return b.len()",
          "}",
          "fn oob_unwind() -> i64 {",
          "  val s: String = String.from_str(\"abc\")",
          "  val bs: mut []i64 = new stack [3]i64 { fill: 7 }",
          "  return bs[9] + s.len()",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rf } = checkAndBuildRun(dir, sharedCache, jnFault, {
        codegen: { entryMode: { kind: "all_fns" } },
      });
      assert.ok(rf.stdout.includes("bad_len => fault(BAD_LENGTH)"), `应触发 BAD_LENGTH，实得：\n${rf.stdout}`);
      assert.ok(rf.stdout.includes("oob_unwind => fault(INDEX_OUT_OF_BOUNDS)"), `应触发 INDEX_OUT_OF_BOUNDS，实得：\n${rf.stdout}`);
      assert.equal(rf.auditLiveAllocs, 0, "D01 故障拆栈不应泄漏 String");
    });

    // -----------------------------------------------------------------------
    // D02：RT-06 BumpArena / arena 全路径（安全轨、pending=1、@safe、for、PlaceCall、C15、ZST）
    // -----------------------------------------------------------------------
    runCase("D02_rt06_arena_safe_tracks_for_placecall_and_zst", () => {
      const dir = mkdtempSync(join(rootTmp, "d02-"));
      const jn = join(dir, "arena_ok.jn");
      writeFileSync(
        jn,
        [
          "struct Node { pub v: i64 }",
          "impl Node {",
          "  pub fn bump(mut self, d: i64) -> i64",
          "    ensures self.v == old(self.v) + d",
          "  {",
          "    self.v += d",
          "    return self.v",
          "  }",
          "}",
          "struct Empty {}",
          "",
          "@safe(\"verified live arena in same function\")",
          "fn direct_rw(p: arena(mut) Node) -> i64 {",
          "  p.v = p.v + 5",
          "  return p.v",
          "}",
          "",
          "@safe(\"verified live arena slice and str for KR iteration\")",
          "fn sum_arena_for(sub: arena(mut) []i64, asub: arena str) -> i64 {",
          "  var sum: i64 = 0",
          "  for x in sub { sum += x }",
          "  var chars: i64 = 0",
          "  for _ in asub { chars += 1 }",
          "  return sum * 10 + chars",
          "}",
          "",
          "fn try_arena_mut_v(p: arena(mut) Node) -> i64 ! ArenaError {",
          "  return p.get_mut()?.v",
          "}",
          "fn try_arena_get_v(p: arena(mut) Node) -> i64 ! ArenaError {",
          "  return p.get()?.v",
          "}",
          "fn relock_arena(mut a: BumpArena) -> void {",
          "  a = BumpArena.new(64)",
          "}",
          "",
          "fn arena_basic() -> i64 ! ArenaError {",
          "  var a: BumpArena = BumpArena.new(256)",
          "  val p: arena(mut) Node = new arena(a) Node { v: 10 }",
          "  assert(p != null)",
          "  p.get_mut()?.v = 20",
          "  val afterBump: i64 = p.get_mut()?.bump(7)",
          "  assert(afterBump == 27)",
          "  p.set(Node { v: 30 })?",
          "  assert(direct_rw(p) == 35)",
          "",
          "  // 读借用存活期间尝试 get_mut 报 ArenaError.Borrowed",
          "  var sawBorrowed: bool = false",
          "  if true {",
          "    val rd: Node = p.get()?",
          "    assert(rd.v == 35)",
          "    val conflict: i64 = try_arena_mut_v(p) catch e {",
          "      if e is ArenaError.Borrowed { sawBorrowed = true }",
          "      -1",
          "    }",
          "    assert(conflict == -1 && sawBorrowed)",
          "  }",
          "",
          "  // 切片与字符串 + range 切片 + for KR 迭代 + PlaceCall + ZST 1B 步长",
          "  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 1)",
          "  s.get_mut()?[2] = 99",
          "  val sub: arena(mut) []i64 = s[1..4]",
          "  assert(sub.len() == 3)",
          "  val astr: arena str = a.alloc_str(\"hello-arena\")",
          "  val asub: arena str = astr[0..5]",
          "  val sumAndChars: i64 = sum_arena_for(sub, asub)",
          "  assert(sumAndChars == 1015)",
          "  if true {",
          "    val sv: str = asub.get()?",
          "    assert(sv == \"hello\")",
          "  }",
          "",
          "  val zs: arena(mut) []Empty = a.alloc_slice_fill(3, Empty {})",
          "  assert(zs.len() == 3)",
          "  assert(zs.at(0) != zs.at(1))",
          "",
          "  // pending=1 延迟释放：借用存活期间覆盖 a，旧域延后到读者离开才释放",
          "  val p2: arena(mut) Node = new arena(a) Node { v: 77 }",
          "  if true {",
          "    val g: Node = p2.get()?",
          "    relock_arena(mut a)",
          "    assert(g.v == 77)",
          "  }",
          "  // 旧域已释放：C15 规范化 p2 == null，get_opt() == null，get() 返回 ArenaError.Invalid",
          "  assert(p2 == null)",
          "  assert(p2.get_opt() == null)",
          "  var sawInvalid: bool = false",
          "  val _r: i64 = try_arena_get_v(p2) catch e {",
          "    if e is ArenaError.Invalid { sawInvalid = true }",
          "    0",
          "  }",
          "  assert(sawInvalid)",
          "  return sumAndChars",
          "}",
          "",
          "fn main() -> i64 {",
          "  val v: i64 = arena_basic() catch { -1 }",
          "  assert(v == 1015)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = checkAndBuildRun(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `D02 正例失败：stderr=${run.stderr}`);
      assert.equal(run.auditLiveAllocs, 0, "D02 存在内存泄漏");

      // @safe 故障场景：ARENA_STALE_ACCESS 与 RUNTIME_BORROW_VIOLATION
      const jnFault = join(dir, "arena_fault.jn");
      writeFileSync(
        jnFault,
        [
          "struct Node { pub v: i64 }",
          "@safe(\"intentional stale test\")",
          "fn stale_access() -> i64 {",
          "  var a: BumpArena = BumpArena.new(64)",
          "  val p: arena(mut) Node = new arena(a) Node { v: 1 }",
          "  drop a",
          "  return p.v",
          "}",
          "@safe(\"intentional borrow violation test\")",
          "fn safe_write_conflict() -> i64 ! ArenaError {",
          "  val a: BumpArena = BumpArena.new(64)",
          "  val p: arena(mut) Node = new arena(a) Node { v: 1 }",
          "  val rd: Node = p.get()?",
          "  p.v = 99",
          "  return rd.v",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rf } = checkAndBuildRun(dir, sharedCache, jnFault, {
        codegen: { entryMode: { kind: "all_fns" } },
      });
      assert.ok(rf.stdout.includes("stale_access => fault(ARENA_STALE_ACCESS)"), `应报 ARENA_STALE_ACCESS，实得：\n${rf.stdout}`);
      assert.ok(rf.stdout.includes("safe_write_conflict => fault(RUNTIME_BORROW_VIOLATION)"), `应报 RUNTIME_BORROW_VIOLATION，实得：\n${rf.stdout}`);
      assert.equal(rf.auditLiveAllocs, 0, "D02 故障后不应泄漏");
    });

    // -----------------------------------------------------------------------
    // D03：RT-07 handle(own) / handle / borrow / Deferred / --strict-handles / rcheck
    // -----------------------------------------------------------------------
    runCase("D03_rt07_handle_borrow_deferred_strict_and_rcheck", () => {
      const dir = mkdtempSync(join(rootTmp, "d03-"));
      const jn = join(dir, "handle_ok.jn");
      writeFileSync(
        jn,
        [
          "struct Item { pub v: i64, pub label: String }",
          "fn bump_via_weak(w: handle Item) -> void ! HandleError {",
          "  w.get_mut()?.v += 5",
          "}",
          "fn try_h_mut_v(w: handle Item) -> i64 ! HandleError {",
          "  return w.get_mut()?.v",
          "}",
          "fn try_h_get_v(w: handle Item) -> i64 ! HandleError {",
          "  return w.get()?.v",
          "}",
          "fn handle_flow() -> i64 ! HandleError {",
          "  val o: handle(own) Item = new handle Item { v: 10, label: String.from_str(\"ok\") }",
          "  val w: handle Item = o.weak()",
          "  assert(w != null)",
          "  assert(!o.is_borrowed())",
          "  if true {",
          "    val g1: borrow Item = o.get()?",
          "    val g2: borrow Item = w.get()?",
          "    assert(o.is_borrowed() && g1.v == 10 && g2.v == 10)",
          "    var sawBor: bool = false",
          "    val _c: i64 = try_h_mut_v(w) catch e {",
          "      if e is HandleError.Borrowed { sawBor = true }",
          "      -1",
          "    }",
          "    assert(sawBor)",
          "  }",
          "  assert(!o.is_borrowed())",
          "  bump_via_weak(w)?",
          "  *o.get_mut()? = Item { v: 42, label: String.from_str(\"new\") }",
          "  val got: i64 = w.get()?.v",
          "  assert(got == 42)",
          "  drop o",
          "  // 主柄释放后 C15 规范化：w == null，get() 返回 HandleError.Invalid",
          "  assert(w == null)",
          "  var sawInv: bool = false",
          "  val _i: i64 = try_h_get_v(w) catch e {",
          "    if e is HandleError.Invalid { sawInv = true }",
          "    -1",
          "  }",
          "  assert(sawInv)",
          "  return got",
          "}",
          "",
          "fn rcheck_ok() -> i64 {",
          "  var v: Vec<i64> = Vec.new()",
          "  v.push(10)",
          "  v.push(20)",
          "  var out: i64 = 0",
          "  rcheck (v) {",
          "    val x: i64 = v[0]",
          "    out = x + v[1]",
          "  }",
          "  v.push(30)",
          "  return out + v[2]",
          "}",
          "",
          "fn main() -> i64 {",
          "  val r: i64 = handle_flow() catch { -1 }",
          "  assert(r == 42)",
          "  assert(rcheck_ok() == 60)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = checkAndBuildRun(dir, sharedCache, jn);
      assert.equal(run.exitCode, 0, `D03 正例失败：stderr=${run.stderr}`);
      assert.equal(run.auditLiveAllocs, 0, "D03 存在内存泄漏");

      // Deferred drop：经弱柄借用期间销毁主柄，非严格模式正常回收；--strict-handles 模式报 HANDLE_DESTROY_WITH_LIVE_GUARD
      const jnDef = join(dir, "handle_deferred.jn");
      writeFileSync(
        jnDef,
        [
          "struct S { pub v: i64, pub s: String }",
          "fn run_deferred() -> i64 ! HandleError {",
          "  val o: handle(own) S = new handle S { v: 7, s: String.from_str(\"def\") }",
          "  val w: handle S = o.weak()",
          "  val g: borrow S = w.get()?",
          "  drop o",
          "  return g.v",
          "}",
          "fn main() -> i64 {",
          "  val r: i64 = run_deferred() catch { -1 }",
          "  assert(r == 7)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rNonStrict } = checkAndBuildRun(dir, sharedCache, jnDef, {
        codegen: { strictHandles: false },
      });
      assert.equal(rNonStrict.exitCode, 0, `Deferred 非严格应通过：stderr=${rNonStrict.stderr}`);
      assert.equal(rNonStrict.auditLiveAllocs, 0, "Deferred 延迟释放后应零泄漏");

      const { run: rStrict } = checkAndBuildRun(dir, sharedCache, jnDef, {
        codegen: { strictHandles: true },
      });
      assert.notEqual(rStrict.exitCode, 0, "--strict-handles 应拦截 Deferred 析构");
      assert.ok(rStrict.stderr.includes("HANDLE_DESTROY_WITH_LIVE_GUARD"), `应报 HANDLE_DESTROY_WITH_LIVE_GUARD，实得：${rStrict.stderr}`);
    });

    // -----------------------------------------------------------------------
    // D04：RT-08 双模式 GC cyclic（强环、gc(weak)、gc dyn、gc fn、KA/KB、复合根、--gc-audit=stress）
    // -----------------------------------------------------------------------
    runCase("D04_rt08_gc_cyclic_weak_dyn_fn_guards_and_stress_audit", () => {
      const dir = mkdtempSync(join(rootTmp, "d04-"));
      const jn = join(dir, "gc_cyclic.jn");
      writeFileSync(
        jn,
        [
          "trait Eval { fn val_of(self) -> i64 }",
          "struct Node { pub id: i64, pub next: gc? Node, pub label: String }",
          "impl Eval for Node {",
          "  fn val_of(self) -> i64 { return self.id }",
          "}",
          "struct BoxWithGc { pub head: gc Node }",
          "",
          "fn make_cycle_and_weak() -> i64 {",
          "  var a: gc Node = new gc Node { id: 10, next: null, label: String.from_str(\"A\") }",
          "  var b: gc Node = new gc Node { id: 20, next: null, label: String.from_str(\"B\") }",
          "  a.next = b",
          "  b.next = a",
          "  val wa: gc(weak) Node = a.weak()",
          "  assert(wa.is_alive() && wa != null)",
          "  val up: gc? Node = wa.upgrade()",
          "  assert(up != null)",
          "  val sum: i64 = a.id + b.id",
          "  // 复合根：handle(own) 与 Vec 托管强 gc",
          "  val h: handle(own) BoxWithGc = new handle BoxWithGc { head: a }",
          "  var v: Vec<gc Node> = Vec.new()",
          "  v.push(own b)",
          "  assert(v.len() == 1 && !h.is_borrowed())",
          "  return sum",
          "}",
          "",
          "fn churn_gc(n: i64) -> i64 {",
          "  var i: i64 = 0",
          "  var s: i64 = 0",
          "  while i < n {",
          "    val t: gc Node = new gc Node { id: i, next: null, label: String.from_str(\"t\") }",
          "    t.next = t",
          "    s += t.id",
          "    i += 1",
          "  }",
          "  return s",
          "}",
          "",
          "fn make_cyclic_holder(id: i64) -> BoxWithGc {",
          "  val a: gc Node = new gc Node { id: id, next: null, label: String.from_str(\"keepme\") }",
          "  a.next = a",
          "  val hold: BoxWithGc = BoxWithGc { head: a }",
          "  drop a",
          "  return hold",
          "}",
          "",
          "fn keep_param_comp_root(hold: BoxWithGc) -> i64 {",
          "  val s: i64 = churn_gc(120)",
          "  return hold.head.id + hold.head.label.len() + s",
          "}",
          "",
          "fn keep_own_param_comp_root(own hold: BoxWithGc) -> i64 {",
          "  val s: i64 = churn_gc(120)",
          "  return hold.head.id + hold.head.label.len() + s",
          "}",
          "",
          "fn keep_temp_consume(hold: BoxWithGc, s: i64) -> i64 {",
          "  return hold.head.id + hold.head.label.len() + s",
          "}",
          "",
          "fn comp_roots_survive_mid_gc() -> i64 ! HandleError {",
          "  // 1. 栈上结构体局部复合根：drop 直接引用后分配 300 次触发后备回收，仍存活",
          "  val a1: gc Node = new gc Node { id: 7, next: null, label: String.from_str(\"keepme\") }",
          "  a1.next = a1",
          "  val holdLocal: BoxWithGc = BoxWithGc { head: a1 }",
          "  drop a1",
          "  val s1: i64 = churn_gc(300)",
          "  assert(holdLocal.head.id == 7 && holdLocal.head.label.len() == 6)",
          "",
          "  // 2. 形参复合根：只读形参（借用外层临时复合根）与 own 形参（被调方 JN_GC_HOST_STACK_PARAM）均在中途回收后存活",
          "  val rParam: i64 = keep_param_comp_root(make_cyclic_holder(11))",
          "  assert(rParam == 11 + 6 + 7140)",
          "  val rOwnParam: i64 = keep_own_param_comp_root(make_cyclic_holder(12))",
          "  assert(rOwnParam == 12 + 6 + 7140)",
          "",
          "  // 3. 临时值复合根：第一实参求值出临时 BoxWithGc，第二实参 churn_gc(120) 触发回收时临时槽仍存活",
          "  val rTemp: i64 = keep_temp_consume(make_cyclic_holder(13), churn_gc(120))",
          "  assert(rTemp == 13 + 6 + 7140)",
          "",
          "  // 4. 闭包环境复合根：栈闭包捕获 BoxWithGc 后 drop 外部绑定并触发回收",
          "  val holdClos: BoxWithGc = make_cyclic_holder(17)",
          "  val cb: fn(i64) -> i64 = fn[copy holdClos](d: i64) -> i64 {",
          "    return holdClos.head.id + holdClos.head.label.len() + d",
          "  }",
          "  drop holdClos",
          "  val _s4: i64 = churn_gc(120)",
          "  assert(cb(5) == 28)",
          "",
          "  // 5. handle(own) 与 Vec 持有方复合根：转交后 drop 原始引用并触发回收",
          "  val a5: gc Node = new gc Node { id: 19, next: null, label: String.from_str(\"handle\") }",
          "  a5.next = a5",
          "  val h5: handle(own) BoxWithGc = new handle BoxWithGc { head: a5 }",
          "  drop a5",
          "  val a6: gc Node = new gc Node { id: 23, next: null, label: String.from_str(\"vecgc\") }",
          "  a6.next = a6",
          "  var v6: Vec<gc Node> = Vec.new()",
          "  v6.push(own a6)",
          "  val _s5: i64 = churn_gc(120)",
          "  val g5: borrow BoxWithGc = h5.get()?",
          "  assert(g5.head.id == 19 && g5.head.label.len() == 6)",
          "  assert(v6[0].id == 23 && v6[0].label.len() == 5)",
          "  return s1 + holdLocal.head.id",
          "}",
          "",
          "fn gc_dyn_and_closure() -> i64 {",
          "  val n: gc Node = new gc Node { id: 33, next: null, label: String.from_str(\"dyn\") }",
          "  val d: gc dyn Eval = n",
          "  var dc: i64 = 0",
          "  if d is Node(inner) { dc = inner.id }",
          "  val cb: gc fn(i64) -> i64 = new gc fn[copy n](x: i64) -> i64 {",
          "    return n.id + x",
          "  }",
          "  return d.val_of() + dc + cb(9)",
          "}",
          "",
          "fn main() -> i64 {",
          "  assert(make_cycle_and_weak() == 30)",
          "  assert(gc_dyn_and_closure() == 108)",
          "  val rc: i64 = comp_roots_survive_mid_gc() catch { -1 }",
          "  assert(rc == 44857)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run } = checkAndBuildRun(dir, sharedCache, jn, {
        codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true },
      });
      assert.equal(run.exitCode, 0, `D04 cyclic+--gc-audit=stress 失败：stderr=${run.stderr}`);
      assert.equal(run.auditLiveAllocs, 0, "D04 cyclic 强环/复合根/gc dyn/gc fn 必须零泄漏");

      // 影子栈死槽置 NULL 锁（纳入 RW01 的 s_block / s_move / s_loop / r06 / r07 + continue/break + s_drop/s_reassign）
      const jnDead = join(dir, "gc_dead_slots.jn");
      writeFileSync(
        jnDead,
        [
          "struct DeadNode { pub id: i64, pub next: gc? DeadNode, pub label: String }",
          "fn mk_dead(i: i64) -> gc DeadNode {",
          "  return new gc DeadNode { id: i, next: null, label: String.from_str(\"x\") }",
          "}",
          "fn sink_dead(own g: gc DeadNode) -> i64 {",
          "  val id: i64 = g.id",
          "  drop g",
          "  val z: gc DeadNode = mk_dead(99)",
          "  return id + z.id",
          "}",
          "fn test_s_block() -> i64 {",
          "  if true {",
          "    val t: gc DeadNode = mk_dead(1)",
          "    assert(t.id == 1)",
          "  }",
          "  val u: gc DeadNode = mk_dead(2)",
          "  return u.id",
          "}",
          "fn test_s_move() -> i64 {",
          "  val t: gc DeadNode = mk_dead(1)",
          "  assert(sink_dead(own t) == 100)",
          "  val u: gc DeadNode = mk_dead(2)",
          "  return u.id",
          "}",
          "fn test_s_loop_continue_break() -> i64 {",
          "  var i: i64 = 0",
          "  var acc: i64 = 0",
          "  while i < 10 {",
          "    val t: gc DeadNode = mk_dead(i)",
          "    i += 1",
          "    if i == 2 { continue }",
          "    acc += t.id",
          "    if i == 5 { break }",
          "  }",
          "  val u: gc DeadNode = mk_dead(2)",
          "  return acc + u.id",
          "}",
          "fn test_r06_acyclic_churn(n: i64) -> i64 {",
          "  var i: i64 = 0",
          "  var s: i64 = 0",
          "  while i < n {",
          "    val t: gc DeadNode = new gc DeadNode { id: i, next: null, label: String.from_str(\"t\") }",
          "    s += t.id",
          "    i += 1",
          "  }",
          "  return s",
          "}",
          "fn test_r07_keep_plus_acyclic_churn() -> i64 {",
          "  val keep: gc DeadNode = new gc DeadNode { id: 1, next: null, label: String.from_str(\"k\") }",
          "  keep.next = keep",
          "  val s: i64 = test_r06_acyclic_churn(300)",
          "  return s + keep.id",
          "}",
          "fn test_drop_and_reassign() -> i64 {",
          "  val a: gc DeadNode = mk_dead(1)",
          "  drop a",
          "  var b: gc DeadNode = mk_dead(2)",
          "  b = mk_dead(3)",
          "  val u: gc DeadNode = mk_dead(4)",
          "  return b.id + u.id",
          "}",
          "fn main() -> i64 {",
          "  assert(test_s_block() == 2)",
          "  assert(test_s_move() == 2)",
          "  assert(test_s_loop_continue_break() == 11)",
          "  assert(test_r06_acyclic_churn(300) == 44850)",
          "  assert(test_r07_keep_plus_acyclic_churn() == 44851)",
          "  assert(test_drop_and_reassign() == 7)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rDead } = checkAndBuildRun(dir, sharedCache, jnDead, {
        codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true },
      });
      assert.equal(rDead.exitCode, 0, `D04 影子栈死槽清零（--gc-audit=stress）失败：stderr=${rDead.stderr}`);
      assert.equal(rDead.auditLiveAllocs, 0, "D04 影子栈死槽用例不得泄漏");

      // KA/KB 写冲突：读借用 g.v 期间经另一别名改写 g.v 触发 RUNTIME_BORROW_VIOLATION
      const jnKb = join(dir, "gc_kb_conflict.jn");
      writeFileSync(
        jnKb,
        [
          "struct Box { pub v: i64 }",
          "fn mutate_during_read(x: i64, b: gc Box) -> i64 {",
          "  b.v = 99",
          "  return x + b.v",
          "}",
          "fn kb_trip() -> i64 {",
          "  val g: gc Box = new gc Box { v: 1 }",
          "  return mutate_during_read(g.v, g)",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rkb } = checkAndBuildRun(dir, sharedCache, jnKb, {
        codegen: { gcPolicy: "cyclic", entryMode: { kind: "all_fns" } },
      });
      assert.ok(
        rkb.stdout.includes("kb_trip => fault(RUNTIME_BORROW_VIOLATION)"),
        `KA/KB 写冲突应触发 RUNTIME_BORROW_VIOLATION，实得：\n${rkb.stdout}`,
      );
      assert.equal(rkb.auditLiveAllocs, 0, "D04 KB 冲突后不应泄漏");
    });

    // -----------------------------------------------------------------------
    // D05：RT-08 rc_only Debug/Release 与 forbid/无 GC 符号物理裁剪门禁 + main 零 reopen 门禁
    // -----------------------------------------------------------------------
    runCase("D05_rt08_gc_rc_only_debug_release_and_forbid_symbol_gates", () => {
      const dir = mkdtempSync(join(rootTmp, "d05-"));

      // 1. rc_only Debug (MODE=2)：强环触发 GC_CYCLE_LEAK_DETECTED；--strict-gc-cycles 拦截非零退出
      const jnCycle = join(dir, "rc_only_cycle.jn");
      writeFileSync(
        jnCycle,
        [
          "struct N { pub next: gc? N }",
          "fn main() -> i64 {",
          "  var a: gc N = new gc N { next: null }",
          "  var b: gc N = new gc N { next: null }",
          "  a.next = b",
          "  b.next = a",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rRcDbg } = checkAndBuildRun(dir, sharedCache, jnCycle, {
        codegen: { gcPolicy: "rc_only", strictGcCycles: false },
        release: false,
      });
      assert.equal(rRcDbg.exitCode, 0, `rc_only Debug 非严格应拆边后正常退出：stderr=${rRcDbg.stderr}`);
      assert.equal(rRcDbg.auditLiveAllocs, 0, "rc_only Debug 拆边清理后应零泄漏");

      const { run: rRcStrict } = checkAndBuildRun(dir, sharedCache, jnCycle, {
        codegen: { gcPolicy: "rc_only", strictGcCycles: true },
        release: false,
      });
      assert.notEqual(rRcStrict.exitCode, 0, "rc_only Debug + --strict-gc-cycles 应拦截非零退出");
      assert.ok(rRcStrict.stderr.includes("GC_CYCLE_LEAK_DETECTED"), `应报 GC_CYCLE_LEAK_DETECTED，实得：${rRcStrict.stderr}`);

      // 2. rc_only Release (MODE=1)：符号表零 shadow/comp/collect/audit 符号
      const jnAcyclic = join(dir, "rc_only_rel.jn");
      writeFileSync(
        jnAcyclic,
        [
          "struct Leaf { pub v: i64 }",
          "fn main() -> i64 {",
          "  val g: gc Leaf = new gc Leaf { v: 42 }",
          "  assert(g.v == 42)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const relRes = checkAndBuildRun(dir, sharedCache, jnAcyclic, {
        codegen: { gcPolicy: "rc_only" },
        release: true,
        keepBinary: true,
      });
      assert.equal(relRes.run.exitCode, 0, `rc_only Release 失败：stderr=${relRes.run.stderr}`);
      const symsMode1 = listBinarySymbols(relRes.binaryPath);
      for (const forbidden of ["__jn_gc_shadow_push", "__jn_gc_comp_link", "__jn_gc_collect", "__jn_gc_safepoint_audit"]) {
        assert.ok(!symsMode1.includes(forbidden), `MODE=1(rc_only Release) 不得含符号 ${forbidden}`);
      }
      // 确认项 1 门禁：main 二进制零 reopen 符号引用
      for (const reopenSym of ["__jn_domain_reset_for_next_test", "__jn_handle_table_reopen", "__jn_gc_domain_reopen"]) {
        assert.ok(!symsMode1.includes(reopenSym), `main 入口不得引用测试重开原语 ${reopenSym}`);
      }
      rmSync(relRes.binaryPath, { force: true });

      // 3. forbid / 无 GC (MODE=0)：符号表零 __jn_gc_* 符号
      const jnNoGc = join(dir, "no_gc.jn");
      writeFileSync(jnNoGc, "fn main() -> i64 { assert(1 + 2 == 3); return 0 }\n", "utf8");
      const mode0Res = checkAndBuildRun(dir, sharedCache, jnNoGc, {
        codegen: { gcPolicy: "forbid" },
        release: true,
        keepBinary: true,
      });
      assert.equal(mode0Res.run.exitCode, 0);
      const symsMode0 = listBinarySymbols(mode0Res.binaryPath);
      assert.ok(!symsMode0.includes("__jn_gc_"), "MODE=0(无 GC) 二进制不得包含任何 __jn_gc_* 符号");
      rmSync(mode0Res.binaryPath, { force: true });
    });

    // -----------------------------------------------------------------------
    // D06：--golden-events NDJSON 契约校验（golden_stream.ts）与 jrt 双向比对
    // -----------------------------------------------------------------------
    runCase("D06_golden_events_ndjson_validation_and_jrt_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d06-"));
      const jn = join(dir, "golden.jn");
      writeFileSync(
        jn,
        [
          "struct G { pub x: i64 }",
          "fn main() -> i64 {",
          "  val a: gc G = new gc G { x: 11 }",
          "  val b: gc G = a",
          "  val c: gc G = b.clone()",
          "  assert(a.x + b.x + c.x == 33)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const c99Out = join(dir, "c99.ndjson");
      const jsOut = join(dir, "js.ndjson");
      const c99Cli = captureCli([
        "run", jn, "--backend=c99", `--cache-dir=${sharedCache}`, `--golden-events=${c99Out}`, "--gc-policy=cyclic",
      ]);
      assert.equal(c99Cli.code, 0, `C99 golden-events 失败：${c99Cli.stderr}`);
      const jsCli = captureCli([
        "run", jn, "--backend=js", "--fn", "main", `--golden-events=${jsOut}`, "--gc-policy=cyclic",
      ]);
      assert.equal(jsCli.code, 0, `jrt golden-events 失败：${jsCli.stderr}`);

      const parseAndValidate = (path: string, tag: string): readonly Record<string, unknown>[] => {
        const lines = readFileSync(path, "utf8").split(/\r?\n/).filter((l) => l.trim().length > 0);
        assert.ok(lines.length >= 2, `${tag} NDJSON 至少应含头行与事件行`);
        const hdr = validateGoldenHeader(JSON.parse(lines[0]!) as unknown);
        assert.equal(hdr.schema_version, 1, `${tag} header schema_version 须为 1`);
        const evs: Record<string, unknown>[] = [];
        for (let i = 1; i < lines.length; i += 1) {
          const ev = validateGoldenEvent(JSON.parse(lines[i]!) as unknown);
          evs.push(ev as unknown as Record<string, unknown>);
        }
        return evs;
      };
      const c99Evs = parseAndValidate(c99Out, "c99");
      const jsEvs = parseAndValidate(jsOut, "jrt");
      const c99Kinds = new Set(c99Evs.map((e) => String(e.kind)));
      const jsKinds = new Set(jsEvs.map((e) => String(e.kind)));
      for (const reqKind of ["gc_alloc", "gc_retain", "gc_release", "gc_dead", "domain_end"]) {
        assert.ok(c99Kinds.has(reqKind), `C99 golden 缺少事件 ${reqKind}`);
        assert.ok(jsKinds.has(reqKind), `jrt golden 缺少事件 ${reqKind}`);
      }
      const c99End = c99Evs.find((e) => e.kind === "domain_end")!;
      const jsEnd = jsEvs.find((e) => e.kind === "domain_end")!;
      assert.equal(c99End.outcome, "pass");
      assert.equal(jsEnd.outcome, "pass");
      assert.equal(c99End.residualCount, 0);
      assert.equal(jsEnd.residualCount, 0);
    });

    // -----------------------------------------------------------------------
    // D07：多模块 Tapestry.toml + .jni → .h 防火墙 + 同名私有函数跨 TU 隔离
    // -----------------------------------------------------------------------
    runCase("D07_multi_module_header_firewall_tapestry_and_private_isolation", () => {
      const dir = mkdtempSync(join(rootTmp, "d07-"));
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(
        join(dir, "Tapestry.toml"),
        ["[package]", "name = \"multi_demo\"", "version = \"0.1.0\"", ""].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "src", "mod_a.jni"),
        ["```jenny_decl", "module mod_a", "pub fn sum_plus_priv(a: i64, b: i64) -> i64", "```", ""].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "src", "mod_a.jn"),
        [
          "module mod_a",
          "fn priv_hidden_val() -> i64 { return 10 }",
          "pub fn sum_plus_priv(a: i64, b: i64) -> i64 { return a + b + priv_hidden_val() }",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "src", "mod_b.jni"),
        ["```jenny_decl", "module mod_b", "pub fn mul_plus_priv(a: i64, b: i64) -> i64", "```", ""].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "src", "mod_b.jn"),
        [
          "module mod_b",
          "fn priv_hidden_val() -> i64 { return 20 }",
          "pub fn mul_plus_priv(a: i64, b: i64) -> i64 { return a * b + priv_hidden_val() }",
          "",
        ].join("\n"),
        "utf8",
      );
      const mainFile = join(dir, "src", "main.jn");
      writeFileSync(
        mainFile,
        [
          "import multi_demo.mod_a",
          "import multi_demo.mod_b.{mul_plus_priv}",
          "fn priv_hidden_val() -> i64 { return 30 }",
          "fn main() -> i64 {",
          "  val r1: i64 = mod_a.sum_plus_priv(1, 2)",
          "  val r2: i64 = mul_plus_priv(3, 4)",
          "  assert(r1 == 13)",
          "  assert(r2 == 32)",
          "  assert(priv_hidden_val() == 30)",
          "  assert(r1 + r2 + priv_hidden_val() == 75)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const emitDir = join(dir, "emitted");
      const { run } = checkAndBuildRun(dir, sharedCache, mainFile, { emitCDir: emitDir });
      assert.equal(run.exitCode, 0, `多模块运行失败：stderr=${run.stderr}`);
      assert.equal(run.auditLiveAllocs, 0);

      // 核对多模块 .h 防火墙与私有函数 static 隔离
      const files = readdirSync(emitDir);
      const hdrFiles = files.filter((f) => f.endsWith(".h"));
      const modCFiles = files.filter((f) => f.startsWith("mod_") && f.endsWith(".c"));
      assert.ok(hdrFiles.includes("jn_common.h") && hdrFiles.includes("jenny_build_cfg.h"), `缺少公共头：${hdrFiles.join(",")}`);
      assert.ok(modCFiles.length >= 3, `应生成至少 3 个模块 .c 文件，实得：${modCFiles.join(",")}`);
      for (const hf of hdrFiles) {
        const content = readFileSync(join(emitDir, hf), "utf8");
        assert.ok(!content.includes("priv_hidden_val"), `头文件防火墙违例：${hf} 不得泄漏私有函数 priv_hidden_val`);
      }
      let secretStaticCount = 0;
      for (const cf of modCFiles) {
        const content = readFileSync(join(emitDir, cf), "utf8");
        if (content.includes("static int64_t") && content.includes("priv_hidden_val")) {
          secretStaticCount += 1;
        }
      }
      assert.equal(secretStaticCount, 3, `三个模块的私有 priv_hidden_val 均应以 static 隔离在各自 .c 中，实得 ${secretStaticCount}`);

      // R1：跨模块 enum（记录/元组/单元三类变体在依赖模块与入口模块双向构造与 match + 同名异源 enum/struct，C99 与 jrt 对拍）
      const xDir = mkdtempSync(join(rootTmp, "d07-xmod-enum-"));
      mkdirSync(join(xDir, "src"), { recursive: true });
      writeFileSync(
        join(xDir, "Tapestry.toml"),
        ["[package]", "name = \"xmod_enum\"", "version = \"0.1.0\"", ""].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(xDir, "src", "m1.jni"),
        [
          "```jenny_decl",
          "module m1",
          "pub struct R { pub a: i64, pub b: i64 }",
          "pub enum E { V { a: i64 }, W(i64), S }",
          "pub fn mk_v(a: i64) -> E",
          "pub fn mk_w(x: i64) -> E",
          "pub fn mk_s() -> E",
          "pub fn eval_e(e: E) -> i64",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(xDir, "src", "m1.jn"),
        [
          "module m1",
          "pub fn mk_v(a: i64) -> E { return E.V { a: a } }",
          "pub fn mk_w(x: i64) -> E { return E.W(x) }",
          "pub fn mk_s() -> E { return E.S }",
          "pub fn eval_e(e: E) -> i64 {",
          "  match e {",
          "    E.V { a } -> { return a * 10 }",
          "    E.W(x) -> { return x * 100 }",
          "    E.S -> { return 7 }",
          "  }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(xDir, "src", "m2.jni"),
        [
          "```jenny_decl",
          "module m2",
          "pub struct R { pub a: i64 }",
          "pub enum E { V { b: i64 }, W(i64), S }",
          "pub fn mk_m2_v(b: i64) -> E",
          "pub fn eval_m2(e: E) -> i64",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(xDir, "src", "m2.jn"),
        [
          "module m2",
          "pub fn mk_m2_v(b: i64) -> E { return E.V { b: b } }",
          "pub fn eval_m2(e: E) -> i64 {",
          "  match e {",
          "    E.V { b } -> { return b + 1 }",
          "    E.W(x) -> { return x + 2 }",
          "    E.S -> { return 3 }",
          "  }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const xMain = join(xDir, "src", "main.jn");
      writeFileSync(
        xMain,
        [
          "import xmod_enum.m1",
          "import xmod_enum.m2.{R, E, mk_m2_v, eval_m2}",
          "fn match_m1(e: m1.E) -> i64 {",
          "  match e {",
          "    m1.E.V { a } -> { return a + 100 }",
          "    m1.E.W(x) -> { return x + 200 }",
          "    m1.E.S -> { return 300 }",
          "  }",
          "}",
          "fn match_m2(e: E) -> i64 {",
          "  match e {",
          "    E.V { b } -> { return b + 1000 }",
          "    E.W(x) -> { return x + 2000 }",
          "    E.S -> { return 3000 }",
          "  }",
          "}",
          "fn match_r1(r: m1.R) -> i64 { match r { m1.R { a, b } -> { return a * 10 + b } } }",
          "fn match_r2(r: R) -> i64 { match r { R { a } -> { return a + 50 } } }",
          "fn main() -> void {",
          "  // 依赖模块构造 -> 依赖模块与入口模块双侧 match",
          "  val d1: m1.E = m1.mk_v(8)",
          "  val d2: m1.E = m1.mk_w(9)",
          "  val d3: m1.E = m1.mk_s()",
          "  assert(m1.eval_e(d1) == 80 && match_m1(d1) == 108)",
          "  assert(m1.eval_e(d2) == 900 && match_m1(d2) == 209)",
          "  assert(m1.eval_e(d3) == 7 && match_m1(d3) == 300)",
          "  // 入口模块限定构造 m1.E.* -> 依赖模块与入口模块双侧 match",
          "  val e1: m1.E = m1.E.V { a: 4 }",
          "  val e2: m1.E = m1.E.W(5)",
          "  val e3: m1.E = m1.E.S",
          "  assert(m1.eval_e(e1) == 40 && match_m1(e1) == 104)",
          "  assert(m1.eval_e(e2) == 500 && match_m1(e2) == 205)",
          "  assert(m1.eval_e(e3) == 7 && match_m1(e3) == 300)",
          "  // 同名异源成员导入 m2.E / m2.R（双向构造、match 与 is）",
          "  val f0: E = mk_m2_v(6)",
          "  val f1: E = E.V { b: 12 }",
          "  val f2: E = E.W(13)",
          "  val f3: E = E.S",
          "  assert(eval_m2(f0) == 7 && match_m2(f0) == 1006)",
          "  assert(eval_m2(f1) == 13 && match_m2(f1) == 1012)",
          "  assert(eval_m2(f2) == 15 && match_m2(f2) == 2013)",
          "  assert(eval_m2(f3) == 3 && match_m2(f3) == 3000)",
          "  assert(match_r1(m1.R { a: 3, b: 4 }) == 34)",
          "  assert(match_r2(R { a: 5 }) == 55)",
          "  assert(m1.R { a: 3, b: 4 } is m1.R { b: 4 })",
          "  assert(R { a: 9 } is R { a: 9 })",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const { run: rXmodC99 } = checkAndBuildRun(xDir, sharedCache, xMain);
      assert.equal(rXmodC99.exitCode, 0, `D07 跨模块 enum C99 失败：stderr=${rXmodC99.stderr}`);
      assert.equal(rXmodC99.auditLiveAllocs, 0, "D07 跨模块 enum 不得泄漏");
      const rXmodJs = captureCli(["run", xMain, "--backend=js", "--fn", "main"]);
      assert.equal(rXmodJs.code, 0, `D07 跨模块 enum jrt 失败：${rXmodJs.stderr}\n${rXmodJs.stdout}`);
      assert.ok(rXmodJs.stdout.includes("main：pass"), `D07 跨模块 enum jrt 应通过：${rXmodJs.stdout}`);
    });

    // -----------------------------------------------------------------------
    // D08：benchmarks/seed_10 全部 10 项（64 位 + 32 位 + Linux ASan/UBSan + live_allocs=0）
    // -----------------------------------------------------------------------
    runCase("D08_seed10_all_64bit_32bit_and_asan_ubsan", () => {
      const seedRoot = join(REPO_ROOT, "benchmarks", "seed_10");
      const seedDirs = readdirSync(seedRoot).filter((d) => /^B\d\d_/.test(d)).sort();
      assert.equal(seedDirs.length, 10, `应有 10 个 seed_10 基准目录，实得 ${seedDirs.length}`);
      const has32 = probeHost32BitSupport();
      const isLinux = process.platform === "linux";

      for (const sd of seedDirs) {
        const dPath = join(seedRoot, sd);
        const jniName = readdirSync(dPath).find((f) => f.endsWith(".jni"));
        assert.ok(jniName !== undefined, `${sd} 缺少 .jni`);
        const jniPath = join(dPath, jniName);

        // 1. 64 位 Debug + alloc 审计
        const r64 = captureCli(["test", jniPath, "--backend=c99", "--json", "--rt-audit=alloc", `--cache-dir=${sharedCache}`]);
        assert.equal(r64.code, 0, `${sd} 64-bit 失败：${r64.stderr}`);
        const j64 = JSON.parse(r64.stdout) as { passed: number; failed: number; auditLiveAllocs: number };
        assert.ok(j64.passed > 0 && j64.failed === 0 && j64.auditLiveAllocs === 0, `${sd} 64-bit 结果异常：${r64.stdout}`);

        // 2. 32 位原生编译与运行（仅对使用 isize 下标的 32 位兼容基准；用 i64 作数组下标的基准按 E0345 规范在 32 位前端拒检）
        if (has32) {
          const prep32 = prepareCheckedCoreProgram(jniPath, { targetPtrBytes: 4 });
          if (prep32.totalErrors === 0) {
            const r32 = captureCli(["test", jniPath, "--backend=c99", "--json", "--target-bits=32", "--rt-audit=alloc", `--cache-dir=${sharedCache}`]);
            assert.equal(r32.code, 0, `${sd} 32-bit 失败：${r32.stderr}`);
            const j32 = JSON.parse(r32.stdout) as { passed: number; failed: number; auditLiveAllocs: number };
            assert.ok(j32.passed === j64.passed && j32.failed === 0 && j32.auditLiveAllocs === 0, `${sd} 32-bit 异常：${r32.stdout}`);
          }
        }

        // 3. Linux ASan + UBSan
        if (isLinux) {
          const rSan = captureCli(["test", jniPath, "--backend=c99", "--json", "--sanitize=address,undefined", "--rt-audit=alloc", `--cache-dir=${sharedCache}`]);
          assert.equal(rSan.code, 0, `${sd} ASan/UBSan 失败：${rSan.stderr}`);
          assert.ok(!rSan.stderr.includes("AddressSanitizer") && !rSan.stderr.includes("runtime error:"), `${sd} 触发 Sanitizer：${rSan.stderr}`);
          const jSan = JSON.parse(rSan.stdout) as { passed: number; failed: number; auditLiveAllocs: number };
          assert.ok(jSan.passed === j64.passed && jSan.failed === 0 && jSan.auditLiveAllocs === 0, `${sd} ASan 结果异常`);
        }
      }
    });

    // -----------------------------------------------------------------------
    // D09：library/std/math 与 library/std/mem（C99 vs jrt 双向等价）
    // -----------------------------------------------------------------------
    runCase("D09_std_math_and_std_mem_jrt_c99_parity", () => {
      for (const rel of ["library/std/math/mod.jni", "library/std/mem/mod.jni"]) {
        const jniPath = join(REPO_ROOT, rel);
        const rC99 = captureCli(["test", jniPath, "--backend=c99", "--json", "--rt-audit=alloc", `--cache-dir=${sharedCache}`]);
        assert.equal(rC99.code, 0, `${rel} C99 失败：${rC99.stderr}`);
        const jC99 = JSON.parse(rC99.stdout) as { passed: number; failed: number; auditLiveAllocs: number };
        assert.ok(jC99.passed > 0 && jC99.failed === 0 && jC99.auditLiveAllocs === 0, `${rel} C99 异常：${rC99.stdout}`);

        const rJs = captureCli(["test", jniPath, "--backend=js"]);
        assert.equal(rJs.code, 0, `${rel} jrt 失败：${rJs.stderr}`);
      }
    });

    // -----------------------------------------------------------------------
    // D10：D79 / D138 结构体记录模式（E0319-P4/P7、嵌套/own/空 {}、struct R vs enum E{R}、FC-10 / FC-11）
    // -----------------------------------------------------------------------
    runCase("D10_d79_d138_struct_record_patterns_jrt_and_c99_and_fc10_fc11", () => {
      const dir = mkdtempSync(join(rootTmp, "d10-"));

      // 1. E0319-P4 与 E0319-P7 在 jrt 与 C99 上均直接执行通过
      const p4 = join(REPO_ROOT, "compiler/tests/spec_corpus/E0319/E0319-P4.jn");
      const rJsP4 = captureCli(["run", p4, "--backend=js"]);
      assert.equal(rJsP4.code, 0, `E0319-P4 jrt 失败：${rJsP4.stderr}`);
      const rC99P4 = captureCli(["run", p4, "--backend=c99", `--cache-dir=${sharedCache}`]);
      assert.equal(rC99P4.code, 0, `E0319-P4 C99 失败：${rC99P4.stderr}`);

      const p7 = join(REPO_ROOT, "compiler/tests/spec_corpus/E0319/E0319-P7.jn");
      const rJsP7 = captureCli(["run", p7, "--backend=js", "--fn", "good"]);
      assert.equal(rJsP7.code, 0, `E0319-P7 jrt 失败：${rJsP7.stderr}`);
      assert.ok(rJsP7.stdout.includes("good：pass"), `E0319-P7 jrt 应通过：${rJsP7.stdout}`);
      const rC99P7 = captureCli(["run", p7, "--backend=c99", "--fn", "good", `--cache-dir=${sharedCache}`]);
      assert.equal(rC99P7.code, 0, `E0319-P7 C99 失败：${rC99P7.stderr}`);

      // 2. 嵌套记录模式、own 移动绑定、空 {} 记录模式、泛型结构体记录模式（jrt + C99 双向一致）
      const jnRec = join(dir, "rec_pats.jn");
      writeFileSync(
        jnRec,
        [
          "enum Shape { Unit, Rect { w: i64, h: i64 } }",
          "struct Inner { pub msg: String, pub n: i64 }",
          "struct Box<T> { pub item: T, pub tag: i64 }",
          "fn test_all() -> i64 {",
          "  val s: Shape = Shape.Unit",
          "  val okE: i64 = match s {",
          "    Shape.Unit -> 1",
          "    Shape.Rect { w, h } -> w + h",
          "  }",
          "  val b: Box<Inner> = Box { item: Inner { msg: String.from_str(\"abc\"), n: 7 }, tag: 5 }",
          "  val res: i64 = match b {",
          "    Box { item: Inner { own msg, n: 7 }, tag } -> msg.len() + tag",
          "    _ -> -1",
          "  }",
          "  return okE * 100 + res",
          "}",
          "fn main() -> i64 {",
          "  assert(test_all() == 108)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const rJsRec = captureCli(["run", jnRec, "--backend=js"]);
      assert.equal(rJsRec.code, 0, `D10 jrt 记录模式失败：${rJsRec.stderr}`);
      const { run: rC99Rec } = checkAndBuildRun(dir, sharedCache, jnRec);
      assert.equal(rC99Rec.exitCode, 0, `D10 C99 记录模式失败：${rC99Rec.stderr}`);
      assert.equal(rC99Rec.auditLiveAllocs, 0);

      // 3. struct R 与 enum E { R { tag: i64 }, S } 同名冲突：先经 check 零诊断前置校验（验收 SOP §5 第 5 条），
      //    再在 jrt 与 C99 双侧执行验证结构体优先与枚举限定模式共存（锁死 M5！）
      const clashFile = join(dir, "clash.jn");
      const clashSrc = [
        "struct R { pub tag: i64 }",
        "enum E { R { tag: i64 }, S }",
        "fn eval_e(e: E) -> i64 {",
        "  return match e {",
        "    E.R { tag } -> tag + 100",
        "    E.S -> 0",
        "  }",
        "}",
        "fn main() -> i64 {",
        "  val r: R = R { tag: 77 }",
        "  val s: i64 = match r { R { tag } -> tag }",
        "  assert(s == 77)",
        "  assert(eval_e(E.R { tag: 5 }) == 105)",
        "  assert(E.R { tag: 5 } is E.R { tag: 5 })",
        "  return s",
        "}",
        "",
      ].join("\n");
      writeFileSync(clashFile, clashSrc, "utf8");
      const prepClash = prepareCheckedCoreProgram(clashFile, { gcOpts: { gcPolicy: "cyclic" } });
      assert.equal(prepClash.totalErrors, 0, "D10 struct R 与 enum E { R } 撞名正例必须零前端诊断");
      const parsedClash = parseSource(clashSrc, clashFile);
      assert.equal(parsedClash.parseErrors.length, 0);
      const ldClash = load(parsedClash.inputs);
      const clashRet = ldClash.fns.main!();
      assert.ok(
        clashRet !== null && typeof clashRet === "object" && "v" in clashRet && (clashRet as { v: unknown }).v === 77n,
        `struct R 与 enum E { R } 冲突时必须优先按结构体记录模式解析，实得：${JSON.stringify(clashRet, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`,
      );
      const { run: rC99Clash } = checkAndBuildRun(dir, sharedCache, clashFile);
      assert.equal(rC99Clash.exitCode, 77, `D10 struct R vs enum E{R} C99 失败：stderr=${rC99Clash.stderr}`);
      assert.equal(rC99Clash.auditLiveAllocs, 0);

      // 4. FC-11 锁死：jrt.ts case "record" 访问不存在字段必须抛 TypeConfusion 而非返回 undefined
      // 5. FC-10 锁死：C99 emit_pat.ts 结构体记录模式遇到缺失字段必须抛 C99CodegenError("PAT_FIELD_MISSING")
      const badPatSrc = [
        "struct P { pub a: i64 }",
        "fn main() -> i64 {",
        "  val p: P = P { a: 1 }",
        "  return match p {",
        "    P { missing_field } -> 0",
        "    _ -> 1",
        "  }",
        "}",
        "",
      ].join("\n");
      const parsedBad = parseSource(badPatSrc, "bad_pat.jn");
      assert.equal(parsedBad.parseErrors.length, 0);
      const ldBad = load(parsedBad.inputs);
      assert.throws(
        () => ldBad.fns.main!(),
        (err: unknown) => err instanceof Error && (err.name === "TypeConfusion" || err.message.includes("没有字段")),
        "jrt.ts case record 遇到缺失字段必须抛 TypeConfusion（FC-11）",
      );

      const fBad = join(dir, "bad_pat.jn");
      writeFileSync(fBad, badPatSrc, "utf8");
      const prepBad = prepareCheckedCoreProgram(fBad, { gcOpts: { gcPolicy: "cyclic" } });
      assert.throws(
        () => generateC99Program({ files: prepBad.coreFiles, blueprintFiles: prepBad.blueprintFiles, entryFile: fBad }),
        (err: unknown) => err instanceof C99CodegenError && err.code === "PAT_FIELD_MISSING",
        "C99 emit_pat.ts 记录模式缺失字段必须抛 C99CodegenError(PAT_FIELD_MISSING)（FC-10）",
      );
    });

    // -----------------------------------------------------------------------
    // D11：FnShadowPlan 9 字段穷尽消费守卫、tempRootByExpr（RW05 c1/c3/c4/e3 + temp_recv/ctor/host）、
    //      returnTransitRoot(direct + composite 跨用户 drop 钩子) 与 safepoints(for_iter/user_drop_hook)
    // -----------------------------------------------------------------------
    runCase("D11_fn_shadow_plan_exhaustive_consumption_and_temp_roots", () => {
      // 1. 校验编译期键集涵盖 FnShadowPlan 全部 9 字段
      const expectedPlanKeys = [
        "compositeRoots",
        "directSlots",
        "fnName",
        "needsShadowFrame",
        "nullifyPoints",
        "ownConsumedArgExprs",
        "returnTransitRoot",
        "safepoints",
        "tempRootByExpr",
      ];
      assert.deepEqual(Object.keys(FN_SHADOW_PLAN_CONSUMED_KEYS).sort(), expectedPlanKeys);

      const dir = mkdtempSync(join(rootTmp, "d11-"));
      const src = [
        "struct Node { pub id: i64, pub label: String, pub next: gc? Node }",
        "struct Hold { pub g: gc Node, pub tag: i64 }",
        "struct Pair { pub a: gc Node, pub b: gc Node }",
        "struct DropChurn { pub n: i64 }",
        "",
        "impl Node {",
        "  pub fn add_with(self, other: gc Node) -> i64 { return self.id + other.id }",
        "}",
        "",
        "impl DropChurn {",
        "  pub fn drop(own self) -> void {",
        "    var i: i64 = 0",
        "    while i < self.n {",
        "      val tmp: gc Node = new gc Node { id: i, label: String.from_str(\"d\"), next: null }",
        "      val _k: i64 = tmp.id",
        "      i = i + 1",
        "    }",
        "  }",
        "}",
        "",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\"), next: null } }",
        "fn sink(own g: gc Node) -> i64 { return g.id }",
        "fn pair_borrow(a: gc Node, b: gc Node) -> i64 { return a.id + b.id + a.label.len() }",
        "fn pair_own_first(own a: gc Node, b: gc Node) -> i64 { return a.id + b.id }",
        "fn take_hold(h: Hold) -> i64 { return h.g.id + h.tag }",
        "",
        "// returnTransitRoot.kind == direct 跨用户 drop 钩子保活",
        "fn ret_direct_across_drop(v: i64) -> gc Node {",
        "  val guard_drop: DropChurn = DropChurn { n: 75 }",
        "  return mk(v)",
        "}",
        "",
        "// returnTransitRoot.kind == composite 跨用户 drop 钩子保活（__ret_cr）",
        "fn ret_composite_across_drop(v: i64) -> Hold {",
        "  val guard_drop: DropChurn = DropChurn { n: 75 }",
        "  val n: gc Node = mk(v)",
        "  return Hold { g: own n, tag: 7 }",
        "}",
        "",
        "// temp_recv + temp_ctor_field + temp_host + stack_closure_env + for_iter + user_drop_hook",
        "fn cover_all_shadow_features() -> i64 {",
        "  // temp_arg (c1 / c3 / c4)",
        "  val r1: i64 = pair_own_first(mk(10), mk(20))",
        "  val r2: i64 = pair_borrow(mk(3), mk(4))",
        "  val r3: i64 = sink(mk(5))",
        "  // temp_recv",
        "  val r4: i64 = mk(6).add_with(mk(7))",
        "  // temp_ctor_field",
        "  val gp: gc Pair = new gc Pair { a: mk(8), b: mk(9) }",
        "  val r5: i64 = gp.a.id + gp.b.id",
        "  // temp_host",
        "  val r6: i64 = match mk(11) { n -> n.id }",
        "  // stack_param + stack_local + stack_closure_env",
        "  val lh: Hold = ret_composite_across_drop(12)",
        "  val r7: i64 = take_hold(lh)",
        "  val captured: gc Node = ret_direct_across_drop(13)",
        "  val cl: fn() -> i64 = fn[copy captured]() -> i64 { return captured.id }",
        "  val r8: i64 = cl()",
        "  // explicit drop + overwrite + user_drop_hook safepoint",
        "  var dc: DropChurn = DropChurn { n: 2 }",
        "  dc = DropChurn { n: 3 }",
        "  drop dc",
        "  // for_iter safepoint",
        "  var fsum: i64 = 0",
        "  val anchor: gc Node = mk(1)",
        "  for i in 0..40 {",
        "    val t: gc Node = mk(i)",
        "    fsum = fsum + t.id + anchor.id",
        "  }",
        "  // RW05/e3 高压多轮循环（可追踪 Node 双临时实参）",
        "  var esum: i64 = 0",
        "  var k: i64 = 0",
        "  while k < 300 {",
        "    esum = esum + pair_borrow(mk(k), mk(1))",
        "    k = k + 1",
        "  }",
        "  return r1 + r2 + r3 + r4 + r5 + r6 + r7 + r8 + fsum + esum",
        "}",
        "",
        "fn main() -> i64 {",
        "  val total: i64 = cover_all_shadow_features()",
        "  assert(total > 0)",
        "  return total % 100",
        "}",
        "",
      ].join("\n");
      const f = join(dir, "shadow_all.jn");
      writeFileSync(f, src, "utf8");

      // jrt 参照执行
      const parsed = parseSource(src, f);
      assert.equal(parsed.parseErrors.length, 0);
      const jrtRes = load(parsed.inputs).fns.main!();
      const jrtExit = Number((jrtRes as { v: bigint }).v);

      // C99 默认 cyclic 档 + --gc-audit=stress 压力档双向对拍
      const { run: rDef } = checkAndBuildRun(dir, sharedCache, f, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(rDef.exitCode, jrtExit, `D11 默认 cyclic 对拍失败：stderr=${rDef.stderr}`);
      assert.equal(rDef.auditLiveAllocs, 0, "D11 默认 cyclic 存在泄漏");

      const { run: rStress, gen: gStress } = checkAndBuildRun(dir, sharedCache, f, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(rStress.exitCode, jrtExit, `D11 stress 对拍失败：stderr=${rStress.stderr}`);
      assert.equal(rStress.auditLiveAllocs, 0, "D11 stress 存在泄漏");

      // 断言 FnShadowPlan 覆盖率闭环（含 returnTransitRoot direct+composite、tempRootByExpr、safepoints、nullifyPoints）
      const covs = gStress.shadowPlanCoverages ?? [];
      assert.ok(covs.length > 0, "D11 必须产出 shadowPlanCoverages");
      const covRetComp = covs.find((c) => c.fnName === "ret_composite_across_drop");
      assert.ok(covRetComp !== undefined && covRetComp.hasReturnTransit && covRetComp.returnTransitConsumed, "ret_composite_across_drop 必须消费 composite returnTransitRoot");
      const covRetDir = covs.find((c) => c.fnName === "ret_direct_across_drop");
      assert.ok(covRetDir !== undefined && covRetDir.hasReturnTransit && covRetDir.returnTransitConsumed, "ret_direct_across_drop 必须消费 direct returnTransitRoot");
      const covAll = covs.find((c) => c.fnName === "cover_all_shadow_features");
      assert.ok(covAll !== undefined, "必须存在 cover_all_shadow_features 覆盖率条目");
      assert.ok(covAll.anchoredTempRoots > 0, "tempRootByExpr 必须有非零锚定数");
      assert.ok(covAll.consumedCompositeRoots > 0, "compositeRoots 必须有非零消费数");
      assert.ok(covAll.consumedSafepoints > 0, "safepoints 必须有非零消费数");
      assert.equal(
        covAll.consumedSafepoints,
        covAll.safepointCount,
        `cover_all_shadow_features 的全部 safepoints（含 gc_alloc/call/for_iter/user_drop_hook）必须 100% 消费：${covAll.consumedSafepoints}/${covAll.safepointCount}`,
      );
      assert.ok(covAll.consumedNullifies > 0, "nullifyPoints 必须有非零消费数");

      // 断言生成的 C 源码在 for_iter 循环头与 user_drop_hook（explicit drop / overwrite / scope_exit）均插入了安全点审计
      assert.ok(gStress.cSource.includes("__jn_gc_safepoint_audit"), "stress 模式必须发射安全点审计调用");
      assert.ok(/__fh_\d+:\s*;\s*\n\s*\{\s*jn_gc_audit_report_t\s+__gcaud_\d+\s*=\s*__jn_gc_safepoint_audit/.test(gStress.cSource), "for_iter 循环头必须发射安全点审计");
      assert.ok(gStress.cSource.includes("scope_exit_drop"), "scope_exit user_drop_hook 必须发射安全点审计");
      assert.ok(gStress.cSource.includes("JN_GC_HOST_STACK_TEMP, \"__ret_slot\""), "ret_composite_across_drop 必须挂入 __ret_slot 复合根");

      // RW05/e3 全量 3000 轮可追踪 Node 循环（默认 cyclic 档）
      const e3Src = [
        "struct Node { pub id: i64, pub label: String, pub next: gc? Node }",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\"), next: null } }",
        "fn pair(a: gc Node, b: gc Node) -> i64 { return a.id + b.id + a.label.len() }",
        "fn main() -> i64 {",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < 3000 {",
        "    s = s + pair(mk(i), mk(1))",
        "    i = i + 1",
        "  }",
        "  assert(s == 3000 * 2999 / 2 + 3000 * 2)",
        "  return 0",
        "}",
        "",
      ].join("\n");
      const fe3 = join(dir, "rw05_e3.jn");
      writeFileSync(fe3, e3Src, "utf8");
      const { run: re3Def } = checkAndBuildRun(dir, sharedCache, fe3, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(re3Def.exitCode, 0, `RW05/e3 默认 cyclic 失败：stderr=${re3Def.stderr}`);
      assert.equal(re3Def.auditLiveAllocs, 0);
      const { run: re3Stress } = checkAndBuildRun(dir, sharedCache, fe3, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(re3Stress.exitCode, 0, `RW05/e3 stress 失败：stderr=${re3Stress.stderr}`);
      assert.equal(re3Stress.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D12：D402 可空与消费型模式全形态矩阵（some(x) 共享拷贝保活宿主 vs some(own x) 宿主失活，
    //      覆盖 String?/gc?/heap?/Result，if/if&&/match(含 guard 真假)/guard/while/null 未命中，
    //      jrt + C99 stress + ASan/UBSan 零 UAF 零双释放）
    // -----------------------------------------------------------------------
    runCase("D12_d402_nullable_and_pattern_own_all_shells_jrt_c99_asan_stress", () => {
      const dir = mkdtempSync(join(rootTmp, "d12-"));
      const src = [
        "struct Node { pub id: i64, pub label: String }",
        "struct Box { pub id: i64 }",
        "struct NonZeroDrop { pub id: i64 }",
        "impl NonZeroDrop {",
        "  pub fn drop(own self) -> void { assert(self.id != 0) }",
        "}",
        "error MyErr { Bad }",
        "",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"node\") } }",
        "fn sink_gc(own g: gc Node) -> i64 { return g.id }",
        "fn sink_str(own s: String) -> i64 { return s.len() }",
        "fn sink_heap(own b: heap Box) -> i64 { return b.id }",
        "fn peek_gc(g: gc Node) -> i64 { return g.id }",
        "fn churn(n: i64) -> i64 {",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < n { val t: gc Node = mk(i); s = s + t.id; i = i + 1 }",
        "  return s",
        "}",
        "fn ok_str() -> String ! MyErr { return String.from_str(\"abc\") }",
        "fn ok_gc(v: i64) -> gc Node ! MyErr { return mk(v) }",
        "",
        "// 1. String? some(x) -> takes(own x) 且分支后宿主 o 仍存活可用（R08 §4.1）",
        "fn test_str_shared_and_reuse() -> i64 {",
        "  val o: String? = String.from_str(\"ab\")",
        "  var r: i64 = 0",
        "  if o is some(x) { r = r + sink_str(own x) }",
        "  if o is some(y) { r = r + y.len() }",
        "  return r",
        "}",
        "",
        "// 2. String? some(own x) -> takes(own x)（RW06/q1）",
        "fn test_str_own() -> i64 {",
        "  val o: String? = String.from_str(\"xyz\")",
        "  var r: i64 = 0",
        "  if o is some(own x) { r = sink_str(own x) }",
        "  return r",
        "}",
        "",
        "// 3. gc? some(x) -> sink(own x) + churn + 宿主继续可用（RW06/o1 + RW07/one_opt）",
        "fn test_gc_shared_and_reuse() -> i64 {",
        "  val o: gc? Node = mk(5)",
        "  var r: i64 = 0",
        "  if o is some(x) { r = r + sink_gc(own x) }",
        "  val _c: i64 = churn(70)",
        "  if o is some(y) { r = r + peek_gc(y) }",
        "  return r",
        "}",
        "",
        "// 4. gc? some(own x) -> sink(own x) + churn（RW06/o3）",
        "fn test_gc_own() -> i64 {",
        "  val o: gc? Node = mk(7)",
        "  var r: i64 = 0",
        "  if o is some(own x) { r = sink_gc(own x) }",
        "  val _c: i64 = churn(70)",
        "  return r",
        "}",
        "",
        "// 5. heap? some(own x) -> sink_heap(own x)（RW06/q3）",
        "fn test_heap_own() -> i64 {",
        "  val o: heap? Box = new heap Box { id: 9 }",
        "  var r: i64 = 0",
        "  if o is some(own x) { r = sink_heap(own x) }",
        "  return r",
        "}",
        "",
        "// 6. o == null 未命中分支（FC-16 锁：不得把零化拥有槽置 alive 触发用户 drop 钩子）",
        "fn test_null_unmatched() -> i64 {",
        "  val o1: String? = null",
        "  val o2: gc? Node = null",
        "  val o3: heap? Box = null",
        "  val o4: NonZeroDrop? = null",
        "  var r: i64 = 1",
        "  if o1 is some(x) { r = r + sink_str(own x) }",
        "  if o1 is some(own x) { r = r + sink_str(own x) }",
        "  if o2 is some(x) { r = r + sink_gc(own x) }",
        "  if o2 is some(own x) { r = r + sink_gc(own x) }",
        "  if o3 is some(own x) { r = r + sink_heap(own x) }",
        "  if o4 is some(own x) { r = r + x.id }",
        "  return r",
        "}",
        "",
        "// 6b. R08 §4.1 宿主不锁锁：some(x) 对 SharedValue 独立 retain，分支内覆写宿主 o = null 后 x 仍存活、可读字节且可 retain/保根",
        "fn test_shared_overwrite_host_live() -> i64 {",
        "  var os: String? = String.from_str(\"heap_owned_\") + \"string_payload\"",
        "  var og: gc? Node = mk(42)",
        "  var r: i64 = 0",
        "  if os is some(xs) {",
        "    os = null",
        "    assert(xs.starts_with(\"heap_owned\"))",
        "    r = r + xs.len()",
        "  }",
        "  if og is some(xg) {",
        "    og = null",
        "    val _c: i64 = churn(70)",
        "    val dup: gc Node = xg",
        "    r = r + peek_gc(dup)",
        "  }",
        "  return r",
        "}",
        "",
        "// 7. match 含 guard 真/假双路径（R08 §4.3 第 4 条 ①：guard 为假不得消费或析构宿主）",
        "fn test_match_guard_own(v: i64) -> i64 {",
        "  val o: gc? Node = mk(v)",
        "  val r: i64 = match o {",
        "    some(own x) if x.id > 10 -> sink_gc(own x) + 100",
        "    some(own y) -> sink_gc(own y)",
        "    null -> 0",
        "  }",
        "  val _c: i64 = churn(70)",
        "  return r",
        "}",
        "",
        "// 8. if && 链延迟 own（右侧条件为假时不消费宿主，else 仍可用 o）",
        "fn test_if_and_chain(flag: bool) -> i64 {",
        "  val o: gc? Node = mk(4)",
        "  var r: i64 = 0",
        "  if flag && o is some(own x) && x.id > 10 {",
        "    r = sink_gc(own x)",
        "  } else {",
        "    if o is some(y) { r = peek_gc(y) + 10 }",
        "  }",
        "  val _c: i64 = churn(70)",
        "  return r",
        "}",
        "",
        "// 9. guard is some(own x) 与 guard is some(x) + 宿主复用",
        "fn test_guard_shells() -> i64 {",
        "  val o1: gc? Node = mk(6)",
        "  guard o1 is some(own x1) else { return 0 }",
        "  val a: i64 = sink_gc(own x1)",
        "  val o2: String? = String.from_str(\"hi\")",
        "  guard o2 is some(x2) else { return 0 }",
        "  val b: i64 = sink_str(own x2)",
        "  var c: i64 = 0",
        "  if o2 is some(y2) { c = y2.len() }",
        "  return a + b + c",
        "}",
        "",
        "// 10. while o is some(own x) 与 Result ok(x) / ok(own x)",
        "fn test_while_and_result() -> i64 {",
        "  var o: gc? Node = mk(3)",
        "  var sum: i64 = 0",
        "  while o is some(own x) {",
        "    sum = sum + sink_gc(own x)",
        "    o = null",
        "  }",
        "  val r1: String ! MyErr = ok_str()",
        "  if r1 is ok(s) { sum = sum + sink_str(own s) }",
        "  val r2: gc Node ! MyErr = ok_gc(8)",
        "  if r2 is ok(own g) { sum = sum + sink_gc(own g) }",
        "  return sum",
        "}",
        "",
        "fn main() -> i64 {",
        "  val a: i64 = test_str_shared_and_reuse()",
        "  val b: i64 = test_str_own()",
        "  val c: i64 = test_gc_shared_and_reuse()",
        "  val d: i64 = test_gc_own()",
        "  val e: i64 = test_heap_own()",
        "  val f: i64 = test_null_unmatched()",
        "  val g: i64 = test_match_guard_own(5)",
        "  val h: i64 = test_match_guard_own(15)",
        "  val i: i64 = test_if_and_chain(true)",
        "  val j: i64 = test_if_and_chain(false)",
        "  val k: i64 = test_guard_shells()",
        "  val l: i64 = test_while_and_result()",
        "  val m: i64 = test_shared_overwrite_host_live()",
        "  assert(a == 4 && b == 3 && c == 10 && d == 7 && e == 9 && f == 1)",
        "  assert(g == 5 && h == 115 && i == 14 && j == 14 && k == 10 && l == 14 && m == 67)",
        "  return (a + b + c + d + e + f + g + h + i + j + k + l + m) % 100",
        "}",
        "",
      ].join("\n");
      const f = join(dir, "d402_matrix.jn");
      writeFileSync(f, src, "utf8");

      // jrt 参照执行
      const parsed = parseSource(src, f);
      assert.equal(parsed.parseErrors.length, 0);
      const jrtRes = load(parsed.inputs).fns.main!();
      const jrtExit = Number((jrtRes as { v: bigint }).v);

      // C99 cyclic + --gc-audit=stress + --rt-audit=alloc
      const { run: rStress } = checkAndBuildRun(dir, sharedCache, f, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(rStress.exitCode, jrtExit, `D12 stress 失败：stderr=${rStress.stderr}`);
      assert.equal(rStress.auditLiveAllocs, 0, "D12 stress 存在泄漏");

      // C99 ASan + UBSan（直接拦截 String? / heap? / gc? 双释放与堆 UAF）
      const { run: rAsan } = checkAndBuildRun(dir, sharedCache, f, {
        codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: false },
        sanitize: ["address", "undefined"],
      });
      assert.equal(rAsan.exitCode, jrtExit, `D12 ASan/UBSan 失败：stderr=${rAsan.stderr}`);
    });

    // -----------------------------------------------------------------------
    // D13：RW01（8 项死槽）+ RW07（8 项影子计划全矩阵）压力档 C99 vs jrt 永久回归对拍
    // -----------------------------------------------------------------------
    runCase("D13_rw01_rw07_shadow_plan_stress_parity_matrix", () => {
      const dir = mkdtempSync(join(rootTmp, "d13-"));
      const src = [
        "struct Node { pub id: i64, pub label: String }",
        "struct H { pub g: gc Node, pub k: i64 }",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\") } }",
        "fn sink(own g: gc Node) -> i64 { return g.id }",
        "fn sinkh(own h: H) -> i64 { return h.g.id + h.k }",
        "fn churn(n: i64) -> i64 {",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < n { val t: gc Node = mk(i); s = s + t.id; i = i + 1 }",
        "  return s",
        "}",
        "fn s_rebind() -> i64 {",
        "  val a: gc Node = mk(1)",
        "  val b: gc Node = own a",
        "  return b.id + churn(70)",
        "}",
        "fn s_into_struct() -> i64 {",
        "  val t: gc Node = mk(2)",
        "  val h: H = H { g: own t, k: 3 }",
        "  return sinkh(own h) + churn(70)",
        "}",
        "fn s_clos() -> i64 {",
        "  val t: gc Node = mk(4)",
        "  val f: fn() -> i64 = fn[copy t]() -> i64 { return t.id }",
        "  return f() + churn(70)",
        "}",
        "fn s_opt() -> i64 {",
        "  val o: gc? Node = mk(5)",
        "  var r: i64 = 0",
        "  if o is some(x) { r = sink(own x) }",
        "  return r + churn(70)",
        "}",
        "fn s_param_move(own p: gc Node) -> i64 {",
        "  val r: i64 = sink(own p)",
        "  return r + churn(70)",
        "}",
        "fn s_loop_cb() -> i64 {",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < 80 {",
        "    val t: gc Node = mk(i)",
        "    i = i + 1",
        "    if i % 2 == 0 { continue }",
        "    if i > 60 { break }",
        "    s = s + t.id",
        "  }",
        "  return s + churn(70)",
        "}",
        "fn s_for_loop() -> i64 {",
        "  var s: i64 = 0",
        "  for i in 0..80 {",
        "    val t: gc Node = mk(i)",
        "    s = s + t.id",
        "  }",
        "  return s + churn(70)",
        "}",
        "fn s_args() -> i64 {",
        "  val r1: i64 = sink(mk(9))",
        "  val r2: i64 = s_param_move(mk(10))",
        "  return r1 + r2 + churn(70)",
        "}",
        "fn main() -> i64 {",
        "  val total: i64 = s_rebind() + s_into_struct() + s_clos() + s_opt() + s_loop_cb() + s_for_loop() + s_args()",
        "  assert(total > 0)",
        "  return total % 100",
        "}",
        "",
      ].join("\n");
      const f = join(dir, "rw07_matrix.jn");
      writeFileSync(f, src, "utf8");

      const parsed = parseSource(src, f);
      assert.equal(parsed.parseErrors.length, 0);
      const jrtRes = load(parsed.inputs).fns.main!();
      const jrtExit = Number((jrtRes as { v: bigint }).v);

      const { run: rStress } = checkAndBuildRun(dir, sharedCache, f, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(rStress.exitCode, jrtExit, `D13 stress 失败：stderr=${rStress.stderr}`);
      assert.equal(rStress.auditLiveAllocs, 0, "D13 stress 存在泄漏");

      // 另锁 RW07/one_clos.jn 原形态（栈闭包 fn[own t] 在 C99 stress 下零悬挂根）
      const ownClosSrc = [
        "struct Node { pub id: i64, pub label: String }",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\") } }",
        "fn churn(n: i64) -> i64 { var i: i64 = 0; var s: i64 = 0; while i < n { val t: gc Node = mk(i); s = s + t.id; i = i + 1 }; return s }",
        "fn main() -> i64 {",
        "  val t: gc Node = mk(4)",
        "  val f: fn() -> i64 = fn[own t]() -> i64 { return t.id }",
        "  val c: i64 = churn(70)",
        "  assert(f() + c == 4 + 70 * 69 / 2)",
        "  return 0",
        "}",
        "",
      ].join("\n");
      const fClos = join(dir, "rw07_one_clos.jn");
      writeFileSync(fClos, ownClosSrc, "utf8");
      const { run: rClos } = checkAndBuildRun(dir, sharedCache, fClos, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(rClos.exitCode, 0, `D13 rw07_one_clos stress 失败：stderr=${rClos.stderr}`);
      assert.equal(rClos.auditLiveAllocs, 0);
    });

    // ========================================================================
    // D14: RR4（KA/KB 守卫零重求值与重复 emitExpr 失败关闭）+ D403（匿名临时宿主跨安全点）双后端全矩阵
    // ========================================================================
    runCase("D14_rw08_rw09_guard_reeval_and_d403_temp_field_matrix", () => {
      const dir = join(rootTmp, "d14");
      mkdirSync(dir, { recursive: true });

      // A) RW08：3 处守卫点（call_arg / method_recv / for_iter）副作用计数严守 == 1 + L01/L07 400 次默认 cyclic 循环
      const rw08Src = [
        "struct Node { pub id: i64, pub label: String, pub items: Vec<i64>, pub next: gc? Node }",
        "fn mkc(mut cnt: Vec<i64>, i: i64) -> gc Node {",
        "  cnt.push(i)",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(i)",
        "  return new gc Node { id: i, label: String.from_str(\"xy\"), items: own v, next: null }",
        "}",
        "fn mk(i: i64) -> gc Node {",
        "  return new gc Node { id: i, label: String.from_str(\"x\"), items: Vec.new(), next: null }",
        "}",
        "fn add2_i(a: i64, b: i64) -> i64 { return a + b }",
        "fn add2_g(a: i64, b: gc Node) -> i64 { return a + b.id }",
        "fn l01_body(i: i64) -> i64 { return add2_g(mk(i).id, mk(4)) }",
        "fn l07_body(i: i64) -> i64 { val a: i64 = add2_g(mk(i).id, mk(4)); return a }",
        "fn main() -> i64 {",
        "  var c1: Vec<i64> = Vec.new()",
        "  val r1: i64 = add2_i(mkc(mut c1, 3).id, 4)",
        "  assert(r1 == 7 && c1.len() == 1)",
        "  var c2: Vec<i64> = Vec.new()",
        "  val r2: i64 = mkc(mut c2, 3).label.len()",
        "  assert(r2 == 2 && c2.len() == 1)",
        "  var c3: Vec<i64> = Vec.new()",
        "  var s3: i64 = 0",
        "  for x in mkc(mut c3, 5).items { s3 = s3 + x }",
        "  assert(s3 == 5 && c3.len() == 1)",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < 400 {",
        "    s = s + l01_body(i) + l07_body(i)",
        "    i = i + 1",
        "  }",
        "  assert(s > 0)",
        "  return (r1 + r2 + s3 + s) % 97",
        "}",
        "",
      ].join("\n");
      const fRw08 = join(dir, "rw08_guard_reeval.jn");
      writeFileSync(fRw08, rw08Src, "utf8");

      const p08 = parseSource(rw08Src, fRw08);
      assert.equal(p08.parseErrors.length, 0);
      const jrt08Exit = Number((load(p08.inputs).fns.main!() as { v: bigint }).v);
      const cliJrt08 = captureCli(["run", fRw08, "--fn", "main", "--gc-audit=stress"]);
      assert.equal(cliJrt08.code, 0, `D14 RW08 jrt stress 失败：${cliJrt08.stderr}`);
      assert.match(cliJrt08.stdout, /通过 1/, `D14 RW08 jrt stress 未实际执行 main：${cliJrt08.stdout}`);

      const { run: c99Def08 } = checkAndBuildRun(dir, sharedCache, fRw08, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(c99Def08.exitCode, jrt08Exit, `D14 RW08 C99 默认 cyclic 失败：${c99Def08.stderr}`);
      assert.equal(c99Def08.auditLiveAllocs, 0, "D14 RW08 C99 默认 cyclic 存在泄漏");

      const { run: c99Str08 } = checkAndBuildRun(dir, sharedCache, fRw08, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(c99Str08.exitCode, jrt08Exit, `D14 RW08 C99 stress 失败：${c99Str08.stderr}`);
      assert.equal(c99Str08.auditLiveAllocs, 0, "D14 RW08 C99 stress 存在泄漏");

      const { run: c99Asan08 } = checkAndBuildRun(dir, sharedCache, fRw08, {
        codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true },
        sanitize: ["address", "undefined"],
      });
      assert.equal(c99Asan08.exitCode, jrt08Exit, `D14 RW08 C99 ASan+UBSan 失败：${c99Asan08.stderr}`);
      assert.equal(c99Asan08.auditLiveAllocs, 0);

      // A2) RW08 跨模块 xmod（Tapestry.toml + m1.jn + main.jn）
      const xmodDir = join(dir, "xmod");
      mkdirSync(join(xmodDir, "src"), { recursive: true });
      writeFileSync(join(xmodDir, "Tapestry.toml"), '[package]\nname = "pk"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(xmodDir, "src", "m1.jni"),
        [
          "```jenny_decl",
          "module m1",
          "pub struct Node { pub id: i64, pub label: String, pub next: gc? Node }",
          "pub fn mk(i: i64) -> gc Node",
          "pub fn pair(a: gc Node, b: gc Node) -> i64",
          "pub fn peekid(a: i64, b: gc Node) -> i64",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(xmodDir, "src", "m1.jn"),
        [
          "module m1",
          "pub fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\"), next: null } }",
          "pub fn pair(a: gc Node, b: gc Node) -> i64 { return a.id + b.id }",
          "pub fn peekid(a: i64, b: gc Node) -> i64 { return a + b.id }",
          "",
        ].join("\n"),
        "utf8",
      );
      const xmodMain = join(xmodDir, "src", "main.jn");
      writeFileSync(
        xmodMain,
        [
          "import pk.m1",
          "import pk.m1.{mk, pair}",
          "fn body(i: i64) -> i64 {",
          "  val a: i64 = m1.pair(m1.mk(i), mk(1))",
          "  val b: i64 = pair(mk(i), m1.mk(2))",
          "  val c: i64 = m1.peekid(m1.mk(i).id, mk(3))",
          "  return a + b + c",
          "}",
          "fn main() -> void {",
          "  var i: i64 = 0",
          "  var s: i64 = 0",
          "  while i < 400 {",
          "    s = s + body(i)",
          "    i = i + 1",
          "  }",
          "  assert(s > 0)",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const xmodJrt = captureCli(["run", xmodMain, "--fn", "main", "--gc-audit=stress"]);
      assert.equal(xmodJrt.code, 0, `D14 RW08 xmod jrt stress 失败：${xmodJrt.stderr}`);
      assert.match(xmodJrt.stdout, /通过 1/, `D14 RW08 xmod jrt stress 未实际执行 main：${xmodJrt.stdout}`);
      const { run: xmodDef } = checkAndBuildRun(xmodDir, sharedCache, xmodMain, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(xmodDef.exitCode, 0, `D14 RW08 xmod C99 默认 cyclic 失败：${xmodDef.stderr}`);
      assert.equal(xmodDef.auditLiveAllocs, 0);
      const { run: xmodStr } = checkAndBuildRun(xmodDir, sharedCache, xmodMain, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(xmodStr.exitCode, 0, `D14 RW08 xmod C99 stress 失败：${xmodStr.stderr}`);
      assert.equal(xmodStr.auditLiveAllocs, 0);

      // B) D403 / RW09：匿名强 gc 临时宿主跨安全点全矩阵（u4/u6/v03/v04/t01/t11/L03/L04）
      const rw09Src = [
        "struct Node { pub id: i64, pub label: String, pub next: gc? Node }",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\"), next: null } }",
        "fn peek(g: gc Node) -> i64 { return g.id }",
        "fn pair(a: gc Node, b: gc Node) -> i64 { return a.id + b.id + a.label.len() }",
        "fn body_l03(i: i64) -> i64 { return mk(i).label.len() + mk(4).id }",
        "fn body_l04(i: i64) -> i64 { var a: i64 = 0; if mk(i).id >= 0 { a = peek(mk(4)) }; return a }",
        "fn body_t01(i: i64) -> i64 { return mk(i).id + mk(1).id + 1 }",
        "fn body_t11(i: i64) -> i64 { return mk(i).id + pair(mk(1), mk(2)) }",
        "fn main() -> i64 {",
        "  val u4: i64 = mk(3).id + mk(4).id",
        "  val u6: i64 = mk(3).id + peek(mk(4))",
        "  val v03: i64 = mk(3).label.len() + mk(4).id",
        "  var v04: i64 = 0",
        "  if mk(3).id > 0 { v04 = peek(mk(4)) }",
        "  assert(u4 == 7 && u6 == 7 && v03 == 5 && v04 == 4)",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < 400 {",
        "    s = s + body_l03(i) + body_l04(i) + body_t01(i) + body_t11(i)",
        "    i = i + 1",
        "  }",
        "  assert(s > 0)",
        "  return (u4 + u6 + v03 + v04 + s) % 97",
        "}",
        "",
      ].join("\n");
      const fRw09 = join(dir, "rw09_temp_field_operand.jn");
      writeFileSync(fRw09, rw09Src, "utf8");

      const p09 = parseSource(rw09Src, fRw09);
      assert.equal(p09.parseErrors.length, 0);
      const jrt09Exit = Number((load(p09.inputs).fns.main!() as { v: bigint }).v);
      const cliJrt09 = captureCli(["run", fRw09, "--fn", "main", "--gc-audit=stress"]);
      assert.equal(cliJrt09.code, 0, `D14 RW09 jrt stress 失败：${cliJrt09.stderr}`);
      assert.match(cliJrt09.stdout, /通过 1/, `D14 RW09 jrt stress 未实际执行 main：${cliJrt09.stdout}`);

      const { run: c99Def09 } = checkAndBuildRun(dir, sharedCache, fRw09, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(c99Def09.exitCode, jrt09Exit, `D14 RW09 C99 默认 cyclic 失败：${c99Def09.stderr}`);
      assert.equal(c99Def09.auditLiveAllocs, 0, "D14 RW09 C99 默认 cyclic 存在泄漏");

      const { run: c99Str09 } = checkAndBuildRun(dir, sharedCache, fRw09, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(c99Str09.exitCode, jrt09Exit, `D14 RW09 C99 stress 失败：${c99Str09.stderr}`);
      assert.equal(c99Str09.auditLiveAllocs, 0, "D14 RW09 C99 stress 存在泄漏");

      const { run: c99Asan09 } = checkAndBuildRun(dir, sharedCache, fRw09, {
        codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true },
        sanitize: ["address", "undefined"],
      });
      assert.equal(c99Asan09.exitCode, jrt09Exit, `D14 RW09 C99 ASan+UBSan 失败：${c99Asan09.stderr}`);
      assert.equal(c99Asan09.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D15：D404 C99 return / 分支 / 解包局部所有权移出与只读形参消费矩阵（ASan+UBSan 零报错、live_allocs=0）
    // -----------------------------------------------------------------------
    runCase("D15_d404_move_out_and_readonly_matrix", () => {
      const dir = mkdtempSync(join(rootTmp, "d15-"));
      const src = [
        "error Boom { Fail }",
        "struct Node { pub id: i64, pub label: String }",
        "struct Holder { pub xs: Vec<i64> }",
        "struct Tracked { pub id: i64, pub tag: String }",
        "impl Tracked {",
        "  pub fn drop(own self) -> void { val _n: isize = self.tag.len() }",
        "}",
        "struct Pair { pub a: String, pub b: gc Node }",
        "impl Pair {",
        "  pub fn clone_pair(self) -> Pair { return Pair { a: self.a, b: self.b } }",
        "}",
        "fn mk_var_vec(x: i64) -> Vec<i64> {",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(x)",
        "  v.push(x + 1)",
        "  return v",
        "}",
        "fn mk_val_vec(x: i64) -> Vec<i64> {",
        "  val v: Vec<i64> = mk_var_vec(x)",
        "  return v",
        "}",
        "fn mk_var_gc_vec(x: i64) -> Vec<gc Node> {",
        "  var v: Vec<gc Node> = Vec.new()",
        "  v.push(new gc Node { id: x, label: String.from_str(\"g\") })",
        "  return v",
        "}",
        "fn mk_var_str() -> String {",
        "  var s: String = String.from_str(\"ab\")",
        "  s.push_str(\"cd\")",
        "  return s",
        "}",
        "fn mk_holder(x: i64) -> Holder {",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(x)",
        "  val h: Holder = Holder { xs: own v }",
        "  return h",
        "}",
        "fn mk_heap(x: i64) -> heap Node {",
        "  val h: heap Node = new heap Node { id: x, label: String.from_str(\"hp\") }",
        "  return h",
        "}",
        "fn mk_tracked(x: i64) -> Tracked {",
        "  val t: Tracked = Tracked { id: x, tag: String.from_str(\"tr\") }",
        "  return t",
        "}",
        "fn mk_branch_vec(flag: bool) -> Vec<i64> {",
        "  var a: Vec<i64> = Vec.new()",
        "  a.push(10)",
        "  var b: Vec<i64> = Vec.new()",
        "  b.push(20)",
        "  if flag { return a } else { return b }",
        "}",
        "fn mk_if_expr_vec(flag: bool) -> Vec<i64> {",
        "  return if flag {",
        "    var a: Vec<i64> = Vec.new()",
        "    a.push(30)",
        "    a",
        "  } else {",
        "    var b: Vec<i64> = Vec.new()",
        "    b.push(40)",
        "    b",
        "  }",
        "}",
        "fn mk_opt_vec(flag: bool) -> Vec<i64>? {",
        "  if !flag { return null }",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(50)",
        "  return v",
        "}",
        "fn mk_res_vec(flag: bool) -> Vec<i64> ! Boom {",
        "  if !flag { raise Boom.Fail }",
        "  var v: Vec<i64> = Vec.new()",
        "  v.push(60)",
        "  return v",
        "}",
        "fn unwrap_opt_local() -> Vec<i64> {",
        "  val o: Vec<i64>? = mk_opt_vec(true)",
        "  var fb: Vec<i64> = Vec.new()",
        "  fb.push(99)",
        "  return (own o) ?? (own fb)",
        "}",
        "fn unwrap_res_local() -> Vec<i64> ! Boom {",
        "  val r: Vec<i64> ! Boom = mk_res_vec(true)",
        "  return r?",
        "}",
        "fn readonly_passthrough(s: String, g: gc Node, p: Pair) -> (String, gc Node, Pair) {",
        "  val p2: Pair = p.clone_pair()",
        "  return (s, g, p2)",
        "}",
        "fn main() -> i64 {",
        "  val v1: Vec<i64> = mk_var_vec(3)",
        "  val v2: Vec<i64> = mk_val_vec(5)",
        "  val vg: Vec<gc Node> = mk_var_gc_vec(7)",
        "  val s: String = mk_var_str()",
        "  val h: Holder = mk_holder(9)",
        "  val hp: heap Node = mk_heap(11)",
        "  val tr: Tracked = mk_tracked(13)",
        "  val vb1: Vec<i64> = mk_branch_vec(true)",
        "  val vb2: Vec<i64> = mk_if_expr_vec(false)",
        "  val vo: Vec<i64> = unwrap_opt_local()",
        "  val vr: Vec<i64> = unwrap_res_local() catch _e { Vec.new() }",
        "  val gn: gc Node = new gc Node { id: 17, label: String.from_str(\"ro\") }",
        "  val pr: Pair = Pair { a: String.from_str(\"pa\"), b: gn }",
        "  val tup: (String, gc Node, Pair) = readonly_passthrough(s, gn, pr)",
        "  assert(v1.len() == 2 && v1[0] == 3)",
        "  assert(v2.len() == 2 && v2[1] == 6)",
        "  assert(vg.len() == 1 && vg[0].id == 7)",
        "  assert(s.len() == 4 && h.xs[0] == 9 && hp.id == 11 && tr.id == 13)",
        "  assert(vb1[0] == 10 && vb2[0] == 40 && vo[0] == 50 && vr[0] == 60)",
        "  assert(tup.p0.len() == 4 && tup.p1.id == 17 && tup.p2.a.len() == 2 && tup.p2.b.id == 17)",
        "  return 0",
        "}",
        "",
      ].join("\n");
      const jn = join(dir, "d404_matrix.jn");
      writeFileSync(jn, src, "utf8");
      const { run: defRun } = checkAndBuildRun(dir, sharedCache, jn, { codegen: { gcPolicy: "cyclic", auditAlloc: true } });
      assert.equal(defRun.exitCode, 0, `D15 C99 默认失败：${defRun.stderr}`);
      assert.equal(defRun.auditLiveAllocs, 0, "D15 C99 默认存在内存泄漏");
      if (process.platform === "linux") {
        const { run: sanRun } = checkAndBuildRun(dir, sharedCache, jn, {
          codegen: { gcPolicy: "cyclic", auditAlloc: true },
          sanitize: ["address", "undefined"],
        });
        assert.equal(sanRun.exitCode, 0, `D15 C99 ASan+UBSan 失败：${sanRun.stderr}`);
        assert.equal(sanRun.auditLiveAllocs, 0, "D15 C99 ASan+UBSan 存在泄漏");
      }
    });

    // -----------------------------------------------------------------------
    // D16：D405 + D406 全部 14 个白名单用户 @operator（15 形态）+ != / Ord / op= / 安全点对拍
    // -----------------------------------------------------------------------
    runCase("D16_d405_d406_user_operators_all14_and_safepoint_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d16-"));
      const src = [
        "struct Node { pub id: i64, pub label: String, pub next: gc? Node }",
        "fn mk(i: i64) -> gc Node { return new gc Node { id: i, label: String.from_str(\"x\"), next: null } }",
        "fn churn(n: i64) -> i64 {",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < n { val t: gc Node = mk(i); s = s + t.id; i = i + 1 }",
        "  return s",
        "}",
        "struct Num { pub v: i64 }",
        "impl Num {",
        "  @operator(\"+\") pub fn plus(self, o: Num) -> Num { return Num { v: self.v + o.v } }",
        "  @operator(\"-\") pub fn minus(self, o: Num) -> Num { return Num { v: self.v - o.v } }",
        "  @operator(\"*\") pub fn times(self, o: Num) -> Num { return Num { v: self.v * o.v } }",
        "  @operator(\"/\") pub fn over(self, o: Num) -> Num { return Num { v: self.v / o.v } }",
        "  @operator(\"%\") pub fn modulo(self, o: Num) -> Num { return Num { v: self.v % o.v } }",
        "  @operator(\"&\") pub fn band(self, o: Num) -> Num { return Num { v: self.v & o.v } }",
        "  @operator(\"|\") pub fn bor(self, o: Num) -> Num { return Num { v: self.v | o.v } }",
        "  @operator(\"^\") pub fn bxor(self, o: Num) -> Num { return Num { v: self.v ^ o.v } }",
        "  @operator(\"<<\") pub fn lsh(self, k: i64) -> Num { return Num { v: self.v << k } }",
        "  @operator(\">>\") pub fn rsh(self, k: i64) -> Num { return Num { v: self.v >> k } }",
        "  @operator(\"-\") pub fn opp(self) -> Num { return Num { v: -self.v } }",
        "  @operator(\"~\") pub fn inv(self) -> Num { return Num { v: ~self.v } }",
        "  @operator(\"==\") pub fn same(self, o: Num) -> bool { return self.v == o.v }",
        "}",
        "impl Ord for Num {",
        "  pub fn cmp(self, other: Num) -> Ordering {",
        "    if self.v < other.v { return Ordering.Less }",
        "    if self.v > other.v { return Ordering.Greater }",
        "    return Ordering.Equal",
        "  }",
        "}",
        "struct WrapNum { pub inner: Num }",
        "struct Bag { pub a: i64, pub b: i64 }",
        "impl Bag {",
        "  @operator(\"[]\") pub fn at(self, i: isize) -> i64 {",
        "    val _c: i64 = churn(10)",
        "    if i == 0 { return self.a }",
        "    return self.b",
        "  }",
        "  @operator(\"[]=\") fn put(mut self, i: isize, v: i64) -> void {",
        "    if i == 0 { self.a = v } else { self.b = v }",
        "  }",
        "}",
        "struct Key { pub k: i64 }",
        "impl Key {",
        "  @operator(\"==\") pub fn eq_churn(self, o: Key) -> bool { return churn(10) * 0 + self.k == o.k }",
        "}",
        "trait AddTrait {",
        "  @operator(\"+\") fn combine(self, rhs: Self) -> Self",
        "}",
        "struct BoxT<T: TrivialCopy> { pub x: T }",
        "impl<T: TrivialCopy> BoxT<T> {",
        "  @operator(\"[]\") pub fn pick(self, _i: isize) -> T { return self.x }",
        "}",
        "struct Score { pub n: i64 }",
        "impl AddTrait for Score {",
        "  pub fn combine(self, rhs: Score) -> Score { return Score { n: self.n + rhs.n } }",
        "}",
        "fn add_generic<T: AddTrait>(a: T, b: T) -> T { return a + b }",
        "struct OwnVal { pub v: Vec<i64> }",
        "impl OwnVal {",
        "  @operator(\"+\") pub fn merge(own self, own rhs: OwnVal) -> i64 { return self.v.len() + rhs.v.len() }",
        "}",
        "fn q1_body(i: i64) -> i64 {",
        "  val b: Bag = Bag { a: 5, b: 9 }",
        "  return mk(i).id + b[1] + 1",
        "}",
        "fn q2_body(i: i64) -> i64 {",
        "  val k1: Key = Key { k: 12 }",
        "  val k2: Key = Key { k: 12 }",
        "  if mk(i).id >= 0 && k1 == k2 { return 1 }",
        "  return 0",
        "}",
        "fn main() -> i64 {",
        "  val a: Num = Num { v: 12 }",
        "  val b: Num = Num { v: 5 }",
        "  assert((a + b).v == 17 && (a - b).v == 7 && (a * b).v == 60 && (a / b).v == 2 && (a % b).v == 2)",
        "  assert((a & b).v == 4 && (a | b).v == 13 && (a ^ b).v == 9 && (b << 2).v == 20 && (a >> 1).v == 6)",
        "  assert((-b).v == -5 && (~b).v == -6)",
        "  assert(a == Num { v: 12 } && a != b && !(a != Num { v: 12 }))",
        "  assert(b < a && b <= a && a > b && a >= b && !(a < b))",
        "  val w1: WrapNum = WrapNum { inner: a }",
        "  val w2: WrapNum = WrapNum { inner: Num { v: 12 } }",
        "  assert(w1 == w2 && !(w1 != w2))",
        "  var acc: Num = Num { v: 10 }",
        "  acc += b",
        "  acc -= Num { v: 3 }",
        "  acc *= Num { v: 2 }",
        "  acc /= Num { v: 4 }",
        "  acc %= Num { v: 5 }",
        "  assert(acc.v == 1)",
        "  val ha: heap Num = new heap Num { v: 7 }",
        "  assert((*ha + b).v == 12)",
        "  var bag: Bag = Bag { a: 3, b: 4 }",
        "  assert(bag[0] == 3 && bag[1] == 4)",
        "  bag[1] = 42",
        "  assert(bag[1] == 42)",
        "  val bx: BoxT<i64> = BoxT<i64> { x: 88 }",
        "  assert(bx[0] == 88)",
        "  val sc: Score = add_generic(Score { n: 4 }, Score { n: 9 })",
        "  assert(sc.n == 13)",
        "  var ov1: Vec<i64> = Vec.new(); ov1.push(1)",
        "  var ov2: Vec<i64> = Vec.new(); ov2.push(2); ov2.push(3)",
        "  val merged: i64 = OwnVal { v: own ov1 } + OwnVal { v: own ov2 }",
        "  assert(merged == 3)",
        "  var i: i64 = 0",
        "  var s: i64 = 0",
        "  while i < 20 {",
        "    s = s + q1_body(i) + q2_body(i)",
        "    i = i + 1",
        "  }",
        "  assert(s > 0)",
        "  return 0",
        "}",
        "",
      ].join("\n");
      const jn = join(dir, "d405_ops.jn");
      writeFileSync(jn, src, "utf8");

      const jrtCli = captureCli(["run", jn, "--fn", "main", "--gc-audit=stress"]);
      assert.equal(jrtCli.code, 0, `D16 jrt stress 失败：${jrtCli.stderr}\n${jrtCli.stdout}`);
      assert.match(jrtCli.stdout, /通过 1/, `D16 jrt stress 未实际执行：${jrtCli.stdout}`);

      const { run: c99Def } = checkAndBuildRun(dir, sharedCache, jn, { codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true } });
      assert.equal(c99Def.exitCode, 0, `D16 C99 默认失败：${c99Def.stderr}`);
      assert.equal(c99Def.auditLiveAllocs, 0);

      const { run: c99Str } = checkAndBuildRun(dir, sharedCache, jn, { codegen: { gcPolicy: "cyclic", auditGc: true, auditAlloc: true } });
      assert.equal(c99Str.exitCode, 0, `D16 C99 stress 失败：${c99Str.stderr}`);
      assert.equal(c99Str.auditLiveAllocs, 0);

      if (process.platform === "linux") {
        const { run: c99San } = checkAndBuildRun(dir, sharedCache, jn, {
          codegen: { gcPolicy: "cyclic", auditGc: false, auditAlloc: true },
          sanitize: ["address", "undefined"],
        });
        assert.equal(c99San.exitCode, 0, `D16 C99 ASan+UBSan 失败：${c99San.stderr}`);
        assert.equal(c99San.auditLiveAllocs, 0);
      }
    });

    // -----------------------------------------------------------------------
    // D17：D396 类型别名固有 impl 端到端（多级别名/泛型别名/关联常量/drop 钩子/跨模块别名，jrt ↔ C99 对拍）
    // -----------------------------------------------------------------------
    runCase("D17_d396_alias_inherent_impl_jrt_and_c99_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d17-"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "alias_pkg"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "m1.jni"),
        [
          "```jenny_decl",
          "module alias_pkg.m1",
          "pub struct Item { pub v: i64 }",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      const mainJn = join(dir, "main.jn");
      writeFileSync(
        mainJn,
        [
          "module alias_pkg.main",
          "import alias_pkg.m1",
          "type CrossAlias = m1.Item",
          "impl CrossAlias {",
          "  const STEP: i64 = 4",
          "  fn bump_val(self) -> i64 { return self.v + m1.Item.STEP }",
          "}",
          "struct S { pub v: i64 }",
          "type A1 = S",
          "type A2 = A1",
          "impl A2 {",
          "  const K: i64 = 3",
          "  fn n(self) -> i64 { return self.v + S.K }",
          "  @operator(\"+\") fn add_s(self, o: S) -> S { return S { v: self.v + o.v } }",
          "}",
          "struct Wrap<T> { pub x: T }",
          "type WrapA<T> = Wrap<T>",
          "impl<T: TrivialCopy> WrapA<T> {",
          "  fn get(self) -> T { return self.x }",
          "}",
          "struct DropFlag { pub p: arena(mut) S }",
          "type DropAlias = DropFlag",
          "impl DropAlias {",
          "  fn drop(own self) -> void {",
          "    @safe(\"测试别名 drop 副作用\")",
          "    self.p.v = self.p.v + 1",
          "  }",
          "}",
          "fn main() -> i64 {",
          "  val s1: S = S { v: 6 }",
          "  val s2: S = S { v: 4 }",
          "  assert(s1.n() == 9 && (s1 + s2).v == 10)",
          "  val arr: [S.K]i64 = [S.K]i64 { fill: 2 }",
          "  assert(arr[0] + arr[1] + arr[2] == 6)",
          "  val ci: m1.Item = m1.Item { v: 10 }",
          "  val arr2: [m1.Item.STEP]i64 = [m1.Item.STEP]i64 { fill: 1 }",
          "  assert(ci.bump_val() == 14 && arr2[3] == 1)",
          "  val b: Wrap<i64> = Wrap<i64> { x: 25 }",
          "  assert(b.get() == 25)",
          "  val a: BumpArena = BumpArena.new(64)",
          "  val p: arena(mut) S = new arena(a) S { v: 0 }",
          "  if true {",
          "    val _df: DropFlag = DropFlag { p: p }",
          "  }",
          "  @safe(\"校验别名 drop 触发次数\")",
          "  assert(p.v == 1)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtCli = captureCli(["run", mainJn, "--fn", "main"]);
      assert.equal(jrtCli.code, 0, `D17 jrt 失败：${jrtCli.stderr}\n${jrtCli.stdout}`);
      assert.match(jrtCli.stdout, /通过 1/, `D17 jrt 未实际执行：${jrtCli.stdout}`);
      const { run: c99Run } = checkAndBuildRun(dir, sharedCache, mainJn, { codegen: { auditAlloc: true } });
      assert.equal(c99Run.exitCode, 0, `D17 C99 失败：${c99Run.stderr}`);
      assert.equal(c99Run.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D18：D407 类型别名路径头（struct / enum / error / 泛型别名 / 多级别名 / 跨模块同名异源 / 标量别名，jrt ↔ C99 对拍）
    // -----------------------------------------------------------------------
    runCase("D18_d407_alias_path_head_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d18-"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "d407_pkg"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "m1.jni"),
        [
          "```jenny_decl",
          "module d407_pkg.m1",
          "pub struct Item { pub v: i64 }",
          "impl Item {",
          "  pub const TAG: i64 = 11",
          "  pub fn mk(v: i64) -> Item",
          "}",
          "pub type AliasS = Item",
          "pub struct Same { pub v: i64 }",
          "impl Same {",
          "  pub const ID: i64 = 101",
          "  pub fn make() -> Same",
          "}",
          "pub type SameAlias = Same",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "m1.jn"),
        [
          "module d407_pkg.m1",
          "impl Item {",
          "  pub fn mk(v: i64) -> Item { return Item { v: v } }",
          "}",
          "impl Same {",
          "  pub fn make() -> Same { return Same { v: 101 } }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "m2.jni"),
        [
          "```jenny_decl",
          "module d407_pkg.m2",
          "pub struct Same { pub v: i64 }",
          "impl Same {",
          "  pub const ID: i64 = 202",
          "  pub fn make() -> Same",
          "}",
          "pub type SameAlias = Same",
          "```",
          "",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "m2.jn"),
        [
          "module d407_pkg.m2",
          "impl Same {",
          "  pub fn make() -> Same { return Same { v: 202 } }",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const mainJn = join(dir, "main.jn");
      writeFileSync(
        mainJn,
        [
          "module d407_pkg.main",
          "import d407_pkg.m1",
          "import d407_pkg.m2",
          "import d407_pkg.m1.{AliasS}",
          "",
          "struct S { pub v: i64 }",
          "type A = S",
          "type A1 = S",
          "type A2 = A1",
          "impl S {",
          "  const K: i64 = 3",
          "  fn mk() -> S { return S { v: 1 } }",
          "}",
          "",
          "enum Color { Red, Blue, Val(i64), Rec { x: i64 } }",
          "type C = Color",
          "impl C {",
          "  const N: i64 = 2",
          "  fn code(self) -> i64 {",
          "    return match self {",
          "      Color.Red -> 1",
          "      Color.Blue -> 2",
          "      Color.Val(v) -> v",
          "      Color.Rec { x } -> x",
          "    }",
          "  }",
          "  fn red() -> Color { return Color.Red }",
          "}",
          "",
          "struct Box<T> { pub x: T }",
          "type BoxI = Box<i64>",
          "impl<T: TrivialCopy> Box<T> {",
          "  const K: i64 = 7",
          "  fn mk(v: T) -> Box<T> { return Box<T> { x: v } }",
          "}",
          "",
          "error MyErr { Fail, Code(i64), Rec { code: i64 } }",
          "type EA = MyErr",
          "type MyI64 = i64",
          "",
          "fn check_err(kind: i64) -> i64 ! MyErr {",
          "  if kind == 0 { raise EA.Fail }",
          "  if kind == 1 { raise EA.Code(42) }",
          "  raise MyErr.Rec { code: 99 }",
          "}",
          "",
          "fn main() -> i64 {",
          "  // 复现 baseline/x01_c99_alias_path_head.jn 与多级别名链",
          "  val s: S = A.mk()",
          "  val s2: S = A2.mk()",
          "  val s3: S = A { v: 5 }",
          "  val sv: i64 = match s3 { A { v } -> v }",
          "  assert(s.v == 1 && A.K == 3 && s2.v == 1 && A2.K == 3 && sv == 5)",
          "",
          "  // 复现 d396/p03_enum_alias_static.jn 与变体构造/模式反向回归",
          "  val r: Color = Color.red()",
          "  val b: Color = C.red()",
          "  val c1: C = C.Red",
          "  val c2: C = C.Val(7)",
          "  val c3: C = Color.Rec { x: 9 }",
          "  val mc1: i64 = match c1 { Color.Red -> 10 _ -> 0 }",
          "  val mc2: i64 = match c2 { C.Val(n) -> n _ -> 0 }",
          "  val mc3: i64 = match c3 { C.Rec { x } -> x _ -> 0 }",
          "  assert(r.code() == 1 && b.code() == 1 && Color.N == 2 && C.N == 2)",
          "  assert(mc1 == 10 && mc2 == 7 && mc3 == 9)",
          "",
          "  // 具体泛型别名路径头",
          "  val bi: BoxI = BoxI.mk(5)",
          "  assert(bi.x == 5)",
          "",
          "  // 跨模块别名 + 同名异源冲突",
          "  val mi1: m1.Item = m1.AliasS.mk(20)",
          "  val mi2: m1.Item = AliasS.mk(30)",
          "  val sm1: m1.Same = m1.SameAlias.make()",
          "  val sm2: m2.Same = m2.SameAlias.make()",
          "  assert(mi1.v == 20 && mi2.v == 30 && m1.AliasS.TAG == 11 && AliasS.TAG == 11)",
          "  assert(sm1.v == 101 && sm2.v == 202 && m1.SameAlias.ID == 101 && m2.SameAlias.ID == 202)",
          "",
          "  // 错误别名路径头 + match EA.Code(k) + 标量别名常量",
          "  val e0: i64 = check_err(0) catch e { match e { EA.Fail -> 100 _ -> 0 } }",
          "  val e1: i64 = check_err(1) catch e { match e { EA.Code(k) -> k _ -> 0 } }",
          "  val e2: i64 = check_err(2) catch e { match e { EA.Rec { code } -> code _ -> 0 } }",
          "  assert(e0 == 100 && e1 == 42 && e2 == 99)",
          "  assert(MyI64.MAX == i64.MAX)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtCli = captureCli(["run", mainJn, "--fn", "main"]);
      assert.equal(jrtCli.code, 0, `D18 jrt 失败：${jrtCli.stderr}\n${jrtCli.stdout}`);
      assert.match(jrtCli.stdout, /通过 1/, `D18 jrt 未实际执行：${jrtCli.stdout}`);
      const san = process.platform === "linux" ? ["address", "undefined", "leak"] : [];
      const { run: c99Run } = checkAndBuildRun(dir, sharedCache, mainJn, {
        codegen: { auditAlloc: true },
        sanitize: san,
      });
      assert.equal(c99Run.exitCode, 0, `D18 C99 失败：${c99Run.stderr}`);
      assert.equal(c99Run.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D19：窄化可空接收者实例方法解包（局部 S?.get() / 字段 h.o: S?.get() / 窄化 gc? 字段 mut self / handle(own)? get_mut+weak / String?.len() / gc?.weak()）
    // -----------------------------------------------------------------------
    runCase("D19_narrowed_nullable_recv_method_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d19-"));
      const mainJn = join(dir, "main.jn");
      writeFileSync(
        mainJn,
        [
          "struct Counter { pub n: i64 }",
          "impl Counter {",
          "  fn get(self) -> i64 { return self.n }",
          "  fn inc(mut self, d: i64) -> i64 {",
          "    self.n = self.n + d",
          "    return self.n",
          "  }",
          "}",
          "struct Box { pub c: Counter }",
          "struct Holder { pub o: Counter? }",
          "struct Node { pub v: i64 }",
          "",
          "fn test_handle() -> i64 ! HandleError {",
          "  val oh: handle(own)? Counter = new handle Counter { n: 10 }",
          "  if oh != null {",
          "    var bm: borrow(mut) Counter = oh.get_mut()?",
          "    val _r: i64 = bm.inc(5)",
          "  }",
          "  if oh != null {",
          "    val b0: borrow Counter = oh.get()?",
          "    val w: handle Counter = oh.weak()",
          "    val b1: borrow Counter = w.get()?",
          "    return b0.n + b1.n",
          "  }",
          "  return 0",
          "}",
          "",
          "fn main() -> i64 {",
          "  // 1. 局部 S? 与结构体字段 h.o: S? 窄化后调 .get()（验证 nullable_tagged 原地可寻址解包；直调 s.inc 被 E0202 __narrow_ 冻结）",
          "  val s: Counter? = Counter { n: 10 }",
          "  if s != null {",
          "    assert(s.get() == 10)",
          "  }",
          "  val h: Holder = Holder { o: Counter { n: 20 } }",
          "  if h.o != null {",
          "    assert(h.o.get() == 20)",
          "  }",
          "",
          "  // 2. 窄化 gc? Box 通过字段调 mut self inc()，读回原对象确认原地写回",
          "  var gb: gc? Box = new gc Box { c: Counter { n: 30 } }",
          "  if gb != null {",
          "    val r2: i64 = gb.c.inc(7)",
          "    assert(r2 == 37)",
          "  }",
          "  if gb != null {",
          "    assert(gb.c.get() == 37)",
          "  }",
          "",
          "  // 3. String? 窄化后调 .len()",
          "  val os: String? = String.from_str(\"hello\")",
          "  var slen: isize = 0",
          "  if os != null {",
          "    slen = os.len()",
          "  }",
          "  assert(slen == 5)",
          "",
          "  // 4. handle(own)? 窄化后调 .get_mut() / .get() / .weak() 并确认写回可见",
          "  val hr: i64 = test_handle() catch { -1 }",
          "  assert(hr == 30)",
          "",
          "  // 5. gc? 窄化后调 .weak()（对应黄金流夹具 01）",
          "  var og: gc? Node = new gc Node { v: 44 }",
          "  var gw: gc(weak) Node = null",
          "  if og != null {",
          "    gw = og.weak()",
          "  }",
          "  val up: gc? Node = gw.upgrade()",
          "  assert(up != null)",
          "  if up != null { assert(up.v == 44) }",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtCli = captureCli(["run", mainJn, "--fn", "main"]);
      assert.equal(jrtCli.code, 0, `D19 jrt 失败：${jrtCli.stderr}\n${jrtCli.stdout}`);
      assert.match(jrtCli.stdout, /通过 1/, `D19 jrt 未实际执行：${jrtCli.stdout}`);
      const san = process.platform === "linux" ? ["address", "undefined", "leak"] : [];
      const { run: c99Run } = checkAndBuildRun(dir, sharedCache, mainJn, {
        codegen: { gcPolicy: "cyclic", auditAlloc: true },
        sanitize: san,
      });
      assert.equal(c99Run.exitCode, 0, `D19 C99 失败：${c99Run.stderr}`);
      assert.equal(c99Run.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D20：两阶段 __jn_gc_guard_upgrade（03 夹具 / 双 mut 冲突 / 间接闭包 / @operator）+ for_unique_iter 只读守卫
    // -----------------------------------------------------------------------
    runCase("D20_two_stage_gc_guard_upgrade_and_for_unique_iter", () => {
      const dir = mkdtempSync(join(rootTmp, "d20-"));
      // 1. 夹具 03 黄金流 gc_guard 精确 8 条（含 2 条 upgrade -> Write）
      const fix03 = join(REPO_ROOT, "compiler/tests/golden_events/gc/03_guard_ka_kb.jn");
      const g03Out = join(dir, "03.ndjson");
      const c99_03 = captureCli(["run", fix03, "--backend=c99", "--fn", "guard_flow", "--gc-policy=cyclic", `--golden-events=${g03Out}`]);
      assert.equal(c99_03.code, 0, `D20-1 夹具 03 C99 失败：${c99_03.stderr}\n${c99_03.stdout}`);
      const ev03 = readFileSync(g03Out, "utf8").trim().split(/\r?\n/).slice(1).map((l) => JSON.parse(l));
      const g03Guards = ev03.filter((e: { kind: string }) => e.kind === "gc_guard");
      assert.equal(g03Guards.length, 8, `D20-1 期望 8 条 gc_guard，实际 ${g03Guards.length}`);
      const g03Upgrades = g03Guards.filter((e: { op: string; mode: string }) => e.op === "upgrade" && e.mode === "Write");
      assert.equal(g03Upgrades.length, 2, `D20-1 期望 2 条 upgrade(Write)，实际 ${g03Upgrades.length}`);

      // 2. 双 mut 别名冲突 f(mut *a, mut *a) 触发 RUNTIME_BORROW_VIOLATION 且零泄漏
      const conflictJn = join(dir, "conflict.jn");
      writeFileSync(
        conflictJn,
        [
          "struct Cell { pub v: i64 }",
          "fn collide(mut a: Cell, mut b: Cell) -> i64 {",
          "  a.v = a.v + 1",
          "  b.v = b.v + 2",
          "  return a.v + b.v",
          "}",
          "fn trip() -> i64 {",
          "  val g: gc Cell = new gc Cell { v: 1 }",
          "  val g2: gc Cell = g",
          "  return collide(mut *g, mut *g2)",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtConf = captureCli(["run", conflictJn, "--fn", "trip"]);
      assert.notEqual(jrtConf.code, 0, "D20-2 jrt 应触发 RUNTIME_BORROW_VIOLATION");
      assert.match(jrtConf.stderr + jrtConf.stdout, /RUNTIME_BORROW_VIOLATION/);
      const { run: c99Conf } = checkAndBuildRun(dir, sharedCache, conflictJn, {
        codegen: { gcPolicy: "cyclic", auditAlloc: true, entryMode: { kind: "all_fns" } },
      });
      assert.ok(
        c99Conf.stdout.includes("trip => fault(RUNTIME_BORROW_VIOLATION)"),
        `D20-2 C99 应触发 RUNTIME_BORROW_VIOLATION，实得：\n${c99Conf.stdout}\n${c99Conf.stderr}`,
      );
      assert.equal(c99Conf.auditLiveAllocs, 0);

      // 3. 间接闭包 cb(mut *a)、用户 @operator 与 for_unique_iter（只发 Read 不发 Reserve/upgrade/Write）
      const extraJn = join(dir, "extra.jn");
      writeFileSync(
        extraJn,
        [
          "struct BoxNum { pub v: i64 }",
          "impl BoxNum {",
          "  @operator(\"+\") pub fn add(self, o: BoxNum) -> BoxNum { return BoxNum { v: self.v + o.v } }",
          "}",
          "struct Item { pub n: i64 }",
          "struct Bag { pub items: Vec<heap Item> }",
          "fn main() -> i64 {",
          "  val g: gc BoxNum = new gc BoxNum { v: 10 }",
          "  val cb: fn(mut BoxNum) -> i64 = fn[](mut x: BoxNum) -> i64 {",
          "    x.v = x.v + 5",
          "    return x.v",
          "  }",
          "  val r1: i64 = cb(mut *g)",
          "  val g2: gc BoxNum = new gc BoxNum { v: 2 }",
          "  val sum: BoxNum = *g + *g2",
          "  var v: Vec<heap Item> = Vec.new()",
          "  v.push(new heap Item { n: 2 })",
          "  v.push(new heap Item { n: 3 })",
          "  val bag: gc Bag = new gc Bag { items: own v }",
          "  var total: i64 = 0",
          "  for x in bag.items {",
          "    total = total + x.n",
          "  }",
          "  assert(r1 == 15 && sum.v == 17 && total == 5)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtExtra = captureCli(["run", extraJn, "--fn", "main"]);
      assert.equal(jrtExtra.code, 0, `D20-3 jrt 失败：${jrtExtra.stderr}\n${jrtExtra.stdout}`);
      const gExtraOut = join(dir, "extra.ndjson");
      const c99ExtraCli = captureCli(["run", extraJn, "--backend=c99", "--fn", "main", "--gc-policy=cyclic", `--golden-events=${gExtraOut}`]);
      assert.equal(c99ExtraCli.code, 0, `D20-3 C99 失败：${c99ExtraCli.stderr}\n${c99ExtraCli.stdout}`);
      const evExtra = readFileSync(gExtraOut, "utf8").trim().split(/\r?\n/).slice(1).map((l) => JSON.parse(l));
      const extraGuards = evExtra.filter((e: { kind: string }) => e.kind === "gc_guard");
      // 间接闭包 cb(mut *g) 必须发射 upgrade(Write)
      assert.ok(
        extraGuards.some((e: { op: string; mode: string }) => e.op === "upgrade" && e.mode === "Write"),
        "D20-3 期望间接闭包 cb(mut *g) 发射 gc_guard upgrade(Write)",
      );
      // for_unique_iter 对应 bag.items（Vec<heap Item> 满足 UniqueMove 元素，必登记 gc_guard）：必须非空且全为 Read、绝不发 Reserve/upgrade/Write
      const bagAllocs = evExtra.filter((e: { kind: string; typeName?: string }) => e.kind === "gc_alloc" && String(e.typeName ?? "").endsWith("Bag"));
      assert.equal(bagAllocs.length, 1, "D20-3 应找到 Bag 分配事件");
      const bagObjId = bagAllocs[0].objId;
      const bagGuards = extraGuards.filter((e: { objId: number }) => e.objId === bagObjId);
      assert.ok(
        bagGuards.length >= 1,
        `D20-3 for_unique_iter 必须在 Bag(objId=${bagObjId}) 上实际登记至少 1 条 gc_guard（禁止空转），实际：${JSON.stringify(bagGuards)}`,
      );
      assert.ok(
        bagGuards.every((e: { op: string; mode: string }) => e.op !== "upgrade" && e.mode === "Read"),
        `D20-3 for_unique_iter 绝不能发 Reserve/upgrade/Write，实际：${JSON.stringify(bagGuards)}`,
      );
      const san = process.platform === "linux" ? ["address", "undefined", "leak"] : [];
      const { run: c99ExtraSan } = checkAndBuildRun(dir, sharedCache, extraJn, {
        codegen: { gcPolicy: "cyclic", auditAlloc: true },
        sanitize: san,
      });
      assert.equal(c99ExtraSan.exitCode, 0, `D20-3 C99 sanitize 失败：${c99ExtraSan.stderr}`);
      assert.equal(c99ExtraSan.auditLiveAllocs, 0);
    });

    // -----------------------------------------------------------------------
    // D21：栈闭包显式捕获移动（防 ASan UAF）+ 收窄可空左值/标识解包（双后端 + ASan/UBSan/LSan）
    // -----------------------------------------------------------------------
    runCase("D21_closure_explicit_capture_move_and_narrowed_nullable_asan", () => {
      const dir = join(rootTmp, "d21_closure_narrow");
      mkdirSync(dir, { recursive: true });
      const jnPath = join(dir, "main.jn");
      writeFileSync(
        jnPath,
        [
          "struct Node { pub x: i64 }",
          "fn read_str(s: String) -> i64 { return s.len().as<i64>() }",
          "fn add_one(v: i64) -> i64 { return v + 1 }",
          "fn main() -> i64 {",
          "  // 1. 栈闭包显式按值捕获移动（E0345-P63 同源：捕获初值必须转移所有权，退出时不得双重释放）",
          "  val q: String = String.from_str(\"hello-jenny\")",
          "  val f = fn[s = q]() -> i64 { return s.len().as<i64>() }",
          "  val n1: i64 = f()",
          "  // 2. 收窄后的可空标量/字符串标识符直接传参 + 收窄 gc? 字段写入",
          "  val os: String? = String.from_str(\"narrow\")",
          "  var n2: i64 = 0",
          "  if os != null {",
          "    n2 = read_str(os)",
          "  }",
          "  val oi: i64? = 9",
          "  var n2b: i64 = 0",
          "  if oi != null {",
          "    n2b = add_one(oi)",
          "  }",
          "  val opt: gc? Node = new gc Node { x: 1 }",
          "  var n3: i64 = 0",
          "  if opt != null {",
          "    opt.x = 42",
          "    n3 = opt.x",
          "  }",
          "  assert(n1 == 11 && n2 == 6 && n2b == 10 && n3 == 42)",
          "  return 0",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      const jrtRes = captureCli(["run", jnPath, "--fn", "main"]);
      assert.equal(jrtRes.code, 0, `D21 jrt 失败：${jrtRes.stderr}\n${jrtRes.stdout}`);
      const san = process.platform === "linux" ? ["address", "undefined", "leak"] : [];
      const { run: c99San } = checkAndBuildRun(dir, sharedCache, jnPath, {
        codegen: { gcPolicy: "cyclic", auditAlloc: true },
        sanitize: san,
      });
      assert.equal(c99San.exitCode, 0, `D21 C99 sanitize 失败：${c99San.stderr}`);
      assert.ok(
        !c99San.stderr.includes("AddressSanitizer") && !c99San.stderr.includes("LeakSanitizer") && !c99San.stderr.includes("runtime error:"),
        `D21 触发 Sanitizer：${c99San.stderr}`,
      );
      assert.equal(c99San.auditLiveAllocs, 0, "D21 活块审计必须清零");
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  const passed = outcomes.filter((o) => o.ok).length;
  const failed = outcomes.filter((o) => !o.ok).length;
  if (!quiet) {
    console.log(`=== C99-2b Domains & Modules：${passed} / ${outcomes.length} 通过，${failed} 失败 ===`);
  }
  return { passed, failed, total: outcomes.length, outcomes };
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const res = runC99DomainsModulesTests(false);
  if (res.failed > 0) process.exit(1);
}
