// ============================================================================
// sema/builtin_sync —— 内建类型、错误、常量与方法单一真值源同步器（P-31 1A）
//
// 唯一手改真值源：library/builtin/{marker,scalars,string,vec,slots,domains}.jni
// 生成物：
//   1. compiler/src/sema/builtins.gen.ts（编译器静态检验表）
//   2. docs/design/specs/reference/17_builtins_registry.md（自动回填起止标记内的汇总表）
//
// 子命令：
//   node src/jenny.ts builtin-sync
//   node src/jenny.ts builtin-check
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BUILTIN_PRECOND_HOST, lookupBuiltinPrecondHost } from "../core/builtin_precond_hosts.ts";
import { decodeJennyStringLit } from "../core/string_lit.ts";
import { expandTargetAliasMethodSig } from "./builtin_target_alias.ts";
import { PANIC_LEVELS } from "../diagnostics/registry.gen.ts";
import { printExpr, printType } from "../frontend/ast_printer.ts";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens, validateBuiltinAttrSchema } from "../frontend/rd_parser.ts";
import type { Attribute, FnDecl, ModuleFile } from "../frontend/surface_ast.ts";

export const BUILTIN_DOC_REL = "docs/design/specs/reference/17_builtins_registry.md";
export const BUILTIN_GEN_REL = "compiler/src/sema/builtins.gen.ts";
export const BUILTIN_AST_GEN_REL = "compiler/src/sema/builtins_ast.gen.ts";
export const BUILTIN_JNI_DIR_REL = "library/builtin";
export const BUILTIN_JNI_FILES = [
  "marker.jni",
  "scalars.jni",
  "string.jni",
  "vec.jni",
  "slots.jni",
  "domains.jni",
  "arena.jni",
] as const;

export interface BuiltinTypeRow {
  readonly names: readonly string[];
  readonly rawName: string;
  readonly status: string;
  readonly stageText: string;
  readonly stage: 1 | 2;
  readonly jniFile: string;
  readonly kind: string;
  readonly ownership: string;
  readonly layout: string;
  readonly constraints: string;
  readonly specRef: string;
}

export interface BuiltinErrorRow {
  readonly name: string;
  readonly status: string;
  readonly stageText: string;
  readonly stage: 1 | 2;
  readonly jniFile: string;
  readonly variants: readonly string[];
  readonly typeKey: string;
  readonly specRef: string;
}

export interface BuiltinConstRow {
  readonly hostGroup: string;
  readonly hosts: readonly string[];
  readonly name: string;
  readonly status: string;
  readonly stageText: string;
  readonly stage: 1 | 2;
  readonly jniFile: string;
  readonly rawType: string;
  readonly initExpr: string;
  readonly desc: string;
  readonly specRef: string;
}

export interface BuiltinConstEntry {
  readonly host: string;
  readonly name: string;
  readonly ty: string;
  readonly initExpr: string;
  readonly isTargetAlias: boolean;
  readonly jniFile: string;
  readonly desc: string;
  readonly specRef: string;
}

export interface BuiltinParamSpec {
  readonly name: string;
  readonly mode: "mut" | "own" | null;
  readonly ty: string;
}

export interface BuiltinMethodRow {
  readonly rawHost: string;
  readonly rawMethods: readonly string[];
  readonly status: string;
  readonly stageText: string;
  readonly stage: 1 | 2;
  readonly jniFile: string;
  readonly rawTypeParams: string;
  readonly rawParams: string;
  readonly rawRet: string;
  readonly retView: "selfIn" | "selfPlace" | "static" | null;
  readonly rawKind: string;
  readonly rawContracts: string;
  readonly contracts: readonly string[];
  readonly specRef: string;
}

export interface BuiltinMethodEntry {
  readonly host: string;
  readonly name: string;
  readonly status: string;
  readonly stage: 1 | 2;
  readonly jniFile: string;
  readonly typeParams: readonly string[];
  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;
  readonly isAssocFn: boolean;
  readonly recvMode: "mut" | "own" | null;
  readonly params: readonly BuiltinParamSpec[];
  readonly retOk: string;
  readonly retErr: string | null;
  readonly retView: "selfIn" | "selfPlace" | "static" | null;
  readonly contracts: readonly string[];
  readonly specRef: string;
  readonly isTargetAlias?: boolean;
  /** P-23：`iter fn` 内建生成器（`next/10` 表 4 `形态` 列 = `iter`）——调用不是值，仅供 for 迭代源/`|>` 流源 */
  readonly isIter: boolean;
  /** P-30 S3-Spin-3：`const fn` 编译期纯确定性内建方法（`R17` 表 4 `形态` 列 = `const`） */
  readonly isConst?: boolean;
  /** P-06 v2.2：`@builtin(builtin_default)` 内建 trait 默认方法 */
  readonly hasBuiltinDefault?: boolean;
}

export interface ParsedBuiltinRegistry {
  readonly types: readonly BuiltinTypeRow[];
  readonly errors: readonly BuiltinErrorRow[];
  readonly constRows: readonly BuiltinConstRow[];
  readonly consts: readonly BuiltinConstEntry[];
  readonly methodRows: readonly BuiltinMethodRow[];
  readonly methods: readonly BuiltinMethodEntry[];
  readonly violations: readonly string[];
  readonly typeSetAliases?: Readonly<Record<string, readonly string[]>>;
  readonly targetAliases?: Readonly<Record<string, { readonly target32: string; readonly target64: string }>>;
  readonly faultCodeNameMap?: Readonly<Record<string, string>>;
  readonly faultCodeVariants?: readonly string[];
  readonly parsedAstByFile?: Readonly<Record<string, readonly ModuleFile[]>>;
}

const FIXED_SIGNED_INTS = ["i8", "i16", "i32", "i64"] as const;
const FIXED_UNSIGNED_INTS = ["u8", "u16", "u32", "u64"] as const;
const FIXED_INTS = [...FIXED_SIGNED_INTS, ...FIXED_UNSIGNED_INTS] as const;
const FLOATS = ["f32", "f64"] as const;
const FIXED_NUMERIC_AND_CHAR = [...FIXED_INTS, ...FLOATS, "char"] as const;
const FIXED_SCALARS = [...FIXED_INTS, ...FLOATS, "bool", "char"] as const;

const SIGNED_INTS_WITH_ALIAS = [...FIXED_SIGNED_INTS, "isize"] as const;
const UNSIGNED_INTS_WITH_ALIAS = [...FIXED_UNSIGNED_INTS, "usize"] as const;
const ALL_INTS_WITH_ALIAS = [...SIGNED_INTS_WITH_ALIAS, ...UNSIGNED_INTS_WITH_ALIAS] as const;
const NUMERIC_AND_CHAR_WITH_ALIAS = [...ALL_INTS_WITH_ALIAS, ...FLOATS, "char"] as const;
const ALL_SCALARS_WITH_ALIAS = [...ALL_INTS_WITH_ALIAS, ...FLOATS, "bool", "char"] as const;

const SCALAR_BYTE_SIZE: Readonly<Record<string, number>> = {
  i8: 1,
  i16: 2,
  i32: 4,
  i64: 8,
  u8: 1,
  u16: 2,
  u32: 4,
  u64: 8,
  f32: 4,
  f64: 8,
  bool: 1,
  char: 4,
};

function stripBackticks(s: string): string {
  return s.trim().replace(/^`+|`+$/g, "").trim();
}

function stripBold(s: string): string {
  return s.trim().replace(/^\*\*|\*\*$/g, "").trim();
}

function parseMarkdownTable(
  md: string,
  startMarker: string,
  endMarker: string,
  violations: string[],
): string[][] {
  const sIdx = md.indexOf(startMarker);
  const eIdx = md.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) {
    violations.push(`缺少表格标记 ${startMarker} .. ${endMarker}`);
    return [];
  }
  const block = md.slice(sIdx + startMarker.length, eIdx);
  const rows: string[][] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("|") || !line.endsWith("|")) continue;
    const cells = line
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => c.replace(/\\\|/g, "|").trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    rows.push(cells);
  }
  return rows.slice(1); // skip header row
}

function detectStage(stageText: string): 1 | 2 {
  return stageText.includes("阶段 2") ? 2 : 1;
}

function extractConstInitExpr(desc: string, violations: string[], host: string, name: string): string {
  const m = desc.match(/`=\s*([^`]+)`/);
  if (!m) {
    violations.push(`BUILTIN_CONSTS ${host}.${name} 缺少机器可读初值 \`= Expr\`：${desc}`);
    return "0";
  }
  return m[1].trim();
}

