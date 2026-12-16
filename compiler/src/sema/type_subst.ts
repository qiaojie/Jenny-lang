// ============================================================================
// sema/type_subst —— 纯类型别名展开、关联类型投影头替换与静态实参代换
//
// S2.6-1 从 verify/decl_check/type_utils.ts 完整迁出 7 个纯语义符号，零 verify/ 依赖。
// ============================================================================

import {
  declKeyOf,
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

function structuralTypeEqForMatch(a0: TypeExpr, b0: TypeExpr, opts: MatchImplTargetOptions): boolean {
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
    case "TypeResult":
      return structuralTypeEqForMatch(a.ok, (b as Extract<TypeExpr, { kind: "TypeResult" }>).ok, opts);
    case "TypeFn": {
      const bf = b as Extract<TypeExpr, { kind: "TypeFn" }>;
      return a.params.length === bf.params.length &&
        a.params.every((x, i) => structuralTypeEqForMatch(x, bf.params[i]!, opts)) &&
        structuralTypeEqForMatch(a.ret.type, bf.ret.type, opts);
    }
    case "TypeDyn": {
      const bd = b as Extract<TypeExpr, { kind: "TypeDyn" }>;
      return a.mode === bd.mode && nomName(a.target) === nomName(bd.target);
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
    case "TypeResult":
      return matchImplTargetPattern(p.ok, (a as Extract<TypeExpr, { kind: "TypeResult" }>).ok, tpNames, out, opts);
    case "TypeFn": {
      const aFn = a as Extract<TypeExpr, { kind: "TypeFn" }>;
      if (p.params.length !== aFn.params.length) return false;
      return p.params.every((pp, idx) => matchImplTargetPattern(pp, aFn.params[idx]!, tpNames, out, opts)) &&
        matchImplTargetPattern(p.ret.type, aFn.ret.type, tpNames, out, opts);
    }
    case "TypeDyn": {
      const aDyn = a as Extract<TypeExpr, { kind: "TypeDyn" }>;
      return p.mode === aDyn.mode && nomName(p.target) === nomName(aDyn.target);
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

function normPatternKey(t: TypeExpr, tpIdxMap: ReadonlyMap<string, number>): string {
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && tpIdxMap.has(t.path[0]!)) {
        return `$${tpIdxMap.get(t.path[0]!)!}`;
      }
      const args = lastTypeArgs(t);
      const base = nomName(t);
      return args.length === 0 ? base : `${base}<${args.map((a) => normPatternKey(a, tpIdxMap)).join(",")}>`;
    }
    case "TypeSlice": return `${t.mutable ? "mut " : ""}[]${normPatternKey(t.elem, tpIdxMap)}`;
    case "TypeArray": {
      const lenStr = tpIdxMap.has(t.len) ? `$${tpIdxMap.get(t.len)!}` : t.len;
      return `[${lenStr}]${normPatternKey(t.elem, tpIdxMap)}`;
    }
    case "TypeTuple": return `(${t.items.map((x) => normPatternKey(x, tpIdxMap)).join(",")})`;
    case "TypeNullable": return `(${normPatternKey(t.inner, tpIdxMap)})?`;
    case "TypeRef": return `${t.ctor}(${t.params.join(",")}) ${normPatternKey(t.inner, tpIdxMap)}`;
    case "TypeDyn": return `${t.mode ?? ""} dyn ${nomName(t.target)}`;
    case "TypeResult": return `${normPatternKey(t.ok, tpIdxMap)}!`;
    case "TypeFn": return `fn(${t.params.map((p) => normPatternKey(p, tpIdxMap)).join(",")})->${normPatternKey(t.ret.type, tpIdxMap)}`;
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
      const patKey = normPatternKey(targetPattern, tpIdxMap);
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
 * 规范化 impl 目标类型形状键（用于区分具体切片 `[]i64` vs `[]u8`、`mut []T` vs `[]T`、泛型 `[]$0`、名义宿主等；与 impl 类型形参命名无关）。
 */
export function blueprintImplTargetKey(
  t: TypeExpr,
  implTypeParams: readonly TypeParam[] = [],
): string | null {
  const tpIndex = new Map<string, number>();
  implTypeParams.forEach((tp, i) => tpIndex.set(tp.name, i));
  const go = (x: TypeExpr): string | null => {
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
        return inn !== null ? `${inn}?` : null;
      }
      case "TypeRef": {
        const inn = go(x.inner);
        if (inn === null) return null;
        const head = x.params.length > 0 ? `${x.ctor}(${x.params.join(",")})` : x.ctor;
        return `${head} ${inn}`;
      }
      default:
        return null;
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
    const targetKey = blueprintImplTargetKey(resolved, spec.implDecl.typeParams);
    if (targetKey === null) return null;
    const traitKey = spec.traitKey !== undefined
      ? spec.traitKey
      : (spec.implDecl.forType !== null ? nomName(spec.implDecl.target) : null);
    return traitKey !== null ? `${traitKey}#${targetKey}.${spec.fnName}` : `${targetKey}.${spec.fnName}`;
  }
  if (spec.selfType !== undefined && spec.selfType !== null) {
    const targetKey = blueprintImplTargetKey(spec.selfType);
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

export interface ContractRenameCapture {
  readonly oldName: string;
  readonly newName: string;
  readonly binderName: string;
  readonly span: SourceSpan;
}

export interface TraitContractRebindOptions {
  /** Trait / 配对蓝图方法值形参名 → impl 方法值形参名（仅含确实改名的项） */
  readonly paramRename?: ReadonlyMap<string, string>;
  /** impl 目标宿主类型（用于代换 Self / Self.Assoc） */
  readonly selfType?: TypeExpr | null;
  /** 所实现 Trait 的唯一键（用于 Self.Assoc 补写 projTrait） */
  readonly traitKey?: string | null;
  /** Trait 级与方法级待代换的类型/常量形参 */
  readonly typeParams?: readonly TypeParam[];
  /** 与 typeParams 逐位对应的实参类型 */
  readonly typeArgs?: readonly TypeExpr[];
  /** 节点改写映射回调（供配对蓝图契约沿改写前后传播 declRefs） */
  readonly onNodeMap?: (oldNode: object, newNode: object) => void;
  /** 改名触发局部绑定捕获回调（设计卡 FC-R11） */
  readonly onCapture?: (info: ContractRenameCapture) => void;
}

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

function collectCondIsBindNames(e: Expr, out: Set<string>): void {
  if (e.kind === "IsTestExpr") {
    collectPatternBindNames(e.pattern, out);
  } else if (e.kind === "BinaryExpr" && e.op === "&&") {
    collectCondIsBindNames(e.left, out);
    collectCondIsBindNames(e.right, out);
  }
}

function subtractRename(
  active: ReadonlyMap<string, string>,
  shadowed: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  if (active.size === 0 || shadowed.size === 0) return active;
  let needCopy = false;
  for (const k of shadowed) {
    if (active.has(k)) {
      needCopy = true;
      break;
    }
  }
  if (!needCopy) return active;
  const next = new Map<string, string>();
  for (const [k, v] of active) {
    if (!shadowed.has(k)) next.set(k, v);
  }
  return next;
}

/**
 * 将 Trait 方法的 `requires` / `ensures` 表达式安全重绑定到具体 `impl` 方法上下文（设计卡 FC-12 / FC-13）：
 * - 按词法作用域重命名值形参（尊重闭包/块/`for`/`match`/`if is`/`guard is`/`catch` 内部遮蔽，带 `declKey` 的模块声明永不改名）；
 * - 对全部 29 类 `Expr` 节点及其 `TypeExpr` / `ty` / `coerce` / `inst` 元数据统一代换 `Self`、Trait 类型形参与方法级类型形参。
 */
export function rebindTraitContractExpr(
  expr: Expr,
  opts: TraitContractRebindOptions,
): Expr {
  const rename0 = opts.paramRename ?? new Map<string, string>();
  const tps = opts.typeParams ?? [];
  const targs = opts.typeArgs ?? [];
  const hasTypeSubst =
    (opts.selfType !== null && opts.selfType !== undefined) ||
    (tps.length > 0 && targs.length > 0);
  if (rename0.size === 0 && !hasTypeSubst) return expr;

  const onNodeMap = opts.onNodeMap;
  const onCapture = opts.onCapture;
  const EMPTY_BOUND: ReadonlySet<string> = new Set();

  const mergeBound = (bound: ReadonlySet<string>, added: ReadonlySet<string>): ReadonlySet<string> => {
    if (onCapture === undefined || added.size === 0) return bound;
    const next = new Set(bound);
    for (const k of added) next.add(k);
    return next;
  };

  const renameName = (
    name: string,
    active: ReadonlyMap<string, string>,
    bound: ReadonlySet<string>,
    span: SourceSpan,
  ): string => {
    const nextName = active.get(name);
    if (nextName === undefined || nextName === name) return name;
    if (onCapture !== undefined && bound.has(nextName)) {
      onCapture({ oldName: name, newName: nextName, binderName: nextName, span });
    }
    return nextName;
  };

  const checkTypeCapture = (
    t: TypeExpr,
    active: ReadonlyMap<string, string>,
    bound: ReadonlySet<string>,
  ): void => {
    if (onCapture === undefined || bound.size === 0 || active.size === 0) return;
    const riskNames = new Set<string>();
    for (const [oldName, newName] of active) {
      if (oldName !== newName && bound.has(newName)) riskNames.add(oldName);
    }
    if (riskNames.size === 0 || !typeExprMentionsAnyName(t, riskNames)) return;
    for (const oldName of riskNames) {
      if (typeExprMentionsAnyName(t, new Set([oldName]))) {
        const newName = active.get(oldName)!;
        onCapture({ oldName, newName, binderName: newName, span: t.span });
      }
    }
  };

  const subTy = (t: TypeExpr, active?: ReadonlyMap<string, string>, bound?: ReadonlySet<string>): TypeExpr => {
    if (active !== undefined && bound !== undefined) checkTypeCapture(t, active, bound);
    let cur = opts.selfType !== null && opts.selfType !== undefined
      ? substSelfType(t, opts.selfType, opts.traitKey ?? undefined)
      : t;
    if (tps.length > 0 && targs.length > 0) {
      cur = substTypeParamsStatic(cur, tps, targs, undefined, { substConstArgs: true });
    }
    if (onNodeMap !== undefined && cur !== t) onNodeMap(t, cur);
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
      implArgs: ci.implArgs.map((t) => subTy(t)),
      dictArgs: ci.dictArgs.map((t) => subTy(t)),
    };
  };

  const subInst = (inst: Inst | undefined): Inst | undefined => {
    if (inst === undefined || !hasTypeSubst) return inst;
    return {
      ...inst,
      ...(inst.call !== undefined ? { call: subCallInst(inst.call) } : {}),
      ...(inst.ctor !== undefined ? { ctor: inst.ctor.map((t) => subTy(t)) } : {}),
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

  const rwPat = (p: Pattern): Pattern => {
    switch (p.kind) {
      case "PatternWildcard":
      case "PatternBinding":
        return p;
      case "PatternLiteral":
        return hasTypeSubst && p.ty !== undefined ? { ...p, ty: subTy(p.ty) } : p;
      case "PatternSome":
      case "PatternOk":
      case "PatternErr":
        return { ...p, inner: rwPat(p.inner) };
      case "PatternTuple":
        return { ...p, items: p.items.map(rwPat) };
      case "PatternVariant": {
        const nt = hasTypeSubst ? subTy(p.type) : p.type;
        return {
          ...p,
          type: nt.kind === "TypeName" ? nt : p.type,
          tuple: p.tuple !== null ? p.tuple.map(rwPat) : null,
          record: p.record !== null
            ? p.record.map((f) => (f.pattern !== null ? { ...f, pattern: rwPat(f.pattern) } : f))
            : null,
        };
      }
    }
  };

  const rwBlock = (b: Block, active0: ReadonlyMap<string, string>, bound0: ReadonlySet<string>): Block => {
    let active = active0;
    let bound = bound0;
    const stmts: Stmt[] = [];
    for (const s of b.stmts) {
      const ns = rwStmt(s, active, bound);
      stmts.push(ns);
      if (s.kind === "ValStmt") {
        const names = new Set<string>();
        collectPatternBindNames(s.pattern, names);
        active = subtractRename(active, names);
        bound = mergeBound(bound, names);
      } else if (s.kind === "VarStmt") {
        const names = new Set([s.name]);
        active = subtractRename(active, names);
        bound = mergeBound(bound, names);
      } else if (s.kind === "GuardStmt") {
        const names = new Set<string>();
        collectCondIsBindNames(s.cond, names);
        active = subtractRename(active, names);
        bound = mergeBound(bound, names);
      }
    }
    const tail = b.tail !== null ? rwExpr(b.tail, active, bound) : null;
    return { ...b, stmts, tail };
  };

  const rwStmt = (s: Stmt, active: ReadonlyMap<string, string>, bound: ReadonlySet<string>): Stmt => {
    switch (s.kind) {
      case "ValStmt":
        return {
          ...s,
          pattern: rwPat(s.pattern),
          typeAnn: s.typeAnn !== null && hasTypeSubst ? subTy(s.typeAnn, active, bound) : s.typeAnn,
          value: rwExpr(s.value, active, bound),
        };
      case "VarStmt":
        return {
          ...s,
          typeAnn: s.typeAnn !== null && hasTypeSubst ? subTy(s.typeAnn, active, bound) : s.typeAnn,
          value: rwExpr(s.value, active, bound),
        };
      case "AssignStmt": {
        const nextBase = renameName(s.target.base, active, bound, s.target.span);
        const nextPath = s.target.path.map((seg) =>
          seg.kind === "index" ? { ...seg, index: rwExpr(seg.index, active, bound) } : seg,
        );
        return {
          ...s,
          target: { ...s.target, base: nextBase, path: nextPath },
          value: rwExpr(s.value, active, bound),
          ...(s.inst !== undefined ? { inst: subInst(s.inst) } : {}),
        };
      }
      case "GuardStmt":
        return { ...s, cond: rwExpr(s.cond, active, bound), elseBlock: rwBlock(s.elseBlock, active, bound) };
      case "ForStmt": {
        const shadows = new Set<string>();
        if (s.item !== null) shadows.add(s.item);
        if (s.second !== null) shadows.add(s.second);
        if (s.itemPattern !== null) collectPatternBindNames(s.itemPattern, shadows);
        const bodyActive = subtractRename(active, shadows);
        const bodyBound = mergeBound(bound, shadows);
        return {
          ...s,
          itemType: s.itemType !== null && hasTypeSubst ? subTy(s.itemType, active, bound) : s.itemType,
          secondType: s.secondType !== null && hasTypeSubst ? subTy(s.secondType, active, bound) : s.secondType,
          iter: rwExpr(s.iter, active, bound),
          ...(s.invariants !== undefined ? { invariants: s.invariants.map((e) => rwExpr(e, bodyActive, bodyBound)) } : {}),
          ...(s.decreases !== undefined ? { decreases: s.decreases.map((e) => rwExpr(e, bodyActive, bodyBound)) } : {}),
          body: rwBlock(s.body, bodyActive, bodyBound),
          ...(s.iterFn !== undefined && s.iterFn.callInst !== undefined && hasTypeSubst
            ? { iterFn: { ...s.iterFn, callInst: subCallInst(s.iterFn.callInst) } }
            : {}),
          ...(s.itemTy !== undefined && hasTypeSubst ? { itemTy: subTy(s.itemTy) } : {}),
          ...(s.secondTy !== undefined && hasTypeSubst ? { secondTy: subTy(s.secondTy) } : {}),
        };
      }
      case "WhileStmt": {
        const cond = rwExpr(s.cond, active, bound);
        const shadows = new Set<string>();
        collectCondIsBindNames(s.cond, shadows);
        const bodyActive = subtractRename(active, shadows);
        const bodyBound = mergeBound(bound, shadows);
        return {
          ...s,
          cond,
          ...(s.invariants !== undefined ? { invariants: s.invariants.map((e) => rwExpr(e, bodyActive, bodyBound)) } : {}),
          ...(s.decreases !== undefined ? { decreases: s.decreases.map((e) => rwExpr(e, bodyActive, bodyBound)) } : {}),
          body: rwBlock(s.body, bodyActive, bodyBound),
        };
      }
      case "ReturnStmt":
        return { ...s, value: s.value !== null ? rwExpr(s.value, active, bound) : null };
      case "RaiseStmt":
        return { ...s, value: rwExpr(s.value, active, bound) };
      case "YieldStmt":
        return { ...s, value: rwExpr(s.value, active, bound) };
      case "BreakStmt":
      case "ContinueStmt":
      case "SpinErrorStmt":
        return s;
      case "MaskStmt":
      case "UncheckStmt":
        return { ...s, body: rwBlock(s.body, active, bound) };
      case "RcheckStmt":
        return { ...s, names: s.names.map((n) => renameName(n, active, bound, s.span)), body: rwBlock(s.body, active, bound) };
      case "DropStmt":
        return { ...s, target: rwExpr(s.target, active, bound) };
      case "AnnotatedStmt":
        return { ...s, stmt: rwStmt(s.stmt, active, bound) };
      case "ExprStmt":
        return { ...s, expr: rwExpr(s.expr, active, bound) };
    }
  };

  const rwExprInner = (e: Expr, active: ReadonlyMap<string, string>, bound: ReadonlySet<string>): Expr => {
    switch (e.kind) {
      case "LiteralExpr":
      case "SelfExpr":
      case "ResultExpr":
      case "NullExpr":
      case "ErrorExpr":
      case "MetaIdentExpr":
        return withMeta(e);
      case "InterpStringExpr":
        return withMeta({ ...e, slots: e.slots.map((s) => rwExpr(s, active, bound)) });
      case "IdentExpr": {
        const nextName = e.declKey === undefined ? renameName(e.name, active, bound, e.span) : e.name;
        const base = nextName !== e.name ? { ...e, name: nextName } : e;
        return withMeta(base);
      }
      case "OldExpr":
        return withMeta({ ...e, inner: rwExpr(e.inner, active, bound) });
      case "UnaryExpr":
        return withMeta({ ...e, operand: rwExpr(e.operand, active, bound) });
      case "OwnExpr":
      case "PropagateExpr":
      case "AwaitExpr":
        return withMeta({ ...e, inner: rwExpr(e.inner, active, bound) });
      case "BinaryExpr": {
        const left = rwExpr(e.left, active, bound);
        let rightActive = active;
        let rightBound = bound;
        if (e.op === "&&") {
          const sh = new Set<string>();
          collectCondIsBindNames(e.left, sh);
          rightActive = subtractRename(active, sh);
          rightBound = mergeBound(bound, sh);
        }
        return withMeta({ ...e, left, right: rwExpr(e.right, rightActive, rightBound) });
      }
      case "IsTestExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active, bound), pattern: rwPat(e.pattern) });
      case "DivergeExpr":
        return withMeta({ ...e, value: e.value !== null ? rwExpr(e.value, active, bound) : null });
      case "CallExpr":
        return withMeta({
          ...e,
          callee: rwExpr(e.callee, active, bound),
          args: e.args.map((a) => ({ ...a, value: rwExpr(a.value, active, bound) })),
          ...(e.typeArgs !== undefined && hasTypeSubst ? { typeArgs: e.typeArgs.map((ta) => subTy(ta, active, bound)) } : {}),
        });
      case "IndexExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active, bound), index: rwExpr(e.index, active, bound) });
      case "FieldExpr":
      case "OptChainExpr":
        return withMeta({ ...e, target: rwExpr(e.target, active, bound) });
      case "CastExpr":
        return withMeta({
          ...e,
          target: rwExpr(e.target, active, bound),
          toType: hasTypeSubst ? subTy(e.toType, active, bound) : e.toType,
        });
      case "TypeQueryExpr":
        return withMeta({
          ...e,
          targetType: hasTypeSubst ? subTy(e.targetType, active, bound) : e.targetType,
        });
      case "CatchExpr": {
        const inner = rwExpr(e.inner, active, bound);
        const sh = e.binder !== null ? new Set([e.binder]) : new Set<string>();
        const bodyActive = subtractRename(active, sh);
        const bodyBound = mergeBound(bound, sh);
        const body = e.body.kind === "Block" ? rwBlock(e.body, bodyActive, bodyBound) : rwExpr(e.body, bodyActive, bodyBound);
        return withMeta({
          ...e,
          inner,
          body,
          ...(e.binderTy !== undefined && hasTypeSubst ? { binderTy: subTy(e.binderTy, active, bound) } : {}),
        });
      }
      case "IfExpr": {
        const cond = rwExpr(e.cond, active, bound);
        const sh = new Set<string>();
        collectCondIsBindNames(e.cond, sh);
        const thenBlk = rwBlock(e.then, subtractRename(active, sh), mergeBound(bound, sh));
        const elseBranch =
          e.elseBranch === null
            ? null
            : e.elseBranch.kind === "Block"
              ? rwBlock(e.elseBranch, active, bound)
              : (rwExpr(e.elseBranch, active, bound) as Extract<Expr, { kind: "IfExpr" }>);
        return withMeta({ ...e, cond, then: thenBlk, elseBranch });
      }
      case "MatchExpr": {
        const scrutinee = rwExpr(e.scrutinee, active, bound);
        const arms = e.arms.map((arm) => {
          const sh = new Set<string>();
          collectPatternBindNames(arm.pattern, sh);
          const armActive = subtractRename(active, sh);
          const armBound = mergeBound(bound, sh);
          return {
            ...arm,
            pattern: rwPat(arm.pattern),
            guard: arm.guard !== null ? rwExpr(arm.guard, armActive, armBound) : null,
            body: arm.body.kind === "Block" ? rwBlock(arm.body, armActive, armBound) : rwExpr(arm.body, armActive, armBound),
          };
        });
        return withMeta({ ...e, scrutinee, arms });
      }
      case "ClosureExpr": {
        const captures = e.captures.map((cap) => ({
          ...cap,
          name: cap.init === null ? renameName(cap.name, active, bound, cap.span) : cap.name,
          init: cap.init !== null ? rwExpr(cap.init, active, bound) : null,
        }));
        const params = e.params.map((p) => ({
          ...p,
          type: p.type !== null && hasTypeSubst ? subTy(p.type, active, bound) : p.type,
          default: p.default !== null ? rwExpr(p.default, active, bound) : null,
        }));
        const sh = new Set<string>();
        for (const p of e.params) sh.add(p.name);
        if (e.variadic !== null) sh.add(e.variadic.name);
        for (const cap of e.captures) if (cap.init !== null) sh.add(cap.name);
        const bodyActive = subtractRename(active, sh);
        const bodyBound = mergeBound(bound, sh);
        const ret = e.ret !== null && hasTypeSubst ? { ...e.ret, type: subTy(e.ret.type, active, bound) } : e.ret;
        const body = e.body.kind === "Block" ? rwBlock(e.body, bodyActive, bodyBound) : rwExpr(e.body, bodyActive, bodyBound);
        return withMeta({ ...e, captures, params, ret, body });
      }
      case "ConstructExpr": {
        const head =
          e.head.kind === "RecordHead" && hasTypeSubst
            ? (() => {
                const nt = subTy(e.head.type, active, bound);
                return nt.kind === "TypeName" ? { ...e.head, type: nt } : e.head;
              })()
            : e.head.kind === "ArrayHead"
              ? {
                  ...e.head,
                  len: rwExpr(e.head.len, active, bound),
                  elem: hasTypeSubst ? subTy(e.head.elem, active, bound) : e.head.elem,
                }
              : e.head;
        const init =
          e.init.kind === "FieldInits"
            ? { ...e.init, items: e.init.items.map((fi) => ({ ...fi, value: rwExpr(fi.value, active, bound) })) }
            : e.init.kind === "PosInits"
              ? { ...e.init, items: e.init.items.map((it) => rwExpr(it, active, bound)) }
              : { ...e.init, value: rwExpr(e.init.value, active, bound) };
        return withMeta({ ...e, head, init });
      }
      case "NewExpr": {
        const head =
          e.head.arena !== null && active.has(e.head.arena)
            ? { ...e.head, arena: renameName(e.head.arena, active, bound, e.span) }
            : e.head;
        return withMeta({
          ...e,
          options: e.options.map((o) => ({ ...o, value: rwExpr(o.value, active, bound) })),
          head,
          operand: rwExpr(e.operand, active, bound),
        });
      }
      case "ArrayLitExpr":
      case "TupleExpr":
        return withMeta({ ...e, items: e.items.map((it) => rwExpr(it, active, bound)) });
      case "SpinExpr":
        return withMeta({
          ...e,
          cond: e.cond !== null ? rwExpr(e.cond, active, bound) : null,
          ...(e.forIter !== undefined ? { forIter: rwExpr(e.forIter, active, bound) } : {}),
          then: rwBlock(e.then, active, bound),
          elseBranch:
            e.elseBranch === null
              ? null
              : e.elseBranch.kind === "Block"
                ? rwBlock(e.elseBranch, active, bound)
                : (rwExpr(e.elseBranch, active, bound) as typeof e),
        });
      case "ConstBlockExpr":
        return withMeta({
          ...e,
          body: rwBlock(e.body, active, bound),
        });
      default:
        throw new Error(`rebindTraitContractExpr: 未知 Expr 种类 ${(e as { kind?: string }).kind ?? "?"}（设计卡 FC-12）`);
    }
  };

  const rwExpr = (e: Expr, active: ReadonlyMap<string, string>, bound: ReadonlySet<string>): Expr => {
    const out = rwExprInner(e, active, bound);
    if (onNodeMap !== undefined && out !== e) onNodeMap(e, out);
    return out;
  };

  return rwExpr(expr, rename0, EMPTY_BOUND);
}

/** 构造 Trait 方法契约到 impl 方法的重绑定选项（位置对齐值形参、Trait/方法类型形参与 Self） */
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
  const nParams = Math.min(spec.traitMember.params.length, spec.implFn.params.length);
  for (let i = 0; i < nParams; i++) {
    const tp = spec.traitMember.params[i]!;
    const fp = spec.implFn.params[i]!;
    if (tp.isSelf || fp.isSelf) continue;
    if (tp.name !== fp.name) paramRename.set(tp.name, fp.name);
  }

  const typeParams: TypeParam[] = [];
  const typeArgs: TypeExpr[] = [];
  if (spec.traitDecl !== null && spec.traitDecl !== undefined && spec.implDecl !== null && spec.implDecl !== undefined) {
    const trArgs = lastTypeArgs(spec.implDecl.target);
    const nTr = Math.min(spec.traitDecl.typeParams.length, trArgs.length);
    for (let i = 0; i < nTr; i++) {
      typeParams.push(spec.traitDecl.typeParams[i]!);
      typeArgs.push(trArgs[i]!);
    }
  }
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
    }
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

  return { paramRename, selfType, traitKey, typeParams, typeArgs };
}

export type PairedFnContractRebindResult =
  | { readonly ok: true; readonly options: TraitContractRebindOptions }
  | { readonly ok: false; readonly code: "E0355_SPIN_EVAL_ERROR"; readonly reason: string };

/**
 * 构造配对 `.jni` 蓝图契约到 `.jn` `@spin fn` 实现体的按位重绑定选项（修复卡 S8 / FC-R10）：
 * - 按外层 `impl` 泛型形参 → 内层 `fn` 泛型形参 → 值形参（跳过 `self`）的词法遮蔽顺序用 Map 去重写入；
 * - 支持并行互换（如 `<const A, const B>` ↔ `<const B, const A>`）与单向改名；
 * - 任一层泛型或值形参数量不一致时失败关闭返回 `E0355_SPIN_EVAL_ERROR`。
 */
export function buildPairedFnContractRebindOptions(spec: {
  readonly bpImpl?: ImplDecl | null;
  readonly implDecl?: ImplDecl | null;
  readonly bpFn: FnDecl;
  readonly implFn: FnDecl;
}): PairedFnContractRebindResult {
  const bpImplTps = spec.bpImpl?.typeParams ?? [];
  const implTps = spec.implDecl?.typeParams ?? [];
  if (bpImplTps.length !== implTps.length) {
    return {
      ok: false,
      code: "E0355_SPIN_EVAL_ERROR",
      reason: `配对 .jni 与 .jn 的固有 impl 泛型形参数量不一致（.jni ${bpImplTps.length} 个，.jn ${implTps.length} 个），无法按位重绑定契约`,
    };
  }
  if (spec.bpFn.typeParams.length !== spec.implFn.typeParams.length) {
    return {
      ok: false,
      code: "E0355_SPIN_EVAL_ERROR",
      reason: `配对 .jni 与 .jn 的 \`@spin fn ${spec.implFn.name}\` 泛型形参数量不一致（.jni ${spec.bpFn.typeParams.length} 个，.jn ${spec.implFn.typeParams.length} 个），无法按位重绑定契约`,
    };
  }
  const bpValParams = spec.bpFn.params.filter((p) => !p.isSelf);
  const implValParams = spec.implFn.params.filter((p) => !p.isSelf);
  if (bpValParams.length !== implValParams.length) {
    return {
      ok: false,
      code: "E0355_SPIN_EVAL_ERROR",
      reason: `配对 .jni 与 .jn 的 \`@spin fn ${spec.implFn.name}\` 值形参数量不一致（.jni ${bpValParams.length} 个，.jn ${implValParams.length} 个），无法按位重绑定契约`,
    };
  }

  const typeParamMap = new Map<string, { readonly tp: TypeParam; readonly arg: TypeExpr }>();
  const paramRename = new Map<string, string>();
  const bindTpPair = (bpTp: TypeParam, implTp: TypeParam): void => {
    if (bpTp.name === implTp.name) {
      typeParamMap.delete(bpTp.name);
      paramRename.delete(bpTp.name);
      return;
    }
    const arg: TypeExpr = bpTp.isConst
      ? { kind: "TypeConstArg", expr: { kind: "IdentExpr", name: implTp.name, span: implTp.span }, span: implTp.span }
      : { kind: "TypeName", path: [implTp.name], segArgs: [[]], span: implTp.span };
    typeParamMap.set(bpTp.name, { tp: bpTp, arg });
    // 常量形参与值位类型形参头（如 T.MAX / T is ...）同走 paramRename；同名值形参在下阶段覆盖
    paramRename.set(bpTp.name, implTp.name);
  };

  for (let i = 0; i < bpImplTps.length; i += 1) {
    bindTpPair(bpImplTps[i]!, implTps[i]!);
  }
  for (let i = 0; i < spec.bpFn.typeParams.length; i += 1) {
    bindTpPair(spec.bpFn.typeParams[i]!, spec.implFn.typeParams[i]!);
  }
  for (let i = 0; i < bpValParams.length; i += 1) {
    const bp = bpValParams[i]!;
    const ip = implValParams[i]!;
    if (bp.name === ip.name) {
      paramRename.delete(bp.name);
    } else {
      paramRename.set(bp.name, ip.name);
    }
  }

  const typeParams: TypeParam[] = [];
  const typeArgs: TypeExpr[] = [];
  for (const { tp, arg } of typeParamMap.values()) {
    typeParams.push(tp);
    typeArgs.push(arg);
  }
  return { ok: true, options: { paramRename, typeParams, typeArgs } };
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

// ============================================================================
// 统一 impl 目标规范键与 @spin 模板身份键（设计卡 R1/R2/R3/R5/FC-R1a/FC-R1b，单一真值源）
//
// 约束：禁止引入 sema/const_eval.ts（避免与 const_eval.ts 环依赖），常量求值由调用方经 evalConstKey 注入；
// 禁止调用 nomName / activeNames 全局表，全部名义类型统一按 @${declKey} 编码。
// ============================================================================

export interface ModuleAliasView {
  readonly byKey: ReadonlyMap<string, TypeAliasDecl>;
  readonly byName: ReadonlyMap<string, TypeAliasDecl>;
  /** 定义模块自身声明的裸名 → declKey 映射（补齐未跑 resolveModule 的跨模块 .jni 声明） */
  readonly localDeclKeys: ReadonlyMap<string, string>;
}

/** 收集定义模块专属的别名视图（byKey 覆盖全模块，byName/localDeclKeys 严格限定在 defModFiles，涵盖私有别名） */
export function collectModuleAliases(
  defModFiles: readonly ModuleFile[],
  allFiles: readonly ModuleFile[],
): ModuleAliasView {
  const byKey = new Map<string, TypeAliasDecl>();
  const byName = new Map<string, TypeAliasDecl>();
  const localDeclKeys = new Map<string, string>();
  const seen = new Set<ModuleFile>();
  for (const f of [...allFiles, ...defModFiles]) {
    if (seen.has(f)) continue;
    seen.add(f);
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind === "TypeAliasDecl") {
        byKey.set(declKeyOf(mk, it.name), it);
      }
    }
  }
  for (const f of defModFiles) {
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind === "TypeAliasDecl") {
        byName.set(it.name, it);
        localDeclKeys.set(it.name, declKeyOf(mk, it.name));
      } else if (
        it.kind === "StructDecl" ||
        it.kind === "EnumDecl" ||
        it.kind === "ErrorDecl" ||
        it.kind === "TraitDecl"
      ) {
        localDeclKeys.set(it.name, declKeyOf(mk, it.name));
      }
    }
  }
  return { byKey, byName, localDeclKeys };
}

