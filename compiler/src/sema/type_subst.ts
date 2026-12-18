// ============================================================================
// sema/type_subst —— 纯类型别名展开、关联类型投影头替换与静态实参代换
//
// S2.6-1 从 verify/decl_check/type_utils.ts 完整迁出 7 个纯语义符号，零 verify/ 依赖。
// ============================================================================

import {
  NON_CHILD_KEYS,
  SYNTAX_MARK_KEYS,
  inherentMethodCoversTraitImpl,
  lastTypeArgs,
  moduleKeyOf,
  type AssocTypeBinding,
  type AssocTypeDecl,
  type Block,
  type CallInst,
  type Coercion,
  type ContractClause,
  type ErrorSpec,
  type Expr,
  type FnDecl,
  type ImplDecl,
  type Inst,
  type ModuleFile,
  type Pattern,
  type PatternTuple,
  type Stmt,
  type TraitDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
} from "../core/ast.ts";
import { hostOfImpl, isDropHook } from "../core/drop_hook.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  canonImplBoundsSuffix,
  expandAssocTypeBounds,
  expandTraitSupertraits,
  expandTypeParamConstraints,
  type BoundAliasContext,
} from "./bound_alias.ts";
import { BASE_BUILTIN_INDEX } from "./builtin_index.ts";
import {
  BUILTIN_ERRORS_ALL,
  BUILTIN_TRAITS,
  BUILTIN_TYPE_SET_ALIASES,
  BUILTIN_TYPES,
  INTERNAL_BUILTIN_TYPES,
  NOMINAL_BUILTIN_TYPES,
} from "./builtins.ts";
import { declKeyOfDecl, nomName, unameOfKey } from "./type_names.ts";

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

/**
 * 封闭内建具体关联类型宿主集合（单一真值源衍生：NOMINAL_BUILTIN_TYPES + BUILTIN_TYPES 去泛型参数并排除 void/never/trait/内部类型/类型集别名 + BUILTIN_ERRORS_ALL + BASE_BUILTIN_INDEX.decls.structs，零手写硬编码名单）。
 */
const BUILTIN_CONCRETE_ASSOC_HOSTS: ReadonlySet<string> = (() => {
  const out = new Set<string>();
  for (const n of NOMINAL_BUILTIN_TYPES) out.add(n);
  for (const entry of BUILTIN_TYPES) {
    for (const s of entry.names) {
      const base = s.includes("<") ? s.slice(0, s.indexOf("<")) : s;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base)) continue;
      if (base === "void" || base === "never" || base === "literal") continue;
      if (BUILTIN_TRAITS.has(base) || INTERNAL_BUILTIN_TYPES.has(base) || base in BUILTIN_TYPE_SET_ALIASES) continue;
      out.add(base);
    }
  }
  for (const e of BUILTIN_ERRORS_ALL) out.add(e.name);
  for (const s of Object.keys(BASE_BUILTIN_INDEX.decls.structs)) out.add(s);
  return out;
})();

/** 判定给定裸类型名是否属于封闭内建具体宿主集（如 `i64`/`isize`/`Vec`/`String`/`BumpArena`/`Ordering` 等） */
export function isBuiltinConcreteAssocHost(name: string): boolean {
  return BUILTIN_CONCRETE_ASSOC_HOSTS.has(name);
}

/**
 * 若 `t` 为具体关联类型投影，返回其宿主段数 `declSegs`（名义宿主 `declKey !== undefined && declSegs < path.length`，
 * 或内建具体宿主 `declKey === undefined && path.length >= 2 && isBuiltinConcreteAssocHost(path[0])` 返回 `1`）；否则返回 `null`。
 */
export function concreteAssocProjDeclSegs(t: TypeExpr): number | null {
  if (t.kind !== "TypeName") return null;
  if (t.declKey !== undefined) {
    return t.declSegs !== undefined && t.declSegs < t.path.length ? t.declSegs : null;
  }
  if (t.path.length >= 2 && isBuiltinConcreteAssocHost(t.path[0]!)) {
    return 1;
  }
  return null;
}

/** 关联类型投影判定：未实例化抽象投影（T.Item / Self.Item / T.It.Item：无 declKey、path>=2 且首段非内建具体宿主）或具体投影（Holder.Item / Foo<i64>.Item / i64.Unsigned） */
export function isAbstractAssocProj(t: TypeExpr): boolean {
  return t.kind === "TypeName" && t.declKey === undefined && t.path.length >= 2 && !isBuiltinConcreteAssocHost(t.path[0]!);
}
export function isConcreteAssocProj(t: TypeExpr): boolean {
  return concreteAssocProjDeclSegs(t) !== null;
}

/** 具体关联类型投影宿主唯一名（兼容内建具体宿主 `declKey === undefined` 且 `declSegs === undefined` 场景） */
export function concreteAssocProjHostName(t: TypeName, declSegs: number): string {
  return t.declKey !== undefined ? nomName(t) : t.path[declSegs - 1]!;
}
/** 投影归属 trait 解析器：给定形参声明与关联类型名，按唯一约束展开入口求唯一声明该关联类型的 trait 唯一名 */
export type ProjTraitLookup = (tp: TypeParam, assocName: string) => string | undefined;

export interface SubstTypeParamsOptions {
  /** 是否同时代换 `TypeConstArg` 与 `TypeArray.lenExpr` 中的复合常量泛型表达式（默认 `false` 保 `verify`/`frontend` 逐字不变） */
  readonly substConstArgs?: boolean;
}

export function replaceProjHead(
  t: TypeName,
  head: TypeExpr,
  restSegArgs: readonly (readonly TypeExpr[])[],
  projTrait?: string,
): TypeExpr {
  if (head.kind !== "TypeName") return { ...t, segArgs: restSegArgs };
  const headIsProj = isConcreteAssocProj(head) || isAbstractAssocProj(head);
  const nextTrait = headIsProj ? head.projTrait : (t.projTrait ?? projTrait);
  const headDeclSegs =
    head.declKey !== undefined
      ? (head.declSegs ?? head.path.length)
      : (head.path.length === 1 && isBuiltinConcreteAssocHost(head.path[0]!) ? 1 : undefined);
  return {
    ...t,
    path: [...head.path, ...t.path.slice(1)],
    segArgs: [...head.segArgs, ...restSegArgs.slice(1)],
    declKey: head.declKey,
    declSegs: headDeclSegs,
    ...(nextTrait !== undefined ? { projTrait: nextTrait } : {}),
  };
}

function substConstExprParams(
  e: Expr,
  params: readonly TypeParam[],
  args: readonly TypeExpr[],
  projTraitLookup?: ProjTraitLookup,
  opts?: SubstTypeParamsOptions,
): Expr {
  switch (e.kind) {
    case "IdentExpr": {
      const ti = params.findIndex((p) => p.isConst && p.name === e.name);
      if (ti >= 0 && args[ti] !== undefined) {
        const arg = args[ti]!;
        if (arg.kind === "TypeConstArg") return arg.expr;
        if (arg.kind === "TypeName" && arg.path.length === 1 && (arg.segArgs[0]?.length ?? 0) === 0) {
          return { kind: "IdentExpr", name: arg.path[0]!, span: arg.span };
        }
      }
      return e;
    }
    case "UnaryExpr": {
      const operand = substConstExprParams(e.operand, params, args, projTraitLookup, opts);
      return operand === e.operand ? e : { ...e, operand };
    }
    case "BinaryExpr": {
      const left = substConstExprParams(e.left, params, args, projTraitLookup, opts);
      const right = substConstExprParams(e.right, params, args, projTraitLookup, opts);
      return left === e.left && right === e.right ? e : { ...e, left, right };
    }
    case "TypeQueryExpr": {
      const targetType = substTypeParamsStatic(e.targetType, params, args, projTraitLookup, opts);
      return targetType === e.targetType ? e : { ...e, targetType };
    }
    case "CallExpr": {
      const callee = substConstExprParams(e.callee, params, args, projTraitLookup, opts);
      let changed = callee !== e.callee;
      const nextArgs = e.args.map((a) => {
        const v = substConstExprParams(a.value, params, args, projTraitLookup, opts);
        if (v !== a.value) {
          changed = true;
          return { ...a, value: v };
        }
        return a;
      });
      const nextTypeArgs = e.typeArgs?.map((ta) => {
        const s = substTypeParamsStatic(ta, params, args, projTraitLookup, opts);
        if (s !== ta) changed = true;
        return s;
      });
      return changed ? { ...e, callee, args: nextArgs, ...(nextTypeArgs !== undefined ? { typeArgs: nextTypeArgs } : {}) } : e;
    }
    case "CastExpr": {
      const target = substConstExprParams(e.target, params, args, projTraitLookup, opts);
      const toType = substTypeParamsStatic(e.toType, params, args, projTraitLookup, opts);
      return target === e.target && toType === e.toType ? e : { ...e, target, toType };
    }
    case "FieldExpr": {
      const target = substConstExprParams(e.target, params, args, projTraitLookup, opts);
      return target === e.target ? e : { ...e, target };
    }
    case "ConstructExpr": {
      let changed = false;
      let head = e.head;
      if (head.kind === "ArrayHead") {
        const len = substConstExprParams(head.len, params, args, projTraitLookup, opts);
        const elem = substTypeParamsStatic(head.elem, params, args, projTraitLookup, opts);
        if (len !== head.len || elem !== head.elem) {
          changed = true;
          head = { ...head, len, elem };
        }
      } else if (head.kind === "RecordHead") {
        const ty = substTypeParamsStatic(head.type, params, args, projTraitLookup, opts);
        if (ty !== head.type && ty.kind === "TypeName") {
          changed = true;
          head = { ...head, type: ty };
        }
      }
      let init = e.init;
      if (init.kind === "PosInits") {
        const items = init.items.map((it) => {
          const v = substConstExprParams(it, params, args, projTraitLookup, opts);
          if (v !== it) changed = true;
          return v;
        });
        if (changed) init = { kind: "PosInits", items };
      } else if (init.kind === "FillInit") {
        const value = substConstExprParams(init.value, params, args, projTraitLookup, opts);
        if (value !== init.value) {
          changed = true;
          init = { kind: "FillInit", value };
        }
      } else if (init.kind === "FieldInits") {
        const items = init.items.map((fi) => {
          const v = substConstExprParams(fi.value, params, args, projTraitLookup, opts);
          if (v !== fi.value) {
            changed = true;
            return { ...fi, value: v };
          }
          return fi;
        });
        if (changed) init = { kind: "FieldInits", items };
      }
      return changed ? { ...e, head, init } : e;
    }
    case "ConstBlockExpr": {
      const tail = e.body.tail !== null ? substConstExprParams(e.body.tail, params, args, projTraitLookup, opts) : null;
      return tail === e.body.tail ? e : { ...e, body: { ...e.body, tail } };
    }
    default:
      return e;
  }
}

export function substTypeParamsStatic(
  t: TypeExpr,
  params: readonly TypeParam[],
  args: readonly TypeExpr[],
  projTraitLookup?: ProjTraitLookup,
  opts?: SubstTypeParamsOptions,
): TypeExpr {
  if (params.length === 0 || args.length === 0) return t;
  const subConst = opts?.substConstArgs === true;
  switch (t.kind) {
    case "TypeName": {
      const subArgs = t.segArgs.map((sa) => sa.map((a) => substTypeParamsStatic(a, params, args, projTraitLookup, opts)));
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
    case "TypeConstArg": {
      if (!subConst) return t;
      const nextExpr = substConstExprParams(t.expr, params, args, projTraitLookup, opts);
      return nextExpr === t.expr ? t : { ...t, expr: nextExpr };
    }
    case "TypeNullable":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args, projTraitLookup, opts) };
    case "TypeRef":
      return { ...t, inner: substTypeParamsStatic(t.inner, params, args, projTraitLookup, opts) };
    case "TypeArray": {
      const elem = substTypeParamsStatic(t.elem, params, args, projTraitLookup, opts);
      if (subConst && t.lenExpr !== undefined) {
        const nextLenExpr = substConstExprParams(t.lenExpr, params, args, projTraitLookup, opts);
        if (nextLenExpr !== t.lenExpr) {
          const litV = nextLenExpr.kind === "LiteralExpr" && nextLenExpr.litKind === "int" ? intLitValue(nextLenExpr.value) : null;
          const litLen = litV !== null ? String(litV)
            : nextLenExpr.kind === "LiteralExpr" ? nextLenExpr.value
            : nextLenExpr.kind === "IdentExpr" ? nextLenExpr.name : t.len;
          return { ...t, len: litLen, lenExpr: nextLenExpr, elem };
        }
        return { ...t, elem };
      }
      const lenIdent = t.lenExpr?.kind === "IdentExpr" ? t.lenExpr.name : (subConst && t.lenExpr === undefined ? t.len : null);
      if (lenIdent !== null) {
        const ti = params.findIndex((p) => p.isConst && p.name === lenIdent);
        const ca0 = ti >= 0 ? args[ti] : undefined;
        if (ca0?.kind === "TypeConstArg") {
          // 实参为另一常量形参名时 `len` 跟随新名（`N := M` 转发），整数字面量实参统一写成十进制串（`0x10` → `16`）
          const litV = ca0.expr.kind === "LiteralExpr" && ca0.expr.litKind === "int" ? intLitValue(ca0.expr.value) : null;
          const litLen = litV !== null ? String(litV)
            : ca0.expr.kind === "LiteralExpr" ? ca0.expr.value
            : ca0.expr.kind === "IdentExpr" ? ca0.expr.name : t.len;
          return { ...t, len: litLen, lenExpr: ca0.expr, elem };
        }
        // `A<M>` 的 `M` 在类型实参位解析为 TypeName——常量形参名绑定同样要换名
        if (ca0?.kind === "TypeName" && ca0.path.length === 1) {
          const idE: Expr = { kind: "IdentExpr", name: ca0.path[0]!, span: ca0.span } as Expr;
          return { ...t, len: ca0.path[0]!, lenExpr: idE, elem };
        }
      }
      return { ...t, elem };
    }
    case "TypeSlice":
      return { ...t, elem: substTypeParamsStatic(t.elem, params, args, projTraitLookup, opts) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substTypeParamsStatic(x, params, args, projTraitLookup, opts)) };
    case "TypeResult":
      return { ...t, ok: substTypeParamsStatic(t.ok, params, args, projTraitLookup, opts) };
    case "TypeFn":
      // fn 类型形参位同样代入（`ap<T>(g: fn(T) -> usize, …)` 的 g 在 T := i32 下是 `fn(i32) -> usize`）
      return {
        ...t,
        params: t.params.map((x) => substTypeParamsStatic(x, params, args, projTraitLookup, opts)),
        ret: t.ret !== null ? { ...t.ret, type: substTypeParamsStatic(t.ret.type, params, args, projTraitLookup, opts) } : t.ret,
      };
    case "TypeDyn": {
      if (!subConst) return t;
      const target = substTypeParamsStatic(t.target, params, args, projTraitLookup, opts);
      return target.kind === "TypeName" && target !== t.target ? { ...t, target } : t;
    }
    default:
      return t;
  }
}

/**
 * 将 `Self` 与 `Self.Item` 替换为具体宿主类型 `selfTy`。
 * 可选传入 `selfTraitKey` 时，对 `Self.Item` 在尚无 `projTrait` 时补写归属 trait 键；
 * 不传第 3 参时行为与原 `gc_typeinfo.ts` 逐字一致。
 */
