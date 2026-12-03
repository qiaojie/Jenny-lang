// ============================================================================
// s2_8_bypass_tests —— S2.8 绕检运行期后果验证（独立文件，由 exec_tests.ts 末尾挂载）
//
// 依据：docs/handoff/T-20261202-s2-8-1-audit-next07.md §用户已定 #3、
//       docs/handoff/T-20261202-s2-8-2-next05-closeout.md §用户已定 #3、
//       docs/handoff/T-20261202-s2-8-4-next03-sync-closeout.md §用户已定 #3、
//       docs/tests/2026-12-02_s2_8_0_inventory_acceptance.md §4.4 / §5 第 3 条。
//
// 覆盖 S2.8-0 盘点出的全部 5 个绕检验证缺口：
//   - S2.8-1 E0310：NeedsDrop 帧栈元素 LEAK + IsView 帧栈元素 UAF + 近邻正例；
//   - S2.8-2 E0335：gc 强环 / 句柄顺序依赖链 / 反序析构 / rcheck 逃逸 + 近邻正例；
//   - S2.8-4 E0208 / E0213 / E0215：共享 gc 移出（READ_MOVED / UAF）、含 gc 类型 drop 钩子两遍清扫拆空与 rc_only 环检出（illtyped / GC_CYCLE_LEAK_DETECTED）、gc 派生视图与栈 dyn 别名修改（STALE_REF / UAF / RUNTIME_BORROW_VIOLATION）+ 各自近邻正例。
// ============================================================================

import assert from "node:assert/strict";
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { checkModule } from "../../src/sema/check.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { collectDecls, driveRet, load, parseSource, type TestOutcome } from "../../src/backend/js/run.ts";
import type { RuntimeOptions } from "../../runtime/jrt.ts";

function checkCodes(src: string, file: string): string[] {
  resetCompilerState();
  const parsed = parseSource(src, file);
  assert.deepEqual(parsed.parseErrors, [], `${file} 应无解析错误`);
  const codes: string[] = [];
  for (const inp of parsed.inputs) {
    for (const g of featureGate(inp.ast)) codes.push(g.code);
    for (const d of checkModule(inp.ast)) codes.push(d.code);
  }
  return [...new Set(codes)];
}

function runBypass(
  src: string,
  file: string,
  fnName: string,
  optsOrStrict: boolean | RuntimeOptions = false,
): { outcome: TestOutcome; value: string | undefined; minorKinds: readonly string[] } {
  const parsed = parseSource(src, file);
  assert.deepEqual(parsed.parseErrors, [], `${file} 应无解析错误`);
  const inputs = parsed.inputs.map((i) => ({ file: i.file, ast: i.ast }));
  const opts: RuntimeOptions = typeof optsOrStrict === "boolean" ? { strict: optsOrStrict } : optsOrStrict;
  const ld = load(inputs, 200_000, null, opts);
  const decls = collectDecls(inputs.map((i) => i.ast));
  const fn = decls.fns.get(fnName);
  assert.ok(fn !== undefined, `${file} 缺少入口函数 ${fnName}`);
  const res = driveRet(ld, fn, decls, 0);
  return { ...res, minorKinds: ld.rt.minorEvents.map((e) => e.kind) };
}

