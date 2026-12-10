// ============================================================================
// std_telemetry —— std_factory 轮次遥测采集、源码快照/对话落盘与指标聚合底座
//
// 依据：
//   - docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md（v3）§2.3.2、§2.5、§4.2、§5（FC-6）
//   - docs/plan/2026-11-28_ai_model_training_master_plan.md §2、§4.1
//   - docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md §2.2
//
// 目录契约（.orchestrator/std_runs/<batchId>/<taskId>/）：
//   - attempts.jsonl                        UTF-8 无 BOM，每轮追加一行，全程经 redactDeep 脱敏
//   - snapshots/<safe_coder_label>/seq_NNN.jn  每次 code 回复的完整 .jn 源码快照
//   - conversations/<safe_coder_label>.json    纯净多轮消息数组（原子写入 .tmp 后 renameSync）
// ============================================================================

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { lex, type Token } from "../../compiler/src/frontend/lexer.ts";
import { git } from "../lib/git_exec.ts";
import {
  collectReachableDepDeclarations,
  stripJennyTestPreserveLines,
  type ReportIssueKind,
} from "./context_packer.ts";
import { redact, redactDeep } from "./redact.ts";
import type { ChatMessage } from "./runner_chat.ts";
import { isMergedIntoBase, loadBatch, orchDir, rebuildBatchState, resolveBaseRef, Store } from "./store.ts";
import type {
  AgentCli,
  BatchSpec,
  BatchState,
  FrictionCategory,
  FrictionItem,
  SkillPrefixTier,
  TokenUsage,
} from "./types.ts";

// ---------------------------------------------------------------------------
// 导出类型契约
// ---------------------------------------------------------------------------

export type StdCoderRole = "primary" | "shadow";
export type StdAttemptPhase = "initial" | "compile_heal" | "blind_heal" | "shadow_final_eval";
export type StdReplyKind = "code" | "report_issue" | "malformed" | "transport_error";

export interface StdReportIssueTelemetry {
  readonly issue_kind: ReportIssueKind;
  readonly missing_or_conflict: string;
  readonly detail: string;
}

export interface StdCheckResultTelemetry {
  readonly exit_code: number;
  readonly passed: boolean;
  readonly error_count: number;
  readonly warning_count: number;
  readonly error_codes: readonly string[];
  readonly warning_codes: readonly string[];
  readonly diagnostics_count: number;
  readonly stderr_excerpt?: string;
}

export interface StdBlindTestResultTelemetry {
  readonly exit_code: number;
  readonly passed: boolean;
  readonly check_status: string;
  readonly total_count: number;
  readonly pass_count: number;
  readonly fail_count: number;
  readonly unsupported_count: number;
  readonly summary_text: string;
}

export interface StdShrHallucinationTelemetry {
  readonly hit: boolean;
  readonly patterns: readonly string[];
}

export interface StdAttemptRecord {
  readonly schema_version: 1;
  readonly ts: string;
  readonly batch_id: string;
  readonly task_id: string;
  readonly target_module: string;
  readonly spec_commit: string;
  readonly coder_role: StdCoderRole;
  readonly coder_label: string;
  readonly cli: AgentCli;
  readonly model: string;
  readonly model_version: string | null;
  readonly prefix_tier: SkillPrefixTier;
  readonly prefix_sha256: string;
  readonly temperature: number | null;
  readonly seed: number | null;
  readonly max_tokens: number | null;
  readonly phase: StdAttemptPhase;
  readonly seq: number;
  readonly compile_heal_round: number;
  readonly blind_heal_round: number;
  readonly reply_kind: StdReplyKind;
  readonly snapshot_rel_path: string | null;
  readonly report_issue: StdReportIssueTelemetry | null;
  readonly check_result: StdCheckResultTelemetry | null;
  readonly blind_test_result: StdBlindTestResultTelemetry | null;
  readonly shr_hallucination: StdShrHallucinationTelemetry | null;
  readonly usage: TokenUsage | null;
  readonly cost_usd: number | null;
  readonly latency_ms: number;
  readonly error?: string;
}

export interface CoderMetricsSummary {
  readonly coderLabel: string;
  readonly coderRole: StdCoderRole;
  readonly cli: AgentCli;
  readonly model: string;
  readonly modelVersion: string | null;
  readonly prefixTier: SkillPrefixTier;
  readonly prefixSha256: string;
  readonly runEpochs: number;
  readonly totalAttempts: number;
  readonly staticPassAt1: boolean;
  readonly functionalPassAt1: boolean;
  readonly finalStaticPass: boolean;
  readonly finalFunctionalPass: boolean;
  readonly compileHealRoundsUsed: number;
  readonly blindHealRoundsUsed: number;
  readonly reportedIssue: boolean;
  readonly shrFirstDraftHit: boolean;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalCachedTokens: number;
  readonly cacheHitRate: number;
  readonly totalCostUsd: number;
}

// ---------------------------------------------------------------------------
// 目录路径与原子落盘
// ---------------------------------------------------------------------------

let atomicSeq = 0;

function atomicWriteUtf8(absPath: string, content: string): void {
  mkdirSync(dirname(absPath), { recursive: true });
  atomicSeq += 1;
  const tmpPath = `${absPath}.tmp.${process.pid}.${atomicSeq}`;
  writeFileSync(tmpPath, content, "utf8");
  renameSync(tmpPath, absPath);
}

/** 遥测任务根目录：.orchestrator/std_runs/<batchId>/<taskId> */
export function stdRunDir(repoRoot: string, batchId: string, taskId: string): string {
  return join(orchDir(repoRoot), "std_runs", batchId, taskId);
}

export function attemptsJsonlPath(repoRoot: string, batchId: string, taskId: string): string {
  return join(stdRunDir(repoRoot, batchId, taskId), "attempts.jsonl");
}

/** 将 coder_label 规范化为安全文件名片段，杜绝路径穿越与 Windows/POSIX 非法字符 */
export function sanitizeCoderLabel(label: string): string {
  const cleaned = label
    .trim()
    .replace(/\.\.+/g, "_")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  if (cleaned === "" || cleaned === "." || cleaned === "..") {
    return "coder";
  }
  return cleaned;
}

