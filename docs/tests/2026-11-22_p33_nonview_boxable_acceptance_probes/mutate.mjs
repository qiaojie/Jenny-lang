// P-33 / D231 验收线撤回变异（claude-acceptance，2026-11-22）
// 用法：node mutate.mjs <导出副本根目录（会被临时改写后恢复，必须是 /tmp 下的拷贝）> [只跑的刀号]
// 每刀只改一处：应用 → 跑全量规范语料（spec_corpus.ts）+ 谓词单测 + 本目录留出探针 → 恢复原文。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2];
const only = process.argv[3];
if (!root || !root.startsWith("/tmp/")) { console.error("root must be a /tmp copy"); process.exit(2); }

const M = [
  { id: "M1", desc: "boxableType 不再拒可空内层（撤回 Boxable 的 ¬IsNullable 分支）",
    file: "compiler/src/verify/predicates.ts",
    from: `if (cur.kind === "TypeRef" || cur.kind === "TypeNullable" || cur.kind === "TypeResult") return NO;`,
    to: `if (cur.kind === "TypeRef" || cur.kind === "TypeResult") return NO;` },
  { id: "M2", desc: "checkTraitImpl 不再校验用户 trait 的标记超 trait（impl Rep for X）",
    file: "compiler/src/verify/decl_check/decl_rules.ts",
    from: `for (const sup of expandTraitSupertraits(tr, idx.boundAliasCtx).traits) {`,
    to: `for (const sup of ([] as { key: string }[])) {` },
  { id: "M3", desc: "Q5：撤回 dyn <自动标记> 的 E0343 拦截",
    file: "compiler/src/verify/decl_check/bounds.ts",
    from: `if (inDynTarget && t.path.length === 1 && AUTO_MARKER_TRAITS.has(head)) {`,
    to: `if (false && inDynTarget && t.path.length === 1 && AUTO_MARKER_TRAITS.has(head)) {` },
  { id: "M4", desc: "D231：撤回类型集逐候选并入自动标记（buildMarkerPredIx 只看显式约束）",
    file: "compiler/src/verify/decl_check/bounds.ts",
    from: `  for (const [k, cands] of tpSets) {\n    if (cands.size === 0) continue;\n    const cts = candTypes(cands);`,
    to: `  for (const [k, cands] of new Map<string, CandSet>()) {\n    if (cands.size === 0) continue;\n    const cts = candTypes(cands);` },
  { id: "M5", desc: "D231：撤回 classifyStorage 的 param_unknown（无约束形参回到旧的 unique）",
    file: "compiler/src/verify/predicates.ts",
    from: `        if (b.has("UniqueMove")) return "unique";\n        return "param_unknown";`,
    to: `        if (b.has("UniqueMove")) return "unique";\n        return "unique";` },
  { id: "M6", desc: "Self 收紧：trait 体内 Self 一律满足自动标记（撤回补充 #3）",
    file: "compiler/src/verify/decl_check/bounds.ts",
    from: `        return tpBounds.has("Self") ? tpBounds.get("Self")!.has(traitName) : true;`,
    to: `        return true;` },
];

const run = (args, cwd) => {
  const r = spawnSync("node", args, { cwd, encoding: "utf8", maxBuffer: 64 << 20 });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};

for (const m of M) {
  if (only && m.id !== only) continue;
  const f = path.join(root, m.file);
  const orig = fs.readFileSync(f, "utf8");
  const n = orig.split(m.from).length - 1;
  if (n !== 1) { console.log(`## ${m.id} 锚点命中 ${n} 次，跳过`); continue; }
  fs.writeFileSync(f, orig.replace(m.from, m.to));
  try {
    const sc = run([path.join(root, "compiler/tools/spec_corpus.ts")], path.join(root, "compiler"));
    const failRows = sc.out.split("\n").filter((l) => /^\| [EW]\d{4}-/.test(l));
    const summary = sc.out.split("\n").filter((l) => l.startsWith("共 ")).join(" ");
    const pr = run([path.join(root, "compiler/tests/predicates/run_tests.ts")], path.join(root, "compiler"));
    const prLine = pr.out.split("\n").filter((l) => /通过|失败|passed|failed/.test(l)).slice(-1)[0] ?? "";
    const outDir = `/tmp/p33_mut_probe_${m.id}`;
    const hp = run([path.join(here, "run_probes.mjs"), path.join(root, "compiler/src/jenny.ts"), outDir]);
    const probeBad = hp.out.split("\n").filter((l) => /\| (MISS|FALSE-REJECT|DIFF|RUN-FAIL) \|$/.test(l)).map((l) => l.split("|")[1].trim() + ":" + l.split("|").slice(-2, -1)[0].trim());
    console.log(`## ${m.id} ${m.desc}`);
    console.log(`- spec_corpus 退出码 ${sc.code}；${summary}`);
    console.log(`- 语料失败行：${failRows.length ? failRows.map((l) => l.split("|")[1].trim() + "(" + l.split("|")[5].trim() + "→" + l.split("|")[6].trim() + ")").join("；") : "无"}`);
    console.log(`- predicates/run_tests 退出码 ${pr.code}：${prLine.trim()}`);
    console.log(`- 留出探针非 OK：${probeBad.join("，") || "无"}`);
    fs.rmSync(outDir, { recursive: true, force: true });
  } finally {
    fs.writeFileSync(f, orig);
  }
}
