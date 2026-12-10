// ============================================================================
// tools/std_test/english_gate.ts —— R-Std-7 全英文零 CJK 静态门禁
//
// 依据：
//   - docs/rules/std_production_bar.md §1 & §2（R-Std-7 正则判据与四级成熟度）
//   - 设计卡 FC-11 / 核对补充 2（library/std/ 以 CHECKLIST.md 为权威，头部只能一致或更严）
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type {
  EffectiveMaturityTier,
  EnglishGateReport,
  EnglishGateViolation,
  StdMaturityTier,
  TriStateMode,
} from "./types.ts";

/** R-Std-7 唯一权威正则（与 docs/rules/std_production_bar.md §2 逐字符一致） */
export const CJK_AND_FULLWIDTH_RE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

const MAX_STORED_VIOLATIONS = 50;

const VALID_TIERS: ReadonlySet<string> = new Set<StdMaturityTier>([
  "Stub",
  "Prototype",
  "Frozen-Blueprint",
  "Production",
]);

function tierSeverity(t: StdMaturityTier | "unlisted_std"): number {
  switch (t) {
    case "Stub":
      return 0;
    case "Prototype":
      return 1;
    case "Frozen-Blueprint":
      return 2;
    case "unlisted_std":
      return 2;
    case "Production":
      return 3;
  }
}

export function isStrictEnglishTier(t: EffectiveMaturityTier): boolean {
  return t === "Frozen-Blueprint" || t === "Production" || t === "unlisted_std";
}

/** 将 `library/std/...` 规范化模块路径映射为 CHECKLIST.md 首列模块名（如 `std.mem`、`std.math.int`） */
export function stdChecklistKeyForModule(normalizedModule: string): string | null {
  const norm = normalizedModule.replace(/\\/g, "/").replace(/\.(jni|jn)$/, "");
  if (norm === "library/std/mod") return "std";
  if (!norm.startsWith("library/std/")) return null;
  let stem = norm.slice("library/std/".length);
  if (stem.endsWith("/mod")) stem = stem.slice(0, -"/mod".length);
  if (stem === "" || stem === "mod") return "std";
  return `std.${stem.replace(/\//g, ".")}`;
}

/**
 * 只读解析 `library/std/CHECKLIST.md` 的 `## Module Status Matrix` 表格（零平行表）。
 * 返回 `moduleName -> StdMaturityTier` 映射。
 */
export function parseStdChecklistTiers(checklistMarkdown: string): ReadonlyMap<string, StdMaturityTier> {
  const out = new Map<string, StdMaturityTier>();
  const lines = checklistMarkdown.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("|")) continue;
    const cols = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cols.length < 3) continue;
    const modMatch = /`([^`]+)`/.exec(cols[0]!);
    const tierMatch = /`([^`]+)`/.exec(cols[2]!);
    if (modMatch === null || tierMatch === null) continue;
    const modName = modMatch[1]!.trim();
    const tierVal = tierMatch[1]!.trim();
    if (VALID_TIERS.has(tierVal)) {
      out.set(modName, tierVal as StdMaturityTier);
    }
  }
  return out;
}

export interface ResolvedEnglishTier {
  readonly tier: EffectiveMaturityTier;
  readonly checklistTier: StdMaturityTier | "unlisted_std" | null;
  readonly headerTier: StdMaturityTier | null;
  readonly headerRelaxIgnored: boolean;
}

/**
 * 成熟度权威解析（核对补充 2）：
 * - `library/std/` 下目标以 `CHECKLIST.md` 为权威（未登记记 `"unlisted_std"`）；
 *   `.jni` 头部 `tier=` 只能一致或更严，若企图往宽松方向改则忽略头部并标记 `headerRelaxIgnored = true`；
 * - 仓外模块（非 `library/std/`）以 `.jni` 头部 `tier=` 为准，未声明则 `"external"`。
 */
