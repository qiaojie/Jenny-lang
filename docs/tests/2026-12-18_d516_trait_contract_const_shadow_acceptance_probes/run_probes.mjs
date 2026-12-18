// D516 独立验收留出探针（复用 D496 runner）：逐格跑 check、jrt、C99，并与期望比对
// 用法：node run_probes.mjs <compiler 目录> [--only=<子串>] [--verbose]
// cases.jnp 里每格以 `=== <编号> | <期望> | <说明>` 开头；期望为 `ok`（零诊断且双端 main 断言全过）、
// `fault`（零诊断且双端都因契约违约中止）、`E0xxx`（check 必报该码）或 `known:<说明>`（已登记的既有问题，只公开实测、不计失败）。
// 包形态用 `--- <文件名>` 分隔多个文件，入口为 main.jn，没有 main.jn 时为 bx.jn。
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const comp = resolve(process.argv[2]);
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const verbose = process.argv.includes("--verbose");
const srcFile = process.argv.find((a) => a.startsWith("--file="))?.slice(7) ?? join(here, "cases.jnp");
const blocks = readFileSync(srcFile, "utf8").split(/^=== /m).slice(1);
const tmp = mkdtempSync(join(tmpdir(), "d516acc-"));
const run = (args) => {
  const r = spawnSync("node", [join(comp, "src/jenny.ts"), ...args], { encoding: "utf8", timeout: 120000 });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
let bad = 0;
let n = 0;
for (const b of blocks) {
  const nl = b.indexOf("\n");
  const [id, want, desc] = b.slice(0, nl).split("|").map((s) => s.trim());
  if (only !== undefined && !id.includes(only)) continue;
  n++;
  const body = b.slice(nl + 1);
  const dir = join(tmp, id);
  mkdirSync(dir, { recursive: true });
  let entry;
  if (body.startsWith("--- ")) {
    writeFileSync(join(dir, "Tapestry.toml"), `[package]\nname = "pk"\nversion = "0.1.0"\n`);
    for (const part of body.split(/^--- /m).slice(1)) {
      const k = part.indexOf("\n");
      writeFileSync(join(dir, part.slice(0, k).trim()), part.slice(k + 1));
    }
    entry = join(dir, body.includes("--- main.jn") ? "main.jn" : "bx.jn");
  } else {
    entry = join(dir, `${id}.jn`);
    writeFileSync(entry, body);
  }
  const chk = run(["check", entry]);
  const codes = [...new Set(chk.out.match(/E0\d{3}/g) ?? [])].sort();
  let jrt = "-", c99 = "-", o1 = "", o2 = "";
  if (chk.code === 0) {
    const a = run(["run", entry, "--fn", "main"]);
    const c = run(["run", entry, "--backend=c99", "--fn", "main"]);
    jrt = a.code === 0 ? "ok" : "FAIL";
    c99 = c.code === 0 ? "ok" : "FAIL";
    o1 = a.out; o2 = c.out;
  }
  const good = want.startsWith("known:") ? true : want === "ok" ? chk.code === 0 && jrt === "ok" && c99 === "ok" : want === "fault" ? chk.code === 0 && /pre|requires|CONTRACT|契约/i.test(o1) && jrt === "FAIL" && /CONTRACT_VIOLATION|requires/.test(o2) && !/assertion failed|C_COMPILE|失败关闭/.test(o2) : codes.includes(want);
  if (!good) bad++;
  const st = want.startsWith("known:") ? "KNOWN" : good ? "PASS" : "FAIL";
  console.log(`${st} ${id} want=${want} check=${chk.code === 0 ? "0 诊断" : codes.join(",") || `exit ${chk.code}`} jrt=${jrt} c99=${c99} — ${desc}`);
  if (verbose || !good) {
    if (chk.code !== 0) console.log(chk.out.split("\n").slice(0, 14).map((l) => "    " + l).join("\n"));
    if (jrt === "FAIL") console.log("    jrt: " + o1.split("\n").slice(0, 8).join("\n    "));
    if (c99 === "FAIL") console.log("    c99: " + o2.split("\n").slice(0, 8).join("\n    "));
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`合计 ${n} 格，不符 ${bad}`);
process.exit(bad > 0 ? 1 : 0);
