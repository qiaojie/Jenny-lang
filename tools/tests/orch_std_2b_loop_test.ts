// ============================================================================
// orch_std_2b_loop_test —— Orch-Std-2b 纯对话执行器、原位脱敏自愈环与遥测底座单测
//
// 用法：node tools/tests/orch_std_2b_loop_test.ts
// 零外部网络、零 /bin/sh / bash / tar 依赖；Windows 与 Linux 均原生一键全绿。
// ============================================================================

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  runPackedModuleCodingLoop,
  withStrippedJniInPlace,
  type SessionFactoryFn,
} from "../orchestrator/compiler_loop.ts";
import {
  BatchCostTracker,
  EndpointSerialQueue,
  assertPathOutsideRoots,
  buildPackedCliInvocation,
  createCliChatSession,
  createOpenAiChatSession,
  extractBatchAllowedApiHosts,
  normalizeChatUsage,
  normalizeEndpointKey,
  parsePackedCliOutput,
  validateRuntimeOpenAiEndpoint,
  type ChatMessage,
  type ChatTurnResult,
  type PackedCoderSession,
} from "../orchestrator/runner_chat.ts";
import {
  appendAttemptRecord,
  detectDeprecatedSyntaxHallucination,
  readTaskAttempts,
  sanitizeCoderLabel,
  stdRunDir,
  summarizeCoderMetrics,
  writeAttemptSnapshot,
  writeCoderConversation,
  type StdAttemptRecord,
} from "../orchestrator/std_telemetry.ts";
import { effectiveDefaults, validateBatchSpec } from "../orchestrator/types.ts";

let passed = 0;
const failures: string[] = [];

function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed += 1;
    console.log("  ok    " + name);
    return;
  }
  failures.push(name);
  console.log("  FAIL  " + name + (detail === "" ? "" : "\n        " + detail.split("\n").join("\n        ")));
}

function expectThrows(name: string, fn: () => unknown, pattern?: RegExp): void {
  try {
    fn();
    expect(name, false, "期望抛错，但正常返回");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (pattern !== undefined && !pattern.test(msg)) {
      expect(name, false, `报错信息不匹配 ${pattern}: ${msg}`);
    } else {
      expect(name, true);
    }
  }
}

async function runGroup(title: string, fn: () => Promise<void> | void): Promise<void> {
  console.log(`\n== ${title} ==`);
  try {
    await fn();
  } catch (err) {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    expect(`${title}（未捕获异常）`, false, msg);
  }
}

const byScript = resolve(import.meta.dirname, "../..");
const repoRoot = existsSync(join(byScript, "compiler/src/jenny.ts")) ? byScript : "";
if (repoRoot === "") {
  console.error("找不到源码仓库根目录");
  process.exit(1);
}

const tmpRoot = mkdtempSync(join(tmpdir(), "jenny_orch_2b_test_"));

function sha256File(absPath: string): string {
  return createHash("sha256").update(readFileSync(absPath)).digest("hex");
}

function writeRel(root: string, rel: string, content: string): string {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
  return abs;
}

function readReqBody(req: IncomingMessage): Promise<string> {
  return new Promise((res, rej) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => { data += chunk; });
    req.on("end", () => res(data));
    req.on("error", rej);
  });
}

async function startLocalServer(
  handler: (req: IncomingMessage, body: string, res: ServerResponse) => Promise<void> | void,
): Promise<{ readonly server: Server; readonly baseUrl: string; readonly close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    readReqBody(req)
      .then((body) => handler(req, body, res))
      .catch((err) => {
        res.statusCode = 500;
        res.end(String(err));
      });
  });
  await new Promise<void>((res, rej) => {
    server.once("error", rej);
    server.listen(0, "127.0.0.1", () => res());
  });
  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    throw new Error("无法获取本地测试服务器监听端口");
  }
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;
  const close = (): Promise<void> =>
    new Promise((res) => {
      server.close(() => res());
    });
  return { server, baseUrl, close };
}

/** 在临时目录搭建最小化真实 Jenny 包 + skill 前缀文件副本，供端到端真实编译器闭环测试使用 */
function createMiniWorktree(name: string): {
  readonly wtRoot: string;
  readonly targetModule: string;
  readonly jniAbs: string;
  readonly jnAbs: string;
  readonly originalJni: string;
  readonly originalJniSha: string;
} {
  const wtRoot = join(tmpRoot, name);
  mkdirSync(wtRoot, { recursive: true });

  const refFiles = [
    ".agents/skills/jenny-coding/SKILL.md",
    ".agents/skills/jenny-coding/references/memory_domains.md",
    ".agents/skills/jenny-coding/references/builtins_and_stdlib.md",
    "benchmarks/eval/jenny_syntax_card.md",
  ];
  for (const rel of refFiles) {
    writeRel(wtRoot, rel, readFileSync(join(repoRoot, rel), "utf8"));
  }

  writeRel(
    wtRoot,
    "pkg_demo/Tapestry.toml",
    [
      "[package]",
      'name = "demo"',
      'version = "0.1.0"',
      'edition = "2026"',
      "",
      "[modules]",
      'calc = "calc/mod"',
    ].join("\n") + "\n",
  );

  const originalJni = [
    "# `demo.calc` —— 端到端测试模块",
    "",
    "```jenny_decl",
    "module demo.calc",
    "",
    "pub fn double_val(x: i64) -> i64",
    "```",
    "",
    "```jenny_test",
    "double_val(21) => 42",
    'test "negative input" {',
    "  assert(double_val(-7) == -14)",
    "}",
    "```",
    "",
  ].join("\n");

  const jniAbs = writeRel(wtRoot, "pkg_demo/calc/mod.jni", originalJni);
  const jnAbs = join(wtRoot, "pkg_demo/calc/mod.jn");
  const originalJniSha = sha256File(jniAbs);

  return {
    wtRoot,
    targetModule: "pkg_demo/calc/mod",
    jniAbs,
    jnAbs,
    originalJni,
    originalJniSha,
  };
}

/** 构造固定回复脚本的会话替身（记录收到的每轮 prompt） */
function makeScriptedSession(
  turns: readonly ((prompt: string, turnIdx: number) => Promise<ChatTurnResult> | ChatTurnResult)[],
  recordedPrompts: string[],
  systemPrompt: string,
): PackedCoderSession {
  let idx = 0;
  const msgs: ChatMessage[] = [{ role: "system", content: systemPrompt }];
  return {
    async sendTurn(userContent: string): Promise<ChatTurnResult> {
      recordedPrompts.push(userContent);
      const fn = turns[idx];
      const curIdx = idx;
      idx += 1;
      if (fn === undefined) {
        return {
          ok: false,
          rawReplyText: "",
          messagesSnapshot: [...msgs, { role: "user", content: userContent }],
          latencyMs: 1,
          error: `脚本回合用尽（第 ${curIdx + 1} 轮）`,
        };
      }
      const res = await fn(userContent, curIdx);
      if (res.ok) {
        msgs.push({ role: "user", content: userContent }, { role: "assistant", content: res.rawReplyText });
        return {
          ...res,
          messagesSnapshot: [...msgs],
        };
      }
      return {
        ...res,
        messagesSnapshot: [...msgs, { role: "user", content: userContent }],
      };
    },
    close(): void {
      // noop
    },
  };
}

