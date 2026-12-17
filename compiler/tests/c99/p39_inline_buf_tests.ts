// ============================================================================
// tests/c99/p39_inline_buf_tests —— P39-1 InlineBuf 与 D394 双后端故障/边界回归套件
//
// 覆盖：
//   - F1：InlineBuf.truncate(new_len > len) 双后端无操作（h05_truncate_gt_len 形态）；
//   - F2：InlineBuf 故障路径双后端锁（满容 insert/try_insert(len+1) 先查下标报 INDEX_OUT_OF_BOUNDS、
//         满容 push 报 BAD_LENGTH、truncate(-1) 报 BAD_LENGTH、下标/区间切片越过活长度报 INDEX_OUT_OF_BOUNDS，
//         且携带 String 载荷故障拆栈零活块泄漏）；
//   - F3：D394 jrt 标签分支（split_at_mut 子视图返回 + ensures 经父视图只读观察，d03_tag_path 形态）双后端一致。
// 既可独立运行：`cd compiler && node tests/c99/p39_inline_buf_tests.ts`
// 亦导出 `runP39InlineBufTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T19）。
// 约束：零模块级可变状态（E37 安全）；不引用 docs/tests/ 目录。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";

export interface P39InlineBufTestSummary {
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
    { entryMode: { kind: "fn", fnName }, auditAlloc: true },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_${fnName}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.equal(run.exitCode, 0, `C99 ${fnName} 退出码 ${run.exitCode}：stdout=${run.stdout} stderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 活块泄漏：${run.stderr}`);
  const c99Val = BigInt(run.stdout.trim());
  assert.equal(c99Val, expected, `C99 ${fnName} 返回 ${c99Val}，期望 ${expected}`);
  assert.equal(jrtVal, c99Val, `双端分叉 ${fnName}：jrt=${jrtVal} vs c99=${c99Val}`);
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
  assert.equal(out.kind, "fault", `jrt ${fnName} 期望 fault(${expectedFault})，实得 ${out.kind} ${out.detail}`);
  assert.equal(out.fault, expectedFault, `jrt ${fnName} 故障码不符：${out.fault} vs ${expectedFault}`);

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

export function runP39InlineBufTests(quiet = false): P39InlineBufTestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  if (tc === null) {
    if (!quiet) console.log("SKIP p39_inline_buf_tests：未检测到可用 C99 编译器");
    return { passed: 0, failed: 0, total: 0, elapsedMs: Date.now() - t0 };
  }

  const root = mkdtempSync(join(tmpdir(), "jenny_p39_inline_buf_"));
  const sharedCache = defaultC99TestCacheDir();
  mkdirSync(sharedCache, { recursive: true });
  const results: { name: string; ok: boolean; detail: string }[] = [];

