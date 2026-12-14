// ============================================================================
// state_machine —— 8 态状态机驱动、重试与熔断、决策 / 重试 / 终止（设计 §4.2、§5.3、§5.4、§6.1）
//
//   PENDING → PREPARE → [STEP0_IMPL → STEP0_REVIEW] → IMPLEMENTING → PREFLIGHT → ACCEPTING → MERGED（或降级 READY_TO_MERGE）
//   终态 / 挂起：MERGED、ABORTED、BLOCKED_HUMAN（等 decide / retry / abort）
//
// 红线（均由确定性代码执行，不靠提示词）：
//   · 不盲信回执数字：PREFLIGHT 与 ACCEPTING 事实（含唯一一次全量回归：常规单 --full --fast，敏感入口 --full）都由主控实测（gates.ts）
//   · 回执解析失败、CLI 超时、实施线声称完成却没有新提交 → BLOCKED_HUMAN（超时保留 worktree、日志与 sessionId）
//   · 健全性底线：绝不允许带健全性缺陷 PASS；首轮根因清晰可交实施/验收自主返工 1 轮，复核轮仍未清零 → 🔴 熔断
//   · 返工轮次：基础额度（max_auto_rework）内无条件自动返工；超出后由验收线回执 rework_assessment 判定可否自动续返工
//     （仅漏测 / 文档 / 局部修复、非同根因、未达总上限 max_rework_rounds），否则 🔴 REWORK_LIMIT 熔断（decideAutoRework）
//   · PREFLIGHT 退出码 2（impact_scan 超预测）→ 不重试，直接决策门；普通失败最多重试 max_preflight_retries 次
//   · 预检前先零冲突对齐最新基准（有冲突则留到验收前）；验收前再对齐一次（无冲突自动合，有冲突交验收线单独 Merge commit 解完并由主控实测）；验收通过且本地 develop 干净时
//     自动合入本地 develop 并提交 plan.md 关闭任务（只合入与提交本地 develop，绝不推送 develop / master）
//   · 每次状态迁移：先落盘状态缓存（原子写），再同步 plan.md 与外挂详情并随工作分支（或合入后本地 develop）提交
// ============================================================================

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { addedLinesText, allocLedgerIds, applyPlaceholderMap, applyPlaceholderMapToAdded, findLedgerPlaceholders } from "../ledger_seq.ts";
import { ACC_CONTEXT_FILE, acceptanceBranchOf, checkAcceptanceChange, frozenBlueprintForbiddenReason, removeStdDesignContext, removeStdFrozenContext, renderAcceptWriteRules, writeStdDesignContext, writeStdFrozenContext } from "./accept_rules.ts";
import { validateBlueprintFile } from "./context_packer.ts";
import { findForbiddenPaths, git, parseAddedLines, scanSecrets } from "../preflight.ts";
import { FUZZ_SEEDS_REL, Store, allocateFuzzSeed, batchDir, batchSeedsRel, batchDirRel, branchTip, detectPrestartAnomalies, findUnconfirmedPreRunMarkers, isMergedIntoBase, loadBatch, localBaseBranch, orchDir, parsePlanExecStatuses, pidAlive, rebuildBatchState, removeLock, resolveBaseRef, withHeavyGateLock, writeReceiptSchema } from "./store.ts";
import { listRuntimes, readRuntime, type RuntimeRecord } from "./daemon.ts";
import { runPackedModuleCodingLoop, type CompilerRunnerFn, type SessionFactoryFn } from "./compiler_loop.ts";
import { BOT_IDENT, computeAcceptanceFacts, computeStdAcceptanceFacts, factsVerdict, formalMeasurement, listWorktreeDirty, regressModeLabel, renderFacts, renderStdAcceptanceFacts, renderTimings, runPreflightGate, runStdBlueprintGate, runStdPreflightGate, stdFactsVerdict, triageCounts, type GateEnv, type GateTiming } from "./gates.ts";
import { renderDecisionCard, renderDoneCard, renderHandoverCard, renderRateLimitCard, renderStartCard, renderTimeoutWarningCard } from "./notifier_lark.ts";
import { CHECKLIST, GATE_LABEL, STAGE_LABEL, formatDurationMs, formatLocalTime, formatTaskDurationSummary, formatTaskUsageTotals, formatUsageBrief, renderDecisionDoc, summarizeTestLinks, syncPlan, type DecisionDocInput } from "./plan_sync.ts";
import { promptAcceptMergeConflict, promptAcceptWriteFix, promptAccepting, promptImplementing, promptPrestartCheck, promptStdAccepting, promptStdDesigning, promptStep0Impl, promptStep0Review, type PromptCtx } from "./prompts.ts";
import { BatchCostTracker, EndpointSerialQueue, extractBatchAllowedApiHosts } from "./runner_chat.ts";
import { CLAUDE_READONLY_TOOLS, CLAUDE_STEP0_REVIEW_TOOLS } from "./runner_local.ts";
import { appendAcceptanceFrictions, exportBatchCorpus, readTaskAttempts, type CoderMetricsSummary } from "./std_telemetry.ts";
import { startVerifyServer, type VerifyResponse } from "./verify_rpc.ts";
import {
  DEFAULT_STD_DESIGN_TIMEOUT_SEC, DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS, DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS, DEFAULT_STD_PREFIX_TIER,
  DEFAULT_TIMEOUT_GRACE_SEC, RED_GATES, WORK_BRANCH_RE, effectiveBlueprintMode, effectiveDefaults, formatModelSpec, newTaskState, resolveModelEffort, WorkspaceConflict,
  AUTO_REWORK_KINDS, type BlueprintMode, type OptionNextStage, type ReworkAssessment, type WorkflowKind,
  type AgentCli, type AgentReceipt, type AgentTelemetry, type BatchDefaults, type BatchSpec, type BatchState, type DecisionOption, type GateType,
  type LarkCard, type Notifier, type StepLogEntry, type TaskRunState, type TaskSpec, type TaskState, type TokenUsage, type WorkerRunner, type RunAgentResult,
} from "./types.ts";

// ---------------------------------------------------------------------------
// 上下文
// ---------------------------------------------------------------------------

export interface OrchOptions {
  now?: () => Date;
  log?: (s: string) => void;
  /** 状态迁移次数上限：到达后在该次迁移落盘并同步之后停止（模拟编排器中途被中断，单测用；断点续跑从落盘状态继续） */
  maxTransitions?: number;
  /** 不执行 git fetch（离线 / 单测） */
  skipFetch?: boolean;
  /** 状态切换回调（用于同步刷新运行态心跳文件里的 task_id / stage） */
  onStageChange?: (taskId: string, stage: TaskState) => void;
  /** std_factory 测试/定制注入：自定义打包编码对话会话工厂 */
  stdSessionFactory?: SessionFactoryFn;
  /** std_factory 测试/定制注入：自定义编译器执行器 */
  stdCompilerRunner?: CompilerRunnerFn;
  /** std_factory 测试/定制注入：覆盖 compiler/src/jenny.ts 路径 */
  stdJennyScriptPath?: string;
  /** std_factory 测试/定制注入：覆盖自动导出语料输出目录 */
  stdCorpusOutDir?: string;
  /** 额度等待用的睡眠（单测注入；默认 setTimeout） */
  sleep?: (ms: number) => Promise<void>;
}

export interface OrchContext {
  readonly root: string;
  readonly spec: BatchSpec;
  readonly runner: WorkerRunner;
  readonly notifier: Notifier;
  readonly store: Store;
  state: BatchState;
  readonly opts: OrchOptions;
  readonly baseRef: string;
  transitions: number;
  readonly worktreesRoot: string;
  /** std_factory 批次级共享端点串行队列与费用熔断器 */
  readonly stdQueue: EndpointSerialQueue;
  readonly stdCostTracker: BatchCostTracker;
  /** 本轮刚发过 start 卡片的 (taskId, agentId)，避免 1 秒后同角色首步重复发 handover 卡片 */
  justSentStart?: { taskId: string; agentId: string };
}

/** 达到 maxTransitions：不是错误，runBatch 捕获后正常返回 stopped=true */
export class StopSignal extends Error {
  constructor() {
    super("达到 maxTransitions，编排器按测试要求在此停止");
    this.name = "StopSignal";
  }
}

export function createContext(o: { root: string; batchId: string; runner: WorkerRunner; notifier: Notifier; opts?: OrchOptions; worktreesRoot?: string }): OrchContext {
  const opts = o.opts ?? {};
  const { spec, errors } = loadBatch(o.root, o.batchId);
  if (spec === undefined) throw new Error("批次清单无效：\n  " + errors.join("\n  "));
  const store = new Store(o.root, o.batchId);
  const wtRoot = o.worktreesRoot ?? (o.runner as { worktreesRoot?: string }).worktreesRoot ?? "/home/ubuntu/workspace/.worktrees/jenny";
  const now = (opts.now ?? ((): Date => new Date()))().toISOString();
  const ctx: OrchContext = {
    root: o.root, spec, runner: o.runner, notifier: o.notifier, store,
    state: { schema_version: 1, batch_id: spec.batch_id, updated_at: now, tasks: {} },
    opts, baseRef: spec.base_branch, transitions: 0, worktreesRoot: wtRoot,
    stdQueue: new EndpointSerialQueue(),
    stdCostTracker: new BatchCostTracker(spec.defaults.max_batch_cost_usd),
  };
  if (!opts.skipFetch) fetchBase(ctx);
  const loaded = store.load();
  if (loaded !== null) {
    ctx.state = loaded;
    for (const t of spec.tasks) if (ctx.state.tasks[t.id] === undefined) ctx.state.tasks[t.id] = newTaskState(t.id, now);
  } else {
    ctx.state = rebuildBatchState(o.root, spec, ctx.baseRef, wtRoot, now);
    log(ctx, "状态缓存缺失，已从 git 与交接单重建：" + spec.tasks.map((t) => t.id + "=" + ctx.state.tasks[t.id]!.state).join("，"));
    store.save(ctx.state, now);
  }
  writeReceiptSchema(o.root);
  return ctx;
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const nowOf = (ctx: OrchContext): Date => (ctx.opts.now ?? ((): Date => new Date()))();
const iso = (ctx: OrchContext): string => nowOf(ctx).toISOString();
function log(ctx: OrchContext, s: string): void {
  (ctx.opts.log ?? ((): void => undefined))(s);
}
const taskSpec = (ctx: OrchContext, id: string): TaskSpec => ctx.spec.tasks.find((t) => t.id === id)!;
const defaultsOf = (ctx: OrchContext, id: string): BatchDefaults => effectiveDefaults(ctx.spec, taskSpec(ctx, id));
const wtOf = (t: TaskRunState): string => t.worktreePath!;
const headOf = (wt: string): string => git(wt, ["rev-parse", "HEAD"]).out.trim();
const shortOf = (sha: string): string => sha.slice(0, 8);
const logRel = (id: string): string => "docs/log/tasks/" + id + ".md";

/** 当前批次生效的基准引用：开启 auto_merge_develop 时若本地基准领先或等于远端基准，直接取本地基准以承接前序单的本地合入 */
function effectiveBaseRef(ctx: OrchContext): string {
  return resolveBaseRef(ctx.root, ctx.baseRef, ctx.spec.auto_merge_develop);
}

/** 校验主检出是否满足在本地基准分支提交/合并的安全守卫（只动干净的本地基准分支，绝不干扰用户其他分支或未提交改动） */
export function checkLocalBaseGuard(
  root: string,
  baseRef: string,
): { ok: true; local: string } | { ok: false; local: string; reason: string } {
  const local = localBaseBranch(baseRef);
  const head = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out.trim();
  if (head !== local) return { ok: false, local, reason: "主检出不在 " + local + " 上（当前 " + (head === "" ? "游离 HEAD" : head) + "）" };
  for (const p of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "REBASE_HEAD", "rebase-merge", "rebase-apply"]) {
    const gp = git(root, ["rev-parse", "--git-path", p]).out.trim();
    if (gp !== "" && existsSync(isAbsolute(gp) ? gp : join(root, gp))) return { ok: false, local, reason: "主检出有进行中的 git 操作（" + p + "）" };
  }
  if (git(root, ["status", "--porcelain", "--untracked-files=no"]).out.trim() !== "") return { ok: false, local, reason: "主检出有未提交改动" };
  if (baseRef !== local && git(root, ["rev-parse", "--verify", "--quiet", baseRef]).code === 0 &&
      git(root, ["merge-base", "--is-ancestor", baseRef, "HEAD"]).code !== 0) {
    return { ok: false, local, reason: "本地 " + local + " 未包含 " + baseRef + "（先 git pull）" };
  }
  return { ok: true, local };
}

function fetchBase(ctx: OrchContext): void {
  const m = /^([^/]+)\/(.+)$/.exec(ctx.baseRef);
  if (m === null) return;
  if (!git(ctx.root, ["remote"]).out.split("\n").map((s) => s.trim()).includes(m[1]!)) return;
  const r = git(ctx.root, ["fetch", m[1]!, m[2]!]);
  if (r.code !== 0) {
    log(ctx, "git fetch " + ctx.baseRef + " 失败（继续使用本地已有的引用）：" + r.err.trim().split("\n")[0]);
    return;
  }
  // 启用本地自动合入时，若本地基准分支严格落后于远端且主检出干净处于该分支，顺手 ff-only 快进本地基准，避免误判落后
  if (ctx.spec.auto_merge_develop) {
    const local = localBaseBranch(ctx.baseRef);
    const localSha = branchTip(ctx.root, "refs/heads/" + local);
    const remoteSha = branchTip(ctx.root, ctx.baseRef);
    if (localSha !== null && remoteSha !== null && localSha !== remoteSha &&
        git(ctx.root, ["merge-base", "--is-ancestor", localSha, remoteSha]).code === 0) {
      const head = git(ctx.root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out.trim();
      const dirty = git(ctx.root, ["status", "--porcelain", "--untracked-files=no"]).out.trim();
      if (head === local && dirty === "") {
        git(ctx.root, ["merge", "--ff-only", "-q", ctx.baseRef]);
      }
    }
  }
}

const agentFor = (ctx: OrchContext, id: string, state: TaskState): string => {
  const d = defaultsOf(ctx, id);
  if (state === "DESIGNING" || state === "BLUEPRINT_REVIEW") {
    const ts = taskSpec(ctx, id);
    const designCli = ts.design_cli ?? d.design_cli ?? "agy";
    return ts.design_agent_id ?? d.design_agent_id ?? (designCli === "claude" ? "claude-code" : "agy-design");
  }
  if (state === "ACCEPTING" || state === "STEP0_REVIEW" || state === "READY_TO_MERGE") return d.accept_agent_id;
  if (ctx.spec.workflow === "std_factory" && state === "IMPLEMENTING" && d.impl_cli === "openai-chat" && d.impl_agent_id === "agy-code") {
    return "api-code";
  }
  return d.impl_agent_id;
};

function save(ctx: OrchContext, t: TaskRunState): void {
  t.updatedAt = iso(ctx);
  ctx.store.save(ctx.state, t.updatedAt);
}

function markStep(ctx: OrchContext, t: TaskRunState, key: string, o: { commit?: string; note?: string } = {}): void {
  t.steps[key] = { at: iso(ctx), ...(o.commit === undefined ? {} : { commit: o.commit }), ...(o.note === undefined ? {} : { note: o.note }) };
}

function addIssue(ctx: OrchContext, t: TaskRunState, kind: string, text: string): void {
  t.issues.push({ at: iso(ctx), stage: t.state, kind, text });
}

/** 编排器自己发现的流程摩擦（与回执 process_friction 同一收口：t.frictions + 问题索引） */
function addFriction(ctx: OrchContext, t: TaskRunState, text: string): void {
  const full = "【流程摩擦·orchestrator·" + STAGE_LABEL[t.state] + "】" + text;
  t.frictions ??= [];
  if (!t.frictions.includes(full)) { t.frictions.push(full); addIssue(ctx, t, "流程摩擦", full); }
}

/** 在任务 worktree 里提交指定路径（编排器自己写的文档：plan.md、详情、决策单、fuzz 登记、交接单追加段）；没有改动返回 null */
function commitPaths(ctx: OrchContext, t: TaskRunState, agentId: string, subject: string, paths: readonly string[]): string | null {
  const wt = t.worktreePath;
  if (wt === null || !existsSync(wt)) return null;
  const existing = paths.filter((p) => existsSync(join(wt, p)));
  if (existing.length === 0) return null;
  git(wt, ["add", "-A", "--", ...existing]);
  if (git(wt, ["diff", "--cached", "--quiet"]).code === 0) return null;
  const msg = "[" + agentId + "] " + subject + "\n\nAgent: " + agentId + "\nTask: " + t.id + "\nCo-Authored-By: Jenny Orchestrator <orchestrator@jenny.invalid>\n";
  const r = git(wt, [...BOT_IDENT, "commit", "-q", "--no-verify", "-m", msg]);
  if (r.code !== 0) { log(ctx, "提交失败：" + r.err.trim()); return null; }
  const sha = shortOf(headOf(wt));
  t.lastCommit = sha;
  return sha;
}

/** 同步 plan.md 与当前任务的外挂详情，并随工作分支提交（actorId 归属触发本次同步的阶段执行方，默认由调用方传入迁出态 from 的 Agent） */
function syncAndCommit(ctx: OrchContext, t: TaskRunState, why: string, extraPaths: readonly string[] = [], actorId?: string): void {
  if (t.worktreePath === null || !existsSync(t.worktreePath)) return;
  const changed = syncPlan({ root: t.worktreePath, spec: ctx.spec, state: ctx.state, baseRef: effectiveBaseRef(ctx), current: t.id });
  commitPaths(ctx, t, actorId ?? agentFor(ctx, t.id, t.state), "docs(orchestrator): 同步 plan.md（" + why + "）", [...changed, ...extraPaths]);
}

function addStepLog(t: TaskRunState, entry: StepLogEntry): void {
  t.stepLogs ??= [];
  t.stepLogs.push(entry);
}

const emptyUsage = (): TokenUsage => ({
  input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 0,
});

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    thinking_tokens: a.thinking_tokens + b.thinking_tokens,
    cache_read_tokens: a.cache_read_tokens + b.cache_read_tokens,
    cache_creation_tokens: a.cache_creation_tokens + b.cache_creation_tokens,
    total_tokens: a.total_tokens + b.total_tokens,
  };
}

function diffUsage(cur: TokenUsage, prev: TokenUsage | undefined): TokenUsage {
  if (prev === undefined) return { ...cur };
  const d = (c: number, p: number): number => (c >= p ? c - p : c);
  return {
    input_tokens: d(cur.input_tokens, prev.input_tokens),
    output_tokens: d(cur.output_tokens, prev.output_tokens),
    thinking_tokens: d(cur.thinking_tokens, prev.thinking_tokens),
    cache_read_tokens: d(cur.cache_read_tokens, prev.cache_read_tokens),
    cache_creation_tokens: d(cur.cache_creation_tokens, prev.cache_creation_tokens),
    total_tokens: d(cur.total_tokens, prev.total_tokens),
  };
}

/**
 * 按 D209 实测口径对 Native Token 与 USD 做 --conversation / --resume 去重：
 *   · agy：usage.* 为同会话累计值 → 单步增量 = 当前值 - 同 session 上次快照（新会话或回落取当前值）
 *   · claude：usage.* 为单次增量（直接累加）；total_cost_usd 为同会话累计值 → 费用增量 = 当前 usd - 同 session 上次 usd
 */
export function applyTelemetryDelta(
  t: TaskRunState,
  cli: AgentCli,
  sessionId: string | undefined,
  tel: AgentTelemetry | undefined,
): { usageDelta?: TokenUsage; costUsdDelta?: number; turns?: number; model?: string } {
  if (tel === undefined) return {};
  t.sessionSnapshots ??= {};
  t.usageTotals ??= {};
  const key = sessionId !== undefined && sessionId !== "" ? cli + ":" + sessionId : cli + ":_nosess_" + Object.keys(t.sessionSnapshots).length;
  const prev = t.sessionSnapshots[key];

  let usageDelta: TokenUsage | undefined;
  if (tel.usage !== undefined) {
    usageDelta = cli === "agy" ? diffUsage(tel.usage, prev?.usage) : { ...tel.usage };
  }
  let costUsdDelta: number | undefined;
  if (tel.costUsd !== undefined) {
    const prevUsd = prev?.costUsd;
    costUsdDelta = prevUsd !== undefined && tel.costUsd >= prevUsd ? tel.costUsd - prevUsd : tel.costUsd;
  }

  const nextSnapUsage = tel.usage !== undefined
    ? (cli === "agy" ? { ...tel.usage } : addUsage(prev?.usage ?? emptyUsage(), tel.usage))
    : (prev?.usage ?? emptyUsage());
  const nextSnapUsd = tel.costUsd !== undefined ? tel.costUsd : (prev?.costUsd ?? 0);
  t.sessionSnapshots[key] = { cli, usage: nextSnapUsage, costUsd: nextSnapUsd };

  const agg = t.usageTotals[cli] ?? { usage: emptyUsage(), costUsd: 0, calls: 0, turns: 0 };
  if (usageDelta !== undefined) agg.usage = addUsage(agg.usage, usageDelta);
  if (costUsdDelta !== undefined) agg.costUsd += costUsdDelta;
  agg.calls += 1;
  if (tel.numTurns !== undefined) agg.turns += tel.numTurns;
  t.usageTotals[cli] = agg;

  return {
    ...(usageDelta === undefined ? {} : { usageDelta }),
    ...(costUsdDelta === undefined ? {} : { costUsdDelta }),
    ...(tel.numTurns === undefined ? {} : { turns: tel.numTurns }),
    ...(tel.model === undefined ? {} : { model: tel.model }),
  };
}

function transition(ctx: OrchContext, t: TaskRunState, to: TaskState, note: string, extraPaths: readonly string[] = [], actorId?: string): void {
  const from = t.state;
  t.state = to;
  t.history.push({ at: iso(ctx), from, to, note });
  ctx.opts.onStageChange?.(t.id, to);
  save(ctx, t);
  log(ctx, t.id + "：" + from + " → " + to + "（" + note + "）");
  // 提交归属迁出态 `from` 的执行方（刚完成工作并触发本次迁移的 Agent），避免 STEP0_IMPL→STEP0_REVIEW / STEP0_REVIEW→IMPLEMENTING 等跨角色切换时 Agent 身份颠倒
  syncAndCommit(ctx, t, from + " → " + to, extraPaths, actorId ?? agentFor(ctx, t.id, from));
  save(ctx, t);
  ctx.transitions++;
  if (ctx.opts.maxTransitions !== undefined && ctx.transitions >= ctx.opts.maxTransitions) throw new StopSignal();
}

async function notify(ctx: OrchContext, t: TaskRunState, kind: "decision" | "meltdown" | "done" | "start" | "handover" | "watchdog" | "timeout_warn" | "rate_limit", payload: LarkCard, agentId: string): Promise<void> {
  const r = await ctx.notifier.send({ agentId, kind, taskId: t.id, payload });
  if (!r.ok) { log(ctx, "Lark 卡片未送达：" + (r.error ?? "未知原因")); addIssue(ctx, t, "通知失败", r.error ?? "未知原因"); save(ctx, t); }
}

/** 优先返回任务独立 worktree 内的实时 plan.md 路径；无活跃 worktree 时回退仓库相对路径 */
function livePlanPath(batchId: string, tasks: readonly TaskRunState[]): string {
  const relPath = batchDirRel(batchId) + "/plan.md";
  for (const t of tasks) {
    if (t.worktreePath !== null && t.state !== "MERGED" && t.state !== "ABORTED") {
      const p = join(t.worktreePath, relPath);
      if (existsSync(p)) return p;
    }
  }
  return relPath;
}

function handoverStageLabel(t: TaskRunState): string {
  if (t.state === "STEP0_IMPL") return "第 0 步：触点扫描与设计卡";
  if (t.state === "STEP0_REVIEW") return "第 0 步独立核对";
  if (t.state === "IMPLEMENTING") return t.reworkCount > 0 ? "返工修改（第 " + t.reworkCount + " 轮）" : "编码与自检";
  if (t.state === "ACCEPTING") return t.reworkCount > 0 ? "独立返工复核" : "独立验收";
  return STAGE_LABEL[t.state];
}

async function tryPush(ctx: OrchContext, t: TaskRunState): Promise<string | null> {
  if (t.worktreePath === null || t.branch === null || !existsSync(t.worktreePath)) return null;
  try { await ctx.runner.pushWorkBranch(t.worktreePath, t.branch); return null; } catch (e) { return String((e as Error).message); }
}

// ---------------------------------------------------------------------------
// 暂停（BLOCKED_HUMAN）：写决策单 → 迁移 → 推分支 → 发卡片
// ---------------------------------------------------------------------------

interface BlockOpts {
  gate: GateType;
  title: string;
  background: string;
  evidence: string;
  options?: DecisionOption[];
  resume: TaskState;
  note?: string;
  keepPrestartChecks?: boolean;
  /** 可选：挂起目标状态（默认 BLOCKED_HUMAN；std_factory 蓝图确认可设为 BLUEPRINT_REVIEW） */
  targetState?: "BLOCKED_HUMAN" | "BLUEPRINT_REVIEW";
}

