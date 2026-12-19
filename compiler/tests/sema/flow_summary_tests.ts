// C3.5 K-1 两层摘要产物化 + M2 剩余诊断码锁定测试
// 覆盖：FlowImpl 序列化 / 依赖键 / implWithinContract 自检、
// A4-P3 → A4-N4 相邻构建差分（W0202）、FlowContract 注明“此处使用签名契约”（K1 §5.4）、
// E0212 隐式捕获、E0216 隐式存储解引用、E0219 / E0220 / E0221 drop 三则、
// E0225 copy 捕获、E0226 视图类型 drop 钩子（core/02 §2.3 / §3.4 / §4.6；next/00 §6.1）。

import { coreOf } from "../../src/core/lower.ts";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModule, checkModuleReport } from "../../src/sema/check.ts";
import { checkFile, frontendRunAll, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { resetSkips, skipEvents } from "../../src/verify/skip_audit.ts";
import { collectDecls, dependencyInputs, drive, load, parseSource } from "../../src/backend/js/run.ts";
import { inferEffects, NO_SIGMA } from "../../src/verify/effect_inferencer.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { checkDeclRules } from "../../src/verify/decl_check.ts";
import { buildBorrowCfg } from "../../src/verify/borrow_cfg/build.ts";
import { builtinSig, resolveBoundMethodSig, selectMethodSig } from "../../src/verify/borrow_cfg/types.ts";
import { checkOwnership } from "../../src/verify/ownership_checker.ts";
import {
  buildSummaries,
  contractEdges,
  diffSummaries,
  implWithinContract,
  parseSummaries,
  serializeSummaries,
} from "../../src/verify/flow_summary.ts";
import { splitPairedFixture } from "../test_jni_stub.ts";

function writePairedJn(jnPath: string, src: string): void {
  const { jni, jn } = splitPairedFixture(src, jnPath);
  if (jni !== null) writeFileSync(jnPath.slice(0, -3) + ".jni", jni);
  writeFileSync(jnPath, jn);
}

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
    writePairedJn(join(dir, "helper.jn"), `module helper\npub fn add1(x: i64) -> i64 { return x + 1 }\n`);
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
    writePairedJn(join(dir, "lib", "pub_mod.jn"), `module lib.pub_mod\npub fn ok_fn() -> i64 { return 1 }\n`);
    writePairedJn(join(dir, "lib", "pkg_mod.jn"), `module lib.pkg_mod\npub fn hidden_fn() -> i64 { return 2 }\n`);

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
    writePairedJn(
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
    writePairedJn(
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
  v.push(1)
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
    writePairedJn(
      join(dir, "b", "c", "net_op.jn"),
      `module c.net_op\nimport std.net\npub fn ping() {\n  net.dial("127.0.0.1")\n}\n`,
    );
    writePairedJn(
      join(dir, "b", "api.jn"),
      `module b.api\nimport c.net_op.{ping}\npub fn call_c() {\n  ping()\n}\n`,
    );
    const entryA = join(dir, "main.jn");
    const srcA = `module a\nimport b.api.{call_c}\nfn run() {\n  call_c()\n}\n`;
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
    const rep = inferEffects(loadPackage(entry), NO_SIGMA);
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
    const pkgRep = inferEffects(pkg, NO_SIGMA);
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of pkgRep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("call_dyn") ?? [])], ["IO"]);
  });
});

// ---------- T-20261122-d72-d226-cleanup：D72 依赖实现定型流摘要 & D226 被导入模块解析错误透传 ----------

test("T40 D72：跨模块 ToDyn 擦除返回视图须在已定型 depImpl 上推导 FlowImpl（依赖单独合法，拦截悬垂 E0202，合法跑通 jrt）", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "demo"\n`);
    const depPath = join(dir, "dep.jn");
    writePairedJn(
      depPath,
      `module demo.dep
pub trait Tr { fn get(self) -> i64 }
pub struct Boxed { pub items: Vec<i64> }
impl Tr for Boxed { pub fn get(self) -> i64 { return self.items.len() } }
pub fn erase(x: Boxed) -> dyn Tr { return x }
`,
    );
    assert.equal(checkFile(depPath, false).errors, 0, "依赖夹具 dep.jn 单独检查须零诊断");
    const badPath = join(dir, "bad.jn");
    const badSrc = `module demo.bad
import demo.dep.{Boxed, Tr, erase}
fn bad() -> i64 {
  var v1: Vec<i64> = Vec.new()
  v1.push(10)
  var b: Boxed = Boxed { items: own v1 }
  val d: dyn Tr = erase(b)
  var v2: Vec<i64> = Vec.new()
  b = Boxed { items: own v2 }
  return d.get()
}
`;
    writeFileSync(badPath, badSrc);
    const badRes = checkFile(badPath, false);
    const badCodes = [...badRes.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)), ...badRes.paired.map((p) => p.diag.code)];
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `悬垂 dyn 视图必须报 E0202，实得：[${badCodes.join(", ")}]`);

    const goodPath = join(dir, "good.jn");
    const goodSrc = `module demo.good
import demo.dep.{Boxed, Tr, erase}
fn good() -> i64 {
  var v1: Vec<i64> = Vec.new()
  v1.push(10)
  val b: Boxed = Boxed { items: own v1 }
  val d: dyn Tr = erase(b)
  return d.get()
}
`;
    writeFileSync(goodPath, goodSrc);
    const goodRes = checkFile(goodPath, false);
    assert.equal(goodRes.errors, 0, `合法跨模块 dyn 使用应零错误，实得 ${goodRes.errors}`);
    const parsed = parseSource(goodSrc, goodPath);
    const depIn = dependencyInputs(goodPath, [goodPath]);
    const ld = load([...parsed.inputs, ...depIn.extra], 50_000, depIn.pkg);
    const decls = collectDecls(parsed.inputs.map((x) => x.ast));
    const out = drive(ld, decls.fns.get("good")!, decls, 0);
    assert.equal(out.kind, "pass", `jrt 应 pass，实得 ${out.kind}: ${out.detail}`);
  });
});

test("T41 D72：传递依赖 a -> b 视图流与带 std 依赖零 capability skip（依赖单独合法）", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "chain"\nallow_effects = ["Net", "Process", "IO"]\n`);
    const bPath = join(dir, "b.jn");
    writePairedJn(
      bPath,
      `module chain.b
pub trait ViewT { fn val_of(self) -> i64 }
pub struct Rec { pub items: Vec<i64> }
impl ViewT for Rec { pub fn val_of(self) -> i64 { return self.items.len() } }
pub fn mk_dyn(r: Rec) -> dyn ViewT { return r }
`,
    );
    const aPath = join(dir, "a.jn");
    writePairedJn(
      aPath,
      `module chain.a
import chain.b.{Rec, ViewT, mk_dyn}
pub fn fwd(r: Rec) -> dyn ViewT { return mk_dyn(r) }
`,
    );
    assert.equal(checkFile(bPath, false).errors, 0, "依赖夹具 b.jn 单独检查须零诊断");
    assert.equal(checkFile(aPath, false).errors, 0, "依赖夹具 a.jn 单独检查须零诊断");
    const mainPath = join(dir, "main.jn");
    writeFileSync(
      mainPath,
      `module chain.main
import std.net
import std.process
import std.mem
import chain.a.{fwd}
import chain.b.{Rec, ViewT}
fn ok() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(42)
  val r: Rec = Rec { items: own v }
  val d: dyn ViewT = fwd(r)
  return d.val_of()
}
`,
    );
    resetSkips();
    const okRes = checkFile(mainPath, false);
    assert.equal(okRes.errors, 0, `合法传递依赖应零错误，实得 ${okRes.errors}`);
    const capSkips = skipEvents().filter((e) => e.category === "capability");
    assert.equal(capSkips.length, 0, `带 std 与传递依赖时 capability skip 须为 0，实得：${JSON.stringify(capSkips)}`);

    const badPath = join(dir, "bad.jn");
    writeFileSync(
      badPath,
      `module chain.bad
import chain.a.{fwd}
import chain.b.{Rec, ViewT}
fn bad() -> i64 {
  var v1: Vec<i64> = Vec.new()
  v1.push(42)
  var r: Rec = Rec { items: own v1 }
  val d: dyn ViewT = fwd(r)
  var v2: Vec<i64> = Vec.new()
  r = Rec { items: own v2 }
  return d.val_of()
}
`,
    );
    const badRes = checkFile(badPath, false);
    const badCodes = badRes.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `传递依赖悬垂视图应报 E0202，实得：[${badCodes.join(", ")}]`);
  });
});

