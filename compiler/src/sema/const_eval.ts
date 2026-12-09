// ============================================================================
// sema/const_eval —— 编译期整型常量求值单一真值源（关闭 D412 + D419）
//
// 职责：
//   1. 全仓唯一的编译期整型常量元数据、范围检查、位宽截断、内建标量整型常量、
//      一元/二元整型运算原语与递归整型表达式求值器；
//   2. 统一收敛原三处平行实现：
//      - verify/decl_check/ctfe.ts（整型子集委托第 1 层原语，保留非整型扩展与诊断发射）
//      - sema/type_id.ts（evalConstTypeQuery 委托第 2 层求值器；迁入 buildConstIntIndex / makeEvalConstInt）
//      - backend/js/gen.ts（evalConstExpr 委托第 2 层求值器）
//   3. 零 verify/ 依赖、零 backend/ 依赖、零 sema/type_id.ts 依赖（单向 DAG）、
//      零模块级可变状态（过 E37 与 E43 双向守卫）。
// ============================================================================

import {
  type ConstDecl,
  type Expr,
  type ModuleFile,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  moduleKeyOf,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { BUILTIN_CONST_MAP } from "./builtins.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "./type_names.ts";
import { expandAliasWithMap, intLitValue, resolveImplTargetType } from "./type_subst.ts";

const FIXED_INT_BYTES: Readonly<Record<string, number>> = {
  i8: 1,
  u8: 1,
  i16: 2,
  u16: 2,
  i32: 4,
  u32: 4,
  i64: 8,
  u64: 8,
  i128: 16,
  u128: 16,
};

const NON_INT_BITS_HOSTS: Readonly<Record<string, bigint>> = {
  f32: 32n,
  f64: 64n,
  char: 32n,
};

const MIN_SAFE_BIG = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);

export interface ConstIntVal {
  readonly kind: "int";
  readonly v: bigint;
  readonly ty: string | null;
}

export type ConstIntErrKind =
  | "overflow"
  | "div_by_zero"
  | "mod_by_zero"
  | "mod_min_neg1"
  | "shift_out_of_range"
  | "cycle"
  | "unsupported_op"
  | "unresolved_ident"
  | "unresolved_field"
  | "non_int"
  | "unresolved_query"
  | "unsafe_cast"
  | "unsupported_expr";

export interface ConstIntErrDetail {
  readonly v?: bigint;
  readonly ty?: string;
  readonly lo?: bigint;
  readonly hi?: bigint;
  readonly bitWidth?: bigint;
  readonly op?: string;
  readonly name?: string;
  readonly key?: string;
  readonly declSpan?: SourceSpan;
}

export interface ConstIntErr {
  readonly kind: "err";
  readonly errKind: ConstIntErrKind;
  readonly span: SourceSpan;
  readonly detail?: ConstIntErrDetail;
}

export type ConstIntEvalResult = ConstIntVal | ConstIntErr;

function makeErr(errKind: ConstIntErrKind, span: SourceSpan, detail?: ConstIntErrDetail): ConstIntErr {
  return detail !== undefined ? { kind: "err", errKind, span, detail } : { kind: "err", errKind, span };
}

// ============================================================================
// 第 1 层：整型元数据、范围校验、位宽截断与纯运算原语
// ============================================================================

export function isConstIntType(ty: string): boolean {
  return ty === "isize" || ty === "usize" || ty in FIXED_INT_BYTES;
}

export function constIntBytesOf(ty: string, ptrBytes: 4 | 8 = 8): number | undefined {
  if (ty === "isize" || ty === "usize") return ptrBytes;
  return FIXED_INT_BYTES[ty];
}

export function constIntRangeOf(ty: string, ptrBytes: 4 | 8 = 8): readonly [bigint, bigint] | undefined {
  const bytes = constIntBytesOf(ty, ptrBytes);
  if (bytes === undefined) return undefined;
  const bits = BigInt(bytes * 8);
  if (ty.startsWith("i")) {
    const hi = (1n << (bits - 1n)) - 1n;
    return [-(hi + 1n), hi];
  }
  return [0n, (1n << bits) - 1n];
}

