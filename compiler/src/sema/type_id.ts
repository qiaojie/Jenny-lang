// ============================================================================
// type_id —— 编译期类型查询（sizeof / alignof / typeid）与 CanonicalTypeKey 计算
// 规范依据：docs/design/specs/reference/03_traits_and_generics.md §2.2、§3.2、§4.1
// ============================================================================

import { declKeyOfDecl, nomName, unameOfKey } from "./type_names.ts";
import {
  lastTypeArgs,
  moduleKeyOf,
  type ConstDecl,
  type EnumDecl,
  type ErrorDecl,
  type Expr,
  type FieldDecl,
  type ImplDecl,
  type ModuleFile,
  type StructDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
} from "../core/ast.ts";
import { posix } from "node:path";
import type { SourceSpan } from "../frontend/span.ts";
import { BUILTIN_CONST_MAP } from "./builtins.ts";
import { FAULT_CODE_VARIANTS } from "./builtins.gen.ts";
import {
  expandAliasWithMap,
  intLitValue,
  isAbstractAssocProj,
  isConcreteAssocProj,
  resolveImplTargetType,
  substTypeParamsStatic,
  type ProjTraitLookup,
} from "./type_subst.ts";

const FIXED_SCALAR_LAYOUT: Readonly<Record<string, { size: number; align: number }>> = {
  bool: { size: 1, align: 1 },
  i8: { size: 1, align: 1 },
  u8: { size: 1, align: 1 },
  i16: { size: 2, align: 2 },
  u16: { size: 2, align: 2 },
  f16: { size: 2, align: 2 },
  i32: { size: 4, align: 4 },
  u32: { size: 4, align: 4 },
  f32: { size: 4, align: 4 },
  char: { size: 4, align: 4 },
  i64: { size: 8, align: 8 },
  u64: { size: 8, align: 8 },
  f64: { size: 8, align: 8 },
  i128: { size: 16, align: 16 },
  u128: { size: 16, align: 16 },
};

const BUILTIN_ERROR_NAMES = new Set<string>([
  "BoundsError",
  "CastError",
  "StrError",
  "ArenaError",
  "HandleError",
]);

const BUILTIN_TYPE_NAMES = new Set<string>([
  ...Object.keys(FIXED_SCALAR_LAYOUT),
  "isize",
  "usize",
  "str",
  "literal",
  "String",
  "AnyError",
  "void",
  "never",
  "Ordering",
  "FaultCode",
  "Vec",
  "SlotBuf",
  "SlotPut",
  "Range",
  "RangeInclusive",
  "BumpArena",
  "FiberLocal",
  "ThreadLocal",
  ...BUILTIN_ERROR_NAMES,
]);

/** 台账 D217：常量泛型实参或定长数组长度无法在编译期求值时失败关闭，不再给共享兜底键 */
export class UnresolvedConstArgError extends Error {}

export interface TypeQueryContext {
  /** 本次构建入口模块所属的包（`PkgId`）：`typeid<T>()` 散列输入里的本地路径包标识按它归一成相对路径（用户 2026-11-11 裁定选项 B），不把本机绝对路径放进散列 */
  readonly pkgRootId?: string;
  /** 当前模块限定前缀（单文件模式为 `"<main>"`，包模式为 `"<pkg_id>::<mod_path>"`） */
  readonly pkgModPrefix?: string;
  /** 目标平台指针字节宽度（默认 8 = 64 位；4 = 32 位，驱动 isize/usize 与指针类布局） */
  readonly targetPtrBytes?: 4 | 8;
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl>;
  readonly errors: ReadonlyMap<string, ErrorDecl>;
  /** 可选：关联类型投影与透明类型别名归一化 */
  readonly resolveType?: (t: TypeExpr) => TypeExpr;
  /** 可选：通用编译期整型常量求值器（CTFE） */
  readonly evalConstInt?: (e: Expr) => number | null;
  /** 可选：泛型结构体/枚举字段代换关联投影时的归属 trait 查找器 */
  readonly projTraitLookup?: ProjTraitLookup;
  /** TEMP(T20)：仅后端显式置 true，允许聚合字段内的栈 dyn 视图按 2P 胖指针布局（默认 false 保 verify 零变化，待 D413 裁定后退役） */
  readonly allowStackDynInAggregate?: boolean;
}

/** 标准 32 位 FNV-1a（offset_basis = 0x811c9dc5, prime = 0x01000193） */
export function fnv1a32(s: string): bigint {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return BigInt(h);
}

/**
 * 64 位复合 FNV-1a 类型指纹（next/01 §2.2）：
 * `type_id = (fnv1a32(PkgModKey) << 32) | fnv1a32(CanonicalTypeKey)`（无符号 u64）
 */
export function computeTypeId64(pkgModKey: string, canonicalKey: string): bigint {
  return BigInt.asUintN(64, (fnv1a32(pkgModKey) << 32n) | fnv1a32(canonicalKey));
}

export function alignUp(offset: number, align: number): number {
  if (align <= 1) return offset;
  return Math.ceil(offset / align) * align;
}

