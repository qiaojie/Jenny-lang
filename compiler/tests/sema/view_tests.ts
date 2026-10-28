// C3.2 视图来源与逃逸锁定测试（core/03 §2 令牌、§3.1 / §3.3 / §3.3a / §3.4 / §3.5）
// 覆盖：In / Place / local / temp 令牌、mut 去向两档、返回合法集、
// 堆驻留 E0203、栈闭包逃逸 E0205、临时值 E0207、FlowImpl 直通与契约并集。

import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";

function diags(src: string): string[] {
  const lx = lex(src, "test.jn");
  const pr = parseTokens(lx.tokens, "test.jn");
  if (pr.file === null) return [];
  return checkModule(pr.file).map((d) => d.code);
}

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function expect(src: string, codes: string[]): void {
  const got = diags(src);
  for (const c of codes) {
    if (!got.includes(c)) throw new Error(`期望 ${c}，实际 [${got.join(", ") || "无诊断"}]`);
  }
}

function clean(src: string): void {
  const got = diags(src).filter((c) => c !== "E0109_ENTRY_POINT_MISSING");
  if (got.length > 0) throw new Error(`期望零诊断，实际 [${got.join(", ")}]`);
}

// T1 单源直通：str 形参经 selfIn 内建返回（A4-P1）
test("T1 str 形参视图直通返回", () => {
  clean(`fn head_of(s: str, n: i64) -> str ! StrError {
  return s.slice(0, n)?
}`);
});

// T2 局部源返回 → E0207（A4-N1）
test("T2 局部 String 派生视图返回 → E0207", () => {
  expect(`fn bad() -> str {
  val local: String = String.from_str("x")
  return local.as_str()
}`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});

// T3 own 形参 Place 非法 → E0207（A4-N2）
test("T3 own 形参位置作返回源 → E0207", () => {
  expect(`fn first(own s: String) -> str {
  return s.as_str()
}`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});

// T4 只读 UniqueMove 形参落点为调用方位置 → Place 合法返回
test("T4 只读 String 形参 Place 合法返回", () => {
  clean(`fn first(v: Vec<String>) -> str {
  return v[0].as_str()
}`);
});

// T5 零捕获闭包构造点直返豁免（A6-P1）
test("T5 零捕获闭包直返 → 零诊断", () => {
  clean(`fn make_inc() -> fn(i64) -> i64 {
  return fn(x: i64) -> i64 { x + 1 }
}`);
});

// T6 视图类型驻堆 → E0203（A6-N1）
test("T6 new heap 视图结构 → E0203", () => {
  expect(`struct Header {
  name: str
}
fn bad(s: str) -> heap Header {
  return new heap Header { name: s }
}`, ["E0203_VIEW_STRUCT_ESCAPE"]);
});

// T7 含借用捕获的栈闭包经被调返回逃逸 → E0205（A6-N2）
test("T7 借用捕获闭包经返回值逃逸 → E0205", () => {
  expect(`fn keep(f: fn(i64) -> void) -> fn(i64) -> void {
  return f
}
fn bad() -> fn(i64) -> void {
  var n: i64 = 0
  return keep(fn[mut n](x: i64) -> void { n += x })
}`, ["E0205_STACK_CLOSURE_ESCAPE"]);
});

// T8 语句级临时值作绑定的源 → E0207（§3.4，FlowContract 并集路径）
test("T8 临时值视图经函数值入绑定 → E0207", () => {
  expect(`fn make_temp() -> String {
  return String.from_str("t")
}
fn bad(x: str, f: fn(str, str) -> str) -> i64 {
  val r: str = f(x, make_temp().as_str())
  return r.len()
}`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});

// T9 直接调用按 FlowImpl 直通：未返回的临时值实参不进入结果（A4-P2）
test("T9 FlowImpl 直通：临时值实参不传染结果", () => {
  clean(`fn pick(a: str, b: str) -> str {
  return a
}
fn make_temp() -> String {
  return String.from_str("t")
}
fn good(x: str) -> i64 {
  val r: str = pick(x, make_temp().as_str())
  return r.len()
}`);
});

// T10 mut 去向混入 Place → E0203（§3.3a 规范例 bad）
test("T10 mut 去向写入自身位置视图 → E0203", () => {
  expect(`struct Holder {
  s: str
}
fn bad(mut h: Holder, s: String) {
  h.s = s.as_str()
}`, ["E0203_VIEW_STRUCT_ESCAPE"]);
});

// T11 mut 去向收 In 合法（§3.3a 规范例 set）
test("T11 mut 去向收 In 令牌 → 零诊断", () => {
  clean(`struct Holder {
  s: str
}
fn set(mut h: Holder, s: str) {
  h.s = s
}`);
});

// T12 字符串字面量源 Static 可流出函数
test("T12 字面量视图返回 → 零诊断", () => {
  clean(`fn lit() -> str {
  return "abc"
}`);
});

// T13 局部视图绑定的源溯源：字段覆写路径（host → local Origin）
test("T13 局部视图结构字段溯源 → E0207", () => {
  expect(`struct Req {
  path: str,
  n: i64
}
fn bad() -> str {
  val local: String = String.from_str("x")
  val r = Req { path: local.as_str(), n: 0 }
  return r.path
}`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});

// T14 形参视图结构字段 → In(p) 合法返回
test("T14 形参视图字段直通返回 → 零诊断", () => {
  clean(`struct Req {
  path: str,
  n: i64
}
fn g(r: Req) -> str {
  return r.path
}`);
});

// T15 形参视图结构的非视图部分 → Place(p) 合法返回
test("T15 形参内部缓冲派生视图 → 零诊断", () => {
  clean(`struct Req {
  path: str,
  body: String
}
fn g(r: Req) -> str {
  return r.body.as_str()
}`);
});

// T16 视图元素容器禁构造 → E0203（§1.3）
test("T16 Vec<str> 绑定注解 → E0203", () => {
  expect(`fn bad() {
  var v: Vec<str> = Vec.new()
}`, ["E0203_VIEW_STRUCT_ESCAPE"]);
});

// T17 借用捕获闭包直接返回 → E0205
test("T17 捕获闭包直返 → E0205", () => {
  expect(`fn bad() -> fn() -> i64 {
  var n: i64 = 1
  return fn[n]() -> i64 { n }
}`, ["E0205_STACK_CLOSURE_ESCAPE"]);
});

// T18 闭包绑定到局部再传入调用 → 合法（借用只覆盖本次调用）
test("T18 捕获闭包作调用实参 → 零诊断", () => {
  clean(`fn apply(f: fn(i64) -> i64, x: i64) -> i64 {
  return f(x)
}
fn ok() -> i64 {
  var n: i64 = 10
  return apply(fn[n](x: i64) -> i64 { x + n }, 1)
}`);
});

// T19 视图作错误载荷 → E0203
test("T19 raise 视图载荷 → E0203", () => {
  expect(`error E {
  Bad(str)
}
fn bad(s: str) -> i64 ! E {
  raise E.Bad(s)
}`, ["E0203_VIEW_STRUCT_ESCAPE"]);
});

// T20 返回视图结构体的 Origin 并集：局部源混入 → E0207
test("T20 视图结构返回值含局部源 → E0207", () => {
  expect(`struct Req {
  path: str,
  n: i64
}
fn bad(p: str) -> Req {
  val local: String = String.from_str("x")
  return Req { path: local.as_str(), n: 0 }
}`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});
