// ============================================================================
// store —— 运行态缓存、排他锁、批次清单读取与校验、断点重建、fuzz 种子分配（设计 §2.3、§4.2、§6.1、附录 A.3 #1）
//
//   .orchestrator/state/<batch-id>.json   实时状态缓存：写 .tmp 后 renameSync 原子落盘；丢失后可由 git + 交接单重建
//   .orchestrator/locks/<task-id>.lock    排他锁（PID、时间、批次、分支）
//   .orchestrator/state/fuzz_seeds_local.json   本机已分配的 fuzz 种子（防未合入重试撞号）
// ============================================================================

import { closeSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "../preflight.ts";
import { isImplCommit, sectionsOf } from "../tickets.ts";
import { checkHandoffFile } from "../lib/handoff_check.ts";
import { validateBlueprintFile } from "./context_packer.ts";
import { batchSeedRange } from "./seed_range.ts";
import {
  AGENT_RECEIPT_SCHEMA, TASK_STATES, effectiveBlueprintMode, effectiveDefaults, isPreflightFormalSummary, isPreflightImpactSummary, isPreflightRegressSummary, newTaskState, validateBatchSpec,
  type AgentCli, type BatchSpec, type BatchState, type GateType, type TaskRunState, type TaskState, type TimeoutControlAction,
} from "./types.ts";

export const FUZZ_SEEDS_REL = "docs/tests/fuzz_seeds.json";

export function orchDir(root: string): string {
  return join(root, ".orchestrator");
}

export function batchDir(root: string, batchId: string): string {
  return join(root, "docs", "orchestrator", "batches", batchId);
}

export function batchDirRel(batchId: string): string {
  return "docs/orchestrator/batches/" + batchId;
}

function atomicWrite(path: string, text: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  const tmp = path + ".tmp";
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

// ---------------------------------------------------------------------------
// 状态缓存
// ---------------------------------------------------------------------------

export class Store {
  readonly root: string;
  readonly batchId: string;
  constructor(root: string, batchId: string) {
    this.root = root;
    this.batchId = batchId;
  }
  get statePath(): string {
    return join(orchDir(this.root), "state", this.batchId + ".json");
  }
  load(): BatchState | null {
    if (!existsSync(this.statePath)) return null;
    try {
      const s = JSON.parse(readFileSync(this.statePath, "utf8")) as BatchState;
      if (s.schema_version !== 1 || s.batch_id !== this.batchId) return null;
      // 可选字段 lastPreflightFormal 格式不符（手改 / 旧版本写坏）时删掉，ACCEPTING 会按缓存缺失重跑 formal_check（失败关闭）
      for (const t of Object.values(s.tasks ?? {})) {
        if (t !== null && typeof t === "object" && t.lastPreflightFormal !== undefined && !isPreflightFormalSummary(t.lastPreflightFormal)) delete t.lastPreflightFormal;
        if (t !== null && typeof t === "object" && t.lastPreflightRegress !== undefined && !isPreflightRegressSummary(t.lastPreflightRegress)) delete t.lastPreflightRegress;
        if (t !== null && typeof t === "object" && t.lastPreflightImpact !== undefined && !isPreflightImpactSummary(t.lastPreflightImpact)) delete t.lastPreflightImpact;
      }
      return s;
    } catch {
      return null;
    }
  }
  save(state: BatchState, now: string): void {
    state.updated_at = now;
    atomicWrite(this.statePath, JSON.stringify(state, null, 2) + "\n");
  }
}

/** 运行期写出回执 schema，备查（设计 §4.3） */
export function writeReceiptSchema(root: string): string {
  const p = join(orchDir(root), "schemas", "agent_receipt.schema.json");
  atomicWrite(p, JSON.stringify(AGENT_RECEIPT_SCHEMA, null, 2) + "\n");
  return p;
}

// ---------------------------------------------------------------------------
// 排他锁
// ---------------------------------------------------------------------------

export interface LockInfo {
  readonly pid: number;
  readonly ts: string;
  readonly batch: string;
  readonly task: string;
  readonly branch: string;
}

export function lockPath(root: string, taskId: string): string {
  return join(orchDir(root), "locks", taskId + ".lock");
}

export function readLock(root: string, taskId: string): LockInfo | null {
  const p = lockPath(root, taskId);
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, "utf8")) as LockInfo; } catch { return { pid: -1, ts: "", batch: "?", task: taskId, branch: "" }; }
}

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

/** 锁冲突说明；null = 可以开工（没有锁，或锁是本批次留下的、持有进程已不在） */
export function lockConflict(root: string, taskId: string, batchId: string): string | null {
  const l = readLock(root, taskId);
  if (l === null) return null;
  if (l.batch !== batchId) return "任务 " + taskId + " 的排他锁属于批次 " + l.batch + "（PID " + l.pid + "，" + l.ts + "，分支 " + l.branch + "）";
  if (l.pid !== process.pid && pidAlive(l.pid)) return "任务 " + taskId + " 的排他锁由仍在运行的进程 PID " + l.pid + " 持有（" + l.ts + "）：另一个编排器正在做这张单";
  return null;
}

export function writeLock(root: string, taskId: string, info: Omit<LockInfo, "task">): void {
  atomicWrite(lockPath(root, taskId), JSON.stringify({ ...info, task: taskId }, null, 2) + "\n");
}

export function removeLock(root: string, taskId: string): void {
  rmSync(lockPath(root, taskId), { force: true });
}

// ---------------------------------------------------------------------------
// 跨批次全局重型门禁互斥锁（.orchestrator/locks/heavy-gate.lock）
// 允许多个批次并行调用 LLM，进入 PREFLIGHT / ACCEPTING 执行重型回归门禁时自动错峰串行排队
// ---------------------------------------------------------------------------

export interface HeavyGateLockInfo {
  readonly pid: number;
  readonly ts: string;
  readonly batch: string;
  readonly task: string;
  readonly phase: string;
  readonly token: string;
}

export function heavyGateLockPath(root: string): string {
  return join(orchDir(root), "locks", "heavy-gate.lock");
}

interface HeavyGateLockInspection {
  readonly info: HeavyGateLockInfo;
  readonly corrupt: boolean;
  readonly mtimeMs: number;
}