function defaultOptions(gate: GateType): DecisionOption[] {
  if (gate === "UNEXPECTED_IMPACT") {
    return [
      { key: "A", label: "A（推荐）：接受这些预测外变化，实施方更新 impact-predict 清单后继续", pros_cons: "改动范围：只改任务日志里的预测清单；优点：不丢已做的实现；代价：需要你确认这些变化是预期内的，错判会把回归带进 develop。", action: "resume" },
      { key: "B", label: "B：退回实施方，改回预测范围之内", pros_cons: "改动范围：实现回退或收窄；优点：保持第 0 步预测与实际一致；代价：可能放弃部分已实现内容。", action: "resume" },
      { key: "C", label: "C：暂停，等你人工处理", pros_cons: "不改变任何内容，任务保持暂停；之后用 decide 或 retry 续跑。", action: "hold" },
    ];
  }
  return [
    { key: "A", label: "A（推荐）：按建议处理后续跑", pros_cons: "编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。", action: "resume" },
    { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。", action: "abort" },
    { key: "C", label: "C：暂停，等你人工处理", pros_cons: "不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。", action: "hold" },
  ];
}

async function block(ctx: OrchContext, t: TaskRunState, o: BlockOpts): Promise<void> {
  const red = RED_GATES.includes(o.gate);
  const question = t.decisionLog.length + 1;
  const prev = t.state;
  const docRoot = t.worktreePath !== null && existsSync(t.worktreePath) ? t.worktreePath : join(orchDir(ctx.root), "pending");
  const decisionPath = batchDirRel(ctx.spec.batch_id) + "/decisions/" + t.id + "_Q" + question + ".md";
  const options = o.options ?? defaultOptions(o.gate);
  const input: DecisionDocInput = {
    batchId: ctx.spec.batch_id, taskId: t.id, title: o.title, question, gate: o.gate, red, state: prev, branch: t.branch, commit: t.lastCommit,
    background: o.background, evidence: o.evidence, options, decisionPath, planPath: batchDirRel(ctx.spec.batch_id) + "/plan.md",
  };
  mkdirSync(dirname(join(docRoot, decisionPath)), { recursive: true });
  const docText = renderDecisionDoc(input);
  writeFileSync(join(docRoot, decisionPath), docText);
  t.block = { gate_type: o.gate, red, title: o.title, background: o.background, evidence: o.evidence, options, resume: o.resume, question, decisionFile: decisionPath, raisedIn: prev, ...(o.keepPrestartChecks === true ? { keepPrestartChecks: true } : {}) };
  t.decisionLog.push({ question, gate_type: o.gate, title: o.title, file: decisionPath, status: "待拍板" });
  addIssue(ctx, t, GATE_LABEL[o.gate], o.title + "：" + o.background.split("\n")[0]!.slice(0, 120));
  const extra = docRoot === t.worktreePath ? [decisionPath] : [];
  try {
    transition(ctx, t, o.targetState ?? "BLOCKED_HUMAN", (o.note ?? o.title) + "；决策单 " + decisionPath, extra);
  } finally {
    // 即使 StopSignal 也要把卡片发出去：暂停是对用户的承诺
  }
  const pushErr = await tryPush(ctx, t);
  if (pushErr !== null) { addIssue(ctx, t, "推送失败", pushErr); save(ctx, t); }
  const card = renderDecisionCard({ docText, docPath: decisionPath, gate: o.gate, red });
  await notify(ctx, t, red ? "meltdown" : "decision", card, agentFor(ctx, t.id, prev));
}

/** transition 可能抛 StopSignal；block 内先完成发卡片再把它抛出去 */
async function blockSafe(ctx: OrchContext, t: TaskRunState, o: BlockOpts): Promise<void> {
  let stop: StopSignal | null = null;
  try { await block(ctx, t, o); } catch (e) { if (e instanceof StopSignal) stop = e; else throw e; }
  if (stop !== null) throw stop;
}

/**
 * 按批次工作流与蓝图模式规范化决策选项的 next_stage：
 * `DESIGNING` / `BLUEPRINT_REVIEW` 是 `std_factory`（`design` 模式）专属蓝图阶段；
 * - 普通 `compiler` 批次里验收线误填 `DESIGNING` / `BLUEPRINT_REVIEW` 时，自动映射为 `STEP0_IMPL`；
 * - `std_factory` 的 `frozen` 模式下严禁进入 `DESIGNING` / `BLUEPRINT_REVIEW`，自动收口为 `HOLD` 交人工修订冻结蓝图。
 */
export function normalizeOptionNextStage(
  workflow: WorkflowKind | undefined,
  stage: OptionNextStage,
  blueprintMode?: BlueprintMode,
): TaskState | "HOLD" | "ABORT" {
  if (stage === "HOLD" || stage === "ABORT") return stage;
  if (workflow !== "std_factory" && (stage === "DESIGNING" || stage === "BLUEPRINT_REVIEW")) {
    return "STEP0_IMPL";
  }
  if (workflow === "std_factory" && blueprintMode === "frozen" && (stage === "DESIGNING" || stage === "BLUEPRINT_REVIEW")) {
    return "HOLD";
  }
  return stage;
}

/**
 * 读取可安全续接的会话 ID：若快照表明该 ID 仅属于其他 CLI（如把 claude 的 reviewSessionId 误传给 agy），
 * 则拒绝跨 CLI 复用并返回 undefined，由目标 CLI 起新会话，避免秒级报 conversation not found。
 */
export function resolveSafeSessionId(
  t: TaskRunState,
  field: SessionField | undefined,
  cli: AgentCli,
): string | undefined {
  if (field === undefined) return undefined;
  const raw = t[field];
  if (raw === undefined || raw === "") return undefined;
  const snaps = t.sessionSnapshots;
  if (snaps === undefined) return raw;
  const ownKey = cli + ":" + raw;
  if (snaps[ownKey] !== undefined) return raw;
  const ownedByOtherCli = Object.values(snaps).some((s) => s.cli !== cli) &&
    Object.keys(snaps).some((k) => k.endsWith(":" + raw) && !k.startsWith(cli + ":"));
  return ownedByOtherCli ? undefined : raw;
}

async function blockFromReceipt(ctx: OrchContext, t: TaskRunState, r: AgentReceipt, resume: TaskState): Promise<void> {
  const g = r.human_gate!;
  // 同时返回 NEED_HUMAN 与 rework_items / step0_notes（例如第 0 步核对既要用户裁定规范、又列了返工清单）时，
  // 必须把返工条目与补充保留进 pendingNotes，否则拍板退回 STEP0_IMPL / IMPLEMENTING 后实施线看不到这些条目。
  const carried = [
    ...(r.rework_items ?? []),
    ...(r.step0_notes ?? []).map((n) => "口径答复/补充：" + n),
  ];
  for (const item of carried) {
    if (!t.pendingNotes.includes(item)) t.pendingNotes.push(item);
  }
  const bpMode = effectiveBlueprintMode(ctx.spec, taskSpec(ctx, t.id));
  await blockSafe(ctx, t, {
    gate: g.gate_type, title: r.summary.slice(0, 60), background: g.background, evidence: g.evidence, resume,
    options: g.options.map((x) => {
      if (x.next_stage !== undefined) {
        const mapped = normalizeOptionNextStage(ctx.spec.workflow, x.next_stage, bpMode);
        if (mapped === "HOLD") return { key: x.key, label: x.label, pros_cons: x.pros_cons, action: "hold" as const };
        if (mapped === "ABORT") return { key: x.key, label: x.label, pros_cons: x.pros_cons, action: "abort" as const };
        return { key: x.key, label: x.label, pros_cons: x.pros_cons, action: "resume" as const, resume: mapped };
      }
      return { key: x.key, label: x.label, pros_cons: x.pros_cons, action: /暂停|hold/i.test(x.label) ? "hold" as const : "resume" as const };
    }),
    note: "Agent 上报 NEED_HUMAN（" + g.gate_type + "）",
  });
}

// ---------------------------------------------------------------------------
// 调用 Agent
// ---------------------------------------------------------------------------

type SessionField = "implSessionId" | "reviewSessionId" | "acceptSessionId";

interface CallAgentOutcome {
  receipt: AgentReceipt;
  agentMs: number;
  usageDelta?: TokenUsage;
  costUsdDelta?: number;
  turns?: number;
  modelUsed?: string;
  effortUsed?: string;
}

// ---------------------------------------------------------------------------
// 额度上限等待（T-20261202-orch-rate-limit-wait）
// ---------------------------------------------------------------------------

/** 有 resetAt 时在恢复时刻后再等的缓冲；没有恢复时间时的试探间隔 */
export const RATE_LIMIT_BUFFER_MS = 5 * 60_000;
export const RATE_LIMIT_PROBE_MS = 30 * 60_000;
export const DEFAULT_RATE_LIMIT_MAX_WAITS = 4;
export const DEFAULT_RATE_LIMIT_MAX_WAIT_SEC = 8 * 3600;

export const RATE_LIMIT_CONTINUE_PROMPT = "额度已恢复，请继续完成上一条消息交给你的任务；如果还没开始，就按上一条消息从头执行。完成后照原要求只输出一个 JSON 回执对象。";

interface RateLimitMarker { until: string; message: string; batchId: string; taskId: string; at: string }

export function rateLimitMarkerPath(root: string, cli: string): string {
  return join(orchDir(root), "rate_limit", cli + ".json");
}

function readRateLimitMarker(root: string, cli: string): RateLimitMarker | null {
  const p = rateLimitMarkerPath(root, cli);
  if (!existsSync(p)) return null;
  try {
    const m = JSON.parse(readFileSync(p, "utf8")) as Partial<RateLimitMarker>;
    return typeof m.until === "string" && Number.isFinite(Date.parse(m.until)) ? { until: m.until, message: String(m.message ?? ""), batchId: String(m.batchId ?? ""), taskId: String(m.taskId ?? ""), at: String(m.at ?? "") } : null;
  } catch { return null; }
}

/** 只清本单写的、且已到期的标记（别的单写的更晚标记留着） */
function clearRateLimitMarker(ctx: OrchContext, cli: string, taskId: string): void {
  const m = readRateLimitMarker(ctx.root, cli);
  if (m === null) return;
  if (m.taskId === taskId && Date.parse(m.until) <= nowOf(ctx).getTime()) rmSync(rateLimitMarkerPath(ctx.root, cli), { force: true });
}

const sleepOf = (ctx: OrchContext): ((ms: number) => Promise<void>) => ctx.opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

function rateLimitLimits(ctx: OrchContext, taskId: string): { maxWaits: number; maxWaitMs: number } {
  const d = defaultsOf(ctx, taskId);
  return { maxWaits: d.rate_limit_max_waits ?? DEFAULT_RATE_LIMIT_MAX_WAITS, maxWaitMs: (d.rate_limit_max_wait_sec ?? DEFAULT_RATE_LIMIT_MAX_WAIT_SEC) * 1000 };
}

async function blockRateLimit(ctx: OrchContext, t: TaskRunState, o: { cli: string; resume: TaskState; why: string; message: string; until: string; waits: number; rawLogPath?: string }): Promise<void> {
  delete t.rateLimitWait;
  await blockSafe(ctx, t, {
    gate: "RUNTIME_ERROR",
    title: o.cli + " 额度上限（自动等待超限）",
    resume: o.resume,
    background: "阶段 " + t.state + " 里 " + o.cli + " 撞上额度上限（" + o.message + "），" + o.why + "。worktree、日志与会话都已保留，到恢复时间后 retry 即可续接原会话。",
    evidence: "恢复时刻 " + formatLocalTime(o.until) + "；已自动等待 " + (o.waits - 1) + " 次" + (o.rawLogPath === undefined ? "" : "；日志：" + o.rawLogPath) + "；上限可按批次调整（defaults.rate_limit_max_waits / rate_limit_max_wait_sec）。",
    options: [
      { key: "A", label: "A（推荐）：到恢复时间后 retry 续跑", pros_cons: "续接原会话，不丢上下文；retry 时若额度仍未恢复，编排器会接着自动等待。", action: "hold" },
      { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，现场保留。", action: "abort" },
    ],
    note: o.cli + " 额度上限，自动等待超限",
  });
}

async function sleepUntil(ctx: OrchContext, until: string): Promise<void> {
  const ms = Date.parse(until) - nowOf(ctx).getTime();
  if (ms > 0) await sleepOf(ctx)(ms);
}

/** 调用前：全局标记未到期就先等；需要等的时长超过上限则熔断，返回 false */
async function waitGlobalRateLimit(ctx: OrchContext, t: TaskRunState, cli: string, agent: string, resume: TaskState): Promise<boolean> {
  const m = readRateLimitMarker(ctx.root, cli);
  if (m === null) return true;
  const ms = Date.parse(m.until) - nowOf(ctx).getTime();
  if (ms <= 0) return true;
  const lim = rateLimitLimits(ctx, t.id);
  if (ms > lim.maxWaitMs) {
    await blockRateLimit(ctx, t, { cli, resume, why: "其他批次 / 上一次运行已标记额度未恢复，需要等待 " + formatDurationMs(ms) + "，超过单次自动等待上限 " + formatDurationMs(lim.maxWaitMs), message: m.message, until: m.until, waits: 1 });
    return false;
  }
  t.rateLimitWait = { cli, until: m.until, message: m.message, waits: t.rateLimitWait?.waits ?? 0 };
  save(ctx, t);
  log(ctx, t.id + "：" + cli + " 额度标记未到期（" + (m.batchId === ctx.spec.batch_id && m.taskId === t.id ? "本单上次撞限" : "由 " + m.batchId + " / " + m.taskId + " 撞限") + "），先等到 " + formatLocalTime(m.until) + " 再调用 " + agent);
  await sleepUntil(ctx, m.until);
  return true;
}

/** 撞限后：记录、写全局标记、通知并等待；超出兜底上限熔断，返回 false */
async function waitAfterRateLimit(ctx: OrchContext, t: TaskRunState, o: { cli: string; agent: string; resume: TaskState; info: { message: string; resetAt?: string }; waits: number; rawLogPath: string }): Promise<boolean> {
  const nowMs = nowOf(ctx).getTime();
  const lim = rateLimitLimits(ctx, t.id);
  const untilMs = o.info.resetAt !== undefined && Number.isFinite(Date.parse(o.info.resetAt)) ? Math.max(Date.parse(o.info.resetAt), nowMs) + RATE_LIMIT_BUFFER_MS : nowMs + RATE_LIMIT_PROBE_MS;
  const until = new Date(untilMs).toISOString();
  if (o.waits > lim.maxWaits) {
    await blockRateLimit(ctx, t, { cli: o.cli, resume: o.resume, why: "同一次调用已连续撞限 " + o.waits + " 次，超过自动等待上限 " + lim.maxWaits + " 次", message: o.info.message, until, waits: o.waits, rawLogPath: o.rawLogPath });
    return false;
  }
  if (untilMs - nowMs > lim.maxWaitMs) {
    await blockRateLimit(ctx, t, { cli: o.cli, resume: o.resume, why: "需要等待 " + formatDurationMs(untilMs - nowMs) + "，超过单次自动等待上限 " + formatDurationMs(lim.maxWaitMs) + "（如周额度）", message: o.info.message, until, waits: o.waits, rawLogPath: o.rawLogPath });
    return false;
  }
  const marker: RateLimitMarker = { until, message: o.info.message, batchId: ctx.spec.batch_id, taskId: t.id, at: iso(ctx) };
  const prev = readRateLimitMarker(ctx.root, o.cli);
  if (prev === null || Date.parse(prev.until) < untilMs) {
    mkdirSync(dirname(rateLimitMarkerPath(ctx.root, o.cli)), { recursive: true });
    writeFileSync(rateLimitMarkerPath(ctx.root, o.cli), JSON.stringify(marker, null, 2) + "\n");
  }
  t.rateLimitWait = { cli: o.cli, until, message: o.info.message, waits: o.waits };
  addStepLog(t, {
    at: iso(ctx), stage: t.state, title: STAGE_LABEL[t.state] + "（额度上限，自动等待）", actor: o.agent, agentMs: 0, testMs: 0,
    humanNote: o.cli + " 撞上额度上限（" + o.info.message + "），不算返工、不熔断；等到 " + formatLocalTime(until) + " 后续接原会话（第 " + o.waits + " 次等待，上限 " + lim.maxWaits + " 次）。",
    links: [],
  });
  addIssue(ctx, t, "额度上限", o.cli + " 撞上额度上限（" + o.info.message + "），自动等待至 " + formatLocalTime(until) + "（第 " + o.waits + " 次）");
  save(ctx, t);
  log(ctx, t.id + "：" + o.cli + " 撞上额度上限（" + o.info.message + "），等待至 " + formatLocalTime(until) + " 后续跑（第 " + o.waits + " 次）");
  await notify(ctx, t, "rate_limit", renderRateLimitCard({
    taskId: t.id, stageLabel: handoverStageLabel(t), agentSummary: o.agent, message: o.info.message,
    untilText: formatLocalTime(until), waits: o.waits, maxWaits: lim.maxWaits, planPath: livePlanPath(ctx.spec.batch_id, [t]),
  }), o.agent);
  await sleepUntil(ctx, until);
  return true;
}

async function callAgent(
  ctx: OrchContext, t: TaskRunState,
  o: { cli: AgentCli; agentId?: string; cwd: string; prompt: string; timeoutSec: number; field?: SessionField; resume: TaskState; model?: string; effort?: string; allowedTools?: string; addDirs?: readonly string[]; skipHandover?: boolean; env?: Record<string, string> },
): Promise<CallAgentOutcome | null> {
  const schemaPath = writeReceiptSchema(ctx.root);
  const sessionId = resolveSafeSessionId(t, o.field, o.cli);
  const d = defaultsOf(ctx, t.id);
  const incomingAgent = o.agentId ?? (o.cli === "claude" ? d.accept_agent_id : d.impl_agent_id);
  const skipHandover = o.skipHandover === true || (ctx.justSentStart !== undefined && ctx.justSentStart.taskId === t.id && ctx.justSentStart.agentId === incomingAgent);
  if (o.skipHandover !== true) ctx.justSentStart = undefined;
  if (!skipHandover) {
    const modelStr = formatModelSpec(o.model, o.effort);
    const agentSummary = modelStr === undefined ? incomingAgent : incomingAgent + "（" + modelStr + "）";
    const goal = t.pendingNotes.length > 0 ? t.pendingNotes[0]!.split("\n")[0]! : taskSpec(ctx, t.id).title;
    await notify(ctx, t, "handover", renderHandoverCard({
      taskId: t.id,
      stageLabel: handoverStageLabel(t),
      agentSummary,
      goal,
      planPath: livePlanPath(ctx.spec.batch_id, [t]),
    }), incomingAgent);
  }
  const graceSec = d.timeout_grace_sec ?? DEFAULT_TIMEOUT_GRACE_SEC;
  const modelStrForWarn = formatModelSpec(o.model, o.effort);
  const agentSummaryForWarn = modelStrForWarn === undefined ? incomingAgent : incomingAgent + "（" + modelStrForWarn + "）";
  // 额度上限：别的批次 / 上一次运行已标记未恢复 → 先等（T-20261202-orch-rate-limit-wait）
  if (!(await waitGlobalRateLimit(ctx, t, o.cli, incomingAgent, o.resume))) return null;
  let prompt = o.prompt;
  let sid = sessionId;
  let waits = 0;
  let agentMs = 0;
  let res: RunAgentResult;
  let delta: ReturnType<typeof applyTelemetryDelta>;
  for (;;) {
    const t0 = nowOf(ctx).getTime();
    res = await ctx.runner.runAgent({
      cli: o.cli, cwd: o.cwd, prompt, schemaPath, timeoutSec: o.timeoutSec,
      timeoutGraceSec: graceSec,
      onSoftTimeout: async ({ elapsedSec, graceSec: gSec, pid }) => {
        log(ctx, t.id + "：" + incomingAgent + " 已运行 " + formatDurationMs(elapsedSec * 1000) + " 达到超时阈值，已发超时预警卡并宽限 " + formatDurationMs(gSec * 1000) + " 等你决定是否熔断");
        await notify(ctx, t, "timeout_warn", renderTimeoutWarningCard({
          batchId: ctx.spec.batch_id,
          taskId: t.id,
          stageLabel: handoverStageLabel(t),
          agentSummary: agentSummaryForWarn,
          elapsedText: formatDurationMs(elapsedSec * 1000),
          graceText: formatDurationMs(gSec * 1000),
          ...(pid === undefined ? {} : { pid }),
          planPath: livePlanPath(ctx.spec.batch_id, [t]),
        }), incomingAgent);
      },
      ...(sid === undefined ? {} : { sessionId: sid }),
      ...(o.model === undefined ? {} : { model: o.model }),
      ...(o.effort === undefined ? {} : { effort: o.effort }),
      ...(o.allowedTools === undefined ? {} : { allowedTools: o.allowedTools }),
      ...(o.addDirs === undefined || o.addDirs.length === 0 ? {} : { addDirs: o.addDirs }),
      ...(o.env === undefined ? {} : { env: o.env }),
      tag: { batchId: ctx.spec.batch_id, taskId: t.id, stage: t.state },
    });
    const callMs = Math.max(0, nowOf(ctx).getTime() - t0);
    agentMs += callMs;
    t.agentMsTotal = (t.agentMsTotal ?? 0) + callMs;
    delta = applyTelemetryDelta(t, o.cli, res.sessionId ?? sid, res.telemetry);
    if (o.field !== undefined && res.sessionId !== undefined) t[o.field] = res.sessionId;
    save(ctx, t);
    if (res.rateLimit === undefined || res.receipt !== undefined || res.timedOut === true) break;
    // 撞额度上限：不算返工、不进人工决策，等到恢复后续接原会话（超出兜底上限才熔断）
    waits++;
    const cont = await waitAfterRateLimit(ctx, t, { cli: o.cli, agent: incomingAgent, resume: o.resume, info: res.rateLimit, waits, rawLogPath: res.rawLogPath });
    if (!cont) return null;
    sid = res.sessionId ?? sid;
    prompt = sid === undefined ? o.prompt : RATE_LIMIT_CONTINUE_PROMPT;
  }
  if (t.rateLimitWait !== undefined) {
    delete t.rateLimitWait;
    clearRateLimitMarker(ctx, o.cli, t.id);
    save(ctx, t);
  }
  const resolved = resolveModelEffort(o.cli, o.model, o.effort);
  const modelUsed = delta.model !== undefined ? delta.model : o.model;
  const effortUsed = resolved.effort;
  if (res.timedOut === true) {
    const byUser = res.timedOutByUser === true;
    const graceNote = !byUser && graceSec > 0 ? "（含宽限 " + formatDurationMs(graceSec * 1000) + " 无操作）" : "";
    addStepLog(t, {
      at: iso(ctx), stage: t.state, title: STAGE_LABEL[t.state] + (byUser ? "（人工熔断）" : "（超时）"), actor: incomingAgent,
      ...(modelUsed === undefined ? {} : { model: modelUsed }),
      ...(effortUsed === undefined ? {} : { effort: effortUsed }),
      agentMs, testMs: 0,
      humanNote: byUser
        ? "收到你的 timeout --kill 指令，已终止 " + o.cli + " 并保留现场。"
        : o.cli + " 超过 " + o.timeoutSec + " 秒" + graceNote + "仍未返回，已自动终止并保留现场等待决策。",
      links: [],
      ...(delta.usageDelta === undefined ? {} : { usageDelta: delta.usageDelta }),
      ...(delta.turns === undefined ? {} : { turns: delta.turns }),
      ...(delta.costUsdDelta === undefined ? {} : { costUsdDelta: delta.costUsdDelta }),
    });
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR",
      title: byUser ? o.cli + " 已按人工指令熔断" : o.cli + " 调用超时（" + o.timeoutSec + " 秒" + graceNote + "）",
      resume: o.resume,
      background: byUser
        ? "阶段 " + t.state + " 里你执行了 timeout --kill，已立即终止 " + o.cli + " 子进程。worktree、原始日志与会话都已保留。"
        : "阶段 " + t.state + " 里 " + o.cli + " 超过 " + o.timeoutSec + " 秒" + graceNote + "仍未返回，已终止子进程。worktree、原始日志与会话都已保留，没有重来。",
      evidence: "日志：" + res.rawLogPath + "；sessionId：" + (res.sessionId ?? "（未取到）") + "；超时可按单放宽（TaskSpec.override.impl_timeout_sec / timeout_grace_sec）。",
      options: [
        { key: "A", label: "A（推荐）：用原 sessionId 续跑（retry）", pros_cons: "不丢上下文，从保留的现场继续；如体量确实大，先放宽该任务的 impl_timeout_sec。", action: "resume" },
        { key: "B", label: "B：人工接管该 worktree 后再 retry", pros_cons: "你先 cd 进 worktree 看现场；处理完 retry 续跑。", action: "hold" },
        { key: "C", label: "C：终止本单", pros_cons: "任务置为终止，现场保留。", action: "abort" },
      ],
      note: byUser ? o.cli + " 人工熔断，现场保留" : o.cli + " 超时，现场保留",
    });
    return null;
  }
  if (res.receipt === undefined) {
    addStepLog(t, {
      at: iso(ctx), stage: t.state, title: STAGE_LABEL[t.state] + "（回执非法）", actor: incomingAgent,
      ...(modelUsed === undefined ? {} : { model: modelUsed }),
      ...(effortUsed === undefined ? {} : { effort: effortUsed }),
      agentMs, testMs: 0, humanNote: o.cli + " 返回结果未能解析为合法回执（" + (res.error ?? "未知") + "），暂停等待决策。", links: [],
      ...(delta.usageDelta === undefined ? {} : { usageDelta: delta.usageDelta }),
      ...(delta.turns === undefined ? {} : { turns: delta.turns }),
      ...(delta.costUsdDelta === undefined ? {} : { costUsdDelta: delta.costUsdDelta }),
    });
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR", title: o.cli + " 回执无法解析", resume: o.resume,
      background: "阶段 " + t.state + " 里 " + o.cli + " 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。",
      evidence: "原因：" + (res.error ?? "未知") + "；退出码 " + res.code + "；日志：" + res.rawLogPath,
      note: o.cli + " 回执非法",
    });
    return null;
  }
  // 流程摩擦：统一在这里收口进 t.frictions 与问题索引，不再混入业务告知项 t.unexpected
  for (const f of res.receipt.process_friction ?? []) {
    const text = "【流程摩擦·" + incomingAgent + "·" + STAGE_LABEL[t.state] + "】" + f;
    t.frictions ??= [];
    if (!t.frictions.includes(text)) { t.frictions.push(text); addIssue(ctx, t, "流程摩擦", text); }
  }
  if ((res.receipt.process_friction ?? []).length > 0) save(ctx, t);
  return {
    receipt: res.receipt,
    agentMs,
    ...(delta.usageDelta === undefined ? {} : { usageDelta: delta.usageDelta }),
    ...(delta.costUsdDelta === undefined ? {} : { costUsdDelta: delta.costUsdDelta }),
    ...(delta.turns === undefined ? {} : { turns: delta.turns }),
    ...(modelUsed === undefined ? {} : { modelUsed }),
    ...(effortUsed === undefined ? {} : { effortUsed }),
  };
}

const ORCH_SYNC_SUBJ_RE = /^\[[^\]]+\]\s+docs\(orchestrator\):/;

/** 记录进入当前实施阶段时的首次基线 HEAD（同一阶段因超时/决策续跑时不覆盖） */
function ensureStageStartHead(ctx: OrchContext, t: TaskRunState, wt: string): void {
  if (t.stageStartStage !== t.state || t.stageStartHead === undefined) {
    t.stageStartHead = headOf(wt);
    t.stageStartStage = t.state;
    save(ctx, t);
  }
}

function clearStageStartHead(t: TaskRunState): void {
  delete t.stageStartHead;
  delete t.stageStartStage;
}

/** 实施线声称完成时必须真的有新提交：不盲信回执；若同一阶段上一轮（如超时前）已提交真实产出且工作树干净，不误触发二次熔断 */
async function requireNewCommit(ctx: OrchContext, t: TaskRunState, before: string, resume: TaskState, onMissing?: () => void): Promise<string | null> {
  const wt = wtOf(t);
  const after = headOf(wt);
  if (after !== before) return shortOf(after);
  if (t.stageStartHead !== undefined && t.stageStartStage === t.state && t.stageStartHead !== after) {
    const dirty = git(wt, ["status", "--porcelain"]).out.trim();
    if (dirty === "") {
      const logOut = git(wt, ["log", "--no-merges", "--format=%H%x1d%s", t.stageStartHead + ".." + after]).out.trim();
      for (const line of logOut.split("\n")) {
        const idx = line.indexOf("\x1d");
        if (idx < 0) continue;
        const sha = line.slice(0, idx).trim();
        const subj = line.slice(idx + 1).trim();
        if (sha !== "" && !ORCH_SYNC_SUBJ_RE.test(subj)) return shortOf(sha);
      }
    }
  }
  onMissing?.();
  await blockSafe(ctx, t, {
    gate: "RUNTIME_ERROR", title: "实施线声称完成，但没有产生新提交", resume,
    background: "阶段 " + t.state + " 里 " + defaultsOf(ctx, t.id).impl_agent_id + " 返回了回执，但 " + t.branch + " 上没有新提交。",
    evidence: "HEAD 仍为 " + shortOf(after) + "；工作树改动：" + (git(wt, ["status", "--porcelain"]).out.trim() || "无"),
    note: "回执与 git 事实不符",
  });
  return null;
}

// ---------------------------------------------------------------------------
// 交接单与验收产出
// ---------------------------------------------------------------------------

const dateOf = (ctx: OrchContext): string => iso(ctx).slice(0, 10);

function appendToHandoff(wt: string, handoffRel: string, text: string): void {
  const p = join(wt, handoffRel);
  const cur = existsSync(p) ? readFileSync(p, "utf8") : "";
  writeFileSync(p, cur.replace(/\s+$/, "") + "\n\n" + text.replace(/\s+$/, "") + "\n");
}

const countHeads = (text: string, re: RegExp): number => [...text.matchAll(re)].length;
const CONCLUSION_RE = /^##[ \t]+(验收结论|复核结论)/gm;

/** 交接单里没有新的结论节时，由主控按回执补一节固定格式的结论（tickets.ts 与编排器据此读取状态） */
function ensureConclusion(ctx: OrchContext, t: TaskRunState, handoffRel: string, before: number, o: { word: string; basis: string }): boolean {
  const wt = wtOf(t);
  const cur = existsSync(join(wt, handoffRel)) ? readFileSync(join(wt, handoffRel), "utf8") : "";
  if (countHeads(cur, CONCLUSION_RE) > before) return false;
  const accept = defaultsOf(ctx, t.id).accept_agent_id;
  appendToHandoff(wt, handoffRel, "---\n\n## " + (t.reworkCount > 0 || before > 0 ? "复核结论" : "验收结论") + "\n\n- **结论：** " + o.word + "\n- **Agent 和时间：** " + accept + "，" + dateOf(ctx) + "（由编排器按回执补写）\n- **依据：** " + o.basis);
  return true;
}

export { proposalStatusOnlyViolation } from "./accept_rules.ts";

// ---------------------------------------------------------------------------
// 验收 worktree（T-20261126-orch-acceptance-self-commit）：验收线在 orch/<TaskID>-acc 上自己提交，编排器收单时按 accept_rules 复查后 ff-only 进任务分支
// ---------------------------------------------------------------------------

const TEXT_REPLACE_EXT_RE = /\.(md|jn|jni|ts|mjs|js|json|txt)$/i;
const accPathOf = (wt: string): string => wt + "-acc";

/** 只为验收子进程启用仓库钩子（tools/githooks），不改用户 git 配置；清掉继承来的 JENNY_SKIP_HOOKS */
function acceptHookEnv(accPath: string): Record<string, string> {
  return { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: join(accPath, "tools", "githooks"), JENNY_SKIP_HOOKS: "" };
}

function removeAcceptWorktree(ctx: OrchContext, path: string, branch: string): void {
  if (existsSync(path)) {
    const rm = git(ctx.root, ["worktree", "remove", "--force", path]);
    if (rm.code !== 0) rmSync(path, { recursive: true, force: true });
  }
  git(ctx.root, ["worktree", "prune"]);
  git(ctx.root, ["branch", "-D", branch]);
}

/** 建验收 worktree，或按 t.accRun 复用（中断恢复）。发现残留 acc 分支（没有 accRun 记录）时失败关闭进 BLOCKED_HUMAN，返回 null */
async function prepareAcceptWorktree(
  ctx: OrchContext,
  t: TaskRunState,
  tip: string,
  mergeOpt?: { target: string; conflictFiles: string[] },
): Promise<NonNullable<TaskRunState["accRun"]> | null> {
  const wt = wtOf(t);
  const branch = acceptanceBranchOf(t.id);
  const path = accPathOf(wt);
  const hasBranch = git(ctx.root, ["rev-parse", "--verify", "--quiet", "refs/heads/" + branch]).code === 0;
  let run = t.accRun;
  if (run !== undefined && !hasBranch) { run = undefined; t.accRun = undefined; }
  if (run === undefined && hasBranch) {
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR", title: "发现残留验收分支 " + branch, resume: "ACCEPTING",
      background: "进入验收时发现本地已有 " + branch + "，但状态缓存里没有对应的验收记录（accRun），不知道它的起点与来历。为免覆盖他人产出，已停下，分支与 worktree 原样保留。",
      evidence: "分支尖：" + git(ctx.root, ["rev-parse", "--short=8", "refs/heads/" + branch]).out.trim() + "；worktree：" + path,
      options: [
        { key: "A", label: "A（推荐）：人工确认后删除残留分支再 retry", pros_cons: "确认 " + branch + " 没有要保留的产出后执行 git worktree remove --force " + path + " 与 git branch -D " + branch + "，再 retry 重新验收。", action: "hold" },
        { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，现场保留。", action: "abort" },
      ],
      note: "残留验收分支",
    });
    return null;
  }
  if (run === undefined) {
    if (existsSync(path)) removeAcceptWorktree(ctx, path, branch);
    const r = git(ctx.root, ["worktree", "add", "-b", branch, path, tip]);
    if (r.code !== 0) throw new Error("建验收 worktree 失败：" + r.err.trim());
    run = {
      tip, branch, path, retried: false,
      ...(mergeOpt === undefined ? {} : { mergeTarget: mergeOpt.target, mergeConflictFiles: mergeOpt.conflictFiles }),
    };
  } else if (!existsSync(path)) {
    git(ctx.root, ["worktree", "prune"]);
    const r = git(ctx.root, ["worktree", "add", path, branch]);
    if (r.code !== 0) throw new Error("按 " + branch + " 重建验收 worktree 失败：" + r.err.trim());
  }
  const nm = join(ctx.root, "compiler", "node_modules");
  if (existsSync(nm) && existsSync(join(run.path, "compiler")) && !existsSync(join(run.path, "compiler", "node_modules"))) {
    try { symlinkSync(nm, join(run.path, "compiler", "node_modules"), "dir"); } catch { /* 并发或权限：忽略 */ }
  }
  const cp = git(run.path, ["rev-parse", "--git-path", ACC_CONTEXT_FILE]).out.trim();
  if (cp !== "") {
    writeFileSync(
      isAbsolute(cp) ? cp : join(run.path, cp),
      JSON.stringify({
        task: t.id,
        handoff: taskSpec(ctx, t.id).handoff_path,
        tip: run.tip,
        ...(run.mergeTarget === undefined ? {} : { mergeTarget: run.mergeTarget }),
      }, null, 2) + "\n",
    );
  }
  t.accRun = run;
  save(ctx, t);
  return run;
}

interface AcceptInspection {
  readonly problems: string[];
  readonly changed: string[];
  readonly commits: number;
  readonly head: string;
}

