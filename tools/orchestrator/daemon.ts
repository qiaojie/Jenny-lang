// ============================================================================
// daemon —— 默认后台运行、心跳文件、异常兜底报警与外部看门狗 watch（V1.1，设计附录 C.1）
//
//   · .orchestrator/runtime/<batch-id>.json：原子写运行态心跳（pid / task_id / stage / heartbeat_at / status / alert_key）
//   · spawnBackground：以 detached: true + --fg 拉起后台进程，日志落盘 .orchestrator/logs/<batch-id>/daemon.log
//   · startRuntimeTracker：60 秒 .unref() 心跳定时器 + 崩溃信号兜底（最长等 3 秒发 🔴 飞书告警）
//   · runWatchdog：巡检 .orchestrator/runtime/*.json，按 batch_id:pid:kind 去重发 🔴 看门狗卡（健康 0，异常 2）
// ============================================================================

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { renderWatchdogCard } from "./notifier_lark.ts";
import { loadBatch, orchDir, pidAlive } from "./store.ts";
import type { Notifier } from "./types.ts";

export type RuntimeStatus = "running" | "stopped" | "crashed";

export interface RuntimeRecord {
  pid: number;
  batch_id: string;
  task_id: string | null;
  stage: string | null;
  started_at: string;
  heartbeat_at: string;
  log_path: string;
  status: RuntimeStatus;
  error?: string;
  alert_key?: string;
  alert_sent_at?: string;
}

export function runtimeDir(root: string): string {
  return join(orchDir(root), "runtime");
}

export function runtimePath(root: string, batchId: string): string {
  return join(runtimeDir(root), batchId + ".json");
}

export function daemonLogRel(batchId: string): string {
  return ".orchestrator/logs/" + batchId + "/daemon.log";
}

export function daemonLogPath(root: string, batchId: string): string {
  return join(root, daemonLogRel(batchId));
}

function atomicWrite(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + ".tmp." + process.pid;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function readRuntime(root: string, batchId: string): RuntimeRecord | null {
  const p = runtimePath(root, batchId);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as RuntimeRecord;
  } catch {
    return null;
  }
}

export function writeRuntime(root: string, rec: RuntimeRecord): void {
  atomicWrite(runtimePath(root, rec.batch_id), JSON.stringify(rec, null, 2) + "\n");
}

export function listRuntimes(root: string): RuntimeRecord[] {
  const dir = runtimeDir(root);
  if (!existsSync(dir)) return [];
  const out: RuntimeRecord[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith(".json")) continue;
    try {
      out.push(JSON.parse(readFileSync(join(dir, f), "utf8")) as RuntimeRecord);
    } catch { /* 跳过损坏文件 */ }
  }
  return out;
}

/** 检查同批次是否已有存活中的运行态进程（防双开） */
export function isBatchRunning(root: string, batchId: string, pidCheck: (pid: number) => boolean = pidAlive): RuntimeRecord | null {
  const rec = readRuntime(root, batchId);
  if (rec === null || rec.status !== "running") return null;
  return pidCheck(rec.pid) ? rec : null;
}

// ---------------------------------------------------------------------------
// 后台拉起
// ---------------------------------------------------------------------------

export interface SpawnDaemonOpts {
  entryPath: string;
  cwd: string;
  root: string;
  batchId: string;
  argv: readonly string[];
  logPath: string;
}

export function spawnBackground(opts: SpawnDaemonOpts): { pid: number } {
  const absLog = opts.logPath.startsWith("/") ? opts.logPath : join(opts.root, opts.logPath);
  mkdirSync(dirname(absLog), { recursive: true });
  const fd = openSync(absLog, "a");
  try {
    const child = spawn(process.execPath, [opts.entryPath, ...opts.argv], {
      cwd: opts.cwd,
      detached: true,
      stdio: ["ignore", fd, fd],
    });
    child.unref();
    if (child.pid === undefined) throw new Error("后台进程拉起失败：未获得 PID");
    return { pid: child.pid };
  } finally {
    closeSync(fd);
  }
}

// ---------------------------------------------------------------------------
// 心跳追踪与异常兜底
// ---------------------------------------------------------------------------

export interface RuntimeTracker {
  update(taskId: string | null, stage: string | null): void;
  stop(): void;
  markCrashed(error: string, alertKey?: string): void;
  installCrashHandlers(o: { notifier: Notifier; agentId: string; exit?: (code: number) => void }): void;
}

