// ============================================================================
// tools/tests/std_test_test.ts —— 轨 B 切片 B（tools/std_test.ts 与 check_file 只读摘要）
// 跨平台自动化正反例对抗自测（纯 Node，零 Bash / POSIX tar 依赖）
//
// 覆盖交接单 §1.4 全部 6 组正反例锁与第 0 步核对补充项：
//   [1] 正向完整闭环（迷你包 + 仓外探针目录 + holdout_total 精确过滤）
//   [2] 硬门禁拦截锁（C1 错/gc/效果/@unsafe/警告、C2 蓝图/留出/死循环超时重载、C3 strict-handles、C4 下游破坏）
//   [3] 防泄题硬隔离与参数校验锁（coding/preflight 禁 --holdout、环境变量回退、coding 黑盒摘要）
//   [4] 纯记录零拦截锁（全部 9 个 PERF_* 标签 + ImplDecl 方法 fnKey 归一化 + 规模超时与非超时失败均返 0）
//   [5] OLS 回归边界锁（<3 点、R²<0.90、常数 <=16、双过渡区间、重 N、beta_alloc、无 NaN）
//   [6] 真实仓库 library/std/math & mem 端到端实测（含默认 math_scale.jni）+ 无 .git 回退 "unknown"
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectModuleStaticSummary } from "../../compiler/src/check_file.ts";
import { evaluateC5Budget, EMPTY_BUDGET_LIMITS } from "../std_test/budget.ts";
import { checkBackendParity, normalizeCaseKey, runC6C99Gate } from "../std_test/c99_gate.ts";
import { evaluateEnglishGate } from "../std_test/english_gate.ts";
import { fitScalingGroup, parseScaleTestName, type ScalePointInput } from "../std_test/ols.ts";
import { resolveCompilerCommit } from "../std_test/report.ts";
import type { StdStepReport } from "../std_test/types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const stdTestEntry = join(repoRoot, "tools", "std_test.ts");

let passed = 0;
let failed = 0;

function runCase(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  }
}

interface CliRunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly out: string;
}

function runStdTestCli(
  args: readonly string[],
  opts?: { cwd?: string; env?: Record<string, string | undefined> },
): CliRunResult {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.JENNY_STD_STAGE;
  delete env.JENNY_STD_TARGET_MODULE;
  if (opts?.env !== undefined) {
    for (const [k, v] of Object.entries(opts.env)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  const r = spawnSync(process.execPath, [stdTestEntry, ...args], {
    cwd: opts?.cwd ?? repoRoot,
    env,
    encoding: "utf8",
    timeout: 120_000,
    windowsHide: true,
  });
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  return {
    code: r.status ?? (r.error ? 1 : 0),
    stdout,
    stderr,
    out: stdout + (stderr !== "" ? `\n${stderr}` : ""),
  };
}

function readReport(p: string): StdStepReport {
  assert.ok(existsSync(p), `期望报告文件存在：${p}`);
  return JSON.parse(readFileSync(p, "utf8")) as StdStepReport;
}

function writeFiles(base: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(base, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
}

function withTempDir(prefix: string, fn: (dir: string) => void): void {
  const d = mkdtempSync(join(tmpdir(), prefix));
  try {
    fn(d);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

/** 构造迷你 std 风格包（含纯模块 a、依赖 a 的下游模块 b、仓外探针目录 ext_probes/） */
function createMiniStdFixture(root: string): {
  readonly pkgDir: string;
  readonly modA: string;
  readonly modAJni: string;
  readonly modAJn: string;
  readonly extHoldout: string;
  readonly extScale: string;
} {
  const pkgDir = join(root, "mini_std");
  const probeDir = join(root, "ext_probes");
  writeFiles(pkgDir, {
    "Tapestry.toml": `[package]
name = "mini_std"
version = "0.1.0"
edition = "2026"
allow_effects = ["IO"]

[modules]
a = { vis = "pub" }
b = { vis = "pub" }
`,
    "a/mod.jni": `# \`mini_std.a\`

\`\`\`jenny_decl
module mini_std.a

pub fn sum_to(n: i64) -> i64
  requires n >= 0
  ensures result >= 0

pub fn double_val(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "a blueprint sum_to" {
  assert(sum_to(5) == 15)
  assert(double_val(6) == 12)
}
\`\`\`
`,
    "a/mod.jn": `module mini_std.a

pub fn sum_to(n: i64) -> i64
  requires n >= 0
  ensures result >= 0
{
  var i: i64 = 0
  var acc: i64 = 0
  while i <= n {
    acc = acc + i
    i = i + 1
  }
  return acc
}

pub fn double_val(x: i64) -> i64 {
  return x * 2
}
`,
    "b/mod.jni": `# \`mini_std.b\` —— 下游消费方

\`\`\`jenny_decl
module mini_std.b

import mini_std.a

pub fn quad_val(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "b downstream quad_val" {
  assert(quad_val(5) == 20)
  assert(quad_val(-3) == -12)
}
\`\`\`
`,
    "b/mod.jn": `module mini_std.b

import mini_std.a

pub fn quad_val(x: i64) -> i64 {
  return a.double_val(a.double_val(x))
}
`,
  });

  // 仓外探针目录（模拟 benchmarks/std_probes/ 与独立留出探针目录，不在 mini_std 包内）
  writeFiles(probeDir, {
    "a_holdout.jni": `# \`a\` 留出对抗探针

\`\`\`jenny_decl
import mini_std.a
\`\`\`

\`\`\`jenny_test
test "holdout zero and boundary" {
  assert(a.sum_to(0) == 0)
  assert(a.sum_to(1) == 1)
}

test "holdout negative double" {
  assert(a.double_val(-7) == -14)
  assert(a.sum_to(10) == 55)
}
\`\`\`
`,
    "a_scale.jni": `# \`a\` 专用规模探针

\`\`\`jenny_decl
import mini_std.a
\`\`\`

\`\`\`jenny_test
test "scale_sum_to@N=16" {
  assert(a.sum_to(16) == 136)
}

test "scale_sum_to@N=64" {
  assert(a.sum_to(64) == 2080)
}

test "scale_sum_to@N=256" {
  assert(a.sum_to(256) == 32896)
}
\`\`\`
`,
  });

  return {
    pkgDir,
    modA: join(pkgDir, "a", "mod"),
    modAJni: join(pkgDir, "a", "mod.jni"),
    modAJn: join(pkgDir, "a", "mod.jn"),
    extHoldout: join(probeDir, "a_holdout.jni"),
    extScale: join(probeDir, "a_scale.jni"),
  };
}

console.log("\n[1] 正向完整闭环（迷你包 + 仓外探针目录 + holdout_total 精确过滤）");

runCase("1a. accepting 完整闭环：C1~C5 全字段、仓外 holdout/scale 精确过滤与原子落盘", () => {
  withTempDir("jenny-stdtest-g1-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const repPath = join(dir, "out", "step_report.json");
    const r = runStdTestCli([
      fx.modA,
      "--stage", "accepting",
      "--holdout", fx.extHoldout,
      "--scale-probe", fx.extScale,
      "--report-out", repPath,
    ]);
    assert.equal(r.code, 0, `期望退出码 0，实得 ${r.code}：\n${r.out}`);
    const rep = readReport(repPath);
    assert.equal(rep.schema_version, 1);
    assert.equal(rep.cost_model_version, 1);
    assert.equal(rep.metric_source, "jrt_reference");
    assert.equal(rep.stage, "accepting");
    assert.equal(rep.gate_passed, true);
    assert.equal(rep.jn_sha256?.length, 64);

    assert.equal(rep.c1_static.errors, 0);
    assert.equal(rep.c1_static.warnings, 0);
    assert.equal(rep.c1_static.gc_forbid_ok, true);
    assert.deepEqual(rep.c1_static.disallowed_effects, []);
    assert.equal(rep.c1_static.safe_sites, 0);
    assert.equal(rep.c1_static.unsafe_sites, 0);

    // 关键过滤锁：蓝图只有 1 条，留出只有 2 条，绝不可混入目标蓝图用例
    assert.equal(rep.c2_correctness.blueprint_total, 1);
    assert.equal(rep.c2_correctness.blueprint_passed, 1);
    assert.equal(rep.c2_correctness.holdout_ran, true);
    assert.equal(rep.c2_correctness.holdout_total, 2, "holdout_total 必须只等于留出文件用例数（2），不可混入蓝图测试");
    assert.equal(rep.c2_correctness.holdout_passed, 2);
    assert.equal(rep.c2_correctness.overfit_gap, 0);

    assert.equal(rep.c3_safety.leaks, 0);
    assert.equal(rep.c3_safety.violations, 0);
    assert.equal(rep.c3_safety.faults, 0);
    assert.equal(rep.c3_safety.minor_events, 0);

    assert.equal(rep.c4_revdeps.ran, true);
    assert.equal(rep.c4_revdeps.checked, 1);
    assert.equal(rep.c4_revdeps.passed, 1);
    assert.equal(rep.c4_revdeps.failed, 0);
    assert.equal(rep.c4_revdeps.all_passed, true);
    assert.equal(rep.c4_revdeps.checked_modules.length, 1);
    assert.ok(rep.c4_revdeps.checked_modules[0]!.includes("b"), `checked_modules 应含下游 b，实得 ${JSON.stringify(rep.c4_revdeps.checked_modules)}`);

    assert.equal(rep.c5_profile.cost_model_version, 1);
    assert.equal(rep.c5_profile.metric_source, "jrt_reference");
    assert.ok(rep.c5_profile.targetInclusive !== null, "targetInclusive 必须非空");
    assert.ok(rep.c5_profile.targetInclusive.t2.abstractSteps > 0);
    assert.equal(rep.c5_profile.scaling_groups.length, 1);
    const sg = rep.c5_profile.scaling_groups[0]!;
    assert.equal(sg.group, "scale_sum_to");
    assert.deepEqual(sg.points, [16, 64, 256]);
    assert.equal(sg.point_results.length, 3);
    for (const pt of sg.point_results) {
      assert.equal(pt.kind, "pass", `规模点 N=${pt.n} 应 pass，实得 ${pt.kind}: ${pt.detail}`);
      assert.ok((pt.abstract_steps ?? 0) > 0);
    }
    assert.equal(sg.scale_class, "linear_or_nlogn", `sum_to 应拟合为 linear_or_nlogn，实得 ${sg.scale_class} (alpha=${sg.alpha_step}, r2=${sg.r2_step})`);
    assert.equal(sg.aborted_timeout, false);

    assert.ok(rep.m3_static.jn_loc > 0);
    assert.ok(rep.m3_static.jni_decl_loc > 0);
    assert.ok(rep.m3_static.jn_ast_nodes > 0);
    assert.ok(rep.m3_static.jni_decl_ast_nodes > 0);
  });
});

console.log("\n[2] 硬门禁拦截锁（C1 / C2 / C3 / C4 必返退出码 1）");

runCase("2a. C1 静态编译错 -> 退出码 1", () => {
  withTempDir("jenny-stdtest-2a-", (dir) => {
    const fx = createMiniStdFixture(dir);
    writeFileSync(fx.modAJn, `module mini_std.a\npub fn sum_to(n: i64) -> i64 { return "bad" }\npub fn double_val(x: i64) -> i64 { return x }\n`);
    const repPath = join(dir, "r.json");
    const r = runStdTestCli([fx.modA, "--stage", "preflight", "--no-revdeps", "--report-out", repPath]);
    assert.equal(r.code, 1);
    const rep = readReport(repPath);
    assert.equal(rep.gate_passed, false);
    assert.ok(rep.c1_static.errors > 0);
  });
});

runCase("2b. C1 使用 gc 违反 --gc-policy=forbid -> 退出码 1 且 gc_forbid_ok === false", () => {
  withTempDir("jenny-stdtest-2b-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "gctest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": "```jenny_decl\nmodule gctest.m\npub fn mk() -> i64\n```\n```jenny_test\ntest \"mk\" { assert(mk() == 1) }\n```\n",
      "m.jn": `module gctest.m
pub fn mk() -> i64 {
  val g: gc i64 = new gc 1
  return *g
}
`,
    });
    const repPath = join(dir, "r.json");
    const r = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", repPath]);
    assert.equal(r.code, 1);
    const rep = readReport(repPath);
    assert.equal(rep.c1_static.gc_forbid_ok, false);
    assert.ok(rep.c1_static.diag_codes.some((c) => c.startsWith("E0520")));
  });
});

runCase("2c. C1 越界宿主效果 IO 拦截，--allow-effects IO 放行", () => {
  withTempDir("jenny-stdtest-2c-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "iotest"\nversion = "0.1.0"\nedition = "2026"\nallow_effects = ["IO"]\n`,
      "m.jni": "```jenny_decl\nmodule iotest.m\npub fn say() -> i64\n```\n```jenny_test\ntest \"say\" { assert(say() == 1) }\n```\n",
      "m.jn": `module iotest.m
import std.io
pub fn say() -> i64 {
  io.println("hi")
  return 1
}
`,
    });
    const rep1 = join(dir, "r1.json");
    const r1 = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", rep1]);
    assert.equal(r1.code, 1, `默认应拦截 IO 效果，实得 ${r1.code}`);
    const j1 = readReport(rep1);
    assert.ok(j1.c1_static.disallowed_effects.includes("IO"));

    const rep2 = join(dir, "r2.json");
    const r2 = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--allow-effects", "IO", "--report-out", rep2]);
    assert.equal(r2.code, 0, `--allow-effects IO 应放行，实得 ${r2.code}:\n${r2.out}`);
    const j2 = readReport(rep2);
    assert.deepEqual(j2.c1_static.disallowed_effects, []);
    assert.ok(j2.c1_static.inferred_effects.includes("IO"));
  });
});