export function wrapConstInt(v: bigint, ty: string, ptrBytes: 4 | 8 = 8): bigint {
  const bits = (constIntBytesOf(ty, ptrBytes) ?? 8) * 8;
  return ty.startsWith("i") ? BigInt.asIntN(bits, v) : BigInt.asUintN(bits, v);
}

export function fitConstIntVal(
  v: bigint,
  ty: string | null,
  span: SourceSpan,
  ptrBytes: 4 | 8 = 8,
): ConstIntEvalResult {
  if (ty !== null) {
    const rng = constIntRangeOf(ty, ptrBytes);
    if (rng !== undefined) {
      const [lo, hi] = rng;
      if (v < lo || v > hi) {
        return makeErr("overflow", span, { v, ty, lo, hi });
      }
    }
  }
  return { kind: "int", v, ty };
}

/** 内建标量整型关联常量（i8..u128/isize/usize 的 MIN/MAX/BITS，以及 f32/f64/char 的 BITS） */
export function evalBuiltinIntConst(
  host: string,
  name: string,
  ptrBytes: 4 | 8 = 8,
): ConstIntVal | null {
  if (BUILTIN_CONST_MAP[`${host}.${name}`] === undefined) return null;
  const rng = constIntRangeOf(host, ptrBytes);
  if (rng !== undefined) {
    if (name === "MIN") return { kind: "int", v: rng[0], ty: host };
    if (name === "MAX") return { kind: "int", v: rng[1], ty: host };
    if (name === "BITS") return { kind: "int", v: BigInt((constIntBytesOf(host, ptrBytes) ?? 8) * 8), ty: "usize" };
    return null;
  }
  if (name === "BITS") {
    const bits = NON_INT_BITS_HOSTS[host];
    if (bits !== undefined) return { kind: "int", v: bits, ty: "usize" };
  }
  return null;
}

export function evalConstIntUnary(
  op: string,
  opnd: ConstIntVal,
  expTy: string | null,
  span: SourceSpan,
  ptrBytes: 4 | 8 = 8,
): ConstIntEvalResult {
  const ty = opnd.ty ?? expTy;
  if (op === "-") {
    return fitConstIntVal(-opnd.v, ty, span, ptrBytes);
  }
  if (op === "~") {
    const effTy = ty ?? "i64";
    return { kind: "int", v: wrapConstInt(~opnd.v, effTy, ptrBytes), ty: effTy };
  }
  return makeErr("unsupported_op", span, { op });
}

export function evalConstIntBinary(
  op: string,
  lv: ConstIntVal,
  rv: ConstIntVal,
  expTy: string | null,
  span: SourceSpan,
  ptrBytes: 4 | 8 = 8,
): ConstIntEvalResult {
  const ty = lv.ty ?? rv.ty ?? expTy;
  switch (op) {
    case "+":
      return fitConstIntVal(lv.v + rv.v, ty, span, ptrBytes);
    case "-":
      return fitConstIntVal(lv.v - rv.v, ty, span, ptrBytes);
    case "*":
      return fitConstIntVal(lv.v * rv.v, ty, span, ptrBytes);
    case "/":
      if (rv.v === 0n) return makeErr("div_by_zero", span, { op });
      return fitConstIntVal(lv.v / rv.v, ty, span, ptrBytes);
    case "%": {
      if (rv.v === 0n) return makeErr("mod_by_zero", span, { op });
      if (ty !== null) {
        const rng = constIntRangeOf(ty, ptrBytes);
        if (rng !== undefined && rng[0] < 0n && lv.v === rng[0] && rv.v === -1n) {
          return makeErr("mod_min_neg1", span, { ty, v: lv.v });
        }
      }
      return fitConstIntVal(lv.v % rv.v, ty, span, ptrBytes);
    }
    case "&":
      return fitConstIntVal(lv.v & rv.v, ty, span, ptrBytes);
    case "|":
      return fitConstIntVal(lv.v | rv.v, ty, span, ptrBytes);
    case "^":
      return fitConstIntVal(lv.v ^ rv.v, ty, span, ptrBytes);
    case "<<": {
      const effTy = ty ?? "i64";
      const bw = BigInt((constIntBytesOf(effTy, ptrBytes) ?? 8) * 8);
      if (rv.v < 0n || rv.v >= bw) {
        return makeErr("shift_out_of_range", span, { v: rv.v, ty: effTy, bitWidth: bw, op });
      }
      return { kind: "int", v: wrapConstInt(lv.v << rv.v, effTy, ptrBytes), ty };
    }
    case ">>": {
      const effTy = ty ?? "i64";
      const bw = BigInt((constIntBytesOf(effTy, ptrBytes) ?? 8) * 8);
      if (rv.v < 0n || rv.v >= bw) {
        return makeErr("shift_out_of_range", span, { v: rv.v, ty: effTy, bitWidth: bw, op });
      }
      return { kind: "int", v: lv.v >> rv.v, ty };
    }
    default:
      return makeErr("unsupported_op", span, { op });
  }
}

