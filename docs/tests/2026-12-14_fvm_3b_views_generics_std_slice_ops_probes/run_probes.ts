// 留出探针运行器：node run_probes.ts <jenny.ts 路径> <探针目录> [--only=H01,H02]
// 每个探针为 Hxx_*.jn（单文件）或 Hxx_*/main.jn（多文件目录）。
// 头注释：
//   // BITS: 64,32           （默认 64）
//   // EXPECT <fn> <status> [goal=<kind>]   status ∈ verified|falsified|unsupported|absent|!verified（falsified 或 unsupported 均可，即“绝不证毕”）
//   // EXPECT_TOP <status>   顶层 report.status
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const [jenny, dir, ...rest] = process.argv.slice(2);
const only = rest.find((a) => a.startsWith("--only="))?.slice(7).split(",") ?? null;
let pass = 0, fail = 0;
const fails: string[] = [];
for (const ent of readdirSync(dir).sort()) {
  if (!/^H\d+/.test(ent)) continue;
  const id = ent.split("_")[0]!;
  if (only && !only.includes(id)) continue;
  const p = join(dir, ent);
  const entry = statSync(p).isDirectory() ? (["main.jn", "src/main.jn", "vpair.jn"].map((f) => join(p, f)).find((f) => { try { statSync(f); return true; } catch { return false; } }) ?? join(p, "main.jn")) : p;
  if (!entry.endsWith(".jn")) continue;
  const src = readFileSync(entry, "utf8");
  const bits = (src.match(/^\/\/ BITS: (.*)$/m)?.[1] ?? "64").split(",").map((s) => s.trim());
  const exps = [...src.matchAll(/^\/\/ EXPECT (\S+) (\S+)(?: goal=(\S+))?$/gm)].map((m) => ({ fn: m[1]!, st: m[2]!, goal: m[3] }));
  const top = src.match(/^\/\/ EXPECT_TOP (\S+)$/m)?.[1];
  for (const b of bits) {
    let out = "";
    try {
      out = execFileSync(process.execPath, [jenny, "verify", entry, "--json", `--target-bits=${b}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) { out = (e as { stdout?: string }).stdout ?? ""; }
    let rep: any = null;
    try { rep = JSON.parse(out); } catch { rep = null; }
    const problems: string[] = [];
    if (rep === null) problems.push("无 JSON 输出");
    else {
      if (top && rep.status !== top) problems.push(`顶层 ${rep.status} ≠ ${top} ${JSON.stringify(rep.errors?.map((x: any) => x.message))}`);
      for (const e of exps) {
        const f = (rep.functions ?? []).find((x: any) => x.name === e.fn);
        if (e.st === "absent") { if (f) problems.push(`${e.fn} 不应出现`); continue; }
        if (!f) { problems.push(`${e.fn} 未出现（顶层 ${rep.status}: ${JSON.stringify(rep.errors?.map((x: any) => x.message))}）`); continue; }
        if (e.st === "!verified" ? f.status === "verified" || (f.status !== "falsified" && f.status !== "unsupported") : f.status !== e.st) {
          const fg = (f.goals ?? []).filter((g: any) => g.status !== "verified").map((g: any) => `${g.kind}:${g.status}@${g.span?.startLine}`);
          problems.push(`${e.fn} ${f.status} ≠ ${e.st} ${fg.join(" ")} ${JSON.stringify((f.errors ?? []).map((x: any) => x.message))}`);
        }
        if (e.goal && f.status === "falsified" && !(f.goals ?? []).some((g: any) => g.kind === e.goal && g.status === "falsified")) problems.push(`${e.fn} 缺 falsified ${e.goal}；实际 ${(f.goals ?? []).filter((g: any) => g.status !== "verified").map((g: any) => g.kind).join(",")}`);
      }
    }
    const tag = `${ent}@${b}`;
    if (problems.length === 0) { pass++; console.log(`  ✓ ${tag}`); }
    else { fail++; fails.push(tag); console.log(`  ✗ ${tag}: ${problems.join(" | ")}`); }
  }
}
console.log(`[留出探针] 通过 ${pass}，失败 ${fail}${fails.length ? "：" + fails.join(", ") : ""}`);
process.exit(fail === 0 ? 0 : 1);
