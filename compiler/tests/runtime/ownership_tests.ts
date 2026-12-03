// ============================================================================
// 参考执行：所有权与析构（M2b-1 R3）：node tests/runtime/ownership_tests.ts
// 计划 §6 R3 验收：35 号 A1、A2 语料的运行级断言（含 A2-P3 构造事务）。
// 正例须跑完且无违例、无泄漏；反例（检查器拒绝）由参考执行独立检出其内存后果——
// 验证 R0 §0 第 1 条“只判真实后果，不复判静态规则”。
// ============================================================================

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFile } from "../../src/check_file.ts";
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

/**
 * 驱动：args(rt) 返回实参；驱动自身持有的值放在驱动作用域里（拥有），调用返回后随作用域析构。
 * 这样调用方视角的“只读借出、调用后仍由调用方析构”与真实执行一致。
 */
function drive(ld: Loaded, name: string, args: (rt: Runtime) => Value[]): TestOutcome {
  const f = ld.fns[name];
  assert.ok(f !== undefined, name);
  return runOne(ld, name, () => {
    ld.rt.enter();
    const r = f(...args(ld.rt));
    ld.rt.discard(r, "<驱动>");
    ld.rt.exit("<驱动>");
    return undefined;
  });
}

const S = "<驱动>";
const node = (rt: Runtime, v: bigint): Value => rt.box("Node", rt.rec("Node", { v: rt.int(v, "i64") }, S), S);
/** 驱动持有、以只读或 mut 借出的值 */
const lend = (rt: Runtime, v: Value): Value => rt.loc(rt.decl("<驱动持有>", v, true, S), [], S);

// ---- A1 所有权树 ----------------------------------------------------------------

const A1 = `
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn use(p: heap Node) {}
fn good(own p: heap Node) {
  take(own p)
}
fn bad_twice(own p: heap Node) {
  take(own p)
  take(own p)
}
fn bad_copy(p: heap Node) {
  val q = p
  use(p)
}
fn join(own p: heap Node, flag: bool) {
  if flag {
    take(own p)
  }
}
fn bad_loop(own p: heap Node, n: i64) {
  var i: i64 = 0
  while i < n {
    take(own p)
    i += 1
  }
}
`;

test("A1-P1：易主恰好一次，无违例、无泄漏", () => {
  const ld = compile(A1);
  assert.equal(drive(ld, "good", (rt) => [node(rt, 1n)]).kind, "pass");
});

test("A1-N1：易主后再移交——参考执行报 READ_MOVED（检查器报 E0201）", () => {
  const ld = compile(A1);
  const r = drive(ld, "bad_twice", (rt) => [node(rt, 1n)]);
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /READ_MOVED/);
});

test("A1-N2：只读借来的 heap 被隐式复制——两份句柄各自析构，报 DOUBLE_DROP（检查器报 E0211）", () => {
  const ld = compile(A1);
  const r = drive(ld, "bad_copy", (rt) => [lend(rt, node(rt, 1n))]);
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /DOUBLE_DROP/);
});

test("A1-P2：φ-Join 两条路径都恰好析构一次", () => {
  const ld = compile(A1);
  for (const flag of [true, false]) {
    assert.equal(drive(ld, "join", (rt) => [node(rt, 1n), rt.tmp(flag, S)]).kind, "pass", String(flag));
  }
});

test("A1-N3：回边上已移交——n = 2 报 READ_MOVED；n = 1 本次执行无错（一次执行只覆盖一条路径）", () => {
  const ld = compile(A1);
  const r2 = drive(ld, "bad_loop", (rt) => [node(rt, 1n), rt.tmp(rt.int(2n, "i64"), S)]);
  assert.equal(r2.kind, "violation");
  assert.match(r2.detail, /READ_MOVED/);
  // 检查器按回边规则拒绝（E0201）；n = 1 时不出错，属“疑似误拒”格——差分模糊（R6）须覆盖多条路径
  assert.equal(drive(ld, "bad_loop", (rt) => [node(rt, 1n), rt.tmp(rt.int(1n, "i64"), S)]).kind, "pass");
});

