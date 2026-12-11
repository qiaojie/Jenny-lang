// ============================================================================
// formal_diff —— 形式化派生预言机差分器（regress E42，纯 Node，零 Lean 依赖）
//
// 依据：docs/design/tools/formal_pipeline_integration_design.md §3.1、§3.3、§4.1；
//       docs/handoff/T-20261127-formal-a1-f1-oracle.md；
//       docs/log/tasks/T-20261127-formal-a1-f1-oracle.md（设计卡 FC-1～FC-10）。
//
// 用法：
//   node tools/formal_diff.ts [--no-formal-lags] [--vectors <path>] [--gaps <path>]
//
// 退出码：
//   0  全部 predicateCases 与 matrixCases 匹配（或经合法未过期的双向棘轮豁免覆盖）
//   1  向量/豁免表格式错误、夹具污染、解析失败、预言机失配、棘轮过期/实测漂移，
//      或开启 --no-formal-lags 时存在 formal_lags 条目
//   2  命令行用法错误
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { coreOf } from "../src/core/lower.ts";
import type { EnumDecl, ErrorDecl, FnDecl, StructDecl, TypeAliasDecl, TypeExpr } from "../src/core/ast.ts";
import { checkModule, isWarningCode } from "../src/sema/check.ts";
import { resetCompilerState } from "../src/state_reset.ts";
import {
  baseIndex,
  boxableType,
  isExclusiveViewType,
  nonViewType,
  predicate,
  sharedValueType,
  trivialCopyType,
  uniqueMoveType,
  withTypeParams,
  type PredAnswer,
  type PredIndex,
  type PredName,
} from "../src/sema/predicates.ts";

const here = dirname(fileURLToPath(import.meta.url));
const compilerDir = join(here, "..");
const repoRoot = join(compilerDir, "..");

const DEFAULT_VECTORS_PATH = join(repoRoot, "formal", "vectors", "f1_predicates.json");
const DEFAULT_GAPS_PATH = join(here, "formal_diff.gaps.json");
const COMPILER_LEDGER_PATH = join(repoRoot, "docs", "ledger", "compiler.md");
const FORMAL_LEDGER_PATH = join(repoRoot, "docs", "ledger", "formal.md");

const PRED_SLOT_NAMES = [
  "isView",
  "treeOnly",
  "domainBound",
  "arenaStorable",
  "mayContainStrongGc",
  "needsDrop",
  "send",
  "sync",
  "trivialCopy",
  "uniqueMove",
  "sharedValue",
  "nonView",
  "nonViewStrict",
  "boxable",
  "boxableStrict",
  "isExclusiveView",
  "ffiSafe",
] as const;

type SlotKey = (typeof PRED_SLOT_NAMES)[number];

const BASE_PREDS: readonly PredName[] = [
  "isView",
  "treeOnly",
  "domainBound",
  "arenaStorable",
  "mayContainStrongGc",
  "needsDrop",
  "send",
  "sync",
  "ffiSafe",
];

const VALID_ANSWERS: ReadonlySet<string> = new Set(["yes", "no", "deferred"]);
const VALID_DIAG_RE = /^(E\d{4}|gapAtomicScalar)$/;
const VALID_OBSERVED_DIAG_RE = /^E\d{4}$/;
const COMPILER_OWNER_RE = /^(D\d+|S\d+(\.\d+)*)$/;
const FORMAL_OWNER_RE = /^FM\d+$/;
const LEDGER_CLOSED_STATUSES: ReadonlySet<string> = new Set(["已关闭", "已验收"]);

// 固定夹具头（设计卡 §0.5.3，轻型 Bridge TCB）：启动期经 FC-5 自检保证 0 解析/语义错误
const FIXTURE_PRELUDE = `
pub trait P {}
pub struct PlainS<T> { v: T }
pub struct DropS<T> { v: T }
impl<T> DropS<T> { fn drop(own self) {} }
pub enum PlainE<T> { A(T), B }
pub enum DropE<T> { A(T), B }
impl<T> DropE<T> { fn drop(own self) {} }
pub struct ViewS { s: str }
pub struct Plain2 { a: i64, b: bool }
pub error Err { Bad(i64) }
pub type AliasI64 = i64
pub type AliasHandle = handle i64
pub type AliasArena = arena i64
pub type AliasGcWeak = gc(weak) i64
pub type AliasWrap<T> = handle T
pub type AliasHeap<T> = heap T
pub type AliasOpt<T> = T?
pub type AliasArena1<T> = arena T
pub type AliasArenaMut1<T> = arena(mut) T
pub type AliasArenaSlice1<T> = arena []T
pub type AliasBorrow1<T> = borrow T
pub type AliasGcWeak1<T> = gc(weak) T
`;