function inspectHeavyGateLock(root: string): HeavyGateLockInspection | null {
  const p = heavyGateLockPath(root);
  if (!existsSync(p)) return null;
  let mtimeMs = 0;
  try { mtimeMs = statSync(p).mtimeMs; } catch { return null; }
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<HeavyGateLockInfo>;
    const valid = typeof raw.pid === "number" && Number.isInteger(raw.pid) && raw.pid > 0 && typeof raw.token === "string" && raw.token !== "";
    return {
      corrupt: !valid,
      mtimeMs,
      info: {
        pid: typeof raw.pid === "number" ? raw.pid : -1,
        ts: typeof raw.ts === "string" ? raw.ts : "",
        batch: typeof raw.batch === "string" ? raw.batch : "?",
        task: typeof raw.task === "string" ? raw.task : "?",
        phase: typeof raw.phase === "string" ? raw.phase : "?",
        token: typeof raw.token === "string" ? raw.token : "",
      },
    };
  } catch {
    return { corrupt: true, mtimeMs, info: { pid: -1, ts: "", batch: "?", task: "?", phase: "?", token: "" } };
  }
}

export function readHeavyGateLock(root: string): HeavyGateLockInfo | null {
  return inspectHeavyGateLock(root)?.info ?? null;
}

/** 原子归还误移走的活进程锁（F2）：用 linkSync 避免覆盖目标位置已被他人新建的锁；目标已存在（EEXIST）即放弃归还 */
export function restoreReclaimedLock(reclaimedPath: string, lockPath: string): boolean {
  try {
    linkSync(reclaimedPath, lockPath);
    return true;
  } catch {
    return false;
  }
}

/** 原子回收僵死/超时残损锁：先校验 token 再 renameSync 移走并删副本，防止多等待方并发回收误删新接管方的锁 */
function reclaimStaleHeavyGateLock(p: string, expectedToken: string, token: string): void {
  if (expectedToken !== "") {
    try {
      const cur = JSON.parse(readFileSync(p, "utf8")) as Partial<HeavyGateLockInfo>;
      if (typeof cur.token === "string" && cur.token !== "" && cur.token !== expectedToken) return;
    } catch { /* 已被删或残损，交由下方 renameSync 处理 */ }
  }
  const reclaimed = p + ".reclaim." + token;
  try {
    renameSync(p, reclaimed);
  } catch {
    return;
  }
  try {
    // 若移走的文件实际上已被别的活进程接管且 token 与预期不同，仅在目标空位时经 linkSync 原子归还（绝不覆盖他人新锁）
    if (expectedToken !== "") {
      try {
        const raw = JSON.parse(readFileSync(reclaimed, "utf8")) as Partial<HeavyGateLockInfo>;
        if (typeof raw.token === "string" && raw.token !== "" && raw.token !== expectedToken && typeof raw.pid === "number" && pidAlive(raw.pid)) {
          restoreReclaimedLock(reclaimed, p);
          return;
        }
      } catch { /* 残损文件直接清理 */ }
    }
  } finally {
    rmSync(reclaimed, { force: true });
  }
}

