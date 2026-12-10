// ============================================================================
// runner_chat —— std_factory 纯对话多轮执行器、端点串行队列与 CLI 空目录适配器
//
// 依据：
//   - docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md（v3）§1.2、§2.1、§2.3.2、§4.2、§5（FC-4、FC-6）
//   - docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md §2.1
//
// 设计原则：
//   - 零第三方依赖（使用 Node 原生全局 fetch 与 node:child_process），严格兼容 tools/tsconfig.json；
//   - 运行期二次复核 FC-6 外发白名单时只认批次级 batchAllowedApiHosts（绝不读取被 task.override 遮蔽的值）；
//   - 密钥明文经 redact / redactDeep 全链路脱敏，绝不写入错误文本或日志；
//   - CLI 适配器严格在仓外新建空临时目录执行，绝不传 --json-schema，close() 负责清理目录。
// ============================================================================

import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { redact } from "./redact.ts";
import { CLAUDE_DISALLOWED_TOOLS, resolveBin } from "./runner_local.ts";
import { resolveModelEffort, type BatchSpec, type TokenUsage } from "./types.ts";

// ---------------------------------------------------------------------------
// 导出类型契约
// ---------------------------------------------------------------------------

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  readonly role: ChatRole;
  readonly content: string;
}

export interface ChatTurnResult {
  readonly ok: boolean;
  readonly rawReplyText: string;
  readonly messagesSnapshot: readonly ChatMessage[];
  readonly usage?: TokenUsage;
  readonly costUsd?: number;
  readonly modelVersion?: string;
  readonly latencyMs: number;
  readonly error?: string;
}

export interface PackedCoderSession {
  sendTurn(userContent: string): Promise<ChatTurnResult>;
  close(): void;
}

export type RuntimeEndpointValidation =
  | {
      readonly ok: true;
      readonly baseUrlNormalized: string;
      readonly endpointKey: string;
      readonly isLoopback: boolean;
      readonly apiKey?: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export interface OpenAiChatSessionOptions {
  readonly apiBaseUrl: string;
  readonly apiKeyEnv?: string;
  /** 必须直接传入批次级 batchSpec.defaults.allowed_api_hosts（严禁读取 effectiveDefaults！） */
  readonly batchAllowedApiHosts?: readonly string[];
  readonly model: string;
  readonly systemPrompt: string;
  readonly temperature?: number;
  readonly seed?: number;
  readonly maxTokens?: number;
  readonly timeoutSec?: number;
  readonly maxRetries?: number;
  readonly initialBackoffMs?: number;
  readonly maxBackoffMs?: number;
  readonly queue?: EndpointSerialQueue;
  readonly costTracker?: BatchCostTracker;
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
}

export interface CliSpawnRequest {
  readonly bin: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutSec: number;
}

export interface CliSpawnResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut?: boolean;
}

export type CliSpawnFn = (req: CliSpawnRequest) => Promise<CliSpawnResult>;

export interface BuildPackedCliInvocationOptions {
  readonly cli: "agy" | "claude";
  readonly prompt: string;
  readonly model?: string;
  readonly effort?: string;
  readonly sessionId?: string;
  readonly cliBinOverride?: string;
  readonly cliArgsPrefix?: readonly string[];
}

export interface PackedCliInvocation {
  readonly bin: string;
  readonly args: readonly string[];
}

export interface ParsedPackedCliOutput {
  readonly ok: boolean;
  readonly replyText: string;
  readonly sessionId?: string;
  readonly usage?: TokenUsage;
  readonly costUsd?: number;
  readonly modelVersion?: string;
  readonly error?: string;
}

export interface CliChatSessionOptions {
  readonly cli: "agy" | "claude";
  readonly model?: string;
  readonly effort?: string;
  readonly systemPrompt: string;
  readonly repoRoot: string;
  readonly worktreePath?: string;
  readonly tempRoot?: string;
  readonly timeoutSec?: number;
  readonly cliBinOverride?: string;
  readonly cliArgsPrefix?: readonly string[];
  readonly spawnCli?: CliSpawnFn;
  readonly queue?: EndpointSerialQueue;
  readonly costTracker?: BatchCostTracker;
  readonly env?: NodeJS.ProcessEnv;
}

// ---------------------------------------------------------------------------
// 常量与内部工具
// ---------------------------------------------------------------------------