export function evalConstIntCast(v: bigint, toIntTy: string, ptrBytes: 4 | 8 = 8): ConstIntVal {
  return { kind: "int", v: wrapConstInt(v, toIntTy, ptrBytes), ty: toIntTy };
}

export function constIntToSafeNumber(v: bigint): number | null {
  if (v < MIN_SAFE_BIG || v > MAX_SAFE_BIG) return null;
  return Number(v);
}

/** 递归展开类型别名，提取整型标量名 */
export function intScalarOfType(
  t: TypeExpr,
  typeAliases?: ReadonlyMap<string, TypeAliasDecl>,
): string | null {
  const exp = typeAliases !== undefined && typeAliases.size > 0 ? expandAliasWithMap(t, typeAliases) : t;
  if (exp.kind !== "TypeName" || exp.path.length !== 1 || (exp.segArgs[0]?.length ?? 0) !== 0) return null;
  const n = exp.path[0]!;
  return isConstIntType(n) ? n : null;
}

/** 递归展开关联常量宿主名上的非泛型值类型别名（如 type A1 = Lim; type A2 = A1; A2.A） */
export function resolveConstHostAlias(
  hostKey: string,
  typeAliases: ReadonlyMap<string, TypeAliasDecl>,
): string {
  if (typeAliases.size === 0) return hostKey;
  const uHostKey = unameOfKey(hostKey);
  const ta = typeAliases.get(uHostKey) ?? typeAliases.get(hostKey);
  if (ta === undefined || ta.targets.length !== 1 || ta.typeParams.length !== 0) return uHostKey;
  const exp = expandAliasWithMap(ta.targets[0]!, typeAliases);
  return exp.kind === "TypeName" ? nomName(exp) : uHostKey;
}

// ============================================================================
// 第 2 层：完整递归整型常量求值器与中立层常量索引
// ============================================================================

export interface ResolvedConstDecl {
  /** 唯一防环键（基于 DeclKey / 唯一名，绝不用裸名） */
  readonly cycleKey: string;
  readonly decl: ConstDecl;
}

export type ResolvedConstParam =
  | { readonly kind: "expr"; readonly expr: Expr }
  | { readonly kind: "shadowed" };

