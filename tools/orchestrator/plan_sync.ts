// ============================================================================
// plan_sync —— 批次计划清单 plan.md 主视图与外挂详情文档同步器（设计 §2.3）
//
// plan.md 是给用户直接读懂的主视图：允许与权威来源冗余（写摘要，不只放链接），但每类事实以权威来源为准，副本由本模块重写：
//   缺陷与临时措施状态 → R15 台账；裁定与范围 → 交接单 / 提案；过程与实测数字 → 任务日志、验收报告；提交 / 分支 / 是否已合入 → git
// 重写范围：稳定锚点注释  <!-- ORCH:BEGIN:name --> … <!-- ORCH:END:name -->  之间的区块（§2～§6），§1 与锚点外的说明原样保留。
// 外挂详情（只写当前任务）：issues/<TaskID>.md、decisions/<TaskID>_Q<k>.md、runs/<TaskID>.md。
//
// 与 tickets.ts 零偏差：§2 的“当前状态”直接用 tickets.ts 的推导规则（collectTickets / deriveTicketState）算出；
// 编排器的细分阶段写在另一列，用不会被 tickets.ts 当成状态词的中文标签；§6 流水用列表而不是表格行，避免被当成任务状态行。
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { collectTickets, deriveTicketState, type TicketState } from "../tickets.ts";
import { batchDirRel, execStatusOf } from "./store.ts";
import type { AgentCli, BatchSpec, BatchState, DecisionOption, GateType, StepLogEntry, TaskRunState, TaskSpec, TaskState, TokenUsage } from "./types.ts";
import { effectiveDefaults, formatModelSpec } from "./types.ts";

// ---------------------------------------------------------------------------
// 耗时与 Token 格式化（plan.md 附 2 / 附 3、runs/、status、飞书卡片共用）
// ---------------------------------------------------------------------------

/** 把 ISO 时间格式化为本地时间 + 时区偏移（如 2026-11-22 13:29:52 +09:00）；tzOffsetMin 供单测注入（东区为正，如 +540） */
export function formatLocalTime(isoOrDate: string | Date, tzOffsetMin?: number): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return typeof isoOrDate === "string" ? isoOrDate : "—";
  const offMin = tzOffsetMin ?? -d.getTimezoneOffset();
  const local = new Date(d.getTime() + offMin * 60_000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  const sign = offMin >= 0 ? "+" : "-";
  const abs = Math.abs(offMin);
  return (
    local.getUTCFullYear() + "-" + pad(local.getUTCMonth() + 1) + "-" + pad(local.getUTCDate()) +
    " " + pad(local.getUTCHours()) + ":" + pad(local.getUTCMinutes()) + ":" + pad(local.getUTCSeconds()) +
    " " + sign + pad(Math.floor(abs / 60)) + ":" + pad(abs % 60)
  );
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return totalSec + "s";
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return secs === 0 ? mins + "m" : mins + "m" + secs + "s";
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return hrs + "h" + remM + "m";
}

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return String(Math.round(n));
}

export function formatUsageBrief(usage?: TokenUsage, costUsd?: number, turns?: number): string {
  const parts: string[] = [];
  if (usage !== undefined && usage.total_tokens > 0) {
    let s = "Token " + formatTokens(usage.total_tokens) + "（in " + formatTokens(usage.input_tokens) + " / out " + formatTokens(usage.output_tokens);
    if (usage.thinking_tokens > 0) s += " / think " + formatTokens(usage.thinking_tokens);
    if (usage.cache_read_tokens > 0) s += " / cache " + formatTokens(usage.cache_read_tokens);
    s += "）";
    parts.push(s);
  }
  if (costUsd !== undefined && costUsd > 0) parts.push("$" + costUsd.toFixed(2));
  if (turns !== undefined && turns > 0) parts.push(turns + " 轮");
  return parts.join(" · ");
}

export function formatTaskUsageTotals(ts: TaskRunState): string {
  const tot = ts.usageTotals;
  if (tot === undefined) return "";
  const parts: string[] = [];
  for (const cli of ["agy", "claude", "openai-chat"] as readonly AgentCli[]) {
    const agg = tot[cli];
    if (agg === undefined) continue;
    const u = agg.usage.total_tokens > 0 ? formatTokens(agg.usage.total_tokens) : "";
    const c = agg.costUsd > 0 ? "$" + agg.costUsd.toFixed(2) : "";
    if (u !== "" || c !== "") {
      parts.push(cli + " " + [u, c !== "" ? "(" + c + ")" : ""].filter((x) => x !== "").join(" "));
    }
  }
  return parts.join(" · ");
}

export function formatTaskDurationSummary(ts: TaskRunState): string {
  const a = ts.agentMsTotal ?? 0;
  const test = ts.testMsTotal ?? 0;
  const total = a + test;
  if (total === 0) return "0s";
  return "总 " + formatDurationMs(total) + "（Agent " + formatDurationMs(a) + " + 测试 " + formatDurationMs(test) + "）";
}