const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const RETRYABLE_HTTP_STATUS: ReadonlySet<number> = new Set([429, 502, 503, 504]);
const BEARER_RE = /\b(Bearer\s+)[^\s"',;}\]]+/gi;

const DEFAULT_TIMEOUT_SEC = 300;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_INITIAL_BACKOFF_MS = 1000;
const DEFAULT_MAX_BACKOFF_MS = 30_000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function numOrZero(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0;
}

function finiteNonNeg(x: unknown): number | undefined {
  return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : undefined;
}

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function redactErrorText(text: string, extraSecrets: readonly string[]): string {
  const maskedBearer = text.replace(BEARER_RE, "$1***");
  let out = redact(maskedBearer, extraSecrets);
  for (const s of extraSecrets) {
    if (s !== "" && s.length < 6) {
      out = out.split(s).join("***");
    }
  }
  return out;
}

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((res) => setTimeout(res, ms));
}

function parseRetryAfterMs(headerVal: string | null, fallbackMs: number, maxBackoffMs: number): number {
  if (headerVal === null || headerVal.trim() === "") {
    return Math.min(maxBackoffMs, fallbackMs);
  }
  const trimmed = headerVal.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(maxBackoffMs, Math.round(secs * 1000));
    }
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.min(maxBackoffMs, Math.max(0, parsedDate - Date.now()));
  }
  return Math.min(maxBackoffMs, fallbackMs);
}

// ---------------------------------------------------------------------------
// 1. EndpointSerialQueue（S5 单卡 Ollama 保护）与 BatchCostTracker（预算熔断）
// ---------------------------------------------------------------------------

/** 归一化端点键：URL 取 origin.toLowerCase() + 去尾斜杠 pathname；非 URL 键（如 cli:agy）小写去空白 */
export function normalizeEndpointKey(apiBaseUrl: string): string {
  const trimmed = apiBaseUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin.toLowerCase()}${cleanPath}`;
  }
  return trimmed.toLowerCase();
}

/** 按归一化端点键维护 FIFO Promise 互斥锁：同一端点严格串行，不同端点并发互不阻塞 */
export class EndpointSerialQueue {
  readonly #tails = new Map<string, Promise<void>>();

  async enqueue<T>(endpointKey: string, task: () => Promise<T>): Promise<T> {
    const key = normalizeEndpointKey(endpointKey);
    const prev = this.#tails.get(key) ?? Promise.resolve();

    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const next = prev.then(() => gate);
    this.#tails.set(key, next);

    await prev;
    try {
      return await task();
    } finally {
      release();
      if (this.#tails.get(key) === next) {
        this.#tails.delete(key);
      }
    }
  }
}

/** 批次级累计费用熔断器（S5） */
export class BatchCostTracker {
  readonly limitUsd?: number;
  #spentUsd = 0;

  constructor(maxBatchCostUsd?: number) {
    if (maxBatchCostUsd !== undefined) {
      if (!Number.isFinite(maxBatchCostUsd) || maxBatchCostUsd <= 0) {
        throw new Error(`maxBatchCostUsd 必须是正有限数，实得 ${String(maxBatchCostUsd)}`);
      }
      this.limitUsd = maxBatchCostUsd;
    }
  }

  get spentUsd(): number {
    return this.#spentUsd;
  }

  checkBudget(): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    if (this.limitUsd !== undefined && this.#spentUsd >= this.limitUsd) {
      return {
        ok: false,
        error: `批次费用预算熔断（max_batch_cost_usd）：已累计 $${this.#spentUsd.toFixed(4)} >= 上限 $${this.limitUsd.toFixed(4)}，拒绝发出新请求`,
      };
    }
    return { ok: true };
  }

  recordCost(costUsd?: number): void {
    if (typeof costUsd === "number" && Number.isFinite(costUsd) && costUsd > 0) {
      this.#spentUsd += costUsd;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. 运行期 FC-6 外发白名单与密钥校验（批次级真值源）
// ---------------------------------------------------------------------------

/** 显式仅从批次级 batchSpec.defaults 读取外发白名单，杜绝被 task.override 遮蔽 */
export function extractBatchAllowedApiHosts(batchSpec: Pick<BatchSpec, "defaults">): readonly string[] {
  return batchSpec.defaults.allowed_api_hosts ? [...batchSpec.defaults.allowed_api_hosts] : [];
}

/** 运行期 FC-6 二次校验：协议、禁 URL 内嵌凭证、非回环主机须命中批次级白名单且配有效环境变量密钥 */
export function validateRuntimeOpenAiEndpoint(opts: {
  readonly apiBaseUrl: string;
  readonly apiKeyEnv?: string;
  readonly batchAllowedApiHosts?: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
}): RuntimeEndpointValidation {
  const rawUrl = opts.apiBaseUrl;
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
    return { ok: false, error: "FC-6 拦截：api_base_url 必须是非空 URL 字符串" };
  }
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `FC-6 拦截：api_base_url 不是合法的 http/https URL：${JSON.stringify(trimmed)}` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: `FC-6 拦截：api_base_url 仅支持 http:// 或 https://，实得 ${JSON.stringify(parsed.protocol)}` };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, error: "FC-6 拦截：禁止在 api_base_url 中内嵌用户名或密码凭证" };
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    return { ok: false, error: "FC-6 拦截：api_base_url 不得包含查询参数（?）或片段（#）" };
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = stripBrackets(host);
  const isLoopback = LOOPBACK_HOSTS.has(host) || LOOPBACK_HOSTS.has(bareHost);

  const allowedSet = new Set<string>();
  for (const h of opts.batchAllowedApiHosts ?? []) {
    const norm = h.trim().toLowerCase();
    if (norm === "" || /\s|:\/\/|\//.test(norm)) continue;
    allowedSet.add(norm);
    allowedSet.add(stripBrackets(norm));
  }

  if (!isLoopback && !allowedSet.has(host) && !allowedSet.has(bareHost)) {
    return {
      ok: false,
      error:
        `FC-6 拦截：外部域名 ${JSON.stringify(parsed.hostname)} 未在批次级 defaults.allowed_api_hosts 白名单中授权` +
        "（仅本机回环 127.0.0.1 / localhost / [::1] 默认放行）",
    };
  }

  const env = opts.env ?? process.env;
  let apiKey: string | undefined;
  if (opts.apiKeyEnv !== undefined && opts.apiKeyEnv !== "") {
    if (!ENV_NAME_RE.test(opts.apiKeyEnv)) {
      return {
        ok: false,
        error: `FC-6 拦截：api_key_env 必须是合法环境变量名（/^[A-Z_][A-Z0-9_]*$/），实得 ${JSON.stringify(opts.apiKeyEnv)}`,
      };
    }
    const rawKey = env[opts.apiKeyEnv];
    if (typeof rawKey === "string" && rawKey.trim() !== "") {
      apiKey = rawKey.trim();
    } else if (!isLoopback) {
      return {
        ok: false,
        error: `FC-6 拦截：外部端点 ${parsed.hostname} 所需的环境变量 ${opts.apiKeyEnv} 未设置或为空`,
      };
    }
  } else if (!isLoopback) {
    return {
      ok: false,
      error: `FC-6 拦截：外部端点 ${parsed.hostname} 必须配置非空的 api_key_env 并在环境中提供有效密钥`,
    };
  }

  const baseUrlNormalized = trimmed.replace(/\/+$/, "");
  const endpointKey = normalizeEndpointKey(baseUrlNormalized);
  return {
    ok: true,
    baseUrlNormalized,
    endpointKey,
    isLoopback,
    ...(apiKey === undefined ? {} : { apiKey }),
  };
}

