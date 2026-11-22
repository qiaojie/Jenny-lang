// 留出探针：编排器 V1.1（T-20261122-orchestrator-v1-1）验收线盲测，工具类任务的“环境与边界”五维映射
// 用法：node docs/tests/2026-11-22_orchestrator_v1_1_probes.ts   （在 git archive 无 .git 导出副本或工作树根目录均可）
// 只读被测源码，所有读写都发生在 os.tmpdir() 的临时目录；跑完自行删除。

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { main as cli } from "../../tools/orchestrator.ts";
import { readRuntime, runWatchdog, writeRuntime, type RuntimeRecord } from "../../tools/orchestrator/daemon.ts";
import { MemoryNotifier, cardText, renderDoneCard, sanitizeLarkMd } from "../../tools/orchestrator/notifier_lark.ts";
import { syncPlan } from "../../tools/orchestrator/plan_sync.ts";
import { buildAgentInvocation, parseAgentOutput } from "../../tools/orchestrator/runner_local.ts";
import { applyTelemetryDelta, formatGlobalStatus, syncBackAcceptance } from "../../tools/orchestrator/state_machine.ts";
import { newTaskState, validateBatchSpec } from "../../tools/orchestrator/types.ts";
import type { AgentTelemetry, BatchSpec, BatchState, Notifier } from "../../tools/orchestrator/types.ts";

const SRC = resolve(import.meta.dirname, "../..");
const tmp = mkdtempSync(join(tmpdir(), "jenny_v11_probe_"));
let pass = 0;
const fails: string[] = [];
function ok(name: string, cond: boolean, detail = ""): void {
  if (cond) { pass++; console.log("  ok    " + name); } else { fails.push(name); console.log("  FAIL  " + name + (detail ? "\n        " + detail.slice(0, 600) : "")); }
}
const put = (root: string, rel: string, text: string): void => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const G = (cwd: string, args: string[]): string => {
  const r = spawnSync("git", ["-c", "user.name=p", "-c", "user.email=p@example.invalid", ...args], { cwd, encoding: "utf8" });
  return (r.stdout ?? "") + (r.stderr ?? "");
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 去掉反引号代码跨度后，是否还剩“裸”的尖括号 */
const bareAngles = (s: string): boolean => s.replace(/->/g, "→").split(/(`[^`]*`)/g).some((p, i) => i % 2 === 0 && /[<>]/.test(p));

// ---------------------------------------------------------------------------
// H01-H03 飞书 lark_md 清洗：本作用域 / 嵌套 / 限定 / 同名异源 / 配对
// ---------------------------------------------------------------------------
function h01(): void {
  console.log("\n[H01] sanitizeLarkMd 泛型尖括号保护（五维：直接 / 嵌套 / 模块限定 / 局部遮蔽形似 / 蓝图配对）");
  const cases: [string, string][] = [
    ["直接 W<T>", "类型 W<T> 已修复"],
    ["多参 HashMap<K, V>", "返回 HashMap<K, V> 的函数"],
    ["成员别名 impl<U: A | B>", "impl<U: A | B> Tr for X"],
    ["模块限定 W<a.A>", "参数 W<a.A> 不再误报"],
    ["嵌套 Vec<Option<T>>", "字段类型 Vec<Option<T>> 的处理"],
    ["嵌套 W<W<T>>", "W<W<T>> 双层"],
    ["三层 A<B<C<D>>>", "A<B<C<D>>> 三层"],
    ["元组 Result<(), E>", "Result<(), E> 返回值"],
    ["蓝图配对 fn f<T: A | B>(x: W<T>)", "fn f<T: A | B>(x: W<T>) -> W<T>"],
    ["加粗内泛型", "**W<T>** 加粗"],
  ];
  for (const [name, txt] of cases) {
    const out = sanitizeLarkMd(txt);
    ok("H01 " + name + " 无裸尖括号", !bareAngles(out), JSON.stringify(out));
  }
  const cmp = sanitizeLarkMd("当 a < b 且 c > d 时");
  ok("H01 比较运算符不破坏正文可读（不丢字）", cmp.replace(/`/g, "").includes("a < b 且 c > d"), cmp);
  const idem = sanitizeLarkMd(sanitizeLarkMd("W<T> 与 `X<Y>`"));
  ok("H01 幂等：二次清洗不再增删", idem === sanitizeLarkMd("W<T> 与 `X<Y>`"), idem);
  ok("H01 已在反引号内的泛型原样保留", sanitizeLarkMd("`W<T>`") === "`W<T>`");
  ok("H01 双句号与分号句号", sanitizeLarkMd("完成。。") === "完成。" && sanitizeLarkMd("完成；。") === "完成。");
  ok("H01 <at id=all> 保留", sanitizeLarkMd("<at id=all></at>").includes("<at id=all>") );
}

