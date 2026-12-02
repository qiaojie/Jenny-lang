// 验收留出探针 A（T-20261202-orch-rate-limit-wait，claude-acceptance 2026-12-03）：真实事故样本回放 + 解析边界 + 真实 LocalRunner
// 运行：复制到 tools/tests/_acc_rl_probe_a.ts（相对导入 ../orchestrator/），，node tools/tests/<本文件>（REAL_LOGS / REAL_TRANSCRIPT 环境变量指向真实样本，缺省跳过 H01/H02/H03）
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LocalRunner, claudeTranscriptPath, detectRateLimit, parseResetAt, receiptFromTranscript } from "../orchestrator/runner_local.ts";

let pass = 0; const fails: string[] = [];
const expect = (name: string, ok: boolean, detail = ""): void => { if (ok) { pass++; console.log("  ok    " + name); } else { fails.push(name + " :: " + detail); console.log("  FAIL  " + name + " :: " + detail); } };

async function main(): Promise<void> {
  const logs = (process.env["REAL_LOGS"] ?? "").split(":").filter((x) => x !== "");
  // H01 真实撞限信封回放（2026-12-02 12:26 / 12:31，2026-11-28 11:33）
  const want: Record<string, string> = { "2026-12-02T12-26-53-013Z": "2026-12-02T13:20:00.000Z", "2026-12-02T12-31-26-205Z": "2026-12-02T13:20:00.000Z", "2026-11-28T11-33-50-373Z": "2026-11-28T11:40:00.000Z" };
  for (const f of logs) {
    const stamp = /(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)/.exec(f)![1]!;
    const now = new Date(stamp.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/, "T$1:$2:$3.$4Z"));
    const r = detectRateLimit(readFileSync(f, "utf8"), "", "claude", now);
    expect("H01 真实信封 " + stamp + " → 撞限，恢复时刻 " + want[stamp], r?.resetAt === want[stamp] && (r?.message ?? "").includes("5-hour limit"), JSON.stringify(r));
  }
  // H02 真实会话记录回放：事故那次续接会话里只有 12:18 的旧回执
  const tr = process.env["REAL_TRANSCRIPT"];
  if (tr !== undefined && existsSync(tr)) {
    const j = readFileSync(tr, "utf8");
    const s1 = Date.parse("2026-12-02T12:26:53.013Z") - 2000, s2 = Date.parse("2026-12-02T12:31:26.205Z") - 2000;
    expect("H02 真实会话记录：不传 sinceMs 复现事故（捡到旧回执）", receiptFromTranscript(j) !== undefined);
    expect("H02 真实会话记录：12:26 / 12:31 两次调用的 sinceMs 下都取不到旧回执", receiptFromTranscript(j, s1) === undefined && receiptFromTranscript(j, s2) === undefined);
    // H03 真实 LocalRunner + fake claude 原样输出真实信封 + 真实会话记录副本
    const dir = mkdtempSync(join(tmpdir(), "acc_rl_"));
    const bin = join(dir, "bin"), home = join(dir, "home"), cwd = join(dir, "wt"), repo = join(dir, "repo");
    for (const p of [bin, home, cwd, repo]) mkdirSync(p, { recursive: true });
    const env = logs.find((f) => f.includes("12-31-26"))!;
    copyFileSync(env, join(dir, "env.json"));
    writeFileSync(join(bin, "claude"), "#!/usr/bin/env bash\ncat " + JSON.stringify(join(dir, "env.json")) + "\nexit 1\n");
    chmodSync(join(bin, "claude"), 0o755);
    const sid = "e9b3f016-68ed-4092-bf70-2a5c6666edf4";
    const tp = claudeTranscriptPath(cwd, sid, home);
    mkdirSync(dirname(tp), { recursive: true });
    copyFileSync(tr, tp);
    const runner = new LocalRunner({ repoRoot: repo, worktreesRoot: join(dir, "wts"), env: { PATH: bin + ":" + (process.env["PATH"] ?? ""), HOME: home } });
    const r = await runner.runAgent({ cli: "claude", cwd, prompt: "开工", schemaPath: "s.json", timeoutSec: 20, sessionId: sid, tag: { batchId: "B-acc", taskId: "T-acc", stage: "ACCEPTING" } });
    expect("H03 真实入口 LocalRunner：真实信封 + 真实会话记录 → rateLimit（13:20Z 之后），无回执", r.receipt === undefined && r.rateLimit !== undefined && (r.error ?? "").startsWith("额度上限"), JSON.stringify(r));
  } else console.log("  skip  H02/H03（无 REAL_TRANSCRIPT）");

  // H04 parseResetAt 边界
  const now = new Date("2026-12-02T12:00:00Z");
  expect("H04 12pm → 正午（东京 12:00 已过 → 次日 03:00Z）", parseResetAt("resets 12pm (Asia/Tokyo)", now) === "2026-12-03T03:00:00.000Z", String(parseResetAt("resets 12pm (Asia/Tokyo)", now)));
  expect("H04 12am → 午夜（东京次日 00:00 = 15:00Z）", parseResetAt("resets 12am (Asia/Tokyo)", now) === "2026-12-02T15:00:00.000Z", String(parseResetAt("resets 12am (Asia/Tokyo)", now)));
  expect("H04 “10:20 PM” 大写带空格", parseResetAt("resets 10:20 PM (Asia/Tokyo)", now) === "2026-12-02T13:20:00.000Z", String(parseResetAt("resets 10:20 PM (Asia/Tokyo)", now)));
  expect("H04 全写月份 “December 5, 3pm”", parseResetAt("resets December 5, 3pm (Asia/Tokyo)", now) === "2026-12-05T06:00:00.000Z", String(parseResetAt("resets December 5, 3pm (Asia/Tokyo)", now)));
  const nye = new Date("2026-12-31T14:30:00Z"); // 东京 2026-12-31 23:30
  expect("H04 跨年：东京 12-31 23:30，“Jan 1, 5am” → 2026-12-31T20:00Z（即东京 2027-01-01 05:00）", parseResetAt("resets Jan 1, 5am (Asia/Tokyo)", nye) === "2026-12-31T20:00:00.000Z", String(parseResetAt("resets Jan 1, 5am (Asia/Tokyo)", nye)));
  expect("H04 跨年钟点：东京 12-31 23:30，“1am” → 2026-12-31T16:00Z", parseResetAt("resets 1am (Asia/Tokyo)", nye) === "2026-12-31T16:00:00.000Z", String(parseResetAt("resets 1am (Asia/Tokyo)", nye)));
  expect("H04 UTC 时区名", parseResetAt("resets 3pm (UTC)", now) === "2026-12-02T15:00:00.000Z", String(parseResetAt("resets 3pm (UTC)", now)));
  const dst = parseResetAt("resets 3am (America/New_York)", new Date("2026-03-08T05:00:00Z")); // 纽约 03-08 00:00，当日 2→3 点跳变
  expect("H04 夏令时开始当天 3am 纽约 = 07:00Z", dst === "2026-03-08T07:00:00.000Z", String(dst));
  const amb = parseResetAt("resets 1:30am (America/New_York)", new Date("2026-11-01T03:00:00Z"));
  expect("H04 夏令时结束当天（重复钟点）不抛异常且落在 05:30Z/06:30Z 之一", amb === "2026-11-01T05:30:00.000Z" || amb === "2026-11-01T06:30:00.000Z", String(amb));
  expect("H04 不带时区 / 24 小时制 → undefined（交给试探间隔）", parseResetAt("resets 10pm", now) === undefined && parseResetAt("resets 22:00 (Asia/Tokyo)", now) === undefined);

  // H05 detectRateLimit 反例与 cli 口径
  const e = (o: Record<string, unknown>): string => JSON.stringify({ type: "result", session_id: "s", ...o });
  expect("H05 claude：529 overloaded（is_error）不算撞限", detectRateLimit(e({ is_error: true, api_error_status: 529, api_error_type: "overloaded_error", result: "Overloaded" }), "", "claude", now) === undefined);
  expect("H05 claude：is_error=false 但带 api_error_status 429 残留字段 → 不算", detectRateLimit(e({ is_error: false, api_error_status: 429, result: "{}" }), "", "claude", now) === undefined);
  expect("H05 claude：stderr 里的 429 文本不算（只认信封）", detectRateLimit("not json", "HTTP 429 rate limit", "claude", now) === undefined);
  expect("H05 claude：只有 api_error=usage_limit_reached 也认", detectRateLimit(e({ is_error: true, api_error: "usage_limit_reached", result: "You've hit your limit · resets 8pm (Asia/Tokyo)" }), "", "claude", now)?.resetAt === "2026-12-03T11:00:00.000Z");
  expect("H05 claude：信封前有杂行（日志行 + JSON）仍识别", detectRateLimit("warn: something\n" + e({ is_error: true, api_error_status: 429, result: "x" }), "", "claude", now)?.message === "x", JSON.stringify(detectRateLimit("warn: something\n" + e({ is_error: true, api_error_status: 429, result: "x" }), "", "claude", now)));
  expect("H05 agy：stdout 里 “Rate-Limit” 也认、提示截 300 字", (detectRateLimit("x".repeat(10) + " Rate-Limit hit " + "y".repeat(400), "", "agy", now)?.message.length ?? 0) === 300);

  console.log("\n探针 A：通过 " + pass + "，失败 " + fails.length);
  process.exitCode = fails.length === 0 ? 0 : 1;
}
await main();
