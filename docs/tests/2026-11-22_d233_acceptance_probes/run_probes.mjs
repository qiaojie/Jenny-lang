// D233 验收留出探针运行器（只读）：node run_probes.mjs <仓库根> [输出文件]
// 对每个探针跑 `jenny.ts check`，列出诊断码与行号；标 `// run: pass` 的跑 `jenny.ts run`，
// 标 `// run: unchecked` 的跑 `jenny.ts run --unchecked`（绕过检查器看参考执行是否真的改写调用方值）。
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, existsSync, writeFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] ?? join(here, "..", "..", "..");
const outFile = process.argv[3] ?? null;
const jenny = join(root, "compiler", "src", "jenny.ts");

const cases = [];
for (const n of readdirSync(here).sort()) {
  const p = join(here, n);
  if (n.endsWith(".jn")) cases.push(p);
  else if (statSync(p).isDirectory() && existsSync(join(p, "case.jn"))) {
    cases.push(join(p, "case.jn"));
    // 配对 .jni/.jn 的实现模块单独 check（包入口 check 不进入依赖实现体）
    if (existsSync(join(p, "lib", "mod.jn"))) cases.push(join(p, "lib", "mod.jn"));
  }
}

const lines = [];
const log = (s) => { lines.push(s); console.log(s); };
const sh = (args) => {
  const r = spawnSync(process.execPath, [jenny, ...args], { encoding: "utf8", timeout: 120000 });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};

for (const f of cases) {
  const src = readFileSync(f, "utf8");
  const exp = (src.match(/^\/\/ expect: (.*)$/m) ?? [])[1] ?? "?";
  const run = (src.match(/^\/\/ run: (\w+)$/m) ?? [])[1] ?? null;
  const rel = f.slice(here.length + 1);
  const c = sh(["check", f]);
  const diags = [];
  const re = /--> ([^\n]+?):(\d+):\d+\n(?:[^\n]*\n){2}[^\n]*\[([EW]\d{4}[A-Z_]*)\] ([^\n]*)/g;
  for (const m of c.out.matchAll(re)) diags.push(`${m[1].split("/").slice(-2).join("/")}:${m[2]} ${m[3]} ${m[4]}`);
  log(`== ${rel}  expect=${exp}  check_exit=${c.code}`);
  if (diags.length === 0) log(c.code === 0 ? "   (0 诊断)" : `   (未解析到诊断)\n${c.out.split("\n").slice(0, 12).map((l) => "   | " + l).join("\n")}`);
  for (const d of diags) log(`   ${d}`);
  if (run !== null) {
    const r = sh(run === "unchecked" ? ["run", f, "--unchecked"] : ["run", f]);
    const tail = r.out.trim().split("\n").filter((l) => l.trim() !== "").slice(-4).map((l) => "   | " + l).join("\n");
    log(`   run(${run}) exit=${r.code}\n${tail}`);
  }
}
if (outFile !== null) writeFileSync(outFile, lines.join("\n") + "\n");
