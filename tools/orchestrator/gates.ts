// ============================================================================
// gates —— 主控确定性门禁与事实计算（设计 §4.2、附录 A.3 #1）
//
// 绝不盲信 LLM 回执里的数字：PREFLIGHT 与 ACCEPTING 事实都由主控自己跑脚本、读退出码与输出。
// 所有命令经 WorkerRunner.runCommand 执行（V3 SshRunner 可原样复用）；git 操作在主控本机。
//   PREFLIGHT  preflight.ts（0 / 1 / 2 三种退出码）+ 全量 regress + --catalog
//              （批次开关 skip_regress 且改动全在回归中性路径内时不跑全量 regress；上一轮全绿的那棵树与当前树只差中性路径时复用其 42 项）
//   ACCEPTING  与最新基准对齐后的导出副本上：唯一一次 regress --full --with-cli（PREFLIGHT 全绿结果可沿用时只补跑 E16x）、--catalog、
//              patch_census、impact_scan、新种子 fuzz、probes_script、
//              formal_check（PREFLIGHT 第 9 项同提交结果直接复用；否则改动触及 formal/ 时才在导出副本跑一次）
// ============================================================================

import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formalModeFor, git, impactBaseCacheArgs, parsePredict, type Predict } from "../preflight.ts";
import { formatDurationMs } from "./plan_sync.ts";
import { isFormalItemState, isPreflightFormalSummary, type FormalItemState, type PreflightFormalSummary, type PreflightRegressSummary, type TaskSpec, type WorkerRunner } from "./types.ts";

export const BOT_IDENT = ["-c", "user.name=Jenny Orchestrator", "-c", "user.email=orchestrator@jenny.invalid"] as const;

/** 受影响目录：改动触到这些路径才跑 impact_scan / fuzz */
const IMPACT_DIRS = ["compiler/src/", "library/", "docs/design/specs/"];
const FUZZ_DIRS = ["compiler/src/", "compiler/runtime/", "library/"];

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

const tail = (s: string, n = 40): string => {
  const ls = s.trim().split("\n");
  return ls.slice(-n).join("\n");
};

// ---------------------------------------------------------------------------
// 回归开关 skip_regress（T-20261130-skip-regress-switch）：纯文档任务不跑主控回归；改动触及回归输入时失败关闭、照常全量
// ---------------------------------------------------------------------------

/**
 * 回归（regress 42 项与 E16x 交叉校验）不读的路径。2026-11-30 逐项核对 regress.ts、spec_corpus.ts 与各项脚本的读入：
 * 会读的 docs/ 子树是 docs/design/specs/（规范语料、审计、清单）、docs/design/memory/（--catalog 读 draft/）、docs/ledger/（E42）、
 * docs/tests/ 下的 .cases / .py / .ts 与 *_probes/ 目录（E20、E28、E32、E33、E36）；其余 docs/ 与根目录 MEMORY.md 不进任何一项。
 * 新增回归项读入新的文档路径时须同步收紧本函数（regress 读入的变化即本表的变化）。
 */
export function isRegressNeutralPath(p: string): boolean {
  if (p === "MEMORY.md") return true;
  if (!p.startsWith("docs/")) return false;
  if (["docs/design/specs/", "docs/design/memory/", "docs/design/archive/", "docs/ledger/"].some((d) => p.startsWith(d))) return false;
  if (p.startsWith("docs/tests/")) return /^docs\/tests\/[^/]+\.md$/.test(p);
  return true;
}

/** skip_regress 打开时的判定：改动非空且全部中性才跳过；否则返回触及回归输入的文件（失败关闭） */
export function regressSkipDecision(requested: boolean, changed: readonly string[]): { skip: boolean; blocking: string[] } {
  if (!requested) return { skip: false, blocking: [] };
  const blocking = changed.filter((f) => !isRegressNeutralPath(f));
  return { skip: blocking.length === 0 && changed.length > 0, blocking };
}

/**
 * 回归结果能否沿用到另一棵树（T-20261130-regress-reuse-docs）：两棵树的差异全在回归中性路径内（空差异即同一棵树）。
 * 判据只看树内容：regress 只读工作树文件，所以其间有合并提交也无妨；改名按“删旧加新”两条路径分别判定。git 出错时失败关闭。
 */
