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
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { buildProgramTypeIndex } from "../../src/fv/adt.ts";
import { CLOSED_BUILTIN_MODEL_KEYS, CLOSED_BUILTIN_MODEL_SET } from "../../src/fv/builtins_model.ts";
import { decodeCounterexample, parseSExprs, parseZ3ModelMap } from "../../src/fv/counterexample.ts";
import { formatVerificationReportText, parseVerifyArgs, validateNeverReturnOnly, verifyProgram } from "../../src/fv/index.ts";
import { cutLoopsToCfg } from "../../src/fv/loop_cut.ts";
import { emitSmtScript, renderStandaloneGoalSmt } from "../../src/fv/smt_emit.ts";
import { isZ3VersionSupported, parseZ3Version, probeZ3, solveEmittedScript } from "../../src/fv/solver_proc.ts";
import {
  PUB_EXIT_INVARIANT_LABEL_PREFIX,
  checkRc5DivergenceExemption,
  isBlockingVacuityWarning,
  resolveTopVerificationStatus,
} from "../../src/fv/vacuity.ts";
import { generatePassiveVc } from "../../src/fv/vcgen.ts";
import type { VirCfg, VirFn } from "../../src/fv/vir.ts";
import { lowerProgramToVir, parseJennyIntLiteral } from "../../src/fv/vir_lower.ts";
import { BUILTIN_METHODS_RAW } from "../../src/sema/builtins.gen.ts";
import { buildIndex } from "../../src/verify/decl_check/decl_index.ts";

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
      "--deny-vacuous",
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
    assert.equal(ok.denyVacuous, true);
    assert.equal(ok.json, true);

    assert.ok(parseVerifyArgs(["a.jn", "--target-bits=16"]).parseError !== undefined);
    assert.ok(parseVerifyArgs(["a.jn", "--level=bogus"]).parseError !== undefined);
    assert.ok(parseVerifyArgs(["a.jn", "--deny-vacuous=1"]).parseError !== undefined);
    assert.ok(parseVerifyArgs(["a.jn", "--unknown-flag"]).parseError !== undefined);
    assert.equal(parseJennyIntLiteral("1_000_000"), 1000000n);
    assert.equal(parseJennyIntLiteral("0xff"), 255n);
  });

  // 2. 设计卡 FC-1～FC-15 失败关闭全矩阵（保留 FVM-3a 仍未支持构造；切片/数组/泛型函数已在 FVM-3b 放开）
  await test("FC-1/FC-2/FC-4/FC-6/FC-7：浮点/错误返回/带标签跳转/try_as/pub或pkg字段@verify struct/含域字段struct/自定义Eq/?? diverge 一律 FV_UNSUPPORTED_CONSTRUCT", () => {
    const cases: readonly [string, string][] = [
      ["f64", `@verify fn f(x: f64) -> f64 { return x }`],
      ["result_ret", `error MyErr { Bad }\n@verify fn f(x: i64) -> i64 ! MyErr { return x }`],
      ["labeled_break", `@verify fn f() -> i64 { :outer while true { break :outer }; return 0 }`],
      ["try_as", `@verify fn f(x: i64) -> bool { val _: i8 = x.try_as<i8>() catch { 0 }; return true }`],
      ["struct_with_heap", `struct H { p: heap i64 }\n@verify fn f(h: H) -> i64 { return 0 }`],
      ["struct_with_vec", `struct V { xs: Vec<i64> }\n@verify fn f(v: V) -> i64 { return 0 }`],
      ["custom_eq", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return self.x == other.x } }\n@verify fn f(a: CE, b: CE) -> bool { return a == b }`],
      ["nested_custom_eq_struct", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return true } }\nstruct Out { i: CE }\n@verify fn f(a: Out, b: Out) -> bool { return a == b }`],
      ["nested_custom_eq_tuple", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return true } }\n@verify fn f(a: (CE, i64), b: (CE, i64)) -> bool { return a != b }`],
      ["nested_custom_eq_opt", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return true } }\n@verify fn f(a: CE?, b: CE?) -> bool { return a == b }`],
      ["nested_custom_eq_enum", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return true } }\nenum E { A(CE)\n B(i64) }\n@verify fn f(a: E, b: E) -> bool { return a == b }`],
      ["nested_custom_eq_generic", `struct CE { x: i64 }\nimpl Eq for CE { fn eq(self, other: CE) -> bool { return true } }\nstruct Box<T> { v: T }\n@verify fn f(a: Box<CE>, b: Box<CE>) -> bool { return a == b }`],
      ["nested_op_eq_struct", `struct OpCE { x: i64 }\nimpl OpCE { @operator("==") fn eq_op(self, other: OpCE) -> bool { return true } }\nstruct Out { i: OpCE }\n@verify fn f(a: Out, b: Out) -> bool { return a == b }`],
      ["nested_default_woven_eq_struct", `trait AE { @operator("==") fn eq(self, other: Self) -> bool { return true } }\nstruct B { x: i64 }\nimpl AE for B {}\nstruct HB { b: B }\n@verify fn f(a: HB, b: HB) -> bool { return a == b }`],
      ["nested_default_woven_eq_tuple", `trait AE { @operator("==") fn eq(self, other: Self) -> bool { return true } }\nstruct B { x: i64 }\nimpl AE for B {}\n@verify fn f(a: (B, i64), b: (B, i64)) -> bool { return a == b }`],
      ["nested_default_woven_eq_opt", `trait AE { @operator("==") fn eq(self, other: Self) -> bool { return true } }\nstruct B { x: i64 }\nimpl AE for B {}\n@verify fn f(a: B?, b: B?) -> bool { return a == b }`],
      ["nested_default_woven_eq_shadowed_r1", `trait AE { @operator("==") fn eq(self, other: Self) -> bool { return true } }\nstruct C { v: i64 }\nimpl AE for C {}\nimpl C { fn eq(self, other: C) -> bool { return false } }\n@verify fn f(a: (C, i64), b: (C, i64)) -> bool { return a == b }`],
      ["null_coalesce_return", `@verify fn f(o: i64?) -> i64 { val x: i64 = o ?? return 0; return x }`],
      ["pub_field_inv_struct", `struct Bad { pub x: i64\n invariant self.x >= 0 }\n@verify fn f(b: Bad) -> i64 { return b.x }`],
      ["pkg_field_inv_struct", `struct BadPkg { pkg x: i64\n invariant self.x >= 0 }\n@verify fn f(b: BadPkg) -> i64 { return b.x }`],
    ];
    for (const [label, src] of cases) {
      const lowered = lowerSingleSnippet(src);
      assert.equal(lowered.items.length, 1, `${label} 应收集到 1 个目标函数`);
      const out = lowered.items[0]!.outcome;
      assert.equal(out.kind, "error", `${label} 必须失败关闭`);
      assert.equal(out.diag.code, "FV_UNSUPPORTED_CONSTRUCT", `${label} 必须报 FV_UNSUPPORTED_CONSTRUCT`);
    }

    const pubStructVerify = lowerSingleSnippet(`@verify\nstruct S { pub x: i64 }`);
    assert.ok(
      pubStructVerify.topErrors.some((e) => e.code === "FV_UNSUPPORTED_CONSTRUCT"),
      "含 pub 字段的 @verify struct 必须报 FV_UNSUPPORTED_CONSTRUCT（x16）",
    );
    const pkgStructVerify = lowerSingleSnippet(`@verify\nstruct S2 { pkg x: i64 }`);
    assert.ok(
      pkgStructVerify.topErrors.some((e) => e.code === "FV_UNSUPPORTED_CONSTRUCT"),
      "含 pkg 字段的 @verify struct 必须报 FV_UNSUPPORTED_CONSTRUCT（x16）",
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

  // 9. FVM-3a：ADT declare-datatype 黄金快照（Int 与 BitVec 双档一致，绝不混用）
  await test("FVM-3a smt_emit：struct/enum/T?/元组 declare-datatype 黄金快照（Int 与 BitVec 双档）", () => {
    const srcInt = `
struct Inner { a: i16\n c: char }
enum Kind { Empty\n Val(i32)\n Boxed { inner: Inner } }
@verify("contracts")
fn inspect_int(k: Kind, opt: (i8, char)?) -> i64 {
    val base: i64 = match k {
        Kind.Empty -> 0
        Kind.Val(v) -> v.as<i64>()
        Kind.Boxed { inner } -> inner.a.as<i64>()
    }
    if opt is some((n, ch)) {
        return base + n.as<i64>() + ch.as<u32>().as<i64>()
    }
    return base
}
`;
    const loweredInt = lowerSingleSnippet(srcInt);
    assert.equal(loweredInt.items.length, 1);
    assert.equal(loweredInt.items[0]!.outcome.kind, "vir");
    const vcInt = generatePassiveVc(cutLoopsToCfg(loweredInt.items[0]!.outcome.vir));
    const smtInt = emitSmtScript(vcInt);
    assert.equal(smtInt.encoding, "int");
    const preInt = smtInt.preambleLines.join("\n");
    assert.ok(preInt.includes("(declare-datatype "), "Int 档必须发射 declare-datatype");
    assert.ok(preInt.includes("55295") && preInt.includes("57344") && preInt.includes("1114111"), "Int 档必须注入 char Unicode 标量值域约束");
    assert.ok(preInt.includes("(- 128)") && preInt.includes("127"), "Int 档必须注入嵌套 i8 字段范围约束");

    const srcBv = `