/** 向 attempts.jsonl 追加一条经 redactDeep 脱敏的 JSONL 记录（UTF-8 无 BOM） */
export function appendAttemptRecord(
  repoRoot: string,
  record: StdAttemptRecord,
  extraSecrets: readonly string[] = [],
): string {
  const filePath = attemptsJsonlPath(repoRoot, record.batch_id, record.task_id);
  mkdirSync(dirname(filePath), { recursive: true });
  const sanitized = redactDeep(record, extraSecrets);
  appendFileSync(filePath, `${JSON.stringify(sanitized)}\n`, "utf8");
  return filePath;
}

/** 将每次 code 回复的完整 .jn 快照落盘到 snapshots/<safe_coder_label>/seq_NNN.jn，返回 POSIX 相对路径 */
export function writeAttemptSnapshot(
  repoRoot: string,
  batchId: string,
  taskId: string,
  coderLabel: string,
  seq: number,
  jnCode: string,
  extraSecrets: readonly string[] = [],
): string {
  const safeLabel = sanitizeCoderLabel(coderLabel);
  const seqStr = String(Math.max(1, Math.floor(seq))).padStart(3, "0");
  const relPath = `snapshots/${safeLabel}/seq_${seqStr}.jn`;
  const absPath = join(stdRunDir(repoRoot, batchId, taskId), relPath);
  const sanitizedCode = redact(jnCode, extraSecrets);
  atomicWriteUtf8(absPath, sanitizedCode);
  return relPath;
}

/** 将纯净多轮消息数组原子落盘到 conversations/<safe_coder_label>.json，供 Orch-Std-3 导出语料 */
export function writeCoderConversation(
  repoRoot: string,
  batchId: string,
  taskId: string,
  coderLabel: string,
  messages: readonly ChatMessage[],
  extraSecrets: readonly string[] = [],
): string {
  const safeLabel = sanitizeCoderLabel(coderLabel);
  const absPath = join(stdRunDir(repoRoot, batchId, taskId), "conversations", `${safeLabel}.json`);
  const sanitized = redactDeep(messages, extraSecrets);
  atomicWriteUtf8(absPath, `${JSON.stringify(sanitized, null, 2)}\n`);
  return absPath;
}

/** 读取指定任务的全部尝试遥测记录 */
export function readTaskAttempts(repoRoot: string, batchId: string, taskId: string): readonly StdAttemptRecord[] {
  const filePath = attemptsJsonlPath(repoRoot, batchId, taskId);
  if (!existsSync(filePath)) return [];
  const raw = readFileSync(filePath, "utf8");
  const records: StdAttemptRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const parsed: unknown = JSON.parse(trimmed);
    records.push(parsed as StdAttemptRecord);
  }
  return records;
}

// ---------------------------------------------------------------------------
// 废止语法幻觉检测（SHR —— 复用编译器 lexer.ts 词法真值源，按 ClosureExpr 文法精确区分合法闭包 =>）
// ---------------------------------------------------------------------------

const TYPE_PREFIX_CTORS: ReadonlySet<string> = new Set([
  "heap",
  "gc",
  "raw",
  "arena",
  "handle",
  "borrow",
  "shared",
  "dyn",
  "mut",
]);