export const STAGE_LABEL: Readonly<Record<TaskState, string>> = {
  PENDING: "排队，等依赖进入基准",
  PREPARE: "建分支与工作树",
  DESIGNING: "设计 .jni 蓝图",
  BLUEPRINT_REVIEW: "审阅 .jni 蓝图",
  STEP0_IMPL: "第 0 步：写设计卡",
  STEP0_REVIEW: "第 0 步：核对设计卡",
  IMPLEMENTING: "编码与自检",
  PREFLIGHT: "主控预检",
  ACCEPTING: "独立验收与对齐基准",
  READY_TO_MERGE: "等待用户合并",
  MERGED: "已并入 develop",
  BLOCKED_HUMAN: "等待用户决策",
  ABORTED: "已终止",
};

export const GATE_LABEL: Readonly<Record<GateType, string>> = {
  SPEC_RULING: "规范裁定",
  SCOPE_CHANGE: "范围变更",
  UNEXPECTED_IMPACT: "预测外影响",
  REWORK_LIMIT: "返工上限",
  SOUNDNESS_REDLINE: "健全性红线",
  MERGE_APPROVAL: "合入确认",
  RUNTIME_ERROR: "运行异常",
};

/** §3 检查清单的固定步骤（设计 §2.3） */
export const CHECKLIST: readonly (readonly [string, string])[] = [
  ["handoff", "交接单就位"],
  ["step0_impl", "第 0 步：设计卡与 impact-predict"],
  ["step0_review", "第 0 步核对"],
  ["impl", "编码自检（含任务日志、完成情况汇总）"],
  ["preflight", "preflight + 全量 regress + 推送工作分支"],
  ["accept", "独立验收（含对齐基准与 regress --full --with-cli）"],
  ["merge", "合入本地 develop 并关闭"],
];

export const ANCHORS = ["tasks", "checklist", "issues_index", "decisions_index", "runs_index", "human_log", "human_summary"] as const;

// ---------------------------------------------------------------------------
// 锚点区块
// ---------------------------------------------------------------------------

const begin = (n: string): string => "<!-- ORCH:BEGIN:" + n + " -->";
const end = (n: string): string => "<!-- ORCH:END:" + n + " -->";

/** 中和写入锚点区块的自由文本里的 HTML 注释标记，防止正文含 <!-- ORCH:END:... --> 破坏锚点定位 */
export function neutralizeAnchors(text: string): string {
  return text.replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;");
}

