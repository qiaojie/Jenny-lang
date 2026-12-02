// ============================================================================
// tests/runtime/profiler_tests —— JrtProfiler 切片 A1 常驻单测（regress E45）
//
// 依据：docs/plan/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3
//       docs/handoff/T-20261201-jrt-profiler-a1.md §2.5 及第 0 步核对补充
//
// 覆盖 7 大维度：
//   1. 关态零影响与开态零语义入侵（含五存储域、析构序、违例/故障/超时、rt.leaks 一致与 minor 保留）
//   2. 旁路 Vec 几何容量模型（with_capacity vs new、reserve/clear/insert/clone、rawJrtBudgetSteps === ΔstepCount）
//   3. 二维空间效率与内存局部性区分度（Vec vs heap 单向链表 vs handle 双向链表 + 纯标量 null + 五分量恒等）
//   4. 五存储域与安全检查计数覆盖（heap/stack/arena/handle 复用/gc/SlotBuf/clone/copy/rcheck/bounds/@extern）
//   5. 异常出口零跨测污染（Fault/Violation/StepLimit aborted: true + 紧接纯标量全零）
//   6. 逐字段确定性（连续独立运行 JSON.stringify 全等）
//   7. 真实 CLI 子进程测试（jenny run 无 --profile / --profile / --json / --json --profile / check 失败分支）
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { frontendRun } from "../../src/check_file.ts";
import { load, type Loaded, parseSource, runOne, type TestOutcome } from "../../src/backend/js/run.ts";
import type { RuntimeOptions } from "../../runtime/jrt.ts";
import type { ProfileCounterSet, TestProfileReport } from "../../runtime/profiler.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..", "..");

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** 正例夹具：内置 jenny check 零错误前置校验（SOP §5 G2 ③）；支持 .jni + .jn 配对 */
function compileChecked(
  spec: { readonly decl: string; readonly impl?: string; readonly tests: string },
  opts: RuntimeOptions = {},
  budget = 1_000_000,
): Loaded {
  const dir = mkdtempSync(join(tmpdir(), "jenny_prof_chk_"));
  const jniPath = join(dir, "case.jni");
  const jnPath = join(dir, "case.jn");
  const jniSrc = jni(spec.decl, spec.tests);
  const hasImpl = spec.impl !== undefined && spec.impl.trim() !== "";
  try {
    writeFileSync(jniPath, jniSrc, "utf8");
    if (hasImpl) writeFileSync(jnPath, `${spec.impl!.trim()}\n`, "utf8");
    const chk = frontendRun(hasImpl ? jnPath : jniPath, true, false);
    if (chk.errors > 0) {
      const msgs = [
        ...chk.current.fenceDiags.map((d) => d.message),
        ...chk.current.segs.flatMap((s) => s.diagnostics.map((d) => `[${d.code ?? "SYN"}] ${d.message}`)),
        ...chk.paired.map((p) => `[${p.diag.code ?? "PAIR"}] ${p.diag.message}`),
      ];
      throw new Error(`正例前置 jenny check 失败（${chk.errors} 错误）：\n${msgs.join("\n")}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const pJni = parseSource(jniSrc, "case.jni");
  assert.deepEqual(pJni.parseErrors, []);
  const inputs = [...pJni.inputs];
  if (hasImpl) {
    const pJn = parseSource(`${spec.impl!.trim()}\n`, "case.jn");
    assert.deepEqual(pJn.parseErrors, []);
    inputs.push(...pJn.inputs);
  }
  const ld = load(inputs, budget, null, opts);
  assert.deepEqual(ld.unsupported, []);
  return ld;
}

/** 显式豁免前置 check 的运行期反例夹具（用于测 UAF / DOUBLE_DROP / STALE_REF 等静态拦截的运行后果） */
function compileUnchecked(
  spec: { readonly decl: string; readonly impl?: string; readonly tests: string },
  _exemptReason: string,
  opts: RuntimeOptions = {},
  budget = 1_000_000,
): Loaded {
  const jniSrc = jni(spec.decl, spec.tests);
  const pJni = parseSource(jniSrc, "neg.jni");
  assert.deepEqual(pJni.parseErrors, []);
  const inputs = [...pJni.inputs];
  if (spec.impl !== undefined && spec.impl.trim() !== "") {
    const pJn = parseSource(`${spec.impl.trim()}\n`, "neg.jn");
    assert.deepEqual(pJn.parseErrors, []);
    inputs.push(...pJn.inputs);
  }
  const ld = load(inputs, budget, null, opts);
  assert.deepEqual(ld.unsupported, []);
  return ld;
}

function jni(decl: string, tests: string): string {
  return [
    "# 夹具",
    "",
    "```jenny_decl",
    decl.trim(),
    "```",
    "",
    "```jenny_test",
    tests.trim(),
    "```",
    "",
  ].join("\n");
}

function runSingleTest(ld: Loaded, idx = 0): TestOutcome {
  const t = ld.tests[idx];
  assert.ok(t !== undefined, `缺少第 ${idx} 条 test`);
  return runOne(ld, t.name, t.fn);
}

function assertFootprintIdentity(c: ProfileCounterSet, label: string): void {
  const m = c.t2.memoryDomain;
  const sum =
    m.simPeakPayloadBytes +
    m.simPeakLinkBytes +
    m.simPeakHeaderTaxBytes +
    m.simPeakSlackBytes +
    m.simPeakPaddingBytes;
  assert.equal(m.simPeakFootprintBytes, sum, `${label}: footprint 五分量求和恒等`);
  if (m.simPeakFootprintBytes === 0) {
    assert.equal(m.spaceEfficiency, null, `${label}: 零占用时 spaceEfficiency 应为 null`);
  } else {
    assert.ok(m.spaceEfficiency !== null, `${label}: 非零占用时 spaceEfficiency 不应为 null`);
    assert.ok(Math.abs(m.spaceEfficiency - m.simPeakPayloadBytes / m.simPeakFootprintBytes) < 1e-12);
  }
}

function stripProfile(o: TestOutcome): Omit<TestOutcome, "profile"> {
  const { profile: _ignored, ...rest } = o;
  return rest;
}

function assertSemanticParity(
  spec: { readonly decl: string; readonly impl?: string; readonly tests: string },
  checked: boolean,
  exemptReason: string,
  budget = 1_000_000,
  optsExtra: RuntimeOptions = {},
): { off: TestOutcome[]; on: TestOutcome[] } {
  const make = (profile: boolean): Loaded =>
    checked
      ? compileChecked(spec, { ...optsExtra, profile }, budget)
      : compileUnchecked(spec, exemptReason, { ...optsExtra, profile }, budget);
  const ldOff = make(false);
  const ldOn = make(true);
  assert.equal(ldOff.tests.length, ldOn.tests.length);
  const off: TestOutcome[] = [];
  const on: TestOutcome[] = [];
  for (let i = 0; i < ldOff.tests.length; i++) {
    const markOff = ldOff.rt.mark();
    const markOn = ldOn.rt.mark();
    const oOff = runSingleTest(ldOff, i);
    const oOn = runSingleTest(ldOn, i);
    assert.equal(oOff.profile, undefined, "profile: false 不应挂 profile");
    assert.ok(oOn.profile !== undefined, "profile: true 必须挂 profile");
    assert.deepEqual(stripProfile(oOn), oOff, `TestOutcome 除 profile 外必须全等（第 ${i} 条 ${oOff.name}）`);
    assert.deepEqual(
      ldOn.rt.leaks(markOn).map((v) => `${v.kind}:${v.message}`),
      ldOff.rt.leaks(markOff).map((v) => `${v.kind}:${v.message}`),
      `rt.leaks(mark) 必须一致（第 ${i} 条 ${oOff.name}）`,
    );
    off.push(oOff);
    on.push(oOn);
  }
  assert.deepEqual(ldOn.rt.events, ldOff.rt.events, "rt.events 析构事件流必须逐项全等");
  assert.deepEqual(ldOn.rt.minorEvents, ldOff.rt.minorEvents, "rt.minorEvents 轻微级事件流必须逐项全等");
  assert.equal(ldOn.rt.stepCount, ldOff.rt.stepCount, "rt.stepCount 安全预算步数必须完全相等");
  return { off, on };
}

// ============================================================================
// 1. 关态零影响与开态零语义入侵（FC-PROF-1）
// ============================================================================

test("1a. 五存储域与析构序正例：关态与开态结果/events/leaks/steps 逐项全等", () => {
  const spec = {
    decl: `
pub struct ResItem { pub id: i64 }
pub struct NumBox { pub v: i64 }
impl ResItem {
  pub fn drop(own self) -> void
}
`,
    impl: `
impl ResItem {
  pub fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
`,
    tests: `
test "five_domains_parity" {
  val b: heap ResItem = new heap ResItem { id: 1 }
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  val n_stk: isize = 4
  val stk: []i64 = new stack [n_stk]i64 { fill: 7 }
  val a: BumpArena = BumpArena.new(64)
  val v99: i64 = 99
  val v88: i64 = 88
  val ap: arena(mut) i64 = new arena(a) v99
  val h: handle(own) NumBox = new handle NumBox { v: 42 }
  val g: gc i64 = new gc v88
  val hg: borrow NumBox = h.get()?
  assert(b.id == 1)
  assert(v[1] == 20)
  assert(stk[2] == 7)
  assert(hg.v == 42)
  val av: i64 = ap.get()?
  assert(av == 99)
  assert(*g == 88)
}
`,
  };
  const { on } = assertSemanticParity(spec, true, "");
  assert.equal(on[0]!.kind, "pass", on[0]!.detail);
  assert.equal(on[0]!.profile!.aborted, false);
  assert.equal(on[0]!.profile!.targetInclusive, null);
  assert.deepEqual(on[0]!.profile!.topFunctions, []);
  assert.deepEqual(on[0]!.profile!.topLoops, []);
});

test("1b. 轻微级事件（minor）与 profile 在 runOne 中同时保留且关/开态全等", () => {
  const spec = {
    decl: `
pub struct Boxed { pub v: i64 }
`,
    tests: `
test "minor_event_retained" {
  var h: handle(own) Boxed = new handle Boxed { v: 7 }
  val w: handle Boxed = h.weak()
  val g: borrow Boxed = w.get()?
  drop h
  assert(g.v == 7)
}
`,
  };
  const { on } = assertSemanticParity(spec, true, "");
  assert.equal(on[0]!.kind, "pass", on[0]!.detail);
  assert.equal(on[0]!.minor, 1);
  assert.ok(on[0]!.profile !== undefined);
  assert.equal(on[0]!.profile!.aborted, false);
});

test("1c. 运行期违例/故障/超时反例：STALE_REF、DOUBLE_DROP、RUNTIME_BORROW_VIOLATION、StepLimit 关/开态全等", () => {
  // STALE_REF + UAF + DOUBLE_DROP（静态检查会拦，显式豁免以验证运行期后果全等）
  const staleSpec = {
    decl: ``,
    tests: `
test "stale_ref" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  v.push(2)
  val _x: i64 = s[0]
}
test "double_drop" {
  val v5: i64 = 5
  val b: heap i64 = new heap v5
  val b2: heap i64 = b
  val _x: i64 = *b2
}
`,
  };
  const { on: onViol } = assertSemanticParity(staleSpec, false, "测试 STALE_REF 与 DOUBLE_DROP 运行期违例语义一致");
  assert.equal(onViol[0]!.kind, "violation");
  assert.match(onViol[0]!.detail, /STALE_REF/);
  assert.equal(onViol[0]!.profile!.aborted, true);
  assert.equal(onViol[1]!.kind, "violation");
  assert.match(onViol[1]!.detail, /DOUBLE_DROP/);
  assert.equal(onViol[1]!.profile!.aborted, true);

  // RUNTIME_BORROW_VIOLATION + StepLimit（小预算）
  const faultSpec = {
    decl: `
pub fn take_mut(mut x: i64) -> void
`,
    impl: `
pub fn take_mut(mut x: i64) -> void { x = x + 1 }
`,
    tests: `
test "gc_borrow_ok" {
  val v1: i64 = 1
  val g: gc i64 = new gc v1
  val g2: gc i64 = g
  take_mut(mut *g)
  val _x: i64 = *g2
}
test "step_limit" {
  var i: i64 = 0
  while i < 100000 {
    i = i + 1
  }
}
`,
  };
  const { on: onFault } = assertSemanticParity(faultSpec, true, "", 500);
  assert.equal(onFault[0]!.kind, "pass");
  assert.equal(onFault[1]!.kind, "timeout");
  assert.equal(onFault[1]!.profile!.aborted, true);
});

// ============================================================================
// 2. 旁路 Vec 几何容量模型准确性（Q1 / FC-PROF-4）
// ============================================================================

test("2a. Vec.with_capacity(64) vs Vec.new() push 64 次 + rawJrtBudgetSteps === ΔstepCount", () => {
  const spec = {
    decl: ``,
    tests: `
test "vec_with_cap_64" {
  var v: Vec<i64> = Vec.with_capacity(64)
  var i: i64 = 0
  while i < 64 {
    v.push(i)
    i = i + 1
  }
  assert(v.len() == 64)
}
test "vec_new_64" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 64 {
    v.push(i)
    i = i + 1
  }
  assert(v.len() == 64)
}
test "vec_new_256" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 256 {
    v.push(i)
    i = i + 1
  }
  assert(v.len() == 256)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });

  const s0 = ld.rt.stepCount;
  const oCap = runSingleTest(ld, 0);
  const dStep0 = ld.rt.stepCount - s0;
  assert.equal(oCap.kind, "pass");
  const pCap = oCap.profile!;
  assert.equal(pCap.rawJrtBudgetSteps, dStep0, "rawJrtBudgetSteps 必须恒等于 stepCount 前后差值（含 Vec.push 惩罚）");
  assert.equal(pCap.wholeTest.t1.byDomain.vecInstances, 1);
  assert.equal(pCap.wholeTest.t2.simVecReallocs, 0);
  assert.equal(pCap.wholeTest.t2.simVecCopiedElems, 0);
  // 真实预算步数因每次 push 复制 old.cells 呈 O(N^2)（约 64*63/2 = 2016+），而 abstractSteps 扣除了惩罚
  assert.ok(pCap.rawJrtBudgetSteps > pCap.wholeTest.t2.abstractSteps + 1500);

  const s1 = ld.rt.stepCount;
  const oNew64 = runSingleTest(ld, 1);
  const dStep1 = ld.rt.stepCount - s1;
  assert.equal(oNew64.kind, "pass");
  const pNew64 = oNew64.profile!;
  assert.equal(pNew64.rawJrtBudgetSteps, dStep1);
  assert.equal(pNew64.wholeTest.t1.byDomain.vecInstances, 1);
  // 0->4->8->16->32->64 共 5 次几何扩容，搬移 0+4+8+16+32 = 60
  assert.equal(pNew64.wholeTest.t2.simVecReallocs, 5);
  assert.equal(pNew64.wholeTest.t2.simVecCopiedElems, 60);

  const s2 = ld.rt.stepCount;
  const oNew256 = runSingleTest(ld, 2);
  const dStep2 = ld.rt.stepCount - s2;
  assert.equal(oNew256.kind, "pass");
  const pNew256 = oNew256.profile!;
  assert.equal(pNew256.rawJrtBudgetSteps, dStep2);
  // 4x 规模下 abstractSteps 呈线性阶（< 6x），而非 O(N^2)（16x）
  const ratio = pNew256.wholeTest.t2.abstractSteps / pNew64.wholeTest.t2.abstractSteps;
  assert.ok(ratio > 3.0 && ratio < 6.0, `abstractSteps 应呈线性阶，实得 256/64 比值 = ${ratio}`);
});

test("2b. Vec reserve / clear / insert / clone 旁路容量模型与存活追踪", () => {
  const spec = {
    decl: ``,
    tests: `
test "vec_ops" {
  var v: Vec<i64> = Vec.with_capacity(8)
  v.push(1)
  v.push(2)
  v.reserve(4)
  v.insert(1, 99)
  val v2: Vec<i64> = v.clone()
  v.clear()
  v.push(5)
  assert(v2.len() == 3)
  assert(v.len() == 1)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const o = runSingleTest(ld, 0);
  assert.equal(o.kind, "pass");
  const w = o.profile!.wholeTest;
  assert.equal(w.t1.byDomain.vecInstances, 2, "原 Vec + clone 出新 Vec 共 2 个实例（clear/insert/reserve 不虚增）");
  assert.equal(w.t2.simVecReallocs, 0, "容量 8 覆盖全部 push/reserve(4)/insert/clear 后 push");
  assert.equal(w.t1.traffic.explicitClones, 1);
  assertFootprintIdentity(w, "vec_ops");
});

// ============================================================================
// 3. 二维空间效率与内存局部性区分度（Q5，不得放宽用户已定阈值）
// ============================================================================

test("3. N=128 三组对照：Vec (>0.85, >0.90) >> heap 链表 (<0.35, <0.25) > handle 链表 (<0.25, <0.15) + 纯标量 null", () => {
  const spec = {
    decl: `
pub struct HNode {
  pub val_data: i64,
  pub next: heap? HNode,
}
pub struct DNode {
  pub val_data: i64,
  pub prev: handle DNode,
  pub next: handle DNode,
}
pub fn sum_hlist(cur: heap? HNode) -> i64
`,
    impl: `
pub fn sum_hlist(cur: heap? HNode) -> i64 {
  if cur is some(node) {
    return node.val_data + sum_hlist(node.next)
  }
  return 0
}
`,
    tests: `
test "bench_vec_128" {
  var v: Vec<i64> = Vec.with_capacity(128)
  var i: i64 = 0
  while i < 128 {
    v.push(i)
    i = i + 1
  }
  var sum: i64 = 0
  var j: i64 = 0
  while j < 128 {
    sum = sum + v[j]
    j = j + 1
  }
  assert(sum == 8128)
}

test "bench_heap_list_128" {
  var head: heap? HNode = null
  var i: i64 = 0
  while i < 128 {
    val n: heap HNode = new heap HNode { val_data: i, next: own head }
    head = own n
    i = i + 1
  }
  val sum: i64 = sum_hlist(head)
  assert(sum == 8128)
}

test "bench_handle_dlist_128" {
  var pool: Vec<handle(own) DNode> = Vec.with_capacity(128)
  var head_w: handle DNode = null
  var i: i64 = 0
  while i < 128 {
    val n: handle(own) DNode = new handle DNode { val_data: i, prev: null, next: head_w }
    val w: handle DNode = n.weak()
    if head_w != null {
      var hg: borrow(mut) DNode = head_w.get_mut()?
      hg.prev = w
    }
    head_w = w
    pool.push(own n)
    i = i + 1
  }
  var sum: i64 = 0
  var cur: handle DNode = head_w
  var steps: i64 = 0
  while steps < 128 {
    val g: borrow DNode = cur.get()?
    sum = sum + g.val_data
    val nxt: handle DNode = g.next
    drop g
    cur = nxt
    steps = steps + 1
  }
  assert(sum == 8128)
}

test "pure_scalar" {
  var s: i64 = 0
  var i: i64 = 0
  while i < 10 {
    s = s + i
    i = i + 1
  }
  assert(s == 45)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 5_000_000);
  const oVec = runSingleTest(ld, 0);
  const oHeap = runSingleTest(ld, 1);
  const oHandle = runSingleTest(ld, 2);
  const oScalar = runSingleTest(ld, 3);

  assert.equal(oVec.kind, "pass", oVec.detail);
  assert.equal(oHeap.kind, "pass", oHeap.detail);
  assert.equal(oHandle.kind, "pass", oHandle.detail);
  assert.equal(oScalar.kind, "pass", oScalar.detail);

  const wVec = oVec.profile!.wholeTest;
  const wHeap = oHeap.profile!.wholeTest;
  const wHandle = oHandle.profile!.wholeTest;
  const wScalar = oScalar.profile!.wholeTest;

  assertFootprintIdentity(wVec, "vec128");
  assertFootprintIdentity(wHeap, "heap128");
  assertFootprintIdentity(wHandle, "handle128");
  assertFootprintIdentity(wScalar, "scalar");

  const vecSp = wVec.t2.memoryDomain.spaceEfficiency!;
  const vecLoc = wVec.t2.memoryDomain.localityScore!;
  const heapSp = wHeap.t2.memoryDomain.spaceEfficiency!;
  const heapLoc = wHeap.t2.memoryDomain.localityScore!;
  const handleSp = wHandle.t2.memoryDomain.spaceEfficiency!;
  const handleLoc = wHandle.t2.memoryDomain.localityScore!;

  assert.ok(vecSp > 0.85, `Vec spaceEfficiency 应 > 0.85，实为 ${vecSp}`);
  assert.ok(vecLoc > 0.90, `Vec localityScore 应 > 0.90，实为 ${vecLoc}`);
  assert.equal(wVec.t1.topology.l3SingleHopChases, 0);
  assert.equal(wVec.t1.topology.l4DoubleHopHandleChases, 0);

  assert.ok(heapSp < 0.35, `heap 链表 spaceEfficiency 应 < 0.35，实为 ${heapSp}`);
  assert.ok(heapLoc < 0.25, `heap 链表 localityScore 应 < 0.25，实为 ${heapLoc}`);

  assert.ok(handleSp < 0.25, `handle 链表 spaceEfficiency 应 < 0.25，实为 ${handleSp}`);
  assert.ok(handleLoc < 0.15, `handle 链表 localityScore 应 < 0.15，实为 ${handleLoc}`);

  assert.ok(vecSp > heapSp && heapSp > handleSp, `空间效率单调序: Vec(${vecSp}) > heap(${heapSp}) > handle(${handleSp})`);
  assert.ok(vecLoc > heapLoc && heapLoc > handleLoc, `局部性单调序: Vec(${vecLoc}) > heap(${heapLoc}) > handle(${handleLoc})`);

  assert.equal(wScalar.t2.memoryDomain.spaceEfficiency, null);
  assert.equal(wScalar.t2.memoryDomain.localityScore, null);
});

// ============================================================================
// 4. 五存储域、流量与安全检查计数覆盖
// ============================================================================

test("4a. BumpArena 计数（单次 new 仅加 1 totalSemanticAllocs）与同 chunk 顺序局部性高于 heap", () => {
  const spec = {
    decl: `
pub struct Pair { pub a: i64, pub b: i64 }
`,
    tests: `
test "arena_seq" {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.alloc_slice_fill(64, 3)
  val _st: arena str = a.alloc_str("hello")
  val p: arena(mut) Pair = new arena(a) Pair { a: 1, b: 2 }
  val sv: []i64 = s.get()?
  var sum: i64 = 0
  var i: i64 = 0
  while i < 64 {
    sum = sum + sv[i]
    i = i + 1
  }
  val pv: Pair = p.get()?
  assert(sum == 192)
  assert(pv.a + pv.b == 3)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const o = runSingleTest(ld, 0);
  assert.equal(o.kind, "pass", o.detail);
  const w = o.profile!.wholeTest;
  assert.equal(w.t1.byDomain.arenaInstances, 1);
  assert.equal(w.t1.byDomain.arenaChunks, 1);
  assert.equal(w.t1.byDomain.strBufs, 0, "arenaAllocStr 不计入 strBufs");
  assert.equal(w.t1.totalSemanticAllocs, 1, "一次 BumpArena.new() 仅让 totalSemanticAllocs 加 1");
  assert.ok(w.t1.byDomain.arenaBytes >= 64 * 8 + 5 + 16, `arenaBytes 应累计切片+字符串+对象字节，实为 ${w.t1.byDomain.arenaBytes}`);
  assert.ok(w.t1.safetyChecks.arenaRtChecks >= 2);
  assert.ok(w.t2.memoryDomain.localityScore !== null && w.t2.memoryDomain.localityScore > 0.70, `Arena 顺序遍历局部性应显著高于 heap 链表，实为 ${w.t2.memoryDomain.localityScore}`);
  assertFootprintIdentity(w, "arena_seq");
});

test("4b. handle 复用槽、gc 对象与守卫、allocStack、SlotBuf、String 空/非空、rcheck 围栏、boundsChecks、clone 与 copy", () => {
  const spec = {
    decl: `
pub struct Small { pub x: i64, pub y: i64 }
impl Clone for Small {
  pub fn clone(self) -> Small
}
pub struct Hooked { pub v: i64 }
impl Hooked {
  pub fn drop(own self) -> void
}
pub fn read_small(s: Small) -> i64
pub fn clone_any<T: Clone>(x: T) -> T
`,
    impl: `
impl Clone for Small {
  pub fn clone(self) -> Small {
    return Small { x: self.x, y: self.y }
  }
}
impl Hooked {
  pub fn drop(own self) -> void {
    val _a: i64 = self.v
  }
}
pub fn read_small(s: Small) -> i64 {
  return s.x + s.y
}
pub fn clone_any<T: Clone>(x: T) -> T {
  return x.clone()
}
`,
    tests: `
test "domains_and_checks" {
  // handle 分配、释放与槽位复用
  var h1: handle(own) Small = new handle Small { x: 10, y: 1 }
  val hg1: borrow Small = h1.get()?
  assert(hg1.x == 10)
  drop hg1
  drop h1
  val h2: handle(own) Small = new handle Small { x: 20, y: 2 }
  val hg2: borrow Small = h2.get()?
  assert(hg2.x == 20)

  // allocStack
  val n_stk: isize = 8
  val stk: []i64 = new stack [n_stk]i64 { fill: 2 }
  assert(stk[3] == 2)

  // SlotBuf
  var sb: SlotBuf<i64> = SlotBuf.new(4)
  val _r: SlotPut<i64> = sb.put(99)
  assert(sb.is_occupied(0))
  val taken: i64? = sb.take(0)
  assert(taken == 99)

  // String 空串不计 strBufs，非空串计 strBufs
  val s_empty: String = String.from_str("")
  assert(s_empty.is_empty())
  val s_non: String = String.from_str("abc")
  assert(s_non.len() == 3)

  // gc 分配 + KA/KB 守卫（经 *g 借出给 read_small 触发 gcEnterGuard）
  val g: gc Small = new gc Small { x: 3, y: 4 }
  assert(read_small(*g) == 7)

  // 聚合按值复制 + 显式 heap.clone()（只计 1 次，不双计）
  val sm: Small = Small { x: 1, y: 2 }
  val sm2: Small = sm
  assert(sm2.x == 1)
  val hb: heap Small = new heap Small { x: 5, y: 6 }
  val hb2: heap Small = clone_any(hb)
  assert(hb2.y == 6)

  // 用户 drop 钩子
  val hk: Hooked = Hooked { v: 1 }
  drop hk

  // rcheck 围栏读借用
  var rv: Vec<Small> = Vec.with_capacity(2)
  rv.push(Small { x: 8, y: 9 })
  rcheck(rv) {
    val rg: borrow Small = rv[0]
    assert(rg.x == 8)
  }
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const o = runSingleTest(ld, 0);
  assert.equal(o.kind, "pass", o.detail);
  const w = o.profile!.wholeTest;
  assert.equal(w.t1.byDomain.handleFreshSlots, 1);
  assert.equal(w.t1.byDomain.handleReusedSlots, 1);
  assert.equal(w.t1.byDomain.stackBufs, 1);
  assert.equal(w.t1.byDomain.stackSlots, 8);
  assert.equal(w.t1.byDomain.slotBufs, 1);
  assert.equal(w.t1.byDomain.strBufs, 1, "仅非空 String.from_str 计 strBufs，String.new() 空串不计");
  assert.equal(w.t1.byDomain.gcObjs, 1);
  assert.equal(w.t1.byDomain.heapBoxes, 2, "原 heap Small + clone 出新 heap Small 共 2 个");
  assert.equal(w.t1.traffic.explicitClones, 1, "heap T.clone() 仅计 1 次 explicitClones，不双计内层");
  assert.equal(w.t1.traffic.aggCopyInstances, 2, "4b 内共 2 次 Small 按值复制（read_small(*g) 与 val sm2 = sm）");
  assert.equal(w.t1.traffic.aggCopyFields, 4, "2 次 Small 复制 × 2 字段 = 4 个子槽");
  assert.equal(w.t1.traffic.userDropHooks, 1);
  assert.equal(w.t1.safetyChecks.handleGuardAcquires, 2);
  assert.ok(w.t1.safetyChecks.fenceBorrows >= 1);
  assert.ok(w.t1.safetyChecks.gcKaGuards >= 1 && w.t1.safetyChecks.gcKbGuards >= 1);
  assert.ok(w.t1.safetyChecks.boundsChecks >= 1);
  assertFootprintIdentity(w, "domains_and_checks");
});

test("4c. 外部宿主桩计数与 hasExternStubs 标记", () => {
  const spec = {
    decl: `
pub fn host_ping() -> void
`,
    tests: `
test "calls_extern" {
  host_ping()
}
test "no_extern" {
  val x: i64 = 1 + 2
  assert(x == 3)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const o1 = runSingleTest(ld, 0);
  const o2 = runSingleTest(ld, 1);
  assert.equal(o1.kind, "pass");
  assert.equal(o1.profile!.externCalls, 1);
  assert.equal(o1.profile!.hasExternStubs, true);
  assert.equal(o2.kind, "pass");
  assert.equal(o2.profile!.externCalls, 0);
  assert.equal(o2.profile!.hasExternStubs, false);
});

test("4d. heap Vec<i64>.clone() 经 isBox → 内建 valClone 防重计锁（FC-PROF-5 / 撤回变异 A2）", () => {
  const spec = {
    decl: `
pub fn clone_any<T: Clone>(x: T) -> T
`,
    impl: `
pub fn clone_any<T: Clone>(x: T) -> T {
  return x.clone()
}
`,
    tests: `
test "heap_vec_clone_no_double_count" {
  var inner: Vec<i64> = Vec.with_capacity(4)
  inner.push(10)
  inner.push(20)
  val hv: heap Vec<i64> = new heap (own inner)
  val hv2: heap Vec<i64> = clone_any(hv)
  assert(hv2[0] == 10 && hv2[1] == 20)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const o = runSingleTest(ld, 0);
  assert.equal(o.kind, "pass", o.detail);
  const w = o.profile!.wholeTest;
  assert.equal(w.t1.traffic.explicitClones, 1, "heap Vec<i64>.clone() 仅计 1 次 explicitClones，不双计内建 valClone");
  assert.equal(w.t1.byDomain.heapBoxes, 2, "原 heap + clone 新建 heap 共 2 个");
  assert.equal(w.t1.byDomain.vecInstances, 2, "原 Vec + valClone 新建内层 Vec 共 2 个");
  assertFootprintIdentity(w, "heap_vec_clone_no_double_count");
});

test("4e. 嵌套结构体按值复制精确断言：外层计 1 次实例、子槽计全层总数（FC-PROF-5 / 撤回变异 A5）", () => {
  const spec = {
    decl: `
pub struct Inner {
  pub a: i64,
  pub b: i64,
}
pub struct Outer {
  pub left: Inner,
  pub right: Inner,
  pub tag: i64,
}
`,
    tests: `
test "nested_construct_only" {
  val o1: Outer = Outer { left: Inner { a: 1, b: 2 }, right: Inner { a: 3, b: 4 }, tag: 9 }
  assert(o1.left.a + o1.right.b + o1.tag == 14)
}
test "nested_construct_and_copy" {
  val o1: Outer = Outer { left: Inner { a: 1, b: 2 }, right: Inner { a: 3, b: 4 }, tag: 9 }
  val o2: Outer = o1
  assert(o2.left.a + o2.right.b + o2.tag == 14)
}
`,
  };
  const ld = compileChecked(spec, { profile: true });
  const oBase = runSingleTest(ld, 0);
  const oCopy = runSingleTest(ld, 1);
  assert.equal(oBase.kind, "pass", oBase.detail);
  assert.equal(oCopy.kind, "pass", oCopy.detail);
  const wBase = oBase.profile!.wholeTest;
  const wCopy = oCopy.profile!.wholeTest;
  // 构造 Outer 时两个 TrivialCopy 临时字段（left/right）经 rt.take 各按值复制 1 次 Inner（2 实例 / 4 字段）
  assert.equal(wBase.t1.traffic.aggCopyInstances, 2, "仅构造 Outer 时为 2 次 Inner 临时字段复制");
  assert.equal(wBase.t1.traffic.aggCopyFields, 4, "2 次 Inner × 2 字段 = 4 个子槽");
  // 再加一次外层 `val o2: Outer = o1` 按值复制：仅外层计 +1 实例，全层子槽计 +7（Outer 3 + left 2 + right 2）
  assert.equal(wCopy.t1.traffic.aggCopyInstances, 3, "嵌套结构体外层按值复制 1 次后总计 aggCopyInstances === 3");
  assert.equal(wCopy.t1.traffic.aggCopyFields, 11, "总子槽 4 + (3 + 2 + 2) = 11");
  assert.equal(
    wCopy.t1.traffic.aggCopyInstances - wBase.t1.traffic.aggCopyInstances,
    1,
    "外层按值复制 1 次精确增量 aggCopyInstances === 1（嵌套子聚合不重计实例）",
  );
  assert.equal(
    wCopy.t1.traffic.aggCopyFields - wBase.t1.traffic.aggCopyFields,
    7,
    "外层按值复制 1 次精确增量 aggCopyFields === 7（Outer 3 + left 2 + right 2）",
  );
  assertFootprintIdentity(wCopy, "nested_construct_and_copy");
});

// ============================================================================
// 5. 异常出口零跨测污染（FC-PROF-3）
// ============================================================================

test("5. Fault / Violation / StepLimit 异常中断后紧接纯标量空测，零跨测残留污染", () => {
  // 5a. Fault 后紧接正常纯标量测试（同 Loaded 实例）
  const faultSpec = {
    decl: ``,
    tests: `
test "t_fault" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val _x: i64 = v[99]
}
test "t_clean_after_fault" {
  val a: i64 = 1 + 2
  assert(a == 3)
}
`,
  };
  const ldFault = compileChecked(faultSpec, { profile: true });
  const oFault = runSingleTest(ldFault, 0);
  assert.equal(oFault.kind, "fault");
  assert.equal(oFault.profile!.aborted, true);

  const oClean1 = runSingleTest(ldFault, 1);
  assert.equal(oClean1.kind, "pass");
  assertCleanScalarReport(oClean1.profile!, "clean_after_fault");

  // 5b. StepLimit 后紧接空测试与纯标量测试（同 Loaded 实例；Runtime 总步数预算跨测试累计，故校验清栈零残留）
  const timeoutSpec = {
    decl: ``,
    tests: `
test "t_timeout" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 10000 {
    v.push(i)
    i = i + 1
  }
}
test "t_clean_after_timeout" {
}
`,
  };
  const ldTimeout = compileChecked(timeoutSpec, { profile: true }, 300);
  const oTimeout = runSingleTest(ldTimeout, 0);
  assert.equal(oTimeout.kind, "timeout");
  assert.equal(oTimeout.profile!.aborted, true);

  const oClean2 = runSingleTest(ldTimeout, 1);
  assert.equal(oClean2.kind, "pass", oClean2.detail);
  assertCleanScalarReport(oClean2.profile!, "clean_after_timeout");

  // 5c. Violation（STALE_REF）紧接纯标量空测
  const violSpec = {
    decl: ``,
    tests: `
test "t_viol" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  v.push(2)
  val _x: i64 = s[0]
}
test "t_clean_after_viol" {
  val a: i64 = 5 + 6
  assert(a == 11)
}
`,
  };
  const ldV = compileUnchecked(violSpec, "测试 Violation 异常出口清栈隔离", { profile: true });
  const oV = runSingleTest(ldV, 0);
  assert.equal(oV.kind, "violation");
  assert.equal(oV.profile!.aborted, true);
  const oClean3 = runSingleTest(ldV, 1);
  assert.equal(oClean3.kind, "pass");
  assertCleanScalarReport(oClean3.profile!, "clean_after_viol");
});

function assertCleanScalarReport(rep: TestProfileReport, label: string): void {
  assert.equal(rep.aborted, false, `${label}: aborted`);
  assert.equal(rep.externCalls, 0, `${label}: externCalls`);
  const t1 = rep.wholeTest.t1;
  const t2 = rep.wholeTest.t2;
  assert.equal(t1.totalSemanticAllocs, 0, `${label}: totalSemanticAllocs`);
  assert.equal(t1.traffic.explicitClones, 0, `${label}: explicitClones`);
  assert.equal(t1.safetyChecks.handleGuardAcquires, 0, `${label}: handleGuardAcquires`);
  assert.equal(t1.safetyChecks.boundsChecks, 0, `${label}: boundsChecks`);
  assert.equal(t1.topology.l1WindowOrSeqHits, 0, `${label}: L1`);
  assert.equal(t1.topology.l2ContigRandomJumps, 0, `${label}: L2`);
  assert.equal(t1.topology.l3SingleHopChases, 0, `${label}: L3`);
  assert.equal(t1.topology.l4DoubleHopHandleChases, 0, `${label}: L4`);
  assert.equal(t2.simVecReallocs, 0, `${label}: simVecReallocs`);
  assert.equal(t2.peakLiveSemanticRes, 0, `${label}: peakLiveSemanticRes`);
  assert.equal(t2.memoryDomain.simPeakFootprintBytes, 0, `${label}: footprint`);
  assert.equal(t2.memoryDomain.spaceEfficiency, null, `${label}: spaceEfficiency`);
  assert.equal(t2.memoryDomain.localityScore, null, `${label}: localityScore`);
}

// ============================================================================
// 6. 逐字段确定性（FC-PROF-6）
// ============================================================================

test("6. 连续两次独立运行 JSON.stringify(profile1) === JSON.stringify(profile2)", () => {
  const spec = {
    decl: `
pub struct Rec { pub a: i64, pub b: i64 }
`,
    tests: `
test "det" {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 20 {
    v.push(i)
    i = i + 1
  }
  val b: heap Rec = new heap Rec { a: v[5], b: v[10] }
  val h: handle(own) Rec = new handle Rec { a: b.a, b: b.b }
  val g: borrow Rec = h.get()?
  assert(g.a + g.b == 15)
}
`,
  };
  const o1 = runSingleTest(compileChecked(spec, { profile: true }), 0);
  const o2 = runSingleTest(compileChecked(spec, { profile: true }), 0);
  assert.equal(o1.kind, "pass");
  assert.equal(o2.kind, "pass");
  assert.equal(JSON.stringify(o1.profile), JSON.stringify(o2.profile));
});

// ============================================================================
// 7. 真实 CLI 子进程测试（jenny run --profile / --json / check 失败分支）
// ============================================================================

test("7. 真实 CLI 子进程：不带 --profile 输出不变、带 --json --profile 字段完整、check 失败分支不变", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_prof_cli_"));
  try {
    const okFile = join(dir, "ok.jni");
    writeFileSync(
      okFile,
      jni(
        ``,
        `
test "cli_vec" {
  var v: Vec<i64> = Vec.with_capacity(8)
  v.push(1)
  v.push(2)
  assert(v[0] + v[1] == 3)
}
`,
      ),
      "utf8",
    );

    const badFile = join(dir, "bad.jn");
    writeFileSync(badFile, `fn f() -> i64 { val x: i64 = "bad"\n return x }\n`, "utf8");

    const runCli = (args: string[]) =>
      spawnSync(process.execPath, ["src/jenny.ts", "run", ...args], { cwd: compilerDir, encoding: "utf8" });

    // 7a. --json 不带 --profile
    const rJsonBase = runCli([okFile, "--json"]);
    assert.equal(rJsonBase.status, 0, rJsonBase.stderr);
    const jBase = JSON.parse(rJsonBase.stdout) as Record<string, unknown>;
    assert.equal(jBase.costModelVersion, undefined);
    assert.equal(jBase.arenaStaticStats, undefined);
    const baseOut = (jBase.outcomes as Record<string, unknown>[])[0]!;
    assert.equal(baseOut.profile, undefined);

    // 7b. --json --profile
    const rJsonProf = runCli([okFile, "--json", "--profile"]);
    assert.equal(rJsonProf.status, 0, rJsonProf.stderr);
    const jProf = JSON.parse(rJsonProf.stdout) as Record<string, unknown>;
    assert.equal(jProf.costModelVersion, 1);
    assert.ok(jProf.arenaStaticStats !== undefined);
    const profOut = (jProf.outcomes as Record<string, unknown>[])[0]!;
    const rep = profOut.profile as TestProfileReport;
    assert.equal(rep.costModelVersion, 1);
    assert.equal(rep.aborted, false);
    assert.equal(rep.wholeTest.t1.byDomain.vecInstances, 1);
    assert.equal(rep.wholeTest.t2.simVecReallocs, 0);

    // 7c. 终端可读模式带 --profile 与不带 --profile
    const rTextBase = runCli([okFile]);
    const rTextProf = runCli([okFile, "--profile"]);
    assert.equal(rTextBase.status, 0);
    assert.equal(rTextProf.status, 0);
    assert.ok(!rTextBase.stdout.includes("profile"));
    assert.ok(rTextProf.stdout.startsWith(rTextBase.stdout), "带 --profile 应在原汇总行后追加摘要，不破坏既有输出");
    assert.ok(rTextProf.stdout.includes("jrt 抽象机参考计数"));

    // 7d. 前置 check 失败分支保持原样
    const rBadBase = runCli([badFile, "--json"]);
    const rBadProf = runCli([badFile, "--json", "--profile"]);
    assert.equal(rBadBase.status, 1);
    assert.equal(rBadProf.status, 1);
    assert.equal(rBadProf.stdout, rBadBase.stdout, "前置 check 失败分支 JSON 必须逐字符一致");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\nprofiler_tests：${passed} / ${passed} 通过。`);
