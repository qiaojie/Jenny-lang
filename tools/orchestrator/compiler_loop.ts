// ============================================================================
// compiler_loop —— Worktree 原位脱敏编译自愈环、揭盲黑盒续聊与影子矩阵双跑
//
// 依据：
//   - docs/plan/archive/2026-11-28_orchestrator_std_extension_plan.md（v3）§2.3.2、§4.2、§5（FC-1、FC-3、FC-4、FC-6）
//   - docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md §2.3
//
// 核心防线：
//   - FC-1：开跑前调用 validateBlueprintFile 拒绝空壳 .jni；
//   - FC-3（原位脱敏铁锁）：withStrippedJniInPlace 在 finally 中无条件字节还原原版 .jni 并硬断言 SHA-256 一致；
//   - FC-3（影子产物铁锁）：影子矩阵外层 finally 无条件恢复原版 .jni 与主编码器 .jn 并逐一硬断言 SHA-256 一致；
//   - S2：仅退出码非 0 或 errorCount > 0 才触发编译自愈；纯警告（errorCount === 0 && warningCount > 0）仅记录不重跑；
//   - Q1：任一轮输出 report_issue 立即诚实中止、还原初始 .jn 并返回 REPORTED_ISSUE；
//   - Q3：揭盲测试失败仅透传 formatBlindTestFailureSummary 生成的零泄题黑盒摘要，严禁透传原始 stdout/stderr。
// ============================================================================

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  buildModuleContextPack,
  formatBlindTestFailureSummary,
  mergeAiJsonDiagnostics,
  parseCoderReply,
  validateBlueprintFile,
  type BlindTestSummary,
  type MergedCheckFeedback,
  type ModuleContextPack,
} from "./context_packer.ts";
import { redact } from "./redact.ts";
import {
  BatchCostTracker,
  EndpointSerialQueue,
  createCliChatSession,
  createOpenAiChatSession,
  type ChatTurnResult,
  type PackedCoderSession,
} from "./runner_chat.ts";
import {
  appendAttemptRecord,
  attemptsJsonlPath,
  detectDeprecatedSyntaxHallucination,
  readTaskAttempts,
  summarizeCoderMetrics,
  writeAttemptSnapshot,
  writeCoderConversation,
  type CoderMetricsSummary,
  type StdAttemptPhase,
  type StdBlindTestResultTelemetry,
  type StdCheckResultTelemetry,
  type StdCoderRole,
  type StdReportIssueTelemetry,
  type StdShrHallucinationTelemetry,
} from "./std_telemetry.ts";
import {
  DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS,
  DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS,
  DEFAULT_STD_PREFIX_TIER,
  type AgentCli,
  type ShadowCoderSpec,
  type SkillPrefixTier,
} from "./types.ts";

// ---------------------------------------------------------------------------
// 导出类型契约
// ---------------------------------------------------------------------------

export interface PrimaryCoderConfig {
  readonly label?: string;
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly prefixTier?: SkillPrefixTier;
  readonly apiBaseUrl?: string;
  readonly apiKeyEnv?: string;
  readonly temperature?: number;
  readonly seed?: number;
  readonly maxTokens?: number;
  readonly maxCompileHealRounds?: number;
  readonly maxBlindHealRounds?: number;
  readonly timeoutSec?: number;
}

export interface CompilerExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type CompilerRunnerFn = (args: readonly string[], cwd: string) => Promise<CompilerExecResult>;

export interface SessionFactorySpec {
  readonly role: StdCoderRole;
  readonly label: string;
  readonly cli: AgentCli;
  readonly model: string;
  readonly effort?: string;
  readonly apiBaseUrl?: string;
  readonly apiKeyEnv?: string;
  readonly temperature?: number;
  readonly seed?: number;
  readonly maxTokens?: number;
  readonly timeoutSec?: number;
  readonly systemPrompt: string;
  readonly batchAllowedApiHosts?: readonly string[];
  readonly queue: EndpointSerialQueue;
  readonly costTracker: BatchCostTracker;
}

export type SessionFactoryFn = (spec: SessionFactorySpec) => PackedCoderSession;

export type PrimaryLoopStatus =
  | "PASSED"
  | "REPORTED_ISSUE"
  | "FAILED_COMPILE"
  | "FAILED_BLIND_TEST"
  | "FAILED_TRANSPORT"
  | "FAILED_MALFORMED";

export interface RunPackedCodingLoopOptions {
  readonly repoRoot: string;
  readonly worktreePath: string;
  readonly batchId: string;
  readonly taskId: string;
  readonly targetModule: string;
  readonly specCommit?: string;
  /** 必须直接传入批次级 batchSpec.defaults.allowed_api_hosts（严禁读取 effectiveDefaults！） */
  readonly batchAllowedApiHosts?: readonly string[];
  readonly maxBatchCostUsd?: number;
  readonly primary: PrimaryCoderConfig;
  readonly shadowMatrix?: readonly ShadowCoderSpec[];
  readonly queue?: EndpointSerialQueue;
  readonly costTracker?: BatchCostTracker;
  readonly compilerRunner?: CompilerRunnerFn;
  readonly jennyScriptPath?: string;
  readonly sessionFactory?: SessionFactoryFn;
  readonly env?: NodeJS.ProcessEnv;
  readonly now?: () => string;
  readonly rollbackPrimaryOnFailure?: boolean;
  readonly runShadowsOnPrimaryFailure?: boolean;
  /** 可选：返工或预检重试轮次附加给主编码器的补充说明（如验收 rework_items 或脱敏门禁失败摘要） */
  readonly extraPromptNotes?: readonly string[];
  /**
   * 可选：是否在首轮提示词中附带工作树当前已有的目标 `.jn` 全文（默认仅当 extraPromptNotes 非空时自动开启）。
   * 首次盲写轮保持 false 以防泄题；返工/预检重试轮开启，避免无读文件工具的编码器因看不到上一版 `.jn` 上报 CONTEXT_GAP。
   */
  readonly includeExistingJnInPrompt?: boolean;
}