function tryCreateHeavyGateLock(p: string, info: HeavyGateLockInfo): boolean {
  mkdirSync(dirname(p), { recursive: true });
  try {
    const fd = openSync(p, "wx");
    try {
      writeFileSync(fd, JSON.stringify(info, null, 2) + "\n", "utf8");
    } finally {
      closeSync(fd);
    }
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

export async function withHeavyGateLock<T>(
  root: string,
  meta: { readonly batch: string; readonly task: string; readonly phase: string },
  fn: () => Promise<T>,
  opts: {
    readonly pollMs?: number;
    readonly logIntervalMs?: number;
    readonly corruptGraceMs?: number;
    readonly onWait?: (holder: HeavyGateLockInfo, waitedMs: number) => void;
    readonly sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const p = heavyGateLockPath(root);
  const pollMs = opts.pollMs ?? 3_000;
  const logIntervalMs = opts.logIntervalMs ?? 60_000;
  const corruptGraceMs = opts.corruptGraceMs ?? 3_000;
  const delay = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const token = process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  let acquired = false;
  let reentrant = false;
  const tWait0 = Date.now();
  let lastLogAt = -Infinity;

  while (!acquired && !reentrant) {
    const info: HeavyGateLockInfo = { pid: process.pid, ts: new Date().toISOString(), batch: meta.batch, task: meta.task, phase: meta.phase, token };
    if (tryCreateHeavyGateLock(p, info)) {
      acquired = true;
      break;
    }
    const insp = inspectHeavyGateLock(root);
    if (insp === null) continue;
    const holder = insp.info;
    if (!insp.corrupt && holder.pid === process.pid) {
      reentrant = true;
      break;
    }
    if (insp.corrupt) {
      // 空文件或截断 JSON（可能是持锁方刚 openSync('wx') 尚未写完）：须 mtime 超过宽限期才回收
      if (Date.now() - insp.mtimeMs >= corruptGraceMs) {
        reclaimStaleHeavyGateLock(p, "", token);
        continue;
      }
    } else if (!pidAlive(holder.pid)) {
      reclaimStaleHeavyGateLock(p, holder.token, token);
      continue;
    }
    const now = Date.now();
    if (now - lastLogAt >= logIntervalMs) {
      lastLogAt = now;
      opts.onWait?.(holder, now - tWait0);
    }
    await delay(pollMs);
  }

  try {
    return await fn();
  } finally {
    if (acquired) {
      const cur = readHeavyGateLock(root);
      if (cur !== null && cur.token === token) rmSync(p, { force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// 软超时宽限期用户指令 IPC（.orchestrator/runtime/timeout_<taskId>.json）
// ---------------------------------------------------------------------------

export function timeoutActionPath(root: string, taskId: string): string {
  return join(orchDir(root), "runtime", "timeout_" + taskId + ".json");
}

export function writeTimeoutAction(root: string, taskId: string, action: TimeoutControlAction): void {
  atomicWrite(timeoutActionPath(root, taskId), JSON.stringify(action, null, 2) + "\n");
}

export function clearTimeoutAction(root: string, taskId: string): void {
  rmSync(timeoutActionPath(root, taskId), { force: true });
}

/** 原子消费并删除用户发出的超时控制指令（kill / extend） */
export function consumeTimeoutAction(root: string, taskId: string): TimeoutControlAction | null {
  const p = timeoutActionPath(root, taskId);
  if (!existsSync(p)) return null;
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<TimeoutControlAction>;
    rmSync(p, { force: true });
    if (raw.action === "kill") return { action: "kill", ...(raw.at === undefined ? {} : { at: raw.at }) };
    if (raw.action === "extend") {
      return {
        action: "extend",
        ...(typeof raw.extendSec === "number" && Number.isFinite(raw.extendSec) && raw.extendSec > 0 ? { extendSec: raw.extendSec } : {}),
        ...(raw.at === undefined ? {} : { at: raw.at }),
      };
    }
    return null;
  } catch {
    rmSync(p, { force: true });
    return null;
  }
}

// ---------------------------------------------------------------------------
// 批次清单与静态校验
// ---------------------------------------------------------------------------

export function loadBatch(root: string, batchId: string): { spec?: BatchSpec; errors: string[] } {
  const p = join(batchDir(root, batchId), "batch.json");
  if (!existsSync(p)) return { errors: ["找不到 " + batchDirRel(batchId) + "/batch.json"] };
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(p, "utf8")); } catch (e) { return { errors: ["batch.json 不是合法 JSON：" + String(e)] }; }
  const r = validateBatchSpec(raw);
  if (r.spec !== undefined && r.spec.batch_id !== batchId) return { errors: ["batch.json 的 batch_id（" + r.spec.batch_id + "）与目录名（" + batchId + "）不一致"] };
  return r;
}

/** plan.md 任务总表的显式三态执行状态（开工预检的一级真值） */
export type PlanExecStatus = "待开工" | "实施中" | "已完成";

export function execStatusOf(state: TaskState): PlanExecStatus {
  if (state === "PENDING") return "待开工";
  if (state === "MERGED" || state === "ABORTED") return "已完成";
  return "实施中";
}

function taskTableSlice(planText: string): string[] {
  const lines = planText.split("\n");
  const b = lines.findIndex((l) => l.includes("<!-- ORCH:BEGIN:tasks -->"));
  if (b >= 0) {
    const e = lines.findIndex((l, i) => i > b && l.includes("<!-- ORCH:END:tasks -->"));
    return lines.slice(b + 1, e < 0 ? lines.length : e);
  }
  let from = lines.findIndex((l) => /^##\s+2[.\s、]/.test(l));
  if (from < 0) from = lines.findIndex((l) => /^###?\s+1[.\s、]/.test(l));
  if (from < 0) return lines;
  const level = lines[from]!.startsWith("###") ? /^###?\s/ : /^##\s/;
  const next = lines.findIndex((l, i) => i > from && level.test(l));
  return lines.slice(from + 1, next < 0 ? lines.length : next);
}

/** plan.md 里任务总表的任务 ID：优先读 ORCH:tasks 锚点区块，回退 “## 2.” 或 “### 1.” 小节，都没有时扫全部表格行 */
export function planTaskIds(planText: string): string[] {
  const slice = taskTableSlice(planText);
  const ids: string[] = [];
  for (const l of slice) {
    if (!l.startsWith("|")) continue;
    const m = /T-\d{8}-[a-z0-9]+(?:-[a-z0-9]+)*/.exec(l);
    if (m !== null) ids.push(m[0]);
  }
  return ids;
}

const tableCells = (line: string): string[] =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/**
 * 解析 plan.md 任务总表中每个任务的执行状态（待开工 / 实施中 / 已完成）。
 * 优先读取表头为“执行状态”的列；老版 plan.md 无该列时，平滑从表行中的阶段/状态词映射。
 */
export function parsePlanExecStatuses(planText: string): Map<string, PlanExecStatus> {
  const out = new Map<string, PlanExecStatus>();
  let execCol = -1;
  for (const l of taskTableSlice(planText)) {
    if (!l.startsWith("|")) continue;
    if (/^\|[\s:|-]+\|?$/.test(l.trim())) continue;
    const m = /T-\d{8}-[a-z0-9]+(?:-[a-z0-9]+)*/.exec(l);
    const cells = tableCells(l);
    if (m === null) {
      const idx = cells.findIndex((c) => c === "执行状态");
      execCol = idx;
      continue;
    }
    const id = m[0];
    if (execCol >= 0 && cells.length > execCol) {
      const raw = cells[execCol]!;
      if (raw.includes("已完成")) { out.set(id, "已完成"); continue; }
      if (raw.includes("待开工")) { out.set(id, "待开工"); continue; }
      if (raw.includes("实施中")) { out.set(id, "实施中"); continue; }
    }
    // 兼容无“执行状态”列的老版 plan.md
    const rest = cells.slice(1).join(" ");
    if (/已并入|已完成|已验收\/已关闭|已终止/.test(rest)) out.set(id, "已完成");
    else if (/待开工|待启动|待派发|待指派|排队/.test(rest)) out.set(id, "待开工");
    else if (/实施中|进行中|等待用户合并|等待用户决策|已验收待合入|待验收|退回返工/.test(rest)) out.set(id, "实施中");
  }
  return out;
}

// ---------------------------------------------------------------------------
// 开跑前“待用户确认”标记（协作规范 §4“开跑前待用户确认标记”）：validate 与 doPending 共用这一处判定
// ---------------------------------------------------------------------------

const CONFIRM_COMMENT_RE = /<!--\s*NEED_USER_CONFIRM\s*-->/;
const CONFIRM_HEADING_RE = /^#{2,3}\s+(?:开跑前待用户确认|待用户确认)\s*(?:[（(：:].*)?$/;
const UNCHECKED_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[\s*\]/;
const HEADING_RE = /^(#{1,6})\s/;
/** 行内代码段：开闭反引号串等长 */
const INLINE_CODE_RE = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g;

/** 围栏代码块（含首尾围栏行）占用的行号；没有配对闭合行的围栏按普通文本处理（失败关闭） */
function fencedLines(lines: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(lines[i]!)?.[1];
    if (open === undefined) continue;
    const close = new RegExp("^\\s*" + open[0] + "{" + open.length + ",}\\s*$");
    const end = lines.findIndex((l, k) => k > i && close.test(l));
    if (end < 0) continue;
    for (let k = i; k <= end; k++) out.add(k);
    i = end;
  }
  return out;
}

/**
 * 交接单里尚未消除的开跑前确认标记（每项带行号与原文；空数组 = 可以开跑）。忽略围栏代码块与行内代码里的示例。两类：
 *   1. 注释标记 <!-- NEED_USER_CONFIRM -->；
 *   2. “开跑前待用户确认” / “待用户确认”节（## 或 ###，到下一个同级或更高级标题为止）里未勾选的 “- [ ]” 项。
 */
export function findUnconfirmedPreRunMarkers(handoffText: string): string[] {
  const lines = handoffText.split(/\r?\n/);
  const code = fencedLines(lines);
  const out: string[] = [];
  let section: { level: number; title: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (code.has(i)) continue;
    const line = lines[i]!;
    const heading = HEADING_RE.exec(line);
    if (heading !== null) {
      const level = heading[1]!.length;
      if (section !== null && level <= section.level) section = null;
      if (section === null && CONFIRM_HEADING_RE.test(line.trimEnd())) section = { level, title: line.trim() };
    }
    if (section !== null && UNCHECKED_ITEM_RE.test(line)) out.push("第 " + (i + 1) + " 行（" + section.title + "）：" + line.trim());
    else if (CONFIRM_COMMENT_RE.test(line.replace(INLINE_CODE_RE, ""))) out.push("第 " + (i + 1) + " 行：" + line.trim());
  }
  return out;
}

/** validate 子命令：batch.json 合法、plan.md 与 batch.json 任务一致、交接单都在且没有开跑前未确认标记 */
export function validateBatchDir(root: string, batchId: string): string[] {
  const { spec, errors } = loadBatch(root, batchId);
  if (spec === undefined) return errors;
  const out = [...errors];
  const planPath = join(batchDir(root, batchId), "plan.md");
  if (!existsSync(planPath)) out.push("找不到 " + batchDirRel(batchId) + "/plan.md");
  else {
    const ids = planTaskIds(readFileSync(planPath, "utf8"));
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    for (const d of new Set(dup)) out.push("plan.md 任务总表里任务 " + d + " 出现了多次");
    const inPlan = new Set(ids);
    const inBatch = new Set(spec.tasks.map((t) => t.id));
    for (const id of inBatch) if (!inPlan.has(id)) out.push("batch.json 有任务 " + id + "，plan.md 任务总表里没有");
    for (const id of inPlan) if (!inBatch.has(id)) out.push("plan.md 任务总表里有任务 " + id + "，batch.json 里没有");
  }
  for (const t of spec.tasks) {
    if (t.handoff_path !== "") {
      const p = join(root, t.handoff_path);
      if (!existsSync(p)) {
        out.push(t.id + "：交接单 " + t.handoff_path + " 不存在（V1 要求先有交接单再启动）");
      } else {
        const marks = findUnconfirmedPreRunMarkers(readFileSync(p, "utf8"));
        if (marks.length > 0) out.push(t.id + "：交接单 " + t.handoff_path + " 有开跑前待用户确认的标记（用户拍板后移除标记或勾选 [x]，并在“## 用户已定”落盘）：" + marks.join("；"));
      }
    }
    if (spec.workflow === "std_factory" && effectiveBlueprintMode(spec, t) === "frozen" && t.target_module !== undefined) {
      const jniRel = t.target_module + ".jni";
      const jniAbs = join(root, jniRel);
      if (!existsSync(jniAbs)) {
        out.push(t.id + "：frozen 模式下目标蓝图 " + jniRel + " 不存在（须先人工交互共创并冻结入库）");
      } else {
        let isRegularFile = false;
        try { isRegularFile = statSync(jniAbs).isFile(); } catch { isRegularFile = false; }
        if (!isRegularFile) {
          out.push(t.id + "：frozen 模式下目标蓝图 " + jniRel + " 不是常规文件");
        } else {
          const bpVal = validateBlueprintFile(readFileSync(jniAbs, "utf8"), jniAbs);
          if (!bpVal.ok) {
            out.push(t.id + "：frozen 模式下目标蓝图 " + jniRel + " 未通过 FC-1 校验（" + bpVal.reason + "）");
          }
        }
      }
    }
  }
  return out;
}

const FULL_GATE_RE = /regress(?:\.ts)?\s+--full|--with-cli/;
const FULL_GATE_EXEMPT_RE = /state_reset|spec_corpus\.ts|state_guard|state_scan|模块级|例外|验收线|不要求|不跑|不带\s*`?--full/;

/** 截取交接单中的“完成标准 / 验收标准 / 门禁要求”一节（含 ## / ### 及可选编号前缀）；找不到返回空串 */
function extractDoneCriteriaSection(handoffText: string): string {
  const lines = handoffText.split("\n");
  const start = lines.findIndex((l) => /^#{2,3}\s+(?:\d+\.\s*)?(?:完成标准|验收标准|门禁要求)/.test(l.trim()));
  if (start < 0) return "";
  const level = /^###\s/.test(lines[start]!.trim()) ? /^#{2,3}\s/ : /^##\s/;
  const end = lines.findIndex((l, i) => i > start && level.test(l.trim()));
  return lines.slice(start + 1, end < 0 ? lines.length : end).join("\n");
}

/** 识别 (cli, model) 所属模型族，供 std_factory 设计线与验收线异构检查（S6） */
export function modelFamilyOf(cli?: AgentCli, model?: string): string | null {
  const m = model?.trim().toLowerCase() ?? "";
  if (m !== "") {
    if (/^(?:claude(?:[-_.]|$)|opus(?:[-_.]|$)|sonnet(?:[-_.]|$)|haiku(?:[-_.]|$))/.test(m)) return "claude";
    if (/^gemini(?:[-_.]|$)/.test(m)) return "gemini";
    if (/^(?:gpt(?:[-_.]|$)|o[134](?:[-_.]|$)|chatgpt)/.test(m)) return "openai";
    if (/^qwen/.test(m)) return "qwen";
    if (/^deepseek/.test(m)) return "deepseek";
    if (/^grok/.test(m)) return "grok";
  }
  if (cli === "claude") return "claude";
  if (cli === "agy") return "gemini";
  return null;
}

/** validate 静检预警（只提示不阻塞）：检查交接单完成标准门禁分档与 std_factory 设计/验收同模型族风险（S6） */
export function validateBatchWarnings(root: string, batchId: string): string[] {
  const { spec } = loadBatch(root, batchId);
  if (spec === undefined) return [];
  const warnings: string[] = [];
  const checkAffectingPathsWarn = (label: string, paths: readonly string[] | undefined): void => {
    if (paths === undefined) return;
    const missing = (["compiler/", "library/"] as const).filter((core) => !paths.some((p) => p === core || core.startsWith(p)));
    if (missing.length > 0) {
      warnings.push(label + "：自定义 regress_affecting_paths 未覆盖核心目录 " + missing.join("、") + "，改动这些目录时可能跳过或错误复用回归，请确认是否有意为之");
    }
  };
  checkAffectingPathsWarn("defaults", spec.defaults.regress_affecting_paths);
  const seedFile = join(root, batchSeedsRel(batchId));
  if (existsSync(seedFile)) {
    try {
      const sj = JSON.parse(readFileSync(seedFile, "utf8")) as Record<string, unknown>;
      const badParts: string[] = [];
      if (sj["schema_version"] !== 1) badParts.push("缺 schema_version: 1");
      if (!Array.isArray(sj["allocations"])) badParts.push("缺 allocations 数组");
      if ("used" in sj || "entries" in sj) badParts.push("含过时字段 used/entries（应统一用 allocations）");
      if (badParts.length > 0) {
        warnings.push(batchSeedsRel(batchId) + "：格式与 store.ts 不一致（" + badParts.join("、") + "），请改为 { schema_version: 1, batch_id, seed_range, allocations: [] }");
      }
    } catch {
      warnings.push(batchSeedsRel(batchId) + "：JSON 解析失败");
    }
  }
  for (const t of spec.tasks) {
    if (t.override?.regress_affecting_paths !== undefined) {
      checkAffectingPathsWarn(t.id + ".override", t.override.regress_affecting_paths);
    }
    if (t.handoff_path !== "") {
      const p = join(root, t.handoff_path);
      if (existsSync(p)) {
        const criteria = extractDoneCriteriaSection(readFileSync(p, "utf8"));
        if (criteria !== "" && FULL_GATE_RE.test(criteria) && !FULL_GATE_EXEMPT_RE.test(criteria)) {
          warnings.push(t.id + "：交接单 " + t.handoff_path + " 的“完成标准”提及 regress --full（或已退役的 --with-cli），但未注明命中实施 SOP §5 例外，易与实施门禁分档冲突（--full 留给验收线）");
        }
      }
    }
    if (spec.workflow === "std_factory") {
      const eff = effectiveDefaults(spec, t);
      const bpMode = effectiveBlueprintMode(spec, t);
      if (bpMode === "frozen") {
        const implFamily = modelFamilyOf(eff.impl_cli, eff.impl_model);
        const acceptFamily = modelFamilyOf(eff.accept_cli, eff.accept_model);
        if (implFamily !== null && acceptFamily !== null && implFamily === acceptFamily) {
          const implLabel = eff.impl_cli + (eff.impl_model ? "/" + eff.impl_model : "");
          const acceptLabel = eff.accept_cli + (eff.accept_model ? "/" + eff.accept_model : "");
          warnings.push(
            t.id + "：std_factory(frozen) 编码线（" + implLabel + "）与验收线（" + acceptLabel +
            "）解析到同一模型族（" + implFamily + "），建议编码线与验收线采用异构模型族",
          );
        }
        if (t.confirm_blueprint === true) {
          warnings.push(
            t.id + "：std_factory(frozen) 模式下跳过 DESIGNING 与 BLUEPRINT_REVIEW，confirm_blueprint: true 不会生效",
          );
        }
      } else {
        const designCli = eff.design_cli ?? "agy";
        const designFamily = modelFamilyOf(designCli, eff.design_model);
        const acceptFamily = modelFamilyOf(eff.accept_cli, eff.accept_model);
        if (designFamily !== null && acceptFamily !== null && designFamily === acceptFamily) {
          const designLabel = designCli + (eff.design_model ? "/" + eff.design_model : "");
          const acceptLabel = eff.accept_cli + (eff.accept_model ? "/" + eff.accept_model : "");
          warnings.push(
            t.id + "：std_factory 设计线（" + designLabel + "）与验收线（" + acceptLabel +
            "）解析到同一模型族（" + designFamily + "），存在盲点重合风险，建议设计线与验收线采用异构模型族",
          );
        }
      }
    } else {
      // compiler 工作流：实施线与验收线同模型族只预警（用户 2026-12-09 定，T-20261209-v0-2-friction）
      const eff = effectiveDefaults(spec, t);
      const implFamily = modelFamilyOf(eff.impl_cli, eff.impl_model);
      const acceptFamily = modelFamilyOf(eff.accept_cli, eff.accept_model);
      if (implFamily !== null && acceptFamily !== null && implFamily === acceptFamily) {
        warnings.push(
          t.id + "：实施线（" + eff.impl_cli + (eff.impl_model ? "/" + eff.impl_model : "") + "）与验收线（" + eff.accept_cli + (eff.accept_model ? "/" + eff.accept_model : "") +
          "）解析到同一模型族（" + implFamily + "），独立验收存在盲点重合风险，建议验收线采用异构模型族",
        );
      }
    }
    // 交接单机械自查（tools/lib/handoff_check.ts；起草时用 node tools/handoff_check.ts 跑全量）
    if (t.handoff_path !== "" && existsSync(join(root, t.handoff_path))) {
      const findings = checkHandoffFile(root, t.handoff_path);
      for (const f of findings.slice(0, 5)) warnings.push(t.id + "：交接单自查 " + t.handoff_path + " 第 " + f.line + " 行：" + f.message);
      if (findings.length > 5) warnings.push(t.id + "：交接单自查共 " + findings.length + " 条，其余见 node tools/handoff_check.ts " + t.handoff_path);
    }
  }
  // 批次 fuzz 种子登记表号段须与 seed_range.ts 一致（B-20261208-c99-p0-safety 预建表号段写错的先例）
  const seedsRel = batchSeedsRel(batchId);
  if (existsSync(join(root, seedsRel))) {
    try {
      const reg = JSON.parse(readFileSync(join(root, seedsRel), "utf8")) as { seed_range?: unknown };
      const [lo, hi] = batchSeedRange(batchId);
      const sr = reg.seed_range;
      if (!Array.isArray(sr) || sr[0] !== lo || sr[1] !== hi) {
        warnings.push(seedsRel + "：seed_range " + JSON.stringify(sr) + " 与 tools/orchestrator/seed_range.ts 算出的本批次号段 [" + lo + ", " + hi + "] 不一致，实施方取号以 seed_range.ts 为准");
      }
    } catch {
      warnings.push(seedsRel + "：不是合法 JSON，无法核对 seed_range");
    }
  }
  return warnings;
}

// ---------------------------------------------------------------------------
// 是否已合入基准 / 断点重建
// ---------------------------------------------------------------------------

export function branchTip(root: string, ref: string): string | null {
  const r = git(root, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"]);
  return r.code === 0 ? r.out.trim() : null;
}

/** 本地与 origin 上的 orch/<id> 分支（存在的） */
export function workBranchRefs(root: string, taskId: string): { local: string | null; remote: string | null } {
  return { local: branchTip(root, "refs/heads/orch/" + taskId), remote: branchTip(root, "refs/remotes/origin/orch/" + taskId) };
}

/** 基准分支对应的本地分支名（如 origin/develop → develop） */
export const localBaseBranch = (baseRef: string): string =>
  baseRef.startsWith("origin/") ? baseRef.slice("origin/".length) : baseRef;

/**
 * 基准 ref 防御性解析：
 * - preferLocalAhead = true（auto_merge_develop 启用时）：若本地分支存在且已包含远端基准（或远端不存在），优先取本地分支，
 *   让同批次后续任务能直接看到上一单刚合入本地 develop、尚未推送的提交；
 * - 默认优先使用 baseRef，若 origin/<b> 在本地不存在而本地 <b> 存在则回退到本地 <b>。
 */
export function resolveBaseRef(root: string, baseRef: string, preferLocalAhead = false): string {
  if (preferLocalAhead) {
    const local = localBaseBranch(baseRef);
    const localSha = branchTip(root, "refs/heads/" + local);
    const remoteSha = branchTip(root, baseRef);
    if (localSha !== null && (remoteSha === null || git(root, ["merge-base", "--is-ancestor", remoteSha, localSha]).code === 0)) {
      return local;
    }
  }
  if (branchTip(root, baseRef) !== null) return baseRef;
  if (baseRef.startsWith("origin/")) {
    const local = baseRef.slice("origin/".length);
    if (branchTip(root, local) !== null) return local;
  }
  return baseRef;
}

/** 本地与远端 orch/<id> 分支均存在时，若远端严格领先（local 是 remote 祖先）则取远端，否则取本地 */
export function newestWorkBranchRef(root: string, taskId: string): { ref: string; sha: string } | null {
  const refs = workBranchRefs(root, taskId);
  if (refs.local === null && refs.remote === null) return null;
  if (refs.local === null) return { ref: "refs/remotes/origin/orch/" + taskId, sha: refs.remote! };
  if (refs.remote === null) return { ref: "refs/heads/orch/" + taskId, sha: refs.local };
  if (refs.local !== refs.remote && git(root, ["merge-base", "--is-ancestor", refs.local, refs.remote]).code === 0) {
    return { ref: "refs/remotes/origin/orch/" + taskId, sha: refs.remote };
  }
  return { ref: "refs/heads/orch/" + taskId, sha: refs.local };
}

/** 任务是否已合入 baseRef：分支还在 → 看分支尖是否是 baseRef 的祖先；分支已清理 → 看 baseRef 上有没有带 Task: 尾标且含非规划脚手架文件的提交 */
export function isMergedIntoBase(root: string, taskId: string, baseRef: string, handoffRel: string, preferLocalAhead = false): boolean {
  const effBase = resolveBaseRef(root, baseRef, preferLocalAhead);
  const { local, remote } = workBranchRefs(root, taskId);
  const tips = [local, remote].filter((x): x is string => x !== null);
  if (tips.length > 0) return tips.every((t) => git(root, ["merge-base", "--is-ancestor", t, effBase]).code === 0);
  if (branchTip(root, effBase) === null) return false;
  const shas = git(root, ["log", effBase, "--format=%H", "-n", "30", "--grep=^Task: " + taskId + "$"]).out.split("\n").filter((s) => s.trim() !== "");
  for (const sha of shas) {
    const files = git(root, ["show", "--name-only", "--format=", "--no-renames", sha]).out.split("\n").map((s) => s.trim()).filter((s) => s !== "");
    if (isImplCommit(root, sha, files, taskId, handoffRel)) return true;
  }
  return false;
}

/**
 * 开工前脚本快速分支/提交预检（0 Token）：
 * 返回发现的疑点清单（空数组 = 分支与提交状态完全干净，可直接开工；非空 = 交给只读 Agent 智能体检）。
 */
export function detectPrestartAnomalies(
  root: string,
  taskId: string,
  baseRef: string,
  handoffRel: string,
  batchId: string,
): string[] {
  const anomalies: string[] = [];
  const lockErr = lockConflict(root, taskId, batchId);
  if (lockErr !== null) anomalies.push("排他锁冲突：" + lockErr);
  const refs = workBranchRefs(root, taskId);
  if (refs.local !== null) anomalies.push("本地已存在工作分支 orch/" + taskId + "（" + refs.local.slice(0, 8) + "）");
  if (refs.remote !== null) anomalies.push("远端已存在工作分支 origin/orch/" + taskId + "（" + refs.remote.slice(0, 8) + "）");
  if (branchTip(root, baseRef) !== null) {
    const unmerged = git(root, ["for-each-ref", "--no-merged=" + baseRef, "--format=%(refname:short)", "refs/heads"])
      .out.split("\n").map((s) => s.trim()).filter((s) => s !== "" && s !== "orch/" + taskId);
    for (const br of unmerged) {
      const hit = git(root, ["log", baseRef + ".." + br, "--format=%h %s", "-n", "3", "--grep=^Task: " + taskId + "$"]).out.trim();
      if (hit !== "") anomalies.push("其他未合入分支 " + br + " 上存在带 Task: " + taskId + " 的提交：" + hit.replace(/\n/g, "；"));
    }
    if (isMergedIntoBase(root, taskId, baseRef, handoffRel)) {
      const shas = git(root, ["log", baseRef, "--format=%h %s", "-n", "5", "--grep=^Task: " + taskId + "$"]).out.trim();
      anomalies.push(baseRef + " 上存在疑似已合入的实施提交：" + (shas === "" ? "（见 git log）" : shas.replace(/\n/g, "；")));
    }
  }
  return anomalies;
}

const VALID_STATES: ReadonlySet<string> = new Set<TaskState>(TASK_STATES);

const GATE_LABEL_TO_TYPE: Readonly<Record<string, GateType>> = {
  "规范裁定": "SPEC_RULING",
  "范围变更": "SCOPE_CHANGE",
  "预测外影响": "UNEXPECTED_IMPACT",
  "返工上限": "REWORK_LIMIT",
  "健全性红线": "SOUNDNESS_REDLINE",
  "合入确认": "MERGE_APPROVAL",
  "运行异常": "RUNTIME_ERROR",
};

interface RunSummaryMeta {
  readonly state: TaskState;
  readonly reworkCount: number;
  readonly preflightRetries: number;
  readonly step0Fixes: number;
  readonly baselineTriageRounds: number;
}

/** 解析工作分支 runs/<TaskID>.md 的头部当前阶段与计数（plan_sync.ts 写出） */
export function parseRunSummary(text: string): RunSummaryMeta | null {
  const m = /^- 当前阶段：([A-Z0-9_]+)（[^）]*）(?:；返工\s+(\d+)\s+次)?(?:；预检重试\s+(\d+)\s+次)?(?:；第 0 步退回\s+(\d+)\s+次)?(?:；基线分流\s+(\d+)\s+次)?/m.exec(text);
  if (m === null || !VALID_STATES.has(m[1]!)) return null;
  return {
    state: m[1]! as TaskState,
    reworkCount: m[2] === undefined ? 0 : Number(m[2]),
    preflightRetries: m[3] === undefined ? 0 : Number(m[3]),
    step0Fixes: m[4] === undefined ? 0 : Number(m[4]),
    baselineTriageRounds: m[5] === undefined ? 0 : Number(m[5]),
  };
}

/** 从工作分支 decisions/ 目录恢复最新的待决策单摘要，供跨机 status 高亮展示 */
function recoverBlockFromBranch(root: string, tipRef: string, batchId: string, taskId: string): TaskRunState["block"] {
  const decDir = batchDirRel(batchId) + "/decisions";
  const ls = git(root, ["ls-tree", "--name-only", tipRef, decDir + "/"]);
  if (ls.code !== 0) return null;
  const re = new RegExp("/" + taskId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_Q(\\d+)\\.md$");
  let best: { q: number; path: string } | null = null;
  for (const line of ls.out.split("\n")) {
    const p = line.trim();
    const m = re.exec(p);
    if (m !== null) {
      const q = Number(m[1]);
      if (best === null || q > best.q) best = { q, path: p };
    }
  }
  if (best === null) return null;
  const doc = git(root, ["show", tipRef + ":" + best.path]).out;
  const h1 = /^#\s+.*?(?:决策单|熔断)：\s*(.+)$/m.exec(doc);
  let gate: GateType = "RUNTIME_ERROR";
  let title = "等待人工决策";
  if (h1 !== null) {
    const raw = h1[1]!.trim();
    const parts = raw.split(" · ");
    if (parts.length >= 2 && GATE_LABEL_TO_TYPE[parts[0]!.trim()] !== undefined) {
      gate = GATE_LABEL_TO_TYPE[parts[0]!.trim()]!;
      title = parts.slice(1).join(" · ").trim();
    } else {
      title = raw;
    }
  }
  const red = /🔴|熔断/.test(doc.slice(0, 300));
  return {
    gate_type: gate,
    red,
    title,
    background: "",
    evidence: "",
    options: [],
    resume: "IMPLEMENTING",
    question: best.q,
    decisionFile: best.path,
  };
}

/** 状态缓存缺失时，优先按 baseRef/plan.md 的“执行状态”字段与现有工作分支，再结合 git、流水与交接单重建基础状态 */
export function rebuildBatchState(root: string, spec: BatchSpec, baseRef: string, worktreesRoot: string, now: string): BatchState {
  const effBase = resolveBaseRef(root, baseRef, spec.auto_merge_develop);
  const state: BatchState = { schema_version: 1, batch_id: spec.batch_id, updated_at: now, tasks: {} };
  const planRel = batchDirRel(spec.batch_id) + "/plan.md";
  const basePlan = git(root, ["show", effBase + ":" + planRel]);
  const planPath = join(batchDir(root, spec.batch_id), "plan.md");
  const planText = basePlan.code === 0 ? basePlan.out : existsSync(planPath) ? readFileSync(planPath, "utf8") : "";
  const planStatuses = planText === "" ? new Map<string, PlanExecStatus>() : parsePlanExecStatuses(planText);
  for (const t of spec.tasks) {
    const ts: TaskRunState = newTaskState(t.id, now);
    const planStatus = planStatuses.get(t.id);
    const newest = newestWorkBranchRef(root, t.id);
    const tipRef = newest?.ref ?? null;
    let to: TaskState = "PENDING";
    let note = "从 git 与交接单重建：没有任务分支，从头开始";
    if (planStatus === "已完成") {
      to = "MERGED";
      note = "从 plan.md 执行状态重建：已完成";
    } else if (tipRef !== null) {
      if (isMergedIntoBase(root, t.id, effBase, t.handoff_path)) {
        to = "MERGED";
        note = "从 git 重建：工作分支已合入 " + effBase;
      } else {
        ts.branch = "orch/" + t.id;
        ts.lastCommit = newest!.sha.slice(0, 8);
        const wt = join(worktreesRoot, "orch-" + t.id);
        if (existsSync(wt)) ts.worktreePath = wt;
        const runShow = git(root, ["show", tipRef + ":" + batchDirRel(spec.batch_id) + "/runs/" + t.id + ".md"]);
        const runMeta = runShow.code === 0 ? parseRunSummary(runShow.out) : null;
        if (runMeta !== null) {
          ts.reworkCount = runMeta.reworkCount;
          ts.preflightRetries = runMeta.preflightRetries;
          ts.step0Fixes = runMeta.step0Fixes;
          if (runMeta.baselineTriageRounds > 0) ts.baselineTriageRounds = runMeta.baselineTriageRounds;
        }
        if (runMeta?.state === "ABORTED") {
          to = "ABORTED";
          note = "从工作分支流水重建：已终止";
        } else if (runMeta?.state === "BLOCKED_HUMAN") {
          to = "BLOCKED_HUMAN";
          ts.block = recoverBlockFromBranch(root, tipRef, spec.batch_id, t.id);
          note = "从工作分支流水重建：等待用户决策";
        } else {
          const text = git(root, ["show", tipRef + ":" + t.handoff_path]).out;
          const secs = sectionsOf(text);
          const last = secs[secs.length - 1];
          const verdictLine = last === undefined ? "" : (/^- \*\*结论[^\n]*$/m.exec(last.body)?.[0] ?? "");
          if (last !== undefined && last.kind === "结论" && /不通过|未通过|退回|返工/.test(verdictLine)) {
            to = "IMPLEMENTING";
            ts.reworkCount = Math.max(ts.reworkCount, 1);
            note = "从 git 与交接单重建：交接单末尾是退回结论，回到实施";
          } else if (last !== undefined && last.kind === "结论" && /待用户裁定|待裁定/.test(verdictLine)) {
            to = "BLOCKED_HUMAN";
            ts.block = recoverBlockFromBranch(root, tipRef, spec.batch_id, t.id);
            note = "从 git 与交接单重建：交接单末尾是待用户裁定结论，保持挂起";
          } else if (last !== undefined && last.kind === "结论") {
            to = "READY_TO_MERGE";
            note = "从 git 与交接单重建：交接单末尾是通过结论，分支未合入";
          } else if (last !== undefined) {
            to = "PREFLIGHT";
            note = "从 git 与交接单重建：交接单已有完成情况汇总，重跑预检";
          } else {
            const log = git(root, ["show", tipRef + ":docs/log/tasks/" + t.id + ".md"]);
            const hasPredict = log.code === 0 && /json impact-predict/.test(log.out);
            if (!t.step0_required) {
              to = "IMPLEMENTING";
              note = "从 git 与交接单重建：任务分支已存在、交接单无汇总";
            } else if (!hasPredict) {
              to = "STEP0_IMPL";
              note = "从 git 与交接单重建：任务分支已存在、第 0 步设计卡未完成";
            } else if (runMeta !== null && (runMeta.state === "STEP0_IMPL" || runMeta.state === "STEP0_REVIEW")) {
              to = "STEP0_REVIEW";
              note = "从 git 与工作分支流水重建：第 0 步设计卡已提交，待独立核对";
            } else {
              to = "IMPLEMENTING";
              note = "从 git 与交接单重建：任务分支已存在、交接单无汇总";
            }
          }
        }
      }
    } else if (planStatus === "待开工") {
      to = "PENDING";
      note = "从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对）";
    } else if (isMergedIntoBase(root, t.id, effBase, t.handoff_path)) {
      to = "MERGED";
      note = "从 git 重建：实施提交已合入 " + effBase;
    }
    ts.state = to;
    ts.history.push({ at: now, from: null, to, note });
    state.tasks[t.id] = ts;
  }
  return state;
}

// ---------------------------------------------------------------------------
// fuzz 种子分配（按 batch_id 派生号段、段内单调、跳过已用；双写：本地缓存 + 本批次登记表）
// ---------------------------------------------------------------------------

interface SeedRegistry {
  next_seed: number;
  historical_used_seeds: number[];
  allocations: { seed: number; task_id: string; phase: string; allocated_at: string }[];
}

function parseRegistry(text: string | null): SeedRegistry | null {
  if (text === null) return null;
  try {
    const j = JSON.parse(text) as Partial<SeedRegistry>;
    return { next_seed: j.next_seed ?? 0, historical_used_seeds: j.historical_used_seeds ?? [], allocations: j.allocations ?? [] };
  } catch { return null; }
}

interface LocalSeeds { next_seed?: number; allocated: { seed: number; task_id: string; phase: string; allocated_at: string; batch_id?: string }[] }

/** 批次种子号段的常量与 batchSeedRange 定义在零依赖叶模块 seed_range.ts（prompts.ts 也要用，避免把 store 的依赖带进提示词模块），此处原样再导出 */
export { BATCH_SEED_BASE, BATCH_SEED_BLOCK, BATCH_SEED_SLOTS, batchSeedRange } from "./seed_range.ts";

/** 本批次的种子登记表（只由本批次写，并行批次互不改同一文件，合并不冲突） */
export function batchSeedsRel(batchId: string): string {
  return batchDirRel(batchId) + "/fuzz_seeds.json";
}

/**
 * 分配一个新 fuzz 种子：在本批次号段（batchSeedRange）内从起点单调递增，跳过 historical_used_seeds、各登记表已有 allocations 与本机缓存里的号；
 * 号段用尽即抛错（失败关闭，不越段）。
 * registrySources：参与去重的登记表文本（全局 docs/tests/fuzz_seeds.json、本批次登记表的基准版本与 worktree 版本）；
 * worktreeFile 给定时把分配追加进该文件（本批次登记表，不存在则新建）。全局 fuzz_seeds.json 不再由编排器改写。
 */
export function allocateFuzzSeed(root: string, o: { batchId: string; taskId: string; phase: string; now: string; registrySources: (string | null)[]; worktreeFile?: string }): number {
  const [lo, hi] = batchSeedRange(o.batchId);
  const used = new Set<number>();
  for (const r of o.registrySources.map(parseRegistry)) {
    if (r === null) continue;
    for (const s of r.historical_used_seeds) used.add(s);
    for (const a of r.allocations) used.add(a.seed);
  }
  const localPath = join(orchDir(root), "state", "fuzz_seeds_local.json");
  let local: LocalSeeds = { allocated: [] };
  if (existsSync(localPath)) { try { local = JSON.parse(readFileSync(localPath, "utf8")) as LocalSeeds; } catch { /* 当作空 */ } }
  for (const a of local.allocated ?? []) used.add(a.seed);
  let seed = lo;
  while (seed < hi && used.has(seed)) seed++;
  if (seed >= hi) throw new Error("批次 " + o.batchId + " 的 fuzz 种子号段 [" + lo + ", " + hi + ") 已用尽");
  const entry = { seed, task_id: o.taskId, phase: o.phase, allocated_at: o.now };
  local.allocated = [...(local.allocated ?? []), { ...entry, batch_id: o.batchId }];
  atomicWrite(localPath, JSON.stringify(local, null, 2) + "\n");
  if (o.worktreeFile !== undefined) {
    let reg: { schema_version: number; batch_id: string; seed_range: [number, number]; allocations: (typeof entry)[] } = { schema_version: 1, batch_id: o.batchId, seed_range: [lo, hi], allocations: [] };
    if (existsSync(o.worktreeFile)) {
      try {
        const cur = JSON.parse(readFileSync(o.worktreeFile, "utf8")) as Partial<typeof reg>;
        reg = { ...reg, allocations: Array.isArray(cur.allocations) ? cur.allocations : [] };
      } catch { /* 坏文件：按新表重写，已用号仍由本机缓存与基准版本兜住 */ }
    }
    reg.allocations.push(entry);
    mkdirSync(dirname(o.worktreeFile), { recursive: true });
    atomicWrite(o.worktreeFile, JSON.stringify(reg, null, 2) + "\n");
  }
  return seed;
}
