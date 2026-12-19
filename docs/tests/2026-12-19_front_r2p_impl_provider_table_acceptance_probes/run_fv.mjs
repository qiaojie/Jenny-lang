// R2p 独立验收 fv 反例：K 的 == 恒为 false，嵌套同头泛型里的自动相等不得被证为 true
// 用法：node run_fv.mjs <compiler 目录> [<基线 compiler 目录>]
// 期望：f1～f4 均为 FV_UNSUPPORTED_CONSTRUCT，f5（无用户 ==）证毕；main 在 jrt 报 CONTRACT_VIOLATION（说明 f1 的后置条件确实不成立）
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const src = join(dirname(fileURLToPath(import.meta.url)), "fv.jnp");
const lines = readFileSync(src, "utf8").split("\n");
const tmp = mkdtempSync(join(tmpdir(), "r2pfv-"));
const file = join(tmp, "fv.jn");
copyFileSync(src, file);
let bad = 0;
for (const [i, dir] of process.argv.slice(2).entries()) {
  const jenny = (...a) => { const r = spawnSync("node", [join(resolve(dir), "src/jenny.ts"), ...a], { encoding: "utf8", timeout: 180000 }); return r.stdout + r.stderr; };
  const v = jenny("verify", file), r = jenny("run", file, "--fn", "main");
  const got = {};
  for (const m of v.matchAll(/✓ app\.fv:(f\d)/g)) got[m[1]] = "证毕";
  for (const m of v.matchAll(/FV_UNSUPPORTED_CONSTRUCT\] \S+:(\d+):\d+/g)) {
    let k = Number(m[1]); while (k > 0 && !/^fn f\d/.test(lines[k - 1])) k--;
    got[lines[k - 1]?.slice(3, 5) ?? `行${m[1]}`] = "不支持";
  }
  const ok = ["f1", "f2", "f3", "f4"].every((f) => got[f] === "不支持") && got.f5 === "证毕" && r.includes("CONTRACT_VIOLATION");
  if (!ok && i === 0) bad++;
  console.log(`${ok ? "PASS" : "FAIL"} [${i === 0 ? "待验" : "基线"}] ${["f1", "f2", "f3", "f4", "f5"].map((f) => `${f}=${got[f] ?? "无结论"}`).join(" ")} | jrt main ${r.includes("CONTRACT_VIOLATION") ? "CONTRACT_VIOLATION" : "未违约"}`);
}
rmSync(tmp, { recursive: true, force: true });
process.exitCode = bad === 0 ? 0 : 1;
