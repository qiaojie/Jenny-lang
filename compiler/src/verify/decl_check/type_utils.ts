
import {
  type ErrorSpec,
  type Expr,
  type Shell,
  type ShellArm,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  shellOf,
  typeChildren,
  NON_CHILD_KEYS,
  SYNTAX_MARK_KEYS,
  type ReturnSpec,
} from "../../core/ast.ts";
import { nomName } from "../../sema/type_names.ts";
import {
  concreteAssocProjDeclSegs,
  concreteAssocProjHostName,
  isAbstractAssocProj,
  isConcreteAssocProj,
  replaceProjHead,
  substTypeParamsStatic,
  type ProjTraitLookup,
} from "../../sema/type_subst.ts";
import { NOMINAL_BUILTIN_TYPES, OPAQUE_BUILTIN_STRUCTS, BUILTIN_ERRORS_ACTIVE } from "../../sema/builtins.ts";
import { BASE_BUILTIN_INDEX, builtinHostKeyAndArgs, lookupBuiltinOperator } from "../../sema/builtin_index.ts";
import { type SourceSpan } from "../../frontend/span.ts";
import { type CoreType } from "../../core/types.ts";
import { OWNER_HANDLE_METHODS, WEAK_HANDLE_METHODS } from "../handle_builtins.ts";

/** S1-7：错误类型自动合成、impl 中禁止手写的合成方法族（`message` 不在内，可覆写） */
export const SYNTH_ERROR_METHODS: readonly string[] = ["format", "declared_message", "into_parent", "variant_name", "error_code", "to_any_error"] as const;

export const INT_BYTES: Readonly<Record<string, number>> = {
  i8: 1, u8: 1, bool: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, char: 4,
  i64: 8, u64: 8, f64: 8, isize: 8, usize: 8,
};

export const INT_RANGES: Readonly<Record<string, readonly [bigint, bigint]>> = {
  i8: [-128n, 127n], i16: [-32768n, 32767n], i32: [-2147483648n, 2147483647n],
  i64: [-9223372036854775808n, 9223372036854775807n],
  isize: [-9223372036854775808n, 9223372036854775807n],
  u8: [0n, 255n], u16: [0n, 65535n], u32: [0n, 4294967295n],
  u64: [0n, 18446744073709551615n], usize: [0n, 18446744073709551615n],
};

