// ============================================================================
// tests/c99/std_bugfix_2_tests —— 标准库清障包 2 双后端端到端回归套件
//
// 覆盖：D463（jrt 函数值按声明身份解析，消除与 std 私有/测试助手及跨模块同名函数冲突）、
//       D464（Trait 方法 requires/ensures 重绑定并双后端织入 impl 方法：直接/泛型/dyn/配对 .jni/跨模块/old+Result/弱化 requires）、
//       h05_inv_pub（.jni 标 pub 无契约 + .jn 省略 pub 方法的 struct invariant C99/jrt 回归锁）。
// 既可独立运行：`cd compiler && node tests/c99/std_bugfix_2_tests.ts`
// 亦导出 `runStdBugfix2Tests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T18）。
// 约束：零模块级可变状态（E37 安全）；不引用 docs/tests/ 目录。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";

export interface StdBugfix2TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

const COMPILER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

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
  fnNames: readonly string[],
  expected: Readonly<Record<string, bigint>>,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  for (const fnName of fnNames) {
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
    let rv: unknown;
    const out = runOne(ld, fnName, () => {
      rv = f();
      return rv as never;
    });
    assert.equal(out.kind, "pass", `jrt ${fnName} 失败：${out.kind} ${out.detail}`);
    const jrtVal = unwrapJrtInt(rv);
    assert.equal(jrtVal, expected[fnName], `jrt ${fnName} 返回 ${jrtVal}，期望 ${expected[fnName]}`);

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
    assert.equal(c99Val, expected[fnName], `C99 ${fnName} 返回 ${c99Val}，期望 ${expected[fnName]}`);
    assert.equal(jrtVal, c99Val, `双端分叉 ${fnName}：jrt=${jrtVal} vs c99=${c99Val}`);
  }
}

