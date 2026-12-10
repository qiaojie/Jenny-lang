// ============================================================================
// orchestrator_v1_1_test —— 编排器 V1.1 升级自动化单测（T-20261122-orchestrator-v1-1，设计附录 C）
//
// 用法：node tools/tests/orchestrator_v1_1_test.ts
//   覆盖 V1.1 全部 8 项能力（工作树与 git archive 无 .git 导出副本双姿态均可裸跑）：
//   1 后台拉起（--fg 透传、同批防双开）、心跳文件写入与停止状态更新
//   2 看门狗 watch（健康 0、dead_pid 2 + 去重 1 次 🔴 卡片、stale_heartbeat 2、crashed 报警）
//   3 无参数全局 status（扫描多批次、过滤全 MERGED、--all、高亮 BLOCKED_HUMAN 与 READY_TO_MERGE）
//   4 模型与推理强度透传（agy / claude --model / --effort）与 validateBatchSpec 枚举校验
//   5 parseAgentOutput + 状态机增量去重（agy 同会话累计差分、claude usage 累加 + usd 差分）与 agentMs/testMs 计时
//   6 两段式 plan.md（附 1 永不覆盖、附 2 按步人话+账单、附 3 汇总、tickets.ts 与 validate 零警告、V1 平滑升级）
//   7 飞书卡片（🔵 开工卡、🟢 完成卡无预期外省略“需留意”、sanitizeLarkMd 泛型保护与无双句号、隐私脱敏与去源码/diff）
//   8 accept_rules：checkAcceptanceChange 单元（缓存与源码越界、台账只追加、交接单只许追加、提案状态行）、验收分支 pre-commit 钩子当场拒绝、提示词与规则一致
//   23～26 Wave 1 出口流程摩擦（T-20261128-orch-wave1-friction）：开跑前待确认标记与 validate / doPending 拦截、PENDING 决策单同步进 worktree 与 choiceLabel、
//          设计卡两节提示词与铁律 5 刹车、patch_census R 列设计卡条款号列表
//   27 Wave 2 出口流程摩擦（T-20261202-orch-wave2-friction）：长命令显式超时、合并步 *-check 命令、impact_scan 基准新带入文件、报告名、验收工作树外的决策单
// ============================================================================

import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { main as cli } from "../orchestrator.ts";
import {
  isBatchRunning, readRuntime, runWatchdog, startRuntimeTracker, writeRuntime,
  type RuntimeRecord,
} from "../orchestrator/daemon.ts";
import {
  MemoryNotifier, cardText, renderDoneCard, renderStartCard, renderTimeoutWarningCard, renderWatchdogCard, sanitizeLarkMd,
} from "../orchestrator/notifier_lark.ts";
import { formatLocalTime, summarizeTestLinks, syncPlan } from "../orchestrator/plan_sync.ts";
import { extractFuzzDefects, parseRegressSuites, renderFacts } from "../orchestrator/gates.ts";
import { promptAcceptMergeConflict, promptAccepting, promptAcceptWriteFix, promptImplementing, promptStep0Impl, promptStep0Review } from "../orchestrator/prompts.ts";
import { ACCEPT_WRITE_RULES, checkAcceptanceChange, renderAcceptWriteRules } from "../orchestrator/accept_rules.ts";
import { hookPreCommit } from "../preflight.ts";
import { CLAUDE_ALLOWED_TOOLS, CLAUDE_DISALLOWED_TOOLS, CLAUDE_READONLY_TOOLS, CLAUDE_STEP0_REVIEW_TOOLS, LocalRunner, TRANSCRIPT_FALLBACK_FRICTION, buildAgentInvocation, claudeTranscriptPath, detectRateLimit, lastStructuredOutput, parseAgentOutput, parseResetAt, receiptFromTranscript } from "../orchestrator/runner_local.ts";
import {
  applyDecision, applyTelemetryDelta, buildDeltaSummary, createContext, decideTask, decidedNotesForAccept, formatGlobalStatus, formatStatus, retryTask, runBatch,
} from "../orchestrator/state_machine.ts";
import * as storeNs from "../orchestrator/store.ts";
import { batchSeedRange, detectPrestartAnomalies, parsePlanExecStatuses, planTaskIds, rebuildBatchState, validateBatchDir } from "../orchestrator/store.ts";
import { deriveTicketState, isImplCommit } from "../tickets.ts";
import {
  AGENT_RECEIPT_SCHEMA, formatModelSpec, newTaskState, normalizeReceipt, resolveModelEffort, validateBatchSpec,
  type AgentReceipt, type RunAgentOpts, type RunAgentResult, type TaskState,
} from "../orchestrator/types.ts";

let passed = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log("  ok    " + name); return; }
  failures.push(name);
  console.log("  FAIL  " + name + (detail === "" ? "" : "\n        " + detail.slice(-1200).split("\n").join("\n        ")));
}

const byScript = resolve(import.meta.dirname, "../..");
const srcRoot = existsSync(join(byScript, "compiler/src/jenny.ts")) ? byScript : null;
if (srcRoot === null) { console.error("找不到源码树：脚本不在 tools/tests/ 下"); process.exit(1); }
const TICKETS = join(srcRoot, "tools/tickets.ts");
const tmp = mkdtempSync(join(tmpdir(), "jenny_orch_v11_"));

const ID = ["-c", "user.name=v11test", "-c", "user.email=v11test@example.invalid"];
function G(cwd: string, args: readonly string[]): string {
  const r = spawnSync("git", [...ID, ...args], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + " 失败：" + (r.stderr ?? ""));
  return r.stdout ?? "";
}
const put = (root: string, rel: string, text: string): void => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const get = (root: string, rel: string): string => readFileSync(join(root, rel), "utf8");

function commitIn(cwd: string, agent: string, task: string, subject: string): string {
  G(cwd, ["add", "-A"]);
  G(cwd, ["commit", "-q", "--no-verify", "-m", "[" + agent + "] " + subject + "\n\nAgent: " + agent + "\nTask: " + task + "\n"]);
  return G(cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
}

/** 模拟验收线在验收 worktree 里自己提交产出（有改动才提交） */
function commitAcc(cwd: string, task: string): void {
  if (existsSync(join(cwd, ".git")) && G(cwd, ["status", "--porcelain"]).trim() !== "") commitIn(cwd, "claude-acceptance", task, "docs(tests): 验收产出（模拟）");
}

// ---------------------------------------------------------------------------
// 1. 后台拉起（--fg 透传、同批防双开）、心跳文件写入与停止状态更新
// ---------------------------------------------------------------------------

async function case1(): Promise<void> {
  console.log("\n[1] 默认后台运行、--fg 透传、同批防双开与心跳状态更新");
  const repo = join(tmp, "c1_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "docs/handoff/T-20261122-bg.md", "# T-20261122-bg：后台测试\n");
  put(repo, "docs/orchestrator/batches/B-20261122-bg/batch.json", JSON.stringify({
    batch_id: "B-20261122-bg", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261122-bg", title: "后台测试", handoff_path: "docs/handoff/T-20261122-bg.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-bg/plan.md", "# 批次\n\n### 1. 任务总表\n\n<!-- ORCH:BEGIN:tasks -->\n| T-20261122-bg | 后台测试 | 待指派 |\n<!-- ORCH:END:tasks -->\n");
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);

  // 1a. 默认后台拉起（注入 spawnDaemon 捕获传参）
  const spawned: { batchId: string; argv: readonly string[]; logPath: string }[] = [];
  const out1: string[] = [];
  const code1 = await cli(["run", "B-20261122-bg"], {
    cwd: repo,
    out: (s) => out1.push(s),
    spawnDaemon: (o) => { spawned.push({ batchId: o.batchId, argv: o.argv, logPath: o.logPath }); return { pid: 42424 }; },
  });
  expect("run 默认后台拉起：返回 0，透传 --fg，输出 PID 与 daemon.log 路径", code1 === 0 && spawned.length === 1 && spawned[0]!.argv.includes("--fg") && out1.join("\n").includes("42424") && out1.join("\n").includes("daemon.log"), out1.join("\n"));

  // 1b. 心跳 tracker：启动写 running，更新 stage，定时器刷新 heartbeat_at，stop 置 stopped
  let tick = 1000;
  const tracker = startRuntimeTracker({
    root: repo, batchId: "B-20261122-bg", logPath: ".orchestrator/logs/B-20261122-bg/daemon.log",
    heartbeatIntervalMs: 30, now: () => new Date(1700000000000 + (tick += 1000)),
  });
  const rStart = readRuntime(repo, "B-20261122-bg");
  expect("心跳启动写入 running 状态与当前 PID", rStart !== null && rStart.status === "running" && rStart.pid === process.pid, JSON.stringify(rStart));
  tracker.update("T-20261122-bg", "IMPLEMENTING");
  await new Promise((r) => setTimeout(r, 80));
  const rMid = readRuntime(repo, "B-20261122-bg");
  expect("心跳定时器刷新 heartbeat_at，且 update 同步更新 task_id 与 stage", rMid !== null && rMid.task_id === "T-20261122-bg" && rMid.stage === "IMPLEMENTING" && rMid.heartbeat_at !== rStart!.heartbeat_at, JSON.stringify(rMid));

  // 1c. 同批防双开：当同批次已有存活 PID（此处用当前活着的 process.pid，且检查 isBatchRunning）
  expect("isBatchRunning 识别存活中的同批次进程", isBatchRunning(repo, "B-20261122-bg") !== null);
  const outDup: string[] = [];
  const codeDup = await cli(["run", "B-20261122-bg"], {
    cwd: repo,
    out: (s) => outDup.push(s),
    spawnDaemon: () => ({ pid: 99999 }),
  });
  expect("同批次已有存活 PID 时拒绝二次后台启动（退出码 1）", codeDup === 1 && /已在运行|运行中|双开/.test(outDup.join("\n")), outDup.join("\n"));

  tracker.stop();
  const rStop = readRuntime(repo, "B-20261122-bg");
  expect("正常结束时 status 置为 stopped", rStop !== null && rStop.status === "stopped", JSON.stringify(rStop));

  // 1d. 后台拉起前预检：不存在的批次直接返回 1，不拉起、不留运行态记录
  const badSpawned: string[] = [];
  const outBad: string[] = [];
  const codeBad = await cli(["run", "B-20261122-nonexistent"], {
    cwd: repo,
    out: (s) => outBad.push(s),
    spawnDaemon: (o) => { badSpawned.push(o.batchId); return { pid: 88888 }; },
  });
  expect("不存在的批次默认后台直接返回 1，不拉起也不留运行态记录",
    codeBad === 1 && badSpawned.length === 0 && readRuntime(repo, "B-20261122-nonexistent") === null,
    outBad.join("\n"));

  // decide 任务不在 BLOCKED_HUMAN 时拉起前直接返回 1
  const outDec: string[] = [];
  const codeDec = await cli(["decide", "T-20261122-bg", "--choice", "A"], {
    cwd: repo,
    out: (s) => outDec.push(s),
    spawnDaemon: (o) => { badSpawned.push(o.batchId); return { pid: 88889 }; },
  });
  expect("decide 任务不在 BLOCKED_HUMAN 时拉起前直接返回 1，不拉起后台", codeDec === 1 && badSpawned.length === 0, outDec.join("\n"));
}

// ---------------------------------------------------------------------------
// 2. 看门狗 watch
// ---------------------------------------------------------------------------

async function case2(): Promise<void> {
  console.log("\n[2] 看门狗 watch：健康 0、dead_pid / stale_heartbeat / crashed 返回 2 与告警去重");
  const repo = join(tmp, "c2_repo");
  mkdirSync(repo, { recursive: true });
  const baseNow = new Date("2026-11-22T12:00:00.000Z");

  const mkRec = (over: Partial<RuntimeRecord>): RuntimeRecord => ({
    pid: 12345, batch_id: "B-20261122-w1", task_id: "T-20261122-w1", stage: "IMPLEMENTING",
    started_at: "2026-11-22T11:30:00.000Z", heartbeat_at: "2026-11-22T11:59:30.000Z",
    log_path: ".orchestrator/logs/B-20261122-w1/daemon.log", status: "running", ...over,
  });

  // 2a. 健康（活 PID + 心跳新鲜）
  writeRuntime(repo, mkRec({}));
  const notif = new MemoryNotifier();
  const wOk = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => true });
  expect("健康运行态：watch 返回退出码 0，不发告警", wOk.exitCode === 0 && notif.sent.length === 0, JSON.stringify(wOk));

  // 2b. dead_pid：返回 2，仅发 1 次 🔴 卡片；再次巡检仍返回 2 但不重复发
  const wDead1 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => false });
  const wDead2 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => false });
  expect("dead_pid：返回 2，发 1 张 🔴 watchdog 卡片，二次巡检去重不重复发",
    wDead1.exitCode === 2 && wDead2.exitCode === 2 && notif.sent.length === 1 && notif.sent[0]!.kind === "watchdog" && cardText(notif.sent[0]!.payload).includes("【看门狗告警 / 🔴】"),
    JSON.stringify({ wDead1, wDead2, sent: notif.sent.length }));

  // 2c. stale_heartbeat（心跳停滞 > 900s）
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-w2", pid: 22222, heartbeat_at: "2026-11-22T11:30:00.000Z" }));
  // 把 w1 置为 stopped 隔离测试
  writeRuntime(repo, mkRec({ status: "stopped" }));
  notif.sent.length = 0;
  const wStale = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => true });
  expect("stale_heartbeat：心跳停滞 30 分钟 → 返回 2 并发送 🔴 告警",
    wStale.exitCode === 2 && notif.sent.length === 1 && cardText(notif.sent[0]!.payload).includes("心跳停滞"),
    JSON.stringify(wStale) + " " + (notif.sent[0] ? cardText(notif.sent[0].payload) : ""));

  // 2d. crashed（未告警的崩溃）
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-w2", status: "stopped" }));
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-w3", pid: 33333, status: "crashed", error: "TypeError: boom" }));
  notif.sent.length = 0;
  const wCrash1 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => false });
  const wCrash2 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => false });
  expect("crashed：未告警崩溃 → 返回 2 并发送 1 次 🔴 告警（含错误信息），二次巡检不重复发",
    wCrash1.exitCode === 2 && wCrash2.exitCode === 2 && notif.sent.length === 1 && cardText(notif.sent[0]!.payload).includes("TypeError: boom"),
    JSON.stringify({ wCrash1, wCrash2, sent: notif.sent.length }));

  // 2e. heartbeat_at 非法时间串（Date.parse 得 NaN）：不得判健康，必须返回 2 并按 key 去重报警
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-w3", status: "stopped" }));
  writeRuntime(repo, mkRec({ batch_id: "B-20261122-w4", pid: 44444, heartbeat_at: "not-a-valid-iso-time" }));
  notif.sent.length = 0;
  const wNan1 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => true });
  const wNan2 = await runWatchdog({ root: repo, staleSec: 900, now: () => baseNow, notifier: notif, pidCheck: () => true });
  expect("heartbeat_at 非法（NaN）：不得判健康，返回 2 并去重发送 1 次 🔴 告警",
    wNan1.exitCode === 2 && wNan2.exitCode === 2 && notif.sent.length === 1 && cardText(notif.sent[0]!.payload).includes("心跳时间戳无效"),
    JSON.stringify({ wNan1, wNan2, sent: notif.sent.length }));
}

// ---------------------------------------------------------------------------
// 3. 无参数全局 status
// ---------------------------------------------------------------------------

async function case3(): Promise<void> {
  console.log("\n[3] 无参数全局 status：扫描多批次、过滤全 MERGED、--all、高亮 BLOCKED_HUMAN 与 READY_TO_MERGE");
  const repo = join(tmp, "c3_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  const mkBatch = (bid: string, tid: string, state: TaskState, extraTask: Record<string, unknown> = {}): void => {
    put(repo, "docs/handoff/" + tid + ".md", "# " + tid + "：任务\n");
    put(repo, "docs/orchestrator/batches/" + bid + "/batch.json", JSON.stringify({
      batch_id: bid, base_branch: "origin/develop", mode: "serial",
      auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
      defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
      tasks: [{ id: tid, title: "标题 " + tid, handoff_path: "docs/handoff/" + tid + ".md", step0_required: false, depends_on: [] }],
    }));
    const ts = { ...newTaskState(tid, "2026-11-22T10:00:00.000Z"), state, branch: "orch/" + tid, ...extraTask };
    put(repo, ".orchestrator/state/" + bid + ".json", JSON.stringify({ schema_version: 1, batch_id: bid, updated_at: "2026-11-22T10:00:00.000Z", tasks: { [tid]: ts } }));
  };
  mkBatch("B-20261122-done", "T-20261122-done", "MERGED");
  mkBatch("B-20261122-blk", "T-20261122-blk", "BLOCKED_HUMAN", {
    block: { gate_type: "SPEC_RULING", red: false, title: "规范待裁定", background: "bg", evidence: "ev", options: [], resume: "IMPLEMENTING", question: 1, decisionFile: "docs/orchestrator/batches/B-20261122-blk/decisions/T-20261122-blk_Q1.md" },
  });
  mkBatch("B-20261122-rdy", "T-20261122-rdy", "READY_TO_MERGE");

  const activeOut = formatGlobalStatus({ root: repo, all: false });
  expect("默认 status 过滤全 MERGED 批次，展示活跃批次与 plan.md 路径", !activeOut.includes("B-20261122-done") && activeOut.includes("B-20261122-blk") && activeOut.includes("B-20261122-rdy") && activeOut.includes("plan.md"), activeOut);
  expect("高亮 BLOCKED_HUMAN（含决策单路径）与 READY_TO_MERGE（含分支名）",
    activeOut.includes("T-20261122-blk_Q1.md") && activeOut.includes("orch/T-20261122-rdy"), activeOut);

  const allOut = formatGlobalStatus({ root: repo, all: true });
  expect("--all 包含全 MERGED 历史批次", allOut.includes("B-20261122-done") && allOut.includes("B-20261122-blk"), allOut);

  // CLI 无参数调用
  const cliOut: string[] = [];
  const rc = await cli(["status"], { cwd: repo, out: (s) => cliOut.push(s) });
  expect("CLI `status` 无参数正常返回 0", rc === 0 && cliOut.join("\n").includes("B-20261122-blk"), cliOut.join("\n"));
}

// ---------------------------------------------------------------------------
// 4. 模型与推理强度透传 + validateBatchSpec 枚举校验
// ---------------------------------------------------------------------------

function case4(): void {
  console.log("\n[4] 模型与推理强度透传（agy / claude）与 validateBatchSpec 校验");
  const agyInv = buildAgentInvocation({ cli: "agy", prompt: "hi", model: "gemini-4-neon", effort: "high", sessionId: "s1" });
  expect("agy 透传 --model 与 --effort", agyInv.args.includes("--model") && agyInv.args[agyInv.args.indexOf("--model") + 1] === "gemini-4-neon" && agyInv.args.includes("--effort") && agyInv.args[agyInv.args.indexOf("--effort") + 1] === "high", agyInv.args.join(" "));

  const claudeInv = buildAgentInvocation({ cli: "claude", prompt: "hi", model: "opus", effort: "max", sessionId: "s2" });
  expect("claude 透传 --model 与 --effort", claudeInv.args.includes("--model") && claudeInv.args[claudeInv.args.indexOf("--model") + 1] === "opus" && claudeInv.args.includes("--effort") && claudeInv.args[claudeInv.args.indexOf("--effort") + 1] === "max", claudeInv.args.join(" "));

  // T-20261130-orch-receipt-guard：bypassPermissions 下 --allowedTools 不限制可用工具，必须显式 --disallowedTools 禁掉定时续跑 / 后台 / 子智能体
  for (const tools of [undefined, CLAUDE_STEP0_REVIEW_TOOLS, CLAUDE_READONLY_TOOLS]) {
    const inv = buildAgentInvocation({ cli: "claude", prompt: "hi", ...(tools === undefined ? {} : { allowedTools: tools }) });
    const dis = inv.args[inv.args.indexOf("--disallowedTools") + 1] ?? "";
    expect("claude（allowedTools=" + (tools ?? "默认") + "）带 --disallowedTools，且禁 ScheduleWakeup / CronCreate / Monitor / Agent",
      inv.args.includes("--disallowedTools") && dis === CLAUDE_DISALLOWED_TOOLS && ["ScheduleWakeup", "CronCreate", "Monitor", "Agent"].every((n) => dis.split(",").includes(n)), inv.args.join(" "));
  }
  expect("agy 不带 --disallowedTools", !agyInv.args.includes("--disallowedTools"), agyInv.args.join(" "));

  // 回执兜底：最终输出是普通文字时，从会话记录里取最后一次 StructuredOutput
  const rcOk = { verdict: "PASS_WITH_NOTES", commit: "960626e2", summary: "s", unexpected_notes: [], process_friction: ["已有摩擦"] };
  const toolUse = (input: unknown): string => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "StructuredOutput", input }] } });
  const jsonl = [toolUse({ verdict: "PASS", commit: "aaa", summary: "旧", unexpected_notes: [] }), JSON.stringify({ type: "user", message: { content: "继续" } }), toolUse(rcOk), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "普通文字总结" }] } })].join("\n");
  expect("lastStructuredOutput 取最后一次调用", (lastStructuredOutput(jsonl) as { commit?: string } | undefined)?.commit === "960626e2");
  const fb = receiptFromTranscript(jsonl);
  expect("receiptFromTranscript 得到合法回执，并在 process_friction 末尾追加兜底说明（保留原有条目）",
    fb?.verdict === "PASS_WITH_NOTES" && fb.process_friction?.[0] === "已有摩擦" && fb.process_friction?.[fb.process_friction.length - 1] === TRANSCRIPT_FALLBACK_FRICTION, JSON.stringify(fb));
  expect("会话记录里没有 StructuredOutput / 回执非法 → undefined",
    receiptFromTranscript(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "x" }] } })) === undefined && receiptFromTranscript(toolUse({ verdict: "MAYBE" })) === undefined);
  expect("最终输出是普通文字时 parseAgentOutput 仍判失败（兜底在 runAgent 层，不放宽信封解析）",
    parseAgentOutput(JSON.stringify({ session_id: "e6", result: "普通文字总结" })).receipt === undefined);
  expect("claudeTranscriptPath 按 claude 规则编码 cwd",
    claudeTranscriptPath("/home/u/workspace/.worktrees/jenny/orch-T-1-acc", "sid", "/home/u") === "/home/u/.claude/projects/-home-u-workspace--worktrees-jenny-orch-T-1-acc/sid.jsonl");

  // 合写格式自动拆参：claude 拆出 --model 与 --effort，agy 原样透传自带档位后缀的模型名
  const claudeCombined1 = buildAgentInvocation({ cli: "claude", prompt: "hi", model: "opus-high" });
  expect("claude 合写 opus-high 自动拆为 --model opus --effort high",
    claudeCombined1.args[claudeCombined1.args.indexOf("--model") + 1] === "opus" &&
    claudeCombined1.args[claudeCombined1.args.indexOf("--effort") + 1] === "high",
    claudeCombined1.args.join(" "));

  const claudeCombined2 = buildAgentInvocation({ cli: "claude", prompt: "hi", model: "opus-5.5-high" });
  expect("claude 合写 opus-5.5-high 自动规范为 --model claude-opus-5-5 --effort high",
    claudeCombined2.args[claudeCombined2.args.indexOf("--model") + 1] === "claude-opus-5-5" &&
    claudeCombined2.args[claudeCombined2.args.indexOf("--effort") + 1] === "high",
    claudeCombined2.args.join(" "));

  const claudeCombined3 = buildAgentInvocation({ cli: "claude", prompt: "hi", model: "claude-opus-5-5-medium" });
  expect("claude 合写 claude-opus-5-5-medium 自动拆为 --model claude-opus-5-5 --effort medium",
    claudeCombined3.args[claudeCombined3.args.indexOf("--model") + 1] === "claude-opus-5-5" &&
    claudeCombined3.args[claudeCombined3.args.indexOf("--effort") + 1] === "medium",
    claudeCombined3.args.join(" "));

  const agyCombined = buildAgentInvocation({ cli: "agy", prompt: "hi", model: "gemini-4-neon-high" });
  expect("agy 合写 gemini-4-neon-high 原样透传 --model 且不重复附加 --effort",
    agyCombined.args[agyCombined.args.indexOf("--model") + 1] === "gemini-4-neon-high" &&
    !agyCombined.args.includes("--effort"),
    agyCombined.args.join(" "));

  expect("formatModelSpec 统一合写格式（不重复后缀、不用斜杠拆写）",
    formatModelSpec("gemini-4-neon-high", undefined) === "gemini-4-neon-high" &&
    formatModelSpec("gemini-4-neon-high", "high") === "gemini-4-neon-high" &&
    formatModelSpec("gemini-4-neon", "medium") === "gemini-4-neon-medium" &&
    formatModelSpec("opus", "high") === "opus-high" &&
    formatModelSpec("claude-opus-5-5", "high") === "claude-opus-5-5-high" &&
    resolveModelEffort("claude", "sonnet-5.5-low").model === "claude-sonnet-5-5",
    JSON.stringify({
      a: formatModelSpec("gemini-4-neon-high", "high"),
      b: formatModelSpec("opus", "high"),
      c: formatModelSpec("claude-opus-5-5", "high"),
    }));

  const baseRaw = {
    batch_id: "B-20261122-m1", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_model: "gemini-4-neon", impl_effort: "medium", accept_model: "opus", accept_effort: "high" },
    tasks: [{ id: "T-20261122-m1", title: "m1", handoff_path: "docs/handoff/T-20261122-m1.md", step0_required: false, depends_on: [] }],
  };
  const ok = validateBatchSpec(baseRaw);
  expect("合法模型与推理强度通过 validateBatchSpec", ok.errors.length === 0 && ok.spec?.defaults.impl_effort === "medium" && ok.spec?.defaults.accept_model === "opus" && ok.spec?.defaults.accept_effort === "high", JSON.stringify(ok));

  const bad1 = validateBatchSpec({ ...baseRaw, defaults: { ...baseRaw.defaults, impl_effort: "ultra" } });
  expect("非法 impl_effort（ultra）被 validateBatchSpec 拒绝", bad1.errors.length > 0 && bad1.errors.some((e) => e.includes("impl_effort")), JSON.stringify(bad1.errors));

  const bad2 = validateBatchSpec({ ...baseRaw, defaults: { ...baseRaw.defaults, accept_effort: "turbo" } });
  expect("非法 accept_effort（turbo）被 validateBatchSpec 拒绝", bad2.errors.length > 0 && bad2.errors.some((e) => e.includes("accept_effort")), JSON.stringify(bad2.errors));

  const bad3 = validateBatchSpec({
    ...baseRaw,
    tasks: [{ ...baseRaw.tasks[0], override: { accept_effort: "bogus" } }],
  });
  expect("task.override 中非法 accept_effort 也被拒绝", bad3.errors.length > 0 && bad3.errors.some((e) => e.includes("accept_effort")), JSON.stringify(bad3.errors));
}

// ---------------------------------------------------------------------------
// 5. parseAgentOutput + agy/claude 续接去重 + 精确耗时统计
// ---------------------------------------------------------------------------

