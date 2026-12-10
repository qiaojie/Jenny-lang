// ============================================================================
// orchestrator —— 半自动化异构 Agent 编排器 V1.1 的 CLI 薄入口（T-20261122-orchestrator-v1-1；设计 docs/design/tools/agent_orchestrator_design.md §5.3 & 附录 C）
//
// 用法（在主仓库或任一 worktree 的任意子目录）：
//   node tools/orchestrator.ts validate <batch-id>
//       静态校验批次目录：batch.json 合法（auto_merge_develop / auto_push_develop 必须为 false）、依赖无环、ID 不重号、
//       plan.md 与 batch.json 任务一致、交接单都在
//   node tools/orchestrator.ts run <batch-id> [--fg]
//       启动或断点续跑（默认脱离终端后台运行，加 --fg 切前台）；后台日志写入 .orchestrator/logs/<batch-id>/daemon.log
//   node tools/orchestrator.ts status [<batch-id>] [--all]
//       不传 <batch-id> 时总览全部活跃批次、后台 PID/心跳与待决策/待合入任务（--all 含历史已合入批次）
//   node tools/orchestrator.ts decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--fg] [--batch <batch-id>]
//       对 BLOCKED_HUMAN 的任务下达决策：回写决策单与 plan.md，并续跑（默认后台，--no-run 只记录，--fg 前台）
//   node tools/orchestrator.ts retry <task-id> [--no-run] [--fg] [--batch <batch-id>]
//       从最近干净状态重试失败步骤（保留 sessionId 与现场；默认后台，--no-run 只记录，--fg 前台）
//   node tools/orchestrator.ts abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]
//       人工终止；--cleanup 才清理 worktree 与本地分支
//   node tools/orchestrator.ts watch [--stale-sec 900]
//       外部看门狗：巡检 .orchestrator/runtime/*.json，发现进程退出/心跳停滞/崩溃按 key 去重发 🔴 飞书告警（健康 0，异常 2）
//       crontab 示例：*/5 * * * * cd /home/ubuntu/workspace/jenny && node tools/orchestrator.ts watch >> .orchestrator/logs/watch.log 2>&1
//
// 边界（代码里强制，不靠约定）：只推 orch/<TaskID> 工作分支；develop / master 的合并与推送永远由用户执行；批次清单里
// auto_merge_develop / auto_push_develop 只允许是 false；日志与终端输出自动脱敏 Lark Webhook Token。
// 零新增第三方依赖；WorkerRunner 接口为 V3 SshRunner 预留。
// ============================================================================

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { git, AGENT_TABLE_REL } from "./preflight.ts";
import {
  daemonLogRel, isBatchRunning, runWatchdog, spawnBackground, startRuntimeTracker,
  type SpawnDaemonOpts,
} from "./orchestrator/daemon.ts";
import { LarkNotifier } from "./orchestrator/notifier_lark.ts";
import { redact } from "./orchestrator/redact.ts";
import { LocalRunner } from "./orchestrator/runner_local.ts";
import {
  abortTask, applyDecision, createContext, decideTask, formatGlobalStatus, formatStatus, retryTask, runBatch,
  type OrchOptions,
} from "./orchestrator/state_machine.ts";
import { exportBatchCorpus } from "./orchestrator/std_telemetry.ts";
import { Store, batchDir, loadBatch, validateBatchDir, validateBatchWarnings, writeTimeoutAction } from "./orchestrator/store.ts";
import { runVerifyClient } from "./orchestrator/verify_rpc.ts";
import { DEFAULT_TIMEOUT_GRACE_SEC, effectiveBlueprintMode, type Notifier, type WorkerRunner } from "./orchestrator/types.ts";

