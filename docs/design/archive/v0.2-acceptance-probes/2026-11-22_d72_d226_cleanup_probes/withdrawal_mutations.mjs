// T-20261122-d72-d226-cleanup 独立验收撤回变异驱动（claude-acceptance，2026-11-22）
// 用法：node docs/tests/2026-11-22_d72_d226_cleanup_probes/withdrawal_mutations.mjs <仓库根（导出副本）> <M1|M2|M3|M4|M5>
// 每刀把 compiler/、library/ 与本目录复制到系统临时目录，只改一处源码，再跑留出探针 / flow_summary_tests / spec_corpus；跑完删除临时目录，不改仓库。
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const SRC = resolve(process.argv[2] ?? ".");
const which = process.argv[3];
const HERE = dirname(fileURLToPath(import.meta.url));
const muts = {
  // D72：依赖实现不定型（撤回 checkDeclRules 调用）
  M1: { file: "compiler/src/sema/check.ts", from: "        checkDeclRules(depImpl, depExtDecls, null, depRes.diagnostics, depRes.declRefs, pkgLabels, nameFiles);", to: "        // MUT M1", tests: ["probes", "flow"] },
  // D72 补充 2：依赖定型不传被检单元的 nameFiles（唯一名表回到依赖自己的文件集）
  M2: { file: "compiler/src/sema/check.ts", from: "depRes.declRefs, pkgLabels, nameFiles);", to: "depRes.declRefs, pkgLabels);", tests: ["probes", "flow"] },
  // D226：单一入口不再透传导入闭包解析错
  M3: { file: "compiler/src/module/package.ts", from: "  if (pkg.entry === null) return [];\n  const visited = new Set<LoadedModule>([pkg.entry]);", to: "  if (pkg.entry === null || true) return [];\n  const visited = new Set<LoadedModule>([pkg.entry!]);", tests: ["probes", "flow"] },
  // D226：保留透传、撤掉阻断入口语义检查
  M4: { file: "compiler/src/check_file.ts", from: "const depParseBlocked = depParseDiags.some((d) => !isWarningCode(d.code));", to: "const depParseBlocked = false && depParseDiags.some((d) => !isWarningCode(d.code));", tests: ["probes", "flow"] },
  // D226：corpus.ts checkerVerdict 不再消费单一入口
  M5: { file: "compiler/src/backend/js/corpus.ts", from: "if (pkg !== null && importedParseDiagnostics(pkg).length > 0) {", to: "if (pkg !== null && false && importedParseDiagnostics(pkg).length > 0) {", tests: ["typedcore", "corpus", "refexec"] },
};
const m = muts[which];
if (m === undefined) {
  console.error(`未知变异 ${which}；可选 ${Object.keys(muts).join(" / ")}`);
  process.exit(2);
}
const dir = mkdtempSync(join(tmpdir(), `acc_mut_${which}_`));
try {
  cpSync(join(SRC, "compiler"), join(dir, "compiler"), { recursive: true, filter: (s) => !s.includes("/node_modules") });
  cpSync(join(SRC, "library"), join(dir, "library"), { recursive: true });
  cpSync(HERE, join(dir, "probes"), { recursive: true });
  if (m.tests.includes("corpus")) cpSync(join(SRC, "docs/design/specs"), join(dir, "docs/design/specs"), { recursive: true });
  if (m.tests.includes("refexec")) cpSync(join(SRC, "benchmarks"), join(dir, "benchmarks"), { recursive: true });
  symlinkSync(join(SRC, "compiler/node_modules"), join(dir, "compiler/node_modules"));
  const fp = join(dir, m.file);
  const text = readFileSync(fp, "utf8");
  const n = text.split(m.from).length - 1;
  if (n !== 1) throw new Error(`${which}: 锚点出现 ${n} 次（应为 1）`);
  writeFileSync(fp, text.replace(m.from, m.to));
  console.log(`== ${which}：${m.file} 已变异`);
  const run = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 28 });
  if (m.tests.includes("probes")) {
    const r = run([join(dir, "probes/run_probes.mjs"), dir], dir);
    const lines = (r.stdout + r.stderr).split("\n").filter((l) => /^(PASS|FAIL|KNOWN|FIXED|合计)/.test(l) || /与期望不符/.test(l));
    console.log(`-- 留出探针 exit ${r.status}\n${lines.join("\n")}`);
  }
  if (m.tests.includes("flow")) {
    const r = run(["tests/sema/flow_summary_tests.ts"], join(dir, "compiler"));
    const out = r.stdout + r.stderr;
    const lines = out.split("\n").filter((l) => /T4[0-6]|✗|not ok|通过|失败|pass|fail/i.test(l)).slice(0, 40);
    console.log(`-- flow_summary_tests exit ${r.status}\n${lines.join("\n")}`);
  }
  if (m.tests.includes("typedcore")) {
    // E31 带类型 Core：返工后 #21 锁 checkerVerdict 的导入闭包解析错分支
    const r = run(["tests/core/typed_core_tests.ts"], join(dir, "compiler"));
    const all = (r.stdout + r.stderr).split("\n");
    const lines = all.filter((l) => /E0105|✗|FAIL|Assertion|passed|failed/i.test(l)).slice(0, 20);
    console.log(`-- typed_core_tests exit ${r.status}\n${lines.join("\n")}`);
  }
  if (m.tests.includes("corpus")) {
    const r = run(["tools/spec_corpus.ts", "--strict"], join(dir, "compiler"));
    const out = r.stdout + r.stderr;
    const all = out.split("\n");
    const lines = all.filter((l) => /E0105-(N1[345]|P2)|❌|✗|不符|FAIL/.test(l)).slice(0, 40);
    console.log(`-- spec_corpus --strict exit ${r.status}\n${lines.join("\n")}\n…末尾：\n${all.slice(-8).join("\n")}`);
  }
  if (m.tests.includes("refexec")) {
    // E23 参考执行·差分：checkerVerdict 的消费方之一
    const r = run(["tools/ref_exec.ts"], join(dir, "compiler"));
    const all = (r.stdout + r.stderr).split("\n");
    const lines = all.filter((l) => /E0105-(N1[345]|P2)|❌|✗|不符|FAIL/.test(l)).slice(0, 40);
    console.log(`-- ref_exec exit ${r.status}\n${lines.join("\n")}\n…末尾：\n${all.slice(-6).join("\n")}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
