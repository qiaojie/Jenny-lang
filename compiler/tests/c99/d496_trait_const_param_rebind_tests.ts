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
//   7. 类型位置常量形参（InlineBuf<u8, A>）与 AST 级不变量单测（含 FieldInit、外层遮蔽、FieldPattern 简写展开、Tr<(M)> 规范化、guard is/闭包 α-重命名）；
//   8. Trait 级常量单条契约多次引用（字面量/模块常量/关联常量/复合表达式），验证独立子树深拷贝不触发 C99 GC_EXPR_DUPLICATE_EMIT；
//   9. 捕获规避全矩阵（val/var+赋值/match/if is/for/catch/闭包形参与捕获项/值形参/复合实参 impl 形参），放行与违约两向双端一致；
//   10. 非 isize 字面量保型（u8）与替身拓宽/可空包装 coerce 继承（IntWiden + WrapNullable），双端锁住撤回变异。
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

      // (d) 加括号裸 impl 常量形参 Tr<(M)> 归入 paramRename 而非 constExprSubst，保留契约原 span；同名 Tr<(N)> 为空操作
      const m4 = parseCore(`
trait Tr<const N: isize> {
  fn f(self, x: isize) -> isize
    requires x >= N
}
struct Bx<const M: isize> { v: isize }
impl<const M: isize> Tr<(M)> for Bx<M> {
  fn f(self, y: isize) -> isize { return y }
}
struct Same<const N: isize> { v: isize }
impl<const N: isize> Tr<(N)> for Same<N> {
  fn f(self, y: isize) -> isize { return y }
}
`);
      const tr4 = m4.items.find((i): i is TraitDecl => i.kind === "TraitDecl")!;
      const impls4 = m4.items.filter((i): i is ImplDecl => i.kind === "ImplDecl");
      const tm4 = tr4.members[0] as FnDecl;
      const opts4a = buildTraitContractRebindOptions({
        traitDecl: tr4,
        traitMember: tm4,
        implFn: impls4[0]!.members[0] as FnDecl,
        implDecl: impls4[0]!,
      });
      assert.equal(opts4a.paramRename?.get("N"), "M", "Tr<(M)> 裸常量形参应归入 paramRename");
      assert.equal(opts4a.constExprSubst, undefined, "Tr<(M)> 不应进入 constExprSubst");
      const req4a = rebindTraitContractExpr(tm4.contracts[0]!.expr, opts4a);
      assert.equal(req4a.kind, "BinaryExpr");
      assert.equal(req4a.right.kind, "IdentExpr");
      assert.equal((req4a.right as Extract<Expr, { kind: "IdentExpr" }>).name, "M");
      assert.equal(
        req4a.right.span.startLine,
        (tm4.contracts[0]!.expr as Extract<Expr, { kind: "BinaryExpr" }>).right.span.startLine,
        "paramRename 路径应保留 Trait 契约处原 span",
      );
      const opts4b = buildTraitContractRebindOptions({
        traitDecl: tr4,
        traitMember: tm4,
        implFn: impls4[1]!.members[0] as FnDecl,
        implDecl: impls4[1]!,
      });
      assert.equal(opts4b.paramRename?.has("N") ?? false, false, "同名 Tr<(N)> 应为空操作");
      assert.equal(opts4b.constExprSubst, undefined, "同名 Tr<(N)> 不应进入 constExprSubst");

      // (e) 记录模式简写 `{ B }` 捕获规避时应保留字段名 B，展开为 `{ B: rb_B_... }`，且 guard is 绑定同样 α-重命名
      const m5 = parseCore(`
enum Boxed { Wrap { B: isize } }
trait Tr {
  fn f<const A: isize>(self, x: Boxed) -> isize
}
struct S { v: isize }
impl Tr for S {
  fn f<const B: isize>(self, x: Boxed) -> isize {
    val _ok: bool = match x {
      Boxed.Wrap { B } -> A < B
    }
    return B
  }
}
`);
      const tr5 = m5.items.find((i): i is TraitDecl => i.kind === "TraitDecl")!;
      const im5 = m5.items.find((i): i is ImplDecl => i.kind === "ImplDecl")!;
      const tm5 = tr5.members[0] as FnDecl;
      const fm5 = im5.members[0] as FnDecl;
      const opts5 = buildTraitContractRebindOptions({ traitDecl: tr5, traitMember: tm5, implFn: fm5, implDecl: im5 });
      const matchStmt5 = fm5.body!.stmts[0]!;
      assert.equal(matchStmt5.kind, "ValStmt");
      const req5 = rebindTraitContractExpr(matchStmt5.value, opts5);
      assert.equal(req5.kind, "MatchExpr");
      const pat5 = req5.arms[0]!.pattern;
      assert.equal(pat5.kind, "PatternVariant");
      assert.equal(pat5.record![0]!.name, "B", "记录模式字段名 B 必须原样保留");
      assert.ok(pat5.record![0]!.pattern !== null && pat5.record![0]!.pattern.kind === "PatternBinding");
      const fresh5 = pat5.record![0]!.pattern.name;
      assert.notEqual(fresh5, "B", "冲突的简写绑定名应改为新名字");
      const armBody5 = req5.arms[0]!.body;
      assert.equal(armBody5.kind, "BinaryExpr");
      assert.equal((armBody5.left as Extract<Expr, { kind: "IdentExpr" }>).name, "B");
      assert.equal((armBody5.right as Extract<Expr, { kind: "IdentExpr" }>).name, fresh5);
    });

    // 8. Trait 级常量单条契约多次引用（字面量/模块常量/关联常量/复合表达式），验证独立子树深拷贝无 GC_EXPR_DUPLICATE_EMIT
    runCase("D496_08_multi_use_const_expr_deep_clone", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `const K: isize = 5

trait Multi<const N: isize> {
  fn check(self, x: isize) -> isize
    requires x >= N && x < N + 10 && x != N + 5
    ensures result >= N
}

trait Prec<const N: isize> {
  fn exact(self, x: isize) -> isize
    requires x == N * 2 - N
}

struct LitS { v: isize }
impl Multi<5> for LitS {
  fn check(self, y: isize) -> isize { return y }
}

struct ModConstS { v: isize }
impl Multi<K> for ModConstS {
  fn check(self, y: isize) -> isize { return y }
}

struct AssocS { v: isize }
impl AssocS {
  const C: isize = 5
}
impl Multi<AssocS.C> for AssocS {
  fn check(self, y: isize) -> isize { return y }
}

struct CompS { v: isize }
impl Multi<(K + 1)> for CompS {
  fn check(self, y: isize) -> isize { return y }
}

struct ExprBx<const M: isize> { v: isize }
impl<const M: isize> Prec<(M + 1)> for ExprBx<M> {
  fn exact(self, y: isize) -> isize { return y }
}

pub fn ok_all_multi() -> isize {
  val a: LitS = LitS { v: 0 }
  val b: ModConstS = ModConstS { v: 0 }
  val c: AssocS = AssocS { v: 0 }
  val d: CompS = CompS { v: 0 }
  val e: ExprBx<7> = ExprBx<7> { v: 0 }
  // 6 + 6 + 6 + 7 + 8 = 33
  return a.check(6) + b.check(6) + c.check(6) + d.check(7) + e.exact(8)
}

pub fn bad_lit_multi() -> isize {
  val a: LitS = LitS { v: 0 }
  return a.check(10)
}

pub fn bad_mod_const_multi() -> isize {
  val b: ModConstS = ModConstS { v: 0 }
  return b.check(10)
}

pub fn bad_assoc_const_multi() -> isize {
  val c: AssocS = AssocS { v: 0 }
  return c.check(10)
}

pub fn bad_comp_const_multi() -> isize {
  val d: CompS = CompS { v: 0 }
  return d.check(11)
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_all_multi: 33n },
        faults: {
          bad_lit_multi: "CONTRACT_VIOLATION",
          bad_mod_const_multi: "CONTRACT_VIOLATION",
          bad_assoc_const_multi: "CONTRACT_VIOLATION",
          bad_comp_const_multi: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 9. 捕获规避全矩阵（val / var+赋值 / match / if is / guard is / for / catch / 闭包形参与捕获项 / 值形参 / 复合实参 impl 形参）
    runCase("D496_09_capture_avoidance_all_binders", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `error E { Fail }

fn fail_e() -> isize ! E { raise E.Fail }

trait ValCap {
  fn f_val<const A: isize>(self) -> isize
    requires if true { val B: isize = 100; A < B } else { false }
}

trait ValCapRev {
  fn f_val_rev<const A: isize>(self) -> isize
    requires if true { val B: isize = 100; A >= B } else { false }
}

trait VarCap {
  fn f_var<const A: isize>(self) -> isize
    requires if true { var B: isize = 50; B = B + 50; A < B } else { false }
}

trait MatchCap {
  fn f_match<const A: isize>(self, o: isize?) -> isize
    requires match o {
      some(B) -> A < B
      none -> false
    }
}

trait IfIsCap {
  fn f_if_is<const A: isize>(self, o: isize?) -> isize
    requires if o is some(B) && B > 50 { A < B } else { false }
}

trait GuardIsCap {
  fn f_guard_is(self, a: isize, o: isize?) -> isize
    requires if true {
      val g = fn[a, o]() -> bool {
        guard o is some(b) else { return false }
        return a < b
      }
      g()
    } else { false }
}

trait ForCap {
  fn f_for<const A: isize>(self) -> isize
    requires if true {
      var seen: bool = false
      for B in 98..101 {
        if A < B { seen = true }
      }
      seen
    } else { false }
}

trait CatchCap {
  fn f_catch<const A: isize>(self) -> isize
    requires if true {
      val v: isize = fail_e() catch B {
        val _: E = B
        100
      }
      A < v
    } else { false }
}

trait ValueParamCap {
  fn f_vparam(self, a: isize) -> isize
    requires if true { val b: isize = 100; a >= b } else { false }
}

trait ValueParamClosureCap {
  fn f_vclosure(self, a: isize) -> isize
    requires if true {
      val cap_init: isize = 100
      val g = fn[a, b = cap_init](b_param: isize) -> bool { return a < b && a < b_param }
      g(50)
    } else { false }
}

trait ValueParamClosureArgCap {
  fn f_vclosure_arg(self, a: isize) -> isize
    requires if true {
      val g = fn[a](b: isize) -> bool { return a < b }
      g(50)
    } else { false }
}

trait CompImplParamCap<const N: isize> {
  fn f_comp(self) -> isize
    requires if true { val M: isize = 100; N < M } else { false }
}

struct S { v: isize }
impl ValCap for S { fn f_val<const B: isize>(self) -> isize { return B } }
impl ValCapRev for S { fn f_val_rev<const B: isize>(self) -> isize { return B } }
impl VarCap for S { fn f_var<const B: isize>(self) -> isize { return B } }
impl MatchCap for S { fn f_match<const B: isize>(self, o: isize?) -> isize { val _: isize? = o; return B } }
impl IfIsCap for S { fn f_if_is<const B: isize>(self, o: isize?) -> isize { val _: isize? = o; return B } }
impl GuardIsCap for S { fn f_guard_is(self, b: isize, o: isize?) -> isize { val _: isize? = o; return b } }
impl ForCap for S { fn f_for<const B: isize>(self) -> isize { return B } }
impl CatchCap for S { fn f_catch<const B: isize>(self) -> isize { return B } }
impl ValueParamCap for S { fn f_vparam(self, b: isize) -> isize { return b } }
impl ValueParamClosureCap for S { fn f_vclosure(self, b: isize) -> isize { return b } }
impl ValueParamClosureArgCap for S { fn f_vclosure_arg(self, b: isize) -> isize { return b } }

struct Bx<const M: isize> { v: isize }
impl<const M: isize> CompImplParamCap<(M + 1)> for Bx<M> { fn f_comp(self) -> isize { return M } }

pub fn ok_captures() -> isize {
  val s: S = S { v: 1 }
  val bx: Bx<7> = Bx<7> { v: 0 }
  val r1: isize = s.f_val<9>()
  val r2: isize = s.f_var<9>()
  val r3: isize = s.f_match<9>(100)
  val r4: isize = s.f_if_is<9>(100)
  val r5: isize = s.f_guard_is(9, 100)
  val r6: isize = s.f_for<9>()
  val r7: isize = s.f_catch<9>()
  val r8: isize = s.f_vparam(120)
  val r9: isize = s.f_vclosure(9)
  val r10: isize = s.f_vclosure_arg(9)
  val r11: isize = bx.f_comp()
  // 9*7 + 120 + 9 + 9 + 7 = 208
  return r1 + r2 + r3 + r4 + r5 + r6 + r7 + r8 + r9 + r10 + r11
}

pub fn bad_val_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_val_rev<9>()
}

