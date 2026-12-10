// ============================================================================
// sema/type_tests —— C3.1 类型底座自检：
//   表达式类型（S5e 起读 decl_check 写在 Core 节点上的 `ty`，自行推导已删除）、isView / storageClass 谓词、selType 绑定下钻、
//   builtins 签名表（模态 / 返回 / 视图来源与 surface/03 交叉核对）、
//   借用绑定产生点（match / if is / guard is / for）、unknownSites 计数。
// 运行：node tests/sema/type_tests.ts
// ============================================================================

import { coreOf } from "../../src/core/lower.ts";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import type { ModuleFile } from "../../src/frontend/surface_ast.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
import type { CoreType } from "../../src/core/types.ts";
import type { BcExpr, BcStmt, BcModule } from "../../src/verify/borrow_cfg/ir.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { BUILTIN_FUNCS, BUILTIN_METHODS } from "../../src/sema/builtins.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import {
  elemType,
  fieldType,
  isView,
  needsDrop,
  selType,
  storageClass,
} from "../../src/verify/borrow_cfg/types.ts";
import { toCoreType } from "../../src/verify/borrow_cfg/build.ts";
import { checkDeclRules } from "../../src/verify/decl_check.ts";

const here = dirname(fileURLToPath(import.meta.url));
void join(here, "x");

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function parseSrc(src: string): { ast: ModuleFile; messages: string[] } {
  const lx = lex(src, "t.jn");
  const pr = parseTokens(lx.tokens, "t.jn");
  return { ast: pr.file, messages: [...lx.diagnostics, ...pr.diagnostics].map((d) => d.message) };
}

function modelOf(src: string): BcModule {
  const { ast, messages } = parseSrc(src);
  assert.deepEqual(messages, [], "语料本身应能解析");
  const resolved = resolveModule(coreOf(ast), []);
  assert.deepEqual(
    resolved.diagnostics.map((d) => d.message),
    [],
    "语料本身应能通过名字解析",
  );
  // S5e：所有权检查读 decl_check 写在 Core 节点上的 `ty`，先跑 decl_check 给 Core 定型
  const core = coreOf(ast);
  checkDeclRules(core, [], null, resolved.diagnostics);
  return buildBorrowCfg(core, resolved.opaque);
}

function tyStr(ty: CoreType | null): string {
  if (ty === null) return "<null>";
  switch (ty.kind) {
    case "name":
      return ty.args.length > 0 ? `${ty.name}<${ty.args.map(tyStr).join(",")}>` : ty.name;
    case "star":
      return `heap ${tyStr(ty.inner)}`;
    case "nullable":
      return `${tyStr(ty.inner)}?`;
    case "slice":
      return `[]${tyStr(ty.elem)}`;
    case "array":
      return `[N]${tyStr(ty.elem)}`;
    case "tuple":
      return `(${ty.items.map(tyStr).join(",")})`;
    case "closure":
      return `fn(${ty.params.map(tyStr).join(",")})->${tyStr(ty.ret)}`;
    case "const":
      return `#${ty.value}`;
    case "unknown":
      return "<?>";
  }
}

/** 把 fn 顶层语句走一遍，记录每个 bind 的类型（标注，或初值节点上 decl_check 写的 `ty`） */
function bindTypes(model: BcModule, fnName: string): Map<string, CoreType | null> {
  const fn = model.fns.find((f) => f.name === fnName);
  assert.ok(fn !== undefined, `找不到函数 ${fnName}`);
  const out = new Map<string, CoreType | null>();
  const walk = (stmts: readonly BcStmt[]): void => {
    for (const s of stmts) {
      if (s.kind === "bind") {
        // S5e：初值的类型读 Core 节点的 `ty`（toCoreType 派生，S5 设计 §5.3）
        const ty = s.ty ?? toCoreType(s.init.src?.ty ?? null, model.typeEnv);
        out.set(s.name, ty);
      } else if (s.kind === "block") {
        walk(s.stmts);
      } else if (s.kind === "fence") {
        walk(s.body);
      } else if (s.kind === "expr") {
        const e = s.expr;
        if (e.kind === "branch") for (const arm of e.arms) walk(arm);
        if (e.kind === "loop") walk(e.body);
      }
    }
  };
  walk(fn.body.kind === "block" ? fn.body.stmts : [fn.body]);
  return out;
}

