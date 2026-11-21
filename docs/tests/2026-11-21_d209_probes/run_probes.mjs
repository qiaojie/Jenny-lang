// D209 验收探针运行器（claude-acceptance，2026-11-21）。
// 用法：node docs/tests/2026-11-21_d209_probes/run_probes.mjs <compiler 目录> [探针目录]
// 单文件探针 single.cases 与包目录 pkg_*/（含 expect.txt 首行期望 + case.jn）逐条走 `jenny check --ai-json`，
// 比对期望：ACCEPT / REJECT <码> [条数]。不改任何被测源文件；临时文件写在 os.tmpdir()。
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = resolve(process.argv[2] ?? join(here, "../../../compiler"));
const probeDir = resolve(process.argv[3] ?? here);

function run(file) {
  const r = spawnSync("node", ["src/jenny.ts", "check", file, "--ai-json"], { cwd: compilerDir, encoding: "utf8", timeout: 60000 });
  try {
    const j = JSON.parse(r.stdout);
    const ds = [...(j.fenceDiagnostics ?? []), ...j.segments.flatMap((x) => x.diagnostics), ...(j.pairedDiagnostics ?? [])];
    return { ok: true, codes: ds.map((d) => d.code.split("_")[0]), raw: ds.map((d) => d.code + "@" + d.span.startLine) };
  } catch {
    return { ok: false, codes: [], raw: ["CRASH " + (r.stderr || "").slice(0, 120)] };
  }
}

function judge(expect, res) {
  if (!res.ok) return false;
  const m = expect.trim().match(/^(ACCEPT|REJECT)(?:\s+(E\d+))?(?:\s+(\d+))?/);
  if (!m) return false;
  if (m[1] === "ACCEPT") return res.codes.length === 0;
  if (res.codes.length === 0) return false;
  if (m[2] && !res.codes.includes(m[2])) return false;
  // 第三项 = 带该码的“不同行数”（同一调用点可能由实参类型检查与泛型调用检查各报一条，同行不重复计）
  if (m[2] && m[3]) {
    const lines = new Set(res.raw.filter((r) => r.startsWith(m[2])).map((r) => r.split("@")[1]));
    if (lines.size !== Number(m[3])) return false;
  }
  return true;
}

const tmp = mkdtempSync(join(tmpdir(), "d209_probe_"));
let bad = 0, total = 0;
try {
  const text = readFileSync(join(probeDir, "single.cases"), "utf8");
  const pre = (text.match(/\/\/@ PRE\n([\s\S]*?)\/\/@ END/) ?? [, ""])[1];
  const body = text.slice(text.indexOf("//@ END") + 7);
  const parts = body.split(/^\/\/# /m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf("\n");
    const head = p.slice(0, nl).split("|").map((s) => s.trim());
    const [id, expect, note] = [head[0], head[1], head.slice(2).join("|")];
    const src = pre + p.slice(nl + 1);
    const f = join(tmp, id + ".jn");
    writeFileSync(f, src);
    const res = run(f);
    const pass = judge(expect, res);
    total++;
    if (!pass) bad++;
    console.log(`${pass ? "ok  " : "FAIL"} ${id} 期望[${expect}] 实得[${res.raw.join(", ") || "ACCEPT"}] ${note}`);
  }
  for (const d of readdirSync(probeDir).filter((n) => n.startsWith("pkg_")).sort()) {
    const dir = join(probeDir, d);
    const expect = readFileSync(join(dir, "expect.txt"), "utf8").split("\n")[0];
    const res = run(join(dir, "case.jn"));
    const pass = judge(expect, res);
    total++;
    if (!pass) bad++;
    console.log(`${pass ? "ok  " : "FAIL"} ${d} 期望[${expect}] 实得[${res.raw.join(", ") || "ACCEPT"}]`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n共 ${total} 条，不符 ${bad} 条`);
process.exit(bad ? 1 : 0);
