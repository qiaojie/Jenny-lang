// ============================================================================
// C3 / M2 准出（C3.6）：node tests/sema/m2_gate.ts
// 每个 M2 准出码一条反例必须命中，一条近邻正例必须不命中。
// W0202 为构建级码：以 A4-P3 → A4-N4 两次构建差分承接（K1 §7 第 8 条）。
// FlowContract 回退的诊断须注明“此处使用签名契约”（K1 §5.4）。
// unknownSites 计数器必须在数（Q4：准出报告公开跳过点位数）。
// ============================================================================

import { coreOf } from "../../src/core/lower.ts";
import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../../src/frontend/surface_ast.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { checkModule, checkModuleReport } from "../../src/sema/check.ts";
import { checkOwnership } from "../../src/verify/ownership_checker.ts";
import { buildSummaries, diffSummaries } from "../../src/verify/flow_summary.ts";

const E0106 = "E0106_READONLY_PARAM_MUTATION";
const E0201 = "E0201_USE_AFTER_OWN";
const E0202 = "E0202_VIEW_INVALIDATION";
const E0203 = "E0203_VIEW_STRUCT_ESCAPE";
const E0205 = "E0205_STACK_CLOSURE_ESCAPE";
const E0207 = "E0207_LOCAL_VIEW_RETURN_ESCAPE";
const E0211 = "E0211_IMPLICIT_MOVE_FORBIDDEN";
const E0212 = "E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN";
const E0216 = "E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN";
const E0219 = "E0219_DROP_HOOK_CONSUMES_SELF";
const E0220 = "E0220_DIRECT_DROP_HOOK_CALL";
const E0221 = "E0221_DROP_NOTHING_TO_RELEASE";
const E0225 = "E0225_COPY_CAPTURE_NOT_COPYABLE";
const E0226 = "E0226_DROP_HOOK_ON_VIEW_TYPE";
const W0202 = "W0202_FLOW_IMPL_WIDENED";

const M2_CODES = [
  E0106,
  E0201,
  E0202,
  E0203,
  E0205,
  E0207,
  E0211,
  E0212,
  E0216,
  E0219,
  E0220,
  E0221,
  E0225,
  E0226,
  W0202,
];

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function codesOf(src: string): string[] {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  if (pr.file === null) return [];
  return checkModule(pr.file).map((d) => d.code);
}

function diagsOf(src: string): readonly { code: string; message: string }[] {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  if (pr.file === null) return [];
  return checkModule(pr.file);
}

interface Arm {
  readonly code: string;
  readonly positive: () => string[];
  readonly negative: () => string[];
}