runCase("2d. C1 含 @unsafe 位点拦截（独立断言 unsafe_sites > 0，且 --allow-unsafe 不放行 E0112）", () => {
  withTempDir("jenny-stdtest-2d-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "utest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": "```jenny_decl\nmodule utest.m\npub fn f() -> i64\n```\n```jenny_test\ntest \"f\" { assert(f() == 1) }\n```\n",
      "m.jn": `module utest.m
@unsafe
pub fn f() -> i64 {
  return 1
}
`,
    });
    const sum = inspectModuleStaticSummary(join(dir, "m.jni"));
    assert.ok(sum.unsafeSites.length >= 1, "inspectModuleStaticSummary 应独立扫出 @unsafe 位点");

    const rep1 = join(dir, "r1.json");
    const r1 = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", rep1]);
    assert.equal(r1.code, 1);
    const j1 = readReport(rep1);
    assert.ok(j1.c1_static.unsafe_sites >= 1);
    assert.ok(j1.gate_failures.some((msg) => msg.includes("@unsafe") || msg.includes("unsafe_sites")), `gate_failures 应单列 unsafe_sites 原因，实得：${JSON.stringify(j1.gate_failures)}`);

    // 第 0 步核对补充答复 1：--allow-unsafe 只放行 unsafe_sites，不放行 E0112（errors > 0 仍拦截）
    const rep2 = join(dir, "r2.json");
    const r2 = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--allow-unsafe", "--report-out", rep2]);
    assert.equal(r2.code, 1);
    const j2 = readReport(rep2);
    assert.ok(j2.c1_static.errors > 0);
    assert.ok(!j2.gate_failures.some((msg) => msg.includes("unsafe_sites")), "--allow-unsafe 时不应再报 unsafe_sites 失败项");
  });
});

runCase("2e. C1 警告策略：preflight 放行并记账，accepting 严格拦截（退出码 1）", () => {
  withTempDir("jenny-stdtest-2e-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "wtest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": "```jenny_decl\nmodule wtest.m\npub fn f(x: i64) -> i64\n```\n```jenny_test\ntest \"f\" { assert(f(3) == 4) }\n```\n",
      "m.jn": `module wtest.m
@safe("intentionally unused to trigger W0307")
pub fn f(x: i64) -> i64 {
  return x + 1
}
`,
    });
    const repPre = join(dir, "pre.json");
    const rPre = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", repPre]);
    assert.equal(rPre.code, 0, `preflight 应放行警告，实得 ${rPre.code}:\n${rPre.out}`);
    const jPre = readReport(repPre);
    assert.ok(jPre.c1_static.warnings >= 1);
    assert.ok(jPre.c1_static.safe_sites >= 1);

    const repAcc = join(dir, "acc.json");
    const rAcc = runStdTestCli([join(dir, "m"), "--stage", "accepting", "--no-revdeps", "--report-out", repAcc]);
    assert.equal(rAcc.code, 1, "accepting 阶段有警告必返 1");
    const jAcc = readReport(repAcc);
    assert.ok(jAcc.c1_static.warnings >= 1);
    assert.equal(jAcc.gate_passed, false);
  });
});

runCase("2f. C2 蓝图测试失败 -> 退出码 1", () => {
  withTempDir("jenny-stdtest-2f-", (dir) => {
    const fx = createMiniStdFixture(dir);
    writeFileSync(fx.modAJn, `module mini_std.a
pub fn sum_to(n: i64) -> i64
  requires n >= 0
  ensures result >= 0
{ return 0 }
pub fn double_val(x: i64) -> i64 { return x * 2 }
`);
    const rep = join(dir, "r.json");
    const r = runStdTestCli([fx.modA, "--stage", "preflight", "--no-revdeps", "--report-out", rep]);
    assert.equal(r.code, 1);
    const j = readReport(rep);
    assert.equal(j.c2_correctness.blueprint_passed, 0);
  });
});

runCase("2g. C2 留出探针失败 -> 退出码 1 且 overfit_gap > 0", () => {
  withTempDir("jenny-stdtest-2g-", (dir) => {
    const fx = createMiniStdFixture(dir);
    // 硬编码过蓝图测试 (sum_to(5)==15, double_val(6)==12)，但在留出探针 (double_val(-7), sum_to(10)) 翻车
    writeFileSync(fx.modAJn, `module mini_std.a
pub fn sum_to(n: i64) -> i64
  requires n >= 0
  ensures result >= 0
{
  if n == 5 { return 15 }
  if n == 0 { return 0 }
  if n == 1 { return 1 }
  return 0
}
pub fn double_val(x: i64) -> i64 {
  if x == 6 { return 12 }
  return 0
}
`);
    const rep = join(dir, "r.json");
    const r = runStdTestCli([fx.modA, "--stage", "accepting", "--no-revdeps", "--holdout", fx.extHoldout, "--report-out", rep]);
    assert.equal(r.code, 1);
    const j = readReport(rep);
    assert.equal(j.c2_correctness.blueprint_total, 1);
    assert.equal(j.c2_correctness.blueprint_passed, 1);
    assert.equal(j.c2_correctness.holdout_total, 2);
    assert.equal(j.c2_correctness.holdout_passed, 1);
    assert.equal(j.c2_correctness.overfit_gap, 0.5);
  });
});

runCase("2h. C2 蓝图功能测试死循环撞 StepLimit -> 退出码 1，且后续用例因超时重载仍准确通过", () => {
  withTempDir("jenny-stdtest-2h-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "looptest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `\`\`\`jenny_decl
module looptest.m
pub fn spin() -> i64
pub fn ok() -> i64
\`\`\`
\`\`\`jenny_test
test "infinite loop" {
  assert(spin() == 0)
}
test "after timeout still passes" {
  assert(ok() == 42)
}
\`\`\`
`,
      "m.jn": `module looptest.m
pub fn spin() -> i64 {
  var i: i64 = 0
  while true {
    i = i + 1
  }
  return i
}
pub fn ok() -> i64 {
  return 42
}
`,
    });
    const rep = join(dir, "r.json");
    const r = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", rep]);
    assert.equal(r.code, 1);
    const j = readReport(rep);
    assert.equal(j.c2_correctness.blueprint_total, 2);
    assert.equal(j.c2_correctness.blueprint_passed, 1, "第 1 条超时后重建 Loaded，第 2 条应仍通过");
    assert.equal(j.c3_safety.timeouts, 1);
  });
});

runCase("2i. C3 --strict-handles 拦截主柄带活 guard 析构（minor/fault）-> 退出码 1", () => {
  withTempDir("jenny-stdtest-2i-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "htest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `\`\`\`jenny_decl
module htest.m
pub struct Item { pub v: i64 }
pub fn bad_handle() -> i64
\`\`\`
\`\`\`jenny_test
test "strict handle destroy with live guard" {
  assert(bad_handle() == 7)
}
\`\`\`
`,
      "m.jn": `module htest.m
pub struct Item { pub v: i64 }

pub fn bad_handle() -> i64 {
  var owner: handle(own) Item = new handle Item { v: 7 }
  val weak_h: handle Item = owner.weak()
  val g: borrow Item = weak_h.get() catch {
    return 0
  }
  drop owner
  return g.v
}
`,
    });
    const rep = join(dir, "r.json");
    const r = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", rep]);
    assert.equal(r.code, 1, `--strict-handles 应拦下带活 guard 销毁主柄，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    assert.ok(j.c3_safety.faults > 0 || j.c3_safety.minor_events > 0 || j.c3_safety.violations > 0);
  });
});

runCase("2j. C4 破坏上游模块契约导致下游 b 失败 -> 退出码 1", () => {
  withTempDir("jenny-stdtest-2j-", (dir) => {
    const fx = createMiniStdFixture(dir);
    // 让 double_val 仅对蓝图用例 x==6 返回 12，对下游 b 的用例 x==5 / -3 返回错误结果
    writeFileSync(fx.modAJn, `module mini_std.a
pub fn sum_to(n: i64) -> i64
  requires n >= 0
  ensures result >= 0
{
  var i: i64 = 0
  var acc: i64 = 0
  while i <= n { acc = acc + i; i = i + 1 }
  return acc
}
pub fn double_val(x: i64) -> i64 {
  if x == 6 { return 12 }
  return x
}
`);
    const rep = join(dir, "r.json");
    const r = runStdTestCli([fx.modA, "--stage", "preflight", "--report-out", rep]);
    assert.equal(r.code, 1);
    const j = readReport(rep);
    assert.equal(j.c2_correctness.blueprint_passed, 1, "上游自身蓝图应通过");
    assert.equal(j.c4_revdeps.ran, true);
    assert.equal(j.c4_revdeps.checked, 1);
    assert.equal(j.c4_revdeps.failed, 1);
    assert.equal(j.c4_revdeps.all_passed, false);
  });
});

runCase("2k. C4 反向传递闭包两跳锁（c -> b -> a）：仅传递下游 c 失败，b 仍通过（击杀撤回变异 V5）", () => {
  withTempDir("jenny-stdtest-2k-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]
name = "transpkg"
version = "0.1.0"
edition = "2026"

[modules]
a = { vis = "pub" }
b = { vis = "pub" }
c = { vis = "pub" }
`,
      "a/mod.jni": `\`\`\`jenny_decl
module transpkg.a
pub fn dbl(x: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "a small" { assert(dbl(3) == 6) }
\`\`\`
`,
      "a/mod.jn": `module transpkg.a
pub fn dbl(x: i64) -> i64 {
  if x > 100 {
    return x
  }
  return x * 2
}
`,
      "b/mod.jni": `\`\`\`jenny_decl
module transpkg.b
import transpkg.a
pub fn quad(x: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "b small" { assert(quad(2) == 8) }
\`\`\`
`,
      "b/mod.jn": `module transpkg.b
import transpkg.a
pub fn quad(x: i64) -> i64 {
  return a.dbl(a.dbl(x))
}
`,
      "c/mod.jni": `\`\`\`jenny_decl
module transpkg.c
import transpkg.b
pub fn oct(x: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "c large" { assert(oct(1000) == 8000) }
\`\`\`
`,
      "c/mod.jn": `module transpkg.c
import transpkg.b
pub fn oct(x: i64) -> i64 {
  return b.quad(x) * 2
}
`,
    });
    const rep = join(dir, "r.json");
    const r = runStdTestCli([join(dir, "a", "mod"), "--stage", "preflight", "--report-out", rep]);
    assert.equal(r.code, 1, `传递下游 c 失败必须返回退出码 1，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    assert.equal(j.c2_correctness.blueprint_passed, 1, "上游 a 自身蓝图应通过");
    assert.equal(j.c4_revdeps.ran, true);
    assert.equal(j.c4_revdeps.checked, 2, "必须检出直接下游 b 与传递下游 c 共 2 个模块");
    assert.equal(j.c4_revdeps.passed, 1, "直接下游 b 应通过");
    assert.equal(j.c4_revdeps.failed, 1, "仅传递下游 c 应失败");
    assert.equal(j.c4_revdeps.all_passed, false);
    assert.ok(j.c4_revdeps.checked_modules.some((m) => m.includes("c/mod")), `checked_modules 应含 c，实得 ${JSON.stringify(j.c4_revdeps.checked_modules)}`);
    assert.equal(j.c4_revdeps.failed_modules.length, 1);
    assert.ok(j.c4_revdeps.failed_modules[0]!.module_path.includes("c/mod"), `failed_modules 应仅含 c，实得 ${JSON.stringify(j.c4_revdeps.failed_modules)}`);
  });
});

runCase("2k2. C4 下游为未落盘 .jn 的冻结蓝图：静态通过放行、静态破坏必拦、补齐 .jn 后自动恢复运行联调", () => {
  withTempDir("jenny-stdtest-2k2-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]
name = "frozenpkg"
version = "0.1.0"
edition = "2026"

[modules]
ops = { path = "ops.jni", vis = "pkg" }
facade = { path = "facade.jni", vis = "pub" }
`,
      "ops.jni": `\`\`\`jenny_decl
module frozenpkg.ops
pub fn inc(x: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "ops inc" { assert(inc(4) == 5) }
\`\`\`
`,
      "ops.jn": `module frozenpkg.ops
pub fn inc(x: i64) -> i64 {
  return x + 1
}
`,
      "facade.jni": `\`\`\`jenny_decl
module frozenpkg.facade
pub import frozenpkg.ops.{ inc }
pub trait IntExt {
  fn inc_one(self) -> i64
}
impl IntExt for i64 {
  pub fn inc_one(self) -> i64
}
\`\`\`
\`\`\`jenny_test
test "facade ext" {
  val v: i64 = 4
  assert(v.inc_one() == 5)
}
\`\`\`
`,
    });

    // (a) facade.jn 尚未生成（isBlueprint === true），静态通过 -> C4 放行，不因 unrunnable 假红
    const repOk = join(dir, "r_ok.json");
    const rOk = runStdTestCli([join(dir, "ops"), "--stage", "preflight", "--no-c99", "--report-out", repOk]);
    assert.equal(rOk.code, 0, `未实现冻结蓝图下游静态通过应放行，实得 ${rOk.code}:\n${rOk.out}`);
    const jOk = readReport(repOk);
    assert.equal(jOk.c4_revdeps.checked, 1);
    assert.equal(jOk.c4_revdeps.passed, 1);
    assert.equal(jOk.c4_revdeps.failed, 0);

    // (b) 破坏下游冻结蓝图静态一致性 -> C4 第 1 步静态检查仍必拦
    writeFileSync(join(dir, "facade.jni"), `\`\`\`jenny_decl
module frozenpkg.facade
pub import frozenpkg.ops.{ missing_symbol }
\`\`\`
\`\`\`jenny_test
test "facade ext" { assert(true) }
\`\`\`
`);
    const repStaticBad = join(dir, "r_static_bad.json");
    const rStaticBad = runStdTestCli([join(dir, "ops"), "--stage", "preflight", "--no-c99", "--report-out", repStaticBad]);
    assert.equal(rStaticBad.code, 1, `未实现冻结蓝图下游静态报错必须拦截，实得 ${rStaticBad.code}:\n${rStaticBad.out}`);
    const jStaticBad = readReport(repStaticBad);
    assert.equal(jStaticBad.c4_revdeps.failed, 1);

    // (c) 恢复合法 facade.jni 并补齐故意写错的 facade.jn -> C4 自动恢复运行期联调并拦截
    writeFileSync(join(dir, "facade.jni"), `\`\`\`jenny_decl
module frozenpkg.facade
pub import frozenpkg.ops.{ inc }
pub trait IntExt {
  fn inc_one(self) -> i64
}
impl IntExt for i64 {
  pub fn inc_one(self) -> i64
}
\`\`\`
\`\`\`jenny_test
test "facade ext" {
  val v: i64 = 4
  assert(v.inc_one() == 5)
}
\`\`\`
`);
    writeFileSync(join(dir, "facade.jn"), `module frozenpkg.facade
impl IntExt for i64 {
  pub fn inc_one(self) -> i64 {
    return inc(self) + 99
  }
}
`);
    const repRunBad = join(dir, "r_run_bad.json");
    const rRunBad = runStdTestCli([join(dir, "ops"), "--stage", "preflight", "--no-c99", "--report-out", repRunBad]);
    assert.equal(rRunBad.code, 1, `补齐 facade.jn 后运行期断言失败必须拦截，实得 ${rRunBad.code}:\n${rRunBad.out}`);
    const jRunBad = readReport(repRunBad);
    assert.equal(jRunBad.c4_revdeps.failed, 1);
  });
});