/** 替换（或在对应小节 / 文末插入）一个锚点区块；按整行锚点定位，锚点外的内容原样保留 */
export function upsertAnchor(
  text: string,
  name: string,
  content: string,
  section: { num?: number; heading: string; prefix?: string },
): string {
  const b = begin(name);
  const e = end(name);
  const block = b + "\n" + content.replace(/\s+$/, "") + "\n" + e;
  const lines = text.split("\n");
  const bi = lines.findIndex((l) => l.trim() === b);
  if (bi >= 0) {
    const ei = lines.findIndex((l, i) => i > bi && l.trim() === e);
    if (ei > bi) {
      return [...lines.slice(0, bi), block, ...lines.slice(ei + 1)].join("\n");
    }
  }
  if (section.num !== undefined) {
    const hi = lines.findIndex((l) => new RegExp("^##\\s+" + section.num + "[.\\s、]").test(l));
    if (hi >= 0) {
      let nx = lines.findIndex((l, i) => i > hi && /^##\s/.test(l));
      if (nx < 0) nx = lines.length;
      return [...lines.slice(0, hi + 1), "", block, "", ...lines.slice(nx)].join("\n");
    }
  }
  const headingLine = section.prefix !== undefined ? section.prefix + " " + section.heading : "## " + (section.num ?? "") + ". " + section.heading;
  return text.replace(/\s+$/, "") + "\n\n" + headingLine + "\n\n" + block + "\n";
}

// ---------------------------------------------------------------------------
// 状态推导（与 tickets.ts 同口径）
// ---------------------------------------------------------------------------

/** 每个任务的“交接单 / git 推导状态”。当前任务按“分支马上有提交、持有锁”推导，避免 plan.md 提交本身改变推导结果 */
export function ticketStates(root: string, spec: BatchSpec, baseRef: string, current: string | null): Map<string, TicketState> {
  const all = collectTickets(root, baseRef);
  const byId = new Map(all.map((t) => [t.id, t.state] as const));
  const out = new Map<string, TicketState>();
  for (const t of spec.tasks) {
    let s = byId.get(t.id) ?? "待指派";
    if (t.id === current) {
      const p = join(root, t.handoff_path);
      if (existsSync(p)) s = deriveTicketState(readFileSync(p, "utf8"), { openBranch: true, merged: false, locked: true }).state;
    }
    out.set(t.id, s);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 各板块渲染
// ---------------------------------------------------------------------------

const rel = (from: string, to: string): string => {
  const a = from.split("/");
  const b = to.split("/");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
};

function progress(spec: BatchSpec, t: TaskSpec, ts: TaskRunState): string {
  const keys = CHECKLIST.map((c) => c[0]).filter((k) => t.step0_required || (k !== "step0_impl" && k !== "step0_review"));
  const done = keys.filter((k) => ts.steps[k] !== undefined).length;
  void spec;
  return done + "/" + keys.length;
}

function renderTasks(spec: BatchSpec, state: BatchState, st: Map<string, TicketState>): string {
  const bdir = batchDirRel(spec.batch_id);
  const L = [
    "> 副本，由 plan_sync.ts 重写，勿手改。“执行状态”三态（待开工 / 实施中 / 已完成）用于开工预检；“当前状态”以交接单与 git 为准（与 tickets.ts 同口径）；“编排阶段”来自编排器状态缓存。",
    "",
    "| 任务 ID | 目标 | 依赖 | 执行方 → 验收方 | 执行状态 | 当前状态 | 编排阶段 | 工作分支 | 链接 |",
    "| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |",
  ];
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    const d = effectiveDefaults(spec, t);
    const hand = rel(bdir, t.handoff_path);
    L.push([
      "", t.id, t.title.replace(/\|/g, "\\|"), t.depends_on.length === 0 ? "—" : t.depends_on.join("、"),
      d.impl_agent_id + " → " + d.accept_agent_id, execStatusOf(ts.state), st.get(t.id) ?? "待指派",
      STAGE_LABEL[ts.state] + "（进度 " + progress(spec, t, ts) + "）",
      ts.branch ?? "orch/" + t.id, "[交接单](" + hand + ") · [流水](runs/" + t.id + ".md)", "",
    ].join(" | ").trim());
  }
  return L.join("\n");
}

function renderChecklist(spec: BatchSpec, state: BatchState): string {
  const L = ["> 副本，由 plan_sync.ts 逐步勾选；提交号与摘要以 git 为准。", ""];
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    L.push("#### " + t.id + " · " + t.title, "");
    for (const [k, label] of CHECKLIST) {
      const s = ts.steps[k];
      if (!t.step0_required && (k === "step0_impl" || k === "step0_review")) { L.push("- [x] " + label + "（本单不需要，已跳过）"); continue; }
      L.push("- [" + (s === undefined ? " " : "x") + "] " + label + (s === undefined ? "" : " —" + (s.commit === undefined ? "" : " `" + s.commit + "`") + (s.note === undefined || s.note === "" ? "" : " " + s.note)));
    }
    L.push("");
  }
  return L.join("\n");
}

function renderIssues(spec: BatchSpec, state: BatchState): string {
  const L = [
    "> 副本。缺陷与临时措施的状态以模块台账（docs/ledger/，编译器见 docs/ledger/compiler.md）为准；详情见 issues/。",
    "",
    "| 编号 | 所属任务 | 一句话现象 | 严重度 | 状态 | 详情 | R15 台账编号 |",
    "| :-- | :-- | :-- | :-- | :-- | :-- | :-- |",
  ];
  let n = 0;
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    ts.issues.forEach((is, i) => {
      n++;
      const open = ts.state === "BLOCKED_HUMAN" || ts.state === "IMPLEMENTING" || ts.state === "PREFLIGHT" ? (i === ts.issues.length - 1 ? "待处理" : "已处理") : "已处理";
      const sev = is.kind === "流程摩擦"
        ? "低"
        : /soundness|健全性/i.test(is.kind + is.text) ? "高" : /impact|预测外|熔断|超时/.test(is.kind + is.text) ? "中" : "低";
      L.push("| P" + String(n).padStart(2, "0") + " | " + t.id + " | " + is.text.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 80) + " | " + sev + " | " + open + " | [issues/" + t.id + ".md](issues/" + t.id + ".md) | — |");
    });
  }
  if (n === 0) L.push("| — | — | 暂无 | — | — | — | — |");
  return L.join("\n");
}

function renderDecisions(spec: BatchSpec, state: BatchState): string {
  const L = [
    "> 副本。用户裁定以交接单 / 提案附录为准；决策单全文见 decisions/。",
    "",
    "| 编号 | 所属任务 | 决策主题 | 状态 | 结论摘要 | 详情 |",
    "| :-- | :-- | :-- | :-- | :-- | :-- |",
  ];
  let n = 0;
  for (const t of spec.tasks) {
    for (const d of state.tasks[t.id]!.decisionLog) {
      n++;
      const concl = d.status === "已拍板" ? ("选 " + (d.choice ?? "?") + (d.note === undefined || d.note === "" ? "" : "：" + d.note.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 60))) : "—";
      L.push("| Q" + String(n).padStart(2, "0") + " | " + t.id + " | " + GATE_LABEL[d.gate_type] + "：" + d.title.replace(/\|/g, "\\|").slice(0, 60) + " | " + d.status + " | " + concl + " | [decisions/" + t.id + "_Q" + d.question + ".md](decisions/" + t.id + "_Q" + d.question + ".md) |");
    }
  }
  if (n === 0) L.push("| — | — | 暂无 | — | — | — |");
  return L.join("\n");
}