export function startRuntimeTracker(o: {
  root: string;
  batchId: string;
  logPath: string;
  heartbeatIntervalMs?: number;
  now?: () => Date;
}): RuntimeTracker {
  const nowFn = o.now ?? ((): Date => new Date());
  const started = nowFn().toISOString();
  const rec: RuntimeRecord = {
    pid: process.pid,
    batch_id: o.batchId,
    task_id: null,
    stage: "STARTING",
    started_at: started,
    heartbeat_at: started,
    log_path: o.logPath,
    status: "running",
  };
  writeRuntime(o.root, rec);
  const timer = setInterval(() => {
    if (rec.status !== "running") return;
    rec.heartbeat_at = nowFn().toISOString();
    writeRuntime(o.root, rec);
  }, Math.max(10, o.heartbeatIntervalMs ?? 60_000));
  timer.unref();

  let cleanupSignals: (() => void) | null = null;
  let crashing = false;

  const tracker: RuntimeTracker = {
    update(taskId, stage) {
      rec.task_id = taskId;
      rec.stage = stage;
      rec.heartbeat_at = nowFn().toISOString();
      if (rec.status === "running") writeRuntime(o.root, rec);
    },
    stop() {
      clearInterval(timer);
      if (cleanupSignals !== null) { cleanupSignals(); cleanupSignals = null; }
      if (rec.status === "running") {
        rec.status = "stopped";
        rec.heartbeat_at = nowFn().toISOString();
        writeRuntime(o.root, rec);
      }
    },
    markCrashed(error, alertKey) {
      clearInterval(timer);
      rec.status = "crashed";
      rec.error = error;
      rec.heartbeat_at = nowFn().toISOString();
      if (alertKey !== undefined) {
        rec.alert_key = alertKey;
        rec.alert_sent_at = rec.heartbeat_at;
      }
      writeRuntime(o.root, rec);
    },
    installCrashHandlers(h) {
      const handle = (kind: string, err: unknown): void => {
        if (crashing) return;
        crashing = true;
        const msg = kind + "：" + (err instanceof Error ? (err.stack ?? err.message).slice(0, 500) : String(err).slice(0, 500));
        const alertKey = rec.batch_id + ":" + rec.pid + ":crashed";
        tracker.markCrashed(msg);
        const card = renderWatchdogCard({
          batchId: rec.batch_id,
          kindLabel: "进程异常终止",
          detail: msg,
          taskId: rec.task_id,
          stage: rec.stage,
          pid: rec.pid,
          logPath: rec.log_path,
        });
        const sendP = h.notifier.send({ agentId: h.agentId, kind: "watchdog", taskId: rec.task_id ?? rec.batch_id, payload: card })
          .then((r) => { if (r.ok) { rec.alert_key = alertKey; rec.alert_sent_at = nowFn().toISOString(); writeRuntime(o.root, rec); } })
          .catch(() => undefined);
        const timeoutP = new Promise<void>((resolve) => { const t = setTimeout(resolve, 3000); t.unref(); });
        void Promise.race([sendP, timeoutP]).finally(() => {
          (h.exit ?? ((c: number) => process.exit(c)))(1);
        });
      };
      const onUncaught = (e: Error): void => handle("uncaughtException", e);
      const onRejection = (r: unknown): void => handle("unhandledRejection", r);
      const onSigTerm = (): void => handle("SIGTERM", "收到 SIGTERM 信号");
      const onSigInt = (): void => handle("SIGINT", "收到 SIGINT 信号");
      process.on("uncaughtException", onUncaught);
      process.on("unhandledRejection", onRejection);
      process.on("SIGTERM", onSigTerm);
      process.on("SIGINT", onSigInt);
      cleanupSignals = () => {
        process.off("uncaughtException", onUncaught);
        process.off("unhandledRejection", onRejection);
        process.off("SIGTERM", onSigTerm);
        process.off("SIGINT", onSigInt);
      };
    },
  };
  return tracker;
}

// ---------------------------------------------------------------------------
// 外部看门狗 watch
// ---------------------------------------------------------------------------

export type AnomalyKind = "dead_pid" | "stale_heartbeat" | "crashed";

export interface WatchdogAnomaly {
  batchId: string;
  pid: number;
  kind: AnomalyKind;
  detail: string;
  alertSent: boolean;
  deduped: boolean;
}