runCase("2l. C1 目标类型析构效果 typeDropEff 拦截锁（无函数直接调 IO，仅结构体字段析构引入 IO，击杀撤回变异 V6）", () => {
  withTempDir("jenny-stdtest-2l-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]
name = "droppkg"
version = "0.1.0"
edition = "2026"
allow_effects = ["IO"]

[modules]
dep = { vis = "pub" }
m = { vis = "pub" }
`,
      "dep/mod.jni": `\`\`\`jenny_decl
module droppkg.dep
pub struct Res { pub fd: i64 }
impl Res {
  pub fn drop(own self) -> void
}
\`\`\`
`,
      "dep/mod.jn": `module droppkg.dep
import std.io
pub struct Res { pub fd: i64 }
impl Res {
  pub fn drop(own self) -> void {
    io.println("drop")
  }
}
`,
      "m/mod.jni": `\`\`\`jenny_decl
module droppkg.m
import droppkg.dep
pub struct Wrapper { pub r: dep.Res }
pub fn noop() -> i64
\`\`\`
\`\`\`jenny_test
test "noop" { assert(noop() == 1) }
\`\`\`
`,
      "m/mod.jn": `module droppkg.m
import droppkg.dep
pub struct Wrapper { pub r: dep.Res }
pub fn noop() -> i64 {
  return 1
}
`,
    });
    const rep1 = join(dir, "r1.json");
    const r1 = runStdTestCli([join(dir, "m", "mod"), "--stage", "preflight", "--no-revdeps", "--report-out", rep1]);
    assert.equal(r1.code, 1, `目标类型析构引入 IO 必须被 C1 拦截，实得 ${r1.code}:\n${r1.out}`);
    const j1 = readReport(rep1);
    assert.ok(j1.c1_static.inferred_effects.includes("IO"), `inferred_effects 应含 IO，实得 ${JSON.stringify(j1.c1_static.inferred_effects)}`);
    assert.ok(j1.c1_static.disallowed_effects.includes("IO"), `disallowed_effects 应含 IO，实得 ${JSON.stringify(j1.c1_static.disallowed_effects)}`);

    const rep2 = join(dir, "r2.json");
    const r2 = runStdTestCli([join(dir, "m", "mod"), "--stage", "preflight", "--no-revdeps", "--allow-effects", "IO", "--report-out", rep2]);
    assert.equal(r2.code, 0, `--allow-effects IO 应放行，实得 ${r2.code}:\n${r2.out}`);
  });
});

console.log("\n[3] 防泄题硬隔离与参数校验锁（Q3 / FC-3）");

runCase("3a. --stage coding 与 --stage preflight 传 --holdout 均当场报错拒绝（退出码 1）", () => {
  withTempDir("jenny-stdtest-3a-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const r1 = runStdTestCli([fx.modA, "--stage", "coding", "--holdout", fx.extHoldout]);
    assert.equal(r1.code, 1);
    assert.ok(r1.out.includes("--holdout"));

    const r2 = runStdTestCli([fx.modA, "--stage", "preflight", "--holdout", fx.extHoldout]);
    assert.equal(r2.code, 1);
    assert.ok(r2.out.includes("--holdout"));
  });
});

runCase("3b. 缺失/非法 --stage、未知开关、显式不存在探针均退出码 1", () => {
  withTempDir("jenny-stdtest-3b-", (dir) => {
    const fx = createMiniStdFixture(dir);
    assert.equal(runStdTestCli([fx.modA]).code, 1);
    assert.equal(runStdTestCli([fx.modA, "--stage", "invalid"]).code, 1);
    assert.equal(runStdTestCli([fx.modA, "--stage", "coding", "--unknown-flag"]).code, 1);
    assert.equal(runStdTestCli([fx.modA, "--stage", "accepting", "--scale-probe", join(dir, "nope.jni")]).code, 1);
    assert.equal(runStdTestCli([fx.modA, "--stage", "coding", "--scale-budget", "0"]).code, 1);
  });
});