export function substSelfType(
  t: TypeExpr,
  selfTy: TypeExpr | null | undefined,
  selfTraitKey?: string,
): TypeExpr {
  if (selfTy === null || selfTy === undefined) return t;
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey === undefined && t.path.length === 1 && t.path[0] === "Self") {
        return selfTy;
      }
      if (t.declKey === undefined && t.path.length >= 2 && t.path[0] === "Self" && selfTy.kind === "TypeName") {
        const restArgs = t.segArgs.slice(1).map((sa) => sa.map((a) => substSelfType(a, selfTy, selfTraitKey)));
        const nextTrait = t.projTrait ?? selfTraitKey;
        const selfDeclSegs =
          selfTy.declKey !== undefined
            ? (selfTy.declSegs ?? selfTy.path.length)
            : (selfTy.path.length === 1 && isBuiltinConcreteAssocHost(selfTy.path[0]!) ? 1 : undefined);
        return {
          ...t,
          path: [...selfTy.path, ...t.path.slice(1)],
          segArgs: [...selfTy.segArgs, ...restArgs],
          declKey: selfTy.declKey,
          declSegs: selfDeclSegs,
          ...(nextTrait !== undefined ? { projTrait: nextTrait } : {}),
        };
      }
      const nextArgs = t.segArgs.map((sa) => sa.map((a) => substSelfType(a, selfTy, selfTraitKey)));
      return { ...t, segArgs: nextArgs };
    }
    case "TypeNullable":
      return { ...t, inner: substSelfType(t.inner, selfTy, selfTraitKey) };
    case "TypeRef":
      return { ...t, inner: substSelfType(t.inner, selfTy, selfTraitKey) };
    case "TypeArray":
      return { ...t, elem: substSelfType(t.elem, selfTy, selfTraitKey) };
    case "TypeSlice":
      return { ...t, elem: substSelfType(t.elem, selfTy, selfTraitKey) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => substSelfType(x, selfTy, selfTraitKey)) };
    case "TypeResult":
      return { ...t, ok: substSelfType(t.ok, selfTy, selfTraitKey) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substSelfType(p, selfTy, selfTraitKey)),
        ret: { ...t.ret, type: substSelfType(t.ret.type, selfTy, selfTraitKey) },
      };
    case "TypeDyn": {
      const target = substSelfType(t.target, selfTy, selfTraitKey);
      return target.kind === "TypeName" ? { ...t, target } : t;
    }
    case "TypeConstArg":
      return t;
    default:
      throw new Error(`type_subst: 未知 TypeExpr ${(t as { kind?: string }).kind ?? "?"}（FC-2）`);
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

// ============================================================================
// impl 目标头键、唯一 TypeExpr 级模式匹配器（设计卡 R3）与多跳具体关联投影归约器
// ============================================================================

/** 统一所有 `ImplDecl` 目标模式与接收者/虚表/关联类型索引的宿主头键；传入 `targetPtrBytes` 时按字长规范化 `isize`/`usize`。 */
export function implTargetHeadKey(t: TypeExpr, targetPtrBytes?: 4 | 8): string {
  switch (t.kind) {
    case "TypeName": {
      const name = nomName(t);
      return targetPtrBytes !== undefined ? canonScalarForMatch(name, targetPtrBytes) : name;
    }
    case "TypeSlice": return t.mutable ? "mut []" : "[]";
    case "TypeArray": return "[N]";
    case "TypeTuple": return `tuple#${t.items.length}`;
    case "TypeNullable": return "?";
    case "TypeRef": return t.params.length > 0 ? `ref:${t.ctor}(${t.params.join(",")})` : `ref:${t.ctor}`;
    case "TypeFn": return "fn";
    case "TypeDyn": return "dyn";
    case "TypeResult": return "!";
    case "TypeConstArg": return "#";
  }
}

export interface MatchImplTargetOptions {
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly evalConstInt?: (e: Expr) => number | null;
  readonly targetPtrBytes?: 4 | 8;
  readonly resolveType?: (t: TypeExpr) => TypeExpr;
  /** 可选精确键比较器（供 mono 等外部传入规范化键时作非线性形参相等兜底） */
  readonly keyOf?: (t: TypeExpr) => string;
}

function canonScalarForMatch(name: string, ptrBytes: 4 | 8): string {
  if (name === "isize") return ptrBytes === 4 ? "i32" : "i64";
  if (name === "usize") return ptrBytes === 4 ? "u32" : "u64";
  return name;
}

function evalConstExprOrLit(e: Expr | undefined, fallbackText: string, evalConstInt?: (e: Expr) => number | null): number | null {
  if (e !== undefined) {
    if (evalConstInt !== undefined) {
      const v = evalConstInt(e);
      if (v !== null) return v;
    }
    if (e.kind === "LiteralExpr" && e.litKind === "int") {
      const bv = intLitValue(e.value);
      if (bv !== null) {
        const n = Number(bv);
        if (Number.isSafeInteger(n)) return n;
      }
    }
  }
  if (fallbackText !== "") {
    const bv = intLitValue(fallbackText);
    if (bv !== null) {
      const n = Number(bv);
      if (Number.isSafeInteger(n)) return n;
    }
  }
  return null;
}

/**
 * 错误域规格的规范化身份键（单一真值源，供 impl 目标合一/匹配、implId、关联类型索引与兼容比较共用）：
 * - `null` → `null`（无错误域）
 * - `ErrorAny` / `ErrorSingle(AnyError)` → `"AnyError"`（`T!` ≡ `T ! AnyError`，R04 §1）
 * - `ErrorSingle(E)` → `nomName(展开后目标)`
 * - `ErrorUnion(E1 | E2 | ...)` → 展开别名后按声明身份去重并字典序排列，以 `"|"` 连接（无序等价且去重）
 */
export function canonicalErrorSpecKey(
  err: ErrorSpec | null | undefined,
  aliases?: ReadonlyMap<string, TypeAliasDecl>,
  keyFn: (t: TypeName) => string = nomName,
): string | null {
  if (err === null || err === undefined) return null;
  if (err.kind === "ErrorAny") return "AnyError";
  const one = (tn: TypeName): string => {
    const exp = aliases !== undefined && aliases.size > 0 ? expandAliasWithMap(tn, aliases, new Set(), keyFn) : tn;
    return exp.kind === "TypeName" ? keyFn(exp) : keyFn(tn);
  };
  if (err.kind === "ErrorSingle") {
    const k = one(err.target);
    return k === "AnyError" ? "AnyError" : k;
  }
  const uniq = Array.from(new Set(err.targets.map(one))).sort();
  return uniq.join("|");
}

/** 比较两个函数类型形参模态列表在 `0..len-1` 上是否逐位全等（默认只读用 `null` 归一） */
export function fnParamModesEqual(
  a: readonly ("mut" | "own" | null)[],
  b: readonly ("mut" | "own" | null)[],
  len: number,
): boolean {
  for (let i = 0; i < len; i += 1) {
    if ((a[i] ?? null) !== (b[i] ?? null)) return false;
  }
  return true;
}

/** 将 `canonicalErrorSpecKey` 格式化为规范键后缀（无错误域为空串；单错误 `!E`；联合 `!(E1|E2)`） */
export function formatFnErrorSuffix(errKey: string | null): string {
  if (errKey === null) return "";
  return errKey.includes("|") ? `!(${errKey})` : `!${errKey}`;
}

/** 函数类型形参的规范化无歧义拼写（`mut:` / `own:` 冒号分隔，与 `mut []T` / `mut dyn Tr` 零歧义） */
export function formatFnParamKey(mode: "mut" | "own" | null | undefined, typeKey: string): string {
  return mode !== null && mode !== undefined ? `${mode}:${typeKey}` : typeKey;
}

/**
 * 收集给定 Core 模块集合中的单目标类型别名表（优先按声明身份 `declKey` 建键，同时保留裸名兜底供未贴身份的单文件 AST 使用）。
 */
export function collectPairTypeAliases(files: readonly ModuleFile[]): Map<string, TypeAliasDecl> {
  const out = new Map<string, TypeAliasDecl>();
  for (const f of files) {
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind !== "TypeAliasDecl" || it.targets.length !== 1) continue;
      const dk = declKeyOfDecl(mk, it.name);
      if (mk !== "") out.set(dk, it);
      if (!out.has(it.name)) out.set(it.name, it);
    }
  }
  return out;
}

/**
 * 收集配对 `.jni`/`.jn` 同模块内顶层类型/错误/Trait 声明的 `name -> declKey` 映射：
 * 仅在单侧 AST 未贴 `declKey`（如独立单测分别对 `.jni`/`.jn` 未配对调用 `checkModule` 后再调 `checkMissingImpls`）时作单段名兜底，绝不覆盖已贴 `declKey`。
 */
export function collectPairLocalDeclKeys(files: readonly ModuleFile[]): Map<string, string> {
  const out = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const f of files) {
    const mk = moduleKeyOf(f);
    if (mk === "") continue;
    for (const it of f.items) {
      if (
        it.kind !== "StructDecl" &&
        it.kind !== "EnumDecl" &&
        it.kind !== "ErrorDecl" &&
        it.kind !== "TraitDecl" &&
        it.kind !== "TypeAliasDecl"
      ) {
        continue;
      }
      const dk = declKeyOfDecl(mk, it.name);
      const prev = out.get(it.name);
      if (prev !== undefined && prev !== dk) {
        ambiguous.add(it.name);
        out.delete(it.name);
      } else if (!ambiguous.has(it.name)) {
        out.set(it.name, dk);
      }
    }
  }
  return out;
}

/**
 * 基于 Core `ImplDecl` 的声明身份与别名展开的配对实体键（`declKey` + `expandAliasWithMap` + impl 形参按位置归一 `?0`/`?1` + 无歧义 `mut:`/`own:` + 规范错误域）：
 * - 供 `verify/syntax_checker.ts`（`E0104`/`E0108`）与 `verify/decl_check/decl_index.ts`（`pairKeyOf`）唯一共用；
 * - 未贴 `declKey` 的裸 AST 自动回落 `path.join(".")`，兼容单文件独立单测。
 */
export function canonicalImplPairKey(
  impl: ImplDecl,
  typeAliases: ReadonlyMap<string, TypeAliasDecl> = new Map(),
  keyFn: (t: TypeName) => string = (t) => t.declKey ?? t.path.join("."),
): string {
  const tpPos = new Map(impl.typeParams.map((tp, i) => [tp.name, `?${i}`] as const));
  const serAny = (x: unknown): string => {
    if (x === null || x === undefined) return "";
    if (typeof x !== "object") return String(x);
    if (Array.isArray(x)) return x.map(serAny).join(",");
    const o = x as Record<string, unknown>;
    if (o.kind === "IdentExpr" && typeof o.name === "string") return tpPos.get(o.name) ?? o.name;
    return `{${Object.keys(o).filter((k) => !NON_CHILD_KEYS.has(k) && !SYNTAX_MARK_KEYS.has(k)).sort().map((k) => `${k}:${serAny(o[k])}`).join(",")}}`;
  };
  const serType = (raw: TypeExpr): string => {
    if (raw.kind === "TypeName" && raw.path.length === 1 && (raw.segArgs[0]?.length ?? 0) === 0) {
      const p = tpPos.get(raw.path[0]!);
      if (p !== undefined) return p;
    }
    const x = typeAliases.size > 0 ? expandAliasWithMap(raw, typeAliases, new Set(), keyFn) : raw;
    switch (x.kind) {
      case "TypeName": {
        if (x.path.length === 1 && (x.segArgs[0]?.length ?? 0) === 0) {
          const p = tpPos.get(x.path[0]!);
          if (p !== undefined) return p;
        }
        const segs = concreteAssocProjDeclSegs(x);
        if (segs !== null) {
          const hostArgs = x.segArgs[segs - 1] ?? [];
          const hostHead = keyFn(x);
          const hostPart = hostArgs.length === 0 ? hostHead : `${hostHead}<${hostArgs.map(serType).join(",")}>`;
          const tail = x.path.slice(segs).map((s, idx) => {
            const ta = x.segArgs[segs + idx] ?? [];
            return ta.length === 0 ? s : `${s}<${ta.map(serType).join(",")}>`;
          });
          return `${hostPart}.${tail.join(".")}`;
        }
        const head = keyFn(x);
        const args = lastTypeArgs(x);
        return args.length === 0 ? head : `${head}<${args.map(serType).join(",")}>`;
      }
      case "TypeNullable": return `?(${serType(x.inner)})`;
      case "TypeRef": return `${x.ctor}${x.params.length > 0 ? `(${x.params.join(",")})` : ""} ${serType(x.inner)}`;
      case "TypeConstArg": return `#${serAny(x.expr)}`;
      case "TypeArray": {
        const lenId = x.lenExpr === undefined ? null : x.lenExpr.kind === "IdentExpr" ? x.lenExpr.name : null;
        const len = lenId !== null ? (tpPos.get(lenId) ?? lenId) : x.lenExpr !== undefined ? `#${serAny(x.lenExpr)}` : x.len;
        return `[${len}]${serType(x.elem)}`;
      }
      case "TypeSlice": return `${x.mutable ? "mut " : ""}[]${serType(x.elem)}`;
      case "TypeDyn": return `${x.mode === "mut" ? "mut " : ""}dyn ${serType(x.target)}`;
      case "TypeTuple": return `(${x.items.map(serType).join(",")})`;
      case "TypeFn": {
        const ps = x.params.map((p, i) => formatFnParamKey(x.paramModes[i], serType(p))).join(",");
        const retStr = x.ret !== null ? (x.ret.type.kind === "TypeFn" ? `(${serType(x.ret.type)})` : serType(x.ret.type)) : "void";
        const errKey = x.ret !== null ? canonicalErrorSpecKey(x.ret.error, typeAliases, keyFn) : null;
        return `fn(${ps})->${retStr}${formatFnErrorSuffix(errKey)}`;
      }
      case "TypeResult":
        return `${serType(x.ok)}${formatFnErrorSuffix(canonicalErrorSpecKey(x.error, typeAliases, keyFn))}`;
    }
  };
  const trait = impl.forType !== null ? serType(impl.target) : "";
  return `${trait}|${serType(impl.forType ?? impl.target)}`;
}