/** 按目标指针字长展开 isize / usize 透明目标别名（R02 §1；默认 8 字节 64 位） */
export const targetAliasOf = (n: string, ptrBytes: 4 | 8 = 8): string => {
  if (n === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (n === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return n;
};

/** R19 §5.1：判定类型实参是否引用了外层普通泛型的未具体化类型或常量形参（供调用点与函数作值点共用） */
export function typeUsesOuterGeneric(
  typeParams: ReadonlyMap<string, unknown>,
  constParams: ReadonlyMap<string, unknown>,
  t: TypeExpr,
): boolean {
  if (t.kind === "TypeName") {
    const n = nomName(t);
    if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && (typeParams.has(n) || constParams.has(n))) {
      return true;
    }
    return t.segArgs.some((seg) => seg.some((a) => typeUsesOuterGeneric(typeParams, constParams, a)));
  }
  if (t.kind === "TypeNullable" || t.kind === "TypeRef") return typeUsesOuterGeneric(typeParams, constParams, t.inner);
  if (t.kind === "TypeArray" || t.kind === "TypeSlice") return typeUsesOuterGeneric(typeParams, constParams, t.elem);
  if (t.kind === "TypeTuple") return t.items.some((x) => typeUsesOuterGeneric(typeParams, constParams, x));
  if (t.kind === "TypeFn") return t.params.some((x) => typeUsesOuterGeneric(typeParams, constParams, x)) || typeUsesOuterGeneric(typeParams, constParams, t.ret.type);
  if (t.kind === "TypeResult") return typeUsesOuterGeneric(typeParams, constParams, t.ok);
  if (t.kind === "TypeDyn") return typeUsesOuterGeneric(typeParams, constParams, t.target);
  if (t.kind === "TypeConstArg") {
    const hasConstP = (node: unknown): boolean => {
      if (node === null || typeof node !== "object") return false;
      if (Array.isArray(node)) return node.some(hasConstP);
      const rec = node as Record<string, unknown>;
      if (rec.kind === "IdentExpr" && typeof rec.name === "string" && constParams.has(rec.name)) return true;
      return Object.entries(rec).some(([k, v]) => !NON_CHILD_KEYS.has(k) && hasConstP(v));
    };
    return hasConstP(t.expr);
  }
  return false;
}

/** 按目标指针字长取标量字节宽（32 位下 isize/usize 为 4 字节） */
export const intBytesOf = (n: string, ptrBytes: 4 | 8 = 8): number | undefined => {
  if (ptrBytes === 4 && (n === "isize" || n === "usize")) return 4;
  return INT_BYTES[n];
};

/** 按目标指针字长取整型闭区间范围（32 位下 isize/usize 为 i32/u32 范围） */
export const intRangesOf = (n: string, ptrBytes: 4 | 8 = 8): readonly [bigint, bigint] | undefined => {
  if (ptrBytes === 4) {
    if (n === "isize") return INT_RANGES["i32"];
    if (n === "usize") return INT_RANGES["u32"];
  }
  return INT_RANGES[n];
};

export const FLOATS: ReadonlySet<string> = new Set(["f32", "f64"]);

export const SCALARS: ReadonlySet<string> = new Set([...Object.keys(INT_BYTES), ...FLOATS]);

export const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName", "TypeNullable", "TypeRef", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn", "TypeResult", "TypeConstArg",
]);

export const EXPR_KINDS: ReadonlySet<string> = new Set([
  "LiteralExpr", "InterpStringExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr",
  "UnaryExpr", "OwnExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "CallExpr",
  "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "AwaitExpr", "CastExpr",
  "CatchExpr", "IfExpr", "MatchExpr", "ClosureExpr", "ConstructExpr",
  "NewExpr", "ArrayLitExpr", "TupleExpr", "SpinExpr", "ConstBlockExpr", "TypeQueryExpr", "ErrorExpr",
]);

export const ALLOWED_OPERATORS: ReadonlySet<string> = new Set([
  "+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", "~", "==", "[]", "[]=",
]);

export const BINARY_ARITH_BIT_OPS: ReadonlySet<string> = new Set([
  "+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>",
]);

/**
 * P-31（退役原临时措施 `T11` `builtinLacksBinaryOp`）：统一查询 `BASE_BUILTIN_INDEX.operators` 判断内建类型或类型构造器是否缺少二元算术/位/移位算符。
 * - `heap T` 返回 `false`（交由 `E0216` 提示显式解引用）；
 * - 用户名义类型与类型形参返回 `false`（交由 `opCallOf` 的 `missing` 分支报 `E0339`）；
 * - `void` / `never` 及 `builtinHostKeyAndArgs` 返回 `null` 的非名义构造器（`TypeTuple`、`TypeFn` 等）按“无算符”返回 `true`。
 */
export function builtinLacksOperator(t: TypeExpr, op: string): boolean {
  if (t.kind === "TypeRef" && t.ctor === "heap") return false;
  if (t.kind === "TypeConstArg") return false;
  if (t.kind === "TypeName") {
    const tname = nomName(t);
    if (tname === "void" || tname === "never") return true;
    const isBuiltin =
      BUILTIN_HOSTS.has(tname) ||
      NOMINAL_BUILTIN_TYPES.has(tname) ||
      SCALARS.has(tname) ||
      BASE_BUILTIN_INDEX.operators[tname] !== undefined;
    if (!isBuiltin) return false;
    return lookupBuiltinOperator(tname, op, 2) === undefined;
  }
  const h = builtinHostKeyAndArgs(t as unknown as import("../../frontend/surface_ast.ts").TypeExpr);
  if (h === null) return true;
  return lookupBuiltinOperator(h.host, op, 2) === undefined;
}

