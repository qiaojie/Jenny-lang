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
// 废止语法幻觉检测（SHR）
// ---------------------------------------------------------------------------

/** 剥离行注释 //、块注释 /* ... *\/（支持嵌套）、双引号字符串与字符字面量（保留 Rust 风格生命周期 'a） */
function stripCommentsAndStringsForShr(code: string): string {
  const out: string[] = [];
  let i = 0;
  const n = code.length;

  while (i < n) {
    const ch = code[i]!;
    const next = i + 1 < n ? code[i + 1] : "";

    // 行注释 //
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && code[i] !== "\n") i += 1;
      continue;
    }

    // 块注释 /* ... */（支持嵌套）
    if (ch === "/" && next === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (code[i] === "/" && i + 1 < n && code[i + 1] === "*") {
          depth += 1;
          i += 2;
        } else if (code[i] === "*" && i + 1 < n && code[i + 1] === "/") {
          depth -= 1;
          i += 2;
        } else {
          if (code[i] === "\n") out.push("\n");
          i += 1;
        }
      }
      out.push(" ");
      continue;
    }

    // 双引号字符串字面量 "..."
    if (ch === '"') {
      out.push(" ");
      i += 1;
      while (i < n) {
        const c = code[i]!;
        if (c === "\\") {
          i += 2;
          continue;
        }
        if (c === '"') {
          i += 1;
          break;
        }
        if (c === "\n") out.push("\n");
        i += 1;
      }
      continue;
    }

    // 字符字面量：'x' 或 '\n' / '\x41' / '\u{...}'（仅匹配闭合在同行的合法字符字面量，不吞掉 'a 生命周期）
    if (ch === "'") {
      const rest = code.slice(i);
      const charLit = /^'(?:\\(?:u\{[0-9A-Fa-f]+\}|x[0-9A-Fa-f]{2}|.)|[^'\\\r\n])'/.exec(rest);
      if (charLit !== null) {
        out.push(" ");
        i += charLit[0].length;
        continue;
      }
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

const SHR_RULES: readonly { readonly id: string; readonly re: RegExp }[] = [
  { id: "::", re: /::/ },
  { id: "let", re: /(?:^|[\s{;])let\s+(?:mut\s+)?[A-Za-z_(]/m },
  { id: "&mut", re: /&\s*mut\b/ },
  { id: "lifetime('a)", re: /'[a-z_][a-z0-9_]*\b(?!')/ },
  { id: "=>", re: /=>/ },
  { id: "Option<", re: /\bOption\s*</ },
  { id: "Result<", re: /\bResult\s*</ },
];

/**
 * 轻量扫描 Jenny 已废止语法幻觉特征以观测 SHR（跳过 // / /* 注释、字符串与字符字面量）。
 * 返回命中的特征标签列表（空数组 = 零废止语法幻觉）。
 */
export function detectDeprecatedSyntaxHallucination(jnCode: string): readonly string[] {
  const cleaned = stripCommentsAndStringsForShr(jnCode);
  const hits: string[] = [];
  for (const rule of SHR_RULES) {
    if (rule.re.test(cleaned)) {
      hits.push(rule.id);
    }
  }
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