// 正反例与 tests/spec_corpus/<code>/ 的 M2 用例同构；正例取紧邻形态。
const arms: readonly Arm[] = [
  {
    // spec_corpus E0106-N3：同一次调用两个 mut 形参绑同一根
    code: E0106,
    positive: () =>
      codesOf(`fn both(mut a: Vec<i64>, mut b: Vec<i64>) {}
fn good() {
  var v: Vec<i64> = Vec.new()
  var w: Vec<i64> = Vec.new()
  both(mut v, mut w)
}
`),
    negative: () =>
      codesOf(`fn both(mut a: Vec<i64>, mut b: Vec<i64>) {}
fn bad() {
  var v: Vec<i64> = Vec.new()
  both(mut v, mut v)
}
`),
  },
  {
    // spec_corpus E0201-N2：own 实参撞接收者预订（两阶段借用）
    code: E0201,
    positive: () =>
      codesOf(`struct Bag { n: i64 }
impl Bag {
  fn merge(mut self, own other: heap Bag) {}
}
fn good(own b: heap Bag, own c: heap Bag) {
  b.merge(own c)
}
`),
    negative: () =>
      codesOf(`struct Bag { n: i64 }
impl Bag {
  fn merge(mut self, own other: heap Bag) {}
}
fn bad(own b: heap Bag) {
  b.merge(own b)
}
`),
  },
  {
    // spec_corpus E0202-N1：for 迭代期间 mut 调用失效化被借容器
    code: E0202,
    positive: () =>
      codesOf(`fn good() {
  var v: Vec<i64> = Vec.new()
  for item in v {
    val x: i64 = item
  }
  v.push(own 1)
}
`),
    negative: () =>
      codesOf(`fn bad() {
  var v: Vec<i64> = Vec.new()
  for item in v {
    v.push(own 1)
  }
}
`),
  },
  {
    // spec_corpus E0203-N2：mut 去向存 Place(s) 来源（h.s = s.as_str()）
    code: E0203,
    positive: () =>
      codesOf(`struct Holder { s: str }
fn good(mut h: Holder) {
  h.s = "lit"
}
`),
    negative: () =>
      codesOf(`struct Holder { s: str }
fn bad(mut h: Holder, s: String) {
  h.s = s.as_str()
}
`),
  },
  {
    // spec_corpus E0205-N2：fn 形参经返回值逃逸（非零捕获值一律拒）
    code: E0205,
    positive: () =>
      codesOf(`fn good() -> fn(i64) -> i64 {
  return fn(x: i64) -> i64 => x + 1
}
`),
    negative: () =>
      codesOf(`fn keep(f: fn(i64) -> i64) -> fn(i64) -> i64 {
  return f
}
`),
  },
  {
    // spec_corpus E0207-N1：本地 String 的视图经返回值逃逸
    code: E0207,
    positive: () =>
      codesOf(`fn good(s: str) -> str {
  return s
}
`),
    negative: () =>
      codesOf(`fn bad() -> str {
  val s: String = String.from_str("x")
  return s.as_str()
}
`),
  },
  {
    // spec_corpus E0211-N2：own 被 for 迭代的 Vec 元素
    code: E0211,
    positive: () =>
      codesOf(`struct Node { v: i64 }
fn look(n: heap Node) {}
fn good(v: Vec<heap Node>) {
  for item in v {
    look(item)
  }
}
`),
    negative: () =>
      codesOf(`struct Node { v: i64 }
fn take(own n: heap Node) {}
fn bad(v: Vec<heap Node>) {
  for item in v {
    take(own item)
  }
}
`),
  },
  {
    // spec_corpus E0212-N1：闭包体引用未列捕获的外层绑定
    code: E0212,
    positive: () =>
      codesOf(`fn good() {
  val n: i64 = 1
  val f = fn[n](x: i64) -> i64 => x + n
}
`),
    negative: () =>
      codesOf(`fn bad() {
  val n: i64 = 1
  val f = fn(x: i64) -> i64 => x + n
}
`),
  },
  {
    // spec_corpus E0216-N1：heap Node 传给 Node 形参（隐式解引用）
    code: E0216,
    positive: () =>
      codesOf(`struct Node { v: i64 }
fn use_ptr(p: heap Node) {}
fn good(p: heap Node) {
  use_ptr(p)
}
`),
    negative: () =>
      codesOf(`struct Node { v: i64 }
fn use_node(n: Node) {}
fn bad(p: heap Node) {
  use_node(p)
}
`),
  },
  {
    // spec_corpus E0219-N1：drop 钩子里消费整体 self
    code: E0219,
    positive: () =>
      codesOf(`struct Res { fd: i64 }
fn log(n: i64) {}
impl Res {
  fn drop(own self) {
    log(self.fd)
  }
}
`),
    negative: () =>
      codesOf(`struct Res { fd: i64 }
fn close(own r: Res) {}
impl Res {
  fn drop(own self) {
    close(own self)
  }
}
`),
  },
  {
    // spec_corpus E0220-N1：用户直接调用 .drop()
    code: E0220,
    positive: () =>
      codesOf(`struct Res { fd: i64 }
impl Res { fn drop(own self) {} }
fn good(own r: Res) {
  drop r
}
`),
    negative: () =>
      codesOf(`struct Res { fd: i64 }
impl Res { fn drop(own self) {} }
fn bad(own r: Res) {
  r.drop()
}
`),
  },
  {
    // spec_corpus E0221-N1：drop TrivialCopy
    code: E0221,
    positive: () =>
      codesOf(`fn good() {
  val v: Vec<i64> = Vec.new()
  drop v
}
`),
    negative: () =>
      codesOf(`fn bad() {
  val n: i64 = 1
  drop n
}
`),
  },
  {
    // spec_corpus E0225-N1：copy 捕获非可拷贝 Unique 值
    code: E0225,
    positive: () =>
      codesOf(`fn good() {
  val n: i64 = 1
  val f = fn[copy n](x: i64) -> i64 => x + n
}
`),
    negative: () =>
      codesOf(`fn bad() {
  val v: Vec<i64> = Vec.new()
  val f = fn[copy v](x: i64) -> i64 { x }
}
`),
  },
  {
    // spec_corpus E0226-N1 / 35 号 A6-N3：视图类型定义 drop 钩子
    code: E0226,
    positive: () =>
      codesOf(`struct Line { text: String }
impl Line {
  fn drop(own self) {}
}
`),
    negative: () =>
      codesOf(`struct Line { text: str }
impl Line {
  fn drop(own self) {}
}
`),
  },
];