/** 仍未归一的具体宿主关联类型投影（Holder.Item / Foo<i64>.Item / i64.Item 等）：绝不能退化为宿主名义类型，必须失败关闭 */
export function isUnresolvedConcreteProj(t: TypeExpr): boolean {
  if (t.kind !== "TypeName") return false;
  if (isConcreteAssocProj(t)) return true;
  if (t.declKey === undefined && t.path.length >= 2) {
    const h = t.path[0]!;
    if (SCALARS.has(h) || STR_NAMES.has(h) || BUILTIN_HOSTS.has(h)) return true;
  }
  return false;
}

/**
 * 类型集候选集（用户算符调用统一判定设计卡 §3.6）：键是规范化候选的身份键（next/01 §3.3 `CanonicalTypeKey`），值是完整类型。
 * 名字视图 `candHeads` 与旧表示（类型头名集合）逐元素相同，非算符消费方经它取名字（台账 D189 待改按完整类型判）。
 */
export type CandSet = ReadonlyMap<string, TypeExpr>;

export function candHeads(cs: CandSet): ReadonlySet<string> {
  return new Set([...cs.values()].map(typeHeadName));
}

/** 候选集的完整类型列表（台账 D189：判 trait 满足、实参准入、成员存在都按完整类型，不按头名重建） */
export function candTypes(cs: CandSet): readonly TypeExpr[] {
  return [...cs.values()];
}

export function candHeadsOpt<N extends null | undefined>(cs: CandSet | N): ReadonlySet<string> | N {
  return cs === null || cs === undefined ? (cs as N) : candHeads(cs);
}

// ---------------- 类型小工具 ----------------

/** 占位类型：实参/位置存在声明类型但推导不可见 → 不报 E0312、不做 E0313（Q4 口径） */
export const OPAQUE_SPAN: SourceSpan = { file: "", startLine: 0, startCol: 0, endLine: 0, endCol: 0 };

/** skip() 定位：file:line:col */
export function siteOf(s: SourceSpan): string {
  return `${s.file}:${s.startLine}:${s.startCol}`;
}

