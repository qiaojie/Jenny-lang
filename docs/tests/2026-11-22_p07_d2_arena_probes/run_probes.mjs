import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const relHere = relative(root, here);
const jenny = join(root, "compiler/src/jenny.ts");
const probe = (name) => join(relHere, name);

function runCmd(args) {
  const r = spawnSync("node", [jenny, ...args], { cwd: root, encoding: "utf8" });
  return {
    cmd: "node compiler/src/jenny.ts " + args.join(" "),
    code: r.status ?? -1,
    out: (r.stdout + r.stderr).trim(),
  };
}

const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
const cases = [
  { id: "p11-check", desc: "39 号 §7.6 #11：含 run_alias 全文件 check（预期拦截同根冲突）", args: ["check", probe("p11_whole_slice_mut.jn")] },
  { id: "p11-jrt", desc: "39 号 §7.6 #11：绕检送 jrt 模拟同底整段 mut 切片（run_alias）", args: ["run", "--unchecked", "--fn", "run_alias", probe("p11_whole_slice_mut.jn")] },
  { id: "p12-check", desc: "39 号 §7.6 #12：含 run_alias 全文件 check（预期拦截同根冲突）", args: ["check", probe("p12_local_get_mut_narrow.jn")] },
  { id: "p12-jrt", desc: "39 号 §7.6 #12：绕检送 jrt 模拟局部单对象 get_mut 窄化击穿（run_alias）", args: ["run", "--unchecked", "--fn", "run_alias", probe("p12_local_get_mut_narrow.jn")] },
  { id: "p13-check", desc: "39 号 §7.6 #13：同切片异下标 elem_narrow(mut v[2], mut v[1]) check", args: ["check", probe("p13_diff_index_ok.jn")] },
  { id: "p13-jrt", desc: "39 号 §7.6 #13：同切片异下标绕检送 jrt（run_diff_index，预期返回 42）", args: ["run", "--unchecked", "--fn", "run_diff_index", probe("p13_diff_index_ok.jn")] },
  { id: "p14-check", desc: "39 号 §7.6 #14：同切片同下标 elem_narrow(mut v[2], mut v[2]) check", args: ["check", probe("p14_same_index_conflict.jn")] },
  { id: "p14-jrt", desc: "39 号 §7.6 #14：同切片同下标绕检送 jrt（run_same_index，预期 null + int）", args: ["run", "--unchecked", "--fn", "run_same_index", probe("p14_same_index_conflict.jn")] },
  { id: "p15-check", desc: "附录 D.2（只读形参 m: []Node，暴露 D233）：var m2: []Node = m; m2[0] = ...; g(mut m2) 现行 check 实测", args: ["check", probe("p15_copy_mut_arg.jn")] },
  { id: "p15b-check", desc: "附录 F M1 补充（可写源 mut m: []Node）：var m2: []Node = m; m2[0] = ...; g(mut m2) 现行 check 实测", args: ["check", probe("p15b_copy_mut_writable.jn")] },
  { id: "p16-check", desc: "附录 D.2（subslice_mut 为 mut m，subslice_var_mut 为只读 m 暴露 D233）：现行 check 实测", args: ["check", probe("p16_subslice_mut_arg.jn")] },
  { id: "p16b-check", desc: "附录 F M1 补充（可写源 mut m: []Node）：g(mut m[1..3]) 与 var sub = m[1..3]; sub[0] = ...; g(mut sub) 现行 check 实测", args: ["check", probe("p16b_subslice_writable.jn")] },
  { id: "p17-check", desc: "附录 D.2（只读形参 m: []Node，暴露 D233）：var m3 = id_slice(m); g(mut m3) 现行 check 实测", args: ["check", probe("p17_fn_return_mut_arg.jn")] },
  { id: "p17b-check", desc: "附录 F M1 补充（可写源 mut m: []Node）：var m3 = id_slice(m); m3[0] = ...; g(mut m3) 现行 check 实测", args: ["check", probe("p17b_fn_return_writable.jn")] },
];

const lines = [
  `# P-07 附录 D.2 / D.3 与附录 F M1 实测探针输出（基线 ${head}）`,
  "",
  `运行命令：\`node docs/tests/2026-11-22_p07_d2_arena_probes/run_probes.mjs\``,
  "",
];

for (const c of cases) {
  const res = runCmd(c.args);
  lines.push(`## ${c.id}：${c.desc}`);
  lines.push(`- 命令：\`${res.cmd.replaceAll(root + "/", "")}\``);
  lines.push(`- 退出码：\`${res.code}\``);
  lines.push("```text");
  lines.push(res.out === "" ? "(无输出)" : res.out);
  lines.push("```");
  lines.push("");
}

const text = lines.join("\n");
writeFileSync(join(here, "results.txt"), text, "utf8");
console.log(text);
