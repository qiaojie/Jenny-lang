// ============================================================================
// runner_local —— V1 执行器：本机独立 worktree + 子进程（设计 §4.3、§4.4、§6.1）
//
//   · prepareWorkspace：开工前查排他锁与同任务分支（防重复开工），从最新 baseRef 建 orch/<TaskID> 分支与独立 worktree
//   · runAgent：agy / claude 的非交互调用；解析输出信封（直接回执、structured_output、result 字符串或对象）；超时终止子进程但保留现场
//   · 日志脱敏：写入 .orchestrator/logs/ 与返回给上层的文本，Lark Webhook Token 与 JENNY_LARK_SECRET 一律屏蔽
//   · pushWorkBranch：分支名必须匹配 /^orch\/T-\d{8}-[a-z0-9-]+$/，不推 develop / master / release/*，不 --force
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { git } from "../preflight.ts";
import { redact } from "./redact.ts";
import { clearTimeoutAction, consumeTimeoutAction, lockConflict, orchDir, removeLock, writeLock } from "./store.ts";
import {
  AGENT_RECEIPT_SCHEMA, WORK_BRANCH_RE, WorkspaceConflict, normalizeReceipt, resolveModelEffort,
  type AgentCli, type AgentReceipt, type AgentTelemetry, type CommandResult, type PrepareResult, type RunAgentOpts, type RunAgentResult, type TimeoutControlAction, type TokenUsage, type WorkerRunner,
} from "./types.ts";

export const DEFAULT_WORKTREES_ROOT = "/home/ubuntu/workspace/.worktrees/jenny";
/**
 * 正式验收阶段工具权限（运行在独立临时导出副本 exportDir，出口由 syncBackAcceptance 白名单与只追加/状态行校验硬把关）。
 * 放开全部 Bash / Edit / Write 并配合 --permission-mode bypassPermissions，彻底消除 diff / grep / 管道 / 重定向 / /tmp 临时脚本等权限摩擦。
 */
export const CLAUDE_ALLOWED_TOOLS = "Read,Glob,Grep,Bash,Edit,Write";
/** 第 0 步核对专用：导出副本只读核对，放开完整 Bash（含 diff / grep / 管道 / node 等只读命令），仍禁 Edit / Write 防止误改不回写的副本 */
export const CLAUDE_STEP0_REVIEW_TOOLS = "Read,Glob,Grep,Bash";
/** 开工预检智能体检专用：直接运行在主工作区上，保持严格只读（禁止任何文件写操作与 git 写操作） */
/**
 * claude 一律禁用的工具（T-20261130-orch-receipt-guard）：bypassPermissions 下 --allowedTools 只是“免确认名单”、不限制可用工具，
 * 必须用 --disallowedTools 显式禁掉。定时续跑 / 后台监视会让 -p 会话在交回执后继续下一轮，最终输出被普通文字覆盖（D324 验收 2026-11-30）；
 * 子智能体与远程触发同样脱离主控的超时与回执约束。
 */
export const CLAUDE_DISALLOWED_TOOLS = "ScheduleWakeup,CronCreate,CronDelete,CronList,Monitor,RemoteTrigger,Agent,SendMessage,PushNotification";
export const CLAUDE_READONLY_TOOLS = "Read,Glob,Grep,Bash(git status *),Bash(git log *),Bash(git show *),Bash(git branch *),Bash(git rev-parse *)";

// ---------------------------------------------------------------------------
// 纯函数：分支白名单、推送参数、CLI 命令构造、输出解析
// ---------------------------------------------------------------------------

/** 工作分支白名单：只允许 orch/<TaskID>；develop / master / release/* / feat/x / 以 - 或 + 开头的“选项 / 强推写法”一律拒绝 */
export function assertWorkBranch(branch: string): void {
  if (!WORK_BRANCH_RE.test(branch)) {
    throw new Error("拒绝推送分支 " + JSON.stringify(branch) + "：只允许 orch/<TaskID>（/^orch\\/T-\\d{8}-[a-z0-9-]+$/），不推 develop / master / release/*，不 --force");
  }
}

/** 推送参数：显式 refspec，没有 --force / + 前缀 */
export function buildPushArgs(remote: string, branch: string): string[] {
  assertWorkBranch(branch);
  return ["push", remote, "refs/heads/" + branch + ":refs/heads/" + branch];
}

