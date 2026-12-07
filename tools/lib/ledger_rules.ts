// ============================================================================
// ledger_rules —— 叶子模块：台账解析与“只追加”校验（不导入任何 tools/ 入口模块）
//
// 从 preflight.ts 拆出（T-20261126-orch-acceptance-self-commit 返工 R1），供 preflight 第 4、7 项、
// accept_rules.ts（pre-commit 钩子与编排器收单）共用；preflight.ts 原样再导出。
// ============================================================================

/** 按未转义的竖线切分表格行；\| 属于单元格内容，原样保留 */
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "\\" && i + 1 < line.length) { cur += c + line[i + 1]!; i++; continue; }
    if (c === "|") { cells.push(cur); cur = ""; continue; }
    cur += c;
  }
  cells.push(cur);
  // 行首、行尾的竖线各带来一个空单元格
  if (cells.length > 0 && cells[0]!.trim() === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1]!.trim() === "") cells.pop();
  return cells.map((x) => x.trim());
}

export interface LedgerRow {
  readonly id: string;
  readonly line: number;
  readonly status: string;
  readonly kind?: "table" | "card";
}

interface ParsedLedgerDoc {
  readonly rows: Map<string, LedgerRow>;
  readonly summaryIds: Map<string, number>;
  readonly cardIds: Map<string, number>;
  readonly duplicateSummaryIds: { id: string; line: number }[];
  readonly duplicateCardIds: { id: string; line: number }[];
  readonly emptyTraceCards: { id: string; line: number }[];
  readonly hasSummarySection: boolean;
  readonly hasDetailSection: boolean;
}

const TABLE_ID_RE = /^\|\s*(?:\[\*\*([A-Z]{1,3}-?\d+)\*\*\]\([^)]*\)|\*\*([A-Z]{1,3}-?\d+)\*\*)\s*\|/;
const CARD_HEAD_RE = /^###\s+([A-Z]{1,3}-?\d+)(?:$|\s|[:：])/;
const TRACE_HEAD_RE = /^-\s+\*\*状态轨迹\*\*\s*[：:]\s*(.*)$/;
export const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

/**
 * 解析台账文档，同时支持两种形态：
 * 1. 卡片模式（`compiler.md`、`compiler_archive.md`、`spec_gap_ledger.md`、`spec_gap_ledger_archive.md`：`## 总览` 精简表 + `## 条目详情` 下的 `### <ID>` 卡片）：
 *    以卡片内 `- **状态轨迹**：` 下的列表项为只追加真值源，总览表的短状态 / 排期允许更新；
 * 2. 纯表格模式（`## 临时措施` 等）：
 *    以 `| **<ID>** | ... | <状态> |` 表格行最后一列为只追加真值源。
 */
