
import {
  type ErrorSpec,
  type Expr,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  typeChildren,
  NON_CHILD_KEYS,
  SYNTAX_MARK_KEYS,
  type ReturnSpec,
} from "../../core/ast.ts";
import { nomName } from "../type_names.ts";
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

export const FLOATS: ReadonlySet<string> = new Set(["f32", "f64"]);

export const SCALARS: ReadonlySet<string> = new Set([...Object.keys(INT_BYTES), ...FLOATS]);

export const TYPE_KINDS: ReadonlySet<string> = new Set([
  "TypeName", "TypeNullable", "TypeRef", "TypeArray", "TypeSlice", "TypeDyn", "TypeTuple", "TypeFn", "TypeResult", "TypeConstArg",
]);

export const EXPR_KINDS: ReadonlySet<string> = new Set([
  "LiteralExpr", "IdentExpr", "SelfExpr", "ResultExpr", "NullExpr", "OldExpr",
  "UnaryExpr", "OwnExpr", "BinaryExpr", "IsTestExpr", "DivergeExpr", "CallExpr",
  "IndexExpr", "FieldExpr", "OptChainExpr", "PropagateExpr", "AwaitExpr", "CastExpr",
  "CatchExpr", "IfExpr", "MatchExpr", "ClosureExpr", "ConstructExpr",
  "NewExpr", "ArrayLitExpr", "TupleExpr", "SpinExpr", "TypeQueryExpr", "ErrorExpr",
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

export function expandAliasWithMap(
  t: TypeExpr,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  seen: ReadonlySet<string> = new Set(),
): TypeExpr {
  const errSpec = (s: ErrorSpec): ErrorSpec => {
    const one = (n: TypeName): TypeName => {
      const x = expandAliasWithMap(n, typeAliases, seen);
      return x.kind === "TypeName" ? x : n;
    };
    if (s.kind === "ErrorSingle") return { ...s, target: one(s.target) };
    if (s.kind === "ErrorUnion") return { ...s, targets: s.targets.map(one) };
    return s;
  };
  switch (t.kind) {
    case "TypeName": {
      const name = nomName(t);
      // S5b0（S5 设计 §3.2）：全部路径段上的类型实参都展开，不只末段
      const segArgs = t.segArgs.map((sa) => sa.map((a) => expandAliasWithMap(a, typeAliases, seen)));
      const expandedArgs = segArgs[segArgs.length - 1] ?? [];
      // 别名按声明查：成员导入的 `AM`、模块限定的 `b.AM`、完整路径 `lib.b.AM` 指向同一个别名（写过身份的，路径全是“模块前缀 + 类型名”即是类型本身）
      const alias = t.path.length === 1 || (t.declKey !== undefined && t.declSegs === t.path.length) ? typeAliases.get(name) : undefined;
      if (alias !== undefined && !seen.has(name) && alias.targets.length === 1 && alias.typeParams.length === expandedArgs.length) {
        const nextSeen = new Set(seen);
        nextSeen.add(name);
        let body = alias.targets[0]!;
        if (alias.typeParams.length > 0) {
          body = substTypeParamsStatic(body, alias.typeParams, expandedArgs);
        }
        return expandAliasWithMap(body, typeAliases, nextSeen);
      }
      if (segArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs };
    }
    case "TypeDyn": {
      const target = expandAliasWithMap(t.target, typeAliases, seen);
      return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
    }
    case "TypeNullable":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen) };
    case "TypeRef":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen) };
    case "TypeArray":
    case "TypeSlice":
      return { ...t, elem: expandAliasWithMap(t.elem, typeAliases, seen) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => expandAliasWithMap(x, typeAliases, seen)) };
    case "TypeResult":
      return { ...t, ok: expandAliasWithMap(t.ok, typeAliases, seen), error: errSpec(t.error) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => expandAliasWithMap(p, typeAliases, seen)),
        ret: { ...t.ret, type: expandAliasWithMap(t.ret.type, typeAliases, seen), error: t.ret.error === null ? null : errSpec(t.ret.error) },
      };
    default:
      return t;
  }
}

