// ============================================================================
// tests/c99/d516_trait_contract_const_shadow_tests —— D516：双后端带 declKey 的 IdentExpr 优先按声明身份求值
//
// 依据：docs/handoff/T-20261218-d516-trait-contract-const-shadow.md §2；
//       docs/ledger/compiler.md#d516。
// 覆盖：
//   1. F01/F03/F04：跨模块 Trait 契约引用 pub const LIM，impl 级 const LIM 同名遮蔽（合法放行/违约必拦/改名对照 + 32 位生成）；
//   2. F02：跨模块 Trait 契约引用 pub const LIM，impl 方法值形参改名为 LIM（合法放行/违约必拦）；
//   3. B01/B02：跨模块 Trait 契约引用 pub const LIM，方法级 const LIM 同名遮蔽（合法放行/违约必拦）；
//   4. 跨模块 requires + ensures 契约，同时被 impl 级 const / 方法级 const / 值形参 / 函数体内块级 val LIM 遮蔽；
//   5. 同一条契约同时含带 declKey 模块常量 LIM 与经 rebindTraitContractExpr 改名生成的无 declKey impl 形参 LIM；
//   6. 同根路径锁：Trait 契约调用模块函数 check_ok(a) 与模块类型关联常量 Cfg.LIM，被 impl 侧同名形参 check_ok / Cfg 遮蔽；
//   7. 非 isize 标量模块常量（u8）被同名 isize 形参遮蔽 + sema/const_eval.ts declKey 优先单测；
//   8. 反向健全性锁：正常跨作用域局部遮蔽（块内 val 遮蔽外层 val/形参、未导入同名模块常量时的本地 val/形参）仍返回局部绑定值；
//   9. AST 级不变量锁：rebindTraitContractExpr 不擦除带 declKey 节点且不误替换，无 declKey 同名形参照常重绑定。
//
// 既可独立运行：`cd compiler && node tests/c99/d516_trait_contract_const_shadow_tests.ts`
// 亦导出 `runD516TraitContractConstShadowTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T28）。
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
import type { ConstDecl, Expr, IdentExpr } from "../../src/core/ast.ts";
import type { SourceSpan } from "../../src/frontend/span.ts";
import { evalConstExpr, evalConstIntExpr } from "../../src/sema/const_eval.ts";
import { rebindTraitContractExpr } from "../../src/sema/type_subst.ts";
import { defaultC99TestCacheDir } from "./test_cache.ts";

export interface D516TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

const FAKE_SPAN: SourceSpan = { file: "<d516_unit>", startLine: 1, startCol: 1, endLine: 1, endCol: 2 };

function formatCheckDiags(prepared: ReturnType<typeof prepareCheckedCoreProgram>): string {
  const lines: string[] = [];
  for (const r of prepared.checks) {
    for (const fd of r.current.fenceDiags) lines.push(`[fence] ${fd.file}:${fd.line} ${fd.message}`);
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) {
        lines.push(`${r.file}:${d.span.startLine}:${d.span.startCol} ${d.code ?? ""} ${d.message}`);
      }
    }
    for (const p of r.paired) {
      lines.push(`${p.diag.span.file}:${p.diag.span.startLine} ${p.diag.code ?? ""} ${p.diag.message}`);
    }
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

function writePkgFiles(dir: string, files: Readonly<Record<string, string>>): string {
  writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(dir, rel), content);
  }
  return join(dir, "main.jn");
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
  assert.equal(
    run.exitCode,
    expectedExit,
    `C99 all_fns 退出码 ${run.exitCode}（期望 ${expectedExit}）：stdout=${run.stdout} stderr=${run.stderr}`,
  );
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

