// ============================================================================
// spec_audit_tests —— S2.8-1 规范一致性审计工具自检（挂载于 tests/surface/run_tests.ts，E12）
//
// 通过真实子进程 `node tools/spec_audit.ts` 测试：
//   1. `expect=CODE[,CODE]`（短码 / 全名 / 多码 / 解析期码 E0112）与 `expect=-` 严格集合匹配清零 D3；
//   2. 缺码 / 多码 / 错码 / 全名不符 / `expect=-` 实际报码均必报 D3 且在零债模式下退出码为 1；
//   3. `skip=m6`：合法 M6 语法命中 E0109 清零 D3；含语法错报 D3；同步代码零 E0109 失败关闭报 D3；
//   4. 非法/重复/冲突围栏属性与未闭合围栏失败关闭报 D3；
//   5. `D5` 扩口正则（🔬 / 待拍板 / 待裁定 / 待 dry-run / 待用户裁定）；
//   6. `ZERO_DEBT_VOLUMES` 硬门禁：无参入口与 `--json` 入口在违例副本上均退出码 1（且 `--json` stdout 保持合法 JSON，stderr 摘要不以 `- ` 开头）；
//   7. 真实仓库无参 & `--json` 实跑退出码 0，且全部 17 份正式章（`R01`–`R17`）受控五维（D1/D2/D3/D3f/D5）全为 0 并全部在 `ZERO_DEBT_VOLUMES` 中。
// ============================================================================

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runSpecAudit } from "../../tools/spec_audit_lib.ts";
import { captureProcessIO } from "../cli_inproc.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(here, "..", "..");
const repoRoot = resolve(compilerDir, "..");
const specAuditScript = join(compilerDir, "tools", "spec_audit.ts");
const specAuditLibScript = join(compilerDir, "tools", "spec_audit_lib.ts");

interface CliOut {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runAuditSubprocess(args: readonly string[], scriptPath = specAuditScript, cwd = compilerDir): CliOut {
  const r = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
  });
  return {
    code: r.status ?? -1,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
  };
}

function runAudit(args: readonly string[], scriptPath = specAuditScript, cwd = compilerDir): CliOut {
  if (scriptPath !== specAuditScript || cwd !== compilerDir) {
    return runAuditSubprocess(args, scriptPath, cwd);
  }
  const { value, stdout, stderr } = captureProcessIO(() => runSpecAudit(args), { cwd });
  return { code: value, stdout, stderr };
}

interface Finding {
  readonly dim: string;
  readonly file: string;
  readonly line: number;
  readonly what: string;
  readonly text: string;
}