export function structuralTypeEqForMatch(a0: TypeExpr, b0: TypeExpr, opts: MatchImplTargetOptions): boolean {
  if (opts.keyOf !== undefined) {
    try {
      return opts.keyOf(a0) === opts.keyOf(b0);
    } catch {
      // 回落到结构比较
    }
  }
  const ptrBytes = opts.targetPtrBytes ?? 8;
  const expand = (x: TypeExpr): TypeExpr => {
    let cur = x;
    if (opts.resolveType !== undefined) cur = opts.resolveType(cur);
    if (opts.typeAliases !== undefined && opts.typeAliases.size > 0) cur = expandAliasWithMap(cur, opts.typeAliases);
    return cur;
  };
  const a = expand(a0);
  const b = expand(b0);
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "TypeName": {
      const bn = b as TypeName;
      if (canonScalarForMatch(nomName(a), ptrBytes) !== canonScalarForMatch(nomName(bn), ptrBytes)) return false;
      const aa = lastTypeArgs(a);
      const ba = lastTypeArgs(bn);
      if (aa.length !== ba.length) return false;
      return aa.every((x, i) => structuralTypeEqForMatch(x, ba[i]!, opts));
    }
    case "TypeConstArg": {
      const bc = b as Extract<TypeExpr, { kind: "TypeConstArg" }>;
      const av = evalConstExprOrLit(a.expr, "", opts.evalConstInt);
      const bv = evalConstExprOrLit(bc.expr, "", opts.evalConstInt);
      if (av !== null && bv !== null) return av === bv;
      if (a.expr.kind === "IdentExpr" && bc.expr.kind === "IdentExpr") return a.expr.name === bc.expr.name;
      return false;
    }
    case "TypeNullable":
      return structuralTypeEqForMatch(a.inner, (b as Extract<TypeExpr, { kind: "TypeNullable" }>).inner, opts);
    case "TypeRef": {
      const br = b as Extract<TypeExpr, { kind: "TypeRef" }>;
      return a.ctor === br.ctor && a.params.join(",") === br.params.join(",") && structuralTypeEqForMatch(a.inner, br.inner, opts);
    }
    case "TypeArray": {
      const ba = b as Extract<TypeExpr, { kind: "TypeArray" }>;
      const av = evalConstExprOrLit(a.lenExpr, a.len, opts.evalConstInt);
      const bv = evalConstExprOrLit(ba.lenExpr, ba.len, opts.evalConstInt);
      const lenEq = av !== null && bv !== null ? av === bv : a.len === ba.len;
      return lenEq && structuralTypeEqForMatch(a.elem, ba.elem, opts);
    }
    case "TypeSlice": {
      const bs = b as Extract<TypeExpr, { kind: "TypeSlice" }>;
      return a.mutable === bs.mutable && structuralTypeEqForMatch(a.elem, bs.elem, opts);
    }
    case "TypeTuple": {
      const bt = b as Extract<TypeExpr, { kind: "TypeTuple" }>;
      return a.items.length === bt.items.length && a.items.every((x, i) => structuralTypeEqForMatch(x, bt.items[i]!, opts));
    }
    case "TypeResult": {
      const br = b as Extract<TypeExpr, { kind: "TypeResult" }>;
      return canonicalErrorSpecKey(a.error, opts.typeAliases) === canonicalErrorSpecKey(br.error, opts.typeAliases) &&
        structuralTypeEqForMatch(a.ok, br.ok, opts);
    }
    case "TypeFn": {
      const bf = b as Extract<TypeExpr, { kind: "TypeFn" }>;
      return a.params.length === bf.params.length &&
        fnParamModesEqual(a.paramModes, bf.paramModes, a.params.length) &&
        canonicalErrorSpecKey(a.ret.error, opts.typeAliases) === canonicalErrorSpecKey(bf.ret.error, opts.typeAliases) &&
        a.params.every((x, i) => structuralTypeEqForMatch(x, bf.params[i]!, opts)) &&
        structuralTypeEqForMatch(a.ret.type, bf.ret.type, opts);
    }
    case "TypeDyn": {
      const bd = b as Extract<TypeExpr, { kind: "TypeDyn" }>;
      if (a.mode !== bd.mode || nomName(a.target) !== nomName(bd.target)) return false;
      const aArgs = lastTypeArgs(a.target);
      const bArgs = lastTypeArgs(bd.target);
      return aArgs.length === bArgs.length && aArgs.every((x, i) => structuralTypeEqForMatch(x, bArgs[i]!, opts));
    }
  }
}

/**
 * 中立层唯一 `TypeExpr` 级 `impl` 目标模式单向匹配器（设计卡 R3，供 `AssocTypeIndex` 与 `lower/mono.ts` 共用）。
 * 与 `core/types.ts#matchCorePattern` 保持一致：`isize`/`usize` 按 `targetPtrBytes` 等价、`TypeSlice` 严格区分 `mutable`、
 * `TypeArray`/`TypeConstArg` 按 `evalConstInt` 比较并校验非线性同名形参相等。
 */
export function matchImplTargetPattern(
  pattern: TypeExpr,
  actual: TypeExpr,
  tpNames: ReadonlySet<string>,
  out: Map<string, TypeExpr>,
  opts: MatchImplTargetOptions = {},
): boolean {
  const ptrBytes = opts.targetPtrBytes ?? 8;
  const isPatVar =
    pattern.kind === "TypeName" &&
    pattern.path.length === 1 &&
    (pattern.segArgs[0]?.length ?? 0) === 0 &&
    tpNames.has(pattern.path[0]!);
  const expandActual = (x: TypeExpr): TypeExpr => {
    let cur = x;
    if (opts.resolveType !== undefined) cur = opts.resolveType(cur);
    if (opts.typeAliases !== undefined && opts.typeAliases.size > 0) cur = expandAliasWithMap(cur, opts.typeAliases);
    return cur;
  };
  const a = expandActual(actual);
  if (isPatVar) {
    const varName = (pattern as TypeName).path[0]!;
    const prev = out.get(varName);
    if (prev !== undefined) return structuralTypeEqForMatch(prev, a, opts);
    out.set(varName, a);
    return true;
  }
  const p = opts.typeAliases !== undefined && opts.typeAliases.size > 0
    ? expandAliasWithMap(pattern, opts.typeAliases)
    : pattern;
  if (p.kind === "TypeName" && p.path.length === 1 && (p.segArgs[0]?.length ?? 0) === 0 && tpNames.has(p.path[0]!)) {
    const varName = p.path[0]!;
    const prev = out.get(varName);
    if (prev !== undefined) return structuralTypeEqForMatch(prev, a, opts);
    out.set(varName, a);
    return true;
  }
  if (p.kind !== a.kind) return false;
  switch (p.kind) {
    case "TypeName": {
      const aName = a as TypeName;
      if (canonScalarForMatch(nomName(p), ptrBytes) !== canonScalarForMatch(nomName(aName), ptrBytes)) return false;
      const pArgs = lastTypeArgs(p);
      const aArgs = lastTypeArgs(aName);
      if (pArgs.length !== aArgs.length) return false;
      for (let i = 0; i < pArgs.length; i += 1) {
        if (!matchImplTargetPattern(pArgs[i]!, aArgs[i]!, tpNames, out, opts)) return false;
      }
      return true;
    }
    case "TypeConstArg": {
      const aConst = a as Extract<TypeExpr, { kind: "TypeConstArg" }>;
      if (p.expr.kind === "IdentExpr" && tpNames.has(p.expr.name)) {
        const varName = p.expr.name;
        const prev = out.get(varName);
        if (prev !== undefined) return structuralTypeEqForMatch(prev, aConst, opts);
        out.set(varName, aConst);
        return true;
      }
      return structuralTypeEqForMatch(p, aConst, opts);
    }
    case "TypeNullable":
      return matchImplTargetPattern(p.inner, (a as Extract<TypeExpr, { kind: "TypeNullable" }>).inner, tpNames, out, opts);
    case "TypeRef": {
      const aRef = a as Extract<TypeExpr, { kind: "TypeRef" }>;
      return p.ctor === aRef.ctor && p.params.join(",") === aRef.params.join(",") && matchImplTargetPattern(p.inner, aRef.inner, tpNames, out, opts);
    }
    case "TypeArray": {
      const aArr = a as Extract<TypeExpr, { kind: "TypeArray" }>;
      const pLenIdent = p.lenExpr?.kind === "IdentExpr" ? p.lenExpr.name : (tpNames.has(p.len) ? p.len : null);
      const aLenVal = evalConstExprOrLit(aArr.lenExpr, aArr.len, opts.evalConstInt);
      if (pLenIdent !== null && tpNames.has(pLenIdent)) {
        const boundExpr: Expr | null = aLenVal !== null
          ? { kind: "LiteralExpr", litKind: "int", value: String(aLenVal), span: aArr.span }
          : (aArr.lenExpr ?? (aArr.len !== "" ? { kind: "LiteralExpr", litKind: "int", value: aArr.len, span: aArr.span } : null));
        if (boundExpr === null) return false;
        const boundArg: TypeExpr = { kind: "TypeConstArg", expr: boundExpr, span: aArr.span };
        const prev = out.get(pLenIdent);
        if (prev !== undefined) {
          if (!structuralTypeEqForMatch(prev, boundArg, opts)) return false;
        } else {
          out.set(pLenIdent, boundArg);
        }
      } else {
        const pLenVal = evalConstExprOrLit(p.lenExpr, p.len, opts.evalConstInt);
        if (pLenVal !== null && aLenVal !== null) {
          if (pLenVal !== aLenVal) return false;
        } else if (p.len !== aArr.len) {
          return false;
        }
      }
      return matchImplTargetPattern(p.elem, aArr.elem, tpNames, out, opts);
    }
    case "TypeSlice": {
      const aSl = a as Extract<TypeExpr, { kind: "TypeSlice" }>;
      return p.mutable === aSl.mutable && matchImplTargetPattern(p.elem, aSl.elem, tpNames, out, opts);
    }
    case "TypeTuple": {
      const aTup = a as Extract<TypeExpr, { kind: "TypeTuple" }>;
      if (p.items.length !== aTup.items.length) return false;
      return p.items.every((it, idx) => matchImplTargetPattern(it, aTup.items[idx]!, tpNames, out, opts));
    }
    case "TypeResult": {
      const aRes = a as Extract<TypeExpr, { kind: "TypeResult" }>;
      if (canonicalErrorSpecKey(p.error, opts.typeAliases) !== canonicalErrorSpecKey(aRes.error, opts.typeAliases)) return false;
      return matchImplTargetPattern(p.ok, aRes.ok, tpNames, out, opts);
    }
    case "TypeFn": {
      const aFn = a as Extract<TypeExpr, { kind: "TypeFn" }>;
      if (p.params.length !== aFn.params.length) return false;
      if (!fnParamModesEqual(p.paramModes, aFn.paramModes, p.params.length)) return false;
      if (canonicalErrorSpecKey(p.ret.error, opts.typeAliases) !== canonicalErrorSpecKey(aFn.ret.error, opts.typeAliases)) return false;
      return p.params.every((pp, idx) => matchImplTargetPattern(pp, aFn.params[idx]!, tpNames, out, opts)) &&
        matchImplTargetPattern(p.ret.type, aFn.ret.type, tpNames, out, opts);
    }
    case "TypeDyn": {
      const aDyn = a as Extract<TypeExpr, { kind: "TypeDyn" }>;
      if (p.mode !== aDyn.mode || nomName(p.target) !== nomName(aDyn.target)) return false;
      const pArgs = lastTypeArgs(p.target);
      const aArgs = lastTypeArgs(aDyn.target);
      if (pArgs.length !== aArgs.length) return false;
      return pArgs.every((pa, idx) => matchImplTargetPattern(pa, aArgs[idx]!, tpNames, out, opts));
    }
  }
}

export interface PickMatchingImplOptions extends MatchImplTargetOptions {
  /** 为 `true` 时找不到匹配返回 `undefined`，不做单候选盲回退（默认 `false` 兼容仅一候选且无 concreteHost 场景） */
  readonly strictMatch?: boolean;
}

/**
 * 统一从候选 `ImplDecl` 列表中选出最匹配 `concreteHost` 的一项：
 * 精确具体特化（无泛型形参）优先于泛化模板。
 */
export function pickMatchingImplDecl<T extends { readonly impl: ImplDecl }>(
  list: readonly T[],
  concreteHost: TypeExpr | null,
  opts: PickMatchingImplOptions = {},
): T | undefined {
  if (list.length === 0) return undefined;
  if (concreteHost === null) return list[0];
  const resolveTarget = (impl: ImplDecl): TypeExpr =>
    opts.typeAliases !== undefined && opts.typeAliases.size > 0
      ? resolveImplTargetType(impl, opts.typeAliases)
      : (impl.forType ?? impl.target);
  // 1. 优先精确具体特化（无泛型形参）
  const emptyVars: ReadonlySet<string> = new Set();
  for (const cand of list) {
    if (cand.impl.typeParams.length > 0) continue;
    if (matchImplTargetPattern(resolveTarget(cand.impl), concreteHost, emptyVars, new Map(), opts)) {
      return cand;
    }
  }
  // 2. 次选结构合一的泛型 impl
  for (const cand of list) {
    if (cand.impl.typeParams.length === 0) continue;
    const tpNames = new Set(cand.impl.typeParams.map((tp) => tp.name));
    if (matchImplTargetPattern(resolveTarget(cand.impl), concreteHost, tpNames, new Map(), opts)) {
      return cand;
    }
  }
  return opts.strictMatch === true ? undefined : (list.length === 1 ? list[0] : list[0]);
}

/**
 * Q3=A + R03 §1.5 IT-4(e) 唯一“固有 impl 涵盖 trait impl”判定（含模块/包可见性与单向模式涵盖）：
 * 1. 先按 `core/ast.ts#inherentMethodCoversTraitImpl` 判模块/包提供者资格；
 * 2. 再把 `traitImpl` 的目标 `τ` 视作刚性模式（将其泛型形参替换为刚性哨兵，不参与代换），
 *    用 `matchImplTargetPattern` 判定固有 `impl` 目标模式是否单向涵盖 `τ`（绝不按调用点具体实例类型判断）。
 */
export function inherentImplCoversTraitImpl(
  inherentImpl: ImplDecl,
  inherentModKey: string,
  inherentVis: "pub" | "pkg" | null | undefined,
  traitImpl: ImplDecl,
  traitImplModKey: string,
  opts: MatchImplTargetOptions = {},
): boolean {
  if (!inherentMethodCoversTraitImpl(inherentModKey, inherentVis, traitImplModKey)) return false;
  const inhTarget =
    opts.typeAliases !== undefined && opts.typeAliases.size > 0
      ? resolveImplTargetType(inherentImpl, opts.typeAliases)
      : (inherentImpl.forType ?? inherentImpl.target);
  const trTarget =
    opts.typeAliases !== undefined && opts.typeAliases.size > 0
      ? resolveImplTargetType(traitImpl, opts.typeAliases)
      : (traitImpl.forType ?? traitImpl.target);
  const inhTps = new Set(inherentImpl.typeParams.map((tp) => tp.name));
  const rigidTarget =
    traitImpl.typeParams.length > 0
      ? substTypeParamsStatic(
          trTarget,
          traitImpl.typeParams,
          traitImpl.typeParams.map((tp) => ({
            kind: "TypeName" as const,
            path: [`\0rigid:${tp.name}`],
            segArgs: [[]],
            span: tp.span,
          })),
          undefined,
          { substConstArgs: true },
        )
      : trTarget;
  return matchImplTargetPattern(inhTarget, rigidTarget, inhTps, new Map(), opts);
}

/** 失败关闭异常：具体关联类型投影无法归约（缺失 impl、多 trait 歧义或超跳数/成环），严禁静默退化宿主 */
export class AssocProjUnresolvedError extends Error {
  readonly code = "ASSOC_PROJ_UNRESOLVED";
  constructor(message: string) {
    super(message);
    this.name = "AssocProjUnresolvedError";
  }
}

export interface AssocBindingEntry {
  readonly traitKey: string;
  readonly impl: ImplDecl;
  readonly targetPattern: TypeExpr;
  readonly tpNames: ReadonlySet<string>;
  readonly binding: AssocTypeBinding;
  readonly hasImplBody: boolean;
}

export interface AssocTypeIndex {
  /** `${implTargetHeadKey(target)}::${assocName}` → 去重后的候选列表（泛化裸形参 impl 存于 `*::${assocName}`） */
  readonly byHeadAndAssoc: ReadonlyMap<string, readonly AssocBindingEntry[]>;
}

