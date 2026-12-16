// ============================================================================
// gc_policy_tests —— S2.4-2 CLI 覆盖、无清单单文件、入口无关性与截断保护锁定测试
//
// 规范依据：next/03 §13.1～§13.3；surface/02 §4.3 第 4 条；P-04 §4.1 / 附录 C。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkFile, checkFiles, toFileSpan, type FrontendResult } from "../../src/check_file.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { coreOf } from "../../src/core/lower.ts";
import { resolveModule } from "../../src/resolve/resolver.ts";
import { checkDeclRulesWithIndex } from "../../src/verify/decl_check.ts";
import { checkGcStrongCycles } from "../../src/verify/gc/index.ts";
import { runJennyInProcess } from "../cli_inproc.ts";

const COMPILER_DIR = join(dirname(fileURLToPath(import.meta.url)), "../..");

function runCli(args: readonly string[]): { readonly status: number; readonly stdout: string; readonly stderr: string } {
  return runJennyInProcess(args, { cwd: COMPILER_DIR });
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
fn ok() -> i64 { return 1 }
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
      join(dir, "core_types.jni"),
      "```jenny_decl\nmodule app.core_types\npub struct A { pub b: gc? B = null }\npub struct B { pub a: gc? A = null }\n```\n",
      "utf8",
    );
    writeFileSync(
      join(dir, "core_types.jn"),
      `module app.core_types
`,
      "utf8",
    );
    const entry1 = join(dir, "entry1.jn");
    const entry2 = join(dir, "entry2.jn");
    writeFileSync(entry1, `module app.entry1\nimport app.core_types.{A}\nfn f(x: gc A) -> void { }\n`, "utf8");
    writeFileSync(entry2, `module app.entry2\nimport app.core_types.{B}\nfn g(y: gc B) -> void { }\n`, "utf8");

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

/** 从 FrontendResult[] 抽取指定诊断码的全部文件级坐标 `resolve(file):startLine:startCol` */
function collectFileSpans(results: readonly FrontendResult[], code: string): string[] {
  const out: string[] = [];
  for (const r of results) {
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) {
        if (d.code !== code) continue;
        const sp = toFileSpan(d.span, seg.segment);
        out.push(`${resolve(sp.file)}:${sp.startLine}:${sp.startCol}`);
      }
    }
    for (const p of r.paired) {
      if (p.diag.code !== code) continue;
      const sp = p.diag.span;
      out.push(`${resolve(sp.file)}:${sp.startLine}:${sp.startCol}`);
    }
  }
  return out;
}