test("T42 D72：入口与双依赖声明同名类型 / impl 方法时唯一名与 FlowImpl 键不串", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "same"\n`);
    writePairedJn(
      join(dir, "dep1.jn"),
      `module same.dep1
pub struct Holder { pub s: str }
impl Holder {
  pub fn get(self) -> str { return self.s }
}
pub fn wrap(h: Holder) -> str { return h.get() }
`,
    );
    writePairedJn(
      join(dir, "dep2.jn"),
      `module same.dep2
pub struct Holder { pub s: str }
impl Holder {
  pub fn get(self) -> str { return "static_dep2" }
}
pub fn wrap(h: Holder) -> str { return h.get() }
`,
    );
    const okPath = join(dir, "ok.jn");
    writeFileSync(
      okPath,
      `module same.ok
import same.dep1
import same.dep2
struct Holder { pub s: str }
impl Holder {
  fn get(self) -> str { return self.s }
}
fn ok(mut buf: String) -> i64 {
  val v2: str = dep2.wrap(dep2.Holder { s: buf.as_str() })
  buf = String.from_str("changed")
  val v1: str = dep1.wrap(dep1.Holder { s: buf.as_str() })
  val h0: Holder = Holder { s: buf.as_str() }
  val v0: str = h0.get()
  return v2.len() + v1.len() + v0.len()
}
`,
    );
    const okRes = checkFile(okPath, false);
    assert.equal(okRes.errors, 0, `dep2.wrap 返回 static 不应与 dep1.wrap 串键导致误拒，实得错误 ${okRes.errors}`);

    const badPath = join(dir, "bad.jn");
    writeFileSync(
      badPath,
      `module same.bad
import same.dep1
import same.dep2
struct Holder { pub s: str }
impl Holder {
  fn get(self) -> str { return self.s }
}
fn bad(mut buf: String) -> i64 {
  val v1: str = dep1.wrap(dep1.Holder { s: buf.as_str() })
  buf = String.from_str("changed")
  return v1.len()
}
`,
    );
    const badRes = checkFile(badPath, false);
    const badCodes = badRes.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `dep1.wrap 返回借用视图须报 E0202，实得：[${badCodes.join(", ")}]`);
  });
});

test("T43 D72：依赖模块自身不相关语义错误不泄漏到调用方，同时保留视图流拦截", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "leak"\n`);
    writePairedJn(
      join(dir, "dep.jn"),
      `module leak.dep
pub fn pick(s: str) -> str { return s }
fn private_broken() -> i64 { return "oops" }
`,
    );
    const okPath = join(dir, "ok.jn");
    writeFileSync(
      okPath,
      `module leak.ok
import leak.dep.{pick}
fn run(s: String) -> i64 {
  val v: str = pick(s.as_str())
  return v.len()
}
`,
    );
    const okRes = checkFile(okPath, false);
    assert.equal(okRes.errors, 0, `依赖私有函数的类型错不得泄漏到调用方，实得错误 ${okRes.errors}`);

    const badPath = join(dir, "bad.jn");
    writeFileSync(
      badPath,
      `module leak.bad
import leak.dep.{pick}
fn run(mut s: String) -> i64 {
  val v: str = pick(s.as_str())
  s = String.from_str("x")
  return v.len()
}
`,
    );
    const badRes = checkFile(badPath, false);
    const badCodes = badRes.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `仍须按 FlowImpl 拦住悬垂视图 E0202，实得：[${badCodes.join(", ")}]`);
  });
});

test("T44 D226：被导入 .jni/.jn 语法错、围栏未闭合与 jenny_test 语法错精准落点透传且零级联、批量去重", () => {
  // 1) 配对模块 a.jni 语法错 + frontendRunAll 去重
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    const aJni = join(dir, "a.jni");
    writeFileSync(aJni, "```jenny_decl\nmodule case.a\n\npub fn f( -> i64\npub fn g() -> i64\n```\n");
    writeFileSync(join(dir, "a.jn"), `module case.a\npub fn f() -> i64 { return 1 }\npub fn g() -> i64 { return 2 }\n`);
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.a\nfn run() -> i64 { return a.f() + a.g() }\n`);
    const r = checkFile(mainPath, false);
    assert.equal(r.current.segs.reduce((n, s) => n + s.diagnostics.length, 0), 0, "入口段应被阻断、无任何语义级联错误");
    assert.equal(r.paired.length, 1, `应精准透传 1 条依赖解析错误，实得 ${r.paired.length}`);
    assert.equal(r.paired[0]!.diag.code, "E0105_JNI_PARSE_ERROR");
    assert.equal(resolve(r.paired[0]!.diag.span.file), resolve(aJni));
    assert.equal(r.paired[0]!.diag.span.startLine, 4);

    // 批量同时检查 case.jn 与 a.jni 时去重为 1 条
    const batch = frontendRunAll([mainPath, aJni], true, false);
    const totalErrs = batch.reduce((n, x) => n + x.errors, 0);
    assert.equal(totalErrs, 1, `frontendRunAll 须去重为 1 条错误，实得 ${totalErrs}`);
  });

  // 2) 配对模块 a.jn 语法错（a.jni 干净）
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writeFileSync(join(dir, "a.jni"), "```jenny_decl\nmodule case.a\npub fn f() -> i64\n```\n");
    const aJn = join(dir, "a.jn");
    writeFileSync(aJn, "module case.a\npub fn f() -> i64 {\n  return +\n}\n");
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.a\nfn run() -> i64 { return a.f() }\n`);
    const r = checkFile(mainPath, false);
    assert.equal(r.current.segs.reduce((n, s) => n + s.diagnostics.length, 0), 0);
    assert.ok(r.paired.some((p) => p.diag.code === "E0105_JN_PARSE_ERROR" && resolve(p.diag.span.file) === resolve(aJn) && p.diag.span.startLine === 3));
  });

  // 3) .jni jenny_test 围栏语法错（与 jenny run parseSource 口径一致）
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    const aJni = join(dir, "a.jni");
    writeFileSync(aJni, "```jenny_decl\nmodule case.a\npub fn f() -> i64\n```\n\n```jenny_test\ntest \"t\" {\n  val x: i64 = (\n}\n```\n");
    writeFileSync(join(dir, "a.jn"), `module case.a\npub fn f() -> i64 { return 1 }\n`);
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.a\nfn run() -> i64 { return a.f() }\n`);
    const r = checkFile(mainPath, false);
    assert.ok(r.paired.some((p) => p.diag.code === "E0105_JNI_PARSE_ERROR" && resolve(p.diag.span.file) === resolve(aJni)));
    assert.equal(r.current.segs.reduce((n, s) => n + s.diagnostics.length, 0), 0);
  });
});

test("T45 D226：module 头自身语法错与子目录/跨包未闭合围栏盲区不得退化成 E0347 级联", () => {
  // 1) 子目录 sub/a.jni 的 module 行自身语法错
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    mkdirSync(join(dir, "sub"));
    const subA = join(dir, "sub", "a.jni");
    writeFileSync(subA, "```jenny_decl\nmodule case.sub.\npub fn f() -> i64\n```\n");
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.sub.a\nfn run() -> i64 { return a.f() }\n`);
    const r = checkFile(mainPath, false);
    const curCodes = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(curCodes, [], `不应产生假 E0347 级联，实得：[${curCodes.join(", ")}]`);
    assert.ok(r.paired.some((p) => p.diag.code === "E0105_JNI_PARSE_ERROR" && resolve(p.diag.span.file) === resolve(subA)));
  });

  // 2) 子目录 sub/a.jni 围栏未闭合导致 moduleDecl === null
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    mkdirSync(join(dir, "sub"));
    const subA = join(dir, "sub", "a.jni");
    writeFileSync(subA, "```jenny_decl\nmodule case.sub.a\npub fn f() -> i64\n");
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.sub.a\nfn run() -> i64 { return a.f() }\n`);
    const r = checkFile(mainPath, false);
    const curCodes = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(curCodes, [], `围栏未闭合不应退化为 E0347，实得：[${curCodes.join(", ")}]`);
    assert.ok(r.paired.some((p) => p.diag.code === "E0105_JNI_PARSE_ERROR" && resolve(p.diag.span.file) === resolve(subA) && p.diag.span.startLine === 1));
  });

  // 3) 跨包依赖 lib/sub/a.jni module 行自身语法错
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[dependencies]\nlib = { path = "lib" }\n`);
    mkdirSync(join(dir, "lib", "sub"), { recursive: true });
    writeFileSync(join(dir, "lib", "Tapestry.toml"), `[package]\nname = "lib"\n`);
    const depA = join(dir, "lib", "sub", "a.jni");
    writeFileSync(depA, "```jenny_decl\nmodule lib.sub.\npub fn f() -> i64\n```\n");
    const mainPath = join(dir, "main.jn");
    writeFileSync(mainPath, `module app\nimport lib.sub.a\nfn run() -> i64 { return a.f() }\n`);
    const r = checkFile(mainPath, false);
    const curCodes = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(curCodes, [], `跨包破损 module 头不应产生假 E0347，实得：[${curCodes.join(", ")}]`);
    assert.ok(r.paired.some((p) => p.diag.code === "E0105_JNI_PARSE_ERROR" && resolve(p.diag.span.file) === resolve(depA)));
  });
});

test("T46 D226：边界隔离——未导入兄弟模块不误伤、依赖 W0304 警告不阻断、循环依赖不重复报入口错", () => {
  // 1) 未导入兄弟模块（同目录与子目录）坏掉不误伤当前文件
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writePairedJn(join(dir, "good.jn"), `module case.good\npub fn ok() -> i64 { return 5 }\n`);
    writeFileSync(join(dir, "unused_broken.jni"), "```jenny_decl\nmodule case.unused_broken\npub fn bad( -> i64\n```\n");
    mkdirSync(join(dir, "other"));
    writeFileSync(join(dir, "other", "bad.jn"), "module case.other.bad\npub fn x( {\n");
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.good\nfn run() -> i64 { return good.ok() }\n`);
    const r = checkFile(mainPath, false);
    assert.equal(r.errors, 0, `未导入兄弟模块破损不得误伤当前文件，实得错误 ${r.errors}`);
  });

  // 2) 被导入依赖仅含解析期警告 W0304，不阻断入口文件
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writePairedJn(join(dir, "w.jn"), `module case.w\npub fn ok(xs: []u8?) -> i64 { return 1 }\n`);
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.w\nfn run() -> i64 { return 2 }\n`);
    const r = checkFile(mainPath, false);
    assert.equal(r.errors, 0, `依赖中的 W0304 警告不得阻断调用方，实得错误 ${r.errors}`);
  });

  // 3) 循环依赖 case <-> a 且 case.jn 自身有语法错：入口错不经闭包重复报出
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writePairedJn(join(dir, "a.jn"), `module case.a\nimport case\npub fn fa() -> i64 { return 1 }\n`);
    const mainPath = join(dir, "case.jn");
    writeFileSync(mainPath, `module case\nimport case.a\nfn broken( -> i64 { return 1 }\n`);
    const r = checkFile(mainPath, false);
    const pairedMainSpans = r.paired.filter((p) => resolve(p.diag.span.file) === resolve(mainPath));
    assert.equal(pairedMainSpans.length, 0, `循环依赖下入口自身解析错不得经 paired 重复报出，实得 ${pairedMainSpans.length}`);
    assert.ok(r.current.segs.some((s) => s.diagnostics.length > 0), "入口自身解析错应正常留在 current 段");
  });
});