function h01b(): void {
  console.log("\n[H01b] sanitizeLarkMd 随机模糊（返工复核追加）：不抛、终止、只增反引号不丢字、幂等");
  const alpha = ["<", ">", "`", "A", "b", ".", ":", "|", " ", "\n", "(", ")", "T", ",", "-", "=", "*"];
  let seed = 20261122;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let bad = "";
  let throwsN = 0;
  const t0 = Date.now();
  for (let k = 0; k < 4000 && bad === ""; k++) {
    let s = "";
    const len = 1 + rnd(24);
    for (let i = 0; i < len; i++) s += alpha[rnd(alpha.length)];
    try {
      const o1 = sanitizeLarkMd(s);
      const noTicks = (x: string): string => x.replace(/`/g, "");
      // 只允许新增反引号：去掉反引号后与原文（同样去反引号）一致
      if (noTicks(o1) !== noTicks(s)) bad = "丢字/改字：" + JSON.stringify(s) + " → " + JSON.stringify(o1);
      else if (sanitizeLarkMd(o1) !== o1 && (s.match(/`/g) ?? []).length % 2 === 0) bad = "非幂等：" + JSON.stringify(s) + " → " + JSON.stringify(o1) + " → " + JSON.stringify(sanitizeLarkMd(o1));
    } catch (e) { throwsN++; bad = "抛错：" + JSON.stringify(s) + " " + String(e); }
  }
  ok("H01b 4000 条随机串 < 5s 完成且无抛错 / 丢字 / 非幂等（" + (Date.now() - t0) + "ms）", bad === "" && Date.now() - t0 < 5000, bad || ("throws=" + throwsN));
  const long = "<".repeat(20000) + "T" + ">".repeat(20000);
  const t1 = Date.now();
  sanitizeLarkMd(long);
  ok("H01b 2 万层嵌套病态输入 < 3s（无二次方爆炸）", Date.now() - t1 < 3000, String(Date.now() - t1) + "ms");
}

function h02(): void {
  console.log("\n[H02] 完成卡：预期外含嵌套泛型 / 超长 / 去重 / 空");
  const c = renderDoneCard({
    taskId: "T-20261122-x", title: "改 Vec<Option<T>> 的检查", whatDone: "修了 W<W<T>> 的误报。", regress: "40/40", reworkCount: 0,
    branch: "orch/T-20261122-x", batchId: "B-20261122-x", unexpected: ["Vec<Option<T>> 在 impl<U: A | B> 里漏判。。", "Vec<Option<T>> 在 impl<U: A | B> 里漏判。", "x".repeat(300)],
  });
  const txt = cardText(c);
  const content = JSON.parse(txt).card.elements[0].text.content as string;
  ok("H02 完成卡正文无裸尖括号", !bareAngles(content), content);
  const noteLine = content.split("\n").find((l) => l.startsWith("**需留意**")) ?? "";
  ok("H02 需留意去重（两条同义只剩一条 + 超长截断项）", (noteLine.match(/\d\) /g) ?? []).length === 2, noteLine);
  const c2 = renderDoneCard({ taskId: "T-20261122-x", title: "t", branch: "orch/T-20261122-x", batchId: "B-20261122-x", unexpected: [] });
  ok("H02 无预期外省略“需留意”", !cardText(c2).includes("需留意"));
}

// ---------------------------------------------------------------------------
// H04-H08 看门狗与运行态
// ---------------------------------------------------------------------------
const mkRec = (over: Partial<RuntimeRecord>): RuntimeRecord => ({
  pid: 777777, batch_id: "B-20261122-p", task_id: "T-20261122-p", stage: "IMPLEMENTING",
  started_at: "2026-11-22T11:00:00.000Z", heartbeat_at: "2026-11-22T11:59:00.000Z", log_path: ".orchestrator/logs/B-20261122-p/daemon.log", status: "running", ...over,
});

