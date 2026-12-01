// ============================================================================
// std_telemetry —— std_factory 轮次遥测采集、源码快照/对话落盘与指标聚合底座
//
// 依据：
//   - docs/plan/2026-11-28_orchestrator_std_extension_plan.md（v3）§2.3.2、§2.5、§4.2、§5（FC-6）
//   - docs/plan/2026-11-28_ai_model_training_master_plan.md §2、§4.1
//   - docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md §2.2
//
// 目录契约（.orchestrator/std_runs/<batchId>/<taskId>/）：
//   - attempts.jsonl                        UTF-8 无 BOM，每轮追加一行，全程经 redactDeep 脱敏
//   - snapshots/<safe_coder_label>/seq_NNN.jn  每次 code 回复的完整 .jn 源码快照
//   - conversations/<safe_coder_label>.json    纯净多轮消息数组（原子写入 .tmp 后 renameSync）
// ============================================================================

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { lex, type Token } from "../../compiler/src/frontend/lexer.ts";
import type { ReportIssueKind } from "./context_packer.ts";
import { redact, redactDeep } from "./redact.ts";
import type { ChatMessage } from "./runner_chat.ts";
import { orchDir } from "./store.ts";
import type { AgentCli, SkillPrefixTier, TokenUsage } from "./types.ts";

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

/** 按 coder_label 汇总 Static/Functional Pass@1、最终通过率、自愈轮次、SHR、缓存命中率与累计费用 */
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
    const first = list[0]!;
    const modelTurns = list.filter((r) => r.phase !== "shadow_final_eval");
    const firstDraft = modelTurns.find((r) => r.phase === "initial" || r.seq === 1) ?? modelTurns[0];
    const shadowEvalForFirst = list.find((r) => r.phase === "shadow_final_eval" && r.seq === 1);

    const staticPassAt1 = firstDraft?.check_result?.passed === true;
    const functionalPassAt1 =
      firstDraft?.blind_test_result?.passed === true ||
      (staticPassAt1 && shadowEvalForFirst?.blind_test_result?.passed === true);

    const reportedIssue = list.some((r) => r.reply_kind === "report_issue");
    const shrFirstDraftHit = firstDraft?.shr_hallucination?.hit === true;

    let compileHealRoundsUsed = 0;
    let blindHealRoundsUsed = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCachedTokens = 0;
    let totalCostUsd = 0;
    let modelVersion: string | null = null;

    let finalStaticPass = false;
    let finalFunctionalPass = false;

    for (const r of list) {
      if (r.compile_heal_round > compileHealRoundsUsed) compileHealRoundsUsed = r.compile_heal_round;
      if (r.blind_heal_round > blindHealRoundsUsed) blindHealRoundsUsed = r.blind_heal_round;
      if (r.model_version !== null && r.model_version !== "") modelVersion = r.model_version;

      if (r.usage !== null) {
        totalInputTokens += effectivePromptTokens(r.usage);
        totalOutputTokens += r.usage.output_tokens;
        totalCachedTokens += r.usage.cache_read_tokens;
      }
      if (r.cost_usd !== null && Number.isFinite(r.cost_usd)) {
        totalCostUsd += r.cost_usd;
      }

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

    const cacheHitRate = totalInputTokens > 0 ? totalCachedTokens / totalInputTokens : 0;

    summaries.push({
      coderLabel,
      coderRole: first.coder_role,
      cli: first.cli,
      model: first.model,
      modelVersion,
      prefixTier: first.prefix_tier,
      prefixSha256: first.prefix_sha256,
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
