// ============================================================================
// tests/c99/std_found_2a_tests —— Std-Found-2a 八项根治双端端到端回归矩阵
//
// 覆盖：D415 / D416(+Q1=A) / D417 / D418 / D414+T21+D421 / D440 / D441 / D442
// 既可独立运行：`cd compiler && node tests/c99/std_found_2a_tests.ts`
// 亦导出 `runStdFound2aTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts）。
// 约束：零模块级可变状态（E37 安全）；所有正例含前置 jenny check 零诊断校验与双端对拍。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { Runtime, Unrunnable } from "../../runtime/jrt.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { evalLayout, evalTypeId, type TypeQueryContext } from "../../src/sema/type_id.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

export interface StdFound2aTestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
  readonly sanitizerUsed: boolean;
}

const COMPILER_ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));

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

function unwrapJrtScalar(v: unknown): number | boolean {
  if (typeof v === "bigint" || typeof v === "number" || typeof v === "boolean") {
    return typeof v === "bigint" ? Number(v) : v;
  }
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("ok" in o && o["ok"] === true && "v" in o) return unwrapJrtScalar(o["v"]);
    if ("ok" in o && o["ok"] === true && "value" in o) return unwrapJrtScalar(o["value"]);
    if ("ok" in o && o["ok"] === true && "val" in o) return unwrapJrtScalar(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "val" in o) return unwrapJrtScalar(o["val"]);
    if ("tag" in o && (o["tag"] === "ok" || o["tag"] === "some") && "value" in o) return unwrapJrtScalar(o["value"]);
    if ("v" in o && (typeof o["v"] === "bigint" || typeof o["v"] === "number" || typeof o["v"] === "boolean")) {
      return typeof o["v"] === "bigint" ? Number(o["v"]) : (o["v"] as number | boolean);
    }
  }
  return Number.NaN;
}

function runJrtFn(
  entryFile: string,
  fnName: string,
): { readonly kind: string; readonly value: unknown; readonly detail: string } {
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

function buildAndRunC99Fn(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  opts: {
    readonly sanitize?: readonly string[];
    readonly auditAlloc?: boolean;
    readonly release?: boolean;
  } = {},
) {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(
    prepared.totalErrors,
    0,
    `前置 jenny check 应零错误（${entryFile}），实际错误数=${prepared.totalErrors}：\n${formatCheckDiags(prepared)}`,
  );
  const auditAlloc = opts.auditAlloc ?? true;
  const release = opts.release ?? false;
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
      auditAlloc,
      release,
      lineDirectives: true,
    },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const binPath = join(workDir, `bin_${Math.random().toString(16).slice(2, 10)}${exeExt}`);
  const build = buildC99Binary(gen, {
    outputPath: binPath,
    cacheDir,
    release,
    sanitize: opts.sanitize,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc });
  if (opts.sanitize !== undefined && opts.sanitize.length > 0) {
    assert.ok(
      !run.stderr.includes("ERROR: AddressSanitizer") &&
        !run.stderr.includes("ERROR: LeakSanitizer") &&
        !run.stderr.includes("runtime error:"),
      `消毒器告警（${entryFile}::${fnName}）：\n${run.stderr}`,
    );
  }
  return { prepared, gen, build, run };
}

function assertDualPassInt(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: number,
  sanFlags?: readonly string[],
  opts: { readonly release?: boolean } = {},
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "pass", `jrt 执行失败（${entryFile}::${fnName}）：${jrt.kind} ${jrt.detail}`);
  const jv = unwrapJrtScalar(jrt.value);
  assert.equal(jv, expected, `jrt 返回值不符（${entryFile}::${fnName}）：got=${String(jv)} want=${expected}`);

  const c99 = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, {
    sanitize: sanFlags,
    auditAlloc: true,
    release: opts.release,
  });
  assert.equal(c99.run.exitCode, 0, `C99 退出码非 0（${entryFile}::${fnName}）：${c99.run.exitCode}\nstderr=${c99.run.stderr}`);
  assert.equal(c99.run.stdout.trim(), String(expected), `C99 输出不符（${entryFile}::${fnName}）：got=${c99.run.stdout.trim()} want=${expected}`);
  assert.equal(c99.run.auditLiveAllocs, 0, `C99 活块审计泄漏（${entryFile}::${fnName}）：${String(c99.run.auditLiveAllocs)}\n${c99.run.stderr}`);
}

function assertDualInvariantTrap(
  workDir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  sanFlags?: readonly string[],
): void {
  const jrt = runJrtFn(entryFile, fnName);
  assert.equal(jrt.kind, "fault", `jrt 应触发 invariant 契约故障（${entryFile}::${fnName}），实际：${jrt.kind} ${jrt.detail}`);
  assert.ok(
    jrt.detail.includes("CONTRACT_VIOLATION") || jrt.detail.includes("invariant"),
    `jrt 契约故障信息应含 CONTRACT_VIOLATION/invariant，实际：${jrt.detail}`,
  );
  // 注意：C99 端 invariant trap 直接调用 __jn_contract_fail -> abort/exit，不展开堆栈，不开启 LSan 泄漏误判，仅检验非零退出且输出 invariant
  const c99 = buildAndRunC99Fn(workDir, cacheDir, entryFile, fnName, {
    sanitize: undefined,
    auditAlloc: false,
  });
  assert.notEqual(c99.run.exitCode, 0, `C99 应以非零码终止（${entryFile}::${fnName}），实际 exitCode=0`);
  assert.ok(
    c99.run.stderr.includes("invariant") || c99.run.stdout.includes("invariant"),
    `C99 违约输出应含 invariant，实际 stderr=${c99.run.stderr}`,
  );
  void sanFlags;
}

function extractTestNames(out: string): string[] {
  return out
    .split(/\r?\n/)
    .map((l) => l.match(/^[✓✗]\s+([^：\r\n]+)/)?.[1]?.trim() ?? l.match(/^(?:PASS|FAIL)\s+(.+)$/)?.[1]?.trim() ?? null)
    .filter((x): x is string => x !== null)
    .sort();
}