export const OPAQUE: TypeExpr = { kind: "TypeName", path: ["<opaque>"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

export const I64: TypeExpr = { kind: "TypeName", path: ["i64"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

export const ISIZE: TypeExpr = { kind: "TypeName", path: ["isize"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

export const USIZE: TypeExpr = { kind: "TypeName", path: ["usize"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

export const U64: TypeExpr = { kind: "TypeName", path: ["u64"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

export const BOOL: TypeExpr = { kind: "TypeName", path: ["bool"], segArgs: [[]], span: OPAQUE_SPAN } as TypeExpr;

// core/01 §1.2：不能以 T{…} 构造的已知头；其余未解析头按 Q4 不透明（验收 B4）
export const NONCONSTRUCTIBLE_HEADS: ReadonlySet<string> = new Set([
  ...SCALARS, "str", "literal", "void", "never", "Result", "Option", ...OPAQUE_BUILTIN_STRUCTS,
]);

export function substSelf(t: TypeExpr | null, selfT: TypeExpr, selfTraitKey?: string): TypeExpr | null {
  if (t === null) return null;
  switch (t.kind) {
    case "TypeName": {
      const subArgs = t.segArgs.map((args) => args.map((a) => substSelf(a, selfT, selfTraitKey) ?? a));
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && t.path[0] === "Self") {
        return selfT;
      }
      if (t.declKey === undefined && t.path.length >= 2 && t.path[0] === "Self") {
        return replaceProjHead(t, selfT, subArgs, t.projTrait ?? selfTraitKey);
      }
      return {
        ...t,
        segArgs: subArgs,
      };
    }
    case "TypeNullable":
      return { ...t, inner: substSelf(t.inner, selfT, selfTraitKey) ?? t.inner };
    case "TypeRef":
      return { ...t, inner: substSelf(t.inner, selfT, selfTraitKey) ?? t.inner };
    case "TypeArray":
      return { ...t, elem: substSelf(t.elem, selfT, selfTraitKey) ?? t.elem };
    case "TypeSlice":
      return { ...t, elem: substSelf(t.elem, selfT, selfTraitKey) ?? t.elem };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substSelf(x, selfT, selfTraitKey) ?? x) };
    case "TypeResult":
      return { ...t, ok: substSelf(t.ok, selfT, selfTraitKey) ?? t.ok };
    // S5b0（S5 设计 §3.2 第 1 条）：fn 类型与 dyn 目标里的 Self 同样代入
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSelf(p, selfT, selfTraitKey) ?? p),
        ret: { ...t.ret, type: substSelf(t.ret.type, selfT, selfTraitKey) ?? t.ret.type },
      };
    case "TypeDyn": {
      const target = substSelf(t.target, selfT, selfTraitKey);
      return target !== null && target.kind === "TypeName" ? { ...t, target } : t;
    }
    default:
      return t;
  }
}

export function containsTypeParam(t: TypeExpr, typeParams: ReadonlySet<string>): boolean {
  if (typeParams.size === 0) return false;
  if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && typeParams.has(t.path[0])) return true;
  if (t.kind === "TypeDyn") return t.target.segArgs.some((args) => args.some((a) => containsTypeParam(a, typeParams)));
  return typeChildren(t).some((c) => containsTypeParam(c, typeParams));
}

export function scalarOf(t: TypeExpr | null): string | null {
  if (t === null || t.kind !== "TypeName") return null;
  return t.path.length === 1 && t.segArgs[0].length === 0 ? t.path[0] : null;
}

/** 末段名（显示用；类型身份看 `keyOf` / `tname`） */
export function lastSeg(t: TypeName): string {
  return t.path[t.path.length - 1];
}

export function isRefCtor(t: TypeExpr): t is Extract<TypeExpr, { kind: "TypeRef" }> {
  return t.kind === "TypeRef";
}

/**
 * next/00 §1.7.1 第 1 条（台账 D25，2026-11-09 用户裁定）：这些引用构造器的直接内层不得为 `T?`（含分组、别名展开后）。
 * `shared(m)` 是锁保护的可空槽位、`raw` 属阶段 4，不在此列。内层是 `dyn P?` 的由 E0302 报，不重复。
 */
export const NO_NULLABLE_INNER: ReadonlySet<string> = new Set(["heap", "gc", "arena", "handle", "borrow"]);

export function nullableInner(ctor: string, inner: TypeExpr): boolean {
  return NO_NULLABLE_INNER.has(ctor) && inner.kind === "TypeNullable" && inner.inner.kind !== "TypeDyn";
}

export function typeHeadName(t: TypeExpr): string {
  switch (t.kind) {
    case "TypeName": {
      if (isAbstractAssocProj(t)) return t.path.join(".");
      const segs = concreteAssocProjDeclSegs(t);
      if (segs !== null) return `${concreteAssocProjHostName(t, segs)}.${t.path.slice(segs).join(".")}`;
      return nomName(t);
    }
    case "TypeRef": return t.ctor;
    case "TypeArray": return "array";
    case "TypeSlice": return "slice";
    case "TypeTuple": return "tuple";
    case "TypeNullable": return "nullable";
    case "TypeFn": return "fn";
    case "TypeDyn": return "dyn";
    case "TypeResult": return "result";
    case "TypeConstArg": return "const";
  }
}

/** CoreType → TypeExpr（内建签名代入；推不出 → null） */
export function coreToTypeExpr(
  t: CoreType,
  targs: readonly TypeExpr[],
  typeParams: readonly string[],
  span: SourceSpan,
  depth = 0,
): TypeExpr | null {
  if (depth > 6) return null;
  switch (t.kind) {
    case "name": {
      if ((t.name === "<raw>" || t.name === "<raw_mut>") && t.args.length === 1) {
        const inner = coreToTypeExpr(t.args[0]!, targs, typeParams, span, depth + 1);
        if (inner === null) return null;
        return {
          kind: "TypeRef",
          ctor: "raw",
          params: t.name === "<raw_mut>" ? ["mut"] : [],
          inner,
          span,
        } as TypeExpr;
      }
      const gi = typeParams.indexOf(t.name);
      // S2.1b-3：泛型实参推不出时回退为类型形参名占位（compat 按未知名放行），保住 Vec<T> 这类返回形状
      if (gi >= 0) return targs[gi] ?? ({ kind: "TypeName", path: [t.name], segArgs: [[]], span } as TypeExpr);
      const args = t.args.map((a) => coreToTypeExpr(a, targs, typeParams, span, depth + 1));
      if (args.some((a) => a === null)) return null;
      return { kind: "TypeName", path: [t.name], segArgs: [args as TypeExpr[]], span } as TypeExpr;
    }
    case "nullable": {
      const i = coreToTypeExpr(t.inner, targs, typeParams, span, depth + 1);
      return i === null ? null : ({ kind: "TypeNullable", inner: i, span } as TypeExpr);
    }
    case "slice": {
      const e = coreToTypeExpr(t.elem, targs, typeParams, span, depth + 1);
      return e === null ? null : ({ kind: "TypeSlice", ...(t.mutable ? { mutable: true } : {}), elem: e, span } as TypeExpr);
    }
    case "array": {
      const e = coreToTypeExpr(t.elem, targs, typeParams, span, depth + 1);
      return e === null ? null : ({ kind: "TypeArray", len: t.len ?? "0", elem: e, span } as TypeExpr);
    }
    case "tuple": {
      const items = t.items.map((i) => coreToTypeExpr(i, targs, typeParams, span, depth + 1));
      return items.some((i) => i === null) ? null : ({ kind: "TypeTuple", items: items as TypeExpr[], span } as TypeExpr);
    }
    case "unknown":
      // S2.1b-3：内建关联签名中未实例化的 T → <opaque>（compat 按未知名放行，保住 Vec<T> 形状）
      return { kind: "TypeName", path: ["<opaque>"], segArgs: [[]], span } as TypeExpr;
    default: return null;
  }
}

export function coreToTypeExprOpt(
  t: CoreType | null,
  targs: readonly TypeExpr[],
  typeParams: readonly string[],
  span: SourceSpan,
): TypeExpr | null {
  return t === null ? null : coreToTypeExpr(t, targs, typeParams, span);
}

// ---------------- 字面量求值 ----------------

export function exactInFloat(v: bigint, name: string): boolean {
  const n = Number(v);
  if (!Number.isFinite(n)) return false;
  if (name === "f64") return BigInt(Math.trunc(n)) === v;
  return Math.fround(n) === n;
}

// ============================================================================
// S1.3：trait 结构校验——覆盖（E0511）、里氏契约（E0507/E0508）
// ============================================================================

/** 节点规范化串：忽略 span 的对象树深序列化，供签名/契约文本比较 */
export function keyOf(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(keyOf).join(",")}]`;
  const o = x as Record<string, unknown>;
  // 台账 D23：结构比较跳过 `grouped`、`pipe`（括号透明，D12）——`requires (k) > -1` 与 `requires k > -1` 同键
  return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k) && !SYNTAX_MARK_KEYS.has(k)).sort().map((k) => `${k}:${keyOf(o[k])}`).join(",")}}`;
}

export const substTypeParams = (
  t: TypeExpr,
  params: readonly TypeParam[],
  args: readonly TypeExpr[],
  projTraitLookup?: ProjTraitLookup,
): TypeExpr => substTypeParamsStatic(t, params, args, projTraitLookup);

export const wrapBuiltinRet = (okRet: TypeExpr | null, err: string | null, span: SourceSpan): TypeExpr | null => {
  if (err === null) return okRet;
  const ok = okRet ?? ({ kind: "TypeName", path: ["void"], segArgs: [[]], span } as TypeExpr);
  return {
    kind: "TypeResult",
    ok,
    error: {
      kind: "ErrorSingle",
      target: { kind: "TypeName", path: [err], segArgs: [[]], span },
      span,
    },
    span,
  } as TypeExpr;
};

/**
 * 句柄的内建方法（闭集，next/05 §1.4、§2.2、§2.3，登记在 next/10 表 4）：`weak`（只有主柄）、`get`、`get_mut`、`is_borrowed`、`eq`（只有弱柄，C15 规范化判等）。
 * 句柄不自动脱壳（P20-R4）：除此之外的成员都不存在（调用方报 E0339）。成员查找与签名推导共用这一处
 */
export const handleMethodSig = (h: Extract<TypeExpr, { kind: "TypeRef" }>, name: string, span: SourceSpan): { params: readonly (TypeExpr | null)[]; paramModes: readonly ("mut" | "own" | null)[]; ret: TypeExpr | null } | null => {
  const own = h.params.includes("own");
  const m = (own ? OWNER_HANDLE_METHODS : WEAK_HANDLE_METHODS).find((x) => x.name === name);
  if (m === undefined) return null;
  const guard = (params: readonly string[]): TypeExpr => ({ kind: "TypeRef", ctor: "borrow", params, inner: h.inner, span } as TypeExpr);
  const bool = { kind: "TypeName", path: ["bool"], segArgs: [[]], span } as TypeExpr;
  const ret: TypeExpr | null =
    m.ret === "weak" ? ({ kind: "TypeRef", ctor: "handle", params: [], inner: h.inner, span } as TypeExpr)
    : m.ret === "guard" ? wrapBuiltinRet(guard([]), "HandleError", span)
    : m.ret === "guard_mut" ? wrapBuiltinRet(guard(["mut"]), "HandleError", span)
    : bool;
  return { params: m.otherArg ? [h] : [], paramModes: m.otherArg ? [null] : [], ret };
};

export const substSelfOrName = (t: TypeExpr | null, fromName: string, toType: TypeExpr): TypeExpr | null => {
  if (t === null) return null;
  if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
    if (t.path[0] === "Self" || t.path[0] === fromName) return toType;
  }
  if (t.kind === "TypeNullable") {
    return { ...t, inner: substSelfOrName(t.inner, fromName, toType) ?? t.inner };
  }
  if (t.kind === "TypeResult") {
    return { ...t, ok: substSelfOrName(t.ok, fromName, toType) ?? t.ok };
  }
  if (t.kind === "TypeSlice") {
    return { ...t, elem: substSelfOrName(t.elem, fromName, toType) ?? t.elem };
  }
  if (t.kind === "TypeArray") {
    return { ...t, elem: substSelfOrName(t.elem, fromName, toType) ?? t.elem };
  }
  return t;
};

/** 调用签名（参数类型 + 返回类型；self 形参已剔除）；自由函数 / impl 方法 / 变体载荷 / 内建 */
/** 调用结果的完整类型：`T ! E` 包成 TypeResult，未处理的错误才会在 §1.4 位置被查出。 */
export const fullRet = (r: ReturnSpec | null | undefined, span: SourceSpan): TypeExpr | null => {
  // S2.1b-3：无 `->` 标注 = void 返回（surface/01 §2）——不给 null 让调用点按「推不出」兜底
  if (r === null || r === undefined) return { kind: "TypeName", path: ["void"], segArgs: [[]], span } as TypeExpr;
  if (r.error !== null && r.error !== undefined && r.type !== null) {
    return { kind: "TypeResult", ok: r.type, error: r.error, span } as TypeExpr;
  }
  return r.type;
};

/** 接收者的标签键（诊断文案、实例化标签；内建方法表的宿主键同此口径） */
export const recvKeyOf = (bt: TypeExpr | null | undefined): string | null => {
  if (bt?.kind === "TypeName") {
    if (isConcreteAssocProj(bt) || isAbstractAssocProj(bt)) return null;
    return nomName(bt);
  }
  if (bt?.kind === "TypeSlice") return bt.mutable ? "mut []T" : "[]T";
  if (bt?.kind === "TypeArray") return "[N]T";
  if (bt?.kind === "TypeNullable") return "T?";
  if (bt?.kind === "TypeDyn") return "dyn";
  return null;
};

export const BUILTIN_HOSTS: ReadonlySet<string> = new Set([
    "Vec", "SlotBuf", "SlotPut", "InlineBuf", "String", "StringBuf", "str", "literal", "AnyError", "BumpArena",
    "Range", "RangeInclusive", "Ordering", "FaultCode", ...BUILTIN_ERRORS_ACTIVE.map((e) => e.name), ...SCALARS,
]);

export const nameTy = (n: string, span: SourceSpan): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [[]], span } as TypeName);

