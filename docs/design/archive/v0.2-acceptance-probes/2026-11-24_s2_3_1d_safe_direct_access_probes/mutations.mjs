// S2.3-1d 撤回变异（claude-acceptance，2026-11-25）
// 用法：node docs/tests/2026-11-24_s2_3_1d_safe_direct_access_probes/mutations.mjs <待验副本根> [变异名过滤]
// 每刀在 os.tmpdir() 建一份副本（跳过 node_modules / .jenny-cache，再软链 compiler/node_modules），只改一处，
// 跑 `node tools/spec_corpus.ts --strict`（cwd=compiler），必要时附跑指定单测；打印末尾汇总与失败语料 ID，测完删除副本。
import { cpSync, symlinkSync, realpathSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

const root = resolve(process.argv[2] ?? ".");
const filter = process.argv[3] ?? "";

const MUTS = [
  { id: "M1_safe_release_E0329", file: "compiler/src/verify/safe_attr.ts", from: '  "E0329_ARENA_ACCESS_UNPROVEN",\n', to: "" },
  { id: "M2_fn_safe_closure_boundary_Q10", file: "compiler/src/verify/safe_attr.ts", from: "    collectClosureBodySpans(fn.body, excludedSpans);\n", to: "" },
  { id: "M3_D246_autoDeref", file: "compiler/src/verify/borrow_cfg/types.ts", from: "  if (t.kind === \"name\" && (t.name === ARENA_READ || t.name === ARENA_MUT) && t.args[0] !== undefined) return peelNullable(t.args[0]);\n", to: "" },
  { id: "M4_R4_E0322_emit", file: "compiler/src/verify/arena/arena_provenance.ts", from: "  if (doomed.length === 0) return false;\n", to: "  return false;\n" },
  { id: "M5_Q13_hint", file: "compiler/src/verify/decl_check/check.ts", from: "  return hasInnerMethod\n", to: "  return (false as boolean)\n" },
  { id: "M6_Q12_single_get_borrow", file: "compiler/src/verify/ownership_checker.ts", from: "(allowSingleObjGet && ab.method === \"get\"", to: "(false && ab.method === \"get\"" },
  // 返工复核（2026-11-25）新增：撤回 R1 修复（return 值位置的局部绑定不再记为移出）
  { id: "M7_R1_return_ident_move", file: "compiler/src/verify/arena/arena_provenance.ts", from: "        if (inReturnValue) recordMove(e.name, null);\n", to: "", extra: [] },
];
// M5 另跑诊断单测（提示文字只有单测能锁）
MUTS.find((m) => m.id === "M5_Q13_hint").extra = ["tests/diagnostics/run_tests.ts"];

function run(cmd, args, cwd) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => res({ code, out }));
  });
}

async function one(m) {
  const dst = mkdtempSync(join(tmpdir(), `s2_3_1d_mut_${m.id}_`));
  try {
    cpSync(root, dst, { recursive: true, filter: (p) => !p.endsWith("node_modules") && !p.includes(".jenny-cache") });
    symlinkSync(realpathSync(join(root, "compiler/node_modules")), join(dst, "compiler/node_modules"));
    const f = join(dst, m.file);
    const src = readFileSync(f, "utf8");
    if (!src.includes(m.from)) return `${m.id}: 变异点未找到（无效变异）`;
    writeFileSync(f, src.replace(m.from, m.to));
    const r = await run(process.execPath, ["tools/spec_corpus.ts", "--strict"], join(dst, "compiler"));
    const fails = [...r.out.matchAll(/([EW]\d{4}-[NP]\d+)[^\n]*(?:✗|失败|FAIL|不符)/g)].map((x) => x[1]);
    const tail = r.out.trim().split("\n").slice(-2).join(" ⏎ ");
    let extra = "";
    for (const t of m.extra ?? []) {
      const x = await run(process.execPath, [t], join(dst, "compiler"));
      const failLines = x.out.split("\n").filter((l) => /✗|not ok|AssertionError|失败/.test(l)).slice(0, 3).join(" ⏎ ");
      extra += `；${t} 退出码=${x.code}${failLines ? "（" + failLines.slice(0, 400) + "）" : ""}`;
    }
    return `${m.id}: spec_corpus 退出码=${r.code}；失败语料=${[...new Set(fails)].join(",") || "（未从输出解析到）"}；末尾=${tail.slice(0, 400)}${extra}`;
  } finally {
    rmSync(dst, { recursive: true, force: true });
  }
}

const sel = MUTS.filter((m) => m.id.includes(filter));
const results = await Promise.all(sel.map(one));
for (const r of results) console.log(r);