export function runStdFound2aTests(quiet = false): StdFound2aTestSummary {
  const t0 = Date.now();
  const rootTmp = mkdtempSync(join(tmpdir(), "jenny-std-found-2a-"));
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
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name, ok: false, detail: msg });
    }
  };

  try {
    // -------------------------------------------------------------------------
    // 1. D415：多段模块限定泛型函数调用（std.cmp / 自定义多段包 / std.mem）
    // -------------------------------------------------------------------------
    runCase("D415_std_cmp_min_and_min_by_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d415-cmp-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `import std.cmp

fn cmp_rev(a: i64, b: i64) -> Ordering {
  return b.cmp(a)
}

fn entry() -> i64 {
  val a: i64 = std.cmp.min(10, 20)
  val b: i64 = std.cmp.max(10, 20)
  val c: i64 = std.cmp.min_by(10, 20, cmp_rev)
  val d: i64 = std.cmp.clamp(50, 1, 30)
  return a + b + c + d
}
`,
        "utf8",
      );
      // 10 + 20 + 20 + 30 = 80
      assertDualPassInt(dir, sharedCache, f, "entry", 80, sanFlags);
    });

    runCase("D415_custom_multi_seg_generic_trait_typeset_value_pipe", () => {
      const dir = mkdtempSync(join(rootTmp, "d415-multi-"));
      mkdirSync(join(dir, "foo", "bar"), { recursive: true });
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "foo", "bar", "mod.jni"),
        "```jenny_decl\nmodule demo.foo.bar\n\npub fn id<T>(own x: T) -> T\npub fn pick_min<T: Ord>(own a: T, own b: T) -> T\npub fn dbl<T: Int>(x: T) -> T\n```\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "foo", "bar", "mod.jn"),
        `module demo.foo.bar

pub fn id<T>(own x: T) -> T {
  return own x
}

pub fn pick_min<T: Ord>(own a: T, own b: T) -> T {
  if a <= b {
    return own a
  }
  return own b
}

pub fn dbl<T: Int>(x: T) -> T {
  return x + x
}
`,
        "utf8",
      );
      const entry = join(dir, "demo.jn");
      writeFileSync(
        entry,
        `module demo
import demo.foo.bar

fn entry() -> i64 {
  val a: i64 = demo.foo.bar.id(11)
  val b: i64 = demo.foo.bar.pick_min(9, 4)
  val c: i64 = demo.foo.bar.dbl(7)
  val f: fn(own i64) -> i64 = demo.foo.bar.id
  val d: i64 = 5 |> f()
  val e: i64 = f(6)
  return a + b + c + d + e
}
`,
        "utf8",
      );
      // 11 + 4 + 14 + 5 + 6 = 40
      assertDualPassInt(dir, sharedCache, entry, "entry", 40, sanFlags);
    });

    runCase("D415_std_mem_swap_replace_take_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d415-mem-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `import std.mem

fn entry() -> i64 {
  var a: i64 = 10
  var b: i64 = 25
  std.mem.swap(mut a, mut b)
  val old_a: i64 = std.mem.replace(mut a, 100)
  var opt: i64? = 7
  val t: i64? = std.mem.take(mut opt)
  var got: i64 = 0
  if t is some(v) {
    got = v
  }
  val is_null: i64 = if opt == null { 1 } else { 0 }
  return a + b + old_a + got + is_null
}
`,
        "utf8",
      );
      // a=100, b=10, old_a=25, got=7, is_null=1 -> 143
      assertDualPassInt(dir, sharedCache, f, "entry", 143, sanFlags);
    });

    // -------------------------------------------------------------------------
    // 2. D416 + Q1=A：.jni jenny_test 辅助 struct/fn/impl + 双端默认 entryOnly=true
    // -------------------------------------------------------------------------
    runCase("D416_jni_test_helper_struct_and_entry_only_default", () => {
      const dir = mkdtempSync(join(rootTmp, "d416-helper-"));
      const jniWithHelper = join(dir, "with_helper.jni");
      const jnWithHelper = join(dir, "with_helper.jn");
      writeFileSync(
        jniWithHelper,
        `\`\`\`jenny_decl
import std.cmp

pub fn pick(a: i64, b: i64) -> i64
\`\`\`

\`\`\`jenny_test
struct LocalPair {
  pub x: i64,
  pub y: i64,
}

impl LocalPair {
  pub fn best(self) -> i64 {
    return std.cmp.min(self.x, self.y)
  }
}

fn helper_sum(a: i64, b: i64) -> i64 {
  return pick(a, b) + std.cmp.max(a, b)
}

test "entry_with_helper_struct" {
  val p: LocalPair = LocalPair { x: 9, y: 3 }
  assert(p.best() == 3)
  assert(helper_sum(9, 3) == 12)
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        jnWithHelper,
        `import std.cmp

pub fn pick(a: i64, b: i64) -> i64 {
  return std.cmp.min(a, b)
}
`,
        "utf8",
      );

      // 同构对照组（无辅助 struct）
      const jniNoHelper = join(dir, "no_helper.jni");
      const jnNoHelper = join(dir, "no_helper.jn");
      writeFileSync(
        jniNoHelper,
        `\`\`\`jenny_decl
import std.cmp

pub fn pick(a: i64, b: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "entry_no_helper_struct" {
  assert(pick(9, 3) == 3)
  assert(std.cmp.max(9, 3) == 9)
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        jnNoHelper,
        `import std.cmp

pub fn pick(a: i64, b: i64) -> i64 {
  return std.cmp.min(a, b)
}
`,
        "utf8",
      );

      for (const [label, file, expectedName] of [
        ["with_helper", jnWithHelper, "entry_with_helper_struct"],
        ["no_helper", jnNoHelper, "entry_no_helper_struct"],
      ] as const) {
        const cliJs = runJennyInProcess(["test", file, "--backend=js"]);
        assert.equal(cliJs.status, 0, `${label} jenny test --backend=js 失败：\n${cliJs.stdout}\n${cliJs.stderr}`);
        const cliC99 = runJennyInProcess(["test", file, "--backend=c99"]);
        assert.equal(cliC99.status, 0, `${label} jenny test --backend=c99 失败：\n${cliC99.stdout}\n${cliC99.stderr}`);
        const jsNames = extractTestNames(cliJs.stdout);
        const c99Names = extractTestNames(cliC99.stdout);
        assert.deepEqual(jsNames, [expectedName], `${label} jrt 默认应仅跑入口 1 条测试，实得：${jsNames.join(", ")}`);
        assert.deepEqual(c99Names, [expectedName], `${label} C99 默认应仅跑入口 1 条测试，实得：${c99Names.join(", ")}`);
      }
    });

    runCase("D416_Q1A_entry_only_default_and_opt_out_parity", () => {
      const dir = mkdtempSync(join(rootTmp, "d416-q1a-"));
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "q1a"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "dep.jni"),
        `\`\`\`jenny_decl
module q1a.dep
pub fn dep_val() -> i64
\`\`\`
\`\`\`jenny_test
test "dep_test_only" {
  assert(dep_val() == 7)
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(join(dir, "dep.jn"), "module q1a.dep\npub fn dep_val() -> i64 { return 7 }\n", "utf8");
      writeFileSync(
        join(dir, "q1a.jni"),
        `\`\`\`jenny_decl
module q1a
import q1a.dep
pub fn top_val() -> i64
\`\`\`
\`\`\`jenny_test
test "entry_test_only" {
  assert(top_val() == 8)
}
\`\`\`
`,
        "utf8",
      );
      const entry = join(dir, "q1a.jn");
      writeFileSync(entry, "module q1a\nimport q1a.dep\npub fn top_val() -> i64 { return dep.dep_val() + 1 }\n", "utf8");

      const prep = prepareCheckedCoreProgram(entry, { targetPtrBytes: 8 });
      assert.equal(prep.totalErrors, 0, formatCheckDiags(prep));

      // 默认（entryOnly=true）双端仅收集入口 1 条
      const c99Default = runC99BlueprintTests(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: entry, targetPtrBytes: 8 },
        { auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
      );
      assert.equal(c99Default.total, 1, `C99 默认应仅收集 1 条，实得 ${c99Default.total}`);
      assert.equal(c99Default.failed, 0);

      // 显式 entryOnly=false 收集全依赖 2 条
      const c99All = runC99BlueprintTests(
        { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: entry, targetPtrBytes: 8 },
        { entryOnly: false, auditAlloc: true },
        { cacheDir: sharedCache, sanitize: sanFlags },
      );
      assert.equal(c99All.total, 2, `C99 entryOnly=false 应收集 2 条，实得 ${c99All.total}`);
      assert.equal(c99All.failed, 0);
    });

    runCase("D416_Q1A_pkg_non_entry_module_entry_only_parity", () => {
      // 返工补充 2（同探针 pkg6_d416_entry_only）：包内根模块与非入口子模块 sub/mod.jni 双端条数严格对齐，
      // 锁住 entryFilePathsOf 与 check_file.ts#entryBlueprintFiles 等价性
      const dir = mkdtempSync(join(rootTmp, "d416-pkg6-"));
      mkdirSync(join(dir, "sub"), { recursive: true });
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo6"\nversion = "0.1.0"\n', "utf8");
      const subJni = join(dir, "sub", "mod.jni");
      writeFileSync(
        subJni,
        `\`\`\`jenny_decl
module demo6.sub

pub fn twice(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
struct SubAux {
  k: i64,
}

test "sub twice" {
  val a: SubAux = SubAux { k: 4 }
  assert(twice(a.k) == 8)
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        join(dir, "sub", "mod.jn"),
        "module demo6.sub\npub fn twice(x: i64) -> i64 {\n  return x * 2\n}\n",
        "utf8",
      );
      const rootJni = join(dir, "demo6.jni");
      writeFileSync(
        rootJni,
        `\`\`\`jenny_decl
module demo6
import std.cmp
import demo6.sub

pub fn top(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
struct Aux {
  k: i64,
}

impl Aux {
  fn dbl(self) -> i64 {
    return self.k * 2
  }
}

test "entry aux struct with std.cmp" {
  val a: Aux = Aux { k: 3 }
  val r: cmp.Reverse<i64> = cmp.Reverse { value: 5 }
  assert(a.dbl() == 6)
  assert(cmp.min(1, 2) == 1)
  assert(std.cmp.max(4, 9) == 9)
  assert(top(sub.twice(2)) == 5)
  assert(r.value == 5)
}

test "entry second" {
  assert(top(1) == 2)
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        join(dir, "demo6.jn"),
        "module demo6\nimport demo6.sub\npub fn top(x: i64) -> i64 {\n  return x + 1\n}\n",
        "utf8",
      );

      // 1. 包内根入口：双端各跑 2 条入口测试（不含 sub 与 std.cmp 测试）
      const rootJs = runJennyInProcess(["test", rootJni, "--backend=js"]);
      assert.equal(rootJs.status, 0, `root jenny test --backend=js 失败：\n${rootJs.stdout}\n${rootJs.stderr}`);
      const rootC99 = runJennyInProcess(["test", rootJni, "--backend=c99"]);
      assert.equal(rootC99.status, 0, `root jenny test --backend=c99 失败：\n${rootC99.stdout}\n${rootC99.stderr}`);
      assert.deepEqual(
        extractTestNames(rootJs.stdout),
        ["entry aux struct with std.cmp", "entry second"],
        `root jrt 应仅跑入口 2 条，实得：${extractTestNames(rootJs.stdout).join(", ")}`,
      );
      assert.deepEqual(
        extractTestNames(rootC99.stdout),
        ["entry aux struct with std.cmp", "entry second"],
        `root C99 应仅跑入口 2 条，实得：${extractTestNames(rootC99.stdout).join(", ")}`,
      );

      // 2. 包内非入口子模块 sub/mod.jni：双端各只跑该模块自己的 1 条测试（不含根模块 demo6 测试）
      const subJs = runJennyInProcess(["test", subJni, "--backend=js"]);
      assert.equal(subJs.status, 0, `sub/mod.jni jenny test --backend=js 失败：\n${subJs.stdout}\n${subJs.stderr}`);
      const subC99 = runJennyInProcess(["test", subJni, "--backend=c99"]);
      assert.equal(subC99.status, 0, `sub/mod.jni jenny test --backend=c99 失败：\n${subC99.stdout}\n${subC99.stderr}`);
      assert.deepEqual(
        extractTestNames(subJs.stdout),
        ["sub twice"],
        `sub/mod.jni jrt 应仅跑本模块 1 条，实得：${extractTestNames(subJs.stdout).join(", ")}`,
      );
      assert.deepEqual(
        extractTestNames(subC99.stdout),
        ["sub twice"],
        `sub/mod.jni C99 应仅跑本模块 1 条，实得：${extractTestNames(subC99.stdout).join(", ")}`,
      );
    });

    // -------------------------------------------------------------------------
    // 3. D417：泛型类型别名作关联函数宿主（单级 / 多级 / 部分特化 / 内建泛型别名）
    // -------------------------------------------------------------------------
    runCase("D417_generic_type_alias_assoc_fn_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d417-alias-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `struct Wrap<T> {
  pub v: T,
}

impl<T: Default> Default for Wrap<T> {
  pub fn default() -> Self {
    return Wrap { v: T.default() }
  }
}

impl<T> Wrap<T> {
  pub fn make(own v: T) -> Self {
    return Wrap { v: own v }
  }
}

struct Pair<A, B> {
  pub first: A,
  pub second: B,
}

impl<A, B> Pair<A, B> {
  pub fn mk(own first: A, own second: B) -> Self {
    return Pair { first: own first, second: own second }
  }
}

pub type MyWrap<T> = Wrap<T>
pub type AliasWrap2<T> = MyWrap<T>
pub type IntPair<T> = Pair<i64, T>
pub type MyVec<T> = Vec<T>

fn entry() -> i64 {
  val w1: MyWrap<i64> = MyWrap.default()
  val w2: AliasWrap2<i64> = AliasWrap2.default()
  val w3: MyWrap<i64> = MyWrap.make(40)
  val p: IntPair<bool> = IntPair.mk(7, true)
  var v: MyVec<i64> = MyVec.new()
  v.push(10)
  v.push(20)
  val bonus: i64 = if p.second { 1 } else { 0 }
  return w1.v + w2.v + w3.v + p.first + bonus + v.len().as<i64>()
}
`,
        "utf8",
      );
      // 0 + 0 + 40 + 7 + 1 + 2 = 50
      assertDualPassInt(dir, sharedCache, f, "entry", 50, sanFlags);
    });

    // -------------------------------------------------------------------------
    // 4. D418：struct invariant 运行时断言编织（jrt + C99）
    // -------------------------------------------------------------------------
    runCase("D418_construct_invariant_H08_typeset_and_block", () => {
      const dir = mkdtempSync(join(rootTmp, "d418-h08-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `struct A {
  pub x: i64,
}

struct B {
  pub y: i64,
}

impl A {
  pub fn ok(self) -> bool {
    return self.x > 0
  }
}

impl B {
  pub fn ok(self) -> bool {
    return self.y > 0
  }
}

struct W<T: A | B> {
  pub v: T,
  invariant self.v.ok()
}

struct Bounded {
  pub lo: i64,
  pub hi: i64,
  invariant {
    self.lo >= 0
    self.lo <= self.hi
  }
}

fn entry_ok() -> i64 {
  val wa: W<A> = W { v: A { x: 5 } }
  val wb: W<B> = W { v: B { y: 9 } }
  val bd: Bounded = Bounded { lo: 2, hi: 10 }
  val h: heap Bounded = new heap Bounded { lo: 1, hi: 4 }
  return wa.v.x + wb.v.y + bd.hi + h.hi
}

fn entry_bad_h08() -> i64 {
  val wa: W<A> = W { v: A { x: -1 } }
  return wa.v.x
}

fn entry_bad_block() -> i64 {
  val bd: Bounded = Bounded { lo: 10, hi: 5 }
  return bd.lo
}

fn entry_bad_heap_construct() -> i64 {
  val h: heap Bounded = new heap Bounded { lo: -2, hi: 5 }
  return h.lo
}
`,
        "utf8",
      );
      // 5 + 9 + 10 + 4 = 28
      assertDualPassInt(dir, sharedCache, f, "entry_ok", 28, sanFlags);
      assertDualInvariantTrap(dir, sharedCache, f, "entry_bad_h08", sanFlags);
      assertDualInvariantTrap(dir, sharedCache, f, "entry_bad_block", sanFlags);
      assertDualInvariantTrap(dir, sharedCache, f, "entry_bad_heap_construct", sanFlags);
      // 验证 jrt new heap 构造违约时无活块泄漏（rt.tmp 先入栈再验不变式）
      const jrtHeapFail = runJrtFn(f, "entry_bad_heap_construct");
      assert.equal(jrtHeapFail.kind, "fault");
      assert.ok(!jrtHeapFail.detail.includes("泄漏"), `jrt new heap 构造违约不得出现泄漏：${jrtHeapFail.detail}`);
    });

    runCase("D418_pub_fn_entry_exit_drop_trait_nested_and_jni_merge", () => {
      const dir = mkdtempSync(join(rootTmp, "d418-pub-"));
      const jni = join(dir, "pos.jni");
      const jn = join(dir, "pos.jn");
      writeFileSync(
        jni,
        `\`\`\`jenny_decl
pub error PosErr { Bad }

pub trait Inspect {
  fn peek(self) -> i64
}

pub struct Pos {
  pub x: i64,
  invariant self.x > 0
}

impl Pos {
  pub fn get(self) -> i64
  pub fn add_good(mut self, d: i64)
    ensures self.x == old(self.x) + d
  pub fn break_mut(mut self)
    ensures self.x == 0
  pub fn break_on_raise(mut self) -> i64!PosErr
    ensures true
  pub fn consume_and_zero(own self) -> i64
  pub fn outer_calls_inner(mut self) -> i64
    ensures true
  fn drop(own self)
}

impl Inspect for Pos {
  fn peek(self) -> i64
}
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        jn,
        `impl Pos {
  fn internal_break(mut self) {
    self.x = -5
  }

  fn internal_fix(mut self) {
    self.x = 7
  }

  pub fn get(self) -> i64 {
    return self.x
  }

  pub fn add_good(mut self, d: i64) {
    self.x = self.x + d
  }

  pub fn break_mut(mut self) {
    self.x = 0
  }

  pub fn break_on_raise(mut self) -> i64!PosErr {
    self.x = -1
    raise PosErr.Bad
  }

  pub fn consume_and_zero(own self) -> i64 {
    return self.x
  }

  pub fn outer_calls_inner(mut self) -> i64 {
    self.add_good(3)
    return self.get()
  }

  fn drop(own self) {
    val _x: i64 = self.x
  }
}

impl Inspect for Pos {
  fn peek(self) -> i64 {
    return self.x
  }
}

fn entry_ok() -> i64 {
  var p: Pos = Pos { x: 4 }
  // 私有方法可暂时破坏再恢复（不编织）
  p.internal_break()
  // trait impl 省略 pub 不编织，可读取临时态
  val raw: i64 = p.peek()
  p.internal_fix()
  // pub fn 互调（outer_calls_inner -> add_good -> get）：7 + 3 = 10
  val nested: i64 = p.outer_calls_inner()
  // own self 入口检查通过，出口不重复检查；drop 跳过
  val consumed: i64 = p.consume_and_zero()
  // raw=-5, nested=10, consumed=10 -> 15
  return raw + nested + consumed
}

fn entry_bad_pub_entry() -> i64 {
  var p: Pos = Pos { x: 4 }
  p.internal_break()
  return p.get()
}

fn entry_bad_pub_mut_exit() -> i64 {
  var p: Pos = Pos { x: 4 }
  p.break_mut()
  return p.x
}

fn entry_bad_pub_mut_raise_exit() -> i64 {
  var p: Pos = Pos { x: 4 }
  val r: i64!PosErr = p.break_on_raise()
  if r is ok(v) {
    return v
  }
  return 0
}
`,
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, jn, "entry_ok", 15, sanFlags);
      assertDualInvariantTrap(dir, sharedCache, jn, "entry_bad_pub_entry", sanFlags);
      assertDualInvariantTrap(dir, sharedCache, jn, "entry_bad_pub_mut_exit", sanFlags);
      assertDualInvariantTrap(dir, sharedCache, jn, "entry_bad_pub_mut_raise_exit", sanFlags);
    });

    runCase("D418_private_method_no_bare_name_blueprint_collision", () => {
      // 返工补充 1（同探针 pkg5_d418_c99_private_method_regression）：
      // 另一模块 .jni 有带契约的同名顶层 `pub fn shift`，入口结构体 Pt2 的私有方法 `shift` 中途破坏不变式、
      // `pub fn dip` 收尾恢复；实例方法只按 `${owner}.${name}` 查蓝图，不得回退裸名误将私有方法判为 pub 织入 invariant
      const dir = mkdtempSync(join(rootTmp, "d418-pkg5-"));
      mkdirSync(join(dir, "lib"), { recursive: true });
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo5"\nversion = "0.1.0"\n', "utf8");
      writeFileSync(
        join(dir, "lib", "mod.jni"),
        `\`\`\`jenny_decl
module demo5.lib

pub fn shift(d: i64) -> i64
  requires d >= -1000
\`\`\`
`,
        "utf8",
      );
      writeFileSync(
        join(dir, "lib", "mod.jn"),
        `module demo5.lib

pub fn shift(d: i64) -> i64 {
  return d + 1
}
`,
        "utf8",
      );
      writeFileSync(
        join(dir, "demo5.jni"),
        `\`\`\`jenny_decl
module demo5

pub struct Pt2 {
  pub x: i64,
  invariant self.x > 0
}

impl Pt2 {
  pub fn dip(mut self) -> i64
    ensures self.x == old(self.x)
}
\`\`\`
`,
        "utf8",
      );
      const entry = join(dir, "demo5.jn");
      writeFileSync(
        entry,
        `module demo5
import demo5.lib

impl Pt2 {
  fn shift(mut self, d: i64) {
    self.x = self.x - d
  }
  pub fn dip(mut self) -> i64 {
    self.shift(100)
    val r: i64 = self.x
    self.shift(-100)
    return r
  }
}

fn main_check() -> i64 {
  var p: Pt2 = Pt2 { x: 5 }
  val r: i64 = p.dip()
  return r * 100 + lib.shift(3)
}
`,
        "utf8",
      );
      // r = 5 - 100 = -95; -95 * 100 + (3 + 1) = -9496
      assertDualPassInt(dir, sharedCache, entry, "main_check", -9496, sanFlags);
    });

    runCase("D418_release_erasure_parity_with_contracts", () => {
      const dir = mkdtempSync(join(rootTmp, "d418-rel-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `struct Pos {
  pub x: i64,
  invariant self.x > 0
}

fn req_pos(x: i64) -> i64
  requires x > 0
{
  return x
}

fn entry_bad_inv() -> i64 {
  val p: Pos = Pos { x: -3 }
  return p.x
}

fn entry_bad_req() -> i64 {
  return req_pos(-3)
}
`,
        "utf8",
      );
      // 核对项 7：invariant 与现有 requires/ensures 共用同一契约口径（双端在 Debug 与 C99 release:true 下行为严格一致，不设两套开关）
      assertDualInvariantTrap(dir, sharedCache, f, "entry_bad_inv", sanFlags);
      const c99InvRel = buildAndRunC99Fn(dir, sharedCache, f, "entry_bad_inv", { auditAlloc: false, release: true });
      const c99ReqRel = buildAndRunC99Fn(dir, sharedCache, f, "entry_bad_req", { auditAlloc: false, release: true });
      assert.equal(c99InvRel.run.exitCode !== 0, c99ReqRel.run.exitCode !== 0, "C99 release 模式下 invariant 与 requires 的契约行为必须一致");
      assert.notEqual(c99InvRel.run.exitCode, 0);
      assert.ok(c99InvRel.run.stderr.includes("invariant"), `C99 release 违约输出应含 invariant：${c99InvRel.run.stderr}`);
    });

    // -------------------------------------------------------------------------
    // 5. D414 + T21 + D421：具体关联投影 sizeof/alignof/typeid + T.Unsigned + 泛型 impl 字典
    // -------------------------------------------------------------------------
    runCase("D414_D421_assoc_proj_queries_64_and_32_bit", () => {
      const dir = mkdtempSync(join(rootTmp, "d414-q-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `trait Tr {
  type Item
}

trait HasUnsigned {
  type Unsigned: UnsignedInt
}

struct Holder {
  a: i64,
  b: i64,
  c: i64,
}

struct Wrap<T> {
  v: T,
}

impl Tr for Holder {
  type Item = u8
}

impl<T> Tr for Wrap<T> {
  type Item = T
}

impl HasUnsigned for i64 {
  type Unsigned = u64
}

impl HasUnsigned for i32 {
  type Unsigned = u32
}

fn entry() -> i64 {
  val s1: usize = sizeof<Holder.Item>()
  val a1: usize = alignof<Holder.Item>()
  val s2: usize = sizeof<Wrap<u16>.Item>()
  val s3: usize = sizeof<i64.Unsigned>()
  val s4: usize = sizeof<isize.Unsigned>()
  val eq1: i64 = if typeid<Holder.Item>() == typeid<u8>() { 1 } else { 0 }
  val eq2: i64 = if typeid<Wrap<u16>.Item>() == typeid<u16>() { 1 } else { 0 }
  val eq3: i64 = if typeid<i64.Unsigned>() == typeid<u64>() { 1 } else { 0 }
  val eq4: i64 = if typeid<isize.Unsigned>() == typeid<u64>() { 1 } else { 0 }
  return (s1 + a1 + s2 + s3 + s4).as<i64>() + eq1 + eq2 + eq3 + eq4
}
`,
        "utf8",
      );
      // 64-bit: s1=1, a1=1, s2=2, s3=8, s4=8 (=20) + 4 = 24
      assertDualPassInt(dir, sharedCache, f, "entry", 24, sanFlags);

      // 32-bit 前端与布局校验：isize.Unsigned 归约为 u32（sizeof=4, typeid==typeid<u32>()）
      const f32 = join(dir, "check32.jn");
      writeFileSync(
        f32,
        `trait HasUnsigned {
  type Unsigned: UnsignedInt
}
impl HasUnsigned for i32 {
  type Unsigned = u32
}
impl HasUnsigned for i64 {
  type Unsigned = u64
}
fn q() -> usize {
  val _id: u64 = typeid<isize.Unsigned>()
  return sizeof<isize.Unsigned>()
}
`,
        "utf8",
      );
      const prep32 = prepareCheckedCoreProgram(f32, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, `32-bit check 失败：\n${formatCheckDiags(prep32)}`);
      const gen32 = generateC99Program(
        {
          files: prep32.coreFiles,
          blueprintFiles: prep32.blueprintFiles,
          entryBlueprintFiles: prep32.entryBlueprintFiles,
          entryFile: f32,
          targetPtrBytes: 4,
        },
        { entryMode: { kind: "fn", fnName: "q" }, auditAlloc: false, release: false, lineDirectives: false },
      );
      assert.ok(
        gen32.cSource.includes("((jn_usize_t)4u)"),
        `32-bit C99 应把 sizeof<isize.Unsigned>() 折叠为 ((jn_usize_t)4u)`,
      );
      // 同步核对中立 evalLayout / evalTypeId 在 32-bit 下与 u32 一致，且 C99 发出的 typeid<isize.Unsigned>() 等于 u32 的 typeid
      const qCtx32: TypeQueryContext = {
        targetPtrBytes: 4,
        structs: new Map(),
        enums: new Map(),
        errors: new Map(),
        resolveType: (t) => t,
      };
      const u32Ty = { kind: "TypeName" as const, path: ["u32"], segArgs: [[]], span: { file: "<t>", startLine: 1, startCol: 1, endLine: 1, endCol: 1 } };
      const u32Layout = evalLayout(u32Ty, qCtx32);
      const u32Tid = evalTypeId(u32Ty, qCtx32);
      assert.equal(u32Layout?.size, 4);
      assert.ok(u32Tid !== null);
      const u32Hex = `0x${u32Tid.id.toString(16).padStart(16, "0")}ULL`;
      assert.ok(
        gen32.cSource.includes(u32Hex),
        `32-bit C99 应把 typeid<isize.Unsigned>() 折叠为 u32 的指纹 ${u32Hex}`,
      );
    });

    runCase("D421_gcd_signed_has_unsigned_64_and_32_bit", () => {
      const dir = mkdtempSync(join(rootTmp, "d421-gcd-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `trait HasUnsigned {
  type Unsigned: UnsignedInt
  fn unsigned_abs(self) -> Self.Unsigned
}

impl HasUnsigned for i8 {
  type Unsigned = u8
  fn unsigned_abs(self) -> u8 {
    val v: i64 = if self < 0 { -self.as<i64>() } else { self.as<i64>() }
    return v.as<u8>()
  }
}

impl HasUnsigned for i32 {
  type Unsigned = u32
  fn unsigned_abs(self) -> u32 {
    val v: i64 = if self < 0 { -self.as<i64>() } else { self.as<i64>() }
    return v.as<u32>()
  }
}

impl HasUnsigned for i64 {
  type Unsigned = u64
  fn unsigned_abs(self) -> u64 {
    return if self < 0 { (-self).as<u64>() } else { self.as<u64>() }
  }
}

fn gcd_u<U: UnsignedInt>(a: U, b: U) -> U {
  var x: U = a
  var y: U = b
  while y != 0 {
    val r: U = x % y
    x = y
    y = r
  }
  return x
}

fn gcd_signed<T: SignedInt + HasUnsigned>(a: T, b: T) -> T.Unsigned {
  return gcd_u(a.unsigned_abs(), b.unsigned_abs())
}

fn entry() -> i64 {
  val a8: i8 = -12
  val b8: i8 = 18
  val a32: i32 = -48
  val b32: i32 = 18
  val a64: i64 = -54
  val b64: i64 = 24
  val asz: isize = -35
  val bsz: isize = 14
  val g8: u8 = gcd_signed(a8, b8)
  val g32: u32 = gcd_signed(a32, b32)
  val g64: u64 = gcd_signed(a64, b64)
  val gsz: usize = gcd_signed(asz, bsz)
  return g8.as<i64>() + g32.as<i64>() + g64.as<i64>() + gsz.as<i64>()
}
`,
        "utf8",
      );
      // gcd(12,18)=6, gcd(48,18)=6, gcd(54,24)=6, gcd(35,14)=7 -> 25
      assertDualPassInt(dir, sharedCache, f, "entry", 25, sanFlags);

      // 32-bit check + C99 codegen 同样应通过（isize -> i32 -> u32）
      const prep32 = prepareCheckedCoreProgram(f, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, `D421 32-bit check 失败：\n${formatCheckDiags(prep32)}`);
      const gen32 = generateC99Program(
        {
          files: prep32.coreFiles,
          blueprintFiles: prep32.blueprintFiles,
          entryBlueprintFiles: prep32.entryBlueprintFiles,
          entryFile: f,
          targetPtrBytes: 4,
        },
        { entryMode: { kind: "fn", fnName: "entry" }, auditAlloc: false, release: false, lineDirectives: false },
      );
      assert.ok(gen32.cSource.length > 0);
    });

    runCase("D421_generic_impl_assoc_dict_deref_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d421-gen-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `trait Score {
  fn tag() -> i64
  fn score(self) -> i64
}

struct Num {
  pub v: i64,
}

impl Score for Num {
  fn tag() -> i64 {
    return 100
  }
  fn score(self) -> i64 {
    return self.v * 2
  }
}

trait Boxed {
  type Inner: Score
  fn get_inner(self) -> Self.Inner
}

struct Wrap<T> {
  pub item: T,
}

impl<T: Score> Boxed for Wrap<T> {
  type Inner = T
  fn get_inner(self) -> T {
    return self.item
  }
}

fn score_of<U: Score>(u: U) -> i64 {
  return U.tag() + u.score()
}

fn eval_boxed<X: Boxed>(x: X) -> i64 {
  val inner: X.Inner = x.get_inner()
  return score_of(inner)
}

fn entry() -> i64 {
  val w: Wrap<Num> = Wrap { item: Num { v: 21 } }
  return eval_boxed(w)
}
`,
        "utf8",
      );
      assertDualPassInt(dir, sharedCache, f, "entry", 142, sanFlags);
      // 核对项 8 / FC-11：jrt rt.dictOfAssoc 找不到关联类型绑定时严格抛 Unrunnable 失败关闭
      const rt = new Runtime();
      const missingDict = rt.dictOfType("NoSuchHost", "<fc11>:1:1", null);
      assert.throws(
        () => rt.dictOfAssoc(missingDict, "MissingAssoc", null, "<fc11>:1:1"),
        (err: unknown) => err instanceof Unrunnable && err.message.includes("MissingAssoc"),
        "dictOfAssoc 缺失绑定时必须抛 Unrunnable 失败关闭",
      );
    });

    // -------------------------------------------------------------------------
    // 6. D440：类型集固定返回原语内建方法（ilog2 / leading_zeros / count_ones 等）
    // -------------------------------------------------------------------------
    runCase("D440_typeset_fixed_ret_scalar_methods_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d440-ilog2-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn metrics_u<T: UnsignedInt>(x: T) -> isize {
  val a: isize = x.leading_zeros()
  val b: isize = x.trailing_zeros()
  val c: isize = x.count_ones()
  val d: isize = x.count_zeros()
  val e: isize = x.leading_ones()
  val f: isize = x.trailing_ones()
  val g: isize = x.leading_zeros() + x.trailing_zeros()
  return a + b + c + d + e + f + g
}

fn ilog2_generic<T: UnsignedInt>(x: T) -> isize {
  return T.BITS.as<isize>() - 1 - x.leading_zeros()
}

fn metrics_i<T: SignedInt>(x: T) -> isize {
  var c: isize = x.count_ones()
  c = c + x.trailing_zeros()
  val neg: isize = -x.leading_zeros()
  return c + (x.leading_zeros() + 1) + (0 - neg)
}

fn entry() -> i64 {
  val x8: u8 = 8
  val x16: u16 = 16
  val x32: u32 = 1
  val x64: u64 = 64
  val xsz: usize = 32
  val y8: i8 = 8
  val ysz: isize = 8
  // u8(8): lz=4, tz=3, c1=1, c0=7, l1=0, t1=0, g=7 -> 22
  val m8: isize = metrics_u(x8)
  // u16(16): lz=11, tz=4, c1=1, c0=15, l1=0, t1=0, g=15 -> 46
  val m16: isize = metrics_u(x16)
  // u32(1): 32 - 1 - 31 = 0
  val r32: isize = ilog2_generic(x32)
  // u64(64): 64 - 1 - 57 = 6
  val r64: isize = ilog2_generic(x64)
  // usize(32): 64 - 1 - 58 = 5
  val rsz: isize = ilog2_generic(xsz)
  // i8(8): c1=1, tz=3, lz=4, -lz=-4 -> 1+3+5+4 = 13
  val mi8: isize = metrics_i(y8)
  // isize(8) on 64-bit: c1=1, tz=3, lz=60 -> 1+3+61+60 = 125
  val misz: isize = metrics_i(ysz)
  return (m8 + m16 + r32 + r64 + rsz + mi8 + misz).as<i64>()
}
`,
        "utf8",
      );
      // 22 + 46 + 0 + 6 + 5 + 13 + 125 = 217
      assertDualPassInt(dir, sharedCache, f, "entry", 217, sanFlags);
    });

    // -------------------------------------------------------------------------
    // 7. D441：C99 泛型体类型集标量关联常量（T.BITS / T.MIN / T.MAX / T.EPSILON）
    // -------------------------------------------------------------------------
    runCase("D441_typeset_scalar_assoc_consts_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d441-bits-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `fn bits_u<T: UnsignedInt>(_x: T) -> u32 {
  return T.BITS
}