export interface ConstIntEvalEnv {
  readonly targetPtrBytes: 4 | 8;
  /** 活动 const 泛型形参查询（命中非 const 类型形参返回 shadowed 阻止穿透同名顶层 const） */
  readonly resolveConstParam?: (name: string) => ResolvedConstParam | null;
  /** 按 DeclKey 查找顶层 const（含模块限定 `a.K`）；已带 declKey 时禁止回退裸名 */
  readonly lookupTopConst?: (declKey: string | undefined, bareName: string) => ResolvedConstDecl | null;
  /** 查找类型关联 const（StructDecl / ImplDecl 成员常量） */
  readonly lookupAssocConst?: (target: Expr, memberName: string) => ResolvedConstDecl | null;
  /** 可选：解析并展开别名后的类型宿主名（用于 `type MyU8 = u8; MyU8.MAX` 等内建常量） */
  readonly resolveHostName?: (target: Expr) => string | null;
  /** 可选：将类型表达式解析为整型标量名（展开别名） */
  readonly resolveIntType?: (t: TypeExpr) => string | null;
  /** 委托求值 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`（打破与 sema/type_id.ts 循环依赖） */
  readonly evalTypeQuery?: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null;
  /** 可选：在无完整索引的 evalConstTypeQuery 场景下将未命中叶子委托给外部 evalConstInt */
  readonly fallbackLeaf?: (e: Expr) => ConstIntVal | null;
}

/**
 * 中立层确定性无副作用整型常量求值器。
 * 覆盖：整型字面量、一元 `-`/`~`、二元算术/位运算/移位（含溢出/除零/MIN%-1/移位越界与 32/64 位 isize/usize）、
 * 非受检整型 `.as<T>()`、整型标量构造头 `u8 { 42 }`、内建标量整型与 `.BITS` 常量、`sizeof`/`alignof`/`typeid` 委托、
 * 活动 const 泛型形参及经 DeclKey 查找顶层/关联 const 的防环递归求值。
 */
