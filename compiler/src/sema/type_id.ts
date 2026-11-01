// ============================================================================
// type_id —— 编译期类型查询（sizeof / alignof / typeid）与 CanonicalTypeKey 计算
// 规范依据：docs/design/specs/next/01_traits_and_generics.md §2.2、§3.2、§4.1
// ============================================================================

import type {
  EnumDecl,
  ErrorDecl,
  Expr,
  FieldDecl,
  StructDecl,
  TypeExpr,
  TypeName,
} from "../frontend/surface_ast.ts";
import { lastTypeArgs } from "../frontend/surface_ast.ts";
import type { SourceSpan } from "../frontend/span.ts";

const SCALAR_LAYOUT: Readonly<Record<string, { size: number; align: number }>> = {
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
  isize: { size: 8, align: 8 },
  usize: { size: 8, align: 8 },
  i128: { size: 16, align: 16 },
  u128: { size: 16, align: 16 },
  str: { size: 16, align: 8 },
  literal: { size: 16, align: 8 },
  String: { size: 16, align: 8 },
  AnyError: { size: 16, align: 8 },
};

const BUILTIN_TYPE_NAMES = new Set<string>([
  ...Object.keys(SCALAR_LAYOUT),
  "void",
  "never",
  "Ordering",
  "Vec",
  "SlotBuf",
  "SlotPut",
  "Range",
  "RangeInclusive",
  "BumpArena",
  "FiberLocal",
  "ThreadLocal",
  "BoundsError",
  "CastError",
  "StrError",
  "ArenaError",
  "HandleError",
]);