function skipBalancedPair(tokens: readonly Token[], start: number, open: string, close: string): number {
  if (start >= tokens.length || tokens[start]!.value !== open) return -1;
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    const v = tokens[i]!.value;
    if (v === open) depth += 1;
    else if (v === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function skipAngleBalanced(tokens: readonly Token[], start: number): number {
  if (start >= tokens.length || tokens[start]!.value !== "<") return -1;
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    const v = tokens[i]!.value;
    if (v === "<") {
      depth += 1;
    } else if (v === ">") {
      depth -= 1;
      if (depth === 0) return i + 1;
    } else if (v === ">>") {
      depth -= 2;
      if (depth <= 0) return i + 1;
    } else if (v === "{" || v === "}" || v === ";" || v === "=>") {
      return -1;
    }
  }
  return -1;
}

function isTypePathHead(tok: Token | undefined): boolean {
  if (tok === undefined) return false;
  return tok.kind === "ident" || tok.value === "Self" || tok.value === "void";
}

function skipTypeName(tokens: readonly Token[], start: number): number {
  if (!isTypePathHead(tokens[start])) return -1;
  let p = start + 1;
  if (tokens[p]?.value === "<") {
    const after = skipAngleBalanced(tokens, p);
    if (after < 0) return -1;
    p = after;
  }
  while (tokens[p]?.value === "." && isTypePathHead(tokens[p + 1])) {
    p += 2;
    if (tokens[p]?.value === "<") {
      const after = skipAngleBalanced(tokens, p);
      if (after < 0) return -1;
      p = after;
    }
  }
  return p;
}

function skipTypeExpr(tokens: readonly Token[], start: number): number {
  const tok = tokens[start];
  if (tok === undefined) return -1;
  let p = start;

  if (TYPE_PREFIX_CTORS.has(tok.value)) {
    p += 1;
    if (tokens[p]?.value === "(") {
      const afterOpts = skipBalancedPair(tokens, p, "(", ")");
      if (afterOpts < 0) return -1;
      p = afterOpts;
    }
    if (tokens[p]?.value === "?") p += 1;
    const inner = skipTypeExpr(tokens, p);
    if (inner < 0) return -1;
    p = inner;
  } else if (tok.value === "[") {
    const afterBr = skipBalancedPair(tokens, p, "[", "]");
    if (afterBr < 0) return -1;
    const elem = skipTypeExpr(tokens, afterBr);
    if (elem < 0) return -1;
    p = elem;
  } else if (tok.value === "(") {
    const afterParen = skipBalancedPair(tokens, p, "(", ")");
    if (afterParen < 0) return -1;
    p = afterParen;
  } else if (
    tok.value === "fn" ||
    (tok.value === "async" && tokens[p + 1]?.value === "fn")
  ) {
    if (tok.value === "async") p += 1;
    p += 1; // 跳过 fn
    const afterParams = skipBalancedPair(tokens, p, "(", ")");
    if (afterParams < 0) return -1;
    p = afterParams;
    if (tokens[p]?.value === "->") {
      const afterRet = skipReturnSpec(tokens, p + 1);
      if (afterRet < 0) return -1;
      p = afterRet;
    }
  } else {
    const afterName = skipTypeName(tokens, p);
    if (afterName < 0) return -1;
    p = afterName;
  }

  while (tokens[p]?.value === "?") p += 1;
  return p;
}

function skipReturnSpec(tokens: readonly Token[], start: number): number {
  let p = skipTypeExpr(tokens, start);
  if (p < 0) return -1;
  if (tokens[p]?.value === "!") {
    p += 1;
    if (tokens[p]?.value === "(") {
      const afterUnion = skipBalancedPair(tokens, p, "(", ")");
      if (afterUnion < 0) return -1;
      p = afterUnion;
    } else if (isTypePathHead(tokens[p])) {
      const afterErr = skipTypeName(tokens, p);
      if (afterErr < 0) return -1;
      p = afterErr;
    }
  }
  return p;
}

/**
 * 按现行 ClosureExpr 文法（fn [CaptureList] (ParamList) [-> ReturnSpec] => Expr）
 * 收集所有属于合法单行表达式闭包头的 `=>` Token 下标；
 * 具名函数头（fn <ident> ... -> ReturnSpec）会整体跳过其返回类型，防止返回 fn(...) 类型时误放行非法具名函数 =>。
 */
function collectValidClosureArrowIndices(tokens: readonly Token[]): ReadonlySet<number> {
  const validArrows = new Set<number>();

  const scanRange = (start: number, end: number): void => {
    let i = start;
    while (i < end) {
      const cur = tokens[i]!;
      if (cur.kind === "keyword" && cur.value === "fn" && i + 1 < end) {
        const next = tokens[i + 1]!;

        // 1. 具名函数声明头：fn <ident> [<...>] (...) [-> ReturnSpec] —— 绝不允许以 => 作函数体
        if (next.kind === "ident") {
          let p = i + 2;
          if (p < end && tokens[p]!.value === "<") {
            const afterGen = skipAngleBalanced(tokens, p);
            if (afterGen >= 0 && afterGen <= end) p = afterGen;
          }
          if (p < end && tokens[p]!.value === "(") {
            const afterParams = skipBalancedPair(tokens, p, "(", ")");
            if (afterParams >= 0 && afterParams <= end) {
              p = afterParams;
              if (p < end && tokens[p]!.value === "->") {
                const afterRet = skipReturnSpec(tokens, p + 1);
                if (afterRet >= 0 && afterRet <= end) p = afterRet;
              }
              i = p;
              continue;
            }
          }
        }

        // 2. 匿名闭包头：fn [CaptureList] (ParamList) [-> ReturnSpec] (=> Expr | Block)
        if (next.value === "[" || next.value === "(") {
          let p = i + 1;
          if (tokens[p]!.value === "[") {
            const afterCap = skipBalancedPair(tokens, p, "[", "]");
            if (afterCap < 0 || afterCap > end) {
              i += 1;
              continue;
            }
            // 捕获初始化表达式内可能嵌套单行闭包，如 fn[a = fn(z: i64) => z](...) => ...
            scanRange(p + 1, afterCap - 1);
            p = afterCap;
          }
          if (p < end && tokens[p]!.value === "(") {
            const afterParams = skipBalancedPair(tokens, p, "(", ")");
            if (afterParams >= 0 && afterParams <= end) {
              p = afterParams;
              if (p < end && tokens[p]!.value === "->") {
                const afterRet = skipReturnSpec(tokens, p + 1);
                if (afterRet < 0 || afterRet > end) {
                  i += 1;
                  continue;
                }
                p = afterRet;
              }
              if (p < end && tokens[p]!.value === "=>") {
                validArrows.add(p);
                i = p + 1;
                continue;
              }
              i = p;
              continue;
            }
          }
        }
      }
      i += 1;
    }
  };

  scanRange(0, tokens.length);
  return validArrows;
}

/**
 * 复用编译器 lexer.ts 词法真值源扫描 Jenny 已废止语法幻觉特征以观测 SHR：
 * - 与 compiler/src/frontend/lexer.ts 100% 共享注释（含非嵌套块注释）、字符串、字符字面量与品牌移除诊断规则；
 * - 精准区分合法单行闭包 `fn(...) [-> T] => expr` 与非法 `=>`（match 臂 `=>`、JS 箭头、具名函数 `=>`）。
 * 返回命中的特征标签列表（空数组 = 零废止语法幻觉）。
 */
export function detectDeprecatedSyntaxHallucination(jnCode: string): readonly string[] {
  const lx = lex(jnCode, "<shr>");
  const tokens: readonly Token[] = lx.tokens.filter((t) => t.kind !== "eof" && t.asi !== true);
  const validClosureArrows = collectValidClosureArrowIndices(tokens);

  let hasDoubleColon = false;
  let hasLet = false;
  let hasRefMut = false;
  let hasLifetime =
    lx.tokens.some((t) => t.afterRemovedBrand === true) ||
    lx.diagnostics.some((d) => d.message.includes("品牌"));
  let hasBadArrow = false;
  let hasOption = false;
  let hasResult = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    const next = tokens[i + 1];
    if (t.value === "::") hasDoubleColon = true;
    if (t.kind === "ident" && t.value === "let") hasLet = true;
    if (t.value === "&" && next?.value === "mut") hasRefMut = true;
    if (t.value === "=>" && !validClosureArrows.has(i)) hasBadArrow = true;
    if (t.kind === "ident" && t.value === "Option" && next?.value === "<") hasOption = true;
    if (t.kind === "ident" && t.value === "Result" && next?.value === "<") hasResult = true;
  }

  const hits: string[] = [];
  if (hasDoubleColon) hits.push("::");
  if (hasLet) hits.push("let");
  if (hasRefMut) hits.push("&mut");
  if (hasLifetime) hits.push("lifetime('a)");
  if (hasBadArrow) hits.push("=>");
  if (hasOption) hits.push("Option<");
  if (hasResult) hits.push("Result<");
  return hits;
}

