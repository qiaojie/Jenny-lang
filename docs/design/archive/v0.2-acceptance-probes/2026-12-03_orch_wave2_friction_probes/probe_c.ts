// 验收留出探针 C（T-20261202-orch-wave2-friction，claude-acceptance 2026-12-03）
// 运行：复制到 tools/tests/_acc_wf_probe_c.ts 后 node 运行；REAL_FUZZ_DIR / REAL_EXPORT / REAL_BASE 指向真实 fuzz --out 目录与两棵导出树时加跑 Q5/Q6
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { factsVerdict, renderFacts, triageFuzzDefects, REPLAY_SCRIPT, type AcceptanceFacts } from "../orchestrator/gates.ts";
import { decidedNotesForAccept } from "../orchestrator/state_machine.ts";
import { LocalRunner, withAgentShellTimeouts } from "../orchestrator/runner_local.ts";

let pass = 0; const fails: string[] = [];
const expect = (name: string, ok: boolean, detail = ""): void => { if (ok) { pass++; console.log("  ok    " + name); } else { fails.push(name); console.log("  FAIL  " + name + " :: " + detail); } };

const baseFacts = (fz: AcceptanceFacts["fuzz"]): AcceptanceFacts => ({
  exportDir: "/x", baseDir: "/y", tip: "aaaaaaaaaaaa", mergeBase: "bbbbbbbbbbbb", changedFiles: [], regressFull: { code: 0, summary: "45/45", suites: [] }, catalog: { code: 0 }, census: { ran: false }, impact: { ran: false, unexpected: [] }, fuzz: fz, probes: { ran: false }, notes: [],
} as unknown as AcceptanceFacts);
const tri = (outcome: "all_baseline" | "not_all_baseline") => ({ outcome, reason: outcome === "all_baseline" ? "" : "x", items: [{ id: "audit_defect_1", kind: "audit", unit: "u", desc: "d", program: "fn main() {}", candidate: "复现", base: outcome === "all_baseline" ? "复现" : "未复现", cls: outcome === "all_baseline" ? "baseline" : "candidate_only" }] }) as never;