fn bits_s<T: SignedInt>(_x: T) -> u32 {
  return T.BITS
}

fn is_min_zero<T: UnsignedInt>() -> i64 {
  return if T.MIN == 0 { 1 } else { 0 }
}

fn max_i8_check<T: SignedInt>(v: T) -> i64 {
  val hi: T = T.MAX
  val lo: T = T.MIN
  return if v <= hi && v >= lo { 1 } else { 0 }
}

fn float_eps_pos<T: Float>() -> i64 {
  return if T.EPSILON > 0.0 { 1 } else { 0 }
}

fn entry() -> i64 {
  val vu8: u8 = 1
  val vu16: u16 = 1
  val vu32: u32 = 1
  val vu64: u64 = 1
  val vusz: usize = 1
  val vi8: i8 = 1
  val vi32: i32 = 1
  val visz: isize = 1
  val z8: i8 = 0
  val z64: i64 = 0
  val b1: u32 = bits_u(vu8) + bits_u(vu16) + bits_u(vu32) + bits_u(vu64) + bits_u(vusz)
  val b2: u32 = bits_s(vi8) + bits_s(vi32) + bits_s(visz)
  val c1: i64 = is_min_zero<u8>() + is_min_zero<u64>()
  val c2: i64 = max_i8_check(z8) + max_i8_check(z64)
  val c3: i64 = float_eps_pos<f32>() + float_eps_pos<f64>()
  return (b1 + b2).as<i64>() + c1 + c2 + c3
}
`,
        "utf8",
      );
      // b1 = 8+16+32+64+64 = 184; b2 = 8+32+64 = 104; c1=2, c2=2, c3=2 -> 294
      assertDualPassInt(dir, sharedCache, f, "entry", 294, sanFlags);

      // 32-bit 检查与 C99 生成
      const prep32 = prepareCheckedCoreProgram(f, { targetPtrBytes: 4 });
      assert.equal(prep32.totalErrors, 0, `D441 32-bit check 失败：\n${formatCheckDiags(prep32)}`);
      const gen32 = generateC99Program(
        {
          files: prep32.coreFiles,
          blueprintFiles: prep32.blueprintFiles,
          entryBlueprintFiles: prep32.entryBlueprintFiles,
          entryFile: f,
          targetPtrBytes: 4,
        },
        { entryMode: { kind: "fn", fnName: "entry" }, auditAlloc: false, release: false, lineDirectives: false },
      );
      assert.ok(gen32.cSource.length > 0);
    });

    // -------------------------------------------------------------------------
    // 8. D442：类型集 T.default() 无需叠写 + Default
    // -------------------------------------------------------------------------
    runCase("D442_typeset_default_without_plus_default_dual", () => {
      const dir = mkdtempSync(join(rootTmp, "d442-def-"));
      const f = join(dir, "main.jn");
      writeFileSync(
        f,
        `struct A {
  pub x: i64,
}