/** 收集 fn 内的全部 bind 语句（含块、围栏与臂内） */
function bindsOf(model: BcModule, fnName: string): Extract<BcStmt, { kind: "bind" }>[] {
  const fn = model.fns.find((f) => f.name === fnName);
  assert.ok(fn !== undefined, `找不到函数 ${fnName}`);
  const out: Extract<BcStmt, { kind: "bind" }>[] = [];
  const walk = (stmts: readonly BcStmt[]): void => {
    for (const s of stmts) {
      if (s.kind === "bind") out.push(s);
      else if (s.kind === "block") walk(s.stmts);
      else if (s.kind === "fence") walk(s.body);
      else if (s.kind === "expr") {
        const e: BcExpr = s.expr;
        if (e.kind === "branch") for (const arm of e.arms) walk(arm);
        if (e.kind === "loop") walk(e.body);
      }
    }
  };
  walk(fn.body.kind === "block" ? fn.body.stmts : [fn.body]);
  return out;
}

const name_ = (n: string, args: readonly CoreType[] = []): CoreType => ({ kind: "name", name: n, args });
const sliceOf = (e: CoreType): CoreType => ({ kind: "slice", elem: e });
const starOf = (e: CoreType): CoreType => ({ kind: "star", inner: e });
const optOf = (e: CoreType): CoreType => ({ kind: "nullable", inner: e });
const i64 = name_("i64");

// --------------------------------------------------------------------------
// 节点类型（decl_check 写的 ty）：字面量 / 声明 / 内建方法 / 用户签名
// --------------------------------------------------------------------------

test("T1 节点类型：字面量与声明类型", () => {
  const m = modelOf(`
fn f() {
  val s = "abc"
  val n: i64 = 1
  var b = true
  val c = 'x'
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("s") ?? null), "str");
  assert.equal(tyStr(ts.get("n") ?? null), "i64");
  assert.equal(tyStr(ts.get("b") ?? null), "bool");
  assert.equal(tyStr(ts.get("c") ?? null), "char");
});

test("T2 节点类型：内建方法返回类型（as_str / len / slice / sub_string）", () => {
  const m = modelOf(`
fn f(s: String) {
  val a = s.as_str()
  val n = s.len()
  val t = s.slice(0, 1)
  val u = s.sub_string(0, 1)
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("a") ?? null), "str");
  assert.equal(tyStr(ts.get("n") ?? null), "i64"); // 节点的 `ty` 已规范化：64 位上 isize 即 i64（S5b0，S5 设计 §3.2）
  assert.equal(tyStr(ts.get("t") ?? null), "str");
  assert.equal(tyStr(ts.get("u") ?? null), "String");
});

test("T3 节点类型：用户函数签名返回与字段下钻", () => {
  const m = modelOf(`
struct Box { n: i64, inner: heap Box? }
fn make() -> Box { return Box { n: 0, inner: null } }
fn f() {
  val b = make()
  val x = b.n
  val p = b.inner
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("b") ?? null), "Box");
  assert.equal(tyStr(ts.get("x") ?? null), "i64");
  assert.equal(tyStr(ts.get("p") ?? null), "heap Box?");
});

test("T4 节点类型：泛型结构体字段按实参代换", () => {
  const m = modelOf(`
struct Pair<T> { a: T, k: i64 }
fn f(p: Pair<str>) {
  val x = p.a
  val k = p.k
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("x") ?? null), "str");
  assert.equal(tyStr(ts.get("k") ?? null), "i64");
});

