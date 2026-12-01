// ============================================================================
// context_packer —— std_factory 一次性上下文打包器、连围栏保行号脱敏与黑盒摘要格式化器
//
// 依据：
//   - docs/plan/2026-11-28_orchestrator_std_extension_plan.md（v3）§1.2、§2.3.1、§2.3.2、§4.2、§5（FC-1～FC-3）
//   - docs/handoff/T-20261201-orch-std-2a-context-packer.md
//
// 设计原则：
//   - 零第三方依赖，严格兼容 tools/tsconfig.json（strict、erasableSyntaxOnly、verbatimModuleSyntax）；
//   - 纯内存 / 纯文件系统只读操作，不发网络请求、不起子进程、不修改工作区文件；
//   - 所有防线（FC-1 空壳拦截、FC-2 零 jenny_test 复验、FC-3 黑盒防泄题自检）均失败关闭。
// ============================================================================

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { extractSegments, isBlueprintFence } from "../../compiler/src/frontend/fence_extractor.ts";
import { lex } from "../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../compiler/src/frontend/rd_parser.ts";
import type {
  Block,
  BlueprintAssert,
  BlueprintTestBlock,
  Expr,
  ModuleFile,
  Stmt,
  TypeExpr,
} from "../../compiler/src/frontend/surface_ast.ts";

// ---------------------------------------------------------------------------
// 导出类型契约
// ---------------------------------------------------------------------------

export type SkillPrefixTier = "full_skill" | "syntax_card";

export const REPORT_ISSUE_KINDS = ["CONTEXT_GAP", "CONTRACT_CONFLICT", "SPEC_FRICTION"] as const;
export type ReportIssueKind = (typeof REPORT_ISSUE_KINDS)[number];

export type BlueprintValidationResult =
  | { readonly ok: true; readonly declSegments: number; readonly testSegments: number }
  | { readonly ok: false; readonly reason: string };

export interface StripJennyTestResult {
  readonly stripped: string;
  readonly removedSegments: number;
  readonly lineCount: number;
}

export interface DepDeclarationEntry {
  readonly modulePath: string;
  readonly relPath: string;
  readonly strippedJni: string;
  readonly lineCount: number;
}

export interface BuildModuleContextPackOptions {
  readonly repoRoot: string;
  readonly targetModule: string;
  readonly prefixTier?: SkillPrefixTier;
}

export interface ModuleContextPack {
  readonly targetModule: string;
  readonly targetRelPath: string;
  readonly prefixTier: SkillPrefixTier;
  readonly prefixSha256: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly dependencies: readonly DepDeclarationEntry[];
  readonly targetStrippedJni: string;
  readonly targetLineCount: number;
  readonly removedTestSegments: number;
}

export type ParsedCoderReply =
  | { readonly kind: "code"; readonly jnCode: string }
  | {
      readonly kind: "report_issue";
      readonly issueKind: ReportIssueKind;
      readonly missingOrConflict: string;
      readonly detail: string;
    }
  | { readonly kind: "malformed"; readonly reason: string };

export interface AiJsonSpan {
  readonly file: string;
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface MergedDiagnosticItem {
  readonly source: "segment" | "paired" | "fence";
  readonly severity: "error" | "warning";
  readonly code: string | null;
  readonly message: string;
  readonly fixRecipe: string | null;
  readonly span: AiJsonSpan | null;
}

export interface MergedCheckFeedback {
  readonly file: string | null;
  readonly diagnostics: readonly MergedDiagnosticItem[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly errorCodes: readonly string[];
  readonly warningCodes: readonly string[];
  readonly shouldHeal: boolean;
  readonly healPrompt: string;
}

export interface BlindTestFailureItem {
  readonly index: number;
  readonly targetFn: string;
  readonly kind: string;
  readonly line: string;
}

export interface BlindTestSummary {
  readonly checkStatus: string;
  readonly totalCount: number;
  readonly passCount: number;
  readonly failCount: number;
  readonly unsupportedCount: number;
  readonly failures: readonly BlindTestFailureItem[];
  readonly summaryText: string;
}

// ---------------------------------------------------------------------------
// 常量与通用工具
// ---------------------------------------------------------------------------

const FULL_SKILL_REL_PATHS: readonly string[] = [
  ".agents/skills/jenny-coding/SKILL.md",
  ".agents/skills/jenny-coding/references/memory_domains.md",
  ".agents/skills/jenny-coding/references/builtins_and_stdlib.md",
];

const SYNTAX_CARD_REL_PATH = "benchmarks/eval/jenny_syntax_card.md";

/** 与 compiler/src/frontend/fence_extractor.ts 完全同源的围栏起止匹配规则 */
const FENCE_OPEN_RE = /^\s*(`{3,})\s*([A-Za-z0-9_+-]*)(?:\s+([A-Za-z0-9_+-]+))?\s*$/;
const FENCE_CLOSE_RE = /^\s*(`{3,})\s*$/;

const REPORT_ISSUE_KIND_SET: ReadonlySet<string> = new Set(REPORT_ISSUE_KINDS);
const VALID_OUTCOME_KINDS: ReadonlySet<string> = new Set([
  "pass",
  "fail",
  "violation",
  "leak",
  "fault",
  "unrunnable",
  "timeout",
  "illtyped",
]);

function normalizeLf(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function canonicalPath(p: string): string {
  const abs = resolve(p);
  try {
    return toPosix(realpathSync.native(abs)).toLowerCase();
  } catch {
    return toPosix(abs).toLowerCase();
  }
}

function cmpAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isWarningCode(code: string | null): boolean {
  return code !== null && /^W\d/.test(code);
}

function matchFenceOpen(line: string): { readonly ticks: number; readonly info: string; readonly fragment: boolean } | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (m === null) return null;
  return {
    ticks: m[1]!.length,
    info: (m[2] ?? "").toLowerCase(),
    fragment: (m[3] ?? "").toLowerCase() === "fragment",
  };
}

function matchFenceClose(line: string, openTicks: number): boolean {
  const m = FENCE_CLOSE_RE.exec(line);
  return m !== null && m[1]!.length >= openTicks;
}

function unquoteStringLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

// ---------------------------------------------------------------------------
// 1. 蓝图校验与连围栏保行号脱敏（FC-1、FC-2、R1）
// ---------------------------------------------------------------------------

/**
 * FC-1：校验 .jni 蓝图合法性。
 * 拒绝：非蓝图后缀 .jn、存在围栏诊断（如未闭合围栏）、非空 jenny_decl/jenny 段 < 1、非空 jenny_test 段 < 1。
 */
export function validateBlueprintFile(jniText: string, filePath: string): BlueprintValidationResult {
  if (filePath.endsWith(".jn")) {
    return { ok: false, reason: `蓝图校验只接受 .jni 文件，实得：${filePath}` };
  }
  const { segments, diagnostics } = extractSegments(jniText, filePath);
  if (diagnostics.length > 0) {
    const summary = diagnostics.map((d) => `L${d.line}: ${d.message}`).join("；");
    return { ok: false, reason: `蓝图存在围栏诊断：${summary}` };
  }
  const declSegments = segments.filter((s) => isBlueprintFence(s.fenceKind) && !s.fragment && s.code.trim().length > 0).length;
  const testSegments = segments.filter((s) => s.fenceKind === "jenny_test" && !s.fragment && s.code.trim().length > 0).length;
  if (declSegments < 1) {
    return { ok: false, reason: "蓝图缺少非空 jenny_decl / jenny 声明段（FC-1）" };
  }
  if (testSegments < 1) {
    return { ok: false, reason: "蓝图缺少非空 jenny_test 验收测试段（FC-1）" };
  }
  return { ok: true, declSegments, testSegments };
}

/**
 * R1 + FC-2：连同起止围栏行将所有 jenny_test 块置为空字符串 ""，严格保留总行数与所有 jenny_decl 行号映射。
 * 遇到未闭合围栏直接抛错；返回前执行 extractSegments 出口硬校验。
 */
export function stripJennyTestPreserveLines(jniText: string, filePath?: string): StripJennyTestResult {
  const checkPath = filePath !== undefined && !filePath.endsWith(".jn") ? filePath : "target.jni";
  const lines = jniText.split(/\r?\n/);
  const outLines = [...lines];
  let removedSegments = 0;

  let i = 0;
  while (i < lines.length) {
    const open = matchFenceOpen(lines[i]!);
    if (open === null) {
      i += 1;
      continue;
    }
    let close = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (matchFenceClose(lines[j]!, open.ticks)) {
        close = j;
        break;
      }
    }
    if (close < 0) {
      const kindLabel = open.info !== "" ? open.info : "代码";
      throw new Error(
        `FC-2 熔断：${checkPath} 第 ${i + 1} 行存在未闭合的 ${kindLabel} 围栏（开启反引号数 ${open.ticks}），拒绝脱敏`,
      );
    }
    if (open.info === "jenny_test") {
      for (let k = i; k <= close; k += 1) {
        outLines[k] = "";
      }
      removedSegments += 1;
    }
    i = close + 1;
  }

