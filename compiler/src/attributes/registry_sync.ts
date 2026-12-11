// ============================================================================
// attributes/registry_sync —— 属性登记表（R16）的解析、生成与校验
// （2026-10-25 文法缺口提案 G4；结构同 diagnostics/registry_sync）
// attr-sync：登记表 §2 → registry.gen.ts（幂等）。
// attr-check：登记表自洽 + 生成物一致 + 规范代码块中的 `@名字` 均已登记。
// ============================================================================

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const ATTR_DOC_REL = "docs/design/specs/reference/16_attributes_registry.md";
export const ATTR_GEN_REL = "compiler/src/attributes/registry.gen.ts";
export const SPEC_DIRS_REL = ["docs/design/specs/reference", "docs/design/specs/candidate"] as const; // 只扫正式章与候选卷，不含 specs/tests 与 runtime

export const ATTR_STATUSES = ["现行", "vnext", "预留", "退役", "保留名"] as const;
export type AttrStatus = (typeof ATTR_STATUSES)[number];
/** 属性类别（next/09 §2、§3，用户 2026-11-19 裁定 U1）：声明属性参与配对比较；实现属性只写在 .jn、写在 .jni 报 E0112；待定暂不归类 */
export const ATTR_CATEGORIES = ["声明", "实现", "待定"] as const;
export type AttrCategory = (typeof ATTR_CATEGORIES)[number];
/** 附着位置只取文法允许的声明处（next/00 附录 A） */
export const ATTR_POSITIONS = [
  "FnDecl",
  "StructDecl",
  "EnumDecl",
  "ErrorDecl",
  "TraitDecl",
  "TypeAliasDecl",
  "ConstDecl",
  "StaticDecl",
  "Stmt",
] as const;
export type AttrPosition = (typeof ATTR_POSITIONS)[number];
/** 参数形态：无参数 / 一个字符串字面量 / 可选一个字符串字面量 / 一个标识符 / 封闭键值参数表；未定（预留、退役、保留名）为 null */
export type AttrArgShape = "none" | "string" | "opt_string" | "ident" | "kv";

export interface AttrEntry {
  readonly name: string; // 不含 @
  readonly status: AttrStatus;
  readonly category: AttrCategory | null;
  readonly positions: readonly AttrPosition[];
  readonly arg: AttrArgShape | null;
  readonly definedAt: string;
}

export interface AttrRegistry {
  readonly attributes: readonly AttrEntry[];
  readonly violations: readonly string[];
}

export interface TextFile {
  readonly path: string;
  readonly text: string;
}

function sectionRows(doc: string, n: number): string[][] {
  const lines = doc.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## ${n}.`));
  if (start < 0) return [];
  const rows: string[][] = [];
  let seenHeader = false;
  for (let i = start + 1; i < lines.length && !lines[i].startsWith("## "); i++) {
    const l = lines[i].trim();
    if (!l.startsWith("|")) {
      if (seenHeader && rows.length > 0) break;
      continue;
    }
    if (!seenHeader) {
      seenHeader = true;
      continue;
    }
    if (/^\|\s*:?-/.test(l)) continue;
    rows.push(l.slice(1, l.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim()));
  }
  return rows;
}

const isStatus = (s: string): s is AttrStatus => (ATTR_STATUSES as readonly string[]).includes(s);
const isCategory = (s: string): s is AttrCategory => (ATTR_CATEGORIES as readonly string[]).includes(s);
const isPosition = (s: string): s is AttrPosition => (ATTR_POSITIONS as readonly string[]).includes(s);

/** “参数”列：无 / 一个字符串字面量… / 可选一个…字符串字面量… / 一个标识符… / 封闭键值参数表… / — */
function parseArgShape(cell: string): AttrArgShape | null | undefined {
  if (cell === "—") return null;
  if (cell === "无") return "none";
  if (cell.startsWith("一个字符串字面量")) return "string";
  if (cell.startsWith("可选一个")) return "opt_string";
  if (cell.startsWith("一个标识符")) return "ident";
  if (cell.startsWith("封闭键值参数表")) return "kv";
  return undefined;
}

export function parseAttrRegistry(doc: string): AttrRegistry {
  const violations: string[] = [];
  const attributes: AttrEntry[] = [];
  const seen = new Set<string>();
  for (const cells of sectionRows(doc, 2)) {
    if (cells.length !== 7) {
      violations.push(`§2 行列数应为 7：| ${cells.join(" | ")} |`);
      continue;
    }
    const [nameC, statusC, catC, posC, argC, definedAt] = cells;
    const m = nameC.match(/^`@([a-z_][a-z0-9_]*)`$/);
    if (m === null) {
      violations.push(`§2 属性名格式错误（应为反引号包裹的 @小写名）：${nameC}`);
      continue;
    }
    const name = m[1];
    if (seen.has(name)) violations.push(`§2 属性重复：@${name}`);
    seen.add(name);
    if (!isStatus(statusC)) {
      violations.push(`§2 @${name} 状态非法：${statusC}`);
      continue;
    }
    const usable = statusC === "现行" || statusC === "vnext";
    let category: AttrCategory | null = null;
    if (catC === "—") {
      if (usable) violations.push(`§2 @${name} 状态 ${statusC} 须给出类别（${ATTR_CATEGORIES.join(" / ")}）`);
    } else if (isCategory(catC)) {
      if (!usable) violations.push(`§2 @${name} 状态 ${statusC} 不应有类别`);
      category = catC;
    } else {
      violations.push(`§2 @${name} 类别非法：${catC}（只能取 ${ATTR_CATEGORIES.join(" / ")} 或 —）`);
    }
    const positions: AttrPosition[] = [];
    if (posC !== "—") {
      for (const p of posC.split(/[、,，]\s*/)) {
        if (isPosition(p)) positions.push(p);
        else violations.push(`§2 @${name} 附着位置非法：${p}（只能取 ${ATTR_POSITIONS.join(" / ")}）`);
      }
    }
    const arg = parseArgShape(argC);
    if (arg === undefined) violations.push(`§2 @${name} 参数列无法识别：${argC}`);
    if (usable && positions.length === 0) violations.push(`§2 @${name} 状态 ${statusC} 须给出附着位置`);
    if (usable && arg === null) violations.push(`§2 @${name} 状态 ${statusC} 须给出参数形态`);
    if (!usable && (positions.length > 0 || (arg !== null && arg !== undefined))) {
      violations.push(`§2 @${name} 状态 ${statusC} 不应有附着位置与参数`);
    }
    attributes.push({ name, status: statusC, category, positions, arg: arg ?? null, definedAt });
  }
  if (attributes.length === 0) violations.push("§2 未解析到任何属性");
  return { attributes, violations };
}