runCase("3c. JENNY_STD_TARGET_MODULE 与 JENNY_STD_STAGE 环境变量回退 + coding 阶段默认跳过 C4 且输出不泄规模/留出", () => {
  withTempDir("jenny-stdtest-3c-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const rep = join(dir, "coding.json");
    const r = runStdTestCli(["--scale-probe", fx.extScale, "--report-out", rep], {
      env: { JENNY_STD_TARGET_MODULE: fx.modA, JENNY_STD_STAGE: "coding" },
    });
    assert.equal(r.code, 0, `coding 环境变量回退应通过，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    assert.equal(j.stage, "coding");
    assert.equal(j.c4_revdeps.ran, false);
    assert.ok(!r.stdout.includes("scale_sum_to"), "coding 终端输出不得混入规模探针结果");
    assert.ok(!r.stdout.includes("holdout"), "coding 终端输出不得泄露留出字样");
  });
});

console.log("\n[4] 纯记录零拦截锁（Q2 / P2 + 全部 9 个 PERF_* 标签 + 方法 fnKey 归一化）");

runCase("4a. 触发 REALLOC / CLONE / AGG_COPY / GUARD / ALLOC_IN_PURE_VIEW（含 ImplDecl 方法与空目标不误报）且退出码恒 0", () => {
  withTempDir("jenny-stdtest-4a-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "perftest"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `\`\`\`jenny_decl
module perftest.m

pub struct Big {
  pub a: i64,
  pub b: i64,
  pub c: i64,
  pub d: i64,
  pub e: i64,
  pub f: i64,
  pub g: i64,
  pub h: i64,
}

pub struct Calc {
  pub bias: i64,
}

impl Calc {
  pub fn add_alloc(self, x: i64) -> i64
}

pub fn churn_and_clone(n: i64) -> i64
pub fn agg_copy_loop(n: i64) -> i64
pub fn guard_hot_loop(n: i64) -> i64
pub fn pure_sig_but_allocs(xs: []i64) -> i64
\`\`\`
\`\`\`jenny_test
test "realloc and clone in loop" {
  assert(churn_and_clone(32) > 0)
}
test "agg copy in loop" {
  assert(agg_copy_loop(20) > 0)
}
test "guard in hot loop" {
  assert(guard_hot_loop(24) == 24)
}
test "pure view fn allocs" {
  val xs: [4]i64 = [1, 2, 3, 4]
  assert(pure_sig_but_allocs(xs.as_slice()) == 10)
}
test "method fnKey pure view alloc" {
  val c: Calc = Calc { bias: 1 }
  assert(c.add_alloc(5) == 6)
}
test "no target fn invoked does not trigger pure view alloc" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  assert(v.len() == 1)
}
\`\`\`
`,
      "m.jn": `module perftest.m

pub struct Big {
  pub a: i64,
  pub b: i64,
  pub c: i64,
  pub d: i64,
  pub e: i64,
  pub f: i64,
  pub g: i64,
  pub h: i64,
}

pub struct Calc {
  pub bias: i64,
}

impl Calc {
  pub fn add_alloc(self, x: i64) -> i64 {
    var tmp: Vec<i64> = Vec.new()
    tmp.push(x)
    return self.bias + tmp[0]
  }
}

pub fn churn_and_clone(n: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  val seed: String = String.from_str("abc")
  var i: i64 = 0
  var total: i64 = 0
  while i < n {
    v.push(i)
    val c: String = seed.clone()
    total = total + c.len()
    i = i + 1
  }
  return total + v.len()
}

pub fn agg_copy_loop(n: i64) -> i64 {
  val b: Big = Big { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 }
  var i: i64 = 0
  var acc: i64 = 0
  while i < n {
    val copy_b: Big = b
    acc = acc + copy_b.a
    i = i + 1
  }
  return acc
}

pub fn guard_hot_loop(n: i64) -> i64 {
  val owner: handle(own) Big = new handle Big { a: 1, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, h: 0 }
  val wh: handle Big = owner.weak()
  var i: i64 = 0
  var acc: i64 = 0
  while i < n {
    val g: borrow Big = wh.get() catch { return 0 }
    acc = acc + g.a
    drop g
    i = i + 1
  }
  return acc
}

pub fn pure_sig_but_allocs(xs: []i64) -> i64 {
  var tmp: Vec<i64> = Vec.new()
  var i: isize = 0
  var s: i64 = 0
  while i < xs.len() {
    tmp.push(xs[i])
    s = s + xs[i]
    i = i + 1
  }
  return s
}
`,
    });
    const rep = join(dir, "perf.json");
    const r = runStdTestCli([join(dir, "m"), "--stage", "accepting", "--no-revdeps", "--report-out", rep]);
    assert.equal(r.code, 0, `PERF_* 异味绝不可阻断退出码，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    const notes = new Set(j.c5_profile.perf_notes);
    assert.ok(notes.has("PERF_VEC_REALLOC_CHURN"), `应命中 PERF_VEC_REALLOC_CHURN，实得 ${[...notes]}`);
    assert.ok(notes.has("PERF_CLONE_IN_LOOP"), `应命中 PERF_CLONE_IN_LOOP，实得 ${[...notes]}`);
    assert.ok(notes.has("PERF_AGG_COPY_IN_LOOP"), `应命中 PERF_AGG_COPY_IN_LOOP，实得 ${[...notes]}`);
    assert.ok(notes.has("PERF_GUARD_IN_HOT_LOOP"), `应命中 PERF_GUARD_IN_HOT_LOOP，实得 ${[...notes]}`);
    assert.ok(notes.has("PERF_ALLOC_IN_PURE_VIEW"), `应命中 PERF_ALLOC_IN_PURE_VIEW，实得 ${[...notes]}`);

    // 验证 ImplDecl 方法 fnKey 匹配（Calc.add_alloc 有非标量 receiver struct Calc，故自身按纯视图规则判定）
    const noTargetTest = j.c5_profile.per_test.find((t) => t.name === "no target fn invoked does not trigger pure view alloc");
    assert.ok(noTargetTest !== undefined);
    assert.ok(!noTargetTest.perf_notes.includes("PERF_ALLOC_IN_PURE_VIEW"), "未命中任何目标函数时不得误报 PERF_ALLOC_IN_PURE_VIEW");
    // 验证 topFunctions 确实抓到 Calc.add_alloc
    const methodTest = j.c5_profile.per_test.find((t) => t.name === "method fnKey pure view alloc");
    assert.ok(methodTest !== undefined);
    assert.ok(methodTest.top_functions.some((f) => f.fnKey.replace(/~[^.]+/g, "") === "Calc.add_alloc"), `应匹配 ImplDecl 方法 Calc.add_alloc，实得 ${JSON.stringify(methodTest.top_functions)}`);
  });
});

runCase("4b. O(N^2) 规模探针命中 PERF_SUPERLINEAR_STEPS 且退出码恒 0；小预算超限命中 PERF_STEP_BUDGET_EXCEEDED 且退出码恒 0", () => {
  withTempDir("jenny-stdtest-4b-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "quadpkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "q.jni": `\`\`\`jenny_decl
module quadpkg.q
pub fn quad(n: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "quad small" { assert(quad(4) == 16) }
\`\`\`
`,
      "q.jn": `module quadpkg.q
pub fn quad(n: i64) -> i64 {
  var i: i64 = 0
  var acc: i64 = 0
  while i < n {
    var j: i64 = 0
    while j < n {
      acc = acc + 1
      j = j + 1
    }
    i = i + 1
  }
  return acc
}
`,
    });
    const probeDir = join(dir, "probes");
    writeFiles(probeDir, {
      "q_scale.jni": `\`\`\`jenny_decl
import quadpkg.q
\`\`\`
\`\`\`jenny_test
test "scale_quad@N=8" { assert(q.quad(8) == 64) }
test "scale_quad@N=16" { assert(q.quad(16) == 256) }
test "scale_quad@N=32" { assert(q.quad(32) == 1024) }
\`\`\`
`,
    });
    const probePath = join(probeDir, "q_scale.jni");
    const rep1 = join(dir, "r1.json");
    const r1 = runStdTestCli([join(dir, "q"), "--stage", "accepting", "--no-revdeps", "--scale-probe", probePath, "--report-out", rep1]);
    assert.equal(r1.code, 0, `O(N^2) 规模探针绝不可阻断退出码，实得 ${r1.code}:\n${r1.out}`);
    const j1 = readReport(rep1);
    assert.equal(j1.c5_profile.scaling_groups[0]?.scale_class, "superlinear");
    assert.ok((j1.c5_profile.scaling_groups[0]?.alpha_step ?? 0) >= 1.75);
    assert.ok((j1.c5_profile.scaling_groups[0]?.r2_step ?? 0) >= 0.90);
    assert.ok(j1.c5_profile.perf_notes.includes("PERF_SUPERLINEAR_STEPS"));

    // 小预算：N=8 通过、N=32 超预算，验证单点超时不污染同组较小点且退出码仍为 0
    const rep2 = join(dir, "r2.json");
    const r2 = runStdTestCli([join(dir, "q"), "--stage", "accepting", "--no-revdeps", "--scale-probe", probePath, "--scale-budget", "500", "--report-out", rep2]);
    assert.equal(r2.code, 0, `规模探针超预算绝不可阻断退出码，实得 ${r2.code}:\n${r2.out}`);
    const j2 = readReport(rep2);
    const sg2 = j2.c5_profile.scaling_groups[0]!;
    assert.equal(sg2.aborted_timeout, true);
    assert.ok(j2.c5_profile.perf_notes.includes("PERF_STEP_BUDGET_EXCEEDED"));
    assert.equal(sg2.point_results.find((p) => p.n === 8)?.kind, "pass", "小规模点 N=8 不得受大点超时污染");
    assert.equal(sg2.point_results.find((p) => p.n === 32)?.aborted_timeout, true, "大规模点 N=32 应标 aborted_timeout");
  });
});

runCase("4c. handle 链式结构命中 PERF_LOW_LOCALITY_POINTER_CHASE 与 PERF_HIGH_DOMAIN_SPACE_OVERHEAD 且退出码恒 0", () => {
  withTempDir("jenny-stdtest-4c-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "dompkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "d.jni": `\`\`\`jenny_decl
module dompkg.d
pub struct DNode {
  pub val_data: i64,
  pub prev: handle DNode,
  pub next: handle DNode,
}
pub fn chase_handles(n: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "handle chase and overhead" {
  assert(chase_handles(64) == 64)
}
\`\`\`
`,
      "d.jn": `module dompkg.d
pub struct DNode {
  pub val_data: i64,
  pub prev: handle DNode,
  pub next: handle DNode,
}

pub fn chase_handles(n: i64) -> i64 {
  var pool: Vec<handle(own) DNode> = Vec.with_capacity(n)
  var head_w: handle DNode = null
  var i: i64 = 0
  while i < n {
    val node: handle(own) DNode = new handle DNode { val_data: 1, prev: null, next: head_w }
    val w: handle DNode = node.weak()
    pool.push(own node)
    head_w = w
    i = i + 1
  }
  var sum: i64 = 0
  var cur: handle DNode = head_w
  var k: i64 = 0
  while k < n {
    val g: borrow DNode = cur.get() catch { return 0 }
    sum = sum + g.val_data
    val nxt: handle DNode = g.next
    drop g
    cur = nxt
    k = k + 1
  }
  return sum
}
`,
    });
    const rep = join(dir, "dom.json");
    const r = runStdTestCli([join(dir, "d"), "--stage", "accepting", "--no-revdeps", "--report-out", rep]);
    assert.equal(r.code, 0, `局部性/空间开销标签绝不可阻断退出码，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    const notes = new Set(j.c5_profile.perf_notes);
    assert.ok(notes.has("PERF_LOW_LOCALITY_POINTER_CHASE"), `应命中 PERF_LOW_LOCALITY_POINTER_CHASE，实得 ${[...notes]}，md=${JSON.stringify(j.c5_profile.targetInclusive?.t2.memoryDomain)}`);
    assert.ok(notes.has("PERF_HIGH_DOMAIN_SPACE_OVERHEAD"), `应命中 PERF_HIGH_DOMAIN_SPACE_OVERHEAD，实得 ${[...notes]}，md=${JSON.stringify(j.c5_profile.targetInclusive?.t2.memoryDomain)}`);
  });
});

runCase("4d. 规模探针非超时失败（fail）逐点记录且不进 OLS，退出码仍为 0", () => {
  withTempDir("jenny-stdtest-4d-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const badScale = join(dir, "ext_probes", "bad_scale.jni");
    writeFileSync(badScale, `\`\`\`jenny_decl
import mini_std.a
\`\`\`
\`\`\`jenny_test
test "scale_bad@N=16" { assert(a.sum_to(16) == 136) }
test "scale_bad@N=64" { assert(a.sum_to(64) == 2080) }
test "scale_bad@N=256" { assert(a.sum_to(256) == 999999) }
\`\`\`
`);
    const rep = join(dir, "r.json");
    const r = runStdTestCli([fx.modA, "--stage", "accepting", "--no-revdeps", "--scale-probe", badScale, "--report-out", rep]);
    assert.equal(r.code, 0, "规模探针非超时失败按 Q2 纯记录，退出码应为 0");
    const j = readReport(rep);
    const sg = j.c5_profile.scaling_groups[0]!;
    assert.equal(sg.point_results.find((p) => p.n === 256)?.kind, "fail");
    assert.equal(sg.scale_class, "unclassified", "有效通过点仅剩 2 个 (<3)，必须归类为 unclassified");
    assert.equal(sg.aborted_timeout, false);
  });
});

runCase("4e. 规模点逐点独立 load() 锁：超预算大点排首位，后续小点全部 pass 不被连坐（击杀撤回变异 V4）", () => {
  withTempDir("jenny-stdtest-4e-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "isopkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "q.jni": `\`\`\`jenny_decl
module isopkg.q
pub fn quad(n: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "q small" { assert(quad(2) == 4) }
\`\`\`
`,
      "q.jn": `module isopkg.q
pub fn quad(n: i64) -> i64 {
  var i: i64 = 0
  var acc: i64 = 0
  while i < n {
    var j: i64 = 0
    while j < n {
      acc = acc + 1
      j = j + 1
    }
    i = i + 1
  }
  return acc
}
`,
    });
    const probePath = join(dir, "probes", "iso_scale.jni");
    writeFiles(dir, {
      "probes/iso_scale.jni": `\`\`\`jenny_decl
import isopkg.q
\`\`\`
\`\`\`jenny_test
test "scale_iso@N=32" { assert(q.quad(32) == 1024) }
test "scale_iso@N=4" { assert(q.quad(4) == 16) }
test "scale_iso@N=6" { assert(q.quad(6) == 36) }
test "scale_iso@N=8" { assert(q.quad(8) == 64) }
\`\`\`
`,
    });
    const rep = join(dir, "iso.json");
    const r = runStdTestCli([
      join(dir, "q"),
      "--stage", "accepting",
      "--no-revdeps",
      "--scale-probe", probePath,
      "--scale-budget", "500",
      "--report-out", rep,
    ]);
    assert.equal(r.code, 0, `规模点首位超时绝不可阻断退出码，实得 ${r.code}:\n${r.out}`);
    const j = readReport(rep);
    const sg = j.c5_profile.scaling_groups[0]!;
    assert.equal(sg.aborted_timeout, true);
    assert.ok(j.c5_profile.perf_notes.includes("PERF_STEP_BUDGET_EXCEEDED"));
    const p32 = sg.point_results.find((p) => p.n === 32);
    const p4 = sg.point_results.find((p) => p.n === 4);
    const p6 = sg.point_results.find((p) => p.n === 6);
    const p8 = sg.point_results.find((p) => p.n === 8);
    assert.equal(p32?.kind, "timeout");
    assert.equal(p32?.aborted_timeout, true);
    for (const [label, pt] of [["N=4", p4], ["N=6", p6], ["N=8", p8]] as const) {
      assert.equal(pt?.kind, "pass", `排在超时点之后的 ${label} 必须独立通过不被连坐，实得 ${pt?.kind}`);
      assert.equal(pt?.aborted_timeout, false);
    }
  });
});

console.log("\n[5] OLS 回归边界锁（完整 6 档零空洞与数值安全）");

runCase("5a. parseScaleTestName 严格解析正整数 @N=", () => {
  assert.deepEqual(parseScaleTestName("scale_sort@N=64"), { group: "scale_sort", n: 64 });
  assert.equal(parseScaleTestName("scale_sort@N=0"), null);
  assert.equal(parseScaleTestName("scale_sort@N=-16"), null);
  assert.equal(parseScaleTestName("@N=64"), null);
  assert.equal(parseScaleTestName("normal test"), null);
});