struct PairBv { x: u8\n ch: char }
@verify("contracts")
fn inspect_bv(p: PairBv, m: u8) -> u8
    ensures result <= 255
{
    return (p.x & m)
}
`;
    const loweredBv = lowerSingleSnippet(srcBv);
    assert.equal(loweredBv.items.length, 1);
    assert.equal(loweredBv.items[0]!.outcome.kind, "vir");
    const vcBv = generatePassiveVc(cutLoopsToCfg(loweredBv.items[0]!.outcome.vir));
    const smtBv = emitSmtScript(vcBv);
    assert.equal(smtBv.encoding, "bitvec");
    const preBv = smtBv.preambleLines.join("\n");
    assert.ok(preBv.includes("(declare-datatype "), "BitVec 档必须发射 declare-datatype");
    assert.ok(preBv.includes("(_ BitVec 8)"), "BitVec 档 struct u8 字段必须用 (_ BitVec 8)");
    assert.ok(preBv.includes("(_ BitVec 32)"), "BitVec 档 struct char 字段必须用 (_ BitVec 32)");
    assert.ok(preBv.includes("(_ bv55295 32)") && preBv.includes("(_ bv57344 32)") && preBv.includes("(_ bv1114111 32)"), "BitVec 档必须注入 32 位 char Unicode 标量值域");
    assert.ok(!preBv.includes(" Int)"), "BitVec 档 ADT 字段绝不得混用 Int");
  });

  // 10. FVM-3a：SCC 互递归检测与有界内联深度上限（深度 4 通过、深度 5 失败关闭、标 @verify 破链）
  await test("FVM-3a call_graph：Tarjan SCC 拦截互递归、有界内联深度 4 通过 / 深度 5 失败关闭 / @verify 破链", () => {
    const mutual = lowerSingleSnippet(`
@verify("contracts")
fn even(n: i64) -> bool
    requires n >= 0
{
    if n == 0 { return true }
    return odd(n - 1)
}
@verify("contracts")
fn odd(n: i64) -> bool
    requires n >= 0
{
    if n == 0 { return false }
    return even(n - 1)
}
`);
    assert.equal(mutual.items.length, 2);
    for (const item of mutual.items) {
      assert.equal(item.outcome.kind, "error", "互递归 SCC 函数必须失败关闭");
      assert.equal(item.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
    }

    const depth4 = lowerSingleSnippet(`
