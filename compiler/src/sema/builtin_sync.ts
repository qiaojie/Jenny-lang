// ============================================================================
// sema/builtin_sync —— 内建类型、错误、常量与方法单一真值源同步器（S1.4c-1 / P-14 v5）
//
// 唯一真值源：docs/design/specs/next/10_builtins_registry.md
// 双路生成物：
//   1. library/builtin/{marker,scalars,string,vec,slots}.jni（展示型蓝图）
//   2. compiler/src/sema/builtins.gen.ts（编译器静态检验表）
//
// 子命令：
//   node src/jenny.ts builtin-sync
//   node src/jenny.ts builtin-check
// ============================================================================

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { extractSegments } from "../frontend/fence_extractor.ts";
import { lex } from "../frontend/lexer.ts";
import { parseTokens } from "../frontend/rd_parser.ts";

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
  readonly desc: string;
  readonly specRef: string;
}

export interface BuiltinConstEntry {
  readonly host: string;
  readonly name: string;
  readonly ty: string;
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

const SIGNED_INTS = ["i8", "i16", "i32", "i64", "isize"] as const;
const UNSIGNED_INTS = ["u8", "u16", "u32", "u64", "usize"] as const;
const ALL_INTS = [...SIGNED_INTS, ...UNSIGNED_INTS] as const;
const FLOATS = ["f32", "f64"] as const;
const NUMERIC_AND_CHAR = [...ALL_INTS, ...FLOATS, "char"] as const;
const ALL_SCALARS = [...ALL_INTS, ...FLOATS, "bool", "char"] as const;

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

function expandConstHosts(rawHost: string): { hosts: readonly string[]; placeholder: string | null } {
  if (rawHost.startsWith("有符号整数")) return { hosts: SIGNED_INTS, placeholder: "I" };
  if (rawHost.startsWith("无符号整数")) return { hosts: UNSIGNED_INTS, placeholder: "U" };
  if (rawHost.startsWith("浮点数")) return { hosts: FLOATS, placeholder: "F" };
  const clean = stripBackticks(rawHost);
  return { hosts: [clean], placeholder: null };
}

function expandMethodHosts(rawHost: string): {
  hosts: readonly string[];
  placeholder: string | null;
  skipMethodMap: boolean;
} {
  if (rawHost.startsWith("全体 14 标量")) {
    return { hosts: ALL_SCALARS, placeholder: "S", skipMethodMap: false };
  }
  if (rawHost.startsWith("数值/字符标量")) {
    return { hosts: NUMERIC_AND_CHAR, placeholder: "S", skipMethodMap: false };
  }
  if (rawHost.startsWith("10 个整数标量")) {
    return { hosts: ALL_INTS, placeholder: "I", skipMethodMap: false };
  }
  if (rawHost.startsWith("2 个浮点标量")) {
    return { hosts: FLOATS, placeholder: "F", skipMethodMap: false };
  }
  if (rawHost.startsWith("定宽整数")) {
    const names = [...rawHost.matchAll(/`([a-z0-9]+)`/g)].map((m) => m[1]);
    return { hosts: names, placeholder: "Self", skipMethodMap: false };
  }
  if (rawHost.includes("全体具名") && rawHost.includes("error")) {
    return { hosts: ["<error>"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("parent") && rawHost.includes("error")) {
    return { hosts: ["<error_parent>"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("dyn Trait")) {
    return { hosts: ["dyn"], placeholder: null, skipMethodMap: false };
  }
  if (rawHost.includes("内建类型查询算符")) {
    return { hosts: ["<type_query>"], placeholder: null, skipMethodMap: true };
  }
  if (rawHost.includes("*(trait)*")) {
    const m = rawHost.match(/`([A-Za-z0-9_]+)`/);
    return { hosts: m ? [m[1]] : [stripBackticks(rawHost)], placeholder: null, skipMethodMap: false };
  }
  const names = [...rawHost.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/<.*>$/, ""));
  if (names.length > 0) {
    return { hosts: names, placeholder: null, skipMethodMap: false };
  }
  return { hosts: [stripBackticks(rawHost).replace(/<.*>$/, "")], placeholder: null, skipMethodMap: false };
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
    if (ty === "Self" && host !== "Eq" && host !== "Ord" && host !== "Hash") ty = host;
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
  let clean = stripBackticks(stripBold(raw));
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
  if (retOk === "Self" && host !== "Eq" && host !== "Ord" && host !== "Hash") {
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
    const { hosts, placeholder } = expandConstHosts(hostGroup);
    const name = stripBackticks(r[1]);
    const status = r[2];
    const stageText = r[3];
    const stage = detectStage(stageText);
    const jniFile = stripBackticks(r[4]);
    const rawType = stripBackticks(r[5]);
    const desc = r[6];
    const specRef = r[7];
    constRows.push({
      hostGroup,
      hosts,
      name,
      status,
      stageText,
      stage,
      jniFile,
      rawType,
      desc,
      specRef,
    });
    if (stage === 1) {
      for (const h of hosts) {
        const ty = placeholder !== null && rawType === placeholder ? h : rawType;
        consts.push({ host: h, name, ty, jniFile, desc, specRef });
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
    if (r.length < 11) {
      violations.push(`BUILTIN_METHODS 列数不足 11：${r.join(" | ")}`);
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
    const rawContracts = r[9];
    const contracts = parseContractsCell(rawContracts);
    const specRef = r[10];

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
      rawContracts,
      contracts,
      specRef,
    });

    if (stage === 1) {
      const { hosts, placeholder, skipMethodMap } = expandMethodHosts(rawHost);
      const { typeParams, bounds } = parseTypeParamsCell(rawTypeParams);
      if (!skipMethodMap) {
        for (const h of hosts) {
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
            });
          }
        }
      }
    }
  }

  return { types, errors, constRows, consts, methodRows, methods, violations };
}

export function generateBuiltinsTs(reg: ParsedBuiltinRegistry): string {
  const stage1Types = reg.types.filter((t) => t.stage === 1);
  const stage1Errors = reg.errors.filter((e) => e.stage === 1);

  const preludeNames: string[] = [];
  const nominalBuiltinTypes: string[] = [];
  const autoMarkerTraits: string[] = [];
  const builtinTraits: string[] = [];
  const opaqueBuiltinStructs: string[] = [];

  for (const t of stage1Types) {
    for (const rawN of t.names) {
      const base = rawN.replace(/<.*>$/, "");
      if (
        t.kind === "opaque_struct" ||
        t.kind === "builtin_struct" ||
        t.kind === "builtin_enum" ||
        t.kind === "marker_trait" ||
        t.kind === "builtin_trait" ||
        t.kind === "error_root" ||
        t.kind === "builtin_error"
      ) {
        if (!preludeNames.includes(base)) preludeNames.push(base);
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
  for (const c of reg.consts) {
    constMap[`${c.host}.${c.name}`] = c.ty;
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
        jniFile: c.jniFile,
        specRef: c.specRef,
      })),
      null,
      2,
    )};`,
    "",
    `export const BUILTIN_CONST_MAP: Readonly<Record<string, string>> = ${JSON.stringify(constMap, null, 2)};`,
    "",
    `export const BUILTIN_METHODS_RAW: readonly GenBuiltinMethod[] = ${JSON.stringify(reg.methods, null, 2)};`,
    "",
    `export const PRELUDE_BUILTIN_NAMES: ReadonlySet<string> = new Set(${JSON.stringify(preludeNames)});`,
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
    out.push(`${indent}/// [builtin] ret_view: ${m.retView}`);
  }
  const paramStrs: string[] = [];
  if (!m.isAssocFn) {
    paramStrs.push(m.recvMode ? `${m.recvMode} self` : "self");
  }
  for (const p of m.params) {
    paramStrs.push(`${p.mode ? `${p.mode} ` : ""}${p.name}: ${p.ty}`);
  }
  const retStr =
    m.retOk === "void" && m.retErr === null
      ? ""
      : m.retErr !== null
        ? ` -> ${m.retOk} ! ${m.retErr}`
        : ` -> ${m.retOk}`;
  out.push(`${indent}pub fn ${m.name}(${paramStrs.join(", ")})${retStr}`);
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
    lines.push("| 宿主原语类型 | 关联常量名 | 常量类型 | 值与语义说明 | 规范出处 |");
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
    const lines = [
      ...header("Marker Traits, Core Comparison Contracts & Built-in Errors (`marker.jni`)", "`core/01 §8`, `core/04 §1`, `next/01 §1`"),
      ...renderSummaryTables("marker.jni", reg),
      "## 3. 名义内建特征、枚举与错误蓝图声明",
      "",
      "```jenny_decl",
      "/// [builtin] kind: marker_trait | compiler auto-derived; manual user impl forbidden (E0513)",
      "pub trait TrivialCopy {}",
      "",
      "/// [builtin] kind: marker_trait | compiler auto-derived; manual user impl forbidden (E0513)",
      "pub trait SharedValue {}",
      "",
      "/// [builtin] kind: marker_trait | compiler auto-derived; manual user impl forbidden (E0513)",
      "pub trait Send {}",
      "",
      "/// [builtin] kind: marker_trait | compiler auto-derived; manual user impl forbidden (E0513)",
      "pub trait Sync {}",
      "",
      "/// [builtin] kind: builtin_enum | ownership: TrivialCopy | layout: 1B",
      "pub enum Ordering {",
      "  Less,",
      "  Equal,",
      "  Greater,",
      "}",
      "",
      "/// [builtin] kind: builtin_trait | pure value types auto-synthesize == / !=",
      "pub trait Eq {",
      "  fn eq(self, other: Self) -> bool",
      "}",
      "",
      "/// [builtin] kind: builtin_trait | total ordering contract",
      "pub trait Ord {",
      "  fn cmp(self, other: Self) -> Ordering",
      "}",
      "",
      "/// [builtin] kind: builtin_trait | pure value types auto-synthesize .hash()",
      "pub trait Hash {",
      "  fn hash(self) -> u64",
      "}",
      "",
      "/// [builtin] kind: builtin_error | typeKey: \"builtin.BoundsError\" | ownership: TrivialCopy",
      "pub error BoundsError {",
      "  OutOfBounds = \"index or slice range out of bounds\",",
      "}",
      "",
      "/// [builtin] kind: builtin_error | typeKey: \"builtin.CastError\" | ownership: TrivialCopy",
      "pub error CastError {",
      "  OutOfRange = \"numeric or char conversion out of target range\",",
      "}",
      "",
      "/// [builtin] kind: error_root | ownership: UniqueMove & NeedsDrop | layout: 2P (16B @ 64-bit)",
      "/// [builtin] constraints: forbid_literal_construct (E0315), forbid_user_inherent_impl (E0513)",
      "pub struct AnyError {}",
      "",
      "impl AnyError {",
      ...reg.methods
        .filter((m) => m.host === "AnyError")
        .flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "```",
      "",
    ];
    files.set("marker.jni", lines.join("\n"));
  }

  // 2. scalars.jni
  {
    const rangeMethods = reg.methods.filter((m) => m.host === "Range");
    const rangeIncMethods = reg.methods.filter((m) => m.host === "RangeInclusive");
    const lines = [
      ...header("Scalars, Slices, Arrays, Optionals, Tuples & Ranges (`scalars.jni`)", "`core/01 §1–§8`, `surface/03 §1–§2`"),
      ...renderSummaryTables("scalars.jni", reg),
      "## 4. 区间结构体名义蓝图声明 (`Range<T>` / `RangeInclusive<T>`)",
      "",
      "```jenny_decl",
      "/// [builtin] kind: builtin_struct | ownership: Structural(T) | layout: { start: T, end: T }",
      "/// [builtin] constraints: endpoints require T: Ord (E0515), forbid_user_inherent_impl (E0513)",
      "pub struct Range<T> {",
      "  pub start: T,",
      "  pub end: T,",
      "}",
      "",
      "impl<T: Ord> Range<T> {",
      ...rangeMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "",
      "/// [builtin] kind: builtin_struct | ownership: Structural(T) | layout: { start: T, end: T }",
      "/// [builtin] constraints: endpoints require T: Ord (E0515), forbid_user_inherent_impl (E0513)",
      "pub struct RangeInclusive<T> {",
      "  pub start: T,",
      "  pub end: T,",
      "}",
      "",
      "impl<T: Ord> RangeInclusive<T> {",
      ...rangeIncMethods.flatMap((m) => renderMethodDeclLines(m)),
      "}",
      "```",
      "",
    ];
    files.set("scalars.jni", lines.join("\n"));
  }

  // 3. string.jni
  {
    const stringMethods = reg.methods.filter((m) => m.host === "String");
    const lines = [
      ...header("UTF-8 Strings, String Slices & Interned Literals (`string.jni`)", "`core/01 §3`, `surface/03 §4`"),
      ...renderSummaryTables("string.jni", reg),
      "## 3. `StrError` 与 `String` 名义蓝图声明",
      "",
      "```jenny_decl",
      "/// [builtin] kind: builtin_error | typeKey: \"builtin.StrError\" | ownership: TrivialCopy",
      "pub error StrError {",
      "  InvalidUtf8Boundary = \"byte range does not land on UTF-8 char boundary\",",
      "  OutOfBounds = \"byte slice range out of bounds\",",
      "  DynamicLiteralPoolDisabled = \"dynamic literal pool is not enabled\",",
      "}",
      "",
      "/// [builtin] kind: opaque_struct | ownership: SharedValue & NeedsDrop | layout: 2P (16B @ 64-bit)",
      "/// [builtin] constraints: forbid_literal_construct (E0315), forbid_user_inherent_impl (E0513)",
      "pub struct String {}",
      "",
      "impl String {",
      ...stringMethods.flatMap((m) => renderMethodDeclLines(m)),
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
      "/// [builtin] kind: opaque_struct | ownership: UniqueMove & NeedsDrop | layout: 3P (24B @ 64-bit)",
      "/// [builtin] constraints: forbid_literal_construct (E0315), forbid_user_inherent_impl (E0513)",
      "pub struct Vec<T> {}",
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
      "/// [builtin] kind: builtin_enum | ownership: Structural(T)",
      "/// [builtin] constraints: forbid_user_inherent_impl (E0513)",
      "pub enum SlotPut<T> {",
      "  Placed(i64),",
      "  Full(T),",
      "}",
      "",
      "/// [builtin] kind: opaque_struct | ownership: UniqueMove & NeedsDrop | layout: 3P (24B @ 64-bit)",
      "/// [builtin] constraints: forbid_literal_construct (E0315), forbid_user_inherent_impl (E0513)",
      "pub struct SlotBuf<T> {}",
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

  // 2. Check library/builtin/*.jni byte-for-byte + parse check
  const jniMap = generateBuiltinJniFiles(reg);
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
    // Parse all jenny_decl fences in the generated .jni file
    const extracted = extractSegments(actualJni, relPath);
    for (const fd of extracted.diagnostics) {
      problems.push(`${relPath}:${fd.line} 围栏错误：${fd.message}`);
    }
    for (const seg of extracted.segments) {
      const lexed = lex(seg.code, relPath);
      for (const ld of lexed.diagnostics) {
        problems.push(`${relPath}:${ld.span.startLine + seg.lineOffset - 1} 词法错误：${ld.message}`);
      }
      const parsed = parseTokens(lexed.tokens, relPath);
      for (const pd of parsed.diagnostics) {
        problems.push(`${relPath}:${pd.span.startLine + seg.lineOffset - 1} 语法错误：${pd.message}`);
      }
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