export interface AgentInvocation {
  readonly bin: string;
  readonly args: string[];
}

/** agy / claude 的命令行（不经 shell）。两端 --json-schema 都传内联 JSON 字符串，均透传 --model 与 --effort（支持合写自动拆参） */
export function buildAgentInvocation(opts: Pick<RunAgentOpts, "cli" | "prompt" | "sessionId" | "model" | "effort" | "allowedTools" | "permissionMode" | "addDirs">, binOverride?: string): AgentInvocation {
  const schema = JSON.stringify(AGENT_RECEIPT_SCHEMA);
  const resolved = resolveModelEffort(opts.cli, opts.model, opts.effort);
  if (opts.cli === "agy") {
    const args = ["-p", opts.prompt, "--mode", "auto", "--output-format", "json", "--json-schema", schema];
    if (resolved.model !== undefined && resolved.model !== "") args.push("--model", resolved.model);
    if (resolved.effort !== undefined && resolved.effort !== "") args.push("--effort", resolved.effort);
    if (opts.sessionId !== undefined) args.push("--conversation", opts.sessionId);
    return { bin: binOverride ?? "agy", args };
  }
  const tools = opts.allowedTools ?? CLAUDE_ALLOWED_TOOLS;
  const permMode = opts.permissionMode ?? (tools === CLAUDE_ALLOWED_TOOLS ? "bypassPermissions" : "dontAsk");
  const args = ["-p", opts.prompt, "--output-format", "json", "--json-schema", schema, "--allowedTools", tools, "--disallowedTools", CLAUDE_DISALLOWED_TOOLS, "--permission-mode", permMode];
  for (const dir of opts.addDirs ?? []) {
    if (dir !== "") args.push("--add-dir", dir);
  }
  if (resolved.model !== undefined && resolved.model !== "") args.push("--model", resolved.model);
  if (resolved.effort !== undefined && resolved.effort !== "") args.push("--effort", resolved.effort);
  if (opts.sessionId !== undefined) args.push("--resume", opts.sessionId);
  return { bin: binOverride ?? "claude", args };
}

/** 在 PATH 与 ~/.local/bin 里找可执行文件 */
export function resolveBin(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const dirs = (env["PATH"] ?? "").split(delimiter).filter((d) => d !== "");
  dirs.push(join(homedir(), ".local", "bin"));
  for (const d of dirs) {
    const p = join(d, name);
    if (existsSync(p)) return p;
  }
  return null;
}

export interface ParsedAgentOutput {
  receipt?: AgentReceipt;
  sessionId?: string;
  telemetry?: AgentTelemetry;
  errors: string[];
}

function numOrZero(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0;
}

function extractTelemetry(env: Record<string, unknown>, cli?: AgentCli): AgentTelemetry | undefined {
  const tel: AgentTelemetry = {};
  if (cli !== undefined) tel.cli = cli;
  let hasAny = false;
  const u = env["usage"];
  if (typeof u === "object" && u !== null && !Array.isArray(u)) {
    const ur = u as Record<string, unknown>;
    const details = typeof ur["output_tokens_details"] === "object" && ur["output_tokens_details"] !== null
      ? (ur["output_tokens_details"] as Record<string, unknown>) : undefined;
    const input = numOrZero(ur["input_tokens"]);
    const output = numOrZero(ur["output_tokens"]);
    const thinking = numOrZero(ur["thinking_tokens"] ?? details?.["thinking_tokens"]);
    const cacheRead = numOrZero(ur["cache_read_tokens"] ?? ur["cache_read_input_tokens"]);
    const cacheCreate = numOrZero(ur["cache_creation_tokens"] ?? ur["cache_creation_input_tokens"]);
    const total = typeof ur["total_tokens"] === "number" && Number.isFinite(ur["total_tokens"])
      ? ur["total_tokens"]
      : input + output + cacheRead + cacheCreate;
    const usage: TokenUsage = {
      input_tokens: input,
      output_tokens: output,
      thinking_tokens: thinking,
      cache_read_tokens: cacheRead,
      cache_creation_tokens: cacheCreate,
      total_tokens: total,
    };
    tel.usage = usage;
    hasAny = true;
  }
  if (typeof env["total_cost_usd"] === "number" && Number.isFinite(env["total_cost_usd"])) {
    tel.costUsd = env["total_cost_usd"];
    hasAny = true;
  }
  if (typeof env["num_turns"] === "number" && Number.isFinite(env["num_turns"])) {
    tel.numTurns = env["num_turns"];
    hasAny = true;
  }
  const mu = env["modelUsage"];
  if (typeof mu === "object" && mu !== null && !Array.isArray(mu)) {
    const firstKey = Object.keys(mu as Record<string, unknown>)[0];
    if (firstKey !== undefined && firstKey !== "") { tel.model = firstKey; hasAny = true; }
  } else if (typeof env["model"] === "string" && env["model"] !== "") {
    tel.model = env["model"];
    hasAny = true;
  }
  return hasAny ? tel : undefined;
}

function tryJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return undefined; }
}

/** 从整段 stdout 里取 JSON：先整体解析，失败再取最后一个以 { 开头的行 / 最外层 {…} */
function extractJson(stdout: string): unknown {
  const t = stdout.trim();
  const whole = tryJson(t);
  if (whole !== undefined) return whole;
  const lines = t.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.trimStart().startsWith("{")) { const j = tryJson(lines.slice(i).join("\n")) ?? tryJson(lines[i]!); if (j !== undefined) return j; }
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return a >= 0 && b > a ? tryJson(t.slice(a, b + 1)) : undefined;
}

/**
 * 解析 CLI 输出：兼容（1）直接输出 AgentReceipt；（2）--output-format json 的外层信封——
 * structured_output（对象）、result（JSON 字符串或对象）、session_id / conversation_id 与 Native Token / USD 遥测提取。
 */
export function parseAgentOutput(stdout: string, cli?: AgentCli): ParsedAgentOutput {
  const j = extractJson(stdout);
  if (j === undefined || typeof j !== "object" || j === null) return { errors: ["输出里没有可解析的 JSON"] };
  const env = j as Record<string, unknown>;
  const sid = [env["session_id"], env["conversation_id"], env["sessionId"], env["conversationId"]].find((x) => typeof x === "string" && x !== "") as string | undefined;
  const telemetry = extractTelemetry(env, cli);
  const meta = { ...(sid === undefined ? {} : { sessionId: sid }), ...(telemetry === undefined ? {} : { telemetry }) };
  const candidates: unknown[] = [];
  if ("verdict" in env) candidates.push(env);
  if (env["structured_output"] !== undefined) candidates.push(typeof env["structured_output"] === "string" ? tryJson(env["structured_output"]) : env["structured_output"]);
  if (env["result"] !== undefined) candidates.push(typeof env["result"] === "string" ? extractJson(env["result"]) : env["result"]);
  if (candidates.length === 0) return { ...meta, errors: ["输出信封里没有回执（无 verdict / structured_output / result）"] };
  let firstErrors: string[] = [];
  for (const c of candidates) {
    const n = normalizeReceipt(c);
    if (n.receipt !== undefined) return { receipt: n.receipt, ...meta, errors: [] };
    if (firstErrors.length === 0) firstErrors = n.errors;
  }
  return { ...meta, errors: firstErrors };
}

/** claude 会话记录路径：~/.claude/projects/<cwd 里非字母数字字符换成 -> /<sessionId>.jsonl */
export function claudeTranscriptPath(cwd: string, sessionId: string, home: string = homedir()): string {
  return join(home, ".claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), sessionId + ".jsonl");
}

/**
 * 从 claude 会话记录（JSONL）里取最后一次 StructuredOutput 工具调用的入参；没有返回 undefined。
 * sinceMs：只认 timestamp 不早于该时刻的行（本次调用开始时刻），没有 timestamp 的行不认——
 * 续接会话时历史里有上一步的回执，不能拿来当本步回执（T-20261202-orch-rate-limit-wait）。
 */
export function lastStructuredOutput(jsonl: string, sinceMs?: number): unknown {
  let last: unknown;
  for (const line of jsonl.split("\n")) {
    if (!line.includes("StructuredOutput")) continue;
    const m = tryJson(line);
    if (typeof m !== "object" || m === null) continue;
    if (sinceMs !== undefined) {
      const ts = (m as Record<string, unknown>)["timestamp"];
      const at = typeof ts === "string" ? Date.parse(ts) : NaN;
      if (!Number.isFinite(at) || at < sinceMs) continue;
    }
    const msg = (m as Record<string, unknown>)["message"];
    const content = typeof msg === "object" && msg !== null ? (msg as Record<string, unknown>)["content"] : undefined;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (typeof c === "object" && c !== null && (c as Record<string, unknown>)["type"] === "tool_use" && (c as Record<string, unknown>)["name"] === "StructuredOutput") last = (c as Record<string, unknown>)["input"];
    }
  }
  return last;
}

