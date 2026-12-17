// ============================================================================
// gates —— 主控确定性门禁与事实计算（设计 §4.2、附录 A.3 #1）
//
// 绝不盲信 LLM 回执里的数字：PREFLIGHT 与 ACCEPTING 事实都由主控自己跑脚本、读退出码与输出。
// 所有命令经 WorkerRunner.runCommand 执行（V3 SshRunner 可原样复用）；git 操作在主控本机。
//   PREFLIGHT  preflight.ts（0 / 1 / 2 三种退出码）+ 全量 regress + --catalog
//              （批次开关 skip_regress 且改动全在回归中性路径内时不跑全量 regress；上一轮全绿的那棵树与当前树只差中性路径时复用其 42 项）
//   ACCEPTING  与最新基准对齐后的导出副本上：唯一一次全量回归（常规单 regress --full --fast，触及敏感入口自动升档 regress --full；PREFLIGHT 全绿结果可沿用时只补跑对应档位 E16x）、--catalog、
//              patch_census、impact_scan、新种子 fuzz、probes_script、
//              formal_check（PREFLIGHT 第 9 项同提交结果直接复用；否则改动触及 formal/ 时才在导出副本跑一次）
// ============================================================================

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isImpactNeutralPath, isImpactNeutralPathWith, isRegressNeutralPath, isRegressNeutralPathWith, matchesAffectingPath } from "../lib/neutral_paths.ts";
import { formalModeFor, git, impactCacheArgs, parsePredict, type Predict } from "../preflight.ts";
import { checkStdDesignChange, checkStdFactoryTaskScope } from "./accept_rules.ts";
import { formatBlindTestFailureSummary, mergeAiJsonDiagnostics, validateBlueprintFile } from "./context_packer.ts";
import { formatDurationMs, formatLocalTime } from "./plan_sync.ts";
import { readTaskAttempts, summarizeCoderMetrics, type CoderMetricsSummary } from "./std_telemetry.ts";
import { isFormalItemState, isPreflightFormalSummary, isPreflightImpactSummary, type BlueprintMode, type FormalItemState, type PreflightFormalSummary, type PreflightImpactSummary, type PreflightRegressSummary, type TaskSpec, type WorkerRunner } from "./types.ts";

export const BOT_IDENT = ["-c", "user.name=Jenny Orchestrator", "-c", "user.email=orchestrator@jenny.invalid"] as const;

/** 受影响目录：改动触到这些路径才跑 impact_scan / fuzz */
const IMPACT_DIRS = ["compiler/src/", "library/", "docs/design/specs/"];
const FUZZ_DIRS = ["compiler/src/", "compiler/runtime/", "library/"];
/** 触及 GC / 故障拆除 / 运行时 / 降级层或 fuzz 自身时，`auto` 模式下自动加跑 `--gc-fault` 选开档（单一真值源） */
export const GC_FAULT_FUZZ_PATHS = [
  "compiler/runtime/",
  "compiler/src/backend/lower/",
  "compiler/src/backend/js/",
  "compiler/tools/fuzz.ts",
] as const;
export const DEFAULT_GC_FAULT_FUZZ_N = 1000;

export function shouldRunGcFaultFuzz(
  changed: readonly string[],
  mode: "auto" | "on" | "off" = "auto",
): { readonly run: boolean; readonly reason: string; readonly matched: readonly string[] } {
  if (mode === "off") return { run: false, reason: "批次配置 fuzz_gc_fault=off", matched: [] };
  const gcMatched = changed.filter((f) => GC_FAULT_FUZZ_PATHS.some((p) => matchesAffectingPath(f, p)));
  if (mode === "on") {
    const anyFuzz = changed.filter((f) => FUZZ_DIRS.some((d) => f.startsWith(d)) || GC_FAULT_FUZZ_PATHS.some((p) => matchesAffectingPath(f, p)));
    if (anyFuzz.length > 0) return { run: true, reason: "批次配置 fuzz_gc_fault=on", matched: anyFuzz };
    return { run: false, reason: "改动未触及 compiler/src、compiler/runtime、library 或 fuzz.ts", matched: [] };
  }
  if (gcMatched.length > 0) return { run: true, reason: "改动触及 GC/故障敏感路径", matched: gcMatched };
  return { run: false, reason: "改动未触及 GC/故障敏感路径（compiler/runtime、backend/lower、backend/js、fuzz.ts）", matched: [] };
}

export function shq(s: string): string {
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

export interface GateEnv {
  readonly runner: WorkerRunner;
  /** 主控仓库根（git、主仓 .git 都在这里） */
  readonly repoRoot: string;
  readonly log?: (s: string) => void;
  /** 分步计时的收集表（主控每条命令 / 导出各记一条）；不给时各门禁自建，只用于日志汇总 */
  readonly timings?: GateTiming[];
  /** 回归测试耗时明细日志文件绝对路径（如 .orchestrator/logs/<batchId>/regress_timings.log）；提供时每次实跑/复用/跳过回归均追加记录 */
  readonly regressLogPath?: string;
  /** 写入回归耗时日志时的阶段标签（如 VERIFY / PREFLIGHT / ACCEPTING） */
  readonly stageLabel?: string;
}

// ---------------------------------------------------------------------------
// 主控分步计时（T-20261130-orch-step-timing）：每条命令开始时把命令行与目录写进运行日志，结束写退出码与耗时
// ---------------------------------------------------------------------------

export interface GateTiming { readonly label: string; readonly cmd: string; readonly code: number | null; readonly ms: number }
type CmdResult = Awaited<ReturnType<WorkerRunner["runCommand"]>>;
type TimedEnv = GateEnv & { readonly timings: GateTiming[] };

const withTimings = (env: GateEnv): TimedEnv => (env.timings !== undefined ? (env as TimedEnv) : { ...env, timings: [] });
const errLine = (e: unknown): string => String((e as Error)?.message ?? e).split("\n")[0] ?? "";

async function timedCmd(env: TimedEnv, label: string, cwd: string, cmd: string, timeoutSec: number): Promise<CmdResult> {
  env.log?.("▶ " + label + "：" + cmd + "（目录 " + cwd + "）");
  const t0 = Date.now();
  try {
    const r = await env.runner.runCommand(cwd, cmd, timeoutSec);
    const ms = Date.now() - t0;
    env.timings.push({ label, cmd, code: r.code, ms });
    env.log?.((r.code === 0 ? "✔ " : "✘ ") + label + "：退出码 " + r.code + " · 耗时 " + formatDurationMs(ms));
    return r;
  } catch (e) {
    const ms = Date.now() - t0;
    env.timings.push({ label, cmd, code: null, ms });
    env.log?.("✘ " + label + "：异常（" + errLine(e) + "） · 耗时 " + formatDurationMs(ms));
    throw e;
  }
}

/** 非命令的耗时步骤（git archive 导出副本等） */
async function timedStep<T>(env: TimedEnv, label: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    const v = await fn();
    const ms = Date.now() - t0;
    env.timings.push({ label, cmd: "", code: 0, ms });
    env.log?.("✔ " + label + " · 耗时 " + formatDurationMs(ms));
    return v;
  } catch (e) {
    const ms = Date.now() - t0;
    env.timings.push({ label, cmd: "", code: null, ms });
    env.log?.("✘ " + label + "：异常（" + errLine(e) + "） · 耗时 " + formatDurationMs(ms));
    throw e;
  }
}

/** 按执行顺序列出各步耗时并给合计：`preflight 3m5s · regress 4m1s；合计 7m6s`；空表返回空串 */
export function renderTimings(ts: readonly GateTiming[]): string {
  if (ts.length === 0) return "";
  return ts.map((x) => x.label + " " + formatDurationMs(x.ms)).join(" · ") + "；合计 " + formatDurationMs(ts.reduce((s, x) => s + x.ms, 0));
}

/** regress 输出表格里最慢的 n 项（按耗时降序，保留表格里的秒数原文）；没有表格行返回空串 */
export function slowestRegressSuites(stdout: string, n = 5): string {
  const rows: { id: string; name: string; secs: number; text: string }[] = [];
  for (const line of stdout.split("\n")) {
    const m = /^\|\s*(E\d+[a-z]*)\s*\|\s*([^|]+?)\s*\|\s*[^|]*\|\s*(\d+(?:\.\d+)?)s\s*\|/.exec(line);
    if (m !== null) rows.push({ id: m[1]!, name: m[2]!, secs: Number(m[3]), text: m[3]! + "s" });
  }
  return rows.sort((a, b) => b.secs - a.secs).slice(0, n).map((r) => r.id + " " + r.name + " " + r.text).join(" · ");
}

/** preflight --json 报告 checks[].durationMs → `9 formal 1m35s · 1 四大真值源零漂移 12s`（按耗时降序，缺计时的项跳过）；读不到返回空串 */
export function preflightItemTimes(report: unknown): string {
  if (typeof report !== "object" || report === null) return "";
  const checks = (report as Record<string, unknown>)["checks"];
  if (!Array.isArray(checks)) return "";
  const rows: { id: unknown; name: unknown; ms: number }[] = [];
  for (const c of checks as unknown[]) {
    if (typeof c !== "object" || c === null) continue;
    const o = c as Record<string, unknown>;
    if (typeof o["durationMs"] === "number" && Number.isFinite(o["durationMs"])) rows.push({ id: o["id"], name: o["name"], ms: o["durationMs"] as number });
  }
  return rows.sort((a, b) => b.ms - a.ms).map((r) => String(r.id) + " " + String(r.name) + " " + formatDurationMs(r.ms)).join(" · ");
}