struct B {
  pub y: i64,
}

impl Default for A {
  pub fn default() -> Self {
    return A { x: 11 }
  }
}

impl Default for B {
  pub fn default() -> Self {
    return B { y: 22 }
  }
}

fn z_int<T: Int>() -> T {
  return T.default()
}

fn z_signed<T: SignedInt>() -> T {
  return T.default()
}

fn z_unsigned<T: UnsignedInt>() -> T {
  return T.default()
}

fn z_float<T: Float>() -> T {
  return T.default()
}

fn z_numeric<T: Numeric>() -> T {
  return T.default()
}

fn z_user<T: A | B>() -> T {
  return T.default()
}

fn entry() -> i64 {
  val a: i64 = z_int()
  val b: i8 = z_signed()
  val c: u16 = z_unsigned()
  val d: f64 = z_float()
  val e: f32 = z_numeric()
  val ua: A = z_user()
  val ub: B = z_user()
  val f_ok: i64 = if d == 0.0 && e == 0.0 { 1 } else { 0 }
  return a + b.as<i64>() + c.as<i64>() + ua.x + ub.y + f_ok
}
`,
        "utf8",
      );
      // 0 + 0 + 0 + 11 + 22 + 1 = 34
      assertDualPassInt(dir, sharedCache, f, "entry", 34, sanFlags);
    });
  } finally {
    rmSync(rootTmp, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(
      `std_found_2a_tests：${passed} / ${results.length} 通过${failed > 0 ? `（失败 ${failed}）` : ""}（${elapsedMs}ms${sanFlags !== undefined ? `，san=${sanFlags.join("+")}` : ""}）`,
    );
  }
  return {
    passed,
    failed,
    total: results.length,
    elapsedMs,
    sanitizerUsed: sanFlags !== undefined,
  };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const s = runStdFound2aTests(false);
  if (s.failed > 0) process.exit(1);
}