export function runD516TraitContractConstShadowTests(quiet = false): D516TestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  if (tc === null) {
    if (!quiet) console.log("SKIP d516_trait_contract_const_shadow_tests：未检测到可用 C99 编译器");
    return { passed: 0, failed: 0, total: 0, elapsedMs: Date.now() - t0 };
  }

  const root = mkdtempSync(join(tmpdir(), "jenny_d516_const_shadow_"));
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
    // T1: F01 / F03 / F04 —— impl 级 const LIM 与跨模块 Trait 契约引用的 pub const LIM 同名（含 32 位代码生成）
    runCase("D516_01_F01_F03_F04_impl_const_param_shadow", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: isize = 5\npub trait TrGt { fn gt(self, a: isize) -> isize requires a > LIM }\npub trait TrLe { fn le(self, a: isize) -> isize requires a <= LIM }\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{TrGt, TrLe}

struct Bx<const LIM: isize> { v: isize }
struct Ctrl<const Z: isize> { v: isize }

impl<const LIM: isize> TrGt for Bx<LIM> {
  fn gt(self, a: isize) -> isize { return a + LIM }
}
impl<const LIM: isize> TrLe for Bx<LIM> {
  fn le(self, a: isize) -> isize { return a }
}
impl<const Z: isize> TrLe for Ctrl<Z> {
  fn le(self, a: isize) -> isize { return a }
}

fn ok_f01() -> isize {
  val b: Bx<50> = Bx<50> { v: 0 }
  return b.gt(9)
}

fn bad_f01() -> isize {
  val b: Bx<1> = Bx<1> { v: 0 }
  return b.gt(5)
}

fn bad_f03() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.le(100)
}

fn ok_f03() -> isize {
  val b: Bx<1> = Bx<1> { v: 0 }
  return b.le(5)
}

