// D236 独立验收撤回变异（claude-acceptance，2026-11-24，验收对象 33945f63）
// 用法：node docs/tests/2026-11-24_d236_acceptance_probes/mutations.mjs [刀号前缀]
// 在 os.tmpdir() 复制本副本（跳过 node_modules / .jenny-cache，再单独软链 node_modules），每刀只改一处，
// 跑全量规范语料（spec_corpus.ts）、flow_summary_tests 与本目录 run_probes.mjs，改完即复原，最后删除临时目录。
import { cpSync, symlinkSync, realpathSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../..");
const only = process.argv[2];
const TY = "compiler/src/verify/borrow_cfg/types.ts";
const BU = "compiler/src/verify/borrow_cfg/build.ts";
const OC = "compiler/src/verify/ownership_checker.ts";
const muts = [
  ["A0", "基准（不改）", TY, null, null],
  ["A1", "retMayBeView 恒为 effRet !== null（撤 isView 守卫）", TY, "const retMayBeView = effRet !== null && isView(model, effRet, viewTp);", "const retMayBeView = effRet !== null;"],
  ["A2", "tpBounds 命中时 substEnv 改回空表", TY, 'return { sig: bSig, builtin: null, substEnv: new Map([["Self", autoDeref(rt)]]) };', "return { sig: bSig, builtin: null, substEnv: new Map() };"],
  ["A3", "boundMethodSig（T.assoc 关联函数）substEnv 改回空表", TY, 'if (bs !== null) return { sig: bs, builtin: null, substEnv: new Map([["Self", name(owner)]]) };', "if (bs !== null) return { sig: bs, builtin: null, substEnv: new Map() };"],
  ["A4", "TraitDecl 的 Self 哨兵改回 trait 名", BU, '{ kind: "name", name: "Self", args: [] }, null, false, tab, null, "trait", null, item.typeParams);', '{ kind: "name", name: U(mod, item.name), args: [] }, null, false, tab, null, "trait", null, item.typeParams);'],
  ["A5", "callApply 不传 recvTy", OC, "const recvTy = recv !== null ? this.tyOf(recv) : null;", "const recvTy = null;"],
  ["A6", "FlowContract 不发 env 边（hasEnv 恒 false）", OC, "hasEnv: closureTy !== null,", "hasEnv: false,"],
  ["A7", "栈 TypeDyn 不保留 trait 泛型实参", BU, 'return { kind: "name", name: t.mode === "mut" ? "mutdyn" : "dyn", args: [{ kind: "name", name: nomName(t.target), args: targs }] };', 'return { kind: "name", name: t.mode === "mut" ? "mutdyn" : "dyn", args: [{ kind: "name", name: nomName(t.target), args: [] }] };'],
  ["A8", "mapTok(in) 对 substEnv 代换后的形参类型改回未代换 p.ty", OC, "p !== undefined && p.ty !== null && hit !== null && hit.substEnv.size > 0 ? subst(p.ty, hit.substEnv) : (p?.ty ?? null);", "p?.ty ?? null;"],
];
const tmp = mkdtempSync(join(tmpdir(), "d236_mut_"));
try {
  cpSync(src, tmp, { recursive: true, filter: (p) => !p.endsWith("node_modules") && !p.endsWith(".jenny-cache") });
  symlinkSync(realpathSync(join(src, "compiler/node_modules")), join(tmp, "compiler/node_modules"));
  for (const [id, label, file, from, to] of muts) {
    if (only !== undefined && !id.startsWith(only)) continue;
    const path = join(tmp, file);
    const orig = readFileSync(path, "utf8");
    if (from !== null) {
      const n = orig.split(from).length - 1;
      if (n !== 1) { console.log(`${id} 变异锚点出现 ${n} 次，跳过`); continue; }
      writeFileSync(path, orig.replace(from, to));
    }
    try {
      const sc = spawnSync(process.execPath, ["tools/spec_corpus.ts"], { cwd: join(tmp, "compiler"), encoding: "utf8", maxBuffer: 64 << 20 });
      const out = sc.stdout + sc.stderr;
      const summary = (out.match(/共 \d+ 条：run \d+\/\d+ 通过[^\n]*/) ?? ["(无汇总)"])[0];
      const fails = [...new Set([...out.matchAll(/^\s*[✗✘×]\s*(\S+)/gm)].map((m) => m[1]))];
      const fs = spawnSync(process.execPath, ["tests/sema/flow_summary_tests.ts"], { cwd: join(tmp, "compiler"), encoding: "utf8" });
      const fsFails = [...(fs.stdout + fs.stderr).matchAll(/(?:FAIL|✗)\s*(T\d+)/g)].map((m) => m[1]);
      const pr = spawnSync(process.execPath, [join(tmp, "docs/tests/2026-11-24_d236_acceptance_probes/run_probes.mjs"), tmp], { encoding: "utf8" });
      const prDiff = [...pr.stdout.matchAll(/^DIFF (\S+)/gm)].map((m) => m[1]);
      console.log(`${id} ${label}\n   语料：${summary}\n   语料红：${fails.join(" ") || "无"}\n   flow_summary_tests 红：${fsFails.join(" ") || "无"}（exit=${fs.status}）\n   留出探针 DIFF：${prDiff.join(" ") || "无"}`);
      if (fails.length === 0 && sc.status !== 0) console.log(out.split("\n").filter((l) => /未通过|失败|FAIL|不符/.test(l)).slice(0, 20).join("\n"));
    } finally {
      writeFileSync(path, orig);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
