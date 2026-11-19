// ============================================================================
// sema/builtin_sync —— 内建类型、错误、常量与方法单一真值源同步器（P-31 1A）
//
// 唯一手改真值源：library/builtin/{marker,scalars,string,vec,slots,domains}.jni
// 生成物：
//   1. compiler/src/sema/builtins.gen.ts（编译器静态检验表）
//   2. docs/design/specs/next/10_builtins_registry.md（自动回填起止标记内的汇总表）
//
// 子命令：
//   node src/jenny.ts builtin-sync
//   node src/jenny.ts builtin-check
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PANIC_LEVELS } from "../diagnostics/registry.gen.ts";
import { printExpr, printType } from "../frontend/ast_printer.ts";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens, validateBuiltinAttrSchema } from "../frontend/rd_parser.ts";
import type { Attribute, FnDecl, ModuleFile } from "../frontend/surface_ast.ts";

export const BUILTIN_DOC_REL = "docs/design/specs/next/10_builtins_registry.md";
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
  readonly retView: "selfIn" | "selfPlace" | null;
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
  readonly retView: "selfIn" | "selfPlace" | null;
  readonly contracts: readonly string[];
  readonly specRef: string;
  readonly isTargetAlias?: boolean;
  /** P-23：`iter fn` 内建生成器（`next/10` 表 4 `形态` 列 = `iter`）——调用不是值，仅供 for 迭代源/`|>` 流源 */
  readonly isIter: boolean;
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

const BUILTIN_TRAIT_HOSTS = new Set(["Eq", "Ord", "Hash", "Default", "Clone"]);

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
    const retView: "selfIn" | "selfPlace" | null =
      rvRaw === "selfIn" ? "selfIn" : rvRaw === "selfPlace" ? "selfPlace" : null;
    const rawKind = stripBackticks(r[9]);
    const isIter = rawKind === "iter";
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
const DROPS_CONTAINER_HOSTS: ReadonlySet<string> = new Set(["Vec<T>", "SlotBuf<T>", "T?"]);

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
  ContractViolation: "CONTRACT_VIOLATION",
  RefcountOverflow: "REFCOUNT_OVERFLOW",
  OutOfMemory: "OUT_OF_MEMORY",
  StackOverflow: "STACK_OVERFLOW",
  RuntimeBorrowViolation: "RUNTIME_BORROW_VIOLATION",
  BorrowCountOverflow: "BORROW_COUNT_OVERFLOW",
  StackAllocBadLength: "STACK_ALLOC_BAD_LENGTH",
  HandlePoolDestroying: "HANDLE_POOL_DESTROYING",
  HandleDestroyWithLiveGuard: "HANDLE_DESTROY_WITH_LIVE_GUARD",
  FaultDuringTeardown: "FAULT_DURING_TEARDOWN",
  DomainSealedAccess: "DOMAIN_SEALED_ACCESS",
};

export const FAULT_CODE_VARIANTS: readonly string[] = Object.keys(FAULT_CODE_NAME_MAP);

const SYNTAX_CTOR_NAMES = new Set(["[]T", "[N]T", "T?", "T ! E", "(T1, T2, ...)", "dyn Trait", "heap T"]);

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