export interface WatchdogResult {
  checked: number;
  anomalies: WatchdogAnomaly[];
  exitCode: 0 | 2;
  summary: string;
}

const ANOMALY_LABEL: Readonly<Record<AnomalyKind, string>> = {
  dead_pid: "进程异常退出",
  stale_heartbeat: "心跳停滞",
  crashed: "进程崩溃",
};

export async function runWatchdog(o: {
  root: string;
  staleSec?: number;
  now?: () => Date;
  notifier: Notifier;
  agentId?: string;
  pidCheck?: (pid: number) => boolean;
  log?: (s: string) => void;
}): Promise<WatchdogResult> {
  const staleSec = o.staleSec ?? 900;
  const nowDate = (o.now ?? ((): Date => new Date()))();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const checkPid = o.pidCheck ?? pidAlive;
  const recs = listRuntimes(o.root);
  const anomalies: WatchdogAnomaly[] = [];
  const lines: string[] = [];

  for (const rec of recs) {
    if (rec.status === "stopped") continue;
    let kind: AnomalyKind | null = null;
    let detail = "";
    if (rec.status === "crashed") {
      kind = "crashed";
      detail = "进程发生未捕获异常或信号中断：" + (rec.error ?? "（无错误详情）");
    } else if (rec.status === "running") {
      if (!checkPid(rec.pid)) {
        kind = "dead_pid";
        detail = "运行态标记为 running，但 PID " + rec.pid + " 已不在（可能 OOM 或被外部杀死）";
      } else {
        const hbMs = Date.parse(rec.heartbeat_at);
        if (Number.isNaN(hbMs)) {
          kind = "stale_heartbeat";
          detail = "心跳时间戳无效（无法解析：" + JSON.stringify(rec.heartbeat_at) + "）";
        } else {
          const ageMs = nowMs - hbMs;
          if (ageMs > staleSec * 1000) {
            const mins = Math.round(ageMs / 60000);
            kind = "stale_heartbeat";
            detail = "心跳停滞 " + mins + " 分钟（阈值 " + Math.round(staleSec / 60) + " 分钟，上次心跳 " + rec.heartbeat_at + "）";
          }
        }
      }
    }
    if (kind === null) continue;
    const alertKey = rec.batch_id + ":" + rec.pid + ":" + kind;
    const alreadySent = rec.alert_key === alertKey;
    let alertSent = false;
    if (!alreadySent) {
      let agentId = o.agentId ?? "agy-code";
      const loaded = loadBatch(o.root, rec.batch_id);
      if (o.agentId === undefined && loaded.spec !== undefined) agentId = loaded.spec.defaults.impl_agent_id;
      const card = renderWatchdogCard({
        batchId: rec.batch_id,
        kindLabel: ANOMALY_LABEL[kind],
        detail,
        taskId: rec.task_id,
        stage: rec.stage,
        pid: rec.pid,
        logPath: rec.log_path,
      });
      const r = await o.notifier.send({ agentId, kind: "watchdog", taskId: rec.task_id ?? rec.batch_id, payload: card });
      if (r.ok) {
        alertSent = true;
        rec.alert_key = alertKey;
        rec.alert_sent_at = nowIso;
        writeRuntime(o.root, rec);
      } else {
        o.log?.("看门狗飞书告警发送失败（" + rec.batch_id + "）：" + (r.error ?? "未知"));
      }
    }
    anomalies.push({ batchId: rec.batch_id, pid: rec.pid, kind, detail, alertSent, deduped: alreadySent });
    lines.push("- [异常] " + rec.batch_id + "（PID " + rec.pid + " · " + ANOMALY_LABEL[kind] + "）：" + detail + (alreadySent ? "（已告警，去重跳过）" : alertSent ? "（已发送 🔴 飞书告警）" : "（告警未送达）"));
  }

  const exitCode: 0 | 2 = anomalies.length === 0 ? 0 : 2;
  const summary = anomalies.length === 0
    ? "看门狗巡检完成：检查 " + recs.length + " 个运行态记录，全部健康。"
    : "看门狗巡检发现 " + anomalies.length + " 处异常（共检查 " + recs.length + " 个运行态记录）：\n" + lines.join("\n");
  return { checked: recs.length, anomalies, exitCode, summary };
}
