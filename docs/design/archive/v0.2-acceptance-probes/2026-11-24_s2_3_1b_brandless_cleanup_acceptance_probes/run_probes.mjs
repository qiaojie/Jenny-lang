// 验收留出探针执行器（claude-acceptance，2026-11-24，T-20261124-s2-3-1b-brandless-cleanup）
// 用法：node run_probes.mjs <待验副本根> [基线副本根]
// 对每个探针分别在待验副本与基线副本上跑 check（--ai-json）；标 run 的探针再跑 run --all --json。只读，不写任何文件。
import { spawnSync } from "node:child_process";
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const roots = process.argv.slice(2);
const RUN = new Set(["h03_char_literals_run.jn", "h10_typeid_alias_run.jn", "h11_typeid_module", "h20_sizeof_composite_run.jn", "h31_paired_ok"]);

function target(name) {
  const p = join(here, name);
  return statSync(p).isDirectory() ? join(p, "case.jn") : p;
}
function codes(root, file) {
  const r = spawnSync("node", [join(root, "compiler/src/jenny.ts"), "check", "--ai-json", file], { encoding: "utf8" });
  try {
    const j = JSON.parse(r.stdout);
    const ds = [...j.fenceDiagnostics, ...j.segments.flatMap((s) => s.diagnostics), ...j.pairedDiagnostics];
    return ds.map((d) => `${d.code}${/P-35/.test(d.message) ? "[P35]" : ""}@${d.span.startLine}`).join(",") || "-";
  } catch {
    return `CRASH(exit ${r.status}): ${(r.stderr || r.stdout).split("\n").slice(0, 3).join(" | ")}`;
  }
}
function run(root, file) {
  // 带 .jni 蓝图测试的配对探针跑蓝图测试；其余驱动全部自由函数
  const hasJni = existsSync(file.replace(/\.jn$/, ".jni"));
  const args = hasJni ? ["run", "--json", file] : ["run", "--all", "--json", file];
  const r = spawnSync("node", [join(root, "compiler/src/jenny.ts"), ...args], { encoding: "utf8" });
  try {
    const j = JSON.parse(r.stdout);
    const items = (j.outcomes ?? []).map((x) => `${x.name}:${x.kind}${x.kind === "pass" ? "" : `(${String(x.detail ?? "").slice(-40)})`}`);
    return `exit ${r.status} check=${j.check} ${items.join(" ")}`;
  } catch {
    return `exit ${r.status} ${(r.stdout + r.stderr).replace(/\s+/g, " ").slice(0, 300)}`;
  }
}

const probes = readdirSync(here).filter((n) => /^h\d/.test(n)).sort();
for (const n of probes) {
  const f = target(n);
  if (!existsSync(f)) continue;
  const cols = roots.map((r) => codes(r, f));
  let line = `${n.padEnd(40)} ` + cols.map((c, i) => `[${i === 0 ? "cur" : "base"}] ${c}`).join("   ");
  if (RUN.has(n)) line += `\n${"".padEnd(41)}run: ` + roots.map((r, i) => `[${i === 0 ? "cur" : "base"}] ${run(r, f)}`).join("   ");
  console.log(line);
}
