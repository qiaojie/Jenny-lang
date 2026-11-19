// ============================================================================
// type_id —— 编译期类型查询（sizeof / alignof / typeid）与 CanonicalTypeKey 计算
// 规范依据：docs/design/specs/next/01_traits_and_generics.md §2.2、§3.2、§4.1
// ============================================================================

import { nomName } from "../verify/type_names.ts";
import type {
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  StructDecl,
  TypeExpr,
  TypeName,
} from "../core/ast.ts";
import { posix } from "node:path";
import { lastTypeArgs } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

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

function substTypeExpr(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
  if (env.size === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const hit = env.get(t.path[0] ?? "");
        if (hit !== undefined) return hit;
      }
      return {
        ...t,
        segArgs: t.segArgs.map((args) => args.map((a) => substTypeExpr(a, env))),
      };
    }
    case "TypeNullable":
      return { ...t, inner: substTypeExpr(t.inner, env) };
    case "TypeRef":
      return { ...t, inner: substTypeExpr(t.inner, env) };
    case "TypeArray": {
      const elem = substTypeExpr(t.elem, env);
      if (t.lenExpr?.kind === "IdentExpr") {
        const hit = env.get(t.lenExpr.name);
        if (hit?.kind === "TypeConstArg") {
          return { ...t, lenExpr: hit.expr, elem };
        }
      }
      return { ...t, elem };
    }
    case "TypeSlice":
      return { ...t, elem: substTypeExpr(t.elem, env) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substTypeExpr(x, env)) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substTypeExpr(p, env)),
        ret: { ...t.ret, type: substTypeExpr(t.ret.type, env) },
      };
    case "TypeResult":
      return { ...t, ok: substTypeExpr(t.ok, env) };
    default:
      return t;
  }
}

/**
 * 判定类型 `T` 是否含编译期区域品牌 `'a`（`BumpArena<'a>`、`arena('a) U` 或递归含品牌字段的复合类型）。
 * 含品牌类型禁止 `typeid<T>()`（报 `E0340_INVALID_TYPE_QUERY_TARGET`，next/01 §2.2）。
 */
export function containsBrand(
  raw: TypeExpr,
  ctx: TypeQueryContext,
  seen: Set<string> = new Set(),
): boolean {
  const t = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  switch (t.kind) {
    case "TypeBrand":
      return true;
    case "TypeConstArg":
      return false;
    case "TypeRef":
      if (t.brand !== null) return true;
      return containsBrand(t.inner, ctx, seen);
    case "TypeNullable":
      return containsBrand(t.inner, ctx, seen);
    case "TypeArray":
    case "TypeSlice":
      return containsBrand(t.elem, ctx, seen);
    case "TypeTuple":
      return t.items.some((x) => containsBrand(x, ctx, seen));
    case "TypeFn":
      return t.params.some((p) => containsBrand(p, ctx, seen)) || containsBrand(t.ret.type, ctx, seen);
    case "TypeResult":
      return containsBrand(t.ok, ctx, seen);
    case "TypeDyn":
      return lastTypeArgs(t.target).some((a) => containsBrand(a, ctx, seen));
    case "TypeName": {
      const declName = nomName(t); // 声明表按唯一名登记（同名异源的类型各一条，S2.1b-4 D56）
      if (declName === "BumpArena" || declName.startsWith("'")) return true;
      for (const seg of t.segArgs) {
        if (seg.some((a) => containsBrand(a, ctx, seen))) return true;
      }
      if (seen.has(declName)) return false;
      const st = ctx.structs.get(declName);
      if (st !== undefined) {
        if (st.typeParams.some((tp) => tp.name.startsWith("'"))) return true;
        seen.add(declName);
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const r = st.members.some(
          (m) => m.kind === "FieldDecl" && containsBrand(substTypeExpr(m.type, env), ctx, seen),
        );
        seen.delete(declName);
        return r;
      }
      const en = ctx.enums.get(declName);
      if (en !== undefined) {
        if (en.typeParams.some((tp) => tp.name.startsWith("'"))) return true;
        seen.add(declName);
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        en.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const r = en.variants.some(
          (v) =>
            (v.tuplePayload?.some((p) => containsBrand(substTypeExpr(p, env), ctx, seen)) ?? false) ||
            (v.recordPayload?.some((f) => containsBrand(substTypeExpr(f.type, env), ctx, seen)) ?? false),
        );
        seen.delete(declName);
        return r;
      }
      return false;
    }
  }
}

