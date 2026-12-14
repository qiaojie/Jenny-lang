// S2.3-1d 独立验收留出探针（claude-acceptance，2026-11-25）
// 用法：node docs/tests/2026-11-24_s2_3_1d_safe_direct_access_probes/run_probes.mjs [待验副本根] [基线副本根] [探针名过滤]
//   不传参数时只跑本仓库（待验副本），打印“实测 / 期望 / 判定”；传基线根时追加基线实测列。
// 每个探针写进 os.tmpdir() 临时目录（Tapestry.toml + 若干 .jn/.jni），跑 `jenny check <entry> --allow-vnext`，
// 抽取诊断码与行号（`码@行`），与期望码集合比对（只比码集合，不比顺序）。测完删除临时目录。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { probes } from "./probes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(process.argv[2] ?? join(here, "../../.."));
const baseline = process.argv[3] && process.argv[3] !== "-" ? resolve(process.argv[3]) : null;
const filter = process.argv[4] ?? "";

const TOML = '[package]\nname = "demo"\nversion = "0.1.0"\n';

function runCheck(root, dir, entry) {
  const r = spawnSync(process.execPath, [join(root, "compiler/src/jenny.ts"), "check", entry, "--allow-vnext"], { cwd: dir, encoding: "utf8" });
  const out = r.stdout + r.stderr;
  const lines = out.split("\n");
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /\[([EW]\d{4})[A-Z0-9_]*\]/.exec(lines[i]);
    if (!m) continue;
    let ln = "?";
    for (let k = i; k >= 0 && k >= i - 6; k--) {
      const lm = /-->\s+\S+?:(\d+):\d+/.exec(lines[k]);
      if (lm) { ln = lm[1]; break; }
    }
    found.push(`${m[1]}@${ln}`);
  }
  if (/TyCoverageError|Error: |at .*\.ts:\d+/.test(out) && found.length === 0) found.push("CRASH");
  return found;
}

function materialize(dir, p) {
  writeFileSync(join(dir, "Tapestry.toml"), TOML);
  const files = typeof p.src === "string" ? { "local.jn": p.src } : p.src;
  for (const [name, text] of Object.entries(files)) {
    const f = join(dir, name);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
  }
  return p.entry ?? "local.jn";
}

const base = mkdtempSync(join(tmpdir(), "s2_3_1d_acc_"));
let pass = 0, fail = 0;
try {
  for (const [id, p] of Object.entries(probes)) {
    if (filter && !id.includes(filter)) continue;
    const dir = join(base, id);
    mkdirSync(dir, { recursive: true });
    const entry = materialize(dir, p);
    const got = runCheck(target, dir, entry);
    const codes = [...new Set(got.map((x) => x.split("@")[0]))].sort();
    const want = [...new Set(p.expect)].sort();
    const ok = codes.join(",") === want.join(",");
    ok ? pass++ : fail++;
    let line = `${ok ? "✓" : "✗"} ${id.padEnd(34)} 实测=${got.join(",") || "零诊断"}  期望=${want.join(",") || "零诊断"}`;
    if (baseline) {
      const b = runCheck(baseline, dir, entry);
      line += `  基线=${b.join(",") || "零诊断"}`;
    }
    console.log(line);
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
console.log(`合计：符合 ${pass}，不符 ${fail}`);
