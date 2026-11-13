import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const jennyCli = join(repoRoot, "compiler/src/jenny.ts");
const casesDir = join(here, "cases");
const outPath = join(here, "results_current.txt");

const gitHead = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
  cwd: repoRoot,
  encoding: "utf8",
}).stdout.trim();

const files = readdirSync(casesDir)
  .filter((f) => f.endsWith(".jn"))
  .sort();

const lines: string[] = [];
lines.push(`# P-28 现状实测探针输出（基线提交：develop @ ${gitHead}）`);
lines.push(`# 复现命令：node docs/tests/2026-11-13_explicit_deref_probes/run_probes.ts`);
lines.push("");

for (const file of files) {
  const full = join(casesDir, file);
  const rel = relative(repoRoot, full).replace(/\\/g, "/");
  const src = readFileSync(full, "utf8");
  const hasMain = /\bfn\s+main\s*\(/.test(src);

  const chk = spawnSync(process.execPath, [jennyCli, "check", rel], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const chkOut = `${chk.stdout ?? ""}${chk.stderr ?? ""}`.trim();

  lines.push(`=== ${file} ===`);
  lines.push(`[check] exit=${chk.status}`);
  if (chkOut.length > 0) {
    lines.push(chkOut);
  } else {
    lines.push("(0 diagnostics)");
  }

  if (chk.status === 0 && hasMain) {
    const run = spawnSync(process.execPath, [jennyCli, "run", "--fn", "main", rel], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    const runOut = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
    lines.push(`[run --fn main] exit=${run.status}`);
    lines.push(runOut.length > 0 ? runOut : "(no output)");
  }
  lines.push("");
}

writeFileSync(outPath, lines.join("\n"), "utf8");
console.log(`Wrote ${files.length} probe results to ${relative(repoRoot, outPath)}`);
