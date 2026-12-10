// ============================================================================
// tests/runtime/profiler_tests —— JrtProfiler 切片 A1 + A2 常驻单测（regress E45）
//
// 依据：docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3
//       docs/handoff/T-20261201-jrt-profiler-a1.md（切片 A1）
//       docs/handoff/T-20261205-jrt-profiler-a2.md（切片 A2，含第 0 步核对补充）
//
// 覆盖 12 大维度（A1: 1–7，A2: 8–12）：
//   1. 关态零影响与开态零语义入侵（含五存储域、析构序、违例/故障/超时、rt.leaks 一致与 minor 保留）
//   2. 旁路 Vec 几何容量模型（with_capacity vs new、reserve/clear/insert/clone、rawJrtBudgetSteps === ΔstepCount）
//   3. 二维空间效率与内存局部性区分度（Vec vs heap 单向链表 vs handle 双向链表 + 纯标量 null + 五分量恒等）
//   4. 五存储域与安全检查计数覆盖（heap/stack/arena/handle 复用/gc/SlotBuf/clone/copy/rcheck/bounds/@extern）
//   5. 异常出口零跨测污染（Fault/Violation/StepLimit aborted: true + 紧接纯标量全零）
//   6. 逐字段确定性（连续独立运行 JSON.stringify 全等）
//   7. 真实 CLI 子进程测试（jenny run 无 --profile / --profile / --json / --json --profile / check 失败分支）
//   8. A2 关态逐字节 0 diff 锁（emitProfileHooks: false 与默认省略逐字节全等）
//   9. A2 开/关态语义零差异锁（含 return/?/raise/循环/break/标签 break/闭包/递归/Arena 消检/异常中断）
//  10. A2 栈平衡对抗锁（循环 break/标签 break、函数 return/?/raise、深递归异常双路径零污染）
//  11. A2 targetInclusive 全维度隔离锁（createdByTarget、targetLoopDepth、独立窗口、用户 drop 钩子归属）
//  12. A2 热点榜（递归去重与码点稳定排序）、动态 Arena 消检守恒与配对 .jni+.jn CLI 端到端锁
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { frontendRun } from "../../src/check_file.ts";
import { generateJs, type GenOptions } from "../../src/backend/js/gen.ts";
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

function stemForSpec(spec: { readonly decl: string; readonly impl?: string }): string {
  const m = /\bmodule\s+([A-Za-z_][A-Za-z0-9_.]*)/.exec(spec.decl) ?? /\bmodule\s+([A-Za-z_][A-Za-z0-9_.]*)/.exec(spec.impl ?? "");
  if (m === null) return "case";
  const segs = m[1]!.split(".");
  return segs[segs.length - 1] || "case";
}

/** 正例夹具：内置 jenny check 零错误前置校验（SOP §5 G2 ③）；支持 .jni + .jn 配对 */
function compileChecked(
  spec: { readonly decl: string; readonly impl?: string; readonly tests: string },
  opts: RuntimeOptions = {},
  budget = 1_000_000,
  genOpts: GenOptions = {},
  targetModKeys?: readonly string[],
): Loaded {
  const dir = mkdtempSync(join(tmpdir(), "jenny_prof_chk_"));
  const stem = stemForSpec(spec);
  const jniPath = join(dir, `${stem}.jni`);
  const jnPath = join(dir, `${stem}.jn`);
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
  const pJni = parseSource(jniSrc, `${stem}.jni`);
  assert.deepEqual(pJni.parseErrors, []);
  const inputs = [...pJni.inputs];
  if (hasImpl) {
    const pJn = parseSource(`${spec.impl!.trim()}\n`, `${stem}.jn`);
    assert.deepEqual(pJn.parseErrors, []);
    inputs.push(...pJn.inputs);
  }
  const ld = load(inputs, budget, null, opts, genOpts, targetModKeys);
  assert.deepEqual(ld.unsupported, []);
  return ld;
}