/** 从 regress.ts 标准输出提取完整分项耗时表与汇总行（保留全部 E1–E47 / E16x 表格行及总耗时行） */
export function extractRegressTimingBody(stdout: string): string {
  const out: string[] = [];
  for (const raw of stdout.split("\n")) {
    const line = raw.trimEnd();
    if (/^\|\s*(?:#|:-+|E\d+[a-z]*)\s*\|/.test(line) || /\d+\s*\/\s*\d+\s*项通过/.test(line) || /总耗时\s+\d/.test(line)) {
      out.push(line);
    }
  }
  return out.join("\n");
}

/** 将一次回归测试（实跑 / 复用 / 跳过）的耗时结果追加到批次回归耗时日志文件，便于用户直接查看 */
export function appendRegressTimingLog(
  env: GateEnv,
  entry: {
    readonly taskId: string;
    readonly commit: string;
    readonly mode: string;
    readonly code: number | null;
    readonly ms: number;
    readonly stdout?: string;
    readonly note?: string;
  },
): void {
  const p = env.regressLogPath;
  if (p === undefined || p === "") return;
  try {
    mkdirSync(dirname(p), { recursive: true });
    const stage = env.stageLabel ?? "GATE";
    const sha = entry.commit === "" ? "—" : entry.commit.slice(0, 8);
    const codeText = entry.code === null ? "异常" : String(entry.code);
    const lines: string[] = [
      "================================================================================",
      `[${formatLocalTime(new Date().toISOString())}] ${entry.taskId} | ${stage} | ${sha} | ${entry.mode} | 退出码 ${codeText} | 墙钟 ${formatDurationMs(entry.ms)}`,
    ];
    if (entry.note !== undefined && entry.note !== "") lines.push(entry.note);
    if (entry.stdout !== undefined && entry.stdout !== "") {
      const slow = slowestRegressSuites(entry.stdout);
      if (slow !== "") lines.push("最慢 5 项：" + slow);
      const body = extractRegressTimingBody(entry.stdout);
      if (body !== "") {
        lines.push("--------------------------------------------------------------------------------");
        lines.push(body);
      }
    }
    lines.push("");
    appendFileSync(p, lines.join("\n") + "\n", "utf8");
    const rel = relative(env.repoRoot, p);
    env.log?.("↳ 回归耗时明细：" + (rel !== "" && !rel.startsWith("..") ? rel : p));
  } catch { /* 写日志失败不阻断门禁 */ }
}

const tail = (s: string, n = 40): string => {
  const ls = s.trim().split("\n");
  return ls.slice(-n).join("\n");
};

// ---------------------------------------------------------------------------
// 回归开关 skip_regress（T-20261130-skip-regress-switch）：纯文档任务不跑主控回归；改动触及回归输入时失败关闭、照常全量
// ---------------------------------------------------------------------------

// 回归与 impact 中性路径判据（单一真值源在 tools/lib/neutral_paths.ts，原样再导出保持兼容）
export { isImpactNeutralPath, isImpactNeutralPathWith, isRegressNeutralPath, isRegressNeutralPathWith };

/** skip_regress 打开时的判定：改动非空且全部中性才跳过；否则返回触及回归输入的文件（失败关闭） */
export function regressSkipDecision(requested: boolean, changed: readonly string[], affectingPaths?: readonly string[]): { skip: boolean; blocking: string[] } {
  if (!requested) return { skip: false, blocking: [] };
  const blocking = changed.filter((f) => !isRegressNeutralPathWith(f, affectingPaths));
  return { skip: blocking.length === 0 && changed.length > 0, blocking };
}

/**
 * 回归结果能否沿用到另一棵树（T-20261130-regress-reuse-docs）：两棵树的差异全在回归中性路径内（空差异即同一棵树）。
 * 判据只看树内容：regress 只读工作树文件，所以其间有合并提交也无妨；改名按“删旧加新”两条路径分别判定。git 出错时失败关闭。
 */
export function regressReusable(wt: string, fromCommit: string, toCommit: string, affectingPaths?: readonly string[]): { ok: boolean; files: string[] } {
  const d = git(wt, ["diff", "--name-only", "--no-renames", fromCommit, toCommit]);
  if (d.code !== 0) return { ok: false, files: [] };
  const files = d.out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  return { ok: files.every((f) => isRegressNeutralPathWith(f, affectingPaths)), files };
}

/** regress_only 配置时的失败关闭判定：改动非空且全部中性才走定向回归；否则返回触及回归输入的文件并回退全量 */
export function regressOnlyDecision(
  only: readonly string[] | undefined,
  changed: readonly string[],
  affectingPaths?: readonly string[],
): { active: boolean; suites: string[]; blocking: string[] } {
  if (only === undefined || only.length === 0) return { active: false, suites: [], blocking: [] };
  const blocking = changed.filter((f) => !isRegressNeutralPathWith(f, affectingPaths));
  return { active: blocking.length === 0 && changed.length > 0, suites: [...only], blocking };
}

/** 开关失效说明（日志与事实块共用） */
export function regressSwitchVoidText(blocking: readonly string[]): string {
  return "skip_regress 已打开，但改动触及回归输入（" + blocking.length + " 个：" + blocking.slice(0, 5).join("、") + (blocking.length > 5 ? "…" : "") + "），照常跑全量";
}

/** regress_only 开关失效说明（日志与事实块共用） */
export function regressOnlySwitchVoidText(only: readonly string[], blocking: readonly string[]): string {
  return "regress_only（" + only.join(",") + "）已配置，但改动触及回归输入（" + blocking.length + " 个：" + blocking.slice(0, 5).join("、") + (blocking.length > 5 ? "…" : "") + "），照常跑全量";
}

const regressSummary = (out: string): { ok: boolean; text: string } => {
  const m = /(\d+)\s*\/\s*(\d+)\s*项通过/.exec(out);
  return m === null ? { ok: false, text: "（输出里没有“N / M 项通过”汇总行）" } : { ok: m[1] === m[2] && Number(m[2]) > 0, text: m[1] + "/" + m[2] };
};

// ---------------------------------------------------------------------------
// PREFLIGHT
// ---------------------------------------------------------------------------

/** 改动触及这些敏感入口时，单次验收自动升档跑 `--full`（5 遍进程内 + CLI 壳 16 条抽检）；其余常规单走 `--full --fast`（2 遍进程内 + CLI 壳 16 条抽检） */
export const E16X_FULL_TRIGGERS: readonly string[] = [
  "compiler/src/jenny.ts",
  "compiler/src/jenny_cli.ts",
  "compiler/src/check_file.ts",
  "compiler/src/state_reset.ts",
  "compiler/tools/spec_corpus.ts",
  "compiler/tools/regress.ts",
  "compiler/tools/corpus_bundle.ts",
  "compiler/tools/corpus_bundle_lib.ts",
  "compiler/tools/state_scan.ts",
  "compiler/tools/state_guard.ts",
];

export function needsFullCrossCheck(changedFiles: readonly string[]): boolean {
  return changedFiles.some((f) => E16X_FULL_TRIGGERS.includes(f));
}

export interface PreflightGateResult {
  /** pass 全过；impact2 退出码 2（impact_scan 超出预测，直接进决策门）；fail 机械失败（可带日志回实施方重试） */
  outcome: "pass" | "impact2" | "fail";
  preflightCode: number;
  regress?: string;
  catalogOk?: boolean;
  /** 失败时给实施方 / 决策单看的日志尾部 */
  tail: string;
  /** preflight 第 9 项 formal_check 摘要（连同报告 head）；报告缺失或字段不符时没有 */
  formal?: PreflightFormalSummary;
  /** preflight 第 6 项 impact_scan 摘要（仅 pass 且 0 预测外变化时才落盘）；供 ACCEPTING 同提交复用 */
  impact?: PreflightImpactSummary;
  /** 全量 regress 全绿时的分项结果与实测 HEAD，供 ACCEPTING 同一棵树复用 */
  regressCache?: PreflightRegressSummary;
  /** 按批次开关 skip_regress 跳过了全量 regress */
  regressSkipped?: boolean;
  /** 按批次开关 regress_only 执行了定向回归套组（如 ["E19","E37","E43","E48"]） */
  regressOnly?: readonly string[];
  /** 复用了上一轮在哪个提交上实测的全绿 42 项（其后改动都在回归中性路径内） */
  regressReusedFrom?: string;
  /** skip_regress / regress_only 打开但改动触及回归输入、开关失效时的说明 */
  regressSwitchVoid?: string;
  /** 从 preflight --json 报告抽取的关键实测行（patch_census 合计、impact_scan 可比文件数、formal_check 结论），供 verify 回传实施线写日志 */
  preflightSummary?: string;
}

/** 从 preflight --json 报告提取关键实测摘要行（第 6 / 8 / 9 项），供 verify 回传给实施线 */
function summarizePreflightReport(report: unknown): string {
  if (typeof report !== "object" || report === null || Array.isArray(report)) return "";
  const checks = (report as Record<string, unknown>)["checks"];
  if (!Array.isArray(checks)) return "";
  const lines: string[] = [];
  for (const raw of checks) {
    if (typeof raw !== "object" || raw === null) continue;
    const c = raw as Record<string, unknown>;
    const id = c["id"];
    const name = typeof c["name"] === "string" ? c["name"] : "";
    const status = typeof c["status"] === "string" ? c["status"] : "";
    const cLines = Array.isArray(c["lines"]) ? (c["lines"] as unknown[]).filter((s): s is string => typeof s === "string") : [];
    if (id === 6 || id === 8 || id === 9) {
      const pick = id === 8
        ? cLines.find((l) => l.startsWith("实测输出")) ?? cLines[0] ?? status
        : cLines[0] ?? status;
      lines.push(`  - [${status.toUpperCase()}] ${id} ${name}：${pick}`);
    }
  }
  return lines.join("\n");
}

/** 读 preflight --json 报告的第 6 项 impact_scan 摘要；仅第 6 项 pass 且 unexpected 为空、head/mergeBase 均为 40 位哈希时返回摘要（失败关闭） */
export function readPreflightImpact(report: unknown): PreflightImpactSummary | null {
  if (typeof report !== "object" || report === null || Array.isArray(report)) return null;
  const r = report as Record<string, unknown>;
  const checks = r["checks"];
  if (!Array.isArray(checks)) return null;
  const c6 = (checks as unknown[]).find((x) => typeof x === "object" && x !== null && (x as Record<string, unknown>)["id"] === 6) as Record<string, unknown> | undefined;
  if (c6 === undefined || c6["status"] !== "pass") return null;
  const imp = r["impact"];
  if (typeof imp !== "object" || imp === null || Array.isArray(imp)) return null;
  const io = imp as Record<string, unknown>;
  const lines = Array.isArray(c6["lines"]) ? (c6["lines"] as unknown[]).filter((s): s is string => typeof s === "string") : [];
  const srcLine = lines.find((l) => l.startsWith("预测清单来自 ") || l.startsWith("未提供预测清单"));
  const predictSource = srcLine === undefined ? "PREFLIGHT 实测" : srcLine.startsWith("预测清单来自 ") ? srcLine.slice("预测清单来自 ".length) : "无预测清单（按全空比对）";
  const cand = { headCommit: r["head"], mergeBase: r["mergeBase"], compared: io["compared"], unexpected: io["unexpected"], predictSource };
  if (!isPreflightImpactSummary(cand) || cand.unexpected.length > 0) return null;
  return { headCommit: cand.headCommit, mergeBase: cand.mergeBase, compared: cand.compared, unexpected: [...cand.unexpected], predictSource: cand.predictSource };
}

/** 读 preflight --json 报告的顶层 head 与 formal（第 9 项摘要）；任何缺失或类型不符都返回 null */
export function readPreflightFormal(report: unknown): PreflightFormalSummary | null {
  if (typeof report !== "object" || report === null || Array.isArray(report)) return null;
  const r = report as Record<string, unknown>;
  const f = r["formal"];
  if (typeof f !== "object" || f === null || Array.isArray(f)) return null;
  const fo = f as Record<string, unknown>;
  const checks = Array.isArray(fo["checks"]) ? (fo["checks"] as unknown[]).map((c) => {
    const co = (typeof c === "object" && c !== null ? c : {}) as Record<string, unknown>;
    return { id: co["id"], status: co["status"] };
  }) : fo["checks"];
  const cand = { headCommit: r["head"], mode: fo["mode"], status: fo["status"], checks, envMissing: fo["envMissing"] };
  return isPreflightFormalSummary(cand) ? { headCommit: cand.headCommit, mode: cand.mode, status: cand.status, checks: cand.checks.map((c) => ({ id: c.id, status: c.status })), envMissing: [...cand.envMissing] } : null;
}

function readJsonFile(p: string): unknown {
  if (!existsSync(p)) return undefined;
  try { return JSON.parse(readFileSync(p, "utf8")) as unknown; } catch { return undefined; }
}

/** 查工作区是否有未提交改动或未忽略的未追踪文件（排除 jenny.code-workspace 与 .orchestrator/；git 失败时失败关闭） */
export function listWorktreeDirty(wt: string): string[] {
  const st = git(wt, ["status", "--porcelain"]);
  if (st.code !== 0) return ["（git status 失败：" + st.err.trim() + "）"];
  return st.out.split("\n").filter((l) => l.trim() !== "").filter((l) => {
    const p = l.slice(3);
    return p !== "jenny.code-workspace" && !p.startsWith(".orchestrator/");
  });
}

/** 检查自检开始时的被测提交 headBefore 是否在执行期间发生漂移或产生未提交脏改动；有变化时返回失败关闭说明 */
function checkWorktreeDrift(wt: string, headBefore: string): string | null {
  if (!/^[0-9a-f]{40}$/.test(headBefore)) {
    return "自检期间无法解析起始 HEAD（非 40 位提交号），本次结果作废，不入账。";
  }
  const headAfter = git(wt, ["rev-parse", "HEAD"]).out.trim();
  const dirtyAfter = listWorktreeDirty(wt);
  if (headAfter !== headBefore || dirtyAfter.length > 0) {
    const reasons: string[] = [];
    if (headAfter !== headBefore) reasons.push("HEAD 从 " + headBefore.slice(0, 8) + " 变为 " + (headAfter === "" ? "<空>" : headAfter.slice(0, 8)));
    if (dirtyAfter.length > 0) reasons.push("工作区出现 " + dirtyAfter.length + " 处未提交改动：" + dirtyAfter.slice(0, 5).join("；"));
    return "自检期间工作区或 HEAD 发生变化（" + reasons.join("；") + "），本次结果作废且不入账；请保持工作区静止后重试。";
  }
  return null;
}

export async function runPreflightGate(env0: GateEnv, o: {
  worktree: string;
  taskId: string;
  baseRef: string;
  timeoutSec?: number;
  skipRegress?: boolean;
  /** 定向回归项号列表（与 skipRegress 互斥；改动触及回归影响路径时失败关闭回退全量） */
  regressOnly?: readonly string[];
  /** 跳过 preflight 第 2 项三件套闭环核对（供实施期 verify 在写日志/交接单前跑代码门禁） */
  skipClosure?: boolean;
  /** batch.json 配置的影响测试路径白名单（未配时走默认规则） */
  affectingPaths?: readonly string[];
  previousRegress?: PreflightRegressSummary;
  previousFormal?: PreflightFormalSummary;
}): Promise<PreflightGateResult> {
  const env = withTimings(env0);
  let sw: { skip: boolean; blocking: string[] } = { skip: false, blocking: [] };
  let onlySw: { active: boolean; suites: string[]; blocking: string[] } = { active: false, suites: [], blocking: [] };
  let changedCount = 0;
  let voidText: string | undefined;
  const wantOnly = o.skipRegress !== true && o.regressOnly !== undefined && o.regressOnly.length > 0;
  if (o.skipRegress === true || wantOnly) {
    const mb = git(o.worktree, ["merge-base", o.baseRef, "HEAD"]).out.trim();
    const changed = mb === "" ? [] : git(o.worktree, ["diff", "--name-only", "--no-renames", mb, "HEAD"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
    changedCount = changed.length;
    const effectiveChanged = mb === "" ? ["（找不到 merge-base）"] : changed;
    if (o.skipRegress === true) {
      sw = regressSkipDecision(true, effectiveChanged, o.affectingPaths);
      if (!sw.skip) {
        voidText = regressSwitchVoidText(sw.blocking.length > 0 ? sw.blocking : ["（改动为空）"]);
        env.log?.("⚠ " + voidText);
      }
    } else if (wantOnly) {
      onlySw = regressOnlyDecision(o.regressOnly, effectiveChanged, o.affectingPaths);
      if (!onlySw.active) {
        voidText = regressOnlySwitchVoidText(o.regressOnly!, onlySw.blocking.length > 0 ? onlySw.blocking : ["（改动为空）"]);
        env.log?.("⚠ " + voidText);
      }
    }
  }
  const voidNote = voidText === undefined ? {} : { regressSwitchVoid: voidText };
  const t = o.timeoutSec ?? 1800;
  const headBefore = git(o.worktree, ["rev-parse", "HEAD"]).out.trim();
  const prevFormal = o.previousFormal;
  const canReuseFormal = prevFormal !== undefined && prevFormal.status === "pass" &&
    /^[0-9a-f]{40}$/.test(headBefore) && formalCacheUsable(o.worktree, prevFormal.headCommit, headBefore, o.affectingPaths);
  const report = join(mkdtempSync(join(tmpdir(), "jenny_orch_pf_")), "preflight.json");
  try {
    const pfCmd = "node tools/preflight.ts --task " + shq(o.taskId) + " --base " + shq(o.baseRef) +
      (o.skipClosure === true ? " --skip-closure" : "") +
      (canReuseFormal ? " --skip-formal" : "") +
      " --json " + shq(report);
    const pf = await timedCmd(env, "preflight", o.worktree, pfCmd, t);
    const pfOut = pf.stdout + (pf.stderr === "" ? "" : "\n" + pf.stderr);
    // 第 9 项摘要：退出码 0 / 1 / 2 都尽量读（报告在 finally 里随临时目录删除）；复用通过缓存时保留原实测摘要
    const pfReport = readJsonFile(report);
    const items = preflightItemTimes(pfReport);
    if (items !== "") env.log?.("↳ preflight 分项耗时：" + items);
    const pfSummaryText = summarizePreflightReport(pfReport);
    const pfs = pfSummaryText === "" ? {} : { preflightSummary: pfSummaryText };
    let formal: PreflightFormalSummary | null;
    if (canReuseFormal && prevFormal !== undefined) {
      env.log?.("♻ formal_check：复用 " + prevFormal.headCommit.slice(0, 8) + " 的通过结果（其后改动均为中性文档）");
      formal = { ...prevFormal, checks: prevFormal.checks.map((c) => ({ ...c })), envMissing: [...prevFormal.envMissing] };
    } else {
      formal = readPreflightFormal(pfReport);
    }
    const fm = formal === null ? {} : { formal };
    const impact = pf.code === 0 ? readPreflightImpact(pfReport) : null;
    const im = impact === null ? {} : { impact };
    if (pf.code === 2) {
      const drift = checkWorktreeDrift(o.worktree, headBefore);
      if (drift !== null) return { outcome: "fail", preflightCode: 2, tail: drift, ...voidNote };
      // 第 6 项 impact_scan 预测外变化列表置顶输出，避免被后续第 8 项 patch_census 长表冲出末尾 60 行
      const impObj = pfReport !== null && typeof pfReport === "object" && !Array.isArray(pfReport)
        ? (pfReport as Record<string, unknown>)["impact"]
        : null;
      const unexpectedList = impObj !== null && typeof impObj === "object" && !Array.isArray(impObj) &&
        Array.isArray((impObj as Record<string, unknown>)["unexpected"])
        ? ((impObj as Record<string, unknown>)["unexpected"] as unknown[]).filter((x): x is string => typeof x === "string")
        : [];
      const impactHead = unexpectedList.length > 0
        ? [
            `[第 6 项 impact_scan 预测外变化共 ${unexpectedList.length} 处（已置顶防截断）]`,
            ...unexpectedList.slice(0, 60).map((l) => "  " + l),
            ...(unexpectedList.length > 60 ? [`  ……其余 ${unexpectedList.length - 60} 处`] : []),
            "--- preflight 尾部 ---",
          ].join("\n") + "\n"
        : "";
      return { outcome: "impact2", preflightCode: 2, tail: impactHead + tail(pfOut, unexpectedList.length > 0 ? 25 : 60), ...fm, ...pfs, ...voidNote };
    }
    if (pf.code !== 0) {
      const drift = checkWorktreeDrift(o.worktree, headBefore);
      if (drift !== null) return { outcome: "fail", preflightCode: pf.code, tail: drift, ...voidNote };
      return { outcome: "fail", preflightCode: pf.code, tail: tail(pfOut, 60), ...fm, ...pfs, ...voidNote };
    }
    if (sw.skip) {
      env.log?.("⏭ regress：按批次开关 skip_regress 跳过（改动 " + changedCount + " 个文件都不在回归输入范围）");
      appendRegressTimingLog(env, { taskId: o.taskId, commit: headBefore, mode: "skip_regress", code: 0, ms: 0, note: "⏭ 改动 " + changedCount + " 个文件均为回归中性路径，跳过全量 regress" });
      const cat0 = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
      const drift0 = checkWorktreeDrift(o.worktree, headBefore);
      if (drift0 !== null) return { outcome: "fail", preflightCode: 0, regress: "跳过（skip_regress）", tail: drift0, ...voidNote };
      if (cat0.code !== 0) return { outcome: "fail", preflightCode: 0, regress: "跳过（skip_regress）", catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(cat0.stdout + "\n" + cat0.stderr, 30), ...fm, ...im, ...pfs };
      return { outcome: "pass", preflightCode: 0, regress: "跳过（skip_regress）", catalogOk: true, tail: "", regressSkipped: true, ...fm, ...im, ...pfs };
    }
    if (onlySw.active) {
      const onlyArg = onlySw.suites.join(",");
      env.log?.("🎯 regress：按批次开关 regress_only 定向运行 --only " + onlyArg + "（改动 " + changedCount + " 个文件均未触及回归影响路径）");
      const rgOnly = await timedCmd(env, "regress --only " + onlyArg, join(o.worktree, "compiler"), "node tools/regress.ts --only " + shq(onlyArg), t);
      const rgOnlyMs = env.timings[env.timings.length - 1]?.ms ?? 0;
      const rsOnly = regressSummary(rgOnly.stdout);
      const onlyLabel = rsOnly.text + "（--only " + onlyArg + "）";
      appendRegressTimingLog(env, { taskId: o.taskId, commit: headBefore, mode: "node tools/regress.ts --only " + onlyArg, code: rgOnly.code, ms: rgOnlyMs, stdout: rgOnly.stdout, note: "定向门禁汇总：" + rsOnly.text });
      const driftOnly = checkWorktreeDrift(o.worktree, headBefore);
      if (driftOnly !== null) return { outcome: "fail", preflightCode: 0, regress: onlyLabel, tail: driftOnly, ...voidNote };
      if (rgOnly.code !== 0 || !rsOnly.ok) return { outcome: "fail", preflightCode: 0, regress: onlyLabel, tail: "regress --only " + onlyArg + " 未全绿（退出码 " + rgOnly.code + "）：\n" + tail(rgOnly.stdout + "\n" + rgOnly.stderr, 50), ...fm, ...im, ...pfs };
      const catOnly = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
      const driftCatOnly = checkWorktreeDrift(o.worktree, headBefore);
      if (driftCatOnly !== null) return { outcome: "fail", preflightCode: 0, regress: onlyLabel, tail: driftCatOnly, ...voidNote };
      if (catOnly.code !== 0) return { outcome: "fail", preflightCode: 0, regress: onlyLabel, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(catOnly.stdout + "\n" + catOnly.stderr, 30), ...fm, ...im, ...pfs };
      // 定向回归不写入全量 regressCache，防止被后续全量阶段误复用
      return { outcome: "pass", preflightCode: 0, regress: onlyLabel, catalogOk: true, tail: "", regressOnly: onlySw.suites, ...fm, ...im, ...pfs };
    }
    // 上一轮全绿的 47 项能否沿用：那棵树与当前树之间只差回归中性路径（verify 后补写日志、返工只改文档、对齐基准只带来文档）
    const prev = o.previousRegress;
    if (prev !== undefined && prev.suites.length > 0 && prev.suites.every((s) => s.ok)) {
      const ru = regressReusable(o.worktree, prev.headCommit, headBefore, o.affectingPaths);
      if (ru.ok && /^[0-9a-f]{40}$/.test(headBefore)) {
        const short = prev.headCommit.slice(0, 8);
        env.log?.("♻ regress：复用 " + short + " 的全绿结果（其后改动 " + ru.files.length + " 个文件都不在回归输入范围）");
        appendRegressTimingLog(env, { taskId: o.taskId, commit: headBefore, mode: "regress（复用）", code: 0, ms: 0, note: "♻ 复用 " + short + " 的全绿结果（" + prev.summary + "；其后仅改 " + ru.files.length + " 个回归中性文件）" });
        const catR = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
        const text = prev.summary + "（复用 " + short + "）";
        const driftR = checkWorktreeDrift(o.worktree, headBefore);
        if (driftR !== null) return { outcome: "fail", preflightCode: 0, regress: text, tail: driftR, ...voidNote };
        if (catR.code !== 0) return { outcome: "fail", preflightCode: 0, regress: text, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(catR.stdout + "\n" + catR.stderr, 30), ...fm, ...im, ...pfs, ...voidNote };
        return { outcome: "pass", preflightCode: 0, regress: text, catalogOk: true, tail: "", regressReusedFrom: prev.headCommit, regressCache: { headCommit: prev.headCommit, summary: prev.summary, suites: prev.suites.map((s) => ({ ...s })) }, ...fm, ...im, ...pfs, ...voidNote };
      }
    }
    const rg = await timedCmd(env, "regress", join(o.worktree, "compiler"), "node tools/regress.ts --fail-fast", t);
    const rgMs = env.timings[env.timings.length - 1]?.ms ?? 0;
    const slow = slowestRegressSuites(rg.stdout);
    if (slow !== "") env.log?.("↳ regress 最慢 5 项：" + slow);
    const rs = regressSummary(rg.stdout);
    appendRegressTimingLog(env, { taskId: o.taskId, commit: headBefore, mode: "node tools/regress.ts --fail-fast", code: rg.code, ms: rgMs, stdout: rg.stdout, note: "汇总：" + rs.text });
    const driftRg = checkWorktreeDrift(o.worktree, headBefore);
    if (driftRg !== null) return { outcome: "fail", preflightCode: 0, regress: rs.text, tail: driftRg, ...voidNote };
    if (rg.code !== 0 || !rs.ok) return { outcome: "fail", preflightCode: 0, regress: rs.text, tail: "regress 未全绿（退出码 " + rg.code + "）：\n" + tail(rg.stdout + "\n" + rg.stderr, 50), ...fm, ...im, ...pfs, ...voidNote };
    const cat = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
    const driftCat = checkWorktreeDrift(o.worktree, headBefore);
    if (driftCat !== null) return { outcome: "fail", preflightCode: 0, regress: rs.text, tail: driftCat, ...voidNote };
    if (cat.code !== 0) return { outcome: "fail", preflightCode: 0, regress: rs.text, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(cat.stdout + "\n" + cat.stderr, 30), ...fm, ...im, ...pfs, ...voidNote };
    const suites = parseRegressSuites(rg.stdout);
    // 严格钉死在开始时的被测提交 headBefore，绝不把回归结束后漂移到的新 HEAD 记成全绿
    const rc = /^[0-9a-f]{40}$/.test(headBefore) && suites.length > 0 && suites.every((s) => s.ok) ? { regressCache: { headCommit: headBefore, summary: rs.text, suites } } : {};
    return { outcome: "pass", preflightCode: 0, regress: rs.text, catalogOk: true, tail: "", ...fm, ...im, ...rc, ...pfs, ...voidNote };
  } finally {
    rmSync(join(report, ".."), { recursive: true, force: true });
    if (env.timings.length > 0) env.log?.("分步耗时：" + renderTimings(env.timings));
  }
}

// ---------------------------------------------------------------------------
// ACCEPTING 第一阶段：主控先算事实
// ---------------------------------------------------------------------------

export interface RegressSuite { id: string; name: string; ok: boolean; detail: string }

/** 解析 regress 输出表格的逐项行：`| E18 | 参考执行运行时 | ✅ | 2.4s | 91 passed |` */
export function parseRegressSuites(stdout: string): RegressSuite[] {
  const out: RegressSuite[] = [];
  for (const line of stdout.split("\n")) {
    const m = /^\|\s*(E\d+[a-z]*)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*[^|]*\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (m === null) continue;
    out.push({ id: m[1]!, name: m[2]!, ok: m[3]!.includes("✅"), detail: m[4]! });
  }
  return out;
}

/** 从 fuzz --show 输出里取缺陷行与最小化程序（到统计尾部之前为止，限 120 行 / 6000 字）；没有缺陷返回空串 */
export function extractFuzzDefects(stdout: string): string {
  const lines = stdout.split("\n");
  const start = lines.findIndex((l) => l.startsWith("❌"));
  if (start < 0) return "";
  const stop = lines.findIndex((l, i) => i > start && /^(按内存规则拒绝码|未验证原因|逐算子|逐句柄算子|随机种子|变异后不可达|差分：)/.test(l));
  const block = lines.slice(start, stop < 0 ? undefined : stop).join("\n").replace(/\s+$/, "");
  const capped = block.split("\n").slice(0, 120).join("\n");
  return capped.length > 6000 ? capped.slice(0, 6000) + "\n…（已截断）" : capped;
}

export type RegressFullMode = "fast" | "full" | "only";

/** 档位展示文案：缺省或遇到旧缓存值 `"with-cli"` 一律映射为现行最高档 `regress --full` */
export function regressModeLabel(mode?: RegressFullMode | string): string {
  return mode === "only" ? "regress --only" : mode === "fast" ? "regress --full --fast" : "regress --full";
}

export interface FuzzFacts {
  ran: boolean;
  seed?: number;
  code?: number;
  memoryDefects?: number;
  typeDefects?: number;
  /** R5b：变异后不可达语句变多的变异体数（须为 0；fuzz.ts 据此也会非零退出） */
  deadIntroduced?: number;
  /** 有健全性缺陷时的缺陷行与最小化程序（fuzz --show 输出，截掉统计尾部） */
  defects?: string;
  /** 有健全性缺陷时主控在基线与待验两侧重放缺陷程序的分流结论（A-gate） */
  triage?: FuzzTriage;
  /** GC 审计缺陷数（fuzz 汇总行“审计缺陷 N。”；旧版 fuzz 无此行时缺省） */
  auditDefects?: number;
  /** 有 GC 审计缺陷时单独的基线重放分流结论（与健全性缺陷的 triage 互不影响） */
  auditTriage?: FuzzTriage;
  /** 未运行时的简短说明（用于 --gc-fault 选开档） */
  skipReason?: string;
}

export interface AcceptanceFacts {
  tip: string;
  mergeBase: string;
  changedFiles: string[];
  /** 导出副本路径（验收线的工作目录）；用完由调用方清理 */
  exportDir: string;
  /** 基线（merge-base）只读导出副本路径，供验收线对照判断缺陷是否本单引入（P16）；用完由调用方清理 */
  baseDir?: string;
  regressFull: { code: number; summary: string; /** 本次实际跑的档位（fast / full / only） */ mode?: RegressFullMode; /** 分项结果（验收线核对实施方报的单项数字用，免重跑） */ suites?: RegressSuite[]; /** 全量分项复用了 PREFLIGHT 哪个提交的实测（只补跑 E16x）；没有复用时缺省 */ reusedFrom?: string; /** 按批次开关 skip_regress 没跑 */ skipped?: boolean; /** 按批次开关 regress_only 定向跑的项号 */ onlySuites?: readonly string[] };
  catalog: { code: number };
  census: { ran: boolean; code?: number; total?: string };
  impact: { ran: boolean; code?: number; compared?: number; unexpected: string[]; predictSource?: string };
  fuzz: FuzzFacts;
  /** GC/故障注入选开档 `fuzz.ts --gc-fault` 事实（可选，兼容既有测试字面量） */
  gcFaultFuzz?: FuzzFacts;
  probes: { ran: boolean; script?: string; code?: number; tail?: string };
  /** formal_check（X1–X6）事实；computeAcceptanceFacts 一定会填，可选只为兼容字面量构造 */
  formal?: AcceptanceFormalFacts;
  /** 工具自身的问题（命令失败、输出无法解析） */
  notes: string[];
}

/** reused 复用 PREFLIGHT 同提交实测；ran 导出副本实跑；skipped 改动未触及 formal/ 触发路径 */
export interface AcceptanceFormalFacts {
  source: "reused" | "ran" | "skipped";
  mode: "skip" | "lean" | "tla" | "all";
  status: FormalItemState;
  headCommit?: string;
  code?: number;
  checks: { id: string; status: FormalItemState }[];
  envMissing: string[];
  tail?: string;
}

/**
 * 前序 formal_check（与树内容等价类）摘要能否用于目标提交 tip（T-20261206-orch-verify-and-cache）：
 * 只看两棵树的净差异——若全部差异路径均满足 isImpactNeutralPath（既不触及 formal/、compiler/、library/、
 * docs/design/specs/、docs/ledger/、docs/tests/ 子目录，也不含任何 .jn / .jni / .toml），则允许沿用（支持 verify 后补日志
 * 与仅带入中性文档的基准合并提交）；触及任意非中性文件或 git 出错一律失败关闭返回 false。
 */
export function formalCacheUsable(wt: string, headCommit: string, tip: string, affectingPaths?: readonly string[]): boolean {
  if (headCommit === tip) return true;
  const d = git(wt, ["diff", "--name-only", "--no-renames", headCommit, tip]);
  if (d.code !== 0) return false;
  const files = d.out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  return files.every((f) => isImpactNeutralPathWith(f, affectingPaths));
}

/**
 * PREFLIGHT 的 impact_scan 摘要能否用于验收对象 tip：
 * 除满足 formalCacheUsable（树内容等价）外，还要求本单任务日志 docs/log/tasks/<taskId>.md 未发生变动
 * （防止 impact-predict 代码块变动后绕过重新核对）。git 出错时失败关闭。
 */
export function impactCacheUsable(wt: string, headCommit: string, tip: string, taskId: string, affectingPaths?: readonly string[]): boolean {
  if (headCommit === tip) return true;
  const d = git(wt, ["diff", "--name-only", "--no-renames", headCommit, tip]);
  if (d.code !== 0) return false;
  const files = d.out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const taskLog = "docs/log/tasks/" + taskId + ".md";
  return files.every((f) => isImpactNeutralPathWith(f, affectingPaths) && f !== taskLog);
}

/** 在导出副本跑一次 formal_check（不抛异常；报告缺失或无法解析判 fail 并记 note） */
async function runFormalInExport(env: TimedEnv, exportDir: string, mode: "lean" | "tla" | "all", t: number, notes: string[]): Promise<AcceptanceFormalFacts> {
  const dir = mkdtempSync(join(tmpdir(), "jenny_orch_formal_"));
  try {
    const out = join(dir, "formal.json");
    const r = await timedCmd(env, "formal_check --mode " + mode, exportDir, "node tools/formal_check.ts check --mode " + mode + " --json " + shq(out), t);
    const facts: AcceptanceFormalFacts = { source: "ran", mode, status: r.code === 0 ? "pass" : "fail", code: r.code, checks: [], envMissing: [], tail: tail(r.stdout + (r.stderr === "" ? "" : "\n" + r.stderr), 12) };
    let why = "";
    if (!existsSync(out)) why = "formal_check 没有写出 --json 报告（退出码 " + r.code + "），按未通过处理";
    else {
      let rep: unknown;
      try { rep = JSON.parse(readFileSync(out, "utf8")) as unknown; } catch (e) { why = "formal_check --json 报告无法解析（" + String((e as Error).message).split("\n")[0] + "），按未通过处理"; }
      if (why === "") {
        const o = (typeof rep === "object" && rep !== null && !Array.isArray(rep) ? rep : {}) as Record<string, unknown>;
        const checks = o["checks"];
        const env0 = o["envMissing"];
        if (!Array.isArray(checks) || !checks.every((c: unknown) => typeof c === "object" && c !== null && typeof (c as Record<string, unknown>)["id"] === "string" && isFormalItemState((c as Record<string, unknown>)["status"])) ||
          !Array.isArray(env0) || !env0.every((x: unknown) => typeof x === "string")) why = "formal_check --json 报告字段无法解析（checks / envMissing 缺失或类型不符），按未通过处理";
        else {
          facts.checks = (checks as Record<string, unknown>[]).map((c) => ({ id: c["id"] as string, status: c["status"] as FormalItemState }));
          facts.envMissing = [...(env0 as string[])];
        }
      }
    }
    if (why !== "") { facts.status = "fail"; notes.push(why + "：" + (facts.tail === "" ? "无输出" : tail(facts.tail ?? "", 3))); }
    return facts;
  } catch (e) {
    notes.push("formal_check 调用意外出错（" + String((e as Error)?.message ?? e).split("\n")[0] + "），按未通过处理");
    return { source: "ran", mode, status: "fail", checks: [], envMissing: [] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 主控 fuzz 缺陷基线重放（T-20261127-orch-fuzz-baseline-replay，A-gate）
// ---------------------------------------------------------------------------

/** 重放脚本随编排器走：基线导出树里不一定有它；判定用 --tree 那棵树自己的检查器与参考执行 */
export const REPLAY_SCRIPT = fileURLToPath(new URL("./fuzz_replay.ts", import.meta.url));

/** baseline 基线既有（两侧都复现）；new 只在待验侧复现；unstable 待验侧不复现；error 重放失败（加载 / 抛异常 / 超时 / 缺结果） */
export type TriageClass = "baseline" | "new" | "unstable" | "error";

export interface FuzzTriageItem {
  id: string;
  kind: string;
  unit: string;
  desc: string;
  /** 最小化程序（清单里主文件的文本） */
  program: string;
  candidate: string;
  base: string;
  cls: TriageClass;
}

export interface FuzzTriage {
  /** all_baseline：全部缺陷两侧都复现（不返工，进验收线）；其余一律按“本单新引入”处理（失败关闭） */
  outcome: "all_baseline" | "not_all_baseline";
  items: FuzzTriageItem[];
  /** 不是 all_baseline 的原因（含重放失败原因）；all_baseline 时为空串 */
  reason: string;
}

export const TRIAGE_LABEL: Readonly<Record<TriageClass, string>> = { baseline: "基线既有", new: "本单新引入", unstable: "不稳定（待验侧不复现）", error: "重放失败" };

interface ReplayRow { id: string; verdict: string; cls: string | null; outcome: string; detail: string }
interface ReplaySide { ok: boolean; reason: string; rows: Map<string, ReplayRow> }

async function runReplay(env: TimedEnv, label: string, tree: string, manifest: string, out: string, timeoutSec: number, kinds: TriageKinds = "soundness"): Promise<ReplaySide> {
  const r = await timedCmd(env, label, tree, "node " + shq(REPLAY_SCRIPT) + " --tree " + shq(tree) + " --manifest " + shq(manifest) + (kinds === "audit" ? " --kinds audit" : "") + " --json " + shq(out), timeoutSec);
  const readRep = (): { ok?: unknown; reason?: unknown; results?: unknown } | null => {
    if (!existsSync(out)) return null;
    try { return JSON.parse(readFileSync(out, "utf8")) as { ok?: unknown; reason?: unknown; results?: unknown }; } catch { return null; }
  };
  const rep = readRep();
  if (r.code !== 0 || rep === null || rep.ok !== true || !Array.isArray(rep.results)) {
    const why = rep !== null && typeof rep.reason === "string" ? rep.reason : tail(r.stdout + "\n" + r.stderr, 3) || "无输出";
    return { ok: false, reason: "退出码 " + r.code + "：" + why, rows: new Map() };
  }
  const rows = new Map<string, ReplayRow>();
  for (const x of rep.results as ReplayRow[]) if (typeof x?.id === "string") rows.set(x.id, { id: x.id, verdict: String(x.verdict), cls: typeof x.cls === "string" ? x.cls : null, outcome: String(x.outcome), detail: String(x.detail) });
  return { ok: true, reason: "", rows };
}

const sideText = (s: ReplaySide, id: string): { verdict: string; cls: string | null; text: string } => {
  if (!s.ok) return { verdict: "error", cls: null, text: "重放失败（" + s.reason + "）" };
  const r = s.rows.get(id);
  if (r === undefined) return { verdict: "error", cls: null, text: "重放结果里没有这一条" };
  const word = r.verdict === "reproduced" ? "复现" : r.verdict === "not_reproduced" ? "未复现" : "出错";
  const d = r.detail.length > 240 ? r.detail.slice(0, 240) + "…" : r.detail;
  return { verdict: r.verdict, cls: r.cls, text: word + "（" + r.outcome + (d === "" ? "" : " · " + d) + "）" };
};

/**
 * 主控 fuzz 报健全性缺陷后，逐条在待验导出副本与 merge-base 基线副本上重放缺陷程序（不是同种子重跑：种子池随本单语料变化），
 * 判它们是否基线既有。失败关闭：清单缺失 / 条数不符 / 没有基线副本 / 任一侧重放失败或不稳定，都不给 all_baseline。
 * 本函数绝不抛异常（否则会中断整轮验收事实计算），意外异常一律按重放失败处理。
 */
/** soundness：清单 defects[]（内存 / 类型健全性缺陷）；audit：清单 auditDefects[]（GC 审计缺陷，程序未最小化，可来自被拒程序） */
export type TriageKinds = "soundness" | "audit";

interface TriageOpts { exportDir: string; baseDir: string; defectsDir: string; expected: { memory: number; type: number; audit?: number }; kinds?: TriageKinds; timeoutSec: number }

export async function triageFuzzDefects(
  env: GateEnv,
  o: TriageOpts,
): Promise<FuzzTriage> {
  try {
    return await triageInner(withTimings(env), o);
  } catch (e) {
    return { outcome: "not_all_baseline", items: [], reason: "基线重放意外出错（" + String((e as Error)?.message ?? e).split("\n")[0] + "），按本单新引入处理" };
  }
}

async function triageInner(
  env: TimedEnv,
  o: TriageOpts,
): Promise<FuzzTriage> {
  const kinds: TriageKinds = o.kinds ?? "soundness";
  const manifest = join(o.defectsDir, "defects.json");
  const notAll = (items: FuzzTriageItem[], reason: string): FuzzTriage => ({ outcome: "not_all_baseline", items, reason });
  if (!existsSync(manifest)) return notAll([], "fuzz 没有写出缺陷清单 defects.json（导出副本的 fuzz.ts 不支持 --out 清单），无法重放，按本单新引入处理");
  let entries: { id: string; kind: string; unit: string; desc: string; main: string; files: { name: string; text: string }[] }[];
  try {
    const m = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
    if (!Array.isArray(m["defects"])) throw new Error("缺 defects 数组");
    // 零审计缺陷时 fuzz 不写 auditDefects 字段：按空表处理，条数核对会判不符（失败关闭）
    const arr = kinds === "audit" ? (Array.isArray(m["auditDefects"]) ? m["auditDefects"] : []) : m["defects"];
    entries = (arr as Record<string, unknown>[]).map((x) => ({
      id: String(x["id"]), kind: String(x["kind"]), unit: String(x["unit"] ?? "?"), desc: String(x["desc"] ?? ""), main: String(x["main"] ?? ""),
      files: Array.isArray(x["files"]) ? (x["files"] as { name: string; text: string }[]) : [],
    }));
  } catch (e) {
    return notAll([], "缺陷清单 defects.json 无法解析（" + String((e as Error).message) + "），按本单新引入处理");
  }
  // 缺陷程序全文（多文件单元附兄弟文件），供验收线登记台账时直接引用（临时目录随后删除）
  const programOf = (e: (typeof entries)[number]): string => {
    const main = e.files.find((f) => f.name === e.main);
    const rest = e.files.filter((f) => f.name !== e.main);
    return (main?.text ?? "") + rest.map((f) => "\n// ---- 同单元文件 " + f.name + " ----\n" + f.text).join("");
  };
  const blank = (cls: TriageClass, cand: string, base: string) => entries.map((e) => ({
    id: e.id, kind: e.kind, unit: e.unit, desc: e.desc, program: programOf(e), candidate: cand, base, cls,
  }));
  if (kinds === "audit") {
    const nAudit = entries.filter((e) => e.kind === "audit").length;
    const want = o.expected.audit ?? 0;
    if (nAudit !== want || nAudit !== entries.length) {
      return notAll(blank("error", "未重放", "未重放"), "缺陷清单的 auditDefects（审计 " + nAudit + " 条，共 " + entries.length + " 条）与 fuzz 汇总的审计缺陷（" + want + "）不符，按本单新引入处理");
    }
  } else {
    const nMem = entries.filter((e) => e.kind === "memory").length;
    const nType = entries.filter((e) => e.kind === "type").length;
    if (nMem !== o.expected.memory || nType !== o.expected.type || nMem + nType !== entries.length) {
      return notAll(blank("error", "未重放", "未重放"), "缺陷清单（内存 " + nMem + " / 类型 " + nType + "，共 " + entries.length + " 条）与 fuzz 汇总的健全性缺陷（内存 " + o.expected.memory + " / 类型 " + o.expected.type + "）不符，按本单新引入处理");
    }
  }
  if (o.baseDir === "") return notAll(blank("error", "未重放", "未重放"), "没有 merge-base 基线副本，无法对照，按本单新引入处理");
  const t = Math.min(o.timeoutSec, 900);
  const sfx = kinds === "audit" ? "（审计）" : "";
  const pre = kinds === "audit" ? "replay_audit_" : "replay_";
  const cand = await runReplay(env, "fuzz 基线重放" + sfx + "（待验侧）", o.exportDir, manifest, join(o.defectsDir, pre + "candidate.json"), t, kinds);
  const base = await runReplay(env, "fuzz 基线重放" + sfx + "（基线侧）", o.baseDir, manifest, join(o.defectsDir, pre + "base.json"), t, kinds);
  const items: FuzzTriageItem[] = entries.map((e) => {
    const c = sideText(cand, e.id);
    const b = sideText(base, e.id);
    // 基线侧要与待验侧实测的类一致才算基线既有（类不同按本单新引入，偏保守）
    const cls: TriageClass = c.verdict === "error" ? "error" : c.verdict !== "reproduced" || c.cls === null ? "unstable" : b.verdict === "error" ? "error" : b.verdict === "reproduced" && b.cls === c.cls ? "baseline" : "new";
    const bText = b.verdict === "reproduced" && b.cls !== c.cls && c.verdict === "reproduced" ? b.text + "，类与待验侧（" + c.cls + "）不同" : b.text;
    return { id: e.id, kind: e.kind, unit: e.unit, desc: e.desc, program: programOf(e), candidate: c.text, base: bText, cls };
  });
  if (items.length > 0 && items.every((x) => x.cls === "baseline")) return { outcome: "all_baseline", items, reason: "" };
  const why: string[] = [];
  if (!cand.ok) why.push("待验侧重放失败（" + cand.reason + "）");
  if (!base.ok) why.push("基线侧重放失败（" + base.reason + "）");
  for (const k of ["new", "unstable", "error"] as const) {
    const ids = items.filter((x) => x.cls === k).map((x) => x.id);
    if (ids.length > 0) why.push(TRIAGE_LABEL[k] + " " + ids.length + " 个（" + ids.join("、") + "）");
  }
  return notAll(items, why.join("；") + "，按本单新引入处理");
}

/** 分流结论的计数行：基线既有 a / 本单新引入 b / 不稳定 c / 重放失败 d */
export function triageCounts(tr: FuzzTriage): string {
  const n = (k: TriageClass): number => tr.items.filter((x) => x.cls === k).length;
  return "基线既有 " + n("baseline") + " / 本单新引入 " + n("new") + " / 不稳定 " + n("unstable") + " / 重放失败 " + n("error");
}

/** 逐条分流证据（事实块、返工说明、熔断证据共用） */
export function renderTriage(tr: FuzzTriage, o: { programs?: boolean; audit?: boolean } = {}): string {
  const L: string[] = [];
  L.push((o.audit === true ? "主控基线重放·GC 审计缺陷（A-gate，逐条重放未最小化的触发程序，两侧各用自己树的检查器与参考执行，检查器接受或拒绝都装载运行，判定口径同 fuzz）：" : "主控基线重放（A-gate，逐条重放 fuzz 缺陷程序，两侧各用自己树的检查器与参考执行，判定口径同 fuzz）：") + (tr.outcome === "all_baseline" ? "全部为基线既有" : "不能确认全部为基线既有——" + tr.reason) + "；" + triageCounts(tr));
  for (const x of tr.items) {
    L.push("  · " + x.id + "（" + (x.kind === "memory" ? "内存" : x.kind === "type" ? "类型" : x.kind === "audit" ? "GC 审计" : x.kind) + "，种子单元 " + x.unit + (x.desc === "" ? "" : "，变异「" + x.desc + "」") + "）：待验侧 " + x.candidate + "；基线侧 " + x.base + " → **" + TRIAGE_LABEL[x.cls] + "**");
    if (o.programs === true && x.program !== "") {
      const p = x.program.length > 6000 ? x.program.slice(0, 6000) + "\n…（已截断）" : x.program;
      L.push("    ```\n" + p.split("\n").map((l) => "    " + l).join("\n") + "\n    ```");
    }
  }
  return L.join("\n");
}

function linkNodeModules(repoRoot: string, dir: string): void {
  const src = join(repoRoot, "compiler", "node_modules");
  const dst = join(dir, "compiler", "node_modules");
  if (existsSync(src) && existsSync(join(dir, "compiler")) && !existsSync(dst)) {
    try { symlinkSync(src, dst, "dir"); } catch { /* 忽略 */ }
  }
}

function gitCommonDir(repoRoot: string): string {
  const r = git(repoRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).out.trim();
  return r !== "" ? r : join(repoRoot, ".git");
}

/** 单轮 fuzz 执行与基线重放分流（常规默认档与 `--gc-fault` 选开档共用唯一实现） */
async function runOneFuzzPass(
  env: TimedEnv,
  o: { compilerDir: string; exportDir: string; baseDir: string; seed: number; n: number; extraArgs: string; label: string; timeoutSec: number; notes: string[] },
): Promise<FuzzFacts> {
  const defectsDir = mkdtempSync(join(tmpdir(), "jenny_orch_fuzzout_"));
  try {
    const cmd = "node tools/fuzz.ts " + (o.extraArgs === "" ? "" : o.extraArgs + " ") + "--n " + o.n + " --seed " + o.seed + " --show 3 --out " + shq(defectsDir);
    const f = await timedCmd(env, o.label, o.compilerDir, cmd, o.timeoutSec);
    const m = /健全性缺陷\s*(\d+)（内存）\s*\/\s*(\d+)（类型）/.exec(f.stdout);
    const r5b = /变异后不可达语句变多的变异体\s*(\d+)/.exec(f.stdout);
    const au = /审计缺陷\s*(\d+)。/.exec(f.stdout);
    const res: FuzzFacts = { ran: true, seed: o.seed, code: f.code };
    if (r5b !== null) res.deadIntroduced = Number(r5b[1]);
    if (au !== null) res.auditDefects = Number(au[1]);
    const nAudit = res.auditDefects ?? 0;
    if (m !== null) {
      res.memoryDefects = Number(m[1]);
      res.typeDefects = Number(m[2]);
      if (Number(m[1]) + Number(m[2]) + nAudit > 0) {
        const det = extractFuzzDefects(f.stdout);
        if (det !== "") res.defects = det;
      }
      if (f.code !== 0 && Number(m[1]) + Number(m[2]) + nAudit === 0) {
        o.notes.push(o.label + " 退出码 " + f.code + "，健全性缺陷 0 / 0，但 R5b（变异后不可达语句变多）= " + (r5b === null ? "未解析到" : r5b[1]) + "：" + tail(f.stdout + f.stderr, 3));
      }
    } else if (f.code !== 0) {
      res.memoryDefects = 1;
      res.typeDefects = 0;
      o.notes.push(o.label + " 退出码 " + f.code + " 且无法解析缺陷数，按健全性缺陷 ≥ 1 处理：" + tail(f.stdout + f.stderr, 4));
    } else {
      res.memoryDefects = 0;
      res.typeDefects = 0;
    }
    const sound = (res.memoryDefects ?? 0) + (res.typeDefects ?? 0);
    if (sound > 0) {
      linkNodeModules(env.repoRoot, o.exportDir);
      res.triage = await triageFuzzDefects(env, { exportDir: o.exportDir, baseDir: o.baseDir, defectsDir, expected: { memory: res.memoryDefects ?? 0, type: res.typeDefects ?? 0 }, timeoutSec: o.timeoutSec });
    }
    if (nAudit > 0) {
      linkNodeModules(env.repoRoot, o.exportDir);
      res.auditTriage = await triageFuzzDefects(env, { exportDir: o.exportDir, baseDir: o.baseDir, defectsDir, expected: { memory: 0, type: 0, audit: nAudit }, kinds: "audit", timeoutSec: o.timeoutSec });
    }
    return res;
  } finally {
    rmSync(defectsDir, { recursive: true, force: true });
  }
}

export async function computeAcceptanceFacts(
  env0: GateEnv,
  o: { worktree: string; task: TaskSpec; baseRef: string; tip: string; timeoutSec?: number; allocateSeed: () => number; preflightFormal?: PreflightFormalSummary; preflightRegress?: PreflightRegressSummary; preflightImpact?: PreflightImpactSummary; skipRegress?: boolean; regressOnly?: readonly string[]; affectingPaths?: readonly string[]; fuzzGcFault?: "auto" | "on" | "off"; fuzzGcFaultN?: number },
): Promise<AcceptanceFacts> {
  const env = withTimings(env0);
  const t = o.timeoutSec ?? 1800;
  const mb = git(o.worktree, ["merge-base", o.baseRef, o.tip]).out.trim();
  const changed = git(o.worktree, ["diff", "--name-only", "--no-renames", mb, o.tip]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const notes: string[] = [];
  const exportDir = await timedStep(env, "导出待验树", () => env.runner.exportArchive(o.worktree, o.tip));
  let baseDir = "";
  const facts: AcceptanceFacts = {
    tip: o.tip, mergeBase: mb, changedFiles: changed, exportDir,
    regressFull: { code: -1, summary: "" }, catalog: { code: -1 }, census: { ran: false },
    impact: { ran: false, unexpected: [] }, fuzz: { ran: false }, probes: { ran: false },
    formal: { source: "skipped", mode: "skip", status: "skip", checks: [], envMissing: [] }, notes,
  };
  try {
    const compilerDir = join(exportDir, "compiler");
    // 1 全量回归（常规单 regress --full --fast，敏感入口自动升档 regress --full）、--catalog
    //   PREFLIGHT 在同一棵树上已全绿跑过全量分项（只差回归中性路径）时，复用其分项结果，只补跑对应档位 E16x 交叉校验（T-20261130-regress-speedup）
    const pr = o.preflightRegress;
    const sw = regressSkipDecision(o.skipRegress === true, changed, o.affectingPaths);
    const wantOnly = o.skipRegress !== true && o.regressOnly !== undefined && o.regressOnly.length > 0;
    const onlySw = wantOnly ? regressOnlyDecision(o.regressOnly, changed, o.affectingPaths) : { active: false, suites: [], blocking: [] };
    // 常规单次验收降频为 --fast（2 遍进程内 + CLI 壳 16 条抽检）；触及敏感入口时自动升档为 --full（5 遍进程内 + CLI 壳 16 条抽检）
    const fullMode = needsFullCrossCheck(changed);
    const xMode: RegressFullMode = fullMode ? "full" : "fast";
    const xSpecArgs = fullMode ? "" : " --fast";
    const xLabel = fullMode ? "--full" : "--full --fast";
    if (o.skipRegress === true && !sw.skip) {
      const msg = regressSwitchVoidText(sw.blocking.length > 0 ? sw.blocking : ["（改动为空）"]);
      env.log?.("⚠ " + msg);
      notes.push(msg);
    } else if (wantOnly && !onlySw.active) {
      const msg = regressOnlySwitchVoidText(o.regressOnly!, onlySw.blocking.length > 0 ? onlySw.blocking : ["（改动为空）"]);
      env.log?.("⚠ " + msg);
      notes.push(msg);
    }
    if (sw.skip) {
      env.log?.("⏭ regress（" + xLabel + "）：按批次开关 skip_regress 跳过（改动 " + changed.length + " 个文件都不在回归输入范围）");
      appendRegressTimingLog(env, { taskId: o.task.id, commit: o.tip, mode: "skip_regress（" + xLabel + "）", code: 0, ms: 0, note: "⏭ 改动 " + changed.length + " 个文件均为回归中性路径，跳过全量回归与 E16x" });
      facts.regressFull = { code: 0, mode: xMode, summary: "（批次开关 skip_regress：改动 " + changed.length + " 个文件都不在回归输入范围，主控未跑全量回归与 E16x）", suites: [], skipped: true };
    } else if (onlySw.active) {
      const onlyArg = onlySw.suites.join(",");
      env.log?.("🎯 regress：按批次开关 regress_only 在导出副本定向运行 --only " + onlyArg + "（改动 " + changed.length + " 个文件均未触及回归影响路径）");
      const rgOnly = await timedCmd(env, "regress --only " + onlyArg, compilerDir, "node tools/regress.ts --only " + shq(onlyArg), t);
      const rgOnlyMs = env.timings[env.timings.length - 1]?.ms ?? 0;
      const rsOnly = regressSummary(rgOnly.stdout);
      const suites = parseRegressSuites(rgOnly.stdout);
      const okOnly = rgOnly.code === 0 && rsOnly.ok;
      appendRegressTimingLog(env, { taskId: o.task.id, commit: o.tip, mode: "node tools/regress.ts --only " + onlyArg, code: rgOnly.code, ms: rgOnlyMs, stdout: rgOnly.stdout, note: "验收定向门禁汇总：" + rsOnly.text });
      facts.regressFull = {
        code: okOnly ? 0 : 1,
        mode: "only",
        summary: rsOnly.text + "（批次定向门禁 --only " + onlyArg + "；改动 " + changed.length + " 个文件均未触及回归影响路径，跳过其余前端套组与 E16x）",
        suites,
        onlySuites: onlySw.suites,
      };
    } else if (pr !== undefined && pr.suites.length > 0 && pr.suites.every((s) => s.ok) && regressReusable(o.worktree, pr.headCommit, o.tip, o.affectingPaths).ok) {
      const x = await timedCmd(env, "E16x 交叉校验（" + xLabel + "）", compilerDir, "node tools/spec_corpus.ts --cross-check" + xSpecArgs, t);
      const xMs = env.timings[env.timings.length - 1]?.ms ?? 0;
      const last = (x.stdout.trim().split("\n").pop() ?? "").trim();
      appendRegressTimingLog(env, {
        taskId: o.task.id,
        commit: o.tip,
        mode: "E16x 交叉校验（" + xLabel + "；复用 " + pr.headCommit.slice(0, 8) + " 全量）",
        code: x.code,
        ms: xMs,
        note: "♻ 全量分项复用 " + pr.headCommit.slice(0, 8) + "（" + pr.summary + "）；E16x 摘要：" + (last === "" ? "（无）" : last),
      });
      const e16x = { id: "E16x", name: "语料交叉校验（" + xLabel + "）", ok: x.code === 0, detail: last };
      facts.regressFull = {
        code: x.code === 0 ? 0 : 1,
        mode: xMode,
        summary: pr.summary + "（全量复用 PREFLIGHT 在 " + pr.headCommit.slice(0, 8) + " 上的实测；E16x " + xLabel + " 本次实跑" + (x.code === 0 ? "通过" : "未通过（退出码 " + x.code + "）") + "）",
        suites: [...pr.suites, e16x],
        reusedFrom: pr.headCommit,
      };
    } else {
      const rg = await timedCmd(env, "regress " + xLabel, compilerDir, "node tools/regress.ts " + xLabel, t);
      const rgMs = env.timings[env.timings.length - 1]?.ms ?? 0;
      const slow = slowestRegressSuites(rg.stdout);
      if (slow !== "") env.log?.("↳ regress 最慢 5 项：" + slow);
      const rs = regressSummary(rg.stdout);
      appendRegressTimingLog(env, { taskId: o.task.id, commit: o.tip, mode: "node tools/regress.ts " + xLabel, code: rg.code, ms: rgMs, stdout: rg.stdout, note: "汇总：" + rs.text });
      const suites = parseRegressSuites(rg.stdout);
      facts.regressFull = { code: rg.code, mode: xMode, summary: rs.text, suites };
      if (rg.code === 0 && !rs.ok) { facts.regressFull = { code: 1, mode: xMode, summary: "汇总行不是全绿：" + rs.text, suites }; }
    }
    const cat = await timedCmd(env, "regress --catalog", compilerDir, "node tools/regress.ts --catalog", t);
    facts.catalog = { code: cat.code };
    // 2 patch_census / impact_scan（相对 merge-base 的导出副本）
    const touchesCompiler = changed.some((f) => f.startsWith("compiler/"));
    const touchesImpact = changed.some((f) => IMPACT_DIRS.some((d) => f.startsWith(d)));
    const logText = git(o.worktree, ["show", o.tip + ":docs/log/tasks/" + o.task.id + ".md"]).out;
    const pm = /^\x60\x60\x60json\s+impact-predict\s*\n([\s\S]*?)\n\x60\x60\x60/m.exec(logText);
    if (mb !== "") {
      baseDir = await timedStep(env, "导出基准树", () => env.runner.exportArchive(o.worktree, mb));
      linkNodeModules(env.repoRoot, baseDir);
      facts.baseDir = baseDir;
    }
    if (touchesCompiler) {
      // 参数顺序：第 1 个是当前树，第 2 个是基准树（与 impact_scan 相反）
      const c = await timedCmd(env, "patch_census", exportDir, "python3 docs/tests/patch_census.py " + shq(join(exportDir, "compiler")) + " " + shq(join(baseDir, "compiler")), t);
      const sum = c.stdout.split("\n").find((l) => l.startsWith("| **合计**"));
      facts.census = { ran: true, code: c.code, ...(sum === undefined ? {} : { total: sum.replace(/\*\*/g, "").replace(/\s+/g, " ").trim() }) };
      if (c.code !== 0 || sum === undefined) notes.push("patch_census 未给出“合计”行（退出码 " + c.code + "）：" + tail(c.stdout + c.stderr, 4));
    }
    if (touchesImpact || pm !== null) {
      const pfi = o.preflightImpact;
      if (
        pfi !== undefined &&
        (pfi.mergeBase === mb || formalCacheUsable(o.worktree, pfi.mergeBase, mb, o.affectingPaths)) &&
        pfi.unexpected.length === 0 &&
        impactCacheUsable(o.worktree, pfi.headCommit, o.tip, o.task.id, o.affectingPaths)
      ) {
        env.log?.("♻ impact_scan：复用 PREFLIGHT 在 " + pfi.headCommit.slice(0, 8) + " 的实测（基准树等价，可比 " + pfi.compared + " 个文件，预测外 0 处）");
        facts.impact = {
          ran: true, code: 0, compared: pfi.compared, unexpected: [],
          predictSource: pfi.predictSource + "（复用 PREFLIGHT " + pfi.headCommit.slice(0, 8) + " 实测）",
        };
      } else {
        const jsonDir = mkdtempSync(join(tmpdir(), "jenny_orch_impact_"));
        try {
          const out = join(jsonDir, "impact.json");
          // 参数顺序：前者是基准树根，后者是当前树根；同时携带基准与当前树缓存键
          const cacheArgs = impactCacheArgs(o.worktree, mb, o.tip).map(shq).join(" ");
          const r = await timedCmd(env, "impact_scan", exportDir, "node compiler/tools/impact_scan.ts " + shq(baseDir) + " " + shq(exportDir) + " --report-only --json " + shq(out) + (cacheArgs === "" ? "" : " " + cacheArgs), t);
          facts.impact = { ran: true, code: r.code, unexpected: [] };
          if (r.code !== 0 || !existsSync(out)) notes.push("impact_scan 自身失败（退出码 " + r.code + "）：" + tail(r.stdout + r.stderr, 4));
          else {
            let predict: Predict = { expected_new_reject: [], expected_new_accept: [], expected_other_change: [] };
            if (pm !== null) { try { predict = parsePredict(pm[1]!, "任务日志的 impact-predict 代码块"); facts.impact.predictSource = "任务日志 impact-predict 代码块"; } catch (e) { notes.push(String((e as Error).message)); } }
            else facts.impact.predictSource = "无预测清单（按全空比对）";
            const res = (JSON.parse(readFileSync(out, "utf8")) as { results: { file: string; cat: string }[] }).results;
            const key: Record<string, keyof Predict> = { newReject: "expected_new_reject", newAccept: "expected_new_accept", otherChange: "expected_other_change" };
            facts.impact.compared = res.length;
            for (const e of res) {
              const k = key[e.cat];
              if (k !== undefined && !predict[k].includes(e.file)) facts.impact.unexpected.push("[" + e.cat + "] " + e.file);
            }
          }
        } finally { rmSync(jsonDir, { recursive: true, force: true }); }
      }
    }
    // 3 新种子 fuzz（改动触及检查器 / 运行时 / 库）与 GC/故障选开档 `--gc-fault`
    if (changed.some((f) => FUZZ_DIRS.some((d) => f.startsWith(d)))) {
      facts.fuzz = await runOneFuzzPass(env, { compilerDir, exportDir, baseDir, seed: o.allocateSeed(), n: 3000, extraArgs: "", label: "fuzz", timeoutSec: t, notes });
    }
    const gcFaultDec = shouldRunGcFaultFuzz(changed, o.fuzzGcFault ?? "auto");
    if (gcFaultDec.run) {
      const nGcFault = o.fuzzGcFaultN ?? DEFAULT_GC_FAULT_FUZZ_N;
      facts.gcFaultFuzz = await runOneFuzzPass(env, { compilerDir, exportDir, baseDir, seed: o.allocateSeed(), n: nGcFault, extraArgs: "--gc-fault", label: "fuzz --gc-fault", timeoutSec: t, notes });
    } else {
      facts.gcFaultFuzz = { ran: false, skipReason: gcFaultDec.reason };
    }
    // 4 probes_script：在导出副本里跑，带 GIT_DIR 指向主仓 .git（导出副本没有 .git）
    if (o.task.probes_script !== undefined) {
      const p = await timedCmd(env, "probes_script", exportDir, "GIT_DIR=" + shq(gitCommonDir(env.repoRoot)) + " node " + shq(o.task.probes_script), t);
      facts.probes = { ran: true, script: o.task.probes_script, code: p.code, tail: tail(p.stdout + "\n" + p.stderr, 12) };
    }
    // 5 formal_check（X1–X6）：PREFLIGHT 第 9 项同提交实测直接复用；否则只在改动触及 formal/ 触发路径时在导出副本跑一次
    const pff = o.preflightFormal;
    const fmode = formalModeFor(changed);
    if (pff !== undefined && formalCacheUsable(o.worktree, pff.headCommit, o.tip, o.affectingPaths)) {
      facts.formal = { source: "reused", mode: pff.mode, status: pff.status, headCommit: pff.headCommit, checks: pff.checks.map((c) => ({ ...c })), envMissing: [...pff.envMissing] };
    } else if (fmode !== "skip") {
      facts.formal = await runFormalInExport(env, exportDir, fmode, t, notes);
    }
    linkNodeModules(env.repoRoot, exportDir);
  } catch (e) {
    if (baseDir !== "" && baseDir !== exportDir) rmSync(baseDir, { recursive: true, force: true });
    throw e;
  } finally {
    if (env.timings.length > 0) env.log?.("分步耗时：" + renderTimings(env.timings));
  }
  return facts;
}

function evalFuzzVerdict(
  fz: FuzzFacts | undefined,
  label: string,
  items: string[],
  hardBlockers: string[],
): number {
  if (fz === undefined) return 0;
  const soundness = (fz.memoryDefects ?? 0) + (fz.typeDefects ?? 0);
  if (soundness > 0 && fz.triage?.outcome !== "all_baseline") {
    const tri = fz.triage === undefined ? "" : "，" + triageCounts(fz.triage);
    hardBlockers.push(label + " 存在未确认基线既有的健全性缺陷（种子 " + fz.seed + "，内存 " + (fz.memoryDefects ?? 0) + " / 类型 " + (fz.typeDefects ?? 0) + tri + "）");
  }
  const audit = fz.auditDefects ?? 0;
  if (fz.ran && audit > 0 && fz.auditTriage?.outcome !== "all_baseline") {
    const tri = fz.auditTriage === undefined ? "" : "，" + triageCounts(fz.auditTriage);
    items.push(label + " 存在未确认基线既有的 GC 审计缺陷（种子 " + fz.seed + "，审计缺陷 " + audit + tri + "）");
  }
  if (fz.ran && fz.code !== 0 && soundness === 0 && audit === 0) {
    items.push(label + " 未通过（种子 " + fz.seed + "，退出码 " + fz.code + "，健全性缺陷 0 / 0，R5b 变异后不可达语句变多的变异体 " + (fz.deadIntroduced ?? "未解析到") + "，须为 0）");
  }
  if (fz.ran && soundness + audit > 0 && (fz.deadIntroduced ?? 0) > 0) {
    items.push(label + " R5b 未通过（种子 " + fz.seed + "，变异后不可达语句变多的变异体 " + fz.deadIntroduced + "，须为 0）");
  }
  return soundness;
}

/** 事实里的异常项：reworkItems（全部非健全性异常，交给验收线判断）、hardBlockers（绝对不可带病 PASS 的硬红线）与健全性缺陷数 */
export function factsVerdict(f: AcceptanceFacts): { reworkItems: string[]; hardBlockers: string[]; soundness: number } {
  const items: string[] = [];
  const hardBlockers: string[] = [];
  if (f.regressFull.code !== 0) {
    const msg = "导出副本 " + regressModeLabel(f.regressFull.mode) + " 未全绿（" + f.regressFull.summary + "）";
    items.push(msg);
    hardBlockers.push(msg);
  }
  if (f.catalog.code !== 0) items.push("regress --catalog 与清单不一致");
  if (f.impact.unexpected.length > 0) items.push("impact_scan 出现预测清单之外的变化 " + f.impact.unexpected.length + " 处：" + f.impact.unexpected.slice(0, 5).join("、"));
  if (f.probes.ran && f.probes.code !== 0) items.push("probes_script " + f.probes.script + " 退出码 " + f.probes.code);
  const soundness =
    evalFuzzVerdict(f.fuzz, "新种子 fuzz", items, hardBlockers) +
    evalFuzzVerdict(f.gcFaultFuzz, "新种子 fuzz（--gc-fault）", items, hardBlockers);
  if (f.formal?.status === "fail") {
    const fails = f.formal.checks.filter((c) => c.status === "fail").map((c) => c.id);
    const msg = "formal_check 未通过（" + FORMAL_SOURCE_LABEL[f.formal.source] + "，--mode " + f.formal.mode + (fails.length > 0 ? "；失败项 " + fails.join("、") : "") + (f.formal.envMissing.length > 0 ? "；缺工具 " + f.formal.envMissing.join("、") : "") + (f.formal.code === undefined ? "" : "；退出码 " + f.formal.code) + "）";
    items.push(msg);
    hardBlockers.push(msg);
  }
  return { reworkItems: items, hardBlockers, soundness };
}

const FORMAL_SOURCE_LABEL: Readonly<Record<AcceptanceFormalFacts["source"], string>> = { reused: "复用 PREFLIGHT 同提交实测", ran: "导出副本实跑", skipped: "未跑" };
const FORMAL_ICON: Readonly<Record<FormalItemState, string>> = { pass: "✅", fail: "❌", skip: "⏭" };

/** measurements["formal"] 摘要（plan.md / runs/ 展示）：preflight 第 9 项、验收复用或实跑 */
export function formalMeasurement(f: { source: "preflight" | AcceptanceFormalFacts["source"]; mode: string; status: FormalItemState; headCommit?: string; code?: number; checks: { id: string; status: FormalItemState }[]; envMissing: string[] }): string {
  if (f.mode === "skip") return (f.source === "preflight" ? "preflight 第 9 项" : "验收") + "：未触及 formal/ 触发路径，跳过";
  const head = f.source === "preflight" ? "preflight 第 9 项（" + (f.headCommit ?? "").slice(0, 8) + "）" : f.source === "reused" ? "验收复用 PREFLIGHT 同提交 " + (f.headCommit ?? "").slice(0, 8) : f.source === "ran" ? "验收导出副本实跑（退出码 " + (f.code ?? "?") + "）" : "验收未跑";
  const items = f.checks.map((c) => c.id + FORMAL_ICON[c.status]).join(" ");
  return head + "：--mode " + f.mode + " " + (f.status === "pass" ? "通过" : f.status === "fail" ? "未通过" : "跳过") + (items === "" ? "" : "（" + items + "）") + (f.envMissing.length > 0 ? "；缺工具 " + f.envMissing.join("、") : "");
}

/** 事实块里的 formal_check 一行（不层层加码：复用就写复用，不要求验收线再跑；失败时附输出尾部） */
export function renderFormalLine(fm: AcceptanceFormalFacts | undefined): string {
  if (fm === undefined || fm.source === "skipped") return "- formal_check（X1–X6）：未跑（改动未触及 formal/ 触发路径）";
  const items = fm.checks.map((c) => c.id + FORMAL_ICON[c.status]).join(" ");
  const miss = fm.envMissing.length > 0 ? "；缺工具 " + fm.envMissing.join("、") : "";
  if (fm.source === "reused") {
    if (fm.mode === "skip") return "- formal_check（X1–X6）：未跑（改动未触及 formal/ 触发路径；复用 PREFLIGHT 同提交 " + (fm.headCommit ?? "").slice(0, 8) + " 判定）";
    return "- formal_check（X1–X6）：复用 PREFLIGHT 同提交 " + (fm.headCommit ?? "").slice(0, 8) + " 实测：--mode " + fm.mode + " " + (items === "" ? "（无检查项）" : items) + miss + (fm.status === "fail" ? "，未通过" : "") + "（未重跑）";
  }
  const L = "- formal_check（X1–X6）：导出副本实跑 --mode " + fm.mode + "，退出码 " + (fm.code ?? "?") + "，" + (items === "" ? "（报告无检查项）" : items) + miss + (fm.status === "fail" ? "，未通过" : "");
  return fm.status === "fail" && fm.tail !== undefined && fm.tail !== "" ? L + "\n```\n" + fm.tail + "\n```" : L;
}

function renderFuzzSummaryLine(fz: FuzzFacts, label: string, defaultSkip: string): string {
  return "- " + label + "：" + (fz.ran
    ? "种子 " + fz.seed + "，退出码 " + fz.code + "，健全性缺陷 " + (fz.memoryDefects ?? 0) + "（内存）/ " + (fz.typeDefects ?? 0) + "（类型）" +
      (fz.auditDefects === undefined ? "" : "，GC 审计缺陷 " + fz.auditDefects) +
      (fz.deadIntroduced === undefined ? "" : "，R5b 不可达语句变多 " + fz.deadIntroduced)
    : "未跑（" + (fz.skipReason ?? defaultSkip) + "）");
}

function renderFuzzEvidence(L: string[], fz: FuzzFacts | undefined, tag: string): void {
  if (fz === undefined) return;
  if (fz.defects !== undefined && fz.defects !== "") L.push("- " + tag + " 缺陷详情（种子 " + fz.seed + "，--show 3，含最小化程序）：\n```\n" + fz.defects + "\n```");
  if (fz.triage !== undefined) {
    L.push("- " + renderTriage(fz.triage, { programs: true }));
    if (fz.triage.outcome === "all_baseline") {
      L.push("  （以上缺陷经主控重放确认基线既有，主控未退回返工、未计返工轮次。验收线按既有口径处理：不计入 metrics.soundness_defects；先查台账是否已登记同一缺陷，已登记的只在报告引用，未登记的用 node tools/ledger_seq.ts alloc 领号登记；无法判断是否与本单同根因时发轻量 NEED_HUMAN。不必重跑 fuzz 复现。）");
    } else {
      const baseIds = fz.triage.items.filter((x) => x.cls === "baseline").map((x) => x.id);
      L.push("  （以上 " + tag + " 缺陷未能全部确认为基线既有——" + (baseIds.length > 0 ? baseIds.join("、") + " 为基线既有，无需本单处理（由验收线登记台账），" : "") + "请验收线结合最小化程序与基线副本定位其余缺陷根因：属本单引入的退回 REWORK 并照实填 metrics.soundness_defects 与 rework_assessment，属规范/范围裁定的发 NEED_HUMAN；严禁带未清零的本单健全性缺陷直接给 PASS。）");
    }
  }
  if (fz.auditTriage !== undefined) {
    L.push("- " + renderTriage(fz.auditTriage, { programs: true, audit: true }));
    if (fz.auditTriage.outcome === "all_baseline") {
      L.push("  （以上 GC 审计缺陷经主控重放确认基线既有，主控未列异常项。验收线先查台账是否已登记同一缺陷，已登记的只在报告引用，未登记的用 node tools/ledger_seq.ts alloc 领号登记；不计入 metrics.soundness_defects；不必重跑 fuzz 复现。）");
    } else {
      const baseIds = fz.auditTriage.items.filter((x) => x.cls === "baseline").map((x) => x.id);
      L.push("  （以上 GC 审计缺陷未能全部确认为基线既有——" + (baseIds.length > 0 ? baseIds.join("、") + " 为基线既有，由验收线登记台账，" : "") + "请验收线结合触发程序与基线副本定位其余缺陷根因：审计缺陷说明编译器或运行时的 GC 不变量被破坏，触发程序可能被检查器拒绝（拒绝不等于无害）；属本单引入的退回 REWORK 并填 rework_assessment，属基线既有但重放不稳定的说明依据后登记台账，存疑发 NEED_HUMAN。）");
    }
  }
}

/** 事实块：注入验收线提示词；明确这些数字由主控实测，验收线不必重跑、也不得改写 */
export function renderFacts(f: AcceptanceFacts): string {
  const L: string[] = [];
  const fv = factsVerdict(f);
  const soundBlockers = fv.hardBlockers.filter((h) => h.includes("健全性缺陷"));
  const hardSet = new Set(fv.hardBlockers);
  const anomalies: string[] = [];
  for (const h of soundBlockers) anomalies.push("【硬红线】" + h);
  for (const it of fv.reworkItems) anomalies.push((hardSet.has(it) ? "【硬红线】" : "") + it);
  L.push("验收对象提交：" + f.tip.slice(0, 8) + "（相对 merge-base " + f.mergeBase.slice(0, 8) + "，改动 " + f.changedFiles.length + " 个文件）");
  if (anomalies.length > 0) {
    L.push("⚠️ 主控实测发现以下异常项（主控未硬拦截，请验收线结合代码与基线副本逐项核实并裁断：核实合理可放行 / 本单缺陷退回 REWORK 并填 rework_assessment / 存疑转 NEED_HUMAN；标【硬红线】者严禁直接给 PASS）：");
    for (const a of anomalies) L.push("  - " + a);
  }
  const rLabel = regressModeLabel(f.regressFull.mode);
  if (f.regressFull.skipped === true) L.push("- " + rLabel + "：未跑" + f.regressFull.summary + "。需要额外测试由验收线自行判断：要测就在验收 worktree 里自己跑（如定点 regress --only、spec_corpus、探针），并在验收报告写明跑了什么、结果如何；不测也在报告写一句理由");
  else L.push("- " + rLabel + "：" + (f.regressFull.code === 0 ? "通过 " : "失败（退出码 " + f.regressFull.code + "）") + f.regressFull.summary + (f.regressFull.reusedFrom === undefined ? "" : "（复用判据：PREFLIGHT 实测那棵树与待验树之间只差回归不读的路径（gates.isRegressNeutralPath），其后改动都不在回归输入范围）"));
  L.push("- regress --catalog：" + (f.catalog.code === 0 ? "一致" : "不一致（退出码 " + f.catalog.code + "）"));
  L.push("- patch_census：" + (f.census.ran ? (f.census.total ?? "（无合计行）") : "未跑（改动未触及 compiler/）"));
  L.push("- impact_scan：" + (f.impact.ran ? "可比文件 " + (f.impact.compared ?? "?") + " 个；预测清单之外的变化 " + f.impact.unexpected.length + " 处" + (f.impact.unexpected.length > 0 ? "：" + f.impact.unexpected.slice(0, 8).join("、") : "") + "（预测来源：" + (f.impact.predictSource ?? "—") + "）" : "未跑（改动未触及受影响目录，也没有预测清单）"));
  L.push(renderFuzzSummaryLine(f.fuzz, "新种子 fuzz", "改动未触及 compiler/src、compiler/runtime、library"));
  if (f.gcFaultFuzz !== undefined) {
    L.push(renderFuzzSummaryLine(f.gcFaultFuzz, "新种子 fuzz（--gc-fault）", "改动未触及 GC/故障敏感路径"));
  }
  L.push("- probes_script：" + (f.probes.ran ? f.probes.script + " 退出码 " + f.probes.code : "无"));
  L.push(renderFormalLine(f.formal));
  renderFuzzEvidence(L, f.fuzz, "fuzz");
  renderFuzzEvidence(L, f.gcFaultFuzz, "fuzz --gc-fault");
  if (f.regressFull.suites !== undefined && f.regressFull.suites.length > 0) {
    L.push("- " + rLabel + " 分项（主控实测，核对实施方单项数字时直接采用）：");
    for (const s of f.regressFull.suites) L.push("  · " + s.id + " " + s.name + " " + (s.ok ? "✅" : "❌") + " " + (s.detail.length > 160 ? s.detail.slice(0, 160) + "…" : s.detail));
  }
  for (const n of f.notes) L.push("- [工具提示] " + n);
  return L.join("\n");
}

// ===========================================================================
// std_factory 专用轻量门禁与验收事实计算（Q2、FC-1、FC-5，不捆绑全仓 regress）
// ===========================================================================

interface NodeExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly out: string;
  readonly ms: number;
}

/** 跨平台直接用 process.execPath 启动 Node 脚本（零 /bin/sh 依赖） */
async function execNodeDirect(
  cwd: string,
  args: readonly string[],
  timeoutSec: number,
  envExtra?: Record<string, string>,
): Promise<NodeExecResult> {
  const t0 = Date.now();
  return new Promise((res) => {
    const child = spawn(process.execPath, [...args], {
      cwd,
      env: envExtra === undefined ? process.env : { ...process.env, ...envExtra },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = timeoutSec > 0 ? setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* ignore */ }
    }, timeoutSec * 1000) : null;
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });
    child.on("error", (err) => {
      if (timer !== null) clearTimeout(timer);
      const errMsg = String(err);
      res({ code: -1, stdout, stderr: stderr + errMsg, out: stdout + stderr + errMsg, ms: Date.now() - t0 });
    });
    child.on("close", (code) => {
      if (timer !== null) clearTimeout(timer);
      const finalStderr = timedOut ? stderr + "\n[timeout]" : stderr;
      res({
        code: timedOut ? 124 : (code ?? -1),
        stdout,
        stderr: finalStderr,
        out: stdout + (finalStderr !== "" && !stdout.endsWith("\n") && stdout !== "" ? "\n" : "") + finalStderr,
        ms: Date.now() - t0,
      });
    });
  });
}

function resolveJennyEntry(cwd: string, repoRoot: string, overridePath?: string): string {
  if (overridePath !== undefined && overridePath.trim() !== "") return resolve(overridePath);
  const cands = [
    join(cwd, "compiler", "src", "jenny.ts"),
    join(repoRoot, "compiler", "src", "jenny.ts"),
    resolve(import.meta.dirname, "../../compiler/src/jenny.ts"),
  ];
  for (const c of cands) if (existsSync(c)) return c;
  return cands[0]!;
}

function resolvePreflightEntry(cwd: string, repoRoot: string): string {
  const cands = [
    join(cwd, "tools", "preflight.ts"),
    join(repoRoot, "tools", "preflight.ts"),
    resolve(import.meta.dirname, "../preflight.ts"),
  ];
  for (const c of cands) if (existsSync(c)) return c;
  return cands[0]!;
}

/** 替换 std_test_cmd 模板占位符（{target_module} / {target_jni} / {task_id} / {stage}） */
export function expandStdTestCmd(
  template: string,
  vars: { targetModule: string; targetJni: string; taskId: string; stage: "preflight" | "accepting" },
): string {
  return template
    .replace(/\{target_module\}/g, vars.targetModule)
    .replace(/\{target_jni\}/g, vars.targetJni)
    .replace(/\{task_id\}/g, vars.taskId)
    .replace(/\{stage\}/g, vars.stage);
}

/** 跨平台执行自定义命令（优先解析简单 `node <args>` 直接用 process.execPath，否则走本机 shell） */
async function execCustomCommandCrossPlatform(
  cwd: string,
  cmd: string,
  timeoutSec: number,
  envExtra?: Record<string, string>,
): Promise<NodeExecResult> {
  const trimmed = cmd.trim();
  const hasShellMeta = /[|&;<>`$()\n\r]/.test(trimmed);
  if (!hasShellMeta && /^node\s+/.test(trimmed)) {
    const tokens = tokenizeSimpleCmd(trimmed.slice(4).trim());
    if (tokens.length > 0) return execNodeDirect(cwd, tokens, timeoutSec, envExtra);
  }
  const t0 = Date.now();
  return new Promise((res) => {
    const child = spawn(trimmed, [], {
      cwd,
      env: envExtra === undefined ? process.env : { ...process.env, ...envExtra },
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = timeoutSec > 0 ? setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* ignore */ }
    }, timeoutSec * 1000) : null;
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });
    child.on("error", (err) => {
      if (timer !== null) clearTimeout(timer);
      const errMsg = String(err);
      res({ code: -1, stdout, stderr: stderr + errMsg, out: stdout + stderr + errMsg, ms: Date.now() - t0 });
    });
    child.on("close", (code) => {
      if (timer !== null) clearTimeout(timer);
      const finalStderr = timedOut ? stderr + "\n[timeout]" : stderr;
      res({
        code: timedOut ? 124 : (code ?? -1),
        stdout,
        stderr: finalStderr,
        out: stdout + (finalStderr !== "" && !stdout.endsWith("\n") && stdout !== "" ? "\n" : "") + finalStderr,
        ms: Date.now() - t0,
      });
    });
  });
}

function tokenizeSimpleCmd(s: string): string[] {
  const args: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur !== "") { args.push(cur); cur = ""; }
    } else {
      cur += ch;
    }
  }
  if (cur !== "") args.push(cur);
  return args;
}

function showAtOrNull(root: string, rev: string, path: string): string | null {
  const r = git(root, ["cat-file", "-p", rev + ":" + path]);
  return r.code === 0 ? r.out : null;
}

export interface StdBlueprintGateResult {
  readonly ok: boolean;
  readonly violations: string[];
  readonly jnExists: boolean;
  readonly fc1Ok: boolean;
  readonly fc1Reason?: string;
  readonly checkCode: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly checkTail: string;
  readonly summary: string;
}

/**
 * DESIGNING 出口蓝图门禁（FC-1 + STD_DESIGN_WRITE_RULES + jenny check --gc-policy=forbid --ai-json）：
 * 1. 校验 startTip..HEAD 及工作区未提交/未追踪改动全在 STD_DESIGN_WRITE_RULES 范围内；
 * 2. 强制断言 <targetModule>.jn 不存在；
 * 3. 调用 validateBlueprintFile 校验 <targetModule>.jni 含非空 jenny_decl 与 jenny_test（FC-1）；
 * 4. 运行 jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json，要求 errorCount === 0。
 */
export async function runStdBlueprintGate(
  env: GateEnv,
  worktreePath: string,
  opts: {
    readonly taskId: string;
    readonly targetModule: string;
    readonly startTip: string;
    readonly handoffRel?: string;
    readonly jennyScriptPath?: string;
    readonly batchDirRel?: string;
  },
): Promise<StdBlueprintGateResult> {
  const t = withTimings(env);
  const violations: string[] = [];
  const designCtx = {
    handoffRel: opts.handoffRel ?? "docs/handoff/" + opts.taskId + ".md",
    targetModule: opts.targetModule,
    taskId: opts.taskId,
  };
  const batchPrefix = opts.batchDirRel !== undefined ? opts.batchDirRel.replace(/\\/g, "/").replace(/\/+$/, "") + "/" : null;

  // 1a. 校验已提交改动（startTip..HEAD）
  const diffRaw = git(worktreePath, ["diff", "--name-status", "-z", "--no-renames", opts.startTip, "HEAD"]).out.split("\0").filter((s) => s !== "");
  for (let i = 0; i + 1 < diffRaw.length; i += 2) {
    const status = diffRaw[i]!;
    const p = diffRaw[i + 1]!;
    if (batchPrefix !== null && p.startsWith(batchPrefix)) continue;
    const oldText = showAtOrNull(worktreePath, opts.startTip, p);
    const newText = status.startsWith("D") ? null : showAtOrNull(worktreePath, "HEAD", p);
    const why = checkStdDesignChange(p, oldText, newText, designCtx);
    if (why !== null) violations.push(p + "：" + why);
  }

  // 1b. 校验工作树洁净度（--untracked-files=all --no-renames，先查 isFile() 防 EISDIR；任何未提交/未追踪业务文件一律判门禁未通过）
  const porcelain = git(worktreePath, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]).out.split("\0").filter((s) => s !== "");
  for (const entry of porcelain) {
    const xy = entry.slice(0, 2);
    const p = entry.slice(3).replace(/\\/g, "/");
    if (p === "" || p.startsWith(".orchestrator/") || p === "jenny.code-workspace") continue;
    if (batchPrefix !== null && p.startsWith(batchPrefix)) continue;
    const oldText = showAtOrNull(worktreePath, opts.startTip, p);
    const abs = join(worktreePath, p);
    let newText: string | null = null;
    if (!xy.includes("D") && existsSync(abs)) {
      try {
        if (lstatSync(abs).isFile()) newText = readFileSync(abs, "utf8");
      } catch {
        newText = null;
      }
    }
    const why = checkStdDesignChange(p, oldText, newText, designCtx);
    if (why !== null) {
      violations.push(p + "（未提交）：" + why);
    } else {
      violations.push(p + "（未提交）：DESIGNING 阶段工作树存在未提交/未追踪改动，须先执行 git commit");
    }
  }

  // 1c. 校验 startTip..HEAD 存在至少一笔非编排器同步的真实设计提交（防返工轮 0 提交凭旧 .jni 空转过关）
  const logRaw = git(worktreePath, ["log", "--no-merges", "--format=%H%x1d%s", opts.startTip + "..HEAD"]).out;
  let hasNewDesignCommit = false;
  for (const line of logRaw.split("\n")) {
    const idx = line.indexOf("\x1d");
    if (idx < 0) continue;
    const sha = line.slice(0, idx).trim();
    const subj = line.slice(idx + 1).trim();
    if (sha !== "" && !/^\[[^\]]+\]\s+docs\(orchestrator\):/.test(subj)) {
      hasNewDesignCommit = true;
      break;
    }
  }
  if (!hasNewDesignCommit) {
    violations.push("DESIGNING 阶段相对起点 " + opts.startTip.slice(0, 8) + " 未产生真实新提交（须先 git commit 蓝图改动）");
  }

  // 2. 禁止 DESIGNING 阶段新建或修改 .jn 文件（首轮严禁存在 .jn；返工回 DESIGNING 时允许 startTip 既有 .jn 保持未改动，且校验蓝图时临时隐藏旧 .jn）
  const targetJniRel = opts.targetModule + ".jni";
  const targetJnRel = opts.targetModule + ".jn";
  const targetJniAbs = join(worktreePath, targetJniRel);
  const targetJnAbs = join(worktreePath, targetJnRel);
  const jnExistedAtStart = showAtOrNull(worktreePath, opts.startTip, targetJnRel) !== null;
  const jnExistsOnDisk = existsSync(targetJnAbs);
  const jnExists = !jnExistedAtStart && jnExistsOnDisk;
  if (jnExists && !violations.some((v) => v.startsWith(targetJnRel))) {
    violations.push(targetJnRel + "：DESIGNING 阶段严禁创建 .jn 实现文件");
  }

  // 3. FC-1 蓝图结构校验
  let fc1Ok = false;
  let fc1Reason: string | undefined;
  if (!existsSync(targetJniAbs)) {
    fc1Reason = "目标蓝图文件不存在：" + targetJniRel;
  } else {
    const jniText = readFileSync(targetJniAbs, "utf8");
    const v = validateBlueprintFile(jniText, targetJniAbs);
    fc1Ok = v.ok;
    fc1Reason = v.ok ? undefined : v.reason;
  }

  // 4. jenny check <targetModule>.jni --gc-policy=forbid --ai-json（返工回 DESIGNING 时临时隐藏上轮旧 .jn，避免新签名与旧实现误报配对错误，finally 字节还原）
  let checkCode = -1;
  let errorCount = 1;
  let warningCount = 0;
  let checkTail = "";
  if (fc1Ok) {
    const jennyEntry = resolveJennyEntry(worktreePath, env.repoRoot, opts.jennyScriptPath);
    const args = [jennyEntry, "check", targetJniRel, "--gc-policy=forbid", "--ai-json"];
    const label = "蓝图检查 jenny check";
    const cmdText = "node " + args.join(" ");
    t.log?.("▶ " + label + "：" + cmdText + "（目录 " + worktreePath + "）");
    const stashedJnBuf = jnExistedAtStart && jnExistsOnDisk ? readFileSync(targetJnAbs) : null;
    if (stashedJnBuf !== null) rmSync(targetJnAbs, { force: true });
    let r: NodeExecResult;
    try {
      r = await execNodeDirect(worktreePath, args, 180);
    } finally {
      if (stashedJnBuf !== null) writeFileSync(targetJnAbs, stashedJnBuf);
    }
    t.timings.push({ label, cmd: cmdText, code: r.code, ms: r.ms });
    t.log?.((r.code === 0 ? "✔ " : "✘ ") + label + "：退出码 " + r.code + " · 耗时 " + formatDurationMs(r.ms));
    checkCode = r.code;
    checkTail = tail(r.out, 30);
    try {
      const merged = mergeAiJsonDiagnostics(r.stdout, "");
      errorCount = merged.errorCount;
      warningCount = merged.warningCount;
      if (merged.errorCount > 0) checkTail = merged.healPrompt;
    } catch {
      errorCount = r.code === 0 ? 0 : 1;
    }
  } else {
    checkTail = fc1Reason ?? "FC-1 蓝图校验未通过";
  }

  const ok = violations.length === 0 && !jnExists && fc1Ok && checkCode === 0 && errorCount === 0;
  const parts: string[] = [];
  if (violations.length > 0) parts.push("写越界 " + violations.length + " 处");
  if (jnExists) parts.push("检测到禁止的 " + targetJnRel);
  if (!fc1Ok) parts.push("FC-1 未通过（" + (fc1Reason ?? "空壳蓝图") + "）");
  if (fc1Ok) parts.push("jenny check " + (checkCode === 0 && errorCount === 0 ? "通过" : "失败") + "（error=" + errorCount + ", warning=" + warningCount + "）");
  return {
    ok,
    violations,
    jnExists,
    fc1Ok,
    ...(fc1Reason === undefined ? {} : { fc1Reason }),
    checkCode,
    errorCount,
    warningCount,
    checkTail,
    summary: parts.join("；"),
  };
}

function parseStrictRunResult(
  runRes: NodeExecResult,
  jniText: string,
  targetJniAbs: string,
): { readonly passed: boolean; readonly summary: string; readonly totalCount: number; readonly passCount: number; readonly failCount: number } {
  try {
    const parsed = JSON.parse(runRes.stdout.trim()) as Record<string, unknown>;
    const summary = formatBlindTestFailureSummary(runRes.stdout, jniText, targetJniAbs);
    const handleLeaks = typeof parsed["handle_leaks"] === "number" ? parsed["handle_leaks"] : 0;
    const handleViolations = typeof parsed["handle_violations"] === "number" ? parsed["handle_violations"] : 0;
    const strictOk = handleLeaks === 0 && handleViolations === 0;
    const passed =
      runRes.code === 0 &&
      summary.checkStatus !== "failed" &&
      summary.failCount === 0 &&
      summary.unsupportedCount === 0 &&
      summary.totalCount > 0 &&
      strictOk;
    const extra = !strictOk ? `（handle_leaks=${handleLeaks}, handle_violations=${handleViolations}）` : "";
    return {
      passed,
      summary: summary.summaryText + extra,
      totalCount: summary.totalCount,
      passCount: summary.passCount,
      failCount: summary.failCount,
    };
  } catch (err) {
    return {
      passed: false,
      summary: "jenny run --strict-handles --json 失败（退出码 " + runRes.code + "，" + errLine(err) + "）",
      totalCount: 0,
      passCount: 0,
      failCount: 1,
    };
  }
}

export interface StdPreflightGateResult {
  readonly ok: boolean;
  readonly preflightCode: number;
  readonly preflightTail: string;
  readonly scopeViolations: string[];
  readonly checkCode: number;
  readonly checkErrorCount: number;
  readonly checkWarningCount: number;
  readonly checkTail: string;
  readonly runCode: number;
  readonly runPassed: boolean;
  readonly runSummary: string;
  readonly stdTestRan: boolean;
  readonly stdTestCode: number;
  readonly stdTestTail: string;
  readonly stdTestMs: number;
  readonly summary: string;
  readonly failureDetail: string;
}

/**
 * std_factory 轻量预检（不跑全仓 regress）：
 * 1. preflight.ts --task <taskId> --base <baseRef> --skip-impact --skip-census；
 * 2. FC-5 checkStdFactoryTaskScope；
 * 3. 配对 jenny.ts check <targetModule>.jni --gc-policy=forbid --ai-json（errorCount === 0）；
 * 4. 揭盲 jenny.ts run <targetModule>.jni --strict-handles --json（全绿、零泄漏/违例）；
 * 5. 可选 std_test_cmd（JENNY_STD_STAGE=preflight）。
 */
export async function runStdPreflightGate(
  env: GateEnv,
  worktreePath: string,
  opts: {
    readonly taskId: string;
    readonly targetModule: string;
    readonly handoffRel: string;
    readonly baseRef: string;
    readonly batchDirRel?: string;
    readonly stdTestCmd?: string;
    readonly jennyScriptPath?: string;
    readonly blueprintMode?: BlueprintMode;
  },
): Promise<StdPreflightGateResult> {
  const t = withTimings(env);
  const bpMode: BlueprintMode = opts.blueprintMode ?? "design";
  const targetJniRel = opts.targetModule + ".jni";
  const targetJnRel = opts.targetModule + ".jn";
  const targetJniAbs = join(worktreePath, targetJniRel);
  const targetJnAbs = join(worktreePath, targetJnRel);

  // 1. preflight.ts --skip-impact --skip-census
  const pfEntry = resolvePreflightEntry(worktreePath, env.repoRoot);
  const pfArgs = [pfEntry, "--task", opts.taskId, "--base", opts.baseRef, "--skip-impact", "--skip-census"];
  const pfCmdText = "node " + pfArgs.join(" ");
  t.log?.("▶ std 预检 preflight：" + pfCmdText + "（目录 " + worktreePath + "）");
  const pf = await execNodeDirect(worktreePath, pfArgs, 300);
  t.timings.push({ label: "std preflight", cmd: pfCmdText, code: pf.code, ms: pf.ms });
  t.log?.((pf.code === 0 ? "✔ " : "✘ ") + "std preflight：退出码 " + pf.code + " · 耗时 " + formatDurationMs(pf.ms));

  // 2. FC-5 改动范围守卫（merge-base 失败关闭；frozen 模式同步合并工作树未提交/未追踪改动）
  const mb = git(worktreePath, ["merge-base", opts.baseRef, "HEAD"]).out.trim();
  const scopeViolations: string[] = [];
  if (mb === "") {
    scopeViolations.push("FC-5 失败关闭：无法计算相对基准 " + opts.baseRef + " 的 merge-base，拒绝放行");
  } else {
    const changedSet = new Set<string>(
      git(worktreePath, ["diff", "--name-only", "-z", "--no-renames", mb, "HEAD"]).out.split("\0").filter((s) => s !== ""),
    );
    if (bpMode === "frozen") {
      // 合并相对 merge-base 的工作树脏改动（含已暂存与未暂存）与未追踪文件，堵住“工作树偷改 .jni 未暂存”
      for (const f of git(worktreePath, ["diff", "--name-only", "-z", "--no-renames", mb]).out.split("\0")) {
        if (f !== "") changedSet.add(f);
      }
      for (const f of git(worktreePath, ["ls-files", "--others", "--exclude-standard", "-z"]).out.split("\0")) {
        if (f !== "" && !f.startsWith(".orchestrator/") && f !== "jenny.code-workspace") changedSet.add(f);
      }
    }
    scopeViolations.push(
      ...checkStdFactoryTaskScope([...changedSet], {
        targetModule: opts.targetModule,
        taskId: opts.taskId,
        handoffRel: opts.handoffRel,
        ...(opts.batchDirRel === undefined ? {} : { batchDirRel: opts.batchDirRel }),
        blueprintMode: bpMode,
      }),
    );
  }

  // 3. 配对 jenny check --gc-policy=forbid --ai-json
  const jennyEntry = resolveJennyEntry(worktreePath, env.repoRoot, opts.jennyScriptPath);
  const chkArgs = [jennyEntry, "check", targetJniRel, "--gc-policy=forbid", "--ai-json"];
  const chkCmdText = "node " + chkArgs.join(" ");
  t.log?.("▶ 配对检查 jenny check：" + chkCmdText + "（目录 " + worktreePath + "）");
  const chk = await execNodeDirect(worktreePath, chkArgs, 180);
  t.timings.push({ label: "std jenny check", cmd: chkCmdText, code: chk.code, ms: chk.ms });
  t.log?.((chk.code === 0 ? "✔ " : "✘ ") + "std jenny check：退出码 " + chk.code + " · 耗时 " + formatDurationMs(chk.ms));

  let checkErrorCount = chk.code === 0 ? 0 : 1;
  let checkWarningCount = 0;
  let checkTail = tail(chk.out, 30);
  try {
    const jnText = existsSync(targetJnAbs) ? readFileSync(targetJnAbs, "utf8") : "";
    const merged = mergeAiJsonDiagnostics(chk.stdout, jnText);
    checkErrorCount = merged.errorCount;
    checkWarningCount = merged.warningCount;
    if (merged.errorCount > 0) checkTail = merged.healPrompt;
  } catch { /* 保留默认退出码口径 */ }

  // 4. 揭盲 jenny run --strict-handles --json
  const runArgs = [jennyEntry, "run", targetJniRel, "--strict-handles", "--json"];
  const runCmdText = "node " + runArgs.join(" ");
  t.log?.("▶ 揭盲执行 jenny run：" + runCmdText + "（目录 " + worktreePath + "）");
  const runRes = await execNodeDirect(worktreePath, runArgs, 300);
  t.timings.push({ label: "std jenny run", cmd: runCmdText, code: runRes.code, ms: runRes.ms });
  t.log?.((runRes.code === 0 ? "✔ " : "✘ ") + "std jenny run：退出码 " + runRes.code + " · 耗时 " + formatDurationMs(runRes.ms));

  const jniText = existsSync(targetJniAbs) ? readFileSync(targetJniAbs, "utf8") : "";
  const parsedRun = parseStrictRunResult(runRes, jniText, targetJniAbs);

  // 5. 可选 std_test_cmd（JENNY_STD_STAGE=preflight）
  let stdTestRan = false;
  let stdTestCode = 0;
  let stdTestTail = "";
  let stdTestMs = 0;
  if (opts.stdTestCmd !== undefined && opts.stdTestCmd.trim() !== "") {
    stdTestRan = true;
    const expanded = expandStdTestCmd(opts.stdTestCmd, {
      targetModule: opts.targetModule,
      targetJni: targetJniRel,
      taskId: opts.taskId,
      stage: "preflight",
    });
    t.log?.("▶ std_test_cmd（preflight）：" + expanded + "（目录 " + worktreePath + "）");
    const sr = await execCustomCommandCrossPlatform(worktreePath, expanded, 600, {
      JENNY_STD_TARGET_MODULE: opts.targetModule,
      JENNY_STD_STAGE: "preflight",
    });
    stdTestCode = sr.code;
    stdTestTail = tail(sr.out, 30);
    stdTestMs = sr.ms;
    t.timings.push({ label: "std_test_cmd(preflight)", cmd: expanded, code: sr.code, ms: sr.ms });
    t.log?.((sr.code === 0 ? "✔ " : "✘ ") + "std_test_cmd（preflight）：退出码 " + sr.code + " · 耗时 " + formatDurationMs(sr.ms));
  }

  const ok =
    pf.code === 0 &&
    scopeViolations.length === 0 &&
    chk.code === 0 &&
    checkErrorCount === 0 &&
    parsedRun.passed &&
    (!stdTestRan || stdTestCode === 0);

  const failures: string[] = [];
  if (pf.code !== 0) failures.push("preflight.ts 未通过（退出码 " + pf.code + "）：\n" + tail(pf.out, 20));
  if (scopeViolations.length > 0) failures.push("FC-5 改动越界：\n" + scopeViolations.map((v) => "  - " + v).join("\n"));
  if (chk.code !== 0 || checkErrorCount > 0) failures.push("配对 jenny check 未通过（error=" + checkErrorCount + "）：\n" + checkTail);
  if (!parsedRun.passed) failures.push("揭盲 jenny run 未通过：" + parsedRun.summary);
  if (stdTestRan && stdTestCode !== 0) failures.push("std_test_cmd 未通过（退出码 " + stdTestCode + "）：\n" + stdTestTail);

  const summary =
    "preflight=" + pf.code +
    "，FC-5=" + (scopeViolations.length === 0 ? "ok" : "违规 " + scopeViolations.length) +
    "，check(err=" + checkErrorCount + ",warn=" + checkWarningCount + ")" +
    "，run=" + (parsedRun.passed ? parsedRun.passCount + "/" + parsedRun.totalCount : "fail") +
    (stdTestRan ? "，std_test_cmd=" + stdTestCode + "(" + formatDurationMs(stdTestMs) + ")" : "");

  return {
    ok,
    preflightCode: pf.code,
    preflightTail: tail(pf.out, 30),
    scopeViolations,
    checkCode: chk.code,
    checkErrorCount,
    checkWarningCount,
    checkTail,
    runCode: runRes.code,
    runPassed: parsedRun.passed,
    runSummary: parsedRun.summary,
    stdTestRan,
    stdTestCode,
    stdTestTail,
    stdTestMs,
    summary,
    failureDetail: failures.join("\n\n"),
  };
}

export interface StdAcceptanceFacts {
  readonly tip: string;
  readonly mergeBase: string;
  readonly targetModule: string;
  readonly blueprintMode?: BlueprintMode;
  readonly changedFiles: string[];
  readonly scopeViolations: string[];
  readonly check: { readonly code: number; readonly errorCount: number; readonly warningCount: number; readonly tail: string };
  readonly run: { readonly code: number; readonly passed: boolean; readonly summary: string; readonly totalCount: number; readonly passCount: number; readonly failCount: number };
  readonly stdTest: { readonly ran: boolean; readonly cmd?: string; readonly code: number; readonly ms: number; readonly tail: string };
  readonly probes: { readonly ran: boolean; readonly script?: string; readonly code: number; readonly tail: string };
  readonly coderMetrics: readonly CoderMetricsSummary[];
  readonly reportIssues: readonly { readonly coderLabel: string; readonly issueKind: string; readonly missingOrConflict: string; readonly detail: string }[];
  readonly diagTransitions: readonly string[];
  readonly notes: string[];
}

/**
 * std_factory 验收事实计算（在对齐最新 baseRef 后的导出副本上执行）：
 * 不运行全仓 regress，只跑 FC-5、配对 jenny check --gc-policy=forbid、jenny run --strict-handles --json、
 * 可选 std_test_cmd（JENNY_STD_STAGE=accepting）、可选 probes_script，并聚合 std_telemetry.ts 编码器实测指标。
 */
export async function computeStdAcceptanceFacts(
  env: GateEnv,
  opts: {
    readonly batchId: string;
    readonly task: TaskSpec;
    readonly targetModule: string;
    readonly baseRef: string;
    readonly branch: string;
    readonly exportDir: string;
    readonly batchDirRel?: string;
    readonly stdTestCmd?: string;
    readonly jennyScriptPath?: string;
    readonly blueprintMode?: BlueprintMode;
  },
): Promise<StdAcceptanceFacts> {
  const t = withTimings(env);
  const bpMode: BlueprintMode = opts.blueprintMode ?? "design";
  const tip = git(env.repoRoot, ["rev-parse", opts.branch]).out.trim();
  const mergeBase = git(env.repoRoot, ["merge-base", opts.baseRef, opts.branch]).out.trim();
  const changedFiles = mergeBase === "" ? [] : git(env.repoRoot, ["diff", "--name-only", "-z", "--no-renames", mergeBase, opts.branch]).out.split("\0").filter((s) => s !== "");
  const scopeViolations = mergeBase === ""
    ? ["FC-5 失败关闭：无法计算相对基准 " + opts.baseRef + " 的 merge-base，拒绝放行"]
    : checkStdFactoryTaskScope(changedFiles, {
        targetModule: opts.targetModule,
        taskId: opts.task.id,
        handoffRel: opts.task.handoff_path,
        ...(opts.batchDirRel === undefined ? {} : { batchDirRel: opts.batchDirRel }),
        blueprintMode: bpMode,
      });

  const targetJniRel = opts.targetModule + ".jni";
  const targetJnRel = opts.targetModule + ".jn";
  const targetJniAbs = join(opts.exportDir, targetJniRel);
  const targetJnAbs = join(opts.exportDir, targetJnRel);
  const jennyEntry = resolveJennyEntry(opts.exportDir, env.repoRoot, opts.jennyScriptPath);

  // 1. 配对 jenny check --gc-policy=forbid --ai-json
  const chkArgs = [jennyEntry, "check", targetJniRel, "--gc-policy=forbid", "--ai-json"];
  const chkCmdText = "node " + chkArgs.join(" ");
  t.log?.("▶ 验收配对检查 jenny check：" + chkCmdText + "（目录 " + opts.exportDir + "）");
  const chk = await execNodeDirect(opts.exportDir, chkArgs, 180);
  t.timings.push({ label: "std accept check", cmd: chkCmdText, code: chk.code, ms: chk.ms });
  t.log?.((chk.code === 0 ? "✔ " : "✘ ") + "std accept check：退出码 " + chk.code + " · 耗时 " + formatDurationMs(chk.ms));
  let checkErrorCount = chk.code === 0 ? 0 : 1;
  let checkWarningCount = 0;
  let checkTail = tail(chk.out, 30);
  try {
    const jnText = existsSync(targetJnAbs) ? readFileSync(targetJnAbs, "utf8") : "";
    const merged = mergeAiJsonDiagnostics(chk.stdout, jnText);
    checkErrorCount = merged.errorCount;
    checkWarningCount = merged.warningCount;
    if (merged.errorCount > 0) checkTail = merged.healPrompt;
  } catch { /* ignore */ }

  // 2. 揭盲 jenny run --strict-handles --json
  const runArgs = [jennyEntry, "run", targetJniRel, "--strict-handles", "--json"];
  const runCmdText = "node " + runArgs.join(" ");
  t.log?.("▶ 验收揭盲执行 jenny run：" + runCmdText + "（目录 " + opts.exportDir + "）");
  const runRes = await execNodeDirect(opts.exportDir, runArgs, 300);
  t.timings.push({ label: "std accept run", cmd: runCmdText, code: runRes.code, ms: runRes.ms });
  t.log?.((runRes.code === 0 ? "✔ " : "✘ ") + "std accept run：退出码 " + runRes.code + " · 耗时 " + formatDurationMs(runRes.ms));
  const jniText = existsSync(targetJniAbs) ? readFileSync(targetJniAbs, "utf8") : "";
  const parsedRun = parseStrictRunResult(runRes, jniText, targetJniAbs);

  // 3. 可选 std_test_cmd（JENNY_STD_STAGE=accepting）
  let stdTest: StdAcceptanceFacts["stdTest"] = { ran: false, code: 0, ms: 0, tail: "" };
  if (opts.stdTestCmd !== undefined && opts.stdTestCmd.trim() !== "") {
    const expanded = expandStdTestCmd(opts.stdTestCmd, {
      targetModule: opts.targetModule,
      targetJni: targetJniRel,
      taskId: opts.task.id,
      stage: "accepting",
    });
    t.log?.("▶ std_test_cmd（accepting）：" + expanded + "（目录 " + opts.exportDir + "）");
    const sr = await execCustomCommandCrossPlatform(opts.exportDir, expanded, 600, {
      JENNY_STD_TARGET_MODULE: opts.targetModule,
      JENNY_STD_STAGE: "accepting",
    });
    t.timings.push({ label: "std_test_cmd(accepting)", cmd: expanded, code: sr.code, ms: sr.ms });
    t.log?.((sr.code === 0 ? "✔ " : "✘ ") + "std_test_cmd（accepting）：退出码 " + sr.code + " · 耗时 " + formatDurationMs(sr.ms));
    stdTest = { ran: true, cmd: expanded, code: sr.code, ms: sr.ms, tail: tail(sr.out, 30) };
  }

  // 4. 可选 probes_script
  let probes: StdAcceptanceFacts["probes"] = { ran: false, code: 0, tail: "" };
  if (opts.task.probes_script !== undefined && opts.task.probes_script.trim() !== "") {
    const pCmd = opts.task.probes_script.trim();
    t.log?.("▶ probes_script：" + pCmd + "（目录 " + opts.exportDir + "）");
    const pr = await execCustomCommandCrossPlatform(opts.exportDir, pCmd, 600, {
      GIT_DIR: join(env.repoRoot, ".git"),
      JENNY_STD_TARGET_MODULE: opts.targetModule,
      JENNY_STD_STAGE: "accepting",
    });
    t.timings.push({ label: "probes_script", cmd: pCmd, code: pr.code, ms: pr.ms });
    t.log?.((pr.code === 0 ? "✔ " : "✘ ") + "probes_script：退出码 " + pr.code + " · 耗时 " + formatDurationMs(pr.ms));
    probes = { ran: true, script: pCmd, code: pr.code, tail: tail(pr.out, 30) };
  }

  // 5. 聚合 std_telemetry.ts 编码器指标与轨迹摘要
  const attempts = readTaskAttempts(env.repoRoot, opts.batchId, opts.task.id);
  const coderMetrics = summarizeCoderMetrics(attempts);
  const reportIssues = attempts
    .filter((a) => a.reply_kind === "report_issue" && a.report_issue !== null)
    .map((a) => ({
      coderLabel: a.coder_label,
      issueKind: a.report_issue!.issue_kind,
      missingOrConflict: a.report_issue!.missing_or_conflict,
      detail: a.report_issue!.detail,
    }));

  const diagTransitions: string[] = [];
  const byCoder = new Map<string, string[]>();
  for (const a of attempts) {
    if (a.phase === "shadow_final_eval") continue;
    const step =
      a.reply_kind === "report_issue"
        ? "REPORT_ISSUE(" + (a.report_issue?.issue_kind ?? "?") + ")"
        : a.reply_kind !== "code"
          ? a.reply_kind.toUpperCase()
          : a.check_result !== null && !a.check_result.passed
            ? "CHECK_ERR(" + (a.check_result.error_codes.join(",") || "err=" + a.check_result.error_count) + ")"
            : a.blind_test_result !== null && !a.blind_test_result.passed
              ? "BLIND_FAIL(" + a.blind_test_result.pass_count + "/" + a.blind_test_result.total_count + ")"
              : "PASS";
    let arr = byCoder.get(a.coder_label);
    if (arr === undefined) { arr = []; byCoder.set(a.coder_label, arr); }
    arr.push("#" + a.seq + ":" + step);
  }
  for (const [label, seqSteps] of byCoder) {
    diagTransitions.push(label + ": " + seqSteps.join(" -> "));
  }

  const notes: string[] = [];
  if (attempts.length === 0) notes.push("未读取到 attempts.jsonl 编码遥测记录");

  return {
    tip,
    mergeBase,
    targetModule: opts.targetModule,
    blueprintMode: bpMode,
    changedFiles,
    scopeViolations,
    check: { code: chk.code, errorCount: checkErrorCount, warningCount: checkWarningCount, tail: checkTail },
    run: { code: runRes.code, passed: parsedRun.passed, summary: parsedRun.summary, totalCount: parsedRun.totalCount, passCount: parsedRun.passCount, failCount: parsedRun.failCount },
    stdTest,
    probes,
    coderMetrics,
    reportIssues,
    diagTransitions,
    notes,
  };
}

export function stdFactsVerdict(f: StdAcceptanceFacts): { reworkItems: string[]; hardBlockers: string[] } {
  const reworkItems: string[] = [];
  const hardBlockers: string[] = [];
  if (f.scopeViolations.length > 0) {
    const msg = "FC-5 改动越界（" + f.scopeViolations.slice(0, 5).join("；") + "）";
    reworkItems.push(msg);
    hardBlockers.push(msg);
  }
  if (f.check.code !== 0 || f.check.errorCount > 0) {
    const msg = "配对 jenny check --gc-policy=forbid 未通过（退出码 " + f.check.code + "，错误 " + f.check.errorCount + "）";
    reworkItems.push(msg);
    hardBlockers.push(msg);
  }
  if (!f.run.passed) {
    const msg = "揭盲 jenny run --strict-handles --json 未通过：" + f.run.summary;
    reworkItems.push(msg);
    hardBlockers.push(msg);
  }
  if (f.stdTest.ran && f.stdTest.code !== 0) {
    const msg = "std_test_cmd（accepting）未通过（退出码 " + f.stdTest.code + "）";
    reworkItems.push(msg);
    hardBlockers.push(msg);
  }
  if (f.probes.ran && f.probes.code !== 0) {
    const msg = "probes_script 未通过（" + f.probes.script + "，退出码 " + f.probes.code + "）";
    reworkItems.push(msg);
    hardBlockers.push(msg);
  }
  return { reworkItems, hardBlockers };
}

export function renderStdAcceptanceFacts(f: StdAcceptanceFacts): string {
  const L: string[] = [];
  const fv = stdFactsVerdict(f);
  const modeTag = f.blueprintMode === undefined ? "" : "，蓝图模式 `" + f.blueprintMode + "`";
  L.push("验收对象提交：" + f.tip.slice(0, 8) + "（相对 merge-base " + f.mergeBase.slice(0, 8) + "，目标模块 `" + f.targetModule + "`" + modeTag + "，改动 " + f.changedFiles.length + " 个文件）");
  if (fv.reworkItems.length > 0) {
    L.push("⚠️ 主控实测发现以下硬阻断/异常项（标【硬红线】者严禁直接给 PASS）：");
    for (const item of fv.reworkItems) L.push("  - 【硬红线】" + item);
  }
  L.push("- FC-5 范围守卫：" + (f.scopeViolations.length === 0 ? "通过（零越界）" : "失败（" + f.scopeViolations.join("；") + "）"));
  L.push("- 配对 `jenny check --gc-policy=forbid`：" + (f.check.code === 0 && f.check.errorCount === 0 ? "通过" : "失败（退出码 " + f.check.code + "）") + "（error=" + f.check.errorCount + "，warning=" + f.check.warningCount + "）");
  L.push("- 揭盲 `jenny run --strict-handles --json`：" + (f.run.passed ? "通过" : "失败") + "（" + f.run.summary + "）");
  L.push("- `std_test_cmd`（accepting）：" + (f.stdTest.ran ? (f.stdTest.code === 0 ? "通过" : "失败（退出码 " + f.stdTest.code + "）") + "，耗时 " + formatDurationMs(f.stdTest.ms) : "未配置"));
  L.push("- `probes_script`：" + (f.probes.ran ? f.probes.script + " 退出码 " + f.probes.code : "无"));
  if (f.coderMetrics.length > 0) {
    L.push("- AI 编码器实测指标（`std_telemetry.ts`）：");
    for (const m of f.coderMetrics) {
      L.push(
        "  · `" + m.coderLabel + "` (" + m.coderRole + " / " + m.cli + " / " + m.model +
        ")：Static Pass@1=" + (m.staticPassAt1 ? "✅" : "❌") +
        "，Functional Pass@1=" + (m.functionalPassAt1 ? "✅" : "❌") +
        "，Final=" + (m.finalFunctionalPass ? "✅" : "❌") +
        "，CompileHeal=" + m.compileHealRoundsUsed +
        "，BlindHeal=" + m.blindHealRoundsUsed +
        "，SHR=" + (m.shrFirstDraftHit ? "命中" : "0") +
        "，Cost=$" + m.totalCostUsd.toFixed(4),
      );
    }
  }
  if (f.diagTransitions.length > 0) {
    L.push("- 诊断转移摘要：");
    for (const d of f.diagTransitions) L.push("  · " + d);
  }
  if (f.reportIssues.length > 0) {
    L.push("- 模型上报 `report_issue` 记录：");
    for (const r of f.reportIssues) L.push("  · `" + r.coderLabel + "` [" + r.issueKind + "] " + r.missingOrConflict + " — " + r.detail);
  }
  if (f.stdTest.ran && f.stdTest.code !== 0 && f.stdTest.tail !== "") {
    L.push("- `std_test_cmd` 失败输出尾部：\n```\n" + f.stdTest.tail + "\n```");
  }
  for (const n of f.notes) L.push("- [工具提示] " + n);
  return L.join("\n");
}