export const TRANSCRIPT_FALLBACK_FRICTION = "【流程摩擦·编排器】claude 最终输出不是合法回执（会话交回执后又继续了一轮），主控改用会话记录里最后一次 StructuredOutput 回执；该回执之后若还有提交，以工作分支实际 HEAD 为准。";

/**
 * 回执兜底：最终输出解析失败时，按会话记录找最后一次 StructuredOutput 回执（只用于 claude，且要有 sessionId）。
 * 成功时在 process_friction 末尾追加一条说明，便于用户与验收线看到这次回退。
 */
export function receiptFromTranscript(jsonl: string, sinceMs?: number): AgentReceipt | undefined {
  const raw = lastStructuredOutput(jsonl, sinceMs);
  if (raw === undefined) return undefined;
  const n = normalizeReceipt(raw);
  if (n.receipt === undefined) return undefined;
  return { ...n.receipt, process_friction: [...(n.receipt.process_friction ?? []), TRANSCRIPT_FALLBACK_FRICTION] };
}

// ---------------------------------------------------------------------------
// 额度上限识别（T-20261202-orch-rate-limit-wait）
// ---------------------------------------------------------------------------

export interface RateLimitInfo {
  /** CLI 给出的原始提示（如 “You've hit your 5-hour limit · resets 10:20pm (Asia/Tokyo)”） */
  message: string;
  /** 解析出的恢复时刻（ISO）；解析不出时缺省 */
  resetAt?: string;
}

const MONTHS: Readonly<Record<string, number>> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** 某时区在 UTC 时刻 t 的墙钟（年月日时分），用来算时区偏移 */
function wallParts(t: number, tz: string): { y: number; mo: number; d: number; h: number; mi: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
  const g = (k: string): number => Number(parts.find((p) => p.type === k)?.value);
  return { y: g("year"), mo: g("month"), d: g("day"), h: g("hour"), mi: g("minute") };
}

/** 时区 tz 的墙钟时刻 → UTC 毫秒（按偏移两次校正，覆盖夏令时切换） */
function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = (t: number): number => { const w = wallParts(t, tz); return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - t; };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}

/**
 * 解析 “resets 10:20pm (Asia/Tokyo)” / “resets 8pm (Asia/Tokyo)” / “resets Dec 5, 3pm (Asia/Tokyo)”。
 * 只给钟点时取 now 之后最近的那个时刻；给了月日时取不早于 now 前一天的那一年。解析不出（含时区名无效）返回 undefined。
 */
export function parseResetAt(text: string, now: Date): string | undefined {
  const m = /resets\s+(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^)]+)\)/i.exec(text);
  if (m === null) return undefined;
  let h = Number(m[3]) % 12;
  if (m[5]!.toLowerCase() === "pm") h += 12;
  const mi = m[4] === undefined ? 0 : Number(m[4]);
  const tz = m[6]!.trim();
  try {
    const nowMs = now.getTime();
    const w = wallParts(nowMs, tz);
    if (m[1] !== undefined) {
      const mo = MONTHS[m[1].toLowerCase()];
      if (mo === undefined) return undefined;
      const d = Number(m[2]);
      let t = wallToUtc(w.y, mo, d, h, mi, tz);
      if (t < nowMs - 86_400_000) t = wallToUtc(w.y + 1, mo, d, h, mi, tz);
      return new Date(t).toISOString();
    }
    let t = wallToUtc(w.y, w.mo, w.d, h, mi, tz);
    if (t <= nowMs) t = wallToUtc(w.y, w.mo, w.d + 1, h, mi, tz);
    return new Date(t).toISOString();
  } catch {
    return undefined;
  }
}

/** agy（Gemini）额度提示的初版匹配：尚无真实样本，收到后再收紧 */
const AGY_RATE_LIMIT_RE = /\b429\b|RESOURCE_EXHAUSTED|quota|rate[ _-]?limit/i;