/** 使用定义模块别名视图展开 TypeExpr（不依赖 activeNames，支持私有别名与泛型别名） */
export function expandTypeWithModuleAliases(
  t: TypeExpr,
  aliases: ModuleAliasView,
  seen: ReadonlySet<string> = new Set(),
): TypeExpr {
  const errSpec = (s: ErrorSpec): ErrorSpec => {
    const one = (n: TypeName): TypeName => {
      const x = expandTypeWithModuleAliases(n, aliases, seen);
      return x.kind === "TypeName" ? x : n;
    };
    if (s.kind === "ErrorSingle") return { ...s, target: one(s.target) };
    if (s.kind === "ErrorUnion") return { ...s, targets: s.targets.map(one) };
    return s;
  };
  switch (t.kind) {
    case "TypeName": {
      const segArgs = t.segArgs.map((sa) => sa.map((a) => expandTypeWithModuleAliases(a, aliases, seen)));
      const segs = t.declKey !== undefined ? (t.declSegs ?? t.path.length) : t.path.length;
      const isWholeAlias = t.path.length === 1 || (t.declKey !== undefined && segs === t.path.length);
      const hostArgs = segArgs[segs - 1] ?? [];
      const alias = isWholeAlias
        ? (t.declKey !== undefined ? aliases.byKey.get(t.declKey) : undefined) ??
          (t.path.length === 1 ? aliases.byName.get(t.path[0]!) : undefined)
        : undefined;
      const seenKey = t.declKey ?? (t.path.length === 1 ? t.path[0]! : t.path.join("."));
      if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1 && alias.typeParams.length === hostArgs.length) {
        const nextSeen = new Set(seen);
        nextSeen.add(seenKey);
        let body = alias.targets[0]!;
        if (alias.typeParams.length > 0) {
          body = substTypeParamsStatic(body, alias.typeParams, hostArgs, undefined, { substConstArgs: true });
        }
        return expandTypeWithModuleAliases(body, aliases, nextSeen);
      }
      if (segArgs.every((sa, i) => sa.every((a, j) => a === t.segArgs[i]![j]))) return t;
      return { ...t, segArgs };
    }
    case "TypeNullable":
      return { ...t, inner: expandTypeWithModuleAliases(t.inner, aliases, seen) };
    case "TypeRef":
      return { ...t, inner: expandTypeWithModuleAliases(t.inner, aliases, seen) };
    case "TypeArray":
    case "TypeSlice":
      return { ...t, elem: expandTypeWithModuleAliases(t.elem, aliases, seen) };
    case "TypeTuple":
      return { ...t, items: t.items.map((x) => expandTypeWithModuleAliases(x, aliases, seen)) };
    case "TypeResult":
      return { ...t, ok: expandTypeWithModuleAliases(t.ok, aliases, seen), error: errSpec(t.error) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => expandTypeWithModuleAliases(p, aliases, seen)),
        ret: {
          ...t.ret,
          type: expandTypeWithModuleAliases(t.ret.type, aliases, seen),
          error: t.ret.error === null ? null : errSpec(t.ret.error),
        },
      };
    case "TypeDyn": {
      const target = expandTypeWithModuleAliases(t.target, aliases, seen);
      return target.kind === "TypeName" ? { ...t, target } : t;
    }
    case "TypeConstArg":
      return t;
  }
}

