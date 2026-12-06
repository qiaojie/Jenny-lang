// ============================================================================
// orchestrator_v1_test —— 编排器 V1 的自动化 Mock 单测（T-20261121-orchestrator-v1，设计 §6.2 第 2 条）
//
// 用法：node tools/tests/orchestrator_v1_test.ts
//   · 在 os.tmpdir() 下建本地 bare origin + 工作仓 + “用户”克隆，模拟完整 git 远端与分支流转；
//     MockRunner 继承 LocalRunner（prepareWorkspace / exportArchive / pushWorkBranch / cleanupWorkspace 全是真 git），
//     只替换 runAgent（脚本化的 agy / claude）与 preflight、regress、patch_census、impact_scan、fuzz 这类门禁命令；
//     Lark 用内存收集器，不发任何外网请求；跑完自动清理（JENNY_ORCH_KEEP=1 保留，便于排错）。
//   · 被测的是“当前源码树里”的编排器代码；源码树按脚本位置定位，所以在 git 仓内与 git archive 的无 .git 导出目录里都能裸跑。
//
// 十组用例（对应交接单“自动化 Mock 单测”）：
//   1 validate 静态校验   2 9 态全链路 + PASS_WITH_NOTES + 合入后 MERGED 并拉起下一单   3 断点重启与状态缓存重建
//   4 超时保留现场与 retry（含 LocalRunner 真调 fake CLI）   5 PREFLIGHT 退出码 2 决策门与 decide 闭环、机械失败重试上限
//   6 返工上限与健全性零容忍熔断、回执非法熔断   6b 返工计数与验收线判定自动续返工   6c 验收线自己提交：收单检查、续接一次、越界熔断
//   7 MERGE_GATE 预演合并冲突熔断
//   7b 冲突后用户已手动合入：status / retry / MERGE_GATE 直接收口   8 plan_sync 与 tickets.ts 零偏差
//   9 Lark 卡片快照、Token 脱敏、防代码外泄、HMAC 签名   10 分支推送守卫与 fuzz 种子单调分配
//   11 A-gate：主控 fuzz 缺陷基线重放分流（基线既有不返工、失败关闭、reworkCount 不减、fuzz_replay.ts 真实脚本）
//   14 Wave 2 出口摩擦（T-20261202-orch-wave2-friction）：fuzz GC 审计缺陷进事实块与独立基线分流、fuzz_replay --kinds audit、claude CLI Bash 超时变量
//   12 formal_check 事实：PREFLIGHT 第 9 项摘要持久化（lastPreflightFormal）、ACCEPTING 同提交复用 / 新合并提交重跑 / 未触及不跑、Store 兼容（T-20261127-formal-a2-pipeline-gates）
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { formalModeFor, git } from "../preflight.ts";
import { main as cli } from "../orchestrator.ts";
import { LarkNotifier, MemoryNotifier, cardText, fitText, larkSign, parseAgentWebhooks, renderDecisionCard, renderDoneCard, stripCodeAndDiff } from "../orchestrator/notifier_lark.ts";
import { parseDecisionDoc, renderDecisionDoc } from "../orchestrator/plan_sync.ts";
import { redact } from "../orchestrator/redact.ts";
import { AGENT_SHELL_TIMEOUTS, LocalRunner, assertWorkBranch, buildAgentInvocation, buildPushArgs, parseAgentOutput, withAgentShellTimeouts } from "../orchestrator/runner_local.ts";
import { RATE_LIMIT_BUFFER_MS, RATE_LIMIT_CONTINUE_PROMPT, RATE_LIMIT_PROBE_MS, StopSignal, applyDecision, abortTask, buildDeltaSummary, createContext, decideTask, formatStatus, rateLimitMarkerPath, retryTask, runBatch, stepTask, type OrchContext } from "../orchestrator/state_machine.ts";
import { computeAcceptanceFacts, factsVerdict, isRegressNeutralPath, preflightItemTimes, readPreflightFormal, renderFacts, renderTimings, slowestRegressSuites, triageFuzzDefects, REPLAY_SCRIPT, type AcceptanceFacts } from "../orchestrator/gates.ts";
import { renderAcceptWriteRules } from "../orchestrator/accept_rules.ts";
import { Store, allocateFuzzSeed, batchSeedRange, heavyGateLockPath, isMergedIntoBase, parseRunSummary, validateBatchDir } from "../orchestrator/store.ts";
import { AGENT_RECEIPT_SCHEMA, isPreflightFormalSummary, isPreflightRegressSummary, validateBatchSpec, type AgentReceipt, type PreflightFormalSummary, type PreflightRegressSummary, type RunAgentOpts, type RunAgentResult, type TaskSpec, type TaskState } from "../orchestrator/types.ts";

// ---------------------------------------------------------------------------
// 断言
// ---------------------------------------------------------------------------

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
const tmp = mkdtempSync(join(tmpdir(), "jenny_orch_test_"));
// 本测试里编排器建的临时目录（导出副本、预演合并副本）都落在私有 TMPDIR 下，既不污染系统临时目录，也便于“用完即清”的断言（并行跑多份测试互不干扰）
const privTmp = join(tmp, "tmpdir");
mkdirSync(privTmp, { recursive: true });
process.env["TMPDIR"] = privTmp;

// ---------------------------------------------------------------------------
// git 小工具（只在临时仓库里用）
// ---------------------------------------------------------------------------

const ID = ["-c", "user.name=pht", "-c", "user.email=pht@example.invalid"];
function G(cwd: string, args: readonly string[]): string {
  const r = spawnSync("git", [...ID, ...args], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + "（" + cwd + "）失败：" + (r.stderr ?? ""));
  return r.stdout ?? "";
}
const put = (root: string, rel: string, text: string): void => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const get = (root: string, rel: string): string => readFileSync(join(root, rel), "utf8");

function commitIn(cwd: string, agent: string, task: string, subject: string): string {
  G(cwd, ["add", "-A"]);
  G(cwd, ["commit", "-q", "--no-verify", "-m", "[" + agent + "] " + subject + "\n\nAgent: " + agent + "\nTask: " + task + "\nCo-Authored-By: Mock <mock@example.invalid>\n"]);
  return G(cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
}

// ---------------------------------------------------------------------------
// MockRunner：真 git，假 agent、假门禁命令
// ---------------------------------------------------------------------------

interface QueueItem {
  receipt?: Partial<AgentReceipt>;
  /** 模拟撞额度上限（T-20261202-orch-rate-limit-wait） */
  rateLimit?: { message: string; resetAt?: string };
  /** 模拟 CLI 超时 */
  timedOut?: boolean;
  /** 模拟输出不是合法回执 */
  invalid?: boolean;
  sessionId?: string;
  /** 验收线：不写交接单结论（测主控补写） */
  noConclusion?: boolean;
  /** 验收线：在验收 worktree 里越界改 compiler/ 并提交 */
  violate?: boolean;
  /** 验收线：新建后续交接单 docs/handoff/<id>.md（事故重放） */
  newHandoff?: string;
  /** 验收线：改写本单交接单前文（标题行） */
  rewriteHandoff?: boolean;
  /** 验收线（续接时）：删掉越界的 compiler/src/evil.ts 并追加修正提交 */
  fixViolation?: boolean;
  /** 验收线：提交前 git reset --soft HEAD~1，使 acc 不再是起点的后代 */
  resetBack?: boolean;
  /** 验收线：提交后再造一个合并提交 */
  mergeCommit?: boolean;
  /** 验收线：写了产出但不提交 */
  noCommitAcc?: boolean;
  /** 验收线：新登记台账仍用占位号 D_NEW_1（测主控收单兜底领号替换） */
  placeholder?: boolean;
  /** 验收线：改写一个已有文件（如在基准台账里追加条目或轨迹） */
  editFile?: { rel: string; fn: (s: string) => string };
  /** 验收线：解过冲突后故意漏写“## 合并解冲突清单”（测收单守卫） */
  omitConflictSection?: boolean;
  /** 实施线：不产生提交（测“回执与 git 事实不符”） */
  noCommit?: boolean;
  /** 在返回回执之前执行（如模拟用户在这期间推进 develop） */
  before?: () => void;
}

interface CmdItem { code: number; stdout: string; stderr?: string }

interface Scn {
  queues: Partial<Record<TaskState, QueueItem[]>>;
  step0Verdict: AgentReceipt["verdict"];
  preflight: CmdItem[];
  regress: CmdItem[];
  fuzz: CmdItem[];
  mergeGate: CmdItem[];
  /** 这些任务的实施改动落在 compiler/src/ 下（触发 patch_census / impact_scan / fuzz） */
  touchSrc: Set<string>;
  /** 实施线写 lib/shared.txt（制造合并冲突用） */
  shared: boolean;
  onAgent?: (stage: TaskState, task: string) => void;
  /** A-gate：每次主控 fuzz 调用依次取一个，按 --out 目录写缺陷清单（不给则不写，模拟旧版 fuzz） */
  fuzzOut?: (((outDir: string) => void) | null)[];
  /** A-gate：重放脚本桩（side 按导出树里有没有本单实现文件区分待验 / 基线），返回命令结果并可写 --json 结果文件 */
  replay?: (side: "candidate" | "base", tree: string, out: string) => CmdItem;
  /** A-gate：重放命令记录（side:tree） */
  replays?: string[];
  /** A-gate：重放命令原文（核对 --kinds） */
  replayCmds?: string[];
  /** 用例组 12：这些任务的实施改动落在 formal/JennyCore/ 下（触发 preflight 第 9 项 --mode lean） */
  touchFormal: Set<string>;
  /** 每次 impact_scan 调用依次取一个结果列表（不给则为空数组） */
  impactResults?: { file: string; cat: string }[][];
  /** 用例组 12：preflight 桩写进 --json 报告的 formal 字段（不给则按 merge-base..HEAD 的 formalModeFor 现算通过；返回 null 则不写 formal） */
  pfFormal?: (cwd: string) => unknown;
  /** 用例组 16：preflight 桩写进 --json 报告的 impact 字段（不给则不写 impact） */
  pfImpact?: (cwd: string) => unknown;
  /** 用例组 12：formal_check 桩依次取用（report 为 null 时不写报告，模拟报告缺失）；默认按 --mode 写全通过报告 */
  formalCheck: (CmdItem & { report?: unknown })[];
  /** 用例组 12：formal_check 调用记录 */
  formalCalls: { cwd: string; mode: string; cmd: string }[];
  /** 主控跑 preflight 命令时调用（此时“预检前对齐基准”已做完）；用来模拟“预检之后、验收之前 develop 又前进” */
  onPreflight?: () => void;
  /** 用例组 13：这些任务的实施改动只落在 docs/plan/（纯文档，回归不读的路径） */
  docsOnly?: Set<string>;
}

interface Call { stage: TaskState; task: string; cli: string; sessionId: string | undefined; cwd: string; prompt: string; env?: Record<string, string> }

const OK_PREFLIGHT: CmdItem = { code: 0, stdout: "preflight 结果：全部通过\n" };

/** formal 模式对应的检查项（与 formal_check.ts MODE_CHECKS 同口径；preflight 的 skip 没有检查项） */
const FORMAL_IDS: Record<string, string[]> = { skip: [], static: ["X1"], lean: ["X1", "X2", "X3", "X4", "X5"], tla: ["X6"], all: ["X1", "X2", "X3", "X4", "X5", "X6"] };
/** preflight 报告 formal 字段（PreflightFormalReport 形状）：mode 为 skip 时 status skip；fails 里的项判 fail */
function pfFormalOf(mode: string, fails: string[] = [], envMissing: string[] = []): Record<string, unknown> {
  const skip = mode === "skip";
  return {
    mode, status: skip ? "skip" : fails.length > 0 || envMissing.length > 0 ? "fail" : "pass", triggeredBy: skip ? [] : ["formal/JennyCore/x.lean"],
    exitCode: skip ? null : fails.length > 0 || envMissing.length > 0 ? 1 : 0, checks: (FORMAL_IDS[mode] ?? []).map((id) => ({ id, status: fails.includes(id) ? "fail" : "pass" })), envMissing, durationMs: skip ? 0 : 12,
  };
}
/** formal_check --json 报告（FormalCheckReport 形状，只填编排器读到的字段之外再给几个常用字段） */
function fcReportOf(mode: string, fails: string[] = [], envMissing: string[] = []): Record<string, unknown> {
  const ok = fails.length === 0 && envMissing.length === 0;
  return { schemaVersion: 1, tool: "formal_check", command: "check", mode, root: "/x", exitCode: ok ? 0 : 1, ok, envMissing, backends: { lake: null, tlc: null }, checks: (FORMAL_IDS[mode] ?? []).map((id) => ({ id, name: id, status: fails.includes(id) ? "fail" : "pass", lines: [], durationMs: 1 })), durationMs: 3 };
}
const green = (n = 40): CmdItem => ({ code: 0, stdout: n + " / " + n + " 项通过；总耗时 1.0 秒。\n" });
/** 带分项表格的全绿输出（主控据此落盘 lastPreflightRegress，供复用） */
const tableGreen = (): CmdItem => ({ code: 0, stdout: "| # | 项 | 结果 | 耗时 | 摘要 |\n| :-: | :--- | :-: | --: | :--- |\n| E1 | 文法真值源 | ✅ | 1.0s | 零漂移 |\n| E16 | 规范语料 | ✅ | 2.0s | 2795 条 |\n\n2 / 2 项通过；总耗时 3.0 秒。\n" });

class MockRunner extends LocalRunner {
  readonly calls: Call[] = [];
  readonly cmds: string[] = [];
  readonly rawCmds: string[] = [];
  readonly fuzzCmds: string[] = [];
  readonly scn: Scn;
  private impl = 0;
  constructor(o: ConstructorParameters<typeof LocalRunner>[0], scn: Scn) {
    super(o);
    this.scn = scn;
  }

  override async runAgent(opts: RunAgentOpts): Promise<RunAgentResult> {
    const tag = opts.tag!;
    this.calls.push({ stage: tag.stage, task: tag.taskId, cli: opts.cli, sessionId: opts.sessionId, cwd: opts.cwd, prompt: opts.prompt, ...(opts.env === undefined ? {} : { env: opts.env }) });
    this.scn.onAgent?.(tag.stage, tag.taskId);
    const q = this.scn.queues[tag.stage]?.shift() ?? {};
    q.before?.();
    const logDir = join(this.repoRoot, ".orchestrator", "logs", tag.batchId, tag.taskId);
    mkdirSync(logDir, { recursive: true });
    const rawLogPath = join(logDir, "mock_" + tag.stage + "_" + this.calls.length + ".stdout.log");
    writeFileSync(rawLogPath, "mock agent 日志 " + tag.stage + "\n");
    const field = tag.stage === "IMPLEMENTING" || tag.stage === "STEP0_IMPL" ? "impl" : tag.stage === "STEP0_REVIEW" ? "review" : "accept";
    const sessionId = q.sessionId ?? opts.sessionId ?? "sess-" + field + "-1";
    if (q.timedOut === true) return { code: 124, timedOut: true, sessionId, rawLogPath, error: "模拟超时" };
    if (q.invalid === true) return { code: 0, rawLogPath, error: "回执无效：模拟非法 JSON（verdict 缺失）" };
    if (q.rateLimit !== undefined) return { code: 1, sessionId, rawLogPath, rateLimit: q.rateLimit, error: "额度上限：" + q.rateLimit.message };
    const task = tag.taskId;
    const short = task.replace(/^T-\d{8}-/, "");
    let commit: string | null = null;
    const handoffRel = "docs/handoff/" + task + ".md";
    if (tag.stage === "STEP0_IMPL") {
      put(opts.cwd, "docs/log/tasks/" + task + ".md", "# " + task + "\n\n设计卡：模拟（第 " + this.calls.length + " 次调用）。\n\n" + "\x60\x60\x60json impact-predict\n{\"expected_new_reject\":[],\"expected_new_accept\":[],\"expected_other_change\":[]}\n\x60\x60\x60\n");
      commit = commitIn(opts.cwd, "agy-code", task, "docs(log): 第 0 步设计卡");
    } else if (tag.stage === "IMPLEMENTING") {
      this.impl++;
      if (q.noCommit !== true) {
        const rel = this.scn.touchSrc.has(task) ? "compiler/src/zz_" + short + ".txt" : this.scn.docsOnly?.has(task) === true ? "docs/plan/zz_" + short + ".md" : "lib/" + short + ".txt";
        put(opts.cwd, rel, "实现 " + this.impl + "\n");
        if (this.scn.touchFormal.has(task)) put(opts.cwd, "formal/JennyCore/Zz" + short.replace(/-/g, "") + ".lean", "theorem zz_" + this.impl + " : True := trivial\n");
        if (this.scn.shared) put(opts.cwd, "lib/shared.txt", "task version " + task + "\n");
        put(opts.cwd, "docs/log/tasks/" + task + ".md", "# " + task + "\n\n做了什么（第 " + this.impl + " 次）。\n\n无需更新台账。\n");
        const hand = get(opts.cwd, handoffRel);
        const again = /^## 完成情况汇总/m.test(hand);
        put(opts.cwd, handoffRel, hand.replace(/\s+$/, "") + "\n\n" + (again ? "## 完成情况汇总（返工）" : "## 完成情况汇总") + "\n\n- **状态：** 🔎 自检通过，待独立验收\n");
        commit = commitIn(opts.cwd, "agy-code", task, "feat(mock): 实现 " + short + " 第 " + this.impl + " 次");
      }
    } else if (tag.stage === "ACCEPTING") {
      if (opts.prompt.includes("本步只做合并解冲突")) {
        const m = /git merge --no-ff ([0-9a-f]{7,40})/.exec(opts.prompt);
        const target = m?.[1] ?? "origin/develop";
        spawnSync("git", [...ID, "merge", "--no-ff", target], { cwd: opts.cwd, encoding: "utf8" });
        if (existsSync(join(opts.cwd, "lib/shared.txt"))) put(opts.cwd, "lib/shared.txt", "resolved by acceptance\n");
        G(opts.cwd, ["add", "-A"]);
        G(opts.cwd, ["commit", "-q", "--no-verify", "-m", "[claude-acceptance] Merge " + target.slice(0, 8) + " into orch/" + task + "\n\nAgent: claude-acceptance\nTask: " + task + "\n"]);
        commit = G(opts.cwd, ["rev-parse", "--short=8", "HEAD"]).trim();
      } else {
        const wantsConflict = (opts.prompt.includes("合并解冲突清单") || opts.prompt.includes("缺少“## 合并解冲突清单”")) && q.omitConflictSection !== true;
        put(
          opts.cwd,
          "docs/tests/2026-11-21_" + short.replace(/-/g, "_") + "_acceptance.md",
          "# 验收报告 " + task + "\n\n模拟验收。\n" + (wantsConflict ? "\n## 合并解冲突清单\n\n- `lib/shared.txt`：合并保留双方语义。\n" : ""),
        );
        if (q.noConclusion !== true) {
          const hand = get(opts.cwd, handoffRel);
          const rework = q.receipt?.verdict === "REWORK" || q.receipt?.verdict === "MINOR_FIX";
          const heading = /^## 验收结论/m.test(hand) ? "## 复核结论" : "## 验收结论";
          put(opts.cwd, handoffRel, hand.replace(/\s+$/, "") + "\n\n" + heading + "\n\n- **结论：** " + (rework ? "退回返工" : "已验收") + "\n");
        }
        if (q.violate === true) put(opts.cwd, "compiler/src/evil.ts", "export const evil = 1;\n");
        if (q.placeholder === true) {
          put(opts.cwd, "docs/ledger/mock_ledger.md", "# 台账\n\n| ID | 摘要 |\n| :-- | :-- |\n| [**D_NEW_1**](#d_new_1) | 验收新发现 |\n");
          put(opts.cwd, "docs/tests/2026-11-21_ph_probe.md", "新发现 D_NEW_1（见 #d_new_1）\n");
        }
        if (q.editFile !== undefined) put(opts.cwd, q.editFile.rel, q.editFile.fn(get(opts.cwd, q.editFile.rel)));
        if (q.newHandoff !== undefined) put(opts.cwd, "docs/handoff/" + q.newHandoff + ".md", "# " + q.newHandoff + "：后续交接单（验收线新建）\n");
        if (q.rewriteHandoff === true) put(opts.cwd, handoffRel, get(opts.cwd, handoffRel).replace(/^# .*/, "# 被验收线改写的标题"));
        if (q.fixViolation === true && existsSync(join(opts.cwd, "compiler/src/evil.ts"))) rmSync(join(opts.cwd, "compiler/src/evil.ts"));
        // 验收线在自己的 git worktree 里提交（--no-verify：同时模拟用 JENNY_SKIP_HOOKS 绕过钩子，由收单兜底复查）
        if (existsSync(join(opts.cwd, ".git")) && q.noCommitAcc !== true && G(opts.cwd, ["status", "--porcelain"]).trim() !== "") {
          if (q.resetBack === true) G(opts.cwd, ["reset", "-q", "--soft", "HEAD~1"]);
          commitIn(opts.cwd, "claude-acceptance", task, "docs(tests): 验收产出（模拟第 " + this.calls.length + " 次调用）");
        }
        if (q.mergeCommit === true) {
          const accBr = G(opts.cwd, ["symbolic-ref", "--short", "HEAD"]).trim();
          G(opts.cwd, ["checkout", "-q", "-b", "side-" + this.calls.length]);
          put(opts.cwd, "docs/tests/side_" + this.calls.length + ".md", "side\n");
          commitIn(opts.cwd, "claude-acceptance", task, "docs(tests): 旁支");
          G(opts.cwd, ["checkout", "-q", accBr]);
          G(opts.cwd, ["merge", "-q", "--no-ff", "--no-verify", "-m", "[claude-acceptance] docs(tests): 合并旁支\n\nAgent: claude-acceptance\nTask: " + task + "\n", "side-" + this.calls.length]);
        }
      }
    }
    const base: AgentReceipt = tag.stage === "STEP0_REVIEW"
      ? { verdict: this.scn.step0Verdict, commit: null, summary: "第 0 步核对（模拟）", unexpected_notes: [], ...(this.scn.step0Verdict === "PASS_WITH_NOTES" ? { step0_notes: ["补一条模块限定探针", "下游消费点 X 一并核对"] } : {}) }
      : { verdict: "PASS", commit, summary: tag.stage + " 完成（模拟）", unexpected_notes: [] };
    return { code: 0, sessionId, receipt: { ...base, ...(q.receipt ?? {}) }, rawLogPath };
  }

  override async runCommand(cwd: string, cmd: string, timeoutSec: number): Promise<{ code: number; stdout: string; stderr: string }> {
    const take = (q: CmdItem[], dflt: CmdItem): { code: number; stdout: string; stderr: string } => { const x = q.shift() ?? dflt; return { code: x.code, stdout: x.stdout, stderr: x.stderr ?? "" }; };
    if (cmd.includes("tools/preflight.ts")) {
      this.cmds.push("preflight");
      this.scn.onPreflight?.();
      // 真 preflight 的 --json 报告顶层有 head（提交号）与 formal（第 9 项摘要），编排器据此持久化 lastPreflightFormal
      const out = /--json '([^']+)'/.exec(cmd)?.[1];
      if (out !== undefined) {
        const head = G(cwd, ["rev-parse", "HEAD"]).trim();
        const mb = spawnSync("git", ["merge-base", "origin/develop", "HEAD"], { cwd, encoding: "utf8" }).stdout.trim();
        let formal: unknown;
        if (this.scn.pfFormal !== undefined) formal = this.scn.pfFormal(cwd);
        else {
          const files = mb === "" ? [] : G(cwd, ["diff", "--name-only", "--no-renames", mb, "HEAD"]).split("\n").filter((s) => s !== "");
          formal = pfFormalOf(formalModeFor(files));
        }
        const impact = this.scn.pfImpact === undefined ? undefined : this.scn.pfImpact(cwd);
        // checks 带 durationMs（真 preflight 逐项计时，T-20261130-orch-step-timing），编排器据此在运行日志打印分项耗时
        const checks = [{ id: 1, name: "四大真值源零漂移", status: "pass", lines: [], durationMs: 12300 }, { id: 6, name: "impact_scan 预测比对", status: "pass", lines: ["预测清单来自 docs/log/tasks/mock.md 的 impact-predict 代码块"], durationMs: 84000 }];
        writeFileSync(out, JSON.stringify({ task: "x", head, ...(mb === "" ? {} : { mergeBase: mb }), exitCode: 0, checks, ...(formal === null ? {} : { formal }), ...(impact === undefined ? {} : { impact }) }));
      }
      return take(this.scn.preflight, OK_PREFLIGHT);
    }
    if (cmd.includes("tools/formal_check.ts")) {
      const mode = /--mode (\S+)/.exec(cmd)?.[1] ?? "?";
      this.cmds.push("formal:" + mode);
      this.scn.formalCalls.push({ cwd, mode, cmd });
      const x = this.scn.formalCheck.shift() ?? { code: 0, stdout: "formal_check 结果：全部通过\n" };
      const out = /--json '([^']+)'/.exec(cmd)?.[1];
      if (out !== undefined && x.report !== null) writeFileSync(out, typeof x.report === "string" && x.report.startsWith("<<raw>>") ? x.report.slice(7) : JSON.stringify(x.report ?? fcReportOf(mode)));
      return { code: x.code, stdout: x.stdout, stderr: x.stderr ?? "" };
    }
    if (cmd.includes("regress.ts --full --with-cli")) { this.cmds.push("regress-full-cli"); this.rawCmds.push(cmd); return take(this.scn.mergeGate, green()); }
    if (cmd.includes("regress.ts --full --fast")) { this.cmds.push("regress-full-cli"); this.rawCmds.push(cmd); return take(this.scn.mergeGate, green()); }
    if (cmd.includes("spec_corpus.ts --cross-check --with-cli")) { this.cmds.push("cross-check"); this.rawCmds.push(cmd); return { code: 0, stdout: "cross-check：2795 条 × 6 遍差异 0，耗时 1.0 秒。\n", stderr: "" }; }
    if (cmd.includes("spec_corpus.ts --cross-check --fast")) { this.cmds.push("cross-check"); this.rawCmds.push(cmd); return { code: 0, stdout: "cross-check：2795 条 × 2 遍（顺序 / 随机#20261114）+ CLI 壳抽检 16 条差异 0，耗时 0.8 秒。并发 2。\n", stderr: "" }; }
    if (cmd.includes("regress.ts --full")) { this.cmds.push("regress-full"); this.rawCmds.push(cmd); return take(this.scn.regress, green()); }
    if (cmd.includes("regress.ts --catalog")) { this.cmds.push("catalog"); return { code: 0, stdout: "覆盖校验：一致。\n", stderr: "" }; }
    if (cmd.includes("tools/regress.ts")) { this.cmds.push("regress"); return take(this.scn.regress, green()); }
    if (cmd.includes("patch_census.py")) { this.cmds.push("census"); return { code: 0, stdout: "| 文件 | S | F | T | R | W | K | G |\n| **合计** | 1 | 0 | 0 | 2 | 0 | 0 | 0 |\n", stderr: "" }; }
    if (cmd.includes("impact_scan.ts")) {
      this.cmds.push("impact");
      const m = /--json '([^']+)'/.exec(cmd);
      const results = this.scn.impactResults?.shift() ?? [];
      if (m !== null) writeFileSync(m[1]!, JSON.stringify({ results }));
      return { code: 0, stdout: "impact_scan 完成\n", stderr: "" };
    }
    if (cmd.includes("fuzz_replay.ts") && this.scn.replay !== undefined) {
      const tree = /--tree '([^']+)'/.exec(cmd)?.[1] ?? "";
      const out = /--json '([^']+)'/.exec(cmd)?.[1] ?? "";
      const src = join(tree, "compiler/src");
      const side = existsSync(src) && readdirSync(src).some((f) => f.startsWith("zz_")) ? "candidate" : "base";
      (this.scn.replays ??= []).push(side);
      (this.scn.replayCmds ??= []).push(cmd);
      const r = this.scn.replay(side, tree, out);
      return { code: r.code, stdout: r.stdout, stderr: r.stderr ?? "" };
    }
    if (cmd.includes("tools/fuzz.ts")) {
      const outDir = /--out '([^']+)'/.exec(cmd)?.[1];
      const w = this.scn.fuzzOut?.shift();
      if (outDir !== undefined && w !== undefined && w !== null) w(outDir);
    }
    if (cmd.includes("tools/fuzz.ts")) { this.fuzzCmds.push(cmd); this.cmds.push("fuzz:" + (/--seed (\d+)/.exec(cmd)?.[1] ?? "?")); return take(this.scn.fuzz, { code: 0, stdout: "差分：接受 10（干净 10，未验证 0，健全性缺陷 0（内存）/ 0（类型））\n" }); }
    return super.runCommand(cwd, cmd, timeoutSec);
  }
}

// ---------------------------------------------------------------------------
// 环境：bare origin + 工作仓 + 用户克隆
// ---------------------------------------------------------------------------

const BATCH = "B-20261121-t";
const TA = "T-20261121-aaa";
const TB = "T-20261121-bbb";
const BATCH_REL = "docs/orchestrator/batches/" + BATCH;

const handoffText = (id: string): string => "# " + id + "：Mock 任务\n\n- **来自 / 交给：** agy-acceptance → agy-code\n- **分支和起点：** 编排器建 orch 分支\n\n## 要做什么\n\n按模拟要求做。\n";

const batchJson = (o: { tasks?: unknown[]; extra?: Record<string, unknown> } = {}): string => JSON.stringify({
  batch_id: BATCH, base_branch: "origin/develop", mode: "serial", auto_push_work_branch: true, auto_merge_develop: false, auto_push_develop: false,
  defaults: { max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60 },
  tasks: o.tasks ?? [
    { id: TA, title: "第一张（含第 0 步）", handoff_path: "docs/handoff/" + TA + ".md", step0_required: true, depends_on: [] },
    { id: TB, title: "第二张（依赖第一张）", handoff_path: "docs/handoff/" + TB + ".md", step0_required: false, depends_on: [TA] },
  ],
  ...(o.extra ?? {}),
}, null, 2) + "\n";

const planText = (ids: string[]): string => "# 批次 " + BATCH + " 计划清单\n\n## 1. 批次目标与范围\n\n测试批次；本节由人写，工具不改写。\n\n## 2. 实施步骤与任务总表\n\n| 任务 ID | 目标 | 状态 |\n| :-- | :-- | :-- |\n" + ids.map((i) => "| " + i + " | 目标 | 待指派 |").join("\n") + "\n";