export function resolveEnglishGateTier(
  normalizedModule: string,
  headerTier: StdMaturityTier | null,
  checklistTiers: ReadonlyMap<string, StdMaturityTier>,
): ResolvedEnglishTier {
  const stdKey = stdChecklistKeyForModule(normalizedModule);
  if (stdKey !== null) {
    const checklistTier: StdMaturityTier | "unlisted_std" = checklistTiers.get(stdKey) ?? "unlisted_std";
    if (headerTier === null) {
      return { tier: checklistTier, checklistTier, headerTier: null, headerRelaxIgnored: false };
    }
    const cSev = tierSeverity(checklistTier);
    const hSev = tierSeverity(headerTier);
    if (hSev < cSev) {
      return {
        tier: checklistTier,
        checklistTier,
        headerTier,
        headerRelaxIgnored: true,
      };
    }
    return {
      tier: hSev > cSev ? headerTier : checklistTier,
      checklistTier,
      headerTier,
      headerRelaxIgnored: false,
    };
  }
  return {
    tier: headerTier ?? "external",
    checklistTier: null,
    headerTier,
    headerRelaxIgnored: false,
  };
}

function makeSnippet(line: string, matchIndex: number): string {
  const start = Math.max(0, matchIndex - 12);
  const end = Math.min(line.length, matchIndex + 24);
  const raw = line.slice(start, end).replace(/[\t\r\n]/g, " ");
  const prefix = start > 0 ? "..." : "";
  const suffix = end < line.length ? "..." : "";
  return `${prefix}${raw}${suffix}`;
}

function displayRelFile(filePath: string, repoRoot: string): string {
  const rel = relative(repoRoot, resolve(filePath)).replace(/\\/g, "/");
  if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
  return resolve(filePath).replace(/\\/g, "/");
}

export interface EvaluateEnglishGateInput {
  readonly mode: TriStateMode;
  readonly normalizedModule: string;
  readonly headerTier: StdMaturityTier | null;
  readonly targetFiles: readonly string[];
  readonly repoRoot: string;
  /** 仅单测覆盖 CHECKLIST.md 路径用，缺省读取 `<repoRoot>/library/std/CHECKLIST.md` */
  readonly checklistPath?: string;
}

export function evaluateEnglishGate(input: EvaluateEnglishGateInput): EnglishGateReport {
  const checklistAbs = input.checklistPath ?? join(input.repoRoot, "library", "std", "CHECKLIST.md");
  const checklistTiers = existsSync(checklistAbs)
    ? parseStdChecklistTiers(readFileSync(checklistAbs, "utf8"))
    : new Map<string, StdMaturityTier>();

  const resolved = resolveEnglishGateTier(input.normalizedModule, input.headerTier, checklistTiers);
  const enforced =
    input.mode === "on"
      ? true
      : input.mode === "off"
        ? false
        : isStrictEnglishTier(resolved.tier);

  const scannedFiles: string[] = [];
  const violations: EnglishGateViolation[] = [];
  let totalHits = 0;

  if (input.mode !== "off") {
    for (const rawFile of input.targetFiles) {
      const abs = resolve(rawFile);
      if (!existsSync(abs)) continue;
      const label = displayRelFile(abs, input.repoRoot);
      scannedFiles.push(label);
      const text = readFileSync(abs, "utf8");
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i]!;
        const m = CJK_AND_FULLWIDTH_RE.exec(lineText);
        if (m === null) continue;
        totalHits += 1;
        if (violations.length < MAX_STORED_VIOLATIONS) {
          violations.push({
            file: label,
            line: i + 1,
            col: m.index + 1,
            snippet: makeSnippet(lineText, m.index),
          });
        }
      }
    }
  }

  const passed = !enforced || totalHits === 0;
  return {
    mode: input.mode,
    enforced,
    passed,
    tier: resolved.tier,
    checklist_tier: resolved.checklistTier,
    header_tier: resolved.headerTier,
    header_relax_ignored: resolved.headerRelaxIgnored,
    scanned_files: scannedFiles,
    total_hits: totalHits,
    violations,
  };
}