/** 验收前合并解冲突的收单检查：要求存在单独一笔以 mergeTarget 为第二亲本的 Merge commit、工作树干净、无禁改路径与密钥 */
export function inspectAcceptanceMerge(
  root: string,
  run: { tip: string; branch: string; path: string; mergeTarget: string },
  o: { acceptAgentId: string },
): AcceptInspection {
  const problems: string[] = [];
  const short = (s: string): string => s.slice(0, 8);
  const dirty = existsSync(run.path) ? git(run.path, ["status", "--porcelain", "--untracked-files=all"]).out.split("\n").filter((l) => l.trim() !== "") : [];
  if (dirty.length > 0) problems.push("验收 worktree 有未提交改动（请提交或清理）：" + dirty.slice(0, 10).map((l) => l.slice(3)).join("、") + (dirty.length > 10 ? " 等 " + dirty.length + " 个" : ""));
  if (existsSync(run.path)) {
    const cur = git(run.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out.trim();
    if (cur !== run.branch) problems.push("验收 worktree 当前不在 " + run.branch + " 上（当前 " + (cur === "" ? "游离 HEAD" : cur) + "），请切回该分支");
    const mh = git(run.path, ["rev-parse", "--git-path", "MERGE_HEAD"]).out.trim();
    if (mh !== "" && existsSync(isAbsolute(mh) ? mh : join(run.path, mh))) problems.push("验收 worktree 仍处于未完成的合并状态（存在 MERGE_HEAD），请解决冲突后 git commit");
  }
  const head = git(root, ["rev-parse", "refs/heads/" + run.branch]).out.trim();
  if (head === "") return { problems: [...problems, "找不到验收分支 " + run.branch], changed: [], commits: 0, head };
  if (git(root, ["merge-base", "--is-ancestor", run.tip, head]).code !== 0) {
    problems.push(run.branch + " 不是验收起点 " + short(run.tip) + " 的后代（不许 rebase / reset 改写历史）");
    return { problems, changed: [], commits: 0, head };
  }
  if (git(root, ["merge-base", "--is-ancestor", run.mergeTarget, head]).code !== 0) {
    problems.push(run.branch + " 尚未合入目标基准 " + short(run.mergeTarget) + "（请执行 git merge --no-ff " + run.mergeTarget + " 并提交）");
  }
  const firstParent = git(root, ["rev-list", "--first-parent", run.tip + ".." + head]).out.split("\n").filter((s) => s.trim() !== "");
  if (firstParent.length === 0) problems.push(run.branch + " 上没有产生合并提交");
  const merges = git(root, ["rev-list", "--first-parent", "--merges", run.tip + ".." + head]).out.split("\n").filter((s) => s.trim() !== "");
  if (merges.length === 0) {
    problems.push("解冲突必须以单独一笔 Merge commit 提交（不能用普通提交绕过合并历史）");
  } else {
    const mSha = merges[merges.length - 1]!;
    const parents = git(root, ["rev-list", "--parents", "-n", "1", mSha]).out.trim().split(/\s+/).slice(1);
    if (!parents.includes(run.mergeTarget)) {
      problems.push("合并提交 " + short(mSha) + " 的第二亲本不是授权基准 " + short(run.mergeTarget));
    }
  }
  for (const sha of firstParent) {
    const subj = git(root, ["show", "-s", "--format=%s", sha]).out.trim();
    const isMerge = merges.includes(sha);
    const okSubj = subj.startsWith("[" + o.acceptAgentId + "]") || (isMerge && subj.startsWith("Merge "));
    if (!okSubj) problems.push("提交 " + short(sha) + " 的主题须以 [" + o.acceptAgentId + "] 或 Merge 开头");
  }
  const diffFromBase = git(root, ["diff", "--name-only", "--no-renames", run.mergeTarget, head]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const diffFromTip = git(root, ["diff", "--name-only", "--no-renames", run.tip, head]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const tipSet = new Set(diffFromTip);
  const touched = diffFromBase.filter((f) => tipSet.has(f));
  for (const [f, why] of findForbiddenPaths(touched)) problems.push("禁止提交：" + f + "（" + why + "）");
  if (touched.length > 0) {
    const diffText = git(root, ["diff", "--unified=0", "--no-color", "--no-renames", run.mergeTarget, head, "--", ...touched]).out;
    for (const h of scanSecrets(parseAddedLines(diffText))) problems.push("疑似密钥：" + h);
  }
  return { problems, changed: touched, commits: firstParent.length, head };
}

/** 收单检查：未提交改动、历史（后代 / 无合并 / 主题前缀）、内容（每个改动走 checkAcceptanceChange）；解过冲突且通过时另核验收报告含解冲突清单 */
export function inspectAcceptance(
  root: string,
  run: { tip: string; branch: string; path: string },
  o: { acceptAgentId: string; handoffRel: string; requireConflictSection?: boolean },
): AcceptInspection {
  const problems: string[] = [];
  const short = (s: string): string => s.slice(0, 8);
  const dirty = existsSync(run.path) ? git(run.path, ["status", "--porcelain", "--untracked-files=all"]).out.split("\n").filter((l) => l.trim() !== "") : [];
  if (dirty.length > 0) problems.push("验收 worktree 有未提交改动（请提交或删除；运行缓存已被 .gitignore 忽略）：" + dirty.slice(0, 10).map((l) => l.slice(3)).join("、") + (dirty.length > 10 ? " 等 " + dirty.length + " 个" : ""));
  if (existsSync(run.path)) {
    const cur = git(run.path, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out.trim();
    if (cur !== run.branch) problems.push("验收 worktree 当前不在 " + run.branch + " 上（当前 " + (cur === "" ? "游离 HEAD" : cur) + "），请切回该分支");
  }
  const head = git(root, ["rev-parse", "refs/heads/" + run.branch]).out.trim();
  if (head === "") return { problems: [...problems, "找不到验收分支 " + run.branch], changed: [], commits: 0, head };
  if (git(root, ["merge-base", "--is-ancestor", run.tip, head]).code !== 0) {
    problems.push(run.branch + " 不是验收起点 " + short(run.tip) + " 的后代（不许 rebase / reset / commit --amend 改写历史）：请回到起点之上重新追加提交");
    return { problems, changed: [], commits: 0, head };
  }
  const merges = git(root, ["rev-list", "--merges", run.tip + ".." + head]).out.split("\n").filter((s) => s.trim() !== "");
  if (merges.length > 0) problems.push(run.branch + " 含合并提交 " + merges.map(short).join("、") + "（不许合并别的分支，改为在起点之上追加普通提交）");
  const subjects = git(root, ["log", "--format=%h%x09%s", run.tip + ".." + head]).out.split("\n").filter((s) => s.trim() !== "");
  for (const line of subjects) {
    const [h, s] = line.split("\t");
    if (!(s ?? "").startsWith("[" + o.acceptAgentId + "]")) problems.push("提交 " + h + " 的主题没有以 [" + o.acceptAgentId + "] 开头");
  }
  const raw = git(root, ["diff", "--name-status", "-z", "--no-renames", run.tip, head]).out.split("\0").filter((s) => s !== "");
  const changed: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const status = raw[i]!;
    const path = raw[i + 1]!;
    changed.push(path);
    const show = (rev: string): string | null => { const r = git(root, ["cat-file", "-p", rev + ":" + path]); return r.code === 0 ? r.out : null; };
    const why = checkAcceptanceChange(path, show(run.tip), status.startsWith("D") ? null : show(head), { handoffRel: o.handoffRel });
    if (why !== null) problems.push(path + "：" + why);
  }
  if (o.requireConflictSection === true) {
    const reports = changed.filter((f) => f.startsWith("docs/tests/") && f.endsWith(".md"));
    const hasSection = reports.some((f) => {
      const r = git(root, ["cat-file", "-p", head + ":" + f]);
      return r.code === 0 && /合并解冲突/.test(r.out);
    });
    if (!hasSection) problems.push("本轮验收前已合并解冲突，但验收报告缺少“## 合并解冲突清单”章节，请补记各冲突文件的取舍依据");
  }
  return { problems, changed, commits: subjects.length, head };
}

/**
 * 把验收分支并入任务分支：任务分支仍在起点上 → ff-only；任务分支自起点以来只多了编排器自己的记录提交（docs/orchestrator/ 下的 plan.md、决策单等，
 * 发生在越界熔断或超时后 retry 的情形）→ 若 acc 含合并提交则 merge --no-ff，否则按原样 cherry-pick；其他情况返回错误。
 */
function landAcceptance(ctx: OrchContext, t: TaskRunState, run: { tip: string; branch: string }, head: string): string | null {
  const wt = wtOf(t);
  // 幂等：上次已并入（并入后、清理前中断，或领号失败后 retry）
  if (git(wt, ["merge-base", "--is-ancestor", head, "HEAD"]).code === 0) return null;
  const extra = git(wt, ["rev-list", run.tip + "..HEAD"]).out.split("\n").filter((s) => s.trim() !== "");
  if (extra.length === 0) {
    const ff = git(wt, ["merge", "--ff-only", head]);
    return ff.code === 0 ? null : "任务分支 ff-only 到 " + run.branch + " 失败：" + (ff.err || ff.out).trim().split("\n")[0];
  }
  const touched = git(wt, ["diff", "--name-only", "--no-renames", run.tip, "HEAD"]).out.split("\n").filter((s) => s.trim() !== "");
  if (!touched.every((f) => f.startsWith("docs/orchestrator/"))) return "任务分支自验收起点以来有编排器记录之外的新提交（" + touched.filter((f) => !f.startsWith("docs/orchestrator/")).slice(0, 5).join("、") + "），不能自动并入 " + run.branch;
  const hasMerge = git(wt, ["rev-list", "--merges", run.tip + ".." + head]).out.trim() !== "";
  if (hasMerge) {
    const mg = git(wt, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "--no-edit", "-m", "Merge " + run.branch + " into " + t.branch, head]);
    if (mg.code !== 0) { git(wt, ["merge", "--abort"]); return "并入 " + run.branch + " 的合并提交失败：" + (mg.err || mg.out).trim().split("\n")[0]; }
    return null;
  }
  const cp = git(wt, [...BOT_IDENT, "cherry-pick", "--allow-empty", run.tip + ".." + head]);
  if (cp.code !== 0) { git(wt, ["cherry-pick", "--abort"]); return "按原样重放 " + run.branch + " 的提交失败：" + (cp.err || cp.out).trim().split("\n")[0]; }
  return null;
}

// ---------------------------------------------------------------------------
// 各状态的处理
// ---------------------------------------------------------------------------

export type StepOutcome = "continue" | "merged" | "stop";

function promptCtx(ctx: OrchContext, t: TaskRunState, agentId: string, notes: readonly string[]): PromptCtx {
  const ts = taskSpec(ctx, t.id);
  return { batchId: ctx.spec.batch_id, task: ts, handoffPath: ts.handoff_path, logPath: logRel(t.id), branch: t.branch ?? "orch/" + t.id, baseRef: effectiveBaseRef(ctx), agentId, notes };
}

async function doPending(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const ts = taskSpec(ctx, t.id);
  fetchBase(ctx);
  const effBase = effectiveBaseRef(ctx);
  for (const dep of ts.depends_on) {
    const ds = ctx.state.tasks[dep]!;
    if (ds.state === "MERGED") continue;
    if (ds.state === "ABORTED") { log(ctx, t.id + "：依赖的 " + dep + " 已终止，保持排队"); return "stop"; }
    if (isMergedIntoBase(ctx.root, dep, ctx.baseRef, taskSpec(ctx, dep).handoff_path, ctx.spec.auto_merge_develop)) continue;
    log(ctx, t.id + "：等待依赖 " + dep + " 进入 " + effBase);
    return "stop";
  }
  if (git(ctx.root, ["cat-file", "-e", effBase + ":" + ts.handoff_path]).code !== 0) {
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR", title: "交接单不在 " + effBase + " 里", resume: "PENDING",
      background: "任务 " + t.id + " 的交接单 " + ts.handoff_path + " 在 " + effBase + " 上找不到。V1 要求先由验收线起草交接单、用户确认并合入 develop，再启动编排。",
      evidence: "git cat-file -e " + effBase + ":" + ts.handoff_path + " 失败。", note: "交接单缺失",
    });
    return "stop";
  }
  // 一级预检：先看 plan.md 的显式三态“执行状态”字段（待开工 / 实施中 / 已完成）
  const planPath = join(batchDir(ctx.root, ctx.spec.batch_id), "plan.md");
  const planStatus = existsSync(planPath) ? parsePlanExecStatuses(readFileSync(planPath, "utf8")).get(t.id) : undefined;
  if (planStatus === "已完成" && t.prestartApproved !== true) {
    transition(ctx, t, "MERGED", "plan.md 执行状态为“已完成”，跳过开工");
    return "merged";
  }
  // 开跑前确认：以基准上的交接单为准，标记没消除就停下；拍板续跑后重新检查，不因拍板放行
  const unconfirmed = findUnconfirmedPreRunMarkers(git(ctx.root, ["show", effBase + ":" + ts.handoff_path]).out);
  if (unconfirmed.length > 0) {
    await blockSafe(ctx, t, {
      gate: "SPEC_RULING", title: "交接单有开跑前待用户确认项", resume: "PENDING", keepPrestartChecks: true,
      background: "任务 " + t.id + " 的交接单 " + ts.handoff_path + "（" + effBase + "）里还有开跑前待用户确认的标记。请先拍板，在交接单移除注释标记或把对应项勾选为 [x]、结论写进“## 用户已定”，并提交到 " + effBase + "。",
      evidence: unconfirmed.join("\n"),
      options: [
        { key: "A", label: "A（推荐）：确认结果已写进交接单并进入基准，续跑", pros_cons: "编排器回到 PENDING 重新检查交接单；标记仍在时会再次停下。", action: "resume" },
        { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，不建分支与 worktree。", action: "abort" },
        { key: "C", label: "C：暂停，等你人工处理", pros_cons: "不改变任何内容，任务保持暂停；处理完用 retry 续跑。", action: "hold" },
      ],
      note: "开跑前确认未记录",
    });
    return "stop";
  }
  // 二级预检：脚本快速分支/提交检查（0 Token）；仅当存在疑点且未经用户拍板放行时，交给只读 Agent 智能体检
  if (t.prestartApproved !== true) {
    const anomalies = detectPrestartAnomalies(ctx.root, t.id, effBase, ts.handoff_path, ctx.spec.batch_id);
    if (anomalies.length > 0) {
      const d = defaultsOf(ctx, t.id);
      const call = await callAgent(ctx, t, {
        cli: d.accept_cli, agentId: d.accept_agent_id, cwd: ctx.root,
        prompt: promptPrestartCheck(promptCtx(ctx, t, d.accept_agent_id, []), { planStatus: planStatus ?? "未标注", anomalies }),
        timeoutSec: Math.min(d.accept_timeout_sec, 180), resume: "PENDING",
        allowedTools: CLAUDE_READONLY_TOOLS, skipHandover: true,
        ...(d.accept_model === undefined ? {} : { model: d.accept_model }),
        ...(d.accept_effort === undefined ? {} : { effort: d.accept_effort }),
      });
      if (call === null) return "stop";
      const r = call.receipt;
      if (r.verdict === "PASS" || r.verdict === "PASS_WITH_NOTES") {
        addStepLog(t, {
          at: iso(ctx), stage: "PENDING", title: "开工预检智能体检（放行）", actor: d.accept_agent_id,
          ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
          ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
          agentMs: call.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary, links: [],
          ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
          ...(call.turns === undefined ? {} : { turns: call.turns }),
          ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
        });
        t.prestartApproved = true;
      } else if (r.verdict === "NEED_HUMAN" && r.human_gate !== undefined) {
        addStepLog(t, {
          at: iso(ctx), stage: "PENDING", title: "开工预检智能体检（待用户裁定）", actor: d.accept_agent_id,
          ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
          ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
          agentMs: call.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary, links: [],
          ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
          ...(call.turns === undefined ? {} : { turns: call.turns }),
          ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
        });
        await blockFromReceipt(ctx, t, r, "PENDING");
        return "stop";
      } else {
        addStepLog(t, {
          at: iso(ctx), stage: "PENDING", title: "开工预检智能体检（未放行）", actor: d.accept_agent_id,
          ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
          ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
          agentMs: call.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary, links: [],
          ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
          ...(call.turns === undefined ? {} : { turns: call.turns }),
          ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
        });
        await blockSafe(ctx, t, {
          gate: "RUNTIME_ERROR", title: "开工预检智能体检未放行（" + r.verdict + "）", resume: "PENDING",
          background: r.human_note ?? r.summary,
          evidence: anomalies.join("\n"),
          options: [
            { key: "A", label: "A：确认无碍，强行开工", pros_cons: "跳过本次开工预检，继续进入 PREPARE。", action: "resume" },
            { key: "B", label: "B：暂停人工处理", pros_cons: "先人工核对分支与提交，保留现场。", action: "hold" },
            { key: "C", label: "C：终止本单", pros_cons: "不再执行本单。", action: "abort" },
          ],
          note: "开工预检未通过",
        });
        return "stop";
      }
    }
  }
  markStep(ctx, t, "handoff", { note: "交接单已在 " + effBase });
  transition(ctx, t, "PREPARE", "依赖已进入 " + effBase + "，交接单就位");
  return "continue";
}

/**
 * PENDING / PREPARE 阶段挂起时还没有任务 worktree，决策单落在 .orchestrator/pending/ 下（block / recordDecisionFiles）。
 * 建好 worktree 后补进去，返回要随本步状态提交入任务分支的路径，让任务分支与验收 worktree 都能读到决策原文。
 * 已在 worktree 里的不覆盖（任务分支上的版本为准），仍列入返回值：上次中断在提交前时由本次补提交。
 */
function adoptPendingDecisions(ctx: OrchContext, t: TaskRunState): string[] {
  const wt = wtOf(t);
  const out: string[] = [];
  for (const d of t.decisionLog) {
    const src = join(orchDir(ctx.root), "pending", d.file);
    if (!existsSync(src)) continue;
    const dst = join(wt, d.file);
    if (!existsSync(dst)) {
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
    }
    out.push(d.file);
  }
  return out;
}

async function doPrepare(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const ts = taskSpec(ctx, t.id);
  const d = defaultsOf(ctx, t.id);
  let reused = false;
  try {
    const prep = await ctx.runner.prepareWorkspace(t.id, effectiveBaseRef(ctx), { resume: t.branch !== null, batchId: ctx.spec.batch_id });
    t.branch = prep.branch;
    t.worktreePath = prep.worktreePath;
    t.startedAt ??= iso(ctx);
    t.lastCommit = shortOf(headOf(prep.worktreePath));
    reused = prep.reused;
  } catch (e) {
    const conflict = e instanceof WorkspaceConflict;
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR", title: conflict ? "防重复开工：同任务已有分支或活跃锁" : "建工作区失败", resume: "PREPARE",
      background: conflict ? "进入 PREPARE 前发现同一任务已有其他分支、worktree 或活跃排他锁，为防止同一单在两条分支被重复执行，已停下（保留现场）。" : "建分支与独立 worktree 时出错。",
      evidence: String((e as Error).message),
      options: [
        { key: "A", label: "A（推荐）：人工确认并清理冲突的分支 / 锁后 retry", pros_cons: "你先确认那条已有分支是不是这张单的有效工作；清理后 retry 重新进入 PREPARE。", action: "hold" },
        { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，不动现有分支。", action: "abort" },
      ],
      note: conflict ? "防重复开工" : "建工作区失败",
    });
    return "stop";
  }
  const isStdFrozen = ctx.spec.workflow === "std_factory" && effectiveBlueprintMode(ctx.spec, ts) === "frozen";
  let next: TaskState;
  let prepNote: string;
  if (isStdFrozen) {
    const wt = t.worktreePath!;
    const effBase = effectiveBaseRef(ctx);
    const targetModule = ts.target_module!;
    const targetJniRel = targetModule + ".jni";
    const targetJniAbs = join(wt, targetJniRel);
    const baseSha = git(wt, ["rev-parse", "--verify", "--quiet", effBase + "^{commit}"]).out.trim() || headOf(wt);
    const baseBlob = gitBlobBuffer(wt, effBase, targetJniRel);
    if (baseBlob === null) {
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "frozen 模式缺少冻结蓝图 " + targetJniRel,
        resume: "PREPARE",
        background: "本单处于 frozen 蓝图模式，但在基准提交 " + effBase + "（" + shortOf(baseSha) + "）上找不到冻结蓝图 " + targetJniRel + "。请先通过人工交互会话冻结并合入蓝图后再启动。",
        evidence: "ref=" + effBase + " (" + shortOf(baseSha) + "), missing=" + targetJniRel,
        note: "frozen 蓝图缺失",
      });
      return "stop";
    }
    const bpVal = validateBlueprintFile(baseBlob.toString("utf8"), targetJniAbs);
    if (!bpVal.ok) {
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "frozen 模式蓝图未通过 FC-1 校验（" + targetJniRel + "）",
        resume: "PREPARE",
        background: "基准提交 " + effBase + "（" + shortOf(baseSha) + "）上的冻结蓝图 " + targetJniRel + " 未通过 FC-1 结构校验，拒绝进入编码环。",
        evidence: bpVal.reason,
        note: "frozen 蓝图 FC-1 失败",
      });
      return "stop";
    }
    if (!existsSync(targetJniAbs) || Buffer.compare(baseBlob, readFileSync(targetJniAbs)) !== 0) {
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "frozen 模式工作树蓝图与基准提交字节不一致",
        resume: "PREPARE",
        background: "工作树（" + (reused ? "复用 worktree" : "新建 worktree") + "）中的 " + targetJniRel + " 与基准提交 " + effBase + "（" + shortOf(baseSha) + "）存在字节差异，按 frozen 只读铁锁失败关闭。",
        evidence: targetJniRel + " 磁盘内容与 " + shortOf(baseSha) + ":" + targetJniRel + " 不一致",
        note: "frozen 蓝图工作树漂移",
      });
      return "stop";
    }
    t.measurements["blueprint_commit"] = baseSha;
    writeStdFrozenContext(wt, {
      task: t.id,
      handoff: ts.handoff_path,
      targetModule,
      baseTip: baseSha,
      batchDirRel: batchDirRel(ctx.spec.batch_id),
    });
    next = "IMPLEMENTING";
    prepNote = "建好 " + t.branch + " 与独立 worktree，已核验基准冻结蓝图 " + targetJniRel + "（" + shortOf(baseSha) + "），直通 IMPLEMENTING（跳过 DESIGNING / BLUEPRINT_REVIEW）";
  } else {
    next = ctx.spec.workflow === "std_factory"
      ? "DESIGNING"
      : ts.step0_required ? "STEP0_IMPL" : "IMPLEMENTING";
    prepNote = ctx.spec.workflow === "std_factory"
      ? "建好 " + t.branch + " 与独立 worktree，进入 std_factory 蓝图设计（DESIGNING）"
      : "建好 " + t.branch + " 与独立 worktree" + (ts.step0_required ? "，先做第 0 步" : "，本单不需要第 0 步");
  }
  const decisions = adoptPendingDecisions(ctx, t);
  let stop: StopSignal | null = null;
  try {
    transition(ctx, t, next, prepNote, decisions);
  } catch (e) {
    if (e instanceof StopSignal) stop = e; else throw e;
  }
  if (!reused) {
    const fmtCfg = (agent: string, model?: string, effort?: string): string => {
      const m = formatModelSpec(model, effort);
      return m === undefined ? agent : agent + "（" + m + "）";
    };
    await notify(ctx, t, "start", renderStartCard({
      taskId: t.id,
      title: ts.title,
      implSummary: fmtCfg(d.impl_agent_id, d.impl_model, d.impl_effort),
      acceptSummary: fmtCfg(d.accept_agent_id, d.accept_model, d.accept_effort),
      planPath: livePlanPath(ctx.spec.batch_id, [t]),
    }), d.impl_agent_id);
    ctx.justSentStart = { taskId: t.id, agentId: d.impl_agent_id };
  }
  if (stop !== null) throw stop;
  return "continue";
}

async function doStep0Impl(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  ensureStageStartHead(ctx, t, wtOf(t));
  const before = headOf(wtOf(t));
  const notes = t.pendingNotes;
  const call = await callAgent(ctx, t, {
    cli: d.impl_cli, cwd: wtOf(t), prompt: promptStep0Impl(promptCtx(ctx, t, d.impl_agent_id, notes)),
    timeoutSec: d.impl_timeout_sec, field: "implSessionId", resume: "STEP0_IMPL",
    ...(d.impl_model === undefined ? {} : { model: d.impl_model }),
    ...(d.impl_effort === undefined ? {} : { effort: d.impl_effort }),
  });
  if (call === null) return "stop";
  const r = call.receipt;
  const recordStep0Impl = (suffix?: string, commit?: string): void => {
    addStepLog(t, {
      at: iso(ctx), stage: "STEP0_IMPL", title: "第 0 步：触点扫描与设计卡" + (suffix ?? ""), actor: d.impl_agent_id,
      ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
      ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
      agentMs: call.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary,
      ...(commit === undefined ? {} : { commit }),
      links: [logRel(t.id)],
      ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
      ...(call.turns === undefined ? {} : { turns: call.turns }),
      ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
    });
  };
  if (r.verdict === "NEED_HUMAN") {
    recordStep0Impl("（待用户裁定）");
    await blockFromReceipt(ctx, t, r, "STEP0_IMPL");
    return "stop";
  }
  const sha = await requireNewCommit(ctx, t, before, "STEP0_IMPL", () => recordStep0Impl("（无新提交）"));
  if (sha === null) return "stop";
  t.pendingNotes = [];
  clearStageStartHead(t);
  recordStep0Impl(undefined, sha);
  markStep(ctx, t, "step0_impl", { commit: sha, note: r.summary });
  const pe = await tryPush(ctx, t);
  if (pe !== null) { await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "推送工作分支失败", resume: "STEP0_REVIEW", background: "第 0 步提交后推送 " + t.branch + " 失败。", evidence: pe }); return "stop"; }
  transition(ctx, t, "STEP0_REVIEW", "第 0 步已提交 " + sha + " 并推送");
  return "continue";
}

async function doStep0Review(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  const tip = headOf(wtOf(t));
  const exportDir = await ctx.runner.exportArchive(wtOf(t), tip);
  let call: CallAgentOutcome | null;
  try {
    call = await callAgent(ctx, t, {
      cli: d.accept_cli, agentId: d.accept_agent_id, cwd: exportDir, prompt: promptStep0Review(promptCtx(ctx, t, d.accept_agent_id, []), { exportDir }),
      timeoutSec: d.accept_timeout_sec, field: "reviewSessionId", resume: "STEP0_REVIEW",
      allowedTools: CLAUDE_STEP0_REVIEW_TOOLS,
      ...(d.accept_model === undefined ? {} : { model: d.accept_model }),
      ...(d.accept_effort === undefined ? {} : { effort: d.accept_effort }),
    });
  } finally { rmSync(exportDir, { recursive: true, force: true }); }
  if (call === null) return "stop";
  const r = call.receipt;
  const recordStep0Review = (commit?: string): void => {
    addStepLog(t, {
      at: iso(ctx), stage: "STEP0_REVIEW", title: "第 0 步独立核对（" + r.verdict + "）", actor: d.accept_agent_id,
      ...(call!.modelUsed === undefined ? {} : { model: call!.modelUsed }),
      ...(call!.effortUsed === undefined ? {} : { effort: call!.effortUsed }),
      agentMs: call!.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary,
      ...(commit === undefined ? {} : { commit }),
      links: [taskSpec(ctx, t.id).handoff_path],
      ...(call!.usageDelta === undefined ? {} : { usageDelta: call!.usageDelta }),
      ...(call!.turns === undefined ? {} : { turns: call!.turns }),
      ...(call!.costUsdDelta === undefined ? {} : { costUsdDelta: call!.costUsdDelta }),
    });
  };
  switch (r.verdict) {
    case "PASS":
      recordStep0Review();
      markStep(ctx, t, "step0_review", { note: r.summary });
      transition(ctx, t, "IMPLEMENTING", "第 0 步核对通过");
      return "continue";
    case "PASS_WITH_NOTES": {
      const notes = r.step0_notes ?? [];
      const hp = taskSpec(ctx, t.id).handoff_path;
      appendToHandoff(wtOf(t), hp, "## 第 0 步核对补充（" + d.accept_agent_id + "，" + dateOf(ctx) + "）\n\n以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：\n\n" + (notes.length === 0 ? "- " + r.summary : notes.map((n) => "- " + n).join("\n")));
      const sha = commitPaths(ctx, t, d.accept_agent_id, "docs(handoff): 第 0 步核对补充（PASS_WITH_NOTES）", [hp]);
      recordStep0Review(sha ?? undefined);
      markStep(ctx, t, "step0_review", { ...(sha === null ? {} : { commit: sha }), note: "PASS_WITH_NOTES，补充 " + notes.length + " 条已追加进交接单" });
      transition(ctx, t, "IMPLEMENTING", "第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码");
      return "continue";
    }
    case "MINOR_FIX":
    case "REWORK": {
      recordStep0Review();
      const mergedItems = [
        ...(r.rework_items ?? []),
        ...(r.step0_notes ?? []).map((n) => "口径答复/补充：" + n),
      ];
      const notesOut = mergedItems.length > 0 ? mergedItems : [r.summary];
      if (t.step0Fixes < 1) {
        t.step0Fixes++;
        t.pendingNotes = notesOut;
        addIssue(ctx, t, "第 0 步退回", notesOut.join("；"));
        transition(ctx, t, "STEP0_IMPL", "第 0 步核对 " + r.verdict + "，退回重写（第 " + t.step0Fixes + " 次）");
        return "continue";
      }
      await blockSafe(ctx, t, { gate: "REWORK_LIMIT", title: "第 0 步第 2 次仍不合格", resume: "STEP0_IMPL", background: "第 0 步核对已退回重写 1 次，复核仍为 " + r.verdict + "。", evidence: notesOut.join("\n"), note: "第 0 步第 2 次未过" });
      return "stop";
    }
    case "NEED_HUMAN":
    default:
      recordStep0Review();
      if (r.human_gate !== undefined) await blockFromReceipt(ctx, t, r, "STEP0_IMPL");
      else await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "第 0 步核对回执缺 human_gate", resume: "STEP0_REVIEW", background: "验收线返回 NEED_HUMAN，但没有 human_gate。", evidence: r.summary });
      return "stop";
  }
}

/** 批次回归测试耗时明细日志路径（与 daemon.log 同目录）：.orchestrator/logs/<batchId>/regress_timings.log */
function regressTimingsLogPath(ctx: OrchContext): string {
  return join(orchDir(ctx.root), "logs", ctx.spec.batch_id, "regress_timings.log");
}

