// ============================================================================
// 参考执行端到端自检（M2b-1 R2）：node tests/runtime/exec_tests.ts
// Jenny 源码 → 生成 JS → jrt 执行。覆盖计划 §2 第 4 条的 JS 语义差异、
// 控制流、错误与 ?、契约、模式、蓝图测试，以及 R2 已能检出的内存违例。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collectDecls, drive, driveRet, load, type Loaded, parseSource, runOne, type TestOutcome, Unrunnable } from "../../src/backend/js/run.ts";
import { checkFile, frontendRun } from "../../src/check_file.ts";
import { coreOf } from "../../src/core/lower.ts";
import { JsGen, tsDictKeyOf } from "../../src/backend/js/gen.ts";
import { canonicalTypeParts, evalLayout, UnresolvedConstArgError } from "../../src/sema/type_id.ts";
import {
  checkerVerdict,
  classifyFuzzEval,
  classifyNegOutcomes,
  classifyRefExecUnit,
  isBad,
  isGcAuditViolation,
  specCorpus,
  unitOutcome,
} from "../../src/backend/js/corpus.ts";
import { Runtime, type RuntimeOptions, type Value } from "../../runtime/jrt.ts";
import { validateGoldenEvent, validateGoldenHeader, type GoldenStreamHeader } from "../../runtime/golden_stream.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let passed = 0;
// 定向复测（撤回变异时只跑相关用例，T-20261209-v0-2-friction）：JENNY_EXEC_ONLY=<子串> 只跑名字含该子串的用例
const ONLY = process.env["JENNY_EXEC_ONLY"] ?? "";
let skipped = 0;
function test(name: string, fn: () => void): void {
  if (ONLY !== "" && !name.includes(ONLY)) { skipped += 1; return; }
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function compile(src: string, file = "t.jn"): Loaded {
  const { inputs, parseErrors } = parseSource(src, file);
  assert.deepEqual(parseErrors, [], "语料应能解析");
  const ld = load(inputs);
  assert.deepEqual(ld.unsupported, [], "语料不应含不支持的构造");
  return ld;
}

/** 调用零参函数并归类 */
function run(ld: Loaded, name: string): TestOutcome {
  const f = ld.fns[name];
  assert.ok(f !== undefined, `找不到函数 ${name}`);
  return runOne(ld, name, () => f());
}

/** 取整数返回值（可失败函数取 ok 值） */
function intOf(v: Value): bigint {
  let x = v;
  if (x !== null && typeof x === "object" && "k" in x && x.k === "res") {
    assert.ok(x.ok, "应成功返回");
    x = x.v;
  }
  assert.ok(x !== null && typeof x === "object" && "k" in x && x.k === "int", `应为整数，得到 ${JSON.stringify(x, (_, y) => (typeof y === "bigint" ? `${y}n` : y))}`);
  return x.v;
}

function call(ld: Loaded, name: string): bigint {
  const f = ld.fns[name];
  assert.ok(f !== undefined, `找不到函数 ${name}`);
  // Q1 选 A：每 test 独立域与句柄表；call() 作为裸值辅助亦须为本次调用开启新域，避免复跑在已关闭的旧域上
  ld.rt.beginGcDomain();
  try {
    return intOf(f());
  } finally {
    ld.rt.closeGcDomain();
  }
}

// ---- JS 语义差异（计划 §2 第 4 条） ----------------------------------------------

test("整数用 BigInt：i64 边界精确，超界为 INTEGER_OVERFLOW（JS number 会丢精度）", () => {
  const ld = compile(`
fn big() -> i64 {
  val a: i64 = 9223372036854775806
  return a + 1
}
fn over() -> i64 {
  val a: i64 = 9223372036854775807
  return a + 1
}
`);
  assert.equal(call(ld, "big"), 9223372036854775807n);
  const r = run(ld, "over");
  assert.equal(r.kind, "fault");
  assert.match(r.detail, /INTEGER_OVERFLOW/);
});

test("整数位宽：字面量在类型边界定型；u8 下溢、除零为故障；向零取整", () => {
  const ld = compile(`
fn sub_u8() -> u8 {
  val a: u8 = 0
  return a - 1
}
fn div0() -> i64 {
  val z: i64 = 0
  return 7 / z
}
fn trunc() -> i64 {
  val a: i64 = -7
  return a / 2
}
`);
  assert.match(run(ld, "sub_u8").detail, /INTEGER_OVERFLOW/);
  assert.match(run(ld, "div0").detail, /DIVIDE_BY_ZERO/);
  assert.equal(call(ld, "trunc"), -3n);
});

test("TrivialCopy 结构体按值：改副本不影响原值（JS 对象是引用）", () => {
  const ld = compile(`
struct P { x: i64, y: i64 }
fn bump(mut p: P) {
  p.x += 10
}
fn f() -> i64 {
  var a: P = P { x: 1, y: 2 }
  var b: P = a
  bump(mut b)
  return a.x * 100 + b.x
}
`);
  assert.equal(call(ld, "f"), 111n);
});

test("mut 实参原地修改调用方存储，不复制、不写回", () => {
  const ld = compile(`
struct Counter { n: i64 }
impl Counter {
  fn inc(mut self) {
    self.n += 1
  }
  fn get(self) -> i64 {
    return self.n
  }
}
fn f() -> i64 {
  var c: Counter = Counter { n: 0 }
  c.inc()
  c.inc()
  return c.get()
}
`);
  assert.equal(call(ld, "f"), 2n);
});

test("求值从左到右：实参中的副作用按书写顺序发生", () => {
  const ld = compile(`
fn step(mut c: i64, k: i64) -> i64 {
  c = c * 10 + k
  return c
}
fn pair(a: i64, b: i64) -> i64 {
  return a * 1000 + b
}
fn f() -> i64 {
  var c: i64 = 0
  return pair(step(mut c, 1), step(mut c, 2))
}
`);
  assert.equal(call(ld, "f"), 1012n);
});

test("&& / || 短路：右侧不求值时其中的故障不发生", () => {
  const ld = compile(`
fn f() -> bool {
  val z: i64 = 0
  return false && (1 / z == 0)
}
fn g() -> bool {
  val z: i64 = 0
  return true || (1 / z == 0)
}
`);
  assert.equal(ld.fns.f?.(), false);
  assert.equal(ld.fns.g?.(), true);
});

test("错误值是带标签的返回值，不是 JS 异常：? 传播、catch 拦截、raise", () => {
  const ld = compile(`
error E { Bad(i64), Other }
fn may(x: i64) -> i64 ! E {
  if x < 0 {
    raise E.Bad(x)
  }
  return x * 2
}
fn prop(x: i64) -> i64 ! E {
  val y = may(x)?
  return y + 1
}
fn rescue() -> i64 {
  val y = may(-5) catch e { 42 }
  return y
}
`);
  assert.equal(call(ld, "rescue"), 42n);
  const ok = ld.fns.prop?.(ld.rt.tmp(ld.rt.lit("3"), "t"));
  assert.equal(intOf(ok ?? null), 7n);
  const bad = ld.fns.prop?.(ld.rt.tmp(ld.rt.lit("-1"), "t"));
  assert.ok(bad !== null && typeof bad === "object" && "k" in bad && bad.k === "res" && !bad.ok);
});

// ---- 控制流与模式 ----------------------------------------------------------------

test("while / for 区间 / 带标签 break 与 continue", () => {
  const ld = compile(`
fn f() -> i64 {
  var acc: i64 = 0
  :outer for i in 0..10 {
    for j in 0..10 {
      if j == 3 {
        continue :outer
      }
      if i == 4 {
        break :outer
      }
      acc += 1
    }
  }
  var k: i64 = 0
  while k < 5 {
    k += 1
  }
  return acc * 100 + k
}
`);
  assert.equal(call(ld, "f"), 1205n);
});

test("match 与 if is：变体载荷、字段模式、守卫、通配", () => {
  const ld = compile(`
enum Shape {
  Circle(i64)
  Rect { w: i64, h: i64 }
  Empty
}
fn area(s: Shape) -> i64 {
  return match s {
    Shape.Circle(r) if r > 10 -> 1000
    Shape.Circle(r) -> 3 * r * r
    Shape.Rect { w, h } -> w * h
    _ -> 0
  }
}
fn f() -> i64 {
  val a = area(Shape.Circle(2))
  val b = area(Shape.Rect { w: 3, h: 4 })
  val c = area(Shape.Empty)
  val d = area(Shape.Circle(11))
  var e: i64 = 0
  val s: Shape = Shape.Circle(5)
  if s is Shape.Circle(r) {
    e = r + 6
  }
  return a + b + c + d + e
}
`);
  // if is 的字段模式受已知缺陷 F3 影响（条件位置解析失败），字段模式只在 match 中测
  assert.equal(call(ld, "f"), 12n + 12n + 0n + 1000n + 11n);
});

test("T?：null、??、if is some、guard is、? 提前返回 null", () => {
  const ld = compile(`
fn find(k: i64) -> i64? {
  if k > 0 {
    return k * 10
  }
  return null
}
fn first(k: i64) -> i64? {
  val v = find(k)?
  return v + 1
}
fn f() -> i64 {
  val a = find(0) ?? 7
  var b: i64 = 0
  if find(2) is some(x) {
    b = x
  }
  guard find(3) is some(y) else { return -1 }
  val c = first(0) ?? 100
  return a + b + y + c
}
`);
  assert.equal(call(ld, "f"), 7n + 20n + 30n + 100n);
});

// ---- 契约与蓝图测试 --------------------------------------------------------------

test("requires 不成立为 CONTRACT_VIOLATION；requires … else 返回错误；ensures 检查 result 与 old", () => {
  const ld = compile(`
error QError { Empty }
struct Q { n: i64 }
impl Q {
  pub fn take(mut self) -> i64 ! QError
    requires self.n > 0 else QError.Empty
    ensures self.n == old(self.n) - 1
  {
    self.n -= 1
    return self.n
  }
  pub fn bad(mut self) -> i64
    ensures result > 100
  {
    return self.n
  }
}
fn pos(x: i64) -> i64
  requires x > 0
{
  return x
}
fn use_q() -> i64 {
  var q: Q = Q { n: 1 }
  val a = q.take() catch e { 50 }
  val b = q.take() catch e { 60 }
  return a * 100 + b
}
fn neg() -> i64 {
  return pos(-1)
}
fn post() -> i64 {
  var q: Q = Q { n: 1 }
  return q.bad()
}
`);
  assert.equal(call(ld, "use_q"), 60n);
  assert.match(run(ld, "neg").detail, /CONTRACT_VIOLATION/);
  assert.match(run(ld, "post").detail, /CONTRACT_VIOLATION/);
});

test("蓝图测试：assert 为假即失败（不是故障），通过者无泄漏", () => {
  const ld = compile(
    "```jenny_decl\nstruct Acc { n: i64 }\n```\n\n```jenny_test\ntest \"ok\" {\n  val a: Acc = Acc { n: 2 }\n  assert(a.n == 2)\n}\n\ntest \"bad\" {\n  assert(1 == 2)\n}\n```\n",
    "t.jni",
  );
  const out = ld.tests.map((t) => runOne(ld, t.name, t.fn));
  assert.deepEqual(out.map((o) => `${o.name}:${o.kind}`), ["ok:pass", "bad:fail"]);
});

// ---- R2 已能检出的内存违例 ------------------------------------------------------

test("own 之后再用：READ_MOVED（检查器拒绝的写法，参考执行独立检出）", () => {
  const ld = compile(`
struct Node { v: i64 }
fn take(own n: heap Node) {}
fn f() -> i64 {
  val p: heap Node = new heap Node { v: 1 }
  take(own p)
  return p.v
}
`);
  const r = run(ld, "f");
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /READ_MOVED/);
});

test("heap 值作用域结束析构：无泄漏；own 移交给被调方由被调方析构", () => {
  const ld = compile(`
struct Node { v: i64 }
fn take(own n: heap Node) -> i64 {
  return n.v
}
fn f() -> i64 {
  val a: heap Node = new heap Node { v: 1 }
  val b: heap Node = new heap Node { v: 2 }
  return take(own b) + a.v
}
`);
  const r = run(ld, "f");
  assert.equal(r.kind, "pass", r.detail);
});

test("Vec 切片视图跨 push 访问：STALE_REF（最坏情况：每次 push 都重新分配）", () => {
  const ld = compile(`
fn f() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  v.push(2)
  return s[0]
}
fn g() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val s: []i64 = v.as_slice()
  return s[1]
}
`);
  const r = run(ld, "f");
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /STALE_REF/);
  assert.equal(run(ld, "g").kind, "pass");
});

test("容器析构后读切片长度：STALE_REF（2026-10-29 独立复验 B1；空与非空切片）", () => {
  const ld = compile(`
fn bad() -> i64 {
  var v: Vec<i64> = Vec.new()
  val s: []i64 = v.as_slice()
  drop v
  return s.len()
}
fn bad2() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  drop v
  return s.len()
}
fn ok() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  val n: i64 = s.len()
  drop v
  return n
}
`);
  for (const name of ["bad", "bad2"]) {
    const r = run(ld, name);
    assert.equal(r.kind, "violation", `${name}: ${r.detail}`);
    assert.match(r.detail, /STALE_REF/);
  }
  assert.equal(run(ld, "ok").kind, "pass");
});

test("for 遍历中 push 同一容器：下一次取元素报失效（E0202 防止的后果）", () => {
  const ld = compile(`
fn f() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  var n: i64 = 0
  for x in v {
    v.push(x)
    n += 1
  }
  return n
}
`);
  const r = run(ld, "f");
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /STALE_REF/);
});

test("String：赋值共享缓冲（计数加一），视图在全部持有释放前有效", () => {
  const ld = compile(`
fn f() -> i64 {
  val a: String = String.from_str("hello")
  val b: String = a
  val s: str = a.as_str()
  return s.len() + b.len()
}
`);
  assert.equal(run(ld, "f").kind, "pass");
  assert.equal(call(ld, "f"), 10n);
});

test("下标越界为故障且先于访问；定长数组下标写入", () => {
  const ld = compile(`
fn f() -> i64 {
  var a: [3]i64 = [3]i64 { 1, 2, 3 }
  a[1] = 20
  return a[0] + a[1] + a[2]
}
fn g() -> i64 {
  val a: [3]i64 = [3]i64 { fill: 0 }
  val i: i64 = 3
  return a[i]
}
`);
  assert.equal(call(ld, "f"), 24n);
  assert.match(run(ld, "g").detail, /INDEX_OUT_OF_BOUNDS/);
});

test("Result 只接受 ok(p) / err(p) 模式；裸变体模式作用于 Result 为 ill-typed（next/00 §5.1）", () => {
  const ld = compile(`
error E { Bad, Other }
fn may(x: i64) -> i64 ! E {
  if x < 0 {
    raise E.Bad
  }
  return x
}
fn good() -> bool {
  val r = may(-1)
  return r is err(E.Bad)
}
fn bare() -> bool {
  val r = may(-1)
  return r is E.Bad
}
`);
  assert.equal(ld.fns.good?.(), true);
  assert.equal(run(ld, "bare").kind, "illtyped");
});

// ---- 错误合成方法与构造次序（core/04 §2.3–2.4、core/02 §3.2；S1.1 jrt） --------------

/** 取字符串返回值（String / str / Result 包裹均可） */
function strOf(v: Value): string {
  let x = v;
  if (x !== null && typeof x === "object" && "k" in x && x.k === "res") {
    assert.ok(x.ok);
    x = x.v;
  }
  if (x !== null && typeof x === "object" && "k" in x) {
    if (x.k === "str") return x.sb.text;
    if (x.k === "view" && x.sb !== null) return x.sb.text.slice(x.lo, x.hi);
  }
  assert.fail(`应为字符串，得到 ${describe0(x)}`);
}
function describe0(v: Value): string {
  return v !== null && typeof v === "object" && "k" in v ? v.k : String(v);
}
function callStr(ld: Loaded, name: string): string {
  const f = ld.fns[name];
  assert.ok(f !== undefined, `找不到函数 ${name}`);
  return strOf(f());
}

test("书写初始化式按书写顺序求值（core/02 §1 第 3 条）；省略字段默认值在其后按声明序（S1-5 裁定前口径 a）", () => {
  const ld = compile(`
fn boomDiv() -> i64 { return 1 / 0 }
fn boomReq(v: i64) -> i64 requires v > 0 { return v }
struct S { a: i64, b: i64 }
fn which() -> i64 {
  return S { b: boomReq(0), a: boomDiv() }.a
}
`);
  // 书写序 b→a：b 的 CONTRACT_VIOLATION 先撞；若按声明序则为 DIVIDE_BY_ZERO（乱序书写回归，验收 B2）
  const r = run(ld, "which");
  assert.equal(r.kind, "fault", r.detail);
  assert.match(r.detail, /CONTRACT_VIOLATION/);
});

test("默认值在书写式之后按声明序求值（口径 a）：后位默认失败时先位默认已求出，? 回卷恰好析构一次", () => {
  const ld = compile(`
fn mkStr() -> String { return String.from_str("x") }
error MkError { Refused }
fn maybe() -> i64 ! MkError { raise MkError.Refused }
fn failMaybe() -> String ! MkError { raise MkError.Refused }
struct Cfg { a: String = mkStr(), b: String, c: String = mkStr() }
fn build() -> String ! MkError {
  val c: Cfg = Cfg { b: failMaybe()? }
  return ""
}
`);
  // 口径 a：书写式 b 先失败 → a/c 的默认均未求值 → 无临时量可析构（区别于声明位口径：a 已求出须析构）
  const before = ld.rt.events.length;
  const r = run(ld, "build");
  assert.equal(r.kind, "fail", r.detail);
  assert.deepEqual(ld.rt.events.slice(before).map((e) => `${e.what}:${e.type}`), []);
  assert.deepEqual(ld.rt.leaks(), []);
});

test("error 合成方法：message() impl 覆写优先，declared_message() 沿用文案/兜底", () => {
  const ld = compile(`
error IoError {
  TimedOut = "连接超时"
  BadCode(i64)
}
impl IoError {
  pub fn message(self) -> String {
    return match self {
      IoError.TimedOut -> "io: timed out!"
      IoError.BadCode(c) -> self.declared_message()
    }
  }
}
fn m1() -> String { return IoError.TimedOut.message() }
fn m2() -> String { return IoError.BadCode(7).declared_message() }
fn m3() -> String { return IoError.BadCode(7).message() }
fn m4() -> String { return IoError.TimedOut.declared_message() }
`);
  assert.equal(callStr(ld, "m1"), "io: timed out!"); // impl 覆写优先于声明文案
  assert.equal(callStr(ld, "m2"), "IoError.BadCode"); // 未声明文案 → 类型限定变体名兜底
  assert.equal(callStr(ld, "m3"), "IoError.BadCode"); // impl 内沿用 declared_message
  assert.equal(callStr(ld, "m4"), "连接超时"); // declared_message 绕过 impl 覆写
});

test("format() 沿 parent 链逐层 message() 以 ': ' 连接；into_parent 拆链", () => {
  const ld = compile(`
error IoError {
  TimedOut = "连接超时"
  BadCode(i64)
}
error OrderError {
  Rejected { reason: i32, parent: AnyError } = "下单失败"
  Unknown
}
impl IoError {
  pub fn message(self) -> String {
    return match self {
      IoError.TimedOut -> "io: timed out!"
      IoError.BadCode(c) -> self.declared_message()
    }
  }
}
fn f1() -> String {
  val inner: IoError = IoError.TimedOut
  return OrderError.Rejected { reason: 1, parent: own inner }.format()
}
fn f2() -> String {
  val i1: IoError = IoError.BadCode(9)
  val i2: OrderError = OrderError.Rejected { reason: 2, parent: own i1 }
  return OrderError.Rejected { reason: 3, parent: own i2 }.format()
}
fn fm() -> String { return OrderError.Unknown.format() }
fn ip() -> String {
  val i1: IoError = IoError.TimedOut
  val outer: OrderError = OrderError.Rejected { reason: 5, parent: own i1 }
  return outer.into_parent().message()
}
fn any() -> String {
  val e: IoError = IoError.TimedOut
  return e.to_any_error().format()
}
`);
  assert.equal(callStr(ld, "f1"), "下单失败: io: timed out!"); // 内层经 impl 覆写的 message()
  assert.equal(callStr(ld, "f2"), "下单失败: 下单失败: IoError.BadCode");
  assert.equal(callStr(ld, "fm"), "OrderError.Unknown");
  assert.equal(callStr(ld, "ip"), "io: timed out!");
  assert.equal(callStr(ld, "any"), "io: timed out!"); // AnyError 经描述符分派（同值转登名）
});

test("format() 合成链走覆写后 message()；variant_name / error_code 合成方法（S1-7：impl 手写 format 编译期 E0218，见 E0218-N2）", () => {
  const ld = compile(`
error E { A = "a", B }
impl E {
  pub fn message(self) -> String { return "m!" }
}
fn f() -> String { return E.A.format() }
fn vn() -> String { return E.B.variant_name().to_string() }
fn ec() -> i64 { return E.A.error_code() }
`);
  assert.equal(callStr(ld, "f"), "m!"); // format 固定走合成实现：逐层 message()
  assert.equal(callStr(ld, "vn"), "B");
  assert.equal(typeof call(ld, "ec"), "bigint"); // 确定性 64 位复合码
});

// ---- S1.3 jrt 侧：trait 动态分发 / dyn 擦除载体 / heap fn 环境盒 / 泛型字典 ----------

test("栈 dyn Trait 借用胖指针：实参零堆分配擦除，按具体类型动态分发", () => {
  const ld = compile(`
trait Show { fn show(self) -> i64 }
struct Circle { r: i64 }
struct Sq { s: i64 }
impl Show for Circle { fn show(self) -> i64 { return self.r } }
impl Show for Sq { fn show(self) -> i64 { return self.s * 10 } }
fn render(v: dyn Show) -> i64 { return v.show() }
fn a() -> i64 {
  val c: Circle = Circle { r: 7 }
  return render(c)
}
fn b() -> i64 {
  val q: Sq = Sq { s: 3 }
  return render(q)
}
fn c2() -> i64 {
  val g: Circle = Circle { r: 5 }
  val d: dyn Show = g
  return d.show()
}
`);
  assert.equal(call(ld, "a"), 7n);
  assert.equal(call(ld, "b"), 30n); // 同一形参位分发到不同 impl
  assert.equal(call(ld, "c2"), 5n); // 标注绑定为借用位：show 借 g，不复制不拥有
});

test("heap dyn：堆壳 + 具体类型分发；own self 虚调用消费 pointee 并释壳；mut self 经堆块原地写", () => {
  const ld = compile(`
trait Fin { fn finish(own self) -> i64 }
trait Bump { fn bump(mut self) -> void }
struct W { n: i64 }
impl Fin for W { fn finish(own self) -> i64 { return self.n * 2 } }
impl Bump for W { fn bump(mut self) -> void { self.n = self.n + 1 } }
fn a() -> i64 {
  val d: heap dyn Fin = new heap W { n: 21 }
  return d.finish()
}
fn b() -> i64 {
  var d: heap dyn Bump = new heap W { n: 5 }
  d.bump()
  if d is W(w) {
    return w.n
  }
  return -1
}
fn c() -> i64 {
  val w: heap W = new heap W { n: 9 }
  val d: heap dyn Fin = w
  return d.finish()
}
`);
  assert.equal(call(ld, "a"), 42n); // 消费型：pointee 移入方法，壳释放恰好一次（无泄漏无双重析构）
  assert.equal(call(ld, "c"), 18n); // 变量持有值擦除为 heap dyn
});

test("dyn / heap dyn 向下转型：is 模式借用绑定 + own 消费绑定复用堆壳；try_as<T> ok/err 通道", () => {
  const ld = compile(`
trait Show { fn show(self) -> i64 }
struct Circle { r: i64 }
struct Sq { s: i64 }
impl Show for Circle { fn show(self) -> i64 { return self.r } }
impl Show for Sq { fn show(self) -> i64 { return self.s } }
fn area(v: heap dyn Show) -> i64 {
  if v is Circle(c) {
    return c.r * 10
  }
  return 0
}
fn ownDown(v: heap dyn Show) -> i64 {
  if v is Sq(own q) {
    return q.s
  }
  return -1
}
fn a() -> i64 {
  val c: heap Circle = new heap Circle { r: 4 }
  return area(c)
}
fn miss() -> i64 {
  val s: heap Sq = new heap Sq { s: 3 }
  return area(s)
}
fn ownc() -> i64 {
  val s: heap Sq = new heap Sq { s: 8 }
  return ownDown(s)
}
fn ta_ok() -> i64 {
  val d: heap dyn Show = new heap Circle { r: 6 }
  val b: Circle = d.try_as<Circle>()?
  return b.r
}
fn ta_miss() -> i64 {
  val d: heap dyn Show = new heap Sq { s: 1 }
  val b: Circle = d.try_as<Circle>() catch { return -9 }
  return b.r
}
fn sdown() -> i64 {
  val c: Circle = Circle { r: 12 }
  val d: dyn Show = c
  if d is Circle(x) {
    return x.r
  }
  return 0
}
`);
  assert.equal(call(ld, "a"), 40n);
  assert.equal(call(ld, "miss"), 0n); // Sq 不命中 Circle 分支
  assert.equal(call(ld, "ownc"), 8n); // own 绑定：b: heap Sq 复用原堆壳
  assert.equal(call(ld, "ta_ok"), 6n);
  assert.equal(call(ld, "ta_miss"), -9n); // try_as 失败走错误通道
  assert.equal(call(ld, "sdown"), 12n); // 栈 dyn 借用窄化
});

test("trait 默认方法：impl 未覆写时 dyn 分发回退默认体；覆写后走 impl", () => {
  const ld = compile(`
trait Named {
  fn name(self) -> i64 { return 90 }
  fn tag(self) -> i64
}
struct A { x: i64 }
struct B { y: i64 }
impl Named for A { fn tag(self) -> i64 { return self.x } }
impl Named for B {
  fn name(self) -> i64 { return self.y * 100 }
  fn tag(self) -> i64 { return self.y }
}
fn a() -> i64 {
  val v: A = A { x: 5 }
  val d: dyn Named = v
  return d.name() + d.tag()
}
fn b() -> i64 {
  val v: B = B { y: 2 }
  val d: dyn Named = v
  return d.name() + d.tag()
}
`);
  assert.equal(call(ld, "a"), 95n); // 默认 90 + impl 5
  assert.equal(call(ld, "b"), 202n); // 覆写 200 + impl 2
});

test("new heap fn[own/copy/借用] 环境盒：own 移入、copy 复制、调用经堆块、drop 级联析构环境", () => {
  const ld = compile(`
fn mk() -> heap fn(i64) -> i64 {
  val k: i64 = 100
  return new heap fn[copy k](a: i64) -> i64 => a + k
}
fn ownCap() -> i64 {
  val s: String = String.from_str("payload")
  val f: heap fn() -> i64 = new heap fn[own s]() -> i64 => s.len()
  return f()
}
fn zero() -> i64 {
  val f: heap fn() -> i64 = new heap fn[]() -> i64 => 7
  return f()
}
fn apply(f: heap fn(i64) -> i64, x: i64) -> i64 { return f(x) }
fn pass() -> i64 {
  val g: heap fn(i64) -> i64 = new heap fn[](a: i64) -> i64 => a * 3
  return apply(g, 5)
}
`);
  const out = run(ld, "mk");
  assert.equal(out.kind, "pass"); // heap fn 作为返回值交出（own 移交）
  assert.equal(call(ld, "ownCap"), 7n); // own s 移入环境盒，体内可读；作用域出口级联析构无泄漏
  assert.equal(call(ld, "zero"), 7n);
  assert.equal(call(ld, "pass"), 15n); // heap fn 实参移交 + 经堆块调用
});

test("泛型实例化字典：T 裸形参位由实参推导类型名；调用点注入 __td 隐藏实参", () => {
  const ld = compile(`
fn id<T: TrivialCopy>(x: T) -> T { return x }
fn first<T: TrivialCopy>(a: T, b: T) -> T { return a }
struct Boxed<T> { v: T }
fn a() -> i64 { return id(42) }
fn b() -> i64 { return first(10, 20) }
fn c() -> i64 {
  val x: Boxed<i64> = Boxed { v: 41 }
  return x.v
}
`);
  assert.equal(call(ld, "a"), 42n);
  assert.equal(call(ld, "b"), 10n);
  assert.equal(call(ld, "c"), 41n); // 泛型结构体实例化
});

test("泛型字典注入的实参只求值一次：own 实参的 take 不随 dictOf 二次执行（验收 M1）", () => {
  const ld = compile(`
fn id<T>(own x: T) -> T { return x }
fn keep<T>(x: T) -> i64 { return 7 }
fn a() -> i64 {
  val s: String = "abc"
  val t: String = id(own s)
  return keep(t)
}
fn b() -> i64 {
  val h: heap String = new heap "xyz"
  val h2: heap String = id(own h)
  return 1
}
`);
  assert.equal(call(ld, "a"), 7n); // take(s) 恰好一次：重复 take 会报 READ_MOVED
  assert.equal(call(ld, "b"), 1n); // 堆壳 take 恰一次：重复会 DOUBLE_DROP
});

test("泛型见证字典 JnWitnessDict (01/🟠-3 & B1)：受约束调用经 __td 分派，未绑定方法在运行期亦由 TypeConfusion 兜底拦截", () => {
  const ld = compile(`
trait Measurable {
  fn measure(self) -> i64
}
struct Item {
  v: i64,
}
impl Measurable for Item {
  fn measure(self) -> i64 { return self.v * 2 }
}
fn run_bound<T: Measurable>(x: T) -> i64 {
  return x.measure()
}
fn run_unbound<T>(x: T) -> i64 {
  return x.measure()
}
fn ok_call() -> i64 {
  val it: Item = Item { v: 21 }
  return run_bound(it)
}
fn bad_call() -> i64 {
  val it: Item = Item { v: 21 }
  return run_unbound(it)
}
`);
  assert.equal(call(ld, "ok_call"), 42n);
  const badRes = run(ld, "bad_call");
  assert.equal(badRes.kind, "illtyped");
});

test("S1.6 B2：绕过检查器时 jrt 独立拦截标量定型与实参个数（core/01 §1.4）", () => {
  const ld = compile(`
fn f(n: i64) -> i64 { return n }
fn ret_bool() -> i64 { return true }
fn bind_bool() -> i64 {
  val a: i64 = true
  return a
}
fn extra() -> i64 { return f(1, 2) }
fn few() -> i64 { return f() }
`);
  for (const name of ["ret_bool", "bind_bool", "extra", "few"]) {
    assert.equal(run(ld, name).kind, "illtyped", name);
  }
});

test("S1.6 M2：泛型体内间接接收者同样受 bound 约束（字段、下标、返回值、闭包捕获、impl 头部）", () => {
  const ld = compile(`
trait Tw { fn get(self) -> i64 }
struct A { v: i64 }
impl Tw for A { fn get(self) -> i64 { return self.v } }
impl A { fn secret(self) -> i64 { return self.v } }
struct W<T> { inner: T }
impl<T: Tw> W<T> {
  fn bad(self) -> i64 { return self.inner.secret() }
  fn good(self) -> i64 { return self.inner.get() }
}
fn id<T>(x: T) -> T { return x }
fn via_field<T: Tw>(w: W<T>) -> i64 { return w.inner.secret() }
fn via_index<T: Tw>(xs: [1]T) -> i64 { return xs[0].secret() }
fn via_ret<T: Tw>(x: T) -> i64 { return id(x).secret() }
fn via_cap<T: Tw>(x: T) -> i64 {
  val f: fn() -> i64 = fn[x]() -> i64 { return x.secret() }
  return f()
}
fn t_field() -> i64 {
  val w: W<A> = W<A> { inner: A { v: 1 } }
  return via_field(w)
}
fn t_index() -> i64 {
  val xs: [1]A = [A { v: 1 }]
  return via_index(xs)
}
fn t_ret() -> i64 { return via_ret(A { v: 1 }) }
fn t_cap() -> i64 { return via_cap(A { v: 1 }) }
fn t_impl() -> i64 {
  val w: W<A> = W<A> { inner: A { v: 1 } }
  return w.bad()
}
fn t_ok() -> i64 {
  val w: W<A> = W<A> { inner: A { v: 1 } }
  return w.good()
}
`);
  for (const name of ["t_field", "t_index", "t_ret", "t_cap", "t_impl"]) {
    assert.equal(run(ld, name).kind, "illtyped", name);
  }
  assert.equal(run(ld, "t_ok").kind, "pass");
});

// ---- S2.1：new stack 帧栈动态分配（next/07 §2–§4） --------------------------------

test("new stack：运行期长度分配 mut []i64，逐元素填充，下标写后求和；帧出口恢复无泄漏", () => {
  const ld = compile(`
fn total(n: i64) -> i64 {
  val s: mut []i64 = new stack [n]i64 { fill: 0 }
  var i: i64 = 0
  while (i < n) {
    s[i] = i
    i += 1
  }
  var acc: i64 = 0
  for x in s {
    acc += x
  }
  return acc
}
fn go() -> i64 { return total(5) }
`);
  assert.equal(call(ld, "go"), 10n);
  assert.equal(run(ld, "go").kind, "pass");
});

test("new stack：负长度与超上限为 BAD_LENGTH 故障（G-37 统一故障）", () => {
  const ld = compile(`
fn neg() -> i64 {
  val n: i64 = -1
  val s: []i64 = new stack [n]i64 { fill: 0 }
  return s.len()
}
fn huge() -> i64 {
  val n: i64 = 5000000
  val s: []i64 = new stack [n]i64 { fill: 0 }
  return s.len()
}
`);
  assert.match(run(ld, "neg").detail, /BAD_LENGTH/);
  assert.match(run(ld, "huge").detail, /BAD_LENGTH/);
});

test("new stack：迭代级分配死于迭代回边——嵌套帧内视图访问报 STALE_REF", () => {
  const ld = compile(`
fn sink(s: []i64) -> i64 {
  // 视图来自调用方帧：调用方帧栈恢复后，这里访问报失效
  return s[0]
}
fn leak_iter() -> i64 {
  var last: i64 = 0
  var i: i64 = 0
  while (i < 2) {
    val s: []i64 = new stack [2]i64 { fill: i }
    last = s[0] + s[1]
    i += 1
  }
  return last
}
`);
  // 每轮新分配覆盖 fill=i：末轮 i=1 → 1+1=2；迭代回边恢复无泄漏
  assert.equal(call(ld, "leak_iter"), 2n);
  assert.equal(run(ld, "leak_iter").kind, "pass");
});

test("new stack：函数内分配在 return 时恢复——跨调用的同名视图互不串扰", () => {
  const ld = compile(`
fn make(k: i64) -> i64 {
  val s: []i64 = new stack [k + 1]i64 { fill: k }
  return s[0] + s[k]
}
fn go() -> i64 {
  return make(3) + make(5)
}
`);
  assert.equal(call(ld, "go"), 16n);
  assert.equal(run(ld, "go").kind, "pass");
});

// ---- J1：[N]T 整体取切片 `a.as_slice()` 的运行侧建模（总计划 §8.8；2026-11-06 P-25 取消隐式降级，改为显式） ----

test("J1：局部数组 as_slice 返回——视图指向宿主存储，帧出边后访问报 UAF", () => {
  const ld = compile(`
fn bad() -> []u8 {
  var a: [3]u8 = [3]u8 { fill: 7 }
  return a.as_slice()
}
fn caller() -> i64 {
  var s = bad()
  return s[0]
}
`);
  const o = run(ld, "caller");
  assert.equal(o.kind, "violation", o.detail);
  assert.match(o.detail ?? "", /UAF/);
});

test("J1：as_slice 经被调形参中转后宿主失效仍报 UAF", () => {
  const ld = compile(`
fn m(p: []u8) -> []u8 { return p }
fn bad() -> []u8 {
  var a: [3]u8 = [3]u8 { fill: 7 }
  return m(a.as_slice())
}
fn caller() -> i64 {
  var s = bad()
  return s[0]
}
`);
  const o = run(ld, "caller");
  assert.equal(o.kind, "violation", o.detail);
  assert.match(o.detail ?? "", /UAF/);
});

test("J1：宿主存活期间 as_slice 视图正常——mut 形参数组、绑定与字段", () => {
  const ld = compile(`
struct Bx { f: []u8 }
fn id(mut a: [3]u8) -> []u8 { return a.as_slice() }
fn keep() -> u8 {
  var a: [3]u8 = [3]u8 { fill: 5 }
  var s: []u8 = a.as_slice()
  return s[0] + a[2]
}
fn viaParam() -> u8 {
  var a: [3]u8 = [3]u8 { fill: 9 }
  var s = id(mut a)
  return s[1]
}
fn viaField() -> u8 {
  var a: [3]u8 = [3]u8 { fill: 4 }
  var b = Bx { f: a.as_slice() }
  return b.f[2]
}
`);
  assert.equal(call(ld, "keep"), 10n);
  assert.equal(call(ld, "viaParam"), 9n);
  assert.equal(call(ld, "viaField"), 4n);
});

test("J1/J2 反例不松动：宿主被覆写后 as_slice 视图访问仍报 STALE_REF", () => {
  const ld = compile(`
fn bad() -> u8 {
  var a: [3]u8 = [3]u8 { fill: 7 }
  var s: []u8 = a.as_slice()
  a = [3]u8 { fill: 0 }
  return s[0]
}
`);
  const o = run(ld, "bad");
  assert.equal(o.kind, "violation", o.detail);
  assert.match(o.detail ?? "", /STALE_REF/);
});

// ---- J2：右值切片实参稳定化（总计划 §8.8） -----------------------------------------

test("J2：右值切片实参物化入形参槽——被调内重复读取与覆写不误报 STALE_REF", () => {
  const ld = compile(`
fn f(p: []u8) -> u8 {
  var h = p
  h = p
  return h[0]
}
fn caller() -> u8 {
  var b: [4]u8 = [4]u8 { fill: 3 }
  return f(b[0..3])
}
`);
  assert.equal(call(ld, "caller"), 3n);
  assert.equal(run(ld, "caller").kind, "pass");
});

// ---- R15 S2 观察项 STR-concat：二元运算的右值操作数入语句临时槽 ----------------------

test("STR-concat：`a + String.from_str(..)` 的临时 String 操作数在语句结束析构，不泄漏", () => {
  const ld = compile(`
fn f() -> i64 {
  val a: String = String.from_str("ab")
  val b: String = a + String.from_str("cde")
  return b.len()
}
`);
  assert.equal(call(ld, "f"), 5n);
  assert.equal(run(ld, "f").kind, "pass");
});

test("R15 D35：检查器漏放的类型错写——String 进 i64 参数 / 字段 / 返回，jrt 判 illtyped（bool 同；S5b 留出 O3、O4）", () => {
  const ld = compile(`
struct M { k0: i64 }
impl M {
  @operator("[]=")
  fn set(mut self, k: i64, v: i64) { self.k0 = v }
}
fn o3() -> i64 { var m = M { k0: 0 }; val s: String = String.from_str("a"); m[0] = s; return m.k0 }
fn o3n() -> i64 { var m = M { k0: 0 }; val s: String = String.from_str("a"); m[0] = s; return 0 }
fn o4() -> i64 { var m = M { k0: 0 }; val b: bool = true; m[0] = b; return m.k0 }
fn o5() -> i64 { var m = M { k0: 0 }; val s: String = String.from_str("a"); m.k0 = s; return 0 }
fn o6() -> i64 { var m = M { k0: 0 }; val b: bool = true; m.k0 = b; return 0 }
fn g(s: String) -> i64 { return s }
fn o7() -> i64 { val s: String = String.from_str("a"); return g(s) }
fn ok1() -> i64 { var m = M { k0: 0 }; m.k0 = 5; m[0] = 7; return m.k0 }
`);
  for (const name of ["o3", "o3n", "o4", "o5", "o6", "o7"]) assert.equal(run(ld, name).kind, "illtyped", name);
  assert.equal(run(ld, "ok1").kind, "pass");
  assert.equal(call(ld, "ok1"), 7n);
});

// ---------------------------------------------------------------------------
// 台账 D59（S2.1c T2）：`jenny run` 先跑 check、任何不是 pass 的结果都非零退出；`--unchecked` 是绕过检查器的内部入口
// ---------------------------------------------------------------------------

function jennyRunCli(src: string, args: readonly string[]): { code: number; out: string; json: { check?: "passed" | "failed" | "skipped"; checkCodes?: string[]; unsupported: string[]; outcomes: { kind: string }[] } | null } {
  const dir = mkdtempSync(join(tmpdir(), "jenny-run-"));
  const file = join(dir, "t.jn");
  writeFileSync(file, src);
  try {
    const r = runJennyInProcess(["run", file, ...args], { cwd: compilerDir });
    let json = null;
    if (args.includes("--json")) json = JSON.parse(r.stdout) as NonNullable<ReturnType<typeof jennyRunCli>["json"]>;
    return { code: r.status, out: `${r.stdout}${r.stderr}`, json };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const D59_UNDECLARED = "fn test2() -> i64 { return j }\n";
const D59_ILLTYPED = "fn main() -> i64 {\n  val x: i64 = true\n  return 0\n}\n";

test("D59：check 有错误时 run 拒绝执行并非零退出（未声明名字、类型不符；--fn 与跑测试两种入口）", () => {
  for (const [src, args, code] of [
    [D59_UNDECLARED, ["--fn", "test2"], "E0347"],
    [D59_UNDECLARED, [], "E0347"],
    [D59_ILLTYPED, ["--fn", "main"], "E0345"],
  ] as const) {
    const r = jennyRunCli(src, args);
    assert.equal(r.code, 1, `应非零退出：${r.out}`);
    assert.match(r.out, /check 未通过/);
    assert.doesNotMatch(r.out, /✓|✗/, "不应执行任何一项");
    const j = jennyRunCli(src, [...args, "--json"]).json!;
    assert.equal(j.check, "failed");
    assert.ok(j.checkCodes!.some((c) => c.startsWith(code)), `应带 ${code}：${j.checkCodes}`);
    assert.deepEqual(j.outcomes, []);
  }
});

test("D59：检查通过但运行出 fault、timeout 时非零退出；全部 pass 时退出 0", () => {
  const fault = jennyRunCli("fn div(a: i64, b: i64) -> i64 { return a / b }\nfn main() -> i64 { return div(1, 0) }\n", ["--fn", "main", "--json"]);
  assert.deepEqual(fault.json!.outcomes.map((o) => o.kind), ["fault"]);
  assert.equal(fault.code, 1);
  const timeout = jennyRunCli("fn main() -> i64 {\n  var i: i64 = 0\n  while true { i = i + 1 }\n  return i\n}\n", ["--fn", "main", "--json"]);
  assert.deepEqual(timeout.json!.outcomes.map((o) => o.kind), ["timeout"]);
  assert.equal(timeout.code, 1);
  const ok = jennyRunCli("fn main() -> i64 { return 7 }\n", ["--fn", "main", "--json"]);
  assert.deepEqual(ok.json!.outcomes.map((o) => o.kind), ["pass"]);
  assert.equal(ok.json!.check, "passed");
  assert.equal(ok.code, 0);
});

test("D59：--unchecked 绕过检查器把程序送进 jrt；unrunnable、illtyped 与不可执行的声明都非零退出", () => {
  const unrun = jennyRunCli(D59_UNDECLARED, ["--fn", "test2", "--unchecked", "--json"]);
  assert.equal(unrun.json!.check, "skipped");
  assert.deepEqual(unrun.json!.outcomes.map((o) => o.kind), ["unrunnable"]);
  assert.equal(unrun.code, 1);
  const ill = jennyRunCli(D59_ILLTYPED, ["--fn", "main", "--unchecked", "--json"]);
  assert.deepEqual(ill.json!.outcomes.map((o) => o.kind), ["illtyped"]);
  assert.equal(ill.code, 1);
  // 没有测试可跑、只有一个生成不了的声明：此前汇总“0 项”并退出 0
  const decl = jennyRunCli(D59_UNDECLARED, ["--unchecked", "--json"]);
  assert.deepEqual(decl.json!.outcomes, []);
  assert.equal(decl.json!.unsupported.length, 1);
  assert.equal(decl.code, 1);
});

// ---- D103：外部函数桩的结果不是抽象机里真实存在的值，依赖它的 READ_UNINIT 不判违例 ----------------

const D103_STUB = (tailRead: string): string => `
import c "libm.so" as m
fn t() -> f64 {
  var y: f64 = 0.0
  y = m.sqrt(4.0)
  val b: f64 = own y
  ${tailRead}
  return y
}
fn u() -> f64 {
  var y: f64 = 0.0
  y = 4.0 * 0.5
  val b: f64 = own y
  ${tailRead}
  return y
}
`;

test("D103：桩结果读出的 READ_UNINIT 标 viaExtern，差分口径不算违例、单元归入未验证；同形的非桩程序照常干净", () => {
  const ld = compile(D103_STUB("val k: f64 = b"));
  const stub = run(ld, "t");
  assert.equal(stub.kind, "violation");
  assert.match(stub.detail, /READ_UNINIT/);
  assert.equal(stub.viaExtern, true);
  assert.equal(isBad(stub), false);
  assert.equal(unitOutcome([stub]), "unverified");
  // 同一函数别的输入组恰好通过，单元仍是未验证，不算干净
  assert.equal(unitOutcome([stub, { name: "t", kind: "pass", detail: "" }]), "unverified");
  // 对照：把桩换成普通算术，同一结构的程序运行通过，viaExtern 不出现
  const plain = run(ld, "u");
  assert.equal(plain.kind, "pass");
  assert.equal(plain.viaExtern, undefined);
  assert.equal(unitOutcome([plain]), "clean");
});

test("D103：不笼统放宽 READ_UNINIT——没调过桩的 READ_UNINIT、调过桩之后的其他违例种类都照常判违例", () => {
  const ld = compile(D103_STUB("val k: f64 = b"));
  const rt = ld.rt;
  // 没调过桩的真 READ_UNINIT：直接用 jrt 造一个未初始化槽再读
  const bare = runOne(ld, "bare", () => {
    const x = rt.decl("x", undefined, true, "t.jn:1");
    return rt.read(x, "t.jn:2");
  });
  assert.equal(bare.kind, "violation");
  assert.match(bare.detail, /READ_UNINIT/);
  assert.equal(bare.viaExtern, undefined);
  assert.equal(isBad(bare), true);
  assert.equal(unitOutcome([bare]), "bad");
  // 同一次运行里调过桩，但违例是别的种类（READ_MOVED）：仍判违例
  const other = runOne(ld, "other", () => {
    rt.extern("m.sqrt", [], "t.jn:3");
    const x = rt.decl("x", { k: "int", v: 1n, t: "i64" } as unknown as Value, true, "t.jn:4");
    rt.move(x, "t.jn:5");
    return rt.read(x, "t.jn:6");
  });
  assert.equal(other.kind, "violation");
  assert.match(other.detail, /READ_MOVED/);
  assert.equal(other.viaExtern, undefined);
  assert.equal(isBad(other), true);
  // 桩的调用计数只在调过桩的那次运行之后为真：上一次运行调桩不影响下一次
  const later = runOne(ld, "later", () => {
    const x = rt.decl("x", undefined, true, "t.jn:7");
    return rt.read(x, "t.jn:8");
  });
  assert.equal(later.viaExtern, undefined);
  assert.equal(isBad(later), true);
});


// ---- S2.2-3 Batch 1：句柄通道（设计卡 §2.6、§7.2 guard 出口 × 持有形态） ------------------

/** 句柄测试共用的声明：对象 S、装 guard 的结构体 / 枚举、总是失败的函数、取写借用并改值的函数 */
const H_PRELUDE = `struct S { v: i64 }
struct Hold { slot: borrow S, n: i64 }
enum Eg { A(borrow S), B }
fn failing() -> i64 ! HandleError { raise HandleError.Invalid }
fn after(o: handle(own) S) -> i64 ! HandleError {
  var k: borrow(mut) S = o.get_mut()?
  k.v = k.v + 1
  return k.v
}
`;

const H_HOLDERS: readonly { id: string; hold: string; ty: string; kill: string | null }[] = [
  { id: "local", hold: "val h: borrow S = o.get()?", ty: "borrow S", kill: "drop h" },
  { id: "temp", hold: "val n0: i64 = o.get()?.v", ty: "i64", kill: null },
  { id: "field", hold: "val h: Hold = Hold { slot: o.get()?, n: 1 }", ty: "Hold", kill: "drop h" },
  { id: "enum", hold: "val h: Eg = Eg.A(o.get()?)", ty: "Eg", kill: "drop h" },
  { id: "array", hold: "val h: [1]borrow S = [o.get()?]", ty: "[1]borrow S", kill: "drop h" },
  { id: "vec", hold: "var h: Vec<borrow S> = Vec.new()\n  h.push(o.get()?)", ty: "Vec<borrow S>", kill: "h.clear()" },
  { id: "closure", hold: "val g0: borrow S = o.get()?\n  val h: fn() -> i64 = fn[g0]() -> i64 { return g0.v }", ty: "fn() -> i64", kill: null },
];

const H_EXITS: readonly { id: string; wrap: (hold: string, h: { ty: string; kill: string | null }) => string | null }[] = [
  { id: "blockend", wrap: (hold) => `if true {\n  ${hold}\n  }\n  return 0` },
  { id: "return", wrap: (hold) => `${hold}\n  return 0` },
  { id: "propagate", wrap: (hold) => `${hold}\n  val r: i64 = failing()?\n  return r` },
  { id: "raise", wrap: (hold) => `${hold}\n  raise HandleError.Invalid` },
  { id: "break", wrap: (hold) => `while true {\n  ${hold}\n  break\n  }\n  return 0` },
  { id: "continue", wrap: (hold) => `var i: i64 = 0\n  while i < 1 {\n  i = i + 1\n  ${hold}\n  continue\n  }\n  return 0` },
  { id: "catch", wrap: (hold) => `val r: i64 = failing() catch {\n  ${hold}\n  7\n  }\n  return r` },
  { id: "drop", wrap: (hold, h) => (h.kill === null ? null : `${hold}\n  ${h.kill}\n  return 0`) },
  { id: "own", wrap: (hold, h) => (h.kill === null ? null : `${hold}\n  val h2: ${h.ty} = own h\n  return 0`) },
];

test("句柄 guard 出口 × 持有形态（§7.2）：每个出口解锁恰好一次——之后 get_mut 成功、计数为 0、无泄漏", () => {
  let cells = 0;
  for (const h of H_HOLDERS) {
    for (const x of H_EXITS) {
      const body = x.wrap(h.hold, h);
      if (body === null) continue;
      const src = `${H_PRELUDE}fn cell(o: handle(own) S) -> i64 ! HandleError {\n  ${body}\n}
fn run() {
  val o: handle(own) S = new handle S { v: 2 }
  val r: i64 = cell(o) catch 77
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 3)
}
`;
      const ld = compile(src);
      const out = run(ld, "run");
      assert.equal(out.kind, "pass", `${h.id} × ${x.id}：${out.kind} ${out.detail}`);
      assert.equal(out.minor, undefined, `${h.id} × ${x.id}：不应有轻微事件`);
      cells += 1;
    }
  }
  assert.equal(cells, 7 * 9 - 2 * 2 - 0, "格数");
});

test("句柄 guard 出口 × 持有形态：形参（own）持有——被调方各出口解锁", () => {
  for (const x of H_EXITS) {
    if (x.id === "drop" || x.id === "own") continue;
    const body = x.wrap("", { ty: "borrow S", kill: null });
    const src = `${H_PRELUDE}fn cell(o: handle(own) S, own h: borrow S) -> i64 ! HandleError {\n  ${body}\n}
fn drive(o: handle(own) S) -> i64 ! HandleError { return cell(o, o.get()?) }
fn run() {
  val o: handle(own) S = new handle S { v: 2 }
  val r: i64 = drive(o) catch 77
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 3)
}
`;
    const ld = compile(src);
    const out = run(ld, "run");
    assert.equal(out.kind, "pass", `param × ${x.id}：${out.kind} ${out.detail}`);
  }
});

test("句柄通道：主柄析构撞存活 guard → Deferred（轻微事件，读到完好原值，归还时补做析构）；严格模式开 / 关两组（J1、J2）", () => {
  const src = `${H_PRELUDE}fn deferred() -> i64 ! HandleError {
  var v: Vec<handle(own) S> = Vec.new()
  val n: handle(own) S = new handle S { v: 3 }
  v.push(own n)
  val g: borrow S = v[0].get()?
  v.clear()
  return g.v
}
fn run() { assert((deferred() catch 0) == 3) }
`;
  const lax = compile(src);
  const a = run(lax, "run");
  assert.equal(a.kind, "pass", a.detail);
  assert.equal(a.minor, 1, "默认模式：记 1 条轻微事件，不改 pass 判定");
  assert.equal(lax.rt.minorEvents[0]?.kind, "HANDLE_DESTROY_WITH_LIVE_GUARD");
  // 严格模式：同一程序按可恢复级故障处置
  const { inputs } = parseSource(src, "t.jn");
  const strict = load(inputs, undefined, null, { strict: true });
  const f = strict.fns.run;
  assert.ok(f !== undefined);
  const b = runOne(strict, "run", () => f());
  assert.equal(b.kind, "fault");
  assert.equal(b.fault, "HANDLE_DESTROY_WITH_LIVE_GUARD");
});

test("反例运行级验证（§7.4，句柄通道）：NV-5 / NV-6 / NV-7 / NV-8 / NV-10b / NV-11 绕过检查器送进 jrt 的后果", () => {
  const src = `struct S { v: i64 }
fn nv5() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 1 }
  val g: borrow S = o.get()?
  drop o
  return g.v
}
fn mkg() -> borrow S ! HandleError {
  val o: handle(own) S = new handle S { v: 6 }
  val g: borrow S = o.get()?
  return g
}
fn nv6() -> i64 ! HandleError {
  val g: borrow S = mkg()?
  return g.v
}
fn nv7() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 1 }
  val g: borrow S = o.get()?
  val g2: borrow S = g
  return g2.v
}
fn nv8() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 1 }
  val g: borrow S = o.get()?
  val g2: borrow S = own g
  return g.v
}
fn nv10b() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 1 }
  val g: borrow S = o.get()?
  g.v = 3
  return o.get()?.v
}
fn nv11() -> i64 ! HandleError {
  val o: handle(own) S = new handle S { v: 1 }
  val g: borrow S = o.get()?
  val c: heap fn() -> void = new heap fn[own o]() -> void { drop o }
  c()
  return g.v
}
`;
  const ld = compile(src);
  // NV-5：主柄 guard 存活期内 drop o → Deferred + 轻微事件，guard 读到完好对象，无违例（guard 归还时补做析构，无泄漏）
  const nv5 = run(ld, "nv5");
  assert.equal(nv5.kind, "pass", nv5.detail);
  assert.equal(nv5.minor, 1);
  // NV-6：局部主柄的 guard 经 return 带出：主柄在出口先析构 → Deferred，调用方析构 guard 时补做析构
  const nv6 = run(ld, "nv6");
  assert.equal(nv6.kind, "pass", nv6.detail);
  assert.equal(nv6.minor, 1);
  // NV-7：guard 被复制成两份 → 第二次解锁 DOUBLE_DROP
  const nv7 = run(ld, "nv7");
  assert.equal(nv7.kind, "violation");
  assert.match(nv7.detail, /DOUBLE_DROP/);
  // NV-8：guard 移交后再用 → READ_MOVED
  const nv8 = run(ld, "nv8");
  assert.equal(nv8.kind, "violation");
  assert.match(nv8.detail, /READ_MOVED/);
  // NV-10b：经只读句柄 guard 写字段——句柄通道没有内存后果（静态规则无对应运行期后果；Q1 选 A 经 runInt 走完整域周期）
  const nv10 = run(ld, "nv10b");
  assert.equal(nv10.kind, "pass", nv10.detail);
  assert.equal(runInt(ld, "nv10b"), 3n);
  // NV-11：闭包体里 drop 装着被锁主柄的 h（用 heap fn：栈闭包的 own 捕获 gen 不支持，`gen.ts` 对 `fn[own x]` 抛不可执行）→ Deferred + 轻微事件
  const nv11 = run(ld, "nv11");
  assert.equal(nv11.kind, "pass", nv11.detail);
  assert.equal(nv11.minor, 1);
});

// ---- D115：析构钩子的认定与后端一致（core/drop_hook.ts 是唯一定义处） -------------------------

test("D115：后端只把固有 impl 上的 fn drop(own self) -> void 当钩子执行；只读 self / 额外参数 / 无 self / trait 实现里的 drop 是普通方法，出口不执行（起点上后端按名字认）", () => {
  // 每个程序的 drop 体都 assert(false)：被当钩子执行，作用域出口就会失败
  const shapes: readonly [string, string][] = [
    ["只读 self", "struct X { a: i64 }\nimpl X { fn drop(self) -> void { assert(false) } }"],
    ["mut self", "struct X { a: i64 }\nimpl X { fn drop(mut self) -> void { assert(false) } }"],
    ["额外参数", "struct X { a: i64 }\nimpl X { fn drop(own self, k: i64) -> void { assert(false) } }"],
    ["无 self", "struct X { a: i64 }\nimpl X { fn drop() -> void { assert(false) } }"],
    ["trait 实现里", "trait Tr { fn go(self) -> i64 }\nstruct X { a: i64 }\nimpl Tr for X {\n  fn go(self) -> i64 { return 0 }\n  fn drop(own self) -> void { assert(false) }\n}"],
  ];
  for (const [what, decls] of shapes) {
    const ld = compile(`${decls}\nfn run() {\n  val x: X = X { a: 1 }\n}\n`);
    const out = run(ld, "run");
    assert.equal(out.kind, "pass", `${what}：不应被当钩子执行，得到 ${out.kind} ${out.detail}`);
  }
  // 标准钩子照常执行（体里 assert(false) → 出口失败）：三种写法
  for (const decl of ["fn drop(own self) -> void", "pub fn drop(own self) -> void", "pub fn drop(own self)"]) {
    const ld = compile(`struct X { a: i64 }\nimpl X { ${decl} { assert(false) } }\nfn run() {\n  val x: X = X { a: 1 }\n}\n`);
    assert.equal(run(ld, "run").kind, "fail", `${decl}：应作为钩子执行`);
  }
});

test("D118：擦除为 dyn 的位置上，平凡值多写的 own 是空操作——运行结果与不写 own 相同（d 借 g 本身，不是语句级临时，不 UAF）；NeedsDrop 的值 own 才移交成临时", () => {
  const prelude = `trait Show { fn show(self) -> i64 }
struct Good { n: i64 }
impl Show for Good { fn show(self) -> i64 { return self.n } }
struct Hb { d: dyn Show, k: i64 }
enum Ed { A(dyn Show), B }
fn viaArg(own d: dyn Show) -> i64 { return d.show() }
`;
  const body = (own: string): string => `fn run() {
  val g: Good = Good { n: 5 }
  val d: dyn Show = ${own}g
  assert(d.show() == 5)
  val h: Hb = Hb { d: ${own}g, k: 1 }
  assert(h.d.show() + h.k == 6)
  val e: Ed = Ed.A(${own}g)
  match e {
    Ed.A(x) -> assert(x.show() == 5)
    Ed.B -> assert(false)
  }
  assert(viaArg(${own}g) == 5)
  assert(g.n == 5)
}
`;
  for (const own of ["", "own "]) {
    const out = run(compile(prelude + body(own)), "run");
    assert.equal(out.kind, "pass", `${own === "" ? "不写 own" : "多写 own"}：${out.kind} ${out.detail}`);
  }
});

// 台账 D124（E0352 区分格）：compile() 不经检查器，直接把 fill 非平凡元素送进 jrt——
// 证明 E0352 拦的是真问题（同一份存储被析构 N 次），平凡元素的 fill 照常跑通
test("D124：绕过检查器，非平凡元素的 fill 在 jrt 里 DOUBLE_DROP；平凡元素的 fill 通过", () => {
  const bad: readonly [string, string, RegExp][] = [
    ["Vec", "fn f() { val a: [2]Vec<i64> = [2]Vec<i64> { fill: Vec.new() } }", /DOUBLE_DROP/],
    ["含 Vec 字段的结构体", "struct S { v: Vec<i64> }\nfn f() { val s: S = S { v: Vec.new() }\n val a: [2]S = [2]S { fill: own s } }", /DOUBLE_DROP/],
    ["heap i64", "fn f() { val a: [3]heap i64 = [3]heap i64 { fill: new heap i64 { 1 } } }", /DOUBLE_DROP/],
    ["带 drop 钩子的类型", "struct D { n: i64 }\nimpl D { fn drop(own self) { } }\nfn f() { val a: [2]D = [2]D { fill: D { n: 1 } } }", /DOUBLE_DROP/],
  ];
  for (const [name, src, want] of bad) {
    const out = run(compile(src), "f");
    assert.equal(out.kind, "violation", `${name}：应是 violation，实际 ${out.kind} ${out.detail}`);
    assert.match(out.detail, want, name);
  }
  const ld = compile("fn f() -> i64 { val a: [3]i64 = [3]i64 { fill: 7 }\n return a[0] + a[2] }");
  assert.equal(run(ld, "f").kind, "pass");
  assert.equal(call(ld, "f"), 14n);
});

// ---- S2.2-3 Batch 2 第 0 步：D119 / D121（生成出来的程序，绕过检查器） ---------------------------
test("D119：生成程序里，句柄值带的类型与观测处的静态类型不符 → Invalid（B1-M8 的区分格不再靠手工伪造 tid）", () => {
  const src = `
struct A { v: i64 }
struct B { v: i64 }
fn peekA(h: handle A) -> i64 ! HandleError { return h.get()?.v }
fn peekB(h: handle B) -> i64 ! HandleError { return h.get()?.v }
fn ok() -> i64 {
  val o: handle(own) A = new handle A { v: 7 }
  return peekA(o.weak()) catch -1
}
fn confuse() -> i64 {
  val o: handle(own) A = new handle A { v: 7 }
  return peekB(o.weak()) catch -1
}
struct W { h: handle B }
fn peekF(w: W) -> i64 ! HandleError { return w.h.get()?.v }
fn viaField() -> i64 {
  val o: handle(own) A = new handle A { v: 7 }
  val w: W = W { h: o.weak() }
  return peekF(w) catch -1
}
fn put(h: handle B) -> void ! HandleError { h.get_mut()?.v = 9 }
fn viaPlaceCall() -> i64 {
  val o: handle(own) A = new handle A { v: 7 }
  val r: void = put(o.weak()) catch 0
  return peekA(o.weak()) catch -2
}
`;
  const ld = compile(src);
  assert.equal(call(ld, "ok"), 7n);
  assert.equal(call(ld, "confuse"), -1n, "静态类型是 handle B，装的是 A 的句柄：Invalid");
  assert.equal(call(ld, "viaField"), -1n, "经字段观测同口径");
  assert.equal(call(ld, "viaPlaceCall"), 7n, "位置调用前缀（左值）同口径：写没有落到 A 的对象上");
});

test("D121 ①：枚举固有 impl 的 fn drop(own self) 在作用域出口和 drop e 都执行（钩子体 assert(false) 作区分格）", () => {
  const body = (tail: string): string => `
enum E { A(i64), B }
impl E { fn drop(own self) { assert(false) } }
fn f() -> i64 {
  val e: E = E.A(1)
${tail}
  return 1
}`;
  const scope = run(compile(body("")), "f");
  assert.equal(scope.kind, "fail", `作用域出口应执行钩子：${scope.kind} ${scope.detail}`);
  assert.match(scope.detail, /assert/);
  const explicit = run(compile(body("  drop e")), "f");
  assert.equal(explicit.kind, "fail", `drop e 应执行钩子：${explicit.kind} ${explicit.detail}`);
  // 对照：钩子体是空的，程序照常跑通；钩子在泛型枚举上同样装配
  const quiet = run(compile("enum G<T> { A(T), B }\nimpl<T> G<T> { fn drop(own self) { assert(false) } }\nfn f() -> i64 { val e: G<i64> = G.A(1)\n return 1 }"), "f");
  assert.equal(quiet.kind, "fail", `泛型枚举的钩子也执行：${quiet.kind} ${quiet.detail}`);
});

// ---- S2.2-3 Batch 2：rcheck 普通对象通道的反例运行级验证（设计卡 §7.4 NV-1～NV-4、NV-9、NV-10a；绕过检查器） --------------

const RC_PRELUDE = `
struct T { v: i64 }
struct S { f: Vec<T> }
fn consume(own x: Vec<T>) -> void {}
fn grow(mut x: Vec<T>) -> void {}
fn take(own x: S) -> void {}
fn mk() -> Vec<T> {
  var v: Vec<T> = Vec.new()
  v.push(T { v: 1 })
  v.push(T { v: 2 })
  return v
}
`;

/** 反例程序：返回结果必须是可恢复级故障 RUNTIME_BORROW_VIOLATION（在冲突操作处，先于破坏） */
function expectRbv(body: string, what: string): void {
  const out = run(compile(RC_PRELUDE + body), "f");
  assert.equal(out.kind, "fault", `${what}：应是故障，实际 ${out.kind} ${out.detail}`);
  assert.equal(out.fault, "RUNTIME_BORROW_VIOLATION", `${what}：${out.detail}`);
}

test("NV-1 / NV-2：围栏 guard 存活期内对清单根对象的冲突操作（clear、drop、own 移交、mut 实参、整体 / 元素覆写、mut self、字段路径根 own）→ RUNTIME_BORROW_VIOLATION", () => {
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  v.clear()\n  return g.v\n }\n}", "NV-1 clear（mut self 方法）");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  v.push(T { v: 3 })\n  return g.v\n }\n}", "push");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  drop v\n  return g.v\n }\n}", "NV-2 drop v");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  consume(own v)\n  return g.v\n }\n}", "NV-2 own 移交");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  grow(mut v)\n  return g.v\n }\n}", "NV-2 mut 实参（B2-M3）");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  v = Vec.new()\n  return g.v\n }\n}", "NV-2 整体覆写");
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow T = v[0]\n  v[1] = T { v: 9 }\n  return g.v\n }\n}", "NV-2 元素覆写（B2-M4：下标位置回指根）");
  expectRbv("fn f() -> i64 {\n var s: S = S { f: mk() }\n rcheck(s) {\n  val g: borrow T = s.f[0]\n  take(own s)\n  return g.v\n }\n}", "NV-2 字段路径根 own");
  // 对照：同样的操作在围栏外（guard 已解锁）不报
  const quiet = run(compile(RC_PRELUDE + "fn f() -> i64 {\n var v: Vec<T> = mk()\n var n: i64 = 0\n rcheck(v) {\n  val g: borrow T = v[0]\n  n = g.v\n }\n v.clear()\n return n\n}"), "f");
  assert.equal(quiet.kind, "pass", `${quiet.kind} ${quiet.detail}`);
});

test("NV-3 / NV-4：围栏 guard 逃出围栏（return、own 实参交出并存起来）→ FENCE_ESCAPE（J4），审计在本层析构之后", () => {
  const ret = run(compile(RC_PRELUDE + "fn f() -> i64 {\n var v: Vec<T> = mk()\n val h: borrow T = leak(v)\n return 1\n}\nfn leak(v: Vec<T>) -> borrow T {\n rcheck(v) {\n  val g: borrow T = v[0]\n  return g\n }\n}"), "f");
  assert.equal(ret.kind, "violation", `NV-3：${ret.kind} ${ret.detail}`);
  assert.match(ret.detail, /FENCE_ESCAPE/);
  const stash = run(compile(RC_PRELUDE + "struct Hold { slot: borrow T }\nfn make(v: Vec<T>) -> Hold {\n rcheck(v) {\n  val g: borrow T = v[0]\n  return Hold { slot: own g }\n }\n}\nfn f() -> i64 {\n var v: Vec<T> = mk()\n val h: Hold = make(v)\n return 1\n}"), "f");
  assert.equal(stash.kind, "violation", `NV-4：${stash.kind} ${stash.detail}`);
  assert.match(stash.detail, /FENCE_ESCAPE/);
});

test("NV-9：围栏里写成 borrow(mut) T（检查器不写 RcheckGuard）——值按普通值进 guard 位 → 类型混淆（illtyped，FC-9）", () => {
  const out = run(compile(RC_PRELUDE + "fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  val g: borrow(mut) T = v[0]\n  return 1\n }\n}"), "f");
  assert.equal(out.kind, "illtyped", `${out.kind} ${out.detail}`);
});

test("NV-10a：经只读围栏 guard 写元素 → RUNTIME_BORROW_VIOLATION，在写入处（S-11：根对象计数非 0 时被 mut 改写）", () => {
  expectRbv("fn f() -> i64 {\n var v: Vec<T> = mk()\n rcheck(v) {\n  var g: borrow T = v[0]\n  g.v = 3\n  return 1\n }\n}", "NV-10a");
});

test("F-EXIT / B2-M9 区分格：围栏里持有局部 guard 时 return g.v / break / continue 穿过围栏，出口审计在本层析构之后——没有 FENCE_ESCAPE，出口后根对象计数回到入口值", () => {
  const ld = compile(RC_PRELUDE + `
fn first(v: Vec<T>) -> i64 {
  rcheck(v) {
    val g: borrow T = v[0]
    return g.v
  }
}
fn f1() -> i64 {
  var v: Vec<T> = mk()
  val r: i64 = first(v)
  v.clear()
  return r
}
fn f2() -> i64 {
  var v: Vec<T> = Vec.new()
  var sum: i64 = 0
  var i: i64 = 0
  while i < 5 {
    i = i + 1
    v.clear()
    v.push(T { v: i })
    rcheck(v) {
      val g: borrow T = v[0]
      if i == 2 { continue }
      if i == 4 { break }
      sum = sum + g.v
    }
  }
  return sum
}
`);
  assert.equal(call(ld, "f1"), 1n);
  assert.equal(call(ld, "f2"), 4n);
});

// ---- S2.2-3 Batch 3 第 0 步：D140（围栏出口审计按令牌记账）、D141 ③（引用别名的根穿透） ---------------------------

test("D140：外层围栏的 guard 在内层同根围栏里被 drop——没有 FENCE_ESCAPE（z09 两格）；净零逃逸（内层 drop g 的同时内层 guard 逃出）仍报 FENCE_ESCAPE", () => {
  const ld = compile(RC_PRELUDE + `
fn dropOuterInInner() -> i64 {
  var v: Vec<T> = mk()
  var n: i64 = 0
  rcheck(v) {
    val g: borrow T = v[0]
    n = g.v
    rcheck(v) {
      val h: borrow T = v[1]
      n = n + h.v
      drop g
    }
  }
  v.clear()
  return n
}
fn dropOuterInInnerOtherRoot() -> i64 {
  var v: Vec<T> = mk()
  var w: Vec<T> = mk()
  var n: i64 = 0
  rcheck(v) {
    val g: borrow T = v[0]
    n = g.v
    rcheck(v, w) {
      val h: borrow T = w[1]
      n = n + h.v
      drop g
    }
  }
  v.clear()
  return n
}
struct Hold { slot: borrow T }
fn make(v: Vec<T>) -> Hold {
  rcheck(v) {
    val g: borrow T = v[0]
    rcheck(v) {
      val h: borrow T = v[1]
      drop g
      return Hold { slot: own h }
    }
  }
}
fn netZero() -> i64 {
  var v: Vec<T> = mk()
  val h: Hold = make(v)
  return 1
}
fn keepInOuter() -> i64 {
  var v: Vec<T> = mk()
  rcheck(v) {
    val g: borrow T = v[0]
    var keep: borrow T = v[0]
    rcheck(v) {
      val h: borrow T = v[1]
      drop g
      keep = own h
    }
  }
  return 1
}
`);
  assert.equal(call(ld, "dropOuterInInner"), 3n, "z09 第一格（1 + 2）");
  assert.equal(call(ld, "dropOuterInInnerOtherRoot"), 3n, "z09 第二格");
  const nz = run(ld, "netZero");
  assert.equal(nz.kind, "violation", `净零逃逸：${nz.kind} ${nz.detail}`);
  assert.match(nz.detail, /FENCE_ESCAPE/);
  // 计数还变少的净零逃逸：内层 drop 外层的 g、又把内层的 h 存进外层的局部 keep（覆写 keep 析构旧 guard）——出口时根的计数比内层入口少，
  // 只看“计数比入口多”的审计漏掉它（撤回变异 D140-b），按令牌记账抓得到：内层围栏发出的 h 仍活着
  const keep = run(ld, "keepInOuter");
  assert.equal(keep.kind, "violation", `${keep.kind} ${keep.detail}`);
  assert.match(keep.detail, /FENCE_ESCAPE/);
});

test("D141 ③ / 验收线 Q3：经引用别名的围栏根——被调方两个形参别名同一对象（z14）、40 层 mut 形参转交（z02 bad40）都在冲突处报 RUNTIME_BORROW_VIOLATION；合法的 40 层只读转交 pass，出围栏后 clear 不报", () => {
  const src = RC_PRELUDE + `
fn f2(v: Vec<T>, mut w: Vec<T>) -> i64 {
  rcheck(v) {
    val g: borrow T = v[0]
    w.clear()
    return g.v
  }
}
fn alias() -> i64 {
  var x: Vec<T> = mk()
  return f2(x, mut x)
}
fn deepBad(mut v: Vec<T>, n: i64) -> i64 {
  if n > 0 { return deepBad(mut v, n - 1) }
  rcheck(v) {
    val g: borrow T = v[0]
    v.clear()
    return g.v
  }
}
fn deepGood(v: Vec<T>, n: i64) -> i64 {
  if n > 0 { return deepGood(v, n - 1) }
  rcheck(v) {
    val g: borrow T = v[0]
    return g.v
  }
}
fn bad40() -> i64 { var v: Vec<T> = mk(); return deepBad(mut v, 40) }
fn good40() -> i64 {
  var v: Vec<T> = mk()
  val r: i64 = deepGood(v, 40)
  v.clear()
  return r
}
`;
  const ld = compile(src);
  for (const name of ["alias", "bad40"]) {
    const out = run(ld, name);
    assert.equal(out.kind, "fault", `${name}：${out.kind} ${out.detail}`);
    assert.equal(out.fault, "RUNTIME_BORROW_VIOLATION", `${name}：${out.detail}`);
  }
  assert.equal(call(ld, "good40"), 1n);
});


// ---- T-20261117-s2-2-exit-fixes D148：own 模式解出枚举载荷（core/02 §4.3 + F3） ----------------------------------

/** 检查器须接受（零诊断），再编译；用于“合法程序”的正例格 */
function acceptedCompile(src: string, id: string): Loaded {
  const v = checkerVerdict({ id, corpus: "spec_corpus", files: [{ name: `${id}.jn`, text: src }], knownGap: false });
  assert.equal(v.verdict, "accepted", `${id}：检查器应接受，得 ${v.verdict} ${v.codes.join(",")}`);
  return compile(src, `${id}.jn`);
}

const D148_PRELUDE = `struct T { v: i64 }
struct S { v: i64 }
enum Message { Data(Vec<u8>), Text(String), Quit }
enum Ex { A(heap T), B }
enum Ev { A(Vec<i64>), B }
enum Er { A(T), B }
enum Eg { A(borrow S), B }
enum Em { A(Vec<i64>, i64), B }
fn after(o: handle(own) S) -> i64 ! HandleError {
  var k: borrow(mut) S = o.get_mut()?
  k.v = k.v + 1
  return k.v
}
`;

/** 正例格：id、函数体、期望返回值（整数） */
const D148_POS: readonly { id: string; fn: string; want: bigint }[] = [
  { id: "spec-if-vec", want: 2n, fn: `fn take(own msg: Message) -> i64 {
  if msg is Message.Data(own buf) { return buf.len() }
  return 0
}
fn run() -> i64 {
  var v: Vec<u8> = Vec.new()
  v.push(1)
  v.push(2)
  return take(Message.Data(own v))
}` },
  { id: "spec-match-string", want: 3n, fn: `fn takeText(own msg: Message) -> i64 {
  match msg {
    Message.Text(own s) -> { return s.len() }
    _ -> { return 0 }
  }
}
fn run() -> i64 { return takeText(Message.Text("abc")) }` },
  { id: "if-heap", want: 6n, fn: `fn run() -> i64 {
  val e = Ex.A(new heap T { v: 6 })
  if e is Ex.A(own g) { return g.v }
  return 0
}` },
  { id: "match-heap", want: 6n, fn: `fn run() -> i64 {
  val e = Ex.A(new heap T { v: 6 })
  match e {
    Ex.A(own g) -> { return g.v }
    _ -> { return 0 }
  }
}` },
  { id: "if-ctor-vec", want: 3n, fn: `fn mk() -> Vec<i64> {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  return w
}
fn run() -> i64 {
  if Ev.A(mk()) is Ev.A(own g) { return g[0] }
  return 0
}` },
  { id: "match-named-vec", want: 3n, fn: `fn run() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  val e = Ev.A(own w)
  var n: i64 = 0
  match e {
    Ev.A(own g) -> { n = g[0] }
    Ev.B -> { n = 0 }
  }
  return n
}` },
  { id: "record-payload", want: 3n, fn: `fn run() -> i64 {
  val e = Er.A(T { v: 3 })
  if e is Er.A(own g) { return g.v }
  return 0
}` },
  { id: "partial-two-payloads", want: 5n, fn: `fn run() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(4)
  val e = Em.A(own w, 5)
  if e is Em.A(own g, n) { return n }
  return 0
}` },
  { id: "fence-guard-if-ctor", want: 4n, fn: `fn run() -> i64 {
  var v: Vec<S> = Vec.new()
  v.push(S { v: 4 })
  var n: i64 = 0
  rcheck (v) {
    if Eg.A(v[0]) is Eg.A(own g) { n = g.v }
  }
  v.clear()
  return n
}` },
];

test("D148 正例：own 模式解出枚举载荷（Vec / String / heap T / 记录 / 多载荷部分移出；if is / match；构造表达式与具名绑定）——检查器接受，jrt 跑通且返回值对", () => {
  const red: string[] = [];
  for (const c of D148_POS) {
    const src = D148_PRELUDE + c.fn + "\n";
    try {
      const ld = acceptedCompile(src, c.id);
      const out = run(ld, "run");
      assert.equal(out.kind, "pass", `${out.kind} ${out.detail}`);
      assert.equal(out.minor, undefined, "不应有轻微事件");
      assert.equal(call(ld, "run"), c.want, "返回值");
    } catch (e) {
      red.push(`${c.id}：${(e as Error).message.split("\n")[0]}`);
    }
  }
  assert.deepEqual(red, [], `D148 正例红格 ${red.length}/${D148_POS.length}`);
});

test("D148 guard 载荷：具名绑定（取自主柄 get()?）经 if is / match 的 own 模式移出——解锁义务随值转给新绑定，作用域结束后表项计数归零（随后取得写 guard）", () => {
  const red: string[] = [];
  const shapes: { id: string; body: string }[] = [
    { id: "if-named", body: "val e: Eg = Eg.A(o.get()?)\n  if e is Eg.A(own g) { return g.v }\n  return 0" },
    { id: "match-named", body: "val e: Eg = Eg.A(o.get()?)\n  match e {\n    Eg.A(own g) -> { return g.v }\n    _ -> { return 0 }\n  }" },
    { id: "if-ctor", body: "if Eg.A(o.get()?) is Eg.A(own g) { return g.v }\n  return 0" },
    { id: "if-then-fallthrough", body: "val e: Eg = Eg.A(o.get()?)\n  var n: i64 = 0\n  if e is Eg.A(own g) { n = g.v }\n  return n" },
  ];
  for (const s of shapes) {
    const src = `${D148_PRELUDE}fn use(o: handle(own) S) -> i64 ! HandleError {\n  ${s.body}\n}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 2 }
  val r: i64 = use(o) catch 77
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 3)
  return r
}
`;
    try {
      const ld = acceptedCompile(src, `guard-${s.id}`);
      const out = run(ld, "run");
      assert.equal(out.kind, "pass", `${out.kind} ${out.detail}`);
      assert.equal(out.minor, undefined, "不应有轻微事件");
      assert.equal(call(ld, "run"), 2n);
    } catch (e) {
      red.push(`${s.id}：${(e as Error).message.split("\n")[0]}`);
    }
  }
  assert.deepEqual(red, [], `D148 guard 红格 ${red.length}/${shapes.length}`);
});

test("D148 反例（绕过检查器）：载荷移出后再读 / 再移出 → READ_MOVED；宿主析构跳过已移出的载荷（不 DOUBLE_DROP、不泄漏）", () => {
  const src = `${D148_PRELUDE}fn reread() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  val e = Ev.A(own w)
  if e is Ev.A(own g) { var n: i64 = g.len() }
  if e is Ev.A(h) { return h.len() }
  return 0
}
fn remove_twice() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  val e = Ev.A(own w)
  if e is Ev.A(own g) { var n: i64 = g.len() }
  if e is Ev.A(own h) { return h.len() }
  return 0
}
fn host_drop_once() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  val e = Ev.A(own w)
  if e is Ev.A(own g) { var n: i64 = g.len() }
  return 1
}
fn host_temp_drop_once() -> i64 {
  var w: Vec<i64> = Vec.new()
  w.push(3)
  if Ev.A(own w) is Ev.A(own g) { return g.len() }
  return 0
}
`;
  const ld = compile(src);
  const red: string[] = [];
  for (const name of ["reread", "remove_twice"]) {
    const out = run(ld, name);
    if (out.kind !== "violation" || !/READ_MOVED/.test(out.detail)) red.push(`${name}：${out.kind} ${out.detail}`);
  }
  for (const [name, want] of [["host_drop_once", 1n], ["host_temp_drop_once", 1n]] as const) {
    const out = run(ld, name);
    if (out.kind !== "pass") red.push(`${name}：${out.kind} ${out.detail}`);
    else if (call(ld, name) !== want) red.push(`${name}：返回值不对`);
  }
  assert.deepEqual(red, [], `D148 反例 / 析构红格 ${red.length}/4`);
});


// ---- T-20261117-s2-2-exit-fixes-2 D155：Result 载荷的 own 模式解包（core/02 §4.3 + F3；与 D148 同一套已移出记法） ----------------

const D155_PRELUDE = `struct S { v: i64 }
struct T { v: i64 }
error DbError { Down }
fn mkv(n: i64) -> Vec<i64> {
  var v: Vec<i64> = Vec.new()
  v.push(n)
  return v
}
fn mkr(n: i64) -> Vec<i64> ! AnyError { return mkv(n) }
fn mkh(n: i64) -> heap T ! AnyError { return new heap T { v: n } }
fn fail() -> i64 ! DbError { raise DbError.Down }
fn after(o: handle(own) S) -> i64 ! HandleError {
  var k: borrow(mut) S = o.get_mut()?
  k.v = k.v + 1
  return k.v
}
`;

const D155_POS: readonly { id: string; fn: string; want: bigint }[] = [
  { id: "if-get-guard", want: 4n, fn: `fn h(o: handle(own) S) -> i64 {
  if o.get() is ok(own g) { return g.v }
  return 0
}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 4 }
  val r: i64 = h(o)
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 5)
  return r
}` },
  { id: "match-get-guard", want: 4n, fn: `fn h(o: handle(own) S) -> i64 {
  var r: i64 = 0
  match o.get() {
    ok(own g) -> { r = g.v }
    err(e) -> { r = -1 }
  }
  return r
}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 4 }
  val r: i64 = h(o)
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 5)
  return r
}` },
  { id: "named-result-guard", want: 4n, fn: `fn h(o: handle(own) S) -> i64 {
  val r: borrow S ! HandleError = o.get()
  if r is ok(own g) { return g.v }
  return 0
}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 4 }
  val r: i64 = h(o)
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 5)
  return r
}` },
  { id: "match-named-vec", want: 1n, fn: `fn run() -> i64 {
  val r: Vec<i64> ! AnyError = mkr(3)
  match r {
    ok(own v) -> { return v.len() }
    err(e) -> { return 0 }
  }
  return -1
}` },
  { id: "if-temp-vec", want: 1n, fn: `fn run() -> i64 {
  if mkr(3) is ok(own v) { return v.len() }
  return 0
}` },
  { id: "if-heap", want: 5n, fn: `fn run() -> i64 {
  val r: heap T ! AnyError = mkh(5)
  if r is ok(own h) { return h.v }
  return 0
}` },
  { id: "match-err-own", want: 7n, fn: `fn run() -> i64 {
  match fail() {
    ok(v) -> { return v }
    err(own e) -> { return 7 }
  }
  return -1
}` },
  { id: "borrow-ok-unchanged", want: 1n, fn: `fn run() -> i64 {
  val r: Vec<i64> ! AnyError = mkr(3)
  if r is ok(v) { return v.len() }
  return 0
}` },
  { id: "nullable-some-own-unchanged", want: 1n, fn: `fn run() -> i64 {
  val o: Vec<i64>? = mkv(3)
  if o is some(own v) { return v.len() }
  return 0
}` },
];

test("D155 正例：Result 载荷的 own 模式解包（guard / Vec / heap T / err；if is / match；具名与临时宿主）与不带 own、some(own) 的对照——检查器接受，jrt 跑通且返回值对", () => {
  const red: string[] = [];
  for (const c of D155_POS) {
    try {
      const ld = acceptedCompile(D155_PRELUDE + c.fn + "\n", "d155-" + c.id);
      const out = run(ld, "run");
      assert.equal(out.kind, "pass", `${out.kind} ${out.detail}`);
      assert.equal(out.minor, undefined, "不应有轻微事件");
      assert.equal(call(ld, "run"), c.want, "返回值");
    } catch (e) {
      red.push(`${c.id}：${(e as Error).message.split("\n")[0]}`);
    }
  }
  assert.deepEqual(red, [], `D155 正例红格 ${red.length}/${D155_POS.length}`);
});

test("D155 反例（绕过检查器）：载荷移出后再读 / 再移出 → READ_MOVED；宿主析构跳过已移出的载荷（不 DOUBLE_DROP、不泄漏）", () => {
  const src = `${D155_PRELUDE}fn reread() -> i64 {
  val r: Vec<i64> ! AnyError = mkr(3)
  if r is ok(own g) { var n: i64 = g.len() }
  if r is ok(h) { return h.len() }
  return 0
}
fn remove_twice() -> i64 {
  val r: Vec<i64> ! AnyError = mkr(3)
  if r is ok(own g) { var n: i64 = g.len() }
  if r is ok(own h) { return h.len() }
  return 0
}
fn host_drop_once() -> i64 {
  val r: Vec<i64> ! AnyError = mkr(3)
  if r is ok(own g) { var n: i64 = g.len() }
  return 1
}
fn host_temp_drop_once() -> i64 {
  if mkr(3) is ok(own g) { return g.len() }
  return 0
}
`;
  const ld = compile(src);
  const red: string[] = [];
  for (const name of ["reread", "remove_twice"]) {
    const out = run(ld, name);
    if (out.kind !== "violation" || !/READ_MOVED/.test(out.detail)) red.push(`${name}：${out.kind} ${out.detail}`);
  }
  for (const name of ["host_drop_once", "host_temp_drop_once"]) {
    const out = run(ld, name);
    if (out.kind !== "pass") red.push(`${name}：${out.kind} ${out.detail}`);
    else if (call(ld, name) !== 1n) red.push(`${name}：返回值不对`);
  }
  assert.deepEqual(red, [], `D155 反例 / 析构红格 ${red.length}/4`);
});


// ---- T-20261117-s2-2-exit-fixes-2 D156 / D158：臂守卫与 && 链里的 own 绑定（core/02 §4.3，2026-11-17 裁定）-------------------

const D156_PRELUDE = `enum E { A(Vec<i64>, i64), B }
struct T { v: i64 }
struct S { v: i64 }
enum H { A(heap T), B }
fn mk(n: i64) -> Vec<i64> {
  var v: Vec<i64> = Vec.new()
  v.push(n)
  return v
}
fn sink(own v: Vec<i64>) -> bool { return false }
fn after(o: handle(own) S) -> i64 ! HandleError {
  var k: borrow(mut) S = o.get_mut()?
  k.v = k.v + 1
  return k.v
}
`;

const D156_POS: readonly { id: string; fn: string; want: bigint }[] = [
  { id: "arm-guard-false-next-own", want: 2n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  match e {
    E.A(own v, k) if k > 10 -> { return 100 }
    E.A(own v, k) -> { return v.len() + k }
    E.B -> { return 0 }
  }
  return -1
}` },
  { id: "arm-guard-true", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  match e {
    E.A(own v, k) if k == 1 -> { return v.len() }
    E.A(own v, k) -> { return 100 }
    E.B -> { return 0 }
  }
  return -1
}` },
  { id: "arm-guard-reads-own", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  match e {
    E.A(own v, k) if v.len() > 5 -> { return 100 }
    E.A(own v, k) -> { return v.len() }
    E.B -> { return 0 }
  }
  return -1
}` },
  { id: "arm-guard-false-wildcard-heap", want: 2n, fn: `fn run() -> i64 {
  val e: H = H.A(new heap T { v: 3 })
  match e {
    H.A(own b) if b.v > 10 -> { return 1 }
    _ -> { return 2 }
  }
  return -1
}` },
  { id: "arm-guard-nullable", want: 1n, fn: `fn run() -> i64 {
  val o: Vec<i64>? = mk(3)
  match o {
    some(own v) if v.len() > 5 -> { return 100 }
    some(own v) -> { return v.len() }
    null -> { return 0 }
  }
  return -1
}` },
  { id: "arm-guard-borrow-first-own-second", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  match e {
    E.A(v, k) if k > 10 -> { return 100 }
    E.A(own v, k) -> { return v.len() }
    E.B -> { return 0 }
  }
  return -1
}` },
  { id: "arm-guard-guard-payload", want: 4n, fn: `fn h(o: handle(own) S) -> i64 {
  var r: i64 = 0
  match o.get() {
    ok(own g) if g.v > 100 -> { r = 100 }
    ok(own g) -> { r = g.v }
    err(e) -> { r = -1 }
  }
  return r
}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 4 }
  val r: i64 = h(o)
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 5)
  return r
}` },
  { id: "and-false-then-own", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  if e is E.A(own v, k) && k > 5 { return 100 }
  if e is E.A(own w, j) { return w.len() }
  return 3
}` },
  { id: "and-true", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  if e is E.A(own v, k) && v.len() == 1 { return v.len() }
  return 3
}` },
  { id: "and-false-nullable", want: 1n, fn: `fn run() -> i64 {
  val o: Vec<i64>? = mk(3)
  if o is some(own v) && v.len() > 5 { return 100 }
  if o is some(own w) { return w.len() }
  return 3
}` },
  { id: "and-while", want: 1n, fn: `fn run() -> i64 {
  var e: E = E.A(mk(4), 1)
  var n: i64 = 0
  while e is E.A(own v, k) && k > 0 {
    n = n + v.len()
    e = E.B
  }
  return n
}` },
  { id: "and-guard-stmt", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  guard e is E.A(own v, k) && k > 0 else { return 0 }
  return v.len()
}` },
  { id: "and-guard-stmt-false", want: 1n, fn: `fn run() -> i64 {
  val e: E = E.A(mk(4), 1)
  guard e is E.A(own v, k) && k > 5 else {
    if e is E.A(own w, j) { return w.len() }
    return 0
  }
  return 100
}` },
  { id: "and-while-false", want: 1n, fn: `fn run() -> i64 {
  var e: E = E.A(mk(4), 1)
  while e is E.A(own v, k) && k > 5 { e = E.B }
  if e is E.A(own w, j) { return w.len() }
  return 0
}` },
  { id: "and-guard-payload", want: 4n, fn: `fn h(o: handle(own) S) -> i64 {
  if o.get() is ok(own g) && g.v > 100 { return 100 }
  return 0
}
fn run() -> i64 {
  val o: handle(own) S = new handle S { v: 4 }
  val r: i64 = h(o)
  assert(!o.is_borrowed())
  assert((after(o) catch -1) == 5)
  return 4
}` },
];

test("D156 / D158 正例：守卫 / && 链右侧里 own 绑定只读可见，选中后才移出（守卫为假值不动、后续臂 / 后续 is 照常取到）——检查器接受，jrt 跑通且返回值对", () => {
  const red: string[] = [];
  for (const c of D156_POS) {
    try {
      const ld = acceptedCompile(D156_PRELUDE + c.fn + "\n", "d156-" + c.id);
      const out = run(ld, "run");
      assert.equal(out.kind, "pass", `${out.kind} ${out.detail}`);
      assert.equal(out.minor, undefined, "不应有轻微事件");
      assert.equal(call(ld, "run"), c.want, "返回值");
    } catch (e) {
      red.push(`${c.id}：${(e as Error).message.split("\n")[0]}`);
    }
  }
  assert.deepEqual(red, [], `D156 / D158 正例红格 ${red.length}/${D156_POS.length}`);
});

test("D156 反例（绕过检查器）：守卫里 own 掉绑定（g5 形态）与 && 右侧 own 掉绑定——jrt 记 READ_MOVED（后一臂 / 后续取载荷时载荷已被守卫移走）", () => {
  const src = `${D156_PRELUDE}fn g5() -> i64 {
  val e: E = E.A(mk(4), 1)
  match e {
    E.A(own v, k) if sink(own v) -> { return 1 }
    E.A(own v, k) -> { return v.len() }
    E.B -> { return 0 }
  }
  return -1
}
fn a5() -> i64 {
  val e: E = E.A(mk(4), 1)
  if e is E.A(own v, k) && sink(own v) { return 1 }
  if e is E.A(own w, j) { return w.len() }
  return 3
}
`;
  const ld = compile(src);
  const red: string[] = [];
  for (const name of ["g5", "a5"]) {
    const out = run(ld, name);
    if (out.kind !== "violation" || !/READ_MOVED/.test(out.detail)) red.push(`${name}：${out.kind} ${out.detail}`);
  }
  assert.deepEqual(red, [], `D156 反例红格 ${red.length}/2`);
});

test("D160（验收报告 C23）：if 条件的 && 链为真之后 own 绑定才移出——guard 载荷（Result 宿主、枚举宿主）此时已释放，随后对同一句柄 get_mut 成功；撤回 gen.ts cond 里补做 ownOnly 移出的那一行，guard 永远不释放，get_mut 得 Borrowed（-2）", () => {
  const src = `struct N { v: i64 }
enum Eg { A(borrow N), B }
fn t() -> i64 {
  val o: handle(own) N = new handle N { v: 4 }
  val r: borrow N ! HandleError = o.get()
  var n: i64 = 0
  if r is ok(own g) && g.v > 0 { n = g.v }
  val m: borrow(mut) N = o.get_mut() catch e { return -2 }
  return n
}
fn t2() -> i64 {
  val o: handle(own) N = new handle N { v: 4 }
  val g0: borrow N = o.get() catch e { return -3 }
  val e: Eg = Eg.A(own g0)
  var n: i64 = 0
  if e is Eg.A(own g) && g.v > 0 { n = g.v }
  val m: borrow(mut) N = o.get_mut() catch e2 { return -2 }
  return n
}
`;
  const ld = compile(src);
  assert.equal(call(ld, "t"), 4n, "Result 宿主：guard 载荷在条件为真之后释放");
  assert.equal(call(ld, "t2"), 4n, "枚举宿主：guard 载荷在条件为真之后释放");
});

test("D178：差分工具对内存里的配对单元（变异体）也报 E0114——只改 .jn 签名的变异体不再被记成“检查器接受、jrt illtyped”的假健全性缺陷", () => {
  const jni = "```jenny_decl\nmodule case\n\npub fn pick<T: Eq>(a: T, b: T) -> bool\n```\n";
  const mk = (sig: string): ReturnType<typeof checkerVerdict> => checkerVerdict({
    id: "mem",
    corpus: "spec_corpus",
    files: [{ name: "case.jni", text: jni }, { name: "case.jn", text: `module case\npub fn pick<T: Eq>(${sig}) -> bool { return a == b }\n` }],
    knownGap: false,
  });
  assert.deepEqual(mk("a: T, b: T").codes, [], "签名一致：接受");
  const bad = mk("a: T, b: borrow(mut) T");
  assert.equal(bad.verdict, "rejected");
  assert.ok(bad.codes.some((c) => c.startsWith("E0114")), `应报 E0114：${bad.codes.join(",")}`);
});

test("P-28：*p = rhs 先写后析构（带 drop 钩子的内层）——旧值恰好析构一次，不泄漏、不双释，盒内是新值；*p op= v 在盒内标量上原位复合赋值", () => {
  const ld = compile(`struct D { id: i64 }
impl D { fn drop(own self) { } }
fn t() -> i64 {
  var p: heap D = new heap D { id: 1 }
  *p = D { id: 2 }
  *p = D { id: p.id + 40 }
  return p.id
}
fn s() -> i64 {
  var q: heap i64 = new heap 5
  *q += 3
  val x: i64 = *q
  return x
}
`);
  const out = run(ld, "t");
  assert.equal(out.kind, "pass", `${out.kind} ${out.detail}`);
  assert.equal(call(ld, "t"), 42n);
  assert.equal(call(ld, "s"), 8n);
});

test("P-28：own *p 消费式拆盒——内层交给消费者、堆壳释放、p 置 Moved（绕过检查器再用 p 得 READ_MOVED）；内层 TrivialCopy 时 own 是空操作、p 仍可用", () => {
  const ld = compile(`struct UNode { v: Vec<i64> }
struct Inner { v: i64 }
fn mk_u() -> UNode {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  return UNode { v: own v }
}
fn take_u(u: UNode) -> i64 { return u.v.len() }
fn ok() -> i64 {
  val p: heap UNode = new heap mk_u()
  val u: UNode = own *p
  return u.v.len()
}
fn after() -> i64 {
  val p: heap UNode = new heap mk_u()
  val u: UNode = own *p
  return take_u(*p) + u.v.len()
}
fn triv() -> i64 {
  val p: heap Inner = new heap Inner { v: 3 }
  val c: Inner = own *p
  return p.v + c.v
}
`);
  const okOut = run(ld, "ok");
  assert.equal(okOut.kind, "pass", `${okOut.kind} ${okOut.detail}`);
  assert.equal(call(ld, "ok"), 1n);
  const bad = run(ld, "after");
  assert.ok(bad.kind === "violation" && /READ_MOVED|UAF/.test(bad.detail), `拆盒后再读 p 应记违例：${bad.kind} ${bad.detail}`);
  assert.equal(call(ld, "triv"), 6n);
});

test("P-28：*g = rhs 经 borrow(mut) 卫兵覆写句柄表项并归还卫兵；*h.get_mut()? = rhs 写后卫兵已解锁，随后 get_mut 成功（不是 Borrowed）", () => {
  const ld = compile(`struct N { x: i64 }
fn viaGuard(h: handle(own) N) -> i64 ! HandleError {
  var g: borrow(mut) N = h.get_mut()?
  *g = N { x: g.x + 9 }
  return g.x
}
fn inline(h: handle(own) N) -> i64 ! HandleError {
  *h.get_mut()? = N { x: 77 }
  return 0
}
fn t() -> i64 {
  val h: handle(own) N = new handle N { x: 1 }
  val a: i64 = viaGuard(h) catch e { return -1 }
  val m: borrow(mut) N = h.get_mut() catch e2 { return -2 }
  return a
}
fn u() -> i64 {
  val h: handle(own) N = new handle N { x: 1 }
  val z: i64 = inline(h) catch e { return -1 }
  val m: borrow(mut) N = h.get_mut() catch e2 { return -2 }
  return m.x + z
}
`);
  assert.equal(call(ld, "t"), 10n);
  assert.equal(call(ld, "u"), 77n);
});

test("D193：后端类型集完整候选——W<i64>|W<bool>、W<usize>|W<bool>、复合候选 i64?|(i64,bool)|[2]i64 与子集转发的 sizeof / alignof / typeid", () => {
  const ld = compile(`struct W<T> { v: T }
fn sz<T: W<i64> | W<bool>>() -> usize { return sizeof<T>() }
fn al<T: W<i64> | W<bool>>() -> usize { return alignof<T>() }
fn tid<T: W<i64> | W<bool>>() -> u64 { return typeid<T>() }
fn inner<T: W<bool> | W<i64> | i64>() -> usize { return sizeof<T>() }
fn outer<U: W<i64> | W<bool>>() -> usize { return inner<U>() }
fn sz_u<T: W<usize> | W<bool>>() -> usize { return sizeof<T>() }
fn csz<T: i64? | (i64, bool) | [2]i64>() -> usize { return sizeof<T>() }
fn ctid<T: i64? | (i64, bool) | [2]i64>() -> u64 { return typeid<T>() }
fn t_sz() -> i64 {
  val a: usize = sz<W<i64>>()
  val b: usize = sz<W<bool>>()
  assert(a == 8)
  assert(b == 1)
  return 1
}
fn t_al() -> i64 {
  assert(al<W<i64>>() == 8)
  assert(al<W<bool>>() == 1)
  return 1
}
fn t_tid() -> i64 {
  assert(tid<W<i64>>() == typeid<W<i64>>())
  assert(tid<W<bool>>() == typeid<W<bool>>())
  assert(tid<W<i64>>() != tid<W<bool>>())
  return 1
}
fn t_fwd() -> i64 {
  assert(outer<W<i64>>() == 8)
  assert(outer<W<bool>>() == 1)
  assert(sz_u<W<usize>>() == 8)
  assert(sz_u<W<bool>>() == 1)
  return 1
}
fn t_comp() -> i64 {
  assert(csz<i64?>() == sizeof<i64?>())
  assert(csz<(i64, bool)>() == sizeof<(i64, bool)>())
  assert(csz<[2]i64>() == sizeof<[2]i64>())
  assert(ctid<i64?>() == typeid<i64?>())
  assert(ctid<(i64, bool)>() == typeid<(i64, bool)>())
  assert(ctid<[2]i64>() == typeid<[2]i64>())
  assert(ctid<i64?>() != ctid<(i64, bool)>())
  assert(ctid<(i64, bool)>() != ctid<[2]i64>())
  return 1
}
`);
  assert.equal(call(ld, "t_sz"), 1n);
  assert.equal(call(ld, "t_al"), 1n);
  assert.equal(call(ld, "t_tid"), 1n);
  assert.equal(call(ld, "t_fwd"), 1n);
  assert.equal(call(ld, "t_comp"), 1n);
});

test("D193 M2 / D215：tsDictKeyOf 与发射侧 dictCode 产出的运行期 TypeDict.name 逐类型形态同构", () => {
  const forms: readonly { src: string; expected: string }[] = [
    { src: "i64", expected: "i64" },
    { src: "isize", expected: "i64" },
    { src: "usize", expected: "u64" },
    { src: "S", expected: "S" },
    { src: "W<i64>", expected: "W<i64>" },
    { src: "W<bool>", expected: "W<bool>" },
    { src: "W<usize>", expected: "W<u64>" },
    { src: "Gn<5>", expected: "Gn<5>" },
    { src: "Gn<K>", expected: "Gn<5>" },
    { src: "Gn<(2 + 3)>", expected: "Gn<5>" },
    { src: "[2]i64", expected: "[2]i64" },
    { src: "[]i64", expected: "[]<i64>" },
    { src: "(i64, bool)", expected: "tup<i64,bool>" },
    { src: "i64?", expected: "T?<i64>" },
    { src: "fn(i64) -> bool", expected: "fn<i64,bool>" },
    { src: "dyn Tr", expected: "dyn Tr" },
    { src: "heap i64", expected: "heap<i64>" },
    { src: "handle S", expected: "handle<S>" },
    { src: "handle(own) S", expected: "handle(own)<S>" },
    { src: "borrow S", expected: "borrow<S>" },
    { src: "borrow(mut) S", expected: "borrow(mut)<S>" },
    { src: "arena S", expected: "arena<S>" },
    { src: "arena(mut) S", expected: "arena(mut)<S>" },
    { src: "arena str", expected: "arena<str>" },
    { src: "arena []S", expected: "arena<[]<S>>" },
    { src: "arena(mut) []S", expected: "arena(mut)<[]<S>>" },
  ];
  const evalConst = (e: { kind: string; name?: string; value?: string; op?: string; left?: unknown; right?: unknown }): string | null => {
    if (e.kind === "LiteralExpr" && e.value !== undefined) return e.value.replaceAll("_", "");
    if (e.kind === "IdentExpr" && e.name === "K") return "5";
    if (e.kind === "BinaryExpr" && e.op === "+") {
      const l = evalConst(e.left as typeof e);
      const r = evalConst(e.right as typeof e);
      if (l !== null && r !== null) return String(BigInt(l) + BigInt(r));
    }
    return null;
  };
  for (const c of forms) {
    const src = `
struct S { x: i64 }
struct W<T> { v: T }
struct Gn<const N: i64> { d: [N]u8 }
const K: i64 = 5
trait Tr { fn f(self) -> i64 }
type Target = ${c.src}
fn probe<T: ${c.src} | u8>() -> i64 { return 1 }
fn main() -> i64 { return probe<${c.src}>() }
`;
    const parsed = parseSource(src, "m2.jn");
    assert.deepEqual(parsed.parseErrors, [], `解析失败：${c.src}`);
    // 从发射侧 dictCode 真实执行捕获运行期 TypeDict.name（load 内 stampInputs 会经 resolver.ts 统一把常量实参归一为 TypeConstArg）
    const loaded = load(parsed.inputs);
    const alias = coreOf(parsed.inputs[0]!.ast).items.find((it) => it.kind === "TypeAliasDecl")!;
    assert.equal(alias.kind, "TypeAliasDecl");
    const got = tsDictKeyOf(
      alias.targets[0]!,
      (n) => n,
      (t) => t.len.replaceAll("_", ""),
      (e) => evalConst(e as Parameters<typeof evalConst>[0]),
    );
    assert.equal(got, c.expected, `形态 ${c.src}：tsDictKeyOf=${got} ≠ expected=${c.expected}`);
    const seen: { name: string | null; cands: readonly string[] }[] = [];
    const orig = loaded.rt.tsIndexOfName.bind(loaded.rt);
    loaded.rt.tsIndexOfName = (name: string | null, cands: readonly string[]): number => {
      seen.push({ name, cands });
      return orig(name, cands);
    };
    const r = runOne(loaded, "main", () => loaded.fns.main!());
    assert.equal(r.kind, "pass", `形态 ${c.src}：发射侧运行应 pass，实际 ${r.kind}: ${r.detail}`);
    assert.equal(seen.length, 1, `形态 ${c.src}：应触发 1 次 tsIndexOfName`);
    const emittedName = seen[0]!.name;
    assert.ok(emittedName !== null, `形态 ${c.src}：发射侧 TypeDict.name 不应为 null`);
    const normEmitted = emittedName.replace(/\bisize\b/g, "i64").replace(/\busize\b/g, "u64");
    assert.equal(got, normEmitted, `形态 ${c.src}：tsDictKeyOf=${got} ≠ dictCode 发射=${normEmitted}`);
    assert.equal(orig(emittedName, ["__dummy__", got]), 1, `形态 ${c.src}：tsIndexOfName 未命中下标 1`);
  }
});

test("D215：tsIndexOfName 失配与 name === null 均抛 Unrunnable（不再静默回落下标 0）", () => {
  const rt = new Runtime();
  assert.throws(() => rt.tsIndexOfName("Other", ["A", "B"]), Unrunnable, "字典名不在候选集时应抛 Unrunnable");
  assert.throws(() => rt.tsIndexOfName(null, ["A", "B"]), Unrunnable, "name === null 时应抛 Unrunnable");
  assert.equal(rt.tsIndexOfName("B", ["A", "B"]), 1, "命中候选应正常返回下标");
});

test("D217：共享兜底键失败关闭（canonicalTypeParts / tsDictKeyOf / dictName / layoutInstKey）", () => {
  const sp = { file: "d217.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 1 };
  const badArg = {
    kind: "TypeConstArg" as const,
    expr: { kind: "IdentExpr" as const, name: "UNKNOWN_CONST", span: sp },
    span: sp,
  };
  const emptyCtx = { structs: new Map(), enums: new Map(), errors: new Map() };
  assert.throws(() => canonicalTypeParts(badArg, emptyCtx), UnresolvedConstArgError, "canonicalTypeParts 不可求值常量实参应抛 UnresolvedConstArgError");
  const trailingSegTy = { kind: "TypeName" as const, path: ["Lim", "NOPE"], segArgs: [[], []], declKey: "case.a::Lim", declSegs: 1, span: sp };
  assert.throws(() => canonicalTypeParts(trailingSegTy, emptyCtx), UnresolvedConstArgError, "canonicalTypeParts 含未解析尾段的 TypeName 应抛 UnresolvedConstArgError");
  assert.throws(() => tsDictKeyOf(badArg), UnresolvedConstArgError, "tsDictKeyOf 不可求值常量实参应抛 UnresolvedConstArgError");
  const rt = new Runtime();
  assert.throws(() => rt.dictOfInst("Gn", [null], "d217:1:1"), Unrunnable, "jrt dictName 非字典/非整数实参应抛 Unrunnable");
  // layoutInstKey 扫描：不同常量实参（Gn<1> 嵌入 Outer 含 Gn<2>）不因共享键误判递归
  const parsed = parseSource(`
struct Gn<const N: i64> { d: [N]u8 }
struct Pair { a: Gn<1>, b: Gn<2> }
`, "d217_lay.jn");
  assert.deepEqual(parsed.parseErrors, []);
  const core = coreOf(parsed.inputs[0]!.ast);
  const structs = new Map(core.items.filter((it) => it.kind === "StructDecl").map((s) => [s.name, s]));
  const pairTy = { kind: "TypeName" as const, path: ["Pair"], segArgs: [[]], span: sp };
  const lay = evalLayout(pairTy, { structs, enums: new Map(), errors: new Map() });
  assert.deepEqual(lay, { size: 3, align: 1 }, "不同常量实参不应在 layoutInstKey 中碰撞");
});

// ============================================================================
// S2.3-2 Arena jrt 端到端运行期测试：b01–b04、W0307-P2 test 块、P-35 P1–P11/N19/T1–T5/T12/T12b、
// §6.3 出口释放矩阵、§6.4 ANV-1–ANV-8 反例运行级验证格、E0515-P34/P35 泛型包装
// ============================================================================

import { readFileSync as readFileSyncExec } from "node:fs";

test("Arena 基线探针 b01–b04：默认轨、@safe 失效事件(idx/gen/safeSite/safeReason)、默认轨冲突原值未改、alloc_slice_fill 负长故障", () => {
  // b01：默认轨 get()? 返回 7
  const ld1 = compile(`
struct Node { kind: i64 }
fn b01() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  val r = p.get()?
  return r.kind
}
`, "b01.jn");
  assert.equal(call(ld1, "b01"), 7n);
  assert.equal(run(ld1, "b01").kind, "pass");

  // b02：@safe 失效直访抛 ARENA_STALE_ACCESS，事件带 idx/gen/tableGen/safeSite/safeReason
  const ld2 = compile(`
struct Node { kind: i64 }
@safe("测试探针")
fn b02() -> i64 {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  drop a
  return p.kind
}
`, "b02.jn");
  const r2 = run(ld2, "b02");
  assert.equal(r2.kind, "fault");
  assert.equal(r2.fault, "ARENA_STALE_ACCESS");
  assert.ok(ld2.rt.arenaFaultEvents.length >= 1);
  const ev2 = ld2.rt.arenaFaultEvents[ld2.rt.arenaFaultEvents.length - 1]!;
  assert.equal(ev2.fault, "ARENA_STALE_ACCESS");
  assert.equal(ev2.idx, 0);
  assert.equal(ev2.gen, 0);
  assert.equal(ev2.tableGen, 1);
  assert.equal(ev2.reason, "stale_gen");
  assert.ok(ev2.safeSite !== null && ev2.safeSite.includes("b02.jn"));
  assert.equal(ev2.safeReason, "测试探针");

  // b03：默认轨冲突返回 Err(ArenaError.Borrowed)，原值未改
  const ld3 = compile(`
struct Node { kind: i64 }
fn b03() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val r = p.get()?
  val hit: i64 = p.set(Node { kind: 2 }) catch e {
    if e is ArenaError.Borrowed { 10 } else { -1 }
  }
  return hit + r.kind
}
`, "b03.jn");
  assert.equal(call(ld3, "b03"), 11n);
  assert.equal(run(ld3, "b03").kind, "pass");

  // b04：alloc_slice_fill 负长度先于分配抛 BAD_LENGTH（G-37 统一故障）
  const ld4 = compile(`
fn b04() -> i64 {
  val a = BumpArena.new(64)
  val s = a.alloc_slice_fill(-1, 0)
  return s.len()
}
`, "b04.jn");
  const r4 = run(ld4, "b04");
  assert.equal(r4.kind, "fault");
  assert.equal(r4.fault, "BAD_LENGTH");
});

test("Arena W0307-P2 原 test 块直接运行（Q1 A5(i)-B）：ld.tests 断言 ro.len() == 4 干净通过", () => {
  const wPath = join(compilerDir, "tests", "spec_corpus", "W0307", "W0307-P2.jn");
  const src = readFileSyncExec(wPath, "utf8");
  const parsed = parseSource(src, wPath);
  assert.deepEqual(parsed.parseErrors, []);
  const ld = load(parsed.inputs);
  assert.deepEqual(ld.unsupported, []);
  assert.equal(ld.tests.length, 1, "W0307-P2 应保留原 test 块");
  assert.equal(ld.tests[0]!.name, "used safe in test block");
  const out = runOne(ld, ld.tests[0]!.name, ld.tests[0]!.fn);
  assert.equal(out.kind, "pass", out.detail);
  assert.equal(call(ld, "check_safe_narrow_len"), 4n);
});

test("Arena P-35 §5 P1–P11 与 N19（cx03）：端到端值、错误与故障断言", () => {
  const ld = compile(`
struct Node {
  kind: i64
  inferred: i64
  opt: i64?
}

impl Node {
  fn score(self) -> i64 { return self.kind + self.inferred }
  fn bump(mut self) -> void { self.inferred = self.inferred + 1 }
  fn get(self, d: i64) -> i64 { return self.kind + d }
  fn eq(self, other: Node) -> bool { return self.kind == other.kind }
}

trait Reader {
  fn read_kind(self) -> i64
}

struct Holder { p: arena Node }
impl Reader for Holder {
  @safe("测试 P6/T5 经 dyn 擦除访问失效指针")
  fn read_kind(self) -> i64 { return self.p.kind }
}

fn read_n(n: Node) -> i64 { return n.kind }
fn inc_i64(mut x: i64) -> void { x = x + 1 }
fn inc_node(mut n: Node) -> void { n.kind = n.kind + 10 }

// P1 + P2 + P5 + P8：分配、切片/子串、C15 判等、默认轨读写与降级
fn p1_p2_p5_p8() -> i64 ! ArenaError {
  val a = BumpArena.new(128)
  val p: arena(mut) Node = new arena(a) Node { kind: 10, inferred: 1, opt: 5 }
  val ro: arena Node = p
  if !(p == ro) { return -1 }
  val s_str: arena str = a.alloc_str("abcdef")
  val sub_str: arena str = s_str[1..4]
  val sv: str = sub_str.get()?
  if sv.len() != 3 || sub_str.len() != 3 { return -2 }
  val empty: arena(mut) []i64 = a.empty_slice()
  if empty == null || empty.len() != 0 { return -3 }
  val nums: arena(mut) []i64 = a.alloc_slice_fill(3, 4)
  val m = nums.get_mut()?
  m[1] = 20
  inc_i64(mut m[2])
  val sum_m: i64 = m[0] + m[1] + m[2]
  drop m
  p.get_mut()?.kind = 15
  val v1 = p.get()?
  val r_val: i64 = v1.kind + sum_m
  drop v1
  drop sv
  drop a
  if !(p == null) || !(empty == null) { return -4 }
  return r_val
}

// P3：@safe 六类写、四类读借、单字段读、for、闭包 mut 捕获与调用级立即释放
@safe("P3 全部直访形态")
fn p3_safe_all() -> i64 {
  val a = BumpArena.new(128)
  val p: arena(mut) Node = new arena(a) Node { kind: 2, inferred: 3, opt: 9 }
  val s: arena(mut) []Node = a.alloc_slice_fill(2, Node { kind: 1, inferred: 0, opt: null })
  // 先后调用只读与可写方法（真正同语句调用级立即释放由下方 V7 独立用例锁定）
  val c0: i64 = p.score()
  p.bump()
  val c1: i64 = (*p).score()
  inc_node(mut *p)
  inc_i64(mut p.inferred)
  s[0].kind = 5
  inc_i64(mut s[1].kind)
  if true {
    val f = fn[mut x = p.inferred]() -> void { x = x + 10 }
    f()
  }
  var acc: i64 = c0 + c1 + p.kind + p.inferred + read_n(*p)
  for x in s { acc = acc + x.kind }
  return acc
}

// P6：dyn + 闭包 + typeid，销毁一域后触发 ARENA_STALE_ACCESS
fn p6_dyn_stale() -> i64 {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 33, inferred: 0, opt: null }
  val _tid = typeid<Holder>()
  val h: heap dyn Reader = new heap Holder { p: p }
  val run_h = fn[h]() -> i64 { return h.read_kind() }
  drop a
  return run_h()
}

// P7：get_opt() 冲突与失效均返回 null 且无故障（M10）
fn p7_get_opt() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7, inferred: 0, opt: null }
  val g = p.get_mut()?
  val hit_conflict: bool = p.get_opt() == null
  drop g
  val ok_v: i64 = if p.get_opt() is some(v) { v.kind } else { -1 }
  drop a
  val hit_stale: bool = p.get_opt() == null
  if hit_conflict && ok_v == 7 && hit_stale { return 1 }
  return 0
}

// P10 (cx02)：三类默认轨冲突均返 ArenaError.Borrowed 且原值未改
fn p10_cx02() -> i64 ! ArenaError {
  val a = BumpArena.new(128)
  val p: arena(mut) Node = new arena(a) Node { kind: 10, inferred: 0, opt: null }
  // 1) active_reads 挡 set()
  val r = p.get()?
  val e1: i64 = p.set(Node { kind: 99, inferred: 0, opt: null }) catch e {
    if e is ArenaError.Borrowed { 1 } else { -1 }
  }
  val orig1: i64 = r.kind
  drop r
  // 2) active_muts 挡 get()
  val g = p.get_mut()?
  val e2: Node = p.get() catch e {
    if e is ArenaError.Borrowed { Node { kind: 2, inferred: 0, opt: null } } else { Node { kind: -2, inferred: 0, opt: null } }
  }
  drop g
  // 3) active_slice_reads 挡 s.at(1).set()
  val s: arena(mut) []i64 = a.alloc_slice_fill(4, 5)
  val sub = s[0..2]
  val sv = sub.get()?
  val e3: i64 = s.at(1).set(999) catch e {
    if e is ArenaError.Borrowed { 3 } else { -3 }
  }
  val orig3: i64 = sv[1]
  drop sv
  return e1 * 1000 + orig1 * 100 + e2.kind * 10 + e3 + orig3
}

// P11：同名遮蔽 p.eq(q)（身份）vs (*p).eq(*q)（值）及 (*p).get(5) 显式消歧
@safe("P11 解引用消歧")
fn p11_disambig() -> i64 {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 10, inferred: 0, opt: null }
  val q: arena Node = new arena(a) Node { kind: 10, inferred: 0, opt: null }
  val id_eq: bool = p.eq(q)
  val val_eq: bool = (*p).eq(*q)
  val g_val: i64 = (*p).get(5)
  if !id_eq && val_eq && g_val == 15 { return 1 }
  return 0
}

// N19 (cx03)：别名指针写冲突在 get_mut 存活期间返回 ArenaError.Borrowed，g.opt 保持原值非 null
fn n19_cx03() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1, inferred: 0, opt: 42 }
  val q: arena(mut) Node = p
  val g = p.get_mut()?
  val blocked: i64 = q.set(Node { kind: 2, inferred: 0, opt: null }) catch e {
    if e is ArenaError.Borrowed { 100 } else { -1 }
  }
  val kept: i64 = g.opt ?? -999
  return blocked + kept
}
`, "p35_suite.jn");

  assert.equal(call(ld, "p1_p2_p5_p8"), 44n); // 15 + (4 + 20 + 5) = 44
  assert.equal(run(ld, "p1_p2_p5_p8").kind, "pass");
  // p3: c0=5, bump->inf=4, c1=6, inc_node->kind=12, inc_i64->inf=5, f()->inf=15, read_n=12, s[0]=5, s[1]=2 => 5+6+12+15+12+5+2 = 57
  assert.equal(call(ld, "p3_safe_all"), 57n);
  assert.equal(run(ld, "p3_safe_all").kind, "pass");
  const r6 = run(ld, "p6_dyn_stale");
  assert.equal(r6.kind, "fault");
  assert.equal(r6.fault, "ARENA_STALE_ACCESS");
  assert.equal(call(ld, "p7_get_opt"), 1n);
  assert.equal(call(ld, "p10_cx02"), 2028n); // 1*1000 + 10*100 + 2*10 + 3 + 5 = 2028
  assert.equal(call(ld, "p11_disambig"), 1n);
  assert.equal(call(ld, "n19_cx03"), 142n);
  assert.equal(run(ld, "n19_cx03").kind, "pass");
});

test("Arena P-35 §4.1 T1–T5、T12(cx01)、T12b 与 E0515-P34/P35 泛型包装实测（T6 gc / T7 @tls static 跳过）", () => {
  const ld = compile(`
struct Node { kind: i64 }
struct Doc { arena: BumpArena, root: arena(mut) Node }

fn swap_doc<T>(mut dst: T, own src: T) -> void {
  dst = own src
}

// T1 (D244)：泛型 replace 重建宿主，旧指针在默认轨得 Invalid、@safe 报 ARENA_STALE_ACCESS
fn t1_default() -> i64 {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  var d = Doc { arena: own a, root: p }
  val old_p: arena Node = d.root
  swap_doc<Doc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  val res: Node = old_p.get() catch e {
    if e is ArenaError.Invalid { Node { kind: 42 } } else { Node { kind: -1 } }
  }
  return res.kind
}

@safe("T1 @safe 失效")
fn t1_safe() -> i64 {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 7 }
  var d = Doc { arena: own a, root: p }
  val old_p: arena Node = d.root
  swap_doc<Doc>(mut d, own Doc { arena: BumpArena.new(64), root: null })
  return old_p.kind
}

// T2：peek(mut self) 重建宿主使原域延迟释放，之后 *old_s 报 ARENA_STALE_ACCESS
struct TextDoc { arena: BumpArena, text: arena str }
impl TextDoc {
  @safe("T2 重建宿主后访问旧 arena str")
  fn peek(mut self) -> isize {
    val old_s = self.text
    self.arena = BumpArena.new(64)
    val sv = *old_s
    return sv.len()
  }
}
fn t2_rebuild() -> isize {
  val a = BumpArena.new(64)
  val s = a.alloc_str("abc")
  var d = TextDoc { arena: own a, text: s }
  return d.peek()
}

// T3：fn[mut a] 闭包重绑 a，旧指针报 ARENA_STALE_ACCESS
@safe("T3 闭包重绑")
fn t3_closure_rebind() -> i64 {
  var a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  val f = fn[mut a]() -> void { a = BumpArena.new(64) }
  f()
  return p.kind
}

// T4：copy 捕获闭包在 drop a 后调用报 ARENA_STALE_ACCESS
@safe("T4 闭包 copy 捕获失效")
fn t4_closure_copy() -> i64 {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 9 }
  val f = fn[p]() -> i64 {
    @safe("T4 内层")
    return p.kind
  }
  drop a
  return f()
}

// T12 (cx01) + T12b：回调重建宿主延迟释放无 UAF；回调写同对象报 RBV/Borrowed，写不同对象放行
fn invoke_with_doc(mut d: Doc, cb: fn(mut Doc) -> i64) -> i64 {
  return cb(mut d)
}

fn t12_cx01_safe() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 11 }
  var d = Doc { arena: own a, root: p }
  val r = d.root.get()?
  val rebuild = fn(mut doc: Doc) -> i64 {
    doc.arena = BumpArena.new(64)
    return 1
  }
  val _k = invoke_with_doc(mut d, rebuild)
  // 旧读者 r 仍读到完好值 11（延迟释放无 UAF）
  val alive_val: i64 = r.kind
  if alive_val != 11 { return -1 }
  // 再访问旧指针：失效报 ARENA_STALE_ACCESS
  @safe("T12 延迟释放后新访报失效")
  return d.root.kind
}

fn t12b_same_obj_safe() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val r = p.get()?
  val cb = fn[p]() -> void {
    @safe("T12b 回调写同对象冲突")
    p.kind = 99
  }
  cb()
  return r.kind
}

fn t12b_diff_obj_ok() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 5 }
  val q: arena(mut) Node = new arena(a) Node { kind: 6 }
  val r = p.get()?
  val cb = fn[q]() -> void {
    @safe("T12b 回调写同域不同对象放行")
    q.kind = 60
  }
  cb()
  @safe("读 q")
  return r.kind + q.kind
}

// E0515-P34 / E0515-P35 泛型辅助函数非泛型包装实测
fn put_int<T: Int>(a: BumpArena, x: T) -> arena T {
  val _s: arena(mut) []T = a.alloc_slice_fill(2, x)
  return new arena(a) x
}
fn copy_and_fill<T: ArenaStorable>(a: BumpArena, x: T) -> isize {
  val y: T = x
  val z: T = x
  val s: arena(mut) []T = a.alloc_slice_fill(2, y)
  val s2: arena(mut) []T = a.alloc_slice_fill(1, z)
  return s.len() + s2.len()
}
fn run_p34_p35() -> i64 ! ArenaError {
  val a = BumpArena.new(128)
  val pi: arena i64 = put_int<i64>(a, 88)
  val v: i64 = pi.get()?
  val n: isize = copy_and_fill<i64>(a, 7)
  return v + n
}
`, "p35_t1_t12.jn");

  assert.equal(call(ld, "t1_default"), 42n);
  assert.equal(run(ld, "t1_safe").fault, "ARENA_STALE_ACCESS");
  assert.equal(run(ld, "t2_rebuild").fault, "ARENA_STALE_ACCESS");
  assert.equal(run(ld, "t3_closure_rebind").fault, "ARENA_STALE_ACCESS");
  assert.equal(run(ld, "t4_closure_copy").fault, "ARENA_STALE_ACCESS");
  assert.equal(run(ld, "t12_cx01_safe").fault, "ARENA_STALE_ACCESS");
  assert.equal(run(ld, "t12b_same_obj_safe").fault, "RUNTIME_BORROW_VIOLATION");
  assert.equal(call(ld, "t12b_diff_obj_ok"), 65n);
  assert.equal(run(ld, "t12b_diff_obj_ok").kind, "pass");
  assert.equal(call(ld, "run_p34_p35"), 91n);
  assert.equal(run(ld, "run_p34_p35").kind, "pass");
});

test("Arena §6.3 出口释放矩阵：全部持有形态 × 全部控制流出口，出口后侧表清空且 KR 归零无泄漏", () => {
  const ld = compile(`
struct Node { kind: i64 }
error MyErr { Boom }
impl Node { fn score(self) -> i64 { return self.kind } }
fn read_n(n: Node) -> i64 { return n.kind }
fn touch_n(mut n: Node) -> void { n.kind = n.kind + 1 }

fn fail_now() -> i64 ! MyErr { raise MyErr.Boom }
fn may_null() -> i64? { return null }

fn exit_return(p: arena(mut) Node) -> i64 ! ArenaError {
  val r = p.get()?
  return r.kind
}

fn exit_propagate(p: arena(mut) Node) -> i64 ! MyErr {
  val _r = p.get() catch _ { return -1 }
  val x = fail_now()?
  return x
}

fn exit_diverge(p: arena(mut) Node) -> i64 ! ArenaError {
  val r = p.get()?
  val _x = may_null() ?? return r.kind
  return 0
}

@safe("exit_matrix for 与直访")
fn exit_matrix() -> i64 ! ArenaError {
  val a = BumpArena.new(256)
  val p: arena(mut) Node = new arena(a) Node { kind: 10 }
  val s: arena(mut) []i64 = a.alloc_slice_fill(3, 5)
  var sum: i64 = 0

  // 1) 块尾出口 + val r / val g / val m / val v
  if true {
    val r = p.get()?
    sum = sum + r.kind
  }
  p.set(Node { kind: 11 })?
  if true {
    val g = p.get_mut()?
    g.kind = 12
  }
  p.set(Node { kind: 13 })?
  if true {
    val m = s.get_mut()?
    m[0] = 6
  }
  s.at(0).set(7)?

  // 2) return / ? / raise / catch / ?? return 出口
  sum = sum + exit_return(p)?
  p.set(Node { kind: 14 })?
  val _e = exit_propagate(p) catch _ { 1 }
  p.set(Node { kind: 15 })?
  sum = sum + exit_diverge(p)?
  p.set(Node { kind: 16 })?

  // 3) 带标号 break / continue 出口（含 for x in s 与局部借用）
  :outer for i in 0..3 {
    val r = p.get()?
    if i == 0 {
      sum = sum + r.kind
      continue :outer
    }
    for x in s {
      if x == 7 { break :outer }
    }
  }
  p.set(Node { kind: 17 })?
  s.at(0).set(8)?

  // 4) if is / while is / match / guard is 守卫移交出口
  if s.get_opt() is some(sv) {
    sum = sum + sv[0]
  }
  s.at(0).set(9)?
  val matched: i64 = match s.get() {
    ok(sv) -> sv[0]
    err(_) -> -1
  }
  sum = sum + matched
  s.at(0).set(10)?
  if true {
    guard s.get_opt() is some(sv) else { return -99 }
    sum = sum + sv[0]
  }
  s.at(0).set(11)?

  // 5) 调用级借用 + 位置调用 + 闭包 mut 捕获 + drop + 覆写
  sum = sum + read_n(p.get()?) + p.get()?.score()
  p.set(Node { kind: 18 })?
  p.get_mut()?.kind = 19
  p.set(Node { kind: 20 })?
  if true {
    @safe("调用级 mut")
    touch_n(mut *p)
    @safe("闭包 mut 捕获")
    val f = fn[mut x = p.kind]() -> void { x = x + 1 }
    f()
  }
  p.set(Node { kind: 21 })?

  // 6) own a 移交与显式 drop（全部 KR 已归零，a 立即释放非 Pending）
  val a2 = own a
  drop a2
  return sum
}
`, "exit_matrix.jn");

  const r = run(ld, "exit_matrix");
  assert.equal(r.kind, "pass", r.detail);
  assert.equal(call(ld, "exit_matrix"), 10n + 13n + 15n + 16n + 8n + 9n + 10n + 17n + 17n);
  // 确认表项 0 已立即 Free（而非 Pending），证明 KR 彻底归零
  const entry0 = (ld.rt as unknown as { atab: { getEntryForTest(i: number): { state: string; borrow: number } | undefined } }).atab.getEntryForTest(0);
  assert.equal(entry0?.state, "Free");
  assert.equal(entry0?.borrow, 0);
});

test("Arena §6.4 反例运行级验证格 ANV-1～ANV-8（绕过静态检查直入 jrt）", () => {
  // ANV-1 (E0322)：局部 BumpArena 未移出返回胖指针 → 默认 Invalid，@safe ARENA_STALE_ACCESS
  {
    const ld = compile(`
struct Node { kind: i64 }
fn leak_ptr() -> arena Node {
  val a = BumpArena.new(64)
  return new arena(a) Node { kind: 1 }
}
fn anv1_def() -> i64 {
  val p = leak_ptr()
  val r = p.get() catch e { if e is ArenaError.Invalid { Node { kind: 9 } } else { Node { kind: -1 } } }
  return r.kind
}
@safe("ANV-1")
fn anv1_safe() -> i64 {
  val p = leak_ptr()
  return p.kind
}
`, "anv1.jn");
    assert.equal(call(ld, "anv1_def"), 9n);
    assert.equal(run(ld, "anv1_safe").fault, "ARENA_STALE_ACCESS");
  }

  // ANV-2 (E0328)：视图逃出函数后销毁域再读 → Violation("UAF")
  {
    const ld = compile(`
fn escape_view(s: arena str) -> str ! ArenaError {
  val sv: str = s.get()?
  return sv
}
fn anv2() -> isize ! ArenaError {
  val a = BumpArena.new(64)
  val s = a.alloc_str("boom")
  val sv = escape_view(s)?
  drop a
  return sv.len()
}
`, "anv2.jn");
    const r = run(ld, "anv2");
    assert.equal(r.kind, "violation", r.detail);
    assert.match(r.detail, /UAF/);
  }

  // ANV-3 (E0345 窄化禁令)：@safe 下别名置 null 导致返回 null 进 i64 报 TypeConfusion；对比 get_mut 拦下别名写
  {
    const ld = compile(`
struct Node { opt: i64? }
@safe("ANV-3")
fn clear_opt(q: arena(mut) Node) -> void { q.opt = null }
@safe("ANV-3 强制窄化")
fn anv3_bad() -> i64 {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { opt: 7 }
  if p.opt != null {
    clear_opt(p)
    return p.opt + 1
  }
  return 0
}
fn anv3_guarded() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { opt: 7 }
  val g = p.get_mut()?
  val hit: i64 = p.set(Node { opt: null }) catch e { if e is ArenaError.Borrowed { 1 } else { -1 } }
  return hit + (g.opt ?? -99)
}
`, "anv3.jn");
    assert.equal(run(ld, "anv3_bad").kind, "illtyped");
    assert.equal(call(ld, "anv3_guarded"), 8n);
  }

  // ANV-4 (E0324)：绕过只读权限写入在无借用时放行（静态独占），有活跃借用仍触发 RBV
  {
    const ld = compile(`
struct Node { kind: i64 }
@safe("ANV-4")
fn anv4_unborrowed() -> i64 {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  p.kind = 2
  return p.kind
}
@safe("ANV-4 冲突")
fn anv4_borrowed() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  val r = p.get()?
  p.kind = 2
  return r.kind
}
`, "anv4.jn");
    assert.equal(call(ld, "anv4_unborrowed"), 2n);
    assert.equal(run(ld, "anv4_borrowed").fault, "RUNTIME_BORROW_VIOLATION");
  }

  // ANV-5 (E0202)：val r = p.get()? 存活时 drop a → Pending 延迟释放，r 仍完好，新访得 Invalid，出口补释无泄漏
  {
    const ld = compile(`
struct Node { kind: i64 }
fn anv5() -> i64 ! ArenaError {
  val a = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 42 }
  val r = p.get()?
  drop a
  val stale: Node = p.get() catch e { if e is ArenaError.Invalid { Node { kind: 100 } } else { Node { kind: -1 } } }
  return r.kind + stale.kind
}
`, "anv5.jn");
    assert.equal(call(ld, "anv5"), 142n);
    assert.equal(run(ld, "anv5").kind, "pass");
  }

  // ANV-6 (E0211)：复制 BumpArena 两次先后析构 → DOUBLE_DROP
  {
    const ld = compile(`
fn anv6() -> i64 {
  val a = BumpArena.new(64)
  val b = a
  drop a
  drop b
  return 0
}
`, "anv6.jn");
    const r = run(ld, "anv6");
    assert.equal(r.kind, "violation", r.detail);
    assert.match(r.detail, /DOUBLE_DROP/);
  }

  // ANV-7 (E0329)：无 @safe 直接访问失效指针 → ARENA_STALE_ACCESS 且 safeSite === null
  {
    const ld = compile(`
struct Node { kind: i64 }
fn anv7() -> i64 {
  val a = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 1 }
  drop a
  return p.kind
}
`, "anv7.jn");
    const r = run(ld, "anv7");
    assert.equal(r.kind, "fault");
    assert.equal(r.fault, "ARENA_STALE_ACCESS");
    const ev = ld.rt.arenaFaultEvents[ld.rt.arenaFaultEvents.length - 1]!;
    assert.equal(ev.safeSite, null);
    assert.equal(ev.safeReason, null);
  }

  // ANV-8 (E0216)：对 arena E 直接模式匹配 is E.A(k) → matchAt 不脱壳 ArenaPtrV，返回 0 不读已释块内存
  {
    const ld = compile(`
enum E { A(i64), B }
fn anv8() -> i64 {
  val a = BumpArena.new(64)
  val p: arena E = new arena(a) E.A(5)
  drop a
  if p is E.A(k) { return k }
  return 0
}
`, "anv8.jn");
    assert.equal(call(ld, "anv8"), 0n);
    assert.equal(run(ld, "anv8").kind, "pass");
  }

  // ANV-9 (E0327 / E0515 非 ArenaStorable 入域)：绕过静态检查向 BumpArena 写入含 String 的结构体，drop a 不调析构钩子 → 稳定触发 LEAK
  {
    const ld = compile(`
struct Bad { name: String }
fn anv9() -> i64 {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Bad = new arena(a) Bad { name: String.from_str("leak") }
  drop a
  return if p == null { 1 } else { 0 }
}
`, "anv9.jn");
    const r = run(ld, "anv9");
    assert.equal(r.kind, "leak", r.detail);
  }

  // ANV-10 (E0325 整段可写切片 + 活跃读借用冲突)：for x in s 迭代期间经 @safe 改写切片元素触发 RUNTIME_BORROW_VIOLATION
  {
    const ld = compile(`
struct Node { kind: i64 }
@safe("ANV-10")
fn anv10() -> i64 {
  var a: BumpArena = BumpArena.new(128)
  val s: arena(mut) []Node = a.alloc_slice_fill(2, Node { kind: 3 })
  var acc: i64 = 0
  for x in s {
    s[0].kind = 9
    acc = acc + x.kind
  }
  return acc
}
`, "anv10.jn");
    const r = run(ld, "anv10");
    assert.equal(r.kind, "fault", r.detail);
    assert.equal(r.fault, "RUNTIME_BORROW_VIOLATION");
  }
});

test("Arena 别名类型 + @safe 跨模块等价可读正例运行级验证（回应 S2.3-2a 验收告知 #4）", () => {
  const ld = compile(`
struct Node { kind: i64 }
type MutNodePtr = arena(mut) Node
type RoNodePtr = arena Node

@safe("别名指针直访验证")
fn read_alias(p: RoNodePtr) -> i64 {
  return p.kind
}

fn run_alias_safe() -> i64 ! ArenaError {
  var a: BumpArena = BumpArena.new(128)
  val p: MutNodePtr = new arena(a) Node { kind: 21 }
  p.get_mut()?.kind = 42
  return read_alias(p)
}
`, "arena_alias_safe.jn");
  const r = run(ld, "run_alias_safe");
  assert.equal(r.kind, "pass", r.detail);
  assert.equal(call(ld, "run_alias_safe"), 42n);
});

test("Arena 返工补锁 V6（复制位界线不挂只读借用）与 V7（同语句调用级守卫返回即释放）", () => {
  const ld = compile(`
struct Node { kind: i64 }
struct Wrap { n: Node }

impl Node {
  fn score(self) -> i64 { return self.kind }
  fn bump(mut self) -> i64 {
    self.kind = self.kind + 1
    return self.kind
  }
}

fn rd(n: Node) -> i64 { return n.kind }
fn inc(mut x: i64) -> i64 {
  x = x + 10
  return x
}

// V6-a：@safe 下 val v: Node = *p 为复制位，复制后不持 active_reads，随后同对象直写成功
@safe("V6-a *p 复制位后写")
fn v6_safe_copy_then_write() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val v: Node = *p
  p.kind = 5
  return v.kind * 10 + p.kind
}

// V6-b：@safe fn 返回 *p 为复制位，返回后调用方同对象 set 成功
@safe("V6-b return *p 复制位")
fn ret_deref(p: arena Node) -> Node { return *p }

fn v6_return_deref_then_write() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 4 }
  val n: Node = ret_deref(p)
  p.set(Node { kind: 8 })?
  return n.kind * 10 + p.get()?.kind
}

// V6-c：默认轨结构体字段构造位 Wrap { n: p.get()? } 为复制位，随后 set 成功
fn v6_struct_field_copy_then_write() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 2 }
  val w: Wrap = Wrap { n: p.get()? }
  p.set(Node { kind: 6 })?
  return w.n.kind * 10 + p.get()?.kind
}

// V6-d：默认轨 ?? 右侧 o ?? p.get()? 为复制位，随后 set 成功
fn v6_coalesce_copy_then_write() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 3 }
  val o: Node? = null
  val n: Node = o ?? p.get()?
  p.set(Node { kind: 7 })?
  return n.kind * 10 + p.get()?.kind
}

// V6-e：@safe 切片元素复制位 val elem: Node = s[0]，随后 s[0].kind 写成功
@safe("V6-e s[0] 复制位后写")
fn v6_safe_slice_elem_copy_then_write() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []Node = a.alloc_slice_fill(2, Node { kind: 9 })
  val elem: Node = s[0]
  s[0].kind = 4
  return elem.kind * 10 + s[0].kind
}

// V7-a：同语句先只读方法调用 p.score()、后可写方法调用 p.bump()，调用级守卫返回即释放无假冲突
@safe("V7-a 同语句只读方法 + mut self 方法")
fn v7_same_stmt_method() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val c: i64 = p.score() + p.bump()
  return c * 10 + p.kind
}

// V7-b：同语句先只读实参 rd(*p)、后可变实参 inc(mut p.kind)，调用级守卫返回即释放无假冲突
@safe("V7-b 同语句只读实参 + mut 实参")
fn v7_same_stmt_args() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val c: i64 = rd(*p) + inc(mut p.kind)
  return c * 100 + p.kind
}

// V7-c：同语句显式解引用 (*p).score() + (*p).bump()
@safe("V7-c 同语句 (*p) 只读方法 + mut self 方法")
fn v7_same_stmt_deref_method() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val c: i64 = (*p).score() + (*p).bump()
  return c * 10 + p.kind
}

// V7-d：同语句默认轨链式只读调用 p.get()?.score() + @safe 可写调用 p.bump()
@safe("V7-d 同语句 p.get()?.score() + p.bump()")
fn v7_same_stmt_get_then_bump() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val p: arena(mut) Node = new arena(a) Node { kind: 1 }
  val c: i64 = p.get()?.score() + p.bump()
  return c * 10 + p.kind
}
`, "p35_v6_v7_lock.jn");

  assert.equal(call(ld, "v6_safe_copy_then_write"), 15n);
  assert.equal(run(ld, "v6_safe_copy_then_write").kind, "pass");
  assert.equal(call(ld, "v6_return_deref_then_write"), 48n);
  assert.equal(run(ld, "v6_return_deref_then_write").kind, "pass");
  assert.equal(call(ld, "v6_struct_field_copy_then_write"), 26n);
  assert.equal(run(ld, "v6_struct_field_copy_then_write").kind, "pass");
  assert.equal(call(ld, "v6_coalesce_copy_then_write"), 37n);
  assert.equal(run(ld, "v6_coalesce_copy_then_write").kind, "pass");
  assert.equal(call(ld, "v6_safe_slice_elem_copy_then_write"), 94n);
  assert.equal(run(ld, "v6_safe_slice_elem_copy_then_write").kind, "pass");

  assert.equal(call(ld, "v7_same_stmt_method"), 32n);
  assert.equal(run(ld, "v7_same_stmt_method").kind, "pass");
  assert.equal(call(ld, "v7_same_stmt_args"), 1211n);
  assert.equal(run(ld, "v7_same_stmt_args").kind, "pass");
  assert.equal(call(ld, "v7_same_stmt_deref_method"), 32n);
  assert.equal(run(ld, "v7_same_stmt_deref_method").kind, "pass");
  assert.equal(call(ld, "v7_same_stmt_get_then_bump"), 32n);
  assert.equal(run(ld, "v7_same_stmt_get_then_bump").kind, "pass");
});

test("D268：.jn 用户顶层 fn assert 执行用户函数体（s5 同构触发 INDEX_OUT_OF_BOUNDS），不再静默改调内建断言", () => {
  const ld = compile(`
fn assert(c: bool) -> void {
  val x: [1]i64 = [1]
  val i: isize = 5
  val y: i64 = x[i]
}
fn run() -> i64 {
  assert(true)
  return 1
}
`, "d268_s5_user_assert.jn");
  const r = run(ld, "run");
  assert.equal(r.kind, "fault");
  assert.match(r.detail, /INDEX_OUT_OF_BOUNDS/);
});

test("D268：.jni 测试区可见用户 pub fn assert 时按用户声明解析并执行用户函数体（内建让位）", () => {
  const jni = parseSource(
    "```jenny_decl\nmodule d268_mod\n\npub fn assert(x: i64) -> i64\n```\n\n```jenny_test\nassert(41) => 42\n\ntest \"shadow_ok\" {\n  val r: i64 = assert(41)\n  if r != 42 {\n    val a: [1]i64 = [0]\n    val i: isize = 5\n    val _x: i64 = a[i]\n  }\n}\n\ntest \"shadow_fault\" {\n  val _r: i64 = assert(99)\n}\n```\n",
    "d268_mod.jni",
  );
  const jn = parseSource(
    "module d268_mod\n\npub fn assert(x: i64) -> i64 {\n  if x > 50 {\n    val a: [1]i64 = [0]\n    val i: isize = 5\n    return a[i]\n  }\n  return x + 1\n}\n",
    "d268_mod.jn",
  );
  assert.deepEqual(jni.parseErrors, []);
  assert.deepEqual(jn.parseErrors, []);
  const ld = load([...jni.inputs, ...jn.inputs]);
  assert.deepEqual(ld.unsupported, []);
  const outs = ld.tests.map((t) => runOne(ld, t.name, t.fn));
  assert.equal(outs.length, 3);
  assert.equal(outs[0]!.kind, "pass");
  assert.equal(outs[1]!.name, "shadow_ok");
  assert.equal(outs[1]!.kind, "pass");
  assert.equal(outs[2]!.name, "shadow_fault");
  assert.equal(outs[2]!.kind, "fault");
  assert.match(outs[2]!.detail, /INDEX_OUT_OF_BOUNDS/);
});

test("D268：检查器在用户 pub fn assert 遮蔽测试区时按用户签名检查实参（传 bool 报 E0345 而非套内建规则）", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_d268_shadow_"));
  try {
    const jniOk = join(dir, "ok.jni");
    const jnOk = join(dir, "ok.jn");
    writeFileSync(
      jniOk,
      "```jenny_decl\nmodule ok\n\npub fn assert(x: i64) -> i64\n```\n\n```jenny_test\ntest \"user_sig_ok\" {\n  val r: i64 = assert(41)\n}\n```\n",
      "utf8",
    );
    writeFileSync(jnOk, "module ok\n\npub fn assert(x: i64) -> i64 { return x + 1 }\n", "utf8");
    const rOk = checkFile(jniOk, false);
    assert.equal(rOk.errors, 0, "测试区按用户 pub fn assert(i64) 签名调用应零错误");

    const jniBad = join(dir, "bad.jni");
    const jnBad = join(dir, "bad.jn");
    writeFileSync(
      jniBad,
      "```jenny_decl\nmodule bad\n\npub fn assert(x: i64) -> i64\n```\n\n```jenny_test\ntest \"user_sig_bad_bool\" {\n  val r: i64 = assert(true)\n}\n```\n",
      "utf8",
    );
    writeFileSync(jnBad, "module bad\n\npub fn assert(x: i64) -> i64 { return x + 1 }\n", "utf8");
    const rBad = checkFile(jniBad, false);
    const badCodes = rBad.current.segs.flatMap((s) => s.diagnostics).map((d) => d.code);
    assert.ok(badCodes.some((c) => c?.startsWith("E0345")), `遮蔽后传 bool 应按用户签名报 E0345，实际：${badCodes.join(", ")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D268 返工 R1：配对 .jn 的私有 fn assert 不得泄漏到 .jni 测试区（a5e / a5c 同构锁：测试区走内建、.jn 内仍走私有函数）", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny_d268_r1_priv_"));
  try {
    // 1) a5e 同构：.jn 私有 fn assert(x: i64) -> i64，.jni jenny_decl 未声明 assert，jenny_test 调 assert(true)
    const jniE = join(dir, "case_e.jni");
    const jnE = join(dir, "case_e.jn");
    const jniESrc =
      "```jenny_decl\nmodule case_e\n\npub fn run() -> i64\n```\n\n```jenny_test\ntest \"private_user_assert_sig\" {\n  assert(true)\n}\n```\n";
    const jnESrc = "module case_e\n\nfn assert(x: i64) -> i64 { return x + 40 }\npub fn run() -> i64 { return assert(2) }\n";
    writeFileSync(jniE, jniESrc, "utf8");
    writeFileSync(jnE, jnESrc, "utf8");
    assert.equal(checkFile(jniE, false).errors, 0, "a5e 同构：测试区看不到私有 assert，按内建 bool 过检");
    const pJniE = parseSource(jniESrc, jniE);
    const pJnE = parseSource(jnESrc, jnE);
    assert.deepEqual(pJniE.parseErrors, []);
    assert.deepEqual(pJnE.parseErrors, []);
    const ldE = load([...pJniE.inputs, ...pJnE.inputs]);
    assert.deepEqual(ldE.unsupported, []);
    const outE = ldE.tests.map((t) => runOne(ldE, t.name, t.fn));
    assert.equal(outE.length, 1);
    assert.equal(outE[0]!.kind, "pass", `a5e 同构：测试区 assert(true) 须走内建并 pass，实际：${outE[0]!.kind} ${outE[0]!.detail}`);
    assert.equal(call(ldE, "run"), 42n, ".jn 内部调用仍执行私有 fn assert");

    // 2) a5c 同构：.jn 私有 fn assert(c: bool) 越界故障，测试区 assert(true) 仍走内建 pass，.jn 内 run() 触发越界故障
    const jniC = join(dir, "case_c.jni");
    const jnC = join(dir, "case_c.jn");
    const jniCSrc =
      "```jenny_decl\nmodule case_c\n\npub fn run() -> i64\n```\n\n```jenny_test\ntest \"builtin_assert_here\" {\n  assert(true)\n}\n```\n";
    const jnCSrc =
      "module case_c\n\nfn assert(c: bool) -> void {\n  val x: [1]i64 = [1]\n  val i: isize = 5\n  val y: i64 = x[i]\n}\npub fn run() -> i64 {\n  assert(true)\n  return 1\n}\n";
    writeFileSync(jniC, jniCSrc, "utf8");
    writeFileSync(jnC, jnCSrc, "utf8");
    assert.equal(checkFile(jniC, false).errors, 0);
    const pJniC = parseSource(jniCSrc, jniC);
    const pJnC = parseSource(jnCSrc, jnC);
    const ldC = load([...pJniC.inputs, ...pJnC.inputs]);
    const outC = ldC.tests.map((t) => runOne(ldC, t.name, t.fn));
    assert.equal(outC.length, 1);
    assert.equal(outC[0]!.kind, "pass", `a5c 同构：测试区 assert(true) 须走内建并 pass，实际：${outC[0]!.kind} ${outC[0]!.detail}`);
    const rJnC = run(ldC, "run");
    assert.equal(rJnC.kind, "fault");
    assert.match(rJnC.detail, /INDEX_OUT_OF_BOUNDS/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("G-37 / D278 / D279：内建尺寸与下标参数统一故障规则（BAD_LENGTH / INDEX_OUT_OF_BOUNDS）与边界正例", () => {
  const checkAndCompile = (src: string, file: string, allowVnext: boolean): Loaded => {
    const dir = mkdtempSync(join(tmpdir(), "jenny_g37_"));
    try {
      const fp = join(dir, file);
      writeFileSync(fp, src, "utf8");
      const chk = checkFile(fp, allowVnext);
      assert.equal(
        chk.errors,
        0,
        `${file} 应零静态诊断，实际 ${chk.errors}：${chk.current.segs.flatMap((s) => s.diagnostics).map((d) => `${d.code}:${d.message}`).join("; ")}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return compile(src, file);
  };

  // 1) MVP 内建：Vec / []T.slice / SlotBuf / new stack 与带错误通道/可空对照
  const mvpSrc = `
fn pos_vec_with_cap() -> i64 {
  val v0: Vec<i64> = Vec.with_capacity(0)
  val v4: Vec<i64> = Vec.with_capacity(4)
  if v0.len() != 0 || v0.cap() < 0 { return -1 }
  if v4.len() != 0 || v4.cap() < 4 { return -2 }
  return v4.cap()
}
fn neg_vec_with_cap_neg() -> i64 {
  val v: Vec<i64> = Vec.with_capacity(-1)
  return v.len()
}
fn neg_vec_with_cap_huge() -> i64 {
  val v: Vec<i64> = Vec.with_capacity(5000000)
  return v.len()
}

fn pos_vec_reserve() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.reserve(0)
  v.reserve(8)
  if v.len() != 1 || v.cap() < 9 { return -1 }
  return v.cap()
}
fn pos_vec_reserve_exact() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  v.reserve(4194302)
  if v.len() != 2 || v.cap() < 4194304 { return -1 }
  return v.cap()
}
fn neg_vec_reserve_neg() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.reserve(-1)
  return v.len()
}
fn neg_vec_reserve_huge() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.reserve(5000000)
  return v.len()
}
fn neg_vec_reserve_over_cum() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  v.reserve(4194303)
  return v.len()
}

fn pos_vec_truncate() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  v.push(30)
  v.truncate(5000000)
  if v.len() != 3 { return -1 }
  v.truncate(3)
  if v.len() != 3 { return -2 }
  v.truncate(2)
  if v.len() != 2 || v[0] != 10 || v[1] != 20 { return -3 }
  v.truncate(0)
  return v.len()
}
fn neg_vec_truncate_neg() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.truncate(-1)
  return v.len()
}

fn pos_vec_insert_remove() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.insert(0, 20)
  v.insert(0, 10)
  v.insert(2, 30)
  val a: i64 = v.remove(0)
  val c: i64 = v.remove(1)
  val b: i64 = v.remove(0)
  return a * 100 + b * 10 + c
}
fn neg_vec_insert_neg() -> i64 {
  var v: Vec<String> = Vec.new()
  val s: String = String.from_str("hi")
  v.insert(-1, own s)
  return v.len()
}
fn neg_vec_insert_oob() -> i64 {
  var v: Vec<String> = Vec.new()
  val s: String = String.from_str("hi")
  v.insert(1, own s)
  return v.len()
}
fn neg_vec_remove_neg() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  return v.remove(-1)
}
fn neg_vec_remove_oob() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  return v.remove(1)
}
fn neg_vec_remove_empty() -> i64 {
  var v: Vec<i64> = Vec.new()
  return v.remove(0)
}

fn pos_slice_method() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  v.push(30)
  val s: []i64 = v.as_slice()
  val e0: []i64 = s.slice(0, 0)
  val e3: []i64 = s.slice(3, 0)
  val mid: []i64 = s.slice(1, 2)
  if e0.len() != 0 || e3.len() != 0 || mid.len() != 2 { return -1 }
  return mid[0] + mid[1]
}
fn neg_slice_neg_len() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  val s: []i64 = v.as_slice()
  val sub: []i64 = s.slice(0, -1)
  return sub.len()
}
fn neg_slice_neg_start() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  val s: []i64 = v.as_slice()
  val sub: []i64 = s.slice(-1, 1)
  return sub.len()
}
fn neg_slice_start_oob() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  val s: []i64 = v.as_slice()
  val sub: []i64 = s.slice(2, 0)
  return sub.len()
}
fn neg_slice_end_oob() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  v.push(20)
  val s: []i64 = v.as_slice()
  val sub: []i64 = s.slice(1, 2)
  return sub.len()
}

fn pos_slotbuf_new() -> i64 {
  val b0: SlotBuf<i64> = SlotBuf.new(0)
  var b2: SlotBuf<i64> = SlotBuf.new(2)
  if b0.cap() != 0 || b0.len() != 0 { return -1 }
  if b2.cap() != 2 || b2.is_occupied(-1) || b2.is_occupied(9) { return -2 }
  if b2.take(-1) != null || b2.take(9) != null { return -3 }
  val r: SlotPut<i64> = b2.put(42)
  if r is SlotPut.Placed(idx) {
    val got: i64? = b2.take(idx)
    if got is some(x) { return x }
  }
  return -4
}
fn neg_slotbuf_neg() -> i64 {
  val b: SlotBuf<i64> = SlotBuf.new(-1)
  return b.cap()
}
fn neg_slotbuf_huge() -> i64 {
  val b: SlotBuf<i64> = SlotBuf.new(5000000)
  return b.cap()
}

fn pos_new_stack_zero() -> i64 {
  val n0: isize = 0
  val s0: []i64 = new stack [n0]i64 { fill: 7 }
  val n3: isize = 3
  val s3: []i64 = new stack [n3]i64 { fill: 5 }
  return s0.len() + s3[0] + s3[2]
}
fn neg_new_stack_neg() -> i64 {
  val n: isize = -1
  val s: []i64 = new stack [n]i64 { fill: 0 }
  return s.len()
}

fn contrast_str_slice(s: String) -> i64 {
  val sub: str = s.slice(0, -1) catch e {
    if e is StrError.OutOfBounds { return 20 }
    return -3
  }
  return sub.len() - 100
}
fn contrast_str_sub(s: String) -> i64 {
  val sub: String = s.sub_string(-1, 1) catch e {
    if e is StrError.OutOfBounds { return 30 }
    return -5
  }
  return sub.len() - 100
}
fn pos_error_channel_contrast() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val r1: i64 = v.get(-1) catch err { if err is BoundsError.OutOfBounds { 10 } else { -1 } }
  val s: String = String.from_str("abc")
  return r1 + contrast_str_slice(s) + contrast_str_sub(s)
}
`;
  const mvpLd = checkAndCompile(mvpSrc, "g37_mvp.jn", false);
  assert.equal(call(mvpLd, "pos_vec_with_cap"), 4n);
  assert.equal(run(mvpLd, "neg_vec_with_cap_neg").fault, "BAD_LENGTH");
  assert.equal(run(mvpLd, "neg_vec_with_cap_huge").fault, "BAD_LENGTH");

  assert.equal(call(mvpLd, "pos_vec_reserve"), 9n);
  assert.equal(call(mvpLd, "pos_vec_reserve_exact"), 4194304n);
  assert.equal(run(mvpLd, "neg_vec_reserve_neg").fault, "BAD_LENGTH");
  assert.equal(run(mvpLd, "neg_vec_reserve_huge").fault, "BAD_LENGTH");
  assert.equal(run(mvpLd, "neg_vec_reserve_over_cum").fault, "BAD_LENGTH");

  assert.equal(call(mvpLd, "pos_vec_truncate"), 0n);
  assert.equal(run(mvpLd, "neg_vec_truncate_neg").fault, "BAD_LENGTH");

  assert.equal(call(mvpLd, "pos_vec_insert_remove"), 1230n);
  assert.equal(run(mvpLd, "neg_vec_insert_neg").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_vec_insert_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_vec_remove_neg").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_vec_remove_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_vec_remove_empty").fault, "INDEX_OUT_OF_BOUNDS");

  assert.equal(call(mvpLd, "pos_slice_method"), 50n);
  assert.equal(run(mvpLd, "neg_slice_neg_len").fault, "BAD_LENGTH");
  assert.equal(run(mvpLd, "neg_slice_neg_start").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_slice_start_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(mvpLd, "neg_slice_end_oob").fault, "INDEX_OUT_OF_BOUNDS");

  assert.equal(call(mvpLd, "pos_slotbuf_new"), 42n);
  assert.equal(run(mvpLd, "neg_slotbuf_neg").fault, "BAD_LENGTH");
  assert.equal(run(mvpLd, "neg_slotbuf_huge").fault, "BAD_LENGTH");

  assert.equal(call(mvpLd, "pos_new_stack_zero"), 10n);
  assert.equal(run(mvpLd, "neg_new_stack_neg").fault, "BAD_LENGTH");

  assert.equal(call(mvpLd, "pos_error_channel_contrast"), 60n);

  // 2) vNext Arena 内建：BumpArena.new / alloc_slice_fill / arena []T.at / arena(mut) []T.at
  const arenaSrc = `
fn pos_arena_all() -> i64 ! ArenaError {
  val a0: BumpArena = BumpArena.new(0)
  val p0: arena(mut) i64 = new arena(a0) i64 { 7 }
  val a: BumpArena = BumpArena.new(64)
  val s0: arena(mut) []i64 = a.alloc_slice_fill(0, 1)
  val s3: arena(mut) []i64 = a.alloc_slice_fill(3, 11)
  val arr: [2]i64 = [2]i64 { 100, 200 }
  val ro: arena []i64 = a.alloc_slice(arr.as_slice())
  val e0: i64 = s3.at(0).get()?
  val e2: i64 = s3.at(2).get()?
  val r0: i64 = ro.at(0).get()?
  val r1: i64 = ro.at(1).get()?
  return p0.get()? + s0.len() + e0 + e2 + r0 + r1
}
fn neg_arena_new_neg() -> i64 {
  val a: BumpArena = BumpArena.new(-1)
  val s: arena(mut) []i64 = a.empty_slice()
  return s.len()
}
fn neg_arena_new_huge() -> i64 {
  val a: BumpArena = BumpArena.new(5000000)
  val s: arena(mut) []i64 = a.empty_slice()
  return s.len()
}
fn neg_arena_fill_neg() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.alloc_slice_fill(-1, 0)
  return s.len()
}
fn neg_arena_fill_huge() -> i64 {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.alloc_slice_fill(5000000, 0)
  return s.len()
}
fn neg_arena_at_neg() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.alloc_slice_fill(2, 1)
  return s.at(-1).get()?
}
fn neg_arena_at_oob() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val arr: [2]i64 = [2]i64 { 1, 2 }
  val ro: arena []i64 = a.alloc_slice(arr.as_slice())
  return ro.at(2).get()?
}
fn neg_arena_at_empty() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val s: arena(mut) []i64 = a.empty_slice()
  return s.at(0).get()?
}
`;
  const arenaLd = checkAndCompile(arenaSrc, "g37_arena.jn", true);
  assert.equal(call(arenaLd, "pos_arena_all"), 329n);
  assert.equal(run(arenaLd, "neg_arena_new_neg").fault, "BAD_LENGTH");
  assert.equal(run(arenaLd, "neg_arena_new_huge").fault, "BAD_LENGTH");
  assert.equal(run(arenaLd, "neg_arena_fill_neg").fault, "BAD_LENGTH");
  assert.equal(run(arenaLd, "neg_arena_fill_huge").fault, "BAD_LENGTH");
  assert.equal(run(arenaLd, "neg_arena_at_neg").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(arenaLd, "neg_arena_at_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(arenaLd, "neg_arena_at_empty").fault, "INDEX_OUT_OF_BOUNDS");
});

// ---- P-29 第一步：元组分量访问 .pN、元组模式、val 解构（结构体与元组）与 consumeMatchHost ----
test("P-29 第一步：元组 .pN 读写、val/match/is/for/for own 解构与 consumeMatchHost 无泄漏无双析构", () => {
  const src = `
struct Wrap { t: (i64, bool) }
struct Hold { v: Vec<i64>, n: i64 }
struct Hold2 { a: Vec<i64>, b: Vec<i64> }
enum PairE { A(Vec<i64>, Vec<i64>), K(Vec<i64>, i64), B }

fn bump(mut x: i64) -> void { x = x + 10 }

fn tuple_field_rw() -> i64 {
  var t: (i64, (i64, bool)) = (1, (2, true))
  t.p0 = 5
  bump(mut t.p1.p0)
  // 无显式类型标注局部结构体上的元组分量写入（declTypes 兜底）
  var w = Wrap { t: (3, false) }
  w.t.p0 = 7
  val opt: (i64, bool)? = (4, true)
  val x: i64 = opt?.p0 ?? 0
  val h: heap (i64, bool) = new heap (6, true)
  return t.p0 + t.p1.p0 + w.t.p0 + x + h.p0
}

fn val_destructure_tuple_struct() -> i64 {
  val t: (i64, (i64, bool)) = (10, (20, true))
  val (a, (b, flag)) = t
  val (g): i64 = a
  var v1: Vec<i64> = Vec.new()
  v1.push(1)
  v1.push(2)
  val pair: (Vec<i64>, i64) = (own v1, 30)
  val (own pv, pn) = pair
  var v2: Vec<i64> = Vec.new()
  v2.push(9)
  val h: Hold = Hold { v: own v2, n: 40 }
  val Hold { own v, n } = h
  val bonus: i64 = if flag { 1 } else { 0 }
  return g + b + pv.len() + pn + v.len() + n + bonus
}

fn match_is_for_tuple() -> i64 {
  val t: (i64, bool) = (11, true)
  val m1: i64 = match t {
    (x, true) -> x
    _ -> 0
  }
  val m2: i64 = if t is (x, flag) && flag { x } else { 0 }
  var list: Vec<(i64, i64)> = Vec.new()
  list.push((1, 2))
  list.push((3, 4))
  var sum: i64 = m1 + m2
  for (p, q) in list {
    sum = sum + p + q
  }
  var owned_list: Vec<(Vec<i64>, i64)> = Vec.new()
  var a1: Vec<i64> = Vec.new()
  a1.push(100)
  owned_list.push((own a1, 5))
  var a2: Vec<i64> = Vec.new()
  a2.push(200)
  a2.push(300)
  owned_list.push((own a2, 6))
  for own (vec, k) in own owned_list {
    sum = sum + vec.len() + k
  }
  return sum
}

fn consume_drops_unmoved_sibling() -> i64 {
  // 含 own 解构时，用 _ 丢弃的未移出 UniqueMove 兄弟必须由 consumeMatchHost 析构（零泄漏、零双析构）
  var a: Vec<i64> = Vec.new()
  a.push(1)
  var b: Vec<i64> = Vec.new()
  b.push(2)
  val tup: (Vec<i64>, Vec<i64>) = (own a, own b)
  val (own x, _) = tup

  var c: Vec<i64> = Vec.new()
  c.push(3)
  var d: Vec<i64> = Vec.new()
  d.push(4)
  val h2: Hold2 = Hold2 { a: own c, b: own d }
  val Hold2 { own a: ha, b: _ } = h2

  var e1: Vec<i64> = Vec.new()
  e1.push(5)
  var e2: Vec<i64> = Vec.new()
  e2.push(6)
  val pe: PairE = PairE.A(own e1, own e2)
  val m: i64 = match pe {
    PairE.A(own u, _) -> u.len()
    PairE.K(own u, k) -> u.len() + k
    PairE.B -> 0
  }
  return x.len() + ha.len() + m
}

fn val_destructure_block_tail() -> i64 {
  val t: (i64, i64) = (17, 25)
  val res: i64 = if true {
    val (p, q) = t
    p + q
  } else {
    0
  }
  return res
}
`;
  const cv = checkerVerdict({ id: "p29_step1", corpus: "seed_10", knownGap: false, files: [{ name: "p29_step1.jn", text: src }] });
  assert.equal(cv.verdict, "accepted", `p29_step1.jn 应通过静态检查，实际：${cv.codes.join(", ")}`);
  const ld = compile(src, "p29_step1.jn");
  // 5 + 12 + 7 + 4 + 6 = 34
  assert.equal(call(ld, "tuple_field_rw"), 34n);
  assert.equal(run(ld, "tuple_field_rw").kind, "pass");
  // 10 + 20 + 2 + 30 + 1 + 40 + 1 = 104
  assert.equal(call(ld, "val_destructure_tuple_struct"), 104n);
  assert.equal(run(ld, "val_destructure_tuple_struct").kind, "pass");
  // 11 + 11 + (1+2+3+4) + (1+5) + (2+6) = 46
  assert.equal(call(ld, "match_is_for_tuple"), 46n);
  assert.equal(run(ld, "match_is_for_tuple").kind, "pass");
  // 1 + 1 + 1 = 3（同时验证 rt.leaks() 为空且无 DOUBLE_DROP）
  assert.equal(call(ld, "consume_drops_unmoved_sibling"), 3n);
  assert.equal(run(ld, "consume_drops_unmoved_sibling").kind, "pass");
  assert.equal(call(ld, "val_destructure_block_tail"), 42n);
  assert.equal(run(ld, "val_destructure_block_tail").kind, "pass");
});

test("P-29 撤回变异 #2 守卫：绕过静态检查对 val own 解构后已 Moved 宿主再读取必触发 READ_MOVED", () => {
  const ld = compile(`
struct Hold { v: Vec<i64>, n: i64 }
fn bad_struct_reuse() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val h: Hold = Hold { v: own v, n: 7 }
  val Hold { own v: out, n } = h
  return out.len() + n + h.n
}
fn bad_tuple_reuse() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val t: (Vec<i64>, i64) = (own v, 9)
  val (own out, n) = t
  return out.len() + n + t.p1
}
`, "p29_m2_guard.jn");
  const r1 = run(ld, "bad_struct_reuse");
  assert.equal(r1.kind, "violation");
  assert.match(r1.detail, /READ_MOVED/);
  const r2 = run(ld, "bad_tuple_reuse");
  assert.equal(r2.kind, "violation");
  assert.match(r2.detail, /READ_MOVED/);
});

test("G-41 约束优先于自然型（Q1 补充 #2）：if 分支、数组兄弟元素与方法泛型取已定型 i32，两种顺序溢出一致", () => {
  const src = `
struct S {}
impl S {
  fn mx<T: Ord>(self, a: T, b: T) -> T {
    if a < b { return b }
    return a
  }
}

fn if_lr_ovf() -> bool {
  val c: bool = false
  val x: i32 = 1
  return ((if c { 1 } else { x }) + 2147483647) > 0
}
fn if_rl_ovf() -> bool {
  val c: bool = true
  val x: i32 = 1
  return ((if c { x } else { 1 }) + 2147483647) > 0
}
fn if_lr_ok() -> i32 {
  val c: bool = false
  val x: i32 = 0
  return (if c { 1 } else { x }) + 2147483647
}
fn if_rl_ok() -> i32 {
  val c: bool = true
  val x: i32 = 0
  return (if c { x } else { 1 }) + 2147483647
}

fn meth_lr_ovf() -> bool {
  val s: S = S {}
  val x: i32 = 1
  return (s.mx(1, x) + 2147483647) > 0
}
fn meth_rl_ovf() -> bool {
  val s: S = S {}
  val x: i32 = 1
  return (s.mx(x, 1) + 2147483647) > 0
}
fn meth_lr_ok() -> i32 {
  val s: S = S {}
  val x: i32 = 0
  return s.mx(0, x) + 2147483647
}
fn meth_rl_ok() -> i32 {
  val s: S = S {}
  val x: i32 = 0
  return s.mx(x, 0) + 2147483647
}

fn arr_lr_ovf() -> bool {
  val x: i32 = 1
  return ([1, x][0] + 2147483647) > 0
}
fn arr_rl_ovf() -> bool {
  val x: i32 = 1
  return ([x, 1][0] + 2147483647) > 0
}
`;
  const tmp = mkdtempSync(join(tmpdir(), "g41-q1-"));
  try {
    const f = join(tmp, "q1_order.jn");
    writeFileSync(f, src);
    const r = checkFile(f, false);
    const errs = r.current.segs.flatMap((s) => s.diagnostics).filter((d) => d.code !== null && !d.code.startsWith("W"));
    assert.deepEqual(errs, [], `jenny check 必须零诊断，实得 ${errs.map((d) => d.code).join(",")}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const ld = compile(src, "g41_q1_order.jn");
  for (const fnName of ["if_lr_ovf", "if_rl_ovf", "meth_lr_ovf", "meth_rl_ovf", "arr_lr_ovf", "arr_rl_ovf"]) {
    const res = run(ld, fnName);
    assert.equal(res.kind, "fault", `${fnName} 应按 i32 触发 INTEGER_OVERFLOW，实得 ${res.kind}: ${res.detail}`);
    assert.match(res.detail, /INTEGER_OVERFLOW/, `${fnName} 故障码应为 INTEGER_OVERFLOW`);
  }
  assert.equal(call(ld, "if_lr_ok"), 2147483647n);
  assert.equal(call(ld, "if_rl_ok"), 2147483647n);
  assert.equal(call(ld, "meth_lr_ok"), 2147483647n);
  assert.equal(call(ld, "meth_rl_ok"), 2147483647n);
});

test("D289 + D291 闭包调用代码生成：字段闭包各形态、同名内建方法字段、右值结构体单求值与右值闭包语句临时零泄漏", () => {
  const src = `
error CbErr { Boom }
struct Holder { f: heap fn(i64) -> i64 }
struct StackHolder { f: fn(i64) -> i64, tag: String }
struct OptHolder { f: heap? fn(i64) -> i64 }
struct Inner { f: heap fn(i64) -> i64 }
struct Outer { b: Inner }
type Cb = heap fn(i64) -> i64
struct AliasHolder { f: Cb }
struct GenBox<T> { f: T }
struct Custom { len: heap fn(i64) -> i64, get: heap fn() -> i64 }
struct FallibleHolder { f: heap fn(bool) -> i64 ! CbErr }
struct ChainHolder { f: heap fn(i64) -> heap fn(i64) -> i64 }
struct RvalHolder { f: heap fn(i64) -> i64, tag: String }
struct Factory { k: i64 }
impl Factory {
  fn get_f(self) -> heap fn(i64) -> i64 {
    val k: i64 = self.k
    return new heap fn[copy k](x: i64) -> i64 { return x + k }
  }
}

fn add1(x: i64) -> i64 { return x + 1 }
fn double_it(x: i64) -> i64 { return x * 2 }
fn mk_stack_holder(mut cnt: i64) -> StackHolder {
  cnt = cnt + 1
  return StackHolder { f: add1, tag: "ok" }
}
fn mk_rval_holder() -> RvalHolder {
  return RvalHolder { f: new heap fn(x: i64) -> i64 { return x + 10 }, tag: "ok" }
}
fn mk_fn(k: i64) -> heap fn() -> i64 {
  return new heap fn[copy k]() -> i64 { return k + 1 }
}
fn mk_fn1(k: i64) -> heap fn(i64) -> i64 {
  return new heap fn[copy k](x: i64) -> i64 { return x + k }
}
fn mk_curried(k: i64) -> heap fn(i64) -> heap fn(i64) -> i64 {
  return new heap fn[copy k](a: i64) -> heap fn(i64) -> i64 {
    val s: i64 = k + a
    return new heap fn[copy s](b: i64) -> i64 { return s + b }
  }
}
fn mk_fallible(ok: bool) -> heap fn() -> i64 ! CbErr {
  return new heap fn[copy ok]() -> i64 ! CbErr {
    if !ok { raise CbErr.Boom }
    return 42
  }
}

fn d289_direct() -> i64 {
  val h = Holder { f: new heap fn(x: i64) -> i64 { return x + 1 } }
  return h.f(4)
}
fn d289_stack_single_eval() -> i64 {
  var cnt: i64 = 0
  val r: i64 = mk_stack_holder(mut cnt).f(5)
  assert(cnt == 1)
  return r
}
fn d289_rval_holder() -> i64 {
  return mk_rval_holder().f(5)
}
fn d289_opt_narrow() -> i64 {
  val h = OptHolder { f: new heap fn(x: i64) -> i64 { return x + 2 } }
  if h.f != null { return h.f(4) }
  return 0
}
fn d289_nested_heap_borrow_alias_gen() -> i64 {
  val o = Outer { b: Inner { f: new heap fn(x: i64) -> i64 { return x + 1 } } }
  val hp = new heap Holder { f: new heap fn(x: i64) -> i64 { return x + 2 } }
  val ho = new handle Holder { f: new heap fn(x: i64) -> i64 { return x + 3 } }
  val ah = AliasHolder { f: new heap fn(x: i64) -> i64 { return x + 4 } }
  val gb = GenBox<heap fn(i64) -> i64> { f: new heap fn(x: i64) -> i64 { return x + 5 } }
  val g_res: i64 = (ho.get() catch _ { return 0 }).f(10)
  return o.b.f(10) + hp.f(10) + g_res + ah.f(10) + gb.f(10)
}
fn d289_builtin_name_collision() -> i64 {
  val f1: heap fn(i64) -> i64 = new heap fn(x: i64) -> i64 { return x * 3 }
  val f2: heap fn() -> i64 = new heap fn() -> i64 { return 42 }
  val c = Custom { len: own f1, get: own f2 }
  val f3: heap fn(i64) -> i64 = new heap fn(x: i64) -> i64 { return x + 1 }
  val f4: heap fn() -> i64 = new heap fn() -> i64 { return 100 }
  val ho = new handle Custom { len: own f3, get: own f4 }
  // ho.get() 必须走句柄观测方法，取出的 borrow Custom 再调 .get() 走字段闭包
  val from_handle: i64 = (ho.get() catch _ { return 0 }).get()
  return c.len(4) + c.get() + from_handle
}
fn d289_arg_fallible_chain() -> i64 {
  val h = Holder { f: new heap fn(x: i64) -> i64 { return x + 3 } }
  val a: i64 = double_it(h.f(4))
  val fh = FallibleHolder { f: new heap fn(ok: bool) -> i64 ! CbErr {
    if !ok { raise CbErr.Boom }
    return 7
  } }
  val ok_v: i64 = fh.f(true) catch _ { 0 }
  val err_v: i64 = fh.f(false) catch _ { 99 }
  val ch = ChainHolder { f: new heap fn(x: i64) -> heap fn(i64) -> i64 {
    return new heap fn[copy x](y: i64) -> i64 { return x + y }
  } }
  return a + ok_v + err_v + ch.f(10)(20)
}
fn d291_return_temp() -> i64 { return mk_fn(4)() }
fn d291_arg_method_chain() -> i64 {
  val fac = Factory { k: 10 }
  val a: i64 = double_it(mk_fn1(5)(10))
  val b: i64 = fac.get_f()(5)
  val c: i64 = mk_curried(1)(2)(3)
  return a + b + c
}
fn d291_fallible_ok() -> i64 ! CbErr { return mk_fallible(true)()? }
fn d291_fallible_err() -> i64 ! CbErr { return mk_fallible(false)()? }
fn d291_fallible_entry() -> i64 {
  val a: i64 = d291_fallible_ok() catch _ { 0 }
  val b: i64 = d291_fallible_err() catch _ { 99 }
  return a + b
}
`;
  const cv = checkerVerdict({ id: "d289_d291_closures", corpus: "seed_10", knownGap: false, files: [{ name: "d289_d291.jn", text: src }] });
  assert.equal(cv.verdict, "accepted", `d289_d291.jn 应通过静态检查，实际：${cv.codes.join(", ")}`);
  const ld = compile(src, "d289_d291.jn");
  assert.equal(call(ld, "d289_direct"), 5n);
  assert.equal(run(ld, "d289_direct").kind, "pass");
  assert.equal(call(ld, "d289_stack_single_eval"), 6n);
  assert.equal(run(ld, "d289_stack_single_eval").kind, "pass");
  assert.equal(call(ld, "d289_rval_holder"), 15n);
  assert.equal(run(ld, "d289_rval_holder").kind, "pass");
  assert.equal(call(ld, "d289_opt_narrow"), 6n);
  assert.equal(run(ld, "d289_opt_narrow").kind, "pass");
  // 11 + 12 + 13 + 14 + 15 = 65
  assert.equal(call(ld, "d289_nested_heap_borrow_alias_gen"), 65n);
  assert.equal(run(ld, "d289_nested_heap_borrow_alias_gen").kind, "pass");
  // 12 + 42 + 100 = 154
  assert.equal(call(ld, "d289_builtin_name_collision"), 154n);
  assert.equal(run(ld, "d289_builtin_name_collision").kind, "pass");
  // 14 + 7 + 99 + 30 = 150
  assert.equal(call(ld, "d289_arg_fallible_chain"), 150n);
  assert.equal(run(ld, "d289_arg_fallible_chain").kind, "pass");
  assert.equal(call(ld, "d291_return_temp"), 5n);
  assert.equal(run(ld, "d291_return_temp").kind, "pass");
  // 30 + 15 + 6 = 51
  assert.equal(call(ld, "d291_arg_method_chain"), 51n);
  assert.equal(run(ld, "d291_arg_method_chain").kind, "pass");
  // 42 + 99 = 141
  assert.equal(call(ld, "d291_fallible_entry"), 141n);
  assert.equal(run(ld, "d291_fallible_entry").kind, "pass");
});

test("D291 模块限定被调临时：a.mk(k)() 在多模块包下运行返回值正确且零泄漏", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d291-mod-"));
  try {
    const aDir = join(dir, "a");
    mkdirSync(aDir, { recursive: true });
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[dependencies]\na = { path = "a" }\n`);
    writeFileSync(join(aDir, "pkg.jni"), "```jenny_decl\nmodule a\npub fn mk(k: i64) -> heap fn() -> i64\n```\n");
    writeFileSync(join(aDir, "pkg.jn"), "module a\npub fn mk(k: i64) -> heap fn() -> i64 {\n  return new heap fn[copy k]() -> i64 { return k + 1 }\n}\n");
    const mainPath = join(dir, "main.jn");
    writeFileSync(mainPath, "import a\nfn run_mod(k: i64) -> i64 { return a.mk(k)() }\ntest \"mod temp callee\" { assert(run_mod(4) == 5) }\n");
    const res = runJennyInProcess(["run", mainPath]);
    assert.equal(res.status, 0, `a.mk(4)() 应零泄漏通过，实际输出：\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /通过 1，未通过 0/);
    // D305 + D299 静态诊断列扩展：模块限定返回闭包多传/少传报 E0346，可空未窄化报 E0345
    writeFileSync(join(aDir, "pkg.jni"), "```jenny_decl\nmodule a\npub fn mk(k: i64) -> heap fn(i64) -> i64\npub fn mko(k: i64) -> heap? fn(i64) -> i64\n```\n");
    writeFileSync(join(aDir, "pkg.jn"), "module a\npub fn mk(k: i64) -> heap fn(i64) -> i64 { return new heap fn[copy k](x: i64) -> i64 { return x + k } }\npub fn mko(k: i64) -> heap? fn(i64) -> i64 { return null }\n");
    for (const [tag, body, expectCode] of [
      ["few", "return a.mk(1)()", "E0346"],
      ["many", "return a.mk(1)(1, 2)", "E0346"],
      ["bad_ty", "return a.mk(1)(true)", "E0345"],
      ["opt_unnarrow", "return a.mko(1)(1)", "E0345"],
      ["opt_narrow", "val g: heap? fn(i64) -> i64 = a.mko(1)\n  if g != null { return g(1) }\n  return 0", "ACCEPT"],
    ] as const) {
      writeFileSync(mainPath, `import a\nfn chk() -> i64 {\n  ${body}\n}\n`);
      const ck = runJennyInProcess(["check", mainPath]);
      if (expectCode === "ACCEPT") {
        assert.equal(ck.status, 0, `a.mk ${tag} 应通过，实际：\n${ck.stdout}\n${ck.stderr}`);
      } else {
        assert.notEqual(ck.status, 0, `a.mk ${tag} 应报 ${expectCode}`);
        assert.match(ck.stdout + ck.stderr, new RegExp(expectCode), `a.mk ${tag} 应含 ${expectCode}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D305 + D299 函数值被调形态静态诊断矩阵：8 种单文件形态 × 5 维校验全闭环", () => {
  const hdr = `
struct H { f: heap fn(i64) -> i64 }
struct HO { f: heap? fn(i64) -> i64 }
struct Inner { f: heap fn(i64) -> i64 }
struct Outer { b: Inner }
struct InnerO { f: heap? fn(i64) -> i64 }
struct OuterO { b: InnerO }
struct Fac { k: i64 }
impl Fac {
  fn get_f(self) -> heap fn(i64) -> i64 { val k: i64 = self.k; return new heap fn[copy k](x: i64) -> i64 { return x + k } }
  fn get_fo(self) -> heap? fn(i64) -> i64 { return null }
}
fn mk(k: i64) -> heap fn(i64) -> i64 { return new heap fn[copy k](x: i64) -> i64 { return x + k } }
fn mko(k: i64) -> heap? fn(i64) -> i64 { return null }
`;
  const forms = [
    { id: "local", sig: "", optSig: "", ok: (a: string) => `val f: heap fn(i64) -> i64 = mk(1)\n  return f(${a})`, optUn: `val f: heap? fn(i64) -> i64 = null\n  return f(1)`, optNar: `val f: heap? fn(i64) -> i64 = mk(1)\n  if f != null { return f(1) }\n  return 0` },
    { id: "param", sig: "f: heap fn(i64) -> i64", optSig: "f: heap? fn(i64) -> i64", ok: (a: string) => `return f(${a})`, optUn: `return f(1)`, optNar: `if f != null { return f(1) }\n  return 0` },
    { id: "field", sig: "", optSig: "", ok: (a: string) => `val h = H { f: mk(1) }\n  return h.f(${a})`, optUn: `val h = HO { f: null }\n  return h.f(1)`, optNar: `val h = HO { f: mk(1) }\n  if h.f != null { return h.f(1) }\n  return 0` },
    { id: "nested_field", sig: "", optSig: "", ok: (a: string) => `val a = Outer { b: Inner { f: mk(1) } }\n  return a.b.f(${a})`, optUn: `val a = OuterO { b: InnerO { f: null } }\n  return a.b.f(1)`, optNar: `val a = OuterO { b: InnerO { f: mk(1) } }\n  if a.b.f != null { return a.b.f(1) }\n  return 0` },
    { id: "index", sig: "", optSig: "", ok: (a: string) => `val a: [1]heap fn(i64) -> i64 = [mk(1)]\n  return a[0](${a})`, optUn: `val a: [1]heap? fn(i64) -> i64 = [null]\n  return a[0](1)`, optNar: `val a: [1]heap? fn(i64) -> i64 = [mk(1)]\n  return match a[0] { some(g) -> g(1) null -> 0 }` },
    { id: "call_res", sig: "", optSig: "", ok: (a: string) => `return mk(1)(${a})`, optUn: `return mko(1)(1)`, optNar: `val g: heap? fn(i64) -> i64 = mko(1)\n  if g != null { return g(1) }\n  return 0` },
    { id: "paren", sig: "", optSig: "", ok: (a: string) => `val f: heap fn(i64) -> i64 = mk(1)\n  return (f)(${a})`, optUn: `val f: heap? fn(i64) -> i64 = null\n  return (f)(1)`, optNar: `val f: heap? fn(i64) -> i64 = mk(1)\n  if f != null { return (f)(1) }\n  return 0` },
    { id: "method_ret", sig: "", optSig: "", ok: (a: string) => `val h = Fac { k: 1 }\n  return h.get_f()(${a})`, optUn: `val h = Fac { k: 1 }\n  return h.get_fo()(1)`, optNar: `val h = Fac { k: 1 }\n  val g: heap? fn(i64) -> i64 = h.get_fo()\n  if g != null { return g(1) }\n  return 0` },
  ];
  for (const fm of forms) {
    const checks: [string, string, string][] = [
      ["few", `${hdr}\nfn t(${fm.sig}) -> i64 {\n  ${fm.ok("")}\n}`, "E0346"],
      ["many", `${hdr}\nfn t(${fm.sig}) -> i64 {\n  ${fm.ok("1, 2")}\n}`, "E0346"],
      ["bad_ty", `${hdr}\nfn t(${fm.sig}) -> i64 {\n  ${fm.ok("true")}\n}`, "E0345"],
      ["opt_unnarrow", `${hdr}\nfn t(${fm.optSig}) -> i64 {\n  ${fm.optUn}\n}`, "E0345"],
      ["opt_narrow_ok", `${hdr}\nfn t(${fm.optSig}) -> i64 {\n  ${fm.optNar}\n}`, "ACCEPT"],
    ];
    for (const [dim, text, expect] of checks) {
      const cv = checkerVerdict({ id: `d305_${fm.id}_${dim}`, corpus: "seed_10", knownGap: false, files: [{ name: `${fm.id}_${dim}.jn`, text }] });
      if (expect === "ACCEPT") {
        assert.equal(cv.verdict, "accepted", `${fm.id}/${dim} 应接受，实际：${cv.codes.join(",")}`);
      } else {
        assert.equal(cv.verdict, "rejected", `${fm.id}/${dim} 应拒绝`);
        assert.ok(cv.codes.some((c) => c.startsWith(expect)), `${fm.id}/${dim} 应含 ${expect}，实际：${cv.codes.join(",")}`);
      }
    }
  }
});

test("D304 Arena 守卫派生复制无 DOUBLE_DROP 且新铸守卫直入构造式/元组零提前释放", () => {
  const src = `
struct Pt { x: i64 }
struct W { f: []i64 }
struct Ws { f: str }
fn read_first(xs: []i64) -> i64 { return xs[0] }
fn str_len(s: str) -> isize { return s.len() }
fn bump(mut x: i64) -> void { x = x + 1 }

fn d304_h08_and_matrix() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(512)
  val base: [2]i64 = [20, 21]
  val sm: arena(mut) []i64 = a.alloc_slice_fill(2, 10)
  val sr: arena []i64 = a.alloc_slice(base.as_slice())
  val ss: arena str = a.alloc_str("hello")
  val pm: arena(mut) Pt = new arena(a) Pt { x: 7 }
  val pr: arena Pt = new arena(a) Pt { x: 8 }

  // arena_slice_mut：内层块重绑 + 实参 + 结构体/元组 + match + 循环体 + 同层 v = m（P-38：bump(mut m[0]) 放在只读重借 v_later = m 之前）
  val m: mut []i64 = sm.get_mut()?
  var acc: i64 = 0
  if true {
    val v: []i64 = m
    val w: W = W { f: m }
    val t: ([]i64, i64) = (m, 1)
    acc = acc + v[0] + w.f[0] + t.p0[0]
  }
  match m { mv -> { acc = acc + mv[0] } }
  var i: i64 = 0
  while i < 2 {
    val lv: []i64 = m
    acc = acc + lv[0]
    i = i + 1
  }
  bump(mut m[0])
  var v_later: []i64 = base.as_slice()
  v_later = m
  acc = acc + v_later[0]

  // arena_slice_read：重绑 + 实参 + 结构体/元组 + match + 循环
  val r: []i64 = sr.get()?
  if true {
    val rv: []i64 = r
    val rw: W = W { f: r }
    acc = acc + rv[0] + rw.f[0] + read_first(r)
  }
  match r { rv2 -> { acc = acc + rv2[0] } }

  // arena_str：重绑 + 实参 + 结构体/元组
  val st: str = ss.get()?
  if true {
    val sv: str = st
    val sw: Ws = Ws { f: st }
    val stt: (str, i64) = (st, 1)
    acc = acc + str_len(sv).as<i64>() + sw.f.len().as<i64>() + stt.p0.len().as<i64>()
  }

  // arena_obj（obj_mut / obj_read）：重绑 + 结构体/元组 + 写入
  val gm: Pt = pm.get_mut()?
  val gr: Pt = pr.get()?
  if true {
    val gmv: Pt = gm
    val grv: Pt = gr
    acc = acc + gmv.x + grv.x
  }
  acc = acc + gm.x + gr.x

  // 新铸守卫直接入构造式与元组（右值移入，KR/侧表由 w2/t2 持有至作用域出口）
  val w2: W = W { f: sr.get()? }
  val t2: ([]i64, i64) = (sr.get()?, 2)
  val ws2: Ws = Ws { f: ss.get()? }
  acc = acc + w2.f[0] + t2.p0[0] + ws2.f.len().as<i64>()

  return acc
}

fn d304_side_table_still_active() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(128)
  val s: arena(mut) []i64 = a.alloc_slice_fill(2, 42)
  @safe("测试只读借用复制后原守卫仍持有 active_slice_reads")
  val r: []i64 = s.get()?
  if true {
    val v: []i64 = r
    assert(v[0] == 42)
  }
  // v 已退出内层块，但原守卫 r 仍存活，active_slice_reads 不得被提前释放，故 s.get_mut() 必返 Borrowed
  val blocked: i64 = (s.get_mut() catch e {
    if e is ArenaError.Borrowed { return 77 }
    return -1
  })[0]
  return blocked + r[0]
}
`;
  const cv = checkerVerdict({ id: "d304_arena_guard_copy", corpus: "seed_10", knownGap: false, files: [{ name: "d304.jn", text: src }] });
  assert.equal(cv.verdict, "accepted", `d304.jn 应通过静态检查，实际：${cv.codes.join(", ")}`);
  const ld = compile(src, "d304.jn");
  // acc = 30+10+20+11 + 60+20 + 15 + 15+15 + 20+20+5 = 241
  assert.equal(call(ld, "d304_h08_and_matrix"), 241n);
  assert.equal(run(ld, "d304_h08_and_matrix").kind, "pass");
  assert.equal(call(ld, "d304_side_table_still_active"), 77n);
  assert.equal(run(ld, "d304_side_table_still_active").kind, "pass");
});

test("D306 控制流四壳正交核查清单（SOP §5 G2 ④ 32 格 + 异型丢弃/值位 + FC-8 复位边界）", () => {
  const hdr = `
error E { Boom }
fn fi() -> i64 { return 1 }
fn fb() -> bool { return true }
fn fs() -> String { return "a" }
fn fallible() -> i64 ! E { return 1 }
`;
  const shellOfPair = (sh: string, a: string, b: string): string => {
    if (sh === "if") return `if c { ${a} } else { ${b} }`;
    if (sh === "match") return `match c { true -> { ${a} } false -> { ${b} } }`;
    if (sh === "catch") return `fallible() catch _ { ${b} }`;
    return `x ?? ${b}`;
  };
  const posWrap = (pos: string, e: string): string => {
    if (pos === "exp_val") return `fn t(c: bool, x: i64?) -> i64 {\n  val r: i64 = ${e}\n  return r\n}`;
    if (pos === "unexp_val") return `fn t(c: bool, x: i64?) -> bool {\n  return (${e}) == 1\n}`;
    if (pos === "top_discard") return `fn t(c: bool, x: i64?) -> i64 {\n  ${e}\n  return 0\n}`;
    return `fn t(c: bool, d: bool, x: i64?) -> i64 {\n  if d { ${e} } else {}\n  return 0\n}`;
  };
  // 1) SOP §5 G2 ④ 32 格：4 壳 × 4 位置 × 2 来源（字面量异型 1/true vs 已定型异型 fi()/fb()）
  for (const sh of ["if", "match", "catch", "??"]) {
    for (const pos of ["exp_val", "unexp_val", "top_discard", "nested_discard"]) {
      for (const [srcKind, a, b] of [
        ["lit_mismatch", "1", "true"],
        ["typed_mismatch", "fi()", "fb()"],
        ["typed_str_mismatch", "fi()", "fs()"],
        ["lit_same", "1", "2"],
        ["typed_same", "fi()", "fi()"],
      ] as const) {
        const text = hdr + "\n" + posWrap(pos, shellOfPair(sh, a, b));
        const cv = checkerVerdict({ id: `d306_${sh}_${pos}_${srcKind}`, corpus: "seed_10", knownGap: false, files: [{ name: "d306.jn", text }] });
        const isDiscard = pos === "top_discard" || pos === "nested_discard";
        const isMismatch = srcKind.includes("mismatch");
        const shouldAccept = isDiscard || !isMismatch;
        if (shouldAccept) {
          assert.equal(cv.verdict, "accepted", `${sh}/${pos}/${srcKind} 应接受，实际：${cv.codes.join(",")}`);
        } else {
          assert.equal(cv.verdict, "rejected", `${sh}/${pos}/${srcKind} 应拒绝`);
          assert.ok(cv.codes.some((c) => c.startsWith("E0345")), `${sh}/${pos}/${srcKind} 应报 E0345，实际：${cv.codes.join(",")}`);
        }
      }
    }
  }
  // 2) FC-8 复位边界：丢弃位壳的条件 / 被测值 / 守卫内含异型值位壳必报 E0345
  for (const [id, fnBody] of [
    ["cond_reset", `fn t(d: bool) -> void { if (if d { fi() } else { fb() }) == 1 { fi() } else { fb() } }`],
    ["scrutinee_reset", `fn t(d: bool) -> void { match (if d { fi() } else { fb() }) { _ -> { fi() } } }`],
    ["guard_reset", `fn t(x: i64, d: bool) -> void { match x { _ if (if d { fi() } else { fb() }) == 1 -> { fi() } _ -> { fb() } } }`],
  ] as const) {
    const cv = checkerVerdict({ id: `d306_fc8_${id}`, corpus: "seed_10", knownGap: false, files: [{ name: `${id}.jn`, text: hdr + "\n" + fnBody }] });
    assert.equal(cv.verdict, "rejected", `FC-8 ${id} 应拒绝`);
    assert.ok(cv.codes.some((c) => c.startsWith("E0345")), `FC-8 ${id} 应报 E0345，实际：${cv.codes.join(",")}`);
  }
});

test("B2a 严格 jrt + Q1=A（设计卡 FC-10 / FC-11）：浮点字面量模式 7 格、Ev.V(1) 构造、类型集泛型、元组默认与 --unchecked 跨族必报 illtyped", () => {
  const compileChecked = (id: string, text: string): Loaded => {
    const cv = checkerVerdict({ id, corpus: "spec_corpus", knownGap: false, files: [{ name: `${id}.jn`, text }] });
    assert.equal(cv.verdict, "accepted", `${id} 应通过检查，实际：${cv.codes.join(",")}`);
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    assert.deepEqual(ld.unsupported, [], `${id} 不应含不支持的构造`);
    return ld;
  };

  // 1) 设计卡 FC-11 全部 7 格正例（5 必做格 + dyn 向下转型 + 类型别名）+ <T: Float> + Ev.V(1) 表达式构造（设计卡 FC-10）
  const ldFc11 = compileChecked(
    "b2a_fc11",
    `
pub type Meters = f64
pub enum Ev {
  V(f64)
  W(i64)
}
pub trait Shape {
  fn area(self) -> f64
}
impl Shape for f64 {
  fn area(self) -> f64 { return self }
}
fn m_f64() -> i64 {
  val x: f64 = 1.0
  return match x { 1 -> { 10 } 2.5 -> { 20 } _ -> { 0 } }
}
fn is_f64() -> i64 {
  val x: f64 = 1.0
  return if x is 1 { 11 } else { 0 }
}
fn m_tup() -> i64 {
  val t: (f64, i64) = (1.0, 2)
  return match t { (1, 2) -> { 12 } _ -> { 0 } }
}
fn m_opt() -> i64 {
  val x: f64? = 2.0
  val y: f64? = null
  val a: i64 = match x { 2 -> { 13 } null -> { 0 } _ -> { 0 } }
  val b: i64 = match y { 2 -> { 0 } null -> { 14 } _ -> { 0 } }
  return a + b
}
fn m_ev() -> i64 {
  val e: Ev = Ev.V(1.0)
  return match e { Ev.V(1) -> { 15 } Ev.W(1) -> { 16 } _ -> { 0 } }
}
fn m_ev_ctor() -> i64 {
  val e: Ev = Ev.V(1)
  return match e { Ev.V(x) -> { if x == 1.0 { 42 } else { 0 } } Ev.W(_) -> { 0 } }
}
fn m_flt_gen_inner<T: Float>(x: T) -> i64 {
  return match x { 1 -> { 17 } _ -> { 0 } }
}
fn m_flt_gen() -> i64 {
  val a: f64 = 1.0
  val b: f32 = 1.0
  return m_flt_gen_inner(a) + m_flt_gen_inner(b)
}
fn m_dyn() -> i64 {
  val x: f64 = 1.0
  val d: dyn Shape = x
  if d is f64(1) { return 18 }
  return 0
}
fn m_alias() -> i64 {
  val m: Meters = 1.0
  val a: i64 = match m { 1 -> { 19 } _ -> { 0 } }
  val b: i64 = if m is 1 { 20 } else { 0 }
  return a + b
}
`,
  );
  assert.equal(call(ldFc11, "m_f64"), 10n);
  assert.equal(call(ldFc11, "is_f64"), 11n);
  assert.equal(call(ldFc11, "m_tup"), 12n);
  assert.equal(call(ldFc11, "m_opt"), 27n);
  assert.equal(call(ldFc11, "m_ev"), 15n);
  assert.equal(call(ldFc11, "m_ev_ctor"), 42n);
  assert.equal(call(ldFc11, "m_flt_gen"), 34n);
  assert.equal(call(ldFc11, "m_dyn"), 18n);
  assert.equal(call(ldFc11, "m_alias"), 39n);

  // 2) <T: Numeric> / <T: Float> / 负整数字面量进浮点 / 元组 Default 判等
  const ldEdge = compileChecked(
    "b2a_edge",
    `
fn generic_numeric<T: Numeric>(x: T) -> T {
  val y: T = x + 1
  if x == 1 { return y }
  if x < 2 { return y }
  return x
}
fn generic_float<T: Float>(x: T) -> T {
  val y: T = x + 1
  if x == 1 { return y }
  if x.total_cmp(1) == Ordering.Greater { return y }
  return x
}
fn def<T: Default>() -> T { return T.default() }
fn test_edge() -> i64 {
  val a: f64 = -1
  val b: f64 = (-1) + 2.5
  val ok1: bool = a == -1.0 && b == 1.5 && (-1 < 2.5)
  val ok2: bool = generic_numeric(2.5) == 2.5 && generic_numeric(1.0) == 2.0 && generic_numeric(1) == 2
  val ok3: bool = generic_float(2.5) == 3.5 && generic_float(1.0) == 2.0
  val t0: (i64, i64) = def<(i64, i64)>()
  val ok4: bool = t0 == (0, 0)
  return if ok1 && ok2 && ok3 && ok4 { 1 } else { 0 }
}
`,
  );
  assert.equal(call(ldEdge, "test_edge"), 1n);

  // 3) --unchecked 下 S1 / S3 跨族比较与混算必在 jrt 捕为 illtyped（设计卡 FC-1 / FC-5）
  for (const [id, src] of [
    ["s1_int_bool", `fn f() -> i64 { val x: i64 = 1\nreturn if x == true { 1 } else { 0 } }`],
    ["s1_int_str", `fn f() -> i64 { val x: i64 = 1\nreturn if x == "1" { 1 } else { 0 } }`],
    ["s1_int_flt", `fn f() -> i64 { val x: i64 = 1\nval y: f64 = 1.0\nreturn if x == y { 1 } else { 0 } }`],
    ["s3_int_add_flt", `fn f() -> f64 { val x: i64 = 1\nval y: f64 = 2.5\nreturn x + y }`],
    ["s3_int_lt_flt", `fn f() -> i64 { val x: i64 = 1\nval y: f64 = 2.5\nreturn if x < y { 1 } else { 0 } }`],
  ] as const) {
    const ld = compile(src, `${id}.jn`);
    const out = run(ld, "f");
    assert.equal(out.kind, "illtyped", `--unchecked ${id} 必报 illtyped，实际 ${out.kind}: ${out.detail}`);
  }
});

test("B2b：H11/H13 --unchecked 兜底、D307 区间 5 写法、元组拓宽 6 场景与泛型 __td", () => {
  const compileChecked = (id: string, text: string): Loaded => {
    const cv = checkerVerdict({ id, corpus: "spec_corpus", knownGap: false, files: [{ name: `${id}.jn`, text }] });
    assert.equal(cv.verdict, "accepted", `${id} 应通过检查，实际：${cv.codes.join(",")}`);
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    assert.deepEqual(ld.unsupported, [], `${id} 不应含不支持的构造`);
    return ld;
  };
  // 1) H11 (s2a~s2c) & H13 (s3a~s3g) --unchecked 坏分支实测（设计卡 FC-1 / FC-2 / FC-8 / FC-9）
  const probeBase = resolve(import.meta.dirname, "../../../docs/tests/2026-11-27_g41_literal_natural_type_acceptance_probes");
  const probeCases: readonly [string, string, (rt: Runtime) => Value[], "illtyped" | "fault", string?][] = [
    ["H11_tuple_i64_to_f64/s2a.jn", "s2a", (rt) => [rt.int(1n, "i64")], "illtyped"],
    ["H11_tuple_i64_to_f64/s2b.jn", "s2b", (rt) => [true, rt.int(1n, "i64")], "illtyped"],
    ["H11_tuple_i64_to_f64/s2c.jn", "s2c", (rt) => [rt.int(1n, "i64")], "illtyped"],
    ["H13_shell_container_arm/s3a_tuple_float_into_i64.jn", "s3a", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])], "illtyped"],
    ["H13_shell_container_arm/s3b_tuple_int_into_bool.jn", "s3b", (rt) => [false, rt.arr([rt.int(0n, "i64"), true])], "illtyped"],
    ["H13_shell_container_arm/s3c_array_300_into_u8.jn", "s3c", (rt) => [false, rt.arr([rt.int(1n, "u8"), rt.int(2n, "u8")])], "fault", "INTEGER_OVERFLOW"],
    ["H13_shell_container_arm/s3d_tuple_300_into_u8.jn", "s3d", (rt) => [false, rt.arr([rt.int(1n, "u8"), rt.int(2n, "u8")])], "fault", "INTEGER_OVERFLOW"],
    ["H13_shell_container_arm/s3e_match_float_into_i64.jn", "s3e", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])], "illtyped"],
    ["H13_shell_container_arm/s3f_reversed_arms.jn", "s3f", (rt) => [true, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])], "illtyped"],
    ["H13_shell_container_arm/s3g_array_float_into_i64.jn", "s3g", (rt) => [false, rt.arr([rt.int(0n, "i64"), rt.int(0n, "i64")])], "illtyped"],
  ];
  for (const [rel, fnName, mkArgs, wantKind, wantFault] of probeCases) {
    const file = join(probeBase, rel);
    const ld = compile(readFileSync(file, "utf8"), file);
    const out = runOne(ld, fnName, () => ld.fns[fnName]!(...mkArgs(ld.rt)));
    assert.equal(out.kind, wantKind, `${fnName} 期望 ${wantKind}，实际 ${out.kind}: ${out.detail}`);
    if (wantFault !== undefined) {
      assert.equal(out.fault, wantFault, `${fnName} 期望 fault=${wantFault}，实际 ${out.fault}`);
    }
  }

  // 2) D307：for 区间 5 种写法（u8.MAX 256 轮精确计数 + u8 槽位宽严格保持）（设计卡 FC-10）
  const ldD307 = compileChecked(
    "b2b_d307",
    `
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
  return 256
}
`,
  );
  assert.equal(call(ldD307, "test_d307"), 256n);

  // 3) 元组同符号拓宽 6 场景 + 只读借用形参 + 含非平凡分量 String 的 own 拓宽（设计卡 FC-13）
  const ldTup = compileChecked(
    "b2b_tuple_widen",
    `
struct Hold { t: (i64, i64) }
fn widen_ret(a: (i32, i32)) -> (i64, i64) { return a }
fn read_param(t: (i64, i64)) -> i64 { return t.p0 + t.p1 }
fn widen_param(x: (i64, i64)) -> i64 {
  var t: (i64, i64) = x
  t.p0 = 5000000000
  return t.p0 + t.p1
}
fn id<T>(x: T) -> T { return x }
fn own_nontrivial() -> i64 {
  val a: (i32, String) = (1, String.from_str("hi"))
  var t: (i64, String) = own a
  t.p0 = 5000000000
  return t.p0 + t.p1.len()
}
fn test_tuple_widen() -> i64 {
  val a: (i32, i32) = (1, 2)
  // decl 拓宽
  var t: (i64, i64) = a
  t.p0 = 5000000000
  assert(t.p0 == 5000000000 && t.p1 == 2)
  // struct 字段构造与重赋值
  var h: Hold = Hold { t: a }
  h.t.p0 = 5000000001
  assert(h.t.p0 == 5000000001)
  h.t = a
  h.t.p1 = 5000000002
  assert(h.t.p1 == 5000000002)
  // return 拓宽
  var r: (i64, i64) = widen_ret(a)
  r.p0 = 5000000003
  assert(r.p0 == 5000000003)
  // 只读形参借用传入 & 拓宽复制
  assert(read_param(a) == 3)
  assert(widen_param(a) == 5000000002)
  // 泛型 T 实例化为 (i64, i64)
  var g: (i64, i64) = id<(i64, i64)>(a)
  g.p0 = 5000000004
  assert(g.p0 == 5000000004)
  // 嵌套元组拓宽
  val na: ((i32, u8), i8) = ((1, 2), 3)
  var nt: ((i64, u16), i64) = na
  nt.p0.p0 = 5000000005
  nt.p0.p1 = 300
  nt.p1 = 1000
  assert(nt.p0.p0 == 5000000005 && nt.p0.p1 == 300 && nt.p1 == 1000)
  // 含 String 非平凡分量的 own 拓宽（无重复析构、泄漏或 STALE_REF）
  assert(own_nontrivial() == 5000000002)
  return t.p0
}
`,
  );
  assert.equal(call(ldTup, "test_tuple_widen"), 5000000000n);
  assert.equal(run(ldTup, "test_tuple_widen").kind, "pass");

  // 4) 泛型 __td 正反格与 --unchecked 槽位写入/返回负例（设计卡 FC-4..FC-9）
  const ldGenOk = compileChecked(
    "b2b_gen_td_ok",
    `
struct BoxG<T> { v: T }
fn keep<T>(own x: T) -> T {
  var y: T = own x
  return own y
}
fn keep_num<T: Numeric>(x: T) -> T {
  var y: T = x
  y = x
  return y
}
fn keep_opt<T>(own x: T?) -> T? {
  var y: T? = null
  y = own x
  return own y
}
fn test_gen() -> i64 {
  val a: i64 = keep<i64>(7)
  val b: f64 = keep_num<f64>(2.5)
  val c: char = keep<char>('z')
  val d: i64? = keep_opt<i64>(9)
  var bg: BoxG<i64> = BoxG<i64> { v: 1 }
  bg.v = 4
  assert(a == 7 && b == 2.5 && c == 'z' && (d ?? 0) == 9 && bg.v == 4)
  return 1
}
`,
  );
  assert.equal(call(ldGenOk, "test_gen"), 1n);

  for (const [id, src] of [
    ["slot_assign_flt_to_int", `fn f() -> i64 { var x: i64 = 1\nx = 2.5\nreturn x }`],
    ["slot_assign_int_to_flt", `fn f() -> f64 { var x: f64 = 1.0\nval y: i64 = 2\nx = y\nreturn x }`],
    ["slot_unann_assign_flt_to_int", `fn f() -> i64 { var x = 1\nx = 2.5\nreturn x }`],
    ["slot_ret_int_to_flt", `fn f(x: i64) -> f64 { return x }\nfn main() -> f64 { return f(1) }`],
    ["slot_ret_flt_to_int", `fn f() -> i64 { return 2.5 }`],
    ["slot_ret_u8_to_i64", `fn f(x: u8) -> i64 { return x }\nfn main() -> i64 { return f(1) }`],
    ["slot_ret_ok_flt_to_int", `pub error E { X }\nfn f() -> i64 ! E { return 2.5 }\nfn main() -> i64 { return f() catch 0 }`],
    ["slot_field_flt_to_int", `struct S { x: i64 }\nfn f() -> i64 { var s: S = S { x: 1 }\ns.x = 2.5\nreturn s.x }`],
    ["slot_gen_td_bad", `fn g<T>(x: T) -> T { var y: T = x\ny = 2.5\nreturn y }\nfn f() -> i64 { return g<i64>(1) }`],
  ] as const) {
    const ld = compile(src, `${id}.jn`);
    const entry = ld.fns.main !== undefined ? "main" : "f";
    const out = run(ld, entry);
    assert.equal(out.kind, "illtyped", `--unchecked ${id} 必报 illtyped，实际 ${out.kind}: ${out.detail}`);
  }
});

test("B2b 返工（F1/F2/F3/N1）：泛型别名、Vec/SlotBuf/Bx<元组> 拓宽与反例、深层含参重赋值与跨模块/配对", () => {
  const compileChecked = (id: string, text: string): Loaded => {
    const cv = checkerVerdict({ id, corpus: "spec_corpus", knownGap: false, files: [{ name: `${id}.jn`, text }] });
    assert.equal(cv.verdict, "accepted", `${id} 应通过检查，实际：${cv.codes.join(",")}`);
    const ld = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })));
    assert.deepEqual(ld.unsupported, [], `${id} 不应含不支持的构造`);
    return ld;
  };

  // 1) F1：泛型别名 W<T>/O<T>/G<T>/GV<T> 局部/赋值/结构体字段/数组元素/Vec/闭包形参/函数形参/返回（固化 h02/h03/h04）
  const ldF1 = compileChecked(
    "b2b_rework_f1_alias",
    `
type W<T> = T
type O<T> = T?
type G<T> = (T, i64)
type GV<T> = Vec<T>
struct HS { w: W<i64>, g: G<i64> }
fn take_g(t: G<i64>) -> i64 {
  var u: G<i64> = t
  u.p0 = 5000000000
  return u.p0
}
fn mk_g() -> G<i64> {
  val a: (i32, i32) = (1, 2)
  return a
}
fn wp(mut x: W<i64>) -> void { x = 5000000000 }
fn test_f1() -> i64 {
  val a: i32 = 3
  val big: i64 = 5000000000
  val sm: (i32, i32) = (1, 2)
  var x: W<i64> = a
  x = 5000000000
  x = big
  var ox: O<i64> = a
  ox = 5000000000
  var t: G<i64> = sm
  t.p0 = 5000000000
  t.p0 = big
  var hs: HS = HS { w: a, g: sm }
  hs.w = 5000000000
  hs.g.p0 = 6000000000
  var arr: [2]W<i64> = [a, a]
  arr[0] = 5000000000
  var gv: GV<i64> = Vec.new()
  gv.push(a)
  gv[0] = 5000000000
  var v2: Vec<W<i64>> = Vec.new()
  v2.push(a)
  v2[0] = 5000000000
  var y: i64 = a
  wp(mut y)
  val cl = fn(p: W<i64>) -> i64 {
    var z: i64 = p
    z = 5000000000
    return z
  }
  var r: G<i64> = mk_g()
  r.p0 = 5000000000
  assert(x == 5000000000 && (ox ?? 0) == 5000000000 && t.p0 == 5000000000)
  assert(hs.w == 5000000000 && hs.g.p0 == 6000000000 && arr[0] == 5000000000)
  assert(gv[0] == 5000000000 && v2[0] == 5000000000 && y == 5000000000)
  assert(cl(a) == 5000000000 && take_g(sm) == 5000000000 && r.p0 == 5000000000)
  return 1
}
`,
  );
  assert.equal(call(ldF1, "test_f1"), 1n);

  // 2) F2 & F3：Vec<(i64, i64)> / SlotBuf<(i64, i64)> / Bx<(i64, i64)> 拓宽写入，与 Deep<T>/Wrap<T> 深层含参重赋值（固化 h05/h06/h07）
  const ldF23 = compileChecked(
    "b2b_rework_f2_f3",
    `
struct Bx<T> { v: T, o: T? }
impl<T> Bx<T> {
  fn put(mut self, own x: T) -> void { self.v = own x }
}
struct Deep<T> { pair: (T, i64), v: T }
struct Wrap<T> { inner: (T, (T, i64)) }
fn test_f2_f3() -> i64 {
  val a: i32 = 3
  val big: i64 = 5000000000
  val sm: (i32, i32) = (1, 2)
  val sm2: (i32, i32) = (3, 4)

  // Vec<(i64, i64)> 真实 tup<i64,i64> 字典拓宽推入 + 重赋值 + 写大数与已定宽 i64
  var vt: Vec<(i64, i64)> = Vec.new()
  vt.push(sm)
  vt[0].p0 = 5000000000
  vt[0].p0 = big
  vt[0] = sm2
  vt[0].p1 = 6000000000
  assert(vt[0].p0 == 3 && vt[0].p1 == 6000000000)

  // SlotBuf<(i64, i64)> 拓宽 put 后 take 再写分量
  var sb: SlotBuf<(i64, i64)> = SlotBuf.new(2)
  sb.put(sm)
  val taken: (i64, i64)? = sb.take(0)
  var tp: (i64, i64) = taken ?? (0, 0)
  tp.p0 = 5000000001
  assert(tp.p0 == 5000000001 && tp.p1 == 2)

  // Bx<(i64, i64)> 泛型结构体实例字段拓宽与重赋值
  var bt: Bx<(i64, i64)> = Bx<(i64, i64)> { v: sm, o: null }
  var bt1: (i64, i64) = bt.v
  bt1.p0 = 5000000002
  bt.put(sm2)
  var bt2: (i64, i64) = bt.v
  bt2.p0 = big
  assert(bt1.p0 == 5000000002 && bt2.p0 == 5000000000 && bt2.p1 == 4)

  // Bx<T> 推断构造 & Bx<f32>
  var bi: Bx<i64> = Bx { v: a, o: a }
  bi.v = 5000000000
  bi.o = 6000000000
  var bf: Bx<f32> = Bx { v: 1, o: null }
  val f32v: f32 = 2.5
  bf.v = f32v
  bf.o = 3
  assert(bi.v == 5000000000 && (bi.o ?? 0) == 6000000000 && bf.v == 2.5 && (bf.o ?? 0.0) == 3.0)

  // F3：Deep<T> / Wrap<T> 深层含参字段整体重赋值后再写字面量大数与已定宽 i64
  var d: Deep<i64> = Deep<i64> { pair: sm, v: a }
  d.pair = sm2
  d.pair.p0 = 5000000000
  d.pair.p0 = big
  assert(d.pair.p0 == 5000000000 && d.pair.p1 == 4)
  val nsm: (i32, (i32, i32)) = (1, (2, 3))
  var w: Wrap<i64> = Wrap<i64> { inner: nsm }
  w.inner.p1 = sm2
  w.inner.p1.p0 = 5000000003
  assert(w.inner.p1.p0 == 5000000003)
  return 1
}
`,
  );
  assert.equal(call(ldF23, "test_f2_f3"), 1n);

  // 3) F2 --unchecked 反例：Vec<(u8, u8)> 推入 (i64, i64) 必报 illtyped（固化 unchk/u23）
  const ldU23 = compile(
    `
fn main() -> i64 {
  val big: (i64, i64) = (5, 6)
  var v: Vec<(u8, u8)> = Vec.new()
  v.push(big)
  return 1
}
`,
    "u23_vec_tuple_narrow.jn",
  );
  const oU23 = run(ldU23, "main");
  assert.equal(oU23.kind, "illtyped", `Vec<(u8, u8)> 推入 (i64, i64) 必报 illtyped，实际 ${oU23.kind}: ${oU23.detail}`);

  // 4) 跨模块限定泛型别名（mod/case.jn:qualified_generic_alias）与配对 .jni/.jn（pair/，含 D314 galias）
  // 历史归档探针 docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes 只读，此处在临时目录按 R05 §1 Q4/Q6 构造等价夹具
  const accTmp = mkdtempSync(join(tmpdir(), "jenny-d314-slot-tags-"));
  try {
    const modDir = join(accTmp, "mod");
    const pairDir = join(accTmp, "pair");
    mkdirSync(modDir, { recursive: true });
    mkdirSync(pairDir, { recursive: true });
    writeFileSync(join(modDir, "Tapestry.toml"), '[package]\nname = "case"\nversion = "0.1.0"\n');
    writeFileSync(
      join(modDir, "units.jni"),
      "```jenny_decl\nmodule case.units\npub type Meters = i64\npub type G<T> = (T, i64)\npub struct Pt { pub x: u8, pub y: f64, pub t: (i64, u16) }\npub fn mk(a: i32) -> Meters\npub fn widen(a: u16) -> u64\npub fn mkg(a: (i32, i32)) -> G<i64>\n```\n",
    );
    writeFileSync(
      join(modDir, "units.jn"),
      "module case.units\npub fn mk(a: i32) -> Meters { return a }\npub fn widen(a: u16) -> u64 { return a }\npub fn mkg(a: (i32, i32)) -> G<i64> { return a }\n",
    );
    writeFileSync(
      join(modDir, "units2.jni"),
      "```jenny_decl\nmodule case.units2\npub type Meters = u8\npub struct Pt { pub x: f64, pub y: u8 }\npub fn mk(a: u8) -> Meters\n```\n",
    );
    writeFileSync(
      join(modDir, "units2.jn"),
      "module case.units2\npub fn mk(a: u8) -> Meters { return a }\n",
    );
    writeFileSync(
      join(modDir, "case.jn"),
      [
        "module case",
        "import case.units",
        "import case.units2",
        "import case.units.{Meters, Pt}",
        "type M2 = units.Meters",
        "fn qualified_generic_alias() -> i64 {",
        "  val a: (i32, i32) = (1, 2)",
        "  var t: units.G<i64> = units.mkg(a)",
        "  t.p0 = 5000000000",
        "  return if t.p0 == 5000000000 { 1 } else { 0 }",
        "}",
      ].join("\n") + "\n",
    );
    writeFileSync(join(pairDir, "Tapestry.toml"), '[package]\nname = "case"\nversion = "0.1.0"\n');
    writeFileSync(
      join(pairDir, "case.jni"),
      [
        "```jenny_decl",
        "module case",
        "pub type G<T> = (T, i64)",
        "pub struct Gauge {",
        "  pub v: u8",
        "  pub t: (i64, u16)",
        "  invariant self.v != 7",
        "}",
        "pub fn grow<T: i32 | i64>(x: T) -> T",
        "pub fn gauge(a: u8) -> u64",
        "pub fn tw(x: u16) -> u32",
        "pub fn clo(x: i32) -> i64",
        "pub fn wide_t(a: i32) -> i64",
        "pub fn galias(a: i32) -> i64",
        "```",
        "",
        "```jenny_test",
        "grow(1) => 2",
        "grow(4999999999) => 5000000000",
        "gauge(250) => 253",
        "tw(30000) => 60000",
        "clo(3) => 5000000003",
        "wide_t(2) => 5000000002",
        "galias(2) => 5000000002",
        "```",
      ].join("\n") + "\n",
    );
    writeFileSync(
      join(pairDir, "case.jn"),
      [
        "module case",
        "trait Twice { fn twice(self) -> Self }",
        "impl Twice for u16 { fn twice(self) -> u16 { return self * 2 } }",
        "pub fn grow<T: i32 | i64>(x: T) -> T { var y: T = x; y = y + 1; return y }",
        "pub fn gauge(a: u8) -> u64 { val sm: (i32, u8) = (1, 2); var g: Gauge = Gauge { v: a, t: sm }; g.v = g.v + 3; g.t.p0 = 5000000000; g.t.p1 = 65535; val r: u64 = g.v; return r }",
        "pub fn tw(x: u16) -> u32 { return x.twice() }",
        "pub fn clo(x: i32) -> i64 { val f = fn(y: i32) -> i64 { return y }; return f(x) + 5000000000 }",
        "pub fn wide_t(a: i32) -> i64 { var t: (i64, i64) = (a, a); t.p0 = 5000000000; return t.p0 + t.p1 }",
        "pub fn galias(a: i32) -> i64 { val sm: (i32, i32) = (a, a); var t: G<i64> = sm; t.p0 = 5000000000; return t.p0 + t.p1 }",
      ].join("\n") + "\n",
    );
    const modRun = runJennyInProcess(["run", join(modDir, "case.jn"), "--fn", "qualified_generic_alias"]);
    assert.equal(modRun.status, 0, `mod/case.jn:qualified_generic_alias 应 pass：${modRun.stdout}\n${modRun.stderr}`);
    const pairRun = runJennyInProcess(["run", join(pairDir, "case.jni")]);
    assert.equal(pairRun.status, 0, `pair/case.jni 7/7 应全 pass：${pairRun.stdout}\n${pairRun.stderr}`);
  } finally {
    rmSync(accTmp, { recursive: true, force: true });
  }
});

// ---- S2.4-3 T15 退役回归与 GC 托管堆端到端测试 --------------------------------------

function compileChecked(src: string, file: string, opts: RuntimeOptions = {}): Loaded {
  const verdict = checkerVerdict({
    id: file,
    corpus: "spec_corpus",
    files: [{ name: file, text: src }],
    knownGap: false,
  });
  assert.equal(
    verdict.verdict,
    "accepted",
    `${file} 须被静态检查器零诊断接受，实得 ${verdict.verdict} [${verdict.codes.join(", ")}]`,
  );
  const ld = load(verdict.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, opts);
  assert.deepEqual(ld.unsupported, [], `${file} 不应含 unsupported：${ld.unsupported.join("; ")}`);
  return ld;
}

/** 断言函数运行触发指定可恢复/致命故障名 */
function assertFault(ld: Loaded, name: string, fault: string): void {
  const o = run(ld, name);
  assert.equal(o.kind, "fault", `${name} 期望 fault(${fault})，实得 ${o.kind}: ${o.detail}`);
  assert.equal(o.fault, fault, `${name} 故障名不符：期望 ${fault}，实得 ${o.fault} (${o.detail})`);
}

/** 在 runOne 托管域内运行零参函数，断言 pass 并返回其整数结果 */
function runInt(ld: Loaded, name: string): bigint {
  const f = ld.fns[name];
  assert.ok(f !== undefined, `找不到函数 ${name}`);
  let ret: bigint | undefined;
  const o = runOne(ld, name, () => {
    const v = f();
    ret = intOf(v);
    return v;
  });
  assert.equal(o.kind, "pass", `${name} 须正常运行通过，实得 ${o.kind}: ${o.detail}`);
  return ret!;
}

test("S2.4-3 T15 退役回归：new gc、含 gc 名义型与 sizeof<gc fn> 均正常执行通过", () => {
  const ldNew = compileChecked(`
struct Node { x: i64 }
fn main() -> i64 {
  val g: gc Node = new gc Node { x: 1 }
  return g.x
}
`, "t15_retired_new_gc.jn");
  assert.equal(runInt(ldNew, "main"), 1n);

  const ldParam = compileChecked(`
struct Node { x: i64 }
struct Holder { g: gc Node }
fn touch(h: Holder) -> i64 { return h.g.x }
fn main() -> i64 {
  val h: Holder = Holder { g: new gc Node { x: 42 } }
  return touch(h)
}
`, "t15_retired_gc_nominal.jn");
  assert.equal(runInt(ldParam, "main"), 42n);

  const ldSizeof = compileChecked(`
fn main() -> usize {
  return sizeof<gc fn(i64) -> i64>()
}
`, "t15_retired_sizeof_gc_fn.jn");
  const outSizeof = run(ldSizeof, "main");
  assert.equal(outSizeof.kind, "pass", `sizeof<gc fn> 须正常运行通过，实得 ${outSizeof.kind}: ${outSizeof.detail}`);
});

test("S2.4-3 原位覆写 *g = rhs / *g op= rhs 保持身份与弱引用有效 + gc 判等/哈希/clone/weak C15", () => {
  const ld = compileChecked(`
struct Cell { v: i64 }
fn test_overwrite_and_identity() -> i64 {
  val g1: gc Cell = new gc Cell { v: 10 }
  val g2: gc Cell = g1
  val g3: gc Cell = g1.clone()
  val w: gc(weak) Cell = g1.weak()
  *g1 = Cell { v: 99 }
  val same_id: bool = (g1 == g2) && (g2 == g3) && (g1.hash() == g3.hash())
  val alive_after: bool = w.is_alive()
  val up_v: i64 = match w.upgrade() {
    some(u) -> u.v
    null -> -1
  }
  val n: gc i64 = new gc i64 { 5 }
  val wn: gc(weak) i64 = n.weak()
  *n += 7
  val num_ok: bool = (*n == 12) && wn.is_alive()
  if !same_id || !alive_after || !num_ok { return -100 }
  return up_v + *n
}

fn make_dead_weak() -> gc(weak) Cell {
  val tmp: gc Cell = new gc Cell { v: 7 }
  return tmp.weak()
}

fn test_weak_c15_dead() -> i64 {
  val w: gc(weak) Cell = make_dead_weak()
  val alive: bool = w.is_alive()
  val eq_null: bool = (w == null)
  val up_null: bool = match w.upgrade() {
    some(_) -> false
    null -> true
  }
  if !alive && eq_null && up_null { return 1 }
  return 0
}
`, "gc_overwrite_weak_c15.jn");
  assert.equal(runInt(ld, "test_overwrite_and_identity"), 111n);
  assert.equal(runInt(ld, "test_weak_c15_dead"), 1n);
});

test("S2.4-3 gc fn 捕获（copy gc / own String）与 gc dyn 擦除/虚派发/dyn_type_id/向下转型", () => {
  const ld = compileChecked(`
trait Show {
  fn show(self) -> i64
}
struct Btn { v: i64 }
struct Txt { v: i64 }
impl Show for Btn {
  fn show(self) -> i64 { return self.v }
}
impl Show for Txt {
  fn show(self) -> i64 { return self.v * 10 }
}

fn call_dyn(d: gc dyn Show) -> i64 {
  return d.show()
}

fn test_gc_fn_and_dyn() -> i64 {
  val b: gc Btn = new gc Btn { v: 41 }
  val tag: String = String.from_str("abc")
  val cb1: gc fn(i64) -> i64 = new gc fn[copy b, own tag](k: i64) -> i64 {
    return b.v + k + tag.len().as<i64>()
  }
  val cb2: gc fn(i64) -> i64 = cb1
  val r1: i64 = cb1(1)
  drop cb1
  val r2: i64 = cb2(2)

  val d: gc dyn Show = b
  val via_fn: i64 = call_dyn(d)
  val via_coerce: i64 = call_dyn(b)
  val tid_ok: bool = (d.dyn_type_id() == typeid<Btn>()) && (d.dyn_type_id() != typeid<Txt>())
  val dc_v: i64 = if d is Btn(btn) {
    btn.v
  } else {
    -1
  }
  val dc_miss: bool = if d is Txt(_) { false } else { true }
  if !tid_ok || !dc_miss { return -1 }
  return r1 + r2 + via_fn + via_coerce + dc_v
}
`, "gc_fn_and_dyn.jn");
  // r1 = 41+1+3 = 45, r2 = 41+2+3 = 46, via_fn = 41, via_coerce = 41, dc_v = 41 => 214
  assert.equal(runInt(ld, "test_gc_fn_and_dyn"), 214n);
});

test("S2.4-3 next/03 §8.4 经 gc 路径线性容器复制型 for 脱糖（Vec / [N]T / String UTF-8 / .iterate() / .enumerate() + realloc 不误报 STALE_REF）", () => {
  const ld = compileChecked(`
struct Node { v: i64 }
struct Holder {
  nums: Vec<i64>
  nodes: Vec<gc Node>
  arr: [3]i64
  text: String
}

fn test_gc_for_desugar() -> i64 {
  var ns: Vec<i64> = Vec.new()
  ns.push(1)
  ns.push(2)
  var nds: Vec<gc Node> = Vec.new()
  nds.push(new gc Node { v: 10 })
  nds.push(new gc Node { v: 20 })
  val h1: gc Holder = new gc Holder { nums: own ns, nodes: own nds, arr: [3]i64 { 3, 4, 5 }, text: String.from_str("a中b") }
  val h2: gc Holder = h1

  // 1) Vec<i64> 经 gc 路径：循环体内经别名 push 多次触发 realloc，不得误报 STALE_REF
  var sum_direct: i64 = 0
  for x in h1.nums {
    if x == 1 {
      h2.nums.push(10)
      h2.nums.push(20)
      h2.nums.push(30)
      h2.nums.push(40)
    }
    sum_direct += x
  }
  // 1 + 2 + 10 + 20 + 30 + 40 = 103

  // 2) .iterate() 与 .enumerate() 解包后走同一 §8.4 无视图路径
  var sum_iter: i64 = 0
  for x in h1.nums.iterate() {
    if x == 1 { h2.nums.push(5) }
    sum_iter += x
  }
  // 103 + 5 = 108

  var sum_enum: i64 = 0
  for i, x in h1.nums.enumerate() {
    if i == 0 { h2.nums.push(7) }
    sum_enum += i.as<i64>() + x
  }
  // len=8, sum(x)=108+7=115, sum(i)=0+1+2+3+4+5+6+7=28 => 143

  // 3) Vec<gc Node> 经 gc 路径：循环体经别名清空容器，当前元素 n 经 retain 存活，下一轮自然退出
  var sum_nodes: i64 = 0
  for n in h1.nodes {
    h2.nodes.clear()
    sum_nodes += n.v
  }
  // 只访问首元素 10，清空后第 2 轮 1 >= 0 退出

  // 4) [3]i64 经 gc 路径
  var sum_arr: i64 = 0
  for a in h1.arr {
    sum_arr += a
  }
  // 3 + 4 + 5 = 12

  // 5) String UTF-8 经 gc 路径：按 Unicode 标量 char 计数并精确解出多字节字符 '中'（非 UTF-8 字节或 UTF-16 码元）
  var char_cnt: i64 = 0
  var has_mid: i64 = 0
  for ch in h1.text {
    if ch == '中' { has_mid = 1 }
    char_cnt += 1
  }
  // char_cnt = 3, has_mid = 1

  if sum_direct != 103 || sum_iter != 108 || sum_enum != 143 || sum_nodes != 10 || sum_arr != 12 || char_cnt != 3 || has_mid != 1 {
    return -1
  }
  return sum_direct + sum_iter + sum_enum + sum_nodes + sum_arr + char_cnt + has_mid
}
`, "gc_for_desugar.jn");
  assert.equal(runInt(ld, "test_gc_for_desugar"), 380n);
});

test("S2.5 退役 T16 双探针（转为 RUNTIME_BORROW_VIOLATION）与 S2.7-2 退役 T17 强环域结束自动回收", () => {
  // 1) Window 1a（原 T16，S2.5 退役）：两份 gc Holder 别名，经 h1.child 模式借用，回调里 h2.child = null 触发 KB 写检查点报 RUNTIME_BORROW_VIOLATION
  const ldW1a = compileChecked(`
struct Child { v: i64 }
struct Holder { child: heap? Child }
impl Child {
  fn read_after(self, killer: fn() -> void) -> i64 {
    killer()
    return self.v
  }
}
fn probe_t16_alias_clear() -> i64 {
  val h1: gc Holder = new gc Holder { child: new heap Child { v: 77 } }
  val h2: gc Holder = h1
  val kill = fn[copy h2]() -> void {
    h2.child = null
  }
  if h1.child is some(c) {
    return c.read_after(kill)
  }
  return 0
}
`, "t16_window1a_alias_clear.jn");
  assertFault(ldW1a, "probe_t16_alias_clear", "RUNTIME_BORROW_VIOLATION");

  // 2) Window 1b（原 T16，S2.5 退役）：gc 路径 for 遍历 UniqueMove 元素（含 heap 字段），每轮登记 KB(Read)，别名 b2.items.clear() 报 RUNTIME_BORROW_VIOLATION
  const ldW1b = compileChecked(`
struct Item { v: i64, p: heap i64 }
struct Bag { items: Vec<Item> }
fn probe_t16_for_unique_clear() -> i64 {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 11, p: new heap i64 { 1 } })
  val b1: gc Bag = new gc Bag { items: own xs }
  val b2: gc Bag = b1
  for x in b1.items {
    b2.items.clear()
    return x.v
  }
  return 0
}
`, "t16_window1b_for_unique_clear.jn");
  assertFault(ldW1b, "probe_t16_for_unique_clear", "RUNTIME_BORROW_VIOLATION");

  // 3) 原窗口 2（S2.7-2 已退役 T17）：2 节点强环正常返回时，cyclic 域结束第 2.2/5 步自动回收并判 pass
  const ldW2 = compileChecked(`
struct Ring { next: gc? Ring }
fn make_cycle() -> i64 {
  val a: gc Ring = new gc Ring { next: null }
  val b: gc Ring = new gc Ring { next: a }
  a.next = b
  return 1
}
`, "t17_window2_cycle.jn");
  const oW2 = run(ldW2, "make_cycle");
  assert.equal(oW2.kind, "pass", `T17 退役后 cyclic 强环域结束须自动回收判 pass，实得 ${oW2.kind}: ${oW2.detail}`);
  assert.equal(ldW2.rt.gcSnapshot().aliveIds.length, 0);
});

test("S2.4-3 ownArg shared 值（String）端到端回归（核对补充 #10，SOP §4.3）", () => {
  const ld = compileChecked(`
fn consume_str(own s: String) -> isize {
  return s.len()
}
fn main() -> i64 {
  val s: String = String.from_str("jenny")
  val a: isize = consume_str(own s.clone())
  val b: isize = s.len()
  return (a + b).as<i64>()
}
`, "own_arg_shared_string.jn");
  assert.equal(runInt(ld, "main"), 10n);
});

// ============================================================================
// S2.5：gc 隐式守卫 KA / KB 端到端源码层正反例矩阵（7 类借用、5 类写检查点、求值时序、两跳 KA、OptChain、溢出、域结束）
// ============================================================================

test("S2.5 借用 1/2/3 类：方法接收者（含 gc dyn）、默认只读实参（含标量）、mut 实参（含整对象多字段）正反例", () => {
  const ld = compileChecked(`
import std.mem

trait Show {
  fn show_with(self, cb: fn() -> void) -> i64
}
struct Inner { v: i64 }
impl Inner {
  fn read_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.v
  }
}
struct Box2 {
  x: i64
  a: i64
  b: i64
  inner: Inner
}
impl Show for Box2 {
  fn show_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.x
  }
}
impl Box2 {
  fn read_m(self, cb: fn() -> void) -> i64 {
    cb()
    return self.x
  }
  fn mut_m(mut self, cb: fn() -> void) -> i64 {
    self.x += 1
    cb()
    return self.x
  }
  fn set_val(mut self, v: i64) -> i64 {
    self.x = v
    return self.x
  }
}

fn read_box(b: Box2, cb: fn() -> void) -> i64 {
  cb()
  return b.x
}
fn read_inner(i: Inner, cb: fn() -> void) -> i64 {
  cb()
  return i.v
}
fn mut_box(mut b: Box2, cb: fn() -> void) -> i64 {
  b.x += 10
  cb()
  return b.x
}
fn take_mut_and_ro(mut a: i64, b: i64) -> i64 {
  a += b
  return a
}
fn noop() -> void {}

fn pos_all() -> i64 {
  val g: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val r1: i64 = g.read_m(noop)
  val r2: i64 = g.mut_m(noop)
  val r3: i64 = g.inner.read_with(noop)
  val d: gc dyn Show = g
  val r4: i64 = d.show_with(noop)
  val r5: i64 = read_box(*g, noop)
  val r6: i64 = read_inner(g.inner, noop)
  val r7: i64 = mut_box(mut *g, noop)
  // 守卫全部释放后可以正常覆写
  g.x = 100
  return r1 + r2 + r3 + r4 + r5 + r6 + r7 + g.x
}

fn neg_method_read_alias_write() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  val cb = fn[copy g2]() -> void { g2.x = 99 }
  return g1.read_m(cb)
}

fn neg_method_mut_alias_read() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  val cb = fn[copy g2]() -> void { g2.read_m(noop) }
  return g1.mut_m(cb)
}

fn neg_dyn_method_alias_write() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  val d: gc dyn Show = g1
  val cb = fn[copy g2]() -> void { g2.x = 99 }
  return d.show_with(cb)
}

fn neg_ro_arg_alias_write() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  val cb = fn[copy g2]() -> void { g2.x = 99 }
  return read_box(*g1, cb)
}

fn neg_ro_scalar_arg_conflict() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  return g1.set_val(g2.x)
}

fn neg_mut_arg_alias_write() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  val cb = fn[copy g2]() -> void { g2.x = 99 }
  return mut_box(mut *g1, cb)
}

fn neg_whole_obj_mem_swap_fields() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  mem.swap(mut g1.a, mut g2.b)
  return g1.a + g1.b
}

fn neg_whole_obj_mut_and_ro_fields() -> i64 {
  val g1: gc Box2 = new gc Box2 { x: 5, a: 1, b: 2, inner: Inner { v: 7 } }
  val g2: gc Box2 = g1
  return take_mut_and_ro(mut g1.a, g2.b)
}
`, "s25_borrow_classes_123.jn");
  // r1=5, r2=6, r3=7, r4=6, r5=6, r6=7, r7=16, g.x=100 => 153
  assert.equal(runInt(ld, "pos_all"), 153n);
  assertFault(ld, "neg_method_read_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_method_mut_alias_read", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_dyn_method_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_ro_arg_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_ro_scalar_arg_conflict", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_mut_arg_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_whole_obj_mem_swap_fields", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_whole_obj_mut_and_ro_fields", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 借用 4 类：模式借用绑定（match / 臂守卫 / if is && / guard is / while is / val 解构）正反例", () => {
  const ld = compileChecked(`
struct Payload { v: i64, p: heap i64 }
enum Boxed {
  Full(Payload)
  Copy(i64)
  Empty
}
struct Holder {
  item: Boxed
  opt: heap? Payload
  pair: (Payload, i64)
}

fn pos_patterns() -> i64 {
  val h1: gc Holder = new gc Holder {
    item: Boxed.Full(Payload { v: 10, p: new heap i64 { 1 } }),
    opt: new heap Payload { v: 20, p: new heap i64 { 2 } },
    pair: (Payload { v: 30, p: new heap i64 { 3 } }, 4)
  }
  val h2: gc Holder = h1
  var acc: i64 = 0

  // 1) match 臂守卫为假后必须先释守卫，下一臂写 h2 不冲突
  acc += match h1.item {
    Boxed.Full(x) if x.v > 100 -> x.v
    _ -> {
      h2.item = Boxed.Copy(7)
      1
    }
  }
  // 2) Copy 变体是复制绑定，不登记 KB，分支内写 h2 允许
  acc += match h1.item {
    Boxed.Copy(n) -> {
      h2.item = Boxed.Empty
      n
    }
    _ -> 0
  }
  // 3) if is && 右侧为假，必须先释左侧守卫再进 else 写 h2.opt = null
  if h1.opt is some(c) && c.v > 100 {
    acc += c.v
  } else {
    h2.opt = null
    acc += 2
  }
  // 4) val 解构借用绑定
  if true {
    val (p, k) = h1.pair
    acc += p.v + k
  }
  h2.pair = (Payload { v: 40, p: new heap i64 { 4 } }, 5)
  // 5) guard is 绑定在块尾释放
  if true {
    guard h1.pair is (p2, _) else { return -1 }
    acc += p2.v
  }
  h2.item = Boxed.Copy(9)
  return acc
}

fn neg_match_arm_guard_alias_write() -> i64 {
  val h1: gc Holder = new gc Holder {
    item: Boxed.Full(Payload { v: 10, p: new heap i64 { 1 } }),
    opt: null,
    pair: (Payload { v: 1, p: new heap i64 { 1 } }, 0)
  }
  val h2: gc Holder = h1
  val check_and_mutate = fn[copy h2](x: Payload) -> bool {
    h2.item = Boxed.Empty
    return x.v > 0
  }
  return match h1.item {
    Boxed.Full(x) if check_and_mutate(x) -> x.v
    _ -> 0
  }
}

fn neg_if_is_and_rhs_alias_write() -> i64 {
  val h1: gc Holder = new gc Holder {
    item: Boxed.Empty,
    opt: new heap Payload { v: 20, p: new heap i64 { 2 } },
    pair: (Payload { v: 1, p: new heap i64 { 1 } }, 0)
  }
  val h2: gc Holder = h1
  val check_and_mutate = fn[copy h2](c: Payload) -> bool {
    h2.opt = null
    return c.v > 0
  }
  if h1.opt is some(c) && check_and_mutate(*c) {
    return c.v
  }
  return 0
}

fn neg_val_destructure_alias_write() -> i64 {
  val h1: gc Holder = new gc Holder {
    item: Boxed.Empty,
    opt: null,
    pair: (Payload { v: 30, p: new heap i64 { 3 } }, 4)
  }
  val h2: gc Holder = h1
  val (p, _) = h1.pair
  h2.pair = (Payload { v: 0, p: new heap i64 { 0 } }, 0)
  return p.v
}
`, "s25_borrow_class4_patterns.jn");
  // acc: 1 + 7 + 2 + 34 + 40 = 84
  assert.equal(runInt(ld, "pos_patterns"), 84n);
  assertFault(ld, "neg_match_arm_guard_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_if_is_and_rhs_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_val_destructure_alias_write", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 借用 5 类：可空窄化守卫（if != null / == null else / guard / while / && / 栈局部边界 / 整对象同字段冲突）", () => {
  const ld = compileChecked(`
struct Node {
  opt: i64?
  n: i64
}

fn pos_narrow() -> i64 {
  val g: gc Node = new gc Node { opt: 10, n: 1 }
  val g2: gc Node = g
  var acc: i64 = 0

  if g.opt != null {
    acc += g.opt
  }
  // 退出后可写
  g2.n = 2

  if g.opt == null {
    acc += 0
  } else {
    acc += g.opt ?? 0
  }
  g2.n = 3

  // && 左侧窄化、右侧为假 → 须先释放左侧守卫再进 else 写 g2.n
  if g.opt != null && g.n > 100 {
    acc += g.opt
  } else {
    g2.n = 4
    acc += 5
  }

  // guard 窄化在块结束释放
  if true {
    guard g.opt != null else { return -1 }
    acc += g.opt
  }
  g2.opt = null

  // 栈局部 p: gc? Node 窄化不挂守卫，分支内写 p.n = 7 放行
  val p: gc? Node = g
  if p != null {
    p.n = 7
    acc += p.n
  }
  return acc
}

fn neg_narrow_alias_null() -> i64 {
  val g1: gc Node = new gc Node { opt: 10, n: 1 }
  val g2: gc Node = g1
  if g1.opt != null {
    g2.opt = null
    return g1.opt
  }
  return 0
}

fn neg_narrow_same_obj_other_field() -> i64 {
  val g: gc Node = new gc Node { opt: 10, n: 1 }
  if g.opt != null {
    g.n = 1
    return g.opt
  }
  return 0
}

fn neg_guard_narrow_alias_write() -> i64 {
  val g1: gc Node = new gc Node { opt: 10, n: 1 }
  val g2: gc Node = g1
  guard g1.opt != null else { return 0 }
  g2.opt = null
  return g1.opt
}

fn neg_while_narrow_alias_write() -> i64 {
  val g1: gc Node = new gc Node { opt: 10, n: 1 }
  val g2: gc Node = g1
  while g1.opt != null {
    g2.opt = null
    break
  }
  return 0
}
`, "s25_borrow_class5_narrow.jn");
  // acc: 10 + 10 + 5 + 10 + 7 = 42
  assert.equal(runInt(ld, "pos_narrow"), 42n);
  assertFault(ld, "neg_narrow_alias_null", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_narrow_same_obj_other_field", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_guard_narrow_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_while_narrow_alias_write", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 借用 6/7 类：栈闭包借用捕获（Read / mut Write）与 §8.4 for UniqueMove（含 .iterate/.enumerate/break/continue）", () => {
  const ld = compileChecked(`
struct Item { v: i64, p: heap i64 }
struct Bag {
  x: i64
  items: Vec<Item>
}

fn apply(cb: fn() -> i64) -> i64 {
  return cb()
}

fn pos_closure_and_for() -> i64 {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 10, p: new heap i64 { 1 } })
  xs.push(Item { v: 20, p: new heap i64 { 2 } })
  xs.push(Item { v: 30, p: new heap i64 { 3 } })
  val b1: gc Bag = new gc Bag { x: 5, items: own xs }
  val b2: gc Bag = b1
  var acc: i64 = 0

  // 1) 栈闭包借用捕获作为直接实参（调用返回即释）
  acc += apply(fn[rx = b1.x]() -> i64 { return rx })
  b2.x = 6
  acc += apply(fn[mut mx = b1.x]() -> i64 {
    mx += 4
    return mx
  })
  b2.x = 12

  // 2) 栈闭包绑定于块内 val，出块释放后可写
  if true {
    val cb = fn[rx = b1.x]() -> i64 { return rx }
    acc += cb()
  }
  b2.x = 13

  // 3) for UniqueMove 正常遍历 + continue + break 均释放守卫
  for it in b1.items {
    if it.v == 20 { continue }
    acc += it.v
    if it.v == 30 { break }
  }
  b2.items.push(Item { v: 40, p: new heap i64 { 4 } })

  for i, it in b1.items.enumerate() {
    if i == 0 { acc += it.v }
  }
  b2.items.clear()
  return acc
}

fn neg_closure_ro_cap_alias_write() -> i64 {
  val b1: gc Bag = new gc Bag { x: 5, items: Vec.new() }
  val b2: gc Bag = b1
  val cb = fn[rx = b1.x]() -> i64 { return rx }
  b2.x = 99
  return cb()
}

fn neg_closure_mut_cap_alias_write() -> i64 {
  val b1: gc Bag = new gc Bag { x: 5, items: Vec.new() }
  val b2: gc Bag = b1
  val cb = fn[mut mx = b1.x]() -> i64 { mx += 1; return mx }
  b2.x = 99
  return cb()
}

fn neg_for_unique_enumerate_alias_write() -> i64 {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 11, p: new heap i64 { 1 } })
  val b1: gc Bag = new gc Bag { x: 0, items: own xs }
  val b2: gc Bag = b1
  for _, it in b1.items.enumerate() {
    b2.x = 7
    return it.v
  }
  return 0
}
`, "s25_borrow_classes_67.jn");
  // acc: 5 + 10 + 12 + (10 + 30) + 10 = 77
  assert.equal(runInt(ld, "pos_closure_and_for"), 77n);
  assertFault(ld, "neg_closure_ro_cap_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_closure_mut_cap_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_for_unique_enumerate_alias_write", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 写检查点封闭集（字段 / 内联数组容器 / *g = rhs 与 *g += 1 / take() / GC-D5 回滚 / 自身写入不冲突）", () => {
  const ld = compileChecked(`
import std.mem

struct Child { v: i64 }
struct Boxed {
  x: i64
  arr: [2]i64
  items: Vec<i64>
  slot: heap? Child
  child: gc? Child
}
impl Boxed {
  fn read_with(self, cb: fn() -> void) -> i64 {
    cb()
    return self.x
  }
  fn mut_self_write(mut self) -> i64 {
    self.x = 50
    self.arr[0] = 5
    return self.x + self.arr[0]
  }
}

fn pos_writes() -> i64 {
  var vs: Vec<i64> = Vec.new()
  vs.push(1)
  val g: gc Boxed = new gc Boxed {
    x: 10,
    arr: [2]i64 { 1, 2 },
    items: own vs,
    slot: new heap Child { v: 7 },
    child: new gc Child { v: 8 }
  }
  g.x = 11
  g.arr[0] = 20
  g.items[0] = 30
  g.x += 1
  val taken1: heap? Child = g.slot.take()
  g.slot = new heap Child { v: 9 }
  val taken2: heap? Child = mem.take(mut g.slot)
  val self_res: i64 = g.mut_self_write()
  val n: gc i64 = new gc i64 { 4 }
  *n = 10
  *n += 5
  var acc: i64 = self_res + *n + g.items[0]
  if taken1 is some(c1) { acc += c1.v }
  if taken2 is some(c2) { acc += c2.v }
  return acc
}

fn neg_deref_overwrite() -> i64 {
  val g1: gc i64 = new gc i64 { 10 }
  val g2: gc i64 = g1
  val cb = fn[copy g2]() -> void { *g2 = 20 }
  val read_i = fn(x: i64, f: fn() -> void) -> i64 { f(); return x }
  return read_i(*g1, cb)
}

fn neg_deref_compound_assign() -> i64 {
  val g1: gc i64 = new gc i64 { 10 }
  val g2: gc i64 = g1
  val cb = fn[copy g2]() -> void { *g2 += 1 }
  val read_i = fn(x: i64, f: fn() -> void) -> i64 { f(); return x }
  return read_i(*g1, cb)
}

fn neg_index_write() -> i64 {
  var vs: Vec<i64> = Vec.new()
  vs.push(1)
  val g1: gc Boxed = new gc Boxed { x: 1, arr: [2]i64 { 1, 2 }, items: own vs, slot: null, child: null }
  val g2: gc Boxed = g1
  val cb = fn[copy g2]() -> void { g2.items[0] = 9 }
  return g1.read_with(cb)
}

fn neg_nullable_take() -> i64 {
  val g1: gc Boxed = new gc Boxed { x: 1, arr: [2]i64 { 1, 2 }, items: Vec.new(), slot: new heap Child { v: 7 }, child: null }
  val g2: gc Boxed = g1
  val cb = fn[copy g2]() -> void { val _: heap? Child = g2.slot.take() }
  return g1.read_with(cb)
}

fn neg_mem_take() -> i64 {
  val g1: gc Boxed = new gc Boxed { x: 1, arr: [2]i64 { 1, 2 }, items: Vec.new(), slot: new heap Child { v: 7 }, child: null }
  val g2: gc Boxed = g1
  val cb = fn[copy g2]() -> void { val _: heap? Child = mem.take(mut g2.slot) }
  return g1.read_with(cb)
}

fn neg_strong_field_write_rollback() -> i64 {
  val g1: gc Boxed = new gc Boxed { x: 1, arr: [2]i64 { 1, 2 }, items: Vec.new(), slot: null, child: null }
  val g2: gc Boxed = g1
  val c: gc Child = new gc Child { v: 99 }
  val cb = fn[copy g2, copy c]() -> void { g2.child = c }
  return g1.read_with(cb)
}
`, "s25_write_checkpoints.jn");
  // self_res=55, *n=15, items[0]=30, c1=7, c2=9 => 116
  assert.equal(runInt(ld, "pos_writes"), 116n);
  assertFault(ld, "neg_deref_overwrite", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_deref_compound_assign", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_index_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_nullable_take", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_mem_take", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_strong_field_write_rollback", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 求值时序、mut 预订（Reserve → Write）、两跳 KA 保活（T13 源码版）与上游断边保活", () => {
  const ld = compileChecked(`
struct Child {
  v: i64
  items: Vec<i64>
}
impl Child {
  fn read_after(self, cb: fn() -> void) -> i64 {
    cb()
    return self.v
  }
  fn take_arg(self, x: i64) -> i64 {
    return self.v + x
  }
}
struct Owner {
  child: gc? Child
}
struct Owner2 {
  child: gc Child
}
struct Bag {
  items: Vec<i64>
}

fn clear_bag(mut b: Bag) -> i64 {
  b.items.clear()
  return 7
}

fn bar_mut(mut b: Bag) -> i64 {
  b.items.push(1)
  return 1
}

fn take_two_ro_i64(a: Bag, b: i64) -> i64 {
  return a.items.len().as<i64>() + b
}

fn take_mut_and_ro_bag(mut a: Bag, b: Bag) -> i64 {
  a.items.push(b.items.len().as<i64>())
  return a.items.len().as<i64>()
}

fn extend_items(mut dst: Vec<i64>, src: Vec<i64>) -> i64 {
  dst.push(src.len().as<i64>())
  return dst.len().as<i64>()
}

// 正例 1：g.items.push(g.items.len()) — 外层 Reserve 放行内层只读 len()，退出后升级 Write 成功
fn pos_reserve_push_len() -> i64 {
  var vs: Vec<i64> = Vec.new()
  vs.push(10)
  vs.push(20)
  val g: gc Bag = new gc Bag { items: own vs }
  g.items.push(g.items.len().as<i64>())
  return g.items[2]
}

// 正例 2：两跳 KA 保活（T13 源码版）— owner.child.read_after(kill) 内将 owner.child 替换/置空，退出后 child 立即析构 1 次
fn pos_two_hop_ka_t13() -> i64 {
  val c2: gc Child = new gc Child { v: 42, items: Vec.new() }
  val wc: gc(weak) Child = c2.weak()
  val o3: gc Owner2 = new gc Owner2 { child: c2 }
  drop c2
  val o4: gc Owner2 = o3
  val kill2 = fn[copy o4]() -> void { o4.child = new gc Child { v: 1, items: Vec.new() } }
  val got: i64 = o3.child.read_after(kill2)
  // kill2 替换了 o4.child，但旧 c2 凭 KA 存活到 read_after 退出后立即析构，wc 此时必须已失效
  if got != 42 || wc.is_alive() { return -1 }
  return got + 1
}

// 正例 3：后面实参断开上游边保活（owner.child.take_arg(kill) 与 owner.child.items.push(kill(mut *owner_alias))）
fn pos_later_arg_severs_upstream() -> i64 {
  // 1) 两跳只读接收者 + 后面实参断边
  val c1: gc Child = new gc Child { v: 30, items: Vec.new() }
  val w1: gc(weak) Child = c1.weak()
  val oa: gc Owner2 = new gc Owner2 { child: c1 }
  drop c1
  val ob: gc Owner2 = oa
  val kill_a = fn[copy ob]() -> i64 {
    ob.child = new gc Child { v: 0, items: Vec.new() }
    return 5
  }
  val r1: i64 = oa.child.take_arg(kill_a())
  if r1 != 35 || w1.is_alive() { return -1 }

  // 2) mut 接收者预订期 KA 保活：ow2.child.items.push(kill_ow2(mut *ow_alias))
  val c3: gc Child = new gc Child { v: 2, items: Vec.new() }
  val w3: gc(weak) Child = c3.weak()
  val ow2: gc Owner2 = new gc Owner2 { child: c3 }
  drop c3
  val ow_alias: gc Owner2 = ow2
  val kill_ow2 = fn(mut o: Owner2) -> i64 {
    o.child = new gc Child { v: 0, items: Vec.new() }
    return 88
  }
  ow2.child.items.push(kill_ow2(mut *ow_alias))
  // c3 凭 Reserve 阶段的 KA 保活到 push 返回，随后立即析构（w3 失效）
  if w3.is_alive() { return -2 }
  return r1 + 2
}

// 反例 1：f(*g1, bar(mut *g2))
fn neg_ro_then_inner_mut() -> i64 {
  val g1: gc Bag = new gc Bag { items: Vec.new() }
  val g2: gc Bag = g1
  return take_two_ro_i64(*g1, bar_mut(mut *g2))
}

// 反例 2：g1.items.push(clear(mut *g2)) — 锁定 M8（撤回 mut 预订会漏报）
fn neg_reserve_then_inner_mut() -> i64 {
  var vs: Vec<i64> = Vec.new()
  vs.push(1)
  val g1: gc Bag = new gc Bag { items: own vs }
  val g2: gc Bag = g1
  g1.items.push(clear_bag(mut *g2))
  return 0
}

// 反例 3：extend_items(mut g1.items, g2.items) — Reserve 遇同调用后续读实参在入口升级报 RBV
fn neg_reserve_then_ro_arg() -> i64 {
  val g1: gc Bag = new gc Bag { items: Vec.new() }
  val g2: gc Bag = g1
  return extend_items(mut g1.items, g2.items)
}

// 反例 4：f(mut *g1, *g2)
fn neg_mut_and_ro_alias() -> i64 {
  val g1: gc Bag = new gc Bag { items: Vec.new() }
  val g2: gc Bag = g1
  return take_mut_and_ro_bag(mut *g1, *g2)
}
`, "s25_timing_and_two_hop.jn");
  assert.equal(runInt(ld, "pos_reserve_push_len"), 2n);
  assert.equal(runInt(ld, "pos_two_hop_ka_t13"), 43n);
  assert.equal(runInt(ld, "pos_later_arg_severs_upstream"), 37n);
  assertFault(ld, "neg_ro_then_inner_mut", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_reserve_then_inner_mut", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_reserve_then_ro_arg", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_mut_and_ro_alias", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 OptChainExpr 专项（核对补充 #1）：判空读取不挂窄化守卫 + 作借用实参正反例", () => {
  const ld = compileChecked(`
struct Inner { f: i64 }
struct Host {
  opt: heap? Inner
  n: i64
}

fn read_opt_i64(x: i64?, cb: fn() -> void) -> i64 {
  cb()
  return x ?? 0
}
fn noop() -> void {}

// 1) 正例：if g.opt?.f != null { g.n = 2 } 只是普通判空读取，不形成窄化区间、不挂守卫
fn pos_optchain_cmp_no_guard() -> i64 {
  val g: gc Host = new gc Host { opt: new heap Inner { f: 15 }, n: 1 }
  if g.opt?.f != null {
    g.n = 2
  }
  return g.n
}

// 2) 正例：foo(g.opt?.f) 与 foo(p?.f) 无别名冲突（含 p == null 短路）
fn pos_optchain_args() -> i64 {
  val g: gc Host = new gc Host { opt: new heap Inner { f: 15 }, n: 1 }
  val p: gc? Inner = new gc Inner { f: 25 }
  val q: gc? Inner = null
  val a: i64 = read_opt_i64(g.opt?.f, noop)
  val b: i64 = read_opt_i64(p?.f, noop)
  val c: i64 = read_opt_i64(q?.f, noop)
  return a + b + c
}

// 3) 反例：foo(g.opt?.f, killer) 期间别名写 g2.opt = null 报 RUNTIME_BORROW_VIOLATION
fn neg_optchain_field_arg_alias_write() -> i64 {
  val g1: gc Host = new gc Host { opt: new heap Inner { f: 15 }, n: 1 }
  val g2: gc Host = g1
  val kill = fn[copy g2]() -> void { g2.opt = null }
  return read_opt_i64(g1.opt?.f, kill)
}

// 4) 反例：foo(p?.f, killer) 期间别名写 p2.f = 99 报 RUNTIME_BORROW_VIOLATION
fn neg_optchain_local_gc_arg_alias_write() -> i64 {
  val raw: gc Inner = new gc Inner { f: 25 }
  val p: gc? Inner = raw
  val kill = fn[copy raw]() -> void { raw.f = 99 }
  return read_opt_i64(p?.f, kill)
}
`, "s25_optchain.jn");
  assert.equal(runInt(ld, "pos_optchain_cmp_no_guard"), 2n);
  assert.equal(runInt(ld, "pos_optchain_args"), 40n);
  assertFault(ld, "neg_optchain_field_arg_alias_write", "RUNTIME_BORROW_VIOLATION");
  assertFault(ld, "neg_optchain_local_gc_arg_alias_write", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 BORROW_COUNT_OVERFLOW（gcKbReadMax=2）与非正常出口（return / break / continue / ?）守卫全释放 + 域结束断言", () => {
  // 1) gcKbReadMax = 2 注入：3 层嵌套只读守卫触发 BORROW_COUNT_OVERFLOW
  const ldOv = compileChecked(`
struct Node { v: i64 }
fn r3(a: Node, b: Node, c: Node) -> i64 {
  return a.v + b.v + c.v
}
fn trigger_kb_overflow() -> i64 {
  val g: gc Node = new gc Node { v: 1 }
  return r3(*g, *g, *g)
}
`, "s25_kb_overflow.jn", { gcKbReadMax: 2 });
  assertFault(ldOv, "trigger_kb_overflow", "BORROW_COUNT_OVERFLOW");

  // 2) 非正常出口（return / break / continue / ?）守卫全部按 LIFO 释放，域结束零残留
  const ldExits = compileChecked(`
error Boom { Fail }
struct Item { v: i64, p: heap i64 }
struct Host {
  opt: i64?
  items: Vec<Item>
}

fn may_fail(flag: bool) -> i64 ! Boom {
  if flag { raise Boom.Fail }
  return 1
}

fn take_and_add(a: Host, x: i64) -> i64 {
  return a.items.len().as<i64>() + x
}

fn test_early_return(h: gc Host) -> i64 {
  if h.opt != null {
    return h.opt
  }
  return 0
}

fn test_propagate_in_arg(h: gc Host) -> i64 ! Boom {
  return take_and_add(*h, may_fail(true)?)
}

fn test_propagate_in_narrow(h: gc Host) -> i64 ! Boom {
  if h.opt != null {
    val _: i64 = may_fail(true)?
    return h.opt
  }
  return 0
}

fn test_all_non_normal_exits() -> i64 {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 1, p: new heap i64 { 1 } })
  xs.push(Item { v: 2, p: new heap i64 { 2 } })
  val h: gc Host = new gc Host { opt: 10, items: own xs }
  var acc: i64 = test_early_return(h)
  acc += test_propagate_in_arg(h) catch _ { 20 }
  acc += test_propagate_in_narrow(h) catch _ { 30 }
  for it in h.items {
    if it.v == 1 { continue }
    acc += it.v
    break
  }
  // 全部非正常出口结束后，h 必须无残留守卫（可写）
  h.opt = null
  return acc
}
`, "s25_non_normal_exits.jn");
  // acc: 10 + 20 + 30 + 2 = 62
  assert.equal(runInt(ldExits, "test_all_non_normal_exits"), 62n);

  // 3) 域结束残留守卫断言：runOne 正常出口若 activeGuards 非空必须判 fail 并报告残留守卫
  const ldLeak = compileChecked(`
fn ok_noop() -> i64 { return 1 }
`, "s25_domain_end_guard_leak.jn");
  const outLeak = runOne(ldLeak, "manual_leaked_guard", () => {
    const g = ldLeak.rt.gcAlloc("LeakNode", ldLeak.rt.int(1n, "i64"), "leak_test");
    ldLeak.rt.gcEnterGuard(g, "Read", "leaked_site");
    return ldLeak.rt.int(1n, "i64");
  });
  assert.equal(outLeak.kind, "fail", `域结束有残留守卫须判 fail，实得 ${outLeak.kind}: ${outLeak.detail}`);
  assert.match(outLeak.detail, /守卫/);
});

test("S2.5 返工 D-1：两跳 gc 路径 for 遍历每轮重读（H14 UniqueMove / H15 复制型 / 非位置根单次求值 / 当轮 O 读锁）", () => {
  const ld = compileChecked(`
struct Item { v: i64, p: heap i64 }
struct Bag { items: Vec<Item>, n: i64 }
struct Owner { child: gc Bag }
struct NBag { items: Vec<i64> }
struct NOwner { child: gc NBag }
struct Counter { calls: i64 }

fn mk_bag(k: i64) -> gc Bag {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: k, p: new heap i64 { k } })
  xs.push(Item { v: k * 10, p: new heap i64 { k * 10 } })
  xs.push(Item { v: k * 100, p: new heap i64 { k * 100 } })
  return new gc Bag { items: own xs, n: 0 }
}

fn mk_nbag(k: i64) -> gc NBag {
  var xs: Vec<i64> = Vec.new()
  xs.push(k)
  xs.push(k * 10)
  xs.push(k * 100)
  return new gc NBag { items: own xs }
}

fn mk_owner_once(c: gc Counter) -> gc Owner {
  c.calls = c.calls + 1
  return new gc Owner { child: mk_bag(1) }
}

fn mk_bag_once(c: gc Counter) -> gc Bag {
  c.calls = c.calls + 1
  return mk_bag(1)
}

// H15：两跳复制型元素 for 遍历，循环体经别名替换上游 gc 边，每轮按 next/03 §8.4 脱糖重读路径（s == 221）
fn p_two_hop_for_copy() -> i64 {
  val o1: gc NOwner = new gc NOwner { child: mk_nbag(1) }
  val o2: gc NOwner = o1
  var s: i64 = 0
  for x in o1.child.items {
    o2.child = mk_nbag(2)
    s = s + x
  }
  assert(s == 221)
  return s
}

// H14：两跳 UniqueMove 元素 for 遍历，循环体经别名替换上游 gc 边；当轮旧 child 凭 KA 保活，轮末立即析构，下轮重读新 child
fn p_two_hop_for_unique() -> i64 {
  val init: gc Bag = mk_bag(1)
  val w_init: gc(weak) Bag = init.weak()
  val o1: gc Owner = new gc Owner { child: init }
  drop init
  val o2: gc Owner = o1
  var s: i64 = 0
  for x in o1.child.items {
    o2.child = mk_bag(2)
    s = s + x.v
  }
  if w_init.is_alive() { return -1 }
  assert(s == 221)
  return s
}

// 非位置根表达式（调用结果）只求值一次并由循环外临时槽持有，不重复调用
fn p_rvalue_root_eval_once() -> i64 {
  val cnt1: gc Counter = new gc Counter { calls: 0 }
  var s1: i64 = 0
  for x in mk_owner_once(cnt1).child.items {
    s1 = s1 + x.v
  }
  val cnt2: gc Counter = new gc Counter { calls: 0 }
  var s2: i64 = 0
  for x in mk_bag_once(cnt2).items {
    s2 = s2 + x.v
  }
  if cnt1.calls != 1 || cnt2.calls != 1 { return -1 }
  return s1 + s2
}

// 反例：两跳 UniqueMove 遍历期间直接写当轮重锚定的 child（经别名）仍须报 RUNTIME_BORROW_VIOLATION
fn neg_two_hop_same_child_write() -> i64 {
  val o1: gc Owner = new gc Owner { child: mk_bag(1) }
  val b_alias: gc Bag = o1.child
  for x in o1.child.items {
    b_alias.items.clear()
    return x.v
  }
  return 0
}
`, "s25_rework_d1_two_hop_for.jn");
  assert.equal(runInt(ld, "p_two_hop_for_copy"), 221n);
  assert.equal(runInt(ld, "p_two_hop_for_unique"), 221n);
  assert.equal(runInt(ld, "p_rvalue_root_eval_once"), 222n);
  assertFault(ld, "neg_two_hop_same_child_write", "RUNTIME_BORROW_VIOLATION");
});

test("S2.5 返工 D-2 & T-1：区间 / arena / for own / gc 借用 for 的 continue 出口守卫释放（H01 / H06）", () => {
  const ld = compileChecked(`
struct Box2 { v: i64 }
struct Holder { opt: gc? Box2, n: i64 }
struct Item { v: i64, p: heap i64 }
struct Bag { items: Vec<Item>, n: i64 }
struct Node { kind: i64 }

fn mk_bag() -> gc Bag {
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 1, p: new heap i64 { 1 } })
  xs.push(Item { v: 2, p: new heap i64 { 2 } })
  xs.push(Item { v: 3, p: new heap i64 { 3 } })
  return new gc Bag { items: own xs, n: 0 }
}

// H01：区间 for (..) 内 guard 窄化 + continue，循环后写入 h.n 必须放行
fn p_range_continue_guard() -> i64 {
  val h: gc Holder = new gc Holder { opt: new gc Box2 { v: 5 }, n: 0 }
  var s: i64 = 0
  for i in 0..3 {
    guard h.opt != null else { return -1 }
    s = s + h.opt.v
    if i == 0 { continue }
  }
  h.n = 9
  return s + h.n
}

// 闭区间 for (..=) 末轮 continue 触发出口 break，循环后写入 h.n 必须放行
fn p_range_incl_continue_guard() -> i64 {
  val h: gc Holder = new gc Holder { opt: new gc Box2 { v: 5 }, n: 0 }
  var s: i64 = 0
  for i in 0..=2 {
    guard h.opt != null else { return -1 }
    s = s + h.opt.v
    if i == 2 { continue }
  }
  h.n = 9
  return s + h.n
}

// H06（锁验收变异 A-4）：gc 借用 for 内 continue（无 break），循环后写入 b.n 必须放行
fn p_gcfor_continue() -> i64 {
  val b: gc Bag = mk_bag()
  var s: i64 = 0
  for x in b.items {
    if x.v == 1 { continue }
    s = s + x.v
  }
  b.n = 7
  return s + b.n
}

// for own 内 guard 窄化 + 多次 continue，循环后写入 h.n 必须放行
fn p_forown_continue_guard() -> i64 {
  val h: gc Holder = new gc Holder { opt: new gc Box2 { v: 5 }, n: 0 }
  var xs: Vec<Item> = Vec.new()
  xs.push(Item { v: 1, p: new heap i64 { 1 } })
  xs.push(Item { v: 2, p: new heap i64 { 2 } })
  xs.push(Item { v: 3, p: new heap i64 { 3 } })
  var s: i64 = 0
  for own it in own xs {
    guard h.opt != null else { return -1 }
    s = s + h.opt.v
    if it.v <= 2 { continue }
  }
  h.n = 9
  return s + h.n
}

// @safe arena 切片 for 内 guard 窄化 + continue，循环后写入 h.n 与 sl[0].kind 必须均放行（外围 <for arena> 与内层守卫均不得残留）
@safe("S25-D2")
fn p_arena_for_continue_guard() -> i64 {
  val h: gc Holder = new gc Holder { opt: new gc Box2 { v: 5 }, n: 0 }
  var a: BumpArena = BumpArena.new(128)
  val sl: arena(mut) []Node = a.alloc_slice_fill(3, Node { kind: 1 })
  var s: i64 = 0
  var idx: i64 = 0
  for x in sl {
    guard h.opt != null else { return -1 }
    s = s + h.opt.v + x.kind
    idx = idx + 1
    if idx == 1 { continue }
  }
  sl[0].kind = 9
  h.n = 9
  return s + h.n
}
`, "s25_rework_d2_t1_continue_guard.jn");
  assert.equal(runInt(ld, "p_range_continue_guard"), 24n);
  assert.equal(runInt(ld, "p_range_incl_continue_guard"), 24n);
  assert.equal(runInt(ld, "p_gcfor_continue"), 12n);
  assert.equal(runInt(ld, "p_forown_continue_guard"), 24n);
  assert.equal(runInt(ld, "p_arena_for_continue_guard"), 27n);
});

test("D290 + D320 无 self 关联函数：单文件 / 配对 .jn / 配对 jenny_test / 跨模块导入与限定 / 不相交特化 / 形参改名均零诊断且 jrt 实跑通过", () => {
  const corpusRoot = join(compilerDir, "tests", "spec_corpus");
  const runTarget = (rel: string, extraArgs: readonly string[] = []): { readonly outcomes: readonly { readonly name: string; readonly kind: string; readonly detail: string }[] } => {
    const abs = join(corpusRoot, rel);
    const chk = checkFile(abs, false);
    assert.equal(chk.errors, 0, `${rel} 须零错误通过 check，实得 errors=${chk.errors}`);
    const r = runJennyInProcess(["run", abs, "--json", ...extraArgs], { cwd: compilerDir });
    assert.equal(r.status, 0, `${rel} jenny run 退出非零：${r.stdout}${r.stderr}`);
    const json = JSON.parse(r.stdout) as { check?: string; outcomes: { name: string; kind: string; detail: string }[] };
    assert.equal(json.check, "passed", `${rel} check 状态须 passed`);
    assert.ok(json.outcomes.length > 0, `${rel} 须至少执行 1 项`);
    for (const o of json.outcomes) {
      assert.equal(o.kind, "pass", `${rel} 项 ${o.name} 未通过：${o.kind} ${o.detail}`);
    }
    return json;
  };

  // 单文件 .jn（Lim.get / Boxy.new / Boxy.with_val）
  runTarget("E0345/E0345-P108.jn", ["--fn", "check_all"]);
  // 配对非泛型 D290（.jn + .jni jenny_test）
  runTarget("E0345/E0345-P109/case.jn", ["--fn", "good"]);
  assert.equal(runTarget("E0345/E0345-P109/case.jni").outcomes.length, 3);
  // 配对泛型零参 D320（.jn + .jni jenny_test，区分 sizeof<i32>()==4 与 sizeof<i64>()==8）
  runTarget("E0345/E0345-P110/case.jn", ["--fn", "use_i32"]);
  runTarget("E0345/E0345-P110/case.jn", ["--fn", "use_i64"]);
  assert.equal(runTarget("E0345/E0345-P110/case.jni").outcomes.length, 3);
  // 配对泛型带参 D320（.jn + .jni jenny_test 单行断言与 test 块）
  runTarget("E0345/E0345-P111/case.jn", ["--fn", "use_with_i32"]);
  runTarget("E0345/E0345-P111/case.jn", ["--fn", "use_with_i64"]);
  assert.equal(runTarget("E0345/E0345-P111/case.jni").outcomes.length, 4);
  // 跨模块成员导入与模块限定
  runTarget("E0345/E0345-P112/case.jn", ["--fn", "check_member_import"]);
  runTarget("E0345/E0345-P113/case.jn", ["--fn", "check_qualified"]);
  // 配对形参改名 T -> U（撤回变异 #3 锚点）
  runTarget("E0345/E0345-P114/case.jn", ["--fn", "use_i32"]);
  assert.equal(runTarget("E0345/E0345-P114/case.jni").outcomes.length, 2);
  // 配对 impl 含 .jni const + U1 @operator("==") + .jn 私有关联函数
  runTarget("E0345/E0345-P115/case.jn", ["--fn", "check_eq"]);
  assert.equal(runTarget("E0345/E0345-P115/case.jni").outcomes.length, 2);
  // 配对 .jni 写非 == 算符 @operator("+")、.jn 省略（U1 回退撤回变异锁死锚点，区分 2*10+3==23）
  runTarget("E0339/E0339-P51/case.jn", ["--fn", "go"]);
  assert.equal(runTarget("E0339/E0339-P51/case.jni").outcomes.length, 2);
  // 配对 trait impl 关联函数
  runTarget("E0345/E0345-P116/case.jn", ["--fn", "check_trait_assoc"]);
  assert.equal(runTarget("E0345/E0345-P116/case.jni").outcomes.length, 2);
  // 配对不相交特化 W<i32> / W<u8>
  runTarget("E0518/E0518-P2/case.jn", ["--fn", "use_i32"]);
  runTarget("E0518/E0518-P2/case.jn", ["--fn", "use_u8"]);
  assert.equal(runTarget("E0518/E0518-P2/case.jni").outcomes.length, 3);
});

test("D321：arena str / arena []T / arena(mut) []T 读出守卫判等、比较、传参、match/is、get_opt、KR 周期与跨族守卫隔离", () => {
  const ld = compileChecked(`
fn eq_str_param(x: str) -> bool {
  return x == "item"
}
fn eq_slice_param(x: []i64, y: []i64) -> bool {
  return x == y
}
fn try_get_mut_i64(p: arena(mut) i64) -> i64 ! ArenaError {
  val g: i64 = p.get_mut()?
  return g
}

pub fn str_ops() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s1: arena str = a.alloc_str("item")
  val s2: arena str = a.alloc_str("item")
  val s3: arena str = a.alloc_str("apple")
  val g1: str = s1.get()?
  val g2: str = s2.get()?
  val g3: str = s3.get()?
  val owned: String = String.from_str("item")
  var score: i64 = 0
  if g1 == "item" { score = score + 1 }
  if g1 != "other" { score = score + 2 }
  if g3 < "banana" { score = score + 4 }
  if s1.get()? == "item" { score = score + 8 }
  if eq_str_param(g1) { score = score + 16 }
  if eq_str_param(s1.get()?) { score = score + 32 }
  val m: i64 = match g1 {
    "item" -> 64
    _ -> 0
  }
  score = score + m
  if g1 is "item" { score = score + 128 }
  if g1 == g2 { score = score + 256 }
  if g1 == owned.as_str() { score = score + 512 }
  if g1.eq("item") { score = score + 1024 }
  if g3.cmp("banana") == Ordering.Less { score = score + 2048 }
  return score
}

@safe("D321 safe deref str & slice")
pub fn safe_deref_ops() -> i64 {
  val a: BumpArena = BumpArena.new(256)
  val s: arena str = a.alloc_str("item")
  val arr: [2]i64 = [1, 2]
  val sl: arena []i64 = a.alloc_slice(arr.as_slice())
  var score: i64 = 0
  if *s == "item" { score = score + 1 }
  if *sl == arr.as_slice() { score = score + 2 }
  return score
}

pub fn str_get_opt_ops() -> i64 {
  val a: BumpArena = BumpArena.new(256)
  val s: arena str = a.alloc_str("item")
  var score: i64 = 0
  if s.get_opt() is some(g) {
    if g == "item" { score = score + 1 }
  }
  val o: str? = s.get_opt()
  if o != null { score = score + 2 }
  if o == "item" { score = score + 4 }
  return score
}

pub fn slice_ops_and_kr_lifecycle() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val arr: [2]i64 = [1, 2]
  val arr2: [2]i64 = [1, 3]
  val sl1: arena []i64 = a.alloc_slice(arr.as_slice())
  val sl2: arena []i64 = a.alloc_slice(arr.as_slice())
  val msl: arena(mut) []i64 = a.alloc_slice_mut(arr.as_slice())
  var score: i64 = 0

  val g1: []i64 = sl1.get()?
  val g2: []i64 = sl2.get()?
  if g1 == arr.as_slice() { score = score + 1 }
  if g1 != arr2.as_slice() { score = score + 2 }
  if g1 < arr2.as_slice() { score = score + 4 }
  if g1 == g2 { score = score + 8 }
  if eq_slice_param(g1, arr.as_slice()) { score = score + 16 }

  // 判等后守卫仍持 KR 与 active_slice_reads：同切片单元素 get_mut() 必须返 ArenaError.Borrowed；
  // 退出词法作用域释放读守卫后 get_mut() 必须成功，且函数退出 KR=0、零泄漏。
  if true {
    @safe("D321 KR lifecycle check")
    val mg: []i64 = msl.get()?
    if mg == arr.as_slice() { score = score + 32 }
    val conflict: i64 ! ArenaError = try_get_mut_i64(msl.at(0))
    if conflict is err(ArenaError.Borrowed) { score = score + 64 }
  }
  val after_drop: i64 = try_get_mut_i64(msl.at(0))?
  if after_drop == 1 { score = score + 128 }

  val m: []i64 = msl.get_mut()?
  if m == arr.as_slice() { score = score + 256 }
  return score
}
`, "d321_arena_guard_eq.jn");
  assert.equal(runInt(ld, "str_ops"), 4095n);
  assert.equal(runInt(ld, "safe_deref_ops"), 3n);
  assert.equal(runInt(ld, "str_get_opt_ops"), 7n);
  assert.equal(runInt(ld, "slice_ops_and_kr_lifecycle"), 511n);
  assert.deepEqual(ld.rt.leaks(), []);

  // 豁免检查器（SOP §5 G2 ③）：验证绕过 E0345 的真正跨族比较与非 Arena 守卫仍报 TypeConfusion（B2a/B2b 不放松）
  const negLd = compile(`
struct Node { x: i64 }
fn neg_str_guard_eq_int() -> bool ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val s: arena str = a.alloc_str("item")
  val g: str = s.get()?
  return g == 42
}
fn neg_slice_guard_eq_str() -> bool ! ArenaError {
  val a: BumpArena = BumpArena.new(64)
  val arr: [2]i64 = [1, 2]
  val s: arena []i64 = a.alloc_slice(arr.as_slice())
  val g: []i64 = s.get()?
  return g == "item"
}
fn neg_handle_guard_eq_val() -> bool ! HandleError {
  val h: handle(own) Node = new handle Node { x: 1 }
  val w: handle Node = h.weak()
  val g: borrow Node = w.get()?
  return g == Node { x: 1 }
}
fn neg_arena_ptr_eq_str() -> bool {
  val a: BumpArena = BumpArena.new(64)
  val s: arena str = a.alloc_str("item")
  return s == "item"
}
`, "d321_neg_cross_family.jn");
  for (const fnName of ["neg_str_guard_eq_int", "neg_slice_guard_eq_str", "neg_handle_guard_eq_val", "neg_arena_ptr_eq_str"]) {
    const o = run(negLd, fnName);
    assert.equal(o.kind, "illtyped", `${fnName} 跨族比较必须维持 illtyped，实得 ${o.kind}: ${o.detail}`);
  }
});

test("D322：arena 族泛型实参字典（Vec / SlotBuf / 泛型结构体与枚举 / 泛型函数 / sizeof & typeid）", () => {
  const ld = compileChecked(`
pub struct Node { pub x: i64 }
pub struct W<T: NonView> { pub v: T }
pub enum Opt<T: NonView> { Just(T), None }

fn id<T: NonView>(own x: T) -> T { return own x }
fn same<T: NonView + Eq + Clone>(x: T) -> bool {
  val y: T = x.clone()
  return x == y
}
fn sz<T: NonView>() -> usize { return sizeof<T>() }
fn tid<T: NonView>() -> u64 { return typeid<T>() }

pub fn test_vec_arena_obj() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  var v: Vec<arena Node> = Vec.new()
  val n1: arena Node = new arena(a) Node { x: 10 }
  val n2: arena Node = new arena(a) Node { x: 32 }
  v.push(n1)
  v.push(n2)
  var sum: i64 = 0
  for p in v {
    val r: Node = p.get()?
    sum = sum + r.x
  }
  return sum + v.len()
}

pub fn test_vec_arena_mut_obj() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  var v: Vec<arena(mut) Node> = Vec.new()
  val n: arena(mut) Node = new arena(a) Node { x: 1 }
  v.push(n)
  val p: arena(mut) Node = v[0]
  p.get_mut()?.x = 99
  return n.get()?.x
}

pub fn test_vec_arena_str_and_slices() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val arr: [2]i64 = [3, 4]
  var vs: Vec<arena str> = Vec.new()
  vs.push(a.alloc_str("ok"))
  var vsl: Vec<arena []i64> = Vec.new()
  vsl.push(a.alloc_slice(arr.as_slice()))
  var vmsl: Vec<arena(mut) []i64> = Vec.new()
  vmsl.push(a.alloc_slice_mut(arr.as_slice()))
  var score: i64 = vs.len() + vsl.len() + vmsl.len()
  val gs: str = vs[0].get()?
  if gs == "ok" { score = score + 10 }
  val gsl: []i64 = vsl[0].get()?
  if gsl == arr.as_slice() { score = score + 20 }
  return score
}

pub fn test_slotbuf_and_user_generics() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  var sb: SlotBuf<arena Node> = SlotBuf.new(4)
  val n: arena Node = new arena(a) Node { x: 7 }
  val r: SlotPut<arena Node> = sb.put(n)
  val placed: i64 = match r {
    SlotPut.Placed(idx) -> idx
    SlotPut.Full(_) -> -1
  }
  val tookVal: i64 = match sb.take(placed) {
    some(p) -> p.get()?.x
    null -> 0
  }
  val w: W<arena Node> = W<arena Node> { v: n }
  val o: Opt<arena Node> = Opt.Just(n)
  val oVal: i64 = match o {
    Opt.Just(p) -> p.get()?.x
    Opt.None -> 0
  }
  val p2: arena Node = id<arena Node>(n)
  var okSame: i64 = 0
  if same<arena Node>(n) && same<arena str>(a.alloc_str("a")) { okSame = 1 }
  return tookVal + w.v.get()?.x + oVal + p2.get()?.x + okSame
}

pub fn test_sizeof_and_typeid() -> i64 {
  val s1: usize = sz<arena Node>()
  val s2: usize = sz<arena(mut) Node>()
  val s3: usize = sz<arena str>()
  val s4: usize = sz<arena []i64>()
  val s5: usize = sz<arena(mut) []i64>()
  val t1: u64 = tid<arena Node>()
  val t2: u64 = tid<arena(mut) Node>()
  val t3: u64 = tid<arena str>()
  val t4: u64 = tid<arena []i64>()
  val t5: u64 = tid<arena(mut) []i64>()
  var ok: i64 = 0
  if s1 == 16 && s2 == 16 && s3 == 24 && s4 == 24 && s5 == 24 { ok = ok + 1 }
  if t1 != t2 && t1 != t3 && t3 != t4 && t4 != t5 { ok = ok + 2 }
  return ok
}
`, "d322_arena_generic_dict.jn");
  assert.equal(runInt(ld, "test_vec_arena_obj"), 44n);
  assert.equal(runInt(ld, "test_vec_arena_mut_obj"), 99n);
  assert.equal(runInt(ld, "test_vec_arena_str_and_slices"), 33n);
  assert.equal(runInt(ld, "test_slotbuf_and_user_generics"), 29n);
  assert.equal(runInt(ld, "test_sizeof_and_typeid"), 3n);
  assert.deepEqual(ld.rt.leaks(), []);
});

test("D323：蓝图测试 => err(E.Variant) / => err(E) / 带载荷零泄漏 / parent 链 / is err 同口径 / FC-8 / 跨模块", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d323-"));
  try {
    // 1) 单模块配对 .jni + .jn：覆盖 4 种签名、命中/错变体/不存在变体/ok、元组与拥有记录载荷、parent 链、别名、FC-8、拥有值 => expected
    const jniSrc = `
\`\`\`jenny_decl
module case

pub error MyErr {
  Bad,
  Other,
  Code(i64),
  Msg { text: String },
  Wrap { parent: AnyError }
}
pub type MyErrAlias = MyErr

pub fn ret_single(mode: i64) -> i64 ! MyErr
pub fn ret_union(mode: i64) -> i64 ! (MyErr | ArenaError)
pub fn ret_any(mode: i64) -> i64 ! (MyErr | AnyError)
pub fn ret_shorthand(mode: i64) -> i64!
pub fn mk_owned_str() -> String
\`\`\`

\`\`\`jenny_test
ret_single(1) => err(MyErr)
ret_single(1) => err(MyErr.Bad)
ret_single(1) => err(MyErr.Other)
ret_single(0) => err(MyErr.Bad)
ret_single(3) => err(MyErr.Code)
ret_single(4) => err(MyErr)
ret_single(4) => err(MyErr.Msg)
ret_single(4) => err(MyErr.Other)
ret_single(5) => err(MyErr.Wrap)
ret_single(5) => err(MyErr.Other)
ret_single(1) => err(MyErrAlias)
ret_single(1) => err(MyErrAlias.Bad)
ret_single(1) => err(MyErrAlias.Other)
ret_union(2) => err(ArenaError)
ret_union(2) => err(ArenaError.Invalid)
ret_union(2) => err(ArenaError.Borrowed)
ret_union(1) => err(MyErr.Bad)
ret_union(3) => err(MyErr.Code)
ret_union(0) => err(ArenaError.Invalid)
ret_any(1) => err(MyErr)
ret_any(1) => err(MyErr.Bad)
ret_any(2) => err(ArenaError)
ret_any(2) => err(ArenaError.Invalid)
ret_any(3) => err(MyErr.Code)
ret_any(4) => err(MyErr.Wrap)
ret_any(4) => err(ArenaError.Invalid)
ret_shorthand(1) => err(MyErr)
ret_shorthand(1) => err(MyErr.Bad)
ret_shorthand(2) => err(ArenaError.Invalid)
ret_shorthand(3) => err(MyErr.Msg)
mk_owned_str() => String.from_str("hello")

test "is_err_parity" {
  assert(ret_single(1) is err(MyErr.Bad))
  assert(!(ret_single(1) is err(MyErr.Other)))
  assert(!(ret_single(0) is err(MyErr.Bad)))
  assert(ret_single(3) is err(MyErr.Code(_)))
  assert(ret_single(4) is err(MyErr.Msg { text: _ }))
  assert(ret_single(5) is err(MyErr.Wrap { parent: _ }))
  assert(!(ret_single(5) is err(MyErr.Other)))
  assert(ret_union(2) is err(ArenaError.Invalid))
  assert(!(ret_union(2) is err(ArenaError.Borrowed)))
  assert(ret_any(2) is err(ArenaError.Invalid))
  assert(ret_any(4) is err(MyErr.Wrap { parent: _ }))
  assert(!(ret_any(4) is err(ArenaError.Invalid)))
  assert(ret_shorthand(2) is err(ArenaError.Invalid))
  assert(ret_shorthand(3) is err(MyErr.Msg { text: _ }))
}
\`\`\`
`;
    const jnSrc = `module case

pub fn ret_single(mode: i64) -> i64 ! MyErr {
  if mode == 0 { return 1 }
  if mode == 1 { raise MyErr.Bad }
  if mode == 2 { raise MyErr.Other }
  if mode == 3 { raise MyErr.Code(99) }
  if mode == 4 { raise MyErr.Msg { text: String.from_str("boom") } }
  raise MyErr.Wrap { parent: MyErr.Other.to_any_error() }
}

pub fn ret_union(mode: i64) -> i64 ! (MyErr | ArenaError) {
  if mode == 0 { return 1 }
  if mode == 1 { raise MyErr.Bad }
  if mode == 2 { raise ArenaError.Invalid }
  if mode == 3 { raise MyErr.Code(99) }
  raise ArenaError.Borrowed
}

pub fn ret_any(mode: i64) -> i64 ! (MyErr | AnyError) {
  if mode == 0 { return 1 }
  if mode == 1 { raise MyErr.Bad }
  if mode == 2 { raise ArenaError.Invalid }
  if mode == 3 { raise MyErr.Code(99) }
  raise MyErr.Wrap { parent: ArenaError.Invalid.to_any_error() }
}

pub fn ret_shorthand(mode: i64) -> i64! {
  if mode == 0 { return 1 }
  if mode == 1 { raise MyErr.Bad }
  if mode == 2 { raise ArenaError.Invalid }
  raise MyErr.Msg { text: String.from_str("hi") }
}

pub fn mk_owned_str() -> String {
  return String.from_str("hello")
}
`;
    const jniPath = join(dir, "case.jni");
    const jnPath = join(dir, "case.jn");
    writeFileSync(jniPath, jniSrc);
    writeFileSync(jnPath, jnSrc);

    // 前置静态检查零诊断校验（SOP §5 G2 ③）
    const chkJni = checkFile(jniPath, false);
    assert.equal(chkJni.totalDiags, 0, `case.jni 应零诊断，实得 errors=${chkJni.errors} warnings=${chkJni.warnings}`);
    const chkJn = checkFile(jnPath, false);
    assert.equal(chkJn.totalDiags, 0, `case.jn 应零诊断，实得 errors=${chkJn.errors} warnings=${chkJn.warnings}`);

    const pJni = parseSource(jniSrc, jniPath);
    const pJn = parseSource(jnSrc, jnPath);
    assert.deepEqual([...pJni.parseErrors, ...pJn.parseErrors], []);
    const ld = load([...pJni.inputs, ...pJn.inputs]);
    assert.deepEqual(ld.unsupported, []);

    const expected: readonly ("pass" | "fail")[] = [
      "pass", // ret_single(1) => err(MyErr)
      "pass", // ret_single(1) => err(MyErr.Bad)
      "fail", // ret_single(1) => err(MyErr.Other)
      "fail", // ret_single(0) => err(MyErr.Bad)
      "pass", // ret_single(3) => err(MyErr.Code)
      "pass", // ret_single(4) => err(MyErr)
      "pass", // ret_single(4) => err(MyErr.Msg)
      "fail", // ret_single(4) => err(MyErr.Other)
      "pass", // ret_single(5) => err(MyErr.Wrap)
      "fail", // ret_single(5) => err(MyErr.Other)
      "pass", // ret_single(1) => err(MyErrAlias)
      "pass", // ret_single(1) => err(MyErrAlias.Bad)
      "fail", // ret_single(1) => err(MyErrAlias.Other)
      "pass", // ret_union(2) => err(ArenaError)
      "pass", // ret_union(2) => err(ArenaError.Invalid)
      "fail", // ret_union(2) => err(ArenaError.Borrowed)
      "pass", // ret_union(1) => err(MyErr.Bad)
      "pass", // ret_union(3) => err(MyErr.Code)
      "fail", // ret_union(0) => err(ArenaError.Invalid)
      "pass", // ret_any(1) => err(MyErr)
      "pass", // ret_any(1) => err(MyErr.Bad)
      "pass", // ret_any(2) => err(ArenaError)
      "pass", // ret_any(2) => err(ArenaError.Invalid)
      "pass", // ret_any(3) => err(MyErr.Code)
      "pass", // ret_any(4) => err(MyErr.Wrap)
      "fail", // ret_any(4) => err(ArenaError.Invalid)
      "pass", // ret_shorthand(1) => err(MyErr)
      "pass", // ret_shorthand(1) => err(MyErr.Bad)
      "pass", // ret_shorthand(2) => err(ArenaError.Invalid)
      "pass", // ret_shorthand(3) => err(MyErr.Msg)
      "pass", // mk_owned_str() => String.from_str("hello")
      "pass", // test "is_err_parity"
    ];
    assert.equal(ld.tests.length, expected.length);
    for (let i = 0; i < expected.length; i++) {
      const t = ld.tests[i]!;
      const o = runOne(ld, t.name, t.fn);
      assert.equal(o.kind, expected[i], `断言 #${i + 1}（${t.name}）期望 ${expected[i]}，实得 ${o.kind}: ${o.detail}`);
    }

    // 1b) G-47（R05 §2.1）：不存在变体 / 越域错误 / 多余路径段静态分别报 E0339 / E0345 / E0339，绕过检查器时 jrt 仍兜底判 fail
    const badJniSrc = jniSrc.replace(
      "ret_single(1) => err(MyErrAlias.Other)",
      "ret_single(1) => err(MyErr.Nope)\nret_single(1) => err(ArenaError.Invalid)\nret_single(1) => err(MyErr.Bad.Extra)",
    );
    const badDir = join(dir, "g47_bad");
    mkdirSync(badDir, { recursive: true });
    const badJniPath = join(badDir, "case.jni");
    const badJnPath = join(badDir, "case.jn");
    writeFileSync(badJniPath, badJniSrc);
    writeFileSync(badJnPath, jnSrc);
    const badChk = checkFile(badJniPath, false);
    const badCodes = badChk.current.segs.flatMap((s) => s.diagnostics).map((d) => d.code);
    assert.deepEqual(
      badCodes,
      ["E0339_UNKNOWN_MEMBER_OR_METHOD", "E0345_TYPE_MISMATCH", "E0339_UNKNOWN_MEMBER_OR_METHOD"],
      `G-47 三条非法 => err(...) 断言期望 [E0339, E0345, E0339]，实得 ${JSON.stringify(badCodes)}`,
    );
    const pBadJni = parseSource(badJniSrc, badJniPath);
    const pBadJn = parseSource(jnSrc, badJnPath);
    const ldBad = load([...pBadJni.inputs, ...pBadJn.inputs]);
    // 第 12、13、14 条（0-based）即上述三条非法断言，绕过检查器时 jrt 兜底判 fail
    for (const idx of [12, 13, 14]) {
      const t = ldBad.tests[idx]!;
      const o = runOne(ldBad, t.name, t.fn);
      assert.equal(o.kind, "fail", `绕过检查器时 G-47 非法断言 #${idx}（${t.name}）仍应兜底 fail，实得 ${o.kind}`);
    }
    assert.deepEqual(ld.rt.leaks(), []);

    // 2) 跨模块包探针：验证 variantPathOf 带 declSegs 的 => err(sub.SubErr) 与 => err(sub.SubErr.Oops) 命中/不命中
    const pkgDir = join(dir, "pkg");
    const srcDir = join(pkgDir, "src");
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(pkgDir, "Tapestry.toml"), `[package]\nname = "d323_pkg"\nversion = "0.1.0"\n`);
    writeFileSync(join(srcDir, "sub.jni"), `\`\`\`jenny_decl\nmodule sub\npub error SubErr { Oops, Other }\npub fn boom() -> i64 ! SubErr\n\`\`\`\n`);
    writeFileSync(join(srcDir, "sub.jn"), `module sub\npub fn boom() -> i64 ! SubErr { raise SubErr.Oops }\n`);
    const mainJni = join(srcDir, "main.jni");
    const mainJn = join(srcDir, "main.jn");
    writeFileSync(mainJni, `\`\`\`jenny_decl
module main
import sub
pub fn call_sub() -> i64 ! sub.SubErr
\`\`\`

\`\`\`jenny_test
call_sub() => err(sub.SubErr)
call_sub() => err(sub.SubErr.Oops)
call_sub() => err(sub.SubErr.Other)
\`\`\`
`);
    writeFileSync(mainJn, `module main
import sub
pub fn call_sub() -> i64 ! sub.SubErr { return sub.boom() }
`);
    const chkPkgJni = checkFile(mainJni, false);
    assert.equal(chkPkgJni.totalDiags, 0, `跨模块 main.jni 应零诊断，实得 errors=${chkPkgJni.errors} warnings=${chkPkgJni.warnings}`);
    const chkPkgJn = checkFile(mainJn, false);
    assert.equal(chkPkgJn.totalDiags, 0, `跨模块 main.jn 应零诊断，实得 errors=${chkPkgJn.errors} warnings=${chkPkgJn.warnings}`);
    const chkSubJn = checkFile(join(srcDir, "sub.jn"), false);
    assert.equal(chkSubJn.totalDiags, 0, `跨模块 sub.jn 应零诊断，实得 errors=${chkSubJn.errors} warnings=${chkSubJn.warnings}`);
    const runPkg = runJennyInProcess(["run", mainJni]);
    const outLines = (runPkg.stdout + runPkg.stderr).trim().split("\n").filter((l) => l.includes("main.jni:"));
    assert.equal(outLines.length, 3, `应有 3 条跨模块断言输出，实得：\n${runPkg.stdout}${runPkg.stderr}`);
    assert.match(outLines[0]!, /pass/, `err(sub.SubErr) 应 pass：${outLines[0]}`);
    assert.match(outLines[1]!, /pass/, `err(sub.SubErr.Oops) 应 pass：${outLines[1]}`);
    assert.match(outLines[2]!, /fail/, `err(sub.SubErr.Other) 应 fail：${outLines[2]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D324 单模块配对 CLI：check .jni 检查配对 .jn、run 拒绝执行、--json 计数与去重、--unchecked 保持放行", () => {
  const cli = (args: readonly string[]) => {
    const r = runJennyInProcess(args, { cwd: compilerDir });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
  };
  type RunJson = {
    files: string[];
    check: string;
    checkErrors?: number;
    checkCodes?: (string | null)[];
    unsupported: string[];
    outcomes: { name: string; kind: string; detail: string }[];
  };
  const errCodeCount = (codes: readonly (string | null)[]): number =>
    codes.filter((c) => c === null || !c.startsWith("W")).length;

  const dir = mkdtempSync(join(tmpdir(), "jenny_d324_single_"));
  try {
    // 1) H07 同构：.jn 两次 own s → check .jni 报 E0201（落点 mv.jn:5:23），run .jni 拒执行，--unchecked 照常报 READ_MOVED
    const d1 = join(dir, "c1_own");
    mkdirSync(d1, { recursive: true });
    const mvJni = join(d1, "mv.jni");
    const mvJn = join(d1, "mv.jn");
    writeFileSync(mvJni, "```jenny_decl\nmodule mv\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(mvJn, "module mv\npub fn f() -> i64 {\n  val s: String = String.from_str(\"a\")\n  val t: String = own s\n  val u: String = own s\n  return 1\n}\n");
    const c1Jni = cli(["check", mvJni]);
    assert.equal(c1Jni.status, 1, `check mv.jni 应退出 1：\n${c1Jni.out}`);
    assert.ok(c1Jni.out.includes("E0201_USE_AFTER_OWN") && c1Jni.out.includes(`${mvJn}:5:23`), `落点应在 mv.jn:5:23：\n${c1Jni.out}`);
    const r1Txt = cli(["run", mvJni]);
    assert.equal(r1Txt.status, 1);
    assert.ok(r1Txt.out.includes("run：check 未通过（1 错误），拒绝执行。"), r1Txt.out);
    assert.ok(!r1Txt.out.includes("READ_MOVED"), r1Txt.out);
    const r1Json = cli(["run", mvJni, "--json"]);
    assert.equal(r1Json.status, 1);
    const j1 = JSON.parse(r1Json.stdout) as RunJson;
    assert.equal(j1.check, "failed");
    assert.deepEqual(j1.files.map((f) => resolve(f)), [resolve(mvJni), resolve(mvJn)]);
    assert.equal(j1.checkErrors, 1);
    assert.equal(j1.checkErrors, errCodeCount(j1.checkCodes ?? []));
    assert.ok((j1.checkCodes ?? []).includes("E0201_USE_AFTER_OWN"));
    const r1Unch = cli(["run", mvJni, "--unchecked", "--json"]);
    assert.equal(r1Unch.status, 1);
    const j1u = JSON.parse(r1Unch.stdout) as RunJson;
    assert.equal(j1u.check, "skipped");
    assert.equal(j1u.outcomes[0]?.kind, "violation");
    assert.match(j1u.outcomes[0]?.detail ?? "", /READ_MOVED/);

    // 2) .jn 引用未声明名 HashMap → check .jni 报 E0347，run .jni 拒执行（不进 unrunnable）
    const d2 = join(dir, "c2_undecl");
    mkdirSync(d2, { recursive: true });
    const uJni = join(d2, "u.jni");
    writeFileSync(uJni, "```jenny_decl\nmodule u\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(join(d2, "u.jn"), "module u\npub fn f() -> i64 {\n  val m: HashMap<i64, i64> = HashMap.new()\n  return 1\n}\n");
    const c2 = cli(["check", uJni]);
    assert.equal(c2.status, 1);
    assert.ok(c2.out.includes("E0347_UNDECLARED_NAME"), c2.out);
    const r2 = cli(["run", uJni]);
    assert.equal(r2.status, 1);
    assert.ok(r2.out.includes("check 未通过") && !r2.out.includes("unrunnable"), r2.out);

    // 3) .jn 返回类型错 → check .jni 报 E0345，run .jni 拒执行（不进 illtyped）
    const d3 = join(dir, "c3_type");
    mkdirSync(d3, { recursive: true });
    const tJni = join(d3, "t.jni");
    writeFileSync(tJni, "```jenny_decl\nmodule t\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(join(d3, "t.jn"), "module t\npub fn f() -> i64 { return true }\n");
    const c3 = cli(["check", tJni]);
    assert.equal(c3.status, 1);
    assert.ok(c3.out.includes("E0345_TYPE_MISMATCH"), c3.out);
    const r3 = cli(["run", tJni]);
    assert.equal(r3.status, 1);
    assert.ok(r3.out.includes("check 未通过（1 错误），拒绝执行。") && !r3.out.includes("illtyped"), r3.out);

    // 4) .jn 语法错 → check .jni 与 run .jni 均报 E0105 拒执行
    const d4 = join(dir, "c4_parse");
    mkdirSync(d4, { recursive: true });
    const pJni = join(d4, "p.jni");
    writeFileSync(pJni, "```jenny_decl\nmodule p\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(join(d4, "p.jn"), "module p\npub fn f( -> i64 { return 1 }\n");
    const c4 = cli(["check", pJni]);
    assert.equal(c4.status, 1);
    assert.ok(c4.out.includes("E0105_JN_PARSE_ERROR"), c4.out);
    const r4 = cli(["run", pJni]);
    assert.equal(r4.status, 1);
    assert.ok(r4.out.includes("check 未通过"), r4.out);

    // 5) 核对补充 #5：同时含错误（E0201）与警告（W0203）时，文本错误数与 --json checkErrors 均不计警告，checkCodes 含两类码
    const d5 = join(dir, "c5_err_warn");
    mkdirSync(d5, { recursive: true });
    const ewJni = join(d5, "ew.jni");
    writeFileSync(ewJni, "```jenny_decl\nmodule ew\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(join(d5, "ew.jn"), "module ew\npub fn f() -> i64 {\n  val n: i64 = own 1\n  val s: String = String.from_str(\"a\")\n  val t: String = own s\n  val u: String = own s\n  return n\n}\n");
    const r5Txt = cli(["run", ewJni]);
    assert.equal(r5Txt.status, 1);
    assert.ok(r5Txt.out.includes("run：check 未通过（1 错误），拒绝执行。"), `警告不应计入错误数：\n${r5Txt.out}`);
    const r5Json = cli(["run", ewJni, "--json"]);
    assert.equal(r5Json.status, 1);
    const j5 = JSON.parse(r5Json.stdout) as RunJson;
    assert.equal(j5.check, "failed");
    assert.ok((j5.checkCodes ?? []).includes("E0201_USE_AFTER_OWN"), JSON.stringify(j5));
    assert.ok((j5.checkCodes ?? []).includes("W0203_REDUNDANT_OWN"), JSON.stringify(j5));
    assert.equal(j5.checkErrors, 1);
    assert.equal(j5.checkErrors, errCodeCount(j5.checkCodes ?? []), `checkErrors 须等于错误码个数：${JSON.stringify(j5)}`);

    // 6) T4-M4 双侧 E0109 去重（Channel + shared）与未闭合围栏进入 checkCodes
    const d6 = join(dir, "c6_e109_fence");
    mkdirSync(d6, { recursive: true });
    const gJni = join(d6, "g.jni");
    writeFileSync(gJni, "```jenny_decl\nmodule g\npub fn f(n: i64) -> i64\npub fn h(n: i64) -> i64\n```\n");
    writeFileSync(join(d6, "g.jn"), "module g\npub fn f(n: i64) -> i64 {\n  val c: Channel<i64> = null\n  return n\n}\npub fn h(n: i64) -> i64 {\n  val x: shared i64 = null\n  return n\n}\n");
    const r6Json = cli(["run", gJni, "--json"]);
    assert.equal(r6Json.status, 1);
    const j6 = JSON.parse(r6Json.stdout) as RunJson;
    assert.equal(j6.check, "failed");
    const e109Count = (j6.checkCodes ?? []).filter((c) => c?.startsWith("E0109")).length;
    assert.equal(e109Count, 2, `Channel + shared 经 frontendRunAll 去重应恰报 2 条 E0109，实得 ${JSON.stringify(j6.checkCodes)}`);
    assert.equal(j6.checkErrors, errCodeCount(j6.checkCodes ?? []));

    const fenceJni = join(d6, "broken.jni");
    writeFileSync(fenceJni, "```jenny_decl\nmodule broken\npub fn f() -> i64\n");
    const r6Fence = cli(["run", fenceJni, "--json"]);
    assert.equal(r6Fence.status, 1);
    const j6f = JSON.parse(r6Fence.stdout) as RunJson;
    assert.equal(j6f.check, "failed");
    assert.equal(j6f.checkErrors, 1);
    assert.ok((j6f.checkCodes ?? []).includes("E0105_JNI_PARSE_ERROR"), JSON.stringify(j6f));
    assert.equal(j6f.checkErrors, errCodeCount(j6f.checkCodes ?? []));

    // 7) 正例配对单元：check 双侧零诊断前置校验 + run .jni --json 通过且 files 精确匹配
    const d7 = join(dir, "c7_pos");
    mkdirSync(d7, { recursive: true });
    const okJni = join(d7, "ok.jni");
    const okJn = join(d7, "ok.jn");
    writeFileSync(okJni, "```jenny_decl\nmodule ok\npub fn inc(x: i64) -> i64\n```\n\n```jenny_test\ninc(41) => 42\n```\n");
    writeFileSync(okJn, "module ok\npub fn inc(x: i64) -> i64 { return x + 1 }\n");
    assert.equal(cli(["check", okJn]).status, 0);
    assert.equal(cli(["check", okJni]).status, 0);
    const r7 = cli(["run", okJni, "--json"]);
    assert.equal(r7.status, 0, r7.out);
    const j7 = JSON.parse(r7.stdout) as RunJson;
    assert.equal(j7.check, "passed");
    assert.deepEqual(j7.files.map((f) => resolve(f)), [resolve(okJni), resolve(okJn)]);
    assert.equal(j7.outcomes.length, 1);
    assert.equal(j7.outcomes[0]?.kind, "pass");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D324 导入闭包与根包锚点 CLI：同包/跨包/依赖测试区拦截、依赖 forbid 与 allow_effects 边界、正例与 pkgAnchor 回退", () => {
  const cli = (args: readonly string[]) => {
    const r = runJennyInProcess(args, { cwd: compilerDir });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
  };
  type RunJson = {
    files: string[];
    check: string;
    checkErrors?: number;
    checkCodes?: (string | null)[];
    unsupported: string[];
    outcomes: { name: string; kind: string; detail: string }[];
  };
  const errCodeCount = (codes: readonly (string | null)[]): number =>
    codes.filter((c) => c === null || !c.startsWith("W")).length;

  const dir = mkdtempSync(join(tmpdir(), "jenny_d324_closure_"));
  try {
    // 1) 同包跨模块：sub.jn 两次 own s → check main.{jn,jni} 零诊断（范围 B），run 均拒执行 E0201，files 等于装载全集
    const d1 = join(dir, "pkg_sub_own");
    mkdirSync(join(d1, "src"), { recursive: true });
    writeFileSync(join(d1, "Tapestry.toml"), "[package]\nname = \"app\"\n");
    const s1Jni = join(d1, "src/sub.jni");
    const s1Jn = join(d1, "src/sub.jn");
    const m1Jni = join(d1, "src/main.jni");
    const m1Jn = join(d1, "src/main.jn");
    writeFileSync(s1Jni, "```jenny_decl\nmodule sub\npub fn g() -> i64\n```\n");
    writeFileSync(s1Jn, "module sub\npub fn g() -> i64 {\n  val s: String = String.from_str(\"a\")\n  val a: String = own s\n  val b: String = own s\n  return 1\n}\n");
    writeFileSync(m1Jni, "```jenny_decl\nmodule main\nimport sub\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(m1Jn, "module main\nimport sub\npub fn f() -> i64 { return sub.g() }\n");
    assert.equal(cli(["check", m1Jn]).status, 0, "范围 B：check main.jn 不递归查 sub.jn");
    assert.equal(cli(["check", m1Jni]).status, 0, "范围 B：check main.jni 不递归查 sub.jn");
    const r1Jn = cli(["run", m1Jn, "--fn", "f"]);
    assert.equal(r1Jn.status, 1);
    assert.ok(r1Jn.out.includes("E0201_USE_AFTER_OWN") && r1Jn.out.includes("run：check 未通过（1 错误），拒绝执行。"), r1Jn.out);
    const r1JniJson = cli(["run", m1Jni, "--json"]);
    assert.equal(r1JniJson.status, 1);
    const j1 = JSON.parse(r1JniJson.stdout) as RunJson;
    assert.equal(j1.check, "failed");
    assert.equal(j1.checkErrors, 1);
    assert.equal(j1.checkErrors, errCodeCount(j1.checkCodes ?? []));
    assert.deepEqual(
      new Set(j1.files.map((f) => resolve(f))),
      new Set([resolve(m1Jni), resolve(m1Jn), resolve(s1Jn), resolve(s1Jni)]),
      "run --json 的 files 须等于实际检查与装载的文件全集",
    );

    // 2) 跨包路径依赖：dep/mod.jn 所有权错误 → run 均拒执行 E0201
    const d2 = join(dir, "xpkg_own");
    mkdirSync(join(d2, "dep"), { recursive: true });
    writeFileSync(join(d2, "Tapestry.toml"), "[package]\nname = \"app\"\n\n[dependencies]\ndep = { path = \"./dep\" }\n");
    writeFileSync(join(d2, "dep/Tapestry.toml"), "[package]\nname = \"dep\"\n");
    writeFileSync(join(d2, "dep/mod.jni"), "```jenny_decl\nmodule dep\npub fn g() -> i64\n```\n");
    writeFileSync(join(d2, "dep/mod.jn"), "module dep\npub fn g() -> i64 {\n  val s: String = String.from_str(\"a\")\n  val a: String = own s\n  val b: String = own s\n  return 1\n}\n");
    const m2Jni = join(d2, "mod.jni");
    const m2Jn = join(d2, "mod.jn");
    writeFileSync(m2Jni, "```jenny_decl\nmodule app\nimport dep\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 1\n```\n");
    writeFileSync(m2Jn, "module app\nimport dep\npub fn f() -> i64 { return dep.g() }\n");
    assert.equal(cli(["check", m2Jn]).status, 0);
    assert.equal(cli(["check", m2Jni]).status, 0);
    const r2Jn = cli(["run", m2Jn, "--fn", "f"]);
    assert.equal(r2Jn.status, 1);
    assert.ok(r2Jn.out.includes("E0201_USE_AFTER_OWN") && r2Jn.out.includes("check 未通过"), r2Jn.out);
    const r2Jni = cli(["run", m2Jni]);
    assert.equal(r2Jni.status, 1);
    assert.ok(r2Jni.out.includes("E0201_USE_AFTER_OWN") && r2Jni.out.includes("check 未通过"), r2Jni.out);

    // 3) 依赖模块配对 .jni 测试区错型 → run main.jn 与 run main.jni 均拒执行 E0345
    const d3 = join(dir, "dep_jni_test_err");
    mkdirSync(join(d3, "src"), { recursive: true });
    writeFileSync(join(d3, "Tapestry.toml"), "[package]\nname = \"app\"\n");
    writeFileSync(join(d3, "src/sub.jni"), "```jenny_decl\nmodule sub\npub fn g(x: i64) -> i64\n```\n\n```jenny_test\ntest \"bad\" { g(true) }\n```\n");
    writeFileSync(join(d3, "src/sub.jn"), "module sub\npub fn g(x: i64) -> i64 { return x + 1 }\n");
    const m3Jni = join(d3, "src/main.jni");
    const m3Jn = join(d3, "src/main.jn");
    writeFileSync(m3Jni, "```jenny_decl\nmodule main\nimport sub\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 2\n```\n");
    writeFileSync(m3Jn, "module main\nimport sub\npub fn f() -> i64 { return sub.g(1) }\n");
    assert.equal(cli(["check", m3Jn]).status, 0);
    assert.equal(cli(["check", m3Jni]).status, 0);
    for (const args of [["run", m3Jn, "--fn", "f"], ["run", m3Jni]] as const) {
      const r = cli(args);
      assert.equal(r.status, 1, `${args.join(" ")} 应拒执行`);
      assert.ok(r.out.includes("E0345_TYPE_MISMATCH") && r.out.includes("check 未通过"), r.out);
    }

    // 4) 核对补充 #2(a)：跨包依赖自身声明 gc_policy = "forbid" 用了 gc，run cyclic 根包仍报 E0520；CLI --gc-policy=forbid 透传到依赖
    const d4 = join(dir, "xpkg_gc_forbid");
    mkdirSync(join(d4, "dep"), { recursive: true });
    writeFileSync(join(d4, "Tapestry.toml"), "[package]\nname = \"app\"\n\n[dependencies]\ndep = { path = \"./dep\" }\n");
    writeFileSync(join(d4, "dep/Tapestry.toml"), "[package]\nname = \"dep\"\n\n[build]\ngc_policy = \"forbid\"\n");
    writeFileSync(join(d4, "dep/mod.jn"), "module dep\npub struct N { pub v: i64 }\npub fn mk() -> i64 {\n  val p: gc N = new gc N { v: 7 }\n  return p.v\n}\n");
    const m4Jn = join(d4, "mod.jn");
    writeFileSync(m4Jn, "module app\nimport dep\npub fn f() -> i64 { return dep.mk() }\n");
    const r4Self = cli(["run", m4Jn, "--fn", "f", "--json"]);
    assert.equal(r4Self.status, 1);
    const j4Self = JSON.parse(r4Self.stdout) as RunJson;
    assert.equal(j4Self.check, "failed");
    assert.ok((j4Self.checkCodes ?? []).includes("E0520_GC_FORBIDDEN_BY_POLICY"), JSON.stringify(j4Self));
    // 依赖改为 cyclic 后，根包命令行 --gc-policy=forbid 仍透传拦住依赖模块
    writeFileSync(join(d4, "dep/Tapestry.toml"), "[package]\nname = \"dep\"\n");
    const r4Cli = cli(["run", m4Jn, "--fn", "f", "--gc-policy=forbid", "--json"]);
    assert.equal(r4Cli.status, 1);
    const j4Cli = JSON.parse(r4Cli.stdout) as RunJson;
    assert.equal(j4Cli.check, "failed");
    assert.ok((j4Cli.checkCodes ?? []).includes("E0520_GC_FORBIDDEN_BY_POLICY"), JSON.stringify(j4Cli));

    // 5) 核对补充 #2(b)：依赖包自身 [package] allow_effects 上界在锚点视图下生效，不被根包授权放宽
    const d5 = join(dir, "xpkg_effects");
    mkdirSync(join(d5, "dep"), { recursive: true });
    writeFileSync(join(d5, "Tapestry.toml"), "[package]\nname = \"app\"\nallow_effects = [\"IO\"]\n\n[dependencies]\ndep = { path = \"./dep\", allow_effects = [\"IO\"] }\n");
    writeFileSync(join(d5, "dep/Tapestry.toml"), "[package]\nname = \"dep\"\nallow_effects = []\n");
    writeFileSync(join(d5, "dep/mod.jn"), "module dep\nimport std.io\npub fn say() -> i64 {\n  io.println(\"hi\")\n  return 1\n}\n");
    const m5Jn = join(d5, "mod.jn");
    writeFileSync(m5Jn, "module app\nimport dep\npub fn f() -> i64 { return dep.say() }\n");
    const r5Eff = cli(["run", m5Jn, "--fn", "f", "--json"]);
    assert.equal(r5Eff.status, 1);
    const j5Eff = JSON.parse(r5Eff.stdout) as RunJson;
    assert.equal(j5Eff.check, "failed");
    assert.ok((j5Eff.checkCodes ?? []).includes("E0204_EFFECT_GRANT_VIOLATION"), `依赖包未授 IO 须报 E0204：${JSON.stringify(j5Eff)}`);
    assert.equal(j5Eff.checkErrors, errCodeCount(j5Eff.checkCodes ?? []));

    // 6) 核对补充 #2(c)：跨包正例（带 module 头）与同包跨模块正例，check 零诊断前置校验 + run 通过且无 E0501/E0514
    const d6 = join(dir, "xpkg_pos");
    mkdirSync(join(d6, "dep"), { recursive: true });
    writeFileSync(join(d6, "Tapestry.toml"), "[package]\nname = \"app\"\n\n[dependencies]\ndep = { path = \"./dep\" }\n");
    writeFileSync(join(d6, "dep/Tapestry.toml"), "[package]\nname = \"dep\"\n");
    const dep6Jni = join(d6, "dep/mod.jni");
    const dep6Jn = join(d6, "dep/mod.jn");
    const m6Jni = join(d6, "mod.jni");
    const m6Jn = join(d6, "mod.jn");
    writeFileSync(dep6Jni, "```jenny_decl\nmodule dep\npub fn add1(x: i64) -> i64\n```\n");
    writeFileSync(dep6Jn, "module dep\npub fn add1(x: i64) -> i64 { return x + 1 }\n");
    writeFileSync(m6Jni, "```jenny_decl\nmodule app\nimport dep\npub fn f() -> i64\n```\n\n```jenny_test\nf() => 42\n```\n");
    writeFileSync(m6Jn, "module app\nimport dep\npub fn f() -> i64 { return dep.add1(41) }\n");
    for (const f of [dep6Jni, dep6Jn, m6Jni, m6Jn]) {
      assert.equal(checkFile(f, false).totalDiags, 0, `${f} 应零诊断`);
    }
    const r6Jn = cli(["run", m6Jn, "--fn", "f", "--json"]);
    assert.equal(r6Jn.status, 0, r6Jn.out);
    const j6Jn = JSON.parse(r6Jn.stdout) as RunJson;
    assert.equal(j6Jn.check, "passed");
    assert.equal(j6Jn.outcomes[0]?.kind, "pass");
    const r6Jni = cli(["run", m6Jni, "--json"]);
    assert.equal(r6Jni.status, 0, r6Jni.out);
    const j6Jni = JSON.parse(r6Jni.stdout) as RunJson;
    assert.equal(j6Jni.check, "passed");
    assert.equal(j6Jni.outcomes[0]?.kind, "pass");
    assert.deepEqual(
      new Set(j6Jni.files.map((f) => resolve(f))),
      new Set([resolve(m6Jni), resolve(m6Jn), resolve(dep6Jn), resolve(dep6Jni)]),
    );

    // 7) 核对补充 #2(d)：pkgAnchor 命中无 Tapestry.toml 仅含 pkg.jni 子包时不误报 E0514，且未命中独立文件时正确回退 loadPackage(file)
    const d7 = join(dir, "subpkg_anchor");
    mkdirSync(join(d7, "a"), { recursive: true });
    writeFileSync(join(d7, "Tapestry.toml"), "[package]\nname = \"app\"\n\n[dependencies]\na = { path = \"a\" }\n");
    writeFileSync(join(d7, "a/pkg.jni"), "```jenny_decl\nmodule a\npub fn add2(k: i64) -> i64\n```\n");
    const a7Jn = join(d7, "a/pkg.jn");
    writeFileSync(a7Jn, "module a\npub fn add2(k: i64) -> i64 { return k + 2 }\n");
    const m7Jn = join(d7, "main.jn");
    writeFileSync(m7Jn, "import a\nfn f() -> i64 { return a.add2(40) }\ntest \"ok\" { assert(f() == 42) }\n");
    const r7Run = cli(["run", m7Jn, "--json"]);
    assert.equal(r7Run.status, 0, r7Run.out);
    const j7Run = JSON.parse(r7Run.stdout) as RunJson;
    assert.equal(j7Run.check, "passed");
    assert.equal(j7Run.outcomes[0]?.kind, "pass");
    const r7Hit = frontendRun(a7Jn, true, false, undefined, m7Jn);
    assert.equal(r7Hit.errors, 0, `pkgAnchor 命中 a/pkg.jn 不得退回 D326 假 E0514，实得 errors=${r7Hit.errors}`);
    const unrelated = join(dir, "unrelated.jn");
    writeFileSync(unrelated, "fn bad() -> i64 {\n  val s: String = String.from_str(\"x\")\n  val a: String = own s\n  val b: String = own s\n  return 1\n}\n");
    const r7Miss = frontendRun(unrelated, true, false, undefined, m7Jn);
    assert.equal(r7Miss.errors, 1, `pkgAnchor 未命中独立文件须回退 loadPackage(file) 并检出 E0201，实得 errors=${r7Miss.errors}`);
    assert.ok(r7Miss.current.segs.flatMap((s) => s.diagnostics).some((d) => d.code === "E0201_USE_AFTER_OWN"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// S2.6-3：gen.ts / run.ts 全量接入共用降级层、D330 根治、默认 normal 与 20 格压力矩阵
// ============================================================================

/** 零诊断前置校验 + 以指定 RuntimeOptions 装载并运行指定零参函数（断言 pass 与精确返回值） */
function runGcCheckedStress(src: string, fnName: string, expected: bigint, file = "s26_matrix.jn", opts: RuntimeOptions = { gcAuditMode: "stress" }): Loaded {
  const verdict = checkerVerdict({
    id: file,
    corpus: "spec_corpus",
    files: [{ name: file, text: src }],
    knownGap: false,
  });
  assert.equal(verdict.verdict, "accepted", `${file} 须过 jenny check 零诊断前置，实得 codes=${JSON.stringify(verdict.codes)}`);
  const { inputs, parseErrors } = parseSource(src, file);
  assert.deepEqual(parseErrors, [], `${file} 解析应无错误`);
  const ld = load(inputs, 1_000_000, null, opts);
  assert.deepEqual(ld.unsupported, [], `${file} 不应含不可执行声明`);
  let got: bigint | undefined;
  const outcome = runOne(ld, fnName, () => {
    const f = ld.fns[fnName];
    assert.ok(f !== undefined, `${file} 找不到函数 ${fnName}`);
    const v = f();
    got = intOf(v);
    return v;
  });
  assert.equal(outcome.kind, "pass", `${file}:${fnName} 在 gcAuditMode=${opts.gcAuditMode ?? "default"} 下应 pass，实得 ${outcome.kind}: ${outcome.detail}`);
  assert.equal(got, expected, `${file}:${fnName} 返回值不符`);
  return ld;
}

test("S2.6-3 默认值锁（S11）：Runtime 默认 gcAuditMode 为 normal 且含 gc 程序触发审计", () => {
  const rt = new Runtime();
  assert.equal(rt.getGcDomainForTest().auditMode, "normal", "Runtime 默认 gcAuditMode 必须为 normal");
  const ld = runGcCheckedStress(`
struct Node { v: i64 }
fn main() -> i64 {
  val a: gc Node = new gc Node { v: 10 }
  val b: gc Node = new gc Node { v: 32 }
  return a.v + b.v
}
`, "main", 42n, "s26_default_normal.jn", {});
  assert.ok(ld.rt.getGcDomainForTest().auditStats.safepointChecks > 0, "默认 normal 模式下含 gc 程序须至少执行 1 次安全点审计");
});

test("S2.6-3 D330 回归（S8）：自动驱动构参 5 形态（Vec / struct / enum / 元组 / 多 own 实参）在 stress 下 pass", () => {
  const cases: { name: string; src: string; fn: string; expect: string }[] = [
    {
      name: "r01_driver_vec_gc",
      src: `
struct Node { v: i64 }
fn f(xs: Vec<gc Node>) -> i64 {
  return xs.len()
}
`,
      fn: "f",
      expect: "2",
    },
    {
      name: "d330_struct_gc",
      src: `
struct Node { v: i64 }
struct Pair { a: gc Node, b: gc Node }
fn f(p: Pair) -> i64 {
  return p.a.v + p.b.v
}
`,
      fn: "f",
      expect: "2",
    },
    {
      name: "d330_enum_gc",
      src: `
struct Node { v: i64 }
enum E { Two(gc Node, gc Node), Empty }
fn f(e: E) -> i64 {
  return match e {
    E.Two(a, b) -> a.v + b.v
    E.Empty -> 0
  }
}
`,
      fn: "f",
      expect: "2",
    },
    {
      name: "d330_tuple_gc",
      src: `
struct Node { v: i64 }
fn f(t: (gc Node, gc Node)) -> i64 {
  return t.p0.v + t.p1.v
}
`,
      fn: "f",
      expect: "2",
    },
    {
      name: "d330_multi_own_gc",
      src: `
struct Node { v: i64 }
fn f(own a: gc Node, own b: gc Node, own c: Vec<gc Node>) -> i64 {
  return a.v + b.v + c.len()
}
`,
      fn: "f",
      expect: "4",
    },
  ];
  for (const tc of cases) {
    const file = `${tc.name}.jn`;
    const verdict = checkerVerdict({ id: file, corpus: "spec_corpus", files: [{ name: file, text: tc.src }], knownGap: false });
    assert.equal(verdict.verdict, "accepted", `${tc.name} 须零诊断，实得 ${JSON.stringify(verdict.codes)}`);
    const { inputs, parseErrors } = parseSource(tc.src, file);
    assert.deepEqual(parseErrors, []);
    const ld = load(inputs, 1_000_000, null, { gcAuditMode: "stress" });
    const decls = collectDecls(inputs.map((i) => i.ast));
    const fnDecl = decls.fns.get(tc.fn);
    assert.ok(fnDecl !== undefined);
    const { outcome, value } = driveRet(ld, fnDecl, decls, 0);
    assert.equal(outcome.kind, "pass", `${tc.name} stress 驱动须 pass，实得 ${outcome.kind}: ${outcome.detail}`);
    assert.equal(value, tc.expect, `${tc.name} 返回值不符`);
  }
});

test("S2.6-3 端到端压力矩阵 ①～④：直接根、W2-4 借用与 mut 形参覆写、模式绑定、KA 守卫保活", () => {
  // ① 具名 val / var gc T 与 gc? T
  runGcCheckedStress(`
struct Node { v: i64 }
fn m1() -> i64 {
  val a: gc Node = new gc Node { v: 7 }
  var b: gc? Node = null
  b = new gc Node { v: 13 }
  val c: gc Node = new gc Node { v: 20 }
  return if b != null { a.v + b.v + c.v } else { 0 }
}
`, "m1", 40n, "m01_direct.jn");

  // ② 默认只读借用形参 f(x: gc T) 与 mut 形参 f(mut x: gc T) 覆写刷新（含跨帧链、从 gc 宿主字段传借用形参 W2-4 与覆写后安全点）
  runGcCheckedStress(`
struct Node { v: i64 }
struct Box { item: gc Node }
fn read_param(x: gc Node) -> i64 {
  val t: gc Node = new gc Node { v: 5 }
  return x.v + t.v
}
fn mut_overwrite(mut x: gc Node) -> i64 {
  val old_v: i64 = x.v
  x = new gc Node { v: old_v + 10 }
  val t: gc Node = new gc Node { v: 3 }
  return x.v + t.v
}
fn forward_mut(mut p: gc Node) -> i64 {
  val r: i64 = mut_overwrite(mut p)
  val t2: gc Node = new gc Node { v: 1 }
  return r + p.v + t2.v
}
fn m2() -> i64 {
  var g: gc Node = new gc Node { v: 4 }
  val r1: i64 = read_param(g)
  val r2: i64 = forward_mut(mut g)
  val b: gc Box = new gc Box { item: new gc Node { v: 6 } }
  val r3: i64 = read_param(b.item)
  return r1 + r2 + g.v + r3
}
`, "m2", 66n, "m02_w24_params.jn");

  // ②-W2-4 独立验证：被调方借用形参 x: gc Node 脱离调用方影子帧单独保活（锁住 S1：漏发借用形参 gcShadowSet 必报 GC_AUDIT_MISSED_ROOT）
  {
    const w24Src = `
struct Node { v: i64 }
fn read_param_w24(x: gc Node) -> i64 {
  val t: gc Node = new gc Node { v: 5 }
  return x.v + t.v
}
`;
    const chk = checkerVerdict({ id: "m02_w24_direct.jn", corpus: "spec_corpus", files: [{ name: "m02_w24_direct.jn", text: w24Src }], knownGap: false });
    assert.equal(chk.verdict, "accepted");
    const { inputs, parseErrors } = parseSource(w24Src, "m02_w24_direct.jn");
    assert.deepEqual(parseErrors, []);
    const ld = load(inputs, undefined, null, { gcAuditMode: "stress" });
    const out = runOne(ld, "read_param_w24", () => {
      const arg = ld.rt.gcAlloc("Node", ld.rt.rec("Node", { v: ld.rt.int(12n, "i64") }, "m02_w24:1:1"), "m02_w24:1:1", null, 0);
      const res = ld.fns["read_param_w24"]!(arg);
      assert.equal((res as { k?: string; v?: bigint }).v, 17n);
      return res;
    });
    assert.equal(out.kind, "pass", `m02_w24_direct 在 stress 下应 pass，实得 ${out.kind}: ${out.detail}`);
  }

  // ③ 模式绑定（match / if is / val 解构）
  runGcCheckedStress(`
struct Node { v: i64 }
struct Box2 { a: gc Node, b: i64 }
enum Opt { Some(gc Node), None }
fn m3() -> i64 {
  val o: Opt = Opt.Some(new gc Node { v: 11 })
  val r1: i64 = match o {
    Opt.Some(n) -> {
      val tmp: gc Node = new gc Node { v: 2 }
      n.v + tmp.v
    }
    Opt.None -> 0
  }
  val opt2: gc? Node = new gc Node { v: 9 }
  var r2: i64 = 0
  if opt2 is some(x) {
    val tmp2: gc Node = new gc Node { v: 3 }
    r2 = x.v + tmp2.v
  }
  val bx: Box2 = Box2 { a: new gc Node { v: 5 }, b: 6 }
  val Box2 { a: na, b: nb } = bx
  val tmp3: gc Node = new gc Node { v: 1 }
  return r1 + r2 + na.v + nb + tmp3.v
}
`, "m3", 37n, "m03_pattern_bind.jn");

  // ④ KA 隐式守卫跨别名断边保活期间触发安全点（旧 Child 仅由 temp_ka_guard 保根）
  runGcCheckedStress(`
struct Child { v: i64 }
impl Child {
  fn read_after(self, cb: fn() -> void) -> i64 {
    cb()
    val trig: gc Child = new gc Child { v: 1 }
    return self.v + trig.v
  }
}
struct Owner { child: gc Child }
fn m4() -> i64 {
  val c: gc Child = new gc Child { v: 42 }
  val wc: gc(weak) Child = c.weak()
  val o1: gc Owner = new gc Owner { child: c }
  drop c
  val o2: gc Owner = o1
  val kill = fn[copy o2]() -> void { o2.child = new gc Child { v: 1 } }
  val got: i64 = o1.child.read_after(kill)
  if wc.is_alive() { return -1 }
  return got
}
`, "m4", 43n, "m04_ka_guard.jn");
});

test("S2.6-3 端到端压力矩阵 ⑤～⑬：第 1 类复合根宿主全矩阵（含记录载荷枚举 U9 与栈闭包）", () => {
  // ⑤ 内联 struct 与嵌套 struct
  runGcCheckedStress(`
struct Node { v: i64 }
struct Inner { a: gc Node, k: i64 }
struct Outer { inn: Inner, b: gc Node }
fn m5() -> i64 {
  val o: Outer = Outer { inn: Inner { a: new gc Node { v: 3 }, k: 4 }, b: new gc Node { v: 5 } }
  val t: gc Node = new gc Node { v: 6 }
  return o.inn.a.v + o.inn.k + o.b.v + t.v
}
`, "m5", 18n, "m05_nested_struct.jn");

  // ⑥ 元组 (gc T, i64)
  runGcCheckedStress(`
struct Node { v: i64 }
fn m6() -> i64 {
  val p: (gc Node, i64) = (new gc Node { v: 12 }, 8)
  val t: gc Node = new gc Node { v: 4 }
  return p.p0.v + p.p1 + t.v
}
`, "m6", 24n, "m06_tuple.jn");

  // ⑦ 定长数组 [3]gc T
  runGcCheckedStress(`
struct Node { v: i64 }
fn m7() -> i64 {
  val arr: [3]gc Node = [new gc Node { v: 2 }, new gc Node { v: 3 }, new gc Node { v: 5 }]
  val t: gc Node = new gc Node { v: 7 }
  return arr[0].v + arr[1].v + arr[2].v + t.v
}
`, "m7", 17n, "m07_array.jn");

  // ⑧ Vec<gc T> 与 Vec<heap NodeWithGc>
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Wrap { leaf: gc Leaf }
fn m8() -> i64 {
  var xs: Vec<gc Leaf> = Vec.new()
  xs.push(new gc Leaf { v: 1 })
  xs.push(new gc Leaf { v: 2 })
  var bs: Vec<heap Wrap> = Vec.new()
  bs.push(new heap Wrap { leaf: new gc Leaf { v: 10 } })
  bs.push(new heap Wrap { leaf: new gc Leaf { v: 20 } })
  val t: gc Leaf = new gc Leaf { v: 5 }
  return xs[0].v + xs[1].v + bs[0].leaf.v + bs[1].leaf.v + t.v
}
`, "m8", 38n, "m08_vec.jn");

  // ⑨ SlotBuf<gc T>（稀疏占用槽位）
  runGcCheckedStress(`
struct Leaf { v: i64 }
fn m9() -> i64 {
  var sb: SlotBuf<gc Leaf> = SlotBuf.new(4)
  val _p1: SlotPut<gc Leaf> = sb.put(own new gc Leaf { v: 11 })
  val _p2: SlotPut<gc Leaf> = sb.put(own new gc Leaf { v: 22 })
  val removed: gc? Leaf = sb.take(0)
  val _p3: SlotPut<gc Leaf> = sb.put(own new gc Leaf { v: 33 })
  val t: gc Leaf = new gc Leaf { v: 4 }
  val r0: i64 = if removed != null { removed.v } else { 0 }
  return r0 + sb.len() + t.v
}
`, "m9", 17n, "m09_slotbuf.jn");

  // ⑩ 带标签 enum（多变体切换，含记录载荷枚举 U9 与无 gc 变体）
  runGcCheckedStress(`
struct Leaf { v: i64 }
enum Msg {
  Rec { a: i64, g: gc Leaf, b: i64 },
  Tup(gc Leaf, i64),
  Plain(i64)
}
fn m10() -> i64 {
  var m: Msg = Msg.Rec { a: 1, g: new gc Leaf { v: 10 }, b: 2 }
  val t1: gc Leaf = new gc Leaf { v: 3 }
  val s1: i64 = match m {
    Msg.Rec { a, g, b } -> a + g.v + b
    Msg.Tup(g, k) -> g.v + k
    Msg.Plain(k) -> k
  }
  m = Msg.Tup(new gc Leaf { v: 20 }, 4)
  val t2: gc Leaf = new gc Leaf { v: 5 }
  val s2: i64 = match m {
    Msg.Rec { a, g, b } -> a + g.v + b
    Msg.Tup(g, k) -> g.v + k
    Msg.Plain(k) -> k
  }
  m = Msg.Plain(6)
  val t3: gc Leaf = new gc Leaf { v: 7 }
  return s1 + s2 + t1.v + t2.v + t3.v + 6
}
`, "m10", 58n, "m10_enum_record.jn");

  // ⑪ 非 gc 复合体的 T? 与 T ! E（仅追踪 ok 侧）
  runGcCheckedStress(`
struct Leaf { v: i64 }
error MyErr { Boom }
fn make_ok(flag: bool) -> (gc Leaf, i64) ! MyErr {
  if !flag { raise MyErr.Boom }
  val g: gc Leaf = new gc Leaf { v: 15 }
  return (g, 5)
}
fn m11() -> i64 {
  var opt: (gc Leaf, i64)? = (new gc Leaf { v: 8 }, 2)
  val t1: gc Leaf = new gc Leaf { v: 1 }
  val r1: i64 = if opt is some(p) { p.p0.v + p.p1 } else { 0 }
  val res: (gc Leaf, i64) ! MyErr = make_ok(true)
  val t2: gc Leaf = new gc Leaf { v: 3 }
  val r2: i64 = match res {
    ok(p) -> p.p0.v + p.p1
    err(_) -> 0
  }
  val bad: (gc Leaf, i64) ! MyErr = make_ok(false)
  val t3: gc Leaf = new gc Leaf { v: 4 }
  val r3: i64 = match bad {
    ok(_) -> 100
    err(_) -> 7
  }
  return r1 + r2 + r3 + t1.v + t2.v + t3.v
}
`, "m11", 45n, "m11_nullable_result.jn");

  // ⑫ 多层独占盒 gc → heap Mid → heap Inner → gc 跨堆环（退出前拆环，并验证未拆环仍由 T17 拦住）
  runGcCheckedStress(`
struct Inner { next: gc? Cyc, v: i64 }
struct Mid { inner: heap Inner }
struct Cyc { h: heap Mid, v: i64 }
fn m12() -> i64 {
  val a: gc Cyc = new gc Cyc { h: new heap Mid { inner: new heap Inner { next: null, v: 10 } }, v: 1 }
  val b: gc Cyc = new gc Cyc { h: new heap Mid { inner: new heap Inner { next: a, v: 20 } }, v: 2 }
  a.h.inner.next = b
  val t: gc Cyc = new gc Cyc { h: new heap Mid { inner: new heap Inner { next: null, v: 30 } }, v: 3 }
  val ans: i64 = a.v + b.v + a.h.inner.v + b.h.inner.v + t.h.inner.v
  // §5.2：测试退出前显式置 null 拆环（T17 留给 S2.7 退役）
  a.h.inner.next = null
  b.h.inner.next = null
  return ans
}
`, "m12", 63n, "m12_nested_heap_cycle.jn");

  // ⑬ 栈闭包环境 fn[copy g, x = o.f]
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Boxed { v: i64 }
fn apply(f: fn() -> i64) -> i64 {
  val trig: gc Leaf = new gc Leaf { v: 2 }
  return f() + trig.v
}
fn m13() -> i64 {
  val g: gc Leaf = new gc Leaf { v: 10 }
  val o: gc Boxed = new gc Boxed { v: 20 }
  val f: fn() -> i64 = fn[copy g, x = o.v]() -> i64 {
    val t: gc Leaf = new gc Leaf { v: 3 }
    return g.v + x + t.v
  }
  val mid: gc Leaf = new gc Leaf { v: 4 }
  return apply(f) + mid.v
}
`, "m13", 39n, "m13_stack_closure.jn");
});

test("S2.6-3 端到端压力矩阵 ⑭～⑰：擦除载体（heap/gc fn、heap/gc dyn）与句柄表 Live/Deferred", () => {
  // ⑭ heap fn[copy g] 与 gc fn[copy g]
  runGcCheckedStress(`
struct Leaf { v: i64 }
fn m14() -> i64 {
  val g1: gc Leaf = new gc Leaf { v: 10 }
  val g2: gc Leaf = new gc Leaf { v: 20 }
  val hf: heap fn() -> i64 = new heap fn[copy g1]() -> i64 {
    val t: gc Leaf = new gc Leaf { v: 1 }
    return g1.v + t.v
  }
  val gf: gc fn() -> i64 = new gc fn[copy g2]() -> i64 {
    val t: gc Leaf = new gc Leaf { v: 2 }
    return g2.v + t.v
  }
  val trig: gc Leaf = new gc Leaf { v: 3 }
  return hf() + gf() + trig.v
}
`, "m14", 36n, "m14_erased_fn.jn");

  // ⑮ heap dyn Trait 与 gc dyn Trait（含无 gc 具体类型 typeIdx=0 对照）
  runGcCheckedStress(`
struct Leaf { v: i64 }
trait Score { fn score(self) -> i64 }
struct WithGc { leaf: gc Leaf }
struct NoGc { n: i64 }
impl Score for WithGc { fn score(self) -> i64 { return self.leaf.v } }
impl Score for NoGc { fn score(self) -> i64 { return self.n } }
fn m15() -> i64 {
  val hd1: heap dyn Score = new heap WithGc { leaf: new gc Leaf { v: 11 } }
  val hd0: heap dyn Score = new heap NoGc { n: 22 }
  val gd1: gc dyn Score = new gc WithGc { leaf: new gc Leaf { v: 33 } }
  val gd0: gc dyn Score = new gc NoGc { n: 44 }
  val trig: gc Leaf = new gc Leaf { v: 5 }
  return hd1.score() + hd0.score() + gd1.score() + gd0.score() + trig.v
}
`, "m15", 115n, "m15_erased_dyn.jn");

  // ⑯ 句柄表 Live：handle(own) WrapperWithGc
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Wrap { leaf: gc Leaf }
fn m16() -> i64 ! HandleError {
  val h: handle(own) Wrap = new handle Wrap { leaf: new gc Leaf { v: 42 } }
  val trig: gc Leaf = new gc Leaf { v: 8 }
  val w: handle Wrap = h.weak()
  val g: borrow Wrap = w.get()?
  return g.leaf.v + trig.v
}
`, "m16", 50n, "m16_handle_live.jn");

  // ⑰ 句柄表 Deferred（主柄已析构、活跃 borrow guard 保活含 gc 载荷期间触发安全点）
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Wrap { leaf: gc Leaf }
fn m17() -> i64 ! HandleError {
  val h: handle(own) Wrap = new handle Wrap { leaf: new gc Leaf { v: 30 } }
  val w: handle Wrap = h.weak()
  val g: borrow Wrap = w.get()?
  drop h
  val trig: gc Leaf = new gc Leaf { v: 12 }
  return g.leaf.v + trig.v
}
`, "m17", 42n, "m17_handle_deferred.jn");
});

test("S2.6-3 端到端压力矩阵 ⑱（6 类无名临时逐类一格）、⑲（死槽清零）与 ⑳（4 个钩子安全点正例）", () => {
  // ⑱-1 实参中间值 temp_arg
  runGcCheckedStress(`
struct Leaf { v: i64 }
fn mk(n: i64) -> gc Leaf { return new gc Leaf { v: n } }
fn add2(own a: gc Leaf, own b: gc Leaf) -> i64 { return a.v + b.v }
fn m18_1() -> i64 {
  return add2(own mk(10), own mk(20))
}
`, "m18_1", 30n, "m18_1_temp_arg.jn");

  // ⑱-2 方法链临时接收者 temp_recv
  runGcCheckedStress(`
struct Leaf { v: i64 }
impl Leaf {
  fn add_with(self, other: gc Leaf) -> i64 { return self.v + other.v }
}
fn mk(n: i64) -> gc Leaf { return new gc Leaf { v: n } }
fn m18_2() -> i64 {
  return mk(11).add_with(mk(22))
}
`, "m18_2", 33n, "m18_2_temp_recv.jn");

  // ⑱-3 构造已求值字段 temp_ctor_field
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Pair { a: gc Leaf, b: gc Leaf }
fn mk(n: i64) -> gc Leaf { return new gc Leaf { v: n } }
fn m18_3() -> i64 {
  val p: Pair = Pair { a: mk(7), b: mk(8) }
  val g: gc Pair = new gc Pair { a: mk(9), b: mk(10) }
  return p.a.v + p.b.v + g.a.v + g.b.v
}
`, "m18_3", 34n, "m18_3_temp_ctor_field.jn");

  // ⑱-4 返回中值跨越 ensures 与局部析构钩子（S4 变异目标）
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct AllocHook { tag: i64 }
impl AllocHook {
  fn drop(own self) -> void {
    val tmp: gc Leaf = new gc Leaf { v: self.tag }
    val _x: i64 = tmp.v
  }
}
fn ret_across_hook() -> gc Leaf
  ensures result.v == 55
{
  val hook: AllocHook = AllocHook { tag: 99 }
  val ret: gc Leaf = new gc Leaf { v: 55 }
  return ret
}
fn m18_4() -> i64 {
  val g: gc Leaf = ret_across_hook()
  return g.v
}
`, "m18_4", 55n, "m18_4_temp_ret.jn");

  // ⑱-5 match / for 无名宿主 temp_host
  runGcCheckedStress(`
struct Leaf { v: i64 }
enum Opt { Some(gc Leaf), None }
fn mk_opt(n: i64) -> Opt { return Opt.Some(new gc Leaf { v: n }) }
fn mk_vec() -> Vec<gc Leaf> {
  var v: Vec<gc Leaf> = Vec.new()
  v.push(new gc Leaf { v: 3 })
  v.push(new gc Leaf { v: 4 })
  return v
}
fn m18_5() -> i64 {
  val a: i64 = match mk_opt(10) {
    Opt.Some(x) -> {
      val t: gc Leaf = new gc Leaf { v: 1 }
      x.v + t.v
    }
    Opt.None -> 0
  }
  var sum: i64 = a
  for item in mk_vec() {
    val t: gc Leaf = new gc Leaf { v: 2 }
    sum = sum + item.v + t.v
  }
  return sum
}
`, "m18_5", 22n, "m18_5_temp_host.jn");

  // ⑱-6 KA 守卫槽 temp_ka_guard
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Box1 { opt: gc? Leaf }
fn m18_6() -> i64 {
  val b: gc Box1 = new gc Box1 { opt: new gc Leaf { v: 25 } }
  if b.opt != null {
    val t: gc Leaf = new gc Leaf { v: 5 }
    return b.opt.v + t.v
  }
  return 0
}
`, "m18_6", 30n, "m18_6_temp_ka.jn");

  // ⑲ 死槽置 NULL（own x 移交、覆写 x = new_gc、显式 drop x 后紧接分配安全点；S3 变异目标）
  runGcCheckedStress(`
struct Leaf { v: i64 }
fn take_it(own x: gc Leaf) -> i64 {
  val t: gc Leaf = new gc Leaf { v: 1 }
  return x.v + t.v
}
fn m19() -> i64 {
  val a: gc Leaf = new gc Leaf { v: 10 }
  val keep_a: gc Leaf = a
  val r1: i64 = take_it(own a)
  val t1: gc Leaf = new gc Leaf { v: 2 }
  var b: gc Leaf = new gc Leaf { v: 20 }
  val keep_b: gc Leaf = b
  b = new gc Leaf { v: 30 }
  val t2: gc Leaf = new gc Leaf { v: 3 }
  val c: gc Leaf = new gc Leaf { v: 40 }
  val keep_c: gc Leaf = c
  drop c
  val t3: gc Leaf = new gc Leaf { v: 4 }
  return r1 + keep_a.v + keep_b.v + b.v + keep_c.v + t1.v + t2.v + t3.v
}
`, "m19", 120n, "m19_nullify.jn");

  // ⑳-1 作用域退出先析构后摘根（S6 变异目标）
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Hook { k: i64 }
impl Hook {
  fn drop(own self) -> void {
    val t: gc Leaf = new gc Leaf { v: self.k }
    val _v: i64 = t.v
  }
}
struct WithHook { g: gc Leaf, f: Hook }
fn m20_1() -> i64 {
  val a: gc Leaf = new gc Leaf { v: 11 }
  if true {
    val w: WithHook = WithHook { g: new gc Leaf { v: 22 }, f: Hook { k: 3 } }
    val _x: i64 = w.g.v
  }
  return a.v
}
`, "m20_1", 11n, "m20_1_scope_exit_hook.jn");

  // ⑳-2 语句临时 tend 析构钩子内分配 gc
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Hook { k: i64 }
impl Hook {
  fn drop(own self) -> void {
    val t: gc Leaf = new gc Leaf { v: self.k }
    val _v: i64 = t.v
  }
}
fn mk_hook(k: i64) -> Hook { return Hook { k } }
fn m20_2() -> i64 {
  val keep: gc Leaf = new gc Leaf { v: 19 }
  val _k: i64 = mk_hook(7).k
  return keep.v
}
`, "m20_2", 19n, "m20_2_tend_hook.jn");

  // ⑳-3 assign 覆写含 gc 复合旧值触发旧值钩子内分配 gc
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Hook { k: i64 }
impl Hook {
  fn drop(own self) -> void {
    val t: gc Leaf = new gc Leaf { v: self.k }
    val _v: i64 = t.v
  }
}
struct BoxH { g: gc Leaf, h: Hook }
fn m20_3() -> i64 {
  var b: BoxH = BoxH { g: new gc Leaf { v: 10 }, h: Hook { k: 1 } }
  b = BoxH { g: new gc Leaf { v: 25 }, h: Hook { k: 2 } }
  return b.g.v
}
`, "m20_3", 25n, "m20_3_assign_hook.jn");

  // ⑳-4 嵌套复合结构体部分析构计数口径
  runGcCheckedStress(`
struct Leaf { v: i64 }
struct Hook { k: i64 }
impl Hook {
  fn drop(own self) -> void {
    val t: gc Leaf = new gc Leaf { v: self.k }
    val _v: i64 = t.v
  }
}
struct Inner { h: gc Leaf, f2: Hook }
struct Outer { inner: Inner, f1: Hook }
fn m20_4() -> i64 {
  val outer_keep: gc Leaf = new gc Leaf { v: 41 }
  if true {
    val o: Outer = Outer { inner: Inner { h: new gc Leaf { v: 9 }, f2: Hook { k: 2 } }, f1: Hook { k: 1 } }
    val _v: i64 = o.inner.h.v
  }
  return outer_keep.v
}
`, "m20_4", 41n, "m20_4_nested_partial_drop.jn");
});

test("S2.6-3 黄金事件流 v1 合同夹具：3 份夹具覆盖 11 类事件、逐行校验、逐字比对（设计卡 §4.6）", () => {
  const cases = [
    "01_lifecycle_shadow_weak",
    "02_composite_drop_hook",
    "03_guard_ka_kb",
  ] as const;
  const coveredKinds = new Set<string>();
  for (const name of cases) {
    const relJn = `tests/golden_events/gc/${name}.jn`;
    const absJn = join(compilerDir, relJn);
    const absNdjson = join(compilerDir, `tests/golden_events/gc/${name}.ndjson`);
    const src = readFileSync(absJn, "utf8");
    const chk = frontendRun(absJn, true, false);
    assert.equal(chk.errors, 0, `${name}: check 必须零诊断`);
    const { inputs, parseErrors } = parseSource(src, relJn);
    assert.deepEqual(parseErrors, [], `${name}: parse 必须无错`);
    const ld = load(inputs, undefined, null, { gcAuditMode: "stress", goldenStream: true });
    assert.deepEqual(ld.unsupported, [], `${name}: 不得含不可执行声明`);
    assert.ok(ld.tests.length > 0, `${name}: 应含至少 1 个 test 块`);
    for (const t of ld.tests) {
      const o = runOne(ld, t.name, t.fn);
      assert.equal(o.kind, "pass", `${name}/${t.name} 应通过，得到 ${o.kind}: ${o.detail}`);
    }
    const header: GoldenStreamHeader = {
      schema_version: 1,
      kind: "stream_header",
      backend: "jrt",
      unit: `${name}.jn`,
      gc_policy: "cyclic",
    };
    const actual = ld.rt.serializeGoldenStream(header);
    const expected = readFileSync(absNdjson, "utf8");
    const lines = actual.trim().split("\n");
    assert.ok(lines.length >= 2, `${name}: 事件流应至少含流头与 1 条事件`);
    validateGoldenHeader(JSON.parse(lines[0]!));
    for (let i = 1; i < lines.length; i++) {
      const ev = validateGoldenEvent(JSON.parse(lines[i]!));
      coveredKinds.add(ev.kind);
    }
    assert.equal(actual, expected, `${name}: 重跑生成的黄金事件流须与提交的 .ndjson 逐字一致`);
  }
  const required = [
    "gc_alloc",
    "gc_retain",
    "gc_release",
    "gc_dead",
    "gc_weak",
    "gc_guard",
    "gc_shadow",
    "gc_comp_root",
    "gc_safepoint_audit",
    "drop_event",
    "domain_end",
  ];
  for (const k of required) {
    assert.ok(coveredKinds.has(k), `3 份黄金事件流夹具合计须覆盖 ${k}，当前仅有: ${[...coveredKinds].sort().join(", ")}`);
  }
});

test("S2.6-3 U5 守卫审计报告条目集合 = 生成代码守卫调用点集合（规范语料含 gc 单元 + 默认方法 + 常见守卫）", () => {
  const extractEmittedGuardSites = (jsCode: string): string[] => {
    const out: string[] = [];
    const re = /rt\.(?:gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcAssignInPlace|gcIndexSet|gcCompoundAssign)\(([^;\n]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(jsCode)) !== null) {
      const argsStr = m[1]!;
      const siteMatch = /"([^"]+:\d+:\d+)"(?:\s*,\s*\{[^}]*\})?\s*$/.exec(argsStr);
      assert.ok(siteMatch !== null, `守卫调用点缺少 site 字面量：${m[0]}`);
      out.push(siteMatch[1]!);
    }
    return out.sort();
  };

  let checkedUnits = 0;
  let totalGuardSites = 0;
  const checkOne = (label: string, inputs: ReturnType<typeof parseSource>["inputs"]): void => {
    let ld: Loaded;
    try {
      ld = load(inputs, 200_000);
    } catch {
      return;
    }
    if (ld.unsupported.length > 0 || ld.gcGuardAuditReport === undefined) return;
    const reportSites = ld.gcGuardAuditReport.entries.map((e) => e.site).sort();
    const emittedSites = extractEmittedGuardSites(ld.code);
    assert.deepEqual(
      emittedSites,
      reportSites,
      `U5 守卫报告与生成代码调用点不一致（${label}）：emitted=${JSON.stringify(emittedSites)} vs report=${JSON.stringify(reportSites)}`,
    );
    checkedUnits += 1;
    totalGuardSites += reportSites.length;
  };

  // 1) 规范语料中所有含 `gc` 且被接受的单元
  for (const u of specCorpus()) {
    const joined = u.files.map((f) => f.text).join("\n");
    if (!/\bgc\b/.test(joined)) continue;
    const cv = checkerVerdict(u);
    if (cv.verdict !== "accepted") continue;
    const inputs = u.files.flatMap((f) => parseSource(f.text, f.name).inputs);
    checkOne(u.id, inputs);
  }

  // 2) 含多 impl 默认方法 + 全部常见守卫形态的显式夹具（验证 U5 成对默认方法条目一一对应）
  const multiImplSrc = `
struct Leaf { v: i64 }
impl Leaf {
  fn get(self) -> i64 { return self.v }
  fn bump(mut self, d: i64) -> i64 { self.v = self.v + d; return self.v }
}
trait Reader {
  fn read_leaf(self) -> gc Leaf
  fn twice(self) -> i64 {
    val g: gc Leaf = self.read_leaf()
    return g.get() + g.bump(1)
  }
}
struct A { leaf: gc Leaf }
struct B { leaf: gc Leaf }
impl Reader for A { fn read_leaf(self) -> gc Leaf { return self.leaf } }
impl Reader for B { fn read_leaf(self) -> gc Leaf { return self.leaf } }
fn use_all() -> i64 {
  val a: A = A { leaf: new gc Leaf { v: 3 } }
  val b: B = B { leaf: new gc Leaf { v: 5 } }
  return a.twice() + b.twice()
}
`;
  checkOne("u5_multi_impl.jn", parseSource(multiImplSrc, "u5_multi_impl.jn").inputs);
  assert.ok(checkedUnits >= 10, `U5 应至少校验 10 个含 gc 单元，实测 ${checkedUnits}`);
  assert.ok(totalGuardSites >= 20, `U5 应至少覆盖 20 个守卫点位，实测 ${totalGuardSites}`);
});

test("S2.6-3 U8 全语料 typeTable 与运行时 defineGcType 严格契约对照", () => {
  let checkedUnits = 0;
  let totalEntries = 0;
  for (const u of specCorpus()) {
    const joined = u.files.map((f) => f.text).join("\n");
    if (!/\bgc\b/.test(joined)) continue;
    const cv = checkerVerdict(u);
    if (cv.verdict !== "accepted") continue;
    const inputs = u.files.flatMap((f) => parseSource(f.text, f.name).inputs);
    let ld: Loaded;
    try {
      ld = load(inputs, 200_000);
    } catch {
      continue;
    }
    if (ld.unsupported.length > 0 || ld.gcLower === undefined) continue;
    const lowerLen = ld.gcLower.typeTable.length;
    if (lowerLen <= 1) continue;
    const rtLen = ld.rt.getGcDomainForTest().typeTable.length;
    assert.equal(rtLen, lowerLen, `U8：${u.id} 运行时 typeTable 长度 (${rtLen}) 须与降级层 (${lowerLen}) 一致`);
    checkedUnits += 1;
    totalEntries += lowerLen - 1;
  }
  assert.ok(checkedUnits >= 10, `U8 应至少校验 10 个含 gc 单元，实测 ${checkedUnits}`);
  assert.ok(totalEntries >= 15, `U8 应至少校验 15 条非零类型描述符，实测 ${totalEntries}`);
});

test("S2.6-3 S9 GC_AUDIT_* 差分与模糊分流纯函数（设计卡 §4.2 C 四条硬规则）", () => {
  const auditCodes = [
    "GC_AUDIT_MISSED_ROOT",
    "GC_AUDIT_DANGLING_ROOT",
    "GC_AUDIT_MISSED_TRACE",
    "GC_AUDIT_MISSED_DETACH",
    "GC_AUDIT_TRUTH_INCONSISTENT",
  ] as const;
  const handleTags = new Set(["RUNTIME_BORROW_VIOLATION", "FENCE_ESCAPE", "HandleError.Invalid", "DOUBLE_DROP", "READ_MOVED", "UAF", "STALE_REF", "illtyped"]);
  const arenaTags = new Set(["ARENA_STALE_ACCESS", "RUNTIME_BORROW_VIOLATION", "BAD_LENGTH", "ArenaError.Invalid", "ArenaError.Borrowed", "DOUBLE_DROP", "READ_MOVED", "UAF", "LEAK", "illtyped"]);

  for (const code of auditCodes) {
    const o: TestOutcome = { name: "probe", kind: "violation", detail: `[${code}] 合成审计违例 @probe.jn:1:1` };
    assert.equal(isGcAuditViolation(o), true, `${code} 必须被 isGcAuditViolation 识别`);
    assert.equal(isBad(o), false, `${code} 不得被 isBad 视为普通内存违例`);
    assert.equal(classifyRefExecUnit("accepted", false, [], [o]), "auditDefect", `accepted + ${code} 必须进 auditDefect`);
    assert.equal(classifyRefExecUnit("accepted", true, [], [o]), "auditDefect", `knownGap + ${code} 不得被豁免，必须进 auditDefect`);
    assert.equal(classifyRefExecUnit("rejected", false, ["E0201"], [o]), "auditDefect", `rejected + ${code} 不得进 rejectedBad，必须进 auditDefect`);
    assert.equal(classifyNegOutcomes([o], handleTags).cls, "auditDefect", `--neg 中 ${code} 不得算 captured，必须进 auditDefect`);
    assert.equal(classifyNegOutcomes([o], arenaTags).cls, "auditDefect", `--neg-arena 中 ${code} 不得算 captured，必须进 auditDefect`);
    assert.equal(
      classifyFuzzEval({ verdict: "accepted", memoryReject: false, audit: o, bad: null, ill: null, unverified: false }),
      "auditDefect",
      `fuzz accepted + ${code} 必须进 auditDefect`,
    );
    assert.equal(
      classifyFuzzEval({ verdict: "rejected", memoryReject: true, audit: o, bad: null, ill: null, unverified: false }),
      "auditDefect",
      `fuzz rejected + ${code} 不得进 rejectedBad，必须进 auditDefect`,
    );
  }
  // 对照：普通 UAF 仍归 rejectedBad / captured / memoryDefect
  const uaf: TestOutcome = { name: "probe", kind: "violation", detail: "[UAF] 已释放 @probe.jn:1:1" };
  assert.equal(isGcAuditViolation(uaf), false);
  assert.equal(isBad(uaf), true);
  assert.equal(classifyRefExecUnit("rejected", false, ["E0201"], [uaf]), "rejectedBad");
  assert.equal(classifyNegOutcomes([uaf], handleTags).cls, "captured");
  assert.equal(classifyFuzzEval({ verdict: "rejected", memoryReject: true, audit: null, bad: uaf, ill: null, unverified: false }), "rejectedBad");
});

test("S2.6-3 S10 默认方法体内闭包多 impl 隔离压力执行 + FC-7 缺计划内部断言", () => {
  const src = `
struct Boxed { v: i64 }
trait Calc {
  fn seed(self) -> i64
  fn run_with_closure(self) -> i64 {
    val g: gc Boxed = new gc Boxed { v: self.seed() }
    val f: gc fn() -> i64 = new gc fn[copy g]() -> i64 {
      val tmp: gc Boxed = new gc Boxed { v: g.v + 1 }
      return tmp.v
    }
    return f() + g.v
  }
}
struct ImplA { base: i64 }
struct ImplB { base: i64 }
impl Calc for ImplA { fn seed(self) -> i64 { return self.base } }
impl Calc for ImplB { fn seed(self) -> i64 { return self.base * 10 } }
fn s10_main() -> i64 {
  val a: ImplA = ImplA { base: 3 }
  val b: ImplB = ImplB { base: 4 }
  return a.run_with_closure() + b.run_with_closure()
}
`;
  // 1) 端到端压力执行：两个 impl 各自拥有独立默认方法闭包计划，stress 下 0 审计报告且结果准确（(4+3) + (41+40) = 88）
  runGcCheckedStress(src, "s10_main", 88n, "s10_default_method_closure.jn");

  // 2) 直接锁住 FC-7：默认方法体内闭包查不到 FnShadowPlan 时必须抛内部错误，不得静默降级为 null
  const { inputs, parseErrors } = parseSource(src, "s10_fc7.jn");
  assert.deepEqual(parseErrors, []);
  const gen = new JsGen();
  gen.generate(inputs);
  const gAny = gen as unknown as {
    gcState: {
      lower: { defaultMethodClosurePlans: Map<unknown, Map<unknown, unknown>> } | null;
      defaultImpl: unknown;
    };
    lookupFnPlan: (key: unknown, label: string) => unknown;
  };
  assert.ok(gAny.gcState.lower !== null, "含 gc 模块应产出 lower 产物");
  assert.equal(gAny.gcState.lower.defaultMethodClosurePlans.size, 2, "两个 impl 须各自登记默认方法闭包计划");
  const [firstImpl] = gAny.gcState.lower.defaultMethodClosurePlans.keys();
  gAny.gcState.defaultImpl = firstImpl;
  const fakeClosure = { kind: "ClosureExpr", params: [], body: { kind: "Block", stmts: [] }, span: { file: "s10_fc7.jn", startLine: 1, startCol: 1, endLine: 1, endCol: 2 } };
  assert.throws(
    () => gAny.lookupFnPlan(fakeClosure, "default_method_closure"),
    /FC-7/,
    "FC-7：默认方法体内闭包缺少 FnShadowPlan 时必须抛内部错误，不得静默不发影子帧",
  );
});

test("S2.6-3 / S2.7-2 T17 退役后未拆强环在 cyclic 域结束回收 pass + U10 残留守卫域结束仍判 fail", () => {
  // 1) T17 已退役：未拆强引用环在 cyclic 域结束第 2.2/5 步回收判 pass
  const cycSrc = `
struct Node { next: gc? Node }
fn make_cycle() -> i64 {
  val a: gc Node = new gc Node { next: null }
  val b: gc Node = new gc Node { next: a }
  a.next = b
  return 1
}
`;
  const chk = checkerVerdict({ id: "t17_cycle.jn", corpus: "spec_corpus", files: [{ name: "t17_cycle.jn", text: cycSrc }], knownGap: false });
  assert.equal(chk.verdict, "accepted", `t17_cycle 应通过静态检查，得到 ${chk.verdict}: ${chk.codes.join(",")}`);
  const ld = compile(cycSrc, "t17_cycle.jn");
  const out = run(ld, "make_cycle");
  assert.equal(out.kind, "pass", `T17 退役后 cyclic 未拆强环在 endGcDomain 须回收判 pass，实得 ${out.kind}: ${out.detail}`);
  assert.equal(ld.rt.gcSnapshot().aliveIds.length, 0);

  // 2) U10：人为泄漏活跃 gc 守卫时，runOne 须在 endGcDomain 判 fail
  const ld2 = compile(`fn ok() -> i64 { return 0 }`, "u10_leak.jn");
  const leakOut = runOne(ld2, "u10_leak_guard", () => {
    const g = ld2.rt.gcAlloc("Node", ld2.rt.int(1n, "i64"), "u10:1:1");
    ld2.rt.gcEnterGuard(g, "Read", "u10:2:1");
    ld2.rt.gcRelease(g, "u10:3:1");
    return ld2.rt.int(0n, "i64");
  });
  assert.equal(leakOut.kind, "fail", "U10：活跃守卫未退出须在 endGcDomain 判 fail");
  assert.match(leakOut.detail, /未释放 gc 隐式守卫/, "U10：失败说明须含未释放 gc 隐式守卫");
});

test("S2.6-3 CLI 开关：--gc-audit / --gc-guard-audit / --golden-events（含 --json 与非法参数拒绝）", () => {
  const fixture = "tests/golden_events/gc/03_guard_ka_kb.jn";
  const runCli = (extra: readonly string[]) =>
    runJennyInProcess(["run", fixture, ...extra], { cwd: compilerDir });

  // 1) --gc-audit=off / normal / stress 均退出 0
  for (const mode of ["off", "normal", "stress"] as const) {
    const r = runCli([`--gc-audit=${mode}`]);
    assert.equal(r.status, 0, `--gc-audit=${mode} 应退出 0，stderr=${r.stderr}`);
  }
  // 非法取值拒绝并退出 1
  const badAudit = runCli(["--gc-audit=bogus"]);
  assert.equal(badAudit.status, 1, "非法 --gc-audit 取值应退出 1");
  assert.match(badAudit.stderr, /非法 --gc-audit/, "应报明确参数错误");

  // 2) --gc-guard-audit 人类表格与 --json 严格 JSON
  const humanAudit = runCli(["--gc-guard-audit"]);
  assert.equal(humanAudit.status, 0, `--gc-guard-audit 应退出 0，stderr=${humanAudit.stderr}`);
  assert.match(humanAudit.stdout, /gc-guard-audit（共 \d+ 处/, "人类输出应含守卫统计表头");

  const jsonAudit = runCli(["--gc-guard-audit", "--json"]);
  assert.equal(jsonAudit.status, 0, `--gc-guard-audit --json 应退出 0，stderr=${jsonAudit.stderr}`);
  const parsed = JSON.parse(jsonAudit.stdout) as {
    gcGuardAudit?: { schemaVersion: number; summary: { total: number; active: number }; entries: unknown[] };
  };
  assert.equal(parsed.gcGuardAudit?.schemaVersion, 1, "--json 应包含 schemaVersion=1 的 gcGuardAudit");
  assert.ok((parsed.gcGuardAudit?.summary.total ?? 0) >= 3, "03_guard_ka_kb 应至少报告 3 处守卫点位");

  // 3) --golden-events=<tmp.ndjson> 写文件 + 裸 --golden-events 直出标准输出纯 NDJSON
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-golden-cli-"));
  try {
    const outFile = join(tmpDir, "out.ndjson");
    const rFile = runCli(["--gc-audit=stress", `--golden-events=${outFile}`]);
    assert.equal(rFile.status, 0, `--golden-events=<file> 应退出 0，stderr=${rFile.stderr}`);
    const written = readFileSync(outFile, "utf8");
    const expected = readFileSync(join(compilerDir, "tests/golden_events/gc/03_guard_ka_kb.ndjson"), "utf8");
    assert.equal(written, expected, "--golden-events=<file> 写出内容应与黄金夹具逐字一致");

    const rStdout = runCli(["--gc-audit=stress", "--golden-events"]);
    assert.equal(rStdout.status, 0, "裸 --golden-events 应退出 0");
    assert.equal(rStdout.stdout, expected, "裸 --golden-events 标准输出应为纯 NDJSON 且与夹具一致");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("S2.6-3 返工锁 A：own 形参消耗的无名临时（w1/w2/w5/多参/方法）与 gc 字段覆写 rhsTmp（v4/h07）在 stress 下 0 审计报告", () => {
  // 1) w1：非泛型自由函数 own 形参收无名 gc 右值
  runGcCheckedStress(`
struct Node { v: i64 }
fn take(own n: gc Node) -> i64 {
  val bump: gc Node = new gc Node { v: 1 }
  return n.v + bump.v - 1
}
fn main() -> i64 { return take(new gc Node { v: 4 }) }
`, "main", 4n, "rework_a_w1.jn");

  // 2) w2：泛型自由函数 own 形参收无名 gc 右值
  runGcCheckedStress(`
struct Node { v: i64 }
fn id<T>(own x: T) -> T {
  val bump: gc Node = new gc Node { v: 1 }
  val _y: i64 = bump.v
  return own x
}
fn main() -> i64 {
  val r: gc Node = id(new gc Node { v: 4 })
  return r.v
}
`, "main", 4n, "rework_a_w2.jn");

  // 3) w5：非泛型自由函数 own 形参收含 gc 的无名复合结构体右值
  runGcCheckedStress(`
struct Node { v: i64 }
struct W { n: gc Node }
fn take(own w: W) -> i64 {
  val bump: gc Node = new gc Node { v: 1 }
  return w.n.v + bump.v - 1
}
fn main() -> i64 { return take(W { n: new gc Node { v: 4 } }) }
`, "main", 4n, "rework_a_w5.jn");

  // 4) 多实参 own 无名临时（实参 1 分配安全点期间实参 0 须持续保根，进被调前双槽原子清零；含实例方法路径）
  runGcCheckedStress(`
struct Node { v: i64 }
struct Acc { base: i64 }
impl Acc {
  fn add2(self, own a: gc Node, own b: gc Node) -> i64 {
    val bump: gc Node = new gc Node { v: 1 }
    return self.base + a.v + b.v + bump.v - 1
  }
}
fn sum2(own a: gc Node, own b: gc Node) -> i64 {
  val bump: gc Node = new gc Node { v: 1 }
  return a.v + b.v + bump.v - 1
}
fn main() -> i64 {
  val acc: Acc = Acc { base: 10 }
  return sum2(new gc Node { v: 3 }, new gc Node { v: 7 }) + acc.add2(new gc Node { v: 8 }, new gc Node { v: 12 })
}
`, "main", 40n, "rework_a_multi_own.jn");

  // 5) v4 / h07：gc 对象字段覆写（rhsTmp 进 lwrite 前须先摘根，且 lwrite 经 cell.gcOwnerObj 为旧字段挂接瞬态复合根）
  runGcCheckedStress(`
struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
struct Wrap { g: gc Node, h: HookRes }
struct Boxed { w: Wrap }
fn main() -> i64 {
  val g: gc Boxed = new gc Boxed { w: Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } } }
  g.w = Wrap { g: new gc Node { v: 9 }, h: HookRes { tag: 2 } }
  return g.w.g.v
}
`, "main", 9n, "rework_a_v4.jn");

  runGcCheckedStress(`
struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
struct Wrap { g1: gc Node, r: HookRes, g2: gc Node }
struct Box2 { w: Wrap }
fn main() -> i64 {
  val keep: gc Node = new gc Node { v: 1 }
  val b: gc Box2 = new gc Box2 { w: Wrap { g1: keep, r: HookRes { tag: 1 }, g2: new gc Node { v: 5 } } }
  b.w = Wrap { g1: keep, r: HookRes { tag: 2 }, g2: new gc Node { v: 6 } }
  return b.w.g1.v + keep.v
}
`, "main", 2n, "rework_a_h07.jn");
});

test("S2.6-3 返工锁 B：矩阵 ⑳ Vec 脱离析构（作用域退出 / truncate / clear / gc 宿主 truncate / 下标覆写）stress 0 审计报告", () => {
  const preamble = `
struct Node { v: i64 }
struct HookRes { tag: i64 }
impl HookRes {
  fn drop(own self) -> void {
    val tmp: gc Node = new gc Node { v: self.tag }
    val _x: i64 = tmp.v
  }
}
struct Wrap { g: gc Node, h: HookRes }
`;
  // 1) v6：栈 Vec 作用域退出析构
  runGcCheckedStress(`${preamble}
fn main() -> i64 {
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } })
  xs.push(Wrap { g: new gc Node { v: 2 }, h: HookRes { tag: 2 } })
  xs.push(Wrap { g: new gc Node { v: 3 }, h: HookRes { tag: 3 } })
  return xs[0].g.v + xs[1].g.v + xs[2].g.v
}
`, "main", 6n, "rework_b_v6_scope_exit.jn");

  // 2) v1：栈 Vec.truncate
  runGcCheckedStress(`${preamble}
fn main() -> i64 {
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } })
  xs.push(Wrap { g: new gc Node { v: 2 }, h: HookRes { tag: 2 } })
  xs.push(Wrap { g: new gc Node { v: 3 }, h: HookRes { tag: 3 } })
  xs.truncate(1)
  return xs.len()
}
`, "main", 1n, "rework_b_v1_truncate.jn");

  // 3) v5：栈 Vec.clear
  runGcCheckedStress(`${preamble}
fn main() -> i64 {
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } })
  xs.push(Wrap { g: new gc Node { v: 2 }, h: HookRes { tag: 2 } })
  xs.clear()
  return xs.len()
}
`, "main", 0n, "rework_b_v5_clear.jn");

  // 4) v2 / h06：gc 对象内 Vec.truncate
  runGcCheckedStress(`${preamble}
struct Holder { xs: Vec<Wrap> }
fn main() -> i64 {
  val h: gc Holder = new gc Holder { xs: Vec.new() }
  h.xs.push(Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } })
  h.xs.push(Wrap { g: new gc Node { v: 2 }, h: HookRes { tag: 2 } })
  h.xs.push(Wrap { g: new gc Node { v: 3 }, h: HookRes { tag: 3 } })
  h.xs.truncate(1)
  return h.xs.len()
}
`, "main", 1n, "rework_b_v2_gc_truncate.jn");

  // 5) Vec 元素下标覆写（lwrite 经 cell.gcElemTypeIdx 为旧元素挂接瞬态复合根）
  runGcCheckedStress(`${preamble}
fn main() -> i64 {
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 1 }, h: HookRes { tag: 1 } })
  xs[0] = Wrap { g: new gc Node { v: 9 }, h: HookRes { tag: 2 } }
  return xs[0].g.v
}
`, "main", 9n, "rework_b_vec_idx_overwrite.jn");
});

test("S2.6-3 返工锁 C：含影子帧函数在异常路径（Hook.drop 故障 / 闭包故障）严格 LIFO 弹帧不报内部断言", () => {
  const x1Src = `
struct Node { v: i64 }
struct Hook { x: i64 }
impl Hook {
  fn drop(own self) -> void {
    val g: gc Node = new gc Node { v: self.x }
    val a: [1]i64 = [g.v]
    val _k: i64 = a[5]
  }
}
fn f() -> i64 {
  val g: gc Node = new gc Node { v: 1 }
  val h: Hook = Hook { x: g.v }
  return h.x
}
fn main() -> i64 { return f() }
`;
  const chk = checkerVerdict({ id: "rework_c_x1.jn", corpus: "spec_corpus", files: [{ name: "rework_c_x1.jn", text: x1Src }], knownGap: false });
  assert.equal(chk.verdict, "accepted", `x1 应通过静态检查，得到 ${chk.verdict}: ${chk.codes.join(",")}`);
  for (const mode of ["off", "normal", "stress"] as const) {
    const ld = load(chk.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, { gcAuditMode: mode });
    const out = run(ld, "main");
    assert.equal(out.kind, "fault", `x1 (${mode}) 应报告 fault，实得 ${out.kind}: ${out.detail}`);
    assert.match(out.detail, /INDEX_OUT_OF_BOUNDS/, `x1 (${mode}) 应报告 INDEX_OUT_OF_BOUNDS，实得 ${out.detail}`);
    assert.doesNotMatch(out.detail, /jrt 内部断言|LIFO/, `x1 (${mode}) 不得报影子帧 LIFO 内部断言`);
    assert.equal(ld.rt.getGcDomainForTest().shadowTop, null, `x1 (${mode}) 异常退出后 shadowTop 须归 null`);
  }

  // 含影子帧的闭包中途越界故障同样须严格 LIFO 弹帧
  const clSrc = `
struct Node { v: i64 }
fn main() -> i64 {
  val g: gc Node = new gc Node { v: 1 }
  val f: fn() -> i64 = fn[copy g]() -> i64 {
    val g2: gc Node = new gc Node { v: g.v + 1 }
    val a: [1]i64 = [g2.v]
    return a[5]
  }
  return f()
}
`;
  const chk2 = checkerVerdict({ id: "rework_c_closure.jn", corpus: "spec_corpus", files: [{ name: "rework_c_closure.jn", text: clSrc }], knownGap: false });
  assert.equal(chk2.verdict, "accepted");
  const ld2 = load(chk2.asts.map((ast) => ({ file: ast.span.file, ast })), 1_000_000, null, { gcAuditMode: "stress" });
  const out2 = run(ld2, "main");
  assert.equal(out2.kind, "fault", `closure fault 应报告 fault，实得 ${out2.kind}: ${out2.detail}`);
  assert.match(out2.detail, /INDEX_OUT_OF_BOUNDS/);
  assert.equal(ld2.rt.getGcDomainForTest().shadowTop, null, "closure 异常退出后 shadowTop 须归 null");
});

test("S2.6-3 返工锁 A2（Q1 选 A 结构性修复）：关联函数、跨模块导入与同名异源的 own 临时均由检查器 inst.callParamModes 驱动，stress 0 审计报告", () => {
  // 1) 关联函数格（固有非泛型 + 泛型关联函数）
  runGcCheckedStress(`
struct Node { v: i64 }
struct Sink { n: i64 }
impl Sink {
  fn make(own x: gc Node) -> i64 {
    val t: gc Node = new gc Node { v: 0 }
    return x.v * 2 + t.v
  }
}
struct GenSink<T> { tag: i64 }
impl<T> GenSink<T> {
  fn take_t(own x: T) -> T {
    val t: gc Node = new gc Node { v: 0 }
    val _z: i64 = t.v
    return own x
  }
}
fn main() -> i64 {
  val g: gc Node = GenSink.take_t(new gc Node { v: 5 })
  return Sink.make(new gc Node { v: 3 }) + g.v
}
`, "main", 11n, "rework_a2_assoc.jn");

  // 2) 同名异源格（r07：关联 own vs 同名自由借用；r08：关联借用 vs 同名自由 own）
  runGcCheckedStress(`
struct Node { v: i64 }
struct Sink { n: i64 }
impl Sink {
  fn make(own x: gc Node) -> i64 {
    val t: gc Node = new gc Node { v: 0 }
    return x.v * 2 + t.v
  }
}
fn make(x: gc Node) -> i64 {
  return x.v
}
fn main() -> i64 {
  return Sink.make(new gc Node { v: 3 }) + make(new gc Node { v: 1 }) * 10
}
`, "main", 16n, "rework_a2_samename_r07.jn");

  runGcCheckedStress(`
struct Node { v: i64 }
struct Sink { n: i64 }
impl Sink {
  fn make(x: gc Node) -> i64 {
    val t: gc Node = new gc Node { v: 0 }
    return x.v * 2 + t.v
  }
}
fn make(own x: gc Node) -> i64 {
  val t: gc Node = new gc Node { v: 0 }
  return x.v + t.v
}
fn main() -> i64 {
  val r: i64 = Sink.make(new gc Node { v: 3 })
  val t: gc Node = new gc Node { v: 0 }
  return r + make(new gc Node { v: 1 }) * 10 + t.v
}
`, "main", 16n, "rework_a2_samename_r08.jn");

  // 3) 跨模块格（模块限定自由函数 gl.eat、成员导入关联函数 Mk.build 与本地同名借用函数 eat）
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-rework-a2-pkg-"));
  try {
    writeFileSync(
      join(tmpDir, "Tapestry.toml"),
      `[package]\nname = "pk_rework_a2"\n\n[modules]\ngl = { path = "gl.jn", vis = "pkg" }\nmain = { path = "main.jn", vis = "pkg" }\n`,
    );
    writeFileSync(
      join(tmpDir, "gl.jni"),
      "```jenny_decl\nmodule gl\npub struct Node { pub v: i64 }\npub fn eat(own x: gc Node) -> i64\npub struct Mk { pub k: i64 }\nimpl Mk {\n  pub fn build(own x: gc Node) -> i64\n}\n```\n",
    );
    writeFileSync(
      join(tmpDir, "gl.jn"),
      `module gl
pub fn eat(own x: gc Node) -> i64 {
  val t: gc Node = new gc Node { v: 0 }
  return x.v + t.v
}
impl Mk {
  pub fn build(own x: gc Node) -> i64 {
    val t: gc Node = new gc Node { v: 0 }
    return x.v * 2 + t.v
  }
}
`,
    );
    writeFileSync(
      join(tmpDir, "main.jn"),
      `module main
import gl
import gl.{Mk}
fn eat(x: gc gl.Node) -> i64 {
  return 1000
}
fn qual() -> i64 {
  return gl.eat(new gc gl.Node { v: 1 })
}
fn assoc() -> i64 {
  return Mk.build(new gc gl.Node { v: 2 })
}
fn loc() -> i64 {
  return eat(new gc gl.Node { v: 2 })
}
fn all() -> i64 {
  return qual() + assoc() * 10 + loc()
}
`,
    );
    const mainPath = join(tmpDir, "main.jn");
    for (const fnName of ["qual", "assoc", "loc", "all"]) {
      for (const mode of ["normal", "stress"] as const) {
        const res = runJennyInProcess(["run", mainPath, "--fn", fnName, `--gc-audit=${mode}`], { cwd: compilerDir });
        assert.equal(
          res.status,
          0,
          `跨模块 ${fnName} (${mode}) 应退出 0，stdout=${res.stdout} stderr=${res.stderr}`,
        );
        assert.match(res.stdout, new RegExp(`✓ ${fnName}：pass`), `跨模块 ${fnName} (${mode}) 须 pass`);
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// S2.7-1：jrt 后备追踪 gcCollectCycles 与两遍清扫端到端测试（默认档 + stress 档）
// ============================================================================

test("S2.7-1 端到端：运行中途失根的 gc 自环、双对象互指环与跨 heap 盒环在退出前被回收（默认档与 stress 档，不触发 T17）", () => {
  // 1) gc 自环 + 非 gc 字段用户钩子 + 环外弱引用
  const selfCycleSrc = `
struct HookLeaf { id: i64 }
impl HookLeaf {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct SelfNode { tag: HookLeaf, next: gc? SelfNode }
struct Tick { n: i64 }
fn mk_self() -> gc(weak) SelfNode {
  val a: gc SelfNode = new gc SelfNode { tag: HookLeaf { id: 11 }, next: null }
  a.next = a
  return a.weak()
}
fn main() -> i64 {
  val w: gc(weak) SelfNode = mk_self()
  val before: bool = w.is_alive()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  val after: bool = w.is_alive()
  val up: gc? SelfNode = w.upgrade()
  if before && !after && up == null {
    return 101
  }
  return 0
}
`;
  for (const mode of ["normal", "stress"] as const) {
    const ld = runGcCheckedStress(selfCycleSrc, "main", 101n, `s271_self_cycle_${mode}.jn`, { gcAuditMode: mode });
    const hookDrops = ld.rt.events.filter((e) => e.what === "inst" && e.type === "HookLeaf");
    assert.equal(hookDrops.length, 1, `自环非 gc 字段 HookLeaf 钩子须精确运行 1 次（${mode}），实得 ${hookDrops.length}`);
    const gcDrops = ld.rt.events.filter((e) => e.what === "gc" && e.type === "SelfNode");
    assert.equal(gcDrops.length, 1, `自环 SelfNode 须精确提交析构 1 次（${mode}），实得 ${gcDrops.length}`);
  }

  // 2) 双对象强环 + 环指向存活对象（另有根） + 非 gc 字段用户钩子 + 环外弱引用
  const twoCycleLiveSrc = `
struct DropMark { tag: i64 }
impl DropMark {
  fn drop(own self) -> void {
    val _x: i64 = self.tag
  }
}
struct PairNode {
  mark: DropMark,
  peer: gc? PairNode,
  live_ref: gc? PairNode,
}
struct Tick { n: i64 }
fn mk_pair(survivor: gc PairNode) -> gc(weak) PairNode {
  val a: gc PairNode = new gc PairNode { mark: DropMark { tag: 1 }, peer: null, live_ref: survivor }
  val b: gc PairNode = new gc PairNode { mark: DropMark { tag: 2 }, peer: a, live_ref: survivor }
  a.peer = b
  return a.weak()
}
fn main() -> i64 {
  val survivor: gc PairNode = new gc PairNode { mark: DropMark { tag: 77 }, peer: null, live_ref: null }
  val w: gc(weak) PairNode = mk_pair(survivor)
  val alive_before: bool = w.is_alive()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  val alive_after: bool = w.is_alive()
  val up: gc? PairNode = w.upgrade()
  if alive_before && !alive_after && up == null {
    return survivor.mark.tag
  }
  return 0
}
`;
  for (const mode of ["normal", "stress"] as const) {
    const ld = runGcCheckedStress(twoCycleLiveSrc, "main", 77n, `s271_two_cycle_live_${mode}.jn`, { gcAuditMode: mode });
    const markDrops = ld.rt.events.filter((e) => e.what === "inst" && e.type === "DropMark");
    assert.equal(markDrops.length, 3, `2 环节点 + 1 存活节点共 3 个 DropMark 钩子须精确运行 3 次（${mode}），实得 ${markDrops.length}`);
    const pairDrops = ld.rt.events.filter((e) => e.what === "gc" && e.type === "PairNode");
    assert.equal(pairDrops.length, 3, `PairNode 须精确析构 3 次（2 次 sweep + 1 次 rc_zero，${mode}），实得 ${pairDrops.length}`);
  }

  // 3) 跨 heap 盒强环（gc A -> heap Mid -> gc A）+ 非 gc 字段钩子
  const crossHeapSrc = `
struct BoxHook { v: i64 }
impl BoxHook {
  fn drop(own self) -> void {
    val _x: i64 = self.v
  }
}
struct Mid { back: gc? CrossA, h: BoxHook }
struct CrossA { mid: heap? Mid, h: BoxHook }
struct Tick { n: i64 }
fn mk_cross() -> gc(weak) CrossA {
  val a: gc CrossA = new gc CrossA { mid: null, h: BoxHook { v: 1 } }
  val m: heap Mid = new heap Mid { back: a, h: BoxHook { v: 2 } }
  a.mid = own m
  return a.weak()
}
fn main() -> i64 {
  val w: gc(weak) CrossA = mk_cross()
  val alive_before: bool = w.is_alive()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  if alive_before && !w.is_alive() && w.upgrade() == null {
    return 202
  }
  return 0
}
`;
  for (const mode of ["normal", "stress"] as const) {
    const ld = runGcCheckedStress(crossHeapSrc, "main", 202n, `s271_cross_heap_cycle_${mode}.jn`, { gcAuditMode: mode });
    const hookDrops = ld.rt.events.filter((e) => e.what === "inst" && e.type === "BoxHook");
    assert.equal(hookDrops.length, 2, `跨 heap 盒环内 2 个 BoxHook 钩子须精确运行 2 次（${mode}），实得 ${hookDrops.length}`);
    const boxDrops = ld.rt.events.filter((e) => e.what === "box" && e.type === "Mid");
    assert.equal(boxDrops.length, 1, `原生 heap Mid 盒须在原生 teardown 精确释放 1 次（${mode}），实得 ${boxDrops.length}`);
  }
});

test("S2.7-1 端到端：运行中途收集钩子首次故障完成本轮后抛出、二次故障立即升格 FAULT_DURING_TEARDOWN", () => {
  // 1) 首次可恢复故障：双对象环中 1 个节点钩子触发除零，另一个节点钩子仍须执行，最后从分配点抛出 DIVIDE_BY_ZERO
  const oneFaultSrc = `
struct MayBoom { boom: bool }
impl MayBoom {
  fn drop(own self) -> void {
    if self.boom {
      val z: i64 = 0
      val _r: i64 = 1 / z
    }
  }
}
struct NodeF { h: MayBoom, next: gc? NodeF }
struct Tick { n: i64 }
fn mk_one_fault() -> void {
  val a: gc NodeF = new gc NodeF { h: MayBoom { boom: true }, next: null }
  val b: gc NodeF = new gc NodeF { h: MayBoom { boom: false }, next: a }
  a.next = b
}
fn main() -> i64 {
  mk_one_fault()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  return i
}
`;
  for (const mode of ["normal", "stress"] as const) {
    const ld = compileChecked(oneFaultSrc, `s271_one_fault_${mode}.jn`, { gcAuditMode: mode });
    const out = run(ld, "main");
    assert.equal(out.kind, "fault", `首次钩子故障须归 fault（${mode}），实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "DIVIDE_BY_ZERO", `首次钩子故障须保留原故障名 DIVIDE_BY_ZERO（${mode}），实得 ${out.fault}`);
    const nodeDrops = ld.rt.events.filter((e) => e.what === "gc" && e.type === "NodeF");
    assert.equal(nodeDrops.length, 2, `首次故障续做须完成白集合全部 2 个对象提交（${mode}），实得 ${nodeDrops.length}`);
  }

  // 2) 二次可恢复故障：双对象环中两个节点钩子都触发除零 → 立即升格 FAULT_DURING_TEARDOWN 且第 2 个对象未提交
  const twoFaultSrc = `
struct AlwaysBoom { id: i64 }
impl AlwaysBoom {
  fn drop(own self) -> void {
    val z: i64 = 0
    val _r: i64 = self.id / z
  }
}
struct NodeF2 { h: AlwaysBoom, next: gc? NodeF2 }
struct Tick { n: i64 }
fn mk_two_fault() -> void {
  val a: gc NodeF2 = new gc NodeF2 { h: AlwaysBoom { id: 1 }, next: null }
  val b: gc NodeF2 = new gc NodeF2 { h: AlwaysBoom { id: 2 }, next: a }
  a.next = b
}
fn main() -> i64 {
  mk_two_fault()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  return i
}
`;
  for (const mode of ["normal", "stress"] as const) {
    const ld = compileChecked(twoFaultSrc, `s271_two_fault_${mode}.jn`, { gcAuditMode: mode });
    const out = run(ld, "main");
    assert.equal(out.kind, "fault", `二次钩子故障须归 fault（${mode}），实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "FAULT_DURING_TEARDOWN", `二次钩子故障须立即升格 FAULT_DURING_TEARDOWN（${mode}），实得 ${out.fault}`);
    const nodeDrops = ld.rt.events.filter((e) => e.what === "gc" && e.type === "NodeF2");
    assert.equal(nodeDrops.length, 1, `K7-D4：二次故障立即中止，仅第 1 个对象已提交，第 2 个对象保持未提交（${mode}），实得 ${nodeDrops.length}`);
  }
});

test("S2.7-1 CLI 与策略：Tapestry.toml [build] gc_policy = rc_only 下 --golden-events 流头一致且运行中途不触发收集（补充 2）", () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-s271-rconly-"));
  try {
    writeFileSync(
      join(tmpDir, "Tapestry.toml"),
      `[package]\nname = "pk_s271_rconly"\n\n[build]\ngc_policy = "rc_only"\nwarn_gc_self_cycles = false\n\n[modules]\nmain = { path = "main.jn", vis = "pub" }\n`,
    );
    writeFileSync(
      join(tmpDir, "main.jn"),
      `module main
struct Ring { next: gc? Ring }
struct Tick { n: i64 }
fn mk_ring() -> gc(weak) Ring {
  val a: gc Ring = new gc Ring { next: null }
  a.next = a
  return a.weak()
}
fn probe_no_collect() -> i64 {
  val w: gc(weak) Ring = mk_ring()
  var i: i64 = 0
  while i < 64 {
    val _t: gc Tick = new gc Tick { n: i }
    i = i + 1
  }
  // rc_only 下运行中途不得触发后备追踪，弱引用应仍存活
  assert(w.is_alive())
  return 1
}
fn acyclic_ok() -> i64 {
  val t: gc Tick = new gc Tick { n: 7 }
  return t.n
}
`,
    );
    const mainPath = join(tmpDir, "main.jn");
    // 1) --golden-events 流头 gc_policy 须取自 resolveEffectiveGcPolicy（即 Tapestry.toml 的 "rc_only"）
    const rGold = runJennyInProcess(["run", mainPath, "--fn", "acyclic_ok", "--golden-events"], { cwd: compilerDir });
    assert.equal(rGold.status, 0, `rc_only 无环程序应退出 0，stderr=${rGold.stderr}`);
    const headerLine = rGold.stdout.trim().split("\n")[0];
    assert.ok(headerLine !== undefined, "应输出流头");
    const hdr = JSON.parse(headerLine) as { gc_policy?: string };
    assert.equal(hdr.gc_policy, "rc_only", `黄金事件流流头 gc_policy 须为 "rc_only"，实得 ${String(hdr.gc_policy)}`);

    // 2) rc_only 下带自环与 64 次分配的程序运行中途不收集：assert(w.is_alive()) 通过，域结束第 5 步报轻微级 GC_CYCLE_LEAK_DETECTED 并清理
    const rCyc = runJennyInProcess(["run", mainPath, "--fn", "probe_no_collect", "--json"], { cwd: compilerDir });
    assert.equal(rCyc.status, 0, `rc_only 默认遇强环应记录轻微事件后清理并退出 0，stdout=${rCyc.stdout} stderr=${rCyc.stderr}`);
    const parsed = JSON.parse(rCyc.stdout) as { outcomes: TestOutcome[] };
    assert.equal(parsed.outcomes[0]?.kind, "pass");
    assert.ok((parsed.outcomes[0]?.minor ?? 0) >= 1, "rc_only 域结束第 5 步须至少记录 1 条 GC_CYCLE_LEAK_DETECTED");

    // 3) 加 --strict-gc-cycles 后同一程序清理完成并判 fail（退出码 1）
    const rCycStrict = runJennyInProcess(["run", mainPath, "--fn", "probe_no_collect", "--strict-gc-cycles", "--json"], { cwd: compilerDir });
    assert.equal(rCycStrict.status, 1, "rc_only + --strict-gc-cycles 遇残余强环须退出 1");
    const parsedStrict = JSON.parse(rCycStrict.stdout) as { outcomes: TestOutcome[] };
    assert.equal(parsedStrict.outcomes[0]?.kind, "fail");
    assert.ok((parsedStrict.outcomes[0]?.detail ?? "").startsWith("GC_CYCLE_LEAK_DETECTED"));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("S2.7-1 黄金事件流 v1 合同夹具 04：覆盖 gc_sweep(begin/detach/end) 与 gc_dead(cause:sweep)，既有 01～03 逐字不变", () => {
  const relJn = "tests/golden_events/gc/04_fallback_sweep_cycle.jn";
  const absJn = join(compilerDir, relJn);
  const absNdjson = join(compilerDir, "tests/golden_events/gc/04_fallback_sweep_cycle.ndjson");
  const src = readFileSync(absJn, "utf8");
  const chk = frontendRun(absJn, true, false);
  assert.equal(chk.errors, 0, "04_fallback_sweep_cycle.jn: check 必须零诊断");
  const { inputs, parseErrors } = parseSource(src, relJn);
  assert.deepEqual(parseErrors, [], "04_fallback_sweep_cycle.jn: parse 必须无错");
  const ld = load(inputs, undefined, null, { gcAuditMode: "stress", goldenStream: true });
  assert.deepEqual(ld.unsupported, []);
  for (const t of ld.tests) {
    const o = runOne(ld, t.name, t.fn);
    assert.equal(o.kind, "pass", `04_fallback_sweep_cycle/${t.name} 应通过，实得 ${o.kind}: ${o.detail}`);
  }
  const header: GoldenStreamHeader = {
    schema_version: 1,
    kind: "stream_header",
    backend: "jrt",
    unit: "04_fallback_sweep_cycle.jn",
    gc_policy: "cyclic",
  };
  const actual = ld.rt.serializeGoldenStream(header);
  const expected = readFileSync(absNdjson, "utf8");
  assert.equal(actual, expected, "04_fallback_sweep_cycle.ndjson 须与重跑结果逐字一致");
  const lines = actual.trim().split("\n");
  validateGoldenHeader(JSON.parse(lines[0]!));
  const sweepPhases = new Set<string>();
  let sweepDeadCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const ev = validateGoldenEvent(JSON.parse(lines[i]!));
    if (ev.kind === "gc_sweep") sweepPhases.add(ev.phase);
    if (ev.kind === "gc_dead" && ev.cause === "sweep") sweepDeadCount += 1;
  }
  assert.deepEqual([...sweepPhases].sort(), ["begin", "detach", "end"], "必须覆盖 gc_sweep 全部 3 个 phase");
  assert.equal(sweepDeadCount, 2, "双节点强环须记录 2 条 cause=sweep 的 gc_dead 事件");
});

test("S2.7-2 退役 T17 端到端对照：不拆强环在 cyclic 域结束回收且析构钩子精确运行，在 rc_only 报 GC_CYCLE_LEAK_DETECTED 并清理，--strict-gc-cycles 判 fail（默认与 stress 两档）", () => {
  const src = `
struct Hook { id: i64 }
impl Hook {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Node {
  id: i64,
  h: Hook,
  next: gc? Node,
}
fn unbroken_cycle() -> i64 {
  val a: gc Node = new gc Node { id: 1, h: Hook { id: 10 }, next: null }
  val b: gc Node = new gc Node { id: 2, h: Hook { id: 20 }, next: a }
  a.next = b
  return 1
}
`;
  for (const auditMode of ["normal", "stress"] as const) {
    // 1) cyclic：不拆环直接返回，域结束第 2.2/5 步自动回收，两个 Hook 析构钩子各运行一次，pass 且零泄漏
    const ldCyc = compileChecked(src, `s272_unbroken_cyclic_${auditMode}.jn`, {
      gcPolicy: "cyclic",
      gcAuditMode: auditMode,
      gcCollectThreshold: 1024,
    });
    const hookBefore = ldCyc.rt.getUserDropHookCallsForTest();
    const oCyc = run(ldCyc, "unbroken_cycle");
    assert.equal(oCyc.kind, "pass", `cyclic(${auditMode}) 不拆强环须在域结束回收通过，实得 ${oCyc.kind}: ${oCyc.detail}`);
    assert.equal(oCyc.minor, undefined, `cyclic(${auditMode}) 不得发 GC_CYCLE_LEAK_DETECTED`);
    assert.equal(ldCyc.rt.getUserDropHookCallsForTest() - hookBefore, 2, `cyclic(${auditMode}) 2 个节点的 Hook.drop 须各运行 1 次`);
    assert.equal(ldCyc.rt.gcSnapshot().aliveIds.length, 0, `cyclic(${auditMode}) 域结束后存活 gc 对象应为 0`);

    // 2) rc_only Debug 默认：报轻微级 GC_CYCLE_LEAK_DETECTED 后拆边清理，pass 且 minor >= 1
    const ldRc = compileChecked(src, `s272_unbroken_rconly_${auditMode}.jn`, {
      gcPolicy: "rc_only",
      gcAuditMode: auditMode,
    });
    const rcHookBefore = ldRc.rt.getUserDropHookCallsForTest();
    const oRc = run(ldRc, "unbroken_cycle");
    assert.equal(oRc.kind, "pass", `rc_only(${auditMode}) 默认须记录轻微事件后清理通过，实得 ${oRc.kind}: ${oRc.detail}`);
    assert.ok((oRc.minor ?? 0) >= 1, `rc_only(${auditMode}) 须至少报 1 条 GC_CYCLE_LEAK_DETECTED`);
    const cycEvs = ldRc.rt.minorEvents.filter((e) => e.kind === "GC_CYCLE_LEAK_DETECTED");
    assert.ok(cycEvs.length >= 1, "minorEvents 须记录 GC_CYCLE_LEAK_DETECTED");
    assert.ok((cycEvs[0]?.cycleSites?.length ?? 0) >= 2, "GC_CYCLE_LEAK_DETECTED 须携带逻辑源码点位");
    assert.equal(ldRc.rt.getUserDropHookCallsForTest() - rcHookBefore, 2, `rc_only(${auditMode}) 清理阶段 2 个 Hook.drop 须各运行 1 次`);
    assert.equal(ldRc.rt.gcSnapshot().aliveIds.length, 0, `rc_only(${auditMode}) 清理后存活 gc 对象应为 0`);
  }

  // 3) CLI --strict-gc-cycles：rc_only 下先清理再判 fail，退出码 1，detail 以 GC_CYCLE_LEAK_DETECTED 开头
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-s272-strict-"));
  try {
    writeFileSync(
      join(tmpDir, "Tapestry.toml"),
      `[package]\nname = "s272_strict"\nversion = "0.1.0"\n\n[build]\ngc_policy = "rc_only"\n`,
    );
    writeFileSync(
      join(tmpDir, "main.jn"),
      `module main
struct Ring { next: gc? Ring }
fn leak_ring() -> i64 {
  val a: gc Ring = new gc Ring { next: null }
  val b: gc Ring = new gc Ring { next: a }
  a.next = b
  return 1
}
`,
    );
    const mainPath = join(tmpDir, "main.jn");
    const rDefault = runJennyInProcess(["run", mainPath, "--fn", "leak_ring", "--json"], { cwd: compilerDir });
    assert.equal(rDefault.status, 0, `rc_only 默认应退出 0，stderr=${rDefault.stderr} stdout=${rDefault.stdout}`);
    const jDefault = JSON.parse(rDefault.stdout) as { outcomes: TestOutcome[] };
    assert.equal(jDefault.outcomes[0]?.kind, "pass");
    assert.ok((jDefault.outcomes[0]?.minor ?? 0) >= 1, "默认 rc_only 须记录 minor >= 1");

    const rStrict = runJennyInProcess(["run", mainPath, "--fn", "leak_ring", "--strict-gc-cycles", "--json"], { cwd: compilerDir });
    assert.equal(rStrict.status, 1, `--strict-gc-cycles 遇残余强环须退出 1，stdout=${rStrict.stdout} stderr=${rStrict.stderr}`);
    const jStrict = JSON.parse(rStrict.stdout) as { outcomes: TestOutcome[] };
    assert.equal(jStrict.outcomes[0]?.kind, "fail");
    assert.ok(
      (jStrict.outcomes[0]?.detail ?? "").startsWith("GC_CYCLE_LEAK_DETECTED"),
      `--strict-gc-cycles detail 须以 GC_CYCLE_LEAK_DETECTED 开头，实得 ${jStrict.outcomes[0]?.detail}`,
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("S2.7-2 端到端跨界强环 gc <-> handle(own) 回收、? 错误返回域结束与 D333 异常退栈二次故障升格（Q1 选 A）", () => {
  // 1) gc <-> handle(own) 跨界强环（next/05 §2.2.1 + next/03 §12 第 2.1/2.2/5 步）：每 test 独立句柄表第 2.1 步拆解回收
  const crossSrc = `
struct Hook { id: i64 }
impl Hook {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct HBox {
  h: Hook,
  g: gc? GNode,
}
struct GNode {
  h: Hook,
  owner: handle(own)? HBox,
}
fn cross_cycle() -> i64 {
  val g: gc GNode = new gc GNode { h: Hook { id: 1 }, owner: null }
  val hb: handle(own) HBox = new handle HBox { h: Hook { id: 2 }, g: g }
  g.owner = own hb
  return 1
}
`;
  for (const auditMode of ["normal", "stress"] as const) {
    const ld = compileChecked(crossSrc, `s272_cross_cycle_${auditMode}.jn`, {
      gcPolicy: "cyclic",
      gcAuditMode: auditMode,
      gcCollectThreshold: 1024,
    });
    const before = ld.rt.getUserDropHookCallsForTest();
    const o = run(ld, "cross_cycle");
    assert.equal(o.kind, "pass", `gc<->handle(own) 跨界强环(${auditMode}) 须在第 2.1/2.2/5 步干净回收，实得 ${o.kind}: ${o.detail}`);
    assert.equal(ld.rt.getUserDropHookCallsForTest() - before, 2, `跨界强环(${auditMode}) 2 个 Hook.drop 须各运行 1 次`);
    assert.equal(ld.rt.gcSnapshot().aliveIds.length, 0);
  }

  // 2) ? 错误返回走完整正常域结束（next/03 §12 W2-1 ①）：错误传出时句柄与强环均完成析构
  const errSrc = `
error E { Boom }
struct Hook { id: i64 }
impl Hook {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Ring { h: Hook, next: gc? Ring }
fn fail_inner() -> i64 ! E {
  raise E.Boom
}
fn err_exit_with_cycle() -> i64 ! E {
  val a: gc Ring = new gc Ring { h: Hook { id: 1 }, next: null }
  a.next = a
  val _r: i64 = fail_inner()?
  return 0
}
`;
  const ldErr = compileChecked(errSrc, "s272_err_exit_cycle.jn", {
    gcPolicy: "cyclic",
    gcAuditMode: "stress",
    gcCollectThreshold: 1024,
  });
  const errHooksBefore = ldErr.rt.getUserDropHookCallsForTest();
  const oErr = run(ldErr, "err_exit_with_cycle");
  assert.equal(oErr.kind, "fail", `? 错误返回须仍判 fail，实得 ${oErr.kind}: ${oErr.detail}`);
  assert.equal(ldErr.rt.getUserDropHookCallsForTest() - errHooksBefore, 1, "? 错误返回须走完整正常域结束，运行环内 Hook.drop");
  assert.equal(ldErr.rt.gcSnapshot().aliveIds.length, 0, "? 错误返回域结束后存活 gc 对象须为 0");

  // 3) D333 闭环：可恢复 Fault 触发第 1 步栈展开期间，局部析构钩子再次抛可恢复 Fault → 立即升格致命 FAULT_DURING_TEARDOWN
  const d333Src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _crash: i64 = 1 / self.zero
  }
}
fn trigger_double_fault() -> i64 {
  val _b: Bomb = Bomb { zero: 0 }
  val z: i64 = 0
  return 1 / z
}
`;
  const ldD333 = compileChecked(d333Src, "s272_d333_double_fault.jn", { gcAuditMode: "stress" });
  assertFault(ldD333, "trigger_double_fault", "FAULT_DURING_TEARDOWN");
});

test("S2.7-2 端到端 A13-R M5（R2/R3/R5/R6/R10）、核对补充 #2 第 2.1 步钩子 new gc（stress 0 审计）与 FC-S272-2 CLI 拒 Release 模拟开关", () => {
  // 1) A13-R2：第 2.1 步句柄表析构钩子首次故障后，剩余字段与表项续做完成、表终态 Drained，向调用方重抛首因
  const r2Src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
struct OkHook { id: i64 }
impl OkHook {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct HItem { a: OkHook, b: Bomb, g: gc? Ring }
struct Ring { next: gc? Ring, owner: handle(own)? HItem }
fn a13_r2_handle_fault() -> i64 {
  val g: gc Ring = new gc Ring { next: null, owner: null }
  val h: handle(own) HItem = new handle HItem { a: OkHook { id: 1 }, b: Bomb { zero: 0 }, g: g }
  g.owner = own h
  return 1
}
`;
  const ldR2 = compileChecked(r2Src, "s272_a13_r2.jn", { gcPolicy: "cyclic", gcAuditMode: "stress", gcCollectThreshold: 1024 });
  const r2Before = ldR2.rt.getUserDropHookCallsForTest();
  assertFault(ldR2, "a13_r2_handle_fault", "DIVIDE_BY_ZERO");
  assert.equal(ldR2.rt.getUserDropHookCallsForTest() - r2Before, 2, "A13-R2：b 抛首次故障后，剩余字段 a 的钩子须续做完成（不跳过）");
  assert.equal(ldR2.rt.gcSnapshot().aliveIds.length, 0, "A13-R2：第 2.1 步完成后环须在第 2.2/5 步回收完毕");

  // 2) A13-R3 / A13-R5 / A13-R10：强环内对象 1 钩子首次故障，对象 2 钩子续做完成，全部 W 置 DEAD、MARKED==0、inFinalizer==false
  const r3r5Src = `
struct MaybeBomb { fail: i64 }
impl MaybeBomb {
  fn drop(own self) -> void {
    if self.fail == 1 {
      val z: i64 = 0
      val _c: i64 = 1 / z
    }
  }
}
struct Cyc { h: MaybeBomb, next: gc? Cyc }
fn a13_r3_r5_cycle_fault() -> i64 {
  val a: gc Cyc = new gc Cyc { h: MaybeBomb { fail: 1 }, next: null }
  val b: gc Cyc = new gc Cyc { h: MaybeBomb { fail: 0 }, next: a }
  a.next = b
  return 1
}
`;
  for (const policy of ["cyclic", "rc_only"] as const) {
    const ld = compileChecked(r3r5Src, `s272_a13_r3r5_${policy}.jn`, {
      gcPolicy: policy,
      gcAuditMode: "stress",
      gcCollectThreshold: 1024,
    });
    const before = ld.rt.getUserDropHookCallsForTest();
    assertFault(ld, "a13_r3_r5_cycle_fault", "DIVIDE_BY_ZERO");
    assert.equal(ld.rt.getUserDropHookCallsForTest() - before, 2, `A13-R3/R5(${policy})：首次故障后第二个白对象钩子须续做完成`);
    const snap = ld.rt.gcSnapshot();
    assert.equal(snap.aliveIds.length, 0, `A13-R10(${policy})：全部白对象须置 DEAD`);
    assert.equal(snap.deadIds.length, 2);
    assert.equal(ld.rt.getGcDomainForTest().inFinalizer, false, `A13-R10(${policy})：inFinalizer 须恢复 false`);
    if (policy === "rc_only") {
      assert.ok(ld.rt.minorEvents.some((e) => e.kind === "GC_CYCLE_LEAK_DETECTED"), "rc_only 第 5 步须先发 GC_CYCLE_LEAK_DETECTED");
    }
  }

  // 3) A13-R6：强环内两个对象的析构钩子均抛可恢复故障 → 立即升格致命 FAULT_DURING_TEARDOWN
  const r6Src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
struct Cyc { h: Bomb, next: gc? Cyc }
fn a13_r6_double_fault() -> i64 {
  val a: gc Cyc = new gc Cyc { h: Bomb { zero: 0 }, next: null }
  val b: gc Cyc = new gc Cyc { h: Bomb { zero: 0 }, next: a }
  a.next = b
  return 1
}
`;
  const ldR6 = compileChecked(r6Src, "s272_a13_r6.jn", { gcPolicy: "cyclic", gcAuditMode: "stress", gcCollectThreshold: 1024 });
  assertFault(ldR6, "a13_r6_double_fault", "FAULT_DURING_TEARDOWN");

  // 4) 核对补充 #2 端到端 .jn 探针：第 2.1 步句柄析构钩子内 new gc，在 stress + threshold=1 下 0 审计报告、0 UAF 且全部回收
  const hookAllocSrc = `
struct Ring { next: gc? Ring }
struct Spawner { id: i64 }
impl Spawner {
  fn drop(own self) -> void {
    val a: gc Ring = new gc Ring { next: null }
    val b: gc Ring = new gc Ring { next: a }
    a.next = b
  }
}
struct HWrap { s: Spawner, back: gc? GHost }
struct GHost { h: handle(own)? HWrap }
fn hook_new_gc_in_s2_1() -> i64 {
  val g: gc GHost = new gc GHost { h: null }
  val hw: handle(own) HWrap = new handle HWrap { s: Spawner { id: 1 }, back: g }
  g.h = own hw
  return 1
}
`;
  const ldHookAlloc = compileChecked(hookAllocSrc, "s272_hook_new_gc.jn", {
    gcPolicy: "cyclic",
    gcAuditMode: "stress",
    gcCollectThreshold: 1,
    gcCollectGrowthFactor: 1,
  });
  const oHookAlloc = run(ldHookAlloc, "hook_new_gc_in_s2_1");
  assert.equal(oHookAlloc.kind, "pass", `核对补充 #2 端到端第 2.1 步钩子 new gc 须 pass 且 0 审计缺陷，实得 ${oHookAlloc.kind}: ${oHookAlloc.detail}`);
  assert.equal(ldHookAlloc.rt.gcSnapshot().aliveIds.length, 0, "钩子内新建强环与原跨界环均须回收完毕");

  // 5) FC-S272-2：CLI 拒绝未公开的 Release 模拟开关（绝不进 CLI）
  const rReject = spawnSync(
    process.execPath,
    ["src/jenny.ts", "run", "tests/golden_events/gc/01_lifecycle_shadow_weak.jn", "--rc-only-release-sim"],
    { cwd: compilerDir, encoding: "utf8" },
  );
  assert.equal(rReject.status, 1, "FC-S272-2：CLI 必须拒绝 --rc-only-release-sim（Release 模拟绝不进 CLI）");
  assert.match(rReject.stderr, /未知选项/);
});

test("S2.7-2 嵌套析构钩子单次可恢复故障锁（D333 根本修复）：H01 nested_hook_fault / H08 outer_only / H09 handle_nested 及真二次嵌套故障", () => {
  // 1) H01 nested_hook_fault：Outer.drop 内部局部 b 抛一次 DIVIDE_BY_ZERO，p 与外层局部 q 均须续做完成（hooks == 4）且报原故障 DIVIDE_BY_ZERO
  const h01Src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
struct Plain { id: i64 }
impl Plain {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Outer { id: i64 }
impl Outer {
  fn drop(own self) -> void {
    val p: Plain = Plain { id: 1 }
    val b: Bomb = Bomb { zero: 0 }
  }
}
fn nested_hook_fault() -> i64 {
  val q: Plain = Plain { id: 3 }
  val o: Outer = Outer { id: 2 }
  return 1
}
`;
  const ldH01 = compileChecked(h01Src, "s272_r1_h01_nested_hook_fault.jn", { gcAuditMode: "stress" });
  const h01Before = ldH01.rt.getUserDropHookCallsForTest();
  assertFault(ldH01, "nested_hook_fault", "DIVIDE_BY_ZERO");
  assert.equal(
    ldH01.rt.getUserDropHookCallsForTest() - h01Before,
    4,
    "H01 nested_hook_fault：Outer.drop -> Bomb.drop(除零) -> Plain p -> 外层局部 Plain q 全部 4 个钩子须运行",
  );

  // 2) H08 outer_only + H09 handle_nested：单局部与句柄载荷中嵌套 Outer.drop 单次除零均须报 DIVIDE_BY_ZERO（非 FAULT_DURING_TEARDOWN）
  const h03Src = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
struct Plain { id: i64 }
impl Plain {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Outer { id: i64 }
impl Outer {
  fn drop(own self) -> void {
    val p: Plain = Plain { id: 1 }
    val b: Bomb = Bomb { zero: 0 }
  }
}
fn outer_only() -> i64 {
  val o: Outer = Outer { id: 2 }
  return 1
}
struct HHold { o: Outer, q: Plain }
fn handle_nested() -> i64 {
  val h: handle(own) HHold = new handle HHold { o: Outer { id: 2 }, q: Plain { id: 7 } }
  return 1
}
`;
  const ldH08 = compileChecked(h03Src, "s272_r1_h08_outer_only.jn", { gcAuditMode: "stress" });
  const h08Before = ldH08.rt.getUserDropHookCallsForTest();
  assertFault(ldH08, "outer_only", "DIVIDE_BY_ZERO");
  assert.equal(ldH08.rt.getUserDropHookCallsForTest() - h08Before, 3, "H08 outer_only：Outer -> Bomb -> Plain 共 3 个钩子须运行");

  const ldH09 = compileChecked(h03Src, "s272_r1_h09_handle_nested.jn", { gcAuditMode: "stress" });
  const h09Before = ldH09.rt.getUserDropHookCallsForTest();
  assertFault(ldH09, "handle_nested", "DIVIDE_BY_ZERO");
  assert.equal(ldH09.rt.getUserDropHookCallsForTest() - h09Before, 4, "H09 handle_nested：q -> Outer -> Bomb -> p 共 4 个钩子须运行");

  // 3) 真二次故障对照：外层局部 q 为第二个嵌套抛故障宿主时，第二个新故障必须立即升格 FAULT_DURING_TEARDOWN 且不再运行其后续局部
  const trueDoubleNestedSrc = `
struct Bomb { zero: i64 }
impl Bomb {
  fn drop(own self) -> void {
    val _c: i64 = 1 / self.zero
  }
}
struct Plain { id: i64 }
impl Plain {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
struct Outer { id: i64 }
impl Outer {
  fn drop(own self) -> void {
    val p: Plain = Plain { id: 1 }
    val b: Bomb = Bomb { zero: 0 }
  }
}
fn nested_double_fault() -> i64 {
  val q: Outer = Outer { id: 3 }
  val o: Outer = Outer { id: 2 }
  return 1
}
`;
  const ldDbl = compileChecked(trueDoubleNestedSrc, "s272_r1_nested_double_fault.jn", { gcAuditMode: "stress" });
  const dblBefore = ldDbl.rt.getUserDropHookCallsForTest();
  assertFault(ldDbl, "nested_double_fault", "FAULT_DURING_TEARDOWN");
  assert.equal(
    ldDbl.rt.getUserDropHookCallsForTest() - dblBefore,
    5,
    "真二次嵌套故障：o(Outer/Bomb/p=3) + q(Outer/Bomb=2) 在第二次故障处立即中止，不得再运行 q 内的 p",
  );
});

test("D332 端到端：gcRelease 归零级联（内联 rc=1 经 destroyQueue）首次故障续排 vs 二次故障立即升格中止（含带钩子 gc 枚举载荷，双审计档）", () => {
  const src = `
struct MayBoom { boom: bool }
impl MayBoom {
  fn drop(own self) -> void {
    if self.boom {
      val z: i64 = 0
      val _r: i64 = 1 / z
    }
  }
}
struct Watch { id: i64 }
impl Watch {
  fn drop(own self) -> void {
    val _x: i64 = self.id
  }
}
enum BoomEnum { A(i64), B(i64) }
impl BoomEnum {
  fn drop(own self) -> void {
    val z: i64 = 0
    val _r: i64 = 1 / z
  }
}
struct LeafNode { w: Watch }
struct MidNode { leaf: gc? LeafNode, h: MayBoom }
struct RootNode { sib: gc? LeafNode, mid: gc? MidNode, h: MayBoom }
struct EnumTopNode { sib: gc? LeafNode, e: gc? BoomEnum, h: MayBoom }

fn first_fault_drains() -> i64 {
  // 内联构造确保 sib / mid / leaf 均为 rc=1，全部在 _root 归零时经 destroyQueue 级联释放
  val _root: gc RootNode = new gc RootNode { sib: new gc LeafNode { w: Watch { id: 2 } }, mid: new gc MidNode { leaf: new gc LeafNode { w: Watch { id: 1 } }, h: MayBoom { boom: false } }, h: MayBoom { boom: true } }
  return 0
}

fn second_fault_aborts() -> i64 {
  // 内联构造确保 sib / mid / leaf 均为 rc=1，_root 归零后 mid 与 sib 入 destroyQueue
  val _root: gc RootNode = new gc RootNode { sib: new gc LeafNode { w: Watch { id: 2 } }, mid: new gc MidNode { leaf: new gc LeafNode { w: Watch { id: 1 } }, h: MayBoom { boom: true } }, h: MayBoom { boom: true } }
  return 0
}

fn enum_hook_second_aborts() -> i64 {
  // 带 drop 钩子的 gc 枚举载荷直达 gcRelease 本层 isSecondRecoverableTeardownFault 分支
  val _root: gc EnumTopNode = new gc EnumTopNode { sib: new gc LeafNode { w: Watch { id: 2 } }, e: new gc BoomEnum.A(1), h: MayBoom { boom: true } }
  return 0
}
`;
  for (const mode of ["normal", "stress"] as const) {
    // 1) 首次故障：_root(rc=1) 归零，逆序析构 h(boom=true -> DIVIDE_BY_ZERO) -> mid(rc=1) 入队 -> sib(rc=1) 入队；
    //    排空队列运行 mid.h(boom=false) + leaf.w + sib.w，共 4 次用户钩子，最终报 DIVIDE_BY_ZERO
    const ld1 = compileChecked(src, `d332_e2e_first_${mode}.jn`, { gcAuditMode: mode });
    const before1 = ld1.rt.getUserDropHookCallsForTest();
    assertFault(ld1, "first_fault_drains", "DIVIDE_BY_ZERO");
    assert.equal(
      ld1.rt.getUserDropHookCallsForTest() - before1,
      4,
      `D332(${mode}) 首故障须完成全部 destroyQueue 与子边析构（root.h + mid.h + leaf.w + sib.w = 4 钩子）`,
    );

    // 2) 二次故障：_root(rc=1) 归零，h(boom=true 首故障) -> mid(rc=1) 入队[0] -> sib(rc=1) 入队[1]；
    //    出队 mid 析构 mid.h(boom=true 二次故障) → 立即升格 FAULT_DURING_TEARDOWN 并中止，
    //    不再析构 mid.leaf（不运行 leaf.w）与队列中的 sib（不运行 sib.w），仅运行 2 次用户钩子（基线为 4 次）！
    const ld2 = compileChecked(src, `d332_e2e_second_${mode}.jn`, { gcAuditMode: mode });
    const before2 = ld2.rt.getUserDropHookCallsForTest();
    assertFault(ld2, "second_fault_aborts", "FAULT_DURING_TEARDOWN");
    assert.equal(
      ld2.rt.getUserDropHookCallsForTest() - before2,
      2,
      `D332(${mode}) 二次故障须立即中止，仅运行 root.h + mid.h = 2 钩子，leaf 与 sib 钩子绝不得运行`,
    );

    // 3) 带 drop 钩子的 gc 枚举载荷：出队 e(BoomEnum.A) 钩子除零直达 gcRelease 本层二次故障分支，
    //    立即升格 FAULT_DURING_TEARDOWN（带原故障 DIVIDE_BY_ZERO）并中止，sib.w 不运行（仅 2 次钩子，基线 3 次）！
    const ld3 = compileChecked(src, `d332_e2e_enum_${mode}.jn`, { gcAuditMode: mode });
    const before3 = ld3.rt.getUserDropHookCallsForTest();
    const out3 = run(ld3, "enum_hook_second_aborts");
    assert.equal(out3.kind, "fault", `D332(${mode}) 枚举钩子二次故障须归 fault，实得 ${out3.kind}: ${out3.detail}`);
    assert.equal(out3.fault, "FAULT_DURING_TEARDOWN");
    assert.ok(
      out3.detail.includes("析构队列故障拆除期间再次触发故障") && out3.detail.includes("原故障 DIVIDE_BY_ZERO"),
      `D332(${mode}) 枚举钩子须由 gcRelease 本层升格并带原故障名 DIVIDE_BY_ZERO，实得：${out3.detail}`,
    );
    assert.equal(
      ld3.rt.getUserDropHookCallsForTest() - before3,
      2,
      `D332(${mode}) 枚举钩子二次故障须立即中止，仅运行 root.h + BoomEnum.drop = 2 钩子，sib.w 绝不得运行`,
    );
  }
});

test("D339 白盒收紧 GC stress：真实 struct HashMap<i64, gc Node> { slots: SlotBuf<gc Node> } 走 struct 聚合归纳，jrt stress 档 0 崩溃 0 漏根", () => {
  const src = `
struct Node { v: i64 }
struct HashMap<K: NonView, V: NonView> {
  slots: SlotBuf<V>,
  key_sum: K,
}

impl<K: NonView, V: NonView> HashMap<K, V> {
  fn new(own k0: K) -> HashMap<K, V> {
    return HashMap<K, V> { slots: SlotBuf.new(4), key_sum: own k0 }
  }
  fn put_val(mut self, own v: V) -> isize {
    match self.slots.put(own v) {
      SlotPut.Placed(idx) -> { return idx }
      SlotPut.Full(_v) -> { return -1 }
    }
  }
}

fn hash_gc_stress() -> i64 {
  var m: HashMap<i64, gc Node> = HashMap.new(0)
  val i0: isize = m.put_val(new gc Node { v: 11 })
  val i1: isize = m.put_val(new gc Node { v: 22 })
  val i2: isize = m.put_val(new gc Node { v: 33 })
  val a: (gc Node)? = m.slots.take(i0)
  val b: (gc Node)? = m.slots.take(i1)
  val _i3: isize = m.put_val(new gc Node { v: 44 })
  var total: i64 = 0
  if a != null { total = total + a.v }
  if b != null { total = total + b.v }
  if m.slots.is_occupied(i2) {
    val c: (gc Node)? = m.slots.take(i2)
    if c != null { total = total + c.v }
  }
  assert(total == 66)
  return total
}
`;
  const ld = compileChecked(src, "d339_hashmap_gc_stress.jn", { gcAuditMode: "stress" });
  const hmDesc = ld.gcLower?.typeTable.find((e) => e.desc.kind === "struct" && e.desc.typeKey === "HashMap");
  assert.ok(hmDesc !== undefined, "HashMap<i64, gc Node> 必须按普通 struct 生成 GC 类型描述符，而非 whitebox");
  const out = run(ld, "hash_gc_stress");
  assert.equal(out.kind, "pass", `D339 GC stress 须 pass，实得 ${out.kind}: ${out.detail}`);
  assert.equal(ld.rt.leaks(0).length, 0, "D339 GC stress 须 0 泄漏/漏根");
});

test("D340 #3 std.mem CLI：library/std/mem/mod.jni 直跑 check 0 警告且 run 全 pass，下游包 import std.mem run 全 pass", () => {
  const stdMemJni = resolve(compilerDir, "..", "library/std/mem/mod.jni");
  const cli = (args: readonly string[]) => {
    const r = runJennyInProcess(args, { cwd: compilerDir });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
  };
  const chk = cli(["check", stdMemJni]);
  assert.equal(chk.status, 0, chk.out);
  assert.ok(!chk.out.includes("W0203"), `std/mem/mod.jni check 不得含 W0203 警告：\n${chk.out}`);
  const runStd = cli(["run", stdMemJni]);
  assert.equal(runStd.status, 0, runStd.out);
  const runStdMatch = runStd.out.match(/run：(\d+) 项，通过 (\d+)，未通过 0/);
  assert.ok(runStdMatch !== null && Number(runStdMatch[1]) >= 1 && runStdMatch[1] === runStdMatch[2], runStd.out);

  const downJni = resolve(compilerDir, "tests/spec_corpus/E0339/E0339-P54/case.jni");
  const runDown = cli(["run", downJni]);
  assert.equal(runDown.status, 0, runDown.out);
  assert.ok(runDown.out.includes("未通过 0"), runDown.out);
});

test("Builtin-Prep-1（BG4）：8 定宽整数 + isize/usize 位计数/u32 旋转与有符号安全 abs 端到端实跑", () => {
  const src = `
fn int_bits_and_safe_abs() {
  // i8 负值位掩码（绝无 64 位符号位污染）
  val neg1_i8: i8 = -1
  assert(neg1_i8.count_ones() == 8)
  assert(neg1_i8.count_zeros() == 0)
  assert(neg1_i8.leading_zeros() == 0)
  assert(neg1_i8.trailing_zeros() == 0)
  assert(neg1_i8.leading_ones() == 8)
  assert(neg1_i8.trailing_ones() == 8)

  val z_i8: i8 = 0
  assert(z_i8.count_ones() == 0)
  assert(z_i8.count_zeros() == 8)
  assert(z_i8.leading_zeros() == 8)
  assert(z_i8.trailing_zeros() == 8)
  assert(z_i8.leading_ones() == 0)
  assert(z_i8.trailing_ones() == 0)

  val min_i8: i8 = i8.MIN
  assert(min_i8.count_ones() == 1)
  assert(min_i8.leading_ones() == 1)
  assert(min_i8.trailing_zeros() == 7)
  assert(min_i8.rotate_left(1) == 1)
  assert(min_i8.rotate_left(9) == 1)
  assert(min_i8.rotate_right(1) == 64)
  assert(min_i8.checked_abs() == null)
  assert(min_i8.wrapping_abs() == i8.MIN)
  assert(min_i8.saturating_abs() == i8.MAX)
  assert(min_i8.unsigned_abs() == 128)

  // i16 / u16
  val v_i16: i16 = -2
  assert(v_i16.count_ones() == 15 && v_i16.trailing_zeros() == 1 && v_i16.leading_ones() == 15)
  assert(i16.MIN.checked_abs() == null && i16.MIN.wrapping_abs() == i16.MIN && i16.MIN.saturating_abs() == i16.MAX)
  assert(i16.MIN.unsigned_abs() == 32768)
  val v_u16: u16 = 0x8001
  assert(v_u16.count_ones() == 2 && v_u16.rotate_left(1) == 3 && v_u16.rotate_right(1) == 0xC000)

  // i32 / u32
  val v_i32: i32 = i32.MIN
  assert(v_i32.checked_abs() == null && v_i32.wrapping_abs() == i32.MIN && v_i32.saturating_abs() == i32.MAX)
  assert(v_i32.unsigned_abs() == 2147483648)
  val v_u32: u32 = 0x0000_000F
  assert(v_u32.trailing_ones() == 4 && v_u32.leading_zeros() == 28 && v_u32.rotate_right(4) == 0xF000_0000)

  // i64 / u64 / isize / usize
  val v_i64: i64 = i64.MIN
  assert(v_i64.checked_abs() == null && v_i64.wrapping_abs() == i64.MIN && v_i64.saturating_abs() == i64.MAX)
  assert(v_i64.unsigned_abs() == i64.MAX.as<u64>() + 1)
  val v_u64: u64 = 1
  assert(v_u64.rotate_left(63) == i64.MIN.unsigned_abs())
}
`;
  const src2 = `
fn isize_usize_bits_and_unsigned_abs() {
  val x: isize = -5
  val u: usize = x.unsigned_abs()
  assert(u == 5)
  val m: isize = isize.MIN
  assert(m.checked_abs() == null)
  assert(m.wrapping_abs() == isize.MIN)
  assert(m.saturating_abs() == isize.MAX)
  val mu: usize = m.unsigned_abs()
  assert(mu == isize.MAX.as<usize>() + 1)
  val k: usize = 1
  assert(k.rotate_left(4) == 16)
  assert(k.rotate_left(68) == 16)
  assert(k.rotate_right(1) == mu)
  assert(k.count_ones() == 1 && k.count_zeros() == 63 && k.leading_zeros() == 63 && k.trailing_zeros() == 0 && k.trailing_ones() == 1)
  val u8v: u8 = 0xF0
  assert(u8v.leading_ones() == 4 && u8v.trailing_zeros() == 4 && u8v.rotate_left(4) == 0x0F && u8v.rotate_right(4) == 0x0F)
}
`;
  const ld1 = compileChecked(src, "builtin_prep1_int_bits.jn");
  const out1 = run(ld1, "int_bits_and_safe_abs");
  assert.equal(out1.kind, "pass", `${out1.kind}: ${out1.detail}`);

  const ld2 = compileChecked(src2, "builtin_prep1_isize_abs.jn");
  const out2 = run(ld2, "isize_usize_bits_and_unsigned_abs");
  assert.equal(out2.kind, "pass", `${out2.kind}: ${out2.detail}`);
});

test("Builtin-Prep-1（BG5，M2 靶标）：f32/f64 29 个 IEEE 754 数学原语、roundTiesToAway、minNum/maxNum、clamp CONTRACT_VIOLATION 与链式 f32 窄化", () => {
  const src = `
struct F32Box {
  v: f32,
}

fn mk_f32() -> f32 {
  return 2.0
}

fn float_ieee754_math() {
  // roundTiesToAway（M2 靶标）与 -0.0 符号保留
  assert((-2.5).round() == -3.0)
  assert((2.5).round() == 3.0)
  assert((-0.2).round() == 0.0 && (-0.2).round().is_sign_negative())
  assert((-0.0).round().is_sign_negative())
  assert((0.49999999999999994).round() == 0.0)

  // minNum / maxNum 与 -0.0 < +0.0
  assert(f64.NAN.min(1.0) == 1.0)
  assert((1.0).min(f64.NAN) == 1.0)
  assert(f64.NAN.min(f64.NAN).is_nan())
  assert((-0.0).min(0.0).is_sign_negative())
  assert((-0.0).max(0.0).is_sign_positive())
  assert(f64.NAN.max(-2.0) == -2.0)

  // clamp 合法边界与 self = NaN 保留 NaN
  assert((5.0).clamp(0.0, 3.0) == 3.0)
  assert((-1.0).clamp(0.0, 3.0) == 0.0)
  assert(f64.NAN.clamp(0.0, 3.0).is_nan())

  // is_sign_* / copysign / abs / floor / ceil / trunc / fract / powi / 超越函数
  assert((0.0).is_sign_positive() && !(-0.0).is_sign_positive() && (-0.0).is_sign_negative())
  assert((0.0).copysign(-1.0).is_sign_negative())
  assert((-3.5).abs() == 3.5 && (-3.5).floor() == -4.0 && (-3.5).ceil() == -3.0 && (-3.5).trunc() == -3.0)
  assert((3.25).fract() == 0.25 && (-3.25).fract() == -0.25)
  assert((9.0).sqrt() == 3.0 && (27.0).cbrt() == 3.0 && (3.0).hypot(4.0) == 5.0)
  assert((0.0).exp() == 1.0 && (3.0).exp2() == 8.0 && (1.0).ln() == 0.0 && (8.0).log2() == 3.0 && (100.0).log10() == 2.0)
  assert((2.0).powf(3.0) == 8.0 && (2.0).powi(10) == 1024.0 && (2.0).powi(-2) == 0.25)
  assert((0.0).sin() == 0.0 && (0.0).cos() == 1.0 && (0.0).tan() == 0.0)
  assert((0.0).asin() == 0.0 && (1.0).acos() == 0.0 && (0.0).atan() == 0.0 && (0.0).atan2(1.0) == 0.0)

  // f32 链式 / 结构体字段 / 数组下标 / 函数返回均保持 binary32 窄化（gen.ts tyOf 连带修复）
  val fb: F32Box = F32Box { v: 2.0 }
  val fa: [1]f32 = [2.0]
  val r_chain: f32 = mk_f32().sqrt()
  val r_field: f32 = fb.v.sqrt()
  val r_idx: f32 = fa[0].sqrt()
  assert(r_chain.to_bits() == r_field.to_bits())
  assert(r_chain.to_bits() == r_idx.to_bits())
  val f32_neg_half: f32 = -2.5
  assert(f32_neg_half.round() == -3.0)
  val f32_zero: f32 = -0.2
  assert(f32_zero.round().is_sign_negative())
  assert(f32.NAN.min(1.0) == 1.0)
}

fn clamp_lo_gt_hi_fault() {
  val _x: f64 = (0.5).clamp(2.0, 1.0)
}

fn clamp_nan_lo_fault() {
  val _x: f64 = (0.5).clamp(f64.NAN, 1.0)
}

fn clamp_f32_nan_hi_fault() {
  val v: f32 = 0.5
  val _x: f32 = v.clamp(0.0, f32.NAN)
}
`;
  const ld = compileChecked(src, "builtin_prep1_float_math.jn");
  assert.equal(run(ld, "float_ieee754_math").kind, "pass");
  const f1 = run(ld, "clamp_lo_gt_hi_fault");
  assert.equal(f1.kind, "fault");
  assert.ok(f1.detail.includes("CONTRACT_VIOLATION"), f1.detail);
  const f2 = run(ld, "clamp_nan_lo_fault");
  assert.equal(f2.kind, "fault");
  assert.ok(f2.detail.includes("CONTRACT_VIOLATION"), f2.detail);
  const f3 = run(ld, "clamp_f32_nan_hi_fault");
  assert.equal(f3.kind, "fault");
  assert.ok(f3.detail.includes("CONTRACT_VIOLATION"), f3.detail);
});

test("Builtin-Prep-1（BG6 后半，M3 靶标）：Vec.extend_from_slice 正常克隆、克隆中途故障严格逆序回滚 0 泄漏与 GC stress 0 漏根", () => {
  const srcOkAndRollback = `
struct Tracked {
  id: i64,
  fail_on_clone: bool,
  payload: heap i64,
}

impl Tracked {
  fn drop(own self) {
    // 观察析构：正常析构路径验证堆载荷可读且无 DOUBLE_DROP / 泄漏
    val _keep: i64 = *self.payload
  }
}

impl Clone for Tracked {
  fn clone(self) -> Tracked {
    if self.fail_on_clone {
      val z: i64 = 0
      val _boom: i64 = 1 / z
    }
    return Tracked { id: self.id + 100, fail_on_clone: false, payload: new heap i64 { *self.payload + 100 } }
  }
}

fn extend_normal_and_heap_i64() {
  var dst: Vec<Tracked> = Vec.new()
  dst.push(Tracked { id: 1, fail_on_clone: false, payload: new heap i64 { 10 } })
  var src: Vec<Tracked> = Vec.new()
  src.push(Tracked { id: 2, fail_on_clone: false, payload: new heap i64 { 20 } })
  src.push(Tracked { id: 3, fail_on_clone: false, payload: new heap i64 { 30 } })
  dst.extend_from_slice(src.as_slice())
  assert(dst.len() == 3)
  assert(dst[0].id == 1 && dst[1].id == 102 && dst[2].id == 103)
  assert(*dst[1].payload == 120 && *dst[2].payload == 130)
  // 原 src 不变
  assert(src.len() == 2 && src[0].id == 2 && *src[0].payload == 20)

  var hv: Vec<heap i64> = Vec.new()
  hv.push(new heap i64 { 7 })
  var hs: Vec<heap i64> = Vec.new()
  hs.push(new heap i64 { 8 })
  hs.push(new heap i64 { 9 })
  hv.extend_from_slice(hs.as_slice())
  assert(hv.len() == 3 && *hv[0] == 7 && *hv[1] == 8 && *hv[2] == 9)
}

fn extend_clone_fault_rollback() {
  var dst: Vec<Tracked> = Vec.new()
  dst.push(Tracked { id: 1, fail_on_clone: false, payload: new heap i64 { 11 } })
  var src: Vec<Tracked> = Vec.new()
  src.push(Tracked { id: 2, fail_on_clone: false, payload: new heap i64 { 22 } })
  src.push(Tracked { id: 3, fail_on_clone: false, payload: new heap i64 { 33 } })
  src.push(Tracked { id: 4, fail_on_clone: true, payload: new heap i64 { 44 } })
  dst.extend_from_slice(src.as_slice())
}
`;
  const ld = compileChecked(srcOkAndRollback, "builtin_prep1_vec_extend.jn");
  const okRes = run(ld, "extend_normal_and_heap_i64");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.deepEqual(ld.rt.leaks(0), [], "正常 extend_from_slice 后应 0 泄漏");

  // M3 关键验证：克隆第 3 个元素抛故障后，前 2 个临时副本必须全部逆序析构、0 泄漏且原 Vec 完好
  const dropOrder: number[] = [];
  const ldRb = compileChecked(
    `
struct Ordered {
  tag: i64,
  boom: bool,
  boxv: heap i64,
}

impl Ordered {
  fn drop(own self) {
    val _x: i64 = *self.boxv
  }
}

impl Clone for Ordered {
  fn clone(self) -> Ordered {
    if self.boom {
      val z: i64 = 0
      val _boom: i64 = 1 / z
    }
    return Ordered { tag: self.tag + 10, boom: false, boxv: new heap i64 { *self.boxv + 10 } }
  }
}

fn rollback_no_leak() {
  var dst: Vec<Ordered> = Vec.new()
  dst.push(Ordered { tag: 1, boom: false, boxv: new heap i64 { 1 } })
  var src: Vec<Ordered> = Vec.new()
  src.push(Ordered { tag: 2, boom: false, boxv: new heap i64 { 2 } })
  src.push(Ordered { tag: 3, boom: false, boxv: new heap i64 { 3 } })
  src.push(Ordered { tag: 4, boom: true, boxv: new heap i64 { 4 } })
  dst.extend_from_slice(src.as_slice())
}
`,
    "builtin_prep1_vec_extend_rb.jn",
  );
  // 包装 dropDispatch 捕获析构顺序（克隆出的 12, 13 须在退出作用域原对象 4, 3, 2, 1 之前严格按 13 -> 12 逆序析构）
  const origDispatch = ldRb.rt.dropDispatch.bind(ldRb.rt);
  ldRb.rt.dropDispatch = (self: Parameters<typeof origDispatch>[0], name: string, site: string) => {
    const v = ldRb.rt.val(self, site) as { k?: string; f?: Record<string, { v?: bigint }> };
    if (v?.k === "rec" && v.f?.tag?.v !== undefined) dropOrder.push(Number(v.f.tag.v));
    return origDispatch(self, name, site);
  };
  const rbRes = run(ldRb, "rollback_no_leak");
  assert.equal(rbRes.kind, "fault", `克隆故障应抛 Fault，实得 ${rbRes.kind}: ${rbRes.detail}`);
  assert.ok(rbRes.detail.includes("DIVIDE_BY_ZERO"), rbRes.detail);
  assert.deepEqual(ldRb.rt.leaks(0), [], "克隆故障回滚后必须 0 泄漏（M3）");
  assert.deepEqual(
    dropOrder.slice(0, 2),
    [13, 12],
    `克隆故障回滚须先按严格逆序析构本次已克隆的临时副本 [13, 12]，实得 ${JSON.stringify(dropOrder)}`,
  );
  // 原 dst 与 src 在作用域退出时才析构（原元素 tag 1 仍在 dst 中完好无损）
  assert.ok(dropOrder.includes(1), `原 dst 元素 1 须保持完好并在作用域出口析构，实得 ${JSON.stringify(dropOrder)}`);

  // GC 暂态根 stress 审计：Vec<gc Node>.extend_from_slice 在 stress 模式下 0 漏根
  const srcGc = `
struct GcNode {
  val_n: i64,
}

fn extend_gc_stress() {
  var dst: Vec<gc GcNode> = Vec.new()
  dst.push(new gc GcNode { val_n: 1 })
  var src: Vec<gc GcNode> = Vec.new()
  src.push(new gc GcNode { val_n: 2 })
  src.push(new gc GcNode { val_n: 3 })
  dst.extend_from_slice(src.as_slice())
  assert(dst.len() == 3)
  assert(dst[0].val_n + dst[1].val_n + dst[2].val_n == 6)
}
`;
  const ldGc = compileChecked(srcGc, "builtin_prep1_vec_extend_gc.jn", { gcAuditMode: "stress" });
  const gcRes = run(ldGc, "extend_gc_stress");
  assert.equal(gcRes.kind, "pass", `${gcRes.kind}: ${gcRes.detail}`);
  assert.deepEqual(ldGc.rt.leaks(0), [], "Vec<gc GcNode>.extend_from_slice stress 后须 0 泄漏/漏根");
});

test("Builtin-Prep-2（D170 + BG2）：四载体 UTF-8 字节真值、区间边界故障、slice/sub_string StrError 与三路径 for UTF-8 游标", () => {
  const src = `
struct GcBox { s: String }

@safe("遍历期间调用方 arena 保持存活")
fn iter_arena_str_sum(a_mix: arena str) -> u32 {
  var cnt3: i64 = 0
  var sum3: u32 = 0
  for ch in a_mix {
    cnt3 = cnt3 + 1
    sum3 = sum3 + ch.as<u32>()
  }
  assert(cnt3 == 3)
  return sum3
}

fn check_four_carriers() -> i64 ! ArenaError {
  val lit: literal = "你好"
  val sv: str = "éa"
  val own_s: String = String.from_str("🦀")
  val mix: String = String.from_str("é🦀a")

  // 1. 四载体长度与 as_bytes().len() 全等
  assert(lit.len() == 6)
  assert(lit.as_bytes().len() == 6)
  assert(sv.len() == 3)
  assert(sv.as_bytes().len() == 3)
  assert(own_s.len() == 4)
  assert(own_s.as_bytes().len() == 4)
  assert(mix.len() == 7)
  assert(mix.as_bytes().len() == 7)

  var a: BumpArena = BumpArena.new(256)
  val a_zh: arena str = a.alloc_str("你好")
  val a_ea: arena str = a.alloc_str("éa")
  val a_cr: arena str = a.alloc_str("🦀")
  val a_mix: arena str = a.alloc_str("é🦀a")
  assert(a_zh.len() == 6)
  assert(a_ea.len() == 3)
  assert(a_cr.len() == 4)
  assert(a_mix.len() == 7)

  // 2. 合法字节边界切分（literal / str / String / ArenaStr）
  val cr_full: str = own_s[0..4]
  assert(cr_full == "🦀")
  assert(cr_full.len() == 4)
  val ea_sub: str = sv[2..3]
  assert(ea_sub == "a")
  val a_sub: arena str = a_mix[2..6]
  assert(a_sub.len() == 4)
  val a_sub_view: str = a_sub.get()?
  assert(a_sub_view == "🦀")

  // 3. byte_at 与 is_char_boundary
  assert(sv.byte_at(0) == 0xC3)
  assert(sv.byte_at(1) == 0xA9)
  assert(sv.byte_at(2) == 0x61)
  assert(own_s.byte_at(0) == 0xF0)
  assert(own_s.byte_at(3) == 0x80)
  assert(lit.byte_at(0) == 0xE4)
  assert(sv.is_char_boundary(-1) == false)
  assert(sv.is_char_boundary(0) == true)
  assert(sv.is_char_boundary(1) == false)
  assert(sv.is_char_boundary(2) == true)
  assert(sv.is_char_boundary(3) == true)
  assert(sv.is_char_boundary(4) == false)
  assert(own_s.is_char_boundary(0) == true)
  assert(own_s.is_char_boundary(1) == false)
  assert(own_s.is_char_boundary(2) == false)
  assert(own_s.is_char_boundary(3) == false)
  assert(own_s.is_char_boundary(4) == true)

  // 4. slice / sub_string 非码点边界返 StrError.InvalidUtf8Boundary，越界返 OutOfBounds
  val e1: i64 = (mix.slice(0, 1) catch e {
    if e is StrError.InvalidUtf8Boundary { "" } else { "wrong" }
  }).len()
  assert(e1 == 0)
  val r_sub_bad: String ! StrError = mix.sub_string(2, 1)
  var got_boundary_err: bool = false
  if r_sub_bad is err(StrError.InvalidUtf8Boundary) { got_boundary_err = true }
  assert(got_boundary_err)
  val r_oob: str ! StrError = mix.slice(0, 8)
  var got_oob_err: bool = false
  if r_oob is err(StrError.OutOfBounds) { got_oob_err = true }
  assert(got_oob_err)
  val ok_sub: String = mix.sub_string(2, 4) catch _e { String.from_str("bad") }
  assert(ok_sub == "🦀")

  // 5. 普通路径 for ch in s 与 for ch in s.iterate()（含 continue）
  var cnt1: i64 = 0
  var sum1: u32 = 0
  for ch in "é🦀a" {
    cnt1 = cnt1 + 1
    sum1 = sum1 + ch.as<u32>()
  }
  assert(cnt1 == 3)
  assert(sum1 == 0xE9 + 0x1F980 + 0x61)

  var cnt2: i64 = 0
  for ch in mix.iterate() {
    if ch == '\\u{1F980}' { continue }
    cnt2 = cnt2 + 1
  }
  assert(cnt2 == 2)

  // 6. @safe for ch in arena_str
  val sum3: u32 = iter_arena_str_sum(a_mix)
  assert(sum3 == 0xE9 + 0x1F980 + 0x61)

  // 7. 经 gc 路径 for ch in g.s
  val g: gc GcBox = new gc GcBox { s: String.from_str("é🦀a") }
  var cnt4: i64 = 0
  var sum4: u32 = 0
  for ch in g.s {
    cnt4 = cnt4 + 1
    sum4 = sum4 + ch.as<u32>()
  }
  assert(cnt4 == 3)
  assert(sum4 == 0xE9 + 0x1F980 + 0x61)

  return 1
}

fn fault_emoji_mid_slice() -> isize {
  val s: str = "🦀"
  val bad: str = s[0..1]
  return bad.len()
}

fn fault_arena_mid_slice() -> isize {
  var a: BumpArena = BumpArena.new(128)
  val s: arena str = a.alloc_str("éa")
  val bad: arena str = s[0..1]
  return bad.len()
}

fn fault_byte_at_oob() -> u8 {
  val s: str = "éa"
  return s.byte_at(3)
}
`;
  const ld = compileChecked(src, "builtin_prep2_utf8_d170.jn");
  const okRes = run(ld, "check_four_carriers");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.equal(run(ld, "fault_emoji_mid_slice").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(ld, "fault_arena_mid_slice").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(ld, "fault_byte_at_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.deepEqual(ld.rt.leaks(0), [], "Builtin-Prep-2 UTF-8 四载体单测应 0 泄漏");
});

test("Builtin-Prep-2（BG2 + BI1 方案 C）：from_utf8/from_utf8_lossy（RFC 3629 + BOM）、5 项高频字符串方法与 char 7 项方法（含 0x0B 双口径）", () => {
  const src = `
fn make_bytes(a: u8, b: u8, c: u8, d: u8, n: isize) -> Vec<u8> {
  var v: Vec<u8> = Vec.new()
  if n >= 1 { v.push(a) }
  if n >= 2 { v.push(b) }
  if n >= 3 { v.push(c) }
  if n >= 4 { v.push(d) }
  return own v
}

fn is_invalid_utf8(bs: []u8) -> bool {
  val r: String ! StrError = String.from_utf8(bs)
  if r is err(StrError.InvalidUtf8) { return true }
  return false
}

fn check_utf8_and_methods() -> i64 {
  // 1. String.from_utf8 合法（含 4B Emoji 与前导 BOM 保留）
  val v_crab: Vec<u8> = make_bytes(0xF0, 0x9F, 0xA6, 0x80, 4)
  val s_crab: String = String.from_utf8(v_crab.as_slice()) catch _e { String.from_str("fail") }
  assert(s_crab == "🦀")
  assert(s_crab.len() == 4)

  val v_bom: Vec<u8> = make_bytes(0xEF, 0xBB, 0xBF, 0x41, 4)
  val s_bom: String = String.from_utf8(v_bom.as_slice()) catch _e { String.from_str("fail") }
  assert(s_bom.len() == 4)
  assert(s_bom.byte_at(0) == 0xEF)
  assert(s_bom.byte_at(3) == 0x41)

  // 2. String.from_utf8 RFC 3629 非法拒绝（超长 2B/3B/4B、代理项、超 U+10FFFF、截断、孤立续字节）
  val bad_overlong2: Vec<u8> = make_bytes(0xC0, 0x80, 0, 0, 2)
  val bad_overlong3: Vec<u8> = make_bytes(0xE0, 0x80, 0x80, 0, 3)
  val bad_overlong4: Vec<u8> = make_bytes(0xF0, 0x80, 0x80, 0x80, 4)
  val bad_surrogate_lo: Vec<u8> = make_bytes(0xED, 0xA0, 0x80, 0, 3)
  val bad_surrogate_hi: Vec<u8> = make_bytes(0xED, 0xBF, 0xBF, 0, 3)
  val bad_above_max: Vec<u8> = make_bytes(0xF4, 0x90, 0x80, 0x80, 4)
  val bad_trunc: Vec<u8> = make_bytes(0xF0, 0x9F, 0xA6, 0, 3)
  val bad_cont: Vec<u8> = make_bytes(0x80, 0, 0, 0, 1)
  assert(is_invalid_utf8(bad_overlong2.as_slice()))
  assert(is_invalid_utf8(bad_overlong3.as_slice()))
  assert(is_invalid_utf8(bad_overlong4.as_slice()))
  assert(is_invalid_utf8(bad_surrogate_lo.as_slice()))
  assert(is_invalid_utf8(bad_surrogate_hi.as_slice()))
  assert(is_invalid_utf8(bad_above_max.as_slice()))
  assert(is_invalid_utf8(bad_trunc.as_slice()))
  assert(is_invalid_utf8(bad_cont.as_slice()))

  // 3. String.from_utf8_lossy 最大非法前缀替换单个 U+FFFD + 保留 BOM
  val trunc_plus_a: Vec<u8> = make_bytes(0xF0, 0x9F, 0x41, 0, 3)
  val lossy1: String = String.from_utf8_lossy(trunc_plus_a.as_slice())
  // [0xF0, 0x9F] 为一段最大非法前缀 -> 1 个 U+FFFD (3B) + 'A' (1B) = 4B
  assert(lossy1.len() == 4)
  assert(lossy1.ends_with("A"))
  val lossy_bom: String = String.from_utf8_lossy(v_bom.as_slice())
  assert(lossy_bom.len() == 4)

  // 4. BI1 方案 C 5 项字符串高频方法（含 trim 0x0B 剥离 & 非 ASCII 空白保留 & find 字节偏移闭环）
  // 构造首尾含 0x0B (VT) + 0x09..0x0D + 0x20 的串
  var vt_buf: Vec<u8> = Vec.new()
  vt_buf.push(0x0B)
  vt_buf.push(0x20)
  vt_buf.push(0x09)
  vt_buf.push(0x68)
  vt_buf.push(0x69)
  vt_buf.push(0x0D)
  vt_buf.push(0x0A)
  vt_buf.push(0x0B)
  val s_vt: String = String.from_utf8(vt_buf.as_slice()) catch _e { String.from_str("") }
  assert(s_vt.trim() == "hi")
  assert(s_vt.as_str().trim() == "hi")
  assert(" \\t\\r\\n hi \\n ".trim() == "hi")

  // 非 ASCII 空白 U+00A0 (C2 A0) 与 U+3000 (E3 80 80) 不被 trim 剥离
  val nbsp_s: String = String.from_str("\u00A0hi\u3000")
  assert(nbsp_s.trim().len() == nbsp_s.len())

  val hay: String = String.from_str("é🦀abc")
  assert(hay.starts_with("é🦀"))
  assert(hay.ends_with("abc"))
  assert(hay.contains("🦀a"))
  assert(!hay.contains("xyz"))
  assert("é🦀abc".starts_with("é"))
  assert(hay.as_str().ends_with("bc"))
  val idx_opt: isize? = hay.find("abc")
  assert(idx_opt == 6)
  if idx_opt is some(idx) {
    assert(hay[idx..hay.len()] == "abc")
  }
  assert(hay.find("") == 0)
  assert(hay.find("zzz") == null)
  assert("é🦀abc".find("🦀") == 2)

  // 5. char 7 项新增方法（含 0x0B is_ascii_whitespace == false）
  assert(char.from_u32(0) == '\\0')
  assert(char.from_u32(0xD7FF) != null)
  assert(char.from_u32(0xD800) == null)
  assert(char.from_u32(0xDFFF) == null)
  assert(char.from_u32(0xE000) != null)
  assert(char.from_u32(0x10FFFF) != null)
  assert(char.from_u32(0x110000) == null)

  assert('A'.len_utf8() == 1)
  assert('é'.len_utf8() == 2)
  assert('中'.len_utf8() == 3)
  assert('\\u{1F980}'.len_utf8() == 4)

  var enc_v: Vec<u8> = Vec.new()
  enc_v.push(0)
  enc_v.push(0)
  enc_v.push(0)
  enc_v.push(0)
  val dst: mut []u8 = enc_v.as_mut_slice()
  val n4: isize = '\\u{1F980}'.encode_utf8(dst)
  assert(n4 == 4)
  val rt_crab: String = String.from_utf8(dst[0..n4]) catch _e { String.from_str("") }
  assert(rt_crab == "🦀")

  val n_stk: isize = 4
  val stk_dst: mut []u8 = new stack [n_stk]u8 { fill: 0 }
  val n3: isize = '中'.encode_utf8(stk_dst)
  assert(n3 == 3)
  val rt_zh: String = String.from_utf8(stk_dst[0..n3]) catch _e { String.from_str("") }
  assert(rt_zh == "中")

  assert('A'.is_ascii() == true)
  assert('é'.is_ascii() == false)
  assert('0'.is_ascii_digit() == true)
  assert('9'.is_ascii_digit() == true)
  assert('/'.is_ascii_digit() == false)
  assert(':'.is_ascii_digit() == false)
  assert('A'.is_ascii_alphabetic() == true)
  assert('z'.is_ascii_alphabetic() == true)
  assert('5'.is_ascii_alphabetic() == false)
  assert(' '.is_ascii_whitespace() == true)
  assert('\\t'.is_ascii_whitespace() == true)
  assert('\\n'.is_ascii_whitespace() == true)
  assert('\\r'.is_ascii_whitespace() == true)
  val ff_opt: char? = char.from_u32(0x0C)
  if ff_opt is some(ff) { assert(ff.is_ascii_whitespace() == true) }
  // 明确覆测 0x0B (VT)：char.is_ascii_whitespace 不含 0x0B（对齐 Rust），与 str.trim() 剥离 0x0B 区分
  val vt_opt: char? = char.from_u32(0x0B)
  if vt_opt is some(vt) { assert(vt.is_ascii_whitespace() == false) }
  val nbsp_opt: char? = char.from_u32(0x00A0)
  if nbsp_opt is some(nbsp) { assert(nbsp.is_ascii_whitespace() == false) }

  return 1
}

fn fault_encode_utf8_small_buf() -> isize {
  var v: Vec<u8> = Vec.new()
  v.push(0)
  v.push(0)
  val dst: mut []u8 = v.as_mut_slice()
  return '\\u{1F980}'.encode_utf8(dst)
}
`;
  const ld = compileChecked(src, "builtin_prep2_methods.jn");
  const okRes = run(ld, "check_utf8_and_methods");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.equal(run(ld, "fault_encode_utf8_small_buf").fault, "INDEX_OUT_OF_BOUNDS");
  assert.deepEqual(ld.rt.leaks(0), [], "Builtin-Prep-2 方法与 char 单测应 0 泄漏");
});

test("Builtin-Prep-3（P-37 收官）：swap / as_mut_slice / D336 [N]T 双向回写与 UniqueMove 交换", () => {
  const src = `
struct Boxed {
  tag: i64,
}

fn fill_slice(s: mut []i64, v0: i64, v1: i64) -> void {
  s[0] = v0
  s[1] = v1
}

fn check_d336_and_swap() -> i64 {
  // p1a: [N]T.as_mut_slice() 写入与 swap 双向回写原数组
  var a: [3]i64 = [10, 20, 30]
  if true {
    val sa: mut []i64 = a.as_mut_slice()
    sa[0] = 100
    sa.swap(0, 2)
  }
  assert(a[0] == 30 && a[1] == 20 && a[2] == 100)

  // p1d: [N]T 可变子切片 a.as_mut_slice().slice_mut(1, 2) 写入与 swap 实时回写原数组
  if true {
    val sub: mut []i64 = a.as_mut_slice().slice_mut(1, 2)
    sub[0] = 777
    sub.swap(0, 1)
  }
  assert(a[1] == 100 && a[2] == 777)

  // p1h: 直传 a.as_mut_slice() 与 a.as_mut_slice().swap()
  fill_slice(a.as_mut_slice(), 11, 22)
  assert(a[0] == 11 && a[1] == 22)
  a.as_mut_slice().swap(0, 1)
  assert(a[0] == 22 && a[1] == 11)
  a.swap(1, 2)
  assert(a[1] == 777 && a[2] == 11)
  a.swap(0, 0)
  assert(a[0] == 22)

  // Vec.swap 与可变切片回写（P-38：独占期后只读观察）
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  v.push(3)
  if true {
    val sv1: mut []i64 = v.as_mut_slice()
    sv1.swap(0, 2)
    assert(sv1[0] == 3 && sv1[2] == 1)
  }
  if true {
    val sv2: []i64 = v.as_slice()
    assert(sv2[0] == 3 && sv2[2] == 1)
  }
  assert(v[0] == 3 && v[2] == 1)
  v.as_mut_slice().swap(0, 1)
  assert(v[0] == 2 && v[1] == 3)
  fill_slice(v.as_mut_slice(), 50, 60)
  assert(v[0] == 50 && v[1] == 60)

  // UniqueMove 元素（heap Boxed）在 Vec / MutSlice / [N]T 上的 swap（零拷贝、零泄漏）
  var hv: Vec<heap Boxed> = Vec.new()
  hv.push(new heap Boxed { tag: 111 })
  hv.push(new heap Boxed { tag: 222 })
  hv.swap(0, 1)
  assert(hv[0].tag == 222 && hv[1].tag == 111)
  hv.swap(0, 0)
  assert(hv[0].tag == 222)
  if true {
    val hs: mut []heap Boxed = hv.as_mut_slice()
    hs.swap(0, 1)
  }
  assert(hv[0].tag == 111 && hv[1].tag == 222)

  var ha: [2]heap Boxed = [new heap Boxed { tag: 333 }, new heap Boxed { tag: 444 }]
  ha.swap(0, 1)
  assert(ha[0].tag == 444 && ha[1].tag == 333)
  ha.as_mut_slice().swap(0, 1)
  assert(ha[0].tag == 333 && ha[1].tag == 444)

  return a[0] + v[0] + hv[0].tag + ha[0].tag
}

fn fault_vec_swap_oob() -> void {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.swap(0, 1)
}
`;
  const ld = compileChecked(src, "builtin_prep3_swap_d336.jn");
  const okRes = run(ld, "check_d336_and_swap");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.equal(run(ld, "fault_vec_swap_oob").fault, "INDEX_OUT_OF_BOUNDS");
  assert.deepEqual(ld.rt.leaks(0), [], "swap / D336 测试应 0 泄漏");
});

test("Builtin-Prep-3（BG3）：SlotBuf set / swap_slots / clear / 已占用槽读写下标与 HashMap.modify 故障安全", () => {
  const src = `
struct Bucket {
  key: i64,
  val_num: i64,
}

impl Bucket {
  fn add_val(mut self, delta: i64) -> void {
    self.val_num = self.val_num + delta
  }
}

fn bump_bucket(mut b: Bucket) -> void {
  b.val_num = b.val_num + 10
}

fn check_slotbuf_ops() -> i64 {
  var sb: SlotBuf<Bucket> = SlotBuf.new(4)
  assert(sb.cap() == 4 && sb.len() == 0)
  // set 空槽返回 null 且 len + 1
  val old0: Bucket? = sb.set(1, Bucket { key: 10, val_num: 100 })
  assert(old0 == null && sb.len() == 1 && sb.is_occupied(1))
  // 已占用槽下标读写、字段修改、mut 方法与 mut 借用
  assert(sb[1].key == 10 && sb[1].val_num == 100)
  sb[1].val_num = 105
  sb[1].add_val(5)
  bump_bucket(mut sb[1])
  assert(sb[1].val_num == 120)
  // set 满槽返回旧值且 len 不变
  val old1: Bucket? = sb.set(1, Bucket { key: 10, val_num: 200 })
  if old1 is some(prev) {
    assert(prev.val_num == 120)
  } else {
    assert(false)
  }
  assert(sb.len() == 1 && sb[1].val_num == 200)
  // swap_slots: 占×空、占×占、空×空、i==j 均保持 len 不变
  sb.swap_slots(1, 3)
  assert(!sb.is_occupied(1) && sb.is_occupied(3) && sb.len() == 1 && sb[3].val_num == 200)
  val _old2: Bucket? = sb.set(0, Bucket { key: 20, val_num: 300 })
  assert(sb.len() == 2)
  sb.swap_slots(0, 3)
  assert(sb[0].val_num == 200 && sb[3].val_num == 300 && sb.len() == 2)
  sb.swap_slots(1, 2)
  sb.swap_slots(0, 0)
  assert(sb.len() == 2 && !sb.is_occupied(1) && !sb.is_occupied(2))
  // 覆写已占用槽
  sb[0] = Bucket { key: 99, val_num: 400 }
  assert(sb[0].key == 99 && sb[0].val_num == 400)
  val sum: i64 = sb[0].val_num + sb[3].val_num
  // clear 清位保留 cap
  sb.clear()
  assert(sb.len() == 0 && sb.cap() == 4 && !sb.is_occupied(0) && !sb.is_occupied(3))
  return sum
}

fn fault_empty_slot_read() -> i64 {
  var sb: SlotBuf<i64> = SlotBuf.new(3)
  val _o: i64? = sb.set(1, 42)
  return sb[0]
}

fn fault_empty_slot_write() -> void {
  var sb: SlotBuf<i64> = SlotBuf.new(3)
  sb[0] = 99
}

fn fault_hashmap_modify_preserves_slot() -> i64 {
  var sb: SlotBuf<Bucket> = SlotBuf.new(4)
  val _o: Bucket? = sb.set(2, Bucket { key: 7, val_num: 10 })
  // 模拟 HashMap.modify 回调内触发除零故障前已就地修改槽字段，不经 take 挪走槽位
  sb[2].val_num = 55
  val zero: i64 = 0
  val _boom: i64 = 1 / zero
  return sb[2].val_num
}
`;
  const ld = compileChecked(src, "builtin_prep3_slotbuf.jn");
  const okRes = run(ld, "check_slotbuf_ops");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.equal(run(ld, "fault_empty_slot_read").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(ld, "fault_empty_slot_write").fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(run(ld, "fault_hashmap_modify_preserves_slot").fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld.rt.leaks(0), [], "SlotBuf 原语与故障安全测试应 0 泄漏");
});

test("Builtin-Prep-3（BG3 GC）：SlotBuf<Entry<i64, gc Node>> set / clear 在 --gc-audit=stress 下零漏根", () => {
  const src = `
struct Node {
  v: i64,
}

struct Entry {
  k: i64,
  node: gc Node,
}

fn main() -> i64 {
  var sb: SlotBuf<Entry> = SlotBuf.new(4)
  val n1: gc Node = new gc Node { v: 10 }
  val n2: gc Node = new gc Node { v: 20 }
  val n3: gc Node = new gc Node { v: 30 }
  val _a: Entry? = sb.set(0, Entry { k: 1, node: n1 })
  val _b: Entry? = sb.set(2, Entry { k: 2, node: n2 })
  val old0: Entry? = sb.set(0, Entry { k: 1, node: n3 })
  var acc: i64 = 0
  if old0 is some(e) {
    acc = acc + e.node.v
  }
  acc = acc + sb[0].node.v + sb[2].node.v
  sb.swap_slots(0, 2)
  acc = acc + sb[0].node.v
  sb.clear()
  return acc
}
`;
  const ld = runGcCheckedStress(src, "main", 80n, "builtin_prep3_slotbuf_gc.jn");
  assert.deepEqual(ld.rt.leaks(0), [], "SlotBuf<Entry<i64, gc Node>> stress 模式应 0 泄漏");
});

test("Builtin-Prep-3（BG6 前半段）：arena str / arena []T / arena(mut) []T 子切片零拷贝与写回（p2_arena_subslice）", () => {
  const src = `
fn check_arena_subslice() -> i64 ! ArenaError {
  var a: BumpArena = BumpArena.new(4096)
  val s: arena str = a.alloc_str("hello world")
  val sub_s: arena str = s[0..5]
  assert(sub_s.len() == 5)
  val sv: str = sub_s.get()?
  assert(sv == "hello")

  var src_v: Vec<i64> = Vec.new()
  src_v.push(10)
  src_v.push(20)
  src_v.push(30)
  src_v.push(40)
  val ro: arena []i64 = a.alloc_slice<i64>(src_v.as_slice())
  val ro_sub: arena []i64 = ro[1..3]
  assert(ro_sub.len() == 2)
  val rov: []i64 = ro_sub.get()?
  assert(rov[0] == 20 && rov[1] == 30)

  val rw: arena(mut) []i64 = a.alloc_slice_mut<i64>(src_v.as_slice())
  val rw_sub: arena(mut) []i64 = rw[1..3]
  assert(rw_sub.len() == 2)
  if true {
    val m: mut []i64 = rw_sub.get_mut()?
    m[0] = 222
    m[1] = 333
  }
  val full_v: []i64 = rw.get()?
  assert(full_v[0] == 10 && full_v[1] == 222 && full_v[2] == 333 && full_v[3] == 40)
  return full_v[1] + full_v[2]
}
`;
  const ld = compileChecked(src, "builtin_prep3_arena_subslice.jn");
  const okRes = run(ld, "check_arena_subslice");
  assert.equal(okRes.kind, "pass", `${okRes.kind}: ${okRes.detail}`);
  assert.deepEqual(ld.rt.leaks(0), [], "arena subslice 应 0 泄漏");
});

test("Builtin-Prep-3（AF1 + D335 验收确认 #2b/#2c）：fixRecipe 定向建议与容器单元素下标 / for 借用 elemFrozen", () => {
  const af1Dir = mkdtempSync(join(tmpdir(), "jenny-af1-"));
  try {
    const af1File = join(af1Dir, "af1.jn");
    writeFileSync(
      af1File,
      `
fn bad() -> void {
  var v: Vec<i64> = Vec.new()
  v.push(10)
  val s: []i64 = v.as_slice()
  s[0] = 1
}
`,
      "utf8",
    );
    const af1Res = frontendRun(af1File, true, false);
    const diags = af1Res.current.segs.flatMap((s) => s.diagnostics);
    assert.equal(diags.length, 1);
    assert.equal(diags[0]?.code, "E0106_READONLY_PARAM_MUTATION");
    assert.ok(
      diags[0]?.fixRecipe?.includes("as_mut_slice"),
      `AF1 E0106 诊断应提示改用 as_mut_slice()，实得：${diags[0]?.fixRecipe}`,
    );
  } finally {
    rmSync(af1Dir, { recursive: true, force: true });
  }

  // 验收确认 #2b：outer[0].as_slice() + outer.as_mut_slice() -> E0202
  const n2b = checkerVerdict({
    id: "d335_confirm_2b",
    corpus: "spec_corpus",
    files: [
      {
        name: "c2b.jn",
        text: `
fn replace_elem(s: mut []Vec<i64>) -> void {
  var empty: Vec<i64> = Vec.new()
  s[0] = own empty
}
fn bad() -> i64 {
  var inner: Vec<i64> = Vec.new()
  inner.push(42)
  var outer: Vec<Vec<i64>> = Vec.new()
  outer.push(own inner)
  val ev: []i64 = outer[0].as_slice()
  val s: mut []Vec<i64> = outer.as_mut_slice()
  replace_elem(s)
  return ev[0]
}
`,
      },
    ],
    knownGap: false,
  });
  assert.ok(n2b.codes.includes("E0202_VIEW_INVALIDATION"), `期望 E0202，实得：${JSON.stringify(n2b.codes)}`);
});

import { runS28BypassTests } from "./s2_8_bypass_tests.ts";
runS28BypassTests(test);

// ============================================================================
// T-20261203-jrt-fault-teardown-fixes：D352～D358 确定性回归锁（G2 先红）
// ============================================================================

test("D352（簇 A）：故障退栈影子帧弹栈次序、用户 drop 钩子帧立即展开与非可恢复异常复用 ld 零 LIFO 违例", () => {
  // 1) 外层持有 gc 局部 + 内层函数抛故障时析构钩子做 new gc（锁 M1）
  const src1 = `
struct Node { v: i64 }
struct AllocHook { tag: i64 }
impl AllocHook {
  fn drop(own self) -> void {
    val t: gc Node = new gc Node { v: self.tag }
    val _x: i64 = t.v
  }
}
fn inner_fault() -> i64 {
  val ah: AllocHook = AllocHook { tag: 1 }
  var z: i64 = 0
  return 1 / z
}
fn main() -> i64 {
  val anchor: gc Node = new gc Node { v: 42 }
  return inner_fault() + anchor.v
}
`;
  const ld1 = compileChecked(src1, "d352_outer_anchor.jn", { gcAuditMode: "stress" });
  const o1 = run(ld1, "main");
  assert.equal(o1.kind, "fault", `D352-1 应为干净 fault，实得 ${o1.kind}: ${o1.detail}`);
  assert.equal(o1.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld1.rt.leaks(0), [], "D352-1 故障拆除后应 0 泄漏");

  // 2) p03_ret_ensures 同构：用户 drop 钩子内先分配 gc 局部再抛故障，同层后续钩子做 new gc（锁 M2b）
  const src2 = `
struct Leaf { v: i64 }
struct FaultLeafHook { tag: i64, fail: bool }
impl FaultLeafHook {
  fn drop(own self) -> void {
    val a: gc Leaf = new gc Leaf { v: self.tag }
    if self.fail {
      val _bad: Vec<i64> = Vec.with_capacity(-1)
    }
    val _u: i64 = a.v
  }
}
fn pick() -> gc Leaf
  ensures result.v > 0
{
  val h1: FaultLeafHook = FaultLeafHook { tag: 1, fail: false }
  val h2: FaultLeafHook = FaultLeafHook { tag: 2, fail: true }
  return new gc Leaf { v: 40 }
}
fn main() -> i64 {
  val keep: gc Leaf = new gc Leaf { v: 7 }
  val p: gc Leaf = pick()
  return p.v + keep.v
}
`;
  const ld2 = compileChecked(src2, "d352_hook_frame_unwind.jn", { gcAuditMode: "stress" });
  const o2 = run(ld2, "main");
  assert.equal(o2.kind, "fault", `D352-2 应为干净 fault，实得 ${o2.kind}: ${o2.detail}`);
  assert.equal(o2.fault, "BAD_LENGTH");
  assert.deepEqual(ld2.rt.leaks(0), [], "D352-2 故障拆除后应 0 泄漏");

  // 3) 闭包帧内带 gc 槽抛故障
  const src3 = `
struct Node { v: i64 }
struct AllocHook { tag: i64 }
impl AllocHook {
  fn drop(own self) -> void {
    val t: gc Node = new gc Node { v: self.tag }
    val _x: i64 = t.v
  }
}
fn main() -> i64 {
  val anchor: gc Node = new gc Node { v: 9 }
  val cb: heap fn() -> i64 = new heap fn() -> i64 {
    val g: gc Node = new gc Node { v: 11 }
    val h: AllocHook = AllocHook { tag: 3 }
    var z: i64 = 0
    return g.v / z
  }
  return cb() + anchor.v
}
`;
  const ld3 = compileChecked(src3, "d352_closure_frame.jn", { gcAuditMode: "stress" });
  const o3 = run(ld3, "main");
  assert.equal(o3.kind, "fault", `D352-3 应为干净 fault，实得 ${o3.kind}: ${o3.detail}`);
  assert.equal(o3.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld3.rt.leaks(0), [], "D352-3 故障拆除后应 0 泄漏");

  // 4) 非可恢复异常（TypeConfusion）退出带 gc 槽函数后，在同一 ld 上再跑一次 runOne（gcAudit=stress）零 LIFO/审计违例
  const src4 = `
struct Node { v: i64 }
fn boom_non_recoverable() -> i64 {
  val g: gc Node = new gc Node { v: 1 }
  val f: gc fn() -> i64 = new gc fn() -> i64 { return 1 }
  val _keep: i64 = g.v
  return f.bogus()
}
fn clean_after() -> i64 {
  val a: gc Node = new gc Node { v: 10 }
  val b: gc Node = new gc Node { v: 20 }
  return a.v + b.v
}
`;
  // 注：boom_non_recoverable 故意绕过检查器测非可恢复 TypeConfusion 后同 ld 复用
  const ld4 = load(parseSource(src4, "d352_reuse.jn").inputs, 1_000_000, null, { gcAuditMode: "stress" });
  const o4a = run(ld4, "boom_non_recoverable");
  assert.equal(o4a.kind, "illtyped", `D352-4a 应为 illtyped，实得 ${o4a.kind}: ${o4a.detail}`);
  const o4b = run(ld4, "clean_after");
  assert.equal(o4b.kind, "pass", `D352-4b 同 ld 复用应干净通过，实得 ${o4b.kind}: ${o4b.detail}`);
});

test("D353 / D355 / D356（簇 B）：首次可恢复故障续拆、容器/盒/柄释放、返值清理与二次故障升格即停边界", () => {
  // 1) D353：Vec.truncate 脱离元素首故障续拆并保持 inFlightOwners 守恒（锁 M2 inFlightOwners）
  const srcD353Vec = `
struct Node { v: i64 }
struct FaultHook { fail: bool }
impl FaultHook {
  fn drop(own self) -> void {
    if self.fail {
      var z: i64 = 0
      val _r: i64 = 1 / z
    } else {
      val t: gc Node = new gc Node { v: 9 }
      val _u: i64 = t.v
    }
  }
}
struct Wrap { g: gc Node, h: FaultHook }
fn main() -> i64 {
  var xs: Vec<Wrap> = Vec.new()
  xs.push(Wrap { g: new gc Node { v: 1 }, h: FaultHook { fail: false } })
  xs.push(Wrap { g: new gc Node { v: 2 }, h: FaultHook { fail: true } })
  xs.push(Wrap { g: new gc Node { v: 3 }, h: FaultHook { fail: false } })
  xs.truncate(1)
  return xs.len()
}
`;
  const ld353a = compileChecked(srcD353Vec, "d353_vec_truncate.jn", { gcAuditMode: "stress" });
  const o353a = run(ld353a, "main");
  assert.equal(o353a.kind, "fault", `D353-1 应为干净 fault，实得 ${o353a.kind}: ${o353a.detail}`);
  assert.equal(o353a.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld353a.rt.leaks(0), [], "D353-1 应 0 泄漏");

  // 2) D353：emitReturnCode ensures 失败退回直接 gc 与复合含 gc 返值
  const srcD353Ret = `
struct Leaf { v: i64 }
struct AllocHook { tag: i64 }
impl AllocHook {
  fn drop(own self) -> void {
    val t: gc Leaf = new gc Leaf { v: self.tag }
    val _u: i64 = t.v
  }
}
fn bad_direct() -> gc Leaf
  ensures result.v > 100
{
  val h: AllocHook = AllocHook { tag: 1 }
  return new gc Leaf { v: 5 }
}
fn bad_comp() -> (gc Leaf, heap i64)
  ensures result.p0.v > 100
{
  val h: AllocHook = AllocHook { tag: 2 }
  return (new gc Leaf { v: 6 }, new heap i64 { 7 })
}
fn run_direct() -> i64 {
  val g: gc Leaf = bad_direct()
  return g.v
}
fn run_comp() -> i64 {
  val p: (gc Leaf, heap i64) = bad_comp()
  return p.p0.v
}
`;
  const ld353b = compileChecked(srcD353Ret, "d353_ret_ensures.jn", { gcAuditMode: "stress" });
  const o353b1 = run(ld353b, "run_direct");
  assert.equal(o353b1.kind, "fault", `D353-2a 应为 fault，实得 ${o353b1.kind}: ${o353b1.detail}`);
  assert.equal(o353b1.fault, "CONTRACT_VIOLATION");
  assert.deepEqual(ld353b.rt.leaks(0), [], "D353-2a 应 0 泄漏");
  const o353b2 = run(ld353b, "run_comp");
  assert.equal(o353b2.kind, "fault", `D353-2b 应为 fault，实得 ${o353b2.kind}: ${o353b2.detail}`);
  assert.equal(o353b2.fault, "CONTRACT_VIOLATION");
  assert.deepEqual(ld353b.rt.leaks(0), [], "D353-2b 应 0 泄漏");

  // 3) D353：heap fn 闭包环境析构首故障续拆
  const srcD353Hfn = `
struct Node { v: i64 }
struct FaultHook { fail: bool }
impl FaultHook {
  fn drop(own self) -> void {
    if self.fail {
      var z: i64 = 0
      val _r: i64 = 1 / z
    } else {
      val t: gc Node = new gc Node { v: 4 }
      val _u: i64 = t.v
    }
  }
}
struct Wrap { g: gc Node, h: FaultHook }
fn main() -> i64 {
  val keep: gc Node = new gc Node { v: 1 }
  val w: Wrap = Wrap { g: new gc Node { v: 2 }, h: FaultHook { fail: true } }
  val okh: FaultHook = FaultHook { fail: false }
  val cb: heap fn() -> i64 = new heap fn[copy keep, own w]() -> i64 { return w.g.v + keep.v }
  return cb()
}
`;
  const ld353c = compileChecked(srcD353Hfn, "d353_hfn_env.jn", { gcAuditMode: "stress" });
  const o353c = run(ld353c, "main");
  assert.equal(o353c.kind, "fault", `D353-3 应为 fault，实得 ${o353c.kind}: ${o353c.detail}`);
  assert.equal(o353c.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld353c.rt.leaks(0), [], "D353-3 应 0 泄漏");

  // 4) D355：Vec 与 SlotBuf 首元素钩子抛故障仍释放底层缓冲区 buf（锁 M2 buf 释放）
  const srcD355 = `
struct Node { v: i64 }
struct Boom { fail: bool }
impl Boom {
  fn drop(own self) -> void {
    if self.fail {
      var z: i64 = 0
      val _r: i64 = 1 / z
    } else {
      val t: gc Node = new gc Node { v: 5 }
      val _u: i64 = t.v
    }
  }
}
struct Wrap { g: gc Node, b: Boom, g2: gc Node }
fn test_vec() -> i64 {
  var xs: Vec<Boom> = Vec.new()
  xs.push(Boom { fail: true })
  xs.push(Boom { fail: false })
  return xs.len()
}
fn test_slotbuf() -> i64 {
  val keep: gc Node = new gc Node { v: 1 }
  var sb: SlotBuf<Wrap> = SlotBuf.new(3)
  val _p1: SlotPut<Wrap> = sb.put(own Wrap { g: keep, b: Boom { fail: false }, g2: new gc Node { v: 2 } })
  val _p2: SlotPut<Wrap> = sb.put(own Wrap { g: new gc Node { v: 3 }, b: Boom { fail: true }, g2: keep })
  return keep.v
}
`;
  const ld355 = compileChecked(srcD355, "d355_vec_slotbuf.jn", { gcAuditMode: "stress" });
  const o355a = run(ld355, "test_vec");
  assert.equal(o355a.kind, "fault", `D355-vec 应为 fault，实得 ${o355a.kind}: ${o355a.detail}`);
  assert.equal(o355a.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld355.rt.leaks(0), [], "D355-vec 应 0 泄漏");
  const o355b = run(ld355, "test_slotbuf");
  assert.equal(o355b.kind, "fault", `D355-slotbuf 应为 fault，实得 ${o355b.kind}: ${o355b.detail}`);
  assert.equal(o355b.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld355.rt.leaks(0), [], "D355-slotbuf 应 0 泄漏");

  // 5) D356：rec/enum 用户钩子抛首故障续做第 2 阶段合成析构，heap box / handle(own) hobj 均零泄漏（锁 M2 第 2 阶段）
  const srcD356 = `
struct Pr { a: heap i64, b: i64 }
impl Pr {
  fn drop(own self) -> void {
    var z: i64 = 0
    val _r: i64 = 1 / z
    drop self.a
  }
}
enum EBox { One(heap i64) }
impl EBox {
  fn drop(own self) -> void {
    var z: i64 = 0
    val _r: i64 = 1 / z
  }
}
struct PlainBoom { id: i64 }
impl PlainBoom {
  fn drop(own self) -> void {
    var z: i64 = 0
    val _r: i64 = 1 / z
  }
}
struct HHold { a: heap i64, b: PlainBoom }
fn test_rec() -> i64 {
  val p: Pr = Pr { a: new heap i64 { 7 }, b: 2 }
  return p.b
}
fn test_enum() -> i64 {
  val e: EBox = EBox.One(new heap i64 { 8 })
  return 1
}
fn test_box() -> i64 {
  val b: heap HHold = new heap HHold { a: new heap i64 { 9 }, b: PlainBoom { id: 1 } }
  return b.b.id
}
fn test_handle() -> i64 {
  val h: handle(own) HHold = new handle HHold { a: new heap i64 { 10 }, b: PlainBoom { id: 2 } }
  return 1
}
`;
  const ld356 = compileChecked(srcD356, "d356_phase2.jn", { gcAuditMode: "stress" });
  for (const fnName of ["test_rec", "test_enum", "test_box", "test_handle"]) {
    const o = run(ld356, fnName);
    assert.equal(o.kind, "fault", `D356-${fnName} 应为 fault，实得 ${o.kind}: ${o.detail}`);
    assert.equal(o.fault, "DIVIDE_BY_ZERO");
    assert.deepEqual(ld356.rt.leaks(0), [], `D356-${fnName} 应 0 泄漏`);
  }

  // 6) D332 + D356 二次故障升格边界：第 2 阶段字段再故障 + 钩子帧展开期局部再故障均立即升格 FAULT_DURING_TEARDOWN 且不跑剩余字段钩子
  const srcD356Double = `
struct Watch { id: i64 }
impl Watch {
  fn drop(own self) -> void {}
}
struct Boom2 { id: i64 }
impl Boom2 {
  fn drop(own self) -> void {
    val a: [1]i64 = [0]
    val i: isize = 5
    val _x: i64 = a[i]
  }
}
struct HostPhase2 { w: Watch, b2: Boom2 }
impl HostPhase2 {
  fn drop(own self) -> void {
    var z: i64 = 0
    val _r: i64 = 1 / z
  }
}
struct HostHookLocal { w: Watch }
impl HostHookLocal {
  fn drop(own self) -> void {
    val lb: Boom2 = Boom2 { id: 1 }
    var z: i64 = 0
    val _r: i64 = 1 / z
  }
}
fn double_phase2() -> i64 {
  val h: HostPhase2 = HostPhase2 { w: Watch { id: 1 }, b2: Boom2 { id: 2 } }
  return 0
}
fn double_hook_frame() -> i64 {
  val h: HostHookLocal = HostHookLocal { w: Watch { id: 3 } }
  return 0
}
`;
  const ld356D = compileChecked(srcD356Double, "d356_double_fault.jn", { gcAuditMode: "stress" });
  const evBefore1 = ld356D.rt.events.length;
  const oD1 = run(ld356D, "double_phase2");
  assert.equal(oD1.kind, "fault", `D356-double-phase2 应为 fault，实得 ${oD1.kind}: ${oD1.detail}`);
  assert.equal(oD1.fault, "FAULT_DURING_TEARDOWN");
  assert.ok(oD1.detail.includes("INDEX_OUT_OF_BOUNDS"), `应带原故障名 INDEX_OUT_OF_BOUNDS，实得 ${oD1.detail}`);
  const dropped1 = ld356D.rt.events.slice(evBefore1).map((ev) => `${ev.what}:${ev.type}`);
  assert.ok(!dropped1.includes("inst:Watch"), `第 2 阶段二次故障中止后 Watch 钩子不得执行，实得 ${JSON.stringify(dropped1)}`);

  const evBefore2 = ld356D.rt.events.length;
  const oD2 = run(ld356D, "double_hook_frame");
  assert.equal(oD2.kind, "fault", `D356-double-hook-frame 应为 fault，实得 ${oD2.kind}: ${oD2.detail}`);
  assert.equal(oD2.fault, "FAULT_DURING_TEARDOWN");
  assert.ok(oD2.detail.includes("INDEX_OUT_OF_BOUNDS"), `钩子帧二次故障应带原故障名 INDEX_OUT_OF_BOUNDS，实得 ${oD2.detail}`);
  const dropped2 = ld356D.rt.events.slice(evBefore2).map((ev) => `${ev.what}:${ev.type}`);
  assert.ok(!dropped2.includes("inst:Watch"), `钩子帧二次故障中止后宿主剩余字段 Watch 钩子不得执行，实得 ${JSON.stringify(dropped2)}`);
});

test("D354 / D358（簇 C）：new stack 故障回滚与全写路径/单一所有者不变量零泄漏", () => {
  // 1) D354：函数与循环内 new stack 后触发可恢复故障（锁 M3 stackbuf）
  const srcD354 = `
fn stack_fn_fault() -> i64 {
  var s: []i64 = new stack [2]i64 { fill: 0 }
  var z: i64 = 0
  val q: i64 = 1 / z
  return s[0] + q
}
fn stack_loop_fault() -> i64 {
  var i: i64 = 0
  while i < 3 {
    var s: []i64 = new stack [2]i64 { fill: i }
    if i == 1 {
      val _x: i64 = s[5]
    }
    i = i + 1
  }
  return i
}
`;
  const ld354 = compileChecked(srcD354, "d354_new_stack.jn");
  const o354a = run(ld354, "stack_fn_fault");
  assert.equal(o354a.kind, "fault", `D354-fn 应为 fault，实得 ${o354a.kind}: ${o354a.detail}`);
  assert.equal(o354a.fault, "DIVIDE_BY_ZERO");
  assert.deepEqual(ld354.rt.leaks(0), [], "D354-fn 应 0 stackbuf 泄漏");
  const o354b = run(ld354, "stack_loop_fault");
  assert.equal(o354b.kind, "fault", `D354-loop 应为 fault，实得 ${o354b.kind}: ${o354b.detail}`);
  assert.equal(o354b.fault, "INDEX_OUT_OF_BOUNDS");
  assert.deepEqual(ld354.rt.leaks(0), [], "D354-loop 应 0 stackbuf 泄漏");

  // 2a) D358（compileChecked 零静态诊断正例）：下标越界 / 下标除零 / gc 别名写检查冲突均零泄漏且零 DOUBLE_DROP
  const srcD358Checked = `
struct Boxed { b: heap i64 }
fn f_index_oob_own() -> i64 {
  var xs: Vec<Boxed> = Vec.new()
  xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 2 } }
  xs[99] = own b
  return xs.len()
}
fn f_index_div0_own() -> i64 {
  var xs: Vec<Boxed> = Vec.new()
  xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 2 } }
  var z: isize = 0
  xs[1 / z] = own b
  return xs.len()
}
`;
  const ld358Checked = compileChecked(srcD358Checked, "d358_write_faults_checked.jn");
  for (const [fnName, wantFault] of [
    ["f_index_oob_own", "INDEX_OUT_OF_BOUNDS"],
    ["f_index_div0_own", "DIVIDE_BY_ZERO"],
  ] as const) {
    const o = run(ld358Checked, fnName);
    assert.equal(o.kind, "fault", `D358-${fnName} 应为 fault，实得 ${o.kind}: ${o.detail}`);
    assert.equal(o.fault, wantFault, `D358-${fnName} 故障码不符：${o.detail}`);
    assert.deepEqual(ld358Checked.rt.leaks(0), [], `D358-${fnName} 应 0 泄漏且 0 DOUBLE_DROP`);
  }

  // 2b) D358（rcheck 围栏运行期防线，同 NV-2 故意绕过静态 E0202 测运行期 writeGate 故障清理）：
  // 覆盖 assign / lwrite / indexSet / insertVec(M3b) / push / mut self 方法，断言零泄漏且零 DOUBLE_DROP
  const srcD358Rcheck = `
struct T { v: i64 }
struct Boxed { b: heap i64 }
struct BoxHolder { xs: Vec<Boxed> }
impl BoxHolder {
  fn take_item(mut self, own item: Boxed) -> void {
    self.xs.push(own item)
  }
}
fn f_assign_rcheck() -> i64 {
  var v: Vec<T> = Vec.new()
  v.push(T { v: 1 })
  rcheck(v) {
    val g: borrow T = v[0]
    v = Vec.new()
    return g.v
  }
}
fn f_field_rcheck() -> i64 {
  var h: BoxHolder = BoxHolder { xs: Vec.new() }
  h.xs.push(Boxed { b: new heap i64 { 1 } })
  rcheck(h) {
    val g: borrow Boxed = h.xs[0]
    h.xs = Vec.new()
    return *g.b
  }
}
fn f_index_rcheck_own() -> i64 {
  var xs: Vec<Boxed> = Vec.new()
  xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 2 } }
  rcheck(xs) {
    val g: borrow Boxed = xs[0]
    xs[0] = own b
    return *g.b
  }
}
fn f_insert_rcheck_own() -> i64 {
  var xs: Vec<Boxed> = Vec.new()
  xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 3 } }
  rcheck(xs) {
    val g: borrow Boxed = xs[0]
    xs.insert(0, own b)
    return *g.b
  }
}
fn f_push_rcheck_own() -> i64 {
  var xs: Vec<Boxed> = Vec.new()
  xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 4 } }
  rcheck(xs) {
    val g: borrow Boxed = xs[0]
    xs.push(own b)
    return *g.b
  }
}
fn f_mut_method_rcheck_own() -> i64 {
  var h: BoxHolder = BoxHolder { xs: Vec.new() }
  h.xs.push(Boxed { b: new heap i64 { 1 } })
  val b: Boxed = Boxed { b: new heap i64 { 5 } }
  rcheck(h) {
    val g: borrow Boxed = h.xs[0]
    h.take_item(own b)
    return *g.b
  }
}
`;
  const ld358 = compile(srcD358Rcheck, "d358_write_faults_rcheck.jn");
  const cases: readonly [string, string][] = [
    ["f_assign_rcheck", "RUNTIME_BORROW_VIOLATION"],
    ["f_field_rcheck", "RUNTIME_BORROW_VIOLATION"],
    ["f_index_rcheck_own", "RUNTIME_BORROW_VIOLATION"],
    ["f_insert_rcheck_own", "RUNTIME_BORROW_VIOLATION"],
    ["f_push_rcheck_own", "RUNTIME_BORROW_VIOLATION"],
    ["f_mut_method_rcheck_own", "RUNTIME_BORROW_VIOLATION"],
  ];
  for (const [fnName, wantFault] of cases) {
    const o = run(ld358, fnName);
    assert.equal(o.kind, "fault", `D358-${fnName} 应为 fault，实得 ${o.kind}: ${o.detail}`);
    assert.equal(o.fault, wantFault, `D358-${fnName} 故障码不符：${o.detail}`);
    assert.deepEqual(ld358.rt.leaks(0), [], `D358-${fnName} 应 0 泄漏且 0 DOUBLE_DROP`);
  }
});

test("D357（簇 D）：gc? fn 可空方法 .take() 分派、next/03 §8.6 第 8 条写检查点与失败关闭", () => {
  // 1) 正例：非空 gc? fn .take() 返回原闭包并置空，二次 .take() 返回 null（锁 M4）
  const srcOk = `
struct Ctrl { cb: gc? fn() -> i64 }
fn wire(c: gc Ctrl) -> i64 {
  val t1: gc? fn() -> i64 = c.cb.take()
  val t2: gc? fn() -> i64 = c.cb.take()
  val v1: i64 = if t1 != null { t1() } else { -1 }
  val v2: i64 = if t2 != null { t2() } else { 100 }
  return v1 + v2
}
fn main() -> i64 {
  val f: gc fn() -> i64 = new gc fn() -> i64 { return 77 }
  val c: gc Ctrl = new gc Ctrl { cb: f }
  val r: i64 = wire(c)
  assert(r == 177)
  return r
}
`;
  const ldOk = compileChecked(srcOk, "d357_gc_fn_take_ok.jn", { gcAuditMode: "stress" });
  const oOk = run(ldOk, "main");
  assert.equal(oOk.kind, "pass", `D357 正例应通过，实得 ${oOk.kind}: ${oOk.detail}`);
  assert.deepEqual(ldOk.rt.leaks(0), [], "D357 正例应 0 泄漏");

  // 2) next/03 §8.6 #8 写检查点：活跃读借用期间调用 c.cb.take() 报 RUNTIME_BORROW_VIOLATION 且不破坏 c.cb
  const srcKb = `
struct Ctrl { cb: gc? fn() -> i64 }
impl Ctrl {
  fn read_and_clash(self, alias: gc Ctrl) -> i64 {
    val _t: gc? fn() -> i64 = alias.cb.take()
    return 0
  }
}
fn main() -> i64 {
  val f: gc fn() -> i64 = new gc fn() -> i64 { return 55 }
  val c: gc Ctrl = new gc Ctrl { cb: f }
  return c.read_and_clash(c)
}
`;
  const ldKb = compileChecked(srcKb, "d357_gc_fn_take_kb.jn", { gcAuditMode: "stress" });
  const oKb = run(ldKb, "main");
  assert.equal(oKb.kind, "fault", `D357-KB 冲突应报 fault，实得 ${oKb.kind}: ${oKb.detail}`);
  assert.equal(oKb.fault, "RUNTIME_BORROW_VIOLATION");
  assert.deepEqual(ldKb.rt.leaks(0), [], "D357-KB 应 0 泄漏");

  // 3) 失败关闭（--unchecked）：gc fn 调不存在方法或非位置右值 .take() 仍报 TypeConfusion
  const srcBad = `
fn bad_method() -> i64 {
  val f: gc fn() -> i64 = new gc fn() -> i64 { return 1 }
  return f.nope()
}
fn bad_rval_take() -> i64 {
  val _x: gc? fn() -> i64 = (new gc fn() -> i64 { return 1 }).take()
  return 0
}
`;
  const ldBad = compile(srcBad);
  assert.equal(run(ldBad, "bad_method").kind, "illtyped", "D357 未知方法应报 illtyped");
  assert.equal(run(ldBad, "bad_rval_take").kind, "illtyped", "D357 右值 .take() 应报 illtyped");
});

test("P-38 / D371（M6 撤回变异靶标）：视图 OwnExpr 统一走 rt.use（arena 守卫、as_mut_slice、[]T、str、纯视图结构体、own 形参、for own 与含 gc 视图结构体 stress）", () => {
  const src = `
struct Node { v: i64 }
struct ViewOnly { s: []i64 }
struct ViewGc { s: []i64, g: gc Node }

fn take_own_ms(own xs: mut []i64) -> i64 {
  xs[0] = 77
  return xs[0]
}

fn check_arena_guard_own() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(2, 10)
  var got: i64 = 0
  if true {
    val m: mut []i64 = s.get_mut()?
    if true {
      val k: mut []i64 = own m
      k[0] = 55
    }
    m[0] = 99
    got = m[0]
  }
  val r: []i64 = s.get()?
  return got + r[0]
}

fn check_vec_mut_slice_own_param() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val m: mut []i64 = v.as_mut_slice()
  val r1: i64 = take_own_ms(own m)
  return r1 + m[0]
}

fn check_ro_slice_and_str_own() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(11)
  val r: []i64 = v.as_slice()
  val r2: []i64 = own r
  val w: ViewOnly = ViewOnly { s: r }
  val w2: ViewOnly = own w
  val s: String = String.from_str("hello")
  val sv: str = s.as_str()
  val sv2: str = own sv
  return r[0] + r2[0] + w.s[0] + w2.s[0] + sv.len().as<i64>() + sv2.len().as<i64>()
}

fn check_for_own_view_arr() -> i64 {
  val s1: String = String.from_str("hi")
  val s2: String = String.from_str("ok!")
  val a: [2]str = [s1.as_str(), s2.as_str()]
  var acc: i64 = 0
  for own x in own a {
    acc = acc + x.len().as<i64>()
  }
  return acc + a[0].len().as<i64>()
}

fn check_view_gc_own() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(5)
  val n: gc Node = new gc Node { v: 40 }
  val vg: ViewGc = ViewGc { s: v.as_slice(), g: n }
  val vg2: ViewGc = own vg
  return vg2.g.v + vg2.s[0]
}
`;
  const cv = checkerVerdict({ id: "d371_view_own_noop", corpus: "spec_corpus", files: [{ name: "d371.jn", text: src }], knownGap: false });
  assert.equal(cv.verdict, "accepted", `D371 应通过静态检查（仅 W0203 警告），实际：${JSON.stringify(cv.codes)}`);
  const ld = load(parseSource(src, "d371.jn").inputs, 1_000_000, null, { gcAuditMode: "stress" });
  assert.equal(call(ld, "check_arena_guard_own"), 198n);
  assert.equal(run(ld, "check_arena_guard_own").kind, "pass");
  assert.equal(call(ld, "check_vec_mut_slice_own_param"), 154n);
  assert.equal(run(ld, "check_vec_mut_slice_own_param").kind, "pass");
  assert.equal(call(ld, "check_ro_slice_and_str_own"), 54n);
  assert.equal(run(ld, "check_ro_slice_and_str_own").kind, "pass");
  assert.equal(call(ld, "check_for_own_view_arr"), 7n);
  assert.equal(run(ld, "check_for_own_view_arr").kind, "pass");
  assert.equal(call(ld, "check_view_gc_own"), 45n);
  assert.equal(run(ld, "check_view_gc_own").kind, "pass");
  assert.deepEqual(ld.rt.leaks(0), [], "D371 视图 OwnExpr 全部路径应 0 泄漏");
});

test("P-38 / D371 返工（M6b / M6c 撤回变异靶标）：无 gc 程序统一走 PredIndex 谓词——H61/H63/H65 含 Vec 视图元组 own 零 DOUBLE_DROP、H60/H62 纯视图结构体 own、for own 与 H70 D371 arena 守卫原始形态", () => {
  const src = `
struct PureView { s: []i64 }

fn consume_pair(own t: (Vec<i64>, []i64)) -> i64 {
  return t.p0[0] + t.p1[0]
}

fn consume_opt_pair(own t: (Vec<i64>, []i64)?) -> i64 {
  if t is some(p) {
    return p.p0[0] + p.p1[0]
  }
  return 0
}

fn take_pure_view(own w: PureView) -> i64 {
  return w.s[0]
}

fn check_h61_tuple_own_param() -> i64 {
  var backing: Vec<i64> = Vec.new()
  backing.push(30)
  var owned_v: Vec<i64> = Vec.new()
  owned_v.push(12)
  val t: (Vec<i64>, []i64) = (own owned_v, backing.as_slice())
  return consume_pair(own t)
}

fn check_h63_tuple_local_own() -> i64 {
  var backing: Vec<i64> = Vec.new()
  backing.push(40)
  var owned_v: Vec<i64> = Vec.new()
  owned_v.push(2)
  val t: (Vec<i64>, []i64) = (own owned_v, backing.as_slice())
  val t2: (Vec<i64>, []i64) = own t
  return t2.p0[0] + t2.p1[0]
}

fn check_h65_nullable_tuple_own_param() -> i64 {
  var backing: Vec<i64> = Vec.new()
  backing.push(50)
  var owned_v: Vec<i64> = Vec.new()
  owned_v.push(7)
  val t: (Vec<i64>, []i64)? = (own owned_v, backing.as_slice())
  return consume_opt_pair(own t)
}

fn check_h60_h62_pure_view_struct_own() -> i64 {
  var backing: Vec<i64> = Vec.new()
  backing.push(19)
  val w: PureView = PureView { s: backing.as_slice() }
  val w2: PureView = own w
  val r1: i64 = take_pure_view(own w)
  return w.s[0] + w2.s[0] + r1
}

fn check_for_own_tuple_and_pure_view() -> i64 {
  var backing: Vec<i64> = Vec.new()
  backing.push(10)
  var v1: Vec<i64> = Vec.new()
  v1.push(1)
  var v2: Vec<i64> = Vec.new()
  v2.push(2)
  val arr: [2](Vec<i64>, []i64) = [(own v1, backing.as_slice()), (own v2, backing.as_slice())]
  var sum: i64 = 0
  for own item in own arr {
    sum = sum + item.p0[0] + item.p1[0]
  }
  val pvs: [2]PureView = [PureView { s: backing.as_slice() }, PureView { s: backing.as_slice() }]
  for own pv in own pvs {
    sum = sum + pv.s[0]
  }
  return sum + pvs[0].s[0]
}

fn check_h70_d371_arena_nongc() -> i64 ! ArenaError {
  val a: BumpArena = BumpArena.new(256)
  val s: arena(mut) []i64 = a.alloc_slice_fill(2, 10)
  var got: i64 = 0
  if true {
    val m: mut []i64 = s.get_mut()?
    if true {
      val k: mut []i64 = own m
      k[0] = 55
    }
    m[0] = 99
    got = m[0]
  }
  val r: []i64 = s.get()?
  return got + r[0] + r[1] + 45
}
`;
  const cv = checkerVerdict({ id: "d371_non_gc_pred_index", corpus: "spec_corpus", files: [{ name: "d371_non_gc.jn", text: src }], knownGap: false });
  assert.equal(cv.verdict, "accepted", `无 gc 视图/元组 own 正例应过检，实际：${JSON.stringify(cv.codes)}`);
  const ld = load(parseSource(src, "d371_non_gc.jn").inputs);
  assert.equal(ld.gcLower, undefined, "无 gc 语法程序不应触发 GC 降级（但仍须经 PredIndex 判定）");
  for (const [fnName, expect] of [
    ["check_h61_tuple_own_param", 42n],
    ["check_h63_tuple_local_own", 42n],
    ["check_h65_nullable_tuple_own_param", 57n],
    ["check_h60_h62_pure_view_struct_own", 57n],
    ["check_for_own_tuple_and_pure_view", 53n],
    ["check_h70_d371_arena_nongc", 253n],
  ] as const) {
    const out = run(ld, fnName);
    assert.equal(out.kind, "pass", `${fnName} 应 0 违例通过，实际：${out.kind} ${out.detail}`);
    assert.equal(call(ld, fnName), expect, `${fnName} 计算值不符`);
  }
  assert.deepEqual(ld.rt.leaks(0), [], "无 gc 程序 D371 返工回归应 0 泄漏");
});

test("P-38 Q16 / P38-2：split_at_mut 递归再拆与纯库包装、while 游标 O(1)、impl 优先级、fn[m] 栈闭包、多重降级与 driveEx 驱动零误报零泄漏", () => {
  const src = `
trait SliceTag {
  fn tag(self) -> i64
}

impl SliceTag for []i64 {
  fn tag(self) -> i64 { return 100 }
}

impl SliceTag for mut []i64 {
  fn tag(self) -> i64 { return 200 }
}

fn split_first_mut(m: mut []i64) -> (mut []i64, mut []i64)? {
  if m.len() == 0 { return null }
  val (h, t) = m.split_at_mut(1)
  return (h, t)
}

fn head_mut(s: mut []i64) -> mut []i64 {
  if s.len() == 0 { return s }
  return s.slice_mut(0, 1)
}

fn test_recursive_split_and_wrapper() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  v.push(3)
  v.push(4)
  if true {
    val m: mut []i64 = v.as_mut_slice()
    val (l, r) = m.split_at_mut(2)
    val (l1, l2) = l.split_at_mut(1)
    l1[0] = 10
    l2[0] = 20
    r[0] = 30
    r[1] = 40
  }
  if true {
    val m: mut []i64 = v.as_mut_slice()
    if split_first_mut(m) is some((h, t)) {
      h[0] = h[0] + 1
      t[0] = t[0] + 2
    }
  }
  return v[0] + v[1] + v[2] + v[3]
}

fn test_while_cursor_o1() -> i64 {
  var v: Vec<i64> = Vec.new()
  var i: i64 = 0
  while i < 16 {
    v.push(i)
    i = i + 1
  }
  var acc: i64 = 0
  if true {
    var cur: mut []i64 = v.as_mut_slice()
    while cur.len() > 0 {
      val (h, t) = cur.split_at_mut(1)
      h[0] = h[0] * 2
      acc = acc + h[0]
      cur = t
    }
  }
  return acc + v[15]
}

fn test_impl_priority_and_downgrade_and_closure() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(5)
  v.push(6)
  var total: i64 = 0
  if true {
    val m: mut []i64 = v.as_mut_slice()
    val ro: []i64 = m
    val ro2: []i64 = m
    total = total + ro.tag() + ro2[1]
  }
  if true {
    val m: mut []i64 = v.as_mut_slice()
    total = total + m.tag()
  }
  if true {
    val m: mut []i64 = v.as_mut_slice()
    val cb: fn() -> void = fn[m]() -> void {
      m[0] = m[0] + 10
    }
    cb()
    cb()
  }
  if true {
    val m: mut []i64 = v.as_mut_slice()
    for x in m {
      total = total + x
    }
    m[0] = m[0] + 1
  }
  return total + v[0]
}
`;
  const cv = checkerVerdict({ id: "p38_2_exec_matrix", corpus: "spec_corpus", files: [{ name: "p38_2_exec.jn", text: src }], knownGap: false });
  assert.equal(cv.verdict, "accepted", `P38-2 正例集应零诊断通过，实际：${JSON.stringify(cv.codes)}`);
  const ld = load(parseSource(src, "p38_2_exec.jn").inputs);
  assert.equal(run(ld, "test_recursive_split_and_wrapper").kind, "pass");
  assert.equal(call(ld, "test_recursive_split_and_wrapper"), 103n);
  assert.equal(run(ld, "test_while_cursor_o1").kind, "pass");
  assert.equal(call(ld, "test_while_cursor_o1"), 270n);
  assert.equal(run(ld, "test_impl_priority_and_downgrade_and_closure").kind, "pass");
  // ro.tag(100) + ro2[1](6) + m.tag(200) + for(25+6=31) + v[0](26) = 363
  assert.equal(call(ld, "test_impl_priority_and_downgrade_and_closure"), 363n);

  // driveEx 驱动返回 mut []i64 的自由函数（验证内层作用域先释放 rCell 再 probe args，不误报 EXCLUSIVE_VIOLATION）
  const parsed = parseSource(src, "p38_2_exec.jn");
  const decls = collectDecls(parsed.inputs.map((x) => x.ast));
  const headDecl = decls.fns.get("head_mut");
  assert.ok(headDecl !== undefined);
  for (let variant = 0; variant < 4; variant++) {
    const out = drive(ld, headDecl, decls, variant);
    assert.equal(out.kind, "pass", `head_mut variant=${variant} 驱动应 pass，实得 ${out.kind}: ${out.detail}`);
  }
  assert.equal(ld.rt.leakedExclusiveTags(0), 0, "P38-2 端到端测试结束后独占标签须 0 泄漏");
  assert.deepEqual(ld.rt.leaks(0), []);
});

test("P-38 Q16 / P38-2（--unchecked 绕检）：fn[m] 栈闭包存活期外层访问、mut dyn 绕检写与故障拆除复借", () => {
  const src = `
trait MutBox {
  fn inc(mut self) -> i64
}
struct Counter { x: i64 }
impl MutBox for Counter {
  fn inc(mut self) -> i64 {
    self.x = self.x + 1
    return self.x
  }
}

fn bypass_closure_outer_write() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val cb: fn() -> void = fn[m]() -> void { m[0] = 10 }
  m[0] = 20
  cb()
  return m[0]
}

fn bypass_mut_dyn_host_write() -> i64 {
  var c: Counter = Counter { x: 1 }
  val d: mut dyn MutBox = c
  c.x = 99
  return d.inc()
}

fn ok_fault_in_inner_and_reborrow() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  return m[9]
}
`;
  const ld = compile(src, "p38_2_bypass.jn");
  for (const fnName of ["bypass_closure_outer_write", "bypass_mut_dyn_host_write"]) {
    const out = run(ld, fnName);
    assert.equal(out.kind, "fault", `${fnName} 应报 fault，实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "EXCLUSIVE_VIOLATION", `${fnName} 应报 EXCLUSIVE_VIOLATION，实得 ${out.fault}`);
  }
  const fOut = run(ld, "ok_fault_in_inner_and_reborrow");
  assert.equal(fOut.kind, "fault", `越界应报 fault，实得 ${fOut.kind}: ${fOut.detail}`);
  assert.equal(fOut.fault, "INDEX_OUT_OF_BOUNDS");
  assert.equal(ld.rt.leakedExclusiveTags(0), 0, "故障拆除后独占标签须 0 泄漏");
});

test("P-38 Q16 返工锁死：F01–F10 与 K02 临时独占标签借用区间对齐（零误报、精确返回值、0 泄漏）", () => {
  const cases: { name: string; src: string; want: bigint }[] = [
    {
      name: "F01_once_e_plus_e_bump",
      want: 15n,
      src: `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn once(d: mut dyn Bump) -> i64 { return d.bump(2) }
pub fn good() -> i64 { var c: C = C { x: 5 }; val e: mut dyn Bump = c; return once(e) + e.bump(1) }
`,
    },
    {
      name: "F02_once_e_plus_once_e",
      want: 16n,
      src: `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn once(d: mut dyn Bump) -> i64 { return d.bump(2) }
pub fn good() -> i64 { var c: C = C { x: 5 }; val e: mut dyn Bump = c; return once(e) + once(e) }
`,
    },
    {
      name: "F03_cx_assign_once_mut_c",
      want: 17n,
      src: `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn once(d: mut dyn Bump) -> i64 { return d.bump(2) }
pub fn good() -> i64 { var c: C = C { x: 5 }; c.x = once(mut c) + 10; return c.x }
`,
    },
    {
      name: "F04_once_mut_c_plus_cx",
      want: 14n,
      src: `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn once(d: mut dyn Bump) -> i64 { return d.bump(2) }
pub fn good() -> i64 { var c: C = C { x: 5 }; val r: i64 = once(mut c) + c.x; return r }
`,
    },
    {
      name: "F05_m0_assign_show_m",
      want: 6n,
      src: `
trait Show { fn first(self) -> i64 }
impl Show for mut []i64 { fn first(self) -> i64 { return self[0] } }
fn show(d: dyn Show) -> i64 { return d.first() }
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(5); val m: mut []i64 = v.as_mut_slice(); m[0] = show(m) + 1; return m[0] }
`,
    },
    {
      name: "F06_keep_m_idx_plus_m_idx",
      want: 8n,
      src: `
fn keep(m: mut []i64) -> mut []i64 { return m }
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(4); val m: mut []i64 = v.as_mut_slice(); return keep(m)[0] + m[0] }
`,
    },
    {
      name: "F07_as_mut_slice_idx_plus_v_idx",
      want: 8n,
      src: `
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(4); return v.as_mut_slice()[0] + v[0] }
`,
    },
    {
      name: "F08_first_as_mut_slice_plus_v_idx",
      want: 9n,
      src: `
fn first(m: mut []i64) -> i64 { return m[0] }
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(4); val x: i64 = first(v.as_mut_slice()) + v[0]; return x + v.len() }
`,
    },
    {
      name: "F09_if_first_as_mut_slice_body_push",
      want: 2n,
      src: `
fn first(m: mut []i64) -> i64 { m[0] = m[0] + 1; return m[0] }
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(4); if first(v.as_mut_slice()) > 0 { v.push(1) }; return v.len() }
`,
    },
    {
      name: "F10_if_as_mut_slice_len_body_push",
      want: 3n,
      src: `
pub fn good() -> i64 { var v: Vec<i64> = Vec.new(); v.push(4); v.push(5); if v.as_mut_slice().len() > 1 { v.push(1) }; return v.len() }
`,
    },
    {
      name: "K02_mutdyn_full",
      want: BigInt((13 + 17 + 17) * 10000 + 117 * 10 + 16 + 8000 + 2),
      src: `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
impl Bump for mut []i64 {
  fn bump(mut self, k: i64) -> i64 { self[0] = self[0] + k; return self[0] }
  fn peek(self) -> i64 { return self[0] }
}
fn twice(d: mut dyn Bump) -> i64 { d.bump(1); return d.bump(2) }
pub fn good() -> i64 {
  var c: C = C { x: 10 }
  var r: i64 = 0
  if true {
    val d: mut dyn Bump = c
    r = twice(d)
    r = r + d.bump(4) + d.peek()
  }
  c.x = c.x + 100
  var v: Vec<i64> = Vec.new()
  v.push(5)
  var s: i64 = 0
  if true {
    var m: mut []i64 = v.as_mut_slice()
    val e: mut dyn Bump = m
    s = twice(e) + e.peek()
  }
  v.push(1)
  return r * 10000 + c.x * 10 + s + v[0] * 1000 + v.len()
}
`,
    },
  ];
  for (const tc of cases) {
    const ld = compileChecked(tc.src, `${tc.name}.jn`);
    const out = run(ld, "good");
    assert.equal(out.kind, "pass", `${tc.name} 应 pass，实得 ${out.kind}: ${out.detail}`);
    assert.equal(call(ld, "good"), tc.want, `${tc.name} 返回值不符`);
    assert.equal(ld.rt.leakedExclusiveTags(0), 0, `${tc.name} 退出后应 0 独占标签泄漏`);
  }
});

test("P-38 Q16 返工锁死：K04 模块限定（a.keep(m)[0]+m[1]、a.poke(mut c)+c.x）与同类变体（match/if is/guard/.len()/操作数与赋值）", () => {
  // 1) K04 多模块限定正例（check 零诊断 + run pass + 精确返回值 1008）
  const dir = mkdtempSync(join(tmpdir(), "jenny-p38-k04-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writeFileSync(
      join(dir, "a.jni"),
      "```jenny_decl\nmodule case.a\npub trait Bump { fn bump(mut self, k: i64) -> i64 }\npub struct Cnt { pub x: i64 }\nimpl Bump for Cnt { fn bump(mut self, k: i64) -> i64 }\npub fn keep(m: mut []i64) -> mut []i64\npub fn fill(m: mut []i64, x: i64)\npub fn poke(d: mut dyn Bump) -> i64\n```\n",
    );
    writeFileSync(
      join(dir, "a.jn"),
      `module case.a
impl Bump for Cnt { fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x } }
pub fn keep(m: mut []i64) -> mut []i64 { return m.slice_mut(0, 1) }
pub fn fill(m: mut []i64, x: i64) { var i: i64 = 0; while i < m.len() { m[i] = x; i = i + 1 } }
pub fn poke(d: mut dyn Bump) -> i64 { return d.bump(3) }
`,
    );
    const casePath = join(dir, "case.jn");
    writeFileSync(
      casePath,
      `module case
import case.a
fn good() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  val m: mut []i64 = v.as_mut_slice()
  a.fill(m, 5)
  val s: i64 = a.keep(m)[0] + m[1]
  var c: a.Cnt = a.Cnt { x: 1 }
  val p: i64 = a.poke(mut c) + c.x
  return s * 100 + p
}
test "k04" { assert(good() == 1008) }
`,
    );
    const jennyBin = join(dirname(fileURLToPath(import.meta.url)), "../../src/jenny.ts");
    const ck = spawnSync(process.execPath, [jennyBin, "check", casePath], { encoding: "utf8" });
    assert.equal(ck.status, 0, `K04 check 应零诊断，实得：\n${ck.stdout}\n${ck.stderr}`);
    const rn = spawnSync(process.execPath, [jennyBin, "run", casePath], { encoding: "utf8" });
    assert.equal(rn.status, 0, `K04 run 应 pass，实得：\n${rn.stdout}\n${rn.stderr}`);
    assert.match(rn.stdout, /通过 1，未通过 0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // 2) 同类控制流与表达式变体（match 被匹配表达式、if … is、guard、.len()、逆序操作数、赋值/复合赋值、元组、多实参、重借链）
  const variantsSrc = `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn keep(m: mut []i64) -> mut []i64 { return m }
fn first(m: mut []i64) -> i64 { return m[0] }
fn opt_first(m: mut []i64) -> i64? { if m.len() == 0 { return null }; return m[0] }
fn opt_slice(m: mut []i64, take_it: bool) -> mut []? i64 { if take_it { return m }; return null }
fn add2(a: i64, b: i64) -> i64 { return a + b }
fn id_dyn(d: mut dyn Bump) -> mut dyn Bump { return d }
fn once(d: mut dyn Bump) -> i64 { return d.bump(2) }

pub fn test_match_scrutinees() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(4)
  v.push(5)
  var acc: i64 = 0
  match v.as_mut_slice()[0] {
    4 -> { v.push(6); acc = acc + 10 }
    _ -> { acc = acc + 1 }
  }
  match first(v.as_mut_slice()) {
    4 -> { v.push(7); acc = acc + 20 }
    _ -> {}
  }
  match v.as_mut_slice().len() {
    4 -> { v.push(8); acc = acc + 30 }
    _ -> {}
  }
  match opt_slice(v.as_mut_slice(), false) {
    some(m) -> { m[0] = 99 }
    null -> { v.push(9); acc = acc + 40 }
  }
  match opt_slice(v.as_mut_slice(), true) {
    some(m) -> { m[0] = 11; acc = acc + m[0] }
    null -> {}
  }
  return acc * 100 + v.len() * 10 + v[0]
}

pub fn test_if_is_and_guard() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(3)
  if opt_first(v.as_mut_slice()) is some(x) {
    v.push(x + 1)
  }
  if opt_slice(v.as_mut_slice(), false) is some(m) {
    m[0] = 99
  } else {
    v.push(5)
  }
  if opt_slice(v.as_mut_slice(), true) is some(_) {
    v.push(6)
  }
  if opt_slice(v.as_mut_slice(), true) is some(m) {
    m[0] = 10
  }
  guard first(v.as_mut_slice()) > 0 else {
    v.push(99)
    return 0
  }
  v.push(7)
  return v.len() * 100 + v[0]
}

pub fn test_len_and_sibling_ops() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(4)
  v.push(5)
  val a: i64 = v.as_mut_slice().len() + v[0]
  val b: i64 = v[0] + v.as_mut_slice()[0]
  val c1: i64 = v.as_mut_slice().slice_mut(0, 1)[0] + v[1]
  v[0] = v.as_mut_slice()[1]
  v[0] += v.as_mut_slice()[0]
  val tup: (i64, i64) = (v.as_mut_slice()[0], v[1])
  val d: i64 = add2(v.as_mut_slice()[0], v[1])
  val e: i64 = (-v.as_mut_slice()[0]) + v[0]
  val f: i64 = (v.as_mut_slice()[0].as<i32>() + v[1].as<i32>()).as<i64>()
  var km: i64 = 0
  if true {
    val m: mut []i64 = v.as_mut_slice()
    km = keep(m).len() + m[0]
  }
  var cnt: C = C { x: 2 }
  val g1: i64 = id_dyn(mut cnt).peek() + cnt.x
  val g2: i64 = once(id_dyn(mut cnt)) + cnt.x
  return a + b + c1 + tup.p0 + tup.p1 + d + e + f + km + g1 + g2
}
`;
  const ld = compileChecked(variantsSrc, "p38_2_rework_variants.jn");
  const expected: [string, bigint][] = [
    ["test_match_scrutinees", 11171n], // acc=111, len=6, v[0]=11 -> 11100 + 60 + 11 = 11171
    ["test_if_is_and_guard", 510n],    // len=5, v[0]=10 -> 510
    ["test_len_and_sibling_ops", BigInt(6 + 8 + 9 + 10 + 5 + 15 + 0 + 15 + 12 + 4 + 8)],
  ];
  for (const [fnName, want] of expected) {
    const out = run(ld, fnName);
    assert.equal(out.kind, "pass", `${fnName} 应 pass，实得 ${out.kind}: ${out.detail}`);
    assert.equal(call(ld, fnName), want, `${fnName} 返回值不符`);
    assert.equal(ld.rt.leakedExclusiveTags(0), 0, `${fnName} 退出后应 0 独占标签泄漏`);
  }
});

test("P-38 Q16 返工防退化与 V1 靶标：B02 只读降级写入、返回重借保活与同调用双独占绕检均须报 EXCLUSIVE_VIOLATION", () => {
  const bypassSrc = `
trait Bump { fn bump(mut self, k: i64) -> i64; fn peek(self) -> i64 }
struct C { x: i64 }
impl Bump for C {
  fn bump(mut self, k: i64) -> i64 { self.x = self.x + k; return self.x }
  fn peek(self) -> i64 { return self.x }
}
fn keep(m: mut []i64) -> mut []i64 { return m }
fn id_dyn(d: mut dyn Bump) -> mut dyn Bump { return d }
fn two(a: mut []i64, b: mut []i64) -> i64 { a[0] = 1; b[0] = 2; return a[0] }

pub fn b_ro_view_write() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val r: []i64 = m
  r[0] = 5
  return m[0]
}

pub fn b_keep_ret_protects_host() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: mut []i64 = keep(v.as_mut_slice())
  v.push(2)
  return s[0]
}

pub fn b_id_dyn_ret_protects_host() -> i64 {
  var c: C = C { x: 1 }
  val d: mut dyn Bump = id_dyn(mut c)
  val k: i64 = c.x
  return d.bump(k)
}

pub fn b_same_call_double_mut_slice() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  return two(v.as_mut_slice(), v.as_mut_slice())
}
`;
  const ld = compile(bypassSrc, "p38_2_rework_bypass.jn");
  for (const fnName of [
    "b_ro_view_write",
    "b_keep_ret_protects_host",
    "b_id_dyn_ret_protects_host",
    "b_same_call_double_mut_slice",
  ]) {
    const out = run(ld, fnName);
    assert.equal(out.kind, "fault", `${fnName} 应报 fault，实得 ${out.kind}: ${out.detail}`);
    assert.equal(out.fault, "EXCLUSIVE_VIOLATION", `${fnName} 应报 EXCLUSIVE_VIOLATION，实得 ${out.fault}`);
    assert.equal(ld.rt.leakedExclusiveTags(0), 0, `${fnName} 故障拆除后应 0 独占标签泄漏`);
  }
});

// ============================================================================
// Wave 3 收官清障回归：D372～D379（T-20261204-wave3-final-red-majors）
// ============================================================================

test("D372：gc? T / gc? fn .take() 12 格全矩阵 + 嵌套普通结构/元组/数组（stress 审计）与 --unchecked gcEnterMethodGuard 3 分支锁", () => {
  const ld = compileChecked(`
struct Node { v: i64 }
struct PlainFn { cb: gc? fn() -> i64 }
struct GcFnHost { cb: gc? fn() -> i64 }
struct PlainNode { n: gc? Node }
struct GcNodeHost { n: gc? Node }
struct OuterPlain { inner: PlainFn }

fn local_fn_some() -> i64 {
  var f: gc? fn() -> i64 = new gc fn() -> i64 { return 3 }
  val t: gc? fn() -> i64 = f.take()
  val a: i64 = if t != null { t() } else { -1 }
  val b: i64 = if f != null { 100 } else { 10 }
  return a + b
}
fn local_fn_null() -> i64 {
  var f: gc? fn() -> i64 = null
  val t: gc? fn() -> i64 = f.take()
  return if t == null { 1 } else { 0 }
}
fn plain_fn_some() -> i64 {
  var p: PlainFn = PlainFn { cb: new gc fn() -> i64 { return 4 } }
  val t: gc? fn() -> i64 = p.cb.take()
  val a: i64 = if t != null { t() } else { -1 }
  val b: i64 = if p.cb != null { 100 } else { 10 }
  return a + b
}
fn plain_fn_null() -> i64 {
  var p: PlainFn = PlainFn { cb: null }
  val t: gc? fn() -> i64 = p.cb.take()
  return if t == null { 2 } else { 0 }
}
fn gc_fn_some() -> i64 {
  val c: gc GcFnHost = new gc GcFnHost { cb: new gc fn() -> i64 { return 5 } }
  val t: gc? fn() -> i64 = c.cb.take()
  val a: i64 = if t != null { t() } else { -1 }
  val b: i64 = if c.cb != null { 100 } else { 10 }
  return a + b
}
fn gc_fn_null() -> i64 {
  val c: gc GcFnHost = new gc GcFnHost { cb: null }
  val t: gc? fn() -> i64 = c.cb.take()
  return if t == null { 3 } else { 0 }
}
fn local_node_some() -> i64 {
  var f: gc? Node = new gc Node { v: 6 }
  val t: gc? Node = f.take()
  val a: i64 = if t != null { t.v } else { -1 }
  val b: i64 = if f != null { 100 } else { 10 }
  return a + b
}
fn local_node_null() -> i64 {
  var f: gc? Node = null
  val t: gc? Node = f.take()
  return if t == null { 4 } else { 0 }
}
fn plain_node_some() -> i64 {
  var p: PlainNode = PlainNode { n: new gc Node { v: 7 } }
  val t: gc? Node = p.n.take()
  val a: i64 = if t != null { t.v } else { -1 }
  val b: i64 = if p.n != null { 100 } else { 10 }
  return a + b
}
fn plain_node_null() -> i64 {
  var p: PlainNode = PlainNode { n: null }
  val t: gc? Node = p.n.take()
  return if t == null { 5 } else { 0 }
}
fn gc_node_some() -> i64 {
  val c: gc GcNodeHost = new gc GcNodeHost { n: new gc Node { v: 8 } }
  val t: gc? Node = c.n.take()
  val a: i64 = if t != null { t.v } else { -1 }
  val b: i64 = if c.n != null { 100 } else { 10 }
  return a + b
}
fn gc_node_null() -> i64 {
  val c: gc GcNodeHost = new gc GcNodeHost { n: null }
  val t: gc? Node = c.n.take()
  return if t == null { 6 } else { 0 }
}
fn nested_tuple_array_take() -> i64 {
  var o: OuterPlain = OuterPlain { inner: PlainFn { cb: new gc fn() -> i64 { return 9 } } }
  val t1: gc? fn() -> i64 = o.inner.cb.take()
  var tup: (gc? Node, i64) = (new gc Node { v: 11 }, 1)
  val t2: gc? Node = tup.p0.take()
  var arr: [1]gc? Node = [new gc Node { v: 12 }]
  val t3: gc? Node = arr[0].take()
  val a: i64 = if t1 != null { t1() } else { -100 }
  val b: i64 = if t2 != null { t2.v } else { -100 }
  val c: i64 = if t3 != null { t3.v } else { -100 }
  val z: i64 = if o.inner.cb == null && tup.p0 == null && arr[0] == null { 1 } else { 0 }
  return a + b + c + z
}
`, "d372_gc_nullable_take.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(ld, "local_fn_some"), 13n);
  assert.equal(runInt(ld, "local_fn_null"), 1n);
  assert.equal(runInt(ld, "plain_fn_some"), 14n);
  assert.equal(runInt(ld, "plain_fn_null"), 2n);
  assert.equal(runInt(ld, "gc_fn_some"), 15n);
  assert.equal(runInt(ld, "gc_fn_null"), 3n);
  assert.equal(runInt(ld, "local_node_some"), 16n);
  assert.equal(runInt(ld, "local_node_null"), 4n);
  assert.equal(runInt(ld, "plain_node_some"), 17n);
  assert.equal(runInt(ld, "plain_node_null"), 5n);
  assert.equal(runInt(ld, "gc_node_some"), 18n);
  assert.equal(runInt(ld, "gc_node_null"), 6n);
  assert.equal(runInt(ld, "nested_tuple_array_take"), 33n);

  // --unchecked 豁免：故意绕过泛型约束检查，直接测试 jrt gcEnterMethodGuard 的 3 处 take→Reserve 动态兜底分支
  // （分支 1：v0 === null；分支 2：isGcRef(v0) && v0.obj.isFn；分支 3：通用 rec 兜底）
  const ldDyn = compile(`
struct Node { v: i64 }
struct BoxG<T> { slot: T }
fn dyn_take<T>(g: gc BoxG<T>) -> T {
  return g.slot.take()
}
fn hit_gc_fn() -> i64 {
  val g: gc BoxG<gc? fn() -> i64> = new gc BoxG<gc? fn() -> i64> { slot: new gc fn() -> i64 { return 21 } }
  val t: gc? fn() -> i64 = dyn_take(g)
  return if t != null && g.slot == null { t() } else { -1 }
}
fn hit_null() -> i64 {
  val g: gc BoxG<gc? fn() -> i64> = new gc BoxG<gc? fn() -> i64> { slot: null }
  val t: gc? fn() -> i64 = dyn_take(g)
  return if t == null && g.slot == null { 22 } else { -1 }
}
fn hit_node() -> i64 {
  val g: gc BoxG<gc? Node> = new gc BoxG<gc? Node> { slot: new gc Node { v: 23 } }
  val t: gc? Node = dyn_take(g)
  return if t != null && g.slot == null { t.v } else { -1 }
}
`, "d372_unchecked_dyn_guard.jn");
  assert.ok(ldDyn.code.includes("rt.gcEnterMethodGuard("), "动态泛型 .take() 必须生成 gcEnterMethodGuard 调用");
  for (const fnName of ["hit_gc_fn", "hit_null", "hit_node"] as const) {
    const o = run(ldDyn, fnName);
    // 三个分支都必须成功越过 gcEnterMethodGuard（若撤回 jrt.ts 中任一 take→Reserve 分支，会提前在 gcEnterMethodGuard 报 null/gc fn/未找到方法）
    assert.equal(o.kind, "illtyped", `${fnName} 应越过 gcEnterMethodGuard 并在无约束泛型派发处停止，实得 ${o.kind}: ${o.detail}`);
    assert.match(o.detail, /类型形参 T 的约束不含方法 take/, `${fnName} 被 gcEnterMethodGuard 误拒：${o.detail}`);
    assert.equal(/gcEnterMethodGuard|null 上未定义方法|gc fn 上没有内建方法/.test(o.detail), false, `${fnName} 不得在 gcEnterMethodGuard 报错：${o.detail}`);
  }
});

test("D373：while 模式匹配条件临时宿主寿命（含绑定延寿 + 无绑定立即析构 + break/continue/嵌套标签/return/raise/?/故障拆除）", () => {
  const ld = compileChecked(`
error Boom { Fail }
struct Res { p: heap i64, n: i64 }
struct View { v: []i64 }
struct Hook { p: heap i64 }
impl Hook {
  pub fn drop(own self) -> void {
    val _x: i64 = *self.p
  }
}
fn mk(n: i64) -> Res { return Res { p: new heap i64 { n }, n: n } }
fn mk_opt(n: i64) -> Res? {
  if n <= 0 { return null }
  return mk(n)
}
fn peek(r: Res) -> i64 { return *r.p }
fn one() -> i64 { return 1 }
fn mk_view(v: Vec<i64>) -> View? {
  if v.len() > 2 { return null }
  return View { v: v.as_slice() }
}
fn mk_hook_opt(k: i64) -> Hook? {
  if k <= 0 { return null }
  return Hook { p: new heap i64 { k } }
}
fn may_fail(flag: bool) -> i64 ! Boom {
  if flag { raise Boom.Fail }
  return 5
}

fn w_borrow_and_continue() -> i64 {
  var k: i64 = 3
  var sum: i64 = 0
  while mk_opt(k) is some(a) {
    k = k - 1
    if k == 1 {
      sum = sum + 100
      continue
    }
    sum = sum + peek(a)
  }
  return sum
}
fn w_own_and_break() -> i64 {
  var k: i64 = 3
  var sum: i64 = 0
  while mk_opt(k) is some(own a) {
    k = k - 1
    sum = sum + peek(a)
    if k == 1 { break }
  }
  return sum
}
fn w_and_chain() -> i64 {
  var k: i64 = 2
  var sum: i64 = 0
  while k > 0 && (mk(k * 10), one()) is (a, _) {
    k = k - 1
    sum = sum + peek(a)
  }
  return sum
}
fn w_no_bind_hook_drops_before_body() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  var rounds: i64 = 0
  while mk_view(v) is some(_) {
    v.push(2)
    rounds = rounds + 1
  }
  var k: i64 = 2
  while mk_hook_opt(k) is some(_) {
    k = k - 1
  }
  return rounds * 10 + v.len().as<i64>()
}
fn w_nested_labeled_break_continue() -> i64 {
  var i: i64 = 3
  var acc: i64 = 0
  :outer while mk_opt(i) is some(a) {
    i = i - 1
    var j: i64 = 2
    while mk_opt(j) is some(b) {
      j = j - 1
      acc = acc + peek(a) * 10 + peek(b)
      if i == 1 { continue :outer }
      if i == 0 { break :outer }
    }
  }
  return acc
}
fn w_early_return() -> i64 {
  while mk_opt(42) is some(a) {
    return peek(a)
  }
  return 0
}
fn w_propagate_err() -> i64 ! Boom {
  while mk_opt(7) is some(a) {
    val _x: i64 = may_fail(true)?
    return peek(a)
  }
  return 0
}
fn w_catch_err() -> i64 {
  val r: i64 = w_propagate_err() catch _ { 99 }
  return r
}
fn w_fault_teardown() -> i64 {
  val z: i64 = 0
  while mk_opt(42) is some(a) {
    return peek(a) / z
  }
  return 0
}
`, "d373_while_is_temp.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(ld, "w_borrow_and_continue"), 104n);
  assert.equal(runInt(ld, "w_own_and_break"), 5n);
  assert.equal(runInt(ld, "w_and_chain"), 30n);
  assert.equal(runInt(ld, "w_no_bind_hook_drops_before_body"), 23n);
  assert.equal(runInt(ld, "w_nested_labeled_break_continue"), 32n + 31n + 22n + 12n);
  assert.equal(runInt(ld, "w_early_return"), 42n);
  assert.equal(runInt(ld, "w_catch_err"), 99n);
  assertFault(ld, "w_fault_teardown", "DIVIDE_BY_ZERO");
  assert.deepEqual(ld.rt.leaks(0), [], "D373 故障拆除后必须 0 泄漏");
});

test("D374：OptChainExpr 临时宿主托管 + Q1 方案 A2 多跳 UniqueMove 中间段无拷贝下钻（含 gc 宿主）", () => {
  const ld = compileChecked(`
struct Res { p: heap i64, n: i64, s: String }
struct Wrap { r: Res, opt: Res?, n: i64 }
struct GcHost { w: Wrap? }
fn mk(n: i64) -> Res { return Res { p: new heap i64 { n * 10 }, n: n, s: String.from_str("hi") } }
fn mk_wrap(ok: bool) -> Wrap? {
  if !ok { return null }
  return Wrap { r: mk(7), opt: mk(8), n: 9 }
}
fn run_optchains() -> i64 {
  val w: Wrap? = Wrap { r: mk(3), opt: mk(4), n: 5 }
  val w_null: Wrap? = null
  val w_inner_null: Wrap? = Wrap { r: mk(6), opt: null, n: 1 }
  val a: i64 = mk_wrap(true)?.n ?? -1
  val b: i64 = mk_wrap(false)?.n ?? 100
  val c: i64 = w?.r?.n ?? -1
  val d: i64 = mk_wrap(true)?.r?.n ?? -1
  val e: i64 = w_null?.r?.n ?? 200
  val f: i64 = w_inner_null?.opt?.n ?? 300
  val g: gc GcHost = new gc GcHost { w: Wrap { r: mk(11), opt: null, n: 12 } }
  val h: i64 = g.w?.r?.n ?? -1
  return a + b + c + d + e + f + h
}
`, "d374_optchain_a2.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(ld, "run_optchains"), 9n + 100n + 3n + 7n + 200n + 300n + 11n);
});

test("D375：带初值 own 捕获（heap fn / gc fn / 局部 / *p 拆盒 / 右值 / SharedValue 字段，stress 审计零泄漏零悬根）", () => {
  const ld = compileChecked(`
struct Res { p: heap i64 }
struct Node { v: i64 }
struct BoxS { s: String }
fn mk(n: i64) -> Res { return Res { p: new heap i64 { n } } }
fn peek(r: Res) -> i64 { return *r.p }
fn run_d375() -> i64 {
  val r1: Res = mk(10)
  val f1: heap fn() -> i64 = new heap fn[own x = r1]() -> i64 { return peek(x) }
  val hp: heap Res = new heap Res { p: new heap i64 { 20 } }
  val f2: heap fn() -> i64 = new heap fn[own x = *hp]() -> i64 { return peek(x) }
  val f3: heap fn() -> i64 = new heap fn[own x = mk(30)]() -> i64 { return peek(x) }
  val bs: BoxS = BoxS { s: String.from_str("abcd") }
  val f4: heap fn() -> i64 = new heap fn[own x = bs.s]() -> i64 { return x.len().as<i64>() }
  val g1: gc Node = new gc Node { v: 40 }
  val g2: gc Node = new gc Node { v: 50 }
  val f5: gc fn() -> i64 = new gc fn[own a = g1, own b = new gc Node { v: g2.v }]() -> i64 { return a.v + b.v }
  return f1() + f2() + f3() + f4() + bs.s.len().as<i64>() + f5()
}
`, "d375_closure_own_init.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(ld, "run_d375"), 10n + 20n + 30n + 4n + 4n + 90n);
});

test("D377：被拒程序 make_cb(own c) 走 fuzz 同路径 stress 零审计缺陷 + 合法 own gc 形参转交 stress 通过", () => {
  const rejSrc = `
struct Ctrl { on_ev: gc? fn() -> void = null }
fn make_cb<T: SharedValue>(c: T) -> gc fn() -> void {
  return new gc fn[copy c]() -> void { return }
}
fn wire(c: gc Ctrl) -> void {
  c.on_ev = make_cb(own c)
}
`;
  const cv = checkerVerdict({
    id: "d377_rej.jn",
    corpus: "spec_corpus",
    files: [{ name: "d377_rej.jn", text: rejSrc }],
    knownGap: false,
  });
  assert.equal(cv.verdict, "rejected", "D377 必须被静态检查器拒绝");
  assert.ok(cv.codes.some((c) => c.startsWith("E0211")), `D377 应报 E0211，实得 ${cv.codes.join(", ")}`);
  // --unchecked / fuzz 同路径豁免：验证被拒程序送进 jrt stress 审计时不触发 STALE_COMPOSITE_NOT_CLEARED
  const ldRej = load(cv.asts.map((ast) => ({ file: ast.span.file, ast })), 50_000, null, { gcAuditMode: "stress" });
  const decls = collectDecls(cv.asts);
  const wireDecl = decls.fns.get("wire");
  assert.ok(wireDecl !== undefined, "应找到 wire 声明");
  const outRej = drive(ldRej, wireDecl, decls, 0);
  assert.equal(isGcAuditViolation(outRej), false, `D377 不得触发 GC 审计违例，实得 ${outRej.kind}: ${outRej.detail}`);

  const okLd = compileChecked(`
struct Ctrl { on_ev: gc? fn() -> void = null, v: i64 }
fn make_cb_own<T: SharedValue>(own c: T) -> gc fn() -> void {
  return new gc fn[copy c]() -> void { return }
}
fn forward_own(own c: gc Ctrl) -> i64 {
  val v: i64 = c.v
  val _cb: gc fn() -> void = make_cb_own(own c)
  return v
}
fn run_ok() -> i64 {
  val c: gc Ctrl = new gc Ctrl { on_ev: null, v: 77 }
  return forward_own(own c)
}
`, "d377_ok_own_gc.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(okLd, "run_ok"), 77n);
});

test("D378：E0106 / E0202 诊断文案与修复建议不再推荐不存在的裸块 { ... }", () => {
  const srcE0106 = `
fn bad_excl() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val n: isize = v.len()
  return m[0] + n.as<i64>()
}
`;
  const srcE0202 = `
fn bad_freeze() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s: []i64 = v.as_slice()
  v.push(2)
  return s[0]
}
`;
  const tmpDir = mkdtempSync(join(tmpdir(), "jenny-d378-"));
  try {
    for (const [name, src] of [["E0106", srcE0106], ["E0202", srcE0202]] as const) {
      const fp = join(tmpDir, `${name.toLowerCase()}_d378.jn`);
      writeFileSync(fp, src, "utf8");
      const r = frontendRun(fp, true, false);
      const diags = r.current.segs.flatMap((s) => s.diagnostics).filter((d) => (d.code ?? "").startsWith(name));
      assert.ok(diags.length > 0, `${name} 探针应触发对应诊断`);
      for (const d of diags) {
        assert.equal(d.message.includes("放入内层块"), false, `${name} 消息不应含“放入内层块”：${d.message}`);
        assert.equal(d.message.includes("{ ... }"), false, `${name} 消息不应含裸块 { ... }：${d.message}`);
        assert.equal((d.fixRecipe ?? "").includes("放入内层块"), false, `${name} 修复建议不应含“放入内层块”：${d.fixRecipe}`);
        assert.equal((d.fixRecipe ?? "").includes("{ ... }"), false, `${name} 修复建议不应含裸块 { ... }：${d.fixRecipe}`);
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("D379：非 drop 钩子内 SharedValue 投影 own（结构/元组/定长数组/Vec/gc字段/非 drop own self）保留宿主 Alive + drop 钩子 own self.s 对照", () => {
  const ld = compileChecked(`
struct BoxS { s: String }
struct DropBoxS { s: String }
struct Ctrl { on_ev: gc? fn() -> void = null, v: i64 }
struct WrapGc { c: gc Ctrl }
fn take_s(own x: String) -> i64 { return x.len().as<i64>() }
fn make_cb_own<T: SharedValue>(own c: T) -> gc fn() -> void {
  return new gc fn[copy c]() -> void { return }
}
impl BoxS {
  fn dup_own_self(own self) -> i64 {
    val a: i64 = take_s(own self.s)
    return a + self.s.len().as<i64>()
  }
}
impl DropBoxS {
  pub fn drop(own self) -> void {
    val _n: i64 = take_s(own self.s)
  }
}
fn run_d379() -> i64 {
  val b: BoxS = BoxS { s: String.from_str("hi") }
  val n1: i64 = take_s(own b.s) + b.s.len().as<i64>()
  val t: (String, i64) = (String.from_str("abc"), 1)
  val n2: i64 = take_s(own t.p0) + t.p0.len().as<i64>()
  val a: [2]String = [String.from_str("ab"), String.from_str("cd")]
  val n3: i64 = take_s(own a[0]) + a[0].len().as<i64>()
  var v: Vec<String> = Vec.new()
  v.push(String.from_str("wxyz"))
  val n4: i64 = take_s(own v[0]) + v[0].len().as<i64>()
  val b2: BoxS = BoxS { s: String.from_str("mn") }
  val n5: i64 = b2.dup_own_self()
  val w: WrapGc = WrapGc { c: new gc Ctrl { on_ev: null, v: 9 } }
  w.c.on_ev = make_cb_own(own w.c)
  val n6: i64 = w.c.v
  val d: DropBoxS = DropBoxS { s: String.from_str("dropme") }
  drop d
  return n1 + n2 + n3 + n4 + n5 + n6
}
`, "d379_shared_proj_own.jn", { gcAuditMode: "stress" });
  assert.equal(runInt(ld, "run_d379"), 4n + 6n + 4n + 8n + 4n + 9n);
});

test("D386：常量泛型结构体 <T, const N> / <const N, T> / 多常量 <T, const N, const M> / 嵌套 Wrap<ConstBuf<T, N>> 运行正例（检查零诊断 + jrt 可区分返回值）", () => {
  const ld = compileChecked(`
const CAP: isize = 4
pub trait Resettable {
  fn reset(mut self)
  fn reset_twice(mut self) { self.reset(); self.reset() }
}
pub struct ConstBuf<T: NonView, const N: isize> {
  pub backing: Vec<T>,
}
impl<T: NonView, const N: isize> ConstBuf<T, N> {
  pub fn push_val(mut self, own x: T) { self.backing.push(own x) }
  pub fn as_slice(self) -> []T { return self.backing.as_slice() }
  pub fn clear(mut self) { self.backing.clear() }
  pub fn consume(own self) -> i64 { return self.backing.len().as<i64>() }
}
pub struct FrontConst<const N: isize, T: NonView> {
  pub v: Vec<T>,
}
impl<const N: isize, T: NonView> FrontConst<N, T> {
  @operator("[]")
  pub fn at(self, i: isize) -> []T { return self.v.as_slice() }
}
impl<const N: isize, T: NonView> Resettable for FrontConst<N, T> {
  fn reset(mut self) { self.v.clear() }
}
pub struct Matrix<T: NonView, const R: isize, const C: isize> {
  pub data: Vec<T>,
}
impl<T: NonView, const R: isize, const C: isize> Matrix<T, R, C> {
  pub fn add_val(mut self, own x: T) { self.data.push(own x) }
  pub fn dims_sum(self) -> i64 { return (R + C).as<i64>() + self.data.len().as<i64>() }
}
pub struct Wrap<X: NonView> { pub inner: X }
impl<T: NonView, const N: isize> Wrap<ConstBuf<T, N>> {
  pub fn clear_inner(mut self) { self.inner.clear() }
}
pub fn run_d386() -> i64 {
  var b: ConstBuf<i64, CAP> = ConstBuf<i64, CAP> { backing: Vec.new() }
  b.push_val(10)
  b.push_val(20)
  val head: i64 = b.as_slice()[0]
  val consumed_len: i64 = b.consume()
  var fc: FrontConst<CAP, i64> = FrontConst<CAP, i64> { v: Vec.new() }
  fc.v.push(7)
  val second: i64 = fc[0][0]
  fc.reset_twice()
  var mat: Matrix<i64, 2, 3> = Matrix<i64, 2, 3> { data: Vec.new() }
  mat.add_val(9)
  val m_res: i64 = mat.dims_sum()
  var w: Wrap<ConstBuf<i64, 4>> = Wrap<ConstBuf<i64, 4>> { inner: ConstBuf<i64, 4> { backing: Vec.new() } }
  w.inner.push_val(5)
  w.clear_inner()
  return head + consumed_len + second + m_res + w.inner.backing.len().as<i64>()
}
`, "d386_const_generic_exec.jn");
  assert.equal(runInt(ld, "run_d386"), 10n + 2n + 7n + 6n + 0n);
});

test("D387（M3 靶标）：ensures + 返回 mut []T / mut dyn / mut []T ! E / 元组（含 result 只读重借、old、出口释放再借、反向对照与 CONTRACT_VIOLATION 零泄漏）", () => {
  const ld = compileChecked(`
pub trait Counter {
  fn get(self) -> i64
  fn inc(mut self)
}
pub struct Cnt { pub n: i64 }
impl Counter for Cnt {
  fn get(self) -> i64 { return self.n }
  fn inc(mut self) { self.n = self.n + 1 }
}
pub error E { Bad }
pub struct Holder {
  pub v: Vec<i64>,
  pub c: Cnt,
}
impl Holder {
  pub fn as_mut_slice(mut self) -> mut []i64
    ensures true
  {
    return self.v.as_mut_slice()
  }
  pub fn as_mut_slice_checked(mut self) -> mut []i64
    ensures result.len() == old(self.v.len())
    ensures result.len() > 0
    ensures result[0] >= 0
  {
    return self.v.as_mut_slice()
  }
  pub fn as_mut_slice_fail(mut self) -> mut []i64
    ensures result.len() > 999
  {
    return self.v.as_mut_slice()
  }
  pub fn as_mut_dyn(mut self) -> mut dyn Counter
    ensures result.get() >= 0
  {
    return self.c
  }
  pub fn try_mut_slice(mut self) -> mut []i64 ! E
    ensures result.len() > 0
    ensures result[0] >= 0
  {
    return self.v.as_mut_slice()
  }
  pub fn split_checked(mut self) -> (mut []i64, mut []i64)
    ensures true
  {
    return self.v.as_mut_slice().split_at_mut(1)
  }
}
fn bump_param(mut h: Holder) -> i64 {
  val m: mut []i64 = h.as_mut_slice()
  m[0] = m[0] + 1
  return m[0]
}
pub fn run_all() -> i64 {
  var h: Holder = Holder { v: Vec.new(), c: Cnt { n: 5 } }
  h.v.push(10)
  h.v.push(20)
  if true {
    val ms: mut []i64 = h.as_mut_slice()
    ms[0] = 30
  }
  // 退出内层作用域后独占标签须已归还，支持再次独占借用与 ensures 内 result[0] 只读重借
  if true {
    val ms2: mut []i64 = h.as_mut_slice_checked()
    ms2[0] = ms2[0] + 5
  }
  // mut dyn + ensures + 释放后再借
  if true {
    val md: mut dyn Counter = h.as_mut_dyn()
    md.inc()
  }
  var dyn_v: i64 = 0
  if true {
    val md2: mut dyn Counter = h.as_mut_dyn()
    md2.inc()
    dyn_v = md2.get()
  }
  // 元组 (mut []i64, mut []i64) + ensures
  if true {
    val (l, r) = h.split_checked()
    l[0] = l[0] + 1
    r[0] = r[0] + 2
  }
  // 反向对照（核对补充 6）：普通 mut 形参与栈闭包借用捕获（preserveExcl=false）退出后须正常释放标签
  val bumped: i64 = bump_param(mut h)
  if true {
    val ms3: mut []i64 = h.as_mut_slice()
    val rd = fn[ms3]() -> i64 { return ms3[0] }
    val _snap: i64 = rd()
  }
  // 若上述闭包捕获未释放标签，下面再次独占借用会报 EXCLUSIVE_VIOLATION
  val ms4: mut []i64 = h.as_mut_slice()
  return ms4[0] + ms4[1] + dyn_v + bumped
}
pub fn run_fallible() -> i64 ! E {
  var h: Holder = Holder { v: Vec.new(), c: Cnt { n: 1 } }
  h.v.push(40)
  val ms: mut []i64 = h.try_mut_slice()?
  ms[0] = ms[0] + 2
  return ms[0]
}
pub fn run_fail_contract() -> i64 {
  var h: Holder = Holder { v: Vec.new(), c: Cnt { n: 1 } }
  h.v.push(1)
  val ms: mut []i64 = h.as_mut_slice_fail()
  return ms[0]
}
`, "d387_ensures_excl_view.jn");
  // h.v[0]: 10 -> 30 -> 35 -> 36 -> 37 (bump_param); h.v[1]: 20 -> 22; dyn_v: 5 -> 6 -> 7
  assert.equal(runInt(ld, "run_all"), 37n + 22n + 7n + 37n);
  const resFallible = run(ld, "run_fallible");
  assert.equal(resFallible.kind, "pass", `run_fallible 须 pass，实得 ${JSON.stringify(resFallible)}`);
  assert.equal(ld.rt.leakedExclusiveTags(0), 0, "D387 正常路径结束后应 0 独占标签泄漏");

  // ensures 失败触发 CONTRACT_VIOLATION，退栈后 activeExclTags 与堆泄漏均归零
  const failRes = run(ld, "run_fail_contract");
  assert.equal(failRes.kind, "fault");
  assert.equal(failRes.fault, "CONTRACT_VIOLATION");
  assert.equal(ld.rt.leakedExclusiveTags(0), 0, "D387 ensures 失败拆栈后应 0 独占标签泄漏");
  assert.deepEqual(ld.rt.leaks(0), [], "D387 ensures 失败拆栈后应 0 资源泄漏");

  // 绕过检查器验证：返回的 mut []i64 标签确实保持活跃，重复独占借用仍准确触发 EXCLUSIVE_VIOLATION
  const ldUnchecked = compile(`
pub struct Holder { pub v: Vec<i64> }
impl Holder {
  pub fn as_mut_slice(mut self) -> mut []i64
    ensures result.len() > 0
  {
    return self.v.as_mut_slice()
  }
}
pub fn dup_conflict() -> i64 {
  var h: Holder = Holder { v: Vec.new() }
  h.v.push(10)
  val m1: mut []i64 = h.as_mut_slice()
  val m2: mut []i64 = h.as_mut_slice()
  m1[0] = 1
  m2[0] = 2
  return m1[0]
}
`, "d387_dup_conflict_unchecked.jn");
  const dupRes = run(ldUnchecked, "dup_conflict");
  assert.equal(dupRes.kind, "fault", `重复独占借用须报 fault，实得 ${JSON.stringify(dupRes)}`);
  assert.equal(dupRes.fault, "EXCLUSIVE_VIOLATION", `须报 EXCLUSIVE_VIOLATION，实得 ${JSON.stringify(dupRes)}`);
  assert.equal(ldUnchecked.rt.leakedExclusiveTags(0), 0, "冲突退栈后应 0 标签泄漏");
});

test("jrt 标量 BITS 为 u32（可移位与拓宽至 usize）且蓝图单行断言 => null 区分 null 与 Result.err", () => {
  // 1. 标量 BITS 为 u32：与 library/builtin/scalars.jni 真值源对齐，支持 u32 算术/移位及无损拓宽至 usize
  const ldBits = compile(`
pub fn check_bits() -> isize {
  val b_i8: u32 = i8.BITS
  val b_i64: u32 = i64.BITS
  val b_isize: u32 = isize.BITS
  val b_f32: u32 = f32.BITS
  val b_f64: u32 = f64.BITS
  val b_char: u32 = char.BITS
  val wide: usize = i64.BITS
  assert(b_i8 == 8 && b_i64 == 64 && b_isize == 64)
  assert(b_f32 == 32 && b_f64 == 64 && b_char == 32 && wide == 64)
  val max_pow2: isize = (1).as<isize>() << (isize.BITS - 2)
  return max_pow2
}
`, "jrt_bits_u32.jn");
  const rBits = run(ldBits, "check_bits");
  assert.equal(rBits.kind, "pass", `check_bits 须通过，实得 ${JSON.stringify(rBits)}`);
  assert.equal(call(ldBits, "check_bits"), 1n << 62n);

  // 2. 蓝图单行断言 expr => null：T? 返回 null 须 pass，非空 T? => null 须 fail，Result.err => null 须 fail（不可误判 pass 或 illtyped）
  const jniSrc = [
    "```jenny_decl",
    "pub error E { Boom = \"boom\" }",
    "pub fn opt_none() -> i64?",
    "pub fn opt_some() -> i64?",
    "pub fn res_ok_null() -> i64? ! E",
    "pub fn res_err() -> i64? ! E",
    "```",
    "",
    "```jenny_test",
    "opt_none() => null",
    "opt_some() => 7",
    "opt_some() => null",
    "res_ok_null() => null",
    "res_err() => null",
    "res_err() => err(E)",
    "res_err() => err(E.Boom)",
    "opt_none() => err(E)",
    "```",
    "",
  ].join("\n");
  const jnSrc = [
    "pub fn opt_none() -> i64? { return null }",
    "pub fn opt_some() -> i64? { return 7 }",
    "pub fn res_ok_null() -> i64? ! E { return null }",
    "pub fn res_err() -> i64? ! E { raise E.Boom }",
    "",
  ].join("\n");
  const pJni = parseSource(jniSrc, "jrt_arrow_null.jni");
  const pJn = parseSource(jnSrc, "jrt_arrow_null.jn");
  assert.deepEqual(pJni.parseErrors, []);
  assert.deepEqual(pJn.parseErrors, []);
  const ldArrow = load([...pJni.inputs, ...pJn.inputs]);
  assert.deepEqual(ldArrow.unsupported, []);
  const outs = ldArrow.tests.map((t) => runOne(ldArrow, t.name, t.fn));
  assert.deepEqual(
    outs.map((o) => o.kind),
    ["pass", "pass", "fail", "pass", "fail", "pass", "pass", "fail"],
    `蓝图箭头断言结果不符：${JSON.stringify(outs)}`,
  );
});

console.log(`\n${passed} passed`);
if (ONLY !== "") {
  console.log(`（JENNY_EXEC_ONLY=${ONLY}：跳过 ${skipped} 个不匹配的用例）`);
  if (passed === 0) { console.error(`JENNY_EXEC_ONLY=${ONLY} 没有匹配任何用例`); process.exit(1); }
}
