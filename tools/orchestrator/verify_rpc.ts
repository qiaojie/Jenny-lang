// ============================================================================
// verify_rpc —— 主控进程内嵌临时 Verify RPC 服务端与薄客户端（T-20261206-orch-verify-and-cache）
//
// 为什么不用工作区缓存文件而用父进程 RPC：
//   · 同 UID 下 Agent 对工作区文件有写权限，磁盘缓存文件存在被误改或伪造的风险；
//   · 编排器在 IMPLEMENTING 期间本身常驻内存，在 127.0.0.1 临时端口启一个带随机 256-bit Bearer Token 的
//     HTTP 端点（经环境变量注入子进程、会话结束即销毁），由主控进程亲自抢重型门禁锁并跑 preflight + regress，
//     通过后直接入账主控状态，100% 不可伪造。
// ============================================================================

import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";

export const VERIFY_URL_ENV = "JENNY_ORCH_VERIFY_URL";
export const VERIFY_TOKEN_ENV = "JENNY_ORCH_VERIFY_TOKEN";

export interface VerifyRequest {
  readonly fullPreflight: boolean;
  /** 供处理器在写回主控状态前检查当前会话是否已关闭（已关闭须丢弃结果，防止孤儿 verify 污染下一阶段状态） */
  readonly isClosed: () => boolean;
}

export interface VerifyResponse {
  readonly ok: boolean;
  readonly outcome: "pass" | "fail" | "impact2" | "dirty";
  readonly exitCode: number;
  readonly output: string;
}

export interface VerifyServer {
  readonly url: string;
  readonly token: string;
  readonly env: Record<string, string>;
  isClosed(): boolean;
  /** 标记关闭、停止接收新请求并等待在途处理器执行完毕后再返回（不留孤儿 verify 跨阶段改写状态） */
  close(): Promise<void>;
}

function tokenMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    Connection: "close",
  });
  res.end(payload);
}

/**
 * 启动仅监听 127.0.0.1 随机端口的会话级临时 Verify RPC 服务。
 * 同一会话内强制单飞（并发请求返回 409），关闭默认 5 分钟 requestTimeout（重型回归可跑 5～10 分钟）。
 */
export async function startVerifyServer(
  handler: (req: VerifyRequest) => Promise<VerifyResponse>,
): Promise<VerifyServer> {
  const token = randomBytes(32).toString("hex");
  let busy = false;
  let closed = false;
  let inFlight: Promise<void> | null = null;

  const isClosed = (): boolean => closed;

  const server = http.createServer((req, res) => {
    const method = req.method ?? "";
    const path = (req.url ?? "").split("?")[0];
    if (method !== "POST" || path !== "/verify") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    const auth = req.headers.authorization ?? "";
    const prefix = "Bearer ";
    if (!auth.startsWith(prefix) || !tokenMatches(auth.slice(prefix.length), token)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    if (closed) {
      sendJson(res, 503, {
        ok: false,
        outcome: "fail",
        exitCode: 1,
        output: "verify：本次实施会话已关闭，拒绝新请求。",
      } satisfies VerifyResponse);
      return;
    }
    if (busy) {
      sendJson(res, 409, {
        ok: false,
        outcome: "fail",
        exitCode: 1,
        output: "verify：上一次 verify 仍在执行中，请等待其返回后再调用。",
      } satisfies VerifyResponse);
      return;
    }
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      if (raw.length < 65536) raw += chunk;
    });
    req.on("end", () => {
      if (closed) {
        sendJson(res, 503, {
          ok: false,
          outcome: "fail",
          exitCode: 1,
          output: "verify：本次实施会话已关闭，拒绝新请求。",
        } satisfies VerifyResponse);
        return;
      }
      if (busy) {
        sendJson(res, 409, {
          ok: false,
          outcome: "fail",
          exitCode: 1,
          output: "verify：上一次 verify 仍在执行中，请等待其返回后再调用。",
        } satisfies VerifyResponse);
        return;
      }
      let fullPreflight = false;
      if (raw.trim() !== "") {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          fullPreflight = parsed["fullPreflight"] === true;
        } catch {
          sendJson(res, 400, { ok: false, outcome: "fail", exitCode: 1, output: "verify：请求体 JSON 非法" } satisfies VerifyResponse);
          return;
        }
      }
      busy = true;
      const run = handler({ fullPreflight, isClosed })
        .then((result) => {
          if (!res.writableEnded) sendJson(res, 200, result);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (!res.writableEnded) {
            sendJson(res, 500, {
              ok: false,
              outcome: "fail",
              exitCode: 1,
              output: "verify：主控执行异常：" + msg,
            } satisfies VerifyResponse);
          }
        })
        .finally(() => {
          busy = false;
          if (inFlight === run) inFlight = null;
        });
      inFlight = run;
    });
  });

  // 回归 + impact_scan + formal_check 可能持续数分钟，禁用默认 5 分钟 requestTimeout
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;
  server.keepAliveTimeout = 0;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    server.close();
    throw new Error("verify_rpc：无法获取监听端口");
  }
  const url = `http://127.0.0.1:${addr.port}/verify`;
  return {
    url,
    token,
    env: { [VERIFY_URL_ENV]: url, [VERIFY_TOKEN_ENV]: token },
    isClosed,
    async close(): Promise<void> {
      closed = true;
      // 先停止接收新连接；等待在途 handler 结束后再关连接，确保不留孤儿 verify 跨阶段写状态
      const closing = new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      if (inFlight !== null) {
        try { await inFlight; } catch { /* 已在 run 内部捕获 */ }
      }
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
      await closing;
    },
  };
}