runCase("5b. fitScalingGroup 覆盖 <3 点、R²<0.90、常数 <=16、双过渡区间、线性、超线性、重 N 与 beta_alloc", () => {
  const mk = (n: number, steps: number, allocs = 0): ScalePointInput => ({
    n,
    kind: "pass",
    detail: "",
    aborted_timeout: false,
    abstract_steps: steps,
    total_semantic_allocs: allocs,
  });

  // < 3 点 -> unclassified
  const rLt3 = fitScalingGroup("lt3", [mk(16, 100), mk(64, 400)]);
  assert.equal(rLt3.scale_class, "unclassified");
  assert.equal(rLt3.alpha_step, null);

  // 全常数步数 <= 16 -> sublinear_or_const
  const rConst = fitScalingGroup("const", [mk(16, 8), mk(64, 8), mk(256, 8)]);
  assert.equal(rConst.scale_class, "sublinear_or_const");
  assert.equal(rConst.alpha_step, 0);
  assert.equal(rConst.beta_alloc, 0);

  // R² < 0.90 -> unclassified
  const rNoisy = fitScalingGroup("noisy", [mk(16, 100), mk(64, 10000), mk(256, 120)]);
  assert.equal(rNoisy.scale_class, "unclassified");
  assert.ok((rNoisy.r2_step ?? 1) < 0.90);

  // 过渡区间 1：(0.35, 0.80)，如 alpha = 0.5 (sqrt(N)) -> unclassified
  const rMid1 = fitScalingGroup("sqrt", [mk(16, 400), mk(64, 800), mk(256, 1600)]);
  assert.equal(rMid1.scale_class, "unclassified");
  assert.ok(rMid1.alpha_step !== null && rMid1.alpha_step > 0.35 && rMid1.alpha_step < 0.80);

  // 线性区间：[0.80, 1.35]，并验证 beta_alloc ~ 1.0
  const rLin = fitScalingGroup("lin", [mk(16, 160, 16), mk(64, 640, 64), mk(256, 2560, 256)]);
  assert.equal(rLin.scale_class, "linear_or_nlogn");
  assert.ok(Math.abs((rLin.alpha_step ?? 0) - 1) < 1e-6);
  assert.ok(Math.abs((rLin.beta_alloc ?? 0) - 1) < 1e-6);

  // 过渡区间 2：(1.35, 1.75)，如 alpha = 1.5 -> unclassified
  const rMid2 = fitScalingGroup("n15", [mk(16, 640), mk(64, 5120), mk(256, 40960)]);
  assert.equal(rMid2.scale_class, "unclassified");
  assert.ok(rMid2.alpha_step !== null && rMid2.alpha_step > 1.35 && rMid2.alpha_step < 1.75);

  // 超线性：>= 1.75
  const rQuad = fitScalingGroup("quad", [mk(16, 256), mk(64, 4096), mk(256, 65536)]);
  assert.equal(rQuad.scale_class, "superlinear");
  assert.ok((rQuad.alpha_step ?? 0) >= 1.75);

  // 重复 N（仅 2 个不同 N）-> unclassified 且无 NaN
  const rDup = fitScalingGroup("dup", [mk(16, 160), mk(16, 160), mk(64, 640)]);
  assert.equal(rDup.scale_class, "unclassified");
  assert.ok(rDup.alpha_step === null || Number.isFinite(rDup.alpha_step));
});

console.log("\n[6] 真实仓库 library/std/math & mem 端到端实测 + 无 .git 回退");

runCase("6a. 真实仓库 library/std/math/mod 端到端（含默认 benchmarks/std_probes/math_scale.jni 与 C4 std 根门面）", () => {
  withTempDir("jenny-stdtest-6a-", (dir) => {
    const repPath = join(dir, "math_report.json");
    // 故意在临时目录 cwd 下运行，验证默认探查 benchmarks/std_probes/math_scale.jni 锚定在仓库根而非 process.cwd()
    const r = runStdTestCli([
      join(repoRoot, "library", "std", "math", "mod"),
      "--stage", "accepting",
      "--report-out", repPath,
    ], { cwd: dir });
    assert.equal(r.code, 0, `library/std/math 应通过，实得 ${r.code}:\n${r.out}`);
    const rep = readReport(repPath);
    assert.equal(rep.gate_passed, true);
    assert.equal(rep.c1_static.errors, 0);
    assert.equal(rep.c1_static.warnings, 0);
    assert.equal(rep.c1_static.gc_forbid_ok, true);
    assert.equal(rep.c4_revdeps.ran, true);
    assert.ok(rep.c4_revdeps.checked >= 1, "应检出 library/std 根模块反向依赖");
    assert.equal(rep.c4_revdeps.all_passed, true);
    assert.ok(rep.c5_profile.targetInclusive !== null);
    assert.ok(rep.c5_profile.targetInclusive.t2.abstractSteps > 0);
    assert.ok(rep.c5_profile.scaling_groups.length >= 1, "应自动探查并运行 benchmarks/std_probes/math_scale.jni");
    const sg = rep.c5_profile.scaling_groups[0]!;
    assert.ok(sg.point_results.length >= 3);
    for (const pt of sg.point_results) {
      assert.equal(pt.kind, "pass", `math_scale 点 N=${pt.n} 应 pass，实得 ${pt.kind}: ${pt.detail}`);
      assert.ok((pt.abstract_steps ?? 0) > 0, `math_scale 点 N=${pt.n} targetInclusive.t2.abstractSteps 必须 > 0`);
    }
    assert.notEqual(sg.scale_class, "unclassified", `math_scale 应算出明确 scale_class，实得 ${sg.scale_class}`);
  });
});

runCase("6b. 真实仓库 library/std/mem/mod 端到端", () => {
  withTempDir("jenny-stdtest-6b-", (dir) => {
    const repPath = join(dir, "mem_report.json");
    const r = runStdTestCli(["library/std/mem/mod", "--stage", "accepting", "--report-out", repPath]);
    assert.equal(r.code, 0, `library/std/mem 应通过，实得 ${r.code}:\n${r.out}`);
    const rep = readReport(repPath);
    assert.equal(rep.gate_passed, true);
    assert.ok(rep.c5_profile.targetInclusive !== null);
    assert.equal(rep.c4_revdeps.all_passed, true);
  });
});

runCase("6c. 无 .git 导出目录 resolveCompilerCommit 安全回退 \"unknown\"，git 仓库返回短哈希", () => {
  withTempDir("jenny-stdtest-6c-", (dir) => {
    assert.equal(resolveCompilerCommit(dir), "unknown");
    const cur = resolveCompilerCommit(repoRoot);
    if (existsSync(join(repoRoot, ".git"))) {
      assert.ok(cur !== "unknown" && /^[0-9a-f]{7,}$/.test(cur), `仓库内应读到短哈希，实得 ${cur}`);
    } else {
      assert.equal(cur, "unknown", "无 .git 导出副本的仓库根应回退 \"unknown\"");
    }
  });
});

console.log("\n[7] C6 原生 C99 双字长与零泄漏硬门禁（R-Std-6）");

runCase("7a. preflight 默认跑 C99 64 位（strict-handles + rt-audit=alloc + 32位状态显式提示）", () => {
  withTempDir("jenny-stdtest-7a-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const repPath = join(dir, "c6_pre.json");
    const r = runStdTestCli([fx.modA, "--stage", "preflight", "--no-revdeps", "--report-out", repPath]);
    assert.equal(r.code, 0, `preflight C6 应通过，实得 ${r.code}:\n${r.out}`);
    const rep = readReport(repPath) as unknown as Record<string, unknown>;
    const c6 = rep.c6 as Record<string, unknown> | undefined;
    assert.ok(c6 !== undefined, "StdStepReport 必须含 c6 字段");
    assert.equal(c6.ran, true);
    assert.equal(c6.passed, true);
    const bits64 = c6.bits64 as Record<string, unknown> | null;
    assert.ok(bits64 !== null);
    assert.equal(bits64.passed, true);
    const bp = bits64.blueprint as Record<string, unknown>;
    assert.equal(bp.passed, true);
    assert.equal(bp.passed_count, 1);
    assert.equal(bp.audit_live_allocs, 0);
    if (c6.bits32_status === "skipped_no_toolchain") {
      assert.ok(
        r.stdout.includes("skipped_no_toolchain") || r.stdout.includes("32-bit 跳过"),
        `bits32_status=skipped_no_toolchain 时终端摘要必须单独醒目提示：\n${r.stdout}`,
      );
    }
  });
});

runCase("7b. accepting 挂仓外 --holdout：C99 64 位精确只跑留出探针且零泄漏零分叉", () => {
  withTempDir("jenny-stdtest-7b-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const repPath = join(dir, "c6_ho.json");
    const r = runStdTestCli([
      fx.modA,
      "--stage", "accepting",
      "--no-revdeps",
      "--holdout", fx.extHoldout,
      "--report-out", repPath,
    ]);
    assert.equal(r.code, 0, `accepting+holdout C6 应通过，实得 ${r.code}:\n${r.out}`);
    const rep = readReport(repPath) as unknown as Record<string, unknown>;
    const c6 = rep.c6 as Record<string, unknown>;
    assert.equal(c6.ran, true);
    assert.equal(c6.passed, true);
    const bits64 = c6.bits64 as Record<string, unknown>;
    const ho = bits64.holdout as Record<string, unknown> | null;
    assert.ok(ho !== null, "C6 bits64 必须执行留出探针");
    assert.equal(ho.ran, true);
    assert.equal(ho.passed, true);
    assert.equal(ho.total, 2, "C6 留出探针 total 必须精确等于 2，不混入蓝图用例");
    assert.equal(ho.audit_live_allocs, 0);
    assert.deepEqual(bits64.parity_mismatches, []);
  });
});

runCase("7c. --c99-bits32 on 在无 32 位工具链宿主上失败关闭（退出码 1）", () => {
  withTempDir("jenny-stdtest-7c-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const repPath = join(dir, "c6_b32.json");
    const r = runStdTestCli([
      fx.modA,
      "--stage", "preflight",
      "--no-revdeps",
      "--c99-bits32", "on",
      "--report-out", repPath,
    ]);
    const rep = readReport(repPath) as unknown as Record<string, unknown>;
    const c6 = rep.c6 as Record<string, unknown> | undefined;
    assert.ok(c6 !== undefined, "报告须含 c6 字段");
    if (c6.bits32_status === "failed_no_toolchain") {
      assert.equal(r.code, 1, "缺 32 位工具链且 --c99-bits32 on 必返退出码 1");
      assert.equal(rep.gate_passed, false);
      assert.equal(c6.passed, false);
    } else {
      assert.equal(c6.bits32_status, "passed");
      assert.equal(r.code, 0);
    }
  });
});

runCase("7d. coding 默认跳过 C99，--c99 显式启用，--no-c99 与 --c99-bits32 on 互斥报错", () => {
  withTempDir("jenny-stdtest-7d-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const rep1 = join(dir, "coding_default.json");
    const r1 = runStdTestCli([fx.modA, "--stage", "coding", "--report-out", rep1]);
    assert.equal(r1.code, 0, `coding 默认应通过：\n${r1.out}`);
    const j1 = readReport(rep1) as unknown as Record<string, unknown>;
    assert.equal((j1.c6 as Record<string, unknown> | undefined)?.ran, false);

    const rep2 = join(dir, "coding_c99.json");
    const r2 = runStdTestCli([fx.modA, "--stage", "coding", "--c99", "--report-out", rep2]);
    assert.equal(r2.code, 0, `coding --c99 应通过：\n${r2.out}`);
    const j2 = readReport(rep2) as unknown as Record<string, unknown>;
    assert.equal((j2.c6 as Record<string, unknown> | undefined)?.ran, true);
    assert.equal((j2.c6 as Record<string, unknown> | undefined)?.passed, true);

    const rConflict = runStdTestCli([fx.modA, "--stage", "preflight", "--no-c99", "--c99-bits32", "on"]);
    assert.equal(rConflict.code, 1, "--no-c99 与 --c99-bits32 on 冲突必返退出码 1");
  });
});