function case5(): void {
  console.log("\n[5] parseAgentOutput Native Token / USD 提取与 agy / claude 续接去重");
  const agyOut1 = JSON.stringify({
    conversation_id: "agy-sess-1",
    usage: { input_tokens: 70000, output_tokens: 20000, thinking_tokens: 10000, cache_read_tokens: 50000, total_tokens: 100000 },
    structured_output: { verdict: "PASS", commit: "aaaa1111", summary: "s1", human_note: "第一轮人话说明。", unexpected_notes: [] },
  });
  const agyOut2 = JSON.stringify({
    conversation_id: "agy-sess-1",
    usage: { input_tokens: 130000, output_tokens: 35000, thinking_tokens: 15000, cache_read_tokens: 90000, total_tokens: 180000 },
    structured_output: { verdict: "PASS", commit: "bbbb2222", summary: "s2", human_note: "第二轮人话说明。", unexpected_notes: [] },
  });
  const pAgy1 = parseAgentOutput(agyOut1, "agy");
  const pAgy2 = parseAgentOutput(agyOut2, "agy");
  expect("parseAgentOutput 解析 agy usage 与 human_note",
    pAgy1.receipt?.human_note === "第一轮人话说明。" && pAgy1.telemetry?.usage?.total_tokens === 100000 && pAgy1.telemetry?.usage?.thinking_tokens === 10000,
    JSON.stringify(pAgy1));

  const ts = newTaskState("T-20261122-tel", "2026-11-22T00:00:00.000Z");
  const d1 = applyTelemetryDelta(ts, "agy", pAgy1.sessionId, pAgy1.telemetry);
  const d2 = applyTelemetryDelta(ts, "agy", pAgy2.sessionId, pAgy2.telemetry);
  expect("agy 同会话续接去重：第 1 轮 100k，第 2 轮累计 180k → 第 2 轮增量 80k，任务总计 180k",
    d1.usageDelta?.total_tokens === 100000 && d2.usageDelta?.total_tokens === 80000 && ts.usageTotals?.agy?.usage.total_tokens === 180000 && d2.usageDelta?.thinking_tokens === 5000,
    JSON.stringify({ d1, d2, tot: ts.usageTotals?.agy }));

  const claudeOut1 = JSON.stringify({
    session_id: "cl-sess-1",
    num_turns: 4,
    total_cost_usd: 0.42,
    modelUsage: { "claude-opus-4-5": { inputTokens: 1000 } },
    usage: { input_tokens: 10000, output_tokens: 2000, cache_creation_input_tokens: 5000, cache_read_input_tokens: 30000, output_tokens_details: { thinking_tokens: 800 } },
    structured_output: { verdict: "REWORK", commit: null, summary: "rework", human_note: "首轮退回人话。", unexpected_notes: [], rework_items: ["修 X"] },
  });
  const claudeOut2 = JSON.stringify({
    session_id: "cl-sess-1",
    num_turns: 3,
    total_cost_usd: 0.70,
    modelUsage: { "claude-opus-4-5": { inputTokens: 800 } },
    usage: { input_tokens: 8000, output_tokens: 1500, cache_creation_input_tokens: 1000, cache_read_input_tokens: 20000, output_tokens_details: { thinking_tokens: 500 } },
    structured_output: { verdict: "PASS", commit: null, summary: "pass", human_note: "复核通过人话。", unexpected_notes: [] },
  });
  const pCl1 = parseAgentOutput(claudeOut1, "claude");
  const pCl2 = parseAgentOutput(claudeOut2, "claude");
  expect("parseAgentOutput 解析 claude usage、total_cost_usd、num_turns 与 modelUsage 首键",
    pCl1.telemetry?.model === "claude-opus-4-5" && pCl1.telemetry?.costUsd === 0.42 && pCl1.telemetry?.numTurns === 4 && pCl1.telemetry?.usage?.thinking_tokens === 800,
    JSON.stringify(pCl1));

  const cd1 = applyTelemetryDelta(ts, "claude", pCl1.sessionId, pCl1.telemetry);
  const cd2 = applyTelemetryDelta(ts, "claude", pCl2.sessionId, pCl2.telemetry);
  const usdClose = (a: number | undefined, b: number): boolean => a !== undefined && Math.abs(a - b) < 1e-6;
  expect("claude 续接混合口径去重：usage 逐次累加（10k+8k=18k input），total_cost_usd 按 session 差分（0.42 → 0.70 增量 0.28，总计 0.70）",
    cd1.usageDelta?.input_tokens === 10000 && cd2.usageDelta?.input_tokens === 8000 && ts.usageTotals?.claude?.usage.input_tokens === 18000 &&
    usdClose(cd1.costUsdDelta, 0.42) && usdClose(cd2.costUsdDelta, 0.28) && usdClose(ts.usageTotals?.claude?.costUsd, 0.70),
    JSON.stringify({ cd1, cd2, tot: ts.usageTotals?.claude }));

  // 回执向后兼容：不传 human_note 依然合法
  const oldR = normalizeReceipt({ verdict: "PASS", commit: "12345678", summary: "ok", unexpected_notes: [] });
  expect("AGENT_RECEIPT_SCHEMA 含 human_note 且不强制 required（向后兼容旧回执）",
    "human_note" in AGENT_RECEIPT_SCHEMA.properties && !(AGENT_RECEIPT_SCHEMA.required as readonly string[]).includes("human_note") && oldR.errors.length === 0,
    JSON.stringify(oldR));
}

// ---------------------------------------------------------------------------
// 6. 新版两段式 plan.md + tickets.ts / validate 零警告 + 耗时/Token 全链路
// ---------------------------------------------------------------------------

async function case6(): Promise<void> {
  console.log("\n[6] 两段式 plan.md、stepLogs 附 2 / 附 3 账单、tickets.ts 与 validate 零警告");
  const dir = join(tmp, "c6");
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  const wtRoot = join(dir, "wt");
  mkdirSync(dir, { recursive: true });
  G(dir, ["init", "-q", "--bare", "-b", "develop", origin]);
  G(dir, ["init", "-q", "-b", "develop", work]);
  const BID = "B-20261122-p2";
  const TID = "T-20261122-p2";
  put(work, ".gitignore", ".orchestrator/\n");
  put(work, "docs/rules/agent_collaboration.md", readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8"));
  put(work, "docs/tests/fuzz_seeds.json", readFileSync(join(srcRoot!, "docs/tests/fuzz_seeds.json"), "utf8"));
  put(work, "docs/handoff/" + TID + ".md", "# " + TID + "：两段式测试\n\n- **来自 / 交给：** agy-acceptance → agy-code\n\n## 要做什么\n\n测试。\n");
  put(work, "docs/orchestrator/batches/" + BID + "/batch.json", JSON.stringify({
    batch_id: BID, base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", impl_model: "gemini-4-neon", impl_effort: "medium", accept_cli: "claude", accept_agent_id: "claude-acceptance", accept_model: "opus", accept_effort: "high", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: TID, title: "两段式 plan 测试", handoff_path: "docs/handoff/" + TID + ".md", step0_required: false, depends_on: [] }],
  }, null, 2));
  const initialPlan = [
    "# 批次 `" + BID + "` 计划与执行记录", "",
    "### 1. 任务总表", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 当前状态 |",
    "| :-- | :-- | :-- |",
    "| " + TID + " | 两段式 plan 测试 | 待指派 |",
    "<!-- ORCH:END:tasks -->", "",
    "### 2. 问题与待办索引", "",
    "<!-- ORCH:BEGIN:issues_index -->", "（暂无）", "<!-- ORCH:END:issues_index -->", "",
    "### 3. 人工决策记录", "",
    "<!-- ORCH:BEGIN:decisions_index -->", "（暂无）", "<!-- ORCH:END:decisions_index -->", "",
    "---", "",
    "## 附录：给人看的任务说明与实施过程", "",
    "### 附 1. 任务目标、背景与实施方案", "",
    "人写静态方案：绝对不能被编排器覆盖。", "",
    "### 附 2. 实施与验收过程", "",
    "<!-- ORCH:BEGIN:human_log -->", "（待启动）", "<!-- ORCH:END:human_log -->", "",
    "### 附 3. 最终结果与需你留意的事", "",
    "<!-- ORCH:BEGIN:human_summary -->", "（待完成）", "<!-- ORCH:END:human_summary -->", "",
  ].join("\n");
  put(work, "docs/orchestrator/batches/" + BID + "/plan.md", initialPlan);
  G(work, ["add", "-A"]);
  G(work, ["commit", "-q", "-m", "[human] init"]);
  G(work, ["remote", "add", "origin", origin]);
  G(work, ["push", "-q", "-u", "origin", "develop"]);

  expect("store.planTaskIds 识别新版 ORCH:tasks 锚点", JSON.stringify(planTaskIds(initialPlan)) === JSON.stringify([TID]), JSON.stringify(planTaskIds(initialPlan)));
  expect("validateBatchDir 对新版两段式 plan.md 零错误", validateBatchDir(work, BID).length === 0, validateBatchDir(work, BID).join("\n"));

  // 用可控时钟跑完一单，验证开工卡、model/effort 透传、agentMs/testMs、附 1 保留、附 2/附 3 渲染
  let clockMs = Date.parse("2026-11-22T10:00:00.000Z");
  const seenOpts: RunAgentOpts[] = [];
  class V11Runner extends LocalRunner {
    override async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      seenOpts.push(opts);
      clockMs += opts.cli === "agy" ? 65_000 : 45_000;
      const tag = opts.tag!;
      const logPath = join(tmp, "v11_" + tag.stage + ".log");
      writeFileSync(logPath, "ok\n");
      if (tag.stage === "IMPLEMENTING") {
        put(opts.cwd, "lib/v11.txt", "done\n");
        put(opts.cwd, "docs/log/tasks/" + TID + ".md", "# " + TID + "\n\n无需更新台账。\n");
        put(opts.cwd, "docs/handoff/" + TID + ".md", get(opts.cwd, "docs/handoff/" + TID + ".md") + "\n## 完成情况汇总\n\n- **状态：** 🔎 自检通过，待独立验收\n");
        const sha = commitIn(opts.cwd, "agy-code", TID, "feat: v11 impl");
        return {
          code: 0, sessionId: "agy-s1", rawLogPath: logPath,
          receipt: { verdict: "PASS", commit: sha, summary: "实现完成", human_note: "我们完成了两段式 plan.md 与遥测统计。", unexpected_notes: [] },
          telemetry: { cli: "agy", model: "gemini-4-neon", usage: { input_tokens: 40000, output_tokens: 10000, thinking_tokens: 5000, cache_read_tokens: 20000, cache_creation_tokens: 0, total_tokens: 50000 } },
        };
      }
      put(opts.cwd, "docs/tests/2026-11-22_p2_acceptance.md", "# 验收报告\n");
      put(opts.cwd, "docs/handoff/" + TID + ".md", get(opts.cwd, "docs/handoff/" + TID + ".md") + "\n## 验收结论\n\n- **结论：** 已验收\n");
      commitAcc(opts.cwd, TID);
      return {
        code: 0, sessionId: "cl-s1", rawLogPath: logPath,
        receipt: { verdict: "PASS", commit: null, summary: "验收通过", human_note: "独立验收全部通过，未发现越界或漏测。", unexpected_notes: ["顺带验证了 W<T> 泛型保护"] },
        telemetry: { cli: "claude", model: "opus", numTurns: 5, costUsd: 0.35, usage: { input_tokens: 12000, output_tokens: 3000, thinking_tokens: 1000, cache_read_tokens: 15000, cache_creation_tokens: 2000, total_tokens: 32000 } },
      };
    }
    override async runCommand(cwd: string, cmd: string, timeoutSec: number): Promise<{ code: number; stdout: string; stderr: string }> {
      clockMs += 15_000;
      if (cmd.includes("tools/preflight.ts")) return { code: 0, stdout: "preflight 结果：全部通过\n", stderr: "" };
      if (cmd.includes("regress.ts --catalog")) return { code: 0, stdout: "覆盖校验：一致。\n", stderr: "" };
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过；总耗时 15.0 秒。\n", stderr: "" };
      return super.runCommand(cwd, cmd, timeoutSec);
    }
  }

  const runner = new V11Runner({ repoRoot: work, worktreesRoot: wtRoot, exportRoot: join(dir, "exp") });
  mkdirSync(join(dir, "exp"), { recursive: true });
  const notifier = new MemoryNotifier();
  const ctx = createContext({ root: work, batchId: BID, runner, notifier, worktreesRoot: wtRoot, opts: { now: () => new Date(clockMs), skipFetch: true } });
  await runBatch(ctx);

  const ts = ctx.state.tasks[TID]!;
  const wt = ts.worktreePath!;
  expect("全链路透传 model 与 effort 给 agy 与 claude",
    seenOpts.some((o) => o.cli === "agy" && o.model === "gemini-4-neon" && o.effort === "medium") &&
    seenOpts.some((o) => o.cli === "claude" && o.model === "opus" && o.effort === "high"),
    JSON.stringify(seenOpts.map((o) => ({ cli: o.cli, model: o.model, effort: o.effort }))));
  expect("精确墙钟耗时拆解：agentMsTotal = 110000ms，testMsTotal > 0",
    ts.agentMsTotal === 110_000 && (ts.testMsTotal ?? 0) > 0,
    JSON.stringify({ agentMs: ts.agentMsTotal, testMs: ts.testMsTotal }));

  const plan = get(wt, "docs/orchestrator/batches/" + BID + "/plan.md");
  expect("附 1 静态区内容永不被覆盖", plan.includes("人写静态方案：绝对不能被编排器覆盖。"), plan);
  expect("附 2 包含实施与验收人话记录、合写格式模型（gemini-4-neon-medium / opus-high）、Token 与费用",
    plan.includes("我们完成了两段式 plan.md 与遥测统计。") &&
    plan.includes("独立验收全部通过，未发现越界或漏测。") &&
    plan.includes("agy-code（gemini-4-neon-medium）") && plan.includes("claude-acceptance（opus-high）") &&
    plan.includes("$0.35"),
    plan.slice(plan.indexOf("ORCH:BEGIN:human_log")));
  expect("附 3 包含总耗时拆解、累计 Token / 费用与预期外事项说明",
    plan.includes("ORCH:BEGIN:human_summary") && plan.includes("顺带验证了 W<T> 泛型保护") && plan.includes("$0.35"),
    plan.slice(plan.indexOf("ORCH:BEGIN:human_summary")));

  const tk = spawnSync(process.execPath, [TICKETS, "status", "--base", "origin/develop"], { cwd: wt, encoding: "utf8" });
  expect("新版两段式 plan.md 与 tickets.ts 零 [WARN]", tk.status === 0 && !(tk.stdout + tk.stderr).includes("[WARN]"), tk.stdout + tk.stderr);

  // 开工卡、Agent 接手通知、完成卡、本地时间格式与 status 逐步骤展示
  const starts = notifier.sent.filter((m) => m.kind === "start");
  const handovers = notifier.sent.filter((m) => m.kind === "handover");
  const dones = notifier.sent.filter((m) => m.kind === "done");
  expect("PREPARE 首次就绪发送 1 张 🔵 开工卡（含标题、合写模型配置 gemini-4-neon-medium / opus-high、plan.md 路径）",
    starts.length === 1 && cardText(starts[0]!.payload).includes("blue") && cardText(starts[0]!.payload).includes("gemini-4-neon-medium") && cardText(starts[0]!.payload).includes("opus-high") && cardText(starts[0]!.payload).includes("plan.md"),
    JSON.stringify(starts));
  expect("后续 Agent 接手（claude-acceptance 进 ACCEPTING）发送 🔵 接手通知（首步同角色不重复双发）",
    handovers.length === 1 && handovers[0]!.agentId === "claude-acceptance" && cardText(handovers[0]!.payload).includes("【接手 / 🔵】") && cardText(handovers[0]!.payload).includes("opus-high"),
    JSON.stringify(handovers));
  expect("plan.md 附 2 使用本地时间 + 时区偏移（不含 UTC 尾标）",
    /[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} [+-][0-9]{2}:[0-9]{2}/.test(plan) && !plan.includes(" UTC）") &&
    formatLocalTime("2026-11-22T04:30:00.000Z", 540) === "2026-11-22 13:30:00 +09:00" &&
    formatLocalTime("2026-11-22T04:30:00.000Z", -300) === "2026-11-21 23:30:00 -05:00",
    plan.slice(plan.indexOf("ORCH:BEGIN:human_log"), plan.indexOf("ORCH:BEGIN:human_log") + 240));
  const stText = formatStatus(ctx);
  expect("status 显示每个步骤状态（✅ 步骤 1 / ⏳ 待你合入）且优先指向工作树实时 plan.md",
    stText.includes("✅ 步骤 1") && stText.includes("⏳ 待你合入") && stText.includes(wt),
    stText);
  expect("完成 🟢 卡片包含人话“做了什么”、耗时与消耗、精简“需留意”且保护泛型 W<T>",
    dones.length === 1 && cardText(dones[0]!.payload).includes("做了什么") && cardText(dones[0]!.payload).includes("耗时与消耗") && cardText(dones[0]!.payload).includes("`W<T>`"),
    dones[0] ? cardText(dones[0].payload) : "none");

  // 断点续跑复用 worktree（prepareWorkspace 返回 reused: true）时不重复发送 🔵 开工卡（锁死 M6）
  const notifierReuse = new MemoryNotifier();
  const ctxReuse = createContext({ root: work, batchId: BID, runner, notifier: notifierReuse, worktreesRoot: wtRoot, opts: { now: () => new Date(clockMs), skipFetch: true, maxTransitions: 1 } });
  ctxReuse.state.tasks[TID]!.state = "PREPARE";
  ctxReuse.state.tasks[TID]!.branch = "orch/" + TID;
  await runBatch(ctxReuse);
  expect("断点续跑复用 worktree（reused: true）时开工卡发送数为 0（不重复发）",
    notifierReuse.sent.filter((m) => m.kind === "start").length === 0,
    JSON.stringify(notifierReuse.sent.map((m) => m.kind)));

  // syncPlan 缺省新建 V1.1 骨架 + Agent 自由文本含锚点串时连续 4 轮同步长度稳定
  const emptyDir = join(tmp, "c6_fresh");
  mkdirSync(emptyDir, { recursive: true });
  syncPlan({ root: emptyDir, spec: ctx.spec, state: ctx.state, baseRef: "origin/develop", current: null });
  const freshPlan = get(emptyDir, "docs/orchestrator/batches/" + BID + "/plan.md");
  expect("新建缺省 plan.md 采用两段式骨架（附 1 / 附 2 / 附 3 齐全）",
    freshPlan.includes("### 附 1.") && freshPlan.includes("<!-- ORCH:BEGIN:human_log -->") && freshPlan.includes("<!-- ORCH:BEGIN:human_summary -->"),
    freshPlan.slice(0, 800));

  const injState = structuredClone(ctx.state);
  injState.tasks[TID]!.stepLogs = [{
    at: "2026-11-22T10:10:00.000Z", stage: "IMPLEMENTING", title: "锚点注入测试", actor: "agy-code",
    agentMs: 1000, testMs: 0,
    humanNote: "说明里提到了 <!-- ORCH:END:human_log --> 与 <!-- ORCH:BEGIN:human_summary --> 锚点串。",
    links: [],
  }];
  injState.tasks[TID]!.unexpected = ["附带 <!-- ORCH:END:human_summary --> 文本"];
  const lens: number[] = [];
  for (let i = 0; i < 4; i++) {
    syncPlan({ root: emptyDir, spec: ctx.spec, state: injState, baseRef: "origin/develop", current: null });
    lens.push(get(emptyDir, "docs/orchestrator/batches/" + BID + "/plan.md").length);
  }
  expect("人话含 END:human_log 与 BEGIN:human_summary 锚点串，连续同步 4 轮 plan.md 长度稳定",
    lens.every((l) => l === lens[0]),
    "lengths=" + lens.join(" -> "));
}

// ---------------------------------------------------------------------------
// 7. 飞书卡片：sanitizeLarkMd 泛型保护、无双句号、完成卡无预期外省略“需留意”、开工/看门狗卡
// ---------------------------------------------------------------------------

function case7(): void {
  console.log("\n[7] 飞书卡片：sanitizeLarkMd 泛型保护、无双句号、开工/完成/看门狗模板");
  const s1 = sanitizeLarkMd("修复 W<T> 与 impl<U: A | B> 以及 W<a.A> 的报错。。");
  expect("sanitizeLarkMd 保护 W<T> / impl<U: A | B> / W<a.A> 并消除双句号",
    s1.includes("`W<T>`") && s1.includes("`impl<U: A | B>`") && s1.includes("`W<a.A>`") && !s1.includes("。。"),
    s1);
  const s2 = sanitizeLarkMd("已有反引号 `Vec<i64>` 不重复包裹，但 Map<K, V> 包裹。");
  expect("sanitizeLarkMd 不重复包裹已在反引号内的代码跨度",
    s2.includes("`Vec<i64>`") && !s2.includes("``Vec<i64>``") && s2.includes("`Map<K, V>`"),
    s2);

  const sNested = sanitizeLarkMd("嵌套泛型 W<W<T>>、Vec<Option<T>>、A<B<C<D>>> 均整体包裹，比较 a < b && c > d 不误包。");
  const outsideCode = (txt: string): string => txt.split(/(\x60[^\x60]*\x60)/g).filter((_, i) => i % 2 === 0).join("");
  expect("sanitizeLarkMd 覆盖嵌套泛型（W<W<T>> / Vec<Option<T>> / A<B<C<D>>>）整段包裹，无外层裸尖括号",
    sNested.includes("`W<W<T>>`") && sNested.includes("`Vec<Option<T>>`") && sNested.includes("`A<B<C<D>>>`") &&
    !outsideCode(sNested).includes("W<") && !outsideCode(sNested).includes("Vec<") && sNested.includes("a < b && c > d"),
    sNested);

  const doneClean = renderDoneCard({
    taskId: "T-20261122-x", title: "测试单", whatDone: "修好了 W<T> 推导。", regress: "40/40",
    branch: "orch/T-20261122-x", batchId: "B-20261122-x", unexpected: [],
    durationText: "总 5.0m（测试 2.0m）", usageText: "agy 50k · claude 30k ($0.30)",
  });
  const txtClean = cardText(doneClean);
  expect("完成卡无预期外情况时整段省略“需留意”，保护 W<T>，无双句号",
    !txtClean.includes("需留意") && !txtClean.includes("无预期外情况") && txtClean.includes("`W<T>`") && !txtClean.includes("。。") && txtClean.includes("做了什么"),
    txtClean);

  const longNote = "一条非常长的预期外技术细节说明".repeat(12);
  const doneWithUn = renderDoneCard({
    taskId: "T-20261122-x", title: "测试单", whatDone: "修好了。", regress: "40/40",
    branch: "orch/T-20261122-x", batchId: "B-20261122-x",
    unexpected: [longNote, longNote, "另一条短条目。"],
  });
  const txtUn = cardText(doneWithUn);
  expect("完成卡预期外条目去重、截短且无双句号",
    txtUn.includes("需留意") && txtUn.includes("另一条短条目") && !txtUn.includes("。。") && txtUn.split("另一条短条目").length === 2,
    txtUn);

  const startCard = renderStartCard({
    taskId: "T-20261122-x", title: "开工测试", implSummary: "agy-code（gemini-4-neon / medium）",
    acceptSummary: "claude-acceptance（opus / high）", planPath: "docs/orchestrator/batches/B-20261122-x/plan.md",
  });
  expect("模板 C 开工卡为蓝色且含 3 行要素",
    cardText(startCard).includes("blue") && cardText(startCard).includes("【任务开工 / 🔵】") && cardText(startCard).includes("做什么") && cardText(startCard).includes("配置") && cardText(startCard).includes("详情"),
    cardText(startCard));

  const wdCard = renderWatchdogCard({
    batchId: "B-20261122-x", kindLabel: "进程异常退出", detail: "PID 12345 已不在",
    taskId: "T-20261122-x", stage: "IMPLEMENTING", pid: 12345, logPath: ".orchestrator/logs/B-20261122-x/daemon.log",
  });
  expect("看门狗卡为红色且含恢复命令",
    cardText(wdCard).includes("red") && cardText(wdCard).includes("【看门狗告警 / 🔴】") && cardText(wdCard).includes("daemon.log") && cardText(wdCard).includes("orchestrator.ts run B-20261122-x"),
    cardText(wdCard));
}

// ---------------------------------------------------------------------------
// 8. 验收写入规则唯一定义（accept_rules）：checkAcceptanceChange 单元、pre-commit 钩子当场拒绝、提示词与规则一致
// ---------------------------------------------------------------------------

