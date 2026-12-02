// D133（T-20261112-dropeff-inference）：析构点计入效果推导——dropCalls / typeDropEff / MaybeMoved / 入口位置键 / FC-1 单测
// 走 checkModuleReport 真实路径：入口按 CLI 同口径另解析一份语法树（与包内入口语法树不是同一对象），σ 按位置键对上

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import { dropEdgeGrant, inferEffects, NO_SIGMA, type EffectReport } from "../../src/verify/effect_inferencer.ts";
import { resetSkips, skipEvents } from "../../src/verify/skip_audit.ts";
import { checkFile } from "../../src/check_file.ts";
import { resetCompilerState } from "../../src/state_reset.ts";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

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

const PRELUDE = `module app
import std.io
pub struct Res { fd: i64 }
impl Res {
  pub fn drop(own self) -> void {
    io.println("x")
  }
}
pub struct Box1 { r: Res }
pub struct Plain { n: i64, s: String }
pub fn mk() -> Res { return Res { fd: 1 } }
`;

/** 单包（授予 IO，不出 E0204）跑一遍检查，返回效果推导结果、诊断码与 E0204-dropeff 跳过 */
function run(body: string): { eff: EffectReport; codes: string[]; skips: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "jenny-dropeff-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\nallow_effects = ["IO"]\n`);
    const entry = join(dir, "main.jn");
    const src = PRELUDE + body;
    writeFileSync(entry, src);
    const pr = parseTokens(lex(src, entry).tokens, entry);
    assert.ok(pr.file !== null);
    resetSkips();
    const rep = checkModuleReport(pr.file, [], null, loadPackage(entry));
    const skips = skipEvents().filter((e) => e.rule === "E0204-dropeff").map((e) => `${e.category} ${e.site}`);
    assert.ok(rep.effects !== undefined, "有包图时应带效果推导结果");
    return { eff: rep.effects, codes: rep.diagnostics.map((d) => d.code ?? ""), skips };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function setOf(eff: EffectReport, fn: string): string[] {
  for (const [d, s] of eff.sets) if (d.name === fn) return [...s].sort();
  throw new Error(`没有函数 ${fn}`);
}

function dropCallsOf(eff: EffectReport, fn: string): string[] {
  for (const [d, s] of eff.dropCalls) if (d.name === fn) return [...s].sort();
  return [];
}

function typeEff(eff: EffectReport, name: string): string[] {
  for (const [k, s] of eff.typeDropEff) if (k === name || k.endsWith("." + name) || k.endsWith("::" + name) || k.endsWith(":" + name)) return [...s].sort();
  return [];
}

test("D133-1 typeDropEff：带钩子类型、成员并、无钩子类型（成员 String 为空）", () => {
  const { eff, codes } = run("");
  assert.deepEqual(codes.filter((c) => c.startsWith("E")), []);
  assert.deepEqual(typeEff(eff, "Res"), ["IO"]);
  assert.deepEqual(typeEff(eff, "Box1"), ["IO"]);
  assert.deepEqual(typeEff(eff, "Plain"), []);
});

test("D133-2 计入点：作用域出口 / 临时值 / 覆写 / drop 计入，return own 交出不计入；入口按位置键取到事实（零跳过）", () => {
  const { eff, skips } = run(`
pub fn scopeExit() -> void { val r: Res = mk() }
pub fn temp() -> void { mk() }
pub fn overwrite() -> Res {
  var r: Res = mk()
  r = mk()
  return own r
}
pub fn dropIt() -> void {
  val r: Res = mk()
  drop r
}
pub fn give() -> Res {
  val r: Res = mk()
  return own r
}
pub fn plain(p: Plain) -> i64 { return p.n }
`);
  for (const f of ["scopeExit", "temp", "overwrite", "dropIt"]) assert.deepEqual(setOf(eff, f), ["IO"], f);
  assert.deepEqual(setOf(eff, "give"), []);
  assert.deepEqual(setOf(eff, "plain"), []);
  assert.deepEqual(skips, []);
});

test("D133-3 MaybeMoved：一边交出、另一边仍持有的值在汇合后的出口计入；两边都交出不计入", () => {
  const { eff } = run(`
pub fn oneSide(c: bool) -> Res? {
  val r: Res = mk()
  if c { return own r }
  return null
}
pub fn bothSides(c: bool) -> Res {
  val r: Res = mk()
  if c { return own r }
  return own r
}
pub fn joinOneSide(c: bool, mut v: Vec<Res>) -> void {
  val r: Res = mk()
  if c { v.push(own r) }
}
pub fn joinBothSides(c: bool, mut v: Vec<Res>) -> void {
  val r: Res = mk()
  if c { v.push(own r) } else { v.push(own r) }
}
`);
  assert.deepEqual(setOf(eff, "oneSide"), ["IO"]);
  assert.deepEqual(setOf(eff, "bothSides"), []);
  // 两条路径都落到同一出口：汇合按“任一路径仍持有”（some），不是“全部路径仍持有”
  assert.deepEqual(setOf(eff, "joinOneSide"), ["IO"]);
  assert.deepEqual(setOf(eff, "joinBothSides"), []);
});

test("D133-4 dropCalls：泛型形参在被调方析构进摘要，交出的不进；调用点按实例化计入（T = Res 有、T = i64 无）", () => {
  const { eff } = run(`
fn hold<T>(own x: T) -> void { }
fn pass<T>(own x: T) -> T { return own x }
fn holdVec<T>(own v: Vec<T>) -> void { }
pub fn useRes() -> void { hold(mk()) }
pub fn useInt() -> void { hold(5) }
pub fn useVec() -> void {
  var v: Vec<Res> = Vec.new()
  holdVec(own v)
}
`);
  assert.deepEqual(dropCallsOf(eff, "hold"), ["T"]);
  assert.deepEqual(dropCallsOf(eff, "pass"), []);
  assert.deepEqual(dropCallsOf(eff, "holdVec"), ["T"]);
  assert.deepEqual(setOf(eff, "hold"), []);
  assert.deepEqual(setOf(eff, "useRes"), ["IO"]);
  assert.deepEqual(setOf(eff, "useInt"), []);
  assert.deepEqual(setOf(eff, "useVec"), ["IO"]);
});

test("D133-5 drops(T)：Vec<Res>.clear 计入，Vec<i64>.clear 不计入", () => {
  const { eff } = run(`
pub fn clearRes(mut v: Vec<Res>) -> void {
  v.clear()
}
pub fn clearInt(own v: Vec<i64>) -> Vec<i64> {
  var w: Vec<i64> = own v
  w.clear()
  return own w
}
`);
  assert.deepEqual(setOf(eff, "clearRes"), ["IO"]);
  assert.deepEqual(setOf(eff, "clearInt"), []);
});

test("D133-6 FC-1：不带 σ 时每个有函数体的节点记 capability 跳过，不计析构点", () => {
  const dir = mkdtempSync(join(tmpdir(), "jenny-dropeff-"));
  try {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\nallow_effects = ["IO"]\n`);
    const entry = join(dir, "main.jn");
    writeFileSync(entry, PRELUDE + "pub fn scopeExit() -> void { val r: Res = mk() }\n");
    resetSkips();
    const eff = inferEffects(loadPackage(entry), NO_SIGMA);
    assert.deepEqual(setOf(eff, "scopeExit"), []);
    assert.ok(skipEvents().some((e) => e.rule === "E0204-dropeff" && e.category === "capability" && e.site.includes("不带 σ")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D133-7 补齐遍不留身份副作用：以未导入的配对蓝图为入口检查，E0114 配对判定与不带补齐遍时一致（withStampRollback）", () => {
  const corpus = join(dirname(fileURLToPath(import.meta.url)), "..", "spec_corpus");
  const codesOf = (rel: string): string[] => {
    resetCompilerState();
    const r = checkFile(join(corpus, rel), false);
    const out: string[] = [];
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code !== null) out.push(d.code);
    for (const p of r.paired) if (p.diag.code !== null) out.push(p.diag.code);
    return out.filter((c) => c.startsWith("E0114"));
  };
  // E0114-N14：同名类型分属两个模块，配对实现签名确实不一致——两个兄弟蓝图入口都要报
  for (const f of ["E0114/E0114-N14/a.jni", "E0114/E0114-N14/b.jni"]) assert.ok(codesOf(f).length > 0, `${f} 应报 E0114`);
  // E0317-N21：配对签名一致——两个兄弟蓝图入口都不报
  for (const f of ["E0317/E0317-N21/a.jni", "E0317/E0317-N21/b.jni"]) assert.deepEqual(codesOf(f), [], `${f} 不应报 E0114`);
  resetCompilerState();
});

test("D133-8 trait 默认体的 Self 析构是参数化依赖（返工 B3）：默认方法摘要 dropCalls 含 Self、推导集为空；调用点按接收者实例化", () => {
  const { eff, codes } = run(`
pub trait Sink {
  fn consume(own self) -> void { }
}
pub struct WR { r: Res }
pub struct WP { n: i64 }
impl Sink for WR {}
impl Sink for WP {}
pub fn useWR() -> void {
  val w: WR = WR { r: mk() }
  w.consume()
}
pub fn useWP() -> void {
  val w: WP = WP { n: 1 }
  w.consume()
}
`);
  assert.deepEqual(codes, []);
  assert.deepEqual(dropCallsOf(eff, "consume"), ["Self"]);
  assert.deepEqual(setOf(eff, "consume"), []);
  assert.deepEqual(setOf(eff, "useWR"), ["IO"]);
  assert.deepEqual(setOf(eff, "useWP"), []);
});

test("D133-9 门禁 1b 析构边配额（返工 B4 / W4）：提供包是直接依赖取该边；是 std 时回退到 std 依赖条目；都没有不核对", () => {
  const edges = new Map([["mid", new Set<string>()]]);
  const stdGrant = new Set(["IO"]);
  const stdPkgs = new Set(["std"]);
  assert.deepEqual([...(dropEdgeGrant("mid", edges, stdGrant, stdPkgs) ?? ["<none>"])], []);
  assert.deepEqual([...(dropEdgeGrant("std", edges, stdGrant, stdPkgs) ?? ["<none>"])], ["IO"]);
  assert.deepEqual([...(dropEdgeGrant("std", undefined, new Set<string>(), stdPkgs) ?? ["<none>"])], []);
  assert.equal(dropEdgeGrant("lib", edges, stdGrant, stdPkgs), undefined);
});

test("D133-10 own 链认领（返工 B1）：冗余 `own <临时值>`（W0203 空操作）在移交位被认领，不计析构点；裸 `own r` 未认领计入", () => {
  const { eff, codes } = run(`
pub fn bindOwnCall() -> Res {
  val a: Res = own mk()
  return own a
}
pub fn retOwnCall() -> Res {
  return own mk()
}
pub fn bareOwn() -> void {
  val r: Res = mk()
  own r
}
`);
  assert.ok(codes.every((c) => c.startsWith("W0203")), codes.join(","));
  assert.deepEqual(setOf(eff, "bindOwnCall"), []);
  assert.deepEqual(setOf(eff, "retOwnCall"), []);
  assert.deepEqual(setOf(eff, "bareOwn"), ["IO"]);
});