/** 求值定长数组长度表达式（整数字面量或编译期 `sizeof<U>()` / `alignof<U>()`） */
export function evalArrayLen(
  t: Extract<TypeExpr, { kind: "TypeArray" }>,
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): number | null {
  if (t.lenExpr !== undefined) {
    return evalConstTypeQuery(t.lenExpr, ctx, typeParams, seen);
  }
  const n = Number(t.len.replaceAll("_", ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function evalConstTypeQuery(
  e: Expr,
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): number | null {
  if (ctx.evalConstInt !== undefined) {
    const v = ctx.evalConstInt(e);
    if (v !== null) return v >= 0 ? v : null;
  }
  const evalSigned = (expr: Expr): number | null => {
    if (ctx.evalConstInt !== undefined) {
      const v = ctx.evalConstInt(expr);
      if (v !== null) return v;
    }
    if (expr.kind === "LiteralExpr" && expr.litKind === "int") {
      const n = Number(expr.value.replaceAll("_", ""));
      return Number.isFinite(n) ? n : null;
    }
    if (expr.kind === "UnaryExpr" && expr.op === "-") {
      const v = evalSigned(expr.operand);
      return v !== null ? -v : null;
    }
    if (expr.kind === "BinaryExpr") {
      const l = evalSigned(expr.left);
      const r = evalSigned(expr.right);
      if (l === null || r === null) return null;
      switch (expr.op) {
        case "+": return l + r;
        case "-": return l - r;
        case "*": return l * r;
        case "/": return r !== 0 ? Math.trunc(l / r) : null;
        case "%": return r !== 0 ? Math.trunc(l % r) : null;
        default: return null;
      }
    }
    if (expr.kind === "TypeQueryExpr" && (expr.op === "sizeof" || expr.op === "alignof")) {
      const layout = evalLayout(expr.targetType, ctx, typeParams, seen);
      if (layout === null) return null;
      return expr.op === "sizeof" ? layout.size : layout.align;
    }
    return null;
  };
  const res = evalSigned(e);
  return res !== null && res >= 0 ? res : null;
}

/** 算子 1：`scalar(N)` —— 12 个定宽标量原语与 `isize`/`usize` 平台透明别名 */
function evalScalarLayout(declName: string, P: number): { size: number; align: number } | null {
  if (declName === "isize") return FIXED_SCALAR_LAYOUT[P === 4 ? "i32" : "i64"]!;
  if (declName === "usize") return FIXED_SCALAR_LAYOUT[P === 4 ? "u32" : "u64"]!;
  return FIXED_SCALAR_LAYOUT[declName] ?? null;
}

/** 算子 2：`fields` —— 标准 C/Rust 结构体/元组顺序对齐累加 */
function evalFieldsLayout(fields: readonly { size: number; align: number }[]): { size: number; align: number } {
  if (fields.length === 0) return { size: 0, align: 1 };
  let offset = 0;
  let maxAlign = 1;
  for (const f of fields) {
    offset = alignUp(offset, f.align) + f.size;
    if (f.align > maxAlign) maxAlign = f.align;
  }
  return { size: alignUp(offset, maxAlign), align: maxAlign };
}

/** 字段排序键（P-01 §3.1，2026-11-02 裁定）：对齐降序 → 直接强 gc 指针相邻 → 声明序。返回排序后的原下标。 */
export function fieldOrder(fields: readonly { align: number; gc?: boolean }[]): number[] {
  return fields
    .map((_, i) => i)
    .sort((x, y) => {
      const a = fields[x]!;
      const b = fields[y]!;
      if (a.align !== b.align) return b.align - a.align;
      const ga = a.gc === true ? 0 : 1;
      const gb = b.gc === true ? 0 : 1;
      return ga !== gb ? ga - gb : x - y;
    });
}

/** 直接强 gc 指针：`gc T` / `gc? T`（不含 `gc(weak)`、胖指针 `gc fn` / `gc dyn`、内联或容器内的 gc）。 */
export function isDirectGcPtr(raw: TypeExpr, ctx: TypeQueryContext): boolean {
  const t0 = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  const t = t0.kind === "TypeNullable" ? (ctx.resolveType !== undefined ? ctx.resolveType(t0.inner) : t0.inner) : t0;
  if (t.kind !== "TypeRef" || t.ctor !== "gc" || t.params.includes("weak")) return false;
  const inner = ctx.resolveType !== undefined ? ctx.resolveType(t.inner) : t.inner;
  return inner.kind !== "TypeFn" && inner.kind !== "TypeDyn";
}

export function hasReprC(st: { readonly attrs?: readonly { readonly name: string; readonly args: readonly { readonly text: string }[] }[] }): boolean {
  return (st.attrs ?? []).some((a) => a.name === "repr" && a.args.some((x) => x.text === "C"));
}

/** 算子 3：`array(T, N)` —— 定长数组布局 */
function evalArrayLayout(elem: { size: number; align: number }, n: number): { size: number; align: number } {
  return { size: n * elem.size, align: elem.align };
}

/** 可空空位优化策略（规范-R02 §6、P-01 §3.2） */
export type NicheKind =
  | "ptr_null"
  | "fat_ptr_null"
  | "vtable_null"
  | "handle_idx_max"
  | "bool_2"
  | "char_0x110000"
  | "enum_tag_n";

export interface NullableLayoutDetail {
  readonly size: number;
  readonly align: number;
  readonly niche: NicheKind | null;
  readonly nicheSentinel?: number;
  readonly valOffset?: number;
}

/** 算子 4 明细：`nullable(T)` —— 四档空位优化（规范-R02 §6 & P-17 §4.4 #4）；唯一公式真值源 */
export function evalNullableLayoutDetail(
  innerResolved: TypeExpr,
  inner: { size: number; align: number },
  ctx: TypeQueryContext,
): NullableLayoutDetail {
  if (innerResolved.kind === "TypeRef") {
    const innerRef = ctx.resolveType !== undefined ? ctx.resolveType(innerResolved.inner) : innerResolved.inner;
    if (innerRef.kind === "TypeDyn") {
      return { size: inner.size, align: inner.align, niche: "vtable_null", nicheSentinel: 0 };
    }
    if (innerResolved.ctor === "handle") {
      return { size: inner.size, align: inner.align, niche: "handle_idx_max", nicheSentinel: 0xffffffff };
    }
    if (innerRef.kind === "TypeFn") {
      return { size: inner.size, align: inner.align, niche: "fat_ptr_null", nicheSentinel: 0 };
    }
    return { size: inner.size, align: inner.align, niche: "ptr_null", nicheSentinel: 0 };
  }
  if (innerResolved.kind === "TypeFn" || innerResolved.kind === "TypeSlice") {
    return { size: inner.size, align: inner.align, niche: "fat_ptr_null", nicheSentinel: 0 };
  }
  if (innerResolved.kind === "TypeName") {
    const declName = nomName(innerResolved);
    if (declName === "bool") {
      return { size: inner.size, align: inner.align, niche: "bool_2", nicheSentinel: 2 };
    }
    if (declName === "char") {
      return { size: inner.size, align: inner.align, niche: "char_0x110000", nicheSentinel: 0x110000 };
    }
    if (declName === "Ordering") {
      return { size: inner.size, align: inner.align, niche: "enum_tag_n", nicheSentinel: 3 };
    }
    if (declName === "FaultCode") {
      return { size: inner.size, align: inner.align, niche: "enum_tag_n", nicheSentinel: FAULT_CODE_VARIANTS.length };
    }
    if (declName === "str" || declName === "String" || declName === "literal") {
      return { size: inner.size, align: inner.align, niche: "fat_ptr_null", nicheSentinel: 0 };
    }
    const en = ctx.enums.get(declName);
    if (en !== undefined) {
      const hasPayload = en.variants.some(
        (v) => (v.tuplePayload?.length ?? 0) > 0 || (v.recordPayload?.length ?? 0) > 0,
      );
      const V = en.variants.length;
      if (!hasPayload && V !== 256 && V !== 65536 && V < 4294967296) {
        return { size: inner.size, align: inner.align, niche: "enum_tag_n", nicheSentinel: V };
      }
    }
  }
  const align = Math.max(1, inner.align);
  const valOffset = alignUp(1, inner.align);
  const size = alignUp(valOffset + inner.size, align);
  return { size, align, niche: null, valOffset };
}

/** 算子 4：`nullable(T)` —— 复用 evalNullableLayoutDetail 单一公式 */
function evalNullableLayout(
  innerResolved: TypeExpr,
  inner: { size: number; align: number },
  ctx: TypeQueryContext,
): { size: number; align: number } {
  const d = evalNullableLayoutDetail(innerResolved, inner, ctx);
  return { size: d.size, align: d.align };
}

export interface ResultLayoutDetail {
  readonly size: number;
  readonly align: number;
  readonly payloadOffset: number;
  readonly payloadSize: number;
  readonly payloadAlign: number;
}

/** 算子 5 明细：`result(T, E)` —— 结果联合布局（sizeof(E) = 16, alignof(E) = 8，P-17 §2.2 & P-01 §4.1） */
export function evalResultLayoutDetail(ok: { size: number; align: number }): ResultLayoutDetail {
  const align = Math.max(ok.align, 8);
  const payloadOffset = alignUp(8, align);
  const payloadSize = Math.max(ok.size, 8);
  const size = alignUp(payloadOffset + payloadSize, align);
  return { size, align, payloadOffset, payloadSize, payloadAlign: align };
}

/** 算子 5：`result(T, E)` —— 复用 evalResultLayoutDetail 单一公式 */
function evalResultLayout(ok: { size: number; align: number }): { size: number; align: number } {
  const d = evalResultLayoutDetail(ok);
  return { size: d.size, align: d.align };
}

export interface FieldLayoutSlot {
  readonly name: string;
  readonly declIndex: number;
  readonly physIndex: number;
  readonly type: TypeExpr;
  readonly size: number;
  readonly align: number;
  readonly offset: number;
  readonly isDirectGc: boolean;
  readonly isZst: boolean;
}

export interface AggregateLayoutDetail {
  readonly size: number;
  readonly align: number;
  readonly reprC: boolean;
  readonly fields: readonly FieldLayoutSlot[];
}

export interface EnumVariantLayoutDetail {
  readonly name: string;
  readonly tagValue: number;
  readonly fields: readonly FieldLayoutSlot[];
  readonly size: number;
  readonly align: number;
}

export interface EnumLayoutDetail {
  readonly size: number;
  readonly align: number;
  readonly tagSize: 1 | 2 | 4;
  readonly tagAlign: 1 | 2 | 4;
  readonly tagCType: "uint8_t" | "uint16_t" | "uint32_t";
  readonly hasPayload: boolean;
  readonly payloadOffset: number;
  readonly maxPayloadSize: number;
  readonly maxPayloadAlign: number;
  readonly variants: readonly EnumVariantLayoutDetail[];
}

function layoutFieldSlots(
  items: readonly { readonly name: string; readonly type: TypeExpr; readonly size: number; readonly align: number; readonly gc: boolean }[],
  reprC: boolean,
): AggregateLayoutDetail {
  if (items.length === 0) return { size: 0, align: 1, reprC, fields: [] };
  const order = reprC ? items.map((_, i) => i) : fieldOrder(items);
  let at = 0;
  let maxAlign = 1;
  const fields: FieldLayoutSlot[] = order.map((declIndex, physIndex) => {
    const it = items[declIndex]!;
    at = alignUp(at, it.align);
    const slot: FieldLayoutSlot = {
      name: it.name,
      declIndex,
      physIndex,
      type: it.type,
      size: it.size,
      align: it.align,
      offset: at,
      isDirectGc: it.gc,
      isZst: it.size === 0,
    };
    at += it.size;
    if (it.align > maxAlign) maxAlign = it.align;
    return slot;
  });
  return { size: alignUp(at, maxAlign), align: maxAlign, reprC, fields };
}

/** 算子 6 唯一核心公式：`enum` 最小无符号判别式位宽（V<=256 -> u8, V<=65536 -> u16, V>65536 -> u32）与联合体偏移/总尺寸（规范-R02 §5 & P-17 §4.4 #6） */
function finishEnumLayout(
  variantCount: number,
  hasPayload: boolean,
  maxPayloadSize: number,
  maxPayloadAlign: number,
): {
  readonly size: number;
  readonly align: number;
  readonly tagSize: 1 | 2 | 4;
  readonly tagAlign: 1 | 2 | 4;
  readonly tagCType: "uint8_t" | "uint16_t" | "uint32_t";
  readonly payloadOffset: number;
} {
  const tagSize: 1 | 2 | 4 = variantCount <= 256 ? 1 : variantCount <= 65536 ? 2 : 4;
  const tagCType: "uint8_t" | "uint16_t" | "uint32_t" = tagSize === 1 ? "uint8_t" : tagSize === 2 ? "uint16_t" : "uint32_t";
  if (!hasPayload) {
    return { size: tagSize, align: tagSize, tagSize, tagAlign: tagSize, tagCType, payloadOffset: tagSize };
  }
  const align = Math.max(tagSize, maxPayloadAlign);
  const payloadOffset = alignUp(tagSize, maxPayloadAlign);
  const size = alignUp(payloadOffset + maxPayloadSize, align);
  return { size, align, tagSize, tagAlign: tagSize, tagCType, payloadOffset };
}

/** 名义实例防环键（evalLayout / evalStructLayoutDetail / evalEnumLayoutDetail 共用同一键） */
function namedInstKey(declName: string, args: readonly TypeExpr[], ctx: TypeQueryContext): string {
  return `${declName}<${args.map((a) => layoutInstKey(a, ctx)).join(",")}>`;
}

/**
 * struct 物理布局明细（唯一重排与偏移真值源，供 evalLayout / evalStructOffsets / lower/layout.ts 共用）。
 */
export function evalStructLayoutDetail(
  declName: string,
  args: readonly TypeExpr[],
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): AggregateLayoutDetail | null {
  const st = ctx.structs.get(declName);
  if (st === undefined) return null;
  const fields = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
  const reprC = hasReprC(st);
  if (fields.length === 0) return { size: 0, align: 1, reprC, fields: [] };
  const instKey = namedInstKey(declName, args, ctx);
  const nextSeen = new Set(seen);
  nextSeen.add(instKey);
  const substOpts = ctx.evalConstInt !== undefined ? { substConstArgs: true } : undefined;
  const items: { name: string; type: TypeExpr; size: number; align: number; gc: boolean }[] = [];
  for (const f of fields) {
    const ft0 = st.typeParams.length > 0 && args.length > 0
      ? substTypeParamsStatic(f.type, st.typeParams, args, ctx.projTraitLookup, substOpts)
      : f.type;
    const ft = ctx.resolveType !== undefined ? ctx.resolveType(ft0) : ft0;
    const fl = evalLayout(ft, ctx, typeParams, nextSeen, true);
    if (fl === null) return null;
    items.push({ name: f.name, type: ft, size: fl.size, align: fl.align, gc: isDirectGcPtr(ft, ctx) });
  }
  return layoutFieldSlots(items, reprC);
}

/**
 * 元组物理布局明细（按规范-R02 §4 结构体默认规则，含直接强 gc 指针第二排序键）。
 */
export function evalTupleLayoutDetail(
  items: readonly TypeExpr[],
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): AggregateLayoutDetail | null {
  const resolved: { name: string; type: TypeExpr; size: number; align: number; gc: boolean }[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    const l = evalLayout(it, ctx, typeParams, seen, true);
    if (l === null) return null;
    resolved.push({ name: `p${i}`, type: it, size: l.size, align: l.align, gc: isDirectGcPtr(it, ctx) });
  }
  return layoutFieldSlots(resolved, false);
}

/**
 * enum 物理布局明细（唯一判别式位宽、各变体载荷重排与联合体偏移真值源，供 evalLayout 与 lower/layout.ts 共用）。
 */
export function evalEnumLayoutDetail(
  declName: string,
  args: readonly TypeExpr[],
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
): EnumLayoutDetail | null {
  const en = ctx.enums.get(declName);
  if (en === undefined) return null;
  const instKey = namedInstKey(declName, args, ctx);
  const nextSeen = new Set(seen);
  nextSeen.add(instKey);
  const substOpts = ctx.evalConstInt !== undefined ? { substConstArgs: true } : undefined;
  const variants: EnumVariantLayoutDetail[] = [];
  let hasPayload = false;
  let maxPayloadSize = 0;
  let maxPayloadAlign = 1;
  for (let vi = 0; vi < en.variants.length; vi++) {
    const v = en.variants[vi]!;
    const rawFields: { name: string; type: TypeExpr }[] = v.tuplePayload !== null
      ? v.tuplePayload.map((pt, idx) => ({ name: `f${idx}`, type: pt }))
      : v.recordPayload !== null
        ? v.recordPayload.map((rf) => ({ name: rf.name, type: rf.type }))
        : [];
    if (rawFields.length === 0) {
      variants.push({ name: v.name, tagValue: vi, fields: [], size: 0, align: 1 });
      continue;
    }
    hasPayload = true;
    const items: { name: string; type: TypeExpr; size: number; align: number; gc: boolean }[] = [];
    for (const rf of rawFields) {
      const ft0 = en.typeParams.length > 0 && args.length > 0
        ? substTypeParamsStatic(rf.type, en.typeParams, args, ctx.projTraitLookup, substOpts)
        : rf.type;
      const ft = ctx.resolveType !== undefined ? ctx.resolveType(ft0) : ft0;
      const pl = evalLayout(ft, ctx, typeParams, nextSeen, true);
      if (pl === null) return null;
      items.push({ name: rf.name, type: ft, size: pl.size, align: pl.align, gc: isDirectGcPtr(ft, ctx) });
    }
    const detail = layoutFieldSlots(items, false);
    if (detail.size > maxPayloadSize) maxPayloadSize = detail.size;
    if (detail.align > maxPayloadAlign) maxPayloadAlign = detail.align;
    variants.push({ name: v.name, tagValue: vi, fields: detail.fields, size: detail.size, align: detail.align });
  }
  const fin = finishEnumLayout(en.variants.length, hasPayload, maxPayloadSize, maxPayloadAlign);
  return {
    size: fin.size,
    align: fin.align,
    tagSize: fin.tagSize,
    tagAlign: fin.tagAlign,
    tagCType: fin.tagCType,
    hasPayload,
    payloadOffset: fin.payloadOffset,
    maxPayloadSize: hasPayload ? maxPayloadSize : 0,
    maxPayloadAlign: hasPayload ? maxPayloadAlign : 1,
    variants,
  };
}

/**
 * struct 各字段的物理偏移（按 P-01 §3.1 排序键；`@repr(C)` 保持声明序）。供降级层与布局用例使用。
 * 含未实例化类型形参等推不出布局时返回 null。
 */
export function evalStructOffsets(
  declName: string,
  args: readonly TypeExpr[],
  ctx: TypeQueryContext,
): { readonly name: string; readonly offset: number }[] | null {
  const detail = evalStructLayoutDetail(declName, args, ctx);
  if (detail === null) return null;
  return detail.fields.map((f) => ({ name: f.name, offset: f.offset }));
}

/** seen 键按名义实例序列化（台账 D217 扫描：常量实参与数组长度按 CTFE 求值，求不出附带源位置防假递归碰撞） */
function layoutInstKey(t: TypeExpr, ctx: TypeQueryContext): string {
  switch (t.kind) {
    case "TypeName": return namedInstKey(nomName(t), lastTypeArgs(t), ctx);
    case "TypeConstArg": {
      const n = evalConstTypeQuery(t.expr, ctx);
      if (n !== null) return `#${n}`;
      if (t.expr.kind === "LiteralExpr") return `#${t.expr.value.replaceAll("_", "")}`;
      return `#?${t.span.startLine}:${t.span.startCol}`;
    }
    case "TypeArray": {
      const n = evalArrayLen(t, ctx);
      const lenStr = n !== null ? String(n) : t.lenExpr !== undefined ? `?${t.span.startLine}:${t.span.startCol}` : t.len;
      return `[${lenStr}]${layoutInstKey(t.elem, ctx)}`;
    }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${layoutInstKey(t.elem, ctx)}`;
    case "TypeTuple": return `(${t.items.map((x) => layoutInstKey(x, ctx)).join(",")})`;
    case "TypeNullable": return `?(${layoutInstKey(t.inner, ctx)})`; // 台账 D94：前缀包裹，与后缀 ? 的元素可空不再同串
    case "TypeRef": return `${t.ctor} ${layoutInstKey(t.inner, ctx)}`;
    default: return t.kind;
  }
}

/**
 * 计算类型 `T` 的编译期物理尺寸与对齐 `{ size, align }`（默认 64 位目标，支持 targetPtrBytes = 4 | 8，next/01 §2.2 & P-17 §2.5）。
 * 若 `T` 为 `void`、`never`、裸 `dyn Trait` / `mut dyn Trait` 或含未单态化类型形参，返回 `null`。
 */
export function evalLayout(
  raw: TypeExpr,
  ctx: TypeQueryContext,
  typeParams: ReadonlySet<string> = new Set(),
  seen: Set<string> = new Set(),
  inAggregate = false,
): { size: number; align: number } | null {
  const P = ctx.targetPtrBytes ?? 8;
  const ptrField = { size: P, align: P };
  const u32Field = { size: 4, align: 4 };
  const u64Field = { size: 8, align: 8 };
  const t = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  switch (t.kind) {
    case "TypeConstArg":
      return null;
    case "TypeDyn":
      // TEMP(T20)：聚合字段内栈 dyn 视图按 2P 胖指针布局（仅后端置 allowStackDynInAggregate，台账 D413）
      if (inAggregate && ctx.allowStackDynInAggregate === true) {
        return evalFieldsLayout([ptrField, ptrField]);
      }
      return null;
    case "TypeSlice":
    case "TypeFn":
      // Slice<T> { data: ptr<T>, len_and_tag: usize } / fn(A)->B { env: ptr<u8>, call: ptr<u8> }
      return evalFieldsLayout([ptrField, ptrField]);
    case "TypeRef": {
      const inner = ctx.resolveType !== undefined ? ctx.resolveType(t.inner) : t.inner;
      // 独占堆轨闭包：heap fn(...) -> R => { env, call, drop_fn } = 3 * P（next/00 §6.3 & P-17 §2.2）
      if (t.ctor === "heap" && inner.kind === "TypeFn") {
        return evalFieldsLayout([ptrField, ptrField, ptrField]);
      }
      // 托管轨闭包：gc fn(...) -> R => { gc_env, call } = 2 * P（next/00 §6.3 & P-17 §2.2）
      if (t.ctor === "gc" && !t.params.includes("weak") && inner.kind === "TypeFn") {
        return evalFieldsLayout([ptrField, ptrField]);
      }
      // DynObject<Trait>: heap dyn Trait / gc dyn Trait / borrow dyn Trait => { data, vtable } = 2 * P
      if (inner.kind === "TypeDyn") {
        if (t.ctor === "arena") {
          return evalFieldsLayout([u32Field, u32Field, ptrField, ptrField]);
        }
        return evalFieldsLayout([ptrField, ptrField]);
      }
      // ArenaRef<T>: arena str / arena []T / arena(mut) []T => { idx: u32, gen: u32, ptr, len }（64 位 24B / 32 位 16B，台账 D243）；
      // arena T / arena(mut) T => { idx: u32, gen: u32, obj: ptr<T> }（64 位 16B / 32 位 12B）
      if (t.ctor === "arena") {
        if (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "str") {
          return evalFieldsLayout([u32Field, u32Field, ptrField, ptrField]);
        }
        if (inner.kind === "TypeSlice" && !inner.mutable) {
          if (evalLayout(inner.elem, ctx, typeParams, seen) === null) return null;
          return evalFieldsLayout([u32Field, u32Field, ptrField, ptrField]);
        }
        if (evalLayout(inner, ctx, typeParams, seen) === null) return null;
        return evalFieldsLayout([u32Field, u32Field, ptrField]);
      }
      // WeakGcRef<T> / HandleRef<T>: { idx: u32, gen: u32 } = 8B, align 4B
      if ((t.ctor === "gc" && t.params.includes("weak")) || t.ctor === "handle") {
        if (evalLayout(inner, ctx, typeParams, seen) === null) return null;
        return evalFieldsLayout([u32Field, u32Field]);
      }
      // BorrowGuard<T>: { ptr: ptr<T>, slot_state: ptr<u32> } = 2 * P
      if (t.ctor === "borrow") {
        if (evalLayout(inner, ctx, typeParams, seen) === null) return null;
        return evalFieldsLayout([ptrField, ptrField]);
      }
      // HeapBox<T> / GcRef<T> / Shared*<T> / RawPtr<T>: { ptr: ptr<T> } = 1 * P
      return evalFieldsLayout([ptrField]);
    }
    case "TypeNullable": {
      const innerResolved = ctx.resolveType !== undefined ? ctx.resolveType(t.inner) : t.inner;
      const inner = evalLayout(innerResolved, ctx, typeParams, seen);
      if (inner === null) return null;
      return evalNullableLayout(innerResolved, inner, ctx);
    }
    case "TypeResult": {
      const okResolved = ctx.resolveType !== undefined ? ctx.resolveType(t.ok) : t.ok;
      const isVoidOk =
        okResolved.kind === "TypeName" && okResolved.path.length === 1 && okResolved.path[0] === "void";
      const ok = isVoidOk ? { size: 0, align: 1 } : evalLayout(okResolved, ctx, typeParams, seen);
      if (ok === null) return null;
      return evalResultLayout(ok);
    }
    case "TypeArray": {
      const n = evalArrayLen(t, ctx, typeParams, seen);
      if (n === null) return null;
      const elem = evalLayout(t.elem, ctx, typeParams, seen, true);
      if (elem === null) return null;
      return evalArrayLayout(elem, n);
    }
    case "TypeTuple": {
      const detail = evalTupleLayoutDetail(t.items, ctx, typeParams, seen);
      return detail !== null ? { size: detail.size, align: detail.align } : null;
    }
    case "TypeName": {
      // TEMP(T21)：未归约的具体/抽象关联投影在 evalLayout 显式失败关闭，阻断 jrt 静默退化到宿主布局（决策单 Q1 选项 A，台账 D414）
      if (isConcreteAssocProj(t) || isAbstractAssocProj(t)) return null;
      const declName = nomName(t); // 声明表按唯一名登记（同名异源的类型各一条，S2.1b-4 D56）
      if (declName === "void" || declName === "never") return null;
      if (typeParams.has(declName)) return null;
      const scalar = evalScalarLayout(declName, P);
      if (scalar !== null) return scalar;
      if (declName === "ptr") {
        // struct ptr<T> { addr: usize }（不递归求值 T，支持自引用/容器指针字段）
        return evalFieldsLayout([ptrField]);
      }
      if (declName === "AnyError" || BUILTIN_ERROR_NAMES.has(declName) || ctx.errors.has(declName)) {
        // { code: u64, payload: i64 } = 16B, align 8B
        return evalFieldsLayout([u64Field, u64Field]);
      }
      // 对含类型形参的内建容器先校验实参良构性（未绑定类型形参或 void 返回 null）
      if (
        declName === "Vec" ||
        declName === "SlotBuf" ||
        declName === "BumpArena" ||
        declName === "FiberLocal" ||
        declName === "ThreadLocal" ||
        declName === "Range" ||
        declName === "RangeInclusive"
      ) {
        for (const a of lastTypeArgs(t)) {
          if (evalLayout(a, ctx, typeParams, seen) === null) return null;
        }
      }
      const instKey = layoutInstKey(t, ctx);
      if (seen.has(instKey)) return evalFieldsLayout([ptrField]);
      if (ctx.structs.has(declName)) {
        const detail = evalStructLayoutDetail(declName, lastTypeArgs(t), ctx, typeParams, seen);
        return detail !== null ? { size: detail.size, align: detail.align } : null;
      }
      if (ctx.enums.has(declName)) {
        const detail = evalEnumLayoutDetail(declName, lastTypeArgs(t), ctx, typeParams, seen);
        return detail !== null ? { size: detail.size, align: detail.align } : null;
      }
      // 兜底：单测未预装载 library/builtin/*.jni 时，按 .jni 同构声明调用 evalFieldsLayout / finishEnumLayout
      if (declName === "str" || declName === "literal" || declName === "String") {
        return evalFieldsLayout([ptrField, ptrField]);
      }
      if (declName === "Vec" || declName === "SlotBuf") {
        return evalFieldsLayout([ptrField, ptrField, ptrField]);
      }
      if (declName === "BumpArena") {
        // library/builtin/arena.jni:56-60 & runtime/c99/rt_arena.h:33-37：{ head: ptr<u8>, idx: u32, gen: u32 }（64 位 16B / 32 位 12B）
        return evalFieldsLayout([ptrField, u32Field, u32Field]);
      }
      if (declName === "FiberLocal" || declName === "ThreadLocal") {
        return evalFieldsLayout([u32Field]);
      }
      if (declName === "Range" || declName === "RangeInclusive") {
        const arg = lastTypeArgs(t)[0];
        const el = arg !== undefined ? evalLayout(arg, ctx, typeParams, seen) : ptrField;
        if (el === null) return null;
        return evalFieldsLayout([el, el]);
      }
      if (declName === "Ordering") {
        const r = finishEnumLayout(3, false, 0, 1);
        return { size: r.size, align: r.align };
      }
      if (declName === "FaultCode") {
        const r = finishEnumLayout(FAULT_CODE_VARIANTS.length, false, 0, 1);
        return { size: r.size, align: r.align };
      }
      if (declName === "SlotPut") {
        const arg = lastTypeArgs(t)[0];
        const el = arg !== undefined ? evalLayout(arg, ctx, typeParams, seen) : ptrField;
        if (el === null) return null;
        const r = finishEnumLayout(2, true, Math.max(ptrField.size, el.size), Math.max(ptrField.align, el.align));
        return { size: r.size, align: r.align };
      }
      return null;
    }
  }
}

/**
 * 计算类型 `T` 的 `(pkgModKey, canonicalKey)`（next/01 §2.2 第 2 条）。
 */
export function canonicalTypeParts(
  raw: TypeExpr,
  ctx: TypeQueryContext,
): { pkgModKey: string; canonicalKey: string } {
  const t = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  const full = (u: TypeExpr): string => {
    const { pkgModKey, canonicalKey } = canonicalTypeParts(u, ctx);
    return pkgModKey === "builtin" ? canonicalKey : `${pkgModKey}:${canonicalKey}`;
  };
  const fullName = (tn: TypeName): string => full(tn);

  switch (t.kind) {
    case "TypeConstArg": {
      const n = evalConstTypeQuery(t.expr, ctx);
      if (n !== null) return { pkgModKey: "builtin", canonicalKey: String(n) };
      if (t.expr.kind === "LiteralExpr") return { pkgModKey: "builtin", canonicalKey: t.expr.value.replaceAll("_", "") };
      // 台账 D217：求不出值的常量泛型实参失败关闭，不再给共享键 `"const"` 导致不同类型 typeid 相撞
      throw new UnresolvedConstArgError(`常量泛型实参无法在编译期求值`);
    }
    case "TypeNullable":
      return { pkgModKey: "builtin", canonicalKey: `opt<${full(t.inner)}>` };
    case "TypeResult": {
      const okStr = full(t.ok);
      let errStr = "AnyError";
      if (t.error.kind === "ErrorSingle") {
        errStr = fullName(t.error.target);
      } else if (t.error.kind === "ErrorUnion") {
        errStr = t.error.targets
          .map((x) => fullName(x))
          .sort()
          .join("|");
      }
      return { pkgModKey: "builtin", canonicalKey: `res<${okStr}!${errStr}>` };
    }
    case "TypeArray": {
      const len = evalArrayLen(t, ctx) ?? t.len.replaceAll("_", "");
      return { pkgModKey: "builtin", canonicalKey: `[${len}]${full(t.elem)}` };
    }
    case "TypeSlice":
      return { pkgModKey: "builtin", canonicalKey: `${t.mutable ? "mut " : ""}[]${full(t.elem)}` };
    case "TypeTuple":
      return { pkgModKey: "builtin", canonicalKey: `(${t.items.map((x) => full(x)).join(",")})` };
    case "TypeDyn": {
      const tag = t.mode === "mut" ? "mut_dyn" : "dyn";
      return { pkgModKey: "builtin", canonicalKey: `${tag}<${fullName(t.target)}>` };
    }
    case "TypeFn": {
      const params = t.params.map((p, i) => `${t.paramModes[i] ?? "read"}:${full(p)}`).join(",");
      const ret = full(t.ret.type);
      let errSuffix = "";
      if (t.ret.error !== null) {
        if (t.ret.error.kind === "ErrorAny") errSuffix = "!AnyError";
        else if (t.ret.error.kind === "ErrorSingle") errSuffix = `!${fullName(t.ret.error.target)}`;
        else errSuffix = `!${t.ret.error.targets.map((x) => fullName(x)).sort().join("|")}`;
      }
      return { pkgModKey: "builtin", canonicalKey: `fn<(${params})->${ret}${errSuffix}>` };
    }
    case "TypeRef": {
      if (t.ctor === "heap") {
        if (t.inner.kind === "TypeDyn") {
          return { pkgModKey: "builtin", canonicalKey: `heap_dyn<${fullName(t.inner.target)}>` };
        }
        if (t.inner.kind === "TypeFn") {
          return { pkgModKey: "builtin", canonicalKey: `heap_${canonicalTypeParts(t.inner, ctx).canonicalKey}` };
        }
        return { pkgModKey: "builtin", canonicalKey: `heap<${full(t.inner)}>` };
      }
      if (t.ctor === "gc") {
        if (t.params.includes("weak")) {
          return { pkgModKey: "builtin", canonicalKey: `gc_weak<${full(t.inner)}>` };
        }
        if (t.inner.kind === "TypeDyn") {
          return { pkgModKey: "builtin", canonicalKey: `gc_dyn<${fullName(t.inner.target)}>` };
        }
        if (t.inner.kind === "TypeFn") {
          return { pkgModKey: "builtin", canonicalKey: `gc_${canonicalTypeParts(t.inner, ctx).canonicalKey}` };
        }
        return { pkgModKey: "builtin", canonicalKey: `gc<${full(t.inner)}>` };
      }
      if (t.ctor === "shared") {
        const mode =
          t.params.find((p) => p === "readonly" || p === "mutex" || p === "rwlock" || p === "atomic") ?? "readonly";
        const tag = t.params.includes("weak") ? "shared_weak" : "shared";
        return { pkgModKey: "builtin", canonicalKey: `${tag}<${mode},${full(t.inner)}>` };
      }
      if (t.ctor === "handle") {
        // P-20：主柄 handle(own) T 与弱柄 handle T 是两个类型（无隐式退化），身份键必须区分
        return { pkgModKey: "builtin", canonicalKey: `${t.params.includes("own") ? "handle_own" : "handle"}<${full(t.inner)}>` };
      }
      if (t.ctor === "borrow") {
        const tag = t.params.includes("mut") ? "borrow_mut" : "borrow";
        return { pkgModKey: "builtin", canonicalKey: `${tag}<${full(t.inner)}>` };
      }
      if (t.ctor === "arena") {
        const tag = t.params.includes("mut") ? "arena_mut" : "arena";
        return { pkgModKey: "builtin", canonicalKey: `${tag}<${full(t.inner)}>` };
      }
      const tag = t.params.includes("mut") ? "raw_mut" : "raw";
      return { pkgModKey: "builtin", canonicalKey: `${tag}<${full(t.inner)}>` };
    }
    case "TypeName": {
      // 台账 D217 / FC-1：未归约的具体关联投影（declSegs < path.length）先于内建名失败关闭，绝不退化宿主或撞内建名
      if (isConcreteAssocProj(t)) {
        throw new UnresolvedConstArgError(`无法解析的类型路径 \`${t.path.join(".")}\``);
      }
      const rawName = t.path[t.path.length - 1] ?? "";
      const P = ctx.targetPtrBytes ?? 8;
      const declName =
        rawName === "isize" ? (P === 4 ? "i32" : "i64") :
        rawName === "usize" ? (P === 4 ? "u32" : "u64") :
        rawName;
      const args = lastTypeArgs(t);
      const argsSuffix = args.length > 0 ? `<${args.map((a) => full(a)).join(",")}>` : "";
      if (BUILTIN_TYPE_NAMES.has(declName)) {
        return { pkgModKey: "builtin", canonicalKey: `${declName}${argsSuffix}` };
      }
      // 名义类型的归属取名字解析写在节点上的声明身份（S2.1b-4 D56）：同一个声明的不同写法（`io.IoError`、`std.io.IoError`、
      // 成员导入的 `IoError`）得到同一个 `typeid`。没有身份的节点（检查器之外直接构造的类型）按写法里的前缀
      const keyed = t.declKey !== undefined ? splitDeclKey(t.declKey) : null;
      if (keyed !== null) {
        const mod = keyed.mod === "<main>" ? "<main>" : keyed.mod.includes("::") ? hashModKey(keyed.mod, ctx.pkgRootId) : `<main>::${keyed.mod}`;
        return { pkgModKey: mod, canonicalKey: `${keyed.name}${argsSuffix}` };
      }
      const pkgModKey = t.path.length > 1 ? `<main>::${t.path.slice(0, -1).join(".")}` : (ctx.pkgModPrefix ?? "<main>");
      return { pkgModKey, canonicalKey: `${declName}${argsSuffix}` };
    }
  }
}

