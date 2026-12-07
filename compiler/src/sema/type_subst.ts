// ============================================================================
// sema/type_subst —— 纯类型别名展开、关联类型投影头替换与静态实参代换
//
// S2.6-1 从 verify/decl_check/type_utils.ts 完整迁出 7 个纯语义符号，零 verify/ 依赖。
// ============================================================================

import type {
  ErrorSpec,
  Expr,
  ImplDecl,
  TypeAliasDecl,
  TypeExpr,
  TypeName,
  TypeParam,
} from "../core/ast.ts";
import { nomName } from "./type_names.ts";

export function expandAliasWithMap(
  t: TypeExpr,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  seen: ReadonlySet<string> = new Set(),
  keyFn: (t: TypeName) => string = nomName,
): TypeExpr {
  const errSpec = (s: ErrorSpec): ErrorSpec => {
    const one = (n: TypeName): TypeName => {
      const x = expandAliasWithMap(n, typeAliases, seen, keyFn);
      return x.kind === "TypeName" ? x : n;
    };
    if (s.kind === "ErrorSingle") return { ...s, target: one(s.target) };
    if (s.kind === "ErrorUnion") return { ...s, targets: s.targets.map(one) };
    return s;
  };
  switch (t.kind) {
    case "TypeName": {
      const name = keyFn(t);
      // S5b0（S5 设计 §3.2）：全部路径段上的类型实参都展开，不只末段
      const segArgs = t.segArgs.map((sa) => sa.map((a) => expandAliasWithMap(a, typeAliases, seen, keyFn)));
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
        return expandAliasWithMap(body, typeAliases, nextSeen, keyFn);
      }
      if (segArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs };
    }
    case "TypeDyn": {
      const target = expandAliasWithMap(t.target, typeAliases, seen, keyFn);
      return target === t.target || target.kind !== "TypeName" ? t : { ...t, target };
    }
    case "TypeNullable":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen, keyFn) };
    case "TypeRef":
      return { ...t, inner: expandAliasWithMap(t.inner, typeAliases, seen, keyFn) };
    case "TypeArray":
    case "TypeSlice":
      return { ...t, elem: expandAliasWithMap(t.elem, typeAliases, seen, keyFn) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => expandAliasWithMap(x, typeAliases, seen, keyFn)) };
    case "TypeResult":
      return { ...t, ok: expandAliasWithMap(t.ok, typeAliases, seen, keyFn), error: errSpec(t.error) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => expandAliasWithMap(p, typeAliases, seen, keyFn)),
        ret: { ...t.ret, type: expandAliasWithMap(t.ret.type, typeAliases, seen, keyFn), error: t.ret.error === null ? null : errSpec(t.ret.error) },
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
/** 投影归属 trait 解析器：给定形参声明与关联类型名，按唯一约束展开入口求唯一声明该关联类型的 trait 唯一名 */
export type ProjTraitLookup = (tp: TypeParam, assocName: string) => string | undefined;

export function replaceProjHead(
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

export function intLitValue(raw: string): bigint | null {
  const s = raw.replace(/_/g, "");
  try { return BigInt(s); } catch { return null; }
}

/**
 * 展开 `ImplDecl` 的目标类型（D396 方案 A1 / R03 §1.5 IT-1(f) 唯一真值入口）：
 * 统一对 `d.forType ?? d.target` 展开类型别名（含多级别名、带参泛型别名与防环）。
 */
export function resolveImplTargetType(
  d: Pick<ImplDecl, "target" | "forType">,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  keyFn: (t: TypeName) => string = nomName,
): TypeExpr {
  const raw: TypeExpr = d.forType ?? d.target;
  if (typeAliases.size === 0) return raw;
  return expandAliasWithMap(raw, typeAliases, new Set(), keyFn);
}