interface PredicateCase {
  readonly id: string;
  readonly sty: string;
  readonly jennyType: string;
  readonly typeParams: readonly string[];
  readonly predicates: Record<SlotKey, PredAnswer>;
}

interface MatrixCase {
  readonly id: string;
  readonly sty: string;
  readonly jennyType: string;
  readonly typeParams: readonly string[];
  readonly phase: "source" | "inst";
  readonly expectedDiags: readonly string[];
  readonly extraDecl?: string;
}

interface VectorFile {
  readonly schemaVersion: number;
  readonly source: string;
  readonly predicateCases: readonly PredicateCase[];
  readonly matrixCases: readonly MatrixCase[];
}

interface GapEntry {
  readonly caseId: string;
  readonly direction: "compiler_lags" | "formal_lags";
  readonly owner: string;
  readonly observed: readonly string[];
  readonly reason: string;
}

interface GapsFile {
  readonly gaps: readonly GapEntry[];
}

function fail(msg: string, code = 1): never {
  console.error(`[formal_diff] FAIL: ${msg}`);
  process.exit(code);
}

function usage(): never {
  console.error(
    "用法：node tools/formal_diff.ts [--no-formal-lags] [--vectors <path>] [--gaps <path>]",
  );
  process.exit(2);
}

// ---------------- 命令行解析（FC-10） ----------------

let noFormalLags = false;
let vectorsPath = DEFAULT_VECTORS_PATH;
let gapsPath = DEFAULT_GAPS_PATH;

const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i]!;
  if (a === "--no-formal-lags") {
    noFormalLags = true;
  } else if (a === "--vectors") {
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) usage();
    vectorsPath = resolve(v);
  } else if (a === "--gaps") {
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) usage();
    gapsPath = resolve(v);
  } else if (a === "--help" || a === "-h") {
    console.log("用法：node tools/formal_diff.ts [--no-formal-lags] [--vectors <path>] [--gaps <path>]");
    process.exit(0);
  } else {
    console.error(`[formal_diff] 未知参数：${a}`);
    usage();
  }
}

// ---------------- 台账总览解析（FC-8 对称核验） ----------------

function parseLedgerOverviewStatuses(filePath: string): Map<string, string> {
  if (!existsSync(filePath)) {
    fail(`FC-8: 缺少台账文件 ${filePath}`);
  }
  const text = readFileSync(filePath, "utf8");
  const lines = text.split(/\r?\n/);
  const out = new Map<string, string>();
  let inOverview = false;
  const rowRe = /^\|\s*(?:\[\*\*([A-Z]{1,3}\d+)\*\*\]\([^)]*\)|\*\*([A-Z]{1,3}\d+)\*\*)\s*\|/;
  for (const line of lines) {
    if (/^##\s+总览/.test(line)) {
      inOverview = true;
      continue;
    }
    if (inOverview && /^##\s+/.test(line)) {
      break;
    }
    if (!inOverview) continue;
    const m = rowRe.exec(line);
    if (m === null) continue;
    const id = m[1] ?? m[2]!;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    // 7 列总览表：ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期
    const status = cells[5] ?? "";
    out.set(id, status);
  }
  return out;
}

// ---------------- JSON 装载与结构校验（FC-1～FC-4、FC-7、FC-8） ----------------

function readJsonStrict(filePath: string, fcTag: string): unknown {
  if (!existsSync(filePath)) {
    fail(`${fcTag}: 文件不存在：${filePath}`);
  }
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (e) {
    fail(`${fcTag}: JSON 解析失败（${filePath}）：${e instanceof Error ? e.message : String(e)}`);
  }
}

