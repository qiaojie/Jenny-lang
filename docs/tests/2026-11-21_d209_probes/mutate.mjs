// D209 撤回变异脚本（验收线，2026-11-21）。在 os.tmpdir() 的导出副本拷贝上改一处，跑 type_tests 与留出探针，测完删除。不改被验源码。
// 用法：node docs/tests/2026-11-21_d209_probes/mutate.mjs <导出副本根目录> <变异编号 M1..M6>
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = process.argv[2];
const id = process.argv[3];
const B = "compiler/src/verify/decl_check/bounds.ts";
const R = "compiler/src/verify/decl_check/decl_rules.ts";
const MUT = {
  M1: [R, "satisfiesTrait(dc, boundTy, trB.key, implBounds, 0, implSets)", "satisfiesTrait(dc, boundTy, trB.key, implBounds)"],
  M2: [B, "satisfiesTrait(dc, arg, tr.key, curBounds, 0, curSets)", "satisfiesTrait(dc, arg, tr.key, curBounds)"],
  M3: [B, "satisfiesTrait(dc, arg, b, tpBounds, depth + 1, tpSets)", "satisfiesTrait(dc, arg, b, tpBounds, depth + 1)"],
  M4: [B, "satisfiesCandidateSet(dc, aE, reqSet, tpSets)", "satisfiesCandidateSet(dc, aE, reqSet, new Map())"],
  M5: [B, "satisfiesTrait(dc, aE, tr.key, tpBounds, depth + 1, tpSets)", "satisfiesTrait(dc, aE, tr.key, tpBounds, depth + 1)"],
  M7: [R, "typeParamSets: extractCandidateSets(dc, d.typeParams, new Map(), false),\n          constParams: nextConstParams,", "typeParamSets: new Map(),\n          constParams: nextConstParams,"],
  M9: [R, "typeParamSets: extractCandidateSets(dc, d.typeParams, outerTypeParamSets, false),", "typeParamSets: new Map(),"],
  M8: ["compiler/src/verify/decl_check/check.ts", "typeParamSets: saved.typeParamSets,", "typeParamSets: new Map(),"],
  M6: [B,"implBoundsOk(dc, e, theta, tpBounds, depth, tpSets))", "implBoundsOk(dc, e, theta, tpBounds, depth))"],
};
const m = MUT[id];
if (!m) { console.error("未知变异", id); process.exit(2); }
const tmp = mkdtempSync(join(tmpdir(), "d209_mut_"));
try {
  cpSync(root, tmp, { recursive: true, filter: (s) => !s.includes("node_modules") && !s.includes("/.git") });
  symlinkSync(join(root, "compiler/node_modules"), join(tmp, "compiler/node_modules"));
  const f = join(tmp, m[0]);
  const src = readFileSync(f, "utf8");
  const n = src.split(m[1]).length - 1;
  if (n !== 1) { console.error(`${id}: 目标串出现 ${n} 次（须恰 1 次）`); process.exit(2); }
  writeFileSync(f, src.replace(m[1], m[2]));
  console.log(`${id}: ${m[0]}\n  - ${m[1]}\n  + ${m[2]}`);
  const t = spawnSync("node", ["tests/sema/type_tests.ts"], { cwd: join(tmp, "compiler"), encoding: "utf8", timeout: 300000 });
  const tl = (t.stdout + t.stderr).split("\n").filter((l) => /^ok \d+|AssertionError|期望|实际|T2\d|passed|Error/.test(l));
  console.log(`type_tests 退出码 ${t.status}；相关输出尾部：`);
  console.log(tl.slice(-8).join("\n"));
  const p = spawnSync("node", [join(root, "docs/tests/2026-11-21_d209_probes/run_probes.mjs"), join(tmp, "compiler"), join(root, "docs/tests/2026-11-21_d209_probes")], { encoding: "utf8", timeout: 580000 });
  console.log("留出探针不符项：");
  console.log((p.stdout.split("\n").filter((l) => /^FAIL|^共 /.test(l)).join("\n")));
  if (process.argv[4] === "regress") {
    // 第三个参数 regress：在变异副本上再跑一遍 regress.ts（语料红格能证明语料是否锁住该分支）
    const g = spawnSync("node", ["tools/regress.ts"], { cwd: join(tmp, "compiler"), encoding: "utf8", timeout: 590000 });
    const gl = (g.stdout + g.stderr).split("\n").filter((l) => /FAIL|✗|红|不符|失败|通过|E0515|passed|\d+ ?\/ ?\d+/.test(l));
    console.log(`regress 退出码 ${g.status}；相关输出：`);
    console.log(gl.slice(-25).join("\n"));
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
