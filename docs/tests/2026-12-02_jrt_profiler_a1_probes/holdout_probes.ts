// ============================================================================
// T-20261201-jrt-profiler-a1 验收留出探针（claude-acceptance，2026-12-02）
//
// 运行：在仓库根（或导出副本根）执行
//   node docs/tests/2026-12-02_jrt_profiler_a1_probes/holdout_probes.ts
// 可选环境变量 JENNY_PROBE_BASE=<基线副本根目录>：H11 与基线 CLI 逐字符对照（不传则跳过 H11）
//
// 五维映射（运行期旁路分析器 → 环境与边界盲测，验收 SOP §3 注）：
//   本地：H01～H05、H09、H10；成员导入/模块限定：H08（.jni 声明 + .jn 实现跨文件调用）；
//   同名异源：H06（局部变量与类型同名遮蔽不影响计数）；配对 .jni/.jn：H08；
//   异常/超时中断恢复：H04、H05、H07；真实 CLI 入口：H11、H12；全语料零语义入侵：H13。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFile, frontendRun, loadFile, siblingPath } from "../../../compiler/src/check_file.ts";
import {
  collectDecls,
  dependencyInputs,
  drive,
  load,
  type Loaded,
  parseSource,
  runOne,
  type TestOutcome,
} from "../../../compiler/src/backend/js/run.ts";
import type { RuntimeOptions } from "../../../compiler/runtime/jrt.ts";
import type { TestProfileReport } from "../../../compiler/runtime/profiler.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const compilerDir = join(root, "compiler");

let passed = 0;
let failed = 0;
function probe(id: string, title: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`✅ ${id} ${title}`);
  } catch (e) {
    failed += 1;
    console.log(`❌ ${id} ${title}\n   ${((e as Error).message ?? String(e)).split("\n").join("\n   ")}`);
  }
}

interface Spec {
  readonly decl: string;
  readonly impl?: string;
  readonly tests: string;
}

function jni(decl: string, tests: string): string {
  return ["# 探针", "", "```jenny_decl", decl.trim(), "```", "", "```jenny_test", tests.trim(), "```", ""].join("\n");
}