/** 关联类型投影判定：未实例化抽象投影（T.Item / Self.Item / T.It.Item：无 declKey 且 path>=2）或具体投影（Holder.Item / Foo<i64>.Item：declSegs < path.length） */
export function isAbstractAssocProj(t: TypeExpr): boolean {
  return t.kind === "TypeName" && t.declKey === undefined && t.path.length >= 2;
}
export function isConcreteAssocProj(t: TypeExpr): boolean {
  return t.kind === "TypeName" && t.declKey !== undefined && t.declSegs !== undefined && t.declSegs < t.path.length;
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
/** 投影归属 trait 解析器：给定形参声明与关联类型名，按唯一约束展开入口求唯一声明该关联类型的 trait 唯一名 */
export type ProjTraitLookup = (tp: TypeParam, assocName: string) => string | undefined;

function replaceProjHead(
  t: TypeName,
  head: TypeExpr,
  restSegArgs: readonly (readonly TypeExpr[])[],
  projTrait?: string,
): TypeExpr {
  if (head.kind !== "TypeName") return { ...t, segArgs: restSegArgs };
  const headIsProj = isConcreteAssocProj(head) || isAbstractAssocProj(head);
  const nextTrait = headIsProj ? head.projTrait : (t.projTrait ?? projTrait);
  return {
    ...t,
    path: [...head.path, ...t.path.slice(1)],
    segArgs: [...head.segArgs, ...restSegArgs.slice(1)],
    declKey: head.declKey,
    declSegs: head.declKey !== undefined ? (head.declSegs ?? head.path.length) : undefined,
    ...(nextTrait !== undefined ? { projTrait: nextTrait } : {}),
  };
}

export function substTypeParamsStatic(
  t: TypeExpr,
  params: readonly TypeParam[],
  args: readonly TypeExpr[],
  projTraitLookup?: ProjTraitLookup,
): TypeExpr {
  if (params.length === 0 || args.length === 0) return t;
  switch (t.kind) {
    case "TypeName": {
      const subArgs = t.segArgs.map((sa) => sa.map((a) => substTypeParamsStatic(a, params, args, projTraitLookup)));
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const ti = params.findIndex((p) => p.name === t.path[0]);
        if (ti >= 0 && args[ti] !== undefined) return args[ti];
      }
      if (t.declKey === undefined && t.path.length >= 2) {
        const ti = params.findIndex((p) => !p.isConst && p.name === t.path[0]);
        if (ti >= 0 && args[ti] !== undefined) {
          const traitKey = t.projTrait ?? projTraitLookup?.(params[ti]!, t.path[1]!);
          return replaceProjHead(t, args[ti]!, subArgs, traitKey);
        }
      }
      return {
        ...t,
        segArgs: subArgs,
      };
    }
    case "TypeNullable":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args, projTraitLookup) };
    case "TypeRef":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args, projTraitLookup) };
    case "TypeArray": {
      const elem = substTypeParamsStatic(t.elem, params, args, projTraitLookup);
      const lenIdent = t.lenExpr?.kind === "IdentExpr" ? t.lenExpr.name : null;
      if (lenIdent !== null) {
        const ti = params.findIndex((p) => p.isConst && p.name === lenIdent);
        const ca0 = ti >= 0 ? args[ti] : undefined;
        if (ca0?.kind === "TypeConstArg") {
          // R3-B2：实参为另一常量形参名时 `len` 跟随新名（`N := M` 转发），否则 `compat` 比原文 `N`≠`M` 误拒
          // S5b0（S5 设计 §3.2“还要一起修的三处”第 2 条）：整数字面量实参统一写成十进制串（`0x10` → `16`）
          const litV = ca0.expr.kind === "LiteralExpr" && ca0.expr.litKind === "int" ? intLitValue(ca0.expr.value) : null;
          const litLen = litV !== null ? String(litV)
            : ca0.expr.kind === "LiteralExpr" ? ca0.expr.value
            : ca0.expr.kind === "IdentExpr" ? ca0.expr.name : t.len;
          return { ...t, len: litLen, lenExpr: ca0.expr, elem };
        }
        // R3-B2：`A<M>` 的 `M` 在类型实参位解析为 TypeName——常量形参名绑定同样要换名（否则 `h3` 的 `a.d` 保留 `[N]u8` 误拒）
        if (ca0?.kind === "TypeName" && ca0.path.length === 1) {
          const idE: Expr = { kind: "IdentExpr", name: ca0.path[0]!, span: ca0.span } as Expr;
          return { ...t, len: ca0.path[0]!, lenExpr: idE, elem };
        }
      }
      return { ...t, elem };
    }
    case "TypeSlice":
      return { ...t, elem: substTypeParamsStatic(t.elem, params, args, projTraitLookup) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substTypeParamsStatic(x, params, args, projTraitLookup)) };
    case "TypeResult":
      return { ...t, ok: substTypeParamsStatic(t.ok, params, args, projTraitLookup) };
    case "TypeFn":
      // R9-M5：fn 类型形参位同样代入（`ap<T>(g: fn(T) -> usize, …)` 的 g 在 T := i32 下是 `fn(i32) -> usize`）
      return {
        ...t,
        params: t.params.map((x) => substTypeParamsStatic(x, params, args, projTraitLookup)),
        ret: t.ret !== null ? { ...t.ret, type: substTypeParamsStatic(t.ret.type, params, args, projTraitLookup) } : t.ret,
      };
    default:
      return t;
  }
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
    case "TypeName":
      if (isAbstractAssocProj(t)) return t.path.join(".");
      if (isConcreteAssocProj(t)) return `${nomName(t)}.${t.path.slice(t.declSegs!).join(".")}`;
      return nomName(t);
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