async function doImplementing(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  const wt = wtOf(t);
  ensureStageStartHead(ctx, t, wt);
  const before = headOf(wt);
  const notes = [...t.pendingNotes];
  let verifyAttempts = 0;
  let verifyMsInTurn = 0;
  // 会话级临时 Verify RPC：仅绑定 127.0.0.1 + 随机 256-bit Token，由主控亲自抢锁跑门禁并入账（不可伪造）
  const verifySrv = await startVerifyServer(async (req): Promise<VerifyResponse> => {
    const dirty = listWorktreeDirty(wt);
    if (dirty.length > 0) {
      return {
        ok: false,
        outcome: "dirty",
        exitCode: 1,
        output: [
          "❌ verify 拒绝执行：工作树不是干净的提交态（请先 git add && git commit 再运行 verify）：",
          ...dirty.slice(0, 20).map((l) => "  " + l),
          ...(dirty.length > 20 ? ["  …（共 " + dirty.length + " 项）"] : []),
        ].join("\n"),
      };
    }
    verifyAttempts++;
    const headSha = headOf(wt);
    const shortSha = shortOf(headSha);
    const timings: GateTiming[] = [];
    const env: GateEnv = { runner: ctx.runner, repoRoot: ctx.root, log: (s) => log(ctx, t.id + "：[实施自检] " + s), timings, regressLogPath: regressTimingsLogPath(ctx), stageLabel: "VERIFY" };
    const tLockReq = nowOf(ctx).getTime();
    let t0 = 0;
    let lockWaitMs = 0;
    const g = await withHeavyGateLock(
      ctx.root,
      { batch: ctx.spec.batch_id, task: t.id, phase: "VERIFY" },
      async () => {
        t0 = nowOf(ctx).getTime();
        lockWaitMs = Math.max(0, t0 - tLockReq);
        if (lockWaitMs >= 1000) log(ctx, t.id + "：[实施自检] 已拿到重型门禁锁（等锁 " + formatDurationMs(lockWaitMs) + "，不计入测试耗时）");
        return runPreflightGate(env, {
          worktree: wt,
          taskId: t.id,
          baseRef: effectiveBaseRef(ctx),
          skipRegress: d.skip_regress === true,
          ...(d.regress_only === undefined ? {} : { regressOnly: d.regress_only }),
          skipClosure: !req.fullPreflight,
          ...(d.regress_affecting_paths === undefined ? {} : { affectingPaths: d.regress_affecting_paths }),
          ...(t.lastPreflightRegress === undefined ? {} : { previousRegress: t.lastPreflightRegress }),
          ...(t.lastPreflightFormal === undefined ? {} : { previousFormal: t.lastPreflightFormal }),
        });
      },
      { onWait: (h, ms) => { log(ctx, t.id + "：[实施自检] ⏳ 错峰排队等待重型门禁锁（当前持有：" + h.batch + " / " + h.task + " · " + h.phase + " · PID " + h.pid + "，已等 " + formatDurationMs(ms) + "）"); } },
    );
    const elapsedMs = t0 > 0 ? Math.max(0, nowOf(ctx).getTime() - t0) : 0;
    const elapsedText = (elapsedMs / 1000).toFixed(1) + "s";

    // 会话关闭防线：会话已关闭时绝对不改写任务状态或落盘，丢弃迟到结果
    if (req.isClosed()) {
      log(ctx, t.id + "：[实施自检] ⚠ 实施会话已结束，丢弃在途 verify（@" + shortSha + "）的结果且不入账");
      return { ok: false, outcome: "fail", exitCode: 1, output: "verify：实施会话已结束，本次结果已丢弃不入账。" };
    }

    verifyMsInTurn += elapsedMs;
    t.testMsTotal = (t.testMsTotal ?? 0) + elapsedMs;
    if (timings.length > 0) t.measurements["自检分步耗时"] = renderTimings(timings);

    // 提交漂移双保险防线：结束时再次比对 HEAD 与工作区洁净，任何漂移或脏改动均失败关闭、不入账
    const headNow = headOf(wt);
    const dirtyNow = listWorktreeDirty(wt);
    const drifted = headNow !== headSha || dirtyNow.length > 0;
    if (g.outcome === "pass" && !drifted) {
      if (g.regressCache !== undefined) t.lastPreflightRegress = g.regressCache;
      else delete t.lastPreflightRegress;
      if (g.formal !== undefined && g.formal.status !== "fail") t.lastPreflightFormal = g.formal;
      else delete t.lastPreflightFormal;
      if (g.impact !== undefined) t.lastPreflightImpact = g.impact;
      else delete t.lastPreflightImpact;
      t.measurements["verify"] = "通过 @" + shortSha + "（第 " + verifyAttempts + " 次，" + elapsedText + (g.regress === undefined ? "" : "；regress " + g.regress) + "）";
      save(ctx, t);
      const outLines = [
        "✅ verify 通过（提交 " + shortSha + "，耗时 " + elapsedText + "，已由主控入账）",
        "  - preflight：" + (req.fullPreflight ? "全项通过" : "通过（已跳过第 2 项三件套闭环，留待 PREFLIGHT 核对）"),
        ...(g.preflightSummary === undefined || g.preflightSummary === "" ? [] : [g.preflightSummary]),
        "  - regress：" + (g.regress ?? "通过"),
        "  - regress --catalog：" + (g.catalogOk === true ? "一致" : "未核对"),
        ...(req.fullPreflight
          ? ["下一步：可直接回执 PASS，PREFLIGHT 将复用本次实测结果。"]
          : ["下一步：把上述实测数字写入任务日志与交接单完成情况汇总并仅提交文档改动；随后回执 PASS，PREFLIGHT 将自动复用本次回归与检查结果。"]),
      ];
      return { ok: true, outcome: "pass", exitCode: 0, output: outLines.join("\n") };
    }

    // 失败关闭：未通过或自检期间工作区/HEAD 变化时清掉过期的通过缓存，避免后续 PREFLIGHT 误复用旧提交
    delete t.lastPreflightRegress;
    delete t.lastPreflightImpact;
    if (!drifted && g.formal !== undefined && g.formal.status === "pass") t.lastPreflightFormal = g.formal;
    else delete t.lastPreflightFormal;
    const driftReason = drifted
      ? "自检期间工作区或 HEAD 发生变化（起始 " + shortSha + " → 当前 " + shortOf(headNow) + "，脏改动 " + dirtyNow.length + " 处），本次结果作废不入账"
      : "";
    t.measurements["verify"] = (drifted ? "工作区漂移作废" : g.outcome === "impact2" ? "预测外影响(exit 2)" : "未通过") + " @" + shortSha + "（第 " + verifyAttempts + " 次，" + elapsedText + "）";
    save(ctx, t);

    if (!drifted && g.outcome === "impact2") {
      return {
        ok: false,
        outcome: "impact2",
        exitCode: 2,
        output: [
          "⚠ verify 拦截（提交 " + shortSha + "，退出码 2，耗时 " + elapsedText + "）：impact_scan 发现预测清单之外的诊断变化。",
          g.tail,
          "",
          "处理建议：若属代码 bug 引起的非预期回归，请在当前会话直接修复、提交后重跑 `node tools/orchestrator.ts verify`；若确属预期内影响，请核对设计卡/任务日志 `impact-predict` 后再跑（最终 PREFLIGHT 仍会严格比对，不匹配将进人工决策门）。",
        ].join("\n"),
      };
    }

    return {
      ok: false,
      outcome: "fail",
      exitCode: 1,
      output: [
        "❌ verify 未通过（提交 " + shortSha + "，耗时 " + elapsedText + (g.regress === undefined ? "" : "；regress " + g.regress) + "）：",
        drifted ? driftReason : g.tail,
        "",
        "请保持工作区干净静止后修复、提交并重跑 `node tools/orchestrator.ts verify`。",
      ].join("\n"),
    };
  });

  let call: CallAgentOutcome | null;
  try {
    call = await callAgent(ctx, t, {
      cli: d.impl_cli, cwd: wt, prompt: promptImplementing(promptCtx(ctx, t, d.impl_agent_id, notes), { rework: t.reworkCount > 0 }),
      timeoutSec: d.impl_timeout_sec, field: "implSessionId", resume: "IMPLEMENTING",
      env: verifySrv.env,
      ...(d.impl_model === undefined ? {} : { model: d.impl_model }),
      ...(d.impl_effort === undefined ? {} : { effort: d.impl_effort }),
    });
  } finally {
    await verifySrv.close();
  }
  if (verifyMsInTurn > 0 && t.agentMsTotal !== undefined) {
    // verify 耗时已单列计入 testMsTotal，避免把等待主控回归的时间重复算进 agentMsTotal
    t.agentMsTotal = Math.max(0, t.agentMsTotal - verifyMsInTurn);
    save(ctx, t);
  }
  if (call === null) return "stop";
  const r = call.receipt;
  const implBaseTitle = t.reworkCount > 0 ? "返工修改（第 " + t.reworkCount + " 轮）" : "编码与自检";
  const implAgentMs = Math.max(0, call.agentMs - verifyMsInTurn);
  const recordImpl = (suffix?: string, commit?: string): void => {
    addStepLog(t, {
      at: iso(ctx), stage: "IMPLEMENTING", title: implBaseTitle + (suffix ?? ""),
      actor: d.impl_agent_id,
      ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
      ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
      agentMs: implAgentMs, testMs: verifyMsInTurn, humanNote: r.human_note ?? r.summary,
      ...(commit === undefined ? {} : { commit }),
      links: [logRel(t.id), taskSpec(ctx, t.id).handoff_path],
      ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
      ...(call.turns === undefined ? {} : { turns: call.turns }),
      ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
    });
  };
  if (r.verdict === "NEED_HUMAN") {
    recordImpl("（待用户裁定）");
    if (r.human_gate === undefined) await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "实施线回执缺 human_gate", resume: "IMPLEMENTING", background: "实施线返回 NEED_HUMAN，但没有 human_gate。", evidence: r.summary });
    else await blockFromReceipt(ctx, t, r, "IMPLEMENTING");
    return "stop";
  }
  if (r.verdict !== "PASS" && r.verdict !== "PASS_WITH_NOTES") {
    recordImpl("（回执异常）");
    await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "实施线回执 verdict 异常：" + r.verdict, resume: "IMPLEMENTING", background: "实施线只应返回 PASS / PASS_WITH_NOTES / NEED_HUMAN。", evidence: r.summary });
    return "stop";
  }
  const sha = await requireNewCommit(ctx, t, before, "IMPLEMENTING", () => recordImpl("（无新提交）"));
  if (sha === null) return "stop";
  t.pendingNotes = [];
  clearStageStartHead(t);
  for (const u of r.unexpected_notes) if (!t.unexpected.includes(u)) t.unexpected.push(u);
  recordImpl(undefined, sha);
  markStep(ctx, t, "impl", { commit: sha, note: r.summary });
  transition(ctx, t, "PREFLIGHT", "实施完成 " + sha);
  return "continue";
}

/**
 * 预检前先把任务分支与最新基准对齐（T-20261130-align-before-preflight）：只做零冲突的自动合并。
 * 这样 PREFLIGHT 实测的就是将要验收、合入的那棵树，ACCEPTING 能直接复用 42 项 regress 与 formal 结果。
 * 已包含最新基准 → 跳过；有冲突或合并异常 → 中止合并、保持分支原样，留给 ACCEPTING 的 alignBaseBeforeAccept
 * 按原流程处理（冲突交验收线解），不在预检阶段停单。
 */
function alignBaseBeforePreflight(ctx: OrchContext, t: TaskRunState): void {
  fetchBase(ctx);
  const effBase = effectiveBaseRef(ctx);
  const wt = wtOf(t);
  const targetSha = branchTip(ctx.root, effBase) ?? "";
  if (targetSha === "") return;
  if (git(wt, ["merge-base", "--is-ancestor", targetSha, headOf(wt)]).code === 0) return;
  const mg = git(wt, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "--no-edit", "-m", "Merge " + effBase + " into " + t.branch + " (预检前对齐基准)", targetSha]);
  if (mg.code !== 0) {
    git(wt, ["merge", "--abort"]);
    log(ctx, t.id + "：预检前对齐 " + effBase + "（" + shortOf(targetSha) + "）未能零冲突合并，保持分支原样，留到验收前按原流程对齐");
    return;
  }
  const sha = shortOf(headOf(wt));
  t.lastCommit = sha;
  addStepLog(t, {
    at: iso(ctx), stage: "PREFLIGHT", title: "预检前自动对齐最新基准（零冲突）", actor: "orchestrator",
    agentMs: 0, testMs: 0, humanNote: "最新基准 " + effBase + "（" + shortOf(targetSha) + "）已无冲突并入任务分支（" + sha + "），预检实测的就是将要验收的树。",
    commit: sha, links: [],
  });
  save(ctx, t);
}

async function doPreflight(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  // 主控每条命令的命令行与耗时写进运行日志（T-20261130-orch-step-timing）
  const timings: GateTiming[] = [];
  const env: GateEnv = { runner: ctx.runner, repoRoot: ctx.root, log: (s) => log(ctx, t.id + "：[预检] " + s), timings, regressLogPath: regressTimingsLogPath(ctx), stageLabel: "PREFLIGHT" };
  alignBaseBeforePreflight(ctx, t);
  const tLockReq = nowOf(ctx).getTime();
  let t0 = 0;
  const g = await withHeavyGateLock(
    ctx.root,
    { batch: ctx.spec.batch_id, task: t.id, phase: "PREFLIGHT" },
    async () => {
      t0 = nowOf(ctx).getTime();
      const lockWaitMs = Math.max(0, t0 - tLockReq);
      if (lockWaitMs >= 1000) log(ctx, t.id + "：[预检] 已拿到重型门禁锁（等锁 " + formatDurationMs(lockWaitMs) + "，不计入测试耗时）");
      return runPreflightGate(env, {
        worktree: wtOf(t), taskId: t.id, baseRef: effectiveBaseRef(ctx), skipRegress: d.skip_regress === true,
        ...(d.regress_only === undefined ? {} : { regressOnly: d.regress_only }),
        ...(d.regress_affecting_paths === undefined ? {} : { affectingPaths: d.regress_affecting_paths }),
        ...(t.lastPreflightRegress === undefined ? {} : { previousRegress: t.lastPreflightRegress }),
        ...(t.lastPreflightFormal === undefined ? {} : { previousFormal: t.lastPreflightFormal }),
      });
    },
    { onWait: (h, ms) => { log(ctx, t.id + "：[预检] ⏳ 错峰排队等待重型门禁锁（当前持有：" + h.batch + " / " + h.task + " · " + h.phase + " · PID " + h.pid + "，已等 " + formatDurationMs(ms) + "）"); } },
  );
  const testMs = t0 > 0 ? Math.max(0, nowOf(ctx).getTime() - t0) : 0;
  t.testMsTotal = (t.testMsTotal ?? 0) + testMs;
  if (timings.length > 0) t.measurements["预检分步耗时"] = renderTimings(timings);
  if (g.regressSwitchVoid !== undefined) t.measurements["skip_regress"] = "开关失效：" + g.regressSwitchVoid;
  else if (g.regressSkipped === true) t.measurements["skip_regress"] = "生效：纯文档改动，主控未跑全量 regress";
  else if (g.regressOnly !== undefined) t.measurements["regress_only"] = "生效：定向回归 --only " + g.regressOnly.join(",");
  else { delete t.measurements["skip_regress"]; delete t.measurements["regress_only"]; }
  t.measurements["preflight"] = "退出码 " + g.preflightCode + (g.regress === undefined ? "" : "；regress " + g.regress) + (g.catalogOk === undefined ? "" : "；catalog " + (g.catalogOk ? "一致" : "不一致"));
  // preflight 第 9 项 formal_check 摘要连同报告 head 持久化，ACCEPTING 同提交直接复用；本轮报告读不到时清掉旧缓存（失败关闭：验收时按触点重跑）
  if (g.formal !== undefined) {
    t.lastPreflightFormal = g.formal;
    t.measurements["formal"] = formalMeasurement({ source: "preflight", ...g.formal });
  } else {
    delete t.lastPreflightFormal;
    delete t.measurements["formal"];
  }
  // 全量 regress 全绿时的分项结果连同实测 HEAD 持久化，ACCEPTING 同一棵树时复用（只补跑 E16x）；
  // 仅当 preflight 本身通过（preflightCode === 0）却未产出新缓存（如实际重跑 regress 失败或切至跳过/定向）时才清旧缓存；
  // 若 preflight 提前失败（如第 2 项三件套文档缺失，尚未进入 regress），保留先前有效提交的缓存（下次仍由 regressReusable 严格核对中性路径）
  if (g.regressCache !== undefined) t.lastPreflightRegress = g.regressCache;
  else if (g.preflightCode === 0) delete t.lastPreflightRegress;
  // preflight 第 6 项 impact_scan 通过且 0 预测外变化时持久化，ACCEPTING 同提交且 mergeBase 未变时复用；否则清旧缓存（失败关闭）
  if (g.impact !== undefined) t.lastPreflightImpact = g.impact;
  else delete t.lastPreflightImpact;
  save(ctx, t);
  if (g.outcome === "pass") {
    const pe = await tryPush(ctx, t);
    if (pe !== null) { await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "推送工作分支失败", resume: "PREFLIGHT", background: "预检通过后推送 " + t.branch + " 失败。", evidence: pe }); return "stop"; }
    const skipped = g.regressSkipped === true;
    const onlySuites = g.regressOnly;
    const reused = g.regressReusedFrom;
    addStepLog(t, {
      at: iso(ctx), stage: "PREFLIGHT", title: skipped ? "主控预检（按批次开关跳过回归）" : onlySuites !== undefined ? "主控预检与定向回归（--only " + onlySuites.join(",") + "）" : reused !== undefined ? "主控预检（复用上一轮回归结果）" : "主控预检与全量回归", actor: "orchestrator",
      agentMs: 0, testMs, humanNote: skipped
        ? "主控预检通过；本单改动都是回归不读的文档，按批次开关 skip_regress 跳过全量 regress，已推送工作分支 " + (t.branch ?? "") + "。"
        : onlySuites !== undefined
          ? "主控预检与定向回归（" + (g.regress ?? "通过") + "）全部通过，已推送工作分支 " + (t.branch ?? "") + "。"
          : reused !== undefined
            ? "主控预检通过；全量 regress 复用上一轮在 " + reused.slice(0, 8) + " 上的全绿结果（其后只改了回归不读的文档），已推送工作分支 " + (t.branch ?? "") + "。"
            : "主控预检与全量 regress 全部通过（" + (g.regress ?? "通过") + "），已推送工作分支 " + (t.branch ?? "") + "。",
      ...(t.lastCommit === null ? {} : { commit: t.lastCommit }),
      links: [],
    });
    markStep(ctx, t, "preflight", { commit: t.lastCommit ?? undefined, note: t.measurements["preflight"] ?? "" });
    transition(ctx, t, "ACCEPTING", (skipped ? "preflight 通过（按批次开关跳过全量 regress）" : onlySuites !== undefined ? "preflight 与定向回归（--only " + onlySuites.join(",") + "）全绿" : reused !== undefined ? "preflight 通过（复用上一轮全量 regress 结果）" : "preflight 与全量 regress 全绿") + "，已推送 " + t.branch);
    return "continue";
  }
  if (g.outcome === "impact2") {
    addStepLog(t, {
      at: iso(ctx), stage: "PREFLIGHT", title: "主控预检拦截（预测外影响）", actor: "orchestrator",
      agentMs: 0, testMs, humanNote: "impact_scan 发现第 0 步预测清单之外的变化，暂停等待你裁定。", links: [],
    });
    await blockSafe(ctx, t, {
      gate: "UNEXPECTED_IMPACT", title: "impact_scan 出现预测清单之外的变化", resume: "IMPLEMENTING",
      background: "preflight 退出码 2：全仓 impact_scan 里出现了第 0 步 impact-predict 清单之外的诊断变化。按设计不盲目重试，直接进人类决策门。",
      evidence: g.tail, note: "preflight 退出码 2（预测外影响），不重试",
    });
    return "stop";
  }
  addStepLog(t, {
    at: iso(ctx), stage: "PREFLIGHT", title: "主控预检未通过", actor: "orchestrator",
    agentMs: 0, testMs, humanNote: "主控预检或回归未通过（" + (t.measurements["preflight"] ?? "失败") + "），退回实施线修正。", links: [],
  });
  addIssue(ctx, t, "预检失败", g.tail.split("\n").slice(0, 6).join(" / "));
  if (t.preflightRetries < d.max_preflight_retries) {
    t.preflightRetries++;
    t.pendingNotes = ["主控预检失败（第 " + t.preflightRetries + " 次重试，上限 " + d.max_preflight_retries + "），日志尾部：\n" + g.tail];
    transition(ctx, t, "IMPLEMENTING", "预检失败，带日志回实施（重试 " + t.preflightRetries + "/" + d.max_preflight_retries + "）");
    return "continue";
  }
  await blockSafe(ctx, t, {
    gate: "REWORK_LIMIT", title: "预检连续失败 " + (d.max_preflight_retries + 1) + " 次", resume: "IMPLEMENTING",
    background: "preflight / 全量 regress 已按上限重试 " + d.max_preflight_retries + " 次仍未通过，熔断。",
    evidence: g.tail, note: "预检重试用尽，熔断",
  });
  return "stop";
}

export interface AutoReworkDecision {
  /** true = 自动退回 IMPLEMENTING；false = 熔断交用户 */
  readonly auto: boolean;
  /** true = 超出基础额度、凭验收线判定放行 */
  readonly byAgent: boolean;
  readonly reason: string;
}

/**
 * 验收退回后能否不经用户自动返工（纯函数）。reworkCount 是此前已进行的返工轮数（不含本次）。
 *   1. 基础额度内（reworkCount < maxAuto）→ 自动；
 *   2. 复核轮仍有本单健全性缺陷 → 不自动（健全性红线，不论验收线判定）；
 *   3. 已达返工总上限 maxRounds → 不自动；
 *   4. 其余看验收线 rework_assessment：auto_rework_ok、非同根因（铁律 5）、性质属 AUTO_REWORK_KINDS 才自动。
 */
export function decideAutoRework(o: { reworkCount: number; maxAuto: number; maxRounds: number; soundnessDefects: number; assessment?: ReworkAssessment }): AutoReworkDecision {
  if (o.reworkCount < o.maxAuto) return { auto: true, byAgent: false, reason: "基础自动返工额度内（第 " + (o.reworkCount + 1) + " 轮，额度 " + o.maxAuto + " 轮）" };
  if (o.soundnessDefects > 0) return { auto: false, byAgent: false, reason: "复核轮仍有本单健全性缺陷 " + o.soundnessDefects + " 个，按健全性红线必须交用户裁定" };
  if (o.reworkCount >= o.maxRounds) return { auto: false, byAgent: false, reason: "已达返工总上限 " + o.maxRounds + " 轮" };
  const a = o.assessment;
  if (a === undefined) return { auto: false, byAgent: false, reason: "验收线回执没有给出可否自动续返工的判断（rework_assessment）" };
  if (!a.auto_rework_ok) return { auto: false, byAgent: false, reason: "验收线判定不宜自动续返工（" + a.kind + "）：" + a.reason };
  if (a.same_root_cause) return { auto: false, byAgent: false, reason: "验收线判定与此前返工属同一根因（铁律 5：同类问题连续复发须停下写结构方案）：" + a.reason };
  if (!AUTO_REWORK_KINDS.includes(a.kind)) return { auto: false, byAgent: false, reason: "返工性质为 " + a.kind + "，只有 " + AUTO_REWORK_KINDS.join(" / ") + " 可自动续返工：" + a.reason };
  return { auto: true, byAgent: true, reason: "验收线判定可自动返工（" + a.kind + "，非同根因）：" + a.reason };
}

async function handleRework(
  ctx: OrchContext, t: TaskRunState, items: readonly string[], why: string,
  o: { conclusionWord: string; ensure: { before: number }; soundnessDefects?: number; assessment?: ReworkAssessment; reworkTarget?: "DESIGNING" | "IMPLEMENTING" },
): Promise<StepOutcome> {
  clearStageStartHead(t);
  const d = defaultsOf(ctx, t.id);
  const targetStage: TaskState = o.reworkTarget ?? "IMPLEMENTING";
  const hp = taskSpec(ctx, t.id).handoff_path;
  const appended = ensureConclusion(ctx, t, hp, o.ensure.before, { word: o.conclusionWord, basis: why + "：" + items.join("；") });
  if (appended) commitPaths(ctx, t, d.accept_agent_id, "docs(handoff): 退回返工结论（" + why + "）", [hp]);
  const sd = o.soundnessDefects ?? 0;
  const dec = decideAutoRework({ reworkCount: t.reworkCount, maxAuto: d.max_auto_rework, maxRounds: d.max_rework_rounds, soundnessDefects: sd, ...(o.assessment === undefined ? {} : { assessment: o.assessment }) });
  if (!dec.auto) {
    const round = t.reworkCount + 1;
    const policy = "已返工 " + t.reworkCount + " 轮（基础自动额度 " + d.max_auto_rework + " 轮，返工总上限 " + d.max_rework_rounds + " 轮）";
    if (sd > 0) {
      await blockSafe(ctx, t, {
        gate: "SOUNDNESS_REDLINE",
        title: "第 " + round + " 轮验收仍有健全性缺陷（" + sd + " 个）",
        resume: targetStage,
        background: policy + "；第 " + round + " 轮验收仍存在本单健全性缺陷（" + why + "）。" + dec.reason + "。",
        evidence: items.join("\n"),
        note: "复核轮健全性缺陷熔断",
      });
    } else {
      await blockSafe(ctx, t, {
        gate: "REWORK_LIMIT", title: "第 " + round + " 轮验收仍要求返工，未满足自动续返工条件", resume: targetStage,
        background: policy + "；第 " + round + " 轮验收仍要求返工：" + why + "。未自动续返工的原因：" + dec.reason + "。",
        evidence: items.join("\n"), note: "返工熔断（" + dec.reason.slice(0, 40) + "）",
      });
    }
    return "stop";
  }
  t.reworkCount++;
  t.preflightRetries = 0;
  t.pendingNotes = [...items];
  const tag = dec.byAgent ? "（" + dec.reason + "）" : "";
  addIssue(ctx, t, "验收返工", why + tag + "：" + items.join("；"));
  transition(ctx, t, targetStage, "验收要求返工（第 " + t.reworkCount + " 轮，→ " + targetStage + "）：" + why + tag);
  return "continue";
}

/** 给验收线的已拍板决策摘要：内联所选选项标签；只在决策单确实在工作树里时给路径 */
/** 决策单原文内联上限（字符）：验收工作树里没有决策单时把原文附进提示词 */
const DECISION_INLINE_MAX = 4000;

/**
 * 验收提示里的已拍板决策。accDir 是验收线的工作目录（验收 worktree）：决策单在里面就写相对路径；
 * 不在（如 ACCEPTING 期间挂起的决策单写在任务 worktree，而续跑沿用的验收 worktree 起点更早，S2.4-2）时，
 * 到任务 worktree、.orchestrator/pending/ 找原文，写绝对路径并内联原文（验收线不必越出工作目录读文件）。
 */
export function decidedNotesForAccept(t: TaskRunState, o: { accDir: string | null; taskWt: string | null; pendingDir: string | null }): string[] {
  return t.decisionLog
    .filter((x) => x.status === "已拍板")
    .map((x) => {
      const head = "用户已拍板决策 Q" + x.question + "（" + GATE_LABEL[x.gate_type] + " · " + x.title + "）：选 " + (x.choice ?? "—") +
        (x.choiceLabel === undefined ? "" : "——" + x.choiceLabel) + (x.note !== undefined && x.note !== "" ? "，说明：" + x.note : "");
      if (o.accDir !== null && existsSync(join(o.accDir, x.file))) return head + "；详见 " + x.file;
      const alt = [o.taskWt, o.pendingDir].filter((d): d is string => d !== null).map((d) => join(d, x.file)).find((p) => existsSync(p));
      if (alt === undefined) return head + "（决策单未在工作树内，以上已内联选项结论）";
      let text = "";
      try { text = readFileSync(alt, "utf8"); } catch { return head + "；决策单原文在 " + alt + "（不在验收工作树内，只读参考）"; }
      const body = text.length > DECISION_INLINE_MAX ? text.slice(0, DECISION_INLINE_MAX) + "\n…（已截断，全文见上述路径）" : text;
      return head + "；决策单原文在 " + alt + "（不在验收工作树内，只读参考），内容如下：\n" + body.replace(/\s+$/, "");
    });
}

function nextAcceptanceReportName(wt: string, date: string, taskId: string, isRework: boolean): string {
  const base = date + "_" + taskId.replace(/^T-\d{8}-/, "").replace(/-/g, "_") + "_acceptance";
  const first = isRework ? base + "_rework.md" : base + ".md";
  if (!existsSync(join(wt, "docs/tests", first))) return first;
  for (let n = 2; ; n++) {
    const cand = base + "_rework" + n + ".md";
    if (!existsSync(join(wt, "docs/tests", cand))) return cand;
  }
}

/** 复核轮相对上一轮验收提交，只要未触及这些路径就可直接复用上一轮全绿主控事实（避免直达收尾时重复跑 5 分钟门禁） */
const ACCEPT_RETEST_PREFIXES = ["compiler/", "runtime/", "library/", "docs/design/specs/", "tools/", "formal/"] as const;