// ---------------------------------------------------------------------------
// 3. 多厂商 Usage / Cache / Model / Cost 归一（S2、Q4）
// ---------------------------------------------------------------------------

/** 兼容 OpenAI / DeepSeek / Anthropic / Ollama 响应格式归一为 TokenUsage + modelVersion + costUsd */
export function normalizeChatUsage(rawResponse: unknown): {
  readonly usage?: TokenUsage;
  readonly modelVersion?: string;
  readonly costUsd?: number;
} {
  if (!isRecord(rawResponse)) return {};

  let modelVersion: string | undefined;
  const mu = rawResponse["modelUsage"];
  if (isRecord(mu)) {
    const firstKey = Object.keys(mu)[0];
    if (firstKey !== undefined && firstKey.trim() !== "") modelVersion = firstKey.trim();
  }
  if (modelVersion === undefined && typeof rawResponse["model"] === "string" && rawResponse["model"].trim() !== "") {
    modelVersion = rawResponse["model"].trim();
  }

  const rawUsage = isRecord(rawResponse["usage"]) ? rawResponse["usage"] : undefined;
  let costUsd =
    finiteNonNeg(rawResponse["total_cost_usd"]) ??
    finiteNonNeg(rawResponse["cost_usd"]) ??
    (rawUsage !== undefined ? finiteNonNeg(rawUsage["cost"]) ?? finiteNonNeg(rawUsage["total_cost_usd"]) : undefined);

  let usage: TokenUsage | undefined;
  if (rawUsage !== undefined) {
    const promptDetails = isRecord(rawUsage["prompt_tokens_details"]) ? rawUsage["prompt_tokens_details"] : undefined;
    const completionDetails = isRecord(rawUsage["completion_tokens_details"]) ? rawUsage["completion_tokens_details"] : undefined;
    const outputDetails = isRecord(rawUsage["output_tokens_details"]) ? rawUsage["output_tokens_details"] : undefined;

    const isPromptStyle = typeof rawUsage["prompt_tokens"] === "number";
    const input = numOrZero(rawUsage["prompt_tokens"] ?? rawUsage["input_tokens"] ?? rawResponse["prompt_eval_count"]);
    const output = numOrZero(rawUsage["completion_tokens"] ?? rawUsage["output_tokens"] ?? rawResponse["eval_count"]);
    const thinking = numOrZero(
      completionDetails?.["reasoning_tokens"] ??
        rawUsage["reasoning_tokens"] ??
        rawUsage["thinking_tokens"] ??
        outputDetails?.["thinking_tokens"],
    );
    const cacheRead = numOrZero(
      promptDetails?.["cached_tokens"] ??
        rawUsage["prompt_cache_hit_tokens"] ??
        rawUsage["cache_read_input_tokens"] ??
        rawUsage["cache_read_tokens"],
    );
    const cacheCreate = numOrZero(rawUsage["cache_creation_input_tokens"] ?? rawUsage["cache_creation_tokens"]);

    const explicitTotal = finiteNonNeg(rawUsage["total_tokens"]);
    const total =
      explicitTotal !== undefined
        ? explicitTotal
        : isPromptStyle
          ? input + output
          : input + output + cacheRead + cacheCreate;

    usage = {
      input_tokens: input,
      output_tokens: output,
      thinking_tokens: thinking,
      cache_read_tokens: cacheRead,
      cache_creation_tokens: cacheCreate,
      total_tokens: total,
    };
  } else if (
    typeof rawResponse["prompt_eval_count"] === "number" ||
    typeof rawResponse["eval_count"] === "number"
  ) {
    const input = numOrZero(rawResponse["prompt_eval_count"]);
    const output = numOrZero(rawResponse["eval_count"]);
    usage = {
      input_tokens: input,
      output_tokens: output,
      thinking_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      total_tokens: input + output,
    };
  }

  return {
    ...(usage === undefined ? {} : { usage }),
    ...(modelVersion === undefined ? {} : { modelVersion }),
    ...(costUsd === undefined ? {} : { costUsd }),
  };
}