test("T47 D72（M2 锁死）：入口与依赖声明同名泛型结构且依赖含不相交特化关联函数时，nameFiles 对齐 implId 防止选错候选导致 UAF 漏报", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "same"\n`);
    const depPath = join(dir, "dep.jn");
    writePairedJn(
      depPath,
      `module same.dep
pub struct Box<T> { pub s: str, pub tag: T }
impl Box<i64> {
  pub fn mk(a: str) -> Box<i64> { return Box { s: "static", tag: 0 } }
}
impl Box<bool> {
  pub fn mk(a: str) -> Box<bool> { return Box { s: a, tag: true } }
}
pub fn wrap_borrow(a: str) -> str {
  val b: Box<bool> = Box.mk(a)
  return b.s
}
pub fn wrap_static(a: str) -> str {
  val b: Box<i64> = Box.mk(a)
  return b.s
}
`,
    );
    assert.equal(checkFile(depPath, false).errors, 0, "依赖夹具 dep.jn 单独检查须零诊断");

    // 入口也声明同名 Box<T>：若 depImpl 定型不传 nameFiles，Box.mk 的 inst.implId 为 "|Box<bool>" 而 borrow_cfg 表内为 "|Box~same·dep<bool>"，
    // assocFnCandidate 失配后退回首候选 Box<i64>.mk（FlowImpl = {static}），导致 wrap_borrow 悬垂视图漏报 E0202
    const badPath = join(dir, "bad.jn");
    writeFileSync(
      badPath,
      `module same.bad
import same.dep.{wrap_borrow}
struct Box<T> { pub v: T }
fn bad(mut buf: String) -> i64 {
  val v: str = wrap_borrow(buf.as_str())
  buf = String.from_str("changed")
  return v.len()
}
`,
    );
    const badRes = checkFile(badPath, false);
    const badCodes = badRes.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `wrap_borrow 返回借用视图必须命中 Box<bool>.mk 并报 E0202，实得：[${badCodes.join(", ")}]`);

    const okPath = join(dir, "ok.jn");
    writeFileSync(
      okPath,
      `module same.ok
import same.dep.{wrap_static}
struct Box<T> { pub v: T }
fn ok(mut buf: String) -> i64 {
  val v: str = wrap_static(buf.as_str())
  buf = String.from_str("changed")
  return v.len()
}
`,
    );
    const okRes = checkFile(okPath, false);
    assert.equal(okRes.errors, 0, `wrap_static 命中 Box<i64>.mk 返回 static 视图，修改 buf 应零诊断，实得错误 ${okRes.errors}`);
  });
});

// ---------- T-20261123-d236-temp-arg-view-origin：FlowContract 单一实现与 D236 锁死测试 ----------

test("T48 D236（刀 10 锁死）：contractEdges 与 FlowImpl 统一口径——via_gen 与复合结构 Req 的 implWithinContract 零越界，Trait 签名含 in:self 与 place:self", () => {
  const src = `
pub struct Req { pub s: str, pub buf: String }
pub trait Tr { fn name(self) -> str }
impl Tr for Req { pub fn name(self) -> str { return self.buf.as_str() } }
pub fn via_gen<T: Tr>(t: T) -> str { return t.name() }
pub fn from_req(r: Req) -> str { return r.buf.as_str() }
`;
  const lx = lex(src, "d236_t48.jn");
  const pr = parseTokens(lx.tokens, "d236_t48.jn");
  assert.ok(pr.file !== null);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  const rep = checkOwnership(model);

  const genImpl = rep.flowImpls.get("via_gen");
  assert.ok(genImpl !== undefined, "via_gen 须产出 FlowImpl");
  assert.ok(genImpl.ret.has("in:t") && genImpl.ret.has("place:t"), `FlowImpl(via_gen) 须同时含 in:t 与 place:t，实得 [${[...genImpl.ret].join(", ")}]`);

  const reqImpl = rep.flowImpls.get("from_req");
  assert.ok(reqImpl !== undefined && reqImpl.ret.has("place:r"));

  const { violations } = buildSummaries(model, rep.flowImpls);
  assert.deepEqual(violations, [], `via_gen 与 from_req 的 FlowImpl 均不得超出 FlowContract：${violations.join("; ")}`);

  const trSig = model.sigs.get("Tr.name");
  assert.ok(trSig !== undefined);
  const trEdges = contractEdges(model, trSig);
  assert.ok(trEdges.has("in:self") && trEdges.has("place:self"), `Tr.name 的 contractEdges 须含 in:self 与 place:self，实得 [${[...trEdges].join(", ")}]`);
});

test("T51 D236（正例 jrt 实跑锁死）：E0207-P16 / P17 / P20 / P21 / P22 的 ok() 均在 jrt 中无违例跑通", () => {
  const cases = [
    "tests/spec_corpus/E0207/E0207-P16.jn",
    "tests/spec_corpus/E0207/E0207-P17.jn",
    "tests/spec_corpus/E0207/E0207-P20.jn",
    "tests/spec_corpus/E0207/E0207-P21.jn",
    "tests/spec_corpus/E0207/E0207-P22.jn",
  ];
  const root = resolve(import.meta.dirname, "../..");
  for (const rel of cases) {
    const abs = join(root, rel);
    const r = checkFile(abs, false);
    assert.equal(r.errors, 0, `${rel} 应零错误，实得 ${r.errors}`);
    const parsed = parseSource(readFileSync(abs, "utf8"), abs);
    const ld = load(parsed.inputs, 50_000);
    const decls = collectDecls(parsed.inputs.map((x) => x.ast));
    const okDecl = decls.fns.get("ok");
    assert.ok(okDecl !== undefined, `${rel} 须含 ok()`);
    const out = drive(ld, okDecl, decls, 0);
    assert.equal(out.kind, "pass", `${rel} ok() 在 jrt 应 pass，实得 ${out.kind}: ${out.detail}`);
  }
});

test("T49 D236（核对补充 N6a）：direct_method_dyn_local 精确报 2 条 E0207 + 1 条 E0202（d 的 Temp_stmt 经 In(self) 级联流入 v）", () => {
  const ds = diags(`
struct Holder { s: str }
trait Tr { fn name(self) -> str }
impl Tr for Holder { fn name(self) -> str { return self.s } }
fn bad() -> i64 {
  var buf: String = String.from_str("hello")
  val d: dyn Tr = Holder { s: buf.as_str() }
  val v: str = d.name()
  buf = String.from_str("x")
  return v.len()
}
`);
  const e207 = ds.filter((d) => d.code === "E0207_LOCAL_VIEW_RETURN_ESCAPE");
  const e202 = ds.filter((d) => d.code === "E0202_VIEW_INVALIDATION");
  assert.equal(e207.length, 2, `期望恰 2 条 E0207（绑定 d 处 1 条 + v = d.name() 经 In(self) 级联 1 条），实得 ${e207.length}：${JSON.stringify(ds)}`);
  assert.equal(e202.length, 1, `期望恰 1 条 E0202，实得 ${e202.length}`);
  assert.ok(e207[1]!.message.includes("此处使用签名契约"), `第 2 条 E0207 应注明“此处使用签名契约”，实得：${e207[1]!.message}`);
});

test("T50 D236（核对补充 N5）：函数值 fn(mut dyn Tr) -> str 走 FlowContract——外层局部合法，内层局部报 E0203+E0202", () => {
  clean(`
struct Holder { s: str }
trait Tr { fn name(self) -> str }
impl Tr for Holder { fn name(self) -> str { return self.s } }
fn via_mdyn(t: mut dyn Tr) -> str { return t.name() }
fn ok() -> i64 {
  val buf: String = String.from_str("hello")
  var h: Holder = Holder { s: buf.as_str() }
  val g: fn(mut dyn Tr) -> str = via_mdyn
  val v: str = g(mut h)
  return v.len()
}
`);
  expect(`
struct Holder { s: str }
trait Tr { fn name(self) -> str }
impl Tr for Holder { fn name(self) -> str { return self.s } }
fn via_mdyn(t: mut dyn Tr) -> str { return t.name() }
fn bad() -> i64 {
  var buf: String = String.from_str("hello")
  var v: str = ""
  if true {
    var h: Holder = Holder { s: buf.as_str() }
    val g: fn(mut dyn Tr) -> str = via_mdyn
    v = g(mut h)
  }
  buf = String.from_str("x")
  return v.len()
}
`, ["E0203_VIEW_STRUCT_ESCAPE", "E0202_VIEW_INVALIDATION"]);
});

test("T52 D236（自环去重与同包跨模块锁死）：mut self 经 mut dyn 不自环污染 place:self（NM8）；同包 case.dep via_dyn/via_gen 均拦截临时值", () => {
  clean(`
struct Sc { s: []i64, n: i64 }
trait Tm { fn inc(mut self) -> i64 }
impl Tm for Sc { fn inc(mut self) -> i64 { self.n = self.n + 1; return self.n } }
fn bump(mut d: dyn Tm) -> i64 { return d.inc() }
impl Sc { fn sel(mut self) -> i64 { return bump(mut self) } }
fn ok() -> i64 {
  var a: Vec<i64> = Vec.new()
  a.push(7)
  var r: Sc = Sc { s: a.as_slice(), n: 1 }
  return r.sel()
}
`);
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\n`);
    writeFileSync(
      join(dir, "dep.jn"),
      `module case.dep
pub struct Holder { pub s: str }
pub trait Tr { fn name(self) -> str }
impl Tr for Holder { pub fn name(self) -> str { return self.s } }
pub fn via_dyn(t: dyn Tr) -> str { return t.name() }
pub fn via_gen<T: Tr>(t: T) -> str { return t.name() }
`,
    );
    const badPath = join(dir, "main.jn");
    writeFileSync(
      badPath,
      `module case
import case.dep
fn bad_dyn() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = dep.via_dyn(dep.Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
fn bad_gen() -> i64 {
  var buf: String = String.from_str("hello")
  val v: str = dep.via_gen(dep.Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
`,
    );
    const r = checkFile(badPath, false);
    const codes = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.equal(codes.filter((c) => c === "E0207_LOCAL_VIEW_RETURN_ESCAPE").length, 2, `同包跨模块须报 2 条 E0207，实得：[${codes.join(", ")}]`);
    assert.equal(codes.filter((c) => c === "E0202_VIEW_INVALIDATION").length, 2, `同包跨模块须报 2 条 E0202，实得：[${codes.join(", ")}]`);
  });
});