/** 复制真实仓库的交接单、协作规范与 fuzz 种子表（让 tickets.ts 与 Lark 地址解析都跑真数据），再写批次与两张 Mock 任务 */
function seedFiles(root: string, o: { extraHistorical?: number[] }): void {
  cpSync(join(srcRoot!, "docs/handoff"), join(root, "docs/handoff"), { recursive: true });
  put(root, "docs/rules/agent_collaboration.md", readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8"));
  let seeds = readFileSync(join(srcRoot!, "docs/tests/fuzz_seeds.json"), "utf8");
  // 临时沙箱里把 next_seed / allocations 归一化到起点 20280001 / []，避免真实仓库持续分配新种子后导致单测漂移
  seeds = seeds.replace(/("next_seed":\s*)\d+/, "$120280001").replace(/("allocations":\s*)\[[\s\S]*?\]\s*\n\}/, "$1[]\n}");
  if (o.extraHistorical !== undefined) seeds = seeds.replace(/"historical_used_seeds": \[/, "\"historical_used_seeds\": [\n    " + o.extraHistorical.join(", ") + ",");
  put(root, "docs/tests/fuzz_seeds.json", seeds);
  put(root, ".gitignore", ".orchestrator/\nnode_modules\n");
  put(root, "lib/shared.txt", "base version\n");
  for (const id of [TA, TB]) put(root, "docs/handoff/" + id + ".md", handoffText(id));
  put(root, BATCH_REL + "/batch.json", batchJson());
  put(root, BATCH_REL + "/plan.md", planText([TA, TB]));
}

interface Env {
  dir: string;
  origin: string;
  work: string;
  user: string;
  wtRoot: string;
  runner: MockRunner;
  notifier: MemoryNotifier;
  scn: Scn;
  log: string[];
  ctx(opts?: { maxTransitions?: number; now?: () => Date; sleep?: (ms: number) => Promise<void> }): OrchContext;
}

let envSeq = 0;
function makeEnv(o: { extraHistorical?: number[] } = {}): Env {
  const dir = join(tmp, "env" + ++envSeq);
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  const user = join(dir, "user");
  mkdirSync(dir, { recursive: true });
  G(dir, ["init", "-q", "--bare", "-b", "develop", origin]);
  G(dir, ["init", "-q", "-b", "develop", work]);
  seedFiles(work, o);
  G(work, ["add", "-A"]);
  G(work, ["commit", "-q", "-m", "[human] base"]);
  G(work, ["remote", "add", "origin", origin]);
  G(work, ["push", "-q", "-u", "origin", "develop"]);
  G(dir, ["clone", "-q", origin, user]);
  const scn: Scn = { queues: {}, step0Verdict: "PASS_WITH_NOTES", preflight: [], regress: [], fuzz: [], mergeGate: [], touchSrc: new Set(), shared: false, touchFormal: new Set(), formalCheck: [], formalCalls: [] };
  const wtRoot = join(dir, "wt");
  const runner = new MockRunner({ repoRoot: work, worktreesRoot: wtRoot, exportRoot: join(dir, "exp") }, scn);
  mkdirSync(join(dir, "exp"), { recursive: true });
  const notifier = new MemoryNotifier();
  const log: string[] = [];
  return { dir, origin, work, user, wtRoot, runner, notifier, scn, log, ctx: (opts = {}) => createContext({ root: work, batchId: BATCH, runner, notifier, worktreesRoot: wtRoot, opts: { log: (s) => log.push(s), ...opts } }) };
}

/** “用户”在自己的克隆里把 orch 分支合入 develop 并推送（编排器永远不做这一步） */
function userMerge(e: Env, task: string): string {
  G(e.user, ["fetch", "-q", "origin"]);
  G(e.user, ["checkout", "-q", "develop"]);
  G(e.user, ["merge", "-q", "--ff-only", "origin/develop"]);
  G(e.user, ["merge", "-q", "--no-ff", "-m", "Merge orch/" + task, "origin/orch/" + task]);
  G(e.user, ["push", "-q", "origin", "develop"]);
  return G(e.user, ["rev-parse", "HEAD"]).trim();
}

function userCommitDevelop(e: Env, rel: string, text: string): string {
  G(e.user, ["fetch", "-q", "origin"]);
  G(e.user, ["checkout", "-q", "develop"]);
  G(e.user, ["merge", "-q", "--ff-only", "origin/develop"]);
  put(e.user, rel, text);
  G(e.user, ["add", "-A"]);
  G(e.user, ["commit", "-q", "-m", "[human] develop 前进"]);
  G(e.user, ["push", "-q", "origin", "develop"]);
  return G(e.user, ["rev-parse", "HEAD"]).trim();
}

const originRef = (e: Env, ref: string): string => spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], { cwd: e.origin, encoding: "utf8" }).stdout.trim();
const states = (c: OrchContext): string => c.spec.tasks.map((t) => t.id.slice(-3) + "=" + c.state.tasks[t.id]!.state).join(" ");
const path9 = (c: OrchContext, id: string): string[] => c.state.tasks[id]!.history.map((h) => h.to);