export function buildDeltaSummary(wt: string, prevTip: string, tip: string, baseRef?: string): { valid: boolean; files: string[]; touchesRetest: boolean; summaryLine: string } {
  if (git(wt, ["rev-parse", "--verify", "--quiet", prevTip + "^{commit}"]).code !== 0) {
    return { valid: false, files: [], touchesRetest: true, summaryLine: "" };
  }
  const allFiles = git(wt, ["diff", "--name-only", "--no-renames", prevTip, tip]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
  const hasMerge = git(wt, ["rev-list", "--merges", `${prevTip}..${tip}`]).out.trim() !== "";
  let files = allFiles;
  let mergedCount = 0;
  if (hasMerge) {
    const allSet = new Set(allFiles);
    const ownRaw = git(wt, ["log", "--no-merges", "--no-renames", "--name-only", "--format=", `${prevTip}..${tip}`]).out
      .split("\n").map((s) => s.trim()).filter((s) => s !== "" && allSet.has(s));
    let ownSet = new Set(ownRaw);
    if (baseRef !== undefined && baseRef !== "") {
      const mb = git(wt, ["merge-base", baseRef, tip]).out.trim();
      if (mb !== "") {
        const mbSet = new Set(git(wt, ["diff", "--name-only", "--no-renames", mb, tip]).out.split("\n").map((s) => s.trim()).filter((s) => s !== ""));
        ownSet = new Set([...ownSet].filter((f) => mbSet.has(f)));
      }
    }
    files = [...ownSet];
    mergedCount = allFiles.filter((f) => !ownSet.has(f)).length;
  }
  // 只要期间实际文件集合（含合并进来的基准）触及重测路径，就必须重跑主控门禁；summaryLine 只展示本单自己的改动并单列基准合并数
  const touchesRetest = allFiles.some((f) => ACCEPT_RETEST_PREFIXES.some((p) => f.startsWith(p)));
  const touchesCompilerSrc = files.some((f) => f.startsWith("compiler/src/") || f.startsWith("compiler/runtime/") || f.startsWith("runtime/") || f.startsWith("library/"));
  const preview = files.length === 0 ? "本单无新增文件变化" : files.slice(0, 10).join("、") + (files.length > 10 ? " 等共 " + files.length + " 个文件" : "");
  const codeTag = !touchesRetest ? "源码 / 语料 / 库 / 规范零改动" : !touchesCompilerSrc ? "本单编译器源码与 library/ 零改动" : "本单触及编译器源码、runtime/ 或 library/";
  const mergeNote = mergedCount > 0 ? `；期间合并基准，另含 ${mergedCount} 个基准改动已过滤` : "";
  return {
    valid: true,
    files,
    touchesRetest,
    summaryLine: "相对上一轮验收提交 " + prevTip.slice(0, 8) + " 的增量改动（主控 git diff 实测）：" + codeTag + "（" + preview + mergeNote + "）",
  };
}

/**
 * 验收前将任务分支与最新基准对齐：
 *   1. 已包含最新基准 → 跳过；
 *   2. 无冲突 → 主控自动 `git merge --no-ff` 完成合并；
 *   3. 有冲突 → 在验收 worktree（`orch/<TaskID>-acc`）交由验收线解完冲突并提交单独一笔 Merge commit，
 *      经 `inspectAcceptanceMerge` 校验并入任务分支，记录 `t.mergeResolution` 供正式验收步核对与落报告。
 */
async function alignBaseBeforeAccept(ctx: OrchContext, t: TaskRunState, effBase: string): Promise<"ok" | "stop"> {
  const d = defaultsOf(ctx, t.id);
  const wt = wtOf(t);
  const resumeMergeRun = t.accRun !== undefined && t.accRun.mergeTarget !== undefined &&
    git(ctx.root, ["rev-parse", "--verify", "--quiet", "refs/heads/" + t.accRun.branch]).code === 0;
  let targetSha = resumeMergeRun ? t.accRun!.mergeTarget! : (branchTip(ctx.root, effBase) ?? "");
  if (targetSha === "") return "ok";
  if (!resumeMergeRun && git(wt, ["merge-base", "--is-ancestor", targetSha, headOf(wt)]).code === 0) return "ok";

  let conflictFiles: string[] = resumeMergeRun ? (t.accRun!.mergeConflictFiles ?? []) : [];
  if (!resumeMergeRun) {
    const mg = git(wt, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "--no-edit", "-m", "Merge " + effBase + " into " + t.branch + " (验收前对齐基准)", targetSha]);
    if (mg.code === 0) {
      const sha = shortOf(headOf(wt));
      t.lastCommit = sha;
      addStepLog(t, {
        at: iso(ctx), stage: "ACCEPTING", title: "验收前自动对齐最新基准（零冲突）", actor: "orchestrator",
        agentMs: 0, testMs: 0, humanNote: "最新基准 " + effBase + "（" + shortOf(targetSha) + "）已无冲突并入任务分支（" + sha + "）。",
        commit: sha, links: [],
      });
      save(ctx, t);
      return "ok";
    }
    conflictFiles = git(wt, ["diff", "--name-only", "--diff-filter=U"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
    git(wt, ["merge", "--abort"]);
    if (conflictFiles.length === 0) {
      const detail = (mg.out + mg.err).trim().split("\n").slice(-10).join("\n");
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR", title: "验收前对齐基准合并失败（无冲突文件）", resume: "ACCEPTING",
        background: t.branch + " 与最新 " + effBase + "（" + shortOf(targetSha) + "）合并失败但未检出冲突文件，已中止合并并保持任务分支干净。",
        evidence: detail, note: "对齐基准合并异常",
      });
      return "stop";
    }
  }

  // 有合并冲突：交由验收线在 orch/<TaskID>-acc 上解冲突并做成单独一笔 Merge commit
  const run = await prepareAcceptWorktree(ctx, t, resumeMergeRun ? t.accRun!.tip : headOf(wt), { target: targetSha, conflictFiles });
  if (run === null) return "stop";
  const pctx = promptCtx(ctx, t, d.accept_agent_id, decidedNotesForAccept(t, { accDir: run.path, taskWt: wt, pendingDir: join(orchDir(ctx.root), "pending") }));
  const accOpts = {
    cli: d.accept_cli, agentId: d.accept_agent_id, cwd: run.path, timeoutSec: d.accept_timeout_sec, field: "acceptSessionId" as const, resume: "ACCEPTING" as TaskState,
    ...(d.accept_model === undefined ? {} : { model: d.accept_model }),
    ...(d.accept_effort === undefined ? {} : { effort: d.accept_effort }),
    env: acceptHookEnv(run.path),
  };
  let call: CallAgentOutcome | undefined;
  let agentMsSum = 0;
  let r: AgentReceipt;
  if (run.receipt !== undefined) {
    r = run.receipt;
  } else {
    const c1 = await callAgent(ctx, t, {
      ...accOpts,
      prompt: promptAcceptMergeConflict(pctx, { workDir: run.path, accBranch: run.branch, accTip: run.tip, baseRef: effBase, mergeTarget: targetSha, conflictFiles }),
    });
    if (c1 === null) return "stop";
    call = c1;
    agentMsSum += c1.agentMs;
    r = c1.receipt;
    run.receipt = r;
    save(ctx, t);
  }
  if (r.verdict === "NEED_HUMAN") {
    removeAcceptWorktree(ctx, run.path, run.branch);
    t.accRun = undefined;
    save(ctx, t);
    addStepLog(t, {
      at: iso(ctx), stage: "ACCEPTING", title: "验收前合并解冲突（待用户裁定）", actor: d.accept_agent_id,
      ...(call?.modelUsed === undefined ? {} : { model: call.modelUsed }),
      ...(call?.effortUsed === undefined ? {} : { effort: call.effortUsed }),
      agentMs: agentMsSum, testMs: 0, humanNote: r.human_note ?? r.summary, links: [],
    });
    if (r.human_gate !== undefined) await blockFromReceipt(ctx, t, r, "ACCEPTING");
    else await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "解冲突阶段验收线返回 NEED_HUMAN 但缺 human_gate", resume: "ACCEPTING", background: r.summary, evidence: "冲突文件：" + conflictFiles.join("、") });
    return "stop";
  }
  let insp = inspectAcceptanceMerge(ctx.root, { tip: run.tip, branch: run.branch, path: run.path, mergeTarget: targetSha }, { acceptAgentId: d.accept_agent_id });
  if (insp.problems.length > 0 && !run.retried) {
    run.retried = true;
    save(ctx, t);
    addIssue(ctx, t, "验收解冲突提交不合规", "第 1 次解冲突收单未通过，已续接验收会话修正：" + insp.problems.slice(0, 5).join("；"));
    const c2 = await callAgent(ctx, t, {
      ...accOpts,
      skipHandover: true,
      prompt: [
        "编排器检查你在 " + run.branch + " 上的合并解冲突提交时发现以下问题，请修正后重新提交干净工作树并输出 JSON 回执：",
        ...insp.problems.map((p, i) => (i + 1) + ". " + p),
        "",
        "请确保以单独一笔 Merge commit 合入目标基准 " + targetSha + "（不要 rebase/reset，不得包含禁改路径或密钥），工作树干净后返回 verdict = \"PASS\"。",
      ].join("\n"),
    });
    if (c2 === null) return "stop";
    call = c2;
    agentMsSum += c2.agentMs;
    r = c2.receipt;
    run.receipt = r;
    save(ctx, t);
    insp = inspectAcceptanceMerge(ctx.root, { tip: run.tip, branch: run.branch, path: run.path, mergeTarget: targetSha }, { acceptAgentId: d.accept_agent_id });
  }
  if (insp.problems.length > 0) {
    const msg = "验收前合并解冲突提交不合规（续接 1 次后仍未修正）：" + insp.problems.slice(0, 5).join("；");
    addIssue(ctx, t, "验收解冲突提交不合规", msg);
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR", title: "验收前合并解冲突提交不合规", resume: "ACCEPTING",
      background: "验收线在 " + run.branch + " 上解决与 " + effBase + "（" + shortOf(targetSha) + "）的合并冲突后未通过收单校验，已保留验收分支作现场。",
      evidence: insp.problems.join("\n"),
      options: [
        { key: "A", label: "A（推荐）：人工修正 " + run.branch + " 后 retry", pros_cons: "在验收 worktree 修正并提交干净后 retry，直接重新收单并进入事实采集。", action: "hold" },
        { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，现场保留。", action: "abort" },
      ],
      note: "合并解冲突提交不合规",
    });
    return "stop";
  }
  const landErr = landAcceptance(ctx, t, run, insp.head);
  if (landErr !== null) {
    await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "解冲突合并提交并入任务分支失败", resume: "ACCEPTING", background: landErr, evidence: "起点 " + shortOf(run.tip) + "，acc 尖 " + shortOf(insp.head) });
    return "stop";
  }
  const mergeCommit = shortOf(headOf(wt));
  t.lastCommit = mergeCommit;
  removeAcceptWorktree(ctx, run.path, run.branch);
  t.accRun = undefined;
  t.mergeResolution = { target: targetSha, mergeCommit, files: conflictFiles, summary: r.summary };
  for (const u of r.unexpected_notes) if (!t.unexpected.includes(u)) t.unexpected.push(u);
  addStepLog(t, {
    at: iso(ctx), stage: "ACCEPTING", title: "验收前合并基准并解冲突（" + conflictFiles.length + " 个文件）", actor: d.accept_agent_id,
    ...(call?.modelUsed === undefined ? {} : { model: call.modelUsed }),
    ...(call?.effortUsed === undefined ? {} : { effort: call.effortUsed }),
    agentMs: agentMsSum, testMs: 0, humanNote: r.human_note ?? r.summary,
    commit: mergeCommit, links: [],
    ...(call?.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
    ...(call?.turns === undefined ? {} : { turns: call.turns }),
    ...(call?.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
  });
  save(ctx, t);
  return "ok";
}

async function doAccepting(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  const ts = taskSpec(ctx, t.id);
  const wt = wtOf(t);
  fetchBase(ctx);
  const effBase = effectiveBaseRef(ctx);

  // 若不是从“常规验收 worktree”中断恢复，先将任务分支与最新基准对齐（无冲突自动合，有冲突交验收线解）
  const resumeRegularAcc = t.accRun !== undefined && t.accRun.mergeTarget === undefined &&
    git(ctx.root, ["rev-parse", "--verify", "--quiet", "refs/heads/" + t.accRun.branch]).code === 0;
  if (!resumeRegularAcc) {
    const aligned = await alignBaseBeforeAccept(ctx, t, effBase);
    if (aligned !== "ok") return "stop";
  }

  const tip = headOf(wt);
  const factTimings: GateTiming[] = [];
  const env: GateEnv = { runner: ctx.runner, repoRoot: ctx.root, log: (s) => log(ctx, t.id + "：[验收事实] " + s), timings: factTimings, regressLogPath: regressTimingsLogPath(ctx), stageLabel: "ACCEPTING" };
  // fuzz 种子：按 batch_id 派生号段，登记进本批次登记表（并行批次不撞号、不改同一文件）
  const seedRel = batchSeedsRel(ctx.spec.batch_id);
  const seedFile = join(wt, seedRel);
  const allocateSeed = (): number => allocateFuzzSeed(ctx.root, {
    batchId: ctx.spec.batch_id, taskId: t.id, phase: "ACCEPTING", now: iso(ctx), worktreeFile: seedFile,
    registrySources: [
      git(ctx.root, ["show", effBase + ":" + FUZZ_SEEDS_REL]).out || null,
      git(ctx.root, ["show", effBase + ":" + seedRel]).out || null,
      existsSync(seedFile) ? readFileSync(seedFile, "utf8") : null,
    ],
  });
  const hp = ts.handoff_path;
  const handoffNow = existsSync(join(wt, hp)) ? readFileSync(join(wt, hp), "utf8") : "";
  const concBefore = countHeads(handoffNow, CONCLUSION_RE);

  const delta = t.lastAcceptedTip !== undefined ? buildDeltaSummary(wt, t.lastAcceptedTip, tip, effBase) : null;
  const canReuseFacts = t.mergeResolution === undefined && delta !== null && delta.valid && !delta.touchesRetest && t.lastAcceptanceFactsText !== undefined && t.lastAcceptanceFactsText !== "" && t.lastAcceptanceHasAnomalies !== true;

  // 中断恢复：上一轮已建常规验收 worktree（accRun）且分支仍在 → 复用它与上一轮事实，不重算、不重登种子
  const resumeRun = resumeRegularAcc;
  let exportDir = "";
  let baseDir = "";
  let factsTestMs = 0;
  let factsText = "";

  const isStd = ctx.spec.workflow === "std_factory";
  const bpMode: BlueprintMode = isStd ? effectiveBlueprintMode(ctx.spec, ts) : "design";
  try {
    if (resumeRun) {
      const mb = git(wt, ["merge-base", effBase, t.accRun!.tip]).out.trim();
      if (mb !== "") baseDir = await ctx.runner.exportArchive(wt, mb);
      factsText = t.lastAcceptanceFactsText ?? "";
    } else if (canReuseFacts) {
      const mb = git(wt, ["merge-base", effBase, tip]).out.trim();
      if (mb !== "") baseDir = await ctx.runner.exportArchive(wt, mb);
      factsText = delta!.summaryLine + "，直接复用上一轮" + (t.lastAcceptanceFactsText!.includes("主控基线重放") ? "已通过（fuzz 缺陷经主控基线重放全部判为基线既有，见下文）" : "已全绿") + "的主控实测事实：\n" + t.lastAcceptanceFactsText!;
    } else if (isStd) {
      const tFacts0 = nowOf(ctx).getTime();
      exportDir = await ctx.runner.exportArchive(wt, tip);
      const mb = git(wt, ["merge-base", effBase, tip]).out.trim();
      if (mb !== "") baseDir = await ctx.runner.exportArchive(wt, mb);
      const targetModule = ts.target_module!;
      const stdTestCmd = ts.std_test_cmd ?? d.std_test_cmd;
      const stdFacts = await computeStdAcceptanceFacts(env, {
        batchId: ctx.spec.batch_id,
        task: ts,
        targetModule,
        baseRef: effBase,
        branch: t.branch!,
        exportDir,
        batchDirRel: batchDirRel(ctx.spec.batch_id),
        blueprintMode: bpMode,
        ...(stdTestCmd === undefined ? {} : { stdTestCmd }),
        ...(ctx.opts.stdJennyScriptPath === undefined ? {} : { jennyScriptPath: ctx.opts.stdJennyScriptPath }),
      });
      factsTestMs = Math.max(0, nowOf(ctx).getTime() - tFacts0);
      t.testMsTotal = (t.testMsTotal ?? 0) + factsTestMs;
      if (factTimings.length > 0) t.measurements["验收事实分步耗时"] = renderTimings(factTimings);
      t.measurements["std_accept_check"] = (stdFacts.check.code === 0 && stdFacts.check.errorCount === 0 ? "通过" : "失败") + "（error=" + stdFacts.check.errorCount + ", warning=" + stdFacts.check.warningCount + "）";
      t.measurements["std_accept_run"] = stdFacts.run.summary;
      if (stdFacts.coderMetrics.length > 0) t.measurements["std_coder_metrics"] = formatStdCoderMetricsSummary(stdFacts.coderMetrics);
      const sfv = stdFactsVerdict(stdFacts);
      const baseFactsText = renderStdAcceptanceFacts(stdFacts);
      t.lastAcceptedTip = tip;
      t.lastAcceptanceFactsText = baseFactsText;
      t.lastAcceptanceHardBlockers = sfv.hardBlockers.length > 0 ? sfv.hardBlockers : undefined;
      t.lastAcceptanceHasAnomalies = sfv.reworkItems.length > 0 ? true : undefined;
      save(ctx, t);
      factsText = delta !== null && delta.valid ? delta.summaryLine + "\n" + baseFactsText : baseFactsText;
    } else {
      const tFactsLockReq = nowOf(ctx).getTime();
      let tFacts0 = 0;
      const facts = await withHeavyGateLock(
        ctx.root,
        { batch: ctx.spec.batch_id, task: t.id, phase: "ACCEPTING" },
        async () => {
          tFacts0 = nowOf(ctx).getTime();
          const lockWaitMs = Math.max(0, tFacts0 - tFactsLockReq);
          if (lockWaitMs >= 1000) log(ctx, t.id + "：[验收事实] 已拿到重型门禁锁（等锁 " + formatDurationMs(lockWaitMs) + "，不计入测试耗时）");
          return computeAcceptanceFacts(env, { worktree: wt, task: ts, baseRef: effBase, tip, allocateSeed, timeoutSec: d.accept_timeout_sec, ...(t.lastPreflightFormal === undefined ? {} : { preflightFormal: t.lastPreflightFormal }), ...(t.lastPreflightRegress === undefined ? {} : { preflightRegress: t.lastPreflightRegress }), ...(t.lastPreflightImpact === undefined ? {} : { preflightImpact: t.lastPreflightImpact }), skipRegress: d.skip_regress === true, ...(d.regress_only === undefined ? {} : { regressOnly: d.regress_only }), ...(d.regress_affecting_paths === undefined ? {} : { affectingPaths: d.regress_affecting_paths }), ...(d.fuzz_gc_fault === undefined ? {} : { fuzzGcFault: d.fuzz_gc_fault }), ...(d.fuzz_gc_fault_n === undefined ? {} : { fuzzGcFaultN: d.fuzz_gc_fault_n }) });
        },
        { onWait: (h, ms) => { log(ctx, t.id + "：[验收事实] ⏳ 错峰排队等待重型门禁锁（当前持有：" + h.batch + " / " + h.task + " · " + h.phase + " · PID " + h.pid + "，已等 " + formatDurationMs(ms) + "）"); } },
      );
      factsTestMs = tFacts0 > 0 ? Math.max(0, nowOf(ctx).getTime() - tFacts0) : 0;
      t.testMsTotal = (t.testMsTotal ?? 0) + factsTestMs;
      exportDir = facts.exportDir;
      baseDir = facts.baseDir ?? "";
      if (facts.fuzz.seed !== undefined) t.fuzzSeed = facts.fuzz.seed;
      else if (facts.gcFaultFuzz?.seed !== undefined) t.fuzzSeed = facts.gcFaultFuzz.seed;
      if (factTimings.length > 0) t.measurements["验收事实分步耗时"] = renderTimings(factTimings);
      const rLabel = regressModeLabel(facts.regressFull.mode);
      delete t.measurements["regress --only"];
      delete t.measurements["regress --full --fast"];
      delete t.measurements["regress --full --with-cli"];
      delete t.measurements["regress --full"];
      t.measurements[rLabel] = facts.regressFull.summary === "" ? "退出码 " + facts.regressFull.code : facts.regressFull.summary;
      if (facts.census.total !== undefined) t.measurements["patch_census"] = facts.census.total;
      if (facts.impact.ran) t.measurements["impact_scan"] = "可比 " + (facts.impact.compared ?? "?") + " 个，预测外 " + facts.impact.unexpected.length + " 处";
      const fmtFuzzMeasure = (fz: typeof facts.fuzz) =>
        "种子 " + fz.seed + "，健全性缺陷 " + (fz.memoryDefects ?? 0) + "/" + (fz.typeDefects ?? 0) + (fz.triage === undefined ? "" : "（基线重放：" + triageCounts(fz.triage) + "）") +
        (fz.auditDefects === undefined || fz.auditDefects === 0 ? "" : "，GC 审计缺陷 " + fz.auditDefects + (fz.auditTriage === undefined ? "" : "（基线重放：" + triageCounts(fz.auditTriage) + "）"));
      if (facts.fuzz.ran) t.measurements["fuzz"] = fmtFuzzMeasure(facts.fuzz);
      if (facts.gcFaultFuzz?.ran) t.measurements["fuzz_gc_fault"] = fmtFuzzMeasure(facts.gcFaultFuzz);
      else delete t.measurements["fuzz_gc_fault"];
      if (facts.formal !== undefined && facts.formal.source !== "skipped") t.measurements["formal"] = formalMeasurement(facts.formal);
      save(ctx, t);
      const fuzzSeeds = [facts.fuzz.seed, facts.gcFaultFuzz?.seed].filter((s): s is number => s !== undefined);
      if (fuzzSeeds.length > 0) commitPaths(ctx, t, d.accept_agent_id, "docs(tests): 登记 fuzz 种子 " + fuzzSeeds.join(" / "), [seedRel]);
      const fv = factsVerdict(facts);
      const baseFactsText = renderFacts(facts);
      const soundBlockers = fv.hardBlockers.filter((h) => h.includes("健全性缺陷"));
      const nonBaselineSoundness = soundBlockers.length > 0;
      const hasAnomalies = fv.reworkItems.length > 0 || nonBaselineSoundness;
      for (const [label, fz] of [["fuzz", facts.fuzz], ["fuzz --gc-fault", facts.gcFaultFuzz]] as const) {
        const sCnt = (fz?.memoryDefects ?? 0) + (fz?.typeDefects ?? 0);
        if (sCnt > 0 && fz?.triage?.outcome === "all_baseline") {
          t.baselineTriageRounds = (t.baselineTriageRounds ?? 0) + 1;
          const ids = fz.triage.items.map((x) => x.id + "（" + x.unit + "）").join("、");
          addIssue(ctx, t, "主控 " + label + " 基线分流", "种子 " + fz.seed + " 的健全性缺陷 内存 " + (fz.memoryDefects ?? 0) + " / 类型 " + (fz.typeDefects ?? 0) + " 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 " + t.baselineTriageRounds + " 次基线分流），交验收线查台账登记：" + ids);
          addStepLog(t, {
            at: iso(ctx), stage: "ACCEPTING", title: "主控 " + label + " 缺陷基线分流（全部基线既有，不返工）", actor: "orchestrator", agentMs: 0, testMs: 0,
            humanNote: "新种子 " + fz.seed + " 报出的 " + fz.triage.items.length + " 个健全性缺陷在 merge-base 基线上同样复现，属基线既有，不占本单返工额度；已把逐条重放证据交给验收线查台账、登记或引用。",
            links: [],
          });
          log(ctx, t.id + " 主控 " + label + " 缺陷全部为基线既有（" + ids + "），不返工，进入验收线");
        }
      }
      if (hasAnomalies) {
        // 进验收前不硬拦截：所有主控实测异常项均随事实块交给验收线结合代码与基线副本判断，由验收线给清晰理由与 rework_assessment（收单处保留硬红线防呆）
        const anomalyList = [...soundBlockers, ...fv.reworkItems];
        log(ctx, t.id + " 主控实测发现异常项（" + anomalyList.join("；") + "），不硬拦截，交验收线判断");
      }
      t.lastAcceptedTip = tip;
      t.lastAcceptanceFactsText = baseFactsText;
      t.lastAcceptanceHardBlockers = fv.hardBlockers.length > 0 ? fv.hardBlockers : undefined;
      t.lastAcceptanceHasAnomalies = hasAnomalies ? true : undefined;
      save(ctx, t);
      factsText = delta !== null && delta.valid ? delta.summaryLine + "\n" + baseFactsText : baseFactsText;
    }
    const isRework = t.reworkCount > 0 || concBefore > 0;
    const reportName = nextAcceptanceReportName(wt, dateOf(ctx), t.id, isRework);
    // 验收 worktree：起点取登记 fuzz 种子并提交之后的任务分支提交（中断恢复时沿用 accRun 记录的起点）
    const run = await prepareAcceptWorktree(ctx, t, resumeRun ? t.accRun!.tip : headOf(wt));
    if (run === null) return "stop";
    // 决策单是否可见按验收线实际工作目录（验收 worktree）判断，不按任务 worktree
    const decisionNotes = decidedNotesForAccept(t, { accDir: run.path, taskWt: wt, pendingDir: join(orchDir(ctx.root), "pending") });
    const pctx = promptCtx(ctx, t, d.accept_agent_id, decisionNotes);
    const accOpts = {
      cli: d.accept_cli, cwd: run.path, timeoutSec: d.accept_timeout_sec, field: "acceptSessionId" as const, resume: "ACCEPTING" as TaskState,
      ...(d.accept_model === undefined ? {} : { model: d.accept_model }),
      ...(d.accept_effort === undefined ? {} : { effort: d.accept_effort }),
      ...(baseDir !== "" ? { addDirs: [baseDir] } : {}),
      env: acceptHookEnv(run.path),
    };
    let call: CallAgentOutcome | undefined;
    let agentMsSum = 0;
    let r: AgentReceipt;
    if (run.receipt !== undefined) {
      r = run.receipt; // 回执已返回、收单前中断（或越界熔断后 retry）：直接重新收单
    } else {
      const c1 = await callAgent(ctx, t, {
        ...accOpts,
        agentId: d.accept_agent_id,
        prompt: isStd
          ? promptStdAccepting(pctx, {
              targetModule: ts.target_module!,
              workDir: run.path,
              accBranch: run.branch,
              accTip: run.tip,
              ...(baseDir !== "" ? { baseDir } : {}),
              facts: factsText,
              rework: isRework,
              reportName,
              blueprintMode: bpMode,
              ...(t.mergeResolution === undefined ? {} : { mergeResolution: t.mergeResolution }),
            })
          : promptAccepting(pctx, {
              workDir: run.path, accBranch: run.branch, accTip: run.tip,
              ...(baseDir !== "" ? { baseDir } : {}),
              facts: factsText, rework: isRework, reportName,
              ...(t.mergeResolution === undefined ? {} : { mergeResolution: t.mergeResolution }),
            }),
      });
      if (c1 === null) return "stop";
      call = c1;
      agentMsSum += c1.agentMs;
      r = c1.receipt;
      run.receipt = r;
      save(ctx, t);
    }
    // 收单：同一份规则再查一遍；解过冲突且通过时另核验收报告单列“合并解冲突清单”；不通过续接同一会话一次
    const needConflictSec = (): boolean => t.mergeResolution !== undefined && (r.verdict === "PASS" || r.verdict === "PASS_WITH_NOTES");
    let insp = inspectAcceptance(ctx.root, run, { acceptAgentId: d.accept_agent_id, handoffRel: hp, requireConflictSection: needConflictSec() });
    if (insp.problems.length > 0 && !run.retried) {
      run.retried = true;
      save(ctx, t);
      addIssue(ctx, t, "验收线写入越界", "第 1 次收单未通过，已续接验收会话要求追加修正提交：" + insp.problems.slice(0, 5).join("；"));
      const c2 = await callAgent(ctx, t, { ...accOpts, skipHandover: true, prompt: promptAcceptWriteFix(pctx, { problems: insp.problems, accBranch: run.branch, accTip: run.tip }) });
      if (c2 === null) return "stop";
      call = c2;
      agentMsSum += c2.agentMs;
      r = c2.receipt;
      run.receipt = r;
      save(ctx, t);
      insp = inspectAcceptance(ctx.root, run, { acceptAgentId: d.accept_agent_id, handoffRel: hp, requireConflictSection: needConflictSec() });
    }
    if (insp.problems.length > 0) {
      const msg = "验收线写入越界（续接 1 次后仍未修正）：" + insp.problems.slice(0, 5).join("；");
      addIssue(ctx, t, "验收线写入越界", msg);
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR", title: "验收线写入越界（续接 1 次后仍未修正）", resume: "ACCEPTING",
        background: "验收线在 " + run.branch + " 上的提交未通过收单检查（与 pre-commit 钩子同一份规则 accept_rules.ts）。已续接验收会话 1 次要求追加修正提交，仍不合规。任务分支未推进；" + run.branch + " 与验收 worktree " + run.path + " 原样保留作证据。",
        evidence: insp.problems.join("\n") + "\n\n验收线可写范围：\n" + renderAcceptWriteRules(hp),
        options: [
          { key: "A", label: "A（推荐）：人工在 " + run.branch + " 上追加修正提交后 retry", pros_cons: "在验收 worktree 里追加修正提交（不改写历史），retry 后直接重新收单，不再重跑验收。", action: "hold" },
          { key: "B", label: "B：终止本单", pros_cons: "任务置为终止，acc 分支保留。", action: "abort" },
        ],
        note: "验收线写入越界",
      });
      return "stop";
    }
    let landedSha: string | undefined;
    let placeholderMap: Map<string, string> | null = null;
    if (insp.commits > 0) {
      const err = landAcceptance(ctx, t, run, insp.head);
      if (err !== null) {
        await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "验收产出并入任务分支失败", resume: "ACCEPTING", background: err + "。" + run.branch + " 与验收 worktree 已保留。", evidence: "验收起点 " + run.tip.slice(0, 8) + "，acc 分支尖 " + insp.head.slice(0, 8), note: "验收并入失败" });
        return "stop";
      }
      landedSha = shortOf(headOf(wt));
      t.lastCommit = landedSha;
      // 兜底：验收线没用 ledger_seq 领号、仍留着占位号时，由主控领号并跨改动文件替换后单独提交。
      // 只看验收线相对起点新增的行：文件里原有的占位号字样（如台账卷首的规则说明）不算新登记，也不替换
      const texts = insp.changed.filter((f) => TEXT_REPLACE_EXT_RE.test(f) && existsSync(join(wt, f)));
      const pairs = texts.map((f) => {
        const o = git(wt, ["cat-file", "-p", run.tip + ":" + f]);
        return { f, old: o.code === 0 ? o.out : null, cur: readFileSync(join(wt, f), "utf8") };
      });
      const phs = findLedgerPlaceholders(pairs.map((p) => addedLinesText(p.old, p.cur)));
      if (phs.size > 0) {
        const map = new Map<string, string>();
        try {
          for (const [prefix, toks] of phs) {
            const ids = allocLedgerIds(ctx.root, { prefix, count: toks.length, task: t.id }).ids;
            if (ids.length !== toks.length) throw new Error("发号器为前缀 " + prefix + " 返回了 " + ids.length + " 个号，期望 " + toks.length + " 个");
            toks.forEach((tok, i) => map.set(tok, ids[i]!));
          }
        } catch (e) {
          await blockSafe(ctx, t, {
            gate: "RUNTIME_ERROR", title: "台账占位号领号失败", resume: "ACCEPTING",
            background: "验收产出已并入任务分支，但其中仍有占位号（" + [...phs.values()].flat().join("、") + "），主控向发号器领正式号失败。修好发号器（或网络）后 retry，会直接重新领号替换，不重跑验收。",
            evidence: String((e as Error).message), note: "占位号领号失败",
          });
          return "stop";
        }
        for (const p of pairs) {
          const next = applyPlaceholderMapToAdded(p.old, p.cur, map);
          if (next !== p.cur) writeFileSync(join(wt, p.f), next, "utf8");
        }
        placeholderMap = map;
        const sha = commitPaths(ctx, t, d.accept_agent_id, "docs(ledger): 验收占位号替换为正式号（" + [...map.entries()].map(([k, v]) => k + "→" + v).join("、") + "）", texts);
        if (sha !== null) landedSha = sha;
        addFriction(ctx, t, "验收线新登记台账仍用占位号（" + [...map.keys()].join("、") + "），已由主控领号替换为 " + [...map.values()].join("、") + "；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号");
        log(ctx, "已向孤儿分支申请并回填台账正式编号：" + [...map.entries()].map(([k, v]) => k + "→" + v).join("、"));
      }
    } else {
      addFriction(ctx, t, "验收线回执 " + r.verdict + "，但 " + run.branch + " 上没有任何提交，由主控按回执补结论");
    }
    // 验收进行中拍板（越界熔断、超时后 retry 等）的人工决策记录：并入之后再补进交接单，避免与验收线追加的结论在交接单末尾冲突
    if ((run.deferredHandoff ?? []).length > 0) {
      for (const rec of run.deferredHandoff!) appendToHandoff(wt, hp, rec);
      commitPaths(ctx, t, "human", "docs(handoff): 补记验收期间的人工决策", [hp]);
    }
    const landed = insp.changed;
    removeAcceptWorktree(ctx, run.path, run.branch);
    t.accRun = undefined;
    if (isStd && r.friction_items !== undefined && r.friction_items.length > 0 && ts.target_module !== undefined) {
      try {
        const resolvedFrictions =
          placeholderMap === null || placeholderMap.size === 0
            ? r.friction_items
            : r.friction_items.map((item) =>
                item.ledger_id === undefined
                  ? item
                  : { ...item, ledger_id: applyPlaceholderMap(item.ledger_id, placeholderMap!) },
              );
        appendAcceptanceFrictions(ctx.root, {
          batchId: ctx.spec.batch_id,
          taskId: t.id,
          targetModule: ts.target_module,
          specCommit: shortOf(tip),
          items: resolvedFrictions,
          ts: iso(ctx),
        });
      } catch (e) {
        log(ctx, t.id + "：写入 acceptance_frictions.jsonl 失败（不中断流程）：" + String((e as Error).message));
      }
    }
    save(ctx, t);
    const sd = r.metrics?.soundness_defects ?? 0;
    const recordAccept = (commit?: string, verdictTitle?: string): void => {
      const summarized = summarizeTestLinks([...landed.filter((f) => f.startsWith("docs/tests/")), hp]);
      const linkNotes: Record<string, string> = {};
      for (const item of summarized) if (item.note !== undefined) linkNotes[item.path] = item.note;
      addStepLog(t, {
        at: iso(ctx), stage: "ACCEPTING",
        title: verdictTitle ?? (isRework ? "独立返工复核（" + r.verdict + "）" : "独立验收（" + r.verdict + "）"),
        actor: d.accept_agent_id,
        ...(call?.modelUsed === undefined ? {} : { model: call.modelUsed }),
        ...(call?.effortUsed === undefined ? {} : { effort: call.effortUsed }),
        agentMs: agentMsSum, testMs: factsTestMs, humanNote: r.human_note ?? r.summary,
        ...(commit === undefined ? {} : { commit }),
        links: summarized.map((x) => x.path),
        ...(Object.keys(linkNotes).length === 0 ? {} : { linkNotes }),
        ...(call?.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
        ...(call?.turns === undefined ? {} : { turns: call.turns }),
        ...(call?.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
      });
    };
    switch (r.verdict) {
      case "PASS":
      case "PASS_WITH_NOTES": {
        if (sd > 0) {
          recordAccept(landedSha, "独立验收（健全性缺陷熔断）");
          await blockSafe(ctx, t, { gate: "SOUNDNESS_REDLINE", title: "验收线报告健全性缺陷 " + sd + " 个（严禁带病通过）", resume: "IMPLEMENTING", background: "验收线回执 verdict = " + r.verdict + " 但 metrics.soundness_defects = " + sd + "。硬底线：绝不允许带健全性缺陷放行合入，已强制红色熔断。", evidence: r.summary + "\n" + factsText, note: "健全性缺陷熔断" });
          return "stop";
        }
        const hardBlockers = t.lastAcceptanceHardBlockers ?? [];
        if (hardBlockers.length > 0) {
          const isSoundness = hardBlockers.some((b) => b.includes("健全性缺陷"));
          recordAccept(landedSha, isSoundness ? "独立验收（主控健全性硬红线拦截）" : "独立验收（主控硬红线拦截）");
          await blockSafe(ctx, t, {
            gate: isSoundness ? "SOUNDNESS_REDLINE" : "RUNTIME_ERROR",
            title: isSoundness ? "主控实测存在未清零的健全性缺陷（严禁带病通过）" : "主控实测存在硬红线未通过（严禁带病通过）",
            resume: "IMPLEMENTING",
            background: "验收线回执 verdict = " + r.verdict + "，但主控在验收对象提交上实测存在不可带病合入的硬红线：" + hardBlockers.join("；") + "。硬底线：regress --full 失败、formal_check 失败或非基线健全性缺陷绝不允许直接合入，已强制熔断交用户裁定。",
            evidence: hardBlockers.join("\n") + "\n\n验收摘要：" + r.summary + "\n\n" + factsText,
            note: isSoundness ? "健全性缺陷熔断" : "主控硬红线拦截",
          });
          return "stop";
        }
        ensureConclusion(ctx, t, hp, concBefore, { word: "已验收", basis: r.summary });
        const sha = commitPaths(ctx, t, d.accept_agent_id, "docs(tests): 按回执补验收结论", [hp]) ?? landedSha ?? null;
        for (const u of r.unexpected_notes) if (!t.unexpected.includes(u)) t.unexpected.push(u);
        t.mergeResolution = undefined;
        t.lastAcceptanceHardBlockers = undefined;
        t.lastAcceptanceHasAnomalies = undefined;
        recordAccept(sha ?? undefined);
        markStep(ctx, t, "accept", { ...(sha === null ? {} : { commit: sha }), note: r.summary });
        return await completeAcceptedTask(ctx, t, r.verdict);
      }
      case "MINOR_FIX":
      case "REWORK": {
        t.mergeResolution = undefined;
        recordAccept(landedSha);
        if (isStd && bpMode === "frozen" && r.rework_target === "DESIGNING") {
          const items = r.rework_items ?? [r.summary];
          addIssue(ctx, t, "frozen 模式拦截 rework_target=DESIGNING", "验收回执（" + r.verdict + "）误填 rework_target: DESIGNING：" + items.join("；"));
          await blockSafe(ctx, t, {
            gate: "SPEC_RULING",
            title: "frozen 模式禁止退回 DESIGNING：验收线报告蓝图缺陷",
            resume: "IMPLEMENTING",
            background: "本单处于 frozen 蓝图模式，严禁编排器自动进入 DESIGNING 篡改已冻结蓝图。验收线在 " + r.verdict + " 回执中填写了 rework_target: \"DESIGNING\"，主控已失败关闭拦截并挂起为 SPEC_RULING，请人工确认是否需要修订并重新冻结 " + ts.target_module + ".jni。",
            evidence: items.join("\n"),
            options: [
              { key: "A", label: "A（推荐）：暂停，人工交互修订并重新冻结 .jni 后处理", pros_cons: "保持冻结铁锁，由人工会话修改并重新冻结蓝图。", action: "hold" },
              { key: "B", label: "B：保持冻结蓝图不变，仅退回 IMPLEMENTING 修订 .jn", pros_cons: "不改动 .jni，仅把问题清单交给编码环重跑 .jn 实现。", action: "resume", resume: "IMPLEMENTING" },
              { key: "C", label: "C：终止本单", pros_cons: "终止本单，待重新冻结蓝图入库后重开批次。", action: "abort" },
            ],
            note: "frozen 模式拦截 rework_target=DESIGNING",
          });
          return "stop";
        }
        const why = sd > 0 ? "验收线退回（含健全性缺陷 " + sd + " 个，自主返工）" : "验收线退回";
        const reworkTarget: "DESIGNING" | "IMPLEMENTING" = isStd ? (r.rework_target ?? "IMPLEMENTING") : "IMPLEMENTING";
        return await handleRework(ctx, t, r.rework_items ?? [r.summary], why, {
          conclusionWord: "退回返工",
          ensure: { before: concBefore },
          ...(sd > 0 ? { soundnessDefects: sd } : {}),
          ...(r.rework_assessment === undefined ? {} : { assessment: r.rework_assessment }),
          reworkTarget,
        });
      }
      case "NEED_HUMAN":
      default: {
        recordAccept(landedSha, sd > 0 ? "独立验收（健全性缺陷待用户裁定）" : undefined);
        const resumeStage: TaskState = sd > 0 || r.human_gate?.gate_type === "SOUNDNESS_REDLINE" ? "IMPLEMENTING" : "ACCEPTING";
        if (r.human_gate !== undefined) await blockFromReceipt(ctx, t, r, resumeStage);
        else if (sd > 0) await blockSafe(ctx, t, { gate: "SOUNDNESS_REDLINE", title: "验收线报告健全性缺陷 " + sd + " 个", resume: "IMPLEMENTING", background: "验收线回执 metrics.soundness_defects = " + sd + "，需用户裁定。", evidence: r.summary + "\n" + factsText, note: "健全性缺陷熔断" });
        else await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "验收回执缺 human_gate", resume: "ACCEPTING", background: "验收线返回 NEED_HUMAN，但没有 human_gate。", evidence: r.summary });
        return "stop";
      }
    }
  } finally {
    if (exportDir !== "") rmSync(exportDir, { recursive: true, force: true });
    if (baseDir !== "" && baseDir !== exportDir) {
      rmSync(baseDir, { recursive: true, force: true });
    }
  }
}