/**
 * `typeid<T>()` 散列用的包级模块键（R3 选项 B）：`path:<绝对路径>` 的本地包标识换成相对入口包根的正斜杠路径（入口根包自身是 `path:.`）；
 * 标准库 `std` 与无清单模式的键原样。内部查表和 `E0513` 仍用绝对路径的键，只有送进散列的串归一
 */
export function hashModKey(mod: string, rootPkgId: string | undefined): string {
  const q = mod.startsWith("?");
  const body = q ? mod.slice(1) : mod;
  const i = body.indexOf("::");
  if (i < 0) return mod;
  const pid = body.slice(0, i);
  let shown = pid;
  if (pid.startsWith("path:") && rootPkgId !== undefined && rootPkgId.startsWith("path:")) {
    const rel = posix.relative(rootPkgId.slice(5), pid.slice(5));
    shown = `path:${rel === "" ? "." : rel}`;
  }
  return `${q ? "?" : ""}${shown}::${body.slice(i + 2)}`;
}

/** 身份键 `<模块键>:<名>` / `?<路径>.<名>` 拆成模块与声明名；没有模块部分（内建名）返回 null */
function splitDeclKey(key: string): { readonly mod: string; readonly name: string } | null {
  const i = key.startsWith("?") ? key.lastIndexOf(".") : key.lastIndexOf(":");
  if (i < 0) return null;
  return { mod: key.slice(0, i), name: key.slice(i + 1) };
}

