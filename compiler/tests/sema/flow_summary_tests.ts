// C3.5 K-1 两层摘要产物化 + M2 剩余诊断码锁定测试
// 覆盖：FlowImpl 序列化 / 依赖键 / implWithinContract 自检、
// A4-P3 → A4-N4 相邻构建差分（W0202）、FlowContract 注明“此处使用签名契约”（K1 §5.4）、
// E0212 隐式捕获、E0216 隐式存储解引用、E0219 / E0220 / E0221 drop 三则、
// E0225 copy 捕获、E0226 视图类型 drop 钩子（core/02 §2.3 / §3.4 / §4.6；next/00 §6.1）。

import assert from "node:assert/strict";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { checkModule, checkModuleReport } from "../../src/sema/check.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { desugarModule } from "../../src/hir/desugar.ts";
import { checkOwnership } from "../../src/verify/ownership_checker.ts";
import {
  buildSummaries,
  contractEdges,
  diffSummaries,
  implWithinContract,
  parseSummaries,
  serializeSummaries,
} from "../../src/verify/flow_summary.ts";

function diags(src: string): { code: string; message: string }[] {
  const lx = lex(src, "test.jn");
  const pr = parseTokens(lx.tokens, "test.jn");
  if (pr.file === null) return [];
  return checkModule(pr.file).map((d) => ({ code: d.code, message: d.message }));
}

function codes(src: string): string[] {
  return diags(src).map((d) => d.code);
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

function expect(src: string, wanted: string[]): void {
  const got = codes(src);
  for (const c of wanted) {
    if (!got.includes(c)) throw new Error(`期望 ${c}，实际 [${got.join(", ") || "无诊断"}]`);
  }
}

function clean(src: string): void {
  const got = codes(src).filter((c) => c !== "E0109_ENTRY_POINT_MISSING");
  if (got.length > 0) throw new Error(`期望零诊断，实际 [${got.join(", ")}]`);
}

// ---------- 构建产物：FlowImpl 序列化 / 差分 ----------

/** 解析 + 脱糖 + 检查，返回模型与 FlowImpl 产物 */
function build(src: string): {
  model: ReturnType<typeof desugarModule>;
  impls: ReturnType<typeof checkOwnership>["flowImpls"];
  diags: readonly { code: string }[];
} {
  const lx = lex(src, "build.jn");
  const pr = parseTokens(lx.tokens, "build.jn");
  assert.ok(pr.file !== null, "测试源码须可解析");
  const resolved = resolveModule(pr.file, []);
  const model = desugarModule(pr.file, resolved.opaque);
  const rep = checkOwnership(model);
  return { model, impls: rep.flowImpls, diags: rep.diagnostics };
}

// 35 号 A4-P3：上游第 1 版基线
const A4_P3 = `pub fn pick(a: str, b: str) -> str {
  return a
}
`;

// 35 号 A4-N4：上游第 2 版，ret 边由 {a} 扩为 {a, b}
const A4_N4 = `pub fn pick(a: str, b: str) -> str {
  if a.len() > 0 {
    return a
  }
  return b
}
`;

// T1 摘要序列化：A4-P3 产出 FlowImpl(pick) = {in:a}
test("T1 A4-P3 构建产物 FlowImpl(pick) = {in:a}", () => {
  const { model, impls } = build(A4_P3);
  const impl = impls.get("pick");
  assert.ok(impl !== undefined, "pick 须产出 FlowImpl");
  assert.deepEqual([...impl.ret].sort(), ["in:a"]);
  const { file, violations } = buildSummaries(model, impls);
  assert.equal(violations.length, 0, "实现摘要不得超出契约");
  assert.equal(file.fns["pick"]?.impl.ret.join(","), "in:a");
});

// T2 序列化往返稳定（键序稳定、可落盘比对）
test("T2 摘要序列化 / 解析往返一致", () => {
  const { model, impls } = build(A4_P3);
  const { file } = buildSummaries(model, impls);
  const back = parseSummaries(serializeSummaries(file));
  assert.deepEqual(back, file);
});

// T3 相邻构建差分：A4-P3 → A4-N4 边集扩大报 W0202（K1 §7 第 8 条 / 35 号 A4）
test("T3 A4-P3 → A4-N4 差分报 W0202 {a}→{a,b}", () => {
  const b1 = build(A4_P3);
  const b2 = build(A4_N4);
  const f1 = buildSummaries(b1.model, b1.impls).file;
  const f2 = buildSummaries(b2.model, b2.impls).file;
  const out = diffSummaries(f1, f2);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.code, "W0202_FLOW_IMPL_WIDENED");
  assert.ok(out[0]?.message.includes("pick"));
  assert.ok(out[0]?.message.includes("in:b"), `差分应列出新增边 in:b：${out[0]?.message}`);
});

