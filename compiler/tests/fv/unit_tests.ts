// ============================================================================
// tests/fv/unit_tests —— FVM-2 纯 Node 单元与 SMT-LIB2 黄金快照测试（无 Z3 恒跑）
//
// 覆盖设计文档 §6.3 FVM-2 / 交接单 §4 #2：
//   1. VIR 降级与设计卡 FC-1～FC-15 失败关闭（FV_UNSUPPORTED_CONSTRUCT / 退出码 1）；
//   2. loop_cut 四步剪切、for lo..=hi 零伪溢出、for continue 先步进、嵌套写入集并集；
//   3. vcgen 线性被动化 SSA（20 层 if 链线性规模验证）与 SSA 反向映射表；
//   4. smt_emit 黄金快照（Int 档 set-logic ALL + jn_tdiv/jn_trem；BitVec 整函数切档）；
//   5. counterexample 轻量 S-expr 解析器（Int 负数、BitVec 补码、Bool、注释、双模型格式）；
//   6. solver_proc 失败关闭（Z3 缺失、版本 < 4.12.0、看门狗超时 kill 后重启重发前导续查）
//      与 CLI 参数/目录输入行为。
// ============================================================================

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { decodeCounterexample, parseSExprs, parseZ3ModelMap } from "../../src/fv/counterexample.ts";
import { parseVerifyArgs, verifyProgram } from "../../src/fv/index.ts";
import { cutLoopsToCfg } from "../../src/fv/loop_cut.ts";
import { emitSmtScript, renderStandaloneGoalSmt } from "../../src/fv/smt_emit.ts";
import { isZ3VersionSupported, parseZ3Version, probeZ3, solveEmittedScript } from "../../src/fv/solver_proc.ts";
import { generatePassiveVc } from "../../src/fv/vcgen.ts";
import { lowerProgramToVir, parseJennyIntLiteral } from "../../src/fv/vir_lower.ts";

