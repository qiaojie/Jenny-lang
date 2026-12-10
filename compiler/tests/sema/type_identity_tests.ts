// 类型身份按声明的白盒自检（S2.1b-4 D56 批 4，设计 §5.2、§3.1 第 5 条）：
//   - 效果推导：两个模块各有同名 struct、同名字段、字段类型不同，经字段调方法的效果按声明区分（此前四张表按裸名覆盖，漏掉 IO）；
//   - typeid：同一个声明的不同写法（`io.IoError`、`std.io.IoError`）得到同一个类型 id。
// 规范语料覆盖诊断码（E0345 矩阵）；这里只放语料断言不到的内部结果。

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coreOf } from "../../src/core/lower.ts";
import type { TypeName } from "../../src/core/ast.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import { canonicalTypeParts, evalTypeId } from "../../src/sema/type_id.ts";
import { parseSource } from "../../src/backend/js/run.ts";
import { inferEffects, NO_SIGMA } from "../../src/verify/effect_inferencer.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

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

function withTmpDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny-d56-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("D56 效果推导：同名 struct 的字段表按声明区分（经字段调方法的 IO 效果不丢）", () => {
  withTmpDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[modules]\na = { path = "a.jn", vis = "pkg" }\nb = { path = "b.jn", vis = "pkg" }\n`);
    // b 在 a 之后装载：此前 b.Holder 的字段表覆盖 a.Holder 的，`h.l` 被推成 Quiet，`go` 的 IO 效果丢了
    writeFileSync(join(dir, "a.jn"), `module app.a
import std.io
pub struct Logger { v: i64 }
impl Logger {
  pub fn go(self) -> i64 {
    io.println("x")
    return 1
  }
}
pub struct Holder { pub l: Logger }
`);
    writeFileSync(join(dir, "b.jn"), `module app.b
pub struct Quiet { v: i64 }
impl Quiet {
  pub fn go(self) -> i64 { return 1 }
}
pub struct Holder { pub l: Quiet }
`);
    const entry = join(dir, "case.jn");
    writeFileSync(entry, `module app
import app.a
import app.b
pub fn run(h: a.Holder) -> i64 { return h.l.go() }
pub fn run2(h: b.Holder) -> i64 { return h.l.go() }
`);
    const rep = inferEffects(loadPackage(entry), NO_SIGMA);
    const byName = new Map<string, Set<string>>();
    for (const [fn, set] of rep.sets) byName.set(fn.name, set);
    assert.deepEqual([...(byName.get("run") ?? [])], ["IO"]);
    assert.deepEqual([...(byName.get("run2") ?? [])], []);
  });
});

test("D56 typeid：io.IoError 与 std.io.IoError 是同一个类型 id；本地同名类型是另一个", () => {
  withTmpDir((dir) => {
    const entry = join(dir, "case.jn");
    const src = `import std.io
error IoError { BrokenPipe }
fn f(a: io.IoError, b: std.io.IoError, c: IoError) -> i64 { return 1 }
`;
    writeFileSync(entry, src);
    const pkg = loadPackage(entry);
    const parsed = parseSource(src, entry);
    const ast = parsed.inputs[0]!.ast;
    const rep = checkModuleReport(ast, [], "case", pkg);
    void rep;
    const fn = coreOf(ast).items.find((d) => d.kind === "FnDecl" && d.name === "f");
    assert.ok(fn !== undefined && fn.kind === "FnDecl");
    const tys = fn.params.map((p) => p.type as TypeName);
    const ctx = { structs: new Map(), enums: new Map(), errors: new Map() };
    const ids = tys.map((t) => evalTypeId(t, ctx).id);
    assert.equal(ids[0], ids[1], "io.IoError 与 std.io.IoError 应同 id");
    assert.notEqual(ids[0], ids[2], "本地 IoError 不是 std.io.IoError");
    assert.equal(canonicalTypeParts(tys[0]!, ctx).pkgModKey, canonicalTypeParts(tys[1]!, ctx).pkgModKey);
  });
});

/** 走 `jenny run` 的装载路径（可达的同包模块并进同一个 VM，不经检查器）；返回 JSON 结果 */
function jennyRun(file: string, args: string[]): { unsupported: string[]; outcomes: { name: string; kind: string; detail: string }[] } {
  const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const r = runJennyInProcess(["run", file, ...args, "--json"], { cwd: compilerDir });
  return JSON.parse(r.stdout) as { unsupported: string[]; outcomes: { name: string; kind: string; detail: string }[] };
}

test("D56 运行期（多模块）：同包两个模块各有同名 struct、同名函数，经 jenny run 装进同一个 VM 不混", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_multimod");
  // main 里的 assert 断言 a.Msg 与 b.Msg 各自的字段值（7 与 40+1）；此前后一个模块的 Msg 覆盖前一个，a.mk() 报“缺字段 w”
  const r = jennyRun(join(dir, "case.jn"), ["--fn", "main"]);
  assert.deepEqual(r.unsupported, []);
  assert.deepEqual(r.outcomes.map((o) => o.kind), ["pass"]);
});

test("D56 驱动（多模块）：按 D449 口径 jenny run --all 仅驱动入口模块函数；a.jn 与 b.jn 各自独立 --all 均驱动同名 mk、get 并通过", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_multimod");
  const r = jennyRun(join(dir, "case.jn"), ["--all"]);
  assert.deepEqual(r.unsupported, []);
  assert.deepEqual(r.outcomes.map((o) => o.name).sort(), ["main"]);
  assert.ok(r.outcomes.every((o) => o.kind === "pass"), JSON.stringify(r.outcomes));
  for (const modFile of ["a.jn", "b.jn"]) {
    const rm = jennyRun(join(dir, modFile), ["--all"]);
    assert.deepEqual(rm.unsupported, []);
    assert.deepEqual(rm.outcomes.map((o) => o.name).sort(), ["get", "mk"]);
    assert.ok(rm.outcomes.every((o) => o.kind === "pass"), `${modFile}: ${JSON.stringify(rm.outcomes)}`);
  }
});

test("D56 运行期（单模块）：蓝图断言 `=> err(Msg)` 比较运行期错误类型标签，本地类型的标签不变", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_err_label");
  const r = jennyRun(join(dir, "case.jn"), []);
  assert.deepEqual(r.unsupported, []);
  assert.equal(r.outcomes.length, 1);
  assert.equal(r.outcomes[0]!.kind, "pass");
});

test("D56 运行期（多模块）：同名泛型类型各带重叠的特化 impl（W<i64>、W<bool>），gen 的 implInfoOf 按声明键区分（S2.1b-5 第 1 步，M-C）", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_spec_impl");
  // a.W 与 b.W 各有 impl W<i64>、impl W<bool>、impl<T> W<T>，k() 的返回值按模块和特化不同（1/2、11/12）；
  // implInfoOf 丢掉 declKey/declSegs 时，两个模块的 W 在 gen 里同名，检查器注解的 implId 与 gen 算的对不上，运行期报“未定义的方法 rec.k”
  const r = jennyRun(join(dir, "case.jn"), ["--fn", "main"]);
  assert.deepEqual(r.unsupported, []);
  assert.deepEqual(r.outcomes.map((o) => o.kind), ["pass"], JSON.stringify(r.outcomes));
});

test("D56 检查器（多模块）：上一条的同一单元检查器零诊断（先绑定再传实参；`ua(a.mi(1))` 的误拒是台账 D67，不在此处）", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_spec_impl");
  const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const r = runJennyInProcess(["check", join(dir, "case.jn")], { cwd: compilerDir });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /零诊断通过/);
});

test("D66 运行（依赖包）：jenny run 装载依赖包模块，模块限定的关联函数 `a.Box.make(3)`、变体构造 `a.Sh.Circle(4)` 可生成并跑出正确的值（按 D449 口径 --all 仅枚举入口函数）", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d66_dep_assoc");
  // 三个函数都用 assert 比较返回值：103 = 3 + 100（make 的实现）、12 = 4 * 3（area 的实现），跑通即值对
  const r = jennyRun(join(dir, "case.jn"), ["--all"]);
  assert.deepEqual(r.unsupported, []);
  assert.deepEqual(r.outcomes.map((o) => o.name).sort(), ["dep_assoc", "dep_fn", "dep_variant"]);
  assert.ok(r.outcomes.every((o) => o.kind === "pass"), JSON.stringify(r.outcomes));
});

test("D66 运行（同包模块）：同包模块限定的关联函数 `a.Box.make(3)` 可生成并跑出正确的值", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d66_pkg_assoc");
  const r = jennyRun(join(dir, "case.jn"), ["--all"]);
  assert.deepEqual(r.unsupported, []);
  assert.deepEqual(r.outcomes.map((o) => `${o.name}:${o.kind}`), ["pkg_assoc:pass"]);
});

test("D65 检查器：蓝图测试围栏的单行断言定型，`check` 对 .jni 零诊断；断言的期望值按左侧类型检查（`add(1, 2) => true` 报 E0345）", () => {
  const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const ok = runJennyInProcess(["check", join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d56_err_label", "case.jni")], { cwd: compilerDir });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /零诊断通过/);
  withTmpDir((dir) => {
    const f = join(dir, "va.jni");
    writeFileSync(f, "```jenny_decl\nmodule va\n\npub fn add(a: i64, b: i64) -> i64\n```\n\n```jenny_test\nadd(1, 2) => 3\nadd(1, 2) => true\n```\n");
    const bad = runJennyInProcess(["check", f], { cwd: compilerDir });
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout + bad.stderr, /E0345/);
    assert.equal(((bad.stdout + bad.stderr).match(/\[E0\d+_/g) ?? []).length, 1);
  });
});

test("T4-M4 配对文件门禁：被检 .jn 的配对 .jni 用了 shared 别名、反过来被检 .jni 的配对 .jn 用了 shared / Channel，两个方向都报 E0109；配对文件干净时零诊断（2026-11-12 S2.2-1：handle 放开；2026-11-28 S2.4-1：gc 放开，门禁用例改用仍 deferred 的 shared）", () => {
  const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const run = (f: string): { status: number | null; out: string } => {
    const r = runJennyInProcess(["check", f], { cwd: compilerDir });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const e109 = (s: string): number => (s.match(/\[E0109_/g) ?? []).length;
  withTmpDir((dir) => {
    // 方向一：.jni 里有门禁特性，检查 .jn
    writeFileSync(join(dir, "q.jni"), "```jenny_decl\nmodule q\n\npub struct S { x: i64 }\npub type HS = shared S\npub fn f(h: HS?) -> i64\n```\n");
    writeFileSync(join(dir, "q.jn"), "module q\npub fn f(h: HS?) -> i64 { return 0 }\n");
    const a = run(join(dir, "q.jn"));
    assert.equal(a.status, 1, a.out);
    assert.equal(e109(a.out), 1, a.out); // 报在 .jni 的类型位置，.jn 自己没有门禁特性
    // 方向二：.jn 里有门禁特性（产生式 shared 与延迟域属主名 Channel；S2.2-1 起 handle 放开，S2.4-1 起 gc 放开，改用 shared），检查 .jni
    writeFileSync(join(dir, "p.jni"), "```jenny_decl\nmodule p\n\npub fn f(n: i64) -> i64\npub fn g(n: i64) -> i64\n```\n");
    writeFileSync(join(dir, "p.jn"), "module p\npub fn f(n: i64) -> i64 {\n  val c: Channel<i64> = null\n  return n\n}\npub fn g(n: i64) -> i64 {\n  val h: shared i64 = null\n  return n\n}\n");
    const b = run(join(dir, "p.jni"));
    assert.equal(b.status, 1, b.out);
    assert.equal(e109(b.out), 2, b.out);
    // 对照：配对文件干净，两个方向都零诊断
    writeFileSync(join(dir, "c.jni"), "```jenny_decl\nmodule c\n\npub struct S { x: i64 }\npub type HS = S\npub fn f(h: HS?) -> i64\n```\n");
    writeFileSync(join(dir, "c.jn"), "module c\npub fn f(h: HS?) -> i64 { return 0 }\n");
    assert.equal(run(join(dir, "c.jn")).status, 0);
    assert.equal(run(join(dir, "c.jni")).status, 0);
  });
});

test("P-20 typeid：主柄 handle(own) S 与弱柄 handle S 是两个类型（无隐式退化），身份键不同", () => {
  const src = "struct S { x: i64 }\nfn f(a: handle(own) S, b: handle S, c: handle(own) S) -> i64 { return 1 }\n";
  const parsed = parseSource(src, "p20.jn");
  const ast = parsed.inputs[0]!.ast;
  const fn = coreOf(ast).items.find((d) => d.kind === "FnDecl" && d.name === "f");
  assert.ok(fn !== undefined && fn.kind === "FnDecl");
  const tys = fn.params.map((p) => p.type as TypeName);
  const ctx = { structs: new Map(), enums: new Map(), errors: new Map() };
  const keys = tys.map((t) => canonicalTypeParts(t, ctx).canonicalKey);
  assert.notEqual(keys[0], keys[1], `主柄与弱柄身份键不应相同：${keys[0]} / ${keys[1]}`);
  assert.equal(keys[0], keys[2], "同为 handle(own) S 的两处写法身份键相同");
  assert.ok(keys[0]!.startsWith("handle_own<") && keys[1]!.startsWith("handle<"), `${keys[0]} / ${keys[1]}`);
});

test("D96 依赖包：依赖模块里 `T ! E` 上的 `?.f` / `?.m()` / 链各自去糖，主模块调用并断言出错路径与正常路径；主模块对依赖里 `T ! E` 值的 `?.` 链也成立；`check` 与 `run` 都过", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "d96_dep_optchain");
  const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const c = spawnSync(process.execPath, ["src/jenny.ts", "check", join(dir, "case.jn")], { cwd: compilerDir, encoding: "utf8" });
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.match(c.stdout, /零诊断通过/);
  const r = jennyRun(join(dir, "case.jn"), ["--all"]);
  assert.deepEqual(r.unsupported, []);
  const names = r.outcomes.map((o) => o.name).sort();
  for (const n of ["dep_fld", "dep_call", "dep_chain", "dep_here"]) assert.ok(names.includes(n), `${n} 未被驱动：${names.join(",")}`);
  assert.ok(r.outcomes.every((o) => o.kind === "pass"), JSON.stringify(r.outcomes));
});