  const stripped = outLines.join("\n");

  // FC-2 出口硬校验
  if (stripped.split("\n").length !== lines.length) {
    throw new Error(`FC-2 熔断：${checkPath} 脱敏后总行数变化（原 ${lines.length}，现 ${stripped.split("\n").length}）`);
  }
  const before = extractSegments(jniText, checkPath);
  const after = extractSegments(stripped, checkPath);
  if (after.diagnostics.length > 0) {
    throw new Error(
      `FC-2 熔断：${checkPath} 脱敏后仍存在围栏诊断：${after.diagnostics.map((d) => `L${d.line}: ${d.message}`).join("；")}`,
    );
  }
  const remainingTests = after.segments.filter((s) => s.fenceKind === "jenny_test");
  if (remainingTests.length > 0) {
    throw new Error(`FC-2 熔断：${checkPath} 脱敏后仍残留 ${remainingTests.length} 个 jenny_test 段`);
  }
  const beforeDecls = before.segments.filter((s) => isBlueprintFence(s.fenceKind));
  const afterDecls = after.segments.filter((s) => isBlueprintFence(s.fenceKind));
  if (beforeDecls.length !== afterDecls.length) {
    throw new Error(
      `FC-2 熔断：${checkPath} 脱敏后声明段数量失配（原 ${beforeDecls.length}，现 ${afterDecls.length}）`,
    );
  }
  for (let idx = 0; idx < beforeDecls.length; idx += 1) {
    const b = beforeDecls[idx]!;
    const a = afterDecls[idx]!;
    if (a.lineOffset !== b.lineOffset || a.fenceLine !== b.fenceLine || a.code !== b.code) {
      throw new Error(
        `FC-2 熔断：${checkPath} 第 ${idx + 1} 个声明段行号或内容漂移（lineOffset ${b.lineOffset} -> ${a.lineOffset}）`,
      );
    }
  }

  return { stripped, removedSegments, lineCount: lines.length };
}

// ---------------------------------------------------------------------------
// 2. 上游可达声明提取与三层 ContextPack 组装（Q1、Q4、FC-2）
// ---------------------------------------------------------------------------

interface ParsedManifest {
  readonly pkgDir: string;
  readonly shortName: string;
  readonly modules: ReadonlyMap<string, string | null>; // key -> explicit path | null
  readonly depPaths: ReadonlyMap<string, string>; // alias -> abs dep dir
}

function getTomlInlineValue(val: string, key: string): string | null {
  const m = new RegExp(`\\b${key}\\s*=\\s*("[^"]*")`).exec(val);
  return m?.[1] ?? null;
}

function shortPkgName(raw: string): string {
  const slash = raw.lastIndexOf("/");
  return slash < 0 ? raw : raw.slice(slash + 1);
}

function parseLightweightManifest(pkgDir: string): ParsedManifest | null {
  const tomlPath = join(pkgDir, "Tapestry.toml");
  if (!existsSync(tomlPath)) return null;
  const text = readFileSync(tomlPath, "utf8");
  let section = "";
  let pkgName: string | null = null;
  const modules = new Map<string, string | null>();
  const depPaths = new Map<string, string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec !== null) {
      section = (sec[1] ?? "").trim();
      continue;
    }
    if (section === "package") {
      const kv = /^name\s*=\s*"([^"]+)"/.exec(line);
      if (kv !== null) pkgName = kv[1]!;
      continue;
    }
    if (section === "modules") {
      const kv = /^("[^"]+"|[A-Za-z0-9_.]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const key = kv[1]!.replace(/^"|"$/g, "");
      const val = kv[2]!.trim();
      let explicitPath: string | null = null;
      if (val.startsWith('"') && val.endsWith('"')) {
        explicitPath = val.slice(1, -1);
      } else if (val.startsWith("{")) {
        const pRaw = getTomlInlineValue(val, "path");
        if (pRaw !== null) explicitPath = pRaw.slice(1, -1);
      }
      modules.set(key, explicitPath);
      continue;
    }
    if (section === "dependencies") {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv === null) continue;
      const alias = kv[1]!;
      const val = kv[2]!.trim();
      if (val.startsWith("{")) {
        const pRaw = getTomlInlineValue(val, "path");
        if (pRaw !== null) {
          depPaths.set(alias, resolve(pkgDir, pRaw.slice(1, -1)));
        }
      }
    }
  }

  return {
    pkgDir: resolve(pkgDir),
    shortName: pkgName !== null ? shortPkgName(pkgName) : basename(pkgDir),
    modules,
    depPaths,
  };
}