// ---------- T-20261125-d247-d248-trait-flow-origin：D247 + D248 摘要、.jni 隔离、精度与跨包带点标签锁死 ----------

test("T53 D247（默认方法体 FlowImpl 与 viaDefault 复用）：BadDef.leak 报 E0203；Tr.tag 产出 static、Tr.keep_first 仅含 place:self", () => {
  const src = `
pub struct OwnedBuf { pub buf: String }
pub trait Tr {
  fn get(self) -> str
  fn tag(self) -> str { return "ok" }
  fn keep_first(self, other: Self) -> str { return self.get() }
  fn leak(self, mut dst: str) -> void { dst = self.get() }
}
impl Tr for OwnedBuf {
  pub fn get(self) -> str { return self.buf.as_str() }
}
`;
  const lx = lex(src, "d247_t53.jn");
  const pr = parseTokens(lx.tokens, "d247_t53.jn");
  assert.ok(pr.file !== null);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  const rep = checkOwnership(model);

  assert.ok(
    rep.diagnostics.some((d) => d.code === "E0203_VIEW_STRUCT_ESCAPE"),
    `Tr.leak 须报 E0203，实得：${JSON.stringify(rep.diagnostics.map((d) => d.code))}`,
  );
  const tagImpl = rep.flowImpls.get("Tr.tag");
  assert.ok(tagImpl !== undefined, "Tr.tag 须产出 FlowImpl");
  assert.deepEqual([...tagImpl.ret], ["static"], `Tr.tag FlowImpl.ret 应仅含 static，实得 [${[...tagImpl.ret].join(", ")}]`);

  const kfImpl = rep.flowImpls.get("Tr.keep_first");
  assert.ok(kfImpl !== undefined, "Tr.keep_first 须产出 FlowImpl");
  assert.ok(kfImpl.ret.has("place:self") && !kfImpl.ret.has("place:other") && !kfImpl.ret.has("in:other"),
    `Tr.keep_first FlowImpl.ret 应仅含 self 来源、不含 other，实得 [${[...kfImpl.ret].join(", ")}]`);
});

test("T54 D248（关联类型投影 FlowImpl 与 assocNonView 锁死）：via_gt 产出 t 来源；impl Self.Item 归一为 str；NonView 投影登记 assocNonView", () => {
  const src = `
pub trait Gt {
  type Item
  fn get(self) -> Self.Item
}
pub trait NvGt {
  type Item: NonView
  fn get(self) -> Self.Item
}
pub struct Holder { pub s: str }
impl Gt for Holder {
  type Item = str
  pub fn get(self) -> Self.Item { return self.s }
}
pub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }
`;
  const lx = lex(src, "d248_t54.jn");
  const pr = parseTokens(lx.tokens, "d248_t54.jn");
  assert.ok(pr.file !== null);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  const rep = checkOwnership(model);

  const viaImpl = rep.flowImpls.get("via_gt");
  assert.ok(viaImpl !== undefined, "via_gt 须产出 FlowImpl");
  assert.ok(viaImpl.ret.has("place:t") && viaImpl.ret.has("in:t"),
    `FlowImpl(via_gt) 须含 in:t 与 place:t，实得 [${[...viaImpl.ret].join(", ")}]`);

  const holderGet = rep.flowImpls.get("Gt|Holder#get");
  assert.ok(holderGet !== undefined && holderGet.ret.has("in:self"),
    `impl Gt for Holder 的 get(self) -> Self.Item 须归一为 str 并记录 in:self，实得 [${holderGet ? [...holderGet.ret].join(", ") : "undefined"}]`);

  assert.ok(model.assocBounds?.get("NvGt.Item")?.includes("NonView") === true, "NvGt.Item 须在 model.assocBounds 中含 NonView");
  assert.ok(model.assocBounds?.get("Gt.Item")?.includes("NonView") !== true, "无 NonView 约束的 Gt.Item 不得含 NonView");
});

test("T55 D247-C（核对补充 #5 .jni 诊断严格隔离 + D271 Q2-A 双侧对称不翻倍）：.jni 含违例默认体与声明错误时，checkFile(.jni/.jn) 均恰报 2 条不翻倍，checkModule 仅抽默认体不泄漏 BadS", () => {
  withTmpDir((dir) => {
    const jniPath = join(dir, "case.jni");
    const jnPath = join(dir, "case.jn");
    writeFileSync(
      jniPath,
      "```jenny_decl\n" +
      "pub trait BadDef {\n" +
      "  fn get(self) -> str\n" +
      "  fn leak(self, mut dst: str) -> void { dst = self.get() }\n" +
      "}\n" +
      "pub struct BadS { v: Vec<str> }\n" +
      "pub fn ok_fn() -> i64\n" +
      "  ensures true\n" +
      "```\n",
    );
    writeFileSync(jnPath, "pub fn ok_fn() -> i64 { return 0 }\n");

    const rJni = checkFile(jniPath, false);
    const jniCodes = [
      ...rJni.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)),
      ...rJni.paired.map((p) => p.diag.code),
    ];
    assert.equal(jniCodes.filter((c) => c === "E0203_VIEW_STRUCT_ESCAPE").length, 2,
      `检 .jni 须恰报 2 条 E0203（BadS 1 条 + BadDef.leak 1 条，不翻倍），实得：[${jniCodes.join(", ")}]`);

    // 2026-11-26 用户决策 Q2-A（台账 D271/D264）：checkFile(.jn) 一并检查配对 .jni 的 jenny_decl 与 jenny_test，
    // 须与 checkFile(.jni) 结论对称（恰报 BadS 1 条 + BadDef.leak 1 条，绝不翻倍）
    const rJn = checkFile(jnPath, false);
    const jnCodes = [
      ...rJn.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)),
      ...rJn.paired.map((p) => p.diag.code),
    ];
    assert.equal(jnCodes.filter((c) => c === "E0203_VIEW_STRUCT_ESCAPE").length, 2,
      `检 .jn 须与 .jni 对称恰报 2 条 E0203（BadS 1 条 + BadDef.leak 1 条，不翻倍），实得：[${jnCodes.join(", ")}]`);

    // R2a 统一合并口径：直调 checkModule(.jn, [bp]) 亦经 CanonicalModule 合并 `.jni` + `.jn`，
    // 统一产出 2 条 E0203（BadS 1 条 + BadDef.leak 1 条），三入口完全一致且绝不翻倍
    const bpAst = parseSource(readFileSync(jniPath, "utf8"), jniPath).inputs[0]!.ast;
    const jnAst = parseSource(readFileSync(jnPath, "utf8"), jnPath).inputs[0]!.ast;
    const modCodes = checkModule(jnAst, [bpAst]).map((d) => d.code);
    assert.equal(modCodes.filter((c) => c === "E0203_VIEW_STRUCT_ESCAPE").length, 2,
      `checkModule(.jn, [bp]) 须与 checkFile 对齐恰报 2 条 E0203（BadS + BadDef.leak，绝不翻倍），实得：[${modCodes.join(", ")}]`);
  });
});

test("T56 D248（核对补充 #1 跨包带点标签零误拒 + 正例 jrt 实跑）：两包名含点 my.lib1/my.lib2 同名非视图结构体零误拒，且新增正例 jrt 跑通", () => {
  const root = resolve(import.meta.dirname, "../..");
  const dotted = join(root, "tests/spec_corpus/E0203/E0203-P12/case.jn");
  const rDot = checkFile(dotted, false);
  assert.equal(rDot.errors, 0, `跨包带点标签同名非视图结构体 E0203-P12 须零错误，实得 ${rDot.errors}`);

  const runnable = [
    "tests/spec_corpus/E0203/E0203-P8.jn",
    "tests/spec_corpus/E0203/E0203-P10.jn",
    "tests/spec_corpus/E0203/E0203-P11.jn",
    "tests/spec_corpus/E0207/E0207-P25.jn",
    "tests/spec_corpus/E0207/E0207-P26.jn",
    "tests/spec_corpus/E0207/E0207-P29.jn",
    "tests/spec_corpus/E0207/E0207-P30.jn",
    "tests/spec_corpus/E0207/E0207-P31.jn",
    "tests/spec_corpus/E0207/E0207-P32.jn",
  ];
  for (const rel of runnable) {
    const abs = join(root, rel);
    const r = checkFile(abs, false);
    assert.equal(r.errors, 0, `${rel} 应零错误，实得 ${r.errors}`);
    const parsed = parseSource(readFileSync(abs, "utf8"), abs);
    const ld = load(parsed.inputs, 50_000);
    const decls = collectDecls(parsed.inputs.map((x) => x.ast));
    const okDecl = decls.fns.get("ok");
    assert.ok(okDecl !== undefined, `${rel} 须含 ok()`);
    const out = drive(ld, okDecl, decls, 0);
    assert.equal(out.kind, "pass", `${rel} ok() 在 jrt 应 pass，实得 ${out.kind}: ${out.detail}`);
  }
});