function extractOpenAiReplyText(json: Record<string, unknown>): string | null {
  const choices = json["choices"];
  if (Array.isArray(choices) && choices.length > 0 && isRecord(choices[0])) {
    const msg = choices[0]["message"];
    if (isRecord(msg)) {
      const content = msg["content"];
      if (typeof content === "string") return content;
      if (Array.isArray(content)) {
        const parts: string[] = [];
        for (const p of content) {
          if (typeof p === "string") parts.push(p);
          else if (isRecord(p) && typeof p["text"] === "string") parts.push(p["text"]);
        }
        if (parts.length > 0) return parts.join("");
      }
    }
    if (typeof choices[0]["text"] === "string") return choices[0]["text"];
  }
  const topMsg = json["message"];
  if (isRecord(topMsg) && typeof topMsg["content"] === "string") {
    return topMsg["content"];
  }
  return null;
}

// ---------------------------------------------------------------------------
// 4. OpenAI-Compatible 纯对话执行器（零依赖原生 fetch）
// ---------------------------------------------------------------------------

export function createOpenAiChatSession(opts: OpenAiChatSessionOptions): PackedCoderSession {
  const check = validateRuntimeOpenAiEndpoint({
    apiBaseUrl: opts.apiBaseUrl,
    ...(opts.apiKeyEnv === undefined ? {} : { apiKeyEnv: opts.apiKeyEnv }),
    ...(opts.batchAllowedApiHosts === undefined ? {} : { batchAllowedApiHosts: opts.batchAllowedApiHosts }),
    ...(opts.env === undefined ? {} : { env: opts.env }),
  });
  if (!check.ok) {
    throw new Error(check.error);
  }

  const endpointUrl = `${check.baseUrlNormalized}/chat/completions`;
  const endpointKey = check.endpointKey;
  const apiKey = check.apiKey;
  const extraSecrets: readonly string[] = apiKey !== undefined ? [apiKey] : [];
  const temperature = opts.temperature ?? 0;
  const timeoutSec = opts.timeoutSec ?? DEFAULT_TIMEOUT_SEC;
  const maxRetries = Math.max(0, Math.floor(opts.maxRetries ?? DEFAULT_MAX_RETRIES));
  const initialBackoffMs = Math.max(0, opts.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS);
  const maxBackoffMs = Math.max(initialBackoffMs, opts.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS);
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;

  const history: ChatMessage[] = [{ role: "system", content: opts.systemPrompt }];
  let closed = false;

  const executeHttpTurn = async (userContent: string): Promise<ChatTurnResult> => {
    const startedMs = Date.now();
    const requestMessages: ChatMessage[] = [...history, { role: "user", content: userContent }];

    if (closed) {
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: 0,
        error: "会话已关闭，无法继续发送对话轮次",
      };
    }

    const preBudget = opts.costTracker?.checkBudget();
    if (preBudget !== undefined && !preBudget.ok) {
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: Date.now() - startedMs,
        error: preBudget.error,
      };
    }

    const payload: Record<string, unknown> = {
      model: opts.model,
      messages: requestMessages,
      temperature,
    };
    if (opts.seed !== undefined) payload["seed"] = opts.seed;
    if (opts.maxTokens !== undefined) payload["max_tokens"] = opts.maxTokens;

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey !== undefined) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }

    const bodyStr = JSON.stringify(payload);
    let lastError = "未知网络错误";

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      let resp: Response;
      try {
        resp = await fetchFn(endpointUrl, {
          method: "POST",
          headers,
          body: bodyStr,
          signal: AbortSignal.timeout(Math.max(100, Math.round(timeoutSec * 1000))),
        });
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : String(err);
        lastError = redactErrorText(`网络请求异常：${rawErr}`, extraSecrets);
        if (attempt < maxRetries) {
          const delay = Math.min(maxBackoffMs, initialBackoffMs * 2 ** attempt);
          await sleepMs(delay);
          continue;
        }
        return {
          ok: false,
          rawReplyText: "",
          messagesSnapshot: requestMessages,
          latencyMs: Date.now() - startedMs,
          error: lastError,
        };
      }

      if (resp.ok) {
        let rawText = "";
        try {
          rawText = await resp.text();
        } catch (err) {
          lastError = redactErrorText(`读取响应体失败：${err instanceof Error ? err.message : String(err)}`, extraSecrets);
          return {
            ok: false,
            rawReplyText: "",
            messagesSnapshot: requestMessages,
            latencyMs: Date.now() - startedMs,
            error: lastError,
          };
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch (err) {
          return {
            ok: false,
            rawReplyText: "",
            messagesSnapshot: requestMessages,
            latencyMs: Date.now() - startedMs,
            error: redactErrorText(`响应体不是合法 JSON：${err instanceof Error ? err.message : String(err)}`, extraSecrets),
          };
        }
        if (!isRecord(parsed)) {
          return {
            ok: false,
            rawReplyText: "",
            messagesSnapshot: requestMessages,
            latencyMs: Date.now() - startedMs,
            error: "响应 JSON 根节点必须是对象",
          };
        }

        const replyText = extractOpenAiReplyText(parsed);
        if (replyText === null) {
          return {
            ok: false,
            rawReplyText: "",
            messagesSnapshot: requestMessages,
            latencyMs: Date.now() - startedMs,
            error: "响应 JSON 缺少 choices[0].message.content 或 message.content 文本",
          };
        }

        const meta = normalizeChatUsage(parsed);
        if (meta.costUsd !== undefined) {
          opts.costTracker?.recordCost(meta.costUsd);
        }

        history.push({ role: "user", content: userContent }, { role: "assistant", content: replyText });
        return {
          ok: true,
          rawReplyText: replyText,
          messagesSnapshot: [...history],
          ...(meta.usage === undefined ? {} : { usage: meta.usage }),
          ...(meta.costUsd === undefined ? {} : { costUsd: meta.costUsd }),
          ...(meta.modelVersion === undefined ? {} : { modelVersion: meta.modelVersion }),
          latencyMs: Date.now() - startedMs,
        };
      }

      // 非 2xx 响应处理
      let errBody = "";
      try {
        errBody = await resp.text();
      } catch {
        errBody = "";
      }
      const snippet = errBody.length > 500 ? errBody.slice(0, 500) + "..." : errBody;
      lastError = redactErrorText(
        `HTTP ${resp.status} ${resp.statusText}${snippet === "" ? "" : `：${snippet}`}`,
        extraSecrets,
      );

      if (RETRYABLE_HTTP_STATUS.has(resp.status) && attempt < maxRetries) {
        const expDelay = Math.min(maxBackoffMs, initialBackoffMs * 2 ** attempt);
        const delay =
          resp.status === 429
            ? parseRetryAfterMs(resp.headers.get("retry-after"), expDelay, maxBackoffMs)
            : expDelay;
        await sleepMs(delay);
        continue;
      }

      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: Date.now() - startedMs,
        error: lastError,
      };
    }

    return {
      ok: false,
      rawReplyText: "",
      messagesSnapshot: requestMessages,
      latencyMs: Date.now() - startedMs,
      error: lastError,
    };
  };

  return {
    async sendTurn(userContent: string): Promise<ChatTurnResult> {
      const preBudget = opts.costTracker?.checkBudget();
      if (preBudget !== undefined && !preBudget.ok) {
        return {
          ok: false,
          rawReplyText: "",
          messagesSnapshot: [...history, { role: "user", content: userContent }],
          latencyMs: 0,
          error: preBudget.error,
        };
      }
      if (opts.queue !== undefined) {
        return opts.queue.enqueue(endpointKey, () => executeHttpTurn(userContent));
      }
      return executeHttpTurn(userContent);
    },
    close(): void {
      closed = true;
    },
  };
}