export function generateBuiltinsTs(reg: ParsedBuiltinRegistry): string {
  const stage1Types = reg.types.filter((t) => t.stage === 1);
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
        t.kind === "pointer_primitive" ||
        t.kind === "type_ctor" ||
        t.kind === "ref_ctor" ||
        t.kind === "error_base"
      ) {
        if (!preludeNames.includes(base)) preludeNames.push(base);
      }
      if (
        t.kind === "pointer_primitive" ||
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
    "  readonly retView: \"selfIn\" | \"selfPlace\" | null;",
    "  readonly contracts: readonly string[];",
    "  readonly specRef: string;",
    "  readonly isTargetAlias?: boolean;",
    "  readonly isIter: boolean;",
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

function renderMethodDeclLines(m: BuiltinMethodEntry, indent = "  "): string[] {
  const out: string[] = [];
  if (m.retView !== null) {
    out.push(`${indent}@builtin(builtin_fn, ret_view = "${m.retView}")`);
  }
  const paramStrs: string[] = [];
  if (!m.isAssocFn) {
    paramStrs.push(m.recvMode ? `${m.recvMode} self` : "self");
  }
  for (const p of m.params) {
    paramStrs.push(`${p.mode ? `${p.mode} ` : ""}${p.name}: ${p.ty}`);
  }
  const fnTypeParams = m.typeParams.filter((tp) => tp === "U");
  const tpSuffix = fnTypeParams.length > 0 ? `<${fnTypeParams.join(", ")}>` : "";
  const retStr =
    m.retOk === "void" && m.retErr === null
      ? ""
      : m.retErr !== null
        ? ` -> ${m.retOk} ! ${m.retErr}`
        : ` -> ${m.retOk}`;
  out.push(`${indent}pub ${m.isIter ? "iter " : ""}fn ${m.name}${tpSuffix}(${paramStrs.join(", ")})${retStr}`);
  for (const c of m.contracts) {
    out.push(`${indent}  ${c}`);
  }
  return out;
}

function renderSummaryTables(
  fileName: string,
  reg: ParsedBuiltinRegistry,
): string[] {
  const types = reg.types.filter((t) => t.stage === 1 && t.jniFile === fileName);
  const consts = reg.constRows.filter((c) => c.stage === 1 && c.jniFile === fileName);
  const methods = reg.methodRows.filter((m) => m.stage === 1 && m.jniFile === fileName);

  const lines: string[] = [];
  if (types.length > 0) {
    lines.push("## 1. 内建类型与契约总表 (`BUILTIN_TYPES`)");
    lines.push("");
    lines.push("| 名称 | 状态 | 类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 规范出处 |");
    lines.push("| :--- | :---: | :--- | :--- | :--- | :--- |");
    for (const t of types) {
      lines.push(
        `| ${t.names.map((n) => `\`${n}\``).join(", ")} | ${t.status} | \`${t.kind}\` | \`${t.ownership}\` | \`${t.layout}\` | ${t.specRef} |`,
      );
    }
    lines.push("");
  }

  if (consts.length > 0) {
    lines.push("## 2. 原语关联常量总表 (`BUILTIN_CONSTS`)");
    lines.push("");
    lines.push("| 宿主原语类型 | 关联常量名 | 常量类型 | 初值表达式 (`= Expr`) 与语义说明 | 规范出处 |");
    lines.push("| :--- | :--- | :---: | :--- | :--- |");
    for (const c of consts) {
      lines.push(`| ${c.hostGroup} | \`${c.name}\` | \`${c.rawType}\` | ${c.desc} | ${c.specRef} |`);
    }
    lines.push("");
  }

  if (methods.length > 0) {
    lines.push(`## ${consts.length > 0 ? "3" : "2"}. 关联函数与实例方法总表 (\`BUILTIN_METHODS\`)`);
    lines.push("");
    lines.push("| 宿主类型 | 方法/关联函数 | 形参列表 | 返回类型与错误通道 | `retView` | 契约子句 | 规范出处 |");
    lines.push("| :--- | :--- | :--- | :--- | :---: | :--- | :--- |");
    for (const m of methods) {
      lines.push(
        `| ${m.rawHost} | ${m.rawMethods.map((n) => `\`${n}\``).join(", ")} | \`${stripBackticks(m.rawParams)}\` | \`${stripBackticks(stripBold(m.rawRet))}\` | \`${m.retView ?? "—"}\` | ${m.rawContracts} | ${m.specRef} |`,
      );
    }
    lines.push("");
  }
  return lines;
}

