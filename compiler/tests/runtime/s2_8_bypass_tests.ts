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

function runBypass(src: string, file: string, fnName: string): { outcome: TestOutcome; value: string | undefined } {
  const parsed = parseSource(src, file);
  assert.deepEqual(parsed.parseErrors, [], `${file} 应无解析错误`);
  const inputs = parsed.inputs.map((i) => ({ file: i.file, ast: i.ast }));
  const ld = load(inputs, 200_000, null, {});
  const decls = collectDecls(inputs.map((i) => i.ast));
  const fn = decls.fns.get(fnName);
  assert.ok(fn !== undefined, `${file} 缺少入口函数 ${fnName}`);
  return driveRet(ld, fn, decls, 0);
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
}