async function h04(): Promise<void> {
  console.log("\n[H04] watch 边界：阈值相等、非法心跳时间、通知失败重试、重复巡检去重、并发存活进程");
  const root = join(tmp, "w1");
  mkdirSync(root, { recursive: true });
  const now = new Date("2026-11-22T12:00:00.000Z");
  const alive = (): boolean => true;
  const dead = (): boolean => false;

  // 阈值恰好相等 → 不算 stale（规范：> staleSec*1000）
  writeRuntime(root, mkRec({ heartbeat_at: "2026-11-22T11:45:00.000Z" }));
  let n = new MemoryNotifier();
  let r = await runWatchdog({ root, now: () => now, notifier: n, pidCheck: alive, staleSec: 900 });
  ok("H04 心跳恰为 900s：不告警，退出 0", r.exitCode === 0 && n.sent.length === 0, r.summary);

  // 超过 1 秒 → stale
  writeRuntime(root, mkRec({ heartbeat_at: "2026-11-22T11:44:59.000Z" }));
  r = await runWatchdog({ root, now: () => now, notifier: n, pidCheck: alive, staleSec: 900 });
  ok("H04 心跳 901s：stale 告警 1 次，退出 2", r.exitCode === 2 && n.sent.length === 1 && r.anomalies[0]!.kind === "stale_heartbeat", r.summary);
  r = await runWatchdog({ root, now: () => now, notifier: n, pidCheck: alive, staleSec: 900 });
  ok("H04 再巡检：去重不重发，仍退出 2", r.exitCode === 2 && n.sent.length === 1 && r.anomalies[0]!.deduped, r.summary);

  // 非法 heartbeat_at → 不应被静默当作健康
  writeRuntime(root, mkRec({ heartbeat_at: "not-a-date" }));
  n = new MemoryNotifier();
  r = await runWatchdog({ root, now: () => now, notifier: n, pidCheck: alive, staleSec: 900 });
  ok("H04 heartbeat_at 非法时间：不应被判为健康", r.exitCode === 2, "实际退出码 " + r.exitCode + "：" + r.summary);

  // 通知失败 → 不记 alert_key，下一轮重试
  const failing: Notifier = { send: async () => ({ ok: false, error: "boom" }) };
  writeRuntime(root, mkRec({ pid: 777778 }));
  r = await runWatchdog({ root, now: () => now, notifier: failing, pidCheck: dead });
  const rec1 = readRuntime(root, "B-20261122-p")!;
  ok("H04 dead_pid 通知失败：告警未送达，alert_key 不落盘，退出 2", r.exitCode === 2 && rec1.alert_key === undefined && !r.anomalies[0]!.alertSent, JSON.stringify(rec1));
  n = new MemoryNotifier();
  r = await runWatchdog({ root, now: () => now, notifier: n, pidCheck: dead });
  ok("H04 下一轮成功补发 1 次", n.sent.length === 1 && r.anomalies[0]!.alertSent, r.summary);

  // 同一 batch 同 PID 先 stale 后 dead：kind 不同，应各告警一次
  writeRuntime(root, mkRec({ heartbeat_at: "2026-11-22T11:00:00.000Z" }));
  n = new MemoryNotifier();
  await runWatchdog({ root, now: () => now, notifier: n, pidCheck: alive });
  await runWatchdog({ root, now: () => now, notifier: n, pidCheck: dead });
  ok("H04 同 PID 先 stale 后 dead：两类各 1 张卡", n.sent.length === 2, String(n.sent.length));

  // stopped 记录不告警；crashed 告警一次并去重
  const root2 = join(tmp, "w2");
  mkdirSync(root2, { recursive: true });
  writeRuntime(root2, mkRec({ status: "stopped" }));
  writeRuntime(root2, mkRec({ batch_id: "B-20261122-q", status: "crashed", error: "uncaughtException：x", pid: 5 }));
  n = new MemoryNotifier();
  r = await runWatchdog({ root: root2, now: () => now, notifier: n, pidCheck: alive });
  const r2 = await runWatchdog({ root: root2, now: () => now, notifier: n, pidCheck: alive });
  ok("H04 stopped 不报，crashed 报 1 次并去重", r.anomalies.length === 1 && n.sent.length === 1 && r2.anomalies[0]!.deduped, r2.summary);
  const card = cardText(n.sent[0]!.payload);
  ok("H04 看门狗卡为 red 且含 恢复命令", card.includes('"red"') && card.includes("orchestrator.ts run B-20261122-q"), card);
}