// ---- A2 完整性 ------------------------------------------------------------------

test("A2-P1：覆写三步——先求右值消费 t，不再析构旧值，t 复活；无泄漏", () => {
  const ld = compile(`
fn grow(own s: String) -> String {
  return s
}
fn good(own s: String) {
  var t = own s
  t = grow(own t)
}
`);
  assert.equal(drive(ld, "good", (rt) => [rt.string("x", S)]).kind, "pass");
});

const BUF = `
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
fn bad(own b: Buf) {
  val p = own b.ptr
}
fn good(own b: Buf) {}
`;
const buf = (rt: Runtime): Value => rt.rec("Buf", { ptr: rt.box("u8", rt.int(0n, "u8"), S) }, S);

test("A2-P2：析构钩子体内逐字段移出合法；钩子恰好运行一次，字段只释放一次", () => {
  const ld = compile(BUF);
  const before = ld.rt.events.length;
  assert.equal(drive(ld, "good", (rt) => [buf(rt)]).kind, "pass");
  assert.deepEqual(
    ld.rt.events.slice(before).map((e) => `${e.what}:${e.type}`),
    ["box:u8", "inst:Buf"],
  );
});

test("A2-N1：钩子外部分移出——析构时钩子观察到空洞，报 READ_MOVED（检查器报 E0214）", () => {
  const ld = compile(BUF);
  const r = drive(ld, "bad", (rt) => [buf(rt)]);
  assert.equal(r.kind, "violation");
  assert.match(r.detail, /READ_MOVED/);
});

test("A2-P3（构造事务）：第二个初始化式失败时，已求出的 a 析构一次，Pair 从未存在", () => {
  // 35 号原文的 make 不会失败；这里让 make(2) 失败以触发第二个初始化式的提前返回
  const ld = compile(`
struct Node { v: i64 }
struct Pair { a: heap Node, b: heap Node }
error MkError { Refused }
fn make(v: i64) -> heap Node ! MkError {
  if v == 2 {
    raise MkError.Refused
  }
  return new heap Node { v: v }
}
fn build() -> Pair ! MkError {
  return Pair { a: make(1)?, b: make(2)? }
}
`);
  const before = ld.rt.events.length;
  const r = runOne(ld, "build", () => ld.fns.build?.());
  assert.equal(r.kind, "fail", r.detail); // ? 传出 MkError
  const evs = ld.rt.events.slice(before).map((e) => `${e.what}:${e.type}`);
  assert.deepEqual(evs, ["box:Node"]); // Node(1) 恰好析构一次；Pair 未构造
  assert.deepEqual(ld.rt.leaks(), []);
});

// ---- 其余所有权构造 --------------------------------------------------------------

test("for own x in own v：元素逐个移交；提前 break 时剩余元素随容器残骸析构", () => {
  const ld = compile(`
struct Node { v: i64 }
fn sink(own n: heap Node) {}
fn all(own v: Vec<heap Node>) {
  for own x in own v {
    sink(own x)
  }
}
fn early(own v: Vec<heap Node>) {
  for own x in own v {
    sink(own x)
    break
  }
}
`);
  const vec3 = (rt: Runtime): Value => {
    const v = rt.vec("heap Node", S);
    for (const i of [1n, 2n, 3n]) rt.push(v, node(rt, i), S);
    return v;
  };
  assert.equal(drive(ld, "all", (rt) => [vec3(rt)]).kind, "pass");
  assert.equal(drive(ld, "early", (rt) => [vec3(rt)]).kind, "pass");
});