export interface PackedCodingLoopResult {
  readonly status: PrimaryLoopStatus;
  readonly targetModule: string;
  readonly targetJniRelPath: string;
  readonly targetJnRelPath: string;
  readonly originalJniSha256: string;
  readonly finalJnSha256: string | null;
  readonly compileHealUsed: number;
  readonly blindHealUsed: number;
  readonly reportIssue: StdReportIssueTelemetry | null;
  readonly lastCheckFeedback: MergedCheckFeedback | null;
  readonly lastBlindSummary: BlindTestSummary | null;
  readonly error: string | null;
  readonly metrics: readonly CoderMetricsSummary[];
  readonly attemptsPath: string;
}

// ---------------------------------------------------------------------------
// 通用工具与路径安全校验
// ---------------------------------------------------------------------------

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

/**
 * 落盘代码卫生归一化（Std-Found-4）：
 * 1. 剥离前导 UTF-8 BOM（\uFEFF）；
 * 2. 将 CRLF（\r\n）与孤立 CR（\r）统一归一化为 LF（\n）；
 * 3. 非空内容折叠末尾多余换行并确保末尾恰好保留 1 个 \n（空串原样返回 ""）。
 */
export function normalizeJnForDisk(raw: string): string {
  const noBom = raw.replace(/^\uFEFF+/, "");
  const lf = noBom.replace(/\r\n?/g, "\n");
  const trimmedTrailingNl = lf.replace(/\n+$/, "");
  return trimmedTrailingNl === "" ? "" : trimmedTrailingNl + "\n";
}

function canonicalForCompare(p: string): string {
  const abs = resolve(p);
  let real: string;
  try {
    real = realpathSync.native(abs);
  } catch {
    real = abs;
  }
  return process.platform === "win32" ? real.toLowerCase() : real;
}

function assertInsideDir(targetPath: string, rootDir: string, label: string): void {
  const tCanon = canonicalForCompare(targetPath);
  const rCanon = canonicalForCompare(rootDir);
  const rel = relative(rCanon, tCanon);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`FC-4 拦截：${label}（${targetPath}）不在目标 worktree（${rootDir}）内部`);
  }
}

function resolveTargetJniInWorktree(worktreePath: string, targetModule: string): string {
  const base = isAbsolute(targetModule) ? resolve(targetModule) : resolve(worktreePath, targetModule);
  const candidates: string[] = [];
  if (base.endsWith(".jni")) {
    candidates.push(base);
  } else if (base.endsWith(".jn")) {
    candidates.push(`${base.slice(0, -".jn".length)}.jni`);
  } else {
    candidates.push(`${base}.jni`, join(base, "mod.jni"));
  }
  for (const cand of candidates) {
    if (existsSync(cand)) {
      assertInsideDir(cand, worktreePath, "目标蓝图 .jni");
      return cand;
    }
  }
  throw new Error(`找不到目标模块蓝图 .jni：targetModule="${targetModule}"（已检查 ${candidates.join(", ")}）`);
}

function detectSpecCommit(worktreePath: string): string {
  try {
    const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: worktreePath,
      encoding: "utf8",
      windowsHide: true,
    });
    if (r.status === 0 && typeof r.stdout === "string" && r.stdout.trim() !== "") {
      return r.stdout.trim();
    }
  } catch {
    // 非 git 目录测试场景忽略
  }
  return "unknown";
}