function runTickets(cwd: string): { code: number; out: string } {
  const r = spawnSync(process.execPath, [TICKETS, "status", "--base", "origin/develop"], { cwd, encoding: "utf8" });
  return { code: r.status ?? -1, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

// ---------------------------------------------------------------------------
// 1 validate
// ---------------------------------------------------------------------------

function case1(): void {
  console.log("\n[1] validate 静态校验");
  const mk = (name: string, batch: string, plan: string, handoffs: string[]): string => {
    const root = join(tmp, "v_" + name);
    put(root, BATCH_REL + "/batch.json", batch);
    put(root, BATCH_REL + "/plan.md", plan);
    for (const h of handoffs) put(root, "docs/handoff/" + h + ".md", "x\n");
    return root;
  };
  const t = (id: string, deps: string[] = []): unknown => ({ id, title: id, handoff_path: "docs/handoff/" + id + ".md", step0_required: false, depends_on: deps });
  const A = "T-20261121-a1", B = "T-20261121-b1", C = "T-20261121-c1";
  const good = mk("good", batchJson({ tasks: [t(A), t(B, [A])] }), planText([A, B]), [A, B]);
  const goodErrs = validateBatchDir(good, BATCH);
  expect("合法两单串行批次通过校验", goodErrs.length === 0, goodErrs.join("\n"));
  const cyc = validateBatchDir(mk("cyc", batchJson({ tasks: [t(A, [B]), t(B, [A])] }), planText([A, B]), [A, B]), BATCH);
  expect("依赖环被拦截", cyc.some((e) => e.includes("依赖环")), cyc.join("\n"));
  const dup = validateBatchDir(mk("dup", batchJson({ tasks: [t(A), t(A)] }), planText([A]), [A]), BATCH);
  expect("重复任务 ID 被拦截", dup.some((e) => e.includes("重复")), dup.join("\n"));
  const nohand = validateBatchDir(mk("nohand", batchJson({ tasks: [t(A), t(B, [A])] }), planText([A, B]), [A]), BATCH);
  expect("缺失交接单被拦截，点名任务", nohand.some((e) => e.includes(B) && e.includes("交接单")), nohand.join("\n"));
  const mism = validateBatchDir(mk("mism", batchJson({ tasks: [t(A), t(B, [A])] }), planText([A, C]), [A, B]), BATCH);
  expect("plan.md 与 batch.json 任务不一致被拦截（双向点名）", mism.some((e) => e.includes(B) && e.includes("plan.md")) && mism.some((e) => e.includes(C) && e.includes("batch.json")), mism.join("\n"));
  const mergeOk = validateBatchDir(mk("merge_true", batchJson({ tasks: [t(A)], extra: { auto_merge_develop: true } }), planText([A]), [A]), BATCH);
  expect("auto_merge_develop: true 放行（允许合入本地 develop，仍禁止推送）", mergeOk.length === 0, mergeOk.join("\n"));
  const mergeBad = validateBatchDir(mk("merge_bad", batchJson({ tasks: [t(A)], extra: { auto_merge_develop: "yes" } }), planText([A]), [A]), BATCH);
  expect("auto_merge_develop 非布尔值被拦截", mergeBad.some((e) => e.includes("auto_merge_develop")), mergeBad.join("\n"));
  const push = validateBatchDir(mk("push", batchJson({ tasks: [t(A)], extra: { auto_push_develop: true } }), planText([A]), [A]), BATCH);
  expect("auto_push_develop 非 false 被拦截", push.some((e) => e.includes("auto_push_develop")), push.join("\n"));
  const raw = JSON.parse(batchJson({ tasks: [t(A)] })) as Record<string, unknown>;
  delete raw["auto_merge_develop"];
  const defRes = validateBatchSpec(raw);
  expect("缺省 auto_merge_develop 默认 true", defRes.errors.length === 0 && defRes.spec?.auto_merge_develop === true, defRes.errors.join("\n"));
  const order = validateBatchSpec(JSON.parse(batchJson({ tasks: [t(B, [A]), t(A)] })));
  expect("依赖排在被依赖任务前面被拦截（V1 串行按依赖序）", order.errors.some((e) => e.includes("排在它后面")), order.errors.join("\n"));
  const out: string[] = [];
  const e1 = makeEnv();
  const code = cliSync(e1, ["validate", BATCH], out);
  expect("CLI validate 退出码 0", code === 0, out.join("\n"));
  const outBad: string[] = [];
  put(e1.work, BATCH_REL + "/batch.json", batchJson({ extra: { auto_push_develop: true } }));
  expect("CLI validate 遇错退出码 1 并点名", cliSync(e1, ["validate", BATCH], outBad) === 1 && outBad.join("\n").includes("auto_push_develop"), outBad.join("\n"));
}

/** CLI 是 async；这里用 Atomics 无法等待，所以验证类用例走 spawnSync 子进程 */
function cliSync(e: Env, args: string[], out: string[]): number {
  const r = spawnSync(process.execPath, [join(srcRoot!, "tools/orchestrator.ts"), ...args], { cwd: e.work, encoding: "utf8" });
  out.push((r.stdout ?? "") + (r.stderr ?? ""));
  return r.status ?? -1;
}

// ---------------------------------------------------------------------------
// 2 全链路
// ---------------------------------------------------------------------------

const EIGHT: TaskState[] = ["PREPARE", "STEP0_IMPL", "STEP0_REVIEW", "IMPLEMENTING", "PREFLIGHT", "ACCEPTING", "READY_TO_MERGE"];

async function case2(): Promise<Env> {
  console.log("\n[2] 8 态全链路（auto_merge_develop:false 兼容）+ PASS_WITH_NOTES + 合入后 MERGED 并拉起下一单");
  const e = makeEnv();
  e.scn.touchSrc.add(TB);
  const developBefore = originRef(e, "refs/heads/develop");
  let ctx = e.ctx();
  const s1 = await runBatch(ctx);
  const ta = ctx.state.tasks[TA]!;
  expect("第 1 次 run：第 1 单停在 READY_TO_MERGE，第 2 单仍 PENDING", ta.state === "READY_TO_MERGE" && ctx.state.tasks[TB]!.state === "PENDING" && s1.at?.state === "READY_TO_MERGE", states(ctx) + "\n" + e.log.slice(-8).join("\n"));
  expect("状态流转覆盖 8 态全序（PENDING→PREPARE→STEP0_IMPL→STEP0_REVIEW→IMPLEMENTING→PREFLIGHT→ACCEPTING→READY_TO_MERGE）", JSON.stringify(path9(ctx, TA)) === JSON.stringify(["PENDING", ...EIGHT]), JSON.stringify(path9(ctx, TA)));
  expect("STEP0_REVIEW 返回 PASS_WITH_NOTES：补充追加进交接单并附规范冲突停单护栏，直接进 IMPLEMENTING（第 0 步没有重写）", e.runner.calls.filter((c) => c.stage === "STEP0_IMPL").length === 1 && /## 第 0 步核对补充/.test(get(ta.worktreePath!, "docs/handoff/" + TA + ".md")) && get(ta.worktreePath!, "docs/handoff/" + TA + ".md").includes("疑似新增未裁定语义规则") && get(ta.worktreePath!, "docs/handoff/" + TA + ".md").includes("补一条模块限定探针"), e.runner.calls.map((c) => c.stage).join(","));
  expect("调用顺序：agy 第 0 步 → claude 核对 → agy 编码 → claude 验收；PREFLIGHT 与 ACCEPTING 由主控跑确定性回归（含唯一一次 regress --full --with-cli）", e.runner.calls.map((c) => c.stage + "/" + c.cli).join(",") === "STEP0_IMPL/agy,STEP0_REVIEW/claude,IMPLEMENTING/agy,ACCEPTING/claude" && e.runner.cmds.includes("preflight") && e.runner.cmds.includes("regress-full-cli"), e.runner.calls.map((c) => c.stage).join(",") + " | " + e.runner.cmds.join(","));
  const pr = (stage: TaskState): string => e.runner.calls.find((c) => c.stage === stage)!.prompt;
  expect("第 0 步核对提示词仍说明导出副本没有 .git、不要 git 写操作；正式验收提示词改为验收专用 git worktree、自己提交、可写范围由 ACCEPT_WRITE_RULES 生成；实施线提示词都不带",
    pr("STEP0_REVIEW").includes("没有 .git 目录，不要执行 git add / git commit / git push") && pr("STEP0_REVIEW").includes("Bash") &&
    pr("ACCEPTING").includes("验收专用 git worktree") && pr("ACCEPTING").includes("orch/" + TA + "-acc") && pr("ACCEPTING").includes(renderAcceptWriteRules("docs/handoff/" + TA + ".md")) &&
    !pr("ACCEPTING").includes("没有 .git 目录") && !pr("IMPLEMENTING").includes("没有 .git 目录，不要执行") && !pr("IMPLEMENTING").includes("验收专用 git worktree"),
    pr("ACCEPTING").slice(0, 600));
  expect("工作分支 orch/" + TA + " 已推入本地 bare origin，且与本地分支同尖", originRef(e, "refs/heads/orch/" + TA) === G(e.work, ["rev-parse", "orch/" + TA]).trim() && originRef(e, "refs/heads/orch/" + TA) !== "", originRef(e, "refs/heads/orch/" + TA));
  expect("origin 的 develop 丝毫未动（编排器不碰 develop）", originRef(e, "refs/heads/develop") === developBefore);
  const done = e.notifier.sent.filter((m) => m.kind === "done");
  expect("发出一张 🟢 模板 B 完成摘要卡（验收线 Agent 的 webhook，无预期外时省略“需留意”）", done.length === 1 && done[0]!.agentId === "claude-acceptance" && cardText(done[0]!.payload).includes("【验收通过 / 🟢】") && !cardText(done[0]!.payload).includes("需留意") && cardText(done[0]!.payload).includes("40/40"), JSON.stringify(e.notifier.sent.map((m) => m.kind)));
  const lines = ((done[0]!.payload.card["elements"] as { text: { content: string } }[])[0]!.text.content).split("\n");
  expect("完成卡正文精简（不超过 5 行）", lines.length <= 5, String(lines.length));
  expect("交接单末尾有结论节（验收线写的，已验收）", /## 验收结论[\s\S]*已验收/.test(get(ta.worktreePath!, "docs/handoff/" + TA + ".md")));
  expect("验收线在验收 worktree 里提交的报告经 ff-only 进入工作分支，验收 worktree 与本地 acc 分支已清理",
    existsSync(join(ta.worktreePath!, "docs/tests/2026-11-21_aaa_acceptance.md")) &&
    G(ta.worktreePath!, ["log", "-1", "--format=%s", "--", "docs/tests/2026-11-21_aaa_acceptance.md"]).includes("[claude-acceptance]") &&
    G(e.work, ["branch", "--list", "orch/" + TA + "-acc"]).trim() === "" && !existsSync(ta.worktreePath! + "-acc"),
    G(e.work, ["branch", "--list"]));
  // 用户合入 develop 后再 run
  userMerge(e, TA);
  const wtA = ta.worktreePath!;
  ctx = e.ctx();
  const s2 = await runBatch(ctx);
  expect("用户把第 1 单合入 develop 后再 run：第 1 单自动 MERGED，清理 worktree、锁与本地分支", ctx.state.tasks[TA]!.state === "MERGED" && !existsSync(wtA) && !existsSync(join(e.work, ".orchestrator/locks/" + TA + ".lock")) && G(e.work, ["branch", "--list", "orch/" + TA]).trim() === "", states(ctx) + "\n" + e.log.slice(-6).join("\n"));
  expect("同一次 run 自动拉起第 2 单并推进到 READY_TO_MERGE（无第 0 步：PREPARE 后直接 IMPLEMENTING）", ctx.state.tasks[TB]!.state === "READY_TO_MERGE" && s2.at?.task === TB && !path9(ctx, TB).includes("STEP0_IMPL"), JSON.stringify(path9(ctx, TB)));
  const seed0 = batchSeedRange(BATCH)[0];
  expect("第 2 单改动触及 compiler/src：主控跑了 patch_census、impact_scan 与新种子 fuzz（本批次号段起点）", e.runner.cmds.includes("census") && e.runner.cmds.includes("impact") && e.runner.cmds.includes("fuzz:" + seed0), e.runner.cmds.join(","));
  // 主控每条命令都把命令行与耗时写进运行日志，并汇总进 runs/ 的“主控实测”（T-20261130-orch-step-timing）
  const lg = e.log.join("\n");
  const has = (re: RegExp): boolean => re.test(lg);
  expect("运行日志：预检逐条命令开始时打印命令行与目录，结束时打印退出码与耗时",
    has(new RegExp(TA + "：\\[预检\\] ▶ preflight：node tools/preflight\\.ts --task '" + TA + "' --base '[^']+' --json '[^']+'（目录 [^）]+）")) &&
    has(new RegExp(TA + "：\\[预检\\] ✔ preflight：退出码 0 · 耗时 \\d")) &&
    has(new RegExp(TA + "：\\[预检\\] ▶ regress：node tools/regress\\.ts（目录 [^）]+/compiler）")) &&
    has(new RegExp(TA + "：\\[预检\\] ✔ regress --catalog：退出码 0 · 耗时 ")), lg.slice(-3000));
  expect("运行日志：按 preflight --json 报告打印分项耗时（按耗时降序）",
    has(new RegExp(TA + "：\\[预检\\] ↳ preflight 分项耗时：6 impact_scan 预测比对 1m24s · 1 四大真值源零漂移 12s")), lg.slice(-3000));
  expect("运行日志：预检与验收事实各有一行分步耗时汇总（含合计）",
    has(new RegExp(TA + "：\\[预检\\] 分步耗时：preflight \\S+ · regress \\S+ · regress --catalog \\S+；合计 ")) &&
    has(new RegExp(TA + "：\\[验收事实\\] 分步耗时：导出待验树 \\S+ · regress --full --(?:fast|with-cli) \\S+ · regress --catalog \\S+")), lg.slice(-3000));
  expect("运行日志：第 2 单的 patch_census、impact_scan、fuzz 都打印了命令行",
    has(new RegExp(TB + "：\\[验收事实\\] ▶ patch_census：python3 docs/tests/patch_census\\.py ")) &&
    has(new RegExp(TB + "：\\[验收事实\\] ▶ impact_scan：node compiler/tools/impact_scan\\.ts ")) &&
    has(new RegExp(TB + "：\\[验收事实\\] ▶ fuzz：node tools/fuzz\\.ts --n 3000 --seed " + seed0)), lg.slice(-3000));
  const tbm = ctx.state.tasks[TB]!.measurements;
  expect("分步耗时写进 measurements（runs/ 的“主控实测”随之展示）",
    /^preflight \S+ · regress \S+ · regress --catalog \S+；合计 \S+$/.test(tbm["预检分步耗时"] ?? "") && /patch_census \S+ · 导出基准树 \S+|导出基准树 \S+.*patch_census/.test(tbm["验收事实分步耗时"] ?? "") &&
    get(ctx.state.tasks[TB]!.worktreePath!, BATCH_REL + "/runs/" + TB + ".md").includes("验收事实分步耗时"), JSON.stringify(tbm));
  const batchReg = join(ctx.state.tasks[TB]!.worktreePath!, BATCH_REL + "/fuzz_seeds.json");
  expect("fuzz 种子登记进本批次登记表（随工作分支提交）与本地缓存，全局 fuzz_seeds.json 不动",
    existsSync(batchReg) && (JSON.parse(readFileSync(batchReg, "utf8")) as { allocations: { seed: number; task_id: string }[] }).allocations.some((a) => a.seed === seed0 && a.task_id === TB) &&
    git(ctx.state.tasks[TB]!.worktreePath!, ["log", "--format=%s", "-1", "--", BATCH_REL + "/fuzz_seeds.json"]).out.includes("登记 fuzz 种子 " + seed0) &&
    !get(ctx.state.tasks[TB]!.worktreePath!, "docs/tests/fuzz_seeds.json").includes(String(seed0)) && existsSync(join(e.work, ".orchestrator/state/fuzz_seeds_local.json")));
  return e;
}

// ---------------------------------------------------------------------------
// 3 断点重启与重建
// ---------------------------------------------------------------------------

async function case3(): Promise<void> {
  console.log("\n[3] 断点重启与状态缓存重建");
  const e = makeEnv();
  let ctx = e.ctx({ maxTransitions: 4 });
  const s1 = await runBatch(ctx);
  const mid = ctx.state.tasks[TA]!.state;
  expect("编排器中途被中断（maxTransitions=4）：状态已原子落盘，停在 IMPLEMENTING（该阶段还没开始）", s1.stopped && mid === "IMPLEMENTING" && existsSync(join(e.work, ".orchestrator/state/" + BATCH + ".json")), mid + " " + JSON.stringify(s1));
  const callsBefore = e.runner.calls.length;
  ctx = e.ctx();
  expect("重启后读到落盘状态（同样停在 IMPLEMENTING，已完成阶段的记录还在）", ctx.state.tasks[TA]!.state === "IMPLEMENTING" && ctx.state.tasks[TA]!.steps["step0_review"] !== undefined);
  await runBatch(ctx);
  const stages = e.runner.calls.map((c) => c.stage);
  expect("重跑 run 幂等续接：已完成的第 0 步与核对不重做（各只调用 1 次），续到 READY_TO_MERGE", ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && stages.filter((s) => s === "STEP0_IMPL").length === 1 && stages.filter((s) => s === "STEP0_REVIEW").length === 1 && e.runner.calls.length > callsBefore, stages.join(","));
  // 带 sessionId 续跑：预检失败一次，回到实施，实施线用同一个会话
  const e2 = makeEnv();
  e2.scn.preflight.push({ code: 1, stdout: "preflight 结果：有失败\n[FAIL] 2 三件套闭环核对\n" });
  const c2 = e2.ctx();
  await runBatch(c2);
  const impl = e2.runner.calls.filter((c) => c.stage === "IMPLEMENTING");
  expect("预检失败 → 带错误日志回 IMPLEMENTING，实施线接着第 0 步以来的同一个 sessionId 续跑", impl.length === 2 && impl[0]!.sessionId === "sess-impl-1" && impl[1]!.sessionId === "sess-impl-1" && impl[1]!.prompt.includes("三件套闭环核对"), impl.map((c) => String(c.sessionId)).join(","));
  // 删除状态缓存后从 git + 交接单重建
  userMerge(e, TA);
  ctx = e.ctx();
  await runBatch(ctx);
  expect("（前置）第 1 单已合入、第 2 单跑到 READY_TO_MERGE", ctx.state.tasks[TA]!.state === "MERGED" && ctx.state.tasks[TB]!.state === "READY_TO_MERGE", states(ctx));
  rmSync(join(e.work, ".orchestrator/state/" + BATCH + ".json"));
  const n = e.runner.calls.length;
  ctx = e.ctx();
  expect("删除状态缓存后重建：已合入的第 1 单不重开（MERGED），第 2 单按交接单与分支恢复为 READY_TO_MERGE", ctx.state.tasks[TA]!.state === "MERGED" && ctx.state.tasks[TB]!.state === "READY_TO_MERGE" && e.log.some((l) => l.includes("已从 git 与交接单重建")), states(ctx));
  const s3 = await runBatch(ctx);
  expect("重建后 run：没有任何新的 agent 调用，停在等待用户合并", e.runner.calls.length === n && s3.at?.state === "READY_TO_MERGE", String(e.runner.calls.length - n));
  // 回归（D209 试跑与 Wave 0 P-33 起草发现）：在 develop 上把交接单与 batch.json / plan.md / docs/plan / MEMORY.md / docs/ledger 一起提交并带 Task: 尾标，不算“已合入实施提交”，新建任务必须是 PENDING
  const ep = makeEnv();
  const TP = "T-20261122-planonly";
  put(ep.work, "docs/handoff/" + TP + ".md", handoffText(TP));
  put(ep.work, BATCH_REL + "/batch.json", batchJson({ tasks: [{ id: TP, title: "仅规划提交", handoff_path: "docs/handoff/" + TP + ".md", step0_required: false, depends_on: [] }] }));
  put(ep.work, BATCH_REL + "/plan.md", planText([TP]));
  put(ep.work, "docs/plan/s2_closure_execution_plan.md", "# S2 plan\n");
  put(ep.work, "docs/ledger/compiler.md", "# Ledger\n");
  put(ep.work, "MEMORY.md", "# Memory\n");
  commitIn(ep.work, "agy-acceptance", TP, "docs(handoff): 起草批次、交接单并同步执行计划与台账");
  G(ep.work, ["push", "-q", "origin", "develop"]);
  expect("批前规划提交（handoff + batch.json + plan.md + docs/plan + ledger + MEMORY 带 Task: 尾标）不算已合入（isMergedIntoBase = false）", !isMergedIntoBase(ep.work, TP, "origin/develop", "docs/handoff/" + TP + ".md"));
  const cp = ep.ctx();
  expect("批前规划提交重建状态必须为 PENDING，而非 MERGED", cp.state.tasks[TP]!.state === "PENDING", cp.state.tasks[TP]!.state);
  // 对照：纯文档任务完成时在交接单补了完成情况汇总（或产生任务日志）→ 正确判为已合入
  put(ep.work, "docs/plan/s2_closure_execution_plan.md", "# S2 plan updated\n");
  put(ep.work, "docs/handoff/" + TP + ".md", handoffText(TP) + "\n## 完成情况汇总\n\n已完成。\n");
  commitIn(ep.work, "agy-code", TP, "docs(plan): 完成规划更新与汇总");
  G(ep.work, ["push", "-q", "origin", "develop"]);
  expect("纯规划任务补齐完成情况汇总后正确判为已合入（isMergedIntoBase = true）", isMergedIntoBase(ep.work, TP, "origin/develop", "docs/handoff/" + TP + ".md"));
}

// ---------------------------------------------------------------------------
// 4 超时保留现场与 retry；LocalRunner 真调 fake CLI
// ---------------------------------------------------------------------------

const TOKEN = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function fakeBin(name: "agy" | "claude"): string {
  const dir = join(tmp, "bin_" + name);
  mkdirSync(dir, { recursive: true });
  const receipt = JSON.stringify({ verdict: "PASS", commit: null, summary: "fake 完成", unexpected_notes: [] });
  const script = [
    "#!/usr/bin/env bash",
    'printf "%s\\n" "$@" > "$FAKE_ARGS"',
    'case "$FAKE_MODE" in',
    "  sleep) sleep 30 ;;",
    '  garbage) echo "这不是 JSON" ;;',
    "  leak)",
    '    echo "调用 https://open.larksuite.com/open-apis/bot/v2/hook/' + TOKEN + ' JENNY_LARK_' + 'SECRET=topsecret123" >&2',
    "    echo '{\"session_id\":\"s-leak\",\"structured_output\":" + receipt + "}' ;;",
    '  result) echo \'{"type":"result","session_id":"s-9","result":' + JSON.stringify(receipt) + "}' ;;",
    "  *) echo '{\"session_id\":\"conv-42\",\"structured_output\":" + receipt + "}' ;;",
    "esac",
  ].join("\n") + "\n";
  writeFileSync(join(dir, name), script);
  chmodSync(join(dir, name), 0o755);
  return dir;
}

async function case4(): Promise<void> {
  console.log("\n[4] 超时保留现场与 retry；abort；LocalRunner 真调 fake CLI");
  const e = makeEnv();
  e.scn.queues.IMPLEMENTING = [{ timedOut: true, sessionId: "sess-t" }];
  let ctx = e.ctx();
  await runBatch(ctx);
  const ta = ctx.state.tasks[TA]!;
  const logs = existsSync(join(e.work, ".orchestrator/logs", BATCH, TA)) ? readdirSync(join(e.work, ".orchestrator/logs", BATCH, TA)) : [];
  expect("CLI 超时：任务进 BLOCKED_HUMAN（RUNTIME_ERROR），worktree、原始日志与 sessionId 都保留", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "RUNTIME_ERROR" && ta.block.resume === "IMPLEMENTING" && existsSync(ta.worktreePath!) && logs.some((l) => l.includes("IMPLEMENTING")) && ta.implSessionId === "sess-t", states(ctx) + " " + JSON.stringify(logs));
  const red = e.notifier.sent.filter((m) => m.kind === "meltdown");
  expect("超时发出 🔴 熔断卡，用实施线 Agent 的 webhook", red.length === 1 && red[0]!.agentId === "agy-code" && cardText(red[0]!.payload).includes("【熔断暂停 / 🔴】"), JSON.stringify(e.notifier.sent.map((m) => m.kind + ":" + m.agentId)));
  expect("决策单落盘并随分支提交，工作分支已推送（保留现场供审阅）", git(ta.worktreePath!, ["ls-tree", "-r", "--name-only", "HEAD"]).out.includes(ta.block!.decisionFile) && originRef(e, "refs/heads/orch/" + TA) === G(e.work, ["rev-parse", "orch/" + TA]).trim());
  const r = await retryTask(ctx, TA, { run: true });
  const impl = e.runner.calls.filter((c) => c.stage === "IMPLEMENTING");
  expect("retry 携带原 sessionId 恢复：实施线第 2 次调用用 sess-t，随后整条链路走完", r.ok && impl.length === 2 && impl[1]!.sessionId === "sess-t" && ctx.state.tasks[TA]!.state === "READY_TO_MERGE", r.message + " " + states(ctx));
  expect("retry 的提示词里带有“人工 retry”补充", impl[1]!.prompt.includes("人工 retry"));
  // abort（不清理）
  const e2 = makeEnv();
  e2.scn.queues.IMPLEMENTING = [{ timedOut: true }];
  ctx = e2.ctx();
  await runBatch(ctx);
  const wt2 = ctx.state.tasks[TA]!.worktreePath!;
  const ab = await abortTask(ctx, TA, "不做了", { cleanup: false });
  expect("abort（不加 --cleanup）：任务 ABORTED、排他锁释放，worktree 与本地分支保留", ab.ok && ctx.state.tasks[TA]!.state === "ABORTED" && !existsSync(join(e2.work, ".orchestrator/locks/" + TA + ".lock")) && existsSync(wt2) && G(e2.work, ["branch", "--list", "orch/" + TA]).trim() !== "", ab.message);
  expect("已终止的任务不能再终止", (await abortTask(ctx, TA, "再来", { cleanup: false })).ok === false);
  const e3 = makeEnv();
  e3.scn.queues.IMPLEMENTING = [{ timedOut: true }];
  ctx = e3.ctx();
  await runBatch(ctx);
  const wt3 = ctx.state.tasks[TA]!.worktreePath!;
  await abortTask(ctx, TA, "不做了", { cleanup: true });
  expect("abort --cleanup：worktree 与本地分支一并清理", !existsSync(wt3) && G(e3.work, ["branch", "--list", "orch/" + TA]).trim() === "" && ctx.state.tasks[TA]!.worktreePath === null);
  const st: string[] = [];
  const stCode = await cli(["status", BATCH], { cwd: e3.work, runner: e3.runner, notifier: e3.notifier, out: (s) => st.push(s) });
  expect("CLI status 列出每张单的状态、耗时、返工次数与卡点", stCode === 0 && st.join("\n").includes(TA + "  ABORTED") && st.join("\n").includes("返工 0") && st.join("\n").includes(TB + "  PENDING"), st.join("\n"));

  // LocalRunner 真调 fake CLI：参数、信封解析、超时、脱敏、非法输出
  const e4 = makeEnv();
  const agyDir = fakeBin("agy");
  const claudeDir = fakeBin("claude");
  const argsFile = join(tmp, "args.txt");
  const mkRunner = (mode: string): LocalRunner => new LocalRunner({ repoRoot: e4.work, worktreesRoot: e4.wtRoot, env: { PATH: agyDir + ":" + claudeDir + ":" + process.env["PATH"], FAKE_ARGS: argsFile, FAKE_MODE: mode } });
  const tag = { batchId: BATCH, taskId: TA, stage: "IMPLEMENTING" as TaskState };
  const base = { cwd: e4.work, prompt: "你好，开工", schemaPath: "s.json", timeoutSec: 20, tag };
  const a1 = await mkRunner("ok").runAgent({ ...base, cli: "agy", sessionId: "conv-1", model: "m1" });
  const args1 = readFileSync(argsFile, "utf8").split("\n");
  const schemaArg = args1[args1.indexOf("--json-schema") + 1] ?? "";
  expect("agy：-p / --mode auto / --output-format json / --json-schema（内联 JSON，同回执 schema）/ --model / --conversation 参数齐全", args1.includes("-p") && args1.includes("你好，开工") && args1[args1.indexOf("--mode") + 1] === "auto" && args1[args1.indexOf("--output-format") + 1] === "json" && JSON.stringify(JSON.parse(schemaArg)) === JSON.stringify(AGENT_RECEIPT_SCHEMA) && args1[args1.indexOf("--model") + 1] === "m1" && args1[args1.indexOf("--conversation") + 1] === "conv-1", args1.join(" | ").slice(0, 400));
  expect("agy：信封 structured_output 解析为回执，取到 conversation / session id", a1.receipt?.verdict === "PASS" && a1.sessionId === "conv-42" && a1.code === 0, JSON.stringify(a1));
  const c1 = await mkRunner("result").runAgent({ ...base, cli: "claude", sessionId: "s-8" });
  const args2 = readFileSync(argsFile, "utf8").split("\n");
  expect("claude：--json-schema 内联、导出副本放开 --allowedTools（含 Bash/Edit/Write）与 --permission-mode bypassPermissions、--resume 参数齐全", args2.includes("--json-schema") && (args2[args2.indexOf("--allowedTools") + 1] ?? "").includes("Bash,Edit,Write") && args2[args2.indexOf("--permission-mode") + 1] === "bypassPermissions" && args2[args2.indexOf("--resume") + 1] === "s-8", args2.join(" | ").slice(0, 400));
  expect("claude：信封 result（JSON 字符串）解析为回执，取到 session_id", c1.receipt?.verdict === "PASS" && c1.sessionId === "s-9", JSON.stringify(c1));
  const t0 = Date.now();
  const to = await mkRunner("sleep").runAgent({ ...base, cli: "agy", timeoutSec: 1, sessionId: "keep-me" });
  expect("LocalRunner 超时：终止子进程（用时远小于 30 秒）、标记 timedOut、日志文件仍在、保留已知 sessionId", to.timedOut === true && to.code === 124 && Date.now() - t0 < 15000 && existsSync(to.rawLogPath) && to.sessionId === "keep-me", JSON.stringify(to));
  const lk = await mkRunner("leak").runAgent({ ...base, cli: "agy" });
  const leakFiles = readdirSync(join(e4.work, ".orchestrator/logs", BATCH, TA)).map((f) => readFileSync(join(e4.work, ".orchestrator/logs", BATCH, TA, f), "utf8")).join("\n");
  expect("日志脱敏：stdout / stderr 日志里没有 Webhook Token 与 JENNY_LARK_SECRET 明文", lk.receipt?.verdict === "PASS" && !leakFiles.includes(TOKEN) && !leakFiles.includes("topsecret123") && leakFiles.includes("hook/***") && leakFiles.includes("JENNY_LARK_SECRET=***"), leakFiles.slice(0, 400));
  const gb = await mkRunner("garbage").runAgent({ ...base, cli: "agy" });
  expect("非法输出（不是 JSON）：不产生回执，给出原因", gb.receipt === undefined && (gb.error ?? "").includes("没有可解析的 JSON"), JSON.stringify(gb));
  const cmdRes = await mkRunner("ok").runCommand(e4.work, "echo " + "hook/" + TOKEN, 10);
  expect("runCommand 输出同样脱敏", !cmdRes.stdout.includes(TOKEN) && cmdRes.stdout.includes("hook/***"), cmdRes.stdout);
  // parseAgentOutput 的几种信封
  const rc = { verdict: "PASS", commit: null, summary: "s", unexpected_notes: [] };
  expect("parseAgentOutput：直接回执 / 对象 result / 非法 verdict / 缺回执", parseAgentOutput(JSON.stringify(rc)).receipt?.verdict === "PASS" && parseAgentOutput(JSON.stringify({ conversation_id: "c", result: rc })).sessionId === "c" && parseAgentOutput(JSON.stringify({ verdict: "MAYBE", summary: "s", unexpected_notes: [] })).errors.some((x) => x.includes("verdict 非法")) && parseAgentOutput('{"session_id":"z"}').errors.length > 0);
  expect("回执校验：NEED_HUMAN 必须带 human_gate", parseAgentOutput(JSON.stringify({ verdict: "NEED_HUMAN", summary: "s", unexpected_notes: [] })).errors.some((x) => x.includes("human_gate")));
}

// ---------------------------------------------------------------------------
// 5 PREFLIGHT 退出码 2 决策门与 decide 闭环
// ---------------------------------------------------------------------------

const planOf = (e: Env, task: string, ctx: OrchContext): string => get(ctx.state.tasks[task]!.worktreePath!, BATCH_REL + "/plan.md");
void planOf;

async function case5(): Promise<void> {
  console.log("\n[5] PREFLIGHT 退出码 2 决策门与 decide 闭环；机械失败重试上限");
  const e = makeEnv();
  e.scn.preflight = [{ code: 2, stdout: "[UNEXPECTED] 6 impact_scan 预测清单之外的诊断变化 3 处（退出码 2，交人类决策）\n  [新增拒绝] tests/spec/foo.jn\n" }];
  let ctx = e.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const wt = ta.worktreePath!;
  expect("退出码 2：不盲目重试，直接 BLOCKED_HUMAN（UNEXPECTED_IMPACT），preflight 只跑了 1 次、实施线只调用 1 次", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "UNEXPECTED_IMPACT" && e.runner.cmds.filter((c) => c === "preflight").length === 1 && e.runner.calls.filter((c) => c.stage === "IMPLEMENTING").length === 1, states(ctx) + " " + e.runner.cmds.join(","));
  const docRel = ta.block?.decisionFile ?? "";
  const getDoc = (root: string): string => (docRel !== "" && existsSync(join(root, docRel)) ? get(root, docRel) : "");
  expect("写决策单 decisions/<TaskID>_Q1.md（5 段完整信息）并随分支提交", docRel.endsWith("/decisions/" + TA + "_Q1.md") && git(wt, ["ls-tree", "-r", "--name-only", "HEAD"]).out.includes(docRel) && parseDecisionDoc(getDoc(wt)).sections.length === 5, docRel);
  const plan1 = get(wt, BATCH_REL + "/plan.md");
  expect("plan.md §5 决策清单索引出现 Q01，状态待拍板，带详情链接", /\| Q01 \| T-20261121-aaa \| 预测外影响：[^|]*\| 待拍板 \|/.test(plan1) && plan1.includes("decisions/" + TA + "_Q1.md"), plan1.split("\n").filter((l) => l.includes("Q01")).join("\n"));
  expect("退出码 2 时工作分支已推送到 origin（供用户在 GitHub 审阅）", originRef(e, "refs/heads/orch/" + TA) === G(e.work, ["rev-parse", "orch/" + TA]).trim());
  const card = e.notifier.sent.find((m) => m.kind === "decision");
  expect("发 🟠 决策卡：实施线 webhook、5 段、带可复制的 decide 命令与决策单路径", card !== undefined && card.agentId === "agy-code" && cardText(card.payload).includes("【需决策 / 🟠】") && cardText(card.payload).includes("decide " + TA + " --choice A") && cardText(card.payload).includes(docRel), JSON.stringify(e.notifier.sent.map((m) => m.kind + ":" + m.agentId)));
  const tk1 = runTickets(wt);
  expect("暂停状态下 tickets.ts status 零 [WARN]", tk1.code === 0 && !tk1.out.includes("[WARN]"), tk1.out.split("\n").filter((l) => l.includes("[WARN]")).join("\n"));
  // 用 CLI 决策并续跑
  const out: string[] = [];
  const code = await cli(["decide", TA, "--choice", "A", "--note", "接受这些预测外变化，已确认是预期内"], { cwd: e.work, runner: e.runner, notifier: e.notifier, out: (s) => out.push(s), opts: { skipFetch: false } });
  ctx = e.ctx();
  ta = ctx.state.tasks[TA]!;
  const wt2 = ta.worktreePath!;
  expect("decide A --note：回写决策单（已拍板 + 说明）并续跑到 READY_TO_MERGE", code === 0 && ta.state === "READY_TO_MERGE" && getDoc(wt2).includes("已拍板") && getDoc(wt2).includes("接受这些预测外变化"), out.join("\n") + states(ctx));
  const plan2 = get(wt2, BATCH_REL + "/plan.md");
  expect("plan.md §5 同步成已拍板并带结论摘要", /\| Q01 \| T-20261121-aaa \|[^\n]*\| 已拍板 \| 选 A：接受这些预测外变化/.test(plan2), plan2.split("\n").filter((l) => l.includes("Q01")).join("\n"));
  expect("用户决策说明注入下次实施调用（回到 IMPLEMENTING 后提示词里有“用户决策 Q1”）", e.runner.calls.filter((c) => c.stage === "IMPLEMENTING").some((c) => c.prompt.includes("用户决策 Q1") && c.prompt.includes("接受这些预测外变化")));
  expect("决策以 [human] 提交记录用户的决定", git(wt2, ["log", "--format=%s", "-30"]).out.includes("[human] docs(orchestrator): 决策 Q1 拍板（选 A）"));
  // 普通机械失败（退出码 1）最多重试 2 次后熔断
  const e2 = makeEnv();
  e2.scn.preflight = [1, 1, 1].map(() => ({ code: 1, stdout: "[FAIL] 3 工作区洁净与防越界\n" }));
  ctx = e2.ctx();
  await runBatch(ctx);
  const ta2 = ctx.state.tasks[TA]!;
  expect("机械失败（退出码 1）：重试 2 次后第 3 次失败熔断 REWORK_LIMIT（preflight 3 次、实施 3 次）", ta2.state === "BLOCKED_HUMAN" && ta2.block?.gate_type === "REWORK_LIMIT" && ta2.preflightRetries === 2 && e2.runner.cmds.filter((c) => c === "preflight").length === 3 && e2.runner.calls.filter((c) => c.stage === "IMPLEMENTING").length === 3, states(ctx) + " " + e2.runner.cmds.join(","));
  expect("熔断发 🔴 卡", e2.notifier.sent.some((m) => m.kind === "meltdown" && cardText(m.payload).includes("【熔断暂停 / 🔴】")));
  // decide --no-run 只记录；hold 保持暂停；applyDecision 纯函数
  const before = JSON.stringify(ctx.state);
  const bad = applyDecision(ctx.state, TA, { choice: "Z" }, "2026-11-21T00:00:00.000Z");
  expect("applyDecision：未知选项报错，且不改动传入的状态（纯函数）", bad.error?.includes("不存在") === true && JSON.stringify(ctx.state) === before);
  expect("applyDecision：任务不在 BLOCKED_HUMAN 时报错", applyDecision(ctx.state, TB, { choice: "A" }, "x").error?.includes("不在 BLOCKED_HUMAN") === true);
  const callsBeforeHold = e2.runner.calls.length;
  const held = await decideTask(ctx, TA, { choice: "C", note: "先放着" }, { run: true });
  expect("选“暂停”类选项：只记录，任务保持 BLOCKED_HUMAN，不续跑", held.ok && ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.decision?.choice === "C" && e2.runner.calls.length === callsBeforeHold, held.message);
  const nr = await decideTask(ctx, TA, { choice: "A", note: "继续" }, { run: false });
  const callsNow = e2.runner.calls.length;
  expect("暂停后可再决策；--no-run 只回到 IMPLEMENTING，不续跑（没有新 agent 调用）", nr.ok && ctx.state.tasks[TA]!.state === "IMPLEMENTING" && callsNow === e2.runner.calls.length, nr.message);
  const cont = await runBatch(ctx);
  expect("之后 run 从 IMPLEMENTING 续跑到 READY_TO_MERGE", cont.at?.state === "READY_TO_MERGE" && e2.runner.calls.length > callsNow, states(ctx));
}

// ---------------------------------------------------------------------------
// 6 返工上限与健全性零容忍熔断
// ---------------------------------------------------------------------------

async function case6(): Promise<void> {
  console.log("\n[6] 验收返工上限、健全性零容忍熔断、回执非法熔断");
  // (a) 首轮 REWORK 自动回 IMPLEMENTING，复核通过
  const a = makeEnv();
  a.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["补探针 X"] } }, {}];
  let ctx = a.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const impl = a.runner.calls.filter((c) => c.stage === "IMPLEMENTING");
  expect("首轮 REWORK 自动回 IMPLEMENTING（reworkCount = 1），返工清单进提示词，复核通过后到 READY_TO_MERGE", ta.state === "READY_TO_MERGE" && ta.reworkCount === 1 && impl.length === 2 && impl[1]!.prompt.includes("补探针 X") && impl[1]!.prompt.includes("完成情况汇总（返工）") && a.runner.calls.filter((c) => c.stage === "ACCEPTING").length === 2, states(ctx) + " rework=" + ta.reworkCount);
  expect("复核轮验收线沿用同一个 sessionId，交接单有“退回返工”与“复核结论”两节", a.runner.calls.filter((c) => c.stage === "ACCEPTING")[1]!.sessionId === "sess-accept-1" && /退回返工/.test(get(ta.worktreePath!, "docs/handoff/" + TA + ".md")) && /## 复核结论/.test(get(ta.worktreePath!, "docs/handoff/" + TA + ".md")));
  // (b) 第 2 轮仍 REWORK → 红色熔断
  const b = makeEnv();
  b.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["问题 1"] } }, { receipt: { verdict: "REWORK", rework_items: ["问题 2"] } }];
  ctx = b.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("第 2 轮验收仍 REWORK（reworkCount ≥ 1）→ 立即 🔴 熔断（REWORK_LIMIT），不再自动重试", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "REWORK_LIMIT" && ta.reworkCount === 1 && b.runner.calls.filter((c) => c.stage === "IMPLEMENTING").length === 2 && b.notifier.sent.some((m) => m.kind === "meltdown"), states(ctx) + " " + b.runner.calls.map((c) => c.stage).join(","));
  // (c) soundness_defects > 0：严禁带病 PASS；首轮 REWORK 可自主返工，复核轮仍有缺陷则强制红色熔断
  const c = makeEnv();
  c.scn.queues.ACCEPTING = [{ receipt: { verdict: "PASS", metrics: { soundness_defects: 2 } } }];
  ctx = c.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("验收回执 soundness_defects > 0（即使 verdict 是 PASS）→ 🔴 熔断 SOUNDNESS_REDLINE，不自动返工、不合入/不发完成卡", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "SOUNDNESS_REDLINE" && ta.reworkCount === 0 && !c.notifier.sent.some((m) => m.kind === "done") && c.notifier.sent.some((m) => m.kind === "meltdown"), states(ctx));
  const c2 = makeEnv();
  c2.scn.queues.ACCEPTING = [
    { receipt: { verdict: "REWORK", rework_items: ["修漏路径 x"], metrics: { soundness_defects: 1 } } },
    { receipt: { verdict: "REWORK", rework_items: ["仍未清零 x"], metrics: { soundness_defects: 1 } } },
  ];
  ctx = c2.ctx();
  await runBatch(ctx);
  expect("首轮 verdict=REWORK 且带健全性缺陷：允许自主返工 1 轮；复核轮仍未清零则强制 🔴 SOUNDNESS_REDLINE 熔断",
    ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.gate_type === "SOUNDNESS_REDLINE" && ctx.state.tasks[TA]!.reworkCount === 1 && c2.runner.calls.filter((x) => x.stage === "IMPLEMENTING").length === 2,
    states(ctx) + " rework=" + ctx.state.tasks[TA]!.reworkCount);
  // (d) 回执非法
  const d = makeEnv();
  d.scn.queues.IMPLEMENTING = [{ invalid: true }];
  ctx = d.ctx();
  await runBatch(ctx);
  expect("CLI 返回非法 JSON 回执 → 🔴 熔断 RUNTIME_ERROR（BLOCKED_HUMAN）", ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.gate_type === "RUNTIME_ERROR" && ctx.state.tasks[TA]!.block?.title.includes("回执无法解析") === true && d.notifier.sent.some((m) => m.kind === "meltdown"), states(ctx));
  const d2 = makeEnv();
  d2.scn.queues.ACCEPTING = [{ invalid: true }];
  ctx = d2.ctx();
  await runBatch(ctx);
  expect("验收线回执非法同样熔断", ctx.state.tasks[TA]!.block?.gate_type === "RUNTIME_ERROR" && ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN");
  // (e) 主控 fuzz 实测出非基线健全性缺陷：进验收前不硬拦，交给验收线判断；验收线回 REWORK（带 soundness_defects）首轮返工，第 2 轮仍未清零 → 🔴 SOUNDNESS_REDLINE；若验收线误给 PASS → 收单硬红线拦截
  const f = makeEnv();
  f.scn.touchSrc.add(TA);
  const defectBlock = "❌ 内存健全性缺陷 #1：种子 E0106/E0106-P9.jn，变异「形参模态 → mut」：[LEAK] buf\n--- 最小化后 ---\nfn take(mut v: Vec<i64>) -> i64 { return v[0] }\n\n按内存规则拒绝码：E0211 1/1\n";
  f.scn.fuzz = [
    { code: 1, stdout: defectBlock + "差分：接受 10（干净 9，未验证 0，健全性缺陷 1（内存）/ 0（类型））\n" },
    { code: 1, stdout: defectBlock + "差分：接受 10（干净 9，未验证 0，健全性缺陷 1（内存）/ 0（类型））\n" },
  ];
  f.scn.queues.ACCEPTING = [
    { receipt: { verdict: "REWORK", summary: "确认主控 fuzz 健全性缺陷为本单引入", rework_items: ["修复 LEAK buf"], metrics: { soundness_defects: 1 } } },
    { receipt: { verdict: "REWORK", summary: "复核轮健全性缺陷仍未清零", rework_items: ["仍存在 LEAK buf"], metrics: { soundness_defects: 1 } } },
  ];
  ctx = f.ctx();
  await runBatch(ctx);
  const accPromptF1 = f.runner.calls.filter((x) => x.stage === "ACCEPTING")[0]?.prompt ?? "";
  expect("主控实测 fuzz 出健全性缺陷：进验收前不硬拦，交验收线判断；验收线退回首轮返工，第 2 轮仍未清零则 🔴 熔断 SOUNDNESS_REDLINE",
    ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.gate_type === "SOUNDNESS_REDLINE" && ctx.state.tasks[TA]!.reworkCount === 1 && f.runner.calls.filter((x) => x.stage === "ACCEPTING").length === 2 && f.runner.calls.filter((x) => x.stage === "IMPLEMENTING").length === 2,
    states(ctx));
  expect("主控 fuzz 带 --show 跑出最小化程序：验收线提示词含异常汇总与最小化程序，熔断证据亦完整",
    f.runner.fuzzCmds.every((c) => /--show [1-9]/.test(c)) &&
    accPromptF1.includes("⚠️ 主控实测发现以下异常项") &&
    accPromptF1.includes("【硬红线】") &&
    accPromptF1.includes("--- 最小化后 ---") &&
    accPromptF1.includes("fn take(mut v"),
    JSON.stringify(f.runner.fuzzCmds) + accPromptF1.slice(0, 600));
  // (e1b) 收单防呆：主控 fuzz 有非基线健全性缺陷，验收线误给 PASS → 收单硬红线拦截 SOUNDNESS_REDLINE，严禁带病放行
  const fPass = makeEnv();
  fPass.scn.touchSrc.add(TA);
  fPass.scn.fuzz = [{ code: 1, stdout: defectBlock + "差分：接受 10（干净 9，未验证 0，健全性缺陷 1（内存）/ 0（类型））\n" }];
  ctx = fPass.ctx();
  await runBatch(ctx);
  expect("主控 fuzz 存在非基线健全性缺陷时验收线误给 PASS → 收单硬红线拦截 🔴 SOUNDNESS_REDLINE，不合入、不发完成卡",
    ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.gate_type === "SOUNDNESS_REDLINE" && ctx.state.tasks[TA]!.reworkCount === 0 && !fPass.notifier.sent.some((m) => m.kind === "done"),
    states(ctx));
  // (e2) H02：fuzz 非零退出但健全性缺陷 0 / 0（R5b 不可达语句变多）→ 进验收前不硬拦，由验收线核实退回返工并换新种子通过
  const f2 = makeEnv();
  f2.scn.touchSrc.add(TA);
  f2.scn.fuzz = [{ code: 1, stdout: "差分：接受 10（干净 10，未验证 0，健全性缺陷 0（内存）/ 0（类型））\n变异后不可达语句变多的变异体 3（R5b，须为 0）。\n" }];
  f2.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", summary: "R5b 不可达语句变多需修复", rework_items: ["修复 R5b 不可达语句变多的变异体 3"] } }, {}];
  ctx = f2.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const f2Acc1 = f2.runner.calls.filter((x) => x.stage === "ACCEPTING")[0]?.prompt ?? "";
  expect("H02 fuzz 退出码非 0（健全性缺陷 0 / 0，R5b = 3）：写入事实异常项交验收线判断，验收线退回后换新种子通过",
    ta.reworkCount === 1 && f2Acc1.includes("新种子 fuzz 未通过") && f2Acc1.includes("退出码 1") && f2Acc1.includes("R5b") && f2Acc1.includes("变异体 3") && f2.runner.calls.filter((x) => x.stage === "ACCEPTING").length === 2,
    states(ctx) + " " + f2Acc1.slice(0, 600));
  const sb0 = batchSeedRange(BATCH)[0];
  expect("H02 返工后换新种子（号段内下一个）重跑 fuzz，通过后进入 READY_TO_MERGE", ta.state === "READY_TO_MERGE" && f2.runner.cmds.filter((c) => c.startsWith("fuzz:")).join(",") === "fuzz:" + sb0 + ",fuzz:" + (sb0 + 1), f2.runner.cmds.join(","));
  // (e3) impact_scan 预测清单外变化（如并行单新合入探针）：主控不硬拦，交验收线核实后给 PASS_WITH_NOTES 直接通过（0 返工、0 熔断）
  const imp = makeEnv();
  imp.scn.touchSrc.add(TA);
  imp.scn.impactResults = [[{ file: "docs/tests/parallel_probe/l10.jn", cat: "otherChange" }]];
  imp.scn.queues.ACCEPTING = [{ receipt: { verdict: "PASS_WITH_NOTES", summary: "已核实 l10.jn 为并行单新探针去叠报，合理放行", unexpected_notes: ["l10.jn 为并行单新探针合理变化"] } }];
  ctx = imp.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const impAcc = imp.runner.calls.filter((x) => x.stage === "ACCEPTING")[0]?.prompt ?? "";
  expect("impact_scan 预测外变化：主控不硬拦，提示验收线核实；验收线给 PASS_WITH_NOTES 后直接 READY_TO_MERGE（0 返工、0 熔断）",
    ta.state === "READY_TO_MERGE" && ta.reworkCount === 0 && imp.runner.calls.filter((x) => x.stage === "ACCEPTING").length === 1 && impAcc.includes("impact_scan 出现预测清单之外的变化") && impAcc.includes("l10.jn") && !impAcc.includes("【硬红线】impact_scan"),
    states(ctx) + " " + impAcc.slice(0, 600));
  const fz = (o: Partial<AcceptanceFacts["fuzz"]>): AcceptanceFacts => ({ tip: "abc", mergeBase: "def", changedFiles: [], exportDir: "x", regressFull: { code: 0, summary: "40/40" }, catalog: { code: 0 }, census: { ran: false }, impact: { ran: false, unexpected: [] }, fuzz: { ran: true, seed: 20280009, ...o }, probes: { ran: false }, notes: [] });
  const v1 = factsVerdict(fz({ code: 1, memoryDefects: 0, typeDefects: 0, deadIntroduced: 2 }));
  const v2 = factsVerdict(fz({ code: 0, memoryDefects: 0, typeDefects: 0 }));
  const v3 = factsVerdict(fz({ code: 1, memoryDefects: 2, typeDefects: 0 }));
  expect("factsVerdict：fuzz 非零退出 + 缺陷 0 → 异常项（非硬红线）；退出 0 → 无；非基线健全性缺陷 → hardBlockers 含健全性缺陷",
    v1.reworkItems.some((x) => x.includes("fuzz 未通过") && x.includes("R5b")) && v1.hardBlockers.length === 0 && v1.soundness === 0 && v2.reworkItems.length === 0 && v2.hardBlockers.length === 0 && v3.soundness === 2 && v3.reworkItems.length === 0 && v3.hardBlockers.some((x) => x.includes("健全性缺陷")),
    JSON.stringify([v1, v2, v3]));
  // (f) 导出副本 regress --full --with-cli 红 → 交验收线判断：验收线退回返工后复核通过；若验收线误给 PASS 则收单硬红线拦截
  const g = makeEnv();
  g.scn.mergeGate = [{ code: 1, stdout: "38 / 40 项通过\n" }];
  g.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", summary: "regress --full 未全绿需修复", rework_items: ["修复 regress 失败项"] } }, {}];
  ctx = g.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("主控实测 regress --full 未全绿 → 交验收线判断后退回返工 1 轮，随后复核通过",
    ta.reworkCount === 1 && ta.state === "READY_TO_MERGE" && g.runner.calls.filter((x) => x.stage === "ACCEPTING").length === 2 && (g.runner.calls.filter((x) => x.stage === "ACCEPTING")[0]?.prompt ?? "").includes("【硬红线】导出副本 regress --full --fast 未全绿"),
    states(ctx));
  const gPass = makeEnv();
  gPass.scn.mergeGate = [{ code: 1, stdout: "38 / 40 项通过\n" }];
  ctx = gPass.ctx();
  await runBatch(ctx);
  expect("主控实测 regress --full 未全绿时验收线误给 PASS → 收单硬红线拦截（RUNTIME_ERROR），严禁带病合入",
    ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.gate_type === "RUNTIME_ERROR" && (ctx.state.tasks[TA]!.block?.title ?? "").includes("硬红线"),
    states(ctx));
  // (g) 验收线忘写结论 → 主控补写（越界见用例组 6c）
  const h = makeEnv();
  h.scn.queues.ACCEPTING = [{ noConclusion: true }];
  ctx = h.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const hand = get(ta.worktreePath!, "docs/handoff/" + TA + ".md");
  expect("验收线没写结论：主控按回执补写“## 验收结论 / 已验收”", ta.state === "READY_TO_MERGE" && /## 验收结论\n\n- \*\*结论：\*\* 已验收[\s\S]*由编排器按回执补写/.test(hand), hand.slice(-400));
  // (i) 实施线声称完成却没有新提交
  const i = makeEnv();
  i.scn.queues.IMPLEMENTING = [{ noCommit: true }];
  ctx = i.ctx();
  await runBatch(ctx);
  expect("实施线回执 PASS 但分支上没有新提交 → 不盲信：BLOCKED_HUMAN（RUNTIME_ERROR）", ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && ctx.state.tasks[TA]!.block?.title.includes("没有产生新提交") === true, states(ctx));
  // (j) 第 0 步 MINOR_FIX 退回 1 次，第 2 次不过熔断；NEED_HUMAN 带 human_gate
  const j = makeEnv();
  j.scn.queues.STEP0_REVIEW = [{ receipt: { verdict: "MINOR_FIX", rework_items: ["补触点 Y"] } }, { receipt: { verdict: "PASS" } }];
  ctx = j.ctx();
  await runBatch(ctx);
  expect("第 0 步核对 MINOR_FIX：退回 STEP0_IMPL 重写 1 次（带条目），第 2 次通过", j.runner.calls.filter((x) => x.stage === "STEP0_IMPL").length === 2 && j.runner.calls.filter((x) => x.stage === "STEP0_IMPL")[1]!.prompt.includes("补触点 Y") && ctx.state.tasks[TA]!.step0Fixes === 1 && ctx.state.tasks[TA]!.state === "READY_TO_MERGE", states(ctx));
  const k = makeEnv();
  k.scn.queues.STEP0_REVIEW = [{ receipt: { verdict: "MINOR_FIX", rework_items: ["x"] } }, { receipt: { verdict: "MINOR_FIX", rework_items: ["y"] } }];
  ctx = k.ctx();
  await runBatch(ctx);
  expect("第 0 步第 2 次仍不合格 → 熔断 REWORK_LIMIT", ctx.state.tasks[TA]!.block?.gate_type === "REWORK_LIMIT" && ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN");
  const n = makeEnv();
  n.scn.queues.IMPLEMENTING = [{ receipt: { verdict: "NEED_HUMAN", summary: "规范 §3.2 与 §5.1 矛盾", human_gate: { gate_type: "SPEC_RULING", background: "§3.2 说 A，§5.1 说 B。", evidence: "两处原文在 docs/design/specs/x.md 第 10、40 行。", options: [{ key: "A", label: "A（推荐）：按 §3.2", pros_cons: "改动小" }, { key: "B", label: "B：按 §5.1", pros_cons: "改动大" }] } }, skipEffects: true } as never];
  ctx = n.ctx();
  await runBatch(ctx);
  const nb = ctx.state.tasks[TA]!.block;
  expect("Agent 主动上报 NEED_HUMAN：按 human_gate 生成决策单与 🟠 卡，选项保留", ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && nb?.gate_type === "SPEC_RULING" && nb.options.length === 2 && n.notifier.sent.some((m) => m.kind === "decision" && cardText(m.payload).includes("§3.2 说 A")), states(ctx));
}

// ---------------------------------------------------------------------------
// 6b 返工计数与“验收线判定可否自动续返工”（T-20261125-orch-rework-policy）
// ---------------------------------------------------------------------------

async function case6b(): Promise<void> {
  console.log("\n[6b] 返工计数、熔断文案与验收线判定自动续返工");
  const okA = (kind = "test_gap", same = false): Record<string, unknown> => ({ auto_rework_ok: true, kind, same_root_cause: same, reason: "只缺测试锁，实现已核对正确" });
  // (a) 复现 T-20261125-s2-3-2a：首轮退回 → 返工中实施线上抛 NEED_HUMAN → 拍板续跑；拍板不应再记一轮返工
  const a = makeEnv();
  a.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["问题 1"] } }, { receipt: { verdict: "REWORK", rework_items: ["问题 2"] } }];
  a.scn.queues.IMPLEMENTING = [{}, { receipt: { verdict: "NEED_HUMAN", summary: "基线既有缺陷待授权", human_gate: { gate_type: "SOUNDNESS_REDLINE", background: "基线既有", evidence: "种子 x", options: [{ key: "A", label: "A：授权顺修", pros_cons: "小" }] } } } as never];
  let ctx = a.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  expect("（前置）返工轮内实施线上抛 NEED_HUMAN → BLOCKED_HUMAN，reworkCount = 1", ta.state === "BLOCKED_HUMAN" && ta.reworkCount === 1, states(ctx) + " rework=" + ta.reworkCount);
  const prev = applyDecision(ctx.state, TA, { choice: "A" }, "2026-11-25T00:00:00.000Z");
  expect("实施阶段挂起的决策续跑回 IMPLEMENTING：仍是同一返工轮，reworkCount 不推进（修前误记为 2）", prev.error === undefined && prev.state.tasks[TA]!.reworkCount === 1, JSON.stringify({ rework: prev.state.tasks[TA]?.reworkCount, err: prev.error }));
  await decideTask(ctx, TA, { choice: "A", note: "授权" }, { run: true });
  ta = ctx.state.tasks[TA]!;
  expect("第 2 轮验收仍退回且无验收线判定 → REWORK_LIMIT 熔断；标题写“第 2 轮验收”、背景写“已返工 1 轮”，不再出现“第 3 轮 / 已自动返工 2 轮”",
    ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "REWORK_LIMIT" && ta.reworkCount === 1 && ta.block.title.includes("第 2 轮验收") && ta.block.background.includes("已返工 1 轮") && !ta.block.title.includes("第 3 轮") && !ta.block.background.includes("已自动返工 2"),
    JSON.stringify({ title: ta.block?.title, bg: ta.block?.background, rework: ta.reworkCount }));
  expect("熔断背景写明未自动续返工的原因（缺验收线判定）", ta.block?.background.includes("rework_assessment") === true, ta.block?.background ?? "");
  // (b) 验收线判定可自动返工（漏测类、非同根因）→ 超出基础额度也自动续返工，复核通过
  const b = makeEnv();
  b.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["问题 1"] } }, { receipt: { verdict: "REWORK", rework_items: ["补测试锁 V6"], rework_assessment: okA() } as never }, {}];
  ctx = b.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("第 2 轮验收退回但验收线判定 auto_rework_ok（test_gap、非同根因）→ 自动续返工，不发熔断卡，复核通过到 READY_TO_MERGE",
    ta.state === "READY_TO_MERGE" && ta.reworkCount === 2 && b.runner.calls.filter((c) => c.stage === "IMPLEMENTING").length === 3 && !b.notifier.sent.some((m) => m.kind === "meltdown") && ta.decisionLog.length === 0,
    states(ctx) + " rework=" + ta.reworkCount);
  expect("自动续返工留痕：问题台账与状态迁移写明“验收线判定可自动返工”及理由", ta.issues.some((i) => i.text.includes("验收线判定可自动返工") && i.text.includes("只缺测试锁")) && ta.history.some((h) => h.note.includes("验收线判定可自动返工")), JSON.stringify(ta.issues.map((i) => i.text)));
  // (c) 同一根因复发 → 熔断（铁律 5）
  const c = makeEnv();
  c.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["问题 1"] } }, { receipt: { verdict: "REWORK", rework_items: ["同一问题"], rework_assessment: okA("local_fix", true) } as never }];
  ctx = c.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("验收线判定 same_root_cause = true → 不自动续返工，REWORK_LIMIT 熔断并写明“同一根因”", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "REWORK_LIMIT" && ta.block.background.includes("同一根因"), ta.block?.background ?? states(ctx));
  // (d) 结构性 / 规范类返工即使 auto_rework_ok 也不自动
  const d = makeEnv();
  d.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["问题 1"] } }, { receipt: { verdict: "REWORK", rework_items: ["要改架构"], rework_assessment: okA("structural") } as never }];
  ctx = d.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("kind = structural 即使 auto_rework_ok 也熔断（结构性改动须用户确认）", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "REWORK_LIMIT" && ta.block.background.includes("structural"), ta.block?.background ?? states(ctx));
  // (e) 总上限：默认 max_rework_rounds = 3
  const e = makeEnv();
  e.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["1"] } }, ...[2, 3, 4].map((n) => ({ receipt: { verdict: "REWORK", rework_items: [String(n)], rework_assessment: okA() } } as never))];
  ctx = e.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("返工总上限 max_rework_rounds（默认 3）：第 4 轮验收即使验收线判定可自动也熔断，背景写明总上限",
    ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "REWORK_LIMIT" && ta.reworkCount === 3 && e.runner.calls.filter((x) => x.stage === "IMPLEMENTING").length === 4 && ta.block.title.includes("第 4 轮验收") && ta.block.background.includes("总上限 3"),
    JSON.stringify({ s: states(ctx), rework: ta.reworkCount, title: ta.block?.title, bg: ta.block?.background }));
  // (f) 健全性红线不受验收线判定影响
  const f = makeEnv();
  f.scn.queues.ACCEPTING = [
    { receipt: { verdict: "REWORK", rework_items: ["x"], metrics: { soundness_defects: 1 } } },
    { receipt: { verdict: "REWORK", rework_items: ["仍未清零"], metrics: { soundness_defects: 1 }, rework_assessment: okA("local_fix") } as never },
  ];
  ctx = f.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("复核轮仍有本单健全性缺陷：即使验收线判定可自动也照旧 🔴 SOUNDNESS_REDLINE", ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "SOUNDNESS_REDLINE", states(ctx));
  // (g) 提示词、回执与批次清单校验
  expect("验收提示词要求退回时填写 rework_assessment", b.runner.calls.filter((x) => x.stage === "ACCEPTING").every((x) => x.prompt.includes("rework_assessment")));
  const rc = { verdict: "REWORK", commit: null, summary: "s", unexpected_notes: [] };
  const good = parseAgentOutput(JSON.stringify({ ...rc, rework_assessment: okA("doc_fix") }));
  const bad = parseAgentOutput(JSON.stringify({ ...rc, rework_assessment: { auto_rework_ok: "yes", kind: "whatever", same_root_cause: false, reason: "" } }));
  expect("回执校验：合法 rework_assessment 保留；非法 kind / 非布尔 auto_rework_ok 报错", good.receipt?.rework_assessment?.kind === "doc_fix" && bad.errors.some((x) => x.includes("rework_assessment")), JSON.stringify([good, bad.errors]));
  expect("回执 JSON Schema 声明 rework_assessment", JSON.stringify(AGENT_RECEIPT_SCHEMA).includes("rework_assessment"));
  const raw = JSON.parse(batchJson()) as Record<string, unknown>;
  const v1 = validateBatchSpec({ ...raw, defaults: { max_auto_rework: 2, max_rework_rounds: 1 } });
  const v2 = validateBatchSpec(raw);
  expect("validateBatchSpec：max_rework_rounds 小于 max_auto_rework 报错；缺省补默认值 3", v1.errors.some((x) => x.includes("max_rework_rounds")) && v2.errors.length === 0 && (v2.spec?.defaults as unknown as Record<string, unknown>)["max_rework_rounds"] === 3, JSON.stringify([v1.errors, v2.spec?.defaults]));
}