  const runCase = (name: string, fn: (dir: string) => void): void => {
    const dir = join(root, name.replace(/[^a-zA-Z0-9_]/g, "_"));
    mkdirSync(dir, { recursive: true });
    try {
      fn(dir);
      results.push({ name, ok: true, detail: "" });
    } catch (e) {
      results.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };

  try {
    // 1. F1：truncate(new_len > len) 双后端无操作（h05_truncate_gt_len 形态）
    runCase("F1_truncate_gt_len_noop", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn main() -> i64 {
  var b: InlineBuf<i64, 4> = InlineBuf.new()
  b.push(10)
  b.truncate(3)
  assert(b.len() == 1)
  b.truncate(1)
  assert(b.len() == 1)
  return b[0]
}
`,
      );
      runDualInt(dir, sharedCache, f, "main", 10n);
    });

    // 2. F2a：满容 insert(len + 1, item) 先查下标报 INDEX_OUT_OF_BOUNDS（不得报 BAD_LENGTH），且 own String 零泄漏
    runCase("F2_full_insert_oob_before_full", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_insert_oob() -> i64 {
  var b: InlineBuf<String, 1> = InlineBuf.new()
  b.push(String.from_str("a"))
  b.insert(2, String.from_str("b"))
  return 0
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_insert_oob", "INDEX_OUT_OF_BOUNDS");
    });

    // 3. F2b：满容 try_insert(len + 1, item) 先查下标报 INDEX_OUT_OF_BOUNDS（不得返回 SlotPut.Full），且 own String 零泄漏
    runCase("F2_full_try_insert_oob_before_full", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_try_insert_oob() -> i64 {
  var b: InlineBuf<String, 1> = InlineBuf.new()
  b.push(String.from_str("a"))
  val _r: SlotPut<String> = b.try_insert(2, String.from_str("b"))
  return 0
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_try_insert_oob", "INDEX_OUT_OF_BOUNDS");
    });

    // 4. F2c：满容 push 报 BAD_LENGTH，且 own String 零泄漏
    runCase("F2_full_push_bad_length", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_push_full() -> i64 {
  var b: InlineBuf<String, 1> = InlineBuf.new()
  b.push(String.from_str("a"))
  b.push(String.from_str("b"))
  return 0
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_push_full", "BAD_LENGTH");
    });

    // 5. F2d：truncate(-1) 报 BAD_LENGTH
    runCase("F2_truncate_neg_bad_length", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_truncate_neg() -> i64 {
  var b: InlineBuf<i64, 4> = InlineBuf.new()
  b.push(10)
  b.truncate(-1)
  return 0
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_truncate_neg", "BAD_LENGTH");
    });

    // 6. F2e：下标访问越过活长度（len == 1, cap == 4, 访问 b[1]）报 INDEX_OUT_OF_BOUNDS
    runCase("F2_index_past_live_len_oob", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_index_live_len() -> i64 {
  var b: InlineBuf<i64, 4> = InlineBuf.new()
  b.push(10)
  return b[1]
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_index_live_len", "INDEX_OUT_OF_BOUNDS");
    });

    // 7. F2f：区间切片越过活长度（len == 1, cap == 4, 访问 b[0..2]）报 INDEX_OUT_OF_BOUNDS
    runCase("F2_slice_range_past_live_len_oob", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_slice_live_len() -> isize {
  var b: InlineBuf<i64, 4> = InlineBuf.new()
  b.push(10)
  val s: []i64 = b[0..2]
  return s.len()
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_slice_live_len", "INDEX_OUT_OF_BOUNDS");
    });

    // 8. F2g：闭区间切片越过活长度（len == 1, cap == 4, 访问 b[0..=1]）报 INDEX_OUT_OF_BOUNDS
    runCase("F2_slice_inclusive_past_live_len_oob", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn bad_slice_inc_live_len() -> isize {
  var b: InlineBuf<i64, 4> = InlineBuf.new()
  b.push(10)
  val s: []i64 = b[0..=1]
  return s.len()
}
`,
      );
      runDualFault(dir, sharedCache, f, "bad_slice_inc_live_len", "INDEX_OUT_OF_BOUNDS");
    });

    // 9. F3：D394 标签分支（d03_tag_path 形态）双后端一致
    runCase("F3_d394_tag_path_split_at_mut", (dir) => {
      const f = join(dir, "case.jn");
      writeFileSync(
        f,
        `fn first_half(s: mut []i64) -> mut []i64
  ensures result.len() <= s.len()
{
  val (a, _b) = s.split_at_mut(1)
  return a
}
fn main() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val h: mut []i64 = first_half(v.as_mut_slice())
  h[0] = 5
  assert(h.len() == 1 && h[0] == 5)
  return h[0]
}
`,
      );
      runDualInt(dir, sharedCache, f, "main", 5n);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(`p39_inline_buf_tests：${passed} / ${results.length} 通过${failed > 0 ? `（失败 ${failed}）` : ""}`);
  }
  return { passed, failed, total: results.length, elapsedMs: Date.now() - t0 };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = runP39InlineBufTests(false);
  if (s.failed > 0) process.exit(1);
}
