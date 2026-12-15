// ============================================================================
// fv/solver_proc —— Z3 自动探测、版本校验、增量 push/pop 会话与看门狗（FVM-2；§5.3）
//
// 核心防线：
//   1. 零入库五级探测：--z3-bin -> JENNY_SMT_BIN -> <repo>/.jenny-cache/tools/z3(.exe) -> ~/.local/bin/z3(.exe) -> PATH z3；
//   2. 启动前运行 `z3 --version` 校验 >= 4.12.0，缺失或过低失败关闭（退出码 2）并附安装提示；
//   3. 固定 `z3 -in -smt2` + :random-seed 0 + :timeout + :rlimit + 逐目标 (push 1)/(pop 1)；
//   4. Node 侧墙钟看门狗（perGoalMs + 2000ms）：超时立即 kill("SIGKILL") 并重启干净进程，
//      重发公共前导声明与路径约束后继续查询该函数剩余目标。
//
// 仅依赖 node:* 与 fv/{types,smt_emit}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { EmittedSmtScript } from "./smt_emit.ts";
import type { FvErrorCode, GoalStatus } from "./types.ts";

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_RLIMIT = 5_000_000;
export const WATCHDOG_GRACE_MS = 2_000;
export const MIN_Z3_MAJOR = 4;
export const MIN_Z3_MINOR = 12;

export type Z3ProbeResult =
  | {
      readonly ok: true;
      readonly binPath: string;
      readonly versionString: string;
      readonly major: number;
      readonly minor: number;
      readonly patch: number;
    }
  | {
      readonly ok: false;
      readonly code: FvErrorCode;
      readonly message: string;
      readonly binPath: string | null;
      readonly versionString: string | null;
    };

export interface SolverRunOptions {
  readonly z3Bin: string;
  readonly timeoutMs: number;
  readonly rlimit: number;
  /** 仅测试可覆盖看门狗宽限毫秒，默认 WATCHDOG_GRACE_MS (2000) */
  readonly watchdogGraceMs?: number;
}

export type RawSatStatus = "sat" | "unsat" | "unknown" | "timeout";

export interface RawSatQueryResult {
  readonly status: RawSatStatus;
  readonly elapsedMs: number;
  readonly rlimitUsed?: number;
  readonly reasonUnknown?: string;
}

export interface RawGoalSolveResult {
  readonly goalId: string;
  readonly status: GoalStatus;
  readonly elapsedMs: number;
  readonly rlimitUsed?: number;
  readonly reasonUnknown?: string;
  readonly rawModel?: string;
}

function defaultRepoRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "..", "..");
}

const INSTALL_HINT =
  "请安装 z3 >= 4.12.0 并确保位于 PATH、`JENNY_SMT_BIN` 或 `<repo>/.jenny-cache/tools/z3(.exe)`：\n" +
  "  - Linux/macOS：运行仓库脚本 `bash tools/setup_z3.sh` 或 `brew install z3` / `apt install z3`\n" +
  "  - Windows：`winget install Microsoft.Z3` 或通过 `--z3-bin <path>` 指定可执行文件。";

export function parseZ3Version(raw: string): { readonly major: number; readonly minor: number; readonly patch: number } | null {
  const m = /Z3 version (\d+)\.(\d+)\.(\d+)/.exec(raw);
  if (m === null) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
  };
}

export function isZ3VersionSupported(major: number, minor: number): boolean {
  return major > MIN_Z3_MAJOR || (major === MIN_Z3_MAJOR && minor >= MIN_Z3_MINOR);
}