export interface CliDeps {
  /** 工作目录（默认 process.cwd()） */
  cwd?: string;
  runner?: WorkerRunner;
  notifier?: Notifier;
  opts?: OrchOptions;
  out?: (s: string) => void;
  /** 测试注入：覆写后台拉起行为 */
  spawnDaemon?: (opts: SpawnDaemonOpts) => { pid: number };
  /** 仅真实 CLI 前台执行时安装崩溃信号处理器 */
  installCrashHandlers?: boolean;
}

const USAGE = [
  "用法：node tools/orchestrator.ts <命令> …",
  "  validate <batch-id>",
  "  run <batch-id> [--fg]",
  "  status [<batch-id>] [--all]",
  '  decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--fg] [--batch <batch-id>]',
  "  retry <task-id> [--no-run] [--fg] [--batch <batch-id>]",
  '  abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]',
  "  timeout <task-id> (--kill | --extend [1800])",
  "  watch [--stale-sec 900]",
  "  verify [--full-preflight]",
  "  export-corpus <batch-id> [--out <dir>]",
  "",
  "看门狗 crontab 示例（每 5 分钟巡检一次）：",
  "  */5 * * * * cd /home/ubuntu/workspace/jenny && node tools/orchestrator.ts watch >> .orchestrator/logs/watch.log 2>&1",
].join("\n");

interface Parsed {
  cmd: string;
  pos: string[];
  flags: Map<string, string | true>;
}

function parseArgs(argv: readonly string[]): Parsed | string {
  const cmd = argv[0];
  if (cmd === undefined) return USAGE;
  const pos: string[] = [];
  const flags = new Map<string, string | true>();
  const valued = new Set(["--choice", "--note", "--reason", "--batch", "--stale-sec", "--extend", "--out"]);
  const bool = new Set(["--no-run", "--cleanup", "--fg", "--all", "--kill", "--full-preflight"]);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--extend") {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) { flags.set("--extend", next); i++; }
      else flags.set("--extend", String(DEFAULT_TIMEOUT_GRACE_SEC));
    } else if (valued.has(a)) {
      const v = argv[++i];
      if (v === undefined) return a + " 需要一个值\n" + USAGE;
      flags.set(a, v);
    } else if (bool.has(a)) flags.set(a, true);
    else if (a.startsWith("--")) return "未知选项 " + a + "\n" + USAGE;
    else pos.push(a);
  }
  return { cmd, pos, flags };
}

/** 任务 ID → 所属批次：扫 docs/orchestrator/batches 下各批次的 batch.json，必须恰好一个 */
function batchOfTask(root: string, taskId: string): string | string[] {
  const dir = join(root, "docs", "orchestrator", "batches");
  if (!existsSync(dir)) return [];
  const hits: string[] = [];
  for (const d of readdirSync(dir)) {
    const p = join(dir, d, "batch.json");
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, "utf8")) as { tasks?: { id?: string }[] };
      if ((j.tasks ?? []).some((t) => t.id === taskId)) hits.push(d);
    } catch { /* 无效的 batch.json 交给 validate 报 */ }
  }
  return hits.length === 1 ? hits[0]! : hits;
}

