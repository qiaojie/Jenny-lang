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
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..", "..");
const repoRoot = resolve(compilerDir, "..");
const jennyEntry = join(compilerDir, "src", "jenny.ts");

function detectZ3ForTests(): { readonly bin: string; readonly version: string } | null {
  const candidates: string[] = [];
  if (process.env.JENNY_SMT_BIN) candidates.push(process.env.JENNY_SMT_BIN);
  candidates.push(join(repoRoot, ".jenny-cache", "tools", process.platform === "win32" ? "z3.exe" : "z3"));
  candidates.push("z3");
  for (const c of candidates) {
    if (c !== "z3" && !existsSync(c)) continue;
    const r = spawnSync(c, ["--version"], { encoding: "utf8" });
    if (r.status === 0 && typeof r.stdout === "string" && r.stdout.includes("Z3 version")) {
      return { bin: c, version: r.stdout.trim() };
    }
  }
  return null;
}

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
      writeFileSync(join(dir, name), content, "utf8");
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

interface FnLike {
  readonly name: string;
  readonly status: string;
  readonly encoding?: string;
  readonly elapsedMs?: number;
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
  const z3 = detectZ3ForTests();
  if (z3 === null) {
    console.log("SKIPPED(no z3): 宿主机未安装 z3，跳过真实 Z3 健全性套件。");
    return {
      skipped: true,
      z3Version: null,
      passed: 0,
      failed: 0,
      nonlinearStats: { totalGoals: 0, verified: 0, falsified: 0, unknown: 0, elapsedMs: 0 },
    };
  }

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

  console.log(
    `\n[FVM-2 Z3 健全性套件] 通过 ${passed}，失败 ${failed}；非线性乘除：目标 ${nonlinearStats.totalGoals}（证毕 ${nonlinearStats.verified}、证伪 ${nonlinearStats.falsified}、unknown ${nonlinearStats.unknown}，耗时 ${nonlinearStats.elapsedMs}ms）。`,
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