// ---------------------------------------------------------------------------
// 指标聚合纯函数（S1、S2、Q4）
// ---------------------------------------------------------------------------

/** 兼容 OpenAI/DeepSeek（input_tokens 已含 cached）与 Anthropic（input_tokens 与 cache_read/creation 并列）的有效总输入 Token */
function effectivePromptTokens(u: TokenUsage): number {
  const disjointPrompt = u.input_tokens + u.cache_read_tokens + u.cache_creation_tokens;
  if (
    u.cache_creation_tokens > 0 ||
    u.cache_read_tokens > u.input_tokens ||
    (u.cache_read_tokens > 0 && u.total_tokens >= disjointPrompt + u.output_tokens)
  ) {
    return disjointPrompt;
  }
  return u.input_tokens;
}

/** 按原始追加序切分同一 coder_label 的多轮运行 epoch（每次新出现的 phase==="initial" 标志一次续跑/重跑新轮次） */
export function splitCoderEpochs(list: readonly StdAttemptRecord[]): readonly (readonly StdAttemptRecord[])[] {
  const epochs: StdAttemptRecord[][] = [];
  let cur: StdAttemptRecord[] = [];
  for (const r of list) {
    if (r.phase === "initial" && cur.length > 0) {
      epochs.push(cur);
      cur = [r];
    } else {
      cur.push(r);
    }
  }
  if (cur.length > 0) epochs.push(cur);
  return epochs;
}

/** 按 coder_label 汇总 Static/Functional Pass@1、最终通过率、自愈轮次、SHR、缓存命中率与累计费用（续跑时质量/自愈取最新有效 epoch，资源账单累计全历史） */
export function summarizeCoderMetrics(attempts: readonly StdAttemptRecord[]): readonly CoderMetricsSummary[] {
  const grouped = new Map<string, StdAttemptRecord[]>();
  for (const rec of attempts) {
    let list = grouped.get(rec.coder_label);
    if (list === undefined) {
      list = [];
      grouped.set(rec.coder_label, list);
    }
    list.push(rec);
  }

  const summaries: CoderMetricsSummary[] = [];

  for (const [coderLabel, list] of grouped) {
    const epochs = splitCoderEpochs(list);
    const active = epochs[epochs.length - 1]!;
    const first = active[0]!;
    const modelTurns = active.filter((r) => r.phase !== "shadow_final_eval");
    const firstDraft = modelTurns.find((r) => r.phase === "initial" || r.seq === 1) ?? modelTurns[0];
    const shadowEvalForFirst = active.find((r) => r.phase === "shadow_final_eval" && r.seq === 1);

    const staticPassAt1 = firstDraft?.check_result?.passed === true;
    const functionalPassAt1 =
      firstDraft?.blind_test_result?.passed === true ||
      (staticPassAt1 && shadowEvalForFirst?.blind_test_result?.passed === true);

    const reportedIssue = active.some((r) => r.reply_kind === "report_issue");
    const shrFirstDraftHit = firstDraft?.shr_hallucination?.hit === true;

    let compileHealRoundsUsed = 0;
    let blindHealRoundsUsed = 0;
    let finalStaticPass = false;
    let finalFunctionalPass = false;

    for (const r of active) {
      if (r.compile_heal_round > compileHealRoundsUsed) compileHealRoundsUsed = r.compile_heal_round;
      if (r.blind_heal_round > blindHealRoundsUsed) blindHealRoundsUsed = r.blind_heal_round;

      if (r.phase === "shadow_final_eval") {
        if (r.check_result !== null) finalStaticPass = r.check_result.passed;
        if (r.blind_test_result !== null) finalFunctionalPass = r.blind_test_result.passed;
      } else if (r.reply_kind === "report_issue") {
        finalStaticPass = false;
        finalFunctionalPass = false;
      } else if (r.reply_kind === "code") {
        finalStaticPass = r.check_result?.passed === true;
        finalFunctionalPass = r.blind_test_result?.passed === true;
      } else {
        // malformed / transport_error 若发生在最终轮，不覆写此前尚未产生通过态，若原本未过仍为 false
        if (!finalFunctionalPass) {
          finalStaticPass = false;
        }
      }
    }

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCachedTokens = 0;
    let totalCostUsd = 0;
    let modelVersion: string | null = null;

    for (const r of list) {
      if (r.model_version !== null && r.model_version !== "") modelVersion = r.model_version;
      if (r.usage !== null) {
        totalInputTokens += effectivePromptTokens(r.usage);
        totalOutputTokens += r.usage.output_tokens;
        totalCachedTokens += r.usage.cache_read_tokens;
      }
      if (r.cost_usd !== null && Number.isFinite(r.cost_usd)) {
        totalCostUsd += r.cost_usd;
      }
    }

    const cacheHitRate = totalInputTokens > 0 ? totalCachedTokens / totalInputTokens : 0;

    summaries.push({
      coderLabel,
      coderRole: first.coder_role,
      cli: first.cli,
      model: first.model,
      modelVersion,
      prefixTier: first.prefix_tier,
      prefixSha256: first.prefix_sha256,
      runEpochs: epochs.length,
      totalAttempts: modelTurns.length,
      staticPassAt1,
      functionalPassAt1,
      finalStaticPass,
      finalFunctionalPass,
      compileHealRoundsUsed,
      blindHealRoundsUsed,
      reportedIssue,
      shrFirstDraftHit,
      totalInputTokens,
      totalOutputTokens,
      totalCachedTokens,
      cacheHitRate,
      totalCostUsd,
    });
  }

  return summaries;
}

// ---------------------------------------------------------------------------
// 验收摩擦条目持久化（供 ACCEPTING 写入、exportBatchCorpus 读取）
// ---------------------------------------------------------------------------

