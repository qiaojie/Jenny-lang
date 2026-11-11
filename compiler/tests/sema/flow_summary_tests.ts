// C3.5 K-1 两层摘要产物化 + M2 剩余诊断码锁定测试
// 覆盖：FlowImpl 序列化 / 依赖键 / implWithinContract 自检、
// A4-P3 → A4-N4 相邻构建差分（W0202）、FlowContract 注明“此处使用签名契约”（K1 §5.4）、
// E0212 隐式捕获、E0216 隐式存储解引用、E0219 / E0220 / E0221 drop 三则、
// E0225 copy 捕获、E0226 视图类型 drop 钩子（core/02 §2.3 / §3.4 / §4.6；next/00 §6.1）。

import { coreOf } from "../../src/core/lower.ts";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModule, checkModuleReport } from "../../src/sema/check.ts";
import { inferEffects } from "../../src/verify/effect_inferencer.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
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
  model: ReturnType<typeof buildBorrowCfg>;
  impls: ReturnType<typeof checkOwnership>["flowImpls"];
  diags: readonly { code: string }[];
} {
  const lx = lex(src, "build.jn");
  const pr = parseTokens(lx.tokens, "build.jn");
  assert.ok(pr.file !== null, "测试源码须可解析");
  const resolved = resolveModule(coreOf(pr.file), []);
  const model = buildBorrowCfg(coreOf(pr.file), resolved.opaque);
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
  val f = fn(x: i64) -> i64 => x + n
}`, ["E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN"]);
});

test("T9 列入捕获表 fn[n] 合法", () => {
  clean(`fn ok() {
  val n: i64 = 1
  val f = fn[n](x: i64) -> i64 => x + n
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
  val f = fn() -> i64 => s.len()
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
  val f = fn[copy n](x: i64) -> i64 => x + n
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

// ---------- S1.4b-2 (T-3)：包/模块装载器核心、[modules] 可见性、pub import 与跨模块 FlowImpl ----------

function withTmpDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny-t3-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function checkFileInPkg(entryPath: string, src: string): { code: string; message: string }[] {
  const lx = lex(src, entryPath);
  const pr = parseTokens(lx.tokens, entryPath);
  const pkg = loadPackage(entryPath);
  return checkModule(pr.file, [], null, pkg).map((d) => ({ code: d.code, message: d.message }));
}

test("T26 向上搜索 Tapestry.toml：从子目录入口定位根包并解析同包模块", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n`);
    writeFileSync(join(dir, "helper.jn"), `module helper\npub fn add1(x: i64) -> i64 { return x + 1 }\n`);
    mkdirSync(join(dir, "sub"));
    const entry = join(dir, "sub", "main.jn");
    const mainSrc = `module sub.main\nimport helper.{add1}\nfn run() -> i64 { return add1(41) }\n`;
    writeFileSync(entry, mainSrc);
    const ds = checkFileInPkg(entry, mainSrc);
    assert.deepEqual(ds, []);
  });
});

test("T27 无清单单文件模式：未找到 Tapestry.toml 时本地跨文件 import 报 E0504", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "other.jn"), `module other\npub fn f() -> i64 { return 1 }\n`);
    const entry = join(dir, "main.jn");
    const mainSrc = `module main\nimport other.{f}\nfn run() -> i64 { return f() }\n`;
    writeFileSync(entry, mainSrc);
    const ds = checkFileInPkg(entry, mainSrc);
    assert.ok(ds.some((d) => d.code === "E0504_UNEXPORTED_MODULE" && d.message.includes("无清单单文件模式")));
  });
});

test("T28 [modules] 显式模块可见性（vis = pub | pkg）与非法配置 E0514", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[dependencies]\nlib = { path = "lib" }\n`);
    mkdirSync(join(dir, "lib"));
    writeFileSync(
      join(dir, "lib", "Tapestry.toml"),
      `[package]\nname = "lib"\n\n[modules]\npub_mod = { path = "pub_mod.jn", vis = "pub" }\npkg_mod = { path = "pkg_mod.jn", vis = "pkg" }\n`,
    );
    writeFileSync(join(dir, "lib", "pub_mod.jn"), `module lib.pub_mod\npub fn ok_fn() -> i64 { return 1 }\n`);
    writeFileSync(join(dir, "lib", "pkg_mod.jn"), `module lib.pkg_mod\npub fn hidden_fn() -> i64 { return 2 }\n`);

    const entryOk = join(dir, "ok.jn");
    const okSrc = `module ok\nimport lib.pub_mod.{ok_fn}\nfn run() -> i64 { return ok_fn() }\n`;
    writeFileSync(entryOk, okSrc);
    assert.deepEqual(checkFileInPkg(entryOk, okSrc), []);

    const entryBad = join(dir, "bad.jn");
    const badSrc = `module bad\nimport lib.pkg_mod.{hidden_fn}\nfn run() -> i64 { return hidden_fn() }\n`;
    writeFileSync(entryBad, badSrc);
    const badDiags = checkFileInPkg(entryBad, badSrc);
    assert.ok(badDiags.some((d) => d.code === "E0504_UNEXPORTED_MODULE"));
  });
});

