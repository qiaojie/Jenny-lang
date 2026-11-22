// D233 验收撤回变异：node mutate.mjs <导出根>
// 每刀单独把 compiler/src 与 library 复制到 /tmp/d233_mut_XXXX，只改 ownership_checker.ts 一处，
// 对比原编译器与变异编译器在指定语料 / 探针上的 E0106 处数；测完删除临时目录，不改导出副本源码。
import { cpSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = process.argv[2];
const OC = "compiler/src/verify/ownership_checker.ts";
const C = join(root, "compiler/tests/spec_corpus");
const P = join(root, "docs/tests");
const cuts = [
  {
    id: "M0", what: "对照：不改任何逻辑（只加注释），验证临时副本可运行",
    from: "  private checkOriginWritable(b: Binding): string | null {",
    to: "  private checkOriginWritable(b: Binding): string | null { // M0",
    files: ["E0106/E0106-N34.jn", "E0106/E0106-N46.jn"],
    probes: [],
  },
  {
    id: "M1", what: "checkOriginWritable：只读源根 `!src.mutable` 分支失效",
    from: "        if (!src.mutable) {\n          return `${b.name} 的来源 ${src.name} 是只读",
    to: "        if (false) {\n          return `${b.name} 的来源 ${src.name} 是只读",
    files: ["E0106/E0106-N34.jn", "E0106/E0106-N36.jn", "E0106/E0106-N37.jn", "E0106/E0106-N38.jn", "E0106/E0106-N39.jn", "E0106/E0106-N44.jn", "E0106/E0106-N46.jn"],
    probes: ["2026-11-22_p07_d2_review_probes/q2_ro_param_copy_write.jn", "2026-11-22_p07_d2_review_probes/q3_ro_launder_run.jn"],
  },
  {
    id: "M2", what: "checkOriginWritable：FC-9 `src.mode === \"own\"` 分支失效",
    from: "          if (src.mode === \"own\") {",
    to: "          if (false) {",
    files: ["E0106/E0106-N45.jn"],
    probes: [],
  },
  {
    id: "M3", what: "placeWriteError：路径中段视图（S4(a)）分支失效",
    from: "        if (this.pureViewTy(ty)) {\n          return `不能经复合值 ${base} 中的视图字段写入",
    to: "        if (false) {\n          return `不能经复合值 ${base} 中的视图字段写入",
    files: ["E0106/E0106-N35.jn", "E0106/E0106-N40.jn", "E0106/E0106-N46.jn"],
    probes: ["2026-11-22_p07_d2_review_probes/q4_struct_slice_field_mut.jn"],
  },
  {
    id: "M4", what: "checkOriginWritable：`inf.ro`（!ro 令牌）分支失效",
    from: "      if (inf.ro) {",
    to: "      if (false) {",
    files: ["E0106/E0106-N41.jn", "E0106/E0106-N42.jn", "E0106/E0106-N43.jn"],
    probes: [],
  },
  {
    id: "M5", what: "lookupTokenBinding：带 @seq 的令牌退回按裸名找最近同名形参（复核轮新增）",
    from: "    if (inf.seq >= 0) return this.bindingAt(inf.name, inf.seq);",
    to: "    if (inf.seq >= 0 && inf.kind === \"local\") return this.bindingAt(inf.name, inf.seq);",
    files: ["E0106/E0106-N48.jn", "E0106/E0106-N49.jn", "E0106/E0106-N50.jn"],
    probes: ["2026-11-22_d233_acceptance_probes/h10_shadow_closure_param.jn", "2026-11-22_d233_acceptance_probes/h14_shadow_place_param.jn", "2026-11-22_d233_acceptance_probes/h17_nested_closure_shadow.jn"],
  },
];

function codesOf(out) {
  const r = [];
  for (const m of out.matchAll(/--> [^\n]+?:(\d+):\d+\n(?:[^\n]*\n){2}[^\n]*\[([EW]\d{4})[A-Z_]*\]/g)) r.push(`${m[2]}@${m[1]}`);
  return r;
}
function check(jenny, f) {
  const r = spawnSync(process.execPath, [jenny, "check", f], { encoding: "utf8", timeout: 120000 });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  if (!/check：共 \d+ 条诊断|段 /.test(out)) console.log(`  !! 编译器未正常运行（exit=${r.status}）：${out.split("\n").slice(0, 4).join(" | ")}`);
  return codesOf(out);
}

const base = join(root, "compiler/src/jenny.ts");
for (const cut of cuts) {
  const tmp = mkdtempSync("/tmp/d233_mut_");
  const skip = new Set([join(root, "compiler/node_modules"), join(root, "compiler/tests")]);
  cpSync(join(root, "compiler"), join(tmp, "compiler"), { recursive: true, filter: (s) => !skip.has(s) });
  cpSync(join(root, "library"), join(tmp, "library"), { recursive: true });
  symlinkSync(join(root, "compiler/node_modules"), join(tmp, "compiler/node_modules"));
  const p = join(tmp, OC);
  const src = readFileSync(p, "utf8");
  const n = src.split(cut.from).length - 1;
  console.log(`\n### ${cut.id} ${cut.what}（命中 ${n} 处）`);
  if (n !== 1) { rmSync(tmp, { recursive: true, force: true }); continue; }
  writeFileSync(p, src.replace(cut.from, cut.to));
  const mj = join(tmp, "compiler/src/jenny.ts");
  for (const f of [...cut.files.map((x) => join(C, x)), ...cut.probes.map((x) => join(P, x))]) {
    const before = check(base, f).filter((c) => c.startsWith("E0106"));
    const after = check(mj, f).filter((c) => c.startsWith("E0106"));
    const red = after.length < before.length;
    console.log(`  ${f.split("/").slice(-1)[0]}: 原 E0106 ${before.length} 处 [${before.join(",")}] → 变异后 ${after.length} 处 [${after.join(",")}] ${red ? "变红" : "仍绿"}${after.length === 0 ? "（整文件失守）" : ""}`);
  }
  rmSync(tmp, { recursive: true, force: true });
}