/** 五级探测 Z3 并校验最低版本 >= 4.12.0（含 ~/.local/bin/z3，对齐 tools/setup_z3.sh） */
export function probeZ3(opts: { readonly z3Bin?: string; readonly repoRoot?: string } = {}): Z3ProbeResult {
  const root = opts.repoRoot ?? defaultRepoRoot();
  const exeName = process.platform === "win32" ? "z3.exe" : "z3";
  const cacheCandidate = join(root, ".jenny-cache", "tools", exeName);
  const homeLocalCandidate = join(homedir(), ".local", "bin", exeName);

  const candidates: { readonly path: string; readonly explicit: boolean }[] = [];
  if (opts.z3Bin !== undefined && opts.z3Bin.trim() !== "") {
    candidates.push({ path: opts.z3Bin.trim(), explicit: true });
  } else {
    const envBin = process.env.JENNY_SMT_BIN;
    if (envBin !== undefined && envBin.trim() !== "") {
      candidates.push({ path: envBin.trim(), explicit: false });
    }
    if (existsSync(cacheCandidate)) {
      candidates.push({ path: cacheCandidate, explicit: false });
    }
    if (existsSync(homeLocalCandidate)) {
      candidates.push({ path: homeLocalCandidate, explicit: false });
    }
    candidates.push({ path: exeName, explicit: false });
  }

  let versionTooOld: { readonly binPath: string; readonly versionString: string } | null = null;

  for (const cand of candidates) {
    const r = spawnSync(cand.path, ["--version"], { encoding: "utf8", timeout: 5000 });
    if (r.error !== undefined || r.status !== 0) {
      if (cand.explicit) {
        return {
          ok: false,
          code: "FV_SOLVER_MISSING",
          message: `指定的 --z3-bin 不可执行：\`${cand.path}\`。${INSTALL_HINT}`,
          binPath: cand.path,
          versionString: null,
        };
      }
      continue;
    }
    const verLine = (r.stdout ?? "").trim().split(/\r?\n/)[0] ?? "";
    const parsed = parseZ3Version(verLine);
    if (parsed === null) {
      if (cand.explicit) {
        return {
          ok: false,
          code: "FV_SOLVER_ERROR",
          message: `无法解析 Z3 版本输出（\`${cand.path} --version\` 返回：${verLine}）。`,
          binPath: cand.path,
          versionString: verLine || null,
        };
      }
      continue;
    }
    if (!isZ3VersionSupported(parsed.major, parsed.minor)) {
      versionTooOld = { binPath: cand.path, versionString: verLine };
      if (cand.explicit) break;
      continue;
    }
    return {
      ok: true,
      binPath: cand.path,
      versionString: verLine,
      major: parsed.major,
      minor: parsed.minor,
      patch: parsed.patch,
    };
  }

  if (versionTooOld !== null) {
    return {
      ok: false,
      code: "FV_SOLVER_VERSION_TOO_OLD",
      message: `检测到 Z3 版本过低（${versionTooOld.versionString}，要求 >= ${MIN_Z3_MAJOR}.${MIN_Z3_MINOR}.0）。${INSTALL_HINT}`,
      binPath: versionTooOld.binPath,
      versionString: versionTooOld.versionString,
    };
  }

  return {
    ok: false,
    code: "FV_SOLVER_MISSING",
    message: `未找到可用的 Z3 求解器。${INSTALL_HINT}`,
    binPath: null,
    versionString: null,
  };
}

// ============================================================================
// 长驻增量 Z3 会话（带同步标记与墙钟看门狗）
// ============================================================================

const END_MARKER = "__JN_FV_END__";

export class Z3IncrementalSession {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuf = "";
  private stderrBuf = "";
  private alive = false;
  private lastCumulativeRlimit = 0;
  private pendingResolve: ((lines: readonly string[]) => void) | null = null;
  private pendingReject: ((err: Error) => void) | null = null;
  private readonly binPath: string;
  private readonly timeoutMs: number;
  private readonly rlimit: number;
  private readonly watchdogMs: number;
  private readonly preambleLines: readonly string[];

  constructor(opts: SolverRunOptions, preambleLines: readonly string[]) {
    this.binPath = opts.z3Bin;
    this.timeoutMs = opts.timeoutMs;
    this.rlimit = opts.rlimit;
    this.watchdogMs = opts.timeoutMs + (opts.watchdogGraceMs ?? WATCHDOG_GRACE_MS);
    this.preambleLines = preambleLines;
  }