function resolveJennyScript(opts: RunPackedCodingLoopOptions): string {
  if (opts.jennyScriptPath !== undefined && opts.jennyScriptPath.trim() !== "") {
    return resolve(opts.jennyScriptPath);
  }
  const candidates = [
    join(opts.worktreePath, "compiler", "src", "jenny.ts"),
    join(opts.repoRoot, "compiler", "src", "jenny.ts"),
    resolve(import.meta.dirname, "../../compiler/src/jenny.ts"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(`找不到编译器入口 compiler/src/jenny.ts（已检查 ${candidates.join(", ")}）`);
}

/** 跨平台默认编译器执行器：直接用 process.execPath 启动 Node 脚本，零 /bin/sh 依赖 */
function makeDefaultCompilerRunner(jennyScript: string, env: NodeJS.ProcessEnv): CompilerRunnerFn {
  return (args: readonly string[], cwd: string): Promise<CompilerExecResult> =>
    new Promise((res) => {
      const child = spawn(process.execPath, [jennyScript, ...args], {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d: Buffer) => {
        stdout += d.toString("utf8");
      });
      child.stderr.on("data", (d: Buffer) => {
        stderr += d.toString("utf8");
      });
      child.on("error", (err) => {
        res({ code: -1, stdout, stderr: stderr + String(err) });
      });
      child.on("close", (code) => {
        res({ code: code ?? -1, stdout, stderr });
      });
    });
}

function collectSecretValues(
  env: NodeJS.ProcessEnv,
  primary: PrimaryCoderConfig,
  shadows: readonly ShadowCoderSpec[],
): readonly string[] {
  const out: string[] = [];
  const add = (envName?: string): void => {
    if (envName === undefined || envName === "") return;
    const v = env[envName];
    if (typeof v === "string" && v.trim() !== "" && !out.includes(v.trim())) {
      out.push(v.trim());
    }
  };
  add(primary.apiKeyEnv);
  for (const s of shadows) add(s.api_key_env);
  return out;
}

// ---------------------------------------------------------------------------
// FC-3 核心原位脱敏保护器
// ---------------------------------------------------------------------------

/**
 * FC-3 原位脱敏保护铁锁：
 * 临时将连围栏剥离后的脱敏版 .jni 写入 worktree 原位并执行回调 fn；
 * 无论正常返回还是抛出任何异常，finally 无条件按原始字节写回并硬断言 SHA-256 一致。
 */
export async function withStrippedJniInPlace<T>(
  targetJniAbs: string,
  originalJniBuf: Buffer,
  originalJniSha256: string,
  strippedJniText: string,
  fn: () => Promise<T>,
): Promise<T> {
  writeFileSync(targetJniAbs, strippedJniText, "utf8");
  try {
    return await fn();
  } finally {
    writeFileSync(targetJniAbs, originalJniBuf);
    const restoredBuf = readFileSync(targetJniAbs);
    const restoredSha = sha256Buffer(restoredBuf);
    if (restoredSha !== originalJniSha256) {
      throw new Error(
        `FC-3 致命错误：原位脱敏还原后 ${targetJniAbs} SHA-256 失配（期望 ${originalJniSha256}，实得 ${restoredSha}）`,
      );
    }
  }
}

function restoreJnFileWithAssertion(targetJnAbs: string, expectedBuf: Buffer | null, expectedSha: string | null, context: string): void {
  if (expectedBuf !== null) {
    writeFileSync(targetJnAbs, expectedBuf);
    const actualSha = sha256Buffer(readFileSync(targetJnAbs));
    if (actualSha !== expectedSha) {
      throw new Error(
        `FC-3 致命错误：${context} 后恢复 ${targetJnAbs} SHA-256 失配（期望 ${expectedSha}，实得 ${actualSha}）`,
      );
    }
  } else if (existsSync(targetJnAbs)) {
    rmSync(targetJnAbs, { force: true });
    if (existsSync(targetJnAbs)) {
      throw new Error(`FC-3 致命错误：${context} 后未能删除临时写入的 ${targetJnAbs}`);
    }
  }
}

// ---------------------------------------------------------------------------
// 单编码器编译检查与揭盲测试执行辅助
// ---------------------------------------------------------------------------

function safeParseCheckFeedback(
  checkRes: CompilerExecResult,
  jnCode: string,
  extraSecrets: readonly string[],
): { readonly merged: MergedCheckFeedback; readonly telemetry: StdCheckResultTelemetry; readonly staticPassed: boolean } {
  let merged: MergedCheckFeedback;
  try {
    merged = mergeAiJsonDiagnostics(checkRes.stdout, jnCode);
  } catch (err) {
    const parseErr = err instanceof Error ? err.message : String(err);
    const stderrSnippet = redact(checkRes.stderr.trim().slice(0, 400), extraSecrets);
    merged = {
      file: null,
      diagnostics: [],
      errorCount: 1,
      warningCount: 0,
      errorCodes: [],
      warningCodes: [],
      shouldHeal: true,
      healPrompt: [
        `编译检查失败（进程退出码 ${checkRes.code}，无法解析 --ai-json 输出：${parseErr}）。`,
        ...(stderrSnippet !== "" ? [`编译器 stderr 摘要：${stderrSnippet}`] : []),
        "请检查语法与声明一致性后输出完整 `.jn` 实现（唯一一个 ```` ```jenny ```` 代码块）。",
      ].join("\n"),
    };
  }

  // S2：仅当进程退出码非 0 或 errorCount > 0 视为静态未过；errorCount === 0 含警告直接放行
  const staticPassed = checkRes.code === 0 && merged.errorCount === 0 && !merged.shouldHeal;
  const stderrTrim = checkRes.stderr.trim();
  const telemetry: StdCheckResultTelemetry = {
    exit_code: checkRes.code,
    passed: staticPassed,
    error_count: merged.errorCount,
    warning_count: merged.warningCount,
    error_codes: merged.errorCodes,
    warning_codes: merged.warningCodes,
    diagnostics_count: merged.diagnostics.length,
    ...(stderrTrim !== "" ? { stderr_excerpt: redact(stderrTrim.slice(0, 400), extraSecrets) } : {}),
  };
  return { merged, telemetry, staticPassed };
}

function safeParseBlindSummary(
  runRes: CompilerExecResult,
  originalJniText: string,
  targetJniAbs: string,
): { readonly summary: BlindTestSummary; readonly telemetry: StdBlindTestResultTelemetry; readonly blindPassed: boolean } {
  let summary: BlindTestSummary;
  try {
    summary = formatBlindTestFailureSummary(runRes.stdout, originalJniText, targetJniAbs);
  } catch {
    // 失败关闭且零泄题：即使 run --json 输出异常也绝不把原始 stdout/stderr 拼进摘要
    summary = {
      checkStatus: "unknown",
      totalCount: 0,
      passCount: 0,
      failCount: 1,
      unsupportedCount: 0,
      failures: [],
      summaryText: "黑盒验收测试未能正常产出结构化结果，请复核实现逻辑是否存在运行期错误或未处理边界。",
    };
  }

  const blindPassed =
    runRes.code === 0 &&
    summary.checkStatus === "passed" &&
    summary.failCount === 0 &&
    summary.unsupportedCount === 0;

  const telemetry: StdBlindTestResultTelemetry = {
    exit_code: runRes.code,
    passed: blindPassed,
    check_status: summary.checkStatus,
    total_count: summary.totalCount,
    pass_count: summary.passCount,
    fail_count: summary.failCount,
    unsupported_count: summary.unsupportedCount,
    summary_text: summary.summaryText,
  };
  return { summary, telemetry, blindPassed };
}

function buildBlindHealPrompt(summaryText: string): string {
  return [
    "静态检查已通过，但揭盲黑盒验收测试未全部通过：",
    "",
    summaryText,
    "",
    "请对照目标模块蓝图中的函数签名与契约要求检查你的实现逻辑，修复后输出唯一一个 ```` ```jenny ```` 完整实现代码块；若确认问题源于蓝图契约冲突或上下文缺失，请输出唯一一个 ```` ```json report_issue ```` 块。",
  ].join("\n");
}

interface CompileSubLoopRuntime {
  readonly repoRoot: string;
  readonly worktreePath: string;
  readonly batchId: string;
  readonly taskId: string;
  readonly targetModule: string;
  readonly specCommit: string;
  readonly targetJniAbs: string;
  readonly targetJnAbs: string;
  readonly originalJniBuf: Buffer;
  readonly originalJniSha256: string;
  readonly pack: ModuleContextPack;
  readonly role: StdCoderRole;
  readonly label: string;
  readonly cli: AgentCli;
  readonly model: string;
  readonly temperature: number | null;
  readonly seed: number | null;
  readonly maxTokens: number | null;
  readonly maxCompileHealRounds: number;
  readonly compilerRunner: CompilerRunnerFn;
  readonly extraSecrets: readonly string[];
  readonly now: () => string;
  /** primary 将静检通过的当轮延后到揭盲测试一起落盘；shadow 在静检通过时直接落盘编译轮，随后单独落 shadow_final_eval */
  readonly deferPassingRecordForBlind: boolean;
}

interface StaticPassedDraft {
  readonly seq: number;
  readonly phase: StdAttemptPhase;
  readonly compileHealRound: number;
  readonly blindHealRound: number;
  readonly jnCode: string;
  readonly snapshotRelPath: string;
  readonly shr: StdShrHallucinationTelemetry;
  readonly checkTelemetry: StdCheckResultTelemetry;
  readonly merged: MergedCheckFeedback;
  readonly turn: ChatTurnResult;
}

type CompileSubLoopOutcome =
  | { readonly kind: "static_passed"; readonly draft: StaticPassedDraft }
  | { readonly kind: "report_issue"; readonly issue: StdReportIssueTelemetry }
  | { readonly kind: "failed_compile"; readonly lastCheckFeedback: MergedCheckFeedback | null }
  | { readonly kind: "failed_malformed"; readonly reason: string }
  | { readonly kind: "failed_transport"; readonly error: string };

interface CompileLoopCounters {
  seq: number;
  compileHealUsed: number;
}

async function runCompileSubLoopInPlace(
  rt: CompileSubLoopRuntime,
  session: PackedCoderSession,
  counters: CompileLoopCounters,
  initialPrompt: string,
  initialPhase: StdAttemptPhase,
  blindHealRound: number,
): Promise<CompileSubLoopOutcome> {
  return withStrippedJniInPlace(
    rt.targetJniAbs,
    rt.originalJniBuf,
    rt.originalJniSha256,
    rt.pack.targetStrippedJni,
    async (): Promise<CompileSubLoopOutcome> => {
      let nextPrompt = initialPrompt;
      let phase: StdAttemptPhase = initialPhase;
      let lastFeedback: MergedCheckFeedback | null = null;

      while (true) {
        counters.seq += 1;
        const curSeq = counters.seq;
        const turn = await session.sendTurn(nextPrompt);

        writeCoderConversation(
          rt.repoRoot,
          rt.batchId,
          rt.taskId,
          rt.label,
          turn.messagesSnapshot,
          rt.extraSecrets,
        );

        const baseMeta = {
          schema_version: 1 as const,
          ts: rt.now(),
          batch_id: rt.batchId,
          task_id: rt.taskId,
          target_module: rt.targetModule,
          spec_commit: rt.specCommit,
          coder_role: rt.role,
          coder_label: rt.label,
          cli: rt.cli,
          model: rt.model,
          model_version: turn.modelVersion ?? null,
          prefix_tier: rt.pack.prefixTier,
          prefix_sha256: rt.pack.prefixSha256,
          temperature: rt.temperature,
          seed: rt.seed,
          max_tokens: rt.maxTokens,
          phase,
          seq: curSeq,
          compile_heal_round: counters.compileHealUsed,
          blind_heal_round: blindHealRound,
          usage: turn.usage ?? null,
          cost_usd: turn.costUsd ?? null,
          latency_ms: turn.latencyMs,
        };

        if (!turn.ok) {
          const errMsg = turn.error ?? "模型传输调用失败";
          appendAttemptRecord(
            rt.repoRoot,
            {
              ...baseMeta,
              reply_kind: "transport_error",
              snapshot_rel_path: null,
              report_issue: null,
              check_result: null,
              blind_test_result: null,
              shr_hallucination: null,
              error: errMsg,
            },
            rt.extraSecrets,
          );
          return { kind: "failed_transport", error: errMsg };
        }

        const parsed = parseCoderReply(turn.rawReplyText);

        if (parsed.kind === "report_issue") {
          const issue: StdReportIssueTelemetry = {
            issue_kind: parsed.issueKind,
            missing_or_conflict: parsed.missingOrConflict,
            detail: parsed.detail,
          };
          appendAttemptRecord(
            rt.repoRoot,
            {
              ...baseMeta,
              reply_kind: "report_issue",
              snapshot_rel_path: null,
              report_issue: issue,
              check_result: null,
              blind_test_result: null,
              shr_hallucination: null,
            },
            rt.extraSecrets,
          );
          return { kind: "report_issue", issue };
        }

        if (parsed.kind === "malformed") {
          appendAttemptRecord(
            rt.repoRoot,
            {
              ...baseMeta,
              reply_kind: "malformed",
              snapshot_rel_path: null,
              report_issue: null,
              check_result: null,
              blind_test_result: null,
              shr_hallucination: null,
              error: parsed.reason,
            },
            rt.extraSecrets,
          );
          if (counters.compileHealUsed < rt.maxCompileHealRounds) {
            counters.compileHealUsed += 1;
            phase = "compile_heal";
            nextPrompt = [
              `你的上一条回复不符合双出口格式协议（原因：${parsed.reason}）。`,
              "请仅输出唯一一个 ```` ```jenny ```` 完整 `.jn` 实现代码块，或在确有缺口/契约冲突时输出唯一一个 ```` ```json report_issue ```` 代码块。",
            ].join("\n");
            continue;
          }
          return { kind: "failed_malformed", reason: parsed.reason };
        }

        // parsed.kind === "code"
        const jnCode = normalizeJnForDisk(parsed.jnCode);
        const snapshotRelPath = writeAttemptSnapshot(
          rt.repoRoot,
          rt.batchId,
          rt.taskId,
          rt.label,
          curSeq,
          jnCode,
          rt.extraSecrets,
        );
        const shrPatterns = detectDeprecatedSyntaxHallucination(jnCode);
        const shr: StdShrHallucinationTelemetry = {
          hit: shrPatterns.length > 0,
          patterns: shrPatterns,
        };

        writeFileSync(rt.targetJnAbs, jnCode, "utf8");
        const checkRes = await rt.compilerRunner(["check", rt.targetJnAbs, "--ai-json"], rt.worktreePath);
        const { merged, telemetry: checkTelemetry, staticPassed } = safeParseCheckFeedback(
          checkRes,
          jnCode,
          rt.extraSecrets,
        );
        lastFeedback = merged;

        if (staticPassed) {
          if (!rt.deferPassingRecordForBlind) {
            appendAttemptRecord(
              rt.repoRoot,
              {
                ...baseMeta,
                reply_kind: "code",
                snapshot_rel_path: snapshotRelPath,
                report_issue: null,
                check_result: checkTelemetry,
                blind_test_result: null,
                shr_hallucination: shr,
              },
              rt.extraSecrets,
            );
          }
          return {
            kind: "static_passed",
            draft: {
              seq: curSeq,
              phase,
              compileHealRound: counters.compileHealUsed,
              blindHealRound,
              jnCode,
              snapshotRelPath,
              shr,
              checkTelemetry,
              merged,
              turn,
            },
          };
        }

        // 静态未通过：落盘当前轮，视配额决定是否续聊自愈
        appendAttemptRecord(
          rt.repoRoot,
          {
            ...baseMeta,
            reply_kind: "code",
            snapshot_rel_path: snapshotRelPath,
            report_issue: null,
            check_result: checkTelemetry,
            blind_test_result: null,
            shr_hallucination: shr,
          },
          rt.extraSecrets,
        );

        if (counters.compileHealUsed < rt.maxCompileHealRounds) {
          counters.compileHealUsed += 1;
          phase = "compile_heal";
          nextPrompt =
            merged.healPrompt !== ""
              ? merged.healPrompt
              : `编译检查未通过（退出码 ${checkRes.code}），请修复所有错误后输出完整 \`\`\`jenny 代码块。`;
          continue;
        }

        return { kind: "failed_compile", lastCheckFeedback: lastFeedback };
      }
    },
  );
}

// ---------------------------------------------------------------------------
// 核心入口：runPackedModuleCodingLoop
// ---------------------------------------------------------------------------

/**
 * 执行 std_factory 单模块一次性打包编码闭环：
 * 1. FC-1 校验与原版 .jni / 初始 .jn 备份；
 * 2. 主编码器原位临时脱敏编译自愈（S2）→ 原版 .jni 揭盲测试 → 可选零泄题黑盒续聊（Q3）；
 * 3. 影子矩阵（impl_matrix）静态 + 揭盲功能双跑评测（S1），外层 finally 铁锁保证主产物 .jn 与 .jni SHA-256 零漂移（FC-3）。
 */
export async function runPackedModuleCodingLoop(opts: RunPackedCodingLoopOptions): Promise<PackedCodingLoopResult> {
  const absRepoRoot = resolve(opts.repoRoot);
  const absWorktree = resolve(opts.worktreePath);
  const targetJniAbs = resolveTargetJniInWorktree(absWorktree, opts.targetModule);
  const targetJnAbs = `${targetJniAbs.slice(0, -".jni".length)}.jn`;
  const targetJniRelPath = toPosix(relative(absWorktree, targetJniAbs));
  const targetJnRelPath = toPosix(relative(absWorktree, targetJnAbs));

  // 1. FC-1 蓝图校验与字节级备份
  const originalJniBuf = readFileSync(targetJniAbs);
  const originalJniSha256 = sha256Buffer(originalJniBuf);
  const originalJniText = originalJniBuf.toString("utf8");
  const bpVal = validateBlueprintFile(originalJniText, targetJniAbs);
  if (!bpVal.ok) {
    throw new Error(`FC-1 拦截：目标蓝图 ${targetJniRelPath} 校验未通过：${bpVal.reason}`);
  }

  const initialJnBuf = existsSync(targetJnAbs) ? readFileSync(targetJnAbs) : null;
  const initialJnSha256 = initialJnBuf !== null ? sha256Buffer(initialJnBuf) : null;

  const env: NodeJS.ProcessEnv = opts.env === undefined ? { ...process.env } : { ...process.env, ...opts.env };
  const nowFn = opts.now ?? (() => new Date().toISOString());
  const specCommit = opts.specCommit ?? detectSpecCommit(absWorktree);
  const shadows = opts.shadowMatrix ?? [];
  const extraSecrets = collectSecretValues(env, opts.primary, shadows);

  const compilerRunner =
    opts.compilerRunner ?? makeDefaultCompilerRunner(resolveJennyScript(opts), env);
  const queue = opts.queue ?? new EndpointSerialQueue();
  const costTracker = opts.costTracker ?? new BatchCostTracker(opts.maxBatchCostUsd);

  // 按需构建并缓存不同 prefixTier 的 ContextPack
  const packCache = new Map<SkillPrefixTier, ModuleContextPack>();
  const getPack = (tier: SkillPrefixTier): ModuleContextPack => {
    let cached = packCache.get(tier);
    if (cached === undefined) {
      cached = buildModuleContextPack({
        repoRoot: absWorktree,
        targetModule: opts.targetModule,
        prefixTier: tier,
      });
      packCache.set(tier, cached);
    }
    return cached;
  };

  const primaryTier: SkillPrefixTier = opts.primary.prefixTier ?? DEFAULT_STD_PREFIX_TIER;
  const primaryPack = getPack(primaryTier);
  for (const s of shadows) {
    getPack(s.prefix_tier ?? DEFAULT_STD_PREFIX_TIER);
  }

  const defaultSessionFactory: SessionFactoryFn = (spec) => {
    if (spec.cli === "openai-chat") {
      if (spec.apiBaseUrl === undefined || spec.apiBaseUrl.trim() === "") {
        throw new Error(`编码器 ${spec.label} 使用 openai-chat 但未提供 apiBaseUrl`);
      }
      return createOpenAiChatSession({
        apiBaseUrl: spec.apiBaseUrl,
        ...(spec.apiKeyEnv === undefined ? {} : { apiKeyEnv: spec.apiKeyEnv }),
        ...(spec.batchAllowedApiHosts === undefined ? {} : { batchAllowedApiHosts: spec.batchAllowedApiHosts }),
        model: spec.model,
        systemPrompt: spec.systemPrompt,
        ...(spec.temperature === undefined ? {} : { temperature: spec.temperature }),
        ...(spec.seed === undefined ? {} : { seed: spec.seed }),
        ...(spec.maxTokens === undefined ? {} : { maxTokens: spec.maxTokens }),
        ...(spec.timeoutSec === undefined ? {} : { timeoutSec: spec.timeoutSec }),
        queue: spec.queue,
        costTracker: spec.costTracker,
        env,
      });
    }
    return createCliChatSession({
      cli: spec.cli,
      model: spec.model,
      ...(spec.effort === undefined ? {} : { effort: spec.effort }),
      systemPrompt: spec.systemPrompt,
      repoRoot: absRepoRoot,
      worktreePath: absWorktree,
      ...(spec.timeoutSec === undefined ? {} : { timeoutSec: spec.timeoutSec }),
      queue: spec.queue,
      costTracker: spec.costTracker,
      env,
    });
  };
  const createSession = opts.sessionFactory ?? defaultSessionFactory;

  // 2. 主编码器执行流
  const primaryLabel = opts.primary.label ?? `primary-${opts.primary.cli}-${opts.primary.model}`;
  const maxCompileHeal = opts.primary.maxCompileHealRounds ?? DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS;
  const maxBlindHeal = opts.primary.maxBlindHealRounds ?? DEFAULT_STD_MAX_BLIND_HEAL_ROUNDS;
  const primaryTemp = opts.primary.temperature ?? 0;

  const primarySession = createSession({
    role: "primary",
    label: primaryLabel,
    cli: opts.primary.cli,
    model: opts.primary.model,
    ...(opts.primary.effort === undefined ? {} : { effort: opts.primary.effort }),
    ...(opts.primary.apiBaseUrl === undefined ? {} : { apiBaseUrl: opts.primary.apiBaseUrl }),
    ...(opts.primary.apiKeyEnv === undefined ? {} : { apiKeyEnv: opts.primary.apiKeyEnv }),
    temperature: primaryTemp,
    ...(opts.primary.seed === undefined ? {} : { seed: opts.primary.seed }),
    ...(opts.primary.maxTokens === undefined ? {} : { maxTokens: opts.primary.maxTokens }),
    ...(opts.primary.timeoutSec === undefined ? {} : { timeoutSec: opts.primary.timeoutSec }),
    systemPrompt: primaryPack.systemPrompt,
    ...(opts.batchAllowedApiHosts === undefined ? {} : { batchAllowedApiHosts: opts.batchAllowedApiHosts }),
    queue,
    costTracker,
  });

  const primaryRt: CompileSubLoopRuntime = {
    repoRoot: absRepoRoot,
    worktreePath: absWorktree,
    batchId: opts.batchId,
    taskId: opts.taskId,
    targetModule: opts.targetModule,
    specCommit,
    targetJniAbs,
    targetJnAbs,
    originalJniBuf,
    originalJniSha256,
    pack: primaryPack,
    role: "primary",
    label: primaryLabel,
    cli: opts.primary.cli,
    model: opts.primary.model,
    temperature: primaryTemp,
    seed: opts.primary.seed ?? null,
    maxTokens: opts.primary.maxTokens ?? null,
    maxCompileHealRounds: maxCompileHeal,
    compilerRunner,
    extraSecrets,
    now: nowFn,
    deferPassingRecordForBlind: true,
  };

  let status: PrimaryLoopStatus = "FAILED_COMPILE";
  const counters: CompileLoopCounters = { seq: 0, compileHealUsed: 0 };
  let blindHealUsed = 0;
  let reportIssue: StdReportIssueTelemetry | null = null;
  let lastCheckFeedback: MergedCheckFeedback | null = null;
  let lastBlindSummary: BlindTestSummary | null = null;
  let errorMsg: string | null = null;

  try {
    const extraNotes = (opts.extraPromptNotes ?? []).map((s) => s.trim()).filter((s) => s !== "");
    const shouldAttachExistingJn = opts.includeExistingJnInPrompt ?? extraNotes.length > 0;
    const existingJnText = initialJnBuf !== null ? normalizeJnForDisk(initialJnBuf.toString("utf8")) : "";
    const promptParts: string[] = [primaryPack.userPrompt];
    if (shouldAttachExistingJn && existingJnText !== "") {
      const fence = existingJnText.includes("```") ? "````" : "```";
      promptParts.push(
        `## 当前工作树已有实现（\`${targetJnRelPath}\`）\n以下为本模块上一版完整 \`.jn\` 源码。若本轮返工要求局部修补并保持其余函数不变，请直接在此源码基础上精准修改并输出完整 \`.jn\` 代码块：\n\n${fence}jenny\n${existingJnText}${fence}`,
      );
    }
    if (extraNotes.length > 0) {
      promptParts.push(`## 本轮返工与补充要求\n${extraNotes.map((n, i) => `${i + 1}. ${n}`).join("\n")}`);
    }
    let promptForSubLoop = promptParts.join("\n\n");
    let phaseForSubLoop: StdAttemptPhase = "initial";

    while (true) {
      const subRes = await runCompileSubLoopInPlace(
        primaryRt,
        primarySession,
        counters,
        promptForSubLoop,
        phaseForSubLoop,
        blindHealUsed,
      );

      if (subRes.kind === "report_issue") {
        status = "REPORTED_ISSUE";
        reportIssue = subRes.issue;
        restoreJnFileWithAssertion(targetJnAbs, initialJnBuf, initialJnSha256, "report_issue 诚实中止");
        break;
      }
      if (subRes.kind === "failed_transport") {
        status = "FAILED_TRANSPORT";
        errorMsg = subRes.error;
        if (opts.rollbackPrimaryOnFailure === true) {
          restoreJnFileWithAssertion(targetJnAbs, initialJnBuf, initialJnSha256, "主编码器传输失败回滚");
        }
        break;
      }
      if (subRes.kind === "failed_malformed") {
        status = "FAILED_MALFORMED";
        errorMsg = subRes.reason;
        if (opts.rollbackPrimaryOnFailure === true) {
          restoreJnFileWithAssertion(targetJnAbs, initialJnBuf, initialJnSha256, "主编码器格式异常回滚");
        }
        break;
      }
      if (subRes.kind === "failed_compile") {
        status = "FAILED_COMPILE";
        lastCheckFeedback = subRes.lastCheckFeedback;
        if (opts.rollbackPrimaryOnFailure === true) {
          restoreJnFileWithAssertion(targetJnAbs, initialJnBuf, initialJnSha256, "主编码器编译失败回滚");
        }
        break;
      }

      // subRes.kind === "static_passed"：原版 .jni 已由 withStrippedJniInPlace 的 finally 还原并验证
      const { draft } = subRes;
      lastCheckFeedback = draft.merged;

      const runRes = await compilerRunner(["run", targetJniAbs, "--strict-handles", "--json"], absWorktree);
      const { summary, telemetry: blindTelemetry, blindPassed } = safeParseBlindSummary(
        runRes,
        originalJniText,
        targetJniAbs,
      );
      lastBlindSummary = summary;

      appendAttemptRecord(
        absRepoRoot,
        {
          schema_version: 1,
          ts: nowFn(),
          batch_id: opts.batchId,
          task_id: opts.taskId,
          target_module: opts.targetModule,
          spec_commit: specCommit,
          coder_role: "primary",
          coder_label: primaryLabel,
          cli: opts.primary.cli,
          model: opts.primary.model,
          model_version: draft.turn.modelVersion ?? null,
          prefix_tier: primaryPack.prefixTier,
          prefix_sha256: primaryPack.prefixSha256,
          temperature: primaryTemp,
          seed: opts.primary.seed ?? null,
          max_tokens: opts.primary.maxTokens ?? null,
          phase: draft.phase,
          seq: draft.seq,
          compile_heal_round: draft.compileHealRound,
          blind_heal_round: draft.blindHealRound,
          reply_kind: "code",
          snapshot_rel_path: draft.snapshotRelPath,
          report_issue: null,
          check_result: draft.checkTelemetry,
          blind_test_result: blindTelemetry,
          shr_hallucination: draft.shr,
          usage: draft.turn.usage ?? null,
          cost_usd: draft.turn.costUsd ?? null,
          latency_ms: draft.turn.latencyMs,
        },
        extraSecrets,
      );

      if (blindPassed) {
        status = "PASSED";
        break;
      }

      if (blindHealUsed < maxBlindHeal) {
        blindHealUsed += 1;
        promptForSubLoop = buildBlindHealPrompt(summary.summaryText);
        phaseForSubLoop = "blind_heal";
        continue;
      }

      status = "FAILED_BLIND_TEST";
      if (opts.rollbackPrimaryOnFailure === true) {
        restoreJnFileWithAssertion(targetJnAbs, initialJnBuf, initialJnSha256, "主编码器揭盲测试失败回滚");
      }
      break;
    }
  } finally {
    primarySession.close();
  }

  // 3. 影子矩阵（impl_matrix）静态 + 揭盲功能双跑与主产物恢复铁锁（S1 + S5 + FC-3）
  const primaryJnBuf = existsSync(targetJnAbs) ? readFileSync(targetJnAbs) : null;
  const primaryJnSha256 = primaryJnBuf !== null ? sha256Buffer(primaryJnBuf) : null;

  const shouldRunShadows =
    shadows.length > 0 &&
    (status === "PASSED" || (status !== "REPORTED_ISSUE" && (opts.runShadowsOnPrimaryFailure ?? true)));

  if (shouldRunShadows) {
    try {
      for (const shadow of shadows) {
        const shadowTier: SkillPrefixTier = shadow.prefix_tier ?? DEFAULT_STD_PREFIX_TIER;
        const shadowPack = getPack(shadowTier);
        const shadowTemp = shadow.temperature ?? 0;
        const shadowMaxCompile = shadow.max_compile_heal_rounds ?? DEFAULT_STD_MAX_COMPILE_HEAL_ROUNDS;

        const shadowSession = createSession({
          role: "shadow",
          label: shadow.label,
          cli: shadow.cli,
          model: shadow.model,
          ...(shadow.effort === undefined ? {} : { effort: shadow.effort }),
          ...(shadow.api_base_url === undefined ? {} : { apiBaseUrl: shadow.api_base_url }),
          ...(shadow.api_key_env === undefined ? {} : { apiKeyEnv: shadow.api_key_env }),
          temperature: shadowTemp,
          ...(shadow.seed === undefined ? {} : { seed: shadow.seed }),
          ...(shadow.max_tokens === undefined ? {} : { maxTokens: shadow.max_tokens }),
          ...(shadow.timeout_sec === undefined ? {} : { timeoutSec: shadow.timeout_sec }),
          systemPrompt: shadowPack.systemPrompt,
          ...(opts.batchAllowedApiHosts === undefined ? {} : { batchAllowedApiHosts: opts.batchAllowedApiHosts }),
          queue,
          costTracker,
        });

        const shadowRt: CompileSubLoopRuntime = {
          repoRoot: absRepoRoot,
          worktreePath: absWorktree,
          batchId: opts.batchId,
          taskId: opts.taskId,
          targetModule: opts.targetModule,
          specCommit,
          targetJniAbs,
          targetJnAbs,
          originalJniBuf,
          originalJniSha256,
          pack: shadowPack,
          role: "shadow",
          label: shadow.label,
          cli: shadow.cli,
          model: shadow.model,
          temperature: shadowTemp,
          seed: shadow.seed ?? null,
          maxTokens: shadow.max_tokens ?? null,
          maxCompileHealRounds: shadowMaxCompile,
          compilerRunner,
          extraSecrets,
          now: nowFn,
          deferPassingRecordForBlind: false,
        };

        try {
          const shadowCounters: CompileLoopCounters = { seq: 0, compileHealUsed: 0 };
          const shadowRes = await runCompileSubLoopInPlace(
            shadowRt,
            shadowSession,
            shadowCounters,
            shadowPack.userPrompt,
            "initial",
            0,
          );

          // S1：影子首稿（seq === 1）或编译自愈终稿静态零错时，在原版 .jni 下临时实跑一次揭盲测试
          if (shadowRes.kind === "static_passed") {
            const { draft } = shadowRes;
            writeFileSync(targetJnAbs, draft.jnCode, "utf8");
            const runStartedMs = Date.now();
            const runRes = await compilerRunner(["run", targetJniAbs, "--strict-handles", "--json"], absWorktree);
            const { telemetry: blindTelemetry } = safeParseBlindSummary(runRes, originalJniText, targetJniAbs);

            appendAttemptRecord(
              absRepoRoot,
              {
                schema_version: 1,
                ts: nowFn(),
                batch_id: opts.batchId,
                task_id: opts.taskId,
                target_module: opts.targetModule,
                spec_commit: specCommit,
                coder_role: "shadow",
                coder_label: shadow.label,
                cli: shadow.cli,
                model: shadow.model,
                model_version: draft.turn.modelVersion ?? null,
                prefix_tier: shadowPack.prefixTier,
                prefix_sha256: shadowPack.prefixSha256,
                temperature: shadowTemp,
                seed: shadow.seed ?? null,
                max_tokens: shadow.max_tokens ?? null,
                phase: "shadow_final_eval",
                seq: draft.seq,
                compile_heal_round: draft.compileHealRound,
                blind_heal_round: 0,
                reply_kind: "code",
                snapshot_rel_path: draft.snapshotRelPath,
                report_issue: null,
                check_result: draft.checkTelemetry,
                blind_test_result: blindTelemetry,
                shr_hallucination: draft.shr,
                usage: null,
                cost_usd: null,
                latency_ms: Date.now() - runStartedMs,
              },
              extraSecrets,
            );
          }
        } finally {
          shadowSession.close();
        }
      }
    } finally {
      // FC-3 外层铁锁：无条件恢复原版 .jni 与主编码器 .jn 并逐一硬断言 SHA-256 一致
      writeFileSync(targetJniAbs, originalJniBuf);
      const restoredJniSha = sha256Buffer(readFileSync(targetJniAbs));
      if (restoredJniSha !== originalJniSha256) {
        throw new Error(
          `FC-3 致命错误：影子矩阵退出后 ${targetJniAbs} SHA-256 失配（期望 ${originalJniSha256}，实得 ${restoredJniSha}）`,
        );
      }
      restoreJnFileWithAssertion(targetJnAbs, primaryJnBuf, primaryJnSha256, "影子矩阵退出");
    }
  }

  const allAttempts = readTaskAttempts(absRepoRoot, opts.batchId, opts.taskId);
  const metrics = summarizeCoderMetrics(allAttempts);
  const finalJnSha256 = existsSync(targetJnAbs) ? sha256Buffer(readFileSync(targetJnAbs)) : null;

  return {
    status,
    targetModule: opts.targetModule,
    targetJniRelPath,
    targetJnRelPath,
    originalJniSha256,
    finalJnSha256,
    compileHealUsed: counters.compileHealUsed,
    blindHealUsed,
    reportIssue,
    lastCheckFeedback,
    lastBlindSummary,
    error: errorMsg,
    metrics,
    attemptsPath: attemptsJsonlPath(absRepoRoot, opts.batchId, opts.taskId),
  };
}