export function runS28BypassTests(test: (name: string, fn: () => void) => void): void {
  test("S2.8-1 E0310 绕检：NeedsDrop 元素（String/heap/Vec/聚合/自定义 drop）在帧栈回拨后稳定触发 LEAK", () => {
    const leakCases: readonly [string, string, RegExp][] = [
      [
        "String 临时值",
        `fn bad() -> i64 {
  val s: []String = new stack [2]String { fill: String.from_str("hi") }
  return s.len()
}`,
        /\[LEAK\]\s+strbuf String/,
      ],
      [
        "String 具名绑定",
        `fn bad() -> i64 {
  val x: String = String.from_str("hi")
  val s: []String = new stack [2]String { fill: x }
  return s.len()
}`,
        /\[LEAK\]\s+strbuf String/,
      ],
      [
        "heap i64",
        `fn bad() -> i64 {
  val s: []heap i64 = new stack [2]heap i64 { fill: new heap i64 { 42 } }
  return s.len()
}`,
        /\[LEAK\]\s+box i64/,
      ],
      [
        "Vec<i64>",
        `fn bad() -> i64 {
  val s: []Vec<i64> = new stack [2]Vec<i64> { fill: Vec.new() }
  return s.len()
}`,
        /\[LEAK\]\s+buf Vec<i64>/,
      ],
      [
        "含 heap 字段结构体",
        `struct Box { p: heap i64 }
fn bad() -> i64 {
  val s: []Box = new stack [2]Box { fill: Box { p: new heap i64 { 1 } } }
  return s.len()
}`,
        /\[LEAK\]\s+box i64/,
      ],
      [
        "自定义 drop 钩子结构体",
        `struct D { n: i64 }
impl D { fn drop(own self) {} }
fn bad() -> i64 {
  val s: []D = new stack [2]D { fill: D { n: 1 } }
  return s.len()
}`,
        /\[LEAK\]\s+inst D/,
      ],
    ];

    for (const [label, src, wantDetail] of leakCases) {
      const file = `s28_e0310_${label}.jn`;
      // 设计卡 FC-8：先确认静态检查器确实以 E0310 拒绝（非语法/其他错误）
      const codes = checkCodes(src, file);
      assert.ok(
        codes.includes("E0310_NEW_STACK_ELEMENT_NOT_PLAIN"),
        `${label} 静态应报 E0310_NEW_STACK_ELEMENT_NOT_PLAIN，实得 ${codes.join(",")}`,
      );
      // 绕过静态检查送入 jrt，确认帧出口不跑元素析构导致确定性 LEAK
      const { outcome } = runBypass(src, file, "bad");
      assert.equal(outcome.kind, "leak", `${label} 绕检应报 leak，实得 ${outcome.kind}: ${outcome.detail}`);
      assert.match(outcome.detail, wantDetail, `${label} 泄漏细节不符`);
    }
  });

  test("S2.8-1 E0310 绕检：IsView 元素（str / 含 str 结构体）drop 源后经帧栈切片访问稳定触发 UAF", () => {
    const uafCases: readonly [string, string][] = [
      [
        "str 视图元素",
        `fn bad() -> i64 {
  var x: String = String.from_str("hello")
  val s: []str = new stack [2]str { fill: x.as_str() }
  drop x
  return s[0].len()
}`,
      ],
      [
        "含 str 字段的视图结构体",
        `struct V { t: str }
fn bad() -> i64 {
  var x: String = String.from_str("hello")
  val s: []V = new stack [2]V { fill: V { t: x.as_str() } }
  drop x
  return s[0].t.len()
}`,
      ],
    ];

    for (const [label, src] of uafCases) {
      const file = `s28_e0310_uaf_${label}.jn`;
      const codes = checkCodes(src, file);
      assert.ok(
        codes.includes("E0310_NEW_STACK_ELEMENT_NOT_PLAIN"),
        `${label} 静态应报 E0310_NEW_STACK_ELEMENT_NOT_PLAIN，实得 ${codes.join(",")}`,
      );
      const { outcome } = runBypass(src, file, "bad");
      assert.equal(outcome.kind, "violation", `${label} 绕检应报 violation，实得 ${outcome.kind}: ${outcome.detail}`);
      assert.match(outcome.detail, /\[UAF\]/, `${label} 应触发 UAF，实得 ${outcome.detail}`);
    }
  });

  test("S2.8-1 E0310 近邻正例：平凡元素 new stack [n]i64 静态零诊断且 jrt 实跑返回可区分值", () => {
    const src = `fn good(n: isize) -> i64 {
  val s: []i64 = new stack [n]i64 { fill: 7 }
  return s[0] + s[n - 1]
}
fn go() -> i64 {
  return good(3)
}`;
    // 设计卡 FC-8 / SOP §5 G2 ③：正例内置静态零诊断前置校验
    const codes = checkCodes(src, "s28_e0310_good.jn");
    assert.deepEqual(codes, [], `正例应零诊断，实得 ${codes.join(",")}`);
    const { outcome, value } = runBypass(src, "s28_e0310_good.jn", "go");
    assert.equal(outcome.kind, "pass", `正例应 pass，实得 ${outcome.kind}: ${outcome.detail}`);
    assert.equal(value, "14", "正例返回值应为 14（7 + 7）");
  });

  // ---- S2.8-2：E0335_TREE_ONLY_IN_NON_TREE_STORAGE 绕检运行期后果验证 ----

  test("S2.8-2 E0335 绕检：gc 强环 / 句柄表顺序依赖链持有 borrow guard 在域结束触发 HANDLE_DESTROY_WITH_LIVE_GUARD 与 hobj 泄漏", () => {
    // 场景 1（W7 S6 / RISK-1）：gc 强环持有 borrow S → 静态单报 E0335；
    // 默认模式在函数出口与域结束 Destroying 各记 1 条 HANDLE_DESTROY_WITH_LIVE_GUARD 并泄漏 hobj；
    // 严格模式在拆除期二次故障升格 FAULT_DURING_TEARDOWN（含 HANDLE_DESTROY_WITH_LIVE_GUARD）。
    const gcCycleSrc = `struct S { v: i64 }
struct Node { next: gc? Node, g: borrow S }
fn bad() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 17 }
  val g: borrow S = o.get()?
  val a: gc Node = new gc Node { next: null, g: own g }
  a.next = a
  return a.g.v
}`;
    assert.deepEqual(
      checkCodes(gcCycleSrc, "s28_e0335_gc_cycle.jn"),
      ["E0335_TREE_ONLY_IN_NON_TREE_STORAGE"],
      "gc 强环持有 borrow guard 应精确单报 E0335_TREE_ONLY_IN_NON_TREE_STORAGE",
    );
    const gcLax = runBypass(gcCycleSrc, "s28_e0335_gc_cycle.jn", "bad", false);
    assert.equal(gcLax.outcome.kind, "leak", `默认模式应报 leak，实得 ${gcLax.outcome.kind}: ${gcLax.outcome.detail}`);
    assert.match(gcLax.outcome.detail, /\[LEAK\]\s+hobj S/, `默认模式泄漏细节不符：${gcLax.outcome.detail}`);
    assert.deepEqual(
      gcLax.minorKinds,
      ["HANDLE_DESTROY_WITH_LIVE_GUARD", "HANDLE_DESTROY_WITH_LIVE_GUARD"],
      "默认模式应在函数出口与域结束各记 1 条 HANDLE_DESTROY_WITH_LIVE_GUARD",
    );
    const gcStrict = runBypass(gcCycleSrc, "s28_e0335_gc_cycle.jn", "bad", true);
    assert.equal(gcStrict.outcome.kind, "fault", `严格模式应报 fault，实得 ${gcStrict.outcome.kind}: ${gcStrict.outcome.detail}`);
    assert.equal(gcStrict.outcome.fault, "FAULT_DURING_TEARDOWN", `严格模式故障码不符：${gcStrict.outcome.fault}`);
    assert.match(gcStrict.outcome.detail, /HANDLE_DESTROY_WITH_LIVE_GUARD/, `严格模式故障明细应含原故障：${gcStrict.outcome.detail}`);

    // 场景 2（27/D-1 顺序依赖链）：hobj 0 先于 hobj 1 分配，hobj 1 载荷持有 hobj 0 的 borrow guard，
    // 由 gc 环保留至域结束 → 静态经弱柄取 guard 隔离 E0202，精确单报 E0335；
    // 默认模式在句柄表 Destroying 升序扫描时跳过表项 0 导致 [LEAK] hobj S；严格模式直接抛 HANDLE_DESTROY_WITH_LIVE_GUARD。
    const orderDepSrc = `struct S { v: i64 }
struct Box { g: borrow S }
struct Keep { a: handle(own) S, b: handle(own) Box, self_ref: gc? Keep }
fn bad() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 11 }
  val w: handle S = o.weak()
  val g: borrow S = w.get()?
  val h: handle(own) Box = new handle Box { g: own g }
  val k: gc Keep = new gc Keep { a: own o, b: own h, self_ref: null }
  k.self_ref = k
  return 11
}`;
    assert.deepEqual(
      checkCodes(orderDepSrc, "s28_e0335_handle_order.jn"),
      ["E0335_TREE_ONLY_IN_NON_TREE_STORAGE"],
      "句柄顺序依赖链应精确单报 E0335_TREE_ONLY_IN_NON_TREE_STORAGE",
    );
    const ordLax = runBypass(orderDepSrc, "s28_e0335_handle_order.jn", "bad", false);
    assert.equal(ordLax.outcome.kind, "leak", `默认模式应报 leak，实得 ${ordLax.outcome.kind}: ${ordLax.outcome.detail}`);
    assert.match(ordLax.outcome.detail, /\[LEAK\]\s+hobj S/, `默认模式泄漏细节不符：${ordLax.outcome.detail}`);
    assert.deepEqual(ordLax.minorKinds, ["HANDLE_DESTROY_WITH_LIVE_GUARD"]);
    const ordStrict = runBypass(orderDepSrc, "s28_e0335_handle_order.jn", "bad", true);
    assert.equal(ordStrict.outcome.kind, "fault", `严格模式应报 fault，实得 ${ordStrict.outcome.kind}: ${ordStrict.outcome.detail}`);
    assert.equal(ordStrict.outcome.fault, "HANDLE_DESTROY_WITH_LIVE_GUARD");
  });

  test("S2.8-2 E0335 绕检：句柄载荷与 heap dyn 擦除持有 borrow guard 反序析构触发 HANDLE_DESTROY_WITH_LIVE_GUARD", () => {
    const reverseCases: readonly [string, string][] = [
      [
        "句柄载荷反序析构",
        `struct S { v: i64 }
struct Box { g: borrow S }
fn bad() -> i64 ! HandleError {
  var box_h: handle(own)? Box = null
  val o: handle(own) S = new handle S { v: 13 }
  val g: borrow S = o.get()?
  box_h = new handle Box { g: own g }
  return 13
}`,
      ],
      [
        "heap_dyn擦除反序析构",
        `trait Read { fn read(self) -> i64 }
struct S { v: i64 }
struct Hold { g: borrow S }
impl Read for Hold { fn read(self) -> i64 { return self.g.v } }
fn bad() -> i64 ! HandleError {
  var d: heap? dyn Read = null
  val o: handle(own) S = new handle S { v: 41 }
  val w: handle S = o.weak()
  val g: borrow S = w.get()?
  d = new heap Hold { g: own g }
  return 41
}`,
      ],
    ];

    for (const [label, src] of reverseCases) {
      const file = `s28_e0335_rev_${label}.jn`;
      assert.deepEqual(
        checkCodes(src, file),
        ["E0335_TREE_ONLY_IN_NON_TREE_STORAGE"],
        `${label} 静态应精确单报 E0335_TREE_ONLY_IN_NON_TREE_STORAGE`,
      );
      const lax = runBypass(src, file, "bad", false);
      assert.equal(lax.outcome.kind, "pass", `${label} 默认模式走 Deferred 继续执行，实得 ${lax.outcome.kind}: ${lax.outcome.detail}`);
      assert.deepEqual(lax.minorKinds, ["HANDLE_DESTROY_WITH_LIVE_GUARD"], `${label} 默认模式应记 1 条 HANDLE_DESTROY_WITH_LIVE_GUARD`);
      const strict = runBypass(src, file, "bad", true);
      assert.equal(strict.outcome.kind, "fault", `${label} 严格模式应报 fault，实得 ${strict.outcome.kind}: ${strict.outcome.detail}`);
      assert.equal(strict.outcome.fault, "HANDLE_DESTROY_WITH_LIVE_GUARD", `${label} 严格模式故障码不符`);
    }
  });

  test("S2.8-2 E0335 绕检：rcheck guard 塞入 handle(own) 或 gc 载荷带出围栏稳定触发 FENCE_ESCAPE", () => {
    const fenceCases: readonly [string, string][] = [
      [
        "rcheck_guard入handle载荷",
        `struct S { v: i64 }
struct W { s: S }
struct Box { g: borrow S }
fn bad() -> i64 ! HandleError {
  var h: handle(own)? Box = null
  var w: W = W { s: S { v: 29 } }
  rcheck(w) {
    val g: borrow S = w.s
    h = new handle Box { g: own g }
  }
  return 29
}`,
      ],
      [
        "rcheck_guard入gc载荷",
        `struct S { v: i64 }
struct W { s: S }
struct G { g: borrow S }
fn bad() -> i64 {
  var x: gc? G = null
  var w: W = W { s: S { v: 29 } }
  rcheck(w) {
    val g: borrow S = w.s
    x = new gc G { g: own g }
  }
  return 29
}`,
      ],
    ];

    for (const [label, src] of fenceCases) {
      const file = `s28_e0335_fence_${label}.jn`;
      const codes = checkCodes(src, file);
      assert.ok(
        codes.includes("E0335_TREE_ONLY_IN_NON_TREE_STORAGE"),
        `${label} 静态应包含 E0335_TREE_ONLY_IN_NON_TREE_STORAGE，实得 ${codes.join(",")}`,
      );
      for (const strict of [false, true]) {
        const res = runBypass(src, file, "bad", strict);
        assert.equal(res.outcome.kind, "violation", `${label} [strict=${strict}] 应报 violation，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
        assert.match(res.outcome.detail, /\[FENCE_ESCAPE\]/, `${label} [strict=${strict}] 应触发 FENCE_ESCAPE，实得 ${res.outcome.detail}`);
      }
    }
  });

  test("S2.8-2 E0335 近邻正例：handle(own) 与 gc 载荷改存弱柄 handle S 静态零诊断且双模式实跑返回 42", () => {
    const src = `struct S { v: i64 }
struct Box { w: handle S }
struct GNode { w: handle S }
fn helper() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 21 }
  val b: handle(own) Box = new handle Box { w: o.weak() }
  val gn: gc GNode = new gc GNode { w: o.weak() }
  val a: i64 = b.get()?.w.get()?.v
  val c: i64 = gn.w.get()?.v
  return a + c
}
fn go() -> i64 {
  return helper() catch 0
}`;
    // 设计卡 FC-7 / SOP §5 G2 ③：正例内置静态零诊断前置校验
    assert.deepEqual(checkCodes(src, "s28_e0335_good.jn"), [], "近邻正例应零诊断");
    for (const strict of [false, true]) {
      const res = runBypass(src, "s28_e0335_good.jn", "go", strict);
      assert.equal(res.outcome.kind, "pass", `正例 [strict=${strict}] 应 pass，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
      assert.equal(res.value, "42", `正例 [strict=${strict}] 返回值应为 42（21 + 21）`);
      assert.deepEqual(res.minorKinds, [], `正例 [strict=${strict}] 不应产生任何轻微诊断事件`);
    }
  });

  // ---- S2.8-4：E0208 / E0213 / E0215 三条 GC 安全码绕检运行期后果验证 ----

  test("S2.8-4 E0208 绕检：从共享 gc 移出 UniqueMove 字段或消费解盒，经共享别名读取稳定触发 READ_MOVED / UAF", () => {
    const cases: readonly [string, string, RegExp][] = [
      [
        "heap字段移出后别名读",
        `struct Box { p: heap i64 }
fn take_p(own p: heap i64) -> i64 { return *p }
fn bad() -> i64 {
  val g1: gc Box = new gc Box { p: new heap i64 { 42 } }
  val g2: gc Box = g1
  val x: i64 = take_p(own g1.p)
  return x + *g2.p
}`,
        /\[READ_MOVED\]\s+字段 Box\.p 已移出/,
      ],
      [
        "String字段移出后别名读",
        `struct Doc { s: String }
fn take_s(own s: String) -> isize { return s.len() }
fn bad() -> isize {
  val g1: gc Doc = new gc Doc { s: String.from_str("hello") }
  val g2: gc Doc = g1
  val n: isize = take_s(own g1.s)
  return n + g2.s.len()
}`,
        /\[READ_MOVED\]\s+字段 Doc\.s 已移出/,
      ],
      [
        "解盒UniqueMove释放后别名读",
        `struct Unique { p: heap i64 }
fn bad() -> i64 {
  val g1: gc Unique = new gc Unique { p: new heap i64 { 42 } }
  val g2: gc Unique = g1
  val u: Unique = *g1
  drop u
  return *g2.p
}`,
        /\[UAF\]\s+堆块 i64 已释放/,
      ],
    ];

    for (const [label, src, wantDetail] of cases) {
      const file = `s28_e0208_${label}.jn`;
      // 设计卡 FC-4：先锁定静态检查器精确单报 E0208
      assert.deepEqual(
        checkCodes(src, file),
        ["E0208_MOVE_OUT_OF_SHARED_GC"],
        `${label} 静态应精确单报 E0208_MOVE_OUT_OF_SHARED_GC`,
      );
      // 设计卡 FC-6：normal 与 stress 两档 GC 审计双跑验证
      for (const gcAuditMode of ["normal", "stress"] as const) {
        const res = runBypass(src, file, "bad", { gcAuditMode });
        assert.equal(
          res.outcome.kind,
          "violation",
          `${label} [gcAuditMode=${gcAuditMode}] 应报 violation，实得 ${res.outcome.kind}: ${res.outcome.detail}`,
        );
        assert.match(res.outcome.detail, wantDetail, `${label} [gcAuditMode=${gcAuditMode}] 违例细节不符：${res.outcome.detail}`);
      }
    }
  });

  test("S2.8-4 E0208 近邻正例：经 gc 路径对 heap? 字段调用 take() 静态零诊断且双审计档返回 42", () => {
    const src = `struct Holder { slot: heap? i64 }
fn good() -> i64 {
  val g1: gc Holder = new gc Holder { slot: new heap i64 { 31 } }
  val g2: gc Holder = g1
  val taken: heap? i64 = g1.slot.take()
  var r: i64 = 0
  if taken != null { r = *taken }
  if g2.slot == null { r += 11 }
  return r
}`;
    // 设计卡 FC-5 / SOP §5 G2 ③：近邻正例内置静态零诊断前置校验
    assert.deepEqual(checkCodes(src, "s28_e0208_good.jn"), [], "E0208 近邻正例应零诊断");
    for (const gcAuditMode of ["normal", "stress"] as const) {
      const res = runBypass(src, "s28_e0208_good.jn", "good", { gcAuditMode });
      assert.equal(res.outcome.kind, "pass", `正例 [gcAuditMode=${gcAuditMode}] 应 pass，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
      assert.equal(res.value, "42", `正例 [gcAuditMode=${gcAuditMode}] 返回值应为 42（31 + 11）`);
      assert.deepEqual(res.minorKinds, [], `正例 [gcAuditMode=${gcAuditMode}] 不应有轻微诊断事件`);
    }
  });

  test("S2.8-4 E0213 绕检：含强 gc 类型定义 drop 钩子在两遍清扫拆边后于钩子体内撞空槽（illtyped）并在 rc_only 触发 GC_CYCLE_LEAK_DETECTED", () => {
    const detachCases: readonly [string, string, RegExp][] = [
      [
        "成环Node自身drop读已拆空非空gc字段",
        `struct Leaf { v: i64 }
struct Node { next: gc? Node, leaf: gc Leaf }
impl Node {
  fn drop(own self) {
    val x: i64 = self.leaf.v
  }
}
fn bad() -> i64 {
  val lf: gc Leaf = new gc Leaf { v: 7 }
  val a: gc Node = new gc Node { next: null, leaf: lf }
  val b: gc Node = new gc Node { next: a, leaf: lf }
  a.next = b
  return 1
}`,
        /期望记录，得到 null @s28_e0213_成环Node自身drop读已拆空非空gc字段\.jn:5:/,
      ],
      [
        "运行中途后备追踪清扫drop读已拆空非空gc字段",
        `struct Leaf { v: i64 }
struct Node { next: gc? Node, leaf: gc Leaf }
impl Node {
  fn drop(own self) {
    val x: i64 = self.leaf.v
  }
}
fn make_cycle() -> i64 {
  val lf: gc Leaf = new gc Leaf { v: 7 }
  val a: gc Node = new gc Node { next: null, leaf: lf }
  val b: gc Node = new gc Node { next: a, leaf: lf }
  a.next = b
  return 1
}
fn bad() -> i64 {
  val r1: i64 = make_cycle()
  val t1: gc Leaf = new gc Leaf { v: 1 }
  val t2: gc Leaf = new gc Leaf { v: 2 }
  val t3: gc Leaf = new gc Leaf { v: 3 }
  return r1 + t1.v + t2.v + t3.v
}`,
        /期望记录，得到 null @s28_e0213_运行中途后备追踪清扫drop读已拆空非空gc字段\.jn:5:/,
      ],
      [
        "嵌套含gc包装体Wrap的drop读已拆空非空gc字段",
        `struct Leaf { v: i64 }
struct Wrap { target: gc Leaf }
impl Wrap {
  fn drop(own self) {
    val x: i64 = self.target.v
  }
}
struct Node { next: gc? Node, w: Wrap }
fn bad() -> i64 {
  val lf: gc Leaf = new gc Leaf { v: 42 }
  val a: gc Node = new gc Node { next: null, w: Wrap { target: lf } }
  val b: gc Node = new gc Node { next: a, w: Wrap { target: lf } }
  a.next = b
  return 1
}`,
        /期望记录，得到 null @s28_e0213_嵌套含gc包装体Wrap的drop读已拆空非空gc字段\.jn:5:/,
      ],
      [
        "成环Node自身drop写已拆空非空gc字段",
        `struct Leaf { v: i64 }
struct Node { next: gc? Node, leaf: gc Leaf }
impl Node {
  fn drop(own self) {
    self.leaf.v = 99
  }
}
fn bad() -> i64 {
  val lf: gc Leaf = new gc Leaf { v: 7 }
  val a: gc Node = new gc Node { next: null, leaf: lf }
  val b: gc Node = new gc Node { next: a, leaf: lf }
  a.next = b
  return 1
}`,
        /gcRefVal 期望 gc 引用，得到 null @s28_e0213_成环Node自身drop写已拆空非空gc字段\.jn:5:/,
      ],
    ];

    for (const [label, src, wantDetail] of detachCases) {
      const file = `s28_e0213_${label}.jn`;
      // 设计卡 FC-4：静态精确单报 E0213
      assert.deepEqual(
        checkCodes(src, file),
        ["E0213_DROP_HOOK_ON_GC_TYPE"],
        `${label} 静态应精确单报 E0213_DROP_HOOK_ON_GC_TYPE`,
      );
      // 设计卡 FC-6：cyclic 与 rc_only 双策略 × normal/stress 双审计档
      for (const gcAuditMode of ["normal", "stress"] as const) {
        const cyc = runBypass(src, file, "bad", { gcPolicy: "cyclic", gcAuditMode, gcCollectThreshold: 2 });
        assert.equal(
          cyc.outcome.kind,
          "illtyped",
          `${label} [cyclic/${gcAuditMode}] 应报 illtyped，实得 ${cyc.outcome.kind}: ${cyc.outcome.detail}`,
        );
        assert.match(cyc.outcome.detail, wantDetail, `${label} [cyclic/${gcAuditMode}] 必须锁定 drop 钩子内空槽坐标：${cyc.outcome.detail}`);

        const rco = runBypass(src, file, "bad", { gcPolicy: "rc_only", gcAuditMode });
        assert.equal(
          rco.outcome.kind,
          "illtyped",
          `${label} [rc_only/${gcAuditMode}] 拆边清理运行 drop 应报 illtyped，实得 ${rco.outcome.kind}: ${rco.outcome.detail}`,
        );
        assert.match(rco.outcome.detail, wantDetail, `${label} [rc_only/${gcAuditMode}] 必须锁定 drop 钩子内空槽坐标：${rco.outcome.detail}`);
        assert.deepEqual(
          rco.minorKinds,
          ["GC_CYCLE_LEAK_DETECTED"],
          `${label} [rc_only/${gcAuditMode}] 应先记 GC_CYCLE_LEAK_DETECTED`,
        );
      }
    }

    // 判空钩子绕过空槽解引用时，rc_only 默认记 GC_CYCLE_LEAK_DETECTED，strictGcCycles 升格失败拦截
    const guardedCycleSrc = `struct Node { next: gc? Node, data: heap i64 }
impl Node {
  fn drop(own self) {
    if self.next != null {
      val v: i64 = *self.next.data
    }
  }
}
fn bad() -> i64 {
  val a: gc Node = new gc Node { next: null, data: new heap i64 { 10 } }
  val b: gc Node = new gc Node { next: a, data: new heap i64 { 20 } }
  a.next = b
  return 1
}`;
    assert.deepEqual(
      checkCodes(guardedCycleSrc, "s28_e0213_rc_only_cycle.jn"),
      ["E0213_DROP_HOOK_ON_GC_TYPE"],
      "判空钩子强环静态应精确单报 E0213_DROP_HOOK_ON_GC_TYPE",
    );
    for (const gcAuditMode of ["normal", "stress"] as const) {
      const lax = runBypass(guardedCycleSrc, "s28_e0213_rc_only_cycle.jn", "bad", { gcPolicy: "rc_only", gcAuditMode });
      assert.deepEqual(lax.minorKinds, ["GC_CYCLE_LEAK_DETECTED"], `rc_only 默认模式 [${gcAuditMode}] 应记 GC_CYCLE_LEAK_DETECTED`);
      const strict = runBypass(guardedCycleSrc, "s28_e0213_rc_only_cycle.jn", "bad", {
        gcPolicy: "rc_only",
        gcAuditMode,
        strictGcCycles: true,
      });
      assert.equal(strict.outcome.kind, "fail", `rc_only strict [${gcAuditMode}] 应 fail，实得 ${strict.outcome.kind}: ${strict.outcome.detail}`);
      assert.match(strict.outcome.detail, /GC_CYCLE_LEAK_DETECTED/, `rc_only strict [${gcAuditMode}] 应含 GC_CYCLE_LEAK_DETECTED`);
      assert.deepEqual(strict.minorKinds, ["GC_CYCLE_LEAK_DETECTED"]);
    }
  });

  test("S2.8-4 E0213 近邻正例：将 drop 钩子放入不含 gc 的包装字段 Res 静态零诊断且双审计档返回 42", () => {
    const src = `struct Res { tag: i64 }
impl Res {
  fn drop(own self) {}
}
struct Node { next: gc? Node, res: Res, v: i64 }
fn good() -> i64 {
  val a: gc Node = new gc Node { next: null, res: Res { tag: 1 }, v: 19 }
  val b: gc Node = new gc Node { next: a, res: Res { tag: 2 }, v: 23 }
  a.next = b
  return a.v + b.v
}`;
    // 设计卡 FC-5 / SOP §5 G2 ③：近邻正例内置静态零诊断前置校验
    assert.deepEqual(checkCodes(src, "s28_e0213_good.jn"), [], "E0213 近邻正例应零诊断");
    for (const gcAuditMode of ["normal", "stress"] as const) {
      const res = runBypass(src, "s28_e0213_good.jn", "good", { gcPolicy: "cyclic", gcAuditMode, gcCollectThreshold: 2 });
      assert.equal(res.outcome.kind, "pass", `正例 [gcAuditMode=${gcAuditMode}] 应 pass，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
      assert.equal(res.value, "42", `正例 [gcAuditMode=${gcAuditMode}] 返回值应为 42（19 + 23）`);
      assert.deepEqual(res.minorKinds, [], `正例 [gcAuditMode=${gcAuditMode}] 不应有轻微诊断事件`);
    }
  });

  test("S2.8-4 E0215 绕检：从 gc 派生切片/字符串视图或栈 dyn 后经共享别名改写宿主稳定触发 STALE_REF / UAF / RUNTIME_BORROW_VIOLATION", () => {
    const violationCases: readonly [string, string, RegExp][] = [
      [
        "Vec切片视图经别名clear失效",
        `struct Holder { items: Vec<i64> }
fn bad() -> i64 {
  val g1: gc Holder = new gc Holder { items: Vec.new() }
  g1.items.push(10)
  val g2: gc Holder = g1
  val s: []i64 = g1.items.as_slice()
  g2.items.clear()
  return s[0]
}`,
        /\[STALE_REF\]\s+切片视图的缓冲区/,
      ],
      [
        "Vec切片视图经别名push扩容失效",
        `struct Holder { items: Vec<i64> }
fn bad() -> i64 {
  val g1: gc Holder = new gc Holder { items: Vec.new() }
  g1.items.push(10)
  val g2: gc Holder = g1
  val s: []i64 = g1.items.as_slice()
  g2.items.push(20)
  return s[0]
}`,
        /\[STALE_REF\]\s+切片视图的缓冲区/,
      ],
      [
        "str视图经别名覆写String释放触发UAF",
        `struct Doc { title: String }
fn bad() -> isize {
  val g1: gc Doc = new gc Doc { title: String.from_str("hello") }
  val g2: gc Doc = g1
  val s: str = g1.title.as_str()
  g2.title = String.from_str("world")
  return s.len()
}`,
        /\[UAF\]\s+字符串缓冲/,
      ],
    ];

    for (const [label, src, wantDetail] of violationCases) {
      const file = `s28_e0215_${label}.jn`;
      // 设计卡 FC-4：静态精确单报 E0215
      assert.deepEqual(
        checkCodes(src, file),
        ["E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN"],
        `${label} 静态应精确单报 E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`,
      );
      for (const gcAuditMode of ["normal", "stress"] as const) {
        const res = runBypass(src, file, "bad", { gcAuditMode });
        assert.equal(
          res.outcome.kind,
          "violation",
          `${label} [gcAuditMode=${gcAuditMode}] 应报 violation，实得 ${res.outcome.kind}: ${res.outcome.detail}`,
        );
        assert.match(res.outcome.detail, wantDetail, `${label} [gcAuditMode=${gcAuditMode}] 违例细节不符：${res.outcome.detail}`);
      }
    }

    // 经 gc 字段路径擦除为栈 dyn 后，函数内经共享别名覆写字段触发 RUNTIME_BORROW_VIOLATION
    const dynSrc = `trait Show { fn val_of(self) -> i64 }
struct Item { x: i64 }
impl Show for Item { fn val_of(self) -> i64 { return self.x } }
struct Holder { it: heap Item }
fn use_dyn(d: dyn Show, g2: gc Holder) -> i64 {
  g2.it = new heap Item { x: 99 }
  return d.val_of()
}
fn bad() -> i64 {
  val g1: gc Holder = new gc Holder { it: new heap Item { x: 7 } }
  val g2: gc Holder = g1
  return use_dyn(*g1.it, g2)
}`;
    assert.deepEqual(
      checkCodes(dynSrc, "s28_e0215_dyn_alias_write.jn"),
      ["E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN"],
      "gc 字段擦除栈 dyn 静态应精确单报 E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN",
    );
    for (const gcAuditMode of ["normal", "stress"] as const) {
      const res = runBypass(dynSrc, "s28_e0215_dyn_alias_write.jn", "bad", { gcAuditMode });
      assert.equal(res.outcome.kind, "fault", `栈 dyn 绕检 [${gcAuditMode}] 应报 fault，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
      assert.equal(res.outcome.fault, "RUNTIME_BORROW_VIOLATION", `栈 dyn 绕检 [${gcAuditMode}] 故障码不符`);
      assert.match(
        res.outcome.detail,
        /RUNTIME_BORROW_VIOLATION:.*Holder#.*@s28_e0215_dyn_alias_write\.jn:6:/,
        `栈 dyn 绕检 [${gcAuditMode}] 故障明细应锁定写点行号与宿主：${res.outcome.detail}`,
      );
    }
  });

  test("S2.8-4 E0215 近邻正例：§8.4 槽位索引 for 遍历与 String 按值复制静态零诊断且双审计档返回 42", () => {
    const src = `struct Holder { items: Vec<i64>, title: String }
fn good() -> i64 {
  val g1: gc Holder = new gc Holder { items: Vec.new(), title: String.from_str("hello") }
  g1.items.push(15)
  g1.items.push(22)
  val g2: gc Holder = g1
  var sum: i64 = 0
  for x in g1.items {
    sum += x
  }
  val t: String = g1.title
  g2.title = String.from_str("hi")
  return sum + t.len()
}`;
    // 设计卡 FC-5 / SOP §5 G2 ③：近邻正例内置静态零诊断前置校验
    assert.deepEqual(checkCodes(src, "s28_e0215_good.jn"), [], "E0215 近邻正例应零诊断");
    for (const gcAuditMode of ["normal", "stress"] as const) {
      const res = runBypass(src, "s28_e0215_good.jn", "good", { gcAuditMode });
      assert.equal(res.outcome.kind, "pass", `正例 [gcAuditMode=${gcAuditMode}] 应 pass，实得 ${res.outcome.kind}: ${res.outcome.detail}`);
      assert.equal(res.value, "42", `正例 [gcAuditMode=${gcAuditMode}] 返回值应为 42（15 + 22 + 5）`);
      assert.deepEqual(res.minorKinds, [], `正例 [gcAuditMode=${gcAuditMode}] 不应有轻微诊断事件`);
    }
  });
}
