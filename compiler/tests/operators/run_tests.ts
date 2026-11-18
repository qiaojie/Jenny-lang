// ============================================================================
// S1.4c-2（P-15 v3）运算符重载、下标/区间切片与编译期类型反射算符自检
// 运行：node tests/operators/run_tests.ts
// 覆盖：
// 1. @operator 白名单与非白名单/签名错误拦截（E0112 / E0317）
// 2. 自定义一元/二元算符（-、!、~、+、*、==）及 != 自动取反
// 3. 算符操作数显式 own（-own x、own a + own b）与缺省 own 拦截（E0211）
// 4. 自定义 @operator("[]")（返回无 ! E，带 ! E 报 E0112，台账 D187；视图返回 Origin 传播 E0203）与 @operator("[]=")
// 5. 内建容器区间切片 c[start..end] / c[start..=end]（[N]T、[]T、Vec<T>、String、str）及越界故障
// 6. 复合赋值 lv op= rhs（左值单次求值、支持 own rhs、own self 隐式移动拦截 E0211、同根借用冲突 E0202）
// 7. sizeof<T>() / alignof<T>() / typeid<T>() / .dyn_type_id()（静态常量、泛型字典读取、[sizeof<T>()]u8、E0340 / E0341）
// ============================================================================

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";
import { load, parseSource, runOne } from "../../src/backend/js/run.ts";
import type { Value } from "../../runtime/jrt.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function checkCodes(src: string): string[] {
  const lx = lex(src, "test.jn");
  const pr = parseTokens(lx.tokens, "test.jn");
  assert.deepEqual(pr.diagnostics, [], `解析错误: ${pr.diagnostics.map((d) => d.message).join("; ")}`);
  return checkModule(pr.file).map((x) => x.code);
}

function compileAndCall(src: string, fnName: string): bigint {
  const lx = lex(src, "test.jn");
  const pr = parseTokens(lx.tokens, "test.jn");
  assert.deepEqual(pr.diagnostics, [], `解析错误: ${pr.diagnostics.map((d) => d.message).join("; ")}`);
  const diags = checkModule(pr.file);
  assert.deepEqual(diags, [], `期望零诊断，实际得到: ${diags.map((d) => `${d.code}: ${d.message}`).join("; ")}`);
  const { inputs, parseErrors } = parseSource(src, "test.jn");
  assert.deepEqual(parseErrors, []);
  const ld = load(inputs);
  assert.deepEqual(ld.unsupported, []);
  const fn = ld.fns[fnName];
  assert.ok(fn !== undefined, `找不到函数 ${fnName}`);
  let res = null as Value;
  const out = runOne(ld, fnName, () => {
    res = fn();
    return undefined;
  });
  assert.equal(out.kind, "pass", `执行失败: ${out.kind} ${out.detail}`);
  let v: Value = res;
  if (v !== null && typeof v === "object" && "k" in v && v.k === "res") {
    assert.ok(v.ok);
    v = v.v;
  }
  assert.ok(v !== null && typeof v === "object" && "k" in v && v.k === "int");
  return v.v;
}

function compileAndExpectFault(src: string, fnName: string, faultRe: RegExp): void {
  const codes = checkCodes(src);
  assert.deepEqual(codes, [], `期望零诊断，实际得到: ${codes.join(", ")}`);
  const { inputs } = parseSource(src, "test.jn");
  const ld = load(inputs);
  const fn = ld.fns[fnName]!;
  const out = runOne(ld, fnName, () => fn());
  assert.equal(out.kind, "fault");
  assert.match(out.detail, faultRe);
}

