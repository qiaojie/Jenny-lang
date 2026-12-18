// R2a 独立验收留出探针：逐格跑 check、jrt、C99，与期望比对；可同时给一份基线副本做对照
// 用法：node run_probes.mjs <compiler 目录> [--base=<基线 compiler 目录>] [--only=<子串,子串>] [--verbose]
// cases.jnp 每格以 `=== <编号> | <期望> | <说明>` 开头，`--- <文件名>` 分隔文件，入口 main.jn，没有则 bx.jn。
// 期望：`ok`（零诊断且双端 main 断言全过）、`fault`（零诊断且双端契约违约中止）、`E0xxx[,E0yyy]`（check 的错误码集合须恰好相等）、
// `ok-check`（只要求 check 零诊断）、`reject-or-ok`（被拒绝，或零诊断且双端通过，放行后运行出错才算不符）、`known:<台账号>`（已登记的既有问题，只公开实测）。编号以 `_jni` 结尾的从 bx.jni 入口检查。有 `--- app/main.jn` 的是跨包格：`dep/` 下的模块自动登记为 `pub`，从 `app/main.jn` 入口检查；再有 `--- base/x.jn` 时成三包链，dep 以 `b` 依赖 base；编号以 `_bare` 结尾的不写清单。每格独立目录，最多 2 路并发（`--jobs=1` 降为 1 路）。
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const opt = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = opt("only")?.split(",");
const verbose = process.argv.includes("--verbose");
const trees = [["待验", resolve(process.argv[2])], ...(opt("base") ? [["基线", resolve(opt("base"))]] : [])];
const blocks = readFileSync(opt("file") ?? join(here, "cases.jnp"), "utf8").split(/^=== /m).slice(1);
const tmp = mkdtempSync(join(tmpdir(), "r2aacc-"));
const run = (comp, args) => new Promise((res) => {
  const p = spawn("node", [join(comp, "src/jenny.ts"), ...args], { timeout: 180000 });
  let out = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => res({ code, out }));
});
const jobs = [];
for (const b of blocks) {
  const nl = b.indexOf("\n");
  const [id, want, desc] = b.slice(0, nl).split("|").map((s) => s.trim());
  if (only !== undefined && !only.some((o) => id.startsWith(o))) continue;
  for (const [label, comp] of trees) jobs.push({ id, want, desc, label, comp, body: b.slice(nl + 1) });
}
const one = async (j) => {
  const dir = join(tmp, `${j.label}_${j.id}`);
  mkdirSync(dir, { recursive: true });
  const xpkg = j.body.includes("--- app/main.jn\n");
  if (xpkg) {
    const mods = [...new Set([...j.body.matchAll(/^--- dep\/(\w+)\.jni?$/gm)].map((m) => m[1]))];
    mkdirSync(join(dir, "dep")); mkdirSync(join(dir, "app"));
    const tomlOf = (name, ms, tail) => `[package]\nname = "${name}"\nversion = "0.1.0"\nallow_effects = ["IO"]\n\n[modules]\n${ms.map((m) => `${m} = { path = "${m}.jn", vis = "pub" }\n`).join("")}${tail}`;
    const bmods = [...new Set([...j.body.matchAll(/^--- base\/(\w+)\.jni?$/gm)].map((m) => m[1]))];
    if (bmods.length > 0) { mkdirSync(join(dir, "base")); writeFileSync(join(dir, "base/Tapestry.toml"), tomlOf("base", bmods, "")); }
    writeFileSync(join(dir, "dep/Tapestry.toml"), tomlOf("dep", mods, bmods.length > 0 ? `\n[dependencies]\nb = { path = "../base" }\n` : ""));
    writeFileSync(join(dir, "app/Tapestry.toml"), `[package]\nname = "app"\nversion = "0.1.0"\nallow_effects = ["IO"]\n\n[dependencies]\nd = { path = "../dep" }\n`);
  } else if (!j.id.endsWith("_bare")) writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\nallow_effects = ["IO"]\n`);
  for (const part of j.body.split(/^--- /m).slice(1)) {
    const k = part.indexOf("\n");
    writeFileSync(join(dir, part.slice(0, k).trim()), part.slice(k + 1));
  }
  const entry = xpkg ? join(dir, "app/main.jn") : join(dir, j.id.endsWith("_jni") ? "bx.jni" : j.body.includes("--- main.jn\n") ? "main.jn" : "bx.jn");
  const chk = await run(j.comp, ["check", entry]);
  j.codes = [...new Set((chk.out.match(/\bE\d{4}/g) ?? []))].sort().join(",");
  j.chk = chk; j.jrt = j.c99 = "-"; j.o1 = j.o2 = "";
  if (chk.code === 0 && j.want !== "ok-check") {
    const a = await run(j.comp, ["run", entry, "--fn", "main"]);
    const c = await run(j.comp, ["run", entry, "--backend=c99", "--fn", "main"]);
    j.jrt = a.code === 0 ? "ok" : "FAIL"; j.c99 = c.code === 0 ? "ok" : "FAIL"; j.o1 = a.out; j.o2 = c.out;
  }
  j.good = j.want.startsWith("known:") ? true
    : j.want === "ok-check" ? chk.code === 0
    : j.want === "reject-or-ok" ? chk.code !== 0 || (j.jrt === "ok" && j.c99 === "ok")
    : j.want === "ok" ? chk.code === 0 && j.jrt === "ok" && j.c99 === "ok"
    : j.want === "fault" ? chk.code === 0 && j.jrt === "FAIL" && /requires|ensures|CONTRACT|契约/i.test(j.o1) && j.c99 === "FAIL" && /CONTRACT_VIOLATION/.test(j.o2)
    : chk.code !== 0 && j.codes === j.want;
};
let next = 0;
const worker = async () => { while (next < jobs.length) await one(jobs[next++]); };
await Promise.all(Array.from({ length: Math.min(2, Number(opt("jobs") ?? 2)) }, worker));
let bad = 0;
for (const j of jobs) {
  if (!j.good && j.label === "待验") bad++;
  const st = j.want.startsWith("known:") ? "KNOWN" : j.good ? "PASS" : "FAIL";
  console.log(`${st} [${j.label}] ${j.id} want=${j.want} check=${j.chk.code === 0 ? "0 诊断" : j.codes || `exit ${j.chk.code}`} jrt=${j.jrt} c99=${j.c99}${j.label === "待验" ? ` — ${j.desc}` : ""}`);
  if (verbose || (!j.good && j.label === "待验")) {
    if (j.chk.code !== 0) console.log(j.chk.out.split("\n").filter((l) => /E\d{4}|error|内部/.test(l)).slice(0, 8).map((l) => "    " + l.slice(0, 260)).join("\n"));
    if (j.jrt === "FAIL") console.log("    jrt: " + j.o1.split("\n").slice(0, 5).join("\n    "));
    if (j.c99 === "FAIL") console.log("    c99: " + j.o2.split("\n").slice(0, 5).join("\n    "));
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`合计 ${jobs.filter((j) => j.label === "待验").length} 格，待验侧不符 ${bad}`);
process.exit(bad > 0 ? 1 : 0);