test("M2 准出码各有一条反例命中、一条近邻正例不命中（W0202 构建级除外）", () => {
  assert.deepEqual(
    arms.map((a) => a.code),
    M2_CODES.filter((c) => c !== W0202),
  );
  for (const arm of arms) {
    const positive = arm.positive();
    const negative = arm.negative();
    assert.ok(!positive.includes(arm.code), `${arm.code} 正例误报 ${positive.join(",")}`);
    assert.ok(negative.includes(arm.code), `${arm.code} 反例未拦截 ${negative.join(",") || "（无诊断）"}`);
  }
});

/** 解析 + 脱糖 + 检查，返回模型与 FlowImpl 产物（与 flow_summary_tests 同套） */
function build(src: string): {
  model: ReturnType<typeof buildBorrowCfg>;
  impls: ReturnType<typeof checkOwnership>["flowImpls"];
} {
  const lx = lex(src, "build.jn");
  const pr = parseTokens(lx.tokens, "build.jn");
  assert.ok(pr.file !== null, "测试源码须可解析");
  const resolved = resolveModule(coreOf(pr.file as ModuleFile), []);
  const model = buildBorrowCfg(coreOf(pr.file as ModuleFile), resolved.opaque);
  return { model, impls: checkOwnership(model).flowImpls };
}

test("W0202：A4-P3 → A4-N4 相邻构建摘要扩大命中，收窄 / 不变 / 新增不报", () => {
  const p3 = build(`pub fn pick(a: str, b: str) -> str {
  return a
}
`);
  const n4 = build(`pub fn pick(a: str, b: str) -> str {
  if a.len() > 0 {
    return a
  }
  return b
}
`);
  const f1 = buildSummaries(p3.model, p3.impls).file;
  const f2 = buildSummaries(n4.model, n4.impls).file;
  const out = diffSummaries(f1, f2);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.code, W0202);
  assert.ok(out[0]?.message.includes("in:b"), out[0]?.message);
  assert.equal(diffSummaries(f1, f1).length, 0);
  assert.equal(diffSummaries(f2, f1).length, 0);
});

test("FlowContract 回退的诊断注明“此处使用签名契约”（K1 §5.4 / 35 号 A4-N3）", () => {
  const ds = diagsOf(`fn make_temp() -> String {
  return String.from_str("t")
}
fn bad(x: str, f: fn(str, str) -> str) -> i64 {
  val r: str = f(x, make_temp().as_str())
  return r.len()
}`);
  const hit = ds.find((d) => d.code === E0207);
  assert.ok(hit !== undefined, `期望 ${E0207}，实际 [${ds.map((d) => d.code).join(", ")}]`);
  assert.ok(hit.message.includes("此处使用签名契约"), `契约注明缺失：${hit.message}`);
});

test("直接调用按 FlowImpl 不误报（35 号 A4-P2）", () => {
  const codes = codesOf(`fn pick(a: str, b: str) -> str {
  return a
}
fn make_temp() -> String {
  return String.from_str("t")
}
fn good(x: str) -> i64 {
  val r: str = pick(x, make_temp().as_str())
  return r.len()
}`);
  assert.deepEqual(
    codes.filter((c) => c !== "E0109_ENTRY_POINT_MISSING"),
    [],
    codes.join(","),
  );
});

test("unknownSites 计数器在数（Q4：跳过点位公开计数）", () => {
  const lx = lex("fn f() {\n  val n: i64 = 1\n}\n", "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  assert.ok(pr.file !== null);
  const rep = checkModuleReport(pr.file);
  assert.ok(
    Number.isInteger(rep.unknownSites) && rep.unknownSites >= 0,
    `unknownSites 应为非负整数，实际 ${rep.unknownSites}`,
  );
});

console.log(`\n${passed} passed`);