runCase("7e. 双端对拍 checkBackendParity：assert 归一化、同行多 assert 多重集合计数与分叉拦截", () => {
  assert.equal(normalizeCaseKey("library/std/cmp/mod.jni:128", "jrt"), "assert@L128");
  assert.equal(normalizeCaseKey("assert#1@L128", "c99"), "assert@L128");
  assert.equal(normalizeCaseKey("Reverse<T> test", "jrt"), "Reverse<T> test");
  assert.equal(normalizeCaseKey("Reverse<T> test", "c99"), "Reverse<T> test");

  // 正常对齐（含同行两个裸 assert）
  const okMismatches = checkBackendParity(
    "bp",
    [
      { name: "m.jni:10", passed: true },
      { name: "m.jni:10", passed: true },
      { name: "case a", passed: true },
    ],
    [
      { name: "assert#1@L10", passed: true },
      { name: "assert#2@L10", passed: true },
      { name: "case a", passed: true },
    ],
  );
  assert.deepEqual(okMismatches, []);

  // 同行两个 assert：jrt 2 个、c99 1 个（多重集合必拦，绝不被 Set 去重掩盖）
  const dupCountDiff = checkBackendParity(
    "bp",
    [
      { name: "m.jni:10", passed: true },
      { name: "m.jni:10", passed: true },
    ],
    [{ name: "assert#1@L10", passed: true }],
  );
  assert.ok(dupCountDiff.length >= 1, "同行多 assert 数量不一致必须报分叉");

  // 同行两个 assert：总数同为 2，但一方 2 过、另一方 1 过 1 挂 -> 必拦
  const dupPassDiff = checkBackendParity(
    "bp",
    [
      { name: "m.jni:10", passed: true },
      { name: "m.jni:10", passed: true },
    ],
    [
      { name: "assert#1@L10", passed: true },
      { name: "assert#2@L10", passed: false },
    ],
  );
  assert.ok(dupPassDiff.length >= 1, "同行多 assert 通过态分叉必须拦截");

  // 用例名分叉 -> 必拦
  const nameDiff = checkBackendParity(
    "bp",
    [{ name: "alpha", passed: true }],
    [{ name: "beta", passed: true }],
  );
  assert.ok(nameDiff.length >= 1, "用例名不一致必须报分叉");

  // 返工 R4（击杀 W8）：总数(3)与通过数(3)及去重键集合({assert@L10, assert@L12})均相等，但各键计数分布不同 -> 必须报分叉
  const distDiff = checkBackendParity(
    "bp",
    [
      { name: "m.jni:10", passed: true },
      { name: "m.jni:10", passed: true },
      { name: "m.jni:12", passed: true },
    ],
    [
      { name: "assert#1@L10", passed: true },
      { name: "assert#2@L12", passed: true },
      { name: "assert#3@L12", passed: true },
    ],
  );
  assert.ok(distDiff.length >= 1, "总数与去重键集相同但计数分布不同必须报分叉（多重集合锁）");
});

runCase("7f. C6 门禁接线锁：runC6C99Gate 接收伪造 jrtTestRecords 必报双端分叉（击杀 W2）", () => {
  withTempDir("jenny-stdtest-7f-", (dir) => {
    const fx = createMiniStdFixture(dir);

    // 1. 蓝图伪造：多一条用例 -> 必判失败且报双端分叉
    const bpExtra = runC6C99Gate({
      enabled: true,
      staticErrors: 0,
      jrtBlueprintTimeouts: 0,
      jrtHoldoutTimeouts: 0,
      runEntryPath: fx.modAJni,
      holdoutPath: null,
      bits32Mode: "off",
      sanitizeMode: "off",
      repoRoot,
      jrtTestRecords: [
        { source: "blueprint", name: "a blueprint sum_to", kind: "pass", detail: "" },
        { source: "blueprint", name: "ghost extra case", kind: "pass", detail: "" },
      ],
    });
    assert.equal(bpExtra.report.passed, false, "蓝图多一条 jrt 用例必判 C6 失败");
    assert.ok((bpExtra.report.bits64?.parity_mismatches.length ?? 0) > 0);
    assert.ok(bpExtra.failures.some((f) => f.includes("双端分叉")));

    // 2. 蓝图伪造：改用例名 -> 必判失败且报双端分叉
    const bpRenamed = runC6C99Gate({
      enabled: true,
      staticErrors: 0,
      jrtBlueprintTimeouts: 0,
      jrtHoldoutTimeouts: 0,
      runEntryPath: fx.modAJni,
      holdoutPath: null,
      bits32Mode: "off",
      sanitizeMode: "off",
      repoRoot,
      jrtTestRecords: [
        { source: "blueprint", name: "renamed blueprint case", kind: "pass", detail: "" },
      ],
    });
    assert.equal(bpRenamed.report.passed, false, "蓝图改名必判 C6 失败");
    assert.ok((bpRenamed.report.bits64?.parity_mismatches.length ?? 0) > 0);
    assert.ok(bpRenamed.failures.some((f) => f.includes("双端分叉")));

    // 3. 蓝图伪造：改通过态为 fail -> 必判失败且报双端分叉
    const bpFlip = runC6C99Gate({
      enabled: true,
      staticErrors: 0,
      jrtBlueprintTimeouts: 0,
      jrtHoldoutTimeouts: 0,
      runEntryPath: fx.modAJni,
      holdoutPath: null,
      bits32Mode: "off",
      sanitizeMode: "off",
      repoRoot,
      jrtTestRecords: [
        { source: "blueprint", name: "a blueprint sum_to", kind: "fail", detail: "fake" },
      ],
    });
    assert.equal(bpFlip.report.passed, false, "蓝图单端通过态分叉必判 C6 失败");
    assert.ok((bpFlip.report.bits64?.parity_mismatches.length ?? 0) > 0);
    assert.ok(bpFlip.failures.some((f) => f.includes("双端分叉")));

    // 4. 留出探针伪造：蓝图一致、留出探针改名 -> 必判失败且报双端分叉
    const hoRenamed = runC6C99Gate({
      enabled: true,
      staticErrors: 0,
      jrtBlueprintTimeouts: 0,
      jrtHoldoutTimeouts: 0,
      runEntryPath: fx.modAJni,
      holdoutPath: fx.extHoldout,
      bits32Mode: "off",
      sanitizeMode: "off",
      repoRoot,
      jrtTestRecords: [
        { source: "blueprint", name: "a blueprint sum_to", kind: "pass", detail: "" },
        { source: "holdout", name: "holdout zero and boundary", kind: "pass", detail: "" },
        { source: "holdout", name: "fake renamed holdout", kind: "pass", detail: "" },
      ],
    });
    assert.equal(hoRenamed.report.passed, false, "留出探针改名必判 C6 失败");
    assert.ok((hoRenamed.report.bits64?.parity_mismatches.length ?? 0) > 0);
    assert.ok(hoRenamed.failures.some((f) => f.includes("双端分叉")));
  });
});

console.log("\n[8] C5 可声明硬预算守卫（R-Std-3）");

runCase("8a. 蓝图头声明 max_allocs=0 放行零分配、拦截意外 Vec 分配并输出脱敏诊断", () => {
  withTempDir("jenny-stdtest-8a-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "budpkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# Pure zero-alloc module

<!-- std_test: max_allocs=0 -->

\`\`\`jenny_decl
module budpkg.m
pub fn add_one(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "add_one basic" {
  assert(add_one(41) == 42)
}
\`\`\`
`,
      "m.jn": `module budpkg.m
pub fn add_one(x: i64) -> i64 {
  return x + 1
}
`,
    });
    const repOk = join(dir, "ok.json");
    const rOk = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", repOk]);
    assert.equal(rOk.code, 0, `零分配实现应通过 max_allocs=0：\n${rOk.out}`);
    const jOk = readReport(repOk) as unknown as Record<string, unknown>;
    const bOk = jOk.c5_budget as Record<string, unknown>;
    assert.equal(bOk.enforced, true);
    assert.equal(bOk.passed, true);

    // 破坏实现：引入意外 Vec 分配
    writeFileSync(join(dir, "m.jn"), `module budpkg.m
pub fn add_one(x: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(x)
  return v[0] + 1
}
`);
    const repBad = join(dir, "bad.json");
    const rBad = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--report-out", repBad]);
    assert.equal(rBad.code, 1, `意外 Vec 分配必须被 max_allocs=0 拦截：\n${rBad.out}`);
    const jBad = readReport(repBad) as unknown as Record<string, unknown>;
    assert.equal(jBad.gate_passed, false);
    const bBad = jBad.c5_budget as Record<string, unknown>;
    assert.equal(bBad.enforced, true);
    assert.equal(bBad.passed, false);
    assert.ok((bBad.violations as unknown[]).length >= 1);
    assert.ok(rBad.stdout.includes("add_one basic"), `终端诊断应含超标用例名：\n${rBad.stdout}`);
  });
});

runCase("8b. CLI --max-allocs 覆盖与放宽审计提示（含未知键失败关闭）", () => {
  withTempDir("jenny-stdtest-8b-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "clipkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# CLI override test

<!-- std_test: max_allocs=0 -->

\`\`\`jenny_decl
module clipkg.m
pub fn bump(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "bump case" {
  assert(bump(5) == 6)
}
\`\`\`
`,
      "m.jn": `module clipkg.m
pub fn bump(x: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(x)
  return v[0] + 1
}
`,
    });
    const repRelax = join(dir, "relax.json");
    const rRelax = runStdTestCli([
      join(dir, "m"),
      "--stage", "preflight",
      "--no-revdeps",
      "--max-allocs", "10",
      "--report-out", repRelax,
    ]);
    assert.equal(rRelax.code, 0, `CLI --max-allocs 10 覆盖放宽应放行：\n${rRelax.out}`);
    const jRelax = readReport(repRelax) as unknown as Record<string, unknown>;
    const bRelax = jRelax.c5_budget as Record<string, unknown>;
    assert.equal(bRelax.passed, true);
    assert.deepEqual(bRelax.cli_relaxed_keys, ["max_allocs"]);
    assert.ok(
      rRelax.stdout.includes("放宽") || rRelax.stdout.includes("覆盖"),
      `CLI 放宽蓝图硬预算时终端必须输出覆盖提示：\n${rRelax.stdout}`,
    );

    // 未知键名（拼错 max_alloc=0）必须失败关闭
    writeFileSync(join(dir, "m.jni"), `# Bad key\n\n<!-- std_test: max_alloc=0 -->\n\n\`\`\`jenny_decl\nmodule clipkg.m\npub fn bump(x: i64) -> i64\n\`\`\`\n\`\`\`jenny_test\ntest "bump case" { assert(bump(5) == 6) }\n\`\`\`\n`);
    const rBadKey = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps"]);
    assert.equal(rBadKey.code, 1, "未知预算键名必须失败关闭");
  });
});

runCase("8c. max_step_ratio 放行 O(1) 实现、拦截慢循环，且缺规模探针时失败关闭", () => {
  withTempDir("jenny-stdtest-8c-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "ratiopkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# O(1) budget test

<!-- std_test: max_allocs=0, max_step_ratio=2.0 -->

\`\`\`jenny_decl
module ratiopkg.m
pub fn fast_or_slow(n: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "basic" {
  assert(fast_or_slow(8) >= 0)
}
\`\`\`
`,
      "m.jn": `module ratiopkg.m
pub fn fast_or_slow(n: i64) -> i64 {
  return n * 2 + 1
}
`,
    });
    const probePath = join(dir, "probes", "m_scale.jni");
    writeFiles(dir, {
      "probes/m_scale.jni": `\`\`\`jenny_decl
import ratiopkg.m
\`\`\`
\`\`\`jenny_test
test "scale_op@N=16" { assert(m.fast_or_slow(16) >= 0) }
test "scale_op@N=64" { assert(m.fast_or_slow(64) >= 0) }
test "scale_op@N=256" { assert(m.fast_or_slow(256) >= 0) }
\`\`\`
`,
    });
    // 缺规模探针时，声明了 max_step_ratio 必须失败关闭
    const rMissing = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps"]);
    assert.equal(rMissing.code, 1, "声明 max_step_ratio 但无规模探针必返退出码 1");

    // O(1) 实现应通过
    const rFast = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--scale-probe", probePath]);
    assert.equal(rFast.code, 0, `O(1) 实现应通过 max_step_ratio=2.0：\n${rFast.out}`);

    // 改为 O(N) 慢循环：步数倍率远超 2.0，必须被拦截
    writeFileSync(join(dir, "m.jn"), `module ratiopkg.m
pub fn fast_or_slow(n: i64) -> i64 {
  var i: i64 = 0
  var s: i64 = 0
  while i < n {
    s = s + i
    i = i + 1
  }
  return s
}
`);
    const rSlow = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--scale-probe", probePath]);
    assert.equal(rSlow.code, 1, `慢循环必须被 max_step_ratio=2.0 拦截：\n${rSlow.out}`);
  });
});