test("T57 D247（核对补充 #2 FC-D247-2 精度锁死）：固有同名方法不劫持 Self.mid()；resolveBoundMethodSig 仅命中约束 trait 成员、未命中时回落 selectMethodSig", () => {
  expect(`
struct Buf { s: String }
trait Tr {
  fn mid(self) -> str { return "static" }
  fn leak(self, mut dst: str) -> void { dst = self.mid() }
}
impl Buf {
  fn mid(self) -> str { return self.s.as_str() }
}
impl Tr for Buf {}
`, ["E0203_VIEW_STRUCT_ESCAPE"]);
  const src = `
pub trait Tr { fn mid(self) -> str }
pub fn f<T: NonView>(t: T) -> i64 { return 0 }
`;
  const pr = parseTokens(lex(src, "d247_t57.jn").tokens, "d247_t57.jn");
  const core = coreOf(pr.file!);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  const selfTy = { kind: "name" as const, name: "Self", args: [] };
  const tTy = { kind: "name" as const, name: "T", args: [] };
  assert.ok(resolveBoundMethodSig(model, selfTy, "mid", (k) => k === "Self" ? ["Tr"] : undefined) !== null,
    "Self 带 Tr 约束调 mid 须命中 resolveBoundMethodSig（走 FlowContract）");
  assert.equal(resolveBoundMethodSig(model, tTy, "blanket_only", (k) => k === "T" ? ["NonView"] : undefined), null,
    "T: NonView 调约束 trait 未声明的 blanket_only 不得被 resolveBoundMethodSig 截断（保留 selectMethodSig 兜底）");
});

test("T58 D248/D257（返工精准锁定）：两 trait 同名 Item 保留归属 trait、配对 .jni/.jn 合并去重无杂码、未归一具体投影失败关闭", () => {
  // 1) 两 trait 同名 Item 正例（B26）与类型混淆反例（B27）及真歧义失败关闭（E0345-N320）
  expect(`
struct Holder { s: str }
struct OwnedBuf { buf: String }
trait Gt { type Item; fn get(self) -> Self.Item }
trait Gn { type Item; fn gn(self) -> Self.Item }
impl Gt for Holder { type Item = str; fn get(self) -> str { return self.s } }
impl Gn for Holder { type Item = i64; fn gn(self) -> i64 { return 1 } }
fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }
fn ok() -> i64 {
  val h: Holder = Holder { s: "abc" }
  val v: str = via_gt(h)
  return v.len()
}
`, []);
  expect(`
struct OwnedBuf { buf: String }
trait Gt { type Item; fn get(self) -> Self.Item }
trait Gn { type Item; fn gn(self) -> Self.Item }
impl Gt for OwnedBuf { type Item = str; fn get(self) -> str { return self.buf.as_str() } }
impl Gn for OwnedBuf { type Item = str; fn gn(self) -> str { return "k" } }
impl OwnedBuf { fn peek(self) -> i64 { return self.buf.len() } }
fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }
fn bad() -> i64 {
  val ob: OwnedBuf = OwnedBuf { buf: String.from_str("abcdef") }
  val v: OwnedBuf = via_gt(ob)
  return v.peek()
}
`, ["E0345_TYPE_MISMATCH"]);
  expect(`
struct OwnedBuf { buf: String }
trait Gt { type Item; fn get(self) -> Self.Item }
trait Gn { type Item; fn gn(self) -> Self.Item }
impl Gt for OwnedBuf { type Item = str; fn get(self) -> str { return self.buf.as_str() } }
impl Gn for OwnedBuf { type Item = i64; fn gn(self) -> i64 { return 1 } }
fn bad(x: OwnedBuf.Item) -> OwnedBuf { return x }
`, ["E0345_TYPE_MISMATCH"]);
  // 2) 同模块配对 .jni/.jn 正例（B24 零诊断）与反例（B25 纯 E0207 无 E0345 杂码）
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\nversion = "0.1.0"\n`);
    writeFileSync(join(dir, "case.jni"), [
      "```jenny_decl",
      "module case",
      "pub struct Holder { pub s: str }",
      "pub struct OwnedBuf { pub buf: String }",
      "pub trait Gt { type Item; fn get(self) -> Self.Item }",
      "impl Gt for Holder { type Item = str; fn get(self) -> str }",
      "impl Gt for OwnedBuf { type Item = str; fn get(self) -> str }",
      "pub fn via_gt<T: Gt>(t: T) -> T.Item",
      "pub fn ok() -> i64",
      "pub fn f() -> i64",
      "```",
    ].join("\n") + "\n");
    const jnPath = join(dir, "case.jn");
    writeFileSync(jnPath, [
      "module case",
      "impl Gt for Holder { fn get(self) -> Self.Item { return self.s } }",
      "impl Gt for OwnedBuf { fn get(self) -> str { return self.buf.as_str() } }",
      "pub fn via_gt<T: Gt>(t: T) -> T.Item { return t.get() }",
      "pub fn ok() -> i64 { val h: Holder = Holder { s: \"abc\" }; val v: str = via_gt(h); return v.len() }",
      "pub fn f() -> i64 { val v: str = via_gt(OwnedBuf { buf: String.from_str(\"abc\") }); return v.len() }",
    ].join("\n") + "\n");
    const r = checkFile(jnPath, false);
    const codes = [...new Set(r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code)))].sort();
    assert.deepEqual(codes, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"], `配对模块应仅报 E0207 且不得误叠 E0345，实得 [${codes.join(", ")}]`);
  });
});

test("T59 D256/D255/D254（抽象关联类型投影类别与约束统一锁死）：assocBounds 逐跳解析、storageClass 复合包装、d254 E0207 健全性与 NonView 正例", () => {
  const src = `
pub trait IterRaw {
  type Item
  fn next(self) -> Self.Item
}
pub trait IterNv {
  type Item: TrivialCopy
  fn next(self) -> Self.Item
}
pub trait IntoRaw {
  type It: IterRaw
  fn make_it(self) -> Self.It
}
pub trait IntoNv {
  type It: IterNv
  fn make_it(self) -> Self.It
}
pub fn ok_nv<T: IntoNv>(t: T) -> T.It.Item {
  val it: T.It = t.make_it()
  val a: T.It.Item = it.next()
  val b: T.It.Item = a
  return b
}
`;
  const lx = lex(src, "d256_t59.jn");
  const pr = parseTokens(lx.tokens, "d256_t59.jn");
  assert.ok(pr.file !== null);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  assert.ok(model.assocBounds?.get("IterNv.Item")?.includes("TrivialCopy") === true);
  assert.ok(model.assocBounds?.get("IterNv.Item")?.includes("NonView") === true);
  assert.ok(model.assocBounds?.get("IntoNv.It")?.includes("IterNv") === true);
  const rep = checkOwnership(model);
  assert.deepEqual(rep.diagnostics, [], `ok_nv 应零诊断，实得：${JSON.stringify(rep.diagnostics)}`);

  // D256：无界 T.Item 二次 own 报 E0201，复合 Bx<T> 复制报 E0211
  expect(`
trait Mk { type Item; fn make(self) -> Self.Item }
fn consume<U>(own u: U) -> i64 { return 1 }
fn bad<T: Mk>(x: T) -> i64 {
  val a: T.Item = x.make()
  val r1: i64 = consume(own a)
  val r2: i64 = consume(own a)
  return r1 + r2
}
`, ["E0201_USE_AFTER_OWN"]);
  expect(`
struct Bx<U> { v: U }
fn bad<T>(own x: T) -> void {
  val a: Bx<T> = Bx { v: own x }
  val b: Bx<T> = a
}
`, ["E0211_IMPLICIT_MOVE_FORBIDDEN"]);
  // D254：IterRaw.Item 无 NonView，局部 it.next() 返回触发 E0207（而非 E0348）
  expect(`
trait Iter { type Item; fn next(self) -> Self.Item }
trait IntoIter { type It: Iter; fn make_it(self) -> Self.It }
fn bad<T: IntoIter>(t: T) -> T.It.Item {
  val it: T.It = t.make_it()
  return it.next()
}
`, ["E0207_LOCAL_VIEW_RETURN_ESCAPE"]);
});

test("T60 D256/D255/D254 返工（具体实例化投影归一与结构体字面量约束锁死）：assocBindings、Vec<E<C>> E0203、E<C>/W<C> E0201、i64 正例、W { v: x.make() }", () => {
  // 1) R1：Vec<E<C>>（C.Item = str）在具体视图容器检查下须报 E0203
  expect(`
trait Mk { type Item; fn make(self) -> Self.Item }
struct C { s: String }
impl Mk for C { type Item = str; fn make(self) -> str { return self.s.as_str() } }
enum E<T: Mk> { A(T.Item), N }
fn bad() -> void {
  var v: Vec<E<C>> = Vec.new()
  v.push(E.N)
}
`, ["E0203_VIEW_STRUCT_ESCAPE"]);
  // 2) R2：E<C>（C.Item = String）与 W<C>（C.Item = Vec<i64>）二次 own 须报 E0201
  expect(`
trait Mk { type Item; fn make(self) -> Self.Item }
struct C { s: String }
impl Mk for C { type Item = String; fn make(self) -> String { return self.s.clone() } }
enum E<T: Mk> { A(T.Item), N }
fn sink(own e: E<C>) -> i64 { return 1 }
fn bad() -> i64 {
  val c: C = C { s: "hi".to_string() }
  val e: E<C> = E.A(c.make())
  return sink(own e) + sink(own e)
}
`, ["E0201_USE_AFTER_OWN"]);
  // 3) R2 近邻正例 + R3：C.Item = i64 时 E<C> / W<C> 可复制且泛型/具体 W { v: make() } 零诊断
  clean(`
trait Mk { type Item; fn make(self) -> Self.Item }
struct C { n: i64 }
impl Mk for C { type Item = i64; fn make(self) -> i64 { return self.n } }
enum E<T: Mk> { A(T.Item), N }
struct W<T: Mk> { v: T.Item }
fn build<T: Mk>(x: T) -> i64 {
  val w: W<T> = W { v: x.make() }
  return 1
}
fn ok() -> i64 {
  val c: C = C { n: 5 }
  val e: E<C> = E.A(c.make())
  val e2: E<C> = e
  val w: W<C> = W { v: c.make() }
  val w2: W<C> = w
  return build(c) + w2.v
}
`);
});