/** 显式豁免前置 check 的运行期反例夹具（用于测 UAF / DOUBLE_DROP / STALE_REF 等静态拦截的运行后果） */
function compileUnchecked(
  spec: { readonly decl: string; readonly impl?: string; readonly tests: string },
  _exemptReason: string,
  opts: RuntimeOptions = {},
  budget = 1_000_000,
  genOpts: GenOptions = {},
  targetModKeys?: readonly string[],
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
  const ld = load(inputs, budget, null, opts, genOpts, targetModKeys);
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

function runSingleTest(ld: Loaded, idx = 0, targetModKeys?: readonly string[]): TestOutcome {
  const t = ld.tests[idx];
  assert.ok(t !== undefined, `缺少第 ${idx} 条 test`);
  return runOne(ld, t.name, t.fn, targetModKeys);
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

// ============================================================================
// 8. A2 关态逐字节 0 diff 锁（FC-A2-1）
// ============================================================================

test("8. A2 关态逐字节 0 diff：emitProfileHooks=false 与省略选项产物逐字节全等（含 elideArenaChecks）", () => {
  const spec = {
    decl: `
module a2.zero_diff

pub struct Pt { pub x: i64, pub y: i64 }
impl Pt {
  pub fn sum(self) -> i64
  @operator("+")
  pub fn add(self, other: Pt) -> Pt
}
pub fn apply_cb(x: i64, f: fn(i64) -> i64) -> i64
pub fn arena_sum(a: BumpArena) -> i64
`,
    impl: `
module a2.zero_diff

impl Pt {
  pub fn sum(self) -> i64 { return self.x + self.y }
  @operator("+")
  pub fn add(self, other: Pt) -> Pt {
    return Pt { x: self.x + other.x, y: self.y + other.y }
  }
}

pub fn apply_cb(x: i64, f: fn(i64) -> i64) -> i64 {
  return f(x)
}

@safe("测试 Arena 消检零差异")
pub fn arena_sum(a: BumpArena) -> i64 {
  val p: arena(mut) Pt = new arena(a) Pt { x: 3, y: 4 }
  return p.x + p.y + p.x
}
`,
    tests: `
test "zero_diff_all_constructs" {
  val p1: Pt = Pt { x: 1, y: 2 }
  val p2: Pt = p1 + Pt { x: 3, y: 4 }
  val cb: fn(i64) -> i64 = fn(v: i64) -> i64 { return v * 2 }
  var acc: i64 = apply_cb(p2.sum(), cb)
  var i: i64 = 0
  while i < 3 {
    acc = acc + i
    i = i + 1
  }
  for j in 0..3 {
    acc = acc + j
  }
  var v: Vec<i64> = Vec.with_capacity(2)
  v.push(1)
  v.push(2)
  for x in v {
    acc = acc + x
  }
  for own y in own v {
    acc = acc + y
  }
  val a: BumpArena = BumpArena.new(64)
  acc = acc + arena_sum(a)
  assert(acc == 42)
}
`,
  };
  // 前置零诊断校验
  const ldChk = compileChecked(spec, { profile: false });
  assert.equal(runSingleTest(ldChk, 0).kind, "pass");

  const pJni = parseSource(jni(spec.decl, spec.tests), "zd.jni");
  const pJn = parseSource(`${spec.impl.trim()}\n`, "zd.jn");
  const inputs = [...pJni.inputs, ...pJn.inputs];

  const gDefault = generateJs(inputs, null, {});
  const gFalse = generateJs(inputs, null, { emitProfileHooks: false });
  assert.equal(gFalse.code, gDefault.code, "emitProfileHooks: false 必须与默认省略选项逐字节全等");

  const gElideDefault = generateJs(inputs, null, { elideArenaChecks: true });
  const gElideFalse = generateJs(inputs, null, { elideArenaChecks: true, emitProfileHooks: false });
  assert.equal(gElideFalse.code, gElideDefault.code, "elideArenaChecks: true 下 emitProfileHooks: false 必须逐字节全等");

  const gOn = generateJs(inputs, null, { elideArenaChecks: true, emitProfileHooks: true });
  assert.notEqual(gOn.code, gElideDefault.code, "emitProfileHooks: true 必须注入钩子");
  assert.ok(gOn.code.includes("rt.profEnter("), "应发射 profEnter");
  assert.ok(gOn.code.includes("rt.profLoopEnter("), "应发射 profLoopEnter");
  assert.ok(gOn.code.includes("rt.profLoopIter("), "应发射 profLoopIter");
  assert.ok(gOn.code.includes("rt.profLoopExit("), "应发射 profLoopExit");
  assert.ok(gOn.code.includes("rt.profArenaElided()"), "开启消除与钩子时应发射 profArenaElided");
});

// ============================================================================
// 9. A2 开/关态语义零差异锁（FC-A2-2）
// ============================================================================

test("9. A2 开/关态语义零差异：含 return/?/raise/循环/break/标签 break/闭包/递归/Arena 消检/异常", () => {
  const spec = {
    decl: `
module a2.parity

pub error Boom { Bad }
pub struct DropSpy { pub id: i64 }
impl DropSpy {
  pub fn drop(own self) -> void
}
pub fn may_fail(flag: bool) -> i64 ! Boom
pub fn use_try(flag: bool) -> i64 ! Boom
pub fn fact(n: i64) -> i64
pub fn labeled_sum(limit: i64) -> i64
pub fn arena_read(a: BumpArena) -> i64
`,
    impl: `
module a2.parity

impl DropSpy {
  pub fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}

pub fn may_fail(flag: bool) -> i64 ! Boom {
  val _d: DropSpy = DropSpy { id: 1 }
  if flag {
    raise Boom.Bad
  }
  return 7
}

pub fn use_try(flag: bool) -> i64 ! Boom {
  val v: i64 = may_fail(flag)?
  return v + 1
}

pub fn fact(n: i64) -> i64 {
  if n <= 1 { return 1 }
  return n * fact(n - 1)
}

pub fn labeled_sum(limit: i64) -> i64 {
  var total: i64 = 0
  var i: i64 = 0
  :outer while i < 10 {
    var j: i64 = 0
    while j < 10 {
      total = total + 1
      if total >= limit {
        break :outer
      }
      j = j + 1
    }
    i = i + 1
  }
  return total
}

@safe("A2 语义一致测试")
pub fn arena_read(a: BumpArena) -> i64 {
  val v5: i64 = 5
  val p: arena(mut) i64 = new arena(a) v5
  val r1: i64 = p.get() catch _ { 0 }
  val x: i64 = *p
  return r1 + x
}
`,
    tests: `
test "parity_ok" {
  val ok1: i64 = use_try(false)?
  val err1: i64 = use_try(true) catch _ { -1 }
  val f5: i64 = fact(5)
  val ls: i64 = labeled_sum(13)
  val add1: fn(i64) -> i64 = fn(x: i64) -> i64 { return x + 1 }
  val a: BumpArena = BumpArena.new(64)
  val ar: i64 = arena_read(a)
  assert(ok1 == 8 && err1 == -1 && f5 == 120 && ls == 13 && add1(ar) == 11)
}
test "parity_fault" {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val _x: i64 = v[99]
}
`,
  };
  const ldOff = compileChecked(spec, { profile: true }, 1_000_000, { elideArenaChecks: true, emitProfileHooks: false });
  const ldOn = compileChecked(spec, { profile: true }, 1_000_000, { elideArenaChecks: true, emitProfileHooks: true }, ["a2.parity"]);

  for (let i = 0; i < ldOff.tests.length; i++) {
    const mOff = ldOff.rt.mark();
    const mOn = ldOn.rt.mark();
    const oOff = runSingleTest(ldOff, i);
    const oOn = runSingleTest(ldOn, i);
    assert.deepEqual(stripProfile(oOn), stripProfile(oOff), `第 ${i} 条开/关钩子 TestOutcome 除 profile 外必须全等`);
    assert.equal(oOn.profile!.rawJrtBudgetSteps, oOff.profile!.rawJrtBudgetSteps, `第 ${i} 条 rawJrtBudgetSteps 必须严格相等`);
    assert.deepEqual(
      ldOn.rt.leaks(mOn).map((v) => `${v.kind}:${v.message}`),
      ldOff.rt.leaks(mOff).map((v) => `${v.kind}:${v.message}`),
    );
  }
  assert.deepEqual(ldOn.rt.events, ldOff.rt.events, "rt.events 必须逐项全等");
  assert.deepEqual(ldOn.rt.minorEvents, ldOff.rt.minorEvents, "rt.minorEvents 必须逐项全等");
  assert.equal(ldOn.rt.stepCount, ldOff.rt.stepCount, "rt.stepCount 必须完全相等");
});

// ============================================================================
// 10. A2 栈平衡对抗锁（FC-A2-3 / FC-A2-4 / 撤回变异 #1 & #2）
// ============================================================================

test("10a. 循环栈平衡：普通 break、带标签跨层 break、自然结束后的同块语句绝不误入 inLoop*（撤回变异 #1）", () => {
  const spec = {
    decl: `
module a2.loop_bal
pub struct Item { pub v: i64 }
`,
    impl: `
module a2.loop_bal
`,
    tests: `
test "break_only" {
  var i: i64 = 0
  while i < 10 {
    if i == 3 { break }
    i = i + 1
  }
  assert(i == 3)
}

test "break_then_after_work" {
  var i: i64 = 0
  while i < 10 {
    if i == 3 { break }
    i = i + 1
  }
  // 循环后同块语句：分配、克隆、句柄守卫与多步算术，绝不能被计入 inLoop*
  val b: heap Item = new heap Item { v: 10 }
  var v: Vec<i64> = Vec.with_capacity(4)
  v.push(1)
  val v2: Vec<i64> = v.clone()
  val h: handle(own) Item = new handle Item { v: 20 }
  val g: borrow Item = h.get()?
  val s: i64 = b.v + v2[0] + g.v + i
  assert(s == 34)
}

test "labeled_break_only" {
  var hit: i64 = 0
  var a: i64 = 0
  :outer while a < 5 {
    for b in 0..5 {
      hit = hit + 1
      if b == 2 { break :outer }
    }
    a = a + 1
  }
  assert(hit == 3)
}

test "labeled_break_then_after_work" {
  var hit: i64 = 0
  var a: i64 = 0
  :outer while a < 5 {
    for b in 0..5 {
      hit = hit + 1
      if b == 2 { break :outer }
    }
    a = a + 1
  }
  val b: heap Item = new heap Item { v: 7 }
  var v: Vec<i64> = Vec.with_capacity(2)
  v.push(5)
  val v2: Vec<i64> = v.clone()
  val h: handle(own) Item = new handle Item { v: 9 }
  val g: borrow Item = h.get()?
  assert(b.v + v2[0] + g.v + hit == 24)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true });
  const oB0 = runSingleTest(ld, 0);
  const oB1 = runSingleTest(ld, 1);
  const oL0 = runSingleTest(ld, 2);
  const oL1 = runSingleTest(ld, 3);
  assert.equal(oB0.kind, "pass", oB0.detail);
  assert.equal(oB1.kind, "pass", oB1.detail);
  assert.equal(oL0.kind, "pass", oL0.detail);
  assert.equal(oL1.kind, "pass", oL1.detail);

  const wB0 = oB0.profile!.wholeTest;
  const wB1 = oB1.profile!.wholeTest;
  // 循环后语句产生了真实步数/分配/克隆/守卫
  assert.ok(wB1.t2.abstractSteps > wB0.t2.abstractSteps);
  assert.equal(wB1.t1.totalSemanticAllocs - wB0.t1.totalSemanticAllocs, 4, "heap + Vec + Vec.clone + handle 共 4 次循环外分配");
  assert.equal(wB1.t1.traffic.explicitClones, 1);
  assert.equal(wB1.t1.safetyChecks.handleGuardAcquires, 1);
  // 但 inLoop* 增量严格为 0！
  assert.equal(wB1.t2.inLoopAbstractSteps, wB0.t2.inLoopAbstractSteps, "普通 break 后同块语句绝不计入 inLoopAbstractSteps");
  assert.equal(wB1.t1.inLoopSemanticAllocs, 0, "普通 break 后同块分配绝不计入 inLoopSemanticAllocs");
  assert.equal(wB1.t1.traffic.inLoopClones, 0, "普通 break 后同块克隆绝不计入 inLoopClones");
  assert.equal(wB1.t1.safetyChecks.inLoopHandleGuards, 0, "普通 break 后同块句柄守卫绝不计入 inLoopHandleGuards");

  const wL0 = oL0.profile!.wholeTest;
  const wL1 = oL1.profile!.wholeTest;
  assert.ok(wL1.t2.abstractSteps > wL0.t2.abstractSteps);
  assert.equal(wL1.t2.inLoopAbstractSteps, wL0.t2.inLoopAbstractSteps, "带标签跨层 break 后同块语句绝不计入 inLoopAbstractSteps");
  assert.equal(wL1.t1.inLoopSemanticAllocs, 0, "带标签跨层 break 后同块分配绝不计入 inLoopSemanticAllocs");
  assert.equal(wL1.t1.traffic.inLoopClones, 0, "带标签跨层 break 后同块克隆绝不计入 inLoopClones");
  assert.equal(wL1.t1.safetyChecks.inLoopHandleGuards, 0, "带标签跨层 break 后同块句柄守卫绝不计入 inLoopHandleGuards");
});

test("10b. 函数栈平衡：return/?/raise 早退自动弹帧、同块外局部 drop 不误入 inLoop* 与 closureCalls（撤回变异 #2）", () => {
  const spec = {
    decl: `
module a2.fn_bal
pub error E { Fail }
pub struct Spy { pub id: i64 }
impl Spy {
  pub fn drop(own self) -> void
}
pub fn early_return(x: i64) -> i64
pub fn early_raise() -> i64 ! E
pub fn early_try() -> i64 ! E
pub fn loop_early_return() -> i64
pub fn run_nested_closures(x: i64) -> i64
`,
    impl: `
module a2.fn_bal
impl Spy {
  pub fn drop(own self) -> void {
    val _z: i64 = self.id
  }
}

pub fn early_return(x: i64) -> i64 {
  if x > 0 { return x + 1 }
  return 0
}

pub fn early_raise() -> i64 ! E {
  raise E.Fail
}

pub fn early_try() -> i64 ! E {
  val v: i64 = early_raise()?
  return v + 1
}

pub fn loop_early_return() -> i64 {
  val _outer: Spy = Spy { id: 9 }
  var i: i64 = 0
  while i < 5 {
    if i == 1 {
      return 42
    }
    i = i + 1
  }
  return 0
}

pub fn run_nested_closures(x: i64) -> i64 {
  val f1: fn(i64) -> i64 = fn(a: i64) -> i64 {
    val f2: fn(i64) -> i64 = fn(b: i64) -> i64 { return b + 3 }
    return f2(a) * 2
  }
  return f1(x)
}
`,
    tests: `
test "early_exits_balance" {
  // 连续调用 3 次早退函数：如果 Runtime.exit() 漏弹帧，maxCallDepth 会膨胀且后续外层分配会漏进 targetInclusive
  val a: i64 = early_return(1)
  val b: i64 = early_return(2)
  val c: i64 = early_try() catch _ { -1 }
  val d: i64 = loop_early_return()
  // 外层测试体在早退调用之后再做分配与算术，绝不可被污染进 targetInclusive！
  val outer_box: heap Spy = new heap Spy { id: 99 }
  assert(a == 2 && b == 3 && c == -1 && d == 42 && outer_box.id == 99)
}

test "closure_depth_and_calls" {
  val r: i64 = run_nested_closures(4)
  assert(r == 14)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.fn_bal"]);
  const o1 = runSingleTest(ld, 0);
  const o2 = runSingleTest(ld, 1);
  assert.equal(o1.kind, "pass", o1.detail);
  assert.equal(o2.kind, "pass", o2.detail);

  const rep1 = o1.profile!;
  assert.ok(rep1.targetInclusive !== null);
  // early_try -> early_raise 深度为 2；loop_early_return -> Spy.drop 深度为 2；若漏弹帧会涨到 >= 4
  assert.equal(rep1.wholeTest.t2.maxCallDepth, 2, "早退后帧必须弹净，最大调用深度应严格为 2");
  assert.equal(rep1.targetInclusive.t2.maxCallDepth, 2, "targetInclusive 最大调用深度应严格为 2");
  // 外层在早退调用之后新建的 heap Spy 绝不能被算进 targetInclusive！
  assert.equal(rep1.wholeTest.t1.byDomain.heapBoxes, 1);
  assert.equal(rep1.targetInclusive.t1.byDomain.heapBoxes, 0, "早退后 targetDepth 必须归 0，外层 heap 绝不污染 targetInclusive");
  assert.equal(rep1.targetInclusive.t1.traffic.userDropHooks, 1, "loop_early_return 内自有局部 Spy.drop 归 targetInclusive");
  // 注：loop_early_return 中外层局部 drop 不误入 inLoopAbstractSteps / topLoops.steps 的精确断言由 10d 锁定（含 return/?/raise 三路径）

  const rep2 = o2.profile!;
  assert.equal(rep2.wholeTest.t2.closureCalls, 2, "两层嵌套闭包应计 closureCalls === 2");
  assert.equal(rep2.wholeTest.t2.totalCalls, 3, "run_nested_closures + f1 + f2 共 3 次调用");
  assert.equal(rep2.wholeTest.t2.maxCallDepth, 3);
  assert.equal(rep2.targetInclusive!.t2.closureCalls, 2);
});

test("10c. 深递归循环内异常中断后零跨测污染：覆盖 unwindForFaultTeardown（Fault）与 discardScopesAndTempsTo（Violation/StepLimit）", () => {
  // 10c-1: 可恢复 Fault（走 unwindForFaultTeardown）+ StepLimit（走 discardScopesAndTempsTo）
  const specFaultAndTimeout = {
    decl: `
module a2.abort_clean
pub fn rec_fault(d: i64) -> i64
pub fn rec_spin(d: i64) -> i64
`,
    impl: `
module a2.abort_clean
pub fn rec_fault(d: i64) -> i64 {
  if d > 0 { return rec_fault(d - 1) }
  var v: Vec<i64> = Vec.new()
  v.push(1)
  var i: i64 = 0
  while i < 3 {
    val _boom: i64 = v[99]
    i = i + 1
  }
  return 0
}
pub fn rec_spin(d: i64) -> i64 {
  if d > 0 { return rec_spin(d - 1) }
  var i: i64 = 0
  while i < 100000 {
    i = i + 1
  }
  return i
}
`,
    tests: `
test "t_rec_fault" {
  val _x: i64 = rec_fault(3)
}
test "t_clean_after_rec_fault" {
  val x: i64 = 2 + 3
  assert(x == 5)
}
test "t_rec_timeout" {
  val _x: i64 = rec_spin(3)
}
test "t_clean_after_rec_timeout" {
}
`,
  };
  const ldF = compileChecked(specFaultAndTimeout, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.abort_clean"]);
  const oF = runSingleTest(ldF, 0);
  assert.equal(oF.kind, "fault");
  assert.equal(oF.profile!.aborted, true);
  assert.ok(oF.profile!.topFunctions.length > 0, "异常中断前已入栈函数仍结算进热点榜");
  const oCleanF = runSingleTest(ldF, 1);
  assert.equal(oCleanF.kind, "pass", oCleanF.detail);
  assertCleanScalarReport(oCleanF.profile!, "clean_after_rec_fault");
  assert.deepEqual(oCleanF.profile!.topFunctions, []);
  assert.deepEqual(oCleanF.profile!.topLoops, []);
  assert.equal(oCleanF.profile!.targetInclusive!.t2.abstractSteps, 0);
  assert.equal(oCleanF.profile!.targetInclusive!.t2.totalCalls, 0);

  const ldT = compileChecked(specFaultAndTimeout, { profile: true }, 300, { emitProfileHooks: true }, ["a2.abort_clean"]);
  const oT = runSingleTest(ldT, 2);
  assert.equal(oT.kind, "timeout");
  assert.equal(oT.profile!.aborted, true);
  const oCleanT = runSingleTest(ldT, 3);
  assert.equal(oCleanT.kind, "pass", oCleanT.detail);
  assertCleanScalarReport(oCleanT.profile!, "clean_after_rec_timeout");
  assert.deepEqual(oCleanT.profile!.topFunctions, []);
  assert.deepEqual(oCleanT.profile!.topLoops, []);
  assert.equal(oCleanT.profile!.targetInclusive!.t2.abstractSteps, 0);

  // 10c-2: Violation（STALE_REF，走 discardScopesAndTempsTo）
  const specViol = {
    decl: `
module a2.abort_viol
pub fn rec_stale(d: i64) -> i64
`,
    impl: `
module a2.abort_viol
pub fn rec_stale(d: i64) -> i64 {
  if d > 0 { return rec_stale(d - 1) }
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  v.push(2)
  var i: i64 = 0
  while i < 2 {
    return s[0]
  }
  return 0
}
`,
    tests: `
test "t_rec_viol" {
  val _x: i64 = rec_stale(2)
}
test "t_clean_after_rec_viol" {
  val x: i64 = 4 + 5
  assert(x == 9)
}
`,
  };
  const ldV = compileUnchecked(specViol, "测试深递归循环内 Violation 走 discardScopesAndTempsTo 后零污染", { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.abort_viol"]);
  const oV = runSingleTest(ldV, 0);
  assert.equal(oV.kind, "violation");
  assert.equal(oV.profile!.aborted, true);
  const oCleanV = runSingleTest(ldV, 1);
  assert.equal(oCleanV.kind, "pass", oCleanV.detail);
  assertCleanScalarReport(oCleanV.profile!, "clean_after_rec_viol");
  assert.deepEqual(oCleanV.profile!.topFunctions, []);
  assert.deepEqual(oCleanV.profile!.topLoops, []);
  assert.equal(oCleanV.profile!.targetInclusive!.t2.abstractSteps, 0);
});

test("10d. Runtime.exit() 入口 onScopeExiting 精确锁：循环内 return/?/raise 早退时外层局部用户 drop 步数绝不误入被打断循环与 inLoop*（撤回 V3）", () => {
  const spec = {
    decl: `
module a2.exit_drop_loop
pub error Boom { Fail }
pub struct StepDrop { pub seed: i64 }
impl StepDrop {
  pub fn drop(own self) -> void
}
pub fn always_fail() -> i64 ! Boom
pub fn ret_in_loop_with_drop() -> i64
pub fn try_in_loop_with_drop() -> i64 ! Boom
pub fn raise_in_loop_with_drop() -> i64 ! Boom
`,
    impl: `
module a2.exit_drop_loop

impl StepDrop {
  pub fn drop(own self) -> void {
    // 含循环外算术 + 小循环，确保 drop 本身产生显著可计步数
    var acc: i64 = self.seed + 1
    var k: i64 = 0
    while k < 3 {
      acc = acc + k
      k = k + 1
    }
    val _fin: i64 = acc + 2
  }
}

pub fn always_fail() -> i64 ! Boom {
  raise Boom.Fail
}

pub fn ret_in_loop_with_drop() -> i64 {
  val _outer: StepDrop = StepDrop { seed: 10 }
  var i: i64 = 0
  while i < 5 {
    if i == 1 {
      return 42
    }
    i = i + 1
  }
  return 0
}

pub fn try_in_loop_with_drop() -> i64 ! Boom {
  val _outer: StepDrop = StepDrop { seed: 20 }
  var i: i64 = 0
  while i < 5 {
    if i == 1 {
      val _x: i64 = always_fail()?
    }
    i = i + 1
  }
  return 0
}

pub fn raise_in_loop_with_drop() -> i64 ! Boom {
  val _outer: StepDrop = StepDrop { seed: 30 }
  var i: i64 = 0
  while i < 5 {
    if i == 1 {
      raise Boom.Fail
    }
    i = i + 1
  }
  return 0
}
`,
    tests: `
test "t_ret_in_loop_drop" {
  val r: i64 = ret_in_loop_with_drop()
  assert(r == 42)
}

test "t_try_in_loop_drop" {
  val r: i64 = try_in_loop_with_drop() catch _ { -1 }
  assert(r == -1)
}

test "t_raise_in_loop_drop" {
  val r: i64 = raise_in_loop_with_drop() catch _ { -2 }
  assert(r == -2)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.exit_drop_loop"]);

  const cases = [
    { idx: 0, label: "return 早退", expOuterSteps: 6, expDropLoopSteps: 10, expInLoop: 16 },
    { idx: 1, label: "? 早退", expOuterSteps: 7, expDropLoopSteps: 10, expInLoop: 17 },
    { idx: 2, label: "raise 早退", expOuterSteps: 6, expDropLoopSteps: 10, expInLoop: 16 },
  ];
  for (const c of cases) {
    const o = runSingleTest(ld, c.idx);
    assert.equal(o.kind, "pass", `${c.label}: ${o.detail}`);
    const rep = o.profile!;
    assert.ok(rep.targetInclusive !== null);
    assert.equal(rep.targetInclusive.t1.traffic.userDropHooks, 1, `${c.label}: userDropHooks 应为 1`);
    // topLoops 有且仅有 2 条：被打断的 while 循环（trips === 2）与 StepDrop.drop 内循环（trips === 3）
    assert.equal(rep.topLoops.length, 2, `${c.label}: 应有被打断循环与 drop 内部循环共 2 条`);
    const outerLoop = rep.topLoops.find((l) => l.trips === 2);
    const dropLoop = rep.topLoops.find((l) => l.trips === 3);
    assert.ok(outerLoop !== undefined && dropLoop !== undefined, `${c.label}: topLoops=${JSON.stringify(rep.topLoops)}`);
    assert.equal(
      outerLoop.steps,
      c.expOuterSteps,
      `${c.label}: 被打断循环 steps 不得吸收外层 StepDrop.drop 步数（got=${outerLoop.steps}, dropLoop=${dropLoop.steps}, wholeInLoop=${rep.wholeTest.t2.inLoopAbstractSteps}, targetInLoop=${rep.targetInclusive.t2.inLoopAbstractSteps}）`,
    );
    assert.equal(dropLoop.steps, c.expDropLoopSteps, `${c.label}: StepDrop.drop 内循环 steps 应为 ${c.expDropLoopSteps}`);
    assert.equal(
      rep.wholeTest.t2.inLoopAbstractSteps,
      c.expInLoop,
      `${c.label}: wholeTest.inLoopAbstractSteps 应精确等于被打断循环与 drop 内循环之和（外层 drop 循环外步数不得误入）`,
    );
    assert.equal(
      rep.targetInclusive.t2.inLoopAbstractSteps,
      c.expInLoop,
      `${c.label}: targetInclusive.inLoopAbstractSteps 应精确等于 ${c.expInLoop}`,
    );
  }
});

// ============================================================================
// 11. A2 targetInclusive 全维度隔离锁（FC-A2-5 / 撤回变异 #3 / 核对补充 6）
// ============================================================================

test("11. targetInclusive 精确剥离外层 test 构造噪声、createdByTarget 隔离、targetLoopDepth 与用户 drop 钩子归属（撤回变异 #3）", () => {
  const spec = {
    decl: `
module a2.target_iso
pub struct HNode {
  pub v: i64,
  pub next: heap? HNode,
}
pub struct GuardDrop { pub tag: i64 }
impl GuardDrop {
  pub fn drop(own self) -> void
}
pub fn sum_slice_pure(xs: []i64) -> i64
pub fn pure_add(a: i64, b: i64) -> i64
pub fn alloc_compact_vec(n: i64) -> i64
pub fn append_caller_vec(mut v: Vec<i64>, x: i64) -> i64
pub fn work_with_local_drop(x: i64) -> i64
`,
    impl: `
module a2.target_iso

impl GuardDrop {
  pub fn drop(own self) -> void {
    val _t: i64 = self.tag
  }
}

pub fn sum_slice_pure(xs: []i64) -> i64 {
  var s: i64 = 0
  var i: isize = 0
  val n: isize = xs.len()
  while i < n {
    s = s + xs[i]
    i = i + 1
  }
  return s
}

pub fn pure_add(a: i64, b: i64) -> i64 {
  return a + b
}

pub fn alloc_compact_vec(n: i64) -> i64 {
  var v: Vec<i64> = Vec.with_capacity(n)
  var i: i64 = 0
  while i < n {
    v.push(i)
    i = i + 1
  }
  var sum: i64 = 0
  var j: i64 = 0
  while j < n {
    sum = sum + v[j]
    j = j + 1
  }
  return sum
}

pub fn append_caller_vec(mut v: Vec<i64>, x: i64) -> i64 {
  v.push(x)
  return v.len()
}

pub fn work_with_local_drop(x: i64) -> i64 {
  val g: GuardDrop = GuardDrop { tag: x }
  return g.tag + 1
}
`,
    tests: `
test "outer_heap_and_vec_isolated" {
  // 外层 test 构造 64 个 heap 节点 + 64 元素 Vec（高分配、低空间效率）
  var head: heap? HNode = null
  var i: i64 = 0
  while i < 64 {
    val n: heap HNode = new heap HNode { v: i, next: own head }
    head = own n
    i = i + 1
  }
  var v: Vec<i64> = Vec.with_capacity(64)
  var j: i64 = 0
  while j < 64 {
    v.push(j)
    j = j + 1
  }
  val total: i64 = sum_slice_pure(v.as_slice())
  assert(total == 2016)
}

test "target_own_alloc_vs_outer_heap_noise" {
  // 外层 test 先构造 64 个低效率 heap 链表节点
  var head: heap? HNode = null
  var i: i64 = 0
  while i < 64 {
    val n: heap HNode = new heap HNode { v: i, next: own head }
    head = own n
    i = i + 1
  }
  // 目标函数内部仅分配紧凑 Vec<i64>
  val total: i64 = alloc_compact_vec(64)
  assert(total == 2016)
}

test "caller_mut_vec_not_counted_in_target_space" {
  var v: Vec<i64> = Vec.with_capacity(128)
  v.push(10)
  val len: i64 = append_caller_vec(mut v, 20)
  assert(len == 2)
}

test "outer_test_loop_does_not_pollute_target_in_loop" {
  var s: i64 = 0
  var i: i64 = 0
  while i < 10 {
    s = pure_add(s, i)
    i = i + 1
  }
  assert(s == 45)
}

test "target_local_user_drop_attributed_to_target" {
  val r: i64 = work_with_local_drop(7)
  assert(r == 8)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 2_000_000, { emitProfileHooks: true }, ["a2.target_iso"]);

  // 11.1 纯计算目标函数：外层 heap + Vec 噪声完全剥离
  const o0 = runSingleTest(ld, 0);
  assert.equal(o0.kind, "pass", o0.detail);
  const w0 = o0.profile!.wholeTest;
  const t0 = o0.profile!.targetInclusive!;
  assert.ok(w0.t1.byDomain.heapBoxes === 64 && w0.t1.byDomain.vecInstances === 1);
  assert.ok(w0.t2.memoryDomain.simPeakFootprintBytes > 2000);
  assert.equal(t0.t1.totalSemanticAllocs, 0, "纯切片计算函数 targetInclusive 零分配");
  assert.equal(t0.t2.memoryDomain.simPeakFootprintBytes, 0, "外层 heap/Vec 绝不污染 targetInclusive 空间占用");
  assert.equal(t0.t2.memoryDomain.spaceEfficiency, null);
  assert.equal(t0.t2.totalCalls, 1);
  assert.equal(t0.t2.maxCallDepth, 1);
  assert.equal(t0.t2.totalLoopTrips, 64);
  assert.ok(t0.t2.memoryDomain.localityScore !== null && t0.t2.memoryDomain.localityScore > 0.90);
  assertFootprintIdentity(t0, "target_iso_pure");

  // 11.2 目标内部分配紧凑 Vec，外层 64 个 heap 链表不拉低目标空间效率
  const o1 = runSingleTest(ld, 1);
  assert.equal(o1.kind, "pass", o1.detail);
  const w1 = o1.profile!.wholeTest;
  const t1 = o1.profile!.targetInclusive!;
  assert.ok(w1.t2.memoryDomain.spaceEfficiency! < 0.65, `wholeTest 含外层 heap 链表，空间效率应偏低，实为 ${w1.t2.memoryDomain.spaceEfficiency}`);
  assert.equal(t1.t1.byDomain.heapBoxes, 0, "targetInclusive 不含外层 heap");
  assert.equal(t1.t1.byDomain.vecInstances, 1);
  assert.ok(t1.t2.memoryDomain.spaceEfficiency! > 0.85, `targetInclusive 仅含内部 Vec，空间效率应 > 0.85，实为 ${t1.t2.memoryDomain.spaceEfficiency}`);
  assertFootprintIdentity(t1, "target_iso_vec");

  // 11.3 外层传入 mut Vec 在目标中 push，不把外层容器物理字节算入 targetInclusive
  const o2 = runSingleTest(ld, 2);
  assert.equal(o2.kind, "pass", o2.detail);
  const t2 = o2.profile!.targetInclusive!;
  assert.equal(t2.t1.byDomain.vecInstances, 0);
  assert.equal(t2.t2.memoryDomain.simPeakFootprintBytes, 0, "修改外层传入 Vec 绝不将其物理占用计入 targetInclusive");
  assert.equal(t2.t2.memoryDomain.spaceEfficiency, null);

  // 11.4 外层 test 循环调用无循环目标函数，不污染 targetInclusive.inLoop* / totalLoopTrips
  const o3 = runSingleTest(ld, 3);
  assert.equal(o3.kind, "pass", o3.detail);
  assert.equal(o3.profile!.wholeTest.t2.totalLoopTrips, 10);
  assert.ok(o3.profile!.wholeTest.t2.inLoopAbstractSteps > 0);
  assert.equal(o3.profile!.targetInclusive!.t2.totalLoopTrips, 0, "外层 test 循环不计入 targetInclusive.totalLoopTrips");
  assert.equal(o3.profile!.targetInclusive!.t2.inLoopAbstractSteps, 0, "外层 test 循环不计入 targetInclusive.inLoopAbstractSteps");
  assert.equal(o3.profile!.targetInclusive!.t2.totalCalls, 10);

  // 11.5 目标函数自有局部用户 drop 钩子计入 targetInclusive（核对补充 6）
  const o4 = runSingleTest(ld, 4);
  assert.equal(o4.kind, "pass", o4.detail);
  assert.equal(o4.profile!.targetInclusive!.t1.traffic.userDropHooks, 1, "目标函数自有局部用户 drop 钩子必须计入 targetInclusive");

  // 11.6 未传 targetModKeys 时 targetInclusive 保持 null
  const ldNoTarget = compileChecked(spec, { profile: true }, 2_000_000, { emitProfileHooks: true });
  const oNoTarget = runSingleTest(ldNoTarget, 4);
  assert.equal(oNoTarget.kind, "pass");
  assert.equal(oNoTarget.profile!.targetInclusive, null, "未传 targetModKeys 时 targetInclusive 应为 null");
});

test("11b. 测试体 curModKey=\"<test>\" 精确锁：直接调用测试体闭包不计入 targetInclusive，作为回调传入目标函数时计入（撤回 V4）", () => {
  const spec = {
    decl: `
module a2.test_closure_mod
pub fn apply_cb(x: i64, f: fn(i64) -> i64) -> i64
`,
    impl: `
module a2.test_closure_mod
pub fn apply_cb(x: i64, f: fn(i64) -> i64) -> i64 {
  return f(x) + 1
}
`,
    tests: `
test "t_closure_direct" {
  val cb: fn(i64) -> i64 = fn(v: i64) -> i64 {
    var s: i64 = v
    var i: i64 = 0
    while i < 3 {
      s = s + i
      i = i + 1
    }
    return s
  }
  val r: i64 = cb(10)
  assert(r == 13)
}

test "t_closure_cb" {
  val cb: fn(i64) -> i64 = fn(v: i64) -> i64 {
    var s: i64 = v
    var i: i64 = 0
    while i < 3 {
      s = s + i
      i = i + 1
    }
    return s
  }
  val r: i64 = apply_cb(10, cb)
  assert(r == 14)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.test_closure_mod"]);

  const oDirect = runSingleTest(ld, 0);
  assert.equal(oDirect.kind, "pass", oDirect.detail);
  const wDirect = oDirect.profile!.wholeTest;
  const tDirect = oDirect.profile!.targetInclusive!;
  assert.ok(wDirect.t2.abstractSteps > 0);
  assert.equal(wDirect.t2.closureCalls, 1, "直接调用测试体闭包在 wholeTest 中应计 1 次闭包调用");
  assert.equal(tDirect.t2.abstractSteps, 0, "测试体直接调用闭包不得被归入 targetInclusive.abstractSteps（curModKey 须为 <test>）");
  assert.equal(tDirect.t2.totalCalls, 0, "测试体直接调用闭包不得被归入 targetInclusive.totalCalls");
  assert.equal(tDirect.t2.closureCalls, 0, "测试体直接调用闭包不得被归入 targetInclusive.closureCalls");

  const oCb = runSingleTest(ld, 1);
  assert.equal(oCb.kind, "pass", oCb.detail);
  const tCb = oCb.profile!.targetInclusive!;
  assert.ok(tCb.t2.abstractSteps > 0, "测试体闭包作为回调传入目标函数时须计入 targetInclusive.abstractSteps");
  assert.equal(tCb.t2.totalCalls, 2, "apply_cb + 回调闭包共 2 次调用计入 targetInclusive");
  assert.equal(tCb.t2.closureCalls, 1, "回调闭包计入 targetInclusive.closureCalls === 1");
});

// ============================================================================
// 12. A2 热点榜（递归去重与稳定排序）、动态 Arena 消检守恒与配对 CLI 端到端锁
// ============================================================================

test("12a. 热点榜 topFunctions（递归不双计 inclusiveSteps + 码点稳定排序）与 topLoops 确定性", () => {
  const spec = {
    decl: `
module a2.hotspots
pub fn fact(n: i64) -> i64
pub fn is_even(n: i64) -> bool
pub fn is_odd(n: i64) -> bool
pub fn beta_tie(x: i64) -> i64
pub fn alpha_tie(x: i64) -> i64
pub fn loop_work() -> i64
`,
    impl: `
module a2.hotspots
pub fn fact(n: i64) -> i64 {
  if n <= 1 { return 1 }
  return n * fact(n - 1)
}
pub fn is_even(n: i64) -> bool {
  if n == 0 { return true }
  return is_odd(n - 1)
}
pub fn is_odd(n: i64) -> bool {
  if n == 0 { return false }
  return is_even(n - 1)
}
pub fn beta_tie(x: i64) -> i64 { return x + 1 }
pub fn alpha_tie(x: i64) -> i64 { return x + 1 }
pub fn loop_work() -> i64 {
  var s: i64 = 0
  var a: i64 = 0
  while a < 5 {
    s = s + a
    a = a + 1
  }
  var b: i64 = 0
  while b < 40 {
    s = s + b
    b = b + 1
  }
  while false {
    s = s + 999
  }
  return s
}
`,
    tests: `
test "hotspots_order" {
  assert(fact(5) == 120)
  assert(is_even(6))
  // 先调 beta_tie 再调 alpha_tie，验证稳定排序按 fnKey 字典序而非调用顺序
  val b: i64 = beta_tie(1)
  val a: i64 = alpha_tie(1)
  assert(a == 2 && b == 2)
  assert(loop_work() == 790)
}
`,
  };
  const ld1 = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.hotspots"]);
  const ld2 = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.hotspots"]);
  const o1 = runSingleTest(ld1, 0);
  const o2 = runSingleTest(ld2, 0);
  assert.equal(o1.kind, "pass", o1.detail);
  assert.equal(o2.kind, "pass", o2.detail);
  assert.equal(JSON.stringify(o1.profile), JSON.stringify(o2.profile), "两次独立运行含热点榜必须逐字全等");

  const rep = o1.profile!;
  const fns = rep.topFunctions;
  assert.ok(fns.every((e) => !e.fnKey.startsWith("T_")), "topFunctions 绝不含测试包装壳");

  const factE = fns.find((e) => e.fnKey === "fact");
  assert.ok(factE !== undefined);
  assert.equal(factE.calls, 5, "fact(5)..fact(1) 共 5 次调用");
  assert.equal(factE.inclusiveSteps, factE.selfSteps, "直接递归 fact 不双计 inclusiveSteps");

  const evenE = fns.find((e) => e.fnKey === "is_even");
  const oddE = fns.find((e) => e.fnKey === "is_odd");
  assert.ok(evenE !== undefined && oddE !== undefined);
  assert.equal(evenE.calls, 4);
  assert.equal(oddE.calls, 3);
  assert.ok(evenE.inclusiveSteps <= rep.wholeTest.t2.abstractSteps, "互递归 inclusiveSteps 不虚增超总步数");
  assert.ok(oddE.inclusiveSteps <= evenE.inclusiveSteps, "内层互递归 inclusiveSteps 不超过外层");

  // 验证 topFunctions 严格满足排序顺序：selfSteps↓ -> inclusiveSteps↓ -> fnKey↑ -> site↑
  for (let i = 1; i < fns.length; i++) {
    const prev = fns[i - 1]!;
    const cur = fns[i]!;
    const okOrder =
      prev.selfSteps > cur.selfSteps ||
      (prev.selfSteps === cur.selfSteps &&
        (prev.inclusiveSteps > cur.inclusiveSteps ||
          (prev.inclusiveSteps === cur.inclusiveSteps &&
            (prev.fnKey < cur.fnKey || (prev.fnKey === cur.fnKey && prev.site <= cur.site)))));
    assert.ok(okOrder, `topFunctions 排序违反规则：${JSON.stringify(prev)} vs ${JSON.stringify(cur)}`);
  }
  const idxAlpha = fns.findIndex((e) => e.fnKey === "alpha_tie");
  const idxBeta = fns.findIndex((e) => e.fnKey === "beta_tie");
  assert.ok(idxAlpha >= 0 && idxBeta >= 0 && idxAlpha < idxBeta, "同步数时 alpha_tie 须按码点字典序排在 beta_tie 前");

  const loops = rep.topLoops;
  assert.equal(loops.length, 3, "loop_work 内 3 个循环（40 轮、5 轮、0 轮）");
  assert.equal(loops[0]!.trips, 40, "40 轮热循环排第一");
  assert.equal(loops[1]!.trips, 5, "5 轮循环排第二");
  assert.equal(loops[2]!.trips, 0, "0 迭代循环排末尾且 trips === 0");
  assert.equal(loops[2]!.entries, 1);
  for (let i = 1; i < loops.length; i++) {
    const prev = loops[i - 1]!;
    const cur = loops[i]!;
    const okOrder =
      prev.steps > cur.steps ||
      (prev.steps === cur.steps &&
        (prev.trips > cur.trips || (prev.trips === cur.trips && prev.site <= cur.site)));
    assert.ok(okOrder, `topLoops 排序违反规则：${JSON.stringify(prev)} vs ${JSON.stringify(cur)}`);
  }
});

test("12b. 动态 Arena 检查消除守恒（arenaDynamicElidedHits === ΔarenaRtChecks）与配对 .jni+.jn 真实 CLI 端到端", () => {
  const spec = {
    decl: `
module a2.arena_cli
pub struct Pair { pub a: i64, pub b: i64 }
pub fn read_pair(p: arena Pair) -> i64
pub fn arena_hot(a: BumpArena) -> i64
`,
    impl: `
module a2.arena_cli
@safe("测试直线段 Arena 消除")
pub fn read_pair(p: arena Pair) -> i64 {
  val x1: i64 = p.a
  val x2: i64 = p.b
  val x3: i64 = p.a
  val x4: i64 = p.b
  return x1 + x2 + x3 + x4
}
pub fn arena_hot(a: BumpArena) -> i64 {
  val p: arena Pair = new arena(a) Pair { a: 10, b: 20 }
  var sum: i64 = 0
  var i: i64 = 0
  while i < 5 {
    sum = sum + read_pair(p)
    i = i + 1
  }
  return sum
}
`,
    tests: `
test "arena_elide_conservation" {
  val noise: heap Pair = new heap Pair { a: 1, b: 2 }
  val a: BumpArena = BumpArena.new(64)
  val total: i64 = arena_hot(a)
  assert(total == 300 && noise.a == 1)
}
`,
  };
  const ldOff = compileChecked(spec, { profile: true }, 1_000_000, { elideArenaChecks: false, emitProfileHooks: true }, ["a2.arena_cli"]);
  const ldOn = compileChecked(spec, { profile: true }, 1_000_000, { elideArenaChecks: true, emitProfileHooks: true }, ["a2.arena_cli"]);

  const oOff = runSingleTest(ldOff, 0);
  const oOn = runSingleTest(ldOn, 0);
  assert.equal(oOff.kind, "pass", oOff.detail);
  assert.equal(oOn.kind, "pass", oOn.detail);

  const wOff = oOff.profile!.wholeTest.t1.safetyChecks;
  const wOn = oOn.profile!.wholeTest.t1.safetyChecks;
  assert.equal(wOff.arenaDynamicElidedHits, 0, "未开 elideArenaChecks 时动态消除命中必须为 0");
  assert.ok(wOn.arenaDynamicElidedHits > 0, `开启 elideArenaChecks 后应有动态消除命中，实为 ${wOn.arenaDynamicElidedHits}`);
  assert.equal(
    wOn.arenaRtChecks + wOn.arenaDynamicElidedHits,
    wOff.arenaRtChecks,
    "wholeTest: arenaRtChecks(on) + arenaDynamicElidedHits(on) 必须精确等于 arenaRtChecks(off)",
  );

  const tOff = oOff.profile!.targetInclusive!.t1.safetyChecks;
  const tOn = oOn.profile!.targetInclusive!.t1.safetyChecks;
  assert.equal(tOn.arenaDynamicElidedHits, wOn.arenaDynamicElidedHits);
  assert.equal(
    tOn.arenaRtChecks + tOn.arenaDynamicElidedHits,
    tOff.arenaRtChecks,
    "targetInclusive: arenaRtChecks(on) + arenaDynamicElidedHits(on) 必须精确等于 arenaRtChecks(off)",
  );

  // 真实 CLI 子进程：配对 .jni + .jn 同模块键（核对补充 4）
  const dir = mkdtempSync(join(tmpdir(), "jenny_prof_a2_cli_"));
  try {
    const jniFile = join(dir, "arena_cli.jni");
    const jnFile = join(dir, "arena_cli.jn");
    writeFileSync(jniFile, jni(spec.decl, spec.tests), "utf8");
    writeFileSync(jnFile, `${spec.impl.trim()}\n`, "utf8");

    const runCli = (args: string[]) =>
      spawnSync(process.execPath, ["src/jenny.ts", "run", ...args], { cwd: compilerDir, encoding: "utf8" });

    const rJsonBase = runCli([jniFile, "--json"]);
    assert.equal(rJsonBase.status, 0, rJsonBase.stderr);
    const jBase = JSON.parse(rJsonBase.stdout) as Record<string, unknown>;
    assert.equal((jBase.outcomes as Record<string, unknown>[])[0]!.profile, undefined);

    const rJsonProf = runCli([jniFile, "--json", "--profile", "--elide-arena-checks"]);
    assert.equal(rJsonProf.status, 0, rJsonProf.stderr);
    const jProf = JSON.parse(rJsonProf.stdout) as Record<string, unknown>;
    const rep = (jProf.outcomes as Record<string, unknown>[])[0]!.profile as TestProfileReport;
    assert.ok(rep.targetInclusive !== null, "配对 .jni+.jn 经 CLI --profile 应构造非空 targetModKeys 并产出 targetInclusive");
    assert.equal(rep.wholeTest.t1.byDomain.heapBoxes, 1);
    assert.equal(rep.targetInclusive.t1.byDomain.heapBoxes, 0, "CLI targetInclusive 应剥离外层 test 体 heap 噪声");
    assert.ok(rep.targetInclusive.t1.safetyChecks.arenaDynamicElidedHits > 0);
    assert.ok(rep.topFunctions.some((f) => f.fnKey === "read_pair"));
    assert.ok(rep.topLoops.length >= 1);

    const rTextBase = runCli([jniFile]);
    const rTextProf = runCli([jniFile, "--profile"]);
    assert.equal(rTextBase.status, 0);
    assert.equal(rTextProf.status, 0);
    assert.ok(rTextProf.stdout.startsWith(rTextBase.stdout), "CLI --profile 文本输出不得破坏原输出前缀");
    assert.ok(rTextProf.stdout.includes("target("), "CLI --profile 摘要应展示 targetInclusive");
    assert.ok(rTextProf.stdout.includes("read_pair"), "CLI --profile 摘要应展示热点函数");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("12c. 热点榜次级排序键精确锁：topFunctions(inclusiveSteps↓) 与 topLoops(trips↓) 优先于 fnKey/site 字典序（撤回 V6 / V7）", () => {
  const spec = {
    decl: `
module a2.hotspot_tiebreak
pub fn fn_helper(x: i64) -> i64
pub fn fn_a_leaf(x: i64) -> i64
pub fn fn_z_caller(x: i64) -> i64
pub fn loop_tie_steps() -> i64
`,
    impl: `
module a2.hotspot_tiebreak

pub fn fn_helper(x: i64) -> i64 {
  var s: i64 = x
  var i: i64 = 0
  while i < 5 {
    s = s + i
    i = i + 1
  }
  return s
}

// 名称 fn_a_leaf 字典序排在 fn_z_caller 之前，且测试中先调用 fn_a_leaf；
// 令两者 selfSteps 严格相等，而 fn_z_caller 因调用 fn_helper 具有更大 inclusiveSteps
pub fn fn_a_leaf(x: i64) -> i64 {
  return x + 1
}

pub fn fn_z_caller(x: i64) -> i64 {
  return fn_helper(x)
}

pub fn loop_tie_steps() -> i64 {
  var s: i64 = 0
  // 第 1 个循环（行号更小、先执行）：trips=2，单轮 6 步（cond + 5 语句），总 steps = 2*6 + 1 = 13
  var a: i64 = 0
  while a < 2 {
    s = s + a
    s = s + 1
    s = s + 2
    s = s + 3
    a = a + 1
  }
  // 第 2 个循环（行号更大、后执行）：trips=4，单轮 3 步（cond + 2 语句），总 steps = 4*3 + 1 = 13
  var b: i64 = 0
  while b < 4 {
    s = s + b
    b = b + 1
  }
  return s
}
`,
    tests: `
test "tiebreak_secondary_keys" {
  val r1: i64 = fn_a_leaf(5)
  val r2: i64 = fn_z_caller(5)
  val r3: i64 = loop_tie_steps()
  assert(r1 == 6 && r2 == 15 && r3 == 19)
}
`,
  };
  const ld = compileChecked(spec, { profile: true }, 1_000_000, { emitProfileHooks: true }, ["a2.hotspot_tiebreak"]);
  const o = runSingleTest(ld, 0);
  assert.equal(o.kind, "pass", o.detail);
  const rep = o.profile!;

  const fns = rep.topFunctions;
  const idxZ = fns.findIndex((e) => e.fnKey === "fn_z_caller");
  const idxA = fns.findIndex((e) => e.fnKey === "fn_a_leaf");
  assert.ok(idxZ >= 0 && idxA >= 0, `topFunctions=${JSON.stringify(fns)}`);
  const zE = fns[idxZ]!;
  const aE = fns[idxA]!;
  assert.equal(zE.selfSteps, aE.selfSteps, `fn_z_caller 与 fn_a_leaf 必须具有相同 selfSteps（z=${zE.selfSteps}, a=${aE.selfSteps}）`);
  assert.ok(zE.inclusiveSteps > aE.inclusiveSteps, `fn_z_caller.inclusiveSteps(${zE.inclusiveSteps}) 须大于 fn_a_leaf(${aE.inclusiveSteps})`);
  assert.ok(idxZ < idxA, `topFunctions 次级排序键 inclusiveSteps↓ 必须让 fn_z_caller 排在 fn_a_leaf 前（实际 idxZ=${idxZ}, idxA=${idxA}）`);

  const loops = rep.topLoops.filter((l) => l.trips === 2 || l.trips === 4);
  assert.equal(loops.length, 2, `topLoops=${JSON.stringify(rep.topLoops)}`);
  const lLow = loops.find((l) => l.trips === 2)!;
  const lHigh = loops.find((l) => l.trips === 4)!;
  assert.equal(lHigh.steps, lLow.steps, `两个对比循环必须具有相同 steps（highTrips=${lHigh.steps}, lowTrips=${lLow.steps}）`);
  assert.ok(lHigh.site > lLow.site, `高 trips 循环行号(${lHigh.site})须大于低 trips 循环(${lLow.site})以对抗 site 升序`);
  const idxHigh = rep.topLoops.findIndex((l) => l.site === lHigh.site);
  const idxLow = rep.topLoops.findIndex((l) => l.site === lLow.site);
  assert.ok(idxHigh < idxLow, `topLoops 次级排序键 trips↓ 必须让高 trips 循环排在低 trips 循环前（实际 idxHigh=${idxHigh}, idxLow=${idxLow}）`);
});

console.log(`\nprofiler_tests：${passed} / ${passed} 通过。`);