pub fn bad_match_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_match<150>(100)
}

pub fn bad_guard_is_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_guard_is(150, 100)
}

pub fn bad_value_param_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_vparam(9)
}

pub fn bad_closure_init_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_vclosure(120)
}

pub fn bad_closure_param_cap() -> isize {
  val s: S = S { v: 1 }
  return s.f_vclosure_arg(120)
}

pub fn bad_comp_param_cap() -> isize {
  val bx: Bx<100> = Bx<100> { v: 0 }
  return bx.f_comp()
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_captures: 208n },
        faults: {
          bad_val_cap: "CONTRACT_VIOLATION",
          bad_match_cap: "CONTRACT_VIOLATION",
          bad_guard_is_cap: "CONTRACT_VIOLATION",
          bad_value_param_cap: "CONTRACT_VIOLATION",
          bad_closure_init_cap: "CONTRACT_VIOLATION",
          bad_closure_param_cap: "CONTRACT_VIOLATION",
          bad_comp_param_cap: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // 10. 非 isize 字面量保型（u8 leading_zeros 在 C99 锁住字面量保型）与替身 ToDyn/IntWiden/WrapNullable 隐式转换链继承
    runCase("D496_10_u8_lit_type_and_coerce_preservation", (dir) => {
      const entry = join(dir, "case.jn");
      writeFileSync(
        entry,
        `const K32: i32 = 5

trait Show32 {
  fn show(self) -> isize
}
impl Show32 for i32 {
  fn show(self) -> isize { return self.as<isize>() }
}

fn use_dyn(d: dyn Show32) -> isize { return d.show() }
fn takes_i64(v: i64) -> bool { return v >= 5 }
fn takes_opt_i32(v: i32?) -> bool { return v is some(n) && n >= 5 }

trait U8Multi<const N: u8> {
  fn f(self, x: u8) -> u8
    requires x >= N && x <= N + 10 && x != N + 5
    ensures result >= N
}

trait CoerceConst<const N: i32> {
  fn g(self, x: i64) -> i64
    requires use_dyn(N) == 5 && takes_i64(N) && takes_opt_i32(N) && x >= N
}

struct S { v: isize }
impl U8Multi<5> for S {
  fn f(self, y: u8) -> u8 { return y }
}
impl CoerceConst<K32> for S {
  fn g(self, y: i64) -> i64 { return y }
}

pub fn ok_typed_and_coerced() -> isize {
  val s: S = S { v: 0 }
  val a: u8 = s.f(8)
  val b: i64 = s.g(9)
  return a.as<isize>() + b.as<isize>()
}

pub fn bad_u8_req() -> isize {
  val s: S = S { v: 0 }
  return s.f(10).as<isize>()
}

pub fn bad_coerce_req() -> isize {
  val s: S = S { v: 0 }
  return s.g(3).as<isize>()
}
`,
      );
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_typed_and_coerced: 17n },
        faults: {
          bad_u8_req: "CONTRACT_VIOLATION",
          bad_coerce_req: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });

      // 专项锁住非 isize 整数字面量替身保留原 const 形参类型（u8.leading_zeros() == 5，而非 isize 的 61）
      const litTyFile = join(dir, "u8_lz.jn");
      writeFileSync(
        litTyFile,
        `trait U8Bits<const N: u8> {
  fn f(self, x: u8) -> u8
    requires N.leading_zeros() == 5 && x >= N
}
struct S { v: isize }
impl U8Bits<5> for S {
  fn f(self, y: u8) -> u8 { return y }
}
pub fn ok_u8_lz() -> isize {
  val s: S = S { v: 0 }
  return s.f(8).as<isize>()
}
`,
      );
      const pLz = prepareCheckedCoreProgram(litTyFile, { targetPtrBytes: 8 });
      assert.equal(pLz.totalErrors, 0, `u8_lz 前置 check 报错：\n${formatCheckDiags(pLz)}`);
      const genLz = generateC99Program(
        {
          files: pLz.coreFiles,
          blueprintFiles: pLz.blueprintFiles,
          entryBlueprintFiles: pLz.entryBlueprintFiles,
          entryFile: litTyFile,
          targetPtrBytes: 8,
        },
        { entryMode: { kind: "fn", fnName: "ok_u8_lz" }, auditAlloc: true },
      );
      const exeExt = process.platform === "win32" ? ".exe" : "";
      const bLz = buildC99Binary(genLz, { outputPath: join(dir, `bin_u8_lz${exeExt}`), cacheDir: sharedCache });
      const rLz = runC99Binary(bLz.binaryPath, { auditAlloc: true });
      assert.equal(rLz.exitCode, 0, `C99 u8_lz 失败：stdout=${rLz.stdout} stderr=${rLz.stderr}`);
      assert.equal(rLz.stdout.trim(), "8");
      assert.equal(rLz.auditLiveAllocs, 0);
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
