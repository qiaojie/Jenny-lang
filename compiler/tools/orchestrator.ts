// ============================================================================
// orchestrator —— 半自动化异构 Agent 编排器 V1 的 CLI 薄入口（T-20261121-orchestrator-v1；设计 docs/plan/agent_orchestrator_design.md §5.3）
//
// 用法（在主仓库或任一 worktree 的任意子目录）：
//   node compiler/tools/orchestrator.ts validate <batch-id>
//       静态校验批次目录：batch.json 合法（auto_merge_develop / auto_push_develop 必须为 false）、依赖无环、ID 不重号、
//       plan.md 与 batch.json 任务一致、交接单都在
//   node compiler/tools/orchestrator.ts run <batch-id>
//       启动或断点续跑：git fetch origin develop → 识别已合入任务 → 按 9 态状态机串行推进；停在 READY_TO_MERGE / BLOCKED_HUMAN / 等待依赖
//   node compiler/tools/orchestrator.ts status <batch-id>
//       每张单的状态、耗时、返工次数与当前卡点
//   node compiler/tools/orchestrator.ts decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--batch <batch-id>]
//       对 BLOCKED_HUMAN 的任务下达决策：回写决策单与 plan.md §5，并续跑（--no-run 只记录）
//   node compiler/tools/orchestrator.ts retry <task-id> [--no-run] [--batch <batch-id>]     从最近干净状态重试失败步骤（保留 sessionId 与现场）
//   node compiler/tools/orchestrator.ts abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]   人工终止；--cleanup 才清理 worktree 与本地分支
//
// 边界（代码里强制，不靠约定）：只推 orch/<TaskID> 工作分支；develop / master 的合并与推送永远由用户执行；批次清单里
// auto_merge_develop / auto_push_develop 只允许是 false；日志与终端输出自动脱敏 Lark Webhook Token。
// Lark：Webhook 地址从协作规范 Agent 表的 lark-webhook 列读取；可选环境变量 JENNY_LARK_SECRET 开启签名。
// 零新增第三方依赖；V1 只有 LocalRunner（本机 worktree + 子进程），WorkerRunner 接口为 V3 SshRunner 预留。
// ============================================================================

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { git, AGENT_TABLE_REL } from "./preflight.ts";
import { LarkNotifier } from "./orchestrator/notifier_lark.ts";
import { redact } from "./orchestrator/redact.ts";
import { LocalRunner } from "./orchestrator/runner_local.ts";
import { abortTask, createContext, decideTask, formatStatus, retryTask, runBatch, type OrchOptions } from "./orchestrator/state_machine.ts";
import { batchDir, validateBatchDir } from "./orchestrator/store.ts";
import type { Notifier, WorkerRunner } from "./orchestrator/types.ts";

export interface CliDeps {
  /** 工作目录（默认 process.cwd()） */
  cwd?: string;
  runner?: WorkerRunner;
  notifier?: Notifier;
  opts?: OrchOptions;
  out?: (s: string) => void;
}

const USAGE = [
  "用法：node compiler/tools/orchestrator.ts <命令> …",
  "  validate <batch-id>",
  "  run <batch-id>",
  "  status <batch-id>",
  '  decide <task-id> --choice <A|B|...> [--note "..."] [--no-run] [--batch <batch-id>]',
  "  retry <task-id> [--no-run] [--batch <batch-id>]",
  '  abort <task-id> --reason "..." [--cleanup] [--batch <batch-id>]',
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
  const valued = new Set(["--choice", "--note", "--reason", "--batch"]);
  const bool = new Set(["--no-run", "--cleanup"]);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (valued.has(a)) {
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
  const top = git(deps.cwd ?? process.cwd(), ["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) { out("orchestrator：当前目录不在 git 仓库里"); return 1; }
  // 在 worktree 里运行时，.orchestrator 与 git remote 以主仓库为准（commondir 的父目录）
  const common = git(top.out.trim(), ["rev-parse", "--path-format=absolute", "--git-common-dir"]).out.trim();
  const root = common.endsWith("/.git") ? common.slice(0, -"/.git".length) : top.out.trim();
  const { cmd, pos, flags } = parsed;

  if (cmd === "validate") {
    const id = pos[0];
    if (id === undefined) { out("validate 需要 <batch-id>\n" + USAGE); return 1; }
    const errs = validateBatchDir(root, id);
    if (errs.length > 0) { out("validate 失败（" + errs.length + " 项）：\n" + errs.map((e) => "  - " + e).join("\n")); return 1; }
    out("validate 通过：" + batchDir(root, id).slice(root.length + 1));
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

  const runner = deps.runner ?? new LocalRunner({ repoRoot: root });
  const notifier = deps.notifier ?? new LarkNotifier({
    agentTable: () => (existsSync(join(root, AGENT_TABLE_REL)) ? readFileSync(join(root, AGENT_TABLE_REL), "utf8") : ""),
    log: (s) => out(s),
  });
  let ctx;
  try {
    ctx = createContext({ root, batchId, runner, notifier, opts: { log: (s) => out(s), ...(deps.opts ?? {}) } });
  } catch (e) { out(String((e as Error).message)); return 1; }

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
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
