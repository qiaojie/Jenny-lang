// ============================================================================
// notifier_lark —— Lark 单向卡片渲染与发送（设计 §5.1～§5.2）
//
//   · Webhook 地址从协作规范 docs/rules/agent_collaboration.md §1 Agent 表的 lark-webhook 列读取，按发出通知的角色选；
//     安全由 Lark 侧 IP 白名单保证；可选 JENNY_LARK_SECRET：开启签名校验时附加 timestamp 与 sign（HMAC-SHA256，key = timestamp + "\n" + secret）
//   · 模板 A（🟠 决策卡 / 🔴 熔断卡，5 段完整信息，直接由 decisions/<TaskID>_Q<k>.md 渲染）与模板 B（🟢 完成摘要卡，4 行以内）
//   · 外发隐私防线：Lark 是外部服务，卡片只放文字摘要、论据对比、实测数字与仓库内路径——
//     源码块、unified diff、多行代码围栏一律剥离；超长内容（> 2500 字）保留核心论据，并附决策单路径与行号定位
//   · 发送失败不抛出（返回 {ok:false}），由调用方记日志；日志、错误信息与外发请求体（卡片正文）里的 Webhook Token 与密钥一律脱敏
// ============================================================================

import { createHmac } from "node:crypto";
import { splitRow } from "../preflight.ts";
import { GATE_LABEL, parseDecisionDoc } from "./plan_sync.ts";
import { redact, redactDeep } from "./redact.ts";
import type { GateType, LarkCard, LarkMessage, Notifier } from "./types.ts";

export const CARD_MAX_CHARS = 2500;

// ---------------------------------------------------------------------------
// Webhook 地址
// ---------------------------------------------------------------------------