/** 在本地基准分支上同步提交 plan.md（与该任务的 runs/、issues/ 详情），只提交不推送 */
function syncPlanOnLocalBase(
  root: string,
  spec: BatchSpec,
  state: BatchState,
  taskId: string,
  nowIso: string,
  agentId: string,
): { commit?: string; error?: string } {
  const effBase = resolveBaseRef(root, spec.base_branch, spec.auto_merge_develop);
  const changed = syncPlan({ root, spec, state, baseRef: effBase, current: taskId, onTaskBranch: false });
  if (changed.length === 0) return {};
  git(root, ["add", "--", ...changed]);
  if (git(root, ["diff", "--cached", "--quiet"]).code === 0) return {};
  const msg = "[" + agentId + "] docs(orchestrator): 收口同步 plan.md（" + taskId + " → MERGED）\n\nAgent: " + agentId + "\nTask: " + taskId + "\nCo-Authored-By: Jenny Orchestrator <orchestrator@jenny.invalid>\n";
  const r = git(root, [...BOT_IDENT, "commit", "-q", "--no-verify", "-m", msg]);
  if (r.code !== 0) {
    git(root, ["reset", "-q", "--", ...changed]);
    git(root, ["checkout", "--", ...changed.filter((f) => git(root, ["ls-files", "--error-unmatch", "--", f]).code === 0)]);
    return { error: "提交失败：" + r.err.trim().split("\n")[0] };
  }
  const t = state.tasks[taskId];
  if (t !== undefined) { t.planSyncPending = false; t.updatedAt = nowIso; }
  return { commit: shortOf(headOf(root)) };
}

/** 发送 🟢 任务完成摘要卡（自动合入本地 develop 或停在 READY_TO_MERGE 共用） */
async function sendDoneCard(ctx: OrchContext, t: TaskRunState, o: { mergedLocally: boolean; localBase: string }): Promise<void> {
  const d = defaultsOf(ctx, t.id);
  const fz = t.measurements["fuzz"];
  const lastImplNote = [...(t.stepLogs ?? [])].reverse().find((s) => s.stage === "IMPLEMENTING")?.humanNote;
  const lastAcceptNote = [...(t.stepLogs ?? [])].reverse().find((s) => s.stage === "ACCEPTING")?.humanNote;
  const whatDone = lastImplNote ?? lastAcceptNote ?? taskSpec(ctx, t.id).title;
  const usageText = formatTaskUsageTotals(t);
  const legacyFrictions = t.unexpected.filter((u) => u.trimStart().startsWith("【流程摩擦"));
  const taskNotices = t.unexpected.filter((u) => !u.trimStart().startsWith("【流程摩擦"));
  const allFrictions = [...new Set([...(t.frictions ?? []), ...legacyFrictions])];
  const regSummary = t.measurements["regress --full --fast"] ?? t.measurements["regress --full"] ?? t.measurements["regress --full --with-cli"] ?? "";
  await notify(ctx, t, "done", renderDoneCard({
    taskId: t.id, title: taskSpec(ctx, t.id).title, whatDone, regress: regSummary, reworkCount: t.reworkCount,
    durationText: formatTaskDurationSummary(t),
    ...(usageText === "" ? {} : { usageText }),
    branch: t.branch ?? "orch/" + t.id, batchId: ctx.spec.batch_id, planPath: batchDirRel(ctx.spec.batch_id) + "/plan.md",
    unexpected: taskNotices,
    ...(allFrictions.length > 0 ? { frictionCount: allFrictions.length } : {}),
    fuzz: fz === undefined ? "改动未触及检查器与运行时，未跑 fuzz" : "新" + fz.replace("，", "，"),
    mergedLocally: o.mergedLocally,
    localBase: o.localBase,
  }), d.accept_agent_id);
}

/**
 * 验收通过后的收尾：
 *   - `auto_merge_develop = true` 且主检出干净处于本地 develop：直接 `git merge --no-ff` 合入本地 develop（绝不推送），
 *     清理 worktree/本地分支/锁，置为 MERGED，在本地 develop 同步提交 plan.md，发 🟢 完成卡，返回 `"merged"` 推进下一单；
 *   - 若合入瞬间因本地 develop 期间又有新提交而冲突：中止合并，返回 `"continue"` 留在 ACCEPTING 交验收线解新冲突并重测；
 *   - `auto_merge_develop = false` 或主检出不满足安全守卫：推送终态分支、停在 READY_TO_MERGE 并发送 🟢 完成卡。
 */
async function completeAcceptedTask(ctx: OrchContext, t: TaskRunState, verdict: string): Promise<StepOutcome> {
  const d = defaultsOf(ctx, t.id);
  const pe = await tryPush(ctx, t);
  if (pe !== null) {
    await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "推送终态工作分支失败", resume: "READY_TO_MERGE", background: "验收通过后推送 " + t.branch + " 失败。", evidence: pe });
    return "stop";
  }
  const local = localBaseBranch(ctx.baseRef);
  if (ctx.spec.auto_merge_develop) {
    const guard = checkLocalBaseGuard(ctx.root, ctx.baseRef);
    if (guard.ok) {
      const mg = git(ctx.root, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "-m", "Merge branch '" + t.branch + "' into " + guard.local + " (" + t.id + ")", t.branch!]);
      if (mg.code === 0) {
        const mergeSha = shortOf(headOf(ctx.root));
        addStepLog(t, {
          at: iso(ctx), stage: "MERGED", title: "合入本地 " + guard.local + " 并关闭", actor: d.accept_agent_id,
          agentMs: 0, testMs: 0, humanNote: "独立验收通过（" + verdict + "），已自动合入本地 " + guard.local + "（" + mergeSha + "，未推送）并同步 plan.md。",
          commit: mergeSha, links: [],
        });
        markStep(ctx, t, "merge", { commit: mergeSha, note: "已合入本地 " + guard.local });
        if (t.worktreePath !== null && t.branch !== null) {
          removeStdFrozenContext(t.worktreePath);
          try { await ctx.runner.cleanupWorkspace(t.worktreePath, t.branch); } catch (e) { log(ctx, "清理 worktree 失败：" + String((e as Error).message)); }
        }
        removeLock(ctx.root, t.id);
        t.worktreePath = null;
        t.planSyncPending = true;
        let stop: StopSignal | null = null;
        try { transition(ctx, t, "MERGED", "独立验收通过（" + verdict + "），已合入本地 " + guard.local + "（" + mergeSha + "，未推送）"); }
        catch (e) { if (e instanceof StopSignal) stop = e; else throw e; }
        const synced = syncPlanOnLocalBase(ctx.root, ctx.spec, ctx.state, t.id, iso(ctx), d.accept_agent_id);
        if (synced.error !== undefined) {
          log(ctx, "本地 " + guard.local + " 同步 plan.md 失败（已保留 planSyncPending，status 可补提）：" + synced.error);
        }
        save(ctx, t);
        tryExportStdCorpus(ctx);
        await sendDoneCard(ctx, t, { mergedLocally: true, localBase: guard.local });
        if (stop !== null) throw stop;
        return "merged";
      }
      const conflicts = git(ctx.root, ["diff", "--name-only", "--diff-filter=U"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
      git(ctx.root, ["merge", "--abort"]);
      if (conflicts.length > 0) {
        log(ctx, t.id + "：验收期间本地 " + guard.local + " 又产生新提交导致冲突（" + conflicts.join("、") + "），回到 ACCEPTING 交验收线解冲突并重测");
        return "continue";
      }
      log(ctx, t.id + "：自动合入本地 " + guard.local + " 失败，降级停在 READY_TO_MERGE：" + (mg.err || mg.out).trim().split("\n")[0]);
    } else {
      log(ctx, t.id + "：主检出暂不满足自动合入本地 " + guard.local + " 条件（" + guard.reason + "），降级停在 READY_TO_MERGE");
    }
  }
  const why = ctx.spec.auto_merge_develop
    ? "独立验收通过（" + verdict + "），主检出暂不满足自动合入本地 " + local + " 条件，终态已推送 " + t.branch
    : "独立验收通过（" + verdict + "），终态已推送 " + t.branch;
  let stop: StopSignal | null = null;
  try { transition(ctx, t, "READY_TO_MERGE", why); } catch (e) { if (e instanceof StopSignal) stop = e; else throw e; }
  const pe2 = await tryPush(ctx, t);
  if (pe2 !== null) addIssue(ctx, t, "推送失败", pe2);
  await sendDoneCard(ctx, t, { mergedLocally: false, localBase: local });
  if (stop !== null) throw stop;
  return "stop";
}

/**
 * 已合入基准的收口：先清理 worktree / 本地分支 / 锁，再迁到 MERGED。
 * 顺序不能反：transition 会把 plan.md 同步提交到任务 worktree，先迁移会让分支尖跑到基准前面、不再是基准的祖先。
 */
async function finishMerged(ctx: OrchContext, t: TaskRunState, note: string): Promise<StepOutcome> {
  const effBase = effectiveBaseRef(ctx);
  markStep(ctx, t, "merge", { note: "已合入 " + effBase });
  if (t.worktreePath !== null && t.branch !== null) {
    removeStdFrozenContext(t.worktreePath);
    try { await ctx.runner.cleanupWorkspace(t.worktreePath, t.branch); } catch (e) { log(ctx, "清理 worktree 失败：" + String((e as Error).message)); }
  }
  removeLock(ctx.root, t.id);
  t.worktreePath = null;
  t.planSyncPending = true;
  transition(ctx, t, "MERGED", note);
  tryExportStdCorpus(ctx);
  return "merged";
}

async function doReadyToMerge(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  fetchBase(ctx);
  const hp = taskSpec(ctx, t.id).handoff_path;
  if (isMergedIntoBase(ctx.root, t.id, ctx.baseRef, hp, ctx.spec.auto_merge_develop)) {
    return await finishMerged(ctx, t, "检测到已合入 " + effectiveBaseRef(ctx) + "，已清理 worktree 与锁");
  }
  // auto_merge_develop 启用且主检出已恢复干净：直接补做本地合入与 plan.md 同步
  if (ctx.spec.auto_merge_develop && t.branch !== null) {
    const guard = checkLocalBaseGuard(ctx.root, ctx.baseRef);
    if (guard.ok) {
      const mg = git(ctx.root, [...BOT_IDENT, "merge", "--no-ff", "--no-verify", "-m", "Merge branch '" + t.branch + "' into " + guard.local + " (" + t.id + ")", t.branch]);
      if (mg.code === 0) {
        const mergeSha = shortOf(headOf(ctx.root));
        const d = defaultsOf(ctx, t.id);
        addStepLog(t, {
          at: iso(ctx), stage: "MERGED", title: "合入本地 " + guard.local + " 并关闭", actor: d.accept_agent_id,
          agentMs: 0, testMs: 0, humanNote: "主检出已就绪，已合入本地 " + guard.local + "（" + mergeSha + "，未推送）并同步 plan.md。",
          commit: mergeSha, links: [],
        });
        markStep(ctx, t, "merge", { commit: mergeSha, note: "已合入本地 " + guard.local });
        if (t.worktreePath !== null) {
          removeStdFrozenContext(t.worktreePath);
          try { await ctx.runner.cleanupWorkspace(t.worktreePath, t.branch); } catch (e) { log(ctx, "清理 worktree 失败：" + String((e as Error).message)); }
        }
        removeLock(ctx.root, t.id);
        t.worktreePath = null;
        t.planSyncPending = true;
        transition(ctx, t, "MERGED", "已自动合入本地 " + guard.local + "（" + mergeSha + "，未推送）");
        syncPlanOnLocalBase(ctx.root, ctx.spec, ctx.state, t.id, iso(ctx), d.accept_agent_id);
        save(ctx, t);
        tryExportStdCorpus(ctx);
        return "merged";
      }
      const conflicts = git(ctx.root, ["diff", "--name-only", "--diff-filter=U"]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
      git(ctx.root, ["merge", "--abort"]);
      if (conflicts.length > 0) {
        transition(ctx, t, "ACCEPTING", "合入本地 " + guard.local + " 时发现新冲突，交验收线解冲突并重测");
        return "continue";
      }
    }
  }
  log(ctx, t.id + "：等待将 " + t.branch + " 合入 " + effectiveBaseRef(ctx));
  return "stop";
}

// ---------------------------------------------------------------------------
// std_factory 专用阶段：DESIGNING / IMPLEMENTING（packed_loop）/ PREFLIGHT / 语料导出
// ---------------------------------------------------------------------------

/** 读取 git 对象原始字节（零 UTF-8 转码失真，用于 frozen 蓝图 0 字节防篡改比对） */
function gitBlobBuffer(root: string, rev: string, rel: string): Buffer | null {
  const r = spawnSync("git", ["-c", "core.quotepath=false", "cat-file", "-p", rev + ":" + rel], {
    cwd: root,
    maxBuffer: 1 << 29,
    windowsHide: true,
  });
  if (r.status !== 0 || !Buffer.isBuffer(r.stdout)) return null;
  return r.stdout;
}

/**
 * FC-3 冻结模式全量零字节防篡改核查（统一相对 merge-base(effBase, HEAD)，兼顾已提交、工作树脏改动与未追踪文件）。
 * 禁改路径判定唯一委托 accept_rules.ts:frozenBlueprintForbiddenReason（与 FC-5 / pre-commit 共用单一真值源，豁免 docs/tests/** 验收产物）。
 */
function findFrozenBlueprintViolations(wt: string, baseRef: string): { readonly mergeBase: string; readonly violations: string[] } {
  const mb = git(wt, ["merge-base", baseRef, "HEAD"]).out.trim();
  if (mb === "") {
    return { mergeBase: "", violations: ["FC-3 失败关闭：无法计算相对基准 " + baseRef + " 的 merge-base"] };
  }
  const touched = new Set<string>();
  for (const args of [
    ["diff", "--name-only", "-z", "--no-renames", mb, "HEAD"],
    ["diff", "--name-only", "-z", "--no-renames", mb],
    ["ls-files", "--others", "--exclude-standard", "-z"],
  ] as const) {
    for (const raw of git(wt, [...args]).out.split("\0")) {
      const p = raw.replace(/\\/g, "/").trim();
      if (p !== "" && !p.startsWith(".orchestrator/") && p !== "jenny.code-workspace") touched.add(p);
    }
  }
  const violations: string[] = [];
  for (const p of touched) {
    const why = frozenBlueprintForbiddenReason(p);
    if (why !== null) {
      violations.push(p + "：" + why + "（相对 merge-base " + shortOf(mb) + "）");
    }
  }
  return { mergeBase: mb, violations };
}

async function blockFrozenDesigningAttempt(ctx: OrchContext, t: TaskRunState, why: string, evidence: string): Promise<void> {
  addIssue(ctx, t, "frozen 模式禁止进入 DESIGNING", why);
  await blockSafe(ctx, t, {
    gate: "SPEC_RULING",
    title: "frozen 模式禁止进入 DESIGNING 阶段",
    resume: "IMPLEMENTING",
    background: why + " 本单处于 frozen 蓝图模式，严禁由编排器自动执行 DESIGNING 修改已冻结蓝图。",
    evidence,
    options: [
      { key: "A", label: "A（推荐）：暂停，人工交互修订并重新冻结 .jni 后处理", pros_cons: "保持冻结铁锁，不自动改蓝图。", action: "hold" },
      { key: "B", label: "B：保持冻结蓝图不变，进入 IMPLEMENTING 仅盲写 .jn", pros_cons: "不改动 .jni，继续或重跑 .jn 编码环。", action: "resume", resume: "IMPLEMENTING" },
      { key: "C", label: "C：终止本单", pros_cons: "终止本单，待重新冻结蓝图后重开批次。", action: "abort" },
    ],
    note: "frozen 模式禁止进入 DESIGNING",
  });
}

function formatStdCoderMetricsSummary(metrics: readonly CoderMetricsSummary[]): string {
  return metrics
    .map(
      (m) =>
        m.coderLabel + "(" + m.coderRole + "): Static@1=" + (m.staticPassAt1 ? "✅" : "❌") +
        ", Func@1=" + (m.functionalPassAt1 ? "✅" : "❌") +
        ", Heal=" + m.compileHealRoundsUsed + "c/" + m.blindHealRoundsUsed + "b" +
        ", SHR=" + (m.shrFirstDraftHit ? "1" : "0"),
    )
    .join("；");
}

function tryExportStdCorpus(ctx: OrchContext): void {
  if (ctx.spec.workflow !== "std_factory") return;
  try {
    const res = exportBatchCorpus({
      repoRoot: ctx.root,
      batchId: ctx.spec.batch_id,
      spec: ctx.spec,
      state: ctx.state,
      ...(ctx.opts.stdCorpusOutDir === undefined ? {} : { outDir: ctx.opts.stdCorpusOutDir }),
    });
    log(
      ctx,
      "语料导出完成（" + res.outDir + "）：SFT=" + res.counts.sft +
      ", Traj=" + res.counts.traj + ", DPO=" + res.counts.dpo + ", Friction=" + res.counts.friction,
    );
  } catch (e) {
    log(ctx, "[WARN] std_factory 自动语料导出失败（不影响已完成的合入状态）：" + String((e as Error).message));
  }
}

function tryExportStdCorpusStatic(root: string, spec: BatchSpec, state: BatchState): void {
  if (spec.workflow !== "std_factory") return;
  try {
    exportBatchCorpus({ repoRoot: root, batchId: spec.batch_id, spec, state });
  } catch {
    // 导出异常绝不破坏已收口的 MERGED 状态
  }
}

function appendOrCreateStdTaskLog(
  wt: string,
  taskId: string,
  targetModule: string,
  sectionTitle: string,
  bodyLines: readonly string[],
): string {
  const rel = logRel(taskId);
  const abs = join(wt, rel);
  mkdirSync(dirname(abs), { recursive: true });
  const header = [
    "# " + taskId + " 任务日志",
    "",
    "- **目标模块**：`" + targetModule + "`",
    "",
    "## 需留意事项（告知）",
    "",
    "- 无。",
    "",
    "## 流程摩擦",
    "",
    "- 无。",
  ].join("\n");
  const cur = existsSync(abs) ? readFileSync(abs, "utf8").replace(/\s+$/, "") : header;
  const blockText = "\n\n## " + sectionTitle + "\n\n" + bodyLines.join("\n") + "\n";
  writeFileSync(abs, cur + blockText, "utf8");
  return rel;
}

async function doStdDesigning(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const ts = taskSpec(ctx, t.id);
  if (effectiveBlueprintMode(ctx.spec, ts) === "frozen") {
    await blockFrozenDesigningAttempt(ctx, t, "doStdDesigning 入口拦截到 frozen 任务尝试进入 DESIGNING。", "task=" + t.id + ", target_module=" + (ts.target_module ?? ""));
    return "stop";
  }
  const d = defaultsOf(ctx, t.id);
  const wt = wtOf(t);
  const targetModule = ts.target_module!;
  const designCli = ts.design_cli ?? d.design_cli ?? "agy";
  const designAgentId = ts.design_agent_id ?? d.design_agent_id ?? (designCli === "claude" ? "claude-code" : "agy-design");
  const designModel = ts.design_model ?? d.design_model;
  const designEffort = ts.design_effort ?? d.design_effort;
  const designTimeoutSec = d.design_timeout_sec ?? DEFAULT_STD_DESIGN_TIMEOUT_SEC;

  const startTip = t.stageStartStage === "DESIGNING" && t.stageStartHead !== undefined ? t.stageStartHead : headOf(wt);
  t.stageStartStage = "DESIGNING";
  t.stageStartHead = startTip;
  save(ctx, t);

  writeStdDesignContext(wt, { task: t.id, handoff: ts.handoff_path, targetModule, tip: startTip });

  let currentNotes: string[] = [...t.pendingNotes];
  const maxAttempts = Math.max(0, d.max_preflight_retries) + 1;
  const gateTimings: GateTiming[] = [];
  const gateEnv: GateEnv = { runner: ctx.runner, repoRoot: ctx.root, log: (s) => log(ctx, t.id + "：[蓝图门禁] " + s), timings: gateTimings };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const pctx = promptCtx(ctx, t, designAgentId, currentNotes);
    const call = await callAgent(ctx, t, {
      cli: designCli,
      agentId: designAgentId,
      cwd: wt,
      timeoutSec: designTimeoutSec,
      field: "reviewSessionId",
      resume: "DESIGNING",
      ...(designModel === undefined ? {} : { model: designModel }),
      ...(designEffort === undefined ? {} : { effort: designEffort }),
      env: acceptHookEnv(wt),
      prompt: promptStdDesigning(pctx, { targetModule, rework: t.reworkCount > 0 || attempt > 0 }),
    });
    if (call === null) return "stop";
    const r = call.receipt;
    if (r.verdict === "NEED_HUMAN") {
      addStepLog(t, {
        at: iso(ctx), stage: "DESIGNING", title: "蓝图设计（等待用户裁定）", actor: designAgentId,
        ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
        ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
        agentMs: call.agentMs, testMs: 0, humanNote: r.human_note ?? r.summary, links: [],
        ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
        ...(call.turns === undefined ? {} : { turns: call.turns }),
        ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
      });
      if (r.human_gate !== undefined) await blockFromReceipt(ctx, t, r, "DESIGNING");
      else await blockSafe(ctx, t, { gate: "SPEC_RULING", title: "设计线请求人工裁定", resume: "DESIGNING", background: r.summary, evidence: r.summary });
      return "stop";
    }
    if (r.verdict !== "PASS" && r.verdict !== "PASS_WITH_NOTES") {
      addStepLog(t, {
        at: iso(ctx), stage: "DESIGNING", title: "蓝图设计（回执 verdict 非法：" + r.verdict + "）", actor: designAgentId,
        ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
        ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
        agentMs: call.agentMs, testMs: 0, humanNote: "DESIGNING 阶段收到非法回执 verdict=" + r.verdict + "：" + r.summary, links: [],
        ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
        ...(call.turns === undefined ? {} : { turns: call.turns }),
        ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
      });
      addIssue(ctx, t, "DESIGNING 非法回执", "verdict=" + r.verdict + "：" + r.summary);
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "DESIGNING 回执 verdict 非法（" + r.verdict + "）",
        resume: "DESIGNING",
        background: "DESIGNING 阶段只允许返回 PASS / PASS_WITH_NOTES / NEED_HUMAN，实际收到 " + r.verdict + "，已失败关闭停下。",
        evidence: r.summary,
        note: "DESIGNING 非法回执",
      });
      return "stop";
    }

    const tGate0 = nowOf(ctx).getTime();
    const gate = await runStdBlueprintGate(gateEnv, wt, {
      taskId: t.id,
      targetModule,
      startTip,
      handoffRel: ts.handoff_path,
      batchDirRel: batchDirRel(ctx.spec.batch_id),
      ...(ctx.opts.stdJennyScriptPath === undefined ? {} : { jennyScriptPath: ctx.opts.stdJennyScriptPath }),
    });
    const gateMs = Math.max(0, nowOf(ctx).getTime() - tGate0);
    t.testMsTotal = (t.testMsTotal ?? 0) + gateMs;

    if (gate.ok) {
      removeStdDesignContext(wt);
      const bpHead = headOf(wt);
      t.lastCommit = shortOf(bpHead);
      t.measurements["blueprint_commit"] = bpHead;
      t.measurements["blueprint_gate"] = gate.summary;
      clearStageStartHead(t);
      t.pendingNotes = [];
      addStepLog(t, {
        at: iso(ctx), stage: "DESIGNING", title: "蓝图设计完成（" + targetModule + ".jni）", actor: designAgentId,
        ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
        ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
        agentMs: call.agentMs, testMs: gateMs, humanNote: r.human_note ?? r.summary,
        commit: shortOf(bpHead), links: [targetModule + ".jni"],
        ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
        ...(call.turns === undefined ? {} : { turns: call.turns }),
        ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
      });
      markStep(ctx, t, "design", { commit: shortOf(bpHead), note: gate.summary });
      save(ctx, t);
      if (ctx.spec.auto_push_work_branch) {
        const pe = await tryPush(ctx, t);
        if (pe !== null) addIssue(ctx, t, "推送失败", pe);
      }
      if (ts.confirm_blueprint === true) {
        await blockSafe(ctx, t, {
          targetState: "BLUEPRINT_REVIEW",
          gate: "SPEC_RULING",
          title: "审阅 .jni 蓝图（" + targetModule + ".jni）",
          resume: "IMPLEMENTING",
          background: "DESIGNING 阶段已完成 " + targetModule + ".jni 并通过蓝图门禁（" + gate.summary + "）。本单启用了 confirm_blueprint，请审阅后决定放行编码或退回修订。",
          evidence: "目标蓝图：" + targetModule + ".jni\n提交：" + shortOf(bpHead) + "\n门禁结果：" + gate.summary,
          options: [
            { key: "A", label: "A（推荐）：蓝图确认通过，进入 IMPLEMENTING 打包编码环", pros_cons: "原位脱敏 .jni 并启动 std_factory 编码闭环。", action: "resume", resume: "IMPLEMENTING" },
            { key: "B", label: "B：退回 DESIGNING 修订蓝图", pros_cons: "带着你的修改建议回到设计线修订 .jni。", action: "resume", resume: "DESIGNING" },
            { key: "C", label: "C：暂停，等你人工处理", pros_cons: "保持 BLUEPRINT_REVIEW 等待后续 decide。", action: "hold" },
          ],
          note: "等待蓝图人工确认",
        });
        return "stop";
      }
      transition(ctx, t, "IMPLEMENTING", "蓝图门禁通过（" + gate.summary + "），进入 std_factory 编码环");
      return "continue";
    }

    const detailParts: string[] = [];
    if (gate.violations.length > 0) detailParts.push("写范围违规：\n" + gate.violations.map((v) => "  - " + v).join("\n"));
    if (!gate.fc1Ok) detailParts.push("FC-1 蓝图校验失败：" + (gate.fc1Reason ?? "缺非空 jenny_decl / jenny_test"));
    if (gate.fc1Ok && (gate.checkCode !== 0 || gate.errorCount > 0)) detailParts.push("jenny check --gc-policy=forbid 失败：\n" + gate.checkTail);
    const failDetails = detailParts.join("\n\n");

    if (attempt + 1 < maxAttempts) {
      addIssue(ctx, t, "蓝图门禁重试", gate.summary);
      currentNotes = ["蓝图门禁未通过（" + gate.summary + "），请按以下问题修复并提交（注意不要创建 .jn 文件）：\n" + failDetails];
      continue;
    }

    addStepLog(t, {
      at: iso(ctx), stage: "DESIGNING", title: "蓝图门禁失败", actor: designAgentId,
      ...(call.modelUsed === undefined ? {} : { model: call.modelUsed }),
      ...(call.effortUsed === undefined ? {} : { effort: call.effortUsed }),
      agentMs: call.agentMs, testMs: gateMs, humanNote: "蓝图门禁连续失败：" + gate.summary, links: [],
      ...(call.usageDelta === undefined ? {} : { usageDelta: call.usageDelta }),
      ...(call.turns === undefined ? {} : { turns: call.turns }),
      ...(call.costUsdDelta === undefined ? {} : { costUsdDelta: call.costUsdDelta }),
    });
    addIssue(ctx, t, "蓝图门禁失败", gate.summary + "：" + failDetails);
    await blockSafe(ctx, t, {
      gate: "RUNTIME_ERROR",
      title: "DESIGNING 蓝图门禁未通过（" + gate.summary + "）",
      resume: "DESIGNING",
      background: "DESIGNING 连续 " + maxAttempts + " 次未通过蓝图门禁（STD_DESIGN_WRITE_RULES / FC-1 / jenny check --gc-policy=forbid）。",
      evidence: failDetails,
      note: "蓝图门禁失败",
    });
    return "stop";
  }
  return "stop";
}