// ---------------------------------------------------------------------------
// H05 真实后台拉起（不注入 runner / notifier / spawnDaemon）
// ---------------------------------------------------------------------------
async function h05(): Promise<void> {
  console.log("\n[H05] 真实 CLI 默认后台：立即返回 0、有 PID 与日志、运行态落盘；同批存活 PID 拒绝双开；不存在批次的行为");
  const repo = join(tmp, "bg_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "docs/handoff/T-20261122-bg.md", "# x\n");
  const spec: BatchSpec = {
    batch_id: "B-20261122-bg", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: "T-20261122-bg", title: "t", handoff_path: "docs/handoff/T-20261122-bg.md", step0_required: false, depends_on: [] }],
  } as unknown as BatchSpec;
  put(repo, "docs/orchestrator/batches/B-20261122-bg/batch.json", JSON.stringify(spec, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-bg/plan.md", "# p\n\n### 1. 任务总表\n\n<!-- ORCH:BEGIN:tasks -->\n| T-20261122-bg | t | x |\n<!-- ORCH:END:tasks -->\n");
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "init"]);

  // 同批存活 PID（用本进程 PID 冒充）→ 真实 CLI 拒绝
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-bg", pid: process.pid }));
  const outs: string[] = [];
  const code0 = await cli(["run", "B-20261122-bg"], { cwd: repo, out: (s) => outs.push(s) });
  ok("H05 同批存活 PID：真实路径拒绝双开（1）", code0 === 1 && /双开|运行中/.test(outs.join("")), outs.join("\n"));
  ok("H05 双开拒绝不改写既有运行态", readRuntime(repo, "B-20261122-bg")!.pid === process.pid);
  rmSync(join(repo, ".orchestrator/runtime"), { recursive: true, force: true });

  // 真实后台拉起
  const t0 = Date.now();
  const outs2: string[] = [];
  const code = await cli(["run", "B-20261122-bg"], { cwd: repo, out: (s) => outs2.push(s) });
  const dt = Date.now() - t0;
  const text = outs2.join("\n");
  ok("H05 后台拉起：退出 0 且 < 3s 返回", code === 0 && dt < 3000, "code=" + code + " dt=" + dt + "ms\n" + text);
  const pidM = /PID (\d+)/.exec(text);
  ok("H05 终端输出 PID、daemon.log 与 status 命令", pidM !== null && text.includes(".orchestrator/logs/B-20261122-bg/daemon.log") && text.includes("status B-20261122-bg"), text);
  // 等后台进程跑完（无 origin，预期阻塞或失败，但必须有运行态记录且最终非 running）
  let rec: RuntimeRecord | null = null;
  for (let i = 0; i < 80; i++) { await sleep(250); rec = readRuntime(repo, "B-20261122-bg"); if (rec !== null && rec.status !== "running") break; }
  ok("H05 后台进程写出运行态且最终离开 running", rec !== null && rec.status !== "running", JSON.stringify(rec));
  ok("H05 运行态 PID 与终端打印一致", rec !== null && pidM !== null && String(rec.pid) === pidM[1], JSON.stringify(rec) + " vs " + pidM?.[1]);
  const logAbs = join(repo, ".orchestrator/logs/B-20261122-bg/daemon.log");
  ok("H05 daemon.log 已落盘且非空", existsSync(logAbs) && readFileSync(logAbs, "utf8").length > 0);

  // 不存在批次
  const outs3: string[] = [];
  const code3 = await cli(["run", "B-20261122-nope"], { cwd: repo, out: (s) => outs3.push(s) });
  ok("H05[观察] 不存在的批次默认后台：当前返回码 " + code3 + "（理想应在拉起前拒绝）", code3 !== 0, outs3.join("\n"));
  await sleep(1500);
  const ghost = readRuntime(repo, "B-20261122-nope");
  ok("H05[观察] 不存在的批次是否留下运行态记录污染 " + (ghost === null ? "无" : ghost.status), ghost === null, JSON.stringify(ghost));
}

// ---------------------------------------------------------------------------
// H06 遥测去重
// ---------------------------------------------------------------------------
function tel(u: number, usd?: number): AgentTelemetry {
  return { usage: { input_tokens: u, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: u }, ...(usd === undefined ? {} : { costUsd: usd }) };
}
function h06(): void {
  console.log("\n[H06] 遥测去重：agy 累计差分、claude 混合口径、多会话、回落、无 sessionId");
  const t = newTaskState("T-20261122-x", "2026-11-22T00:00:00Z");
  const d1 = applyTelemetryDelta(t, "agy", "S1", tel(100_000));
  const d2 = applyTelemetryDelta(t, "agy", "S1", tel(180_000));
  const d3 = applyTelemetryDelta(t, "agy", "S1", tel(180_000));
  ok("H06 agy 同会话 100k→180k→180k：增量 100k/80k/0，总计 180k", d1.usageDelta!.total_tokens === 100_000 && d2.usageDelta!.total_tokens === 80_000 && d3.usageDelta!.total_tokens === 0 && t.usageTotals!["agy"]!.usage.total_tokens === 180_000, JSON.stringify(t.usageTotals));
  applyTelemetryDelta(t, "agy", "S2", tel(50_000));
  ok("H06 agy 新会话：总计为各会话最新值之和 230k", t.usageTotals!["agy"]!.usage.total_tokens === 230_000);
  applyTelemetryDelta(t, "agy", "S2", tel(10_000));
  ok("H06 agy 回落（当前 < 快照）取当前值：总计 240k", t.usageTotals!["agy"]!.usage.total_tokens === 240_000, String(t.usageTotals!["agy"]!.usage.total_tokens));

  const c = newTaskState("T-20261122-y", "2026-11-22T00:00:00Z");
  const c1 = applyTelemetryDelta(c, "claude", "C1", tel(1000, 0.5));
  const c2 = applyTelemetryDelta(c, "claude", "C1", tel(300, 1.25));
  const c3 = applyTelemetryDelta(c, "claude", "C2", tel(200, 0.4));
  const tot = c.usageTotals!["claude"]!;
  ok("H06 claude usage 累加 / usd 同会话差分：1500 tokens、usd 0.5+0.75+0.4=1.65", tot.usage.total_tokens === 1500 && Math.abs(tot.costUsd - 1.65) < 1e-9 && c1.costUsdDelta === 0.5 && Math.abs(c2.costUsdDelta! - 0.75) < 1e-9 && c3.costUsdDelta === 0.4, JSON.stringify(tot));
  const nos = newTaskState("T-20261122-z", "2026-11-22T00:00:00Z");
  applyTelemetryDelta(nos, "agy", undefined, tel(10));
  applyTelemetryDelta(nos, "agy", undefined, tel(10));
  ok("H06 无 sessionId 的 agy：各自独立不互相差分（总 20）", nos.usageTotals!["agy"]!.usage.total_tokens === 20);
  const none = applyTelemetryDelta(nos, "agy", "S", undefined);
  ok("H06 无遥测：空返回、不污染快照", Object.keys(none).length === 0);
}