export function evalTypeId(raw: TypeExpr, ctx: TypeQueryContext): { id: bigint; fullKey: string } {
  const { pkgModKey, canonicalKey } = canonicalTypeParts(raw, ctx);
  const fullKey = pkgModKey === "builtin" ? canonicalKey : `${pkgModKey}:${canonicalKey}`;
  return {
    id: computeTypeId64(pkgModKey, canonicalKey),
    fullKey,
  };
}

export interface TypeIdEntry {
  readonly pkgModKey: string;
  readonly canonicalKey: string;
  readonly span: SourceSpan;
}

export interface TypeIdCollision {
  readonly id: bigint;
  readonly firstKey: string;
  readonly secondKey: string;
  readonly span: SourceSpan;
}

/**
 * 全模块 / 全构建图 `type_id` 碰撞检测（`E0341_TYPE_ID_COLLISION`，next/01 §2.2 第 2 条）。
 */
export function detectTypeIdCollisions(entries: Iterable<TypeIdEntry>): TypeIdCollision[] {
  const seen = new Map<bigint, string>();
  const collisions: TypeIdCollision[] = [];
  for (const e of entries) {
    const fullKey = e.pkgModKey === "builtin" ? e.canonicalKey : `${e.pkgModKey}:${e.canonicalKey}`;
    const id = computeTypeId64(e.pkgModKey, e.canonicalKey);
    const prev = seen.get(id);
    if (prev !== undefined && prev !== fullKey) {
      collisions.push({ id, firstKey: prev, secondKey: fullKey, span: e.span });
    } else if (prev === undefined) {
      seen.set(id, fullKey);
    }
  }
  return collisions;
}