function loadVectors(filePath: string): { vectors: VectorFile; allCaseIds: Set<string> } {
  const raw = readJsonStrict(filePath, "FC-1");
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    fail(`FC-1: 向量根对象非法（${filePath}）`);
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    fail(`FC-1: schemaVersion 必须为 1，实际为 ${JSON.stringify(obj.schemaVersion)}`);
  }
  if (typeof obj.source !== "string" || obj.source.trim() === "") {
    fail(`FC-1: source 字段缺失或为空`);
  }
  if (!Array.isArray(obj.predicateCases) || obj.predicateCases.length === 0) {
    fail(`FC-2: predicateCases 必须为非空数组`);
  }
  if (!Array.isArray(obj.matrixCases) || obj.matrixCases.length === 0) {
    fail(`FC-2: matrixCases 必须为非空数组`);
  }

  const allCaseIds = new Set<string>();
  const predicateCases: PredicateCase[] = [];
  for (let i = 0; i < obj.predicateCases.length; i += 1) {
    const c = obj.predicateCases[i];
    if (c === null || typeof c !== "object" || Array.isArray(c)) {
      fail(`FC-3: predicateCases[${i}] 非对象`);
    }
    const r = c as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.trim() === "") fail(`FC-3: predicateCases[${i}] 缺 id`);
    if (allCaseIds.has(r.id)) fail(`FC-2: 重复的 caseId：${r.id}`);
    allCaseIds.add(r.id);
    if (typeof r.sty !== "string" || r.sty.trim() === "") fail(`FC-3: ${r.id} 缺 sty`);
    if (typeof r.jennyType !== "string" || r.jennyType.trim() === "") fail(`FC-3: ${r.id} 缺 jennyType`);
    if (!Array.isArray(r.typeParams) || !r.typeParams.every((x) => typeof x === "string" && x.trim() !== "")) {
      fail(`FC-3: ${r.id} 的 typeParams 非字符串数组`);
    }
    if (r.predicates === null || typeof r.predicates !== "object" || Array.isArray(r.predicates)) {
      fail(`FC-3: ${r.id} 缺 predicates 对象`);
    }
    const pr = r.predicates as Record<string, unknown>;
    const prKeys = Object.keys(pr);
    if (prKeys.length !== PRED_SLOT_NAMES.length) {
      fail(`FC-3: ${r.id} 的 predicates 键数为 ${prKeys.length}，期望 ${PRED_SLOT_NAMES.length}`);
    }
    const preds = {} as Record<SlotKey, PredAnswer>;
    for (const k of PRED_SLOT_NAMES) {
      const v = pr[k];
      if (typeof v !== "string" || !VALID_ANSWERS.has(v)) {
        fail(`FC-3: ${r.id}.${k} 非法三态值：${JSON.stringify(v)}`);
      }
      preds[k] = v as PredAnswer;
    }
    predicateCases.push({
      id: r.id,
      sty: r.sty,
      jennyType: r.jennyType,
      typeParams: r.typeParams as string[],
      predicates: preds,
    });
  }

  const matrixCases: MatrixCase[] = [];
  for (let i = 0; i < obj.matrixCases.length; i += 1) {
    const c = obj.matrixCases[i];
    if (c === null || typeof c !== "object" || Array.isArray(c)) {
      fail(`FC-4: matrixCases[${i}] 非对象`);
    }
    const r = c as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.trim() === "") fail(`FC-4: matrixCases[${i}] 缺 id`);
    if (allCaseIds.has(r.id)) fail(`FC-2: 重复的 caseId：${r.id}`);
    allCaseIds.add(r.id);
    if (typeof r.sty !== "string" || r.sty.trim() === "") fail(`FC-4: ${r.id} 缺 sty`);
    if (typeof r.jennyType !== "string" || r.jennyType.trim() === "") fail(`FC-4: ${r.id} 缺 jennyType`);
    if (!Array.isArray(r.typeParams) || !r.typeParams.every((x) => typeof x === "string" && x.trim() !== "")) {
      fail(`FC-4: ${r.id} 的 typeParams 非字符串数组`);
    }
    if (r.phase !== "source" && r.phase !== "inst") {
      fail(`FC-4: ${r.id} 的 phase 非法：${JSON.stringify(r.phase)}`);
    }
    if (!Array.isArray(r.expectedDiags)) {
      fail(`FC-4: ${r.id} 的 expectedDiags 必须为字符串数组`);
    }
    for (const d of r.expectedDiags) {
      if (typeof d !== "string" || !VALID_DIAG_RE.test(d)) {
        fail(`FC-4: ${r.id} 含未知 expectedDiag：${JSON.stringify(d)}`);
      }
    }
    if (r.extraDecl !== undefined && typeof r.extraDecl !== "string") {
      fail(`FC-4: ${r.id} 的 extraDecl 必须为字符串`);
    }
    matrixCases.push({
      id: r.id,
      sty: r.sty,
      jennyType: r.jennyType,
      typeParams: r.typeParams as string[],
      phase: r.phase,
      expectedDiags: r.expectedDiags as string[],
      extraDecl: r.extraDecl as string | undefined,
    });
  }

  return {
    vectors: {
      schemaVersion: 1,
      source: obj.source,
      predicateCases,
      matrixCases,
    },
    allCaseIds,
  };
}