fn bad_f04_ctrl() -> isize {
  val c: Ctrl<500> = Ctrl<500> { v: 0 }
  return c.le(100)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_f01: 59n, ok_f03: 5n },
        faults: {
          bad_f01: "CONTRACT_VIOLATION",
          bad_f03: "CONTRACT_VIOLATION",
          bad_f04_ctrl: "CONTRACT_VIOLATION",
        },
        checkBits32Codegen: true,
      });
    });

    // T2: F02 —— 方法值形参改名为 LIM 遮蔽跨模块 Trait 契约中的 pub const LIM
    runCase("D516_02_F02_value_param_shadow", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: isize = 5\npub trait TrGt { fn gt(self, a: isize) -> isize requires a > LIM }\npub trait TrLe { fn le(self, a: isize) -> isize requires a <= LIM }\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{TrGt, TrLe}

struct S { v: isize }

impl TrGt for S {
  fn gt(self, LIM: isize) -> isize { return LIM }
}
impl TrLe for S {
  fn le(self, LIM: isize) -> isize { return LIM }
}

fn ok_f02_gt() -> isize {
  val s: S = S { v: 1 }
  return s.gt(9)
}

fn bad_f02_gt() -> isize {
  val s: S = S { v: 1 }
  return s.gt(5)
}

fn ok_f02_le() -> isize {
  val s: S = S { v: 1 }
  return s.le(5)
}

fn bad_f02_le() -> isize {
  val s: S = S { v: 1 }
  return s.le(100)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_f02_gt: 9n, ok_f02_le: 5n },
        faults: {
          bad_f02_gt: "CONTRACT_VIOLATION",
          bad_f02_le: "CONTRACT_VIOLATION",
        },
      });
    });

    // T3: B01 / B02 —— 方法级 const 形参命名为 LIM 遮蔽跨模块 Trait 契约中的 pub const LIM
    runCase("D516_03_B01_B02_method_const_param_shadow", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: isize = 5\npub trait Tr { fn f<const A: isize>(self) -> isize requires A > LIM\n  fn g<const A: isize>(self) -> isize requires A <= LIM }\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{Tr}

struct S { v: isize }

impl Tr for S {
  fn f<const LIM: isize>(self) -> isize { return LIM }
  fn g<const LIM: isize>(self) -> isize { return LIM }
}

fn ok_b01() -> isize {
  val s: S = S { v: 1 }
  return s.f<9>()
}

fn bad_b02() -> isize {
  val s: S = S { v: 1 }
  return s.f<5>()
}

fn ok_le() -> isize {
  val s: S = S { v: 1 }
  return s.g<5>()
}

fn bad_le() -> isize {
  val s: S = S { v: 1 }
  return s.g<100>()
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_b01: 9n, ok_le: 5n },
        faults: {
          bad_b02: "CONTRACT_VIOLATION",
          bad_le: "CONTRACT_VIOLATION",
        },
      });
    });

    // T4: 跨模块 requires + ensures 同时被 impl 级 const / 方法级 const / 值形参 / 函数体内同名 val 遮蔽
    runCase("D516_04_ensures_and_local_val_shadow", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: isize = 5\npub trait TrEns {\n  fn by_impl(self, x: isize) -> isize requires x <= LIM ensures result <= LIM\n  fn by_local(self, x: isize) -> isize requires x <= LIM ensures result <= LIM\n  fn by_method<const A: isize>(self, x: isize) -> isize requires x <= LIM ensures result <= LIM + A\n}\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{TrEns}

struct Bx<const LIM: isize> { delta: isize }

impl<const LIM: isize> TrEns for Bx<LIM> {
  fn by_impl(self, x: isize) -> isize {
    return x + self.delta
  }
  fn by_local(self, x: isize) -> isize {
    if true {
      val LIM: isize = 999
      val _u: isize = LIM
      return x + self.delta
    }
    return 0
  }
  fn by_method<const A: isize>(self, x: isize) -> isize {
    return x + self.delta
  }
}

struct S { delta: isize }
impl TrEns for S {
  fn by_impl(self, LIM: isize) -> isize {
    return LIM + self.delta
  }
  fn by_local(self, x: isize) -> isize {
    val LIM: isize = 999
    val _u: isize = LIM
    return x + self.delta
  }
  fn by_method<const LIM: isize>(self, x: isize) -> isize {
    return x + self.delta
  }
}

fn ok_ens_impl() -> isize {
  val b: Bx<500> = Bx<500> { delta: 1 }
  return b.by_impl(4)
}

fn bad_ens_impl() -> isize {
  val b: Bx<500> = Bx<500> { delta: 2 }
  return b.by_impl(4)
}

fn ok_ens_local() -> isize {
  val b: Bx<500> = Bx<500> { delta: 1 }
  return b.by_local(4)
}

fn bad_ens_local() -> isize {
  val b: Bx<500> = Bx<500> { delta: 2 }
  return b.by_local(4)
}

fn ok_ens_val_param() -> isize {
  val s: S = S { delta: 0 }
  return s.by_impl(5)
}

fn bad_ens_val_param() -> isize {
  val s: S = S { delta: 1 }
  return s.by_impl(5)
}

fn ok_ens_method_const() -> isize {
  val s: S = S { delta: 1 }
  return s.by_method<2>(5)
}

fn bad_ens_method_const() -> isize {
  val s: S = S { delta: 4 }
  return s.by_method<2>(5)
}

fn bad_ens_fn_body_val() -> isize {
  val s: S = S { delta: 2 }
  return s.by_local(4)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: {
          ok_ens_impl: 5n,
          ok_ens_local: 5n,
          ok_ens_val_param: 5n,
          ok_ens_method_const: 6n,
        },
        faults: {
          bad_ens_impl: "CONTRACT_VIOLATION",
          bad_ens_local: "CONTRACT_VIOLATION",
          bad_ens_val_param: "CONTRACT_VIOLATION",
          bad_ens_method_const: "CONTRACT_VIOLATION",
          bad_ens_fn_body_val: "CONTRACT_VIOLATION",
        },
      });
    });

    // T5: 同一条契约经重绑定后同时包含带 declKey 模块常量 LIM(=5) 与无 declKey 的 impl 常量形参 LIM(=2)
    runCase("D516_05_same_contract_module_const_and_rebound_param_same_name", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: isize = 5\npub trait RangeCheck<const LOW: isize> {\n  fn chk(self, x: isize) -> isize requires x >= LOW && x <= LIM ensures result == x\n}\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{RangeCheck}

struct Bx<const LIM: isize> { v: isize }

impl<const LIM: isize> RangeCheck<LIM> for Bx<LIM> {
  fn chk(self, x: isize) -> isize { return x }
}

fn ok_in_range() -> isize {
  val b: Bx<2> = Bx<2> { v: 0 }
  return b.chk(3)
}

fn bad_below_param() -> isize {
  val b: Bx<2> = Bx<2> { v: 0 }
  return b.chk(1)
}

fn bad_above_mod_const() -> isize {
  val b: Bx<2> = Bx<2> { v: 0 }
  return b.chk(6)
}

fn bad_param_larger_than_mod_const() -> isize {
  val b: Bx<100> = Bx<100> { v: 0 }
  return b.chk(50)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_in_range: 3n },
        faults: {
          bad_below_param: "CONTRACT_VIOLATION",
          bad_above_mod_const: "CONTRACT_VIOLATION",
          bad_param_larger_than_mod_const: "CONTRACT_VIOLATION",
        },
      });
    });

    // T6: 同根路径锁 —— Trait 契约调用模块函数 check_ok(a) / 泛型模块函数 check_gen<bool>(a, true) 与关联常量 Cfg.LIM，被 impl 侧同名形参遮蔽
    runCase("D516_06_contract_mod_fn_and_assoc_const_shadowed", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub struct Cfg {\n  pub const LIM: isize = 5\n  pub dummy: isize,\n}\npub fn check_ok(v: isize) -> bool\npub fn check_gen<T>(v: isize, tag: T) -> bool\npub trait Tr {\n  fn by_fn(self, a: isize) -> isize requires check_ok(a)\n  fn by_gen_fn(self, a: isize) -> isize requires check_gen<bool>(a, true)\n  fn by_cfg(self, a: isize) -> isize requires a <= Cfg.LIM\n}\n```\n",
        "m.jn": "module m\n\npub fn check_ok(v: isize) -> bool { return v <= 5 }\npub fn check_gen<T>(v: isize, tag: T) -> bool { return v <= 5 }\n",
        "main.jn": `import m.{Tr}

struct Bx<const Cfg: isize> { v: isize }

impl<const Cfg: isize> Tr for Bx<Cfg> {
  fn by_fn(self, check_ok: isize) -> isize { return check_ok }
  fn by_gen_fn(self, check_gen: isize) -> isize { return check_gen }
  fn by_cfg(self, a: isize) -> isize { return a }
}

struct S { v: isize }
impl Tr for S {
  fn by_fn(self, a: isize) -> isize { return a }
  fn by_gen_fn(self, a: isize) -> isize { return a }
  fn by_cfg(self, Cfg: isize) -> isize { return Cfg }
}

fn ok_fn_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_fn(4)
}