test("T5 节点类型：T? / unwrap / index / 泛型 Vec 元素", () => {
  const m = modelOf(`
fn f(v: Vec<i64>, s: str, opt: i64?) {
  val a = v.get(0)
  val b = v.get_opt(2)
  val c = opt?
  val d = s[0..1]
  val e = v[0]
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("a") ?? null), "i64");
  assert.equal(tyStr(ts.get("b") ?? null), "i64?");
  assert.equal(tyStr(ts.get("c") ?? null), "i64");
  assert.equal(tyStr(ts.get("d") ?? null), "str");
  assert.equal(tyStr(ts.get("e") ?? null), "i64");
});

// --------------------------------------------------------------------------
// isView / storageClass / needsDrop
// --------------------------------------------------------------------------

test("T6 isView：标量 / String / str / []T / 闭包 / 视图字段传染", () => {
  const m = modelOf(`
struct Req { path: str, body: heap Buf }
struct Buf { data: [8]u8 }
struct Plain { n: i64, flag: bool }
enum Msg { Text(str), Nop }
enum E2 { A(i64), B }
fn f() {}
`);
  assert.equal(isView(m, name_("str")), true);
  assert.equal(isView(m, sliceOf(i64)), true);
  assert.equal(isView(m, name_("String")), false);
  assert.equal(isView(m, name_("literal")), false);
  assert.equal(isView(m, i64), false);
  assert.equal(isView(m, name_("Req")), true); // 含视图字段传染（core/03 §1.1）
  assert.equal(isView(m, name_("Plain")), false);
  assert.equal(isView(m, name_("Msg")), true); // 枚举负载传染
  assert.equal(isView(m, name_("E2")), false);
  assert.equal(isView(m, starOf(name_("Plain"))), false);
  assert.equal(isView(m, optOf(name_("str"))), true);
  assert.equal(
    isView(m, { kind: "closure", params: [i64], modes: [null], ret: i64 }),
    true,
    "fn(A)->B 类型级保守为视图",
  );
  // 裸类型形参按“可能含视图”取真
  assert.equal(isView(m, name_("T"), new Set(["T"])), true);
  assert.equal(isView(m, name_("T")), false);
});

test("T7 storageClass：unique / shared / trivial 三分", () => {
  const m = modelOf(`
struct Wrap { s: String }
struct Own { v: Vec<i64> }
enum Ev { H(heap Own), L(i64) }
fn f() {}
`);
  assert.equal(storageClass(m, i64), "trivial");
  assert.equal(storageClass(m, name_("str")), "trivial");
  assert.equal(storageClass(m, name_("String")), "shared");
  assert.equal(storageClass(m, name_("Vec", [i64])), "unique");
  assert.equal(storageClass(m, starOf(name_("Wrap"))), "unique");
  assert.equal(storageClass(m, name_("Wrap")), "shared");
  assert.equal(storageClass(m, name_("Own")), "unique");
  assert.equal(storageClass(m, name_("Ev")), "unique");
  assert.equal(storageClass(m, { kind: "array", elem: i64 }), "trivial");
  assert.equal(needsDrop(m, name_("String")), true);
  assert.equal(needsDrop(m, name_("str")), false);
});

// --------------------------------------------------------------------------
// selType / elemType / fieldType
// --------------------------------------------------------------------------

test("T8 selType：变体下标 / 变体字段 / some / elem 下钻", () => {
  const m = modelOf(`
struct Buf { d: [4]u8 }
enum Packet { Data(heap Buf, i64), Meta { tag: String }, Nop }
fn f(p: Packet, v: Vec<i64>, o: i64?) {}
`);
  const packet = name_("Packet");
  assert.equal(
    tyStr(selType(m, packet, [{ kind: "variantIndex", variant: "Data", index: 0 }])),
    "heap Buf",
  );
  assert.equal(
    tyStr(selType(m, packet, [{ kind: "variantField", variant: "Meta", field: "tag" }])),
    "String",
  );
  assert.equal(tyStr(selType(m, optOf(i64), [{ kind: "some" }])), "i64");
  assert.equal(tyStr(selType(m, name_("Vec", [i64]), [{ kind: "elem" }])), "i64");
  assert.equal(tyStr(selType(m, name_("Vec", [i64]), [{ kind: "index" }])), "i64");
  assert.equal(tyStr(elemType(name_("String"))), "char");
  assert.equal(tyStr(fieldType(m, packet, "nope")), "<null>");
});

// --------------------------------------------------------------------------
// builtins 表：模态 / 返回 / 视图来源（与 surface/03 交叉核对）
// --------------------------------------------------------------------------

test("T9 builtins：surface/03 关键 API 的模态与视图来源", () => {
  const asStr = BUILTIN_METHODS.get("String.as_str");
  assert.ok(asStr !== undefined);
  assert.equal(asStr.sig.params[0]?.mode, null);
  assert.equal(asStr.retView, "selfPlace");
  const strSlice = BUILTIN_METHODS.get("str.slice");
  assert.ok(strSlice !== undefined);
  assert.equal(strSlice.retView, "selfIn");
  const pushStr = BUILTIN_METHODS.get("String.push_str");
  assert.ok(pushStr !== undefined);
  assert.equal(pushStr.sig.params[0]?.mode, "mut");
  const vecPush = BUILTIN_METHODS.get("Vec.push");
  assert.ok(vecPush !== undefined);
  assert.equal(vecPush.sig.params[0]?.mode, "mut");
  assert.equal(vecPush.sig.params[1]?.mode, "own");
  const fromStr = BUILTIN_FUNCS.get("String.from_str");
  assert.ok(fromStr !== undefined);
  assert.equal(tyStr(fromStr.sig.ret), "String");
  // Q3：print 不在表内
  assert.equal(BUILTIN_METHODS.has("print"), false);
  assert.equal(BUILTIN_FUNCS.has("print"), false);
  assert.equal(BUILTIN_FUNCS.has("String.from"), false);
});

// --------------------------------------------------------------------------
// 借用绑定产生点：desugar 标记
// --------------------------------------------------------------------------

test("T10 desugar：match 变体绑定为 borrow + variantIndex", () => {
  const m = modelOf(`
enum Packet { Data(heap Buf), Nop }
struct Buf { d: [4]u8 }
fn f(p: Packet) {
  match p {
    Packet.Data(b) -> 1
    Packet.Nop -> 0
  }
}
`);
  const bs = bindsOf(m, "f");
  assert.equal(bs.length, 1);
  assert.equal(bs[0].name, "b");
  assert.equal(bs[0].borrow, "borrow");
  assert.deepEqual(
    bs[0].sel?.map((s) => s.kind),
    ["variantIndex"],
  );
  assert.equal(bs[0].host?.kind, "ident");
});

test("T11 desugar：if is / guard is 产生借用绑定", () => {
  const m = modelOf(`
enum Packet { Data(heap Buf), Nop }
struct Buf { d: [4]u8 }
fn f(p: Packet) -> i64 {
  guard p is Packet.Data(b) else { return 0 }
  if p is Packet.Data(c) { return 1 }
  return 0
}
`);
  const bs = bindsOf(m, "f");
  assert.equal(bs.length, 2);
  assert.equal(bs[0].name, "b");
  assert.equal(bs[0].borrow, "borrow");
  assert.equal(bs[1].name, "c");
  assert.equal(bs[1].borrow, "borrow");
});

test("T12 desugar：for 元素为 borrow、own 元素为 consume、区间为普通绑定", () => {
  const m = modelOf(`
fn f(v: Vec<i64>, w: Vec<i64>, n: i64) {
  for x in v {}
  for own y in own w {}
  for i in 0..n {}
}
`);
  const bs = bindsOf(m, "f");
  assert.equal(bs[0].name, "x");
  assert.equal(bs[0].borrow, "borrow");
  assert.equal(bs[1].name, "y");
  assert.equal(bs[1].borrow, "consume");
  assert.equal(bs[2].name, "i");
  assert.equal(bs[2].borrow, null);
  assert.equal(tyStr(bs[2].ty), "i64");
});

test("T13 desugar：双绑定 for i, x 下标为普通绑定", () => {
  const m = modelOf(`
fn f(v: Vec<i64>) {
  for i, x in v.enumerate() {}
}
`);
  const bs = bindsOf(m, "f");
  assert.equal(bs.length, 2);
  assert.equal(bs[0].name, "i");
  assert.equal(bs[0].borrow, null);
  assert.equal(bs[1].name, "x");
  assert.equal(bs[1].borrow, "borrow");
});

// --------------------------------------------------------------------------
// checkModule 层行为：借用绑定的拥有关系、mut self、unknownSites
// --------------------------------------------------------------------------

test("T14 借用绑定：own 借用载荷报 E0211，own 模式可移交", () => {
  const { diagnostics } = checkModuleReport(
    parseSrc(`
enum Packet { Data(heap Buf), Nop }
struct Buf { d: [4]u8 }
fn take(own b: heap Buf) {}
fn f(p: Packet) {
  if p is Packet.Data(b) { take(own b) }
}
`).ast,
  );
  assert.deepEqual(
    diagnostics.map((d) => d.code),
    ["E0211_IMPLICIT_MOVE_FORBIDDEN"],
  );
});

test("T15 own 模式消费宿主：f(own b) 不报错；宿主已被消费再用报 E0201", () => {
  const ok = checkModuleReport(
    parseSrc(`
enum Packet { Data(heap Buf), Nop }
struct Buf { d: [4]u8 }
fn take(own b: heap Buf) {}
fn f(own p: Packet) {
  if p is Packet.Data(own b) { take(own b) }
}
`).ast,
  );
  assert.deepEqual(ok.diagnostics.map((d) => d.code), []);
  const moved = checkModuleReport(
    parseSrc(`
enum Packet { Data(heap Buf), Nop }
struct Buf { d: [4]u8 }
fn take(own b: heap Buf) {}
fn use(p: Packet) {}
fn f(own p: Packet) {
  if p is Packet.Data(own b) { take(own b) }
  use(p)
}
`).ast,
  );
  assert.deepEqual(moved.diagnostics.map((d) => d.code), ["E0201_USE_AFTER_OWN"]);
});

test("T16 mut self 内建方法：own 形参与 var 合法，val 报 E0106", () => {
  const ok = checkModuleReport(
    parseSrc(`
fn f(own v: Vec<i64>) {
  v.push(1)
}
fn g() {
  var s: String = String.from_str("a")
  s.push_str("b")
}
`).ast,
  );
  assert.deepEqual(ok.diagnostics.map((d) => d.code), []);
  const bad = checkModuleReport(
    parseSrc(`
fn g() {
  val s: String = String.from_str("a")
  s.push_str("b")
}
`).ast,
  );
  assert.deepEqual(bad.diagnostics.map((d) => d.code), ["E0106_READONLY_PARAM_MUTATION"]);
});

test("T17 v[i].add(...) 下标位置可变（A3-P2 不回归）", () => {
  const { diagnostics } = checkModuleReport(
    parseSrc(`
struct Item { n: i64 }
impl Item {
  fn add(mut self, k: i64) {}
}
fn good(mut v: Vec<Item>, i: i64) {
  v[i].add(v.len())
}
`).ast,
  );
  assert.deepEqual(
    diagnostics.map((d) => d.code),
    [],
  );
});

// S5e（S5 设计 §3.3，台账 D13）：外部成员不再留空——推不出的外部调用显式定型为 `<ext_opaque>` 并带 `ext` 标记，
// 不报诊断，也不再计入 unknownSites（覆盖不变式：unknownSites 降到 0）。原断言是 M2 Q4 口径（≥2）。
test("T18 外部成员：推不出的外部调用显式定型，不报诊断，unknownSites 为 0", () => {
  const r = checkModuleReport(
    parseSrc(`
import ext.{mystery_call, unknown_fn, UnknownT}
fn f(x: UnknownT) {
  match mystery_call() { y -> { } }
  match unknown_fn(x) { z -> { } }
}
`).ast,
  );
  assert.deepEqual(r.diagnostics.map((d) => d.code), []);
  assert.equal(r.unknownSites, 0, `unknownSites=${r.unknownSites} 应为 0`);
});

test("T19 闭包节点：捕获表随行，own 捕获移交、mut 捕获需可变", () => {
  const m = modelOf(`
fn f() {
  var a: i64 = 0
  val g = fn[mut a](x: i64) -> i64 { return a + x }
}
`);
  const bs = bindsOf(m, "f");
  const g = bs.find((b) => b.name === "g");
  assert.ok(g !== undefined);
  assert.equal(g.init.kind, "closure");
  if (g.init.kind === "closure") {
    assert.equal(g.init.captures.length, 1);
    assert.equal(g.init.captures[0].name, "a");
    assert.equal(g.init.captures[0].mode, "mut");
    assert.equal(g.init.params.length, 1);
  }
  const bad = checkModuleReport(
    parseSrc(`
fn f() {
  val a: i64 = 0
  val g = fn[mut a](x: i64) -> i64 { return a + x }
}
`).ast,
  );
  assert.deepEqual(bad.diagnostics.map((d) => d.code), ["E0106_READONLY_PARAM_MUTATION"]);
});

test("T20 opaque 路径保留：String.from_str 关联函数定型", () => {
  const m = modelOf(`
fn f() {
  val s: String = String.from_str("a")
  val n = s.len()
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("s") ?? null), "String");
  assert.equal(tyStr(ts.get("n") ?? null), "i64"); // 节点的 `ty` 已规范化：64 位上 isize 即 i64（S5b0，S5 设计 §3.2）
});

