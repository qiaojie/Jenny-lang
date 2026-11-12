// ============================================================================
// sema/builtin_sync —— 内建类型、错误、常量与方法单一真值源同步器（S1.4c-1 / P-14 & P-17 v9）
//
// 唯一真值源：docs/design/specs/next/10_builtins_registry.md
// 双路生成物：
//   1. library/builtin/{marker,scalars,string,vec,slots}.jni（带封闭 @builtin Schema 的可执行内建蓝图）
//   2. compiler/src/sema/builtins.gen.ts（编译器静态检验表）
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
export const BUILTIN_JNI_DIR_REL = "library/builtin";
export const BUILTIN_JNI_FILES = [
  "marker.jni",
  "scalars.jni",
  "string.jni",
  "vec.jni",
  "slots.jni",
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
    "// `docs/design/specs/next/10_builtins_registry.md`. DO NOT EDIT MANUALLY.",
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
    `export const BUILTIN_TYPE_SET_ALIASES: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(BUILTIN_TYPE_SET_MAP, null, 2)};`,
    "",
    `export const BUILTIN_TARGET_ALIASES: Readonly<Record<string, { readonly target32: string; readonly target64: string }>> = ${JSON.stringify(BUILTIN_TARGET_ALIAS_MAP, null, 2)};`,
    "",
    `export const FAULT_CODE_NAME_MAP: Readonly<Record<string, string>> = ${JSON.stringify(FAULT_CODE_NAME_MAP, null, 2)};`,
    `export const FAULT_CODE_VARIANTS: readonly string[] = ${JSON.stringify(FAULT_CODE_VARIANTS)};`,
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

export function syncBuiltins(root: string): ParsedBuiltinRegistry {
  const md = readFileSync(join(root, BUILTIN_DOC_REL), "utf8");
  const reg = parseBuiltinRegistry(md);
  if (reg.violations.length > 0) {
    throw new Error(`next/10_builtins_registry.md 解析失败：\n${reg.violations.join("\n")}`);
  }
  const genTsPath = join(root, BUILTIN_GEN_REL);
  mkdirSync(dirname(genTsPath), { recursive: true });
  writeFileSync(genTsPath, generateBuiltinsTs(reg), "utf8");

  const jniDir = join(root, BUILTIN_JNI_DIR_REL);
  mkdirSync(jniDir, { recursive: true });
  const jniMap = generateBuiltinJniFiles(reg);
  for (const [name, content] of jniMap) {
    writeFileSync(join(jniDir, name), content, "utf8");
  }
  return reg;
}

function getBuiltinAttr(attrs: readonly Attribute[] | undefined): Attribute | undefined {
  return attrs?.find((a) => a.name === "builtin");
}

function getAttrKv(attr: Attribute | undefined, key: string): string | null {
  if (!attr) return null;
  const found = attr.args.find((a) => a.key === key);
  if (!found) return null;
  return found.kind === "string" ? found.text.slice(1, -1) : found.text;
}

const IMPL_HOST_REMAP: Readonly<Record<string, string>> = {
  Slice: "[]T",
  Array: "[N]T",
  Nullable: "T?",
  DynObject: "dyn",
  ErrorValue: "<error>",
  ChainedError: "<error_parent>",
};

function verifyJniAstAgainstRegistry(
  parsedModules: ReadonlyMap<string, readonly ModuleFile[]>,
  reg: ParsedBuiltinRegistry,
  problems: string[],
): void {
  const astConsts = new Map<string, { ty: string; initExpr: string }>();
  const astEnums = new Map<string, string[]>();
  const astErrors = new Map<string, { typeKey: string | null; variants: string[] }>();
  const astMethods = new Map<
    string,
    {
      isAssocFn: boolean;
      recvMode: "mut" | "own" | null;
      params: { name: string; mode: "mut" | "own" | null; ty: string }[];
      retOk: string;
      retErr: string | null;
      retView: string | null;
    }
  >();
  const astTargetAliases = new Map<string, { target32: string | null; target64: string | null; rhs: string }>();
  const astTypeSets = new Map<string, string[]>();
  const astQueryFns = new Set<string>();

  const recordFnSig = (host: string, fn: FnDecl): void => {
    const mappedHost = IMPL_HOST_REMAP[host] ?? host;
    let isAssocFn = true;
    let recvMode: "mut" | "own" | null = null;
    const params: { name: string; mode: "mut" | "own" | null; ty: string }[] = [];
    for (let i = 0; i < fn.params.length; i++) {
      const p = fn.params[i];
      if (i === 0 && p.isSelf) {
        isAssocFn = false;
        recvMode = p.mode;
        continue;
      }
      params.push({
        name: p.name,
        mode: p.mode,
        ty: p.type ? printType(p.type) : "unknown",
      });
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
    const bAttr = getBuiltinAttr(fn.attrs);
    const retView = getAttrKv(bAttr, "ret_view");
    astMethods.set(`${mappedHost}.${fn.name}`, { isAssocFn, recvMode, params, retOk, retErr, retView });
  };

  for (const [fileName, modList] of parsedModules) {
    for (const mod of modList) {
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
            problems.push(`${fileName}: 顶层声明 \`${item.name}\` 缺少 @builtin(...) 属性`);
          } else {
            const schemaErr = validateBuiltinAttrSchema(bAttr, item.kind);
            if (schemaErr) {
              problems.push(`${fileName}: 顶层声明 \`${item.name}\` 的 @builtin 属性违反封闭 Schema：${schemaErr}`);
            }
          }
        }

        if (item.kind === "StructDecl") {
          for (const m of item.members) {
            if (m.kind === "ConstDecl") {
              astConsts.set(`${item.name}.${m.name}`, {
                ty: printType(m.type),
                initExpr: printExpr(m.value),
              });
            }
          }
        } else if (item.kind === "EnumDecl") {
          astEnums.set(item.name, item.variants.map((v) => v.name));
        } else if (item.kind === "ErrorDecl") {
          const bAttr = getBuiltinAttr(item.attrs);
          astErrors.set(item.name, {
            typeKey: getAttrKv(bAttr, "type_key"),
            variants: item.variants.map((v) => v.name),
          });
        } else if (item.kind === "TraitDecl") {
          const bAttr = getBuiltinAttr(item.attrs);
          const bKind = bAttr?.args[0]?.text;
          for (const m of item.members) {
            if (m.kind === "FnDecl") {
              if (bKind === "error_base" || bKind === "error_parent_base" || BUILTIN_TRAIT_HOSTS.has(item.name)) {
                recordFnSig(item.name, m);
              }
            }
          }
        } else if (item.kind === "ImplDecl") {
          const hostName = item.target.path[item.target.path.length - 1];
          for (const m of item.members) {
            if (m.kind === "FnDecl") {
              for (const a of m.attrs) {
                if (a.name === "builtin") {
                  const err = validateBuiltinAttrSchema(a, "FnDecl");
                  if (err) problems.push(`${fileName}: 方法 ${hostName}.${m.name} 的 @builtin 违反封闭 Schema：${err}`);
                }
              }
              recordFnSig(hostName, m);
            }
          }
        } else if (item.kind === "TypeAliasDecl") {
          const bAttr = getBuiltinAttr(item.attrs);
          const bKind = bAttr?.args[0]?.text;
          if (bKind === "target_alias") {
            astTargetAliases.set(item.name, {
              target32: getAttrKv(bAttr, "target_32"),
              target64: getAttrKv(bAttr, "target_64"),
              rhs: item.targets.map((t) => printType(t)).join(" | "),
            });
          } else if (bKind === "type_set") {
            astTypeSets.set(item.name, item.targets.map((t) => printType(t)));
          }
        } else if (item.kind === "FnDecl") {
          const bAttr = getBuiltinAttr(item.attrs);
          const q = getAttrKv(bAttr, "query");
          if (q) astQueryFns.add(item.name);
        }
      }
    }
  }

  // 1. Check 44 fixed-width constants in scalars.jni AST vs reg.consts
  const fixedConsts = reg.consts.filter((c) => !c.isTargetAlias);
  if (astConsts.size !== fixedConsts.length) {
    problems.push(`scalars.jni AST 常量数量 (${astConsts.size}) 与真值表定宽常量数 (${fixedConsts.length}) 不一致`);
  }
  for (const c of fixedConsts) {
    const key = `${c.host}.${c.name}`;
    const found = astConsts.get(key);
    if (!found) {
      problems.push(`scalars.jni AST 缺少定宽标量关联常量 \`${key}\``);
      continue;
    }
    if (found.ty !== c.ty) {
      problems.push(`常量 \`${key}\` 类型不一致：.jni AST 为 \`${found.ty}\`，真值表为 \`${c.ty}\``);
    }
    // Compare normalized AST printed expressions
    const initLex = lex(c.initExpr, "<const-check>");
    const initParsed = parseTokens(lex(`const X: ${c.ty} = ${c.initExpr}`, "<const-check>").tokens, "<const-check>");
    const initDecl = initParsed.file.items[0];
    const expectedNorm = initDecl?.kind === "ConstDecl" ? printExpr(initDecl.value) : c.initExpr;
    if (found.initExpr !== expectedNorm && initLex.diagnostics.length === 0) {
      problems.push(`常量 \`${key}\` 初值表达式不一致：.jni AST 为 \`${found.initExpr}\`，真值表为 \`${expectedNorm}\``);
    }
  }

  // 2. Check target_alias & type_set in scalars.jni AST
  for (const [aliasName, spec] of Object.entries(BUILTIN_TARGET_ALIAS_MAP)) {
    const got = astTargetAliases.get(aliasName);
    if (!got || got.target32 !== spec.target32 || got.target64 !== spec.target64 || got.rhs !== spec.target64) {
      problems.push(`scalars.jni AST 的 @builtin(target_alias) \`${aliasName}\` 与预期不一致`);
    }
  }
  for (const setName of Object.keys(BUILTIN_TYPE_SET_MAP)) {
    if (!astTypeSets.has(setName)) {
      problems.push(`scalars.jni AST 缺少 @builtin(type_set) \`${setName}\``);
    }
  }

  // 3. Check stage-1 builtin errors in .jni AST vs reg.errors
  for (const err of reg.errors.filter((e) => e.stage === 1)) {
    const got = astErrors.get(err.name);
    if (!got) {
      problems.push(`.jni AST 缺少内建错误声明 \`${err.name}\``);
      continue;
    }
    if (got.typeKey !== err.typeKey) {
      problems.push(`内建错误 \`${err.name}\` type_key 不一致：.jni 为 ${got.typeKey}，真值表为 ${err.typeKey}`);
    }
    if (got.variants.join(",") !== err.variants.join(",")) {
      problems.push(`内建错误 \`${err.name}\` 变体列表不一致：.jni 为 [${got.variants.join(", ")}]，真值表为 [${err.variants.join(", ")}]`);
    }
  }

  // 4. Check all non-target-alias methods in reg.methods vs .jni AST
  const directMethods = reg.methods.filter((m) => !m.isTargetAlias);
  if (astMethods.size !== directMethods.length) {
    problems.push(`.jni AST 方法总数 (${astMethods.size}) 与真值表非别名方法总数 (${directMethods.length}) 不一致`);
  }
  for (const m of directMethods) {
    const key = `${m.host}.${m.name}`;
    const got = astMethods.get(key);
    if (!got) {
      problems.push(`.jni AST 缺少方法声明 \`${key}\``);
      continue;
    }
    if (got.isAssocFn !== m.isAssocFn || got.recvMode !== m.recvMode) {
      problems.push(`方法 \`${key}\` 接收者形态不一致`);
    }
    if (got.retOk !== m.retOk || got.retErr !== m.retErr) {
      problems.push(`方法 \`${key}\` 返回类型不一致：.jni 为 ${got.retOk}${got.retErr ? " ! " + got.retErr : ""}，真值表为 ${m.retOk}${m.retErr ? " ! " + m.retErr : ""}`);
    }
    if ((got.retView ?? null) !== m.retView) {
      problems.push(`方法 \`${key}\` ret_view 不一致：.jni 为 ${got.retView}，真值表为 ${m.retView}`);
    }
    if (got.params.length !== m.params.length) {
      problems.push(`方法 \`${key}\` 参数个数不一致`);
    } else {
      for (let i = 0; i < m.params.length; i++) {
        if (got.params[i].mode !== m.params[i].mode || got.params[i].ty !== m.params[i].ty) {
          problems.push(`方法 \`${key}\` 第 ${i + 1} 个参数不一致`);
        }
      }
    }
  }

  // 5. Check type queries
  for (const q of ["sizeof", "alignof", "typeid"]) {
    if (!astQueryFns.has(q)) {
      problems.push(`.jni AST 缺少 @builtin(type_query) 函数 \`${q}\``);
    }
  }

  // 6. Check FaultCode enum in marker.jni AST & cross-check with next/08 §4 PANIC_LEVELS
  const gotFaultVariants = astEnums.get("FaultCode");
  if (!gotFaultVariants) {
    problems.push(`marker.jni AST 缺少内建故障码枚举 \`FaultCode\``);
  } else if (gotFaultVariants.join(",") !== FAULT_CODE_VARIANTS.join(",")) {
    problems.push(
      `marker.jni AST \`FaultCode\` 变体列表 [${gotFaultVariants.join(", ")}] 与预期 [${FAULT_CODE_VARIANTS.join(", ")}] 不一致`,
    );
  }
  const expectedPanicNames = Object.keys(PANIC_LEVELS).sort();
  const actualPanicNames = Object.values(FAULT_CODE_NAME_MAP).sort();
  if (actualPanicNames.join(",") !== expectedPanicNames.join(",")) {
    problems.push(
      `FAULT_CODE_NAME_MAP (${actualPanicNames.join(", ")}) 与 next/08 §4 PANIC_LEVELS (${expectedPanicNames.join(", ")}) 不一致`,
    );
  }
}