async function case8(): Promise<void> {
  console.log("\n[8] accept_rules：checkAcceptanceChange 单元、验收分支 pre-commit 钩子当场拒绝、提示词可写范围与 ACCEPT_WRITE_RULES 一致");
  const H = "docs/handoff/T-20261122-sb.md";
  const cx = { handoffRel: H };
  const why = (p: string, o: string | null, n: string | null): string => checkAcceptanceChange(p, o, n, cx) ?? "";
  const ok = (p: string, o: string | null, n: string | null): boolean => checkAcceptanceChange(p, o, n, cx) === null;
  expect("docs/tests/** 可新建、修改、删除", ok("docs/tests/a.md", null, "x\n") && ok("docs/tests/a.md", "x\n", "y\n") && ok("docs/tests/p/h1.jn", "x\n", null));
  expect("本单交接单：末尾追加放行；改前文、删除拒绝（新增校验）",
    ok(H, "# h\n\n正文\n", "# h\n\n正文\n\n## 验收结论\n\n- **结论：** 已验收\n") &&
    why(H, "# h\n\n正文\n", "# 改\n\n正文\n\n## 验收结论\n").includes("只许在末尾追加") && why(H, "# h\n", null).includes("不得删除"),
    why(H, "# h\n\n正文\n", "# 改\n\n正文\n"));
  expect("新建后续交接单放行；修改、删除其他既有交接单拒绝",
    ok("docs/handoff/T-20261126-followup.md", null, "# f\n") && why("docs/handoff/T-20261120-other.md", "# a\n", "# b\n").includes("不得修改") && why("docs/handoff/T-20261120-other.md", "# a\n", null).includes("不得删除"));
  expect("运行期缓存、源码、台账 README：不在可写范围（缓存本已被 .gitignore 挡住，强行提交时明确报出而不是静默忽略）",
    why("compiler/.jenny-cache/node-compile/a.js", null, "c\n").includes("不在验收线可写范围内") && why("compiler/src/foo.ts", null, "x\n").includes("不在验收线可写范围内") &&
    why("docs/ledger/README.md", "a\n", "b\n").includes("不在验收线可写范围内"));
  // 台账（表格式）
  const ledgerBase = "| ID | 现象 | 状态 |\n| :-- | :-- | :-- |\n| **D1** | 甲 | 开放 → **已修，待独立验收** |\n";
  expect("表格台账：状态列只追加 + 新增条目放行；改写既有状态、删除台账拒绝",
    ok("docs/ledger/compiler.md", ledgerBase, ledgerBase.replace("待独立验收** |", "待独立验收** → **已验收（根本，报告 x）** |") + "| **D2** | 乙 | 开放（Minor） |\n") &&
    why("docs/ledger/compiler.md", ledgerBase, ledgerBase.replace("开放 → **已修，待独立验收**", "已关闭")).includes("只许追加") &&
    why("docs/ledger/compiler.md", ledgerBase, null).includes("不得删除"));
  // 台账（卡片式）
  const cardLedgerBase = [
    "# 编译器台账",
    "",
    "## 总览",
    "",
    "| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |",
    "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |",
    "| [**D1**](#d1) | 甲 | 验收 | sema | 🟡 Minor | 待验收 | wave1 |",
    "",
    "## 条目详情",
    "",
    "### D1",
    "> **甲**",
    "",
    "- **状态轨迹**：",
    "  - 开放",
    "  - → **已修，待独立验收**",
    "",
  ].join("\n");
  const cardLedgerOk = cardLedgerBase
    .replace("| 待验收 | wave1 |", "| 已验收 | wave1 |\n| [**D2**](#d2) | 乙 | 验收 | jrt | 🟡 Minor | 开放 | 待排期 |")
    .replace("  - → **已修，待独立验收**", "  - → **已修，待独立验收**\n  - → **已验收（根本，报告 x）**")
    + "\n### D2\n> **乙**\n\n- **状态轨迹**：\n  - 开放（Minor）\n";
  expect("卡片式台账：更新总览短状态 + 追加轨迹 + 新增条目放行；改写既有轨迹拒绝",
    ok("docs/ledger/compiler.md", cardLedgerBase, cardLedgerOk) &&
    why("docs/ledger/compiler.md", cardLedgerBase, cardLedgerBase.replace("  - 开放\n  - → **已修，待独立验收**", "  - 已关闭")).includes("只许追加"));
  const phLedger = cardLedgerBase
    .replace("| 待验收 | wave1 |", "| 待验收 | wave1 |\n| [**D_NEW_1**](#d_new_1) | 丙 | 验收 | sema | 🟡 Minor | 开放 | 待排期 |")
    + "\n### D_NEW_1\n> **丙**\n\n- **状态轨迹**：\n  - 开放（Minor）\n";
  expect("台账含占位号 D_NEW_1：先干跑替换再按只追加校验——合法放行，篡改既有轨迹仍拒绝（兜底路径，不浪费正式号）",
    ok("docs/ledger/compiler.md", cardLedgerBase, phLedger) &&
    why("docs/ledger/compiler.md", cardLedgerBase, phLedger.replace("  - 开放\n  - → **已修，待独立验收**", "  - 篡改")).includes("只许追加"));
  const phTrailBase = cardLedgerBase.replace("  - 开放\n", "  - 开放（新号按卷首规则填占位号 D_NEW_1 时由主控替换）\n");
  expect("台账既有轨迹里原本写着 D_NEW_1 字样：干跑替换只动新增行，追加轨迹放行（不误判为改写既有轨迹）",
    ok("docs/ledger/compiler.md", phTrailBase, phTrailBase.replace("  - → **已修，待独立验收**", "  - → **已修，待独立验收**\n  - → **已验收（根本，报告 x）**")));
  // 提案
  const prop = "# P-99 提案\n\n> **状态**：已拍板，待开实施单\n\n## 1. 正文\n\n规则甲。\n";
  const rd = "| 编号 | 名称 | 状态 |\n| :-- | :-- | :-- |\n| **P-99** | 示例 | 已拍板，待开实施单 |\n";
  const propOk = prop.replace("> **状态**：已拍板，待开实施单", "> **状态（2026-11-23 实施完成）**：实施单自检通过 → **已验收（报告 x）**\n> **状态**：已拍板，待开实施单");
  expect("提案：只改状态行与总表提案行放行；改正文、新建、删除拒绝",
    ok("docs/design/specs/proposal/p99.md", prop, propOk) && ok("docs/design/specs/proposal/README.md", rd, rd.replace("已拍板，待开实施单 |", "已落地 → **已验收（报告 x）** |")) &&
    why("docs/design/specs/proposal/p99.md", propOk, propOk.replace("规则甲。", "规则乙。")).includes("只许改状态行") &&
    why("docs/design/specs/proposal/p99.md", null, prop).includes("不得新建") && why("docs/design/specs/proposal/p99.md", prop, null).includes("不得删除"));
  // 待办总表 docs/plan/todo.md（仅放开单文件，精准守卫勾选与新增 - [ ] 行）
  const todoBase = [
    "# 待办总表",
    "",
    "> **最后更新：** 2026-12-05",
    "",
    "## 1. 马上要做",
    "",
    "- [ ] 切片甲（待做）",
    "  - [ ] 子项甲一",
    "- [x] 切片乙 ✅ 2026-12-04",
    "",
  ].join("\n");
  const todoCheckOk = todoBase
    .replace("- [ ] 切片甲（待做）", "- [x] 切片甲（待做） ✅ 2026-12-05 · 已验收（报告 x.md）")
    .replace("  - [ ] 子项甲一", "  - [x] 子项甲一 ✅ 2026-12-05")
    .replace("- [x] 切片乙 ✅ 2026-12-04", "- [x] 切片乙 ✅ 2026-12-04 · 补记报告")
    + "- [ ] 验收新发现小单\n";
  expect("todo.md：勾选 - [ ]→- [x] 并末尾追加说明、已勾选行末尾补注、新增 - [ ] 待办行 → 放行",
    ok("docs/plan/todo.md", todoBase, todoCheckOk),
    why("docs/plan/todo.md", todoBase, todoCheckOk));
  const todoPrefixBase = "- [ ] 切片甲\n- [ ] 切片甲（补充）\n";
  const todoPrefixReverseChecked = "- [x] 切片甲（补充） ✅ 2026-12-05\n- [x] 切片甲 ✅ 2026-12-05\n";
  expect("todo.md：前缀包含条目同时勾选且反序出现（R4 防贪心误拒）→ 放行",
    ok("docs/plan/todo.md", todoPrefixBase, todoPrefixReverseChecked),
    why("docs/plan/todo.md", todoPrefixBase, todoPrefixReverseChecked));
  expect("todo.md：严禁删除既有行、把 [x] 改回 [ ]、改写原条目正文、改顶部最后更新/标题、新增已勾选行、删除文件或改其他 docs/plan/*.md",
    why("docs/plan/todo.md", todoBase, todoBase.replace("- [ ] 切片甲（待做）\n", "")).includes("待办") &&
    why("docs/plan/todo.md", todoBase, todoBase.replace("- [x] 切片乙 ✅ 2026-12-04", "- [ ] 切片乙 ✅ 2026-12-04")).includes("待办") &&
    why("docs/plan/todo.md", todoBase, todoBase.replace("- [ ] 切片甲（待做）", "- [x] 切片甲（被篡改）")).includes("待办") &&
    why("docs/plan/todo.md", todoBase, todoBase.replace("> **最后更新：** 2026-12-05", "> **最后更新：** 2026-12-06")).includes("非待办行") &&
    why("docs/plan/todo.md", todoBase, todoBase.replace("## 1. 马上要做", "## 1. 改标题")).includes("非待办行") &&
    why("docs/plan/todo.md", todoBase, todoBase + "- [x] 凭空勾完\n").includes("新增") &&
    why("docs/plan/todo.md", todoBase, null).includes("不得删除") &&
    why("docs/plan/other_plan.md", "# 计划\n", "# 改计划\n").includes("不在验收线可写范围内"));

  // 8h. pre-commit 钩子：只在 orch/<TaskID>-acc 分支上按同一规则当场拒绝，对照基准是验收起点（不是 HEAD）
  const hr = join(tmp, "c8_hook");
  mkdirSync(hr, { recursive: true });
  G(hr, ["init", "-q", "-b", "develop"]);
  put(hr, H, "# h\n\n正文\n");
  put(hr, "docs/ledger/compiler.md", ledgerBase);
  put(hr, "docs/plan/todo.md", todoBase);
  put(hr, "docs/handoff/T-20261120-other.md", "# other\n");
  G(hr, ["add", "-A"]);
  G(hr, ["commit", "-q", "-m", "base"]);
  G(hr, ["branch", "orch/T-20261122-sb"]);
  G(hr, ["checkout", "-q", "-b", "orch/T-20261122-sb-acc"]);
  const runHook = async (): Promise<{ code: number; out: string }> => {
    const errs: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { errs.push(a.map(String).join(" ")); };
    try { return { code: await hookPreCommit(hr), out: errs.join("\n") }; } finally { console.error = orig; }
  };
  put(hr, "docs/tests/2026-11-22_sb_acceptance.md", "# 报告\n");
  put(hr, H, "# h\n\n正文\n\n## 验收结论\n\n- **结论：** 已验收\n");
  put(hr, "docs/handoff/T-20261126-followup.md", "# 后续单\n");
  G(hr, ["add", "-A"]);
  const h1 = await runHook();
  expect("钩子：验收分支上报告、本单交接单末尾追加、新建后续交接单 → 放行", h1.code === 0, h1.out);
  G(hr, ["commit", "-q", "--no-verify", "-m", "acc 1"]);
  put(hr, "docs/handoff/T-20261126-followup.md", "# 后续单（第二次提交补充）\n");
  G(hr, ["add", "-A"]);
  const h2 = await runHook();
  expect("钩子：第二次提交修改自己刚新建的后续交接单 → 放行（对照验收起点，不是 HEAD）", h2.code === 0, h2.out);
  G(hr, ["commit", "-q", "--no-verify", "-m", "acc 2"]);
  const tryStage = async (rel: string, text: string): Promise<{ code: number; out: string }> => {
    put(hr, rel, text);
    G(hr, ["add", "-A"]);
    const r = await runHook();
    G(hr, ["reset", "-q", "--hard", "HEAD"]);
    G(hr, ["clean", "-qfd"]);
    return r;
  };
  const h3 = await tryStage("compiler/src/foo.ts", "export const x = 1;\n");
  expect("钩子：验收分支改 compiler/src/*.ts → 拒绝，逐条打印原因与可写范围", h3.code === 1 && h3.out.includes("compiler/src/foo.ts：不在验收线可写范围内") && h3.out.includes(renderAcceptWriteRules(H).split("\n")[0]!), h3.out);
  const h4 = await tryStage("docs/ledger/compiler.md", ledgerBase.replace("开放 → **已修，待独立验收**", "已关闭"));
  expect("钩子：改写台账既有轨迹 → 拒绝", h4.code === 1 && h4.out.includes("docs/ledger/compiler.md：台账只许追加"), h4.out);
  const h5 = await tryStage(H, "# 改写\n\n正文\n\n## 验收结论\n\n- **结论：** 已验收\n");
  expect("钩子：改写本单交接单前文 → 拒绝", h5.code === 1 && h5.out.includes(H + "：本单交接单只许在末尾追加"), h5.out);
  const h6 = await tryStage("docs/handoff/T-20261120-other.md", "# 篡改\n");
  expect("钩子：修改其他既有交接单 → 拒绝", h6.code === 1 && h6.out.includes("T-20261120-other.md：不得修改其他既有交接单"), h6.out);
  const ht1 = await tryStage("docs/plan/todo.md", todoBase.replace("- [ ] 切片甲（待做）", "- [x] 切片甲（待做） ✅ 2026-12-05"));
  expect("钩子：验收分支勾选 docs/plan/todo.md 待办行 → 放行", ht1.code === 0, ht1.out);
  const ht2 = await tryStage("docs/plan/todo.md", todoBase.replace("> **最后更新：** 2026-12-05", "> **最后更新：** 2026-12-06"));
  expect("钩子：验收分支改 docs/plan/todo.md 顶部最后更新行 → 拒绝", ht2.code === 1 && ht2.out.includes("docs/plan/todo.md"), ht2.out);
  const ht3 = await tryStage("docs/plan/other.md", "# 越界\n");
  expect("钩子：验收分支新增其他 docs/plan/*.md → 拒绝", ht3.code === 1 && ht3.out.includes("docs/plan/other.md：不在验收线可写范围内"), ht3.out);
  G(hr, ["checkout", "-q", "orch/T-20261122-sb"]);
  const h7 = await tryStage("lib/x.txt", "x\n");
  expect("钩子：非验收分支不套用验收规则（同样的越界路径放行）", h7.code === 0, h7.out);

// 8c. 经真实入口触发钩子（返工 R2）：preflight.ts 作为 CLI 入口带顶层 await，被它导入的 accept_rules 若反向导入入口会死锁（退出码 13）；
  //     单测里 import 调用 hookPreCommit 测不到，这里起子进程走 node tools/preflight.ts --hook pre-commit 与壳脚本 + 真实 git commit
  const hc = join(tmp, "c8_hook_cli");
  mkdirSync(hc, { recursive: true });
  G(hc, ["init", "-q", "-b", "develop"]);
  put(hc, H, "# h\n\n正文\n");
  G(hc, ["add", "-A"]);
  G(hc, ["commit", "-q", "-m", "base"]);
  G(hc, ["branch", "orch/T-20261122-sb"]);
  G(hc, ["checkout", "-q", "-b", "orch/T-20261122-sb-acc"]);
  // 被测工具（含壳脚本）与 Agent 登记表拷进临时仓库，不入暂存区
  cpSync(join(srcRoot!, "tools"), join(hc, "tools"), { recursive: true, filter: (s) => !/[\\/](node_modules|tests|vscode-jenny|__pycache__)([\\/]|$)/.test(s.slice(join(srcRoot!, "tools").length)) });
  put(hc, "docs/rules/agent_collaboration.md", readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8"));
  const hookEnv = { ...process.env, JENNY_SKIP_HOOKS: "", JENNY_HUMAN_COMMIT: "" };
  const cliHook = (): { code: number | null; out: string } => {
    const r = spawnSync(process.execPath, [join(hc, "tools/preflight.ts"), "--hook", "pre-commit"], { cwd: hc, encoding: "utf8", env: hookEnv, timeout: 60_000 });
    return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
  };
  put(hc, "docs/tests/2026-11-22_cli_ok.md", "# 报告\n");
  G(hc, ["add", "docs/tests/2026-11-22_cli_ok.md"]);
  const c1 = cliHook();
  expect("真实 CLI 入口：验收分支合法改动 → 退出码 0（无顶层 await 死锁、无退出码 13）", c1.code === 0 && !c1.out.includes("unsettled top-level await"), String(c1.code) + " " + c1.out);
  put(hc, "compiler/src/x.ts", "export const x = 1;\n");
  G(hc, ["add", "compiler/src/x.ts"]);
  const c2 = cliHook();
  expect("真实 CLI 入口：验收分支越界改动 → 退出码 1 并打印违规原因与可写范围", c2.code === 1 && c2.out.includes("compiler/src/x.ts：不在验收线可写范围内") && c2.out.includes("验收线可写范围"), String(c2.code) + " " + c2.out);
  G(hc, ["reset", "-q", "--", "compiler/src/x.ts"]);
  const msg = "[claude-acceptance] docs(tests): 真实钩子用例\n\nAgent: claude-acceptance\nTask: T-20261122-sb\nCo-Authored-By: Mock <mock@example.invalid>\n";
  const realCommit = (): { code: number | null; out: string } => {
    const r = spawnSync("git", [...ID, "-c", "core.hooksPath=" + join(hc, "tools/githooks"), "commit", "-q", "-m", msg], { cwd: hc, encoding: "utf8", env: hookEnv, timeout: 60_000 });
    return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
  };
  const before = G(hc, ["rev-parse", "HEAD"]).trim();
  const g1 = realCommit();
  const after1 = G(hc, ["rev-parse", "HEAD"]).trim();
  expect("经壳脚本的真实 git commit：验收分支合法改动提交成功（pre-commit 与 commit-msg 钩子都放行）", g1.code === 0 && after1 !== before, String(g1.code) + " " + g1.out);
  G(hc, ["add", "compiler/src/x.ts"]);
  const g2 = realCommit();
  expect("经壳脚本的真实 git commit：验收分支越界改动被钩子拒绝，HEAD 不动，打印违规原因",
    g2.code !== 0 && G(hc, ["rev-parse", "HEAD"]).trim() === after1 && g2.out.includes("compiler/src/x.ts：不在验收线可写范围内"), String(g2.code) + " " + g2.out);
  G(hc, ["reset", "-q", "--", "compiler/src/x.ts"]);
  rmSync(join(hc, "compiler/src/x.ts"), { force: true });

  // 8c-2. 授权合并解冲突 vs 未授权合并：真实 git merge + 壳脚本 git commit 校验
  G(hc, ["checkout", "-q", "develop"]);
  put(hc, "lib/conflict.txt", "from develop\n");
  G(hc, ["add", "lib/conflict.txt"]);
  G(hc, ["commit", "-q", "--no-verify", "-m", "develop change"]);
  const devTip = G(hc, ["rev-parse", "HEAD"]).trim();
  G(hc, ["checkout", "-q", "orch/T-20261122-sb-acc"]);
  put(hc, "lib/conflict.txt", "from branch\n");
  G(hc, ["add", "lib/conflict.txt"]);
  G(hc, ["commit", "-q", "--no-verify", "-m", "branch conflict file"]);
  // 未授权合并（ACC_CONTEXT_FILE 无 mergeTarget）→ pre-commit 拒绝
  spawnSync("git", [...ID, "merge", "--no-ff", devTip], { cwd: hc, encoding: "utf8" });
  put(hc, "lib/conflict.txt", "resolved\n");
  G(hc, ["add", "lib/conflict.txt"]);
  const unauthMerge = spawnSync("git", [...ID, "-c", "core.hooksPath=" + join(hc, "tools/githooks"), "commit", "-q", "-m", "[claude-acceptance] Merge develop\n\nAgent: claude-acceptance\nTask: T-20261122-sb\n"], { cwd: hc, encoding: "utf8", env: hookEnv, timeout: 60_000 });
  expect("真实 git commit：验收分支未授权合并被 pre-commit 拒绝", unauthMerge.status !== 0 && ((unauthMerge.stdout ?? "") + (unauthMerge.stderr ?? "")).includes("未授权合并"), (unauthMerge.stdout ?? "") + (unauthMerge.stderr ?? ""));
  // 写入授权 mergeTarget → pre-commit 放行解冲突文件，但仍拒绝禁改路径
  const ctxPath = G(hc, ["rev-parse", "--git-path", "jenny-acceptance.json"]).trim();
  const absCtx = isAbsolute(ctxPath) ? ctxPath : join(hc, ctxPath);
  writeFileSync(absCtx, JSON.stringify({ task: "T-20261122-sb", handoff: H, tip: before, mergeTarget: devTip }) + "\n");
  put(hc, "docs/design/archive/forbidden.md", "nope\n");
  G(hc, ["add", "docs/design/archive/forbidden.md"]);
  const forbidMerge = spawnSync("git", [...ID, "-c", "core.hooksPath=" + join(hc, "tools/githooks"), "commit", "-q", "-m", "[claude-acceptance] Merge develop\n\nAgent: claude-acceptance\nTask: T-20261122-sb\n"], { cwd: hc, encoding: "utf8", env: hookEnv, timeout: 60_000 });
  expect("真实 git commit：授权合并中夹带禁改路径 docs/design/archive/ 仍被 pre-commit 拒绝", forbidMerge.status !== 0 && ((forbidMerge.stdout ?? "") + (forbidMerge.stderr ?? "")).includes("禁止提交"), (forbidMerge.stdout ?? "") + (forbidMerge.stderr ?? ""));
  G(hc, ["reset", "-q", "--", "docs/design/archive/forbidden.md"]);
  rmSync(join(hc, "docs/design/archive/forbidden.md"), { force: true });
  const authMerge = spawnSync("git", [...ID, "-c", "core.hooksPath=" + join(hc, "tools/githooks"), "commit", "-q", "-m", "[claude-acceptance] Merge develop\n\nAgent: claude-acceptance\nTask: T-20261122-sb\n"], { cwd: hc, encoding: "utf8", env: hookEnv, timeout: 60_000 });
  expect("真实 git commit：授权合并解冲突（含 lib/conflict.txt）经真实 pre-commit + commit-msg 放行成功", authMerge.status === 0, (authMerge.stdout ?? "") + (authMerge.stderr ?? ""));

// 8g. 守卫（返工 R3）：tools/ 下带顶层 await 的模块，其导入闭包（含动态 import）不得绕回自身，否则作 CLI 入口时会死锁
  {
    const toolsRoot = join(srcRoot!, "tools");
    const listTs = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (["node_modules", "vscode-jenny", "__pycache__"].includes(e.name) ? [] : listTs(join(d, e.name))) : e.name.endsWith(".ts") ? [join(d, e.name)] : []);
    const files = listTs(toolsRoot);
    const src = new Map(files.map((f) => [f, readFileSync(f, "utf8")] as const));
    const deps = (f: string): string[] => {
      const t = src.get(f)!;
      return [...t.matchAll(/^(?:import|export)\s[^;]*?from\s+"(\.{1,2}\/[^"]+\.ts)"/gm), ...t.matchAll(/import\(\s*"(\.{1,2}\/[^"]+\.ts)"\s*\)/g)].map((m) => resolve(dirname(f), m[1]!));
    };
    const tla = /^(?:await\s|(?:const|let|var)\s[^=\n]+=\s*await\s|\s{0,2}process\.exitCode\s*=\s*await\s)/m;
    const bad: string[] = [];
    for (const f of files) {
      if (!tla.test(src.get(f)!)) continue;
      const seen = new Set<string>();
      const st = deps(f);
      while (st.length > 0) { const x = st.pop()!; if (seen.has(x) || !src.has(x)) continue; seen.add(x); st.push(...deps(x)); }
      if (seen.has(f)) bad.push(f.slice(toolsRoot.length + 1));
    }
    expect("守卫：tools/ 下带顶层 await 的入口模块，导入闭包（含动态 import）不绕回自身（preflight.ts 等不再被反向导入）", bad.length === 0, bad.join("、"));
  }

  // 8p. 提示词可写范围由 ACCEPT_WRITE_RULES 生成（改规则只改一处）
  const pc = {
    batchId: "B-20261122-sb", task: { id: "T-20261122-sb", title: "sb", handoff_path: H, step0_required: false, depends_on: [] },
    handoffPath: H, logPath: "docs/log/tasks/T-20261122-sb.md", branch: "orch/T-20261122-sb", baseRef: "origin/develop", agentId: "claude-acceptance",
  };
  const pa = promptAccepting(pc, { workDir: "/x/orch-T-20261122-sb-acc", accBranch: "orch/T-20261122-sb-acc", accTip: "abcdef12", facts: "F", rework: false, reportName: "r.md" });
  const pf = promptAcceptWriteFix(pc, { problems: ["compiler/src/foo.ts：不在验收线可写范围内"], accBranch: "orch/T-20261122-sb-acc", accTip: "abcdef12" });
  expect("一致性：验收提示词与续接修正提示词里的可写范围逐条等于 ACCEPT_WRITE_RULES 渲染结果",
    pa.includes(renderAcceptWriteRules(H)) && pf.includes(renderAcceptWriteRules(H)) && ACCEPT_WRITE_RULES.every((r) => pa.includes(r.how)) && pf.includes("compiler/src/foo.ts") &&
    !pa.includes("syncBackAcceptance") && !pa.includes("没有 .git"),
    pa.slice(0, 1500));

  // 8b. summarizeTestLinks 折叠海量探针目录，保留 ≤3 文件的小目录与顶层报告
  const manyLinks = [
    "docs/tests/2026-11-22_p33_acceptance.md",
    ...Array.from({ length: 50 }, (_, i) => "docs/tests/2026-11-22_p33_probes/cases/h" + String(i + 1).padStart(2, "0") + ".jn"),
    "docs/tests/2026-11-22_p33_probes/mutate.mjs",
    "docs/tests/2026-11-22_p33_probes/results.txt",
    "docs/tests/2026-11-22_p33_probes/run_probes.mjs",
    "docs/tests/2026-11-22_small_probes/a.mjs",
    "docs/tests/2026-11-22_small_probes/b.mjs",
    "docs/handoff/T-20261122-p33.md",
  ];
  const collapsed = summarizeTestLinks(manyLinks);
  expect("summarizeTestLinks 将 53 文件探针目录折叠为入口文件（results.txt + run_probes.mjs）并附总文件数，小目录与报告/交接单原样保留",
    collapsed.length === 6 &&
    collapsed[0]!.path === "docs/tests/2026-11-22_p33_acceptance.md" &&
    collapsed[1]!.path === "docs/tests/2026-11-22_p33_probes/results.txt" &&
    collapsed[1]!.note === "共 53 个探针文件" &&
    collapsed[2]!.path === "docs/tests/2026-11-22_p33_probes/run_probes.mjs" &&
    collapsed[3]!.path === "docs/tests/2026-11-22_small_probes/a.mjs" &&
    collapsed[4]!.path === "docs/tests/2026-11-22_small_probes/b.mjs" &&
    collapsed[5]!.path === "docs/handoff/T-20261122-p33.md",
    JSON.stringify(collapsed));

  // 8c. 无常见入口文件的大探针目录兜底取字典序首条，不展开平铺
  const fallbackLinks = [
    "docs/tests/2026-11-22_raw_probes/p04.jn",
    "docs/tests/2026-11-22_raw_probes/p01.jn",
    "docs/tests/2026-11-22_raw_probes/p02.jn",
    "docs/tests/2026-11-22_raw_probes/p03.jn",
  ];
  const fb = summarizeTestLinks(fallbackLinks);
  expect("无 README/results/run_probes 的大探针目录兜底取字典序首条并标总文件数",
    fb.length === 1 && fb[0]!.path === "docs/tests/2026-11-22_raw_probes/p01.jn" && fb[0]!.note === "共 4 个探针文件",
    JSON.stringify(fb));

  // 8d. syncPlan 渲染旧 state 中未折叠的大量链接时同样自动折叠
  const pRepo = join(tmp, "c8_plan");
  mkdirSync(pRepo, { recursive: true });
  G(pRepo, ["init", "-q", "-b", "develop"]);
  put(pRepo, "docs/handoff/T-20261122-p33.md", "# T-20261122-p33：测试\n");
  G(pRepo, ["add", "-A"]);
  G(pRepo, ["commit", "-q", "-m", "[human] init"]);
  const bSpec = validateBatchSpec({
    batch_id: "B-20261122-p33", base_branch: "develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261122-p33", title: "测试", handoff_path: "docs/handoff/T-20261122-p33.md", step0_required: false, depends_on: [] }],
  }).spec!;
  const ts = newTaskState("T-20261122-p33", "2026-11-22T12:00:00.000Z");
  ts.stepLogs = [{
    at: "2026-11-22T12:00:00.000Z", stage: "ACCEPTING", title: "独立验收（PASS）", actor: "claude-acceptance",
    agentMs: 1000, testMs: 500, humanNote: "通过。", commit: "12345678", links: manyLinks,
  }];
  syncPlan({
    root: pRepo, spec: bSpec, baseRef: "develop", current: null,
    state: { schema_version: 1, batch_id: bSpec.batch_id, updated_at: "2026-11-22T12:00:00.000Z", tasks: { "T-20261122-p33": ts } },
  });
  const planOut = get(pRepo, "docs/orchestrator/batches/B-20261122-p33/plan.md");
  expect("syncPlan 渲染时自动折叠旧 state 的探针长列表且不展开 cases/h01.jn",
    planOut.includes("2026-11-22_p33_probes/results.txt") &&
    planOut.includes("（共 53 个探针文件）") &&
    planOut.includes("2026-11-22_p33_probes/run_probes.mjs") &&
    !planOut.includes("cases/h01.jn"),
    planOut);
}

// ---------------------------------------------------------------------------
// 9. plan.md 执行状态三态 + isImplCommit 正向证据 + 开工预检异常交只读 Agent 智能体检
// ---------------------------------------------------------------------------