test("GC-P8 配对 .jni/.jn 跨界强环 W0308 四种入口精确落点与联合去重（F1 回归锁）", () => {
  withTempDir((dir) => {
    const libDir = join(dir, "lib");
    mkdirSync(libDir, { recursive: true });
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\n\n[dependencies]\nlib = { path = "lib" }\n`,
      "utf8",
    );
    writeFileSync(
      join(dir, "case.jn"),
      `module app\nimport lib\nfn run() -> i64 { return lib.touch() }\n`,
      "utf8",
    );
    writeFileSync(join(libDir, "Tapestry.toml"), `[package]\nname = "lib"\n`, "utf8");
    const modJni = join(libDir, "mod.jni");
    const modJn = join(libDir, "mod.jn");
    writeFileSync(
      modJni,
      "```jenny_decl\nmodule lib\npub struct Boxed { pub back: gc? Node = null }\npub struct Node { pub owned: handle(own)? Boxed = null }\npub fn touch() -> i64\n```\n",
      "utf8",
    );
    writeFileSync(
      modJn,
      "module lib\npub fn touch() -> i64 { return 1 }\n",
      "utf8",
    );

    const W0308 = "W0308_GC_POTENTIAL_STRONG_CYCLE";
    const want = [`${resolve(modJni)}:3:20`];
    assert.deepEqual(collectFileSpans([checkFile(join(dir, "case.jn"), false)], W0308), want, "根包入口");
    assert.deepEqual(collectFileSpans([checkFile(modJn, false)], W0308), want, ".jn 入口");
    assert.deepEqual(collectFileSpans([checkFile(modJni, false)], W0308), want, ".jni 入口");
    assert.deepEqual(collectFileSpans(checkFiles([modJn, modJni], false), W0308), want, "联合入口去重");

    // 真实 CLI 入口（--ai-json）校验渲染与去重一致
    const cliBoth = runCli(["check", modJn, modJni, "--ai-json"]);
    assert.equal(cliBoth.status, 0, cliBoth.stderr);
    const parsed = JSON.parse(cliBoth.stdout);
    assert.equal(parsed.warningCount, 1, cliBoth.stdout);
    const allSpans = [
      ...parsed.files.flatMap((f: { segments: { diagnostics: { code: string; span: { file: string; startLine: number; startCol: number } }[] }[]; pairedDiagnostics: { code: string; span: { file: string; startLine: number; startCol: number } }[] }) => [
        ...f.segments.flatMap((s) => s.diagnostics),
        ...f.pairedDiagnostics,
      ]),
    ].filter((d: { code: string }) => d.code === W0308);
    assert.equal(allSpans.length, 1);
    assert.equal(resolve(allSpans[0].span.file), resolve(modJni));
    assert.equal(allSpans[0].span.startLine, 3);
    assert.equal(allSpans[0].span.startCol, 20);
  });
});

test("GC-P9 配对 .jni/.jn forbid E0520 三种入口精确落点与联合去重（F1 回归锁）", () => {
  withTempDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "app"\n\n[build]\ngc_policy = "forbid"\n`,
      "utf8",
    );
    const mJni = join(dir, "m.jni");
    const mJn = join(dir, "m.jn");
    writeFileSync(
      mJni,
      "```jenny_decl\nmodule m\npub struct S { pub x: i64 }\npub fn g(s: gc S) -> i64\n```\n",
      "utf8",
    );
    writeFileSync(
      mJn,
      "// comment line 1\nmodule m\n// struct S defined in m.jni\npub fn g(s: gc S) -> i64 { return s.x }\n",
      "utf8",
    );

    const E0520 = "E0520_GC_FORBIDDEN_BY_POLICY";
    const wantJn = [`${resolve(mJn)}:4:13`, `${resolve(mJni)}:4:13`];
    const wantJni = [`${resolve(mJni)}:4:13`, `${resolve(mJn)}:4:13`];
    // 台账 D324：.jni 入口同步检查配对 .jn，双侧入口落点集合对称（各自入口段在前、配对侧在后）
    assert.deepEqual(collectFileSpans([checkFile(mJn, false)], E0520), wantJn, ".jn 入口");
    assert.deepEqual(collectFileSpans([checkFile(mJni, false)], E0520), wantJni, ".jni 入口");
    assert.deepEqual(collectFileSpans(checkFiles([mJn, mJni], false), E0520), wantJn, "联合入口去重");

    const cliJn = runCli(["check", mJn]);
    assert.equal(cliJn.status, 1);
    assert.ok(cliJn.stdout.includes(`${mJn}:4:13`) || cliJn.stderr.includes(`${mJn}:4:13`), cliJn.stdout + cliJn.stderr);
    assert.ok(cliJn.stdout.includes(`${mJni}:4:13`) || cliJn.stderr.includes(`${mJni}:4:13`), cliJn.stdout + cliJn.stderr);
  });
});

