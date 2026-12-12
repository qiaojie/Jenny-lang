// ============================================================================
// sema/builtins —— 内建类型、常量与方法签名查询表（P-31 1A 起由 library/builtin/*.jni 驱动）
// 真值源：library/builtin/{marker,scalars,string,vec,slots,domains}.jni
// 生成命令：node src/jenny.ts builtin-sync
// ============================================================================

import type { CoreType, FnSig, ParamMode } from "../core/types.ts";
import {
  AUTO_MARKER_TRAITS,
  BUILTIN_CONST_EXPR_MAP,
  BUILTIN_CONST_MAP,
  BUILTIN_CONSTS,
  BUILTIN_ERRORS,
  BUILTIN_ERRORS_ALL,
  BUILTIN_METHODS_RAW,
  BUILTIN_TARGET_ALIASES,
  BUILTIN_TRAITS,
  BUILTIN_TYPE_SET_ALIASES,
  BUILTIN_TYPES,
  FAULT_CODE_NAME_MAP,
  FAULT_CODE_VARIANTS,
  INTERNAL_BUILTIN_TYPES,
  NOMINAL_BUILTIN_TYPES,
  OPAQUE_BUILTIN_STRUCTS,
  PRELUDE_BUILTIN_NAMES,
} from "./builtins.gen.ts";

export {
  AUTO_MARKER_TRAITS,
  BUILTIN_CONST_EXPR_MAP,
  BUILTIN_CONST_MAP,
  BUILTIN_CONSTS,
  BUILTIN_ERRORS,
  BUILTIN_ERRORS_ALL,
  BUILTIN_METHODS_RAW,
  BUILTIN_TARGET_ALIASES,
  BUILTIN_TRAITS,
  BUILTIN_TYPE_SET_ALIASES,
  BUILTIN_TYPES,
  FAULT_CODE_NAME_MAP,
  FAULT_CODE_VARIANTS,
  INTERNAL_BUILTIN_TYPES,
  NOMINAL_BUILTIN_TYPES,
  OPAQUE_BUILTIN_STRUCTS,
  PRELUDE_BUILTIN_NAMES,
};

/**
 * 阶段 2 登记、随切片放开的内建错误（next/10 表 2）。`builtin-sync` 只把阶段 1 条目导出为默认可见集；
 * 放开某个阶段 2 条目时在这里登记一次（S2.2-1，2026-11-12：`HandleError`），所有消费者（名字解析、变体索引、核心类型模型）取 `BUILTIN_ERRORS_ACTIVE`，
 * 不各写一份名单。条目内容仍来自生成物 `BUILTIN_ERRORS_ALL`（单一真值源是 next/10）
 */
export const STAGE2_OPENED_ERRORS: ReadonlySet<string> = new Set(["HandleError", "ArenaError"]);
export const BUILTIN_ERRORS_ACTIVE: typeof BUILTIN_ERRORS_ALL = [
  ...BUILTIN_ERRORS_ALL.filter((e) => e.stage === 1),
  ...BUILTIN_ERRORS_ALL.filter((e) => e.stage !== 1 && STAGE2_OPENED_ERRORS.has(e.name)),
];

export interface BuiltinSig {
  readonly sig: FnSig;
  /** 错误通道名（如 "BoundsError" / "StrError" / "CastError"），无错误通道为 null */
  readonly err: string | null;
  /** 返回视图源："selfIn"=接收者带入视图源 / "selfPlace"=接收者自身位置 / "static"=静态池；非视图返回为 null */
  readonly retView: "selfIn" | "selfPlace" | "static" | null;
  /** 泛型类型形参的 Trait 约束（如 { T: ["Ord"] }） */
  readonly typeParamBounds: Readonly<Record<string, readonly string[]>>;
  readonly doc: string; // 规范出处
  /** P-23：内建 `iter fn`（`next/10` 表 4 `形态` = `iter`）——调用不是值，仅供 for 迭代源/`|>` 流源 */
  readonly isIter: boolean;
}

/** 顶层逗号切分（`(`/`<`/`[` 配对内的逗号不切断）——`Vec<(isize, T)>` 的实参位 */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "<" || ch === "[") depth++;
    else if (ch === ")" || ch === ">" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== "") out.push(cur);
  return out;
}

/** `s` 是否整体被一对外层括号包裹（首 `(` 恰与尾 `)` 配对） */
function wrappedInParens(s: string): boolean {
  if (!s.startsWith("(") || !s.endsWith(")")) return false;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (depth === 0) return i === s.length - 1;
  }
  return false;
}

function parseRawInnerCoreTypeStr(rawInner: string, assocUnknownT: boolean): CoreType {
  const inner = rawInner.trim();
  if (inner === "void") return { kind: "name", name: "void", args: [] };
  return parseCoreTypeStr(inner, assocUnknownT) ?? { kind: "unknown" };
}