// ---------------------------------------------------------------------------
// 5. agy / claude CLI 打包纯对话适配器（Q1 + FC-4）
// ---------------------------------------------------------------------------

function canonicalDirForCompare(dir: string): string {
  const abs = resolve(dir);
  let resolved: string;
  try {
    resolved = realpathSync.native(abs);
  } catch {
    resolved = abs;
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/** FC-4 硬断言：CLI 执行目录不得等于或位于 repoRoot / worktreePath 内部 */
export function assertPathOutsideRoots(candidateDir: string, forbiddenRoots: readonly string[]): void {
  const candCanon = canonicalDirForCompare(candidateDir);
  for (const root of forbiddenRoots) {
    if (root.trim() === "") continue;
    const rootCanon = canonicalDirForCompare(root);
    const rel = relative(rootCanon, candCanon);
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
      throw new Error(
        `FC-4 熔断：打包对话 CLI 工作目录 ${candidateDir} 位于受保护仓库/worktree 目录 ${root} 内部，禁止执行`,
      );
    }
  }
}

/** 构造不带 --json-schema 的非交互续聊命令行参数（agy / claude） */
export function buildPackedCliInvocation(opts: BuildPackedCliInvocationOptions): PackedCliInvocation {
  const resolved = resolveModelEffort(opts.cli, opts.model, opts.effort);
  const cliArgs: string[] = [];

  if (opts.cli === "agy") {
    cliArgs.push("-p", opts.prompt, "--mode", "auto", "--output-format", "json");
    if (resolved.model !== undefined && resolved.model !== "") cliArgs.push("--model", resolved.model);
    if (resolved.effort !== undefined && resolved.effort !== "") cliArgs.push("--effort", resolved.effort);
    if (opts.sessionId !== undefined && opts.sessionId !== "") cliArgs.push("--conversation", opts.sessionId);
  } else {
    cliArgs.push(
      "-p",
      opts.prompt,
      "--output-format",
      "json",
      "--disallowedTools",
      CLAUDE_DISALLOWED_TOOLS,
      "--permission-mode",
      "dontAsk",
    );
    if (resolved.model !== undefined && resolved.model !== "") cliArgs.push("--model", resolved.model);
    if (resolved.effort !== undefined && resolved.effort !== "") cliArgs.push("--effort", resolved.effort);
    if (opts.sessionId !== undefined && opts.sessionId !== "") cliArgs.push("--resume", opts.sessionId);
  }

  const bin = opts.cliBinOverride ?? opts.cli;
  const prefix = opts.cliArgsPrefix ? [...opts.cliArgsPrefix] : [];
  return { bin, args: [...prefix, ...cliArgs] };
}

function tryJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function extractEnvelopeJson(stdout: string): unknown {
  const t = stdout.trim();
  const whole = tryJson(t);
  if (whole !== undefined) return whole;
  const lines = t.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]!.trimStart().startsWith("{")) {
      const parsed = tryJson(lines.slice(i).join("\n")) ?? tryJson(lines[i]!);
      if (parsed !== undefined) return parsed;
    }
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  return a >= 0 && b > a ? tryJson(t.slice(a, b + 1)) : undefined;
}