// T4 差分不敏感于：新增函数、边集收窄、无变化
test("T4 差分忽略新增函数 / 收窄 / 不变", () => {
  const b1 = build(A4_P3);
  const b2 = build(A4_N4);
  const f1 = buildSummaries(b1.model, b1.impls).file;
  const f2 = buildSummaries(b2.model, b2.impls).file;
  // 自身比对零差分
  assert.equal(diffSummaries(f1, f1).length, 0);
  // 反向（收窄）不报
  assert.equal(diffSummaries(f2, f1).length, 0);
  // 新增函数（prev 无对应项）不报
  const extra = build(`pub fn pick(a: str, b: str) -> str { return a }
pub fn extra(a: str) -> str { return a }
`);
  const f3 = buildSummaries(extra.model, extra.impls).file;
  assert.equal(diffSummaries(f1, f3).length, 0);
});

// T5 implWithinContract 自检：手工构造契约外令牌被检出
test("T5 implWithinContract 检出契约外令牌", () => {
  const { model } = build(A4_P3);
  const sig = model.sigs.get("pick");
  assert.ok(sig !== undefined);
  const bad = { ret: new Set(["local:x@9"]), dests: new Map<string, Set<string>>() };
  const v = implWithinContract(model, bad, sig);
  assert.equal(v.length, 1);
  assert.ok(v[0]!.includes("local:x@9"));
  const edges = contractEdges(model, sig);
  assert.ok(edges.has("in:a") && edges.has("in:b") && edges.has("static"));
});

// ---------- FlowContract 注明（K1 §5.4 / 35 号 A4-N3） ----------

// T6 函数值被调回退契约：temp 令牌经契约边，诊断注明“此处使用签名契约”
test("T6 A4-N3 函数值调用 E0207 注明签名契约", () => {
  const ds = diags(`fn make_temp() -> String {
  return String.from_str("t")
}
fn bad(x: str, f: fn(str, str) -> str) -> i64 {
  val r: str = f(x, make_temp().as_str())
  return r.len()
}`);
  const hit = ds.find((d) => d.code === "E0207_LOCAL_VIEW_RETURN_ESCAPE");
  assert.ok(hit !== undefined, `期望 E0207，实际 [${ds.map((d) => d.code).join(", ")}]`);
  assert.ok(hit.message.includes("此处使用签名契约"), `契约注明缺失：${hit.message}`);
});