/** 将泛型实参位解析为裸 TypeName 的命名常量（如 `Arr<K>`）规范化为 `TypeConstArg(LiteralExpr)` */
export function normalizeBareConstTypeArg(
  t: TypeExpr,
  evalConstInt?: (e: Expr) => number | bigint | null,
  tpNames?: ReadonlySet<string>,
): TypeExpr {
  if (evalConstInt === undefined) return t;
  const intExpr = (v: number | bigint, span: SourceSpan): Expr => {
    const bv = typeof v === "bigint" ? v : BigInt(Math.trunc(v));
    return bv < 0n
      ? { kind: "UnaryExpr", op: "-", operand: { kind: "LiteralExpr", litKind: "int", value: (-bv).toString(), span }, span }
      : { kind: "LiteralExpr", litKind: "int", value: bv.toString(), span };
  };
  const go = (x: TypeExpr): TypeExpr => {
    switch (x.kind) {
      case "TypeName": {
        if (x.path.length === 1 && (x.segArgs[0]?.length ?? 0) === 0 && !tpNames?.has(x.path[0]!)) {
          const idExpr: Expr = {
            kind: "IdentExpr",
            name: x.path[0]!,
            ...(x.declKey !== undefined ? { declKey: x.declKey } : {}),
            span: x.span,
          };
          const v = evalConstInt(idExpr);
          if (v !== null) return { kind: "TypeConstArg", expr: intExpr(v, x.span), span: x.span };
        }
        let changed = false;
        const nextSegArgs = x.segArgs.map((sa) =>
          sa.map((a) => {
            const na = go(a);
            if (na !== a) changed = true;
            return na;
          }),
        );
        return changed ? { ...x, segArgs: nextSegArgs } : x;
      }
      case "TypeNullable": {
        const inner = go(x.inner);
        return inner === x.inner ? x : { ...x, inner };
      }
      case "TypeRef": {
        const inner = go(x.inner);
        return inner === x.inner ? x : { ...x, inner };
      }
      case "TypeArray":
      case "TypeSlice": {
        const elem = go(x.elem);
        return elem === x.elem ? x : { ...x, elem };
      }
      case "TypeTuple": {
        const items = x.items.map(go);
        return items.every((it, i) => it === x.items[i]) ? x : { ...x, items };
      }
      case "TypeFn": {
        const params = x.params.map(go);
        const retTy = go(x.ret.type);
        return params.every((p, i) => p === x.params[i]) && retTy === x.ret.type
          ? x
          : { ...x, params, ret: { ...x.ret, type: retTy } };
      }
      case "TypeResult": {
        const ok = go(x.ok);
        return ok === x.ok ? x : { ...x, ok };
      }
      case "TypeConstArg": {
        const v = evalConstInt(x.expr);
        return v !== null ? { kind: "TypeConstArg", expr: intExpr(v, x.span), span: x.span } : x;
      }
      case "TypeDyn":
        return x;
    }
  };
  return go(t);
}