// --------------------------------------------------------------------------
// C3.7 复验修复（M2 独立复验 M2-1、m-1）
// --------------------------------------------------------------------------

test("T21 借用绑定按载荷分流：TrivialCopy 载荷不写 own、SharedValue 载荷可 own，四个产生点一致（core/02 §4.1，D114）", () => {
  const cases: [string, string][] = [
    ["if is / i64", `fn take(own n: i64) {}\nfn f(m: i64?) {\n  if m is some(x) { take(x) }\n}`],
    ["if is / String", `fn keep(own s: String) {}\nfn f(m: String?) {\n  if m is some(s) { keep(own s) }\n}`],
    ["guard is", `fn take(own n: i64) {}\nfn f(m: i64?) {\n  guard m is some(x) else { return }\n  take(x)\n}`],
    ["match", `enum Msg { Num(i64), Nop }\nfn take(own n: i64) {}\nfn f(m: Msg) {\n  match m {\n    Msg.Num(x) -> take(x)\n    Msg.Nop -> {}\n  }\n}`],
    ["for", `fn take(own n: i64) {}\nfn f(v: Vec<i64>) {\n  for x in v { take(x) }\n}`],
  ];
  for (const [name, src] of cases) {
    const { diagnostics } = checkModuleReport(parseSrc(src).ast);
    assert.deepEqual(diagnostics.map((d) => d.code), [], name);
  }
});