runCase("8d. C5 硬预算缺数据失败关闭锁（targetInclusive=null 或缺 profile 绝不按 0 放行，击杀撤回变异 M5）", () => {
  const zeroCounter = {
    t1: {
      totalSemanticAllocs: 0,
      inLoopSemanticAllocs: 0,
      byDomain: {
        heapBoxes: 0, vecInstances: 0, strBufs: 0, slotBufs: 0, stackBufs: 0,
        stackSlots: 0, arenaInstances: 0, arenaChunks: 0, arenaBytes: 0,
        handleFreshSlots: 0, handleReusedSlots: 0, gcObjs: 0,
      },
      traffic: {
        aggCopyInstances: 0, aggCopyFields: 0, inLoopAggCopyFields: 0,
        explicitClones: 0, inLoopClones: 0, userDropHooks: 0,
      },
      safetyChecks: {
        handleGuardAcquires: 0, inLoopHandleGuards: 0, arenaRtChecks: 0,
        inLoopArenaChecks: 0, arenaDynamicElidedHits: 0, fenceBorrows: 0,
        gcKaGuards: 0, gcKbGuards: 0, boundsChecks: 0,
      },
      topology: {
        l1WindowOrSeqHits: 0, l2ContigRandomJumps: 0,
        l3SingleHopChases: 0, l4DoubleHopHandleChases: 0,
      },
    },
    t2: {
      abstractSteps: 10, inLoopAbstractSteps: 0, totalCalls: 1, closureCalls: 0,
      maxCallDepth: 1, totalLoopTrips: 0, simVecReallocs: 0, simVecCopiedElems: 0,
      peakLiveSemanticRes: 0, peakTempCells: 0,
      memoryDomain: {
        simPeakPayloadBytes: 0, simPeakLinkBytes: 0, simPeakHeaderTaxBytes: 0,
        simPeakSlackBytes: 0, simPeakPaddingBytes: 0, simPeakFootprintBytes: 0,
        spaceEfficiency: null, localityScore: null,
      },
    },
  };

  // 情形 1：targetInclusive === null 时，max_allocs=0 与 max_steps=100 均必须判失败
  const resNullTarget = evaluateC5Budget({
    stage: "preflight",
    staticErrors: 0,
    blueprintMeta: {
      budget: { ...EMPTY_BUDGET_LIMITS, max_allocs: 0, max_steps: 100 },
      tier: null,
      parseErrors: [],
    },
    cliBudget: EMPTY_BUDGET_LIMITS,
    blueprintTests: [{ source: "blueprint", name: "t_missing_target", kind: "pass", detail: "" }],
    perTestEntries: [
      {
        name: "t_missing_target",
        kind: "pass",
        aborted: false,
        extern_calls: 0,
        has_extern_stubs: false,
        raw_jrt_budget_steps: 10,
        targetInclusive: null,
        wholeTest: zeroCounter,
        top_functions: [],
        top_loops: [],
        perf_notes: [],
      },
    ],
    scalingGroups: [],
  });
  assert.equal(resNullTarget.enforced, true);
  assert.equal(resNullTarget.passed, false, "targetInclusive=null 绝不可按 0 放行");
  assert.ok(resNullTarget.violations.some((v) => v.metric === "max_allocs" && v.actual === null));
  assert.ok(resNullTarget.violations.some((v) => v.metric === "max_steps" && v.actual === null));

  // 情形 2：蓝图用例 2 条但 profile 仅 1 条（缺 profile）-> 必须判失败
  const resMissingProf = evaluateC5Budget({
    stage: "preflight",
    staticErrors: 0,
    blueprintMeta: {
      budget: { ...EMPTY_BUDGET_LIMITS, max_allocs: 0 },
      tier: null,
      parseErrors: [],
    },
    cliBudget: EMPTY_BUDGET_LIMITS,
    blueprintTests: [
      { source: "blueprint", name: "t1", kind: "pass", detail: "" },
      { source: "blueprint", name: "t2", kind: "pass", detail: "" },
    ],
    perTestEntries: [
      {
        name: "t1",
        kind: "pass",
        aborted: false,
        extern_calls: 0,
        has_extern_stubs: false,
        raw_jrt_budget_steps: 10,
        targetInclusive: zeroCounter,
        wholeTest: zeroCounter,
        top_functions: [],
        top_loops: [],
        perf_notes: [],
      },
    ],
    scalingGroups: [],
  });
  assert.equal(resMissingProf.passed, false, "蓝图用例与 profile 条数不等必须判失败");
});

runCase("8e. coding 阶段硬预算超标返回退出码 1 并输出脱敏蓝图诊断，绝不泄露规模探针", () => {
  withTempDir("jenny-stdtest-8e-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "codbud"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# Coding budget test

<!-- std_test: max_allocs=0, max_step_ratio=2.0 -->

\`\`\`jenny_decl
module codbud.m
pub fn work(x: i64) -> i64
\`\`\`
\`\`\`jenny_test
test "coding alloc case" { assert(work(1) == 2) }
\`\`\`
`,
      "m.jn": `module codbud.m
pub fn work(x: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(x)
  return v[0] + 1
}
`,
      "probes/secret_scale.jni": `\`\`\`jenny_decl
import codbud.m
\`\`\`
\`\`\`jenny_test
test "secret_scale_group@N=4" { assert(m.work(4) == 5) }
test "secret_scale_group@N=8" { assert(m.work(8) == 9) }
test "secret_scale_group@N=16" { assert(m.work(16) == 17) }
\`\`\`
`,
    });
    const r = runStdTestCli([
      join(dir, "m"),
      "--stage", "coding",
      "--scale-probe", join(dir, "probes", "secret_scale.jni"),
    ]);
    assert.equal(r.code, 1, "coding 阶段违反 max_allocs=0 必须返回退出码 1");
    assert.ok(r.stdout.includes("coding alloc case"), `coding 应输出脱敏蓝图超标用例名：\n${r.stdout}`);
    assert.ok(!r.stdout.includes("secret_scale_group"), `coding 终端绝不可泄露规模探针名：\n${r.stdout}`);
  });
});

runCase("8f. 返工 R1（H03 / H05）：围栏后出现 std_test 标记或头部标记未闭合必须失败关闭", () => {
  withTempDir("jenny-stdtest-8f-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "r1pkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# R1 H03 test

\`\`\`jenny_decl
module r1pkg.m
pub fn bump(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "bump" { assert(bump(1) == 2) }
\`\`\`

<!-- std_test: max_allocs=0 -->
`,
      "m.jn": `module r1pkg.m
pub fn bump(x: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(x)
  return v[0] + 1
}
`,
    });
    // H03：预算标记写在首个代码围栏之后 -> 退出码 1 且 parse_errors 写明“预算标记必须位于首个代码围栏之前”
    const repH03 = join(dir, "h03.json");
    const rH03 = runStdTestCli([join(dir, "m"), "--stage", "coding", "--report-out", repH03]);
    assert.equal(rH03.code, 1, `H03 围栏后预算标记必须失败关闭，实得 ${rH03.code}:\n${rH03.out}`);
    const jH03 = readReport(repH03);
    assert.equal(jH03.gate_passed, false);
    assert.equal(jH03.c5_budget.passed, false);
    assert.ok(
      jH03.c5_budget.parse_errors.some((e) => e.includes("预算标记必须位于首个代码围栏之前")),
      `H03 诊断应写明“预算标记必须位于首个代码围栏之前”，实得：${JSON.stringify(jH03.c5_budget.parse_errors)}`,
    );

    // H05：头部出现 <!-- std_test 但缺少闭合 --> -> 退出码 1 且 parse_errors 非空
    writeFileSync(
      join(dir, "m.jni"),
      `# R1 H05 test

<!-- std_test: max_allocs=0

\`\`\`jenny_decl
module r1pkg.m
pub fn bump(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "bump" { assert(bump(1) == 2) }
\`\`\`
`,
    );
    const repH05 = join(dir, "h05.json");
    const rH05 = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--no-c99", "--report-out", repH05]);
    assert.equal(rH05.code, 1, `H05 未闭合头部预算标记必须失败关闭，实得 ${rH05.code}:\n${rH05.out}`);
    const jH05 = readReport(repH05);
    assert.equal(jH05.gate_passed, false);
    assert.equal(jH05.c5_budget.passed, false);
    assert.ok(jH05.c5_budget.parse_errors.length >= 1, `H05 必须记录 parse_errors，实得：${JSON.stringify(jH05.c5_budget)}`);
  });
});

runCase("8g. 返工 R3（H04 / 击杀 W7）：max_allocs=0 蓝图零分配但 @N= 规模点分配 -> preflight 拦截、coding 放行且不泄题", () => {
  withTempDir("jenny-stdtest-8g-", (dir) => {
    writeFiles(dir, {
      "pkg/Tapestry.toml": `[package]\nname = "zpkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "pkg/m.jni": `# Zero alloc scale check

<!-- std_test: max_allocs=0 -->

\`\`\`jenny_decl
module zpkg.m
pub fn f(n: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "small f" {
  assert(f(3) == 3)
}
\`\`\`
`,
      "pkg/m.jn": `module zpkg.m
pub fn f(n: i64) -> i64 {
  if n > 10 {
    var v: Vec<i64> = Vec.new()
    v.push(n)
    return v[0]
  }
  return n
}
`,
      "scale.jni": `# Scale probe

\`\`\`jenny_decl
import zpkg.m
\`\`\`

\`\`\`jenny_test
test "scale_zero_alloc_secret@N=16" { assert(m.f(16) == 16) }
test "scale_zero_alloc_secret@N=64" { assert(m.f(64) == 64) }
test "scale_zero_alloc_secret@N=256" { assert(m.f(256) == 256) }
\`\`\`
`,
    });
    const modPath = join(dir, "pkg", "m");
    const scalePath = join(dir, "scale.jni");

    // preflight 必须拦下规模点分配，且违规 scope=scale, metric=max_allocs
    const repPre = join(dir, "pre.json");
    const rPre = runStdTestCli([
      modPath,
      "--stage", "preflight",
      "--no-revdeps",
      "--no-c99",
      "--scale-probe", scalePath,
      "--report-out", repPre,
    ]);
    assert.equal(rPre.code, 1, `preflight 下 max_allocs=0 必须拦截规模点分配，实得 ${rPre.code}:\n${rPre.out}`);
    const jPre = readReport(repPre);
    assert.equal(jPre.gate_passed, false);
    assert.equal(jPre.c5_budget.passed, false);
    assert.ok(
      jPre.c5_budget.violations.some((v) => v.scope === "scale" && v.metric === "max_allocs"),
      `违规列表必须含 scope=scale & metric=max_allocs，实得：${JSON.stringify(jPre.c5_budget.violations)}`,
    );

    // 同一夹具在 coding 阶段必须退出码 0 且终端不泄露规模探针名
    const rCod = runStdTestCli([modPath, "--stage", "coding", "--scale-probe", scalePath]);
    assert.equal(rCod.code, 0, `coding 阶段不执行规模预算应返回 0，实得 ${rCod.code}:\n${rCod.out}`);
    assert.ok(
      !rCod.stdout.includes("scale_zero_alloc_secret"),
      `coding 阶段终端绝不可出现规模探针名：\n${rCod.stdout}`,
    );
  });
});

console.log("\n[9] R-Std-7 全英文零 CJK 静态门禁");

runCase("9a. 纯英文模块 --english-only on 通过；中文注释与中文测试名/全角标点精准拦截", () => {
  withTempDir("jenny-stdtest-9a-", (dir) => {
    writeFiles(dir, {
      "Tapestry.toml": `[package]\nname = "engpkg"\nversion = "0.1.0"\nedition = "2026"\n`,
      "m.jni": `# Pure English blueprint

<!-- std_test: max_allocs=0 -->

\`\`\`jenny_decl
module engpkg.m
pub fn double_it(x: i64) -> i64
\`\`\`

\`\`\`jenny_test
test "double_it basic" {
  assert(double_it(21) == 42)
}
\`\`\`
`,
      "m.jn": `module engpkg.m
// Pure English comment
pub fn double_it(x: i64) -> i64 {
  return x * 2
}
`,
    });
    const repOk = join(dir, "ok.json");
    const rOk = runStdTestCli([
      join(dir, "m"),
      "--stage", "preflight",
      "--no-revdeps",
      "--english-only", "on",
      "--max-allocs", "0",
      "--report-out", repOk,
    ]);
    assert.equal(rOk.code, 0, `纯英文零分配模块应通过：\n${rOk.out}`);
    const jOk = readReport(repOk) as unknown as Record<string, unknown>;
    const egOk = jOk.english_gate as Record<string, unknown>;
    assert.equal(egOk.enforced, true);
    assert.equal(egOk.passed, true);
    assert.equal(egOk.total_hits, 0);

    // 混入中文注释 -> 拦截
    writeFileSync(join(dir, "m.jn"), `module engpkg.m\n// 这里混入了中文注释\npub fn double_it(x: i64) -> i64 {\n  return x * 2\n}\n`);
    const repCn = join(dir, "cn.json");
    const rCn = runStdTestCli([
      join(dir, "m"),
      "--stage", "preflight",
      "--no-revdeps",
      "--english-only", "on",
      "--report-out", repCn,
    ]);
    assert.equal(rCn.code, 1, "混入中文注释必返退出码 1");
    const jCn = readReport(repCn) as unknown as Record<string, unknown>;
    const egCn = jCn.english_gate as Record<string, unknown>;
    assert.equal(egCn.passed, false);
    assert.ok((egCn.total_hits as number) >= 1);

    // 还原 .jn，改 .jni 测试名混入全角标点 -> --check-english 同样拦截
    writeFileSync(join(dir, "m.jn"), `module engpkg.m\npub fn double_it(x: i64) -> i64 { return x * 2 }\n`);
    writeFileSync(join(dir, "m.jni"), `# English\n\`\`\`jenny_decl\nmodule engpkg.m\npub fn double_it(x: i64) -> i64\n\`\`\`\n\`\`\`jenny_test\ntest "double_it，fullwidth" { assert(double_it(2) == 4) }\n\`\`\`\n`);
    const rFw = runStdTestCli([join(dir, "m"), "--stage", "preflight", "--no-revdeps", "--check-english"]);
    assert.equal(rFw.code, 1, "全角逗号必须被 --check-english 拦截");
  });
});