// ---------------------------------------------------------------------------
// 6c 验收线在验收 worktree 里自己提交：收单检查、续接一次、越界熔断（T-20261126-orch-acceptance-self-commit）
// ---------------------------------------------------------------------------

async function case6c(): Promise<void> {
  console.log("\n[6c] 验收线自己提交：新建后续交接单进分支；越界 / 改写前文 / 合并提交 / 非后代 → 续接一次 → 仍不合规熔断并保留 acc");
  const accBr = "orch/" + TA + "-acc";
  const accCalls = (e: Env): Call[] => e.runner.calls.filter((c) => c.stage === "ACCEPTING");
  // (a) 事故重放：验收线新建后续交接单并提交，收单后出现在任务分支上
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ newHandoff: "T-20261121-followup" }];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("事故重放：验收线在 acc 分支新建 docs/handoff/T-*.md 并提交，收单后该文件在任务分支上（ff-only），acc 分支与 worktree 已清理",
      ta.state === "READY_TO_MERGE" && G(ta.worktreePath!, ["ls-tree", "--name-only", "HEAD", "docs/handoff/T-20261121-followup.md"]).trim() === "docs/handoff/T-20261121-followup.md" &&
      originRef(e, "refs/heads/orch/" + TA) === G(e.work, ["rev-parse", "orch/" + TA]).trim() &&
      G(e.work, ["branch", "--list", accBr]).trim() === "" && !existsSync(ta.worktreePath! + "-acc") && accCalls(e).length === 1,
      states(ctx) + " " + G(e.work, ["branch", "--list"]));
  }
  // (b) 越界改 compiler/（绕过钩子）→ 收单拒绝 → 续接同一会话一次 → 仍越界 → BLOCKED_HUMAN，acc 保留，任务分支不含越界文件
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ violate: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const calls = accCalls(e);
    expect("越界改 compiler/src：收单拒绝并续接同一验收会话一次（--resume 同一 sessionId，提示词列出违规文件与可写范围）",
      calls.length === 2 && calls[1]!.sessionId === "sess-accept-1" && calls[1]!.prompt.includes("compiler/src/evil.ts") && calls[1]!.prompt.includes("不在验收线可写范围内") && calls[1]!.prompt.includes(renderAcceptWriteRules("docs/handoff/" + TA + ".md")),
      calls.map((c) => c.sessionId + ":" + c.prompt.slice(0, 120)).join("\n"));
    expect("续接后仍越界：BLOCKED_HUMAN（写入越界），决策单列出违规；acc 分支与 worktree 保留作证据；任务分支不含 evil.ts、未推进到 acc",
      ta.state === "BLOCKED_HUMAN" && ta.block?.title.includes("写入越界") === true && ta.block.evidence.includes("compiler/src/evil.ts") &&
      G(e.work, ["branch", "--list", accBr]).trim() !== "" && existsSync(ta.worktreePath! + "-acc") &&
      !existsSync(join(ta.worktreePath!, "compiler/src/evil.ts")) &&
      spawnSync("git", ["merge-base", "--is-ancestor", accBr, "orch/" + TA], { cwd: e.work }).status !== 0 &&
      ta.issues.some((i) => i.text.includes("写入越界")),
      states(ctx) + " " + (ta.block?.evidence ?? ""));
  }
  // (c) 越界后续接一次，验收线追加修正提交 → 收单通过
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ violate: true }, { fixViolation: true }];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("越界后续接一次、验收线追加修正提交（不改写历史）→ 收单通过进 READY_TO_MERGE，任务分支不含 evil.ts，报告已入分支",
      ta.state === "READY_TO_MERGE" && accCalls(e).length === 2 && !existsSync(join(ta.worktreePath!, "compiler/src/evil.ts")) &&
      existsSync(join(ta.worktreePath!, "docs/tests/2026-11-21_aaa_acceptance.md")) && G(e.work, ["branch", "--list", accBr]).trim() === "",
      states(ctx));
  }
  // (d) 改写本单交接单前文 → 续接一次后仍改写 → 熔断
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ rewriteHandoff: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("改写本单交接单前文：收单拒绝（只许末尾追加）→ 续接一次 → 仍不合规 BLOCKED_HUMAN；任务分支上交接单标题未被改",
      ta.state === "BLOCKED_HUMAN" && ta.block?.evidence.includes("只许在末尾追加") === true && accCalls(e).length === 2 &&
      !get(ta.worktreePath!, "docs/handoff/" + TA + ".md").includes("被验收线改写的标题"),
      states(ctx) + " " + (ta.block?.evidence ?? ""));
  }
  // (e) 历史：acc 含合并提交 → 拒绝；(f) acc 不是起点的后代 → 拒绝
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ mergeCommit: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("acc 分支含合并提交：收单历史检查拒绝 → 续接一次 → 仍有 → BLOCKED_HUMAN",
      ta.state === "BLOCKED_HUMAN" && ta.block?.evidence.includes("合并提交") === true && accCalls(e).length === 2, states(ctx) + " " + (ta.block?.evidence ?? ""));
  }
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ resetBack: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("acc 分支不是验收起点的后代（验收线 reset 改写了历史）：收单拒绝 → 续接一次 → 仍不是 → BLOCKED_HUMAN",
      ta.state === "BLOCKED_HUMAN" && ta.block?.evidence.includes("不是验收起点") === true && accCalls(e).length === 2, states(ctx) + " " + (ta.block?.evidence ?? ""));
  }

  // (g) 越界熔断后人工在 acc 分支追加修正提交，retry：不再调验收线，直接重新收单；任务分支已多出熔断时的编排器记录提交 → 按原样 cherry-pick 并入
  caseG: {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ violate: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    let ta = ctx.state.tasks[TA]!;
    const accPath = ta.worktreePath! + "-acc";
    if (ta.state !== "BLOCKED_HUMAN" || ta.accRun === undefined || !existsSync(join(accPath, "compiler/src/evil.ts"))) {
      expect("越界熔断后人工在 acc 上追加修正提交再 retry（前置：越界熔断且保留 acc 现场）", false, states(ctx) + " accRun=" + JSON.stringify(ta.accRun));
      break caseG;
    }
    G(accPath, ["rm", "-q", "compiler/src/evil.ts"]);
    commitIn(accPath, "claude-acceptance", TA, "docs(tests): 人工删除越界文件");
    const extraBefore = G(ta.worktreePath!, ["rev-list", "--count", ctx.state.tasks[TA]!.accRun!.tip + "..HEAD"]).trim();
    const r = await retryTask(ctx, TA, { run: true });
    ta = ctx.state.tasks[TA]!;
    expect("越界熔断后人工在 acc 上追加修正提交再 retry：不重调验收线、不重算事实，直接收单；任务分支已有熔断记录提交时按原样 cherry-pick 并入（线性、无合并提交），acc 清理",
      r.ok && ta.state === "READY_TO_MERGE" && accCalls(e).length === 2 && Number(extraBefore) > 0 &&
      e.runner.cmds.filter((c) => c === "regress-full-cli").length === 1 &&
      !existsSync(join(ta.worktreePath!, "compiler/src/evil.ts")) && existsSync(join(ta.worktreePath!, "docs/tests/2026-11-21_aaa_acceptance.md")) &&
      G(ta.worktreePath!, ["rev-list", "--merges", "origin/develop..HEAD"]).trim() === "" &&
      G(e.work, ["branch", "--list", accBr]).trim() === "" && !existsSync(accPath) && ta.accRun === undefined &&
      /## 验收结论[\s\S]*## 人工决策记录/.test(get(ta.worktreePath!, "docs/handoff/" + TA + ".md")),
      r.message + " " + states(ctx) + " extra=" + extraBefore + " cmds=" + e.runner.cmds.join(",") + " block=" + JSON.stringify({ t: ta.block?.title, ev: ta.block?.evidence?.slice(0, 600) }));
  }
  // (h) 验收中途超时：retry 复用同一 acc worktree 与上一轮事实，续接同一会话
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ timedOut: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    let ta = ctx.state.tasks[TA]!;
    const mid = ta.state === "BLOCKED_HUMAN" && ta.accRun !== undefined && ta.accRun.receipt === undefined && existsSync(ta.worktreePath! + "-acc");
    const r = await retryTask(ctx, TA, { run: true });
    ta = ctx.state.tasks[TA]!;
    const calls = accCalls(e);
    expect("验收中途超时后 retry：复用同一验收 worktree（cwd 不变）、不重算事实、续接同一会话，收单通过",
      mid && r.ok && ta.state === "READY_TO_MERGE" && calls.length === 2 && calls[0]!.cwd === calls[1]!.cwd && calls[1]!.sessionId === "sess-accept-1" &&
      e.runner.cmds.filter((c) => c === "regress-full-cli").length === 1 && G(e.work, ["branch", "--list", accBr]).trim() === "",
      r.message + " " + states(ctx) + " " + e.runner.cmds.join(",") + " block=" + JSON.stringify({ t: ta.block?.title, ev: ta.block?.evidence?.slice(0, 600) }));
  }
  // (i) 残留 acc 分支（状态缓存里没有 accRun）：失败关闭，不覆盖不删除
  {
    const e = makeEnv();
    e.scn.queues.IMPLEMENTING = [{ before: () => { G(e.work, ["branch", accBr, "develop"]); } }];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    expect("进入验收时发现残留 orch/<TaskID>-acc 且没有 accRun 记录：BLOCKED_HUMAN（残留验收分支），分支原样保留，不调验收线",
      ta.state === "BLOCKED_HUMAN" && ta.block?.title.includes("残留验收分支") === true && G(e.work, ["branch", "--list", accBr]).trim() !== "" && accCalls(e).length === 0,
      states(ctx) + " " + (ta.block?.title ?? ""));
  }
  // (j) 兜底：验收线仍用占位号 D_NEW_1 → 收单后主控领号替换并单独提交，记流程摩擦；验收子进程拿到只启用仓库钩子的环境变量
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ placeholder: true }];
    spawnSync(process.execPath, [join(srcRoot!, "tools/ledger_seq.ts"), "init", "--remote", "origin"], { cwd: e.work, encoding: "utf8" });
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const ledger = existsSync(join(ta.worktreePath!, "docs/ledger/mock_ledger.md")) ? get(ta.worktreePath!, "docs/ledger/mock_ledger.md") : "";
    const probe = existsSync(join(ta.worktreePath!, "docs/tests/2026-11-21_ph_probe.md")) ? get(ta.worktreePath!, "docs/tests/2026-11-21_ph_probe.md") : "";
    const id = /\[\*\*(D\d+)\*\*\]/.exec(ledger)?.[1] ?? "";
    expect("占位号兜底：收单后主控向发号器领正式号，跨台账与报告替换并单独提交，记一条流程摩擦",
      ta.state === "READY_TO_MERGE" && id !== "" && !ledger.includes("D_NEW_1") && probe.includes("新发现 " + id + "（见 #" + id.toLowerCase() + "）") &&
      G(ta.worktreePath!, ["log", "--format=%s"]).includes("验收占位号替换为正式号") && (ta.frictions ?? []).some((f) => f.includes("占位号")),
      ledger + "\n" + probe + "\n" + JSON.stringify(ta.frictions) + " " + ta.state + " block=" + JSON.stringify({ t: ta.block?.title, ev: ta.block?.evidence?.slice(0, 600) }));
    const env = accCalls(e)[0]?.env ?? {};
    expect("验收子进程环境只为本进程启用仓库钩子（GIT_CONFIG_* 指向验收 worktree 的 tools/githooks），并清掉 JENNY_SKIP_HOOKS",
      env["GIT_CONFIG_COUNT"] === "1" && env["GIT_CONFIG_KEY_0"] === "core.hooksPath" && env["GIT_CONFIG_VALUE_0"] === ta.worktreePath! + "-acc/tools/githooks" && env["JENNY_SKIP_HOOKS"] === "",
      JSON.stringify(env));
  }
  // (k) 占位号只认验收线新增的行（2026-11-26 a9994a59：台账卷首说明里的 D_NEW_1 / D_NEW_2 被当成新登记，白领 D280、D281 并改坏卷首）
  {
    const ledgerRel = "docs/ledger/mock_ledger.md";
    const hdr = "> **编号规则：** 验收线在导出副本里新登记时填写占位号 `D_NEW_1` / `D_NEW_2`（锚点 `#d_new_1`），主控回写时领号替换。";
    const base = ["# 台账", "", hdr, "", "## 总览", "", "| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |", "| :-- | :-- | :-- | :-- | :-: | :-: | :-- |",
      "| [**D1**](#d1) | 甲 | 验收 | sema | 🟡 Minor | 开放 | 待排期 |", "", "## 条目详情", "", "### D1", "> **甲**", "", "- **状态轨迹**：", "  - 开放", ""].join("\n");
    const run = async (fn: (s: string) => string): Promise<{ ta: OrchContext["state"]["tasks"][string]; ledger: string; subjects: string }> => {
      const e = makeEnv();
      userCommitDevelop(e, ledgerRel, base);
      G(e.work, ["fetch", "-q", "origin"]);
      G(e.work, ["merge", "-q", "--ff-only", "origin/develop"]);
      spawnSync(process.execPath, [join(srcRoot!, "tools/ledger_seq.ts"), "init", "--remote", "origin"], { cwd: e.work, encoding: "utf8" });
      e.scn.queues.ACCEPTING = [{ editFile: { rel: ledgerRel, fn } }];
      const ctx = e.ctx();
      await runBatch(ctx);
      const ta = ctx.state.tasks[TA]!;
      const ledger = existsSync(join(ta.worktreePath!, ledgerRel)) ? get(ta.worktreePath!, ledgerRel) : "";
      return { ta, ledger, subjects: G(ta.worktreePath!, ["log", "--format=%s"]) };
    };
    const k1 = await run((s) => s.replace("| 待排期 |\n", "| 待排期 |\n| [**D_NEW_1**](#d_new_1) | 乙 | 验收 | jrt | 🟡 Minor | 开放 | 待排期 |\n") + "\n### D_NEW_1\n> **乙**\n\n- **状态轨迹**：\n  - 开放（Minor）\n");
    const id1 = /\[\*\*(D\d+)\*\*\]\(#d\d+\) \| 乙/.exec(k1.ledger)?.[1] ?? "";
    expect("基准台账卷首写着 D_NEW_1 / D_NEW_2 规则说明、验收线新登记一条 D_NEW_1：只领 1 个号替换新增行，卷首说明原样保留",
      k1.ta.state === "READY_TO_MERGE" && id1 !== "" && k1.ledger.includes(hdr) && k1.ledger.includes("### " + id1 + "\n") &&
      /验收占位号替换为正式号（D_NEW_1→D\d+）/.test(k1.subjects) && !k1.subjects.includes("D_NEW_2→"),
      k1.ta.state + "\n" + k1.subjects + "\n" + k1.ledger);
    const k2 = await run((s) => s.replace("  - 开放\n", "  - 开放\n  - → 复核：仍开放\n"));
    expect("基准台账卷首写着占位号说明、验收线只追加轨迹：不领号、不出替换提交、不记占位号摩擦，卷首原样保留",
      k2.ta.state === "READY_TO_MERGE" && k2.ledger.includes(hdr) && k2.ledger.includes("  - → 复核：仍开放") &&
      !k2.subjects.includes("验收占位号替换") && !(k2.ta.frictions ?? []).some((f) => f.includes("占位号")),
      k2.ta.state + "\n" + k2.subjects + "\n" + JSON.stringify(k2.ta.frictions));
  }
}

// ---------------------------------------------------------------------------
// 7 验收前合并对齐基准 + 验收线解冲突 + 直合本地 develop 并更新 plan.md + 脏工作区安全降级
// ---------------------------------------------------------------------------

async function case7(): Promise<void> {
  console.log("\n[7] 验收前合并解冲突 + 直合本地 develop 并关闭（不推 origin/develop）+ 脏工作区安全降级");
  // (A) auto_merge_develop: true 全链路：进入验收前 origin/develop 改了同文件制造冲突 → 验收线在单独 Merge commit 解冲突 →
  //     主控在合并后提交上跑唯一一次 regress --full --with-cli → 验收写报告（含 ## 合并解冲突清单）→ 直合本地 develop 并提交 plan.md → 自动拉起并合入第 2 单 TB
  {
    const e = makeEnv();
    put(e.work, BATCH_REL + "/batch.json", batchJson({ extra: { auto_merge_develop: true } }));
    G(e.work, ["add", "-A"]);
    G(e.work, ["commit", "-q", "--no-verify", "-m", "[human] enable auto_merge_develop"]);
    G(e.work, ["push", "-q", "origin", "develop"]);
    e.scn.shared = true;
    let pushed = "";
    e.scn.queues.IMPLEMENTING = [{ before: () => { pushed = userCommitDevelop(e, "lib/shared.txt", "develop version\n"); } }];
    const ctx = e.ctx();
    const res = await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const tb = ctx.state.tasks[TB]!;
    const accCallsA = e.runner.calls.filter((c) => c.stage === "ACCEPTING" && c.task === TA);
    expect("冲突自动交验收线解完并合入本地 develop，整批 2 单全部直达 MERGED（allDone=true）",
      res.allDone && ta.state === "MERGED" && tb.state === "MERGED" && ta.worktreePath === null && tb.worktreePath === null,
      JSON.stringify(res) + " " + states(ctx) + "\n" + e.log.slice(-8).join("\n"));
    expect("TA 验收阶段调用 2 次（第 1 次解冲突 Merge commit、第 2 次正式验收写解冲突清单），同一 sessionId，且仅跑 1 次 regress --full --with-cli",
      accCallsA.length === 2 && accCallsA[0]!.prompt.includes("本步只做合并解冲突") && accCallsA[1]!.prompt.includes("合并解冲突清单") &&
      accCallsA[0]!.sessionId === undefined && accCallsA[1]!.sessionId === "sess-accept-1" &&
      e.runner.cmds.filter((c) => c === "regress-full-cli").length === 2,
      accCallsA.map((c) => c.sessionId).join(",") + " cmds=" + e.runner.cmds.join(","));
    const taMergeSha = ta.steps["merge"]?.commit ?? "";
    expect("本地 develop 已包含解冲突结果与两单合入并同步更新 plan.md，但 origin/develop 丝毫未推（仍停在用户提交）",
      taMergeSha !== "" &&
      G(e.work, ["show", taMergeSha + ":lib/shared.txt"]).includes("resolved by acceptance") &&
      get(e.work, BATCH_REL + "/plan.md").includes("| " + TA + " |") &&
      get(e.work, BATCH_REL + "/plan.md").includes("已验收/已关闭") &&
      get(e.work, "docs/tests/2026-11-21_aaa_acceptance.md").includes("## 合并解冲突清单") &&
      originRef(e, "refs/heads/develop") === pushed,
      "taMergeSha=" + taMergeSha + " origin=" + originRef(e, "refs/heads/develop") + " pushed=" + pushed);
    const doneCards = e.notifier.sent.filter((m) => m.kind === "done");
    expect("发出 2 张 🟢 完成卡，文案注明已合入本地 develop（未推送）",
      doneCards.length === 2 && cardText(doneCards[0]!.payload).includes("已合入本地 develop") && cardText(doneCards[0]!.payload).includes("未推送"),
      JSON.stringify(doneCards.map((d) => cardText(d.payload))));
  }
  // (B) 解过冲突后若验收报告漏写 ## 合并解冲突清单 → 收单拦住并续接一次补写后通过
  {
    const e = makeEnv();
    put(e.work, BATCH_REL + "/batch.json", batchJson({ extra: { auto_merge_develop: true } }));
    G(e.work, ["add", "-A"]);
    G(e.work, ["commit", "-q", "--no-verify", "-m", "[human] enable auto_merge_develop"]);
    G(e.work, ["push", "-q", "origin", "develop"]);
    e.scn.shared = true;
    e.scn.queues.IMPLEMENTING = [{ before: () => { userCommitDevelop(e, "lib/shared.txt", "develop v2\n"); } }];
    // 第 1 次 ACCEPTING 调用是解冲突；第 2 次是正式验收（故意漏写清单）；第 3 次是续接补写
    e.scn.queues.ACCEPTING = [{}, { omitConflictSection: true }, {}];
    const ctx = e.ctx();
    await runBatch(ctx);
    const accCallsA = e.runner.calls.filter((c) => c.stage === "ACCEPTING" && c.task === TA);
    expect("解冲突后漏写“## 合并解冲突清单”→ 收单拦截并续接一次补齐，随后成功合入本地 develop",
      ctx.state.tasks[TA]!.state === "MERGED" && accCallsA.length === 3 && accCallsA[2]!.prompt.includes("缺少“## 合并解冲突清单”"),
      states(ctx) + " calls=" + accCallsA.length);
  }
  // (C) 合并后主控 regress --full --with-cli 未全绿 → 退回返工，绝不合入 develop、不发完成卡
  {
    const f = makeEnv();
    put(f.work, BATCH_REL + "/batch.json", batchJson({ extra: { auto_merge_develop: true } }));
    G(f.work, ["add", "-A"]);
    G(f.work, ["commit", "-q", "--no-verify", "-m", "[human] enable auto_merge_develop"]);
    G(f.work, ["push", "-q", "origin", "develop"]);
    const baseBefore = G(f.work, ["rev-parse", "develop"]).trim();
    f.scn.mergeGate = [{ code: 1, stdout: "39 / 40 项通过\n" }, { code: 1, stdout: "39 / 40 项通过\n" }];
    const ctx = f.ctx();
    await runBatch(ctx);
    expect("ACCEPTING 主控实测 regress --full --with-cli 连续未全绿 → 退回返工直至熔断，绝不合入本地 develop，也不发完成卡",
      ctx.state.tasks[TA]!.state === "BLOCKED_HUMAN" && G(f.work, ["rev-parse", "develop"]).trim() === baseBefore && !f.notifier.sent.some((m) => m.kind === "done"),
      states(ctx));
  }
  // (D) 脏主检出安全守卫：auto_merge_develop: true 但主检出有未提交改动 → 安全降级 READY_TO_MERGE，不动主检出；清理后再 run 自动合入收口
  {
    const g = makeEnv();
    put(g.work, BATCH_REL + "/batch.json", batchJson({ tasks: [{ id: TA, title: "单任务", handoff_path: "docs/handoff/" + TA + ".md", step0_required: false, depends_on: [] }], extra: { auto_merge_develop: true } }));
    put(g.work, BATCH_REL + "/plan.md", planText([TA]));
    G(g.work, ["add", "-A"]);
    G(g.work, ["commit", "-q", "--no-verify", "-m", "[human] single auto_merge"]);
    G(g.work, ["push", "-q", "origin", "develop"]);
    const baseBefore = G(g.work, ["rev-parse", "develop"]).trim();
    g.scn.queues.ACCEPTING = [{ before: () => { put(g.work, "docs/handoff/" + TA + ".md", get(g.work, "docs/handoff/" + TA + ".md") + "\n<!-- dirty -->\n"); } }];
    const ctx = g.ctx();
    await runBatch(ctx);
    expect("主检出有未提交改动时绝不强合：安全降级停在 READY_TO_MERGE，主检出与本地 develop 原封不动",
      ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && G(g.work, ["rev-parse", "develop"]).trim() === baseBefore && get(g.work, "docs/handoff/" + TA + ".md").includes("<!-- dirty -->"),
      states(ctx));
    G(g.work, ["checkout", "--", "docs/handoff/" + TA + ".md"]);
    const r2 = await runBatch(ctx);
    expect("主检出恢复干净后再跑 run：doReadyToMerge 自动补做本地合入与 plan.md 同步 → MERGED",
      r2.allDone && ctx.state.tasks[TA]!.state === "MERGED" && G(g.work, ["rev-parse", "develop"]).trim() !== baseBefore,
      JSON.stringify(r2) + " " + states(ctx));
  }
}

// ---------------------------------------------------------------------------
// 7b 手动合入 develop 后收口（auto_merge_develop: false / 降级 READY_TO_MERGE）：status / retry 直接收口
// ---------------------------------------------------------------------------

/** 造一张停在 READY_TO_MERGE 的单（auto_merge_develop: false） */
async function reachReadyToMerge(): Promise<{ e: Env; ctx: OrchContext }> {
  const e = makeEnv();
  const ctx = e.ctx();
  await runBatch(ctx);
  return { e, ctx };
}

/** 用户在主检出（编排器的 repoRoot）上把本地任务分支并入 develop 并推送 */
function userMergeInWork(e: Env, task: string): string {
  G(e.work, ["checkout", "-q", "develop"]);
  G(e.work, ["fetch", "-q", "origin"]);
  G(e.work, ["merge", "-q", "--ff-only", "origin/develop"]);
  G(e.work, ["merge", "-q", "--no-ff", "--no-verify", "-m", "Merge orch/" + task, "orch/" + task]);
  G(e.work, ["push", "-q", "origin", "develop"]);
  return G(e.work, ["rev-parse", "HEAD"]).trim();
}

async function case7b(): Promise<void> {
  console.log("\n[7b] 手动合入 develop 后收口（status / retry / syncClosedBatchPlan）");
  // A：READY_TO_MERGE → 用户合入 → status 自动收口 + 批次结束后同步 plan.md 到本地 develop（不推送）
  {
    const { e, ctx } = await reachReadyToMerge();
    const ta = ctx.state.tasks[TA]!;
    expect("（前置）auto_merge_develop: false 停在 READY_TO_MERGE", ta.state === "READY_TO_MERGE", states(ctx));
    const before = formatStatus(ctx);
    expect("未合入时 status 不收口：仍是 READY_TO_MERGE，worktree 仍在", ta.state === "READY_TO_MERGE" && existsSync(ta.worktreePath!) && !before.includes("已自动收口"), before);
    const wt = ta.worktreePath!;
    const mergeTip = userMergeInWork(e, TA);
    const out = formatStatus(ctx);
    const saved = JSON.parse(get(e.work, ".orchestrator/state/" + BATCH + ".json")) as { tasks: Record<string, { state: string; block: unknown }> };
    expect("合入后 status 自动收口：READY_TO_MERGE → MERGED，清理 worktree / 本地分支 / 锁，状态已持久化",
      out.includes("已自动收口") && ta.state === "MERGED" && ta.worktreePath === null && !existsSync(wt) &&
      G(e.work, ["branch", "--list", "orch/" + TA]).trim() === "" && !existsSync(join(e.work, ".orchestrator/locks/" + TA + ".lock")) &&
      saved.tasks[TA]!.state === "MERGED",
      out);
    const headOf = (): string => G(e.work, ["rev-parse", "HEAD"]).trim();
    expect("批次中途收口（第 2 单仍排队）：不在本地 develop 提交 plan.md，只记待同步标记",
      ta.planSyncPending === true && headOf() === mergeTip && !out.includes("收口同步"), out);
    ctx.state.tasks[TB]!.state = "ABORTED";
    put(e.work, "docs/handoff/" + TA + ".md", get(e.work, "docs/handoff/" + TA + ".md") + "\ndirty\n");
    const dirtyOut = formatStatus(ctx);
    expect("批次已结束但主检出有未提交改动：不提交、提示原因、保留待同步标记",
      dirtyOut.includes("收口同步未执行") && dirtyOut.includes("未提交改动") && headOf() === mergeTip && ta.planSyncPending === true, dirtyOut);
    G(e.work, ["checkout", "--", "docs/handoff/" + TA + ".md"]);
    const syncOut = formatStatus(ctx);
    const files = G(e.work, ["show", "--name-only", "--format=", "HEAD"]).split("\n").map((s) => s.trim()).filter((s) => s !== "");
    const body = G(e.work, ["log", "-1", "--format=%B"]);
    const rowA = get(e.work, BATCH_REL + "/plan.md").split("\n").find((l) => l.startsWith("| " + TA + " |")) ?? "";
    expect("批次结束且主检出干净：本地 develop 新增 1 个收口同步提交（只含本批次 plan.md / runs / issues，带 Task 尾标），任务行为已验收/已关闭、已并入 develop，未推送",
      syncOut.includes("提交收口同步 plan.md") && syncOut.includes("未推送") &&
      G(e.work, ["rev-list", "--count", mergeTip + "..HEAD"]).trim() === "1" &&
      body.includes("收口同步 plan.md（" + TA + " → MERGED）") && body.includes("Task: " + TA) &&
      files.includes(BATCH_REL + "/plan.md") && files.every((f) => f.startsWith(BATCH_REL + "/")) &&
      rowA.includes("已验收/已关闭") && rowA.includes("已并入 develop") &&
      originRef(e, "refs/heads/develop") === mergeTip && ta.planSyncPending === false &&
      G(e.work, ["status", "--porcelain", "--untracked-files=no"]).trim() === "",
      syncOut + "\n" + body + "\n" + files.join(",") + "\n" + rowA);
    const afterSync = headOf();
    const again = formatStatus(ctx);
    expect("再跑 status 不重复提交", headOf() === afterSync && !again.includes("收口同步"), again);
  }
  // B：合入侧暂停（BLOCKED_HUMAN, resume = READY_TO_MERGE）后用户手动合入 → retry 直接收口，不追加决策提交
  {
    const { e, ctx } = await reachReadyToMerge();
    const ta = ctx.state.tasks[TA]!;
    ta.state = "BLOCKED_HUMAN";
    ta.block = { gate_type: "RUNTIME_ERROR", red: true, title: "推送失败", background: "", evidence: "", options: [], resume: "READY_TO_MERGE", question: 1, decisionFile: BATCH_REL + "/decisions/" + TA + "_Q1.md" };
    ta.decisionLog.push({ question: 1, gate_type: "RUNTIME_ERROR", title: "推送失败", file: ta.block.decisionFile, status: "待拍板" });
    const wt = ta.worktreePath!;
    const developTip = userMergeInWork(e, TA);
    const remoteOrch = originRef(e, "refs/heads/orch/" + TA);
    const r = await retryTask(ctx, TA, { run: false });
    const taAfter = ctx.state.tasks[TA]!;
    expect("合入后 retry：直接收口为 MERGED，worktree 与本地分支已清理",
      r.ok && taAfter.state === "MERGED" && taAfter.block === null && !existsSync(wt) && G(e.work, ["branch", "--list", "orch/" + TA]).trim() === "",
      r.message + " " + states(ctx));
    expect("合入后 retry 不往任务分支追加决策提交、不推送：远端任务分支与 develop 原样",
      originRef(e, "refs/heads/orch/" + TA) === remoteOrch && originRef(e, "refs/heads/develop") === developTip,
      JSON.stringify({ remoteOrch, now: originRef(e, "refs/heads/orch/" + TA) }));
  }
  // C：反例（暂停点不在合入侧如 resume = ACCEPTING 时 status 不收口，避免绕过验收）
  {
    const { e, ctx } = await reachReadyToMerge();
    const ta = ctx.state.tasks[TA]!;
    ta.state = "BLOCKED_HUMAN";
    ta.block = { gate_type: "RUNTIME_ERROR", red: true, title: "验收暂停", background: "", evidence: "", options: [], resume: "ACCEPTING", question: 1, decisionFile: BATCH_REL + "/decisions/" + TA + "_Q1.md" };
    userMergeInWork(e, TA);
    const out = formatStatus(ctx);
    expect("反例：已合入但暂停点不是合入侧（resume = ACCEPTING）时 status 不自动收口，避免绕过验收",
      ta.state === "BLOCKED_HUMAN" && !out.includes("已自动收口") && ta.worktreePath !== null && existsSync(ta.worktreePath),
      out);
  }
}