async function main(): Promise<void> {
  // -------------------------------------------------------------------------
  // 1. EndpointSerialQueue（S5 单卡串行队列 & 跨端点并发）
  // -------------------------------------------------------------------------
  await runGroup("1. EndpointSerialQueue（同端点严格串行 / 跨端点并发）", async () => {
    expect(
      "1.1 normalizeEndpointKey 大小写与尾斜杠归一",
      normalizeEndpointKey("HTTP://127.0.0.1:11434/v1///") === "http://127.0.0.1:11434/v1",
    );

    let activeA = 0;
    let maxActiveA = 0;
    let activeB = 0;
    let maxCombined = 0;
    const orderA: number[] = [];

    const srvA = await startLocalServer(async (_req, body, res) => {
      activeA += 1;
      maxActiveA = Math.max(maxActiveA, activeA);
      maxCombined = Math.max(maxCombined, activeA + activeB);
      const parsed = JSON.parse(body) as { messages?: { content?: string }[] };
      const tag = Number(parsed.messages?.[1]?.content ?? "0");
      orderA.push(tag);
      await new Promise((r) => setTimeout(r, 45));
      activeA -= 1;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          model: "ollama-a",
          choices: [{ message: { role: "assistant", content: `reply-A-${tag}` } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
      );
    });

    const srvB = await startLocalServer(async (_req, _body, res) => {
      activeB += 1;
      maxCombined = Math.max(maxCombined, activeA + activeB);
      await new Promise((r) => setTimeout(r, 45));
      activeB -= 1;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          model: "ollama-b",
          choices: [{ message: { role: "assistant", content: "reply-B" } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
      );
    });

    try {
      const queue = new EndpointSerialQueue();
      const tasksA = [1, 2, 3, 4].map((i) => {
        const sess = createOpenAiChatSession({
          apiBaseUrl: srvA.baseUrl + (i % 2 === 0 ? "/" : ""),
          model: "qwen2.5-coder:3b",
          systemPrompt: "sys",
          queue,
        });
        return sess.sendTurn(String(i));
      });
      const sessB1 = createOpenAiChatSession({
        apiBaseUrl: srvB.baseUrl,
        model: "qwen2.5-coder:7b",
        systemPrompt: "sys",
        queue,
      });
      const sessB2 = createOpenAiChatSession({
        apiBaseUrl: srvB.baseUrl,
        model: "qwen2.5-coder:7b",
        systemPrompt: "sys",
        queue,
      });

      const results = await Promise.all([...tasksA, sessB1.sendTurn("b1"), sessB2.sendTurn("b2")]);
      expect("1.2 全部 6 个请求成功完成", results.every((r) => r.ok));
      expect("1.3 同一 api_base_url 并发 4 请求最大重入并发度严格为 1", maxActiveA === 1, `maxActiveA=${maxActiveA}`);
      expect("1.4 同一端点严格 FIFO 顺序执行", orderA.join(",") === "1,2,3,4", `orderA=${orderA.join(",")}`);
      expect("1.5 不同 api_base_url 可并行（总并发度 >= 2）", maxCombined >= 2, `maxCombined=${maxCombined}`);

      let afterErrRan = false;
      const errP = queue.enqueue("http://127.0.0.1:9999/v1", async () => {
        throw new Error("QUEUE_BOOM");
      }).catch(() => "caught");
      const nextP = queue.enqueue("http://127.0.0.1:9999/v1", async () => {
        afterErrRan = true;
        return "recovered";
      });
      const [r1, r2] = await Promise.all([errP, nextP]);
      expect("1.6 队首任务抛异常后队尾任务不死锁、正常执行", r1 === "caught" && r2 === "recovered" && afterErrRan);
    } finally {
      await srvA.close();
      await srvB.close();
    }
  });

  // -------------------------------------------------------------------------
  // 2. runner_chat.ts 安全（FC-6）、退避重试、预算熔断、Usage 归一与 CLI 适配器
  // -------------------------------------------------------------------------
  await runGroup("2. runner_chat.ts 安全白名单、密钥脱敏、重试、预算熔断、Usage 归一与 CLI 适配器", async () => {
    // 2.1 批次级 allowed_api_hosts 复核（禁止被 task.override 遮蔽）
    const validated = validateBatchSpec({
      batch_id: "B-20261201-sec-test",
      workflow: "std_factory",
      base_branch: "develop",
      mode: "serial",
      auto_push_work_branch: true,
      auto_merge_develop: false,
      auto_push_develop: false,
      defaults: {
        allowed_api_hosts: ["api.authorized.example"],
      },
      tasks: [
        {
          id: "T-20261201-sec-a",
          title: "sec",
          handoff_path: "docs/handoff/T-20261201-orch-std-2b-chat-loop-telemetry.md",
          step0_required: false,
          depends_on: [],
          target_module: "library/std/math/mod",
          override: {
            allowed_api_hosts: ["evil.override.example"],
          },
        },
      ],
    });
    expect("2.1a 构造批次清单有效", validated.errors.length === 0 && validated.spec !== undefined, validated.errors.join("; "));
    const spec = validated.spec!;
    const eff = effectiveDefaults(spec, spec.tasks[0]!);
    expect(
      "2.1b effectiveDefaults 确实会被 override 覆盖，而 extractBatchAllowedApiHosts 仅取批次级 defaults",
      eff.allowed_api_hosts?.includes("evil.override.example") === true &&
        extractBatchAllowedApiHosts(spec).includes("api.authorized.example") &&
        !extractBatchAllowedApiHosts(spec).includes("evil.override.example"),
    );

    const batchHosts = extractBatchAllowedApiHosts(spec);
    const badHostRes = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "https://evil.override.example/v1",
      apiKeyEnv: "TEST_API_KEY",
      batchAllowedApiHosts: batchHosts,
      env: { TEST_API_KEY: "sk-valid-secret-value-123456" },
    });
    expect("2.1c 未在批次级白名单授权的外部域名被当场拦截", !badHostRes.ok && /白名单|allowed_api_hosts/.test(badHostRes.error));

    expectThrows(
      "2.1d createOpenAiChatSession 对未授权外部域名立即抛错",
      () =>
        createOpenAiChatSession({
          apiBaseUrl: "https://evil.override.example/v1",
          apiKeyEnv: "TEST_API_KEY",
          batchAllowedApiHosts: batchHosts,
          model: "test-m",
          systemPrompt: "sys",
          env: { TEST_API_KEY: "sk-valid-secret-value-123456" },
        }),
      /FC-6|白名单|allowed_api_hosts/,
    );

    const missingKeyEnv = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "https://api.authorized.example/v1",
      batchAllowedApiHosts: batchHosts,
      env: {},
    });
    expect("2.2a 外部端点缺 apiKeyEnv 拦截", !missingKeyEnv.ok);

    const emptyEnvVal = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "https://api.authorized.example/v1",
      apiKeyEnv: "EMPTY_KEY",
      batchAllowedApiHosts: batchHosts,
      env: { EMPTY_KEY: "   " },
    });
    expect("2.2b 外部端点环境变量为空拦截", !emptyEnvVal.ok);

    const embeddedCred = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://user:pass@127.0.0.1:11434/v1",
      batchAllowedApiHosts: batchHosts,
      env: {},
    });
    expect("2.2c URL 内嵌凭证拦截", !embeddedCred.ok);

    const loopbackOk = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://127.0.0.1:11434/v1",
      batchAllowedApiHosts: [],
      env: {},
    });
    expect("2.2d 本机 127.0.0.1 免密钥放行", loopbackOk.ok && loopbackOk.isLoopback && loopbackOk.apiKey === undefined);

    const loopbackV6 = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://[::1]:11434/v1",
      batchAllowedApiHosts: [],
      env: {},
    });
    const spoof1 = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://127.0.0.2:11434/v1",
      batchAllowedApiHosts: [],
      env: {},
    });
    const spoof2 = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://127.0.0.1.evil.com:11434/v1",
      batchAllowedApiHosts: [],
      env: {},
    });
    const querySmuggle = validateRuntimeOpenAiEndpoint({
      apiBaseUrl: "http://127.0.0.1:11434/v1?api_key=sk-1234567890",
      batchAllowedApiHosts: [],
      env: {},
    });
    expect(
      "2.2e IPv6 [::1] 放行，127.0.0.2 / 127.0.0.1.evil.com / 查询串走私全部拦截",
      loopbackV6.ok && !spoof1.ok && !spoof2.ok && !querySmuggle.ok,
    );

    // 2.3 服务端 500 回显 Bearer 密钥明文 -> 脱敏为 ***
    // 2.4 429 (Retry-After: 0) 与 503 自动重试转绿，401 不重试立即失败
    // 2.5 BatchCostTracker 超预算熔断
    const secretVal = "sk-super-secret-bearer-99887766";
    let calls429 = 0;
    let calls503 = 0;
    let calls401 = 0;
    let callsCost = 0;
    let mode: "500_secret" | "429_then_ok" | "503_then_ok" | "401_fail" | "cost_ok" = "500_secret";

    const mockSrv = await startLocalServer((req, _body, res) => {
      if (mode === "500_secret") {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: `upstream rejected auth header: ${req.headers["authorization"] ?? ""}` }));
        return;
      }
      if (mode === "429_then_ok") {
        calls429 += 1;
        if (calls429 < 3) {
          res.statusCode = 429;
          res.setHeader("Retry-After", "0");
          res.end(JSON.stringify({ error: "rate limited" }));
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            model: "gpt-4o-mini-2026-01",
            choices: [{ message: { role: "assistant", content: "ok-after-429" } }],
            usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
          }),
        );
        return;
      }
      if (mode === "503_then_ok") {
        calls503 += 1;
        if (calls503 === 1) {
          res.statusCode = 503;
          res.end("service unavailable");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            model: "deepseek-chat-v3",
            choices: [{ message: { role: "assistant", content: "ok-after-503" } }],
            usage: { prompt_tokens: 100, completion_tokens: 25, total_tokens: 125 },
          }),
        );
        return;
      }
      if (mode === "401_fail") {
        calls401 += 1;
        res.statusCode = 401;
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      callsCost += 1;
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          model: "paid-model",
          total_cost_usd: 0.6,
          choices: [{ message: { role: "assistant", content: "paid-reply" } }],
          usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60 },
        }),
      );
    });

    try {
      mode = "500_secret";
      const s500 = createOpenAiChatSession({
        apiBaseUrl: mockSrv.baseUrl,
        apiKeyEnv: "DEMO_SECRET_ENV",
        model: "m",
        systemPrompt: "sys",
        env: { DEMO_SECRET_ENV: secretVal },
        maxRetries: 2,
        initialBackoffMs: 5,
      });
      const r500 = await s500.sendTurn("hello");
      expect(
        "2.3 服务端 500 回显 Bearer 密钥明文时错误文本已被 redact 替换为 ***",
        !r500.ok &&
          r500.error !== undefined &&
          !r500.error.includes(secretVal) &&
          r500.error.includes("***"),
        r500.error ?? "",
      );

      mode = "429_then_ok";
      const s429 = createOpenAiChatSession({
        apiBaseUrl: mockSrv.baseUrl,
        model: "m",
        systemPrompt: "sys",
        maxRetries: 3,
        initialBackoffMs: 5,
      });
      const r429 = await s429.sendTurn("hello");
      expect(
        "2.4a HTTP 429 (Retry-After: 0) 自动重试转绿",
        r429.ok && r429.rawReplyText === "ok-after-429" && calls429 === 3 && r429.modelVersion === "gpt-4o-mini-2026-01",
        `ok=${r429.ok} calls=${calls429} err=${r429.error ?? ""}`,
      );

      mode = "503_then_ok";
      const s503 = createOpenAiChatSession({
        apiBaseUrl: mockSrv.baseUrl,
        model: "m",
        systemPrompt: "sys",
        maxRetries: 2,
        initialBackoffMs: 5,
      });
      const r503 = await s503.sendTurn("hello");
      expect(
        "2.4b HTTP 503 自动指数退避重试转绿",
        r503.ok && r503.rawReplyText === "ok-after-503" && calls503 === 2,
        `ok=${r503.ok} calls=${calls503}`,
      );

      mode = "401_fail";
      const s401 = createOpenAiChatSession({
        apiBaseUrl: mockSrv.baseUrl,
        model: "m",
        systemPrompt: "sys",
        maxRetries: 3,
        initialBackoffMs: 5,
      });
      const r401 = await s401.sendTurn("hello");
      expect(
        "2.4c HTTP 401 不重试立即失败（仅发 1 次请求）",
        !r401.ok && calls401 === 1,
        `ok=${r401.ok} calls=${calls401}`,
      );

      let netCalls = 0;
      const sNetRetry = createOpenAiChatSession({
        apiBaseUrl: "http://127.0.0.1:11434/v1",
        model: "m",
        systemPrompt: "sys",
        maxRetries: 2,
        initialBackoffMs: 5,
        fetchImpl: async () => {
          netCalls += 1;
          if (netCalls === 1) throw new TypeError("fetch failed: ECONNRESET");
          return new Response(
            JSON.stringify({
              model: "net-ok-v1",
              choices: [{ message: { role: "assistant", content: "ok-after-net-retry" } }],
              usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      });
      const rNet = await sNetRetry.sendTurn("hello");
      expect("2.4d 网络瞬断自动指数退避重试转绿", rNet.ok && netCalls === 2 && rNet.rawReplyText === "ok-after-net-retry");

      mode = "cost_ok";
      const tracker = new BatchCostTracker(0.5);
      const sCost = createOpenAiChatSession({
        apiBaseUrl: mockSrv.baseUrl,
        model: "paid-model",
        systemPrompt: "sys",
        costTracker: tracker,
      });
      const rCost1 = await sCost.sendTurn("turn 1");
      const rCost2 = await sCost.sendTurn("turn 2");
      expect(
        "2.5 BatchCostTracker 超 maxBatchCostUsd 后立即熔断，第 2 次请求不再发往网络",
        rCost1.ok &&
          tracker.spentUsd === 0.6 &&
          !rCost2.ok &&
          callsCost === 1 &&
          /预算|max_batch_cost_usd|cost/i.test(rCost2.error ?? ""),
        `callsCost=${callsCost} spent=${tracker.spentUsd} err2=${rCost2.error ?? ""}`,
      );
    } finally {
      await mockSrv.close();
    }

    // 2.6 四大厂商 Usage / Cache 响应归一校验
    const uOpenAi = normalizeChatUsage({
      model: "gpt-4.1-mini-2026",
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 300,
        total_tokens: 1500,
        prompt_tokens_details: { cached_tokens: 900 },
        completion_tokens_details: { reasoning_tokens: 80 },
      },
    });
    expect(
      "2.6a OpenAI cached_tokens + reasoning_tokens 归一",
      uOpenAi.modelVersion === "gpt-4.1-mini-2026" &&
        uOpenAi.usage?.input_tokens === 1200 &&
        uOpenAi.usage?.output_tokens === 300 &&
        uOpenAi.usage?.cache_read_tokens === 900 &&
        uOpenAi.usage?.thinking_tokens === 80 &&
        uOpenAi.usage?.total_tokens === 1500,
    );

    const uDeepSeek = normalizeChatUsage({
      model: "deepseek-chat",
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 200,
        total_tokens: 1200,
        prompt_cache_hit_tokens: 750,
        prompt_cache_miss_tokens: 250,
      },
    });
    expect(
      "2.6b DeepSeek prompt_cache_hit_tokens 归一",
      uDeepSeek.usage?.input_tokens === 1000 &&
        uDeepSeek.usage?.cache_read_tokens === 750 &&
        uDeepSeek.usage?.total_tokens === 1200,
    );

    const uAnthropic = normalizeChatUsage({
      model: "claude-haiku-4-5",
      usage: {
        input_tokens: 200,
        output_tokens: 150,
        cache_read_input_tokens: 800,
        cache_creation_input_tokens: 100,
      },
      total_cost_usd: 0.0123,
    });
    expect(
      "2.6c Anthropic cache_read_input_tokens / cache_creation_input_tokens 归一",
      uAnthropic.usage?.input_tokens === 200 &&
        uAnthropic.usage?.output_tokens === 150 &&
        uAnthropic.usage?.cache_read_tokens === 800 &&
        uAnthropic.usage?.cache_creation_tokens === 100 &&
        uAnthropic.usage?.total_tokens === 1250 &&
        uAnthropic.costUsd === 0.0123,
    );

    const uOllama = normalizeChatUsage({
      model: "qwen2.5-coder:3b",
      prompt_eval_count: 640,
      eval_count: 180,
    });
    expect(
      "2.6d Ollama prompt_eval_count / eval_count 归一",
      uOllama.modelVersion === "qwen2.5-coder:3b" &&
        uOllama.usage?.input_tokens === 640 &&
        uOllama.usage?.output_tokens === 180 &&
        uOllama.usage?.total_tokens === 820,
    );

    // 2.7 agy / claude CLI 适配器跨平台假脚本测试（使用 process.execPath，零 /bin/sh）
    const fakeCliScript = writeRel(
      tmpRoot,
      "fake_cli.mjs",
      [
        'import { readdirSync } from "node:fs";',
        "const args = process.argv.slice(2);",
        "const entries = readdirSync(process.cwd());",
        'const hasResume = args.includes("--resume") || args.includes("--conversation");',
        'const sid = hasResume ? "sid-continued-1" : "sid-fresh-1";',
        "const out = {",
        '  session_id: sid,',
        '  model: "fake-cli-v1",',
        "  total_cost_usd: 0.005,",
        "  usage: { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: hasResume ? 80 : 0, cache_creation_input_tokens: 0 },",
        "  result: JSON.stringify({ cwd: process.cwd(), entries, args }),",
        "};",
        "process.stdout.write(JSON.stringify(out));",
      ].join("\n") + "\n",
    );

    const agyInv = buildPackedCliInvocation({
      cli: "agy",
      prompt: "hi",
      model: "gemini-4-carbon",
      effort: "low",
      sessionId: "conv-1",
    });
    expect(
      "2.7a agy CLI 参数不含 --json-schema 且带 --conversation",
      !agyInv.args.includes("--json-schema") &&
        agyInv.args.includes("--mode") &&
        agyInv.args.includes("--conversation") &&
        agyInv.args.includes("conv-1"),
    );

    const claudeInv = buildPackedCliInvocation({
      cli: "claude",
      prompt: "hi",
      model: "haiku-4.5-low",
      sessionId: "res-1",
    });
    expect(
      "2.7b claude CLI 参数不含 --json-schema、带 --disallowedTools 与 --permission-mode dontAsk 及 --resume",
      !claudeInv.args.includes("--json-schema") &&
        !claudeInv.args.includes("--allowedTools") &&
        claudeInv.args.includes("--disallowedTools") &&
        claudeInv.args.includes("dontAsk") &&
        claudeInv.args.includes("--resume") &&
        claudeInv.args.includes("res-1"),
    );

    const fakeRepo = join(tmpRoot, "fake_repo_root");
    const fakeWt = join(tmpRoot, "fake_wt_root");
    mkdirSync(fakeRepo, { recursive: true });
    mkdirSync(fakeWt, { recursive: true });

    expectThrows(
      "2.7c assertPathOutsideRoots 拦截仓内目录",
      () => assertPathOutsideRoots(join(fakeRepo, "sub"), [fakeRepo, fakeWt]),
      /FC-4|仓库|worktree/,
    );

    const cliSessAgy = createCliChatSession({
      cli: "agy",
      model: "gemini-4-carbon",
      systemPrompt: "SYSTEM_PROMPT_MARKER",
      repoRoot: fakeRepo,
      worktreePath: fakeWt,
      cliBinOverride: process.execPath,
      cliArgsPrefix: [fakeCliScript],
    });
    const agyTurn1 = await cliSessAgy.sendTurn("USER_TURN_1");
    const agyTurn2 = await cliSessAgy.sendTurn("HEAL_TURN_2");
    expect("2.7d agy CLI 两轮调用均成功", agyTurn1.ok && agyTurn2.ok, `${agyTurn1.error ?? ""} ${agyTurn2.error ?? ""}`);
    const agyP1 = JSON.parse(agyTurn1.rawReplyText) as { cwd: string; entries: string[]; args: string[] };
    const agyP2 = JSON.parse(agyTurn2.rawReplyText) as { cwd: string; entries: string[]; args: string[] };
    expect(
      "2.7e agy CLI 工作目录为仓外空目录且首轮合并系统提示、次轮仅发反馈并带 --conversation",
      agyP1.entries.length === 0 &&
        !agyP1.cwd.startsWith(fakeRepo) &&
        !agyP1.cwd.startsWith(fakeWt) &&
        !agyP1.args.includes("--json-schema") &&
        agyP1.args[agyP1.args.indexOf("-p") + 1]!.includes("SYSTEM_PROMPT_MARKER") &&
        agyP1.args[agyP1.args.indexOf("-p") + 1]!.includes("USER_TURN_1") &&
        !agyP2.args[agyP2.args.indexOf("-p") + 1]!.includes("SYSTEM_PROMPT_MARKER") &&
        agyP2.args.includes("--conversation") &&
        agyP2.args[agyP2.args.indexOf("--conversation") + 1] === "sid-fresh-1",
    );
    cliSessAgy.close();
    expect("2.7f agy CLI close() 后临时空目录已清理", !existsSync(agyP1.cwd));

    const cliSessClaude = createCliChatSession({
      cli: "claude",
      model: "haiku-4.5-low",
      systemPrompt: "SYS_CLAUDE",
      repoRoot: fakeRepo,
      worktreePath: fakeWt,
      cliBinOverride: process.execPath,
      cliArgsPrefix: [fakeCliScript],
    });
    const clTurn1 = await cliSessClaude.sendTurn("CLAUDE_U1");
    const clTurn2 = await cliSessClaude.sendTurn("CLAUDE_U2");
    const clP1 = JSON.parse(clTurn1.rawReplyText) as { cwd: string; entries: string[]; args: string[] };
    const clP2 = JSON.parse(clTurn2.rawReplyText) as { cwd: string; entries: string[]; args: string[] };
    expect(
      "2.7g claude CLI 续聊携带 --resume、无 --json-schema、工作目录为仓外空目录",
      clTurn1.ok &&
        clTurn2.ok &&
        clP1.entries.length === 0 &&
        !clP1.args.includes("--json-schema") &&
        clP2.args.includes("--resume") &&
        clP2.args[clP2.args.indexOf("--resume") + 1] === "sid-fresh-1",
    );
    cliSessClaude.close();
    expect("2.7h claude CLI close() 后临时空目录已清理", !existsSync(clP1.cwd));

    const parsedCli = parsePackedCliOutput(
      JSON.stringify({ session_id: "s1", result: "```jenny\nmodule a\n```", usage: { input_tokens: 12, output_tokens: 8 } }),
      "agy",
    );
    expect("2.7i parsePackedCliOutput 提取文本与 sessionId", parsedCli.ok && parsedCli.sessionId === "s1" && parsedCli.replyText.includes("module a"));

    // R2 / H09：CLI 错误信封（is_error: true 与 error 字段）判定、费用保留与 Bearer 脱敏
    const parsedIsErr = parsePackedCliOutput(
      JSON.stringify({
        type: "result",
        subtype: "error_during_execution",
        is_error: true,
        session_id: "err-sid-1",
        total_cost_usd: 0.004,
        result: "API Error: 529 Overloaded (auth: Bearer sk-cli-leak-998877)",
      }),
      "claude",
    );
    expect(
      "2.7j R2 parsePackedCliOutput 识别 is_error:true 返回 ok:false，保留 costUsd 并脱敏 Bearer",
      !parsedIsErr.ok &&
        parsedIsErr.replyText === "" &&
        parsedIsErr.costUsd === 0.004 &&
        parsedIsErr.error !== undefined &&
        parsedIsErr.error.includes("529") &&
        !parsedIsErr.error.includes("sk-cli-leak-998877") &&
        parsedIsErr.error.includes("***"),
      JSON.stringify(parsedIsErr),
    );

    const parsedErrField = parsePackedCliOutput(
      JSON.stringify({
        type: "error",
        error: { message: "invalid auth Bearer sk-err-776655" },
      }),
      "agy",
    );
    expect(
      "2.7k R2 parsePackedCliOutput 识别 error 对象信封并脱敏 Bearer",
      !parsedErrField.ok &&
        parsedErrField.error !== undefined &&
        !parsedErrField.error.includes("sk-err-776655") &&
        parsedErrField.error.includes("***"),
      JSON.stringify(parsedErrField),
    );

    const seenResumeArgs: string[][] = [];
    const cliErrSession = createCliChatSession({
      cli: "claude",
      model: "haiku-4.5-low",
      systemPrompt: "SYS_ERR_TEST",
      repoRoot: fakeRepo,
      worktreePath: fakeWt,
      spawnCli: async (req) => {
        seenResumeArgs.push([...req.args]);
        if (seenResumeArgs.length === 1) {
          return {
            code: 0,
            stdout: JSON.stringify({
              type: "result",
              is_error: true,
              session_id: "poison-sid",
              result: "API Error: 529 Overloaded",
            }),
            stderr: "",
          };
        }
        return {
          code: 0,
          stdout: JSON.stringify({
            type: "result",
            is_error: false,
            session_id: "good-sid",
            result: "ok-turn-2",
          }),
          stderr: "",
        };
      },
    });
    const errSessT1 = await cliErrSession.sendTurn("TRY_1");
    const errSessT2 = await cliErrSession.sendTurn("TRY_2");
    cliErrSession.close();
    expect(
      "2.7l R2 createCliChatSession 首轮 is_error:true 时不污染 sessionId，次轮不携带 --resume poison-sid 且仍合并系统提示",
      !errSessT1.ok &&
        errSessT2.ok &&
        seenResumeArgs.length === 2 &&
        !seenResumeArgs[1]!.includes("--resume") &&
        !seenResumeArgs[1]!.includes("poison-sid") &&
        seenResumeArgs[1]![seenResumeArgs[1]!.indexOf("-p") + 1]!.includes("SYS_ERR_TEST"),
      JSON.stringify({ t1: errSessT1.ok, t2: errSessT2.ok, args2: seenResumeArgs[1] }),
    );
  });

  // -------------------------------------------------------------------------
  // 3. std_telemetry.ts（SHR 扫描、脱敏落盘与指标汇总）
  // -------------------------------------------------------------------------
  await runGroup("3. std_telemetry.ts（SHR 幻觉检测、脱敏落盘、快照与指标聚合）", () => {
    const cleanJn = [
      "module demo",
      "// 注释里的 :: let &mut 'a => Option<i64> Result<i64, E> 不应误报",
      'pub fn label() -> str {',
      '  val s: str = "字符串中的 :: let &mut Option<T> Result<T> => 不应误报"',
      "  val ch: char = 'a'",
      "  return s",
      "}",
    ].join("\n");
    const cleanHits = detectDeprecatedSyntaxHallucination(cleanJn);
    expect("3.1 合法 Jenny 代码（含注释/字符串/字符字面量）SHR 零误报", cleanHits.length === 0, JSON.stringify(cleanHits));

    const dirtyJn = [
      "module demo",
      "pub fn bad<'a>(x: &mut i64) -> Option<i64> {",
      "  let y = std::cmp::min(1, 2)",
      "  val r: Result<i64, E> = match y { 1 => 2 }",
      "  return y",
      "}",
    ].join("\n");
    const dirtyHits = detectDeprecatedSyntaxHallucination(dirtyJn);
    expect(
      "3.2 废止语法幻觉（:: / let / &mut / 'a / => / Option< / Result<）全部命中",
      dirtyHits.length === 7,
      JSON.stringify(dirtyHits),
    );

    const safeLabel = sanitizeCoderLabel("../evil/model:3b @v1");
    expect("3.3 sanitizeCoderLabel 阻断路径穿越与非法字符", !safeLabel.includes("..") && !safeLabel.includes("/") && !safeLabel.includes(":"));

    const telRepo = join(tmpRoot, "tel_unit_repo");
    const secret = "sk-telemetry-secret-abcdef1234";
    const snapRel = writeAttemptSnapshot(telRepo, "B-20261201-tel", "T-20261201-tel", "coder/1", 1, `// ${secret}\nmodule a\n`, [secret]);
    const snapAbs = join(stdRunDir(telRepo, "B-20261201-tel", "T-20261201-tel"), snapRel);
    expect(
      "3.4 快照原子落盘且密钥已脱敏",
      snapRel.startsWith("snapshots/") && snapRel.endsWith("/seq_001.jn") && existsSync(snapAbs) && !readFileSync(snapAbs, "utf8").includes(secret),
    );

    const convPath = writeCoderConversation(
      telRepo,
      "B-20261201-tel",
      "T-20261201-tel",
      "coder/1",
      [{ role: "user", content: `leak ${secret}` }],
      [secret],
    );
    expect("3.5 对话原子落盘且密钥已脱敏", existsSync(convPath) && !readFileSync(convPath, "utf8").includes(secret));

    appendAttemptRecord(
      telRepo,
      {
        schema_version: 1,
        ts: "2026-12-01T00:00:00Z",
        batch_id: "B-20261201-tel",
        task_id: "T-20261201-tel",
        target_module: "library/std/math/mod",
        spec_commit: "deadbeef",
        coder_role: "primary",
        coder_label: "coder-a",
        cli: "openai-chat",
        model: "m1",
        model_version: "m1-v1",
        prefix_tier: "full_skill",
        prefix_sha256: "abc",
        temperature: 0,
        seed: 42,
        max_tokens: 2048,
        phase: "initial",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        reply_kind: "code",
        snapshot_rel_path: snapRel,
        report_issue: null,
        check_result: {
          exit_code: 0,
          passed: true,
          error_count: 0,
          warning_count: 0,
          error_codes: [],
          warning_codes: [],
          diagnostics_count: 0,
        },
        blind_test_result: {
          exit_code: 0,
          passed: true,
          check_status: "passed",
          total_count: 2,
          pass_count: 2,
          fail_count: 0,
          unsupported_count: 0,
          summary_text: "黑盒验收测试全部通过（2/2）。",
        },
        shr_hallucination: { hit: false, patterns: [] },
        usage: {
          input_tokens: 1000,
          output_tokens: 200,
          thinking_tokens: 0,
          cache_read_tokens: 600,
          cache_creation_tokens: 0,
          total_tokens: 1200,
        },
        cost_usd: 0.01,
        latency_ms: 120,
        error: `note ${secret}`,
      },
      [secret],
    );
    const loaded = readTaskAttempts(telRepo, "B-20261201-tel", "T-20261201-tel");
    expect("3.6 attempts.jsonl 正确读取且密钥脱敏", loaded.length === 1 && !(loaded[0]!.error ?? "").includes(secret));
    const sum = summarizeCoderMetrics(loaded);
    expect(
      "3.7 summarizeCoderMetrics 计算 Pass@1 与缓存命中率精确",
      sum.length === 1 &&
        sum[0]!.staticPassAt1 &&
        sum[0]!.functionalPassAt1 &&
        sum[0]!.totalInputTokens === 1000 &&
        sum[0]!.totalCachedTokens === 600 &&
        Math.abs(sum[0]!.cacheHitRate - 0.6) < 1e-9,
    );

    const sumAnthropic = summarizeCoderMetrics([
      {
        ...loaded[0]!,
        coder_label: "claude-disjoint",
        cli: "claude",
        usage: {
          input_tokens: 200,
          output_tokens: 150,
          thinking_tokens: 0,
          cache_read_tokens: 800,
          cache_creation_tokens: 100,
          total_tokens: 1250,
        },
      },
    ]);
    expect(
      "3.8 Anthropic 并列缓存口径下 totalInputTokens=1100 且 cacheHitRate = 800/1100 <= 1.0",
      sumAnthropic.length === 1 &&
        sumAnthropic[0]!.totalInputTokens === 1100 &&
        sumAnthropic[0]!.totalCachedTokens === 800 &&
        Math.abs(sumAnthropic[0]!.cacheHitRate - 800 / 1100) < 1e-9,
    );

    // 3.8b 续跑多 epoch 隔离：质量/Pass@1/自愈轮次仅计最新有效 epoch，费用与 Token 保留全历史累计
    const baseRec = loaded[0]!;
    const resumeAttempts: StdAttemptRecord[] = [
      // primary Epoch 1（受基线缺陷影响：1c/1b 后中断）
      {
        ...baseRec,
        coder_label: "primary-resume",
        coder_role: "primary",
        phase: "initial",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 1, passed: false, error_count: 1, warning_count: 0, error_codes: ["E0105"], warning_codes: [], diagnostics_count: 1 },
        blind_test_result: null,
        cost_usd: 0.02,
      },
      {
        ...baseRec,
        coder_label: "primary-resume",
        coder_role: "primary",
        phase: "compile_heal",
        seq: 2,
        compile_heal_round: 1,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: { exit_code: 1, passed: false, check_status: "passed", total_count: 19, pass_count: 15, fail_count: 4, unsupported_count: 0, summary_text: "fail" },
        cost_usd: 0.02,
      },
      {
        ...baseRec,
        coder_label: "primary-resume",
        coder_role: "primary",
        phase: "blind_heal",
        seq: 3,
        compile_heal_round: 1,
        blind_heal_round: 1,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: { exit_code: 1, passed: false, check_status: "passed", total_count: 19, pass_count: 15, fail_count: 4, unsupported_count: 0, summary_text: "fail" },
        cost_usd: 0.01,
      },
      // shadow Epoch 1（静态过、揭盲因基线缺陷失败）
      {
        ...baseRec,
        coder_label: "shadow-resume",
        coder_role: "shadow",
        phase: "initial",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: null,
        cost_usd: 0.005,
      },
      {
        ...baseRec,
        coder_label: "shadow-resume",
        coder_role: "shadow",
        phase: "shadow_final_eval",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: { exit_code: 1, passed: false, check_status: "passed", total_count: 19, pass_count: 15, fail_count: 4, unsupported_count: 0, summary_text: "fail" },
        usage: null,
        cost_usd: null,
      },
      // primary Epoch 2（续跑零自愈一次过）
      {
        ...baseRec,
        coder_label: "primary-resume",
        coder_role: "primary",
        phase: "initial",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: { exit_code: 0, passed: true, check_status: "passed", total_count: 19, pass_count: 19, fail_count: 0, unsupported_count: 0, summary_text: "ok" },
        cost_usd: 0.01,
      },
      // shadow Epoch 2（续跑零自愈一次过）
      {
        ...baseRec,
        coder_label: "shadow-resume",
        coder_role: "shadow",
        phase: "initial",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: null,
        cost_usd: 0.005,
      },
      {
        ...baseRec,
        coder_label: "shadow-resume",
        coder_role: "shadow",
        phase: "shadow_final_eval",
        seq: 1,
        compile_heal_round: 0,
        blind_heal_round: 0,
        check_result: { exit_code: 0, passed: true, error_count: 0, warning_count: 0, error_codes: [], warning_codes: [], diagnostics_count: 0 },
        blind_test_result: { exit_code: 0, passed: true, check_status: "passed", total_count: 19, pass_count: 19, fail_count: 0, unsupported_count: 0, summary_text: "ok" },
        usage: null,
        cost_usd: null,
      },
    ];
    const sumResume = summarizeCoderMetrics(resumeAttempts);
    const primRes = sumResume.find((s) => s.coderLabel === "primary-resume");
    const shadRes = sumResume.find((s) => s.coderLabel === "shadow-resume");
    expect(
      "3.8b 续跑多 epoch 隔离：primary 最新 epoch Pass@1=true、Heal=0c/0b、runEpochs=2、费用全历史累计 0.06",
      primRes !== undefined &&
        primRes.runEpochs === 2 &&
        primRes.totalAttempts === 1 &&
        primRes.staticPassAt1 === true &&
        primRes.functionalPassAt1 === true &&
        primRes.finalFunctionalPass === true &&
        primRes.compileHealRoundsUsed === 0 &&
        primRes.blindHealRoundsUsed === 0 &&
        Math.abs(primRes.totalCostUsd - 0.06) < 1e-9 &&
        primRes.totalInputTokens === 4000,
      JSON.stringify(primRes),
    );
    expect(
      "3.8c 续跑多 epoch 隔离：shadow 不被旧 epoch shadow_final_eval 失败污染，Pass@1=true、runEpochs=2、费用累计 0.01",
      shadRes !== undefined &&
        shadRes.runEpochs === 2 &&
        shadRes.totalAttempts === 1 &&
        shadRes.staticPassAt1 === true &&
        shadRes.functionalPassAt1 === true &&
        shadRes.finalFunctionalPass === true &&
        Math.abs(shadRes.totalCostUsd - 0.01) < 1e-9,
      JSON.stringify(shadRes),
    );

    // R1 / H04：合法单行表达式闭包（经真实 jenny check 零诊断验证）SHR 零误报；非法 => 与非嵌套块注释精准命中
    const closureValidJn = [
      "module demo.closure_shr",
      "",
      "fn apply_i64(x: i64, f: fn(i64) -> i64) -> i64 {",
      "  return f(x)",
      "}",
      "",
      "pub fn compute(n: i64) -> i64 {",
      "  val sublet: i64 = 3",
      "  val step: fn(i64) -> i64 = fn(x: i64) -> i64 => x + 1",
      "  val scaled: fn(i64) -> i64 = fn[sublet](v: i64) -> i64 => v * 2 + sublet",
      "  val mk = fn(k: i64) -> fn(i64) -> i64 => fn(v: i64) -> i64 => v + 1",
      "  val inner: fn(i64) -> i64 = mk(1)",
      "  return apply_i64(step(n), scaled) + inner(n)",
      "}",
    ].join("\n");
    const closureCheckDir = join(tmpRoot, "shr_closure_check");
    writeRel(closureCheckDir, "Tapestry.toml", '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2026"\n');
    writeRel(closureCheckDir, "closure_shr.jni", "```jenny_decl\nmodule demo.closure_shr\n\npub fn compute(n: i64) -> i64\n```\n");
    const closureJnAbs = writeRel(closureCheckDir, "closure_shr.jn", closureValidJn);
    const closureCheck = spawnSync(
      process.execPath,
      [join(repoRoot, "compiler/src/jenny.ts"), "check", closureJnAbs, "--ai-json"],
      { encoding: "utf8", windowsHide: true },
    );
    const closureCheckJson = JSON.parse(closureCheck.stdout) as { errorCount: number; warningCount: number };
    const closureShrHits = detectDeprecatedSyntaxHallucination(closureValidJn);
    expect(
      "3.9 R1 合法单行闭包（含捕获与返回函数类型闭包，真实 jenny check 零诊断）SHR 严格为 []",
      closureCheck.status === 0 &&
        closureCheckJson.errorCount === 0 &&
        closureCheckJson.warningCount === 0 &&
        closureShrHits.length === 0,
      `checkStatus=${closureCheck.status} err=${closureCheckJson.errorCount} warn=${closureCheckJson.warningCount} shr=${JSON.stringify(closureShrHits)}`,
    );

    const badMatchInClosure = detectDeprecatedSyntaxHallucination(
      "module demo\npub fn f(x: i64) -> i64 {\n  val g = fn(v: i64) -> i64 => match v { 0 => 1, _ -> 2 }\n  return g(x)\n}\n",
    );
    const badNamedFnArrow = detectDeprecatedSyntaxHallucination(
      "module demo\npub fn f(x: i64) -> i64 => x + 1\n",
    );
    const badNamedFnReturningFnArrow = detectDeprecatedSyntaxHallucination(
      "module demo\npub fn mk(k: i64) -> fn(i64) -> i64 => fn(v: i64) -> i64 => v + 1\n",
    );
    const badJsArrow = detectDeprecatedSyntaxHallucination(
      "module demo\npub fn f() -> i64 {\n  val g = (x: i64) => x + 1\n  return g(1)\n}\n",
    );
    expect(
      "3.10 R1 闭包内嵌套 match 臂 =>、具名函数 =>（含返回 fn 类型）、JS 箭头 => 全部命中",
      badMatchInClosure.includes("=>") &&
        badNamedFnArrow.includes("=>") &&
        badNamedFnReturningFnArrow.includes("=>") &&
        badJsArrow.includes("=>"),
      JSON.stringify({ badMatchInClosure, badNamedFnArrow, badNamedFnReturningFnArrow, badJsArrow }),
    );

    const nonNestedBlockCommentHits = detectDeprecatedSyntaxHallucination(
      "module demo\n/* outer /* inner */\nlet y = 1\nmatch y { 0 => 1, _ -> 2 }\n",
    );
    expect(
      "3.11 R1 非嵌套块注释 /* a /* b */ 与 lexer.ts:237 对齐，精准检出后续 let 与 =>",
      nonNestedBlockCommentHits.includes("let") && nonNestedBlockCommentHits.includes("=>"),
      JSON.stringify(nonNestedBlockCommentHits),
    );
  });

  // -------------------------------------------------------------------------
  // 4. compiler_loop.ts 端到端真实编译器闭环（路径 A / B / C / D）
  // -------------------------------------------------------------------------
  const e0201Code = [
    "```jenny",
    "module demo.calc",
    "",
    "fn consume(own s: String) -> i64 {",
    "  return 1",
    "}",
    "",
    "pub fn double_val(x: i64) -> i64 {",
    '  val s: String = "hi"',
    "  val _a: i64 = consume(own s)",
    "  val _b: i64 = consume(own s)",
    "  return x + x",
    "}",
    "```",
  ].join("\n");

  const warnWrongLogicCode = [
    "```jenny",
    "module demo.calc",
    "",
    "pub fn double_val(x: i64) -> i64 {",
    "  val y: i64 = own x",
    "  return y + 1",
    "}",
    "```",
  ].join("\n");

  const correctCode = [
    "```jenny",
    "module demo.calc",
    "",
    "pub fn double_val(x: i64) -> i64 {",
    "  return x + x",
    "}",
    "```",
  ].join("\n");

  // 路径 A：编译自愈 + S2 纯警告免重跑 + 黑盒续聊转绿
  await runGroup("4A. 端到端路径 A：E0201 编译自愈 + W0203 纯警告免重跑 + 黑盒续聊转绿", async () => {
    const envA = createMiniWorktree("wt_path_a");
    const telRoot = join(tmpRoot, "tel_path_a");
    const prompts: string[] = [];

    const factory: SessionFactoryFn = (spec) =>
      makeScriptedSession(
        [
          () => ({
            ok: true,
            rawReplyText: e0201Code,
            messagesSnapshot: [],
            usage: { input_tokens: 1000, output_tokens: 150, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 1150 },
            costUsd: 0.01,
            modelVersion: "mock-v1",
            latencyMs: 30,
          }),
          () => ({
            ok: true,
            rawReplyText: warnWrongLogicCode,
            messagesSnapshot: [],
            usage: { input_tokens: 1200, output_tokens: 100, thinking_tokens: 0, cache_read_tokens: 900, cache_creation_tokens: 0, total_tokens: 1300 },
            costUsd: 0.008,
            modelVersion: "mock-v1",
            latencyMs: 25,
          }),
          () => ({
            ok: true,
            rawReplyText: correctCode,
            messagesSnapshot: [],
            usage: { input_tokens: 1300, output_tokens: 90, thinking_tokens: 0, cache_read_tokens: 1000, cache_creation_tokens: 0, total_tokens: 1390 },
            costUsd: 0.007,
            modelVersion: "mock-v1",
            latencyMs: 20,
          }),
        ],
        prompts,
        spec.systemPrompt,
      );

    const res = await runPackedModuleCodingLoop({
      repoRoot: telRoot,
      worktreePath: envA.wtRoot,
      batchId: "B-20261201-e2e-a",
      taskId: "T-20261201-e2e-a",
      targetModule: envA.targetModule,
      specCommit: "testsha1",
      primary: {
        label: "primary-mock",
        cli: "openai-chat",
        model: "mock-coder",
        maxCompileHealRounds: 3,
        maxBlindHealRounds: 1,
      },
      sessionFactory: factory,
      // 真实编译器入口指向主仓库/worktree 编译器
      compilerRunner: undefined,
    });

    expect("4A.1 最终状态为 PASSED", res.status === "PASSED", `status=${res.status} err=${res.error ?? ""}`);
    expect("4A.2 共执行 3 轮对话（首稿 -> 编译自愈1 -> 黑盒续聊1）", prompts.length === 3, `prompts=${prompts.length}`);
    expect("4A.3 compileHealUsed=1, blindHealUsed=1", res.compileHealUsed === 1 && res.blindHealUsed === 1, `c=${res.compileHealUsed} b=${res.blindHealUsed}`);
    expect("4A.4 第 2 轮收到含 E0201 的编译自愈提示", prompts[1]!.includes("E0201"), prompts[1] ?? "");
    expect(
      "4A.5 S2 纯 W0203 警告未触发第 3 轮编译自愈，直接进入揭盲测试并收到零泄题黑盒摘要",
      prompts[2]!.includes("断言 #1（被测函数 double_val）：fail") &&
        !prompts[2]!.includes(".jni") &&
        !prompts[2]!.includes("21") &&
        !prompts[2]!.includes("42"),
      prompts[2] ?? "",
    );
    expect("4A.6 原位 .jni 字节级还原 SHA-256 一致", sha256File(envA.jniAbs) === envA.originalJniSha);
    expect("4A.7 最终 .jn 落盘且内容正确", existsSync(envA.jnAbs) && readFileSync(envA.jnAbs, "utf8").includes("return x + x"));

    const attempts = readTaskAttempts(telRoot, "B-20261201-e2e-a", "T-20261201-e2e-a");
    expect(
      "4A.8 attempts.jsonl 记录 3 轮且第 2 轮如实记录 W0203 警告码与盲测失败",
      attempts.length === 3 &&
        attempts[0]!.check_result?.error_codes.some((c) => c.startsWith("E0201")) === true &&
        attempts[1]!.check_result?.passed === true &&
        attempts[1]!.check_result?.warning_codes.some((c) => c.startsWith("W0203")) === true &&
        attempts[1]!.blind_test_result?.passed === false &&
        attempts[2]!.phase === "blind_heal" &&
        attempts[2]!.blind_test_result?.passed === true,
    );
    const m = res.metrics[0];
    expect(
      "4A.9 metrics 汇总精确（staticPassAt1=false, finalFunctionalPass=true）",
      m !== undefined &&
        !m.staticPassAt1 &&
        !m.functionalPassAt1 &&
        m.finalStaticPass &&
        m.finalFunctionalPass &&
        m.compileHealRoundsUsed === 1 &&
        m.blindHealRoundsUsed === 1,
    );
  });

  // 路径 B：Q1 report_issue 诚实中止
  await runGroup("4B. 端到端路径 B：Q1 report_issue 诚实中止与零残留 .jn", async () => {
    const envB = createMiniWorktree("wt_path_b");
    const telRoot = join(tmpRoot, "tel_path_b");
    const prompts: string[] = [];

    const reportReply = [
      "```json report_issue",
      "{",
      '  "kind": "CONTRACT_CONFLICT",',
      '  "missing_or_conflict": "double_val 溢出边界未定义",',
      '  "detail": "当 x = i64::MAX 时 2*x 的契约未说明是否饱和或报错"',
      "}",
      "```",
    ].join("\n");

    const factory: SessionFactoryFn = (spec) =>
      makeScriptedSession(
        [
          () => ({
            ok: true,
            rawReplyText: reportReply,
            messagesSnapshot: [],
            latencyMs: 12,
          }),
        ],
        prompts,
        spec.systemPrompt,
      );

    const res = await runPackedModuleCodingLoop({
      repoRoot: telRoot,
      worktreePath: envB.wtRoot,
      batchId: "B-20261201-e2e-b",
      taskId: "T-20261201-e2e-b",
      targetModule: envB.targetModule,
      specCommit: "testsha2",
      primary: {
        label: "primary-honest",
        cli: "openai-chat",
        model: "mock-honest",
      },
      sessionFactory: factory,
    });

    expect("4B.1 立即返回 REPORTED_ISSUE", res.status === "REPORTED_ISSUE" && res.reportIssue?.issue_kind === "CONTRACT_CONFLICT");
    expect("4B.2 原位 .jni 100% 完整还原", sha256File(envB.jniAbs) === envB.originalJniSha);
    expect("4B.3 工作区无残留 .jn 文件", !existsSync(envB.jnAbs));
    const attempts = readTaskAttempts(telRoot, "B-20261201-e2e-b", "T-20261201-e2e-b");
    expect("4B.4 遥测记录 reply_kind=report_issue 且 metrics.reportedIssue=true", attempts.length === 1 && attempts[0]!.reply_kind === "report_issue" && res.metrics[0]?.reportedIssue === true);
  });

  // 路径 C：FC-3 异常中断原位恢复铁锁
  await runGroup("4C. 端到端路径 C：FC-3 编译自愈中途抛异常中断后原位 .jni 100% 字节还原", async () => {
    const envC = createMiniWorktree("wt_path_c");
    const telRoot = join(tmpRoot, "tel_path_c");
    const prompts: string[] = [];
    let strippedSeenInsideLoop = false;

    const factory: SessionFactoryFn = (spec) =>
      makeScriptedSession(
        [
          () => {
            const onDisk = readFileSync(envC.jniAbs, "utf8");
            strippedSeenInsideLoop = !onDisk.includes("jenny_test") && !onDisk.includes("double_val(21)");
            return {
              ok: true,
              rawReplyText: e0201Code,
              messagesSnapshot: [],
              latencyMs: 10,
            };
          },
          () => {
            throw new Error("SIMULATED_UNCAUGHT_TRANSPORT_CRASH");
          },
        ],
        prompts,
        spec.systemPrompt,
      );

    let caughtErr = "";
    try {
      await runPackedModuleCodingLoop({
        repoRoot: telRoot,
        worktreePath: envC.wtRoot,
        batchId: "B-20261201-e2e-c",
        taskId: "T-20261201-e2e-c",
        targetModule: envC.targetModule,
        specCommit: "testsha3",
        primary: {
          label: "primary-crash",
          cli: "openai-chat",
          model: "mock-crash",
        },
        sessionFactory: factory,
      });
    } catch (err) {
      caughtErr = err instanceof Error ? err.message : String(err);
    }

    expect("4C.1 编译自愈期间磁盘上的 .jni 确实为脱敏版（不含 jenny_test）", strippedSeenInsideLoop);
    expect("4C.2 未捕获异常正确向上传播", caughtErr.includes("SIMULATED_UNCAUGHT_TRANSPORT_CRASH"), caughtErr);
    expect(
      "4C.3 异常中断后原位 .jni 已被 finally 100% 恢复至原版字节（含全部 jenny_test 且 SHA-256 完全一致）",
      sha256File(envC.jniAbs) === envC.originalJniSha && readFileSync(envC.jniAbs, "utf8").includes("jenny_test"),
    );

    // 直接测试 withStrippedJniInPlace 的 finally 恢复能力
    let directErr = "";
    try {
      await withStrippedJniInPlace(envC.jniAbs, Buffer.from(envC.originalJni, "utf8"), envC.originalJniSha, "STRIPPED_ONLY\n", async () => {
        throw new Error("DIRECT_BOOM");
      });
    } catch (err) {
      directErr = err instanceof Error ? err.message : String(err);
    }
    expect("4C.4 withStrippedJniInPlace 独立异常恢复断言 SHA-256 一致", directErr === "DIRECT_BOOM" && sha256File(envC.jniAbs) === envC.originalJniSha);
  });

  // 路径 D：S1 影子矩阵静态+功能双跑与主产物零污染
  await runGroup("4D. 端到端路径 D：S1 影子矩阵双跑（首稿全过 + 次稿静态过但揭盲败）与主产物零污染", async () => {
    const envD = createMiniWorktree("wt_path_d");
    const telRoot = join(tmpRoot, "tel_path_d");

    const primaryMarkerCode = [
      "```jenny",
      "module demo.calc",
      "",
      "// PRIMARY_GOLDEN_MARKER",
      "pub fn double_val(x: i64) -> i64 {",
      "  return x * 2",
      "}",
      "```",
    ].join("\n");

    const shadow1Code = [
      "```jenny",
      "module demo.calc",
      "",
      "// SHADOW_1_CODE",
      "pub fn double_val(x: i64) -> i64 {",
      "  return x + x",
      "}",
      "```",
    ].join("\n");

    const promptsByLabel = new Map<string, string[]>();
    const factory: SessionFactoryFn = (spec) => {
      const log: string[] = [];
      promptsByLabel.set(spec.label, log);
      if (spec.role === "primary") {
        return makeScriptedSession(
          [
            () => ({
              ok: true,
              rawReplyText: primaryMarkerCode,
              messagesSnapshot: [],
              usage: { input_tokens: 900, output_tokens: 80, thinking_tokens: 0, cache_read_tokens: 450, cache_creation_tokens: 0, total_tokens: 980 },
              costUsd: 0.005,
              modelVersion: "primary-v1",
              latencyMs: 15,
            }),
          ],
          log,
          spec.systemPrompt,
        );
      }
      if (spec.label === "shadow-pass-at-1") {
        return makeScriptedSession(
          [
            () => ({
              ok: true,
              rawReplyText: shadow1Code,
              messagesSnapshot: [],
              usage: { input_tokens: 500, output_tokens: 60, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 560 },
              costUsd: 0.0,
              modelVersion: "qwen2.5-3b",
              latencyMs: 20,
            }),
          ],
          log,
          spec.systemPrompt,
        );
      }
      // shadow-heal-then-blind-fail：第 1 轮编译错（且带 SHR 幻觉不干扰 E0201，或含 E0201），第 2 轮编译过但揭盲失败
      return makeScriptedSession(
        [
          () => ({
            ok: true,
            rawReplyText: e0201Code,
            messagesSnapshot: [],
            usage: { input_tokens: 520, output_tokens: 70, thinking_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 0, total_tokens: 590 },
            costUsd: 0.001,
            modelVersion: "haiku-card",
            latencyMs: 18,
          }),
          () => ({
            ok: true,
            rawReplyText: warnWrongLogicCode,
            messagesSnapshot: [],
            usage: { input_tokens: 600, output_tokens: 60, thinking_tokens: 0, cache_read_tokens: 400, cache_creation_tokens: 0, total_tokens: 660 },
            costUsd: 0.001,
            modelVersion: "haiku-card",
            latencyMs: 16,
          }),
        ],
        log,
        spec.systemPrompt,
      );
    };

    const res = await runPackedModuleCodingLoop({
      repoRoot: telRoot,
      worktreePath: envD.wtRoot,
      batchId: "B-20261201-e2e-d",
      taskId: "T-20261201-e2e-d",
      targetModule: envD.targetModule,
      specCommit: "testsha4",
      primary: {
        label: "primary-golden",
        cli: "openai-chat",
        model: "primary-m",
        prefixTier: "full_skill",
      },
      shadowMatrix: [
        {
          label: "shadow-pass-at-1",
          cli: "openai-chat",
          model: "qwen2.5-coder:3b",
          prefix_tier: "full_skill",
        },
        {
          label: "shadow-heal-then-blind-fail",
          cli: "openai-chat",
          model: "haiku-card",
          prefix_tier: "syntax_card",
          max_compile_heal_rounds: 2,
        },
      ],
      sessionFactory: factory,
    });

    expect("4D.1 主编码器 PASSED", res.status === "PASSED");
    expect("4D.2 原版 .jni SHA-256 零漂移", sha256File(envD.jniAbs) === envD.originalJniSha);
    expect(
      "4D.3 影子矩阵跑完后主产物 .jn 仍为主编码器版本（含 PRIMARY_GOLDEN_MARKER 且 SHA-256 与返回一致）",
      existsSync(envD.jnAbs) &&
        readFileSync(envD.jnAbs, "utf8").includes("PRIMARY_GOLDEN_MARKER") &&
        !readFileSync(envD.jnAbs, "utf8").includes("SHADOW_1_CODE") &&
        res.finalJnSha256 === sha256File(envD.jnAbs),
    );

    const byLabel = new Map(res.metrics.map((m) => [m.coderLabel, m]));
    const mPrim = byLabel.get("primary-golden");
    const mSh1 = byLabel.get("shadow-pass-at-1");
    const mSh2 = byLabel.get("shadow-heal-then-blind-fail");

    expect(
      "4D.4 主编码器指标：staticPassAt1=true, functionalPassAt1=true, cacheHitRate=0.5",
      mPrim !== undefined &&
        mPrim.staticPassAt1 &&
        mPrim.functionalPassAt1 &&
        mPrim.finalFunctionalPass &&
        Math.abs(mPrim.cacheHitRate - 0.5) < 1e-9,
    );
    expect(
      "4D.5 影子 1（首稿全过）：staticPassAt1=true, functionalPassAt1=true, finalFunctionalPass=true",
      mSh1 !== undefined &&
        mSh1.coderRole === "shadow" &&
        mSh1.staticPassAt1 &&
        mSh1.functionalPassAt1 &&
        mSh1.finalStaticPass &&
        mSh1.finalFunctionalPass &&
        mSh1.compileHealRoundsUsed === 0,
      JSON.stringify(mSh1),
    );
    expect(
      "4D.6 影子 2（首稿错、次稿静态过但揭盲失败）：staticPassAt1=false, functionalPassAt1=false, finalStaticPass=true, finalFunctionalPass=false",
      mSh2 !== undefined &&
        mSh2.coderRole === "shadow" &&
        mSh2.prefixTier === "syntax_card" &&
        !mSh2.staticPassAt1 &&
        !mSh2.functionalPassAt1 &&
        mSh2.finalStaticPass &&
        !mSh2.finalFunctionalPass &&
        mSh2.compileHealRoundsUsed === 1,
      JSON.stringify(mSh2),
    );

    const runDir = stdRunDir(telRoot, "B-20261201-e2e-d", "T-20261201-e2e-d");
    expect(
      "4D.7 snapshots/ 与 conversations/ 完整落盘（3 个编码器各就各位）",
      existsSync(join(runDir, "snapshots/primary-golden/seq_001.jn")) &&
        existsSync(join(runDir, "snapshots/shadow-pass-at-1/seq_001.jn")) &&
        existsSync(join(runDir, "snapshots/shadow-heal-then-blind-fail/seq_001.jn")) &&
        existsSync(join(runDir, "snapshots/shadow-heal-then-blind-fail/seq_002.jn")) &&
        existsSync(join(runDir, "conversations/primary-golden.json")) &&
        existsSync(join(runDir, "conversations/shadow-pass-at-1.json")) &&
        existsSync(join(runDir, "conversations/shadow-heal-then-blind-fail.json")),
    );
  });

  // 路径 E：补充对抗防线（FC-1 空壳拦截 / FC-6 默认会话外发拦截 / 影子异常崩溃还原主产物 / 次轮 report_issue 清理残留 .jn）
  await runGroup("4E. 对抗防线补强：FC-1 空壳拦截、默认 OpenAI FC-6 拦截、影子崩溃主产物还原、次轮 report_issue 清理", async () => {
    // 4E.1 FC-1 空壳 .jni 拒绝
    const envEmpty = createMiniWorktree("wt_path_e_empty");
    writeFileSync(
      envEmpty.jniAbs,
      ["# Empty Shell", "", "```jenny_decl", "module demo.calc", "pub fn double_val(x: i64) -> i64", "```", ""].join("\n"),
      "utf8",
    );
    let fc1Err = "";
    try {
      await runPackedModuleCodingLoop({
        repoRoot: join(tmpRoot, "tel_e1"),
        worktreePath: envEmpty.wtRoot,
        batchId: "B-20261201-e2e-e1",
        taskId: "T-20261201-e2e-e1",
        targetModule: envEmpty.targetModule,
        primary: { cli: "openai-chat", model: "m", apiBaseUrl: "http://127.0.0.1:11434/v1" },
      });
    } catch (err) {
      fc1Err = err instanceof Error ? err.message : String(err);
    }
    expect("4E.1 FC-1 缺少 jenny_test 的空壳蓝图被立即拦截", /FC-1/.test(fc1Err), fc1Err);

    // 4E.2 默认 OpenAI 通道未授权外部域名在动文件前被 FC-6 拦截
    const envFc6 = createMiniWorktree("wt_path_e_fc6");
    let fc6Err = "";
    try {
      await runPackedModuleCodingLoop({
        repoRoot: join(tmpRoot, "tel_e2"),
        worktreePath: envFc6.wtRoot,
        batchId: "B-20261201-e2e-e2",
        taskId: "T-20261201-e2e-e2",
        targetModule: envFc6.targetModule,
        batchAllowedApiHosts: ["api.allowed.example"],
        primary: {
          cli: "openai-chat",
          model: "m",
          apiBaseUrl: "https://evil.override.example/v1",
          apiKeyEnv: "TEST_K",
        },
        env: { TEST_K: "sk-dummy-secret-123456" },
      });
    } catch (err) {
      fc6Err = err instanceof Error ? err.message : String(err);
    }
    expect(
      "4E.2 默认 OpenAI 会话在动磁盘文件前即按批次级白名单拦截外部域名",
      /FC-6|白名单|allowed_api_hosts/.test(fc6Err) && sha256File(envFc6.jniAbs) === envFc6.originalJniSha && !existsSync(envFc6.jnAbs),
      fc6Err,
    );

    // 4E.3 影子模型写脏 .jn 后抛未捕获异常 -> 外层 finally 铁锁恢复主编码器 .jn 与原版 .jni
    const envShCrash = createMiniWorktree("wt_path_e_shcrash");
    let shCrashErr = "";
    try {
      await runPackedModuleCodingLoop({
        repoRoot: join(tmpRoot, "tel_e3"),
        worktreePath: envShCrash.wtRoot,
        batchId: "B-20261201-e2e-e3",
        taskId: "T-20261201-e2e-e3",
        targetModule: envShCrash.targetModule,
        primary: { label: "prim-keep", cli: "openai-chat", model: "m" },
        shadowMatrix: [{ label: "shadow-crash", cli: "openai-chat", model: "s" }],
        sessionFactory: (spec) => {
          if (spec.role === "primary") {
            return makeScriptedSession(
              [() => ({ ok: true, rawReplyText: correctCode, messagesSnapshot: [], latencyMs: 5 })],
              [],
              spec.systemPrompt,
            );
          }
          return makeScriptedSession(
            [
              () => {
                // 故意污染 .jn 后抛异常
                writeFileSync(envShCrash.jnAbs, "// SHADOW_DIRTY_POLLUTION\n", "utf8");
                throw new Error("SHADOW_UNCAUGHT_BOOM");
              },
            ],
            [],
            spec.systemPrompt,
          );
        },
      });
    } catch (err) {
      shCrashErr = err instanceof Error ? err.message : String(err);
    }
    expect(
      "4E.3 影子模型中途写脏 .jn 并抛异常时，外层 finally 仍 100% 恢复主编码器 .jn 与原版 .jni",
      shCrashErr.includes("SHADOW_UNCAUGHT_BOOM") &&
        sha256File(envShCrash.jniAbs) === envShCrash.originalJniSha &&
        existsSync(envShCrash.jnAbs) &&
        readFileSync(envShCrash.jnAbs, "utf8").includes("return x + x") &&
        !readFileSync(envShCrash.jnAbs, "utf8").includes("SHADOW_DIRTY_POLLUTION"),
      shCrashErr,
    );

    // 4E.4 第 1 轮写了有错 .jn，第 2 轮诚实上报 report_issue -> 清理残留 .jn 并还原 .jni
    const envMidReport = createMiniWorktree("wt_path_e_midrep");
    const midRes = await runPackedModuleCodingLoop({
      repoRoot: join(tmpRoot, "tel_e4"),
      worktreePath: envMidReport.wtRoot,
      batchId: "B-20261201-e2e-e4",
      taskId: "T-20261201-e2e-e4",
      targetModule: envMidReport.targetModule,
      primary: { label: "prim-midrep", cli: "openai-chat", model: "m" },
      sessionFactory: (spec) =>
        makeScriptedSession(
          [
            () => ({ ok: true, rawReplyText: e0201Code, messagesSnapshot: [], latencyMs: 5 }),
            () => ({
              ok: true,
              rawReplyText: '```json report_issue\n{"kind":"CONTEXT_GAP","missing_or_conflict":"helper","detail":"missing helper decl"}\n```',
              messagesSnapshot: [],
              latencyMs: 5,
            }),
          ],
          [],
          spec.systemPrompt,
        ),
    });
    expect(
      "4E.4 第 2 轮 report_issue 后清理第 1 轮临时写入的 .jn 且还原 .jni",
      midRes.status === "REPORTED_ISSUE" &&
        midRes.reportIssue?.issue_kind === "CONTEXT_GAP" &&
        !existsSync(envMidReport.jnAbs) &&
        sha256File(envMidReport.jniAbs) === envMidReport.originalJniSha,
    );

    // 4E.5 R2 / H09：CLI 返回退出码 0 + is_error:true 错误信封时，主环首轮即以 FAILED_TRANSPORT 停止，零空转、零伪造 assistant 回复、保留费用记账
    const envCliErr = createMiniWorktree("wt_path_e_clierr");
    const telCliErr = join(tmpRoot, "tel_e5");
    const fakeErrCliScript = writeRel(
      tmpRoot,
      "fake_cli_is_error.mjs",
      [
        "process.stdout.write(JSON.stringify({",
        '  type: "result",',
        '  subtype: "error_during_execution",',
        "  is_error: true,",
        '  session_id: "err-sid-do-not-resume",',
        "  total_cost_usd: 0.003,",
        '  result: "API Error: 529 Overloaded (Bearer sk-secret-in-cli-err-1234)",',
        "}));",
      ].join("\n") + "\n",
    );
    let cliCalls = 0;
    const cliErrTracker = new BatchCostTracker(1.0);
    const cliErrRes = await runPackedModuleCodingLoop({
      repoRoot: telCliErr,
      worktreePath: envCliErr.wtRoot,
      batchId: "B-20261201-e2e-e5",
      taskId: "T-20261201-e2e-e5",
      targetModule: envCliErr.targetModule,
      costTracker: cliErrTracker,
      primary: {
        label: "prim-cli-err",
        cli: "claude",
        model: "haiku-4.5-low",
        prefixTier: "syntax_card",
        maxCompileHealRounds: 3,
      },
      sessionFactory: (spec) =>
        createCliChatSession({
          cli: "claude",
          model: spec.model,
          systemPrompt: spec.systemPrompt,
          repoRoot: telCliErr,
          worktreePath: envCliErr.wtRoot,
          costTracker: spec.costTracker,
          queue: spec.queue,
          cliBinOverride: process.execPath,
          cliArgsPrefix: [fakeErrCliScript],
          spawnCli: async (req) => {
            cliCalls += 1;
            const r = spawnSync(req.bin, req.args, { cwd: req.cwd, env: req.env, encoding: "utf8", windowsHide: true });
            return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
          },
        }),
    });
    const convFile = join(stdRunDir(telCliErr, "B-20261201-e2e-e5", "T-20261201-e2e-e5"), "conversations/prim-cli-err.json");
    const convMsgs = JSON.parse(readFileSync(convFile, "utf8")) as ChatMessage[];
    const cliErrAttempts = readTaskAttempts(telCliErr, "B-20261201-e2e-e5", "T-20261201-e2e-e5");
    expect(
      "4E.5 R2 CLI is_error:true 信封首轮即停 FAILED_TRANSPORT（cliCalls=1、compileHealUsed=0、无 assistant 污染、费用记账且密钥脱敏）",
      cliErrRes.status === "FAILED_TRANSPORT" &&
        cliCalls === 1 &&
        cliErrRes.compileHealUsed === 0 &&
        Math.abs(cliErrTracker.spentUsd - 0.003) < 1e-9 &&
        cliErrAttempts.length === 1 &&
        cliErrAttempts[0]!.reply_kind === "transport_error" &&
        !(cliErrAttempts[0]!.error ?? "").includes("sk-secret-in-cli-err-1234") &&
        convMsgs.every((m) => m.role !== "assistant") &&
        sha256File(envCliErr.jniAbs) === envCliErr.originalJniSha &&
        !existsSync(envCliErr.jnAbs),
      `status=${cliErrRes.status} cliCalls=${cliCalls} compileHeal=${cliErrRes.compileHealUsed} spent=${cliErrTracker.spentUsd} err=${cliErrRes.error ?? ""}`,
    );

    // 4E.6 返工/重试轮自动附带工作树已有 .jn 全文；首次盲写轮（无 extraPromptNotes）不泄露已有 .jn
    const envReworkCtx = createMiniWorktree("wt_path_e_rework_ctx");
    const prevJnMarker = "module std.mini\n\npub fn double_it(x: i64) -> i64 {\n  // PREV_IMPL_MARKER_4E6\n  return x + x\n}\n";
    writeFileSync(envReworkCtx.jnAbs, prevJnMarker, "utf8");

    const seenReworkPrompts: string[] = [];
    const reworkCtxRes = await runPackedModuleCodingLoop({
      repoRoot: join(tmpRoot, "tel_e6_rework"),
      worktreePath: envReworkCtx.wtRoot,
      batchId: "B-20261211-e2e-e6",
      taskId: "T-20261211-e2e-e6",
      targetModule: envReworkCtx.targetModule,
      extraPromptNotes: ["仅修改目标函数，其余函数保持不变"],
      primary: { label: "prim-rework-ctx", cli: "openai-chat", model: "m" },
      sessionFactory: (spec) =>
        makeScriptedSession(
          [
            (userPrompt) => {
              seenReworkPrompts.push(userPrompt);
              return { ok: true, rawReplyText: correctCode, messagesSnapshot: [], latencyMs: 5 };
            },
          ],
          [],
          spec.systemPrompt,
        ),
    });
    const seenBlindPrompts: string[] = [];
    writeFileSync(envReworkCtx.jnAbs, prevJnMarker, "utf8");
    const blindCtxRes = await runPackedModuleCodingLoop({
      repoRoot: join(tmpRoot, "tel_e6_blind"),
      worktreePath: envReworkCtx.wtRoot,
      batchId: "B-20261211-e2e-e6b",
      taskId: "T-20261211-e2e-e6b",
      targetModule: envReworkCtx.targetModule,
      primary: { label: "prim-blind-ctx", cli: "openai-chat", model: "m" },
      sessionFactory: (spec) =>
        makeScriptedSession(
          [
            (userPrompt) => {
              seenBlindPrompts.push(userPrompt);
              return { ok: true, rawReplyText: correctCode, messagesSnapshot: [], latencyMs: 5 };
            },
          ],
          [],
          spec.systemPrompt,
        ),
    });
    expect(
      "4E.6 返工轮提示词附带当前工作树已有 .jn 全文与返工要求，首次盲写轮不附带已有 .jn",
      reworkCtxRes.status === "PASSED" &&
        blindCtxRes.status === "PASSED" &&
        seenReworkPrompts.length === 1 &&
        seenReworkPrompts[0]!.includes("## 当前工作树已有实现") &&
        seenReworkPrompts[0]!.includes("PREV_IMPL_MARKER_4E6") &&
        seenReworkPrompts[0]!.includes("仅修改目标函数，其余函数保持不变") &&
        seenBlindPrompts.length === 1 &&
        !seenBlindPrompts[0]!.includes("PREV_IMPL_MARKER_4E6") &&
        !seenBlindPrompts[0]!.includes("## 当前工作树已有实现"),
      `reworkLen=${seenReworkPrompts.length} blindLen=${seenBlindPrompts.length}`,
    );
  });
}

try {
  await main();
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`\n总计：${passed} 通过，${failures.length} 失败。`);
if (failures.length > 0) {
  console.error("失败项：\n  - " + failures.join("\n  - "));
  process.exit(1);
}