function h06b(): void {
  console.log("\n[H06b] parseAgentOutput 真实信封形态");
  const rcpt = { verdict: "PASS", commit: null, summary: "s", unexpected_notes: [], human_note: "人话" };
  const claudeEnv = JSON.stringify({ type: "result", session_id: "abc", total_cost_usd: 0.42, num_turns: 7, modelUsage: { "claude-opus-5-5": {} }, usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 5, cache_read_input_tokens: 7, output_tokens_details: { thinking_tokens: 3 } }, structured_output: rcpt });
  const p = parseAgentOutput(claudeEnv, "claude");
  ok("H06b claude 信封：receipt/human_note/usd/turns/model/thinking", p.receipt?.human_note === "人话" && p.telemetry?.costUsd === 0.42 && p.telemetry.numTurns === 7 && p.telemetry.model === "claude-opus-5-5" && p.telemetry.usage?.thinking_tokens === 3 && p.telemetry.usage.cache_creation_tokens === 5 && p.sessionId === "abc", JSON.stringify(p));
  const agyEnv = JSON.stringify({ conversation_id: "cv", usage: { input_tokens: 1, output_tokens: 2, thinking_tokens: 3, cache_read_tokens: 4, total_tokens: 99 }, result: JSON.stringify(rcpt) });
  const q = parseAgentOutput(agyEnv, "agy");
  ok("H06b agy 信封：total_tokens 取 CLI 给的 99，session=cv", q.telemetry?.usage?.total_tokens === 99 && q.sessionId === "cv" && q.receipt !== undefined, JSON.stringify(q));
  const bad = parseAgentOutput(JSON.stringify({ usage: { input_tokens: -5, output_tokens: "x" }, session_id: "s", result: "not json" }), "agy");
  ok("H06b 异常 usage：不抛、数值夹为 0、receipt 缺失给 errors", bad.receipt === undefined && bad.errors.length > 0 && bad.telemetry?.usage?.input_tokens === 0, JSON.stringify(bad));
}

// ---------------------------------------------------------------------------
// H07 syncBackAcceptance 忽略名单
// ---------------------------------------------------------------------------
function h07(): void {
  console.log("\n[H07] syncBackAcceptance：忽略 .jenny-cache、仍拦越界；近似名、嵌套、同名文件、删除/修改文件");
  const wt = join(tmp, "sb_wt");
  const ex = join(tmp, "sb_ex");
  for (const root of [wt, ex]) {
    put(root, "compiler/src/a.ts", "export const a = 1;\n");
    put(root, "docs/handoff/T-1.md", "# h\n");
    put(root, "docs/tests/old.md", "old\n");
  }
  put(ex, "compiler/.jenny-cache/node-compile/x.js", "cache");
  put(ex, "docs/tests/.jenny-cache/y", "cache in docs/tests");
  put(ex, "compiler/node_modules/pkg/i.js", "nm");
  put(ex, "compiler/__pycache__/z.pyc", "pyc");
  put(ex, ".DS_Store", "ds");
  put(ex, "docs/tests/.DS_Store", "ds");
  const clean = syncBackAcceptance(ex, wt, "docs/handoff/T-1.md");
  ok("H07 仅缓存文件：0 越界 0 回写", clean.violations.length === 0 && clean.copied.length === 0, JSON.stringify(clean));
  put(ex, "compiler/src/foo.ts", "x");
  put(ex, "compiler/.jenny-cache-x/foo.ts", "近似名不应被忽略");
  put(ex, "tools/new.ts", "x");
  put(ex, "compiler/src/a.ts", "export const a = 2;\n");
  put(ex, "docs/tests/new_report.md", "r");
  put(ex, "docs/handoff/T-1.md", "# h\n\n## 验收结论\n\n- **结论：** 已验收\n");
  put(ex, "docs/handoff/T-2.md", "别的交接单不许回写");
  const r = syncBackAcceptance(ex, wt, "docs/handoff/T-1.md");
  const v = new Set(r.violations);
  ok("H07 真越界被拦：compiler/src/foo.ts、近似名目录、tools/new.ts、改动 a.ts、别单交接单", v.has("compiler/src/foo.ts") && v.has("compiler/.jenny-cache-x/foo.ts") && v.has("tools/new.ts") && v.has("compiler/src/a.ts") && v.has("docs/handoff/T-2.md"), JSON.stringify(r));
  ok("H07 允许回写：docs/tests/new_report.md 与本单交接单", r.copied.includes("docs/tests/new_report.md") && r.copied.includes("docs/handoff/T-1.md"), JSON.stringify(r));
  ok("H07 忽略项不进 violations", !r.violations.some((x) => /\.jenny-cache\/|node_modules|__pycache__|DS_Store/.test(x)), JSON.stringify(r));
}

