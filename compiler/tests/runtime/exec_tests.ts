// ============================================================================
// 参考执行端到端自检（M2b-1 R2）：node tests/runtime/exec_tests.ts
// Jenny 源码 → 生成 JS → jrt 执行。覆盖计划 §2 第 4 条的 JS 语义差异、
// 控制流、错误与 ?、契约、模式、蓝图测试，以及 R2 已能检出的内存违例。
// ============================================================================

import assert from "node:assert/strict";
import { load, type Loaded, parseSource, runOne, type TestOutcome } from "../../src/backend/js/run.ts";
import type { Value } from "../../runtime/jrt.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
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
  return intOf(f());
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

test("字段默认值在省略字段的声明位置求值（R0 G8 收口）", () => {
  const ld = compile(`
fn boomDiv() -> i64 { return 1 / 0 }
fn boomReq(v: i64) -> i64 requires v > 0 { return v }
struct Cfg { a: i64 = boomDiv(), b: i64 }
fn which() -> i64 {
  return Cfg { b: boomReq(0) }.a
}
`);
  // 声明序：a 的默认先于 b 的书写初始化式求值 → DIVIDE_BY_ZERO 先于 CONTRACT_VIOLATION；
  // 若默认值一律在书写式之后求值，则先撞上 b 的 CONTRACT_VIOLATION
  const r = run(ld, "which");
  assert.equal(r.kind, "fault", r.detail);
  assert.match(r.detail, /DIVIDE_BY_ZERO/);
});

test("构造事务对默认值同样成立：省略字段的默认临时量在 ? 失败路径上析构一次、无泄漏", () => {
  const ld = compile(`
fn mkStr() -> String { return String.from_str("x") }
error MkError { Refused }
fn maybe() -> i64 ! MkError { raise MkError.Refused }
struct Cfg { a: String = mkStr(), b: i64 }
fn build() -> i64 ! MkError {
  val c: Cfg = Cfg { b: maybe()? }
  return 0
}
`);
  const before = ld.rt.events.length;
  const r = run(ld, "build");
  assert.equal(r.kind, "fail", r.detail); // ? 传出 MkError
  const evs = ld.rt.events.slice(before).map((e) => `${e.what}:${e.type}`);
  // 声明序：a 的默认 String 先求值（分配 strbuf）；b 的 ? 失败回卷 → 该临时量恰好析构一次；Cfg 从未存在。
  // 若默认值一律在书写式之后求值，则 b 先失败、无临时量可析构（事件为空）。
  assert.deepEqual(evs, ["strbuf:String"]);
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

test("format() 不可覆写；variant_name / error_code 合成方法", () => {
  const ld = compile(`
error E { A = "a", B }
impl E {
  pub fn format(self) -> String { return "custom!" }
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

console.log(`\n${passed} passed`);