const q = (s: string | null): string => (s === null ? "null" : JSON.stringify(s));

export function generateAttrTs(reg: AttrRegistry): string {
  return [
    "// ============================================================================",
    `// registry.gen.ts —— 由 ${ATTR_DOC_REL} 生成，禁止手改`,
    "// 重新生成：cd compiler && node src/jenny.ts attr-sync",
    "// 校验漂移：cd compiler && node src/jenny.ts attr-check",
    "// ============================================================================",
    "",
    'export type AttrStatus = "现行" | "vnext" | "预留" | "退役" | "保留名";',
    'export type AttrCategory = "声明" | "实现" | "待定";',
    `export type AttrPosition = ${ATTR_POSITIONS.map((p) => JSON.stringify(p)).join(" | ")};`,
    'export type AttrArgShape = "none" | "string" | "opt_string" | "ident" | "kv";',
    "",
    "export interface AttrSpec {",
    "  readonly name: string;",
    "  readonly status: AttrStatus;",
    "  readonly category: AttrCategory | null;",
    "  readonly positions: readonly AttrPosition[];",
    "  readonly arg: AttrArgShape | null;",
    "}",
    "",
    "export const ATTRIBUTES: readonly AttrSpec[] = [",
    ...reg.attributes.map(
      (a) =>
        `  { name: ${q(a.name)}, status: ${q(a.status)}, category: ${q(a.category)}, positions: [${a.positions.map(q).join(", ")}], arg: ${q(a.arg)} },`,
    ),
    "];",
    "",
  ].join("\n");
}

/** 规范正文 ```jenny 代码块中出现的 `@名字` 必须已登记（含保留名） */
export function scanSpecAttributes(docs: readonly TextFile[], reg: AttrRegistry): string[] {
  const known = new Set(reg.attributes.map((a) => a.name));
  const out: string[] = [];
  for (const d of docs) {
    let inJenny = false;
    d.text.split("\n").forEach((line, i) => {
      const fence = line.match(/^\s*```(\S*)/);
      if (fence) {
        inJenny = !inJenny && fence[1].startsWith("jenny");
        return;
      }
      if (!inJenny) return;
      const code = line.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, "");
      for (const m of code.matchAll(/(?<![\w@])@([a-z_][a-z0-9_]*)/g)) {
        if (!known.has(m[1])) out.push(`${d.path}:${i + 1} 属性未登记 @${m[1]}`);
      }
    });
  }
  return out;
}

function walkFiles(dir: string, accept: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) out.push(...walkFiles(p, accept));
    else if (accept(f.name)) out.push(p);
  }
  return out;
}

export function loadSpecDocs(root: string): TextFile[] {
  return SPEC_DIRS_REL.flatMap((d) => walkFiles(join(root, d), (n) => n.endsWith(".md")))
    .map((p) => relative(root, p).split("\\").join("/")) // 与 *_REL 常量同用正斜杠（Windows 下 relative 返回反斜杠）
    .map((rel) => ({ path: rel, text: readFileSync(join(root, rel), "utf8") }));
}

export function loadAttrRegistry(root: string): AttrRegistry {
  return parseAttrRegistry(readFileSync(join(root, ATTR_DOC_REL), "utf8"));
}

export function syncAttrRegistry(root: string): { written: boolean } {
  const content = generateAttrTs(loadAttrRegistry(root));
  const abs = join(root, ATTR_GEN_REL);
  if (existsSync(abs) && readFileSync(abs, "utf8") === content) return { written: false };
  writeFileSync(abs, content);
  return { written: true };
}

export function checkAttrRegistry(root: string): { ok: boolean; problems: string[]; reg: AttrRegistry } {
  const reg = loadAttrRegistry(root);
  const problems = [...reg.violations];
  const abs = join(root, ATTR_GEN_REL);
  if (!existsSync(abs)) problems.push(`生成物缺失：${ATTR_GEN_REL}（跑 attr-sync 生成）`);
  else if (readFileSync(abs, "utf8") !== generateAttrTs(reg)) {
    problems.push(`生成物漂移：${ATTR_GEN_REL} 与登记表不一致（跑 attr-sync）`);
  }
  problems.push(...scanSpecAttributes(loadSpecDocs(root), reg));
  return { ok: problems.length === 0, problems, reg };
}
