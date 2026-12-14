// ============================================================================
// T-20261128-jrt-slot-family-tags（B2b）第 0 步探针脚本
// 用法（在目标副本的 compiler/ 目录下运行）：
//   node ../docs/tests/2026-11-28_jrt_slot_family_tags_step0/run_step0_probes.ts
// 覆盖：
//   1. H11 (s2a~s2c) & H13 (s3a~s3g) --unchecked 坏分支实测
//   2. D307（for 区间 5 种写法的端点 e.ty 核对与 u8.MAX 边界执行）
//   3. D308（<T: Numeric> / <T: Float> 类型集泛型体内整数字面量零误报核验）
//   4. 元组同符号无损拓宽流入后写分量（decl / struct 字段 / return / 嵌套元组）
//   5. benchmarks/seed_10 墙钟耗时与参考执行步数统计
//   6. library/std/* 蓝图测试覆盖与结果统计
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { load, parseSource, runOne } from "../../../compiler/src/backend/js/run.ts";
import { checkerVerdict } from "../../../compiler/src/backend/js/corpus.ts";
import { coreOf } from "../../../compiler/src/core/lower.ts";
import { checkDeclRules } from "../../../compiler/src/verify/decl_check.ts";
import { loadPackage } from "../../../compiler/src/module/package.ts";
import type { Runtime, Value } from "../../../compiler/runtime/jrt.ts";

const repoRoot = resolve(process.cwd(), "..");

const fmtTy = (t: unknown): string => {
  if (!t || typeof t !== "object") return "null";
  const o = t as Record<string, unknown>;
  if (o.kind === "TypeName" && Array.isArray(o.path)) return o.path.join(".");
  if (o.kind === "TypeTuple" && Array.isArray(o.items)) return `(${o.items.map(fmtTy).join(", ")})`;
  if (o.kind === "TypeArray") return `[${String(o.len)}]${fmtTy(o.elem)}`;
  if (o.kind === "TypeNullable") return `${fmtTy(o.inner)}?`;
  return String(o.kind);
};

console.log("=== 1. H11 / H13 (--unchecked 坏分支输入) ===");
{
  const base = join(repoRoot, "docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes");
  const cases: readonly [string, string, (rt: Runtime) => Value[]][] = [
    ["H11_tuple_i64_to_f64/s2a.jn", "s2a", (rt) => [rt.int(1n, "i64")]],
    ["H11_tuple_i64_to_f64/s2b.jn", "s2b", (rt) => [true, rt.int(1n, "i64")]],
    ["H11_tuple_i64_to_f64/s2c.jn", "s2c", (rt) => [rt.int(1n, "i64")]],
    ["H13_shell_container_arm/s3a_tuple_float_into_i64.jn", "s3a", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])]],
    ["H13_shell_container_arm/s3b_tuple_int_into_bool.jn", "s3b", (rt) => [false, rt.arr([rt.int(0n, "i64"), true])]],
    ["H13_shell_container_arm/s3c_array_300_into_u8.jn", "s3c", (rt) => [false, rt.arr([rt.int(1n, "u8"), rt.int(2n, "u8")])]],
    ["H13_shell_container_arm/s3d_tuple_300_into_u8.jn", "s3d", (rt) => [false, rt.arr([rt.int(1n, "u8"), rt.int(2n, "u8")])]],
    ["H13_shell_container_arm/s3e_match_float_into_i64.jn", "s3e", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])]],
    ["H13_shell_container_arm/s3f_reversed_arms.jn", "s3f", (rt) => [true, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])]],
    ["H13_shell_container_arm/s3g_array_float_into_i64.jn", "s3g", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])]],
  ];
  for (const [rel, fnName, mkArgs] of cases) {
    const file = join(base, rel);
    const p = parseSource(readFileSync(file, "utf8"), file);
    const ld = load(p.inputs);
    const out = runOne(ld, fnName, () => ld.fns[fnName]!(...mkArgs(ld.rt)));
    console.log(`  ${fnName}: ${out.kind}${out.fault ? ` [${out.fault}]` : ""}${out.detail ? ` (${out.detail})` : ""}`);
  }
}