// ---------------------------------------------------------------------------
// H08 plan_sync：附 1 不覆盖、V1 升级、锚点注入、特殊字符
// ---------------------------------------------------------------------------
function h08(): void {
  console.log("\n[H08] plan.md：附 1 永不覆盖、人话含 | / 换行 / 锚点串、V1 平滑升级、缺省骨架");
  const root = join(tmp, "plan_repo");
  mkdirSync(root, { recursive: true });
  G(root, ["init", "-q", "-b", "develop"]);
  put(root, "docs/handoff/T-20261122-pl.md", "# T-20261122-pl\n");
  put(root, "docs/log/tasks/T-20261122-pl.md", "# log\n");
  G(root, ["add", "-A"]);
  G(root, ["commit", "-q", "-m", "init"]);
  const spec = validateBatchSpec({
    batch_id: "B-20261122-pl", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: "T-20261122-pl", title: "含|竖线的标题", handoff_path: "docs/handoff/T-20261122-pl.md", step0_required: false, depends_on: [] }],
  }).spec!;
  const st: BatchState = { schema_version: 1, batch_id: "B-20261122-pl", updated_at: "2026-11-22T00:00:00Z", tasks: { "T-20261122-pl": newTaskState("T-20261122-pl", "2026-11-22T00:00:00Z") } } as unknown as BatchState;
  syncPlan({ root, spec, state: st, baseRef: "develop", current: "T-20261122-pl" });
  const planRel = "docs/orchestrator/batches/B-20261122-pl/plan.md";
  let plan = readFileSync(join(root, planRel), "utf8");
  ok("H08 缺省骨架含 附 1/附 2/附 3 与三个第一部分小节", /### 附 1\./.test(plan) && /### 附 2\./.test(plan) && /### 附 3\./.test(plan) && /### 1\. 任务总表/.test(plan) && /### 2\. 问题与待办索引/.test(plan) && /### 3\. 人工决策记录/.test(plan));
  writeFileSync(join(root, planRel), plan.replace("（由规划线与用户对齐后用通俗人话填写背景、方案与详细文档链接；编排器永不覆盖本节。）", "【人写的背景 W<T> 方案】"));
  const t = st.tasks["T-20261122-pl"]!;
  t.stepLogs!.push({ at: "2026-11-22T01:00:00Z", stage: "IMPLEMENTING", title: "编码", actor: "agy-code", agentMs: 61000, testMs: 0, humanNote: "改了 A | B\n第二行 <!-- ORCH:END:human_log --> 之后还有字", links: [] });
  t.stepLogs!.push({ at: "2026-11-22T02:00:00Z", stage: "ACCEPTING", title: "验收", actor: "claude-acceptance", agentMs: 1000, testMs: 2000, humanNote: "第二步正常记录", links: [] });
  syncPlan({ root, spec, state: st, baseRef: "develop", current: "T-20261122-pl" });
  plan = readFileSync(join(root, planRel), "utf8");
  ok("H08 附 1 人写内容保留", plan.includes("【人写的背景 W<T> 方案】"));
  const second = plan.includes("第二步正常记录");
  ok("H08 人话里混入锚点结束串：第二步记录仍完整出现且附 3 完好", second && /<!-- ORCH:BEGIN:human_summary -->/.test(plan), plan.slice(plan.indexOf("附 2.")).slice(0, 700));
  // 再同步一轮：幂等
  const before = plan;
  syncPlan({ root, spec, state: st, baseRef: "develop", current: "T-20261122-pl" });
  const after = readFileSync(join(root, planRel), "utf8");
  ok("H08 再同步幂等（无抖动）", before === after);
  const cnt = (s: string, sub: string): number => s.split(sub).length - 1;
  ok("H08 锚点各只出现一对", cnt(after, "<!-- ORCH:BEGIN:human_log -->") === 1 && cnt(after, "<!-- ORCH:END:human_log -->") >= 1, "END 出现 " + cnt(after, "<!-- ORCH:END:human_log -->") + " 次");
}