// ============================================================================
// 中立层确定性整型常量求值器（设计卡 R2，台账 D412：与 verify/decl_check/ctfe.ts 整型子集严格对齐）
// ============================================================================

const FIXED_INT_BYTES: Readonly<Record<string, number>> = {
  i8: 1, u8: 1,
  i16: 2, u16: 2,
  i32: 4, u32: 4,
  i64: 8, u64: 8,
  i128: 16, u128: 16,
};

function constIntBytesOf(ty: string, ptrBytes: 4 | 8): number | undefined {
  if (ty === "isize" || ty === "usize") return ptrBytes;
  return FIXED_INT_BYTES[ty];
}

function constIntRangeOf(ty: string, ptrBytes: 4 | 8): readonly [bigint, bigint] | undefined {
  const bytes = constIntBytesOf(ty, ptrBytes);
  if (bytes === undefined) return undefined;
  const bits = BigInt(bytes * 8);
  if (ty.startsWith("i")) {
    const hi = (1n << (bits - 1n)) - 1n;
    return [-(hi + 1n), hi];
  }
  return [0n, (1n << bits) - 1n];
}

function wrapConstIntBig(v: bigint, ty: string, ptrBytes: 4 | 8): bigint {
  const bits = (constIntBytesOf(ty, ptrBytes) ?? 8) * 8;
  return ty.startsWith("i") ? BigInt.asIntN(bits, v) : BigInt.asUintN(bits, v);
}