test("own self 作用于 heap T：消费式解壳，pointee 移入方法、堆壳释放，无泄漏", () => {
  const ld = compile(`
struct Node { v: i64 }
impl Node {
  fn into_v(own self) -> i64 {
    return self.v
  }
}
fn f() -> i64 {
  val p: heap Node = new heap Node { v: 7 }
  return p.into_v()
}
`);
  assert.equal(runOne(ld, "f", () => ld.fns.f?.()).kind, "pass");
});

test("错误节点：带 String 字段的错误值被丢弃或经 catch 处理后不泄漏", () => {
  const ld = compile(`
error E { NotFound { path: String } }
fn may() -> i64 ! E {
  raise E.NotFound { path: String.from_str("/x") }
}
fn drop_it() -> i64 {
  may()
  return 0
}
fn catch_it() -> i64 {
  val v = may() catch e { 1 }
  return v
}
fn keep_res() -> bool {
  val r = may()
  return r is err(E.NotFound { path })
}
`);
  for (const n of ["drop_it", "catch_it", "keep_res"]) {
    assert.equal(runOne(ld, n, () => ld.fns[n]?.()).kind, "pass", n);
  }
});

test("Vec<heap T> 出作用域：先收缩再逐元素析构，全部释放", () => {
  const ld = compile(`
struct Node { v: i64 }
fn f() -> i64 {
  var v: Vec<heap Node> = Vec.new()
  v.push(own new heap Node { v: 1 })
  v.push(own new heap Node { v: 2 })
  return v.len()
}
`);
  assert.equal(runOne(ld, "f", () => ld.fns.f?.()).kind, "pass");
});

test("drop x 提前析构；钩子内 drop self.f 等价于 own self.f 后析构", () => {
  const ld = compile(`
struct Res { a: heap u8, b: heap u8 }
impl Res {
  fn drop(own self) {
    drop self.a
  }
}
fn f() {
  val r: Res = Res { a: new heap u8 { 1 }, b: new heap u8 { 2 } }
  drop r
}
`);
  const before = ld.rt.events.length;
  assert.equal(runOne(ld, "f", () => ld.fns.f?.()).kind, "pass");
  assert.deepEqual(ld.rt.events.slice(before).map((e) => `${e.what}:${e.type}`), ["box:u8", "inst:Res", "box:u8"]);
});

test("S1.6：T?.take 是取出不是覆写，不跑旧值析构（core/02 §3.4 第 8 条）", () => {
  const ld = compile(`
struct O { q: heap? i64 }
fn f() {
  var r: heap? i64 = new heap i64 { 1 }
  val a: heap? i64 = r.take()
  var o: O = O { q: new heap i64 { 2 } }
  val b: heap? i64 = o.q.take()
}
`);
  assert.equal(runOne(ld, "f", () => ld.fns.f?.()).kind, "pass");
});