function compile(spec: Spec, opts: RuntimeOptions, budget = 1_000_000, checked = true): Loaded {
  const jniSrc = jni(spec.decl, spec.tests);
  const hasImpl = spec.impl !== undefined && spec.impl.trim() !== "";
  if (checked) {
    const dir = mkdtempSync(join(tmpdir(), "jenny_acc_prof_"));
    try {
      writeFileSync(join(dir, "case.jni"), jniSrc, "utf8");
      if (hasImpl) writeFileSync(join(dir, "case.jn"), `${spec.impl!.trim()}\n`, "utf8");
      const chk = frontendRun(join(dir, hasImpl ? "case.jn" : "case.jni"), true, false);
      if (chk.errors > 0) {
        const msgs = [
          ...chk.current.segs.flatMap((s) => s.diagnostics.map((d) => `[${d.code ?? "SYN"}] ${d.message}`)),
          ...chk.paired.map((p) => `[${p.diag.code ?? "PAIR"}] ${p.diag.message}`),
        ];
        throw new Error(`探针正例前置 check 失败：\n${msgs.join("\n")}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const p1 = parseSource(jniSrc, "case.jni");
  assert.deepEqual(p1.parseErrors, []);
  const inputs = [...p1.inputs];
  if (hasImpl) {
    const p2 = parseSource(`${spec.impl!.trim()}\n`, "case.jn");
    assert.deepEqual(p2.parseErrors, []);
    inputs.push(...p2.inputs);
  }
  const ld = load(inputs, budget, null, opts);
  assert.deepEqual(ld.unsupported, []);
  return ld;
}

function runAt(ld: Loaded, idx: number): TestOutcome {
  const t = ld.tests[idx];
  assert.ok(t !== undefined, `缺第 ${idx} 条 test`);
  return runOne(ld, t.name, t.fn);
}

function strip(o: TestOutcome): Omit<TestOutcome, "profile"> {
  const { profile: _p, ...rest } = o;
  return rest;
}

/** 关/开态逐条对照：结果、events、minorEvents、stepCount、leaks 全等；返回开态结果 */
function parity(spec: Spec, checked = true, budget = 1_000_000): TestOutcome[] {
  const off = compile(spec, { profile: false }, budget, checked);
  const on = compile(spec, { profile: true }, budget, checked);
  const outs: TestOutcome[] = [];
  for (let i = 0; i < off.tests.length; i++) {
    const mOff = off.rt.mark();
    const mOn = on.rt.mark();
    const a = runAt(off, i);
    const b = runAt(on, i);
    assert.equal(a.profile, undefined);
    assert.ok(b.profile !== undefined, "开态必须挂 profile");
    assert.deepEqual(strip(b), a, `第 ${i} 条结果关/开态不等`);
    assert.deepEqual(
      on.rt.leaks(mOn).map((v) => `${v.kind}:${v.message}`),
      off.rt.leaks(mOff).map((v) => `${v.kind}:${v.message}`),
    );
    assert.equal(on.rt.stepCount, off.rt.stepCount, `第 ${i} 条后 stepCount 不等`);
    outs.push(b);
  }
  assert.deepEqual(on.rt.events, off.rt.events, "events 不等");
  assert.deepEqual(on.rt.minorEvents, off.rt.minorEvents, "minorEvents 不等");
  return outs;
}

function prof(o: TestOutcome): TestProfileReport {
  assert.ok(o.profile !== undefined, `${o.name} 缺 profile（kind=${o.kind} ${o.detail}）`);
  return o.profile;
}

// ---------------------------------------------------------------------------

probe("H01", "嵌套容器 Vec<Vec<i64>>.clone()：explicitClones 只计 1，内层新建 Vec 计入 vecInstances", () => {
  const [o] = parity({
    decl: ``,
    tests: `
test "nested_vec_clone" {
  var a: Vec<i64> = Vec.new()
  a.push(1)
  var b: Vec<i64> = Vec.new()
  b.push(2)
  b.push(3)
  var outer: Vec<Vec<i64>> = Vec.new()
  outer.push(own a)
  outer.push(own b)
  val c: Vec<Vec<i64>> = outer.clone()
  assert(c.len() == 2)
}
`,
  });
  assert.equal(o!.kind, "pass", o!.detail);
  const w = prof(o!).wholeTest;
  assert.equal(w.t1.traffic.explicitClones, 1, `explicitClones=${w.t1.traffic.explicitClones}`);
  assert.equal(w.t1.byDomain.vecInstances, 6, `vecInstances=${w.t1.byDomain.vecInstances}（期望原 3 + 克隆 3）`);
  assert.equal(w.t1.totalSemanticAllocs, 6);
});

probe("H02", "heap Vec<i64>.clone()（isBox 分支 → 内层内建 valClone）只计 1 次显式 clone，heapBoxes=2 / vecInstances=2", () => {
  const [o] = parity({
    decl: `
pub fn dup(x: heap Vec<i64>) -> heap Vec<i64>
`,
    impl: `
pub fn dup(x: heap Vec<i64>) -> heap Vec<i64> {
  return x.clone()
}
`,
    tests: `
test "heap_vec_clone" {
  var v: Vec<i64> = Vec.new()
  v.push(7)
  val hb: heap Vec<i64> = new heap own v
  val hc: heap Vec<i64> = dup(hb)
  assert(hc.len() == 1)
}
`,
  });
  assert.equal(o!.kind, "pass", o!.detail);
  const w = prof(o!).wholeTest;
  assert.equal(w.t1.traffic.explicitClones, 1, `explicitClones=${w.t1.traffic.explicitClones}`);
  assert.equal(w.t1.byDomain.heapBoxes, 2, `heapBoxes=${w.t1.byDomain.heapBoxes}`);
  assert.equal(w.t1.byDomain.vecInstances, 2, `vecInstances=${w.t1.byDomain.vecInstances}`);
});

probe("H03", "句柄槽释放再复用：3 新建 + 释放 2 + 再建 2 → fresh=3 / reused=2；失效弱柄 get 计 guardAcquire 不计 L4", () => {
  const [o] = parity({
    decl: `
pub struct N { pub v: i64 }
pub fn probe_dead(w: handle N) -> i64
`,
    impl: `
pub fn probe_dead(w: handle N) -> i64 {
  val g: borrow N = w.get() catch e {
    match e {
      HandleError.Invalid -> { return 1 }
      HandleError.Borrowed -> { return 2 }
    }
  }
  return g.v
}
`,
    tests: `
test "handle_reuse" {
  var h1: handle(own) N = new handle N { v: 1 }
  var h2: handle(own) N = new handle N { v: 2 }
  val h3: handle(own) N = new handle N { v: 3 }
  val w1: handle N = h1.weak()
  drop h1
  drop h2
  val h4: handle(own) N = new handle N { v: 4 }
  val h5: handle(own) N = new handle N { v: 5 }
  assert(probe_dead(w1) == 1)
  val g3: borrow N = h3.get()?
  assert(g3.v == 3)
  drop g3
  val g4: borrow N = h4.get()?
  assert(g4.v == 4)
  drop g4
  val g5: borrow N = h5.get()?
  assert(g5.v == 5)
}
`,
  });
  assert.equal(o!.kind, "pass", o!.detail);
  const w = prof(o!).wholeTest;
  assert.equal(w.t1.byDomain.handleFreshSlots, 3, `fresh=${w.t1.byDomain.handleFreshSlots}`);
  assert.equal(w.t1.byDomain.handleReusedSlots, 2, `reused=${w.t1.byDomain.handleReusedSlots}`);
  assert.equal(w.t1.safetyChecks.handleGuardAcquires, 4, `guardAcquires=${w.t1.safetyChecks.handleGuardAcquires}`);
  assert.equal(
    w.t1.topology.l4DoubleHopHandleChases + w.t1.topology.l1WindowOrSeqHits,
    3,
    `成功借出 3 次应恰记 3 次 L4/L1，实为 L1=${w.t1.topology.l1WindowOrSeqHits} L4=${w.t1.topology.l4DoubleHopHandleChases}`,
  );
});

probe("H04", "rcheck 围栏内提前 return：fenceBorrows 计数、关/开态全等，紧接测试零残留", () => {
  const spec: Spec = {
    decl: `
pub struct W { pub a: i64, pub b: i64 }
pub fn first_or(v: Vec<W>, d: i64) -> i64
`,
    impl: `
pub fn first_or(v: Vec<W>, d: i64) -> i64 {
  rcheck(v) {
    if v.len() > 0 {
      val g: borrow W = v[0]
      return g.a
    }
  }
  return d
}
`,
    tests: `
test "rcheck_early_return" {
  var v: Vec<W> = Vec.new()
  v.push(W { a: 41, b: 0 })
  assert(first_or(v, 0) == 41)
  assert(first_or(v, 0) == 41)
}
test "after_rcheck_clean" {
  val x: i64 = 2 * 3
  assert(x == 6)
}
`,
  };
  const outs = parity(spec);
  assert.equal(outs[0]!.kind, "pass", outs[0]!.detail);
  const w = prof(outs[0]!).wholeTest;
  assert.ok(w.t1.safetyChecks.fenceBorrows >= 2, `fenceBorrows=${w.t1.safetyChecks.fenceBorrows}`);
  const c = prof(outs[1]!).wholeTest;
  assert.equal(outs[1]!.kind, "pass");
  assert.equal(c.t1.totalSemanticAllocs, 0);
  assert.equal(c.t1.safetyChecks.fenceBorrows, 0);
  assert.equal(c.t2.memoryDomain.spaceEfficiency, null);
  assert.equal(c.t2.memoryDomain.localityScore, null);
});

const workloadTest = `
test "workload" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 12 {
    v.push(i)
    i = i + 1
  }
  val b: heap W = new heap W { a: v[3], b: v[4] }
  val h: handle(own) W = new handle W { a: b.a, b: b.b }
  val g: borrow W = h.get()?
  assert(g.a + g.b == 7)
}
`;

probe("H05", "StepLimit 超时紧接正常测试：报告 aborted、不残留前一条计数（同一 Loaded 计步预算跨测试累计，耗尽后紧接测试也超时；若未超时则与单独运行逐字段全等）", () => {
  const decl = `
pub struct W { pub a: i64, pub b: i64 }
`;
  const timeoutFirst: Spec = {
    decl,
    tests: `
test "spin" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 100000 {
    v.push(i)
    i = i + 1
  }
}
${workloadTest}
`,
  };
  // 预算须够 workload 跑完：先单独测 workload 所需步数，再给 spin 留同等余量
  const alone = compile({ decl, tests: workloadTest }, { profile: true });
  const oAlone = runAt(alone, 0);
  assert.equal(oAlone.kind, "pass", oAlone.detail);
  const need = alone.rt.stepCount;
  const ld = compile(timeoutFirst, { profile: true }, need * 3);
  // 让 spin 只用掉约 need 步：budget 是跨测试累计的，所以给 3 倍并确认 workload 仍能跑完
  const o1 = runAt(ld, 0);
  assert.equal(o1.kind, "timeout", `${o1.kind} ${o1.detail}`);
  assert.equal(prof(o1).aborted, true);
  // budget 已耗尽则 workload 也会超时；此时退化为断言 workload 也带完整的 aborted 报告且不残留 spin 的计数
  const o2 = runAt(ld, 1);
  const p2 = prof(o2);
  console.log(`   H05：超时后紧接测试 kind=${o2.kind}（pass 时走逐字段全等强断言）`);
  if (o2.kind === "pass") {
    assert.equal(JSON.stringify(p2), JSON.stringify(prof(oAlone)), "超时后紧接测试的 profile 应与单独运行全等");
  } else {
    assert.equal(o2.kind, "timeout");
    assert.equal(p2.aborted, true);
    assert.ok(p2.wholeTest.t1.byDomain.vecInstances <= 1, `不得残留 spin 的 Vec 计数，实为 ${p2.wholeTest.t1.byDomain.vecInstances}`);
    assert.ok(p2.wholeTest.t2.simVecReallocs <= 5, `不得残留 spin 的扩容计数，实为 ${p2.wholeTest.t2.simVecReallocs}`);
  }
});

probe("H06", "同名异源：局部变量名取内建方法名 push（与类型同名会被 E0316 静态拒绝）时计数与改名版逐字段一致", () => {
  const mk = (name: string): Spec => ({
    decl: `
pub struct W { pub a: i64, pub b: i64 }
`,
    tests: `
test "shadow" {
  var ${name}: Vec<i64> = Vec.new()
  ${name}.push(1)
  ${name}.push(2)
  val b: heap W = new heap W { a: ${name}[0], b: ${name}[1] }
  assert(b.a + b.b == 3)
}
`,
  });
  const [a] = parity(mk("push"));
  const [b] = parity(mk("plain"));
  assert.equal(a!.kind, "pass", a!.detail);
  assert.equal(b!.kind, "pass", b!.detail);
  assert.equal(JSON.stringify(prof(a!).wholeTest), JSON.stringify(prof(b!).wholeTest));
});

probe("H07", "Violation（UAF）/ fail（assert 失败）后紧接测试：aborted=true 且后者与单独运行全等", () => {
  const decl = `
pub struct W { pub a: i64, pub b: i64 }
`;
  const alone = compile({ decl, tests: workloadTest }, { profile: true });
  const ref = JSON.stringify(prof(runAt(alone, 0)));
  for (const [label, bad, checked] of [
    [
      "fail",
      `test "bad" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val b: heap W = new heap W { a: 1, b: 2 }
  assert(b.a == 2)
}`,
      true,
    ],
    [
      "uaf",
      `test "bad" {
  val v5: i64 = 5
  val b: heap i64 = new heap v5
  drop b
  val _x: i64 = *b
}`,
      false,
    ],
  ] as const) {
    const ld = compile({ decl, tests: `${bad}\n${workloadTest}` }, { profile: true }, 1_000_000, checked);
    const o1 = runAt(ld, 0);
    assert.notEqual(o1.kind, "pass", `${label}: 首条应失败`);
    assert.equal(prof(o1).aborted, true, `${label}: aborted`);
    const o2 = runAt(ld, 1);
    assert.equal(o2.kind, "pass", `${label}: ${o2.detail}`);
    assert.equal(JSON.stringify(prof(o2)), ref, `${label}: 紧接测试的 profile 与单独运行不等`);
  }
});

probe("H08", "配对 .jni 声明 + .jn 实现（跨文件调用）分配计数与测试体内联版本一致", () => {
  const decl = `
pub struct W { pub a: i64, pub b: i64 }
pub fn build(n: i64) -> Vec<i64>
pub fn boxed(x: i64) -> heap W
`;
  const impl = `
pub fn build(n: i64) -> Vec<i64> {
  var v: Vec<i64> = Vec.with_capacity(4)
  var i: i64 = 0
  while i < n {
    v.push(i)
    i = i + 1
  }
  return v
}
pub fn boxed(x: i64) -> heap W {
  return new heap W { a: x, b: x }
}
`;
  const [viaFn] = parity({
    decl,
    impl,
    tests: `
test "via_fn" {
  val v: Vec<i64> = build(10)
  val b: heap W = boxed(v[9])
  assert(b.a == 9)
}
`,
  });
  const [inline] = parity({
    decl: `
pub struct W { pub a: i64, pub b: i64 }
`,
    tests: `
test "inline" {
  var v: Vec<i64> = Vec.with_capacity(4)
  var i: i64 = 0
  while i < 10 {
    v.push(i)
    i = i + 1
  }
  val b: heap W = new heap W { a: v[9], b: v[9] }
  assert(b.a == 9)
}
`,
  });
  assert.equal(viaFn!.kind, "pass", viaFn!.detail);
  assert.equal(inline!.kind, "pass", inline!.detail);
  const a = prof(viaFn!).wholeTest;
  const b = prof(inline!).wholeTest;
  assert.deepEqual(a.t1.byDomain, b.t1.byDomain);
  assert.equal(a.t2.simVecReallocs, b.t2.simVecReallocs);
  assert.equal(a.t2.simVecCopiedElems, b.t2.simVecCopiedElems);
  // with_capacity(4) 推 10 个：4 → 8 → 16，两次模拟扩容，搬移 4 + 8 = 12
  assert.equal(a.t2.simVecReallocs, 2, `simVecReallocs=${a.t2.simVecReallocs}`);
  assert.equal(a.t2.simVecCopiedElems, 12, `simVecCopiedElems=${a.t2.simVecCopiedElems}`);
});

probe("H09", "Vec.insert / reserve 惩罚路径：rawJrtBudgetSteps === ΔstepCount，abstractSteps 不含最坏情况复制惩罚", () => {
  const spec: Spec = {
    decl: ``,
    tests: `
test "ins_reserve" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 40 {
    v.insert(0, i)
    i = i + 1
  }
  v.reserve(100)
  v.reserve(10)
  assert(v.len() == 40)
}
`,
  };
  const ld = compile(spec, { profile: true });
  const s0 = ld.rt.stepCount;
  const o = runAt(ld, 0);
  assert.equal(o.kind, "pass", o.detail);
  const p = prof(o);
  assert.equal(p.rawJrtBudgetSteps, ld.rt.stepCount - s0, "rawJrtBudgetSteps 应等于本条 ΔstepCount");
  // insert(0, x) 真实搬移 oldLen 个元素属于语义成本，abstractSteps 应计入；reserve 两次的最坏情况复制惩罚（各 40）不计入。
  // 模拟容量：insert 40 次 0→4→8→16→32→64（5 次扩容），reserve(100)：40+100>64 → 1 次扩容（cap=140），reserve(10) 不扩容。
  const w = p.wholeTest;
  assert.equal(w.t2.simVecReallocs, 6, `simVecReallocs=${w.t2.simVecReallocs}`);
  assert.equal(w.t2.simVecCopiedElems, 4 + 8 + 16 + 32 + 40, `simVecCopiedElems=${w.t2.simVecCopiedElems}`);
  assert.equal(w.t1.byDomain.vecInstances, 1);
  // 同一程序把两次 reserve 去掉后，raw 与 abstract 的差额应恰好减少 80（两次 reserve 的最坏情况复制惩罚），abstract 只减少模拟搬移 40
  const ld2 = compile({ decl: ``, tests: spec.tests.replace("  v.reserve(100)\n  v.reserve(10)\n", "") }, { profile: true });
  const s1 = ld2.rt.stepCount;
  const p2 = prof(runAt(ld2, 0));
  assert.equal(p2.rawJrtBudgetSteps, ld2.rt.stepCount - s1);
  const rawDelta = p.rawJrtBudgetSteps - p2.rawJrtBudgetSteps;
  const absDelta = w.t2.abstractSteps - p2.wholeTest.t2.abstractSteps;
  assert.equal(rawDelta - absDelta, 80 - 40, `rawΔ=${rawDelta} absΔ=${absDelta}`);
});

probe("H10", "单条测试内 profEndTest 只结算一次：同一 Loaded 连跑 3 条，各条报告互不覆盖且第 3 条与单独运行全等", () => {
  const decl = `
pub struct W { pub a: i64, pub b: i64 }
`;
  const ld = compile({ decl, tests: `${workloadTest}\n${workloadTest.replace('"workload"', '"workload2"')}\n${workloadTest.replace('"workload"', '"workload3"')}` }, { profile: true });
  const a = prof(runAt(ld, 0));
  const b = prof(runAt(ld, 1));
  const c = prof(runAt(ld, 2));
  assert.equal(JSON.stringify(a.wholeTest), JSON.stringify(b.wholeTest));
  assert.equal(JSON.stringify(b.wholeTest), JSON.stringify(c.wholeTest));
});

// ---------------------------------------------------------------------------
// 真实 CLI 入口
// ---------------------------------------------------------------------------

const base = process.env.JENNY_PROBE_BASE ?? null;

function cli(dir: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ["src/jenny.ts", ...args], { cwd: join(dir, "compiler"), encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const cliCases: { readonly name: string; readonly body: string }[] = [
  { name: "ok.jni", body: jni(`pub struct W { pub a: i64, pub b: i64 }`, workloadTest) },
  {
    name: "mixed.jni",
    body: jni(
      `pub struct W { pub a: i64, pub b: i64 }`,
      `${workloadTest}
test "boom" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  assert(v[0] == 2)
}`,
    ),
  },
  { name: "bad.jn", body: `fn f() -> i64 { val x: i64 = "bad"\n return x }\n` },
];

probe("H11", "不带 --profile 的 jenny run（文本 / --json / --all / check 失败）与基线 CLI 逐字符、退出码一致", () => {
  if (base === null || !existsSync(join(base, "compiler", "src", "jenny.ts"))) {
    throw new Error("未提供 JENNY_PROBE_BASE（基线副本根），跳过不算通过");
  }
  const dir = mkdtempSync(join(tmpdir(), "jenny_acc_cli_"));
  try {
    for (const c of cliCases) {
      const f = join(dir, c.name);
      writeFileSync(f, c.body, "utf8");
      for (const flags of [[], ["--json"], ["--all"], ["--all", "--json"]]) {
        const a = cli(root, ["run", f, ...flags]);
        const b = cli(base, ["run", f, ...flags]);
        assert.equal(a.status, b.status, `${c.name} ${flags.join(" ")} 退出码`);
        assert.equal(a.stdout, b.stdout, `${c.name} ${flags.join(" ")} stdout`);
        assert.equal(a.stderr, b.stderr, `${c.name} ${flags.join(" ")} stderr`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

probe("H12", "CLI --profile：失败测试带 aborted 标记、退出码不变；--profile=x 等未知开关仍被拒；check 失败文本分支与不带时一致", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_acc_cli2_"));
  try {
    const mixed = join(dir, "mixed.jni");
    writeFileSync(mixed, cliCases[1]!.body, "utf8");
    const plain = cli(root, ["run", mixed]);
    const withP = cli(root, ["run", mixed, "--profile"]);
    assert.equal(withP.status, plain.status);
    assert.equal(plain.status, 1);
    assert.ok(withP.stdout.startsWith(plain.stdout), "带 --profile 只在末尾追加摘要");
    assert.match(withP.stdout, /boom \[aborted\]/);
    const j = JSON.parse(cli(root, ["run", mixed, "--json", "--profile"]).stdout) as {
      outcomes: { name: string; kind: string; profile?: TestProfileReport }[];
      costModelVersion?: number;
    };
    assert.equal(j.costModelVersion, 1);
    const boom = j.outcomes.find((o) => o.name === "boom");
    assert.ok(boom?.profile !== undefined && boom.profile.aborted === true);
    const wl = j.outcomes.find((o) => o.name === "workload");
    assert.ok(wl?.profile !== undefined && wl.profile.aborted === false);
    const unk = cli(root, ["run", mixed, "--profile=1"]);
    assert.equal(unk.status, 1, "未知开关 --profile=1 应被拒");
    const bad = join(dir, "bad.jn");
    writeFileSync(bad, cliCases[2]!.body, "utf8");
    const b0 = cli(root, ["run", bad]);
    const b1 = cli(root, ["run", bad, "--profile"]);
    assert.equal(b1.status, b0.status);
    assert.equal(b1.stdout, b0.stdout);
    assert.equal(b1.stderr, b0.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// H13：全语料零语义入侵（spec_corpus 每个单元 × 每个自由函数 × 4 个驱动变体，关/开态逐条对照）
// ---------------------------------------------------------------------------

function caseFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      const main = join(p, "case.jn");
      if (existsSync(main)) out.push(main);
      else out.push(...caseFiles(p));
    } else if (name.endsWith(".jn")) out.push(p);
  }
  return out;
}

probe("H13", "spec_corpus 全语料（含反例）× 驱动 4 变体：关/开态 outcome、events、minorEvents、stepCount 全等，开态每条都挂 profile", () => {
  const files = caseFiles(join(compilerDir, "tests", "spec_corpus"));
  let units = 0;
  let outcomes = 0;
  let skipped = 0;
  let overflowStepDiffs = 0;
  const diffs: string[] = [];
  for (const file of files) {
    const vnext = /\/\/\s*vnext:\s*true/.test(readHead(file));
    let mk: (on: boolean) => { ld: Loaded; d: ReturnType<typeof collectDecls> };
    try {
      const r = checkFile(file, vnext);
      const asts = r.current.segs.map((s) => ({ file: s.ast.span.file, ast: s.ast, fenceKind: s.segment.fenceKind }));
      const sib = siblingPath(file);
      if (sib !== null && existsSync(sib)) {
        for (const s of loadFile(sib, vnext).segs) asts.push({ file: s.ast.span.file, ast: s.ast, fenceKind: s.segment.fenceKind });
      }
      const dep = dependencyInputs(file, asts.map((x) => x.file));
      const d = collectDecls(asts.map((a) => a.ast));
      mk = (on) => ({ ld: load([...asts, ...dep.extra], 50_000, dep.pkg, { profile: on }), d });
      mk(false);
    } catch {
      skipped += 1;
      continue;
    }
    units += 1;
    const off = mk(false);
    const on = mk(true);
    if (off.d.fns.size === 0) continue;
    let overflowSeen = false;
    for (const decl of off.d.fns.values()) {
      for (let v = 0; v < 4; v++) {
        let a: TestOutcome | string;
        let b: TestOutcome | string;
        try {
          a = drive(off.ld, decl, off.d, v);
        } catch (e) {
          a = `<throw ${(e as Error).message}>`;
        }
        try {
          b = drive(on.ld, decl, on.d, v);
        } catch (e) {
          b = `<throw ${(e as Error).message}>`;
        }
        outcomes += 1;
        if (typeof a !== "string" && a.kind === "fault" && /STACK_OVERFLOW|栈溢出/.test(`${a.fault ?? ""} ${a.detail}`)) overflowSeen = true;
        const sa = typeof a === "string" ? a : JSON.stringify(a);
        const sb = typeof b === "string" ? b : JSON.stringify(strip(b));
        if (sa !== sb) diffs.push(`${file.slice(compilerDir.length + 1)} ${decl.name}#${v}: off=${sa.slice(0, 160)} on=${sb.slice(0, 160)}`);
        else if (typeof b !== "string" && b.kind !== "unrunnable" && b.profile === undefined) {
          diffs.push(`${file.slice(compilerDir.length + 1)} ${decl.name}#${v}: 开态缺 profile（kind=${b.kind}）`);
        }
      }
    }
    if (JSON.stringify(on.ld.rt.events) !== JSON.stringify(off.ld.rt.events)) diffs.push(`${file}: events 不等`);
    if (JSON.stringify(on.ld.rt.minorEvents) !== JSON.stringify(off.ld.rt.minorEvents)) diffs.push(`${file}: minorEvents 不等`);
    // JS 宿主栈溢出（STACK_OVERFLOW）发生的递归深度随 JIT 分层与帧大小浮动（基线副本同进程两次装载也有 ±1 层差异，见报告），
    // 这类单元只比 outcome，不比累计 stepCount
    if (on.ld.rt.stepCount !== off.ld.rt.stepCount && !overflowSeen) diffs.push(`${file}: stepCount ${off.ld.rt.stepCount} vs ${on.ld.rt.stepCount}`);
    if (on.ld.rt.stepCount !== off.ld.rt.stepCount && overflowSeen) overflowStepDiffs += 1;
  }
  console.log(`   H13 统计：文件 ${files.length}，装载成功单元 ${units}，装载失败跳过 ${skipped}，对照驱动结果 ${outcomes} 条，差异 ${diffs.length}；STACK_OVERFLOW 单元累计步数浮动（不计差异）${overflowStepDiffs} 个`);
  assert.equal(diffs.length, 0, diffs.slice(0, 10).join("\n"));
});

import { readFileSync } from "node:fs";
function readHead(f: string): string {
  return readFileSync(f, "utf8").slice(0, 2000);
}

console.log(`\n留出探针：通过 ${passed}，失败 ${failed}。`);
process.exit(failed === 0 ? 0 : 1);