// S2.4-2（next/03 §13.2 第 2 条）：.jnsum 缓存键纳入 (gcPolicy, buildProfile)，旧文件缺省补齐，跨策略差分按换键重推不误报 W0202
test("T61 .jnsum 缓存键纳入 (gcPolicy, buildProfile) 与跨策略差分零误报", () => {
  const b1 = build(A4_P3);
  const b2 = build(A4_N4);
  const fDef = buildSummaries(b1.model, b1.impls).file;
  assert.equal(fDef.gcPolicy, "cyclic");
  assert.equal(fDef.buildProfile, "debug");
  assert.ok(fDef.fns["pick"]!.key.startsWith("[cyclic/debug]"));

  const fRcRel = buildSummaries(b1.model, b1.impls, { gcPolicy: "rc_only", buildProfile: "release" }).file;
  assert.equal(fRcRel.gcPolicy, "rc_only");
  assert.equal(fRcRel.buildProfile, "release");
  assert.ok(fRcRel.fns["pick"]!.key.startsWith("[rc_only/release]"));
  assert.notEqual(fDef.fns["pick"]!.key, fRcRel.fns["pick"]!.key);
  assert.deepEqual(parseSummaries(serializeSummaries(fRcRel)), fRcRel);

  // 旧格式 JSON 缺 gcPolicy / buildProfile 时（version 2）按 cyclic / debug 补齐
  const legacyMetaJson = JSON.stringify({ version: 2, fns: fDef.fns });
  const parsedLegacy = parseSummaries(legacyMetaJson);
  assert.equal(parsedLegacy.gcPolicy, "cyclic");
  assert.equal(parsedLegacy.buildProfile, "debug");
  assert.deepEqual(parseSummaries(serializeSummaries(parsedLegacy)), parsedLegacy);

  // P-38 失败关闭：version 1 旧缓存或缺少 reborrowRet/reborrowDests 字段必抛错要求重建
  assert.throws(() => parseSummaries(JSON.stringify({ version: 1, fns: fDef.fns })), /version=2/);
  assert.throws(
    () =>
      parseSummaries(
        JSON.stringify({
          version: 2,
          gcPolicy: "cyclic",
          buildProfile: "debug",
          fns: { pick: { key: "k", impl: { ret: [], dests: {} } } },
        }),
      ),
    /reborrowRet/,
  );

  // 不同 gcPolicy 或不同 buildProfile 之间 diffSummaries 按换键重推处理，不得跨策略误报 W0202
  const fN4Rc = buildSummaries(b2.model, b2.impls, { gcPolicy: "rc_only", buildProfile: "debug" }).file;
  const fN4Rel = buildSummaries(b2.model, b2.impls, { gcPolicy: "cyclic", buildProfile: "release" }).file;
  assert.equal(diffSummaries(fDef, fN4Rc).length, 0);
  assert.equal(diffSummaries(fDef, fN4Rel).length, 0);
  // 同策略同档位仍照常检出 W0202
  const fN4Same = buildSummaries(b2.model, b2.impls, { gcPolicy: "cyclic", buildProfile: "debug" }).file;
  assert.equal(diffSummaries(fDef, fN4Same).length, 1);
});

// P-38：FlowSummary v2 序列化 reborrowRet/reborrowDests、sigKey 区分 mut []T 与 []T、reborrowRet 扩大报 W0202
test("T62 P-38 FlowSummary v2：reborrowRet/reborrowDests 往返、sigKey 区分 mut []T 与 []T、边集扩大报 W0202", () => {
  const bMut = build(`
fn pass_mut(s: mut []i64) -> mut []i64 { return s }
fn pass_ro(s: []i64) -> []i64 { return s }
fn pass_narrow(a: mut []i64, b: mut []i64) -> mut []i64 { return a }
`);
  const bWide = build(`
fn pass_narrow(a: mut []i64, b: mut []i64) -> mut []i64 {
  if a.len() > 0 { return a }
  return b
}
`);
  const fMut = buildSummaries(bMut.model, bMut.impls).file;
  assert.equal(fMut.version, 2);
  assert.notEqual(fMut.fns["pass_mut"]!.key, fMut.fns["pass_ro"]!.key);
  assert.deepEqual(fMut.fns["pass_mut"]!.impl.reborrowRet, ["s"]);
  assert.deepEqual(fMut.fns["pass_ro"]!.impl.reborrowRet, ["s"]);
  assert.deepEqual(parseSummaries(serializeSummaries(fMut)), fMut);

  const fWide = buildSummaries(bWide.model, bWide.impls).file;
  const diffs = diffSummaries(fMut, fWide);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0]!.code, "W0202_FLOW_IMPL_WIDENED");
  assert.ok(diffs[0]!.message.includes("reborrowRet"));
});

test("T63 D386：跨模块常量泛型 ConstBuf<T, const N> FlowImpl 精确命中、带约束固有 impl 消解回退与跨包 ConstRes<const N, T>.drop 效果传导 E0204", () => {
  // 1) 跨模块导入与限定调用：ConstBuf<T: NonView, const N: isize> 精确拦截 mut self / own self / 活跃切片冻结，且 tag() 不误冻结
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "d386_xmod"\nversion = "0.1.0"\n`);
    writeFileSync(
      join(dir, "buf.jni"),
      "```jenny_decl\n" +
      "module buf\n" +
      "pub struct ConstBuf<T: NonView, const N: isize> { pub backing: Vec<T> }\n" +
      "impl<T: NonView, const N: isize> ConstBuf<T, N> {\n" +
      "  pub fn clear(mut self)\n" +
      "  pub fn as_slice(self) -> []T\n" +
      "  pub fn tag(self) -> str\n" +
      "}\n" +
      "```\n",
    );
    writeFileSync(
      join(dir, "buf.jn"),
      `module buf
impl<T: NonView, const N: isize> ConstBuf<T, N> {
  pub fn clear(mut self) { self.backing.clear() }
  pub fn as_slice(self) -> []T { return self.backing.as_slice() }
  pub fn tag(self) -> str { return "ok" }
}
`,
    );
    const okPath = join(dir, "ok_main.jn");
    writeFileSync(
      okPath,
      `module ok_main
import buf.{ConstBuf}
fn run() -> i64 {
  var b: ConstBuf<i64, 4> = ConstBuf<i64, 4> { backing: Vec.new() }
  b.backing.push(11)
  val t: str = b.tag()
  b.clear()
  return t.len().as<i64>()
}
`,
    );
    const rOk = checkFile(okPath, false);
    assert.equal(rOk.errors, 0, `跨模块 ConstBuf.tag() 精确命中 FlowImpl 不得误报，实得 ${rOk.errors}`);

    const badPath = join(dir, "bad_main.jn");
    writeFileSync(
      badPath,
      `module bad_main
import buf
fn bad_freeze() -> i64 {
  var b: buf.ConstBuf<i64, 4> = buf.ConstBuf<i64, 4> { backing: Vec.new() }
  b.backing.push(11)
  val s: []i64 = b.as_slice()
  b.clear()
  return s[0]
}
`,
    );
    const rBad = checkFile(badPath, false);
    const badCodes = rBad.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(badCodes.includes("E0202_VIEW_INVALIDATION"), `跨模块限定 buf.ConstBuf 活跃切片期 clear 须报 E0202，实得 [${badCodes.join(", ")}]`);
  });

  // 2) 跨包 ConstRes<const N: isize, T: NonView>.drop 效果传导（effect_inferencer 常量形参对齐与 unifyImplTarget）
  withTmpDir((dir) => {
    const depDir = join(dir, "dep");
    const appDir = join(dir, "app");
    mkdirSync(depDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });
    writeFileSync(
      join(depDir, "Tapestry.toml"),
      `[package]\nname = "dep"\nversion = "0.1.0"\nallow_effects = ["IO", "Unsafe"]\n[ffi.clib]\nheaders = ["clib.h"]\neffects = ["IO"]\n`,
    );
    writeFileSync(
      join(depDir, "dep.jni"),
      "```jenny_decl\n" +
      "module dep\n" +
      "pub struct ConstRes<const N: isize, T: NonView> { pub x: T }\n" +
      "impl<const N: isize, T: NonView> ConstRes<N, T> {\n" +
      "  fn drop(own self)\n" +
      "}\n" +
      "```\n",
    );
    writeFileSync(
      join(depDir, "dep.jn"),
      `module dep
import c "clib.h" as clib
impl<const N: isize, T: NonView> ConstRes<N, T> {
  fn drop(own self) { clib.log() }
}
`,
    );
    writeFileSync(
      join(appDir, "Tapestry.toml"),
      `[package]\nname = "app"\nversion = "0.1.0"\nallow_effects = []\n[dependencies]\ndep = { path = "../dep" }\n`,
    );
    const mainPath = join(appDir, "main.jn");
    writeFileSync(
      mainPath,
      `module main
import dep.{ConstRes}
fn touch() -> i64 {
  val r: ConstRes<4, i64> = ConstRes<4, i64> { x: 1 }
  return r.x
}
`,
    );
    const rApp = checkFile(mainPath, false);
    const appCodes = rApp.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(appCodes.includes("E0204_EFFECT_GRANT_VIOLATION"), `跨包 ConstRes<4, i64>.drop 须传导 E0204，实得 [${appCodes.join(", ")}]`);
  });
});

// ---------------------------------------------------------------------------
// 标准库清障包 2（D458 / D460+AF6 / D453）专项静态回归锁
// ---------------------------------------------------------------------------

