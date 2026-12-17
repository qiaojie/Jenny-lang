// ============================================================================
// tests/c99/d496_trait_const_param_rebind_tests —— D496：Trait 继承契约补齐常量泛型形参按位置重绑定
//
// 依据：docs/handoff/T-20261216-d496-trait-const-param-rebind.md §2；
//       docs/ledger/compiler.md#d496。
// 覆盖：
//   1. 方法级单 const 形参改名（A -> B）：满足放行与违约触发 CONTRACT_VIOLATION，双后端（jrt + C99 64 位执行 + 32 位代码生成）一致；
//   2. 方法级多 const 形参互换名（<const A, const B> <-> <const B, const A>）与三参轮换（A/B/C -> B/C/A）：
//      验证并行单遍查表替换不串行覆盖，满足放行、反位触发 CONTRACT_VIOLATION；
//   3. requires ... else（elseExpr 引用改名常量形参）+ ensures + old(...) 双端验证（放行 / 返回携带重绑定常量的错误 / ensures 违约）；
//   4. Trait 级 const 形参重绑定全矩阵：具体字面量（impl Tr<5>）、模块常量（impl Tr<K>）、改名 impl 级常量形参（impl<const M> Tr<M>）、
//      复合常量表达式（impl<const M> Tr<(M + 1)>）、Trait+方法交叉互换（Tr<const A> + fn<const B> <-> impl<const B> Tr<B> + fn<const A>）；
//   5. 词法阴影与非目标标识符保护：契约块内同名局部变量 val A 遮蔽、结构体字段 self.A 不被误改名、记录构造字段名 S { A: A } 仅改值位；
//   6. 泛型约束调用点（fn run<T: Tr>）与配对 .jni/.jn 蓝图模块（trait 在 .jni，impl 在 .jn 改名 const 形参），双端一致；
//   7. 类型位置常量形参（sizeof<[A]u8>()）与值位置常量形参混合契约 + E0507/E0508 静态契约蕴含校验对照。
//
// 既可独立运行：`cd compiler && node tests/c99/d496_trait_const_param_rebind_tests.ts`
// 亦导出 `runD496TraitConstParamRebindTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T26）。
// 约束：零模块级可变状态（E37 安全）；全部正例内置 prepareCheckedCoreProgram 零诊断前置校验。
// ============================================================================

import assert from "node:assert/strict";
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
import type { Expr, FnDecl, ImplDecl, TraitDecl } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { buildTraitContractRebindOptions, rebindTraitContractExpr } from "../../src/sema/type_subst.ts";
import { defaultC99TestCacheDir } from "./test_cache.ts";

export interface D496TestSummary {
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

function runDualSuite(
  dir: string,
  cacheDir: string,
  entryFile: string,
  spec: {
    readonly okInts: Readonly<Record<string, bigint>>;
    readonly faults?: Readonly<Record<string, string>>;
    readonly checkBits32Codegen?: boolean;
  },
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check（64 位）报错：\n${formatCheckDiags(prepared)}`);

  if (spec.checkBits32Codegen === true) {
    const p32 = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 4 });
    assert.equal(p32.totalErrors, 0, `前置 check（32 位）报错：\n${formatCheckDiags(p32)}`);
    const g32 = generateC99Program(
      {
        files: p32.coreFiles,
        blueprintFiles: p32.blueprintFiles,
        entryBlueprintFiles: p32.entryBlueprintFiles,
        entryFile,
        targetPtrBytes: 4,
      },
      { entryMode: { kind: "all_fns" }, auditAlloc: true },
    );
    assert.ok(g32.units.length > 0, "32 位 C99 代码生成应产出至少 1 个编译单元");
  }

  // 1. jrt 逐函数校验
  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);

  for (const [fnName, expected] of Object.entries(spec.okInts)) {
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `jrt 未生成函数 ${fnName}`);
    let rv: unknown;
    const out = runOne(ld, fnName, () => {
      rv = f();
      return rv as never;
    });
    assert.equal(out.kind, "pass", `jrt ${fnName} 失败：${out.kind} ${out.detail}`);
    const jrtVal = unwrapJrtInt(rv);
    assert.equal(jrtVal, expected, `jrt ${fnName} 返回 ${jrtVal}，期望 ${expected}`);
  }

  for (const [fnName, expectedFault] of Object.entries(spec.faults ?? {})) {
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `jrt 未生成函数 ${fnName}`);
    const out = runOne(ld, fnName, () => f() as never);
    assert.equal(out.kind, "fault", `jrt ${fnName} 期望 fault(${expectedFault})，实得 ${out.kind} ${out.detail}`);
    assert.equal(out.fault, expectedFault, `jrt ${fnName} 故障码不符：${out.fault} vs ${expectedFault}`);
  }

  // 2. C99 单二进制 all_fns 一次覆盖全部正例与故障对照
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
    outputPath: join(dir, `bin_all${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  const expectedExit = Object.keys(spec.faults ?? {}).length > 0 ? 1 : 0;
  assert.equal(run.exitCode, expectedExit, `C99 all_fns 退出码 ${run.exitCode}（期望 ${expectedExit}）：stdout=${run.stdout} stderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `C99 存在活块泄漏：${run.stderr}`);

  for (const [fnName, expected] of Object.entries(spec.okInts)) {
    const wantLine = `${fnName} => ${expected}`;
    assert.ok(
      run.stdout.includes(wantLine),
      `C99 ${fnName} 期望包含 \`${wantLine}\`，实得 stdout=\n${run.stdout}`,
    );
  }
  for (const [fnName, expectedFault] of Object.entries(spec.faults ?? {})) {
    const wantLine = `${fnName} => fault(${expectedFault})`;
    assert.ok(
      run.stdout.includes(wantLine),
      `C99 ${fnName} 期望包含 \`${wantLine}\`，实得 stdout=\n${run.stdout}`,
    );
  }
}

export function runD496TraitConstParamRebindTests(quiet = false): D496TestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  if (tc === null) {
    if (!quiet) console.log("SKIP d496_trait_const_param_rebind_tests：未检测到可用 C99 编译器");
    return { passed: 0, failed: 0, total: 0, elapsedMs: Date.now() - t0 };
  }