function findPackageRoot(startDir: string, repoRoot: string): string | null {
  const stopDir = resolve(repoRoot);
  let cur = resolve(startDir);
  for (let depth = 0; depth < 16; depth += 1) {
    if (existsSync(join(cur, "Tapestry.toml"))) return cur;
    if (canonicalPath(cur) === canonicalPath(stopDir)) break;
    const parent = resolve(dirname(cur));
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

/** 定位 targetModule 对应的物理 .jni 文件（兼容 <stem>.jni 与 <dir>/mod.jni 两种写法） */
function resolveTargetJniPath(repoRoot: string, targetModule: string): string {
  const base = isAbsolute(targetModule) ? resolve(targetModule) : resolve(repoRoot, targetModule);
  const candidates: string[] = [];
  if (base.endsWith(".jni")) {
    candidates.push(base);
  } else if (base.endsWith(".jn")) {
    candidates.push(`${base.slice(0, -".jn".length)}.jni`);
  } else {
    candidates.push(`${base}.jni`, join(base, "mod.jni"));
  }
  for (const cand of candidates) {
    if (existsSync(cand)) return cand;
  }
  throw new Error(`找不到目标模块蓝图 .jni 文件：targetModule="${targetModule}"（已尝试 ${candidates.join(", ")}）`);
}

function resolveModuleInPkg(manifest: ParsedManifest, segs: readonly string[]): string | null {
  if (segs.length === 0) {
    for (const rootName of ["mod.jni", "pkg.jni"]) {
      const p = join(manifest.pkgDir, rootName);
      if (existsSync(p)) return resolve(p);
    }
    return null;
  }
  const key = segs.join(".");
  const mapped = manifest.modules.get(key);
  if (mapped !== undefined && mapped !== null) {
    const abs = resolve(manifest.pkgDir, mapped);
    const stem = abs.replace(/\.(jni|jn)$/, "");
    if (existsSync(abs) && abs.endsWith(".jni")) return abs;
    if (existsSync(`${stem}.jni`)) return `${stem}.jni`;
    if (existsSync(join(stem, "mod.jni"))) return join(stem, "mod.jni");
  }
  const direct = join(manifest.pkgDir, ...segs);
  if (existsSync(`${direct}.jni`)) return resolve(`${direct}.jni`);
  if (existsSync(join(direct, "mod.jni"))) return resolve(join(direct, "mod.jni"));
  return null;
}

function parseBlueprintAstSegments(jniText: string, filePath: string): readonly ModuleFile[] {
  const { segments } = extractSegments(jniText, filePath);
  const asts: ModuleFile[] = [];
  for (const seg of segments) {
    if (!isBlueprintFence(seg.fenceKind)) continue;
    const code = "\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code;
    const lx = lex(code, filePath);
    const pr = parseTokens(lx.tokens, filePath);
    asts.push(pr.file);
  }
  return asts;
}

function readDeclaredModuleName(jniText: string, filePath: string): string | null {
  for (const ast of parseBlueprintAstSegments(jniText, filePath)) {
    if (ast.module !== null && ast.module.path.length > 0) {
      return ast.module.path.join(".");
    }
  }
  return null;
}

function resolveImportToJni(
  importPath: readonly string[],
  callerManifest: ParsedManifest | null,
  stdManifest: ParsedManifest | null,
): string | null {
  if (importPath.length === 0) return null;
  const head = importPath[0]!;
  const rest = importPath.slice(1);

  if (head === "std") {
    if (stdManifest !== null) return resolveModuleInPkg(stdManifest, rest);
    return null;
  }

  if (callerManifest !== null) {
    const depDir = callerManifest.depPaths.get(head);
    if (depDir !== undefined) {
      const depManifest = parseLightweightManifest(depDir) ?? {
        pkgDir: depDir,
        shortName: basename(depDir),
        modules: new Map(),
        depPaths: new Map(),
      };
      return resolveModuleInPkg(depManifest, rest);
    }

    // 同包：优先剥离包前缀名（如 import demo.helper），再尝试直接相对路径（import helper）
    if (head === callerManifest.shortName) {
      const byShort = resolveModuleInPkg(callerManifest, rest);
      if (byShort !== null) return byShort;
    }
    const direct = resolveModuleInPkg(callerManifest, importPath);
    if (direct !== null) return direct;
  }

  return null;
}

/**
 * 提取目标模块声明段（jenny_decl / jenny）直接引用的上游同包 / 依赖包 / std 蓝图声明。
 * 排除目标自身、不含任何 .jn 实现、不含未引用的兄弟模块、不解析 jenny_test 段内的 import。
 * 每个上游 .jni 均经 stripJennyTestPreserveLines 脱敏，按模块路径 ASCII 字典序稳定返回。
 */
export function collectReachableDepDeclarations(repoRoot: string, targetModule: string): readonly DepDeclarationEntry[] {
  const absRepoRoot = resolve(repoRoot);
  const targetJniAbs = resolveTargetJniPath(absRepoRoot, targetModule);
  const targetCanon = canonicalPath(targetJniAbs);
  const targetText = readFileSync(targetJniAbs, "utf8");

  const callerPkgDir = findPackageRoot(dirname(targetJniAbs), absRepoRoot);
  const callerManifest = callerPkgDir !== null ? parseLightweightManifest(callerPkgDir) : null;

  const stdDir = join(absRepoRoot, "library", "std");
  const stdManifest = existsSync(stdDir)
    ? parseLightweightManifest(stdDir) ?? {
        pkgDir: resolve(stdDir),
        shortName: "std",
        modules: new Map(),
        depPaths: new Map(),
      }
    : null;

  const targetAsts = parseBlueprintAstSegments(targetText, targetJniAbs);
  const seenCanon = new Set<string>([targetCanon]);
  const entries: DepDeclarationEntry[] = [];

  for (const ast of targetAsts) {
    for (const item of ast.items) {
      if (item.kind !== "ImportDecl") continue;
      const depAbs = resolveImportToJni(item.path, callerManifest, stdManifest);
      if (depAbs === null) continue;
      const depCanon = canonicalPath(depAbs);
      if (seenCanon.has(depCanon)) continue;
      seenCanon.add(depCanon);

      const depRaw = readFileSync(depAbs, "utf8");
      const relPath = toPosix(relative(absRepoRoot, depAbs));
      const { stripped, lineCount } = stripJennyTestPreserveLines(depRaw, relPath);
      const declaredMod = readDeclaredModuleName(stripped, relPath) ?? item.path.join(".");
      entries.push({
        modulePath: declaredMod,
        relPath,
        strippedJni: stripped,
        lineCount,
      });
    }
  }

  entries.sort((a, b) => cmpAscii(a.modulePath, b.modulePath) || cmpAscii(a.relPath, b.relPath));
  return entries;
}

const STATIC_SYSTEM_PREAMBLE = [
  "你是 Spinning Jenny（Jenny）语言标准库实现工程师。",
  "",
  "## 严格执行边界（Q1）",
  "1. 仅根据本消息上下文中已经打包提供的 Jenny 语言参考、上游依赖蓝图声明（`.jni`）与目标模块蓝图（`.jni`）编写配对的 `.jn` 实现文件。",
  "2. **严禁读取、搜索、列举或访问任何外部文件、环境变量或仓库路径**，也不要执行任何 shell / 文件工具命令；你所需的一切规范与接口声明均已在本次上下文中提供。",
  "3. 遵守 `.jni` / `.jn` 双平面规则：不要在 `.jn` 中重复声明 `.jni` 已有的 `pub`/`pkg` `struct`、`enum`、`error`、`trait`、`type`、`const`、`static`；完整实现 `.jni` 声明的所有函数与方法，保持参数名、参数模式（只读 / `mut` / `own`）、类型、返回类型与 `! ErrorSpec` 精确一致，省略 `.jni` 中的 `requires` / `ensures` / `invariant` 契约子句。",
  "",
  "## 双出口回复协议（诚实上报，严禁硬凑）",
  "你的回复必须严格二选一，且全回复**仅允许包含唯一一个代码块**：",
  "",
  "1. **出口 A — 正常完稿**：输出唯一一个 ```` ```jenny ```` 代码块，包含可直接写入目标 `.jn` 文件的完整实现源码。",
  "2. **出口 B — 诚实上报问题（`report_issue`）**：若发现打包上下文遗漏了关键依赖签名或内建信息、`.jni` 前后置契约存在矛盾、或遇到明确规范/语法摩擦导致无法诚实完稿，**不要硬猜凑代码**，请仅输出唯一一个 ```` ```json report_issue ```` 代码块，格式如下：",
  "```json",
  "{",
  '  "kind": "CONTEXT_GAP | CONTRACT_CONFLICT | SPEC_FRICTION",',
  '  "missing_or_conflict": "<简明指出缺失的符号/内建或冲突契约>",',
  '  "detail": "<详细说明受影响的声明与具体原因>"',
  "}",
  "```",
].join("\n");

function buildStaticSystemPrompt(repoRoot: string, prefixTier: SkillPrefixTier): string {
  const absRepoRoot = resolve(repoRoot);
  const sections: string[] = [STATIC_SYSTEM_PREAMBLE];

  if (prefixTier === "full_skill") {
    for (const rel of FULL_SKILL_REL_PATHS) {
      const abs = join(absRepoRoot, rel);
      if (!existsSync(abs)) {
        throw new Error(`构造 full_skill 静态前缀失败：缺少必需参考文件 ${rel}`);
      }
      const content = normalizeLf(readFileSync(abs, "utf8")).trimEnd();
      sections.push(`\n---\n<!-- reference: ${rel} -->\n${content}`);
    }
  } else if (prefixTier === "syntax_card") {
    const abs = join(absRepoRoot, SYNTAX_CARD_REL_PATH);
    if (!existsSync(abs)) {
      throw new Error(`构造 syntax_card 静态前缀失败：缺少必需语法卡文件 ${SYNTAX_CARD_REL_PATH}`);
    }
    const content = normalizeLf(readFileSync(abs, "utf8")).trimEnd();
    sections.push(`\n---\n<!-- reference: ${SYNTAX_CARD_REL_PATH} -->\n${content}`);
  } else {
    const neverTier: never = prefixTier;
    throw new Error(`非法的 prefixTier：${String(neverTier)}`);
  }

  return sections.join("\n");
}

function assertNoJennyTestInText(text: string, label: string): void {
  const scan = extractSegments(text, `${label}.jni`);
  if (scan.diagnostics.length > 0) {
    throw new Error(
      `FC-2 二次反向扫描熔断（${label}）：检测到围栏诊断 ${scan.diagnostics.map((d) => `L${d.line}: ${d.message}`).join("；")}`,
    );
  }
  const leaked = scan.segments.filter((s) => s.fenceKind === "jenny_test");
  if (leaked.length > 0) {
    throw new Error(`FC-2 二次反向扫描熔断（${label}）：检测到 ${leaked.length} 个残留 jenny_test 段`);
  }
}

/**
 * 组装三层一次性上下文包：静态前缀层（full_skill / syntax_card + prefixSha256）、
 * 可达上游依赖脱敏声明层、目标模块脱敏蓝图层；返回前执行二次 FC-2 反向扫描。
 */
export function buildModuleContextPack(opts: BuildModuleContextPackOptions): ModuleContextPack {
  const prefixTier: SkillPrefixTier = opts.prefixTier ?? "full_skill";
  const absRepoRoot = resolve(opts.repoRoot);
  const targetJniAbs = resolveTargetJniPath(absRepoRoot, opts.targetModule);
  const targetRelPath = toPosix(relative(absRepoRoot, targetJniAbs));

  const systemPrompt = buildStaticSystemPrompt(absRepoRoot, prefixTier);
  const prefixSha256 = createHash("sha256").update(systemPrompt, "utf8").digest("hex");

  const dependencies = collectReachableDepDeclarations(absRepoRoot, opts.targetModule);
  const targetRaw = readFileSync(targetJniAbs, "utf8");
  const { stripped: targetStrippedJni, removedSegments: removedTestSegments, lineCount: targetLineCount } =
    stripJennyTestPreserveLines(targetRaw, targetRelPath);

  const userParts: string[] = [];
  if (dependencies.length > 0) {
    userParts.push("## 上游可达依赖蓝图声明（只读参考，已脱敏）");
    for (const dep of dependencies) {
      userParts.push(`<dependency_blueprint module="${dep.modulePath}" path="${dep.relPath}">\n${dep.strippedJni}\n</dependency_blueprint>`);
    }
  } else {
    userParts.push("## 上游可达依赖蓝图声明\n（本模块无外部包或同包上游模块依赖）");
  }

  userParts.push("## 目标模块蓝图（请为其编写完整配对 `.jn` 实现）");
  userParts.push(`<target_blueprint path="${targetRelPath}">\n${targetStrippedJni}\n</target_blueprint>`);
  userParts.push("请按系统提示中的双出口协议，输出唯一一个 ```` ```jenny ```` 完整 `.jn` 实现块，或在遇到缺口/契约冲突/规范摩擦时输出唯一一个 ```` ```json report_issue ```` 块。");

  const userPrompt = userParts.join("\n\n");

  // FC-2 返回前二次反向扫描：逐份依赖、目标文本与整段 userPrompt 全部复验
  for (const dep of dependencies) {
    assertNoJennyTestInText(dep.strippedJni, `dep:${dep.relPath}`);
  }
  assertNoJennyTestInText(targetStrippedJni, `target:${targetRelPath}`);
  assertNoJennyTestInText(userPrompt, `userPrompt:${targetRelPath}`);

  return {
    targetModule: opts.targetModule,
    targetRelPath,
    prefixTier,
    prefixSha256,
    systemPrompt,
    userPrompt,
    dependencies,
    targetStrippedJni,
    targetLineCount,
    removedTestSegments,
  };
}

// ---------------------------------------------------------------------------
// 3. 模型回复解析（Q1 双出口）
// ---------------------------------------------------------------------------

interface ExtractedFenceBlock {
  readonly infoRaw: string;
  readonly tokens: readonly string[];
  readonly content: string;
}

function extractReplyFenceBlocks(rawText: string): { readonly blocks: readonly ExtractedFenceBlock[]; readonly unclosed: boolean } {
  const lines = rawText.split(/\r?\n/);
  const blocks: ExtractedFenceBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = /^\s*(`{3,})\s*(.*?)\s*$/.exec(lines[i]!);
    if (m === null) {
      i += 1;
      continue;
    }
    const ticks = m[1]!.length;
    const infoRaw = m[2] ?? "";
    // 开启行的信息串内不得再包含反引号（避免行内反引号串被误当围栏）
    if (infoRaw.includes("`")) {
      i += 1;
      continue;
    }
    let close = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (matchFenceClose(lines[j]!, ticks)) {
        close = j;
        break;
      }
    }
    if (close < 0) {
      return { blocks, unclosed: true };
    }
    const tokens = infoRaw
      .split(/\s+/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t !== "");
    blocks.push({
      infoRaw,
      tokens,
      content: lines.slice(i + 1, close).join("\n"),
    });
    i = close + 1;
  }
  return { blocks, unclosed: false };
}

function tryParseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.trim());
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isReportIssueCandidate(block: ExtractedFenceBlock): boolean {
  if (block.tokens.includes("report_issue")) return true;
  if (block.tokens.length === 1 && block.tokens[0] === "json") return true;
  if (block.tokens.length === 0) {
    const obj = tryParseJsonObject(block.content);
    if (obj !== null && ("missing_or_conflict" in obj || ("kind" in obj && "detail" in obj))) {
      return true;
    }
  }
  return false;
}

function validateReportIssuePayload(content: string): ParsedCoderReply {
  const obj = tryParseJsonObject(content);
  if (obj === null) {
    return { kind: "malformed", reason: "report_issue 代码块内容不是合法 JSON 对象" };
  }
  const rawKind = obj["kind"];
  if (typeof rawKind !== "string" || !REPORT_ISSUE_KIND_SET.has(rawKind)) {
    return {
      kind: "malformed",
      reason: `report_issue.kind 非法（期望 ${REPORT_ISSUE_KINDS.join(" | ")}，实得 ${JSON.stringify(rawKind)}）`,
    };
  }
  const missingOrConflict = obj["missing_or_conflict"];
  if (typeof missingOrConflict !== "string" || missingOrConflict.trim() === "") {
    return { kind: "malformed", reason: "report_issue.missing_or_conflict 缺失或为空" };
  }
  const detail = obj["detail"];
  if (typeof detail !== "string" || detail.trim() === "") {
    return { kind: "malformed", reason: "report_issue.detail 缺失或为空" };
  }
  return {
    kind: "report_issue",
    issueKind: rawKind as ReportIssueKind,
    missingOrConflict: missingOrConflict.trim(),
    detail: detail.trim(),
  };
}

/**
 * 解析模型回复：精确区分唯一 code 块、唯一合法 report_issue 块、以及 malformed 异常回复。
 */
export function parseCoderReply(rawText: string): ParsedCoderReply {
  if (rawText.trim() === "") {
    return { kind: "malformed", reason: "模型回复为空" };
  }
  const { blocks, unclosed } = extractReplyFenceBlocks(rawText);
  if (unclosed) {
    return { kind: "malformed", reason: "模型回复存在未闭合的代码块围栏" };
  }
  if (blocks.length === 0) {
    return { kind: "malformed", reason: "模型回复未包含任何代码块" };
  }

  const issueBlocks: ExtractedFenceBlock[] = [];
  const codeBlocks: ExtractedFenceBlock[] = [];
  const otherBlocks: ExtractedFenceBlock[] = [];

  for (const b of blocks) {
    if (isReportIssueCandidate(b)) {
      issueBlocks.push(b);
    } else if (
      b.tokens.length === 0 ||
      (b.tokens.length === 1 && (b.tokens[0] === "jenny" || b.tokens[0] === "jn"))
    ) {
      codeBlocks.push(b);
    } else {
      otherBlocks.push(b);
    }
  }

  if (issueBlocks.length > 0 && (codeBlocks.length > 0 || otherBlocks.length > 0)) {
    return { kind: "malformed", reason: "回复同时包含代码实现块与 report_issue 块（违反双出口二选一协议）" };
  }
  if (issueBlocks.length > 1) {
    return { kind: "malformed", reason: `回复包含 ${issueBlocks.length} 个 report_issue 块（仅允许 1 个）` };
  }
  if (issueBlocks.length === 1) {
    return validateReportIssuePayload(issueBlocks[0]!.content);
  }
  if (otherBlocks.length > 0) {
    return {
      kind: "malformed",
      reason: `回复包含非 jenny 语言标签的代码块：${otherBlocks.map((b) => b.infoRaw || "(empty)").join(", ")}`,
    };
  }
  if (codeBlocks.length > 1) {
    return { kind: "malformed", reason: `回复包含 ${codeBlocks.length} 个代码块（仅允许唯一一个 jenny 实现块）` };
  }
  const code = normalizeLf(codeBlocks[0]!.content);
  if (code.trim() === "") {
    return { kind: "malformed", reason: "jenny 代码块内容为空" };
  }
  return { kind: "code", jnCode: code };
}