console.log("\n=== 2. D307（for 区间 5 种写法端点 e.ty 与 u8.MAX 边界）===");
{
  const src = `
fn sum_excl(n: u8) -> u16 {
  var acc: u16 = 0
  for i in 0..n {
    val x: u8 = i
    acc = acc + x
  }
  return acc
}
fn sum_from(n: u8) -> u16 {
  var acc: u16 = 0
  for i in n..10 {
    val x: u8 = i
    acc = acc + x
  }
  return acc
}
fn count_max_const() -> u16 {
  var cnt: u16 = 0
  for i in 0..=u8.MAX {
    val x: u8 = i
    cnt = cnt + 1
  }
  return cnt
}
fn count_max_var() -> u16 {
  var cnt: u16 = 0
  val hi: u8 = u8.MAX
  for i in 0..=hi {
    val x: u8 = i
    cnt = cnt + 1
  }
  return cnt
}
fn sum_ann() -> u16 {
  var acc: u16 = 0
  for i: u8 in 0..10 {
    val x: u8 = i
    acc = acc + x
  }
  return acc
}
fn test_d307() -> i64 {
  assert(sum_excl(10) == 45)
  assert(sum_from(5) == 35)
  assert(count_max_const() == 256)
  assert(count_max_var() == 256)
  assert(sum_ann() == 45)
  return 1
}
`;
  const parsed = parseSource(src, "d307.jn");
  const core = coreOf(parsed.inputs[0]!.ast);
  const diags = checkDeclRules(core, [], null, []);
  console.log(`  check diags: [${diags.map((d) => d.code).join(", ")}]`);
  for (const it of core.items as unknown as Record<string, unknown>[]) {
    if (it.kind !== "FnDecl" || it.name === "test_d307") continue;
    const body = it.body as { stmts: Record<string, unknown>[] };
    const fs = body.stmts.find((s) => s.kind === "ForStmt") as Record<string, unknown> | undefined;
    if (!fs) continue;
    const rng = fs.iter as { left: Record<string, unknown>; right: Record<string, unknown> };
    console.log(
      `  ${String(it.name)}: itemType=${fmtTy(fs.itemType)} itemTy=${fmtTy(fs.itemTy)} left=${String(rng.left.kind)}:${fmtTy(rng.left.ty)} right=${String(rng.right.kind)}:${fmtTy(rng.right.ty)}`,
    );
  }
  const cv = checkerVerdict({ id: "step0_d307", corpus: "spec_corpus", knownGap: false, files: [{ name: "d307.jn", text: src }] });
  if (cv.verdict === "accepted") {
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    const out = runOne(ld, "test_d307", () => ld.fns.test_d307!());
    console.log(`  run: ${out.kind}${out.detail ? ` (${out.detail})` : ""}`);
  }
}

console.log("\n=== 3. D308（类型集泛型体内整数字面量零误报核验）===");
{
  const src = `
struct BoxN<T: Numeric> { v: T }
fn g_num<T: Numeric>(x: T) -> T {
  val a: T = 1
  var b: T = x + 1
  b = 2
  val c: T = x + 1
  if x == 1 { return a }
  return b + c - c
}
fn g_flt<T: Float>(x: T) -> T {
  val a: T = 1
  var b: T = 2
  b = x + 1
  val t: (T, T) = (1, x)
  val arr: [2]T = [1, 2]
  if x == 1 { return a }
  val o: Ordering = x.total_cmp(1)
  val b2: BoxN<T> = BoxN<T> { v: 1 }
  return b + t.p0 + arr[0] + b2.v
}
fn test_d308() -> i64 {
  val r1: i64 = g_num<i64>(5)
  val r2: u8 = g_num<u8>(5)
  val r3: f64 = g_num<f64>(2.5)
  val r4: f32 = g_num<f32>(2.5)
  val r5: f64 = g_flt<f64>(2.5)
  val r6: f32 = g_flt<f32>(2.5)
  assert(r1 == 2 && r2 == 2 && r3 == 2.0 && r4 == 2.0)
  assert(r5 == 6.5 && r6 == 6.5)
  return 1
}
`;
  const cv = checkerVerdict({ id: "step0_d308", corpus: "spec_corpus", knownGap: false, files: [{ name: "d308.jn", text: src }] });
  console.log(`  check: ${cv.verdict} [${cv.codes.join(", ")}]`);
  if (cv.verdict === "accepted") {
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    const out = runOne(ld, "test_d308", () => ld.fns.test_d308!());
    console.log(`  run: ${out.kind}${out.detail ? ` (${out.detail})` : ""}`);
  }
}