/**
 * 识别 Agent CLI 的额度上限。只在没有解析出合法回执时调用（回执正文里提到 429 不算）。
 * claude：信封 is_error 且 api_error_status 429 / api_error_type rate_limit_error / api_error usage_limit_reached 任一。
 */
export function detectRateLimit(stdout: string, stderr: string, cli: AgentCli, now: Date): RateLimitInfo | undefined {
  if (cli !== "claude" && cli !== "agy") return undefined;
  if (cli === "claude") {
    const j = extractJson(stdout);
    if (typeof j !== "object" || j === null) return undefined;
    const env = j as Record<string, unknown>;
    if (env["is_error"] !== true) return undefined;
    const hit = env["api_error_status"] === 429 || env["api_error_type"] === "rate_limit_error" || env["api_error"] === "usage_limit_reached";
    if (!hit) return undefined;
    const message = typeof env["result"] === "string" && env["result"] !== "" ? env["result"] : String(env["api_error"] ?? env["api_error_type"] ?? "rate_limit");
    const resetAt = parseResetAt(message, now);
    return { message, ...(resetAt === undefined ? {} : { resetAt }) };
  }
  const text = stdout + "\n" + stderr;
  const m = AGY_RATE_LIMIT_RE.exec(text);
  if (m === null) return undefined;
  const line = text.split("\n").find((l) => AGY_RATE_LIMIT_RE.test(l)) ?? m[0];
  const message = line.trim().slice(0, 300);
  const resetAt = parseResetAt(text, now);
  return { message, ...(resetAt === undefined ? {} : { resetAt }) };
}

// ---------------------------------------------------------------------------
// 子进程
// ---------------------------------------------------------------------------

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  timedOutByUser?: boolean;
}

interface CaptureOpts {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutSec: number;
  graceSec?: number;
  onSoftTimeout?: (info: { elapsedSec: number; graceSec: number; pid?: number }) => void | Promise<void>;
  pollTimeoutAction?: () => TimeoutControlAction | null;
  pollMs?: number;
}

function capture(bin: string, args: readonly string[], o: CaptureOpts): Promise<Captured> {
  return new Promise((resolve) => {
    const startedMs = Date.now();
    const child = spawn(bin, args, { cwd: o.cwd, env: o.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let timedOutByUser = false;
    let done = false;
    let pollTimer: NodeJS.Timeout | null = null;
    const graceSec = o.graceSec ?? 0;
    const pollMs = Math.max(20, o.pollMs ?? 2000);
    const killGroup = (sig: NodeJS.Signals): void => { try { if (child.pid !== undefined) process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* 已退出 */ } } };
    const terminate = (byUser: boolean): void => {
      if (done || timedOut) return;
      timedOut = true;
      timedOutByUser = byUser;
      if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
      killGroup("SIGTERM");
      setTimeout(() => killGroup("SIGKILL"), 3000).unref();
    };
    const softTimer = setTimeout(() => {
      if (done) return;
      if (graceSec <= 0) {
        terminate(false);
        return;
      }
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
      try {
        const ret = o.onSoftTimeout?.({ elapsedSec, graceSec, ...(child.pid === undefined ? {} : { pid: child.pid }) });
        if (ret !== undefined && typeof (ret as Promise<void>).catch === "function") (ret as Promise<void>).catch(() => { /* 通知失败不阻断 */ });
      } catch { /* 忽略通知回调异常 */ }
      let hardDeadlineMs = Date.now() + graceSec * 1000;
      pollTimer = setInterval(() => {
        if (done || timedOut) return;
        const act = o.pollTimeoutAction?.() ?? null;
        if (act !== null) {
          if (act.action === "kill") { terminate(true); return; }
          if (act.action === "extend") {
            const addSec = act.extendSec !== undefined && act.extendSec > 0 ? act.extendSec : graceSec;
            hardDeadlineMs = Date.now() + addSec * 1000;
            return;
          }
        }
        if (Date.now() >= hardDeadlineMs) terminate(false);
      }, pollMs);
      pollTimer.unref();
    }, Math.max(0.05, o.timeoutSec) * 1000);
    const cleanup = (): void => {
      clearTimeout(softTimer);
      if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    };
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });
    child.on("error", (e) => {
      if (done) return;
      done = true;
      cleanup();
      resolve({ code: -1, stdout, stderr: stderr + String(e), timedOut, ...(timedOutByUser ? { timedOutByUser } : {}) });
    });
    child.on("close", (code) => {
      if (done) return;
      done = true;
      cleanup();
      resolve({ code: timedOut ? 124 : (code ?? -1), stdout, stderr, timedOut, ...(timedOutByUser ? { timedOutByUser } : {}) });
    });
  });
}