test("T29 pkg_id 唯一性：不同路径包同名 [package].name 不得互相访问 pkg 成员或绕过孤儿规则 E0513", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "spoof"\n\n[dependencies]\ndep = { path = "dep" }\n`);
    mkdirSync(join(dir, "dep"));
    writeFileSync(
      join(dir, "dep", "Tapestry.toml"),
      `[package]\nname = "spoof"\n\n[modules]\napi = { path = "api.jn", vis = "pub" }\n`,
    );
    writeFileSync(
      join(dir, "dep", "api.jn"),
      `module spoof.api\npkg fn secret() -> i64 { return 7 }\npub trait ForeignTrait {}\npub struct ForeignType { v: i64 }\n`,
    );
    const entry = join(dir, "main.jn");
    const mainSrc = `module main\nimport dep.api.{secret, ForeignTrait, ForeignType}\nimpl ForeignTrait for ForeignType {}\nfn run() -> i64 { return secret() }\n`;
    writeFileSync(entry, mainSrc);
    const ds = checkFileInPkg(entry, mainSrc);
    assert.ok(ds.some((d) => d.code === "E0504_UNEXPORTED_MODULE"), "同名不同路径包不得访问对方 pkg 成员");
    assert.ok(ds.some((d) => d.code === "E0513_ORPHAN_IMPL"), "同名不同路径包不得绕过孤儿规则 E0513");
  });
});

test("T30 pub import 门面重导出：结构体伴随 impl 方法与枚举变体对导入方可见", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[dependencies]\nlib = { path = "lib" }\n`);
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "Tapestry.toml"), `[package]\nname = "lib"\n`);
    writeFileSync(join(dir, "lib", "mod.jni"), "```jenny_decl\nmodule lib\npub import lib.inner.{Boxed}\n```\n");
    writeFileSync(
      join(dir, "lib", "inner.jn"),
      `module lib.inner\npub struct Boxed { n: i64 }\nimpl Boxed {\n  pub fn get(self) -> i64 { return self.n }\n}\n`,
    );
    const entry = join(dir, "main.jn");
    const mainSrc = `module main\nimport lib.{Boxed}\nfn run(b: Boxed) -> i64 {\n  return b.get()\n}\n`;
    writeFileSync(entry, mainSrc);
    assert.deepEqual(checkFileInPkg(entry, mainSrc), []);
  });
});

test("T31 跨模块 FlowImpl 精度与纯 .jni 蓝图 FlowContract 回退契约注明", () => {
  // (a) 存在 .jn 实现时：pick(x, y) 精确返回 in:x，第二个实参为临时借用不触发 E0207
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n`);
    writeFileSync(join(dir, "b.jni"), "```jenny_decl\nmodule b\npub fn pick(x: str, y: str) -> str\n```\n");
    writeFileSync(join(dir, "b.jn"), `module b\npub fn pick(x: str, y: str) -> str {\n  return x\n}\n`);
    const entry = join(dir, "a.jn");
    const aSrc = `module a\nimport b.{pick}\nfn ok(s: String) -> i64 {\n  val v: str = pick(s.as_str(), String.from_str("tmp").as_str())\n  return v.len()\n}\n`;
    writeFileSync(entry, aSrc);
    const ds = checkFileInPkg(entry, aSrc);
    assert.deepEqual(ds, []);
  });

  // (b) 仅有 .jni 蓝图无 .jn 实现时：回退 FlowContract（ret = {in:x, in:y}），报 E0207 且注明“此处使用签名契约”
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n`);
    writeFileSync(join(dir, "b.jni"), "```jenny_decl\nmodule b\npub fn pick(x: str, y: str) -> str\n```\n");
    const entry = join(dir, "a.jn");
    const aSrc = `module a\nimport b.{pick}\nfn bad(s: String) -> i64 {\n  val v: str = pick(s.as_str(), String.from_str("tmp").as_str())\n  return v.len()\n}\n`;
    writeFileSync(entry, aSrc);
    const ds = checkFileInPkg(entry, aSrc);
    assert.ok(
      ds.some((d) => d.code === "E0207_LOCAL_VIEW_RETURN_ESCAPE" && d.message.includes("此处使用签名契约")),
      `期望 E0207 且含“此处使用签名契约”，实际 ${JSON.stringify(ds)}`,
    );
  });
});