test("T64 D458（第 0 步核对补充）：成员导入写法 import std.slice.{ops,search,sort} 不得绕过 pkg 封装，同时保留 import std.{io} 与 import std.io.{nope}", () => {
  withTmpDir((dir) => {
    for (const sub of ["ops", "search"]) {
      // 无清单单文件
      const solo = join(dir, `solo_${sub}.jn`);
      writeFileSync(solo, `import std.slice.{${sub}}\nfn f() {}\n`);
      const rSolo = checkFile(solo, false);
      const cSolo = rSolo.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
      assert.ok(
        cSolo.some((c) => c === "E0347_UNDECLARED_NAME" || c === "E0504_UNEXPORTED_MODULE"),
        `无清单 import std.slice.{${sub}} 不得零诊断，实得 [${cSolo.join(", ")}]`,
      );
      // 有清单外部包
      const pkgDir = join(dir, `pkg_${sub}`);
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(join(pkgDir, "Tapestry.toml"), `[package]\nname = "p${sub}"\nversion = "0.1.0"\nallow_effects = []\n`);
      const modFile = join(pkgDir, "mod.jn");
      writeFileSync(modFile, `module p${sub}\nimport std.slice.{${sub}}\nfn f() {}\n`);
      const rPkg = checkFile(modFile, false);
      const cPkg = rPkg.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
      assert.ok(
        cPkg.some((c) => c === "E0347_UNDECLARED_NAME" || c === "E0504_UNEXPORTED_MODULE"),
        `有清单 import std.slice.{${sub}} 不得零诊断，实得 [${cPkg.join(", ")}]`,
      );
    }
    // sort 在 std.slice 中是 pub re-export 的函数名（非子模块）：导入后不可当作模块访问 sort.is_sorted
    const soloSort = join(dir, "solo_sort_submod.jn");
    writeFileSync(soloSort, `import std.slice.{sort}\nfn f(s: []i64) -> bool { return sort.is_sorted(s) }\n`);
    const rSoloSort = checkFile(soloSort, false);
    const cSoloSort = rSoloSort.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(cSoloSort.length > 0, `import std.slice.{sort} 不得暴露子模块 sort.is_sorted，实得零诊断`);
    // import std.{io} 正例（零诊断）
    const okDir = join(dir, "pkg_std_io_ok");
    mkdirSync(okDir, { recursive: true });
    writeFileSync(join(okDir, "Tapestry.toml"), `[package]\nname = "pio"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`);
    const okFile = join(okDir, "mod.jn");
    writeFileSync(okFile, `module pio\nimport std.{io}\nfn f() { io.println("ok") }\n`);
    const rOk = checkFile(okFile, false);
    const cOk = rOk.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(cOk, [], `import std.{io} 应零诊断，实得 [${cOk.join(", ")}]`);

    // import std.io.{nope} 仅报 E0347（不叠报 E0504）
    const nopeDir = join(dir, "pkg_std_io_nope");
    mkdirSync(nopeDir, { recursive: true });
    writeFileSync(join(nopeDir, "Tapestry.toml"), `[package]\nname = "pnope"\nversion = "0.1.0"\nallow_effects = []\n`);
    const nopeFile = join(nopeDir, "mod.jn");
    writeFileSync(nopeFile, `module pnope\nimport std.io.{nope}\nfn f() { nope("x") }\n`);
    const rNope = checkFile(nopeFile, false);
    const cNope = rNope.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.ok(cNope.includes("E0347_UNDECLARED_NAME"), `import std.io.{nope} 须报 E0347，实得 [${cNope.join(", ")}]`);
    assert.ok(!cNope.includes("E0504_UNEXPORTED_MODULE"), `import std.io.{nope} 不得叠报 E0504，实得 [${cNope.join(", ")}]`);
  });
});

test("T65 D460（第 0 步核对补充）：impl 方法前向调用（含跨 impl 块）、闭包体内前向调用、直接/互递归正反与 jenny_test 前向调用", () => {
  // 1. 跨 impl 块方法前向调用 + 闭包体内前向调用 + 直接递归 / 互递归不逃逸正例
  clean(`
struct S { v: i64 }
impl S {
  fn entry(self, s: mut []str) {
    var order: Vec<isize> = Vec.new()
    self.later(s, order.as_mut_slice())
    val clo: fn(mut []str) -> void = fn[](xs: mut []str) -> void {
      var tmp: Vec<isize> = Vec.new()
      helper_after(xs, tmp.as_mut_slice())
    }
    clo(s)
  }
}
impl S {
  fn later(self, s: mut []str, order: mut []isize) {
    s.swap(0, 1)
    order[0] = 1
  }
}
fn helper_after(s: mut []str, order: mut []isize) {
  s.swap(0, 1)
}
fn rec_safe(s: mut []str, order: mut []isize, n: i64) {
  if n > 0 {
    rec_safe(s, order, n - 1)
  } else {
    s.swap(0, 1)
  }
}
fn mutual_a(s: mut []str, order: mut []isize, n: i64) {
  if n > 0 { mutual_b(s, order, n - 1) }
}
fn mutual_b(s: mut []str, order: mut []isize, n: i64) {
  if n > 0 { mutual_a(s, order, n - 1) } else { s.swap(0, 1) }
}
fn call_recs(s: mut []str) {
  var order: Vec<isize> = Vec.new()
  rec_safe(s, order.as_mut_slice(), 2)
  mutual_a(s, order.as_mut_slice(), 2)
}
`);

  // 2. jenny_test 测试块调用定义在后面的助手函数（同时覆写前向传递 mut []str 视图给后定义助手）
  withTmpDir((dir) => {
    const jni = join(dir, "t.jni");
    writeFileSync(
      jni,
      "```jenny_decl\n" +
        "pub fn dummy() -> i64\n" +
        "```\n" +
        "```jenny_test\n" +
        'test "fwd_helper" {\n' +
        "  var arr: [2]str = [\"a\", \"b\"]\n" +
        "  val s: mut []str = arr.as_mut_slice()\n" +
        "  var order: Vec<isize> = Vec.new()\n" +
        "  order.push(0)\n" +
        "  test_helper(s, order.as_mut_slice())\n" +
        "}\n" +
        "fn test_helper(s: mut []str, order: mut []isize) {\n" +
        "  s.swap(0, 1)\n" +
        "}\n" +
        "```\n",
    );
    const r = checkFile(jni, false);
    const cs = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(cs, [], `jenny_test 前向调用应零诊断，实得 [${cs.join(", ")}]`);
  });

  // 3. 跨模块 FlowImpl 注入回归（仅返回两个视图形参之一，调用方只冻结该形参，绝不因 calleeKey 失配退回 FlowContract）
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "cm"\nversion = "0.1.0"\nallow_effects = []\n`);
    mkdirSync(join(dir, "util"), { recursive: true });
    writeFileSync(
      join(dir, "util", "mod.jni"),
      "```jenny_decl\nmodule cm.util\npub fn pick_first(a: str, b: str) -> str\n```\n",
    );
    writeFileSync(
      join(dir, "util", "mod.jn"),
      `module cm.util\npub fn pick_first(a: str, b: str) -> str { return a }\n`,
    );
    const mainFile = join(dir, "mod.jn");
    writeFileSync(
      mainFile,
      `module cm
import cm.util.{pick_first}

fn ok() -> i64 {
  val keep: String = String.from_str("stay")
  var drop_me: String = String.from_str("gone")
  val v: str = pick_first(keep.as_str(), drop_me.as_str())
  drop_me = String.from_str("mutated")
  return v.len()
}
`,
    );
    const r = checkFile(mainFile, false);
    const cs = r.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(cs, [], `跨模块 FlowImpl 注入应仅冻结 a、允许修改 b，实得 [${cs.join(", ")}]`);
  });
});

test("T66 D460（第 0 步核对补充）：D236 等价覆盖转移（纯 .jni 无体泛型声明走 FlowContract 仍报 E0207+E0202）与 SCC 上限回退 FlowContract", () => {
  // 1. 纯 .jni 无体外部泛型声明（永远回退 FlowContract）：锁定 viewTp 含 sig.typeParams
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "dc"\nversion = "0.1.0"\nallow_effects = []\n`);
    mkdirSync(join(dir, "ext"), { recursive: true });
    writeFileSync(
      join(dir, "ext", "mod.jni"),
      "```jenny_decl\nmodule dc.ext\npub trait Tr { fn name(self) -> str }\npub fn ext_g<U: Tr>(u: U) -> str\n```\n",
    );
    const mainFile = join(dir, "mod.jn");
    writeFileSync(
      mainFile,
      `module dc
import dc.ext.{Tr, ext_g}
struct Holder { s: str }
impl Tr for Holder { fn name(self) -> str { return self.s } }
fn bad() -> i64 {
  var buf: String = String.from_str("hi")
  val v: str = ext_g(Holder { s: buf.as_str() })
  buf = String.from_str("x")
  return v.len()
}
`,
    );
    const r = checkFile(mainFile, false);
    const allDiags = r.current.segs.flatMap((s) => s.diagnostics);
    const codes = allDiags.map((d) => d.code);
    assert.ok(codes.includes("E0207_LOCAL_VIEW_RETURN_ESCAPE"), `期望 E0207，实得 [${codes.join(", ")}]`);
    assert.ok(codes.includes("E0202_VIEW_INVALIDATION"), `期望 E0202，实得 [${codes.join(", ")}]`);
    assert.ok(allDiags.some((d) => d.message.includes("此处使用签名契约")), `期望注明“此处使用签名契约”`);
  });

  // 2. SCC 上限未收敛时失败关闭回退 FlowContract（通过可注入 maxSccIters=0 锁住回退分支）
  const src = `
fn caller(mut dst: str, a: str) {
  val s: String = String.from_str("local")
  ping(mut dst, a, s.as_str(), 1)
}
fn ping(mut d: str, x: str, y: str, n: i64) {
  if n > 0 { pong(mut d, x, y, n - 1) }
}
fn pong(mut d: str, x: str, y: str, n: i64) {
  if n > 0 { ping(mut d, x, y, n - 1) } else { d = x }
}
`;
  const lx = lex(src, "scc_cap.jn");
  const pr = parseTokens(lx.tokens, "scc_cap.jn");
  assert.ok(pr.file !== null && pr.diagnostics.length === 0);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  // 正常不限次：ping/pong 仅写入 x，不写入 y，caller 零诊断
  const repNormal = checkOwnership(model);
  assert.equal(repNormal.diagnostics.length, 0, `正常 SCC 收敛应零诊断，实得 ${JSON.stringify(repNormal.diagnostics)}`);
  // 注入极小上限 0：SCC 触顶未收敛，回退保守 FlowContract 报 E0203（含“此处使用签名契约”）
  const repCapped = checkOwnership(model, undefined, { maxSccIters: 0 });
  assert.ok(
    repCapped.diagnostics.some((d) => d.code === "E0203_VIEW_STRUCT_ESCAPE" && d.message.includes("此处使用签名契约")),
    `SCC 触顶未收敛须失败关闭回退 FlowContract 报 E0203，实得 ${JSON.stringify(repCapped.diagnostics)}`,
  );
});