export function evalConstIntExpr(
  expr: Expr,
  env: ConstIntEvalEnv,
  expTy: string | null = null,
  visiting: ReadonlySet<string> = new Set(),
): ConstIntEvalResult {
  const ptrBytes = env.targetPtrBytes;

  const evalDecl = (resDecl: ResolvedConstDecl, span: SourceSpan): ConstIntEvalResult => {
    if (visiting.has(resDecl.cycleKey)) {
      return makeErr("cycle", span, { key: resDecl.cycleKey, declSpan: resDecl.decl.span });
    }
    const declTy = env.resolveIntType !== undefined ? env.resolveIntType(resDecl.decl.type) : intScalarOfType(resDecl.decl.type);
    const nextVisiting = new Set(visiting);
    nextVisiting.add(resDecl.cycleKey);
    const val = evalConstIntExpr(resDecl.decl.value, env, declTy, nextVisiting);
    if (val.kind === "err") return val;
    const fittedDecl = fitConstIntVal(val.v, declTy ?? val.ty, resDecl.decl.span, ptrBytes);
    if (fittedDecl.kind === "err") return fittedDecl;
    if (expTy !== null) {
      return fitConstIntVal(fittedDecl.v, expTy, span, ptrBytes);
    }
    return fittedDecl;
  };

  switch (expr.kind) {
    case "LiteralExpr": {
      if (expr.litKind !== "int") return makeErr("non_int", expr.span);
      const bv = intLitValue(expr.value);
      if (bv === null) return makeErr("non_int", expr.span);
      return fitConstIntVal(bv, expTy, expr.span, ptrBytes);
    }
    case "UnaryExpr": {
      if (expr.op !== "-" && expr.op !== "~") {
        return makeErr("unsupported_op", expr.span, { op: expr.op });
      }
      const opnd = evalConstIntExpr(expr.operand, env, expTy, visiting);
      if (opnd.kind === "err") return opnd;
      return evalConstIntUnary(expr.op, opnd, expTy, expr.span, ptrBytes);
    }
    case "BinaryExpr": {
      const lv = evalConstIntExpr(expr.left, env, expTy, visiting);
      if (lv.kind === "err") return lv;
      const rv = evalConstIntExpr(expr.right, env, expTy, visiting);
      if (rv.kind === "err") return rv;
      return evalConstIntBinary(expr.op, lv, rv, expTy, expr.span, ptrBytes);
    }
    case "CastExpr": {
      if (expr.checked) return makeErr("unsafe_cast", expr.span);
      const toSc = env.resolveIntType !== undefined ? env.resolveIntType(expr.toType) : intScalarOfType(expr.toType);
      if (toSc === null || !isConstIntType(toSc)) return makeErr("non_int", expr.span);
      const inner = evalConstIntExpr(expr.target, env, null, visiting);
      if (inner.kind === "err") return inner;
      return evalConstIntCast(inner.v, toSc, ptrBytes);
    }
    case "ConstructExpr": {
      if (
        expr.head.kind === "ScalarHead" &&
        expr.init.kind === "PosInits" &&
        expr.init.items.length === 1 &&
        isConstIntType(expr.head.name)
      ) {
        return evalConstIntExpr(expr.init.items[0]!, env, expr.head.name, visiting);
      }
      return makeErr("unsupported_expr", expr.span);
    }
    case "IdentExpr": {
      if (env.resolveConstParam !== undefined) {
        const cp = env.resolveConstParam(expr.name);
        if (cp !== null) {
          if (cp.kind === "shadowed") {
            return makeErr("unresolved_ident", expr.span, { name: expr.name });
          }
          const pk = `$param:${expr.name}`;
          if (visiting.has(pk)) return makeErr("cycle", expr.span, { key: pk });
          const nextVisiting = new Set(visiting);
          nextVisiting.add(pk);
          return evalConstIntExpr(cp.expr, env, expTy, nextVisiting);
        }
      }
      if (env.lookupTopConst !== undefined) {
        const hit = env.lookupTopConst(expr.declKey, expr.name);
        if (hit !== null) return evalDecl(hit, expr.span);
      }
      if (env.fallbackLeaf !== undefined) {
        const fb = env.fallbackLeaf(expr);
        if (fb !== null) return expTy !== null ? fitConstIntVal(fb.v, expTy, expr.span, ptrBytes) : fb;
      }
      return makeErr("unresolved_ident", expr.span, { name: expr.name });
    }
    case "FieldExpr": {
      if (expr.declKey !== undefined) {
        if (env.lookupTopConst !== undefined) {
          const hit = env.lookupTopConst(expr.declKey, expr.name);
          if (hit !== null) return evalDecl(hit, expr.span);
        }
        if (env.fallbackLeaf !== undefined) {
          const fb = env.fallbackLeaf(expr);
          if (fb !== null) return expTy !== null ? fitConstIntVal(fb.v, expTy, expr.span, ptrBytes) : fb;
        }
        return makeErr("unresolved_field", expr.span, { name: expr.name });
      }
      if (expr.target.kind === "IdentExpr" && expr.target.declKey === undefined) {
        const bi = evalBuiltinIntConst(expr.target.name, expr.name, ptrBytes);
        if (bi !== null) return bi;
      }
      if (env.resolveHostName !== undefined) {
        const host = env.resolveHostName(expr.target);
        if (host !== null) {
          const bi = evalBuiltinIntConst(host, expr.name, ptrBytes);
          if (bi !== null) return bi;
        }
      }
      if (env.lookupAssocConst !== undefined) {
        const hit = env.lookupAssocConst(expr.target, expr.name);
        if (hit !== null) return evalDecl(hit, expr.span);
      }
      if (env.fallbackLeaf !== undefined) {
        const fb = env.fallbackLeaf(expr);
        if (fb !== null) return expTy !== null ? fitConstIntVal(fb.v, expTy, expr.span, ptrBytes) : fb;
      }
      return makeErr("unresolved_field", expr.span, { name: expr.name });
    }
    case "TypeQueryExpr": {
      if (env.evalTypeQuery !== undefined) {
        const q = env.evalTypeQuery(expr);
        if (q !== null) return expTy !== null ? fitConstIntVal(q.v, expTy, expr.span, ptrBytes) : q;
      }
      return makeErr("unresolved_query", expr.span);
    }
    default:
      return makeErr("unsupported_expr", expr.span);
  }
}