function parseLedgerDocument(text: string): ParsedLedgerDoc {
  const tableRows = new Map<string, LedgerRow>();
  const summaryTableRows = new Map<string, LedgerRow>();
  const cardRows = new Map<string, LedgerRow>();
  const summaryIds = new Map<string, number>();
  const cardIds = new Map<string, number>();
  const duplicateSummaryIds: { id: string; line: number }[] = [];
  const duplicateCardIds: { id: string; line: number }[] = [];
  const emptyTraceCards: { id: string; line: number }[] = [];
  let hasSummarySection = false;
  let hasDetailSection = false;
  let section = "";
  let fenceChar = "";
  let fenceLen = 0;

  interface ActiveCard {
    id: string;
    line: number;
    inTrace: boolean;
    traceParts: string[];
  }
  let curCard: ActiveCard | null = null;
  const flushCard = (): void => {
    if (curCard === null) return;
    const status = curCard.traceParts.join(" ").trim();
    if (status === "") emptyTraceCards.push({ id: curCard.id, line: curCard.line });
    if (!cardRows.has(curCard.id)) {
      cardRows.set(curCard.id, { id: curCard.id, line: curCard.line, status, kind: "card" });
    }
    curCard = null;
  };

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ln = i + 1;
    const fm = FENCE_RE.exec(line);
    if (fm !== null) {
      const marker = fm[1]!;
      if (fenceChar === "") { fenceChar = marker[0]!; fenceLen = marker.length; continue; }
      if (marker[0] === fenceChar && marker.length >= fenceLen && line.trim() === marker) {
        fenceChar = ""; fenceLen = 0; continue;
      }
    }
    if (fenceChar !== "") continue;

    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2 !== null) {
      flushCard();
      section = h2[1]!.trim();
      if (section.startsWith("总览")) hasSummarySection = true;
      if (section.startsWith("条目详情")) hasDetailSection = true;
      continue;
    }

    const h3 = CARD_HEAD_RE.exec(line);
    if (h3 !== null) {
      flushCard();
      const id = h3[1]!;
      if (cardIds.has(id)) duplicateCardIds.push({ id, line: ln });
      else cardIds.set(id, ln);
      curCard = { id, line: ln, inTrace: false, traceParts: [] };
      continue;
    }

    if (curCard !== null) {
      const tm = TRACE_HEAD_RE.exec(line);
      if (tm !== null) {
        curCard.inTrace = true;
        const inline = tm[1]!.trim();
        if (inline !== "") curCard.traceParts.push(inline);
        continue;
      }
      if (curCard.inTrace) {
        const bm = /^[ \t]+-\s+(.*)$/.exec(line);
        if (bm !== null) {
          const item = bm[1]!.trim();
          if (item !== "") curCard.traceParts.push(item);
          continue;
        }
        if (/^[ \t]+\S/.test(line)) {
          if (curCard.traceParts.length > 0) curCard.traceParts[curCard.traceParts.length - 1] += " " + line.trim();
          else curCard.traceParts.push(line.trim());
          continue;
        }
        if (line.trim() === "") continue;
        curCard.inTrace = false;
      }
      continue;
    }

    const rm = TABLE_ID_RE.exec(line);
    if (rm !== null) {
      const id = (rm[1] ?? rm[2])!;
      const cells = splitRow(line);
      if (cells.length < 2) continue;
      const row: LedgerRow = { id, line: ln, status: cells[cells.length - 1]!, kind: "table" };
      if (section.startsWith("总览")) {
        if (summaryIds.has(id)) duplicateSummaryIds.push({ id, line: ln });
        else summaryIds.set(id, ln);
        summaryTableRows.set(id, row);
      } else {
        tableRows.set(id, row);
      }
    }
  }
  flushCard();

  const rows = new Map<string, LedgerRow>();
  for (const [id, r] of tableRows) rows.set(id, r);
  if (!hasDetailSection) {
    for (const [id, r] of summaryTableRows) rows.set(id, r);
  }
  for (const [id, r] of cardRows) rows.set(id, r);

  return { rows, summaryIds, cardIds, duplicateSummaryIds, duplicateCardIds, emptyTraceCards, hasSummarySection, hasDetailSection };
}

/** 校验卡片式台账自身结构一致性：总览与条目详情 ID 一一对应、无重号、卡片含非空状态轨迹 */
export function checkLedgerStructure(text: string, fileLabel?: string): string[] {
  const doc = parseLedgerDocument(text);
  const pfx = fileLabel === undefined ? "" : `[${fileLabel}] `;
  const errs: string[] = [];
  for (const d of doc.duplicateCardIds) errs.push(`${pfx}${d.id}（第 ${d.line} 行）：同一台账出现多张 ### ${d.id} 详情卡片`);
  for (const e of doc.emptyTraceCards) errs.push(`${pfx}${e.id}（第 ${e.line} 行）：详情卡片缺少非空的“- **状态轨迹**：”`);
  if (doc.hasSummarySection && doc.hasDetailSection) {
    for (const d of doc.duplicateSummaryIds) errs.push(`${pfx}${d.id}（第 ${d.line} 行）：总览表出现重复编号`);
    for (const [id, ln] of doc.summaryIds) {
      if (!doc.cardIds.has(id)) errs.push(`${pfx}${id}（第 ${ln} 行）：总览表列有 ${id}，但“条目详情”缺少对应的 ### ${id} 卡片`);
    }
    for (const [id, ln] of doc.cardIds) {
      if (!doc.summaryIds.has(id)) errs.push(`${pfx}${id}（第 ${ln} 行）：“条目详情”有 ### ${id} 卡片，但“总览”表缺少对应行`);
    }
  }
  return errs;
}

/** 解析台账条目（兼容卡片模式与传统表格模式） */
export function parseLedgerRows(text: string): Map<string, LedgerRow> {
  return parseLedgerDocument(text).rows;
}

/**
 * 将相对 Markdown 链接 `[显示文字](路径#锚点)` 的路径部分归一为 `<PATH>`，保留显示文字与 `#锚点`；
 * 绝对外链（`http://`/`https://`/`mailto:` 等协议）、协议相对 URL（`//...`）与纯 `#锚点` 原样保留不做归一。
 * 用于第 7 项与验收线只追加校验放行“仅改链接路径、文字与锚点不变”的迁移差异（2026-12-05 用户裁定）。
 */
export function normalizeMarkdownLinkPaths(s: string): string {
  return s.replace(/(?<!!)\[([^\]\n]+)\]\(([^)\s\n]+)\)/g, (full, text: string, url: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(url)) return full;
    const hashIdx = url.indexOf("#");
    const pathPart = hashIdx === -1 ? url : url.slice(0, hashIdx);
    if (pathPart === "") return full;
    const anchorPart = hashIdx === -1 ? "" : url.slice(hashIdx);
    return `[${text}](<PATH>${anchorPart})`;
  });
}