function alignUp(offset: number, align: number): number {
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
function fieldOrder(fields: readonly { align: number; gc?: boolean }[]): number[] {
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

/** 用户聚合（struct / 元组 / 枚举变体载荷）的默认布局：按 fieldOrder 重排后顺序摆放。内建类型不走这里。 */
function evalReorderedLayout(fields: readonly { size: number; align: number; gc?: boolean }[]): { size: number; align: number } {
  return evalFieldsLayout(fieldOrder(fields).map((i) => fields[i]!));
}

/** 直接强 gc 指针：`gc T` / `gc? T`（不含 `gc(weak)`、胖指针 `gc fn` / `gc dyn`、内联或容器内的 gc）。 */
function isDirectGcPtr(raw: TypeExpr, ctx: TypeQueryContext): boolean {
  const t0 = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  const t = t0.kind === "TypeNullable" ? (ctx.resolveType !== undefined ? ctx.resolveType(t0.inner) : t0.inner) : t0;
  if (t.kind !== "TypeRef" || t.ctor !== "gc" || t.params.includes("weak")) return false;
  const inner = ctx.resolveType !== undefined ? ctx.resolveType(t.inner) : t.inner;
  return inner.kind !== "TypeFn" && inner.kind !== "TypeDyn";
}

function hasReprC(st: { readonly attrs?: readonly { readonly name: string; readonly args: readonly { readonly text: string }[] }[] }): boolean {
  return (st.attrs ?? []).some((a) => a.name === "repr" && a.args.some((x) => x.text === "C"));
}

/** 算子 3：`array(T, N)` —— 定长数组布局 */
function evalArrayLayout(elem: { size: number; align: number }, n: number): { size: number; align: number } {
  return { size: n * elem.size, align: elem.align };
}

/** 算子 4：`nullable(T)` —— 四档空位优化（core/01 §6 & P-17 §4.4 #4） */
function evalNullableLayout(
  innerResolved: TypeExpr,
  inner: { size: number; align: number },
  ctx: TypeQueryContext,
): { size: number; align: number } {
  // 切片、字符串族 ptr 恒非空，`ptr == 0` 作空位；char 用 0x110000（core/01 §6，2026-11-02 P-01）
  if (innerResolved.kind === "TypeRef" || innerResolved.kind === "TypeFn" || innerResolved.kind === "TypeSlice") {
    return inner;
  }
  if (innerResolved.kind === "TypeName") {
    const declName = innerResolved.path[innerResolved.path.length - 1] ?? "";
    if (
      declName === "bool" || declName === "char" || declName === "Ordering" || declName === "FaultCode" ||
      declName === "str" || declName === "String" || declName === "literal"
    ) {
      return inner;
    }
    const en = ctx.enums.get(declName);
    if (en !== undefined) {
      const hasPayload = en.variants.some(
        (v) => (v.tuplePayload?.length ?? 0) > 0 || (v.recordPayload?.length ?? 0) > 0,
      );
      const V = en.variants.length;
      if (!hasPayload && V !== 256 && V !== 65536 && V < 4294967296) {
        return inner;
      }
    }
  }
  const align = Math.max(1, inner.align);
  const size = alignUp(alignUp(1, inner.align) + inner.size, align);
  return { size, align };
}

/** 算子 5：`result(T, E)` —— 结果联合布局（sizeof(E) = 16, alignof(E) = 8，P-17 §2.2 & §4.4 #5） */
function evalResultLayout(ok: { size: number; align: number }): { size: number; align: number } {
  const align = Math.max(ok.align, 8);
  const size = alignUp(alignUp(8, align) + Math.max(ok.size, 8), align);
  return { size, align };
}

/** 算子 6：`enum` —— 最小无符号判别式位宽（V<=256 -> u8, V<=65536 -> u16, V>65536 -> u32，core/01 §5 & P-17 §4.4 #6） */
function evalEnumLayout(
  variantCount: number,
  variantPayloads: readonly (readonly { size: number; align: number }[])[],
): { size: number; align: number } {
  const tagSize = variantCount <= 256 ? 1 : variantCount <= 65536 ? 2 : 4;
  const tagAlign = tagSize;
  const hasPayload = variantPayloads.some((vp) => vp.length > 0);
  if (!hasPayload) {
    return { size: tagSize, align: tagAlign };
  }
  let maxPayloadSize = 0;
  let maxPayloadAlign = 1;
  for (const vp of variantPayloads) {
    if (vp.length === 0) continue;
    const pl = evalReorderedLayout(vp);
    if (pl.size > maxPayloadSize) maxPayloadSize = pl.size;
    if (pl.align > maxPayloadAlign) maxPayloadAlign = pl.align;
  }
  const align = Math.max(tagAlign, maxPayloadAlign);
  const size = alignUp(alignUp(tagSize, maxPayloadAlign) + maxPayloadSize, align);
  return { size, align };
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
  const st = ctx.structs.get(declName);
  if (st === undefined) return null;
  const env = new Map<string, TypeExpr>();
  st.typeParams.forEach((tp, i) => {
    if (args[i] !== undefined) env.set(tp.name, args[i]!);
  });
  const fields = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
  const layouts: { size: number; align: number; gc: boolean }[] = [];
  for (const f of fields) {
    const ft = substTypeExpr(f.type, env);
    const fl = evalLayout(ft, ctx, new Set(), new Set([
      `${declName}<${args.map((a) => layoutInstKey(a, ctx)).join(",")}>`,
    ]));
    if (fl === null) return null;
    layouts.push({ ...fl, gc: isDirectGcPtr(ft, ctx) });
  }
  const order = hasReprC(st) ? layouts.map((_, i) => i) : fieldOrder(layouts);
  let at = 0;
  return order.map((i) => {
    at = alignUp(at, layouts[i]!.align);
    const r = { name: fields[i]!.name, offset: at };
    at += layouts[i]!.size;
    return r;
  });
}

/** seen 键按名义实例序列化（台账 D217 扫描：常量实参与数组长度按 CTFE 求值，求不出附带源位置防假递归碰撞） */
function layoutInstKey(t: TypeExpr, ctx: TypeQueryContext): string {
  switch (t.kind) {
    case "TypeName": return `${t.path.join(".")}<${lastTypeArgs(t).map((a) => layoutInstKey(a, ctx)).join(",")}>`;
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
    case "TypeSlice": return `[]${layoutInstKey(t.elem, ctx)}`;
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
): { size: number; align: number } | null {
  const P = ctx.targetPtrBytes ?? 8;
  const ptrField = { size: P, align: P };
  const u32Field = { size: 4, align: 4 };
  const u64Field = { size: 8, align: 8 };
  const t = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  switch (t.kind) {
    case "TypeBrand":
    case "TypeConstArg":
    case "TypeDyn":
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
      // ArenaRef<T>: arena('a) str => { idx: u32, gen: u32, data: ptr<u8>, len_and_tag: usize }; arena('a) T => { idx: u32, gen: u32, obj: ptr<T> }
      if (t.ctor === "arena") {
        if (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "str") {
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
      const elem = evalLayout(t.elem, ctx, typeParams, seen);
      if (elem === null) return null;
      return evalArrayLayout(elem, n);
    }
    case "TypeTuple": {
      const itemLayouts: { size: number; align: number }[] = [];
      for (const item of t.items) {
        const l = evalLayout(item, ctx, typeParams, seen);
        if (l === null) return null;
        itemLayouts.push(l);
      }
      return evalReorderedLayout(itemLayouts);
    }
    case "TypeName": {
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
          if (a.kind !== "TypeBrand" && evalLayout(a, ctx, typeParams, seen) === null) return null;
        }
      }
      const instKey = layoutInstKey(t, ctx);
      if (seen.has(instKey)) return evalFieldsLayout([ptrField]);
      const st = ctx.structs.get(declName);
      if (st !== undefined) {
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const fields = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
        if (fields.length === 0) return evalFieldsLayout([]);
        seen.add(instKey);
        const fieldLayouts: { size: number; align: number; gc: boolean }[] = [];
        for (const f of fields) {
          const ft = substTypeExpr(f.type, env);
          const fl = evalLayout(ft, ctx, typeParams, seen);
          if (fl === null) {
            seen.delete(instKey);
            return null;
          }
          fieldLayouts.push({ ...fl, gc: isDirectGcPtr(ft, ctx) });
        }
        seen.delete(instKey);
        return hasReprC(st) ? evalFieldsLayout(fieldLayouts) : evalReorderedLayout(fieldLayouts);
      }
      const en = ctx.enums.get(declName);
      if (en !== undefined) {
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        en.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        seen.add(instKey);
        const variantPayloads: { size: number; align: number }[][] = [];
        for (const v of en.variants) {
          const types = v.tuplePayload ?? v.recordPayload?.map((f) => f.type) ?? [];
          const vp: { size: number; align: number }[] = [];
          for (const pt of types) {
            const pl = evalLayout(substTypeExpr(pt, env), ctx, typeParams, seen);
            if (pl === null) {
              seen.delete(instKey);
              return null;
            }
            vp.push(pl);
          }
          variantPayloads.push(vp);
        }
        seen.delete(instKey);
        return evalEnumLayout(en.variants.length, variantPayloads);
      }
      // 兜底：单测未预装载 library/builtin/*.jni 时，按 .jni 同构声明调用 evalFieldsLayout / evalEnumLayout
      if (declName === "str" || declName === "literal" || declName === "String") {
        return evalFieldsLayout([ptrField, ptrField]);
      }
      if (declName === "Vec" || declName === "SlotBuf" || declName === "BumpArena") {
        return evalFieldsLayout([ptrField, ptrField, ptrField]);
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
        return evalEnumLayout(3, [[], [], []]);
      }
      if (declName === "FaultCode") {
        return evalEnumLayout(14, Array.from({ length: 14 }, () => []));
      }
      if (declName === "SlotPut") {
        const arg = lastTypeArgs(t)[0];
        const el = arg !== undefined ? evalLayout(arg, ctx, typeParams, seen) : ptrField;
        if (el === null) return null;
        return evalEnumLayout(2, [[ptrField], [el]]);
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
    case "TypeBrand":
      return { pkgModKey: "builtin", canonicalKey: `'${t.name}` };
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
      return { pkgModKey: "builtin", canonicalKey: `[]${full(t.elem)}` };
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
      // 台账 D217 返工：若节点带 declKey 但 declSegs < path.length（类型路径后仍有未解析的尾部成员段），拒绝静默丢弃尾段
      if (t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length) {
        throw new UnresolvedConstArgError(`无法解析的类型路径 \`${t.path.join(".")}\``);
      }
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