function parseCoreTypeStr(raw: string, assocUnknownT = false): CoreType | null {
  const s = raw.trim();
  if (s === "void" || s === "") return null;
  if (s.startsWith("raw(mut)? ")) {
    const inner = parseRawInnerCoreTypeStr(s.slice("raw(mut)? ".length), assocUnknownT);
    return { kind: "nullable", inner: { kind: "name", name: "<raw_mut>", args: [inner] } };
  }
  if (s.startsWith("raw? ")) {
    const inner = parseRawInnerCoreTypeStr(s.slice("raw? ".length), assocUnknownT);
    return { kind: "nullable", inner: { kind: "name", name: "<raw>", args: [inner] } };
  }
  if (s.startsWith("raw(mut) ")) {
    const inner = parseRawInnerCoreTypeStr(s.slice("raw(mut) ".length), assocUnknownT);
    return { kind: "name", name: "<raw_mut>", args: [inner] };
  }
  if (s.startsWith("raw ")) {
    const inner = parseRawInnerCoreTypeStr(s.slice("raw ".length), assocUnknownT);
    return { kind: "name", name: "<raw>", args: [inner] };
  }
  if (s.startsWith("mut []? ")) {
    const elem = parseCoreTypeStr(s.slice("mut []? ".length), assocUnknownT);
    return { kind: "nullable", inner: { kind: "slice", mutable: true, elem: elem ?? { kind: "unknown" } } };
  }
  if (s.startsWith("[]? ")) {
    const elem = parseCoreTypeStr(s.slice("[]? ".length), assocUnknownT);
    return { kind: "nullable", inner: { kind: "slice", elem: elem ?? { kind: "unknown" } } };
  }
  if (s.endsWith("?")) {
    const inner = parseCoreTypeStr(s.slice(0, -1), assocUnknownT);
    return { kind: "nullable", inner: inner ?? { kind: "unknown" } };
  }
  if (s.startsWith("mut []")) {
    const elem = parseCoreTypeStr(s.slice("mut []".length), assocUnknownT);
    return { kind: "slice", mutable: true, elem: elem ?? { kind: "unknown" } };
  }
  if (s.startsWith("[]")) {
    const elem = parseCoreTypeStr(s.slice(2), assocUnknownT);
    return { kind: "slice", elem: elem ?? { kind: "unknown" } };
  }
  const arrMatch = s.match(/^\[(\d+)\](.+)$/);
  if (arrMatch) {
    const elem = parseCoreTypeStr(arrMatch[2], assocUnknownT);
    return { kind: "array", elem: elem ?? { kind: "unknown" }, len: arrMatch[1] };
  }
  if (wrappedInParens(s)) {
    // `(A, B, …)` 元组；`(T)` 分组括号
    const inner = s.slice(1, -1);
    const parts = splitTopLevel(inner);
    if (parts.length >= 2) {
      return {
        kind: "tuple",
        items: parts.map((p) => parseCoreTypeStr(p, assocUnknownT) ?? { kind: "unknown" as const }),
      };
    }
    return parseCoreTypeStr(inner, assocUnknownT);
  }
  const genMatch = s.match(/^([A-Za-z0-9_]+)<(.+)>$/);
  if (genMatch) {
    const base = genMatch[1];
    const args = splitTopLevel(genMatch[2] ?? "")
      .map((a) => parseCoreTypeStr(a.trim(), assocUnknownT) ?? { kind: "unknown" as const });
    return { kind: "name", name: base, args };
  }
  if (assocUnknownT && (s === "T" || s === "N")) {
    return { kind: "unknown" };
  }
  return { kind: "name", name: s, args: [] };
}

function receiverCoreType(host: string, typeParams: readonly string[]): CoreType {
  if (host === "mut []T") return { kind: "slice", mutable: true, elem: { kind: "name", name: "T", args: [] } };
  if (host === "[]T") return { kind: "slice", elem: { kind: "name", name: "T", args: [] } };
  if (host === "[N]T") return { kind: "array", elem: { kind: "name", name: "T", args: [] } };
  if (host === "T?") return { kind: "nullable", inner: { kind: "name", name: "T", args: [] } };
  if (typeParams.length > 0 && (host === "Vec" || host === "SlotBuf" || host === "InlineBuf" || host === "Range" || host === "RangeInclusive")) {
    return {
      kind: "name",
      name: host,
      args: typeParams.map((tp) => ({ kind: "name" as const, name: tp, args: [] })),
    };
  }
  return { kind: "name", name: host, args: [] };
}

const methodEntries: [string, BuiltinSig][] = [];
const funcEntries: [string, BuiltinSig][] = [];

for (const m of BUILTIN_METHODS_RAW) {
  const effectiveTypeParams = m.typeParams.filter((tp) => !tp.startsWith("const "));
  if (!m.isAssocFn) {
    const recvTy = receiverCoreType(m.host, effectiveTypeParams);
    const params = [
      { name: "self", isSelf: true, mode: (m.recvMode ?? null) as ParamMode, ty: recvTy },
      ...m.params.map((p) => ({
        name: p.name,
        isSelf: false,
        mode: (p.mode ?? null) as ParamMode,
        ty: parseCoreTypeStr(p.ty) ?? { kind: "unknown" as const },
      })),
    ];
    const ret = parseCoreTypeStr(m.retOk);
    methodEntries.push([
      `${m.host}.${m.name}`,
      {
        sig: { typeParams: effectiveTypeParams, params, ret },
        err: m.retErr,
        retView: m.retView,
        typeParamBounds: m.typeParamBounds,
        doc: m.specRef,
        isIter: m.isIter,
      },
    ]);
  } else {
    const assocUnknownT = effectiveTypeParams.includes("T");
    const params = m.params.map((p) => ({
      name: p.name,
      isSelf: false,
      mode: (p.mode ?? null) as ParamMode,
      ty: parseCoreTypeStr(p.ty, assocUnknownT) ?? { kind: "unknown" as const },
    }));
    const ret = parseCoreTypeStr(m.retOk, assocUnknownT);
    funcEntries.push([
      `${m.host}.${m.name}`,
      {
        sig: { typeParams: assocUnknownT ? [] : effectiveTypeParams, params, ret },
        err: m.retErr,
        retView: m.retView,
        typeParamBounds: m.typeParamBounds,
        doc: m.specRef,
        isIter: m.isIter,
      },
    ]);
  }
}

export const BUILTIN_METHODS: ReadonlyMap<string, BuiltinSig> = new Map(methodEntries);

/** 关联函数 `Type.method(...)`（无接收者） */
export const BUILTIN_FUNCS: ReadonlyMap<string, BuiltinSig> = new Map(funcEntries);