function runFixture(md: string, extraArgs: readonly string[] = []): { res: CliOut; findings: Finding[] } {
  const dir = mkdtempSync(join(tmpdir(), "jenny_spec_audit_fix_"));
  try {
    const file = join(dir, "fixture.md");
    writeFileSync(file, md, "utf8");
    const res = runAudit(["--check-file", file, "--zero-debt", "--json", ...extraArgs]);
    const findings = JSON.parse(res.stdout) as Finding[];
    return { res, findings };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function runSpecAuditTests(test: (name: string, fn: () => void) => void): void {
  test("spec_audit：expect= 短码 / 全名 / 多码 / expect=- / 解析期码 E0112 严格匹配清零 D3", () => {
    const md = [
      "# 夹具",
      "",
      "```jenny expect=E0322",
      "struct Node { x: i64 }",
      "fn bad() -> arena Node {",
      "  var a: BumpArena = BumpArena.new(64)",
      "  return new arena(a) Node { x: 1 }",
      "}",
      "```",
      "",
      "```jenny expect=E0322_ARENA_REF_OUTLIVES_DOMAIN",
      "struct Node { x: i64 }",
      "fn bad2() -> arena Node {",
      "  var a: BumpArena = BumpArena.new(64)",
      "  return new arena(a) Node { x: 1 }",
      "}",
      "```",
      "",
      "```jenny expect=E0322,E0347",
      "fn bad_multi() -> arena Missing {",
      "  var a: BumpArena = BumpArena.new(64)",
      "  return new arena(a) Missing { x: 1 }",
      "}",
      "```",
      "",
      "```jenny expect=E0112",
      "@safe",
      "fn bad_attr() -> void {}",
      "```",
      "",
      "```jenny expect=-",
      "fn clean_ok(n: isize) -> isize {",
      "  val s: []u8 = new stack [n]u8 { fill: 0 }",
      "  return s.len()",
      "}",
      "```",
      "",
    ].join("\n");
    const { res, findings } = runFixture(md);
    assert.equal(res.code, 0, `应退出 0，stderr=${res.stderr} findings=${JSON.stringify(findings)}`);
    assert.deepEqual(findings.filter((f) => f.dim === "D3" || f.dim === "D3f"), []);
  });

  test("spec_audit：expect= 缺码 / 多码 / 错码 / 全名不符 / expect=- 实际报码必报 D3 并退出 1", () => {
    // 缺码：期望 E0322，实际零诊断
    {
      const { res, findings } = runFixture("```jenny expect=E0322\nfn ok() -> i64 { return 1 }\n```\n");
      assert.equal(res.code, 1, "缺码应退出 1");
      const d3 = findings.filter((f) => f.dim === "D3");
      assert.equal(d3.length, 1);
      assert.match(d3[0]!.text, /E0322/);
      assert.ok(!res.stderr.split(/\r?\n/).some((l) => l.startsWith("- ")), "stderr 违例行不得以 '- ' 开头");
    }
    // 多码：期望 E0322，实际还报 E0347
    {
      const { res, findings } = runFixture(
        "```jenny expect=E0322\nfn bad() -> arena Missing {\n  var a: BumpArena = BumpArena.new(64)\n  return new arena(a) Missing { x: 1 }\n}\n```\n",
      );
      assert.equal(res.code, 1, "多码应退出 1");
      const d3 = findings.filter((f) => f.dim === "D3");
      assert.equal(d3.length, 1);
      assert.match(d3[0]!.text, /E0347/);
    }
    // 错码：期望 E0322，实际报 E0345
    {
      const { res, findings } = runFixture("```jenny expect=E0322\nfn bad() -> i64 { return true }\n```\n");
      assert.equal(res.code, 1, "错码应退出 1");
      const d3 = findings.filter((f) => f.dim === "D3");
      assert.equal(d3.length, 1);
      assert.match(d3[0]!.text, /E0345/);
    }
    // 全名不符
    {
      const { res, findings } = runFixture(
        "```jenny expect=E0322_WRONG_SUFFIX\nstruct N { x: i64 }\nfn bad() -> arena N {\n  var a: BumpArena = BumpArena.new(64)\n  return new arena(a) N { x: 1 }\n}\n```\n",
      );
      assert.equal(res.code, 1, "全名不符应退出 1");
      assert.equal(findings.filter((f) => f.dim === "D3").length, 1);
    }
    // expect=- 但实际有诊断
    {
      const { res, findings } = runFixture("```jenny expect=-\nfn bad() -> i64 { return true }\n```\n");
      assert.equal(res.code, 1, "expect=- 实际报码应退出 1");
      assert.equal(findings.filter((f) => f.dim === "D3").length, 1);
    }
    // 解析期非阻断码 E0112 块内夹带未预期 E0347：不得被 E0112 遮蔽
    {
      const { res, findings } = runFixture("```jenny expect=E0112\n@safe\nfn bad() -> Missing { return 1 }\n```\n");
      assert.equal(res.code, 1, "E0112 夹带意外 E0347 应退出 1");
      const d3 = findings.filter((f) => f.dim === "D3");
      assert.equal(d3.length, 1);
      assert.match(d3[0]!.text, /E0347/);
    }
  });

  test("spec_audit：skip=m6 合法 M6 语法过 E0109 清零；含语法错或无 E0109 同步代码均报 D3 退出 1", () => {
    // 合法 M6 async fn（命中 E0109）
    {
      const { res, findings } = runFixture("```jenny skip=m6\nasync fn f() -> i64 { return 1 }\n```\n");
      assert.equal(res.code, 0, `合法 skip=m6 应退出 0，stderr=${res.stderr} findings=${JSON.stringify(findings)}`);
      assert.deepEqual(findings.filter((f) => f.dim === "D3"), []);
    }
    // 含语法错的 M6
    {
      const { res, findings } = runFixture("```jenny skip=m6\nasync fn f( -> i64 { return 1 }\n```\n");
      assert.equal(res.code, 1, "skip=m6 含语法错应退出 1");
      assert.equal(findings.filter((f) => f.dim === "D3").length, 1);
    }
    // 同步代码误标 skip=m6（未命中 E0109，失败关闭）
    {
      const { res, findings } = runFixture("```jenny skip=m6\nfn sync_fn() -> i64 { return 1 }\n```\n");
      assert.equal(res.code, 1, "skip=m6 误标同步代码应退出 1");
      const d3 = findings.filter((f) => f.dim === "D3");
      assert.equal(d3.length, 1);
      assert.match(d3[0]!.what, /E0109/);
    }
  });

  test("spec_audit：非法 / 冲突围栏属性与未闭合围栏失败关闭报 D3 退出 1", () => {
    const cases: readonly [string, string][] = [
      ["未知属性", "```jenny foo=bar\nfn f() -> i64 { return 1 }\n```\n"],
      ["非法 skip 值", "```jenny skip=m99\nasync fn f() -> i64 { return 1 }\n```\n"],
      ["空 expect", "```jenny expect=\nfn f() -> i64 { return 1 }\n```\n"],
      ["非法 expect 码", "```jenny expect=NOTACODE\nfn f() -> i64 { return 1 }\n```\n"],
      ["fragment 与 expect 混用", "```jenny fragment expect=E0322\nfn f() -> i64 { return 1 }\n```\n"],
      ["expect 与 skip 混用", "```jenny expect=E0109 skip=m6\nasync fn f() -> i64 { return 1 }\n```\n"],
      ["未闭合围栏", "```jenny\nfn f() -> i64 { return 1 }\n"],
    ];
    for (const [label, md] of cases) {
      const { res, findings } = runFixture(md);
      assert.equal(res.code, 1, `${label} 应退出 1`);
      assert.ok(findings.some((f) => f.dim === "D3"), `${label} 应报 D3，实得 ${JSON.stringify(findings)}`);
    }
  });

  test("spec_audit：D5 扩口正则覆盖 5 类关键词；仅含 D4 史证行在零债模式下退出 0", () => {
    const d5Lines = ["🔬 未决", "此处待拍板", "此处待裁定", "此处待 dry-run 核验", "此处待用户裁定"];
    for (const line of d5Lines) {
      const { res, findings } = runFixture(`# 标题\n\n${line}\n`);
      assert.equal(res.code, 1, `D5 关键词 '${line}' 应触发退出 1`);
      assert.equal(findings.filter((f) => f.dim === "D5").length, 1, line);
    }
    // D4 不在 ZERO_DEBT_DIMS 内
    const d4Only = runFixture("# 标题\n\n旧记号 `*in(local) T` 仅作史证。\n");
    assert.equal(d4Only.res.code, 0, "仅含 D4 应退出 0");
    assert.equal(d4Only.findings.filter((f) => f.dim === "D4").length, 1);
  });

  test("spec_audit：ZERO_DEBT_VOLUMES 默认开启——无参入口与 --json 入口在违例副本上均退出 1", () => {
    const tmp = mkdtempSync(join(tmpdir(), "jenny_spec_audit_repo_"));
    try {
      mkdirSync(join(tmp, "compiler", "tools"), { recursive: true });
      cpSync(specAuditScript, join(tmp, "compiler", "tools", "spec_audit.ts"));
      cpSync(specAuditLibScript, join(tmp, "compiler", "tools", "spec_audit_lib.ts"));
      const dirLinkType = process.platform === "win32" ? "junction" : undefined;
      symlinkSync(join(compilerDir, "src"), join(tmp, "compiler", "src"), dirLinkType);
      symlinkSync(join(compilerDir, "node_modules"), join(tmp, "compiler", "node_modules"), dirLinkType);
      cpSync(join(repoRoot, "docs", "design", "specs"), join(tmp, "docs", "design", "specs"), { recursive: true });

      const r10 = join(tmp, "docs", "design", "specs", "reference", "10_stack_dynamic_alloc.md");
      writeFileSync(r10, "# 损坏的 R10\n\n此处 🔬 待用户裁定。\n", "utf8");
      const tmpScript = join(tmp, "compiler", "tools", "spec_audit.ts");
      const tmpCompiler = join(tmp, "compiler");

      // 无参入口
      const plain = runAudit([], tmpScript, tmpCompiler);
      assert.equal(plain.code, 1, "无参入口在 ZERO_DEBT_VOLUMES 违例时必须退出 1");
      assert.match(plain.stderr, /\[ZERO_DEBT\]/);
      assert.ok(!plain.stderr.split(/\r?\n/).some((l) => l.startsWith("- ")), "stderr 不得以 '- ' 开头");

      // --json 入口
      const js = runAudit(["--json"], tmpScript, tmpCompiler);
      assert.equal(js.code, 1, "--json 入口在 ZERO_DEBT_VOLUMES 违例时必须退出 1");
      const parsed = JSON.parse(js.stdout) as Finding[];
      assert.ok(
        parsed.some((f) => f.file === "docs/design/specs/reference/10_stack_dynamic_alloc.md" && f.dim === "D5"),
        "--json stdout 必须是合法 JSON 且含 R10 D5 违例",
      );
      assert.match(js.stderr, /\[ZERO_DEBT\]/);

      // 恢复 R10 后仅损坏 R13，确认 R13 已纳入 ZERO_DEBT_VOLUMES 硬门禁
      cpSync(join(repoRoot, "docs", "design", "specs", "reference", "10_stack_dynamic_alloc.md"), r10);
      const r13 = join(tmp, "docs", "design", "specs", "reference", "13_gc_and_managed_heap.md");
      writeFileSync(r13, "# 损坏的 R13\n\n此处【待 dry-run 裁定】。\n", "utf8");
      const plain13 = runAudit([], tmpScript, tmpCompiler);
      assert.equal(plain13.code, 1, "R13 注入 D5 时无参入口必须退出 1");
      assert.match(plain13.stderr, /\[ZERO_DEBT\].*13_gc_and_managed_heap\.md.*\[D5\]/);
      const js13 = runAudit(["--json"], tmpScript, tmpCompiler);
      assert.equal(js13.code, 1, "R13 注入 D5 时 --json 入口必须退出 1");
      assert.match(js13.stderr, /\[ZERO_DEBT\].*13_gc_and_managed_heap\.md.*\[D5\]/);

      // 恢复 R13 后向 R01 注入 D1 违例（失效跨章引用 R03 §99.9 与残留旧卷号 next/04 §1），验证硬门禁均能拦截
      cpSync(join(repoRoot, "docs", "design", "specs", "reference", "13_gc_and_managed_heap.md"), r13);
      const r01 = join(tmp, "docs", "design", "specs", "reference", "01_declarations_expressions_and_control_flow.md");
      const r01Orig = readFileSync(r01, "utf8");
      writeFileSync(r01, r01Orig + "\n\n见 R03 §99.9 与残留旧卷 next/04 §1。\n", "utf8");
      const badD1 = runAudit(["--json"], tmpScript, tmpCompiler);
      assert.equal(badD1.code, 1, "R01 注入 D1 失效跨章引用与旧卷号时必须退出 1");
      const d1Findings = (JSON.parse(badD1.stdout) as Finding[]).filter(
        (f) => f.file === "docs/design/specs/reference/01_declarations_expressions_and_control_flow.md" && f.dim === "D1",
      );
      assert.ok(d1Findings.some((f) => f.text.includes("R03 §99.9")), `应拦截 R03 §99.9：${JSON.stringify(d1Findings)}`);
      assert.ok(d1Findings.some((f) => f.text.includes("next/04 §1")), `应拦截残留旧卷 next/04 §1：${JSON.stringify(d1Findings)}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("spec_audit：--check-file 单文件模式下跨章合法引用 R03 §2.2 不误报，失效引用 R03 §99.9 与旧卷号 next/04 §1 均报 D1", () => {
    const tmp = mkdtempSync(join(tmpdir(), "jenny_spec_audit_d1_"));
    try {
      const okFile = join(tmp, "ok_xref.md");
      writeFileSync(okFile, "# 单文件合法跨章引用\n\n详见 R03 §2.2 与 R08 §3.1。\n", "utf8");
      const ok = runAudit(["--check-file", okFile, "--zero-debt", "--json"]);
      assert.equal(ok.code, 0, `单文件合法跨章引用不得误报：\n${ok.stderr}\n${ok.stdout}`);

      const badFile = join(tmp, "bad_xref.md");
      writeFileSync(badFile, "# 单文件违例跨章引用\n\n详见 R03 §99.9 与 next/04 §1。\n", "utf8");
      const bad = runAudit(["--check-file", badFile, "--zero-debt", "--json"]);
      assert.equal(bad.code, 1, "单文件失效跨章引用与旧卷号必须退出 1");
      const fs = JSON.parse(bad.stdout) as Finding[];
      assert.ok(fs.some((f) => f.dim === "D1" && f.text.includes("R03 §99.9")), `缺 R03 §99.9：${JSON.stringify(fs)}`);
      assert.ok(fs.some((f) => f.dim === "D1" && f.text.includes("next/04 §1")), `缺 next/04 §1：${JSON.stringify(fs)}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("spec_audit：真实仓库无参（真实子进程冒烟）& --json 退出 0，且全部 17 份正式章（R01–R17）受控五维全为 0", () => {
    const plain = runAuditSubprocess([]);
    assert.equal(plain.code, 0, `真实仓库无参 spec_audit 应退出 0：\n${plain.stderr}`);
    const js = runAudit(["--json"]);
    assert.equal(js.code, 0, `真实仓库 --json spec_audit 应退出 0：\n${js.stderr}`);
    const all = JSON.parse(js.stdout) as Finding[];
    for (const vol of [
      "docs/design/specs/reference/01_declarations_expressions_and_control_flow.md",
      "docs/design/specs/reference/02_type_system.md",
      "docs/design/specs/reference/03_traits_and_generics.md",
      "docs/design/specs/reference/04_errors_and_effects.md",
      "docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md",
      "docs/design/specs/reference/06_memory_model_and_axioms.md",
      "docs/design/specs/reference/07_storage_classes.md",
      "docs/design/specs/reference/08_ownership_and_borrowing.md",
      "docs/design/specs/reference/09_views_and_origin.md",
      "docs/design/specs/reference/10_stack_dynamic_alloc.md",
      "docs/design/specs/reference/11_arena_domain.md",
      "docs/design/specs/reference/12_handle_and_runtime_borrow.md",
      "docs/design/specs/reference/13_gc_and_managed_heap.md",
      "docs/design/specs/reference/14_grammar_reference.md",
      "docs/design/specs/reference/15_diagnostics_registry.md",
      "docs/design/specs/reference/16_attributes_registry.md",
      "docs/design/specs/reference/17_builtins_registry.md",
    ]) {
      const bad = all.filter((f) => f.file === vol && ["D1", "D2", "D3", "D3f", "D5"].includes(f.dim));
      assert.deepEqual(bad, [], `${vol} 不得有受控维度违例：${JSON.stringify(bad)}`);
    }
  });
}
