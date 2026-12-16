// D133（T-20261112-dropeff-inference）：析构点计入效果推导——dropCalls / typeDropEff / MaybeMoved / 入口位置键 / FC-1 单测
// 走 checkModuleReport 真实路径：入口按 CLI 同口径另解析一份语法树（与包内入口语法树不是同一对象），σ 按位置键对上

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { stampModuleIdentity, pkgModKeyOf } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { loadPackage, STD_PKG_ID, type LoadedModule, type LoadedPackage } from "../../src/module/package.ts";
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

function buildStdMemPkg(appCode: string, appGrant: string[], stdDepGrant?: string[]): LoadedPackage {
  const parseMem = (code: string, filePath: string, pkgId: string): LoadedModule => {
    const lx = lex(code, filePath);
    const pr = parseTokens(lx.tokens, filePath);
    assert.equal(lx.diagnostics.length, 0, `${filePath}: ${lx.diagnostics.map((d) => d.message).join(";")}`);
    assert.equal(pr.diagnostics.length, 0, `${filePath}: ${pr.diagnostics.map((d) => d.message).join(";")}`);
    const modPath = pr.file.module?.path.join(".") ?? "";
    const pkgModKey = pkgModKeyOf(pkgId, modPath);
    stampModuleIdentity(coreOf(pr.file), pkgId, pkgModKey);
    return {
      path: filePath,
      module: modPath,
      file: pr.file,
      isBlueprint: false,
      pkgDir: pkgId === STD_PKG_ID ? "/fake_std" : "/fake_app",
      pkgId,
      pkgModKey,
      vis: "pub",
    };
  };
  const stdIo = parseMem(
    `module std.io\npub fn println(s: str) {}\n`,
    "/fake_std/io/mod.jn",
    STD_PKG_ID,
  );
  const stdCol = parseMem(
    `module std.collections\npub struct Node { pub x: i64 }\npub fn mk_lru() -> handle(own) Node {\n  return new handle Node { x: 1 }\n}\n`,
    "/fake_std/collections/mod.jn",
    STD_PKG_ID,
  );
  const stdTime = parseMem(
    `module std.time\nimport std.io\npub struct Duration { pub secs: i64 }\nimpl Duration {\n  pub fn from_secs(s: i64) -> Duration { return Duration { secs: s } }\n}\npub struct Instant { pub ticks: i64 }\nimpl Instant {\n  pub fn now() -> Instant {\n    io.println("clock")\n    return Instant { ticks: 1 }\n  }\n}\npub fn now_with_io() -> i64 {\n  io.println("clock")\n  return 1\n}\n`,
    "/fake_std/time/mod.jn",
    STD_PKG_ID,
  );
  const appMain = parseMem(appCode, "/fake_app/main.jn", "path:/fake_app");
  const mods = [appMain, stdCol, stdTime, stdIo];
  const byMod = new Map(mods.map((m) => [m.module, m]));
  const byKey = new Map(mods.map((m) => [m.pkgModKey, m]));
  const edges = new Map(
    mods.map((m) => [
      m,
      m.file.items
        .filter((it): it is Extract<typeof it, { kind: "ImportDecl" }> => it.kind === "ImportDecl")
        .map((imp) => {
          const isStd = imp.path[0] === "std";
          return {
            decl: imp,
            target: byMod.get(imp.path.join(".")) ?? null,
            stdTag: isStd ? (imp.path[1] ?? null) : null,
          };
        }),
    ]),
  );
  const stdGrantsByPkg = new Map<string, Set<string>>();
  if (stdDepGrant !== undefined) stdGrantsByPkg.set("/fake_app", new Set(stdDepGrant));
  return {
    rootDir: "/fake_app",
    entry: appMain,
    modules: mods,
    catalogs: new Map(),
    moduleByKey: byKey,
    edges,
    cAliases: new Set(),
    grants: new Map([
      ["/fake_app", new Set(appGrant)],
      ["/fake_std", new Set(["IO", "FileSystem", "Net", "Env", "Process", "Unsafe"])],
    ]),
    depGrants: stdDepGrant !== undefined ? new Map([["std", new Set(stdDepGrant)]]) : new Map(),
    stdGrantsByPkg,
    depEdgeGrants: new Map([["/fake_app", new Map()]]),
    rootPkgName: "app",
    manifestDiags: [],
    pkgNames: new Map([
      ["/fake_app", "app"],
      ["/fake_std", "std"],
    ]),
  };
}

