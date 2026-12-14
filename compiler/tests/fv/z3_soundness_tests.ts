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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

pub struct BoundedCounter {
    cur: i64
    cap: i64
}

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
pub struct SpanP {
    lo: i64
    hi: i64
}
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

  test("FVM-3a Q1 健全性锁 R5：被导入模块仅在 .jn 写 impl Eq / @operator(\"==\") 的类型作为聚合体分量必失败关闭", () => {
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
          "```",
        ].join("\n"),
        "src/dep_eq.jn": [
          "module dep_eq",
          "",
          "pub struct Imp {",
          "    pub x: i64",
          "}",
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

  console.log(
    `\n[FVM-2/3a Z3 健全性套件] 通过 ${passed}，失败 ${failed}；非线性乘除：目标 ${nonlinearStats.totalGoals}（证毕 ${nonlinearStats.verified}、证伪 ${nonlinearStats.falsified}、unknown ${nonlinearStats.unknown}，耗时 ${nonlinearStats.elapsedMs}ms）。`,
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