/** 去掉粗体符号、归一相对 Markdown 链接路径（保留文字与锚点）、统一箭头两侧空白并压缩空白，供状态列 / 状态轨迹“原文是否保留为前缀”的比较 */
export function normStatus(s: string): string {
  return normalizeMarkdownLinkPaths(s.replace(/\*\*/g, "")).replace(/\s*→\s*/g, " → ").replace(/\s+/g, " ").trim();
}

/** 第 7 项核心：台账状态列 / 卡片状态轨迹只许追加。返回违规描述（含 HEAD 里的行号） */
export function checkLedgerAppendOnly(baseText: string, headText: string): string[] {
  const base = parseLedgerRows(baseText);
  const head = parseLedgerRows(headText);
  const errs: string[] = [...checkLedgerStructure(headText)];
  for (const [id, b] of base) {
    const h = head.get(id);
    if (h === undefined) {
      errs.push(`${id}：基准里有这一行，HEAD 里没有了（台账条目不删除）`);
      continue;
    }
    const nb = normStatus(b.status);
    const nh = normStatus(h.status);
    if (!nh.startsWith(nb)) {
      errs.push(
        `${id}（台账第 ${h.line} 行）：状态没有完整保留原文，只许在末尾追加\n` +
          `      基准：${nb.slice(0, 160)}${nb.length > 160 ? "…" : ""}\n` +
          `      HEAD：${nh.slice(0, 160)}${nh.length > 160 ? "…" : ""}`,
      );
    }
  }
  return errs;
}

export interface LedgerSetCheck {
  readonly errors: string[];
  /** 整行 / 整卡移到另一份台账的条目（如已关闭条目归档到 compiler_archive.md） */
  readonly moved: { id: string; from: string; to: string }[];
  /** 基准里的既有条目数（全部台账合计） */
  readonly rows: number;
}

/**
 * 第 7 项核心（2026-11-26 台账拆分与卡片化）：把 docs/ledger/ 下全部模块台账当作一个集合核对。
 * 基准里的每个条目，在 HEAD 里先找同一文件、再找其他台账文件；找到即要求状态列 / 卡片状态轨迹只追加。
 * 因此“已关闭条目整行或整卡移到归档台账”放行，删除、改写、复制成多份、总览与详情失配都拦截。
 * base / head：台账相对路径 → 全文（文件不存在就不放进去）。
 */
export function checkLedgerSetAppendOnly(base: ReadonlyMap<string, string>, head: ReadonlyMap<string, string>): LedgerSetCheck {
  const errors: string[] = [];
  const headRows = new Map<string, { file: string; row: LedgerRow }[]>();
  for (const [file, text] of head) {
    errors.push(...checkLedgerStructure(text, file));
    for (const row of parseLedgerRows(text).values()) {
      const list = headRows.get(row.id) ?? [];
      list.push({ file, row });
      headRows.set(row.id, list);
    }
  }
  const baseFilesOf = new Map<string, string[]>();
  const baseRows: { file: string; row: LedgerRow }[] = [];
  for (const [file, text] of base) {
    for (const row of parseLedgerRows(text).values()) {
      baseRows.push({ file, row });
      baseFilesOf.set(row.id, [...(baseFilesOf.get(row.id) ?? []), file]);
    }
  }
  const moved: { id: string; from: string; to: string }[] = [];
  for (const { file, row: b } of baseRows) {
    const hits = headRows.get(b.id) ?? [];
    if (hits.length === 0) {
      errors.push(`[${file}] ${b.id}：基准里有这一行，HEAD 里没有了（台账条目不删除；归档请把整行或整卡移到 docs/ledger/ 下的另一份台账）`);
      continue;
    }
    if (hits.length > 1 && (baseFilesOf.get(b.id)?.length ?? 0) < hits.length) {
      errors.push(`[${hits.map((h) => h.file).join("、")}] ${b.id}：同一编号出现在多份台账里（移动要整行/整卡剪切，不留原条）`);
      continue;
    }
    const h = hits.find((x) => x.file === file) ?? hits[0]!;
    if (h.file !== file) moved.push({ id: b.id, from: file, to: h.file });
    const nb = normStatus(b.status);
    const nh = normStatus(h.row.status);
    if (!nh.startsWith(nb)) {
      errors.push(
        `[${h.file}] ${b.id}（台账第 ${h.row.line} 行）：状态没有完整保留原文，只许在末尾追加\n` +
          `      基准：${nb.slice(0, 160)}${nb.length > 160 ? "…" : ""}\n` +
          `      HEAD：${nh.slice(0, 160)}${nh.length > 160 ? "…" : ""}`,
      );
    }
  }
  return { errors, moved, rows: baseRows.length };
}