function checkSrcDiags(src: string, allowVnext = false): { errors: number; codes: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "jenny-own-test-"));
  try {
    const file = join(dir, "case.jn");
    writeFileSync(file, src, "utf8");
    const r = checkFile(file, allowVnext);
    const codes: string[] = [];
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code !== null) codes.push(d.code);
    return { errors: r.errors, codes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("D342：产值壳、return 壳、??/coalesce、catch 与臂尾 never 调用零诊断且 jrt 0 违例", () => {
  const src = `
struct Res { p: heap i64 }
error MyErr { Fail }
fn mk(n: i64) -> Res { return Res { p: new heap n } }
fn peek(r: Res) -> i64 { return *r.p }
fn die() -> never { while true {} }

fn f_val_if(c: bool) -> i64 {
  val r1: Res = mk(10)
  val r2: Res = mk(20)
  val y: Res = if c { own r1 } else { own r2 }
  return peek(y)
}

fn f_ret_if(c: bool) -> Res {
  val r1: Res = mk(11)
  val r2: Res = mk(22)
  return if c { r1 } else { r2 }
}

fn f_qq_coal(has: bool) -> i64 {
  val o1: Res? = if has { mk(30) } else { null }
  val r2: Res = mk(40)
  val y: Res = (own o1) ?? (own r2)
  val o2: Res? = if has { mk(50) } else { null }
  val z: Res = (own o2) ?? return peek(y)
  return peek(y) + peek(z)
}

fn f_ret_catch() -> Res {
  val r: Res ! MyErr = mk(77)
  val r2: Res = mk(88)
  return (own r) catch _ { r2 }
}

fn f_never_arm(c: bool) -> i64 {
  val r1: Res = mk(91)
  val y: Res = if c { own r1 } else { die() }
  val o: Res? = mk(9)
  val z: Res = (own o) ?? die()
  return peek(y) + peek(z)
}

fn run_all() -> i64 {
  assert(f_val_if(true) == 10 && f_val_if(false) == 20)
  assert(peek(f_ret_if(true)) == 11 && peek(f_ret_if(false)) == 22)
  assert(f_qq_coal(true) == 80 && f_qq_coal(false) == 40)
  assert(peek(f_ret_catch()) == 77)
  assert(f_never_arm(true) == 100)
  return 100
}
`;
  const chk = checkSrcDiags(src);
  assert.equal(chk.errors, 0, `期望零静态诊断，实得 ${chk.codes.join(", ")}`);
  const ld = compile(src);
  assert.equal(runOne(ld, "run_all", () => ld.fns.run_all?.()).kind, "pass");
});

test("D342：return 壳 R4 局部 BumpArena E0322 去重与精确计数", () => {
  const srcOuter = `
struct Node { kind: i64 }
fn bad(c: bool) -> arena Node {
  var a1: BumpArena = BumpArena.new(64)
  var a2: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a1) Node { kind: 1 }
  val q: arena Node = new arena(a2) Node { kind: 2 }
  return if c { p } else { q }
}
`;
  const rOuter = checkSrcDiags(srcOuter, true);
  assert.equal(rOuter.codes.filter((c) => c.startsWith("E0322")).length, 2, `期望恰好 2 条 E0322，实得 ${rOuter.codes.join(", ")}`);

  const srcArmLocal = `
struct Node { kind: i64 }
fn bad(c: bool, ext: arena Node) -> arena Node {
  return if c {
    var a: BumpArena = BumpArena.new(64)
    val p: arena Node = new arena(a) Node { kind: 3 }
    p
  } else {
    ext
  }
}
`;
  const rArm = checkSrcDiags(srcArmLocal, true);
  assert.equal(rArm.codes.filter((c) => c.startsWith("E0322")).length, 1, `期望恰好 1 条 E0322，实得 ${rArm.codes.join(", ")}`);

  const srcCatch = `
struct Node { kind: i64 }
error E { Fail }
fn bad(ext: arena Node) -> arena Node {
  var a: BumpArena = BumpArena.new(64)
  val p: arena Node = new arena(a) Node { kind: 4 }
  val r: (arena Node) ! E = p
  return r catch _ { ext }
}
`;
  const rCatch = checkSrcDiags(srcCatch, true);
  assert.equal(rCatch.codes.filter((c) => c.startsWith("E0322")).length, 1, `期望 catch 成功边恰好 1 条 E0322，实得 ${rCatch.codes.join(", ")}`);
});

test("D342：raise 壳视图臂尾仅报 E0203，不叠报 E0202 / E0207 / E0211", () => {
  const src = `
fn bad(c: bool) -> i64! {
  val a: String = String.from_str("a")
  val b: String = String.from_str("b")
  val s1: str = a.as_str()
  val s2: str = b.as_str()
  raise if c { s1 } else { s2 }
}
`;
  const r = checkSrcDiags(src);
  assert.equal(r.codes.filter((c) => c.startsWith("E0203")).length, 1, `期望恰好 1 条 E0203，实得 ${r.codes.join(", ")}`);
  assert.equal(r.codes.filter((c) => c.startsWith("E0202") || c.startsWith("E0207") || c.startsWith("E0211")).length, 0, `不得叠报 E0202/E0207/E0211，实得 ${r.codes.join(", ")}`);
});

test("D359：PropagateExpr 消费移交、D96 链式借用、只读形参错误路径(String/AnyError)、replace_self 与 o?/r? dyn 擦除", () => {
  const src = `
struct Res { p: heap i64, n: i64 }
error MyErr { Fail }
error StrErr { Msg(String) }
error WrapErr { Wrap { parent: AnyError } }
type Id<T> = T
trait Show { fn val_of(self) -> i64 }
impl Show for Res { fn val_of(self) -> i64 { return *self.p } }
impl Res {
  fn bump(mut self) -> void { self.n = self.n + 1 }
  fn replace_self(mut self) -> void { self = Res { p: new heap 99, n: 9 } }
  fn consume(own self) -> i64 { return *self.p }
}
fn mk() -> Res { return Res { p: new heap 42, n: 7 } }
fn peek(r: Res) -> i64 { return *r.p }
fn peek_box(p: heap i64) -> i64 { return *p }
fn raise_str() -> Res ! StrErr { raise StrErr.Msg(String.from_str("boom")) }
fn raise_str_any() -> Res! { raise StrErr.Msg(String.from_str("boom")) }
fn raise_any() -> Res! {
  val _y: Res = raise_str_any() catch e {
    raise WrapErr.Wrap { parent: own e }
  }
  return own _y
}

fn d359a_own_opt() -> i64? {
  val o: Res? = mk()
  return peek((own o)?)
}

fn d359b_ret_owned() -> Res? {
  val o: Res? = mk()
  return o?
}

fn d359c_all() -> i64 ! MyErr {
  var r: Res ! MyErr = mk()
  val a: i64 = r?.n
  val b: i64 = r?.val_of()
  val c: i64 = peek_box(r?.p)
  r?.bump()
  val d: i64 = r?.n
  r?.replace_self()
  val e: i64 = r?.consume()
  val rp: (heap i64) ! MyErr = new heap 10
  val f: i64 = *(rp?)
  var v: Vec<Res> = Vec.new()
  v.push(mk())
  val rv: Vec<Res> ! MyErr = own v
  val g: i64 = peek(rv?[0])
  return a + b + c + d + e + f + g
}

fn ro_err_str(r: Id<Res ! StrErr>) -> i64 ! StrErr {
  return r?.n
}

fn ro_err_any(r: Id<Res ! AnyError>) -> i64! {
  return r?.n
}

fn dyn_prop_opt() -> i64? {
  val o: Res? = mk()
  val d: dyn Show = o?
  return d.val_of()
}

fn dyn_prop_res() -> i64 ! MyErr {
  val r: Res ! MyErr = mk()
  val d: dyn Show = r?
  return d.val_of()
}

fn ret_generic_opt<T>(own o: T?) -> T? {
  return o?
}

fn ret_generic_opt_if<T>(own o: T?, c: bool) -> T? {
  return if c { o? } else { null }
}

fn ret_generic_opt_match<T>(own o: T?, c: bool) -> T? {
  return match c {
    true -> o?
    false -> null
  }
}

fn ret_generic_res_local<T>(own x: T, fail: bool) -> T ! MyErr {
  val r: T ! MyErr = if fail { raise MyErr.Fail } else { own x }
  return r?
}

fn ret_generic_res_catch<T>(own x: T, own y: T, fail: bool) -> T ! MyErr {
  val r1: T ! MyErr = if fail { raise MyErr.Fail } else { own x }
  val r2: T ! MyErr = own y
  return (own r1) catch _ { r2? }
}

pub fn run_all() -> i64 {
  assert((d359a_own_opt() ?? 0) == 42)
  val ret_o: Res? = d359b_ret_owned()
  assert(ret_o != null)
  assert((d359c_all() catch _ { 0 }) == 250)
  // 只读形参 r 走 r?.n 错误路径（String 载荷），调用方 r 仍存活
  val r_str: Res ! StrErr = raise_str()
  val s_len: i64 = ro_err_str(r_str) catch e {
    match e {
      StrErr.Msg(s) -> if s.len() == 4 { 4 } else { 0 }
    }
  }
  assert(s_len == 4)
  val s_len2: i64 = ro_err_str(r_str) catch e {
    match e {
      StrErr.Msg(s) -> if s.len() == 4 { 4 } else { 0 }
    }
  }
  assert(s_len2 == 4)
  // 只读形参 r 走 r?.n 错误路径（AnyError + parent 载荷），调用方 r 仍存活
  val r_any: Res ! AnyError = raise_any()
  val a1: i64 = ro_err_any(r_any) catch _ { 77 }
  val a2: i64 = ro_err_any(r_any) catch _ { 88 }
  assert(a1 == 77 && a2 == 88)
  assert((dyn_prop_opt() ?? 0) == 42)
  assert((dyn_prop_res() catch _ { 0 }) == 42)
  // 返工 R1：泛型拥有绑定 return o? / 返回壳臂尾（if / match / catch）/ T ! E 局部 return r?（成功与失败/空分支均 0 违例 0 泄漏）
  val g1: Res? = ret_generic_opt(mk())
  assert(g1 != null)
  val g1n: Res? = ret_generic_opt<Res>(null)
  assert(g1n == null)
  val g2: Res? = ret_generic_opt_if(mk(), true)
  assert(g2 != null)
  val g2f: Res? = ret_generic_opt_if(mk(), false)
  assert(g2f == null)
  val g3: Res? = ret_generic_opt_match(mk(), true)
  assert(g3 != null)
  val g4: Res = ret_generic_res_local(mk(), false) catch _ { mk() }
  assert(peek(g4) == 42)
  val g4e: Res = ret_generic_res_local(mk(), true) catch _ { mk() }
  assert(peek(g4e) == 42)
  val g5: Res = ret_generic_res_catch(mk(), mk(), true) catch _ { mk() }
  assert(peek(g5) == 42)
  return 250
}
`;
  const chk = checkSrcDiags(src);
  assert.equal(chk.errors, 0, `期望零静态诊断，实得 ${chk.codes.join(", ")}`);
  const ld = compile(src);
  const res = runOne(ld, "run_all", () => ld.fns.run_all?.());
  assert.equal(res.kind, "pass", `D359 运行失败: ${res.kind} ${res.detail ?? ""}`);
});

test("D360：多层嵌套无分号丢弃块尾（if / match / while / void 函数）不移交外部绑定", () => {
  const src = `
struct Res { p: heap i64 }
fn mk(v: i64) -> Res { return Res { p: new heap v } }
fn peek(r: Res) -> i64 { return *r.p }

fn void_tail_discard(c: bool, r1: Res, r2: Res) -> void {
  if c {
    if c { r1 } else { r2 }
  } else {
    match 0 {
      0 -> { r1 }
      _ -> { r2 }
    }
  }
}

pub fn run_all() -> i64 {
  val r1: Res = mk(10)
  val r2: Res = mk(20)
  val r3: Res = mk(30)
  if true {
    if true { r1 } else { r2 }
  } else {
    r3
  }
  match 1 {
    1 -> {
      if true { r1 } else { r2 }
    }
    _ -> { r3 }
  }
  var k: i64 = 0
  while k < 2 {
    k = k + 1
    if true { r1 } else { r2 }
  }
  void_tail_discard(true, r1, r2)
  void_tail_discard(false, r1, r2)
  assert(peek(r1) + peek(r2) + peek(r3) == 60)
  return 60
}
`;
  const chk = checkSrcDiags(src);
  assert.equal(chk.errors, 0, `期望零静态诊断，实得 ${chk.codes.join(", ")}`);
  const ld = compile(src);
  const res = runOne(ld, "run_all", () => ld.fns.run_all?.());
  assert.equal(res.kind, "pass", `D360 运行失败: ${res.kind} ${res.detail ?? ""}`);
});

test("D361：val 解构与 guard is 合法写法及 if / match 临时借用实跑（0 违例 0 泄漏）", () => {
  const src = `
struct Res { p: heap i64 }
fn mk(v: i64) -> Res { return Res { p: new heap v } }
fn mk_opt(v: i64) -> Res? { return mk(v) }
fn mk_pair(v: i64) -> (Res, i64) { return (mk(v), 5) }
fn mk_ts() -> (i64, String) { return (3, String.from_str("hi")) }
fn peek(r: Res) -> i64 { return *r.p }

fn f_guard() -> i64 {
  guard mk_opt(11) is some(own a) else { return 0 }
  val o: Res? = mk(22)
  guard o is some(b) else { return 0 }
  return peek(a) + peek(b)
}

pub fn run_all() -> i64 {
  val (own a, b) = mk_pair(10)
  val tmp: (Res, i64) = mk_pair(20)
  val (c, d) = tmp
  val (x, y) = mk_ts()
  var acc: i64 = peek(a) + b + peek(c) + d + x + (if y.len() == 2 { 1 } else { 0 }) + f_guard()
  if mk_opt(7) is some(m1) {
    acc = acc + peek(m1)
  }
  acc = acc + match mk_opt(8) {
    some(m2) -> peek(m2)
    null -> 0
  }
  assert(acc == 92)
  return acc
}
`;
  const chk = checkSrcDiags(src);
  assert.equal(chk.errors, 0, `期望零静态诊断，实得 ${chk.codes.join(", ")}`);
  const ld = compile(src);
  const res = runOne(ld, "run_all", () => ld.fns.run_all?.());
  assert.equal(res.kind, "pass", `D361 运行失败: ${res.kind} ${res.detail ?? ""}`);
});

test("D362 + D363：CatchExpr 栈 dyn 就地借用（ok/err、块/表达式臂）与调用位壳 *p(heap fn) 实跑", () => {
  const src = `
struct Res { p: heap i64 }
error MyErr { Fail }
trait Show { fn val_of(self) -> i64 }
impl Show for Res { fn val_of(self) -> i64 { return *self.p } }
fn mk(v: i64) -> Res { return Res { p: new heap v } }
fn fail_my() -> Res ! MyErr { raise MyErr.Fail }
fn call_it(f: fn() -> i64) -> i64 { return f() }

pub fn run_all() -> i64 {
  val r_ok: Res ! MyErr = mk(42)
  val r_err: Res ! MyErr = fail_my()
  val r2: Res = mk(10)
  val d1: dyn Show = r_ok catch _ { r2 }
  val d2: dyn Show = r_err catch _ { r2 }
  val d3: dyn Show = r_ok catch r2
  val d4: dyn Show = r_err catch r2
  val p: heap fn() -> i64 = new heap fn[]() -> i64 { return 5 }
  val q: heap fn() -> i64 = new heap fn[]() -> i64 { return 6 }
  val v: i64 = d1.val_of() + d2.val_of() + d3.val_of() + d4.val_of() + call_it(if true { *p } else { *q }) + call_it(if false { *p } else { *q })
  assert(v == 42 + 10 + 42 + 10 + 5 + 6)
  return v
}
`;
  const chk = checkSrcDiags(src);
  assert.equal(chk.errors, 0, `期望零静态诊断，实得 ${chk.codes.join(", ")}`);
  const ld = compile(src);
  const res = runOne(ld, "run_all", () => ld.fns.run_all?.());
  assert.equal(res.kind, "pass", `D362+D363 运行失败: ${res.kind} ${res.detail ?? ""}`);
});

console.log(`\n${passed} passed`);