export interface CanonicalImplTargetOptions {
  readonly aliases?: ModuleAliasView;
  readonly evalConstKey?: (e: Expr) => string | null;
  /** undefined 时 isize/usize 保持字面（blueprint_signature E0114 口径）；4/8 时按指针位宽归一 */
  readonly targetPtrBytes?: 4 | 8;
  /** true 时遇 trait impl（d.forType !== null）直接抛 ICE（设计卡 FC-R1a） */
  readonly inherentOnly?: boolean;
  /** 可选：具体关联类型投影单源解析回调（供 blueprint_signature 保留 D265/D266 行为） */
  readonly assocResolver?: (t: TypeName) => TypeExpr | null;
  /** 可选：不受支持的常量表达式自定义序列化（仅 blueprint_signature 传 serAny；spin 侧不传以触发 FC-R1b） */
  readonly customConstExprSerializer?: (e: Expr, bind: ReadonlyMap<string, string>) => string;
}

export type CanonicalImplTargetResult =
  | { readonly ok: true; readonly key: string }
  | { readonly ok: false; readonly reason: string };

/**
 * 统一 `impl` 目标规范键（设计卡 R1/R2/R3/FC-R1a/FC-R1b，单一真值源）：
 * - 按 `impl` 类型/常量形参位置做 α 等价归一（`?i` / `#?i`）；
 * - 严格按 `@${declKey}` 区分同名异源名义类型，不读 `nomName` / `activeNames`；
 * - 使用定义模块别名视图展开别名（含私有别名）；
 * - 不拼约束后缀（设计卡 R2）；
 * - 对裸命名常量实参与复合常量表达式按 `evalConstKey` + 结构化位置归约，无法规范化时返回 `{ ok: false }` 失败关闭。
 */