test("1. @operator 白名单校验与同算符同元数唯一性（E0112 / E0317）", () => {
  const badSym = checkCodes(`
struct V { x: i64 }
impl V {
  @operator("!=")
  fn ne(self, other: V) -> bool { return self.x != other.x }
}
`);
  assert.ok(badSym.includes("E0112_UNKNOWN_ATTRIBUTE"), `应报 E0112，实际: ${badSym}`);

  const badMutSelf = checkCodes(`
struct V { x: i64 }
impl V {
  @operator("+")
  fn add(mut self, other: V) -> V { return V { x: self.x + other.x } }
}
`);
  assert.ok(badMutSelf.includes("E0112_UNKNOWN_ATTRIBUTE"), `二元 + 用 mut self 应报 E0112，实际: ${badMutSelf}`);

  const dupOp = checkCodes(`
struct V { x: i64 }
impl V {
  @operator("+")
  fn add1(self, other: V) -> V { return V { x: self.x + other.x } }
  @operator("+")
  fn add2(self, other: V) -> V { return V { x: self.x + other.x } }
}
`);
  assert.ok(dupOp.includes("E0317_DUPLICATE_NAME"), `重复注册 @operator("+") 应报 E0317，实际: ${dupOp}`);
});

test("2. 自定义一元/二元算符（-、+、*、==）与 != 自动派生端到端执行", () => {
  const res = compileAndCall(
    `
struct Vec2 {
  x: i64
  y: i64
}

impl Vec2 {
  @operator("-")
  fn neg(self) -> Vec2 {
    return Vec2 { x: -self.x, y: -self.y }
  }

  @operator("+")
  fn add(self, other: Vec2) -> Vec2 {
    return Vec2 { x: self.x + other.x, y: self.y + other.y }
  }

  @operator("-")
  fn sub(self, other: Vec2) -> Vec2 {
    return Vec2 { x: self.x - other.x, y: self.y - other.y }
  }

  @operator("*")
  fn scale(self, k: i64) -> Vec2 {
    return Vec2 { x: self.x * k, y: self.y * k }
  }

  @operator("==")
  fn eq_vec(self, other: Vec2) -> bool {
    return self.x == other.x && self.y == other.y
  }
}

fn run() -> i64 {
  val a: Vec2 = Vec2 { x: 3, y: 4 }
  val b: Vec2 = Vec2 { x: 1, y: 2 }
  val c: Vec2 = (a + b) * 2 - (-b)
  val expected: Vec2 = Vec2 { x: 9, y: 14 }
  if c == expected && c != a {
    return c.x * 100 + c.y
  }
  return -1
}
`,
    "run",
  );
  assert.equal(res, 914n);
});

test("3. 算符操作数显式 own（-own x、own a + own b）与缺省 own 拦截（E0211 / E0201）", () => {
  const missingOwn = checkCodes(`
struct Buf {
  data: heap i64
}
impl Buf {
  @operator("+")
  fn merge(own self, own other: Buf) -> Buf {
    return Buf { data: new heap (self.data + other.data) }
  }
}
fn bad() -> i64 {
  val a: Buf = Buf { data: new heap 10 }
  val b: Buf = Buf { data: new heap 20 }
  val c: Buf = a + b
  return c.data
}
`);
  assert.ok(missingOwn.some((c) => c.startsWith("E0211")), `缺 own 应报 E0211，实际: ${missingOwn}`);

  const useAfterOwn = checkCodes(`
struct Buf {
  data: heap i64
}
impl Buf {
  @operator("-")
  fn flip(own self) -> Buf {
    return Buf { data: new heap (-self.data) }
  }
}
fn bad() -> i64 {
  val a: Buf = Buf { data: new heap 10 }
  val b: Buf = -own a
  return a.data + b.data
}
`);
  assert.ok(useAfterOwn.some((c) => c.startsWith("E0201")), `own 后再读应报 E0201，实际: ${useAfterOwn}`);

  const okVal = compileAndCall(
    `
struct Buf {
  v: i64
  tag: heap i64
}
impl Buf {
  @operator("-")
  fn flip(own self) -> Buf {
    return Buf { v: -self.v, tag: new heap 1 }
  }
  @operator("+")
  fn merge(own self, own other: Buf) -> Buf {
    return Buf { v: self.v + other.v, tag: new heap 2 }
  }
}
fn ok() -> i64 {
  val a: Buf = Buf { v: 15, tag: new heap 1 }
  val b: Buf = Buf { v: 25, tag: new heap 2 }
  val c: Buf = (-own a) + own b
  return c.v
}
`,
    "ok",
  );
  assert.equal(okVal, 10n);
});