function extractCliEnvelopeErrorMessage(raw: Record<string, unknown>): string {
  const subtype = typeof raw["subtype"] === "string" && raw["subtype"].trim() !== "" ? raw["subtype"].trim() : "";
  const errField = raw["error"];
  let detail = "";
  if (typeof errField === "string" && errField.trim() !== "") {
    detail = errField.trim();
  } else if (isRecord(errField)) {
    if (typeof errField["message"] === "string" && errField["message"].trim() !== "") {
      detail = errField["message"].trim();
    } else {
      detail = JSON.stringify(errField);
    }
  } else if (errField !== undefined && errField !== null && errField !== false) {
    detail = String(errField);
  } else if (typeof raw["result"] === "string" && raw["result"].trim() !== "") {
    detail = raw["result"].trim();
  } else if (typeof raw["message"] === "string" && raw["message"].trim() !== "") {
    detail = raw["message"].trim();
  }

  const base = detail !== "" ? detail : "CLI 返回错误信封（is_error: true）";
  const withSubtype = subtype !== "" && !base.includes(subtype) ? `[${subtype}] ${base}` : base;
  return redactErrorText(withSubtype, []);
}

/** 解析 agy / claude --output-format json 信封中的纯文本回复、sessionId、usage 与费用（含 is_error / error 错误信封识别） */
export function parsePackedCliOutput(stdout: string, _cli: "agy" | "claude"): ParsedPackedCliOutput {
  const raw = extractEnvelopeJson(stdout);
  if (!isRecord(raw)) {
    return { ok: false, replyText: "", error: "CLI 输出中未找到可解析的 JSON 信封" };
  }

  const sid = [raw["session_id"], raw["conversation_id"], raw["sessionId"], raw["conversationId"]].find(
    (x): x is string => typeof x === "string" && x.trim() !== "",
  );
  const meta = normalizeChatUsage(raw);
  const metaFields = {
    ...(sid === undefined ? {} : { sessionId: sid }),
    ...(meta.usage === undefined ? {} : { usage: meta.usage }),
    ...(meta.costUsd === undefined ? {} : { costUsd: meta.costUsd }),
    ...(meta.modelVersion === undefined ? {} : { modelVersion: meta.modelVersion }),
  };

  // 先识别 CLI 错误信封（claude/agy 在 API 过载/鉴权异常时可退出码 0 并带 is_error: true 或 error 字段）
  const rawErr = raw["error"];
  const hasExplicitErrorField =
    rawErr !== undefined &&
    rawErr !== null &&
    rawErr !== false &&
    !(typeof rawErr === "string" && rawErr.trim() === "");
  if (raw["is_error"] === true || (raw["type"] === "error" && hasExplicitErrorField)) {
    return {
      ok: false,
      replyText: "",
      ...metaFields,
      error: extractCliEnvelopeErrorMessage(raw),
    };
  }

  let replyText: string | null = null;
  if (typeof raw["result"] === "string") {
    replyText = raw["result"];
  } else if (isRecord(raw["result"]) && typeof raw["result"]["text"] === "string") {
    replyText = raw["result"]["text"];
  } else if (isRecord(raw["result"]) && typeof raw["result"]["content"] === "string") {
    replyText = raw["result"]["content"];
  } else if (typeof raw["response"] === "string") {
    replyText = raw["response"];
  } else if (typeof raw["text"] === "string") {
    replyText = raw["text"];
  } else if (typeof raw["output"] === "string") {
    replyText = raw["output"];
  } else {
    replyText = extractOpenAiReplyText(raw);
  }

  if (replyText === null) {
    return {
      ok: false,
      replyText: "",
      ...metaFields,
      error: hasExplicitErrorField
        ? extractCliEnvelopeErrorMessage(raw)
        : "CLI JSON 信封缺少文本回复字段（result / response / text / message.content）",
    };
  }

  return {
    ok: true,
    replyText,
    ...metaFields,
  };
}