export interface AcceptanceFrictionRecord {
  readonly schema_version: 1;
  readonly ts: string;
  readonly batch_id: string;
  readonly task_id: string;
  readonly target_module: string;
  readonly spec_commit: string;
  readonly category: FrictionCategory;
  readonly summary: string;
  readonly diag_codes?: readonly string[];
  readonly root_cause?: string;
  readonly action_taken?: string;
  readonly ledger_id?: string;
}

export function acceptanceFrictionsJsonlPath(repoRoot: string, batchId: string, taskId: string): string {
  return join(stdRunDir(repoRoot, batchId, taskId), "acceptance_frictions.jsonl");
}

/** 将验收回执中的 friction_items 脱敏后追加落盘，供 exportBatchCorpus 汇总 */
export function appendAcceptanceFrictions(
  repoRoot: string,
  opts: {
    readonly batchId: string;
    readonly taskId: string;
    readonly targetModule: string;
    readonly specCommit: string;
    readonly items: readonly FrictionItem[];
    readonly ts?: string;
    readonly extraSecrets?: readonly string[];
  },
): string | null {
  if (opts.items.length === 0) return null;
  const filePath = acceptanceFrictionsJsonlPath(repoRoot, opts.batchId, opts.taskId);
  mkdirSync(dirname(filePath), { recursive: true });
  const ts = opts.ts ?? new Date().toISOString();
  const lines: string[] = [];
  for (const item of opts.items) {
    const rec: AcceptanceFrictionRecord = {
      schema_version: 1,
      ts,
      batch_id: opts.batchId,
      task_id: opts.taskId,
      target_module: opts.targetModule,
      spec_commit: opts.specCommit,
      category: item.category,
      summary: item.summary,
      ...(item.diag_codes === undefined ? {} : { diag_codes: item.diag_codes }),
      ...(item.root_cause === undefined ? {} : { root_cause: item.root_cause }),
      ...(item.action_taken === undefined ? {} : { action_taken: item.action_taken }),
      ...(item.ledger_id === undefined ? {} : { ledger_id: item.ledger_id }),
    };
    lines.push(JSON.stringify(redactDeep(rec, opts.extraSecrets ?? [])));
  }
  appendFileSync(filePath, lines.join("\n") + "\n", "utf8");
  return filePath;
}

