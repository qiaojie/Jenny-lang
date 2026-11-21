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

// ---------------------------------------------------------------------------
// 卡片
// ---------------------------------------------------------------------------

const md = (content: string): Record<string, unknown> => ({ tag: "div", text: { tag: "lark_md", content } });

function card(title: string, template: "orange" | "red" | "green", elements: Record<string, unknown>[]): LarkCard {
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

export interface DoneCardOpts {
  taskId: string;
  title: string;
  /** 例 "40/40"（预演合并 regress --full --with-cli） */
  regress: string;
  /** 例 "新种子 fuzz 0/0" 或 "改动未触及检查器，未跑 fuzz" */
  fuzz: string;
  branch: string;
  batchId: string;
  /** 预期外情况；空 = 无预期外情况（最多取前 3 条） */
  unexpected: readonly string[];
}

/** 模板 B：🟢 任务完成摘要卡，4 行以内 */
export function renderDoneCard(o: DoneCardOpts): LarkCard {
  const un = o.unexpected.length === 0 ? "**无预期外情况**。" : o.unexpected.slice(0, 3).map((u, i) => (i + 1) + ") " + stripCodeAndDiff(u).text.replace(/\n/g, " ")).join("；") + "。";
  const lines = [
    "**结论**：已通过独立验收与预演合并门禁（regress --full --with-cli " + o.regress + "，" + o.fuzz + "），工作分支 " + o.branch + " 已推送至 GitHub。",
    "**预期外情况**：" + un,
    "**下一步**：请你在 GitHub 或本地审阅并将 " + o.branch + " 合并推送到 develop；合入后执行 node compiler/tools/orchestrator.ts run " + o.batchId + "（自动识别 origin/develop 已包含本单并推进下一单）。",
  ];
  return card("【验收通过 / 🟢】" + o.taskId + " · " + o.title, "green", [md(lines.join("\n"))]);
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