console.log("\n=== 4. 元组同符号无损拓宽流入后写分量 ===");
{
  const src = `
struct Hold { t: (i64, i64) }
fn widen_ret(a: (i32, i32)) -> (i64, i64) { return a }
fn widen_param(x: (i64, i64)) -> i64 {
  var t: (i64, i64) = x
  t.p0 = 5000000000
  return t.p0 + t.p1
}
fn id<T>(x: T) -> T { return x }
fn test_tuple_widen() -> i64 {
  val a: (i32, i32) = (1, 2)
  // 1) decl 拓宽
  var t: (i64, i64) = a
  t.p0 = 5000000000
  assert(t.p0 == 5000000000 && t.p1 == 2)
  // 2) struct 字段构造与重赋值拓宽
  var h: Hold = Hold { t: a }
  h.t.p0 = 5000000001
  assert(h.t.p0 == 5000000001)
  h.t = a
  h.t.p1 = 5000000002
  assert(h.t.p1 == 5000000002)
  // 3) return 拓宽
  var r: (i64, i64) = widen_ret(a)
  r.p0 = 5000000003
  assert(r.p0 == 5000000003)
  // 4) 形参拓宽
  assert(widen_param(a) == 5000000002)
  // 5) 泛型 T 实例化为 (i64, i64)
  var g: (i64, i64) = id<(i64, i64)>(a)
  g.p0 = 5000000004
  assert(g.p0 == 5000000004)
  // 6) 嵌套元组拓宽
  val na: ((i32, u8), i8) = ((1, 2), 3)
  var nt: ((i64, u16), i64) = na
  nt.p0.p0 = 5000000005
  nt.p0.p1 = 300
  nt.p1 = 1000
  assert(nt.p0.p0 == 5000000005 && nt.p0.p1 == 300 && nt.p1 == 1000)
  return t.p0
}
`;
  const cv = checkerVerdict({ id: "step0_tuple_widen", corpus: "spec_corpus", knownGap: false, files: [{ name: "tup_widen.jn", text: src }] });
  console.log(`  check: ${cv.verdict} [${cv.codes.join(", ")}]`);
  if (cv.verdict === "accepted") {
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    const out = runOne(ld, "test_tuple_widen", () => ld.fns.test_tuple_widen!());
    console.log(`  run: ${out.kind}${out.detail ? ` (${out.detail})` : ""}`);
  }
}

console.log("\n=== 5. benchmarks/seed_10 墙钟与步数 ===");
{
  const seedDir = join(repoRoot, "benchmarks/seed_10");
  const t0 = performance.now();
  let totalSteps = 0;
  let totalPass = 0;
  let totalIll = 0;
  let totalViol = 0;
  for (const d of readdirSync(seedDir).sort()) {
    const dir = join(seedDir, d);
    const files = readdirSync(dir).filter((f) => f.endsWith(".jn") || f.endsWith(".jni")).sort();
    const inputs = files.flatMap((f) => parseSource(readFileSync(join(dir, f), "utf8"), join(dir, f)).inputs);
    const ld = load(inputs);
    const s0 = ld.rt.stepCount;
    let pass = 0;
    let ill = 0;
    let viol = 0;
    for (const t of ld.tests) {
      const o = runOne(ld, t.name, t.fn);
      if (o.kind === "pass") pass++;
      else if (o.kind === "illtyped") { ill++; console.log(`    ILLTYPED ${d} ${t.name}: ${o.detail}`); }
      else if (o.kind === "violation" || o.kind === "leak") { viol++; console.log(`    VIOL ${d} ${t.name}: ${o.detail}`); }
    }
    const steps = ld.rt.stepCount - s0;
    totalSteps += steps;
    totalPass += pass;
    totalIll += ill;
    totalViol += viol;
    console.log(`  ${d}: tests=${ld.tests.length} pass=${pass} ill=${ill} viol=${viol} steps=${steps}`);
  }
  console.log(`  TOTAL: ms=${(performance.now() - t0).toFixed(1)} steps=${totalSteps} pass=${totalPass} ill=${totalIll} viol=${totalViol}`);
}

console.log("\n=== 6. library/std/* 蓝图测试 ===");
{
  const stdDir = join(repoRoot, "library/std");
  for (const d of readdirSync(stdDir).sort()) {
    const modDir = join(stdDir, d);
    const jni = join(modDir, "mod.jni");
    const jn = join(modDir, "mod.jn");
    if (!existsSync(jni) || !existsSync(jn)) continue;
    const inputs = [...parseSource(readFileSync(jni, "utf8"), jni).inputs, ...parseSource(readFileSync(jn, "utf8"), jn).inputs];
    const pkg = loadPackage(jn);
    const ld = load(inputs, pkg);
    const res = ld.tests.map((t) => runOne(ld, t.name, t.fn));
    const kinds: Record<string, number> = {};
    for (const o of res) kinds[o.kind] = (kinds[o.kind] ?? 0) + 1;
    console.log(`  std/${d}: tests=${ld.tests.length} unsupported=${ld.unsupported.length} ${JSON.stringify(kinds)}`);
  }
}