test("T67 D453（成对同构回归）：同名本模块函数 vs 导入模块函数（只读/mut/own 三模态、真实形参名与局部 fn 形参遮蔽）", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = []\n`);
    mkdirSync(join(dir, "util"), { recursive: true });
    writePairedJn(
      join(dir, "util", "mod.jn"),
      `module pk.util
pub struct Box { pub v: heap i64 }
pub fn take(mut dest: i64) -> i64 { dest = dest + 1; return dest }
pub fn eat(b: Box) -> i64 { return *b.v }
pub fn touch(mut x: i64) -> i64 { x = x + 1; return x }
`,
    );
    // 1. own 模态正反例：本模块 eat(own b: Box) 与 util.eat(b: Box) 同名，漏写 own 时必须报 E0211 且形参名显示真实名 b 而非 p0
    const modOwnBad = join(dir, "own_bad.jn");
    writeFileSync(
      modOwnBad,
      `module pk.own_bad
import pk.util
import pk.util.{Box}
fn eat(own b: Box) -> i64 { return *b.v }
fn run() -> i64 {
  val x: Box = Box { v: new heap i64 { 1 } }
  return eat(x)
}
`,
    );
    const rOwnBad = checkFile(modOwnBad, false);
    const dOwnBad = rOwnBad.current.segs.flatMap((s) => s.diagnostics);
    assert.ok(
      dOwnBad.some((d) => d.code === "E0211_IMPLICIT_MOVE_FORBIDDEN" && d.message.includes("形参 b ") && !d.message.includes("p0")),
      `本模块 eat(own b) 缺 own 须报 E0211 并显示形参名 b（非 p0），实得 ${JSON.stringify(dOwnBad)}`,
    );

    // 2. 局部 fn 形参名与导入模块函数 util.touch(mut x) 同名：不误取 util.touch 的 mut 模态
    const modShadow = join(dir, "shadow_fn_param.jn");
    writeFileSync(
      modShadow,
      `module pk.shadow_fn_param
import pk.util
fn apply(touch: fn(i64) -> i64) -> i64 {
  return touch(7)
}
`,
    );
    const rShadow = checkFile(modShadow, false);
    const cShadow = rShadow.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code));
    assert.deepEqual(cShadow, [], `局部 fn 形参 touch 不应串取 util.touch(mut x) 模态，实得 [${cShadow.join(", ")}]`);
  });
});

test("T68 D395（borrow_cfg 白盒锁）：selectMethodSig 与 builtinSig 对 CB<i64, K / (2+2) / Lim.SZ / m.K> 均命中 impl<T> CB<T, 4>", () => {
  // 1) 同模块具名常量 K、常量表达式 (2 + 2)、关联常量 Lim.SZ 与不匹配反例 CB<i64, 5>
  const srcLocal = `
const K: isize = 4
struct Lim {}
impl Lim {
  pub const SZ: isize = 4
}
struct CB<T: NonView, const N: isize> {
  v: Vec<T>
}
impl<T: NonView> CB<T, 4> {
  pub fn mut_touch(mut self) {
    self.v.clear()
  }
}
fn probe() {
  var b_k: CB<i64, K> = CB { v: Vec.new() }
  var b_expr: CB<i64, (2 + 2)> = CB { v: Vec.new() }
  var b_assoc: CB<i64, Lim.SZ> = CB { v: Vec.new() }
  var b_miss: CB<i64, 5> = CB { v: Vec.new() }
  b_k.mut_touch()
  b_expr.mut_touch()
  b_assoc.mut_touch()
}
`;
  const pr = parseTokens(lex(srcLocal, "d395_t68_local.jn").tokens, "d395_t68_local.jn");
  assert.equal(pr.diagnostics.length, 0, `d395_t68_local 解析应无错`);
  const core = coreOf(pr.file!);
  const res = resolveModule(core, []);
  checkDeclRules(core, [], null, res.diagnostics, res.declRefs);
  const model = buildBorrowCfg(core, res.opaque, [], res.declRefs);
  const fn = model.fns.find((f) => f.name === "probe");
  assert.ok(fn !== undefined && fn.body.kind === "block", "应找到 probe 函数且函数体为 block");
  const varTypes = new Map<string, NonNullable<Extract<(typeof fn.body.stmts)[number], { kind: "bind" }>["ty"]>>();
  for (const s of fn.body.stmts) {
    if (s.kind === "bind" && s.ty !== null) varTypes.set(s.name, s.ty);
  }
  for (const vname of ["b_k", "b_expr", "b_assoc"]) {
    const ty = varTypes.get(vname);
    assert.ok(ty !== undefined, `应记录局部 ${vname} 的 CoreType`);
    const hit = selectMethodSig(model, ty, "mut_touch");
    assert.ok(hit !== null, `selectMethodSig(${vname}, mut_touch) 须命中 impl<T> CB<T, 4>，实得 null（ty=${JSON.stringify(ty)}）`);
    assert.equal(hit.ms.sig.params[0]?.mode, "mut", `${vname}.mut_touch 首参应为 mut self`);
  }
  const missTy = varTypes.get("b_miss");
  assert.ok(missTy !== undefined, "应记录 b_miss 的 CoreType");
  assert.equal(selectMethodSig(model, missTy, "mut_touch"), null, "CB<i64, 5> 不得误命中 impl<T> CB<T, 4>");

  // 通过 builtinSig（borrow_cfg/ownership 实际调用入口）校验 3 个 call 表达式均命中 mut_touch
  const callStmts = fn.body.stmts.filter((s) => s.kind === "expr" && s.expr.kind === "call");
  assert.equal(callStmts.length, 3, "probe 中应有 3 条 mut_touch 调用语句");
  const typeEnv = {
    exprType: (e: { kind: string; name?: string }) => (e.kind === "ident" && e.name ? varTypes.get(e.name) ?? null : null),
  };
  for (const cs of callStmts) {
    if (cs.kind !== "expr" || cs.expr.kind !== "call") continue;
    const hit = builtinSig(model, cs.expr, typeEnv as never);
    assert.ok(hit !== null && hit.builtin === null, `builtinSig 对调用节点须命中用户 impl<T> CB<T, 4>.mut_touch`);
    assert.equal(hit.sig.params[0]?.mode, "mut", `builtinSig 返回签名首参应为 mut self`);
  }

  // 2) 跨模块导入常量 m.K：CB<i64, m.K> 同样命中 impl<T> CB<T, 4>
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "case"\nversion = "0.1.0"\n`);
    writeFileSync(join(dir, "m.jni"), "```jenny_decl\nmodule case.m\npub const K: isize = 4\n```\n");
    writeFileSync(join(dir, "m.jn"), "module case.m\n");
    const casePath = join(dir, "case.jn");
    writeFileSync(
      casePath,
      `module case
import case.m
struct CB<T: NonView, const N: isize> {
  v: Vec<T>
}
impl<T: NonView> CB<T, 4> {
  fn mut_touch(mut self) {
    self.v.clear()
  }
}
fn probe_cross() {
  var b_mod: CB<i64, m.K> = CB { v: Vec.new() }
  b_mod.mut_touch()
}
`,
    );
    const prepared = prepareCheckedCoreProgram(casePath, { targetPtrBytes: 8 });
    assert.equal(prepared.totalErrors, 0, "跨模块 probe_cross 前置 check 应零错");
    const coreCase = prepared.coreFiles.find((f) => f.span.file === casePath)!;
    const extDeps = [...prepared.blueprintFiles, ...prepared.coreFiles.filter((f) => f.span.file !== casePath)];
    const rCross = resolveModule(coreCase, extDeps);
    checkDeclRules(coreCase, extDeps, null, rCross.diagnostics, rCross.declRefs);
    const bcCross = buildBorrowCfg(coreCase, rCross.opaque, extDeps, rCross.declRefs);
    const fnCross = bcCross.fns.find((f) => f.name === "probe_cross");
    assert.ok(fnCross !== undefined && fnCross.body.kind === "block", "应找到 probe_cross 且函数体为 block");
    const bindStmt = fnCross.body.stmts.find((s) => s.kind === "bind" && s.name === "b_mod");
    assert.ok(bindStmt !== undefined && bindStmt.kind === "bind" && bindStmt.ty !== null, "应记录 b_mod 的 CoreType");
    const hitCross = selectMethodSig(bcCross, bindStmt.ty, "mut_touch");
    assert.ok(hitCross !== null, `跨模块 selectMethodSig(CB<i64, m.K>, mut_touch) 须命中 impl<T> CB<T, 4>，实得 null（ty=${JSON.stringify(bindStmt.ty)}）`);
    assert.equal(hitCross.ms.sig.params[0]?.mode, "mut", "跨模块命中签名首参应为 mut self");
    const callCross = fnCross.body.stmts.find((s) => s.kind === "expr" && s.expr.kind === "call");
    assert.ok(callCross !== undefined && callCross.kind === "expr" && callCross.expr.kind === "call", "应找到 b_mod.mut_touch() 调用");
    const callHitCross = builtinSig(bcCross, callCross.expr, {
      exprType: (e: { kind: string; name?: string }) => (e.kind === "ident" && e.name === "b_mod" ? bindStmt.ty : null),
    } as never);
    assert.ok(callHitCross !== null && callHitCross.builtin === null, "跨模块 builtinSig(b_mod.mut_touch()) 须命中用户 impl<T> CB<T, 4>");
    assert.equal(callHitCross.sig.params[0]?.mode, "mut", "跨模块 builtinSig 命中签名首参应为 mut self");
  });
});