// T7 直接调用按 FlowImpl：A4-P2 零诊断（多源保守误拒已收回）
test("T7 A4-P2 直接调用按 FlowImpl 零诊断", () => {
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

// ---------- E0212 隐式闭包捕获（next/00 §6.1 / core/02 §4.6） ----------

test("T8 未列捕获的外层绑定 → E0212", () => {
  expect(`fn bad() {
  val n: i64 = 1
  val f = fn(x: i64) -> i64 { x + n }
}`, ["E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN"]);
});

test("T9 列入捕获表 fn[n] 合法", () => {
  clean(`fn ok() {
  val n: i64 = 1
  val f = fn[n](x: i64) -> i64 { x + n }
}`);
});

test("T10 闭包体内层绑定遮蔽外层名不报", () => {
  clean(`fn ok() {
  val n: i64 = 1
  val f = fn(x: i64) -> i64 {
    val n: i64 = x
    return n + 1
  }
}`);
});

test("T11 体内隐式捕获 mut 形参 → E0212", () => {
  expect(`fn bad(mut s: String) {
  val f = fn() -> i64 { s.len() }
}`, ["E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN"]);
});

// ---------- E0216 隐式存储解引用（core/02 §2.3） ----------

test("T12 heap Node 传给 Node 形参 → E0216", () => {
  expect(`struct Node { v: i64 }
fn use_node(n: Node) {}
fn bad(p: heap Node) {
  use_node(p)
}`, ["E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN"]);
});

test("T13 heap 接收者调方法合法（自动解引用属调用协议）", () => {
  clean(`struct Node { v: i64 }
impl Node { fn value(self) -> i64 { return self.v } }
fn ok(p: heap Node) -> i64 {
  return p.value()
}`);
});

test("T14 heap Node 传给 heap Node 形参合法", () => {
  clean(`struct Node { v: i64 }
fn use_ptr(p: heap Node) {}
fn ok(p: heap Node) {
  use_ptr(p)
}`);
});

// ---------- E0219 / E0220 / E0221 drop 三则（core/02 §3.4） ----------

test("T15 drop 钩子里 own self → E0219", () => {
  expect(`struct Res { fd: i64 }
fn close(own r: Res) {}
impl Res {
  fn drop(own self) {
    close(own self)
  }
}`, ["E0219_DROP_HOOK_CONSUMES_SELF"]);
});

test("T16 drop 钩子里写字段合法", () => {
  clean(`struct Res { fd: i64 }
fn log(n: i64) {}
impl Res {
  fn drop(own self) {
    log(self.fd)
  }
}`);
});

test("T17 直接调用 drop 钩子 → E0220", () => {
  expect(`struct Res { fd: i64 }
impl Res { fn drop(own self) {} }
fn bad(own r: Res) {
  r.drop()
}`, ["E0220_DIRECT_DROP_HOOK_CALL"]);
});

test("T18 drop r 语句合法", () => {
  clean(`struct Res { fd: i64 }
impl Res { fn drop(own self) {} }
fn ok(own r: Res) {
  drop r
}`);
});

test("T19 drop TrivialCopy → E0221", () => {
  expect(`fn bad() {
  val n: i64 = 1
  drop n
}`, ["E0221_DROP_NOTHING_TO_RELEASE"]);
});

test("T20 drop Vec 合法（NeedsDrop）", () => {
  clean(`fn ok() {
  val v: Vec<i64> = Vec.new()
  drop v
}`);
});

// ---------- E0225 copy 捕获 / E0226 视图类型 drop 钩子 ----------

test("T21 copy 捕获 Vec → E0225", () => {
  expect(`fn bad() {
  val v: Vec<i64> = Vec.new()
  val f = fn[copy v](x: i64) -> i64 { x }
}`, ["E0225_COPY_CAPTURE_NOT_COPYABLE"]);
});

test("T22 copy 捕获视图 str → E0225", () => {
  expect(`fn bad(s: str) {
  val f = fn[copy s](x: i64) -> i64 { x }
}`, ["E0225_COPY_CAPTURE_NOT_COPYABLE"]);
});

test("T23 copy 捕获 i64 合法", () => {
  clean(`fn ok() {
  val n: i64 = 1
  val f = fn[copy n](x: i64) -> i64 { x + n }
}`);
});

test("T24 视图类型定义 drop 钩子 → E0226", () => {
  expect(`struct Line { text: str }
impl Line {
  fn drop(own self) {}
}`, ["E0226_DROP_HOOK_ON_VIEW_TYPE"]);
});

test("T25 含 String 字段的类型定义 drop 合法", () => {
  clean(`struct Line { text: String }
impl Line {
  fn drop(own self) {}
}`);
});