export function regressReusable(wt: string, fromCommit: string, toCommit: string): { ok: boolean; files: string[] } {
  const d = git(wt, ["diff", "--name-only", "--no-renames", fromCommit, toCommit]);
  if (d.code !== 0) return { ok: false, files: [] };
  const files = d.out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  return { ok: files.every(isRegressNeutralPath), files };
}

/** 开关失效说明（日志与事实块共用） */
export function regressSwitchVoidText(blocking: readonly string[]): string {
  return "skip_regress 已打开，但改动触及回归输入（" + blocking.length + " 个：" + blocking.slice(0, 5).join("、") + (blocking.length > 5 ? "…" : "") + "），照常跑全量";
}

const regressSummary = (out: string): { ok: boolean; text: string } => {
  const m = /(\d+)\s*\/\s*(\d+)\s*项通过/.exec(out);
  return m === null ? { ok: false, text: "（输出里没有“N / M 项通过”汇总行）" } : { ok: m[1] === m[2] && Number(m[2]) > 0, text: m[1] + "/" + m[2] };
};

// ---------------------------------------------------------------------------
// PREFLIGHT
// ---------------------------------------------------------------------------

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
  /** 全量 regress 全绿时的分项结果与实测 HEAD，供 ACCEPTING 同一棵树复用 */
  regressCache?: PreflightRegressSummary;
  /** 按批次开关 skip_regress 跳过了全量 regress */
  regressSkipped?: boolean;
  /** 复用了上一轮在哪个提交上实测的全绿 42 项（其后改动都在回归中性路径内） */
  regressReusedFrom?: string;
  /** skip_regress 打开但改动触及回归输入、开关失效时的说明 */
  regressSwitchVoid?: string;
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