function loadGaps(filePath: string, allCaseIds: ReadonlySet<string>): Map<string, GapEntry> {
  const raw = readJsonStrict(filePath, "FC-7");
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    fail(`FC-7: gaps 根对象非法（${filePath}）`);
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.gaps)) {
    fail(`FC-7: gaps 字段必须为数组`);
  }

  const compilerLedger = parseLedgerOverviewStatuses(COMPILER_LEDGER_PATH);
  const formalLedger = parseLedgerOverviewStatuses(FORMAL_LEDGER_PATH);

  const byId = new Map<string, GapEntry>();
  for (let i = 0; i < obj.gaps.length; i += 1) {
    const g = obj.gaps[i];
    if (g === null || typeof g !== "object" || Array.isArray(g)) {
      fail(`FC-7: gaps[${i}] 非对象`);
    }
    const r = g as Record<string, unknown>;
    if (typeof r.caseId !== "string" || r.caseId.trim() === "") {
      fail(`FC-7: gaps[${i}] 缺 caseId`);
    }
    if (!allCaseIds.has(r.caseId)) {
      fail(`FC-7: gaps[${i}] 引用了向量中不存在的悬空 caseId：${r.caseId}`);
    }
    if (byId.has(r.caseId)) {
      fail(`FC-7: gaps 表存在重复 caseId：${r.caseId}`);
    }
    if (r.direction !== "compiler_lags" && r.direction !== "formal_lags") {
      fail(`FC-8: ${r.caseId} 的 direction 非法：${JSON.stringify(r.direction)}`);
    }
    if (typeof r.reason !== "string" || r.reason.trim() === "") {
      fail(`FC-8: ${r.caseId} 的 reason 不能为空`);
    }
    if (typeof r.owner !== "string" || r.owner.trim() === "") {
      fail(`FC-8: ${r.caseId} 的 owner 不能为空`);
    }
    if (!Array.isArray(r.observed) || !r.observed.every((x) => typeof x === "string" && VALID_OBSERVED_DIAG_RE.test(x))) {
      fail(`FC-9: ${r.caseId} 必须声明合法的 observed 码集合（E#### 字符串数组），实际为 ${JSON.stringify(r.observed)}`);
    }

    // FC-8 对称台账校验
    if (r.direction === "compiler_lags") {
      if (!COMPILER_OWNER_RE.test(r.owner)) {
        fail(`FC-8: ${r.caseId}（compiler_lags）的 owner 格式非法：${r.owner}（须为 Dxxx 或切片号如 S2.4）`);
      }
      if (/^D\d+$/.test(r.owner)) {
        const st = compilerLedger.get(r.owner);
        if (st === undefined) {
          fail(`FC-8: ${r.caseId} 引用的 ${r.owner} 不存在于 docs/ledger/compiler.md 总览表`);
        }
        if (LEDGER_CLOSED_STATUSES.has(st)) {
          fail(`FC-8: ${r.caseId} 引用的 ${r.owner} 在 docs/ledger/compiler.md 状态已为“${st}”，不可再挂豁免`);
        }
      }
    } else {
      if (!FORMAL_OWNER_RE.test(r.owner)) {
        fail(`FC-8: ${r.caseId}（formal_lags）的 owner 格式非法：${r.owner}（须为 FMxx）`);
      }
      const st = formalLedger.get(r.owner);
      if (st === undefined) {
        fail(`FC-8: ${r.caseId} 引用的 ${r.owner} 不存在于 docs/ledger/formal.md 总览表`);
      }
      if (LEDGER_CLOSED_STATUSES.has(st)) {
        fail(`FC-8: ${r.caseId} 引用的 ${r.owner} 在 docs/ledger/formal.md 状态已为“${st}”，不可再挂豁免`);
      }
    }

    byId.set(r.caseId, {
      caseId: r.caseId,
      direction: r.direction,
      owner: r.owner,
      observed: r.observed as string[],
      reason: r.reason,
    });
  }
  return byId;
}

// ---------------- 固定夹具初始化与自检（FC-5） ----------------