// ---------------------------------------------------------------------------
// 4. --ai-json 双段诊断合并与修复提示生成（S2、S9）
// ---------------------------------------------------------------------------

function parseAiSpan(raw: unknown): AiJsonSpan | null {
  if (!isRecord(raw)) return null;
  const file = raw["file"];
  const startLine = raw["startLine"];
  const startCol = raw["startCol"];
  const endLine = raw["endLine"];
  const endCol = raw["endCol"];
  if (
    typeof file !== "string" ||
    typeof startLine !== "number" ||
    typeof startCol !== "number" ||
    typeof endLine !== "number" ||
    typeof endCol !== "number"
  ) {
    return null;
  }
  return { file, startLine, startCol, endLine, endCol };
}

function renderSourceSnippet(lines: readonly string[], lineNo: number, radius = 2): string | null {
  if (lines.length === 0 || lineNo < 1 || lineNo > lines.length) return null;
  const start = Math.max(1, lineNo - radius);
  const end = Math.min(lines.length, lineNo + radius);
  const width = String(end).length;
  const out: string[] = [];
  for (let l = start; l <= end; l += 1) {
    const marker = l === lineNo ? ">" : " ";
    out.push(`  ${marker} ${String(l).padStart(width, " ")} | ${lines[l - 1] ?? ""}`);
  }
  return out.join("\n");
}

function isSameFileHint(spanFile: string, targetFile: string | null): boolean {
  if (targetFile === null) return spanFile.endsWith(".jn");
  return toPosix(spanFile) === toPosix(targetFile) || basename(spanFile) === basename(targetFile);
}

/**
 * 解析 `jenny check <mod>.jn --ai-json` 输出，合并 fenceDiagnostics、segments[].diagnostics 与 pairedDiagnostics；
 * 按 S2 仅 errorCount > 0 时置 shouldHeal = true（纯警告不强制自愈），生成带行号源码切片与 fixRecipe 的 healPrompt。
 */