export function canonicalImplTargetKey(
  d: ImplDecl,
  opts: CanonicalImplTargetOptions = {},
): CanonicalImplTargetResult {
  // 设计卡 FC-R1a：inherentOnly 模式下禁止 trait impl 进入固有模板键体系
  if (opts.inherentOnly === true && d.forType !== null) {
    throw new Error(`内部错误：canonicalImplTargetKey(inherentOnly=true) 收到 trait impl（${d.span.file}:${d.span.startLine}）`);
  }

  const bind = new Map<string, string>();
  d.typeParams.forEach((tp, i) => {
    bind.set(tp.name, tp.isConst === true ? `#?${i}` : `?${i}`);
  });

  const serErr = (e: ErrorSpec | null, curBind: ReadonlyMap<string, string>, seen: ReadonlySet<string>): CanonicalImplTargetResult => {
    if (e === null) return { ok: true, key: "-" };
    if (e.kind === "ErrorAny") return { ok: true, key: "any" };
    if (e.kind === "ErrorSingle") {
      const r = serType(e.target, curBind, seen);
      if (!r.ok) return r;
      return { ok: true, key: r.key === "AnyError" ? "any" : r.key };
    }
    const parts: string[] = [];
    for (const tg of e.targets) {
      const r = serType(tg, curBind, seen);
      if (!r.ok) return r;
      parts.push(r.key);
    }
    return { ok: true, key: parts.sort().join("|") };
  };

  const canonicalConstAstWithPos = (
    e: Expr,
    curBind: ReadonlyMap<string, string>,
    seen: ReadonlySet<string>,
  ): string | null => {
    if (e.kind === "IdentExpr") {
      const b = curBind.get(e.name);
      if (b !== undefined) return b;
      if (opts.evalConstKey !== undefined) {
        const v = opts.evalConstKey(e);
        if (v !== null) return v;
      }
      return null;
    }
    if (e.kind === "LiteralExpr") {
      if (e.litKind === "int") {
        const iv = intLitValue(e.value);
        return `#${iv !== null ? iv.toString() : e.value}`;
      }
      if (e.litKind === "bool") return `#b:${e.value}`;
      if (e.litKind === "char") return `#c:${e.value}`;
      if (e.litKind === "string") return `#s:${e.value}`;
      return null;
    }
    if (opts.evalConstKey !== undefined) {
      const v = opts.evalConstKey(e);
      if (v !== null) return v;
    }
    if (e.kind === "UnaryExpr") {
      const inner = canonicalConstAstWithPos(e.operand, curBind, seen);
      return inner !== null ? `#(${e.op}${inner})` : null;
    }
    if (e.kind === "BinaryExpr") {
      const left = canonicalConstAstWithPos(e.left, curBind, seen);
      const right = canonicalConstAstWithPos(e.right, curBind, seen);
      return left !== null && right !== null ? `#(${left}${e.op}${right})` : null;
    }
    if (e.kind === "CastExpr") {
      const target = canonicalConstAstWithPos(e.target, curBind, seen);
      const to = serType(e.toType, curBind, seen);
      return target !== null && to.ok ? `#(cast:${target}:${to.key})` : null;
    }
    return null;
  };

  const serType = (
    t: TypeExpr,
    curBind: ReadonlyMap<string, string>,
    seen: ReadonlySet<string>,
  ): CanonicalImplTargetResult => {
    switch (t.kind) {
      case "TypeName": {
        const single = t.path.length === 1;
        const firstArgs = t.segArgs[0] ?? [];
        if (t.declKey === undefined && single && firstArgs.length === 0) {
          const b = curBind.get(t.path[0]!);
          if (b !== undefined) return { ok: true, key: b };
        }
        // 裸命名常量实参（如 `impl A<K>` / `impl A<m.K>` 解析为 TypeName）优先经 evalConstKey 归一
        if (opts.evalConstKey !== undefined && t.segArgs.every((sa) => sa.length === 0)) {
          let expr: Expr = {
            kind: "IdentExpr",
            name: t.path[0]!,
            ...(t.path.length === 1 && t.declKey !== undefined ? { declKey: t.declKey } : {}),
            span: t.span,
          };
          for (let i = 1; i < t.path.length; i += 1) {
            expr = { kind: "FieldExpr", target: expr, name: t.path[i]!, span: t.span };
          }
          const cv = opts.evalConstKey(expr);
          if (cv !== null) return { ok: true, key: cv };
        }
        if (opts.assocResolver !== undefined) {
          const resolved = opts.assocResolver(t);
          if (resolved !== null) {
            const rk = `assoc:${t.declKey ?? t.path.join(".")}`;
            if (!seen.has(rk)) {
              return serType(resolved, curBind, new Set([...seen, rk]));
            }
          }
        }
        const renderTailFrom = (start: number): CanonicalImplTargetResult => {
          const segsOut: string[] = [];
          for (let i = start; i < t.path.length; i += 1) {
            const a = t.segArgs[i] ?? [];
            if (a.length === 0) {
              segsOut.push(t.path[i]!);
            } else {
              const ak: string[] = [];
              for (const x of a) {
                const xr = serType(x, curBind, seen);
                if (!xr.ok) return xr;
                ak.push(xr.key);
              }
              segsOut.push(`${t.path[i]!}<${ak.join(",")}>`);
            }
          }
          return { ok: true, key: segsOut.join(".") };
        };
        const idKey = t.declKey ?? (single ? opts.aliases?.localDeclKeys.get(t.path[0]!) : undefined);
        const segs = t.declKey !== undefined ? (t.declSegs ?? t.path.length) : t.path.length;
        const isConcreteProj = t.declKey !== undefined && segs < t.path.length;
        const hostArgs = t.segArgs[segs - 1] ?? [];
        const alias =
          (idKey !== undefined ? opts.aliases?.byKey.get(idKey) : undefined) ??
          (single && t.declKey === undefined ? opts.aliases?.byName.get(t.path[0]!) : undefined);
        const seenKey = idKey ?? (single ? t.path[0]! : t.path.join("."));
        const finishHost = (base: string): CanonicalImplTargetResult => {
          if (!isConcreteProj) return { ok: true, key: base };
          const tr = renderTailFrom(segs);
          return tr.ok ? { ok: true, key: `${base}.${tr.key}` } : tr;
        };
        if (alias !== undefined && !seen.has(seenKey) && alias.targets.length === 1 && alias.typeParams.length === hostArgs.length) {
          const nextSeen = new Set([...seen, seenKey]);
          if (alias.typeParams.length === 0) {
            const baseR = serType(alias.targets[0]!, new Map(), nextSeen);
            return baseR.ok ? finishHost(baseR.key) : baseR;
          }
          const subTarget = substTypeParamsStatic(alias.targets[0]!, alias.typeParams, hostArgs, undefined, { substConstArgs: true });
          const baseR = serType(subTarget, curBind, nextSeen);
          return baseR.ok ? finishHost(baseR.key) : baseR;
        }
        if (idKey !== undefined) {
          const ak: string[] = [];
          for (const x of hostArgs) {
            const xr = serType(x, curBind, seen);
            if (!xr.ok) return xr;
            ak.push(xr.key);
          }
          const base = ak.length === 0 ? `@${idKey}` : `@${idKey}<${ak.join(",")}>`;
          return finishHost(base);
        }
        if (single && firstArgs.length === 0 && opts.targetPtrBytes !== undefined) {
          return { ok: true, key: canonScalarForMatch(t.path[0]!, opts.targetPtrBytes) };
        }
        const segsOut: string[] = [];
        for (let i = 0; i < t.path.length; i += 1) {
          const s = t.path[i]!;
          const a = t.segArgs[i] ?? [];
          const head = i === 0 && a.length === 0 ? (curBind.get(s) ?? s) : s;
          if (a.length === 0) {
            segsOut.push(head);
          } else {
            const ak: string[] = [];
            for (const x of a) {
              const xr = serType(x, curBind, seen);
              if (!xr.ok) return xr;
              ak.push(xr.key);
            }
            segsOut.push(`${head}<${ak.join(",")}>`);
          }
        }
        return { ok: true, key: segsOut.join(".") };
      }
      case "TypeNullable": {
        const inner = serType(t.inner, curBind, seen);
        return inner.ok ? { ok: true, key: `(${inner.key})?` } : inner;
      }
      case "TypeRef": {
        const inner = serType(t.inner, curBind, seen);
        return inner.ok
          ? { ok: true, key: `(${t.ctor}${t.params.length > 0 ? `(${t.params.join(",")})` : ""} ${inner.key})` }
          : inner;
      }
      case "TypeConstArg": {
        const ck = canonicalConstAstWithPos(t.expr, curBind, seen);
        if (ck !== null) return { ok: true, key: ck };
        if (opts.customConstExprSerializer !== undefined) {
          return { ok: true, key: `#${opts.customConstExprSerializer(t.expr, curBind)}` };
        }
        return { ok: false, reason: `impl 目标含无法规范化的常量泛型实参（${t.expr.kind}）` };
      }
      case "TypeArray": {
        const elem = serType(t.elem, curBind, seen);
        if (!elem.ok) return elem;
        let lenKey: string;
        if (t.lenExpr !== undefined) {
          const lk = canonicalConstAstWithPos(t.lenExpr, curBind, seen);
          if (lk !== null) {
            lenKey = lk.startsWith("#") && /^-?\d+$/.test(lk.slice(1)) ? lk.slice(1) : lk;
          } else if (opts.customConstExprSerializer !== undefined) {
            lenKey = `#${opts.customConstExprSerializer(t.lenExpr, curBind)}`;
          } else {
            return { ok: false, reason: `impl 目标数组长度含无法规范化的常量表达式（${t.lenExpr.kind}）` };
          }
        } else {
          const b = curBind.get(t.len);
          if (b !== undefined) {
            lenKey = b;
          } else {
            const iv = intLitValue(t.len);
            lenKey = iv !== null ? iv.toString() : t.len;
          }
        }
        return { ok: true, key: `([${lenKey}]${elem.key})` };
      }
      case "TypeSlice": {
        const elem = serType(t.elem, curBind, seen);
        return elem.ok ? { ok: true, key: `(${t.mutable ? "mut " : ""}[]${elem.key})` } : elem;
      }
      case "TypeDyn": {
        const target = serType(t.target, curBind, seen);
        return target.ok ? { ok: true, key: `(${t.mode !== null ? "mut " : ""}dyn ${target.key})` } : target;
      }
      case "TypeTuple": {
        const parts: string[] = [];
        for (const x of t.items) {
          const xr = serType(x, curBind, seen);
          if (!xr.ok) return xr;
          parts.push(xr.key);
        }
        return { ok: true, key: `(${parts.join(",")})` };
      }
      case "TypeFn": {
        const ps: string[] = [];
        for (let i = 0; i < t.params.length; i += 1) {
          const pr = serType(t.params[i]!, curBind, seen);
          if (!pr.ok) return pr;
          ps.push(`${t.paramModes[i] ?? ""} ${pr.key}`);
        }
        const rr = serType(t.ret.type, curBind, seen);
        if (!rr.ok) return rr;
        const er = serErr(t.ret.error, curBind, seen);
        if (!er.ok) return er;
        return { ok: true, key: `fn(${ps.join(",")})->${rr.key}${er.key}` };
      }
      case "TypeResult": {
        const okR = serType(t.ok, curBind, seen);
        if (!okR.ok) return okR;
        const er = serErr(t.error, curBind, seen);
        if (!er.ok) return er;
        return { ok: true, key: `(${okR.key}!${er.key})` };
      }
    }
  };

  if (d.forType !== null) {
    const tr = serType(d.target, bind, new Set());
    if (!tr.ok) return tr;
    const fr = serType(d.forType, bind, new Set());
    if (!fr.ok) return fr;
    return { ok: true, key: `${tr.key}|${fr.key}` };
  }
  const tr = serType(d.target, bind, new Set());
  if (!tr.ok) return tr;
  return { ok: true, key: `|${tr.key}` };
}