function renderRuns(spec: BatchSpec, state: BatchState): string {
  const L = ["> 副本。过程与实测数字以任务日志（docs/log/tasks/）和验收报告（docs/tests/）为准；详情见 runs/。", ""];
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    L.push("- **" + t.id + "**：" + STAGE_LABEL[ts.state] + "；返工 " + ts.reworkCount + " 次" + ((ts.baselineTriageRounds ?? 0) > 0 ? "，基线分流 " + ts.baselineTriageRounds + " 次" : "") + "，预检重试 " + ts.preflightRetries + " 次 · [流水](runs/" + t.id + ".md) · [任务日志](" + rel(batchDirRel(spec.batch_id), "docs/log/tasks/" + t.id + ".md") + ")");
  }
  const recent = spec.tasks.flatMap((t) => state.tasks[t.id]!.history.map((h) => ({ t: t.id, h }))).sort((a, b) => a.h.at.localeCompare(b.h.at)).slice(-30);
  if (recent.length > 0) L.push("", "最近的状态推进（最多 30 条）：", "");
  for (const r of recent) L.push("- " + formatLocalTime(r.h.at) + " · " + r.t + " · " + (r.h.from ?? "—") + " → " + r.h.to + "：" + r.h.note.replace(/\n/g, " ").slice(0, 100));
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// 决策单（decisions/<TaskID>_Q<k>.md）：Lark 卡片直接从它渲染
// ---------------------------------------------------------------------------

export interface DecisionDocInput {
  batchId: string;
  taskId: string;
  title: string;
  question: number;
  gate: GateType;
  red: boolean;
  state: TaskState;
  branch: string | null;
  commit: string | null;
  background: string;
  evidence: string;
  options: DecisionOption[];
  decisionPath: string;
  planPath: string;
  /** 已拍板记录；没有 = 待拍板 */
  decided?: { choice: string; note: string; actor: string; at: string; action: string };
}

export const DOC_SECTIONS = ["任务定位", "完整背景与具体现象", "实测证据与影响面", "备选方案详细对比", "操作指令与全文路径"] as const;

export function renderDecisionDoc(d: DecisionDocInput): string {
  const L: string[] = [];
  L.push("# " + d.taskId + " · 决策单 Q" + d.question + "：" + GATE_LABEL[d.gate] + " · " + d.title, "");
  L.push("- **卡点类型：** " + d.gate + "（" + (d.red ? "🔴 熔断" : "🟠 决策门") + "）");
  L.push("- **状态：** " + (d.decided === undefined ? "待拍板" : "已拍板"));
  L.push("- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5", "");
  L.push("## 1. 任务定位", "");
  L.push("- 批次：" + d.batchId, "- 任务：" + d.taskId + " · " + d.title, "- 当前阶段：" + d.state + "（" + STAGE_LABEL[d.state] + "）", "- 分支与最新提交：" + (d.branch ?? "—") + " @ " + (d.commit ?? "—"), "");
  L.push("## 2. 完整背景与具体现象", "", d.background.trim(), "");
  L.push("## 3. 实测证据与影响面", "", d.evidence.trim(), "");
  L.push("## 4. 备选方案详细对比", "");
  for (const o of d.options) L.push("- **" + o.label + "**（选项 " + o.key + "）：" + o.pros_cons.trim());
  L.push("");
  L.push("## 5. 操作指令与全文路径", "");
  L.push("- 决策单全文：" + d.decisionPath, "- plan.md 索引：" + d.planPath + " §5", "- 终端命令（可直接复制）：");
  L.push("");
  L.push("    node tools/orchestrator.ts decide " + d.taskId + " --choice " + (d.options[0]?.key ?? "A") + ' --note "简短说明"', "");
  L.push("## 拍板记录", "");
  if (d.decided === undefined) L.push("（待拍板）");
  else L.push("- 选择：" + d.decided.choice + "（" + d.decided.action + "）", "- 说明：" + (d.decided.note === "" ? "（无）" : d.decided.note), "- 拍板人：" + d.decided.actor + "，" + formatLocalTime(d.decided.at));
  return L.join("\n") + "\n";
}

export interface ParsedDecisionDoc {
  title: string;
  taskId: string;
  gate: string;
  red: boolean;
  /** 五段正文与它们在文档里的起始行号（1 起） */
  sections: { name: string; body: string; line: number }[];
}

