// 返工复核（claude-acceptance，2026-11-24）：撤回 D253 fuzz 种子过滤，复现种子 20280017 的 2 处“类型缺陷”；对照不撤回
// 用法：node rework_fuzz_filter.mjs <待验副本根> <seed>
import { spawnSync } from "node:child_process";
import { cpSync, symlinkSync, realpathSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const src = process.argv[2];
const seed = process.argv[3] ?? "20280017";
const ANCHOR = 'if (u.src !== undefined && statSync(u.src).isDirectory() && u.files.filter((f) => f.name.endsWith(".jn")).length > 1) continue;';

for (const mode of ["withFilter", "filterWithdrawn"]) {
  const dst = mkdtempSync(join(tmpdir(), `jenny_fz_${mode}_`));
  try {
    cpSync(src, dst, { recursive: true, filter: (p) => !p.endsWith("node_modules") && !p.includes(".jenny-cache") });
    symlinkSync(realpathSync(join(src, "compiler/node_modules")), join(dst, "compiler/node_modules"));
    if (mode === "filterWithdrawn") {
      const f = join(dst, "compiler/tools/fuzz.ts");
      const s = readFileSync(f, "utf8");
      if (s.split(ANCHOR).length !== 2) { console.log("锚点不唯一，跳过"); continue; }
      writeFileSync(f, s.replace(ANCHOR, ""));
    }
    const r = spawnSync("node", ["tools/fuzz.ts", "--n", "3000", "--seed", seed, "--show", "3"], { cwd: join(dst, "compiler"), encoding: "utf8", maxBuffer: 1 << 28 });
    const out = (r.stdout + r.stderr).split("\n").filter((l) => l.trim() !== "");
    console.log(`== ${mode} seed ${seed} exit ${r.status}`);
    for (const l of out.filter((l) => /种子|健全|缺陷|变异体|illtyped|E0207-P23|类型/.test(l)).slice(0, 30)) console.log("  " + l.slice(0, 240));
  } finally {
    rmSync(dst, { recursive: true, force: true });
  }
}