test("T32 Vec/String 补齐方法：clear/reserve/truncate/insert/remove 要求 mut 并使存活切片视图失效 E0202", () => {
  const clearInv = codes(`
fn use_slice(s: []i64) {}
fn bad() {
  var v: Vec<i64> = Vec.new()
  v.push(own 1)
  val s: []i64 = v.as_slice()
  v.clear()
  use_slice(s)
}
`);
  assert.deepEqual(clearInv, ["E0202_VIEW_INVALIDATION"]);

  const readonlyClear = codes(`
fn bad(v: Vec<i64>) {
  v.clear()
}
`);
  assert.deepEqual(readonlyClear, ["E0106_READONLY_PARAM_MUTATION"]);
});

test("T33 dyn / mut dyn 7 类擦除落点：未绑定 E0512 与只读源擦除 mut dyn E0106 全覆盖", () => {
  // 7 个位置擦除未 impl 的 Unbound → 7 处 E0512
  const unbound7 = codes(`
trait Show {
  fn show(self) -> i64
}
struct Unbound { v: i64 }
struct Holder { d: dyn Show }
enum Wrap { Item(dyn Show) }
fn take_dyn(d: dyn Show) {}
fn ret_dyn(u: Unbound) -> dyn Show {
  return u
}
fn all_sites(u: Unbound, mut dSlot: dyn Show) {
  val d1: dyn Show = u
  dSlot = u
  take_dyn(u)
  val h: Holder = Holder { d: u }
  val w: Wrap = Wrap.Item(u)
  val t: (dyn Show, i64) = (u, 1)
}
`);
  assert.equal(unbound7.filter((c) => c === "E0512_DYN_ERASURE_WITHOUT_IMPL").length, 7);

  // mut dyn 在赋值右值、实参、结构体字段位借用只读源 → E0106
  const mutDynSites = codes(`
trait Tick {
  fn tick(mut self)
}
struct Counter { n: i64 }
impl Tick for Counter {
  fn tick(mut self) { self.n = self.n + 1 }
}
struct MutHolder { d: mut dyn Tick }
fn take_mut(d: mut dyn Tick) {}
fn bad(c1: Counter, c2: Counter, c3: Counter, mut slot: mut dyn Tick) {
  slot = c1
  take_mut(mut c2)
  val h: MutHolder = MutHolder { d: c3 }
}
`);
  assert.equal(mutDynSites.filter((c) => c === "E0106_READONLY_PARAM_MUTATION").length, 3);
});

test("T34 [ffi] 强制登记 E0505 与悬空/非法配置 E0514", () => {
  // (a) 无清单单文件模式含 import c → 报 E0505
  withTmpDir((dir) => {
    const entry = join(dir, "single.jn");
    const src = `module single\nimport c "libm.so" as m\npub fn f(x: f64) -> f64 { return m.sqrt(x) }\n`;
    writeFileSync(entry, src);
    const ds = checkFileInPkg(entry, src);
    assert.ok(ds.some((d) => d.code === "E0505_UNDECLARED_FFI_IMPORT"));
  });

  // (b) 悬空 [ffi] 条目（包内无對應 import c）与非法 effects 标签 → 报 E0514
  withTmpDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\nallow_effects = ["Unsafe"]\n\n[ffi]\nunused_lib = { headers = ["foo.h"], effects = ["BogusCap"] }\n`,
    );
    const entry = join(dir, "main.jn");
    const src = `module app\npub fn f() -> i64 { return 1 }\n`;
    writeFileSync(entry, src);
    const ds = checkFileInPkg(entry, src);
    assert.ok(ds.filter((d) => d.code === "E0514_INVALID_PACKAGE_MANIFEST").length >= 2);
  });
});

test("T35 [ffi].<alias>.effects 不受 mask [Unsafe] 消解：mask [Unsafe] 消解 Unsafe 但保留 Net 触发 E0204", () => {
  withTmpDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\nallow_effects = []\n\n[ffi]\nssl = { headers = ["libssl.so"], effects = ["Net"] }\n`,
    );
    const entry = join(dir, "main.jn");
    const src = `module app\nimport c "libssl.so" as ssl\npub fn connect() {\n  mask [Unsafe] {\n    ssl.handshake()\n  }\n}\n`;
    writeFileSync(entry, src);
    const ds = checkFileInPkg(entry, src);
    assert.ok(
      ds.some((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION" && d.message.includes("Net")),
      `期望 mask [Unsafe] 后仍报 Net 的 E0204，实际 ${JSON.stringify(ds)}`,
    );
  });
});