function buildPreludeIndex(): PredIndex {
  resetCompilerState();
  const parsed = parseTokens(lex(FIXTURE_PRELUDE, "formal_diff_prelude.jn").tokens, "formal_diff_prelude.jn");
  if (parsed.diagnostics.length > 0) {
    fail(
      `FC-5: 固定夹具头解析失败：${parsed.diagnostics.map((d) => `${d.code ?? "NULL"}:${d.message}`).join("; ")}`,
    );
  }
  const semaDiags = checkModule(parsed.file, [], null, null, true).filter((d) => !isWarningCode(d.code));
  if (semaDiags.length > 0) {
    fail(
      `FC-5: 固定夹具头自身含语义错误：${semaDiags.map((d) => `${d.code ?? "NULL"}@L${d.span.startLine}:${d.message}`).join("; ")}`,
    );
  }
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl | ErrorDecl>();
  const typeAliases = new Map<string, TypeAliasDecl>();
  const methods = new Map<string, FnDecl>();
  for (const d of coreOf(parsed.file).items) {
    if (d.kind === "StructDecl") structs.set(d.name, d);
    else if (d.kind === "EnumDecl" || d.kind === "ErrorDecl") enums.set(d.name, d);
    else if (d.kind === "TypeAliasDecl") typeAliases.set(d.name, d);
    else if (d.kind === "ImplDecl") {
      const owner = d.target.path.join(".");
      for (const m of d.members) {
        if (m.kind === "FnDecl") methods.set(`${owner}.${m.name}`, m);
      }
    }
  }
  return baseIndex({ structs, enums, typeAliases, methods });
}

// ---------------- 比对辅助 ----------------

