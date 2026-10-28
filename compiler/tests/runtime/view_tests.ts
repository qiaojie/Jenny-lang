// ============================================================================
// 参考执行：视图、借用绑定与闭包（M2b-1 R4）：node tests/runtime/view_tests.ts
// 计划 §6 R4 验收：规范语料 M2 反例（检查器拒绝）配上驱动后，参考执行独立报出
// 它们要防止的内存后果（V1）；对应正例跑完无违例、无泄漏。
// ============================================================================

import assert from "node:assert/strict";
import { load, type Loaded, parseSource, runOne, type TestOutcome } from "../../src/backend/js/run.ts";
import type { Runtime, Value } from "../../runtime/jrt.ts";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function compile(src: string): Loaded {
  const { inputs, parseErrors } = parseSource(src, "t.jn");
  assert.deepEqual(parseErrors, []);
  const ld = load(inputs);
  assert.deepEqual(ld.unsupported, []);
  return ld;
}

function run(ld: Loaded, name: string): TestOutcome {
  return runOne(ld, name, () => ld.fns[name]?.());
}

function expectV1(o: TestOutcome, kind: RegExp): void {
  assert.equal(o.kind, "violation", `${o.name}：${o.kind} ${o.detail}`);
  assert.match(o.detail, kind);
}

const S = "<驱动>";

// ---- 闭包（core/02 §4.6；规范语料 E0205、E0212、E0225） ----------------------------

test("借用捕获 [n] 与 [mut n]：闭包存活期内调用，读到与改到的都是外层绑定", () => {
  const ld = compile(`
fn apply(f: fn(i64) -> i64, x: i64) -> i64 {
  return f(x)
}
fn f() -> i64 {
  var n: i64 = 1
  val add = fn[n](x: i64) -> i64 { x + n }
  val a = apply(add, 2)
  val bump = fn[mut n](x: i64) -> i64 {
    n += x
    return n
  }
  val b = bump(10)
  return a * 100 + b + n
}
`);
  assert.equal(run(ld, "f").kind, "pass");
  const r = ld.fns.f?.();
  assert.ok(r !== null && typeof r === "object" && "k" in r && r.k === "int");
  assert.equal(r.v, 300n + 11n + 11n);
});

test("E0205-N1 的后果：返回借用捕获的闭包，调用时被捕获的槽已随帧释放 → UAF", () => {
  const ld = compile(`
fn make() -> fn(i64) -> i64 {
  val n: i64 = 1
  return fn[n](x: i64) -> i64 { x + n }
}
fn caller() -> i64 {
  val g = make()
  return g(2)
}
`);
  expectV1(run(ld, "caller"), /UAF/);
});

test("E0205-N2 的后果：fn 形参被被调方返回，闭包活过其借用的帧 → UAF", () => {
  const ld = compile(`
fn keep(f: fn(i64) -> i64) -> fn(i64) -> i64 {
  return f
}
fn make() -> fn(i64) -> i64 {
  val n: i64 = 5
  return keep(fn[n](x: i64) -> i64 { x * n })
}
fn caller() -> i64 {
  val g = make()
  return g(3)
}
`);
  expectV1(run(ld, "caller"), /UAF/);
});

test("E0205-P1 对照：闭包作为实参只在本次调用内使用，无违例", () => {
  const ld = compile(`
fn apply(f: fn(i64) -> i64, x: i64) -> i64 {
  return f(x)
}
fn good() -> i64 {
  val n: i64 = 1
  return apply(fn[n](x: i64) -> i64 { x + n }, 2)
}
`);
  assert.equal(run(ld, "good").kind, "pass");
});

test("零捕获闭包可直接返回（F5 构造点豁免）；函数名可作函数值", () => {
  const ld = compile(`
fn double(x: i64) -> i64 {
  return x * 2
}
fn apply(f: fn(i64) -> i64, x: i64) -> i64 {
  return f(x)
}
fn make_inc() -> fn(i64) -> i64 {
  return fn(x: i64) -> i64 { x + 1 }
}
fn f() -> i64 {
  val inc = make_inc()
  return apply(double, inc(4))
}
`);
  assert.equal(run(ld, "f").kind, "pass");
});

test("[copy k] 复制到闭包环境：外层 String 释放后闭包仍可用，且不泄漏", () => {
  const ld = compile(`
fn f() -> i64 {
  var s: String = String.from_str("abc")
  val g = fn[copy s]() -> i64 { s.len() }
  s = String.from_str("z")
  return g()
}
`);
  assert.equal(run(ld, "f").kind, "pass");
});

test("[k = 右值] 借用语句级临时：闭包活过本语句再调用 → UAF（core/02 §4.6 第 2 条的 E0207 后果）", () => {
  const ld = compile(`
fn make() -> String {
  return String.from_str("cfg")
}
fn f() -> i64 {
  val g = fn[k = make()]() -> i64 { k.len() }
  return g()
}
`);
  expectV1(run(ld, "f"), /UAF|STALE_REF/);
});

// ---- 视图（core/03；规范语料 E0202、E0203、E0207） ---------------------------------

test("E0207-N1 的后果：返回局部 Vec 的切片，调用方读取时缓冲区已释放", () => {
  const ld = compile(`
fn bad() -> []i64 {
  var v: Vec<i64> = Vec.new()
  v.push(7)
  return v.as_slice()
}
fn caller() -> i64 {
  val s = bad()
  return s[0]
}
`);
  expectV1(run(ld, "caller"), /STALE_REF|UAF/);
});