// ---------------------------------------------------------------------------
// 8 plan_sync 与 tickets.ts 零偏差
// ---------------------------------------------------------------------------

async function case8(): Promise<void> {
  console.log("\n[8] plan_sync 与 tickets.ts 零偏差联动");
  const e = makeEnv();
  const warns: string[] = [];
  let cref: OrchContext | null = null;
  e.scn.onAgent = (stage, task) => {
    const wt = cref!.state.tasks[task]!.worktreePath;
    if (wt === null) return;
    const r = runTickets(wt);
    warns.push(stage + ":" + r.out.split("\n").filter((l) => l.includes("[WARN]")).join("|"));
  };
  cref = e.ctx();
  await runBatch(cref);
  const ta = cref.state.tasks[TA]!;
  const wt = ta.worktreePath!;
  expect("每次 agent 调用之前（第 0 步 / 核对 / 编码 / 验收）tickets.ts status 都是零 [WARN]", warns.length === 4 && warns.every((w) => w.endsWith(":")), warns.join("\n"));
  const tk = runTickets(wt);
  expect("READY_TO_MERGE 时 tickets.ts status 零 [WARN]、退出码 0", tk.code === 0 && !tk.out.includes("[WARN]"), tk.out);
  const js = JSON.parse(spawnSync(process.execPath, [TICKETS, "--json", "--base", "origin/develop"], { cwd: wt, encoding: "utf8" }).stdout) as { tickets: { id: string; state: string }[]; planWarnings: string[] };
  const plan = get(wt, BATCH_REL + "/plan.md");
  const rowA = plan.split("\n").find((l) => l.startsWith("| " + TA + " |")) ?? "";
  const rowB = plan.split("\n").find((l) => l.startsWith("| " + TB + " |")) ?? "";
  expect("plan.md §2 的状态词与 tickets.ts 推导一致（第 1 单已验收待合入，第 2 单待指派），编排阶段列另列", js.tickets.find((t) => t.id === TA)?.state === "已验收待合入" && rowA.includes("| 已验收待合入 |") && rowA.includes("等待用户合并") && rowB.includes("| 待指派 |") && rowB.includes("排队") && js.planWarnings.length === 0, rowA + "\n" + rowB);
  expect("plan.md 五个锚点区块齐全，§1 人写的内容原样保留", ["tasks", "checklist", "issues_index", "decisions_index", "runs_index"].every((n) => plan.includes("<!-- ORCH:BEGIN:" + n + " -->") && plan.includes("<!-- ORCH:END:" + n + " -->")) && plan.includes("测试批次；本节由人写，工具不改写。"));
  expect("§3 步骤检查清单逐步勾选并附提交号", /- \[x\] 交接单就位/.test(plan) && /- \[x\] 编码自检[^\n]*\x60[0-9a-f]{8}\x60/.test(plan) && /- \[x\] 独立验收（含对齐基准与全量回归）/.test(plan) && /- \[ \] 合入本地 develop 并关闭/.test(plan), plan.split("\n").filter((l) => l.startsWith("- [")).slice(0, 10).join("\n"));
  expect("外挂详情 issues/ 与 runs/ 同步生成（runs 含状态迁移表与主控实测）", get(wt, BATCH_REL + "/runs/" + TA + ".md").includes("READY_TO_MERGE") && get(wt, BATCH_REL + "/runs/" + TA + ".md").includes("regress --full") && existsSync(join(wt, BATCH_REL + "/issues/" + TA + ".md")));
  const syncCommits = git(wt, ["log", "--format=%s", "origin/develop..HEAD"]).out.split("\n").filter((l) => l.includes("同步 plan.md")).length;
  expect("每次状态迁移都有一次 plan.md 同步提交随分支提交（≥ 6 次）", syncCommits >= 6, String(syncCommits));
  // 人为改歪 plan.md → tickets 能报 [WARN]；同步后恢复零 WARN（证明“零 WARN”不是空检查）
  put(wt, BATCH_REL + "/plan.md", plan.replace(rowA, rowA.replace("| 已验收待合入 |", "| 实施中 |")));
  const drift = runTickets(wt);
  expect("（对照）把 plan.md 状态改歪后 tickets.ts 打印 [WARN] 点名任务，退出码仍为 0", drift.code === 0 && drift.out.includes("[WARN]") && drift.out.includes(TA), drift.out);
  G(wt, ["checkout", "--", BATCH_REL + "/plan.md"]);
  // 合入后下一单：已关闭状态的行也零偏差
  userMerge(e, TA);
  cref = e.ctx();
  await runBatch(cref);
  const tb = cref.state.tasks[TB]!;
  const tk2 = runTickets(tb.worktreePath!);
  const planB = get(tb.worktreePath!, BATCH_REL + "/plan.md");
  expect("第 1 单合入后、第 2 单 READY_TO_MERGE：plan.md 里第 1 单是已验收/已关闭，tickets.ts 零 [WARN]", tb.state === "READY_TO_MERGE" && planB.split("\n").some((l) => l.startsWith("| " + TA + " |") && l.includes("| 已验收/已关闭 |") && l.includes("已并入 develop")) && tk2.code === 0 && !tk2.out.includes("[WARN]"), tk2.out + "\n" + planB.split("\n").filter((l) => l.startsWith("| T-")).join("\n"));
  // H03（验收返工）：经历超时 + 预检决策 + 验收返工之后到 READY_TO_MERGE——问题台账 / 决策索引里的历史描述文字（IMPLEMENTING、退回返工 …）不再引发假 [WARN]
  const h = makeEnv();
  h.scn.queues.IMPLEMENTING = [{ timedOut: true }];
  h.scn.preflight = [{ code: 2, stdout: "[UNEXPECTED] 6 impact_scan 预测清单之外的诊断变化 1 处（退出码 2，交人类决策）\n" }];
  h.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["补探针 Z"] } }, {}];
  const hc = h.ctx();
  await runBatch(hc);
  await retryTask(hc, TA, { run: true });
  const hd = await decideTask(hc, TA, { choice: "A", note: "接受" }, { run: true });
  const hta = hc.state.tasks[TA]!;
  const hplan = get(hta.worktreePath!, BATCH_REL + "/plan.md");
  const issuesBlock = hplan.slice(hplan.indexOf("<!-- ORCH:BEGIN:issues_index -->"), hplan.indexOf("<!-- ORCH:END:issues_index -->"));
  expect("（前置）超时 + 决策 + 返工之后到 READY_TO_MERGE，plan.md 问题台账里确实留着 IMPLEMENTING、验收线退回等历史文字", hd.ok && hta.state === "READY_TO_MERGE" && hta.reworkCount === 1 && issuesBlock.includes("IMPLEMENTING") && issuesBlock.includes("验收线退回") && hta.decisionLog.length === 2, states(hc) + issuesBlock.slice(0, 300));
  const tkh = runTickets(hta.worktreePath!);
  expect("H03 此时 tickets.ts status 仍然零 [WARN]：只比对任务总表（§2），不看 §4 / §5 / §6 的历史记录", tkh.code === 0 && !tkh.out.includes("[WARN]"), tkh.out.split("\n").filter((l) => l.includes("[WARN]")).join("\n"));
}

// ---------------------------------------------------------------------------
// 9 Lark 卡片快照、Token 脱敏、防代码外泄、HMAC 签名
// ---------------------------------------------------------------------------

const FENCE = "\x60\x60\x60";

async function case9(): Promise<void> {
  console.log("\n[9] Lark 卡片快照、Token 脱敏、防代码外泄、HMAC 签名");
  const table = readFileSync(join(srcRoot!, "docs/rules/agent_collaboration.md"), "utf8");
  const hooks = parseAgentWebhooks(table);
  expect("从协作规范 Agent 表解析各角色的 lark-webhook（claude-acceptance / agy-code 等都有，且互不相同；human 与没登记的没有）", ["claude-acceptance", "claude-code", "agy-acceptance", "agy-design", "agy-code"].every((a) => (hooks.get(a) ?? "").startsWith("https://open.larksuite.com/open-apis/bot/v2/hook/")) && new Set(hooks.values()).size === hooks.size && !hooks.has("human") && !hooks.has("devin-code"), [...hooks.keys()].join(","));
  const longEvidence = Array.from({ length: 400 }, (_, i) => "第 " + i + " 行实测说明，列出文件、符号与数字。").join("\n");
  const docText = renderDecisionDoc({
    batchId: BATCH, taskId: TA, title: "测试决策", question: 1, gate: "UNEXPECTED_IMPACT", red: false, state: "PREFLIGHT", branch: "orch/" + TA, commit: "abc12345",
    background: "背景说明：第 0 步预测之外出现变化。\n\n" + FENCE + "ts\nconst secretToken = 'do-not-leak';\nfunction f(): number { return 42; }\n" + FENCE + "\n\ndiff --git a/compiler/src/x.ts b/compiler/src/x.ts\nindex 1234567..89abcde 100644\n--- a/compiler/src/x.ts\n+++ b/compiler/src/x.ts\n@@ -1,3 +1,4 @@\n-const old = 1;\n+const fresh = 2;\n context line\n\n后续文字：这一段应当保留。\n",
    evidence: "实测数字 regress 40/40，impact_scan 预测外 3 处。\n" + longEvidence,
    options: [{ key: "A", label: "A（推荐）：接受", pros_cons: "改动小。" }, { key: "B", label: "B：退回", pros_cons: "代价大。" }],
    decisionPath: BATCH_REL + "/decisions/" + TA + "_Q1.md", planPath: BATCH_REL + "/plan.md",
  });
  const card = renderDecisionCard({ docText, docPath: BATCH_REL + "/decisions/" + TA + "_Q1.md", gate: "UNEXPECTED_IMPACT", red: false });
  const txt = cardText(card);
  expect("模板 A 卡片 payload 不含源码块与 diff（围栏、diff --git、@@ 块头、+++ / --- 文件头、代码内容都没有）", !txt.includes(FENCE) && !txt.includes("diff --git") && !txt.includes("@@ -1,3") && !txt.includes("+++ b/") && !txt.includes("--- a/") && !txt.includes("secretToken") && !txt.includes("const fresh"), txt.slice(0, 600));
  expect("但保留背景文字、实测数字、方案对比与可复制的 decide 命令；5 段标题齐全", txt.includes("背景说明") && txt.includes("后续文字：这一段应当保留") && txt.includes("实测数字 regress 40/40") && txt.includes("A（推荐）：接受") && txt.includes("decide " + TA + " --choice A") && ["任务定位", "完整背景与具体现象", "实测证据与影响面", "备选方案详细对比", "操作指令与全文路径"].every((s) => txt.includes(s)));
  expect("橙色决策卡标题与模板", card.card["header"] !== undefined && JSON.stringify(card.card["header"]).includes("【需决策 / 🟠】" + TA) && JSON.stringify(card.card["header"]).includes("orange"));
  expect("超长内容（> 2500 字）保留核心论据并附全文路径与行号定位，命令段不截断", txt.includes("超长，已截断") && txt.includes("第 ") && txt.includes("行起") && txt.includes(BATCH_REL + "/decisions/" + TA + "_Q1.md") && !txt.includes("第 399 行实测说明"));
  const red = renderDecisionCard({ docText: docText.replace("🟠 决策门", "🔴 熔断"), docPath: "p.md", gate: "RUNTIME_ERROR", red: true });
  expect("熔断卡为红色、标题“熔断暂停”", JSON.stringify(red.card["header"]).includes("【熔断暂停 / 🔴】") && JSON.stringify(red.card["header"]).includes("red"));
  const done = renderDoneCard({ taskId: TA, title: "某任务", regress: "40/40", fuzz: "新种子 fuzz 0/0", branch: "orch/" + TA, batchId: BATCH, unexpected: ["经历 1 轮自动小返工（补模块限定探针）并已复核通过", "验收顺带新登记台账 D229"] });
  const dt = cardText(done);
  expect("模板 B 完成卡：门禁写 40/40，预期外情况只列事实，不再写“无预期外情况”", dt.includes("40/40") && dt.includes("经历 1 轮自动小返工") && dt.includes("D229") && !dt.includes("无预期外情况") && dt.includes("green"));
  expect("stripCodeAndDiff：diff 之后的列表项保留", stripCodeAndDiff("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n\n- 要点一\n- 要点二\n").text.includes("- 要点一"));
  expect("fitText：未超长原样返回", fitText("短", 2500, "p.md", 1) === "短");
  // 发送：按角色选 webhook、签名、失败脱敏
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const mk = (extra: Partial<ConstructorParameters<typeof LarkNotifier>[0]> = {}): LarkNotifier => new LarkNotifier({ agentTable: table, fetchImpl: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) as Record<string, unknown> }); return { ok: true, status: 200, text: async () => '{"code":0}' }; }, secret: "", ...extra });
  const r1 = await mk().send({ agentId: "agy-code", kind: "decision", taskId: TA, payload: card });
  expect("按发出通知的角色选 webhook（agy-code）；没配 secret 时不带 timestamp / sign", r1.ok && sent[0]!.url === hooks.get("agy-code") && sent[0]!.body["msg_type"] === "interactive" && sent[0]!.body["sign"] === undefined, JSON.stringify(sent[0]?.body).slice(0, 200));
  const r2 = await mk({ secret: "s3cr3t", now: () => 1700000000000 }).send({ agentId: "claude-acceptance", kind: "done", taskId: TA, payload: done });
  expect("可选 JENNY_LARK_SECRET：附加 timestamp 与 sign（HMAC-SHA256，key = timestamp + 换行 + secret，已知答案）", r2.ok && sent[1]!.url === hooks.get("claude-acceptance") && sent[1]!.body["timestamp"] === "1700000000" && sent[1]!.body["sign"] === "CNNNRL0wSY2j+cKcY98lQAfVvb21u/iW3phZyXRkmcY=" && larkSign("s3cr3t", "1700000000") === "CNNNRL0wSY2j+cKcY98lQAfVvb21u/iW3phZyXRkmcY=", String(sent[1]?.body["sign"]));
  const nf = await mk().send({ agentId: "devin-code", kind: "done", taskId: TA, payload: done });
  expect("Agent 表里没登记 webhook 的角色：不发送、返回失败原因", !nf.ok && (nf.error ?? "").includes("devin-code") && sent.length === 2);
  const leakUrl = hooks.get("agy-code")!;
  const tokenPart = leakUrl.slice(leakUrl.lastIndexOf("/") + 1);
  const logs: string[] = [];
  const bad = await mk({ log: (s) => logs.push(s), fetchImpl: async () => { throw new Error("connect ECONNREFUSED " + leakUrl); } }).send({ agentId: "agy-code", kind: "decision", taskId: TA, payload: card });
  expect("发送失败不抛出，错误与日志里的 Webhook Token 已脱敏", !bad.ok && !(bad.error ?? "").includes(tokenPart) && !logs.join("\n").includes(tokenPart) && (bad.error ?? "").includes("hook/***"), bad.error ?? "");
  const http = await mk({ fetchImpl: async () => ({ ok: false, status: 500, text: async () => "boom " + leakUrl }) }).send({ agentId: "agy-code", kind: "decision", taskId: TA, payload: card });
  const biz = await mk({ fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"code":19021,"msg":"sign match fail"}' }) }).send({ agentId: "agy-code", kind: "decision", taskId: TA, payload: card });
  expect("HTTP 非 2xx 与业务码非 0 都判失败（并脱敏）", !http.ok && !(http.error ?? "").includes(tokenPart) && !biz.ok && (biz.error ?? "").includes("19021"));
  expect("redact：hook/<token> 与 JENNY_LARK_SECRET 赋值都被屏蔽，额外密钥也能屏蔽", redact("a hook/" + TOKEN + " b").includes("hook/***") && !redact("JENNY_LARK_" + "SECRET=abc12345").includes("abc12345") && !redact("x s3cr3t-value y", ["s3cr3t-value"]).includes("s3cr3t-value"));
  // H06：外发请求体（卡片正文）同样脱敏；顶层 timestamp / sign 不受影响
  const secretLine = "JENNY_LARK_" + "SECRET=leakedsecret99";
  const leakCard = renderDecisionCard({ docText: docText.replace("背景说明", "背景说明 https://open.larksuite.com/open-apis/bot/v2/hook/" + TOKEN + " 与 " + secretLine + " 以及 s3cr3t-extra"), docPath: "p.md", gate: "UNEXPECTED_IMPACT", red: false });
  sent.length = 0;
  const lr = await mk({ secret: "s3cr3t-extra", now: () => 1700000000000 }).send({ agentId: "agy-code", kind: "decision", taskId: TA, payload: leakCard });
  const bodyText = JSON.stringify(sent[0]?.body ?? {});
  expect("H06 发往外部 Lark 的请求体：卡片正文里的 Webhook Token、密钥赋值与额外密钥都已脱敏（保留其余文字）", lr.ok && !bodyText.includes(TOKEN) && !bodyText.includes("leakedsecret99") && !bodyText.includes("s3cr3t-extra") && bodyText.includes("hook/***") && bodyText.includes("背景说明") && bodyText.includes("后续文字：这一段应当保留"), bodyText.slice(0, 300));
  expect("H06 脱敏不破坏签名与结构：timestamp / sign 完好（与已知答案算法一致），msg_type 仍是 interactive，请求体是合法 JSON", sent[0]?.body["timestamp"] === "1700000000" && sent[0]?.body["sign"] === larkSign("s3cr3t-extra", "1700000000") && sent[0]?.body["msg_type"] === "interactive");
  expect("脱敏只发生在出口：调用方手里的卡片对象未被改动（仍是渲染出来的原文）", cardText(leakCard).includes(TOKEN));
}

// ---------------------------------------------------------------------------
// 10 分支推送守卫与 fuzz 种子单调分配
// ---------------------------------------------------------------------------

async function case10(): Promise<void> {
  console.log("\n[10] 分支推送守卫与 fuzz 种子单调分配");
  const e = makeEnv({ extraHistorical: [20280002] });
  for (const bad of ["develop", "master", "release/1.0", "feat/x", "orch/foo", "orch/T-20261121-aaa --force", "--force", "+orch/T-20261121-aaa", "origin/orch/T-20261121-aaa", ""]) {
    let threw = false;
    try { assertWorkBranch(bad); } catch { threw = true; }
    expect("assertWorkBranch 拒绝 " + JSON.stringify(bad), threw);
  }
  let okOk = true;
  try { assertWorkBranch("orch/T-20261121-aaa"); } catch { okOk = false; }
  expect("assertWorkBranch 放行 orch/<TaskID>", okOk);
  const args = buildPushArgs("origin", "orch/T-20261121-aaa");
  expect("推送参数是显式 refspec，没有 --force / -f / + 前缀 / --mirror / --delete", args.join(" ") === "push origin refs/heads/orch/T-20261121-aaa:refs/heads/orch/T-20261121-aaa" && !args.some((a) => /^(--force|-f|--mirror|--delete|\+)/.test(a)), args.join(" "));
  const rejects = async (br: string): Promise<boolean> => { try { await e.runner.pushWorkBranch(e.work, br); return false; } catch { return true; } };
  expect("pushWorkBranch 拒绝 develop、master、feat/x 与 --force（没有任何推送发生）", (await rejects("develop")) && (await rejects("master")) && (await rejects("feat/x")) && (await rejects("--force")) && originRef(e, "refs/heads/feat/x") === "" && originRef(e, "refs/heads/master") === "");
  // 非快进推送不会被“强推”：远端已有同名分支且分叉时直接失败，远端不变
  const C = "T-20261121-ccc";
  G(e.user, ["checkout", "-q", "-b", "orch/" + C]);
  put(e.user, "lib/user_c.txt", "user\n");
  G(e.user, ["add", "-A"]);
  G(e.user, ["commit", "-q", "-m", "user 的提交"]);
  G(e.user, ["push", "-q", "origin", "orch/" + C]);
  const remoteTip = originRef(e, "refs/heads/orch/" + C);
  G(e.work, ["checkout", "-q", "-b", "orch/" + C]);
  put(e.work, "lib/work_c.txt", "work\n");
  G(e.work, ["add", "-A"]);
  G(e.work, ["commit", "-q", "-m", "work 的提交"]);
  expect("远端同名分支已分叉时 pushWorkBranch 失败（不 --force），远端分支纯属原样", (await rejects("orch/" + C)) && originRef(e, "refs/heads/orch/" + C) === remoteTip);
  G(e.work, ["checkout", "-q", "develop"]);
  // fuzz 种子：按 batch_id 派生号段，段内单调递增；登记进本批次自己的登记表，不改全局 fuzz_seeds.json
  const [lo, hi] = batchSeedRange(BATCH);
  const [lo2] = batchSeedRange("B-20261121-other");
  expect("号段由 batch_id 确定：同一批次恒定、两个批次不同、段长 1000、落在历史手工种子之外且不超过 32 位",
    batchSeedRange(BATCH)[0] === lo && hi - lo === 1000 && lo2 !== lo && lo >= 100_000_000 && hi <= 2 ** 31, JSON.stringify([lo, hi, lo2]));
  const wtFile = join(e.dir, "seeds_batch.json");
  const baseText = get(e.work, "docs/tests/fuzz_seeds.json");
  const preUsed = JSON.stringify({ schema_version: 1, batch_id: BATCH, seed_range: [lo, hi], allocations: [{ seed: lo + 1, task_id: "T-20261121-old", phase: "ACCEPTING", allocated_at: "x" }] });
  const alloc = (task: string, extra: (string | null)[] = []): number => allocateFuzzSeed(e.work, { batchId: BATCH, taskId: task, phase: "ACCEPTING", now: "2026-11-21T00:00:00.000Z", registrySources: [baseText, ...extra, existsSync(wtFile) ? readFileSync(wtFile, "utf8") : null], worktreeFile: wtFile });
  const s = [alloc("T-20261121-s1", [preUsed]), alloc("T-20261121-s2", [preUsed]), alloc("T-20261121-s3", [preUsed])];
  expect("段内从号段起点单调递增，并跳过登记表里已用的号（lo+1）", JSON.stringify(s) === JSON.stringify([lo, lo + 2, lo + 3]), JSON.stringify([s, lo]));
  const after = JSON.parse(readFileSync(wtFile, "utf8")) as { batch_id: string; seed_range: number[]; allocations: { seed: number; task_id: string; phase: string }[] };
  expect("分配记入本批次登记表：batch_id、号段与 allocations {seed, task_id, phase, allocated_at}", after.batch_id === BATCH && after.seed_range[0] === lo && after.allocations.length === 3 && after.allocations[1]!.task_id === "T-20261121-s2" && after.allocations[1]!.phase === "ACCEPTING");
  expect("全局 docs/tests/fuzz_seeds.json 不再被改写（避免并行批次合并冲突）", get(e.work, "docs/tests/fuzz_seeds.json") === baseText);
  // 未合入重试撞号：本批次登记表被删，本地缓存仍然防止复用
  rmSync(wtFile);
  const again = alloc("T-20261121-s4", [preUsed]);
  expect("本地缓存防未合入重试撞号：登记表被还原后仍不复用已分配的号（得 lo+4）", again === lo + 4, String(again - lo));
  // 另一批次互不干扰：从自己号段起点开始
  const other = allocateFuzzSeed(e.work, { batchId: "B-20261121-other", taskId: "T-20261121-o1", phase: "ACCEPTING", now: "x", registrySources: [baseText] });
  expect("另一批次在自己的号段里分配（得其起点），与本批次不撞号", other === lo2, String(other));
  // 号段用尽失败关闭
  const full = JSON.stringify({ allocations: Array.from({ length: 1000 }, (_v, i) => ({ seed: lo + i, task_id: "T-20261121-x", phase: "ACCEPTING", allocated_at: "x" })) });
  let threw = "";
  try { allocateFuzzSeed(e.work, { batchId: BATCH, taskId: "T-20261121-s9", phase: "ACCEPTING", now: "x", registrySources: [full] }); } catch (err) { threw = String(err); }
  expect("号段 1000 个号用尽时抛错（失败关闭，不越段）", threw.includes("号段"), threw);
}

// ---------------------------------------------------------------------------
// 11 A-gate：主控 fuzz 缺陷先在基线上重放，基线既有缺陷不触发返工（T-20261127-orch-fuzz-baseline-replay）
// ---------------------------------------------------------------------------

type RSide = { verdict: "reproduced" | "not_reproduced" | "error"; cls?: "memory" | "type" | "audit" };
const REP: RSide = { verdict: "reproduced", cls: "memory" };
const REPT: RSide = { verdict: "reproduced", cls: "type" };
const NOREP: RSide = { verdict: "not_reproduced" };

/** fuzz 桩输出：m 个内存 + t 个类型健全性缺陷（含 --show 最小化程序），可带 R5b */
const defOut = (m: number, t: number, r5b = 0): CmdItem => ({
  code: 1,
  stdout: "❌ 内存健全性缺陷 #1：种子 E0106/E0106-P9.jn，变异「形参模态 → mut」：[LEAK] buf\n--- 最小化后 ---\nfn take(mut v: Vec<i64>) -> i64 { return v[0] }\n\n差分：接受 10（干净 9，未验证 0，健全性缺陷 " + m + "（内存）/ " + t + "（类型））\n" + (r5b > 0 ? "变异后不可达语句变多的变异体 " + r5b + "（R5b，须为 0）。\n" : ""),
});

/** 缺陷清单写入器 */
const manifestOf = (entries: [string, "memory" | "type"][]) => (outDir: string): void => {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "defects.json"), JSON.stringify({ schema: 1, seed: 1, defects: entries.map(([id, kind]) => ({ id, kind, unit: "E0106/E0106-P9.jn", desc: "形参模态 → mut", detail: "[LEAK] buf", main: "case.jn", files: [{ name: "case.jn", text: "fn take_" + id + "(mut v: Vec<i64>) -> i64 { return v[0] }" }] })) }));
};

/** 重放桩：两侧各给逐条结论，或 "fail"（脚本报接口不符，非零退出）/ "timeout"（超时，无结果文件） */
const replayBy = (cand: Record<string, RSide> | "fail" | "timeout", base: Record<string, RSide> | "fail" | "timeout") => (side: "candidate" | "base", tree: string, out: string): CmdItem => {
  const s = side === "candidate" ? cand : base;
  if (s === "timeout") return { code: 124, stdout: "", stderr: "命令超时（模拟）" };
  if (s === "fail") { writeFileSync(out, JSON.stringify({ ok: false, tree, reason: "树的判定接口与 fuzz 口径不符，缺少导出：unitOutcome", results: [] })); return { code: 2, stdout: "重放失败" }; }
  writeFileSync(out, JSON.stringify({ ok: true, tree, results: Object.entries(s).map(([id, v]) => ({ id, kind: "memory", verdict: v.verdict, cls: v.cls ?? null, outcome: v.verdict === "reproduced" ? "accepted/" + (v.cls === "type" ? "illtyped" : "bad") : "rejected", detail: "模拟 " + side })) }));
  return { code: 0, stdout: "ok" };
};

function agateEnv(o: { fuzz: CmdItem[]; fuzzOut: (((d: string) => void) | null)[]; replay?: Scn["replay"]; accept?: QueueItem[] }): Env {
  const e = makeEnv();
  e.scn.touchSrc.add(TA);
  e.scn.fuzz = o.fuzz;
  e.scn.fuzzOut = o.fuzzOut;
  if (o.replay !== undefined) e.scn.replay = o.replay;
  if (o.accept !== undefined) e.scn.queues.ACCEPTING = o.accept;
  return e;
}

const implPrompts = (e: Env): string[] => e.runner.calls.filter((x) => x.stage === "IMPLEMENTING").map((x) => x.prompt);
const accCalls = (e: Env): Call[] => e.runner.calls.filter((x) => x.stage === "ACCEPTING");