function normCodeSet(codes: readonly string[]): string[] {
  return [...new Set(codes)].sort();
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function evalPredicateSlots(ix0: PredIndex, c: PredicateCase): Record<SlotKey, PredAnswer> {
  const tpDecl = c.typeParams.length > 0 ? `<${c.typeParams.join(", ")}>` : "";
  const wrapped = c.jennyType.includes("!") ? `PlainS<${c.jennyType}>` : c.jennyType;
  const src = `fn probe${tpDecl}(x: ${wrapped}) -> void { }`;
  const r = parseTokens(lex(src, `${c.id}.jn`).tokens, `${c.id}.jn`);
  if (r.diagnostics.length > 0) {
    fail(
      `FC-6: predicateCase ${c.id}（${c.jennyType}）解析失败：${r.diagnostics.map((d) => `${d.code ?? "NULL"}:${d.message}`).join("; ")}`,
    );
  }
  const f = coreOf(r.file).items.find((d): d is FnDecl => d.kind === "FnDecl");
  if (f === undefined || f.params[0]?.type === undefined || f.params[0].type === null) {
    fail(`FC-6: predicateCase ${c.id} 未找到目标 FnDecl 或形参类型`);
  }
  let t: TypeExpr = f.params[0].type;
  if (wrapped !== c.jennyType) {
    if (t.kind !== "TypeName") {
      fail(`FC-6: predicateCase ${c.id} 包装解析非 TypeName`);
    }
    const lastSegArgs = t.segArgs[t.segArgs.length - 1] ?? [];
    if (lastSegArgs[0] === undefined) {
      fail(`FC-6: predicateCase ${c.id} 包装解析缺少实参`);
    }
    t = lastSegArgs[0];
  }
  const ix = withTypeParams(ix0, f.typeParams);
  const out = {} as Record<SlotKey, PredAnswer>;
  for (const name of BASE_PREDS) {
    out[name] = predicate(ix, name, t);
  }
  out.trivialCopy = trivialCopyType(ix, t);
  out.uniqueMove = uniqueMoveType(ix, t);
  out.sharedValue = sharedValueType(ix, t);
  out.nonView = nonViewType(ix, t, false);
  out.nonViewStrict = nonViewType(ix, t, true);
  out.boxable = boxableType(ix, t, false);
  out.boxableStrict = boxableType(ix, t, true);
  out.isExclusiveView = isExclusiveViewType(ix, t);
  return out;
}

function evalMatrixCodes(c: MatrixCase): string[] {
  resetCompilerState();
  const tpDecl = c.typeParams.length > 0 ? `<${c.typeParams.join(", ")}>` : "";
  const extra = c.extraDecl ? `${c.extraDecl}\n` : "";
  const src = `${FIXTURE_PRELUDE}\n${extra}pub struct Probe${tpDecl} { x: ${c.jennyType} }\n`;
  const r = parseTokens(lex(src, `${c.id}.jn`).tokens, `${c.id}.jn`);
  if (r.diagnostics.length > 0) {
    fail(
      `FC-6: matrixCase ${c.id}（${c.jennyType}）解析失败：${r.diagnostics.map((d) => `${d.code ?? "NULL"}:${d.message}`).join("; ")}`,
    );
  }
  const hasProbe = coreOf(r.file).items.some((d) => d.kind === "StructDecl" && d.name === "Probe");
  if (!hasProbe) {
    fail(`FC-6: matrixCase ${c.id} 未找到目标 StructDecl Probe`);
  }
  const diags = checkModule(r.file, [], null, null, true).filter((d) => !isWarningCode(d.code));
  const codes = diags.map((d) => {
    if (d.code === null) fail(`FC-6: matrixCase ${c.id} 产生无码诊断：${d.message}`);
    return d.code.split("_")[0]!;
  });
  return normCodeSet(codes);
}

// ---------------- 主执行流程 ----------------

const { vectors, allCaseIds } = loadVectors(vectorsPath);
const gaps = loadGaps(gapsPath, allCaseIds);
const ix0 = buildPreludeIndex();

const failures: string[] = [];
let compilerLagsCount = 0;
let formalLagsCount = 0;
let predPassed = 0;
let matrixPassed = 0;

for (const c of vectors.predicateCases) {
  const actual = evalPredicateSlots(ix0, c);
  const diffs: string[] = [];
  for (const k of PRED_SLOT_NAMES) {
    if (actual[k] !== c.predicates[k]) {
      diffs.push(`${k}: expected=${c.predicates[k]}, actual=${actual[k]}`);
    }
  }
  const gap = gaps.get(c.id);
  if (diffs.length === 0) {
    if (gap !== undefined) {
      failures.push(`FC-9 棘轮过期（predicate ${c.id}，${c.jennyType}）：两边已一致，请从 formal_diff.gaps.json 删除该条（owner=${gap.owner}）`);
    } else {
      predPassed += 1;
    }
  } else {
    if (gap !== undefined) {
      if (gap.direction === "compiler_lags") compilerLagsCount += 1;
      else formalLagsCount += 1;
      predPassed += 1;
    } else {
      failures.push(`predicate ${c.id}（${c.jennyType} | ${c.sty}）失配：${diffs.join("；")}`);
    }
  }
}

for (const c of vectors.matrixCases) {
  const actualCodes = evalMatrixCodes(c);
  const expectedCodes = normCodeSet(c.expectedDiags);
  const exactMatch = sameStringArray(actualCodes, expectedCodes);
  const gap = gaps.get(c.id);

  if (exactMatch) {
    if (gap !== undefined) {
      failures.push(
        `FC-9 棘轮过期（matrix ${c.id}，${c.jennyType}）：两边已精确一致 ${JSON.stringify(actualCodes)}，请从 formal_diff.gaps.json 删除该条（owner=${gap.owner}）`,
      );
    } else {
      matrixPassed += 1;
    }
  } else if (gap !== undefined) {
    const frozenObserved = normCodeSet(gap.observed);
    if (!sameStringArray(actualCodes, frozenObserved)) {
      failures.push(
        `FC-9 棘轮漂移（matrix ${c.id}，${c.jennyType}，owner=${gap.owner}）：实测码集合 ${JSON.stringify(actualCodes)} ≠ 冻结 observed ${JSON.stringify(frozenObserved)}（预期 ${JSON.stringify(expectedCodes)}），请核对并更新或删除豁免`,
      );
    } else {
      if (gap.direction === "compiler_lags") compilerLagsCount += 1;
      else formalLagsCount += 1;
      matrixPassed += 1;
    }
  } else {
    failures.push(
      `matrix ${c.id}（${c.jennyType} | ${c.sty} | phase=${c.phase}）失配：expected=${JSON.stringify(expectedCodes)}, actual=${JSON.stringify(actualCodes)}`,
    );
  }
}

if (noFormalLags && formalLagsCount > 0) {
  const fmList = [...gaps.values()]
    .filter((g) => g.direction === "formal_lags")
    .map((g) => `${g.caseId}(${g.owner})`)
    .join(", ");
  failures.push(`FC-10: --no-formal-lags 开启时存在 ${formalLagsCount} 条 formal_lags 豁免：${fmList}`);
}

const summary = `predicate ${predPassed}/${vectors.predicateCases.length}, matrix ${matrixPassed}/${vectors.matrixCases.length} (compiler_lags=${compilerLagsCount}, formal_lags=${formalLagsCount})`;

if (failures.length > 0) {
  for (const f of failures) console.error(`[formal_diff] ❌ ${f}`);
  console.error(summary);
  process.exit(1);
}

console.log(summary);