function expandMethodHosts(rawHost: string): {
  jniHosts: readonly string[];
  allHosts: readonly string[];
  placeholder: string | null;
  skipMethodMap: boolean;
} {
  if (rawHost.startsWith("全体 12 定宽标量") || rawHost.startsWith("全体 14 标量")) {
    return { jniHosts: FIXED_SCALARS, allHosts: ALL_SCALARS_WITH_ALIAS, placeholder: "S", skipMethodMap: false };
  }
  if (rawHost.startsWith("11 个数值/字符定宽标量") || rawHost.startsWith("数值/字符标量")) {
    return {
      jniHosts: FIXED_NUMERIC_AND_CHAR,
      allHosts: NUMERIC_AND_CHAR_WITH_ALIAS,
      placeholder: "S",
      skipMethodMap: false,
    };
  }
  if (rawHost.startsWith("8 个定宽整数标量") || rawHost.startsWith("10 个整数标量")) {
    return { jniHosts: FIXED_INTS, allHosts: ALL_INTS_WITH_ALIAS, placeholder: "I", skipMethodMap: false };
  }
  if (rawHost.startsWith("2 个浮点标量")) {
    return { jniHosts: FLOATS, allHosts: FLOATS, placeholder: "F", skipMethodMap: false };
  }
  if (rawHost.startsWith("定宽整数")) {
    const names = [...rawHost.matchAll(/`([a-z0-9]+)`/g)].map((m) => m[1]);
    return { jniHosts: names, allHosts: names, placeholder: "Self", skipMethodMap: false };
  }
  if (rawHost.includes("全体具名") && rawHost.includes("error")) {
    return { jniHosts: ["<error>"], allHosts: ["<error>"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("parent") && rawHost.includes("error")) {
    return { jniHosts: ["<error_parent>"], allHosts: ["<error_parent>"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("dyn Trait")) {
    return { jniHosts: ["dyn"], allHosts: ["dyn"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("内建类型查询算符")) {
    return { jniHosts: ["<type_query>"], allHosts: ["<type_query>"], placeholder: null, skipMethodMap: true };
  }
  if (rawHost.includes("*(trait)*")) {
    const m = rawHost.match(/`([A-Za-z0-9_]+)`/);
    const h = m ? [m[1]] : [stripBackticks(rawHost)];
    return { jniHosts: h, allHosts: h, placeholder: null, skipMethodMap: false };
  }
  const names = [...rawHost.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/<.*>$/, ""));
  if (names.length > 0) {
    return { jniHosts: names, allHosts: names, placeholder: null, skipMethodMap: false };
  }
  const single = [stripBackticks(rawHost).replace(/<.*>$/, "")];
  return { jniHosts: single, allHosts: single, placeholder: null, skipMethodMap: false };
}

function parseTypeParamsCell(raw: string): {
  typeParams: string[];
  bounds: Record<string, readonly string[]>;
} {
  const clean = raw.replace(/\*\(.*?\)\*/g, "").trim();
  if (clean === "—" || clean === "") return { typeParams: [], bounds: {} };
  const inside = stripBackticks(clean);
  if (!inside || inside === "—") return { typeParams: [], bounds: {} };
  const typeParams: string[] = [];
  const bounds: Record<string, readonly string[]> = {};
  for (const part of inside.split(",")) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg.startsWith("const ")) {
      const m = seg.match(/^const\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/);
      if (m) {
        typeParams.push(`const ${m[1]}: ${m[2].trim()}`);
      }
      continue;
    }
    const colon = seg.indexOf(":");
    if (colon < 0) {
      typeParams.push(seg);
    } else {
      const tp = seg.slice(0, colon).trim();
      const bList = seg
        .slice(colon + 1)
        .split("+")
        .map((x) => x.trim())
        .filter(Boolean);
      typeParams.push(tp);
      bounds[tp] = bList;
    }
  }
  return { typeParams, bounds };
}

const BUILTIN_TRAIT_HOSTS = new Set(["Eq", "Ord", "Hash", "Default", "Clone", "FmtWrite", "Display", "Debug"]);

function parseParamsCell(
  raw: string,
  host: string,
  placeholder: string | null,
): {
  isAssocFn: boolean;
  recvMode: "mut" | "own" | null;
  params: BuiltinParamSpec[];
} {
  let clean = stripBackticks(raw);
  if (clean.startsWith("(") && clean.endsWith(")")) {
    clean = clean.slice(1, -1).trim();
  }
  if (clean === "") {
    return { isAssocFn: true, recvMode: null, params: [] };
  }
  const parts = clean.split(",").map((p) => p.trim()).filter(Boolean);
  let isAssocFn = true;
  let recvMode: "mut" | "own" | null = null;
  const params: BuiltinParamSpec[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i === 0 && (p === "self" || p === "mut self" || p === "own self")) {
      isAssocFn = false;
      recvMode = p === "mut self" ? "mut" : p === "own self" ? "own" : null;
      continue;
    }
    const colon = p.indexOf(":");
    if (colon < 0) continue;
    const left = p.slice(0, colon).trim();
    let ty = p.slice(colon + 1).trim();
    if (placeholder !== null && ty === placeholder) ty = host;
    if (ty === "Self" && !BUILTIN_TRAIT_HOSTS.has(host)) ty = host;
    let mode: "mut" | "own" | null = null;
    let name = left;
    if (left.startsWith("mut ")) {
      mode = "mut";
      name = left.slice(4).trim();
    } else if (left.startsWith("own ")) {
      mode = "own";
      name = left.slice(4).trim();
    }
    params.push({ name, mode, ty });
  }
  return { isAssocFn, recvMode, params };
}

function parseReturnCell(
  raw: string,
  host: string,
  placeholder: string | null,
): { retOk: string; retErr: string | null } {
  const clean = stripBackticks(stripBold(raw));
  let retOk = clean;
  let retErr: string | null = null;
  if (clean.includes("!")) {
    const [okPart, errPart] = clean.split("!").map((x) => x.trim());
    retOk = okPart;
    retErr = errPart;
  }
  if (placeholder !== null) {
    if (retOk === placeholder) retOk = host;
    else if (retOk === `${placeholder}?`) retOk = `${host}?`;
  }
  if (retOk === "Self" && !BUILTIN_TRAIT_HOSTS.has(host)) {
    retOk = host;
  }
  return { retOk, retErr };
}

function parseContractsCell(raw: string): string[] {
  const withoutNotes = raw.replace(/\*\(.*?\)\*/g, "").trim();
  if (withoutNotes === "—" || withoutNotes === "") return [];
  return withoutNotes
    .split(/<br\s*\/?>/i)
    .map((s) => stripBackticks(s))
    .filter((s) => s.startsWith("requires ") || s.startsWith("ensures "));
}

export function parseBuiltinRegistry(md: string): ParsedBuiltinRegistry {
  const violations: string[] = [];

  // 1. BUILTIN_TYPES
  const typeTable = parseMarkdownTable(md, "<!-- BUILTIN_TYPES_START -->", "<!-- BUILTIN_TYPES_END -->", violations);
  const types: BuiltinTypeRow[] = [];
  for (const r of typeTable) {
    if (r.length < 9) {
      violations.push(`BUILTIN_TYPES 列数不足 9：${r.join(" | ")}`);
      continue;
    }
    const rawName = r[0];
    const names = [...rawName.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const status = r[1];
    const stageText = r[2];
    const jniFile = stripBackticks(r[3]);
    const kind = stripBackticks(r[4]);
    const ownership = stripBackticks(stripBold(r[5]));
    const layout = stripBackticks(r[6]);
    const constraints = r[7];
    const specRef = r[8];
    types.push({
      names: names.length > 0 ? names : [stripBackticks(rawName)],
      rawName,
      status,
      stageText,
      stage: detectStage(stageText),
      jniFile,
      kind,
      ownership,
      layout,
      constraints,
      specRef,
    });
  }

  // 2. BUILTIN_ERRORS
  const errTable = parseMarkdownTable(md, "<!-- BUILTIN_ERRORS_START -->", "<!-- BUILTIN_ERRORS_END -->", violations);
  const errors: BuiltinErrorRow[] = [];
  for (const r of errTable) {
    if (r.length < 8) {
      violations.push(`BUILTIN_ERRORS 列数不足 8：${r.join(" | ")}`);
      continue;
    }
    const name = stripBackticks(r[0]);
    const status = r[1];
    const stageText = r[2];
    const jniFile = stripBackticks(r[3]);
    const variants = [...r[4].matchAll(/`([A-Za-z0-9_]+)`/g)].map((m) => m[1]);
    const typeKey = stripBackticks(r[5]).replace(/^"|"$/g, "");
    const specRef = r[7];
    errors.push({
      name,
      status,
      stageText,
      stage: detectStage(stageText),
      jniFile,
      variants,
      typeKey,
      specRef,
    });
  }

  // 3. BUILTIN_CONSTS
  const constTable = parseMarkdownTable(md, "<!-- BUILTIN_CONSTS_START -->", "<!-- BUILTIN_CONSTS_END -->", violations);
  const constRows: BuiltinConstRow[] = [];
  const consts: BuiltinConstEntry[] = [];
  for (const r of constTable) {
    if (r.length < 8) {
      violations.push(`BUILTIN_CONSTS 列数不足 8：${r.join(" | ")}`);
      continue;
    }
    const hostGroup = r[0];
    const host = stripBackticks(hostGroup);
    const name = stripBackticks(r[1]);
    const status = r[2];
    const stageText = r[3];
    const stage = detectStage(stageText);
    const jniFile = stripBackticks(r[4]);
    const rawType = stripBackticks(r[5]);
    const desc = r[6];
    const initExpr = extractConstInitExpr(desc, violations, host, name);
    const specRef = r[7];
    constRows.push({
      hostGroup,
      hosts: [host],
      name,
      status,
      stageText,
      stage,
      jniFile,
      rawType,
      initExpr,
      desc,
      specRef,
    });
    if (stage === 1) {
      consts.push({ host, name, ty: rawType, initExpr, isTargetAlias: false, jniFile, desc, specRef });
      if (host === "i64") {
        consts.push({
          host: "isize",
          name,
          ty: rawType === "i64" ? "isize" : rawType,
          initExpr,
          isTargetAlias: true,
          jniFile,
          desc,
          specRef,
        });
      } else if (host === "u64") {
        consts.push({
          host: "usize",
          name,
          ty: rawType === "u64" ? "usize" : rawType,
          initExpr,
          isTargetAlias: true,
          jniFile,
          desc,
          specRef,
        });
      }
    }
  }

  // 4. BUILTIN_METHODS
  const methodTable = parseMarkdownTable(
    md,
    "<!-- BUILTIN_METHODS_START -->",
    "<!-- BUILTIN_METHODS_END -->",
    violations,
  );
  const methodRows: BuiltinMethodRow[] = [];
  const methods: BuiltinMethodEntry[] = [];
  for (const r of methodTable) {
    if (r.length < 12) {
      violations.push(`BUILTIN_METHODS 列数不足 12：${r.join(" | ")}`);
      continue;
    }
    const rawHost = r[0];
    const rawMethods = [...r[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const status = r[2];
    const stageText = r[3];
    const stage = detectStage(stageText);
    const jniFile = stripBackticks(r[4]);
    const rawTypeParams = r[5];
    const rawParams = r[6];
    const rawRet = r[7];
    const rvRaw = stripBackticks(r[8]);
    let retView: "selfIn" | "selfPlace" | "static" | null = null;
    if (rvRaw === "selfIn" || rvRaw === "selfPlace" || rvRaw === "static") {
      retView = rvRaw;
    } else if (rvRaw !== "" && rvRaw !== "—") {
      violations.push(`BUILTIN_METHODS ${r[0]}.${rawMethods.join("/")}：非法 retView 值 "${rvRaw}"`);
    }
    const rawKind = stripBackticks(r[9]);
    const isIter = rawKind === "iter";
    const isConst = rawKind === "const";
    const rawContracts = r[10];
    const contracts = parseContractsCell(rawContracts);
    const specRef = r[11];

    methodRows.push({
      rawHost,
      rawMethods,
      status,
      stageText,
      stage,
      jniFile,
      rawTypeParams,
      rawParams,
      rawRet,
      retView,
      rawKind,
      rawContracts,
      contracts,
      specRef,
    });

    if (stage === 1) {
      const { jniHosts, allHosts, placeholder, skipMethodMap } = expandMethodHosts(rawHost);
      const jniHostSet = new Set(jniHosts);
      const { typeParams, bounds } = parseTypeParamsCell(rawTypeParams);
      if (!skipMethodMap) {
        for (const h of allHosts) {
          const { isAssocFn, recvMode, params } = parseParamsCell(rawParams, h, placeholder);
          const { retOk, retErr } = parseReturnCell(rawRet, h, placeholder);
          for (const mNameRaw of rawMethods) {
            const mName = mNameRaw.replace(/<.*>$/, "");
            methods.push({
              host: h,
              name: mName,
              status,
              stage,
              jniFile,
              typeParams,
              typeParamBounds: bounds,
              isAssocFn,
              recvMode,
              params,
              retOk,
              retErr,
              retView,
              contracts,
              specRef,
              isTargetAlias: !jniHostSet.has(h),
              isIter,
              ...(isConst ? { isConst: true } : {}),
            });
          }
        }
      }
    }
  }

  // 5. drops(...) 契约标记（P-20 §3.4、next/10 §0）：元素可能 NeedsDrop 的内建容器，其每个 mut self 方法必须写明
  //    drops(T)（会析构元素）或 drops(—)（不析构元素）。漏写或写成别的形态都拒绝，使 DropEff 的“内建容器方法”计入点
  //    有登记可依。标记不进入 requires / ensures 契约（parseContractsCell 已过滤）。
  for (const row of methodRows) {
    if (!DROPS_CONTAINER_HOSTS.has(stripBackticks(row.rawHost)) || !/^\(\s*mut self\b/.test(stripBackticks(row.rawParams))) continue;
    const marks = [...row.rawContracts.matchAll(/`(drops\([^`]*\))`/g)].map((m) => m[1]);
    if (marks.length !== 1 || (marks[0] !== "drops(T)" && marks[0] !== "drops(—)")) {
      violations.push(
        `BUILTIN_METHODS ${stripBackticks(row.rawHost)}.${row.rawMethods.join("/")}：mut self 方法的契约列必须恰有一个 \`drops(T)\` 或 \`drops(—)\` 标记（P-20 §3.4），得到 ${marks.length === 0 ? "无" : marks.join("、")}`,
      );
    }
  }

  return { types, errors, constRows, consts, methodRows, methods, violations };
}

/** 元素可能 NeedsDrop 的内建容器宿主（`drops(...)` 契约标记的适用范围） */
const DROPS_CONTAINER_HOSTS: ReadonlySet<string> = new Set(["Vec<T>", "SlotBuf<T>", "InlineBuf<T, N>", "T?"]);

export const BUILTIN_TYPE_SET_MAP: Readonly<Record<string, readonly string[]>> = {
  SignedInt: ["i8", "i16", "i32", "i64"],
  UnsignedInt: ["u8", "u16", "u32", "u64"],
  Int: ["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64"],
  Float: ["f32", "f64"],
  Numeric: ["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "f32", "f64"],
};

export const BUILTIN_TARGET_ALIAS_MAP: Readonly<
  Record<string, { readonly target32: string; readonly target64: string }>
> = {
  isize: { target32: "i32", target64: "i64" },
  usize: { target32: "u32", target64: "u64" },
};

export const FAULT_CODE_NAME_MAP: Readonly<Record<string, string>> = {
  IntegerOverflow: "INTEGER_OVERFLOW",
  DivideByZero: "DIVIDE_BY_ZERO",
  IndexOutOfBounds: "INDEX_OUT_OF_BOUNDS",
  BadLength: "BAD_LENGTH",
  ContractViolation: "CONTRACT_VIOLATION",
  RefcountOverflow: "REFCOUNT_OVERFLOW",
  OutOfMemory: "OUT_OF_MEMORY",
  StackOverflow: "STACK_OVERFLOW",
  RuntimeBorrowViolation: "RUNTIME_BORROW_VIOLATION",
  BorrowCountOverflow: "BORROW_COUNT_OVERFLOW",
  ArenaStaleAccess: "ARENA_STALE_ACCESS",
  HandlePoolDestroying: "HANDLE_POOL_DESTROYING",
  HandleDestroyWithLiveGuard: "HANDLE_DESTROY_WITH_LIVE_GUARD",
  FaultDuringTeardown: "FAULT_DURING_TEARDOWN",
  DomainSealedAccess: "DOMAIN_SEALED_ACCESS",
  ExclusiveViolation: "EXCLUSIVE_VIOLATION",
  FfiBoundaryFault: "FFI_BOUNDARY_FAULT",
};

export const FAULT_CODE_VARIANTS: readonly string[] = Object.keys(FAULT_CODE_NAME_MAP);

const SYNTAX_CTOR_NAMES = new Set(["[]T", "mut []T", "[N]T", "T?", "T ! E", "(T0, T1, ...)", "dyn Trait", "heap T"]);

/**
 * 阶段 2 句柄行（next/10 表 4 的 `handle(own) T` / `handle T`）→ 检查器用的方法闭集（S2.2-1 返工 m1）。
 * 返回形态只认登记过的四种单元格，认不出的行直接抛错——登记新形态要同时扩这里，不会静默漏掉。
 */
export function handleMethodEntries(reg: ParsedBuiltinRegistry): { host: string; name: string; ret: string; otherArg: boolean }[] {
  const RET: Record<string, string> = {
    "handle T": "weak",
    "borrow T ! HandleError": "guard",
    "borrow(mut) T ! HandleError": "guard_mut",
    bool: "bool",
  };
  const out: { host: string; name: string; ret: string; otherArg: boolean }[] = [];
  for (const r of reg.methodRows) {
    const host = r.rawHost.replace(/`/g, "").trim();
    if (r.stage !== 2 || (host !== "handle(own) T" && host !== "handle T")) continue;
    const ret = RET[r.rawRet.replace(/`/g, "").replace(/\*\(.*$/, "").trim()];
    if (ret === undefined) throw new Error(`builtin-sync：句柄方法 ${host}.${r.rawMethods.join("/")} 的返回单元格 ${r.rawRet} 不在已知形态里`);
    const params = r.rawParams.replace(/`/g, "").trim();
    const otherArg = /^\(self, other: handle T\)/.test(params);
    if (!otherArg && !/^\(self\)/.test(params)) throw new Error(`builtin-sync：句柄方法 ${host}.${r.rawMethods.join("/")} 的形参单元格 ${r.rawParams} 不在已知形态里`);
    for (const m of r.rawMethods) out.push({ host, name: m, ret, otherArg });
  }
  return out;
}

export type BuiltinPrecondSpec =
  | { readonly kind: "size_alloc"; readonly argIndex: number; readonly paramName: string }
  | { readonly kind: "size_add_cap"; readonly argIndex: number; readonly paramName: string }
  | { readonly kind: "size_nonneg_unbounded"; readonly argIndex: number; readonly paramName: string }
  | { readonly kind: "index_lt_len"; readonly argIndex: number; readonly paramName: string }
  | { readonly kind: "index_le_len"; readonly argIndex: number; readonly paramName: string }
  | { readonly kind: "index_lt_cap"; readonly argIndex: number; readonly paramName: string }
  | {
      readonly kind: "slice_start_len";
      readonly startIndex: number;
      readonly lenIndex: number;
      readonly startParam: string;
      readonly lenParam: string;
    }
  | {
      readonly kind: "float_le";
      readonly lhsIndex: number;
      readonly rhsIndex: number;
      readonly lhsParam: string;
      readonly rhsParam: string;
    }
  | {
      readonly kind: "slice_len_ge_self_utf8";
      readonly argIndex: number;
      readonly paramName: string;
    };

export interface BuiltinPrecondEntry {
  readonly rules: readonly BuiltinPrecondSpec[];
  readonly ownArgs: readonly number[];
}

function parseMethodParamsMeta(rawParams: string): { readonly names: string[]; readonly ownArgs: number[] } {
  const inner = rawParams.replace(/`/g, "").trim().replace(/^\(/, "").replace(/\)$/, "").trim();
  if (!inner) return { names: [], ownArgs: [] };
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch === "<" || ch === "(" || ch === "[") depth++;
    else if (ch === ">" || ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  const names: string[] = [];
  const ownArgs: number[] = [];
  for (const part of parts) {
    const p = part.trim();
    if (!p || p === "self" || p === "mut self" || p === "own self") continue;
    const colon = p.indexOf(":");
    const head = (colon >= 0 ? p.slice(0, colon) : p).trim();
    if (/^own\s+/.test(head)) ownArgs.push(names.length);
    const cleaned = head.replace(/^(mut|own)\s+/, "").trim();
    names.push(cleaned);
  }
  return { names, ownArgs };
}

/**
 * G-37 / D278 / D279：从 `library/builtin/*.jni` 的 `requires` 契约自动生成 `jrt` 单一入口前置条件表。
 * 识别不了的新 `requires` 形态直接抛错（失败关闭），确保新增内建尺寸 / 下标接口不静默漏检。
 * 同时由形参模态自动记录 `ownArgs`，供入口在故障时统一释放 `own` 实参，不按方法名特判。
 */
export function builtinPreconditionEntries(reg: ParsedBuiltinRegistry): Record<string, BuiltinPrecondEntry> {
  const out: Record<string, BuiltinPrecondEntry> = {};
  for (const r of reg.methodRows) {
    const reqs = r.contracts.filter((c) => c.startsWith("requires "));
    if (reqs.length === 0) continue;
    const host = lookupBuiltinPrecondHost(r.rawHost);
    if (host === undefined) {
      throw new Error(
        `builtin-sync：宿主 ${r.rawHost}（方法 ${r.rawMethods.join("/")}）含 requires 但不在 NEXT10_HOST_TO_PRECOND_HOST 映射中，请在 core/builtin_precond_hosts.ts 与 jrt.ts 同步登记（D283 失败关闭）`,
      );
    }
    const { names: paramNames, ownArgs } = parseMethodParamsMeta(r.rawParams);
    const hasAdditiveCapEnsures = r.contracts.some((c) => c.startsWith("ensures ") && c.includes("self.len() + "));
    for (const rawMethod of r.rawMethods) {
      const method = rawMethod.replace(/<.*>$/, "").trim();
      const key = `${host}.${method}`;
      const rules: BuiltinPrecondSpec[] = [];
      for (const req of reqs) {
        const body = req.slice("requires ".length).trim();
        let m: RegExpExecArray | null;
        if ((m = /^([A-Za-z_]\w*)\s*>=\s*0$/.exec(body)) !== null) {
          const pName = m[1]!;
          const argIndex = paramNames.indexOf(pName);
          if (argIndex < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 ${pName} 不在形参表 [${paramNames.join(", ")}] 中`);
          if (method === "truncate") {
            rules.push({ kind: "size_nonneg_unbounded", argIndex, paramName: pName });
          } else if (hasAdditiveCapEnsures) {
            rules.push({ kind: "size_add_cap", argIndex, paramName: pName });
          } else {
            rules.push({ kind: "size_alloc", argIndex, paramName: pName });
          }
        } else if ((m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.len\(\)$/.exec(body)) !== null && m[1] === m[2]) {
          const pName = m[1]!;
          const argIndex = paramNames.indexOf(pName);
          if (argIndex < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 ${pName} 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_lt_len", argIndex, paramName: pName });
        } else if (
          (m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.len\(\)\s*&&\s*0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.len\(\)$/.exec(body)) !== null &&
          m[1] === m[2] &&
          m[3] === m[4]
        ) {
          const p1 = m[1]!;
          const p2 = m[3]!;
          const a1 = paramNames.indexOf(p1);
          const a2 = paramNames.indexOf(p2);
          if (a1 < 0 || a2 < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 (${p1}, ${p2}) 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_lt_len", argIndex: a1, paramName: p1 });
          rules.push({ kind: "index_lt_len", argIndex: a2, paramName: p2 });
        } else if (
          host === BUILTIN_PRECOND_HOST.Array &&
          (m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*N\s*&&\s*0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*N$/.exec(body)) !== null &&
          m[1] === m[2] &&
          m[3] === m[4]
        ) {
          const p1 = m[1]!;
          const p2 = m[3]!;
          const a1 = paramNames.indexOf(p1);
          const a2 = paramNames.indexOf(p2);
          if (a1 < 0 || a2 < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 (${p1}, ${p2}) 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_lt_len", argIndex: a1, paramName: p1 });
          rules.push({ kind: "index_lt_len", argIndex: a2, paramName: p2 });
        } else if ((m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.cap\(\)$/.exec(body)) !== null && m[1] === m[2]) {
          const pName = m[1]!;
          const argIndex = paramNames.indexOf(pName);
          if (argIndex < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 ${pName} 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_lt_cap", argIndex, paramName: pName });
        } else if (
          (m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.cap\(\)\s*&&\s*0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<\s*self\.cap\(\)$/.exec(body)) !== null &&
          m[1] === m[2] &&
          m[3] === m[4]
        ) {
          const p1 = m[1]!;
          const p2 = m[3]!;
          const a1 = paramNames.indexOf(p1);
          const a2 = paramNames.indexOf(p2);
          if (a1 < 0 || a2 < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 (${p1}, ${p2}) 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_lt_cap", argIndex: a1, paramName: p1 });
          rules.push({ kind: "index_lt_cap", argIndex: a2, paramName: p2 });
        } else if ((m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*<=\s*self\.len\(\)$/.exec(body)) !== null && m[1] === m[2]) {
          const pName = m[1]!;
          const argIndex = paramNames.indexOf(pName);
          if (argIndex < 0) throw new Error(`builtin-sync：${key} 的 requires 参数 ${pName} 不在形参表 [${paramNames.join(", ")}] 中`);
          rules.push({ kind: "index_le_len", argIndex, paramName: pName });
        } else if (
          (m = /^0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*0\s*<=\s*([A-Za-z_]\w*)\s*&&\s*([A-Za-z_]\w*)\s*\+\s*([A-Za-z_]\w*)\s*<=\s*self\.len\(\)$/.exec(body)) !== null &&
          m[1] === m[3] &&
          m[2] === m[4]
        ) {
          const startParam = m[1]!;
          const lenParam = m[2]!;
          const startIndex = paramNames.indexOf(startParam);
          const lenIndex = paramNames.indexOf(lenParam);
          if (startIndex < 0 || lenIndex < 0) {
            throw new Error(`builtin-sync：${key} 的 requires 参数 (${startParam}, ${lenParam}) 不在形参表 [${paramNames.join(", ")}] 中`);
          }
          rules.push({ kind: "slice_start_len", startIndex, lenIndex, startParam, lenParam });
        } else if (
          (host === BUILTIN_PRECOND_HOST.f32 || host === BUILTIN_PRECOND_HOST.f64) &&
          (m = /^([A-Za-z_]\w*)\s*<=\s*([A-Za-z_]\w*)$/.exec(body)) !== null
        ) {
          // 设计卡 FC-6：ident <= ident 仅对 f32/f64 宿主识别为 float_le；其他宿主继续走下方失败关闭抛错
          const lhsParam = m[1]!;
          const rhsParam = m[2]!;
          const lhsIndex = paramNames.indexOf(lhsParam);
          const rhsIndex = paramNames.indexOf(rhsParam);
          if (lhsIndex < 0 || rhsIndex < 0) {
            throw new Error(`builtin-sync：${key} 的 requires 参数 (${lhsParam}, ${rhsParam}) 不在形参表 [${paramNames.join(", ")}] 中`);
          }
          rules.push({ kind: "float_le", lhsIndex, rhsIndex, lhsParam, rhsParam });
        } else if (
          host === BUILTIN_PRECOND_HOST.char &&
          (m = /^([A-Za-z_]\w*)\.len\(\)\s*>=\s*self\.len_utf8\(\)$/.exec(body)) !== null
        ) {
          // 设计卡 FC-5：dst.len() >= self.len_utf8() 仅对 char 宿主识别；其他宿主继续失败关闭抛错
          const pName = m[1]!;
          const argIndex = paramNames.indexOf(pName);
          if (argIndex < 0) {
            throw new Error(`builtin-sync：${key} 的 requires 参数 ${pName} 不在形参表 [${paramNames.join(", ")}] 中`);
          }
          rules.push({ kind: "slice_len_ge_self_utf8", argIndex, paramName: pName });
        } else {
          throw new Error(`builtin-sync：${key} 含未识别的内建 requires 形态 "${body}"，请在 builtinPreconditionEntries 中显式分类（G-37 失败关闭）`);
        }
      }
      out[key] = { rules, ownArgs };
    }
  }
  return out;
}

export function generateBuiltinsTs(reg: ParsedBuiltinRegistry): string {
  const stage1Types = reg.types.filter(
    (t) => t.stage === 1 || (t.kind === "marker_trait" && t.status.replace(/`/g, "").trim() === "现行"),
  );
  const stage1Errors = reg.errors.filter((e) => e.stage === 1);

  const preludeNames: string[] = [];
  const internalBuiltinTypes: string[] = [];
  const nominalBuiltinTypes: string[] = [];
  const autoMarkerTraits: string[] = [];
  const builtinTraits: string[] = [];
  const opaqueBuiltinStructs: string[] = [];

  for (const t of stage1Types) {
    for (const rawN of t.names) {
      if (SYNTAX_CTOR_NAMES.has(rawN)) continue;
      const base = rawN.replace(/<.*>$/, "");
      if (
        t.kind === "opaque_struct" ||
        t.kind === "builtin_struct" ||
        t.kind === "builtin_enum" ||
        t.kind === "marker_trait" ||
        t.kind === "builtin_trait" ||
        t.kind === "error_root" ||
        t.kind === "builtin_error" ||
        t.kind === "type_set" ||
        t.kind === "type_ctor" ||
        t.kind === "ref_ctor" ||
        t.kind === "error_base"
      ) {
        if (!preludeNames.includes(base)) preludeNames.push(base);
      }
      if (
        t.kind === "type_ctor" ||
        t.kind === "ref_ctor" ||
        t.kind === "error_base"
      ) {
        if (!internalBuiltinTypes.includes(base)) internalBuiltinTypes.push(base);
      }
      if (
        t.kind === "opaque_struct" ||
        t.kind === "builtin_struct" ||
        t.kind === "builtin_enum" ||
        t.kind === "error_root" ||
        t.kind === "builtin_error"
      ) {
        if (!nominalBuiltinTypes.includes(base)) nominalBuiltinTypes.push(base);
      }
      if (t.kind === "marker_trait") {
        if (!autoMarkerTraits.includes(base)) autoMarkerTraits.push(base);
        if (!builtinTraits.includes(base)) builtinTraits.push(base);
      }
      if (t.kind === "builtin_trait") {
        if (!builtinTraits.includes(base)) builtinTraits.push(base);
      }
      if (t.kind === "opaque_struct" || t.kind === "error_root") {
        if (!opaqueBuiltinStructs.includes(base)) opaqueBuiltinStructs.push(base);
      }
    }
  }

  const constMap: Record<string, string> = {};
  const constExprMap: Record<string, string> = {};
  for (const c of reg.consts) {
    constMap[`${c.host}.${c.name}`] = c.ty;
    constExprMap[`${c.host}.${c.name}`] = c.initExpr;
  }

  const lines: string[] = [
    "// ============================================================================",
    "// AUTO-GENERATED by `node src/jenny.ts builtin-sync` from",
    "// `library/builtin/*.jni`. DO NOT EDIT MANUALLY.",
    "// ============================================================================",
    "",
    "export interface GenBuiltinType {",
    "  readonly names: readonly string[];",
    "  readonly status: string;",
    "  readonly stage: 1 | 2;",
    "  readonly jniFile: string;",
    "  readonly kind: string;",
    "  readonly ownership: string;",
    "  readonly layout: string;",
    "  readonly specRef: string;",
    "}",
    "",
    "export interface GenBuiltinError {",
    "  readonly name: string;",
    "  readonly status: string;",
    "  readonly stage: 1 | 2;",
    "  readonly jniFile: string;",
    "  readonly variants: readonly string[];",
    "  readonly typeKey: string;",
    "  readonly specRef: string;",
    "}",
    "",
    "export interface GenBuiltinConst {",
    "  readonly host: string;",
    "  readonly name: string;",
    "  readonly ty: string;",
    "  readonly initExpr: string;",
    "  readonly isTargetAlias: boolean;",
    "  readonly jniFile: string;",
    "  readonly specRef: string;",
    "}",
    "",
    "export interface GenBuiltinParam {",
    "  readonly name: string;",
    "  readonly mode: \"mut\" | \"own\" | null;",
    "  readonly ty: string;",
    "}",
    "",
    "export interface GenBuiltinMethod {",
    "  readonly host: string;",
    "  readonly name: string;",
    "  readonly status: string;",
    "  readonly stage: 1 | 2;",
    "  readonly jniFile: string;",
    "  readonly typeParams: readonly string[];",
    "  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;",
    "  readonly isAssocFn: boolean;",
    "  readonly recvMode: \"mut\" | \"own\" | null;",
    "  readonly params: readonly GenBuiltinParam[];",
    "  readonly retOk: string;",
    "  readonly retErr: string | null;",
    "  readonly retView: \"selfIn\" | \"selfPlace\" | \"static\" | null;",
    "  readonly contracts: readonly string[];",
    "  readonly specRef: string;",
    "  readonly isTargetAlias?: boolean;",
    "  readonly isIter: boolean;",
    "  readonly isConst?: boolean;",
    "  readonly hasBuiltinDefault?: boolean;",
    "}",
    "",
    `export const BUILTIN_TYPES: readonly GenBuiltinType[] = ${JSON.stringify(
      stage1Types.map((t) => ({
        names: t.names,
        status: t.status,
        stage: t.stage,
        jniFile: t.jniFile,
        kind: t.kind,
        ownership: t.ownership,
        layout: t.layout,
        specRef: t.specRef,
      })),
      null,
      2,
    )};`,
    "",
    `export const BUILTIN_ERRORS_ALL: readonly GenBuiltinError[] = ${JSON.stringify(
      reg.errors.map((e) => ({
        name: e.name,
        status: e.status,
        stage: e.stage,
        jniFile: e.jniFile,
        variants: e.variants,
        typeKey: e.typeKey,
        specRef: e.specRef,
      })),
      null,
      2,
    )};`,
    "",
    "/** 阶段 2 句柄方法行（next/10 表 4 的 `handle(own) T` / `handle T`）：检查器的句柄方法闭集由此生成，不手写（S2.2-1 返工 m1） */",
    "export interface GenHandleMethod {",
    "  readonly host: \"handle(own) T\" | \"handle T\";",
    "  readonly name: string;",
    "  readonly ret: \"weak\" | \"guard\" | \"guard_mut\" | \"bool\";",
    "  readonly otherArg: boolean;",
    "}",
    `export const STAGE2_HANDLE_METHODS: readonly GenHandleMethod[] = ${JSON.stringify(handleMethodEntries(reg), null, 2)};`,
    "",
    "/** 内建尺寸 / 下标前置条件表（G-37 / D278 / D279）：由 `library/builtin/*.jni` 的 `requires` 自动生成，供 `jrt` 单一入口执行 */",
    "export type GenBuiltinPrecond =",
    "  | { readonly kind: \"size_alloc\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"size_add_cap\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"size_nonneg_unbounded\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"index_lt_len\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"index_le_len\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"index_lt_cap\"; readonly argIndex: number; readonly paramName: string }",
    "  | { readonly kind: \"slice_start_len\"; readonly startIndex: number; readonly lenIndex: number; readonly startParam: string; readonly lenParam: string }",
    "  | { readonly kind: \"float_le\"; readonly lhsIndex: number; readonly rhsIndex: number; readonly lhsParam: string; readonly rhsParam: string }",
    "  | { readonly kind: \"slice_len_ge_self_utf8\"; readonly argIndex: number; readonly paramName: string };",
    "export interface GenBuiltinPrecondEntry {",
    "  readonly rules: readonly GenBuiltinPrecond[];",
    "  readonly ownArgs: readonly number[];",
    "}",
    `export const BUILTIN_PRECONDITIONS: Readonly<Record<string, GenBuiltinPrecondEntry>> = ${JSON.stringify(builtinPreconditionEntries(reg), null, 2)};`,
    "",
    `export const BUILTIN_ERRORS: readonly GenBuiltinError[] = ${JSON.stringify(
      stage1Errors.map((e) => ({
        name: e.name,
        status: e.status,
        stage: e.stage,
        jniFile: e.jniFile,
        variants: e.variants,
        typeKey: e.typeKey,
        specRef: e.specRef,
      })),
      null,
      2,
    )};`,
    "",
    `export const BUILTIN_CONSTS: readonly GenBuiltinConst[] = ${JSON.stringify(
      reg.consts.map((c) => ({
        host: c.host,
        name: c.name,
        ty: c.ty,
        initExpr: c.initExpr,
        isTargetAlias: c.isTargetAlias,
        jniFile: c.jniFile,
        specRef: c.specRef,
      })),
      null,
      2,
    )};`,
    "",
    `export const BUILTIN_CONST_MAP: Readonly<Record<string, string>> = ${JSON.stringify(constMap, null, 2)};`,
    "",
    `export const BUILTIN_CONST_EXPR_MAP: Readonly<Record<string, string>> = ${JSON.stringify(constExprMap, null, 2)};`,
    "",
    `export const BUILTIN_METHODS_RAW: readonly GenBuiltinMethod[] = ${JSON.stringify(reg.methods, null, 2)};`,
    "",
    `export const BUILTIN_TYPE_SET_ALIASES: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(reg.typeSetAliases ?? BUILTIN_TYPE_SET_MAP, null, 2)};`,
    "",
    `export const BUILTIN_TARGET_ALIASES: Readonly<Record<string, { readonly target32: string; readonly target64: string }>> = ${JSON.stringify(reg.targetAliases ?? BUILTIN_TARGET_ALIAS_MAP, null, 2)};`,
    "",
    `export const FAULT_CODE_NAME_MAP: Readonly<Record<string, string>> = ${JSON.stringify(reg.faultCodeNameMap ?? FAULT_CODE_NAME_MAP, null, 2)};`,
    `export const FAULT_CODE_VARIANTS: readonly string[] = ${JSON.stringify(reg.faultCodeVariants ?? FAULT_CODE_VARIANTS)};`,
    "",
    `export const PRELUDE_BUILTIN_NAMES: ReadonlySet<string> = new Set(${JSON.stringify(preludeNames)});`,
    `export const INTERNAL_BUILTIN_TYPES: ReadonlySet<string> = new Set(${JSON.stringify(internalBuiltinTypes)});`,
    `export const NOMINAL_BUILTIN_TYPES: ReadonlySet<string> = new Set(${JSON.stringify(nominalBuiltinTypes)});`,
    `export const AUTO_MARKER_TRAITS: ReadonlySet<string> = new Set(${JSON.stringify(autoMarkerTraits)});`,
    `export const BUILTIN_TRAITS: ReadonlySet<string> = new Set(${JSON.stringify(builtinTraits)});`,
    `export const OPAQUE_BUILTIN_STRUCTS: ReadonlySet<string> = new Set(${JSON.stringify(opaqueBuiltinStructs)});`,
    "",
  ];
  return lines.join("\n");
}

const FIXED_WIDTH_ONLY_METHODS: ReadonlySet<string> = new Set([
  "to_le_bytes",
  "to_be_bytes",
  "from_le_bytes",
  "from_be_bytes",
  "swap_bytes",
]);

const DROPS_REQUIRED_JNI_HOSTS: ReadonlySet<string> = new Set(["Vec", "SlotBuf", "InlineBuf", "Nullable", "Array"]);
const STRING_FAMILY_HOSTS: ReadonlySet<string> = new Set(["String", "str", "literal", "ArenaStr"]);

/** 非 syntax 属性承载的内部宿主名映射（其余 type_ctor / ref_ctor 统一从 `@builtin(syntax = ...)` 推导，消除平行表） */
const NON_SYNTAX_HOST_REMAP: Readonly<Record<string, string>> = {
  DynObject: "dyn",
  ErrorValue: "<error>",
  ChainedError: "<error_parent>",
};

function pascalToScreamingSnake(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
}

function getBuiltinAttr(attrs: readonly Attribute[] | undefined): Attribute | undefined {
  return attrs?.find((a) => a.name === "builtin");
}

function getAttrKv(attr: Attribute | undefined, key: string): string | null {
  if (!attr) return null;
  const found = attr.args.find((a) => a.key === key);
  if (!found) return null;
  if (found.kind === "string") {
    return decodeJennyStringLit(found.text);
  }
  return found.text;
}

function formatDeclTypeName(name: string, typeParams: readonly { readonly name: string; readonly isConst?: boolean; readonly isPack?: boolean; readonly constType?: unknown }[]): string {
  if (typeParams.length === 0) return name;
  const parts = typeParams.map((tp) => {
    if (tp.isPack) return `...${tp.name}`;
    if (tp.isConst) {
      const ct = tp.constType ? printType(tp.constType as Parameters<typeof printType>[0]) : "isize";
      return `const ${tp.name}: ${ct}`;
    }
    return tp.name;
  });
  return `${name}<${parts.join(", ")}>`;
}

function formatOwnershipLabel(
  ownership: string | null,
  drop: string | null,
  typeParams: readonly { readonly name: string; readonly isConst?: boolean; readonly isPack?: boolean }[] = [],
): string {
  if (!ownership) return "—";
  if (ownership === "Structural") {
    const nonConst = typeParams.filter((tp) => !tp.isConst).map((tp) => (tp.isPack ? `${tp.name}0, ${tp.name}1, ...` : tp.name));
    if (nonConst.length > 0) return `Structural(${nonConst.join(", ")})`;
  }
  return drop === "NeedsDrop" ? `${ownership} ∧ NeedsDrop` : ownership;
}

function deriveStructLayout(
  bKind: string,
  layoutAttr: string | null,
  syntax: string | null,
  members: readonly { readonly kind: string; readonly vis?: string | null; readonly name?: string; readonly type?: unknown; readonly isPack?: boolean }[],
): string {
  if (syntax === "heap T") return "fields: { addr: usize } (1P; heap dyn 2P; heap fn 3P)";
  if (syntax === "borrow T" || syntax === "borrow(mut) T") return "实现定义 (TreeOnly)";
  if (layoutAttr !== "fields") return layoutAttr ?? "fields";
  const fields = members.filter((m) => m.kind === "FieldDecl");
  if (fields.length === 0) return "fields";
  if (fields.some((f) => f.isPack)) {
    const fieldStrs = fields.map((f) => {
      const ty = printType(f.type as Parameters<typeof printType>[0]);
      return `${f.vis ? `${f.vis} ` : ""}${f.isPack ? "..." : ""}${f.name}: ${ty}`;
    });
    return `fields: { ${fieldStrs.join(", ")} } (栈内联积类型)`;
  }
  const fieldStrs = fields.map((f) => {
    const ty = printType(f.type as Parameters<typeof printType>[0]);
    return `${f.vis ? `${f.vis} ` : ""}${f.name}: ${ty}`;
  });
  const body = `{ ${fieldStrs.join(", ")} }`;
  const tys = fields.map((f) => printType(f.type as Parameters<typeof printType>[0]));
  const isPtrSized = (ty: string): boolean =>
    ty === "usize" || ty === "isize" || ty.startsWith("raw ") || ty.startsWith("raw(mut) ") || ty.startsWith("raw? ") || ty.startsWith("raw(mut)? ");
  if (tys.every(isPtrSized)) {
    return `fields: ${body} (${fields.length}P)`;
  }
  if (tys.every((ty) => ty in SCALAR_BYTE_SIZE)) {
    const totalBytes = tys.reduce((acc, ty) => acc + SCALAR_BYTE_SIZE[ty]!, 0);
    return bKind === "ref_ctor" ? `${totalBytes}B ${body}` : `fields: ${body} (${totalBytes}B)`;
  }
  return `fields: ${body}`;
}

function deriveEnumLayout(
  layoutAttr: string | null,
  variants: readonly { readonly tuplePayload: unknown; readonly recordPayload: unknown }[],
): string {
  if (layoutAttr !== "enum") return layoutAttr ?? "enum";
  const allUnit = variants.length > 0 && variants.every((v) => v.tuplePayload === null && v.recordPayload === null);
  return allUnit ? "enum (1B)" : "enum";
}

function formatStatusCell(stageAttr: string | null): string {
  return stageAttr === "vnext" ? "`vnext`" : "`现行`";
}

interface JniDocRow {
  readonly key: string;
  readonly status: string;
  readonly stageText: string;
  readonly doc: string;
  readonly specRef: string;
  used: boolean;
}

interface JniDocTables {
  readonly types: Map<string, JniDocRow>;
  readonly errors: Map<string, JniDocRow>;
  readonly consts: Map<string, JniDocRow>;
  readonly methods: Map<string, JniDocRow>;
}

const ALLOWED_JNI_DOC_KEY_COLS = new Set(["类型名", "错误名", "宿主.常量名", "宿主.方法名"]);
const EXPECTED_JNI_DOC_TAIL_COLS = ["状态", "实施阶段 / 依赖提案", "编译器内建约束 / 说明", "定义处"] as const;
const FORBIDDEN_JNI_SEMANTIC_COL_RE =
  /^(类别|kind|所有权|ownership|布局|layout|形参|返回类型|契约|retView|drops|变体列表|类型键|蓝图文件|泛型形参|宿主类型|方法\/关联函数|常量名|类型)/i;

/**
 * 解析 `.jni` 文件代码块之外的文档表（P-31 #17 / 附录 C.2）：
 * - 强制只保留 5 列文档列，出现任何语义列立即报错；
 * - 拒绝同一表内的重复键；
 * - 后续由 parseBuiltinJniFiles 校验与声明 1:1 对应以及“状态”列与 `stage` 一致。
 */
function parseJniDocTables(fileName: string, text: string, violations: string[]): JniDocTables {
  const tables: JniDocTables = {
    types: new Map(),
    errors: new Map(),
    consts: new Map(),
    methods: new Map(),
  };
  const lines = text.split("\n");
  let inFence = false;
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      i++;
      continue;
    }
    if (inFence || !trimmed.startsWith("|")) {
      i++;
      continue;
    }
    // 读入连续表格行
    const tableLines: { readonly lineNo: number; readonly raw: string }[] = [];
    while (i < lines.length && lines[i]!.trim().startsWith("|")) {
      tableLines.push({ lineNo: i + 1, raw: lines[i]!.trim() });
      i++;
    }
    if (tableLines.length < 2) continue;

    const splitCells = (raw: string): string[] => {
      const inner = raw.replace(/^\|/, "").replace(/\|$/, "");
      return inner.split("|").map((c) => c.trim());
    };
    const headerCells = splitCells(tableLines[0]!.raw);
    const sepCells = splitCells(tableLines[1]!.raw);
    if (!sepCells.every((c) => /^:?-{3,}:?$/.test(c))) continue;

    const keyCol = headerCells[0] ?? "";
    const badSemanticCols = headerCells.filter((c) => {
      const bare = c.replace(/`/g, "").replace(/\s*\(.*?\)\s*/g, "").trim();
      return !ALLOWED_JNI_DOC_KEY_COLS.has(bare) && !EXPECTED_JNI_DOC_TAIL_COLS.includes(bare as typeof EXPECTED_JNI_DOC_TAIL_COLS[number]) && FORBIDDEN_JNI_SEMANTIC_COL_RE.test(bare);
    });
    if (badSemanticCols.length > 0) {
      violations.push(
        `${fileName}:${tableLines[0]!.lineNo} 文档表不得包含语义列（发现 ${badSemanticCols.map((c) => `\`${c}\``).join("、")}），语义列必须以代码块声明为准`,
      );
      continue;
    }
    if (
      !ALLOWED_JNI_DOC_KEY_COLS.has(keyCol) ||
      headerCells.length !== 5 ||
      EXPECTED_JNI_DOC_TAIL_COLS.some((col, idx) => headerCells[idx + 1] !== col)
    ) {
      violations.push(
        `${fileName}:${tableLines[0]!.lineNo} 文档表表头须为 \`| 类型名/错误名/宿主.常量名/宿主.方法名 | 状态 | 实施阶段 / 依赖提案 | 编译器内建约束 / 说明 | 定义处 |\`，实际为 \`${headerCells.join(" | ")}\``,
      );
      continue;
    }

    const targetMap =
      keyCol === "类型名"
        ? tables.types
        : keyCol === "错误名"
          ? tables.errors
          : keyCol === "宿主.常量名"
            ? tables.consts
            : tables.methods;

    for (let r = 2; r < tableLines.length; r++) {
      const cells = splitCells(tableLines[r]!.raw);
      if (cells.length !== 5) {
        violations.push(`${fileName}:${tableLines[r]!.lineNo} 文档表行应为 5 列，实际为 ${cells.length} 列`);
        continue;
      }
      const normKey = cells[0]!.replace(/`/g, "").trim();
      if (!normKey) {
        violations.push(`${fileName}:${tableLines[r]!.lineNo} 文档表键列不能为空`);
        continue;
      }
      if (targetMap.has(normKey)) {
        violations.push(`${fileName}:${tableLines[r]!.lineNo} 文档表重复键 \`${normKey}\``);
        continue;
      }
      targetMap.set(normKey, {
        key: normKey,
        status: cells[1]!,
        stageText: cells[2]!,
        doc: cells[3]!,
        specRef: cells[4]!,
        used: false,
      });
    }
  }
  return tables;
}

/**
 * P-31 1A：从手改真值源 `library/builtin/{marker,scalars,string,vec,slots,domains}.jni` 解析全部内建声明，
 * 生成供 `builtins.gen.ts` 与 `next/10` 汇总表回填使用的 `ParsedBuiltinRegistry`。
 */
export function parseBuiltinJniFiles(root: string): ParsedBuiltinRegistry {
  const violations: string[] = [];
  const types: BuiltinTypeRow[] = [];
  const errors: BuiltinErrorRow[] = [];
  const constRows: BuiltinConstRow[] = [];
  const consts: BuiltinConstEntry[] = [];
  const methodRows: BuiltinMethodRow[] = [];
  const methods: BuiltinMethodEntry[] = [];

  const rawTypeSets = new Map<string, readonly string[]>();
  const targetAliases: Record<string, { readonly target32: string; readonly target64: string }> = {};
  let faultCodeVariants: string[] = [];
  const faultCodeNameMap: Record<string, string> = {};

  // 按稳定顺序解析 6 份蓝图：同时解析代码块外的文档表（P-31 #17）
  const parsedFiles: {
    readonly fileName: string;
    readonly docTables: JniDocTables;
    readonly mods: readonly { readonly mod: ModuleFile; readonly lineOffset: number }[];
  }[] = [];
  const docTablesByFile = new Map<string, JniDocTables>();

  for (const fileName of BUILTIN_JNI_FILES) {
    const relPath = `${BUILTIN_JNI_DIR_REL}/${fileName}`;
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      violations.push(`缺少内建真值蓝图 ${relPath}`);
      continue;
    }
    const text = readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
    const docTables = parseJniDocTables(fileName, text, violations);
    docTablesByFile.set(fileName, docTables);
    const extracted = extractSegments(text, relPath);
    for (const fd of extracted.diagnostics) {
      violations.push(`${relPath}:${fd.line} 围栏错误：${fd.message}`);
    }
    const mods: { readonly mod: ModuleFile; readonly lineOffset: number }[] = [];
    for (const seg of extracted.segments) {
      const lexed = lex(seg.code, relPath);
      for (const ld of lexed.diagnostics) {
        const tag = ld.code ? `[${ld.code}] ` : "";
        violations.push(`${relPath}:${ld.span.startLine + seg.lineOffset - 1} 词法错误：${tag}${ld.message}`);
      }
      const parsed = parseTokens(lexed.tokens, relPath, { allowBuiltinAttr: true });
      for (const pd of parsed.diagnostics) {
        violations.push(`${relPath}:${pd.span.startLine + seg.lineOffset - 1} 语法错误：${pd.message}`);
      }
      mods.push({ mod: parsed.file, lineOffset: seg.lineOffset });
    }
    parsedFiles.push({ fileName, docTables, mods });
  }

  const lookupDocRow = (
    fileName: string,
    cat: keyof JniDocTables,
    catLabel: string,
    key: string,
    expectedStatus: string,
  ): JniDocRow | null => {
    const tables = docTablesByFile.get(fileName);
    const row = tables?.[cat].get(key);
    if (!row) {
      violations.push(`${fileName}: 声明 \`${key}\` 在${catLabel}文档表中缺少对应行`);
      return null;
    }
    row.used = true;
    if (row.status !== expectedStatus) {
      violations.push(
        `${fileName}: ${catLabel}文档表 \`${key}\` 的状态列为 ${row.status}，与声明 @builtin stage 推导的 ${expectedStatus} 不一致`,
      );
    }
    return row;
  };

  // 语法级原语（无 StructDecl，文档列来自 scalars.jni 类型文档表；元组 Tuple<...T> 已由下方 StructDecl 通用分支从 scalars.jni 收集，P-29）
  const voidDoc = lookupDocRow("scalars.jni", "types", "类型", "void, never", "`现行`");
  types.push({
    names: ["void", "never"],
    rawName: "`void`, `never`",
    status: voidDoc?.status ?? "`现行`",
    stageText: voidDoc?.stageText ?? "阶段 1 (MVP)",
    stage: 1,
    jniFile: "scalars.jni",
    kind: "keyword_primitive",
    ownership: "TrivialCopy",
    layout: "0B (保留字原语)",
    constraints: voidDoc?.doc ?? "—",
    specRef: voidDoc?.specRef ?? "`core/01 §1`",
  });

  // 第一遍：收集顶层类型、错误、常量、type_set、target_alias、FaultCode、type_query
  const typeMetaByDecl = new Map<string, { readonly jniFile: string; readonly stage: 1 | 2; readonly status: string; readonly stageText: string; readonly specRef: string; readonly syntax: string | null; readonly kind: string; readonly ownership: string | null }>();
  const queryRows: BuiltinMethodRow[] = [];

  for (const { fileName, mods } of parsedFiles) {
    const isDomainsFile = fileName === "domains.jni" || fileName === "arena.jni";
    for (const { mod } of mods) {
      for (const item of mod.items) {
        if (
          item.kind === "StructDecl" ||
          item.kind === "EnumDecl" ||
          item.kind === "ErrorDecl" ||
          item.kind === "TraitDecl" ||
          item.kind === "TypeAliasDecl" ||
          item.kind === "FnDecl"
        ) {
          const bAttr = getBuiltinAttr(item.attrs);
          if (!bAttr) {
            violations.push(`${fileName}: 顶层声明 \`${item.name}\` 缺少 @builtin(...) 属性`);
            continue;
          }
          const schemaErr = validateBuiltinAttrSchema(bAttr, item.kind);
          if (schemaErr) {
            violations.push(`${fileName}: 顶层声明 \`${item.name}\` 的 @builtin 属性违反封闭 Schema：${schemaErr}`);
            continue;
          }
          const bKind = bAttr.args[0]?.text ?? "";
          const stageAttr = getAttrKv(bAttr, "stage");
          const expectedStatus = formatStatusCell(stageAttr);
          const syntax = getAttrKv(bAttr, "syntax");

          if (item.kind === "StructDecl") {
            // P-29 FC-15：带 isPack 形参的 StructDecl 必须有且仅有一个匹配的 isPack 字段（包名一致且无默认值）；反之亦然
            const packParams = item.typeParams.filter((tp) => tp.isPack === true);
            const packFields = item.members.filter((m) => m.kind === "FieldDecl" && m.isPack === true);
            if (packParams.length > 1) {
              violations.push(`${fileName}: 结构体 \`${item.name}\` 至多声明一个类型参数包`);
            } else if (packParams.length === 1) {
              const packName = packParams[0]!.name;
              if (packFields.length !== 1) {
                violations.push(`${fileName}: 带参数包 \`...${packName}\` 的结构体 \`${item.name}\` 必须有且仅有一个对应的包字段（实际 ${packFields.length} 个）`);
              } else {
                const pf = packFields[0]! as Extract<typeof item.members[number], { kind: "FieldDecl" }>;
                const pfTypeName = pf.type.kind === "TypeName" && pf.type.path.length === 1 ? pf.type.path[0] : null;
                if (pfTypeName !== packName) {
                  violations.push(`${fileName}: 结构体 \`${item.name}\` 的包字段 \`...${pf.name}\` 类型名必须与参数包名 \`${packName}\` 一致`);
                }
                if (pf.default !== null) {
                  violations.push(`${fileName}: 结构体 \`${item.name}\` 的包字段 \`...${pf.name}\` 不得带默认值`);
                }
              }
            } else if (packFields.length > 0) {
              violations.push(`${fileName}: 结构体 \`${item.name}\` 含包字段但未声明类型参数包`);
            }
            const declDisplay = formatDeclTypeName(item.name, item.typeParams);
            const names = syntax ? [syntax, declDisplay] : [declDisplay];
            const rawName = names.map((n) => `\`${n}\``).join(", ");
            const docRow = lookupDocRow(fileName, "types", "类型", names.join(", "), expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            const ownership = formatOwnershipLabel(getAttrKv(bAttr, "ownership"), getAttrKv(bAttr, "drop"), item.typeParams);
            const layout = deriveStructLayout(bKind, getAttrKv(bAttr, "layout"), syntax, item.members);
            types.push({
              names,
              rawName,
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership,
              layout,
              constraints: docRow?.doc ?? "—",
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax, kind: bKind, ownership: getAttrKv(bAttr, "ownership") });
            for (const m of item.members) {
              if (m.kind === "ConstDecl") {
                const ty = printType(m.type);
                const initExpr = printExpr(m.value);
                const cRow = lookupDocRow(fileName, "consts", "常量", `${item.name}.${m.name}`, expectedStatus);
                const cStageText = cRow?.stageText ?? stageText;
                const cSpecRef = cRow?.specRef ?? specRef;
                const cDoc = cRow?.doc && cRow.doc !== "—" ? cRow.doc : null;
                const desc = cDoc ? `\`= ${initExpr}\`${cDoc}` : `\`= ${initExpr}\``;
                constRows.push({
                  hostGroup: item.name,
                  hosts: [item.name],
                  name: m.name,
                  status,
                  stageText: cStageText,
                  stage,
                  jniFile: fileName,
                  rawType: ty,
                  initExpr,
                  desc,
                  specRef: cSpecRef,
                });
                if (stage === 1) {
                  consts.push({ host: item.name, name: m.name, ty, initExpr, isTargetAlias: false, jniFile: fileName, desc, specRef: cSpecRef });
                  // 与原表顺序对齐：isize 紧跟 i64、usize 紧跟 u64，保持 BUILTIN_CONST_MAP / BUILTIN_CONST_EXPR_MAP 键序逐字节一致
                  if (item.name === "i64") {
                    consts.push({ host: "isize", name: m.name, ty: ty === "i64" ? "isize" : ty, initExpr, isTargetAlias: true, jniFile: fileName, desc, specRef: cSpecRef });
                  } else if (item.name === "u64") {
                    consts.push({ host: "usize", name: m.name, ty: ty === "u64" ? "usize" : ty, initExpr, isTargetAlias: true, jniFile: fileName, desc, specRef: cSpecRef });
                  }
                }
              }
            }
          } else if (item.kind === "EnumDecl") {
            const declDisplay = formatDeclTypeName(item.name, item.typeParams);
            const names = syntax ? [syntax, declDisplay] : [declDisplay];
            const rawName = names.map((n) => `\`${n}\``).join(", ");
            const docRow = lookupDocRow(fileName, "types", "类型", names.join(", "), expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            const ownership = formatOwnershipLabel(getAttrKv(bAttr, "ownership"), getAttrKv(bAttr, "drop"), item.typeParams);
            const layout = deriveEnumLayout(getAttrKv(bAttr, "layout"), item.variants);
            types.push({
              names,
              rawName,
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership,
              layout,
              constraints: docRow?.doc ?? "—",
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax, kind: bKind, ownership: getAttrKv(bAttr, "ownership") });
            if (item.name === "FaultCode") {
              faultCodeVariants = item.variants.map((v) => v.name);
              for (const v of faultCodeVariants) {
                faultCodeNameMap[v] = pascalToScreamingSnake(v);
              }
            }
          } else if (item.kind === "ErrorDecl") {
            const typeKey = getAttrKv(bAttr, "type_key") ?? `builtin.${item.name}`;
            const variants = item.variants.map((v) => v.name);
            const docRow = lookupDocRow(fileName, "errors", "错误", item.name, expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            types.push({
              names: [item.name],
              rawName: `\`${item.name}\``,
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership: "TrivialCopy",
              layout: "Tier-1 无载荷错误 (16B)",
              constraints: docRow?.doc ?? "—",
              specRef,
            });
            errors.push({
              name: item.name,
              status,
              stageText,
              stage,
              jniFile: fileName,
              variants,
              typeKey,
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax: null, kind: bKind, ownership: null });
          } else if (item.kind === "TraitDecl") {
            const normKind = bKind === "error_parent_base" ? "error_base" : bKind;
            const docRow = lookupDocRow(fileName, "types", "类型", item.name, expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? "阶段 1 (MVP)";
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            types.push({
              names: [item.name],
              rawName: `\`${item.name}\``,
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: normKind,
              ownership: "—",
              layout: "—",
              constraints: docRow?.doc ?? "—",
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax: null, kind: bKind, ownership: null });
          } else if (item.kind === "TypeAliasDecl") {
            if (item.boundTargets && item.boundTargets.length > 0) {
              violations.push(`${fileName}: 内建蓝图禁止使用约束别名 \`type ${item.name} = ... + ...\`（P-32）`);
            }
            const docRow = lookupDocRow(fileName, "types", "类型", item.name, expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? "阶段 1 (MVP)";
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            if (bKind === "target_alias") {
              const t32 = getAttrKv(bAttr, "target_32") ?? "";
              const t64 = getAttrKv(bAttr, "target_64") ?? "";
              targetAliases[item.name] = { target32: t32, target64: t64 };
              types.push({
                names: [item.name],
                rawName: `\`${item.name}\``,
                status,
                stageText,
                stage,
                jniFile: fileName,
                kind: bKind,
                ownership: "TrivialCopy",
                layout: `target_32 = ${t32}, target_64 = ${t64}`,
                constraints: docRow?.doc ?? "—",
                specRef,
              });
            } else if (bKind === "type_set") {
              rawTypeSets.set(item.name, item.targets.map((t) => printType(t)));
              types.push({
                names: [item.name],
                rawName: `\`${item.name}\``,
                status,
                stageText,
                stage,
                jniFile: fileName,
                kind: bKind,
                ownership: "—",
                layout: "—",
                constraints: docRow?.doc ?? "—",
                specRef,
              });
            }
          } else if (item.kind === "FnDecl" && bKind === "type_query") {
            const docRow = lookupDocRow(fileName, "methods", "方法", item.name, expectedStatus);
            const status = expectedStatus;
            const stageText = docRow?.stageText ?? "阶段 1 (MVP)";
            const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
            const specRef = docRow?.specRef ?? "`next/10`";
            const retOk = item.ret ? printType(item.ret.type) : "void";
            const contracts = item.contracts.map((c) => `${c.kind === "RequiresClause" ? "requires" : "ensures"} ${printExpr(c.expr)}`);
            const tpNote =
              item.name === "typeid"
                ? "`T` *(`¬IsView(T)` 且非 `void`/`never`，否则报 `E0340`)*"
                : "`T` *(完整定长类型，否则报 `E0340`)*";
            queryRows.push({
              rawHost: "*(内建类型查询算符)*",
              rawMethods: [`${item.name}<T>()`],
              status,
              stageText,
              stage,
              jniFile: fileName,
              rawTypeParams: tpNote,
              rawParams: "`()`",
              rawRet: `\`${retOk}\``,
              retView: null,
              rawKind: "—",
              rawContracts: contracts.length > 0 ? contracts.map((c) => `\`${c}\``).join("<br>") : "`—`",
              contracts,
              specRef,
            });
          }
        }
      }
    }
  }

  // target_alias（isize/usize）的常量已在 i64/u64 处紧随展开（若未来新增其他 target_alias 则在此补齐）
  for (const [aliasName, spec] of Object.entries(targetAliases)) {
    if (consts.some((c) => c.host === aliasName)) continue;
    const srcConsts = consts.filter((c) => !c.isTargetAlias && c.host === spec.target64);
    for (const c of srcConsts) {
      consts.push({
        host: aliasName,
        name: c.name,
        ty: c.ty === spec.target64 ? aliasName : c.ty,
        initExpr: c.initExpr,
        isTargetAlias: true,
        jniFile: c.jniFile,
        desc: c.desc,
        specRef: c.specRef,
      });
    }
  }

  // 递归展开 type_set（SignedInt / UnsignedInt / Int / Float / Numeric）
  const typeSetAliases: Record<string, readonly string[]> = {};
  const expandSet = (name: string, seen = new Set<string>()): string[] => {
    if (seen.has(name)) return [];
    seen.add(name);
    const members = rawTypeSets.get(name);
    if (!members) return [name];
    const out: string[] = [];
    for (const m of members) {
      if (rawTypeSets.has(m)) {
        for (const sub of expandSet(m, seen)) {
          if (!out.includes(sub)) out.push(sub);
        }
      } else if (!out.includes(m)) {
        out.push(m);
      }
    }
    return out;
  };
  for (const setName of rawTypeSets.keys()) {
    typeSetAliases[setName] = expandSet(setName);
  }

  // 第二遍：收集全部 TraitDecl / ImplDecl 方法与 P-31 §4.1 / #19 完整性校验
  const validFaultNames = new Set(Object.values(faultCodeNameMap));
  const seenOperators = new Set<string>();
  const seenBuiltinOps = new Set<string>();
  const recordMethodFromAst = (
    fileName: string,
    rawDeclHost: string,
    implTypeParams: readonly { readonly name: string; readonly isConst?: boolean; readonly constType?: unknown; readonly bounds?: readonly unknown[] | null; readonly unionBounds?: readonly unknown[] | null }[],
    fn: FnDecl,
    isTraitDecl: boolean,
  ): void => {
    const meta = typeMetaByDecl.get(rawDeclHost);
    const mappedHost = NON_SYNTAX_HOST_REMAP[rawDeclHost] ?? meta?.syntax ?? rawDeclHost;
    const fnLabel = fn.name !== "" ? `${mappedHost}.${fn.name}` : `${mappedHost}.<unnamed>`;
    for (const a of fn.attrs) {
      if (a.name === "builtin") {
        const err = validateBuiltinAttrSchema(a, "FnDecl");
        if (err) violations.push(`${fileName}: 方法 ${fnLabel} 的 @builtin 违反封闭 Schema：${err}`);
      }
    }
    const bAttr = getBuiltinAttr(fn.attrs);
    const bKind = bAttr?.args[0]?.text ?? null;
    const opAttr = fn.attrs.find((a) => a.name === "operator");
    const isOperator = opAttr !== undefined;
    const isBuiltinOp = bKind === "builtin_op";
    const isBuiltinDefault = bKind === "builtin_default";
    if (isBuiltinDefault && !isTraitDecl) {
      violations.push(`${fileName}: @builtin(builtin_default) 仅允许用于内建 TraitDecl 成员，禁止用于 ${fnLabel}`);
    }

    // P-31 #19：内建 @operator 函数必须省略函数名，按 (host, op, arity) 唯一性检查
    if (opAttr) {
      if (fn.name !== "") {
        violations.push(`${fileName}: 内建 @operator 函数在 ${mappedHost} 上不得声明函数名 "${fn.name}"（P-31 #19）`);
      }
      const rawOp = opAttr.args[0]?.text ?? "";
      const op = decodeJennyStringLit(rawOp);
      const arity = fn.params.length <= 1 ? 1 : 2;
      const opKey = `${mappedHost}\0${op}\0${arity}`;
      if (seenOperators.has(opKey)) {
        violations.push(`${fileName}: ${mappedHost} 上重复声明内建 @operator("${op}")（arity=${arity}）`);
      }
      seenOperators.add(opKey);
    }

    // P-31 §4.1 第 2 款 + #19：builtin_op 必须省略函数名，按 (host, op) 唯一性检查并校验元数据完备性
    if (isBuiltinOp && bAttr) {
      if (fn.name !== "") {
        violations.push(`${fileName}: 内建 builtin_op 函数在 ${mappedHost} 上不得声明函数名 "${fn.name}"（P-31 #19）`);
      }
      const op = getAttrKv(bAttr, "op");
      const bopLabel = `${mappedHost}.builtin_op(${op ?? "?"})`;
      if (op) {
        const bopKey = `${mappedHost}\0${op}`;
        if (seenBuiltinOps.has(bopKey)) {
          violations.push(`${fileName}: ${mappedHost} 上重复声明内建 builtin_op("${op}")`);
        }
        seenBuiltinOps.add(bopKey);
      }
      const elemMode = getAttrKv(bAttr, "elem_mode");
      const retViewOp = getAttrKv(bAttr, "ret_view");
      const fault = getAttrKv(bAttr, "fault");
      const utf8Fault = getAttrKv(bAttr, "utf8_boundary_fault");
      const dropsOp = getAttrKv(bAttr, "drops");
      const isViewHost = meta?.ownership === "View";
      const isLiteralHost = meta?.kind === "literal_str";

      if (op === "index_place") {
        if (!elemMode) violations.push(`${fileName}: ${bopLabel} 缺少必填键 elem_mode`);
        if (!fault) violations.push(`${fileName}: ${bopLabel} 缺少必填键 fault`);
      } else if (op === "index_mut_place") {
        if ((isViewHost && rawDeclHost !== "MutSlice") || isLiteralHost) {
          violations.push(`${fileName}: ${bopLabel} 禁止附着在只读 View / literal_str 类型上`);
        }
        if (!fault) violations.push(`${fileName}: ${bopLabel} 缺少必填键 fault`);
        if (!dropsOp) violations.push(`${fileName}: ${bopLabel} 缺少必填键 drops`);
      } else if (op === "slice_range") {
        if (!retViewOp) violations.push(`${fileName}: ${bopLabel} 缺少必填键 ret_view`);
        if (!fault) violations.push(`${fileName}: ${bopLabel} 缺少必填键 fault`);
        if (retViewOp === "none") {
          if (meta?.kind !== "ref_ctor") {
            violations.push(`${fileName}: 非 ref_ctor 类型 ${bopLabel} 不得标 ret_view = "none"`);
          }
        } else if (meta?.kind === "ref_ctor") {
          violations.push(`${fileName}: ref_ctor 类型 ${bopLabel} 必须标 ret_view = "none"`);
        }
        if (isViewHost && retViewOp === "selfPlace") {
          violations.push(`${fileName}: View 类型 ${bopLabel} 不得标 ret_view = "selfPlace"（应为 "selfIn"）`);
        }
        if (!isViewHost && !isLiteralHost && retViewOp === "selfIn") {
          violations.push(`${fileName}: 拥有容器 ${bopLabel} 不得标 ret_view = "selfIn"（应为 "selfPlace"）`);
        }
        if (STRING_FAMILY_HOSTS.has(rawDeclHost) && !utf8Fault) {
          violations.push(`${fileName}: 字符串族 ${bopLabel} 缺少必填键 utf8_boundary_fault`);
        }
      }
      if (fault && !validFaultNames.has(fault)) {
        violations.push(`${fileName}: ${bopLabel} 的 fault = "${fault}" 不在 FaultCode / next/08 §4 故障名表中`);
      }
      if (utf8Fault && !validFaultNames.has(utf8Fault)) {
        violations.push(`${fileName}: ${bopLabel} 的 utf8_boundary_fault = "${utf8Fault}" 不在 FaultCode / next/08 §4 故障名表中`);
      }
    }

    // 校验泛型容器 mut self / own self 方法的 drops 完备性（含 builtin_op）
    const firstParam = fn.params[0];
    if (DROPS_REQUIRED_JNI_HOSTS.has(rawDeclHost) && firstParam?.isSelf && (firstParam.mode === "mut" || firstParam.mode === "own")) {
      const dropsAttr = getAttrKv(bAttr, "drops");
      if (dropsAttr !== "T" && dropsAttr !== "none") {
        violations.push(
          `${fileName}: 方法 ${fnLabel}（${firstParam.mode} self）必须在 @builtin(..., drops = "T" | "none") 中显式标注析构责任`,
        );
      }
    }

    // P-31 #19：内建 @operator 与 builtin_op 函数无函数名，不进入普通方法表 BUILTIN_METHODS_RAW / next/10 表 4
    if (isOperator || isBuiltinOp) return;
    if (fn.name === "") {
      violations.push(`${fileName}: ${mappedHost} 上的普通内建方法必须声明函数名`);
      return;
    }

    const isDomainsFile = fileName === "domains.jni" || fileName === "arena.jni";
    const stageAttr = getAttrKv(bAttr, "stage");
    const expectedStatus = stageAttr ? formatStatusCell(stageAttr) : (meta?.status ?? "`现行`");
    const docHostKey = isTraitDecl
      ? rawDeclHost
      : rawDeclHost === "InlineBuf"
        ? "InlineBuf<T, N>"
        : rawDeclHost === "Vec" || rawDeclHost === "SlotBuf" || rawDeclHost === "Range" || rawDeclHost === "RangeInclusive"
          ? `${rawDeclHost}<T>`
          : rawDeclHost === "DynObject"
            ? "dyn Trait"
            : mappedHost;
    const methodDocRow = lookupDocRow(fileName, "methods", "方法", `${docHostKey}.${fn.name}`, expectedStatus);
    const status = expectedStatus;
    const stageText = methodDocRow?.stageText ?? meta?.stageText ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
    const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
    const specRef = methodDocRow?.specRef ?? meta?.specRef ?? "`next/10`";

    let isAssocFn = true;
    let recvMode: "mut" | "own" | null = null;
    const params: BuiltinParamSpec[] = [];
    const rawParamParts: string[] = [];
    for (let i = 0; i < fn.params.length; i++) {
      const p = fn.params[i]!;
      if (i === 0 && p.isSelf) {
        isAssocFn = false;
        recvMode = p.mode;
        rawParamParts.push(p.mode ? `${p.mode} self` : "self");
        continue;
      }
      const pTy = p.type ? printType(p.type) : "unknown";
      params.push({ name: p.name, mode: p.mode, ty: pTy });
      rawParamParts.push(`${p.mode ? `${p.mode} ` : ""}${p.name}: ${pTy}`);
    }

    let retOk = "void";
    let retErr: string | null = null;
    if (fn.ret) {
      retOk = printType(fn.ret.type);
      if (fn.ret.error) {
        if (fn.ret.error.kind === "ErrorAny") retErr = "AnyError";
        else if (fn.ret.error.kind === "ErrorSingle") retErr = fn.ret.error.target.path.join(".");
        else retErr = fn.ret.error.targets.map((t) => t.path.join(".")).join(" | ");
      }
    }
    const rv = getAttrKv(bAttr, "ret_view");
    let retView: "selfIn" | "selfPlace" | "static" | null = null;
    if (rv !== null) {
      if (rv === "selfIn" || rv === "selfPlace" || rv === "static") {
        retView = rv;
        const isViewHost = meta?.ownership === "View";
        const isLiteralHost = meta?.kind === "literal_str";
        if (isViewHost && rv === "selfPlace") {
          violations.push(`${fileName}: View 类型 ${fnLabel} 不得标 ret_view = "selfPlace"（应为 "selfIn"）`);
        }
        if (!isViewHost && !isLiteralHost && rv === "selfIn") {
          violations.push(`${fileName}: 拥有容器 ${fnLabel} 不得标 ret_view = "selfIn"（应为 "selfPlace"）`);
        }
      } else {
        violations.push(`${fileName}: 方法 ${fnLabel} 的 ret_view = "${rv}" 非法（仅限 "selfIn" | "selfPlace" | "static"）`);
      }
    }
    const dropsAttr = getAttrKv(bAttr, "drops");

    const typeParams: string[] = [];
    const typeParamBounds: Record<string, string[]> = {};
    const rawTpParts: string[] = [];
    for (const tp of [...implTypeParams, ...fn.typeParams]) {
      if (rawDeclHost === "DynObject" && tp.name === "Trait") continue;
      if (tp.isConst) {
        const ct = tp.constType ? printType(tp.constType as Parameters<typeof printType>[0]) : "isize";
        const label = `const ${tp.name}: ${ct}`;
        typeParams.push(label);
        rawTpParts.push(label);
      } else {
        typeParams.push(tp.name);
        const bs: string[] = [];
        for (const b of (tp.bounds ?? []) as { readonly path?: readonly string[] }[]) {
          if (b.path && b.path.length > 0) bs.push(b.path.join("."));
        }
        if (bs.length > 0) {
          typeParamBounds[tp.name] = bs;
          rawTpParts.push(`${tp.name}: ${bs.join(" + ")}`);
        } else {
          rawTpParts.push(tp.name);
        }
      }
    }

    const contracts = fn.contracts.map((c) => `${c.kind === "RequiresClause" ? "requires" : "ensures"} ${printExpr(c.expr)}`);
    const contractDisplayParts = contracts.map((c) => `\`${c}\``);
    if (dropsAttr === "T") contractDisplayParts.push("`drops(T)`");
    else if (dropsAttr === "none") contractDisplayParts.push("`drops(—)`");
    const methodDocAttr = methodDocRow?.doc && methodDocRow.doc !== "—" ? methodDocRow.doc : null;
    let rawContractsStr: string;
    if (contractDisplayParts.length > 0) {
      rawContractsStr = methodDocAttr ? `${contractDisplayParts.join("<br>")} ${methodDocAttr}` : contractDisplayParts.join("<br>");
    } else if (methodDocAttr) {
      rawContractsStr = methodDocAttr.startsWith("`内建") || methodDocAttr.startsWith("内建") ? methodDocAttr : `\`—\` ${methodDocAttr}`;
    } else {
      rawContractsStr = "`—`";
    }

    const hostDisplay = isTraitDecl
      ? (rawDeclHost === "ErrorValue" ? "全体具名 `error`（无条件合成）" : rawDeclHost === "ChainedError" ? "含 `parent` 字段的 `error`（条件合成）" : `\`${rawDeclHost}\` *(trait)*`)
      : rawDeclHost === "InlineBuf"
        ? "`InlineBuf<T, N>`"
        : (rawDeclHost === "Vec" || rawDeclHost === "SlotBuf" || rawDeclHost === "Range" || rawDeclHost === "RangeInclusive")
          ? `\`${rawDeclHost}<T>\``
          : rawDeclHost === "DynObject"
            ? "`dyn Trait` / `heap dyn Trait` / `gc dyn Trait`"
            : `\`${mappedHost}\``;

    const methodDisplay = fn.typeParams.length > 0 ? `${fn.name}<${fn.typeParams.map((tp) => tp.name).join(", ")}>` : fn.name;

    methodRows.push({
      rawHost: hostDisplay,
      rawMethods: [methodDisplay],
      status,
      stageText,
      stage,
      jniFile: fileName,
      rawTypeParams: rawTpParts.length > 0 ? `\`${rawTpParts.join(", ")}\`` : "`—`",
      rawParams: `\`(${rawParamParts.join(", ")})\``,
      rawRet: `\`${retErr ? `${retOk} ! ${retErr}` : retOk}\``,
      retView,
      rawKind: fn.isIter ? "iter" : fn.isConst === true ? "const" : "—",
      rawContracts: rawContractsStr,
      contracts,
      specRef,
    });

    if (stage === 1) {
      methods.push({
        host: mappedHost,
        name: fn.name,
        status,
        stage,
        jniFile: fileName,
        typeParams,
        typeParamBounds,
        isAssocFn,
        recvMode,
        params,
        retOk,
        retErr,
        retView,
        contracts,
        specRef,
        isTargetAlias: false,
        isIter: fn.isIter,
        ...(fn.isConst === true ? { isConst: true } : {}),
        ...(isBuiltinDefault ? { hasBuiltinDefault: true } : {}),
      });
    }
  };

  for (const { fileName, mods } of parsedFiles) {
    for (const { mod } of mods) {
      for (const item of mod.items) {
        if (item.kind === "TraitDecl") {
          const bKind = getBuiltinAttr(item.attrs)?.args[0]?.text;
          if (bKind === "error_base" || bKind === "error_parent_base" || BUILTIN_TRAIT_HOSTS.has(item.name)) {
            for (const m of item.members) {
              if (m.kind === "FnDecl") recordMethodFromAst(fileName, item.name, [], m, true);
            }
          }
        } else if (item.kind === "ImplDecl") {
          // Trait impl 块（`impl Trait for Type`）归 BASE_BUILTIN_INDEX 消费，不进入固有方法表 BUILTIN_METHODS_RAW
          if (item.forType !== null) continue;
          const rawHost = item.target.path[item.target.path.length - 1]!;
          for (const m of item.members) {
            if (m.kind === "FnDecl") recordMethodFromAst(fileName, rawHost, item.typeParams, m, false);
          }
        }
      }
    }
  }

  for (const qr of queryRows) methodRows.push(qr);

  // P-31 #17：校验 `.jni` 文档表没有孤立/多余/拼写错误的行
  for (const { fileName, docTables } of parsedFiles) {
    const checkUnused = (catLabel: string, map: Map<string, JniDocRow>): void => {
      for (const row of map.values()) {
        if (!row.used) {
          violations.push(`${fileName}: ${catLabel}文档表行 \`${row.key}\` 未对应任何代码块声明（多余或键名拼写错误）`);
        }
      }
    };
    checkUnused("类型", docTables.types);
    checkUnused("错误", docTables.errors);
    checkUnused("常量", docTables.consts);
    checkUnused("方法", docTables.methods);
  }

  // 展开 target_alias（isize/usize）继承的方法（排除定宽字节序方法；设计卡 FC-5 经 64 位源锚定伴随映射展开）
  for (const [aliasName, spec] of Object.entries(targetAliases)) {
    const srcMethods = methods.filter((m) => !m.isTargetAlias && m.host === spec.target64 && !FIXED_WIDTH_ONLY_METHODS.has(m.name));
    for (const m of srcMethods) {
      const mapped = expandTargetAliasMethodSig(m, m, aliasName, targetAliases, 64);
      methods.push({
        ...m,
        host: aliasName,
        params: mapped.params,
        retOk: mapped.retOk,
        isTargetAlias: true,
      });
    }
  }

  // FaultCode 与 next/08 §4 PANIC_LEVELS 1:1 对账
  if (faultCodeVariants.length === 0) {
    violations.push("marker.jni AST 缺少内建故障码枚举 `FaultCode`");
  } else {
    const expectedPanicNames = Object.keys(PANIC_LEVELS).sort();
    const actualPanicNames = Object.values(faultCodeNameMap).sort();
    if (actualPanicNames.join(",") !== expectedPanicNames.join(",")) {
      violations.push(
        `marker.jni FaultCode (${actualPanicNames.join(", ")}) 与 next/08 §4 PANIC_LEVELS (${expectedPanicNames.join(", ")}) 不一致`,
      );
    }
  }

  const parsedAstByFile: Record<string, readonly ModuleFile[]> = {};
  for (const { fileName, mods } of parsedFiles) {
    parsedAstByFile[fileName] = mods.map((x) => x.mod);
  }

  return {
    types,
    errors,
    constRows,
    consts,
    methodRows,
    methods,
    violations,
    typeSetAliases,
    targetAliases,
    faultCodeNameMap,
    faultCodeVariants,
    parsedAstByFile,
  };
}

/** P-31 改裁 2A：序列化冻结内建 AST，所有节点 span 共享单例 `S`（零运行时磁盘读） */
function serializeAstWithSharedSpan(val: unknown): string {
  if (val === null) return "null";
  if (val === undefined) return "undefined";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return `[${val.map((x) => serializeAstWithSharedSpan(x)).join(",")}]`;
  }
  if (typeof val === "object") {
    const o = val as Record<string, unknown>;
    const entries: string[] = [];
    for (const [k, v] of Object.entries(o)) {
      if (v === undefined) continue;
      if (k === "span" && v !== null && typeof v === "object" && "startLine" in (v as Record<string, unknown>)) {
        entries.push(`span:S`);
      } else {
        const keyStr = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
        entries.push(`${keyStr}:${serializeAstWithSharedSpan(v)}`);
      }
    }
    return `{${entries.join(",")}}`;
  }
  return "null";
}

export function generateBuiltinsAstTs(astByFile: Readonly<Record<string, readonly ModuleFile[]>>): string {
  const fileEntries: string[] = [];
  for (const fileName of BUILTIN_JNI_FILES) {
    const mods = astByFile[fileName] ?? [];
    fileEntries.push(`  ${JSON.stringify(fileName)}: ${serializeAstWithSharedSpan(mods)},`);
  }
  return [
    "// ============================================================================",
    "// AUTO-GENERATED by `node src/jenny.ts builtin-sync` from `library/builtin/*.jni`.",
    "// DO NOT EDIT MANUALLY. (P-31 2A: pre-parsed frozen built-in AST)",
    "// ============================================================================",
    "",
    'import type { SourceSpan } from "../frontend/span.ts";',
    'import type { ModuleFile } from "../frontend/surface_ast.ts";',
    "",
    "const S: SourceSpan = Object.freeze({",
    '  file: "<builtin>",',
    "  startLine: 0,",
    "  startCol: 0,",
    "  endLine: 0,",
    "  endCol: 0,",
    "  startOffset: 0,",
    "  endOffset: 0,",
    "});",
    "",
    "function deepFreeze<T>(v: T): T {",
    '  if (v !== null && typeof v === "object" && !Object.isFrozen(v)) {',
    "    Object.freeze(v);",
    "    for (const val of Object.values(v as Record<string, unknown>)) deepFreeze(val);",
    "  }",
    "  return v;",
    "}",
    "",
    "const RAW_BUILTIN_AST_MODULES: Record<string, readonly ModuleFile[]> = {",
    ...fileEntries,
    "};",
    "",
    "export const BUILTIN_AST_MODULES: Readonly<Record<string, readonly ModuleFile[]>> = deepFreeze(RAW_BUILTIN_AST_MODULES);",
    "",
  ].join("\n");
}

function replaceMarkerSection(md: string, startMarker: string, endMarker: string, body: string): string {
  const sIdx = md.indexOf(startMarker);
  const eIdx = md.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) {
    throw new Error(`next/10 缺少成对标记 ${startMarker} / ${endMarker}`);
  }
  return `${md.slice(0, sIdx + startMarker.length)}\n${body}\n${md.slice(eIdx)}`;
}

export function renderNext10Tables(reg: ParsedBuiltinRegistry): {
  readonly typesTable: string;
  readonly errorsTable: string;
  readonly constsTable: string;
  readonly methodsTable: string;
} {
  const typeLines = [
    "| 名称 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |",
    "| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |",
  ];
  for (const t of reg.types) {
    const namesCell = t.names.map((n) => `\`${n}\``).join(", ");
    typeLines.push(
      `| ${namesCell} | ${t.status} | ${t.stageText} | \`${t.jniFile}\` | \`${t.kind}\` | \`${t.ownership}\` | \`${t.layout}\` | ${t.constraints} | ${t.specRef} |`,
    );
  }

  const errLines = [
    "| 错误名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 变体列表 (`variantKey`) | 高 32 位类型哈希键 (`typeKey`) | 低 32 位变体哈希键 (`variantKey`) | 定义处 |",
    "| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- |",
  ];
  for (const e of reg.errors) {
    const variantsCell = e.variants.map((v) => `\`${v}\``).join(", ");
    const lowKey = e.variants.length === 1 ? `\`"${e.variants[0]}"\`` : "各变体名原串";
    errLines.push(
      `| \`${e.name}\` | ${e.status} | ${e.stageText} | \`${e.jniFile}\` | ${variantsCell} | \`"${e.typeKey}"\` | ${lowKey} | ${e.specRef} |`,
    );
  }

  const constLines = [
    "| 宿主原语类型 | 关联常量名 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 常量类型 | 初值表达式 (`= Expr`) | 定义处 |",
    "| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- |",
  ];
  for (const c of reg.constRows) {
    constLines.push(
      `| \`${c.hosts[0]}\` | \`${c.name}\` | ${c.status} | ${c.stageText} | \`${c.jniFile}\` | \`${c.rawType}\` | ${c.desc} | ${c.specRef} |`,
    );
  }

  const methodLines = [
    "| 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | `形态` | 契约子句（`requires` / `ensures` / `drops`） | 规范出处 |",
    "| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :---: | :--- | :--- |",
  ];
  for (const m of reg.methodRows) {
    const methodsCell = m.rawMethods.map((x) => `\`${x}\``).join(", ");
    const rvCell = m.retView ? `\`${m.retView}\`` : "`—`";
    const kindCell = m.rawKind === "iter" ? "`iter`" : m.rawKind === "const" ? "`const`" : "`—`";
    methodLines.push(
      `| ${m.rawHost} | ${methodsCell} | ${m.status} | ${m.stageText} | \`${m.jniFile}\` | ${m.rawTypeParams} | ${m.rawParams} | ${m.rawRet} | ${rvCell} | ${kindCell} | ${m.rawContracts} | ${m.specRef} |`,
    );
  }

  return {
    typesTable: typeLines.join("\n"),
    errorsTable: errLines.join("\n"),
    constsTable: constLines.join("\n"),
    methodsTable: methodLines.join("\n"),
  };
}

export function backfillNext10Doc(existingMd: string, reg: ParsedBuiltinRegistry): string {
  const { typesTable, errorsTable, constsTable, methodsTable } = renderNext10Tables(reg);
  let out = existingMd.replace(/\r\n/g, "\n");
  out = replaceMarkerSection(out, "<!-- BUILTIN_TYPES_START -->", "<!-- BUILTIN_TYPES_END -->", typesTable);
  out = replaceMarkerSection(out, "<!-- BUILTIN_ERRORS_START -->", "<!-- BUILTIN_ERRORS_END -->", errorsTable);
  out = replaceMarkerSection(out, "<!-- BUILTIN_CONSTS_START -->", "<!-- BUILTIN_CONSTS_END -->", constsTable);
  out = replaceMarkerSection(out, "<!-- BUILTIN_METHODS_START -->", "<!-- BUILTIN_METHODS_END -->", methodsTable);
  return out;
}

export function syncBuiltins(root: string): ParsedBuiltinRegistry {
  const reg = parseBuiltinJniFiles(root);
  if (reg.violations.length > 0) {
    throw new Error(`library/builtin/*.jni 解析或校验失败：\n${reg.violations.join("\n")}`);
  }
  const genTsPath = join(root, BUILTIN_GEN_REL);
  mkdirSync(dirname(genTsPath), { recursive: true });
  writeFileSync(genTsPath, generateBuiltinsTs(reg), "utf8");

  const astTsPath = join(root, BUILTIN_AST_GEN_REL);
  mkdirSync(dirname(astTsPath), { recursive: true });
  writeFileSync(astTsPath, generateBuiltinsAstTs(reg.parsedAstByFile ?? {}), "utf8");

  const docPath = join(root, BUILTIN_DOC_REL);
  if (existsSync(docPath)) {
    const existingMd = readFileSync(docPath, "utf8");
    const updatedMd = backfillNext10Doc(existingMd, reg);
    writeFileSync(docPath, updatedMd, "utf8");
  }
  return reg;
}

export function checkBuiltins(root: string): {
  readonly problems: readonly string[];
  readonly typeCount: number;
  readonly errorCount: number;
  readonly constCount: number;
  readonly methodCount: number;
} {
  const problems: string[] = [];
  const reg = parseBuiltinJniFiles(root);
  for (const v of reg.violations) problems.push(`真值蓝图违规：${v}`);

  // 1. Check builtins.gen.ts byte-for-byte
  const expectedTs = generateBuiltinsTs(reg);
  const genTsPath = join(root, BUILTIN_GEN_REL);
  if (!existsSync(genTsPath)) {
    problems.push(`缺少生成物 ${BUILTIN_GEN_REL}（请运行 node src/jenny.ts builtin-sync）`);
  } else {
    const actualTs = readFileSync(genTsPath, "utf8").replace(/\r\n/g, "\n");
    if (actualTs !== expectedTs) {
      problems.push(`生成物 ${BUILTIN_GEN_REL} 与 library/builtin/*.jni 不一致（请运行 node src/jenny.ts builtin-sync）`);
    }
  }

  // 2. Check builtins_ast.gen.ts byte-for-byte (P-31 2A)
  const expectedAstTs = generateBuiltinsAstTs(reg.parsedAstByFile ?? {});
  const astTsPath = join(root, BUILTIN_AST_GEN_REL);
  if (!existsSync(astTsPath)) {
    problems.push(`缺少生成物 ${BUILTIN_AST_GEN_REL}（请运行 node src/jenny.ts builtin-sync）`);
  } else {
    const actualAstTs = readFileSync(astTsPath, "utf8").replace(/\r\n/g, "\n");
    if (actualAstTs !== expectedAstTs) {
      problems.push(`生成物 ${BUILTIN_AST_GEN_REL} 与 library/builtin/*.jni 不一致（请运行 node src/jenny.ts builtin-sync）`);
    }
  }

  // 3. Check reference/17_builtins_registry.md backfilled tables byte-for-byte
  const docPath = join(root, BUILTIN_DOC_REL);
  if (!existsSync(docPath)) {
    problems.push(`缺少汇总文档 ${BUILTIN_DOC_REL}`);
  } else {
    const actualMd = readFileSync(docPath, "utf8").replace(/\r\n/g, "\n");
    try {
      const expectedMd = backfillNext10Doc(actualMd, reg);
      if (actualMd !== expectedMd) {
        problems.push(`汇总表 ${BUILTIN_DOC_REL} 与 library/builtin/*.jni 不一致（请运行 node src/jenny.ts builtin-sync）`);
      }
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }

  return {
    problems,
    typeCount: reg.types.filter((t) => t.stage === 1).length,
    errorCount: reg.errors.filter((e) => e.stage === 1).length,
    constCount: reg.consts.length,
    methodCount: reg.methods.length,
  };
}