/** decl 类型代入实参后是否出现 ref ctor 直接嵌套、直接内层 T?、可空 borrow 或（泛型别名展开时）引用构造器内层视图（E0305 判定） */
export function nestedRefAfterSubst(
  t: TypeExpr,
  subst: ReadonlyMap<string, TypeExpr>,
  depth = 0,
  isViewCheck?: (ty: TypeExpr) => boolean,
): boolean {
  if (depth > 8) return false;
  const unwrap = (x: TypeExpr): TypeExpr =>
    x.kind === "TypeName" && x.path.length === 1 && subst.has(x.path[0]) ? subst.get(x.path[0])! : x;
  if (isRefCtor(t)) {
    const inner = unwrap(t.inner);
    if (isRefCtor(inner)) return true;
    // D25：类型形参被代入成 `U?` 才算实例化产生的（定义里直接写出的 `heap T?` 已在定义处报 E0304）
    if (inner !== t.inner && nullableInner(t.ctor, inner)) return true;
    // P-33 Q4-A1 / §9.3：无约束泛型类型别名代入后，视图进入非 shared 引用构造器直接内层（排除 heap/gc dyn/fn 与 arena []T 切片本身）报 E0305；
    // 注：`type AP<T> = arena T` 代入 `AP<str>` 时 `inner !== t.inner` 触发 E0305（§9.6 #13），直接写的 `arena str` 满足 `inner === t.inner` 不触发；
    // `type AS<T> = arena []T` 代入 `AS<str>` 时 `t.inner` 是 TypeSlice（`inner === t.inner`），落到 walkTypes 展开检查报 E0327
    if (
      inner !== t.inner &&
      t.ctor !== "shared" &&
      !((t.ctor === "heap" || t.ctor === "gc") && (inner.kind === "TypeDyn" || inner.kind === "TypeFn")) &&
      !(t.ctor === "arena" && inner.kind === "TypeSlice") &&
      isViewCheck !== undefined &&
      isViewCheck(inner)
    ) {
      return true;
    }
    return nestedRefAfterSubst(t.inner, subst, depth + 1, isViewCheck);
  }
  switch (t.kind) {
    case "TypeName": {
      if (subst.has(t.path[t.path.length - 1]) && t.path.length === 1) {
        return nestedRefAfterSubst(subst.get(t.path[0])!, subst, depth + 1, isViewCheck);
      }
      return t.segArgs.some((args) => args.some((a) => nestedRefAfterSubst(a, subst, depth + 1, isViewCheck)));
    }
    case "TypeNullable": {
      // 裁定 P-20 第 6 项（禁止可空 guard）：类型形参被代入成 `borrow U` / `borrow(mut) U` 后得到外层 `borrow? U`（定义处直接写出的已在定义处报 E0304）
      const inner = unwrap(t.inner);
      if (inner !== t.inner && isRefCtor(inner) && inner.ctor === "borrow") return true;
      return nestedRefAfterSubst(t.inner, subst, depth + 1, isViewCheck);
    }
    case "TypeArray": case "TypeSlice": return nestedRefAfterSubst(t.elem, subst, depth + 1, isViewCheck);
    case "TypeResult": return nestedRefAfterSubst(t.ok, subst, depth + 1, isViewCheck);
    case "TypeTuple": return t.items.some((i) => nestedRefAfterSubst(i, subst, depth + 1, isViewCheck));
    case "TypeFn":
      return t.params.some((p) => nestedRefAfterSubst(p, subst, depth + 1, isViewCheck))
        || nestedRefAfterSubst(t.ret.type, subst, depth + 1, isViewCheck);
    default: return false;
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
      return e === null ? null : ({ kind: "TypeSlice", elem: e, span } as TypeExpr);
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

export function intLitValue(raw: string): bigint | null {
  const s = raw.replace(/_/g, "");
  try { return BigInt(s); } catch { return null; }
}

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
  if (okRet === null) return null;
  if (err === null) return okRet;
  return {
    kind: "TypeResult",
    ok: okRet,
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
export const handleMethodSig = (h: Extract<TypeExpr, { kind: "TypeRef" }>, name: string, span: SourceSpan): { params: readonly (TypeExpr | null)[]; ret: TypeExpr | null } | null => {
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
  return { params: m.otherArg ? [h] : [], ret };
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
  if (bt?.kind === "TypeSlice") return "[]T";
  if (bt?.kind === "TypeArray") return "[N]T";
  if (bt?.kind === "TypeNullable") return "T?";
  if (bt?.kind === "TypeDyn") return "dyn";
  return null;
};

export const BUILTIN_HOSTS: ReadonlySet<string> = new Set([
    "Vec", "SlotBuf", "SlotPut", "String", "str", "literal", "AnyError", "BumpArena",
    "Range", "RangeInclusive", "Ordering", "FaultCode", ...BUILTIN_ERRORS_ACTIVE.map((e) => e.name), ...SCALARS,
]);

export const nameTy = (n: string, span: SourceSpan): TypeExpr => ({ kind: "TypeName", path: [n], segArgs: [[]], span } as TypeName);

/** 可窄化位置的路径键：`p`、`self.f`、`p.a.b`；其余表达式不窄化。 */
export function placeKey(e: Expr): string | null {
  if (e.kind === "IdentExpr") return e.name;
  if (e.kind === "SelfExpr") return "self";
  if (e.kind === "FieldExpr") {
    const base = placeKey(e.target);
    return base === null ? null : `${base}.${e.name}`;
  }
  return null;
}

export const STR_NAMES: ReadonlySet<string> = new Set(["str", "String", "literal"]);

/** 错误规格的成员名（`"any"` = `! AnyError`） */
export const errorNamesOf = (e: ErrorSpec): readonly string[] | "any" =>
  e.kind === "ErrorAny" ? "any" : e.kind === "ErrorSingle" ? [nomName(e.target)] : e.targets.map((b) => nomName(b));

/** S2.1b-3：发散定型判定——`never` 在合流处被吸收（synth IfExpr/MatchExpr、compat） */
export const isNeverTy = (t: TypeExpr | null | undefined): boolean =>
  t !== null && t !== undefined && scalarOf(t) === "never";

export const NUMERIC_WANTS: ReadonlySet<string> = new Set([...Object.keys(INT_RANGES), "f32", "f64"]);