fn h4(x: i64) -> i64 { return x + 1 }
fn h3(x: i64) -> i64 { return h4(x) }
fn h2(x: i64) -> i64 { return h3(x) }
fn h1(x: i64) -> i64 { return h2(x) }
@verify("contracts")
fn top(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result == x + 1
{
    return h1(x)
}
`);
    assert.equal(depth4.items.length, 1);
    assert.equal(depth4.items[0]!.outcome.kind, "vir", "深度 4 私有无契约助手必须允许有界内联");

    const depth5 = lowerSingleSnippet(`
fn h5(x: i64) -> i64 { return x + 1 }
fn h4(x: i64) -> i64 { return h5(x) }
fn h3(x: i64) -> i64 { return h4(x) }
fn h2(x: i64) -> i64 { return h3(x) }
fn h1(x: i64) -> i64 { return h2(x) }
@verify("contracts")
fn top(x: i64) -> i64
    requires x >= 0 && x <= 100
{
    return h1(x)
}
`);
    assert.equal(depth5.items.length, 1);
    assert.equal(depth5.items[0]!.outcome.kind, "error", "深度 5 私有无契约助手必须超限失败关闭");
    assert.equal(depth5.items[0]!.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");

    const depth5BrokenByVerify = lowerSingleSnippet(`
fn h5(x: i64) -> i64 { return x + 1 }
fn h4(x: i64) -> i64 { return h5(x) }
@verify("contracts")
fn h3(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result == x + 1
{
    return h4(x)
}
fn h2(x: i64) -> i64 { return h3(x) }
fn h1(x: i64) -> i64 { return h2(x) }
@verify("contracts")
fn top(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result == x + 1
{
    return h1(x)
}
`);
    assert.equal(depth5BrokenByVerify.items.length, 2);
    for (const it of depth5BrokenByVerify.items) {
      assert.equal(it.outcome.kind, "vir", "中间助手标 @verify 后应排除内联走摘要，深度 5 链正常通过");
    }
  });

  // 11. FVM-3a：--tcb-report 文本与 --json VerificationReport.tcb 兼容结构
  await test("FVM-3a tcb：--tcb-report 审计表文本与 VerificationReport.tcb 向后兼容 Schema", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jenny_fvm3a_tcb_"));
    try {
      const f = join(dir, "tcb.jn");
      writeFileSync(
        f,
        `
@trusted("external C oracle")
fn ext_fn(x: i64) -> i64
    ensures result >= 0
{
    return x
}
fn priv_add(x: i64) -> i64 {
    return x + 1
}
@verify("full")
fn caller(x: i64) -> i64
    requires x >= 0 && x <= 100
    ensures result >= 1
{
    val a: i64 = ext_fn(x)
    if a <= 100 {
        return priv_add(a)
    }
    return 1
}
`,
        "utf8",
      );
      const rep = await verifyProgram({ target: f, tcbReport: true });
      assert.ok(rep.tcb !== undefined, "VerificationReport 必须包含 tcb 汇总字段");
      assert.ok(rep.tcb.unverifiedEnsuresCount >= 1, "调用 @trusted 被调方必须记 unverified_ensures");
      assert.ok(rep.tcb.assumesTerminationCount >= 1, "full 档调用 @trusted 被调方必须记 assumes_termination");
      assert.ok(rep.tcb.inlinedHelpers.length >= 1, "私有助手内联必须写入 tcb.inlinedHelpers");
      assert.equal(rep.tcb.entries.length, rep.tcb_assumptions.length, "tcb.entries 与 tcb_assumptions 同源");
      const textShort = formatVerificationReportText(rep, false);
      assert.ok(textShort.includes("TCB 假设"), "默认文本报告须包含 TCB 汇总提示行");
      const textFull = formatVerificationReportText(rep, true);
      assert.ok(textFull.includes("TCB 可信基审计表"), "--tcb-report 文本须输出审计表明细");
      assert.ok(textFull.includes("unverified_ensures"), "--tcb-report 文本须列出 unverified_ensures 条目");
      assert.ok(textFull.includes("assumes_termination"), "--tcb-report 文本须列出 assumes_termination 条目");
      assert.ok(textFull.includes("有界内联展开记录"), "--tcb-report 文本须列出有界内联明细");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // 12. FVM-3a：counterexample 解码 char / T? / 元组 / struct / enum 聚合体反例
  await test("FVM-3a counterexample：解码 char、T?、元组、struct 与 enum 反例模型", () => {
    const lowered = lowerSingleSnippet(`
struct Pt { x: i64\n y: i64 }
enum Msg { Idle\n Go(i64) }
@verify("contracts")
fn probe(p: Pt, m: Msg, o: i64?, t: (i64, char), ch: char) -> i64 {
    return p.x + t.p0
}
`);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const vc = generatePassiveVc(cutLoopsToCfg(lowered.items[0]!.outcome.vir));
    const ptDef = vc.fn.adtDefs.find((d) => d.kind === "struct" && d.displayName === "Pt")!;
    const msgDef = vc.fn.adtDefs.find((d) => d.kind === "enum" && d.displayName === "Msg")!;
    const optDef = vc.fn.adtDefs.find((d) => d.kind === "option")!;
    const tupDef = vc.fn.adtDefs.find((d) => d.kind === "tuple")!;
    assert.ok(ptDef && msgDef && optDef && tupDef, "应生成全部 4 类 ADT 定义");
    const ptCtor = ptDef.ctors[0]!.ctorName;
    const msgGoCtor = msgDef.ctors.find((c) => c.variantName === "Go")!.ctorName;
    const someCtor = optDef.ctors.find((c) => c.variantName === "some")!.ctorName;
    const tupCtor = tupDef.ctors[0]!.ctorName;

    const pSsa = vc.inputVars.get("p")!;
    const mSsa = vc.inputVars.get("m")!;
    const oSsa = vc.inputVars.get("o")!;
    const tSsa = vc.inputVars.get("t")!;
    const chSsa = vc.inputVars.get("ch")!;
    const raw = `(
      (define-fun ${pSsa} () ${ptDef.id} (${ptCtor} (- 5) 42))
      (define-fun ${mSsa} () ${msgDef.id} (${msgGoCtor} 9))
      (define-fun ${oSsa} () ${optDef.id} (${someCtor} 7))
      (define-fun ${tSsa} () ${tupDef.id} (${tupCtor} 3 65))
      (define-fun ${chSsa} () Int 128512)
    )`;
    const fakeGoal = {
      id: "g0",
      kind: "fn_ensures" as const,
      span: vc.fn.span,
      label: "test",
      reachVar: "r",
      expr: { kind: "bool_lit" as const, value: false },
      visibleVars: new Map<string, string>([["p", pSsa], ["ch", chSsa]]),
    };
    const ce = decodeCounterexample(raw, vc, fakeGoal);
    assert.equal(ce.inputs.p, "Pt { x: -5, y: 42 }");
    assert.equal(ce.inputs.m, "Msg.Go(9)");
    assert.equal(ce.inputs.o, "some(7)");
    assert.equal(ce.inputs.t, "(3, 'A')");
    assert.equal(ce.inputs.ch, "'\\u{1F600}'");
  });

  // 13. FVM-3a Q1：sema/user_eq 双视图对拍（检查器 inherentCover vs fv 保守视图）与被导入模块 .jni U1 继承锁（补充 B）
  await test("FVM-3a Q1 sema/user_eq：检查器与 fv 双视图分流（D477）及被导入模块 .jni 写 @operator(\"==\")/.jn 省略（U1）", () => {
    // 1. 双视图分流：trait 默认体 @operator("==") + 固有同名无 @operator eq 遮蔽
    const dir1 = mkdtempSync(join(tmpdir(), "jenny_fvm3a_usereq_dual_"));
    try {
      const f = join(dir1, "dual.jn");
      writeFileSync(
        f,
        `
trait AlwaysEq {
    @operator("==")
    fn eq(self, other: Self) -> bool {
        return true
    }
}
struct B { x: i64 }
impl AlwaysEq for B {}
struct C { v: i64 }
impl AlwaysEq for C {}
impl C {
    fn eq(self, other: C) -> bool {
        return false
    }
}
struct G<T> { v: T }
impl<T> AlwaysEq for G<T> {}
struct W<T> { v: T }
impl Eq for W<i64> {
    fn eq(self, other: W<i64>) -> bool { return true }
}
`,
        "utf8",
      );
      const checked = prepareCheckedCoreProgram(f);
      assert.equal(checked.totalErrors, 0);
      const checkerIdx = buildIndex(checked.coreFiles);
      const fvTypeIdx = buildProgramTypeIndex(checked.coreFiles, checked.blueprintFiles);
      // R2p + P4（D477 = A）：检查器与 fv 共用唯一只读表 providerTable；B、G、W 与固有覆盖带 @operator("==") trait 的 C 全部进入 explicitEq 与 autoDeriveBlocked("Eq")
      assert.equal(checkerIdx.explicitEq.has("B"), true, "检查器视图须含 trait 默认体织入 B");
      assert.equal(checkerIdx.explicitEq.has("G"), true, "检查器视图须含泛型 trait 默认体织入 G");
      assert.equal(checkerIdx.explicitEq.has("W"), true, "检查器视图须含按实例 impl Eq W");
      assert.equal(checkerIdx.explicitEq.has("C"), true, "P4（D477 = A）：固有 eq 覆盖带 @operator(\"==\") trait 的 C 须进入检查器 explicitEq");
      const fvEqHeads = [...fvTypeIdx.providerTable.autoDeriveBlocked.entries()]
        .filter(([, flags]) => flags.eq)
        .map(([head]) => head);
      assert.equal(fvEqHeads.some((h) => h === "B" || h.endsWith(":B")), true, "fv 统一表须含 B");
      assert.equal(fvEqHeads.some((h) => h === "G" || h.endsWith(":G")), true, "fv 统一表须含 G");
      assert.equal(fvEqHeads.some((h) => h === "W" || h.endsWith(":W")), true, "fv 统一表须含 W");
      assert.equal(fvEqHeads.some((h) => h === "C" || h.endsWith(":C")), true, "fv 统一表须含固有覆盖 C（P4 / D477）");
    } finally {
      rmSync(dir1, { recursive: true, force: true });
    }

    // 2. 补充 B 锁：被导入模块 .jni 固有 impl 写 @operator("==")、.jn 省略（U1）
    const dir2 = mkdtempSync(join(tmpdir(), "jenny_fvm3a_u1_imp_"));
    try {
      const writeRel = (rel: string, content: string): void => {
        const p = join(dir2, rel);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, content, "utf8");
      };
      writeRel("Tapestry.toml", '[package]\nname = "u1pkg"\nversion = "0.1.0"\n');
      writeRel(
        "src/dep.jni",
        [
          "```jenny_decl",
          "module dep",
          "",
          "pub struct U1Type {",
          "    pub x: i64",
          "}",
          "impl U1Type {",
          '    @operator("==")',
          "    pub fn eq(self, other: U1Type) -> bool",
          "}",
          "```",
        ].join("\n"),
      );
      writeRel(
        "src/dep.jn",
        [
          "module dep",
          "",
          "impl U1Type {",
          "    pub fn eq(self, other: U1Type) -> bool {",
          "        return true",
          "    }",
          "}",
        ].join("\n"),
      );
      writeRel(
        "src/main.jn",
        [
          "import u1pkg.dep.{U1Type}",
          "",
          '@verify("contracts")',
          "fn check_u1(a: (U1Type, i64), b: (U1Type, i64)) -> bool {",
          "    return a == b",
          "}",
        ].join("\n"),
      );
      const checked = prepareCheckedCoreProgram(join(dir2, "src/main.jn"));
      assert.equal(checked.totalErrors, 0, `U1 跨模块夹具应先过 check: ${JSON.stringify(checked.checks.flatMap((c) => c.current.segs.flatMap((s) => s.diagnostics)))}`);
      const fvTypeIdx = buildProgramTypeIndex(checked.coreFiles, checked.blueprintFiles);
      const fvEqHeads2 = [...fvTypeIdx.providerTable.autoDeriveBlocked.entries()]
        .filter(([, flags]) => flags.eq)
        .map(([head]) => head);
      const hasU1 = fvEqHeads2.some((h) => h.endsWith("U1Type"));
      assert.equal(hasU1, true, `被导入模块 .jni 写 @operator("==")/.jn 省略（U1）的 U1Type 必须进入 fv 统一表 autoDeriveBlocked(Eq)，实测: ${fvEqHeads2.join(", ")}`);
      const lowered = lowerProgramToVir({
        coreFiles: checked.coreFiles,
        blueprintFiles: checked.blueprintFiles,
        entryBlueprintFiles: checked.entryBlueprintFiles,
        targetBits: 64,
        verifyAll: false,
      });
      assert.equal(lowered.items.length, 1);
      assert.equal(lowered.items[0]!.outcome.kind, "error");
      assert.equal(lowered.items[0]!.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  // 14. FVM-3b：ViewSlice / Array Int Elem_T / slice_bad_length vs slice_index_bounds 黄金快照
  await test("FVM-3b smt_emit：ViewSlice ADT、(Array Int Elem_T) 与 slice_bad_length / slice_index_bounds 双目标快照", () => {
    const lowered = lowerSingleSnippet(`
@verify("full")
pub fn split_at_snap<T>(s: []T, mid: isize) -> ([]T, []T)
    requires 0 <= mid && mid <= s.len()
    ensures result.p0.len() == mid && result.p1.len() == s.len() - mid
{
    val head: []T = s.slice(0, mid)
    val tail: []T = s.slice(mid, s.len() - mid)
    return (head, tail)
}
`);
    if (lowered.items[0]!.outcome.kind !== "vir") {
      assert.fail(`split_at_snap 应成功降级: ${JSON.stringify(lowered.items[0]?.outcome)}`);
    }
    const vc = generatePassiveVc(cutLoopsToCfg(lowered.items[0]!.outcome.vir));
    const smt = emitSmtScript(vc);
    assert.equal(smt.encoding, "int");
    const text = renderStandaloneGoalSmt(smt, 0);
    assert.ok(text.includes("(declare-sort Elem_T 0)"), "泛型切片必须发射 (declare-sort Elem_T 0)");
    assert.ok(text.includes("(declare-datatype ViewSlice "), "切片描述符必须发射 ViewSlice ADT");
    assert.ok(text.includes("(Array Int Elem_T)"), "根存储必须声明 (Array Int Elem_T)");
    assert.ok(vc.goals.some((g) => g.kind === "slice_bad_length"), "s.slice 必须发射独立 slice_bad_length 目标");
    assert.ok(vc.goals.some((g) => g.kind === "slice_index_bounds"), "s.slice 必须发射独立 slice_index_bounds 目标");
  });

  // 15. FVM-3b：loop_cut F1 单元锁（d0 采样位于 condStmts 之前，decreases_nonneg 位于 loop_body 内）
  await test("FVM-3b loop_cut F1：d0 采样位于 condStmts 之前且 decreases_nonneg 仅在 loop_body 发射", () => {
    const lowered = lowerSingleSnippet(`
@verify("full")
fn bump(mut x: i64) -> bool
    requires x < 100
    ensures x == old(x) + 1 && result == true
{
    x = x + 1
    return true
}

@verify("full")
pub fn spin_check() {
    var x: i64 = 5
    while bump(mut x)
        invariant 0 <= x && x <= 10
        decreases x
    {
        x = x - 1
    }
}
`);
    const spin = lowered.items.find((it) => it.name === "spin_check");
    assert.ok(spin !== undefined && spin.outcome.kind === "vir");
    const cfg = cutLoopsToCfg(spin.outcome.vir);
    const entryBlock = cfg.blocks.find((b) => b.id === cfg.entry);
    assert.ok(entryBlock !== undefined);
    const d0Idx = entryBlock.ops.findIndex((op) => op.kind === "assign" && op.target.startsWith("$lc_d0_"));
    const havocIdx = entryBlock.ops.findIndex((op) => op.kind === "havoc" && op.target === "x");
    const condPreIdx = entryBlock.ops.findIndex((op) => op.kind === "assign" && op.target.startsWith("$pre_"));
    assert.ok(havocIdx >= 0 && d0Idx > havocIdx, `d0 采样须在 loop Havoc 之后（havoc=${havocIdx}, d0=${d0Idx}）`);
    assert.ok(condPreIdx > d0Idx, `F1：d0 采样须早于 condStmts（d0=${d0Idx}, condPre=${condPreIdx}）`);
    const bodyBlock = cfg.blocks.find((b) => b.id.startsWith("loop_body_"));
    assert.ok(bodyBlock !== undefined);
    assert.ok(
      bodyBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "decreases_nonneg"),
      "decreases_nonneg 必须在 loop_body 入口检查",
    );
  });

  // 16. FVM-3b：FC 失败关闭矩阵（跨根合并、嵌套视图、切片相等、非根数组、元素带不变式、TypeFn 非 @trusted、未入表内建）
  await test("FVM-3b FC-1/2/8/9/10/12/14：跨根合并/嵌套视图/切片相等/非根数组/元素不变式/TypeFn/未入表内建一律失败关闭", () => {
    const cases: readonly [string, string][] = [
      ["cross_root_if", `@verify fn f(a: []i64, b: []i64, c: bool) -> isize { val v: []i64 = if c { a } else { b }; return v.len() }`],
      ["cross_root_rebind", `@verify fn f(a: mut []i64, b: mut []i64, c: bool) -> isize { var r: mut []i64 = a; if c { r = b }; return r.len() }`],
      ["nested_view_slice", `@verify fn f(s: [][]i64) -> isize { return s.len() }`],
      ["slice_eq", `@verify fn f(a: []i64, b: []i64) -> bool { return a == b }`],
      ["array_eq", `@verify fn f(a: [2]i64, b: [2]i64) -> bool { return a == b }`],
      ["opaque_tuple_eq", `@verify fn f<T: Eq>(a: (T, i64), b: (T, i64)) -> bool { return a == b }`],
      ["unmodeled_builtin_reverse_bits", `@verify fn f(x: u64) -> u64 { return x.reverse_bits() }`],
      ["unmodeled_builtin_swap_bytes", `@verify fn f(x: u64) -> u64 { return x.swap_bytes() }`],
      ["unmodeled_builtin_encode_utf8", `@verify fn f(c: char, dst: mut []u8) -> isize { return c.encode_utf8(dst) }`],
      ["typefn_outside_trusted", `@verify fn f(s: mut []i64, cb: fn(mut []i64) -> void) { cb(s) }`],
      ["trusted_assign_call_defect_b", `fn g(mut y: i64) -> i64 { y = 1; return 1 }\n@verify fn f() -> i64 { var x: i64 = 0; var z: i64 = 0; @trusted("ext") z = g(mut x); return x }`],
      ["invariant_elem_slice", `struct Pos { v: i64\n invariant self.v >= 0 }\n@verify pub fn f(s: []Pos) -> isize { return s.len() }`],
      ["invariant_elem_mut_slice", `struct Pos { v: i64\n invariant self.v >= 0 }\n@verify pub fn f(s: mut []Pos) -> isize { return s.len() }`],
      ["invariant_elem_array", `struct Pos { v: i64\n invariant self.v >= 0 }\n@verify pub fn f(a: [2]Pos) -> isize { return a.len() }`],
      ["array_in_struct", `struct Wrap { arr: [2]i64 }\n@verify fn f(w: Wrap) -> i64 { return 0 }`],
      ["array_in_tuple", `@verify fn f(t: ([2]i64, i64)) -> i64 { return t.p1 }`],
      ["array_nested", `@verify fn f(a: [2][3]i64) -> isize { return a.len() }`],
      ["array_return", `@verify fn f() -> [2]i64 { return [1, 2] }`],
      ["dyn_trait_method", `trait K { fn k(self) -> i64 }\n@verify fn f(d: dyn K) -> i64 { return d.k() }`],
      ["user_trait_method_on_T", `trait K { fn k(self) -> i64 }\n@verify fn f<T: K>(x: T) -> i64 { return x.k() }`],
      ["nested_index_field_assign", `struct Pair { a: i64\n b: i64 }\n@verify fn f(s: mut []Pair) requires s.len() > 0 { s[0].a = 1 }`],
      ["non_root_array_lit_index", `@verify fn f() -> i64 { return [1, 2][0] }`],
    ];
    for (const [label, src] of cases) {
      const lowered = lowerSingleSnippet(src);
      assert.equal(lowered.items.length, 1, `${label} 应收集 1 个目标`);
      const out = lowered.items[0]!.outcome;
      assert.equal(out.kind, "error", `${label} 必须失败关闭`);
      assert.equal(out.diag.code, "FV_UNSUPPORTED_CONSTRUCT", `${label} 必须报 FV_UNSUPPORTED_CONSTRUCT`);
    }
  });

  // 17. FVM-3b：call_graph @verify struct S 覆盖默认模式 mut []S（补充 FC）
  await test("FVM-3b call_graph：@verify struct S 必须捕获默认模式 mut []S 形参函数并失败关闭", () => {
    const lowered = lowerSingleSnippet(`
@verify("contracts")
pub struct Pos {
    v: i64
    invariant self.v >= 0
}
pub fn touch_slice(s: mut []Pos) {
    val _n: isize = s.len()
}
`);
    const hit = lowered.items.find((it) => it.name === "touch_slice");
    assert.ok(hit !== undefined, "@verify struct Pos 的覆盖计划必须纳入默认模式 mut []Pos 的 pub fn touch_slice");
    assert.equal(hit.outcome.kind, "error");
    assert.equal(hit.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
  });

  // 18. FVM-3b：封闭 R17/P-42 建模表反向校对 sema/builtins.gen.ts（373 键 + 无 saturating_neg）
  await test("FVM-3b builtins_model：373 键 100% 存在于去重后 BUILTIN_METHODS_RAW 且无误拼 saturating_neg", () => {
    const rawKeySet = new Set<string>(BUILTIN_METHODS_RAW.map((m) => `${m.host}.${m.name}`));
    assert.equal(CLOSED_BUILTIN_MODEL_KEYS.length, 373, `封闭建模表键数须为 373，实测 ${CLOSED_BUILTIN_MODEL_KEYS.length}`);
    assert.equal(CLOSED_BUILTIN_MODEL_SET.size, CLOSED_BUILTIN_MODEL_KEYS.length, "封闭建模表不得包含重复键");
    for (const k of CLOSED_BUILTIN_MODEL_KEYS) {
      assert.ok(rawKeySet.has(k), `封闭建模表键 \`${k}\` 不存在于 sema/builtins.gen.ts#BUILTIN_METHODS_RAW`);
    }
    for (const host of ["i8", "i16", "i32", "i64", "isize", "u8", "u16", "u32", "u64", "usize"]) {
      assert.equal(
        CLOSED_BUILTIN_MODEL_SET.has(`${host}.saturating_neg`),
        false,
        `规范 R17 不存在 ${host}.saturating_neg，禁止误入表`,
      );
    }
  });

  // 19. FVM-3b：counterexample 解码 ViewSlice、Ordering、Elem_T 与 s.len()
  await test("FVM-3b counterexample：解码 ViewSlice、Ordering、Elem_T 与切片 s.len()", () => {
    const lowered = lowerSingleSnippet(`
@verify("contracts")
fn probe_view<T: Ord>(s: []T, x: T) -> bool
    requires s.len() > 0
{
    val o: Ordering = s[0].cmp(x)
    return o == Ordering.Equal
}
`);
    if (lowered.items[0]!.outcome.kind !== "vir") {
      assert.fail(`probe_view 应成功降级: ${JSON.stringify(lowered.items[0]?.outcome)}`);
    }
    const vc = generatePassiveVc(cutLoopsToCfg(lowered.items[0]!.outcome.vir));
    const viewDef = vc.fn.adtDefs.find((d) => d.id === "ViewSlice")!;
    const ordDef = vc.fn.adtDefs.find((d) => d.displayName === "Ordering")!;
    assert.ok(viewDef && ordDef, "应生成 ViewSlice 与 Ordering ADT");
    const lenSsa = vc.inputVars.get("s.len()")!;
    const xSsa = vc.inputVars.get("x")!;
    const sVar = vc.vars.find((v) => v.sourceName === "s")!;
    const oVar = vc.vars.find((v) => v.sourceName === "o")!;
    const lessCtor = ordDef.ctors.find((c) => c.variantName === "Less")!.ctorName;
    const raw = `(
      (define-fun ${lenSsa} () Int 5)
      (define-fun ${xSsa} () Elem_T Elem_T!val!0)
      (define-fun ${sVar.ssaName} () ViewSlice (${viewDef.ctors[0]!.ctorName} 1 3))
      (define-fun ${oVar.ssaName} () ${ordDef.id} ${lessCtor})
    )`;
    const fakeGoal = {
      id: "g0",
      kind: "fn_ensures" as const,
      span: vc.fn.span,
      label: "test",
      reachVar: "r",
      expr: { kind: "bool_lit" as const, value: false },
      visibleVars: new Map<string, string>([
        ["s", sVar.ssaName],
        ["o", oVar.ssaName],
        ["x", xSsa],
      ]),
    };
    const ce = decodeCounterexample(raw, vc, fakeGoal);
    assert.equal(ce.inputs["s.len()"], "5");
    assert.equal(ce.inputs.x, "Elem_T!val!0");
    assert.equal(ce.stateAtGoal.s, "slice(off=1, len=3)");
    assert.equal(ce.stateAtGoal.o, "Ordering.Less");
    assert.equal(ce.stateAtGoal.x, "Elem_T!val!0");
  });

  // 20. FVM-4：spec_wf 短路守卫（&& / || / if / ?? / match）与三档发射快照
  await test("FVM-4 spec_wf：短路守卫前件不泄漏至顶层且三档（含 panic_free）均发射 spec_wf", () => {
    const lowered = lowerSingleSnippet(`
@verify("panic_free")
pub fn wf_guard(s: []i64, i: isize, a: i64, b: i64, opt: i64?) -> i64
    requires i >= 0 && i < s.len() && s[i] > 0
    requires b == 0 || a / b >= 0
    requires (if b != 0 { a / b } else { 0 }) >= 0
    requires (opt ?? (if b != 0 { a / b } else { 0 })) >= 0
    ensures a / 0 == a / 0
{
    return 0
}
`);
    const fn = lowered.items[0]!;
    assert.equal(fn.outcome.kind, "vir");
    const vc = generatePassiveVc(cutLoopsToCfg(fn.outcome.vir));
    const wfGoals = vc.goals.filter((g) => g.kind === "spec_wf");
    assert.ok(wfGoals.length >= 4, `panic_free 档下 requires 与 ensures 均须发射 spec_wf，实测 ${wfGoals.length}`);
    assert.equal(
      vc.goals.some((g) => g.kind === "fn_ensures"),
      false,
      "panic_free 档不发射 fn_ensures，但必须发射 ensures 的 spec_wf",
    );
    const smt = emitSmtScript(vc);
    const firstSmt = renderStandaloneGoalSmt(smt, 0);
    assert.ok(firstSmt.includes("(or (not "), "短路 && 守卫的 wf 须含前件蕴含 (or (not ...) ...)");
  });

  // 21. FVM-4：RC2 BitVec 动态位宽 mathOnly 快照（192 位三因子乘积、65 位一元 -、bvsdiv/bvsrem、d0_i sort 一致与超 512/位运算失败关闭）
  await test("FVM-4 RC2：BitVec 动态位宽 mathOnly 快照（192 位乘积、65 位一元负、bvsdiv/bvsrem、超 512 位与位运算失败关闭）", () => {
    const lowered = lowerSingleSnippet(`
@verify("full")
fn bv_math_ops(a: i64, b: i64, c: i64, n: i64) -> i64
    requires a >= 1 && a <= 10 && b >= 1 && b <= 10 && c >= 1 && c <= 10 && n >= 0 && n <= 10
{
    val _m: i64 = a & 1
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
        invariant a * b * c == c * b * a
        invariant -a < 0
        invariant (a + b) / 2 >= 0 && (a + b) % 2 >= 0
        decreases n - i
    {
        i = i + 1
    }
    return i
}
`);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const vc = generatePassiveVc(cutLoopsToCfg(lowered.items[0]!.outcome.vir));
    const smt = emitSmtScript(vc);
    assert.equal(smt.encoding, "bitvec");
    const allText = [...smt.preambleLines, ...smt.goals.map((g) => g.assertionLine)].join("\n");
    assert.ok(allText.includes("(_ BitVec 192)") || allText.includes("(_ sign_extend 128)"), "三因子 i64 乘积须动态扩至 192 位");
    assert.ok(allText.includes("(_ BitVec 65)") || allText.includes("(_ sign_extend 1)"), "一元 - 与 n - i 须扩至 65 位");
    assert.ok(allText.includes("(bvsdiv "), "BitVec mathOnly 除法须发射 bvsdiv");
    assert.ok(allText.includes("(bvsrem "), "BitVec mathOnly 取余须发射 bvsrem");
    assert.ok(!allText.includes("(_ BitVec 130)"), "不得再残留硬编码 130 位 MATH_BV_WIDTH");

    // 9 因子 i64 乘积 = 576 > 512 位：必须失败关闭 FV_UNSUPPORTED_CONSTRUCT
    const tooWide = lowerSingleSnippet(`
@verify("contracts")
fn too_wide(a: i64) -> i64
    requires a >= 1 && a <= 2
{
    val _m: i64 = a & 1
    var i: i64 = 0
    while i < 1
        invariant a * a * a * a * a * a * a * a * a > 0
    {
        i = i + 1
    }
    return i
}
`);
    assert.equal(tooWide.items[0]!.outcome.kind, "error", "超过 512 位宽的 mathOnly 表达式必须失败关闭");
    if (tooWide.items[0]!.outcome.kind === "error") {
      assert.equal(tooWide.items[0]!.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
    }

    // mathOnly 子树含位运算或位运算消费 mathOnly 表达式：必须失败关闭 FV_UNSUPPORTED_CONSTRUCT
    for (const [tag, inv] of [
      ["bit_in_math", "(a & 1) + b > 0"],
      ["math_in_bit", "((a + b) & 1) >= 0"],
    ] as const) {
      const bitBad = lowerSingleSnippet(`
@verify("contracts")
fn ${tag}(a: i64, b: i64) -> i64
    requires a >= 0 && a <= 10 && b >= 0 && b <= 10
{
    var i: i64 = 0
    while i < 1
        invariant ${inv}
    {
        i = i + 1
    }
    return i
}
`);
      assert.equal(bitBad.items[0]!.outcome.kind, "error", `${tag} 必须失败关闭`);
      if (bitBad.items[0]!.outcome.kind === "error") {
        assert.equal(bitBad.items[0]!.outcome.diag.code, "FV_UNSUPPORTED_CONSTRUCT");
      }
    }
  });

  // 22. FVM-4：loop_cut 五步切面结构锁（Fm2 删收尾非负 + Fm6 隐式不变式 Base/Latch 断言 + Havoc spec_wf + wf0_i 门控）
  await test("FVM-4 loop_cut：Fm2 删收尾非负、Fm6 隐式不变式 Base/Latch 断言、Havoc spec_wf 与 wf0_i bodyBlock 门控", () => {
    const lowered = lowerSingleSnippet(`
@verify("full")
fn loop_struct(n: i64) -> i64
    requires n >= 0 && n <= 10
{
    var acc: i64 = 0
    for i in 0..n
        invariant 0 <= acc && acc <= i
        decreases (n - i) + (0 / n)
    {
        acc = acc + 1
    }
    return acc
}
`);
    assert.equal(lowered.items[0]!.outcome.kind, "vir");
    const cfg = cutLoopsToCfg(lowered.items[0]!.outcome.vir);
    const entryBlock = cfg.blocks.find((b) => b.id === cfg.entry)!;
    const bodyBlock = cfg.blocks.find((b) => b.id.startsWith("loop_body_"))!;
    const latchBlock = cfg.blocks.find((b) => b.id.startsWith("loop_latch_"))!;

    // Fm6：Base 与 Latch 均含隐式循环不变式断言
    assert.ok(
      entryBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "loop_inv_base" && op.goal.label.includes("(Fm6)")),
      "Fm6：Base 入口必须发射隐式循环不变式自检断言",
    );
    assert.ok(
      latchBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "loop_inv_inductive" && op.goal.label.includes("(Fm6)")),
      "Fm6：loop_latch 必须发射隐式循环不变式自检断言",
    );
    // Fm2：latchBlock 严禁再发射 decreases_nonneg
    assert.equal(
      latchBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "decreases_nonneg"),
      false,
      "Fm2：loop_latch 严禁保留冗余 decreases_nonneg 断言",
    );
    // wf0_i 在循环头快照并在 bodyBlock 入口门控断言
    const wf0AssignIdx = entryBlock.ops.findIndex((op) => op.kind === "assign" && op.target.startsWith("$lc_wf0_"));
    assert.ok(wf0AssignIdx >= 0, "循环头必须快照 wf0_i");
    assert.ok(
      bodyBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "spec_wf"),
      "bodyBlock 入口必须门控发射 wf0_i 的 spec_wf 断言",
    );
    assert.ok(
      bodyBlock.ops.some((op) => op.kind === "assert" && op.goal.kind === "decreases_nonneg"),
      "bodyBlock 入口必须保留 decreases_nonneg 断言",
    );
  });

  // 23. FVM-4：未证被调方 assume(wf(E) ∧ E) VIR 结构锁（撤回变异 ② 杀手）
  await test("FVM-4 VIR 锁：未证被调方 ensures 必须合取 wf(E) 后 assume（不得裸 assume）", () => {
    const lowered = lowerSingleSnippet(`
@trusted("unverified")
fn ext_wrap(x: i64)
    ensures x + 1 > x
{
}

@verify("contracts")
fn caller_checks_wf_assume(x: i64) -> i64 {
    ext_wrap(x)
    return 0
}
`);
    const caller = lowered.items.find((it) => it.name === "caller_checks_wf_assume");
    assert.ok(caller !== undefined && caller.outcome.kind === "vir");
    const assumes = caller.outcome.vir.body.filter((st) => st.kind === "assume");
    const stringifyVir = (v: unknown): string =>
      JSON.stringify(v, (_k, val) => (typeof val === "bigint" ? val.toString() : val));
    const hasWfConjoined = assumes.some(
      (st) =>
        st.kind === "assume" &&
        st.expr.kind === "binary" &&
        st.expr.op === "&&" &&
        stringifyVir(st.expr.left).includes("9223372036854775807"),
    );
    assert.ok(hasWfConjoined, "调用未证被调方时必须注入 assume(wf(E) ∧ E)，包含有界范围守卫");
  });

  // 24. FVM-4：probeZ3 隔离工作树 ~/.local/bin/z3 探测与 regress.ts --only E52 无 Z3 SKIPPED(no z3) 单测
  await test("FVM-4 probeZ3 & E52：支持 ~/.local/bin/z3 探测且无 Z3 时显式报告 SKIPPED(no z3) 不冒充通过", () => {
    const compilerDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const repoRoot = resolve(compilerDir, "..");
    const exeName = process.platform === "win32" ? "z3.exe" : "z3";
    const repoCacheZ3 = join(repoRoot, ".jenny-cache", "tools", exeName);
    assert.equal(
      existsSync(repoCacheZ3),
      false,
      `无 Z3 屏蔽单测前提失败：检测到 ${repoCacheZ3} 存在，无法在当前仓库根隔离验证无 Z3 路径`,
    );

    if (process.platform !== "win32") {
      // 1) 验证 probeZ3 在 PATH 不含 z3 时能命中临时 HOME/.local/bin/z3
      const fakeHomeWithZ3 = mkdtempSync(join(tmpdir(), "jenny_fvm4_home_z3_"));
      const emptyHome = mkdtempSync(join(tmpdir(), "jenny_fvm4_home_empty_"));
      const prevHome = process.env.HOME;
      const prevPath = process.env.PATH;
      const prevEnvBin = process.env.JENNY_SMT_BIN;
      try {
        const localBin = join(fakeHomeWithZ3, ".local", "bin");
        mkdirSync(localBin, { recursive: true });
        const stubZ3 = join(localBin, "z3");
        writeFileSync(stubZ3, "#!/bin/sh\necho 'Z3 version 4.13.0 - 64 bit'\n", "utf8");
        chmodSync(stubZ3, 0o755);

        process.env.HOME = fakeHomeWithZ3;
        process.env.PATH = "/nonexistent_path_for_probe_test";
        delete process.env.JENNY_SMT_BIN;
        const found = probeZ3({ repoRoot: emptyHome });
        assert.equal(found.ok, true, `probeZ3 必须命中 ~/.local/bin/z3，实测 ${JSON.stringify(found)}`);
        if (found.ok) assert.equal(found.binPath, stubZ3);

        // 2) 屏蔽全部 Z3 候选运行 regress.ts --only E52（使用 process.execPath 绝对路径防剥离 node）
        const cleanEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(process.env)) {
          if (v !== undefined && k !== "JENNY_SMT_BIN") cleanEnv[k] = v;
        }
        cleanEnv.HOME = emptyHome;
        const origPathParts = (prevPath ?? "").split(":").filter((dir) => dir.length > 0 && !existsSync(join(dir, "z3")));
        cleanEnv.PATH = origPathParts.join(":");

        const rgSkip = spawnSync(process.execPath, ["tools/regress.ts", "--only", "E52"], {
          cwd: compilerDir,
          env: cleanEnv,
          encoding: "utf8",
        });
        assert.equal(rgSkip.status, 0, `无 Z3 手工运行 E52 应退出 0，实测 ${rgSkip.status}：\n${rgSkip.stdout}\n${rgSkip.stderr}`);
        assert.ok(rgSkip.stdout.includes("⏭️"), `无 Z3 表格行必须打印 ⏭️：\n${rgSkip.stdout}`);
        assert.ok(rgSkip.stdout.includes("SKIPPED(no z3)"), `无 Z3 摘要必须包含 SKIPPED(no z3)：\n${rgSkip.stdout}`);
        assert.ok(
          rgSkip.stdout.includes("0 / 1 项通过（1 项 SKIPPED(no z3)）"),
          `无 Z3 汇总不得计入通过分子：\n${rgSkip.stdout}`,
        );

        const rgReq = spawnSync(process.execPath, ["tools/regress.ts", "--only", "E52", "--require-z3"], {
          cwd: compilerDir,
          env: cleanEnv,
          encoding: "utf8",
        });
        assert.equal(rgReq.status, 1, `--require-z3 在无 Z3 时必须退出 1，实测 ${rgReq.status}`);
        assert.ok(rgReq.stdout.includes("❌"), `--require-z3 失败行必须打印 ❌：\n${rgReq.stdout}`);
      } finally {
        if (prevHome === undefined) delete process.env.HOME;
        else process.env.HOME = prevHome;
        if (prevPath === undefined) delete process.env.PATH;
        else process.env.PATH = prevPath;
        if (prevEnvBin === undefined) delete process.env.JENNY_SMT_BIN;
        else process.env.JENNY_SMT_BIN = prevEnvBin;
        rmSync(fakeHomeWithZ3, { recursive: true, force: true });
        rmSync(emptyHome, { recursive: true, force: true });
      }
    }
  });

  // 25. FVM-5：顶层状态优先级表、阻断判定与文本报告渲染锁
  await test("FVM-5 status 优先级表：falsified(1) > unsupported(1) > inconclusive(2) > vacuous(1) > verified(0) 与报告文本渲染", () => {
    const dummySpan = { file: "demo.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 10 };
    assert.equal(
      isBlockingVacuityWarning({ code: "FV_VACUOUS_REQUIRES", span: dummySpan, message: "m" }),
      true,
    );
    assert.equal(
      isBlockingVacuityWarning({ code: "FV_VACUOUS_NO_RETURN", span: dummySpan, message: "m" }),
      true,
    );
    assert.equal(
      isBlockingVacuityWarning({
        code: "FV_VACUOUS_NO_RETURN",
        span: dummySpan,
        message: "m",
        exemptReason: "explicit_divergence_contracts",
      }),
      false,
    );
    assert.equal(
      isBlockingVacuityWarning({ code: "FV_VACUOUS_LOOP_BODY", span: dummySpan, message: "m" }),
      false,
    );

    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: true, hasUnsupported: true, hasInconclusive: true, denyVacuous: true, vacuousDeniedCount: 2 }),
      { status: "falsified", exitCode: 1 },
    );
    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: false, hasUnsupported: true, hasInconclusive: true, denyVacuous: true, vacuousDeniedCount: 2 }),
      { status: "unsupported", exitCode: 1 },
    );
    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: false, hasUnsupported: false, hasInconclusive: true, denyVacuous: true, vacuousDeniedCount: 2 }),
      { status: "inconclusive", exitCode: 2 },
    );
    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: false, hasUnsupported: false, hasInconclusive: false, denyVacuous: true, vacuousDeniedCount: 1 }),
      { status: "vacuous", exitCode: 1 },
    );
    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: false, hasUnsupported: false, hasInconclusive: false, denyVacuous: false, vacuousDeniedCount: 3 }),
      { status: "verified", exitCode: 0 },
    );
    assert.deepEqual(
      resolveTopVerificationStatus({ hasFalsified: false, hasUnsupported: false, hasInconclusive: false, denyVacuous: true, vacuousDeniedCount: 0 }),
      { status: "verified", exitCode: 0 },
    );

    const rendered = formatVerificationReportText(
      {
        schemaVersion: 1,
        target: "demo.jn",
        targetBits: 64,
        z3Version: "Z3 version 5.4.1",
        z3Path: "/usr/bin/z3",
        status: "verified",
        exitCode: 0,
        verifiedCount: 2,
        falsifiedCount: 0,
        unknownCount: 0,
        unsupportedCount: 0,
        trustedCount: 0,
        warningCount: 2,
        vacuousCount: 1,
        vacuousDeniedCount: 1,
        elapsedMs: 12,
        functions: [
          {
            fnKey: "<main>:f1",
            moduleKey: "<main>",
            name: "f1",
            span: dummySpan,
            level: "contracts",
            encoding: "int",
            status: "verified",
            elapsedMs: 5,
            goals: [],
            errors: [],
            vacuityStatus: "vacuous",
            warnings: [
              {
                code: "FV_VACUOUS_NO_RETURN",
                span: dummySpan,
                message: "no return",
                exemptReason: "explicit_divergence_contracts",
                tcbAttribution: [{ kind: "unverified_ensures", fnKey: "<main>:f1", calleeFnKey: "<main>:bad", span: dummySpan, reason: "trusted" }],
              },
            ],
          },
          {
            fnKey: "<main>:f2",
            moduleKey: "<main>",
            name: "f2",
            span: dummySpan,
            level: "contracts",
            encoding: "int",
            status: "verified",
            elapsedMs: 5,
            goals: [],
            errors: [],
            vacuityStatus: "inconclusive",
            warnings: [],
          },
        ],
        tcb_assumptions: [],
        tcb: { total: 0, trustedFnCount: 0, trustedStmtCount: 0, unverifiedEnsuresCount: 0, assumesTerminationCount: 0, entries: [], inlinedHelpers: [] },
        warnings: [],
        errors: [],
      },
      false,
    );
    assert.ok(rendered.includes("警告 2"), "摘要行须含警告数量");
    assert.ok(rendered.includes("FV_VACUOUS_NO_RETURN"), "须渲染空洞警告码");
    assert.ok(rendered.includes("explicit_divergence_contracts"), "须渲染 RC5 豁免原因");
    assert.ok(rendered.includes("TCB 归因"), "须渲染 TCB 归因明细");
    assert.ok(rendered.includes("[空洞检测未决]"), "须渲染 inconclusive 提示");
  });

  // 26. FVM-5：isFnNormalReturn 正常返回锚点精确区分（显式 return / void 尾退出 vs latchBlock / break / continue / inline_scope）
  await test("FVM-5 loop_cut：isFnNormalReturn 仅标记顶层正常返回，严禁混入 latchBlock / 内联 return / break/continue 兜底", () => {
    const lowered = lowerSingleSnippet(`
fn priv_helper(x: i64) -> i64 {
    if x > 0 {
        return x
    }
    return 0
}
@verify("contracts")
fn with_loop_and_inline(n: i64) -> i64
    requires n >= 0 && n <= 10
    ensures result >= 0
{
    var s: i64 = priv_helper(n)
    var i: i64 = 0
    while i < n
        invariant 0 <= i && i <= n
    {
        i = i + 1
    }
    return s
}
@verify("contracts")
fn void_tail(x: i64) -> void
    requires x >= 0
{
    var _y: i64 = x
}
`);
    const fLoop = lowered.items.find((it) => it.name === "with_loop_and_inline");
    assert.ok(fLoop !== undefined && fLoop.outcome.kind === "vir");
    const cfg = cutLoopsToCfg(fLoop.outcome.vir);
    const latchBlocks = cfg.blocks.filter((b) => b.id.startsWith("loop_latch_"));
    assert.equal(latchBlocks.length, 1);
    assert.equal(latchBlocks[0]!.term.kind, "halt");
    if (latchBlocks[0]!.term.kind === "halt") {
      assert.notEqual(latchBlocks[0]!.term.isFnNormalReturn, true, "latchBlock halt 严禁标 isFnNormalReturn");
    }
    const normalRets = cfg.blocks.filter((b) => b.term.kind === "halt" && b.term.isFnNormalReturn === true);
    assert.equal(normalRets.length, 1, "内联助手的 2 个 return 转为 goto，顶层仅应有 1 个正常返回锚点");

    const fVoid = lowered.items.find((it) => it.name === "void_tail");
    assert.ok(fVoid !== undefined && fVoid.outcome.kind === "vir");
    const cfgVoid = cutLoopsToCfg(fVoid.outcome.vir);
    const voidRets = cfgVoid.blocks.filter((b) => b.term.kind === "halt" && b.term.isFnNormalReturn === true);
    assert.equal(voidRets.length, 1, "void 隐式尾退出必须标为 isFnNormalReturn=true");

    // 合成含孤立 break/continue 与无显式 return 的 VirFn：仅顶层尾退出标 true，孤立 break/continue 不标
    const dummySpan = { file: "syn.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
    const baseFn: VirFn = {
      ...fVoid.outcome.vir,
      requires: [],
      ensures: [],
      body: [
        {
          kind: "if",
          cond: { kind: "bool_lit", value: true },
          thenStmts: [{ kind: "break", span: dummySpan }],
          elseStmts: [{ kind: "continue", span: dummySpan }],
          span: dummySpan,
        },
      ],
    };
    const cfgSyn = cutLoopsToCfg(baseFn);
    const synNormalRets = cfgSyn.blocks.filter((b) => b.term.kind === "halt" && b.term.isFnNormalReturn === true);
    assert.equal(synNormalRets.length, 0, "循环外 break/continue 兜底 halt 严禁标 isFnNormalReturn");
  });

  // 27. FVM-5：入口前缀切分防线（切片/mut 快照/pub 不变式/带 spec_wf 与 localAssumes 的 requires + 首句 @trusted 不被吞入）
  await test("FVM-5 loop_cut 入口前缀切分：覆盖全部 4 段前缀、不吞入函数体首句 @trusted assume 且未匹配时失败关闭", () => {
    const lowered = lowerSingleSnippet(`
@verify("contracts")
struct Pos {
    v: i64,
    invariant self.v > 0
}
@trusted("bad")
fn bad_tcb() -> void
    ensures false
{
}
@verify("contracts")
pub fn full_prefix(p: Pos, mut acc: i64, s: mut []i8) -> i64
    requires s.len() > 0 && s[0] >= 0
    requires acc + 1 > acc
    ensures result >= 0
{
    bad_tcb()
    return p.v
}
@verify("contracts")
fn first_tcb_no_req(x: i64) -> i64
    ensures result == 1
{
    bad_tcb()
    return x
}
`);
    const fFull = lowered.items.find((it) => it.name === "full_prefix");
    assert.ok(fFull !== undefined && fFull.outcome.kind === "vir");
    const cfgFull = cutLoopsToCfg(fFull.outcome.vir);
    assert.equal(cfgFull.entryPrefixValid, true, "合法 4 段入口前缀必须切分成功");
    const entryFull = cfgFull.blocks.find((b) => b.id === cfgFull.entry)!;
    assert.ok(cfgFull.entryAfterRequiresOpCount > 0 && cfgFull.entryAfterRequiresOpCount < entryFull.ops.length);
    const vcFull = generatePassiveVc(cfgFull);
    assert.ok(vcFull.entryPostRequiresReachVar !== null);
    assert.equal(vcFull.tcbAssumeTransitions.length, 1, "bad_tcb() 的 assume 必须登记到 tcbAssumeTransitions");

    // 函数体首句 bad_tcb() 绝不能被吞入入口前缀
    const fFirst = lowered.items.find((it) => it.name === "first_tcb_no_req");
    assert.ok(fFirst !== undefined && fFirst.outcome.kind === "vir");
    const cfgFirst = cutLoopsToCfg(fFirst.outcome.vir);
    assert.equal(cfgFirst.entryPrefixValid, true);
    assert.equal(cfgFirst.entryAfterRequiresOpCount, 0, "无 requires/pub 不变式时，首句 @trusted assume 绝不能被吞入前缀");

    // 失败关闭：合成 requires 未在 body 匹配的 VirFn 必须置 entryPrefixValid=false 且 entryPostRequiresReachVar=null
    const badFn: VirFn = {
      ...fFirst.outcome.vir,
      requires: [{ expr: { kind: "bool_lit", value: true }, span: fFirst.outcome.vir.span, label: "requires #1" }],
      body: [{ kind: "return", value: { kind: "int_lit", value: 1n, ty: { kind: "int", signed: true, bits: 64 } }, span: fFirst.outcome.vir.span }],
    };
    const cfgBad = cutLoopsToCfg(badFn);
    assert.equal(cfgBad.entryPrefixValid, false, "未匹配到全部 requires 时必须失败关闭");
    const vcBad = generatePassiveVc(cfgBad);
    assert.equal(vcBad.entryPostRequiresReachVar, null, "entryPrefixValid=false 时 entryPostRequiresReachVar 必为 null");
  });

  // 28. FVM-5：RC5 CFG 割集算法正反例与 isConstBound 判定矩阵
  await test("FVM-5 vacuity：checkRc5DivergenceExemption 纯图判定正反例与 isConstBound 常量界识别", () => {
    const dummySpan = { file: "rc5.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
    const mkCfg = (blocks: VirCfg["blocks"]): VirCfg => ({
      fn: {
        fnKey: "<m>:f",
        moduleKey: "<m>",
        name: "f",
        span: dummySpan,
        level: "contracts",
        targetBits: 64,
        params: [],
        retTy: { kind: "int", signed: true, bits: 64 },
        requires: [],
        ensures: [],
        decreases: null,
        body: [],
        tcbEntries: [],
        inlineRecords: [],
        adtDefs: [],
        roots: [],
        viewVarRoots: new Map(),
        opaqueParams: [],
        ufDecls: [],
        usesBitwise: false,
        sourceNames: new Map(),
      },
      entry: "entry_0",
      blocks,
      entryAfterRequiresOpCount: 0,
      entryPrefixValid: true,
      loops: [],
    });

    // 正例 1：单一发散循环截断所有返回路径
    const cfgSingle = mkCfg([
      { id: "entry_0", ops: [], term: { kind: "goto", target: "loop_exit_1" } },
      { id: "loop_exit_1", ops: [], term: { kind: "goto", target: "ret_1" } },
      { id: "ret_1", ops: [], term: { kind: "halt", isFnNormalReturn: true } },
    ]);
    assert.equal(checkRc5DivergenceExemption(cfgSingle, new Set(["loop_exit_1"])), true);
    assert.equal(checkRc5DivergenceExemption(cfgSingle, new Set()), false, "空发散集合不得豁免");

    // 正例 2：双分支各含发散循环
    const cfgDual = mkCfg([
      { id: "entry_0", ops: [], term: { kind: "branch", cond: { kind: "bool_lit", value: true }, thenTarget: "ex_a", elseTarget: "ex_b" } },
      { id: "ex_a", ops: [], term: { kind: "goto", target: "ret_1" } },
      { id: "ex_b", ops: [], term: { kind: "goto", target: "ret_1" } },
      { id: "ret_1", ops: [], term: { kind: "halt", isFnNormalReturn: true } },
    ]);
    assert.equal(checkRc5DivergenceExemption(cfgDual, new Set(["ex_a", "ex_b"])), true);
    assert.equal(checkRc5DivergenceExemption(cfgDual, new Set(["ex_a"])), false, "仅一侧发散不得豁免");

    // 正例 3：exitMergeBlock 自身为隐式尾返回锚点且在 D 中
    const cfgSelf = mkCfg([
      { id: "entry_0", ops: [], term: { kind: "goto", target: "loop_exit_1" } },
      { id: "loop_exit_1", ops: [], term: { kind: "halt", isFnNormalReturn: true } },
    ]);
    assert.equal(checkRc5DivergenceExemption(cfgSelf, new Set(["loop_exit_1"])), true);

    // 反例 1：含早退正常返回分支绕过发散循环
    const cfgEarly = mkCfg([
      { id: "entry_0", ops: [], term: { kind: "branch", cond: { kind: "bool_lit", value: true }, thenTarget: "early_ret", elseTarget: "loop_exit_1" } },
      { id: "early_ret", ops: [], term: { kind: "halt", isFnNormalReturn: true } },
      { id: "loop_exit_1", ops: [], term: { kind: "goto", target: "ret_2" } },
      { id: "ret_2", ops: [], term: { kind: "halt", isFnNormalReturn: true } },
    ]);
    assert.equal(checkRc5DivergenceExemption(cfgEarly, new Set(["loop_exit_1"])), false);

    // 反例 2：0 个正常返回锚点绝不空真豁免
    const cfgNoRet = mkCfg([
      { id: "entry_0", ops: [], term: { kind: "goto", target: "loop_exit_1" } },
      { id: "loop_exit_1", ops: [], term: { kind: "halt" } },
    ]);
    assert.equal(checkRc5DivergenceExemption(cfgNoRet, new Set(["loop_exit_1"])), false);

    // isConstBound 实测检查
    const loweredLoops = lowerSingleSnippet(`
const K: i64 = 0
@verify("contracts")
fn loops(n: i64, s: []i64) -> i64
    requires n >= 0 && n <= 10
    ensures result == 0
{
    for i in 0..K
        invariant 0 <= i
    {
    }
    for j in 0..n
        invariant 0 <= j
    {
    }
    for k in 0..s.len()
        invariant 0 <= k
    {
    }
    while false
        invariant true
    {
    }
    var m: i64 = 0
    while m < n
        invariant 0 <= m && m <= n
    {
        m = m + 1
    }
    return 0
}
`);
    const fl = loweredLoops.items[0]!;
    assert.equal(fl.outcome.kind, "vir");
    const cfgL = cutLoopsToCfg(fl.outcome.vir);
    assert.equal(cfgL.loops.length, 5);
    assert.deepEqual(
      cfgL.loops.map((l) => l.isConstBound),
      [true, false, false, true, false],
      "0..K 与 while false 为常量界，0..n / 0..s.len() / while m < n 为非常量界",
    );
  });

  // 29. FVM-5 跨文件耦合锁（vir_lower.ts pub fn 出口不变式标签前缀与 PUB_EXIT_INVARIANT_LABEL_PREFIX 对齐）
  await test("FVM-5 跨文件锁：vir_lower.ts 产出的 pub fn 出口 struct_invariant 标签必以 PUB_EXIT_INVARIANT_LABEL_PREFIX 开头", () => {
    const lowered = lowerSingleSnippet(`
@verify("contracts")
struct Boxed {
    v: i64,
    invariant self.v >= 0
}
impl Boxed {
    @verify("contracts")
    pub fn bump(mut self) -> Boxed {
        return Boxed { v: self.v }
    }
}
`);
    const fb = lowered.items.find((it) => it.name === "Boxed.bump");
    assert.ok(fb !== undefined && fb.outcome.kind === "vir");
    const vc = generatePassiveVc(cutLoopsToCfg(fb.outcome.vir));
    const exitInvGoals = vc.goals.filter(
      (g) => g.kind === "struct_invariant" && g.label.startsWith(PUB_EXIT_INVARIANT_LABEL_PREFIX),
    );
    assert.ok(exitInvGoals.length >= 2, "pub fn 出口 mut self 与返回值不变式目标标签必须以 PUB_EXIT_INVARIANT_LABEL_PREFIX 开头");
  });

  // 30. FVM-5 零目标路径无 Z3 不升格 solver_error & validateNeverReturnOnly 兜底扫描
  await test("FVM-5 零目标路径无 Z3 记 vacuityStatus=inconclusive 不改 exitCode=0，且 validateNeverReturnOnly 兜底非返回位 never", async () => {
    // 1) validateNeverReturnOnly 兜底测试
    const loweredBad = lowerSingleSnippet(`
@verify("contracts")
fn bad_param(x: never) -> i64 {
    return 0
}
`);
    const fBad = loweredBad.items[0]!;
    assert.equal(fBad.outcome.kind, "vir");
    const diag = validateNeverReturnOnly(fBad.outcome.vir);
    assert.ok(diag !== null && diag.code === "FV_UNSUPPORTED_CONSTRUCT", "validateNeverReturnOnly 必拦 never 形参");

    // 2) 零目标路径（-> never 带 ensures 且无 invariant）在无 Z3 环境下仅记 vacuityStatus=inconclusive，整份报告仍 verified / exitCode=0
    if (process.platform !== "win32") {
      const dir = mkdtempSync(join(tmpdir(), "jenny_fvm5_noz3_"));
      const emptyHome = mkdtempSync(join(tmpdir(), "jenny_fvm5_emptyhome_"));
      const prevHome = process.env.HOME;
      const prevPath = process.env.PATH;
      const prevEnvBin = process.env.JENNY_SMT_BIN;
      try {
        const file = join(dir, "zero_goal_never.jn");
        writeFileSync(
          file,
          `
@verify("contracts")
fn diverge_zero_goals(x: i64) -> never
    requires x > 0
    ensures false
{
    while true {
    }
}
`,
          "utf8",
        );
        process.env.HOME = emptyHome;
        const origPathParts = (prevPath ?? "").split(":").filter((d) => d.length > 0 && !existsSync(join(d, "z3")));
        process.env.PATH = origPathParts.join(":");
        delete process.env.JENNY_SMT_BIN;

        const rep = await verifyProgram({ target: file, denyVacuous: true });
        assert.equal(rep.status, "verified", `无 Z3 零目标路径不得升格 solver_error，实测 ${JSON.stringify(rep)}`);
        assert.equal(rep.exitCode, 0);
        assert.equal(rep.functions.length, 1);
        assert.equal(rep.functions[0]!.vacuityStatus, "inconclusive");
      } finally {
        if (prevHome === undefined) delete process.env.HOME;
        else process.env.HOME = prevHome;
        if (prevPath === undefined) delete process.env.PATH;
        else process.env.PATH = prevPath;
        if (prevEnvBin === undefined) delete process.env.JENNY_SMT_BIN;
        else process.env.JENNY_SMT_BIN = prevEnvBin;
        rmSync(dir, { recursive: true, force: true });
        rmSync(emptyHome, { recursive: true, force: true });
      }
    }
  });

  console.log(`\n[FVM-2/3a/3b/4/5 纯 Node 单元套件] 通过 ${passed}，失败 ${failed}。`);
  return { passed, failed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await runUnitTests();
  process.exit(res.failed === 0 ? 0 : 1);
}