export function checkBuiltins(root: string): {
  readonly problems: readonly string[];
  readonly typeCount: number;
  readonly errorCount: number;
  readonly constCount: number;
  readonly methodCount: number;
} {
  const problems: string[] = [];
  const docPath = join(root, BUILTIN_DOC_REL);
  if (!existsSync(docPath)) {
    return {
      problems: [`缺少真值源文档：${BUILTIN_DOC_REL}`],
      typeCount: 0,
      errorCount: 0,
      constCount: 0,
      methodCount: 0,
    };
  }
  const md = readFileSync(docPath, "utf8");
  const reg = parseBuiltinRegistry(md);
  for (const v of reg.violations) problems.push(`真值表违规：${v}`);

  // 1. Check builtins.gen.ts
  const expectedTs = generateBuiltinsTs(reg);
  const genTsPath = join(root, BUILTIN_GEN_REL);
  if (!existsSync(genTsPath)) {
    problems.push(`缺少生成物 ${BUILTIN_GEN_REL}（请运行 node src/jenny.ts builtin-sync）`);
  } else {
    const actualTs = readFileSync(genTsPath, "utf8").replace(/\r\n/g, "\n");
    if (actualTs !== expectedTs) {
      problems.push(`生成物 ${BUILTIN_GEN_REL} 与 ${BUILTIN_DOC_REL} 不一致（请运行 node src/jenny.ts builtin-sync）`);
    }
  }

  // 2. Check library/builtin/*.jni byte-for-byte + parse check + closed @builtin schema + AST semantic equivalence
  const jniMap = generateBuiltinJniFiles(reg);
  const parsedModules = new Map<string, ModuleFile[]>();
  for (const [name, expectedJni] of jniMap) {
    const relPath = `${BUILTIN_JNI_DIR_REL}/${name}`;
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      problems.push(`缺少生成蓝图 ${relPath}（请运行 node src/jenny.ts builtin-sync）`);
      continue;
    }
    const actualJni = readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n");
    if (actualJni !== expectedJni) {
      problems.push(`生成蓝图 ${relPath} 与 ${BUILTIN_DOC_REL} 不一致（请运行 node src/jenny.ts builtin-sync）`);
    }
    const extracted = extractSegments(actualJni, relPath);
    for (const fd of extracted.diagnostics) {
      problems.push(`${relPath}:${fd.line} 围栏错误：${fd.message}`);
    }
    const mods: ModuleFile[] = [];
    for (const seg of extracted.segments) {
      const lexed = lex(seg.code, relPath);
      for (const ld of lexed.diagnostics) {
        problems.push(`${relPath}:${ld.span.startLine + seg.lineOffset - 1} 词法错误：${ld.message}`);
      }
      const parsed = parseTokens(lexed.tokens, relPath, { allowBuiltinAttr: true });
      for (const pd of parsed.diagnostics) {
        problems.push(`${relPath}:${pd.span.startLine + seg.lineOffset - 1} 语法错误：${pd.message}`);
      }
      mods.push(parsed.file);
    }
    parsedModules.set(relPath, mods);
  }

  if (problems.length === 0) {
    verifyJniAstAgainstRegistry(parsedModules, reg, problems);
  }

  return {
    problems,
    typeCount: reg.types.filter((t) => t.stage === 1).length,
    errorCount: reg.errors.filter((e) => e.stage === 1).length,
    constCount: reg.consts.length,
    methodCount: reg.methods.length,
  };
}