function fitConstIntBig(v: bigint, ty: string | null, ptrBytes: 4 | 8): { readonly v: bigint; readonly ty: string | null } | null {
  if (ty !== null) {
    const rng = constIntRangeOf(ty, ptrBytes);
    if (rng !== undefined && (v < rng[0] || v > rng[1])) {
      return null;
    }
  }
  return { v, ty };
}

function evalBuiltinIntConst(host: string, name: string, ptrBytes: 4 | 8): { readonly v: bigint; readonly ty: string } | null {
  if (BUILTIN_CONST_MAP[`${host}.${name}`] === undefined) return null;
  const rng = constIntRangeOf(host, ptrBytes);
  if (rng === undefined) return null;
  if (name === "MIN") return { v: rng[0], ty: host };
  if (name === "MAX") return { v: rng[1], ty: host };
  if (name === "BITS") return { v: BigInt((constIntBytesOf(host, ptrBytes) ?? 8) * 8), ty: "usize" };
  return null;
}

export interface ConstIntIndex {
  readonly topConsts: ReadonlyMap<string, ConstDecl>;
  readonly assocConsts: ReadonlyMap<string, ConstDecl>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
}

/** 收集所有顶层 `const` 与固有/Trait `impl` 关联 `const` 声明，供中立层确定性整型常量求值器消费。 */
export function buildConstIntIndex(
  files: readonly ModuleFile[],
  typeAliases: ReadonlyMap<string, TypeAliasDecl> = new Map(),
): ConstIntIndex {
  const topConsts = new Map<string, ConstDecl>();
  const assocConsts = new Map<string, ConstDecl>();

  for (const file of files) {
    const mk = moduleKeyOf(file);
    const isImplFile = !file.span.file.endsWith(".jni");
    for (const item of file.items) {
      if (item.kind === "ConstDecl") {
        const key = declKeyOfDecl(mk, item.name);
        const ukey = unameOfKey(key);
        if (!topConsts.has(key) || isImplFile) topConsts.set(key, item);
        if (!topConsts.has(ukey) || isImplFile) topConsts.set(ukey, item);
        if (!topConsts.has(item.name) || isImplFile) topConsts.set(item.name, item);
      } else if (item.kind === "ImplDecl") {
        const resolved = resolveImplTargetType(item, typeAliases);
        if (resolved.kind !== "TypeName") continue;
        const hostKey = nomName(resolved);
        const rawHostKey = resolved.declKey;
        const shortHost = resolved.path[resolved.path.length - 1] ?? hostKey;
        for (const m of item.members) {
          if (m.kind !== "ConstDecl") continue;
          const k1 = `${hostKey}.${m.name}`;
          if (!assocConsts.has(k1) || isImplFile) assocConsts.set(k1, m);
          if (rawHostKey !== undefined) {
            const kRaw = `${rawHostKey}.${m.name}`;
            if (!assocConsts.has(kRaw) || isImplFile) assocConsts.set(kRaw, m);
          }
          const k2 = `${shortHost}.${m.name}`;
          if (!assocConsts.has(k2)) assocConsts.set(k2, m);
        }
      }
    }
  }
  return { topConsts, assocConsts, typeAliases };
}

