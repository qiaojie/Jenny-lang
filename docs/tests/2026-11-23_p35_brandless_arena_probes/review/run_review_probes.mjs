// P-35 v1 独立评审探针（2026-11-23）
// 用法：node docs/tests/2026-11-23_p35_brandless_arena_probes/review/run_review_probes.mjs
// 每个 .jn 拷进临时目录（配 Tapestry.toml），跑 jenny check --allow-vnext，打印诊断码与首条消息。
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const jenny = join(here, "../../../../compiler/src/jenny.ts");
const base = mkdtempSync(join(tmpdir(), "p35_review_"));
try {
  for (const f of readdirSync(here).filter((x) => x.endsWith(".jn")).sort()) {
    const dir = join(base, f.replace(/\.jn$/, ""));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Tapestry.toml"), '[package]\nname = "demo"\nversion = "0.1.0"\n');
    writeFileSync(join(dir, "local.jn"), readFileSync(join(here, f), "utf8"));
    const r = spawnSync(process.execPath, [jenny, "check", "local.jn", "--allow-vnext"], { cwd: dir, encoding: "utf8" });
    const out = r.stdout + r.stderr;
    const codes = [...new Set([...out.matchAll(/\[([EW]\d{4})[A-Z0-9_]*\]/g)].map((m) => m[1]))];
    console.log(f.replace(/\.jn$/, "").padEnd(38) + " " + (codes.join(",") || "零诊断"));
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