function normPatternKey(
  raw: TypeExpr,
  tpIdxMap: ReadonlyMap<string, number>,
  typeAliases?: ReadonlyMap<string, TypeAliasDecl>,
): string {
  if (raw.kind === "TypeName" && raw.path.length === 1 && (raw.segArgs[0]?.length ?? 0) === 0 && tpIdxMap.has(raw.path[0]!)) {
    return `$${tpIdxMap.get(raw.path[0]!)!}`;
  }
  const t = typeAliases !== undefined && typeAliases.size > 0 ? expandAliasWithMap(raw, typeAliases) : raw;
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && tpIdxMap.has(t.path[0]!)) {
        return `$${tpIdxMap.get(t.path[0]!)!}`;
      }
      const args = lastTypeArgs(t);
      const base = nomName(t);
      return args.length === 0 ? base : `${base}<${args.map((a) => normPatternKey(a, tpIdxMap, typeAliases)).join(",")}>`;
    }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${normPatternKey(t.elem, tpIdxMap, typeAliases)}`;
    case "TypeArray": {
      const lenStr = tpIdxMap.has(t.len) ? `$${tpIdxMap.get(t.len)!}` : t.len;
      return `[${lenStr}]${normPatternKey(t.elem, tpIdxMap, typeAliases)}`;
    }
    case "TypeTuple": return `(${t.items.map((x) => normPatternKey(x, tpIdxMap, typeAliases)).join(",")})`;
    case "TypeNullable": return `(${normPatternKey(t.inner, tpIdxMap, typeAliases)})?`;
    case "TypeRef": return `${t.ctor}(${t.params.join(",")}) ${normPatternKey(t.inner, tpIdxMap, typeAliases)}`;
    case "TypeDyn": {
      const args = lastTypeArgs(t.target);
      const head = `${t.mode === "mut" ? "mut " : ""}dyn ${nomName(t.target)}`;
      return args.length === 0 ? head : `${head}<${args.map((a) => normPatternKey(a, tpIdxMap, typeAliases)).join(",")}>`;
    }
    case "TypeResult": return `${normPatternKey(t.ok, tpIdxMap, typeAliases)}${formatFnErrorSuffix(canonicalErrorSpecKey(t.error, typeAliases))}`;
    case "TypeFn": {
      const ps = t.params.map((p, i) => formatFnParamKey(t.paramModes[i], normPatternKey(p, tpIdxMap, typeAliases))).join(",");
      const retStr = t.ret.type.kind === "TypeFn"
        ? `(${normPatternKey(t.ret.type, tpIdxMap, typeAliases)})`
        : normPatternKey(t.ret.type, tpIdxMap, typeAliases);
      return `fn(${ps})->${retStr}${formatFnErrorSuffix(canonicalErrorSpecKey(t.ret.error, typeAliases))}`;
    }
    case "TypeConstArg": {
      if (t.expr.kind === "LiteralExpr") return `#${t.expr.value}`;
      if (t.expr.kind === "IdentExpr" && tpIdxMap.has(t.expr.name)) return `#$${tpIdxMap.get(t.expr.name)!}`;
      return `#${t.expr.kind === "IdentExpr" ? t.expr.name : t.expr.kind}`;
    }
  }
}

/**
 * 构建去重后的关联类型绑定索引（配对 `.jni`/`.jn` 同源 impl 按 `(traitKey, normalizedTargetPatternKey, assocName)` 去重，
 * 优先保留含 `.jn` 实现体者，绝不误合并不同 trait 或不同特化目标）。
 */
export function buildAssocTypeIndex(
  files: readonly ModuleFile[],
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
): AssocTypeIndex {
  const byHeadAndAssoc = new Map<string, AssocBindingEntry[]>();
  const dedupIndex = new Map<string, { readonly bucket: AssocBindingEntry[]; readonly idx: number }>();

  for (const file of files) {
    const isImplFile = !file.span.file.endsWith(".jni");
    for (const item of file.items) {
      if (item.kind !== "ImplDecl" || item.forType === null) continue;
      const traitKey = nomName(item.target);
      const targetPattern = resolveImplTargetType(item, typeAliases);
      const tpNames = new Set(item.typeParams.map((tp) => tp.name));
      const tpIdxMap = new Map<string, number>();
      item.typeParams.forEach((tp, idx) => tpIdxMap.set(tp.name, idx));
      const isBlanket =
        targetPattern.kind === "TypeName" &&
        targetPattern.path.length === 1 &&
        (targetPattern.segArgs[0]?.length ?? 0) === 0 &&
        tpNames.has(targetPattern.path[0]!);
      const headKey = isBlanket ? "*" : implTargetHeadKey(targetPattern);
      const patKey = normPatternKey(targetPattern, tpIdxMap, typeAliases);
      const hasBody = isImplFile || item.members.some((m) => m.kind === "FnDecl" && m.body !== null);

      for (const m of item.members) {
        if (m.kind !== "AssocTypeBinding") continue;
        const bucketKey = `${headKey}::${m.name}`;
        let bucket = byHeadAndAssoc.get(bucketKey);
        if (bucket === undefined) {
          bucket = [];
          byHeadAndAssoc.set(bucketKey, bucket);
        }
        const entry: AssocBindingEntry = {
          traitKey,
          impl: item,
          targetPattern,
          tpNames,
          binding: m,
          hasImplBody: hasBody,
        };
        const dedupKey = `${traitKey}::${patKey}::${m.name}`;
        const prev = dedupIndex.get(dedupKey);
        if (prev !== undefined) {
          // 同源 `.jni`/`.jn` 配对去重：优先保留带 `.jn` 实现体的一份
          if (hasBody && !prev.bucket[prev.idx]!.hasImplBody) {
            prev.bucket[prev.idx] = entry;
          }
          continue;
        }
        dedupIndex.set(dedupKey, { bucket, idx: bucket.length });
        bucket.push(entry);
      }
    }
  }
  return { byHeadAndAssoc };
}

/** 收集文件列表中的 TraitDecl 映射（同时按唯一键 `declKeyOfDecl` 与短名索引，兼容跨模块 `declKey`）。 */
export function buildTraitDeclMap(files: readonly ModuleFile[]): ReadonlyMap<string, TraitDecl> {
  const map = new Map<string, TraitDecl>();
  for (const file of files) {
    const mk = moduleKeyOf(file);
    for (const item of file.items) {
      if (item.kind !== "TraitDecl") continue;
      const key = declKeyOfDecl(mk, item.name);
      if (!map.has(key) || !file.span.file.endsWith(".jni")) {
        map.set(key, item);
      }
      if (!map.has(item.name)) {
        map.set(item.name, item);
      }
    }
  }
  return map;
}

