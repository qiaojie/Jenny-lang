// 用法：node check_p42.ts <jenny.ts> <file.jn> <bits>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const [jenny, file, bits] = process.argv.slice(2);
const exp: { name: string; expect: string }[] = JSON.parse(readFileSync(file + ".expect.json", "utf8"));
let out = "";
const { spawnSync } = await import("node:child_process"); { const fs = await import("node:fs"); const fd = fs.openSync(file + ".out.json", "w"); spawnSync(process.execPath, [jenny!, "verify", file!, "--json", `--target-bits=${bits}`], { stdio: ["ignore", fd, "pipe"], maxBuffer: 1 << 30 }); fs.closeSync(fd); out = fs.readFileSync(file + ".out.json", "utf8"); }
const rep = JSON.parse(out);
const byName = new Map((rep.functions as any[]).map((f) => [f.name, f]));
let ok = 0; const bad: string[] = [];
for (const e of exp) {
  const f = byName.get(e.name);
  const st = f ? f.status : "missing";
  if (st === e.expect) ok++; else bad.push(`${e.name}: ${st} (期望 ${e.expect}) ${f ? JSON.stringify((f.errors ?? []).map((x: any) => x.message)) : ""}`);
}
console.log(`[P-42 差分 ${file} @${bits}] 一致 ${ok}/${exp.length}；顶层 ${rep.status}；错误 ${JSON.stringify((rep.errors ?? []).slice(0, 3).map((x: any) => x.message))}`);
for (const b of bad.slice(0, 80)) console.log("  ✗ " + b);
if (bad.length > 80) console.log(`  …另 ${bad.length - 80} 条`);
process.exit(bad.length === 0 ? 0 : 1);
