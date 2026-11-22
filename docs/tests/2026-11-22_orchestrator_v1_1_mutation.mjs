// 撤回变异脚本（验收线）：把导出副本拷到临时目录，逐刀改动一处守卫，跑 orchestrator_v1_1_test.ts，确认精准变红。
// 用法：node docs/tests/2026-11-22_orchestrator_v1_1_mutation.mjs
// 只在 os.tmpdir() 临时副本上改代码，跑完删除；不触碰本副本的 tools/ 与 compiler/。
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SRC = resolve(import.meta.dirname, "../..");
const MUTS = [
  { id: "M1", name: "移除 SYNC_BACK_IGNORE_DIRS 里的 .jenny-cache", file: "tools/orchestrator/state_machine.ts",
    from: 'new Set([".git", ".jenny-cache", "node_modules", "__pycache__"])', to: 'new Set([".git", "node_modules", "__pycache__"])' },
  { id: "M2", name: "撤回 agy 同会话差分去重（增量直接取当前累计值）", file: "tools/orchestrator/state_machine.ts",
    from: 'usageDelta = cli === "agy" ? diffUsage(tel.usage, prev?.usage) : { ...tel.usage };', to: "usageDelta = { ...tel.usage };" },
  { id: "M3", name: "撤回 watch 告警去重（alreadySent 恒为 false）", file: "tools/orchestrator/daemon.ts",
    from: "const alreadySent = rec.alert_key === alertKey;", to: "const alreadySent = false;" },
  { id: "M4", name: "撤回 claude total_cost_usd 同会话差分（费用增量取当前累计值）", file: "tools/orchestrator/state_machine.ts",
    from: "costUsdDelta = prevUsd !== undefined && tel.costUsd >= prevUsd ? tel.costUsd - prevUsd : tel.costUsd;", to: "costUsdDelta = tel.costUsd;" },
  { id: "M5", name: "claude 分支不再透传 --effort", file: "tools/orchestrator/runner_local.ts",
    from: 'if (opts.effort !== undefined && opts.effort !== "") args.push("--effort", opts.effort);\n  if (opts.sessionId !== undefined) args.push("--resume", opts.sessionId);',
    to: 'if (opts.sessionId !== undefined) args.push("--resume", opts.sessionId);' },
  { id: "M6", name: "开工卡断点续跑复用也重复发送（去掉 !reused 守卫）", file: "tools/orchestrator/state_machine.ts",
    from: "if (!reused) {", to: "if (true) {" },
  { id: "M7", name: "撤回 sanitizeLarkMd 泛型包裹（原样返回）", file: "tools/orchestrator/notifier_lark.ts",
    from: "export function sanitizeLarkMd(text: string): string {", to: "export function sanitizeLarkMd(text: string): string {\n  return text;" },
  { id: "M8", name: "撤回 watch 对 dead_pid 的检测（pidCheck 恒为存活）", file: "tools/orchestrator/daemon.ts",
    from: "if (!checkPid(rec.pid)) {", to: "if (false) {" },
  { id: "M9", name: "撤回 plan_sync 附 2 的 human_log 渲染（不写步骤账单）", file: "tools/orchestrator/plan_sync.ts",
    from: "logs.forEach((entry, i) => L.push(...renderStepEntry(entry, i + 1, bdir)));", to: "void logs;" },
  { id: "M10", name: "撤回 doPrepare 开工卡发送（if (false)）", file: "tools/orchestrator/state_machine.ts",
    from: "if (!reused) {", to: "if (false) {" },
];

const results = [];
const tmp = mkdtempSync(join(tmpdir(), "jenny_v11_mut_"));
try {
  const keep = (p) => !/(^|\/)(node_modules|\.jenny-cache|\.git|__pycache__)(\/|$)/.test(p.slice(SRC.length));
  const base = join(tmp, "base");
  cpSync(SRC, base, { recursive: true, filter: keep });
  const run = (root) => spawnSync(process.execPath, ["tools/tests/orchestrator_v1_1_test.ts"], { cwd: root, encoding: "utf8", timeout: 170000, maxBuffer: 1 << 26 });
  const g = run(base);
  console.log("基线（未变异）退出码 " + g.status + "：" + (/(\d+) 条通过|通过\s*(\d+)/.exec(g.stdout)?.[0] ?? g.stdout.trim().split("\n").slice(-2).join(" | ")));
  for (const m of MUTS) {
    const dir = join(tmp, m.id);
    cpSync(base, dir, { recursive: true });
    const p = join(dir, m.file);
    const src = readFileSync(p, "utf8");
    if (!src.includes(m.from)) { console.log(m.id + " 无法定位变异点：" + m.name); results.push({ id: m.id, status: "LOCATE_FAIL" }); continue; }
    writeFileSync(p, src.replace(m.from, m.to));
    const r = run(dir);
    const failLines = (r.stdout.match(/^ {2}FAIL .*/gm) ?? []).map((s) => s.trim());
    const tail = r.stdout.trim().split("\n").slice(-3).join(" | ");
    results.push({ id: m.id, name: m.name, code: r.status, fails: failLines.length });
    console.log("\n" + m.id + "（" + m.name + "）→ 退出码 " + r.status + "，变红 " + failLines.length + " 条");
    for (const f of failLines.slice(0, 6)) console.log("    " + f);
    if (failLines.length === 0) console.log("    尾部：" + tail + (r.stderr ? " | stderr: " + r.stderr.slice(0, 300) : ""));
    rmSync(dir, { recursive: true, force: true });
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("\n汇总：" + results.map((r) => r.id + "=" + (r.status ?? (r.code !== 0 ? "红×" + r.fails : "仍绿(漏测)"))).join("  "));