/** 查找某个 trait（及其经 `bound_alias.ts` 展开的超 trait 闭包）中声明 `assocName` 的唯一 trait 键。 */
export function findAssocTraitForTrait(
  traitKey: string,
  assocName: string,
  traits: ReadonlyMap<string, TraitDecl>,
  boundAliasCtx: BoundAliasContext,
  seen: Set<string> = new Set(),
): string | undefined {
  if (seen.has(traitKey)) return undefined;
  seen.add(traitKey);
  const tr = traits.get(traitKey);
  if (tr === undefined) return undefined;
  const direct = tr.members.some((m) => m.kind === "AssocTypeDecl" && m.name === assocName);
  if (direct) return traitKey;
  const supers = expandTraitSupertraits(tr, boundAliasCtx);
  const found = new Set<string>();
  for (const st of supers.traits) {
    const hit = findAssocTraitForTrait(st.key, assocName, traits, boundAliasCtx, new Set(seen));
    if (hit !== undefined) found.add(hit);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

/** 构造中立层唯一 `ProjTraitLookup`：通过 `bound_alias.ts` 展开 `TypeParam` 约束并消歧关联类型归属 trait。 */
export function makeProjTraitLookup(
  traits: ReadonlyMap<string, TraitDecl>,
  boundAliasCtx: BoundAliasContext,
): ProjTraitLookup {
  return (tp: TypeParam, assocName: string): string | undefined => {
    const exp = expandTypeParamConstraints(tp, boundAliasCtx);
    const hits = new Set<string>();
    for (const tb of exp.traits) {
      const hit = findAssocTraitForTrait(tb.key, assocName, traits, boundAliasCtx);
      if (hit !== undefined) hits.add(hit);
    }
    return hits.size === 1 ? [...hits][0] : undefined;
  };
}

function findNextHopTrait(
  prevTraitKey: string,
  prevAssocName: string,
  nextAssocName: string,
  traits: ReadonlyMap<string, TraitDecl>,
  boundAliasCtx: BoundAliasContext,
): string | undefined {
  const tr = traits.get(prevTraitKey);
  if (tr === undefined) return undefined;
  const assocDecl = tr.members.find(
    (m): m is AssocTypeDecl => m.kind === "AssocTypeDecl" && m.name === prevAssocName,
  );
  if (assocDecl === undefined) return undefined;
  const bounds = expandAssocTypeBounds(assocDecl, boundAliasCtx);
  const hits = new Set<string>();
  for (const b of bounds.traits) {
    const hit = findAssocTraitForTrait(b.key, nextAssocName, traits, boundAliasCtx);
    if (hit !== undefined) hits.add(hit);
  }
  return hits.size === 1 ? [...hits][0] : undefined;
}

function traitKeyMatchesFilter(
  candTraitKey: string,
  wantTraitKey: string,
  traits: ReadonlyMap<string, TraitDecl>,
  boundAliasCtx: BoundAliasContext,
): boolean {
  if (candTraitKey === wantTraitKey) return true;
  const checkSuper = (subKey: string, targetKey: string, seen: Set<string>): boolean => {
    if (seen.has(subKey)) return false;
    seen.add(subKey);
    const tr = traits.get(subKey);
    if (tr === undefined) return false;
    for (const st of expandTraitSupertraits(tr, boundAliasCtx).traits) {
      if (st.key === targetKey || checkSuper(st.key, targetKey, seen)) return true;
    }
    return false;
  };
  return checkSuper(candTraitKey, wantTraitKey, new Set()) || checkSuper(wantTraitKey, candTraitKey, new Set());
}

export interface AssocReduceContext {
  readonly assocIndex: AssocTypeIndex;
  readonly traits: ReadonlyMap<string, TraitDecl>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly boundAliasCtx: BoundAliasContext;
  readonly projTraitLookup: ProjTraitLookup;
  readonly evalConstInt?: (e: Expr) => number | null;
  readonly targetPtrBytes?: 4 | 8;
}

const MAX_ASSOC_DEPTH = 32;

function assocProjKey(t: TypeName): string {
  return `${t.declKey ?? ""}:${t.path.join(".")}<${t.segArgs.map((sa) => sa.length).join(",")}>@${t.projTrait ?? ""}`;
}

/**
 * 尝试将单个具体关联类型投影（含多跳如 `Root.N2.N3`）沿 `AssocTypeIndex` 完整归约。
 * 任一跳找不到唯一匹配或命中环/超限时返回 `null`（由调用方决定失败关闭）。
 */
export function tryResolveConcreteAssocProj(
  t: TypeName,
  ctx: AssocReduceContext,
  seen: Set<string> = new Set(),
  depth = 0,
): TypeExpr | null {
  if (!isConcreteAssocProj(t) || depth >= MAX_ASSOC_DEPTH) return null;
  const key = assocProjKey(t);
  if (seen.has(key)) return null;
  const nextSeen = new Set(seen);
  nextSeen.add(key);

  const declSegs = concreteAssocProjDeclSegs(t);
  if (declSegs === null) return null;
  let cur: TypeExpr = {
    ...t,
    path: t.path.slice(0, declSegs),
    segArgs: t.segArgs.slice(0, declSegs),
    declKey: t.declKey,
    declSegs,
    projTrait: undefined,
  };
  const assocSegs = t.path.slice(declSegs);
  let curTraitKey: string | undefined = t.projTrait;
  let prevDeclaringTrait: string | undefined = undefined;
  const ptrBytes: 4 | 8 = ctx.targetPtrBytes ?? 8;
  const matchOpts: MatchImplTargetOptions = {
    typeAliases: ctx.typeAliases,
    evalConstInt: ctx.evalConstInt,
    targetPtrBytes: ptrBytes,
  };

  for (let i = 0; i < assocSegs.length; i += 1) {
    const assocName = assocSegs[i]!;
    cur = reduceTypeWithAssocInternal(cur, ctx, false, nextSeen, depth + 1);
    if (i > 0 && curTraitKey === undefined && prevDeclaringTrait !== undefined) {
      curTraitKey = findNextHopTrait(prevDeclaringTrait, assocSegs[i - 1]!, assocName, ctx.traits, ctx.boundAliasCtx);
    }
    const headKey = implTargetHeadKey(cur);
    const headKeys = new Set<string>([headKey]);
    if (headKey === "isize") headKeys.add(ptrBytes === 4 ? "i32" : "i64");
    else if (headKey === "usize") headKeys.add(ptrBytes === 4 ? "u32" : "u64");
    else if (headKey === (ptrBytes === 4 ? "i32" : "i64")) headKeys.add("isize");
    else if (headKey === (ptrBytes === 4 ? "u32" : "u64")) headKeys.add("usize");
    const candSet = new Set<AssocBindingEntry>();
    for (const hk of headKeys) {
      for (const c of ctx.assocIndex.byHeadAndAssoc.get(`${hk}::${assocName}`) ?? []) candSet.add(c);
    }
    if (headKey !== "*") {
      for (const c of ctx.assocIndex.byHeadAndAssoc.get(`*::${assocName}`) ?? []) candSet.add(c);
    }
    let cands: readonly AssocBindingEntry[] = [...candSet];
    if (curTraitKey !== undefined) {
      const filtered = cands.filter((c) => traitKeyMatchesFilter(c.traitKey, curTraitKey!, ctx.traits, ctx.boundAliasCtx));
      if (filtered.length > 0) cands = filtered;
      else return null;
    }

    const matched: { readonly entry: AssocBindingEntry; readonly env: Map<string, TypeExpr> }[] = [];
    for (const c of cands) {
      const env = new Map<string, TypeExpr>();
      if (matchImplTargetPattern(c.targetPattern, cur, c.tpNames, env, matchOpts)) {
        matched.push({ entry: c, env });
      }
    }
    if (matched.length === 0) return null;

    // 精确具体特化（无泛型形参）优先于泛化 impl（配对 .jni/.jn 去重已由 buildAssocTypeIndex 完成）
    const exactMatched = matched.filter((m) => m.entry.impl.typeParams.length === 0);
    const chosenList = exactMatched.length > 0 ? exactMatched : matched;
    if (chosenList.length !== 1) return null;

    const chosen = chosenList[0]!;
    const implArgs = chosen.entry.impl.typeParams.map((tp) => chosen.env.get(tp.name) ?? ({
      kind: "TypeName",
      path: [tp.name],
      segArgs: [[]],
      span: tp.span,
    } as TypeExpr));
    let rhs: TypeExpr = substSelfType(chosen.entry.binding.bound, cur, chosen.entry.traitKey);
    if (chosen.entry.impl.typeParams.length > 0) {
      rhs = substTypeParamsStatic(rhs, chosen.entry.impl.typeParams, implArgs, ctx.projTraitLookup, { substConstArgs: true });
    }
    rhs = reduceTypeWithAssocInternal(rhs, ctx, false, nextSeen, depth + 1);
    prevDeclaringTrait = chosen.entry.traitKey;
    curTraitKey = undefined;
    cur = rhs;
  }

  return cur;
}

function reduceTypeWithAssocInternal(
  raw: TypeExpr,
  ctx: AssocReduceContext,
  strict: boolean,
  seen: Set<string>,
  depth: number,
): TypeExpr {
  if (depth >= MAX_ASSOC_DEPTH) {
    if (strict && isConcreteAssocProj(raw)) {
      throw new AssocProjUnresolvedError(`具体关联类型投影归约超跳数上限（${MAX_ASSOC_DEPTH}）：${(raw as TypeName).path.join(".")}`);
    }
    return raw;
  }
  switch (raw.kind) {
    case "TypeName": {
      const nextSegArgs = raw.segArgs.map((sa) =>
        sa.map((a) => reduceTypeWithAssocInternal(a, ctx, strict, seen, depth + 1)),
      );
      const changedArgs = nextSegArgs.some((sa, i) => sa.some((a, j) => a !== raw.segArgs[i]![j]));
      const t: TypeName = changedArgs ? { ...raw, segArgs: nextSegArgs } : raw;

      if (isConcreteAssocProj(t)) {
        const resolved = tryResolveConcreteAssocProj(t, ctx, seen, depth);
        if (resolved === null) {
          if (strict) {
            throw new AssocProjUnresolvedError(
              `无法解析具体关联类型投影 \`${t.path.join(".")}\`${t.projTrait !== undefined ? `（trait=${t.projTrait}）` : ""}`,
            );
          }
          return t;
        }
        const nextSeen = new Set(seen);
        nextSeen.add(assocProjKey(t));
        return reduceTypeWithAssocInternal(resolved, ctx, strict, nextSeen, depth + 1);
      }

      if (ctx.typeAliases.size > 0) {
        const expanded = expandAliasWithMap(t, ctx.typeAliases);
        if (expanded !== t) {
          return reduceTypeWithAssocInternal(expanded, ctx, strict, seen, depth + 1);
        }
      }
      return t;
    }
    case "TypeNullable": {
      const inner = reduceTypeWithAssocInternal(raw.inner, ctx, strict, seen, depth + 1);
      return inner === raw.inner ? raw : { ...raw, inner };
    }
    case "TypeRef": {
      const inner = reduceTypeWithAssocInternal(raw.inner, ctx, strict, seen, depth + 1);
      return inner === raw.inner ? raw : { ...raw, inner };
    }
    case "TypeArray": {
      const elem = reduceTypeWithAssocInternal(raw.elem, ctx, strict, seen, depth + 1);
      return elem === raw.elem ? raw : { ...raw, elem };
    }
    case "TypeSlice": {
      const elem = reduceTypeWithAssocInternal(raw.elem, ctx, strict, seen, depth + 1);
      return elem === raw.elem ? raw : { ...raw, elem };
    }
    case "TypeTuple": {
      const items = raw.items.map((x) => reduceTypeWithAssocInternal(x, ctx, strict, seen, depth + 1));
      return items.every((x, i) => x === raw.items[i]) ? raw : { ...raw, items };
    }
    case "TypeResult": {
      const ok = reduceTypeWithAssocInternal(raw.ok, ctx, strict, seen, depth + 1);
      return ok === raw.ok ? raw : { ...raw, ok };
    }
    case "TypeFn": {
      const params = raw.params.map((p) => reduceTypeWithAssocInternal(p, ctx, strict, seen, depth + 1));
      const retTy = reduceTypeWithAssocInternal(raw.ret.type, ctx, strict, seen, depth + 1);
      const sameParams = params.every((p, i) => p === raw.params[i]);
      return sameParams && retTy === raw.ret.type ? raw : { ...raw, params, ret: { ...raw.ret, type: retTy } };
    }
    case "TypeDyn": {
      const target = reduceTypeWithAssocInternal(raw.target, ctx, strict, seen, depth + 1);
      return target === raw.target || target.kind !== "TypeName" ? raw : { ...raw, target };
    }
    case "TypeConstArg":
      return raw;
  }
}

/**
 * 统一递归展开别名并归约全部多跳具体关联类型投影至不动点。
 * `strict: true`（默认）时任何残留的 `isConcreteAssocProj` 必抛 `AssocProjUnresolvedError`（FC-1），严禁静默退化宿主。
 */
export function reduceTypeWithAssoc(
  raw: TypeExpr,
  ctx: AssocReduceContext,
  opts?: { readonly strict?: boolean },
): TypeExpr {
  return reduceTypeWithAssocInternal(raw, ctx, opts?.strict ?? true, new Set(), 0);
}

/** 从静态路径表达式（`A` / `m.A` / `a.b.C`）提取段列表与末段 declKey，供 lower/mono 与 backend/c99 共用（关闭 D407） */
export function extractStaticTypePathWithKey(
  e: Expr,
): { readonly path: readonly string[]; readonly declKey: string | undefined } | null {
  if (e.kind === "IdentExpr") {
    return { path: [e.name], declKey: e.declKey };
  }
  if (e.kind === "FieldExpr") {
    const base = extractStaticTypePathWithKey(e.target);
    if (base === null) return null;
    return { path: [...base.path, e.name], declKey: e.declKey };
  }
  return null;
}

/**
 * 单一中立层静态类型路径头别名展开辅助（关闭 D407）：
 * 将静态路径头（如 `A.mk()`、`A.K`、`m.AliasS.mk()`、`EA.Code(1)` 中的类型头）构造为 TypeName 后经
 * `expandAliasWithMap`（与可选 `resolveType`）展开为真实具体目标类型，保留展开后的 `declKey` 与类型实参。
 * 由 `lower/mono.ts` 与 `backend/c99/` 共用，严禁在两层重复实现。
 */
export function resolveStaticTypePathHead(
  path: readonly string[],
  declKey: string | undefined,
  implArgs: readonly TypeExpr[],
  span: SourceSpan,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
  resolveType?: (t: TypeExpr) => TypeExpr,
): TypeExpr {
  if (path.length === 0) {
    return { kind: "TypeName", path: [], segArgs: [], span };
  }
  const probeHead: TypeName = {
    kind: "TypeName",
    path,
    segArgs: path.map(() => []),
    ...(declKey !== undefined ? { declKey, declSegs: path.length } : {}),
    span,
  };
  const probeAlias =
    typeAliases.size > 0 && (path.length === 1 || declKey !== undefined)
      ? typeAliases.get(nomName(probeHead))
      : undefined;
  // 具体泛型别名（如 `type BoxI = Box<i64>`）或部分特化泛型别名（如 `type IntPair<T> = Pair<i64, T>`，
  // 自身 typeParams.length !== implArgs.length）：先追到底层名义宿主再挂入调用点已解析的 `implArgs`（关闭 D417）
  const partialOrNullaryAlias = probeAlias !== undefined && probeAlias.typeParams.length !== implArgs.length;
  const headSegArgs =
    probeAlias !== undefined && probeAlias.typeParams.length === 0
      ? []
      : partialOrNullaryAlias
        ? probeAlias.typeParams.map((tp): TypeExpr => ({ kind: "TypeName", path: [tp.name], segArgs: [[]], span: tp.span }))
        : implArgs;
  const rawHead: TypeName = {
    kind: "TypeName",
    path,
    segArgs: path.map((_, i) => (i === path.length - 1 ? headSegArgs : [])),
    ...(declKey !== undefined ? { declKey, declSegs: path.length } : {}),
    span,
  };
  let expanded = typeAliases.size > 0 ? expandAliasWithMap(rawHead, typeAliases) : rawHead;
  if (
    implArgs.length > 0 &&
    expanded.kind === "TypeName" &&
    partialOrNullaryAlias &&
    (probeAlias.typeParams.length > 0 || lastTypeArgs(expanded).length === 0)
  ) {
    const expLastIdx = expanded.segArgs.length - 1;
    expanded = {
      ...expanded,
      segArgs: expanded.segArgs.map((sa, i) => (i === expLastIdx ? implArgs : sa)),
    };
  }
  return resolveType !== undefined ? resolveType(expanded) : expanded;
}

export interface StructInvariantWeavePolicy {
  readonly weave: boolean;
  readonly entry: boolean;
  readonly exit: boolean;
  readonly raiseExit: boolean;
}

/**
 * 规范化 impl 目标类型形状键（用于区分具体切片 `[]i64` vs `[]u8`、`mut []T` vs `[]T`、泛型 `[]$0`、函数类型模态与错误域、动态对象、名义宿主等；与 impl 类型形参命名无关，闭合 D514）。
 */
export function blueprintImplTargetKey(
  t: TypeExpr,
  implTypeParams: readonly TypeParam[] = [],
  typeAliases?: ReadonlyMap<string, TypeAliasDecl>,
): string | null {
  const tpIndex = new Map<string, number>();
  implTypeParams.forEach((tp, i) => tpIndex.set(tp.name, i));
  const go = (raw: TypeExpr): string | null => {
    if (raw.kind === "TypeName" && raw.path.length === 1 && (raw.segArgs[0]?.length ?? 0) === 0) {
      const idx = tpIndex.get(raw.path[0]!);
      if (idx !== undefined) return `$${idx}`;
    }
    const x = typeAliases !== undefined && typeAliases.size > 0
      ? expandAliasWithMap(raw, typeAliases)
      : raw;
    switch (x.kind) {
      case "TypeName": {
        if (x.path.length === 1 && (x.segArgs[0]?.length ?? 0) === 0) {
          const idx = tpIndex.get(x.path[0]!);
          if (idx !== undefined) return `$${idx}`;
        }
        const head = nomName(x);
        const targs = x.segArgs[x.segArgs.length - 1] ?? [];
        if (targs.length === 0) return head;
        const parts = targs.map((a) => go(a) ?? "?");
        return `${head}<${parts.join(",")}>`;
      }
      case "TypeSlice": {
        const el = go(x.elem);
        return el !== null ? `${x.mutable === true ? "mut []" : "[]"}${el}` : null;
      }
      case "TypeArray": {
        const el = go(x.elem);
        if (el === null) return null;
        const lenStr =
          x.len !== ""
            ? x.len.replaceAll("_", "")
            : x.lenExpr !== undefined && x.lenExpr.kind === "IdentExpr" && tpIndex.has(x.lenExpr.name)
              ? `$${tpIndex.get(x.lenExpr.name)!}`
              : "*";
        return `[${lenStr}]${el}`;
      }
      case "TypeTuple":
        return `(${x.items.map((i) => go(i) ?? "?").join(",")})`;
      case "TypeNullable": {
        const inn = go(x.inner);
        return inn !== null ? `?(${inn})` : null;
      }
      case "TypeRef": {
        const inn = go(x.inner);
        if (inn === null) return null;
        const head = x.params.length > 0 ? `${x.ctor}(${x.params.join(",")})` : x.ctor;
        return `${head} ${inn}`;
      }
      case "TypeFn": {
        const ps = x.params.map((p, i) => formatFnParamKey(x.paramModes[i], go(p) ?? "?")).join(",");
        const retStr = x.ret !== null
          ? (x.ret.type.kind === "TypeFn" ? `(${go(x.ret.type) ?? "?"})` : (go(x.ret.type) ?? "?"))
          : "void";
        const errKey = x.ret !== null ? canonicalErrorSpecKey(x.ret.error, typeAliases) : null;
        return `fn(${ps})->${retStr}${formatFnErrorSuffix(errKey)}`;
      }
      case "TypeDyn": {
        const args = lastTypeArgs(x.target);
        const head = `${x.mode === "mut" ? "mut " : ""}dyn ${nomName(x.target)}`;
        return args.length === 0 ? head : `${head}<${args.map((a) => go(a) ?? "?").join(",")}>`;
      }
      case "TypeResult":
        return `${go(x.ok) ?? "?"}${formatFnErrorSuffix(canonicalErrorSpecKey(x.error, typeAliases))}`;
      case "TypeConstArg": {
        if (x.expr.kind === "LiteralExpr") return `#${x.expr.value.replaceAll("_", "")}`;
        if (x.expr.kind === "IdentExpr") {
          const idx = tpIndex.get(x.expr.name);
          return idx !== undefined ? `#$${idx}` : `#${x.expr.name}`;
        }
        return "#*";
      }
    }
  };
  return go(t);
}

export interface BlueprintFnKeySpec {
  readonly modKey: string;
  readonly fnName: string;
  readonly implDecl?: ImplDecl | null;
  readonly selfType?: TypeExpr | null;
  readonly traitKey?: string | null;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
}

/**
 * 蓝图函数/方法唯一身份键（关闭 D443，设计卡 FC-5；由 `backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/` 共用）：
 * - 自由函数：仅按 `unameOfKey(declKeyOfDecl(modKey, fnName))` 建键，绝不写裸名、绝不回退裸名；
 * - 方法：优先按 `implDecl` 目标类型形状与 `traitKey` 建键（`${traitKey}#${targetKey}.${fnName}` 或 `${targetKey}.${fnName}`），
 *   同目标类型不同 Trait / 不同具体切片特化互不碰撞，且绝不回退自由函数键或裸名。
 */
export function blueprintContractKey(spec: BlueprintFnKeySpec): string | null {
  if (spec.implDecl !== undefined && spec.implDecl !== null) {
    const resolved = spec.typeAliases !== undefined
      ? resolveImplTargetType(spec.implDecl, spec.typeAliases)
      : (spec.implDecl.forType ?? spec.implDecl.target);
    const targetKey = blueprintImplTargetKey(resolved, spec.implDecl.typeParams, spec.typeAliases);
    if (targetKey === null) return null;
    const traitKey = spec.traitKey !== undefined
      ? spec.traitKey
      : (spec.implDecl.forType !== null ? nomName(spec.implDecl.target) : null);
    return traitKey !== null ? `${traitKey}#${targetKey}.${spec.fnName}` : `${targetKey}.${spec.fnName}`;
  }
  if (spec.selfType !== undefined && spec.selfType !== null) {
    const targetKey = blueprintImplTargetKey(spec.selfType, [], spec.typeAliases);
    if (targetKey === null) return null;
    const traitKey = spec.traitKey ?? null;
    return traitKey !== null ? `${traitKey}#${targetKey}.${spec.fnName}` : `${targetKey}.${spec.fnName}`;
  }
  return unameOfKey(declKeyOfDecl(spec.modKey, spec.fnName));
}

/**
 * 单一中立层蓝图声明查找入口（关闭 D443，设计卡 FC-5）：双后端与单态化层共用，彻底消灭裸名回退与双端键分叉。
 */
export function lookupFnBlueprintDecl<T>(
  blueprints: ReadonlyMap<string, T>,
  spec: BlueprintFnKeySpec,
): T | undefined {
  const key = blueprintContractKey(spec);
  return key !== null ? blueprints.get(key) : undefined;
}

/**
 * 单一中立层 `struct invariant` 方法编织判定（R02 §4 / R03 §4.2，关闭 D418；jrt 与 C99 共用，禁止双端各写一份）：
 * 仅对含 `invariant` 声明的名义 `struct` 的显式 `pub` 实例方法编织（`impl Trait for S` 省略 `pub` 不编织；
 * `drop(own self)` 析构钩子不编织）；入口必检，`own self` 出口不检，`mut self` 异常/错误出口亦须检查。
 */
export function structInvariantWeavePolicy(
  fnDecl: FnDecl,
  blueprintDecl: FnDecl | null | undefined,
  implDecl: ImplDecl | null | undefined,
  hasInvariants: boolean,
): StructInvariantWeavePolicy {
  const NONE: StructInvariantWeavePolicy = { weave: false, entry: false, exit: false, raiseExit: false };
  if (!hasInvariants || implDecl === null || implDecl === undefined) return NONE;
  if (isDropHook(fnDecl, hostOfImpl(implDecl))) return NONE;
  const selfParam = fnDecl.params[0];
  if (selfParam === undefined || !selfParam.isSelf) return NONE;
  const isExplicitPub = fnDecl.vis === "pub" || blueprintDecl?.vis === "pub";
  if (!isExplicitPub) return NONE;
  const isOwn = selfParam.mode === "own";
  const isMut = selfParam.mode === "mut";
  return {
    weave: true,
    entry: true,
    exit: !isOwn,
    raiseExit: isMut,
  };
}

// ============================================================================
// D464：Trait 契约合并、参数名与类型形参重绑定（中立层唯一真值源，双后端 / mono / decl_rules 共用）
// ============================================================================

/**
 * 合并配对 `.jni` / `.jn` 两侧同名 `TraitDecl`，保留 `.jni` 蓝图侧成员的契约与任意一侧的默认方法体，
 * 防止 `.jn` 重述 `trait` 覆写丢失 `requires` / `ensures`（与 D418 `StructDecl` `invariant` 合并同构，设计卡 FC-12）。
 */
export function mergeTraitDeclContracts(
  prev: TraitDecl | undefined,
  next: TraitDecl,
): TraitDecl {
  if (prev === undefined || prev === next) return next;
  const prevFns = new Map<string, FnDecl>();
  for (const m of prev.members) {
    if (m.kind === "FnDecl") prevFns.set(m.name, m);
  }
  let changed = false;
  const members = next.members.map((m) => {
    if (m.kind !== "FnDecl") return m;
    const pm = prevFns.get(m.name);
    if (pm === undefined) return m;
    const mergedContracts =
      m.contracts.length === 0 && pm.contracts.length > 0
        ? pm.contracts
        : pm.contracts.length > 0 && pm.contracts !== m.contracts
          ? [...pm.contracts, ...m.contracts]
          : m.contracts;
    const mergedBody = m.body ?? pm.body;
    if (mergedContracts !== m.contracts || mergedBody !== m.body) {
      changed = true;
      return { ...m, contracts: mergedContracts, body: mergedBody };
    }
    return m;
  });
  return changed ? { ...next, members } : next;
}

/** 将常量泛型实参（TypeConstArg 或具名常量路径 TypeName）转为可求值 Expr */
export function constArgToExpr(arg: TypeExpr): Expr | null {
  if (arg.kind === "TypeConstArg") return arg.expr;
  if (arg.kind === "TypeName" && arg.path.length > 0 && lastTypeArgs(arg).length === 0) {
    let expr: Expr = {
      kind: "IdentExpr",
      name: arg.path[0]!,
      ...(arg.path.length === 1 && arg.declKey !== undefined ? { declKey: arg.declKey } : {}),
      span: arg.span,
    } as Expr;
    for (let i = 1; i < arg.path.length; i++) {
      expr = {
        kind: "FieldExpr",
        target: expr,
        name: arg.path[i]!,
        ...(i === arg.path.length - 1 && arg.declKey !== undefined ? { declKey: arg.declKey } : {}),
        span: arg.span,
      } as Expr;
    }
    return expr;
  }
  return null;
}

export interface TraitContractRebindOptions {
  /** Trait 方法值形参名 / 常量泛型形参名 → impl 对应形参名（仅含确实改名的项） */
  readonly paramRename?: ReadonlyMap<string, string>;
  /** Trait 级常量泛型形参名 → impl 处绑定的具体常量表达式（字面量 / 模块常量 / 复合常量表达式） */
  readonly constExprSubst?: ReadonlyMap<string, Expr>;
  /** impl 目标宿主类型（用于代换 Self / Self.Assoc） */
  readonly selfType?: TypeExpr | null;
  /** 所实现 Trait 的唯一键（用于 Self.Assoc 补写 projTrait） */
  readonly traitKey?: string | null;
  /** Trait 级与方法级待代换的类型/常量形参 */
  readonly typeParams?: readonly TypeParam[];
  /** 与 typeParams 逐位对应的实参类型 */
  readonly typeArgs?: readonly TypeExpr[];
}

type RebindValueTarget =
  | { readonly kind: "rename"; readonly name: string }
  | { readonly kind: "expr"; readonly expr: Expr };

function collectPatternBindNames(p: Pattern, out: Set<string>): void {
  switch (p.kind) {
    case "PatternBinding":
      out.add(p.name);
      return;
    case "PatternTuple":
      for (const it of p.items) collectPatternBindNames(it, out);
      return;
    case "PatternSome":
    case "PatternOk":
    case "PatternErr":
      collectPatternBindNames(p.inner, out);
      return;
    case "PatternVariant":
      if (p.tuple !== null) for (const it of p.tuple) collectPatternBindNames(it, out);
      if (p.record !== null) {
        for (const f of p.record) {
          if (f.pattern !== null) collectPatternBindNames(f.pattern, out);
          else out.add(f.name);
        }
      }
      return;
    case "PatternWildcard":
    case "PatternLiteral":
      return;
  }
}

/** 深拷贝核心 AST 表达式子树，确保每个常量表达式替身替换点拥有独立节点身份（避免 C99 重复求值守卫误触发） */
function cloneAstTree<T>(node: T): T {
  if (node === null || node === undefined || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((item) => cloneAstTree(item)) as unknown as T;
  if (Object.getPrototypeOf(node) !== Object.prototype) return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    out[k] = k === "span" ? v : cloneAstTree(v);
  }
  return out as T;
}

/** 收集 AST 子树中出现的标识符名（用于生成不冲突的局部绑定新名与收集替身表达式引用名） */
function collectAstIdentNames(node: unknown, out: Set<string>, includeBinders: boolean): void {
  if (node === null || node === undefined || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const it of node) collectAstIdentNames(it, out, includeBinders);
    return;
  }
  const o = node as Record<string, unknown>;
  const kind = o.kind;
  if (kind === "IdentExpr" && typeof o.name === "string") {
    out.add(o.name);
    return;
  }
  if (includeBinders) {
    if (kind === "PatternBinding" && typeof o.name === "string") out.add(o.name);
    else if (kind === "FieldPattern" && o.pattern === null && typeof o.name === "string") out.add(o.name);
    else if (kind === "VarStmt" && typeof o.name === "string") out.add(o.name);
    else if (kind === "CatchExpr" && typeof o.binder === "string") out.add(o.binder);
    else if (kind === "ForStmt") {
      if (typeof o.item === "string") out.add(o.item);
      if (typeof o.second === "string") out.add(o.second);
    } else if (kind === "LValue" && typeof o.base === "string") out.add(o.base);
    else if (kind === "Param" && typeof o.name === "string") out.add(o.name);
    else if (kind === "VariadicParam" && typeof o.name === "string") out.add(o.name);
    else if (kind === "CaptureItem" && typeof o.name === "string") out.add(o.name);
    else if (kind === "RcheckStmt" && Array.isArray(o.names)) {
      for (const n of o.names) if (typeof n === "string") out.add(n);
    } else if (kind === "NewExpr" && o.head && typeof (o.head as { arena?: unknown }).arena === "string") {
      out.add((o.head as { arena: string }).arena);
    }
  }
  for (const [k, v] of Object.entries(o)) {
    if (k === "span" || k === "ty" || k === "coerce" || k === "inst" || k === "constVal") continue;
    collectAstIdentNames(v, out, includeBinders);
  }
}

const EMPTY_STRING_MAP: ReadonlyMap<string, string> = new Map();

function subtractRename<T>(
  active: ReadonlyMap<string, T>,
  shadowed: ReadonlySet<string>,
): ReadonlyMap<string, T> {
  if (active.size === 0 || shadowed.size === 0) return active;
  let needCopy = false;
  for (const k of shadowed) {
    if (active.has(k)) {
      needCopy = true;
      break;
    }
  }
  if (!needCopy) return active;
  const next = new Map<string, T>();
  for (const [k, v] of active) {
    if (!shadowed.has(k)) next.set(k, v);
  }
  return next;
}

/**
 * 将 Trait 方法的 `requires` / `ensures` 表达式安全重绑定到具体 `impl` 方法上下文（设计卡 FC-12 / FC-13）：
 * - 按词法作用域并行单遍重绑定值形参与常量泛型形参，并在进入任意局部绑定时执行捕获规避（α-重命名冲突的局部绑定）；
 * - 替身常量表达式按替换点深拷贝独立子树，防止节点对象共享；
 * - 对全部 29 类 `Expr` 节点及其 `TypeExpr` / `ty` / `coerce` / `inst` 元数据统一代换 `Self`、Trait 类型/常量形参与方法级类型/常量形参。
 */
export function rebindTraitContractExpr(
  expr: Expr,
  opts: TraitContractRebindOptions,
): Expr {
  const rename0 = opts.paramRename ?? new Map<string, string>();
  const constSubst0 = opts.constExprSubst ?? new Map<string, Expr>();
  const tps = opts.typeParams ?? [];
  const targs = opts.typeArgs ?? [];
  const hasTypeSubst =
    (opts.selfType !== null && opts.selfType !== undefined) ||
    (tps.length > 0 && targs.length > 0);
  if (rename0.size === 0 && constSubst0.size === 0 && !hasTypeSubst) return expr;

  const active0 = new Map<string, RebindValueTarget>();
  for (const [k, v] of constSubst0) active0.set(k, { kind: "expr", expr: v });
  for (const [k, v] of rename0) active0.set(k, { kind: "rename", name: v });

  // 收集表达式与替换表中已出现的全部名字，保证 α-重命名生成的新局部名永不碰撞
  const usedNames = new Set<string>();
  if (active0.size > 0) {
    collectAstIdentNames(expr, usedNames, true);
    for (const [k, v] of rename0) {
      usedNames.add(k);
      usedNames.add(v);
    }
    for (const [k, v] of constSubst0) {
      usedNames.add(k);
      collectAstIdentNames(v, usedNames, false);
    }
  }
  let freshSeq = 0;
  const allocFreshName = (base: string): string => {
    for (;;) {
      freshSeq += 1;
      const cand = `rb_${base}_${freshSeq}`;
      if (!usedNames.has(cand)) {
        usedNames.add(cand);
        return cand;
      }
    }
  };

  const collectTargetNames = (map: ReadonlyMap<string, RebindValueTarget>): Set<string> => {
    const out = new Set<string>();
    for (const target of map.values()) {
      if (target.kind === "rename") {
        out.add(target.name);
      } else {
        collectAstIdentNames(target.expr, out, false);
      }
    }
    return out;
  };

  /** 进入一组局部绑定前：先从 active 剥离被遮蔽的旧键，再对与剩余替换目标冲突的局部绑定分配新名（捕获规避） */
  const enterBinders = (
    active: ReadonlyMap<string, RebindValueTarget>,
    bindNames: ReadonlySet<string>,
  ): {
    readonly bindRenames: ReadonlyMap<string, string>;
    readonly nextActive: ReadonlyMap<string, RebindValueTarget>;
  } => {
    if (bindNames.size === 0) return { bindRenames: EMPTY_STRING_MAP, nextActive: active };
    const remaining = subtractRename(active, bindNames);
    if (remaining.size === 0) return { bindRenames: EMPTY_STRING_MAP, nextActive: remaining };
    const targets = collectTargetNames(remaining);
    const bindRenames = new Map<string, string>();
    for (const name of bindNames) {
      if (name !== "_" && targets.has(name)) {
        bindRenames.set(name, allocFreshName(name));
      }
    }
    if (bindRenames.size === 0) return { bindRenames: EMPTY_STRING_MAP, nextActive: remaining };
    const nextActive = new Map<string, RebindValueTarget>(remaining);
    for (const [oldBind, freshBind] of bindRenames) {
      nextActive.set(oldBind, { kind: "rename", name: freshBind });
    }
    return { bindRenames, nextActive };
  };

  const renameName = (active: ReadonlyMap<string, RebindValueTarget>, name: string): string => {
    const hit = active.get(name);
    return hit !== undefined && hit.kind === "rename" ? hit.name : name;
  };

  const subTy = (t: TypeExpr): TypeExpr => {
    let cur = opts.selfType !== null && opts.selfType !== undefined
      ? substSelfType(t, opts.selfType, opts.traitKey ?? undefined)
      : t;
    if (tps.length > 0 && targs.length > 0) {
      cur = substTypeParamsStatic(cur, tps, targs, undefined, { substConstArgs: true });
    }
    return cur;
  };

  const subCoerce = (cs: readonly Coercion[] | undefined): readonly Coercion[] | undefined => {
    if (cs === undefined || !hasTypeSubst) return cs;
    return cs.map((c) => {
      if (c.kind === "ToDyn" || c.kind === "ToHeapDyn") {
        const nt = subTy(c.trait);
        return {
          ...c,
          trait: nt.kind === "TypeName" ? nt : c.trait,
          eraseTy: subTy(c.eraseTy),
          to: subTy(c.to),
        };
      }
      return { ...c, to: subTy(c.to) };
    });
  };

  const subCallInst = (ci: CallInst | undefined): CallInst | undefined => {
    if (ci === undefined || !hasTypeSubst) return ci;
    return {
      ...ci,
      recvTy: ci.recvTy !== null ? subTy(ci.recvTy) : null,
      implArgs: ci.implArgs.map(subTy),
      dictArgs: ci.dictArgs.map(subTy),
    };
  };

  const subInst = (inst: Inst | undefined): Inst | undefined => {
    if (inst === undefined || !hasTypeSubst) return inst;
    return {
      ...inst,
      ...(inst.call !== undefined ? { call: subCallInst(inst.call) } : {}),
      ...(inst.ctor !== undefined ? { ctor: inst.ctor.map(subTy) } : {}),
      ...(inst.opCall !== undefined ? { opCall: subCallInst(inst.opCall) } : {}),
    };
  };

  const isExtOpaqueTy = (t: TypeExpr | undefined): boolean =>
    t !== undefined && t.kind === "TypeName" && nomName(t) === "<ext_opaque>";

  // Trait 声明期对抽象 Self / 类型形参接收者调用内建或宿主方法（如 std.slice 扩展 Trait 契约中的 self.len()）
  // 会被 decl_check 记成 ext: "package"；代换为具体宿主类型后该过期不透明标记须剥离，保留真实 import_c / 外部包节点的 FC-5 守卫。
  const isTraitAbstractReceiver = (node: Expr): boolean => {
    let cur: Expr = node;
    for (;;) {
      if (cur.kind === "CallExpr") cur = cur.callee;
      else if (cur.kind === "FieldExpr" || cur.kind === "OptChainExpr" || cur.kind === "IndexExpr") cur = cur.target;
      else break;
    }
    if (cur.kind === "SelfExpr" || cur.kind === "ResultExpr") return true;
    if (cur.kind === "IdentExpr" && cur.declKey === undefined && cur.ty !== undefined && !isExtOpaqueTy(cur.ty)) {
      return true;
    }
    return false;
  };

  const withMeta = <E extends Expr>(e: E): E => {
    if (!hasTypeSubst) return e;
    const dropStaleExt = e.ext === "package" && isTraitAbstractReceiver(e);
    const rawTy = e.ty !== undefined ? subTy(e.ty) : undefined;
    const ty = dropStaleExt && isExtOpaqueTy(rawTy) ? undefined : rawTy;
    const coerce = subCoerce(e.coerce);
    const inst = subInst(e.inst);
    if (!dropStaleExt && ty === e.ty && coerce === e.coerce && inst === e.inst) return e;
    const out: Record<string, unknown> = { ...e };
    if (dropStaleExt) delete out.ext;
    if (ty !== undefined) out.ty = ty;
    else delete out.ty;
    if (coerce !== undefined) out.coerce = coerce;
    if (inst !== undefined) out.inst = inst;
    return out as E;
  };

  const rwPat = (p: Pattern, bindRenames: ReadonlyMap<string, string>): Pattern => {
    switch (p.kind) {
      case "PatternWildcard":
        return p;
      case "PatternBinding": {
        const nn = bindRenames.get(p.name);
        return nn !== undefined ? { ...p, name: nn } : p;
      }
      case "PatternLiteral":
        return hasTypeSubst && p.ty !== undefined ? { ...p, ty: subTy(p.ty) } : p;
      case "PatternSome":
      case "PatternOk":
      case "PatternErr":
        return { ...p, inner: rwPat(p.inner, bindRenames) };
      case "PatternTuple":
        return { ...p, items: p.items.map((it) => rwPat(it, bindRenames)) };
      case "PatternVariant": {
        const nt = hasTypeSubst ? subTy(p.type) : p.type;
        return {
          ...p,
          type: nt.kind === "TypeName" ? nt : p.type,
          tuple: p.tuple !== null ? p.tuple.map((it) => rwPat(it, bindRenames)) : null,
          record: p.record !== null
            ? p.record.map((f) => {
                if (f.pattern !== null) return { ...f, pattern: rwPat(f.pattern, bindRenames) };
                const nn = bindRenames.get(f.name);
                if (nn !== undefined) {
                  // 记录模式简写 `{ B }` 展开为 `{ B: rb_B_1 }`，保留字段名不误改
                  return {
                    ...f,
                    mode: null,
                    pattern: { kind: "PatternBinding", mode: f.mode, name: nn, span: f.span },
                  };
                }
                return f;
              })
            : null,
        };
      }
    }
  };

  /** 同步重写含 `x is Pattern`（及 `&&` 链）的条件表达式，统一返回供后续作用域消费的 nextActive */
  const rwCondWithIsBinds = (
    e: Expr,
    active: ReadonlyMap<string, RebindValueTarget>,
  ): { readonly expr: Expr; readonly nextActive: ReadonlyMap<string, RebindValueTarget> } => {
    if (e.kind === "IsTestExpr") {
      const target = rwExpr(e.target, active);
      const names = new Set<string>();
      collectPatternBindNames(e.pattern, names);
      const { bindRenames, nextActive } = enterBinders(active, names);
      const pattern = rwPat(e.pattern, bindRenames);
      return { expr: withMeta({ ...e, target, pattern }), nextActive };
    }
    if (e.kind === "BinaryExpr" && e.op === "&&") {
      const lhs = rwCondWithIsBinds(e.left, active);
      const rhs = rwCondWithIsBinds(e.right, lhs.nextActive);
      return {
        expr: withMeta({ ...e, left: lhs.expr, right: rhs.expr }),
        nextActive: rhs.nextActive,
      };
    }
    return { expr: rwExpr(e, active), nextActive: active };
  };

  const rwBlock = (b: Block, active0: ReadonlyMap<string, RebindValueTarget>): Block => {
    let active = active0;
    const stmts: Stmt[] = [];
    for (const s of b.stmts) {
      const res = rwStmtInBlock(s, active);
      stmts.push(res.stmt);
      active = res.nextActive;
    }
    const tail = b.tail !== null ? rwExpr(b.tail, active) : null;
    return { ...b, stmts, tail };
  };

  const rwStmtInBlock = (
    s: Stmt,
    active: ReadonlyMap<string, RebindValueTarget>,
  ): { readonly stmt: Stmt; readonly nextActive: ReadonlyMap<string, RebindValueTarget> } => {
    switch (s.kind) {
      case "ValStmt": {
        const value = rwExpr(s.value, active);
        const names = new Set<string>();
        collectPatternBindNames(s.pattern, names);
        const { bindRenames, nextActive } = enterBinders(active, names);
        return {
          stmt: {
            ...s,
            pattern: rwPat(s.pattern, bindRenames),
            typeAnn: s.typeAnn !== null && hasTypeSubst ? subTy(s.typeAnn) : s.typeAnn,
            value,
          },
          nextActive,
        };
      }
      case "VarStmt": {
        const value = rwExpr(s.value, active);
        const { bindRenames, nextActive } = enterBinders(active, new Set([s.name]));
        return {
          stmt: {
            ...s,
            name: bindRenames.get(s.name) ?? s.name,
            typeAnn: s.typeAnn !== null && hasTypeSubst ? subTy(s.typeAnn) : s.typeAnn,
            value,
          },
          nextActive,
        };
      }
      case "GuardStmt": {
        const condRes = rwCondWithIsBinds(s.cond, active);
        return {
          stmt: { ...s, cond: condRes.expr, elseBlock: rwBlock(s.elseBlock, active) },
          nextActive: condRes.nextActive,
        };
      }
      case "AnnotatedStmt": {
        const inner = rwStmtInBlock(s.stmt, active);
        return { stmt: { ...s, stmt: inner.stmt }, nextActive: inner.nextActive };
      }
      case "AssignStmt": {
        const nextBase = renameName(active, s.target.base);
        const nextPath = s.target.path.map((seg) =>
          seg.kind === "index" ? { ...seg, index: rwExpr(seg.index, active) } : seg,
        );
        return {
          stmt: {
            ...s,
            target: { ...s.target, base: nextBase, path: nextPath },
            value: rwExpr(s.value, active),
            ...(s.inst !== undefined ? { inst: subInst(s.inst) } : {}),
          },
          nextActive: active,
        };
      }
      case "ForStmt": {
        const iter = rwExpr(s.iter, active);
        const shadows = new Set<string>();
        if (s.item !== null) shadows.add(s.item);
        if (s.second !== null) shadows.add(s.second);
        if (s.itemPattern !== null) collectPatternBindNames(s.itemPattern, shadows);
        const { bindRenames, nextActive: bodyActive } = enterBinders(active, shadows);
        return {
          stmt: {
            ...s,
            item: s.item !== null ? (bindRenames.get(s.item) ?? s.item) : null,
            second: s.second !== null ? (bindRenames.get(s.second) ?? s.second) : null,
            itemPattern: s.itemPattern !== null ? (rwPat(s.itemPattern, bindRenames) as PatternTuple) : null,
            itemType: s.itemType !== null && hasTypeSubst ? subTy(s.itemType) : s.itemType,
            secondType: s.secondType !== null && hasTypeSubst ? subTy(s.secondType) : s.secondType,
            iter,
            ...(s.invariants !== undefined ? { invariants: s.invariants.map((e) => rwExpr(e, bodyActive)) } : {}),
            ...(s.decreases !== undefined ? { decreases: s.decreases.map((e) => rwExpr(e, bodyActive)) } : {}),
            body: rwBlock(s.body, bodyActive),
            ...(s.iterFn !== undefined && s.iterFn.callInst !== undefined && hasTypeSubst
              ? { iterFn: { ...s.iterFn, callInst: subCallInst(s.iterFn.callInst) } }
              : {}),
            ...(s.itemTy !== undefined && hasTypeSubst ? { itemTy: subTy(s.itemTy) } : {}),
            ...(s.secondTy !== undefined && hasTypeSubst ? { secondTy: subTy(s.secondTy) } : {}),
          },
          nextActive: active,
        };
      }
      case "WhileStmt": {
        const condRes = rwCondWithIsBinds(s.cond, active);
        return {
          stmt: {
            ...s,
            cond: condRes.expr,
            ...(s.invariants !== undefined ? { invariants: s.invariants.map((e) => rwExpr(e, condRes.nextActive)) } : {}),
            ...(s.decreases !== undefined ? { decreases: s.decreases.map((e) => rwExpr(e, condRes.nextActive)) } : {}),
            body: rwBlock(s.body, condRes.nextActive),
          },
          nextActive: active,
        };
      }
      case "ReturnStmt":
        return { stmt: { ...s, value: s.value !== null ? rwExpr(s.value, active) : null }, nextActive: active };
      case "RaiseStmt":
        return { stmt: { ...s, value: rwExpr(s.value, active) }, nextActive: active };
      case "YieldStmt":
        return { stmt: { ...s, value: rwExpr(s.value, active) }, nextActive: active };
      case "BreakStmt":
      case "ContinueStmt":
        return { stmt: s, nextActive: active };
      case "MaskStmt":
      case "UncheckStmt":
        return { stmt: { ...s, body: rwBlock(s.body, active) }, nextActive: active };
      case "RcheckStmt":
        return {
          stmt: { ...s, names: s.names.map((n) => renameName(active, n)), body: rwBlock(s.body, active) },
          nextActive: active,
        };
      case "DropStmt":
        return { stmt: { ...s, target: rwExpr(s.target, active) }, nextActive: active };
      case "ExprStmt":
        return { stmt: { ...s, expr: rwExpr(s.expr, active) }, nextActive: active };
    }
  };

  const rwExpr = (e: Expr, active: ReadonlyMap<string, RebindValueTarget>): Expr => {
    switch (e.kind) {
      case "LiteralExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "NullExpr":
      case "ErrorExpr":
        return withMeta(e);
      case "InterpStringExpr":
        return withMeta({ ...e, slots: e.slots.map((s) => rwExpr(s, active)) });
      case "IdentExpr": {
        if (e.declKey === undefined) {
          const hit = active.get(e.name);
          if (hit !== undefined) {
            if (hit.kind === "rename") {
              return withMeta(hit.name !== e.name ? { ...e, name: hit.name } : e);
            }
            const cloned = cloneAstTree(hit.expr);
            const origTy = e.ty !== undefined ? (hasTypeSubst ? subTy(e.ty) : e.ty) : undefined;
            const wantTy =
              cloned.kind === "LiteralExpr" && cloned.litKind === "int" && origTy !== undefined
                ? origTy
                : (cloned.ty ?? origTy);
            const origCoerce =
              e.coerce !== undefined ? (hasTypeSubst ? subCoerce(e.coerce) : e.coerce) : undefined;
            const wantCoerce =
              cloned.coerce === undefined
                ? origCoerce
                : origCoerce === undefined
                  ? cloned.coerce
                  : [...cloned.coerce, ...origCoerce];
            if (wantTy === cloned.ty && wantCoerce === cloned.coerce) return cloned;
            return {
              ...cloned,
              ...(wantTy !== undefined ? { ty: wantTy } : {}),
              ...(wantCoerce !== undefined ? { coerce: wantCoerce } : {}),
            };
          }
        }
        return withMeta(e);
      }
      case "OldExpr":
        return withMeta({ ...e, inner: rwExpr(e.inner, active) });
      case "UnaryExpr":
        return withMeta({ ...e, operand: rwExpr(e.operand, active) });
      case "OwnExpr":
      case "PropagateExpr":
      case "AwaitExpr":
        return withMeta({ ...e, inner: rwExpr(e.inner, active) });
      case "BinaryExpr": {
        if (e.op === "&&") {
          const lhs = rwCondWithIsBinds(e.left, active);
          return withMeta({ ...e, left: lhs.expr, right: rwExpr(e.right, lhs.nextActive) });
        }
        return withMeta({ ...e, left: rwExpr(e.left, active), right: rwExpr(e.right, active) });
      }
      case "IsTestExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active), pattern: rwPat(e.pattern, EMPTY_STRING_MAP) });
      case "DivergeExpr":
        return withMeta({ ...e, value: e.value !== null ? rwExpr(e.value, active) : null });
      case "CallExpr":
        return withMeta({
          ...e,
          callee: rwExpr(e.callee, active),
          args: e.args.map((a) => ({ ...a, value: rwExpr(a.value, active) })),
          ...(e.typeArgs !== undefined && hasTypeSubst ? { typeArgs: e.typeArgs.map(subTy) } : {}),
        });
      case "IndexExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active), index: rwExpr(e.index, active) });
      case "FieldExpr":
      case "OptChainExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active) });
      case "CastExpr":
        return withMeta({
          ...e,
          target: rwExpr(e.target, active),
          toType: hasTypeSubst ? subTy(e.toType) : e.toType,
        });
      case "TypeQueryExpr":
        return withMeta({
          ...e,
          targetType: hasTypeSubst ? subTy(e.targetType) : e.targetType,
        });
      case "CatchExpr": {
        const inner = rwExpr(e.inner, active);
        const { bindRenames, nextActive: bodyActive } =
          e.binder !== null
            ? enterBinders(active, new Set([e.binder]))
            : { bindRenames: EMPTY_STRING_MAP, nextActive: active };
        const binder = e.binder !== null ? (bindRenames.get(e.binder) ?? e.binder) : null;
        const body = e.body.kind === "Block" ? rwBlock(e.body, bodyActive) : rwExpr(e.body, bodyActive);
        return withMeta({
          ...e,
          inner,
          binder,
          body,
          ...(e.binderTy !== undefined && hasTypeSubst ? { binderTy: subTy(e.binderTy) } : {}),
        });
      }
      case "IfExpr": {
        const condRes = rwCondWithIsBinds(e.cond, active);
        const thenBlk = rwBlock(e.then, condRes.nextActive);
        const elseBranch =
          e.elseBranch === null
            ? null
            : e.elseBranch.kind === "Block"
              ? rwBlock(e.elseBranch, active)
              : (rwExpr(e.elseBranch, active) as Extract<Expr, { kind: "IfExpr" }>);
        return withMeta({ ...e, cond: condRes.expr, then: thenBlk, elseBranch });
      }
      case "MatchExpr": {
        const scrutinee = rwExpr(e.scrutinee, active);
        const arms = e.arms.map((arm) => {
          const sh = new Set<string>();
          collectPatternBindNames(arm.pattern, sh);
          const { bindRenames, nextActive: armActive } = enterBinders(active, sh);
          return {
            ...arm,
            pattern: rwPat(arm.pattern, bindRenames),
            guard: arm.guard !== null ? rwExpr(arm.guard, armActive) : null,
            body: arm.body.kind === "Block" ? rwBlock(arm.body, armActive) : rwExpr(arm.body, armActive),
          };
        });
        return withMeta({ ...e, scrutinee, arms });
      }
      case "ClosureExpr": {
        const sh = new Set<string>();
        for (const p of e.params) sh.add(p.name);
        if (e.variadic !== null) sh.add(e.variadic.name);
        for (const cap of e.captures) if (cap.init !== null) sh.add(cap.name);
        const { bindRenames, nextActive: bodyActive } = enterBinders(active, sh);
        const captures = e.captures.map((cap) => ({
          ...cap,
          name: cap.init === null ? renameName(active, cap.name) : (bindRenames.get(cap.name) ?? cap.name),
          init: cap.init !== null ? rwExpr(cap.init, active) : null,
        }));
        const params = e.params.map((p) => ({
          ...p,
          name: bindRenames.get(p.name) ?? p.name,
          type: p.type !== null && hasTypeSubst ? subTy(p.type) : p.type,
          default: p.default !== null ? rwExpr(p.default, active) : null,
        }));
        const variadic =
          e.variadic !== null
            ? {
                ...e.variadic,
                name: bindRenames.get(e.variadic.name) ?? e.variadic.name,
                type: hasTypeSubst ? subTy(e.variadic.type) : e.variadic.type,
              }
            : null;
        const ret = e.ret !== null && hasTypeSubst ? { ...e.ret, type: subTy(e.ret.type) } : e.ret;
        const body = e.body.kind === "Block" ? rwBlock(e.body, bodyActive) : rwExpr(e.body, bodyActive);
        return withMeta({ ...e, captures, params, variadic, ret, body });
      }
      case "ConstructExpr": {
        const head =
          e.head.kind === "RecordHead" && hasTypeSubst
            ? (() => {
                const nt = subTy(e.head.type);
                return nt.kind === "TypeName" ? { ...e.head, type: nt } : e.head;
              })()
            : e.head.kind === "ArrayHead"
              ? {
                  ...e.head,
                  len: rwExpr(e.head.len, active),
                  elem: hasTypeSubst ? subTy(e.head.elem) : e.head.elem,
                }
              : e.head;
        const init =
          e.init.kind === "FieldInits"
            ? { ...e.init, items: e.init.items.map((fi) => ({ ...fi, value: rwExpr(fi.value, active) })) }
            : e.init.kind === "PosInits"
              ? { ...e.init, items: e.init.items.map((it) => rwExpr(it, active)) }
              : { ...e.init, value: rwExpr(e.init.value, active) };
        return withMeta({ ...e, head, init });
      }
      case "NewExpr": {
        const nextArena = e.head.arena !== null ? renameName(active, e.head.arena) : null;
        const head =
          nextArena !== e.head.arena
            ? { ...e.head, arena: nextArena }
            : e.head;
        return withMeta({
          ...e,
          options: e.options.map((o) => ({ ...o, value: rwExpr(o.value, active) })),
          head,
          operand: rwExpr(e.operand, active),
        });
      }
      case "ArrayLitExpr":
      case "TupleExpr":
        return withMeta({ ...e, items: e.items.map((it) => rwExpr(it, active)) });
      case "SpinExpr":
        return withMeta({
          ...e,
          cond: e.cond !== null ? rwExpr(e.cond, active) : null,
          ...(e.forIter !== undefined ? { forIter: rwExpr(e.forIter, active) } : {}),
          then: rwBlock(e.then, active),
          elseBranch:
            e.elseBranch === null
              ? null
              : e.elseBranch.kind === "Block"
                ? rwBlock(e.elseBranch, active)
                : (rwExpr(e.elseBranch, active) as typeof e),
        });
      case "ConstBlockExpr":
        return withMeta({
          ...e,
          body: rwBlock(e.body, active),
        });
      default:
        throw new Error(`rebindTraitContractExpr: 未知 Expr 种类 ${(e as { kind?: string }).kind ?? "?"}（设计卡 FC-12）`);
    }
  };

  return rwExpr(expr, active0);
}

/** 构造 Trait 方法契约到 impl 方法的重绑定选项（位置对齐值形参、Trait/方法类型与常量形参及 Self） */
export function buildTraitContractRebindOptions(spec: {
  readonly traitDecl?: TraitDecl | null;
  readonly traitMember: FnDecl;
  readonly implFn: FnDecl;
  readonly implDecl?: ImplDecl | null;
  readonly selfType?: TypeExpr | null;
  readonly traitKey?: string | null;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
}): TraitContractRebindOptions {
  const paramRename = new Map<string, string>();
  const constExprSubst = new Map<string, Expr>();
  const typeParams: TypeParam[] = [];
  const typeArgs: TypeExpr[] = [];
  const methodTpNames = new Set(spec.traitMember.typeParams.map((tp) => tp.name));

  // 外层到内层作用域序：1. Trait 级类型/常量形参（被方法级同名遮蔽的跳过）
  if (spec.traitDecl !== null && spec.traitDecl !== undefined && spec.implDecl !== null && spec.implDecl !== undefined) {
    const trArgs = lastTypeArgs(spec.implDecl.target);
    const nTr = Math.min(spec.traitDecl.typeParams.length, trArgs.length);
    for (let i = 0; i < nTr; i++) {
      const trTp = spec.traitDecl.typeParams[i]!;
      const trArg = trArgs[i]!;
      if (methodTpNames.has(trTp.name)) continue;
      typeParams.push(trTp);
      typeArgs.push(trArg);
      if (trTp.isConst) {
        if (
          trArg.kind === "TypeName" &&
          trArg.path.length === 1 &&
          (trArg.segArgs[0]?.length ?? 0) === 0 &&
          trArg.declKey === undefined
        ) {
          const targetName = trArg.path[0]!;
          if (trTp.name !== targetName) paramRename.set(trTp.name, targetName);
        } else {
          const ce = constArgToExpr(trArg);
          if (ce !== null) constExprSubst.set(trTp.name, ce);
        }
      }
    }
  }

  // 2. 方法级类型/常量形参（位置对齐，同步写入值侧 paramRename 以支持并行单遍改名与互换）
  const nMethodTp = Math.min(spec.traitMember.typeParams.length, spec.implFn.typeParams.length);
  for (let i = 0; i < nMethodTp; i++) {
    const ttp = spec.traitMember.typeParams[i]!;
    const itp = spec.implFn.typeParams[i]!;
    if (ttp.name !== itp.name) {
      typeParams.push(ttp);
      typeArgs.push(
        ttp.isConst
          ? { kind: "TypeConstArg", expr: { kind: "IdentExpr", name: itp.name, span: itp.span }, span: itp.span }
          : { kind: "TypeName", path: [itp.name], segArgs: [[]], span: itp.span },
      );
      if (ttp.isConst) {
        paramRename.set(ttp.name, itp.name);
      }
    }
  }

  // 3. 方法值形参（最内层，同名时遮蔽外层常量形参）
  const nParams = Math.min(spec.traitMember.params.length, spec.implFn.params.length);
  for (let i = 0; i < nParams; i++) {
    const tp = spec.traitMember.params[i]!;
    const fp = spec.implFn.params[i]!;
    if (tp.isSelf || fp.isSelf) continue;
    paramRename.delete(tp.name);
    constExprSubst.delete(tp.name);
    if (tp.name !== fp.name) paramRename.set(tp.name, fp.name);
  }

  const selfType =
    spec.selfType ??
    (spec.implDecl !== null && spec.implDecl !== undefined
      ? (spec.typeAliases !== undefined
          ? resolveImplTargetType(spec.implDecl, spec.typeAliases)
          : (spec.implDecl.forType ?? spec.implDecl.target))
      : null);
  const traitKey =
    spec.traitKey ??
    (spec.implDecl !== null && spec.implDecl !== undefined && spec.implDecl.forType !== null
      ? nomName(spec.implDecl.target)
      : null);

  return {
    paramRename,
    ...(constExprSubst.size > 0 ? { constExprSubst } : {}),
    selfType,
    traitKey,
    typeParams,
    typeArgs,
  };
}

export interface EffectiveFnContractsSpec {
  readonly fnDecl: FnDecl;
  readonly blueprintDecl?: FnDecl | null;
  readonly implDecl?: ImplDecl | null;
  readonly selfType?: TypeExpr | null;
  /** 可选直接传入已解析的 traitDecl / traitMember（避免下游按名二次查找，设计卡 D464 jrt 接线） */
  readonly traitDecl?: TraitDecl | null;
  readonly traitMember?: FnDecl | null;
  readonly traits?: ReadonlyMap<string, TraitDecl>;
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
}

/**
 * R03 §1.4 有效契约合并唯一入口（D464 根治，设计卡 FC-14；jrt / C99 / mono 三端共用）：
 * - 先汇集 impl 自有与配对 `.jni` 蓝图桩的契约 `implContracts`；
 * - 若为 `impl Trait for T` 且命中 Trait 成员（且非默认方法体自身）：
 *   1. `requires`：`implContracts` 无自有 `requires` 时继承重绑定后的 Trait `requires`（含 `elseExpr`）；
 *      有自有 `requires` 时按 `E0507` 逆变口径仅取 `impl` 较弱前置，不叠加更强 Trait `requires`；
 *   2. `ensures`：始终将重绑定后的 Trait `ensures` 与 `implContracts` 自有 `ensures` 合取。
 */
export function resolveEffectiveFnContracts(
  spec: EffectiveFnContractsSpec,
): readonly ContractClause[] {
  const implContracts: ContractClause[] = [
    ...(spec.blueprintDecl !== undefined && spec.blueprintDecl !== null && spec.blueprintDecl !== spec.fnDecl
      ? spec.blueprintDecl.contracts
      : []),
    ...spec.fnDecl.contracts,
  ];
  const implDecl = spec.implDecl ?? null;
  if (implDecl === null || implDecl.forType === null) return implContracts;

  const traitKey = nomName(implDecl.target);
  const traitDecl = spec.traitDecl ?? spec.traits?.get(traitKey) ?? null;
  const traitMember =
    spec.traitMember ??
    traitDecl?.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === spec.fnDecl.name) ??
    null;
  if (traitMember === null || traitMember === spec.fnDecl || traitMember.contracts.length === 0) {
    return implContracts;
  }

  const rebindOpts = buildTraitContractRebindOptions({
    traitDecl,
    traitMember,
    implFn: spec.fnDecl,
    implDecl,
    selfType: spec.selfType,
    traitKey,
    typeAliases: spec.typeAliases,
  });

  const implHasRequires = implContracts.some((c) => c.kind === "RequiresClause");
  const inherited: ContractClause[] = [];
  for (const c of traitMember.contracts) {
    if (c.kind === "RequiresClause") {
      if (implHasRequires) continue;
      inherited.push({
        ...c,
        expr: rebindTraitContractExpr(c.expr, rebindOpts),
        elseExpr: c.elseExpr !== null ? rebindTraitContractExpr(c.elseExpr, rebindOpts) : null,
      });
    } else {
      inherited.push({
        ...c,
        expr: rebindTraitContractExpr(c.expr, rebindOpts),
      });
    }
  }
  return inherited.length === 0 ? implContracts : [...implContracts, ...inherited];
}