// ---------------------------------------------------------------------------
// LocalRunner
// ---------------------------------------------------------------------------

export interface LocalRunnerOptions {
  /** 主控所在仓库根（.orchestrator/、git remote、主仓 node_modules 都在这里） */
  repoRoot: string;
  worktreesRoot?: string;
  remote?: string;
  /** 临时导出目录的父目录，默认 os.tmpdir() */
  exportRoot?: string;
  /** 附加给子进程的环境变量（覆盖 process.env；测试用来改 PATH） */
  env?: NodeJS.ProcessEnv;
}

/**
 * Claude Code 的 Bash 工具单条前台命令默认 120 秒超时，过时自动转入后台，与“长命令前台跑完”冲突（Wave 2 出口 §9.2 第 1 条）。
 * 给 claude CLI 子进程补默认 / 上限超时（已设置的不覆盖，其他 CLI 不加）；提示词另要求长命令显式传超时。
 */
export const AGENT_SHELL_TIMEOUTS: Readonly<Record<string, string>> = { BASH_DEFAULT_TIMEOUT_MS: "1200000", BASH_MAX_TIMEOUT_MS: "3600000" };

export function withAgentShellTimeouts(cli: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (cli !== "claude") return env;
  const add: Record<string, string> = {};
  for (const [k, v] of Object.entries(AGENT_SHELL_TIMEOUTS)) if (env[k] === undefined || env[k] === "") add[k] = v;
  return Object.keys(add).length === 0 ? env : { ...env, ...add };
}

export class LocalRunner implements WorkerRunner {
  readonly name: string = "local";
  readonly repoRoot: string;
  readonly worktreesRoot: string;
  readonly remote: string;
  readonly exportRoot: string;
  readonly env: NodeJS.ProcessEnv;

  constructor(o: LocalRunnerOptions) {
    this.repoRoot = o.repoRoot;
    this.worktreesRoot = o.worktreesRoot ?? process.env["JENNY_ORCH_WORKTREES"] ?? DEFAULT_WORKTREES_ROOT;
    this.remote = o.remote ?? "origin";
    this.exportRoot = o.exportRoot ?? tmpdir();
    this.env = { ...process.env, ...(o.env ?? {}) };
  }

  /** 主仓 compiler/node_modules 软链进目录（目录里没有时）；.git/info/exclude 里登记，免得被当成未追踪文件 */
  protected linkNodeModules(dir: string, exclude: boolean): void {
    const src = join(this.repoRoot, "compiler", "node_modules");
    const dst = join(dir, "compiler", "node_modules");
    if (existsSync(src) && existsSync(join(dir, "compiler")) && !existsSync(dst)) {
      try { symlinkSync(src, dst, "dir"); } catch { /* 并发或权限：忽略 */ }
    }
    if (exclude) {
      const p = git(this.repoRoot, ["rev-parse", "--git-path", "info/exclude"]).out.trim();
      if (p !== "") {
        const abs = p.startsWith("/") ? p : join(this.repoRoot, p);
        mkdirSync(join(abs, ".."), { recursive: true });
        const cur = existsSync(abs) ? readFileSync(abs, "utf8") : "";
        if (!cur.split("\n").includes("/compiler/node_modules")) appendFileSync(abs, (cur === "" || cur.endsWith("\n") ? "" : "\n") + "/compiler/node_modules\n");
      }
    }
  }

