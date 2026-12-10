// ============================================================================
// ref0_guards_test —— Ref-0 监控补盲、SemaDiagnostic 归位与 Windows 兼容守卫自测
//
// 覆盖 T-20261209-ref-0-guards-and-win-regress 四类交付项：
//   1. docs/tests/patch_census.py 动态目录扫描（backend/c99、backend/lower、verify/gc、verify/arena）、
//      排除 *.gen.ts、无重复行、双目录差分准确捕获 W +1；
//   2. SemaDiagnostic 迁入 compiler/src/diagnostics/sema_diag.ts（零 verify/ 依赖），
//      ownership_checker.ts 不留转发壳，compiler/src/ 无任何从 ownership_checker 导入 SemaDiagnostic；
//   3. state_scan.ts 跨平台路径归一化（Windows 反斜杠 + 盘符大小写差异）；
//   4. E12 / E31 / E38 / E49 Windows 跨平台兼容关键不变量。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, "..", "..");
const PATCH_CENSUS = join(REPO, "docs", "tests", "patch_census.py");

let passed = 0;
let failed = 0;

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed += 1;
    console.log(`  ok  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail ? " :: " + detail : ""}`);
  }
}

function put(root: string, rel: string, content: string): void {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
}

function parseCensusRows(stdout: string): { readonly files: string[]; readonly total: string[] } {
  const files: string[] = [];
  let total: string[] = [];
  for (const line of stdout.split("\n")) {
    if (line.startsWith("| **合计**")) {
      total = line.split("|").map((s) => s.trim()).filter((s) => s !== "").slice(1);
    } else if (line.startsWith("| `")) {
      const m = /^\| `([^`]+)` \|/.exec(line);
      if (m !== null) files.push(m[1]!);
    }
  }
  return { files, total };
}

function listTsFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) listTsFiles(p, acc);
    else if (name.endsWith(".ts")) acc.push(p);
  }
  return acc;
}

const tmp = mkdtempSync(join(tmpdir(), "jenny-ref0-test-"));
try {
  // ---------------------------------------------------------------------------
  console.log("\n[1] patch_census.py 覆盖新目录、排除 *.gen.ts、无重复行、双目录差分");
  {
    const real = spawnSync("python3", [PATCH_CENSUS, join(REPO, "compiler")], { encoding: "utf8" });
    expect("真实仓库单目录运行退出码 0", real.status === 0, real.stderr);
    const parsed = parseCensusRows(real.stdout);
    const uniq = new Set(parsed.files);
    expect("输出无重复文件行", parsed.files.length === uniq.size, `total=${parsed.files.length} uniq=${uniq.size}`);
    const required = [
      "backend/c99/emit_expr.ts",
      "backend/c99/emit_stmt.ts",
      "backend/c99/driver.ts",
      "backend/lower/abi.ts",
      "backend/lower/cleanup.ts",
      "backend/lower/layout.ts",
      "backend/lower/mono.ts",
      "backend/lower/gc_guards.ts",
      "backend/lower/gc_roots.ts",
      "backend/lower/gc_typeinfo.ts",
      "backend/lower/index.ts",
      "verify/gc/gc_cycle_graph.ts",
      "verify/gc/gc_policy.ts",
      "verify/arena/arena_typing.ts",
      "verify/arena/arena_provenance.ts",
    ];
    const missing = required.filter((f) => !uniq.has(f));
    expect("真实仓库覆盖 backend/c99、backend/lower、verify/gc、verify/arena 全部代表文件", missing.length === 0, `missing=${missing.join(",")}`);
    expect("合计行含 7 列", parsed.total.length === 7, JSON.stringify(parsed.total));

    // 动态扫描 + 排除 *.gen.ts + 双目录差分 W +1
    const base = join(tmp, "pc_base");
    const cur = join(tmp, "pc_cur");
    for (const root of [base, cur]) {
      put(root, "src/backend/c99/emit_expr.ts", "export function f(x: { kind: string }) { return 0; }\n");
      put(root, "src/backend/c99/ignored.gen.ts", "export function g(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/backend/lower/future_pass.ts", "export function h(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/backend/lower/ignored.gen.ts", "export function g(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/verify/gc/future_gc.ts", "export function h(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/verify/gc/ignored.gen.ts", "export function g(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/verify/arena/future_arena.ts", "export function h(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/verify/arena/ignored.gen.ts", "export function g(x: { kind: string }) { switch (x.kind) {} }\n");
      put(root, "src/verify/decl_check/ignored.gen.ts", "export function g(x: { kind: string }) { switch (x.kind) {} }\n");
    }
    // 在 cur 的 backend/c99/emit_expr.ts 注入 1 条 switch (x.kind)
    put(cur, "src/backend/c99/emit_expr.ts", "export function f(x: { kind: string }) { switch (x.kind) { default: return 0; } }\n");

    const diff = spawnSync("python3", [PATCH_CENSUS, cur, base], { encoding: "utf8" });
    expect("双目录差分退出码 0", diff.status === 0, diff.stderr);
    const dParsed = parseCensusRows(diff.stdout);
    expect("动态纳入新子文件（future_pass / future_gc / future_arena）",
      dParsed.files.includes("backend/lower/future_pass.ts") &&
      dParsed.files.includes("verify/gc/future_gc.ts") &&
      dParsed.files.includes("verify/arena/future_arena.ts"),
      JSON.stringify(dParsed.files));
    expect("排除所有 *.gen.ts", !dParsed.files.some((f) => f.endsWith(".gen.ts")), JSON.stringify(dParsed.files));
    // W 是第 5 列（索引 4）：base=3, cur=4 -> 4（+1）
    expect("双目录差分准确检出 backend/c99/emit_expr.ts W +1", dParsed.total[4] === "4（+1）", JSON.stringify(dParsed.total));
  }

  // ---------------------------------------------------------------------------
  console.log("\n[2] SemaDiagnostic 归位与零转发壳校验");
  {
    const semaDiagPath = join(REPO, "compiler", "src", "diagnostics", "sema_diag.ts");
    expect("compiler/src/diagnostics/sema_diag.ts 存在", existsSync(semaDiagPath));
    if (existsSync(semaDiagPath)) {
      const text = readFileSync(semaDiagPath, "utf8");
      expect("sema_diag.ts 导出 interface SemaDiagnostic", /export\s+interface\s+SemaDiagnostic\b/.test(text));
      expect("sema_diag.ts 零 verify/ 依赖", !/from\s+["'][^"']*verify\//.test(text));
    }
    const ownershipDir = join(REPO, "compiler", "src", "verify", "ownership");
    const ownershipFiles = [
      join(REPO, "compiler", "src", "verify", "ownership_checker.ts"),
      ...(existsSync(ownershipDir) ? listTsFiles(ownershipDir) : []),
    ];
    const badOwnDefs: string[] = [];
    for (const f of ownershipFiles) {
      const text = readFileSync(f, "utf8");
      if (/export\s+interface\s+SemaDiagnostic\b/.test(text) || /export\s+(?:type\s+)?\{[^}]*\bSemaDiagnostic\b/.test(text)) {
        badOwnDefs.push(f);
      }
    }
    expect("ownership_checker.ts 与 verify/ownership/*.ts 均不定义或重导出 SemaDiagnostic",
      badOwnDefs.length === 0, badOwnDefs.join(", "));
    const checkText = readFileSync(join(REPO, "compiler", "src", "sema", "check.ts"), "utf8");
    expect("sema/check.ts 保持重导出 export type { ..., SemaDiagnostic }",
      /export\s+type\s*\{[^}]*\bSemaDiagnostic\b/.test(checkText));

    const srcFiles = listTsFiles(join(REPO, "compiler", "src"));
    const badImports: string[] = [];
    for (const f of srcFiles) {
      const content = readFileSync(f, "utf8");
      if (/import\b[^;]*\bSemaDiagnostic\b[^;]*from\s+["'][^"']*ownership(?:_checker|\/[^"']*)?\.ts["']/.test(content)) {
        badImports.push(f);
      }
    }
    expect("compiler/src/ 不存在从 ownership_checker.ts 或 verify/ownership/*.ts 导入 SemaDiagnostic 的文件", badImports.length === 0, badImports.join(", "));
  }

  // ---------------------------------------------------------------------------
  console.log("\n[3] state_scan.ts 跨平台路径归一化（Windows 盘符与反斜杠）");
  {
    const mod = await import("../../compiler/tools/state_scan.ts") as Record<string, unknown>;
    const hasHelpers = typeof mod.canonScanPath === "function" && typeof mod.relPosixPath === "function";
    expect("state_scan.ts 导出 canonScanPath 与 relPosixPath", hasHelpers);
    if (hasHelpers) {
      const canonScanPath = mod.canonScanPath as (p: string, isWin?: boolean) => string;
      const relPosixPath = mod.relPosixPath as (baseDir: string, filePath: string, isWin?: boolean) => string;
      const a = canonScanPath("F:\\projects\\jenny\\compiler\\src\\verify\\bounds_prover.ts", true);
      const b = canonScanPath("f:/projects/jenny/compiler/src/verify/bounds_prover.ts", true);
      expect("Windows 下反斜杠与盘符大小写归一后相等", a === b, `${a} vs ${b}`);
      const r = relPosixPath("F:\\projects\\jenny\\compiler\\src", "f:/projects/jenny/compiler/src/verify/bounds_prover.ts", true);
      expect("Windows 下裁剪 srcDir 前缀保留相对 POSIX 路径", r === "verify/bounds_prover.ts", r);
      const rLinux = relPosixPath("/repo/compiler/src", "/repo/compiler/src/verify/bounds_prover.ts", false);
      expect("Linux 下裁剪 srcDir 前缀保持一致", rLinux === "verify/bounds_prover.ts", rLinux);
    }
  }

  // ---------------------------------------------------------------------------
  console.log("\n[4] E12 / E31 / E38 / E49 Windows 跨平台兼容点位检查");
  {
    const e12 = readFileSync(join(REPO, "compiler", "tests", "surface", "spec_audit_tests.ts"), "utf8");
    expect("E12 spec_audit_tests.ts Windows 目录符号链接使用 junction", e12.includes('"junction"') && e12.includes('process.platform === "win32"'));

    const e31Corpus = readFileSync(join(REPO, "compiler", "src", "backend", "js", "corpus.ts"), "utf8");
    const e31Test = readFileSync(join(REPO, "compiler", "tests", "core", "typed_core_tests.ts"), "utf8");
    expect("E31 corpus.ts 与 typed_core_tests.ts 归一 \\ 为 /",
      e31Corpus.includes('relative(root, p).replace(/\\\\/g, "/")') && e31Test.includes('replace(/\\\\/g, "/")'));

    const e38 = readFileSync(join(REPO, "compiler", "tools", "check_perf_guard.ts"), "utf8");
    expect("E38 check_perf_guard.ts --import 使用 pathToFileURL(preloadPath).href",
      e38.includes("pathToFileURL(preloadPath).href"));

    const c99Files = [
      "compiler/tests/c99/core_tests.ts",
      "compiler/tests/c99/domains_modules_tests.ts",
      "compiler/tests/c99/p0_safety_tests.ts",
      "compiler/tests/c99/p1a_lower_tests.ts",
      "compiler/tests/c99/p1b_codegen_tests.ts",
    ];
    for (const rel of c99Files) {
      const txt = readFileSync(join(REPO, rel), "utf8");
      expect(`E49 ${rel} 支持 win32 .exe 后缀`, txt.includes('".exe"') && txt.includes('process.platform === "win32"'));
    }
    const domTxt = readFileSync(join(REPO, "compiler/tests/c99/domains_modules_tests.ts"), "utf8");
    expect("E49 domains_modules_tests.ts listBinarySymbols 支持 llvm-nm 回退", domTxt.includes('"llvm-nm"'));
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed (ref0_guards)`);
if (failed > 0) process.exit(1);