async function doStdImplementing(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const ts = taskSpec(ctx, t.id);
  const d = defaultsOf(ctx, t.id);
  const wt = wtOf(t);
  const targetModule = ts.target_module!;
  const bpMode = effectiveBlueprintMode(ctx.spec, ts);
  const effBase = effectiveBaseRef(ctx);
  // 确保离开 DESIGNING 后写限制上下文已清除，允许合法落盘 .jn；frozen 模式同步写入/维持 jenny-std-frozen.json
  removeStdDesignContext(wt);
  if (bpMode === "frozen") {
    const mb = git(wt, ["merge-base", effBase, "HEAD"]).out.trim();
    if (mb === "") {
      addIssue(ctx, t, "FC-3 入口拦截", "无法计算相对基准 " + effBase + " 的 merge-base");
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "FC-3 入口硬拦截：无法定位基准 merge-base",
        resume: "IMPLEMENTING",
        background: "frozen 模式下进入编码环前无法计算相对 " + effBase + " 的 merge-base，按失败关闭策略拒绝启动编码环。",
        evidence: "baseRef=" + effBase + ", HEAD=" + shortOf(headOf(wt)),
        note: "FC-3 入口 merge-base 失败",
      });
      return "stop";
    }
    const targetJniRel = targetModule + ".jni";
    const targetJniAbs = join(wt, targetJniRel);
    const baseBlob = gitBlobBuffer(wt, mb, targetJniRel);
    if (baseBlob === null || !existsSync(targetJniAbs) || Buffer.compare(baseBlob, readFileSync(targetJniAbs)) !== 0) {
      addIssue(ctx, t, "FC-3 入口蓝图不一致", targetJniRel + " 磁盘字节与 merge-base(" + shortOf(mb) + ") 不一致（可能存在上次 SIGKILL 残留的脱敏 .jni）");
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "FC-3 入口硬拦截：目标蓝图与基准字节不一致",
        resume: "IMPLEMENTING",
        background: "进入打包编码环读取 originalJniBuf 前检测到工作树 " + targetJniRel + " 与 merge-base " + shortOf(mb) + " 存在字节差异（可能为上次进程异常中断残留的脱敏 .jni 或未授权篡改），已按 FC-3 失败关闭中止。",
        evidence: "merge-base=" + shortOf(mb) + ", file=" + targetJniRel,
        note: "FC-3 入口蓝图不一致",
      });
      return "stop";
    }
    const preCheck = findFrozenBlueprintViolations(wt, effBase);
    if (preCheck.violations.length > 0) {
      addIssue(ctx, t, "FC-3 入口蓝图篡改拦截", preCheck.violations.join("；"));
      await blockSafe(ctx, t, {
        gate: "RUNTIME_ERROR",
        title: "FC-3 入口硬拦截：frozen 模式下检测到蓝图或清单未授权变更",
        resume: "IMPLEMENTING",
        background: "进入编码环前检测到相对 merge-base " + shortOf(preCheck.mergeBase) + " 存在禁止修改的蓝图或清单文件，已失败关闭中止。",
        evidence: preCheck.violations.join("\n"),
        note: "FC-3 入口蓝图篡改拦截",
      });
      return "stop";
    }
    writeStdFrozenContext(wt, {
      task: t.id,
      handoff: ts.handoff_path,
      targetModule,
      baseTip: mb,
      batchDirRel: batchDirRel(ctx.spec.batch_id),
    });
  }

  const designCommit = t.measurements["blueprint_commit"] ?? headOf(wt);
  const modelName = d.impl_model ?? "default";
  const baseLabel = "primary-" + d.impl_cli + "-" + modelName;
  const reworkSuffix = t.reworkCount > 0 ? "-rework" + t.reworkCount : "";
  const retrySuffix = t.preflightRetries > 0 ? "-pfretry" + t.preflightRetries : "";
  const coderLabel = baseLabel + reworkSuffix + retrySuffix;
  const shadowMatrix = t.reworkCount > 0 ? [] : (ts.impl_matrix ?? d.impl_matrix ?? []);
  const commitAgent = d.impl_cli === "openai-chat" && d.impl_agent_id === "agy-code" ? "api-code" : d.impl_agent_id;
  const apiBaseUrl = ts.impl_api_base_url ?? d.impl_api_base_url;
  const apiKeyEnv = ts.impl_api_key_env ?? d.impl_api_key_env;
  const prefixTier = ts.prefix_tier ?? d.prefix_tier ?? DEFAULT_STD_PREFIX_TIER;

  const attemptsBefore = readTaskAttempts(ctx.root, ctx.spec.batch_id, t.id).length;
  const t0 = nowOf(ctx).getTime();

  const loopRes = await runPackedModuleCodingLoop({
    repoRoot: ctx.root,
    worktreePath: wt,
    batchId: ctx.spec.batch_id,
    taskId: t.id,
    targetModule,
    batchAllowedApiHosts: extractBatchAllowedApiHosts(ctx.spec),
    ...(ctx.spec.defaults.max_batch_cost_usd === undefined ? {} : { maxBatchCostUsd: ctx.spec.defaults.max_batch_cost_usd }),
    primary: {
      label: coderLabel,
      cli: d.impl_cli,
      model: modelName,
      ...(d.impl_effort === undefined ? {} : { effort: d.impl_effort }),
      prefixTier,
      ...(apiBaseUrl === undefined ? {} : { apiBaseUrl }),
      ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
      ...(d.impl_temperature === undefined ? {} : { temperature: d.impl_temperature }),
      ...(d.impl_max_tokens === undefined ? {} : { maxTokens: d.impl_max_tokens }),
      maxCompileHealRounds: d.max_compile_heal_rounds ?? DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS,
      maxBlindHealRounds: d.max_blind_heal_rounds ?? DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS,
      timeoutSec: d.impl_timeout_sec,
    },
    shadowMatrix,
    queue: ctx.stdQueue,
    costTracker: ctx.stdCostTracker,
    ...(ctx.opts.stdSessionFactory === undefined ? {} : { sessionFactory: ctx.opts.stdSessionFactory }),
    ...(ctx.opts.stdCompilerRunner === undefined ? {} : { compilerRunner: ctx.opts.stdCompilerRunner }),
    ...(ctx.opts.stdJennyScriptPath === undefined ? {} : { jennyScriptPath: ctx.opts.stdJennyScriptPath }),
    ...(t.pendingNotes.length === 0 ? {} : { extraPromptNotes: [...t.pendingNotes] }),
    ...(t.reworkCount > 0 || t.preflightRetries > 0 ? { includeExistingJnInPrompt: true } : {}),
    rollbackPrimaryOnFailure: true,
    now: () => iso(ctx),
  });

  const elapsedMs = Math.max(0, nowOf(ctx).getTime() - t0);
  t.agentMsTotal = (t.agentMsTotal ?? 0) + elapsedMs;

  // 仅把本轮新增的遥测记录累计到任务账单（防返工重复累加）
  const newAttempts = readTaskAttempts(ctx.root, ctx.spec.batch_id, t.id).slice(attemptsBefore);
  let stepUsage: TokenUsage | undefined;
  let stepCostUsd = 0;
  let stepTurns = 0;
  for (const a of newAttempts) {
    if (a.phase === "shadow_final_eval") continue;
    const delta = applyTelemetryDelta(t, a.cli, undefined, {
      ...(a.usage === null ? {} : { usage: a.usage }),
      ...(a.cost_usd === null ? {} : { costUsd: a.cost_usd }),
      model: a.model,
      numTurns: 1,
    });
    if (delta.usageDelta !== undefined) stepUsage = stepUsage === undefined ? { ...delta.usageDelta } : addUsage(stepUsage, delta.usageDelta);
    if (delta.costUsdDelta !== undefined) stepCostUsd += delta.costUsdDelta;
    stepTurns += 1;
  }
  if (loopRes.metrics.length > 0) {
    t.measurements["std_coder_metrics"] = formatStdCoderMetricsSummary(loopRes.metrics);
  }
  save(ctx, t);

  if (loopRes.status === "REPORTED_ISSUE") {
    const ri = loopRes.reportIssue;
    const summaryText = ri === null
      ? "编码器上报 report_issue"
      : "[" + ri.issue_kind + "] " + ri.missing_or_conflict + " — " + ri.detail;
    const taskLogRel = appendOrCreateStdTaskLog(wt, t.id, targetModule, "编码器诚实上报问题（REPORT_ISSUE）", [
      "- **编码器**：`" + coderLabel + "`（" + d.impl_cli + " / " + modelName + "）",
      "- **问题类型**：`" + (ri?.issue_kind ?? "UNKNOWN") + "`",
      "- **缺失或冲突**：" + (ri?.missing_or_conflict ?? "—"),
      "- **详细说明**：" + (ri?.detail ?? "—"),
    ]);
    const riCommitSha = commitPaths(
      ctx,
      t,
      commitAgent,
      "docs(tasks): 记录编码器上报问题（REPORT_ISSUE）",
      [taskLogRel],
    );
    addStepLog(t, {
      at: iso(ctx), stage: "IMPLEMENTING", title: "编码器上报问题（REPORT_ISSUE）", actor: commitAgent,
      model: modelName, agentMs: elapsedMs, testMs: 0, humanNote: "编码器诚实中止并上报问题：" + summaryText,
      ...(riCommitSha === null ? {} : { commit: riCommitSha }),
      links: [taskLogRel],
      ...(stepUsage === undefined ? {} : { usageDelta: stepUsage }),
      ...(stepTurns === 0 ? {} : { turns: stepTurns }),
      ...(stepCostUsd === 0 ? {} : { costUsdDelta: stepCostUsd }),
    });
    addIssue(ctx, t, "编码器上报问题", summaryText);
    await blockSafe(ctx, t, {
      gate: "SPEC_RULING",
      title: "编码器上报 " + (ri?.issue_kind ?? "REPORT_ISSUE") + "，请裁定",
      resume: bpMode === "frozen" ? "IMPLEMENTING" : "DESIGNING",
      background: "std_factory 编码环主编码器（" + coderLabel + "）诚实中止并上报上下文/契约问题：" + summaryText,
      evidence: "目标模块：" + targetModule + "\n" + summaryText,
      options: bpMode === "frozen"
        ? [
            { key: "A", label: "A（推荐）：暂停，人工交互修订并重新冻结 .jni 后处理", pros_cons: "本单处于 frozen 模式，禁止自动 DESIGNING；保持现场交人工修订冻结蓝图。", action: "hold" },
            { key: "B", label: "B：保持冻结蓝图不变，退回 IMPLEMENTING 重试", pros_cons: "带着你的补充说明重新运行打包编码环。", action: "resume", resume: "IMPLEMENTING" },
            { key: "C", label: "C：终止本单", pros_cons: "终止本单，待重新冻结蓝图入库后重开批次。", action: "abort" },
          ]
        : [
            { key: "A", label: "A（推荐）：退回 DESIGNING 补齐蓝图契约或依赖声明", pros_cons: "交蓝图设计线修订 .jni 后重新进入编码环。", action: "resume", resume: "DESIGNING" },
            { key: "B", label: "B：保持蓝图不变，退回 IMPLEMENTING 重试", pros_cons: "带着你的补充说明重新运行打包编码环。", action: "resume", resume: "IMPLEMENTING" },
            { key: "C", label: "C：暂停，等你人工处理", pros_cons: "保持暂停，保留现场与遥测。", action: "hold" },
          ],
      note: "编码器上报 report_issue",
    });
    return "stop";
  }

  if (loopRes.status === "PASSED") {
    // FC-3 硬断言：frozen 模式按 merge-base 核验全仓 .jni / Tapestry.toml / CHECKLIST.md 零字节改动（含工作树未暂存与未追踪）；
    // design 模式保持原 DESIGNING 提交态目标 .jni 比对
    if (bpMode === "frozen") {
      const fc3 = findFrozenBlueprintViolations(wt, effBase);
      if (fc3.violations.length > 0) {
        addIssue(ctx, t, "FC-3 蓝图篡改拦截", fc3.violations.join("；"));
        await blockSafe(ctx, t, {
          gate: "RUNTIME_ERROR",
          title: "FC-3 硬拦截：frozen 模式下检测到蓝图或清单未授权变更",
          resume: "IMPLEMENTING",
          background: "编码环结束后检测到相对 merge-base（" + shortOf(fc3.mergeBase) + "）存在被禁止修改的 .jni / Tapestry.toml / CHECKLIST.md 文件，按 FC-3 铁锁强制中止。",
          evidence: fc3.violations.join("\n"),
          note: "FC-3 蓝图篡改拦截",
        });
        return "stop";
      }
    } else {
      const jniDiff = git(wt, ["diff", "--quiet", designCommit, "--", targetModule + ".jni"]);
      if (jniDiff.code !== 0) {
        addIssue(ctx, t, "FC-3 蓝图篡改拦截", targetModule + ".jni 相对 DESIGNING 提交 " + shortOf(designCommit) + " 存在未授权变更");
        await blockSafe(ctx, t, {
          gate: "RUNTIME_ERROR",
          title: "FC-3 硬拦截：编码阶段意外修改了目标蓝图 .jni",
          resume: "IMPLEMENTING",
          background: "编码环结束后检测到 " + targetModule + ".jni 与 DESIGNING 提交态（" + shortOf(designCommit) + "）存在差异，按 FC-3 铁锁强制中止。",
          evidence: git(wt, ["diff", "--stat", designCommit, "--", targetModule + ".jni"]).out.trim() || targetModule + ".jni 已变化",
          note: "FC-3 蓝图篡改拦截",
        });
        return "stop";
      }
    }

    const metricsLine = formatStdCoderMetricsSummary(loopRes.metrics);
    const sectionTitle = t.reworkCount > 0 ? "打包编码实测记录（返工第 " + t.reworkCount + " 轮）" : "打包编码实测记录";
    const taskLogRel = appendOrCreateStdTaskLog(wt, t.id, targetModule, sectionTitle, [
      "- **主编码器**：`" + coderLabel + "`（`" + d.impl_cli + "` / `" + modelName + "`）",
      "- **编译自愈轮次**：" + loopRes.compileHealUsed + "；**揭盲自愈轮次**：" + loopRes.blindHealUsed,
      "- **编码器指标汇总**：" + (metricsLine || "—"),
      "- **产物路径**：`" + loopRes.targetJnRelPath + "`（SHA-256 `" + (loopRes.finalJnSha256 ?? "—").slice(0, 16) + "`）",
    ]);

    const summaryHeading = t.reworkCount > 0 ? "## 完成情况汇总（返工）" : "## 完成情况汇总";
    appendToHandoff(wt, ts.handoff_path, [
      "---",
      "",
      summaryHeading,
      "",
      "- **状态：** 🔎 自检通过，待独立验收",
      "- **Agent 和时间：** " + commitAgent + "，" + dateOf(ctx),
      "- **目标模块：** `" + targetModule + "`（`" + loopRes.targetJnRelPath + "`）",
      "- **实测指标：** " + (metricsLine || "编译自愈 " + loopRes.compileHealUsed + " 轮，揭盲自愈 " + loopRes.blindHealUsed + " 轮"),
    ].join("\n"));

    const commitSha = commitPaths(
      ctx,
      t,
      commitAgent,
      "feat(std): 实现 " + targetModule + ".jn（" + coderLabel + "）",
      [loopRes.targetJnRelPath, taskLogRel, ts.handoff_path],
    );
    t.pendingNotes = [];
    addStepLog(t, {
      at: iso(ctx), stage: "IMPLEMENTING",
      title: t.reworkCount > 0 ? "打包编码返工完成（" + coderLabel + "）" : "打包编码完成（" + coderLabel + "）",
      actor: commitAgent, model: modelName, agentMs: elapsedMs, testMs: 0,
      humanNote: "打包编码闭环通过（编译自愈 " + loopRes.compileHealUsed + " 轮，揭盲自愈 " + loopRes.blindHealUsed + " 轮）。" + (metricsLine ? "指标：" + metricsLine : ""),
      ...(commitSha === null ? {} : { commit: commitSha }),
      links: [loopRes.targetJnRelPath, taskLogRel],
      ...(stepUsage === undefined ? {} : { usageDelta: stepUsage }),
      ...(stepTurns === 0 ? {} : { turns: stepTurns }),
      ...(stepCostUsd === 0 ? {} : { costUsdDelta: stepCostUsd }),
    });
    markStep(ctx, t, "impl", { ...(commitSha === null ? {} : { commit: commitSha }), note: metricsLine || "PASSED" });
    transition(ctx, t, "PREFLIGHT", "打包编码闭环通过（" + coderLabel + "），进入 std_factory 轻量预检", [], commitAgent);
    return "continue";
  }

  // FAILED_COMPILE / FAILED_BLIND_TEST / FAILED_TRANSPORT / FAILED_MALFORMED
  const failReason =
    loopRes.error ??
    (loopRes.status === "FAILED_COMPILE" ? (loopRes.lastCheckFeedback?.healPrompt ?? "编译自愈耗尽仍未通过") :
      loopRes.status === "FAILED_BLIND_TEST" ? (loopRes.lastBlindSummary?.summaryText ?? "揭盲测试自愈耗尽仍未通过") :
        "编码闭环失败（" + loopRes.status + "）");
  addStepLog(t, {
    at: iso(ctx), stage: "IMPLEMENTING", title: "打包编码失败（" + loopRes.status + "）", actor: commitAgent,
    model: modelName, agentMs: elapsedMs, testMs: 0, humanNote: "打包编码闭环失败（" + loopRes.status + "）：" + failReason.slice(0, 160),
    links: [],
    ...(stepUsage === undefined ? {} : { usageDelta: stepUsage }),
    ...(stepTurns === 0 ? {} : { turns: stepTurns }),
    ...(stepCostUsd === 0 ? {} : { costUsdDelta: stepCostUsd }),
  });
  addIssue(ctx, t, "打包编码失败", loopRes.status + "：" + failReason);
  await blockSafe(ctx, t, {
    gate: "RUNTIME_ERROR",
    title: "std_factory 编码闭环失败（" + loopRes.status + "）",
    resume: "IMPLEMENTING",
    background: "编码器 `" + coderLabel + "` 在目标模块 `" + targetModule + "` 上返回 `" + loopRes.status + "`（编译自愈 " + loopRes.compileHealUsed + " 轮，揭盲自愈 " + loopRes.blindHealUsed + " 轮）。",
    evidence: failReason,
    note: "编码闭环失败（" + loopRes.status + "）",
  });
  return "stop";
}

async function doStdPreflight(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  const ts = taskSpec(ctx, t.id);
  const d = defaultsOf(ctx, t.id);
  const wt = wtOf(t);
  const targetModule = ts.target_module!;
  const stdTestCmd = ts.std_test_cmd ?? d.std_test_cmd;

  fetchBase(ctx);
  const effBase = effectiveBaseRef(ctx);
  alignBaseBeforePreflight(ctx, t);

  const pfTimings: GateTiming[] = [];
  const env: GateEnv = { runner: ctx.runner, repoRoot: ctx.root, log: (s) => log(ctx, t.id + "：[std 预检] " + s), timings: pfTimings };
  const t0 = nowOf(ctx).getTime();
  const res = await runStdPreflightGate(env, wt, {
    taskId: t.id,
    targetModule,
    handoffRel: ts.handoff_path,
    baseRef: effBase,
    batchDirRel: batchDirRel(ctx.spec.batch_id),
    blueprintMode: effectiveBlueprintMode(ctx.spec, ts),
    ...(stdTestCmd === undefined ? {} : { stdTestCmd }),
    ...(ctx.opts.stdJennyScriptPath === undefined ? {} : { jennyScriptPath: ctx.opts.stdJennyScriptPath }),
  });
  const testMs = Math.max(0, nowOf(ctx).getTime() - t0);
  t.testMsTotal = (t.testMsTotal ?? 0) + testMs;
  t.measurements["std_preflight"] = res.summary;
  if (pfTimings.length > 0) t.measurements["预检分步耗时"] = renderTimings(pfTimings);

  if (res.ok) {
    if (ctx.spec.auto_push_work_branch) {
      const pe = await tryPush(ctx, t);
      if (pe !== null) {
        await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "推送工作分支失败", resume: "PREFLIGHT", background: "std 预检通过但推送 " + t.branch + " 失败。", evidence: pe });
        return "stop";
      }
    }
    addStepLog(t, {
      at: iso(ctx), stage: "PREFLIGHT", title: "std_factory 轻量预检通过", actor: "orchestrator",
      agentMs: 0, testMs, humanNote: "std_factory 轻量预检全绿：" + res.summary + "，已推送分支等待独立验收。",
      ...(t.lastCommit === null ? {} : { commit: t.lastCommit }), links: [],
    });
    markStep(ctx, t, "preflight", { note: res.summary });
    transition(ctx, t, "ACCEPTING", "std_factory 轻量预检全绿：" + res.summary);
    return "continue";
  }

  addStepLog(t, {
    at: iso(ctx), stage: "PREFLIGHT", title: res.scopeViolations.length > 0 ? "FC-5 范围守卫拦截" : "std_factory 轻量预检未通过",
    actor: "orchestrator", agentMs: 0, testMs,
    humanNote: res.scopeViolations.length > 0
      ? "FC-5 拦截到越界修改：" + res.scopeViolations.join("；")
      : "std_factory 预检未通过：" + res.summary,
    links: [],
  });

  if (res.scopeViolations.length === 0 && t.preflightRetries < d.max_preflight_retries) {
    t.preflightRetries += 1;
    t.pendingNotes = ["std_factory 预检未通过（重试 " + t.preflightRetries + "/" + d.max_preflight_retries + "），请针对以下问题修复：\n" + res.failureDetail];
    addIssue(ctx, t, "std 预检失败", res.summary);
    transition(ctx, t, "IMPLEMENTING", "std_factory 预检失败，自动退回编码环自修（第 " + t.preflightRetries + " 次重试）");
    return "continue";
  }

  addIssue(ctx, t, res.scopeViolations.length > 0 ? "FC-5 越界拦截" : "std 预检失败", res.summary + "\n" + res.failureDetail);
  await blockSafe(ctx, t, {
    gate: "RUNTIME_ERROR",
    title: res.scopeViolations.length > 0 ? "FC-5 范围守卫拦截（越界修改）" : "std_factory 预检连续失败",
    resume: "IMPLEMENTING",
    background: res.scopeViolations.length > 0
      ? "std_factory 任务相对基准的改动触发 FC-5 范围守卫失败关闭拦截：" + res.scopeViolations.join("；")
      : "std_factory 轻量预检未通过且已达重试上限（" + d.max_preflight_retries + " 次）：" + res.summary,
    evidence: res.failureDetail,
    note: res.scopeViolations.length > 0 ? "FC-5 越界拦截" : "std 预检失败",
  });
  return "stop";
}

export async function stepTask(ctx: OrchContext, t: TaskRunState): Promise<StepOutcome> {
  try {
    switch (t.state) {
      case "PENDING": return await doPending(ctx, t);
      case "PREPARE": return await doPrepare(ctx, t);
      case "DESIGNING":
        if (ctx.spec.workflow !== "std_factory") {
          transition(ctx, t, "STEP0_IMPL", "非 std_factory 批次不支持 DESIGNING，自动纠正为 STEP0_IMPL");
          return await doStep0Impl(ctx, t);
        }
        if (effectiveBlueprintMode(ctx.spec, taskSpec(ctx, t.id)) === "frozen") {
          await blockFrozenDesigningAttempt(ctx, t, "stepTask 拦截到 frozen 模式任务进入 DESIGNING。", "task=" + t.id);
          return "stop";
        }
        return await doStdDesigning(ctx, t);
      case "BLUEPRINT_REVIEW": return "stop";
      case "STEP0_IMPL": return await doStep0Impl(ctx, t);
      case "STEP0_REVIEW": return await doStep0Review(ctx, t);
      case "IMPLEMENTING": return ctx.spec.workflow === "std_factory" ? await doStdImplementing(ctx, t) : await doImplementing(ctx, t);
      case "PREFLIGHT": return ctx.spec.workflow === "std_factory" ? await doStdPreflight(ctx, t) : await doPreflight(ctx, t);
      case "ACCEPTING": return await doAccepting(ctx, t);
      case "READY_TO_MERGE": return await doReadyToMerge(ctx, t);
      case "MERGED": return "merged";
      default: return "stop";
    }
  } catch (e) {
    if (e instanceof StopSignal) throw e;
    if (t.state === "BLOCKED_HUMAN") throw e;
    const msg = e instanceof Error ? (e.stack ?? e.message) : String(e);
    await blockSafe(ctx, t, { gate: "RUNTIME_ERROR", title: "编排器内部异常（" + t.state + "）", resume: t.state, background: "阶段 " + t.state + " 里出现未预期的异常，已停下并保留现场。", evidence: msg.split("\n").slice(0, 8).join("\n"), note: "内部异常" });
    return "stop";
  }
}

// ---------------------------------------------------------------------------
// run：串行推进整个批次
// ---------------------------------------------------------------------------

export interface RunSummary {
  stopped: boolean;
  /** 停在哪张单、什么状态 */
  at: { task: string; state: TaskState } | null;
  allDone: boolean;
}

