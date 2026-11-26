// ============================================================================
// gates —— 主控确定性门禁与事实计算（设计 §4.2、附录 A.3 #1）
//
// 绝不盲信 LLM 回执里的数字：PREFLIGHT / ACCEPTING 事实 / MERGE_GATE 都由主控自己跑脚本、读退出码与输出。
// 所有命令经 WorkerRunner.runCommand 执行（V3 SshRunner 可原样复用）；git 操作在主控本机。
//   PREFLIGHT   preflight.ts（0 / 1 / 2 三种退出码）+ 全量 regress + --catalog
//   ACCEPTING   导出副本上：regress --full、--catalog、patch_census、impact_scan（与 impact-predict 比对）、新种子 fuzz、probes_script
//   MERGE_GATE  orch/<TaskID> 与最新 baseRef 预演 --no-ff 合并后的临时副本上跑唯一一次 regress --full --with-cli
// ============================================================================

import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, parsePredict, type Predict } from "../preflight.ts";
import type { CommandResult, TaskSpec, WorkerRunner } from "./types.ts";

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
}

const tail = (s: string, n = 40): string => {
  const ls = s.trim().split("\n");
  return ls.slice(-n).join("\n");
};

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
}

export async function runPreflightGate(env: GateEnv, o: { worktree: string; taskId: string; baseRef: string; timeoutSec?: number }): Promise<PreflightGateResult> {
  const t = o.timeoutSec ?? 1800;
  const report = join(mkdtempSync(join(tmpdir(), "jenny_orch_pf_")), "preflight.json");
  try {
    const pf = await env.runner.runCommand(o.worktree, "node tools/preflight.ts --task " + shq(o.taskId) + " --base " + shq(o.baseRef) + " --json " + shq(report), t);
    const pfOut = pf.stdout + (pf.stderr === "" ? "" : "\n" + pf.stderr);
    if (pf.code === 2) return { outcome: "impact2", preflightCode: 2, tail: tail(pfOut, 60) };
    if (pf.code !== 0) return { outcome: "fail", preflightCode: pf.code, tail: tail(pfOut, 60) };
    const rg = await env.runner.runCommand(join(o.worktree, "compiler"), "node tools/regress.ts", t);
    const rs = regressSummary(rg.stdout);
    if (rg.code !== 0 || !rs.ok) return { outcome: "fail", preflightCode: 0, regress: rs.text, tail: "regress 未全绿（退出码 " + rg.code + "）：\n" + tail(rg.stdout + "\n" + rg.stderr, 50) };
    const cat = await env.runner.runCommand(join(o.worktree, "compiler"), "node tools/regress.ts --catalog", t);
    if (cat.code !== 0) return { outcome: "fail", preflightCode: 0, regress: rs.text, catalogOk: false, tail: "regress --catalog 不一致：\n" + tail(cat.stdout + "\n" + cat.stderr, 30) };
    return { outcome: "pass", preflightCode: 0, regress: rs.text, catalogOk: true, tail: "" };
  } finally {
    rmSync(join(report, ".."), { recursive: true, force: true });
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
  regressFull: { code: number; summary: string; /** 分项结果（验收线核对实施方报的单项数字用，免重跑） */ suites?: RegressSuite[] };
  catalog: { code: number };
  census: { ran: boolean; code?: number; total?: string };
  impact: { ran: boolean; code?: number; compared?: number; unexpected: string[]; predictSource?: string };
  fuzz: { ran: boolean; seed?: number; code?: number; memoryDefects?: number; typeDefects?: number; /** R5b：变异后不可达语句变多的变异体数（须为 0；fuzz.ts 据此也会非零退出） */ deadIntroduced?: number; /** 有健全性缺陷时的缺陷行与最小化程序（fuzz --show 输出，截掉统计尾部） */ defects?: string };
  probes: { ran: boolean; script?: string; code?: number; tail?: string };
  /** 工具自身的问题（命令失败、输出无法解析） */
  notes: string[];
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
  env: GateEnv,
  o: { worktree: string; task: TaskSpec; baseRef: string; tip: string; timeoutSec?: number; allocateSeed: () => number },
): Promise<AcceptanceFacts> {
  const t = o.timeoutSec ?? 1800;
  const mb = git(o.worktree, ["merge-base", o.baseRef, o.tip]).out.trim();
  const changed = git(o.worktree, ["diff", "--name-only", "--no-renames", mb, o.tip]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const notes: string[] = [];
  const exportDir = await env.runner.exportArchive(o.worktree, o.tip);
  let baseDir = "";
  const facts: AcceptanceFacts = {
    tip: o.tip, mergeBase: mb, changedFiles: changed, exportDir,
    regressFull: { code: -1, summary: "" }, catalog: { code: -1 }, census: { ran: false },
    impact: { ran: false, unexpected: [] }, fuzz: { ran: false }, probes: { ran: false }, notes,
  };
  try {
    const compilerDir = join(exportDir, "compiler");
    // 1 regress --full、--catalog
    const rg = await env.runner.runCommand(compilerDir, "node tools/regress.ts --full", t);
    const suites = parseRegressSuites(rg.stdout);
    facts.regressFull = { code: rg.code, summary: regressSummary(rg.stdout).text, suites };
    if (rg.code === 0 && !regressSummary(rg.stdout).ok) { facts.regressFull = { code: 1, summary: "汇总行不是全绿：" + regressSummary(rg.stdout).text, suites }; }
    const cat = await env.runner.runCommand(compilerDir, "node tools/regress.ts --catalog", t);
    facts.catalog = { code: cat.code };
    // 2 patch_census / impact_scan（相对 merge-base 的导出副本）
    const touchesCompiler = changed.some((f) => f.startsWith("compiler/"));
    const touchesImpact = changed.some((f) => IMPACT_DIRS.some((d) => f.startsWith(d)));
    const logText = git(o.worktree, ["show", o.tip + ":docs/log/tasks/" + o.task.id + ".md"]).out;
    const pm = /^\x60\x60\x60json\s+impact-predict\s*\n([\s\S]*?)\n\x60\x60\x60/m.exec(logText);
    if (mb !== "") {
      baseDir = await env.runner.exportArchive(o.worktree, mb);
      linkNodeModules(env.repoRoot, baseDir);
      facts.baseDir = baseDir;
    }
    if (touchesCompiler) {
      // 参数顺序：第 1 个是当前树，第 2 个是基准树（与 impact_scan 相反）
      const c = await env.runner.runCommand(exportDir, "python3 docs/tests/patch_census.py " + shq(join(exportDir, "compiler")) + " " + shq(join(baseDir, "compiler")), t);
      const sum = c.stdout.split("\n").find((l) => l.startsWith("| **合计**"));
      facts.census = { ran: true, code: c.code, ...(sum === undefined ? {} : { total: sum.replace(/\*\*/g, "").replace(/\s+/g, " ").trim() }) };
      if (c.code !== 0 || sum === undefined) notes.push("patch_census 未给出“合计”行（退出码 " + c.code + "）：" + tail(c.stdout + c.stderr, 4));
    }
    if (touchesImpact || pm !== null) {
      const jsonDir = mkdtempSync(join(tmpdir(), "jenny_orch_impact_"));
      try {
        const out = join(jsonDir, "impact.json");
        // 参数顺序：前者是基准树根，后者是当前树根
        const r = await env.runner.runCommand(exportDir, "node compiler/tools/impact_scan.ts " + shq(baseDir) + " " + shq(exportDir) + " --report-only --json " + shq(out), t);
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
      const f = await env.runner.runCommand(compilerDir, "node tools/fuzz.ts --n 3000 --seed " + seed + " --show 3", t);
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
    }
    // 4 probes_script：在导出副本里跑，带 GIT_DIR 指向主仓 .git（导出副本没有 .git）
    if (o.task.probes_script !== undefined) {
      const p = await env.runner.runCommand(exportDir, "GIT_DIR=" + shq(gitCommonDir(env.repoRoot)) + " node " + shq(o.task.probes_script), t);
      facts.probes = { ran: true, script: o.task.probes_script, code: p.code, tail: tail(p.stdout + "\n" + p.stderr, 12) };
    }
    linkNodeModules(env.repoRoot, exportDir);
  } catch (e) {
    if (baseDir !== "" && baseDir !== exportDir) rmSync(baseDir, { recursive: true, force: true });
    throw e;
  }
  return facts;
}

/** 事实里的硬失败：rework 条目（可自动退回）与健全性缺陷数（>0 红色熔断） */
export function factsVerdict(f: AcceptanceFacts): { reworkItems: string[]; soundness: number } {
  const items: string[] = [];
  if (f.regressFull.code !== 0) items.push("导出副本 regress --full 未全绿（" + f.regressFull.summary + "）");
  if (f.catalog.code !== 0) items.push("regress --catalog 与清单不一致");
  if (f.impact.unexpected.length > 0) items.push("impact_scan 出现预测清单之外的变化 " + f.impact.unexpected.length + " 处：" + f.impact.unexpected.slice(0, 5).join("、"));
  if (f.probes.ran && f.probes.code !== 0) items.push("probes_script " + f.probes.script + " 退出码 " + f.probes.code);
  const soundness = (f.fuzz.memoryDefects ?? 0) + (f.fuzz.typeDefects ?? 0);
  // 失败关闭：fuzz 非零退出绝不当成通过（健全性缺陷为 0 时多半是 R5b 不可达语句增加；有缺陷时由调用方红色熔断，不走自动返工）
  if (f.fuzz.ran && f.fuzz.code !== 0 && soundness === 0) {
    items.push("新种子 fuzz 未通过（种子 " + f.fuzz.seed + "，退出码 " + f.fuzz.code + "，健全性缺陷 0 / 0，R5b 变异后不可达语句变多的变异体 " + (f.fuzz.deadIntroduced ?? "未解析到") + "，须为 0）");
  }
  return { reworkItems: items, soundness };
}

/** 事实块：注入验收线提示词；明确这些数字由主控实测，验收线不必重跑、也不得改写 */
export function renderFacts(f: AcceptanceFacts): string {
  const L: string[] = [];
  L.push("验收对象提交：" + f.tip.slice(0, 8) + "（相对 merge-base " + f.mergeBase.slice(0, 8) + "，改动 " + f.changedFiles.length + " 个文件）");
  L.push("- regress --full：" + (f.regressFull.code === 0 ? "通过 " : "失败（退出码 " + f.regressFull.code + "）") + f.regressFull.summary);
  L.push("- regress --catalog：" + (f.catalog.code === 0 ? "一致" : "不一致（退出码 " + f.catalog.code + "）"));
  L.push("- patch_census：" + (f.census.ran ? (f.census.total ?? "（无合计行）") : "未跑（改动未触及 compiler/）"));
  L.push("- impact_scan：" + (f.impact.ran ? "可比文件 " + (f.impact.compared ?? "?") + " 个；预测清单之外的变化 " + f.impact.unexpected.length + " 处" + (f.impact.unexpected.length > 0 ? "：" + f.impact.unexpected.slice(0, 8).join("、") : "") + "（预测来源：" + (f.impact.predictSource ?? "—") + "）" : "未跑（改动未触及受影响目录，也没有预测清单）"));
  L.push("- 新种子 fuzz：" + (f.fuzz.ran ? "种子 " + f.fuzz.seed + "，退出码 " + f.fuzz.code + "，健全性缺陷 " + (f.fuzz.memoryDefects ?? 0) + "（内存）/ " + (f.fuzz.typeDefects ?? 0) + "（类型）" + (f.fuzz.deadIntroduced === undefined ? "" : "，R5b 不可达语句变多 " + f.fuzz.deadIntroduced) : "未跑（改动未触及 compiler/src、compiler/runtime、library）"));
  L.push("- probes_script：" + (f.probes.ran ? f.probes.script + " 退出码 " + f.probes.code : "无"));
  if (f.fuzz.defects !== undefined && f.fuzz.defects !== "") L.push("- fuzz 缺陷详情（种子 " + f.fuzz.seed + "，--show 3，含最小化程序）：\n```\n" + f.fuzz.defects + "\n```");
  if (f.regressFull.suites !== undefined && f.regressFull.suites.length > 0) {
    L.push("- regress --full 分项（主控实测，核对实施方单项数字时直接采用）：");
    for (const s of f.regressFull.suites) L.push("  · " + s.id + " " + s.name + " " + (s.ok ? "✅" : "❌") + " " + (s.detail.length > 160 ? s.detail.slice(0, 160) + "…" : s.detail));
  }
  for (const n of f.notes) L.push("- [工具提示] " + n);
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// MERGE_GATE：预演合并
// ---------------------------------------------------------------------------

export interface MergeGateResult {
  ok: boolean;
  /** 预演合并冲突（涉及的文件；仅当存在未解决冲突文件时设值） */
  conflict?: string[];
  /** git merge 非零退出但无冲突文件（如钩子拒绝、引用无效等环境异常） */
  mergeError?: boolean;
  summary: string;
  tail: string;
}

export async function runMergeGate(env: GateEnv, o: { baseRef: string; branch: string; timeoutSec?: number }): Promise<MergeGateResult> {
  const t = o.timeoutSec ?? 2400;
  const tmp = mkdtempSync(join(tmpdir(), "jenny_orch_merge_"));
  const wt = join(tmp, "preview");
  try {
    const add = git(env.repoRoot, ["worktree", "add", "--detach", wt, o.baseRef]);
    if (add.code !== 0) return { ok: false, summary: "无法建预演副本", tail: add.err.trim() };
    // 预演合并只在临时 detached worktree 中执行、永不入库：加 --no-verify 跳过仓库 commit-msg / pre-commit 钩子，
    // 同时保持标准 "Merge ..." 前缀作为双保险
    const mg = git(wt, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "--no-edit", "-m", "Merge " + o.branch + " (MERGE_GATE preview)", o.branch]);
    if (mg.code !== 0) {
      const files = git(wt, ["diff", "--name-only", "--diff-filter=U"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
      git(wt, ["merge", "--abort"]);
      const detail = (mg.out + mg.err).trim().split("\n").slice(-10).join("\n");
      if (files.length === 0) {
        return { ok: false, mergeError: true, summary: "预演合并失败（无冲突文件，git merge 退出码 " + mg.code + "）", tail: detail };
      }
      return { ok: false, conflict: files, summary: "预演合并冲突（" + files.length + " 个文件）", tail: detail };
    }
    linkNodeModules(env.repoRoot, wt);
    const r: CommandResult = await env.runner.runCommand(join(wt, "compiler"), "node tools/regress.ts --full --with-cli", t);
    const rs = regressSummary(r.stdout);
    if (r.code !== 0 || !rs.ok) return { ok: false, summary: "预演合并副本 regress --full --with-cli 未全绿（退出码 " + r.code + "，" + rs.text + "）", tail: tail(r.stdout + "\n" + r.stderr, 50) };
    return { ok: true, summary: rs.text, tail: "" };
  } finally {
    git(env.repoRoot, ["worktree", "remove", "--force", wt]);
    rmSync(tmp, { recursive: true, force: true });
    git(env.repoRoot, ["worktree", "prune"]);
  }
}