fn bad_fn_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_fn(9)
}

fn ok_gen_fn_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_gen_fn(5)
}

fn bad_gen_fn_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_gen_fn(8)
}

fn ok_cfg_const_param_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_cfg(5)
}

fn bad_cfg_const_param_shadow() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.by_cfg(100)
}

fn ok_cfg_val_param_shadow() -> isize {
  val s: S = S { v: 0 }
  return s.by_cfg(5)
}

fn bad_cfg_val_param_shadow() -> isize {
  val s: S = S { v: 0 }
  return s.by_cfg(100)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: {
          ok_fn_shadow: 4n,
          ok_gen_fn_shadow: 5n,
          ok_cfg_const_param_shadow: 5n,
          ok_cfg_val_param_shadow: 5n,
        },
        faults: {
          bad_fn_shadow: "CONTRACT_VIOLATION",
          bad_gen_fn_shadow: "CONTRACT_VIOLATION",
          bad_cfg_const_param_shadow: "CONTRACT_VIOLATION",
          bad_cfg_val_param_shadow: "CONTRACT_VIOLATION",
        },
      });
    });

    // T7: 非 isize 标量模块常量（u8）被同名 isize 形参遮蔽 + sema/const_eval.ts declKey 优先单测
    runCase("D516_07_non_isize_scalar_const_and_const_eval_unit", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const LIM: u8 = 5\npub trait TrU8 { fn f(self, a: u8) -> u8 requires a <= LIM }\n```\n",
        "m.jn": "module m\n",
        "main.jn": `import m.{TrU8}

struct Bx<const LIM: isize> { v: isize }

impl<const LIM: isize> TrU8 for Bx<LIM> {
  fn f(self, a: u8) -> u8 { return a }
}

fn ok_u8() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.f(5).as<isize>()
}