  const root = mkdtempSync(join(tmpdir(), "jenny_d496_const_rebind_"));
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
    // 1. 方法级单 const 改名（b04 原型）+ 满足/违约对照 + 32 位代码生成
    runCase("D496_01_single_method_const_rename", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `trait Tr {
  fn f<const A: isize>(self) -> isize
    requires A > 5
    ensures result >= A
}

struct S {
  v: isize,
}

impl Tr for S {
  fn f<const B: isize>(self) -> isize {
    return B + self.v
  }
}

pub fn ok_pass() -> isize {
  val s: S = S { v: 2 }
  return s.f<9>()
}

pub fn bad_req() -> isize {
  val s: S = S { v: 2 }
  return s.f<5>()
}

pub fn bad_ens() -> isize {
  val s: S = S { v: -3 }
  return s.f<9>()
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_pass: 11n },
        faults: {
          bad_req: "CONTRACT_VIOLATION",
          bad_ens: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 2. 方法级多 const 形参互换名（A/B <-> B/A）与三参轮换（A/B/C -> B/C/A）：验证并行单遍查表
    runCase("D496_02_swap_and_cycle_method_const_params", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `trait PairOp {
  fn diff<const A: isize, const B: isize>(self) -> isize
    requires A > B
    ensures result == A - B

  fn mix3<const A: isize, const B: isize, const C: isize>(self) -> isize
    requires A > B && B > C
    ensures result == A * 100 + B * 10 + C
}

struct S {
  bias: isize,
}

impl PairOp for S {
  fn diff<const B: isize, const A: isize>(self) -> isize {
    return B - A + self.bias
  }

  fn mix3<const B: isize, const C: isize, const A: isize>(self) -> isize {
    return B * 100 + C * 10 + A + self.bias
  }
}

pub fn ok_swap() -> isize {
  val s: S = S { bias: 0 }
  return s.diff<9, 3>()
}

pub fn bad_swap_req() -> isize {
  val s: S = S { bias: 0 }
  return s.diff<3, 9>()
}

pub fn bad_swap_ens() -> isize {
  val s: S = S { bias: 1 }
  return s.diff<9, 3>()
}

pub fn ok_cycle3() -> isize {
  val s: S = S { bias: 0 }
  return s.mix3<7, 4, 1>()
}

pub fn bad_cycle3_req() -> isize {
  val s: S = S { bias: 0 }
  return s.mix3<4, 7, 1>()
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_swap: 6n, ok_cycle3: 741n },
        faults: {
          bad_swap_req: "CONTRACT_VIOLATION",
          bad_swap_ens: "CONTRACT_VIOLATION",
          bad_cycle3_req: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 3. requires ... else（elseExpr 引用改名/互换常量）+ ensures + old(...)
    runCase("D496_03_requires_else_and_ensures_old", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `error LimitErr {
  TooLow { code: isize },
}

fn make_too_low(c: isize) -> LimitErr {
  return LimitErr.TooLow { code: c }
}

trait Stepper {
  fn current(self) -> isize

  fn bump<const LO: isize, const HI: isize>(mut self, delta: isize) -> isize ! LimitErr
    requires delta >= LO && LO < HI else make_too_low(LO * 10 + HI)
    ensures result == old(self.current()) + delta && result <= HI
}

struct Counter {
  cur: isize,
}

impl Stepper for Counter {
  fn current(self) -> isize {
    return self.cur
  }

  fn bump<const HI: isize, const LO: isize>(mut self, step: isize) -> isize ! LimitErr {
    self.cur = self.cur + step
    return self.cur
  }
}

pub fn ok_bump() -> isize {
  var c: Counter = Counter { cur: 10 }
  val r: isize = c.bump<2, 20>(5) catch _ { -1 }
  return r
}

pub fn err_else_payload() -> isize {
  var c: Counter = Counter { cur: 10 }
  // LO=4, HI=20; delta=1 < 4 => else 返回 LimitErr.TooLow { code: 4*10 + 20 = 60 }
  val r: isize = c.bump<4, 20>(1) catch e {
    match e {
      LimitErr.TooLow { code } -> code
    }
  }
  return r
}

pub fn bad_ensures_hi() -> isize {
  var c: Counter = Counter { cur: 18 }
  return c.bump<2, 20>(5) catch _ { -1 }
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_bump: 15n, err_else_payload: 60n },
        faults: { bad_ensures_hi: "CONTRACT_VIOLATION" },
        checkBits32Codegen: true,
      });
    });

    // 4. Trait 级 const 形参重绑定全矩阵（字面量 / 模块 const / 改名 impl 形参 / 复合表达式 / Trait+方法交叉互换）
    runCase("D496_04_trait_level_const_params_matrix", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `const BASE_MIN: isize = 5

trait Floor<const N: isize> {
  fn check_floor(self, x: isize) -> isize
    requires x > N
    ensures result >= N
}

trait Cross<const A: isize> {
  fn pair<const B: isize>(self) -> isize
    requires A < B
    ensures result == B - A
}

struct LitS { v: isize }
impl Floor<5> for LitS {
  fn check_floor(self, y: isize) -> isize { return y + self.v }
}

struct ConstS { v: isize }
impl Floor<BASE_MIN> for ConstS {
  fn check_floor(self, y: isize) -> isize { return y + self.v }
}

struct RenameBox<const M: isize> { v: isize }
impl<const M: isize> Floor<M> for RenameBox<M> {
  fn check_floor(self, y: isize) -> isize { return y + self.v }
}

struct ExprBox<const M: isize> { v: isize }
impl<const M: isize> Floor<(M + 1)> for ExprBox<M> {
  fn check_floor(self, y: isize) -> isize { return y + self.v }
}

struct CrossBox<const B: isize> { v: isize }
impl<const B: isize> Cross<B> for CrossBox<B> {
  fn pair<const A: isize>(self) -> isize { return A - B + self.v }
}

pub fn ok_all() -> isize {
  val a: LitS = LitS { v: 0 }
  val b: ConstS = ConstS { v: 0 }
  val c: RenameBox<7> = RenameBox<7> { v: 0 }
  val d: ExprBox<7> = ExprBox<7> { v: 0 }
  val e: CrossBox<3> = CrossBox<3> { v: 0 }
  // 6 + 6 + 8 + 9 + (10 - 3) = 36
  return a.check_floor(6) + b.check_floor(6) + c.check_floor(8) + d.check_floor(9) + e.pair<10>()
}

pub fn bad_lit_req() -> isize {
  val a: LitS = LitS { v: 0 }
  return a.check_floor(5)
}

pub fn bad_const_req() -> isize {
  val b: ConstS = ConstS { v: 0 }
  return b.check_floor(5)
}

pub fn bad_rename_req() -> isize {
  val c: RenameBox<7> = RenameBox<7> { v: 0 }
  return c.check_floor(7)
}

pub fn bad_expr_req() -> isize {
  val d: ExprBox<7> = ExprBox<7> { v: 0 }
  // N = M + 1 = 8，x = 8 不满足 x > 8
  return d.check_floor(8)
}

pub fn bad_cross_req() -> isize {
  val e: CrossBox<10> = CrossBox<10> { v: 0 }
  // Trait A = impl B = 10, Trait B = impl A = 3 => 10 < 3 false
  return e.pair<3>()
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_all: 36n },
        faults: {
          bad_lit_req: "CONTRACT_VIOLATION",
          bad_const_req: "CONTRACT_VIOLATION",
          bad_rename_req: "CONTRACT_VIOLATION",
          bad_expr_req: "CONTRACT_VIOLATION",
          bad_cross_req: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 5. 词法阴影与结构体字段保护（局部 val A 遮蔽 + 字段名 self.A 不误替换 + 类型位置 [A]u8）
    runCase("D496_05_shadowing_field_and_type_pos", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `struct Meter {
  A: isize,
}

trait Guarded {
  fn measure<const A: isize>(self, m: Meter) -> isize
    requires m.A < A && (if true { val A: isize = 1; A == 1 } else { false }) && (if true { val buf: InlineBuf<u8, A> = InlineBuf.new(); buf.cap() >= 4 } else { false })
    ensures result == A - m.A
}

struct Runner {
  tag: isize,
}

impl Guarded for Runner {
  fn measure<const B: isize>(self, box_m: Meter) -> isize {
    return B - box_m.A + self.tag
  }
}

pub fn ok_measure() -> isize {
  val r: Runner = Runner { tag: 0 }
  val m: Meter = Meter { A: 3 }
  return r.measure<8>(m)
}

pub fn bad_field_vs_const() -> isize {
  val r: Runner = Runner { tag: 0 }
  val m: Meter = Meter { A: 10 }
  return r.measure<8>(m)
}

pub fn bad_type_pos() -> isize {
  val r: Runner = Runner { tag: 0 }
  val m: Meter = Meter { A: 1 }
  return r.measure<3>(m)
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_measure: 5n },
        faults: {
          bad_field_vs_const: "CONTRACT_VIOLATION",
          bad_type_pos: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 6. 泛型约束调用点 + 配对 .jni/.jn 蓝图模块（trait 在 .jni，impl 在 .jn 改名 const 形参）
    runCase("D496_06_generic_caller_and_paired_jni", (dir) => {
      const bp = join(dir, "mod_rebind.jni");
      const implFile = join(dir, "mod_rebind.jn");
      writeFileSync(
        bp,
        `\`\`\`jenny_decl
module mod_rebind

pub trait Scaled {
  fn scale<const K: isize, const OFFSET: isize>(self, x: isize) -> isize
    requires K > 0 && OFFSET >= 0
    ensures result == x * K + OFFSET
}

pub struct Acc {
  pub extra: isize,
}

impl Scaled for Acc {
  pub fn scale<const OFFSET: isize, const K: isize>(self, v: isize) -> isize
}

pub fn call_generic<T: Scaled>(t: T, x: isize) -> isize
pub fn ok_paired() -> isize
pub fn bad_paired_req() -> isize
\`\`\`
`,
      );
      writeFileSync(
        implFile,
        `module mod_rebind

impl Scaled for Acc {
  pub fn scale<const OFFSET: isize, const K: isize>(self, v: isize) -> isize {
    return v * OFFSET + K + self.extra
  }
}

pub fn call_generic<T: Scaled>(t: T, x: isize) -> isize {
  return t.scale<3, 2>(x)
}

pub fn ok_paired() -> isize {
  val a: Acc = Acc { extra: 0 }
  return call_generic(a, 10)
}

pub fn bad_paired_req() -> isize {
  val a: Acc = Acc { extra: 0 }
  return a.scale<0, 5>(10)
}
`,
      );
      runDualSuite(dir, sharedCache, implFile, {
        okInts: { ok_paired: 32n },
        faults: { bad_paired_req: "CONTRACT_VIOLATION" },
        checkBits32Codegen: true,
      });
    });

    // 7. 直接单测 buildTraitContractRebindOptions / rebindTraitContractExpr AST 级不变量
    //    （FieldInit 仅改值位不改字段名、外层 Trait const 被方法级 const/值形参遮蔽、constExprSubst 保留 declKey、互换单遍）
    runCase("D496_07_unit_rebind_ast_invariants", () => {
      const parseCore = (src: string) => {
        const toks = lex(src, "<d496_unit>");
        const parsed = parseTokens(toks.tokens, "<d496_unit>");
        assert.equal(parsed.diagnostics.length, 0, `解析失败：${parsed.diagnostics.map((d) => d.message).join("; ")}`);
        return coreOf(parsed.file);
      };

      // (a) FieldInit { name: "A", value: IdentExpr("A") } 只替换 value，不改字段名 name
      const m1 = parseCore(`
struct Meter { A: isize }
trait Tr {
  fn f<const A: isize, const B: isize>(self) -> isize
}
impl Tr for Meter {
  fn f<const B: isize, const A: isize>(self) -> isize {
    val t: Meter = Meter { A: A }
    return t.A + B
  }
}
`);
      const tr1 = m1.items.find((i): i is TraitDecl => i.kind === "TraitDecl")!;
      const im1 = m1.items.find((i): i is ImplDecl => i.kind === "ImplDecl")!;
      const tm1 = tr1.members[0] as FnDecl;
      const fm1 = im1.members[0] as FnDecl;
      const opts1 = buildTraitContractRebindOptions({ traitDecl: tr1, traitMember: tm1, implFn: fm1, implDecl: im1 });
      assert.equal(opts1.paramRename?.get("A"), "B");
      assert.equal(opts1.paramRename?.get("B"), "A");

      const body1 = fm1.body!;
      const valInit = body1.stmts[0]!;
      assert.equal(valInit.kind, "ValStmt");
      const reboundConstruct = rebindTraitContractExpr(valInit.value, opts1);
      assert.equal(reboundConstruct.kind, "ConstructExpr");
      assert.equal(reboundConstruct.init.kind, "FieldInits");
      assert.equal(reboundConstruct.init.items[0]!.name, "A", "结构体构造字段名 A 不得被误改名");
      assert.equal(reboundConstruct.init.items[0]!.value.kind, "IdentExpr");
      assert.equal(
        (reboundConstruct.init.items[0]!.value as Extract<Expr, { kind: "IdentExpr" }>).name,
        "B",
        "结构体构造字段值位 A 应并行重绑定为 B",
      );

      // (b) Trait 级 const N 被方法值形参 N 遮蔽时，不得把值形参 N 替换为字面量 10
      const m2 = parseCore(`
trait Tr<const N: isize> {
  fn f(self, N: isize) -> isize
    requires N > 0
}
struct S { v: isize }
impl Tr<10> for S {
  fn f(self, x: isize) -> isize { return x }
}
`);
      const tr2 = m2.items.find((i): i is TraitDecl => i.kind === "TraitDecl")!;
      const im2 = m2.items.find((i): i is ImplDecl => i.kind === "ImplDecl")!;
      const tm2 = tr2.members[0] as FnDecl;
      const fm2 = im2.members[0] as FnDecl;
      const opts2 = buildTraitContractRebindOptions({ traitDecl: tr2, traitMember: tm2, implFn: fm2, implDecl: im2 });
      assert.equal(opts2.constExprSubst?.has("N") ?? false, false, "方法值形参 N 应遮蔽外层 Trait const N");
      assert.equal(opts2.paramRename?.get("N"), "x");
      const req2 = rebindTraitContractExpr(tm2.contracts[0]!.expr, opts2);
      assert.equal(req2.kind, "BinaryExpr");
      assert.equal(req2.left.kind, "IdentExpr");
      assert.equal((req2.left as Extract<Expr, { kind: "IdentExpr" }>).name, "x");

      // (c) Trait 级 const N 被方法级 const N 遮蔽时，N 映射到 impl 方法形参 M 而非字面量 10
      const m3 = parseCore(`
trait Tr<const N: isize> {
  fn f<const N: isize>(self) -> isize
    requires N > 0
}
struct S { v: isize }
impl Tr<10> for S {
  fn f<const M: isize>(self) -> isize { return M }
}
`);
      const tr3 = m3.items.find((i): i is TraitDecl => i.kind === "TraitDecl")!;
      const im3 = m3.items.find((i): i is ImplDecl => i.kind === "ImplDecl")!;
      const tm3 = tr3.members[0] as FnDecl;
      const fm3 = im3.members[0] as FnDecl;
      const opts3 = buildTraitContractRebindOptions({ traitDecl: tr3, traitMember: tm3, implFn: fm3, implDecl: im3 });
      assert.equal(opts3.constExprSubst?.has("N") ?? false, false, "方法级 const N 应遮蔽外层 Trait const N");
      assert.equal(opts3.paramRename?.get("N"), "M");
      const req3 = rebindTraitContractExpr(tm3.contracts[0]!.expr, opts3);
      assert.equal(req3.kind, "BinaryExpr");
      assert.equal(req3.left.kind, "IdentExpr");
      assert.equal((req3.left as Extract<Expr, { kind: "IdentExpr" }>).name, "M");
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const elapsedMs = Date.now() - t0;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(`d496_trait_const_param_rebind_tests：${passed} / ${results.length} 通过（${elapsedMs}ms）`);
  }
  return { passed, failed, total: results.length, elapsedMs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = runD496TraitConstParamRebindTests(false);
  if (s.failed > 0) process.exit(1);
}