test("D339-r17 非 STD_TAGS 的 std.* 模块与成员调用边精确传导 IO 与 AllocHandle（不丢边、不污染纯函数）", () => {
  const pkg = buildStdMemPkg(
    `module app.main
import std.collections
import std.collections.{mk_lru}
import std.time
pub fn caller_mod() -> handle(own) collections.Node {
  val _t: i64 = time.now_with_io()
  return collections.mk_lru()
}
pub fn caller_mem() -> handle(own) collections.Node {
  return mk_lru()
}
`,
    [],
  );
  const eff = inferEffects(pkg, NO_SIGMA);
  assert.deepEqual(setOf(eff, "caller_mod"), ["AllocHandle", "IO"]);
  assert.deepEqual(setOf(eff, "caller_mem"), ["AllocHandle"]);
  assert.ok(eff.diags.some((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION"), "app allow_effects=[] 调 time.now_with_io 必报 E0204");
});

test("D339 连带修复 A：std.time 成对探针（模块限定 time.Instant.now / time.Duration.from_secs 与成员导入同判）", () => {
  const pkgMod = buildStdMemPkg(
    `module app.main
import std.time
pub fn pure_dur() -> time.Duration {
  return time.Duration.from_secs(5)
}
pub fn dirty_now() -> time.Instant {
  return time.Instant.now()
}
`,
    ["IO"],
  );
  const effMod = inferEffects(pkgMod, NO_SIGMA);
  assert.deepEqual(effMod.diags, []);
  assert.deepEqual(setOf(effMod, "pure_dur"), []);
  assert.deepEqual(setOf(effMod, "dirty_now"), ["IO"]);

  const pkgMem = buildStdMemPkg(
    `module app.main
import std.time.{Duration, Instant}
pub fn pure_dur() -> Duration {
  return Duration.from_secs(5)
}
pub fn dirty_now() -> Instant {
  return Instant.now()
}
`,
    ["IO"],
  );
  const effMem = inferEffects(pkgMem, NO_SIGMA);
  assert.deepEqual(effMem.diags, []);
  assert.deepEqual(setOf(effMem, "pure_dur"), []);
  assert.deepEqual(setOf(effMem, "dirty_now"), ["IO"]);
});

test("D346 连带修复 B：Gate 1b 普通跨包调用边回退 std 配额（收窄报 1 条 E0204 不叠报、未收窄不报）", () => {
  const src = `module app.main
import std.time
pub fn use_clock() -> i64 {
  return time.now_with_io()
}
`;
  // 1) 负例：app [package] allow_effects=["IO"]，但 [dependencies].std allow_effects=[] → Gate 1b 必报恰好 1 条 E0204（不与 Gate 1a 叠报）
  const pkgNarrow = buildStdMemPkg(src, ["IO"], []);
  const effNarrow = inferEffects(pkgNarrow, NO_SIGMA);
  const e204s = effNarrow.diags.filter((d) => d.code === "E0204_EFFECT_GRANT_VIOLATION");
  assert.equal(e204s.length, 1, `收窄 [dependencies].std 后应报恰好 1 条 E0204，实得 ${e204s.length} 条：${e204s.map((d) => d.message).join(" | ")}`);

  // 2) 正例：app [package] allow_effects=["IO"] 且 [dependencies].std allow_effects=["IO"] → 0 诊断
  const pkgWide = buildStdMemPkg(src, ["IO"], ["IO"]);
  const effWide = inferEffects(pkgWide, NO_SIGMA);
  assert.deepEqual(effWide.diags, []);
});

test("D498 配对模块双侧检查：未被本遍覆盖的入口 .jn 函数体不因缺 instByPos 触发 FC-5 假报 E0204，且真实违例双方向均照报", () => {
  const corpus = join(dirname(fileURLToPath(import.meta.url)), "..", "spec_corpus");
  const allCodesOf = (filePath: string): string[] => {
    resetCompilerState();
    const r = checkFile(filePath, false);
    const out: string[] = [];
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code !== null) out.push(d.code);
    for (const p of r.paired) if (p.diag.code !== null) out.push(p.diag.code);
    return out;
  };

  // 1) E0204-P32/sub.jn 与 sub.jni 双向直检：Cell<i64> 算符调用均须零错误（修复前两方向均假报 E0204）
  assert.deepEqual(allCodesOf(join(corpus, "E0204/E0204-P32/sub.jn")), [], "E0204-P32/sub.jn 不应假报 E0204");
  assert.deepEqual(allCodesOf(join(corpus, "E0204/E0204-P32/sub.jni")), [], "E0204-P32/sub.jni 不应假报 E0204");
  assert.deepEqual(allCodesOf(join(corpus, "E0204/E0204-P32/case.jn")), [], "E0204-P32/case.jn 应零诊断");

  // 2) 自建配对 trait 默认体 + 泛型算符正反例（独立包目录隔离，覆盖 .jn 与 .jni 双入口方向）
  const makePkg = (
    name: string,
    extraFiles: Record<string, string>,
  ): string => {
    const dir = mkdtempSync(join(tmpdir(), `jenny-d498-${name}-`));
    const libDir = join(dir, "lib");
    const trDir = join(dir, "tr");
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\nallow_effects = []\n\n[dependencies]\nlib = { path = "lib", allow_effects = ["IO"] }\ntr = { path = "tr", allow_effects = [] }\n`,
    );
    mkdirSync(libDir, { recursive: true });
    mkdirSync(trDir, { recursive: true });
    writeFileSync(join(libDir, "Tapestry.toml"), `[package]\nname = "lib"\nallow_effects = ["IO"]\n`);
    writeFileSync(
      join(libDir, "pkg.jni"),
      "```jenny_decl\nmodule lib\npub struct Res { fd: i64 }\nimpl Res { pub fn drop(own self) -> void }\npub fn mk() -> Res\n```\n",
    );
    writeFileSync(
      join(libDir, "pkg.jn"),
      `module lib\nimport std.io\nimpl Res {\n  pub fn drop(own self) -> void { io.println("x") }\n}\npub fn mk() -> Res { return Res { fd: 1 } }\n`,
    );
    writeFileSync(join(trDir, "Tapestry.toml"), `[package]\nname = "tr"\nallow_effects = []\n`);
    writeFileSync(
      join(trDir, "pkg.jni"),
      "```jenny_decl\nmodule tr\npub trait Sink { fn consume(own self) -> void { } }\n```\n",
    );
    for (const [k, v] of Object.entries(extraFiles)) writeFileSync(join(dir, k), v);
    return dir;
  };

  // 2a) 正例：配对的 ok.jni + ok.jn，WP 无钩子调用 trait 默认体 w.consume()，双方向均零错误
  const okDir = makePkg("ok", {
    "ok.jni": "```jenny_decl\nmodule ok\npub fn root() -> void\n```\n",
    "ok.jn": `module ok\nimport lib.{Res, mk}\nimport tr.{Sink}\nstruct WP { n: i64 }\nimpl Sink for WP {}\npub fn root() -> void {\n  val w: WP = WP { n: 1 }\n  w.consume()\n}\n`,
  });
  try {
    assert.deepEqual(allCodesOf(join(okDir, "ok.jn")), [], "配对 ok.jn 继承默认体且 Self=WP 无钩子不应假报 E0204");
    assert.deepEqual(allCodesOf(join(okDir, "ok.jni")), [], "配对 ok.jni 继承默认体且 Self=WP 无钩子不应假报 E0204");
  } finally {
    resetCompilerState();
    rmSync(okDir, { recursive: true, force: true });
  }

  // 2b) 反例（健全性守卫）：配对的 bad.jni + bad.jn，WR 含带 IO 析构钩子的 Res，调用 w.consume() 双方向都必须报 E0204/E0506
  const badDir = makePkg("bad", {
    "bad.jni": "```jenny_decl\nmodule bad\npub fn root() -> void\n```\n",
    "bad.jn": `module bad\nimport lib.{Res, mk}\nimport tr.{Sink}\nstruct WR { r: Res }\nimpl Sink for WR {}\npub fn root() -> void {\n  val w: WR = WR { r: mk() }\n  w.consume()\n}\n`,
  });
  try {
    assert.ok(allCodesOf(join(badDir, "bad.jn")).some((c) => c.startsWith("E0204") || c.startsWith("E0506")), "配对 bad.jn 真实 IO 析构违例必须报错");
    assert.ok(allCodesOf(join(badDir, "bad.jni")).some((c) => c.startsWith("E0204") || c.startsWith("E0506")), "配对 bad.jni 真实 IO 析构违例必须报错");
  } finally {
    resetCompilerState();
    rmSync(badDir, { recursive: true, force: true });
  }

  // 2c) 泛型算符反例（健全性守卫）：独立包配对 bad_op.jni + bad_op.jn 实例化 Cell<Res> 算符 +，双方向都必须报 E0204
  const badOpDir = makePkg("badop", {
    "util.jni": "```jenny_decl\nmodule util\nimport lib.{Res}\npub struct Cell<T> { v: i64 }\nimpl<T: NonView> Cell<T> { @operator(\"+\") pub fn add(self, o: Cell<T>) -> Cell<T> }\npub fn mkc() -> Cell<Res>\n```\n",
    "util.jn": `module util\nimport lib.{Res}\nimpl<T: NonView> Cell<T> {\n  @operator("+") pub fn add(self, o: Cell<T>) -> Cell<T> { val w: Vec<T> = Vec.new()\n    return Cell { v: 1 } }\n}\npub fn mkc() -> Cell<Res> { return Cell { v: 1 } }\n`,
    "bad_op.jni": "```jenny_decl\nmodule bad_op\npub fn go() -> i64\n```\n",
    "bad_op.jn": `module bad_op\nimport lib.{Res}\nimport util.{Cell, mkc}\npub fn go() -> i64 {\n  val a: Cell<Res> = mkc()\n  val b: Cell<Res> = mkc()\n  val c: Cell<Res> = a + b\n  return c.v\n}\n`,
  });
  try {
    assert.ok(allCodesOf(join(badOpDir, "bad_op.jn")).some((c) => c.startsWith("E0204")), "配对 bad_op.jn 真实 Cell<Res> 算符违例必须报 E0204");
    assert.ok(allCodesOf(join(badOpDir, "bad_op.jni")).some((c) => c.startsWith("E0204")), "配对 bad_op.jni 真实 Cell<Res> 算符违例必须报 E0204");
  } finally {
    resetCompilerState();
    rmSync(badOpDir, { recursive: true, force: true });
  }
});

test("D498/D499 返工锁：.jni 各段（jenny_decl 默认体与 jenny_test 测试块）循环规约统一按 .jn 遍完整效果集查 E0801（H01/H02/H06/H10/H11/H12 双入口对称）", () => {
  const shortCodesOf = (filePath: string): string[] => {
    resetCompilerState();
    const r = checkFile(filePath, false);
    const out: string[] = [];
    for (const s of r.current.segs) for (const d of s.diagnostics) if (d.code !== null && !d.code.startsWith("W")) out.push(d.code.slice(0, 5));
    for (const p of r.paired) if (p.diag.code !== null && !p.diag.code.startsWith("W")) out.push(p.diag.code.slice(0, 5));
    return [...new Set(out)].sort();
  };

  const defaultBodyJni = [
    "```jenny_decl",
    "module case",
    "",
    "pub fn pred(x: i64) -> bool",
    "pub trait Loop {",
    "  fn go(self, n: i64) -> i64 {",
    "    var i: i64 = 0",
    "    while i < n invariant pred(i) {",
    "      i = i + 1",
    "    }",
    "    return i",
    "  }",
    "}",
    "```",
    "",
  ].join("\n");

  const testBlockJni = [
    "```jenny_decl",
    "module case",
    "",
    "pub fn pred(x: i64) -> bool",
    "```",
    "",
    "```jenny_test",
    'test "loop spec" {',
    "  var i: i64 = 0",
    "  while i < 3 invariant pred(i) {",
    "    i = i + 1",
    "  }",
    "  assert(i == 3)",
    "}",
    "```",
    "",
  ].join("\n");

  const runCase = (
    name: string,
    caseJni: string,
    caseJn: string,
    allowEffects: string,
  ): { readonly jn: string[]; readonly jni: string[] } => {
    const dir = mkdtempSync(join(tmpdir(), `jenny-d498-e0801-${name}-`));
    try {
      const libDir = join(dir, "lib");
      mkdirSync(libDir, { recursive: true });
      writeFileSync(
        join(dir, "Tapestry.toml"),
        `[package]\nname = "app"\nallow_effects = ${allowEffects}\n\n[dependencies]\nlib = { path = "lib", allow_effects = ["IO"] }\n`,
      );
      writeFileSync(join(libDir, "Tapestry.toml"), `[package]\nname = "lib"\nallow_effects = ["IO"]\n`);
      writeFileSync(
        join(libDir, "pkg.jni"),
        "```jenny_decl\nmodule lib\npub struct Res { fd: i64 }\nimpl Res { pub fn drop(own self) -> void }\npub fn mk() -> Res\npub fn scratch<T: NonView>(n: i64) -> i64\n```\n",
      );
      writeFileSync(
        join(libDir, "pkg.jn"),
        `module lib\nimport std.io\nimpl Res {\n  pub fn drop(own self) -> void { io.println("x") }\n}\npub fn mk() -> Res { return Res { fd: 1 } }\npub fn scratch<T: NonView>(n: i64) -> i64 {\n  val v: Vec<T> = Vec.new()\n  return n\n}\n`,
      );
      const jniPath = join(dir, "case.jni");
      const jnPath = join(dir, "case.jn");
      writeFileSync(jniPath, caseJni);
      writeFileSync(jnPath, caseJn);
      return { jn: shortCodesOf(jnPath), jni: shortCodesOf(jniPath) };
    } finally {
      resetCompilerState();
      rmSync(dir, { recursive: true, force: true });
    }
  };

  const genericDropJn = `module case\nimport lib.{Res, scratch}\npub fn pred(x: i64) -> bool {\n  val r: i64 = scratch<Res>(x)\n  return r >= 0\n}\n`;
  const genericPlainJn = `module case\nimport lib.{scratch}\npub fn pred(x: i64) -> bool {\n  val r: i64 = scratch<i64>(x)\n  return r >= 0\n}\n`;
  const hookOnlyJn = `module case\nimport lib.{Res, mk}\npub fn pred(x: i64) -> bool {\n  val r: Res = mk()\n  return x >= 0\n}\n`;

  // 1) jenny_decl trait 默认体（H01 / H02 / H06）
  const h01Io = runCase("h01-io", defaultBodyJni, genericDropJn, '["IO"]');
  assert.deepEqual(h01Io.jn, ["E0801"], "H01 [IO] case.jn 必报 E0801");
  assert.deepEqual(h01Io.jni, ["E0801"], "H01 [IO] case.jni 必报 E0801");
  const h01Empty = runCase("h01-empty", defaultBodyJni, genericDropJn, "[]");
  assert.deepEqual(h01Empty.jn, ["E0204", "E0801"], "H01 [] case.jn 必报 E0204+E0801");
  assert.deepEqual(h01Empty.jni, ["E0204", "E0801"], "H01 [] case.jni 必报 E0204+E0801");

  const h02Io = runCase("h02-io", defaultBodyJni, genericPlainJn, '["IO"]');
  assert.deepEqual(h02Io.jn, [], "H02 [IO] case.jn 不应误报");
  assert.deepEqual(h02Io.jni, [], "H02 [IO] case.jni 不应误报");
  const h02Empty = runCase("h02-empty", defaultBodyJni, genericPlainJn, "[]");
  assert.deepEqual(h02Empty.jn, [], "H02 [] case.jn 不应误报");
  assert.deepEqual(h02Empty.jni, [], "H02 [] case.jni 不应误报");

  const h06Io = runCase("h06-io", defaultBodyJni, hookOnlyJn, '["IO"]');
  assert.deepEqual(h06Io.jn, ["E0801"], "H06/D499 [IO] case.jn 必报 E0801");
  assert.deepEqual(h06Io.jni, ["E0801"], "H06/D499 [IO] case.jni 必报 E0801");
  const h06Empty = runCase("h06-empty", defaultBodyJni, hookOnlyJn, "[]");
  assert.deepEqual(h06Empty.jn, ["E0204", "E0801"], "H06/D499 [] case.jn 必报 E0204+E0801");
  assert.deepEqual(h06Empty.jni, ["E0204", "E0801"], "H06/D499 [] case.jni 必报 E0204+E0801");

  // 2) jenny_test 测试块（H10 / H11 / H12）
  const h10Io = runCase("h10-io", testBlockJni, genericDropJn, '["IO"]');
  assert.deepEqual(h10Io.jn, ["E0801"], "H10 [IO] case.jn 必报 E0801");
  assert.deepEqual(h10Io.jni, ["E0801"], "H10 [IO] case.jni 必报 E0801");
  const h10Empty = runCase("h10-empty", testBlockJni, genericDropJn, "[]");
  assert.deepEqual(h10Empty.jn, ["E0204", "E0801"], "H10 [] case.jn 必报 E0204+E0801");
  assert.deepEqual(h10Empty.jni, ["E0204", "E0801"], "H10 [] case.jni 必报 E0204+E0801");

  const h11Io = runCase("h11-io", testBlockJni, genericPlainJn, '["IO"]');
  assert.deepEqual(h11Io.jn, [], "H11 [IO] case.jn 不应误报");
  assert.deepEqual(h11Io.jni, [], "H11 [IO] case.jni 不应误报");
  const h11Empty = runCase("h11-empty", testBlockJni, genericPlainJn, "[]");
  assert.deepEqual(h11Empty.jn, [], "H11 [] case.jn 不应误报");
  assert.deepEqual(h11Empty.jni, [], "H11 [] case.jni 不应误报");

  const h12Io = runCase("h12-io", testBlockJni, hookOnlyJn, '["IO"]');
  assert.deepEqual(h12Io.jn, ["E0801"], "H12/D499 [IO] case.jn 必报 E0801");
  assert.deepEqual(h12Io.jni, ["E0801"], "H12/D499 [IO] case.jni 必报 E0801");
  const h12Empty = runCase("h12-empty", testBlockJni, hookOnlyJn, "[]");
  assert.deepEqual(h12Empty.jn, ["E0204", "E0801"], "H12/D499 [] case.jn 必报 E0204+E0801");
  assert.deepEqual(h12Empty.jni, ["E0204", "E0801"], "H12/D499 [] case.jni 必报 E0204+E0801");
});