async function case11(): Promise<void> {
  console.log("\n[11] A-gate：主控 fuzz 缺陷基线重放分流");
  // (a) 全部缺陷两侧都复现 → 基线既有：不返工、reworkCount 不变、进验收线，事实块含逐条重放证据
  const a = agateEnv({ fuzz: [defOut(1, 1)], fuzzOut: [manifestOf([["defect_1", "memory"], ["type_defect_1", "type"]])], replay: replayBy({ defect_1: REP, type_defect_1: REPT }, { defect_1: REP, type_defect_1: REPT }) });
  let ctx = a.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const accPrompt = accCalls(a)[0]?.prompt ?? "";
  expect("A-gate (a) 全部基线复现：不返工（reworkCount 0、只实施 1 次）、基线分流计 1 次，进入验收线并走到 READY_TO_MERGE",
    ta.reworkCount === 0 && ta.baselineTriageRounds === 1 && implPrompts(a).length === 1 && accCalls(a).length === 1 && ta.state === "READY_TO_MERGE", states(ctx) + " " + JSON.stringify(ta.issues.map((x) => x.text)));
  expect("A-gate (a) 主控 fuzz 带 --out 跑出缺陷清单，并在待验与基线两侧各重放一次",
    a.runner.fuzzCmds.every((c) => /--out '[^']+'/.test(c)) && JSON.stringify(a.scn.replays) === JSON.stringify(["candidate", "base"]), JSON.stringify([a.runner.fuzzCmds, a.scn.replays]));
  expect("A-gate (a) 验收提示词事实块含“主控基线重放”、逐条两侧结论与最小化程序、台账口径（不计入 soundness_defects、ledger_seq 领号、轻量 NEED_HUMAN）",
    accPrompt.includes("主控基线重放") && accPrompt.includes("全部为基线既有") && accPrompt.includes("defect_1") && accPrompt.includes("type_defect_1") && accPrompt.includes("待验侧 复现") && accPrompt.includes("基线侧 复现") && accPrompt.includes("fn take_defect_1") && accPrompt.includes("不计入 metrics.soundness_defects") && accPrompt.includes("ledger_seq.ts alloc") && accPrompt.includes("NEED_HUMAN"), accPrompt.slice(0, 1500));
  expect("A-gate (a) 记一条“主控 fuzz 基线分流” issue 与流水步骤，fuzz 实测摘要写明基线既有 2",
    ta.issues.some((x) => x.kind === "主控 fuzz 基线分流" && x.text.includes("未计返工轮次")) && (ta.stepLogs ?? []).some((x) => x.title.includes("基线分流")) && (ta.measurements["fuzz"] ?? "").includes("基线既有 2"), JSON.stringify([ta.issues, ta.measurements]));
  const wtA = ta.worktreePath ?? "";
  const runsA = wtA !== "" && existsSync(join(wtA, BATCH_REL + "/runs/" + TA + ".md")) ? get(wtA, BATCH_REL + "/runs/" + TA + ".md") : "";
  const metaA = parseRunSummary(runsA);
  expect("A-gate (a) runs/ 当前阶段行显示“基线分流 1 次”，状态缓存重建（parseRunSummary）原样读回，返工计数仍为 0",
    runsA.includes("；基线分流 1 次") && metaA?.baselineTriageRounds === 1 && metaA?.reworkCount === 0 && formatStatus(ctx).includes("基线分流 1"), runsA.split("\n").find((l) => l.includes("当前阶段")) ?? "(无 runs)");

  // (b) 全部新引入 → 交验收线判断（提示含“本单新引入”与硬红线）；验收线退回返工（reworkCount +1）
  const reworkSound: QueueItem = { receipt: { verdict: "REWORK", summary: "确认主控 fuzz 缺陷为本单引入", rework_items: ["修复本单新引入的 fuzz 缺陷"], metrics: { soundness_defects: 1 } } };
  const b = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: NOREP }), accept: [reworkSound, {}] });
  ctx = b.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pbAcc = accCalls(b)[0]?.prompt ?? "";
  expect("A-gate (b) 全部新引入：交验收线判断（事实块含“本单新引入 1 个”），验收线退回后 reworkCount 1、基线分流不计数、复核通过",
    ta.reworkCount === 1 && (ta.baselineTriageRounds ?? 0) === 0 && implPrompts(b).length === 2 && pbAcc.includes("本单新引入 1 个") && ta.state === "READY_TO_MERGE", states(ctx) + " " + pbAcc.slice(0, 800));

  // (c) 混合：交验收线判断，事实块区分基线既有（无需本单处理）与新引入
  const c = agateEnv({ fuzz: [defOut(2, 0)], fuzzOut: [manifestOf([["defect_1", "memory"], ["defect_2", "memory"]])], replay: replayBy({ defect_1: REP, defect_2: REP }, { defect_1: REP, defect_2: NOREP }), accept: [reworkSound, {}] });
  ctx = c.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pc = accCalls(c)[0]?.prompt ?? "";
  expect("A-gate (c) 混合：交验收线判断并返工（reworkCount 1），事实块点名 defect_1 为基线既有、无需本单处理，defect_2 为本单新引入",
    ta.reworkCount === 1 && (ta.baselineTriageRounds ?? 0) === 0 && pc.includes("defect_1 为基线既有，无需本单处理") && pc.includes("本单新引入 1 个（defect_2）"), pc.slice(0, 1200));

  // (d) 基线侧重放失败 / 超时 → 按非基线交验收线并写明原因
  const d1 = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, "fail"), accept: [reworkSound, {}] });
  ctx = d1.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pd1 = accCalls(d1)[0]?.prompt ?? "";
  expect("A-gate (d1) 基线侧重放失败（接口不符、非零退出）：交验收线并按新引入返工，事实块含“基线侧重放失败”与原因",
    ta.reworkCount === 1 && pd1.includes("基线侧重放失败") && pd1.includes("缺少导出：unitOutcome"), pd1.slice(0, 900));
  const d2 = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, "timeout"), accept: [reworkSound, {}] });
  ctx = d2.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pd2 = accCalls(d2)[0]?.prompt ?? "";
  expect("A-gate (d2) 基线侧重放超时：交验收线并按新引入返工，事实块含退出码 124",
    ta.reworkCount === 1 && pd2.includes("基线侧重放失败") && pd2.includes("退出码 124"), pd2.slice(0, 900));

  // (e) 待验侧不复现（不稳定）→ 按非基线交验收线
  const e5 = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: NOREP }, { defect_1: REP }), accept: [reworkSound, {}] });
  ctx = e5.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pe = accCalls(e5)[0]?.prompt ?? "";
  // 断言逐条归类与计数值：计数行固定含“不稳定 N”，只断言“不稳定”三个字时归成别的类也能过
  expect("A-gate (e) 待验侧不复现：defect_1 逐条归类为“不稳定”且计数为 1，交验收线按新引入返工",
    ta.reworkCount === 1 && (ta.baselineTriageRounds ?? 0) === 0 &&
    /defect_1（[^\n]*→ \*\*不稳定（待验侧不复现）\*\*/.test(pe) && pe.includes("本单新引入 0 / 不稳定 1 / 重放失败 0"), pe.slice(0, 1600));
  // (e2) 类不同：待验侧内存、基线侧只有类型 → 不判基线既有
  const e6 = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: REPT }), accept: [reworkSound, {}] });
  ctx = e6.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (e2) 两侧都复现但类不同（待验内存 / 基线类型）：交验收线按新引入返工，事实块写明类不同",
    ta.reworkCount === 1 && (accCalls(e6)[0]?.prompt ?? "").includes("类与待验侧（memory）不同"), (accCalls(e6)[0]?.prompt ?? "").slice(0, 900));

  // (f) 第 2 轮（已用满基础自动额度）：全部基线复现 → 不熔断，进验收线；新引入 → 验收线退回或误放行均触发 🔴 SOUNDNESS_REDLINE
  const rework1: QueueItem = { receipt: { verdict: "REWORK", summary: "补探针", rework_items: ["补一条留出探针"] } };
  const f1 = agateEnv({ fuzz: [{ code: 0, stdout: "差分：接受 10（干净 10，未验证 0，健全性缺陷 0（内存）/ 0（类型））\n" }, defOut(1, 0)], fuzzOut: [null, manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: REP }), accept: [rework1, {}] });
  ctx = f1.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (f1) 复核轮全部基线复现：不进 SOUNDNESS_REDLINE，reworkCount 保持 1、基线分流 1，第 2 次验收线照常调用并走到 READY_TO_MERGE",
    ta.state === "READY_TO_MERGE" && ta.reworkCount === 1 && ta.baselineTriageRounds === 1 && accCalls(f1).length === 2 && (accCalls(f1)[1]?.prompt ?? "").includes("主控基线重放"), states(ctx) + " " + JSON.stringify(ta.block));
  const f2 = agateEnv({ fuzz: [{ code: 0, stdout: "差分：接受 10（干净 10，未验证 0，健全性缺陷 0（内存）/ 0（类型））\n" }, defOut(1, 0)], fuzzOut: [null, manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: NOREP }), accept: [rework1, {}] });
  ctx = f2.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (f2) 复核轮新引入（即使验收线误给 PASS）：收单硬红线仍拦截 🔴 SOUNDNESS_REDLINE，reworkCount 仍为 1（不减），背景含分流结论",
    ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "SOUNDNESS_REDLINE" && ta.reworkCount === 1 && (ta.block?.background ?? "").includes("本单新引入 1"), states(ctx) + " " + JSON.stringify(ta.block?.background));

  // (g) 失败关闭与 R5b：清单缺失 / 条数不符 → 按非基线交验收线；分流放行但 R5b > 0 → 交验收线处理
  const g1 = agateEnv({ fuzz: [defOut(1, 0)], fuzzOut: [null], replay: replayBy({ defect_1: REP }, { defect_1: REP }), accept: [reworkSound, {}] });
  ctx = g1.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (g1) fuzz 没写缺陷清单（旧版 fuzz）：不重放、交验收线并按新引入返工，事实块写明原因",
    ta.reworkCount === 1 && (g1.scn.replays ?? []).length === 0 && (accCalls(g1)[0]?.prompt ?? "").includes("没有写出缺陷清单"), (accCalls(g1)[0]?.prompt ?? "").slice(0, 600));
  const g2 = agateEnv({ fuzz: [defOut(2, 0)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: REP }), accept: [reworkSound, {}] });
  ctx = g2.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (g2) 清单条数与 fuzz 汇总不符：不重放、交验收线并按新引入返工",
    ta.reworkCount === 1 && (g2.scn.replays ?? []).length === 0 && (accCalls(g2)[0]?.prompt ?? "").includes("不符"), (accCalls(g2)[0]?.prompt ?? "").slice(0, 600));
  const g3 = agateEnv({ fuzz: [defOut(1, 0, 2)], fuzzOut: [manifestOf([["defect_1", "memory"]])], replay: replayBy({ defect_1: REP }, { defect_1: REP }), accept: [{ receipt: { verdict: "REWORK", summary: "R5b 未清零", rework_items: ["修复 R5b 不可达语句"] } }, {}] });
  ctx = g3.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("A-gate (g3) 缺陷全部基线既有但 R5b = 2：基线分流计 1 次，交验收线核实 R5b 后退回返工，reworkCount 1",
    ta.baselineTriageRounds === 1 && ta.reworkCount === 1 && (accCalls(g3)[0]?.prompt ?? "").includes("R5b 未通过") && ta.state === "READY_TO_MERGE" && accCalls(g3).length === 2, states(ctx) + " " + JSON.stringify(ta.issues.map((x) => x.text)));

  // (h) triageFuzzDefects 直测：runner 抛异常也不外抛；factsVerdict 的 R5b 项；renderFacts 带分流段
  const tdir = mkdtempSync(join(tmp, "agate_"));
  manifestOf([["defect_1", "memory"]])(tdir);
  const boom = { runCommand: async () => { throw new Error("runner 炸了"); } } as unknown as Parameters<typeof triageFuzzDefects>[0]["runner"];
  const tr = await triageFuzzDefects({ runner: boom, repoRoot: tmp }, { exportDir: tdir, baseDir: tdir, defectsDir: tdir, expected: { memory: 1, type: 0 }, timeoutSec: 5 });
  expect("A-gate (h1) triageFuzzDefects 遇 runner 抛异常不外抛，按“意外出错”失败关闭", tr.outcome === "not_all_baseline" && tr.reason.includes("意外出错"), JSON.stringify(tr));
  const tr2 = await triageFuzzDefects({ runner: boom, repoRoot: tmp }, { exportDir: tdir, baseDir: "", defectsDir: tdir, expected: { memory: 1, type: 0 }, timeoutSec: 5 });
  expect("A-gate (h2) 没有基线副本：不重放、失败关闭", tr2.outcome === "not_all_baseline" && tr2.reason.includes("没有 merge-base 基线副本"), JSON.stringify(tr2));
  const tr3 = await triageFuzzDefects({ runner: boom, repoRoot: tmp }, { exportDir: tdir, baseDir: tdir, defectsDir: tdir, expected: { memory: 0, type: 1 }, timeoutSec: 5 });
  expect("A-gate (h3) 清单按内存 / 类型分别核对条数（总数相同但类别不同也判不符）", tr3.outcome === "not_all_baseline" && tr3.reason.includes("不符"), JSON.stringify(tr3));
  const ff: AcceptanceFacts = { tip: "abc", mergeBase: "def", changedFiles: [], exportDir: "x", regressFull: { code: 0, summary: "40/40" }, catalog: { code: 0 }, census: { ran: false }, impact: { ran: false, unexpected: [] }, fuzz: { ran: true, seed: 7, code: 1, memoryDefects: 1, typeDefects: 0, deadIntroduced: 3 }, probes: { ran: false }, notes: [] };
  expect("A-gate (h4) factsVerdict：有健全性缺陷且 R5b > 0 时也推 R5b 返工项（分流放行后不漏）", factsVerdict(ff).reworkItems.some((x) => x.includes("R5b") && x.includes("3")) && factsVerdict(ff).soundness === 1);
  rmSync(tdir, { recursive: true, force: true });

  // (i) fuzz_replay.ts 真实脚本：桩树验证判定逻辑（早停、分类、类不符照记 cls），真实源码树验证干净 / 拒绝两种未复现，坏树失败关闭
  const stub = mkdtempSync(join(tmp, "replay_stub_"));
  put(stub, "compiler/src/backend/js/corpus.ts", [
    "export function checkerVerdict(u: { files: { text: string }[] }) { const t = u.files.map((f) => f.text).join(\"\\n\"); if (t.includes(\"REJECT\")) return { verdict: \"rejected\", codes: [\"E0201-x\"], asts: [] }; if (t.includes(\"THROW\")) throw new Error(\"checker boom\"); return { verdict: \"accepted\", codes: [], asts: [{ span: { file: \"case.jn\" }, text: t }] }; }",
    "export function isBad(o: { kind: string }) { return o.kind === \"violation\" || o.kind === \"leak\"; }",
    "export function unitOutcome(os: { kind: string }[]) { if (os.some(isBad)) return \"bad\"; if (os.some((o) => o.kind === \"illtyped\")) return \"illtyped\"; return os.length === 0 ? \"unverified\" : \"clean\"; }",
  ].join("\n"));
  put(stub, "compiler/src/backend/js/run.ts", [
    "export const VARIANTS = 4;",
    "export function load(inputs: { ast: { text: string } }[]) { return { text: inputs.map((i) => i.ast.text).join(\"\\n\"), tests: [] }; }",
    "export function collectDecls() { return { fns: new Map([[\"f\", {}]]) }; }",
    "export function drive(ld: { text: string }, _d: unknown, _x: unknown, k: number) { if (ld.text.includes(\"LEAK\") && k === 1) return { name: \"f\", kind: \"leak\", detail: \"[LEAK] x\" }; if (ld.text.includes(\"ILL\")) return { name: \"f\", kind: \"illtyped\", detail: \"类型混淆\" }; return { name: \"f\", kind: \"pass\", detail: \"\" }; }",
    "export function runOne() { return { name: \"t\", kind: \"pass\", detail: \"\" }; }",
  ].join("\n"));
  const man = join(stub, "defects.json");
  writeFileSync(man, JSON.stringify({ schema: 1, defects: [
    { id: "d_leak", kind: "memory", files: [{ name: "case.jn", text: "LEAK" }] },
    { id: "d_ill", kind: "memory", files: [{ name: "case.jn", text: "ILL" }] },
    { id: "d_rej", kind: "memory", files: [{ name: "case.jn", text: "REJECT" }] },
    { id: "d_clean", kind: "type", files: [{ name: "case.jn", text: "ok" }] },
    { id: "d_throw", kind: "memory", files: [{ name: "case.jn", text: "THROW" }] },
  ] }));
  const outJ = join(stub, "out.json");
  const rs = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", stub, "--manifest", man, "--json", outJ], { encoding: "utf8" });
  const rep = existsSync(outJ) ? JSON.parse(readFileSync(outJ, "utf8")) as { ok: boolean; results: { id: string; verdict: string; cls: string | null; outcome: string; detail: string }[] } : null;
  const byId = (id: string) => rep?.results.find((x) => x.id === id);
  expect("A-gate (i1) fuzz_replay 桩树：LEAK 复现为 memory（detail 带违例），ILL 复现为 type（清单记 memory 也照记实测类），REJECT / 干净未复现，抛异常记 error，退出码 0",
    rs.status === 0 && rep?.ok === true && byId("d_leak")?.verdict === "reproduced" && byId("d_leak")?.cls === "memory" && (byId("d_leak")?.detail ?? "").includes("[LEAK]") &&
    byId("d_ill")?.verdict === "reproduced" && byId("d_ill")?.cls === "type" && (byId("d_ill")?.detail ?? "").includes("最小化后实测 type") &&
    byId("d_rej")?.verdict === "not_reproduced" && byId("d_rej")?.outcome === "rejected" && byId("d_clean")?.verdict === "not_reproduced" && byId("d_throw")?.verdict === "error",
    (rs.stdout ?? "") + (rs.stderr ?? "") + JSON.stringify(rep));
  const badTree = join(stub, "nope");
  const outB = join(stub, "outB.json");
  const rb = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", badTree, "--manifest", man, "--json", outB], { encoding: "utf8" });
  const repB = existsSync(outB) ? JSON.parse(readFileSync(outB, "utf8")) as { ok: boolean; reason?: string } : null;
  expect("A-gate (i2) fuzz_replay 树里没有判定接口：写 { ok: false, reason } 并以 2 退出", rb.status === 2 && repB?.ok === false && (repB?.reason ?? "").includes("corpus.ts"), (rb.stdout ?? "") + JSON.stringify(repB));
  put(stub, "half/compiler/src/backend/js/corpus.ts", "export function checkerVerdict() { return { verdict: \"rejected\", codes: [], asts: [] }; }\n");
  put(stub, "half/compiler/src/backend/js/run.ts", "export const VARIANTS = 4;\n");
  const outH = join(stub, "outH.json");
  const rh = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", join(stub, "half"), "--manifest", man, "--json", outH], { encoding: "utf8" });
  const repH = existsSync(outH) ? JSON.parse(readFileSync(outH, "utf8")) as { ok: boolean; reason?: string } : null;
  expect("A-gate (i3) fuzz_replay 树的导出不全（缺 unitOutcome / isBad / load 等）：整体失败关闭并点名缺的导出", rh.status === 2 && repH?.ok === false && (repH?.reason ?? "").includes("unitOutcome") && (repH?.reason ?? "").includes("load"), JSON.stringify(repH));
  const srcDir = mkdtempSync(join(tmp, "replay_real_"));
  writeFileSync(join(srcDir, "clean.jn"), "fn add(a: i64, b: i64) -> i64 {\n    return a + b\n}\n");
  writeFileSync(join(srcDir, "reject.jn"), "fn f() -> i64 {\n    return undefined_name\n}\n");
  const outR = join(srcDir, "out.json");
  const rr = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", srcRoot!, "--file", join(srcDir, "clean.jn"), "--file", join(srcDir, "reject.jn"), "--json", outR], { encoding: "utf8" });
  const repR = existsSync(outR) ? JSON.parse(readFileSync(outR, "utf8")) as { ok: boolean; results: { id: string; verdict: string; outcome: string }[] } : null;
  expect("A-gate (i4) fuzz_replay 真实源码树：干净程序“检查器接受、参考执行 clean”未复现，未定义名被检查器拒绝未复现",
    rr.status === 0 && repR?.ok === true && repR.results.find((x) => x.id === "clean.jn")?.outcome === "accepted/clean" && repR.results.find((x) => x.id === "clean.jn")?.verdict === "not_reproduced" && repR.results.find((x) => x.id === "reject.jn")?.outcome === "rejected",
    (rr.stdout ?? "") + (rr.stderr ?? "") + JSON.stringify(repR));
  // renderFacts：分流段与口径
  const withTri: AcceptanceFacts = { ...ff, fuzz: { ...ff.fuzz, deadIntroduced: 0, triage: { outcome: "all_baseline", reason: "", items: [{ id: "defect_1", kind: "memory", unit: "U", desc: "d", program: "fn p() {}", candidate: "复现（accepted/bad）", base: "复现（accepted/bad）", cls: "baseline" }] } } };
  const rf = renderFacts(withTri);
  expect("A-gate (i5) renderFacts 带“主控基线重放”段：逐条两侧结论、程序全文与不计入 soundness_defects 的口径", rf.includes("主控基线重放") && rf.includes("defect_1") && rf.includes("**基线既有**") && rf.includes("fn p() {}") && rf.includes("不计入 metrics.soundness_defects"), rf);
  rmSync(stub, { recursive: true, force: true });
  rmSync(srcDir, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// 12 formal_check 事实：PREFLIGHT 摘要持久化与 ACCEPTING 复用 / 重跑（T-20261127-formal-a2-pipeline-gates）
// ---------------------------------------------------------------------------

const accPromptOf = (e: Env): string => accCalls(e).filter((x) => !x.prompt.includes("本步只做合并解冲突")).map((x) => x.prompt).pop() ?? "";
const H40 = /^[0-9a-f]{40}$/;

async function case12(): Promise<void> {
  console.log("\n[12] formal_check 事实：PREFLIGHT 摘要持久化、同提交复用、新合并提交重跑、未触及不跑、Store 兼容");

  // T-O1 同提交复用：改 formal/，develop 不动 → 验收时 tip 只比 PREFLIGHT head 多编排器 plan.md 同步提交 → 不调 formal_check，事实块写“复用”
  const a = makeEnv();
  a.scn.touchFormal.add(TA);
  let ctx = a.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const pfHead = ta.lastPreflightFormal?.headCommit ?? "";
  expect("T-O1 PREFLIGHT 后 lastPreflightFormal 已持久化：headCommit 为 40 位且就是实施提交（preflight 报告 head），--mode lean 通过，X1–X5 齐全",
    ta.lastPreflightFormal !== undefined && H40.test(pfHead) && ta.lastPreflightFormal.mode === "lean" && ta.lastPreflightFormal.status === "pass" &&
    ta.lastPreflightFormal.checks.map((c) => c.id).join(",") === "X1,X2,X3,X4,X5" && G(ta.worktreePath!, ["log", "-3", "--format=%s", pfHead]).includes("feat(mock): 实现") &&
    G(ta.worktreePath!, ["merge-base", "--is-ancestor", pfHead, "HEAD"]) === "",
    JSON.stringify([ta.lastPreflightFormal, ta.lastCommit, ta.measurements["formal"]]));
  const pA = accPromptOf(a);
  expect("T-O1 ACCEPTING 复用 PREFLIGHT 同提交结果：formal_check 调用 0 次，事实块写“复用 PREFLIGHT 同提交 … 实测：--mode lean X1✅…（未重跑）”，走到 READY_TO_MERGE",
    a.scn.formalCalls.length === 0 && ta.state === "READY_TO_MERGE" && pA.includes("formal_check（X1–X6）：复用 PREFLIGHT 同提交 " + ta.lastPreflightFormal!.headCommit.slice(0, 8)) && pA.includes("--mode lean X1✅") && pA.includes("（未重跑）"),
    states(ctx) + " " + JSON.stringify(a.scn.formalCalls) + "\n" + (pA.split("\n").find((l) => l.includes("formal_check")) ?? "(无 formal 行)"));
  expect("T-O1 验收提示词写明 formal_check 由主控复用 / 代跑，不要重跑", pA.includes("formal_check（X1–X6，PREFLIGHT 同提交结果直接复用）"), pA.slice(0, 400));
  expect("T-O1 ACCEPTING 写 measurements.formal（复用）", (ta.measurements["formal"] ?? "").includes("复用"), JSON.stringify(ta.measurements));
  const implP = a.runner.calls.find((x) => x.stage === "IMPLEMENTING")?.prompt ?? "";
  expect("实施提示词说明：改 formal/ 时 preflight 第 9 项会跑 formal_check（需要 lake / TLC），禁止手改 formal/vectors/*.json（改 formal_diff.gaps.json 或运行 sync）",
    implP.includes("第 9 项") && implP.includes("formal_check") && implP.includes("formal/vectors/") && implP.includes("formal_diff.gaps.json") && implP.includes("formal_check.ts sync"), implP.slice(-1500));

  // T-O4 Store 重新加载（模拟守护进程重启）：字段还在
  const reloaded = new Store(a.work, BATCH).load();
  expect("T-O4 Store 保存后重新加载（守护进程重启）：lastPreflightFormal 原样还在", reloaded !== null && JSON.stringify(reloaded.tasks[TA]?.lastPreflightFormal) === JSON.stringify(ta.lastPreflightFormal), JSON.stringify(reloaded?.tasks[TA]?.lastPreflightFormal));
  const ctxR = a.ctx();
  expect("T-O4 createContext 重建上下文后 lastPreflightFormal 仍可读", JSON.stringify(ctxR.state.tasks[TA]?.lastPreflightFormal) === JSON.stringify(ta.lastPreflightFormal));
  // 旧 state 没有该字段照常读；格式不对时被删掉，其余字段不动
  const sp = join(a.work, ".orchestrator/state/" + BATCH + ".json");
  const raw = JSON.parse(readFileSync(sp, "utf8")) as { tasks: Record<string, Record<string, unknown>> };
  delete raw.tasks[TA]!["lastPreflightFormal"];
  raw.tasks[TB]!["lastPreflightFormal"] = { headCommit: "xyz", mode: "lean", status: "pass", checks: [], envMissing: [] };
  writeFileSync(sp, JSON.stringify(raw));
  const old = new Store(a.work, BATCH).load();
  expect("T-O4 旧 state（无 lastPreflightFormal）照常读；格式不对的字段被删掉，其余字段原样",
    old !== null && old.tasks[TA]!.state === "READY_TO_MERGE" && old.tasks[TA]!.lastPreflightFormal === undefined && old.tasks[TB]!.lastPreflightFormal === undefined && "lastPreflightFormal" in old.tasks[TB]! === false && old.tasks[TB]!.state === "PENDING",
    JSON.stringify(old?.tasks[TB]));
  const bad = (v: unknown): boolean => !isPreflightFormalSummary(v);
  const good: PreflightFormalSummary = { headCommit: "a".repeat(40), mode: "tla", status: "fail", checks: [{ id: "X6", status: "fail" }], envMissing: ["tlc"] };
  expect("T-O4 isPreflightFormalSummary 逐字段校验（head 非 40 位 / 未知 mode / 非法 status / checks 或 envMissing 类型不符均拒绝）",
    isPreflightFormalSummary(good) && bad({ ...good, headCommit: "abc" }) && bad({ ...good, mode: "static" }) && bad({ ...good, status: "ok" }) && bad({ ...good, checks: [{ id: 6, status: "pass" }] }) && bad({ ...good, envMissing: [1] }) && bad(null) && bad([]));
  expect("readPreflightFormal：读顶层 head + formal 字段；缺 formal、head 不是 40 位、formal 字段类型不符都返回 null",
    JSON.stringify(readPreflightFormal({ head: "b".repeat(40), formal: pfFormalOf("lean") })) === JSON.stringify({ headCommit: "b".repeat(40), mode: "lean", status: "pass", checks: FORMAL_IDS["lean"]!.map((id) => ({ id, status: "pass" })), envMissing: [] }) &&
    readPreflightFormal({ head: "b".repeat(40) }) === null && readPreflightFormal({ head: "b", formal: pfFormalOf("lean") }) === null &&
    readPreflightFormal({ head: "b".repeat(40), formal: { ...pfFormalOf("lean"), status: "green" } }) === null && readPreflightFormal(null) === null && readPreflightFormal("x") === null);

  // T-20261130-align-before-preflight：develop 在实施期间前进 → 预检前零冲突对齐，预检实测的就是待验树；验收前不再合并，formal 直接复用
  {
    const e = makeEnv();
    e.scn.touchFormal.add(TA);
    e.scn.queues.IMPLEMENTING = [{ before: () => { userCommitDevelop(e, "lib/dev_moved.txt", "develop 前进\n"); } }];
    ctx = e.ctx();
    await runBatch(ctx);
    const te = ctx.state.tasks[TA]!;
    const titles = (te.stepLogs ?? []).map((s) => s.title);
    const pE = accPromptOf(e);
    expect("预检前对齐：develop 在实施期间前进 → 预检前零冲突合入（步骤日志有“预检前自动对齐最新基准”），验收前不再合并；formal_check 不在导出副本重跑，事实块写复用",
      titles.includes("预检前自动对齐最新基准（零冲突）") && !titles.includes("验收前自动对齐最新基准（零冲突）") && e.scn.formalCalls.length === 0 && pE.includes("复用 PREFLIGHT 同提交") && te.state === "READY_TO_MERGE",
      states(ctx) + " " + JSON.stringify(titles) + " " + JSON.stringify(e.scn.formalCalls));
    const wtE = te.worktreePath ?? "";
    const mergeMsg = wtE === "" ? "" : G(wtE, ["log", "--merges", "--format=%s", "-1"]).trim();
    expect("预检前对齐：合并提交说明写明“预检前对齐基准”", mergeMsg.includes("预检前对齐基准"), mergeMsg);
  }

  // T-O2 develop 前进后验收前合并 → 新合并提交（tip ≠ headCommit）且改了 formal/ → 在导出副本上恰好跑 1 次 --mode lean
  const b = makeEnv();
  b.scn.touchFormal.add(TA);
  // 预检之后才让 develop 前进（预检前的零冲突对齐已经做完），验收前对齐才会产生新的合并提交
  { let moved = false; b.scn.onPreflight = () => { if (!moved) { moved = true; userCommitDevelop(b, "lib/dev_moved.txt", "develop 前进\n"); } }; }
  ctx = b.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pB = accPromptOf(b);
  const fcB = b.scn.formalCalls;
  expect("T-O2 验收前合并产生新提交：formal_check 恰好跑 1 次，参数 --mode lean，cwd 是导出副本（不是任务 worktree），--json 指向私有临时目录",
    fcB.length === 1 && fcB[0]!.mode === "lean" && fcB[0]!.cwd.startsWith(join(b.dir, "exp")) && fcB[0]!.cwd !== ta.worktreePath && /check --mode lean --json '[^']+formal\.json'/.test(fcB[0]!.cmd) && ta.state === "READY_TO_MERGE",
    states(ctx) + " " + JSON.stringify(fcB));
  expect("T-O2 事实块写“导出副本实跑 --mode lean，退出码 0”，measurements.formal 记实跑",
    pB.includes("formal_check（X1–X6）：导出副本实跑 --mode lean，退出码 0") && (ta.measurements["formal"] ?? "").includes("实跑"),
    (pB.split("\n").find((l) => l.includes("formal_check（")) ?? "(无)") + " | " + ta.measurements["formal"]);
  const leftovers = readdirSync(privTmp).filter((f) => f.startsWith("jenny_orch_formal_"));
  expect("T-O2 formal_check 私有临时目录用完即删", leftovers.length === 0, leftovers.join(","));

  // T-O3a 新 tip 但没改 formal/ → 不跑，记 skipped
  const c = makeEnv();
  // 预检之后才让 develop 前进（预检前的零冲突对齐已经做完），验收前对齐才会产生新的合并提交
  { let moved = false; c.scn.onPreflight = () => { if (!moved) { moved = true; userCommitDevelop(c, "lib/dev_moved.txt", "develop 前进\n"); } }; }
  ctx = c.ctx();
  await runBatch(ctx);
  const pC = accPromptOf(c);
  expect("T-O3 新 tip 但改动未触及 formal/：formal_check 不跑，事实块写“未跑（改动未触及 formal/ 触发路径）”",
    c.scn.formalCalls.length === 0 && ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && pC.includes("formal_check（X1–X6）：未跑（改动未触及 formal/ 触发路径）"),
    JSON.stringify(c.scn.formalCalls) + " " + (pC.split("\n").find((l) => l.includes("formal_check（")) ?? "(无)"));

  // T-O3b formal_check 实跑失败 → 交验收线判断（事实块标【硬红线】）；验收线退回返工，返工后同提交复用通过
  const d = makeEnv();
  d.scn.touchFormal.add(TA);
  // 预检之后才让 develop 前进（预检前的零冲突对齐已经做完），验收前对齐才会产生新的合并提交
  { let moved = false; d.scn.onPreflight = () => { if (!moved) { moved = true; userCommitDevelop(d, "lib/dev_moved.txt", "develop 前进\n"); } }; }
  d.scn.formalCheck = [{ code: 1, stdout: "[FAIL] X2 lake build\nformal_check 结果：退出码 1：X2 失败\n", report: fcReportOf("lean", ["X2", "X3", "X4", "X5"]) }];
  d.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", summary: "formal_check X2 构建失败", rework_items: ["修复 Lean X2 构建失败"] } }, {}];
  ctx = d.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const accP = accCalls(d)[0]?.prompt ?? "";
  expect("T-O3 formal_check 失败：主控不硬拦，事实块标【硬红线】交验收线退回返工（reworkCount 1），返工后复核复用同提交结果通过",
    ta.reworkCount === 1 && accP.includes("【硬红线】formal_check 未通过（导出副本实跑，--mode lean；失败项 X2、X3、X4、X5") && d.scn.formalCalls.length === 1 && ta.state === "READY_TO_MERGE",
    states(ctx) + " " + JSON.stringify(d.scn.formalCalls.map((x) => x.mode)) + "\n" + accP.slice(0, 800));

  // computeAcceptanceFacts 直接调用：复用 / 编排器同步提交后复用 / 报告缺失 / 报告无法解析 / 缺工具
  const f = makeEnv();
  const env = { runner: f.runner, repoRoot: f.work };
  G(f.work, ["checkout", "-q", "-b", "fx"]);
  put(f.work, "formal/JennyCore/X.lean", "theorem x : True := trivial\n");
  G(f.work, ["add", "-A"]);
  G(f.work, ["commit", "-q", "-m", "formal"]);
  const fTip1 = G(f.work, ["rev-parse", "HEAD"]).trim();
  put(f.work, BATCH_REL + "/plan.md", get(f.work, BATCH_REL + "/plan.md") + "\n同步\n");
  G(f.work, ["add", "-A"]);
  G(f.work, ["commit", "-q", "-m", "docs(orchestrator): 同步 plan.md"]);
  const fTip2 = G(f.work, ["rev-parse", "HEAD"]).trim();
  const task = { id: "T-20261121-fff", title: "f", handoff_path: "docs/handoff/T-20261121-fff.md", step0_required: false, depends_on: [] };
  const cf = async (tip: string, pf?: PreflightFormalSummary): Promise<AcceptanceFacts> => {
    const facts = await computeAcceptanceFacts(env, { worktree: f.work, task, baseRef: "develop", tip, allocateSeed: () => 1, timeoutSec: 60, ...(pf === undefined ? {} : { preflightFormal: pf }) });
    for (const dd of [facts.exportDir, facts.baseDir ?? ""]) if (dd !== "") rmSync(dd, { recursive: true, force: true });
    return facts;
  };
  const pfS = (head: string, st: "pass" | "fail" = "pass"): PreflightFormalSummary => ({ headCommit: head, mode: "lean", status: st, checks: FORMAL_IDS["lean"]!.map((id) => ({ id, status: st === "fail" && id === "X4" ? "fail" : "pass" })), envMissing: [] });
  let fx = await cf(fTip1, pfS(fTip1));
  expect("computeAcceptanceFacts：headCommit === tip → source reused，按缓存原样填，不跑 formal_check",
    fx.formal?.source === "reused" && fx.formal.status === "pass" && fx.formal.headCommit === fTip1 && fx.formal.checks.length === 5 && f.scn.formalCalls.length === 0, JSON.stringify(fx.formal));
  fx = await cf(fTip2, pfS(fTip1));
  expect("computeAcceptanceFacts：PREFLIGHT 之后只有编排器 plan.md 同步提交（docs/orchestrator/）→ 仍按同提交复用，不跑",
    fx.formal?.source === "reused" && f.scn.formalCalls.length === 0 && renderFacts(fx).includes("复用 PREFLIGHT 同提交 " + fTip1.slice(0, 8)), JSON.stringify(fx.formal));
  fx = await cf(fTip1, pfS(fTip1, "fail"));
  expect("computeAcceptanceFacts：复用的缓存是 fail → factsVerdict 推返工项（复用来源）",
    fx.formal?.source === "reused" && fx.formal.status === "fail" && factsVerdict(fx).reworkItems.some((x) => x.includes("formal_check 未通过（复用 PREFLIGHT 同提交实测，--mode lean；失败项 X4")), JSON.stringify(factsVerdict(fx)));
  fx = await cf(fTip2, pfS(G(f.work, ["rev-parse", "develop"]).trim()));
  expect("computeAcceptanceFacts：headCommit 是更早的提交（其后有 formal/ 改动）→ 实跑 1 次 --mode lean，通过",
    fx.formal?.source === "ran" && fx.formal.status === "pass" && fx.formal.code === 0 && f.scn.formalCalls.length === 1 && f.scn.formalCalls[0]!.mode === "lean", JSON.stringify([fx.formal, f.scn.formalCalls]));
  fx = await cf(fTip2);
  expect("computeAcceptanceFacts：没有缓存 → 实跑", fx.formal?.source === "ran" && f.scn.formalCalls.length === 2);

  // T-20261130-regress-speedup：ACCEPTING 复用 PREFLIGHT 同一棵树的 42 项 regress，只补跑 E16x 交叉校验
  {
    const suitesOk = [{ id: "E1", name: "文法真值源", ok: true, detail: "零漂移" }, { id: "E16", name: "规范语料", ok: true, detail: "2795 条" }];
    const prS = (head: string, ok = true): PreflightRegressSummary => ({ headCommit: head, summary: "42 / 42 项通过", suites: suitesOk.map((s) => ({ ...s, ok: s.id === "E16" ? ok : s.ok })) });
    const cr = async (tip: string, pr?: PreflightRegressSummary): Promise<{ facts: AcceptanceFacts; cmds: string[] }> => {
      const before = f.runner.cmds.length;
      const facts = await computeAcceptanceFacts(env, { worktree: f.work, task, baseRef: "develop", tip, allocateSeed: () => 1, timeoutSec: 60, ...(pr === undefined ? {} : { preflightRegress: pr }) });
      for (const dd of [facts.exportDir, facts.baseDir ?? ""]) if (dd !== "") rmSync(dd, { recursive: true, force: true });
      return { facts, cmds: f.runner.cmds.slice(before) };
    };
    let r = await cr(fTip1, prS(fTip1));
    expect("regress 复用：headCommit === tip → 不跑 regress --full --with-cli，只跑 1 次 E16x 交叉校验；分项 = PREFLIGHT 分项 + E16x；事实块注明复用",
      !r.cmds.includes("regress-full-cli") && r.cmds.filter((c) => c === "cross-check").length === 1 && r.facts.regressFull.code === 0 && r.facts.regressFull.reusedFrom === fTip1 &&
      r.facts.regressFull.suites?.map((s) => s.id).join(",") === "E1,E16,E16x" && r.facts.regressFull.summary.includes("复用 PREFLIGHT") && renderFacts(r.facts).includes("复用判据：PREFLIGHT 实测那棵树与待验树之间"),
      JSON.stringify([r.cmds, r.facts.regressFull]));
    r = await cr(fTip2, prS(fTip1));
    expect("regress 复用：PREFLIGHT 之后只有编排器 plan.md 同步提交 → 仍复用", !r.cmds.includes("regress-full-cli") && r.cmds.includes("cross-check") && r.facts.regressFull.reusedFrom === fTip1, JSON.stringify(r.cmds));
    // T-20261130-regress-reuse-docs：判据改为“两棵树的差异全在回归中性路径内”（返工只改文档、对齐基准只带来文档时也复用）
    G(f.work, ["checkout", "-q", "-b", "fx-docs", fTip2]);
    put(f.work, "docs/log/tasks/T-20261121-fff.md", "# 返工只改日志\n");
    put(f.work, "docs/tests/2026-11-21_fff_acceptance.md", "# 报告\n");
    G(f.work, ["add", "-A"]);
    G(f.work, ["commit", "-q", "-m", "docs: 返工只改文档"]);
    const fTip3 = G(f.work, ["rev-parse", "HEAD"]).trim();
    G(f.work, ["checkout", "-q", "fx"]);
    r = await cr(fTip3, prS(fTip1));
    expect("regress 复用：PREFLIGHT 实测之后只改了回归中性文档（docs/log、docs/tests 顶层 .md）→ 仍复用 42 项，只补跑 E16x；事实块写新判据",
      !r.cmds.includes("regress-full-cli") && r.cmds.includes("cross-check") && r.facts.regressFull.reusedFrom === fTip1 && renderFacts(r.facts).includes("其后改动都不在回归输入范围"),
      JSON.stringify(r.cmds) + renderFacts(r.facts).slice(0, 600));
    r = await cr(fTip2, prS(G(f.work, ["rev-parse", "develop"]).trim()));
    expect("regress 复用：headCommit 更早且其后有非编排器改动 → 全量 regress --full --with-cli，不复用", r.cmds.includes("regress-full-cli") && !r.cmds.includes("cross-check") && r.facts.regressFull.reusedFrom === undefined, JSON.stringify(r.cmds));
    r = await cr(fTip1, prS(fTip1, false));
    expect("regress 复用：缓存里有未通过的分项 → 不复用，全量重跑", r.cmds.includes("regress-full-cli") && r.facts.regressFull.reusedFrom === undefined, JSON.stringify(r.cmds));
    r = await cr(fTip1);
    expect("regress 复用：没有缓存 → 全量重跑", r.cmds.includes("regress-full-cli") && !r.cmds.includes("cross-check"), JSON.stringify(r.cmds));
    expect("isPreflightRegressSummary：合法通过；提交号非 40 位 / 分项为空 / 分项未通过都判不合法",
      isPreflightRegressSummary(prS(fTip1)) && !isPreflightRegressSummary({ ...prS(fTip1), headCommit: "abc" }) && !isPreflightRegressSummary({ ...prS(fTip1), suites: [] }) && !isPreflightRegressSummary(prS(fTip1, false)));
  }
  f.scn.formalCheck = [{ code: 0, stdout: "formal_check 结果：全部通过\n", report: null }];
  fx = await cf(fTip2);
  expect("computeAcceptanceFacts：报告缺失（即使退出码 0）→ status fail，notes 记一条说明，factsVerdict 推返工项",
    fx.formal?.source === "ran" && fx.formal.status === "fail" && fx.notes.some((n) => n.includes("formal_check") && n.includes("报告")) && factsVerdict(fx).reworkItems.some((x) => x.includes("formal_check 未通过")), JSON.stringify([fx.formal, fx.notes]));
  f.scn.formalCheck = [{ code: 0, stdout: "", report: "<<raw>>{ not json" }];
  fx = await cf(fTip2);
  expect("computeAcceptanceFacts：报告无法解析 → status fail 并记 note", fx.formal?.status === "fail" && fx.notes.some((n) => n.includes("formal_check") && n.includes("解析")), JSON.stringify([fx.formal, fx.notes]));
  f.scn.formalCheck = [{ code: 1, stdout: "缺工具：lake（已查 PATH 与 ~/.elan/bin）\nformal_check 结果：退出码 1：缺工具 lake\n", report: fcReportOf("lean", [], ["lake"]) }];
  fx = await cf(fTip2);
  const fvx = factsVerdict(fx);
  expect("computeAcceptanceFacts：缺工具退出码 1 → fail，envMissing 取自报告，返工项写“缺工具 lake”，事实块带输出尾部",
    fx.formal?.status === "fail" && fx.formal.code === 1 && JSON.stringify(fx.formal.envMissing) === "[\"lake\"]" && fvx.reworkItems.some((x) => x.includes("formal_check 未通过（导出副本实跑，--mode lean") && x.includes("缺工具 lake")) && renderFacts(fx).includes("已查 PATH 与 ~/.elan/bin"),
    JSON.stringify([fx.formal, fvx]));
  // 未触及 formal/ → skipped（不跑）
  G(f.work, ["checkout", "-q", "develop"]);
  G(f.work, ["checkout", "-q", "-b", "fy"]);
  put(f.work, "lib/y.txt", "y\n");
  G(f.work, ["add", "-A"]);
  G(f.work, ["commit", "-q", "-m", "y"]);
  const n0 = f.scn.formalCalls.length;
  fx = await cf(G(f.work, ["rev-parse", "HEAD"]).trim());
  expect("computeAcceptanceFacts：改动未触及 formal/ 且无同提交缓存 → source skipped、status skip，不跑；无返工项",
    fx.formal?.source === "skipped" && fx.formal.status === "skip" && f.scn.formalCalls.length === n0 && factsVerdict(fx).reworkItems.length === 0 && renderFacts(fx).includes("formal_check（X1–X6）：未跑（改动未触及 formal/ 触发路径）"), JSON.stringify(fx.formal));
  expect("factsVerdict：formal 缺省（旧字面量构造的事实）不推返工项", factsVerdict({ tip: "a", mergeBase: "b", changedFiles: [], exportDir: "x", regressFull: { code: 0, summary: "1/1" }, catalog: { code: 0 }, census: { ran: false }, impact: { ran: false, unexpected: [] }, fuzz: { ran: false }, probes: { ran: false }, notes: [] }).reworkItems.length === 0);

  // T-O5 返工增量只改 formal/ → touchesRetest 为 true（不复用上一轮事实）；只改 docs/ → false
  const dr = join(tmp, "delta_formal");
  mkdirSync(dr, { recursive: true });
  G(dr, ["init", "-q", "-b", "develop"]);
  put(dr, "a.txt", "a\n");
  G(dr, ["add", "-A"]);
  G(dr, ["commit", "-q", "-m", "a"]);
  const p0 = G(dr, ["rev-parse", "HEAD"]).trim();
  put(dr, "formal/JennyCore/Y.lean", "theorem y : True := trivial\n");
  G(dr, ["add", "-A"]);
  G(dr, ["commit", "-q", "-m", "formal"]);
  const p1 = G(dr, ["rev-parse", "HEAD"]).trim();
  put(dr, "docs/notes.md", "n\n");
  G(dr, ["add", "-A"]);
  G(dr, ["commit", "-q", "-m", "docs"]);
  const p2 = G(dr, ["rev-parse", "HEAD"]).trim();
  const d1 = buildDeltaSummary(dr, p0, p1);
  const d2 = buildDeltaSummary(dr, p1, p2);
  expect("T-O5 返工增量只改 formal/ 时 touchesRetest 为 true（不复用上一轮事实）；只改 docs/ 时仍可复用", d1.valid && d1.touchesRetest === true && d2.valid && d2.touchesRetest === false, JSON.stringify([d1, d2]));
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function case13(): Promise<void> {
  console.log("\n[13] 批次开关 skip_regress：纯文档任务主控不跑全量回归；改动触及回归输入时开关失效（T-20261130-skip-regress-switch）");
  // 路径判定：回归（42 项与 E16x）不读的路径才算中性
  const neutral = ["docs/plan/x.md", "docs/handoff/T-1.md", "docs/log/tasks/T-1.md", "docs/orchestrator/batches/B/plan.md", "docs/memo/a.md", "docs/rules/x.md", "docs/design/tools/a.md", "docs/tests/2026-11-30_x_acceptance.md", "MEMORY.md"];
  const inputs = ["compiler/src/a.ts", "lib/x.txt", "library/a.jni", "tools/x.ts", "formal/A.lean", "docs/design/specs/reference/02_type_system.md", "docs/design/memory/draft/k5.md", "docs/ledger/compiler.md", "docs/tests/a.cases", "docs/tests/x_probes/a.jn", "docs/tests/grid.py", "AGENTS.md"];
  expect("isRegressNeutralPath：docs/ 下回归不读的目录与 docs/tests 顶层 .md、MEMORY.md 为中性", neutral.every(isRegressNeutralPath), neutral.filter((p) => !isRegressNeutralPath(p)).join(","));
  expect("isRegressNeutralPath：代码、规范、记忆草案、台账、探针语料与脚本、docs/ 以外的文件都不是中性", inputs.every((p) => !isRegressNeutralPath(p)), inputs.filter(isRegressNeutralPath).join(","));
  // validate：skip_regress 必须是布尔值（defaults 与 override 都查）
  const raw = JSON.parse(batchJson()) as Record<string, unknown>;
  const vBad = validateBatchSpec({ ...raw, defaults: { skip_regress: "yes" } });
  const vOvBad = validateBatchSpec({ ...raw, tasks: [{ id: TA, title: "a", handoff_path: "docs/handoff/" + TA + ".md", step0_required: false, depends_on: [], override: { skip_regress: 1 } }] });
  const vOk = validateBatchSpec({ ...raw, defaults: { skip_regress: true } });
  expect("validate：defaults.skip_regress / override.skip_regress 非布尔值报错；布尔值通过并进 defaults",
    vBad.errors.some((x) => x.includes("skip_regress")) && vOvBad.errors.some((x) => x.includes("skip_regress")) && vOk.errors.length === 0 && vOk.spec?.defaults.skip_regress === true,
    JSON.stringify([vBad.errors, vOvBad.errors, vOk.errors]));

  // (A) 任务级 override 打开、改动全是纯文档：预检只跑 preflight 与 --catalog，验收不跑 regress --full / E16x，事实块交代验收线
  {
    const e = makeEnv();
    put(e.work, BATCH_REL + "/batch.json", batchJson({ tasks: [
      { id: TA, title: "设计文档", handoff_path: "docs/handoff/" + TA + ".md", step0_required: false, depends_on: [], override: { skip_regress: true } },
      { id: TB, title: "第二张", handoff_path: "docs/handoff/" + TB + ".md", step0_required: false, depends_on: [TA] },
    ] }));
    G(e.work, ["add", "-A"]);
    G(e.work, ["commit", "-q", "--no-verify", "-m", "[human] skip_regress"]);
    G(e.work, ["push", "-q", "origin", "develop"]);
    e.scn.docsOnly = new Set([TA]);
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const lg = e.log.join("\n");
    const accPrompt = e.runner.calls.find((c) => c.stage === "ACCEPTING")?.prompt ?? "";
    expect("纯文档 + skip_regress：走到 READY_TO_MERGE，主控只跑了 preflight 与 --catalog，没有 regress / regress --full / E16x",
      ta.state === "READY_TO_MERGE" && e.runner.cmds.includes("preflight") && e.runner.cmds.includes("catalog") &&
      !e.runner.cmds.includes("regress") && !e.runner.cmds.includes("regress-full-cli") && !e.runner.cmds.includes("cross-check"),
      states(ctx) + " | " + e.runner.cmds.join(","));
    expect("运行日志写明跳过与原因（预检与验收事实各一行）",
      new RegExp(TA + "：\\[预检\\] ⏭ regress：按批次开关 skip_regress 跳过（改动 \\d+ 个文件都不在回归输入范围）").test(lg) &&
      new RegExp(TA + "：\\[验收事实\\] ⏭ regress（--full --(?:fast|with-cli)）：按批次开关 skip_regress 跳过").test(lg), lg.slice(-2500));
    expect("事实块与 measurements 写“未跑（批次开关 skip_regress）”，并交代额外测试由验收线自行判断、在报告写明",
      accPrompt.includes("- regress --full --fast：未跑（批次开关 skip_regress") && accPrompt.includes("需要额外测试由验收线自行判断") &&
      (ta.measurements["regress --full --fast"] ?? "").includes("skip_regress") && (ta.measurements["preflight"] ?? "").includes("regress 跳过（skip_regress）"),
      accPrompt.slice(0, 1500) + "\n" + JSON.stringify(ta.measurements));
    const pfStep = (ta.stepLogs ?? []).find((s) => s.stage === "PREFLIGHT");
    expect("步骤记录与状态迁移不再写“全量 regress 全绿”", pfStep !== undefined && pfStep.title === "主控预检（按批次开关跳过回归）" && pfStep.humanNote.includes("跳过全量 regress") &&
      ta.history.some((h) => h.to === "ACCEPTING" && h.note.includes("按批次开关跳过全量 regress")), JSON.stringify(pfStep) + JSON.stringify(ta.history.slice(-3)));
  }

  // (C) 返工只改文档（T-20261130-regress-reuse-docs）：第 2 轮预检复用第 1 轮的 42 项全绿结果，不再全量 regress
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["补一段设计说明"] } }, {}];
    e.scn.queues.STEP0_IMPL = [{}];
    e.scn.queues.IMPLEMENTING = [{}, { before: () => { e.scn.docsOnly = new Set([TA]); } }];
    e.scn.regress = [tableGreen(), tableGreen()];
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const lg = e.log.join("\n");
    const pfSteps = (ta.stepLogs ?? []).filter((s) => s.stage === "PREFLIGHT");
    expect("返工只改 docs/：第 2 轮预检复用上一轮 42 项全绿结果（全程只跑 1 次 regress），复核通过到 READY_TO_MERGE",
      ta.state === "READY_TO_MERGE" && ta.reworkCount === 1 && e.runner.cmds.filter((c) => c === "regress").length === 1 && e.runner.cmds.filter((c) => c === "preflight").length === 2 && e.runner.cmds.filter((c) => c === "catalog").length >= 2,
      states(ctx) + " | " + e.runner.cmds.join(","));
    expect("运行日志、步骤记录与 measurements 写明复用来源与原因",
      new RegExp(TA + "：\\[预检\\] ♻ regress：复用 [0-9a-f]{8} 的全绿结果（其后改动 \\d+ 个文件都不在回归输入范围）").test(lg) &&
      pfSteps.length === 2 && pfSteps[1]!.humanNote.includes("复用上一轮") && (ta.measurements["preflight"] ?? "").includes("复用"),
      lg.slice(-2000) + "\n" + JSON.stringify(pfSteps.map((s) => s.humanNote)) + JSON.stringify(ta.measurements));
  }
  // (C2) 返工改了代码（lib/）：照常全量，第 2 轮预检再跑一次 regress
  {
    const e = makeEnv();
    e.scn.queues.ACCEPTING = [{ receipt: { verdict: "REWORK", rework_items: ["修实现"] } }, {}];
    e.scn.regress = [tableGreen(), tableGreen()];
    const ctx = e.ctx();
    await runBatch(ctx);
    expect("返工改了 lib/：第 2 轮预检照常全量（全程 2 次 regress），不复用", ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && e.runner.cmds.filter((c) => c === "regress").length === 2 && !e.log.some((l) => l.includes("♻ regress")),
      states(ctx) + " | " + e.runner.cmds.join(","));
  }

  // (B) 批次 defaults 打开、但改动触及回归输入（lib/）：开关失效，照常全量，并在日志与事实里写明触及了哪些文件
  {
    const e = makeEnv();
    put(e.work, BATCH_REL + "/batch.json", batchJson({ extra: { defaults: { max_preflight_retries: 2, max_auto_rework: 1, impl_timeout_sec: 60, accept_timeout_sec: 60, skip_regress: true } } }));
    G(e.work, ["add", "-A"]);
    G(e.work, ["commit", "-q", "--no-verify", "-m", "[human] skip_regress defaults"]);
    G(e.work, ["push", "-q", "origin", "develop"]);
    const ctx = e.ctx();
    await runBatch(ctx);
    const ta = ctx.state.tasks[TA]!;
    const lg = e.log.join("\n");
    const accPrompt = e.runner.calls.find((c) => c.stage === "ACCEPTING")?.prompt ?? "";
    expect("skip_regress 打开但改动触及 lib/：照常跑 regress 与 regress --full --with-cli",
      ta.state === "READY_TO_MERGE" && e.runner.cmds.includes("regress") && e.runner.cmds.includes("regress-full-cli"), states(ctx) + " | " + e.runner.cmds.join(","));
    expect("日志与事实块写明开关失效及触及的回归输入文件",
      new RegExp(TA + "：\\[预检\\] ⚠ skip_regress 已打开，但改动触及回归输入（1 个：lib/aaa\\.txt），照常跑全量").test(lg) &&
      accPrompt.includes("skip_regress 已打开，但改动触及回归输入（1 个：lib/aaa.txt），照常跑全量"), lg.slice(-2500) + "\n" + accPrompt.slice(0, 1200));
  }
}

