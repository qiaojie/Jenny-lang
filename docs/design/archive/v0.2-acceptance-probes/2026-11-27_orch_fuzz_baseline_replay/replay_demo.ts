// A-gate 真实重放演示（T-20261127-orch-fuzz-baseline-replay，完成标准 3）
//
// 用法：node docs/tests/2026-11-27_orch_fuzz_baseline_replay/replay_demo.ts <基线树> <待验树> <fuzz --out 目录>
//   直接调用编排器的 triageFuzzDefects()（与 doAccepting 同一入口），runner 只实现 runCommand（bash -c，cwd = 树根）。
//   <fuzz --out 目录> 里须有 fuzz.ts 写出的 defects.json；用 --file 探针时先用 make_manifest 模式生成：
//   node replay_demo.ts --make-manifest <out 目录> <kind> <a.jn> [<b.jn> ...]
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { renderTriage, triageFuzzDefects } from "../../../tools/orchestrator/gates.ts";

const argv = process.argv.slice(2);
if (argv[0] === "--make-manifest") {
  const [, out, kind, ...files] = argv;
  mkdirSync(out!, { recursive: true });
  const defects = files.map((f) => ({ id: basename(f), kind, unit: "probe/" + basename(f), desc: "探针", detail: "", main: basename(f), files: [{ name: basename(f), text: readFileSync(f, "utf8") }] }));
  writeFileSync(out + "/defects.json", JSON.stringify({ schema: 1, seed: 0, defects }, null, 2) + "\n");
  console.log("写出清单 " + out + "/defects.json（" + defects.length + " 条）");
  process.exit(0);
}
const [baseDir, exportDir, defectsDir] = argv.map((p) => resolve(p));
const m = JSON.parse(readFileSync(defectsDir + "/defects.json", "utf8")) as { defects: { kind: string }[] };
const runner = {
  async runCommand(cwd: string, cmd: string, timeoutSec: number) {
    const r = spawnSync("bash", ["-c", cmd], { cwd, encoding: "utf8", timeout: timeoutSec * 1000, maxBuffer: 1 << 28 });
    return { code: r.status ?? 124, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  },
} as never;
const tr = await triageFuzzDefects({ runner, repoRoot: process.cwd() }, {
  exportDir: exportDir!, baseDir: baseDir!, defectsDir: defectsDir!, timeoutSec: 600,
  expected: { memory: m.defects.filter((d) => d.kind === "memory").length, type: m.defects.filter((d) => d.kind === "type").length },
});
console.log(renderTriage(tr));
console.log("outcome = " + tr.outcome);
