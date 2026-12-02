// ============================================================================
// s2_8_bypass_tests —— S2.8 绕检运行期后果验证（独立文件，由 exec_tests.ts 末尾挂载）
//
// 依据：docs/handoff/T-20261202-s2-8-1-audit-next07.md §用户已定 #3、
//       docs/tests/2026-12-02_s2_8_0_inventory_acceptance.md §4.4 / §5 第 3 条。
//
// 验证 E0310_NEW_STACK_ELEMENT_NOT_PLAIN 拦下的是真实运行期内存危险：
//   - NeedsDrop 元素（String 临时值 / 具名绑定、heap i64、Vec<i64>、含 heap 结构体、自定义 drop）：
//     帧出口 stackRestore 不执行逐元素析构 → jrt 确定性捕获 [LEAK]；
//   - IsView 元素（str、含 str 字段结构体）：
//     结果 Origin={LocalFrame} 丢弃填充源冻结，drop 源后读元素 → jrt 确定性捕获 [UAF]；
//   - 近邻平凡正例（[]i64）：前置静态零诊断校验 + jrt pass + 可区分返回值（14n）。
// ============================================================================

import assert from "node:assert/strict";
import { featureGate } from "../../src/frontend/feature_gate.ts";
import { checkModule } from "../../src/sema/check.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { collectDecls, driveRet, load, parseSource, type TestOutcome } from "../../src/backend/js/run.ts";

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
  strict = false,
): { outcome: TestOutcome; value: string | undefined; minorKinds: readonly string[] } {
  const parsed = parseSource(src, file);
  assert.deepEqual(parsed.parseErrors, [], `${file} 应无解析错误`);
  const inputs = parsed.inputs.map((i) => ({ file: i.file, ast: i.ast }));
  const ld = load(inputs, 200_000, null, { strict });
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
}
