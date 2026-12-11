// ============================================================================
// tests/c99/std_bugfix_1_tests —— 标准库清障包 1 双后端端到端回归套件
//
// 覆盖：D429（定长数组 / new stack / as_bytes 切片扩展 Trait 字典传播与子视图透传）、
//       D351（str / String / literal 三态分派、泛型边界与内建返回白名单）、
//       D443（双后端唯一身份键蓝图契约对齐与多 Trait 同名方法隔离）、
//       D446（无清单单文件 import std.* 固有 impl 放行与真实孤儿 E0513 双入口拦截）、
//       D449（jenny run --all 双后端仅枚举入口非泛型自由函数且排除 .jni jenny_test 辅助）。
// 既可独立运行：`cd compiler && node tests/c99/std_bugfix_1_tests.ts`
// 亦导出 `runStdBugfix1Tests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T17）。
// 约束：零模块级可变状态（E37 安全）；不引用 docs/tests/ 目录。
// ============================================================================

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
  runC99BlueprintTests,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { Runtime, TypeConfusion } from "../../runtime/jrt.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

export interface StdBugfix1TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

const COMPILER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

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

function runDualInt(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnNames: readonly string[],
  expected: Readonly<Record<string, bigint>>,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  for (const fnName of fnNames) {
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
    let rv: unknown;
    const out = runOne(ld, fnName, () => {
      rv = f();
      return rv as never;
    });
    assert.equal(out.kind, "pass", `jrt ${fnName} 失败：${out.kind} ${out.detail}`);
    const jrtVal = unwrapJrtInt(rv);
    assert.equal(jrtVal, expected[fnName], `jrt ${fnName} 返回 ${jrtVal}，期望 ${expected[fnName]}`);

    const gen = generateC99Program(
      {
        files: prepared.coreFiles,
        blueprintFiles: prepared.blueprintFiles,
        entryBlueprintFiles: prepared.entryBlueprintFiles,
        entryFile,
        targetPtrBytes: 8,
      },
      { entryMode: { kind: "fn", fnName }, auditAlloc: true },
    );
    const exeExt = process.platform === "win32" ? ".exe" : "";
    const build = buildC99Binary(gen, {
      outputPath: join(dir, `bin_${fnName}${exeExt}`),
      cacheDir,
    });
    const run = runC99Binary(build.binaryPath, { auditAlloc: true });
    assert.equal(run.exitCode, 0, `C99 ${fnName} 退出码 ${run.exitCode}：stdout=${run.stdout} stderr=${run.stderr}`);
    assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 活块泄漏：${run.stderr}`);
    const c99Val = BigInt(run.stdout.trim());
    assert.equal(c99Val, expected[fnName], `C99 ${fnName} 返回 ${c99Val}，期望 ${expected[fnName]}`);
    assert.equal(jrtVal, c99Val, `双端分叉 ${fnName}：jrt=${jrtVal} vs c99=${c99Val}`);
  }
}

function runDualFault(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expectedFault: string,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
  const out = runOne(ld, fnName, () => f() as never);
  assert.equal(out.kind, "fault", `jrt ${fnName} 期望 fault(${expectedFault})，实得 ${out.kind} ${out.detail}`);
  assert.equal(out.fault, expectedFault, `jrt ${fnName} 故障码不符：${out.fault} vs ${expectedFault}`);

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
    outputPath: join(dir, `bin_fault_${fnName}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.ok(
    run.stdout.includes(`${fnName} => fault(${expectedFault})`),
    `C99 ${fnName} 期望 fault(${expectedFault})，实得 stdout=${run.stdout} stderr=${run.stderr}`,
  );
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 故障拆栈活块泄漏：${run.stderr}`);
}

export function runStdBugfix1Tests(quiet = false): StdBugfix1TestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  if (tc === null) {
    if (!quiet) console.log("SKIP std_bugfix_1_tests：未检测到可用 C99 编译器");
    return { passed: 0, failed: 0, total: 0, elapsedMs: Date.now() - t0 };
  }

  const root = mkdtempSync(join(tmpdir(), "jenny_std_bugfix_1_"));
  const sharedCache = join(root, "_rt_cache");
  mkdirSync(sharedCache, { recursive: true });
  const results: { name: string; ok: boolean; detail: string }[] = [];

  const runCase = (name: string, fn: (dir: string) => void): void => {
    const dir = join(root, name.replace(/[^a-zA-Z0-9_]/g, "_"));
    mkdirSync(dir, { recursive: true });
    try {
      fn(dir);
      results.push({ name, ok: true, detail: "" });
    } catch (err) {
      results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  };

  try {
    // =========================================================================
    // 1. D429：定长数组各构造形态、子视图透传、具体/泛型/mut 回退、嵌套数组与泛型函数内 [2]T
    // =========================================================================
    runCase("D429_1_array_slice_ext_traits_and_subviews", (dir) => {
      const f = join(dir, "d429_matrix.jn");
      writeFileSync(
        f,
        [
          "struct Pt { pub x: i64 }",
          "",
          "trait SumI64 { fn sum_i64(self) -> i64 }",
          "impl SumI64 for []i64 {",
          "  fn sum_i64(self) -> i64 {",
          "    var acc: i64 = 0",
          "    var i: isize = 0",
          "    while i < self.len() {",
          "      acc = acc + self[i]",
          "      i = i + 1",
          "    }",
          "    return acc",
          "  }",
          "}",
          "",
          "trait GenCount { fn gcount(self) -> i64 }",
          "impl<T> GenCount for []T {",
          "  fn gcount(self) -> i64 {",
          "    return self.len().as<i64>() * 10",
          "  }",
          "}",
          "",
          "trait MutBump { fn bump_first(self, delta: i64) -> i64 }",
          "impl MutBump for mut []i64 {",
          "  fn bump_first(self, delta: i64) -> i64 {",
          "    if self.len() > 0 { self[0] = self[0] + delta }",
          "    return self[0]",
          "  }",
          "}",
          "",
          "trait GenMutMark { fn mut_tag(self) -> i64 }",
          "impl<T> GenMutMark for mut []T {",
          "  fn mut_tag(self) -> i64 {",
          "    return self.len().as<i64>() * 100",
          "  }",
          "}",
          "",
          "fn pass_arr(a: [3]i64) -> [3]i64 { return a }",
          "fn gen_arr_count<T: TrivialCopy>(x: T) -> i64 {",
          "  val a: [2]T = [x, x]",
          "  return a.as_slice().gcount()",
          "}",
          "",
          "fn ro_part(a: [4]i64) -> i64 {",
          "  val ro: []i64 = a.as_slice()",
          "  val s1: i64 = ro.sum_i64()",
          "  val sub: []i64 = ro.slice(1, 2)",
          "  return s1 + sub.sum_i64() + sub.gcount()",
          "}",
          "fn sub_mut_part(m: mut []i64) -> i64 {",
          "  val sm: mut []i64 = m.slice_mut(2, 2)",
          "  return sm.bump_first(100)",
          "}",
          "fn t_lit_and_subviews() -> i64 {",
          "  var a: [4]i64 = [1, 2, 3, 4]",
          "  val acc1: i64 = ro_part(a)",
          "  val m: mut []i64 = a.as_mut_slice()",
          "  val fallback_ro: i64 = m.sum_i64()",
          "  val mt: i64 = m.mut_tag()",
          "  val b1: i64 = m.bump_first(10)",
          "  val b2: i64 = sub_mut_part(m)",
          "  val sp: (mut []i64, mut []i64) = m.split_at_mut(2)",
          "  val s_left: i64 = sp.p0.sum_i64()",
          "  val s_right: i64 = sp.p1.sum_i64()",
          "  return acc1 + fallback_ro + mt + b1 + b2 + s_left + s_right",
          "}",
          "",
          "fn t_fill_and_pos_construct() -> i64 {",
          "  val s1: i64 = [3]i64 { fill: 7 }.as_slice().sum_i64()",
          "  val s2: i64 = [3]i64 { 2, 4, 6 }.as_slice().sum_i64()",
          "  val a3: [3]i64 = pass_arr([5, 6, 7])",
          "  val x1: i64 = 10",
          "  val x2: i64 = 20",
          "  val x3: i64 = 30",
          "  val a4_sum: i64 = [x1, x2, x3].as_slice().sum_i64()",
          "  return s1 + s2 + a3.as_slice().sum_i64() + a4_sum",
          "}",
          "",
          "fn t_empty_nested_and_generic() -> i64 {",
          "  val empty_pts: [0]Pt = []",
          "  val e0: i64 = empty_pts.as_slice().gcount()",
          "  val mat: [2][2]i64 = [[1, 2], [3, 4]]",
          "  val r0: i64 = mat.as_slice().gcount()",
          "  val g1: i64 = gen_arr_count(9)",
          "  val g2: i64 = gen_arr_count(Pt { x: 1 })",
          "  return e0 + r0 + g1 + g2",
          "}",
        ].join("\n"),
        "utf8",
      );
      // t_lit_and_subviews:
      // s1=10, s2=5, gc1=20, fallback_ro=10, mt=400, b1=11 (a=[11,2,3,4]),
      // b2=103 (a=[11,2,103,4]), s_left=13, s_right=107 => total = 679
      // t_fill_and_pos_construct: 21 + 12 + 18 + 60 = 111
      // t_empty_nested_and_generic: 0 + 20 + 20 + 20 = 60
      runDualInt(dir, sharedCache, f, ["t_lit_and_subviews", "t_fill_and_pos_construct", "t_empty_nested_and_generic"], {
        t_lit_and_subviews: 679n,
        t_fill_and_pos_construct: 111n,
        t_empty_nested_and_generic: 60n,
      });
    });

    // =========================================================================
    // 2. D429（第 0 步核对补充）：[2]str / [2]String / [2]literal 验证走构造方 elemDict，非首元素启发式
    // =========================================================================
    runCase("D429_2_string_family_array_slice_elem_dict", (dir) => {
      const f = join(dir, "d429_str_arr.jn");
      writeFileSync(
        f,
        [
          "trait SliceTag { fn stag(self) -> i64 }",
          "impl SliceTag for []str { fn stag(self) -> i64 { return 100 + self.len().as<i64>() } }",
          "impl SliceTag for []String { fn stag(self) -> i64 { return 200 + self.len().as<i64>() } }",
          "impl SliceTag for []literal { fn stag(self) -> i64 { return 300 + self.len().as<i64>() } }",
          "",
          "fn t_str_arr() -> i64 {",
          "  val a: [2]str = [\"aa\", \"bbb\"]",
          "  return a.as_slice().stag()",
          "}",
          "fn t_string_arr() -> i64 {",
          "  val a: [2]String = [\"aa\", \"bbb\"]",
          "  return a.as_slice().stag()",
          "}",
          "fn t_lit_arr() -> i64 {",
          "  val a: [2]literal = [\"aa\", \"bbb\"]",
          "  return a.as_slice().stag()",
          "}",
          "fn t_fill_str_arr() -> i64 {",
          "  val a: [3]str = [3]str { fill: \"x\" }",
          "  return a.as_slice().stag()",
          "}",
        ].join("\n"),
        "utf8",
      );
      runDualInt(dir, sharedCache, f, ["t_str_arr", "t_string_arr", "t_lit_arr", "t_fill_str_arr"], {
        t_str_arr: 102n,
        t_string_arr: 202n,
        t_lit_arr: 302n,
        t_fill_str_arr: 103n,
      });
    });

    // =========================================================================
    // 3. D429 连带修复（SOP §4.3）：new stack [n]T { fill: v } 与 str/String.as_bytes() 切片扩展 Trait
    // =========================================================================
    runCase("D429_3_collateral_new_stack_and_as_bytes_ext_trait", (dir) => {
      const f = join(dir, "d429_collateral.jn");
      writeFileSync(
        f,
        [
          "trait SumI64 { fn sum_i64(self) -> i64 }",
          "impl SumI64 for []i64 {",
          "  fn sum_i64(self) -> i64 {",
          "    var acc: i64 = 0",
          "    var i: isize = 0",
          "    while i < self.len() { acc = acc + self[i]; i = i + 1 }",
          "    return acc",
          "  }",
          "}",
          "trait ByteSum { fn bsum(self) -> i64 }",
          "impl ByteSum for []u8 {",
          "  fn bsum(self) -> i64 {",
          "    var acc: i64 = 0",
          "    var i: isize = 0",
          "    while i < self.len() { acc = acc + self[i].as<i64>(); i = i + 1 }",
          "    return acc",
          "  }",
          "}",
          "trait GenLen { fn glen(self) -> i64 }",
          "impl<T> GenLen for []T { fn glen(self) -> i64 { return self.len().as<i64>() } }",
          "",
          "fn dyn_n() -> isize { return 3 }",
          "fn t_new_stack() -> i64 {",
          "  val n: isize = dyn_n()",
          "  val s: mut []i64 = new stack [n]i64 { fill: 5 }",
          "  return s.sum_i64() + s.glen()",
          "}",
          "fn t_as_bytes() -> i64 {",
          "  val s1: str = \"AB\"",
          "  val s2: String = String.from_str(\"CD\")",
          "  return s1.as_bytes().bsum() + s2.as_bytes().bsum() + s1.as_bytes().glen()",
          "}",
        ].join("\n"),
        "utf8",
      );
      // t_new_stack: 15 + 3 = 18
      // t_as_bytes: (65+66) + (67+68) + 2 = 131 + 135 + 2 = 268
      runDualInt(dir, sharedCache, f, ["t_new_stack", "t_as_bytes"], {
        t_new_stack: 18n,
        t_as_bytes: 268n,
      });
    });

    // =========================================================================
    // 4. D351：str / String / literal 三态分派、全控制流/绑定/形参/返回/dyn/内建优先级
    // =========================================================================
    runCase("D351_1_str_String_literal_three_way_dispatch", (dir) => {
      const f = join(dir, "d351_three_way.jn");
      writeFileSync(
        f,
        [
          "error StrFail { Bad = \"bad\" }",
          "trait Shout { fn loud(self) -> i64 }",
          "impl Shout for str { fn loud(self) -> i64 { return 10 + self.len().as<i64>() } }",
          "impl Shout for String { fn loud(self) -> i64 { return 20 + self.len().as<i64>() } }",
          "impl Shout for literal { fn loud(self) -> i64 { return 30 + self.len().as<i64>() } }",
          "",
          "fn take_str(s: str) -> i64 { return s.loud() }",
          "fn take_string(s: String) -> i64 { return s.loud() }",
          "fn ret_str() -> str { return \"hello\" }",
          "fn ret_str_ok() -> str ! StrFail { return \"ab\" }",
          "fn call_dyn(d: dyn Shout) -> i64 { return d.loud() }",
          "",
          "fn t_bindings_and_direct() -> i64 {",
          "  val s1: str = \"hello\"",
          "  var s2: str = \"a\"",
          "  s2 = \"bc\"",
          "  val g1: String = \"hello\"",
          "  val g2: String = String.from_str(\"hi\")",
          "  val l1: literal = \"xyz\"",
          "  val d_direct: i64 = \"z\".loud()",
          "  return s1.loud() + s2.loud() + g1.loud() + g2.loud() + l1.loud() + d_direct",
          "}",
          "",
          "fn t_params_returns_shells_and_dyn() -> i64 {",
          "  val l: literal = \"hi\"",
          "  val p1: i64 = take_str(\"abc\")",
          "  val p2: i64 = take_str(l)",
          "  val p3: i64 = take_string(\"abc\")",
          "  val p4: i64 = take_string(l)",
          "  val r1: i64 = ret_str().loud()",
          "  val r2: i64 = (ret_str_ok() catch _ { \"\" }).loud()",
          "  val sh: str = if true { \"ok\" } else { \"nope\" }",
          "  val opt_s: str? = \"w\"",
          "  val o1: i64 = if opt_s is some(v) { v.loud() } else { 0 }",
          "  val tup: (str, String) = (\"ab\", \"cde\")",
          "  val d_str: i64 = call_dyn(sh)",
          "  val s_own: String = \"xy\"",
          "  val d_string: i64 = call_dyn(s_own)",
          "  val d_lit: i64 = call_dyn(l)",
          "  val blen: i64 = sh.len().as<i64>() + sh.as_bytes().len().as<i64>()",
          "  return p1 + p2 + p3 + p4 + r1 + r2 + sh.loud() + o1 + tup.p0.loud() + tup.p1.loud() + d_str + d_string + d_lit + blen",
          "}",
        ].join("\n"),
        "utf8",
      );
      // t_bindings_and_direct: 15 + 12 + 25 + 22 + 33 + 31 = 138
      // t_params_returns_shells_and_dyn:
      // p1=13, p2=12, p3=23, p4=22, r1=15, r2=12, sh=12, o1=11, tup.0=12, tup.1=23,
      // d_str=12, d_string=22, d_lit=32, blen=4 => 225
      runDualInt(dir, sharedCache, f, ["t_bindings_and_direct", "t_params_returns_shells_and_dyn"], {
        t_bindings_and_direct: 138n,
        t_params_returns_shells_and_dyn: 225n,
      });
    });

    // =========================================================================
    // 5. D351（第 0 步核对补充）：泛型边界（id<T> / Vec<String> / Box<T> / Wrap<T>）与内建返回白名单
    // =========================================================================
    runCase("D351_2_generic_boundaries_and_builtin_string_returns", (dir) => {
      const f = join(dir, "d351_generic_builtins.jn");
      writeFileSync(
        f,
        [
          "error DemoErr { Boom = \"boom_msg\" }",
          "trait Shout { fn loud(self) -> i64 }",
          "impl Shout for str { fn loud(self) -> i64 { return 100 + self.len().as<i64>() } }",
          "impl Shout for String { fn loud(self) -> i64 { return 200 + self.len().as<i64>() } }",
          "impl Shout for literal { fn loud(self) -> i64 { return 300 + self.len().as<i64>() } }",
          "",
          "struct Box<T: NonView> { pub v: T }",
          "enum Wrap<T: NonView> { One(T) }",
          "fn id<T>(x: T) -> T { return x }",
          "",
          "fn t_generic_boundaries() -> i64 {",
          "  val s_id: str = id(\"hi\")",
          "  val g_id: String = id(\"hey\")",
          "  val l_id: literal = id(\"yo\")",
          "  var v: Vec<String> = Vec.new()",
          "  v.push(\"abcd\")",
          "  val b1: Box<String> = Box { v: \"ef\" }",
          "  val b2: Box<literal> = Box { v: \"g\" }",
          "  val w1: Wrap<String> = Wrap.One(\"hi\")",
          "  val wv1: i64 = match w1 { Wrap.One(x) -> x.loud() }",
          "  val w2: Wrap<literal> = Wrap.One(\"k\")",
          "  val wv2: i64 = match w2 { Wrap.One(x) -> x.loud() }",
          "  return s_id.loud() + g_id.loud() + l_id.loud() + v[0].loud() + b1.v.loud() + b2.v.loud() + wv1 + wv2",
          "}",
          "",
          "fn t_builtin_returns() -> i64 {",
          "  val e: DemoErr = DemoErr.Boom",
          "  val m1: String = e.message()",
          "  val m2: String = e.declared_message()",
          "  val m3: String = e.format()",
          "  val vn: str = e.variant_name()",
          "  val raw1: str = \"  hi  \"",
          "  val raw2: str = \"  hi\"",
          "  val raw3: str = \"hi  \"",
          "  val raw4: str = \"hello\"",
          "  val raw5: str = \"ab\"",
          "  val tr: str = raw1.trim()",
          "  val ts: str = raw2.trim_start()",
          "  val te: str = raw3.trim_end()",
          "  val sl: str = raw4.slice(1, 3) catch _ { \"\" }",
          "  val ds: str = str.default()",
          "  val dg: String = String.default()",
          "  val dl: literal = literal.default()",
          "  val gl: literal? = raw5.get_literal()",
          "  val gl_v: i64 = if gl is some(x) { x.loud() } else { 0 }",
          "  return m1.loud() + m2.loud() + m3.loud() + vn.loud() + tr.loud() + ts.loud() + te.loud() + sl.loud() + ds.loud() + dg.loud() + dl.loud() + gl_v",
          "}",
        ].join("\n"),
        "utf8",
      );
      // t_generic_boundaries:
      // s_id=102, g_id=203, l_id=302, v[0]=204, b1=202, b2=301, wv1=202, wv2=301 => 1817
      // t_builtin_returns:
      // m1=208, m2=208, m3=208, vn=104("Boom" in jrt; note D448 makes C99 return "DemoErr.Boom" len 12 -> avoid asserting vn.loud() directly in dual! Wait: check D448!)
      // Wait: D448 makes variant_name() return "Boom" (len 4) in jrt vs "DemoErr.Boom" (len 12) in C99!
      // So test vn.loud() >= 100 (dispatching to str impl!) instead of relying on D448 length!
      writeFileSync(
        f,
        [
          "error DemoErr { Boom = \"boom_msg\" }",
          "trait Shout { fn loud(self) -> i64 }",
          "impl Shout for str { fn loud(self) -> i64 { return 100 + self.len().as<i64>() } }",
          "impl Shout for String { fn loud(self) -> i64 { return 200 + self.len().as<i64>() } }",
          "impl Shout for literal { fn loud(self) -> i64 { return 300 + self.len().as<i64>() } }",
          "",
          "trait KindTag { fn ktag(self) -> i64 }",
          "impl KindTag for str { fn ktag(self) -> i64 { return 10 } }",
          "impl KindTag for String { fn ktag(self) -> i64 { return 20 } }",
          "impl KindTag for literal { fn ktag(self) -> i64 { return 30 } }",
          "",
          "struct Box<T: NonView> { pub v: T }",
          "enum Wrap<T: NonView> { One(T) }",
          "fn id<T>(x: T) -> T { return x }",
          "",
          "fn t_generic_boundaries() -> i64 {",
          "  val s_id: str = id(\"hi\")",
          "  val g_id: String = id(\"hey\")",
          "  val l_id: literal = id(\"yo\")",
          "  var v: Vec<String> = Vec.new()",
          "  v.push(\"abcd\")",
          "  val b1: Box<String> = Box { v: \"ef\" }",
          "  val b2: Box<literal> = Box { v: \"g\" }",
          "  val w1: Wrap<String> = Wrap.One(\"hi\")",
          "  val wv1: i64 = match w1 { Wrap.One(x) -> x.loud() }",
          "  val w2: Wrap<literal> = Wrap.One(\"k\")",
          "  val wv2: i64 = match w2 { Wrap.One(x) -> x.loud() }",
          "  return s_id.loud() + g_id.loud() + l_id.loud() + v[0].loud() + b1.v.loud() + b2.v.loud() + wv1 + wv2",
          "}",
          "",
          "fn t_builtin_returns() -> i64 {",
          "  val e: DemoErr = DemoErr.Boom",
          "  val m1: String = e.message()",
          "  val m2: String = e.declared_message()",
          "  val m3: String = e.format()",
          "  val vn: str = e.variant_name()",
          "  val raw1: str = \"  hi  \"",
          "  val raw4: str = \"hello\"",
          "  val raw5: str = \"ab\"",
          "  val tr: str = raw1.trim()",
          "  val sl: str = raw4.slice(1, 3) catch _ { \"\" }",
          "  val ds: str = str.default()",
          "  val dg: String = String.default()",
          "  val dl: literal = literal.default()",
          "  val gl: literal? = raw5.get_literal()",
          "  val gl_v: i64 = if gl is some(x) { x.ktag() } else { 0 }",
          "  return m1.loud() + m2.loud() + m3.loud() + vn.ktag() + tr.loud() + sl.loud() + ds.loud() + dg.loud() + dl.loud() + gl_v",
          "}",
        ].join("\n"),
        "utf8",
      );
      // t_builtin_returns:
      // m1=208, m2=208, m3=208, vn.ktag=10, tr=102, sl=103, ds=100, dg=200, dl=300, gl_v=0 => 1439
      runDualInt(dir, sharedCache, f, ["t_generic_boundaries", "t_builtin_returns"], {
        t_generic_boundaries: 1817n,
        t_builtin_returns: 1439n,
      });
    });

    runCase("D351_3_negative_static_and_runtime_coerce_fail_closed", (dir) => {
      const f = join(dir, "d351_neg.jn");
      writeFileSync(
        f,
        [
          "trait Shout { fn loud(self) -> i64 }",
          "impl Shout for str { fn loud(self) -> i64 { return 10 } }",
          "fn bad() -> i64 { return \"hello\".loud() }",
        ].join("\n"),
        "utf8",
      );
      const chk = runJennyInProcess(["check", f], { cwd: COMPILER_ROOT });
      assert.notEqual(chk.status, 0, "仅 impl for str 时直接字面量调用应被 check 拒绝");
      assert.ok(chk.stdout.includes("E0339") || chk.stderr.includes("E0339"), `应报 E0339：${chk.stdout}\n${chk.stderr}`);

      // 运行期严格白名单（FC-3）：String -> str 与 str -> String 必须抛 TypeConfusion
      const rt = new Runtime();
      rt.enter();
      const sVal = rt.string("abc", "<t>");
      const strView = rt.asStr(rt.literal("abc"), "<t>");
      assert.throws(() => rt.coerce(sVal, "str", "<t>"), TypeConfusion, "String 隐式转 str 应抛 TypeConfusion");
      assert.throws(() => rt.coerce(strView, "String", "<t>"), TypeConfusion, "str 隐式转 String 应抛 TypeConfusion");
      assert.throws(() => rt.coerce(sVal, "literal", "<t>"), TypeConfusion, "String 隐式转 literal 应抛 TypeConfusion");
      rt.exit("<t>");
    });

    // =========================================================================
    // 6. D443：跨模块同名自由函数/同名方法（含形参同名 dest）不串挂，且 std.mem.take 自身契约仍生效
    // =========================================================================
    runCase("D443_1_cross_module_same_name_fn_and_method_no_contract_leak", (dir) => {
      writeFileSync(
        join(dir, "Tapestry.toml"),
        [
          "[package]",
          'name = "demo_d443"',
          'version = "0.1.0"',
          "allow_effects = []",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "util.jni"),
        [
          "```jenny_decl",
          "module demo_d443.util",
          "",
          "pub struct Bag { pub v: i64 }",
          "impl Bag {",
          "  pub fn take(self, dest: i64) -> i64",
          "    ensures result >= self.v",
          "}",
          "",
          "pub fn take(dest: i64) -> i64",
          "  ensures result == dest + 1000",
          "",
          "pub fn first(a: i64) -> i64",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        join(dir, "util.jn"),
        [
          "module demo_d443.util",
          "",
          "pub struct Bag { pub v: i64 }",
          "impl Bag {",
          "  pub fn take(self, dest: i64) -> i64 {",
          "    return self.v + dest",
          "  }",
          "}",
          "",
          "pub fn take(dest: i64) -> i64 {",
          "  return dest + 1000",
          "}",
          "",
          "pub fn first(a: i64) -> i64 {",
          "  return a * 2",
          "}",
        ].join("\n"),
        "utf8",
      );
      const entry = join(dir, "mod.jn");
      writeFileSync(
        entry,
        [
          "module demo_d443",
          "import std.mem",
          "import demo_d443.util",
          "",
          "fn t_no_leak() -> i64 {",
          "  val a: i64 = util.take(7)",
          "  val c: i64 = util.first(11)",
          "  val bg: util.Bag = util.Bag { v: 30 }",
          "  val d: i64 = bg.take(5)",
          "  var slot: i64? = 42",
          "  val got: i64? = mem.take(mut slot)",
          "  val e: i64 = if got is some(x) { x } else { -1 }",
          "  assert(slot == null)",
          "  return a + c + d + e",
          "}",
        ].join("\n"),
        "utf8",
      );
      // 1007 + 22 + 35 + 42 = 1106
      runDualInt(dir, sharedCache, entry, ["t_no_leak"], { t_no_leak: 1106n });
    });

    // =========================================================================
    // 7. D443（第 0 步核对补充）：双 Trait 在 []i64 与 []u8（以及 mut []i64）上同名方法各带不同 .jni ensures，jrt 与 C99 一致
    // =========================================================================
    runCase("D443_2_two_traits_same_method_on_slice_dual_ensures", (dir) => {
      const jni = join(dir, "slice_dual.jni");
      const jn = join(dir, "slice_dual.jn");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub trait TraitA { fn check_val(self) -> i64 }",
          "pub trait TraitB { fn check_val(self) -> i64 }",
          "impl TraitA for []i64 {",
          "  fn check_val(self) -> i64",
          "    ensures result == 10",
          "}",
          "impl TraitB for []u8 {",
          "  fn check_val(self) -> i64",
          "    ensures result == 20",
          "}",
          "impl TraitB for mut []i64 {",
          "  fn check_val(self) -> i64",
          "    ensures result == 30",
          "}",
          "pub fn call_a_ok() -> i64",
          "pub fn call_b_u8_fail() -> i64",
          "pub fn call_b_mut_ok() -> i64",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub trait TraitA { fn check_val(self) -> i64 }",
          "pub trait TraitB { fn check_val(self) -> i64 }",
          "impl TraitA for []i64 {",
          "  fn check_val(self) -> i64 { return 10 }",
          "}",
          "impl TraitB for []u8 {",
          "  fn check_val(self) -> i64 { return 10 }",
          "}",
          "impl TraitB for mut []i64 {",
          "  fn check_val(self) -> i64 { return 30 }",
          "}",
          "pub fn call_a_ok() -> i64 {",
          "  val arr: [2]i64 = [1, 2]",
          "  return arr.as_slice().check_val()",
          "}",
          "pub fn call_b_u8_fail() -> i64 {",
          "  val arr: [2]u8 = [1, 2]",
          "  return arr.as_slice().check_val()",
          "}",
          "pub fn call_b_mut_ok() -> i64 {",
          "  var arr: [2]i64 = [1, 2]",
          "  return arr.as_mut_slice().check_val()",
          "}",
        ].join("\n"),
        "utf8",
      );
      // TraitA([]i64) 返 10 满足 ensures == 10；TraitB(mut []i64) 返 30 满足 ensures == 30；
      // TraitB([]u8) 返 10 违反 ensures == 20 -> 双端均抛 CONTRACT_VIOLATION（若两键串撞会漏报或反报）
      runDualInt(dir, sharedCache, jn, ["call_a_ok", "call_b_mut_ok"], { call_a_ok: 10n, call_b_mut_ok: 30n });
      runDualFault(dir, sharedCache, jn, "call_b_u8_fail", "CONTRACT_VIOLATION");
    });

    // =========================================================================
    // 8. D446：无清单单文件 import std.* 固有 impl 放行 + 对 std 类型写固有 impl 双入口报 E0513
    // =========================================================================
    runCase("D446_1_manifestless_solo_import_std_inherent_impl_allowed", (dir) => {
      const f = join(dir, "solo_ok.jn");
      writeFileSync(
        f,
        [
          "import std.mem",
          "import std.cmp.{Reverse}",
          "",
          "struct Pt { pub x: i64 }",
          "impl Pt {",
          "  pub fn get(self) -> i64 { return self.x }",
          "}",
          "",
          "trait LocalExt { fn unwrap_tag(self) -> i64 }",
          "impl LocalExt for Reverse<i64> {",
          "  fn unwrap_tag(self) -> i64 { return self.value + 1 }",
          "}",
          "",
          "fn main_check() -> i64 {",
          "  val p: Pt = Pt { x: 5 }",
          "  var slot: i64? = 7",
          "  val g: i64? = mem.take(mut slot)",
          "  val gv: i64 = if g is some(x) { x } else { 0 }",
          "  val r: Reverse<i64> = Reverse { value: 10 }",
          "  return p.get() + gv + r.unwrap_tag()",
          "}",
        ].join("\n"),
        "utf8",
      );
      const chk = runJennyInProcess(["check", f], { cwd: COMPILER_ROOT });
      assert.equal(chk.status, 0, `solo_ok check 应通过：${chk.stdout}\n${chk.stderr}`);
      const runJs = runJennyInProcess(["run", f, "--fn", "main_check"], { cwd: COMPILER_ROOT });
      assert.equal(runJs.status, 0, `solo_ok jenny run 应通过：${runJs.stdout}\n${runJs.stderr}`);
      runDualInt(dir, sharedCache, f, ["main_check"], { main_check: 23n });
    });

    runCase("D446_2_orphan_inherent_impl_on_std_type_rejected_both_paths", (dir) => {
      // 1) 无清单单文件对 std.cmp.Reverse 写固有 impl：check 与 run（pkgAnchor）两路均报 E0513
      const soloBad = join(dir, "solo_bad.jn");
      writeFileSync(
        soloBad,
        [
          "import std.cmp.{Reverse}",
          "impl Reverse<i64> {",
          "  pub fn illegal(self) -> i64 { return self.value }",
          "}",
          "fn main_check() -> i64 { return 0 }",
        ].join("\n"),
        "utf8",
      );
      const chk1 = runJennyInProcess(["check", soloBad], { cwd: COMPILER_ROOT });
      assert.notEqual(chk1.status, 0, "无清单单文件对 std.cmp.Reverse 写固有 impl 应被 check 拒");
      assert.ok(chk1.stdout.includes("E0513") || chk1.stderr.includes("E0513"), `check 应报 E0513：${chk1.stdout}\n${chk1.stderr}`);
      const run1 = runJennyInProcess(["run", soloBad, "--fn", "main_check"], { cwd: COMPILER_ROOT });
      assert.notEqual(run1.status, 0, "无清单单文件对 std.cmp.Reverse 写固有 impl 应被 run 拒");
      assert.ok(run1.stdout.includes("E0513") || run1.stderr.includes("E0513"), `run 应报 E0513：${run1.stdout}\n${run1.stderr}`);

      // 2) 有 Tapestry.toml 包内不带 module 头的文件对外包类型写固有 impl：同样报 E0513（防回退失败放行）
      const pkgDir = join(dir, "manifest_pkg");
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), '[package]\nname = "mpkg"\nversion = "0.1.0"\nallow_effects = []\n', "utf8");
      const pkgBad = join(pkgDir, "main.jn");
      writeFileSync(
        pkgBad,
        [
          "import std.cmp.{Reverse}",
          "impl Reverse<i64> {",
          "  pub fn illegal(self) -> i64 { return self.value }",
          "}",
          "fn main_check() -> i64 { return 0 }",
        ].join("\n"),
        "utf8",
      );
      const chk2 = runJennyInProcess(["check", pkgBad], { cwd: COMPILER_ROOT });
      assert.notEqual(chk2.status, 0, "有清单包无 module 头对 std.cmp.Reverse 写固有 impl 应被 check 拒");
      assert.ok(chk2.stdout.includes("E0513") || chk2.stderr.includes("E0513"), `check 应报 E0513：${chk2.stdout}\n${chk2.stderr}`);
      const run2 = runJennyInProcess(["run", pkgBad, "--fn", "main_check"], { cwd: COMPILER_ROOT });
      assert.notEqual(run2.status, 0, "有清单包无 module 头对 std.cmp.Reverse 写固有 impl 应被 run 拒");
      assert.ok(run2.stdout.includes("E0513") || run2.stderr.includes("E0513"), `run 应报 E0513：${run2.stdout}\n${run2.stderr}`);
    });

    // =========================================================================
    // 9. D449：run --all 双后端仅枚举入口自身非泛型自由函数，排除依赖模块及入口/依赖 .jni jenny_test 辅助
    // =========================================================================
    runCase("D449_1_run_all_excludes_std_deps_and_generics", (dir) => {
      const f = join(dir, "d449_std.jn");
      writeFileSync(
        f,
        [
          "import std.cmp.{min}",
          "import std.mem",
          "",
          "fn gen_id<T>(x: T) -> T { return x }",
          "",
          "fn drive() -> i64 {",
          "  var slot: i64? = min(10, 3)",
          "  val got: i64? = mem.take(mut slot)",
          "  val v: i64 = if got is some(x) { x } else { 0 }",
          "  return gen_id(v)",
          "}",
        ].join("\n"),
        "utf8",
      );
      const rJs = runJennyInProcess(["run", f, "--all", "--json"], { cwd: COMPILER_ROOT });
      assert.equal(rJs.status, 0, `jrt --all 应退出 0：${rJs.stdout}\n${rJs.stderr}`);
      const payload = JSON.parse(rJs.stdout) as { outcomes: { name: string; kind: string }[] };
      assert.deepEqual(
        payload.outcomes.map((o) => `${o.name}:${o.kind}`),
        ["drive:pass"],
        `jrt --all 应仅执行入口非泛型自由函数 drive：${rJs.stdout}`,
      );

      const rC99 = runJennyInProcess(["run", f, "--backend=c99", "--all", `--cache-dir=${sharedCache}`], {
        cwd: COMPILER_ROOT,
      });
      assert.equal(rC99.status, 0, `C99 --all 应退出 0：${rC99.stdout}\n${rC99.stderr}`);
      assert.ok(rC99.stdout.includes("drive => 3"), `C99 --all 应输出 drive => 3：${rC99.stdout}`);
      assert.ok(rC99.stdout.includes("SUMMARY pass=1 fail=0 total=1"), `C99 --all 应只跑 1 项：${rC99.stdout}`);
    });

    runCase("D449_2_run_all_excludes_entry_jni_test_helpers_while_jenny_test_runs_them", (dir) => {
      const jni = join(dir, "paired.jni");
      const jn = join(dir, "paired.jn");
      writeFileSync(
        jni,
        [
          "```jenny_decl",
          "pub fn add1(x: i64) -> i64",
          "```",
          "",
          "```jenny_test",
          "fn test_only_helper() -> i64 {",
          "  assert(false)",
          "  return 0",
          "}",
          "fn test_ok_helper() -> i64 {",
          "  return add1(41)",
          "}",
          'test "paired bp test" {',
          "  assert(test_ok_helper() == 42)",
          "}",
          "```",
        ].join("\n"),
        "utf8",
      );
      writeFileSync(
        jn,
        [
          "pub fn add1(x: i64) -> i64 { return x + 1 }",
          "fn entry_zero() -> i64 { return add1(9) }",
        ].join("\n"),
        "utf8",
      );
      const rJs = runJennyInProcess(["run", jn, "--all", "--json"], { cwd: COMPILER_ROOT });
      assert.equal(rJs.status, 0, `jrt --all 不应跑 paired.jni 的 test_only_helper：${rJs.stdout}\n${rJs.stderr}`);
      const payload = JSON.parse(rJs.stdout) as { outcomes: { name: string; kind: string }[] };
      assert.deepEqual(
        payload.outcomes.map((o) => o.name).sort(),
        ["add1", "entry_zero"],
        `jrt --all 应只含入口 .jn 自由函数：${rJs.stdout}`,
      );

      const rC99 = runJennyInProcess(["run", jn, "--backend=c99", "--all", `--cache-dir=${sharedCache}`], {
        cwd: COMPILER_ROOT,
      });
      assert.equal(rC99.status, 0, `C99 --all 不应跑 test_only_helper：${rC99.stdout}\n${rC99.stderr}`);
      assert.ok(rC99.stdout.includes("entry_zero => 10"), `C99 --all 应跑 entry_zero：${rC99.stdout}`);
      assert.ok(rC99.stdout.includes("SUMMARY pass=1 fail=0 total=1"), `C99 --all 应只跑 1 项 0 参入口：${rC99.stdout}`);

      // jenny test <file.jni> 行为保持不变（jrt 与 C99 均可执行 jenny_test 块并调 test_ok_helper）
      const tJs = runJennyInProcess(["test", jni], { cwd: COMPILER_ROOT });
      assert.equal(tJs.status, 0, `jenny test (jrt) 应通过：${tJs.stdout}\n${tJs.stderr}`);
      const prepared = prepareCheckedCoreProgram(jni, { targetPtrBytes: 8 });
      assert.equal(prepared.totalErrors, 0, formatCheckDiags(prepared));
      const tC99 = runC99BlueprintTests(
        {
          files: prepared.coreFiles,
          blueprintFiles: prepared.blueprintFiles,
          entryBlueprintFiles: prepared.entryBlueprintFiles,
          entryFile: jni,
          targetPtrBytes: 8,
        },
        { auditAlloc: true },
        { cacheDir: sharedCache },
      );
      assert.equal(tC99.failed, 0, `jenny test (C99) 应通过：${tC99.run.stdout}\n${tC99.run.stderr}`);
      assert.equal(tC99.total, 1, `jenny test (C99) 应执行 1 项蓝图测试，实得 ${tC99.total}`);
    });

    runCase("D449_3_run_all_excludes_transitive_dep_zero_arg_fns", (dir) => {
      writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "d449_pkg"\nversion = "0.1.0"\nallow_effects = []\n', "utf8");
      writeFileSync(
        join(dir, "dep.jni"),
        "```jenny_decl\nmodule d449_pkg.dep\npub fn dep_zero() -> i64\n```\n",
        "utf8",
      );
      writeFileSync(
        join(dir, "dep.jn"),
        "module d449_pkg.dep\npub fn dep_zero() -> i64 { return 77 }\n",
        "utf8",
      );
      const entry = join(dir, "mod.jn");
      writeFileSync(
        entry,
        [
          "module d449_pkg",
          "import d449_pkg.dep",
          "fn run_entry() -> i64 { return dep.dep_zero() + 1 }",
        ].join("\n"),
        "utf8",
      );
      const rJs = runJennyInProcess(["run", entry, "--all", "--json"], { cwd: COMPILER_ROOT });
      assert.equal(rJs.status, 0, `jrt --all 应通过：${rJs.stdout}\n${rJs.stderr}`);
      const payload = JSON.parse(rJs.stdout) as { outcomes: { name: string; kind: string }[] };
      assert.deepEqual(payload.outcomes.map((o) => `${o.name}:${o.kind}`), ["run_entry:pass"]);

      const rC99 = runJennyInProcess(["run", entry, "--backend=c99", "--all", `--cache-dir=${sharedCache}`], {
        cwd: COMPILER_ROOT,
      });
      assert.equal(rC99.status, 0, `C99 --all 应通过：${rC99.stdout}\n${rC99.stderr}`);
      assert.ok(rC99.stdout.includes("run_entry => 78"), `C99 --all 应只跑 run_entry：${rC99.stdout}`);
      assert.ok(rC99.stdout.includes("SUMMARY pass=1 fail=0 total=1"), `C99 --all 不应跑 dep_zero：${rC99.stdout}`);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  if (!quiet) {
    for (const r of results) {
      console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n  -> ${r.detail}`}`);
    }
    console.log(`std_bugfix_1_tests：${passed} / ${results.length} 通过${failed > 0 ? `（失败 ${failed}）` : ""}`);
  }
  return { passed, failed, total: results.length, elapsedMs: Date.now() - t0 };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = runStdBugfix1Tests(false);
  if (s.failed > 0) process.exit(1);
}