test("T22 借用绑定按载荷分流：UniqueMove 载荷仍禁 own（T14 的反面不回归）", () => {
  const { diagnostics } = checkModuleReport(
    parseSrc(`
struct Node { v: i64 }
fn take(own n: heap Node) {}
fn f(v: Vec<heap Node>) {
  for x in v { take(own x) }
}
`).ast,
  );
  assert.deepEqual(diagnostics.map((d) => d.code), ["E0211_IMPLICIT_MOVE_FORBIDDEN"]);
});

test("T23 new 非 heap 类型头：已放开的 gc 得 <gc><Doc>，仍 deferred 的 shared 得未知（m-1；2026-11-28 S2.4-1 放开 gc）", () => {
  const m = modelOf(`
struct Doc { n: i64 }
fn f() {
  val g = new gc Doc { n: 1 }
  val s = new shared Doc { n: 1 }
  val h = new heap Doc { n: 1 }
}
`);
  const ts = bindTypes(m, "f");
  assert.equal(tyStr(ts.get("g") ?? null), "<gc><Doc>");
  assert.equal(tyStr(ts.get("s") ?? null), "<?>");
  assert.equal(tyStr(ts.get("h") ?? null), "heap Doc");
});

test("T24 二元算术/位运算与移位期望类型下传及字面量移位位宽检查（S1.4b-1 / T-5）", () => {
  const ok = checkModuleReport(
    parseSrc(`
fn f() -> u64 {
  val x: i64 = 1 + 2
  val m: u64 = (1 << 8) - 1
  val s: u8 = 1 << 7
  return m + x.as<u64>() + s.as<u64>()
}
`).ast,
  );
  assert.deepEqual(ok.diagnostics.map((d) => d.code), []);

  const bad64 = checkModuleReport(
    parseSrc(`
fn f() {
  val m: u64 = 1 << 64
}
`).ast,
  );
  assert.deepEqual(bad64.diagnostics.map((d) => d.code), ["E0313_LITERAL_OUT_OF_RANGE"]);

  const badNeg = checkModuleReport(
    parseSrc(`
fn f() {
  val m: i32 = 1 >> -1
}
`).ast,
  );
  assert.deepEqual(badNeg.diagnostics.map((d) => d.code), ["E0313_LITERAL_OUT_OF_RANGE"]);
});

console.log(`\n${passed} passed`);