function h08b(): void {
  console.log("\n[H08b] plan.md 幂等与锚点串注入定位");
  const root = join(tmp, "plan_repo2");
  mkdirSync(root, { recursive: true });
  G(root, ["init", "-q", "-b", "develop"]);
  put(root, "docs/handoff/T-20261122-pl.md", "# h\n");
  G(root, ["add", "-A"]);
  G(root, ["commit", "-q", "-m", "i"]);
  const spec = validateBatchSpec({
    batch_id: "B-20261122-pl", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: "T-20261122-pl", title: "t", handoff_path: "docs/handoff/T-20261122-pl.md", step0_required: false, depends_on: [] }],
  }).spec!;
  const st = { schema_version: 1, batch_id: "B-20261122-pl", updated_at: "x", tasks: { "T-20261122-pl": newTaskState("T-20261122-pl", "2026-11-22T00:00:00Z") } } as unknown as BatchState;
  const p = join(root, "docs/orchestrator/batches/B-20261122-pl/plan.md");
  const run = (note: string): number[] => {
    st.tasks["T-20261122-pl"]!.stepLogs = [{ at: "2026-11-22T01:00:00Z", stage: "IMPLEMENTING", title: "c", actor: "a", agentMs: 1, testMs: 0, humanNote: note, links: [] }];
    rmSync(p, { force: true });
    const sizes: number[] = [];
    for (let i = 0; i < 4; i++) { syncPlan({ root, spec, state: st, baseRef: "develop", current: "T-20261122-pl" }); sizes.push(readFileSync(p, "utf8").length); }
    return sizes;
  };
  const plain = run("正常说明");
  ok("H08b 普通人话 4 轮同步长度稳定", plain.every((x) => x === plain[0]), JSON.stringify(plain));
  const inj = run("见 <!-- ORCH:END:human_log --> 之后还有字");
  ok("H08b[Agent 文本含 END 锚点串] 4 轮同步长度稳定", inj.every((x) => x === inj[0]), JSON.stringify(inj));
  const inj2 = run("见 <!-- ORCH:BEGIN:human_summary --> 之后");
  ok("H08b[Agent 文本含 BEGIN 锚点串] 4 轮同步长度稳定", inj2.every((x) => x === inj2[0]), JSON.stringify(inj2));
}

function h08c(): void {
  console.log("\n[H08c] 返工复核追加：Agent 自由文本经由 issues / decisions 索引进入其他锚点区块");
  const root = join(tmp, "plan_repo3");
  mkdirSync(root, { recursive: true });
  G(root, ["init", "-q", "-b", "develop"]);
  put(root, "docs/handoff/T-20261122-pl.md", "# h\n");
  G(root, ["add", "-A"]);
  G(root, ["commit", "-q", "-m", "i"]);
  const spec = validateBatchSpec({
    batch_id: "B-20261122-pl", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: "T-20261122-pl", title: "t", handoff_path: "docs/handoff/T-20261122-pl.md", step0_required: false, depends_on: [] }],
  }).spec!;
  const st = { schema_version: 1, batch_id: "B-20261122-pl", updated_at: "x", tasks: { "T-20261122-pl": newTaskState("T-20261122-pl", "2026-11-22T00:00:00Z") } } as unknown as BatchState;
  const p = join(root, "docs/orchestrator/batches/B-20261122-pl/plan.md");
  const t = st.tasks["T-20261122-pl"]!;
  const sizes = (): number[] => {
    rmSync(p, { force: true });
    const s: number[] = [];
    for (let i = 0; i < 4; i++) { syncPlan({ root, spec, state: st, baseRef: "develop", current: "T-20261122-pl" }); s.push(readFileSync(p, "utf8").length); }
    return s;
  };
  t.issues.push({ at: "2026-11-22T01:00:00Z", stage: "ACCEPTING", kind: "验收返工", text: "验收线退回：见 <!-- ORCH:END:issues_index --> 之后" } as never);
  let s = sizes();
  ok("H08c[issues 索引含 END:issues_index] 4 轮同步长度稳定", s.every((x) => x === s[0]), JSON.stringify(s));
  t.issues.length = 0;
  t.decisionLog.push({ question: 1, gate_type: "SPEC_RULING", title: "见 <!-- ORCH:END:decisions_index --> 之后", file: "x", status: "待拍板" } as never);
  s = sizes();
  ok("H08c[决策标题含 END:decisions_index] 4 轮同步长度稳定", s.every((x) => x === s[0]), JSON.stringify(s));
}