function caseTiming(): void {
  console.log("\n[T] 主控分步耗时的解析与汇总（T-20261130-orch-step-timing）");
  const table = [
    "| # | 项 | 结果 | 耗时 | 摘要 |", "| :-: | :--- | :-: | --: | :--- |",
    "| E16 | 语料 | ✅ | 120.3s | 2795 条 |", "| E18 | 参考执行运行时 | ✅ | 2.4s | 91 passed |",
    "| E36 | 规范语料镜像 | ❌ | 61.0s | 1 失败 |", "| E5 | 小项 | ✅ | 0.2s | ok |",
    "| E16x | 语料交叉校验（--full --with-cli） | ✅ | 598.0s | 差异 0 |",
  ].join("\n");
  expect("slowestRegressSuites：按耗时降序取前 N 项，带项号、项名与秒数", slowestRegressSuites(table, 3) === "E16x 语料交叉校验（--full --with-cli） 598.0s · E16 语料 120.3s · E36 规范语料镜像 61.0s", slowestRegressSuites(table, 3));
  expect("slowestRegressSuites：没有表格行时返回空串", slowestRegressSuites("40 / 40 项通过；总耗时 1.0 秒。\n") === "");
  expect("preflightItemTimes：读 --json 报告 checks[].durationMs，按耗时降序；缺字段的项跳过；非对象返回空串",
    preflightItemTimes({ checks: [{ id: 1, name: "四大真值源零漂移", durationMs: 12300 }, { id: 2, name: "三件套", durationMs: 40 }, { id: 9, name: "formal", durationMs: 95000 }, { id: 3, name: "无计时" }] }) === "9 formal 1m35s · 1 四大真值源零漂移 12s · 2 三件套 0s" &&
    preflightItemTimes(undefined) === "" && preflightItemTimes({ checks: "x" }) === "",
    preflightItemTimes({ checks: [{ id: 1, name: "四大真值源零漂移", durationMs: 12300 }, { id: 2, name: "三件套", durationMs: 40 }, { id: 9, name: "formal", durationMs: 95000 }] }));
  expect("renderTimings：按执行顺序列出各步并给合计；空表返回空串",
    renderTimings([{ label: "preflight", cmd: "a", code: 0, ms: 185000 }, { label: "regress", cmd: "b", code: 0, ms: 241000 }]) === "preflight 3m5s · regress 4m1s；合计 7m6s" && renderTimings([]) === "");
}

// ---------------------------------------------------------------------------
// 14 Wave 2 出口摩擦：fuzz GC 审计缺陷与 claude CLI 超时变量（T-20261202-orch-wave2-friction）
// ---------------------------------------------------------------------------

const REPA: RSide = { verdict: "reproduced", cls: "audit" };

/** fuzz 桩输出：只有 GC 审计缺陷（fuzz.ts 有审计缺陷即退出码 1），可带健全性缺陷与 R5b */
const auditOut = (n: number, m = 0, r5b = 0): CmdItem => ({
  code: 1,
  stdout: "❌ 编译器/运行时 GC 审计缺陷 #1：种子 E0301/x.jn，变异「借用期间改 gc 字段」：GC_AUDIT_EDGE_LOST\n--- 触发源码 ---\nfn trig_audit() {}\n\n" +
    (m > 0 ? "❌ 内存健全性缺陷 #1：种子 E0106/E0106-P9.jn，变异「形参模态 → mut」：[LEAK] buf\n--- 最小化后 ---\nfn take(mut v: Vec<i64>) -> i64 { return v[0] }\n\n" : "") +
    "差分：接受 10（干净 9，未验证 0，健全性缺陷 " + m + "（内存）/ 0（类型））\n" + (r5b > 0 ? "变异后不可达语句变多的变异体 " + r5b + "（R5b，须为 0）。\n" : "") +
    "疑似误拒率 0.0%（0 / 3）；审计缺陷 " + n + "。\n",
});

/** 缺陷清单写入器：健全性缺陷 + 审计缺陷 */
const manifestAudit = (sound: [string, "memory" | "type"][], audits: string[]) => (outDir: string): void => {
  mkdirSync(outDir, { recursive: true });
  const row = (id: string, kind: string) => ({ id, kind, unit: "E0301/x.jn", desc: "d", detail: "x", main: "case.jn", files: [{ name: "case.jn", text: "fn p_" + id + "() {}" }] });
  writeFileSync(join(outDir, "defects.json"), JSON.stringify({ schema: 1, seed: 1, defects: sound.map(([id, k]) => row(id, k)), ...(audits.length > 0 ? { auditDefects: audits.map((id) => row(id, "audit")) } : {}) }));
};