export function readAcceptanceFrictions(
  repoRoot: string,
  batchId: string,
  taskId: string,
): readonly AcceptanceFrictionRecord[] {
  const filePath = acceptanceFrictionsJsonlPath(repoRoot, batchId, taskId);
  if (!existsSync(filePath)) return [];
  const raw = readFileSync(filePath, "utf8");
  const out: AcceptanceFrictionRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    out.push(JSON.parse(trimmed) as AcceptanceFrictionRecord);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 幂等语料与指标导出（exportBatchCorpus，防污染铁律 + 逐字节幂等）
// ---------------------------------------------------------------------------

export const DEFAULT_CORPUS_HOLDOUT_PREFIXES: readonly string[] = ["benchmarks/seed_10/"];

/** 校验目标模块路径是否属于留出评测集（防评测集污染训练集） */
export function isHoldoutCorpusPath(
  targetModule: string,
  extraExcludePrefixes: readonly string[] = [],
): boolean {
  const norm = targetModule.replace(/\\/g, "/").replace(/^\/+/, "");
  const all = [...DEFAULT_CORPUS_HOLDOUT_PREFIXES, ...extraExcludePrefixes];
  for (const rawPref of all) {
    const p = rawPref.replace(/\\/g, "/").replace(/^\/+/, "");
    if (p === "") continue;
    const pNoSlash = p.endsWith("/") ? p.slice(0, -1) : p;
    if (norm === pNoSlash || norm.startsWith(pNoSlash + "/") || norm.includes("/" + pNoSlash + "/")) {
      return true;
    }
  }
  return false;
}

export interface ExportBatchCorpusOptions {
  readonly repoRoot: string;
  readonly batchId: string;
  readonly outDir?: string;
  readonly spec?: BatchSpec;
  readonly state?: BatchState | null;
  readonly excludePathPrefixes?: readonly string[];
  readonly extraSecrets?: readonly string[];
}

export interface ExportBatchCorpusFiles {
  readonly sft: string;
  readonly traj: string;
  readonly dpo: string;
  readonly friction: string;
  readonly metrics: string;
}

export interface ExportBatchCorpusCounts {
  readonly sft: number;
  readonly traj: number;
  readonly dpo: number;
  readonly friction: number;
  readonly metricsRows: number;
}

export interface ExportBatchCorpusResult {
  readonly batchId: string;
  readonly outDir: string;
  readonly files: ExportBatchCorpusFiles;
  readonly counts: ExportBatchCorpusCounts;
}

function cmpAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readRepoFileAtOrDisk(repoRoot: string, relPath: string, revs: readonly string[]): string | null {
  const norm = relPath.replace(/\\/g, "/");
  for (const rev of revs) {
    if (rev === "") continue;
    const r = git(repoRoot, ["cat-file", "-p", rev + ":" + norm]);
    if (r.code === 0) return r.out;
  }
  const abs = join(repoRoot, norm);
  if (existsSync(abs)) return readFileSync(abs, "utf8");
  return null;
}

function readConversationJson(repoRoot: string, batchId: string, taskId: string, coderLabel: string): readonly ChatMessage[] | null {
  const safe = sanitizeCoderLabel(coderLabel);
  const abs = join(stdRunDir(repoRoot, batchId, taskId), "conversations", `${safe}.json`);
  if (!existsSync(abs)) return null;
  try {
    const parsed = JSON.parse(readFileSync(abs, "utf8")) as unknown;
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : null;
  } catch {
    return null;
  }
}

function readSnapshotText(repoRoot: string, batchId: string, taskId: string, relPath: string | null): string | null {
  if (relPath === null || relPath.trim() === "") return null;
  const abs = join(stdRunDir(repoRoot, batchId, taskId), relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

function formatJsonl(rows: readonly unknown[], extraSecrets: readonly string[]): string {
  if (rows.length === 0) return "";
  return rows.map((r) => JSON.stringify(redactDeep(r, extraSecrets))).join("\n") + "\n";
}

function escMdCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * 幂等导出 std_factory 批次训练语料与 AI 指标报表（UTF-8 无 BOM、redactDeep 脱敏、逐字节幂等）：
 *   1. sft_blueprint_impl.jsonl  仅收录 MERGED 且不在留出名单内的正样本
 *   2. traj_self_heal.jsonl      收录经历 >= 1 轮自愈并收敛的多轮轨迹
 *   3. pref_dpo_pairs.jsonl      仅以 MERGED 的 accepted .jn 为 chosen_jn 配对失败尝试 rejected_jn
 *   4. friction_events.jsonl     汇总 report_issue 与验收 friction_items
 *   5. batch_ai_metrics.md       确定性 Markdown 指标汇总表
 */
export function exportBatchCorpus(opts: ExportBatchCorpusOptions): ExportBatchCorpusResult {
  const absRepoRoot = resolve(opts.repoRoot);
  let spec = opts.spec;
  if (spec === undefined) {
    const loaded = loadBatch(absRepoRoot, opts.batchId);
    if (loaded.spec === undefined) {
      throw new Error("导出语料失败：批次清单无效：\n  " + loaded.errors.join("\n  "));
    }
    spec = loaded.spec;
  }
  const effBase = resolveBaseRef(absRepoRoot, spec.base_branch, true);
  let state: BatchState | null;
  if (opts.state !== undefined) {
    state = opts.state;
  } else {
    const loadedState = new Store(absRepoRoot, opts.batchId).load();
    if (loadedState === null) {
      // 冷启动 / 缺失本地状态缓存时按 Git 事实与交接单只读重建（含手动合入本地基准分支的识别）
      state = rebuildBatchState(absRepoRoot, spec, effBase, join(orchDir(absRepoRoot), "worktrees"), "1970-01-01T00:00:00.000Z");
    } else {
      // 只读内存副本对账：已通过验收停在合入一侧（READY_TO_MERGE / resume=READY_TO_MERGE）且已手动合入基准者视为 MERGED
      state = structuredClone(loadedState);
      for (const task of spec.tasks) {
        const ts = state.tasks[task.id];
        if (ts === undefined) continue;
        const atMergeSide =
          ts.state === "READY_TO_MERGE" ||
          (ts.state === "BLOCKED_HUMAN" && ts.block?.resume === "READY_TO_MERGE");
        if (atMergeSide && isMergedIntoBase(absRepoRoot, task.id, spec.base_branch, task.handoff_path, true)) {
          ts.state = "MERGED";
        }
      }
    }
  }
  const outDir = resolve(opts.outDir ?? join(absRepoRoot, "benchmarks", "corpus", opts.batchId));
  const extraExclude = opts.excludePathPrefixes ?? [];
  const extraSecrets = opts.extraSecrets ?? [];

  const sftRows: Record<string, unknown>[] = [];
  const trajRows: Record<string, unknown>[] = [];
  const dpoRows: Record<string, unknown>[] = [];
  const frictionRows: Record<string, unknown>[] = [];

  interface MetricsRow {
    readonly taskId: string;
    readonly targetModule: string;
    readonly taskState: string;
    readonly summary: CoderMetricsSummary;
    readonly temperature: number | null;
  }
  const metricsRows: MetricsRow[] = [];

  const sortedTasks = [...spec.tasks].sort((a, b) => cmpAscii(a.id, b.id));
  const headShort = git(absRepoRoot, ["rev-parse", "--short", "HEAD"]).out.trim() || "unknown";

  for (const task of sortedTasks) {
    const targetModule = task.target_module ?? "";
    const ts = state?.tasks[task.id];
    const isMerged = ts?.state === "MERGED";
    const isHoldout = targetModule !== "" && isHoldoutCorpusPath(targetModule, extraExclude);
    const attempts = readTaskAttempts(absRepoRoot, opts.batchId, task.id);
    // 按 coder_label 稳定分组排序，保留同一 coder_label 内 attempts.jsonl 原始追加时间序（防止跨 epoch 续跑时同 seq 记录交错）
    const sortedAttempts = attempts
      .map((a, idx) => ({ a, idx }))
      .sort((x, y) => cmpAscii(x.a.coder_label, y.a.coder_label) || x.idx - y.idx)
      .map((x) => x.a);
    const specCommit = sortedAttempts.find((a) => a.spec_commit !== "" && a.spec_commit !== "unknown")?.spec_commit ?? headShort;

    const jniRel = targetModule !== "" ? targetModule + ".jni" : "";
    const jnRel = targetModule !== "" ? targetModule + ".jn" : "";
    const lookupRevs: string[] = [];
    if (isMerged && ts?.lastCommit !== null && ts?.lastCommit !== undefined && ts.lastCommit !== "") {
      lookupRevs.push(ts.lastCommit);
    }
    lookupRevs.push(effBase, "HEAD", spec.base_branch);

    const rawJni = jniRel !== "" ? readRepoFileAtOrDisk(absRepoRoot, jniRel, lookupRevs) : null;
    let blueprintDeclMd = "";
    let blueprintStripFailed = false;
    if (rawJni !== null) {
      try {
        blueprintDeclMd = stripJennyTestPreserveLines(rawJni, jniRel).stripped;
      } catch {
        // FC-2 失败关闭：严禁回退含 jenny_test 的 rawJni，置空并跳过依赖脱敏蓝图的样本导出
        blueprintDeclMd = "";
        blueprintStripFailed = true;
      }
    }

    // 1. SFT 正样本（严守铁律：仅 MERGED 且非留出路径，且 FC-2 脱敏成功）
    let acceptedImplJn: string | null = null;
    if (isMerged && !isHoldout && !blueprintStripFailed && targetModule !== "" && jnRel !== "") {
      acceptedImplJn = readRepoFileAtOrDisk(absRepoRoot, jnRel, lookupRevs);
      if (acceptedImplJn !== null && blueprintDeclMd !== "") {
        let depBlueprints: { module_path: string; rel_path: string; decl_md: string }[] = [];
        try {
          if (existsSync(join(absRepoRoot, jniRel))) {
            depBlueprints = collectReachableDepDeclarations(absRepoRoot, targetModule).map((d) => ({
              module_path: d.modulePath,
              rel_path: d.relPath,
              decl_md: d.strippedJni,
            }));
          }
        } catch {
          depBlueprints = [];
        }
        const primarySummaries = summarizeCoderMetrics(sortedAttempts).filter((m) => m.coderRole === "primary");
        const strictHandlesPassed = primarySummaries.length === 0 ? true : primarySummaries.some((m) => m.finalFunctionalPass);
        sftRows.push({
          schema_version: 1,
          sample_id: `${opts.batchId}:${task.id}:${targetModule}`,
          batch_id: opts.batchId,
          task_id: task.id,
          spec_commit: specCommit,
          target_module: targetModule,
          dependency_blueprints: depBlueprints,
          blueprint_decl_md: blueprintDeclMd,
          accepted_impl_jn: acceptedImplJn,
          verification: {
            merged: true,
            jenny_check_gc_forbid: true,
            strict_handles_passed: strictHandlesPassed,
            last_commit: ts?.lastCommit ?? null,
          },
        });
      }
    }

    // 2. 自愈轨迹（traj_self_heal.jsonl）与指标表行
    const summaries = [...summarizeCoderMetrics(sortedAttempts)].sort((a, b) => cmpAscii(a.coderLabel, b.coderLabel));
    const attemptsByCoder = new Map<string, StdAttemptRecord[]>();
    for (const a of sortedAttempts) {
      let arr = attemptsByCoder.get(a.coder_label);
      if (arr === undefined) { arr = []; attemptsByCoder.set(a.coder_label, arr); }
      arr.push(a);
    }

    for (const sum of summaries) {
      const list = attemptsByCoder.get(sum.coderLabel) ?? [];
      const firstTemp = list.find((a) => a.temperature !== null)?.temperature ?? null;
      metricsRows.push({
        taskId: task.id,
        targetModule: targetModule || "—",
        taskState: ts?.state ?? "UNKNOWN",
        summary: sum,
        temperature: firstTemp,
      });

      const totalHealRounds = sum.compileHealRoundsUsed + sum.blindHealRoundsUsed;
      const converged = sum.finalStaticPass || sum.finalFunctionalPass;
      if (!isHoldout && !blueprintStripFailed && totalHealRounds >= 1 && converged) {
        const epochs = splitCoderEpochs(list);
        const latestEpoch = epochs[epochs.length - 1] ?? list;
        const conv = readConversationJson(absRepoRoot, opts.batchId, task.id, sum.coderLabel);
        const turns = conv !== null
          ? conv.map((m) => ({ role: m.role, content: m.content }))
          : latestEpoch
              .filter((a) => a.phase !== "shadow_final_eval")
              .map((a) => ({
                seq: a.seq,
                phase: a.phase,
                reply_kind: a.reply_kind,
                snapshot_rel_path: a.snapshot_rel_path,
                check_passed: a.check_result?.passed ?? null,
                error_codes: a.check_result?.error_codes ?? [],
                blind_passed: a.blind_test_result?.passed ?? null,
              }));
        trajRows.push({
          schema_version: 1,
          trajectory_id: `${opts.batchId}:${task.id}:${sum.coderLabel}`,
          batch_id: opts.batchId,
          task_id: task.id,
          spec_commit: specCommit,
          target_module: targetModule,
          coder_label: sum.coderLabel,
          coder_model: sum.model,
          blueprint_decl_md: blueprintDeclMd,
          turns,
          final_accepted: isMerged && !isHoldout && sum.coderRole === "primary" && sum.finalFunctionalPass,
          heal_rounds: {
            compile: sum.compileHealRoundsUsed,
            blind: sum.blindHealRoundsUsed,
            total: totalHealRounds,
          },
        });
      }
    }

    // 3. DPO 偏好对（严守铁律：仅 MERGED 且非留出路径且 FC-2 脱敏成功的 acceptedImplJn 才可作 chosen_jn；
    //    同一 coder_label 经历续跑多 epoch 时只从最新有效 epoch 采样，防止被覆写快照或基线故障旧 epoch 产假负样本；
    //    验收返工轮因 coder_label 附带 -reworkN 后缀天然独立成组，仍完整保留 holdout_probe DPO 对）
    if (isMerged && !isHoldout && !blueprintStripFailed && acceptedImplJn !== null && blueprintDeclMd !== "") {
      const chosenNorm = acceptedImplJn.trim();
      const seenRejected = new Set<string>();
      for (const [, coderAttempts] of attemptsByCoder) {
        const epochs = splitCoderEpochs(coderAttempts);
        const epoch = epochs[epochs.length - 1];
        if (epoch === undefined) continue;
        for (const a of epoch) {
          if (a.reply_kind !== "code") continue;
          if (a.phase === "shadow_final_eval") continue;
          const rej = readSnapshotText(absRepoRoot, opts.batchId, task.id, a.snapshot_rel_path);
          if (rej === null || rej.trim() === "" || rej.trim() === chosenNorm) continue;

          let failureStage: "check" | "hidden_test" | "holdout_probe" | null = null;
          let reasonCodes: string[] = [];

          if (a.check_result !== null && !a.check_result.passed) {
            failureStage = "check";
            reasonCodes = a.check_result.error_codes.length > 0 ? [...a.check_result.error_codes] : ["CHECK_ERROR"];
          } else if (a.blind_test_result !== null && !a.blind_test_result.passed) {
            failureStage = "hidden_test";
            reasonCodes = ["BLIND_TEST_FAIL"];
          } else if (
            a.coder_role === "shadow" &&
            epoch.some(
              (s) =>
                s.phase === "shadow_final_eval" &&
                s.seq === a.seq &&
                s.blind_test_result !== null &&
                !s.blind_test_result.passed,
            )
          ) {
            failureStage = "hidden_test";
            reasonCodes = ["SHADOW_BLIND_TEST_FAIL"];
          } else if (
            a.coder_role === "primary" &&
            a.check_result?.passed === true &&
            a.blind_test_result?.passed === true
          ) {
            // 静态与隐藏测试均通过，但与最终采纳稿不同（含首轮与中间返工轮被独立验收探针退回的草稿）
            failureStage = "holdout_probe";
            reasonCodes = ["ACCEPTANCE_REWORK"];
          }

          if (failureStage === null) continue;
          const dedupKey = `${a.coder_label}:${failureStage}:${rej.trim()}`;
          if (seenRejected.has(dedupKey)) continue;
          seenRejected.add(dedupKey);

          dpoRows.push({
            schema_version: 1,
            pair_id: `${opts.batchId}:${task.id}:${a.coder_label}:seq_${String(a.seq).padStart(3, "0")}`,
            batch_id: opts.batchId,
            task_id: task.id,
            spec_commit: specCommit,
            target_module: targetModule,
            coder_label: a.coder_label,
            blueprint_decl_md: blueprintDeclMd,
            chosen_jn: acceptedImplJn,
            rejected_jn: rej,
            rejected_reason_codes: reasonCodes,
            failure_stage: failureStage,
          });
        }
      }
    }

    // 4. 摩擦事件（report_issue + 验收 friction_items）
    let reportIdx = 0;
    for (const a of sortedAttempts) {
      if (a.reply_kind === "report_issue" && a.report_issue !== null) {
        reportIdx += 1;
        frictionRows.push({
          schema_version: 1,
          event_id: `${opts.batchId}:${task.id}:report_issue:${a.coder_label}:${reportIdx}`,
          batch_id: opts.batchId,
          task_id: task.id,
          target_module: targetModule,
          spec_commit: a.spec_commit,
          source: "coder_report_issue",
          coder_label: a.coder_label,
          coder_model: a.model,
          issue_kind: a.report_issue.issue_kind,
          missing_or_conflict: a.report_issue.missing_or_conflict,
          detail: a.report_issue.detail,
          ts: a.ts,
        });
      }
    }
    const accFrictions = readAcceptanceFrictions(absRepoRoot, opts.batchId, task.id);
    accFrictions.forEach((f, idx) => {
      frictionRows.push({
        schema_version: 1,
        event_id: `${opts.batchId}:${task.id}:acceptance:${idx + 1}`,
        batch_id: f.batch_id,
        task_id: f.task_id,
        target_module: f.target_module,
        spec_commit: f.spec_commit,
        source: "acceptance_friction",
        category: f.category,
        summary: f.summary,
        ...(f.diag_codes === undefined ? {} : { diag_codes: f.diag_codes }),
        ...(f.root_cause === undefined ? {} : { root_cause: f.root_cause }),
        ...(f.action_taken === undefined ? {} : { action_taken: f.action_taken }),
        ...(f.ledger_id === undefined ? {} : { ledger_id: f.ledger_id }),
        ts: f.ts,
      });
    });
  }

  // 5. 生成确定性 batch_ai_metrics.md（不含动态时间戳，保证逐字节幂等）
  const mdLines: string[] = [
    `# 批次 \`${opts.batchId}\` AI 编码指标与语料导出汇总`,
    "",
    `- **工作流**：\`${spec.workflow ?? "compiler"}\``,
    `- **任务数**：${sortedTasks.length}`,
    `- **导出样本统计**：SFT 正样本 \`${sftRows.length}\` 条 · 自愈轨迹 \`${trajRows.length}\` 条 · DPO 偏好对 \`${dpoRows.length}\` 条 · 摩擦事件 \`${frictionRows.length}\` 条`,
    "",
    "## 按任务与编码器实测明细",
    "",
    "| Task | Target Module | State | Coder | Role | Model | Model Version | Temp | Prefix Tier | Prefix SHA | Static Pass@1 | Functional Pass@1 | Compile Heal | Blind Heal | SHR | Cache Hit | Cost (USD) |",
    "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :-: | :--- | :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |",
  ];
  if (metricsRows.length === 0) {
    mdLines.push("| — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |");
  } else {
    for (const r of metricsRows) {
      const s = r.summary;
      mdLines.push(
        "| " + [
          escMdCell(r.taskId),
          escMdCell(r.targetModule),
          escMdCell(r.taskState),
          escMdCell(s.coderLabel),
          escMdCell(s.coderRole),
          escMdCell(s.model),
          escMdCell(s.modelVersion ?? "—"),
          r.temperature === null ? "—" : String(r.temperature),
          escMdCell(s.prefixTier),
          escMdCell(s.prefixSha256.slice(0, 12)),
          s.staticPassAt1 ? "PASS" : "FAIL",
          s.functionalPassAt1 ? "PASS" : "FAIL",
          String(s.compileHealRoundsUsed),
          String(s.blindHealRoundsUsed),
          s.shrFirstDraftHit ? "HIT" : "0",
          (s.cacheHitRate * 100).toFixed(1) + "%",
          "$" + s.totalCostUsd.toFixed(4),
        ].join(" | ") + " |",
      );
    }
  }
  const metricsMd = redact(mdLines.join("\n") + "\n", extraSecrets);

  mkdirSync(outDir, { recursive: true });
  const files: ExportBatchCorpusFiles = {
    sft: join(outDir, "sft_blueprint_impl.jsonl"),
    traj: join(outDir, "traj_self_heal.jsonl"),
    dpo: join(outDir, "pref_dpo_pairs.jsonl"),
    friction: join(outDir, "friction_events.jsonl"),
    metrics: join(outDir, "batch_ai_metrics.md"),
  };

  atomicWriteUtf8(files.sft, formatJsonl(sftRows, extraSecrets));
  atomicWriteUtf8(files.traj, formatJsonl(trajRows, extraSecrets));
  atomicWriteUtf8(files.dpo, formatJsonl(dpoRows, extraSecrets));
  atomicWriteUtf8(files.friction, formatJsonl(frictionRows, extraSecrets));
  atomicWriteUtf8(files.metrics, metricsMd);

  return {
    batchId: opts.batchId,
    outDir,
    files,
    counts: {
      sft: sftRows.length,
      traj: trajRows.length,
      dpo: dpoRows.length,
      friction: frictionRows.length,
      metricsRows: metricsRows.length,
    },
  };
}