export function mergeAiJsonDiagnostics(aiJsonStdout: string, jnSource?: string): MergedCheckFeedback {
  let parsed: unknown;
  try {
    parsed = JSON.parse(aiJsonStdout.trim());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`无法解析 --ai-json 输出：${msg}`);
  }
  if (!isRecord(parsed)) {
    throw new Error("--ai-json 输出根节点必须为 JSON 对象");
  }

  const fileRecords: Record<string, unknown>[] = [];
  if (Array.isArray(parsed["files"])) {
    for (const item of parsed["files"]) {
      if (isRecord(item)) fileRecords.push(item);
    }
  } else {
    fileRecords.push(parsed);
  }

  const primaryFile = typeof parsed["file"] === "string"
    ? parsed["file"]
    : (typeof fileRecords[0]?.["file"] === "string" ? (fileRecords[0]!["file"] as string) : null);

  const diagnostics: MergedDiagnosticItem[] = [];
  const seen = new Set<string>();

  const pushDiag = (item: MergedDiagnosticItem): void => {
    const sp = item.span;
    const key = `${item.source}|${item.code ?? ""}|${sp ? `${sp.file}:${sp.startLine}:${sp.startCol}` : ""}|${item.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push(item);
  };

  for (const rec of fileRecords) {
    const recFile = typeof rec["file"] === "string" ? rec["file"] : (primaryFile ?? "<unknown>");
    if (Array.isArray(rec["fenceDiagnostics"])) {
      for (const rawFd of rec["fenceDiagnostics"]) {
        if (!isRecord(rawFd)) continue;
        const line = typeof rawFd["line"] === "number" ? rawFd["line"] : 1;
        const file = typeof rawFd["file"] === "string" ? rawFd["file"] : recFile;
        const message = typeof rawFd["message"] === "string" ? rawFd["message"] : "围栏解析错误";
        pushDiag({
          source: "fence",
          severity: "error",
          code: "E0105",
          message: `[围栏] ${message}`,
          fixRecipe: "检查代码块起止围栏是否成对闭合。",
          span: { file, startLine: line, startCol: 1, endLine: line, endCol: 1 },
        });
      }
    }

    if (Array.isArray(rec["segments"])) {
      for (const rawSeg of rec["segments"]) {
        if (!isRecord(rawSeg) || !Array.isArray(rawSeg["diagnostics"])) continue;
        for (const rawD of rawSeg["diagnostics"]) {
          if (!isRecord(rawD)) continue;
          const code = typeof rawD["code"] === "string" ? rawD["code"] : null;
          const message = typeof rawD["message"] === "string" ? rawD["message"] : "";
          const fixRecipe = typeof rawD["fixRecipe"] === "string" && rawD["fixRecipe"].trim() !== "" ? rawD["fixRecipe"] : null;
          const span = parseAiSpan(rawD["span"]);
          pushDiag({
            source: "segment",
            severity: isWarningCode(code) ? "warning" : "error",
            code,
            message,
            fixRecipe,
            span,
          });
        }
      }
    }

    if (Array.isArray(rec["pairedDiagnostics"])) {
      for (const rawP of rec["pairedDiagnostics"]) {
        if (!isRecord(rawP)) continue;
        const code = typeof rawP["code"] === "string" ? rawP["code"] : null;
        const message = typeof rawP["message"] === "string" ? rawP["message"] : "";
        const fixRecipe = typeof rawP["fixRecipe"] === "string" && rawP["fixRecipe"].trim() !== "" ? rawP["fixRecipe"] : null;
        const span = parseAiSpan(rawP["span"]);
        pushDiag({
          source: "paired",
          severity: isWarningCode(code) ? "warning" : "error",
          code,
          message,
          fixRecipe,
          span,
        });
      }
    }
  }

  const errorItems = diagnostics.filter((d) => d.severity === "error");
  const warningItems = diagnostics.filter((d) => d.severity === "warning");

  const reportedErrors = typeof parsed["errorCount"] === "number" ? parsed["errorCount"] : 0;
  const reportedWarnings = typeof parsed["warningCount"] === "number" ? parsed["warningCount"] : 0;

  const errorCount = Math.max(errorItems.length, reportedErrors);
  const warningCount = Math.max(warningItems.length, reportedWarnings);

  const errorCodes: string[] = [];
  for (const d of errorItems) {
    if (d.code !== null && d.code !== "" && !errorCodes.includes(d.code)) errorCodes.push(d.code);
  }
  const warningCodes: string[] = [];
  for (const d of warningItems) {
    if (d.code !== null && d.code !== "" && !warningCodes.includes(d.code)) warningCodes.push(d.code);
  }

  // S2：仅 errorCount > 0 触发自愈；纯警告不强制重跑
  const shouldHeal = errorCount > 0;

  let healPrompt = "";
  if (shouldHeal) {
    const jnLines = jnSource !== undefined ? jnSource.split(/\r?\n/) : [];
    const lines: string[] = [
      `编译检查未通过（共 ${errorCount} 个错误${warningCount > 0 ? `，另有 ${warningCount} 条警告可暂忽略` : ""}），请逐项修复下列错误：`,
      "",
    ];
    errorItems.forEach((d, idx) => {
      const srcTag = d.source === "paired" ? "配对蓝图/跨侧" : d.source === "fence" ? "围栏" : ".jn 实现";
      const loc = d.span !== null
        ? `${basename(d.span.file)}:${d.span.startLine}:${d.span.startCol}`
        : "(未知位置)";
      const codeTag = d.code !== null ? `[${d.code}] ` : "";
      lines.push(`${idx + 1}. (${srcTag} · ${loc}) ${codeTag}${d.message}`);
      if (d.span !== null && jnLines.length > 0 && (d.source === "segment" || isSameFileHint(d.span.file, primaryFile))) {
        const snippet = renderSourceSnippet(jnLines, d.span.startLine, 2);
        if (snippet !== null) lines.push(snippet);
      }
      if (d.fixRecipe !== null) {
        lines.push(`   修复建议：${d.fixRecipe}`);
      }
    });
    if (errorItems.length === 0) {
      lines.push(`（编译器报告 errorCount=${errorCount}，但未附带明细诊断条目）`);
    }
    lines.push(
      "",
      "请输出修复后的完整 `.jn` 实现（唯一一个 ```` ```jenny ```` 代码块）；若确认问题源于蓝图契约冲突或上下文缺失，请输出唯一一个 ```` ```json report_issue ```` 代码块。",
    );
    healPrompt = lines.join("\n");
  }

  return {
    file: primaryFile,
    diagnostics,
    errorCount,
    warningCount,
    errorCodes,
    warningCodes,
    shouldHeal,
    healPrompt,
  };
}

// ---------------------------------------------------------------------------
// 5. 揭盲黑盒失败摘要格式化器（Q3 + FC-3 防泄题）
// ---------------------------------------------------------------------------

interface DeclaredTargetIndex {
  readonly freeFns: ReadonlySet<string>;
  readonly typeNames: ReadonlySet<string>;
  readonly methodOwners: ReadonlyMap<string, ReadonlySet<string>>;
  readonly qualifiedMethods: ReadonlySet<string>;
}

function typeHeadName(t: TypeExpr): string | null {
  if (t.kind === "TypeName" && t.path.length > 0) {
    return t.path[t.path.length - 1] ?? null;
  }
  return null;
}

function collectDeclaredTargets(jniText: string, filePath: string): DeclaredTargetIndex {
  const freeFns = new Set<string>();
  const typeNames = new Set<string>();
  const methodOwners = new Map<string, Set<string>>();
  const qualifiedMethods = new Set<string>();

  for (const ast of parseBlueprintAstSegments(jniText, filePath)) {
    for (const item of ast.items) {
      if (item.kind === "FnDecl") {
        freeFns.add(item.name);
      } else if (
        item.kind === "StructDecl" ||
        item.kind === "EnumDecl" ||
        item.kind === "ErrorDecl" ||
        item.kind === "TraitDecl" ||
        item.kind === "TypeAliasDecl"
      ) {
        typeNames.add(item.name);
      } else if (item.kind === "ImplDecl") {
        const owner = typeHeadName(item.forType ?? item.target);
        if (owner !== null) typeNames.add(owner);
        for (const mem of item.members) {
          if (mem.kind !== "FnDecl") continue;
          if (owner !== null) {
            qualifiedMethods.add(`${owner}.${mem.name}`);
            let set = methodOwners.get(mem.name);
            if (set === undefined) {
              set = new Set<string>();
              methodOwners.set(mem.name, set);
            }
            set.add(owner);
          } else {
            freeFns.add(mem.name);
          }
        }
      }
    }
  }

  return { freeFns, typeNames, methodOwners, qualifiedMethods };
}

type ParsedTestItem =
  | {
      readonly kind: "block";
      readonly desc: string;
      readonly startLine: number;
      readonly endLine: number;
      readonly ast: BlueprintTestBlock;
    }
  | {
      readonly kind: "assert";
      readonly startLine: number;
      readonly endLine: number;
      readonly ast: BlueprintAssert;
    };

function collectBlueprintTestItems(jniText: string, filePath: string): {
  readonly items: readonly ParsedTestItem[];
  readonly testSourceLines: readonly string[];
  readonly testLiterals: readonly string[];
} {
  const { segments } = extractSegments(jniText, filePath);
  const items: ParsedTestItem[] = [];
  const testSourceLines: string[] = [];
  const testLiterals: string[] = [];

  for (const seg of segments) {
    if (seg.fenceKind !== "jenny_test") continue;
    for (const rawLine of seg.code.split("\n")) {
      const trimmed = rawLine.trim();
      if (trimmed.length >= 6 && !trimmed.startsWith("//")) {
        testSourceLines.push(trimmed);
      }
    }
    const padded = "\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code;
    const lx = lex(padded, filePath);
    const pr = parseTokens(lx.tokens, filePath);
    for (const it of pr.file.items) {
      if (it.kind === "BlueprintTestBlock") {
        const desc = unquoteStringLiteral(it.desc);
        items.push({
          kind: "block",
          desc,
          startLine: it.span.startLine,
          endLine: it.span.endLine,
          ast: it,
        });
        if (desc.trim().length >= 4) testLiterals.push(desc.trim());
        collectSensitiveLiteralsFromNode(it.body, testLiterals);
      } else if (it.kind === "BlueprintAssert") {
        items.push({
          kind: "assert",
          startLine: it.span.startLine,
          endLine: it.span.endLine,
          ast: it,
        });
        collectSensitiveLiteralsFromNode(it.expr, testLiterals);
        if (it.expected !== null) collectSensitiveLiteralsFromNode(it.expected, testLiterals);
      }
    }
  }

  return { items, testSourceLines, testLiterals };
}

function collectSensitiveLiteralsFromNode(node: unknown, out: string[]): void {
  const seen = new Set<object>();
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (rec["kind"] === "LiteralExpr" && typeof rec["value"] === "string") {
      const litKind = rec["litKind"];
      const raw = rec["value"];
      if (litKind === "string") {
        const unq = unquoteStringLiteral(raw);
        if (unq.length >= 4) out.push(unq);
      } else if ((litKind === "int" || litKind === "float") && raw.replace(/_/g, "").length >= 4) {
        out.push(raw);
      }
    }
    for (const [k, val] of Object.entries(rec)) {
      if (k === "span") continue;
      walk(val);
    }
  };
  walk(node);
}

function collectCalledDeclaredTargets(root: Expr | Stmt | Block, decls: DeclaredTargetIndex): readonly string[] {
  const hits: string[] = [];
  const add = (name: string): void => {
    if (!hits.includes(name)) hits.push(name);
  };
  const seen = new Set<object>();

  const inspectCallee = (callee: Expr): void => {
    if (callee.kind === "IdentExpr") {
      if (callee.name !== "assert" && decls.freeFns.has(callee.name)) {
        add(callee.name);
      }
      return;
    }
    if (callee.kind === "FieldExpr") {
      if (callee.target.kind === "IdentExpr" && decls.typeNames.has(callee.target.name)) {
        const qual = `${callee.target.name}.${callee.name}`;
        if (decls.qualifiedMethods.has(qual) || decls.methodOwners.has(callee.name)) {
          add(qual);
          return;
        }
      }
      const owners = decls.methodOwners.get(callee.name);
      if (owners !== undefined) {
        if (owners.size === 1) {
          const [onlyOwner] = owners;
          add(`${onlyOwner!}.${callee.name}`);
        } else {
          add(callee.name);
        }
      }
    }
  };

  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    const rec = v as Record<string, unknown>;
    if (rec["kind"] === "CallExpr" || rec["kind"] === "PipeExpr") {
      const callee = rec["callee"] as Expr | undefined;
      if (callee !== undefined) inspectCallee(callee);
    }
    for (const [k, val] of Object.entries(rec)) {
      if (k === "span") continue;
      walk(val);
    }
  };

  walk(root);
  return hits;
}

function normalizeSitePath(p: string): string {
  return toPosix(p.trim()).replace(/^\.\//, "").toLowerCase();
}

function isAbsSitePath(normPosix: string): boolean {
  return normPosix.startsWith("/") || /^[a-z]:\//.test(normPosix);
}

/**
 * R1：校验运行期点位文件 `siteFile` 是否与目标蓝图 `targetJniPath` 为同一 `.jni` 文件。
 * 凡 `.jn` 实现文件或其他模块的 `.jni` 文件一律返回 false，杜绝跨文件行号碰撞张冠李戴。
 */
function isSameJniSiteFile(siteFile: string, targetJniPath: string, hasKnownTargetPath: boolean): boolean {
  const site = normalizeSitePath(siteFile);
  if (!site.endsWith(".jni")) return false;
  if (!hasKnownTargetPath) return true;
  const target = normalizeSitePath(targetJniPath);
  if (!target.endsWith(".jni")) return false;
  if (site === target) return true;
  const siteAbs = isAbsSitePath(site);
  const targetAbs = isAbsSitePath(target);
  if (siteAbs && !targetAbs) return site.endsWith(`/${target}`);
  if (!siteAbs && targetAbs) return target.endsWith(`/${site}`);
  return false;
}

function extractLineFromOutcomeName(
  name: string,
  targetJniPath: string,
  hasKnownTargetPath: boolean,
): number | null {
  const m = /^(.+):(\d+)$/.exec(name.trim());
  if (m === null) return null;
  const filePart = m[1]!;
  if (!isSameJniSiteFile(filePart, targetJniPath, hasKnownTargetPath)) return null;
  const n = Number.parseInt(m[2]!, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractFailLineFromDetail(
  detail: string,
  targetJniPath: string,
  hasKnownTargetPath: boolean,
): number | null {
  // 优先匹配 @<path>:<line>:<col>（兼容 Windows 盘符路径 C:\...，并防止贪婪吞掉行号只剩列号），
  // 再兜底匹配 @<path>:<line>；且必须校验 <path> 与目标蓝图指向同一 .jni 文件
  for (const m of detail.matchAll(/@([^\s@]+):(\d+):(\d+)/g)) {
    const siteFile = m[1]!;
    if (!isSameJniSiteFile(siteFile, targetJniPath, hasKnownTargetPath)) continue;
    const n = Number.parseInt(m[2]!, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  for (const m of detail.matchAll(/@([^\s@]+):(\d+)(?!:\d)/g)) {
    const siteFile = m[1]!;
    if (!isSameJniSiteFile(siteFile, targetJniPath, hasKnownTargetPath)) continue;
    const n = Number.parseInt(m[2]!, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function findInnermostInExpr(expr: Expr, line: number): Stmt | Expr | null {
  if (expr.span.startLine > line || line > expr.span.endLine) return null;
  if (expr.kind === "IfExpr") {
    const inThen = findInnermostStmtAtLine(expr.then, line);
    if (inThen !== null) return inThen;
    if (expr.elseBranch !== null) {
      const inElse = expr.elseBranch.kind === "Block"
        ? findInnermostStmtAtLine(expr.elseBranch, line)
        : findInnermostInExpr(expr.elseBranch, line);
      if (inElse !== null) return inElse;
    }
  } else if (expr.kind === "MatchExpr") {
    for (const arm of expr.arms) {
      if (arm.body.kind === "Block") {
        const inner = findInnermostStmtAtLine(arm.body, line);
        if (inner !== null) return inner;
      } else {
        const inner = findInnermostInExpr(arm.body, line);
        if (inner !== null) return inner;
      }
    }
  } else if (expr.kind === "CatchExpr") {
    const inInner = findInnermostInExpr(expr.inner, line);
    if (inInner !== null) return inInner;
    if (expr.body.kind === "Block") {
      const inBody = findInnermostStmtAtLine(expr.body, line);
      if (inBody !== null) return inBody;
    } else {
      const inBody = findInnermostInExpr(expr.body, line);
      if (inBody !== null) return inBody;
    }
  }
  return expr;
}

function findInnermostStmtAtLine(block: Block, line: number): Stmt | Expr | null {
  for (const stmt of block.stmts) {
    if (stmt.span.startLine > line || line > stmt.span.endLine) continue;
    // 若是带子块的复合语句，继续向下找最内层覆盖该行的语句
    if (stmt.kind === "ForStmt" || stmt.kind === "WhileStmt" || stmt.kind === "MaskStmt" || stmt.kind === "UncheckStmt" || stmt.kind === "RcheckStmt") {
      const inner = findInnermostStmtAtLine(stmt.body, line);
      if (inner !== null) return inner;
    } else if (stmt.kind === "GuardStmt") {
      const inner = findInnermostStmtAtLine(stmt.elseBlock, line);
      if (inner !== null) return inner;
    } else if (stmt.kind === "ExprStmt") {
      const inner = findInnermostInExpr(stmt.expr, line);
      if (inner !== null) return inner;
    }
    return stmt;
  }
  if (block.tail !== null) {
    const inTail = findInnermostInExpr(block.tail, line);
    if (inTail !== null) return inTail;
  }
  return null;
}

function resolveTargetFnForOutcome(
  outcomeName: string,
  outcomeDetail: string,
  outcomeIndex: number,
  totalOutcomes: number,
  testItems: readonly ParsedTestItem[],
  decls: DeclaredTargetIndex,
  targetJniPath: string,
  hasKnownTargetPath: boolean,
): string {
  const FALLBACK = "<模块入口>";

  let matched: ParsedTestItem | undefined;
  const nameLine = extractLineFromOutcomeName(outcomeName, targetJniPath, hasKnownTargetPath);
  if (nameLine !== null) {
    matched = testItems.find((t) => t.kind === "assert" && t.startLine === nameLine);
  }
  if (matched === undefined) {
    matched = testItems.find((t) => t.kind === "block" && t.desc === outcomeName);
  }
  if (matched === undefined && totalOutcomes === testItems.length) {
    matched = testItems[outcomeIndex];
  }
  if (matched === undefined) return FALLBACK;

  if (matched.kind === "assert") {
    const hits = collectCalledDeclaredTargets(matched.ast.expr, decls);
    return hits.length === 1 ? hits[0]! : FALLBACK;
  }

  // BlueprintTestBlock：仅当运行时失败点位属于本目标 .jni 文件时，才按物理行号定位最内层语句
  const failLine = extractFailLineFromDetail(outcomeDetail, targetJniPath, hasKnownTargetPath);
  if (failLine !== null) {
    const targetNode = findInnermostStmtAtLine(matched.ast.body, failLine);
    if (targetNode !== null) {
      const stmtHits = collectCalledDeclaredTargets(targetNode, decls);
      if (stmtHits.length === 1) return stmtHits[0]!;
      if (stmtHits.length > 1) return FALLBACK;
    }
  }

  const blockHits = collectCalledDeclaredTargets(matched.ast.body, decls);
  return blockHits.length === 1 ? blockHits[0]! : FALLBACK;
}

const BLIND_SUMMARY_CHECK_FAILED_RE = /^前置静态检查未通过，未执行黑盒验收测试。$/;
const BLIND_SUMMARY_FAIL_HEADER_RE = /^黑盒验收测试未通过（共 \d+ 项，通过 \d+ 项，失败 \d+ 项）：$/;
const BLIND_SUMMARY_FAIL_LINE_RE = /^断言 #(\d+)（被测函数 ([^）]+)）：([a-z]+)$/;
const BLIND_SUMMARY_UNSUPPORTED_RE = /^黑盒验收存在 \d+ 个不可执行声明。$/;
const BLIND_SUMMARY_ALL_PASS_RE = /^黑盒验收测试全部通过（\d+\/\d+）。$/;

/**
 * R2 + FC-3：结构化白名单骨架校验 + 残余文本防泄题双锁。
 * 1. 全局硬拦 .jni/.jn 路径片段与行列坐标；
 * 2. 逐行核验 summaryText 严格落入固定白名单句式，且失败行槽位仅允许已声明目标名/<模块入口> 与合法种类；
 * 3. 对剥除固定模板骨架与已认证白名单槽位后的残余文本，扫描 forbiddenPaths / testSourceLines / testLiterals 并拒绝任何非空残余。
 */
function assertBlindSummaryNoLeak(
  summaryText: string,
  failures: readonly BlindTestFailureItem[],
  forbiddenPaths: readonly string[],
  testSourceLines: readonly string[],
  testLiterals: readonly string[],
  allowedTargetNames: ReadonlySet<string>,
): void {
  // 第一锁：全局硬拦路径与行列坐标
  if (/\.jni?\b/i.test(summaryText)) {
    throw new Error("FC-3 防泄题熔断：黑盒测试摘要包含 .jni/.jn 路径片段");
  }
  if (/:\d+(?::\d+)?\b/.test(summaryText)) {
    throw new Error("FC-3 防泄题熔断：黑盒测试摘要包含行列坐标");
  }
  for (const p of forbiddenPaths) {
    const norm = toPosix(p);
    const base = basename(norm);
    if (norm !== "" && summaryText.includes(norm)) {
      throw new Error(`FC-3 防泄题熔断：黑盒测试摘要包含敏感文件路径 ${norm}`);
    }
    if (base !== "" && /\.jni?$/i.test(base) && summaryText.includes(base)) {
      throw new Error(`FC-3 防泄题熔断：黑盒测试摘要包含敏感文件名 ${base}`);
    }
  }

  // 第二锁：结构化骨架校验 + 槽位白名单校验 + 残余文本泄题扫描
  const lines = summaryText.split("\n");
  const residualParts: string[] = [];

  if (failures.length > 0) {
    if (lines.length !== failures.length + 1) {
      residualParts.push(summaryText);
    } else {
      if (!BLIND_SUMMARY_FAIL_HEADER_RE.test(lines[0]!)) {
        residualParts.push(lines[0]!);
      }
      for (let i = 0; i < failures.length; i += 1) {
        const line = lines[i + 1]!;
        const item = failures[i]!;
        const m = BLIND_SUMMARY_FAIL_LINE_RE.exec(line);
        if (m === null) {
          residualParts.push(line);
          continue;
        }
        const targetFn = m[2]!;
        const kind = m[3]!;
        const fnOk = targetFn === "<模块入口>" || allowedTargetNames.has(targetFn);
        const kindOk = VALID_OUTCOME_KINDS.has(kind) && kind !== "pass";
        if (!fnOk) residualParts.push(targetFn);
        if (!kindOk) residualParts.push(kind);
        if (item.line !== line) residualParts.push(line);
      }
    }
  } else if (
    lines.length !== 1 ||
    (!BLIND_SUMMARY_CHECK_FAILED_RE.test(lines[0]!) &&
      !BLIND_SUMMARY_UNSUPPORTED_RE.test(lines[0]!) &&
      !BLIND_SUMMARY_ALL_PASS_RE.test(lines[0]!))
  ) {
    residualParts.push(summaryText);
  }

  if (residualParts.length > 0) {
    const residual = residualParts.join("\n");
    for (const srcLine of testSourceLines) {
      if (residual.includes(srcLine)) {
        throw new Error("FC-3 防泄题熔断：黑盒测试摘要残余文本包含原始 jenny_test 断言源码");
      }
    }
    for (const lit of testLiterals) {
      if (residual.includes(lit)) {
        throw new Error("FC-3 防泄题熔断：黑盒测试摘要残余文本包含原始 jenny_test 字面量或测试描述");
      }
    }
    throw new Error("FC-3 防泄题熔断：黑盒测试摘要包含固定白名单模板之外的未授权内容");
  }
}

/**
 * Q3 + FC-3：将 `jenny run <mod>.jni --strict-handles --json` 输出格式化为严格去敏的黑盒失败摘要。
 * 固定行格式：`断言 #<1-based 序号>（被测函数 <fn_name>）：<kind>`；
 * 返回前强制执行 FC-3 防泄题自检（零路径、零坐标、零测试源码/字面量）。
 */
export function formatBlindTestFailureSummary(
  runJsonStdout: string,
  originalJniText: string,
  jniPath?: string,
): BlindTestSummary {
  let parsed: unknown;
  try {
    parsed = JSON.parse(runJsonStdout.trim());
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`无法解析 jenny run --json 输出：${msg}`);
  }
  if (!isRecord(parsed)) {
    throw new Error("jenny run --json 输出根节点必须为 JSON 对象");
  }

  const checkStatus = typeof parsed["check"] === "string" ? parsed["check"] : "unknown";
  const unsupported = Array.isArray(parsed["unsupported"]) ? parsed["unsupported"] : [];
  const rawOutcomes = Array.isArray(parsed["outcomes"]) ? parsed["outcomes"] : [];
  const runFiles = Array.isArray(parsed["files"])
    ? parsed["files"].filter((x): x is string => typeof x === "string")
    : [];

  const knownTargetPath = jniPath ?? runFiles.find((f) => f.toLowerCase().endsWith(".jni"));
  const hasKnownTargetPath = knownTargetPath !== undefined;
  const effectivePath = knownTargetPath ?? "target.jni";
  const decls = collectDeclaredTargets(originalJniText, effectivePath);
  const { items: testItems, testSourceLines, testLiterals } = collectBlueprintTestItems(originalJniText, effectivePath);

  const failures: BlindTestFailureItem[] = [];
  let passCount = 0;

  for (let i = 0; i < rawOutcomes.length; i += 1) {
    const raw = rawOutcomes[i];
    if (!isRecord(raw)) continue;
    const rawKind = typeof raw["kind"] === "string" ? raw["kind"] : "fail";
    const kind = VALID_OUTCOME_KINDS.has(rawKind) ? rawKind : "fail";
    if (kind === "pass") {
      passCount += 1;
      continue;
    }
    const name = typeof raw["name"] === "string" ? raw["name"] : "";
    const detail = typeof raw["detail"] === "string" ? raw["detail"] : "";
    const targetFn = resolveTargetFnForOutcome(
      name,
      detail,
      i,
      rawOutcomes.length,
      testItems,
      decls,
      effectivePath,
      hasKnownTargetPath,
    );
    const index = i + 1;
    const line = `断言 #${index}（被测函数 ${targetFn}）：${kind}`;
    failures.push({ index, targetFn, kind, line });
  }

  let summaryText = "";
  if (checkStatus === "failed") {
    summaryText = "前置静态检查未通过，未执行黑盒验收测试。";
  } else if (failures.length > 0) {
    summaryText = [
      `黑盒验收测试未通过（共 ${rawOutcomes.length} 项，通过 ${passCount} 项，失败 ${failures.length} 项）：`,
      ...failures.map((f) => f.line),
    ].join("\n");
  } else if (unsupported.length > 0) {
    summaryText = `黑盒验收存在 ${unsupported.length} 个不可执行声明。`;
  } else {
    summaryText = `黑盒验收测试全部通过（${passCount}/${rawOutcomes.length}）。`;
  }

  // FC-3 出口防泄题强制自检
  const allowedTargetNames = new Set<string>([
    ...decls.freeFns,
    ...decls.typeNames,
    ...decls.qualifiedMethods,
    ...decls.methodOwners.keys(),
  ]);
  const forbiddenPaths = jniPath !== undefined ? [jniPath, ...runFiles] : runFiles;
  assertBlindSummaryNoLeak(summaryText, failures, forbiddenPaths, testSourceLines, testLiterals, allowedTargetNames);

  return {
    checkStatus,
    totalCount: rawOutcomes.length,
    passCount,
    failCount: failures.length,
    unsupportedCount: unsupported.length,
    failures,
    summaryText,
  };
}
