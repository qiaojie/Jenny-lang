// ============================================================================
// registry_sync —— 诊断码注册表（next/08）的解析、生成与校验（表面统一 S2）
// diag-sync：注册表三张表 → registry.gen.ts（幂等）。
// diag-check：注册表自洽 + 生成物一致 + 编译器全名已登记 + 规范码与全名一致。
// 规范与编译器源码的扫描函数接收文本输入，测试可直接喂篡改样本。
// ============================================================================

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const REGISTRY_DOC_REL = "docs/design/specs/next/08_diagnostics_registry.md";
export const REGISTRY_GEN_REL = "compiler/src/diagnostics/registry.gen.ts";
export const SPEC_DIRS_REL = ["docs/design/specs/core", "docs/design/specs/surface", "docs/design/specs/next"] as const; // 2026-10-25 目录重组：只扫规范卷，不含 specs/tests
export const COMPILER_SRC_REL = "compiler/src";

export const STATUSES = ["现行", "vnext", "已分配", "待重定", "预留", "退役"] as const;
export type Status = (typeof STATUSES)[number];
export type Level = "E" | "W";

export interface DiagEntry {
  readonly code: string; // E0201
  readonly fullName: string | null; // 退役码为 null
  readonly level: Level;
  readonly status: Status;
  readonly definedAt: string;
  readonly rule: string;
}

export interface AliasEntry {
  readonly name: string;
  readonly code: string;
  readonly kind: "变体" | "退役";
}

export const FAULT_LEVELS = ["致命", "可恢复", "轻微"] as const; // core/04 §7（2026-10-26）
export type FaultLevel = (typeof FAULT_LEVELS)[number];

export interface PanicEntry {
  readonly name: string;
  readonly level: FaultLevel | "—";
  readonly status: Status;
  readonly definedAt: string;
  readonly rule: string;
}

export interface Registry {
  readonly diagnostics: readonly DiagEntry[];
  readonly aliases: readonly AliasEntry[];
  readonly panics: readonly PanicEntry[];
  readonly violations: readonly string[];
}

