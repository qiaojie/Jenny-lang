// C3.3 视图冻结与同根预约锁定测试（core/03 §3.2、core/02 §4.1 / §4.3 / §4.4 / §5）
// 覆盖：Live(v) 词法区间、origin / lockSrc 冻结扫描、借用绑定宿主锁、
// for 迭代冻结、窄化锁（!= / == null）、路径级冻结、同根预约（mut / read /
// reservedMut 三档）、出口时序（视图先于源结束）。

import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule } from "../../src/sema/check.ts";

function diags(src0: string): string[] {
  // `print` 在语料里只是“使用一次”的占位外部函数
  const src = `import ext.{print}\n${src0}`;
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

const VEC = `struct Item { n: i64 }
impl Item { fn add(mut self, k: i64) {} }
fn push_and_get(mut v: Vec<Item>) -> i64 { return 0 }
`;

// ---------- A5 视图冻结：正例 ----------

// T1 视图与源同点死亡：出口先结束 Live 再析构源（A5-P1）
test("T1 视图与源同作用域出口零诊断", () => {
  clean(`fn ok() {
  val s: String = String.from_str("hi")
  val v: str = s.as_str()
  print(v)
}`);
});

// T2 视图存内层块、块外写源合法（Live 随词法域结束）
test("T2 内层块视图结束后写源合法", () => {
  clean(`fn ok() {
  var s: String = String.from_str("hi")
  if true {
    val v: str = s.as_str()
    print(v)
  }
  s = String.from_str("bye")
}`);
});

// T3 冻结期只读访问合法（冻结只挡 own / mut / 重赋值）
test("T3 冻结期只读源合法", () => {
  clean(`fn ok() {
  val s: String = String.from_str("hi")
  val v: str = s.as_str()
  val n: i64 = s.len()
  print(v)
  print(n)
}`);
});

// ---------- A5 视图冻结：反例 ----------

// T4 视图活跃期 mut 出借源 → E0202（A5-N1）
test("T4 视图活跃期 mut 调用源 → E0202", () => {
  expect(`fn bad() {
  var s: String = String.from_str("hi")
  val v: str = s.as_str()
  s.push_str("x")
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T5 视图活跃期重赋值源 → E0202
test("T5 视图活跃期重赋值源 → E0202", () => {
  expect(`fn bad() {
  var s: String = String.from_str("hi")
  val v: str = s.as_str()
  s = String.from_str("x")
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T6 视图活跃期 own 源 → E0202
test("T6 视图活跃期 own 源 → E0202", () => {
  expect(`fn take(own s: String) {}
fn bad() {
  val s: String = String.from_str("hi")
  val v: str = s.as_str()
  take(own s)
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T7 视图活跃期 drop 源 → E0202
test("T7 视图活跃期 drop 源 → E0202", () => {
  expect(`fn bad() {
  var s: String = String.from_str("hi")
  val v: str = s.as_str()
  drop s
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T8 视图活跃期把源作 mut 实参 → E0202
test("T8 视图活跃期 mut 实参传源 → E0202", () => {
  expect(`fn touch(mut s: String) {}
fn bad() {
  var s: String = String.from_str("hi")
  val v: str = s.as_str()
  touch(mut s)
}`, ["E0202_VIEW_INVALIDATION"]);
});

// ---------- for 迭代冻结 ----------

// T9 for 体内结构性修改容器 → E0202（A5-N2）
test("T9 for 迭代期 push 容器 → E0202", () => {
  expect(`fn bad(mut v: Vec<Item>, own e: Item) {
  for x in v {
    v.push(own e)
  }
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T10 for 体内重赋值容器 → E0202
test("T10 for 迭代期重赋值容器 → E0202", () => {
  expect(`fn bad(mut v: Vec<Item>, w: Vec<Item>) {
  for x in v {
    v = w
  }
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T11 for 体内只读容器合法
test("T11 for 迭代期只读容器合法", () => {
  clean(`${VEC}fn ok(mut v: Vec<Item>) {
  for x in v {
    print(x.n)
  }
}`);
});

// T12 for 结束后修改容器合法
test("T12 for 结束后修改容器合法", () => {
  clean(`${VEC}fn ok(mut v: Vec<Item>, own e: Item) {
  for x in v {
    print(x.n)
  }
  v.push(own e)
}`);
});

// ---------- 同根预约（core/02 §5 / §2.1 第 3 条） ----------

// T13 pair(mut a, mut a) 第二处 mut → E0106（A3-N3）
test("T13 同根双 mut 实参 → E0106", () => {
  expect(`fn pair(a: Item, mut b: Item) {}
fn bad() {
  var a = Item { n: 1 }
  pair(a, mut a)
}`, ["E0106_READONLY_PARAM_MUTATION"]);
});

// T14 pair(mut a, a) 只读撞上 mut → E0106（A3-N4）
test("T14 只读实参撞 mut 预订 → E0106", () => {
  expect(`fn pair2(mut a: Item, b: Item) {}
fn bad() {
  var a = Item { n: 1 }
  pair2(mut a, a)
}`, ["E0106_READONLY_PARAM_MUTATION"]);
});

// T15 接收者借用后 own 同根 → E0201（A3-N5）
test("T15 接收者借用期 own 同根 → E0201", () => {
  expect(`struct Node { v: i64 }
impl Node { fn absorb(mut self, own other: heap Node) {} }
fn bad(own p: heap Node) {
  p.absorb(own p)
}`, ["E0201_USE_AFTER_OWN"]);
});

// T16 下标接收者预订 + 嵌套 mut 实参同根 → E0106（A3-N6）
test("T16 下标接收者预订命中嵌套 mut 实参 → E0106", () => {
  expect(`${VEC}fn bad(mut v: Vec<Item>, i: i64) {
  v[i].add(push_and_get(mut v))
}`, ["E0106_READONLY_PARAM_MUTATION"]);
});

// T17 接收者 mut 预订 + 实参视图同根 → E0106（A3-N7）
test("T17 接收者预订命中实参视图 → E0106", () => {
  expect(`fn bad(mut v: String) {
  v.push_str(v.as_str())
}`, ["E0106_READONLY_PARAM_MUTATION"]);
});

// T18 瞬时读不撞预订（A3-P2）：v.len() 结果非视图
test("T18 瞬时只读调用不撞预订零诊断", () => {
  clean(`${VEC}fn ok(mut v: Vec<Item>, i: isize) {
  v[i].add(v.len())
}`);
});

// ---------- 窄化锁（core/02 §4.3 F8） ----------

// T19 if p != null 真侧写 p → E0202
test("T19 窄化真侧重赋值 p → E0202", () => {
  expect(`fn bad() {
  var p: String? = String.from_str("x")
  if p != null {
    p = null
  }
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T20 guard p != null 续行写 p → E0202
test("T20 guard 窄化续行重赋值 p → E0202", () => {
  expect(`fn bad() {
  var p: String? = String.from_str("x")
  guard p != null else { return }
  p = null
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T21 if p == null else 分支（非空侧）写 p → E0202
test("T21 == null 假侧窄化写 p → E0202", () => {
  expect(`fn bad() {
  var p: String? = String.from_str("x")
  if p == null {
    return
  } else {
    p = null
  }
}`, ["E0202_VIEW_INVALIDATION"]);
});

// T22 窄化真侧只读合法
test("T22 窄化真侧只读合法", () => {
  clean(`fn ok() {
  var p: String? = String.from_str("x")
  if p != null {
    print(p)
  }
}`);
});