/** 从决策单文本取出标题与五段正文，供卡片渲染器使用 */
export function parseDecisionDoc(md: string): ParsedDecisionDoc {
  const lines = md.split("\n");
  const head = lines[0] ?? "";
  const taskId = /(T-\d{8}-[a-z0-9-]+)/.exec(head)?.[1] ?? "";
  const title = head.replace(/^#\s*/, "");
  const gate = /\*\*卡点类型：\*\*\s*([A-Z_]+)/.exec(md)?.[1] ?? "";
  const red = /🔴/.test(/\*\*卡点类型：\*\*[^\n]*/.exec(md)?.[0] ?? "");
  const sections: ParsedDecisionDoc["sections"] = [];
  let cur: { name: string; start: number; buf: string[] } | null = null;
  const flush = (): void => { if (cur !== null) sections.push({ name: cur.name, body: cur.buf.join("\n").trim(), line: cur.start }); };
  lines.forEach((l, i) => {
    const m = /^##\s+([1-5])\.\s*(.+)$/.exec(l);
    if (m !== null) { flush(); cur = { name: m[2]!.trim(), start: i + 1, buf: [] }; return; }
    if (/^##\s/.test(l)) { flush(); cur = null; return; }
    if (cur !== null) cur.buf.push(l);
  });
  flush();
  return { title, taskId, gate, red, sections };
}

// ---------------------------------------------------------------------------
// 详情文档
// ---------------------------------------------------------------------------

const PROBE_DIR_ENTRY_PRIORITY = ["README.md", "results.txt", "run_probes.mjs"] as const;
const PROBE_DIR_COLLAPSE_THRESHOLD = 3;

/**
 * 折叠 docs/tests/<子目录>/... 下过多的探针明细文件，避免 plan.md “相关产出”出现上百个平铺链接：
 * - 非 docs/tests/<子目录>/... 的路径（如顶层验收报告 docs/tests/*.md、交接单、任务日志）原样保留；
 * - 同一 docs/tests/<子目录> 下文件数 ≤ 3 时原样保留；
 * - 超过 3 个文件时，优先保留该子目录顶层的入口文件（README.md / results.txt / run_probes.mjs，最多 2 个），
 *   若均不存在则取字典序首条文件，并在首条入口上附带总文件数说明。
 */
export function summarizeTestLinks(links: readonly string[]): { path: string; note?: string }[] {
  const groups = new Map<string, string[]>();
  const order: ({ kind: "raw"; path: string } | { kind: "dir"; dir: string })[] = [];
  const seenRaw = new Set<string>();
  for (const raw of links) {
    const p = raw.trim();
    if (p === "") continue;
    const m = /^(docs\/tests\/[^/]+)\/(.+)$/.exec(p);
    if (m === null) {
      if (!seenRaw.has(p)) {
        seenRaw.add(p);
        order.push({ kind: "raw", path: p });
      }
      continue;
    }
    const dir = m[1]!;
    let list = groups.get(dir);
    if (list === undefined) {
      list = [];
      groups.set(dir, list);
      order.push({ kind: "dir", dir });
    }
    if (!list.includes(p)) list.push(p);
  }
  const out: { path: string; note?: string }[] = [];
  for (const item of order) {
    if (item.kind === "raw") {
      out.push({ path: item.path });
      continue;
    }
    const files = groups.get(item.dir)!;
    if (files.length <= PROBE_DIR_COLLAPSE_THRESHOLD) {
      for (const f of files) out.push({ path: f });
      continue;
    }
    const picked: string[] = [];
    for (const name of PROBE_DIR_ENTRY_PRIORITY) {
      const target = item.dir + "/" + name;
      if (files.includes(target)) {
        picked.push(target);
        if (picked.length >= 2) break;
      }
    }
    if (picked.length === 0) {
      const sorted = [...files].sort();
      picked.push(sorted[0]!);
    }
    picked.forEach((f, idx) => {
      out.push(idx === 0 ? { path: f, note: "共 " + files.length + " 个探针文件" } : { path: f });
    });
  }
  return out;
}

function renderStepEntry(entry: StepLogEntry, idx: number, bdir: string): string[] {
  const L: string[] = [];
  L.push("#### 步骤 " + idx + "：" + neutralizeAnchors(entry.title) + "（" + formatLocalTime(entry.at) + "）", "");
  L.push("- **做了什么**：" + neutralizeAnchors(entry.humanNote.replace(/\n+/g, " ").trim()));
  const specStr = formatModelSpec(entry.model, entry.effort);
  const cfg = specStr !== undefined ? entry.actor + "（" + specStr + "）" : entry.actor;
  const timing = "Agent 耗时 " + formatDurationMs(entry.agentMs) + " · 测试耗时 " + formatDurationMs(entry.testMs);
  const usage = formatUsageBrief(entry.usageDelta, entry.costUsdDelta, entry.turns);
  L.push("- **执行信息**：" + cfg + " · " + timing + (usage === "" ? "" : " · " + usage));
  const prod: string[] = [];
  if (entry.commit !== undefined && entry.commit !== "") prod.push("提交 `" + entry.commit + "`");
  for (const item of summarizeTestLinks(entry.links)) {
    const note = item.note ?? entry.linkNotes?.[item.path];
    prod.push("[" + item.path + "](" + rel(bdir, item.path) + ")" + (note === undefined || note === "" ? "" : "（" + neutralizeAnchors(note) + "）"));
  }
  if (prod.length > 0) L.push("- **相关产出**：" + prod.join(" · "));
  L.push("");
  return L;
}

function renderHumanLog(spec: BatchSpec, state: BatchState): string {
  const bdir = batchDirRel(spec.batch_id);
  const L: string[] = [];
  let any = false;
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    const logs = ts.stepLogs ?? [];
    if (logs.length === 0) continue;
    any = true;
    if (spec.tasks.length > 1) L.push("#### 任务 " + t.id + " · " + t.title, "");
    logs.forEach((entry, i) => L.push(...renderStepEntry(entry, i + 1, bdir)));
  }
  if (!any) L.push("（任务尚未完成任何步骤；每完成一个实施、门禁、验收或拍板步骤，编排器将在此自动追加人话记录与耗时/Token 账单。）");
  return L.join("\n").trimEnd();
}

/** 拆分任务告知项与流程摩擦（兼容旧 state 缓存里曾混入 unexpected 的【流程摩擦·...】条目） */
function splitNoticesAndFrictions(ts: TaskRunState): { notices: string[]; frictions: string[] } {
  const notices: string[] = [];
  const frictions: string[] = [];
  const seenN = new Set<string>();
  const seenF = new Set<string>();
  const pushF = (raw: string): void => {
    const clean = neutralizeAnchors(raw.trim());
    if (clean !== "" && !seenF.has(clean)) { seenF.add(clean); frictions.push(clean); }
  };
  for (const u of ts.unexpected) {
    const clean = neutralizeAnchors(u.trim());
    if (clean === "") continue;
    if (clean.startsWith("【流程摩擦")) { pushF(clean); continue; }
    if (!seenN.has(clean)) { seenN.add(clean); notices.push(clean); }
  }
  for (const f of ts.frictions ?? []) pushF(f);
  return { notices, frictions };
}

function renderHumanSummary(spec: BatchSpec, state: BatchState): string {
  const bdir = batchDirRel(spec.batch_id);
  const L: string[] = [];
  for (const t of spec.tasks) {
    const ts = state.tasks[t.id]!;
    const verdict = ts.state === "MERGED"
      ? "已完成并合入 " + spec.base_branch + "。"
      : ts.state === "READY_TO_MERGE"
        ? "独立验收与全量门禁全部通过" + (ts.reworkCount > 0 ? "（自动返工 " + ts.reworkCount + " 次）" : "") + ((ts.baselineTriageRounds ?? 0) > 0 ? "（主控 fuzz 缺陷基线分流 " + ts.baselineTriageRounds + " 次，未计返工）" : "") + "，分支 `" + (ts.branch ?? "orch/" + t.id) + "` 已推送，待合入 develop。"
        : ts.state === "BLOCKED_HUMAN"
          ? "当前等待你拍板（" + (ts.block === null ? "见决策单" : GATE_LABEL[ts.block.gate_type] + "：" + ts.block.title) + "）。"
          : ts.state === "BLUEPRINT_REVIEW"
            ? "当前等待你审阅 `.jni` 蓝图（" + (ts.block === null ? "见决策单" : ts.block.title) + "）。"
            : ts.state === "ABORTED"
              ? "已人工终止。"
              : "进行中（当前阶段：" + STAGE_LABEL[ts.state] + "）。";
    L.push("#### " + t.id + " · " + t.title, "");
    L.push("- **结论**：" + verdict);
    L.push("- **总耗时拆解**：" + formatTaskDurationSummary(ts));
    const usageText = formatTaskUsageTotals(ts);
    L.push("- **累计 Token 与费用**：" + (usageText === "" ? "暂无遥测记录" : usageText));
    if (spec.workflow === "std_factory" && ts.measurements["std_coder_metrics"] !== undefined && ts.measurements["std_coder_metrics"] !== "") {
      L.push("- **AI 编码器指标（Static/Functional Pass@1 与自愈）**：" + neutralizeAnchors(ts.measurements["std_coder_metrics"]));
    }
    const links = [
      "[任务日志](" + rel(bdir, "docs/log/tasks/" + t.id + ".md") + ")",
      "[交接单](" + rel(bdir, t.handoff_path) + ")",
      "[详细流水](runs/" + t.id + ".md)",
    ];
    L.push("- **详细文档**：" + links.join(" · "));
    const { notices, frictions } = splitNoticesAndFrictions(ts);
    if (notices.length === 0) {
      L.push("- **需你留意的任务事项**：无。");
    } else {
      L.push("- **需你留意的任务事项（共 " + notices.length + " 项）**：");
      for (const n of notices) L.push("  - " + n.replace(/\n/g, " "));
    }
    if (frictions.length > 0) {
      L.push("- **流程摩擦（供后续优化流程，共 " + frictions.length + " 项）**：");
      for (const f of frictions) L.push("  - " + f.replace(/\n/g, " "));
    }
    L.push("");
  }
  return L.join("\n").trimEnd();
}

function renderRunsDoc(spec: BatchSpec, t: TaskSpec, ts: TaskRunState): string {
  const L = [
    "# " + t.id + " 实施流水", "",
    "> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/" + t.id + ".md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。", "",
    "- 批次：" + spec.batch_id,
    "- 工作分支：" + (ts.branch ?? "—") + "；最新提交：" + (ts.lastCommit ?? "—"),
    "- 当前阶段：" + ts.state + "（" + STAGE_LABEL[ts.state] + "）；返工 " + ts.reworkCount + " 次；预检重试 " + ts.preflightRetries + " 次；第 0 步退回 " + ts.step0Fixes + " 次" + ((ts.baselineTriageRounds ?? 0) > 0 ? "；基线分流 " + ts.baselineTriageRounds + " 次" : ""),
    "- 耗时拆解：" + formatTaskDurationSummary(ts) + (formatTaskUsageTotals(ts) === "" ? "" : "；消耗：" + formatTaskUsageTotals(ts)), "",
    "## 状态迁移", "", "| 时间 | 从 | 到 | 说明 |", "| :-- | :-- | :-- | :-- |",
  ];
  for (const h of ts.history) L.push("| " + formatLocalTime(h.at) + " | " + (h.from ?? "—") + " | " + h.to + " | " + h.note.replace(/\|/g, "\\|").replace(/\n/g, " ") + " |");
  L.push("", "## 主控实测", "");
  if (spec.workflow === "std_factory" && ts.measurements["std_coder_metrics"] !== undefined && ts.measurements["std_coder_metrics"] !== "") {
    L.push("- AI 编码器指标（Pass@1 / 自愈）：" + ts.measurements["std_coder_metrics"]);
  }
  const ms = Object.entries(ts.measurements).filter(([k]) => !(spec.workflow === "std_factory" && k === "std_coder_metrics"));
  if (ms.length === 0 && (spec.workflow !== "std_factory" || ts.measurements["std_coder_metrics"] === undefined)) L.push("（暂无）");
  for (const [k, v] of ms) L.push("- " + k + "：" + v);
  const { notices, frictions } = splitNoticesAndFrictions(ts);
  if (notices.length > 0) { L.push("", "## 任务告知与需留意事项", ""); for (const n of notices) L.push("- " + n); }
  if (frictions.length > 0) { L.push("", "## 流程摩擦", ""); for (const f of frictions) L.push("- " + f); }
  return L.join("\n") + "\n";
}

function renderIssuesDoc(t: TaskSpec, ts: TaskRunState): string {
  const L = ["# " + t.id + " 问题台账详情", "", "> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。", ""];
  if (ts.issues.length === 0) L.push("（暂无）");
  ts.issues.forEach((is, i) => L.push("## P" + (i + 1) + "：" + is.kind, "", "- 发现于：" + is.stage + "，" + formatLocalTime(is.at), "- 现象：" + is.text.replace(/\n/g, "\n  "), ""));
  return L.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// 总入口
// ---------------------------------------------------------------------------

export interface SyncInput {
  /** 写入根：当前任务的 worktree（随 orch/<TaskID> 提交推送） */
  root: string;
  spec: BatchSpec;
  state: BatchState;
  baseRef: string;
  /** 当前任务（其 issues/、runs/ 详情写入 root）；null 只重写 plan.md */
  current: string | null;
  /**
   * root 是否是 current 的任务分支 worktree（默认 true：current 的“当前状态”按分支内交接单推导为进行中）。
   * 收口后在基准分支上同步时传 false：仍写 current 的详情，但状态与其他任务一样按基准分支上的 git 事实推导。
   */
  onTaskBranch?: boolean;
}

function writeIfChanged(root: string, relPath: string, text: string, changed: string[]): void {
  const p = join(root, relPath);
  const cur = existsSync(p) ? readFileSync(p, "utf8") : null;
  if (cur === text) return;
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
  changed.push(relPath);
}

function defaultV11Plan(batchId: string): string {
  return [
    "# 批次 `" + batchId + "` 计划与执行记录", "",
    "> **阅读导引：** 前半部分为 **Agent 与工具使用的精简索引**；负责人请直接看文末 **附录（给人看的任务说明与实施过程）**。", "",
    "## 第一部分：Agent 与工具索引", "",
    "### 1. 任务总表", "", "<!-- ORCH:BEGIN:tasks -->", "<!-- ORCH:END:tasks -->", "",
    "### 2. 问题与待办索引", "", "<!-- ORCH:BEGIN:issues_index -->", "<!-- ORCH:END:issues_index -->", "",
    "### 3. 人工决策记录", "", "<!-- ORCH:BEGIN:decisions_index -->", "<!-- ORCH:END:decisions_index -->", "",
    "---", "",
    "## 附录：给人看的任务说明与实施过程", "",
    "### 附 1. 任务目标、背景与实施方案", "",
    "（由规划线与用户对齐后用通俗人话填写背景、方案与详细文档链接；编排器永不覆盖本节。）", "",
    "### 附 2. 实施与验收过程（按步骤自动追加）", "", "<!-- ORCH:BEGIN:human_log -->", "<!-- ORCH:END:human_log -->", "",
    "### 附 3. 最终结果与需你留意的事", "", "<!-- ORCH:BEGIN:human_summary -->", "<!-- ORCH:END:human_summary -->", "",
  ].join("\n");
}

/** 重写 plan.md 的锚点区块与当前任务的详情文档；兼容 V1 旧版与 V1.1 两段式，绝不覆盖静态说明区（§1 / 附 1） */
export function syncPlan(inp: SyncInput): string[] {
  const { root, spec, state } = inp;
  const changed: string[] = [];
  const bdir = batchDirRel(spec.batch_id);
  const planRel = bdir + "/plan.md";
  const planPath = join(root, planRel);
  const existed = existsSync(planPath);
  let text = existed ? readFileSync(planPath, "utf8") : defaultV11Plan(spec.batch_id);
  const isV1 = existed && (
    text.includes("<!-- ORCH:BEGIN:checklist -->") ||
    text.includes("<!-- ORCH:BEGIN:runs_index -->") ||
    /^##\s+2\.\s+实施步骤/m.test(text)
  );
  const st = ticketStates(root, spec, inp.baseRef, inp.onTaskBranch === false ? null : inp.current);
  if (isV1) {
    text = upsertAnchor(text, "tasks", renderTasks(spec, state, st), { num: 2, heading: "实施步骤与任务总表" });
    text = upsertAnchor(text, "checklist", renderChecklist(spec, state), { num: 3, heading: "逐任务步骤检查清单" });
    text = upsertAnchor(text, "issues_index", renderIssues(spec, state), { num: 4, heading: "问题台账索引" });
    text = upsertAnchor(text, "decisions_index", renderDecisions(spec, state), { num: 5, heading: "决策清单索引" });
    text = upsertAnchor(text, "runs_index", renderRuns(spec, state), { num: 6, heading: "任务流水索引" });
  } else {
    text = upsertAnchor(text, "tasks", renderTasks(spec, state, st), { prefix: "###", heading: "1. 任务总表" });
    text = upsertAnchor(text, "issues_index", renderIssues(spec, state), { prefix: "###", heading: "2. 问题与待办索引" });
    text = upsertAnchor(text, "decisions_index", renderDecisions(spec, state), { prefix: "###", heading: "3. 人工决策记录" });
  }
  if (!text.includes("## 附录：给人看的任务说明与实施过程") && !text.includes("<!-- ORCH:BEGIN:human_log -->")) {
    text = text.replace(/\s+$/, "") + "\n\n---\n\n## 附录：给人看的任务说明与实施过程\n";
  }
  text = upsertAnchor(text, "human_log", renderHumanLog(spec, state), { prefix: "###", heading: "附 2. 实施与验收过程（按步骤自动追加）" });
  text = upsertAnchor(text, "human_summary", renderHumanSummary(spec, state), { prefix: "###", heading: "附 3. 最终结果与需你留意的事" });
  writeIfChanged(root, planRel, text.replace(/\s+$/, "") + "\n", changed);
  if (inp.current !== null) {
    const t = spec.tasks.find((x) => x.id === inp.current);
    const ts = state.tasks[inp.current];
    if (t !== undefined && ts !== undefined) {
      writeIfChanged(root, bdir + "/runs/" + t.id + ".md", renderRunsDoc(spec, t, ts), changed);
      writeIfChanged(root, bdir + "/issues/" + t.id + ".md", renderIssuesDoc(t, ts), changed);
    }
  }
  return changed;
}

/** 写（或更新）一份决策单，返回其相对路径（相对 root） */
export function writeDecisionDoc(root: string, d: DecisionDocInput): string {
  const relPath = batchDirRel(d.batchId) + "/decisions/" + d.taskId + "_Q" + d.question + ".md";
  const changed: string[] = [];
  writeIfChanged(root, relPath, renderDecisionDoc(d), changed);
  return relPath;
}