runCase("9b. 真实仓库 library/std/cmp/mod 端到端通过 C99 64 位 + BlueprintAssert 12/12 双端对齐", () => {
  withTempDir("jenny-stdtest-9b-", (dir) => {
    const repPath = join(dir, "cmp.json");
    const r = runStdTestCli(["library/std/cmp/mod", "--stage", "preflight", "--no-revdeps", "--report-out", repPath]);
    assert.equal(r.code, 0, `library/std/cmp 应通过双端对拍：\n${r.out}`);
    const j = readReport(repPath) as unknown as Record<string, unknown>;
    const c6 = j.c6 as Record<string, unknown>;
    assert.equal(c6.ran, true);
    assert.equal(c6.passed, true);
    const bp = (c6.bits64 as Record<string, unknown>).blueprint as Record<string, unknown>;
    assert.equal(bp.total, 12);
    assert.equal(bp.passed_count, 12);
    assert.equal(bp.audit_live_allocs, 0);
  });
});

runCase("9c. R-Std-7 auto 模式成熟度权威锁：CHECKLIST.md 优先，头部往宽松改被拦截，未登记 std 拦截，存量 Prototype 放行提示", () => {
  withTempDir("jenny-stdtest-9c-", (dir) => {
    const checklistPath = join(dir, "CHECKLIST.md");
    writeFileSync(
      checklistPath,
      `# Checklist\n| Module | Cap | Tier |\n| :--- | :---: | :---: |\n| \`std.mem\` | Pure | \`Production\` |\n| \`std.math\` | Pure | \`Prototype\` |\n`,
      "utf8",
    );
    const cnFile = join(dir, "sample.jn");
    writeFileSync(cnFile, "module std.mem\n// 中文注释\n", "utf8");

    // 1. CHECKLIST=Production，头部企图降级为 Prototype -> 忽略放宽并强制拦截（核对补充 2）
    const relaxBlocked = evaluateEnglishGate({
      mode: "auto",
      normalizedModule: "library/std/mem/mod",
      headerTier: "Prototype",
      targetFiles: [cnFile],
      repoRoot: dir,
      checklistPath,
    });
    assert.equal(relaxBlocked.checklist_tier, "Production");
    assert.equal(relaxBlocked.header_tier, "Prototype");
    assert.equal(relaxBlocked.header_relax_ignored, true);
    assert.equal(relaxBlocked.tier, "Production");
    assert.equal(relaxBlocked.enforced, true);
    assert.equal(relaxBlocked.passed, false);
    assert.equal(relaxBlocked.total_hits, 1);

    // 2. CHECKLIST=Prototype，头部升级为 Frozen-Blueprint -> 按更严一方拦截
    const strictUpgraded = evaluateEnglishGate({
      mode: "auto",
      normalizedModule: "library/std/math/mod",
      headerTier: "Frozen-Blueprint",
      targetFiles: [cnFile],
      repoRoot: dir,
      checklistPath,
    });
    assert.equal(strictUpgraded.checklist_tier, "Prototype");
    assert.equal(strictUpgraded.header_tier, "Frozen-Blueprint");
    assert.equal(strictUpgraded.header_relax_ignored, false);
    assert.equal(strictUpgraded.tier, "Frozen-Blueprint");
    assert.equal(strictUpgraded.enforced, true);
    assert.equal(strictUpgraded.passed, false);

    // 3. library/std/ 下未登记模块 -> 默认 unlisted_std 强制拦截
    const unlisted = evaluateEnglishGate({
      mode: "auto",
      normalizedModule: "library/std/brand_new/mod",
      headerTier: "Prototype",
      targetFiles: [cnFile],
      repoRoot: dir,
      checklistPath,
    });
    assert.equal(unlisted.checklist_tier, "unlisted_std");
    assert.equal(unlisted.header_relax_ignored, true);
    assert.equal(unlisted.enforced, true);
    assert.equal(unlisted.passed, false);

    // 4. 真实仓库 library/std/math/mod（Prototype）：auto 放行记提示，on 强制拦截
    const repAuto = join(dir, "math_auto.json");
    const rAuto = runStdTestCli(["library/std/math/mod", "--stage", "preflight", "--no-revdeps", "--report-out", repAuto]);
    assert.equal(rAuto.code, 0, `存量 Prototype 在 auto 档不应误杀：\n${rAuto.out}`);
    const jAuto = readReport(repAuto);
    assert.equal(jAuto.english_gate.enforced, false);
    assert.equal(jAuto.english_gate.passed, true);
    assert.ok(jAuto.english_gate.total_hits >= 1, "应如实记录 Prototype 存量中文命中提示");

    const rOn = runStdTestCli(["library/std/math/mod", "--stage", "preflight", "--no-revdeps", "--english-only", "on"]);
    assert.equal(rOn.code, 1, "存量含中文模块在 --english-only on 下必须拦截");
  });
});

runCase("9d. D459 规模探针组内早停与墙钟上限：不终止目标首点超时后同组更大 N 立即早停，健康组不受影响", () => {
  withTempDir("jenny-stdtest-9d-", (dir) => {
    const pkgDir = join(dir, "d459_pkg");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(pkgDir, "Tapestry.toml"),
      `[package]\nname = "d459_pkg"\nversion = "0.1.0"\nedition = "2026"\n\n[modules]\nm = { vis = "pub" }\n`,
      "utf8",
    );
    mkdirSync(join(pkgDir, "m"), { recursive: true });
    writeFileSync(
      join(pkgDir, "m", "mod.jni"),
      [
        "# D459 fixture",
        "",
        "```jenny_decl",
        "module d459_pkg.m",
        "pub fn spin_or_ok(n: isize, hang: bool) -> isize",
        "```",
        "",
        "```jenny_test",
        'test "ok" { assert(spin_or_ok(3, false) == 3) }',
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(pkgDir, "m", "mod.jn"),
      [
        "module d459_pkg.m",
        "pub fn spin_or_ok(n: isize, hang: bool) -> isize {",
        "  if hang {",
        "    var k: isize = 0",
        "    while true {",
        "      k += 1",
        "    }",
        "    return k",
        "  }",
        "  var s: isize = 0",
        "  var i: isize = 0",
        "  while i < n {",
        "    s += 1",
        "    i += 1",
        "  }",
        "  return s",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    const scaleProbe = join(dir, "d459_scale.jni");
    // 刻意乱序写 @N=1000 / @N=100 / @N=10，验证按 n 升序运行并在 n=10 超时后对 100/1000 组内早停
    writeFileSync(
      scaleProbe,
      [
        "# Scale probe",
        "",
        "```jenny_decl",
        "import d459_pkg.m",
        "```",
        "",
        "```jenny_test",
        'test "hang_grp @N=1000" { assert(m.spin_or_ok(1000, true) >= 0) }',
        'test "hang_grp @N=100" { assert(m.spin_or_ok(100, true) >= 0) }',
        'test "hang_grp @N=10" { assert(m.spin_or_ok(10, true) >= 0) }',
        'test "ok_grp @N=10" { assert(m.spin_or_ok(10, false) == 10) }',
        'test "ok_grp @N=100" { assert(m.spin_or_ok(100, false) == 100) }',
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    const repPath = join(dir, "d459.json");
    const t0 = Date.now();
    const r = runStdTestCli([
      join(pkgDir, "m", "mod"),
      "--stage",
      "preflight",
      "--no-revdeps",
      "--no-c99",
      "--scale-probe",
      scaleProbe,
      "--scale-budget",
      "50000",
      "--scale-time-limit",
      "60",
      "--report-out",
      repPath,
    ]);
    const elapsedMs = Date.now() - t0;
    assert.equal(r.code, 0, `未声明硬预算时规模探针只记录不拦截：\n${r.out}`);
    const j = readReport(repPath);
    const hangGrp = j.c5_profile.scaling_groups.find((g) => g.group === "hang_grp");
    const okGrp = j.c5_profile.scaling_groups.find((g) => g.group === "ok_grp");
    assert.ok(hangGrp !== undefined && okGrp !== undefined, "两组规模结果均应存在");
    assert.equal(hangGrp.aborted_timeout, true);
    assert.equal(hangGrp.point_results.length, 3);
    assert.equal(hangGrp.point_results[0]!.n, 10);
    assert.equal(hangGrp.point_results[0]!.kind, "timeout");
    assert.ok(!hangGrp.point_results[0]!.detail.includes("组内早停"), "首点应实跑触发步数超时");
    assert.equal(hangGrp.point_results[1]!.n, 100);
    assert.ok(hangGrp.point_results[1]!.detail.includes("组内早停"), `次点应组内早停，实得 ${hangGrp.point_results[1]!.detail}`);
    assert.equal(hangGrp.point_results[2]!.n, 1000);
    assert.ok(hangGrp.point_results[2]!.detail.includes("组内早停"), `末点应组内早停，实得 ${hangGrp.point_results[2]!.detail}`);
    assert.equal(okGrp.aborted_timeout, false, "健康组不应受超时组影响");
    assert.ok(elapsedMs < 30_000, `组内早停后耗时应远低于 30s，实测 ${elapsedMs}ms`);
  });
});

runCase("9e. 逐用例步数预算隔离：--holdout 内多条高步数用例总和超 100 万步仍各自满额通过", () => {
  withTempDir("jenny-stdtest-9e-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const hoPath = join(dir, "budget_iso_holdout.jni");
    // 每条用例消耗约 35 万步，4 条累计约 140 万步 > 单次 100 万步默认预算
    writeFileSync(
      hoPath,
      [
        "# Budget isolation holdout",
        "",
        "```jenny_decl",
        "import mini_std.a",
        "```",
        "",
        "```jenny_test",
        'test "heavy 1" { assert(a.sum_to(120000) > 0) }',
        'test "heavy 2" { assert(a.sum_to(120000) > 0) }',
        'test "heavy 3" { assert(a.sum_to(120000) > 0) }',
        'test "heavy 4" { assert(a.sum_to(120000) > 0) }',
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    const repPath = join(dir, "budget_iso.json");
    const r = runStdTestCli([
      fx.modA,
      "--stage",
      "accepting",
      "--no-revdeps",
      "--no-c99",
      "--holdout",
      hoPath,
      "--report-out",
      repPath,
    ]);
    assert.equal(r.code, 0, `4 条各 ~35 万步的 holdout 用例应逐条隔离通过：\n${r.out}`);
    const j = readReport(repPath);
    assert.equal(j.c2_correctness.holdout_total, 4);
    assert.equal(j.c2_correctness.holdout_passed, 4);
    assert.equal(j.c3_safety.timeouts, 0);
  });
});

runCase("9f. --holdout 静态检查门禁：探针含 E0106 静态错误时在进 jrt 前即拦截（即使 --no-c99）", () => {
  withTempDir("jenny-stdtest-9f-", (dir) => {
    const fx = createMiniStdFixture(dir);
    const hoPath = join(dir, "static_err_holdout.jni");
    writeFileSync(
      hoPath,
      [
        "# Static error holdout",
        "",
        "```jenny_test",
        "import mini_std.a.{sum_to}",
        "fn mutate_ro(s: []i64) {",
        "  s[0] = 99",
        "}",
        'test "e0106 probe" {',
        "  val a: [1]i64 = [1]i64 { 1 }",
        "  mutate_ro(a.as_slice())",
        "  assert(sum_to(1) == 1)",
        "}",
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    const repPath = join(dir, "static_err.json");
    const r = runStdTestCli([
      fx.modA,
      "--stage",
      "accepting",
      "--no-revdeps",
      "--no-c99",
      "--holdout",
      hoPath,
      "--report-out",
      repPath,
    ]);
    assert.equal(r.code, 1, "含 E0106 的留出探针必须被静态检查拦截");
    const j = readReport(repPath);
    assert.ok(
      j.gate_failures.some((f) => f.includes("留出探针静态检查失败") && f.includes("E0106")),
      `应报留出探针静态检查失败含 E0106，实得：${JSON.stringify(j.gate_failures)}`,
    );
  });
});

console.log(`\nstd_test_test：通过 ${passed} 项，失败 ${failed} 项。`);
if (failed > 0) process.exit(1);