export function generateBuiltinJniFiles(reg: ParsedBuiltinRegistry): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  const header = (title: string, specRefs: string) => [
    "<!-- AUTO-GENERATED by `node src/jenny.ts builtin-sync` from `docs/design/specs/next/10_builtins_registry.md`. DO NOT EDIT. -->",
    `# Built-in Blueprint: ${title}`,
    "",
    "> **Layer**: `builtin` (Language Built-in Prelude — belongs to no package, no `import` required)",
    `> **Spec Reference**: ${specRefs}, \`next/10_builtins_registry.md\``,
    "",
  ];

  // 1. marker.jni
  {
    const errorValueMethods = reg.methods.filter((m) => m.host === "<error>");
    const chainedErrorMethods = reg.methods.filter((m) => m.host === "<error_parent>");
    const dynMethods = reg.methods.filter((m) => m.host === "dyn");
    const lines = [
      ...header("Marker Traits, Core Comparison Contracts & Built-in Errors (`marker.jni`)", "`core/01 §8`, `core/04 §1`, `next/01 §1`"),
      ...renderSummaryTables("marker.jni", reg),
      "## 3. 名义内建特征、枚举与错误蓝图声明",
      "",
      "```jenny_decl",
      "@builtin(marker_trait, auto_derive = \"true\")",
      "pub trait TrivialCopy {}",
      "",
      "@builtin(marker_trait, auto_derive = \"true\")",
      "pub trait SharedValue {}",
      "",
      "@builtin(marker_trait, auto_derive = \"true\")",
      "pub trait UniqueMove {}",
      "",
      "@builtin(marker_trait, auto_derive = \"true\")",
      "pub trait Send {}",
      "",
      "@builtin(marker_trait, auto_derive = \"true\")",
      "pub trait Sync {}",
      "",
      "@builtin(builtin_enum, ownership = \"TrivialCopy\", layout = \"enum\")",
      "pub enum Ordering {",
      "  Less,",
      "  Equal,",
      "  Greater,",
      "}",
      "",
      "@builtin(builtin_enum, ownership = \"TrivialCopy\", layout = \"enum\")",
      "pub enum FaultCode {",
      ...FAULT_CODE_VARIANTS.map((v) => `  ${v},`),
      "}",
      "",
      "impl FaultCode {",
      ...reg.methods
        .filter((m) => m.host === "FaultCode")
        .flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(builtin_trait, auto_derive = \"true\")",
      "pub trait Eq {",
      "  fn eq(self, other: Self) -> bool",
      "}",
      "",
      "@builtin(builtin_trait, auto_derive = \"false\")",
      "pub trait Ord {",
      "  fn cmp(self, other: Self) -> Ordering",
      "}",
      "",
      "@builtin(builtin_trait, auto_derive = \"true\")",
      "pub trait Hash {",
      "  fn hash(self) -> u64",
      "}",
      "",
      "@builtin(builtin_trait, auto_derive = \"false\")",
      "pub trait Default {",
      "  fn default() -> Self",
      "}",
      "",
      "@builtin(builtin_trait, auto_derive = \"false\")",
      "pub trait Clone {",
      "  fn clone(self) -> Self",
      "}",
      "",
      "@builtin(builtin_error, type_key = \"builtin.BoundsError\")",
      "pub error BoundsError {",
      "  OutOfBounds = \"index or slice range out of bounds\",",
      "}",
      "",
      "@builtin(builtin_error, type_key = \"builtin.CastError\")",
      "pub error CastError {",
      "  OutOfRange = \"numeric or char conversion out of target range\",",
      "}",
      "",
      "@builtin(error_root, ownership = \"UniqueMove\", drop = \"NeedsDrop\", layout = \"fields\")",
      "pub struct AnyError {",
      "  code: u64,",
      "  payload: i64,",
      "}",
      "",
      "impl AnyError {",
      ...reg.methods
        .filter((m) => m.host === "AnyError")
        .flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(error_base, auto_derive = \"true\")",
      "trait ErrorValue {",
      ...errorValueMethods.map((m) => {
        const recv = m.recvMode ? `${m.recvMode} self` : "self";
        return `  fn ${m.name}(${recv}) -> ${m.retOk}`;
      }),
      "}",
      "",
      "@builtin(error_parent_base, auto_derive = \"true\")",
      "trait ChainedError {",
      ...chainedErrorMethods.map((m) => {
        const recv = m.recvMode ? `${m.recvMode} self` : "self";
        return `  fn ${m.name}(${recv}) -> ${m.retOk}`;
      }),
      "}",
      "",
      "@builtin(type_ctor, syntax = \"T ! E\", ownership = \"Structural\", layout = \"result(T, E)\")",
      "enum Result<T, E> {",
      "  ok(T),",
      "  err(E),",
      "}",
      "",
      "@builtin(type_ctor, syntax = \"dyn Trait\", ownership = \"View\", layout = \"fields\")",
      "struct DynObject<Trait> {",
      "  data: ptr<u8>,",
      "  vtable: ptr<u8>,",
      "}",
      "",
      "impl<Trait> DynObject<Trait> {",
      ...dynMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(type_query, query = \"typeid\")",
      "pub fn typeid<T>() -> u64",
      "```",
      "",
    ];
    files.set("marker.jni", lines.join("\n"));
  }

  // 2. scalars.jni
  {
    const scalarDecls: string[] = [];
    for (const s of FIXED_SCALARS) {
      const byteSize = SCALAR_BYTE_SIZE[s];
      const sConsts = reg.consts.filter((c) => c.host === s && !c.isTargetAlias);
      scalarDecls.push(`@builtin(scalar, ownership = "TrivialCopy", layout = "scalar(${byteSize})")`);
      if (sConsts.length === 0) {
        scalarDecls.push(`pub struct ${s} {}`);
      } else {
        scalarDecls.push(`pub struct ${s} {`);
        for (const c of sConsts) {
          scalarDecls.push(`  pub const ${c.name}: ${c.ty} = ${c.initExpr}`);
        }
        scalarDecls.push("}");
      }
      scalarDecls.push("");
    }

    const scalarImpls: string[] = [];
    for (const s of FIXED_SCALARS) {
      const sMethods = reg.methods.filter((m) => m.host === s && !m.isTargetAlias);
      if (sMethods.length === 0) continue;
      scalarImpls.push(`impl ${s} {`);
      for (const m of sMethods) {
        scalarImpls.push(...renderMethodDeclLines(m));
      }
      scalarImpls.push("}");
      scalarImpls.push("");
    }

    const sliceMethods = reg.methods.filter((m) => m.host === "[]T");
    const arrayMethods = reg.methods.filter((m) => m.host === "[N]T");
    const nullableMethods = reg.methods.filter((m) => m.host === "T?");
    const rangeMethods = reg.methods.filter((m) => m.host === "Range");
    const rangeIncMethods = reg.methods.filter((m) => m.host === "RangeInclusive");

    const lines = [
      ...header("Scalars, Type Aliases, Slices, Arrays, Optionals, Tuples & Ranges (`scalars.jni`)", "`core/01 §1–§8`, `surface/03 §1–§2`"),
      ...renderSummaryTables("scalars.jni", reg),
      "## 4. 标量、类型别名、内部构造器类与区间结构体形式化蓝图声明",
      "",
      "```jenny_decl",
      "// 1. 平台字长条件透明类型别名",
      "@builtin(target_alias, target_32 = \"i32\", target_64 = \"i64\")",
      "pub type isize = i64",
      "",
      "@builtin(target_alias, target_32 = \"u32\", target_64 = \"u64\")",
      "pub type usize = u64",
      "",
      "// 2. 内建标量类型集别名",
      "@builtin(type_set)",
      "pub type SignedInt = i8 | i16 | i32 | i64",
      "",
      "@builtin(type_set)",
      "pub type UnsignedInt = u8 | u16 | u32 | u64",
      "",
      "@builtin(type_set)",
      "pub type Int = SignedInt | UnsignedInt",
      "",
      "@builtin(type_set)",
      "pub type Float = f32 | f64",
      "",
      "@builtin(type_set)",
      "pub type Numeric = Int | Float",
      "",
      "// 3. 12 个定宽标量原语及其关联常量",
      ...scalarDecls,
      "// 4. 12 个定宽标量原语内建方法",
      ...scalarImpls,
      "// 5. 内部指针描述类与核心类型构造器关联声明（非 pub）",
      "@builtin(pointer_primitive, ownership = \"TrivialCopy\", layout = \"fields\")",
      "struct ptr<T> {",
      "  addr: usize,",
      "}",
      "",
      "@builtin(type_ctor, syntax = \"[]T\", ownership = \"View\", layout = \"fields\")",
      "struct Slice<T> {",
      "  data: ptr<T>,",
      "  len_and_tag: usize,",
      "}",
      "",
      "impl<T> Slice<T> {",
      ...sliceMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(type_ctor, syntax = \"[N]T\", ownership = \"Structural\", layout = \"array(T, N)\")",
      "struct Array<T, const N: isize> {}",
      "",
      "impl<T, const N: isize> Array<T, N> {",
      ...arrayMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(type_ctor, syntax = \"T?\", ownership = \"Structural\", layout = \"nullable(T)\")",
      "struct Nullable<T> {}",
      "",
      "impl<T> Nullable<T> {",
      ...nullableMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(ref_ctor, syntax = \"heap T\", ownership = \"UniqueMove\", drop = \"NeedsDrop\", layout = \"fields\")",
      "struct HeapBox<T> {",
      "  ptr: ptr<T>,",
      "}",
      "",
      "// 6. 公开区间结构体与内建类型查询算符",
      "@builtin(builtin_struct, ownership = \"Structural\", layout = \"fields\")",
      "pub struct Range<T> {",
      "  pub start: T,",
      "  pub end: T,",
      "}",
      "",
      "impl<T: Ord> Range<T> {",
      ...rangeMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(builtin_struct, ownership = \"Structural\", layout = \"fields\")",
      "pub struct RangeInclusive<T> {",
      "  pub start: T,",
      "  pub end: T,",
      "}",
      "",
      "impl<T: Ord> RangeInclusive<T> {",
      ...rangeIncMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(type_query, query = \"sizeof\")",
      "pub fn sizeof<T>() -> usize",
      "  ensures result > 0",
      "",
      "@builtin(type_query, query = \"alignof\")",
      "pub fn alignof<T>() -> usize",
      "  ensures result > 0",
      "```",
      "",
    ];
    files.set("scalars.jni", lines.join("\n"));
  }

  // 3. string.jni
  {
    const stringMethods = reg.methods.filter((m) => m.host === "String");
    const strMethods = reg.methods.filter((m) => m.host === "str");
    const litMethods = reg.methods.filter((m) => m.host === "literal");
    const lines = [
      ...header("UTF-8 Strings, String Slices & Interned Literals (`string.jni`)", "`core/01 §3`, `surface/03 §4`"),
      ...renderSummaryTables("string.jni", reg),
      "## 3. `StrError`、`String`、`str` 与 `literal` 形式化蓝图声明",
      "",
      "```jenny_decl",
      "@builtin(builtin_error, type_key = \"builtin.StrError\")",
      "pub error StrError {",
      "  InvalidUtf8Boundary = \"byte range does not land on UTF-8 char boundary\",",
      "  OutOfBounds = \"byte slice range out of bounds\",",
      "  DynamicLiteralPoolDisabled = \"dynamic literal pool is not enabled\",",
      "}",
      "",
      "@builtin(opaque_struct, ownership = \"SharedValue\", drop = \"NeedsDrop\", layout = \"fields\")",
      "pub struct String {",
      "  data: ptr<u8>,",
      "  len_and_tag: usize,",
      "}",
      "",
      "impl String {",
      ...stringMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(view, ownership = \"View\", layout = \"fields\")",
      "pub struct str {",
      "  data: ptr<u8>,",
      "  len_and_tag: usize,",
      "}",
      "",
      "impl str {",
      ...strMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "@builtin(literal_str, ownership = \"TrivialCopy\", layout = \"fields\")",
      "pub struct literal {",
      "  data: ptr<u8>,",
      "  len_and_tag: usize,",
      "}",
      "",
      "impl literal {",
      ...litMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "```",
      "",
    ];
    files.set("string.jni", lines.join("\n"));
  }

  // 4. vec.jni
  {
    const vecMethods = reg.methods.filter((m) => m.host === "Vec");
    const lines = [
      ...header("`Vec<T>` Dynamic Contiguous Array (`vec.jni`)", "`core/01 §2`, `surface/03 §2`"),
      ...renderSummaryTables("vec.jni", reg),
      "## 3. `Vec<T>` 名义蓝图声明",
      "",
      "```jenny_decl",
      "@builtin(opaque_struct, ownership = \"UniqueMove\", drop = \"NeedsDrop\", layout = \"fields\")",
      "pub struct Vec<T> {",
      "  data: ptr<T>,",
      "  len: isize,",
      "  cap: isize,",
      "}",
      "",
      "impl<T> Vec<T> {",
      ...vecMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "```",
      "",
    ];
    files.set("vec.jni", lines.join("\n"));
  }

  // 5. slots.jni
  {
    const slotMethods = reg.methods.filter((m) => m.host === "SlotBuf");
    const lines = [
      ...header("`SlotBuf<T>` & `SlotPut<T>` Fixed-Capacity Slot Buffer (`slots.jni`)", "`surface/03 §3`"),
      ...renderSummaryTables("slots.jni", reg),
      "## 3. `SlotPut<T>` 与 `SlotBuf<T>` 名义蓝图声明",
      "",
      "```jenny_decl",
      "@builtin(builtin_enum, ownership = \"Structural\", layout = \"enum\")",
      "pub enum SlotPut<T> {",
      "  Placed(isize),",
      "  Full(T),",
      "}",
      "",
      "@builtin(opaque_struct, ownership = \"UniqueMove\", drop = \"NeedsDrop\", layout = \"fields\")",
      "pub struct SlotBuf<T> {",
      "  buf: ptr<T>,",
      "  len: isize,",
      "  cap: isize,",
      "}",
      "",
      "impl<T> SlotBuf<T> {",
      ...slotMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "```",
      "",
    ];
    files.set("slots.jni", lines.join("\n"));
  }

  return files;
}

const FIXED_WIDTH_ONLY_METHODS: ReadonlySet<string> = new Set([
  "to_le_bytes",
  "to_be_bytes",
  "from_le_bytes",
  "from_be_bytes",
  "swap_bytes",
]);

const DROPS_REQUIRED_JNI_HOSTS: ReadonlySet<string> = new Set(["Vec", "SlotBuf", "Nullable", "Array"]);
const STRING_FAMILY_HOSTS: ReadonlySet<string> = new Set(["String", "str", "literal"]);

const JNI_HOST_REMAP: Readonly<Record<string, string>> = {
  Slice: "[]T",
  Array: "[N]T",
  Nullable: "T?",
  DynObject: "dyn",
  ErrorValue: "<error>",
  ChainedError: "<error_parent>",
  OwnedHandle: "handle(own) T",
  WeakHandle: "handle T",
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
    try {
      return JSON.parse(found.text) as string;
    } catch {
      return found.text.slice(1, -1);
    }
  }
  return found.text;
}

function formatDeclTypeName(name: string, typeParams: readonly { readonly name: string; readonly isConst?: boolean; readonly constType?: unknown }[]): string {
  if (typeParams.length === 0) return name;
  const parts = typeParams.map((tp) => {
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
  typeParams: readonly { readonly name: string; readonly isConst?: boolean }[] = [],
): string {
  if (!ownership) return "—";
  if (ownership === "Structural") {
    const nonConst = typeParams.filter((tp) => !tp.isConst).map((tp) => tp.name);
    if (nonConst.length > 0) return `Structural(${nonConst.join(", ")})`;
  }
  return drop === "NeedsDrop" ? `${ownership} ∧ NeedsDrop` : ownership;
}

function deriveStructLayout(
  bKind: string,
  layoutAttr: string | null,
  layoutNote: string | null,
  members: readonly { readonly kind: string; readonly vis?: string | null; readonly name?: string; readonly type?: unknown }[],
): string {
  if (layoutNote) return layoutNote;
  if (layoutAttr !== "fields") return layoutAttr ?? "fields";
  const fields = members.filter((m) => m.kind === "FieldDecl");
  if (fields.length === 0) return "fields";
  const fieldStrs = fields.map((f) => {
    const ty = printType(f.type as Parameters<typeof printType>[0]);
    return `${f.vis ? `${f.vis} ` : ""}${f.name}: ${ty}`;
  });
  const body = `{ ${fieldStrs.join(", ")} }`;
  const tys = fields.map((f) => printType(f.type as Parameters<typeof printType>[0]));
  const isPtrSized = (ty: string): boolean => ty === "usize" || ty === "isize" || ty.startsWith("ptr<");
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
  layoutNote: string | null,
  variants: readonly { readonly tuplePayload: unknown; readonly recordPayload: unknown }[],
): string {
  if (layoutNote) return layoutNote;
  if (layoutAttr !== "enum") return layoutAttr ?? "enum";
  const allUnit = variants.length > 0 && variants.every((v) => v.tuplePayload === null && v.recordPayload === null);
  return allUnit ? "enum (1B)" : "enum";
}

function formatStatusCell(stageAttr: string | null): string {
  return stageAttr === "vnext" ? "`vnext`" : "`现行`";
}

function defaultSpecForFile(fileName: string): string {
  switch (fileName) {
    case "scalars.jni": return "`core/01 §1`";
    case "string.jni": return "`surface/03 §4`";
    case "vec.jni": return "`surface/03 §2`";
    case "slots.jni": return "`surface/03 §3`";
    case "marker.jni": return "`core/01 §8`";
    case "domains.jni": return "`next/05 §1–§4`";
    default: return "`next/10`";
  }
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

  // 语法级原语与匿名元组（无 StructDecl，与 next/10 §0 一致）
  types.push({
    names: ["void", "never"],
    rawName: "`void`, `never`",
    status: "`现行`",
    stageText: "阶段 1 (MVP)",
    stage: 1,
    jniFile: "scalars.jni",
    kind: "keyword_primitive",
    ownership: "TrivialCopy",
    layout: "0B (保留字原语)",
    constraints: "全局保留字单元/底类型（不生成 `StructDecl`）；禁止 `sizeof`/`alignof`/`typeid`（`E0340`）与 `T { v }` 构造（`E0315`）",
    specRef: "`core/01 §1`",
  });
  types.push({
    names: ["(T1, T2, ...)"],
    rawName: "`(T1, T2, ...)`",
    status: "`现行`",
    stageText: "阶段 1 (MVP)",
    stage: 1,
    jniFile: "scalars.jni",
    kind: "type_ctor",
    ownership: "Structural(T1, T2, ...)",
    layout: "栈内联积类型",
    constraints: "匿名元组构造器（至少两项，`.0`/`.1` 访问）",
    specRef: "`core/01 §7`, `core/01 §8`",
  });

  // 按稳定顺序解析 6 份蓝图：先登记类型/错误/常量，再记录方法
  const parsedFiles: { readonly fileName: string; readonly rawLines: readonly string[]; readonly mods: readonly { readonly mod: ModuleFile; readonly lineOffset: number }[] }[] = [];
  for (const fileName of BUILTIN_JNI_FILES) {
    const relPath = `${BUILTIN_JNI_DIR_REL}/${fileName}`;
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      violations.push(`缺少内建真值蓝图 ${relPath}`);
      continue;
    }
    const text = readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
    const rawLines = text.split("\n");
    const extracted = extractSegments(text, relPath);
    for (const fd of extracted.diagnostics) {
      violations.push(`${relPath}:${fd.line} 围栏错误：${fd.message}`);
    }
    const mods: { readonly mod: ModuleFile; readonly lineOffset: number }[] = [];
    for (const seg of extracted.segments) {
      const lexed = lex(seg.code, relPath);
      for (const ld of lexed.diagnostics) {
        violations.push(`${relPath}:${ld.span.startLine + seg.lineOffset - 1} 词法错误：${ld.message}`);
      }
      const parsed = parseTokens(lexed.tokens, relPath, { allowBuiltinAttr: true });
      for (const pd of parsed.diagnostics) {
        violations.push(`${relPath}:${pd.span.startLine + seg.lineOffset - 1} 语法错误：${pd.message}`);
      }
      mods.push({ mod: parsed.file, lineOffset: seg.lineOffset });
    }
    parsedFiles.push({ fileName, rawLines, mods });
  }

  // 第一遍：收集顶层类型、错误、常量、type_set、target_alias、FaultCode、type_query
  const typeMetaByDecl = new Map<string, { readonly jniFile: string; readonly stage: 1 | 2; readonly status: string; readonly stageText: string; readonly specRef: string; readonly syntax: string | null; readonly kind: string; readonly ownership: string | null }>();
  const queryRows: BuiltinMethodRow[] = [];

  for (const { fileName, rawLines, mods } of parsedFiles) {
    const isDomainsFile = fileName === "domains.jni";
    for (const { mod, lineOffset } of mods) {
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
          const sinceAttr = getAttrKv(bAttr, "since");
          const specAttr = getAttrKv(bAttr, "spec");
          const docAttr = getAttrKv(bAttr, "doc");
          const layoutNoteAttr = getAttrKv(bAttr, "layout_note");
          const status = formatStatusCell(stageAttr);
          const stageText = sinceAttr ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
          const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
          const specRef = specAttr ?? defaultSpecForFile(fileName);
          const syntax = getAttrKv(bAttr, "syntax");

          if (item.kind === "StructDecl") {
            const declDisplay = formatDeclTypeName(item.name, item.typeParams);
            const names = syntax ? [syntax, declDisplay] : [declDisplay];
            const ownership = formatOwnershipLabel(getAttrKv(bAttr, "ownership"), getAttrKv(bAttr, "drop"), item.typeParams);
            const layout = deriveStructLayout(bKind, getAttrKv(bAttr, "layout"), layoutNoteAttr, item.members);
            types.push({
              names,
              rawName: names.map((n) => `\`${n}\``).join(", "),
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership,
              layout,
              constraints: docAttr ?? "—",
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax, kind: bKind, ownership: getAttrKv(bAttr, "ownership") });
            for (const m of item.members) {
              if (m.kind === "ConstDecl") {
                const ty = printType(m.type);
                const initExpr = printExpr(m.value);
                const srcLine = rawLines[m.span.startLine + lineOffset - 2] ?? "";
                const docMatch = srcLine.match(/\/\/\/\s*(.+)$/);
                const desc = docMatch ? `\`= ${initExpr}\`（${docMatch[1]!.trim()}）` : `\`= ${initExpr}\``;
                constRows.push({
                  hostGroup: item.name,
                  hosts: [item.name],
                  name: m.name,
                  status,
                  stageText,
                  stage,
                  jniFile: fileName,
                  rawType: ty,
                  initExpr,
                  desc,
                  specRef,
                });
                if (stage === 1) {
                  consts.push({ host: item.name, name: m.name, ty, initExpr, isTargetAlias: false, jniFile: fileName, desc, specRef });
                  // 与原表顺序对齐：isize 紧跟 i64、usize 紧跟 u64，保持 BUILTIN_CONST_MAP / BUILTIN_CONST_EXPR_MAP 键序逐字节一致
                  if (item.name === "i64") {
                    consts.push({ host: "isize", name: m.name, ty: ty === "i64" ? "isize" : ty, initExpr, isTargetAlias: true, jniFile: fileName, desc, specRef });
                  } else if (item.name === "u64") {
                    consts.push({ host: "usize", name: m.name, ty: ty === "u64" ? "usize" : ty, initExpr, isTargetAlias: true, jniFile: fileName, desc, specRef });
                  }
                }
              }
            }
          } else if (item.kind === "EnumDecl") {
            const declDisplay = formatDeclTypeName(item.name, item.typeParams);
            const names = syntax ? [syntax, declDisplay] : [declDisplay];
            const ownership = formatOwnershipLabel(getAttrKv(bAttr, "ownership"), getAttrKv(bAttr, "drop"), item.typeParams);
            const layout = deriveEnumLayout(getAttrKv(bAttr, "layout"), layoutNoteAttr, item.variants);
            types.push({
              names,
              rawName: names.map((n) => `\`${n}\``).join(", "),
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership,
              layout,
              constraints: docAttr ?? "—",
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
            types.push({
              names: [item.name],
              rawName: `\`${item.name}\``,
              status,
              stageText,
              stage,
              jniFile: fileName,
              kind: bKind,
              ownership: "TrivialCopy",
              layout: layoutNoteAttr ?? "Tier-1 无载荷错误 (16B)",
              constraints: docAttr ?? "—",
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
              constraints: docAttr ?? "—",
              specRef,
            });
            typeMetaByDecl.set(item.name, { jniFile: fileName, stage, status, stageText, specRef, syntax: null, kind: bKind, ownership: null });
          } else if (item.kind === "TypeAliasDecl") {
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
                layout: layoutNoteAttr ?? `target_32 = ${t32}, target_64 = ${t64}`,
                constraints: docAttr ?? "—",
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
                constraints: docAttr ?? "—",
                specRef,
              });
            }
          } else if (item.kind === "FnDecl" && bKind === "type_query") {
            const retOk = item.ret ? printType(item.ret.type) : "void";
            const contracts = item.contracts.map((c) => `${c.kind === "RequiresClause" ? "requires" : "ensures"} ${printExpr(c.expr)}`);
            const tpNote =
              item.name === "typeid"
                ? "`T` *(`¬IsView(T) ∧ ¬ContainsBrand(T)` 且非 `void`/`never`，否则报 `E0340`)*"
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

  // 第二遍：收集全部 TraitDecl / ImplDecl 方法与 P-31 §4.1 完整性校验
  const validFaultNames = new Set(Object.values(faultCodeNameMap));
  const recordMethodFromAst = (
    fileName: string,
    rawDeclHost: string,
    implTypeParams: readonly { readonly name: string; readonly isConst?: boolean; readonly constType?: unknown; readonly bounds?: readonly unknown[] | null; readonly unionBounds?: readonly unknown[] | null }[],
    fn: FnDecl,
    isTraitDecl: boolean,
  ): void => {
    for (const a of fn.attrs) {
      if (a.name === "builtin") {
        const err = validateBuiltinAttrSchema(a, "FnDecl");
        if (err) violations.push(`${fileName}: 方法 ${rawDeclHost}.${fn.name} 的 @builtin 违反封闭 Schema：${err}`);
      }
    }
    const bAttr = getBuiltinAttr(fn.attrs);
    const bKind = bAttr?.args[0]?.text ?? null;
    const isOperator = fn.attrs.some((a) => a.name === "operator");
    const isBuiltinOp = bKind === "builtin_op";
    const meta = typeMetaByDecl.get(rawDeclHost);
    const mappedHost = JNI_HOST_REMAP[rawDeclHost] ?? rawDeclHost;

    // P-31 §4.1 第 2 款：三类完整性校验
    if (isBuiltinOp && bAttr) {
      const op = getAttrKv(bAttr, "op");
      const elemMode = getAttrKv(bAttr, "elem_mode");
      const retViewOp = getAttrKv(bAttr, "ret_view");
      const fault = getAttrKv(bAttr, "fault");
      const utf8Fault = getAttrKv(bAttr, "utf8_boundary_fault");
      const dropsOp = getAttrKv(bAttr, "drops");
      const isViewHost = meta?.ownership === "View";
      const isLiteralHost = meta?.kind === "literal_str";

      if (op === "index_place") {
        if (!elemMode) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(index_place) 缺少必填键 elem_mode`);
        if (!fault) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(index_place) 缺少必填键 fault`);
      } else if (op === "index_mut_place") {
        if (isViewHost || isLiteralHost) {
          violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(index_mut_place) 禁止附着在 View / literal_str 类型上`);
        }
        if (!fault) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(index_mut_place) 缺少必填键 fault`);
        if (!dropsOp) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(index_mut_place) 缺少必填键 drops`);
      } else if (op === "slice_range") {
        if (!retViewOp) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(slice_range) 缺少必填键 ret_view`);
        if (!fault) violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 builtin_op(slice_range) 缺少必填键 fault`);
        if (isViewHost && retViewOp === "selfPlace") {
          violations.push(`${fileName}: View 类型 ${mappedHost}.${fn.name} 的 slice_range 不得标 ret_view = "selfPlace"（应为 "selfIn"）`);
        }
        if (!isViewHost && !isLiteralHost && retViewOp === "selfIn") {
          violations.push(`${fileName}: 拥有容器 ${mappedHost}.${fn.name} 的 slice_range 不得标 ret_view = "selfIn"（应为 "selfPlace"）`);
        }
        if (STRING_FAMILY_HOSTS.has(rawDeclHost) && !utf8Fault) {
          violations.push(`${fileName}: 字符串族 ${mappedHost}.${fn.name} 的 slice_range 缺少必填键 utf8_boundary_fault`);
        }
      }
      if (fault && !validFaultNames.has(fault)) {
        violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 fault = "${fault}" 不在 FaultCode / next/08 §4 故障名表中`);
      }
      if (utf8Fault && !validFaultNames.has(utf8Fault)) {
        violations.push(`${fileName}: ${mappedHost}.${fn.name} 的 utf8_boundary_fault = "${utf8Fault}" 不在 FaultCode / next/08 §4 故障名表中`);
      }
    }

    // 校验泛型容器 mut self / own self 方法的 drops 完备性（含 builtin_op）
    const firstParam = fn.params[0];
    if (DROPS_REQUIRED_JNI_HOSTS.has(rawDeclHost) && firstParam?.isSelf && (firstParam.mode === "mut" || firstParam.mode === "own")) {
      const dropsAttr = getAttrKv(bAttr, "drops");
      if (dropsAttr !== "T" && dropsAttr !== "none") {
        violations.push(
          `${fileName}: 方法 ${mappedHost}.${fn.name}（${firstParam.mode} self）必须在 @builtin(..., drops = "T" | "none") 中显式标注析构责任`,
        );
      }
    }

    // P-31 裁定 #3A：内建 @operator 与 builtin_op 函数不注册为点号方法（也不进入 BUILTIN_METHODS_RAW / next/10 表 4）
    if (isOperator || isBuiltinOp) return;

    const isDomainsFile = fileName === "domains.jni";
    const stageAttr = getAttrKv(bAttr, "stage");
    const sinceAttr = getAttrKv(bAttr, "since");
    const specAttr = getAttrKv(bAttr, "spec");
    const status = stageAttr ? formatStatusCell(stageAttr) : (meta?.status ?? "`现行`");
    const stageText = sinceAttr ?? meta?.stageText ?? (isDomainsFile ? "阶段 2 (`S2.2`)" : "阶段 1 (MVP)");
    const stage: 1 | 2 = isDomainsFile || detectStage(stageText) === 2 ? 2 : 1;
    const specRef = specAttr ?? meta?.specRef ?? defaultSpecForFile(fileName);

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
    const retView: "selfIn" | "selfPlace" | null = rv === "selfIn" || rv === "selfPlace" ? rv : null;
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
    const methodDocAttr = getAttrKv(bAttr, "doc");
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
      rawKind: fn.isIter ? "iter" : "—",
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

  // 展开 target_alias（isize/usize）继承的方法（排除定宽字节序方法）
  for (const [aliasName, spec] of Object.entries(targetAliases)) {
    const srcMethods = methods.filter((m) => !m.isTargetAlias && m.host === spec.target64 && !FIXED_WIDTH_ONLY_METHODS.has(m.name));
    for (const m of srcMethods) {
      const subst = (ty: string): string =>
        ty === spec.target64 ? aliasName : ty === `${spec.target64}?` ? `${aliasName}?` : ty;
      methods.push({
        ...m,
        host: aliasName,
        params: m.params.map((p) => ({ ...p, ty: subst(p.ty) })),
        retOk: subst(m.retOk),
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
    const kindCell = m.rawKind === "iter" ? "`iter`" : "`—`";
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

  // 3. Check next/10_builtins_registry.md backfilled tables byte-for-byte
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