/** 统一 `@spin fn` 模板实体身份键（设计卡 K1：自由函数 / 固有 impl 方法） */
export function spinTemplateIdentityKey(
  defModKey: string,
  implTargetKey: string | null,
  fnName: string,
): string {
  return implTargetKey === null
    ? `free:${defModKey}:${fnName}`
    : `method:${defModKey}:${implTargetKey}:${fnName}`;
}

export type SpinTemplateOwnerHost =
  | { readonly kind: "free" }
  | { readonly kind: "inherent"; readonly decl: ImplDecl }
  | { readonly kind: "trait"; readonly decl: ImplDecl };

/**
 * 唯一 `@spin fn` 有效可见性推导（供 `decl_rules.ts` 与 `spin_weaver.ts` 共用，设计卡 R5 / F12）：
 * 按自由函数或固有 `impl` 规范目标键精确匹配同模块 `.jni` 蓝图，绝不跨宿主只按方法名合并（根治 h42）。
 */
export function effectiveSpinTemplateVis(
  fn: FnDecl,
  ownerHost: SpinTemplateOwnerHost,
  curModKey: string,
  sameModBlueprints: readonly ModuleFile[],
  keyOpts: CanonicalImplTargetOptions = {},
): "pub" | "pkg" | "private" {
  const rank = (v: string | null | undefined): number => (v === "pub" ? 2 : v === "pkg" ? 1 : 0);
  let eff: "pub" | "pkg" | "private" = fn.vis === "pub" ? "pub" : fn.vis === "pkg" ? "pkg" : "private";
  if (ownerHost.kind === "trait") return eff;
  const ownImplKey =
    ownerHost.kind === "inherent"
      ? canonicalImplTargetKey(ownerHost.decl, { ...keyOpts, inherentOnly: true })
      : null;
  for (const b of sameModBlueprints) {
    if (moduleKeyOf(b) !== curModKey) continue;
    for (const it of b.items) {
      if (ownerHost.kind === "free") {
        if (it.kind === "FnDecl" && it.name === fn.name && rank(it.vis) > rank(eff)) {
          eff = it.vis === "pub" ? "pub" : it.vis === "pkg" ? "pkg" : "private";
        }
      } else if (
        ownerHost.kind === "inherent" &&
        ownImplKey !== null &&
        ownImplKey.ok &&
        it.kind === "ImplDecl" &&
        it.forType === null
      ) {
        const bpKey = canonicalImplTargetKey(it, { ...keyOpts, inherentOnly: true });
        if (!bpKey.ok || bpKey.key !== ownImplKey.key) continue;
        for (const m of it.members) {
          if (m.kind === "FnDecl" && m.name === fn.name && m.isSpin === true && rank(m.vis) > rank(eff)) {
            eff = m.vis === "pub" ? "pub" : m.vis === "pkg" ? "pkg" : "private";
          }
        }
      }
    }
  }
  return eff;
}

