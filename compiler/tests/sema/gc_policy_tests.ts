// ============================================================================
// gc_policy_tests —— S2.4-2 CLI 覆盖、无清单单文件、入口无关性与截断保护锁定测试
//
// 规范依据：next/03 §13.1～§13.3；surface/02 §4.3 第 4 条；P-04 §4.1 / 附录 C。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { coreOf } from "../../src/core/lower.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { checkDeclRulesWithIndex } from "../../src/verify/decl_check.ts";
import { checkGcStrongCycles } from "../../src/verify/gc/index.ts";

const COMPILER_DIR = join(dirname(fileURLToPath(import.meta.url)), "../..");

function runCli(args: readonly string[]): { readonly status: number; readonly stdout: string; readonly stderr: string } {
  const r = spawnSync(process.execPath, ["src/jenny.ts", ...args], {
    cwd: COMPILER_DIR,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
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

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "jenny_gc_policy_test_"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("GC-P1 无清单单文件 CLI --gc-policy=forbid 与 --gc-policy rc_only（空格形式不误作文件名）", () => {
  withTempDir((dir) => {
    const f = join(dir, "single.jn");
    writeFileSync(
      f,
      `struct DomNode {
  parent: gc(weak) DomNode,
  children: Vec<gc DomNode>,
}
pub fn ok() -> i64 { return 1 }
`,
      "utf8",
    );
    // 默认 cyclic：同构自递归零警告
    const def = runCli(["check", f, "--ai-json"]);
    assert.equal(def.status, 0);
    assert.equal(JSON.parse(def.stdout).diagnosticCount, 0);

    // --gc-policy=forbid 覆盖无清单单文件：报 E0520，退出码 1
    const fb = runCli(["check", "--gc-policy=forbid", f, "--ai-json"]);
    assert.equal(fb.status, 1);
    assert.ok(fb.stdout.includes("E0520_GC_FORBIDDEN_BY_POLICY"), fb.stdout);

    // 空格形式 `--gc-policy rc_only`：rc_only 不得被误判为文件名，且触发级别 2 W0308
    const rc = runCli(["check", "--gc-policy", "rc_only", f, "--ai-json"]);
    assert.equal(rc.status, 0, rc.stderr);
    const rcJson = JSON.parse(rc.stdout);
    assert.equal(rcJson.warningCount, 1);
    assert.ok(rc.stdout.includes("W0308_GC_POTENTIAL_STRONG_CYCLE"), rc.stdout);
    assert.ok(!rc.stderr.includes("ENOENT"), rc.stderr);

    // 叠加 --allow-gc-self-cycles：静默级别 2 同构自递归
    const silent = runCli(["check", "--gc-policy", "rc_only", "--allow-gc-self-cycles", f, "--ai-json"]);
    assert.equal(silent.status, 0, silent.stderr);
    assert.equal(JSON.parse(silent.stdout).diagnosticCount, 0);
  });
});

test("GC-P2 CLI --gc-policy 覆盖根包 Tapestry.toml [build].gc_policy", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[build]\ngc_policy = "forbid"\n`, "utf8");
    const f = join(dir, "app.jn");
    writeFileSync(
      f,
      `module app
struct Node { next: gc? Node = null }
pub fn ok() -> i64 { return 1 }
`,
      "utf8",
    );
    // 不传 CLI：根包 forbid 生效报 E0520
    const r0 = runCli(["check", f, "--ai-json"]);
    assert.equal(r0.status, 1);
    assert.ok(r0.stdout.includes("E0520_GC_FORBIDDEN_BY_POLICY"));

    // CLI 覆盖为 cyclic：不再报 E0520 也不报 W0308
    const r1 = runCli(["check", "--gc-policy=cyclic", f, "--ai-json"]);
    assert.equal(r1.status, 0, r1.stderr + r1.stdout);
    assert.equal(JSON.parse(r1.stdout).diagnosticCount, 0);

    // CLI 覆盖为 rc_only：不报 E0520，报级别 2 W0308
    const r2 = runCli(["check", "--gc-policy=rc_only", f, "--ai-json"]);
    assert.equal(r2.status, 0, r2.stderr + r2.stdout);
    assert.ok(r2.stdout.includes("W0308_GC_POTENTIAL_STRONG_CYCLE"));
  });
});

test("GC-P3 CLI 非法或缺失 --gc-policy 取值在 check / parse / run 均非零退出并打印用法", () => {
  withTempDir((dir) => {
    const f = join(dir, "ok.jn");
    writeFileSync(f, `pub fn ok() -> i64 { return 1 }\n`, "utf8");
    const badInvocations: string[][] = [
      ["check", "--gc-policy=tracing", f],
      ["check", "--gc-policy=acyclic", f],
      ["check", "--gc-policy=", f],
      ["check", "--gc-policy", f, "--gc-policy"],
      ["check", "--gc-policy", "--ai-json", f],
      ["parse", "--gc-policy=invalid", f],
      ["run", "--gc-policy=tracing", f],
      ["run", "--gc-policy", "--json", f],
    ];
    for (const args of badInvocations) {
      const r = runCli(args);
      assert.equal(r.status, 1, `期望退出码 1：${args.join(" ")}`);
      assert.ok(r.stderr.includes("参数错误") && r.stderr.includes("用法："), `缺少错误与用法提示：${r.stderr}`);
    }
  });
});

test("GC-P4 jenny run 透传 --gc-policy 到前置 check（forbid 拒绝执行；空格形式 rc_only 正常驱动）", () => {
  withTempDir((dir) => {
    const fGc = join(dir, "has_gc.jn");
    writeFileSync(fGc, `struct S { x: i64 }\npub fn ok(g: gc S) -> i64 { return g.x }\n`, "utf8");
    const rForbid = runCli(["run", "--gc-policy=forbid", "--fn", "ok", fGc, "--json"]);
    assert.equal(rForbid.status, 1);
    const jForbid = JSON.parse(rForbid.stdout);
    assert.equal(jForbid.check, "failed");
    assert.ok((jForbid.checkCodes as string[]).includes("E0520_GC_FORBIDDEN_BY_POLICY"));

    const fPure = join(dir, "pure.jn");
    writeFileSync(fPure, `pub fn ok() -> i64 { return 42 }\n`, "utf8");
    const rSpace = runCli(["run", "--gc-policy", "rc_only", "--fn", "ok", fPure, "--json"]);
    assert.equal(rSpace.status, 0, rSpace.stderr + rSpace.stdout);
    const jSpace = JSON.parse(rSpace.stdout);
    assert.equal(jSpace.check, "passed");
    assert.equal(jSpace.outcomes[0]?.kind, "pass");
  });
});

test("GC-P5 P-04 §4.1 #10 锁定：StructDecl 标 @safe 维持 E0112，裸写 gc.debug_check_cycles() 维持 E0347", () => {
  withTempDir((dir) => {
    const f1 = join(dir, "safe_struct.jn");
    writeFileSync(f1, `@safe("no")\npub struct S { pub x: i64 }\n`, "utf8");
    const r1 = runCli(["check", "--gc-policy=rc_only", f1, "--ai-json"]);
    assert.equal(r1.status, 1);
    assert.ok(r1.stdout.includes("E0112_UNKNOWN_ATTRIBUTE"), r1.stdout);

    const f2 = join(dir, "debug_call.jn");
    writeFileSync(f2, `pub fn f() -> void { gc.debug_check_cycles() }\n`, "utf8");
    const r2 = runCli(["check", "--gc-policy=rc_only", f2, "--ai-json"]);
    assert.equal(r2.status, 1);
    assert.ok(r2.stdout.includes("E0347_UNDECLARED_NAME"), r2.stdout);
  });
});

test("GC-P6 W0308 落点与环链文案完全入口无关（多入口检查同一跨模块强环）", () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "app"\n\n[build]\ngc_policy = "rc_only"\n`, "utf8");
    writeFileSync(
      join(dir, "core_types.jn"),
      `module app.core_types
pub struct A { pub b: gc? B = null }
pub struct B { pub a: gc? A = null }
`,
      "utf8",
    );
    const entry1 = join(dir, "entry1.jn");
    const entry2 = join(dir, "entry2.jn");
    writeFileSync(entry1, `module app.entry1\nimport app.core_types.{A}\npub fn f(x: gc A) -> void { }\n`, "utf8");
    writeFileSync(entry2, `module app.entry2\nimport app.core_types.{B}\npub fn g(y: gc B) -> void { }\n`, "utf8");

    const r1 = runCli(["check", entry1, "--ai-json"]);
    const r2 = runCli(["check", entry2, "--ai-json"]);
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r2.status, 0, r2.stderr);
    const j1 = JSON.parse(r1.stdout);
    const j2 = JSON.parse(r2.stdout);
    const d1 = [...j1.segments.flatMap((s: { diagnostics: unknown[] }) => s.diagnostics), ...j1.pairedDiagnostics].filter(
      (d: { code: string }) => d.code === "W0308_GC_POTENTIAL_STRONG_CYCLE",
    );
    const d2 = [...j2.segments.flatMap((s: { diagnostics: unknown[] }) => s.diagnostics), ...j2.pairedDiagnostics].filter(
      (d: { code: string }) => d.code === "W0308_GC_POTENTIAL_STRONG_CYCLE",
    );
    assert.equal(d1.length, 1);
    assert.equal(d2.length, 1);
    assert.deepEqual(d1[0].span, d2[0].span);
    assert.equal(d1[0].message, d2[0].message);
  });
});

test("GC-P7 多态递归泛型类型有界截断（不死循环、truncated=true）", () => {
  const src = `
struct Inf<T: NonView> { next: gc? Inf<Vec<T>> = null }
fn mk() -> void {
  val x: gc Inf<i64> = new gc Inf<i64> { next: null }
}
`;
  const lx = lex(src, "poly_rec.jn");
  const pr = parseTokens(lx.tokens, "poly_rec.jn");
  assert.ok(pr.file !== null);
  const core = coreOf(pr.file);
  const res = resolveModule(core, []);
  const decl = checkDeclRulesWithIndex(core, [], null, res.diagnostics, res.declRefs);
  const gRes = checkGcStrongCycles({
    core,
    coreBps: [],
    pkg: null,
    declIdx: decl.idx,
    policy: { effectivePolicy: "rc_only", warnGcSelfCycles: true },
  });
  assert.equal(gRes.truncated, true, "多态递归应触及深度上限并标记 truncated=true");
});