export interface ConstIntIndex {
  readonly topConstsByKey: ReadonlyMap<string, ConstDecl>;
  /** 裸名 → 唯一声明；多模块同名冲突时记为 null（失败关闭） */
  readonly topConstsByBare: ReadonlyMap<string, ConstDecl | null>;
  readonly assocConstsByKey: ReadonlyMap<string, ConstDecl>;
  /** 短宿主名.成员 → 唯一声明；多宿主短名冲突时记为 null（失败关闭） */
  readonly assocConstsByShort: ReadonlyMap<string, ConstDecl | null>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
}

/**
 * 收集所有顶层 `const`、`struct` 成员 `const` 与固有/Trait `impl` 关联 `const` 声明。
 * 严格按声明身份键（`DeclKey` / 唯一名）索引；裸名与短宿主名表在检测到不同声明冲突时置为 `null` 失败关闭。
 */
export function buildConstIntIndex(
  files: readonly ModuleFile[],
  typeAliases: ReadonlyMap<string, TypeAliasDecl> = new Map(),
  headKey?: string,
): ConstIntIndex {
  const effHeadKey = headKey ?? (files[0] !== undefined ? moduleKeyOf(files[0]) : "<main>");
  const topConstsByKey = new Map<string, ConstDecl>();
  const topConstsByBare = new Map<string, ConstDecl | null>();
  const topBareOwner = new Map<string, string>();

  const assocConstsByKey = new Map<string, ConstDecl>();
  const assocConstsByShort = new Map<string, ConstDecl | null>();
  const assocShortOwner = new Map<string, string>();

  const registerAssoc = (
    hostKey: string,
    rawHostKey: string | undefined,
    shortHost: string,
    m: ConstDecl,
    isImplFile: boolean,
  ): void => {
    const k1 = `${hostKey}.${m.name}`;
    if (!assocConstsByKey.has(k1) || isImplFile) assocConstsByKey.set(k1, m);
    if (rawHostKey !== undefined) {
      const kRaw = `${rawHostKey}.${m.name}`;
      if (!assocConstsByKey.has(kRaw) || isImplFile) assocConstsByKey.set(kRaw, m);
    }
    const kShort = `${shortHost}.${m.name}`;
    const prevOwner = assocShortOwner.get(kShort);
    if (prevOwner === undefined) {
      assocShortOwner.set(kShort, hostKey);
      assocConstsByShort.set(kShort, m);
    } else if (prevOwner === hostKey) {
      if (isImplFile) assocConstsByShort.set(kShort, m);
    } else {
      assocConstsByShort.set(kShort, null);
    }
  };

  for (const file of files) {
    const mk = modKeyIn(file, effHeadKey);
    const isImplFile = !file.span.file.endsWith(".jni");
    for (const item of file.items) {
      if (item.kind === "ConstDecl") {
        const key = declKeyOfDecl(mk, item.name);
        const ukey = unameOfKey(key);
        if (!topConstsByKey.has(key) || isImplFile) topConstsByKey.set(key, item);
        if (!topConstsByKey.has(ukey) || isImplFile) topConstsByKey.set(ukey, item);
        const prevOwner = topBareOwner.get(item.name);
        if (prevOwner === undefined) {
          topBareOwner.set(item.name, key);
          topConstsByBare.set(item.name, item);
        } else if (prevOwner === key) {
          if (isImplFile) topConstsByBare.set(item.name, item);
        } else {
          topConstsByBare.set(item.name, null);
        }
      } else if (item.kind === "StructDecl") {
        const rawHostKey = declKeyOfDecl(mk, item.name);
        const hostKey = unameOfKey(rawHostKey);
        for (const m of item.members) {
          if (m.kind === "ConstDecl") {
            registerAssoc(hostKey, rawHostKey, item.name, m, isImplFile);
          }
        }
      } else if (item.kind === "ImplDecl") {
        const resolved = resolveImplTargetType(item, typeAliases);
        if (resolved.kind !== "TypeName") continue;
        const hostKey = nomName(resolved);
        const rawHostKey = resolved.declKey;
        const shortHost = resolved.path[resolved.path.length - 1] ?? hostKey;
        for (const m of item.members) {
          if (m.kind === "ConstDecl") {
            registerAssoc(hostKey, rawHostKey, shortHost, m, isImplFile);
          }
        }
      }
    }
  }
  return { topConstsByKey, topConstsByBare, assocConstsByKey, assocConstsByShort, typeAliases };
}