export async function runBatch(ctx: OrchContext): Promise<RunSummary> {
  try {
    fetchBase(ctx);
    for (const spec of ctx.spec.tasks) {
      const t = ctx.state.tasks[spec.id]!;
      if (t.state === "MERGED" || t.state === "ABORTED") continue;
      for (;;) {
        if ((t.state as TaskState) === "MERGED") break;
        const out = await stepTask(ctx, t);
        if (out === "merged") break;
        if (out === "stop") return { stopped: false, at: { task: t.id, state: t.state }, allDone: false };
      }
    }
    return { stopped: false, at: null, allDone: true };
  } catch (e) {
    if (e instanceof StopSignal) {
      const cur = ctx.spec.tasks.map((s) => ctx.state.tasks[s.id]!).find((x) => x.state !== "MERGED" && x.state !== "ABORTED");
      return { stopped: true, at: cur === undefined ? null : { task: cur.id, state: cur.state }, allDone: false };
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// decide / retry / abort
// ---------------------------------------------------------------------------

export interface DecisionInput {
  choice: string;
  note?: string;
  actor?: string;
}

export interface ApplyDecisionResult {
  state: BatchState;
  action: "resume" | "hold" | "abort" | null;
  error?: string;
}

/**
 * 决策落盘（纯函数，不碰磁盘、不起子进程）：校验任务确在 BLOCKED_HUMAN、选项存在，返回新的批次状态。
 * resume → 回到暂停前的阶段（说明追加进下次实施调用的补充）；abort → 终止；hold → 只记录、保持暂停。
 * V2 的 Lark WS 回复直接调用它（设计 §5.4）。
 */
export function applyDecision(
  stateIn: BatchState,
  taskId: string,
  d: DecisionInput,
  nowIso: string,
  spec?: BatchSpec,
): ApplyDecisionResult {
  const state = structuredClone(stateIn);
  const t = state.tasks[taskId];
  if (t === undefined) return { state: stateIn, action: null, error: "批次里没有任务 " + taskId };
  if ((t.state !== "BLOCKED_HUMAN" && t.state !== "BLUEPRINT_REVIEW") || t.block === null) return { state: stateIn, action: null, error: "任务 " + taskId + " 当前是 " + t.state + "，不在 BLOCKED_HUMAN / BLUEPRINT_REVIEW，没有待决策的决策单" };
  const prevState = t.state;
  if (t.block.decision !== undefined && t.block.decision.action !== "hold") return { state: stateIn, action: null, error: "决策单 Q" + t.block.question + " 已拍板" };
  const key = d.choice.trim().toUpperCase();
  const opt = t.block.options.find((o) => o.key.toUpperCase() === key);
  if (opt === undefined) return { state: stateIn, action: null, error: "选项 " + d.choice + " 不存在，可选：" + t.block.options.map((o) => o.key).join(" / ") };
  const action = opt.action ?? (/暂停|hold/i.test(opt.label) ? "hold" : "resume");
  if (action === "resume" && spec !== undefined && spec.workflow === "std_factory") {
    const ts = spec.tasks.find((x) => x.id === taskId);
    const targetResume = opt.resume ?? t.block.resume;
    if (ts !== undefined && effectiveBlueprintMode(spec, ts) === "frozen" && (targetResume === "DESIGNING" || targetResume === "BLUEPRINT_REVIEW")) {
      return {
        state: stateIn,
        action: null,
        error: "frozen 模式下禁止通过决策恢复到 " + targetResume + " 阶段（冻结蓝图只读，须人工修订并重新冻结 .jni 后处理）",
      };
    }
  }
  const note = d.note ?? "";
  const actor = d.actor ?? "human";
  t.block.decision = { choice: opt.key, note, actor, at: nowIso, action };
  const entry = t.decisionLog.find((x) => x.question === t.block!.question);
  if (entry !== undefined) { entry.status = "已拍板"; entry.choice = opt.key; entry.choiceLabel = opt.label; entry.note = note; }
  if (action === "hold") {
    t.history.push({ at: nowIso, from: prevState, to: prevState, note: "决策 Q" + t.block.question + "：选 " + opt.key + "（保持暂停）" + (note === "" ? "" : "；" + note) });
  } else if (action === "abort") {
    t.history.push({ at: nowIso, from: prevState, to: "ABORTED", note: "决策 Q" + t.block.question + "：选 " + opt.key + "（终止）" + (note === "" ? "" : "；" + note) });
    t.state = "ABORTED";
  } else {
    t.pendingNotes.push("用户决策 Q" + t.block.question + "（" + GATE_LABEL[t.block.gate_type] + "）：选 " + opt.key + "——" + opt.label + (note === "" ? "" : "。说明：" + note) + "（决策单 " + t.block.decisionFile + "）");
    const resume = opt.resume ?? t.block.resume;
    if (resume === "PENDING" && t.block.keepPrestartChecks !== true) t.prestartApproved = true;
    // 验收阶段挂起后由人工决策退回实施/设计（如 SOUNDNESS_REDLINE / 验收挂红）：推进返工轮次并清零预检重试，确保复核轮写“## 复核结论”与 _rework 报告（P27）。
    // 只认“挂起时正处于 ACCEPTING”：返工轮内实施线上抛 NEED_HUMAN 后续跑仍是同一轮，不得再记一轮
    if ((resume === "IMPLEMENTING" || resume === "DESIGNING" || resume === "STEP0_IMPL") && (t.block.raisedIn ?? blockedFrom(t)) === "ACCEPTING") {
      t.reworkCount++;
      t.preflightRetries = 0;
    }
    t.history.push({ at: nowIso, from: prevState, to: resume, note: "决策 Q" + t.block.question + "：选 " + opt.key + "，续跑（→ " + resume + "）" + (note === "" ? "" : "；" + note) });
    t.state = resume;
    t.block = null;
  }
  t.updatedAt = nowIso;
  return { state, action };
}

/** 旧状态缓存里的 block 没有 raisedIn：按最近一次进入 BLOCKED_HUMAN 的迁移回推挂起前阶段 */
function blockedFrom(t: TaskRunState): TaskState | null {
  for (let i = t.history.length - 1; i >= 0; i--) {
    const h = t.history[i]!;
    if (h.to === "BLOCKED_HUMAN" && h.from !== null && h.from !== "BLOCKED_HUMAN") return h.from;
  }
  return null;
}

function findTask(ctx: OrchContext, taskId: string): TaskRunState {
  const t = ctx.state.tasks[taskId];
  if (t === undefined) throw new Error("批次 " + ctx.spec.batch_id + " 里没有任务 " + taskId);
  return t;
}

/** 把拍板回写到决策单与 plan.md，并随工作分支提交（以 [human] 记录用户的决定） */
function recordDecisionFiles(ctx: OrchContext, t: TaskRunState, blockBefore: NonNullable<TaskRunState["block"]>, d: { choice: string; note: string; actor: string; at: string; action: string }): void {
  const docRoot = t.worktreePath !== null && existsSync(t.worktreePath) ? t.worktreePath : join(orchDir(ctx.root), "pending");
  const chosenOpt = blockBefore.options.find((o) => o.key.toUpperCase() === d.choice.toUpperCase());
  const nextState = d.action === "resume" ? (chosenOpt?.resume ?? blockBefore.resume) : blockBefore.resume;
  const input: DecisionDocInput = {
    batchId: ctx.spec.batch_id, taskId: t.id, title: blockBefore.title, question: blockBefore.question, gate: blockBefore.gate_type, red: blockBefore.red,
    state: nextState, branch: t.branch, commit: t.lastCommit, background: blockBefore.background, evidence: blockBefore.evidence,
    options: blockBefore.options, decisionPath: blockBefore.decisionFile, planPath: batchDirRel(ctx.spec.batch_id) + "/plan.md", decided: d,
  };
  const p = join(docRoot, blockBefore.decisionFile);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, renderDecisionDoc(input));
  if (docRoot !== t.worktreePath) return;
  const extraPaths: string[] = [blockBefore.decisionFile];
  if (d.action !== "hold") {
    const hp = taskSpec(ctx, t.id).handoff_path;
    const hpAbs = join(docRoot, hp);
    if (existsSync(hpAbs)) {
      const rec = [
        "---",
        "",
        "## 人工决策记录（Q" + blockBefore.question + "：" + blockBefore.title + "）",
        "",
        "- **选择：** " + d.choice + (chosenOpt === undefined ? "" : "（" + chosenOpt.label + "）") + "；动作：" + d.action + (d.action === "resume" ? "（→ " + nextState + "）" : ""),
        ...(d.note === "" ? [] : ["- **说明：** " + d.note]),
        "- **拍板人与时间：** " + d.actor + "，" + formatLocalTime(d.at),
        "- **决策单：** `" + blockBefore.decisionFile + "`",
      ].join("\n");
      if (t.accRun !== undefined) {
        // 验收进行中：验收线正在 acc 分支上追加交接单结论，此时写进任务分支会让并入冲突；记下来，并入后再补
        t.accRun.deferredHandoff = [...(t.accRun.deferredHandoff ?? []), rec];
      } else {
        appendToHandoff(docRoot, hp, rec);
        extraPaths.push(hp);
      }
    }
  }
  const changed = syncPlan({ root: docRoot, spec: ctx.spec, state: ctx.state, baseRef: ctx.baseRef, current: t.id });
  commitPaths(ctx, t, "human", "docs(orchestrator): 决策 Q" + blockBefore.question + " 拍板（选 " + d.choice + "）", [...changed, ...extraPaths]);
}

export async function decideTask(ctx: OrchContext, taskId: string, d: DecisionInput, o: { run: boolean }): Promise<{ ok: boolean; message: string; summary?: RunSummary }> {
  const t = findTask(ctx, taskId);
  const blockBefore = t.block === null ? null : structuredClone(t.block);
  const r = applyDecision(ctx.state, taskId, d, iso(ctx), ctx.spec);
  if (r.error !== undefined) return { ok: false, message: r.error };
  ctx.state = r.state;
  const nt = ctx.state.tasks[taskId]!;
  if (blockBefore !== null) {
    addStepLog(nt, {
      at: iso(ctx), stage: "DECIDE", title: "人工决策 Q" + blockBefore.question + "（选 " + d.choice.toUpperCase() + "）",
      actor: d.actor ?? "human", agentMs: 0, testMs: 0,
      humanNote: "用户拍板选择 " + d.choice.toUpperCase() + "（" + (r.action ?? "resume") + "）" + (d.note ? "：" + d.note : "") + "。",
      links: [blockBefore.decisionFile],
    });
  }
  save(ctx, nt);
  if (blockBefore !== null) recordDecisionFiles(ctx, nt, blockBefore, { choice: d.choice.toUpperCase(), note: d.note ?? "", actor: d.actor ?? "human", at: iso(ctx), action: r.action ?? "resume" });
  save(ctx, nt);
  if (r.action === "abort") { removeLock(ctx.root, taskId); return { ok: true, message: "已按决策终止 " + taskId }; }
  if (r.action === "hold") return { ok: true, message: "已记录决策，保持暂停（选项为暂停类）" };
  if (!o.run) return { ok: true, message: "已记录决策并回到 " + nt.state + "（--no-run：不续跑，下次 run 继续）" };
  const summary = await runBatch(ctx);
  return { ok: true, message: "已记录决策并续跑", summary };
}

export async function retryTask(ctx: OrchContext, taskId: string, o: { run: boolean }): Promise<{ ok: boolean; message: string; summary?: RunSummary }> {
  const t = findTask(ctx, taskId);
  if (t.state !== "BLOCKED_HUMAN" || t.block === null) return { ok: false, message: "任务 " + taskId + " 当前是 " + t.state + "，不在 BLOCKED_HUMAN；直接 run 即可从当前状态续跑" };
  const b = structuredClone(t.block);
  const entry = t.decisionLog.find((x) => x.question === b.question);
  // 合入一侧的暂停（如推送或待合入阶段）而用户已手动合入：不写决策单、不往任务分支追加提交，直接收口
  if (b.resume === "READY_TO_MERGE") {
    fetchBase(ctx);
    const effBase = effectiveBaseRef(ctx);
    if (isMergedIntoBase(ctx.root, t.id, ctx.baseRef, taskSpec(ctx, t.id).handoff_path, ctx.spec.auto_merge_develop)) {
      if (entry !== undefined) { entry.status = "已拍板"; entry.choice = "retry"; delete entry.choiceLabel; entry.note = "人工 retry：任务分支已合入 " + effBase + "，直接收口"; }
      t.history.push({ at: iso(ctx), from: "BLOCKED_HUMAN", to: "READY_TO_MERGE", note: "retry：任务分支已合入 " + effBase + "，直接收口（不追加决策提交）" });
      addStepLog(t, {
        at: iso(ctx), stage: "RETRY", title: "人工重试（已合入，直接收口）", actor: "human",
        agentMs: 0, testMs: 0, humanNote: "用户触发 retry；任务分支已在 " + effBase + " 里，直接收口。", links: [b.decisionFile],
      });
      t.state = "READY_TO_MERGE";
      t.block = null;
      save(ctx, t);
      await stepTask(ctx, t);
      const after = t.state as TaskState;
      const msg = "任务分支已合入 " + effBase + "，已收口为 " + after;
      if (!o.run || after !== "MERGED") return { ok: after === "MERGED", message: msg };
      return { ok: true, message: msg + " 并续跑", summary: await runBatch(ctx) };
    }
  }
  if (entry !== undefined) { entry.status = "已拍板"; entry.choice = "retry"; delete entry.choiceLabel; entry.note = "人工 retry"; }
  t.pendingNotes.push("人工 retry：回到 " + b.resume + " 重试（决策单 Q" + b.question + " 未选方案）。");
  t.history.push({ at: iso(ctx), from: "BLOCKED_HUMAN", to: b.resume, note: "retry：从最近干净状态回到 " + b.resume + "（保留 sessionId 与现场）" });
  addStepLog(t, {
    at: iso(ctx), stage: "RETRY", title: "人工重试（回到 " + b.resume + "）", actor: "human",
    agentMs: 0, testMs: 0, humanNote: "用户触发 retry，保留现场与 sessionId 回到 " + b.resume + " 重试。",
    links: [b.decisionFile],
  });
  t.state = b.resume;
  t.block = null;
  save(ctx, t);
  recordDecisionFiles(ctx, t, b, { choice: "retry", note: "人工 retry", actor: "human", at: iso(ctx), action: "resume" });
  save(ctx, t);
  if (!o.run) return { ok: true, message: "已回到 " + t.state + "（不续跑）" };
  return { ok: true, message: "已回到 " + t.state + " 并续跑", summary: await runBatch(ctx) };
}

export async function abortTask(ctx: OrchContext, taskId: string, reason: string, o: { cleanup: boolean }): Promise<{ ok: boolean; message: string }> {
  const t = findTask(ctx, taskId);
  if (t.state === "MERGED") return { ok: false, message: "任务 " + taskId + " 已合入，不能终止" };
  if (t.state === "ABORTED") return { ok: false, message: "任务 " + taskId + " 已经是终止状态" };
  const from = t.state;
  t.history.push({ at: iso(ctx), from, to: "ABORTED", note: "人工终止：" + reason });
  t.state = "ABORTED";
  t.block = null;
  save(ctx, t);
  syncAndCommit(ctx, t, "终止：" + reason, [], "human");
  if (ctx.spec.auto_push_work_branch && t.worktreePath !== null) {
    await tryPush(ctx, t);
  }
  removeLock(ctx.root, taskId);
  if (t.worktreePath !== null && existsSync(t.worktreePath)) {
    removeStdFrozenContext(t.worktreePath);
  }
  if (o.cleanup && t.accRun !== undefined) {
    removeAcceptWorktree(ctx, t.accRun.path, t.accRun.branch);
    t.accRun = undefined;
  }
  if (o.cleanup && t.worktreePath !== null && t.branch !== null) {
    await ctx.runner.cleanupWorkspace(t.worktreePath, t.branch);
    t.worktreePath = null;
  }
  save(ctx, t);
  return { ok: true, message: "已终止 " + taskId + "（原状态 " + from + "）" + (o.cleanup ? "，并清理 worktree 与本地分支" : "，worktree 与日志保留") };
}

// ---------------------------------------------------------------------------
// status（单批次 + 无参数全局总览）
// ---------------------------------------------------------------------------

function formatRuntimeSummary(rec: RuntimeRecord | null, nowMs: number): string {
  if (rec === null) return "未运行";
  if (rec.status === "stopped") return "已停止（上次 PID " + rec.pid + "）";
  if (rec.status === "crashed") return "🔴 异常崩溃（PID " + rec.pid + "：" + (rec.error ?? "未知").slice(0, 60) + "）";
  const alive = pidAlive(rec.pid);
  const ageSec = Math.max(0, Math.round((nowMs - Date.parse(rec.heartbeat_at)) / 1000));
  return alive
    ? "🟢 后台运行中（PID " + rec.pid + "，心跳 " + formatDurationMs(ageSec * 1000) + " 前，阶段 " + (rec.stage ?? "—") + "）"
    : "🔴 进程已退出（PID " + rec.pid + " 不存活，最后阶段 " + (rec.stage ?? "—") + "）";
}

function formatTaskStatusLine(t: TaskRunState, nowMs: number): string {
  const hasExact = (t.agentMsTotal ?? 0) + (t.testMsTotal ?? 0) > 0;
  let durStr: string;
  if (hasExact) {
    durStr = formatTaskDurationSummary(t);
  } else {
    const start = t.history[0]?.at ?? t.updatedAt;
    const endAt = t.state === "MERGED" || t.state === "ABORTED" ? Date.parse(t.updatedAt) : nowMs;
    const mins = Math.max(0, Math.round((endAt - Date.parse(start)) / 60000));
    durStr = "耗时 " + mins + " 分钟";
  }
  const usageStr = formatTaskUsageTotals(t);
  let spot = "—";
  if (t.block !== null) spot = GATE_LABEL[t.block.gate_type] + "：" + t.block.title + (t.block.decision !== undefined ? "（已记录决策 " + t.block.decision.choice + "，保持暂停）" : "；待 decide，决策单 " + t.block.decisionFile);
  else if (t.rateLimitWait !== undefined) spot = "⏳ 等待额度恢复（" + t.rateLimitWait.cli + "，至 " + formatLocalTime(t.rateLimitWait.until) + (Date.parse(t.rateLimitWait.until) <= nowMs ? "，已到点" : "") + (t.rateLimitWait.waits > 0 ? "，第 " + t.rateLimitWait.waits + " 次" : "") + "）";
  return t.id + "  " + t.state + "（" + STAGE_LABEL[t.state] + "）  " + durStr + (usageStr === "" ? "" : "  消耗 " + usageStr) + "  返工 " + t.reworkCount + ((t.baselineTriageRounds ?? 0) > 0 ? "  基线分流 " + t.baselineTriageRounds : "") + "  预检重试 " + t.preflightRetries + "  卡点 " + spot;
}

function formatTaskStepLines(spec: BatchSpec, ts: TaskSpec, t: TaskRunState, nowMs: number, indent: string): string[] {
  const L: string[] = [];
  const logs = t.stepLogs ?? [];
  if (logs.length > 0) {
    logs.forEach((e, i) => {
      const icon = /未通过|拦截|退回|熔断|超时|待用户|无新提交|回执|异常|未放行|（REWORK）|\(REWORK\)|（MINOR_FIX）|\(MINOR_FIX\)/.test(e.title) ? "↩ " : "✅";
      const specStr = formatModelSpec(e.model, e.effort);
      const actor = specStr !== undefined ? e.actor + "（" + specStr + "）" : e.actor;
      const durParts: string[] = [];
      if (e.agentMs > 0) durParts.push("Agent " + formatDurationMs(e.agentMs));
      if (e.testMs > 0) durParts.push("测试 " + formatDurationMs(e.testMs));
      const dur = durParts.length > 0 ? durParts.join(" + ") : "0s";
      const usage = formatUsageBrief(e.usageDelta, e.costUsdDelta, e.turns);
      L.push(indent + icon + " 步骤 " + (i + 1) + "  " + e.title + " · " + actor + " · " + dur + (usage === "" ? "" : " · " + usage));
    });
  } else {
    for (const [k, label] of CHECKLIST) {
      if (!ts.step0_required && (k === "step0_impl" || k === "step0_review")) continue;
      const done = t.steps[k] !== undefined;
      if (done) L.push(indent + "✅ " + label + (t.steps[k]!.commit !== undefined ? "（`" + t.steps[k]!.commit + "`）" : ""));
    }
  }
  if (t.state === "BLOCKED_HUMAN") {
    const title = t.block === null ? "待人工决策" : GATE_LABEL[t.block.gate_type] + "：" + t.block.title;
    L.push(indent + "⏸ 等待拍板  " + title);
  } else if (t.state === "READY_TO_MERGE") {
    L.push(indent + "⏳ 待你合入  分支 " + (t.branch ?? "orch/" + t.id) + " → develop");
  } else if (t.state !== "MERGED" && t.state !== "ABORTED" && t.state !== "PENDING") {
    const d = effectiveDefaults(spec, ts);
    const isAccept = t.state === "STEP0_REVIEW" || t.state === "ACCEPTING";
    const isOrch = t.state === "PREFLIGHT" || t.state === "PREPARE";
    const actor = isOrch
      ? "orchestrator"
      : isAccept
        ? d.accept_agent_id + (formatModelSpec(d.accept_model, d.accept_effort) !== undefined ? "（" + formatModelSpec(d.accept_model, d.accept_effort) + "）" : "")
        : d.impl_agent_id + (formatModelSpec(d.impl_model, d.impl_effort) !== undefined ? "（" + formatModelSpec(d.impl_model, d.impl_effort) + "）" : "");
    const sinceIso = t.history.length > 0 ? t.history[t.history.length - 1]!.at : t.updatedAt;
    const elapsed = Math.max(0, nowMs - Date.parse(sinceIso));
    L.push(indent + "🔄 进行中    " + STAGE_LABEL[t.state] + " · " + actor + (Number.isFinite(elapsed) ? " · 已运行 " + formatDurationMs(elapsed) : ""));
  }
  return L;
}

/**
 * 任务是否停在合入一侧（验收已过，只差合入）：READY_TO_MERGE，或暂停点回到 READY_TO_MERGE 的 BLOCKED_HUMAN。
 * 只有这一侧的任务才允许按“已合入基准”自动收口；暂停在验收及之前的任务即使被手动合入也不收口，避免绕过验收。
 */
export function isAtMergeSide(t: TaskRunState): boolean {
  return t.state === "READY_TO_MERGE" || (t.state === "BLOCKED_HUMAN" && t.block?.resume === "READY_TO_MERGE");
}

/**
 * 轻量本地核对合入一侧（见 isAtMergeSide）的任务是否已合入基准（零网络、毫秒级）：
 * 仅当批次当前没有存活中的后台进程时执行；一旦确认已合入基准，自动清理 worktree / 本地 orch 分支 / 锁，
 * 暂停中的决策单索引记为已拍板，并将本地状态缓存收口为 MERGED，让用户合并后直接跑 status 即可看到最新终态。
 */
export function reconcileMergedTasks(root: string, spec: BatchSpec, state: BatchState, nowIso: string): string[] {
  const rt = readRuntime(root, spec.batch_id);
  if (rt !== null && rt.status === "running" && pidAlive(rt.pid)) return [];
  const effBase = resolveBaseRef(root, spec.base_branch, spec.auto_merge_develop);
  const reconciled: string[] = [];
  for (const s of spec.tasks) {
    const t = state.tasks[s.id];
    if (t === undefined || !isAtMergeSide(t)) continue;
    if (!isMergedIntoBase(root, t.id, spec.base_branch, s.handoff_path, spec.auto_merge_develop)) continue;
    const from = t.state;
    if (t.block !== null) {
      const q = t.block.question;
      const entry = t.decisionLog.find((x) => x.question === q);
      if (entry !== undefined && entry.status === "待拍板") { entry.status = "已拍板"; entry.choice = "已合入"; entry.note = "用户已手动合入 " + effBase + "，决策单自动作结"; }
      t.block = null;
    }
    t.steps["merge"] = { at: nowIso, note: "已合入 " + effBase };
    if (t.branch !== null && WORK_BRANCH_RE.test(t.branch)) {
      if (t.worktreePath !== null && existsSync(t.worktreePath)) {
        const rm = git(root, ["worktree", "remove", "--force", t.worktreePath]);
        if (rm.code !== 0) {
          try { rmSync(t.worktreePath, { recursive: true, force: true }); } catch { /* 忽略 */ }
          git(root, ["worktree", "prune"]);
        }
      }
      git(root, ["branch", "-D", t.branch]);
    }
    removeLock(root, t.id);
    t.worktreePath = null;
    t.history.push({ at: nowIso, from, to: "MERGED", note: "status 核对已合入 " + effBase + "，已自动清理 worktree 与锁" });
    t.state = "MERGED";
    t.planSyncPending = true;
    t.updatedAt = nowIso;
    reconciled.push(t.id);
  }
  if (reconciled.length > 0) {
    new Store(root, spec.batch_id).save(state, nowIso);
    tryExportStdCorpusStatic(root, spec, state);
  }
  return reconciled;
}

export interface BasePlanSync {
  /** 本次在本地基准分支上新建的收口提交（短 sha） */
  commits: string[];
  /** 有待同步任务但未提交的原因（交 status 提示；处理后重跑 status 即重试） */
  skipped?: string;
}

/**
 * 批次收口同步：批次全部任务结束（MERGED / ABORTED）后，把尚未落盘的 plan.md 与待同步任务的 runs / issues 详情提交到主检出的本地基准分支，**只提交、不推送**
 * （用户 2026-11-26 授权）。守卫复用 checkLocalBaseGuard。
 */
export function syncClosedBatchPlan(root: string, spec: BatchSpec, state: BatchState, nowIso: string): BasePlanSync {
  const pending = spec.tasks.map((s) => state.tasks[s.id]).filter((t): t is TaskRunState => t !== undefined && t.planSyncPending === true);
  if (pending.length === 0) return { commits: [] };
  const finished = spec.tasks.every((s) => { const st = state.tasks[s.id]?.state; return st === "MERGED" || st === "ABORTED"; });
  if (!finished) return { commits: [] };
  const rt = readRuntime(root, spec.batch_id);
  if (rt !== null && rt.status === "running" && pidAlive(rt.pid)) return { commits: [], skipped: "批次后台进程仍在运行" };
  const guard = checkLocalBaseGuard(root, spec.base_branch);
  if (!guard.ok) return { commits: [], skipped: guard.reason };
  const commits: string[] = [];
  for (const t of pending) {
    const ts = spec.tasks.find((s) => s.id === t.id)!;
    const r = syncPlanOnLocalBase(root, spec, state, t.id, nowIso, effectiveDefaults(spec, ts).accept_agent_id);
    if (r.error !== undefined) {
      if (commits.length > 0) new Store(root, spec.batch_id).save(state, nowIso);
      return { commits, skipped: r.error };
    }
    if (r.commit !== undefined) commits.push(r.commit);
    t.planSyncPending = false;
    t.updatedAt = nowIso;
  }
  new Store(root, spec.batch_id).save(state, nowIso);
  return { commits };
}

function basePlanSyncLine(bid: string, base: string, r: BasePlanSync): string | null {
  const local = base.startsWith("origin/") ? base.slice("origin/".length) : base;
  if (r.commits.length > 0) return "（批次 " + bid + " 已全部结束：已在本地 " + local + " 提交收口同步 plan.md（" + r.commits.join("、") + "），未推送，请 git push origin " + local + "）";
  if (r.skipped !== undefined) return "（批次 " + bid + " 的 plan.md 收口同步未执行：" + r.skipped + "；处理后重跑 status 即可）";
  return null;
}

export function formatStatus(ctx: OrchContext): string {
  const nowDate = nowOf(ctx);
  const now = nowDate.getTime();
  const reconciled = reconcileMergedTasks(ctx.root, ctx.spec, ctx.state, nowDate.toISOString());
  const rt = readRuntime(ctx.root, ctx.spec.batch_id);
  const allTasks = ctx.spec.tasks.map((s) => ctx.state.tasks[s.id]!);
  const L: string[] = [
    "批次 " + ctx.spec.batch_id + "（基准 " + ctx.baseRef + "，串行）",
    "运行态：" + formatRuntimeSummary(rt, now) + "  plan：" + livePlanPath(ctx.spec.batch_id, allTasks),
  ];
  if (reconciled.length > 0) L.push("（已自动收口合入并清理 worktree：" + reconciled.join("、") + " → MERGED）");
  const syncLine = basePlanSyncLine(ctx.spec.batch_id, ctx.spec.base_branch, syncClosedBatchPlan(ctx.root, ctx.spec, ctx.state, nowDate.toISOString()));
  if (syncLine !== null) L.push(syncLine);
  L.push("");
  for (const s of ctx.spec.tasks) {
    const t = ctx.state.tasks[s.id]!;
    L.push(formatTaskStatusLine(t, now));
    L.push(...formatTaskStepLines(ctx.spec, s, t, now, "  "));
  }
  return L.join("\n");
}

/** 无参数全局 status：扫描 docs/orchestrator/batches/* 与 .orchestrator/runtime/*，缺失本地状态缓存时按本地 Git 与 plan.md 只读重建，默认过滤全 MERGED / ABORTED 终态批次 */
export function formatGlobalStatus(o: { root: string; all?: boolean; now?: () => Date; worktreesRoot?: string }): string {
  const nowDate = (o.now ?? ((): Date => new Date()))();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const wtRoot = o.worktreesRoot ?? process.env["JENNY_ORCH_WORKTREES"] ?? "/home/ubuntu/workspace/.worktrees/jenny";
  const batchesDir = join(o.root, "docs", "orchestrator", "batches");
  const rtMap = new Map(listRuntimes(o.root).map((r) => [r.batch_id, r] as const));
  const batchIds = existsSync(batchesDir)
    ? readdirSync(batchesDir).filter((d) => existsSync(join(batchesDir, d, "batch.json"))).sort()
    : [];
  const L: string[] = [];
  const blockedList: string[] = [];
  const readyList: string[] = [];
  const autoReconciled: string[] = [];
  const planSyncLines: string[] = [];
  let shown = 0;
  let skippedDone = 0;
  let rebuiltCount = 0;

  for (const bid of batchIds) {
    const loaded = loadBatch(o.root, bid);
    if (loaded.spec === undefined) continue;
    const spec = loaded.spec;
    const store = new Store(o.root, bid);
    let st = store.load();
    let rebuiltFromGit = false;
    if (st === null) {
      st = rebuildBatchState(o.root, spec, spec.base_branch, wtRoot, nowIso);
      rebuiltFromGit = true;
    } else {
      autoReconciled.push(...reconcileMergedTasks(o.root, spec, st, nowIso));
      const syncLine = basePlanSyncLine(bid, spec.base_branch, syncClosedBatchPlan(o.root, spec, st, nowIso));
      if (syncLine !== null) planSyncLines.push(syncLine);
    }
    const tasks = spec.tasks.map((ts) => st.tasks[ts.id] ?? newTaskState(ts.id, nowIso));
    const hasNonPending = tasks.some((t) => t.state !== "PENDING");
    if (rebuiltFromGit && hasNonPending) rebuiltCount++;
    const allFinished = tasks.length > 0 && tasks.every((t) => t.state === "MERGED" || t.state === "ABORTED");
    if (allFinished && o.all !== true) { skippedDone++; continue; }
    shown++;
    const rebuildTag = rebuiltFromGit && hasNonPending ? " · 由 Git/plan.md 重建" : "";
    L.push("## 批次 " + bid + " · " + formatRuntimeSummary(rtMap.get(bid) ?? null, nowMs) + rebuildTag);
    L.push("   plan：" + livePlanPath(bid, tasks));
    spec.tasks.forEach((ts, idx) => {
      const t = tasks[idx]!;
      L.push("   " + formatTaskStatusLine(t, nowMs));
      L.push(...formatTaskStepLines(spec, ts, t, nowMs, "     "));
      if (t.state === "BLOCKED_HUMAN") {
        blockedList.push("- " + t.id + "（" + bid + "）：" + (t.block === null ? "待决策" : GATE_LABEL[t.block.gate_type] + " · " + t.block.title + " · 决策单 " + t.block.decisionFile));
      } else if (t.state === "READY_TO_MERGE") {
        readyList.push("- " + t.id + "（" + bid + "）：分支 `" + (t.branch ?? "orch/" + t.id) + "` → develop");
      }
    });
    L.push("");
  }

  if (planSyncLines.length > 0) L.unshift(...planSyncLines, "");
  if (autoReconciled.length > 0) {
    L.unshift("（已自动收口合入并清理 worktree：" + autoReconciled.join("、") + " → MERGED）", ...(planSyncLines.length > 0 ? [] : [""]));
  }
  if (shown === 0) {
    L.push(skippedDone > 0 ? "当前没有活跃批次（已隐藏 " + skippedDone + " 个已结束的历史批次，加 --all 查看全部）。" : "当前仓库内没有任何编排批次。");
  } else if (skippedDone > 0) {
    L.push("（已隐藏 " + skippedDone + " 个已结束的历史批次，加 --all 查看全部）");
  }
  if (rebuiltCount > 0) {
    L.push("（提示：本机缺少 " + rebuiltCount + " 个批次的 .orchestrator/state 缓存，已按本地 Git 与 plan.md 只读重建；如刚在别的机器推进过，请先 git fetch）");
  }
  if (blockedList.length > 0) {
    L.push("", "【待你决策（BLOCKED_HUMAN）】", ...blockedList);
  }
  if (readyList.length > 0) {
    L.push("", "【待你合入（READY_TO_MERGE）】", ...readyList);
  }
  return L.join("\n").trimEnd();
}