async function main(): Promise<void> {
  // Q1 factsVerdict 矩阵
  const v1 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 0, auditDefects: 1, auditTriage: tri("not_all_baseline") }));
  expect("Q1a 仅审计缺陷（非基线）+ 退出码 1：列审计异常项、无“R5b 未通过”、无硬红线", v1.reworkItems.some((x) => x.includes("GC 审计缺陷")) && !v1.reworkItems.some((x) => x.includes("未通过")) && v1.hardBlockers.length === 0, JSON.stringify(v1));
  const v2 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 0, auditDefects: 1, auditTriage: tri("all_baseline") }));
  expect("Q1b 审计缺陷全部基线既有 + 退出码 1 + R5b 0：没有任何 fuzz 异常项", v2.reworkItems.length === 0 && v2.hardBlockers.length === 0, JSON.stringify(v2));
  const v3 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 2, auditDefects: 1, auditTriage: tri("all_baseline") }));
  expect("Q1c 审计缺陷基线既有但 R5b = 2：R5b 异常项不漏", v3.reworkItems.some((x) => x.includes("R5b")), JSON.stringify(v3));
  const v4 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 1 }));
  expect("Q1d 旧版 fuzz 无审计行（auditDefects 缺省）+ 退出码 1：照旧报“fuzz 未通过”", v4.reworkItems.some((x) => x.includes("未通过")), JSON.stringify(v4));
  const v5 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 1, typeDefects: 0, deadIntroduced: 0, auditDefects: 1, auditTriage: tri("all_baseline") }));
  expect("Q1e 健全性缺陷未分流 + 审计基线既有：健全性仍进硬红线（审计分流不放行健全性）", v5.hardBlockers.length === 1, JSON.stringify(v5));
  const v6 = factsVerdict(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 0, auditDefects: 2 }));
  expect("Q1f 有审计缺陷但没有分流结论（auditTriage 缺省）：失败关闭，列异常项", v6.reworkItems.some((x) => x.includes("GC 审计缺陷")), JSON.stringify(v6));
  // Q2 renderFacts
  const rf = renderFacts(baseFacts({ ran: true, seed: 9, code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 0, auditDefects: 1, auditTriage: tri("all_baseline") }));
  expect("Q2 事实块：fuzz 行带“GC 审计缺陷 1”，有审计分流段与“不计入 metrics.soundness_defects”口径", rf.includes("GC 审计缺陷 1") && rf.includes("GC 审计缺陷（A-gate") && rf.includes("不计入 metrics.soundness_defects"), rf.slice(0, 800));

  // Q3 decidedNotesForAccept
  const d = mkdtempSync(join(tmpdir(), "acc_wf_"));
  const acc = join(d, "acc"), wt = join(d, "wt"), pend = join(d, "pending");
  const rel = "docs/orchestrator/batches/B-x/decisions/T-x_Q1.md";
  for (const p of [acc, wt, pend]) mkdirSync(join(p, "docs/orchestrator/batches/B-x/decisions"), { recursive: true });
  const t = { decisionLog: [{ status: "已拍板", question: 1, gate_type: "SCOPE_CHANGE", title: "范围", choice: "A", choiceLabel: "保留", file: rel }] } as never;
  writeFileSync(join(wt, rel), "# 决策单\n原文 WT\n");
  const n1 = decidedNotesForAccept(t, { accDir: acc, taskWt: wt, pendingDir: pend })[0]!;
  expect("Q3a 决策单只在任务 worktree：给绝对路径并内联原文", n1.includes(join(wt, rel)) && n1.includes("原文 WT"), n1);
  writeFileSync(join(acc, rel), "acc");
  const n2 = decidedNotesForAccept(t, { accDir: acc, taskWt: wt, pendingDir: pend })[0]!;
  expect("Q3b 决策单在验收 worktree：只给相对路径、不内联", n2.endsWith("；详见 " + rel) && !n2.includes("原文 WT"), n2);
  const t2 = { decisionLog: [{ status: "已拍板", question: 2, gate_type: "SCOPE_CHANGE", title: "长", choice: "B", file: "docs/orchestrator/batches/B-x/decisions/T-x_Q2.md" }] } as never;
  writeFileSync(join(pend, "docs/orchestrator/batches/B-x/decisions/T-x_Q2.md"), "长".repeat(5000));
  const n3 = decidedNotesForAccept(t2, { accDir: acc, taskWt: null, pendingDir: pend })[0]!;
  expect("Q3c 只在 pending、原文 5000 字：内联截断到 4000 字并注明已截断", n3.includes("已截断") && (n3.match(/长/g) ?? []).length === 4000 + 1, String((n3.match(/长/g) ?? []).length));
  const n4 = decidedNotesForAccept(t2, { accDir: acc, taskWt: wt, pendingDir: null })[0]!;
  expect("Q3d 哪里都没有：沿用旧文案", n4.includes("决策单未在工作树内"), n4);
  const t3 = { decisionLog: [{ status: "待拍板", question: 3, gate_type: "SCOPE_CHANGE", title: "未定", file: rel }] } as never;
  expect("Q3e 未拍板的决策不进验收提示", decidedNotesForAccept(t3, { accDir: acc, taskWt: wt, pendingDir: pend }).length === 0);

  // Q4 超时变量
  const e0 = { PATH: "/bin" };
  expect("Q4a agy：原对象原样返回", withAgentShellTimeouts("agy", e0) === e0);
  const e1 = withAgentShellTimeouts("claude", { BASH_DEFAULT_TIMEOUT_MS: "", BASH_MAX_TIMEOUT_MS: "5" });
  expect("Q4b 空串当未设补上，已有值不覆盖", e1["BASH_DEFAULT_TIMEOUT_MS"] === "1200000" && e1["BASH_MAX_TIMEOUT_MS"] === "5", JSON.stringify(e1));
  // 真实 LocalRunner + fake claude 打印子进程环境
  const bin = join(d, "bin"); mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "claude"), "#!/usr/bin/env bash\necho \"{\\\"type\\\":\\\"result\\\",\\\"result\\\":\\\"D=$BASH_DEFAULT_TIMEOUT_MS M=$BASH_MAX_TIMEOUT_MS\\\"}\"\n");
  writeFileSync(join(bin, "agy"), "#!/usr/bin/env bash\necho \"D=[$BASH_DEFAULT_TIMEOUT_MS]\"\n");
  chmodSync(join(bin, "claude"), 0o755); chmodSync(join(bin, "agy"), 0o755);
  const runner = new LocalRunner({ repoRoot: join(d, "repo"), worktreesRoot: join(d, "wts"), env: { PATH: bin + ":/usr/bin:/bin", HOME: d } });
  mkdirSync(join(d, "repo"), { recursive: true });
  const base = { cwd: d, prompt: "x", schemaPath: "s.json", timeoutSec: 20, tag: { batchId: "B-acc", taskId: "T-acc", stage: "IMPLEMENTING" as const } };
  const rc = await runner.runAgent({ ...base, cli: "claude", env: { BASH_MAX_TIMEOUT_MS: "999" } });
  const outC = readFileSync(rc.rawLogPath, "utf8");
  expect("Q4c 真实 LocalRunner（claude）：子进程拿到 D=1200000，opts.env 显式给的 M=999 不被覆盖", outC.includes("D=1200000 M=999"), outC);
  const ra = await runner.runAgent({ ...base, cli: "agy" });
  const outA = readFileSync(ra.rawLogPath, "utf8");
  expect("Q4d 真实 LocalRunner（agy）：子进程没有 BASH_DEFAULT_TIMEOUT_MS", outA.includes("D=[]"), outA);

  // Q5 fuzz_replay 真实 CLI 入口的参数边界
  const man = join(d, "m.json"); writeFileSync(man, JSON.stringify({ defects: [] }));
  const bad = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", d, "--manifest", man, "--kinds", "bogus", "--json", join(d, "o.json")], { encoding: "utf8" });
  expect("Q5a --kinds bogus：退出码 1", bad.status === 1, String(bad.status) + bad.stderr);
  const fz = process.env["REAL_FUZZ_DIR"], ex = process.env["REAL_EXPORT"], bs = process.env["REAL_BASE"];
  if (ex !== undefined) {
    const empty = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", ex, "--manifest", man, "--kinds", "audit", "--json", join(d, "o2.json")], { encoding: "utf8" });
    const rep = JSON.parse(readFileSync(join(d, "o2.json"), "utf8"));
    expect("Q5b 清单无 auditDefects 字段 + --kinds audit（真实树）：ok、0 条、退出码 0", empty.status === 0 && rep.ok === true && rep.results.length === 0, empty.stdout + empty.stderr);
  }
  // Q6 真实 fuzz 清单 + 真实两棵树：gates.triageFuzzDefects 走真实 LocalRunner.runCommand
  if (fz !== undefined && ex !== undefined && bs !== undefined && existsSync(join(fz, "defects.json"))) {
    const m = JSON.parse(readFileSync(join(fz, "defects.json"), "utf8"));
    const nA = Array.isArray(m.auditDefects) ? m.auditDefects.length : 0;
    const dd = join(d, "defects"); mkdirSync(dd, { recursive: true }); cpSync(join(fz, "defects.json"), join(dd, "defects.json"));
    const real = new LocalRunner({ repoRoot: "/home/ubuntu/workspace/jenny", worktreesRoot: join(d, "wts2") });
    const tr = await triageFuzzDefects({ runner: real, repoRoot: "/home/ubuntu/workspace/jenny" }, { exportDir: ex, baseDir: bs, defectsDir: dd, expected: { memory: 0, type: 0, audit: nA }, kinds: "audit", timeoutSec: 900 });
    expect("Q6a 真实审计分流（" + nA + " 条）：两侧都复现 → all_baseline，写出 replay_audit_*.json", nA > 0 && tr.outcome === "all_baseline" && existsSync(join(dd, "replay_audit_candidate.json")) && existsSync(join(dd, "replay_audit_base.json")), JSON.stringify(tr).slice(0, 800));
    const tr2 = await triageFuzzDefects({ runner: real, repoRoot: "/home/ubuntu/workspace/jenny" }, { exportDir: ex, baseDir: bs, defectsDir: dd, expected: { memory: 0, type: 0, audit: nA + 1 }, kinds: "audit", timeoutSec: 900 });
    expect("Q6b 条数与汇总不符：失败关闭 not_all_baseline", tr2.outcome === "not_all_baseline", JSON.stringify(tr2).slice(0, 300));
  } else console.log("  skip  Q6（无真实 fuzz 清单）");
  console.log("\n探针 C：通过 " + pass + "，失败 " + fails.length);
  process.exitCode = fails.length === 0 ? 0 : 1;
}
await main();