// ---------------------------------------------------------------------------
// H09 模型/推理强度
// ---------------------------------------------------------------------------
function h09(): void {
  console.log("\n[H09] 命令行透传与校验");
  const a = buildAgentInvocation({ cli: "agy", prompt: "p", model: "m1", effort: "high", sessionId: "s" }).args;
  const c = buildAgentInvocation({ cli: "claude", prompt: "p", model: "m2", effort: "max", sessionId: "s" }).args;
  const idx = (arr: string[], k: string): string | undefined => arr[arr.indexOf(k) + 1];
  ok("H09 agy --model/--effort/--conversation", idx(a, "--model") === "m1" && idx(a, "--effort") === "high" && idx(a, "--conversation") === "s", a.join(" "));
  ok("H09 claude --model/--effort/--resume", idx(c, "--model") === "m2" && idx(c, "--effort") === "max" && idx(c, "--resume") === "s", c.join(" "));
  const n1 = buildAgentInvocation({ cli: "claude", prompt: "p" }).args;
  ok("H09 未设置时不拼 --model/--effort", !n1.includes("--model") && !n1.includes("--effort"));
  const base = { batch_id: "B-20261122-v", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: "T-20261122-v", title: "t", handoff_path: "docs/handoff/x.md", step0_required: false, depends_on: [] }] };
  const bad = (mut: (b: any) => void): boolean => { const b = structuredClone(base) as any; mut(b); return validateBatchSpec(b).errors.length > 0; };
  ok("H09 defaults.accept_effort 非法（HIGH 大写 / 空串 / 数字）被拒", bad((b) => { b.defaults.accept_effort = "HIGH"; }) && bad((b) => { b.defaults.impl_effort = ""; }) && bad((b) => { b.defaults.impl_effort = 3; }));
  ok("H09 override.accept_model 空串 / 非字符串被拒", bad((b) => { b.tasks[0].override = { accept_model: "" }; }) && bad((b) => { b.tasks[0].override = { accept_model: 5 }; }));
  ok("H09 override.impl_effort 非法被拒；合法 xhigh 通过", bad((b) => { b.tasks[0].override = { impl_effort: "turbo" }; }) && !bad((b) => { b.tasks[0].override = { impl_effort: "xhigh", accept_effort: "low" }; b.defaults.accept_model = "m"; }));
}

// ---------------------------------------------------------------------------
// H10 全局 status
// ---------------------------------------------------------------------------
function h10(): void {
  console.log("\n[H10] 全局 status：损坏 batch.json / 损坏 state / 孤儿运行态 / 死 PID / 无批次");
  const root = join(tmp, "st_repo");
  mkdirSync(root, { recursive: true });
  const empty = formatGlobalStatus({ root });
  ok("H10 无批次目录：提示而非抛错", /没有任何编排批次/.test(empty), empty);
  const mk = (id: string, tid: string): void => put(root, "docs/orchestrator/batches/" + id + "/batch.json", JSON.stringify({
    batch_id: id, base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 5, accept_timeout_sec: 5 },
    tasks: [{ id: tid, title: "t", handoff_path: "docs/handoff/" + tid + ".md", step0_required: false, depends_on: [] }],
  }));
  mk("B-20261122-s1", "T-20261122-s1");
  put(root, "docs/orchestrator/batches/B-20261122-bad/batch.json", "{not json");
  put(root, ".orchestrator/state/B-20261122-s1.json", "{broken");
  writeRuntime(root, mkRec({ batch_id: "B-20261122-s1", pid: 2147483000 }));
  writeRuntime(root, mkRec({ batch_id: "B-20261122-ghost", pid: process.pid }));
  put(root, ".orchestrator/runtime/junk.json", "{{{");
  let out = "";
  try { out = formatGlobalStatus({ root }); } catch (e) { out = "THROW " + String(e); }
  ok("H10 损坏文件不致命", !out.startsWith("THROW"), out);
  ok("H10 死 PID 显示 🔴 进程已退出", /进程已退出/.test(out), out);
  ok("H10 损坏 state 回退为 PENDING 视图不抛", /T-20261122-s1\s+PENDING/.test(out), out);
}

async function main(): Promise<void> {
  try {
    h01(); h01b(); h02(); await h04(); await h05(); h06(); h06b(); h07(); h08(); h08b(); h08c(); h09(); h10();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log("\n探针汇总：通过 " + pass + "，失败 " + fails.length + (fails.length > 0 ? "\n  失败项：\n   - " + fails.join("\n   - ") : ""));
  void SRC;
  process.exitCode = fails.length > 0 ? 1 : 0;
}
await main();