fn bad_u8() -> isize {
  val b: Bx<500> = Bx<500> { v: 0 }
  return b.f(10).as<isize>()
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: { ok_u8: 5n },
        faults: { bad_u8: "CONTRACT_VIOLATION" },
      });

      // sema/const_eval.ts 单测：带 declKey 的 IdentExpr 必须优先查 lookupTopConst，不被 resolveConstParam 劫持
      const modConstDecl: ConstDecl = {
        kind: "ConstDecl",
        vis: "pub",
        attrs: [],
        name: "LIM",
        type: { kind: "TypeName", path: ["isize"], segArgs: [[]], span: FAKE_SPAN },
        value: { kind: "LiteralExpr", litKind: "int", value: "5", span: FAKE_SPAN },
        span: FAKE_SPAN,
      };
      const stampedExpr: IdentExpr = {
        kind: "IdentExpr",
        name: "LIM",
        declKey: "m:LIM",
        span: FAKE_SPAN,
      };
      const unstampedExpr: IdentExpr = {
        kind: "IdentExpr",
        name: "LIM",
        span: FAKE_SPAN,
      };
      const paramExpr: Expr = { kind: "LiteralExpr", litKind: "int", value: "500", span: FAKE_SPAN };
      const intEnv = {
        targetPtrBytes: 8 as const,
        typeAliases: new Map(),
        resolveConstParam: (name: string) => (name === "LIM" ? { kind: "expr" as const, expr: paramExpr } : null),
        lookupTopConst: (dk: string | undefined, bare: string) =>
          dk === "m:LIM" || (dk === undefined && bare === "LIM") ? { cycleKey: "const:m:LIM", decl: modConstDecl } : null,
      };
      const rStamped = evalConstIntExpr(stampedExpr, intEnv, "isize");
      assert.notEqual(rStamped.kind, "err", "evalConstIntExpr(stamped) 应成功");
      if (rStamped.kind !== "err") assert.equal(rStamped.v, 5n, "带 declKey 的 IdentExpr 应取模块常量 5，而非同名形参 500");

      const rUnstamped = evalConstIntExpr(unstampedExpr, intEnv, "isize");
      assert.notEqual(rUnstamped.kind, "err", "evalConstIntExpr(unstamped) 应成功");
      if (rUnstamped.kind !== "err") assert.equal(rUnstamped.v, 500n, "无 declKey 的 IdentExpr 应取活动常量形参 500");

      const rvStamped = evalConstExpr(stampedExpr, intEnv, modConstDecl.type);
      assert.equal(rvStamped.kind, "ok", "evalConstExpr(stamped) 应成功");
      if (rvStamped.kind === "ok" && rvStamped.val.kind === "int") {
        assert.equal(rvStamped.val.v, 5n, "evalConstExpr 带 declKey 应取模块常量 5");
      } else {
        assert.fail("evalConstExpr(stamped) 应返回 int 常量");
      }

      const rvUnstamped = evalConstExpr(unstampedExpr, intEnv, modConstDecl.type);
      assert.equal(rvUnstamped.kind, "ok", "evalConstExpr(unstamped) 应成功");
      if (rvUnstamped.kind === "ok" && rvUnstamped.val.kind === "int") {
        assert.equal(rvUnstamped.val.v, 500n, "evalConstExpr 无 declKey 应取活动常量形参 500");
      } else {
        assert.fail("evalConstExpr(unstamped) 应返回 int 常量");
      }
    });

    // T8: 反向健全性锁 —— 正常局部遮蔽语义不被破坏（未导入同名常量时本地 val/形参、跨块局部 val 遮蔽）
    runCase("D516_08_reverse_soundness_legit_local_shadow", (dir) => {
      const entry = writePkgFiles(dir, {
        "m.jni": "```jenny_decl\nmodule m\n\npub const X: isize = 1\npub fn m_x() -> isize\n```\n",
        "m.jn": "module m\n\npub fn m_x() -> isize { return X }\n",
        "main.jn": `import m.{m_x}

fn local_val_same_name_as_other_mod_const() -> isize {
  val X: isize = 2
  return X
}

fn block_shadow_outer_local() -> isize {
  val X: isize = 10
  val inner: isize = if true {
    val X: isize = 20
    X
  } else {
    0
  }
  return inner + X + m_x()
}

fn param_shadowed_by_inner_block(X: isize) -> isize {
  val inner: isize = if true {
    val X: isize = 7
    X
  } else {
    0
  }
  return inner * 10 + X
}

fn test_param_shadow() -> isize {
  return param_shadowed_by_inner_block(3)
}
`,
      });
      runDualSuite(dir, sharedCache, entry, {
        okInts: {
          local_val_same_name_as_other_mod_const: 2n,
          block_shadow_outer_local: 31n,
          test_param_shadow: 73n,
        },
      });
    });

    // T9: AST 级不变量锁 —— rebindTraitContractExpr 保留带 declKey 节点身份不被形参替换
    runCase("D516_09_rebind_declkey_unit_invariants", () => {
      const stampedLim: IdentExpr = { kind: "IdentExpr", name: "LIM", declKey: "m:LIM", span: FAKE_SPAN };
      const paramA: IdentExpr = { kind: "IdentExpr", name: "A", span: FAKE_SPAN };
      const condExpr: Expr = {
        kind: "BinaryExpr",
        op: "&&",
        left: {
          kind: "BinaryExpr",
          op: ">=",
          left: { kind: "IdentExpr", name: "x", span: FAKE_SPAN },
          right: paramA,
          span: FAKE_SPAN,
        },
        right: {
          kind: "BinaryExpr",
          op: "<=",
          left: { kind: "IdentExpr", name: "x", span: FAKE_SPAN },
          right: stampedLim,
          span: FAKE_SPAN,
        },
        span: FAKE_SPAN,
      };
      const rebound = rebindTraitContractExpr(condExpr, {
        paramRename: new Map([
          ["A", "LIM"],
          ["LIM", "SHOULD_NOT_REPLACE_STAMPED"],
        ]),
      });
      assert.equal(rebound.kind, "BinaryExpr");
      if (rebound.kind === "BinaryExpr") {
        assert.equal(rebound.left.kind, "BinaryExpr");
        assert.equal(rebound.right.kind, "BinaryExpr");
        if (rebound.left.kind === "BinaryExpr" && rebound.right.kind === "BinaryExpr") {
          const lhsParam = rebound.left.right;
          const rhsConst = rebound.right.right;
          assert.equal(lhsParam.kind, "IdentExpr");
          assert.equal(rhsConst.kind, "IdentExpr");
          if (lhsParam.kind === "IdentExpr" && rhsConst.kind === "IdentExpr") {
            assert.equal(lhsParam.name, "LIM", "无 declKey 的 Trait 形参 A 应重命名为 LIM");
            assert.equal(lhsParam.declKey, undefined, "重命名后的形参不应携带 declKey");
            assert.equal(rhsConst.name, "LIM", "带 declKey 的模块常量 LIM 不应被 paramRename 替换");
            assert.equal(rhsConst.declKey, "m:LIM", "带 declKey 的模块常量必须完整保留 declKey");
          }
        }
      }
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
    console.log(`d516_trait_contract_const_shadow_tests：${passed} / ${results.length} 通过（${elapsedMs}ms）`);
  }
  return { passed, failed, total: results.length, elapsedMs };
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const s = runD516TraitContractConstShadowTests(false);
  if (s.failed > 0) process.exit(1);
}