  async ensureStarted(): Promise<void> {
    if (this.alive && this.proc !== null) return;
    this.kill();

    const proc = spawn(this.binPath, ["-in", "-smt2"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = proc;
    this.stdoutBuf = "";
    this.stderrBuf = "";
    this.alive = true;
    this.lastCumulativeRlimit = 0;

    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");

    proc.stdout.on("data", (chunk: string) => {
      if (this.proc !== proc) return;
      this.stdoutBuf += chunk;
      this.tryFlushMarker();
    });

    proc.stderr.on("data", (chunk: string) => {
      if (this.proc !== proc) return;
      this.stderrBuf += chunk;
    });

    proc.on("error", (err: Error) => {
      if (this.proc !== proc) return;
      this.alive = false;
      const rej = this.pendingReject;
      this.pendingResolve = null;
      this.pendingReject = null;
      if (rej !== null) rej(err);
    });

    proc.on("exit", (code, signal) => {
      if (this.proc !== proc) return;
      this.alive = false;
      const rej = this.pendingReject;
      this.pendingResolve = null;
      this.pendingReject = null;
      if (rej !== null) {
        rej(new Error(`Z3 进程异常退出（code=${String(code)}, signal=${String(signal)}, stderr=${this.stderrBuf.trim()}）`));
      }
    });

    // 发送公共前导声明与确定性选项（含重启后重发）
    const initCmds = [
      ...this.preambleLines,
      "(set-option :random-seed 0)",
      `(set-option :timeout ${Math.max(1, Math.floor(this.timeoutMs))})`,
      `(set-option :rlimit ${Math.max(1, Math.floor(this.rlimit))})`,
    ];
    await this.sendAndWait(initCmds, this.watchdogMs);
  }

  private tryFlushMarker(): void {
    if (this.pendingResolve === null) return;
    const lines = this.stdoutBuf.split(/\r?\n/);
    const idx = lines.findIndex((l) => {
      const t = l.trim();
      return t === `"${END_MARKER}"` || t === END_MARKER;
    });
    if (idx < 0) return;
    const resultLines = lines.slice(0, idx);
    this.stdoutBuf = lines.slice(idx + 1).join("\n");
    const res = this.pendingResolve;
    this.pendingResolve = null;
    this.pendingReject = null;
    res(resultLines);
  }

  private sendAndWait(commands: readonly string[], timeoutMs: number): Promise<readonly string[]> {
    return new Promise((resolveFn, rejectFn) => {
      if (!this.alive || this.proc === null) {
        rejectFn(new Error("Z3 会话未处于活跃状态"));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.pendingResolve = null;
        this.pendingReject = null;
        this.kill();
        rejectFn(new Error("__WATCHDOG_TIMEOUT__"));
      }, timeoutMs);

      this.pendingResolve = (lines) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolveFn(lines);
      };
      this.pendingReject = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rejectFn(err);
      };

      const payload = `${commands.join("\n")}\n(echo "${END_MARKER}")\n`;
      this.proc.stdin.write(payload, "utf8");
      this.tryFlushMarker();
    });
  }

  async queryGoal(goalId: string, assertionLine: string): Promise<RawGoalSolveResult> {
    const t0 = Date.now();
    try {
      await this.ensureStarted();
      const lines = await this.sendAndWait(
        ["(push 1)", assertionLine, "(check-sat)", "(get-info :rlimit)"],
        this.watchdogMs,
      );
      const nonEmpty = lines.map((l) => l.trim()).filter((l) => l.length > 0);
      const verdictLine = nonEmpty[0] ?? "unknown";
      const rlimitLine = nonEmpty.find((l) => l.startsWith("(:rlimit"));
      let rlimitUsed: number | undefined;
      if (rlimitLine !== undefined) {
        const m = /\(:rlimit\s+(\d+)\)/.exec(rlimitLine);
        if (m !== null) {
          const cur = Number(m[1]);
          rlimitUsed = Math.max(0, cur - this.lastCumulativeRlimit);
          this.lastCumulativeRlimit = cur;
        }
      }

      if (verdictLine === "unsat") {
        await this.sendAndWait(["(pop 1)"], this.watchdogMs);
        return {
          goalId,
          status: "verified",
          elapsedMs: Date.now() - t0,
          ...(rlimitUsed !== undefined ? { rlimitUsed } : {}),
        };
      }

      if (verdictLine === "sat") {
        const modelLines = await this.sendAndWait(["(get-model)", "(pop 1)"], this.watchdogMs);
        return {
          goalId,
          status: "falsified",
          elapsedMs: Date.now() - t0,
          ...(rlimitUsed !== undefined ? { rlimitUsed } : {}),
          rawModel: modelLines.join("\n"),
        };
      }

      // unknown 或其他错误输出（失败关闭，绝不判 verified）
      const reasonLines = await this.sendAndWait(["(get-info :reason-unknown)", "(pop 1)"], this.watchdogMs);
      const reasonText = reasonLines.join(" ").trim();
      const isTimeout = reasonText.toLowerCase().includes("timeout");
      return {
        goalId,
        status: isTimeout ? "timeout" : "unknown",
        elapsedMs: Date.now() - t0,
        ...(rlimitUsed !== undefined ? { rlimitUsed } : {}),
        reasonUnknown: reasonText || verdictLine,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.kill();
      if (msg === "__WATCHDOG_TIMEOUT__") {
        return {
          goalId,
          status: "timeout",
          elapsedMs: Date.now() - t0,
          reasonUnknown: `watchdog timeout after ${this.watchdogMs}ms`,
        };
      }
      return {
        goalId,
        status: "unknown",
        elapsedMs: Date.now() - t0,
        reasonUnknown: msg,
      };
    }
  }

  /** 增量栈单步可满足性查询（供 FVM-5 空洞检测复用当前会话，sat 不调用 get-model） */
  async querySat(assertionLine: string): Promise<RawSatQueryResult> {
    const t0 = Date.now();
    try {
      await this.ensureStarted();
      const lines = await this.sendAndWait(
        ["(push 1)", assertionLine, "(check-sat)", "(get-info :rlimit)"],
        this.watchdogMs,
      );
      const nonEmpty = lines.map((l) => l.trim()).filter((l) => l.length > 0);
      const verdictLine = nonEmpty[0] ?? "unknown";
      const rlimitLine = nonEmpty.find((l) => l.startsWith("(:rlimit"));
      let rlimitUsed: number | undefined;
      if (rlimitLine !== undefined) {
        const m = /\(:rlimit\s+(\d+)\)/.exec(rlimitLine);
        if (m !== null) {
          const cur = Number(m[1]);
          rlimitUsed = Math.max(0, cur - this.lastCumulativeRlimit);
          this.lastCumulativeRlimit = cur;
        }
      }

      if (verdictLine === "sat" || verdictLine === "unsat") {
        await this.sendAndWait(["(pop 1)"], this.watchdogMs);
        return {
          status: verdictLine,
          elapsedMs: Date.now() - t0,
          ...(rlimitUsed !== undefined ? { rlimitUsed } : {}),
        };
      }

      const reasonLines = await this.sendAndWait(["(get-info :reason-unknown)", "(pop 1)"], this.watchdogMs);
      const reasonText = reasonLines.join(" ").trim();
      const isTimeout = reasonText.toLowerCase().includes("timeout");
      return {
        status: isTimeout ? "timeout" : "unknown",
        elapsedMs: Date.now() - t0,
        ...(rlimitUsed !== undefined ? { rlimitUsed } : {}),
        reasonUnknown: reasonText || verdictLine,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.kill();
      if (msg === "__WATCHDOG_TIMEOUT__") {
        return {
          status: "timeout",
          elapsedMs: Date.now() - t0,
          reasonUnknown: `watchdog timeout after ${this.watchdogMs}ms`,
        };
      }
      return {
        status: "unknown",
        elapsedMs: Date.now() - t0,
        reasonUnknown: msg,
      };
    }
  }

  kill(): void {
    const p = this.proc;
    this.proc = null;
    this.alive = false;
    this.pendingResolve = null;
    this.pendingReject = null;
    if (p !== null && !p.killed) {
      try {
        p.kill("SIGKILL");
      } catch {
        // 忽略已退出进程清理异常
      }
    }
  }

  close(): void {
    if (this.alive && this.proc !== null) {
      try {
        this.proc.stdin.write("(exit)\n");
        this.proc.stdin.end();
      } catch {
        // ignore
      }
    }
    this.kill();
  }
}

/** 对单个函数的所有目标运行增量 Z3 求解（超时/崩坏自动重启并重发公共前导继续后续目标） */
export async function solveEmittedScript(
  script: EmittedSmtScript,
  opts: SolverRunOptions,
): Promise<readonly RawGoalSolveResult[]> {
  if (script.goals.length === 0) return [];
  const session = new Z3IncrementalSession(opts, script.preambleLines);
  const results: RawGoalSolveResult[] = [];
  try {
    for (const g of script.goals) {
      const res = await session.queryGoal(g.goal.id, g.assertionLine);
      results.push(res);
    }
  } finally {
    session.close();
  }
  return results;
}