/** 纯 TypeExpr 双向结构合一（供 decl_rules 定义处 E0521 在接收者含模板形参时匹配本模块候选 impl 目标） */
export function unifyTypeExprBidir(
  a0: TypeExpr,
  b0: TypeExpr,
  vars: ReadonlySet<string>,
  subst: Map<string, TypeExpr>,
  ptrBytes: 4 | 8,
  evalConstInt?: (e: Expr) => number | bigint | null,
): boolean {
  const deref = (t: TypeExpr): TypeExpr => {
    let cur = t;
    const seen = new Set<string>();
    while (cur.kind === "TypeName" && cur.path.length === 1 && (cur.segArgs[0]?.length ?? 0) === 0 && vars.has(cur.path[0]!)) {
      const n = cur.path[0]!;
      if (seen.has(n)) break;
      const next = subst.get(n);
      if (next === undefined) break;
      seen.add(n);
      cur = next;
    }
    return cur;
  };
  const isVar = (t: TypeExpr): string | null => {
    if (t.kind === "TypeName" && t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && vars.has(t.path[0]!)) {
      return t.path[0]!;
    }
    if (t.kind === "TypeConstArg" && t.expr.kind === "IdentExpr" && vars.has(t.expr.name)) {
      return t.expr.name;
    }
    return null;
  };
  const canonHead = (t: TypeName): string => {
    if (t.declKey !== undefined) return `@${t.declKey}`;
    const raw = t.path.length === 1 ? t.path[0]! : t.path.join(".");
    if (raw === "isize") return ptrBytes === 4 ? "i32" : "i64";
    if (raw === "usize") return ptrBytes === 4 ? "u32" : "u64";
    return raw;
  };
  const a = deref(a0);
  const b = deref(b0);
  const va = isVar(a);
  const vb = isVar(b);
  if (va !== null && vb !== null && va === vb) return true;
  if (va !== null) { subst.set(va, b); return true; }
  if (vb !== null) { subst.set(vb, a); return true; }
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "TypeName": {
      const bn = b as TypeName;
      if (canonHead(a) !== canonHead(bn)) return false;
      const aArgs = a.segArgs[a.segArgs.length - 1] ?? [];
      const bArgs = bn.segArgs[bn.segArgs.length - 1] ?? [];
      if (aArgs.length !== bArgs.length) return false;
      for (let i = 0; i < aArgs.length; i += 1) {
        if (!unifyTypeExprBidir(aArgs[i]!, bArgs[i]!, vars, subst, ptrBytes, evalConstInt)) return false;
      }
      return true;
    }
    case "TypeConstArg": {
      const bc = b as Extract<TypeExpr, { kind: "TypeConstArg" }>;
      const av = evalConstInt?.(a.expr) ?? null;
      const bv = evalConstInt?.(bc.expr) ?? null;
      if (av !== null && bv !== null) return av === bv;
      return true;
    }
    case "TypeNullable":
      return unifyTypeExprBidir(a.inner, (b as Extract<TypeExpr, { kind: "TypeNullable" }>).inner, vars, subst, ptrBytes, evalConstInt);
    case "TypeRef": {
      const br = b as Extract<TypeExpr, { kind: "TypeRef" }>;
      return a.ctor === br.ctor && unifyTypeExprBidir(a.inner, br.inner, vars, subst, ptrBytes, evalConstInt);
    }
    case "TypeArray": {
      const ba = b as Extract<TypeExpr, { kind: "TypeArray" }>;
      return unifyTypeExprBidir(a.elem, ba.elem, vars, subst, ptrBytes, evalConstInt);
    }
    case "TypeSlice": {
      const bs = b as Extract<TypeExpr, { kind: "TypeSlice" }>;
      return a.mutable === bs.mutable && unifyTypeExprBidir(a.elem, bs.elem, vars, subst, ptrBytes, evalConstInt);
    }
    case "TypeTuple": {
      const bt = b as Extract<TypeExpr, { kind: "TypeTuple" }>;
      return a.items.length === bt.items.length &&
        a.items.every((x, i) => unifyTypeExprBidir(x, bt.items[i]!, vars, subst, ptrBytes, evalConstInt));
    }
    case "TypeResult":
      return unifyTypeExprBidir(a.ok, (b as Extract<TypeExpr, { kind: "TypeResult" }>).ok, vars, subst, ptrBytes, evalConstInt);
    case "TypeFn": {
      const bf = b as Extract<TypeExpr, { kind: "TypeFn" }>;
      return a.params.length === bf.params.length &&
        a.params.every((x, i) => unifyTypeExprBidir(x, bf.params[i]!, vars, subst, ptrBytes, evalConstInt)) &&
        unifyTypeExprBidir(a.ret.type, bf.ret.type, vars, subst, ptrBytes, evalConstInt);
    }
    case "TypeDyn":
      return a.mode === (b as Extract<TypeExpr, { kind: "TypeDyn" }>).mode &&
        canonHead(a.target) === canonHead((b as Extract<TypeExpr, { kind: "TypeDyn" }>).target);
  }
}

/** 判断 TypeExpr 内是否出现指定名字集合中的任意形参名 */
export function typeExprMentionsAnyName(t: TypeExpr, names: ReadonlySet<string>): boolean {
  switch (t.kind) {
    case "TypeName":
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0 && names.has(t.path[0]!)) return true;
      return t.segArgs.some((sa) => sa.some((x) => typeExprMentionsAnyName(x, names)));
    case "TypeNullable":
    case "TypeRef":
      return typeExprMentionsAnyName(t.inner, names);
    case "TypeArray":
    case "TypeSlice":
      return typeExprMentionsAnyName(t.elem, names);
    case "TypeTuple":
      return t.items.some((x) => typeExprMentionsAnyName(x, names));
    case "TypeFn":
      return t.params.some((x) => typeExprMentionsAnyName(x, names)) || typeExprMentionsAnyName(t.ret.type, names);
    case "TypeResult":
      return typeExprMentionsAnyName(t.ok, names);
    case "TypeDyn":
      return typeExprMentionsAnyName(t.target, names);
    case "TypeConstArg":
      return t.expr.kind === "IdentExpr" && names.has(t.expr.name);
  }
}