function defaultSpawnCli(req: CliSpawnRequest): Promise<CliSpawnResult> {
  return new Promise((res) => {
    const child = spawn(req.bin, req.args, {
      cwd: req.cwd,
      env: req.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let done = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      if (done) return;
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // 已退出
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // 已退出
        }
      }, 2000).unref();
    }, Math.max(100, Math.round(req.timeoutSec * 1000)));
    timer.unref();

    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      res({ code: -1, stdout, stderr: stderr + String(err), timedOut });
    });
    child.on("close", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      res({ code: timedOut ? 124 : (code ?? -1), stdout, stderr, timedOut });
    });
  });
}

export function createCliChatSession(opts: CliChatSessionOptions): PackedCoderSession {
  const tempParent = opts.tempRoot ?? tmpdir();
  const isolatedDir = mkdtempSync(join(tempParent, "jenny_packed_chat_"));
  const forbiddenRoots = [opts.repoRoot, ...(opts.worktreePath !== undefined ? [opts.worktreePath] : [])];
  try {
    assertPathOutsideRoots(isolatedDir, forbiddenRoots);
  } catch (err) {
    rmSync(isolatedDir, { recursive: true, force: true });
    throw err;
  }

  const env: NodeJS.ProcessEnv = opts.env === undefined ? { ...process.env } : { ...process.env, ...opts.env };
  const timeoutSec = opts.timeoutSec ?? DEFAULT_TIMEOUT_SEC;
  const spawnFn = opts.spawnCli ?? defaultSpawnCli;
  const endpointKey = `cli:${opts.cli}`;

  const history: ChatMessage[] = [{ role: "system", content: opts.systemPrompt }];
  let sessionId: string | undefined;
  let turnCount = 0;
  let closed = false;

  const executeCliTurn = async (userContent: string): Promise<ChatTurnResult> => {
    const startedMs = Date.now();
    const requestMessages: ChatMessage[] = [...history, { role: "user", content: userContent }];

    if (closed) {
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: 0,
        error: "CLI 会话已关闭，无法继续发送对话轮次",
      };
    }

    const preBudget = opts.costTracker?.checkBudget();
    if (preBudget !== undefined && !preBudget.ok) {
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: Date.now() - startedMs,
        error: preBudget.error,
      };
    }

    let bin = opts.cliBinOverride;
    if (bin === undefined) {
      if (opts.spawnCli !== undefined) {
        bin = opts.cli;
      } else {
        const found = resolveBin(opts.cli, env);
        if (found === null) {
          return {
            ok: false,
            rawReplyText: "",
            messagesSnapshot: requestMessages,
            latencyMs: Date.now() - startedMs,
            error: `找不到命令 ${opts.cli}（PATH 与 ~/.local/bin 中均不存在）`,
          };
        }
        bin = found;
      }
    }

    // 首轮合并系统提示与首条用户提示；续聊轮（已有 sessionId）仅投喂自愈反馈
    const promptForCli =
      turnCount === 0 || sessionId === undefined
        ? `${opts.systemPrompt}\n\n---\n\n${userContent}`
        : userContent;

    const inv = buildPackedCliInvocation({
      cli: opts.cli,
      prompt: promptForCli,
      ...(opts.model === undefined ? {} : { model: opts.model }),
      ...(opts.effort === undefined ? {} : { effort: opts.effort }),
      ...(sessionId === undefined ? {} : { sessionId }),
      cliBinOverride: bin,
      ...(opts.cliArgsPrefix === undefined ? {} : { cliArgsPrefix: opts.cliArgsPrefix }),
    });

    const spawned = await spawnFn({
      bin: inv.bin,
      args: inv.args,
      cwd: isolatedDir,
      env,
      timeoutSec,
    });

    if (spawned.timedOut === true) {
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        latencyMs: Date.now() - startedMs,
        error: `${opts.cli} CLI 调用超时（${timeoutSec}s）`,
      };
    }

    const parsed = parsePackedCliOutput(spawned.stdout, opts.cli);
    if (parsed.costUsd !== undefined) {
      opts.costTracker?.recordCost(parsed.costUsd);
    }

    if (spawned.code !== 0 || !parsed.ok) {
      const errDetail = redactErrorText(
        [
          spawned.code !== 0 ? `${opts.cli} 退出码 ${spawned.code}` : "",
          parsed.error ?? "",
          spawned.stderr.trim() !== "" ? `stderr: ${spawned.stderr.trim().slice(0, 400)}` : "",
        ]
          .filter((x) => x !== "")
          .join("；"),
        [],
      );
      return {
        ok: false,
        rawReplyText: "",
        messagesSnapshot: requestMessages,
        ...(parsed.usage === undefined ? {} : { usage: parsed.usage }),
        ...(parsed.costUsd === undefined ? {} : { costUsd: parsed.costUsd }),
        ...(parsed.modelVersion === undefined ? {} : { modelVersion: parsed.modelVersion }),
        latencyMs: Date.now() - startedMs,
        error: errDetail || `${opts.cli} 执行失败`,
      };
    }

    // 仅在进程成功且信封非错误态时记录续聊 sessionId，防止错误会话 ID 污染后续轮次
    if (parsed.sessionId !== undefined) {
      sessionId = parsed.sessionId;
    }

    turnCount += 1;
    history.push({ role: "user", content: userContent }, { role: "assistant", content: parsed.replyText });
    return {
      ok: true,
      rawReplyText: parsed.replyText,
      messagesSnapshot: [...history],
      ...(parsed.usage === undefined ? {} : { usage: parsed.usage }),
      ...(parsed.costUsd === undefined ? {} : { costUsd: parsed.costUsd }),
      ...(parsed.modelVersion === undefined ? {} : { modelVersion: parsed.modelVersion }),
      latencyMs: Date.now() - startedMs,
    };
  };

  return {
    async sendTurn(userContent: string): Promise<ChatTurnResult> {
      const preBudget = opts.costTracker?.checkBudget();
      if (preBudget !== undefined && !preBudget.ok) {
        return {
          ok: false,
          rawReplyText: "",
          messagesSnapshot: [...history, { role: "user", content: userContent }],
          latencyMs: 0,
          error: preBudget.error,
        };
      }
      if (opts.queue !== undefined) {
        return opts.queue.enqueue(endpointKey, () => executeCliTurn(userContent));
      }
      return executeCliTurn(userContent);
    },
    close(): void {
      if (closed) return;
      closed = true;
      rmSync(isolatedDir, { recursive: true, force: true });
    },
  };
}
