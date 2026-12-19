// ============================================================================
// tests/fv/z3_soundness_tests —— FVM-2 真实 Z3 健全性正反例与变异锁套件
//
// 覆盖设计文档 formal_verifier_mvp_design.md §6.3 FVM-2、§7 S1–S8/S10、MC4：
//   - 正例证毕：标量算术、循环累加、标量版二分缩放、自递归 decreases、
//     x6 闭区间到 MAX、BitVec 位运算与 x7、x9 窄化 .as<U>()、三档差分、.jni/.jn 配对；
//   - 两变量乘除实测（记录 Z3 耗时与 unknown 率）；
//   - 100% 变异负例 sat / 拒绝锁：N1(标量)、N2(标量)、N3(bad_abs)、
//     S1、S2、S3(直接+嵌套循环)、S4、S5、S6、S7(32/64位)、S8(raw/static+@trusted写集)、
//     S10(for continue 步进)、移位越界、带标签 break/continue(x8)、浮点拒。
//
// 无 Z3 环境时显式打印 `SKIPPED(no z3)` 并以退出码 0 结束，绝不冒充 PASS。
// ============================================================================

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { probeZ3 } from "../../src/fv/solver_proc.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..", "..");
const repoRoot = resolve(compilerDir, "..");
const jennyEntry = join(compilerDir, "src", "jenny.ts");

interface CliRunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly report: Record<string, unknown> | null;
}