  async prepareWorkspace(taskId: string, baseRef: string, opts: { resume?: boolean; batchId?: string } = {}): Promise<PrepareResult> {
    const root = this.repoRoot;
    const batchId = opts.batchId ?? "";
    const lockMsg = lockConflict(root, taskId, batchId);
    if (lockMsg !== null) throw new WorkspaceConflict(lockMsg);
    const branch = "orch/" + taskId;
    const wt = join(this.worktreesRoot, "orch-" + taskId);
    const listed = git(root, ["branch", "-a", "--list", "*" + taskId + "*"]).out.split("\n")
      .map((l) => l.replace(/^[*+]?\s+/, "").trim()).filter((l) => l !== "" && !l.includes(" -> "));
    const allowed = new Set([branch, "remotes/" + this.remote + "/" + branch]);
    const foreign = listed.filter((n) => !allowed.has(n));
    if (foreign.length > 0) throw new WorkspaceConflict("任务 " + taskId + " 已存在其他同任务分支：" + foreign.join("、") + "（防重复开工，请人工确认后处理）");
    const haveLocal = git(root, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).code === 0;
    const haveRemote = git(root, ["rev-parse", "--verify", "--quiet", "refs/remotes/" + this.remote + "/" + branch]).code === 0;
    if ((haveLocal || haveRemote) && opts.resume !== true) throw new WorkspaceConflict("分支 " + branch + " 已存在，但不是本编排器此前为这张单建的（防重复开工）");
    mkdirSync(this.worktreesRoot, { recursive: true });
    let reused = false;
    if (existsSync(wt)) {
      if (opts.resume !== true) throw new WorkspaceConflict("worktree 目录 " + wt + " 已存在，但不是本编排器此前为这张单建的");
      reused = true;
    } else if (haveLocal) {
      const r = git(root, ["worktree", "add", wt, branch]);
      if (r.code !== 0) throw new Error("git worktree add 失败：" + redact(r.err));
      reused = true;
    } else if (haveRemote) {
      const r = git(root, ["worktree", "add", "-b", branch, wt, this.remote + "/" + branch]);
      if (r.code !== 0) throw new Error("git worktree add 失败：" + redact(r.err));
      reused = true;
    } else {
      // --no-track：严禁把 orch/<TaskID> 的 upstream 绑到 origin/develop，防止 IDE / 手动 git push 误推到 develop
      const r = git(root, ["worktree", "add", "--no-track", "-b", branch, wt, baseRef]);
      if (r.code !== 0) throw new Error("git worktree add 失败：" + redact(r.err));
    }
    // 防御性清理：若既有工作分支此前错误追踪了基准分支（非 origin/orch/<id>），自动解绑 upstream
    const up = git(wt, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", branch + "@{u}"]);
    const ownRemote = this.remote + "/" + branch;
    if (up.code === 0 && up.out.trim() !== "" && up.out.trim() !== ownRemote) {
      git(wt, ["branch", "--unset-upstream", branch]);
    }
    this.linkNodeModules(wt, true);
    writeLock(root, taskId, { pid: process.pid, ts: new Date().toISOString(), batch: batchId, branch });
    return { worktreePath: wt, branch, reused };
  }

  async runCommand(cwd: string, cmd: string, timeoutSec: number): Promise<CommandResult> {
    const r = await capture("bash", ["-lc", cmd], { cwd, env: this.env, timeoutSec });
    return { code: r.code, stdout: redact(r.stdout), stderr: redact(r.stderr + (r.timedOut ? "\n[超时 " + timeoutSec + " 秒，已终止]" : "")) };
  }

  async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
    const env0 = opts.env === undefined ? this.env : { ...this.env, ...opts.env };
    const tag = opts.tag;
    const logDir = join(orchDir(this.repoRoot), "logs", tag?.batchId ?? "_untagged", tag?.taskId ?? "_untagged");
    mkdirSync(logDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = join(logDir, stamp + "_" + (tag?.stage ?? "RUN") + "_" + opts.cli);
    const rawLogPath = base + ".stdout.log";
    const bin = resolveBin(opts.cli, this.env);
    if (bin === null) {
      writeFileSync(rawLogPath, "");
      return { code: 127, rawLogPath, error: "找不到命令 " + opts.cli + "（PATH 与 ~/.local/bin 里都没有）" };
    }
    const inv = buildAgentInvocation(opts, bin);
    // 会话记录兜底只认本次调用开始之后的回执（留 2 秒余量给时钟取整）
    const startedMs = Date.now() - 2000;
    if (tag?.taskId !== undefined) clearTimeoutAction(this.repoRoot, tag.taskId);
    const pollFn = opts.pollTimeoutAction ?? (tag?.taskId !== undefined ? () => consumeTimeoutAction(this.repoRoot, tag.taskId) : undefined);
    const r = await capture(inv.bin, inv.args, {
      cwd: opts.cwd, env: withAgentShellTimeouts(opts.cli, env0), timeoutSec: opts.timeoutSec,
      ...(opts.timeoutGraceSec === undefined ? {} : { graceSec: opts.timeoutGraceSec }),
      ...(opts.onSoftTimeout === undefined ? {} : { onSoftTimeout: opts.onSoftTimeout }),
      ...(pollFn === undefined ? {} : { pollTimeoutAction: pollFn }),
      ...(opts.timeoutPollMs === undefined ? {} : { pollMs: opts.timeoutPollMs }),
    });
    if (tag?.taskId !== undefined) clearTimeoutAction(this.repoRoot, tag.taskId);
    writeFileSync(rawLogPath, redact(r.stdout));
    writeFileSync(base + ".stderr.log", redact(r.stderr));
    const parsed = parseAgentOutput(r.stdout, opts.cli);
    const sidForFallback = parsed.sessionId ?? opts.sessionId;
    if (parsed.receipt === undefined && !r.timedOut && opts.cli === "claude" && sidForFallback !== undefined) {
      // 会话记录在子进程的 HOME 下（与 claude 自身一致；测试可经 env.HOME 指向临时目录）
      const tp = claudeTranscriptPath(opts.cwd, sidForFallback, this.env["HOME"] ?? homedir());
      if (existsSync(tp)) {
        const fb = receiptFromTranscript(readFileSync(tp, "utf8"), startedMs);
        if (fb !== undefined) { parsed.receipt = fb; parsed.errors = []; }
      }
    }
    // 额度上限：只在既没有最终回执、也没有本次调用内的会话记录回执时认定（本次已交回执就照常收单，不再等待）
    const rateLimit = parsed.receipt === undefined && !r.timedOut ? detectRateLimit(r.stdout, r.stderr, opts.cli, new Date()) : undefined;
    if (parsed.receipt !== undefined) writeFileSync(base + ".receipt.json", redact(JSON.stringify(parsed.receipt, null, 2)) + "\n");
    const res: RunAgentResult = { code: r.code, rawLogPath };
    if (parsed.sessionId !== undefined) res.sessionId = parsed.sessionId;
    else if (opts.sessionId !== undefined) res.sessionId = opts.sessionId;
    if (parsed.telemetry !== undefined) res.telemetry = parsed.telemetry;
    if (r.timedOut) {
      res.timedOut = true;
      if (r.timedOutByUser === true) res.timedOutByUser = true;
      res.error = r.timedOutByUser === true
        ? "用户指令立即熔断；worktree、日志与会话已保留"
        : "超过 " + opts.timeoutSec + " 秒" + ((opts.timeoutGraceSec ?? 0) > 0 ? "（含宽限期 " + opts.timeoutGraceSec + " 秒无操作）" : "") + "被终止；worktree、日志与会话已保留";
      return res;
    }
    if (parsed.receipt !== undefined) res.receipt = parsed.receipt;
    else if (rateLimit !== undefined) { res.rateLimit = rateLimit; res.error = "额度上限：" + rateLimit.message; }
    else res.error = r.code !== 0 ? "进程退出码 " + r.code + "；" + parsed.errors.join("；") : "回执无效：" + parsed.errors.join("；");
    return res;
  }

  async exportArchive(cwd: string, commit: string): Promise<string> {
    const dir = mkdtempSync(join(this.exportRoot, "jenny_orch_export_"));
    const r = spawnSync("bash", ["-c", 'git -C "$0" archive "$1" | tar -x -C "$2"', cwd, commit, dir], { encoding: "utf8" });
    if (r.status !== 0) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error("git archive " + commit + " 失败：" + redact(r.stderr ?? ""));
    }
    this.linkNodeModules(dir, false);
    return dir;
  }

  async pushWorkBranch(cwd: string, branch: string): Promise<void> {
    const args = buildPushArgs(this.remote, branch);
    const r = git(cwd, args);
    if (r.code !== 0) throw new Error("推送 " + branch + " 失败（不 --force）：" + redact(r.err.trim()));
  }

  async cleanupWorkspace(worktreePath: string, branch: string): Promise<void> {
    assertWorkBranch(branch);
    const rm = git(this.repoRoot, ["worktree", "remove", "--force", worktreePath]);
    if (rm.code !== 0) {
      rmSync(worktreePath, { recursive: true, force: true });
      git(this.repoRoot, ["worktree", "prune"]);
    }
    git(this.repoRoot, ["branch", "-D", branch]);
    removeLock(this.repoRoot, branch.slice("orch/".length));
  }
}