export interface TextFile {
  readonly path: string;
  readonly text: string;
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

/** 取以 `## <n>.` 开头的一节里的表格数据行（跳过表头与分隔行） */
function sectionRows(doc: string, n: number): string[][] {
  const lines = doc.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## ${n}.`));
  if (start < 0) return [];
  const rows: string[][] = [];
  let seenHeader = false;
  for (let i = start + 1; i < lines.length && !lines[i].startsWith("## "); i++) {
    const l = lines[i].trim();
    if (!l.startsWith("|")) {
      if (seenHeader && rows.length > 0) break; // 表格结束
      continue;
    }
    if (!seenHeader) {
      seenHeader = true; // 表头
      continue;
    }
    if (/^\|\s*:?-/.test(l)) continue; // 分隔行
    rows.push(l.slice(1, l.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim()));
  }
  return rows;
}

const unquote = (c: string): string => c.replace(/^`|`$/g, "");
const isStatus = (s: string): s is Status => (STATUSES as readonly string[]).includes(s);

export function parseRegistry(doc: string): Registry {
  const violations: string[] = [];
  const diagnostics: DiagEntry[] = [];
  const seenCodes = new Set<string>();
  for (const cells of sectionRows(doc, 2)) {
    if (cells.length !== 6) {
      violations.push(`§2 行列数应为 6：| ${cells.join(" | ")} |`);
      continue;
    }
    const [codeC, nameC, levelC, statusC, definedAt, rule] = cells;
    const code = unquote(codeC);
    const name = unquote(nameC);
    if (!/^[EW]\d{4}$/.test(code)) violations.push(`§2 码号格式错误：${code}`);
    if (seenCodes.has(code)) violations.push(`§2 码号重复：${code}`);
    seenCodes.add(code);
    if (levelC !== "E" && levelC !== "W") violations.push(`§2 ${code} 级别应为 E / W：${levelC}`);
    else if (levelC !== code[0]) violations.push(`§2 ${code} 级别 ${levelC} 与码号前缀不符`);
    if (!isStatus(statusC)) {
      violations.push(`§2 ${code} 状态非法：${statusC}`);
      continue;
    }
    let fullName: string | null = name;
    if (statusC === "退役") {
      if (name !== "—") violations.push(`§2 ${code} 已退役，全名应为 —（原名移入 §3）`);
      fullName = null;
    } else if (!new RegExp(`^${code}_[A-Z][A-Z0-9_]*$`).test(name)) {
      violations.push(`§2 ${code} 全名须为 ${code}_<UPPER_SNAKE>：${name}`);
    }
    diagnostics.push({ code, fullName, level: levelC as Level, status: statusC, definedAt, rule });
  }

  const aliases: AliasEntry[] = [];
  const fullNames = new Set(diagnostics.flatMap((d) => (d.fullName ? [d.fullName] : [])));
  const seenAlias = new Set<string>();
  for (const cells of sectionRows(doc, 3)) {
    if (cells.length !== 4) {
      violations.push(`§3 行列数应为 4：| ${cells.join(" | ")} |`);
      continue;
    }
    const name = unquote(cells[0]);
    const code = unquote(cells[1]);
    const kind = cells[2];
    if (!seenCodes.has(code)) violations.push(`§3 ${name} 所属码 ${code} 未在 §2 登记`);
    if (!name.startsWith(`${code}_`)) violations.push(`§3 ${name} 与所属码 ${code} 不符`);
    if (kind !== "变体" && kind !== "退役") violations.push(`§3 ${name} 种类应为 变体 / 退役：${kind}`);
    if (fullNames.has(name) || seenAlias.has(name)) violations.push(`§3 名字重复：${name}`);
    seenAlias.add(name);
    const owner = diagnostics.find((d) => d.code === code);
    if (kind === "变体" && owner?.status === "退役") violations.push(`§3 ${name}：退役码不能有变体名`);
    aliases.push({ name, code, kind: kind as AliasEntry["kind"] });
  }

  const panics: PanicEntry[] = [];
  const seenPanic = new Set<string>();
  for (const cells of sectionRows(doc, 4)) {
    if (cells.length !== 5) {
      violations.push(`§4 行列数应为 5：| ${cells.join(" | ")} |`);
      continue;
    }
    const name = unquote(cells[0]);
    const level = cells[1];
    if (!/^[A-Z][A-Z0-9_]+$/.test(name)) violations.push(`§4 panic 名格式错误：${name}`);
    if (seenPanic.has(name)) violations.push(`§4 panic 名重复：${name}`);
    seenPanic.add(name);
    if (!isStatus(cells[2])) {
      violations.push(`§4 ${name} 状态非法：${cells[2]}`);
      continue;
    }
    const retired = cells[2] === "退役";
    if (retired ? level !== "—" : !(FAULT_LEVELS as readonly string[]).includes(level)) {
      violations.push(`§4 ${name} 级别非法：${level}（${retired ? "退役名写 —" : "应为 致命 / 可恢复 / 轻微"}）`);
      continue;
    }
    panics.push({ name, level: level as PanicEntry["level"], status: cells[2], definedAt: cells[3], rule: cells[4] });
  }
  if (diagnostics.length === 0) violations.push("§2 未解析到任何诊断码");
  return { diagnostics, aliases, panics, violations };
}

// ---------------------------------------------------------------------------
// 生成
// ---------------------------------------------------------------------------

const q = (s: string | null): string => (s === null ? "null" : JSON.stringify(s));

export function generateRegistryTs(reg: Registry): string {
  const out: string[] = [
    "// ============================================================================",
    "// registry.gen.ts —— 由 docs/design/next/specs/08_diagnostics_registry.md 生成，禁止手改",
    "// 重新生成：cd compiler && node src/jenny.ts diag-sync",
    "// 校验漂移：cd compiler && node src/jenny.ts diag-check",
    "// ============================================================================",
    "",
    'export type DiagStatus = "现行" | "vnext" | "已分配" | "待重定" | "预留" | "退役";',
    "",
    "export interface DiagSpec {",
    "  readonly code: string;",
    "  readonly fullName: string | null;",
    '  readonly level: "E" | "W";',
    "  readonly status: DiagStatus;",
    "}",
    "",
    "export const DIAGNOSTICS: readonly DiagSpec[] = [",
    ...reg.diagnostics.map(
      (d) => `  { code: ${q(d.code)}, fullName: ${q(d.fullName)}, level: ${q(d.level)}, status: ${q(d.status)} },`,
    ),
    "];",
    "",
    "/** 变体名 → 所属码（与全名同义，可在编译器中使用） */",
    "export const VARIANT_NAMES: Readonly<Record<string, string>> = {",
    ...reg.aliases.filter((a) => a.kind === "变体").map((a) => `  ${a.name}: ${q(a.code)},`),
    "};",
    "",
    "/** 退役名 → 所属码（只许出现在叙述历史的规范正文中） */",
    "export const RETIRED_NAMES: Readonly<Record<string, string>> = {",
    ...reg.aliases.filter((a) => a.kind === "退役").map((a) => `  ${a.name}: ${q(a.code)},`),
    "};",
    "",
    "export const PANIC_NAMES: readonly string[] = [",
    ...reg.panics.map((p) => `  ${q(p.name)},`),
    "];",
    "",
    "/** 故障名 → 级别（core/04 §7；退役名不列） */",
    "export const PANIC_LEVELS: Readonly<Record<string, string>> = {",
    ...reg.panics.filter((p) => p.level !== "—").map((p) => `  ${p.name}: ${q(p.level)},`),
    "};",
    "",
  ];
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// 扫描
// ---------------------------------------------------------------------------

/** 编译器源码中的全名字面量必须已登记（全名或变体名）且未退役 */
export function scanCompilerSources(files: readonly TextFile[], reg: Registry): string[] {
  const usable = new Set<string>([
    ...reg.diagnostics.flatMap((d) => (d.fullName ? [d.fullName] : [])),
    ...reg.aliases.filter((a) => a.kind === "变体").map((a) => a.name),
  ]);
  const retired = new Set(reg.aliases.filter((a) => a.kind === "退役").map((a) => a.name));
  const out: string[] = [];
  for (const f of files) {
    f.text.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/"([EW]\d{4}_[A-Z0-9_]+)"/g)) {
        if (retired.has(m[1])) out.push(`${f.path}:${i + 1} 编译器使用退役名 ${m[1]}`);
        else if (!usable.has(m[1])) out.push(`${f.path}:${i + 1} 编译器诊断名未登记 ${m[1]}`);
      }
    });
  }
  return out;
}