export interface VerifyClientOpts {
  readonly env?: NodeJS.ProcessEnv;
  readonly fullPreflight?: boolean;
}

export interface VerifyClientResult {
  readonly exitCode: number;
  readonly output: string;
}

/** 薄客户端：将 `node tools/orchestrator.ts verify` 转发给父进程编排器 */
export async function runVerifyClient(opts: VerifyClientOpts = {}): Promise<VerifyClientResult> {
  const env = opts.env ?? process.env;
  const url = env[VERIFY_URL_ENV];
  const token = env[VERIFY_TOKEN_ENV];
  if (url === undefined || url === "" || token === undefined || token === "") {
    return {
      exitCode: 1,
      output: [
        "verify：当前不在编排器 IMPLEMENTING 会话内（未设置 " + VERIFY_URL_ENV + " / " + VERIFY_TOKEN_ENV + "）。",
        "如需在会话外手动自检，请直接运行：",
        "  node tools/preflight.ts --task <TaskID> --base <baseRef>",
        "  cd compiler && node tools/regress.ts && node tools/regress.ts --catalog",
      ].join("\n"),
    };
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { exitCode: 1, output: "verify：环境变量 " + VERIFY_URL_ENV + " 不是合法 URL" };
  }
  const body = JSON.stringify({ fullPreflight: opts.fullPreflight === true });

  return new Promise<VerifyClientResult>((resolve) => {
    const req = http.request({
      hostname: parsedUrl.hostname,
      port: Number(parsedUrl.port),
      path: parsedUrl.pathname,
      method: "POST",
      timeout: 0,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => { data += c; });
      res.on("end", () => {
        try {
          const j = JSON.parse(data) as Partial<VerifyResponse>;
          if (typeof j.exitCode === "number" && typeof j.output === "string") {
            resolve({ exitCode: j.exitCode, output: j.output });
            return;
          }
        } catch { /* 非 JSON 落下面兜底 */ }
        resolve({
          exitCode: 1,
          output: "verify：主控返回异常状态 " + String(res.statusCode ?? 0) + (data.trim() === "" ? "" : "：" + data.trim()),
        });
      });
    });
    req.on("error", (err) => {
      resolve({ exitCode: 1, output: "verify：连接主控失败：" + err.message });
    });
    req.write(body);
    req.end();
  });
}