test("4. 自定义 @operator(\"[]\")（返回无 ! E，带 ! E 报 E0112；视图返回 Origin 传播 E0203）与 @operator(\"[]=\")", () => {
  const res = compileAndCall(
    `
struct PairMap {
  k0: i64
  v0: i64
  k1: i64
  v1: i64
}

impl PairMap {
  @operator("[]")
  fn get(self, k: i64) -> i64 {
    if k == self.k0 {
      return self.v0
    }
    if k == self.k1 {
      return self.v1
    }
    return 7
  }

  @operator("[]=")
  fn set(mut self, k: i64, v: i64) {
    if k == 0 {
      self.k0 = k
      self.v0 = v
    } else {
      self.k1 = k
      self.v1 = v
    }
  }
}

fn run() -> i64 {
  var m: PairMap = PairMap { k0: 0, v0: 0, k1: 1, v1: 0 }
  m[0] = 42
  m[1] = 58
  val a: i64 = m[0]
  val b: i64 = m[1]
  val c: i64 = m[99]
  return a + b + c
}
`,
    "run",
  );
  assert.equal(res, 107n);

  // 台账 D187（next/01 §1.2 第 3 条）：`[]` 返回带 `! E`（可失败下标）在声明处报 E0112
  const failableIndex = checkCodes(`
error KeyErr {
  Missing
}
struct PairMap {
  k0: i64
}
impl PairMap {
  @operator("[]")
  fn get(self, k: i64) -> i64 ! KeyErr {
    raise KeyErr.Missing
  }
}
`);
  assert.ok(failableIndex.some((c) => c.startsWith("E0112")), `[] 返回带 ! E 应报 E0112，实际: ${failableIndex}`);

  const danglingSlice = checkCodes(`
struct Holder {
  s: String
}
impl Holder {
  @operator("[]")
  fn slice_at(self, i: i64) -> str {
    return self.s.as_str()
  }
}
fn bad() -> str {
  val h: Holder = Holder { s: String.from_str("hello") }
  return h[0]
}
`);
  assert.ok(danglingSlice.some((c) => c.startsWith("E0207") || c.startsWith("E0203")), `返回局部容器通过 [] 派生的视图应报 E0207/E0203，实际: ${danglingSlice}`);
});

test("5. 内建容器区间切片 c[start..end] / c[start..=end]（[N]T、[]T、Vec<T>、String、str）与越界故障", () => {
  const res = compileAndCall(
    `
fn run() -> i64 {
  val arr: [5]i64 = [10, 20, 30, 40, 50]
  val s1: []i64 = arr[1..4]
  val s2: []i64 = s1[0..=1]
  var v: Vec<i64> = Vec.new()
  v.push(100)
  v.push(200)
  v.push(300)
  val sv: []i64 = v[1..3]
  val text: String = String.from_str("abcdef")
  val sub1: str = text[1..4]
  val sub2: str = sub1[1..=2]
  return s2.len() + s2[0] + s2[1] + sv[0] + sv[1] + sub2.len()
}
`,
    "run",
  );
  // s2 = [20, 30] (len 2, sum 50); sv = [200, 300] (sum 500); sub1 = "bcd", sub2 = "cd" (len 2) => 2 + 50 + 500 + 2 = 554
  assert.equal(res, 554n);

  compileAndExpectFault(
    `
fn oob() -> i64 {
  val arr: [3]i64 = [1, 2, 3]
  val s: []i64 = arr[1..5]
  return s.len()
}
`,
    "oob",
    /INDEX_OUT_OF_BOUNDS/,
  );

  const sliceAssignErr = checkCodes(`
fn bad() {
  var arr: [3]i64 = [1, 2, 3]
  arr[0..2] = arr[1..3]
}
`);
  assert.ok(sliceAssignErr.includes("E0339_UNKNOWN_MEMBER_OR_METHOD"), `区间切片作赋值左值应报 E0339，实际: ${sliceAssignErr}`);
});