function extractRawHostKey(target: Expr): { readonly key: string; readonly stamped: boolean } | null {
  if (target.kind === "IdentExpr") {
    return target.declKey !== undefined
      ? { key: target.declKey, stamped: true }
      : { key: target.name, stamped: false };
  }
  if (target.kind === "FieldExpr" && target.declKey !== undefined) {
    return { key: target.declKey, stamped: true };
  }
  return null;
}

/**
 * 构造确定性无副作用整型常量求值器（接入 `TypeQueryContext.evalConstInt`）。
 * `sizeof`/`alignof`/`typeid` 由调用方经 `evalTypeQuery` 回调注入，避免中立层循环依赖 `sema/type_id.ts`。
 */
export function makeEvalConstInt(
  index: ConstIntIndex,
  evalTypeQuery: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null,
  getPtrBytes: () => 4 | 8,
  getActiveEnv?: () => ReadonlyMap<string, TypeExpr> | undefined,
): (e: Expr) => number | null {
  const resolveHostKeyExpanded = (target: Expr): { readonly effHost: string; readonly rawKey: string; readonly stamped: boolean } | null => {
    const raw = extractRawHostKey(target);
    if (raw === null) return null;
    const effHost = resolveConstHostAlias(raw.key, index.typeAliases);
    return { effHost, rawKey: raw.key, stamped: raw.stamped };
  };

  return (e: Expr): number | null => {
    const env: ConstIntEvalEnv = {
      targetPtrBytes: getPtrBytes(),
      resolveConstParam: (name) => {
        const activeEnv = getActiveEnv?.();
        if (activeEnv === undefined || !activeEnv.has(name)) return null;
        const bound = activeEnv.get(name)!;
        if (bound.kind !== "TypeConstArg") return { kind: "shadowed" };
        return { kind: "expr", expr: bound.expr };
      },
      lookupTopConst: (declKey, bareName) => {
        if (declKey !== undefined) {
          const ukey = unameOfKey(declKey);
          const decl = index.topConstsByKey.get(declKey) ?? index.topConstsByKey.get(ukey);
          return decl !== undefined ? { cycleKey: `const:${declKey}`, decl } : null;
        }
        const decl = index.topConstsByBare.get(bareName);
        if (decl === undefined || decl === null) return null;
        return { cycleKey: `const:${bareName}`, decl };
      },
      resolveHostName: (target) => {
        const h = resolveHostKeyExpanded(target);
        return h !== null ? h.effHost : null;
      },
      lookupAssocConst: (target, memberName) => {
        const h = resolveHostKeyExpanded(target);
        if (h === null) return null;
        const kEff = `${h.effHost}.${memberName}`;
        const kRaw = `${h.rawKey}.${memberName}`;
        const decl =
          index.assocConstsByKey.get(kEff) ??
          index.assocConstsByKey.get(kRaw) ??
          (!h.stamped ? (index.assocConstsByShort.get(kEff) ?? index.assocConstsByShort.get(kRaw) ?? undefined) : undefined);
        if (decl === undefined) return null;
        return { cycleKey: `assoc:${kEff}`, decl };
      },
      resolveIntType: (t) => intScalarOfType(t, index.typeAliases),
      evalTypeQuery,
    };
    const res = evalConstIntExpr(e, env, null);
    if (res.kind === "err") return null;
    return constIntToSafeNumber(res.v);
  };
}
