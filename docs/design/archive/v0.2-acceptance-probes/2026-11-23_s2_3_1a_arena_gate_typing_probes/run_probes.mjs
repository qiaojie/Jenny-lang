// 验收探针运行器（S2.3-1a 验收，claude-acceptance，只读）
// 用法：node run_probes.mjs <compiler 根目录> <探针目录> [--allow-vnext]
// 对探针目录下每个 .jn 文件（含子目录中的 case.jn）跑 `jenny check --ai-json`，
// 输出：探针相对路径  错误数/警告数  诊断码@行号 列表。
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const [compilerRoot, probeDir, ...rest] = process.argv.slice(2);
const extra = rest.includes("--allow-vnext") ? ["--allow-vnext"] : [];
const files = [];
function walk(d) {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".jn") && !p.includes("/dep/") && !p.includes("/acme/") && !p.includes("/pkg")) files.push(p);
  }
}
if (statSync(probeDir).isDirectory()) walk(probeDir);
else files.push(probeDir);
for (const f of files) {
  const r = spawnSync("node", [join(compilerRoot, "src/jenny.ts"), "check", f, "--ai-json", ...extra], { encoding: "utf8" });
  let line;
  try {
    const j = JSON.parse(r.stdout);
    const ds = [...j.fenceDiagnostics, ...j.segments.flatMap((s) => s.diagnostics), ...(j.pairedDiagnostics ?? [])];
    const codes = ds.map((d) => `${d.code.split("_")[0]}@${d.span?.startLine ?? "?"}`);
    line = `${j.errorCount}e/${j.warningCount}w  ${codes.join(" ")}`;
    if (rest.includes("--msg")) line += "\n" + ds.map((d) => `    L${d.span?.startLine}: ${d.message.slice(0, 160)}`).join("\n");
  } catch {
    line = `PARSE-FAIL exit=${r.status} ${(r.stderr || "").split("\n").slice(0, 3).join(" | ")}`;
  }
  console.log(`${relative(probeDir, f).padEnd(52)} ${line}`);
}