async function case9(): Promise<void> {
  console.log("\n[9] plan.md 三态执行状态、isImplCommit 正向判定与两级开工预检（脚本 + 只读 Agent 智能体检）");

  // 9a. parsePlanExecStatuses 支持显式“执行状态”列与老版 plan.md 兼容映射
  const explicitPlan = [
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |",
    "| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |",
    "| T-20261122-a1 | 任务一 | — | agy-code → claude-acceptance | 已完成 | 已验收/已关闭 | 已并入 | orch/T-20261122-a1 | — |",
    "| T-20261122-a2 | 任务二 | — | agy-code → claude-acceptance | 待开工 | 待指派 | 待启动 | orch/T-20261122-a2 | — |",
    "| T-20261122-a3 | 任务三 | — | agy-code → claude-acceptance | 实施中 | 实施中 | 编码与自检 | orch/T-20261122-a3 | — |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n");
  const stMap = parsePlanExecStatuses(explicitPlan);
  expect("parsePlanExecStatuses 精确识别显式三态（已完成 / 待开工 / 实施中）",
    stMap.get("T-20261122-a1") === "已完成" && stMap.get("T-20261122-a2") === "待开工" && stMap.get("T-20261122-a3") === "实施中",
    JSON.stringify([...stMap]));

  const legacyPlan = [
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 当前状态 | 编排阶段 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261122-l1 | 老单一 | 已验收/已关闭 | 已并入 develop |",
    "| T-20261122-l2 | 老单二 | 待派发 | 待启动 |",
    "| T-20261122-l3 | 老单三 | 实施中 | 编码与自检 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n");
  const legMap = parsePlanExecStatuses(legacyPlan);
  expect("parsePlanExecStatuses 兼容无“执行状态”列的老版 plan.md",
    legMap.get("T-20261122-l1") === "已完成" && legMap.get("T-20261122-l2") === "待开工" && legMap.get("T-20261122-l3") === "实施中",
    JSON.stringify([...legMap]));

  // 9b. isImplCommit 正向证据：起草交接单顺带同步 docs/tests/* 探针不算实施提交；改动 compiler/ 或本单任务日志才算
  const repo = join(tmp, "c9_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, "docs/handoff/T-20261122-d233.md", "# T-20261122-d233：修复漏洞\n\n## 要做什么\n\n修好它。\n");
  put(repo, "docs/orchestrator/batches/B-20261122-d233/batch.json", JSON.stringify({
    batch_id: "B-20261122-d233", base_branch: "develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261122-d233", title: "修复漏洞", handoff_path: "docs/handoff/T-20261122-d233.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-d233/plan.md", [
    "# 批次 B-20261122-d233", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261122-d233 | 修复漏洞 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  put(repo, "docs/tests/2026-11-22_review_probes/q1.jn", "fn h(xs: []i64) -> i64 { return 0 }\n");
  put(repo, "docs/ledger/compiler.md", "| D233 | 开放 |\n");
  const draftSha = commitIn(repo, "claude-acceptance", "T-20261122-d233", "docs(handoff): 起草单据并同步复核探针与台账");
  const draftFiles = [
    "docs/handoff/T-20261122-d233.md",
    "docs/orchestrator/batches/B-20261122-d233/batch.json",
    "docs/orchestrator/batches/B-20261122-d233/plan.md",
    "docs/tests/2026-11-22_review_probes/q1.jn",
    "docs/ledger/compiler.md",
  ];
  expect("isImplCommit：起草交接单顺带同步 docs/tests/ 探针与台账不误判为已实施产出",
    isImplCommit(repo, draftSha, draftFiles, "T-20261122-d233") === false);

  // 9c. 干净状态下 detectPrestartAnomalies 返回空数组（0 Token 快速路径）
  expect("干净的待开工单 detectPrestartAnomalies 为空数组",
    detectPrestartAnomalies(repo, "T-20261122-d233", "develop", "docs/handoff/T-20261122-d233.md", "B-20261122-d233").length === 0);

  // 9d. 制造分支疑点（develop 上已有疑似实施提交），验证 rebuildBatchState 尊重 plan.md=“待开工”留在 PENDING，且交由只读 Agent 智能体检
  put(repo, "compiler/src/dummy.ts", "export const ok = 1;\n");
  commitIn(repo, "agy-code", "T-20261122-d233", "feat: 制造疑似已合入提交");
  const spec = validateBatchSpec(JSON.parse(get(repo, "docs/orchestrator/batches/B-20261122-d233/batch.json"))).spec!;
  const rebuilt = rebuildBatchState(repo, spec, "develop", join(tmp, "c9_wt"), "2026-11-22T12:00:00.000Z");
  expect("rebuildBatchState：plan.md 标“待开工”时即便 git 有疑似提交也保持 PENDING（交两级预检处理，不直接跳过）",
    rebuilt.tasks["T-20261122-d233"]!.state === "PENDING",
    JSON.stringify(rebuilt.tasks["T-20261122-d233"]));

  // 9e. 疑点交只读 Agent 体检：返回 NEED_HUMAN → 暂停 BLOCKED_HUMAN 并推决策卡汇报问题点
  const seenAgentOpts: RunAgentOpts[] = [];
  const notifBlock = new MemoryNotifier();
  const mockRunnerBlock = {
    name: "mock-block",
    async prepareWorkspace() { throw new Error("should not prepare when blocked"); },
    async runCommand() { return { code: 0, stdout: "", stderr: "" }; },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      seenAgentOpts.push(opts);
      return {
        code: 0, rawLogPath: "mock.log",
        receipt: {
          verdict: "NEED_HUMAN", commit: null, summary: "检测到疑似已合入代码改动",
          human_note: "develop 上已有改动 compiler/src/dummy.ts 的提交，需确认是否真的已完成。",
          unexpected_notes: [],
          human_gate: {
            gate_type: "RUNTIME_ERROR",
            background: "plan.md 写待开工，但 develop 已有带同任务尾标的代码提交。",
            evidence: "compiler/src/dummy.ts 已在 develop 上。",
            options: [{ key: "A", label: "强行开工", pros_cons: "忽略疑似提交直接新开分支" }],
          },
        },
      };
    },
    async exportArchive() { return repo; },
    async pushWorkBranch() {},
    async cleanupWorkspace() {},
  };
  const ctxBlock = createContext({ root: repo, batchId: spec.batch_id, runner: mockRunnerBlock, notifier: notifBlock, worktreesRoot: join(tmp, "c9_wt"), opts: { skipFetch: true } });
  const resBlock = await runBatch(ctxBlock);
  expect("分支预检未通过 → 调用只读 Agent（带 CLAUDE_READONLY_TOOLS）判 NEED_HUMAN 后转 BLOCKED_HUMAN 并发飞书卡片",
    resBlock.at?.state === "BLOCKED_HUMAN" &&
    seenAgentOpts.length === 1 &&
    seenAgentOpts[0]!.allowedTools === CLAUDE_READONLY_TOOLS &&
    notifBlock.sent.some((m) => m.kind === "decision" || m.kind === "meltdown"),
    JSON.stringify({ resBlock, allowed: seenAgentOpts[0]?.allowedTools, sent: notifBlock.sent.map((m) => m.kind) }));

  // 9f. 疑点交只读 Agent 体检：返回 PASS → 记入 stepLogs 并继续进入 PREPARE
  rmSync(join(repo, ".orchestrator"), { recursive: true, force: true });
  let prepared = false;
  const mockRunnerPass = {
    name: "mock-pass",
    async prepareWorkspace(taskId: string) {
      prepared = true;
      return { worktreePath: repo, branch: "orch/" + taskId, reused: false };
    },
    async runCommand() { return { code: 0, stdout: "", stderr: "" }; },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      if (opts.allowedTools === CLAUDE_READONLY_TOOLS) {
        return {
          code: 0, rawLogPath: "mock.log",
          receipt: {
            verdict: "PASS", commit: null, summary: "经核查可安全开工",
            human_note: "核查后确认为前置准备提交，任务尚未实施，可安全开工。",
            unexpected_notes: [],
          },
        };
      }
      return { code: 0, rawLogPath: "mock.log", receipt: { verdict: "NEED_HUMAN", commit: null, summary: "stop", unexpected_notes: [], human_gate: { gate_type: "SCOPE_CHANGE", background: "b", evidence: "e", options: [{ key: "A", label: "A", pros_cons: "p" }] } } };
    },
    async exportArchive() { return repo; },
    async pushWorkBranch() {},
    async cleanupWorkspace() {},
  };
  const ctxPass = createContext({ root: repo, batchId: spec.batch_id, runner: mockRunnerPass, notifier: new MemoryNotifier(), worktreesRoot: join(tmp, "c9_wt"), opts: { skipFetch: true, maxTransitions: 1 } });
  await runBatch(ctxPass);
  const tPass = ctxPass.state.tasks["T-20261122-d233"]!;
  expect("只读 Agent 智能体检放行（PASS）→ 记录体检步骤并正常推进至 PREPARE",
    tPass.state === "PREPARE" &&
    tPass.prestartApproved === true &&
    (tPass.stepLogs ?? []).some((s) => s.title.includes("开工预检智能体检（放行）")),
    JSON.stringify({ state: tPass.state, prestartApproved: tPass.prestartApproved, stepLogs: tPass.stepLogs, prepared }));
}

// ---------------------------------------------------------------------------
// 10. 触发人工决策 / 超时 / 无新提交时保留该步骤的 Agent 执行信息（status 与 plan.md 不丢步骤）
// ---------------------------------------------------------------------------

async function case10(): Promise<void> {
  console.log("\n[10] 步骤触发 NEED_HUMAN / 超时 / 无新提交时保留 Agent 耗时与 Token 步骤记录");
  const repo = join(tmp, "c10_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, "docs/handoff/T-20261122-blk.md", "# T-20261122-blk：决策保步测试\n");
  put(repo, "docs/orchestrator/batches/B-20261122-blk/batch.json", JSON.stringify({
    batch_id: "B-20261122-blk", base_branch: "develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", impl_model: "gemini-4-neon-high", accept_cli: "claude", accept_agent_id: "claude-acceptance", accept_model: "opus-high", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261122-blk", title: "决策保步测试", handoff_path: "docs/handoff/T-20261122-blk.md", step0_required: true, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-blk/plan.md", [
    "# 批次 B-20261122-blk", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261122-blk | 决策保步测试 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  const wt = join(tmp, "c10_wt");

  let clock = Date.parse("2026-11-22T12:00:00.000Z");
  let mode: "need_human" | "timeout" | "no_commit" = "need_human";
  const runner = {
    name: "mock-c10",
    async prepareWorkspace(taskId: string) {
      if (!existsSync(wt)) G(repo, ["worktree", "add", "-q", "-b", "orch/" + taskId, wt, "develop"]);
      return { worktreePath: wt, branch: "orch/" + taskId, reused: false };
    },
    async runCommand() { return { code: 0, stdout: "", stderr: "" }; },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      clock += 125_000;
      const telemetry = { cli: opts.cli, model: opts.model, usage: { input_tokens: 10000, output_tokens: 2000, thinking_tokens: 500, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 12000 }, numTurns: 3 };
      if (mode === "need_human") {
        return {
          code: 0, sessionId: "s-c10", rawLogPath: "c10.log", telemetry,
          receipt: {
            verdict: "NEED_HUMAN", commit: null, summary: "请裁定方案",
            human_note: "摸底后发现两条可选路径，请负责人拍板。", unexpected_notes: [],
            human_gate: { gate_type: "SPEC_RULING", background: "bg", evidence: "ev", options: [{ key: "A", label: "选 A", pros_cons: "ok" }] },
          },
        };
      }
      if (mode === "timeout") {
        return { code: 124, sessionId: "s-c10", rawLogPath: "c10_to.log", timedOut: true, telemetry: { ...telemetry, usage: { ...telemetry.usage, input_tokens: 25000, total_tokens: 27000 } } };
      }
      return {
        code: 0, sessionId: "s-c10", rawLogPath: "c10_nc.log",
        telemetry: { ...telemetry, usage: { ...telemetry.usage, input_tokens: 35000, total_tokens: 37000 } },
        receipt: { verdict: "PASS", commit: null, summary: "已完成但忘提交", human_note: "检查完了但没有产生新提交。", unexpected_notes: [] },
      };
    },
    async exportArchive() { return wt; },
    async pushWorkBranch() {},
    async cleanupWorkspace() {},
  };

  // 10a. STEP0_IMPL 返回 NEED_HUMAN → 保留步骤 1（agy-code + 耗时 + Token）
  const ctx = createContext({ root: repo, batchId: "B-20261122-blk", runner, notifier: new MemoryNotifier(), worktreesRoot: join(tmp, "c10_wts"), opts: { now: () => new Date(clock), skipFetch: true } });
  await runBatch(ctx);
  const st1 = formatStatus(ctx);
  expect("STEP0_IMPL 返回 NEED_HUMAN 后，status 仍保留该步骤的 agy-code 耗时与 Token 信息",
    st1.includes("↩  步骤 1  第 0 步：触点扫描与设计卡（待用户裁定） · agy-code（gemini-4-neon-high）") &&
    st1.includes("Agent 2m5s") && st1.includes("Token 12.0k") && st1.includes("⏸ 等待拍板"),
    st1);

  // 10b. IMPLEMENTING 超时 → 保留步骤 2（编码与自检（超时））
  mode = "timeout";
  const t = ctx.state.tasks["T-20261122-blk"]!;
  t.state = "IMPLEMENTING";
  t.block = null;
  await runBatch(ctx);
  const st2 = formatStatus(ctx);
  expect("IMPLEMENTING 超时后，status 保留“编码与自检（超时）”及增量 Token",
    st2.includes("↩  步骤 2  编码与自检（超时） · agy-code（gemini-4-neon-high）") && st2.includes("Token 15.0k"),
    st2);

  // 10c. IMPLEMENTING 返回 PASS 但无新提交 → blockSafe 同步 plan.md 前已记入“编码与自检（无新提交）”
  mode = "no_commit";
  t.state = "IMPLEMENTING";
  t.block = null;
  await runBatch(ctx);
  const st3 = formatStatus(ctx);
  const planWt = get(wt, "docs/orchestrator/batches/B-20261122-blk/plan.md");
  expect("IMPLEMENTING 无新提交时，status 与 plan.md 均保留“编码与自检（无新提交）”步骤",
    st3.includes("↩  步骤 3  编码与自检（无新提交） · agy-code（gemini-4-neon-high）") &&
    planWt.includes("编码与自检（无新提交）"),
    st3 + "\n--- plan ---\n" + planWt.slice(-1000));
}

// ---------------------------------------------------------------------------
// 11. 超时后续跑防二次熔断（stageStartHead）+ 软超时预警宽限期（自愈 / --kill / --extend / 自动熔断）
// ---------------------------------------------------------------------------

async function case11(): Promise<void> {
  console.log("\n[11] 超时后续跑防二次熔断（stageStartHead）与软超时预警宽限期（--kill / --extend / 自动兜底）");

  // 11a. 超时前已提交真实代码，续跑后无新改动直接回 PASS → 识别阶段内已有提交，直接进 PREFLIGHT（不二次熔断）
  const repo = join(tmp, "c11_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, "docs/handoff/T-20261122-to.md", "# T-20261122-to：防二次熔断测试\n");
  put(repo, "docs/orchestrator/batches/B-20261122-to/batch.json", JSON.stringify({
    batch_id: "B-20261122-to", base_branch: "develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60, timeout_grace_sec: 1800 },
    tasks: [{ id: "T-20261122-to", title: "防二次熔断测试", handoff_path: "docs/handoff/T-20261122-to.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-to/plan.md", [
    "# 批次 B-20261122-to", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261122-to | 防二次熔断测试 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  const wt = join(tmp, "c11_wt");

  let implCall = 0;
  const runner11a = {
    name: "mock-c11a",
    async prepareWorkspace(taskId: string) {
      if (!existsSync(wt)) G(repo, ["worktree", "add", "-q", "-b", "orch/" + taskId, wt, "develop"]);
      return { worktreePath: wt, branch: "orch/" + taskId, reused: false };
    },
    async runCommand() { return { code: 0, stdout: "", stderr: "" }; },
    async runAgent(): Promise<RunAgentResult> {
      implCall++;
      if (implCall === 1) {
        // 第 1 轮：超时前已把真实改动提交进分支
        put(wt, "compiler/src/fix.ts", "export const fixed = true;\n");
        commitIn(wt, "agy-code", "T-20261122-to", "fix: 完成主体改动");
        return { code: 124, sessionId: "s-c11", rawLogPath: "c11_1.log", timedOut: true };
      }
      // 第 2 轮续跑：工作树干净、未再新建提交，直接回 PASS
      return {
        code: 0, sessionId: "s-c11", rawLogPath: "c11_2.log",
        receipt: { verdict: "PASS", commit: null, summary: "上一轮已提交全部改动并自检通过", human_note: "改动已在上轮提交完毕。", unexpected_notes: [] },
      };
    },
    async exportArchive() { return wt; },
    async pushWorkBranch() {},
    async cleanupWorkspace() {},
  };
  const ctx11a = createContext({ root: repo, batchId: "B-20261122-to", runner: runner11a, notifier: new MemoryNotifier(), worktreesRoot: join(tmp, "c11_wts"), opts: { skipFetch: true } });
  await runBatch(ctx11a);
  expect("第 1 轮超时暂停在 BLOCKED_HUMAN，且已保存 stageStartHead",
    ctx11a.state.tasks["T-20261122-to"]!.state === "BLOCKED_HUMAN" &&
    ctx11a.state.tasks["T-20261122-to"]!.stageStartHead !== undefined);
  // 模拟用户拍板续跑并提交一条 [human] docs(orchestrator): 决策提交
  put(wt, "docs/orchestrator/batches/B-20261122-to/decisions/T-20261122-to_Q1.md", "# Q1\n");
  commitIn(wt, "human", "T-20261122-to", "docs(orchestrator): 决策 Q1 拍板（选 A）");
  ctx11a.state.tasks["T-20261122-to"]!.state = "IMPLEMENTING";
  ctx11a.state.tasks["T-20261122-to"]!.block = null;
  const ctx11aResume = createContext({ root: repo, batchId: "B-20261122-to", runner: runner11a, notifier: new MemoryNotifier(), worktreesRoot: join(tmp, "c11_wts"), opts: { skipFetch: true, maxTransitions: 1 } });
  ctx11aResume.state.tasks["T-20261122-to"] = ctx11a.state.tasks["T-20261122-to"]!;
  await runBatch(ctx11aResume);
  expect("超时后续跑不再二次熔断：识别阶段内已有真实提交并直接进入 PREFLIGHT",
    ctx11aResume.state.tasks["T-20261122-to"]!.state === "PREFLIGHT",
    JSON.stringify(ctx11aResume.state.tasks["T-20261122-to"]!.state) + " / " + JSON.stringify(ctx11aResume.state.tasks["T-20261122-to"]!.block));

  // 11b～11e. LocalRunner 软超时宽限期实测（fake agy CLI）
  const binDir = join(tmp, "c11_bin");
  mkdirSync(binDir, { recursive: true });
  const fakeAgy = join(binDir, "agy");
  writeFileSync(fakeAgy, [
    "#!/usr/bin/env node",
    "const ms = Number(process.env.FAKE_SLEEP_MS || '500');",
    "setTimeout(() => {",
    '  console.log(JSON.stringify({ session_id: "s-soft", verdict: "PASS", commit: null, summary: "done", human_note: "完成。", unexpected_notes: [] }));',
    "}, ms);",
  ].join("\n"));
  chmodSync(fakeAgy, 0o755);

  const mkLocal = (sleepMs: number): LocalRunner => new LocalRunner({
    repoRoot: repo,
    env: { ...process.env, PATH: binDir + ":" + (process.env["PATH"] ?? ""), FAKE_SLEEP_MS: String(sleepMs) },
  });

  // 11b. 宽限期内进程自行完成 → 发过一次软超时预警，但不熔断、正常返回 PASS
  let warned1 = 0;
  const rSelf = await mkLocal(500).runAgent({
    cli: "agy", cwd: repo, prompt: "p", schemaPath: "s.json",
    timeoutSec: 0.15, timeoutGraceSec: 3, timeoutPollMs: 30,
    onSoftTimeout: () => { warned1++; },
    tag: { batchId: "B-20261122-to", taskId: "T-20261122-to", stage: "IMPLEMENTING" },
  });
  expect("软超时后宽限期内任务自行完成：触发 1 次预警且不熔断，正常返回 PASS",
    warned1 === 1 && rSelf.timedOut !== true && rSelf.receipt?.verdict === "PASS",
    JSON.stringify({ warned1, rSelf }));

  // 11c. 宽限期内用户执行 timeout --kill → 立即终止并标记 timedOutByUser = true
  const tKill0 = Date.now();
  const rKill = await mkLocal(10_000).runAgent({
    cli: "agy", cwd: repo, prompt: "p", schemaPath: "s.json",
    timeoutSec: 0.15, timeoutGraceSec: 10, timeoutPollMs: 30,
    onSoftTimeout: async () => { await cli(["timeout", "T-20261122-to", "--kill"], { cwd: repo, out: () => {} }); },
    tag: { batchId: "B-20261122-to", taskId: "T-20261122-to", stage: "IMPLEMENTING" },
  });
  expect("宽限期内执行 timeout --kill → 立即终止并标记 timedOutByUser = true（耗时远小于 10 秒）",
    rKill.timedOut === true && rKill.timedOutByUser === true && Date.now() - tKill0 < 5000,
    JSON.stringify({ elapsed: Date.now() - tKill0, rKill }));

  // 11d. 宽限期内用户执行 timeout --extend 3 → 延长宽限期，进程顺利完成
  const rExt = await mkLocal(800).runAgent({
    cli: "agy", cwd: repo, prompt: "p", schemaPath: "s.json",
    timeoutSec: 0.15, timeoutGraceSec: 0.3, timeoutPollMs: 30,
    onSoftTimeout: async () => { await cli(["timeout", "T-20261122-to", "--extend", "3"], { cwd: repo, out: () => {} }); },
    tag: { batchId: "B-20261122-to", taskId: "T-20261122-to", stage: "IMPLEMENTING" },
  });
  expect("宽限期内执行 timeout --extend → 成功延后截止时间，任务正常完成 PASS",
    rExt.timedOut !== true && rExt.receipt?.verdict === "PASS",
    JSON.stringify(rExt));

  // 11e. 宽限期满无人操作 → 自动终止熔断（timedOut = true, timedOutByUser !== true）
  let warnedAuto = 0;
  const rAuto = await mkLocal(10_000).runAgent({
    cli: "agy", cwd: repo, prompt: "p", schemaPath: "s.json",
    timeoutSec: 0.15, timeoutGraceSec: 0.35, timeoutPollMs: 30,
    onSoftTimeout: () => { warnedAuto++; },
    tag: { batchId: "B-20261122-to", taskId: "T-20261122-to", stage: "IMPLEMENTING" },
  });
  expect("宽限期满无人工操作 → 先发预警，宽限到期后自动终止熔断（timedOut = true, 非人工触发）",
    warnedAuto === 1 && rAuto.timedOut === true && rAuto.timedOutByUser !== true,
    JSON.stringify({ warnedAuto, rAuto }));

  // 11f. 🟠 超时预警卡片包含 --kill、--extend 与宽限时长
  const warnCard = renderTimeoutWarningCard({
    batchId: "B-20261122-to", taskId: "T-20261122-to", stageLabel: "编码与自检",
    agentSummary: "agy-code（gemini-4-neon-high）", elapsedText: "40m", graceText: "30m",
    pid: 9999, planPath: "docs/orchestrator/batches/B-20261122-to/plan.md",
  });
  const wtTxt = cardText(warnCard);
  expect("超时预警卡片为橙色且包含 --kill / --extend / 30m 自动兜底提示",
    wtTxt.includes("orange") && wtTxt.includes("【运行超时预警 / 🟠】") && wtTxt.includes("timeout T-20261122-to --kill") && wtTxt.includes("timeout T-20261122-to --extend 1800") && wtTxt.includes("30m"),
    wtTxt);
}

// ---------------------------------------------------------------------------
// 12. status 自动收口已合入的 READY_TO_MERGE 任务（清理 worktree / 分支 / 锁 → MERGED）
// ---------------------------------------------------------------------------

function case12(): void {
  console.log("\n[12] status 自动核对并收口已合入基准的 READY_TO_MERGE 任务");
  const repo = join(tmp, "c12_repo");
  const bare = join(tmp, "c12_origin.git");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, "docs/handoff/T-20261122-am.md", "# T-20261122-am：自动收口测试\n");
  put(repo, "docs/orchestrator/batches/B-20261122-am/batch.json", JSON.stringify({
    batch_id: "B-20261122-am", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261122-am", title: "自动收口测试", handoff_path: "docs/handoff/T-20261122-am.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261122-am/plan.md", "# B-20261122-am\n");
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  const wt = join(tmp, "c12_wt");
  G(repo, ["worktree", "add", "-q", "-b", "orch/T-20261122-am", wt, "origin/develop"]);
  put(wt, "compiler/src/done.ts", "export const done = 1;\n");
  commitIn(wt, "agy-code", "T-20261122-am", "feat: done");
  put(repo, ".orchestrator/locks/T-20261122-am.lock", JSON.stringify({ task: "T-20261122-am", pid: 999999, ts: "2026-11-22T10:00:00.000Z", batch: "B-20261122-am", branch: "orch/T-20261122-am" }));
  const ts = { ...newTaskState("T-20261122-am", "2026-11-22T10:00:00.000Z"), state: "READY_TO_MERGE" as const, branch: "orch/T-20261122-am", worktreePath: wt };
  put(repo, ".orchestrator/state/B-20261122-am.json", JSON.stringify({ schema_version: 1, batch_id: "B-20261122-am", updated_at: "2026-11-22T10:00:00.000Z", tasks: { "T-20261122-am": ts } }, null, 2));

  // 合入前：status 保持 READY_TO_MERGE 且不碰 worktree
  const beforeOut = formatGlobalStatus({ root: repo, all: false });
  expect("合入前 status 保持 READY_TO_MERGE，worktree 仍在",
    beforeOut.includes("READY_TO_MERGE") && existsSync(wt),
    beforeOut);

  // 合入并推送到 origin/develop 后：仅运行 status 即可自动收口为 MERGED 并清理 worktree / 锁
  G(repo, ["merge", "-q", "--no-ff", "orch/T-20261122-am", "-m", "Merge orch/T-20261122-am"]);
  G(repo, ["push", "-q", "origin", "develop"]);
  const afterOut = formatGlobalStatus({ root: repo, all: false });
  const saved = JSON.parse(get(repo, ".orchestrator/state/B-20261122-am.json")) as { tasks: Record<string, { state: string; worktreePath: string | null }> };
  expect("合入并推送后执行 status 自动收口为 MERGED、清理 worktree 与锁并持久化状态",
    afterOut.includes("已自动收口合入") &&
    afterOut.includes("当前没有活跃批次") &&
    saved.tasks["T-20261122-am"]!.state === "MERGED" &&
    saved.tasks["T-20261122-am"]!.worktreePath === null &&
    !existsSync(wt) &&
    !existsSync(join(repo, ".orchestrator/locks/T-20261122-am.lock")),
    JSON.stringify({ afterOut, saved: saved.tasks["T-20261122-am"], wtExists: existsSync(wt) }));
  // 单任务批次收口即全部结束：全局 status 顺带在本地 develop 提交 plan.md 收口同步，不推送
  const subj = G(repo, ["log", "-1", "--format=%s"]);
  expect("全局 status 收口后批次已全部结束：在本地 develop 提交 plan.md 收口同步并提示待推送，origin/develop 不动",
    afterOut.includes("提交收口同步 plan.md") && afterOut.includes("未推送") && subj.includes("收口同步 plan.md（T-20261122-am → MERGED）") &&
    G(repo, ["rev-parse", "origin/develop"]).trim() === G(repo, ["rev-parse", "HEAD~1"]).trim(),
    afterOut + "\n" + subj);
}

// ---------------------------------------------------------------------------
// 13. 回执 process_friction（流程摩擦）字段：合法回执保留、空串剔除、非数组报错
// ---------------------------------------------------------------------------

function case13(): void {
  console.log("\n[13] 回执 process_friction：合法保留、空串剔除、类型错误报错");
  const ok = normalizeReceipt({ verdict: "PASS", commit: null, summary: "s", unexpected_notes: [], process_friction: ["规则 X 要求写台账，但回写名单不收台账，未写", " "] });
  expect("合法 process_friction 保留且剔除空串", ok.errors.length === 0 && ok.receipt?.process_friction?.length === 1, JSON.stringify(ok));
  const none = normalizeReceipt({ verdict: "PASS", commit: null, summary: "s", unexpected_notes: [] });
  expect("旧回执不带 process_friction 仍合法", none.errors.length === 0 && none.receipt?.process_friction === undefined, JSON.stringify(none));
  const bad = normalizeReceipt({ verdict: "PASS", commit: null, summary: "s", unexpected_notes: [], process_friction: "不是数组" });
  expect("process_friction 不是数组时报错", bad.errors.some((e) => e.includes("process_friction")), JSON.stringify(bad));
  expect("回执 schema 声明了 process_friction", JSON.stringify(AGENT_RECEIPT_SCHEMA).includes("process_friction"), "");
}

// ---------------------------------------------------------------------------
// 14. 跨机无 .orchestrator/state 缓存时，无参数 status 按 Git 与 plan.md 只读重建
// ---------------------------------------------------------------------------

function case14(): void {
  console.log("\n[14] 跨机无 .orchestrator 缓存时，无参数 status 按 Git / plan.md / 远端 orch/* 只读重建");
  const repo = join(tmp, "c14_repo");
  const bare = join(tmp, "c14_origin.git");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);

  const mkBatchJson = (bid: string, tid: string, step0 = false): string => JSON.stringify({
    batch_id: bid, base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: tid, title: "标题 " + tid, handoff_path: "docs/handoff/" + tid + ".md", step0_required: step0, depends_on: [] }],
  }, null, 2);
  const mkPlan = (bid: string, tid: string, exec: string): string => [
    "# 批次 " + bid, "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| " + tid + " | 目标 | " + exec + " | 状态 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n");

  const batches: [string, string, boolean][] = [
    ["B-20261123-merged", "T-20261123-merged", false],
    ["B-20261123-aborted", "T-20261123-aborted", false],
    ["B-20261123-blocked", "T-20261123-blocked", false],
    ["B-20261123-step0", "T-20261123-step0", true],
    ["B-20261123-pending", "T-20261123-pending", false],
  ];
  for (const [bid, tid, s0] of batches) {
    put(repo, "docs/handoff/" + tid + ".md", "# " + tid + "：任务\n");
    put(repo, "docs/orchestrator/batches/" + bid + "/batch.json", mkBatchJson(bid, tid, s0));
    put(repo, "docs/orchestrator/batches/" + bid + "/plan.md", mkPlan(bid, tid, "待开工"));
  }
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  // 1) 已合入的批次：建工作分支提交并合回 develop + push
  G(repo, ["checkout", "-q", "-b", "orch/T-20261123-merged", "origin/develop"]);
  put(repo, "compiler/src/m.ts", "export const m = 1;\n");
  commitIn(repo, "agy-code", "T-20261123-merged", "feat: merged");
  G(repo, ["push", "-q", "origin", "orch/T-20261123-merged"]);
  G(repo, ["checkout", "-q", "develop"]);
  G(repo, ["merge", "-q", "--no-ff", "orch/T-20261123-merged", "-m", "Merge merged"]);
  G(repo, ["push", "-q", "origin", "develop"]);
  G(repo, ["branch", "-D", "orch/T-20261123-merged"]);

  // 2) 已终止的批次：远端 orch 分支 runs/*.md 记录 ABORTED
  G(repo, ["checkout", "-q", "-b", "orch/T-20261123-aborted", "origin/develop"]);
  put(repo, "docs/orchestrator/batches/B-20261123-aborted/runs/T-20261123-aborted.md", "# T-20261123-aborted\n\n- 当前阶段：ABORTED（已终止）；返工 0 次；预检重试 0 次；第 0 步退回 0 次\n");
  commitIn(repo, "agy-code", "T-20261123-aborted", "docs(orchestrator): 同步 plan.md（终止）");
  G(repo, ["push", "-q", "origin", "orch/T-20261123-aborted"]);
  G(repo, ["checkout", "-q", "develop"]);
  G(repo, ["branch", "-D", "orch/T-20261123-aborted"]);

  // 3) 远端挂起 BLOCKED_HUMAN 的批次（且本地分支落后于远端，验证选较新远端分支）
  G(repo, ["checkout", "-q", "-b", "orch/T-20261123-blocked", "origin/develop"]);
  put(repo, "compiler/src/b.ts", "export const b = 1;\n");
  commitIn(repo, "agy-code", "T-20261123-blocked", "feat: wip");
  const oldLocalSha = G(repo, ["rev-parse", "HEAD"]).trim();
  put(repo, "docs/orchestrator/batches/B-20261123-blocked/runs/T-20261123-blocked.md", "# T-20261123-blocked\n\n- 当前阶段：BLOCKED_HUMAN（等待用户决策）；返工 1 次；预检重试 2 次；第 0 步退回 0 次\n");
  put(repo, "docs/orchestrator/batches/B-20261123-blocked/decisions/T-20261123-blocked_Q1.md", "# T-20261123-blocked 决策单：规范裁定 · 需拍板边界行为\n");
  commitIn(repo, "agy-code", "T-20261123-blocked", "docs(orchestrator): 同步 plan.md（IMPLEMENTING → BLOCKED_HUMAN）");
  G(repo, ["push", "-q", "origin", "orch/T-20261123-blocked"]);
  // 把本地分支回退到旧提交，模拟切回旧机器只 git fetch 过
  G(repo, ["reset", "-q", "--hard", oldLocalSha]);
  G(repo, ["checkout", "-q", "develop"]);

  // 4) 第 0 步设计卡刚提交、尚未核对的远端分支 → 重建为 STEP0_REVIEW
  G(repo, ["checkout", "-q", "-b", "orch/T-20261123-step0", "origin/develop"]);
  put(repo, "docs/orchestrator/batches/B-20261123-step0/runs/T-20261123-step0.md", "# T-20261123-step0\n\n- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）；返工 0 次；预检重试 0 次；第 0 步退回 0 次\n");
  commitIn(repo, "agy-code", "T-20261123-step0", "docs(orchestrator): 同步 plan.md（PREPARE → STEP0_IMPL）");
  put(repo, "docs/log/tasks/T-20261123-step0.md", "# log\n\n```json impact-predict\n{}\n```\n");
  commitIn(repo, "agy-code", "T-20261123-step0", "docs(tasks): 第 0 步设计卡与预测");
  G(repo, ["push", "-q", "origin", "orch/T-20261123-step0"]);
  G(repo, ["checkout", "-q", "develop"]);
  G(repo, ["branch", "-D", "orch/T-20261123-step0"]);

  // 确保 .orchestrator 不存在（纯新机器）
  rmSync(join(repo, ".orchestrator"), { recursive: true, force: true });

  const activeOut = formatGlobalStatus({ root: repo, all: false, worktreesRoot: join(tmp, "c14_wt") });
  expect("无缓存时自动隐藏已合入（MERGED）与已终止（ABORTED）批次",
    !activeOut.includes("B-20261123-merged") && !activeOut.includes("B-20261123-aborted") && activeOut.includes("已隐藏 2 个已结束的历史批次"),
    activeOut);
  expect("无缓存时从较新远端分支恢复 BLOCKED_HUMAN、返工计数与决策单路径高亮",
    activeOut.includes("T-20261123-blocked  BLOCKED_HUMAN") &&
    activeOut.includes("返工 1  预检重试 2") &&
    activeOut.includes("T-20261123-blocked_Q1.md") &&
    activeOut.includes("规范裁定 · 需拍板边界行为"),
    activeOut);
  expect("无缓存时第 0 步已写设计卡未核对重建为 STEP0_REVIEW（不误判为 PENDING 或跳过核对）",
    activeOut.includes("T-20261123-step0  STEP0_REVIEW"),
    activeOut);
  expect("真正未开工的批次保持 PENDING，且只读重建不往磁盘写 .orchestrator/state",
    activeOut.includes("T-20261123-pending  PENDING") &&
    activeOut.includes("由 Git/plan.md 重建") &&
    !existsSync(join(repo, ".orchestrator/state")),
    activeOut);

  const allOut = formatGlobalStatus({ root: repo, all: true, worktreesRoot: join(tmp, "c14_wt") });
  expect("--all 下展示重建出的 MERGED 与 ABORTED 历史批次",
    allOut.includes("T-20261123-merged  MERGED") && allOut.includes("T-20261123-aborted  ABORTED"),
    allOut);
}

// ---------------------------------------------------------------------------
// 15. 工作分支 --no-track + 脏上游自清理 + plan.md 同步归属迁出方 + 第 0 步核对只读工具集
// ---------------------------------------------------------------------------

async function case15(): Promise<void> {
  console.log("\n[15] 工作分支 --no-track、plan.md 同步提交归属迁出方与第 0 步核对只读工具边界");
  const repo = join(tmp, "c15_repo");
  const bare = join(tmp, "c15_bare.git");
  const wtsRoot = join(tmp, "c15_wts");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "docs/handoff/T-20261123-fix3.md", "# T-20261123-fix3：三项修复验证\n");
  put(repo, "docs/orchestrator/batches/B-20261123-fix3/batch.json", JSON.stringify({
    batch_id: "B-20261123-fix3", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261123-fix3", title: "三项修复验证", handoff_path: "docs/handoff/T-20261123-fix3.md", step0_required: true, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261123-fix3/plan.md", [
    "# 批次 B-20261123-fix3", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261123-fix3 | 三项修复验证 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  // 15a. LocalRunner.prepareWorkspace 使用 --no-track（不跟踪 origin/develop），且复用分支时自动清理被污染的 origin/develop 上游
  const localRunner = new LocalRunner({ repoRoot: repo, worktreesRoot: wtsRoot });
  const wsTrack = await localRunner.prepareWorkspace("T-20261123-notrack", "origin/develop");
  const up1 = spawnSync("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "orch/T-20261123-notrack@{u}"], { cwd: repo, encoding: "utf8" });
  expect("prepareWorkspace 建分支使用 --no-track，不设置指向 origin/develop 的上游",
    up1.status !== 0,
    "upstream=" + (up1.stdout ?? "").trim());

  // 人为污染上游为 origin/develop，再 resume 应自动 --unset-upstream
  G(repo, ["branch", "--set-upstream-to=origin/develop", "orch/T-20261123-notrack"]);
  await localRunner.prepareWorkspace("T-20261123-notrack", "origin/develop", { resume: true });
  const up2 = spawnSync("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "orch/T-20261123-notrack@{u}"], { cwd: repo, encoding: "utf8" });
  expect("prepareWorkspace 复用旧分支时自动清除指向 origin/develop 的误设上游",
    up2.status !== 0,
    "upstream=" + (up2.stdout ?? "").trim());
  await localRunner.cleanupWorkspace(wsTrack.worktreePath, wsTrack.branch);

  // 15b. 第 0 步完整流转：STEP0_IMPL → STEP0_REVIEW → STEP0_IMPL → STEP0_REVIEW → IMPLEMENTING（拦截在 IMPLEMENTING）
  // 校验每次 syncAndCommit 的提交作者归属迁出方 + doStep0Review 工具边界与提示词
  const captured: { stage: string; allowedTools?: string; prompt: string }[] = [];
  let step0ImplRound = 0;
  let step0ReviewRound = 0;
  let wtPath = "";
  const mockRunner = {
    name: "mock-c15",
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await localRunner.prepareWorkspace(taskId, baseRef, opts);
      wtPath = r.worktreePath;
      return r;
    },
    async runCommand() { return { code: 0, stdout: "", stderr: "" }; },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      captured.push({ stage, allowedTools: opts.allowedTools, prompt: opts.prompt });
      if (stage === "STEP0_IMPL") {
        step0ImplRound++;
        put(wtPath, "docs/log/tasks/T-20261123-fix3.md", "# log r" + step0ImplRound + "\n");
        const sha = commitIn(wtPath, "agy-code", "T-20261123-fix3", "docs(tasks): 设计卡第 " + step0ImplRound + " 轮");
        return { code: 0, sessionId: "s-impl", rawLogPath: "impl.log", receipt: { verdict: "PASS", commit: sha, summary: "设计卡完成", human_note: "已完成第 " + step0ImplRound + " 轮设计卡。", unexpected_notes: [] } };
      }
      if (stage === "STEP0_REVIEW") {
        step0ReviewRound++;
        if (step0ReviewRound === 1) {
          return { code: 0, sessionId: "s-rev1", rawLogPath: "rev1.log", receipt: { verdict: "REWORK", commit: null, summary: "请补全一处触点", human_note: "缺少 1 处触点，退回修订。", unexpected_notes: [] } };
        }
        return { code: 0, sessionId: "s-rev2", rawLogPath: "rev2.log", receipt: { verdict: "PASS", commit: null, summary: "第 0 步核对通过", human_note: "全部触点一致，准予进入实施。", unexpected_notes: [] } };
      }
      return {
        code: 0, sessionId: "s-impl", rawLogPath: "impl_stop.log",
        receipt: {
          verdict: "NEED_HUMAN", commit: null, summary: "演示暂停", human_note: "到达 IMPLEMENTING 即可停止。", unexpected_notes: [],
          human_gate: { gate_type: "SPEC_RULING", background: "bg", evidence: "ev", options: [{ key: "A", label: "A", pros_cons: "ok" }] },
        },
      };
    },
    async exportArchive(wt: string, sha: string) { return localRunner.exportArchive(wt, sha); },
    async pushWorkBranch() {},
    async cleanupWorkspace() {},
  };

  const ctx = createContext({ root: repo, batchId: "B-20261123-fix3", runner: mockRunner, notifier: new MemoryNotifier(), worktreesRoot: wtsRoot, opts: { skipFetch: true } });
  await runBatch(ctx);

  const logs = G(wtPath, ["log", "--format=%s ||| %(trailers:key=Agent,valueonly,separator=,)"]).trim().split("\n");
  const hasLine = (sub: string, agent: string): boolean => logs.some((l) => l.includes(sub) && l.startsWith("[" + agent + "] ") && l.endsWith("||| " + agent));
  expect("STEP0_IMPL → STEP0_REVIEW 的 plan.md 同步提交归属 agy-code（不反写成 claude-acceptance）",
    hasLine("同步 plan.md（STEP0_IMPL → STEP0_REVIEW）", "agy-code"),
    logs.join("\n"));
  expect("STEP0_REVIEW → STEP0_IMPL 的 plan.md 同步提交归属 claude-acceptance（不反写成 agy-code）",
    hasLine("同步 plan.md（STEP0_REVIEW → STEP0_IMPL）", "claude-acceptance"),
    logs.join("\n"));
  expect("STEP0_REVIEW → IMPLEMENTING 的 plan.md 同步提交归属 claude-acceptance（不反写成 agy-code）",
    hasLine("同步 plan.md（STEP0_REVIEW → IMPLEMENTING）", "claude-acceptance"),
    logs.join("\n"));

  const revCalls = captured.filter((c) => c.stage === "STEP0_REVIEW");
  expect("STEP0_REVIEW 传入只读 CLAUDE_STEP0_REVIEW_TOOLS（放开完整 Bash 且无 Write/Edit）且提示词明确禁止写文件",
    revCalls.length === 2 &&
    revCalls.every((c) => c.allowedTools === CLAUDE_STEP0_REVIEW_TOOLS) &&
    CLAUDE_STEP0_REVIEW_TOOLS.includes("Bash") && !CLAUDE_STEP0_REVIEW_TOOLS.includes("Bash(") &&
    !CLAUDE_STEP0_REVIEW_TOOLS.includes("Write") && !CLAUDE_STEP0_REVIEW_TOOLS.includes("Edit") &&
    revCalls[0]!.prompt.includes("不要在导出副本里写任何文件") && revCalls[0]!.prompt.includes("/tmp 自建临时目录写临时探针") &&
    revCalls[0]!.prompt.includes("Read / Glob / Grep") &&
    !revCalls[0]!.prompt.includes("验收报告写到 docs/tests/"),
    JSON.stringify({ tools: revCalls.map((c) => c.allowedTools), snippet: revCalls[0]?.prompt.slice(0, 600) }));

  expect("正式验收 CLAUDE_ALLOWED_TOOLS 在验收 worktree 内放开完整 Bash / Edit / Write（出口由钩子与收单检查按 ACCEPT_WRITE_RULES 把关）",
    CLAUDE_ALLOWED_TOOLS === "Read,Glob,Grep,Bash,Edit,Write",
    CLAUDE_ALLOWED_TOOLS);
}

// ---------------------------------------------------------------------------
// 16. 正式验收透传只读 merge-base 基线副本（--add-dir + 提示词注入 + 结束后清理）与 P15/P19/P20 提示词
// ---------------------------------------------------------------------------

async function case16(): Promise<void> {
  console.log("\n[16] 正式验收透传只读 merge-base 基线副本（--add-dir）、提示词对齐与双副本清理");
  // 16a. buildAgentInvocation 将 addDirs 透传为 --add-dir
  const inv = buildAgentInvocation({
    cli: "claude", prompt: "check", addDirs: ["/tmp/base_ro"],
  });
  const adIdx = inv.args.indexOf("--add-dir");
  expect("buildAgentInvocation 为 claude 透传 --add-dir <baseDir>",
    adIdx >= 0 && inv.args[adIdx + 1] === "/tmp/base_ro",
    inv.args.join(" "));

  // 16b. ACCEPTING 完整链路：保留 baseDir 注入提示词 + addDirs，执行完毕后 exportDir 与 baseDir 双双清理
  const repo = join(tmp, "c16_repo");
  const bare = join(tmp, "c16_bare.git");
  const wtsRoot = join(tmp, "c16_wts");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "compiler/src/base.ts", "export const ver = 1;\n");
  put(repo, "docs/tests/fuzz_seeds.json", JSON.stringify({ next_seed: 20280001, historical_used_seeds: [], allocations: [] }, null, 2) + "\n");
  put(repo, "docs/handoff/T-20261123-base.md", "# T-20261123-base：基线副本透传验证\n");
  put(repo, "docs/orchestrator/batches/B-20261123-base/batch.json", JSON.stringify({
    batch_id: "B-20261123-base", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261123-base", title: "基线副本透传验证", handoff_path: "docs/handoff/T-20261123-base.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261123-base/plan.md", [
    "# 批次 B-20261123-base", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261123-base | 基线副本透传验证 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  const localRunner = new LocalRunner({ repoRoot: repo, worktreesRoot: wtsRoot });
  let wtPath = "";
  let seenExportDir = "";
  let seenBaseDir = "";
  let baseExistedDuringAccept = false;
  let baseHasOldCode = false;
  let acceptPrompt = "";

  const mockRunner = {
    name: "mock-c16",
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await localRunner.prepareWorkspace(taskId, baseRef, opts);
      wtPath = r.worktreePath;
      return r;
    },
    async runCommand(_cwd: string, cmd: string) {
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过\n", stderr: "" };
      if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| **合计** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
      if (cmd.includes("impact_scan.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        if (m !== null) writeFileSync(m[1]!, JSON.stringify({ results: [] }));
        return { code: 0, stdout: "ok\n", stderr: "" };
      }
      if (cmd.includes("fuzz.ts")) return { code: 0, stdout: "健全性缺陷 0（内存）/ 0（类型）\n变异后不可达语句变多的变异体 0\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      if (stage === "IMPLEMENTING") {
        put(wtPath, "compiler/src/base.ts", "export const ver = 2;\n");
        const sha = commitIn(wtPath, "agy-code", "T-20261123-base", "feat: bump ver");
        return { code: 0, sessionId: "s-i", rawLogPath: "i.log", receipt: { verdict: "PASS", commit: sha, summary: "done", human_note: "已修改 base.ts。", unexpected_notes: [] } };
      }
      if (stage === "ACCEPTING") {
        seenExportDir = opts.cwd;
        seenBaseDir = opts.addDirs?.[0] ?? "";
        acceptPrompt = opts.prompt;
        baseExistedDuringAccept = seenBaseDir !== "" && existsSync(seenBaseDir);
        baseHasOldCode = baseExistedDuringAccept && existsSync(join(seenBaseDir, "compiler/src/base.ts")) && get(seenBaseDir, "compiler/src/base.ts").includes("ver = 1");
        return {
          code: 0, sessionId: "s-a", rawLogPath: "a.log",
          receipt: {
            verdict: "NEED_HUMAN", commit: null, summary: "验证完毕即停", human_note: "已完成基线透传验证。", unexpected_notes: [],
            human_gate: { gate_type: "SPEC_RULING", background: "bg", evidence: "ev", options: [{ key: "A", label: "A", pros_cons: "ok" }] },
          },
        };
      }
      return { code: 0, sessionId: "s-x", rawLogPath: "x.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "ok", unexpected_notes: [] } };
    },
    async exportArchive(wt: string, sha: string) { return localRunner.exportArchive(wt, sha); },
    async pushWorkBranch() {},
    async cleanupWorkspace(wt: string, br: string) { return localRunner.cleanupWorkspace(wt, br); },
  };

  const ctx = createContext({ root: repo, batchId: "B-20261123-base", runner: mockRunner, notifier: new MemoryNotifier(), worktreesRoot: wtsRoot, opts: { skipFetch: true } });
  await runBatch(ctx);

  expect("ACCEPTING 阶段通过 addDirs 透传独立的只读 merge-base 基线副本且保留旧版基线源码",
    seenExportDir !== "" && seenBaseDir !== "" && seenBaseDir !== seenExportDir && baseExistedDuringAccept && baseHasOldCode,
    JSON.stringify({ seenExportDir, seenBaseDir, baseExistedDuringAccept, baseHasOldCode, state: ctx.state.tasks["T-20261123-base"]?.state, block: ctx.state.tasks["T-20261123-base"]?.block }));
  expect("ACCEPTING 提示词注入基线副本路径、SOP §2.1/§2.3 主控代跑说明、diff/撤回变异指引与批次对账表口径",
    acceptPrompt.includes("基线对照副本（只读，merge-base）：" + seenBaseDir) &&
    acceptPrompt.includes("acceptance_sop.md §2.1") &&
    acceptPrompt.includes("diff -ru <baseDir>") &&
    acceptPrompt.includes("spec_corpus.ts --only=") &&
    acceptPrompt.includes("批次对账表等汇总表不动"),
    acceptPrompt.slice(0, 1200));
  expect("ACCEPTING 结束后同时清理 exportDir 与 baseDir，不留临时目录泄露",
    !existsSync(seenExportDir) && !existsSync(seenBaseDir),
    JSON.stringify({ exportLeft: existsSync(seenExportDir), baseLeft: existsSync(seenBaseDir) }));
}

// ---------------------------------------------------------------------------
// 17. 红线分层放权（保留自定义 human_gate）+ 拍板回写交接单并注入复核提示词（P25/P27）+ 第 0 步 MINOR_FIX 保留 step0_notes（P4）
// ---------------------------------------------------------------------------

async function case17(): Promise<void> {
  console.log("\n[17] 红线保留自定义 human_gate、拍板写交接单并注入复核（P25/P27）与第 0 步 MINOR_FIX 保留 step0_notes（P4）");
  const repo = join(tmp, "c17_repo");
  const bare = join(tmp, "c17_bare.git");
  const wtsRoot = join(tmp, "c17_wts");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "compiler/src/f.ts", "export const x = 1;\n");
  put(repo, "docs/tests/fuzz_seeds.json", JSON.stringify({ next_seed: 20280001, historical_used_seeds: [], allocations: [] }, null, 2) + "\n");
  put(repo, "docs/handoff/T-20261123-red.md", "# T-20261123-red：红线与决策闭环验证\n");
  put(repo, "docs/orchestrator/batches/B-20261123-red/batch.json", JSON.stringify({
    batch_id: "B-20261123-red", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261123-red", title: "红线与决策闭环验证", handoff_path: "docs/handoff/T-20261123-red.md", step0_required: true, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261123-red/plan.md", [
    "# 批次 B-20261123-red", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261123-red | 红线与决策闭环验证 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  const localRunner = new LocalRunner({ repoRoot: repo, worktreesRoot: wtsRoot });
  let wtPath = "";
  let step0ImplCalls = 0;
  let step0RevCalls = 0;
  let implCalls = 0;
  let acceptCalls = 0;
  let step0ImplPrompt2 = "";
  let acceptPrompt2 = "";

  const mockRunner = {
    name: "mock-c17",
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await localRunner.prepareWorkspace(taskId, baseRef, opts);
      wtPath = r.worktreePath;
      return r;
    },
    async runCommand(_cwd: string, cmd: string) {
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过\n", stderr: "" };
      if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| **合计** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
      if (cmd.includes("impact_scan.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        if (m !== null) writeFileSync(m[1]!, JSON.stringify({ results: [] }));
        return { code: 0, stdout: "ok\n", stderr: "" };
      }
      if (cmd.includes("fuzz.ts")) return { code: 0, stdout: "健全性缺陷 0（内存）/ 0（类型）\n变异后不可达语句变多的变异体 0\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      if (stage === "STEP0_IMPL") {
        step0ImplCalls++;
        if (step0ImplCalls === 2) step0ImplPrompt2 = opts.prompt;
        put(wtPath, "docs/log/tasks/T-20261123-red.md", "# log s0 r" + step0ImplCalls + "\n");
        const sha = commitIn(wtPath, "agy-code", "T-20261123-red", "docs(tasks): 第 0 步 r" + step0ImplCalls);
        return { code: 0, sessionId: "s-i", rawLogPath: "i.log", receipt: { verdict: "PASS", commit: sha, summary: "s0 ok", human_note: "完成设计卡。", unexpected_notes: [] } };
      }
      if (stage === "STEP0_REVIEW") {
        step0RevCalls++;
        if (step0RevCalls === 1) {
          return {
            code: 0, sessionId: "s-r", rawLogPath: "r1.log",
            receipt: {
              verdict: "MINOR_FIX", commit: null, summary: "补触点并答复口径", human_note: "退回补触点并附口径答复。",
              rework_items: ["补齐模式解构 FC 触点"],
              step0_notes: ["E0322-N1 改 known 归 1b"],
              unexpected_notes: [],
            },
          };
        }
        return { code: 0, sessionId: "s-r", rawLogPath: "r2.log", receipt: { verdict: "PASS", commit: null, summary: "第 0 步通过", human_note: "核对通过。", unexpected_notes: [] } };
      }
      if (stage === "IMPLEMENTING") {
        implCalls++;
        put(wtPath, "compiler/src/f.ts", "export const x = " + (implCalls + 1) + ";\n");
        const sha = commitIn(wtPath, "agy-code", "T-20261123-red", "feat: impl r" + implCalls);
        return { code: 0, sessionId: "s-i", rawLogPath: "impl.log", receipt: { verdict: "PASS", commit: sha, summary: "impl ok", human_note: "编码完成。", unexpected_notes: [] } };
      }
      if (stage === "ACCEPTING") {
        acceptCalls++;
        if (acceptCalls === 1) {
          // 首轮挂红并给出精准自定义 human_gate，同时在验收 worktree 写入并提交首轮报告与“## 验收结论”
          put(opts.cwd, "docs/tests/" + new Date().toISOString().slice(0, 10) + "_red_acceptance.md", "# 首轮报告\n");
          const curH = get(opts.cwd, "docs/handoff/T-20261123-red.md");
          put(opts.cwd, "docs/handoff/T-20261123-red.md", curH + "\n## 验收结论\n\n- **结论：** 不通过（待用户裁定）\n");
          commitAcc(opts.cwd, "T-20261123-red");
          return {
            code: 0, sessionId: "s-a", rawLogPath: "a1.log",
            receipt: {
              verdict: "NEED_HUMAN", commit: null, summary: "发现既有 D242 与本单 1 处漏路径", human_note: "建议选 A 修本单漏路径，D242 留后续单。",
              metrics: { soundness_defects: 2 },
              unexpected_notes: [],
              human_gate: {
                gate_type: "SOUNDNESS_REDLINE",
                background: "本单 1 处漏路径 + 既有 D242",
                evidence: "探针 H01 / H09",
                options: [
                  { key: "A", label: "A（推荐）：修本单漏路径，D242 留后续单", pros_cons: "范围可控" },
                  { key: "B", label: "B：一并修 D242", pros_cons: "扩大范围" },
                ],
              },
            },
          };
        }
        acceptPrompt2 = opts.prompt;
        return { code: 0, sessionId: "s-a", rawLogPath: "a2.log", receipt: { verdict: "PASS", commit: null, summary: "复核通过", human_note: "返工已清零。", unexpected_notes: [] } };
      }
      return { code: 0, sessionId: "s-x", rawLogPath: "x.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "ok", unexpected_notes: [] } };
    },
    async exportArchive(wt: string, sha: string) { return localRunner.exportArchive(wt, sha); },
    async pushWorkBranch() {},
    async cleanupWorkspace(wt: string, br: string) { return localRunner.cleanupWorkspace(wt, br); },
  };

  const ctx = createContext({ root: repo, batchId: "B-20261123-red", runner: mockRunner, notifier: new MemoryNotifier(), worktreesRoot: wtsRoot, opts: { skipFetch: true } });
  await runBatch(ctx);
  const t1 = ctx.state.tasks["T-20261123-red"]!;
  expect("P4：第 0 步 MINOR_FIX 同时保留 step0_notes 与 rework_items 传回实施线",
    step0ImplPrompt2.includes("补齐模式解构 FC 触点") && step0ImplPrompt2.includes("口径答复/补充：E0322-N1 改 known 归 1b"),
    step0ImplPrompt2.slice(-500));
  expect("验收线返回 NEED_HUMAN 且带 soundness_defects > 0 时，原样保留自定义 human_gate 选项且 resume 指向 IMPLEMENTING",
    t1.state === "BLOCKED_HUMAN" &&
    t1.block?.gate_type === "SOUNDNESS_REDLINE" &&
    t1.block?.resume === "IMPLEMENTING" &&
    t1.block?.options.some((o) => o.label.includes("修本单漏路径，D242 留后续单")) === true,
    JSON.stringify(t1.block));

  // 用户拍板选 A 并续跑至 READY_TO_MERGE
  const dec = await decideTask(ctx, "T-20261123-red", { choice: "A", note: "按 A 修本单，D242 留后续单" }, { run: true });
  const t2 = ctx.state.tasks["T-20261123-red"]!;
  const handoffFinal = get(wtPath, "docs/handoff/T-20261123-red.md");
  expect("P25/P27：拍板后推进 reworkCount、在交接单写入人工决策记录、复核提示词注入拍板摘要与相对上轮增量改动并要求写「## 复核结论」与 _rework 报告",
    dec.ok &&
    t2.state === "READY_TO_MERGE" &&
    t2.reworkCount === 1 &&
    handoffFinal.includes("## 人工决策记录（Q1：") &&
    handoffFinal.includes("按 A 修本单，D242 留后续单") &&
    handoffFinal.includes("## 复核结论") &&
    acceptPrompt2.includes("用户已拍板决策 Q1") &&
    acceptPrompt2.includes("按 A 修本单，D242 留后续单") &&
    acceptPrompt2.includes("相对上一轮验收提交") &&
    acceptPrompt2.includes("compiler/src/f.ts") &&
    acceptPrompt2.includes("末尾追加“## 复核结论”") &&
    acceptPrompt2.includes("_red_acceptance_rework.md"),
    JSON.stringify({ state: t2.state, rework: t2.reworkCount, handoffTail: handoffFinal.slice(-500), promptTail: acceptPrompt2.slice(-600) }));
}

async function case18(): Promise<void> {
  console.log("\n[18] SOP 减停单闭环：选项级 next_stage 直达 ACCEPTING 复用主控事实 + 待用户裁定语义 + 提示词对齐");
  // 1) normalizeReceipt 支持 human_gate.options[].next_stage，非法值拒绝
  const okRec = normalizeReceipt({
    verdict: "NEED_HUMAN", commit: null, summary: "范围外既有缺陷待裁定", unexpected_notes: [],
    human_gate: {
      gate_type: "SOUNDNESS_REDLINE", background: "bg", evidence: "ev",
      options: [
        { key: "A", label: "本单直接收尾", pros_cons: "省一轮返工", next_stage: "ACCEPTING" },
        { key: "B", label: "扩范围修", pros_cons: "返工", next_stage: "IMPLEMENTING" },
        { key: "C", label: "暂停", pros_cons: "人工看", next_stage: "HOLD" },
        { key: "D", label: "终止", pros_cons: "放弃", next_stage: "ABORT" },
      ],
    },
  });
  expect("normalizeReceipt：接受合法 next_stage（ACCEPTING/IMPLEMENTING/HOLD/ABORT）",
    okRec.errors.length === 0 && okRec.receipt?.human_gate?.options[0]?.next_stage === "ACCEPTING",
    JSON.stringify(okRec));
  const badRec = normalizeReceipt({
    verdict: "NEED_HUMAN", commit: null, summary: "s", unexpected_notes: [],
    human_gate: {
      gate_type: "SCOPE_CHANGE", background: "bg", evidence: "ev",
      options: [{ key: "A", label: "x", pros_cons: "y", next_stage: "INVALID_STAGE" }],
    },
  });
  expect("normalizeReceipt：拒绝非法 next_stage", badRec.errors.length > 0, JSON.stringify(badRec));

  // 2) tickets.ts 对“待用户裁定”映射为“暂停”，而非“退回返工”
  const stPending = deriveTicketState("# T\n\n## 验收结论\n\n- **结论：** 待用户裁定\n", { openBranch: true, merged: false, locked: false });
  const stFail = deriveTicketState("# T\n\n## 验收结论\n\n- **结论：** 不通过（待用户裁定）\n", { openBranch: true, merged: false, locked: false });
  expect("tickets.ts：「待用户裁定」映射为暂停，「不通过（待用户裁定）」仍映射为退回返工",
    stPending.state === "暂停" && stFail.state === "退回返工",
    JSON.stringify({ stPending, stFail }));

  // 3) 提示词对齐：第 0 步核对放开 Bash 只读命令 & 不要求复现原型；验收支持范围外既有缺陷 PASS_WITH_NOTES
  const pCtx = {
    batchId: "B-20261124-sop", task: { id: "T-20261124-sop", title: "sop", handoff_path: "docs/handoff/T-20261124-sop.md", step0_required: true, depends_on: [] },
    handoffPath: "docs/handoff/T-20261124-sop.md", logPath: "docs/log/tasks/T-20261124-sop.md", branch: "orch/T-20261124-sop", baseRef: "origin/develop", agentId: "claude-acceptance",
  };
  const pStep0Impl = promptStep0Impl({ ...pCtx, agentId: "agy-code" });
  const pStep0Rev = promptStep0Review(pCtx, { exportDir: "/tmp/exp" });
  const pAcc = promptAccepting(pCtx, { workDir: "/tmp/acc", accBranch: "orch/T-x-acc", accTip: "abc", baseDir: "/tmp/base", facts: "facts", rework: false, reportName: "2026-11-24_sop_acceptance.md" });
  expect("提示词同步：第 0 步减停单、只读核对放开 Bash 只读命令且不要求复现原型、验收范围外既有缺陷直接 PASS_WITH_NOTES",
    pStep0Impl.includes("减少不必要停单") &&
    pStep0Rev.includes("Bash 只读命令") &&
    !pStep0Rev.includes("严禁带 `cd ... &&`") &&
    pStep0Rev.includes("不要求复现实施方") &&
    pAcc.includes("直接给 PASS_WITH_NOTES 放行") &&
    pAcc.includes("待用户裁定") &&
    pAcc.includes("next_stage"),
    JSON.stringify({ s0i: pStep0Impl.length, s0r: pStep0Rev.length, acc: pAcc.length }));

  // 4) 端到端：验收挂 NEED_HUMAN 且选项 A 标 next_stage="ACCEPTING" → 选 A 直达 ACCEPTING，不回 IMPLEMENTING、不重跑 regress --full/fuzz，直接复用上轮全绿事实收尾
  const base = join(tmp, "c18_direct_accept");
  const repo = join(base, "repo");
  const bare = join(base, "bare.git");
  const wtsRoot = join(base, "wts");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  G(repo, ["config", "user.name", "t"]);
  G(repo, ["config", "user.email", "t@x.invalid"]);
  put(repo, "compiler/src/f.ts", "export const x = 1;\n");
  put(repo, "docs/tests/fuzz_seeds.json", JSON.stringify({ next_seed: 20290001, historical_used_seeds: [], allocations: [] }, null, 2));
  put(repo, "docs/handoff/T-20261124-da.md", "# T-20261124-da：直达验收收尾\n\n## 要做什么\n修 bug\n");
  put(repo, "docs/orchestrator/batches/B-20261124-da/batch.json", JSON.stringify({
    batch_id: "B-20261124-da", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261124-da", title: "直达验收收尾", handoff_path: "docs/handoff/T-20261124-da.md", step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261124-da/plan.md", [
    "# 批次 B-20261124-da", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261124-da | 直达验收收尾 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);

  const localRunner = new LocalRunner({ repoRoot: repo, worktreesRoot: wtsRoot });
  let wtPath = "";
  let implCalls = 0;
  let acceptCalls = 0;
  let regressFullRuns = 0;
  let fuzzRuns = 0;
  let acceptPrompt2 = "";

  const mockRunner = {
    name: "mock-c18",
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await localRunner.prepareWorkspace(taskId, baseRef, opts);
      wtPath = r.worktreePath;
      return r;
    },
    async runCommand(_cwd: string, cmd: string) {
      if (cmd.includes("regress.ts --full")) regressFullRuns++;
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过\n", stderr: "" };
      if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| **合计** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
      if (cmd.includes("impact_scan.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        if (m !== null) writeFileSync(m[1]!, JSON.stringify({ results: [] }));
        return { code: 0, stdout: "ok\n", stderr: "" };
      }
      if (cmd.includes("fuzz.ts")) { fuzzRuns++; return { code: 0, stdout: "健全性缺陷 0（内存）/ 0（类型）\n变异后不可达语句变多的变异体 0\n", stderr: "" }; }
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      if (stage === "IMPLEMENTING") {
        implCalls++;
        put(wtPath, "compiler/src/f.ts", "export const x = 2;\n");
        const sha = commitIn(wtPath, "agy-code", "T-20261124-da", "feat: fix");
        return { code: 0, sessionId: "s-i", rawLogPath: "i.log", receipt: { verdict: "PASS", commit: sha, summary: "impl ok", human_note: "编码完成。", unexpected_notes: [] } };
      }
      if (stage === "ACCEPTING") {
        acceptCalls++;
        if (acceptCalls === 1) {
          put(opts.cwd, "docs/tests/2026-11-24_da_acceptance.md", "# 首轮报告\n");
          const curH = get(opts.cwd, "docs/handoff/T-20261124-da.md");
          put(opts.cwd, "docs/handoff/T-20261124-da.md", curH + "\n## 验收结论\n\n- **结论：** 待用户裁定\n");
          commitAcc(opts.cwd, "T-20261124-da");
          return {
            code: 0, sessionId: "s-a", rawLogPath: "a1.log",
            receipt: {
              verdict: "NEED_HUMAN", commit: null, summary: "本单合格，范围存疑待裁定", human_note: "选 A 直接收尾，选 B 扩范围返工。",
              metrics: { soundness_defects: 1 },
              unexpected_notes: [],
              human_gate: {
                gate_type: "SOUNDNESS_REDLINE", background: "范围存疑", evidence: "H01",
                options: [
                  { key: "A", label: "A（推荐）：按已验收收尾，另开单", pros_cons: "不空转", next_stage: "ACCEPTING" },
                  { key: "B", label: "B：扩范围退回实施线修", pros_cons: "需返工", next_stage: "IMPLEMENTING" },
                ],
              },
            },
          };
        }
        acceptPrompt2 = opts.prompt;
        return { code: 0, sessionId: "s-a", rawLogPath: "a2.log", receipt: { verdict: "PASS", commit: null, summary: "按 Q1 选 A 收尾通过", human_note: "已追加台账与验收结论。", unexpected_notes: [] } };
      }
      return { code: 0, sessionId: "s-x", rawLogPath: "x.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "ok", unexpected_notes: [] } };
    },
    async exportArchive(wt: string, sha: string) { return localRunner.exportArchive(wt, sha); },
    async pushWorkBranch() {},
    async cleanupWorkspace(wt: string, br: string) { return localRunner.cleanupWorkspace(wt, br); },
  };

  const ctx = createContext({ root: repo, batchId: "B-20261124-da", runner: mockRunner, notifier: new MemoryNotifier(), worktreesRoot: wtsRoot, opts: { skipFetch: true } });
  await runBatch(ctx);
  const tBlocked = ctx.state.tasks["T-20261124-da"]!;
  expect("验收线带 next_stage=ACCEPTING 的选项保留在 block.options 中",
    tBlocked.state === "BLOCKED_HUMAN" && tBlocked.block?.options[0]?.resume === "ACCEPTING" && tBlocked.block?.options[1]?.resume === "IMPLEMENTING",
    JSON.stringify(tBlocked.block));

  // 同时验证选 B 会正确路由回 IMPLEMENTING（纯函数不改真实 ctx）
  const previewB = applyDecision(ctx.state, "T-20261124-da", { choice: "B", note: "扩范围修" }, new Date().toISOString());
  expect("applyDecision：选 B 按 next_stage 回到 IMPLEMENTING 且 reworkCount 推进为 1",
    previewB.error === undefined && previewB.state.tasks["T-20261124-da"]?.state === "IMPLEMENTING" && previewB.state.tasks["T-20261124-da"]?.reworkCount === 1,
    JSON.stringify(previewB.state.tasks["T-20261124-da"]));

  // 真实拍板选 A：直达 ACCEPTING，跳过 IMPLEMENTING 与主控重跑，复用上轮事实收尾
  const decA = await decideTask(ctx, "T-20261124-da", { choice: "A", note: "直接收尾" }, { run: true });
  const tDone = ctx.state.tasks["T-20261124-da"]!;
  expect("选 A 直达 ACCEPTING 收尾：零无效实施返工、不重跑 regress --full/fuzz、复用上轮全绿事实、最终进入 READY_TO_MERGE",
    decA.ok &&
    tDone.state === "READY_TO_MERGE" &&
    implCalls === 1 &&
    acceptCalls === 2 &&
    tDone.reworkCount === 0 &&
    regressFullRuns === 1 &&
    fuzzRuns === 1 &&
    acceptPrompt2.includes("直接复用上一轮已全绿的主控实测事实") &&
    acceptPrompt2.includes("源码 / 语料 / 库 / 规范零改动"),
    JSON.stringify({ state: tDone.state, implCalls, acceptCalls, rework: tDone.reworkCount, regressFullRuns, fuzzRuns, promptHead: acceptPrompt2.slice(0, 500) }));

  // 5) NEED_HUMAN 伴随 rework_items / step0_notes 时，拍板退回 STEP0_IMPL 必须完整保留传给实施线
  const base2 = join(tmp, "c18_need_human_carry");
  const repo2 = join(base2, "repo");
  const bare2 = join(base2, "bare.git");
  const wtsRoot2 = join(base2, "wts");
  mkdirSync(repo2, { recursive: true });
  G(repo2, ["init", "-q", "-b", "develop"]);
  G(repo2, ["config", "user.name", "t"]);
  G(repo2, ["config", "user.email", "t@x.invalid"]);
  put(repo2, "docs/handoff/T-20261125-nh.md", "# T-20261125-nh：NEED_HUMAN 携带返工项\n\n## 要做什么\n测试\n");
  put(repo2, "docs/orchestrator/batches/B-20261125-nh/batch.json", JSON.stringify({
    batch_id: "B-20261125-nh", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: "T-20261125-nh", title: "NEED_HUMAN 携带返工项", handoff_path: "docs/handoff/T-20261125-nh.md", step0_required: true, depends_on: [] }],
  }, null, 2));
  put(repo2, "docs/orchestrator/batches/B-20261125-nh/plan.md", [
    "# 批次 B-20261125-nh", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261125-nh | NEED_HUMAN 携带返工项 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  G(repo2, ["add", "-A"]);
  G(repo2, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare2]);
  G(repo2, ["remote", "add", "origin", bare2]);
  G(repo2, ["push", "-q", "-u", "origin", "develop"]);
  const lr2 = new LocalRunner({ repoRoot: repo2, worktreesRoot: wtsRoot2 });
  let wt2 = "";
  let s0Calls = 0;
  let s0Prompt2 = "";
  const mr2 = {
    name: "mock-c18-nh",
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await lr2.prepareWorkspace(taskId, baseRef, opts);
      wt2 = r.worktreePath;
      return r;
    },
    async runCommand(_cwd: string, cmd: string) {
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      if (stage === "STEP0_IMPL") {
        s0Calls++;
        if (s0Calls === 2) s0Prompt2 = opts.prompt;
        put(wt2, "docs/log/tasks/T-20261125-nh.md", "# log " + s0Calls + "\n");
        const sha = commitIn(wt2, "agy-code", "T-20261125-nh", "docs(tasks): s0 " + s0Calls);
        return { code: 0, sessionId: "s-i2", rawLogPath: "i2.log", receipt: { verdict: "PASS", commit: sha, summary: "s0 ok", human_note: "设计卡完成。", unexpected_notes: [] } };
      }
      if (stage === "STEP0_REVIEW") {
        if (s0Calls === 1) {
          return {
            code: 0, sessionId: "s-r2", rawLogPath: "r2.log",
            receipt: {
              verdict: "NEED_HUMAN", commit: null, summary: "规范裁定并退回重写", human_note: "需裁定并补触点。",
              rework_items: ["补齐 arena_typing.ts 6 处触点"],
              step0_notes: ["明确跨包同名手写语料名"],
              unexpected_notes: [],
              human_gate: {
                gate_type: "SPEC_RULING", background: "bg", evidence: "ev",
                options: [{ key: "A", label: "选 A 并重写第 0 步", pros_cons: "ok", next_stage: "STEP0_IMPL" }],
              },
            },
          };
        }
        return { code: 0, sessionId: "s-r2", rawLogPath: "r2b.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "ok", unexpected_notes: [] } };
      }
      if (stage === "IMPLEMENTING") {
        put(wt2, "docs/log/tasks/T-20261125-nh.md", "# impl\n");
        const sha = commitIn(wt2, "agy-code", "T-20261125-nh", "docs(tasks): impl");
        return { code: 0, sessionId: "s-i2", rawLogPath: "i2b.log", receipt: { verdict: "PASS", commit: sha, summary: "ok", human_note: "ok", unexpected_notes: [] } };
      }
      return { code: 0, sessionId: "s-a2", rawLogPath: "a2.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "ok", unexpected_notes: [] } };
    },
    async exportArchive(wt: string, sha: string) { return lr2.exportArchive(wt, sha); },
    async pushWorkBranch() {},
    async cleanupWorkspace(wt: string, br: string) { return lr2.cleanupWorkspace(wt, br); },
  };
  const ctx2 = createContext({ root: repo2, batchId: "B-20261125-nh", runner: mr2, notifier: new MemoryNotifier(), worktreesRoot: wtsRoot2, opts: { skipFetch: true } });
  await runBatch(ctx2);
  await decideTask(ctx2, "T-20261125-nh", { choice: "A", note: "按 A 执行" }, { run: true });
  expect("NEED_HUMAN 携带的 rework_items 与 step0_notes 在拍板退回 STEP0_IMPL 时完整传入提示词",
    s0Prompt2.includes("补齐 arena_typing.ts 6 处触点") &&
    s0Prompt2.includes("口径答复/补充：明确跨包同名手写语料名") &&
    s0Prompt2.includes("按 A 执行"),
    s0Prompt2.slice(-700));
}

// ---------------------------------------------------------------------------
// 19. 权限三档分流（bypassPermissions / dontAsk）、提示词口径清理与 validate 交接单误写 regress --full 静态预警
// ---------------------------------------------------------------------------

async function case19(): Promise<void> {
  console.log("\n[19] 权限三档分流、提示词口径清理与 validate 交接单误写 regress --full 静态预警");
  const invAccept = buildAgentInvocation({ cli: "claude", prompt: "accept" });
  expect("默认正式验收调用使用 bypassPermissions + 完整工具集",
    invAccept.args[invAccept.args.indexOf("--permission-mode") + 1] === "bypassPermissions" &&
    invAccept.args[invAccept.args.indexOf("--allowedTools") + 1] === CLAUDE_ALLOWED_TOOLS,
    invAccept.args.join(" "));
  const invStep0 = buildAgentInvocation({ cli: "claude", prompt: "step0", allowedTools: CLAUDE_STEP0_REVIEW_TOOLS });
  expect("第 0 步核对调用使用 dontAsk + 完整 Bash（无 Edit/Write）",
    invStep0.args[invStep0.args.indexOf("--permission-mode") + 1] === "dontAsk" &&
    invStep0.args[invStep0.args.indexOf("--allowedTools") + 1] === CLAUDE_STEP0_REVIEW_TOOLS,
    invStep0.args.join(" "));
  const invPrestart = buildAgentInvocation({ cli: "claude", prompt: "prestart", allowedTools: CLAUDE_READONLY_TOOLS });
  expect("主工作区开工预检保持 dontAsk + CLAUDE_READONLY_TOOLS 严格只读",
    invPrestart.args[invPrestart.args.indexOf("--permission-mode") + 1] === "dontAsk" &&
    invPrestart.args[invPrestart.args.indexOf("--allowedTools") + 1] === CLAUDE_READONLY_TOOLS,
    invPrestart.args.join(" "));

  const implP = promptImplementing({
    batchId: "B-20261125-p",
    task: { id: "T-20261125-p", title: "提示词核对", handoff_path: "docs/handoff/T-20261125-p.md", step0_required: false, depends_on: [] },
    handoffPath: "docs/handoff/T-20261125-p.md", logPath: "docs/log/tasks/T-20261125-p.md",
    branch: "orch/T-20261125-p", baseRef: "origin/develop", agentId: "agy-code",
  }, { rework: false });
  expect("实施提示词明确回归分档（默认不跑 --full）、提案按裁定追加注记保原句且区分任务告知项与流程摩擦",
    implP.includes("默认不跑 --full") &&
    implP.includes("追加注记并保留原拍板原句") &&
    implP.includes("需留意事项（告知）") &&
    implP.includes("不重复上报前序阶段已报过的同一摩擦"),
    implP.slice(0, 1200));

  const repo = join(tmp, "c19_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  put(repo, "docs/handoff/T-20261125-bad.md", "# T-20261125-bad\n\n### 完成标准\n- `regress --full` 全绿\n");
  // validate 另对交接单做路径存在性自查（T-20261209-v0-2-friction）：夹具仓库补上 ok 单引用的 compiler/tools/regress.ts，本断言仍只看 --full 预警
  put(repo, "compiler/tools/regress.ts", "");
  put(repo, "docs/handoff/T-20261125-ok.md", "# T-20261125-ok\n\n## 完成标准\n- `cd compiler && node tools/regress.ts` 与 `--catalog` 全绿（改动 `state_reset.ts` 例外时跑 `regress --full --with-cli`）\n");
  put(repo, "docs/orchestrator/batches/B-20261125-warn/batch.json", JSON.stringify({
    batch_id: "B-20261125-warn", base_branch: "origin/develop", mode: "serial",
    auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [
      { id: "T-20261125-bad", title: "误写 full", handoff_path: "docs/handoff/T-20261125-bad.md", step0_required: false, depends_on: [] },
      { id: "T-20261125-ok", title: "正常豁免", handoff_path: "docs/handoff/T-20261125-ok.md", step0_required: false, depends_on: [] },
    ],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/B-20261125-warn/plan.md", [
    "# 批次 B-20261125-warn", "",
    "<!-- ORCH:BEGIN:tasks -->",
    "| 任务 ID | 目标 | 执行状态 | 当前状态 |",
    "| :-- | :-- | :-- | :-- |",
    "| T-20261125-bad | 误写 full | 待开工 | 待指派 |",
    "| T-20261125-ok | 正常豁免 | 待开工 | 待指派 |",
    "<!-- ORCH:END:tasks -->",
  ].join("\n"));
  const lines: string[] = [];
  const rc = await cli(["validate", "B-20261125-warn"], { cwd: repo, out: (s) => lines.push(s) });
  const joined = lines.join("\n");
  expect("validate 对未注明 SOP §5 例外却写 regress --full 的交接单输出预警且返回 0，已注明例外的不误报",
    rc === 0 && joined.includes("validate 通过") && joined.includes("[WARN] T-20261125-bad") && !joined.includes("T-20261125-ok"),
    joined);
}

// ---------------------------------------------------------------------------
// 20. 任务告知项与流程摩擦二分拆解（plan.md 附 3、问题索引严重度、飞书完成卡与旧缓存兼容）
// ---------------------------------------------------------------------------

function case20(): void {
  console.log("\n[20] 任务告知项与流程摩擦二分拆解（附 3 分区、问题索引严重度、飞书完成卡与旧缓存兼容）");
  const repo = join(tmp, "c20_repo");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  const bid = "B-20261125-split";
  const tid = "T-20261125-split";
  put(repo, "docs/handoff/" + tid + ".md", "# " + tid + "：二分拆解\n");
  const spec = {
    batch_id: bid, base_branch: "origin/develop", mode: "serial" as const,
    auto_push_work_branch: true as const, auto_merge_develop: false as const, auto_push_develop: false as const,
    defaults: { impl_cli: "agy" as const, impl_agent_id: "agy-code", accept_cli: "claude" as const, accept_agent_id: "claude-acceptance" as const, max_preflight_retries: 2, max_auto_rework: 1, max_rework_rounds: 3, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: tid, title: "二分拆解", handoff_path: "docs/handoff/" + tid + ".md", step0_required: false, depends_on: [] }],
  };
  const ts = newTaskState(tid, "2026-11-25T10:00:00.000Z");
  ts.state = "READY_TO_MERGE";
  ts.branch = "orch/" + tid;
  // 混合：正常告知项 + 新字段 frictions + 旧缓存遗留混入 unexpected 的【流程摩擦·...】
  ts.unexpected = [
    "新增台账 D259（Minor，留后续单）",
    "【流程摩擦·agy-code·第 0 步：写设计卡】旧缓存混入的摩擦条目",
  ];
  ts.frictions = [
    "【流程摩擦·claude-acceptance·独立复核】SOP 未写第 2 轮非健全性误拒去向",
  ];
  ts.issues = [
    { at: "2026-11-25T10:01:00.000Z", stage: "ACCEPTING", kind: "流程摩擦", text: "【流程摩擦·claude-acceptance·独立复核】正文含健全性字样的摩擦" },
    { at: "2026-11-25T10:02:00.000Z", stage: "ACCEPTING", kind: "验收返工", text: "退回（含健全性缺陷 1 个）" },
  ];
  const state = { schema_version: 1 as const, batch_id: bid, updated_at: "2026-11-25T10:05:00.000Z", tasks: { [tid]: ts } };
  syncPlan({ root: repo, spec, state, baseRef: "HEAD", current: tid });

  const planMd = get(repo, "docs/orchestrator/batches/" + bid + "/plan.md");
  const runsMd = get(repo, "docs/orchestrator/batches/" + bid + "/runs/" + tid + ".md");
  expect("plan.md 附 3 分开展示“需你留意的任务事项（共 1 项）”与“流程摩擦（供后续优化流程，共 2 项）”且兼容剥离旧缓存摩擦",
    planMd.includes("**需你留意的任务事项（共 1 项）**") &&
    planMd.includes("新增台账 D259（Minor，留后续单）") &&
    planMd.includes("**流程摩擦（供后续优化流程，共 2 项）**") &&
    planMd.includes("旧缓存混入的摩擦条目") &&
    planMd.includes("SOP 未写第 2 轮非健全性误拒去向"),
    planMd.slice(-900));
  expect("plan.md 问题索引中 kind=流程摩擦 即使正文含“健全性”严重度仍为低，真正健全性返工仍为高",
    planMd.includes("| P01 | " + tid + " | 【流程摩擦·claude-acceptance·独立复核】正文含健全性字样的摩擦 | 低 |") &&
    planMd.includes("| P02 | " + tid + " | 退回（含健全性缺陷 1 个） | 高 |"),
    planMd.slice(0, 1200));
  expect("runs/ 流水文件同样分开“## 任务告知与需留意事项”与“## 流程摩擦”",
    runsMd.includes("## 任务告知与需留意事项") && runsMd.includes("## 流程摩擦"),
    runsMd);

  const cardWithBoth = renderDoneCard({
    taskId: tid, title: "二分拆解", regress: "40/40", branch: "orch/" + tid, batchId: bid,
    unexpected: ["新增台账 D259（Minor）", "【流程摩擦·旧】不该挤占需留意"],
    frictionCount: 2,
  });
  const txtBoth = cardText(cardWithBoth);
  expect("飞书完成卡“需留意”仅列业务告知项（剔除流程摩擦不挤占正文），末尾另附流程摩擦计数提示",
    txtBoth.includes("**需留意**：1) 新增台账 D259（Minor）。") &&
    !txtBoth.includes("不该挤占需留意") &&
    txtBoth.includes("**流程摩擦**：本单记录 3 条（供后续优化流程，详见 plan.md 附 3）。"),
    txtBoth);

  const cardFrictionOnly = renderDoneCard({
    taskId: tid, title: "仅摩擦", regress: "40/40", branch: "orch/" + tid, batchId: bid,
    unexpected: [], frictionCount: 1,
  });
  const txtFOnly = cardText(cardFrictionOnly);
  expect("仅有流程摩擦、无任务告知时，省略“需留意”整段，仅在末尾附流程摩擦轻提示",
    !txtFOnly.includes("**需留意**") && txtFOnly.includes("**流程摩擦**：本单记录 1 条"),
    txtFOnly);
}

function case21(): void {
  console.log("\n[21] 流程摩擦优化：fuzz 缺陷详情、regress 分项、第 0 步临时探针与待裁定项、撤回变异副本口径");
  // 1) fuzz 缺陷详情抽取
  const fuzzOut = [
    "❌ 内存健全性缺陷 #1：种子 E0106/E0106-P9.jn，变异「形参模态 → mut」：[LEAK] buf Vec<i64> 结束时仍存活",
    "--- 最小化后 ---",
    "fn take(mut v: Vec<i64>) -> i64 {",
    "    return v[0]",
    "}",
    "",
    "按内存规则拒绝码（拒绝数 / 其中参考执行有违例）：E0211 70/27",
    "逐算子（变异体 / 接受 / 拒绝 / 跳过）：值位替换为异类字面量 101/6/95/0",
    "差分：接受 132（干净 101，未验证 30，健全性缺陷 1（内存）/ 0（类型））",
  ].join("\n");
  const det = extractFuzzDefects(fuzzOut);
  expect("extractFuzzDefects：取出缺陷行与最小化程序，截掉统计尾部；无缺陷时为空",
    det.includes("内存健全性缺陷 #1") && det.includes("--- 最小化后 ---") && det.includes("fn take(mut v") && !det.includes("按内存规则拒绝码") && !det.includes("差分：") && extractFuzzDefects("差分：接受 1（健全性缺陷 0（内存）/ 0（类型））") === "",
    det);
  // 2) regress 分项
  const regOut = [
    "| ID | 项 | 结果 | 耗时 | 摘要 |",
    "| :-- | :-- | :-: | --: | :-- |",
    "| E18 | 参考执行运行时 | ✅ | 2.4s | 91 passed |",
    "| E24 | 差分模糊 | ❌ | 5.6s | 差分：接受 132（健全性缺陷 1（内存）/ 0（类型）） |",
    "| E16x | 语料交叉校验（--full） | ✅ | 12.7s | cross-check：2085 条 × 5 遍差异 0 |",
    "",
    "39 / 40 项通过",
  ].join("\n");
  const rows = parseRegressSuites(regOut);
  expect("parseRegressSuites：逐项解析编号、名称、结果与摘要（跳过表头）",
    rows.length === 3 && rows[0]!.id === "E18" && rows[0]!.ok && rows[0]!.detail === "91 passed" && rows[1]!.id === "E24" && !rows[1]!.ok && rows[2]!.id === "E16x",
    JSON.stringify(rows));
  const facts = {
    tip: "abcdef1234", mergeBase: "1234567890", changedFiles: ["compiler/src/x.ts"], exportDir: "/tmp/x",
    regressFull: { code: 1, summary: "39 / 40 项通过", suites: rows }, catalog: { code: 0 }, census: { ran: false },
    impact: { ran: false, unexpected: [] }, fuzz: { ran: true, seed: 7, code: 1, memoryDefects: 1, typeDefects: 0, defects: det }, probes: { ran: false }, notes: [],
  };
  const txt = renderFacts(facts);
  expect("renderFacts：列出 regress 分项（含 E18 91 passed、E24 ❌）与 fuzz 缺陷最小化程序",
    txt.includes("E18 参考执行运行时 ✅ 91 passed") && txt.includes("E24 差分模糊 ❌") && txt.includes("--- 最小化后 ---") && txt.includes("fn take(mut v"),
    txt);
  // 3) 提示词
  const pCtx = {
    batchId: "B-20261125-fr", task: { id: "T-20261125-fr", title: "fr", handoff_path: "docs/handoff/T-20261125-fr.md", step0_required: true, depends_on: [] },
    handoffPath: "docs/handoff/T-20261125-fr.md", logPath: "docs/log/tasks/T-20261125-fr.md", branch: "orch/T-20261125-fr", baseRef: "origin/develop", agentId: "claude-acceptance",
  };
  const s0i = promptStep0Impl({ ...pCtx, agentId: "agy-code" });
  const s0r = promptStep0Review(pCtx, { exportDir: "/tmp/exp" });
  const acc = promptAccepting(pCtx, { workDir: "/tmp/acc", accBranch: "orch/T-20261125-fr-acc", accTip: "abc", baseDir: "/tmp/base", facts: "facts", rework: false, reportName: "r.md" });
  expect("第 0 步写卡：设计卡须有“## 待用户裁定项”（含交接单要求开跑前确认而未记录的口径），原型探针 / 改动摘要须提交供核对",
    s0i.includes("## 待用户裁定项") && s0i.includes("开跑前") && s0i.includes("原型") && s0i.includes("_step0/"), s0i);
  expect("第 0 步核对：允许在 /tmp 自建临时目录写探针抽样实测（导出副本仍只读），待用户裁定项非空一律 NEED_HUMAN 汇总",
    s0r.includes("/tmp") && s0r.includes("临时探针") && s0r.includes("待用户裁定项") && /待用户裁定项[^。]*NEED_HUMAN/.test(s0r) && s0r.includes("不要求复现实施方"), s0r);
  expect("验收撤回变异副本：在 /tmp 复制整个验收 worktree（含 library/ 与 docs/，仅排除 .git 与 node_modules），不在验收 worktree 里改 compiler/",
    acc.includes("复制整个验收 worktree") && acc.includes("library/"), acc.slice(0, 200));
  expect("第 0 步连带修复分流：实施与核对提示词同步 4 项门槛（同触点、规范明文、小改动、边界可控）",
    s0i.includes("implementation_sop.md §4.3") && s0i.includes("连带修复项") && s0r.includes("implementation_sop.md §4.3") && s0r.includes("连带修复项"),
    JSON.stringify({ s0i: s0i.includes("连带修复项"), s0r: s0r.includes("连带修复项") }));
  const imp = promptImplementing({ ...pCtx, agentId: "agy-code" }, { rework: false });
  expect("分布式发号提醒：实施线与验收线提示词都要求用 ledger_seq.ts alloc 领正式号；验收线领号失败才退回 D_NEW_1 占位号（主控收单兜底替换）",
    s0i.includes("tools/ledger_seq.ts alloc") && imp.includes("tools/ledger_seq.ts alloc") && acc.includes("tools/ledger_seq.ts alloc <D|T|G> <数量> --task T-20261125-fr") && acc.includes("领号失败时才退回填占位号 D_NEW_1"),
    JSON.stringify({ s0i: s0i.includes("ledger_seq.ts"), imp: imp.includes("ledger_seq.ts"), acc: acc.includes("D_NEW_1") }));
  expect("编排模式实施自选 fuzz 种子登记：第 0 步与编码提示词均明确登记到本批次 fuzz_seeds.json（phase=IMPLEMENTING），不改全局表",
    s0i.includes("docs/orchestrator/batches/B-20261125-fr/fuzz_seeds.json") && s0i.includes('phase: "IMPLEMENTING"') && s0i.includes("严禁修改全局 docs/tests/fuzz_seeds.json") &&
    imp.includes("docs/orchestrator/batches/B-20261125-fr/fuzz_seeds.json") && imp.includes('phase: "IMPLEMENTING"') && imp.includes("不得改写全局 docs/tests/fuzz_seeds.json"),
    JSON.stringify({ s0i: s0i.includes("fuzz_seeds.json"), imp: imp.includes("fuzz_seeds.json") }));
  expect("第 0 步核对 step0_notes 红线：仅限工程/验证/流程补充，严禁新增未裁定语义规则或扩大报错范围",
    s0r.includes("step0_notes 仅限工程/验证/流程类补充") && s0r.includes("严禁借 step0_notes 新增规范未明写的语言语义"),
    s0r);

  // 4) buildDeltaSummary 在两轮之间合并 develop 时过滤基准改动文件（不把 197 个他人文件混为本单改动）
  const dRepo = join(tmp, "delta_merge_filter");
  mkdirSync(dRepo, { recursive: true });
  G(dRepo, ["init", "-q", "-b", "develop"]);
  G(dRepo, ["config", "user.name", "t"]);
  G(dRepo, ["config", "user.email", "t@x.invalid"]);
  put(dRepo, "compiler/src/a.ts", "export const a = 1;\n");
  G(dRepo, ["add", "."]);
  G(dRepo, ["commit", "-q", "-m", "base"]);
  G(dRepo, ["checkout", "-q", "-b", "orch/T-delta"]);
  put(dRepo, "compiler/src/own.ts", "export const own = 1;\n");
  G(dRepo, ["add", "."]);
  G(dRepo, ["commit", "-q", "-m", "round1"]);
  const prevTip = G(dRepo, ["rev-parse", "HEAD"]).trim();
  // develop 上合入别人改的 3 个文件
  G(dRepo, ["checkout", "-q", "develop"]);
  put(dRepo, "compiler/src/other1.ts", "1\n");
  put(dRepo, "compiler/src/other2.ts", "2\n");
  put(dRepo, "docs/other3.md", "3\n");
  G(dRepo, ["add", "."]);
  G(dRepo, ["commit", "-q", "-m", "develop-advance"]);
  // 任务分支合入 develop 后自己只改了 1 个文件
  G(dRepo, ["checkout", "-q", "orch/T-delta"]);
  G(dRepo, ["merge", "-q", "--no-edit", "develop"]);
  put(dRepo, "docs/log/tasks/T-delta.md", "rework note\n");
  G(dRepo, ["add", "."]);
  G(dRepo, ["commit", "-q", "-m", "round2-own"]);
  const tip2 = G(dRepo, ["rev-parse", "HEAD"]).trim();
  const ds = buildDeltaSummary(dRepo, prevTip, tip2, "develop");
  expect("buildDeltaSummary：合并 develop 后仅把本单改动记入 files，单独提示基准改动数且因基准触及源码仍要求重跑门禁",
    ds.valid &&
    ds.files.length === 1 && ds.files[0] === "docs/log/tasks/T-delta.md" &&
    ds.touchesRetest === true &&
    ds.summaryLine.includes("期间合并基准") && ds.summaryLine.includes("3 个基准改动"),
    JSON.stringify(ds));
}

// ---------------------------------------------------------------------------
// case22：编排器提示词四处摩擦清障（T-20261127-orch-prompt-friction）
//   ① 撤回变异临时副本保留 docs/；② 实施提示词直接给出本批次 fuzz 号段与登记表格式；
//   ③ 合并解冲突提示词补 tools/ 类型检查命令、生成物先清冲突标记再 *-sync、plan.md 取并集；
//   ④ 实施提示词引用 SOP 控制流壳正交核查清单，返工轮写明铁律 5 刹车（非返工轮不含）
function case22(): void {
  console.log("\ncase22 提示词摩擦清障（A-fast）");
  const bid = "B-20261127-wave1-tail-mines";
  const pCtx = {
    batchId: bid, task: { id: "T-20261127-pf", title: "pf", handoff_path: "docs/handoff/T-20261127-pf.md", step0_required: true, depends_on: [] },
    handoffPath: "docs/handoff/T-20261127-pf.md", logPath: "docs/log/tasks/T-20261127-pf.md", branch: "orch/T-20261127-pf", baseRef: "origin/develop", agentId: "agy-code",
  };
  const [lo, hi] = batchSeedRange(bid);
  const acc = promptAccepting({ ...pCtx, agentId: "claude-acceptance" }, { workDir: "/tmp/acc", accBranch: "orch/T-20261127-pf-acc", accTip: "abc", baseDir: "/tmp/base", facts: "facts", rework: false, reportName: "r.md" });
  expect("① 撤回变异临时副本：不再“排除 docs/”，明确“保留 docs/”并点名 spec_corpus 与 E28/E32/E33/E36",
    !acc.includes("排除 docs/") && acc.includes("保留 docs/") && acc.includes("spec_corpus") && ["E28", "E32", "E33", "E36"].every((e) => acc.includes(e)) && acc.includes("只排除 .git 与 node_modules"),
    acc.slice(acc.indexOf("撤回变异"), acc.indexOf("撤回变异") + 400));
  const s0i = promptStep0Impl(pCtx);
  const imp = promptImplementing(pCtx, { rework: false });
  const rew = promptImplementing(pCtx, { rework: true });
  const seedOk = (p: string): boolean =>
    p.includes("[" + lo + ", " + hi + ")") && p.includes("schema_version") && p.includes("seed_range") && p.includes("allocated_at") &&
    p.includes("historical_used_seeds") && p.includes("docs/tests/fuzz_seeds.json") && p.includes('"batch_id": "' + bid + '"');
  expect("② 第 0 步与编码 / 返工提示词直接给出本批次 batchSeedRange 号段两端数字、登记表格式与去重口径",
    seedOk(s0i) && seedOk(imp) && seedOk(rew) && String(lo).length === 9,
    JSON.stringify({ lo, hi, s0i: seedOk(s0i), imp: seedOk(imp), rew: seedOk(rew) }));
  const other = promptStep0Impl({ ...pCtx, batchId: "B-20261121-other" });
  const [lo2, hi2] = batchSeedRange("B-20261121-other");
  expect("② 号段随批次变化（不是写死的数字）", other.includes("[" + lo2 + ", " + hi2 + ")") && !other.includes("[" + lo + ", " + hi + ")"), String(lo2));
  const mc = promptAcceptMergeConflict({ ...pCtx, agentId: "claude-acceptance" }, {
    workDir: "/tmp/acc", accBranch: "orch/T-20261127-pf-acc", accTip: "abc", baseRef: "origin/develop", mergeTarget: "0123456789", conflictFiles: ["tools/orchestrator/prompts.ts", "docs/orchestrator/batches/" + bid + "/plan.md"],
  });
  expect("③ 合并解冲突：给出 tools/ 类型检查命令、生成物先清冲突标记再重跑 *-sync、plan.md 冲突取任务行并集由 plan_sync 重写",
    mc.includes("node compiler/node_modules/typescript/bin/tsc -p tools/tsconfig.json --noEmit") &&
    mc.includes("先清冲突标记") && mc.includes("再重跑") && mc.includes("git checkout --theirs") &&
    mc.includes("plan.md") && mc.includes("并集") && mc.includes("plan_sync"),
    mc.slice(mc.indexOf("逐个解决"), mc.indexOf("逐个解决") + 900));
  expect("④ 编码与返工提示词都只引用实施 SOP 的控制流壳正交核查清单（不在提示词里展开四壳四位置）",
    imp.includes("控制流壳正交核查清单") && rew.includes("控制流壳正交核查清单") && imp.includes("implementation_sop.md") && !imp.includes("嵌套丢弃位"),
    JSON.stringify({ imp: imp.includes("控制流壳正交核查清单"), rew: rew.includes("控制流壳正交核查清单") }));
  expect("④ 返工轮写明铁律 5 刹车：同类连续两轮复发或修一破一 → 停止改代码、任务日志写真值表 / 结构方案、返回 NEED_HUMAN",
    rew.includes("铁律 5 刹车") && rew.includes("连续两轮复发") && rew.includes("修一破一") && rew.includes("停止改代码") && rew.includes("真值表") && rew.includes("结构方案") &&
    /铁律 5 刹车[^\n]*NEED_HUMAN/.test(rew),
    rew.slice(0, 1500));
  expect("④ 非返工轮不含铁律 5 刹车段", !imp.includes("铁律 5 刹车") && !s0i.includes("铁律 5 刹车"), "");
}


// ---------------------------------------------------------------------------
// case23～case26：Wave 1 出口流程摩擦收口（T-20261128-orch-wave1-friction）
// ---------------------------------------------------------------------------

type FindMarkers = (text: string) => string[];
/** 实现前该导出不存在：按“什么都查不到”处理，让相关断言逐条变红，而不是整份测试在 import 处崩掉 */
const findMarkers: FindMarkers = (storeNs as unknown as { findUnconfirmedPreRunMarkers?: FindMarkers }).findUnconfirmedPreRunMarkers ?? ((): string[] => []);

const F3 = "\x60\x60\x60";

function case23(): void {
  console.log("\n[23] 开跑前待用户确认标记：findUnconfirmedPreRunMarkers 与 validate");
  const hit = (name: string, lines: string[], n: number, has: string[] = []): void => {
    const r = findMarkers(lines.join("\n"));
    expect(name, r.length === n && has.every((h) => r.some((x) => x.includes(h))), JSON.stringify(r));
  };
  hit("独立注释标记命中（含行号）", ["# T", "", "<!-- NEED_USER_CONFIRM -->", "", "正文"], 1, ["NEED_USER_CONFIRM", "3"]);
  hit("注释标记跟在正文行尾、无内部空格也命中", ["- 口径甲 <!--NEED_USER_CONFIRM-->"], 1);
  hit("## 开跑前待用户确认 下未勾选项逐条命中", ["## 开跑前待用户确认", "", "- [ ] 口径一", "- [ ] 口径二"], 2, ["口径一", "口径二"]);
  hit("### 待用户确认（带括注）下的 * 与数字列表也命中", ["### 待用户确认（两项）", "* [ ] 星号项", "1. [ ] 数字项"], 2, ["星号项", "数字项"]);
  hit("## 节内的 ### 子节仍属本节；到下一个同级标题为止", ["## 待用户确认", "### 子节", "- [ ] 子节项", "## 要做什么", "- [ ] 节外项"], 1, ["子节项"]);
  hit("### 节到同级或更高级标题为止", ["### 开跑前待用户确认：口径", "- [ ] 内", "### 另一节", "- [ ] 外一", "## 高级节", "- [ ] 外二"], 1, ["内"]);
  hit("已勾选 [x] / [X] 不报", ["## 开跑前待用户确认", "- [x] 已定一", "- [X] 已定二"], 0);
  hit("普通节与 ## 用户已定 里的未勾选项不报", ["## 用户已定", "- [ ] 与确认无关", "## 完成标准", "- [ ] 待办"], 0);
  hit("标题只是提到“待用户确认”的其他节不算（如“## 配对现状（实测，待用户确认口径）”）", ["## 配对现状（实测，待用户确认口径）", "- [ ] 现状项", "## 待用户确认事项的历史", "- [ ] 历史项"], 0);
  hit("围栏代码块里的示例不报（\x60\x60\x60 与 ~~~）", [F3 + "markdown", "<!-- NEED_USER_CONFIRM -->", "## 开跑前待用户确认", "- [ ] 示例", F3, "~~~", "<!-- NEED_USER_CONFIRM -->", "~~~"], 0);
  hit("节内围栏代码块里的 - [ ] 与“## ”行不影响节边界与结果", ["## 开跑前待用户确认", F3, "## 假标题", "- [ ] 示例", F3, "- [ ] 真项"], 1, ["真项"]);
  hit("更长围栏嵌套短围栏时整体仍是代码", ["\x60" + F3, F3, "<!-- NEED_USER_CONFIRM -->", F3, "\x60" + F3], 0);
  hit("行内代码里引用标记不报", ["写入标记（\x60<!-- NEED_USER_CONFIRM -->\x60 或 \x60## 待用户确认\x60 节）"], 0);
  hit("未闭合的围栏按普通文本处理（失败关闭）", [F3, "<!-- NEED_USER_CONFIRM -->"], 1);
  hit("CRLF 换行同样命中", ["## 开跑前待用户确认\r", "- [ ] 项\r"], 1);

  const real = readFileSync(join(srcRoot!, "docs/handoff/T-20261128-orch-wave1-friction.md"), "utf8");
  expect("本单交接单（行内引用了两种标记）0 误报", findMarkers(real).length === 0, JSON.stringify(findMarkers(real)));
  // 历史兼容：仓内全部批次现存交接单 0 误报
  const batchesDir = join(srcRoot!, "docs/orchestrator/batches");
  let checked = 0;
  const falseHits: string[] = [];
  for (const b of readdirSync(batchesDir)) {
    const bj = join(batchesDir, b, "batch.json");
    if (!existsSync(bj)) continue;
    const j = JSON.parse(readFileSync(bj, "utf8")) as { tasks?: { handoff_path?: string }[] };
    for (const t of j.tasks ?? []) {
      const p = join(srcRoot!, t.handoff_path ?? "");
      if ((t.handoff_path ?? "") === "" || !existsSync(p)) continue;
      checked++;
      const r = findMarkers(readFileSync(p, "utf8"));
      if (r.length > 0) falseHits.push(t.handoff_path + "：" + r.join("；"));
    }
  }
  expect("历史兼容：仓内既有批次的现存交接单（" + checked + " 份）0 误报", checked > 20 && falseHits.length === 0, falseHits.join("\n"));

  const root = join(tmp, "c23_validate");
  const BID = "B-20261128-c23", ID1 = "T-20261128-c23";
  put(root, "docs/orchestrator/batches/" + BID + "/batch.json", JSON.stringify({
    batch_id: BID, base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: ID1, title: "c23", handoff_path: "docs/handoff/" + ID1 + ".md", step0_required: false, depends_on: [] }],
  }));
  put(root, "docs/orchestrator/batches/" + BID + "/plan.md", "# 批次\n\n## 2. 任务总表\n\n| " + ID1 + " | c23 | 待指派 |\n");
  put(root, "docs/handoff/" + ID1 + ".md", "# " + ID1 + "\n\n## 开跑前待用户确认\n\n- [ ] 是否扩范围\n");
  const errs = validateBatchDir(root, BID);
  expect("validateBatchDir：未确认标记进错误列表，写明交接单路径与命中项", errs.length === 1 && errs[0]!.includes("docs/handoff/" + ID1 + ".md") && errs[0]!.includes("是否扩范围"), JSON.stringify(errs));
  const cliRun = spawnSync("git", ["init", "-q", "-b", "develop", root], { encoding: "utf8" });
  const v = spawnSync(process.execPath, [join(srcRoot!, "tools/orchestrator.ts"), "validate", BID], { cwd: root, encoding: "utf8" });
  expect("真实 CLI validate：未确认时退出码 1 并点名", cliRun.status === 0 && v.status === 1 && (v.stdout ?? "").includes("是否扩范围"), (v.stdout ?? "") + (v.stderr ?? ""));
  put(root, "docs/handoff/" + ID1 + ".md", "# " + ID1 + "\n\n## 开跑前待用户确认\n\n- [x] 是否扩范围\n");
  expect("勾选后 validateBatchDir 零错误", validateBatchDir(root, BID).length === 0, JSON.stringify(validateBatchDir(root, BID)));
}

/** case24 用的最小环境：单任务批次 + bare origin + 脚本化 runner（门禁全绿） */
function frictionEnv(name: string, handoffBody: string): { repo: string; tid: string; hp: string; ctx: () => ReturnType<typeof createContext>; prompts: { stage: string; prompt: string }[]; notifier: MemoryNotifier; commitHandoff: (body: string) => void } {
  const base = join(tmp, name);
  const repo = join(base, "repo");
  const bare = join(base, "bare.git");
  const wtsRoot = join(base, "wts");
  mkdirSync(repo, { recursive: true });
  G(repo, ["init", "-q", "-b", "develop"]);
  G(repo, ["config", "user.name", "t"]);
  G(repo, ["config", "user.email", "t@x.invalid"]);
  const BID = "B-20261128-" + name.replace(/_/g, "-"), tid = "T-20261128-" + name.replace(/_/g, "-");
  const hp = "docs/handoff/" + tid + ".md";
  put(repo, ".gitignore", ".orchestrator/\n");
  put(repo, "compiler/src/f.ts", "export const x = 1;\n");
  put(repo, "docs/tests/fuzz_seeds.json", JSON.stringify({ next_seed: 20290001, historical_used_seeds: [], allocations: [] }, null, 2));
  put(repo, hp, "# " + tid + "：任务\n\n" + handoffBody);
  put(repo, "docs/orchestrator/batches/" + BID + "/batch.json", JSON.stringify({
    batch_id: BID, base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
    defaults: { impl_cli: "agy", impl_agent_id: "agy-code", accept_cli: "claude", accept_agent_id: "claude-acceptance", max_preflight_retries: 1, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
    tasks: [{ id: tid, title: name, handoff_path: hp, step0_required: false, depends_on: [] }],
  }, null, 2));
  put(repo, "docs/orchestrator/batches/" + BID + "/plan.md", ["# 批次 " + BID, "", "<!-- ORCH:BEGIN:tasks -->", "| 任务 ID | 目标 | 执行状态 | 当前状态 |", "| :-- | :-- | :-- | :-- |", "| " + tid + " | " + name + " | 待开工 | 待指派 |", "<!-- ORCH:END:tasks -->"].join("\n"));
  G(repo, ["add", "-A"]);
  G(repo, ["commit", "-q", "-m", "[human] init"]);
  G(tmp, ["init", "-q", "--bare", bare]);
  G(repo, ["remote", "add", "origin", bare]);
  G(repo, ["push", "-q", "-u", "origin", "develop"]);
  const local = new LocalRunner({ repoRoot: repo, worktreesRoot: wtsRoot });
  let wtPath = "";
  const prompts: { stage: string; prompt: string }[] = [];
  const runner = {
    name: "mock-" + name,
    async prepareWorkspace(taskId: string, baseRef: string, opts?: { resume?: boolean; batchId?: string }) {
      const r = await local.prepareWorkspace(taskId, baseRef, opts);
      wtPath = r.worktreePath;
      return r;
    },
    async pushWorkBranch(): Promise<void> { /* 本用例不关心推送 */ },
    async exportArchive(wt: string, ref: string) { return local.exportArchive(wt, ref); },
    async cleanupWorkspace(): Promise<void> { /* 保留现场 */ },
    async runCommand(_cwd: string, cmd: string) {
      if (cmd.includes("regress.ts")) return { code: 0, stdout: "40 / 40 项通过\n", stderr: "" };
      if (cmd.includes("patch_census.py")) return { code: 0, stdout: "| **合计** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |\n", stderr: "" };
      if (cmd.includes("impact_scan.ts")) {
        const m = /--json\s+'([^']+)'/.exec(cmd);
        if (m !== null) writeFileSync(m[1]!, JSON.stringify({ results: [] }));
        return { code: 0, stdout: "ok\n", stderr: "" };
      }
      if (cmd.includes("fuzz.ts")) return { code: 0, stdout: "健全性缺陷 0（内存）/ 0（类型）\n变异后不可达语句变多的变异体 0\n", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
      const stage = opts.tag?.stage ?? "UNKNOWN";
      prompts.push({ stage, prompt: opts.prompt });
      if (stage === "IMPLEMENTING") {
        put(wtPath, "compiler/src/f.ts", "export const x = 2;\n");
        const sha = commitIn(wtPath, "agy-code", tid, "feat: fix");
        return { code: 0, sessionId: "s-i", rawLogPath: "i.log", receipt: { verdict: "PASS", commit: sha, summary: "impl ok", human_note: "编码完成。", unexpected_notes: [] } };
      }
      if (stage === "ACCEPTING") {
        put(opts.cwd, "docs/tests/2026-11-28_" + name + "_acceptance.md", "# 报告\n");
        put(opts.cwd, hp, get(opts.cwd, hp) + "\n## 验收结论\n\n- **结论：** 已验收\n");
        commitAcc(opts.cwd, tid);
        return { code: 0, sessionId: "s-a", rawLogPath: "a.log", receipt: { verdict: "PASS", commit: null, summary: "ok", human_note: "通过。", unexpected_notes: [] } };
      }
      return { code: 0, sessionId: "s", rawLogPath: "x.log", receipt: { verdict: "PASS", commit: null, summary: "ok", unexpected_notes: [] } };
    },
  };
  const notifier = new MemoryNotifier();
  return {
    repo, tid, hp, prompts, notifier,
    ctx: () => createContext({ root: repo, batchId: BID, runner, notifier, worktreesRoot: wtsRoot }),
    commitHandoff: (body: string): void => {
      put(repo, hp, "# " + tid + "：任务\n\n" + body);
      G(repo, ["add", "-A"]);
      G(repo, ["commit", "-q", "-m", "[human] 交接单确认"]);
      G(repo, ["push", "-q", "origin", "develop"]);
    },
  };
}

async function case24(): Promise<void> {
  console.log("\n[24] doPending 拦截未确认标记；PENDING 阶段决策单同步进任务 worktree；验收提示带 choiceLabel");
  const unconfirmed = "## 开跑前待用户确认\n\n- [ ] 是否扩范围\n";
  const e = frictionEnv("c24_sync", unconfirmed);
  let ctx = e.ctx();
  await runBatch(ctx);
  let t = ctx.state.tasks[e.tid]!;
  expect("doPending：未确认标记 → SPEC_RULING 拦截（resume PENDING），不建分支与 worktree、不调任何 Agent",
    t.state === "BLOCKED_HUMAN" && t.block?.gate_type === "SPEC_RULING" && t.block.resume === "PENDING" && t.worktreePath === null && t.branch === null && e.prompts.length === 0 &&
    (t.block.background + t.block.evidence).includes("是否扩范围") && (t.block.background + t.block.evidence).includes(e.hp),
    t.state + " " + JSON.stringify(t.block));
  const q1 = t.decisionLog[0]?.file ?? "";
  expect("拦截的决策单写在 .orchestrator/pending/ 下", q1 !== "" && existsSync(join(e.repo, ".orchestrator/pending", q1)), q1);

  // 拍板续跑但标记还在 → 重新检查，再次拦截（不因拍板放行）
  const d1 = await decideTask(ctx, e.tid, { choice: "A", actor: "human" }, { run: true });
  t = ctx.state.tasks[e.tid]!;
  expect("选 A 续跑但标记仍在：再次拦截为 Q2，仍不调 Agent", d1.ok && t.state === "BLOCKED_HUMAN" && t.block?.question === 2 && e.prompts.length === 0, t.state + " " + d1.message + " Q" + t.block?.question);
  expect("确认标记的拍板不顺带跳过分支预检（prestartApproved 未置位）", t.prestartApproved !== true, String(t.prestartApproved));
  const label1 = t.decisionLog[0]?.choiceLabel ?? "";
  expect("applyDecision 把所选选项标签写进 DecisionLogEntry.choiceLabel", label1.startsWith("A（推荐）"), JSON.stringify(t.decisionLog[0]));

  e.commitHandoff("## 开跑前待用户确认\n\n- [x] 是否扩范围\n\n## 用户已定\n\n- 不扩范围。\n");
  ctx = e.ctx();
  const d2 = await decideTask(ctx, e.tid, { choice: "A", note: "已勾选", actor: "human" }, { run: true });
  t = ctx.state.tasks[e.tid]!;
  const wt = t.worktreePath ?? "";
  const files = t.decisionLog.map((x) => x.file);
  expect("确认落盘后续跑：通过 PENDING / PREPARE 进入实施并走完验收", d2.ok && e.prompts.some((p) => p.stage === "IMPLEMENTING") && e.prompts.some((p) => p.stage === "ACCEPTING"), t.state + " " + d2.message + " " + t.history.map((h) => h.to).join(">"));
  const f0 = files[0] ?? "（无决策单）";
  const tracked = wt === "" || files.length === 0 ? "" : G(wt, ["ls-files", "--", ...files]);
  expect("doPrepare：两张决策单复制进任务 worktree 并提交（git 跟踪）", files.length === 2 && wt !== "" && files.every((f) => existsSync(join(wt, f)) && tracked.includes(f)), JSON.stringify({ files, tracked }));
  const prepCommit = wt === "" ? "" : G(wt, ["log", "--format=%H", "--diff-filter=A", "--", f0]).trim().split("\n").pop() ?? "";
  const prepMsg = prepCommit === "" ? "" : G(wt, ["log", "-1", "--format=%s", prepCommit]);
  expect("决策单随 PREPARE 迁出那次状态提交入库", prepMsg.includes("PREPARE → IMPLEMENTING"), prepMsg);
  expect("同步进来的决策单带拍板结果（取 pending 里回写后的版本）", wt !== "" && existsSync(join(wt, f0)) && get(wt, f0).includes("已拍板"), wt !== "" && existsSync(join(wt, f0)) ? get(wt, f0).slice(0, 600) : "文件不存在：" + f0);
  const accP = e.prompts.find((p) => p.stage === "ACCEPTING")?.prompt ?? "";
  expect("验收提示带选项标签与存在的决策单路径",
    label1 !== "" && files.length === 2 && accP.includes("选 A——" + label1) && accP.includes("详见 " + files[0]) && accP.includes("详见 " + files[1]) && !accP.includes("决策单未在工作树内"),
    accP.slice(accP.indexOf("用户已拍板"), accP.indexOf("用户已拍板") + 900));

  // 决策单原文丢失（pending 目录被清）：不得给出指向不存在路径的“详见”
  const m = frictionEnv("c24_missing", unconfirmed);
  ctx = m.ctx();
  await runBatch(ctx);
  m.commitHandoff("## 开跑前待用户确认\n\n- [x] 是否扩范围\n");
  ctx = m.ctx();
  const mf = ctx.state.tasks[m.tid]!.decisionLog[0]?.file ?? "";
  await decideTask(ctx, m.tid, { choice: "A", actor: "human" }, { run: false });
  rmSync(join(m.repo, ".orchestrator/pending"), { recursive: true, force: true });
  await runBatch(ctx);
  const accM = m.prompts.find((p) => p.stage === "ACCEPTING")?.prompt ?? "";
  expect("决策单不在工作树内：内联结论并注明，不输出“详见 <路径>”",
    mf !== "" && accM.includes("决策单未在工作树内，以上已内联选项结论") && accM.includes("选 A——A（推荐）") && !accM.includes("详见 " + mf),
    accM.slice(accM.indexOf("用户已拍板"), accM.indexOf("用户已拍板") + 600));

  // retry 不沿用 hold 时记下的标签
  const r = frictionEnv("c24_retry", unconfirmed);
  ctx = r.ctx();
  await runBatch(ctx);
  await decideTask(ctx, r.tid, { choice: "C", actor: "human" }, { run: false });
  const held = ctx.state.tasks[r.tid]!.decisionLog[0]?.choiceLabel ?? "";
  await retryTask(ctx, r.tid, { run: false });
  const after = ctx.state.tasks[r.tid]!.decisionLog[0]!;
  expect("hold 记下标签，随后 retry 清掉（choice = retry，无残留 choiceLabel）", held.startsWith("C") && after.choice === "retry" && after.choiceLabel === undefined, JSON.stringify({ held, after }));
  await runBatch(ctx);
  expect("retry 后标记仍在：照样拦截", ctx.state.tasks[r.tid]!.state === "BLOCKED_HUMAN" && r.prompts.length === 0, ctx.state.tasks[r.tid]!.state);
}

function case25(): void {
  console.log("\n[25] 提示词：设计卡两节分法、交接单错漏裁断、铁律 5 刹车收紧");
  const pCtx = {
    batchId: "B-20261128-p", task: { id: "T-20261128-p", title: "p", handoff_path: "docs/handoff/T-20261128-p.md", step0_required: true, depends_on: [] },
    handoffPath: "docs/handoff/T-20261128-p.md", logPath: "docs/log/tasks/T-20261128-p.md", branch: "orch/T-20261128-p", baseRef: "origin/develop", agentId: "agy-code",
  };
  const s0i = promptStep0Impl(pCtx);
  const s0r = promptStep0Review({ ...pCtx, agentId: "claude-acceptance" }, { exportDir: "/tmp/exp" });
  const rew = promptImplementing(pCtx, { rework: true });
  expect("第 0 步写卡：两节分写——“## 待用户裁定项”（无则写“无”）与“## 请验收线确认项”",
    s0i.includes("## 待用户裁定项") && s0i.includes("## 请验收线确认项") && /待用户裁定项[^\n]*写“无”/.test(s0i) && !s0i.includes("## 待裁定项"), s0i);
  expect("第 0 步核对：仅“待用户裁定项”非空或开跑前未确认才一律 NEED_HUMAN；“请验收线确认项”在 step0_notes 直接答复放行",
    /仅[^\n]*## 待用户裁定项[^\n]*NEED_HUMAN/.test(s0r) && /## 请验收线确认项[^\n]*step0_notes[^\n]*放行/.test(s0r) && s0r.includes("缺“## 待用户裁定项”") && !s0r.includes("## 待裁定项"), s0r);
  expect("第 0 步核对：交接单错漏按“铁律 1（现行规范） > 更具体条文 > 泛泛概括”裁断，保留 step0_notes 红线",
    s0r.includes("铁律 1（现行规范） > 更具体条文 > 泛泛概括") && s0r.includes("严禁借 step0_notes 新增规范未明写的语言语义"), s0r);
  expect("铁律 5 刹车收紧为“同一根因类连续两轮复发，或上一轮修复引入了新缺陷（修一破一）”",
    rew.includes("同一根因类连续两轮复发，或上一轮修复引入了新缺陷（修一破一）") && !rew.includes("与此前任一轮属同一根因类") && !rew.includes("同类问题连续两轮复发"), rew.slice(0, 1500));
}

function case26(): void {
  console.log("\n[26] patch_census R 列：设计卡条款号列表不计，轮次标记照计");
  const countR = (name: string, line: string): number => {
    const root = join(tmp, "c26_" + name);
    put(root, "src/verify/decl_check.ts", line + "\n");
    const r = spawnSync("python3", ["-I", join(srcRoot!, "docs/tests/patch_census.py"), root], { encoding: "utf8" });
    const row = (r.stdout ?? "").split("\n").find((l) => l.startsWith("| **合计**")) ?? "";
    const cells = row.split("|").map((c) => c.trim());
    return r.status === 0 && cells.length > 5 ? Number(cells[5]) : -1;
  };
  const excluded = [
    "// 设计卡 R3 一致性守卫", "// 设计卡R3", "// 见设计卡 §5.1、R3", "// 设计卡 R1～R5", "// 设计卡 R1~R5", "// 设计卡（R1、R2）", "// 设计卡(R1, R2)",
    "// 设计卡 §4.1 R1/R2", "// 设计卡 §5.1（R3）", "// 设计卡 R1，R2、R3", "// 设计卡（§4.1 R1/R2）、R4", "/* 设计卡 §5.1、R3 */", "// 设计卡 FC-5、R6", "// 设计卡 R1–R3",
  ];
  const counted = [
    "// R3: 补丁", "// R15-B4 返工", "// 复验", "// 验收 B2", "// 验收修复", "/* R7 */",
    "// 设计卡 R3：R7 返工补丁", "// 设计卡 §2.7.2；R4 动态检查", "// （设计卡 R1）R7 返工", "// R4 遇到的情形，见设计卡", "// 设计卡 R3 之后的 R7 返工", "// 设计卡 R3 R7 返工", "// 设计卡 R3，复验",
  ];
  const bad = excluded.map((l, i) => [l, countR("ex" + i, l)] as const).filter(([, n]) => n !== 0);
  expect("设计卡条款号（顿号 / 逗号 / 括号 / 波浪号 / 节号列表）" + excluded.length + " 例均不计", bad.length === 0, JSON.stringify(bad));
  const miss = counted.map((l, i) => [l, countR("in" + i, l)] as const).filter(([, n]) => n !== 1);
  expect("真正的轮次标记与列表之外的编号 " + counted.length + " 例均计 1", miss.length === 0, JSON.stringify(miss));
}

function case27(): void {
  console.log("\n[27] Wave 2 出口摩擦：长命令显式超时、合并步 *-check 命令、impact_scan 基准新带入文件、报告名、验收工作树外的决策单");
  const pCtx = {
    batchId: "B-20261202-p", task: { id: "T-20261202-p", title: "p", handoff_path: "docs/handoff/T-20261202-p.md", step0_required: true, depends_on: [] },
    handoffPath: "docs/handoff/T-20261202-p.md", logPath: "docs/log/tasks/T-20261202-p.md", branch: "orch/T-20261202-p", baseRef: "origin/develop", agentId: "claude-acceptance",
  };
  const impl = promptImplementing({ ...pCtx, agentId: "agy-code" }, { rework: false });
  const merge = promptAcceptMergeConflict(pCtx, { workDir: "/tmp/acc", accBranch: "orch/T-20261202-p-acc", accTip: "abc", baseRef: "origin/develop", mergeTarget: "def", conflictFiles: ["a.ts"] });
  const acc = promptAccepting(pCtx, { workDir: "/tmp/acc", accBranch: "orch/T-20261202-p-acc", accTip: "abc", baseDir: "/tmp/base", facts: "facts", rework: false, reportName: "2026-12-02_p_acceptance.md" });
  expect("通用规则：长命令显式传超时参数，被转后台时等它结束、不重跑同一条命令",
    impl.includes("显式传超时参数") && impl.includes("不要重跑同一条命令") && acc.includes("显式传超时参数") && !impl.includes("单条命令超时上限不够就拆小）"), impl.slice(0, 2500));
  expect("合并解冲突第 3 步写出四大一致性检查完整命令",
    merge.includes("cd compiler && node src/jenny.ts grammar-check && node src/jenny.ts diag-check && node src/jenny.ts attr-check && node src/jenny.ts builtin-check") && !merge.includes("运行相关 `*-check`"), merge);
  expect("验收提示：impact_scan 只有预测外变化才算异常；基准新带入文件补记预测、PASS_WITH_NOTES 放行",
    acc.includes("只有预测外变化才算异常") && acc.includes("由基准新带入的文件") && /补记预测[^。]*PASS_WITH_NOTES/.test(acc), acc.slice(0, 200));
  expect("验收提示：报告文件名以提示词为准", acc.includes("docs/tests/2026-12-02_p_acceptance.md（文件名以本提示词为准"), acc.slice(0, 200));

  // 决策单不在验收 worktree、但在任务 worktree：给绝对路径并内联原文；三处都没有时内联结论；在验收 worktree 时写相对路径
  const root = mkdtempSync(join(tmp, "c27_"));
  const accDir = join(root, "acc"), taskWt = join(root, "task"), pend = join(root, "pending");
  const f1 = "docs/orchestrator/batches/B/decisions/T_Q1.md", f2 = "docs/orchestrator/batches/B/decisions/T_Q2.md", f3 = "docs/orchestrator/batches/B/decisions/T_Q3.md", f4 = "docs/orchestrator/batches/B/decisions/T_Q4.md";
  put(accDir, f1, "# Q1 原文\n");
  put(taskWt, f2, "# Q2 原文\n背景：验收会话无回执\n");
  put(pend, f3, "# Q3 原文\n");
  const entry = (q: number, file: string) => ({ question: q, gate_type: "RUNTIME_ERROR" as const, title: "t" + q, file, status: "已拍板" as const, choice: "A", choiceLabel: "A：续跑" });
  const t = { decisionLog: [entry(1, f1), entry(2, f2), entry(3, f3), entry(4, f4), { ...entry(5, f1), status: "待拍板" as const }] } as unknown as Parameters<typeof decidedNotesForAccept>[0];
  const notes = decidedNotesForAccept(t, { accDir, taskWt, pendingDir: pend });
  expect("decidedNotesForAccept：验收 worktree 里有 → 相对路径；只在任务 worktree / pending → 绝对路径 + 原文；都没有 → 内联结论；待拍板不列",
    notes.length === 4 && notes[0]!.endsWith("；详见 " + f1) && notes[1]!.includes(join(taskWt, f2)) && notes[1]!.includes("背景：验收会话无回执") && notes[1]!.includes("只读参考") &&
    notes[2]!.includes(join(pend, f3)) && notes[2]!.includes("# Q3 原文") && notes[3]!.includes("决策单未在工作树内，以上已内联选项结论") && notes.every((n) => n.includes("选 A——A：续跑")),
    JSON.stringify(notes));
  put(taskWt, f4, "x".repeat(5000));
  const big = decidedNotesForAccept(t, { accDir, taskWt, pendingDir: pend })[3] ?? "";
  expect("决策单原文过长时截断并注明", big.includes("已截断") && big.length < 4600, String(big.length));
  rmSync(root, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// 28 额度上限识别：恢复时刻解析、CLI 信封识别、会话记录兜底只认本次调用（T-20261202-orch-rate-limit-wait）
// ---------------------------------------------------------------------------

async function case28(): Promise<void> {
  console.log("\n[28] 额度上限识别：恢复时刻解析、CLI 信封识别、会话记录兜底只认本次调用");
  const now = new Date("2026-12-02T12:00:00Z"); // 东京 21:00
  expect("parseResetAt：只给钟点（10:20pm 东京）→ 当天 13:20Z", parseResetAt("You've hit your 5-hour limit · resets 10:20pm (Asia/Tokyo)", now) === "2026-12-02T13:20:00.000Z", String(parseResetAt("resets 10:20pm (Asia/Tokyo)", now)));
  expect("parseResetAt：钟点已过（8pm 东京，现在 21:00）→ 次日 11:00Z", parseResetAt("resets 8pm (Asia/Tokyo)", now) === "2026-12-03T11:00:00.000Z", String(parseResetAt("resets 8pm (Asia/Tokyo)", now)));
  expect("parseResetAt：带月日（Dec 5, 3pm 东京）→ 2026-12-05T06:00Z", parseResetAt("You've hit your weekly limit · resets Dec 5, 3pm (Asia/Tokyo)", now) === "2026-12-05T06:00:00.000Z", String(parseResetAt("resets Dec 5, 3pm (Asia/Tokyo)", now)));
  expect("parseResetAt：月日已过去一天以上（Jan 2, 9am 纽约）→ 次年 2027-01-02T14:00Z", parseResetAt("resets Jan 2, 9am (America/New_York)", now) === "2027-01-02T14:00:00.000Z", String(parseResetAt("resets Jan 2, 9am (America/New_York)", now)));
  expect("parseResetAt：夏令时时区按当日偏移换算（7 月 1 日 3pm 洛杉矶 = 22:00Z）", parseResetAt("resets Jul 1, 3pm (America/Los_Angeles)", new Date("2026-06-30T00:00:00Z")) === "2026-07-01T22:00:00.000Z", String(parseResetAt("resets Jul 1, 3pm (America/Los_Angeles)", new Date("2026-06-30T00:00:00Z"))));
  expect("parseResetAt：时区名无效或没有 resets 片段 → undefined", parseResetAt("resets 10pm (Mars/Base)", now) === undefined && parseResetAt("rate limited, try later", now) === undefined);

  const envRl = JSON.stringify({ type: "result", subtype: "success", is_error: true, api_error_status: 429, api_error_type: "rate_limit_error", api_error: "usage_limit_reached", session_id: "s-rl", result: "You've hit your 5-hour limit · resets 10:20pm (Asia/Tokyo)" });
  const d1 = detectRateLimit(envRl, "", "claude", now);
  expect("detectRateLimit（claude）：is_error + 429 / rate_limit_error / usage_limit_reached → 识别，带原文与恢复时刻", d1?.message.includes("5-hour limit") === true && d1.resetAt === "2026-12-02T13:20:00.000Z", JSON.stringify(d1));
  const onlyType = JSON.stringify({ is_error: true, api_error_type: "rate_limit_error", result: "" });
  expect("detectRateLimit（claude）：只有 api_error_type 也识别；result 为空时用错误类型当提示", detectRateLimit(onlyType, "", "claude", now)?.message === "rate_limit_error", JSON.stringify(detectRateLimit(onlyType, "", "claude", now)));
  const okEnv = JSON.stringify({ type: "result", is_error: false, session_id: "s", result: JSON.stringify({ verdict: "PASS", commit: null, summary: "提到 429 与 rate limit", unexpected_notes: [] }) });
  const err500 = JSON.stringify({ type: "result", is_error: true, api_error_status: 500, result: "Internal error" });
  expect("detectRateLimit（claude）：正常信封（正文提到 429）、其他 API 错误（500）、非 JSON 输出都不算额度上限",
    detectRateLimit(okEnv, "", "claude", now) === undefined && detectRateLimit(err500, "", "claude", now) === undefined && detectRateLimit("Error: 429 rate limit", "", "claude", now) === undefined);
  const notErr429 = JSON.stringify({ type: "result", is_error: false, api_error_status: 429, session_id: "s", result: "{}" });
  const notErrType = JSON.stringify({ type: "result", is_error: false, api_error_type: "rate_limit_error", session_id: "s", result: "{}" });
  expect("detectRateLimit（claude）：is_error 不为 true 时，带 api_error_status 429 或 api_error_type rate_limit_error 残留字段也不算额度上限",
    detectRateLimit(notErr429, "", "claude", now) === undefined && detectRateLimit(notErrType, "", "claude", now) === undefined,
    JSON.stringify([detectRateLimit(notErr429, "", "claude", now), detectRateLimit(notErrType, "", "claude", now)]));
  const d2 = detectRateLimit("", "some log\nError: 429 RESOURCE_EXHAUSTED: Quota exceeded for model\nmore", "agy", now);
  expect("detectRateLimit（agy 初版正则）：stderr 里的 429 / RESOURCE_EXHAUSTED 识别，提示取命中的那一行；无恢复时刻", d2?.message === "Error: 429 RESOURCE_EXHAUSTED: Quota exceeded for model" && d2.resetAt === undefined, JSON.stringify(d2));
  expect("detectRateLimit（agy）：普通失败输出不算", detectRateLimit("", "Error: invalid argument --foo", "agy", now) === undefined);

  const vb = (d: Record<string, unknown>): string[] => validateBatchSpec({ batch_id: "B-20261202-rl", base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false, defaults: d, tasks: [{ id: "T-20261202-rl", title: "rl", handoff_path: "docs/handoff/T-20261202-rl.md", step0_required: false, depends_on: [] }] }).errors;
  expect("validateBatchSpec：rate_limit_max_waits / rate_limit_max_wait_sec 可选，合法值通过，负数或非数字报错",
    vb({}).length === 0 && vb({ rate_limit_max_waits: 0, rate_limit_max_wait_sec: 3600 }).length === 0 &&
    vb({ rate_limit_max_waits: -1 }).some((x) => x.includes("rate_limit_max_waits")) && vb({ rate_limit_max_wait_sec: "8h" }).some((x) => x.includes("rate_limit_max_wait_sec")),
    JSON.stringify([vb({}), vb({ rate_limit_max_waits: -1 }), vb({ rate_limit_max_wait_sec: "8h" })]));

  // 会话记录兜底只认本次调用开始之后的 StructuredOutput
  const tu = (input: unknown, ts?: string): string => JSON.stringify({ type: "assistant", ...(ts === undefined ? {} : { timestamp: ts }), message: { content: [{ type: "tool_use", name: "StructuredOutput", input }] } });
  const oldRc = { verdict: "PASS", commit: "0ldc0mm1", summary: "上一步的回执", unexpected_notes: [] };
  const newRc = { verdict: "PASS_WITH_NOTES", commit: "11ewc0mm", summary: "本步回执", unexpected_notes: [] };
  const since = Date.parse("2026-12-02T12:00:00Z");
  const hist = [tu(oldRc, "2026-12-02T11:00:00Z"), tu(oldRc)].join("\n");
  expect("receiptFromTranscript（sinceMs）：只有早于本次调用或没有 timestamp 的回执 → undefined；不传 sinceMs 时仍按旧行为取最后一次",
    receiptFromTranscript(hist, since) === undefined && receiptFromTranscript(hist)?.commit === "0ldc0mm1");
  expect("receiptFromTranscript（sinceMs）：本次调用之后的回执照常取用", receiptFromTranscript(hist + "\n" + tu(newRc, "2026-12-02T12:00:05Z"), since)?.commit === "11ewc0mm");

  // LocalRunner 真调 fake claude：撞限信封 → rateLimit，且不回退到会话记录里的旧回执
  const dir = join(tmp, "rl28");
  const binDir = join(dir, "bin");
  const home = join(dir, "home");
  const cwd = join(dir, "wt");
  const repo = join(dir, "repo");
  for (const p of [binDir, home, cwd, repo]) mkdirSync(p, { recursive: true });
  writeFileSync(join(binDir, "claude"), [
    "#!/usr/bin/env bash",
    'case "$FAKE_MODE" in',
    "  rl)",
    "    cat <<'EOF'",
    envRl,
    "EOF",
    "    exit 1 ;;",
    "  text) echo '{\"type\":\"result\",\"session_id\":\"s-tx\",\"result\":\"普通文字总结\"}' ;;",
    "esac",
  ].join("\n") + "\n");
  chmodSync(join(binDir, "claude"), 0o755);
  const oldIso = new Date(Date.now() - 3600_000).toISOString();
  for (const sid of ["s-rl", "s-tx"]) {
    const tp = claudeTranscriptPath(cwd, sid, home);
    mkdirSync(dirname(tp), { recursive: true });
    writeFileSync(tp, tu(oldRc, oldIso) + "\n");
  }
  const mk = (mode: string): LocalRunner => new LocalRunner({ repoRoot: repo, worktreesRoot: join(dir, "wts"), env: { PATH: binDir + ":" + process.env["PATH"], HOME: home, FAKE_MODE: mode } });
  const base = { cwd, prompt: "开工", schemaPath: "s.json", timeoutSec: 20, cli: "claude" as const, tag: { batchId: "B-20261202-rl", taskId: "T-20261202-rl", stage: "ACCEPTING" as const } };
  const r1 = await mk("rl").runAgent({ ...base, sessionId: "s-rl" });
  expect("LocalRunner（claude 撞限信封）：res.rateLimit 带原文与恢复时刻，没有回执，error 写“额度上限”，sessionId 保留；不拿会话记录里的旧回执",
    r1.rateLimit?.message.includes("5-hour limit") === true && typeof r1.rateLimit.resetAt === "string" && r1.receipt === undefined && (r1.error ?? "").startsWith("额度上限") && r1.sessionId === "s-rl", JSON.stringify(r1));
  writeFileSync(claudeTranscriptPath(cwd, "s-rl", home), tu(oldRc, oldIso) + "\n" + tu(newRc, new Date().toISOString()) + "\n");
  const r1b = await mk("rl").runAgent({ ...base, sessionId: "s-rl" });
  expect("LocalRunner（撞限前本次调用已交 StructuredOutput 回执）：照常收这份回执，不判额度上限", r1b.receipt?.commit === "11ewc0mm" && r1b.rateLimit === undefined, JSON.stringify(r1b));
  const r2 = await mk("text").runAgent({ ...base, sessionId: "s-tx" });
  expect("LocalRunner（最终输出是文字，会话记录里只有本次调用之前的回执）：不兜底，判回执无效", r2.receipt === undefined && r2.rateLimit === undefined && (r2.error ?? "").includes("回执无效"), JSON.stringify(r2));
  writeFileSync(claudeTranscriptPath(cwd, "s-tx", home), tu(oldRc, oldIso) + "\n" + tu(newRc, new Date().toISOString()) + "\n");
  const r3 = await mk("text").runAgent({ ...base, sessionId: "s-tx" });
  expect("LocalRunner（会话记录里有本次调用之后的回执）：兜底取到本步回执并追加兜底说明", r3.receipt?.commit === "11ewc0mm" && (r3.receipt.process_friction ?? []).includes(TRANSCRIPT_FALLBACK_FRICTION), JSON.stringify(r3));
}

async function main(): Promise<void> {
  const t0 = Date.now();
  await case1();
  await case2();
  await case3();
  case4();
  case5();
  await case6();
  case7();
  await case8();
  await case9();
  await case10();
  await case11();
  case12();
  case13();
  case14();
  await case15();
  await case16();
  await case17();
  await case18();
  await case19();
  case20();
  case21();
  case22();
  case23();
  await case24();
  case25();
  case26();
  case27();
  await case28();
  console.log("\n" + (failures.length === 0 ? "全部通过" : "有失败") + "：通过 " + passed + " 条断言，失败 " + failures.length + " 条，耗时 " + ((Date.now() - t0) / 1000).toFixed(1) + " 秒");
  for (const f of failures) console.log("  FAIL " + f);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

try {
  await main();
} finally {
  if (process.env["JENNY_ORCH_KEEP"] === "1") console.log("保留临时目录：" + tmp);
  else rmSync(tmp, { recursive: true, force: true });
}