function intScalarOfType(t: TypeExpr, typeAliases: ReadonlyMap<string, TypeAliasDecl>): string | null {
  const exp = typeAliases.size > 0 ? expandAliasWithMap(t, typeAliases) : t;
  if (exp.kind !== "TypeName" || exp.path.length !== 1 || (exp.segArgs[0]?.length ?? 0) !== 0) return null;
  const n = exp.path[0]!;
  return n === "isize" || n === "usize" || n in FIXED_INT_BYTES ? n : null;
}

/**
 * 构造确定性无副作用整型常量求值器（接入 `TypeQueryContext.evalConstInt`）。
 * 语义与 `verify/decl_check/ctfe.ts` 整型子集严格一致（台账 D412）：
 * 全程 BigInt、带类型越界返回 null、除零与 `MIN / -1` / `MIN % -1` 返回 null、
 * `~` 与 `<<` 按有效类型位宽截断且校验移位量 `[0, bitWidth)`、最终校验安全整数范围。
 */
export function makeEvalConstInt(
  index: ConstIntIndex,
  getQueryCtx: () => TypeQueryContext,
  getActiveEnv?: () => ReadonlyMap<string, TypeExpr> | undefined,
): (e: Expr) => number | null {
  const evalBig = (
    expr: Expr,
    expTy: string | null,
    visiting: Set<string>,
  ): { readonly v: bigint; readonly ty: string | null } | null => {
    const queryCtx = getQueryCtx();
    const ptrBytes: 4 | 8 = queryCtx.targetPtrBytes ?? 8;

    const evalDecl = (key: string, cd: ConstDecl): { readonly v: bigint; readonly ty: string | null } | null => {
      if (visiting.has(key)) return null;
      const declTy = intScalarOfType(cd.type, index.typeAliases);
      const nextVisiting = new Set(visiting);
      nextVisiting.add(key);
      const val = evalBig(cd.value, declTy, nextVisiting);
      if (val === null) return null;
      return fitConstIntBig(val.v, declTy ?? val.ty, ptrBytes);
    };

    switch (expr.kind) {
      case "LiteralExpr": {
        if (expr.litKind !== "int") return null;
        const bv = intLitValue(expr.value);
        if (bv === null) return null;
        return fitConstIntBig(bv, expTy, ptrBytes);
      }
      case "UnaryExpr": {
        const opnd = evalBig(expr.operand, expTy, visiting);
        if (opnd === null) return null;
        const ty = opnd.ty ?? expTy;
        if (expr.op === "-") {
          return fitConstIntBig(-opnd.v, ty, ptrBytes);
        }
        if (expr.op === "~") {
          const effTy = ty ?? "i64";
          return { v: wrapConstIntBig(~opnd.v, effTy, ptrBytes), ty: effTy };
        }
        return null;
      }
      case "BinaryExpr": {
        const lv = evalBig(expr.left, expTy, visiting);
        const rv = evalBig(expr.right, expTy, visiting);
        if (lv === null || rv === null) return null;
        const ty = lv.ty ?? rv.ty ?? expTy;
        switch (expr.op) {
          case "+": return fitConstIntBig(lv.v + rv.v, ty, ptrBytes);
          case "-": return fitConstIntBig(lv.v - rv.v, ty, ptrBytes);
          case "*": return fitConstIntBig(lv.v * rv.v, ty, ptrBytes);
          case "/": {
            if (rv.v === 0n) return null;
            return fitConstIntBig(lv.v / rv.v, ty, ptrBytes);
          }
          case "%": {
            if (rv.v === 0n) return null;
            if (ty !== null) {
              const rng = constIntRangeOf(ty, ptrBytes);
              if (rng !== undefined && rng[0] < 0n && lv.v === rng[0] && rv.v === -1n) return null;
            }
            return fitConstIntBig(lv.v % rv.v, ty, ptrBytes);
          }
          case "&": return fitConstIntBig(lv.v & rv.v, ty, ptrBytes);
          case "|": return fitConstIntBig(lv.v | rv.v, ty, ptrBytes);
          case "^": return fitConstIntBig(lv.v ^ rv.v, ty, ptrBytes);
          case "<<": {
            const effTy = ty ?? "i64";
            const bw = BigInt((constIntBytesOf(effTy, ptrBytes) ?? 8) * 8);
            if (rv.v < 0n || rv.v >= bw) return null;
            return { v: wrapConstIntBig(lv.v << rv.v, effTy, ptrBytes), ty };
          }
          case ">>": {
            const effTy = ty ?? "i64";
            const bw = BigInt((constIntBytesOf(effTy, ptrBytes) ?? 8) * 8);
            if (rv.v < 0n || rv.v >= bw) return null;
            return { v: lv.v >> rv.v, ty };
          }
          default:
            return null;
        }
      }
      case "IdentExpr": {
        const activeEnv = getActiveEnv?.();
        if (activeEnv !== undefined && activeEnv.has(expr.name)) {
          const bound = activeEnv.get(expr.name)!;
          if (bound.kind !== "TypeConstArg") {
            // 被非 const 类型形参遮蔽（如 id_shadow<K>）：不穿透同名顶层常量
            return null;
          }
          const pk = `$param:${expr.name}`;
          if (visiting.has(pk)) return null;
          const nextVisiting = new Set(visiting);
          nextVisiting.add(pk);
          return evalBig(bound.expr, expTy, nextVisiting);
        }
        const key = expr.declKey ?? expr.name;
        const cd = (expr.declKey !== undefined ? index.topConsts.get(expr.declKey) : undefined) ?? index.topConsts.get(expr.name);
        if (cd === undefined) return null;
        return evalDecl(`const:${key}`, cd);
      }
      case "FieldExpr": {
        if (expr.declKey !== undefined) {
          const topCd = index.topConsts.get(expr.declKey);
          if (topCd !== undefined) {
            return evalDecl(`const:${expr.declKey}`, topCd);
          }
        }
        let hostKey: string | null = null;
        if (expr.target.kind === "IdentExpr") {
          const bi = evalBuiltinIntConst(expr.target.name, expr.name, ptrBytes);
          if (bi !== null) return bi;
          hostKey = expr.target.declKey ?? expr.target.name;
        } else if (expr.target.kind === "FieldExpr" && expr.target.declKey !== undefined) {
          hostKey = expr.target.declKey;
        }
        if (hostKey === null) return null;
        const uHostKey = unameOfKey(hostKey);
        // 别名宿主展开（如 type MyLim = Lim; MyLim.A）
        const ta = index.typeAliases.get(uHostKey) ?? index.typeAliases.get(hostKey);
        let effHost = uHostKey;
        if (ta !== undefined && ta.targets.length === 1 && ta.typeParams.length === 0) {
          const exp = expandAliasWithMap(ta.targets[0]!, index.typeAliases);
          if (exp.kind === "TypeName") {
            const bi = evalBuiltinIntConst(nomName(exp), expr.name, ptrBytes);
            if (bi !== null) return bi;
            effHost = nomName(exp);
          }
        }
        const assocKey = `${effHost}.${expr.name}`;
        const cd = index.assocConsts.get(assocKey) ?? index.assocConsts.get(`${hostKey}.${expr.name}`);
        if (cd === undefined) return null;
        return evalDecl(`assoc:${assocKey}`, cd);
      }
      case "TypeQueryExpr": {
        if (expr.op !== "sizeof" && expr.op !== "alignof") return null;
        const layout = evalLayout(expr.targetType, queryCtx);
        if (layout === null) return null;
        const v = BigInt(expr.op === "sizeof" ? layout.size : layout.align);
        return { v, ty: "usize" };
      }
      default:
        return null;
    }
  };

  return (e: Expr): number | null => {
    const res = evalBig(e, null, new Set());
    if (res === null) return null;
    if (res.v < BigInt(Number.MIN_SAFE_INTEGER) || res.v > BigInt(Number.MAX_SAFE_INTEGER)) {
      return null;
    }
    return Number(res.v);
  };
}
