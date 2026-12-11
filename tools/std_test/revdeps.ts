// ============================================================================
// tools/std_test/revdeps.ts —— C4 包内反向依赖增量联调（复用 package.ts 与 jenny_cli.ts）
//
// 依据：docs/plan/archive/2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md v3 §2.1 C4 / §4.2
//       与第 0 步核对补充（禁止复制 collectRunFiles；纯门面 0 用例兼容；配对覆盖 .jni/.jn）
// ============================================================================

import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { frontendRun } from "../../compiler/src/check_file.ts";
import { collectRunFiles, RUN_NOT_PASS } from "../../compiler/src/jenny_cli.ts";
import type { GenInput } from "../../compiler/src/backend/js/gen.ts";
import { load, parseSource, runOne } from "../../compiler/src/backend/js/run.ts";
import { loadPackage, reachableModules, type LoadedModule, type LoadedPackage } from "../../compiler/src/module/package.ts";
import type { RevDepFailureDetail, RevDepReport } from "./types.ts";

const DEFAULT_FUNC_BUDGET = 1_000_000;

function cmpCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function siteFileOf(site: string): string {
  const m = /^(.*):(\d+):(\d+)$/.exec(site);
  return m !== null ? resolve(m[1]!) : "";
}

function displayModulePath(mod: LoadedModule, repoRoot: string, pkgRoot: string): string {
  const primary = mod.bpPath ?? mod.path;
  const relRepo = relative(repoRoot, primary).replace(/\\/g, "/");
  if (relRepo !== "" && !relRepo.startsWith("..") && !isAbsolute(relRepo)) return relRepo;
  const relPkg = relative(pkgRoot, primary).replace(/\\/g, "/");
  return relPkg !== "" && !relPkg.startsWith("..") ? relPkg : primary.replace(/\\/g, "/");
}

/** 计算目标模块在所属包内的反向传递闭包 RevDeps(m)（仅限同 pkgId，排除目标自身） */
export function computeIntraPackageRevDeps(pkg: LoadedPackage): LoadedModule[] {
  const entry = pkg.entry;
  if (entry === null) return [];
  const revAdj = new Map<LoadedModule, LoadedModule[]>();
  for (const m of pkg.modules) {
    if (m.pkgId !== entry.pkgId) continue;
    for (const edge of pkg.edges.get(m) ?? []) {
      if (edge.target === null || edge.target.pkgId !== entry.pkgId) continue;
      const list = revAdj.get(edge.target) ?? [];
      if (!list.includes(m)) list.push(m);
      revAdj.set(edge.target, list);
    }
  }
  const visited = new Set<LoadedModule>([entry]);
  const queue: LoadedModule[] = [entry];
  const result: LoadedModule[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const dependent of revAdj.get(cur) ?? []) {
      if (visited.has(dependent)) continue;
      visited.add(dependent);
      result.push(dependent);
      queue.push(dependent);
    }
  }
  result.sort((a, b) => cmpCodePoint(resolve(a.bpPath ?? a.path), resolve(b.bpPath ?? b.path)));
  return result;
}