export interface TypeQueryContext {
  /** 当前模块限定前缀（单文件模式为 `"<main>"`，包模式为 `"<pkg_id>::<mod_path>"`） */
  readonly pkgModPrefix?: string;
  /** 目标平台指针字节宽度（默认 8 = 64 位；4 = 32 位，驱动 isize/usize 与指针类布局） */
  readonly targetPtrBytes?: 4 | 8;
  readonly structs: ReadonlyMap<string, StructDecl>;
  readonly enums: ReadonlyMap<string, EnumDecl>;
  readonly errors: ReadonlyMap<string, ErrorDecl>;
  /** 可选：跨模块名义类型的归属 `<pkg_id>::<mod_path>` 查询 */
  readonly ownerPkgMod?: (declName: string) => string | null;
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
      const declName = t.path[t.path.length - 1] ?? "";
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
    if (expr.kind === "GroupExpr") {
      return evalSigned(expr.inner);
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
  const t = ctx.resolveType !== undefined ? ctx.resolveType(raw) : raw;
  switch (t.kind) {
    case "TypeBrand":
    case "TypeConstArg":
    case "TypeDyn":
      return null;
    case "TypeSlice":
    case "TypeFn":
      return { size: 2 * P, align: P };
    case "TypeRef": {
      const innerRaw = t.inner.kind === "TypeNullable" ? t.inner.inner : t.inner;
      const inner = ctx.resolveType !== undefined ? ctx.resolveType(innerRaw) : innerRaw;
      // closure_box: heap fn(...) -> ... / gc fn(...) -> ... => { ptr, drop_fn, size } = 3 * P
      if ((t.ctor === "heap" || t.ctor === "gc") && !t.params.includes("weak") && inner.kind === "TypeFn") {
        return { size: 3 * P, align: P };
      }
      // dyn_object: heap dyn Trait / gc dyn Trait / borrow dyn Trait => 2 * P
      if (inner.kind === "TypeDyn") {
        return { size: 2 * P, align: P };
      }
      // arena_ref(T): arena('a) str => 3 * P (24B on 64-bit); arena('a) T => 2 * P (16B on 64-bit)
      if (t.ctor === "arena") {
        if (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "str") {
          return { size: 3 * P, align: P };
        }
        if (evalLayout(inner, ctx, typeParams, seen) === null) return null;
        return { size: 2 * P, align: P };
      }
      // gc_weak(T): gc(weak) T => 1 * P (8B on 64-bit)
      if (t.ctor === "gc" && t.params.includes("weak")) {
        if (evalLayout(inner, ctx, typeParams, seen) === null) return null;
        return { size: P, align: P };
      }
      return { size: P, align: P };
    }
    case "TypeNullable": {
      // 非空指针 / 函数引用走空指针位优化，与内层同宽
      if (t.inner.kind === "TypeRef" || t.inner.kind === "TypeFn") {
        return evalLayout(t.inner, ctx, typeParams, seen);
      }
      const inner = evalLayout(t.inner, ctx, typeParams, seen);
      if (inner === null) return null;
      const align = Math.max(1, inner.align);
      const size = alignUp(alignUp(1, inner.align) + inner.size, align);
      return { size, align };
    }
    case "TypeResult": {
      // result(T, E): void ! E => 2 * P (16B on 64-bit); T ! E => alignUp(max(size(T), 2*P) + P, max(align(T), P))
      const okResolved = ctx.resolveType !== undefined ? ctx.resolveType(t.ok) : t.ok;
      if (okResolved.kind === "TypeName" && okResolved.path.length === 1 && okResolved.path[0] === "void") {
        return { size: 2 * P, align: P };
      }
      const ok = evalLayout(okResolved, ctx, typeParams, seen);
      if (ok === null) return null;
      const align = Math.max(P, ok.align);
      const maxPayload = Math.max(ok.size, 2 * P);
      return { size: alignUp(maxPayload + P, align), align };
    }
    case "TypeArray": {
      const n = evalArrayLen(t, ctx, typeParams, seen);
      if (n === null) return null;
      const elem = evalLayout(t.elem, ctx, typeParams, seen);
      if (elem === null) return null;
      return { size: n * elem.size, align: elem.align };
    }
    case "TypeTuple": {
      if (t.items.length === 0) return { size: 0, align: 1 };
      let offset = 0;
      let maxAlign = 1;
      for (const item of t.items) {
        const l = evalLayout(item, ctx, typeParams, seen);
        if (l === null) return null;
        offset = alignUp(offset, l.align) + l.size;
        if (l.align > maxAlign) maxAlign = l.align;
      }
      return { size: alignUp(offset, maxAlign), align: maxAlign };
    }
    case "TypeName": {
      const declName = t.path[t.path.length - 1] ?? "";
      if (declName === "void" || declName === "never") return null;
      if (typeParams.has(declName)) return null;
      if (declName === "isize" || declName === "usize") {
        return { size: P, align: P };
      }
      if (declName === "str" || declName === "literal" || declName === "String" || declName === "AnyError") {
        return { size: 2 * P, align: P };
      }
      if (declName === "Ordering") {
        return { size: 1, align: 1 };
      }
      if (declName === "FiberLocal" || declName === "ThreadLocal") {
        const arg = lastTypeArgs(t)[0];
        if (arg !== undefined && evalLayout(arg, ctx, typeParams, seen) === null) return null;
        return { size: 4, align: 4 };
      }
      const scalar = SCALAR_LAYOUT[declName];
      if (scalar !== undefined) return scalar;
      if (declName === "Vec" || declName === "SlotBuf" || declName === "BumpArena") {
        const args = lastTypeArgs(t);
        for (const a of args) {
          if (a.kind !== "TypeBrand" && evalLayout(a, ctx, typeParams, seen) === null) return null;
        }
        return { size: 3 * P, align: P };
      }
      if (declName === "SlotPut") {
        const arg = lastTypeArgs(t)[0];
        const el = arg !== undefined ? evalLayout(arg, ctx, typeParams, seen) : { size: P, align: P };
        if (el === null) return null;
        const maxAlign = Math.max(P, el.align);
        const maxPayload = Math.max(P, el.size);
        return { size: alignUp(alignUp(1, maxAlign) + maxPayload, maxAlign), align: maxAlign };
      }
      if (declName === "Range" || declName === "RangeInclusive") {
        const arg = lastTypeArgs(t)[0];
        const el = arg !== undefined ? evalLayout(arg, ctx, typeParams, seen) : { size: P, align: P };
        if (el === null) return null;
        return { size: el.size * 2, align: el.align };
      }
      if (
        declName === "BoundsError" ||
        declName === "CastError" ||
        declName === "StrError" ||
        declName === "ArenaError" ||
        declName === "HandleError" ||
        ctx.errors.has(declName)
      ) {
        return { size: 2 * P, align: P };
      }
      if (seen.has(declName)) return { size: P, align: P };
      const st = ctx.structs.get(declName);
      if (st !== undefined) {
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        st.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        const fields = st.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
        if (fields.length === 0) return { size: 0, align: 1 };
        seen.add(declName);
        let offset = 0;
        let maxAlign = 1;
        for (const f of fields) {
          const fl = evalLayout(substTypeExpr(f.type, env), ctx, typeParams, seen);
          if (fl === null) {
            seen.delete(declName);
            return null;
          }
          offset = alignUp(offset, fl.align) + fl.size;
          if (fl.align > maxAlign) maxAlign = fl.align;
        }
        seen.delete(declName);
        return { size: alignUp(offset, maxAlign), align: maxAlign };
      }
      const en = ctx.enums.get(declName);
      if (en !== undefined) {
        const args = lastTypeArgs(t);
        const env = new Map<string, TypeExpr>();
        en.typeParams.forEach((tp, i) => {
          if (args[i] !== undefined) env.set(tp.name, args[i]!);
        });
        seen.add(declName);
        let maxPayloadSize = 0;
        let maxAlign = 4;
        for (const v of en.variants) {
          const types = v.tuplePayload ?? v.recordPayload?.map((f) => f.type) ?? [];
          let vOffset = 0;
          for (const pt of types) {
            const pl = evalLayout(substTypeExpr(pt, env), ctx, typeParams, seen);
            if (pl === null) {
              seen.delete(declName);
              return null;
            }
            vOffset = alignUp(vOffset, pl.align) + pl.size;
            if (pl.align > maxAlign) maxAlign = pl.align;
          }
          if (vOffset > maxPayloadSize) maxPayloadSize = vOffset;
        }
        seen.delete(declName);
        if (maxPayloadSize === 0) return { size: 4, align: 4 };
        const total = alignUp(alignUp(4, maxAlign) + maxPayloadSize, maxAlign);
        return { size: total, align: maxAlign };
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
      const valStr = n !== null ? String(n) : t.expr.kind === "LiteralExpr" ? t.expr.value : "const";
      return { pkgModKey: "builtin", canonicalKey: valStr };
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
        return { pkgModKey: "builtin", canonicalKey: `handle<${full(t.inner)}>` };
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
      const pkgModKey =
        ctx.ownerPkgMod?.(declName) ??
        (t.path.length > 1 ? `<main>::${t.path.slice(0, -1).join(".")}` : (ctx.pkgModPrefix ?? "<main>"));
      return { pkgModKey, canonicalKey: `${declName}${argsSuffix}` };
    }
  }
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
