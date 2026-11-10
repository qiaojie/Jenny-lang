// 类型身份按声明的白盒自检（S2.1b-4 D56 批 4，设计 §5.2、§3.1 第 5 条）：
//   - 效果推导：两个模块各有同名 struct、同名字段、字段类型不同，经字段调方法的效果按声明区分（此前四张表按裸名覆盖，漏掉 IO）；
//   - typeid：同一个声明的不同写法（`io.IoError`、`std.io.IoError`）得到同一个类型 id。
// 规范语料覆盖诊断码（E0345 矩阵）；这里只放语料断言不到的内部结果。

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coreOf } from "../../src/core/lower.ts";
import type { TypeName } from "../../src/core/ast.ts";
import { loadPackage } from "../../src/module/package.ts";
import { checkModuleReport } from "../../src/sema/check.ts";
import { canonicalTypeParts, evalTypeId } from "../../src/sema/type_id.ts";
import { parseSource } from "../../src/backend/js/run.ts";
import { inferEffects } from "../../src/verify/effect_inferencer.ts";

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
    const rep = inferEffects(loadPackage(entry));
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