export async function main(argv: readonly string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.out ?? ((s: string): void => { console.log(redact(s)); });
  const parsed = parseArgs(argv);
  if (typeof parsed === "string") { out(parsed); return 1; }
  const cwd = deps.cwd ?? process.cwd();
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) { out("orchestrator：当前目录不在 git 仓库里"); return 1; }
  // 在 worktree 里运行时，.orchestrator 与 git remote 以主仓库为准（commondir 的父目录）
  const common = git(top.out.trim(), ["rev-parse", "--path-format=absolute", "--git-common-dir"]).out.trim();
  const root = common.endsWith("/.git") ? common.slice(0, -"/.git".length) : top.out.trim();
  const { cmd, pos, flags } = parsed;

  if (cmd === "verify") {
    const r = await runVerifyClient({ fullPreflight: flags.get("--full-preflight") === true });
    out(r.output);
    return r.exitCode;
  }

  if (cmd === "validate") {
    const id = pos[0];
    if (id === undefined) { out("validate 需要 <batch-id>\n" + USAGE); return 1; }
    const errs = validateBatchDir(root, id);
    if (errs.length > 0) { out("validate 失败（" + errs.length + " 项）：\n" + errs.map((e) => "  - " + e).join("\n")); return 1; }
    const warns = validateBatchWarnings(root, id);
    const loaded = loadBatch(root, id);
    let modeSuffix = "";
    if (loaded.spec?.workflow === "std_factory") {
      const modes = [...new Set(loaded.spec.tasks.map((t) => effectiveBlueprintMode(loaded.spec!, t)))];
      modeSuffix = "（workflow=std_factory，blueprint_mode=" + modes.join("/") + "）";
    }
    out("validate 通过：" + batchDir(root, id).slice(root.length + 1) + modeSuffix);
    if (warns.length > 0) out("validate 预警（" + warns.length + " 项，不阻塞）：\n" + warns.map((w) => "  [WARN] " + w).join("\n"));
    return 0;
  }

  if (cmd === "export-corpus") {
    const id = pos[0];
    if (id === undefined) { out("export-corpus 需要 <batch-id>\n" + USAGE); return 1; }
    const loaded = loadBatch(root, id);
    if (loaded.spec === undefined) {
      out("export-corpus 失败（批次清单无效）：\n" + loaded.errors.map((e) => "  - " + e).join("\n"));
      return 1;
    }
    const rawOut = flags.get("--out");
    const outDir = typeof rawOut === "string" && rawOut.trim() !== "" ? resolve(cwd, rawOut.trim()) : undefined;
    try {
      const res = exportBatchCorpus({
        repoRoot: root,
        batchId: id,
        spec: loaded.spec,
        ...(outDir === undefined ? {} : { outDir }),
      });
      out([
        "export-corpus 完成：" + res.batchId + " → " + res.outDir,
        "  - sft_blueprint_impl.jsonl：" + res.counts.sft + " 条（" + res.files.sft + "）",
        "  - traj_self_heal.jsonl：" + res.counts.traj + " 条（" + res.files.traj + "）",
        "  - pref_dpo_pairs.jsonl：" + res.counts.dpo + " 条（" + res.files.dpo + "）",
        "  - friction_events.jsonl：" + res.counts.friction + " 条（" + res.files.friction + "）",
        "  - batch_ai_metrics.md：" + res.counts.metricsRows + " 行指标（" + res.files.metrics + "）",
      ].join("\n"));
      return 0;
    } catch (e) {
      out("export-corpus 失败：" + String((e as Error).message));
      return 1;
    }
  }

  const defaultNotifier = (): Notifier => deps.notifier ?? new LarkNotifier({
    agentTable: () => (existsSync(join(root, AGENT_TABLE_REL)) ? readFileSync(join(root, AGENT_TABLE_REL), "utf8") : ""),
    log: (s) => out(s),
  });

  if (cmd === "timeout") {
    const taskId = pos[0];
    if (taskId === undefined) { out("timeout 需要 <task-id>\n" + USAGE); return 1; }
    const kill = flags.get("--kill") === true;
    const extRaw = flags.get("--extend");
    if (kill === (extRaw !== undefined)) { out("timeout 必须二选一指定 --kill 或 --extend [秒数]\n" + USAGE); return 1; }
    if (kill) {
      writeTimeoutAction(root, taskId, { action: "kill", at: new Date().toISOString() });
      out("已向任务 " + taskId + " 发送立即熔断指令（timeout --kill），编排器将在数秒内终止子进程并保留现场。");
      return 0;
    }
    const sec = Number(extRaw);
    if (!Number.isFinite(sec) || sec <= 0) { out("--extend 必须是正数（单位：秒）"); return 1; }
    writeTimeoutAction(root, taskId, { action: "extend", extendSec: sec, at: new Date().toISOString() });
    out("已向任务 " + taskId + " 发送延长指令（再宽限 " + sec + " 秒），子进程将继续运行。");
    return 0;
  }

  if (cmd === "watch") {
    const rawStale = flags.get("--stale-sec");
    let staleSec = 900;
    if (typeof rawStale === "string") {
      staleSec = Number(rawStale);
      if (!Number.isFinite(staleSec) || staleSec <= 0) { out("--stale-sec 必须是正数"); return 1; }
    }
    const res = await runWatchdog({ root, staleSec, notifier: defaultNotifier(), log: (s) => out(s) });
    out(res.summary);
    return res.exitCode;
  }

  if (cmd === "status" && pos[0] === undefined) {
    out(formatGlobalStatus({ root, all: flags.get("--all") === true, ...(deps.opts?.now === undefined ? {} : { now: deps.opts.now }) }));
    return 0;
  }

  let batchId: string | undefined;
  if (cmd === "run" || cmd === "status") batchId = pos[0];
  else if (cmd === "decide" || cmd === "retry" || cmd === "abort") {
    const given = flags.get("--batch");
    if (typeof given === "string") batchId = given;
    else if (pos[0] !== undefined) {
      const b = batchOfTask(root, pos[0]);
      if (typeof b !== "string") { out(b.length === 0 ? "没有批次包含任务 " + pos[0] : "任务 " + pos[0] + " 出现在多个批次（" + b.join("、") + "），请用 --batch 指定"); return 1; }
      batchId = b;
    }
  } else { out("未知命令 " + cmd + "\n" + USAGE); return 1; }
  if (batchId === undefined) { out(cmd + " 需要参数\n" + USAGE); return 1; }

  // 默认后台运行：run / decide（非 --no-run）/ retry（非 --no-run）未传 --fg 且非单测自定义 runner/notifier 时脱离终端拉起
  const wantsRun = cmd === "run" || ((cmd === "decide" || cmd === "retry") && flags.get("--no-run") !== true);
  const injectedExec = deps.runner !== undefined || deps.notifier !== undefined;
  const shouldDaemonize = wantsRun && flags.get("--fg") !== true && (deps.spawnDaemon !== undefined || !injectedExec);
  if (shouldDaemonize) {
    // 后台拉起前先做轻量静态校验，避免不存在的批次或非法决策选项打印“已启动”并留下 stopped 运行态污染
    const loaded = loadBatch(root, batchId);
    if (loaded.spec === undefined) {
      out("批次清单无效：\n  " + loaded.errors.join("\n  "));
      return 1;
    }
    if (cmd === "decide") {
      const taskId = pos[0];
      const choice = flags.get("--choice");
      if (taskId === undefined) { out("decide 需要 <task-id>\n" + USAGE); return 1; }
      if (typeof choice !== "string") { out("decide 需要 --choice <A|B|...>"); return 1; }
      const st = new Store(root, batchId).load();
      if (st === null) { out("任务 " + taskId + " 尚未运行，不在 BLOCKED_HUMAN / BLUEPRINT_REVIEW，没有待决策的决策单"); return 1; }
      const note = flags.get("--note");
      const check = applyDecision(st, taskId, { choice, ...(typeof note === "string" ? { note } : {}), actor: "human" }, new Date().toISOString(), loaded.spec);
      if (check.error !== undefined) { out(check.error); return 1; }
    } else if (cmd === "retry") {
      const taskId = pos[0];
      if (taskId === undefined) { out("retry 需要 <task-id>\n" + USAGE); return 1; }
      const st = new Store(root, batchId).load();
      const t = st?.tasks[taskId];
      if (t === undefined || t.state !== "BLOCKED_HUMAN" || t.block === null) {
        out("任务 " + taskId + " 当前是 " + (t?.state ?? "PENDING") + "，不在 BLOCKED_HUMAN；直接 run 即可从当前状态续跑");
        return 1;
      }
    }
    const active = isBatchRunning(root, batchId);
    if (active !== null) {
      out("批次 " + batchId + " 已在运行中（PID " + active.pid + "，阶段 " + (active.stage ?? "—") + "，日志 " + active.log_path + "），拒绝双开。");
      return 1;
    }
    const logRel = daemonLogRel(batchId);
    const spawner = deps.spawnDaemon ?? spawnBackground;
    const entryPath = fileURLToPath(import.meta.url);
    const spawned = spawner({ entryPath, cwd, root, batchId, argv: [...argv, "--fg"], logPath: logRel });
    out([
      "已在后台启动批次 " + batchId + "（PID " + spawned.pid + "）。",
      "后台日志：" + logRel,
      "回归耗时日志：.orchestrator/logs/" + batchId + "/regress_timings.log",
      "查看进度：node tools/orchestrator.ts status " + batchId + "  （或无参数 status 总览全部活跃批次）",
    ].join("\n"));
    return 0;
  }

  const runner = deps.runner ?? new LocalRunner({ repoRoot: root });
  const notifier = defaultNotifier();
  let tracker: ReturnType<typeof startRuntimeTracker> | null = null;

  let ctx;
  try {
    ctx = createContext({
      root, batchId, runner, notifier,
      opts: {
        log: (s) => out(s),
        onStageChange: (tid, st) => tracker?.update(tid, st),
        ...(deps.opts ?? {}),
      },
    });
  } catch (e) {
    out(String((e as Error).message));
    return 1;
  }

  if (wantsRun) {
    tracker = startRuntimeTracker({ root, batchId, logPath: daemonLogRel(batchId), ...(deps.opts?.now === undefined ? {} : { now: deps.opts.now }) });
    if (deps.installCrashHandlers === true || !injectedExec) {
      tracker.installCrashHandlers({ notifier, agentId: ctx.spec.defaults.impl_agent_id });
    }
  }

  try {
    if (cmd === "status") { out(formatStatus(ctx)); return 0; }

    if (cmd === "run") {
      const s = await runBatch(ctx);
      out(s.allDone ? "批次 " + batchId + " 全部任务已合入。" : s.at === null ? "已停止。" : "停在 " + s.at.task + "（" + s.at.state + "）。");
      out("\n" + formatStatus(ctx));
      return 0;
    }

    const taskId = pos[0];
    if (taskId === undefined) { out(cmd + " 需要 <task-id>\n" + USAGE); return 1; }
    if (cmd === "decide") {
      const choice = flags.get("--choice");
      if (typeof choice !== "string") { out("decide 需要 --choice <A|B|...>"); return 1; }
      const note = flags.get("--note");
      const r = await decideTask(ctx, taskId, { choice, ...(typeof note === "string" ? { note } : {}), actor: "human" }, { run: flags.get("--no-run") !== true });
      out(r.message);
      if (r.summary !== undefined) out(r.summary.allDone ? "批次全部任务已合入。" : r.summary.at === null ? "已停止。" : "停在 " + r.summary.at.task + "（" + r.summary.at.state + "）。");
      return r.ok ? 0 : 1;
    }
    if (cmd === "retry") {
      const r = await retryTask(ctx, taskId, { run: flags.get("--no-run") !== true });
      out(r.message);
      if (r.summary !== undefined) out(r.summary.allDone ? "批次全部任务已合入。" : r.summary.at === null ? "已停止。" : "停在 " + r.summary.at.task + "（" + r.summary.at.state + "）。");
      return r.ok ? 0 : 1;
    }
    // abort
    const reason = flags.get("--reason");
    if (typeof reason !== "string" || reason === "") { out('abort 需要 --reason "..."'); return 1; }
    const r = await abortTask(ctx, taskId, reason, { cleanup: flags.get("--cleanup") === true });
    out(r.message);
    return r.ok ? 0 : 1;
  } finally {
    tracker?.stop();
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), { installCrashHandlers: true });
}