function runVerify(files: Readonly<Record<string, string>>, entryName: string, extraArgs: readonly string[] = []): CliRunResult {
  const dir = mkdtempSync(join(tmpdir(), "jenny_fvm2_z3_"));
  try {
    for (const [name, content] of Object.entries(files)) {
      const targetPath = join(dir, name);
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, content, "utf8");
    }
    const entryPath = join(dir, entryName);
    const args = [jennyEntry, "verify", entryPath, "--json", ...extraArgs];
    let status = 0;
    let stdout = "";
    let stderr = "";
    try {
      stdout = execFileSync(process.execPath, args, {
        cwd: compilerDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      const err = e as { status?: number; stdout?: string; stderr?: string };
      status = err.status ?? 1;
      stdout = err.stdout ?? "";
      stderr = err.stderr ?? "";
    }
    let report: Record<string, unknown> | null = null;
    try {
      report = JSON.parse(stdout) as Record<string, unknown>;
    } catch {
      report = null;
    }
    return { status, stdout, stderr, report };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface GoalLike {
  readonly kind: string;
  readonly status: string;
  readonly label?: string;
  readonly counterexample?: {
    readonly inputs?: Record<string, string>;
    readonly stateAtGoal?: Record<string, string>;
  };
}

interface WarningLike {
  readonly code: string;
  readonly message: string;
  readonly exemptReason?: string;
  readonly tcbAttribution?: readonly { readonly kind: string; readonly calleeFnKey?: string; readonly reason: string }[];
}

interface FnLike {
  readonly name: string;
  readonly status: string;
  readonly encoding?: string;
  readonly elapsedMs?: number;
  readonly vacuityStatus?: string;
  readonly vacuityElapsedMs?: number;
  readonly warnings?: readonly WarningLike[];
  readonly goals?: readonly GoalLike[];
}

function getFns(report: Record<string, unknown> | null): readonly FnLike[] {
  if (report === null || !Array.isArray(report.functions)) return [];
  return report.functions as readonly FnLike[];
}

function findGoal(report: Record<string, unknown> | null, kind: string, status: string): GoalLike | undefined {
  for (const fn of getFns(report)) {
    for (const g of fn.goals ?? []) {
      if (g.kind === kind && g.status === status) return g;
    }
  }
  return undefined;
}

export interface Z3SuiteSummary {
  readonly skipped: boolean;
  readonly z3Version: string | null;
  readonly passed: number;
  readonly failed: number;
  readonly nonlinearStats: {
    readonly totalGoals: number;
    readonly verified: number;
    readonly falsified: number;
    readonly unknown: number;
    readonly elapsedMs: number;
  };
}

export function runZ3SoundnessTests(): Z3SuiteSummary {
  const probed = probeZ3({ repoRoot });
  if (!probed.ok) {
    console.log("SKIPPED(no z3): 宿主机未安装 z3，跳过真实 Z3 健全性套件。");
    return {
      skipped: true,
      z3Version: null,
      passed: 0,
      failed: 0,
      nonlinearStats: { totalGoals: 0, verified: 0, falsified: 0, unknown: 0, elapsedMs: 0 },
    };
  }
  const z3 = { bin: probed.binPath, version: probed.versionString };

  let passed = 0;
  let failed = 0;
  const nonlinearStats = { totalGoals: 0, verified: 0, falsified: 0, unknown: 0, elapsedMs: 0 };

  function test(name: string, fn: () => void): void {
    try {
      fn();
      passed += 1;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(`[FVM-2 Z3 健全性套件] ${z3.version}`);

  // =========================================================================
  // 一、正例证毕（全部应退出码 0，status === "verified"）
  // =========================================================================

  test("正例 1：纯标量安全算术与饱和夹逼（Int 档）", () => {
    const res = runVerify({
      "safe_arith.jn": `
@verify("contracts")
fn clamp_add(a: i64, b: i64) -> i64
    requires a >= 0 && a <= 1000 && b >= 0 && b <= 1000
    ensures result >= a && result <= 2000
{
    val s: i64 = a + b
    if s > 1500 {
        return 1500
    }
    return s
}
`,
    }, "safe_arith.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
    assert.equal(res.report?.targetBits, 64);
    assert.equal(res.report?.unknownCount, 0);
  });

  test("正例 2：while 循环累加（invariant + decreases full 档）", () => {
    const res = runVerify({
      "loop_sum.jn": `
@verify("full")
fn count_up(n: i64) -> i64
    requires n >= 0 && n <= 10000
    ensures result == n
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
        decreases n - i
    {
        i += 1
    }
    return i
}
`,
    }, "loop_sum.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 3：无切片标量版二分区间缩放（lo + (hi - lo) / 2 + decreases hi - lo）", () => {
    const res = runVerify({
      "bsearch_scalar.jn": `
@verify("full")
fn bisect_scalar(n: isize, target: isize) -> isize
    requires n >= 0
    ensures 0 <= result && result <= n
{
    var lo: isize = 0
    var hi: isize = n
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= n
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        if mid == target {
            return mid
        } else if mid < target {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return lo
}
`,
    }, "bsearch_scalar.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 4：自递归函数 requires + decreases（含二元组字典序递减）", () => {
    const res = runVerify({
      "rec_dec.jn": `
@verify("full")
fn sum_down(n: i64) -> i64
    requires n >= 0 && n <= 1000
    ensures result >= 0
    decreases n
{
    if n == 0 {
        return 0
    }
    val sub: i64 = sum_down(n - 1)
    if sub <= 1000000 {
        return sub + 1
    }
    return sub
}

@verify("full")
fn lex_step(a: i64, b: i64) -> i64
    requires a >= 0 && b >= 0 && a <= 100 && b <= 100
    ensures result == 0
    decreases a, b
{
    if a == 0 && b == 0 {
        return 0
    }
    if b > 0 {
        return lex_step(a, b - 1)
    }
    return lex_step(a - 1, 100)
}
`,
    }, "rec_dec.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 5：x6 闭区间到 i64.MAX（(i64.MAX - 2)..=i64.MAX 不发伪溢出）", () => {
    const res = runVerify({
      "x6.jn": `
@verify("full")
fn incl_range_at_max() -> i64
    ensures result >= 0 && result <= 3
{
    var n: i64 = 0
    for i in (i64.MAX - 2)..=i64.MAX
        invariant 0 <= n && n <= 3
    {
        if n < 3 {
            n = n + 1
        }
    }
    return n
}
`,
    }, "x6.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 6：BitVec 档位运算与 x7（1i8 << 7 == -128、算术右移、异宽移位量）", () => {
    const res = runVerify({
      "x7_bv.jn": `
@verify("contracts")
fn bv_shifts() -> i64
    ensures result == -128
{
    val a: i8 = 1
    val k: u8 = 7
    val r: i8 = a << k
    return r.as<i64>()
}

@verify("contracts")
fn bv_sar_and_mask(x: u32) -> u32
    ensures result <= 15
{
    val m: i64 = -8
    val s: i64 = 1
    val q: i64 = m >> s
    if q != -4 {
        return 99
    }
    val bitmask: u32 = 15
    return x & bitmask
}
`,
    }, "x7_bv.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
    const fns = getFns(res.report);
    assert.equal(fns[0]?.encoding, "bitvec");
    assert.equal(fns[1]?.encoding, "bitvec");
  });

  test("正例 7：x9 窄化转型 .as<U>() 精确截断无溢出", () => {
    const res = runVerify({
      "x9_cast.jn": `
@verify("contracts")
fn cast_checks() -> bool
    ensures result == true
{
    val a: i64 = -1
    val b: i64 = 300
    val c: i64 = 128
    val r1: bool = a.as<u8>().as<i64>() == 255
    val r2: bool = b.as<u8>().as<i64>() == 44
    val r3: bool = c.as<i8>().as<i64>() == -128
    return r1 && r2 && r3
}
`,
    }, "x9_cast.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 8：三档 panic_free / contracts / full 差分行为", () => {
    const src = `
@verify("contracts")
fn weak_post(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == 999
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}
`;
    const rPanic = runVerify({ "levels.jn": src }, "levels.jn", ["--level=panic_free"]);
    assert.equal(rPanic.status, 0, "panic_free 跳过 ensures 与 decreases 应证毕");
    assert.equal(rPanic.report?.status, "verified");

    const rContracts = runVerify({ "levels.jn": src }, "levels.jn", ["--level=contracts"]);
    assert.equal(rContracts.status, 1, "contracts 必须证伪 ensures");
    assert.ok(findGoal(rContracts.report, "fn_ensures", "falsified") !== undefined);

    const srcGoodPostNoDec = `
@verify("contracts")
fn no_dec(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == n
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}
`;
    const rC2 = runVerify({ "no_dec.jn": srcGoodPostNoDec }, "no_dec.jn", ["--level=contracts"]);
    assert.equal(rC2.status, 0, "contracts 允许省略 decreases");
    const rFull = runVerify({ "no_dec.jn": srcGoodPostNoDec }, "no_dec.jn", ["--level=full"]);
    assert.equal(rFull.status, 1, "full 档缺少 decreases 必须失败关闭");
  });

  test("正例 9：配对 .jni + .jn 与 mut 标量形参 old(x) 验证", () => {
    const res = runVerify({
      "pair_mod.jni": [
        "```jenny_decl",
        "module pair_mod",
        "",
        '@verify("contracts")',
        "pub fn bump(mut x: i64) -> i64",
        "    requires x >= 0 && x < 100",
        "    ensures result == old(x) + 1 && x == old(x) + 1",
        "```",
      ].join("\n"),
      "pair_mod.jn": `
module pair_mod

pub fn bump(mut x: i64) -> i64 {
    x += 1
    return x
}
`,
    }, "pair_mod.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 10：短路 && / || 路径条件保护右侧除零", () => {
    const res = runVerify({
      "short_circuit.jn": `
@verify("contracts")
fn safe_div_cond(a: i64, b: i64) -> bool
    requires a >= 0 && a <= 100
{
    return b != 0 && a / b >= 0
}
`,
    }, "short_circuit.jn");
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
  });

  test("正例 11：guard / if 值表达式 / 顶层 const 与 --fn / --all / 目录输入", () => {
    const res = runVerify({
      "ctrl_const.jn": `
const CAP: i64 = 100

fn clamp_guard(x: i64) -> i64
    ensures result >= 0 && result <= CAP
{
    guard x >= 0 else {
        return 0
    }
    val r: i64 = if x <= CAP { x } else { CAP }
    return r
}
`,
    }, "ctrl_const.jn", ["--all", "--fn", "clamp_guard"]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.report?.status, "verified");
    assert.equal(res.report?.verifiedCount, 1);
  });

  // =========================================================================
  // 二、两变量乘除非线性实测（记录 Z3 耗时与 unknown 率）
  // =========================================================================

  test("非线性实测：两变量乘除正反例（记录耗时与 unknown 率）", () => {
    const t0 = Date.now();
    const resPos = runVerify({
      "nl_pos.jn": `
@verify("contracts")
fn bounded_mul_div(a: i64, b: i64) -> i64
    requires a >= 1 && a <= 1000 && b >= 1 && b <= 1000
    ensures result >= 0
{
    val p: i64 = a * b
    return p / b
}
`,
    }, "nl_pos.jn");
    const resNeg = runVerify({
      "nl_neg.jn": `
@verify("contracts")
fn unbounded_mul(a: i64, b: i64) -> i64
    requires a >= 0 && b >= 0
{
    return a * b
}
`,
    }, "nl_neg.jn");
    const elapsed = Date.now() - t0;
    for (const r of [resPos, resNeg]) {
      for (const fn of getFns(r.report)) {
        for (const g of fn.goals ?? []) {
          nonlinearStats.totalGoals += 1;
          if (g.status === "verified") nonlinearStats.verified += 1;
          else if (g.status === "falsified") nonlinearStats.falsified += 1;
          else nonlinearStats.unknown += 1;
        }
      }
    }
    nonlinearStats.elapsedMs += elapsed;
    assert.equal(resNeg.status, 1, "无界两变量乘法必须检出溢出反例或未证");
    assert.ok(findGoal(resNeg.report, "arith_overflow", "falsified") !== undefined, "unbounded_mul 应给出 arith_overflow 反例");
    assert.ok(resPos.status === 0 || resPos.status === 2, "有界乘除应证毕或报 unknown（绝不误证伪）");
  });

  // =========================================================================
  // 三、100% 变异负例 sat / 拒绝锁（N1/N2/N3 + S1–S8/S10 + 移位/x8/浮点）
  // =========================================================================

  test("负例 N3：bad_abs 违背 ensures 输出反例 x = 100", () => {
    const res = runVerify({
      "bad_abs.jn": `
@verify("contracts")
fn bad_abs(x: i64) -> i64
    requires x >= 0
    ensures result >= x
{
    if x == 100 {
        return 0
    }
    return x
}
`,
    }, "bad_abs.jn");
    assert.equal(res.status, 1);
    assert.equal(res.report?.status, "falsified");
    const g = findGoal(res.report, "fn_ensures", "falsified");
    assert.ok(g !== undefined, "应精确归因 fn_ensures 证伪");
    assert.equal(g.counterexample?.inputs?.x, "100", `反例输入 x 应为 100，实为 ${JSON.stringify(g.counterexample)}`);
  });

  test("负例 N1（标量版）：(lo + hi) / 2 加法溢出反例", () => {
    const res = runVerify({
      "n1_overflow.jn": `
@verify("full")
fn bisect_overflow(n: isize, target: isize) -> isize
    requires n >= 0
{
    var lo: isize = 0
    var hi: isize = n
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= n
        decreases hi - lo
    {
        val mid: isize = (lo + hi) / 2
        if mid < target {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return lo
}
`,
    }, "n1_overflow.jn");
    assert.equal(res.status, 1);
    assert.ok(findGoal(res.report, "arith_overflow", "falsified") !== undefined);
  });

  test("负例 N2（标量版）：lo = mid 死循环触发 decreases_strict 反例", () => {
    const res = runVerify({
      "n2_nonterm.jn": `
@verify("full")
fn bisect_nonterm(n: isize, target: isize) -> isize
    requires n >= 0
{
    var lo: isize = 0
    var hi: isize = n
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= n
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        if mid < target {
            lo = mid
        } else {
            hi = mid
        }
    }
    return lo
}
`,
    }, "n2_nonterm.jn");
    assert.equal(res.status, 1);
    assert.ok(findGoal(res.report, "decreases_strict", "falsified") !== undefined);
  });

  test("负例/正例 S1：有符号向零截断 (-3)/2 == -2 必证伪、== -1 必证毕", () => {
    const resBad = runVerify({
      "s1_bad.jn": `
@verify("contracts")
fn bad_tdiv() -> bool
    ensures result == true
{
    val a: i64 = -3
    val b: i64 = 2
    return a / b == -2
}
`,
    }, "s1_bad.jn");
    assert.equal(resBad.status, 1);
    assert.ok(findGoal(resBad.report, "fn_ensures", "falsified") !== undefined);

    const resGood = runVerify({
      "s1_good.jn": `
@verify("contracts")
fn good_tdiv() -> bool
    ensures result == true
{
    val a: i64 = -3
    val b: i64 = 2
    val c: i64 = -2
    return (a / b == -1) && (a % b == -1) && (a / c == 1) && (a % c == -1)
}
`,
    }, "s1_good.jn");
    assert.equal(resGood.status, 0, resGood.stdout + resGood.stderr);
  });

  test("负例 S2：-MIN 与 MIN / -1 与 MIN % -1 溢出必证伪", () => {
    const resNeg = runVerify({
      "s2_neg.jn": `
@verify("panic_free")
fn neg(x: i64) -> i64 {
    return -x
}
`,
    }, "s2_neg.jn");
    assert.equal(resNeg.status, 1);
    const gNeg = findGoal(resNeg.report, "arith_overflow", "falsified");
    assert.ok(gNeg !== undefined);
    assert.equal(gNeg.counterexample?.inputs?.x, "-9223372036854775808");

    const resDiv = runVerify({
      "s2_div.jn": `
@verify("panic_free")
fn sdiv(a: i64, b: i64) -> i64
    requires b != 0
{
    return a / b
}
`,
    }, "s2_div.jn");
    assert.equal(resDiv.status, 1);
    assert.ok(findGoal(resDiv.report, "arith_overflow", "falsified") !== undefined);

    const resRem = runVerify({
      "s2_rem.jn": `
@verify("panic_free")
fn srem(a: i64, b: i64) -> i64
    requires b != 0
{
    return a % b
}
`,
    }, "s2_rem.jn");
    assert.equal(resRem.status, 1);
    assert.ok(findGoal(resRem.report, "arith_overflow", "falsified") !== undefined);
  });

  test("负例 S3：循环体直接赋值 + 嵌套内层循环修改外层变量，外层 invariant 与出口 ensures 均必证伪", () => {
    const resInv = runVerify({
      "s3_nested_inv.jn": `
@verify("contracts")
fn nested_modifies(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == 0
{
    var x: i64 = 0
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n && x == 0
    {
        var j: i64 = 0
        while j < 2
            invariant 0 <= j && j <= 2
        {
            x = 1
            j += 1
        }
        i += 1
    }
    return x
}
`,
    }, "s3_nested_inv.jn");
    assert.equal(resInv.status, 1);
    assert.ok(findGoal(resInv.report, "loop_inv_inductive", "falsified") !== undefined);

    // 关键出口路径锁：外层 invariant 不提 x，仅靠外层 Havoc(Modifies) 覆盖嵌套内层循环写入集，
    // 防止退出边沿用循环前初值 x = 0 把 ensures result == 0 误证毕！
    const resExit = runVerify({
      "s3_nested_exit.jn": `
@verify("contracts")
fn nested_modifies_exit(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == 0
{
    var x: i64 = 0
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        var j: i64 = 0
        while j < 2
            invariant 0 <= j && j <= 2
        {
            x = 1
            j += 1
        }
        i += 1
    }
    return x
}
`,
    }, "s3_nested_exit.jn");
    assert.equal(resExit.status, 1, "嵌套内层循环写入 x 后，外层出口断言 result == 0 必证伪");
    assert.ok(findGoal(resExit.report, "fn_ensures", "falsified") !== undefined);
  });

  test("负例 S4：while 中 continue 漏递增必报 decreases_strict 反例", () => {
    const res = runVerify({
      "s4_while_cont.jn": `
@verify("full")
fn while_cont_hang(n: i64, c: bool) -> i64
    requires n >= 0 && n <= 10
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
        decreases n - i
    {
        if c {
            continue
        }
        i += 1
    }
    return i
}
`,
    }, "s4_while_cont.jn");
    assert.equal(res.status, 1);
    assert.ok(findGoal(res.report, "decreases_strict", "falsified") !== undefined);
  });

  test("负例 S5：break 后断言 !cond 必出反例 i = 5", () => {
    const res = runVerify({
      "s5_break.jn": `
@verify("contracts")
fn break_exit() -> i64
    ensures result >= 10
{
    var i: i64 = 0
    while i < 10
        invariant 0 <= i && i <= 10
    {
        if i == 5 {
            break
        }
        i += 1
    }
    return i
}
`,
    }, "s5_break.jn");
    assert.equal(res.status, 1);
    const g = findGoal(res.report, "fn_ensures", "falsified");
    assert.ok(g !== undefined);
    assert.equal(g.counterexample?.stateAtGoal?.i ?? g.counterexample?.inputs?.i, "5");
  });

  test("正反例 S6：Havoc 后重注入标量值域范围（i8 值域防假反例、保真溢出）", () => {
    const resPos = runVerify({
      "s6_range.jn": `
@verify("contracts")
fn havoc_i8_range(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result >= -128 && result <= 127
{
    var x: i8 = 0
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        if x < 100 {
            x += 1
        }
        i += 1
    }
    return x.as<i64>()
}
`,
    }, "s6_range.jn");
    assert.equal(resPos.status, 0, resPos.stdout + resPos.stderr);
  });

  test("正反例 S7：isize 64 位通过 / --target-bits=32 溢出反例 + 32 位前置类型检查拦截", () => {
    const src = `
@verify("panic_free")
fn double_two_billion() -> isize {
    val x: isize = 2000000000
    return x + x
}
`;
    const r64 = runVerify({ "s7.jn": src }, "s7.jn", ["--target-bits=64"]);
    assert.equal(r64.status, 0, "64 位下 2000000000 + 2000000000 不溢出");
    assert.equal(r64.report?.targetBits, 64);

    const r32 = runVerify({ "s7.jn": src }, "s7.jn", ["--target-bits=32"]);
    assert.equal(r32.status, 1, "32 位下 2000000000 + 2000000000 必溢出");
    assert.equal(r32.report?.targetBits, 32);
    assert.ok(findGoal(r32.report, "arith_overflow", "falsified") !== undefined);

    const r32TypeErr = runVerify({
      "s7_type.jn": `
@verify("panic_free")
fn bad_widen(x: i64) -> isize {
    val y: isize = x
    return y
}
`,
    }, "s7_type.jn", ["--target-bits=32"]);
    assert.equal(r32TypeErr.status, 1, "32 位下 i64 -> isize 必由前置检查报 E0345");
    assert.equal(r32TypeErr.report?.status, "static_error");
  });

  test("负例 S8：@verify 内 static/raw 拒绝；语句级 @trusted 写入变量后断言旧值必证伪并记 TCB", () => {
    const rStatic = runVerify({
      "s8_static.jn": `
@tls static G: i64 = 1

@verify("contracts")
fn read_g() -> i64 {
    return G
}
`,
    }, "s8_static.jn");
    assert.equal(rStatic.status, 1);

    const rTrustedStmt = runVerify({
      "s8_trusted_stmt.jn": `
@verify("contracts")
fn trusted_clobber() -> i64
    ensures result == 1
{
    var x: i64 = 1
    @trusted("external update")
    x = 2
    return x
}
`,
    }, "s8_trusted_stmt.jn");
    assert.equal(rTrustedStmt.status, 1, "语句级 @trusted 必须 havoc 写入集，断言旧值 1 必证伪");
    assert.ok(findGoal(rTrustedStmt.report, "fn_ensures", "falsified") !== undefined);
    const tcb = rTrustedStmt.report?.tcb_assumptions as readonly { kind: string }[] | undefined;
    assert.ok(Array.isArray(tcb) && tcb.some((e) => e.kind === "trusted_stmt"), "必须记入 tcb_assumptions");
  });

  test("负例 S10：for continue 跳步变体（x12）必在 i == 4 步进至 5 处证伪 invariant", () => {
    const res = runVerify({
      "s10_for_cont.jn": `
@verify("contracts")
fn for_cont_skip() -> i64 {
    var acc: i64 = 0
    for i in 0..10
        invariant i != 5
    {
        if i == 4 {
            continue
        }
        acc += 1
    }
    return acc
}
`,
    }, "s10_for_cont.jn");
    assert.equal(res.status, 1);
    assert.ok(findGoal(res.report, "loop_inv_inductive", "falsified") !== undefined);
  });

  test("负例：移位越界（64 / -1 必证伪）", () => {
    const r64 = runVerify({
      "shift_64.jn": `
@verify("panic_free")
fn bad_shl_64() -> i64 {
    val a: i64 = 1
    val k: i64 = 64
    return a << k
}
`,
    }, "shift_64.jn");
    assert.equal(r64.status, 1);
    assert.ok(findGoal(r64.report, "shift_bounds", "falsified") !== undefined);

    const rNeg = runVerify({
      "shift_neg.jn": `
@verify("panic_free")
fn bad_shl_neg() -> i64 {
    val a: i64 = 1
    val k: i64 = -1
    return a << k
}
`,
    }, "shift_neg.jn");
    assert.equal(rNeg.status, 1);
    assert.ok(findGoal(rNeg.report, "shift_bounds", "falsified") !== undefined);
  });

  test("负例：带标签 continue :outer（x8）与浮点 f64 必报 FV_UNSUPPORTED_CONSTRUCT（退出码 1）", () => {
    const rLbl = runVerify({
      "x8_lbl.jn": `
@verify("contracts")
fn labeled() -> i64 {
    var total: i64 = 0
    :outer for i in 0..3 {
        for j in 0..3 {
            if j == 1 {
                continue :outer
            }
            total += 1
        }
    }
    return total
}
`,
    }, "x8_lbl.jn");
    assert.equal(rLbl.status, 1);
    assert.equal(rLbl.report?.status, "unsupported");
    assert.ok(JSON.stringify(rLbl.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rFloat = runVerify({
      "float_neg.jn": `
@verify("contracts")
fn use_float(x: f64) -> f64 {
    return x
}
`,
    }, "float_neg.jn");
    assert.equal(rFloat.status, 1);
    assert.equal(rFloat.report?.status, "unsupported");
    assert.ok(JSON.stringify(rFloat.report).includes("FV_UNSUPPORTED_CONSTRUCT"));
  });

  // =========================================================================
  // 四、返工回归锁：缺陷 A（ensures 形参作用域）、缺陷 B（@trusted 表达式副作用）
  //     与变异锁 MB / MF / MG
  // =========================================================================

  test("缺陷 A 反例锁：ensures 形参名不得被返回点内层同名局部变量遮蔽劫持（只读/mut/异型/.jni 配对）", () => {
    const rRo = runVerify({
      "shadow_ro.jn": `
@verify("contracts")
fn f(x: i64) -> i64
    requires x == 1
    ensures result == x
{
    if true {
        val x: i64 = 2
        return x
    }
    return x
}
`,
    }, "shadow_ro.jn");
    assert.equal(rRo.status, 1, "只读形参被内层 val x 遮蔽时 ensures result == x 绝不能判证毕");
    assert.equal(rRo.report?.status, "unsupported");
    assert.ok(JSON.stringify(rRo.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rMut = runVerify({
      "shadow_mut.jn": `
@verify("contracts")
fn f(mut x: i64) -> i64
    requires x == 1
    ensures x == 2
{
    x = 7
    if true {
        val x: i64 = 2
        return 0
    }
    return 0
}
`,
    }, "shadow_mut.jn");
    assert.equal(rMut.status, 1, "mut 形参被内层 val x 遮蔽时 ensures x == 2 绝不能判证毕");
    assert.equal(rMut.report?.status, "unsupported");
    assert.ok(JSON.stringify(rMut.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rBoolShadow = runVerify({
      "shadow_bool.jn": `
@verify("contracts")
fn f(x: i64) -> i64
    requires x == 1
    ensures result == x
{
    if true {
        val x: bool = true
        return 1
    }
    return x
}
`,
    }, "shadow_bool.jn");
    assert.equal(rBoolShadow.status, 1, "异型内层遮蔽（D474 未裁定前）必须失败关闭，绝不判证毕");
    assert.equal(rBoolShadow.report?.status, "unsupported");
    assert.ok(JSON.stringify(rBoolShadow.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rJni = runVerify({
      "shadow_pair.jni": [
        "```jenny_decl",
        "module shadow_pair",
        "",
        '@verify("contracts")',
        "pub fn bump(mut x: i64) -> i64",
        "    requires x == 1",
        "    ensures x == 2",
        "```",
      ].join("\n"),
      "shadow_pair.jn": `
module shadow_pair

pub fn bump(mut x: i64) -> i64 {
    x = 9
    if x > 0 {
        val x: i64 = 2
        return 0
    }
    return 0
}
`,
    }, "shadow_pair.jn");
    assert.equal(rJni.status, 1, "配对 .jni ensures 不得被 .jn 返回点内层遮蔽劫持");
    assert.equal(rJni.report?.status, "unsupported");
    assert.ok(JSON.stringify(rJni.report).includes("FV_UNSUPPORTED_CONSTRUCT"));
  });

  test("缺陷 B 反例锁：语句级 @trusted 赋值/var/val/复合赋值右侧含调用必失败关闭，纯标量赋值放行", () => {
    const rAssign = runVerify({
      "trusted_assign_call.jn": `
fn g(mut y: i64) -> i64 {
    y = 42
    return 1
}

@verify("contracts")
fn f() -> i64
    ensures result == 0
{
    var x: i64 = 0
    var z: i64 = 0
    @trusted("ext")
    z = g(mut x)
    return x
}
`,
    }, "trusted_assign_call.jn");
    assert.equal(rAssign.status, 1, "@trusted z = g(mut x) 绝不能判证毕");
    assert.notEqual(rAssign.report?.status, "verified");
    assert.ok(JSON.stringify(rAssign.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rVar = runVerify({
      "trusted_var_call.jn": `
fn g(mut y: i64) -> i64 {
    y = 42
    return 1
}

@verify("contracts")
fn f() -> i64
    ensures result == 0
{
    var x: i64 = 0
    @trusted("ext")
    var w: i64 = g(mut x)
    return x
}
`,
    }, "trusted_var_call.jn");
    assert.equal(rVar.status, 1, "@trusted var w = g(mut x) 绝不能判证毕");
    assert.notEqual(rVar.report?.status, "verified");
    assert.ok(JSON.stringify(rVar.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rCompound = runVerify({
      "trusted_compound_call.jn": `
fn g(mut y: i64) -> i64 {
    y = 42
    return 1
}

@verify("contracts")
fn f() -> i64
    ensures result == 0
{
    var x: i64 = 0
    var z: i64 = 0
    @trusted("ext")
    z += g(mut x)
    return x
}
`,
    }, "trusted_compound_call.jn");
    assert.equal(rCompound.status, 1, "@trusted z += g(mut x) 绝不能判证毕");
    assert.notEqual(rCompound.report?.status, "verified");
    assert.ok(JSON.stringify(rCompound.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rPlain = runVerify({
      "trusted_plain_ok.jn": `
@verify("contracts")
fn f() -> i64
    ensures result == 0
{
    var x: i64 = 0
    var z: i64 = 1
    @trusted("pure local write")
    z = z + 1
    return x
}
`,
    }, "trusted_plain_ok.jn");
    assert.equal(rPlain.status, 0, "@trusted 纯标量写 z 不应影响未写入变量 x");
    assert.equal(rPlain.report?.status, "verified");
  });

  test("变异锁 MB：BitVec 档无符号 u64 比较（x < 2^63）不得退化为有符号空真", () => {
    const res = runVerify({
      "mb_bv_ucmp.jn": `
@verify("contracts")
fn bv_ucmp(x: u64) -> u64
    requires x < 9223372036854775808
    ensures result == 0
{
    return x | 0
}
`,
    }, "mb_bv_ucmp.jn");
    assert.equal(res.status, 1, "u64 x < 2^63 存在反例 x = 1，必须证伪");
    assert.equal(res.report?.status, "falsified");
    assert.equal(getFns(res.report)[0]?.encoding, "bitvec");
    assert.ok(findGoal(res.report, "fn_ensures", "falsified") !== undefined);
  });

  test("变异锁 MF：void 函数自然落尾必须检查 ensures", () => {
    const res = runVerify({
      "mf_void_fallthrough.jn": `
@verify("contracts")
fn g(mut x: i64)
    ensures x == 1
{
    x = 2
}
`,
    }, "mf_void_fallthrough.jn");
    assert.equal(res.status, 1, "void 函数自然落尾未满足 ensures 必须证伪");
    assert.equal(res.report?.status, "falsified");
    assert.ok(findGoal(res.report, "fn_ensures", "falsified") !== undefined);
  });

  test("变异锁 MG：半开 for 隐含不变式 i <= hi 不得收紧为 i < hi 导致退出边空真", () => {
    const res = runVerify({
      "mg_for_exit.jn": `
@verify("full")
fn f(n: i64) -> i64
    requires n >= 0 && n <= 100
    ensures result == n + 1
{
    var c: i64 = 0
    for i in 0..n
        invariant c == i && 0 <= i && i <= n
    {
        c += 1
    }
    return c
}
`,
    }, "mg_for_exit.jn");
    assert.equal(res.status, 1, "半开 for 退出后 c == n，ensures result == n + 1 必须证伪");
    assert.equal(res.report?.status, "falsified");
    assert.ok(findGoal(res.report, "fn_ensures", "falsified") !== undefined);
  });

  // ==========================================================================
  // FVM-3a 真实 Z3 正反例与健全性变异锁
  // ==========================================================================

  test("FVM-3a 正例 1：配对 .jni/.jn @verify struct invariant（构造/pub 读改/mut self/own self/返回值/嵌套元组与 T?）", () => {
    const res = runVerify({
      "counter.jni": `
\`\`\`jenny_decl
module counter

@verify("contracts")
pub struct BoundedCounter {
    cur: i64
    cap: i64
    invariant self.cur >= 0 && self.cur <= self.cap
    invariant {
        self.cap >= 0
        self.cap <= 1000
    }
}

impl BoundedCounter {
    pub fn make(cap: i64) -> BoundedCounter
        requires cap >= 0 && cap <= 1000
        ensures result.cur == 0 && result.cap == cap
    pub fn value(self) -> i64
        ensures result == self.cur && result >= 0 && result <= 1000
    pub fn inc(mut self)
        requires self.cur < self.cap
        ensures self.cur == old(self.cur) + 1 && self.cap == old(self.cap)
    pub fn reset_into(own self) -> BoundedCounter
        ensures result.cur == 0
}

@verify("contracts")
pub fn bump_pair(mut c: BoundedCounter) -> (BoundedCounter, i64)?
    requires c.cur < c.cap
    ensures match result {
        some((out_c, v)) -> v >= 1 && out_c.cur == v
        null -> false
    }
\`\`\`
`,
      "counter.jn": `
module counter

impl BoundedCounter {
    fn make(cap: i64) -> BoundedCounter {
        return BoundedCounter { cur: 0, cap: cap }
    }
    fn value(self) -> i64 {
        return self.cur
    }
    fn inc(mut self) {
        self.cur += 1
    }
    fn reset_into(own self) -> BoundedCounter {
        return BoundedCounter { cur: 0, cap: self.cap }
    }
}

fn bump_pair(mut c: BoundedCounter) -> (BoundedCounter, i64)? {
    c.inc()
    val v: i64 = c.value()
    val res: BoundedCounter = BoundedCounter { cur: v, cap: c.cap }
    return (res, v)
}
`,
    }, "counter.jn");
    assert.equal(res.status, 0, `配对 @verify struct 应全部证毕: ${res.stdout}\n${res.stderr}`);
    assert.equal(res.report?.status, "verified");
    assert.ok(getFns(res.report).length >= 5);
  });

  test("FVM-3a 正例 2：enum + match 守卫 + T? if is/guard is/&& 绑定传递/?? 短路 + 元组/struct 解构 + 嵌套字段写 + 泛型 struct", () => {
    const res = runVerify({
      "agg_pos.jn": `
struct Inner {
    a: i64
    b: i64
}
struct Outer {
    inn: Inner
    tag: i64 = 7
}
struct Box<T> {
    v: T
}
type AliasBox = Box<i64>
enum Shape {
    Unit
    Pair(i64, i64)
    Rect { w: i64, h: i64 }
}

@verify("contracts")
fn test_agg(o: i64?, s: Shape, b: AliasBox, p: (i64, i64)) -> i64
    requires b.v >= 0 && b.v <= 100 && p.p0 >= 0 && p.p0 <= 100 && p.p1 >= 0 && p.p1 <= 100
    ensures result >= 0
{
    val (x, y) = p
    val Box { v } = b
    var out: Outer = Outer { inn: Inner { a: x, b: y } }
    out.inn.a = 5
    out.inn.b += 1
    val eq_ok: bool = out.inn == Inner { a: 5, b: y + 1 }
    val tag_ok: bool = out.tag == 7
    val safe_div: i64 = if o is some(d) && d > 0 && d <= 100 { 100 / d } else { 0 }
    val fallback: i64 = o ?? (100 / 2)
    val shaped: i64 = match s {
        Shape.Unit -> 0
        Shape.Pair(a, b2) if a >= 0 && a <= 50 && b2 >= 0 && b2 <= 50 -> a + b2
        Shape.Pair(_, _) -> 1
        Shape.Rect { w, h } if w >= 0 && w <= 50 && h >= 0 && h <= 50 -> w + h
        Shape.Rect { w: _, h: _ } -> 2
    }
    guard eq_ok && tag_ok else {
        return 0
    }
    if fallback >= 0 && fallback <= 100 {
        return safe_div + shaped + v + out.inn.a
    }
    return safe_div + shaped + v
}
`,
    }, "agg_pos.jn");
    assert.equal(res.status, 0, `聚合体正例应证毕: ${res.stdout}\n${res.stderr}`);
    assert.equal(res.report?.status, "verified");
  });

  test("FVM-3a 正例 3：char Unicode 标量值域、纯标量方法、BitVec 档混合与 S6 Havoc 保域", () => {
    const res = runVerify({
      "char_pos.jn": `
struct CharBox {
    ch: char
}

@verify("full")
fn char_domain_ok(c: char, box_c: CharBox, n: i64) -> u32
    requires n >= 0 && n <= 10
    ensures !(result >= 55296 && result <= 57343) && result <= 1114111
{
    var cur: char = c
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
        decreases n - i
    {
        if cur.is_ascii_digit() {
            cur = 'A'
        } else {
            cur = box_c.ch
        }
        i += 1
    }
    val len: isize = cur.len_utf8()
    val from_surrogate: char? = char.from_u32(55296)
    if from_surrogate is some(_) {
        // 代理项 0xD800 不可达
        return 1 / 0
    }
    if len >= 1 && len <= 4 {
        return cur.as<u32>()
    }
    return 1 / 0
}

@verify("contracts")
fn char_bitvec_ok(c: char) -> u32
    ensures result <= 1114111 && !(result >= 55296 && result <= 57343)
{
    val u: u32 = c.as<u32>()
    val masked: u32 = u & 2097151
    return masked
}
`,
    }, "char_pos.jn");
    assert.equal(res.status, 0, `char 正例与 S6 保域应证毕: ${res.stdout}\n${res.stderr}`);
    assert.equal(res.report?.status, "verified");
    assert.equal(getFns(res.report).find((f) => f.name === "char_bitvec_ok")?.encoding, "bitvec");
  });

  test("FVM-3a 正例 4：BitVec 调用方重译 Int 被调方契约 + 私有助手有界内联（深度 1..4、早退 return、mut 写回）", () => {
    const res = runVerify({
      "calls_pos.jn": `
@verify("contracts")
pub fn clamp_pos(x: i64) -> i64
    requires x >= 0
    ensures result >= 0 && result <= 100
{
    if x > 100 {
        return 100
    }
    return x
}

@verify("contracts")
pub fn bv_caller(x: i64) -> i64
    requires x >= 0 && x <= 1000
    ensures result >= 0 && result <= 100
{
    val aligned: i64 = x & 255
    return clamp_pos(aligned)
}

fn step_mut(mut acc: i64, d: i64) -> i64 {
    if d <= 0 {
        return 0
    }
    acc += d
    return acc
}

fn d4(x: i64) -> i64 { return x + 1 }
fn d3(x: i64) -> i64 { return d4(x) }
fn d2(x: i64) -> i64 { return d3(x) }
fn d1(x: i64) -> i64 { return d2(x) }

@verify("contracts")
fn inline_caller(x: i64) -> i64
    requires x >= 0 && x <= 50
    ensures result == x + 11
{
    var a: i64 = x
    val r: i64 = step_mut(mut a, 10)
    val y: i64 = d1(r)
    return y
}
`,
    }, "calls_pos.jn");
    assert.equal(res.status, 0, `跨档契约重译与有界内联应证毕: ${res.stdout}\n${res.stderr}`);
    assert.equal(res.report?.status, "verified");
    assert.equal(getFns(res.report).find((f) => f.name === "bv_caller")?.encoding, "bitvec");
    const tcb = res.report?.tcb as { readonly inlinedHelpers?: readonly unknown[]; readonly total?: number } | undefined;
    assert.ok(tcb !== undefined && (tcb.inlinedHelpers?.length ?? 0) >= 5, "应记录 5 条有界内联展开");
    assert.equal(tcb?.total, 0, "全部被调方均已证毕或内联，TCB 应为 0");
  });

  test("FVM-3a 负例锁 S3：循环内经 mut 自由助手与 mut self 方法修改外层变量，外层 invariant 假定不变必证伪", () => {
    const rFree = runVerify({
      "s3_mut_helper.jn": `
@verify("contracts")
pub fn bump(mut v: i64)
    requires v < 1000
    ensures v == old(v) + 1
{
    v += 1
}

@verify("contracts")
fn bad_loop(n: i64) -> i64
    requires n >= 1 && n <= 10
    ensures result == 0
{
    var x: i64 = 0
    var i: i64 = 0
    while i < n
        invariant x == 0 && 0 <= i && i <= n
    {
        bump(mut x)
        i += 1
    }
    return x
}
`,
    }, "s3_mut_helper.jn");
    assert.equal(rFree.status, 1, "循环内 mut 自由助手改 x，invariant x == 0 必证伪");
    assert.equal(rFree.report?.status, "falsified");
    assert.ok(findGoal(rFree.report, "loop_inv_inductive", "falsified") !== undefined);

    const rMethod = runVerify({
      "s3_mut_self.jn": `
struct Boxed {
    v: i64
}
impl Boxed {
    @verify("contracts")
    pub fn add_one(mut self)
        requires self.v < 1000
        ensures self.v == old(self.v) + 1
    {
        self.v += 1
    }
}
@verify("contracts")
fn bad_method_loop(n: i64) -> i64
    requires n >= 1 && n <= 10
    ensures result == 0
{
    var b: Boxed = Boxed { v: 0 }
    var i: i64 = 0
    while i < n
        invariant b.v == 0 && 0 <= i && i <= n
    {
        b.add_one()
        i += 1
    }
    return b.v
}
`,
    }, "s3_mut_self.jn");
    assert.equal(rMethod.status, 1, "循环内 mut self 方法改 b，invariant b.v == 0 必证伪");
    assert.equal(rMethod.report?.status, "falsified");
    assert.ok(findGoal(rMethod.report, "loop_inv_inductive", "falsified") !== undefined);

    const rNestedField = runVerify({
      "s3_mut_nested.jn": `
pub struct Inn {
    v: i64
}
pub struct Out {
    inn: Inn
}
@verify("contracts")
pub fn inc_inn(mut x: Inn)
    requires x.v < 1000
    ensures x.v == old(x.v) + 1
{
    x.v += 1
}
@verify("contracts")
fn bad_nested_loop(n: i64) -> i64
    requires n >= 1 && n <= 10
    ensures result == 0
{
    var o: Out = Out { inn: Inn { v: 0 } }
    var i: i64 = 0
    while i < n
        invariant o.inn.v == 0 && 0 <= i && i <= n
    {
        inc_inn(mut o.inn)
        i += 1
    }
    return o.inn.v
}
`,
    }, "s3_mut_nested.jn");
    assert.equal(rNestedField.status, 1, "循环内 mut 嵌套字段实参 o.inn 被修改，外层 invariant 必证伪");
    assert.equal(rNestedField.report?.status, "falsified");
    assert.ok(findGoal(rNestedField.report, "loop_inv_inductive", "falsified") !== undefined);
  });

  test("FVM-3a 负例锁 S8 (x13)：私有方法入口绝不自动假设 struct invariant（中途打破不变式防循环论证）", () => {
    const res = runVerify({
      "x13_priv_no_assume.jn": `
@verify("contracts")
struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
impl Pair {
    @verify("contracts")
    fn width(self) -> i64
        requires self.hi >= -1000 && self.hi <= 1000 && self.lo >= -1000 && self.lo <= 1000
        ensures result >= 0
    {
        return self.hi - self.lo
    }
}
`,
    }, "x13_priv_no_assume.jn");
    assert.equal(res.status, 1, "私有方法 width(self) 不得假设 self.lo <= self.hi，ensures result >= 0 必证伪");
    assert.equal(res.report?.status, "falsified");
    assert.ok(findGoal(res.report, "fn_ensures", "falsified") !== undefined);
  });

  test("FVM-3a 负例锁 S8 (x16)：含 pub 字段的 @verify struct（含 .jni 标 pub / .jn 省略）必失败关闭", () => {
    const rSingle = runVerify({
      "x16_pub.jn": `
@verify("contracts")
struct Span2 {
    pub lo: i64
    pub hi: i64
    invariant self.lo <= self.hi
}
impl Span2 {
    pub fn width(self) -> i64
        ensures result >= 0
    {
        return self.hi - self.lo
    }
}
`,
    }, "x16_pub.jn");
    assert.equal(rSingle.status, 1, "含 pub 字段的 @verify struct 必失败关闭");
    assert.equal(rSingle.report?.status, "unsupported");
    assert.ok(JSON.stringify(rSingle.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rPaired = runVerify({
      "x16_pair.jni": `
\`\`\`jenny_decl
module x16_pair
@verify("contracts")
pub struct SpanP {
    pub lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
impl SpanP {
    pub fn width(self) -> i64
        ensures result >= 0
}
\`\`\`
`,
      "x16_pair.jn": `
module x16_pair
impl SpanP {
    pub fn width(self) -> i64 {
        return self.hi - self.lo
    }
}
`,
    }, "x16_pair.jn");
    assert.equal(rPaired.status, 1, "配对 .jni 标 pub、.jn 省略时仍必拦截 x16");
    assert.equal(rPaired.report?.status, "unsupported");
    assert.ok(JSON.stringify(rPaired.report).includes("FV_UNSUPPORTED_CONSTRUCT"));
  });

  test("FVM-3a 负例锁 S8 (模块内 pub 调用点 + 构造点 + pub 全出口 + 未标 @verify 构造器覆盖)", () => {
    // 1. 模块内 pub 调 pub：临时写坏不变式后调用另一 pub fn，调用点必证伪 struct_invariant
    const rPubCall = runVerify({
      "s8_pub_call.jn": `
@verify("contracts")
pub struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
impl Pair {
    pub fn width(self) -> i64
        requires self.hi - self.lo <= 1000
        ensures result >= 0
    {
        return self.hi - self.lo
    }
    pub fn broken_mid_call(mut self) -> i64
        requires self.lo >= 0 && self.hi <= 500
        ensures self.lo == self.hi
    {
        self.lo = self.hi + 1
        val w: i64 = self.width()
        self.lo = self.hi
        return w
    }
}
`,
    }, "s8_pub_call.jn");
    assert.equal(rPubCall.status, 1, "临时写坏不变式后调用同模块 pub 方法，调用点必证伪 struct_invariant");
    assert.equal(rPubCall.report?.status, "falsified", `rPubCall: ${JSON.stringify(rPubCall.report)}`);
    assert.ok(findGoal(rPubCall.report, "struct_invariant", "falsified") !== undefined);

    // 2. 非接收者 mut s: S 出口破坏不变式
    const rMutParamExit = runVerify({
      "s8_mut_param.jn": `
@verify("contracts")
pub struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
@verify("contracts")
pub fn break_param(mut p: Pair)
    requires p.hi < 1000
    ensures p.hi == old(p.hi)
{
    p.lo = p.hi + 1
}
`,
    }, "s8_mut_param.jn");
    assert.equal(rMutParamExit.status, 1, "pub fn 出口非接收者 mut s: S 破坏不变式必证伪");
    assert.equal(rMutParamExit.report?.status, "falsified", `rMutParamExit: ${JSON.stringify(rMutParamExit.report)}`);
    assert.ok(findGoal(rMutParamExit.report, "struct_invariant", "falsified") !== undefined);

    // 3. own self -> S 与返回 (S, i64) / S? 破坏不变式
    const rRetWrap = runVerify({
      "s8_ret_wrap.jn": `
@verify("contracts")
pub struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
impl Pair {
    pub fn bad_own(own self) -> Pair {
        return Pair { lo: 10, hi: 0 }
    }
}
@verify("contracts")
pub fn bad_ret_tuple() -> (Pair, i64)? {
    val p: Pair = Pair { lo: 5, hi: 1 }
    return (p, 1)
}
`,
    }, "s8_ret_wrap.jn");
    assert.equal(rRetWrap.status, 1, "own self -> S 与返回 (S, i64)? 破坏不变式必证伪");
    assert.equal(rRetWrap.report?.status, "falsified", `rRetWrap: ${JSON.stringify(rRetWrap.report)}`);
    assert.ok(findGoal(rRetWrap.report, "struct_invariant", "falsified") !== undefined);

    // 4. 第 0 步确认项 2 锁：同模块未标 @verify 的 pub 自由函数构造破坏不变式的 S，整体绝不得为 verified
    const rUnannotatedCtor = runVerify({
      "s8_unannotated_ctor.jn": `
@verify("contracts")
pub struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
pub fn bad_free_ctor() -> Pair {
    return Pair { lo: 10, hi: 0 }
}
`,
    }, "s8_unannotated_ctor.jn");
    assert.equal(rUnannotatedCtor.status, 1, "同模块未标 @verify 的 pub 自由函数构造非法 S，整体绝不得 verified");
    assert.notEqual(rUnannotatedCtor.report?.status, "verified");
    assert.ok(findGoal(rUnannotatedCtor.report, "struct_invariant", "falsified") !== undefined);
  });

  test("FVM-3a 负例锁 S6 (char) + 补充 1 (Trait 继承 requires) + 补充 3 (panic_free 跨档 TCB) + 跨档 TCB/互递归/超深内联", () => {
    // 1. S6 char 反例：断言 c.as<u32>() <= 0xFFFF 必证伪（合法非 BMP 标量如 0x10000）
    const rCharSat = runVerify({
      "s6_char_sat.jn": `
@verify("contracts")
fn bad_bmp(c: char) -> u32
    ensures result <= 65535
{
    return c.as<u32>()
}
`,
    }, "s6_char_sat.jn");
    assert.equal(rCharSat.status, 1, "char 可取 U+10000..U+10FFFF，断言 <= 65535 必证伪");
    assert.equal(rCharSat.report?.status, "falsified");
    assert.ok(findGoal(rCharSat.report, "fn_ensures", "falsified") !== undefined);

    // 2. 第 0 步补充 1 锁：trait 方法声明 requires x > 0，impl 不写契约，调用方传 0 必证伪 callee_requires
    const rTraitReq = runVerify({
      "trait_req_lock.jn": `
struct Worker {
    id: i64
}
trait Runner {
    fn run(self, x: i64) -> i64
        requires x > 0
}
impl Runner for Worker {
    fn run(self, x: i64) -> i64 {
        return x
    }
}
@verify("contracts")
fn bad_caller(w: Worker) -> i64 {
    return w.run(0)
}
`,
    }, "trait_req_lock.jn");
    assert.equal(rTraitReq.status, 1, "trait 继承的 requires x > 0 在调用方传 0 时必证伪 callee_requires");
    assert.equal(rTraitReq.report?.status, "falsified");
    assert.ok(findGoal(rTraitReq.report, "callee_requires", "falsified") !== undefined);

    // 3. 跨档组合 TCB：full 调 contracts / panic_free / @trusted 精确记账
    const rTcb = runVerify({
      "cross_tcb.jn": `
@verify("contracts")
pub fn g_contracts(x: i64) -> i64
    requires x >= 0
    ensures result >= 0
{
    return x
}

@verify("panic_free")
pub fn g_pf(x: i64) -> i64
    requires x >= 0
    ensures result >= 0
{
    return x
}

@trusted("manual audit")
pub fn g_trusted(x: i64) -> i64
    requires x >= 0
    ensures result >= 0
{
    return x
}

@verify("full")
pub fn f_full(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result >= 0
{
    val a: i64 = g_contracts(x)
    val b: i64 = g_pf(x)
    val c: i64 = g_trusted(x)
    if a <= 100 && b <= 100 && c <= 100 {
        return a + b + c
    }
    return 0
}
`,
    }, "cross_tcb.jn", ["--tcb-report"]);
    assert.equal(rTcb.status, 0, `跨档组合正例应通过并精确记 TCB: ${rTcb.stdout}\n${rTcb.stderr}`);
    const tcb = rTcb.report?.tcb as {
      readonly trustedFnCount: number;
      readonly unverifiedEnsuresCount: number;
      readonly assumesTerminationCount: number;
    };
    assert.equal(tcb.trustedFnCount, 1, "g_trusted 记 1 条 trusted_fn");
    assert.equal(tcb.unverifiedEnsuresCount, 2, "g_pf 与 g_trusted 各记 1 条 unverified_ensures，g_contracts 证毕免记");
    assert.equal(tcb.assumesTerminationCount, 3, "g_contracts/g_pf/g_trusted 均未证 full 停机，共记 3 条 assumes_termination");

    // 4. 第 0 步补充 3 锁：panic_free 调用方调 contracts 已证毕的 pub 方法（含不变式 struct 参数）必须记 unverified_ensures
    const rPfInvTcb = runVerify({
      "pf_inv_tcb.jn": `
@verify("contracts")
pub struct Pos {
    v: i64
    invariant self.v > 0
}
impl Pos {
    pub fn get(self) -> i64
        ensures result > 0
    {
        return self.v
    }
}
@verify("panic_free")
fn pf_caller(p: Pos) -> i64 {
    val d: i64 = p.get()
    return 100 / d
}
`,
    }, "pf_inv_tcb.jn", ["--tcb-report"]);
    assert.equal(rPfInvTcb.status, 0, `panic_free 调用方应通过且记录 TCB: ${rPfInvTcb.stdout}\n${rPfInvTcb.stderr}`);
    const pfTcb = rPfInvTcb.report?.tcb as { readonly unverifiedEnsuresCount: number };
    assert.ok(pfTcb.unverifiedEnsuresCount >= 1, "panic_free 调用方未检调用点 struct_invariant，assume 被调方 ensures 必须记 unverified_ensures");
    const pfStructs = rPfInvTcb.report?.structs as readonly { readonly name: string; readonly status: string; readonly omittedFunctions: readonly string[] }[] | undefined;
    assert.equal(pfStructs?.[0]?.status, "partial", "pf_caller 仅跑在 panic_free < contracts 时，@verify struct Pos 必标 partial");

    // 5. CLI 级互递归与超深内联失败关闭
    const rMutualCli = runVerify({
      "mutual_cli.jn": `
@verify("contracts")
fn f_a(n: i64) -> i64 { if n <= 0 { return 0 }; return f_b(n - 1) }
@verify("contracts")
fn f_b(n: i64) -> i64 { if n <= 0 { return 0 }; return f_a(n - 1) }
`,
    }, "mutual_cli.jn");
    assert.equal(rMutualCli.status, 1);
    assert.equal(rMutualCli.report?.status, "unsupported");
    assert.ok(JSON.stringify(rMutualCli.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rDepth5Cli = runVerify({
      "depth5_cli.jn": `
fn k5(x: i64) -> i64 { return x + 1 }
fn k4(x: i64) -> i64 { return k5(x) }
fn k3(x: i64) -> i64 { return k4(x) }
fn k2(x: i64) -> i64 { return k3(x) }
fn k1(x: i64) -> i64 { return k2(x) }
@verify("contracts")
fn top5(x: i64) -> i64 requires x >= 0 && x <= 10 { return k1(x) }
`,
    }, "depth5_cli.jn");
    assert.equal(rDepth5Cli.status, 1);
    assert.equal(rDepth5Cli.report?.status, "unsupported");
    assert.ok(JSON.stringify(rDepth5Cli.report).includes("FV_UNSUPPORTED_CONSTRUCT"));
  });

  test("FVM-3a 健全性锁 H01/H01b：外层聚合体（struct/tuple/T?/enum/泛型/@operator）分量含自定义 Eq 必失败关闭，纯自动合成 Eq 正例证毕", () => {
    const innerEqPrelude = `
struct Inner {
    x: i64
}
impl Eq for Inner {
    fn eq(self, other: Inner) -> bool {
        return true
    }
}
`;
    // 1. 外层结构体 Outer { i: Inner }
    const rStruct = runVerify({
      "h01_struct.jn": `${innerEqPrelude}
struct Outer {
    i: Inner
}
@verify("contracts")
fn eq_outer() -> bool
    ensures result == false
{
    val a: Outer = Outer { i: Inner { x: 1 } }
    val b: Outer = Outer { i: Inner { x: 2 } }
    return a == b
}
`,
    }, "h01_struct.jn");
    assert.equal(rStruct.status, 1, `Outer{i: Inner} == 必退出码 1: ${JSON.stringify(rStruct.report)}`);
    assert.notEqual(rStruct.report?.status, "verified");
    assert.equal(rStruct.report?.status, "unsupported");
    assert.ok(JSON.stringify(rStruct.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    // 2. 外层元组 (Inner, i64)
    const rTuple = runVerify({
      "h01_tuple.jn": `${innerEqPrelude}
@verify("contracts")
fn eq_tuple() -> bool
    ensures result == false
{
    val a: (Inner, i64) = (Inner { x: 1 }, 0)
    val b: (Inner, i64) = (Inner { x: 2 }, 0)
    return a == b
}
`,
    }, "h01_tuple.jn");
    assert.equal(rTuple.status, 1, `(Inner, i64) == 必退出码 1: ${JSON.stringify(rTuple.report)}`);
    assert.notEqual(rTuple.report?.status, "verified");
    assert.equal(rTuple.report?.status, "unsupported");
    assert.ok(JSON.stringify(rTuple.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    // 3. 外层可空 Inner?
    const rNullable = runVerify({
      "h01_nullable.jn": `${innerEqPrelude}
@verify("contracts")
fn eq_nullable() -> bool
    ensures result == false
{
    val a: Inner? = Inner { x: 1 }
    val b: Inner? = Inner { x: 2 }
    return a == b
}
`,
    }, "h01_nullable.jn");
    assert.equal(rNullable.status, 1, `Inner? == 必退出码 1: ${JSON.stringify(rNullable.report)}`);
    assert.notEqual(rNullable.report?.status, "verified");
    assert.equal(rNullable.report?.status, "unsupported");
    assert.ok(JSON.stringify(rNullable.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    // 4. 外层枚举载荷 E.A(Inner)
    const rEnum = runVerify({
      "h01_enum.jn": `${innerEqPrelude}
enum E {
    A(Inner)
    B(i64)
}
@verify("contracts")
fn eq_enum() -> bool
    ensures result == false
{
    val a: E = E.A(Inner { x: 1 })
    val b: E = E.A(Inner { x: 2 })
    return a == b
}
`,
    }, "h01_enum.jn");
    assert.equal(rEnum.status, 1, `E.A(Inner) == 必退出码 1: ${JSON.stringify(rEnum.report)}`);
    assert.notEqual(rEnum.report?.status, "verified");
    assert.equal(rEnum.report?.status, "unsupported");
    assert.ok(JSON.stringify(rEnum.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    // 5. 泛型实例化 Box<Inner> 与 @operator("==") 分量
    const rGeneric = runVerify({
      "h01_generic.jn": `${innerEqPrelude}
struct Box<T> {
    v: T
}
@verify("contracts")
fn eq_box() -> bool
    ensures result == false
{
    val a: Box<Inner> = Box { v: Inner { x: 1 } }
    val b: Box<Inner> = Box { v: Inner { x: 2 } }
    return a == b
}
`,
    }, "h01_generic.jn");
    assert.equal(rGeneric.status, 1, `Box<Inner> == 必退出码 1: ${JSON.stringify(rGeneric.report)}`);
    assert.notEqual(rGeneric.report?.status, "verified");
    assert.equal(rGeneric.report?.status, "unsupported");
    assert.ok(JSON.stringify(rGeneric.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rOpEq = runVerify({
      "h01_op_eq.jn": `
struct OpIn {
    x: i64
}
impl OpIn {
    @operator("==")
    fn eq_op(self, other: OpIn) -> bool {
        return true
    }
}
struct OpOut {
    i: OpIn
}
@verify("contracts")
fn eq_op_out() -> bool
    ensures result == false
{
    val a: OpOut = OpOut { i: OpIn { x: 1 } }
    val b: OpOut = OpOut { i: OpIn { x: 2 } }
    return a == b
}
`,
    }, "h01_op_eq.jn");
    assert.equal(rOpEq.status, 1, `分量含 @operator("==") 的聚合体 == 必退出码 1: ${JSON.stringify(rOpEq.report)}`);
    assert.notEqual(rOpEq.report?.status, "verified");
    assert.equal(rOpEq.report?.status, "unsupported");
    assert.ok(JSON.stringify(rOpEq.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    // 6. 正例：全部分量均为自动合成 Eq 的聚合体相等（struct/tuple/T?/enum）仍全部证毕
    const rPos = runVerify({
      "h01_auto_eq_pos.jn": `
struct Plain {
    x: i64
}
struct POuter {
    i: Plain
}
enum PE {
    A(Plain)
    B(i64)
}
@verify("contracts")
fn auto_eq_all_ok(v: i64) -> bool
    ensures result == true
{
    val s_ok: bool = POuter { i: Plain { x: v } } == POuter { i: Plain { x: v } }
    val t_ok: bool = (Plain { x: v }, 1) == (Plain { x: v }, 1)
    val o1: Plain? = Plain { x: v }
    val o2: Plain? = Plain { x: v }
    val o_ok: bool = o1 == o2
    val e_ok: bool = PE.A(Plain { x: v }) == PE.A(Plain { x: v })
    return s_ok && t_ok && o_ok && e_ok
}
`,
    }, "h01_auto_eq_pos.jn");
    assert.equal(rPos.status, 0, `自动合成 Eq 聚合体相等正例应证毕: ${rPos.stdout}\n${rPos.stderr}`);
    assert.equal(rPos.report?.status, "verified");
  });

  test("FVM-3a 构造点专属负例锁：私有函数构造非法 S 后仅读字段（不经 pub 出口也不传 pub fn）必在构造表达式证伪 struct_invariant", () => {
    const res = runVerify({
      "ctor_only_priv.jn": `struct Pair {
    lo: i64
    hi: i64
    invariant self.lo <= self.hi
}
@verify("contracts")
fn priv_bad_ctor() -> i64 {
    val s: Pair = Pair { lo: 10, hi: 0 }
    return s.lo
}
`,
    }, "ctor_only_priv.jn");
    assert.equal(res.status, 1, `私有函数构造非法 S 必在构造点证伪: ${JSON.stringify(res.report)}`);
    assert.equal(res.report?.status, "falsified");
    const g = findGoal(res.report, "struct_invariant", "falsified") as
      | { readonly span?: { readonly startLine?: number } }
      | undefined;
    assert.ok(g !== undefined, "必须存在 kind=struct_invariant 的证伪目标");
    assert.equal(g.span?.startLine, 8, `证伪目标位置必须指向构造表达式第 8 行，实测 ${JSON.stringify(g.span)}`);
  });

  test("FVM-3a Q1 健全性锁 R02/R03：trait 默认体织入 @operator(\"==\") 的分量包进 struct/tuple/T?/enum/泛型必失败关闭", () => {
    const prelude = `
trait AlwaysEq {
    @operator("==")
    fn eq(self, other: Self) -> bool {
        return true
    }
}
struct B {
    x: i64
}
impl AlwaysEq for B {}
`;
    const rO2 = runVerify({
      "r02_o2.jn": `${prelude}
struct HB {
    b: B
}
@verify("contracts")
fn o2(p: i64, q: i64) -> bool
    requires p != q
    ensures result == false
{
    return HB { b: B { x: p } } == HB { b: B { x: q } }
}
`,
    }, "r02_o2.jn");
    assert.equal(rO2.status, 1, `R02 o2 (HB{b:B}) 必失败关闭: ${JSON.stringify(rO2.report)}`);
    assert.equal(rO2.report?.status, "unsupported");
    assert.ok(JSON.stringify(rO2.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rTup = runVerify({
      "r03_tup.jn": `${prelude}
@verify("contracts")
fn tup(p: i64, q: i64) -> bool
    requires p != q
    ensures result == false
{
    val t1: (B, i64) = (B { x: p }, 0)
    val t2: (B, i64) = (B { x: q }, 0)
    return t1 == t2
}
`,
    }, "r03_tup.jn");
    assert.equal(rTup.status, 1, `R03 tup ((B,i64)) 必失败关闭: ${JSON.stringify(rTup.report)}`);
    assert.equal(rTup.report?.status, "unsupported");
    assert.ok(JSON.stringify(rTup.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rOpt = runVerify({
      "r03_opt.jn": `${prelude}
@verify("contracts")
fn opt(p: i64, q: i64) -> bool
    requires p != q
    ensures result == false
{
    val o1: B? = B { x: p }
    val o2: B? = B { x: q }
    return o1 == o2
}
`,
    }, "r03_opt.jn");
    assert.equal(rOpt.status, 1, `R03 opt (B?) 必失败关闭: ${JSON.stringify(rOpt.report)}`);
    assert.equal(rOpt.report?.status, "unsupported");
    assert.ok(JSON.stringify(rOpt.report).includes("FV_UNSUPPORTED_CONSTRUCT"));

    const rEnumGen = runVerify({
      "r03_enum_gen.jn": `${prelude}
enum EB {
    A(B)
    Z(i64)
}
struct BoxB<T> {
    v: T
}
@verify("contracts")
fn eq_eb(p: i64, q: i64) -> bool
    requires p != q
    ensures result == false
{
    return EB.A(B { x: p }) == EB.A(B { x: q })
}
@verify("contracts")
fn eq_box(p: i64, q: i64) -> bool
    requires p != q
    ensures result == false
{
    val a: BoxB<B> = BoxB { v: B { x: p } }
    val b: BoxB<B> = BoxB { v: B { x: q } }
    return a == b
}
`,
    }, "r03_enum_gen.jn");
    assert.equal(rEnumGen.status, 1);
    assert.equal(rEnumGen.report?.status, "unsupported");
    assert.equal(getFns(rEnumGen.report).every((f) => f.status === "unsupported"), true);
  });

  test("FVM-3a Q1 健全性锁 R1（D477 保守防线）：trait 默认体 @operator(\"==\") + 固有同名 eq 遮蔽的顶层/元组/T?/结构体四形态全失败关闭", () => {
    const prelude = `
trait AlwaysEq {
    @operator("==")
    fn eq(self, other: Self) -> bool {
        return true
    }
}
struct C {
    v: i64
}
impl AlwaysEq for C {}
impl C {
    fn eq(self, other: C) -> bool {
        return false
    }
}
struct HC {
    c: C
}
`;
    const forms: readonly [string, string][] = [
      [
        "r1_top.jn",
        `${prelude}
@verify("contracts")
fn q() -> bool
    ensures result == false
{
    return C { v: 1 } == C { v: 2 }
}
`,
      ],
      [
        "r1_tup.jn",
        `${prelude}
@verify("contracts")
fn q() -> bool
    ensures result == false
{
    val a: (C, i64) = (C { v: 1 }, 0)
    val b: (C, i64) = (C { v: 2 }, 0)
    return a == b
}
`,
      ],
      [
        "r1_opt.jn",
        `${prelude}
@verify("contracts")
fn q() -> bool
    ensures result == false
{
    val a: C? = C { v: 1 }
    val b: C? = C { v: 2 }
    return a == b
}
`,
      ],
      [
        "r1_struct.jn",
        `${prelude}
@verify("contracts")
fn q() -> bool
    ensures result == false
{
    return HC { c: C { v: 1 } } == HC { c: C { v: 2 } }
}
`,
      ],
    ];
    for (const [fname, src] of forms) {
      const r = runVerify({ [fname]: src }, fname);
      assert.equal(r.status, 1, `${fname} 必退出码 1: ${JSON.stringify(r.report)}`);
      assert.equal(r.report?.status, "unsupported", `${fname} 必报 unsupported`);
      assert.ok(JSON.stringify(r.report).includes("FV_UNSUPPORTED_CONSTRUCT"), `${fname} 必报 FV_UNSUPPORTED_CONSTRUCT`);
    }
  });

  test("FVM-3a Q1 健全性锁 R5：被导入模块写 impl Eq 的类型作为聚合体分量必失败关闭", () => {
    const rCross = runVerify(
      {
        "Tapestry.toml": '[package]\nname = "r5pkg"\nversion = "0.1.0"\n',
        "src/dep_eq.jni": [
          "```jenny_decl",
          "module dep_eq",
          "",
          "pub struct Imp {",
          "    pub x: i64",
          "}",
          "impl Eq for Imp {",
          "    fn eq(self, other: Imp) -> bool",
          "}",
          "```",
        ].join("\n"),
        "src/dep_eq.jn": [
          "module dep_eq",
          "",
          "impl Eq for Imp {",
          "    fn eq(self, other: Imp) -> bool {",
          "        return true",
          "    }",
          "}",
        ].join("\n"),
        "src/main.jn": [
          "import r5pkg.dep_eq.{Imp}",
          "",
          "struct Wrap {",
          "    imp: Imp",
          "}",
          "",
          '@verify("contracts")',
          "fn check_wrap() -> bool",
          "    ensures result == false",
          "{",
          "    val a: Wrap = Wrap { imp: Imp { x: 1 } }",
          "    val b: Wrap = Wrap { imp: Imp { x: 2 } }",
          "    return a == b",
          "}",
          "",
          '@verify("contracts")',
          "fn check_tup() -> bool",
          "    ensures result == false",
          "{",
          "    val a: (Imp, i64) = (Imp { x: 1 }, 0)",
          "    val b: (Imp, i64) = (Imp { x: 2 }, 0)",
          "    return a == b",
          "}",
        ].join("\n"),
      },
      "src/main.jn",
    );
    assert.equal(rCross.status, 1, `R5 跨模块 .jn 写 impl Eq 必失败关闭: ${JSON.stringify(rCross.report)}`);
    assert.equal(rCross.report?.status, "unsupported");
    assert.equal(getFns(rCross.report).length, 2);
    assert.equal(getFns(rCross.report).every((f) => f.status === "unsupported"), true);
    assert.ok(JSON.stringify(rCross.report).includes("FV_UNSUPPORTED_CONSTRUCT"));
  });

  // ==========================================================================
  // FVM-3b 健全性与实证套件（视图别名描述符、Elem_T、P-42、[N]T、F1/F3 与 std.slice.ops 副本）
  // ==========================================================================

  test("FVM-3b binary_search（64/32 位 full 档与泛型 <T: Ord>）正例证毕 + (lo+hi)/2 溢出负例双位宽证伪", () => {
    const bsSrc = `
@verify("full")
pub fn binary_search_i64(s: []i64, target: i64) -> isize?
    ensures result == null || (match result {
        some(idx) -> 0 <= idx && idx < s.len()
        null -> false
    })
{
    var lo: isize = 0
    var hi: isize = s.len()
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= s.len()
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        val v: i64 = s[mid]
        if v == target {
            return mid
        } else if v < target {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return null
}

@verify("full")
pub fn binary_search_ord<T: Ord>(s: []T, target: T) -> isize?
    ensures result == null || (match result {
        some(idx) -> 0 <= idx && idx < s.len()
        null -> false
    })
{
    var lo: isize = 0
    var hi: isize = s.len()
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= s.len()
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        match s[mid].cmp(target) {
            Ordering.Equal -> { return mid }
            Ordering.Less -> { lo = mid + 1 }
            Ordering.Greater -> { hi = mid }
        }
    }
    return null
}
`;
    const r64 = runVerify({ "bs.jn": bsSrc }, "bs.jn", ["--target-bits=64", "--tcb-report"]);
    assert.equal(r64.status, 0, `binary_search 64位应全部证毕: ${r64.stdout}\n${r64.stderr}`);
    assert.equal(r64.report?.status, "verified");
    const tcb64 = r64.report?.tcb as { readonly assumesTerminationCount: number };
    assert.ok(tcb64.assumesTerminationCount >= 1, "full 档 binary_search_ord 调 Ord.cmp<T> 须记 assumes_termination TCB");

    const r32 = runVerify({ "bs.jn": bsSrc }, "bs.jn", ["--target-bits=32", "--tcb-report"]);
    assert.equal(r32.status, 0, `binary_search 32位应全部证毕: ${r32.stdout}\n${r32.stderr}`);
    assert.equal(r32.report?.status, "verified");

    // 负例：(lo + hi) / 2 经典溢出在 64/32 位双档必证伪 arith_overflow
    const badBsSrc = `
@verify("full")
pub fn bad_bs(s: []i64, target: i64) -> isize? {
    var lo: isize = 0
    var hi: isize = s.len()
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= s.len()
        decreases hi - lo
    {
        val mid: isize = (lo + hi) / 2
        if s[mid] == target { return mid } else if s[mid] < target { lo = mid + 1 } else { hi = mid }
    }
    return null
}
`;
    for (const bits of ["64", "32"] as const) {
      const rBad = runVerify({ "bad_bs.jn": badBsSrc }, "bad_bs.jn", [`--target-bits=${bits}`]);
      assert.equal(rBad.status, 1, `bad_bs ${bits}位 (lo+hi)/2 必证伪`);
      assert.equal(rBad.report?.status, "falsified");
      assert.ok(findGoal(rBad.report, "arith_overflow", "falsified") !== undefined, `bad_bs ${bits}位必报 arith_overflow`);
    }
  });

  test("FVM-3b std.slice.ops 副本实证（全 6 个公开函数 + 内联 reverse_halves，64/32 位 full 档全部证毕）", () => {
    // 对照 library/std/slice/ops.jn 的受控副本差异清单（与第 0 步设计卡一致）：
    // 1. 仅在副本加 @verify("full") 与循环 invariant / decreases；不改动 library/std/**；
    // 2. reverse<T> 使用 decreases s.len() - i（原 j - i 在相邻交换后会掉到 -1）；
    // 3. rotate_left<T> 内联私有无契约泛型助手 reverse_halves<T>；
    // 4. chunks_mut<T> 使用 invariant 0 <= rest.len()（避开前端 E0106 借用冲突）并在 visit(head) 标语句级 @trusted。
    const opsCopySrc = `
@verify("full")
pub fn split_at<T>(s: []T, mid: isize) -> ([]T, []T)
    requires 0 <= mid && mid <= s.len()
    ensures result.p0.len() == mid && result.p1.len() == s.len() - mid
{
    val head: []T = s.slice(0, mid)
    val tail: []T = s.slice(mid, s.len() - mid)
    return (head, tail)
}

@verify("full")
pub fn reverse<T>(s: mut []T)
    ensures s.len() == old(s.len())
{
    val n: isize = s.len()
    if n <= 1 {
        return
    }
    var i: isize = 0
    var j: isize = n - 1
    while i < j
        invariant 0 <= i && 0 <= j && j < n && i + j == n - 1
        decreases n - i
    {
        s.swap(i, j)
        i += 1
        j -= 1
    }
}

fn reverse_halves<T>(s: mut []T, mid: isize) {
    val (head, tail) = s.split_at_mut(mid)
    reverse(head)
    reverse(tail)
}

@verify("full")
pub fn rotate_left<T>(s: mut []T, k: isize)
    requires k >= 0
    ensures s.len() == old(s.len())
{
    val n: isize = s.len()
    if n <= 1 {
        return
    }
    val shift: isize = k % n
    if shift == 0 {
        return
    }
    reverse_halves(s, shift)
    reverse(s)
}

@verify("full")
pub fn rotate_right<T>(s: mut []T, k: isize)
    requires k >= 0
    ensures s.len() == old(s.len())
{
    val n: isize = s.len()
    if n <= 1 {
        return
    }
    val shift: isize = k % n
    if shift == 0 {
        return
    }
    rotate_left(s, n - shift)
}

@verify("full")
pub fn split_first_mut<T>(s: mut []T) -> (mut []T, mut []T)?
    ensures s.len() == 0 && result == null || s.len() > 0 && (match result {
        some((h, t)) -> h.len() == 1 && t.len() == s.len() - 1
        null -> false
    })
{
    if s.len() == 0 {
        return null
    }
    return s.split_at_mut(1)
}

@verify("full")
pub fn chunks_mut<T>(s: mut []T, chunk_size: isize, visit: fn(mut []T) -> void)
    requires chunk_size > 0
{
    var rest: mut []T = s
    while rest.len() > 0
        invariant 0 <= rest.len()
        decreases rest.len()
    {
        val size: isize = if rest.len() < chunk_size { rest.len() } else { chunk_size }
        val (head, tail) = rest.split_at_mut(size)
        @trusted("visit callback writes chunk elements only and terminates")
        visit(head)
        rest = tail
    }
}
`;
    const expectedPubFns = ["split_at", "reverse", "rotate_left", "rotate_right", "split_first_mut", "chunks_mut"];
    for (const bits of ["64", "32"] as const) {
      const r = runVerify({ "ops_copy.jn": opsCopySrc }, "ops_copy.jn", [`--target-bits=${bits}`, "--tcb-report", "--deny-vacuous"]);
      assert.equal(r.status, 0, `std.slice.ops 副本 ${bits}位应 100% 证毕且 --deny-vacuous 零误报: ${r.stdout}\n${r.stderr}`);
      assert.equal(r.report?.status, "verified");
      const fns = getFns(r.report);
      assert.equal(fns.length, expectedPubFns.length, `${bits}位应验证 6 个公开函数`);
      for (const fnName of expectedPubFns) {
        const hit = fns.find((f) => f.name === fnName);
        assert.ok(hit !== undefined && hit.status === "verified", `${bits}位 ${fnName} 必证毕`);
        assert.equal((hit.warnings ?? []).length, 0, `${bits}位 ${fnName} 必须 0 空洞告警`);
      }
      const tcb = r.report?.tcb as {
        readonly trustedStmtCount: number;
        readonly inlinedHelpers?: readonly { readonly calleeFnKey: string }[];
      };
      assert.equal(tcb.trustedStmtCount, 1, `${bits}位 chunks_mut 须记 1 条 trusted_stmt TCB`);
      const inlines = tcb.inlinedHelpers ?? [];
      assert.ok(inlines.some((rec) => rec.calleeFnKey.endsWith(":reverse_halves")), `${bits}位 rotate_left 须内联 reverse_halves`);
      const timingSummary = fns.map((f) => `${f.name}=${f.elapsedMs ?? 0}ms(${f.goals?.length ?? 0}g)`).join(", ");
      console.log(`    [std.slice.ops ${bits}位实测] ${timingSummary}`);
    }
  });

  test("FVM-3b 定长数组 [N]T 值语义隔离、as_slice/as_mut_slice 立即写穿与 swap/get_opt（64/32 位）", () => {
    const arrSrc = `
@verify("full")
pub fn arr_value_copy_and_view(x: i64) -> i64
    requires x >= 0 && x <= 1000
    ensures result == x + 10
{
    var a: [3]i64 = [x, x + 1, x + 2]
    val copy_b: [3]i64 = a
    a[0] = x + 10
    a.as_mut_slice().swap(0, 2)
    val ro: []i64 = a.as_slice()
    val g: i64? = ro.get_opt(2)
    val v2: i64 = match g {
        some(v) -> v
        null -> 0
    }
    if copy_b[0] != x {
        return 0
    }
    return v2
}

@verify("full")
pub fn arr_fill_init() -> i64
    ensures result == 7
{
    val z: [4]i64 = [4]i64 { fill: 7 }
    return z[3]
}
`;
    for (const bits of ["64", "32"] as const) {
      const r = runVerify({ "arr.jn": arrSrc }, "arr.jn", [`--target-bits=${bits}`]);
      assert.equal(r.status, 0, `[N]T 正例 ${bits}位应证毕: ${r.stdout}\n${r.stderr}`);
      assert.equal(r.report?.status, "verified");
    }

    // 负例：a.as_mut_slice() 写穿后若仍宣称 a[0] 未变，必证伪
    const rBad = runVerify({
      "arr_wt_bad.jn": `
@verify("contracts")
pub fn bad_arr_wt() -> i64
    ensures result == 1
{
    var a: [2]i64 = [1, 2]
    if true {
        val s: mut []i64 = a.as_mut_slice()
        s[0] = 99
    }
    return a[0]
}
`,
    }, "arr_wt_bad.jn");
    assert.equal(rBad.status, 1);
    assert.equal(rBad.report?.status, "falsified");
    assert.ok(findGoal(rBad.report, "fn_ensures", "falsified") !== undefined);
  });

  test("FVM-3b P-42 整数原语：算术类保 Int 档，位移/循环移位/位计数自动切 BitVec 档精确验证", () => {
    const arithSrc = `
@verify("contracts")
pub fn p42_arith_int(a: u8, b: u8) -> bool
    ensures result == true
{
    val u255: u8 = 255
    val u250: u8 = 250
    val u200: u8 = 200
    val u10: u8 = 10
    val u5: u8 = 5
    val u2: u8 = 2
    val u1: u8 = 1
    val u0: u8 = 0
    val imin: i8 = -128
    val w_max: u8 = u255.wrapping_add(u1)
    val s_max: u8 = u255.saturating_add(u10)
    val c_none: u8? = u255.checked_add(u1)
    val (ov_v, ov_f) = u255.overflowing_add(u1)
    val (lo, hi) = u200.widening_mul(u2)
    val (ca_v, ca_c) = u250.carrying_add(u5, true)
    val (bs_v, bs_b) = u0.borrowing_sub(u0, true)
    val abs_min: u8 = imin.unsigned_abs()
    val sat_abs: i8 = imin.saturating_abs()
    val chk_div: u8? = a.checked_div(u0)
    val ok1: bool = w_max == 0 && s_max == 255 && c_none == null && ov_v == 0 && ov_f == true
    val ok2: bool = lo == 144 && hi == 1 && ca_v == 0 && ca_c == true && bs_v == 255 && bs_b == true
    val ok3: bool = abs_min == 128 && sat_abs == 127 && chk_div == null && a.wrapping_sub(b).wrapping_add(b) == a
    return ok1 && ok2 && ok3
}
`;
    const rArith = runVerify({ "p42_arith.jn": arithSrc }, "p42_arith.jn");
    assert.equal(rArith.status, 0, `P-42 算术类 Int 档应全部证毕: ${rArith.stdout}\n${rArith.stderr}`);
    const arithFn = getFns(rArith.report)[0] as { readonly encoding?: string; readonly status?: string };
    assert.equal(arithFn.status, "verified");
    assert.equal(arithFn.encoding, "int", "P-42 纯算术原语必须保持 Int 档，不退化切 BitVec");

    const bitSrc = `
@verify("contracts")
pub fn p42_bitwise_bv(x: u8) -> bool
    ensures result == true
{
    val s8: u32 = 8
    val s9: u32 = 9
    val s1: u32 = 1
    val c81: u8 = 0x81
    val c08: u8 = 0x08
    val cf0: u8 = 0xF0
    val c0f: u8 = 0x0F
    val ws: u8 = x.wrapping_shl(s8)
    val (os_v, os_f) = x.overflowing_shl(s8)
    val cs: u8? = x.checked_shr(s8)
    val rot: u8 = c81.rotate_left(s1)
    val rot_id: u8 = x.rotate_left(s9).rotate_right(s1)
    val lz: isize = c08.leading_zeros()
    val tz: isize = c08.trailing_zeros()
    val ones: isize = x.count_ones()
    val zeros: isize = x.count_zeros()
    val lo_ff: isize = cf0.leading_ones()
    val to_0f: isize = c0f.trailing_ones()
    return ws == x && os_v == x && os_f == true && cs == null && rot == 0x03 && rot_id == x && lz == 4 && tz == 3 && ones + zeros == 8 && lo_ff == 4 && to_0f == 4
}
`;
    const rBit = runVerify({ "p42_bit.jn": bitSrc }, "p42_bit.jn");
    assert.equal(rBit.status, 0, `P-42 位原语 BitVec 档应全部证毕: ${rBit.stdout}\n${rBit.stderr}`);
    const bitFn = getFns(rBit.report)[0] as { readonly encoding?: string; readonly status?: string };
    assert.equal(bitFn.status, "verified");
    assert.equal(bitFn.encoding, "bitvec", "P-42 位移/循环移位/位计数必须自动切 BitVec 档");
  });

  test("FVM-3b S6 有限元素值域正例锁（Int 档 array_select 后 i8/char 值域 assume，同时作撤回变异 ⑧ 杀手）", () => {
    const s6Src = `
@verify("contracts")
pub fn read_i8_range(s: []i8) -> i64
    requires s.len() > 0
    ensures -128 <= result && result <= 127
{
    return s[0].as<i64>()
}

@verify("contracts")
pub fn read_char_range(s: []char) -> bool
    requires s.len() > 0
    ensures result == true
{
    val u: u32 = s[0].as<u32>()
    val lim: u32 = 0x10FFFF
    return u <= lim
}
`;
    const r = runVerify({ "s6_elem.jn": s6Src }, "s6_elem.jn");
    assert.equal(r.status, 0, `S6 i8/char 元素值域正例应证毕: ${r.stdout}\n${r.stderr}`);
    assert.equal(r.report?.status, "verified");
  });

  test("FVM-3b 健全性锁 S9/x10/N1/N2：子切片立即写穿、不交分片隔离与别名矛盾证伪（撤回变异 ① 杀手）", () => {
    const posSrc = `
@verify("contracts")
pub fn sub_write_visible(s: mut []i64)
    requires s.len() >= 3
    ensures s[1] == 99 && s[0] == old(s[0]) && s[2] == old(s[2])
{
    val sub: mut []i64 = s.slice_mut(1, 2)
    sub[0] = 99
}

@verify("contracts")
pub fn swap_precise(s: mut []i64)
    requires s.len() >= 2
    ensures s[0] == old(s[1]) && s[1] == old(s[0])
{
    s.swap(0, 1)
}
`;
    const rPos = runVerify({ "s9_pos.jn": posSrc }, "s9_pos.jn");
    assert.equal(rPos.status, 0, `S9 立即写穿与 swap 正例应证毕: ${rPos.stdout}\n${rPos.stderr}`);

    // 负例：子切片写穿后，原切片宣称 s[1] == old(s[1]) 必证伪
    const rNeg = runVerify({
      "s9_neg.jn": `
@verify("contracts")
pub fn sub_write_stale_claim(s: mut []i64)
    requires s.len() >= 3
    ensures s[1] == old(s[1])
{
    val sub: mut []i64 = s.slice_mut(1, 2)
    sub[0] = 99
}
`,
    }, "s9_neg.jn");
    assert.equal(rNeg.status, 1, "S9 子切片写穿后原切片宣称未改必证伪");
    assert.equal(rNeg.report?.status, "falsified");
    assert.ok(findGoal(rNeg.report, "fn_ensures", "falsified") !== undefined);
  });

  test("FVM-3b 健全性锁 x15/S3：默认模式 mut []T 跨调用与循环内 havoc elemsVar（保留 len，撤回变异 ② 杀手）", () => {
    const src = `
@verify("contracts")
fn clobber(a: mut []i64)
    requires a.len() > 0
    ensures a.len() == old(a.len())
{
    a[0] = 777
}

@verify("contracts")
pub fn bad_assume_unchanged(s: mut []i64)
    requires s.len() > 0
    ensures s[0] == 42
{
    s[0] = 42
    clobber(s)
}

@verify("contracts")
pub fn bad_loop_unchanged(s: mut []i64, n: isize)
    requires s.len() > 0 && n >= 0 && n <= 10
    ensures s[0] == 42
{
    s[0] = 42
    var i: isize = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        clobber(s)
        i += 1
    }
}

@verify("contracts")
pub fn ok_len_preserved(s: mut []i64)
    requires s.len() > 0
    ensures s.len() == old(s.len())
{
    clobber(s)
}
`;
    const r = runVerify({ "x15_s3.jn": src }, "x15_s3.jn");
    assert.equal(r.status, 1);
    const fns = getFns(r.report) as readonly { readonly name: string; readonly status: string }[];
    assert.equal(fns.find((f) => f.name === "bad_assume_unchanged")?.status, "falsified", "x15：调默认模式 mut []T 函数后宣称元素不变必证伪");
    assert.equal(fns.find((f) => f.name === "bad_loop_unchanged")?.status, "falsified", "S3：循环内调默认模式 mut []T 函数后宣称元素不变必证伪");
    assert.equal(fns.find((f) => f.name === "ok_len_preserved")?.status, "verified", "x15：调默认模式 mut []T 函数须保留根长度不变");
  });

  test("FVM-3b 健全性锁 MC1/x19：slice_bad_length 与 slice_index_bounds 故障精准分账（撤回变异 ③ 杀手）", () => {
    const rBadLen = runVerify({
      "mc1_len.jn": `
@verify("panic_free")
pub fn neg_len(s: []i64) -> []i64 {
    return s.slice(0, -1)
}
`,
    }, "mc1_len.jn");
    assert.equal(rBadLen.status, 1);
    assert.ok(findGoal(rBadLen.report, "slice_bad_length", "falsified") !== undefined, "len < 0 必报 slice_bad_length");
    assert.equal(findGoal(rBadLen.report, "slice_index_bounds", "falsified"), undefined, "len < 0 不应混报 slice_index_bounds");

    const rBadBounds = runVerify({
      "mc1_bounds.jn": `
@verify("panic_free")
pub fn oob_slice(s: []i64) -> []i64
    requires s.len() < 100
{
    return s.slice(0, s.len() + 1)
}
`,
    }, "mc1_bounds.jn");
    assert.equal(rBadBounds.status, 1);
    assert.ok(findGoal(rBadBounds.report, "slice_index_bounds", "falsified") !== undefined, "off+len > s.len() 必报 slice_index_bounds");
    assert.equal(findGoal(rBadBounds.report, "slice_bad_length", "falsified"), undefined, "合法非负 len 越界不应混报 slice_bad_length");

    const rSwapOob = runVerify({
      "mc1_swap.jn": `
@verify("panic_free")
pub fn oob_swap(s: mut []i64)
    requires s.len() >= 1
{
    s.swap(0, s.len())
}
`,
    }, "mc1_swap.jn");
    assert.equal(rSwapOob.status, 1);
    assert.ok(findGoal(rSwapOob.report, "index_bounds", "falsified") !== undefined, "swap 越界必报 index_bounds");
  });

  test("FVM-3b 健全性锁 F1（cs03）：while 条件含 mut 副作用调用偷改度量时必证伪 decreases_strict（撤回变异 ④ 杀手）", () => {
    const r = runVerify({
      "f1_cs03.jn": `
@verify("full")
fn bump(mut x: i64) -> bool
    requires x < 100
    ensures x == old(x) + 1 && result == true
{
    x = x + 1
    return true
}

@verify("full")
pub fn non_terminating_cond_mut() {
    var x: i64 = 5
    while bump(mut x)
        invariant 0 <= x && x <= 10
        decreases x
    {
        x = x - 1
    }
}
`,
    }, "f1_cs03.jn");
    assert.equal(r.status, 1, "F1：while 条件内 mut 副作用抵消循环体递减时必证伪停机");
    assert.equal(r.report?.status, "falsified");
    assert.ok(findGoal(r.report, "decreases_strict", "falsified") !== undefined, "F1：必报 decreases_strict 证伪");
  });

  test("FVM-3b 健全性锁 Elem_T 零公理 UF：Eq/Ord/Clone 绝不注入反射/等价公理（撤回变异 ⑤ 杀手）", () => {
    const r = runVerify({
      "elem_uf_lock.jn": `
@verify("contracts")
pub fn eq_refl_must_fail<T: Eq>(x: T) -> bool
    ensures result == true
{
    return x == x
}

@verify("contracts")
pub fn ord_refl_must_fail<T: Ord>(x: T) -> bool
    ensures result == true
{
    return x.cmp(x) == Ordering.Equal
}

@verify("contracts")
pub fn clone_eq_must_fail<T: Clone + Eq>(x: T) -> bool
    ensures result == true
{
    return x.clone() == x
}

@verify("full")
pub fn uf_congruence_ok<T: Eq + Hash>(x: T, y: T) -> bool
    ensures result == true
{
    val h1: u32 = x.hash()
    val h2: u32 = x.hash()
    val e1: bool = x == y
    val e2: bool = x == y
    return h1 == h2 && e1 == e2
}
`,
    }, "elem_uf_lock.jn", ["--tcb-report"]);
    assert.equal(r.status, 1);
    const fns = getFns(r.report) as readonly { readonly name: string; readonly status: string }[];
    assert.equal(fns.find((f) => f.name === "eq_refl_must_fail")?.status, "falsified", "零公理 Eq UF：x == x 不得默认证真");
    assert.equal(fns.find((f) => f.name === "ord_refl_must_fail")?.status, "falsified", "零公理 Ord UF：x.cmp(x) == Equal 不得默认证真");
    assert.equal(fns.find((f) => f.name === "clone_eq_must_fail")?.status, "falsified", "零公理 Clone UF：x.clone() == x 不得默认证真");
    assert.equal(fns.find((f) => f.name === "uf_congruence_ok")?.status, "verified", "UF 纯函数一致律（f(x)==f(x)）应证毕");
    const tcb = r.report?.tcb as { readonly assumesTerminationCount: number };
    assert.ok(tcb.assumesTerminationCount >= 2, "full 档 uf_congruence_ok 须记 assumes_termination TCB");
  });

  test("FVM-3b 健全性锁 F3（f3_no_branch_leak）：分支内返回视图边界 assume 绝不泄漏到顶层（撤回变异 ⑦ 杀手）", () => {
    const r = runVerify({
      "f3_no_branch_leak.jn": `
@verify("contracts")
fn non_empty_view(s: []i64) -> []i64
    requires s.len() >= 1
    ensures result.len() == 1
{
    return s.slice(0, 1)
}

@verify("contracts")
pub fn f3_no_branch_leak(s: []i64, flag: bool) -> isize
    ensures result >= 1
{
    if flag && s.len() >= 1 {
        val _v: []i64 = non_empty_view(s)
    }
    return s.len()
}
`,
    }, "f3_no_branch_leak.jn");
    assert.equal(r.status, 1, "F3：条件分支内调返回视图函数产生的边界 assume 绝不得泄漏到分支外");
    const fns = getFns(r.report) as readonly { readonly name: string; readonly status: string }[];
    assert.equal(fns.find((f) => f.name === "non_empty_view")?.status, "verified");
    assert.equal(fns.find((f) => f.name === "f3_no_branch_leak")?.status, "falsified");
  });

  test("FVM-3b 健全性锁 cs01/cs02 + 循环视图重绑 Havoc 区间重注入（撤回变异 ④ 杀手）", () => {
    // 正例：循环内重绑视图 rest = rest.slice(1, rest.len() - 1)，不写手工 invariant 0 <= rest.len()，
    // 依靠 loop_cut.ts 在 Havoc 后路径局部重注入 0 <= rest.len() <= s.len() 推出退出时 rest.len() == 0
    const rRebindPos = runVerify({
      "rebind_bounds_pos.jn": `
@verify("full")
pub fn view_rebind_bounds_preserved(s: []i64) -> isize
    ensures result == 0
{
    var rest: []i64 = s
    while rest.len() > 0
        decreases rest.len()
    {
        rest = rest.slice(1, rest.len() - 1)
    }
    return rest.len()
}
`,
    }, "rebind_bounds_pos.jn");
    assert.equal(rRebindPos.status, 0, `循环视图重绑 Havoc 区间重注入正例应证毕: ${rRebindPos.stdout}\n${rRebindPos.stderr}`);
    assert.equal(rRebindPos.report?.status, "verified");

    const r = runVerify({
      "cs01_cs02.jn": `
@verify("contracts")
pub fn cs01_missing_inv(s: mut []i64, n: isize) -> i64
    requires s.len() >= 2 && n >= 0 && n <= 2
{
    var rest: mut []i64 = s
    var i: isize = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        if rest.len() > 0 {
            val (_, t) = rest.split_at_mut(1)
            rest = t
        }
        i += 1
    }
    return rest[0]
}

@verify("contracts")
pub fn cs02_trusted_cb_havocs_elems(s: mut []i64, cb: fn(mut []i64) -> void)
    requires s.len() >= 2
    ensures s[0] == 123
{
    s[0] = 123
    val (head, _) = s.split_at_mut(1)
    @trusted("callback mutates chunk")
    cb(head)
    return
}
`,
    }, "cs01_cs02.jn");
    assert.equal(r.status, 1, `cs01/cs02 应运行并通过静态检查: ${r.stdout}\n${r.stderr}`);
    const fns = getFns(r.report) as readonly { readonly name: string; readonly status: string }[];
    assert.equal(fns.find((f) => f.name === "cs01_missing_inv")?.status, "falsified", `cs01 必证伪: ${JSON.stringify(r.report)}`);
    assert.equal(fns.find((f) => f.name === "cs02_trusted_cb_havocs_elems")?.status, "falsified", `cs02 必证伪: ${JSON.stringify(r.report)}`);
  });

  test("FVM-3b 非零父偏移成对锁（V1/V7/V8/V9 杀手）：嵌套子切片、子视图下标读与模块化调用 ensures 平移、子视图 swap 与 split_at_mut 尾写", () => {
    const nonzeroOffSrc = `
// 1. V1：子视图的子视图 slice_mut 偏移累加 (2 + 1 + 1 = 4)
@verify("full")
pub fn nested_subslice_hit(s: mut []i32) -> i32
    requires s.len() >= 6
    ensures result == 9
{
    if true {
        val r: mut []i32 = s.slice_mut(2, 3)
        val q: mut []i32 = r.slice_mut(1, 2)
        q[1] = 9
    }
    return s[4]
}

@verify("full")
pub fn nested_subslice_wrong(s: mut []i32) -> i32
    requires s.len() >= 6
    ensures result == 9
{
    s[3] = 0
    if true {
        val r: mut []i32 = s.slice_mut(2, 3)
        val q: mut []i32 = r.slice_mut(1, 2)
        q[1] = 9
    }
    return s[3]
}

// 2. V7：非零偏移子视图直接下标读 + 模块化调用对子视图实参 ensures 偏移平移
@verify("full")
pub fn subview_read_hit(s: []i32) -> i32
    requires s.len() >= 5
    ensures result == s[3]
{
    val r: []i32 = s.slice(2, 3)
    return r[1]
}

@verify("full")
pub fn subview_read_wrong(s: []i32) -> i32
    requires s.len() >= 5
    ensures result == s[1]
{
    val r: []i32 = s.slice(2, 3)
    return r[1]
}

@verify("full")
pub fn clear_at(s: mut []i32, i: isize)
    requires 0 <= i && i < s.len()
    ensures s[i] == 0 && s.len() == old(s.len())
{
    s[i] = 0
}

@verify("full")
pub fn sub2_ret(s: []i32) -> []i32
    requires s.len() >= 5
    ensures result.len() == 2
{
    return s.slice(3, 2)
}

@verify("full")
pub fn modular_subview_hit(s: mut []i32)
    requires s.len() >= 4
    ensures s[2] == 0
{
    val t: mut []i32 = s.slice_mut(1, 3)
    clear_at(t, 1)
}

@verify("full")
pub fn modular_subview_wrong(s: mut []i32)
    requires s.len() >= 4
    ensures s[1] == 0
{
    val t: mut []i32 = s.slice_mut(1, 3)
    clear_at(t, 1)
}

@verify("full")
pub fn ret_view_off_unknown(s: []i32) -> i32
    requires s.len() >= 5
    ensures result == s[0]
{
    val v: []i32 = sub2_ret(s)
    return v[0]
}

@verify("full")
pub fn ret_view_len_ok(s: []i32) -> i32
    requires s.len() >= 5
{
    val v: []i32 = sub2_ret(s)
    return v[1]
}

// 3. V9：非零偏移子视图 swap + 内联私有助手形参绑定非零偏移子视图
fn set_first_seven(s: mut []i32) {
    s[0] = 7
}

@verify("full")
pub fn inline_subview_hit(s: mut []i32)
    requires s.len() >= 4
    ensures s[2] == 7 && s[0] == old(s[0])
{
    val t: mut []i32 = s.slice_mut(2, 2)
    set_first_seven(t)
}

@verify("full")
pub fn inline_subview_wrong(s: mut []i32)
    requires s.len() >= 4
    ensures s[0] == 7
{
    val t: mut []i32 = s.slice_mut(2, 2)
    set_first_seven(t)
}

@verify("full")
pub fn subview_swap_hit(s: mut []i32)
    requires s.len() >= 3
    ensures s[1] == old(s[2]) && s[2] == old(s[1]) && s[0] == old(s[0])
{
    val t: mut []i32 = s.slice_mut(1, 2)
    t.swap(0, 1)
}

@verify("full")
pub fn subview_swap_wrong(s: mut []i32)
    requires s.len() >= 3
    ensures s[0] == old(s[1])
{
    val t: mut []i32 = s.slice_mut(1, 2)
    t.swap(0, 1)
}

// 4. V8：非零偏移子视图上 split_at_mut 尾视图偏移 parent.off + mid (= 2)
@verify("full")
pub fn subview_split_tail_hit(s: mut []i32)
    requires s.len() >= 4
    ensures s[2] == 9 && s[1] == old(s[1])
{
    val t: mut []i32 = s.slice_mut(1, 3)
    val (_, u) = t.split_at_mut(1)
    u[0] = 9
}

@verify("full")
pub fn subview_split_tail_wrong(s: mut []i32)
    requires s.len() >= 4
    ensures s[1] == 9
{
    val t: mut []i32 = s.slice_mut(1, 3)
    val (_, u) = t.split_at_mut(1)
    u[0] = 9
}
`;
    const expectVerified = [
      "nested_subslice_hit",
      "subview_read_hit",
      "clear_at",
      "sub2_ret",
      "modular_subview_hit",
      "ret_view_len_ok",
      "inline_subview_hit",
      "subview_swap_hit",
      "subview_split_tail_hit",
    ];
    const expectFalsified = [
      "nested_subslice_wrong",
      "subview_read_wrong",
      "modular_subview_wrong",
      "ret_view_off_unknown",
      "inline_subview_wrong",
      "subview_swap_wrong",
      "subview_split_tail_wrong",
    ];
    for (const bits of ["64", "32"] as const) {
      const r = runVerify({ "nonzero_off.jn": nonzeroOffSrc }, "nonzero_off.jn", [`--target-bits=${bits}`]);
      assert.equal(r.status, 1, `非零父偏移成对锁 (${bits}位) 须运行完成且含证伪用例: ${r.stdout}\n${r.stderr}`);
      const fns = getFns(r.report) as readonly {
        readonly name: string;
        readonly status: string;
        readonly goals?: readonly { readonly kind: string; readonly status: string }[];
      }[];
      for (const name of expectVerified) {
        const f = fns.find((x) => x.name === name);
        assert.equal(f?.status, "verified", `${bits}位 ${name} 正确落点必证毕，实测 ${f?.status}`);
      }
      for (const name of expectFalsified) {
        const f = fns.find((x) => x.name === name);
        assert.equal(f?.status, "falsified", `${bits}位 ${name} 错误落点必证伪，实测 ${f?.status}`);
        assert.ok(
          f?.goals?.some((g) => g.kind === "fn_ensures" && g.status === "falsified"),
          `${bits}位 ${name} 必报 fn_ensures 证伪`,
        );
      }
    }
  });

  test("FVM-3b BitVec 档 slice/slice_mut start+count 数学求和溢出锁（V4 杀手，64/32 双位宽）", () => {
    const cases: readonly { readonly bits: "64" | "32"; readonly isizeMax: string }[] = [
      { bits: "64", isizeMax: "9223372036854775807" },
      { bits: "32", isizeMax: "2147483647" },
    ];
    for (const { bits, isizeMax } of cases) {
      const src = `
@verify("full")
pub fn bv_slice_ov(s: []i32, st: isize, cnt: isize, x: u32) -> isize
    requires st > 0 && st <= s.len() && cnt > ${isizeMax} - st
{
    val _y: u32 = x & 1
    val r: []i32 = s.slice(st, cnt)
    return r.len()
}

@verify("full")
pub fn bv_slice_mut_sub_ov(s: mut []i32, st: isize, cnt: isize, x: u32) -> isize
    requires s.len() >= 2 && st > 0 && st <= s.len() - 1 && cnt > ${isizeMax} - st
{
    val _y: u32 = x | 1
    val t: mut []i32 = s.slice_mut(1, s.len() - 1)
    val r: mut []i32 = t.slice_mut(st, cnt)
    return r.len()
}
`;
      const fname = `bv_slice_ov_${bits}.jn`;
      const r = runVerify({ [fname]: src }, fname, [`--target-bits=${bits}`]);
      assert.equal(r.status, 1, `BitVec ${bits}位强制 start+count 数学溢出必证伪: ${r.stdout}\n${r.stderr}`);
      const fns = getFns(r.report) as readonly {
        readonly name: string;
        readonly status: string;
        readonly encoding?: string;
        readonly goals?: readonly { readonly kind: string; readonly status: string }[];
      }[];
      for (const fnName of ["bv_slice_ov", "bv_slice_mut_sub_ov"]) {
        const f = fns.find((x) => x.name === fnName);
        assert.equal(f?.encoding, "bitvec", `${bits}位 ${fnName} 必须走 BitVec 档`);
        assert.equal(f?.status, "falsified", `${bits}位 ${fnName} start+count 数学溢出必证伪（不得回绕假通过）`);
        assert.ok(
          f?.goals?.some((g) => g.kind === "slice_index_bounds" && g.status === "falsified"),
          `${bits}位 ${fnName} 必报 slice_index_bounds 证伪`,
        );
      }
    }
  });

  // ==========================================================================
  // FVM-4 真实 Z3 健全性锁（D479 / 组件 1B / RC2 / RC3 / Fm2 / Fm6 / RB3 / p01-p12 / cs01-cs04）
  // ==========================================================================

  test("FVM-4 健全性锁 cs01/cs02（设计原义：同值 if 条件除零 + 分支局部取余不泄漏至分支外）", () => {
    const rCs01 = runVerify({
      "fvm4_cs01.jn": `
@verify("contracts")
fn cs01_if_same_val_cond_div_zero(x: i64) -> i64 {
    val y: i64 = if x / 0 == 1 { 5 } else { 5 }
    return y
}
`,
    }, "fvm4_cs01.jn");
    assert.equal(rCs01.status, 1, "cs01：if 条件中除零必须被 div_by_zero 证伪");
    assert.ok(findGoal(rCs01.report, "div_by_zero", "falsified") !== undefined, "cs01 必报 div_by_zero");

    const rCs02 = runVerify({
      "fvm4_cs02.jn": `
@verify("contracts")
fn cs02_branch_local_mod_no_leak(p: u64) -> u64
    ensures p <= 7
{
    if p <= 7 {
        val _t: u64 = (7 - p) % 4
    }
    return p
}
`,
    }, "fvm4_cs02.jn");
    assert.equal(rCs02.status, 1, "cs02：分支内局部取余约束绝不得泄漏到分支外");
    assert.ok(findGoal(rCs02.report, "fn_ensures", "falsified") !== undefined, "cs02 必报 fn_ensures 证伪");
  });

  test("FVM-4 健全性锁 cs03 + Fm2：p10/p11 死循环必证伪，p08/p09/p12（过冲步进）正例证毕（撤回变异 ⑤ 杀手）", () => {
    const rNeg = runVerify({
      "fvm4_cs03_neg.jn": `
@verify("full")
fn bump(mut x: i64) -> bool
    requires x < 100
    ensures x == old(x) + 1 && result == true
{
    x = x + 1
    return true
}

@verify("full")
pub fn p10_spin_sc(flag: bool) {
    var x: i64 = 5
    while flag && bump(mut x)
        invariant 0 <= x && x <= 10
        decreases x
    {
        x = x - 1
    }
}

@verify("full")
pub fn p11_spin_lex() {
    var x: i64 = 5
    val k: i64 = 3
    while bump(mut x)
        invariant 0 <= x && x <= 10
        decreases k, x
    {
        x = x - 1
    }
}
`,
    }, "fvm4_cs03_neg.jn");
    assert.equal(rNeg.status, 1, `p10/p11 死循环必证伪: ${rNeg.stdout}`);
    const negFns = getFns(rNeg.report);
    for (const name of ["p10_spin_sc", "p11_spin_lex"]) {
      const f = negFns.find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(f?.goals?.some((g) => g.kind === "decreases_strict" && g.status === "falsified"), `${name} 必报 decreases_strict`);
    }

    const rPos = runVerify({
      "fvm4_cs03_pos.jn": `
@verify("full")
fn tick(mut c: i64) -> bool
    requires c < 1000
    ensures c == old(c) + 1 && result == true
{
    c = c + 1
    return true
}

@verify("full")
fn p08_skip_even(n: i64) -> i64
    requires n >= 0 && n <= 1000
{
    var c: i64 = 0
    for i in 0..n
        invariant 0 <= c && c <= i
        decreases n - i
    {
        if i % 2 == 0 {
            continue
        }
        c = c + 1
    }
    return c
}

@verify("full")
fn p09_sc_loop(n: i64) -> i64
    requires n >= 0 && n <= 100
{
    var i: i64 = 0
    var c: i64 = 0
    while i < n && tick(mut c)
        invariant 0 <= i && i <= n && c == i
        decreases n - i
    {
        i = i + 1
    }
    return c
}

@verify("full")
fn p12_step2_overshoot(n: i64) -> i64
    requires n >= 0 && n <= 1000
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n + 1
        decreases n - i
    {
        i = i + 2
    }
    return i
}
`,
    }, "fvm4_cs03_pos.jn");
    assert.equal(rPos.status, 0, `p08/p09/p12 正例必全证毕: ${rPos.stdout}\n${rPos.stderr}`);
    assert.equal(rPos.report?.status, "verified");
  });

  test("FVM-4 健全性锁 D479 / cs04：p02(含 panic_free)/p03/p04/p05/p07 + d479_req_overflow（撤回变异 ① 杀手）", () => {
    // p02：contracts 与 panic_free 两档均须报 spec_wf 证伪
    const p02Src = `
@verify("contracts")
fn p02_contracts(x: i64) -> i64
    ensures x / 0 == x / 0
{
    return x
}

@verify("panic_free")
fn p02_panic_free(x: i64) -> i64
    ensures x / 0 == x / 0
{
    return x
}
`;
    const rP02 = runVerify({ "p02.jn": p02Src }, "p02.jn");
    assert.equal(rP02.status, 1, "p02 两档 ensures 除零均必证伪");
    for (const name of ["p02_contracts", "p02_panic_free"]) {
      const f = getFns(rP02.report).find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(f?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), `${name} 必报 spec_wf 证伪`);
    }

    // p03：flip_int 与 flip_bv 两档一致报 spec_wf 证伪，消除双档翻转
    const rP03 = runVerify({
      "p03.jn": `
@verify("contracts")
fn flip_int(x: i64)
    ensures x + 1 > x
{
}

@verify("contracts")
fn flip_bv(x: i64)
    ensures x + 1 > x
{
    val _m: i64 = x & 1
}
`,
    }, "p03.jn");
    assert.equal(rP03.status, 1);
    for (const name of ["flip_int", "flip_bv"]) {
      const f = getFns(rP03.report).find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(f?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), `${name} 必报 spec_wf 证伪`);
    }

    // p04：BitVec 被调方回绕契约必在自身 spec_wf 证伪，绝不在 TCB = 0 下证出 ensures false
    const rP04 = runVerify({
      "p04.jn": `
@verify("contracts")
fn wrap_fact(x: i64)
    requires x == 9223372036854775807
    ensures x + 1 < 0
{
    val _m: i64 = x & 1
}

@verify("contracts")
fn derive_false(x: i64)
    requires x == 9223372036854775807
    ensures false
{
    wrap_fact(x)
}
`,
    }, "p04.jn", ["--tcb-report"]);
    assert.equal(rP04.status, 1, "p04 必须整体失败（wrap_fact 溢出契约被 spec_wf 击杀）");
    const wfFn = getFns(rP04.report).find((x) => x.name === "wrap_fact");
    assert.equal(wfFn?.status, "falsified");
    assert.ok(wfFn?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), "wrap_fact 必报 spec_wf 证伪");
    const p04Tcb = rP04.report?.tcb as { readonly unverifiedEnsuresCount: number };
    assert.ok(p04Tcb.unverifiedEnsuresCount >= 1, "derive_false 调用已证伪被调方必记 unverified_ensures TCB（TCB > 0）");

    // p05：Int 引理 ensures x + 1 > x 必在 spec_wf 证伪，BitVec 调用方记 TCB
    const rP05 = runVerify({
      "p05.jn": `
@verify("contracts")
fn lemma(x: i64)
    ensures x + 1 > x
{
}

@verify("panic_free")
fn caller(x: i64) -> i64 {
    lemma(x)
    val _m: i64 = x & 1
    return x + 1
}
`,
    }, "p05.jn", ["--tcb-report"]);
    assert.equal(rP05.status, 1, "p05 lemma 溢出 ensures 必被 spec_wf 证伪");
    const lemmaFn = getFns(rP05.report).find((x) => x.name === "lemma");
    assert.equal(lemmaFn?.status, "falsified");
    assert.ok(lemmaFn?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"));

    // p07：BitVec 被调方 requires x + 1 > x 与 Int 调用方传 MAX 均必报 spec_wf 证伪
    const rP07 = runVerify({
      "p07.jn": `
@verify("contracts")
fn callee_bv(x: i64) -> i64
    requires x + 1 > x
{
    val _m: i64 = x & 1
    return x + 1
}

@verify("contracts")
fn caller_int(x: i64) -> i64
    requires x == 9223372036854775807
{
    return callee_bv(x)
}
`,
    }, "p07.jn");
    assert.equal(rP07.status, 1, "p07 两侧均必报 spec_wf 证伪");
    for (const name of ["callee_bv", "caller_int"]) {
      const f = getFns(rP07.report).find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(f?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), `${name} 必报 spec_wf 证伪`);
    }

    // d479_req_overflow（撤回变异 ① 杀手）：入口 requires a + b > 0 未守卫溢出必报 spec_wf 证伪
    const rReqOv = runVerify({
      "d479_req_overflow.jn": `
@verify("contracts")
fn d479_req_overflow(a: i64, b: i64) -> i64
    requires a + b > 0
{
    return 0
}
`,
    }, "d479_req_overflow.jn");
    assert.equal(rReqOv.status, 1, "入口 requires a + b > 0 溢出必报 spec_wf 证伪");
    assert.ok(findGoal(rReqOv.report, "spec_wf", "falsified") !== undefined);
  });

  test("FVM-4 健全性锁 d479_unverified_callee_wf & RC3（撤回变异 ② 与 ⑦ 杀手）", () => {
    // 撤回变异 ② 杀手：未证 @trusted 被调方 ensures 经 assume(wf(E) ∧ E) 在 Int 与 BitVec 调用方结果严格一致
    const rUnv = runVerify({
      "d479_unverified_callee_wf.jn": `
@trusted("unverified ensures")
fn ext_inc_gt(x: i64)
    ensures x + 1 > x
{
}

@verify("contracts")
fn int_caller_unv(x: i64) -> i64 {
    ext_inc_gt(x)
    return x + 1
}

@verify("contracts")
fn bv_caller_unv(x: i64) -> i64 {
    ext_inc_gt(x)
    val _m: i64 = x & 1
    return x + 1
}

@trusted("wrapping bitvec ensures")
fn ext_wrap_lt0(x: i64)
    ensures x + 1 < 0
{
    val _m: i64 = x & 1
}

@verify("contracts")
fn bv_caller_wrap_consistent(x: i64) -> i64
    requires x == 9223372036854775807
    ensures result == 0
{
    ext_wrap_lt0(x)
    val _m: i64 = x & 1
    return 1
}

@verify("contracts")
fn int_caller_wrap_consistent(x: i64) -> i64
    requires x == 9223372036854775807
    ensures result == 0
{
    ext_wrap_lt0(x)
    return 1
}
`,
    }, "d479_unverified_callee_wf.jn", ["--tcb-report"]);
    assert.equal(rUnv.status, 0, `未证被调方 assume(wf(E) ∧ E) 下 Int 与 BitVec 调用方须完全一致: ${rUnv.stdout}\n${rUnv.stderr}`);
    const unvFns = getFns(rUnv.report);
    assert.equal(unvFns.find((f) => f.name === "int_caller_unv")?.encoding, "int");
    assert.equal(unvFns.find((f) => f.name === "bv_caller_unv")?.encoding, "bitvec");
    assert.equal(
      unvFns.find((f) => f.name === "int_caller_unv")?.status,
      unvFns.find((f) => f.name === "bv_caller_unv")?.status,
      "ext_inc_gt 调用方 Int 与 BitVec 档结论必须一致",
    );
    assert.equal(
      unvFns.find((f) => f.name === "int_caller_wrap_consistent")?.status,
      unvFns.find((f) => f.name === "bv_caller_wrap_consistent")?.status,
      "ext_wrap_lt0 调用方 Int 与 BitVec 档结论必须一致",
    );
    const unvTcb = rUnv.report?.tcb as { readonly unverifiedEnsuresCount: number };
    assert.ok(unvTcb.unverifiedEnsuresCount >= 4, "全部未证被调方调用均须记 unverified_ensures TCB");

    // 撤回变异 ⑦ 杀手（RC3）：调用未标 @verify 的外部/普通被调方，实参使其 requires a + b > 0 溢出时调用点必报 spec_wf 证伪
    const rRc3 = runVerify({
      "rc3_unverified_req.jn": `
fn unverified_callee(a: i64, b: i64) -> i64
    requires a + b > 0
{
    return 0
}

@verify("contracts")
fn rc3_caller_int() -> i64 {
    return unverified_callee(9223372036854775807, 1)
}

@verify("contracts")
fn rc3_caller_bv(k: i64) -> i64 {
    val _m: i64 = k & 1
    return unverified_callee(9223372036854775807, 1)
}
`,
    }, "rc3_unverified_req.jn");
    assert.equal(rRc3.status, 1, "RC3：未证被调方溢出 requires 在调用点必证伪");
    for (const name of ["rc3_caller_int", "rc3_caller_bv"]) {
      const f = getFns(rRc3.report).find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(f?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), `${name} 必报 spec_wf 证伪`);
    }
  });

  test("FVM-4 健全性锁 Havoc spec_wf 与 decreases 退出态门控 wf0_i（撤回变异 ③ 与 ⑩ 杀手）", () => {
    // 撤回变异 ③ 杀手：x = 1 入环、循环体置 x = 1，Base 与 Latch 均真，唯有 Havoc 切面 spec_wf 拦截 invariant 1 / x == 1 / x
    const rHavoc = runVerify({
      "havoc_spec_wf_kill.jn": `
@verify("contracts")
fn havoc_spec_wf_kill(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    var x: i64 = 1
    var i: i64 = 0
    while i < n
        invariant 1 / x == 1 / x
    {
        x = 1
        i = i + 1
    }
    return x
}
`,
    }, "havoc_spec_wf_kill.jn");
    assert.equal(rHavoc.status, 1, "Havoc 切面必须在 assume(I) 前检查 spec_wf 并拦截 invariant 1 / x == 1 / x");
    assert.ok(findGoal(rHavoc.report, "spec_wf", "falsified") !== undefined, "必报 spec_wf 证伪");

    // 撤回变异 ⑩ 杀手：n == 0 或空切片退出态不进入 bodyBlock，wf0_i 仅在 bodyBlock 门控断言才零误报
    const rExitGated = runVerify({
      "dec_exit_gated.jn": `
@verify("full")
fn dec_exit_gated_div(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
        decreases (n - i) + (0 / n)
    {
        i = i + 1
    }
    return i
}

@verify("full")
fn dec_exit_gated_idx(s: []i64) -> isize {
    var i: isize = 0
    while i < s.len()
        invariant 0 <= i && i <= s.len()
        decreases (s.len() - i) + (0 * s[0])
    {
        i = i + 1
    }
    return i
}
`,
    }, "dec_exit_gated.jn");
    assert.equal(rExitGated.status, 0, `退出态门控 wf0_i 正例必证毕: ${rExitGated.stdout}\n${rExitGated.stderr}`);
    assert.equal(rExitGated.report?.status, "verified");
  });

  test("FVM-4 健全性锁 RC2 动态位宽 mathOnly（192 位三因子乘积、-i64.MIN、/与% 含除零、32 位 isize/usize 与自递归；撤回变异 ④ 杀手）", () => {
    // 1. 64 位 BitVec 三因子乘积模 2^130 陷阱假等式必证伪（2^44 * 2^44 * 2^44 == 2^132 ≡ 0 mod 2^130）
    const rMulTrap = runVerify({
      "rc2_mul192_trap.jn": `
@verify("contracts")
fn bv_mul192_false_eq() -> i64 {
    val a: i64 = 17592186044416
    val b: i64 = 17592186044416
    val c: i64 = 17592186044416
    val _m: i64 = a & 1
    var i: i64 = 0
    while i < 1
        invariant a * b * c == 0
    {
        i = i + 1
    }
    return i
}
`,
    }, "rc2_mul192_trap.jn");
    assert.equal(rMulTrap.status, 1, "RC2：192 位动态位宽下 (2^44)^3 == 0 必证伪（不得在 130 位回绕假通过）");
    assert.equal(getFns(rMulTrap.report)[0]?.encoding, "bitvec");
    assert.ok(findGoal(rMulTrap.report, "loop_inv_base", "falsified") !== undefined);

    // 2. 双档一致正例：三因子乘积恒等、-i64.MIN > 0、向零截断 / 与 %（含 (-3)/2 == -1）、自递归 decreases
    const rRc2Pos = runVerify({
      "rc2_dual_pos.jn": `
@verify("full")
fn math_int_ok(a: i64, b: i64, c: i64, n: i64) -> i64
    requires a >= 1 && a <= 100 && b >= 1 && b <= 100 && c >= 1 && c <= 100 && n >= 0 && n <= 10
{
    var i: i64 = 0
    val min_v: i64 = -9223372036854775808
    while i < n
        invariant 0 <= i && i <= n
        invariant a * b * c == c * b * a && a * b * c > 0
        invariant -min_v > 0
        invariant (-3) / 2 == -1 && (-3) % 2 == -1
        invariant i + (n - i) / 2 <= n
        decreases n - i
    {
        i = i + 1
    }
    return i
}

@verify("full")
fn math_bv_ok(a: i64, b: i64, c: i64, n: i64) -> i64
    requires a >= 1 && a <= 100 && b >= 1 && b <= 100 && c >= 1 && c <= 100 && n >= 0 && n <= 10
{
    val _m: i64 = a & 1
    var i: i64 = 0
    val min_v: i64 = -9223372036854775808
    while i < n
        invariant 0 <= i && i <= n
        invariant a * b * c == c * b * a && a * b * c > 0
        invariant -min_v > 0
        invariant (-3) / 2 == -1 && (-3) % 2 == -1
        invariant i + (n - i) / 2 <= n
        decreases n - i
    {
        i = i + 1
    }
    return i
}

@verify("full")
fn rec_bv_dec(lo: i64, hi: i64) -> i64
    requires lo <= hi && lo >= -1000 && hi <= 1000
    decreases hi - lo
{
    val _m: i64 = lo & 1
    if lo == hi {
        return lo
    }
    return rec_bv_dec(lo + 1, hi)
}
`,
    }, "rc2_dual_pos.jn");
    assert.equal(rRc2Pos.status, 0, `RC2 Int/BitVec 双档正例与自递归 decreases 必全证毕: ${rRc2Pos.stdout}\n${rRc2Pos.stderr}`);
    const rc2PosFns = getFns(rRc2Pos.report);
    assert.equal(rc2PosFns.find((f) => f.name === "math_int_ok")?.encoding, "int");
    assert.equal(rc2PosFns.find((f) => f.name === "math_bv_ok")?.encoding, "bitvec");
    assert.equal(rc2PosFns.find((f) => f.name === "rec_bv_dec")?.encoding, "bitvec");

    // 3. BitVec 档一元 -i64.MIN < 0 假命题必证伪，且 BitVec 循环不变式除零必报 spec_wf 证伪
    const rRc2Neg = runVerify({
      "rc2_bv_neg.jn": `
@verify("contracts")
fn bv_neg_min_false() -> i64 {
    val x: i64 = -9223372036854775808
    val _m: i64 = x & 1
    var i: i64 = 0
    while i < 1
        invariant -x < 0
    {
        i = i + 1
    }
    return i
}

@verify("contracts")
fn bv_inv_div_zero(z: i64) -> i64 {
    val _m: i64 = z & 1
    var i: i64 = 0
    while i < 1
        invariant i / z == 0
    {
        i = i + 1
    }
    return i
}
`,
    }, "rc2_bv_neg.jn");
    assert.equal(rRc2Neg.status, 1);
    const fNegMin = getFns(rRc2Neg.report).find((f) => f.name === "bv_neg_min_false");
    assert.equal(fNegMin?.encoding, "bitvec");
    assert.equal(fNegMin?.status, "falsified");
    const fDivZ = getFns(rRc2Neg.report).find((f) => f.name === "bv_inv_div_zero");
    assert.equal(fDivZ?.encoding, "bitvec");
    assert.equal(fDivZ?.status, "falsified");
    assert.ok(fDivZ?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"), "BitVec 循环不变式除零必报 spec_wf 证伪");

    // 4. RC2 32 位目标字长（--target-bits=32）：usize 33 位与 math_int d0_i sort 一致实跑锁
    const rRc2Bits32 = runVerify({
      "rc2_bits32.jn": `
@verify("full")
fn bv_math_bits32(lo: isize, hi: isize, u: usize) -> isize
    requires lo >= -100 && lo <= hi && hi <= 100 && u >= 2147483648
{
    val _m: usize = u & 1
    var i: isize = lo
    while i < hi
        invariant lo <= i && i <= hi
        invariant u + 1 > 2147483648
        decreases hi - i
    {
        i = i + 1
    }
    return i
}
`,
    }, "rc2_bits32.jn", ["--target-bits=32"]);
    assert.equal(rRc2Bits32.status, 0, `RC2 32位 BitVec mathOnly + d0_i 必证毕: ${rRc2Bits32.stdout}\n${rRc2Bits32.stderr}`);
    assert.equal(getFns(rRc2Bits32.report)[0]?.encoding, "bitvec");
  });

  test("FVM-4 正例锁：短路 spec_wf（&& / || / if / ?? / match / 顺序 requires）零误报（撤回变异 ⑧ 杀手）", () => {
    const rSc = runVerify({
      "spec_wf_short_circuit_ok.jn": `
enum Mode {
    Safe(i64)
    Zero
}

@verify("contracts")
pub fn sc_guarded_specs(s: []i64, i: isize, a: i64, b: i64, opt: i64?, m: Mode) -> i64
    requires i >= 0 && i < s.len() && s[i] >= 0
    requires b == 0 || (a >= 0 && a / b >= 0)
    requires (if b != 0 && a >= 0 { a / b } else { 0 }) >= 0
    requires (opt ?? (if b != 0 && a >= 0 { a / b } else { 0 })) >= 0
    requires match m {
        Mode.Safe(d) if d != 0 && a >= 0 -> a / d >= 0
        Mode.Safe(_) -> true
        Mode.Zero -> true
    }
    ensures result == s[i]
{
    return s[i]
}
`,
    }, "spec_wf_short_circuit_ok.jn");
    assert.equal(rSc.status, 0, `短路守卫 spec_wf 正例必须零误报证毕: ${rSc.stdout}\n${rSc.stderr}`);
    assert.equal(rSc.report?.status, "verified");
  });

  test("FVM-4 健全性锁 RB3（rw08）：语句级 @trusted 内 if/match 值分支块尾含 mut 调用必失败关闭（撤回变异 ⑥ 杀手）", () => {
    const rRb3 = runVerify({
      "rb3_rw08.jn": `
fn g(mut y: i64) -> i64 {
    y = 42
    return 1
}

@verify("contracts")
fn rb3_if_tail(c: bool) -> i64
    ensures result == 0
{
    var x: i64 = 0
    var z: i64 = 0
    @trusted("ext")
    z = if c { g(mut x) } else { 0 }
    return x
}

@verify("contracts")
fn rb3_match_tail(c: bool) -> i64
    ensures result == 0
{
    var x: i64 = 0
    var z: i64 = 0
    @trusted("ext")
    z = match c {
        true -> { g(mut x) }
        false -> { 0 }
    }
    return x
}
`,
    }, "rb3_rw08.jn");
    assert.equal(rRb3.status, 1, "RB3：@trusted 内 if/match 分支块尾含 mut 调用必须失败关闭");
    for (const name of ["rb3_if_tail", "rb3_match_tail"]) {
      const f = getFns(rRb3.report).find((x) => x.name === name);
      assert.equal(f?.status, "unsupported", `${name} 必报 unsupported`);
    }
  });

  test("FVM-4 健全性锁：分支 spec_wf 负例（if else / ?? 回退臂 / match 臂体未守卫除零必报 spec_wf 证伪）", () => {
    const rBranchWf = runVerify({
      "branch_wf_negative.jn": `
@verify("contracts")
fn if_else_wf(c: bool, d: i64) -> i64
    ensures if c { true } else { 100 / d == 100 / d }
{
    return 0
}

@verify("contracts")
fn coalesce_wf(o: i64?, d: i64) -> i64
    ensures (o ?? (100 / d)) == (o ?? (100 / d))
{
    return 0
}

@verify("contracts")
fn match_wf(o: i64?) -> i64
    ensures match o {
        some(v) -> 100 / v == 100 / v
        null -> true
    }
{
    return 0
}
`,
    }, "branch_wf_negative.jn");
    assert.equal(rBranchWf.status, 1, "if else / ?? 回退臂 / match 臂体未守卫除零必须证伪");
    for (const name of ["if_else_wf", "coalesce_wf", "match_wf"]) {
      const f = getFns(rBranchWf.report).find((x) => x.name === name);
      assert.equal(f?.status, "falsified", `${name} 必证伪`);
      assert.ok(
        f?.goals?.some((g) => g.kind === "spec_wf" && g.status === "falsified"),
        `${name} 必报 spec_wf 证伪`,
      );
    }
  });

  test("FVM-4 健全性锁 RC2 除法位宽：x = i64.MIN 时 invariant x / -1 > 0 双档证毕、< 0 双档证伪", () => {
    const rMinDiv = runVerify({
      "rc2_min_div_neg1.jn": `
@verify("contracts")
fn min_div_pos(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    val x: i64 = -9223372036854775807 - 1
    var i: i64 = 0
    while i < n
        invariant x / -1 > 0
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}

@verify("contracts")
fn min_div_neg_false(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    val x: i64 = -9223372036854775807 - 1
    var i: i64 = 0
    while i < n
        invariant x / -1 < 0
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}

@verify("contracts")
fn min_div_pos_bv(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    val _m: i64 = n & 1
    val x: i64 = -9223372036854775807 - 1
    var i: i64 = 0
    while i < n
        invariant x / -1 > 0
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}

@verify("contracts")
fn min_div_neg_false_bv(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    val _m: i64 = n & 1
    val x: i64 = -9223372036854775807 - 1
    var i: i64 = 0
    while i < n
        invariant x / -1 < 0
        invariant 0 <= i && i <= n
    {
        i += 1
    }
    return i
}
`,
    }, "rc2_min_div_neg1.jn");
    assert.equal(rMinDiv.status, 1, "min_div_neg_false 与 min_div_neg_false_bv 必须证伪");
    const fPosInt = getFns(rMinDiv.report).find((x) => x.name === "min_div_pos");
    const fNegInt = getFns(rMinDiv.report).find((x) => x.name === "min_div_neg_false");
    const fPosBv = getFns(rMinDiv.report).find((x) => x.name === "min_div_pos_bv");
    const fNegBv = getFns(rMinDiv.report).find((x) => x.name === "min_div_neg_false_bv");
    assert.equal(fPosInt?.encoding, "int");
    assert.equal(fPosInt?.status, "verified", "Int 档 i64.MIN / -1 > 0 必证毕");
    assert.equal(fNegInt?.encoding, "int");
    assert.equal(fNegInt?.status, "falsified", "Int 档 i64.MIN / -1 < 0 必证伪");
    assert.equal(fPosBv?.encoding, "bitvec");
    assert.equal(fPosBv?.status, "verified", "BitVec 档 i64.MIN / -1 > 0 必证毕（65 位零回绕）");
    assert.equal(fNegBv?.encoding, "bitvec");
    assert.equal(fNegBv?.status, "falsified", "BitVec 档 i64.MIN / -1 < 0 必证伪（不得在 64 位回绕假通过）");
  });

  // =========================================================================
  // 九、FVM-5 组件 1D 两步契约与循环空洞检测、RC5 豁免与 --deny-vacuous
  // =========================================================================

  test("FVM-5 FV_VACUOUS_REQUIRES：p13（Int/BitVec 双档）与 pub fn 入口矛盾 struct invariant 均精准报空洞，--deny-vacuous 返回退出码 1", () => {
    const p13Src = `
@verify("contracts")
fn impossible_int(x: i64) -> i64
    requires x > 0 && x < 0
    ensures result == 42 && result == 43
{
    return x
}

@verify("contracts")
fn impossible_bv(x: i64) -> i64
    requires x > 0 && x < 0
    ensures false
{
    val _m: i64 = x & 1
    return x
}
`;
    const rDef = runVerify({ "p13.jn": p13Src }, "p13.jn");
    assert.equal(rDef.status, 0, `默认未传 --deny-vacuous 退出码必须为 0，实测 ${rDef.status}`);
    assert.equal(rDef.report?.status, "verified");
    for (const [fnName, enc] of [["impossible_int", "int"], ["impossible_bv", "bitvec"]] as const) {
      const f: FnLike | undefined = getFns(rDef.report).find((x) => x.name === fnName);
      assert.ok(f !== undefined && f.status === "verified", `${fnName} 应证毕`);
      assert.equal(f.encoding, enc);
      assert.equal(f.vacuityStatus, "vacuous", `${fnName} 必须标 vacuityStatus=vacuous`);
      const ws = f.warnings ?? [];
      assert.ok(ws.some((w) => w.code === "FV_VACUOUS_REQUIRES"), `${fnName} 必报 FV_VACUOUS_REQUIRES`);
      assert.ok(!ws.some((w) => w.code === "FV_VACUOUS_NO_RETURN"), `${fnName} 入口永假时必须跳过查询 ②`);
    }

    const rDeny = runVerify({ "p13.jn": p13Src }, "p13.jn", ["--deny-vacuous"]);
    assert.equal(rDeny.status, 1, "--deny-vacuous 遇 FV_VACUOUS_REQUIRES 必须返回退出码 1");
    assert.equal(rDeny.report?.status, "vacuous");
    assert.equal(rDeny.report?.vacuousDeniedCount, 2);

    // pub fn 入口矛盾 struct invariant 同样触发 FV_VACUOUS_REQUIRES
    const contraStructSrc = `
@verify("contracts")
struct Contra {
    v: i64,
    invariant self.v > 0 && self.v < 0
}
impl Contra {
    @verify("contracts")
    pub fn read(self) -> i64
        ensures result == 999
    {
        return self.v
    }
}
`;
    const rStDef = runVerify({ "contra_struct.jn": contraStructSrc }, "contra_struct.jn");
    assert.equal(rStDef.status, 0);
    const fRead = getFns(rStDef.report).find((x) => x.name === "Contra.read");
    assert.equal(fRead?.vacuityStatus, "vacuous");
    assert.ok((fRead?.warnings ?? []).some((w) => w.code === "FV_VACUOUS_REQUIRES"));
    const rStDeny = runVerify({ "contra_struct.jn": contraStructSrc }, "contra_struct.jn", ["--deny-vacuous"]);
    assert.equal(rStDeny.status, 1);
    assert.equal(rStDeny.report?.status, "vacuous");
  });

  test("FVM-5 FV_VACUOUS_NO_RETURN（非豁免）：@trusted 首句/循环前后调用 TCB 机械归因、不可达早退分支、无循环调 ensures false 与 32 位对照", () => {
    const src = `
@trusted("harmless post")
fn harmless(x: i64) -> i64
    ensures result >= 0
{
    return 0
}

@trusted("bogus axiom")
fn bogus_false() -> void
    ensures false
{
}

@verify("contracts")
fn first_stmt_tcb(x: i64) -> i64
    ensures result == 1
{
    bogus_false()
    return x
}

@verify("contracts")
fn mixed_tcb_attr(x: i64) -> i64
    ensures result == 1
{
    val _h: i64 = harmless(x)
    bogus_false()
    return _h
}

// 依据组件 1D #3 “显式发散归因”解释性细化：循环体起始可达为 sat 才算活跃发散循环，
// 循环前 @trusted assume(false) 使循环本身不可达，绝不误判为 RC5 显式发散豁免。
@verify("contracts")
fn tcb_before_normal_loop(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures false
{
    bogus_false()
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        i = i + 1
    }
    return i
}

@verify("contracts")
fn normal_loop_then_tcb(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures false
{
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        i = i + 1
    }
    bogus_false()
    return i
}

@verify("contracts")
fn dead_early_ret_with_loop(x: i64) -> i64
    requires x >= 0
    ensures false
{
    if x < 0 {
        return 1
    }
    while true
        invariant true
    {
    }
    return 0
}

@verify("contracts")
fn diverging_callee() -> i64
    ensures false
{
    while true
        invariant true
    {
    }
    return 0
}

// 锁定符合 RC5 字面的已知行为：调用 contracts 档已证毕 ensures false 被调方、调用方自身无循环 -> 非豁免
@verify("contracts")
fn caller_no_loop_calls_diverging() -> i64
    ensures result == 42
{
    val r: i64 = diverging_callee()
    return r
}
`;
    const rDef = runVerify({ "no_ret.jn": src }, "no_ret.jn");
    assert.equal(rDef.status, 0, `默认未传 --deny-vacuous 退出码必须为 0：\n${rDef.stdout}\n${rDef.stderr}`);
    const fns = getFns(rDef.report);

    const fFirst = fns.find((x) => x.name === "first_stmt_tcb");
    assert.ok(fFirst !== undefined && fFirst.vacuityStatus === "vacuous");
    const wFirst = (fFirst.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wFirst !== undefined, "首句 @trusted 调用必须报 FV_VACUOUS_NO_RETURN 而非被前缀吞成 FV_VACUOUS_REQUIRES");
    assert.equal(wFirst.exemptReason, undefined);
    assert.ok(
      (wFirst.tcbAttribution ?? []).some((t) => t.calleeFnKey?.endsWith(":bogus_false")),
      "必须附带指向 bogus_false 的 TCB 归因",
    );

    const fMixed = fns.find((x) => x.name === "mixed_tcb_attr");
    const wMixed = (fMixed?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wMixed !== undefined);
    assert.ok(
      (wMixed.tcbAttribution ?? []).some((t) => t.calleeFnKey?.endsWith(":bogus_false")),
      "机械依赖判据必须归因到 bogus_false",
    );
    assert.ok(
      !(wMixed.tcbAttribution ?? []).some((t) => t.calleeFnKey?.endsWith(":harmless")),
      "机械依赖判据绝不把无害的 harmless 误归入 tcbAttribution",
    );

    const fBefore = fns.find((x) => x.name === "tcb_before_normal_loop");
    const wBefore = (fBefore?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wBefore !== undefined && wBefore.exemptReason === undefined, "循环前 @trusted assume(false) 不得获 RC5 豁免");
    assert.ok((wBefore.tcbAttribution ?? []).some((t) => t.calleeFnKey?.endsWith(":bogus_false")));

    const fAfter = fns.find((x) => x.name === "normal_loop_then_tcb");
    const wAfter = (fAfter?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wAfter !== undefined && wAfter.exemptReason === undefined, "循环后 @trusted assume(false) 不得获 RC5 豁免");
    assert.ok((wAfter.tcbAttribution ?? []).some((t) => t.calleeFnKey?.endsWith(":bogus_false")));

    const fEarly = fns.find((x) => x.name === "dead_early_ret_with_loop");
    const wEarly = (fEarly?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wEarly !== undefined && wEarly.exemptReason === undefined, "含不可达早退返回分支不得获 RC5 豁免");

    const fCallee = fns.find((x) => x.name === "diverging_callee");
    const wCallee = (fCallee?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.equal(wCallee?.exemptReason, "explicit_divergence_contracts");

    const fCaller = fns.find((x) => x.name === "caller_no_loop_calls_diverging");
    const wCaller = (fCaller?.warnings ?? []).find((w) => w.code === "FV_VACUOUS_NO_RETURN");
    assert.ok(wCaller !== undefined && wCaller.exemptReason === undefined, "调用方自身无循环时不获 RC5 豁免");

    const rDeny = runVerify({ "no_ret.jn": src }, "no_ret.jn", ["--deny-vacuous"]);
    assert.equal(rDeny.status, 1, "--deny-vacuous 遇非豁免 FV_VACUOUS_NO_RETURN 必须退出 1");
    assert.equal(rDeny.report?.status, "vacuous");

    // 32 位对照锁
    const r32 = runVerify({ "no_ret.jn": src }, "no_ret.jn", ["--target-bits=32", "--deny-vacuous"]);
    assert.equal(r32.status, 1, "32 位档 --deny-vacuous 同样拦截非豁免 FV_VACUOUS_NO_RETURN");
    assert.equal(r32.report?.status, "vacuous");
  });

  test("FVM-5 RC5 发散豁免与 -> never 端到端验证（Q1=A + FC-10 非顶层返回位失败关闭）", () => {
    const okSrc = `
@verify("contracts")
fn serve_p14(n: i64) -> i64
    ensures false
{
    var k: i64 = n
    while true
        invariant true
    {
        k = 0
    }
    return k
}

@verify("contracts")
fn serve_dual_branch(flag: bool) -> i64
    ensures false
{
    if flag {
        while true
            invariant true
        {
        }
    } else {
        while true
            invariant true
        {
        }
    }
    return 0
}

@verify("contracts")
fn serve_nested() -> i64
    ensures false
{
    while true
        invariant true
    {
        while true
            invariant true
        {
        }
    }
    return 0
}

@verify("contracts")
fn diverge_never_ok(x: i64) -> never
    requires x > 0
    ensures false
{
    while true
        invariant true
    {
    }
}
`;
    const rOk = runVerify({ "rc5_ok.jn": okSrc }, "rc5_ok.jn", ["--deny-vacuous"]);
    assert.equal(rOk.status, 0, `RC5 豁免与 -> never 豁免在 --deny-vacuous 下必须退出 0：\n${rOk.stdout}\n${rOk.stderr}`);
    assert.equal(rOk.report?.status, "verified");
    const fns = getFns(rOk.report);
    for (const name of ["serve_p14", "serve_dual_branch", "serve_nested"]) {
      const f = fns.find((x) => x.name === name);
      assert.ok(f !== undefined && f.status === "verified", `${name} 应证毕`);
      const w = (f.warnings ?? []).find((x) => x.code === "FV_VACUOUS_NO_RETURN");
      assert.equal(w?.exemptReason, "explicit_divergence_contracts", `${name} 必标 explicit_divergence_contracts`);
    }
    const fNever = fns.find((x) => x.name === "diverge_never_ok");
    assert.ok(fNever !== undefined && fNever.status === "verified");
    assert.equal(fNever.vacuityStatus, "checked", "-> never 且 requires 可满足时豁免查询 ② 并标 checked");
    assert.equal((fNever.warnings ?? []).length, 0);

    // -> never 零目标路径（无 invariant）且 requires 永假时仍必须捕获 FV_VACUOUS_REQUIRES
    const neverVacReqSrc = `
@verify("contracts")
fn diverge_never_bad_req(x: i64) -> never
    requires x > 0 && x < 0
    ensures false
{
    while true {
    }
}
`;
    const rNeverBad = runVerify({ "never_bad_req.jn": neverVacReqSrc }, "never_bad_req.jn", ["--deny-vacuous"]);
    assert.equal(rNeverBad.status, 1, "-> never 永假 requires 在 --deny-vacuous 下必须退出 1");
    assert.equal(rNeverBad.report?.status, "vacuous");
    const fNB = getFns(rNeverBad.report).find((x) => x.name === "diverge_never_bad_req");
    assert.ok((fNB?.warnings ?? []).some((w) => w.code === "FV_VACUOUS_REQUIRES"));

    // FC-10：非顶层返回位 never（形参、尾表达式调用 -> never、局部 val: never + return、never?、[]never、struct 字段）均须干净报 FV_UNSUPPORTED_CONSTRUCT
    const fc10Cases: readonly [string, string][] = [
      ["param_never", `@verify("contracts") fn f(x: never) -> i64 { return 0 }`],
      [
        "tail_expr_never",
        `@verify("contracts") fn h() -> never { while true invariant true {} }\n@verify("contracts") fn f() -> never { h() }`,
      ],
      [
        "local_ret_never",
        `@verify("contracts") fn h() -> never { while true invariant true {} }\n@verify("contracts") fn f() -> never { val x: never = h(); return x }`,
      ],
      ["opt_never", `@verify("contracts") fn f(x: never?) -> i64 { return 0 }`],
      ["slice_never", `@verify("contracts") fn f(s: []never) -> i64 { return 0 }`],
      ["struct_never", `struct HN { a: never }\n@verify("contracts") fn f(s: HN) -> i64 { return 0 }`],
    ];
    for (const [label, code] of fc10Cases) {
      const rFc = runVerify({ [`${label}.jn`]: code }, `${label}.jn`);
      assert.equal(rFc.status, 1, `FC-10(${label}) 必须退出 1`);
      assert.equal(rFc.report?.status, "unsupported", `FC-10(${label}) 必须干净报 unsupported 而非内部崩溃`);
      const targetFn = getFns(rFc.report).find((x) => x.name === "f");
      assert.equal(targetFn?.status, "unsupported", `FC-10(${label}) 函数 f 必为 unsupported`);
    }
  });

  test("FVM-5 FV_VACUOUS_LOOP_BODY：带 ensures 非常量界循环告警且 --deny-vacuous 退出 0；无 invariant/常量界/无 ensures 跳过", () => {
    const src = `
@verify("contracts")
fn bad_inv_while_int(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == n
{
    var i: i64 = n
    while i < n
        invariant i == n
    {
        i = i + 1
    }
    return i
}

@verify("contracts")
fn bad_inv_while_bv(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == n
{
    val _m: i64 = n & 1
    var i: i64 = n
    while i < n
        invariant i == n
    {
        i = i + 1
    }
    return i
}

@verify("contracts")
fn zero_iter_for_with_inv(n: i64) -> i64
    requires n == 0
    ensures result == 0
{
    var s: i64 = 0
    for i in 0..n
        invariant s == 0
    {
        s = s + 1
    }
    return s
}

@verify("contracts")
fn const_empty_for_skipped() -> i64
    ensures result == 0
{
    var s: i64 = 0
    for i in 0..0
        invariant s == 0
    {
        s = s + 1
    }
    return s
}

@verify("contracts")
fn const_false_while_skipped() -> i64
    ensures result == 0
{
    var s: i64 = 0
    while false
        invariant s == 0
    {
        s = s + 1
    }
    return s
}

@verify("contracts")
fn no_user_inv_loop_skipped(n: i64) -> i64
    requires n == 0
    ensures result == 0
{
    val s: i64 = 0
    for i in 0..n {
        val _k: i64 = i
    }
    return s
}

@verify("contracts")
fn no_ensures_loop_skipped(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    var i: i64 = n
    while i < n
        invariant i == n
    {
        i = i + 1
    }
    return i
}
`;
    const r = runVerify({ "loop_body.jn": src }, "loop_body.jn", ["--deny-vacuous"]);
    assert.equal(r.status, 0, `仅含 FV_VACUOUS_LOOP_BODY 时 --deny-vacuous 退出码仍必须为 0：\n${r.stdout}\n${r.stderr}`);
    assert.equal(r.report?.status, "verified");
    const fns = getFns(r.report);

    for (const name of ["bad_inv_while_int", "bad_inv_while_bv", "zero_iter_for_with_inv"]) {
      const f = fns.find((x) => x.name === name);
      assert.ok(f !== undefined && f.status === "verified");
      assert.equal(f.vacuityStatus, "vacuous", `${name} 应标 vacuityStatus=vacuous`);
      assert.ok((f.warnings ?? []).some((w) => w.code === "FV_VACUOUS_LOOP_BODY"), `${name} 必报 FV_VACUOUS_LOOP_BODY`);
    }
    assert.equal(fns.find((x) => x.name === "bad_inv_while_bv")?.encoding, "bitvec");

    for (const name of ["const_empty_for_skipped", "const_false_while_skipped", "no_user_inv_loop_skipped"]) {
      const f = fns.find((x) => x.name === name);
      assert.ok(f !== undefined && f.status === "verified");
      assert.equal(f.vacuityStatus, "checked", `${name} 应为 checked 且不发循环体噪音`);
      assert.equal((f.warnings ?? []).length, 0, `${name} 必须 0 告警`);
    }

    const fNoEns = fns.find((x) => x.name === "no_ensures_loop_skipped");
    assert.ok(fNoEns !== undefined && fNoEns.status === "verified");
    assert.equal(fNoEns.vacuityStatus, "skipped", "无 ensures 的 contracts 函数必须跳过空洞检测");
    assert.equal((fNoEns.warnings ?? []).length, 0);
  });

  test("FVM-5 合法正常函数、BitVec 与有界内联零误报（--deny-vacuous 全绿且 vacuityStatus=checked，64/32 双位宽）", () => {
    const src = `
fn helper_clamp(x: i64, hi: i64) -> i64 {
    if x > hi {
        return hi
    }
    return x
}

@verify("full")
fn with_inline_and_loop(s: []i64, target: i64) -> isize
    ensures result >= -1 && result < s.len()
{
    var lo: isize = 0
    var hi: isize = s.len()
    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= s.len()
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        val v: i64 = s[mid]
        if v == target {
            return mid
        } else if v < target {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return -1
}

@verify("contracts")
fn inline_caller(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result >= 0 && result <= 50
{
    return helper_clamp(x, 50)
}

@verify("contracts")
fn bv_mask_ok(x: u64) -> u64
    ensures result <= 255
{
    return x & 255
}

@verify("full")
fn slice_ops_reverse_like(s: mut []i64) -> void
    ensures s.len() == old(s.len())
{
    val n: isize = s.len()
    if n <= 1 {
        return
    }
    var i: isize = 0
    var j: isize = n - 1
    while i < j
        invariant 0 <= i && 0 <= j && j < n && i + j == n - 1
        decreases j - i
    {
        s.swap(i, j)
        i = i + 1
        j = j - 1
    }
}
`;
    for (const bits of ["64", "32"] as const) {
      const r = runVerify({ "clean.jn": src }, "clean.jn", [`--target-bits=${bits}`, "--deny-vacuous"]);
      assert.equal(r.status, 0, `${bits}位合法正常函数 --deny-vacuous 必须退出 0：\n${r.stdout}\n${r.stderr}`);
      assert.equal(r.report?.status, "verified");
      for (const name of ["with_inline_and_loop", "inline_caller", "bv_mask_ok", "slice_ops_reverse_like"]) {
        const f: FnLike | undefined = getFns(r.report).find((x) => x.name === name);
        assert.ok(f !== undefined && f.status === "verified");
        assert.equal(f.vacuityStatus, "checked", `${bits}位 ${name} 必须 vacuityStatus=checked`);
        assert.equal((f.warnings ?? []).length, 0, `${bits}位 ${name} 必须 0 空洞告警`);
      }
    }
  });

  test("FVM-5 未证毕跳过（skipped）与极低预算触发 inconclusive 如实上浮", () => {
    const falsSrc = `
@verify("contracts")
fn fails_ensures(x: i64) -> i64
    requires x > 0 && x < 0
    ensures result == 1
{
    val y: i64 = 10 / x
    return y
}

@verify("contracts")
fn real_fail(x: i64) -> i64
    requires x >= 0
    ensures result > 0
{
    return x
}
`;
    const rFals = runVerify({ "fals.jn": falsSrc }, "fals.jn", ["--deny-vacuous"]);
    assert.equal(rFals.status, 1);
    assert.equal(rFals.report?.status, "falsified");
    const fReal = getFns(rFals.report).find((x) => x.name === "real_fail");
    assert.equal(fReal?.status, "falsified");
    assert.equal(fReal?.vacuityStatus, "skipped", "含失败目标函数必须跳过空洞检测");
    assert.equal((fReal?.warnings ?? []).length, 0);

    // 极低 rlimit：BitVec 64 位乘法因数分解无 spec_wf 目标，ensures a == a 快速证毕，入口 requires 可满足性在 rlimit=500 下返回 unknown -> inconclusive
    const nlSrc = `
@verify("contracts")
fn bv_factor_inconclusive(a: u64, b: u64) -> u64
    requires a > 1 && b > 1
    requires a.wrapping_mul(b) == 18446744073709551557
    ensures a == a
{
    val _m: u64 = a & 1
    return a
}
`;
    const rInc = runVerify({ "nl_inc.jn": nlSrc }, "nl_inc.jn", ["--rlimit=500", "--deny-vacuous"]);
    const fNl: FnLike | undefined = getFns(rInc.report).find((x) => x.name === "bv_factor_inconclusive");
    assert.ok(fNl !== undefined && fNl.status === "verified", "恒真 ensures a == a 应在 rlimit=500 下证毕");
    assert.equal(
      fNl.vacuityStatus,
      "inconclusive",
      `64 位 BitVec 因数分解入口 requires 在 rlimit=500 下必须如实上浮 vacuityStatus=inconclusive，实测 ${JSON.stringify(fNl)}`,
    );
    assert.equal(rInc.status, 0, "vacuityStatus=inconclusive 不进 --deny-vacuous 阻断集，退出码应为 0");
  });

  test("R2p 健全性锁：同头嵌套泛型聚合体（Box<Box<K>> / Box<Box<K>?> / Opt<Opt<K>> / Box<(Box<K>, i64)>）必报 FV_UNSUPPORTED_CONSTRUCT，Box<Box<i64>> 仍证毕", () => {
    const src = `
struct K { v: i64 }
impl K { @operator("==") fn eq(self, o: K) -> bool { return false } }
struct Box<T> { v: T }
enum Opt<T> { None, Some(T) }
@verify
fn f1(a: Box<Box<K>>) -> bool
  ensures result == true
{ return a == a }
@verify
fn f2(a: Box<Box<K>?>) -> bool
  ensures result == true
{ return a == a }
@verify
fn f3(a: Opt<Opt<K>>) -> bool
  ensures result == true
{ return a == a }
@verify
fn f4(a: Box<(Box<K>, i64)>) -> bool
  ensures result == true
{ return a == a }
@verify
fn f5(a: Box<Box<i64>>) -> bool
  ensures result == true
{ return a == a }
`;
    const r = runVerify({ "nested_eq.jn": src }, "nested_eq.jn");
    assert.equal(r.status, 1, "含同头嵌套用户 == 聚合体必须整体返回 unsupported（退出码 1）");
    assert.equal(r.report?.status, "unsupported");
    const fns = (r.report?.functions ?? []) as { readonly name: string; readonly status: string }[];
    const errs = (r.report?.errors ?? []) as { readonly code: string; readonly span?: { readonly startLine: number } }[];
    assert.ok(
      errs.filter((e) => e.code === "FV_UNSUPPORTED_CONSTRUCT").length >= 4,
      `f1..f4 须全部报 FV_UNSUPPORTED_CONSTRUCT，实得 errors=${JSON.stringify(errs)}`,
    );
    const f5 = fns.find((f) => f.name.endsWith(":f5") || f.name === "f5");
    assert.ok(f5 !== undefined && f5.status === "verified", `f5（Box<Box<i64>> 无用户 ==）须证毕，实得 ${JSON.stringify(fns)}`);
    for (const bad of ["f1", "f2", "f3", "f4"]) {
      const hit = fns.find((f) => f.name.endsWith(`:${bad}`) || f.name === bad);
      assert.ok(hit === undefined || hit.status !== "verified", `${bad} 绝不得被误证为 verified`);
    }
  });

  console.log(
    `\n[FVM-2/3a/3b/4/5 Z3 健全性套件] 通过 ${passed}，失败 ${failed}；非线性乘除：目标 ${nonlinearStats.totalGoals}（证毕 ${nonlinearStats.verified}、证伪 ${nonlinearStats.falsified}、unknown ${nonlinearStats.unknown}，耗时 ${nonlinearStats.elapsedMs}ms）。`,
  );

  return {
    skipped: false,
    z3Version: z3.version,
    passed,
    failed,
    nonlinearStats,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = runZ3SoundnessTests();
  process.exit(s.failed === 0 ? 0 : 1);
}