export interface ComputeImplIdOptions {
  readonly typeAliases?: ReadonlyMap<string, TypeAliasDecl>;
  readonly boundAliasCtx?: BoundAliasContext;
  readonly targetPtrBytes?: 4 | 8;
  readonly evalConstInt?: (e: Expr) => number | null;
  readonly knownName?: (name: string) => boolean;
}

/**
 * 与 `decl_check/impl_pat.ts#implIdOf` 同口径的 `implId` 序列化（中立层，零 `verify/` 依赖，供 C99 等后端直接复用检查器写入的 `e.inst.call.implId`）。
 */
export function computeImplId(impl: ImplDecl, opts?: ComputeImplIdOptions): string {
  const aliases = opts?.typeAliases ?? new Map<string, TypeAliasDecl>();
  const ptrBytes = opts?.targetPtrBytes ?? 8;
  const evalConstInt = opts?.evalConstInt;
  const known = opts?.knownName;
  const tpNames = new Set(impl.typeParams.map((tp) => tp.name));
  const normHead = (n: string): string =>
    n === "isize" ? (ptrBytes === 4 ? "i32" : "i64") : n === "usize" ? (ptrBytes === 4 ? "u32" : "u64") : n;
  const asVar = (n: string): boolean => tpNames.has(n) || (known !== undefined && !known(n));

  const astKeyOf = (v: unknown): string => {
    if (v === null || v === undefined) return "null";
    if (typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(astKeyOf).join(",")}]`;
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => !NON_CHILD_KEYS.has(k) && !SYNTAX_MARK_KEYS.has(k))
      .sort()
      .map((k) => `${k}:${astKeyOf(o[k])}`)
      .join(",")}}`;
  };

  const serConstArg = (a: Extract<TypeExpr, { kind: "TypeConstArg" }>): string => {
    const x = a.expr;
    if (x.kind === "IdentExpr" && tpNames.has(x.name)) return `#${x.name}`;
    if (evalConstInt !== undefined) {
      const ev = evalConstInt(x);
      if (ev !== null) return `##${ev}`;
    }
    if (x.kind === "LiteralExpr") {
      const iv = intLitValue(x.value);
      return `##${iv !== null ? iv.toString() : x.value}`;
    }
    if (x.kind === "IdentExpr") return `#${x.name}`;
    return `#expr:${astKeyOf(x)}`;
  };

  const serArrayLen = (x: Extract<TypeExpr, { kind: "TypeArray" }>): string => {
    const lenIdent = x.lenExpr === undefined ? x.len : x.lenExpr.kind === "IdentExpr" ? x.lenExpr.name : null;
    if (
      lenIdent !== null &&
      (tpNames.has(lenIdent) || (known !== undefined && /^[A-Za-z_]/.test(lenIdent) && !known(lenIdent)))
    ) {
      return lenIdent;
    }
    if (x.lenExpr !== undefined) {
      if (evalConstInt !== undefined) {
        const ev = evalConstInt(x.lenExpr);
        if (ev !== null) return String(ev);
      }
      if (x.lenExpr.kind === "LiteralExpr") {
        const iv = intLitValue(x.lenExpr.value);
        if (iv !== null) return iv.toString();
      }
      return `expr:${astKeyOf(x.lenExpr)}`;
    }
    const iv = intLitValue(x.len);
    return iv !== null ? iv.toString() : x.len;
  };

  const serType = (t: TypeExpr): string => {
    const x = expandAliasWithMap(t, aliases);
    switch (x.kind) {
      case "TypeName": {
        const n = nomName(x);
        const args = lastTypeArgs(x);
        if (args.length === 0 && asVar(n)) return `?${n}`;
        const hn = normHead(n);
        if (args.length === 0) return hn;
        const sa = args.map((a) => (a.kind === "TypeConstArg" ? serConstArg(a) : serType(a)));
        return `${hn}<${sa.join(",")}>`;
      }
      case "TypeArray":
        return `[${serArrayLen(x)}]${serType(x.elem)}`;
      case "TypeSlice":
        return `${x.mutable ? "mut " : ""}[]${serType(x.elem)}`;
      case "TypeTuple":
        return `(${x.items.map(serType).join(",")})`;
      case "TypeNullable":
        return `${serType(x.inner)}?`;
      case "TypeRef":
        return `${x.ctor}${x.params.length > 0 ? `(${x.params.join(",")})` : ""} ${serType(x.inner)}`;
      case "TypeFn": {
        const ps = x.params.map((p, i) => formatFnParamKey(x.paramModes[i], serType(p))).join(",");
        const retStr = x.ret !== null
          ? (x.ret.type.kind === "TypeFn" ? `(${serType(x.ret.type)})` : serType(x.ret.type))
          : "void";
        const errKey = x.ret !== null ? canonicalErrorSpecKey(x.ret.error, aliases) : null;
        return `fn(${ps})->${retStr}${formatFnErrorSuffix(errKey)}`;
      }
      case "TypeDyn": {
        const head = `${x.mode === "mut" ? "mut " : ""}dyn ${nomName(x.target)}`;
        const args = lastTypeArgs(x.target);
        if (args.length === 0) return head;
        const sa = args.map((a) => (a.kind === "TypeConstArg" ? serConstArg(a) : serType(a)));
        return `${head}<${sa.join(",")}>`;
      }
      case "TypeResult":
        return `${serType(x.ok)}${formatFnErrorSuffix(canonicalErrorSpecKey(x.error, aliases) ?? "AnyError")}`;
      default:
        return `~${astKeyOf(x)}`;
    }
  };

  const trait = impl.forType !== null ? nomName(impl.target) : "";
  const target = resolveImplTargetType(impl, aliases);
  return `${trait}|${serType(target)}${canonImplBoundsSuffix(impl, opts?.boundAliasCtx)}`;
}