/** 可窄化位置的路径键：`p`、`self.f`、`p.a.b`；其余表达式不窄化（设计卡 §3.6 迭代实现防深字段链爆栈）。 */
export function placeKey(e: Expr): string | null {
  if (e.kind === "IdentExpr") return e.name;
  if (e.kind === "SelfExpr") return "self";
  if (e.kind !== "FieldExpr") return null;
  const parts: string[] = [];
  let cur: Expr = e;
  while (cur.kind === "FieldExpr") {
    parts.push(cur.name);
    cur = cur.target;
  }
  const base = cur.kind === "IdentExpr" ? cur.name : cur.kind === "SelfExpr" ? "self" : null;
  if (base === null) return null;
  parts.push(base);
  parts.reverse();
  return parts.join(".");
}

export const STR_NAMES: ReadonlySet<string> = new Set(["str", "String", "literal"]);

/** 错误规格的成员名（`"any"` = `! AnyError`） */
export const errorNamesOf = (e: ErrorSpec): readonly string[] | "any" =>
  e.kind === "ErrorAny" ? "any" : e.kind === "ErrorSingle" ? [nomName(e.target)] : e.targets.map((b) => nomName(b));

/** S2.1b-3：发散定型判定——`never` 在合流处被吸收（synth IfExpr/MatchExpr、compat） */
export const isNeverTy = (t: TypeExpr | null | undefined): boolean =>
  t !== null && t !== undefined && scalarOf(t) === "never";

export const NUMERIC_WANTS: ReadonlySet<string> = new Set([...Object.keys(INT_RANGES), "f32", "f64"]);

/**
 * S3-Spin-2（设计卡 FC-2）：含普通泛型 `@spin if` 的控制流壳统一拆解（不改动只读边界 `core/ast.ts`）。
 * `SpinExpr(form === "if")` 与 `IfExpr` 共享两臂（`then` 块 + `else` 块 / `else @spin if` 链 / `missing`），
 * 区别在于 `then` 臂作用域恒为 `{ kind: "outer" }`（类型谓词不引入运行期窄化或模式绑定）。
 */
export function exprShellOf(e: Expr): Shell | null {
  if (e.kind === "SpinExpr" && e.form === "if") {
    const el = e.elseBranch;
    const out: ShellArm[] = [{ kind: "block", block: e.then, scope: { kind: "outer" } }];
    if (el === null || el === undefined) out.push({ kind: "missing", span: e.span });
    else if (el.kind === "Block") out.push({ kind: "block", block: el, scope: { kind: "outer" } });
    else out.push({ kind: "expr", expr: el, scope: { kind: "outer" } });
    return { form: "if", scrutinee: null, arms: out };
  }
  return shellOf(e);
}