/** 规范正文中的码必须已登记；带名字时必须是全名、变体名或退役名 */
export function scanSpecDocs(docs: readonly TextFile[], reg: Registry): string[] {
  const byCode = new Map(reg.diagnostics.map((d) => [d.code, d]));
  const aliasByName = new Map(reg.aliases.map((a) => [a.name, a]));
  const out: string[] = [];
  for (const d of docs) {
    d.text.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/\b([EW]\d{4})(_[A-Z][A-Z0-9_]*)?/g)) {
        const at = `${d.path}:${i + 1}`;
        const entry = byCode.get(m[1]);
        if (entry === undefined) {
          out.push(`${at} 码未登记 ${m[1]}`);
          continue;
        }
        if (m[2] === undefined) continue;
        const name = m[1] + m[2];
        if (name === entry.fullName) continue;
        const alias = aliasByName.get(name);
        if (alias !== undefined && alias.code === m[1]) continue;
        out.push(`${at} 全名与注册表不符 ${name}（登记为 ${entry.fullName ?? "退役"}）`);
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

export function loadCompilerSources(root: string): TextFile[] {
  return walkFiles(join(root, COMPILER_SRC_REL), (n) => n.endsWith(".ts"))
    .map((p) => relative(root, p).split("\\").join("/")) // 与 *_REL 常量同用正斜杠（Windows 下 relative 返回反斜杠）
    .filter((rel) => rel !== REGISTRY_GEN_REL)
    .map((rel) => ({ path: rel, text: readFileSync(join(root, rel), "utf8") }));
}

export function loadSpecDocs(root: string): TextFile[] {
  return SPEC_DIRS_REL.flatMap((d) => walkFiles(join(root, d), (n) => n.endsWith(".md")))
    .map((p) => relative(root, p).split("\\").join("/"))
    .filter((rel) => rel !== REGISTRY_DOC_REL)
    .map((rel) => ({ path: rel, text: readFileSync(join(root, rel), "utf8") }));
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

export function loadRegistry(root: string): Registry {
  return parseRegistry(readFileSync(join(root, REGISTRY_DOC_REL), "utf8"));
}

export function syncRegistry(root: string): { written: boolean } {
  const content = generateRegistryTs(loadRegistry(root));
  const abs = join(root, REGISTRY_GEN_REL);
  if (existsSync(abs) && readFileSync(abs, "utf8") === content) return { written: false };
  writeFileSync(abs, content);
  return { written: true };
}

/** 规范与编译器两侧的引用问题（不含生成物漂移；spec_audit D2 复用） */
export function referenceProblems(root: string, reg: Registry): string[] {
  return [...scanCompilerSources(loadCompilerSources(root), reg), ...scanSpecDocs(loadSpecDocs(root), reg)];
}

export function checkRegistry(root: string): { ok: boolean; problems: string[]; reg: Registry } {
  const reg = loadRegistry(root);
  const problems = [...reg.violations];
  const abs = join(root, REGISTRY_GEN_REL);
  if (!existsSync(abs)) problems.push(`生成物缺失：${REGISTRY_GEN_REL}（跑 diag-sync 生成）`);
  else if (readFileSync(abs, "utf8") !== generateRegistryTs(reg)) {
    problems.push(`生成物漂移：${REGISTRY_GEN_REL} 与注册表不一致（跑 diag-sync）`);
  }
  problems.push(...referenceProblems(root, reg));
  return { ok: problems.length === 0, problems, reg };
}