test("GC-P10 多蓝图段 .jni（第 2 段 lineOffset > 2）从 .jn / .jni / 联合入口坐标精确不串段", () => {
  withTempDir((dir) => {
    writeFileSync(
      join(dir, "Tapestry.toml"),
      `[package]\nname = "multi"\n\n[build]\ngc_policy = "forbid"\n`,
      "utf8",
    );
    const pJni = join(dir, "p.jni");
    const pJn = join(dir, "p.jn");
    // 第 1 段 lineOffset = 2（行 2..3），第 2 段 lineOffset = 9（行 9 放 pub fn h(s: gc S) -> i64）
    writeFileSync(
      pJni,
      [
        "```jenny_decl",
        "module p",
        "pub struct S { pub x: i64 }",
        "```",
        "",
        "中间说明文字 1",
        "中间说明文字 2",
        "```jenny_decl",
        "pub fn h(s: gc S) -> i64",
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      pJn,
      [
        "module p",
        "// struct S defined in p.jni",
        "pub fn h(s: gc S) -> i64 { return s.x }",
        "",
      ].join("\n"),
      "utf8",
    );

    const E0520 = "E0520_GC_FORBIDDEN_BY_POLICY";
    const wantJn = [`${resolve(pJn)}:3:13`, `${resolve(pJni)}:9:13`];
    const wantJni = [`${resolve(pJni)}:9:13`, `${resolve(pJn)}:3:13`];
    // 台账 D324：.jni 入口同步检查配对 .jn，双侧入口落点集合对称（各自入口段在前、配对侧在后）
    assert.deepEqual(collectFileSpans([checkFile(pJn, false)], E0520), wantJn, "多蓝图段 .jn 入口");
    assert.deepEqual(collectFileSpans([checkFile(pJni, false)], E0520), wantJni, "多蓝图段 .jni 入口");
    assert.deepEqual(collectFileSpans(checkFiles([pJn, pJni], false), E0520), wantJn, "多蓝图段联合入口");
  });
});

test("GC-P11 配对 .jni 桩排在 .jn 实现体之前时，post_inst 与 gc_cycle_graph 均优先取有体实现实体（撤回变异 #2 锚点）", () => {
  const parseCore = (src: string, file: string) => {
    const lx = lex(src, file);
    assert.equal(lx.diagnostics.length, 0, `${file} 词法错误`);
    const pr = parseTokens(lx.tokens, file);
    assert.equal(pr.diagnostics.length, 0, `${file} 解析错误`);
    return coreOf(pr.file);
  };
  // 1) post_inst：caller 位于 test.jn，blueprints 顺序为 [w.jni（无体桩在前）, w.jn（实现体在后）]，调用 W.mk(h) 须检出 E0305
  {
    const bp = parseCore(`
module p
pub struct S { pub id: i64 }
pub struct W { pub v: i64 }
impl W {
  pub fn mk<T>(x: T) -> i64
}
`, "w.jni");
    const im = parseCore(`
module p
impl W {
  pub fn mk<T>(x: T) -> i64 {
    val y: T? = null
    return 0
  }
}
`, "w.jn");
    const caller = parseCore(`
module p
pub fn bad(h: handle S) -> i64 { return W.mk(h) }
`, "w_test.jn");
    const res = resolveModule(caller, [bp, im], [], undefined);
    const decl = checkDeclRulesWithIndex(caller, [bp, im], null, res.diagnostics, res.declRefs);
    assert.ok(
      decl.diagnostics.some((d) => d.code === "E0305_NESTED_REF_CTOR_IN_INSTANTIATION"),
      `配对 .jni 在 .jn 之前时 post_inst 须检出 E0305，实得：[${decl.diagnostics.map((d) => d.code).join(", ")}]`,
    );
  }
  // 2) gc_cycle_graph：caller 位于 test.jn，blueprints 顺序为 [g.jni（无体桩在前）, g.jn（实现体在后）]；
  // Node<T> 为泛型自环结构体，仅在 Maker.build<T>() 的 .jn 函数体内实例化 Node<T>，穿透函数体须检出 W0308
  {
    const bp = parseCore(`
module p
pub struct Node<T: Boxable> { pub next: gc? Node<T> }
pub struct Maker { pub tag: i64 }
impl Maker {
  pub fn build<T: Boxable>() -> i64
}
`, "g.jni");
    const im = parseCore(`
module p
impl Maker {
  pub fn build<T: Boxable>() -> i64 {
    val p: gc? Node<T> = null
    return 0
  }
}
`, "g.jn");
    const caller = parseCore(`
module p
pub fn trigger() -> i64 { return Maker.build<i64>() }
`, "g_test.jn");
    const res = resolveModule(caller, [bp, im], [], undefined);
    const decl = checkDeclRulesWithIndex(caller, [bp, im], null, res.diagnostics, res.declRefs);
    assert.equal(decl.diagnostics.length, 0, `g_test 应零错误，实得：[${decl.diagnostics.map((d) => d.code).join(", ")}]`);
    const gcRes = checkGcStrongCycles({
      core: caller,
      coreBps: [bp, im],
      pkg: null,
      declIdx: decl.idx,
      nameFiles: [caller, bp, im],
      policy: {
        effectivePolicy: "rc_only",
        warnGcSelfCycles: true,
      },
    });
    assert.ok(
      gcRes.diagnostics.some((d) => d.code === "W0308_GC_POTENTIAL_STRONG_CYCLE"),
      `配对 .jni 在 .jn 之前时 gc_cycle_graph 须穿透 Maker.build 函数体检出 W0308，实得：[${gcRes.diagnostics.map((d) => d.code).join(", ")}]`,
    );
  }
});

test("GC-P 真实子进程冒烟：node src/jenny.ts check --gc-policy=forbid 端到端拒绝 gc 构造并返回 1", () => {
  withTempDir((dir) => {
    const f = join(dir, "smoke_gc.jn");
    writeFileSync(f, `struct N { next: gc? N = null }\npub fn ok() -> i64 { return 1 }\n`, "utf8");
    const r = spawnSync(process.execPath, ["src/jenny.ts", "check", "--gc-policy=forbid", f, "--ai-json"], {
      cwd: COMPILER_DIR,
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.ok((r.stdout ?? "").includes("E0520_GC_FORBIDDEN_BY_POLICY"), r.stdout);
  });
});