test("E0207-N2 的后果：语句级临时 String 的视图越过本语句 → UAF", () => {
  const ld = compile(`
fn make_name() -> String {
  return String.from_str("n")
}
fn bad() -> i64 {
  val r: str = make_name().as_str()
  return r.len()
}
fn good() -> i64 {
  val n: String = make_name()
  val r: str = n.as_str()
  return r.len()
}
`);
  expectV1(run(ld, "bad"), /UAF/);
  assert.equal(run(ld, "good").kind, "pass");
});

test("E0207-N3 的后果：own 形参的视图返回给调用方，形参在被调方出口已析构", () => {
  const ld = compile(`
fn bad(own v: Vec<i64>) -> []i64 {
  return v.as_slice()
}
fn caller() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s = bad(own v)
  return s[0]
}
fn whole(v: Vec<i64>) -> []i64 {
  return v.as_slice()
}
fn ok_caller() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val s = whole(v)
  return s[0]
}
`);
  expectV1(run(ld, "caller"), /STALE_REF|UAF/);
  assert.equal(run(ld, "ok_caller").kind, "pass"); // E0207-P1：只读形参的落点在调用方，Place 合法
});

test("E0203-N2 的后果：mut 去向混入 Place(s)，调用方先释放 s 再读 h.s → UAF", () => {
  const ld = compile(`
struct Holder { s: str }
fn bad(mut h: Holder, s: String) {
  h.s = s.as_str()
}
fn caller() -> i64 {
  var h: Holder = Holder { s: "init" }
  var s: String = String.from_str("tmp")
  bad(mut h, s)
  s = String.from_str("other")
  return h.s.len()
}
`);
  expectV1(run(ld, "caller"), /UAF/);
});

test("E0203-N3 的后果：heap 结构体存了 own 形参的视图，返回后读取 → UAF", () => {
  const ld = compile(`
struct Header { name: str }
fn bad(own n: String) -> heap Header {
  val h: Header = Header { name: n.as_str() }
  return new heap own h
}
fn caller() -> i64 {
  val b = bad(own String.from_str("hdr"))
  return b.name.len()
}
`);
  expectV1(run(ld, "caller"), /UAF/);
});

test("E0202-N3 的后果：视图存活期内重赋值源 String，旧缓冲区释放后读视图 → UAF", () => {
  const ld = compile(`
fn bad(own t: String) -> i64 {
  var s: String = String.from_str("a")
  val r: str = s.as_str()
  s = own t
  return r.len()
}
fn caller() -> i64 {
  return bad(own String.from_str("bb"))
}
`);
  expectV1(run(ld, "caller"), /UAF/);
});

test("E0106（同根预订）的后果：s.push_str(s.as_str()) 在最坏情况实现下读到已释放的旧缓冲区", () => {
  const ld = compile(`
fn bad() -> i64 {
  var s: String = String.from_str("ab")
  s.push_str(s.as_str())
  return s.len()
}
fn good() -> i64 {
  var s: String = String.from_str("ab")
  val t: String = String.from_str("cd")
  s.push_str(t.as_str())
  return s.len()
}
`);
  expectV1(run(ld, "bad"), /UAF/);
  assert.equal(run(ld, "good").kind, "pass");
});

// ---- 借用绑定（core/02 §4.1–§4.4） ------------------------------------------------

test("UniqueMove 载荷的借用绑定：分支内覆写宿主后再用绑定 → STALE_REF（E0202 防止的后果）", () => {
  const ld = compile(`
struct Node { v: i64 }
enum Slot {
  Full(heap Node)
  Empty
}
fn bad() -> i64 {
  var s: Slot = Slot.Full(own new heap Node { v: 1 })
  match s {
    Slot.Full(n) -> {
      s = Slot.Empty
      return n.v
    }
    Slot.Empty -> {
      return 0
    }
  }
}
fn good() -> i64 {
  val s: Slot = Slot.Full(own new heap Node { v: 1 })
  match s {
    Slot.Full(n) -> {
      return n.v
    }
    Slot.Empty -> {
      return 0
    }
  }
}
`);
  expectV1(run(ld, "bad"), /STALE_REF/);
  assert.equal(run(ld, "good").kind, "pass");
});

test("TrivialCopy 载荷绑定是独立副本：覆写宿主后仍可用（与 M2 复验 M2-1 修复一致）", () => {
  const ld = compile(`
fn f() -> i64 {
  var m: i64? = 5
  if m is some(x) {
    m = null
    return x
  }
  return 0
}
`);
  assert.equal(run(ld, "f").kind, "pass");
});

test("驱动可借出调用方存储：只读借出期间调用方释放 → 被调方访问即 UAF", () => {
  const ld = compile(`
fn read_len(s: str) -> i64 {
  return s.len()
}
`);
  const r = runOne(ld, "read_len", () => {
    const rt: Runtime = ld.rt;
    rt.enter();
    const c = rt.decl("s", rt.string("xyz", S), true, S);
    const view: Value = rt.asStr(rt.read(c, S), S);
    rt.dropCell(c, S);
    const out = ld.fns.read_len?.(rt.tmp(view, S));
    rt.exit(S);
    return out;
  });
  expectV1(r, /UAF/);
});

console.log(`\n${passed} passed`);