async function case14(): Promise<void> {
  console.log("\n[14] Wave 2 出口摩擦：fuzz GC 审计缺陷事实与基线分流、fuzz_replay --kinds audit、claude CLI 超时变量");
  // (a) 只有审计缺陷、两侧都复现：不报“R5b 未通过”，不列异常项，事实块有审计分流段，走到 READY_TO_MERGE
  const a = agateEnv({ fuzz: [auditOut(1)], fuzzOut: [manifestAudit([], ["audit_defect_1"])], replay: replayBy({ audit_defect_1: REPA }, { audit_defect_1: REPA }) });
  let ctx = a.ctx();
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const pa = accCalls(a)[0]?.prompt ?? "";
  expect("审计 (a) 只有审计缺陷且基线既有：fuzz 行写“GC 审计缺陷 1”，不误报“R5b 未通过”，无异常项，READY_TO_MERGE、0 返工",
    ta.state === "READY_TO_MERGE" && ta.reworkCount === 0 && pa.includes("GC 审计缺陷 1") && !pa.includes("新种子 fuzz 未通过") && !pa.includes("主控实测发现以下异常项"), states(ctx) + " " + pa.slice(0, 1500));
  expect("审计 (a) 审计缺陷单独重放：两侧各 1 次且带 --kinds audit；事实块含“主控基线重放·GC 审计缺陷”、逐条结论与触发程序、查台账口径",
    JSON.stringify(a.scn.replays) === JSON.stringify(["candidate", "base"]) && (a.scn.replayCmds ?? []).every((c) => c.includes("--kinds audit")) &&
    pa.includes("主控基线重放·GC 审计缺陷") && pa.includes("audit_defect_1（GC 审计") && pa.includes("fn p_audit_defect_1") && pa.includes("ledger_seq.ts alloc"), JSON.stringify(a.scn.replayCmds) + " " + pa.slice(0, 1500));
  expect("审计 (a) fuzz 实测摘要带审计缺陷与分流计数", (ta.measurements["fuzz"] ?? "").includes("GC 审计缺陷 1（基线重放：基线既有 1"), JSON.stringify(ta.measurements));
  // (b) 审计缺陷只在待验侧复现：列异常项（非硬红线），验收线可 PASS_WITH_NOTES 不被收单硬底线拦
  const b = agateEnv({ fuzz: [auditOut(1)], fuzzOut: [manifestAudit([], ["audit_defect_1"])], replay: replayBy({ audit_defect_1: REPA }, { audit_defect_1: NOREP }), accept: [{ receipt: { verdict: "PASS_WITH_NOTES", summary: "审计缺陷已核实为并行单基线变化", unexpected_notes: ["审计缺陷已登记"] } }] });
  ctx = b.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pb = accCalls(b)[0]?.prompt ?? "";
  expect("审计 (b) 非基线审计缺陷：列为异常项（不标【硬红线】），验收线核实后 PASS_WITH_NOTES 直接 READY_TO_MERGE",
    ta.state === "READY_TO_MERGE" && pb.includes("新种子 fuzz 存在未确认基线既有的 GC 审计缺陷") && !pb.includes("【硬红线】新种子 fuzz 存在未确认基线既有的 GC") && pb.includes("本单新引入 1 个（audit_defect_1）"), states(ctx) + " " + pb.slice(0, 1500));
  // (c) 健全性缺陷全基线 + 审计缺陷非基线：两次分流互不影响（无健全性硬红线、基线分流计 1、有审计异常项）
  const c = agateEnv({ fuzz: [auditOut(1, 1)], fuzzOut: [manifestAudit([["defect_1", "memory"]], ["audit_defect_1"])], replay: replayBy({ defect_1: REP, audit_defect_1: REPA }, { defect_1: REP, audit_defect_1: NOREP }), accept: [{ receipt: { verdict: "PASS_WITH_NOTES", summary: "已核实", unexpected_notes: ["x"] } }] });
  ctx = c.ctx();
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  const pc = accCalls(c)[0]?.prompt ?? "";
  expect("审计 (c) 健全性全基线 + 审计非基线：重放 4 次、健全性无硬红线（基线分流 1）、审计列异常项，PASS_WITH_NOTES 收单通过",
    (c.scn.replays ?? []).length === 4 && ta.baselineTriageRounds === 1 && ta.state === "READY_TO_MERGE" && !pc.includes("【硬红线】新种子 fuzz 存在未确认基线既有的健全性缺陷") && pc.includes("未确认基线既有的 GC 审计缺陷"), states(ctx) + " " + JSON.stringify(c.scn.replays) + " " + pc.slice(0, 1200));

  // (d) factsVerdict 直测
  const fz = (o: Partial<AcceptanceFacts["fuzz"]>): AcceptanceFacts => ({ tip: "abc", mergeBase: "def", changedFiles: [], exportDir: "x", regressFull: { code: 0, summary: "40/40" }, catalog: { code: 0 }, census: { ran: false }, impact: { ran: false, unexpected: [] }, fuzz: { ran: true, seed: 9, ...o }, probes: { ran: false }, notes: [] });
  const triOf = (outcome: "all_baseline" | "not_all_baseline", kind: string) => ({ outcome, reason: outcome === "all_baseline" ? "" : "x", items: [{ id: kind + "_1", kind, unit: "U", desc: "d", program: "fn q() {}", candidate: "复现", base: outcome === "all_baseline" ? "复现" : "未复现", cls: (outcome === "all_baseline" ? "baseline" : "new") as "baseline" | "new" }] });
  const v1 = factsVerdict(fz({ code: 1, memoryDefects: 0, typeDefects: 0, auditDefects: 1 }));
  const v2 = factsVerdict(fz({ code: 1, memoryDefects: 0, typeDefects: 0, auditDefects: 1, auditTriage: triOf("all_baseline", "audit") }));
  const v3 = factsVerdict(fz({ code: 1, memoryDefects: 1, typeDefects: 0, auditDefects: 1, triage: triOf("not_all_baseline", "memory"), auditTriage: triOf("all_baseline", "audit") }));
  const v4 = factsVerdict(fz({ code: 1, memoryDefects: 0, typeDefects: 0, auditDefects: 1, auditTriage: triOf("all_baseline", "audit"), deadIntroduced: 2 }));
  expect("审计 (d1) factsVerdict：未分流的审计缺陷 → 审计异常项、不进 hardBlockers、不误报 R5b",
    v1.reworkItems.length === 1 && v1.reworkItems[0]!.includes("GC 审计缺陷") && v1.hardBlockers.length === 0 && !v1.reworkItems.some((x) => x.includes("fuzz 未通过")), JSON.stringify(v1));
  expect("审计 (d2) 审计缺陷全基线 → 无异常项", v2.reworkItems.length === 0 && v2.hardBlockers.length === 0, JSON.stringify(v2));
  expect("审计 (d3) 健全性非基线 + 审计全基线 → 健全性硬红线照旧，无审计异常项", v3.hardBlockers.some((x) => x.includes("健全性缺陷")) && !v3.reworkItems.some((x) => x.includes("审计")), JSON.stringify(v3));
  expect("审计 (d4) 审计全基线但 R5b = 2 → R5b 异常项不漏", v4.reworkItems.some((x) => x.includes("R5b") && x.includes("2")), JSON.stringify(v4));

  // (e) triageFuzzDefects 直测：--kinds audit、独立结果文件、条数核对失败关闭
  const tdir = mkdtempSync(join(tmp, "audit_tri_"));
  manifestAudit([["defect_1", "memory"]], ["audit_defect_1"])(tdir);
  const seen: string[] = [];
  const okRunner = { runCommand: async (_cwd: string, cmd: string) => {
    seen.push(cmd);
    const out = /--json '([^']+)'/.exec(cmd)?.[1] ?? "";
    writeFileSync(out, JSON.stringify({ ok: true, results: [{ id: "audit_defect_1", verdict: "reproduced", cls: "audit", outcome: "rejected/audit", detail: "GC_AUDIT" }] }));
    return { code: 0, stdout: "", stderr: "" };
  } } as unknown as Parameters<typeof triageFuzzDefects>[0]["runner"];
  const tr = await triageFuzzDefects({ runner: okRunner, repoRoot: tmp }, { exportDir: tdir, baseDir: tdir, defectsDir: tdir, expected: { memory: 0, type: 0, audit: 1 }, kinds: "audit", timeoutSec: 5 });
  expect("审计 (e1) 审计分流：命令带 --kinds audit、结果写 replay_audit_*.json，两侧复现判基线既有",
    tr.outcome === "all_baseline" && tr.items.length === 1 && tr.items[0]!.kind === "audit" && seen.length === 2 && seen.every((x) => x.includes("--kinds audit") && x.includes("replay_audit_")), JSON.stringify([tr, seen]));
  const tr2 = await triageFuzzDefects({ runner: okRunner, repoRoot: tmp }, { exportDir: tdir, baseDir: tdir, defectsDir: tdir, expected: { memory: 0, type: 0, audit: 2 }, kinds: "audit", timeoutSec: 5 });
  manifestAudit([], [])(tdir);
  const tr3 = await triageFuzzDefects({ runner: okRunner, repoRoot: tmp }, { exportDir: tdir, baseDir: tdir, defectsDir: tdir, expected: { memory: 0, type: 0, audit: 1 }, kinds: "audit", timeoutSec: 5 });
  expect("审计 (e2) 清单审计条数与汇总不符、清单缺 auditDefects 字段：都不重放、失败关闭",
    tr2.outcome === "not_all_baseline" && tr2.reason.includes("不符") && tr3.outcome === "not_all_baseline" && tr3.reason.includes("不符") && seen.length === 2, JSON.stringify([tr2.reason, tr3.reason, seen.length]));
  rmSync(tdir, { recursive: true, force: true });

  // (f) fuzz_replay.ts 真实脚本：桩树验证审计判定口径
  const stub = mkdtempSync(join(tmp, "audit_stub_"));
  const corpusStub = (withAudit: boolean): string => [
    "export function checkerVerdict(u: { files: { text: string }[] }) { const t = u.files.map((f) => f.text).join(\"\\n\"); return { verdict: t.includes(\"REJECT\") ? \"rejected\" : \"accepted\", codes: t.includes(\"REJECT\") ? [\"E0201-x\"] : [], asts: [{ span: { file: \"case.jn\" }, text: t }] }; }",
    "export function isBad(o: { kind: string }) { return o.kind === \"violation\" || o.kind === \"leak\"; }",
    "export function unitOutcome(os: { kind: string }[]) { if (os.some(isBad)) return \"bad\"; return os.length === 0 ? \"unverified\" : \"clean\"; }",
    ...(withAudit ? ["export function isGcAuditViolation(o: { kind: string }) { return o.kind === \"audit\"; }"] : []),
  ].join("\n");
  const runStub = [
    "export const VARIANTS = 2;",
    "export function load(inputs: { ast: { text: string } }[], _b: number, _x?: unknown, o?: { gcAuditMode?: string }) { return { text: inputs.map((i) => i.ast.text).join(\"\\n\"), mode: o?.gcAuditMode ?? \"default\", tests: [] }; }",
    "export function collectDecls() { return { fns: new Map([[\"f\", {}]]) }; }",
    "export function drive(ld: { text: string; mode: string }) { if (ld.text.includes(\"LEAK\")) return { name: \"f\", kind: \"leak\", detail: \"[LEAK] x\" }; if (ld.text.includes(\"AUDIT\") || (ld.text.includes(\"STRESSONLY\") && ld.mode === \"stress\")) return { name: \"f\", kind: \"audit\", detail: \"GC_AUDIT_EDGE_LOST\" }; return { name: \"f\", kind: \"pass\", detail: \"\" }; }",
    "export function runOne() { return { name: \"t\", kind: \"pass\", detail: \"\" }; }",
  ].join("\n");
  put(stub, "full/compiler/src/backend/js/corpus.ts", corpusStub(true));
  put(stub, "full/compiler/src/backend/js/run.ts", runStub);
  put(stub, "old/compiler/src/backend/js/corpus.ts", corpusStub(false));
  put(stub, "old/compiler/src/backend/js/run.ts", runStub);
  const man = join(stub, "defects.json");
  const fileOf = (text: string) => [{ name: "case.jn", text }];
  writeFileSync(man, JSON.stringify({ schema: 1, defects: [{ id: "d_leak", kind: "memory", files: fileOf("LEAK") }], auditDefects: [
    { id: "a_rej", kind: "audit", files: fileOf("REJECT AUDIT") }, { id: "a_acc", kind: "audit", files: fileOf("AUDIT") },
    { id: "a_clean", kind: "audit", files: fileOf("ok") }, { id: "a_bad", kind: "audit", files: fileOf("LEAK AUDIT") }, { id: "a_stress", kind: "audit", files: fileOf("STRESSONLY") },
  ] }));
  type Rep = { ok: boolean; reason?: string; results: { id: string; kind: string; verdict: string; cls: string | null; outcome: string; detail: string }[] };
  const runReplayCli = (tree: string, extra: string[], tag: string): { status: number | null; rep: Rep | null; out: string } => {
    const o = join(stub, "out_" + tag + ".json");
    const r = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", join(stub, tree), "--manifest", man, ...extra, "--json", o], { encoding: "utf8" });
    return { status: r.status, rep: existsSync(o) ? JSON.parse(readFileSync(o, "utf8")) as Rep : null, out: (r.stdout ?? "") + (r.stderr ?? "") };
  };
  const ra = runReplayCli("full", ["--kinds", "audit"], "a");
  const at = (id: string) => ra.rep?.results.find((x) => x.id === id);
  expect("审计 (f1) fuzz_replay --kinds audit：只重放 auditDefects；被拒程序与接受程序出审计违例都复现（cls audit），干净未复现，先出健全性违例未复现，默认档不出 stress 专属违例",
    ra.status === 0 && ra.rep?.ok === true && ra.rep.results.length === 5 && !ra.rep.results.some((x) => x.id === "d_leak") &&
    at("a_rej")?.verdict === "reproduced" && at("a_rej")?.cls === "audit" && at("a_rej")?.outcome === "rejected/audit" && at("a_acc")?.outcome === "accepted/audit" &&
    at("a_clean")?.verdict === "not_reproduced" && at("a_bad")?.verdict === "not_reproduced" && at("a_bad")?.outcome === "accepted/bad" && at("a_stress")?.verdict === "not_reproduced",
    ra.out + JSON.stringify(ra.rep));
  const rs = runReplayCli("full", ["--kinds", "audit", "--gc-audit", "stress"], "s");
  expect("审计 (f2) --gc-audit stress 透传到 load：stress 专属违例复现", rs.status === 0 && rs.rep?.results.find((x) => x.id === "a_stress")?.verdict === "reproduced", rs.out + JSON.stringify(rs.rep));
  const rd = runReplayCli("full", [], "d");
  expect("审计 (f3) 不给 --kinds：只重放 defects（d_leak 复现），与旧口径一致", rd.status === 0 && rd.rep?.results.length === 1 && rd.rep.results[0]!.id === "d_leak" && rd.rep.results[0]!.verdict === "reproduced", rd.out + JSON.stringify(rd.rep));
  const ro = runReplayCli("old", ["--kinds", "audit"], "o");
  const rod = runReplayCli("old", [], "od");
  expect("审计 (f4) 旧树没有 isGcAuditViolation：审计条全部 error（点名缺导出），内存 / 类型条照常判定",
    ro.status === 0 && ro.rep?.ok === true && ro.rep.results.every((x) => x.verdict === "error" && x.detail.includes("isGcAuditViolation")) && rod.status === 0 && rod.rep?.results[0]?.verdict === "reproduced",
    ro.out + JSON.stringify([ro.rep, rod.rep]));
  writeFileSync(man, JSON.stringify({ schema: 1, defects: [], auditDefects: [{ id: "a_x", kind: "memory", files: fileOf("AUDIT") }] }));
  const rbad = runReplayCli("full", ["--kinds", "audit"], "bad");
  const rk = spawnSync(process.execPath, [REPLAY_SCRIPT, "--tree", join(stub, "full"), "--manifest", man, "--kinds", "nope", "--json", join(stub, "k.json")], { encoding: "utf8" });
  expect("审计 (f5) auditDefects 条目 kind 不是 audit：读清单失败、退出码 2；--kinds 非法：退出码 1",
    rbad.status === 2 && rbad.rep?.ok === false && (rbad.rep?.reason ?? "").includes("auditDefects") && rk.status === 1, rbad.out + JSON.stringify(rbad.rep) + " kinds:" + rk.status);
  rmSync(stub, { recursive: true, force: true });

  // (g) claude CLI 子进程 Bash 超时变量
  const g1 = withAgentShellTimeouts("claude", { PATH: "/bin" });
  const g2 = withAgentShellTimeouts("agy", { PATH: "/bin" });
  const g3 = withAgentShellTimeouts("claude", { BASH_DEFAULT_TIMEOUT_MS: "5000" });
  expect("超时 (g1) claude 补 BASH_DEFAULT_TIMEOUT_MS / BASH_MAX_TIMEOUT_MS；agy 不补；已有值不覆盖",
    g1["BASH_DEFAULT_TIMEOUT_MS"] === AGENT_SHELL_TIMEOUTS["BASH_DEFAULT_TIMEOUT_MS"] && g1["BASH_MAX_TIMEOUT_MS"] === AGENT_SHELL_TIMEOUTS["BASH_MAX_TIMEOUT_MS"] && Number(g1["BASH_DEFAULT_TIMEOUT_MS"]) > 120000 &&
    g2["BASH_DEFAULT_TIMEOUT_MS"] === undefined && g3["BASH_DEFAULT_TIMEOUT_MS"] === "5000" && g3["BASH_MAX_TIMEOUT_MS"] === AGENT_SHELL_TIMEOUTS["BASH_MAX_TIMEOUT_MS"], JSON.stringify([g1["BASH_DEFAULT_TIMEOUT_MS"], g2, g3]));
  const e = makeEnv();
  const dir = join(tmp, "bin_envdump");
  mkdirSync(dir, { recursive: true });
  const receipt = JSON.stringify({ verdict: "PASS", commit: null, summary: "env", unexpected_notes: [] });
  for (const name of ["claude", "agy"]) {
    writeFileSync(join(dir, name), "#!/usr/bin/env bash\nenv > \"$FAKE_ENV_\"" + name + "\necho '{\"session_id\":\"s\",\"structured_output\":" + receipt + "}'\n");
    chmodSync(join(dir, name), 0o755);
  }
  const envBase = join(tmp, "envdump_");
  const lr = new LocalRunner({ repoRoot: e.work, worktreesRoot: e.wtRoot, env: { PATH: dir + ":" + process.env["PATH"], FAKE_ENV_: envBase } });
  const base = { cwd: e.work, prompt: "p", schemaPath: "s.json", timeoutSec: 20, tag: { batchId: BATCH, taskId: TA, stage: "ACCEPTING" as TaskState } };
  await lr.runAgent({ ...base, cli: "claude", env: { EXTRA_X: "1" } });
  await lr.runAgent({ ...base, cli: "agy" });
  const ec = existsSync(envBase + "claude") ? readFileSync(envBase + "claude", "utf8") : "";
  const ea = existsSync(envBase + "agy") ? readFileSync(envBase + "agy", "utf8") : "";
  expect("超时 (g2) LocalRunner 真调 fake CLI：claude 子进程环境含 BASH_DEFAULT_TIMEOUT_MS=" + AGENT_SHELL_TIMEOUTS["BASH_DEFAULT_TIMEOUT_MS"] + " 且保留 opts.env；agy 子进程没有",
    ec.includes("BASH_DEFAULT_TIMEOUT_MS=" + AGENT_SHELL_TIMEOUTS["BASH_DEFAULT_TIMEOUT_MS"]) && ec.includes("BASH_MAX_TIMEOUT_MS=") && ec.includes("EXTRA_X=1") && ea !== "" && !ea.includes("BASH_DEFAULT_TIMEOUT_MS="),
    ec.split("\n").filter((l) => l.startsWith("BASH_") || l.startsWith("EXTRA")).join(",") + " | agy:" + ea.split("\n").filter((l) => l.startsWith("BASH_")).join(","));
}

// ---------------------------------------------------------------------------
// 15 Agent 额度上限：自动等待续跑、兜底熔断、全局标记、status（T-20261202-orch-rate-limit-wait）
// ---------------------------------------------------------------------------

async function case15(): Promise<void> {
  console.log("\n[15] Agent 额度上限：自动等待续跑、兜底熔断、全局标记、status");
  const H = 3600_000;
  const states = (c: OrchContext): string => JSON.stringify(Object.fromEntries(Object.entries(c.state.tasks).map(([k, v]) => [k, v.state])));
  const clockEnv = (): { clock: { ms: number }; sleeps: number[]; opts: { now: () => Date; sleep: (ms: number) => Promise<void> } } => {
    const clock = { ms: Date.now() };
    const sleeps: number[] = [];
    return { clock, sleeps, opts: { now: () => new Date(clock.ms), sleep: async (ms: number) => { sleeps.push(ms); clock.ms += ms; } } };
  };
  // (a) 实施线撞限一次（给恢复时间）→ 等到恢复 + 缓冲后续接原会话，走完全程
  const a = makeEnv();
  const ca = clockEnv();
  const resetA = new Date(ca.clock.ms + H).toISOString();
  a.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "You've hit your 5-hour limit · resets 10:20pm (Asia/Tokyo)", resetAt: resetA }, sessionId: "sess-rl" }];
  let ctx = a.ctx(ca.opts);
  await runBatch(ctx);
  let ta = ctx.state.tasks[TA]!;
  const implA = a.runner.calls.filter((x) => x.stage === "IMPLEMENTING" && x.task === TA);
  expect("限额 (a) 撞限一次：等待恢复时间 + 缓冲（1h + 5min）后续跑到 READY_TO_MERGE，不算返工、不进人工决策",
    ta.state === "READY_TO_MERGE" && ta.reworkCount === 0 && ca.sleeps.length === 1 && ca.sleeps[0] === H + RATE_LIMIT_BUFFER_MS && !ta.decisionLog.some((x) => x.title.includes("额度")), states(ctx) + " " + JSON.stringify(ca.sleeps));
  expect("限额 (a) 第二次调用续接原会话（sess-rl）并用续跑提示词",
    implA.length === 2 && implA[1]!.sessionId === "sess-rl" && implA[1]!.prompt === RATE_LIMIT_CONTINUE_PROMPT && implA[0]!.prompt !== RATE_LIMIT_CONTINUE_PROMPT, JSON.stringify(implA.map((x) => [x.sessionId, x.prompt.slice(0, 40)])));
  expect("限额 (a) 发 🟠 额度等待卡、记步骤与问题索引；拿到回执后清掉 rateLimitWait 与全局标记",
    a.notifier.sent.some((m) => m.kind === "rate_limit" && cardText(m.payload).includes("额度上限") && cardText(m.payload).includes("自动续跑")) &&
    (ta.stepLogs ?? []).some((x) => x.title.includes("额度上限，自动等待")) && ta.issues.some((x) => x.kind === "额度上限") &&
    ta.rateLimitWait === undefined && !existsSync(rateLimitMarkerPath(a.work, "agy")), JSON.stringify([a.notifier.sent.map((m) => m.kind), ta.rateLimitWait, existsSync(rateLimitMarkerPath(a.work, "agy"))]));
  // (b) 没有恢复时间 → 按试探间隔等
  const b = makeEnv();
  const cb = clockEnv();
  b.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "RESOURCE_EXHAUSTED: quota exceeded" } }];
  ctx = b.ctx(cb.opts);
  await runBatch(ctx);
  expect("限额 (b) 没有恢复时间：按试探间隔（30 分钟）等待后续跑", ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && cb.sleeps.length === 1 && cb.sleeps[0] === RATE_LIMIT_PROBE_MS, states(ctx) + " " + JSON.stringify(cb.sleeps));
  // (c) 连续撞限超过 4 次 → 熔断（等过 4 次）
  const c = makeEnv();
  const cc = clockEnv();
  let statusDuring = "";
  let ctxC: OrchContext | undefined;
  const rl = (): QueueItem => ({ rateLimit: { message: "You've hit your 5-hour limit", resetAt: new Date(cc.clock.ms + 10 * 60_000).toISOString() } });
  c.scn.queues.IMPLEMENTING = [rl(), rl(), rl(), rl(), rl()];
  ctxC = c.ctx({ ...cc.opts, sleep: async (ms: number) => { if (statusDuring === "" && ctxC !== undefined) statusDuring = formatStatus(ctxC); await cc.opts.sleep(ms); } });
  ctx = ctxC;
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("限额 (c) 同一次调用连续撞限 5 次：等过 4 次后熔断 RUNTIME_ERROR“额度上限（自动等待超限）”，选项 A 为 retry 续跑",
    ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "RUNTIME_ERROR" && (ta.block?.title ?? "").includes("额度上限") && cc.sleeps.length === 4 &&
    c.runner.calls.filter((x) => x.stage === "IMPLEMENTING").length === 5 && ta.block!.options[0]!.label.includes("retry") && ta.rateLimitWait === undefined,
    states(ctx) + " " + JSON.stringify([cc.sleeps.length, ta.block?.title, ta.block?.options?.[0]?.label]));
  expect("限额 (c) 等待期间 status 显示“⏳ 等待额度恢复（agy，至 …，第 1 次）”", statusDuring.includes("⏳ 等待额度恢复（agy，至 ") && statusDuring.includes("第 1 次"), statusDuring);
  // (d) 需要等的时间超过单次上限（如周额度 10 小时）→ 不等，直接熔断
  const dd = makeEnv();
  const cd = clockEnv();
  dd.scn.queues.IMPLEMENTING = [{ rateLimit: { message: "You've hit your weekly limit · resets Dec 9, 3pm (Asia/Tokyo)", resetAt: new Date(cd.clock.ms + 10 * H).toISOString() } }];
  ctx = dd.ctx(cd.opts);
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("限额 (d) 需要等待 10 小时（超过 8 小时上限）：不等待，直接熔断并写明恢复时刻",
    ta.state === "BLOCKED_HUMAN" && cd.sleeps.length === 0 && (ta.block?.background ?? "").includes("超过单次自动等待上限") && (ta.block?.evidence ?? "").includes("恢复时刻"), states(ctx) + " " + JSON.stringify([ta.block?.background, ta.block?.evidence]));
  // (e) 预先存在别的批次写的未到期全局标记 → 先等再调；标记属于别的任务，不清
  const e = makeEnv();
  const ce = clockEnv();
  const mk = rateLimitMarkerPath(e.work, "agy");
  mkdirSync(dirname(mk), { recursive: true });
  writeFileSync(mk, JSON.stringify({ until: new Date(ce.clock.ms + 20 * 60_000).toISOString(), message: "limit", batchId: "B-20261121-other", taskId: "T-20261121-other", at: "x" }));
  let callsAtFirstSleep = -1;
  ctx = e.ctx({ ...ce.opts, sleep: async (ms: number) => { if (callsAtFirstSleep < 0) callsAtFirstSleep = e.runner.calls.filter((x) => x.cli === "agy").length; await ce.opts.sleep(ms); } });
  await runBatch(ctx);
  expect("限额 (e) 全局标记未到期：调用 agy 之前先等 20 分钟，之后正常走完；别的任务写的标记不清",
    ctx.state.tasks[TA]!.state === "READY_TO_MERGE" && ce.sleeps.length === 1 && ce.sleeps[0] === 20 * 60_000 && callsAtFirstSleep === 0 && existsSync(mk), states(ctx) + " " + JSON.stringify([ce.sleeps, callsAtFirstSleep]));
  // (f) 状态缓存重新加载：rateLimitWait 字段保留（后台进程重启后 status 仍能显示）
  const f = makeEnv();
  ctx = f.ctx();
  ctx.state.tasks[TA]!.rateLimitWait = { cli: "claude", until: new Date(Date.now() + H).toISOString(), message: "m", waits: 2 };
  ctx.store.save(ctx.state, new Date().toISOString());
  const re = new Store(f.work, BATCH).load();
  const stF = formatStatus(f.ctx());
  expect("限额 (f) Store 重新加载保留 rateLimitWait；status 显示 claude 等待与次数",
    re?.tasks[TA]?.rateLimitWait?.waits === 2 && stF.includes("⏳ 等待额度恢复（claude，至 ") && stF.includes("第 2 次"), JSON.stringify(re?.tasks[TA]?.rateLimitWait) + stF);
  // (g) 预先存在别的任务写的全局标记，需要等 9 小时（超过默认 8 小时上限）→ 不调用 agy、不 sleep，直接熔断
  const g = makeEnv();
  const cg = clockEnv();
  const mkG = rateLimitMarkerPath(g.work, "agy");
  mkdirSync(dirname(mkG), { recursive: true });
  writeFileSync(mkG, JSON.stringify({ until: new Date(cg.clock.ms + 9 * H).toISOString(), message: "weekly", batchId: "B-20261121-other", taskId: "T-20261121-other", at: "x" }));
  ctx = g.ctx(cg.opts);
  await runBatch(ctx);
  ta = ctx.state.tasks[TA]!;
  expect("限额 (g) 别的任务写的全局标记需等 9 小时（超过 8 小时上限）：不调用 agy、不 sleep，直接熔断 RUNTIME_ERROR 且背景写明“其他批次”",
    ta.state === "BLOCKED_HUMAN" && ta.block?.gate_type === "RUNTIME_ERROR" && g.runner.calls.filter((x) => x.cli === "agy").length === 0 && cg.sleeps.length === 0 && (ta.block?.background ?? "").includes("其他批次"),
    states(ctx) + " " + JSON.stringify([ta.block?.gate_type, ta.block?.background, cg.sleeps, g.runner.calls.length]));
}

async function case16(): Promise<void> {
  console.log("\n[16] 验收降频（E16x --fast / 敏感入口自动升 --with-cli）、R1 模式口径、impact_scan 复用（含 M4）与门禁锁端到端");
  // (a) 常规单：验收跑 --fast（不跑 3115 条 --with-cli），事实块 / measurements / factsVerdict 如实写 --fast（R1）
  const e = makeEnv();
  const ctx = e.ctx();
  await runBatch(ctx);
  const ta = ctx.state.tasks[TA]!;
  const accPromptA = e.runner.calls.find((c) => c.stage === "ACCEPTING")?.prompt ?? "";
  expect("常规单验收自动走 --fast（不跑全量 --with-cli），且事实块与 measurements 如实记 regress --full --fast（R1）",
    ta.state === "READY_TO_MERGE" &&
    e.runner.rawCmds.some((c) => c.includes("--fast")) &&
    !e.runner.rawCmds.some((c) => c.includes("--with-cli")) &&
    accPromptA.includes("- regress --full --fast：") &&
    !accPromptA.includes("- regress --full --with-cli：") &&
    ta.measurements["regress --full --fast"] !== undefined &&
    ta.measurements["regress --full --with-cli"] === undefined,
    JSON.stringify([e.runner.rawCmds, ta.measurements, accPromptA.slice(0, 800)]));

  // (b) 敏感入口改动（compiler/src/state_reset.ts）→ 自动升级 --with-cli；同提交 impact_scan 复用 vs mergeBase 变化退回实跑
  const f = makeEnv();
  G(f.work, ["checkout", "-q", "-b", "eff-branch"]);
  put(f.work, "compiler/src/state_reset.ts", "// reset\n");
  G(f.work, ["add", "-A"]);
  G(f.work, ["commit", "-q", "--no-verify", "-m", "touch state_reset"]);
  const tip1 = G(f.work, ["rev-parse", "HEAD"]).trim();
  const mb1 = G(f.work, ["merge-base", "origin/develop", tip1]).trim();
  const ts: TaskSpec = { id: TA, title: "eff", handoff_path: "docs/handoff/" + TA + ".md", step0_required: false, depends_on: [] };
  const impCache = { headCommit: tip1, mergeBase: mb1, compared: 8112, unexpected: [] as string[], predictSource: "任务日志 impact-predict 代码块" };
  const c0 = f.runner.cmds.length;
  const r0 = f.runner.rawCmds.length;
  const factsReuse = await computeAcceptanceFacts(
    { runner: f.runner, repoRoot: f.work, log: (s) => f.log.push(s) },
    { worktree: f.work, task: ts, baseRef: "origin/develop", tip: tip1, allocateSeed: () => 20269901, preflightImpact: impCache },
  );
  const cmdsReuse = f.runner.cmds.slice(c0);
  const rawReuse = f.runner.rawCmds.slice(r0);
  const renderedWithCli = renderFacts(factsReuse);
  const verdictFastFail = factsVerdict({ ...factsReuse, regressFull: { ...factsReuse.regressFull, code: 1, mode: "fast" } });
  const verdictWithCliFail = factsVerdict({ ...factsReuse, regressFull: { ...factsReuse.regressFull, code: 1, mode: "with-cli" } });
  expect("敏感入口改动自动升级 --with-cli，facts/renderFacts/factsVerdict 模式一致（R1），且同提交 + mergeBase 未变时直接复用 PREFLIGHT impact_scan",
    rawReuse.some((c) => c.includes("--with-cli")) && !cmdsReuse.includes("impact") && factsReuse.impact.ran && factsReuse.impact.compared === 8112 &&
    (factsReuse.impact.predictSource ?? "").includes("复用 PREFLIGHT") &&
    factsReuse.regressFull.mode === "with-cli" && renderedWithCli.includes("- regress --full --with-cli：") &&
    verdictFastFail.hardBlockers.some((x) => x.includes("regress --full --fast 未全绿")) &&
    verdictWithCliFail.hardBlockers.some((x) => x.includes("regress --full --with-cli 未全绿")),
    JSON.stringify([cmdsReuse, rawReuse, factsReuse.regressFull.mode, verdictFastFail.hardBlockers, verdictWithCliFail.hardBlockers]));

  // (c) mergeBase 不同（模拟基准前进）→ 缓存失效，自动退回实跑 impact_scan.ts（失败关闭）
  const c1 = f.runner.cmds.length;
  const factsStale = await computeAcceptanceFacts(
    { runner: f.runner, repoRoot: f.work, log: (s) => f.log.push(s) },
    { worktree: f.work, task: ts, baseRef: "origin/develop", tip: tip1, allocateSeed: () => 20269902, preflightImpact: { ...impCache, mergeBase: "0".repeat(40) } },
  );
  const cmdsStale = f.runner.cmds.slice(c1);
  expect("mergeBase 不一致时拒绝复用旧 impact_scan 缓存，自动退回实跑（失败关闭）",
    cmdsStale.includes("impact") && factsStale.impact.ran,
    JSON.stringify([cmdsStale, factsStale.impact]));

  // (d) R3/M4 锁：mergeBase 未变但 tip1→tip2 间出现非 docs/orchestrator/ 改动 → formalCacheUsable 判不可复用，必须退回实跑 impact_scan.ts
  put(f.work, "lib/extra_m4.txt", "changed after preflight\n");
  G(f.work, ["add", "-A"]);
  G(f.work, ["commit", "-q", "--no-verify", "-m", "non-orch change after preflight"]);
  const tip2 = G(f.work, ["rev-parse", "HEAD"]).trim();
  const c2 = f.runner.cmds.length;
  const factsM4 = await computeAcceptanceFacts(
    { runner: f.runner, repoRoot: f.work, log: (s) => f.log.push(s) },
    { worktree: f.work, task: ts, baseRef: "origin/develop", tip: tip2, allocateSeed: () => 20269903, preflightImpact: impCache },
  );
  const cmdsM4 = f.runner.cmds.slice(c2);
  expect("M4：同 mergeBase 下若 headCommit→tip 有非 docs/orchestrator/ 改动，则禁止复用 impact_scan 缓存并退回实跑",
    cmdsM4.includes("impact") && factsM4.impact.ran && !(factsM4.impact.predictSource ?? "").includes("复用 PREFLIGHT"),
    JSON.stringify([cmdsM4, factsM4.impact]));

  // (e) R3 端到端链路锁：doPreflight 持久化 lastPreflightImpact → doAccepting 自动复用且不再调 impact_scan.ts
  const e2 = makeEnv();
  e2.scn.touchSrc = new Set([TA]);
  e2.scn.pfImpact = () => ({ compared: 8112, unexpected: [], predictedButUnchanged: [] });
  const ctx2 = e2.ctx();
  await runBatch(ctx2);
  const ta2 = ctx2.state.tasks[TA]!;
  const accPrompt2 = e2.runner.calls.find((c) => c.stage === "ACCEPTING")?.prompt ?? "";
  expect("端到端 doPreflight → lastPreflightImpact → doAccepting 复用：零二次 impact_scan 调用且事实块标明复用 PREFLIGHT",
    ta2.state === "READY_TO_MERGE" &&
    ta2.lastPreflightImpact?.compared === 8112 &&
    e2.runner.cmds.filter((c) => c === "impact").length === 0 &&
    accPrompt2.includes("复用 PREFLIGHT"),
    JSON.stringify([ta2.state, ta2.lastPreflightImpact, e2.runner.cmds]));

  // (f) R3 端到端重型门禁锁接管测试：doPreflight 与 doAccepting 都真正走 withHeavyGateLock 并记录错峰等待日志
  const e3 = makeEnv();
  const ctx3 = e3.ctx();
  const lp3 = heavyGateLockPath(e3.work);
  const plantLock = (tag: string): ReturnType<typeof spawn> => {
    const ch = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300)"], { stdio: "ignore" });
    mkdirSync(dirname(lp3), { recursive: true });
    writeFileSync(lp3, JSON.stringify({ pid: ch.pid!, ts: new Date().toISOString(), batch: "B-other", task: tag, phase: "PREFLIGHT", token: tag }));
    return ch;
  };
  let plantedPf = false;
  let plantedAcc = false;
  const sleepers: ReturnType<typeof spawn>[] = [];
  for (let i = 0; i < 30; i += 1) {
    const st = ctx3.state.tasks[TA]!.state;
    if (st === "READY_TO_MERGE" || st === "BLOCKED_HUMAN" || st === "ABORTED") break;
    if (st === "PREFLIGHT" && !plantedPf) { plantedPf = true; sleepers.push(plantLock("T-other-pf")); }
    if (st === "ACCEPTING" && !plantedAcc) { plantedAcc = true; sleepers.push(plantLock("T-other-acc")); }
    await stepTask(ctx3, ctx3.state.tasks[TA]!);
  }
  for (const ch of sleepers) { try { ch.kill(); } catch { /* 已退出 */ } }
  const lg3 = e3.log.join("\n");
  expect("端到端重型门禁锁：doPreflight 与 doAccepting 均经 withHeavyGateLock 排队等待（日志均含错峰排队记录）并正常完成",
    ctx3.state.tasks[TA]!.state === "READY_TO_MERGE" &&
    lg3.includes("[预检] ⏳ 错峰排队等待重型门禁锁（当前持有：B-other / T-other-pf") &&
    lg3.includes("[验收事实] ⏳ 错峰排队等待重型门禁锁（当前持有：B-other / T-other-acc") &&
    !existsSync(lp3),
    ctx3.state.tasks[TA]!.state + "\n" + lg3.split("\n").filter((l) => l.includes("门禁锁")).join("\n"));
}

async function main(): Promise<void> {
  const t0 = Date.now();
  console.log("临时目录：" + tmp);
  case1();
  caseTiming();
  const e2 = await case2();
  void e2;
  await case3();
  await case4();
  await case5();
  await case6();
  await case6b();
  await case6c();
  await case7();
  await case7b();
  await case8();
  await case9();
  await case10();
  await case11();
  await case12();
  await case13();
  await case14();
  await case15();
  await case16();
  console.log("\n" + (failures.length === 0 ? "全部通过" : "有失败") + "：通过 " + passed + " 条断言，失败 " + failures.length + " 条，耗时 " + ((Date.now() - t0) / 1000).toFixed(0) + " 秒");
  for (const f of failures) console.log("  FAIL " + f);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

try {
  await main();
} finally {
  if (process.env["JENNY_ORCH_KEEP"] === "1") console.log("保留临时目录：" + tmp);
  else rmSync(tmp, { recursive: true, force: true });
}

// 这些导入在后续用例组里使用
void [chmodSync, readdirSync, LarkNotifier, fitText, larkSign, parseAgentWebhooks, renderDecisionCard, renderDoneCard, stripCodeAndDiff, parseDecisionDoc, renderDecisionDoc, redact, assertWorkBranch, buildAgentInvocation, buildPushArgs, parseAgentOutput, applyDecision, abortTask, decideTask, retryTask, allocateFuzzSeed, batchSeedRange, AGENT_RECEIPT_SCHEMA, git, runTickets, userCommitDevelop];