test("6. 复合赋值 lv op= rhs（左值单次求值、自定义 @operator(\"+\")、own self 拦截 E0211、同根重叠 E0202）", () => {
  const res = compileAndCall(
    `
struct Counter {
  calls: i64
}
impl Counter {
  fn next_idx(mut self) -> isize {
    self.calls += 1
    return 1
  }
}

struct Meter {
  v: i64
}
impl Meter {
  @operator("+")
  fn add(self, d: i64) -> Meter {
    return Meter { v: self.v + d }
  }
}

fn run() -> i64 {
  var c: Counter = Counter { calls: 0 }
  var arr: [3]i64 = [10, 20, 30]
  arr[c.next_idx()] += 5
  var m: Meter = Meter { v: 100 }
  m += 23
  return c.calls * 1000 + arr[1] + m.v
}
`,
    "run",
  );
  // c.calls == 1 (evaluated once!), arr[1] == 25, m.v == 123 => 1000 + 25 + 123 = 1148
  assert.equal(res, 1148n);

  const ownSelfCompound = checkCodes(`
struct Buf {
  v: heap i64
}
impl Buf {
  @operator("+")
  fn add(own self, d: i64) -> Buf {
    return Buf { v: new heap (self.v + d) }
  }
}
fn bad() {
  var b: Buf = Buf { v: new heap 1 }
  b += 2
}
`);
  assert.ok(ownSelfCompound.some((c) => c.startsWith("E0211")), `own self 的复合赋值应报 E0211，实际: ${ownSelfCompound}`);

  const overlapCompound = checkCodes(`
struct Pair {
  a: i64
  b: i64
}
impl Pair {
  @operator("+")
  fn add(self, other: Pair) -> Pair {
    return Pair { a: self.a + other.a, b: self.b + other.b }
  }
}
fn take_mut_and_ret(mut p: Pair) -> Pair {
  p.a += 1
  return p
}
fn bad() {
  var p: Pair = Pair { a: 1, b: 2 }
  p += take_mut_and_ret(mut p)
}
`);
  assert.ok(overlapCompound.some((c) => c.startsWith("E0202") || c.startsWith("E0106")), `lv op= rhs 中 rhs 借用同一根应报 E0202/E0106，实际: ${overlapCompound}`);
});

test("7. sizeof<T>() / alignof<T>() / typeid<T>() / .dyn_type_id() 与 [sizeof<T>()]u8", () => {
  const res = compileAndCall(
    `
trait Draw {
  fn area(self) -> i64
}

struct Rect {
  w: i32
  h: i32
}

struct Circle {
  r: i64
}

impl Draw for Rect {
  fn area(self) -> i64 {
    return (self.w * self.h).as<i64>()
  }
}

impl Draw for Circle {
  fn area(self) -> i64 {
    return self.r * self.r
  }
}

fn generic_size<T>(x: T) -> usize {
  return sizeof<T>()
}

fn generic_align<T>(x: T) -> usize {
  return alignof<T>()
}

fn generic_id<T>(x: T) -> u64 {
  return typeid<T>()
}

fn run() -> i64 {
  val r: Rect = Rect { w: 3, h: 4 }
  val c: Circle = Circle { r: 5 }
  val d: dyn Draw = r
  val hd: heap dyn Draw = new heap Circle { r: 6 }
  val buf: [sizeof<Rect>()]u8 = [sizeof<Rect>()]u8 { fill: 0 }
  if sizeof<Rect>() != 8 || alignof<Rect>() != 4 {
    return -1
  }
  if generic_size(r) != 8 || generic_align(r) != 4 {
    return -2
  }
  if generic_id(r) != typeid<Rect>() || generic_id(c) != typeid<Circle>() {
    return -3
  }
  if d.dyn_type_id() != typeid<Rect>() || hd.dyn_type_id() != typeid<Circle>() {
    return -4
  }
  if typeid<Rect>() == typeid<Circle>() {
    return -5
  }
  return buf.len() + d.area() + hd.area()
}
`,
    "run",
  );
  // buf.len() == 8, d.area() == 12, hd.area() == 36 => 56
  assert.equal(res, 56n);
});

console.log(`\n${passed} passed (operators)`);