function runDualFault(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expectedFault: string,
  expectDetailSubstr?: string,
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
  if (expectDetailSubstr !== undefined) {
    assert.ok(
      out.detail.includes(expectDetailSubstr),
      `jrt ${fnName} 故障详情应包含 ${expectDetailSubstr}，实得：${out.detail}`,
    );
  }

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

export function runStdBugfix2Tests(quiet = false): StdBugfix2TestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  if (tc === null) {
    if (!quiet) console.log("SKIP std_bugfix_2_tests：未检测到可用 C99 编译器");
    return { passed: 0, failed: 0, total: 0, elapsedMs: Date.now() - t0 };
  }

  const root = mkdtempSync(join(tmpdir(), "jenny_std_bugfix_2_"));
  const sharedCache = defaultC99TestCacheDir();
  mkdirSync(sharedCache, { recursive: true });
  const results: { name: string; ok: boolean; detail: string }[] = [];

  const runCase = (name: string, fn: (dir: string) => void): void => {
    const dir = join(root, name.replace(/[^a-zA-Z0-9_]/g, "_"));
    mkdirSync(dir, { recursive: true });
    try {
      fn(dir);
      results.push({ name, ok: true, detail: "" });
    } catch (err) {
      results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  try {
    // 1. D463：本地顶层函数作函数值与 std.slice 私有函数（heapsort_range）及 .jni 测试助手（cmp_desc）同名
    runCase("D463_std_slice_private_and_test_helper_fn_value", (dir) => {
      const entry = join(dir, "main.jn");
      writeFileSync(
        entry,
        `import std.slice

fn heapsort_range(a: i64, b: i64) -> Ordering {
  return b.cmp(a)
}

fn cmp_desc(a: i64, b: i64) -> Ordering {
  return b.cmp(a)
}

fn apply(f: fn(i64, i64) -> Ordering) -> i64 {
  if f(1, 2) == Ordering.Greater { return 1 }
  return 0
}

pub fn check_both() -> i64 {
  return apply(heapsort_range) * 10 + apply(cmp_desc)
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["check_both"], { check_both: 11n });
    });

    // 2. D463：普通用户包跨模块私有函数同名 + 泛型函数作值同名
    runCase("D463_user_pkg_cross_module_and_generic_fn_value", (dir) => {
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = []\n`,
      );
      mkdirSync(join(dir, "helper"), { recursive: true });
      writeFileSync(
        join(dir, "helper", "mod.jni"),
        "```jenny_decl\nmodule pk.helper\npub fn pub_bump(x: i64) -> i64\n```\n",
      );
      writeFileSync(
        join(dir, "helper", "mod.jn"),
        `module pk.helper
fn secret(x: i64) -> i64 { return x + 999 }
fn id_val<T>(x: T) -> T { return x }
pub fn pub_bump(x: i64) -> i64 { return secret(x) }
`,
      );
      const entry = join(dir, "mod.jn");
      writeFileSync(
        entry,
        `module pk
import pk.helper

fn secret(x: i64) -> i64 { return x + 7 }
fn id_val<T>(x: T) -> T { return x }

fn run_i64(f: fn(i64) -> i64, v: i64) -> i64 { return f(v) }

fn main_check() -> i64 {
  val a: i64 = run_i64(secret, 5)
  val b: i64 = run_i64(id_val, 30)
  return a + b
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["main_check"], { main_check: 42n });
    });

    // 3. D464：同文件 trait + impl（直接点调用 / 泛型约束 / dyn Trait，正反全覆）
    runCase("D464_same_file_direct_generic_dyn", (dir) => {
      const entry = join(dir, "main.jn");
      writeFileSync(
        entry,
        `pub trait Pick {
  fn pick(self, i: isize) -> isize
    requires i >= 0
    ensures result >= 0
}

pub struct Holder {
  pub n: isize,
}

impl Pick for Holder {
  pub fn pick(self, i: isize) -> isize {
    return self.n + i
  }
}

fn generic_pick<T: Pick>(x: T, idx: isize) -> isize {
  return x.pick(idx)
}

fn dyn_pick(d: dyn Pick, idx: isize) -> isize {
  return d.pick(idx)
}

pub fn ok_all() -> isize {
  val h: Holder = Holder { n: 3 }
  val a: isize = h.pick(2)
  val b: isize = generic_pick(h, 4)
  val c: isize = dyn_pick(h, 5)
  return a + b + c
}

pub fn direct_req_bad() -> isize {
  val h: Holder = Holder { n: 3 }
  var bad: isize = -1
  return h.pick(bad)
}

pub fn direct_ens_bad() -> isize {
  val h: Holder = Holder { n: -10 }
  return h.pick(1)
}

pub fn generic_req_bad() -> isize {
  val h: Holder = Holder { n: 3 }
  var bad: isize = -1
  return generic_pick(h, bad)
}

pub fn dyn_req_bad() -> isize {
  val h: Holder = Holder { n: 3 }
  var bad: isize = -1
  return dyn_pick(h, bad)
}

pub fn dyn_ens_bad() -> isize {
  val h: Holder = Holder { n: -10 }
  return dyn_pick(h, 1)
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["ok_all"], { ok_all: 20n });
      runDualFault(dir, sharedCache, entry, "direct_req_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "direct_ens_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "generic_req_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "dyn_req_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "dyn_ens_bad", "CONTRACT_VIOLATION");
    });

    // 4. D464：.jni（trait + 无体 impl 桩）配对 .jn 实现（含直接/泛型/dyn）
    runCase("D464_paired_jni_trait_impl", (dir) => {
      const jni = join(dir, "mod.jni");
      const jn = join(dir, "mod.jn");
      writeFileSync(
        jni,
        "```jenny_decl\n" +
          `pub trait Scale {
  fn scale(self, k: isize) -> isize
    requires k > 0
    ensures result >= self.base()

  fn base(self) -> isize
}

pub struct Meter {
  pub v: isize,
}

impl Scale for Meter {
  pub fn scale(self, k: isize) -> isize
  pub fn base(self) -> isize
}

pub fn ok_case() -> isize
pub fn req_bad() -> isize
pub fn ens_bad() -> isize
pub fn dyn_req_bad() -> isize
` +
          "```\n",
      );
      writeFileSync(
        jn,
        `impl Scale for Meter {
  fn scale(self, k: isize) -> isize {
    return self.v * k
  }
  fn base(self) -> isize {
    return self.v
  }
}

fn call_dyn(d: dyn Scale, k: isize) -> isize {
  return d.scale(k)
}

pub fn ok_case() -> isize {
  val m: Meter = Meter { v: 4 }
  return m.scale(3)
}

pub fn req_bad() -> isize {
  val m: Meter = Meter { v: 4 }
  var z: isize = 0
  return m.scale(z)
}

pub fn ens_bad() -> isize {
  val m: Meter = Meter { v: -5 }
  return m.scale(2)
}

pub fn dyn_req_bad() -> isize {
  val m: Meter = Meter { v: 4 }
  var z: isize = 0
  return call_dyn(m, z)
}
`,
      );
      runDualInt(dir, sharedCache, jn, ["ok_case"], { ok_case: 12n });
      runDualFault(dir, sharedCache, jn, "req_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, jn, "ens_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, jn, "dyn_req_bad", "CONTRACT_VIOLATION");
    });

    // 5. D464：形参改名 + 泛型 Trait <T> + 方法泛型 <B>→<R> + 实现方弱化 requires 不叠加更强 Trait requires + ensures 合取
    runCase("D464_param_rename_generic_and_weakened_requires", (dir) => {
      const entry = join(dir, "main.jn");
      writeFileSync(
        entry,
        `pub trait Adjust<T> {
  fn adjust<B>(self, i: isize, x: T, tag: B) -> isize
    requires i >= 0 && sizeof<T>() > 0 && sizeof<B>() > 0
    ensures result >= 0
}

pub struct Boxed<U> {
  pub bias: isize,
  pub seed: U,
}

impl<T> Adjust<T> for Boxed<T> {
  pub fn adjust<B>(self, idx: isize, elem: T, extra: B) -> isize
    requires idx >= -5
    ensures self.bias <= 100
  {
    val _: T = elem
    val _: B = extra
    return self.bias + idx
  }
}

pub fn ok_weakened_req() -> isize {
  val b: Boxed<i64> = Boxed<i64> { bias: 10, seed: 1 }
  // idx = -2 违反 Trait 的 i >= 0，但满足 impl 较弱的 idx >= -5，应放行返回 8
  var neg: isize = -2
  return b.adjust(neg, 7, 1)
}

pub fn bad_impl_req() -> isize {
  val b: Boxed<i64> = Boxed<i64> { bias: 10, seed: 1 }
  var too_low: isize = -6
  return b.adjust(too_low, 7, 1)
}

pub fn bad_trait_ens() -> isize {
  val b: Boxed<i64> = Boxed<i64> { bias: -10, seed: 1 }
  return b.adjust(1, 7, 1)
}

pub fn bad_impl_ens() -> isize {
  val b: Boxed<i64> = Boxed<i64> { bias: 105, seed: 1 }
  return b.adjust(5, 7, 1)
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["ok_weakened_req"], { ok_weakened_req: 8n });
      runDualFault(dir, sharedCache, entry, "bad_impl_req", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "bad_trait_ens", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "bad_impl_ens", "CONTRACT_VIOLATION");
    });

    // 6. D464：Trait ensures 含 old(...) 与 result，且 impl 返回 Result（仅 ok 分支检 ensures，err 分支不检）
    runCase("D464_old_and_result_on_fallible_impl", (dir) => {
      const entry = join(dir, "main.jn");
      writeFileSync(
        entry,
        `pub error StepErr { Rejected }

pub trait Counter {
  fn step(mut self, delta: isize) -> isize ! StepErr
    requires delta >= 0
    ensures result == old(self.cur()) + delta && self.cur() == result

  fn cur(self) -> isize
}

pub struct Acc {
  pub v: isize,
}

impl Counter for Acc {
  fn step(mut self, d: isize) -> isize ! StepErr {
    if d == 99 {
      raise StepErr.Rejected
    }
    if d == 50 {
      // 故意不更新 self.v 触发 Trait ensures 违例
      return self.v + d
    }
    self.v = self.v + d
    return self.v
  }

  pub fn cur(self) -> isize {
    return self.v
  }
}

pub fn ok_and_err_skip_ens() -> isize {
  var a: Acc = Acc { v: 10 }
  val r1: isize = a.step(5) catch { return -1 }
  val r2: isize = a.step(99) catch { return r1 + 100 }
  return r2
}

pub fn ok_ens_violation() -> isize {
  var a: Acc = Acc { v: 10 }
  return a.step(50) catch { return -1 }
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["ok_and_err_skip_ens"], { ok_and_err_skip_ens: 115n });
      runDualFault(dir, sharedCache, entry, "ok_ens_violation", "CONTRACT_VIOLATION");
    });

    // 7. D464：跨模块 Trait（Trait 在模块 A，契约调用 A 的私有助手；impl 在模块 B，C99 链接不缺符号）
    runCase("D464_cross_module_trait_private_helper_in_contract", (dir) => {
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "xm"\nversion = "0.1.0"\nallow_effects = []\n`,
      );
      mkdirSync(join(dir, "iface"), { recursive: true });
      writeFileSync(
        join(dir, "iface", "mod.jni"),
        "```jenny_decl\n" +
          `module xm.iface

pkg fn is_valid_input(v: isize) -> bool
pkg fn is_valid_output(v: isize) -> bool

pub trait Checker {
  fn run(self, x: isize) -> isize
    requires is_valid_input(x)
    ensures is_valid_output(result)
}
` +
          "```\n",
      );
      writeFileSync(
        join(dir, "iface", "mod.jn"),
        `module xm.iface

pkg fn is_valid_input(v: isize) -> bool {
  return v >= 10
}

pkg fn is_valid_output(v: isize) -> bool {
  return v <= 100
}
`,
      );
      const entry = join(dir, "mod.jn");
      writeFileSync(
        entry,
        `module xm
import xm.iface.{Checker}

struct Worker {
  pub offset: isize,
}

impl Checker for Worker {
  fn run(self, n: isize) -> isize {
    return self.offset + n
  }
}

fn ok_case() -> isize {
  val w: Worker = Worker { offset: 20 }
  return w.run(15)
}

fn req_bad() -> isize {
  val w: Worker = Worker { offset: 20 }
  var small: isize = 5
  return w.run(small)
}

fn ens_bad() -> isize {
  val w: Worker = Worker { offset: 95 }
  return w.run(15)
}
`,
      );
      runDualInt(dir, sharedCache, entry, ["ok_case"], { ok_case: 35n });
      runDualFault(dir, sharedCache, entry, "req_bad", "CONTRACT_VIOLATION");
      runDualFault(dir, sharedCache, entry, "ens_bad", "CONTRACT_VIOLATION");
    });

    // 8. D464：std.slice 门面扩展 Trait 契约在双后端生效且违例落点移至 slice/mod.jni；std.slice 蓝图测试双端全绿
    runCase("D464_std_slice_facade_contract_and_blueprint_tests", (dir) => {
      const entry = join(dir, "slice_fault.jn");
      writeFileSync(
        entry,
        `import std.slice

pub fn bad_rotate() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  if true {
    val m: mut []i64 = v.as_mut_slice()
    m.rotate_left(6)
  }
  return v[0]
}
`,
      );
      runDualFault(dir, sharedCache, entry, "bad_rotate", "CONTRACT_VIOLATION", "slice/mod.jni");

      // 实跑 library/std/slice/mod.jni 的 jenny_test（jrt + C99）
      const sliceModJni = resolve(COMPILER_ROOT, "..", "library", "std", "slice", "mod.jni");
      const prep = prepareCheckedCoreProgram(sliceModJni, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, `std.slice/mod.jni check 报错：\n${formatCheckDiags(prep)}`);
      const c99Res = runC99BlueprintTests(
        {
          files: prep.coreFiles,
          blueprintFiles: prep.blueprintFiles,
          entryBlueprintFiles: prep.entryBlueprintFiles,
          entryFile: sliceModJni,
          targetPtrBytes: 8,
        },
        { auditAlloc: true },
        { cacheDir: sharedCache, outputPath: join(dir, "c99_slice_bp") },
      );
      assert.ok(c99Res.total > 0 && c99Res.failed === 0, `C99 std.slice 蓝图测试失败：${JSON.stringify(c99Res)}`);
      assert.equal(c99Res.run.auditLiveAllocs, 0, `C99 std.slice 蓝图测试活块泄漏`);
    });

    // 9. h05_inv_pub：.jni 标 pub 无契约 + .jn 省略 pub 的方法在 C99/jrt 均织入 struct invariant
    runCase("h05_inv_pub_jni_pub_without_contract_weaves_invariant", (dir) => {
      const jni = join(dir, "h05.jni");
      const jn = join(dir, "h05.jn");
      writeFileSync(
        jni,
        "```jenny_decl\n" +
          `pub struct S {
  pub x: i64,
  invariant self.x > 0
}
impl S {
  pub fn bump(mut self, d: i64) -> i64
}
pub fn h05_inv_ok() -> i64
pub fn h05_inv_bad() -> i64
` +
          "```\n",
      );
      writeFileSync(
        jn,
        `impl S {
  fn apply_delta(mut self, d: i64) -> i64 {
    self.x = self.x + d
    return self.x
  }
  fn bump(mut self, d: i64) -> i64 {
    return self.apply_delta(d)
  }
}
pub fn h05_inv_ok() -> i64 {
  var s: S = S { x: 5 }
  return s.bump(1)
}
pub fn h05_inv_bad() -> i64 {
  var s: S = S { x: 5 }
  return s.bump(-10)
}
`,
      );
      runDualInt(dir, sharedCache, jn, ["h05_inv_ok"], { h05_inv_ok: 6n });
      runDualFault(dir, sharedCache, jn, "h05_inv_bad", "CONTRACT_VIOLATION");
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(`std_bugfix_2_tests：${passed} / ${results.length} 通过${failed > 0 ? `（失败 ${failed}）` : ""}`);
  }
  return { passed, failed, total: results.length, elapsedMs: Date.now() - t0 };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const s = runStdBugfix2Tests(false);
  if (s.failed > 0) process.exit(1);
}