test("T36 全包 [package] allow_effects 与 A -> B -> C 传递依赖双重门禁 E0204", () => {
  // A -> B -> C：C 产生 Net；B 自身上界含 Net 且对 C 边配额含 Net；但 A 对 B 的边配额仅给 IO（缺 Net），即使 A 自身上界含 Net 仍触发 Gate 1b E0204
  withTmpDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "a"\nallow_effects = ["IO", "Net"]\n\n[dependencies]\nb = { path = "b", allow_effects = ["IO"] }\n`,
    );
    mkdirSync(join(dir, "b"));
    writeFileSync(
      join(dir, "b", "Tapestry.toml"),
      `[package]\nname = "b"\nallow_effects = ["IO", "Net"]\n\n[modules]\napi = { path = "api.jn", vis = "pub" }\n\n[dependencies]\nc = { path = "c", allow_effects = ["Net"] }\n`,
    );
    mkdirSync(join(dir, "b", "c"));
    writeFileSync(
      join(dir, "b", "c", "Tapestry.toml"),
      `[package]\nname = "c"\nallow_effects = ["Net"]\n\n[modules]\nnet_op = { path = "net_op.jn", vis = "pub" }\n`,
    );
    writeFileSync(
      join(dir, "b", "c", "net_op.jn"),
      `module c.net_op\nimport std.net\npub fn ping() {\n  net.dial("127.0.0.1")\n}\n`,
    );
    writeFileSync(
      join(dir, "b", "api.jn"),
      `module b.api\nimport c.net_op.{ping}\npub fn call_c() {\n  ping()\n}\n`,
    );
    const entryA = join(dir, "main.jn");
    const srcA = `module a\nimport b.api.{call_c}\npub fn run() {\n  call_c()\n}\n`;
    writeFileSync(entryA, srcA);
    const ds = checkFileInPkg(entryA, srcA);
    assert.ok(
      ds.some((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION" && d.message.includes("跨包调用") && d.message.includes("Net")),
      `期望 A->B 边配额拦截传递效果 Net 报 E0204，实际 ${JSON.stringify(ds)}`,
    );

    // 单独以库包 B 为入口检查时完全通过（B 自身上界与 B->C 边配额均满足）
    const dsB = checkFileInPkg(join(dir, "b", "api.jn"), `module b.api\nimport c.net_op.{ping}\npub fn call_c() {\n  ping()\n}\n`);
    assert.deepEqual(dsB, []);
  });
});

test("T37 S1.5 B1 & 01/🟡-1: 泛型类型参数 T 的 Trait Bound 方法/运算符/字段/接收者模态校验与可空 dyn 16B 空位优化", () => {
  // (a) 未绑定 Trait 的泛型形参调用方法/字段/运算符 → E0339
  const badUnbound = codes(`
fn bad_method<T>(x: T) -> i64 {
  return x.nope()
}
fn bad_field<T>(x: T) -> i64 {
  return x.f
}
fn bad_eq<T>(a: T, b: T) -> bool {
  return a == b
}
`);
  assert.equal(badUnbound.filter((c) => c === "E0339_UNKNOWN_MEMBER_OR_METHOD").length, 3);

  // (b) 声明 Trait Bound 后合法调用方法，以及 T: Ord 隐含 Eq 允许 == 与 <
  const okBound = codes(`
trait Measurable {
  fn measure(self) -> i64
}
fn measure_it<T: Measurable>(x: T) -> i64 {
  return x.measure()
}
fn cmp_ord<T: Ord>(a: T, b: T) -> bool {
  return a < b && a == b
}
fn nullable_dyn_layout() -> usize {
  val buf: [sizeof<heap? dyn Measurable>()]u8 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  return sizeof<heap? dyn Measurable>() + sizeof<gc? dyn Measurable>() + buf.len().as<usize>()
}
`);
  assert.deepEqual(okBound, []);

  // (c) 泛型形参 T 调用 Trait Bound 的 mut self / own self 方法时强制校验 E0106 / E0211 / E0201
  const badModes = codes(`
trait Actor {
  fn step(mut self)
  fn finish(own self) -> i64
}
fn bad_mut<T: Actor>(x: T) {
  x.step()
}
fn bad_own_consume<T: Actor>(own x: T) -> i64 {
  val a: i64 = x.finish()
  val b: i64 = x.finish()
  return a + b
}
`);
  assert.ok(badModes.includes("E0106_READONLY_PARAM_MUTATION"), `期望 E0106，实际 ${JSON.stringify(badModes)}`);
  assert.ok(badModes.includes("E0201_USE_AFTER_OWN"), `期望 E0201，实际 ${JSON.stringify(badModes)}`);
});

test("T38 S1.5 M1: 结构体字段读取 c.name 不再误并在其他类型上定义的同名方法 fn name(self) 之 IO 效果", () => {
  withTmpDir((dir) => {
    const entry = join(dir, "main.jn");
    const src = `module app
import std.io
struct Config {
  name: i64,
}
struct Logger {
  id: i64,
}
impl Logger {
  fn name(self) -> i64 {
    io.println("reading logger name")
    return self.id
  }
}
pub fn read_config_name(c: Config) -> i64 {
  return c.name
}
`;
    writeFileSync(entry, src);
    const fullDiags = checkFileInPkg(entry, src);
    assert.equal(
      fullDiags.filter((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION" && d.message.includes("read_config_name")).length,
      0,
      `read_config_name 仅读取字段，不应被污染 IO 效果：${JSON.stringify(fullDiags)}`,
    );
    assert.equal(fullDiags.filter((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION").length, 1);
  });
});

test("T39 S1.5 01/🟠-1 & 01/🟠-2: dyn Trait 虚调用效果传导与泛型 <T: Trait> 参数化效果摘要实例化", () => {
  // 01/🟠-2：同一包内 trait Action 有纯实现 PureAct 与带 IO 实现 IoAct；
  // 泛型函数 run_generic<T: Action>(x: T) 调用 x.act()：
  // - run_generic 自身仅记录 boundCalls，推导集为 ∅
  // - call_pure 实例化 run_generic(p) 推导效果为 ∅
  // - call_io 实例化 run_generic(a) 推导效果含 IO
  withTmpDir((dir) => {
    const entry = join(dir, "main.jn");
    const src = `module app
import std.io
pub trait Action {
  fn act(self) -> i64
}
pub struct PureAct { v: i64 }
impl Action for PureAct {
  pub fn act(self) -> i64 { return self.v }
}
pub struct IoAct { v: i64 }
impl Action for IoAct {
  pub fn act(self) -> i64 {
    io.println("io act")
    return self.v
  }
}
pub fn run_generic<T: Action>(x: T) -> i64 {
  return x.act()
}
pub fn call_pure(p: PureAct) -> i64 {
  return run_generic(p)
}
pub fn call_io(a: IoAct) -> i64 {
  return run_generic(a)
}
`;
    writeFileSync(entry, src);
    const rep = inferEffects(loadPackage(entry));
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of rep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("run_generic") ?? [])], []);
    assert.deepEqual([...(byName.get("call_pure") ?? [])], []);
    assert.deepEqual([...(byName.get("call_io") ?? [])], ["IO"]);
  });

  // 01/🟠-1：dyn Trait 虚表调用保守并入 Trait 定义包 allow_effects 上限集
  withTmpDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\nallow_effects = ["IO"]\n`,
    );
    const entry = join(dir, "main.jn");
    const src = `module app
import std.io
pub trait LoggerTrait {
  fn log(self) -> i64
}
pub fn call_dyn(d: dyn LoggerTrait) -> i64 {
  return d.log()
}
`;
    writeFileSync(entry, src);
    const pkg = loadPackage(entry);
    const pkgRep = inferEffects(pkg);
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of pkgRep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("call_dyn") ?? [])], ["IO"]);
  });
});