/** 解析协作规范 §1 Agent 表：标识 → lark-webhook（空缺的不收） */
export function parseAgentWebhooks(agentTableText: string): Map<string, string> {
  const out = new Map<string, string>();
  const start = agentTableText.search(/^## 1\./m);
  if (start < 0) return out;
  const rest = agentTableText.slice(start + 3);
  const next = rest.search(/^## /m);
  const sec = next < 0 ? rest : rest.slice(0, next);
  for (const line of sec.split("\n")) {
    if (!/^\|\s*\x60[a-z0-9-]+\x60\s*\|/.test(line)) continue;
    const cells = splitRow(line);
    const id = /^\x60([a-z0-9-]+)\x60$/.exec((cells[0] ?? "").trim())?.[1];
    const url = (cells[4] ?? "").trim();
    if (id !== undefined && /^https:\/\//.test(url)) out.set(id, url);
  }
  return out;
}

/** 签名：Lark 自定义机器人规则，string_to_sign = timestamp + "\n" + secret，对空消息做 HMAC-SHA256，再 base64 */
export function larkSign(secret: string, timestamp: string): string {
  return createHmac("sha256", timestamp + "\n" + secret).update("").digest("base64");
}

// ---------------------------------------------------------------------------
// 外发内容清洗
// ---------------------------------------------------------------------------

const DIFF_HEAD_RE = /^(diff --git |index [0-9a-f]{6,}\.\.[0-9a-f]{6,}|--- (a\/|\/dev\/null)|\+\+\+ (b\/|\/dev\/null)|new file mode |deleted file mode |similarity index |rename (from|to) |Binary files )/;

/** 剥离源码围栏（三个反引号起止）与 unified diff；返回清洗后的文本。占位说明里不含围栏或 diff 标记 */
export function stripCodeAndDiff(text: string, pointer = "仓库文档"): { text: string; removed: number } {
  const out: string[] = [];
  let removed = 0;
  let inFence = false;
  let inHunk = false;
  for (const raw of text.split("\n")) {
    const l = raw.replace(/\r$/, "");
    if (/^\s*(\x60{3,}|~{3,})/.test(l)) {
      if (!inFence) { inFence = true; removed++; out.push("（已省略一段代码块，原文见" + pointer + "）"); } else inFence = false;
      continue;
    }
    if (inFence) continue;
    if (DIFF_HEAD_RE.test(l) || /^@@ .* @@/.test(l)) {
      if (!inHunk) { removed++; out.push("（已省略一段 diff，原文见" + pointer + "）"); }
      inHunk = true;
      continue;
    }
    if (inHunk) {
      if (/^[+\- \\]/.test(l) && l !== "") continue;
      inHunk = false;
    }
    out.push(l);
  }
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
}

/** 超长截断：按行保留到 max 字，附决策单路径与行号定位 */
export function fitText(text: string, max: number, docPath: string, line: number): string {
  if (text.length <= max) return text;
  const kept: string[] = [];
  let n = 0;
  for (const l of text.split("\n")) {
    if (n + l.length + 1 > max) break;
    kept.push(l);
    n += l.length + 1;
  }
  return kept.join("\n") + "\n……（超长，已截断；全文见 " + docPath + " 第 " + line + " 行起）";
}

const LARK_TAG_RE = /^<\/?(?:at|font|text_tag)\b[^>]*>/i;
const IDENT_PREFIX_RE = /[A-Za-z0-9_.:]/;

function wrapGenericsOutsideCode(seg: string): string {
  let out = "";
  let i = 0;
  while (i < seg.length) {
    if (seg[i] !== "<") { out += seg[i]!; i++; continue; }
    // 保留飞书自带的 <at> / <font> / <text_tag> 标签
    const tagMatch = LARK_TAG_RE.exec(seg.slice(i));
    if (tagMatch !== null) { out += tagMatch[0]; i += tagMatch[0].length; continue; }
    // 比较运算符（< 后紧跟空格、= 或换行）不当泛型
    const nextCh = seg[i + 1];
    if (nextCh === undefined || nextCh === " " || nextCh === "\t" || nextCh === "\n" || nextCh === "=") {
      out += "<"; i++; continue;
    }
    // 按尖括号深度扫描，找到与当前 < 配对的最外层 >（支持任意层嵌套，如 Vec<Option<T>>、A<B<C<D>>>）
    let depth = 0;
    let j = i;
    let matchedEnd = -1;
    while (j < seg.length) {
      const ch = seg[j]!;
      if (ch === "\n" || ch === "`") break;
      if (ch === "<") depth++;
      else if (ch === ">") {
        depth--;
        if (depth === 0) { matchedEnd = j; break; }
      }
      j++;
    }
    if (matchedEnd < 0 || seg[matchedEnd - 1] === " " || seg[matchedEnd - 1] === "\t") {
      out += "<"; i++; continue;
    }
    // 回溯紧贴 < 左侧的标识符 / 路径前缀（如 Vec、W、impl、a.W），整段作为一个行内代码跨度包裹
    let prefixStart = out.length;
    while (prefixStart > 0 && IDENT_PREFIX_RE.test(out[prefixStart - 1]!)) prefixStart--;
    const prefix = out.slice(prefixStart);
    out = out.slice(0, prefixStart) + "`" + prefix + seg.slice(i, matchedEnd + 1) + "`";
    i = matchedEnd + 1;
  }
  return out;
}

/**
 * 清洗 lark_md 文本：
 *   1) 对不在反引号代码跨度内的 <...> 泛型尖括号（含任意层嵌套，如 W<T>、Vec<Option<T>>、W<W<T>>、A<B<C<D>>>、
 *      impl<U: A | B>、W<a.A>）整段用行内反引号包裹，防止飞书客户端把泛型尖括号当 HTML 标签吞掉；
 *   2) 清理末尾或句间多余重复标点（。。 → 。、；。 → 。）。
 */
export function sanitizeLarkMd(text: string): string {
  const parts = text.split(/(\x60[^\x60]*\x60)/g);
  const out = parts.map((p, i) => {
    if (i % 2 === 1) return p; // 已在行内反引号内，原样保留
    return wrapGenericsOutsideCode(p)
      .replace(/。{2,}/g, "。")
      .replace(/[;；]\s*。/g, "。");
  });
  return out.join("");
}

// ---------------------------------------------------------------------------
// 卡片
// ---------------------------------------------------------------------------

const md = (content: string): Record<string, unknown> => ({ tag: "div", text: { tag: "lark_md", content: sanitizeLarkMd(content) } });

function card(title: string, template: "orange" | "red" | "green" | "blue", elements: Record<string, unknown>[]): LarkCard {
  return { msg_type: "interactive", card: { config: { wide_screen_mode: true }, header: { title: { tag: "plain_text", content: title }, template }, elements } };
}

export interface DecisionCardOpts {
  /** 决策单全文（decisions/<TaskID>_Q<k>.md） */
  docText: string;
  /** 决策单在仓库内的路径（卡片里给路径与行号） */
  docPath: string;
  gate: GateType;
  red: boolean;
}

/** 模板 A：🟠 决策卡 / 🔴 熔断卡。5 段正文来自决策单；每段先剥离代码与 diff，再限长 */
export function renderDecisionCard(o: DecisionCardOpts): LarkCard {
  const doc = parseDecisionDoc(o.docText);
  const title = (o.red ? "【熔断暂停 / 🔴】" : "【需决策 / 🟠】") + doc.taskId + " · " + GATE_LABEL[o.gate];
  const els: Record<string, unknown>[] = [];
  const perSection = Math.floor(CARD_MAX_CHARS / 3);
  doc.sections.forEach((s, i) => {
    const cleaned = stripCodeAndDiff(s.body, o.docPath).text;
    // 第 5 段（操作指令）不截断：命令必须完整可复制
    const body = i === 4 ? cleaned : fitText(cleaned, perSection, o.docPath, s.line);
    els.push(md("**" + (i + 1) + ". " + s.name + "**\n" + body));
    if (i < doc.sections.length - 1) els.push({ tag: "hr" });
  });
  return card(title, o.red ? "red" : "orange", els);
}

export interface StartCardOpts {
  taskId: string;
  title: string;
  implSummary: string;
  acceptSummary: string;
  planPath: string;
}

/** 模板 C：🔵 任务开工卡（3 行） */
export function renderStartCard(o: StartCardOpts): LarkCard {
  const lines = [
    "**做什么**：" + stripCodeAndDiff(o.title).text.replace(/\n/g, " "),
    "**配置**：实施 " + o.implSummary + " · 验收 " + o.acceptSummary,
    "**详情**：" + o.planPath,
  ];
  return card("【任务开工 / 🔵】" + o.taskId, "blue", [md(lines.join("\n"))]);
}

export interface HandoverCardOpts {
  taskId: string;
  stageLabel: string;
  agentSummary: string;
  goal: string;
  planPath: string;
}

/** 模板 D：🔵 Agent 接手短通知（3 行） */
export function renderHandoverCard(o: HandoverCardOpts): LarkCard {
  const lines = [
    "**接手方**：" + o.agentSummary,
    "**本步目标**：" + stripCodeAndDiff(o.goal).text.replace(/\s+/g, " ").trim().slice(0, 120),
    "**实时进度**：" + o.planPath,
  ];
  return card("【接手 / 🔵】" + o.taskId + " · " + o.stageLabel, "blue", [md(lines.join("\n"))]);
}

export interface DoneCardOpts {
  taskId: string;
  title: string;
  /** 人话说明做了什么（1～2 句，缺省回退 title） */
  whatDone?: string;
  /** 例 "40/40"（预演合并 regress --full --with-cli） */
  regress?: string;
  /** 兼容 V1 字段 */
  fuzz?: string;
  reworkCount?: number;
  durationText?: string;
  usageText?: string;
  branch: string;
  batchId: string;
  planPath?: string;
  /** 任务告知 / 需留意事项（不含流程摩擦）；空时省略“需留意”整段 */
  unexpected: readonly string[];
  /** 可选：本单记录的流程摩擦条数（>0 时在末尾轻提示一句，不挤占“需留意”正文） */
  frictionCount?: number;
  /** true = 已由验收收口自动合入本地 develop 并更新 plan.md（未推送） */
  mergedLocally?: boolean;
  /** 本地基准分支名（默认 develop） */
  localBase?: string;
}

function shortenNote(raw: string, max = 100): string {
  const cleaned = stripCodeAndDiff(raw).text.replace(/\s+/g, " ").replace(/。+$/, "").trim();
  if (cleaned.length <= max) return cleaned;
  return cleaned.slice(0, max - 1).trimEnd() + "…";
}

/** 模板 B：🟢 任务完成摘要卡（V1.1 瘦身版：高信息密度、无预期外省略“需留意”） */
export function renderDoneCard(o: DoneCardOpts): LarkCard {
  const what = stripCodeAndDiff(o.whatDone !== undefined && o.whatDone.trim() !== "" ? o.whatDone : o.title).text.replace(/\s+/g, " ").trim();
  const detailParts: string[] = [];
  if (o.regress !== undefined && o.regress !== "") detailParts.push("regress " + o.regress);
  if (o.reworkCount !== undefined && o.reworkCount > 0) detailParts.push("自动返工 " + o.reworkCount + " 次");
  const resultLine = "**结果**：独立验收与全量门禁全部符合预期" + (detailParts.length > 0 ? "（" + detailParts.join("，") + "）" : "") + "。";
  const lines: string[] = [
    "**做了什么**：" + what,
    resultLine,
  ];
  if (o.durationText !== undefined || o.usageText !== undefined) {
    const parts = [o.durationText, o.usageText].filter((x): x is string => x !== undefined && x !== "");
    if (parts.length > 0) lines.push("**耗时与消耗**：" + parts.join(" · "));
  }
  const deduped: string[] = [];
  const seen = new Set<string>();
  let extraFrictions = 0;
  for (const u of o.unexpected) {
    if (u.trimStart().startsWith("【流程摩擦")) { extraFrictions++; continue; }
    const s = shortenNote(u, 100);
    if (s !== "" && !seen.has(s)) { seen.add(s); deduped.push(s); }
  }
  if (deduped.length > 0) {
    const items = deduped.slice(0, 3).map((s, i) => (i + 1) + ") " + s).join("；");
    lines.push("**需留意**：" + items + (deduped.length > 3 ? "（共 " + deduped.length + " 项，其余见 plan.md 附 3）" : "") + "。");
  }
  const fCount = (o.frictionCount ?? 0) + extraFrictions;
  if (fCount > 0) {
    lines.push("**流程摩擦**：本单记录 " + fCount + " 条（供后续优化流程，详见 plan.md 附 3）。");
  }
  const planPath = o.planPath ?? "docs/orchestrator/batches/" + o.batchId + "/plan.md";
  const localBase = o.localBase ?? "develop";
  lines.push(
    o.mergedLocally === true
      ? "**合入状态**：已合入本地 " + localBase + " 并更新 plan.md（未推送，可随时 git push origin " + localBase + "）· 详情见 " + planPath
      : "**合并分支**：" + o.branch + " → " + localBase + " · 详情见 " + planPath,
  );
  return card("【验收通过 / 🟢】" + o.taskId + " · " + o.title, "green", [md(lines.join("\n"))]);
}

export interface WatchdogCardOpts {
  batchId: string;
  kindLabel: string;
  detail: string;
  taskId: string | null;
  stage: string | null;
  pid: number;
  logPath: string;
}

export interface TimeoutWarningCardOpts {
  batchId: string;
  taskId: string;
  stageLabel: string;
  agentSummary: string;
  elapsedText: string;
  graceText: string;
  pid?: number;
  planPath: string;
}

/** 超时预警 🟠 卡片：先通知用户并进入宽限期，用户可主动立即熔断或延长，宽限期满无操作再自动熔断 */
export function renderTimeoutWarningCard(o: TimeoutWarningCardOpts): LarkCard {
  const lines = [
    "**当前状态**：" + o.agentSummary + " 已持续运行 **" + o.elapsedText + "**，达到超时阈值（进程仍在继续运行，暂未熔断" + (o.pid === undefined ? "" : "，PID " + o.pid) + "）。",
    "**立即熔断**：`node tools/orchestrator.ts timeout " + o.taskId + " --kill`（立即终止子进程并转人工决策，保留现场）",
    "**继续延长**：`node tools/orchestrator.ts timeout " + o.taskId + " --extend 1800`（再宽限 30 分钟；或改其他秒数）",
    "**自动兜底**：若超过 **" + o.graceText + "** 未操作且进程仍未自行完成，编排器将自动终止并熔断。",
    "**实时进度**：" + o.planPath,
  ];
  return card("【运行超时预警 / 🟠】" + o.taskId + " · " + o.stageLabel, "orange", [md(lines.join("\n"))]);
}

export interface RateLimitCardOpts {
  taskId: string;
  stageLabel: string;
  agentSummary: string;
  /** CLI 原始提示 */
  message: string;
  /** 自动续跑时刻（本地时间文本） */
  untilText: string;
  waits: number;
  maxWaits: number;
  planPath: string;
}

/** 额度上限 🟠 等待卡（T-20261202-orch-rate-limit-wait）：不熔断，到点自动续跑 */
export function renderRateLimitCard(o: RateLimitCardOpts): LarkCard {
  const lines = [
    "**当前状态**：" + o.agentSummary + " 撞上额度上限（" + stripCodeAndDiff(o.message).text.replace(/\n/g, " ") + "），已暂停调用，**不算返工、不熔断**。",
    "**自动续跑**：编排器将在 **" + o.untilText + "** 后续接原会话继续（第 " + o.waits + " 次等待，上限 " + o.maxWaits + " 次）。",
    "**需要立即处理**：停掉后台进程，或 `node tools/orchestrator.ts abort " + o.taskId + " --reason \"…\"`。",
    "**实时进度**：" + o.planPath,
  ];
  return card("【额度上限 · 自动等待 / 🟠】" + o.taskId + " · " + o.stageLabel, "orange", [md(lines.join("\n"))]);
}

/** 看门狗 / 崩溃 🔴 报警卡 */
export function renderWatchdogCard(o: WatchdogCardOpts): LarkCard {
  const lines = [
    "**异常现象**：" + stripCodeAndDiff(o.detail).text.replace(/\n/g, " "),
    "**最后位置**：任务 " + (o.taskId ?? "—") + " · 阶段 " + (o.stage ?? "—"),
    "**进程与日志**：PID " + o.pid + " · 日志 `" + o.logPath + "`",
    "**恢复命令**：`node tools/orchestrator.ts status " + o.batchId + "` / `node tools/orchestrator.ts run " + o.batchId + "`",
  ];
  return card("【看门狗告警 / 🔴】" + o.batchId + " · " + o.kindLabel, "red", [md(lines.join("\n"))]);
}

// ---------------------------------------------------------------------------
// 发送
// ---------------------------------------------------------------------------

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface LarkNotifierOptions {
  /** 协作规范全文，或返回全文的函数（每次发送时读，Agent 表改了立即生效） */
  agentTable: string | (() => string);
  fetchImpl?: FetchLike;
  /** 可选签名密钥；缺省读环境变量 JENNY_LARK_SECRET */
  secret?: string;
  now?: () => number;
  log?: (s: string) => void;
}

export class LarkNotifier implements Notifier {
  private readonly o: LarkNotifierOptions;
  constructor(o: LarkNotifierOptions) {
    this.o = o;
  }

  async send(msg: LarkMessage): Promise<{ ok: boolean; error?: string }> {
    const table = typeof this.o.agentTable === "function" ? this.o.agentTable() : this.o.agentTable;
    const hooks = parseAgentWebhooks(table);
    const url = hooks.get(msg.agentId);
    const log = this.o.log ?? ((): void => undefined);
    if (url === undefined) { const e = "Agent 表里 " + msg.agentId + " 没有登记 lark-webhook，卡片未发送"; log(e); return { ok: false, error: e }; }
    const secret = this.o.secret ?? process.env["JENNY_LARK_SECRET"];
    const extra = secret === undefined || secret === "" ? [] : [secret];
    // 外发请求体同样脱敏：决策单 / 异常堆栈里万一混进 Webhook 地址或密钥明文，不能原样发往外部服务。
    // 只处理卡片正文（payload.card）；msg_type 与稍后加上的 timestamp / sign（Base64 签名）不碰。
    const payload: LarkCard = { ...msg.payload, card: redactDeep(msg.payload.card, extra) };
    if (extra.length > 0) {
      const ts = String(Math.floor((this.o.now ?? Date.now)() / 1000));
      payload.timestamp = ts;
      payload.sign = larkSign(secret!, ts);
    }
    const f: FetchLike = this.o.fetchImpl ?? ((u, init) => fetch(u, init));
    try {
      const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await r.text();
      if (!r.ok) { const e = redact("Lark 返回 HTTP " + r.status + "：" + body.slice(0, 200), extra); log(e); return { ok: false, error: e }; }
      let code = 0;
      try { const j = JSON.parse(body) as { code?: number; StatusCode?: number }; code = j.code ?? j.StatusCode ?? 0; } catch { /* 非 JSON 响应按成功处理 */ }
      if (code !== 0) { const e = "Lark 业务码 " + code + "：" + redact(body.slice(0, 200), extra); log(e); return { ok: false, error: e }; }
      log("已发送 Lark 卡片（" + msg.agentId + " · " + msg.kind + " · " + msg.taskId + "）");
      return { ok: true };
    } catch (err) {
      const e = redact("Lark 发送失败：" + String(err), extra);
      log(e);
      return { ok: false, error: e };
    }
  }
}

/** 内存收集器：单测与演练用，不发任何外网请求 */
export class MemoryNotifier implements Notifier {
  readonly sent: LarkMessage[] = [];
  async send(msg: LarkMessage): Promise<{ ok: boolean }> {
    this.sent.push(msg);
    return { ok: true };
  }
}

/** 卡片 payload 序列化成一个串（单测断言“不含源码 / diff”用） */
export function cardText(c: LarkCard): string {
  return JSON.stringify(c);
}