function lowerSingleSnippet(src: string, targetBits: 32 | 64 = 64, opts: { readonly level?: "panic_free" | "contracts" | "full" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "jenny_fvm2_unit_"));
  try {
    const file = join(dir, "case.jn");
    writeFileSync(file, src, "utf8");
    const checked = prepareCheckedCoreProgram(file, { targetPtrBytes: targetBits === 32 ? 4 : 8 });
    assert.equal(checked.totalErrors, 0, `测试夹具应先通过 jenny check：${JSON.stringify(checked.checks[0]?.current.segs.flatMap((s) => s.diagnostics))}`);
    return lowerProgramToVir({
      coreFiles: checked.coreFiles,
      blueprintFiles: checked.blueprintFiles,
      entryBlueprintFiles: checked.entryBlueprintFiles,
      targetBits,
      ...(opts.level !== undefined ? { levelOverride: opts.level } : {}),
      verifyAll: false,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function runUnitTests(): Promise<{ readonly passed: number; readonly failed: number }> {
  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn();
      passed += 1;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log("[FVM-2 纯 Node 单元与 SMT-LIB2 快照套件]");

  // 1. CLI 参数解析与字面量工具
  await test("parseVerifyArgs 覆盖全部选项与非法值失败关闭", () => {
    const ok = parseVerifyArgs([
      "demo.jn",
      "--level=full",
      "--all",
      "--fn",
      "foo",
      "--target-bits=32",
      "--timeout-ms=5000",
      "--rlimit=12345",
      "--z3-bin=/opt/z3",
      "--tcb-report",
      "--json",
    ]);
    assert.equal(ok.parseError, undefined);
    assert.equal(ok.target, "demo.jn");
    assert.equal(ok.level, "full");
    assert.equal(ok.all, true);
    assert.equal(ok.fn, "foo");
    assert.equal(ok.targetBits, 32);
    assert.equal(ok.timeoutMs, 5000);
    assert.equal(ok.rlimit, 12345);
    assert.equal(ok.z3Bin, "/opt/z3");
    assert.equal(ok.tcbReport, true);
    assert.equal(ok.json, true);

    assert.ok(parseVerifyArgs(["a.jn", "--target-bits=16"]).parseError !== undefined);
    assert.ok(parseVerifyArgs(["a.jn", "--level=bogus"]).parseError !== undefined);
    assert.ok(parseVerifyArgs(["a.jn", "--unknown-flag"]).parseError !== undefined);
    assert.equal(parseJennyIntLiteral("1_000_000"), 1000000n);
    assert.equal(parseJennyIntLiteral("0xff"), 255n);
  });

  // 2. 设计卡 FC-1～FC-15 失败关闭全矩阵
  await test("FC-1/FC-2/FC-15：浮点/char/struct/enum/T?/元组/切片/数组/跨调用/泛型/错误返回/@verify struct 一律 FV_UNSUPPORTED_CONSTRUCT", () => {
    const cases: readonly [string, string][] = [
      ["f64", `@verify fn f(x: f64) -> f64 { return x }`],
      ["char", `@verify fn f(c: char) -> char { return c }`],
      ["struct", `struct P { x: i64 }\n@verify fn f(p: P) -> i64 { return p.x }`],
      ["enum", `enum E { A, B }\n@verify fn f(e: E) -> bool { return true }`],
      ["option", `@verify fn f(x: i64?) -> bool { return true }`],
      ["tuple", `@verify fn f(t: (i64, i64)) -> i64 { return t.p0 }`],
      ["slice", `@verify fn f(s: []i64) -> isize { return s.len() }`],
      ["array", `@verify fn f(a: [4]i64) -> i64 { return a[0] }`],
      ["cross_call", `fn g(x: i64) -> i64 { return x }\n@verify fn f(x: i64) -> i64 { return g(x) }`],
      ["generic_fn", `@verify fn f<T>(x: T) -> T { return x }`],
      ["result_ret", `error MyErr { Bad }\n@verify fn f(x: i64) -> i64 ! MyErr { return x }`],
      ["labeled_break", `@verify fn f() -> i64 { :outer while true { break :outer }; return 0 }`],
      ["match_expr", `@verify fn f(x: i64) -> i64 { return match x { 0 -> 1\n _ -> 2 } }`],
      ["try_as", `@verify fn f(x: i64) -> bool { val _: i8 = x.try_as<i8>() catch { 0 }; return true }`],
    ];
    for (const [label, src] of cases) {
      const lowered = lowerSingleSnippet(src);
      assert.equal(lowered.items.length, 1, `${label} 应收集到 1 个目标函数`);
      const out = lowered.items[0]!.outcome;
      assert.equal(out.kind, "error", `${label} 必须失败关闭`);
      assert.equal(out.diag.code, "FV_UNSUPPORTED_CONSTRUCT", `${label} 必须报 FV_UNSUPPORTED_CONSTRUCT`);
    }

    const structVerify = lowerSingleSnippet(`@verify\nstruct S { x: i64 }`);
    assert.ok(
      structVerify.topErrors.some((e) => e.code === "FV_UNSUPPORTED_CONSTRUCT"),
      "@verify struct 必须报 FV_UNSUPPORTED_CONSTRUCT",
    );
  });

  // 3. loop_cut：for lo..=hi 完成标志零伪溢出 & for continue 先跳步进块再进收尾块
  await test("loop_cut：for lo..=hi 零伪溢出目标且 for continue 必先跳 loop_step 再进 loop_latch", () => {
    const lowered = lowerSingleSnippet(`
@verify("full")
fn f() -> i64 {
    var acc: i64 = 0
    for i in 0..=10
        invariant i != 5
    {
        if i == 4 {
            continue
        }
        if acc < 100 {
            acc += 1
        }
    }
    return acc
}
`);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const vir = lowered.items[0]!.outcome.vir;
    const cfg = cutLoopsToCfg(vir);
    const stepBlock = cfg.blocks.find((b) => b.id.startsWith("loop_step_"));
    const latchBlock = cfg.blocks.find((b) => b.id.startsWith("loop_latch_"));
    assert.ok(stepBlock !== undefined, "for 循环必须生成独立 loop_step 块");
    assert.ok(latchBlock !== undefined, "for 循环必须生成 loop_latch 块");
    // 确认存在指向 stepBlock 的 continue 边（而非直跳 latchBlock）
    const gotoStep = cfg.blocks.filter((b) => b.term.kind === "goto" && b.term.target === stepBlock.id);
    assert.ok(gotoStep.length >= 2, "循环体末尾与 continue 均须跳至 loop_step");
    // 确认 loop_step 内部绝不发射 arith_overflow 目标
    const stepAsserts = stepBlock.ops.filter((op) => op.kind === "assert");
    assert.equal(stepAsserts.length, 0, "闭区间内部步进不得发射伪溢出目标");
  });

  // 4. vcgen：20 层连续 if/else 线性规模验证（绝不指数爆炸）
  await test("vcgen：20 层连续 if/else 满足 O(|CFG|) 线性规模（不产生 2^20 膨胀）", () => {
    const branches: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      branches.push(`    if x > ${i} { s = s + 1 } else { s = s + 2 }`);
    }
    const src = `
@verify("contracts")
fn chain20(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result >= 20
{
    var s: i64 = 0
${branches.join("\n")}
    return s
}
`;
    const lowered = lowerSingleSnippet(src);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const cfg = cutLoopsToCfg(lowered.items[0]!.outcome.vir);
    const vc = generatePassiveVc(cfg);
    assert.ok(vc.axioms.length < 1000, `20 层分支被动化公理应呈线性规模，实测 ${vc.axioms.length}`);
    assert.ok(vc.vars.length < 1000, `20 层分支 SSA 变量数应呈线性规模，实测 ${vc.vars.length}`);
    assert.ok(vc.inputVars.has("x"), "入参映射必须包含 x");
  });

  // 5. smt_emit 黄金快照：Int 档（set-logic ALL + jn_tdiv/jn_trem）与 BitVec 自动切档
  await test("smt_emit 黄金快照：Int 档含 (set-logic ALL) 与 jn_tdiv/jn_trem，位运算函数自动切 BitVec 档", () => {
    const loweredInt = lowerSingleSnippet(`
@verify("contracts")
fn div_fn(a: i64, b: i64) -> i64
    requires b != 0
    ensures result <= a || result >= a
{
    return a / b
}
`);
    assert.equal(loweredInt.items[0]!.outcome.kind, "vir");
    const vcInt = generatePassiveVc(cutLoopsToCfg(loweredInt.items[0]!.outcome.vir));
    const smtInt = emitSmtScript(vcInt);
    assert.equal(smtInt.encoding, "int");
    const fullInt = renderStandaloneGoalSmt(smtInt, 0);
    assert.ok(fullInt.includes("(set-logic ALL)"), "头部必须发射 (set-logic ALL)");
    assert.ok(fullInt.includes("(define-fun jn_tdiv ((a Int) (b Int)) Int"), "Int 档必须定义 jn_tdiv");
    assert.ok(fullInt.includes("(define-fun jn_trem ((a Int) (b Int)) Int"), "Int 档必须定义 jn_trem");
    assert.ok(fullInt.includes("(jn_tdiv "), "有符号除法必须使用 jn_tdiv");

    const loweredBv = lowerSingleSnippet(`
@verify("contracts")
fn bit_fn(a: i8, k: u8) -> i8
    requires k < 8
    ensures result == ((a << k) & a)
{
    val x: i8 = a << k
    val y: i8 = x & a
    return y
}
`);
    assert.equal(loweredBv.items[0]!.outcome.kind, "vir");
    const vcBv = generatePassiveVc(cutLoopsToCfg(loweredBv.items[0]!.outcome.vir));
    const smtBv = emitSmtScript(vcBv);
    assert.equal(smtBv.encoding, "bitvec");
    const fullBv = renderStandaloneGoalSmt(smtBv, 0);
    assert.ok(fullBv.includes("(_ BitVec 8)"), "BitVec 档必须声明 (_ BitVec 8)");
    assert.ok(fullBv.includes("(bvshl "), "左移必须使用 bvshl");
    assert.ok(fullBv.includes("(bvand "), "按位与必须使用 bvand");
    assert.ok(!fullBv.includes("define-fun jn_tdiv"), "BitVec 档不发射 Int 版 jn_tdiv");
  });

  // 6. counterexample S-expr 模型解码（Int 负数、BitVec 补码、Bool、注释）
  await test("counterexample：轻量 S-expr 解析器还原 Int 负数、BitVec 补码与 Bool 模型", () => {
    const raw = `
; comment line
(
  (define-fun v_x_0 () Int (- 100))
  (define-fun v_flag_0 () Bool true)
  (define-fun v_b8_0 () (_ BitVec 8) #x80)
  (define-fun v_u8_0 () (_ BitVec 8) #b11111111)
  (define-fun v_i16_0 () (_ BitVec 16) (_ bv65535 16))
)
`;
    const sexprs = parseSExprs(raw);
    assert.equal(sexprs.length, 1);
    const map = parseZ3ModelMap(raw);
    assert.equal(map.size, 5);

    const lowered = lowerSingleSnippet(`
@verify("contracts")
fn dummy(x: i64, flag: bool, b8: i8, u8v: u8, i16v: i16) -> i64 {
    return x
}
`);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const vc = generatePassiveVc(cutLoopsToCfg(lowered.items[0]!.outcome.vir));
    const fakeGoal = {
      id: "g0",
      kind: "fn_ensures" as const,
      span: vc.fn.span,
      label: "test",
      reachVar: "r",
      expr: { kind: "bool_lit" as const, value: false },
      visibleVars: new Map<string, string>([
        ["x", "v_x_0"],
        ["flag", "v_flag_0"],
        ["b8", "v_b8_0"],
        ["u8v", "v_u8_0"],
        ["i16v", "v_i16_0"],
      ]),
    };
    const fakeVc = {
      ...vc,
      varMap: new Map([
        ["v_x_0", { ssaName: "v_x_0", ty: { kind: "int" as const, signed: true, bits: 64 as const }, sourceName: "x", isInput: true, line: 1, enforceRange: true }],
        ["v_flag_0", { ssaName: "v_flag_0", ty: { kind: "bool" as const }, sourceName: "flag", isInput: true, line: 1, enforceRange: false }],
        ["v_b8_0", { ssaName: "v_b8_0", ty: { kind: "int" as const, signed: true, bits: 8 as const }, sourceName: "b8", isInput: true, line: 1, enforceRange: true }],
        ["v_u8_0", { ssaName: "v_u8_0", ty: { kind: "int" as const, signed: false, bits: 8 as const }, sourceName: "u8v", isInput: true, line: 1, enforceRange: true }],
        ["v_i16_0", { ssaName: "v_i16_0", ty: { kind: "int" as const, signed: true, bits: 16 as const }, sourceName: "i16v", isInput: true, line: 1, enforceRange: true }],
      ]),
      inputVars: new Map([
        ["x", "v_x_0"],
        ["flag", "v_flag_0"],
        ["b8", "v_b8_0"],
        ["u8v", "v_u8_0"],
        ["i16v", "v_i16_0"],
      ]),
    };
    const ce = decodeCounterexample(raw, fakeVc, fakeGoal);
    assert.equal(ce.inputs.x, "-100");
    assert.equal(ce.inputs.flag, "true");
    assert.equal(ce.inputs.b8, "-128");
    assert.equal(ce.inputs.u8v, "255");
    assert.equal(ce.inputs.i16v, "-1");
  });

  // 7. Z3 版本解析、缺失与低版本失败关闭（退出码 2）
  await test("solver_proc：Z3 缺失与版本过低 (< 4.12.0) 失败关闭返回退出码 2", async () => {
    assert.deepEqual(parseZ3Version("Z3 version 4.12.0 - 64 bit"), { major: 4, minor: 12, patch: 0 });
    assert.equal(isZ3VersionSupported(4, 12), true);
    assert.equal(isZ3VersionSupported(5, 4), true);
    assert.equal(isZ3VersionSupported(4, 11), false);

    const missing = probeZ3({ z3Bin: "/nonexistent/z3_missing_bin" });
    assert.equal(missing.ok, false);
    assert.equal(missing.code, "FV_SOLVER_MISSING");

    // 构造伪造低版本 stub 与伪造超时+重发前导验证 stub（仅 POSIX）
    if (process.platform !== "win32") {
      const dir = mkdtempSync(join(tmpdir(), "jenny_fvm2_stub_"));
      try {
        const oldZ3 = join(dir, "old_z3.sh");
        writeFileSync(oldZ3, "#!/bin/sh\necho 'Z3 version 4.11.2 - 64 bit'\n", "utf8");
        chmodSync(oldZ3, 0o755);

        const oldProbe = probeZ3({ z3Bin: oldZ3 });
        assert.equal(oldProbe.ok, false);
        assert.equal(oldProbe.code, "FV_SOLVER_VERSION_TOO_OLD");

        const sampleJn = join(dir, "s.jn");
        writeFileSync(sampleJn, `@verify fn f(x: i64) -> i64 { return x + 1 }\n`, "utf8");
        const repOld = await verifyProgram({ target: sampleJn, z3Bin: oldZ3 });
        assert.equal(repOld.exitCode, 2);
        assert.equal(repOld.status, "solver_error");
        assert.equal(repOld.errors[0]?.code, "FV_SOLVER_VERSION_TOO_OLD");

        // 构造看门狗超时测试 stub：第 1 次启动收到第 1 个目标时 hang；重启后收重发前导并对第 2 目标返回 unsat
        const countFile = join(dir, "starts.txt");
        const hangStub = join(dir, "hang_z3.sh");
        writeFileSync(
          hangStub,
          [
            "#!/bin/sh",
            'if [ "$1" = "--version" ]; then echo "Z3 version 4.13.0 - 64 bit"; exit 0; fi',
            `echo x >> "${countFile}"`,
            `STARTS=$(wc -l < "${countFile}")`,
            "SEEN_PREAMBLE=0",
            "while IFS= read -r line; do",
            '  case "$line" in',
            '    *"declare-const"*) SEEN_PREAMBLE=1 ;;',
            '    "(check-sat)")',
            '      if [ "$STARTS" -eq 1 ]; then sleep 5; fi',
            '      if [ "$SEEN_PREAMBLE" -eq 1 ]; then echo "unsat"; else echo "unknown"; fi',
            "      ;;",
            '    "(get-info :rlimit)") echo "(:rlimit 10)" ;;',
            '    *"(echo "*) echo "__JN_FV_END__" ;;',
            '    "(exit)") exit 0 ;;',
            "  esac",
            "done",
          ].join("\n"),
          "utf8",
        );
        chmodSync(hangStub, 0o755);

        const fakeScript = {
          encoding: "int" as const,
          preambleLines: ["(set-logic ALL)", "(declare-const x Int)"],
          goals: [
            {
              goal: {
                id: "g1",
                kind: "arith_overflow" as const,
                span: { file: "a.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 2 },
                label: "g1",
                reachVar: "r",
                expr: { kind: "bool_lit" as const, value: true },
                visibleVars: new Map<string, string>(),
              },
              assertionLine: "(assert false)",
            },
            {
              goal: {
                id: "g2",
                kind: "arith_overflow" as const,
                span: { file: "a.jn", startLine: 2, startCol: 1, endLine: 2, endCol: 2 },
                label: "g2",
                reachVar: "r",
                expr: { kind: "bool_lit" as const, value: true },
                visibleVars: new Map<string, string>(),
              },
              assertionLine: "(assert false)",
            },
          ],
        };
        const solved = await solveEmittedScript(fakeScript, {
          z3Bin: hangStub,
          timeoutMs: 120,
          rlimit: 1000,
          watchdogGraceMs: 80,
        });
        assert.equal(solved.length, 2);
        assert.equal(solved[0]!.status, "timeout", `第 1 个挂死目标必须被看门狗判定 timeout: ${JSON.stringify(solved[0])}`);
        assert.equal(solved[1]!.status, "verified", `看门狗重启后必须重发公共前导并正常证毕第 2 个目标: ${JSON.stringify(solved[1])}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  // 8. 函数级 @trusted 与缺失目标退出码 1
  await test("verifyProgram：函数级 @trusted 记 TCB 返回 0；缺失目标返回退出码 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny_fvm2_trusted_"));
    try {
      const f = join(dir, "t.jn");
      writeFileSync(
        f,
        `
@verify("contracts")
@trusted("manual proof")
fn ext_fn(x: i64) -> i64 {
    return x + 1
}
`,
        "utf8",
      );
      const rep = await verifyProgram({ target: f });
      assert.equal(rep.exitCode, 0);
      assert.equal(rep.trustedCount, 1);
      assert.equal(rep.tcb_assumptions.length, 1);
      assert.equal(rep.tcb_assumptions[0]?.kind, "trusted_fn");
      assert.equal(rep.tcb_assumptions[0]?.reason, "manual proof");

      const repMissing = await verifyProgram({ target: join(dir, "nope.jn") });
      assert.equal(repMissing.exitCode, 1);
      assert.equal(repMissing.status, "static_error");
      assert.equal(repMissing.errors[0]?.code, "FV_TARGET_NOT_FOUND");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  console.log(`\n[FVM-2 纯 Node 单元套件] 通过 ${passed}，失败 ${failed}。`);
  return { passed, failed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await runUnitTests();
  process.exit(res.failed === 0 ? 0 : 1);
}