export async function runPreflightGate(env0: GateEnv, o: { worktree: string; taskId: string; baseRef: string; timeoutSec?: number; skipRegress?: boolean; previousRegress?: PreflightRegressSummary }): Promise<PreflightGateResult> {
  const env = withTimings(env0);
  let sw: { skip: boolean; blocking: string[] } = { skip: false, blocking: [] };
  let changedCount = 0;
  if (o.skipRegress === true) {
    const mb = git(o.worktree, ["merge-base", o.baseRef, "HEAD"]).out.trim();
    const changed = mb === "" ? [] : git(o.worktree, ["diff", "--name-only", "--no-renames", mb, "HEAD"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
    changedCount = changed.length;
    sw = regressSkipDecision(true, mb === "" ? ["（找不到 merge-base）"] : changed);
    if (!sw.skip) env.log?.("⚠ " + regressSwitchVoidText(sw.blocking.length > 0 ? sw.blocking : ["（改动为空）"]));
  }
  const voidNote = o.skipRegress === true && !sw.skip ? { regressSwitchVoid: regressSwitchVoidText(sw.blocking.length > 0 ? sw.blocking : ["（改动为空）"]) } : {};
  const t = o.timeoutSec ?? 1800;
  const report = join(mkdtempSync(join(tmpdir(), "jenny_orch_pf_")), "preflight.json");
  try {
    const pf = await timedCmd(env, "preflight", o.worktree, "node tools/preflight.ts --task " + shq(o.taskId) + " --base " + shq(o.baseRef) + " --json " + shq(report), t);
    const pfOut = pf.stdout + (pf.stderr === "" ? "" : "\n" + pf.stderr);
    // 第 9 项摘要：退出码 0 / 1 / 2 都尽量读（报告在 finally 里随临时目录删除）
    const pfReport = readJsonFile(report);
    const items = preflightItemTimes(pfReport);
    if (items !== "") env.log?.("↳ preflight 分项耗时：" + items);
    const formal = readPreflightFormal(pfReport);
    const fm = formal === null ? {} : { formal };
    if (pf.code === 2) return { outcome: "impact2", preflightCode: 2, tail: tail(pfOut, 60), ...fm, ...voidNote };
    if (pf.code !== 0) return { outcome: "fail", preflightCode: pf.code, tail: tail(pfOut, 60), ...fm, ...voidNote };
    if (sw.skip) {
      env.log?.("⏭ regress：按批次开关 skip_regress 跳过（改动 " + changedCount + " 个文件都不在回归输入范围）");
      const cat0 = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
      if (cat0.code !== 0) return { outcome: "fail", preflightCode: 0, regress: "跳过（skip_regress）", catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(cat0.stdout + "\n" + cat0.stderr, 30), ...fm };
      return { outcome: "pass", preflightCode: 0, regress: "跳过（skip_regress）", catalogOk: true, tail: "", regressSkipped: true, ...fm };
    }
    // 上一轮全绿的 42 项能否沿用：那棵树与当前树之间只差回归中性路径（返工只改文档、对齐基准只带来文档）
    const prev = o.previousRegress;
    if (prev !== undefined && prev.suites.length > 0 && prev.suites.every((s) => s.ok)) {
      const head0 = git(o.worktree, ["rev-parse", "HEAD"]).out.trim();
      const ru = regressReusable(o.worktree, prev.headCommit, head0);
      if (ru.ok && /^[0-9a-f]{40}$/.test(head0)) {
        const short = prev.headCommit.slice(0, 8);
        env.log?.("♻ regress：复用 " + short + " 的全绿结果（其后改动 " + ru.files.length + " 个文件都不在回归输入范围）");
        const catR = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
        const text = prev.summary + "（复用 " + short + "）";
        if (catR.code !== 0) return { outcome: "fail", preflightCode: 0, regress: text, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(catR.stdout + "\n" + catR.stderr, 30), ...fm, ...voidNote };
        return { outcome: "pass", preflightCode: 0, regress: text, catalogOk: true, tail: "", regressReusedFrom: prev.headCommit, regressCache: { headCommit: prev.headCommit, summary: prev.summary, suites: prev.suites.map((s) => ({ ...s })) }, ...fm, ...voidNote };
      }
    }
    const rg = await timedCmd(env, "regress", join(o.worktree, "compiler"), "node tools/regress.ts", t);
    const slow = slowestRegressSuites(rg.stdout);
    if (slow !== "") env.log?.("↳ regress 最慢 5 项：" + slow);
    const rs = regressSummary(rg.stdout);
    if (rg.code !== 0 || !rs.ok) return { outcome: "fail", preflightCode: 0, regress: rs.text, tail: "regress 未全绿（退出码 " + rg.code + "）：\n" + tail(rg.stdout + "\n" + rg.stderr, 50), ...fm, ...voidNote };
    const cat = await timedCmd(env, "regress --catalog", join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
    if (cat.code !== 0) return { outcome: "fail", preflightCode: 0, regress: rs.text, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(cat.stdout + "\n" + cat.stderr, 30), ...fm, ...voidNote };
    const head = git(o.worktree, ["rev-parse", "HEAD"]).out.trim();
    const suites = parseRegressSuites(rg.stdout);
    const rc = /^[0-9a-f]{40}$/.test(head) && suites.length > 0 && suites.every((s) => s.ok) ? { regressCache: { headCommit: head, summary: rs.text, suites } } : {};
    return { outcome: "pass", preflightCode: 0, regress: rs.text, catalogOk: true, tail: "", ...fm, ...rc, ...voidNote };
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

export interface AcceptanceFacts {
  tip: string;
  mergeBase: string;
  changedFiles: string[];
  /** 导出副本路径（验收线的工作目录）；用完由调用方清理 */
  exportDir: string;
  /** 基线（merge-base）只读导出副本路径，供验收线对照判断缺陷是否本单引入（P16）；用完由调用方清理 */
  baseDir?: string;
  regressFull: { code: number; summary: string; /** 分项结果（验收线核对实施方报的单项数字用，免重跑） */ suites?: RegressSuite[]; /** 42 项复用了 PREFLIGHT 哪个提交的实测（只补跑 E16x）；没有复用时缺省 */ reusedFrom?: string; /** 按批次开关 skip_regress 没跑 */ skipped?: boolean };
  catalog: { code: number };
  census: { ran: boolean; code?: number; total?: string };
  impact: { ran: boolean; code?: number; compared?: number; unexpected: string[]; predictSource?: string };
  fuzz: { ran: boolean; seed?: number; code?: number; memoryDefects?: number; typeDefects?: number; /** R5b：变异后不可达语句变多的变异体数（须为 0；fuzz.ts 据此也会非零退出） */ deadIntroduced?: number; /** 有健全性缺陷时的缺陷行与最小化程序（fuzz --show 输出，截掉统计尾部） */ defects?: string; /** 有健全性缺陷时主控在基线与待验两侧重放缺陷程序的分流结论（A-gate） */ triage?: FuzzTriage };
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

/** 编排器自己的 plan.md / runs/ 同步提交只改这里；PREFLIGHT 之后只有这类提交时仍算“同提交”（formal 结果与它们无关） */
const ORCH_SYNC_PREFIX = "docs/orchestrator/";

/**
 * PREFLIGHT 的 formal 摘要能否用于验收对象 tip：headCommit === tip；或 headCommit 是 tip 的祖先、其间没有合并提交、
 * 且其间改动全在 docs/orchestrator/ 下（迁移 PREFLIGHT → ACCEPTING 时编排器提交的 plan.md 同步）。
 * 验收前合并对齐产生的新合并提交一律不算，按触点重跑。
 */
export function formalCacheUsable(wt: string, headCommit: string, tip: string): boolean {
  if (headCommit === tip) return true;
  if (git(wt, ["merge-base", "--is-ancestor", headCommit, tip]).code !== 0) return false;
  if (git(wt, ["rev-list", "--merges", headCommit + ".." + tip]).out.trim() !== "") return false;
  const d = git(wt, ["diff", "--name-only", "--no-renames", headCommit, tip]);
  if (d.code !== 0) return false;
  return d.out.split("\n").map((s) => s.trim()).filter((s) => s !== "").every((f) => f.startsWith(ORCH_SYNC_PREFIX));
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

async function runReplay(env: TimedEnv, label: string, tree: string, manifest: string, out: string, timeoutSec: number): Promise<ReplaySide> {
  const r = await timedCmd(env, label, tree, "node " + shq(REPLAY_SCRIPT) + " --tree " + shq(tree) + " --manifest " + shq(manifest) + " --json " + shq(out), timeoutSec);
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
export async function triageFuzzDefects(
  env: GateEnv,
  o: { exportDir: string; baseDir: string; defectsDir: string; expected: { memory: number; type: number }; timeoutSec: number },
): Promise<FuzzTriage> {
  try {
    return await triageInner(withTimings(env), o);
  } catch (e) {
    return { outcome: "not_all_baseline", items: [], reason: "基线重放意外出错（" + String((e as Error)?.message ?? e).split("\n")[0] + "），按本单新引入处理" };
  }
}

async function triageInner(
  env: TimedEnv,
  o: { exportDir: string; baseDir: string; defectsDir: string; expected: { memory: number; type: number }; timeoutSec: number },
): Promise<FuzzTriage> {
  const manifest = join(o.defectsDir, "defects.json");
  const notAll = (items: FuzzTriageItem[], reason: string): FuzzTriage => ({ outcome: "not_all_baseline", items, reason });
  if (!existsSync(manifest)) return notAll([], "fuzz 没有写出缺陷清单 defects.json（导出副本的 fuzz.ts 不支持 --out 清单），无法重放，按本单新引入处理");
  let entries: { id: string; kind: string; unit: string; desc: string; main: string; files: { name: string; text: string }[] }[];
  try {
    const m = JSON.parse(readFileSync(manifest, "utf8")) as { defects?: unknown };
    if (!Array.isArray(m.defects)) throw new Error("缺 defects 数组");
    entries = (m.defects as Record<string, unknown>[]).map((x) => ({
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
  const nMem = entries.filter((e) => e.kind === "memory").length;
  const nType = entries.filter((e) => e.kind === "type").length;
  if (nMem !== o.expected.memory || nType !== o.expected.type || nMem + nType !== entries.length) {
    return notAll(blank("error", "未重放", "未重放"), "缺陷清单（内存 " + nMem + " / 类型 " + nType + "，共 " + entries.length + " 条）与 fuzz 汇总的健全性缺陷（内存 " + o.expected.memory + " / 类型 " + o.expected.type + "）不符，按本单新引入处理");
  }
  if (o.baseDir === "") return notAll(blank("error", "未重放", "未重放"), "没有 merge-base 基线副本，无法对照，按本单新引入处理");
  const t = Math.min(o.timeoutSec, 900);
  const cand = await runReplay(env, "fuzz 基线重放（待验侧）", o.exportDir, manifest, join(o.defectsDir, "replay_candidate.json"), t);
  const base = await runReplay(env, "fuzz 基线重放（基线侧）", o.baseDir, manifest, join(o.defectsDir, "replay_base.json"), t);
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
export function renderTriage(tr: FuzzTriage, o: { programs?: boolean } = {}): string {
  const L: string[] = [];
  L.push("主控基线重放（A-gate，逐条重放 fuzz 缺陷程序，两侧各用自己树的检查器与参考执行，判定口径同 fuzz）：" + (tr.outcome === "all_baseline" ? "全部为基线既有" : "不能确认全部为基线既有——" + tr.reason) + "；" + triageCounts(tr));
  for (const x of tr.items) {
    L.push("  · " + x.id + "（" + (x.kind === "memory" ? "内存" : x.kind === "type" ? "类型" : x.kind) + "，种子单元 " + x.unit + (x.desc === "" ? "" : "，变异「" + x.desc + "」") + "）：待验侧 " + x.candidate + "；基线侧 " + x.base + " → **" + TRIAGE_LABEL[x.cls] + "**");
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

export async function computeAcceptanceFacts(
  env0: GateEnv,
  o: { worktree: string; task: TaskSpec; baseRef: string; tip: string; timeoutSec?: number; allocateSeed: () => number; preflightFormal?: PreflightFormalSummary; preflightRegress?: PreflightRegressSummary; skipRegress?: boolean },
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
    // 1 regress --full --with-cli（已对齐最新基准的提交上唯一一次最高档回归）、--catalog
    //   PREFLIGHT 在同一棵树上已全绿跑过 42 项（判据同 formal 复用：提交相同，或其后只有编排器 plan.md 同步提交、无合并）时，
    //   复用那 42 项分项结果，只补跑 --full 独有的 E16x 交叉校验（T-20261130-regress-speedup）
    const pr = o.preflightRegress;
    const sw = regressSkipDecision(o.skipRegress === true, changed);
    if (o.skipRegress === true && !sw.skip) {
      const msg = regressSwitchVoidText(sw.blocking.length > 0 ? sw.blocking : ["（改动为空）"]);
      env.log?.("⚠ " + msg);
      notes.push(msg);
    }
    if (sw.skip) {
      env.log?.("⏭ regress --full --with-cli：按批次开关 skip_regress 跳过（改动 " + changed.length + " 个文件都不在回归输入范围）");
      facts.regressFull = { code: 0, summary: "（批次开关 skip_regress：改动 " + changed.length + " 个文件都不在回归输入范围，主控未跑 42 项与 E16x）", suites: [], skipped: true };
    } else if (pr !== undefined && pr.suites.length > 0 && pr.suites.every((s) => s.ok) && regressReusable(o.worktree, pr.headCommit, o.tip).ok) {
      const x = await timedCmd(env, "E16x 交叉校验（--full --with-cli）", compilerDir, "node tools/spec_corpus.ts --cross-check --with-cli", t);
      const last = (x.stdout.trim().split("\n").pop() ?? "").trim();
      const e16x = { id: "E16x", name: "语料交叉校验（--full --with-cli）", ok: x.code === 0, detail: last };
      facts.regressFull = {
        code: x.code === 0 ? 0 : 1,
        summary: pr.summary + "（42 项复用 PREFLIGHT 在 " + pr.headCommit.slice(0, 8) + " 上的实测；E16x 本次实跑" + (x.code === 0 ? "通过" : "未通过（退出码 " + x.code + "）") + "）",
        suites: [...pr.suites, e16x],
        reusedFrom: pr.headCommit,
      };
    } else {
      const rg = await timedCmd(env, "regress --full --with-cli", compilerDir, "node tools/regress.ts --full --with-cli", t);
      const slow = slowestRegressSuites(rg.stdout);
      if (slow !== "") env.log?.("↳ regress 最慢 5 项：" + slow);
      const suites = parseRegressSuites(rg.stdout);
      facts.regressFull = { code: rg.code, summary: regressSummary(rg.stdout).text, suites };
      if (rg.code === 0 && !regressSummary(rg.stdout).ok) { facts.regressFull = { code: 1, summary: "汇总行不是全绿：" + regressSummary(rg.stdout).text, suites }; }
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
      const jsonDir = mkdtempSync(join(tmpdir(), "jenny_orch_impact_"));
      try {
        const out = join(jsonDir, "impact.json");
        // 参数顺序：前者是基准树根，后者是当前树根
        const cacheArgs = impactBaseCacheArgs(env.repoRoot, mb).map(shq).join(" ");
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
    // 3 新种子 fuzz（改动触及检查器 / 运行时 / 库）
    if (changed.some((f) => FUZZ_DIRS.some((d) => f.startsWith(d)))) {
      const seed = o.allocateSeed();
      // --out：fuzz 写出全部缺陷的最小化程序与清单 defects.json，有健全性缺陷时据此在两侧重放（A-gate）
      const defectsDir = mkdtempSync(join(tmpdir(), "jenny_orch_fuzzout_"));
      try {
        const f = await timedCmd(env, "fuzz", compilerDir, "node tools/fuzz.ts --n 3000 --seed " + seed + " --show 3 --out " + shq(defectsDir), t);
        const m = /健全性缺陷\s*(\d+)（内存）\s*\/\s*(\d+)（类型）/.exec(f.stdout);
        const r5b = /变异后不可达语句变多的变异体\s*(\d+)/.exec(f.stdout);
        facts.fuzz = { ran: true, seed, code: f.code };
        if (r5b !== null) facts.fuzz.deadIntroduced = Number(r5b[1]);
        if (m !== null) {
          facts.fuzz.memoryDefects = Number(m[1]);
          facts.fuzz.typeDefects = Number(m[2]);
          if (Number(m[1]) + Number(m[2]) > 0) { const det = extractFuzzDefects(f.stdout); if (det !== "") facts.fuzz.defects = det; }
          // 健全性缺陷是 0 / 0 但 fuzz 非零退出（如 R5b 不可达语句增加）：不当成通过，factsVerdict 会判不达标
          if (f.code !== 0 && Number(m[1]) + Number(m[2]) === 0) notes.push("fuzz 退出码 " + f.code + "，健全性缺陷 0 / 0，但 R5b（变异后不可达语句变多）= " + (r5b === null ? "未解析到" : r5b[1]) + "：" + tail(f.stdout + f.stderr, 3));
        }
        else if (f.code !== 0) { facts.fuzz.memoryDefects = 1; facts.fuzz.typeDefects = 0; notes.push("fuzz 退出码 " + f.code + " 且无法解析缺陷数，按健全性缺陷 ≥ 1 处理：" + tail(f.stdout + f.stderr, 4)); }
        else { facts.fuzz.memoryDefects = 0; facts.fuzz.typeDefects = 0; }
        const sound = (facts.fuzz.memoryDefects ?? 0) + (facts.fuzz.typeDefects ?? 0);
        if (sound > 0) {
          linkNodeModules(env.repoRoot, exportDir);
          facts.fuzz.triage = await triageFuzzDefects(env, { exportDir, baseDir, defectsDir, expected: { memory: facts.fuzz.memoryDefects ?? 0, type: facts.fuzz.typeDefects ?? 0 }, timeoutSec: t });
        }
      } finally { rmSync(defectsDir, { recursive: true, force: true }); }
    }
    // 4 probes_script：在导出副本里跑，带 GIT_DIR 指向主仓 .git（导出副本没有 .git）
    if (o.task.probes_script !== undefined) {
      const p = await timedCmd(env, "probes_script", exportDir, "GIT_DIR=" + shq(gitCommonDir(env.repoRoot)) + " node " + shq(o.task.probes_script), t);
      facts.probes = { ran: true, script: o.task.probes_script, code: p.code, tail: tail(p.stdout + "\n" + p.stderr, 12) };
    }
    // 5 formal_check（X1–X6）：PREFLIGHT 第 9 项同提交实测直接复用；否则只在改动触及 formal/ 触发路径时在导出副本跑一次
    const pff = o.preflightFormal;
    const fmode = formalModeFor(changed);
    if (pff !== undefined && formalCacheUsable(o.worktree, pff.headCommit, o.tip)) {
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

/** 事实里的异常项：reworkItems（全部非健全性异常，交给验收线判断）、hardBlockers（绝对不可带病 PASS 的硬红线）与健全性缺陷数 */
export function factsVerdict(f: AcceptanceFacts): { reworkItems: string[]; hardBlockers: string[]; soundness: number } {
  const items: string[] = [];
  const hardBlockers: string[] = [];
  if (f.regressFull.code !== 0) {
    const msg = "导出副本 regress --full --with-cli 未全绿（" + f.regressFull.summary + "）";
    items.push(msg);
    hardBlockers.push(msg);
  }
  if (f.catalog.code !== 0) items.push("regress --catalog 与清单不一致");
  if (f.impact.unexpected.length > 0) items.push("impact_scan 出现预测清单之外的变化 " + f.impact.unexpected.length + " 处：" + f.impact.unexpected.slice(0, 5).join("、"));
  if (f.probes.ran && f.probes.code !== 0) items.push("probes_script " + f.probes.script + " 退出码 " + f.probes.code);
  const soundness = (f.fuzz.memoryDefects ?? 0) + (f.fuzz.typeDefects ?? 0);
  if (soundness > 0 && f.fuzz.triage?.outcome !== "all_baseline") {
    const tri = f.fuzz.triage === undefined ? "" : "，" + triageCounts(f.fuzz.triage);
    hardBlockers.push("新种子 fuzz 存在未确认基线既有的健全性缺陷（种子 " + f.fuzz.seed + "，内存 " + (f.fuzz.memoryDefects ?? 0) + " / 类型 " + (f.fuzz.typeDefects ?? 0) + tri + "）");
  }
  // 失败关闭：fuzz 非零退出绝不当成通过（健全性缺陷为 0 时多半是 R5b 不可达语句增加）
  if (f.fuzz.ran && f.fuzz.code !== 0 && soundness === 0) {
    items.push("新种子 fuzz 未通过（种子 " + f.fuzz.seed + "，退出码 " + f.fuzz.code + "，健全性缺陷 0 / 0，R5b 变异后不可达语句变多的变异体 " + (f.fuzz.deadIntroduced ?? "未解析到") + "，须为 0）");
  }
  // 健全性缺陷经基线分流放行（A-gate）后不能漏掉 R5b：有缺陷且不可达语句变多同样列异常项
  if (f.fuzz.ran && soundness > 0 && (f.fuzz.deadIntroduced ?? 0) > 0) {
    items.push("新种子 fuzz R5b 未通过（种子 " + f.fuzz.seed + "，变异后不可达语句变多的变异体 " + f.fuzz.deadIntroduced + "，须为 0）");
  }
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

/** 事实块：注入验收线提示词；明确这些数字由主控实测，验收线不必重跑、也不得改写 */
export function renderFacts(f: AcceptanceFacts): string {
  const L: string[] = [];
  const fv = factsVerdict(f);
  const nonBaseSound = fv.soundness > 0 && f.fuzz.triage?.outcome !== "all_baseline";
  const hardSet = new Set(fv.hardBlockers);
  const anomalies: string[] = [];
  if (nonBaseSound) {
    for (const h of fv.hardBlockers) if (h.includes("健全性缺陷")) anomalies.push("【硬红线】" + h);
  }
  for (const it of fv.reworkItems) anomalies.push((hardSet.has(it) ? "【硬红线】" : "") + it);
  L.push("验收对象提交：" + f.tip.slice(0, 8) + "（相对 merge-base " + f.mergeBase.slice(0, 8) + "，改动 " + f.changedFiles.length + " 个文件）");
  if (anomalies.length > 0) {
    L.push("⚠️ 主控实测发现以下异常项（主控未硬拦截，请验收线结合代码与基线副本逐项核实并裁断：核实合理可放行 / 本单缺陷退回 REWORK 并填 rework_assessment / 存疑转 NEED_HUMAN；标【硬红线】者严禁直接给 PASS）：");
    for (const a of anomalies) L.push("  - " + a);
  }
  if (f.regressFull.skipped === true) L.push("- regress --full --with-cli：未跑" + f.regressFull.summary + "。需要额外测试由验收线自行判断：要测就在验收 worktree 里自己跑（如定点 regress --only、spec_corpus、探针），并在验收报告写明跑了什么、结果如何；不测也在报告写一句理由");
  else L.push("- regress --full --with-cli：" + (f.regressFull.code === 0 ? "通过 " : "失败（退出码 " + f.regressFull.code + "）") + f.regressFull.summary + (f.regressFull.reusedFrom === undefined ? "" : "（复用判据：PREFLIGHT 实测那棵树与待验树之间只差回归不读的路径（gates.isRegressNeutralPath），其后改动都不在回归输入范围）"));
  L.push("- regress --catalog：" + (f.catalog.code === 0 ? "一致" : "不一致（退出码 " + f.catalog.code + "）"));
  L.push("- patch_census：" + (f.census.ran ? (f.census.total ?? "（无合计行）") : "未跑（改动未触及 compiler/）"));
  L.push("- impact_scan：" + (f.impact.ran ? "可比文件 " + (f.impact.compared ?? "?") + " 个；预测清单之外的变化 " + f.impact.unexpected.length + " 处" + (f.impact.unexpected.length > 0 ? "：" + f.impact.unexpected.slice(0, 8).join("、") : "") + "（预测来源：" + (f.impact.predictSource ?? "—") + "）" : "未跑（改动未触及受影响目录，也没有预测清单）"));
  L.push("- 新种子 fuzz：" + (f.fuzz.ran ? "种子 " + f.fuzz.seed + "，退出码 " + f.fuzz.code + "，健全性缺陷 " + (f.fuzz.memoryDefects ?? 0) + "（内存）/ " + (f.fuzz.typeDefects ?? 0) + "（类型）" + (f.fuzz.deadIntroduced === undefined ? "" : "，R5b 不可达语句变多 " + f.fuzz.deadIntroduced) : "未跑（改动未触及 compiler/src、compiler/runtime、library）"));
  L.push("- probes_script：" + (f.probes.ran ? f.probes.script + " 退出码 " + f.probes.code : "无"));
  L.push(renderFormalLine(f.formal));
  if (f.fuzz.defects !== undefined && f.fuzz.defects !== "") L.push("- fuzz 缺陷详情（种子 " + f.fuzz.seed + "，--show 3，含最小化程序）：\n```\n" + f.fuzz.defects + "\n```");
  if (f.fuzz.triage !== undefined) {
    L.push("- " + renderTriage(f.fuzz.triage, { programs: true }));
    if (f.fuzz.triage.outcome === "all_baseline") {
      L.push("  （以上缺陷经主控重放确认基线既有，主控未退回返工、未计返工轮次。验收线按既有口径处理：不计入 metrics.soundness_defects；先查台账是否已登记同一缺陷，已登记的只在报告引用，未登记的用 node tools/ledger_seq.ts alloc 领号登记；无法判断是否与本单同根因时发轻量 NEED_HUMAN。不必重跑 fuzz 复现。）");
    } else {
      const baseIds = f.fuzz.triage.items.filter((x) => x.cls === "baseline").map((x) => x.id);
      L.push("  （以上 fuzz 缺陷未能全部确认为基线既有——" + (baseIds.length > 0 ? baseIds.join("、") + " 为基线既有，无需本单处理（由验收线登记台账），" : "") + "请验收线结合最小化程序与基线副本定位其余缺陷根因：属本单引入的退回 REWORK 并照实填 metrics.soundness_defects 与 rework_assessment，属规范/范围裁定的发 NEED_HUMAN；严禁带未清零的本单健全性缺陷直接给 PASS。）");
    }
  }
  if (f.regressFull.suites !== undefined && f.regressFull.suites.length > 0) {
    L.push("- regress --full --with-cli 分项（主控实测，核对实施方单项数字时直接采用）：");
    for (const s of f.regressFull.suites) L.push("  · " + s.id + " " + s.name + " " + (s.ok ? "✅" : "❌") + " " + (s.detail.length > 160 ? s.detail.slice(0, 160) + "…" : s.detail));
  }
  for (const n of f.notes) L.push("- [工具提示] " + n);
  return L.join("\n");
}