function checkAndRunDownstream(
  mod: LoadedModule,
  label: string,
): RevDepFailureDetail | null {
  const entryFile = resolve(mod.bpPath ?? mod.path);
  // 1. 配对静态检查（--gc-policy=forbid；D324 自动覆盖配对 .jni + .jn）
  const chk = frontendRun(entryFile, true, false, { gcPolicy: "forbid" });
  if (chk.errors > 0) {
    const codes: string[] = [];
    for (const seg of chk.current.segs) {
      for (const d of seg.diagnostics) {
        if (d.code !== null && !d.code.startsWith("W")) codes.push(d.code);
      }
    }
    for (const p of chk.paired) {
      if (p.diag.code !== null && !p.diag.code.startsWith("W")) codes.push(p.diag.code);
    }
    const uniq = [...new Set(codes)].slice(0, 6).join(", ");
    return {
      module_path: label,
      reason: `下游静态检查失败（${chk.errors} 错误${uniq !== "" ? `：${uniq}` : ""}）`,
    };
  }

  // 1b. 多子模块冻结蓝图分批实施兼容（如 std.slice.{ops,search,sort,mod}）：
  //     若下游自身尚未落盘 `.jn` 实现（isBlueprint === true），已完成第 1 步全量静态检查，
  //     跳过尚不可执行的 jrt 运行测试；一旦配对 `.jn` 落盘，自动恢复完整运行期联调。
  if (mod.isBlueprint) return null;

  // 2. 进程内复用 jenny_cli.ts 唯一装载清单入口 collectRunFiles，执行 --strict-handles 运行校验
  const { files, pkg } = collectRunFiles(entryFile);
  // 若下游在同包内可达依赖中仍含未落盘 `.jn` 的冻结蓝图（例如门面另依赖尚未盲写的同包兄弟子模块），
  // 同样在静态检查通过后跳过尚不可执行的运行测试，避免假阳性 `unrunnable`。
  if (pkg !== null && reachableModules(pkg).some((m) => m.pkgId === mod.pkgId && m.isBlueprint)) {
    return null;
  }
  const inputs: GenInput[] = [];
  const parseErrors: string[] = [];
  for (const f of files) {
    const abs = resolve(f);
    const parsed = parseSource(readFileSync(abs, "utf8"), abs);
    inputs.push(...parsed.inputs);
    parseErrors.push(...parsed.parseErrors);
  }
  if (parseErrors.length > 0) {
    return {
      module_path: label,
      reason: `下游解析失败：${parseErrors[0]}`,
    };
  }

  const makeLoaded = () =>
    load(
      inputs,
      DEFAULT_FUNC_BUDGET,
      pkg,
      { strict: true, gcPolicy: "forbid" },
      { elideArenaChecks: true },
    );

  let ld = makeLoaded();
  if (ld.unsupported.length > 0) {
    return {
      module_path: label,
      reason: `下游存在 ${ld.unsupported.length} 个不可执行声明：${ld.unsupported[0]}`,
    };
  }

  const modFiles = new Set<string>([entryFile]);
  if (mod.bpPath != null) modFiles.add(resolve(mod.bpPath));
  if (mod.implPath != null) modFiles.add(resolve(mod.implPath));
  modFiles.add(resolve(mod.path));

  const ownTests = ld.tests
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => modFiles.has(siteFileOf(t.site)));

  // 纯声明门面（如 library/std/mod.{jni,jn}）无 jenny_test，静态通过且无 unsupported 即判通过
  if (ownTests.length === 0) return null;

  for (let ti = 0; ti < ownTests.length; ti += 1) {
    const { idx } = ownTests[ti]!;
    const testEntry = ld.tests[idx]!;
    const o = runOne(ld, testEntry.name, testEntry.fn);
    if (RUN_NOT_PASS.includes(o.kind) || (o.minor ?? 0) > 0) {
      return {
        module_path: label,
        reason: `下游测试 "${o.name}" 未通过（${o.kind}${o.detail !== "" ? `: ${o.detail}` : ""}${o.minor !== undefined ? `, minor=${o.minor}` : ""}）`,
      };
    }
    if (o.kind === "timeout" && ti + 1 < ownTests.length) {
      ld = makeLoaded();
    }
  }
  return null;
}

/** 执行 C4 包内反向依赖增量联调 */
export function runRevDeps(primaryCheckPath: string, repoRoot: string): RevDepReport {
  const pkg = loadPackage(primaryCheckPath);
  if (pkg.isManifestLess || pkg.entry === null) {
    return {
      ran: true,
      checked: 0,
      passed: 0,
      failed: 0,
      all_passed: true,
      checked_modules: [],
      failed_modules: [],
    };
  }
  const deps = computeIntraPackageRevDeps(pkg);
  const checkedModules: string[] = [];
  const failedModules: RevDepFailureDetail[] = [];
  let passedCount = 0;

  for (const dep of deps) {
    const label = displayModulePath(dep, repoRoot, pkg.rootDir);
    checkedModules.push(label);
    const err = checkAndRunDownstream(dep, label);
    if (err === null) passedCount += 1;
    else failedModules.push(err);
  }

  return {
    ran: true,
    checked: deps.length,
    passed: passedCount,
    failed: failedModules.length,
    all_passed: failedModules.length === 0,
    checked_modules: checkedModules,
    failed_modules: failedModules,
  };
}
