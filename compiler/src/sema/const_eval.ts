// ============================================================================
// sema/const_eval —— 编译期统一 ConstEval 引擎单一真值源（S3-Spin-3；R19 §3）
//
// 职责：
//   1. 第 1 层：全仓唯一的编译期整型常量元数据、范围检查、位宽截断、内建标量整型常量、
//      一元/二元整型运算原语；
//   2. 第 2 层：中立层常量/const fn 索引（`buildConstIntIndex` / `makeEvalConstInt`）与
//      整型常量求值入口（供 `sema/type_id.ts`、`layout.ts`、`spin_prune.ts` 复用）；
//   3. 第 3 层：统一 `ConstEval` 解释器（`evalConstExpr` / `evalConstBlock` / `evalConstCall`），
//      覆盖 `const fn`、固有 `impl` `const fn`、`const { ... }`、标量/复合/枚举/可空/切片局部视图、
//      `struct invariant` 与函数契约、受控步数上限（1_000_000）与调用深度上限（128）；
//   4. 零 verify/ 依赖、零 backend/ 依赖、零 sema/type_id.ts 依赖（单向 DAG）、
//      零模块级可变状态（过 E37 与 E43 双向守卫）。
// ============================================================================

import { decodeJennyCharLit, decodeJennyStringLit } from "../core/string_lit.ts";
import { ownOperatorOf } from "../core/operator_attr.ts";
import {
  type Block,
  type CallExpr,
  type ConstBlockExpr,
  type ConstDecl,
  type EnumDecl,
  type Expr,
  type FieldDecl,
  type FnDecl,
  type ImplDecl,
  type MatchArm,
  type ModuleFile,
  type Pattern,
  type Stmt,
  type StructDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
  type TypeParam,
  lastTypeArgs,
  moduleKeyOf,
} from "../core/ast.ts";
import {
  type ConstFloatVal,
  type ConstIntVal,
  type ConstVal,
  makeConstFloat,
} from "../core/const_val.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { BUILTIN_CONST_MAP } from "./builtins.ts";
import {
  evalBuiltinConstVal,
  evalBuiltinInstanceConstMethod,
  evalBuiltinStaticConstMethod,
  isBuiltinConstMethod,
} from "./const_eval_builtins.ts";
import {
  isAutoDeriveBlocked,
  settleImplProvidersFromFiles,
  type ImplProviderTable,
} from "./impl_providers.ts";
import { declKeyOfDecl, modKeyIn, nomName, unameOfKey } from "./type_names.ts";
import {
  computeImplId,
  expandAliasWithMap,
  intLitValue,
  pickMatchingImplDecl,
  resolveImplTargetType,
  substTypeParamsStatic,
} from "./type_subst.ts";

function substTypeMap(t: TypeExpr, subst: ReadonlyMap<string, TypeExpr>): TypeExpr {
  if (subst.size === 0) return t;
  const params: import("../core/ast.ts").TypeParam[] = [];
  const args: TypeExpr[] = [];
  for (const [k, v] of subst) {
    params.push({ kind: "TypeParam", name: k, bounds: null, span: t.span });
    args.push(v);
  }
  return substTypeParamsStatic(t, params, args, undefined, { substConstArgs: true });
}

export type { ConstIntVal };

export const MAX_CONST_STEPS = 1_000_000;
export const MAX_CONST_CALL_DEPTH = 128;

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

export type ConstEvalErrKind =
  | ConstIntErrKind
  | "index_out_of_bounds"
  | "step_limit"
  | "depth_limit"
  | "invariant_failed"
  | "contract_violation"
  | "not_const_fn"
  | "bodyless_const_fn"
  | "non_liftable"
  | "return_in_const_block"
  | "type_mismatch";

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

export interface ConstEvalErr {
  readonly kind: "err";
  readonly errKind: ConstEvalErrKind;
  readonly span: SourceSpan;
  readonly message: string;
  readonly isInsideConstFnOrBlock: boolean;
  readonly detail?: ConstIntErrDetail;
}

export type ConstIntEvalResult = ConstIntVal | ConstIntErr;
export type ConstEvalResult = { readonly kind: "ok"; readonly val: ConstVal } | ConstEvalErr;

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
    if (name === "BITS") return { kind: "int", v: BigInt((constIntBytesOf(host, ptrBytes) ?? 8) * 8), ty: "u32" };
    return null;
  }
  if (name === "BITS") {
    const bits = NON_INT_BITS_HOSTS[host];
    if (bits !== undefined) return { kind: "int", v: bits, ty: "u32" };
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
    case "/": {
      if (rv.v === 0n) return makeErr("div_by_zero", span, { op });
      if (ty !== null) {
        const rng = constIntRangeOf(ty, ptrBytes);
        if (rng !== undefined && rng[0] < 0n && lv.v === rng[0] && rv.v === -1n) {
          return makeErr("overflow", span, { v: -rng[0], ty, lo: rng[0], hi: rng[1] });
        }
      }
      return fitConstIntVal(lv.v / rv.v, ty, span, ptrBytes);
    }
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
      const effVal = effTy.startsWith("u")
        ? BigInt.asUintN(Number(bw), lv.v) >> rv.v
        : lv.v >> rv.v;
      return { kind: "int", v: effVal, ty };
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
// 第 2 层：整型常量求值器与中立层常量/const fn 索引
// ============================================================================

export interface ResolvedConstDecl {
  /** 唯一防环键（基于 DeclKey / 唯一名，绝不用裸名） */
  readonly cycleKey: string;
  readonly decl: ConstDecl;
}

export interface ResolvedConstFn {
  readonly cycleKey: string;
  readonly decl: FnDecl;
  readonly isConst: boolean;
  readonly hostKey?: string;
  readonly implTypeParams?: readonly TypeParam[];
}

export interface ResolvedConstStruct {
  readonly typeKey: string;
  readonly decl: StructDecl;
  readonly invariants: readonly Expr[];
}

export type ResolvedConstParam =
  | { readonly kind: "expr"; readonly expr: Expr }
  | { readonly kind: "abstract"; readonly ty: string | null }
  | { readonly kind: "shadowed" };

function normConstFilePath(p: string): string {
  const slash = p.replace(/\\/g, "/");
  const isAbs = slash.startsWith("/");
  const out: string[] = [];
  for (const seg of slash.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === ".." && out.length > 0 && out[out.length - 1] !== "..") out.pop();
    else out.push(seg);
  }
  return (isAbs ? "/" : "") + out.join("/");
}

/** 同文件私有常量访问判定（设计卡 FC-R2-8）：.jn 私有常量仅允许由同一源文件中的 AST 表达式引用（含 const fn / 嵌套 const {} / 泛型体） */
export function sameConstSourceFile(refSpan: SourceSpan | undefined, declSpan: SourceSpan): boolean {
  if (refSpan === undefined || refSpan.file === "" || declSpan.file === "") return false;
  return refSpan.file === declSpan.file || normConstFilePath(refSpan.file) === normConstFilePath(declSpan.file);
}

export interface ConstIntEvalEnv {
  readonly targetPtrBytes: 4 | 8;
  readonly resolveConstParam?: (name: string) => ResolvedConstParam | null;
  readonly lookupTopConst?: (declKey: string | undefined, bareName: string, refSpan?: SourceSpan) => ResolvedConstDecl | null;
  readonly lookupAssocConst?: (target: Expr, memberName: string, refSpan?: SourceSpan) => ResolvedConstDecl | null;
  readonly resolveHostName?: (target: Expr) => string | null;
  readonly resolveIntType?: (t: TypeExpr) => string | null;
  readonly evalTypeQuery?: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null;
  readonly fallbackLeaf?: (e: Expr) => ConstIntVal | null;
}

/**
 * R02 §1.1 第 3 条 & R01 §2.7（关闭 D475）：一元负号直接作用于未加括号的整数字面量时，
 * 先在任意精度整数域取负再按目标类型检查范围（`-128: i8`、`-9_223_372_036_854_775_808: i64` 合法；`-(128)` 仍走常规取负）。
 */
function evalNegIntLiteral(
  expr: Extract<Expr, { kind: "UnaryExpr" }>,
  expTy: string | null,
  ptrBytes: 4 | 8,
): ConstIntVal | ConstIntErr | null {
  if (expr.op !== "-" || expr.operand.kind !== "LiteralExpr" || expr.operand.litKind !== "int") return null;
  if ((expr.operand as { readonly grouped?: boolean }).grouped === true) return null;
  const bv = intLitValue(expr.operand.value);
  if (bv === null) return null;
  return fitConstIntVal(-bv, expTy, expr.span, ptrBytes);
}

/**
 * 中立层确定性无副作用整型常量求值器（保持第 1/2 层兼容接口）。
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
    case "InterpStringExpr":
      return makeErr("unsupported_expr", expr.span);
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
      const negLit = evalNegIntLiteral(expr, expTy, ptrBytes);
      if (negLit !== null) return negLit;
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
    case "OwnExpr":
      return evalConstIntExpr(expr.inner, env, expTy, visiting);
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
      if (expr.declKey === undefined && env.resolveConstParam !== undefined) {
        const cp = env.resolveConstParam(expr.name);
        if (cp !== null) {
          if (cp.kind === "shadowed" || cp.kind === "abstract") {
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
        const hit = env.lookupTopConst(expr.declKey, expr.name, expr.span);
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
          const hit = env.lookupTopConst(expr.declKey, expr.name, expr.span);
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
        const hit = env.lookupAssocConst(expr.target, expr.name, expr.span);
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
  /** D494：仅结构体体声明的关联常量（不含 impl 常量，供具体别名未命中 impl 时精确查体常量） */
  readonly structBodyAssocConstsByKey: ReadonlyMap<string, ConstDecl>;
  readonly structBodyAssocConstsByShort: ReadonlyMap<string, ConstDecl | null>;
  /** D494：固有 impl 关联常量按成员名分组列表（供完整目标类型精确匹配，防两不相交 impl 互相覆盖） */
  readonly implAssocConsts: ReadonlyMap<string, readonly { readonly impl: ImplDecl; readonly decl: ConstDecl }[]>;
  /** D494/F2：固有 impl const fn 方法按方法名分组列表（供完整目标类型精确匹配） */
  readonly implConstMethods: ReadonlyMap<string, readonly { readonly impl: ImplDecl; readonly fn: FnDecl; readonly hostKey: string }[]>;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  /** S3-Spin-3：顶层 const fn（优先 .jn 带体实现） */
  readonly topConstFnsByKey: ReadonlyMap<string, FnDecl>;
  readonly topConstFnsByBare: ReadonlyMap<string, FnDecl | null>;
  /** S3-Spin-3：固有 impl const fn 方法（键为 `${hostKey}.${methodName}`） */
  readonly inherentConstMethodsByKey: ReadonlyMap<string, FnDecl>;
  readonly inherentConstMethodsByShort: ReadonlyMap<string, FnDecl | null>;
  /** S3-Spin-3：固有 impl const fn 对应的外层 ImplDecl 类型参数表 */
  readonly inherentConstMethodImplsByKey: ReadonlyMap<string, readonly TypeParam[]>;
  readonly inherentConstMethodImplsByShort: ReadonlyMap<string, readonly TypeParam[] | null>;
  /** R2p（关闭 D478）：只读提供者解析表（统一驱动 hasExplicitEq） */
  readonly providerTable: ImplProviderTable | null;
  /** 结算期保守标志：遇依赖用户 == 的常量表达式一律失败关闭（防循环依赖） */
  readonly conservativeExplicitEq?: boolean;
  /** S3-Spin-3：结构体定义及合并 invariant */
  readonly structsByKey: ReadonlyMap<string, ResolvedConstStruct>;
  readonly structsByShort: ReadonlyMap<string, ResolvedConstStruct | null>;
  /** 设计卡 FC-R2-8：来自 extraImplFiles（.jn 实现体）的私有常量，仅在引用表达式与声明同源文件时可见 */
  readonly privateTopConstsByKey?: ReadonlyMap<string, ConstDecl>;
  readonly privateAssocConstsByKey?: ReadonlyMap<string, ConstDecl>;
  /** S3-Spin-3：枚举定义 */
  readonly enumsByKey: ReadonlyMap<string, EnumDecl>;
  readonly enumsByShort: ReadonlyMap<string, EnumDecl | null>;
}

/**
 * 收集所有顶层 `const`、`struct` 成员 `const` 与固有/Trait `impl` 关联 `const` 声明，
 * 以及 S3-Spin-3 的顶层/固有 `impl` `const fn`、`struct`（含合并 `invariant`）与 `enum`。
 * 严格按声明身份键（`DeclKey` / 唯一名）索引；裸名与短宿主名表在检测到不同声明冲突时置为 `null` 失败关闭。
 */
export interface BuildConstIntIndexOptions {
  readonly providerTable?: ImplProviderTable;
  readonly conservativeExplicitEq?: boolean;
  readonly targetPtrBytes?: 4 | 8;
}

export function buildConstIntIndex(
  files: readonly ModuleFile[],
  typeAliases: ReadonlyMap<string, TypeAliasDecl> = new Map(),
  headKey?: string,
  extraImplFiles: readonly ModuleFile[] = [],
  opts?: BuildConstIntIndexOptions,
): ConstIntIndex {
  const effHeadKey = headKey ?? (files[0] !== undefined ? moduleKeyOf(files[0]) : "<main>");
  const topConstsByKey = new Map<string, ConstDecl>();
  const topConstsByBare = new Map<string, ConstDecl | null>();
  const topBareOwner = new Map<string, string>();

  const assocConstsByKey = new Map<string, ConstDecl>();
  const assocConstsByShort = new Map<string, ConstDecl | null>();
  const assocShortOwner = new Map<string, string>();
  const structBodyAssocConstsByKey = new Map<string, ConstDecl>();
  const structBodyAssocConstsByShort = new Map<string, ConstDecl | null>();
  const structBodyShortOwner = new Map<string, string>();
  const implAssocConsts = new Map<string, { readonly impl: ImplDecl; readonly decl: ConstDecl }[]>();
  const implConstMethods = new Map<string, { impl: ImplDecl; fn: FnDecl; hostKey: string }[]>();
  const seenImplConstMethodIdx = new Map<string, { readonly list: { impl: ImplDecl; fn: FnDecl; hostKey: string }[]; readonly idx: number; readonly hasBody: boolean }>();

  const topConstFnsByKey = new Map<string, FnDecl>();
  const topConstFnsByBare = new Map<string, FnDecl | null>();
  const topFnBareOwner = new Map<string, string>();

  const inherentConstMethodsByKey = new Map<string, FnDecl>();
  const inherentConstMethodsByShort = new Map<string, FnDecl | null>();
  const inherentConstMethodImplsByKey = new Map<string, readonly TypeParam[]>();
  const inherentConstMethodImplsByShort = new Map<string, readonly TypeParam[] | null>();
  const inherentMethodShortOwner = new Map<string, string>();

  const structsByKey = new Map<string, ResolvedConstStruct>();
  const structsByShort = new Map<string, ResolvedConstStruct | null>();
  const structShortOwner = new Map<string, string>();

  const enumsByKey = new Map<string, EnumDecl>();
  const enumsByShort = new Map<string, EnumDecl | null>();
  const enumShortOwner = new Map<string, string>();
  const privateTopConstsByKey = new Map<string, ConstDecl>();
  const privateAssocConstsByKey = new Map<string, ConstDecl>();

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

  const registerConstMethod = (
    hostKey: string,
    rawHostKey: string | undefined,
    shortHost: string,
    m: FnDecl,
    implTps: readonly TypeParam[],
  ): void => {
    const prefer = (prev: FnDecl | undefined): boolean =>
      prev === undefined || (prev.body === null && m.body !== null);
    const k1 = `${hostKey}.${m.name}`;
    if (prefer(inherentConstMethodsByKey.get(k1))) {
      inherentConstMethodsByKey.set(k1, m);
      inherentConstMethodImplsByKey.set(k1, implTps);
    }
    if (rawHostKey !== undefined) {
      const kRaw = `${rawHostKey}.${m.name}`;
      if (prefer(inherentConstMethodsByKey.get(kRaw))) {
        inherentConstMethodsByKey.set(kRaw, m);
        inherentConstMethodImplsByKey.set(kRaw, implTps);
      }
    }
    const kShort = `${shortHost}.${m.name}`;
    const prevOwner = inherentMethodShortOwner.get(kShort);
    if (prevOwner === undefined) {
      inherentMethodShortOwner.set(kShort, hostKey);
      inherentConstMethodsByShort.set(kShort, m);
      inherentConstMethodImplsByShort.set(kShort, implTps);
    } else if (prevOwner === hostKey) {
      const cur = inherentConstMethodsByShort.get(kShort);
      if (cur !== null && prefer(cur)) {
        inherentConstMethodsByShort.set(kShort, m);
        inherentConstMethodImplsByShort.set(kShort, implTps);
      }
    } else {
      inherentConstMethodsByShort.set(kShort, null);
      inherentConstMethodImplsByShort.set(kShort, null);
    }
  };

  const fileSet = new Set<ModuleFile>(files);
  const allFiles: readonly ModuleFile[] =
    extraImplFiles.length > 0 ? [...files, ...extraImplFiles.filter((f) => !fileSet.has(f))] : files;

  for (const file of allFiles) {
    const isExtraPriv = !fileSet.has(file);
    const mk = modKeyIn(file, effHeadKey);
    const isImplFile = !file.span.file.endsWith(".jni");
    for (const item of file.items) {
      if (item.kind === "ConstDecl") {
        const key = declKeyOfDecl(mk, item.name);
        const ukey = unameOfKey(key);
        if (isExtraPriv) {
          if (!topConstsByKey.has(key) && !topConstsByKey.has(ukey)) {
            if (!privateTopConstsByKey.has(key)) privateTopConstsByKey.set(key, item);
            if (!privateTopConstsByKey.has(ukey)) privateTopConstsByKey.set(ukey, item);
          }
          continue;
        }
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
      } else if (item.kind === "FnDecl" && item.isConst === true) {
        const key = declKeyOfDecl(mk, item.name);
        const ukey = unameOfKey(key);
        const prefer = (prev: FnDecl | undefined): boolean =>
          prev === undefined || (prev.body === null && item.body !== null);
        if (prefer(topConstFnsByKey.get(key))) topConstFnsByKey.set(key, item);
        if (prefer(topConstFnsByKey.get(ukey))) topConstFnsByKey.set(ukey, item);
        const prevOwner = topFnBareOwner.get(item.name);
        if (prevOwner === undefined) {
          topFnBareOwner.set(item.name, key);
          topConstFnsByBare.set(item.name, item);
        } else if (prevOwner === key) {
          const cur = topConstFnsByBare.get(item.name);
          if (cur !== null && prefer(cur)) topConstFnsByBare.set(item.name, item);
        } else {
          topConstFnsByBare.set(item.name, null);
        }
      } else if (item.kind === "StructDecl") {
        const rawHostKey = declKeyOfDecl(mk, item.name);
        const hostKey = unameOfKey(rawHostKey);
        const invs = item.members.flatMap((m) =>
          m.kind === "InvariantClause" ? [m.expr] : m.kind === "InvariantBlock" ? [...m.exprs] : [],
        );
        const prev = structsByKey.get(hostKey);
        const mergedInvs = prev !== undefined ? [...prev.invariants, ...invs] : invs;
        const entry: ResolvedConstStruct = {
          typeKey: hostKey,
          decl: prev !== undefined && !isImplFile ? prev.decl : item,
          invariants: mergedInvs,
        };
        structsByKey.set(hostKey, entry);
        structsByKey.set(rawHostKey, entry);
        const prevSO = structShortOwner.get(item.name);
        if (prevSO === undefined || prevSO === hostKey) {
          structShortOwner.set(item.name, hostKey);
          structsByShort.set(item.name, entry);
        } else {
          structsByShort.set(item.name, null);
        }
        for (const m of item.members) {
          if (m.kind === "ConstDecl") {
            if (isExtraPriv) {
              const k1 = `${hostKey}.${m.name}`;
              if (!assocConstsByKey.has(k1)) {
                if (!privateAssocConstsByKey.has(k1)) privateAssocConstsByKey.set(k1, m);
                if (!privateAssocConstsByKey.has(`${rawHostKey}.${m.name}`)) privateAssocConstsByKey.set(`${rawHostKey}.${m.name}`, m);
              }
              continue;
            }
            registerAssoc(hostKey, rawHostKey, item.name, m, isImplFile);
            const k1 = `${hostKey}.${m.name}`;
            if (!structBodyAssocConstsByKey.has(k1) || isImplFile) structBodyAssocConstsByKey.set(k1, m);
            if (!structBodyAssocConstsByKey.has(`${rawHostKey}.${m.name}`) || isImplFile) {
              structBodyAssocConstsByKey.set(`${rawHostKey}.${m.name}`, m);
            }
            const kShort = `${item.name}.${m.name}`;
            const prevBodyOwner = structBodyShortOwner.get(kShort);
            if (prevBodyOwner === undefined) {
              structBodyShortOwner.set(kShort, hostKey);
              structBodyAssocConstsByShort.set(kShort, m);
            } else if (prevBodyOwner === hostKey) {
              if (isImplFile) structBodyAssocConstsByShort.set(kShort, m);
            } else {
              structBodyAssocConstsByShort.set(kShort, null);
            }
          }
        }
      } else if (item.kind === "EnumDecl") {
        const rawHostKey = declKeyOfDecl(mk, item.name);
        const hostKey = unameOfKey(rawHostKey);
        if (!enumsByKey.has(hostKey) || isImplFile) enumsByKey.set(hostKey, item);
        if (!enumsByKey.has(rawHostKey) || isImplFile) enumsByKey.set(rawHostKey, item);
        const prevEO = enumShortOwner.get(item.name);
        if (prevEO === undefined || prevEO === hostKey) {
          enumShortOwner.set(item.name, hostKey);
          enumsByShort.set(item.name, item);
        } else {
          enumsByShort.set(item.name, null);
        }
      } else if (item.kind === "ImplDecl") {
        const resolved = resolveImplTargetType(item, typeAliases);
        if (resolved.kind !== "TypeName") continue;
        const hostKey = nomName(resolved);
        const rawHostKey = resolved.declKey;
        const shortHost = resolved.path[resolved.path.length - 1] ?? hostKey;
        for (const m of item.members) {
          if (m.kind === "ConstDecl") {
            if (isExtraPriv) {
              const k1 = `${hostKey}.${m.name}`;
              if (!assocConstsByKey.has(k1)) {
                if (!privateAssocConstsByKey.has(k1)) privateAssocConstsByKey.set(k1, m);
                if (rawHostKey !== undefined && !privateAssocConstsByKey.has(`${rawHostKey}.${m.name}`)) {
                  privateAssocConstsByKey.set(`${rawHostKey}.${m.name}`, m);
                }
              }
              continue;
            }
            registerAssoc(hostKey, rawHostKey, shortHost, m, isImplFile);
            if (item.forType === null) {
              const list = implAssocConsts.get(m.name) ?? [];
              if (isImplFile) list.unshift({ impl: item, decl: m });
              else list.push({ impl: item, decl: m });
              implAssocConsts.set(m.name, list);
            }
          } else if (m.kind === "FnDecl") {
            if (m.isConst === true && item.forType === null) {
              registerConstMethod(hostKey, rawHostKey, shortHost, m, item.typeParams);
              const cmKey = `${computeImplId(item, { typeAliases })}#${m.name}`;
              const hasBody = m.body !== null;
              const prevCm = seenImplConstMethodIdx.get(cmKey);
              if (prevCm === undefined) {
                const mList = implConstMethods.get(m.name) ?? [];
                const idxPos = mList.length;
                mList.push({ impl: item, fn: m, hostKey });
                implConstMethods.set(m.name, mList);
                seenImplConstMethodIdx.set(cmKey, { list: mList, idx: idxPos, hasBody });
              } else if (!prevCm.hasBody && hasBody) {
                prevCm.list[prevCm.idx] = { impl: item, fn: m, hostKey };
                seenImplConstMethodIdx.set(cmKey, { list: prevCm.list, idx: prevCm.idx, hasBody: true });
              }
            }
          }
        }
      }
    }
  }
  const conservativeExplicitEq = opts?.conservativeExplicitEq === true;
  const providerTable: ImplProviderTable | null = conservativeExplicitEq
    ? null
    : (opts?.providerTable ??
        settleImplProvidersFromFiles(allFiles, {
          headKey: effHeadKey,
          targetPtrBytes: opts?.targetPtrBytes ?? 8,
        }));
  return {
    topConstsByKey,
    topConstsByBare,
    assocConstsByKey,
    assocConstsByShort,
    structBodyAssocConstsByKey,
    structBodyAssocConstsByShort,
    implAssocConsts,
    implConstMethods,
    typeAliases,
    topConstFnsByKey,
    topConstFnsByBare,
    inherentConstMethodsByKey,
    inherentConstMethodsByShort,
    inherentConstMethodImplsByKey,
    inherentConstMethodImplsByShort,
    providerTable,
    ...(conservativeExplicitEq ? { conservativeExplicitEq: true } : {}),
    structsByKey,
    structsByShort,
    privateTopConstsByKey,
    privateAssocConstsByKey,
    enumsByKey,
    enumsByShort,
  };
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
 * 支持完整统一 `ConstEval`（含 `const fn` 调用与 `const { ... }` 块折叠数组长度与常量泛型实参）。
 */
export function makeEvalConstInt(
  index: ConstIntIndex,
  evalTypeQuery: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null,
  getPtrBytes: () => 4 | 8,
  getActiveEnv?: () => ReadonlyMap<string, TypeExpr> | undefined,
): (e: Expr) => number | null {
  return (e: Expr): number | null => {
    const activeEnv = getActiveEnv?.();
    const env = makeConstEvalEnvFromIndex(index, getPtrBytes(), evalTypeQuery, activeEnv);
    const res = evalConstExpr(e, env, null);
    if (res.kind === "err" || res.val.kind !== "int") return null;
    return constIntToSafeNumber(res.val.v);
  };
}

export function makeConstEvalEnvFromIndex(
  index: ConstIntIndex,
  targetPtrBytes: 4 | 8,
  evalTypeQuery?: (e: Extract<Expr, { kind: "TypeQueryExpr" }>, typeSubst: ReadonlyMap<string, TypeExpr>) => ConstIntVal | null,
  activeEnv?: ReadonlyMap<string, TypeExpr>,
): ConstEvalEnv {
  const resolveHostKeyExpanded = (target: Expr): { readonly effHost: string; readonly rawKey: string; readonly stamped: boolean } | null => {
    const raw = extractRawHostKey(target);
    if (raw === null) return null;
    const effHost = resolveConstHostAlias(raw.key, index.typeAliases);
    return { effHost, rawKey: raw.key, stamped: raw.stamped };
  };

  return {
    targetPtrBytes,
    typeAliases: index.typeAliases,
    typeSubst: activeEnv,
    resolveConstParam: (name) => {
      if (activeEnv === undefined || !activeEnv.has(name)) return null;
      const bound = activeEnv.get(name)!;
      if (bound.kind !== "TypeConstArg") return { kind: "shadowed" };
      return { kind: "expr", expr: bound.expr };
    },
    lookupTopConst: (declKey, bareName, refSpan) => {
      if (declKey !== undefined) {
        const ukey = unameOfKey(declKey);
        const decl = index.topConstsByKey.get(declKey) ?? index.topConstsByKey.get(ukey);
        if (decl !== undefined) return { cycleKey: `const:${ukey}`, decl };
        const priv = index.privateTopConstsByKey?.get(declKey) ?? index.privateTopConstsByKey?.get(ukey);
        if (priv !== undefined && sameConstSourceFile(refSpan, priv.span)) {
          return { cycleKey: `const:${declKey}`, decl: priv };
        }
        return null;
      }
      const decl = index.topConstsByBare.get(bareName);
      if (decl === undefined || decl === null) return null;
      return { cycleKey: `const:${bareName}`, decl };
    },
    resolveHostName: (target) => {
      const h = resolveHostKeyExpanded(target);
      return h !== null ? h.effHost : null;
    },
    lookupAssocConst: (target, memberName, refSpan) => {
      const raw = extractRawHostKey(target);
      if (raw === null) return null;
      const rawUkey = unameOfKey(raw.key);
      const rawAlias =
        index.typeAliases.get(rawUkey) ??
        index.typeAliases.get(raw.key);
      if (rawAlias !== undefined && rawAlias.typeParams.length === 0 && rawAlias.targets.length === 1) {
        const exactTy = expandAliasWithMap(rawAlias.targets[0]!, index.typeAliases, new Set([rawUkey, raw.key]));
        const implList = index.implAssocConsts.get(memberName) ?? [];
        const matched = pickMatchingImplDecl(implList, exactTy, {
          typeAliases: index.typeAliases,
          targetPtrBytes,
          strictMatch: true,
        });
        if (matched !== undefined) {
          return { cycleKey: `assoc:${rawUkey}#${memberName}`, decl: matched.decl };
        }
        const hostName = exactTy.kind === "TypeName" ? nomName(exactTy) : rawUkey;
        const bodyDecl =
          index.structBodyAssocConstsByKey.get(`${hostName}.${memberName}`) ??
          (!raw.stamped ? (index.structBodyAssocConstsByShort.get(`${hostName}.${memberName}`) ?? undefined) : undefined);
        if (bodyDecl !== undefined) return { cycleKey: `assoc:${hostName}.${memberName}`, decl: bodyDecl };
        return null;
      }
      const h = resolveHostKeyExpanded(target);
      if (h === null) return null;
      const kEff = `${h.effHost}.${memberName}`;
      const kRaw = `${h.rawKey}.${memberName}`;
      const decl =
        index.assocConstsByKey.get(kEff) ??
        index.assocConstsByKey.get(kRaw) ??
        (!h.stamped ? (index.assocConstsByShort.get(kEff) ?? index.assocConstsByShort.get(kRaw) ?? undefined) : undefined);
      if (decl !== undefined) return { cycleKey: `assoc:${kEff}`, decl };
      const priv =
        index.privateAssocConstsByKey?.get(kRaw) ??
        index.privateAssocConstsByKey?.get(kEff);
      if (priv !== undefined && sameConstSourceFile(refSpan, priv.span)) {
        return { cycleKey: `assoc:${kRaw}`, decl: priv };
      }
      return null;
    },
    lookupConstFn: (declKey, bareName) => {
      if (declKey !== undefined) {
        const ukey = unameOfKey(declKey);
        const decl = index.topConstFnsByKey.get(declKey) ?? index.topConstFnsByKey.get(ukey);
        return decl !== undefined ? { cycleKey: `fn:${ukey}`, decl, isConst: decl.isConst === true } : null;
      }
      const decl = index.topConstFnsByBare.get(bareName);
      if (decl === undefined || decl === null) return null;
      return { cycleKey: `fn:${bareName}`, decl, isConst: decl.isConst === true };
    },
    lookupConstMethod: (hostKey, methodName, hostType) => {
      const effHost = resolveConstHostAlias(hostKey, index.typeAliases);
      const uHost = unameOfKey(effHost);
      const implList = index.implConstMethods.get(methodName) ?? [];
      if (hostType !== null && hostType !== undefined) {
        const exactTy = expandAliasWithMap(hostType, index.typeAliases);
        const matched = pickMatchingImplDecl(implList, exactTy, {
          typeAliases: index.typeAliases,
          targetPtrBytes,
          strictMatch: true,
        });
        if (matched !== undefined) {
          return {
            cycleKey: `method:${matched.hostKey}#${methodName}@${matched.impl.span.startLine}`,
            decl: matched.fn,
            isConst: matched.fn.isConst === true,
            hostKey: matched.hostKey,
            implTypeParams: matched.impl.typeParams,
          };
        }
        const isInstantiated = exactTy.kind !== "TypeName" || lastTypeArgs(exactTy).length > 0;
        if (isInstantiated) return null;
      }
      if (implList.length > 0) {
        const hostEntries = implList.filter((x) => x.hostKey === uHost || x.hostKey === effHost);
        const bodyImpls = new Set(
          hostEntries
            .filter((x) => x.fn.body !== null)
            .map((x) => computeImplId(x.impl, { typeAliases: index.typeAliases, targetPtrBytes })),
        );
        if (bodyImpls.size > 1) return null;
        if (hostEntries.length >= 1) {
          const hit = hostEntries[0]!;
          return {
            cycleKey: `method:${hit.hostKey}#${methodName}@${hit.impl.span.startLine}`,
            decl: hit.fn,
            isConst: hit.fn.isConst === true,
            hostKey: hit.hostKey,
            implTypeParams: hit.impl.typeParams,
          };
        }
      }
      const decl =
        index.inherentConstMethodsByKey.get(`${uHost}.${methodName}`) ??
        index.inherentConstMethodsByKey.get(`${effHost}.${methodName}`) ??
        index.inherentConstMethodsByShort.get(`${uHost}.${methodName}`) ??
        undefined;
      if (decl === undefined || decl === null) return null;
      const implTypeParams =
        index.inherentConstMethodImplsByKey.get(`${uHost}.${methodName}`) ??
        index.inherentConstMethodImplsByKey.get(`${effHost}.${methodName}`) ??
        index.inherentConstMethodImplsByShort.get(`${uHost}.${methodName}`) ??
        undefined;
      return { cycleKey: `method:${uHost}.${methodName}`, decl, isConst: decl.isConst === true, hostKey: uHost, implTypeParams };
    },
    hasExplicitEq: (typeKey) => {
      if (index.conservativeExplicitEq === true) return true;
      if (index.providerTable === null) return false;
      const eff = resolveConstHostAlias(typeKey, index.typeAliases);
      const u = unameOfKey(eff);
      return isAutoDeriveBlocked(index.providerTable, eff, "Eq") || isAutoDeriveBlocked(index.providerTable, u, "Eq");
    },
    lookupStruct: (typeKey) => {
      const eff = resolveConstHostAlias(typeKey, index.typeAliases);
      const u = unameOfKey(eff);
      const s =
        index.structsByKey.get(u) ??
        index.structsByKey.get(eff) ??
        index.structsByShort.get(u) ??
        undefined;
      return s ?? null;
    },
    lookupEnum: (typeKey) => {
      const eff = resolveConstHostAlias(typeKey, index.typeAliases);
      const u = unameOfKey(eff);
      const e =
        index.enumsByKey.get(u) ??
        index.enumsByKey.get(eff) ??
        index.enumsByShort.get(u) ??
        undefined;
      return e ?? null;
    },
    evalTypeQuery,
  };
}

// ============================================================================
// 第 3 层：统一 ConstEval 引擎（const fn / const {} / const 声明统一求值）
// ============================================================================

export interface ConstEvalEnv {
  readonly targetPtrBytes: 4 | 8;
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
  readonly typeSubst?: ReadonlyMap<string, TypeExpr>;
  readonly resolveConstParam?: (name: string) => ResolvedConstParam | null;
  readonly lookupTopConst?: (declKey: string | undefined, bareName: string, refSpan?: SourceSpan) => ResolvedConstDecl | null;
  readonly lookupAssocConst?: (target: Expr, memberName: string, refSpan?: SourceSpan) => ResolvedConstDecl | null;
  readonly lookupConstFn?: (declKey: string | undefined, bareName: string) => ResolvedConstFn | null;
  readonly lookupConstMethod?: (hostKey: string, methodName: string, hostType?: TypeExpr | null) => ResolvedConstFn | null;
  readonly lookupStruct?: (typeKey: string) => ResolvedConstStruct | null;
  readonly lookupEnum?: (typeKey: string) => EnumDecl | null;
  /** 可选：判断名义结构体/枚举是否显式实现了 `impl Eq` 或 `@operator("==")`；未提供时对非内建类型保守失败关闭 */
  readonly hasExplicitEq?: (typeKey: string) => boolean;
  readonly resolveHostName?: (target: Expr) => string | null;
  readonly evalTypeQuery?: (e: Extract<Expr, { kind: "TypeQueryExpr" }>, typeSubst: ReadonlyMap<string, TypeExpr>) => ConstIntVal | null;
  /** 可选：调用方传入的顶层常量值缓存（单次检查期局部 Map，零模块级状态） */
  readonly constCache?: Map<string, ConstVal>;
  /** 可选：初始已入栈的常量防环键 */
  readonly initialVisitingConsts?: ReadonlySet<string>;
  /** 入口是否已处于 const fn / const {} 内部（决定 E0344 vs E0355 归属） */
  readonly inConstFnOrBlock?: boolean;
}

// ---------------------------------------------------------------------------
// 内部运行期表示（仅存活于单次 ConstEvalSession，对外经 freezeToConstVal 冻结）
// ---------------------------------------------------------------------------

interface RtArrVal {
  readonly kind: "arr";
  items: RtVal[];
}

interface RtSliceRefVal {
  readonly kind: "slice_ref";
  readonly backing: RtArrVal;
  readonly start: number;
  readonly len: number;
  readonly mutable: boolean;
}

type RtVal =
  | ConstIntVal
  | ConstFloatVal
  | { readonly kind: "bool"; readonly v: boolean }
  | { readonly kind: "char"; readonly v: string }
  | { readonly kind: "str"; readonly v: string }
  | { readonly kind: "void" }
  | { readonly kind: "null" }
  | { readonly kind: "some"; inner: RtVal }
  | RtArrVal
  | { readonly kind: "arr_fill"; elem: RtVal; readonly len: number }
  | { readonly kind: "tuple"; items: RtVal[] }
  | { readonly kind: "struct"; readonly typeKey: string; fields: Record<string, RtVal>; readonly typeExpr?: TypeExpr }
  | {
      readonly kind: "enum";
      readonly typeKey: string;
      readonly variant: string;
      readonly payloadKind: "unit" | "tuple" | "record";
      tupleItems?: RtVal[];
      recordFields?: Record<string, RtVal>;
      readonly typeExpr?: TypeExpr;
    }
  | RtSliceRefVal
  | { readonly kind: "abstract"; readonly ty: string | null };

interface Cell {
  val: RtVal;
}

type Scope = Map<string, Cell>;

type FlowSignal =
  | { readonly kind: "normal"; readonly val: RtVal }
  | { readonly kind: "return"; readonly val: RtVal; readonly span: SourceSpan }
  | { readonly kind: "break"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "err"; readonly err: ConstEvalErr };

interface EvalFrame {
  readonly scopes: Scope[];
  readonly typeSubst: ReadonlyMap<string, TypeExpr>;
  readonly retType: TypeExpr | null;
  readonly inConstFnOrBlock: boolean;
  readonly fnName?: string;
}

class ConstEvalSession {
  steps = 0;
  callDepth = 0;
  readonly visitingConsts: Set<string>;
  readonly env: ConstEvalEnv;

  constructor(env: ConstEvalEnv) {
    this.env = env;
    this.visitingConsts = new Set(env.initialVisitingConsts ?? []);
  }

  tick(span: SourceSpan, inside: boolean): ConstEvalErr | null {
    this.steps += 1;
    if (this.steps > MAX_CONST_STEPS) {
      return {
        kind: "err",
        errKind: "step_limit",
        span,
        message: `编译期求值超过步数上限（${MAX_CONST_STEPS} 步），可能存在死循环或过大计算`,
        isInsideConstFnOrBlock: inside,
      };
    }
    return null;
  }

  err(
    errKind: ConstEvalErrKind,
    message: string,
    span: SourceSpan,
    inside: boolean,
    detail?: ConstIntErrDetail,
  ): FlowSignal {
    return {
      kind: "err",
      err: {
        kind: "err",
        errKind,
        span,
        message,
        isInsideConstFnOrBlock: inside,
        ...(detail !== undefined ? { detail } : {}),
      },
    };
  }
}

// ---------------------------------------------------------------------------
// 值拷贝 / 冻结 / 类型归一化辅助
// ---------------------------------------------------------------------------

function cloneRtVal(v: RtVal): RtVal {
  switch (v.kind) {
    case "some":
      return { kind: "some", inner: cloneRtVal(v.inner) };
    case "arr":
      return { kind: "arr", items: v.items.map(cloneRtVal) };
    case "arr_fill":
      return { kind: "arr_fill", elem: cloneRtVal(v.elem), len: v.len };
    case "tuple":
      return { kind: "tuple", items: v.items.map(cloneRtVal) };
    case "struct": {
      const fields: Record<string, RtVal> = {};
      for (const [k, fv] of Object.entries(v.fields)) fields[k] = cloneRtVal(fv);
      return v.typeExpr !== undefined
        ? { kind: "struct", typeKey: v.typeKey, fields, typeExpr: v.typeExpr }
        : { kind: "struct", typeKey: v.typeKey, fields };
    }
    case "enum": {
      if (v.payloadKind === "tuple") {
        return v.typeExpr !== undefined
          ? { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "tuple", tupleItems: (v.tupleItems ?? []).map(cloneRtVal), typeExpr: v.typeExpr }
          : { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "tuple", tupleItems: (v.tupleItems ?? []).map(cloneRtVal) };
      }
      if (v.payloadKind === "record") {
        const rf: Record<string, RtVal> = {};
        for (const [k, fv] of Object.entries(v.recordFields ?? {})) rf[k] = cloneRtVal(fv);
        return v.typeExpr !== undefined
          ? { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "record", recordFields: rf, typeExpr: v.typeExpr }
          : { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "record", recordFields: rf };
      }
      return v;
    }
    case "slice_ref":
      return v; // 视图浅拷贝（仍指向原局部 backing 数组）
    default:
      return v;
  }
}

/**
 * 将 `arr_fill` 物化为独立元素数组并立即写回 `cell.val`（`cell` 通过属性 getter/setter 锚定任意深度的父槽位：
 * 局部变量、`struct` 字段、`tuple` `.pN`、外层数组元素或可变切片槽位），确保任意深度写入与切片修改永不丢失。
 */
function materializeArr(
  sess: ConstEvalSession,
  cell: Cell,
  span: SourceSpan,
  inside: boolean,
): { readonly kind: "ok"; readonly arr: RtArrVal } | { readonly kind: "none" } | { readonly kind: "err"; readonly err: ConstEvalErr } {
  const cur = cell.val;
  if (cur.kind === "arr") return { kind: "ok", arr: cur };
  if (cur.kind === "arr_fill") {
    if (cur.len > MAX_CONST_STEPS || sess.steps + cur.len > MAX_CONST_STEPS) {
      return {
        kind: "err",
        err: {
          kind: "err",
          errKind: "step_limit",
          span,
          message: `编译期数组物化长度 ${cur.len} 超过步数上限（${MAX_CONST_STEPS} 步）`,
          isInsideConstFnOrBlock: inside,
        },
      };
    }
    sess.steps += cur.len;
    const items: RtVal[] = [];
    for (let i = 0; i < cur.len; i++) items.push(cloneRtVal(cur.elem));
    const arr: RtArrVal = { kind: "arr", items };
    cell.val = arr;
    return { kind: "ok", arr };
  }
  return { kind: "none" };
}

function freezeToConstVal(v: RtVal, span: SourceSpan, inside: boolean): ConstEvalResult {
  switch (v.kind) {
    case "slice_ref":
      return {
        kind: "err",
        errKind: "non_liftable",
        span,
        message: "编译期求值结果包含切片视图（`Slice` / `MutSlice`），视图类型不可提升到运行期常量（R19 §3.2）",
        isInsideConstFnOrBlock: inside,
      };
    case "some": {
      const inner = freezeToConstVal(v.inner, span, inside);
      if (inner.kind === "err") return inner;
      return { kind: "ok", val: { kind: "some", inner: inner.val } };
    }
    case "arr": {
      const items: ConstVal[] = [];
      for (const it of v.items) {
        const r = freezeToConstVal(it, span, inside);
        if (r.kind === "err") return r;
        items.push(r.val);
      }
      return { kind: "ok", val: { kind: "arr", items } };
    }
    case "arr_fill": {
      const r = freezeToConstVal(v.elem, span, inside);
      if (r.kind === "err") return r;
      return { kind: "ok", val: { kind: "arr_fill", elem: r.val, len: v.len } };
    }
    case "tuple": {
      const items: ConstVal[] = [];
      for (const it of v.items) {
        const r = freezeToConstVal(it, span, inside);
        if (r.kind === "err") return r;
        items.push(r.val);
      }
      return { kind: "ok", val: { kind: "tuple", items } };
    }
    case "struct": {
      const fields: Record<string, ConstVal> = {};
      for (const [k, fv] of Object.entries(v.fields)) {
        const r = freezeToConstVal(fv, span, inside);
        if (r.kind === "err") return r;
        fields[k] = r.val;
      }
      return { kind: "ok", val: { kind: "struct", typeKey: v.typeKey, fields } };
    }
    case "enum": {
      if (v.payloadKind === "tuple") {
        const items: ConstVal[] = [];
        for (const it of v.tupleItems ?? []) {
          const r = freezeToConstVal(it, span, inside);
          if (r.kind === "err") return r;
          items.push(r.val);
        }
        return { kind: "ok", val: { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "tuple", tupleItems: items } };
      }
      if (v.payloadKind === "record") {
        const rf: Record<string, ConstVal> = {};
        for (const [k, fv] of Object.entries(v.recordFields ?? {})) {
          const r = freezeToConstVal(fv, span, inside);
          if (r.kind === "err") return r;
          rf[k] = r.val;
        }
        return { kind: "ok", val: { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "record", recordFields: rf } };
      }
      return { kind: "ok", val: { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "unit" } };
    }
    default:
      return { kind: "ok", val: v };
  }
}

function unfreezeConstVal(v: ConstVal): RtVal {
  switch (v.kind) {
    case "some":
      return { kind: "some", inner: unfreezeConstVal(v.inner) };
    case "arr":
      return { kind: "arr", items: v.items.map(unfreezeConstVal) };
    case "arr_fill":
      return { kind: "arr_fill", elem: unfreezeConstVal(v.elem), len: v.len };
    case "tuple":
      return { kind: "tuple", items: v.items.map(unfreezeConstVal) };
    case "struct": {
      const fields: Record<string, RtVal> = {};
      for (const [k, fv] of Object.entries(v.fields)) fields[k] = unfreezeConstVal(fv);
      return { kind: "struct", typeKey: v.typeKey, fields };
    }
    case "enum": {
      if (v.payloadKind === "tuple") {
        return { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "tuple", tupleItems: (v.tupleItems ?? []).map(unfreezeConstVal) };
      }
      if (v.payloadKind === "record") {
        const rf: Record<string, RtVal> = {};
        for (const [k, fv] of Object.entries(v.recordFields ?? {})) rf[k] = unfreezeConstVal(fv);
        return { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "record", recordFields: rf };
      }
      return { kind: "enum", typeKey: v.typeKey, variant: v.variant, payloadKind: "unit" };
    }
    default:
      return v;
  }
}

function resolveType(t: TypeExpr | null, env: ConstEvalEnv, typeSubst: ReadonlyMap<string, TypeExpr>): TypeExpr | null {
  if (t === null) return null;
  let cur = typeSubst.size > 0 ? substTypeMap(t, typeSubst) : t;
  if (env.typeAliases.size > 0) {
    cur = expandAliasWithMap(cur, env.typeAliases);
  }
  return cur;
}

function scalarNameOf(t: TypeExpr | null): string | null {
  if (t === null || t.kind !== "TypeName" || t.path.length !== 1 || (t.segArgs[0]?.length ?? 0) !== 0) return null;
  const n = t.path[0]!;
  if (isConstIntType(n) || n === "f32" || n === "f64" || n === "bool" || n === "char" || n === "literal" || n === "void") {
    return n;
  }
  return null;
}

function hostOfRtVal(v: RtVal): string | null {
  switch (v.kind) {
    case "int": return v.ty ?? "i64";
    case "float": return v.ty ?? "f64";
    case "bool": return "bool";
    case "char": return "char";
    case "str": return "literal";
    case "arr":
    case "arr_fill": return "Array";
    case "slice_ref": return v.mutable ? "MutSlice" : "Slice";
    case "struct": return v.typeKey;
    case "enum": return v.typeKey;
    default: return null;
  }
}

function typeExprOfRtVal(v: RtVal, span: SourceSpan): TypeExpr | null {
  const mk = (name: string): TypeName => ({ kind: "TypeName", path: [name], segArgs: [[]], span });
  switch (v.kind) {
    case "int": return v.ty !== null ? mk(v.ty) : null;
    case "float": return v.ty !== null ? mk(v.ty) : null;
    case "bool": return mk("bool");
    case "char": return mk("char");
    case "str": return mk("literal");
    case "struct": return mk(v.typeKey);
    case "enum": return mk(v.typeKey);
    default: return null;
  }
}

function decodeCharLit(raw: string): string {
  return decodeJennyCharLit(raw);
}

function decodeStrLit(raw: string): string {
  return decodeJennyStringLit(raw);
}

function lookupLocal(frame: EvalFrame, name: string): Cell | null {
  for (let i = frame.scopes.length - 1; i >= 0; i--) {
    const c = frame.scopes[i]!.get(name);
    if (c !== undefined) return c;
  }
  return null;
}

function coerceToExpected(
  sess: ConstEvalSession,
  val: RtVal,
  expected: TypeExpr | null,
  span: SourceSpan,
  frame: EvalFrame,
): FlowSignal {
  if (val.kind === "abstract") return { kind: "normal", val };
  const exp = resolveType(expected, sess.env, frame.typeSubst);
  if (exp === null) return { kind: "normal", val };

  if (exp.kind === "TypeNullable") {
    if (val.kind === "null") return { kind: "normal", val };
    if (val.kind === "some") {
      const inner = coerceToExpected(sess, val.inner, exp.inner, span, frame);
      if (inner.kind !== "normal") return inner;
      return { kind: "normal", val: { kind: "some", inner: inner.val } };
    }
    const inner = coerceToExpected(sess, val, exp.inner, span, frame);
    if (inner.kind !== "normal") return inner;
    return { kind: "normal", val: { kind: "some", inner: inner.val } };
  }

  const sc = scalarNameOf(exp);
  if (sc !== null) {
    if (isConstIntType(sc) && val.kind === "int") {
      const fitted = fitConstIntVal(val.v, sc, span, sess.env.targetPtrBytes);
      if (fitted.kind === "err") {
        return sess.err(fitted.errKind, formatIntErr(fitted), fitted.span, frame.inConstFnOrBlock, fitted.detail);
      }
      return { kind: "normal", val: fitted };
    }
    if ((sc === "f32" || sc === "f64") && (val.kind === "float" || val.kind === "int")) {
      const n = val.kind === "float" ? val.v : Number(val.v);
      return { kind: "normal", val: makeConstFloat(n, sc) };
    }
  }
  if (
    exp.kind === "TypeName" &&
    lastTypeArgs(exp).length > 0 &&
    (val.kind === "struct" || val.kind === "enum") &&
    (val.typeExpr === undefined || (val.typeExpr.kind === "TypeName" && lastTypeArgs(val.typeExpr).length === 0))
  ) {
    return { kind: "normal", val: { ...val, typeExpr: exp } };
  }
  return { kind: "normal", val };
}

function formatIntErr(err: ConstIntErr): string {
  switch (err.errKind) {
    case "overflow":
      return `编译期常量求值整数溢出：\`${err.detail?.v}\` 超出 \`${err.detail?.ty}\` 表示范围 [${err.detail?.lo}, ${err.detail?.hi}]`;
    case "div_by_zero":
      return "编译期常量整数除零错误";
    case "mod_by_zero":
      return "编译期常量整数取模除零错误";
    case "mod_min_neg1":
      return `编译期常量求值整数溢出：\`${err.detail?.ty}.MIN % -1\``;
    case "shift_out_of_range":
      return `编译期常量移位位数 \`${err.detail?.v}\` 超出 \`${err.detail?.ty}\` 位宽范围 [0, ${err.detail?.bitWidth})`;
    default:
      return `编译期常量整型求值失败（${err.errKind}）`;
  }
}

/** 解析元组分量字段名 `.p0` / `.p1` / ...（R02 §5，禁止前导零与裸数字） */
function parseTupleFieldIndex(name: string): number | null {
  const m = /^p(0|[1-9]\d*)$/.exec(name);
  return m !== null ? Number(m[1]) : null;
}

/**
 * 递归检查运行期常量值是否包含显式自定义 `impl Eq` / `@operator("==")` 的结构体或枚举。
 * 若 `env.hasExplicitEq` 未提供，则对除内建 `Ordering` 外的一切结构体/枚举保守失败关闭。
 */
function rtValContainsExplicitEq(sess: ConstEvalSession, v: RtVal): boolean {
  switch (v.kind) {
    case "struct": {
      const hasCustom = sess.env.hasExplicitEq === undefined ? true : sess.env.hasExplicitEq(v.typeKey);
      if (hasCustom) return true;
      for (const fv of Object.values(v.fields)) {
        if (rtValContainsExplicitEq(sess, fv)) return true;
      }
      return false;
    }
    case "enum": {
      if (v.typeKey !== "Ordering") {
        const hasCustom = sess.env.hasExplicitEq === undefined ? true : sess.env.hasExplicitEq(v.typeKey);
        if (hasCustom) return true;
      }
      if (v.payloadKind === "tuple") {
        for (const it of v.tupleItems ?? []) {
          if (rtValContainsExplicitEq(sess, it)) return true;
        }
      } else if (v.payloadKind === "record") {
        for (const fv of Object.values(v.recordFields ?? {})) {
          if (rtValContainsExplicitEq(sess, fv)) return true;
        }
      }
      return false;
    }
    case "some":
      return rtValContainsExplicitEq(sess, v.inner);
    case "tuple":
      return v.items.some((it) => rtValContainsExplicitEq(sess, it));
    case "arr":
      return v.items.some((it) => rtValContainsExplicitEq(sess, it));
    case "arr_fill":
      return rtValContainsExplicitEq(sess, v.elem);
    case "slice_ref": {
      for (let i = 0; i < v.len; i++) {
        if (rtValContainsExplicitEq(sess, v.backing.items[v.start + i]!)) return true;
      }
      return false;
    }
    default:
      return false;
  }
}

function rtValEquals(a: RtVal, b: RtVal): boolean | null {
  if (a.kind === "int" && b.kind === "int") return a.v === b.v;
  if (a.kind === "float" && b.kind === "float") return a.v === b.v;
  if (a.kind === "bool" && b.kind === "bool") return a.v === b.v;
  if (a.kind === "char" && b.kind === "char") return a.v === b.v;
  if (a.kind === "str" && b.kind === "str") return a.v === b.v;
  if (a.kind === "null" && b.kind === "null") return true;
  if ((a.kind === "null" && b.kind === "some") || (a.kind === "some" && b.kind === "null")) return false;
  if (a.kind === "some" && b.kind === "some") return rtValEquals(a.inner, b.inner);
  if (a.kind === "tuple" && b.kind === "tuple") {
    if (a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i++) {
      const r = rtValEquals(a.items[i]!, b.items[i]!);
      if (r !== true) return r;
    }
    return true;
  }
  if (a.kind === "enum" && b.kind === "enum") {
    if (a.variant !== b.variant) return false;
    if (a.payloadKind === "unit" && b.payloadKind === "unit") return true;
    if (a.payloadKind === "tuple" && b.payloadKind === "tuple") {
      const ta = a.tupleItems ?? [];
      const tb = b.tupleItems ?? [];
      if (ta.length !== tb.length) return false;
      for (let i = 0; i < ta.length; i++) {
        const r = rtValEquals(ta[i]!, tb[i]!);
        if (r !== true) return r;
      }
      return true;
    }
    if (a.payloadKind === "record" && b.payloadKind === "record") {
      const fa = a.recordFields ?? {};
      const fb = b.recordFields ?? {};
      for (const k of Object.keys(fa)) {
        if (!(k in fb)) return false;
        const r = rtValEquals(fa[k]!, fb[k]!);
        if (r !== true) return r;
      }
      return true;
    }
    return false;
  }
  if (a.kind === "struct" && b.kind === "struct") {
    const ka = Object.keys(a.fields);
    const kb = Object.keys(b.fields);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!(k in b.fields)) return false;
      const r = rtValEquals(a.fields[k]!, b.fields[k]!);
      if (r !== true) return r;
    }
    return true;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 模式匹配与绑定
// ---------------------------------------------------------------------------

function matchPattern(pat: Pattern, val: RtVal, outBindings: Map<string, RtVal>): boolean {
  switch (pat.kind) {
    case "PatternWildcard":
      return true;
    case "PatternBinding":
      outBindings.set(pat.name, cloneRtVal(val));
      return true;
    case "PatternLiteral": {
      if (pat.litKind === "null") return val.kind === "null";
      if (pat.litKind === "bool") return val.kind === "bool" && val.v === (pat.value === "true");
      if (pat.litKind === "int") {
        const iv = intLitValue(pat.value);
        return iv !== null && val.kind === "int" && val.v === iv;
      }
      if (pat.litKind === "float") {
        return val.kind === "float" && val.v === Number(pat.value.replace(/_/g, ""));
      }
      if (pat.litKind === "char") {
        return val.kind === "char" && val.v === decodeCharLit(pat.value);
      }
      if (pat.litKind === "string") {
        return val.kind === "str" && val.v === decodeStrLit(pat.value);
      }
      return false;
    }
    case "PatternSome": {
      if (val.kind !== "some") return false;
      return matchPattern(pat.inner, val.inner, outBindings);
    }
    case "PatternTuple": {
      if (val.kind !== "tuple" || val.items.length !== pat.items.length) return false;
      for (let i = 0; i < pat.items.length; i++) {
        if (!matchPattern(pat.items[i]!, val.items[i]!, outBindings)) return false;
      }
      return true;
    }
    case "PatternVariant": {
      const vName = pat.type.path[pat.type.path.length - 1] ?? "";
      if (val.kind === "enum") {
        if (val.variant !== vName) return false;
        if (pat.tuple !== null) {
          const items = val.tupleItems ?? [];
          if (items.length !== pat.tuple.length) return false;
          for (let i = 0; i < pat.tuple.length; i++) {
            if (!matchPattern(pat.tuple[i]!, items[i]!, outBindings)) return false;
          }
          return true;
        }
        if (pat.record !== null) {
          const fields = val.recordFields ?? {};
          for (const fp of pat.record) {
            if (!(fp.name in fields)) return false;
            const fv = fields[fp.name]!;
            if (fp.pattern === null) outBindings.set(fp.name, cloneRtVal(fv));
            else if (!matchPattern(fp.pattern, fv, outBindings)) return false;
          }
          return true;
        }
        return val.payloadKind === "unit";
      }
      if (val.kind === "struct" && pat.record !== null) {
        for (const fp of pat.record) {
          if (!(fp.name in val.fields)) return false;
          const fv = val.fields[fp.name]!;
          if (fp.pattern === null) outBindings.set(fp.name, cloneRtVal(fv));
          else if (!matchPattern(fp.pattern, fv, outBindings)) return false;
        }
        return true;
      }
      return false;
    }
    case "PatternOk":
    case "PatternErr":
      return false;
  }
}

/** 求值条件表达式并收集 `e is Pattern` 在 `&&` 链中引入的绑定（供 if / while / guard 共用） */
function evalCondWithBindings(
  sess: ConstEvalSession,
  cond: Expr,
  frame: EvalFrame,
  outBindings: Map<string, RtVal>,
): FlowSignal {
  if (cond.kind === "IsTestExpr") {
    const tv = evalExprRt(sess, cond.target, null, frame);
    if (tv.kind !== "normal") return tv;
    const localB = new Map<string, RtVal>();
    const ok = matchPattern(cond.pattern, tv.val, localB);
    if (ok) {
      for (const [k, v] of localB) outBindings.set(k, v);
    }
    return { kind: "normal", val: { kind: "bool", v: ok } };
  }
  if (cond.kind === "BinaryExpr" && cond.op === "&&") {
    const lv = evalCondWithBindings(sess, cond.left, frame, outBindings);
    if (lv.kind !== "normal") return lv;
    if (lv.val.kind !== "bool") {
      return sess.err("type_mismatch", "条件表达式左操作数不是 `bool`", cond.left.span, frame.inConstFnOrBlock);
    }
    if (!lv.val.v) return lv;
    // 左枝绑定进入临时作用域供右枝可见（如 `x is some(v) && v > 0`）
    if (outBindings.size > 0) {
      const tempScope: Scope = new Map();
      for (const [k, v] of outBindings) tempScope.set(k, { val: v });
      frame.scopes.push(tempScope);
      try {
        return evalCondWithBindings(sess, cond.right, frame, outBindings);
      } finally {
        frame.scopes.pop();
      }
    }
    return evalCondWithBindings(sess, cond.right, frame, outBindings);
  }
  return evalExprRt(sess, cond, null, frame);
}

// ---------------------------------------------------------------------------
// 数组 / 切片内建 const 方法与结构/函数求值
// ---------------------------------------------------------------------------

function evalSliceOrArrMethod(
  sess: ConstEvalSession,
  recvExpr: Expr,
  recvCell: Cell | null,
  recvVal: RtVal,
  methodName: string,
  argVals: readonly RtVal[],
  span: SourceSpan,
  frame: EvalFrame,
): FlowSignal | null {
  const host = recvVal.kind === "slice_ref"
    ? (recvVal.mutable ? "MutSlice" : "Slice")
    : (recvVal.kind === "arr" || recvVal.kind === "arr_fill")
      ? "Array"
      : null;
  if (host === null) return null;
  if (!isBuiltinConstMethod(host, methodName)) {
    return sess.err(
      "not_const_fn",
      `内建方法 \`${host}.${methodName}\` 未标记为 \`const fn\`，不允许在编译期调用`,
      span,
      frame.inConstFnOrBlock,
    );
  }

  const getLen = (): number => {
    if (recvVal.kind === "slice_ref") return recvVal.len;
    if (recvVal.kind === "arr") return recvVal.items.length;
    if (recvVal.kind === "arr_fill") return recvVal.len;
    return 0;
  };
  const getElemAt = (idx: number): RtVal => {
    if (recvVal.kind === "slice_ref") return recvVal.backing.items[recvVal.start + idx]!;
    if (recvVal.kind === "arr") return recvVal.items[idx]!;
    if (recvVal.kind === "arr_fill") return cloneRtVal(recvVal.elem);
    return { kind: "void" };
  };
  const ensureBacking = (): { readonly kind: "ok"; readonly backing: RtArrVal; readonly start: number; readonly len: number; readonly mutable: boolean } | { readonly kind: "none" } | { readonly kind: "err"; readonly err: ConstEvalErr } => {
    if (recvVal.kind === "slice_ref") {
      return { kind: "ok", backing: recvVal.backing, start: recvVal.start, len: recvVal.len, mutable: recvVal.mutable };
    }
    if (recvCell !== null) {
      const m = materializeArr(sess, recvCell, span, frame.inConstFnOrBlock);
      if (m.kind === "err") return m;
      if (m.kind === "ok") return { kind: "ok", backing: m.arr, start: 0, len: m.arr.items.length, mutable: true };
    }
    if (recvVal.kind === "arr") return { kind: "ok", backing: recvVal, start: 0, len: recvVal.items.length, mutable: false };
    if (recvVal.kind === "arr_fill") {
      if (recvVal.len > MAX_CONST_STEPS || sess.steps + recvVal.len > MAX_CONST_STEPS) {
        return {
          kind: "err",
          err: {
            kind: "err",
            errKind: "step_limit",
            span,
            message: `编译期数组物化长度 ${recvVal.len} 超过步数上限（${MAX_CONST_STEPS} 步）`,
            isInsideConstFnOrBlock: frame.inConstFnOrBlock,
          },
        };
      }
      sess.steps += recvVal.len;
      const items: RtVal[] = [];
      for (let i = 0; i < recvVal.len; i++) items.push(cloneRtVal(recvVal.elem));
      return { kind: "ok", backing: { kind: "arr", items }, start: 0, len: items.length, mutable: false };
    }
    return { kind: "none" };
  };

  void recvExpr;
  switch (methodName) {
    case "len":
      return { kind: "normal", val: { kind: "int", v: BigInt(getLen()), ty: "isize" } };
    case "is_empty":
      return { kind: "normal", val: { kind: "bool", v: getLen() === 0 } };
    case "get_opt": {
      const a0 = argVals[0];
      if (a0 === undefined || a0.kind !== "int") {
        return sess.err("type_mismatch", "`get_opt` 需要整型下标", span, frame.inConstFnOrBlock);
      }
      const len = getLen();
      if (a0.v < 0n || a0.v >= BigInt(len)) return { kind: "normal", val: { kind: "null" } };
      return { kind: "normal", val: { kind: "some", inner: cloneRtVal(getElemAt(Number(a0.v))) } };
    }
    case "as_slice": {
      const b = ensureBacking();
      if (b.kind === "err") return { kind: "err", err: b.err };
      if (b.kind === "none") return sess.err("unsupported_expr", "无法创建切片视图", span, frame.inConstFnOrBlock);
      return { kind: "normal", val: { kind: "slice_ref", backing: b.backing, start: b.start, len: b.len, mutable: false } };
    }
    case "as_mut_slice": {
      const b = ensureBacking();
      if (b.kind === "err") return { kind: "err", err: b.err };
      if (b.kind === "none" || !b.mutable) return sess.err("unsupported_expr", "无法创建可变切片视图", span, frame.inConstFnOrBlock);
      return { kind: "normal", val: { kind: "slice_ref", backing: b.backing, start: b.start, len: b.len, mutable: true } };
    }
    case "slice":
    case "slice_mut": {
      const a0 = argVals[0];
      const a1 = argVals[1];
      if (a0 === undefined || a0.kind !== "int" || a1 === undefined || a1.kind !== "int") {
        return sess.err("type_mismatch", `\`${methodName}\` 需要整型起止下标`, span, frame.inConstFnOrBlock);
      }
      const b = ensureBacking();
      if (b.kind === "err") return { kind: "err", err: b.err };
      if (b.kind === "none") return sess.err("unsupported_expr", "无法创建子切片视图", span, frame.inConstFnOrBlock);
      const wantMut = methodName === "slice_mut";
      if (wantMut && !b.mutable) return sess.err("unsupported_expr", "只读切片不能调用 `slice_mut`", span, frame.inConstFnOrBlock);
      if (a0.v < 0n || a1.v < a0.v || a1.v > BigInt(b.len)) {
        return sess.err("index_out_of_bounds", `编译期切片范围 [${a0.v}, ${a1.v}) 越界（长度 ${b.len}）`, span, frame.inConstFnOrBlock);
      }
      const s = Number(a0.v);
      const e = Number(a1.v);
      return { kind: "normal", val: { kind: "slice_ref", backing: b.backing, start: b.start + s, len: e - s, mutable: wantMut } };
    }
    case "split_at_mut": {
      const a0 = argVals[0];
      if (a0 === undefined || a0.kind !== "int") {
        return sess.err("type_mismatch", "`split_at_mut` 需要整型切分下标", span, frame.inConstFnOrBlock);
      }
      const b = ensureBacking();
      if (b.kind === "err") return { kind: "err", err: b.err };
      if (b.kind === "none" || !b.mutable) return sess.err("unsupported_expr", "`split_at_mut` 需要可变切片", span, frame.inConstFnOrBlock);
      if (a0.v < 0n || a0.v > BigInt(b.len)) {
        return sess.err("index_out_of_bounds", `编译期 \`split_at_mut\` 切分点 ${a0.v} 越界（长度 ${b.len}）`, span, frame.inConstFnOrBlock);
      }
      const mid = Number(a0.v);
      return {
        kind: "normal",
        val: {
          kind: "tuple",
          items: [
            { kind: "slice_ref", backing: b.backing, start: b.start, len: mid, mutable: true },
            { kind: "slice_ref", backing: b.backing, start: b.start + mid, len: b.len - mid, mutable: true },
          ],
        },
      };
    }
    case "swap": {
      const a0 = argVals[0];
      const a1 = argVals[1];
      if (a0 === undefined || a0.kind !== "int" || a1 === undefined || a1.kind !== "int") {
        return sess.err("type_mismatch", "`swap` 需要两个整型下标", span, frame.inConstFnOrBlock);
      }
      const b = ensureBacking();
      if (b.kind === "err") return { kind: "err", err: b.err };
      if (b.kind === "none" || !b.mutable) return sess.err("unsupported_expr", "`swap` 需要可变数组或可变切片", span, frame.inConstFnOrBlock);
      if (a0.v < 0n || a0.v >= BigInt(b.len) || a1.v < 0n || a1.v >= BigInt(b.len)) {
        return sess.err("index_out_of_bounds", `编译期 \`swap(${a0.v}, ${a1.v})\` 越界（长度 ${b.len}）`, span, frame.inConstFnOrBlock);
      }
      const i = b.start + Number(a0.v);
      const j = b.start + Number(a1.v);
      const tmp = b.backing.items[i]!;
      b.backing.items[i] = b.backing.items[j]!;
      b.backing.items[j] = tmp;
      return { kind: "normal", val: { kind: "void" } };
    }
    default:
      return null;
  }
}

function evalConstDeclRt(
  sess: ConstEvalSession,
  resDecl: ResolvedConstDecl,
  span: SourceSpan,
  frame: EvalFrame,
): FlowSignal {
  if (sess.env.constCache?.has(resDecl.cycleKey)) {
    return { kind: "normal", val: unfreezeConstVal(sess.env.constCache.get(resDecl.cycleKey)!) };
  }
  if (sess.visitingConsts.has(resDecl.cycleKey)) {
    return sess.err(
      "cycle",
      `编译期常量 \`const ${resDecl.decl.name}\` 的初始化依赖图存在循环引用`,
      span,
      frame.inConstFnOrBlock,
      { key: resDecl.cycleKey, declSpan: resDecl.decl.span },
    );
  }
  sess.visitingConsts.add(resDecl.cycleKey);
  try {
    const declFrame: EvalFrame = {
      scopes: [],
      typeSubst: new Map(),
      retType: resDecl.decl.type,
      inConstFnOrBlock: frame.inConstFnOrBlock,
    };
    const r = evalExprRt(sess, resDecl.decl.value, resDecl.decl.type, declFrame);
    if (r.kind !== "normal") return r;
    const coerced = coerceToExpected(sess, r.val, resDecl.decl.type, resDecl.decl.span, declFrame);
    if (coerced.kind !== "normal") return coerced;
    if (sess.env.constCache !== undefined) {
      const frozen = freezeToConstVal(coerced.val, resDecl.decl.span, frame.inConstFnOrBlock);
      if (frozen.kind === "ok" && frozen.val.kind !== "abstract") {
        sess.env.constCache.set(resDecl.cycleKey, frozen.val);
      }
    }
    return coerced;
  } finally {
    sess.visitingConsts.delete(resDecl.cycleKey);
  }
}

function inferCallTypeSubst(
  fnDecl: FnDecl,
  callExpr: CallExpr | null,
  argVals: readonly RtVal[],
  expectedRet: TypeExpr | null,
  callerFrame: EvalFrame,
  env: ConstEvalEnv,
  implTypeParams?: readonly TypeParam[],
  recvTyHint?: TypeExpr | null,
): Map<string, TypeExpr> {
  const subst = new Map<string, TypeExpr>();
  // 0. 绑定外层泛型 impl<T> 的类型实参与 Self（优先复用 inst.call.implArgs / recvTy）
  const effRecvTy = callExpr?.inst?.call?.recvTy ?? recvTyHint ?? null;
  if (effRecvTy !== null) {
    const resolvedRecv = resolveType(effRecvTy, env, callerFrame.typeSubst) ?? effRecvTy;
    subst.set("Self", resolvedRecv);
  }
  if (implTypeParams !== undefined && implTypeParams.length > 0) {
    const implArgs = callExpr?.inst?.call?.implArgs;
    if (implArgs !== undefined && implArgs.length > 0) {
      for (let i = 0; i < implTypeParams.length && i < implArgs.length; i++) {
        const tp = implTypeParams[i]!;
        const ta = implArgs[i]!;
        subst.set(tp.name, resolveType(ta, env, callerFrame.typeSubst) ?? ta);
      }
    } else if (effRecvTy !== null && effRecvTy.kind === "TypeName") {
      const segA = effRecvTy.segArgs[effRecvTy.segArgs.length - 1] ?? [];
      for (let i = 0; i < implTypeParams.length && i < segA.length; i++) {
        const tp = implTypeParams[i]!;
        const ta = segA[i]!;
        subst.set(tp.name, resolveType(ta, env, callerFrame.typeSubst) ?? ta);
      }
    }
  }
  // 1. 优先复用 decl_check 写入的 inst.call.dictArgs
  if (callExpr?.inst?.call?.dictArgs !== undefined) {
    const dArgs = callExpr.inst.call.dictArgs;
    for (let i = 0; i < fnDecl.typeParams.length && i < dArgs.length; i++) {
      const tp = fnDecl.typeParams[i]!;
      const ta = dArgs[i]!;
      const resolved = resolveType(ta, env, callerFrame.typeSubst) ?? ta;
      subst.set(tp.name, resolved);
    }
  }
  // 2. 显式 typeArgs（f<u32>(x)）
  if (callExpr?.typeArgs !== undefined && callExpr.typeArgs.length > 0) {
    for (let i = 0; i < fnDecl.typeParams.length && i < callExpr.typeArgs.length; i++) {
      const tp = fnDecl.typeParams[i]!;
      const ta = callExpr.typeArgs[i]!;
      const resolved = resolveType(ta, env, callerFrame.typeSubst) ?? ta;
      subst.set(tp.name, resolved);
    }
  }
  const allTps = implTypeParams !== undefined && implTypeParams.length > 0 ? [...implTypeParams, ...fnDecl.typeParams] : fnDecl.typeParams;
  // 3. 按实参值推导未定泛型参数（如 ilog2(64u32) -> T = u32）
  const nonSelfParams = fnDecl.params.filter((p) => !p.isSelf);
  const matchParamType = (pat: TypeExpr | null, val: RtVal, span: SourceSpan): void => {
    if (pat === null) return;
    if (pat.kind === "TypeName" && pat.path.length === 1 && (pat.segArgs[0]?.length ?? 0) === 0) {
      const pName = pat.path[0]!;
      if (allTps.some((tp) => tp.name === pName) && !subst.has(pName)) {
        const inferred = typeExprOfRtVal(val, span);
        if (inferred !== null) subst.set(pName, inferred);
      }
    }
  };
  for (let i = 0; i < nonSelfParams.length && i < argVals.length; i++) {
    matchParamType(nonSelfParams[i]!.type, argVals[i]!, nonSelfParams[i]!.span);
  }
  // 4. 继承外层非冲突类型替换（例如泛型 impl<T> 方法体中的 T）
  for (const [k, v] of callerFrame.typeSubst) {
    if (!subst.has(k)) subst.set(k, v);
  }
  // 5. 若返回类型为裸泛型形参且仍未绑定，使用 expectedRet 补全
  if (expectedRet !== null && fnDecl.ret !== null && fnDecl.ret.type.kind === "TypeName" && fnDecl.ret.type.path.length === 1) {
    const rn = fnDecl.ret.type.path[0]!;
    if (allTps.some((tp) => tp.name === rn) && !subst.has(rn)) {
      subst.set(rn, resolveType(expectedRet, env, callerFrame.typeSubst) ?? expectedRet);
    }
  }
  return subst;
}

function invokeConstFn(
  sess: ConstEvalSession,
  fnDecl: FnDecl,
  selfCell: Cell | null,
  argCellsOrVals: readonly ({ readonly cell: Cell } | { readonly val: RtVal })[],
  callExpr: CallExpr | null,
  expectedRet: TypeExpr | null,
  callSpan: SourceSpan,
  callerFrame: EvalFrame,
  implTypeParams?: readonly TypeParam[],
  recvTyHint?: TypeExpr | null,
): FlowSignal {
  if (fnDecl.isConst !== true) {
    return sess.err(
      "not_const_fn",
      `函数 \`${fnDecl.name}\` 未声明为 \`const fn\`，不允许在编译期调用（R19 §3.2）`,
      callSpan,
      callerFrame.inConstFnOrBlock,
    );
  }
  if (fnDecl.body === null) {
    return sess.err(
      "bodyless_const_fn",
      `外部 \`const fn ${fnDecl.name}\` 无可见函数体，无法在编译期求值（R19 §3.2）`,
      callSpan,
      true,
    );
  }
  if (sess.callDepth >= MAX_CONST_CALL_DEPTH) {
    return sess.err(
      "depth_limit",
      `编译期 \`const fn\` 调用递归深度超过上限（${MAX_CONST_CALL_DEPTH} 层）`,
      callSpan,
      true,
    );
  }

  const rawArgVals = argCellsOrVals.map((a) => ("cell" in a ? a.cell.val : a.val));
  const typeSubst = inferCallTypeSubst(fnDecl, callExpr, rawArgVals, expectedRet, callerFrame, sess.env, implTypeParams, recvTyHint);
  const paramScope: Scope = new Map();
  const calleeFrame: EvalFrame = {
    scopes: [paramScope],
    typeSubst,
    retType: fnDecl.ret?.type ?? null,
    inConstFnOrBlock: true,
    fnName: fnDecl.name,
  };

  let argIdx = 0;
  for (const p of fnDecl.params) {
    if (p.isSelf) {
      if (selfCell === null) {
        return sess.err("type_mismatch", `调用方法 \`${fnDecl.name}\` 缺少 self 接收者`, callSpan, true);
      }
      paramScope.set("self", p.mode === "mut" ? selfCell : { val: cloneRtVal(selfCell.val) });
      continue;
    }
    const provided = argCellsOrVals[argIdx++];
    if (provided !== undefined) {
      if (p.mode === "mut" && "cell" in provided) {
        paramScope.set(p.name, provided.cell);
      } else {
        const rawV = "cell" in provided ? provided.cell.val : provided.val;
        const coerced = coerceToExpected(sess, cloneRtVal(rawV), p.type, callSpan, calleeFrame);
        if (coerced.kind !== "normal") return coerced;
        paramScope.set(p.name, { val: coerced.val });
      }
    } else if (p.default !== null) {
      const dv = evalExprRt(sess, p.default, p.type, calleeFrame);
      if (dv.kind !== "normal") return dv;
      const coerced = coerceToExpected(sess, dv.val, p.type, p.default.span, calleeFrame);
      if (coerced.kind !== "normal") return coerced;
      paramScope.set(p.name, { val: coerced.val });
    } else {
      return sess.err("type_mismatch", `调用 \`${fnDecl.name}\` 缺少实参 \`${p.name}\``, callSpan, true);
    }
  }

  sess.callDepth += 1;
  try {
    // 校验 requires 前置契约
    for (const c of fnDecl.contracts) {
      if (c.kind === "RequiresClause") {
        const rv = evalExprRt(sess, c.expr, null, calleeFrame);
        if (rv.kind !== "normal") return rv;
        if (rv.val.kind !== "bool" || !rv.val.v) {
          return sess.err(
            "contract_violation",
            `编译期调用 \`${fnDecl.name}\` 违背前置契约 \`requires\``,
            callSpan,
            true,
          );
        }
      }
    }

    const bodyRes = evalBlockRt(sess, fnDecl.body, fnDecl.ret?.type ?? null, calleeFrame);
    let retVal: RtVal;
    if (bodyRes.kind === "return") {
      retVal = bodyRes.val;
    } else if (bodyRes.kind === "normal") {
      retVal = bodyRes.val;
    } else if (bodyRes.kind === "err") {
      return bodyRes;
    } else {
      return sess.err("unsupported_expr", `\`${fnDecl.name}\` 函数体出现未捕获的控制流跳转`, callSpan, true);
    }

    const coercedRet = coerceToExpected(sess, retVal, fnDecl.ret?.type ?? null, callSpan, calleeFrame);
    if (coercedRet.kind !== "normal") return coercedRet;

    // 校验 ensures 后置契约
    for (const c of fnDecl.contracts) {
      if (c.kind === "EnsuresClause") {
        const ensScope: Scope = new Map([["$result", { val: cloneRtVal(coercedRet.val) }]]);
        calleeFrame.scopes.push(ensScope);
        try {
          const ev = evalExprRt(sess, c.expr, null, calleeFrame);
          if (ev.kind !== "normal") return ev;
          if (ev.val.kind !== "bool" || !ev.val.v) {
            return sess.err(
              "contract_violation",
              `编译期调用 \`${fnDecl.name}\` 违背后置契约 \`ensures\``,
              callSpan,
              true,
            );
          }
        } finally {
          calleeFrame.scopes.pop();
        }
      }
    }

    return coercedRet;
  } finally {
    sess.callDepth -= 1;
  }
}

// ---------------------------------------------------------------------------
// 语句与块求值
// ---------------------------------------------------------------------------

function evalBlockRt(
  sess: ConstEvalSession,
  block: Block,
  expected: TypeExpr | null,
  frame: EvalFrame,
): FlowSignal {
  const scope: Scope = new Map();
  frame.scopes.push(scope);
  try {
    for (const st of block.stmts) {
      const r = evalStmtRt(sess, st, frame);
      if (r.kind !== "normal") return r;
    }
    if (block.tail !== null) {
      return evalExprRt(sess, block.tail, expected, frame);
    }
    return { kind: "normal", val: { kind: "void" } };
  } finally {
    frame.scopes.pop();
  }
}

function evalCompoundOp(
  sess: ConstEvalSession,
  op: string,
  cur: RtVal,
  rhs: RtVal,
  span: SourceSpan,
  frame: EvalFrame,
): FlowSignal {
  const binOp = op.slice(0, -1); // "+=" -> "+"
  return evalBinaryValues(sess, binOp, cur, rhs, null, span, frame);
}

type SlotLookup =
  | { readonly kind: "ok"; readonly cell: Cell }
  | { readonly kind: "none" }
  | { readonly kind: "err"; readonly err: ConstEvalErr };

/** 沿结构体字段或元组分量 `.pN` 步进到父对象直接支撑的可写槽位 `Cell` */
function stepSlotField(
  sess: ConstEvalSession,
  parentCell: Cell,
  fieldName: string,
  span: SourceSpan,
  inside: boolean,
  strictErr: boolean,
): SlotLookup {
  const cur = parentCell.val;
  if (cur.kind === "struct" && fieldName in cur.fields) {
    return {
      kind: "ok",
      cell: {
        get val(): RtVal { return cur.fields[fieldName]!; },
        set val(nv: RtVal) { cur.fields[fieldName] = nv; },
      },
    };
  }
  if (cur.kind === "tuple") {
    const tIdx = parseTupleFieldIndex(fieldName);
    if (tIdx !== null && tIdx >= 0 && tIdx < cur.items.length) {
      return {
        kind: "ok",
        cell: {
          get val(): RtVal { return cur.items[tIdx]!; },
          set val(nv: RtVal) { cur.items[tIdx] = nv; },
        },
      };
    }
  }
  if (!strictErr) return { kind: "none" };
  return {
    kind: "err",
    err: {
      kind: "err",
      errKind: "unresolved_field",
      span,
      message: `编译期无法沿字段 \`.${fieldName}\` 写入`,
      isInsideConstFnOrBlock: inside,
    },
  };
}

/** 沿数组或可变切片下标步进到直接支撑的可写槽位 `Cell`；遇到 `arr_fill` 时立刻物化并写回 `parentCell.val` */
function stepSlotIndex(
  sess: ConstEvalSession,
  parentCell: Cell,
  idxExpr: Expr,
  span: SourceSpan,
  frame: EvalFrame,
  requireMutable: boolean,
): SlotLookup {
  const idxSig = evalExprRt(sess, idxExpr, null, frame);
  if (idxSig.kind === "err") return { kind: "err", err: idxSig.err };
  if (idxSig.kind !== "normal") return { kind: "none" };
  if (idxSig.val.kind !== "int") {
    return {
      kind: "err",
      err: {
        kind: "err",
        errKind: "type_mismatch",
        span,
        message: "数组/切片下标必须为整型",
        isInsideConstFnOrBlock: frame.inConstFnOrBlock,
      },
    };
  }
  const idxBig = idxSig.val.v;
  const idx = Number(idxBig);
  const cur0 = parentCell.val;
  if (cur0.kind === "arr_fill") {
    const mat = materializeArr(sess, parentCell, span, frame.inConstFnOrBlock);
    if (mat.kind === "err") return mat;
  }
  const cur = parentCell.val;
  if (cur.kind === "arr") {
    if (idxBig < 0n || idx >= cur.items.length) {
      return {
        kind: "err",
        err: {
          kind: "err",
          errKind: "index_out_of_bounds",
          span,
          message: `编译期数组写入越界：下标 ${idxBig}，长度 ${cur.items.length}`,
          isInsideConstFnOrBlock: frame.inConstFnOrBlock,
        },
      };
    }
    return {
      kind: "ok",
      cell: {
        get val(): RtVal { return cur.items[idx]!; },
        set val(nv: RtVal) { cur.items[idx] = nv; },
      },
    };
  }
  if (cur.kind === "slice_ref") {
    if (!cur.mutable) {
      if (!requireMutable) return { kind: "none" };
      return {
        kind: "err",
        err: {
          kind: "err",
          errKind: "unsupported_expr",
          span,
          message: "不可变切片禁止写入",
          isInsideConstFnOrBlock: frame.inConstFnOrBlock,
        },
      };
    }
    if (idxBig < 0n || idx >= cur.len) {
      return {
        kind: "err",
        err: {
          kind: "err",
          errKind: "index_out_of_bounds",
          span,
          message: `编译期切片写入越界：下标 ${idxBig}，长度 ${cur.len}`,
          isInsideConstFnOrBlock: frame.inConstFnOrBlock,
        },
      };
    }
    const targetIdx = cur.start + idx;
    return {
      kind: "ok",
      cell: {
        get val(): RtVal { return cur.backing.items[targetIdx]!; },
        set val(nv: RtVal) { cur.backing.items[targetIdx] = nv; },
      },
    };
  }
  if (!requireMutable) return { kind: "none" };
  return {
    kind: "err",
    err: {
      kind: "err",
      errKind: "type_mismatch",
      span,
      message: "目标不支持下标写入",
      isInsideConstFnOrBlock: frame.inConstFnOrBlock,
    },
  };
}

function evalLValueCell(
  sess: ConstEvalSession,
  expr: Expr,
  frame: EvalFrame,
  requireMutable = false,
): SlotLookup {
  if (expr.kind === "IdentExpr") {
    const c = lookupLocal(frame, expr.name);
    return c !== null ? { kind: "ok", cell: c } : { kind: "none" };
  }
  if (expr.kind === "SelfExpr") {
    const c = lookupLocal(frame, "self");
    return c !== null ? { kind: "ok", cell: c } : { kind: "none" };
  }
  if (expr.kind === "FieldExpr") {
    const p = evalLValueCell(sess, expr.target, frame, requireMutable);
    if (p.kind !== "ok") return p;
    return stepSlotField(sess, p.cell, expr.name, expr.span, frame.inConstFnOrBlock, requireMutable);
  }
  if (expr.kind === "IndexExpr") {
    const p = evalLValueCell(sess, expr.target, frame, requireMutable);
    if (p.kind !== "ok") return p;
    return stepSlotIndex(sess, p.cell, expr.index, expr.span, frame, requireMutable);
  }
  return { kind: "none" };
}

function evalStmtRt(sess: ConstEvalSession, stmt0: Stmt, frame: EvalFrame): FlowSignal {
  let stmt = stmt0;
  while (stmt.kind === "AnnotatedStmt") stmt = stmt.stmt;
  const tickErr = sess.tick(stmt.span, frame.inConstFnOrBlock);
  if (tickErr !== null) return { kind: "err", err: tickErr };

  switch (stmt.kind) {
    case "ValStmt": {
      const v = evalExprRt(sess, stmt.value, stmt.typeAnn, frame);
      if (v.kind !== "normal") return v;
      const coerced = coerceToExpected(sess, v.val, stmt.typeAnn, stmt.span, frame);
      if (coerced.kind !== "normal") return coerced;
      const bindings = new Map<string, RtVal>();
      if (!matchPattern(stmt.pattern, coerced.val, bindings)) {
        return sess.err("type_mismatch", "编译期 `val` 解构模式匹配失败", stmt.span, frame.inConstFnOrBlock);
      }
      const curScope = frame.scopes[frame.scopes.length - 1]!;
      for (const [k, bv] of bindings) curScope.set(k, { val: bv });
      return { kind: "normal", val: { kind: "void" } };
    }
    case "VarStmt": {
      const v = evalExprRt(sess, stmt.value, stmt.typeAnn, frame);
      if (v.kind !== "normal") return v;
      const coerced = coerceToExpected(sess, v.val, stmt.typeAnn, stmt.span, frame);
      if (coerced.kind !== "normal") return coerced;
      const curScope = frame.scopes[frame.scopes.length - 1]!;
      curScope.set(stmt.name, { val: cloneRtVal(coerced.val) });
      return { kind: "normal", val: { kind: "void" } };
    }
    case "AssignStmt": {
      const baseCell = lookupLocal(frame, stmt.target.base);
      if (baseCell === null) {
        return sess.err("unresolved_ident", `编译期赋值目标 \`${stmt.target.base}\` 未绑定或非局部变量`, stmt.span, frame.inConstFnOrBlock);
      }
      const rhsSig = evalExprRt(sess, stmt.value, null, frame);
      if (rhsSig.kind !== "normal") return rhsSig;
      const rhsVal = rhsSig.val;

      // 统一左值槽位导航：任意深度步进均返回直接锚定父槽位的 Cell，遇 arr_fill 自动物化并写回父槽位
      let slot: Cell = baseCell;
      for (const seg of stmt.target.path) {
        if (seg.kind === "field") {
          const stepped = stepSlotField(sess, slot, seg.name, seg.span, frame.inConstFnOrBlock, true);
          if (stepped.kind === "err") return { kind: "err", err: stepped.err };
          if (stepped.kind !== "ok") {
            return sess.err("unresolved_field", `编译期无法写入字段 \`.${seg.name}\``, seg.span, frame.inConstFnOrBlock);
          }
          slot = stepped.cell;
        } else if (seg.kind === "index") {
          const stepped = stepSlotIndex(sess, slot, seg.index, seg.span, frame, true);
          if (stepped.kind === "err") return { kind: "err", err: stepped.err };
          if (stepped.kind !== "ok") {
            return sess.err("unsupported_expr", "编译期不支持该赋值目标", seg.span, frame.inConstFnOrBlock);
          }
          slot = stepped.cell;
        } else {
          return sess.err("unsupported_expr", "编译期不支持该左值段写入", seg.span, frame.inConstFnOrBlock);
        }
      }

      const prev = slot.val;
      if (stmt.op === "=") {
        if (prev.kind === "int" && prev.ty !== null && rhsVal.kind === "int" && rhsVal.ty === null) {
          const fitted = fitConstIntVal(rhsVal.v, prev.ty, stmt.span, sess.env.targetPtrBytes);
          if (fitted.kind === "err") {
            return sess.err(fitted.errKind, formatIntErr(fitted), fitted.span, frame.inConstFnOrBlock, fitted.detail);
          }
          slot.val = fitted;
        } else if (prev.kind === "float" && prev.ty !== null && (rhsVal.kind === "float" || rhsVal.kind === "int")) {
          const n = rhsVal.kind === "float" ? rhsVal.v : Number(rhsVal.v);
          slot.val = makeConstFloat(n, prev.ty);
        } else {
          slot.val = cloneRtVal(rhsVal);
        }
      } else {
        const next = evalCompoundOp(sess, stmt.op, prev, rhsVal, stmt.span, frame);
        if (next.kind !== "normal") return next;
        slot.val = next.val;
      }
      return { kind: "normal", val: { kind: "void" } };
    }
    case "ReturnStmt": {
      if (stmt.value === null) {
        return { kind: "return", val: { kind: "void" }, span: stmt.span };
      }
      const v = evalExprRt(sess, stmt.value, frame.retType, frame);
      if (v.kind !== "normal") return v;
      return { kind: "return", val: v.val, span: stmt.span };
    }
    case "BreakStmt":
      return { kind: "break", label: stmt.label, span: stmt.span };
    case "ContinueStmt":
      return { kind: "continue", label: stmt.label, span: stmt.span };
    case "GuardStmt": {
      const bindings = new Map<string, RtVal>();
      const cv = evalCondWithBindings(sess, stmt.cond, frame, bindings);
      if (cv.kind !== "normal") return cv;
      if (cv.val.kind !== "bool") {
        return sess.err("type_mismatch", "`guard` 条件必须为 `bool`", stmt.cond.span, frame.inConstFnOrBlock);
      }
      if (cv.val.v) {
        const curScope = frame.scopes[frame.scopes.length - 1]!;
        for (const [k, bv] of bindings) curScope.set(k, { val: bv });
        return { kind: "normal", val: { kind: "void" } };
      }
      const elseRes = evalBlockRt(sess, stmt.elseBlock, null, frame);
      if (elseRes.kind === "normal") {
        return sess.err("unsupported_expr", "`guard ... else` 块必须提前退出", stmt.elseBlock.span, frame.inConstFnOrBlock);
      }
      return elseRes;
    }
    case "WhileStmt": {
      for (;;) {
        const tick = sess.tick(stmt.span, frame.inConstFnOrBlock);
        if (tick !== null) return { kind: "err", err: tick };
        const bindings = new Map<string, RtVal>();
        const cv = evalCondWithBindings(sess, stmt.cond, frame, bindings);
        if (cv.kind !== "normal") return cv;
        if (cv.val.kind !== "bool") {
          return sess.err("type_mismatch", "`while` 条件必须为 `bool`", stmt.cond.span, frame.inConstFnOrBlock);
        }
        if (!cv.val.v) break;
        const bindScope: Scope = new Map();
        for (const [k, bv] of bindings) bindScope.set(k, { val: bv });
        frame.scopes.push(bindScope);
        let bodySig: FlowSignal;
        try {
          bodySig = evalBlockRt(sess, stmt.body, null, frame);
        } finally {
          frame.scopes.pop();
        }
        if (bodySig.kind === "err" || bodySig.kind === "return") return bodySig;
        if (bodySig.kind === "break") {
          if (bodySig.label === null || bodySig.label === stmt.label) break;
          return bodySig;
        }
        if (bodySig.kind === "continue") {
          if (bodySig.label === null || bodySig.label === stmt.label) continue;
          return bodySig;
        }
      }
      return { kind: "normal", val: { kind: "void" } };
    }
    case "ForStmt": {
      const iterSig = evalExprRt(sess, stmt.iter, null, frame);
      if (iterSig.kind !== "normal") return iterSig;
      const iterVal = iterSig.val;

      const runIterBody = (idx: bigint, elem: RtVal): FlowSignal => {
        const tick = sess.tick(stmt.span, frame.inConstFnOrBlock);
        if (tick !== null) return { kind: "err", err: tick };
        const loopScope: Scope = new Map();
        if (stmt.itemPattern !== null) {
          const b = new Map<string, RtVal>();
          if (!matchPattern(stmt.itemPattern, elem, b)) {
            return sess.err("type_mismatch", "`for` 循环元组模式解构失败", stmt.span, frame.inConstFnOrBlock);
          }
          for (const [k, bv] of b) loopScope.set(k, { val: bv });
        } else if (stmt.second !== null && stmt.item !== null) {
          loopScope.set(stmt.item, { val: { kind: "int", v: idx, ty: "isize" } });
          loopScope.set(stmt.second, { val: cloneRtVal(elem) });
        } else if (stmt.item !== null) {
          loopScope.set(stmt.item, { val: cloneRtVal(elem) });
        }
        frame.scopes.push(loopScope);
        try {
          return evalBlockRt(sess, stmt.body, null, frame);
        } finally {
          frame.scopes.pop();
        }
      };

      if (iterVal.kind === "struct" && (iterVal.typeKey === "Range" || iterVal.typeKey === "RangeInclusive")) {
        const sv = iterVal.fields.start;
        const ev = iterVal.fields.end;
        if (sv === undefined || ev === undefined || sv.kind !== "int" || ev.kind !== "int") {
          return sess.err("type_mismatch", "区间迭代端点必须为整型", stmt.iter.span, frame.inConstFnOrBlock);
        }
        const inclusive = iterVal.typeKey === "RangeInclusive";
        const ty = sv.ty ?? ev.ty ?? "i64";
        let idx = 0n;
        for (let cur = sv.v; inclusive ? cur <= ev.v : cur < ev.v; cur += 1n, idx += 1n) {
          const r = runIterBody(idx, { kind: "int", v: cur, ty });
          if (r.kind === "err" || r.kind === "return") return r;
          if (r.kind === "break") {
            if (r.label === null || r.label === stmt.label) break;
            return r;
          }
          if (r.kind === "continue") {
            if (r.label === null || r.label === stmt.label) continue;
            return r;
          }
        }
        return { kind: "normal", val: { kind: "void" } };
      }

      if (iterVal.kind === "arr" || iterVal.kind === "arr_fill" || iterVal.kind === "slice_ref") {
        const len = iterVal.kind === "arr" ? iterVal.items.length : iterVal.len;
        for (let i = 0; i < len; i++) {
          const elem = iterVal.kind === "arr"
            ? iterVal.items[i]!
            : iterVal.kind === "arr_fill"
              ? iterVal.elem
              : iterVal.backing.items[iterVal.start + i]!;
          const r = runIterBody(BigInt(i), elem);
          if (r.kind === "err" || r.kind === "return") return r;
          if (r.kind === "break") {
            if (r.label === null || r.label === stmt.label) break;
            return r;
          }
          if (r.kind === "continue") {
            if (r.label === null || r.label === stmt.label) continue;
            return r;
          }
        }
        return { kind: "normal", val: { kind: "void" } };
      }

      return sess.err("unsupported_expr", "编译期 `for` 仅支持区间、定长数组与切片迭代", stmt.iter.span, frame.inConstFnOrBlock);
    }
    case "ExprStmt":
      return evalExprRt(sess, stmt.expr, null, frame);
    default:
      return sess.err("unsupported_expr", `编译期求值不允许语句 \`${stmt.kind}\``, stmt.span, frame.inConstFnOrBlock);
  }
}

// ---------------------------------------------------------------------------
// 二元算符求值
// ---------------------------------------------------------------------------

function evalBinaryValues(
  sess: ConstEvalSession,
  op: string,
  lv: RtVal,
  rv: RtVal,
  expScalar: string | null,
  span: SourceSpan,
  frame: EvalFrame,
): FlowSignal {
  if (lv.kind === "abstract" || rv.kind === "abstract") {
    const isCmp = op === "==" || op === "!=" || op === "<" || op === "<=" || op === ">" || op === ">=";
    return {
      kind: "normal",
      val: { kind: "abstract", ty: isCmp ? "bool" : (lv.kind === "abstract" ? lv.ty : rv.kind === "abstract" ? rv.ty : expScalar) },
    };
  }
  if (op === ".." || op === "..=") {
    if (lv.kind !== "int" || rv.kind !== "int") {
      return sess.err("type_mismatch", "区间端点必须为整型", span, frame.inConstFnOrBlock);
    }
    const ty = lv.ty ?? rv.ty ?? expScalar ?? "i64";
    return {
      kind: "normal",
      val: {
        kind: "struct",
        typeKey: op === ".." ? "Range" : "RangeInclusive",
        fields: {
          start: { kind: "int", v: lv.v, ty },
          end: { kind: "int", v: rv.v, ty },
        },
      },
    };
  }
  if (lv.kind === "bool" && rv.kind === "bool") {
    if (op === "&&" || op === "&") return { kind: "normal", val: { kind: "bool", v: lv.v && rv.v } };
    if (op === "||" || op === "|") return { kind: "normal", val: { kind: "bool", v: lv.v || rv.v } };
    if (op === "^") return { kind: "normal", val: { kind: "bool", v: lv.v !== rv.v } };
    if (op === "==") return { kind: "normal", val: { kind: "bool", v: lv.v === rv.v } };
    if (op === "!=") return { kind: "normal", val: { kind: "bool", v: lv.v !== rv.v } };
  }
  if (lv.kind === "int" && rv.kind === "int") {
    switch (op) {
      case "+":
      case "-":
      case "*":
      case "/":
      case "%":
      case "&":
      case "|":
      case "^":
      case "<<":
      case ">>": {
        const expIntTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : null;
        const r = evalConstIntBinary(op, lv, rv, expIntTy, span, sess.env.targetPtrBytes);
        if (r.kind === "err") {
          return sess.err(r.errKind, formatIntErr(r), r.span, frame.inConstFnOrBlock, r.detail);
        }
        return { kind: "normal", val: r };
      }
      case "==": return { kind: "normal", val: { kind: "bool", v: lv.v === rv.v } };
      case "!=": return { kind: "normal", val: { kind: "bool", v: lv.v !== rv.v } };
      case "<": return { kind: "normal", val: { kind: "bool", v: lv.v < rv.v } };
      case "<=": return { kind: "normal", val: { kind: "bool", v: lv.v <= rv.v } };
      case ">": return { kind: "normal", val: { kind: "bool", v: lv.v > rv.v } };
      case ">=": return { kind: "normal", val: { kind: "bool", v: lv.v >= rv.v } };
    }
  }
  if ((lv.kind === "float" || lv.kind === "int") && (rv.kind === "float" || rv.kind === "int")) {
    const fTy: "f32" | "f64" | null =
      (lv.kind === "float" ? lv.ty : null) ??
      (rv.kind === "float" ? rv.ty : null) ??
      (expScalar === "f32" || expScalar === "f64" ? expScalar : null);
    const x = fTy === "f32" ? Math.fround(lv.kind === "float" ? lv.v : Number(lv.v)) : (lv.kind === "float" ? lv.v : Number(lv.v));
    const y = fTy === "f32" ? Math.fround(rv.kind === "float" ? rv.v : Number(rv.v)) : (rv.kind === "float" ? rv.v : Number(rv.v));
    switch (op) {
      case "+": return { kind: "normal", val: makeConstFloat(x + y, fTy) };
      case "-": return { kind: "normal", val: makeConstFloat(x - y, fTy) };
      case "*": return { kind: "normal", val: makeConstFloat(x * y, fTy) };
      case "/": return { kind: "normal", val: makeConstFloat(x / y, fTy) };
      case "%": return { kind: "normal", val: makeConstFloat(x % y, fTy) };
      case "==": return { kind: "normal", val: { kind: "bool", v: x === y } };
      case "!=": return { kind: "normal", val: { kind: "bool", v: x !== y } };
      case "<": return { kind: "normal", val: { kind: "bool", v: x < y } };
      case "<=": return { kind: "normal", val: { kind: "bool", v: x <= y } };
      case ">": return { kind: "normal", val: { kind: "bool", v: x > y } };
      case ">=": return { kind: "normal", val: { kind: "bool", v: x >= y } };
    }
  }
  if (lv.kind === "char" && rv.kind === "char") {
    const a = lv.v.codePointAt(0) ?? 0;
    const b = rv.v.codePointAt(0) ?? 0;
    if (op === "==") return { kind: "normal", val: { kind: "bool", v: a === b } };
    if (op === "!=") return { kind: "normal", val: { kind: "bool", v: a !== b } };
    if (op === "<") return { kind: "normal", val: { kind: "bool", v: a < b } };
    if (op === "<=") return { kind: "normal", val: { kind: "bool", v: a <= b } };
    if (op === ">") return { kind: "normal", val: { kind: "bool", v: a > b } };
    if (op === ">=") return { kind: "normal", val: { kind: "bool", v: a >= b } };
  }
  if (lv.kind === "str" && rv.kind === "str") {
    if (op === "==") return { kind: "normal", val: { kind: "bool", v: lv.v === rv.v } };
    if (op === "!=") return { kind: "normal", val: { kind: "bool", v: lv.v !== rv.v } };
  }
  if (op === "==" || op === "!=") {
    // R02 §6：任一侧为 null 时是可空标签判空，不经过 Eq.eq 分派
    if (lv.kind === "null" || rv.kind === "null") {
      const isEq = lv.kind === rv.kind;
      return { kind: "normal", val: { kind: "bool", v: op === "==" ? isEq : !isEq } };
    }
    // R19 §3.1：带自定义 impl Eq / @operator("==") 的类型及其复合值不得以结构比较替代，一律失败关闭
    if (rtValContainsExplicitEq(sess, lv) || rtValContainsExplicitEq(sess, rv)) {
      return sess.err(
        "unsupported_op",
        `编译期求值禁止对带自定义 \`impl Eq\` 或 \`@operator("==")\` 的类型执行 \`${op}\`（当前切片不支持 \`const trait\`，R19 §3.1）`,
        span,
        frame.inConstFnOrBlock,
        { op },
      );
    }
    const eq = rtValEquals(lv, rv);
    if (eq !== null) return { kind: "normal", val: { kind: "bool", v: op === "==" ? eq : !eq } };
  }
  return sess.err("unsupported_op", `二元运算 \`${op}\` 不支持该编译期常量操作数`, span, frame.inConstFnOrBlock, { op });
}

// ---------------------------------------------------------------------------
// 表达式求值核心
// ---------------------------------------------------------------------------

function evalExprRt(
  sess: ConstEvalSession,
  expr: Expr,
  expected: TypeExpr | null,
  frame: EvalFrame,
): FlowSignal {
  const tickErr = sess.tick(expr.span, frame.inConstFnOrBlock);
  if (tickErr !== null) return { kind: "err", err: tickErr };

  const expResolved = resolveType(expected ?? expr.ty ?? null, sess.env, frame.typeSubst);
  const expScalar = scalarNameOf(expResolved);

  switch (expr.kind) {
    case "InterpStringExpr":
      return sess.err("unsupported_expr", "插值字符串不能用于编译期常量求值", expr.span, frame.inConstFnOrBlock);
    case "LiteralExpr": {
      if (expr.litKind === "int") {
        const v = intLitValue(expr.value);
        if (v === null) return sess.err("non_int", `无法解析整数字面量 \`${expr.value}\``, expr.span, frame.inConstFnOrBlock);
        if (expScalar === "f32" || expScalar === "f64") {
          return { kind: "normal", val: makeConstFloat(Number(v), expScalar) };
        }
        const targetIntTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : null;
        const fitted = fitConstIntVal(v, targetIntTy, expr.span, sess.env.targetPtrBytes);
        if (fitted.kind === "err") {
          return sess.err(fitted.errKind, formatIntErr(fitted), fitted.span, frame.inConstFnOrBlock, fitted.detail);
        }
        return { kind: "normal", val: fitted };
      }
      if (expr.litKind === "float") {
        const n = Number(expr.value.replace(/_/g, ""));
        const fTy: "f32" | "f64" | null = expScalar === "f32" || expScalar === "f64" ? expScalar : null;
        return { kind: "normal", val: makeConstFloat(n, fTy) };
      }
      if (expr.litKind === "bool") return { kind: "normal", val: { kind: "bool", v: expr.value === "true" } };
      if (expr.litKind === "char") return { kind: "normal", val: { kind: "char", v: decodeCharLit(expr.value) } };
      if (expr.litKind === "string") return { kind: "normal", val: { kind: "str", v: decodeStrLit(expr.value) } };
      return sess.err("unsupported_expr", `字面量 \`${expr.value}\` 不能作为编译期常量值`, expr.span, frame.inConstFnOrBlock);
    }

    case "NullExpr":
      return { kind: "normal", val: { kind: "null" } };

    case "SelfExpr": {
      const c = lookupLocal(frame, "self");
      if (c === null) return sess.err("unresolved_ident", "当前编译期上下文中不存在 `self`", expr.span, frame.inConstFnOrBlock);
      return { kind: "normal", val: cloneRtVal(c.val) };
    }

    case "ResultExpr": {
      const c = lookupLocal(frame, "$result");
      if (c === null) return sess.err("unresolved_ident", "当前编译期上下文中不存在 `result`", expr.span, frame.inConstFnOrBlock);
      return { kind: "normal", val: cloneRtVal(c.val) };
    }

    case "IdentExpr": {
      if (expr.declKey === undefined) {
        // 1. 局部绑定优先
        const loc = lookupLocal(frame, expr.name);
        if (loc !== null) return { kind: "normal", val: cloneRtVal(loc.val) };

        // 2. 当前帧泛型常量形参替换
        const substBound = frame.typeSubst.get(expr.name);
        if (substBound !== undefined && substBound.kind === "TypeConstArg") {
          return evalExprRt(sess, substBound.expr, expected, frame);
        }

        // 3. 外部活动常量形参
        if (sess.env.resolveConstParam !== undefined) {
          const cp = sess.env.resolveConstParam(expr.name);
          if (cp !== null) {
            if (cp.kind === "shadowed") {
              return sess.err("unresolved_ident", `标识符 \`${expr.name}\` 不是编译期常量`, expr.span, frame.inConstFnOrBlock, { name: expr.name });
            }
            if (cp.kind === "abstract") {
              return { kind: "normal", val: { kind: "abstract", ty: cp.ty } };
            }
            const pk = `$param:${expr.name}`;
            if (sess.visitingConsts.has(pk)) {
              return sess.err("cycle", `常量泛型形参 \`${expr.name}\` 存在循环依赖`, expr.span, frame.inConstFnOrBlock, { key: pk });
            }
            sess.visitingConsts.add(pk);
            try {
              return evalExprRt(sess, cp.expr, expected, frame);
            } finally {
              sess.visitingConsts.delete(pk);
            }
          }
        }
      }

      // 4. 顶层 const 声明
      if (sess.env.lookupTopConst !== undefined) {
        const hit = sess.env.lookupTopConst(expr.declKey, expr.name, expr.span);
        if (hit !== null) {
          const r = evalConstDeclRt(sess, hit, expr.span, frame);
          if (r.kind !== "normal") return r;
          return coerceToExpected(sess, r.val, expected, expr.span, frame);
        }
      }

      // 5. 裸单元枚举变体（由表达式类型推断属主；带 declKey 的顶层声明不落入此处）
      if (expr.declKey === undefined && expResolved !== null && expResolved.kind === "TypeName" && sess.env.lookupEnum !== undefined) {
        const enumKey = nomName(expResolved);
        const ed = sess.env.lookupEnum(enumKey);
        if (ed !== null) {
          const vd = ed.variants.find((v) => v.name === expr.name && v.tuplePayload === null && v.recordPayload === null);
          if (vd !== undefined) {
            return { kind: "normal", val: { kind: "enum", typeKey: enumKey, variant: vd.name, payloadKind: "unit" } };
          }
        }
      }

      return sess.err(
        "unresolved_ident",
        `标识符 \`${expr.name}\` 不是编译期常量（const 表达式禁止引用运行期变量或函数）`,
        expr.span,
        frame.inConstFnOrBlock,
        { name: expr.name },
      );
    }

    case "FieldExpr": {
      // 1. 模块限定顶层常量 `a.K`
      if (expr.declKey !== undefined && sess.env.lookupTopConst !== undefined) {
        const hit = sess.env.lookupTopConst(expr.declKey, expr.name, expr.span);
        if (hit !== null) {
          const r = evalConstDeclRt(sess, hit, expr.span, frame);
          if (r.kind !== "normal") return r;
          return coerceToExpected(sess, r.val, expected, expr.span, frame);
        }
      }

      // 2. 类型宿主名上的内建常量 / 关联常量 / 枚举单元变体（含泛型形参替换 `T.BITS`）
      const tryTypeHostField = (hostRaw: string): FlowSignal | null => {
        // 先检查泛型类型形参替换（如 T -> u32，则 T.BITS -> u32.BITS）
        let effHost = hostRaw;
        const sub = frame.typeSubst.get(hostRaw);
        if (sub !== undefined) {
          const resolvedSub = resolveType(sub, sess.env, new Map());
          if (resolvedSub !== null && resolvedSub.kind === "TypeName") {
            effHost = nomName(resolvedSub);
          }
        }
        effHost = resolveConstHostAlias(effHost, sess.env.typeAliases);
        const bi = evalBuiltinConstVal(effHost, expr.name, sess.env.targetPtrBytes);
        if (bi !== null) return { kind: "normal", val: unfreezeConstVal(bi) };
        if (sess.env.lookupEnum !== undefined) {
          const ed = sess.env.lookupEnum(effHost);
          if (ed !== null) {
            const vd = ed.variants.find((v) => v.name === expr.name && v.tuplePayload === null && v.recordPayload === null);
            if (vd !== undefined) {
              return { kind: "normal", val: { kind: "enum", typeKey: effHost, variant: vd.name, payloadKind: "unit" } };
            }
          }
        }
        // 内建 Ordering 枚举单元变体
        if (effHost === "Ordering" && (expr.name === "Less" || expr.name === "Equal" || expr.name === "Greater")) {
          return { kind: "normal", val: { kind: "enum", typeKey: "Ordering", variant: expr.name, payloadKind: "unit" } };
        }
        return null;
      };

      // 先尝试把 target 作为值求值（若 target 是局部变量、结构体、元组等）
      const targetIsLocal =
        (expr.target.kind === "IdentExpr" && expr.target.declKey === undefined && lookupLocal(frame, expr.target.name) !== null) ||
        expr.target.kind === "SelfExpr" ||
        (expr.target.kind !== "IdentExpr" && !(expr.target.kind === "FieldExpr" && expr.target.declKey !== undefined));

      if (!targetIsLocal) {
        if (expr.target.kind === "IdentExpr") {
          const hit = tryTypeHostField(expr.target.declKey !== undefined ? unameOfKey(expr.target.declKey) : expr.target.name);
          if (hit !== null) return hit;
        }
        if (sess.env.resolveHostName !== undefined) {
          const host = sess.env.resolveHostName(expr.target);
          if (host !== null) {
            const hit = tryTypeHostField(host);
            if (hit !== null) return hit;
          }
        }
        if (sess.env.lookupAssocConst !== undefined) {
          const hit = sess.env.lookupAssocConst(expr.target, expr.name, expr.span);
          if (hit !== null) return evalConstDeclRt(sess, hit, expr.span, frame);
        }
      }

      // 值上的字段/元组访问
      const tv = evalExprRt(sess, expr.target, null, frame);
      if (tv.kind !== "normal") {
        if (!targetIsLocal && tv.kind === "err" && tv.err.errKind === "unresolved_ident") {
          const host =
            sess.env.resolveHostName?.(expr.target) ??
            (expr.target.kind === "IdentExpr"
              ? resolveConstHostAlias(
                  expr.target.declKey !== undefined ? unameOfKey(expr.target.declKey) : expr.target.name,
                  sess.env.typeAliases,
                )
              : null);
          if (host !== null && (sess.env.lookupStruct?.(host) != null || sess.env.lookupEnum?.(host) != null)) {
            return sess.err("unresolved_field", `属性访问 \`.${expr.name}\` 不是编译期关联常量或合法字段`, expr.span, frame.inConstFnOrBlock, { name: expr.name });
          }
        }
        return tv;
      }
      if (tv.val.kind === "struct") {
        if (expr.name in tv.val.fields) {
          return { kind: "normal", val: cloneRtVal(tv.val.fields[expr.name]!) };
        }
      }
      if (tv.val.kind === "tuple") {
        const idx = parseTupleFieldIndex(expr.name);
        if (idx !== null && idx >= 0 && idx < tv.val.items.length) {
          return { kind: "normal", val: cloneRtVal(tv.val.items[idx]!) };
        }
      }
      return sess.err("unresolved_field", `属性访问 \`.${expr.name}\` 不是编译期关联常量或合法字段`, expr.span, frame.inConstFnOrBlock, { name: expr.name });
    }

    case "IndexExpr": {
      const tv = evalExprRt(sess, expr.target, null, frame);
      if (tv.kind !== "normal") return tv;
      const iv = evalExprRt(sess, expr.index, null, frame);
      if (iv.kind !== "normal") return iv;
      if (iv.val.kind !== "int") return sess.err("type_mismatch", "数组/切片下标必须为整型", expr.index.span, frame.inConstFnOrBlock);
      const idx = iv.val.v;
      if (tv.val.kind === "arr") {
        if (idx < 0n || idx >= BigInt(tv.val.items.length)) {
          return sess.err("index_out_of_bounds", `编译期数组下标越界：下标 ${idx}，长度 ${tv.val.items.length}`, expr.span, frame.inConstFnOrBlock);
        }
        return { kind: "normal", val: cloneRtVal(tv.val.items[Number(idx)]!) };
      }
      if (tv.val.kind === "arr_fill") {
        if (idx < 0n || idx >= BigInt(tv.val.len)) {
          return sess.err("index_out_of_bounds", `编译期数组下标越界：下标 ${idx}，长度 ${tv.val.len}`, expr.span, frame.inConstFnOrBlock);
        }
        return { kind: "normal", val: cloneRtVal(tv.val.elem) };
      }
      if (tv.val.kind === "slice_ref") {
        if (idx < 0n || idx >= BigInt(tv.val.len)) {
          return sess.err("index_out_of_bounds", `编译期切片下标越界：下标 ${idx}，长度 ${tv.val.len}`, expr.span, frame.inConstFnOrBlock);
        }
        return { kind: "normal", val: cloneRtVal(tv.val.backing.items[tv.val.start + Number(idx)]!) };
      }
      return sess.err("type_mismatch", "编译期下标运算仅支持定长数组与切片", expr.span, frame.inConstFnOrBlock);
    }

    case "TypeQueryExpr": {
      if (sess.env.evalTypeQuery !== undefined) {
        const q = sess.env.evalTypeQuery(expr, frame.typeSubst);
        if (q !== null) {
          const targetTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : q.ty;
          const fitted = fitConstIntVal(q.v, targetTy, expr.span, sess.env.targetPtrBytes);
          if (fitted.kind === "err") {
            return sess.err(fitted.errKind, formatIntErr(fitted), fitted.span, frame.inConstFnOrBlock, fitted.detail);
          }
          return { kind: "normal", val: fitted };
        }
      }
      return sess.err("unresolved_query", `编译期无法求值类型查询 \`${expr.op}<...>()\``, expr.span, frame.inConstFnOrBlock);
    }

    case "UnaryExpr": {
      if (expr.op === "-" && expScalar !== "f32" && expScalar !== "f64") {
        const expIntTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : null;
        const negLit = evalNegIntLiteral(expr, expIntTy, sess.env.targetPtrBytes);
        if (negLit !== null) {
          if (negLit.kind === "err") {
            return sess.err(negLit.errKind, formatIntErr(negLit), negLit.span, frame.inConstFnOrBlock, negLit.detail);
          }
          return { kind: "normal", val: negLit };
        }
      }
      const opndSig = evalExprRt(sess, expr.operand, expResolved, frame);
      if (opndSig.kind !== "normal") return opndSig;
      const opnd = opndSig.val;
      if (opnd.kind === "abstract") return { kind: "normal", val: opnd };
      if (expr.op === "-") {
        if (opnd.kind === "int") {
          const expIntTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : null;
          const r = evalConstIntUnary("-", opnd, expIntTy, expr.span, sess.env.targetPtrBytes);
          if (r.kind === "err") return sess.err(r.errKind, formatIntErr(r), r.span, frame.inConstFnOrBlock, r.detail);
          return { kind: "normal", val: r };
        }
        if (opnd.kind === "float") {
          const fTy = opnd.ty ?? (expScalar === "f32" || expScalar === "f64" ? expScalar : null);
          return { kind: "normal", val: makeConstFloat(-opnd.v, fTy) };
        }
      }
      if (expr.op === "~" && opnd.kind === "int") {
        const expIntTy = expScalar !== null && isConstIntType(expScalar) ? expScalar : null;
        const r = evalConstIntUnary("~", opnd, expIntTy, expr.span, sess.env.targetPtrBytes);
        if (r.kind === "err") return sess.err(r.errKind, formatIntErr(r), r.span, frame.inConstFnOrBlock, r.detail);
        return { kind: "normal", val: r };
      }
      if (expr.op === "!" && opnd.kind === "bool") {
        return { kind: "normal", val: { kind: "bool", v: !opnd.v } };
      }
      return sess.err("unsupported_op", `一元运算 \`${expr.op}\` 不支持该编译期常量操作数`, expr.span, frame.inConstFnOrBlock, { op: expr.op });
    }

    case "BinaryExpr": {
      // 严格短路 && / || / ??
      if (expr.op === "&&") {
        const lv = evalExprRt(sess, expr.left, null, frame);
        if (lv.kind !== "normal") return lv;
        if (lv.val.kind === "bool" && !lv.val.v) return lv;
        const rv = evalExprRt(sess, expr.right, null, frame);
        if (rv.kind !== "normal") return rv;
        return evalBinaryValues(sess, "&&", lv.val, rv.val, "bool", expr.span, frame);
      }
      if (expr.op === "||") {
        const lv = evalExprRt(sess, expr.left, null, frame);
        if (lv.kind !== "normal") return lv;
        if (lv.val.kind === "bool" && lv.val.v) return lv;
        const rv = evalExprRt(sess, expr.right, null, frame);
        if (rv.kind !== "normal") return rv;
        return evalBinaryValues(sess, "||", lv.val, rv.val, "bool", expr.span, frame);
      }
      if (expr.op === "??") {
        const lv = evalExprRt(sess, expr.left, null, frame);
        if (lv.kind !== "normal") return lv;
        if (lv.val.kind === "some") return { kind: "normal", val: cloneRtVal(lv.val.inner) };
        if (lv.val.kind === "null") return evalExprRt(sess, expr.right, expResolved, frame);
        return lv;
      }

      const isCmp = expr.op === "==" || expr.op === "!=" || expr.op === "<" || expr.op === "<=" || expr.op === ">" || expr.op === ">=";
      const isRange = expr.op === ".." || expr.op === "..=";
      const subWant = isCmp || isRange ? null : expResolved;
      const lv = evalExprRt(sess, expr.left, subWant, frame);
      if (lv.kind !== "normal") return lv;
      const rv = evalExprRt(sess, expr.right, subWant, frame);
      if (rv.kind !== "normal") return rv;
      return evalBinaryValues(sess, expr.op, lv.val, rv.val, expScalar, expr.span, frame);
    }

    case "DivergeExpr": {
      if (expr.form === "return") {
        if (expr.value === null) return { kind: "return", val: { kind: "void" }, span: expr.span };
        const v = evalExprRt(sess, expr.value, frame.retType, frame);
        if (v.kind !== "normal") return v;
        return { kind: "return", val: v.val, span: expr.span };
      }
      if (expr.form === "break") return { kind: "break", label: expr.label, span: expr.span };
      return { kind: "continue", label: expr.label, span: expr.span };
    }

    case "IsTestExpr": {
      const tv = evalExprRt(sess, expr.target, null, frame);
      if (tv.kind !== "normal") return tv;
      const ok = matchPattern(expr.pattern, tv.val, new Map());
      return { kind: "normal", val: { kind: "bool", v: ok } };
    }

    case "CastExpr": {
      if (expr.checked) {
        return sess.err(
          "unsafe_cast",
          "`.try_as<T>()` 为可失败转换，不允许在编译期常量求值中使用（请改用 `.as<T>()`）",
          expr.span,
          frame.inConstFnOrBlock,
        );
      }
      const toResolved = resolveType(expr.toType, sess.env, frame.typeSubst);
      const toSc = scalarNameOf(toResolved);
      if (toSc === null) {
        return sess.err("unsupported_expr", "编译期常量转换 `.as<T>()` 仅支持标量目标类型", expr.span, frame.inConstFnOrBlock);
      }
      const innerSig = evalExprRt(sess, expr.target, null, frame);
      if (innerSig.kind !== "normal") return innerSig;
      const inner = innerSig.val;
      if (inner.kind === "abstract") return { kind: "normal", val: { kind: "abstract", ty: toSc } };
      if (isConstIntType(toSc)) {
        const pb = sess.env.targetPtrBytes;
        if (inner.kind === "int") return { kind: "normal", val: evalConstIntCast(inner.v, toSc, pb) };
        if (inner.kind === "bool") return { kind: "normal", val: evalConstIntCast(inner.v ? 1n : 0n, toSc, pb) };
        if (inner.kind === "char") return { kind: "normal", val: evalConstIntCast(BigInt(inner.v.codePointAt(0) ?? 0), toSc, pb) };
        if (inner.kind === "float") {
          const [lo, hi] = constIntRangeOf(toSc, pb)!;
          if (Number.isNaN(inner.v)) return { kind: "normal", val: { kind: "int", v: 0n, ty: toSc } };
          if (inner.v === Infinity) return { kind: "normal", val: { kind: "int", v: hi, ty: toSc } };
          if (inner.v === -Infinity) return { kind: "normal", val: { kind: "int", v: lo, ty: toSc } };
          const z = BigInt(Math.trunc(inner.v));
          return { kind: "normal", val: { kind: "int", v: z < lo ? lo : z > hi ? hi : z, ty: toSc } };
        }
      }
      if (toSc === "f32" || toSc === "f64") {
        const n = inner.kind === "int" ? Number(inner.v) : inner.kind === "float" ? inner.v : Number.NaN;
        return { kind: "normal", val: makeConstFloat(n, toSc) };
      }
      if (toSc === "char" && inner.kind === "int") {
        const cp = Number(inner.v);
        const valid = (cp >= 0 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff);
        return { kind: "normal", val: { kind: "char", v: valid ? String.fromCodePoint(cp) : "\uFFFD" } };
      }
      return sess.err("unsupported_expr", "不支持的编译期常量类型转换", expr.span, frame.inConstFnOrBlock);
    }

    case "ArrayLitExpr": {
      const elemWant = expResolved?.kind === "TypeArray" ? expResolved.elem : null;
      const items: RtVal[] = [];
      for (const it of expr.items) {
        const iv = evalExprRt(sess, it, elemWant, frame);
        if (iv.kind !== "normal") return iv;
        const coerced = coerceToExpected(sess, iv.val, elemWant, it.span, frame);
        if (coerced.kind !== "normal") return coerced;
        items.push(coerced.val);
      }
      return { kind: "normal", val: { kind: "arr", items } };
    }

    case "TupleExpr": {
      const items: RtVal[] = [];
      for (let i = 0; i < expr.items.length; i++) {
        const elemWant = expResolved?.kind === "TypeTuple" ? (expResolved.items[i] ?? null) : null;
        const iv = evalExprRt(sess, expr.items[i]!, elemWant, frame);
        if (iv.kind !== "normal") return iv;
        const coerced = coerceToExpected(sess, iv.val, elemWant, expr.items[i]!.span, frame);
        if (coerced.kind !== "normal") return coerced;
        items.push(coerced.val);
      }
      return { kind: "normal", val: { kind: "tuple", items } };
    }

    case "ConstructExpr": {
      if (expr.head.kind === "ScalarHead" && expr.init.kind === "PosInits" && expr.init.items.length === 1) {
        const scType: TypeName = { kind: "TypeName", path: [expr.head.name], segArgs: [[]], span: expr.head.span };
        const iv = evalExprRt(sess, expr.init.items[0]!, scType, frame);
        if (iv.kind !== "normal") return iv;
        return coerceToExpected(sess, iv.val, scType, expr.span, frame);
      }
      if (expr.head.kind === "ArrayHead") {
        const lenSig = evalExprRt(sess, expr.head.len, null, frame);
        if (lenSig.kind !== "normal") return lenSig;
        if (lenSig.val.kind !== "int" || lenSig.val.v < 0n) {
          return sess.err("type_mismatch", "数组构造长度必须为非负整型常量", expr.head.len.span, frame.inConstFnOrBlock);
        }
        const lenNum = constIntToSafeNumber(lenSig.val.v);
        if (lenNum === null) {
          return sess.err("overflow", "编译期数组长度超出安全整数范围", expr.head.len.span, frame.inConstFnOrBlock);
        }
        const elemTy = resolveType(expr.head.elem, sess.env, frame.typeSubst);
        if (expr.init.kind === "FillInit") {
          const fv = evalExprRt(sess, expr.init.value, elemTy, frame);
          if (fv.kind !== "normal") return fv;
          const coerced = coerceToExpected(sess, fv.val, elemTy, expr.init.value.span, frame);
          if (coerced.kind !== "normal") return coerced;
          return { kind: "normal", val: { kind: "arr_fill", elem: coerced.val, len: lenNum } };
        }
        if (expr.init.kind === "PosInits") {
          const items: RtVal[] = [];
          for (const it of expr.init.items) {
            const iv = evalExprRt(sess, it, elemTy, frame);
            if (iv.kind !== "normal") return iv;
            const coerced = coerceToExpected(sess, iv.val, elemTy, it.span, frame);
            if (coerced.kind !== "normal") return coerced;
            items.push(coerced.val);
          }
          return { kind: "normal", val: { kind: "arr", items } };
        }
      }
      if (expr.head.kind === "RecordHead" && expr.init.kind === "FieldInits") {
        const headTyResolved = resolveType(expr.head.type, sess.env, frame.typeSubst) ?? expr.head.type;
        const headName = headTyResolved.kind === "TypeName" ? nomName(headTyResolved) : nomName(expr.head.type);

        // 先检查结构体构造
        const stEntry = sess.env.lookupStruct?.(headName) ?? null;
        if (stEntry !== null) {
          const fieldDecls = stEntry.decl.members.filter((m): m is FieldDecl => m.kind === "FieldDecl");
          const fields: Record<string, RtVal> = {};
          const fieldTypeMap = new Map<string, TypeExpr>();
          // 构建结构体泛型替换表
          const stSubst = new Map<string, TypeExpr>(frame.typeSubst);
          const headArgs = headTyResolved.kind === "TypeName" ? headTyResolved.segArgs.flat() : [];
          for (let i = 0; i < stEntry.decl.typeParams.length && i < headArgs.length; i++) {
            stSubst.set(stEntry.decl.typeParams[i]!.name, headArgs[i]!);
          }
          for (const fd of fieldDecls) fieldTypeMap.set(fd.name, substTypeMap(fd.type, stSubst));
          for (const fi of expr.init.items) {
            const fTy = fieldTypeMap.get(fi.name) ?? null;
            const fv = evalExprRt(sess, fi.value, fTy, frame);
            if (fv.kind !== "normal") return fv;
            const coerced = coerceToExpected(sess, fv.val, fTy, fi.span, frame);
            if (coerced.kind !== "normal") return coerced;
            fields[fi.name] = coerced.val;
          }
          // 补全默认值字段
          for (const fd of fieldDecls) {
            if (!(fd.name in fields) && fd.default !== null) {
              const defFrame: EvalFrame = { scopes: [], typeSubst: stSubst, retType: null, inConstFnOrBlock: frame.inConstFnOrBlock };
              const dv = evalExprRt(sess, fd.default, fieldTypeMap.get(fd.name) ?? null, defFrame);
              if (dv.kind !== "normal") return dv;
              const coerced = coerceToExpected(sess, dv.val, fieldTypeMap.get(fd.name) ?? null, fd.default.span, defFrame);
              if (coerced.kind !== "normal") return coerced;
              fields[fd.name] = coerced.val;
            }
          }
          const fallbackStructTy =
            expResolved !== null && expResolved.kind === "TypeName" && nomName(expResolved) === headName && lastTypeArgs(expResolved).length > 0
              ? expResolved
              : expr.ty !== undefined && expr.ty.kind === "TypeName" && nomName(expr.ty) === headName && lastTypeArgs(expr.ty).length > 0
                ? expr.ty
                : headTyResolved;
          const concreteStructTy: TypeExpr =
            headTyResolved.kind === "TypeName" && lastTypeArgs(headTyResolved).length > 0
              ? headTyResolved
              : fallbackStructTy;
          const structVal: RtVal = { kind: "struct", typeKey: stEntry.typeKey, fields, typeExpr: concreteStructTy };
          // 执行结构体全部 invariant 不变式校验（R19 §3.2，违背报 E0355）
          for (const invExpr of stEntry.invariants) {
            const invFrame: EvalFrame = {
              scopes: [new Map([["self", { val: cloneRtVal(structVal) }]])],
              typeSubst: stSubst,
              retType: null,
              inConstFnOrBlock: true,
            };
            const invRes = evalExprRt(sess, invExpr, null, invFrame);
            if (invRes.kind !== "normal") return invRes;
            if (invRes.val.kind !== "bool" || !invRes.val.v) {
              return sess.err(
                "invariant_failed",
                `编译期构造 \`${stEntry.decl.name}\` 违背结构体 \`invariant\` 不变式（R19 §3.2）`,
                expr.span,
                true,
              );
            }
          }
          return { kind: "normal", val: structVal };
        }

        // 再检查枚举记录变体构造（如 `E.Rec { x: 1 }`）
        const path = expr.head.type.path;
        if (path.length >= 2 && sess.env.lookupEnum !== undefined) {
          const variantName = path[path.length - 1]!;
          const ownerSegs =
            expr.head.type.declKey !== undefined && expr.head.type.declSegs !== undefined && expr.head.type.declSegs < path.length
              ? expr.head.type.declSegs
              : path.length - 1;
          const ownerTy: TypeName = {
            ...expr.head.type,
            path: path.slice(0, ownerSegs),
            segArgs: expr.head.type.segArgs.slice(0, ownerSegs),
            declSegs: ownerSegs,
          };
          const ownerKey = nomName(ownerTy);
          const ed = sess.env.lookupEnum(ownerKey);
          const vd = ed?.variants.find((v) => v.name === variantName && v.recordPayload !== null);
          if (ed !== null && vd !== undefined) {
            const fields: Record<string, RtVal> = {};
            const fMap = new Map<string, TypeExpr>();
            for (const f of vd.recordPayload!) fMap.set(f.name, f.type);
            for (const fi of expr.init.items) {
              const fTy = fMap.get(fi.name) ?? null;
              const fv = evalExprRt(sess, fi.value, fTy, frame);
              if (fv.kind !== "normal") return fv;
              const coerced = coerceToExpected(sess, fv.val, fTy, fi.span, frame);
              if (coerced.kind !== "normal") return coerced;
              fields[fi.name] = coerced.val;
            }
            const ownerTyResolved = resolveType(ownerTy, sess.env, frame.typeSubst) ?? ownerTy;
            return {
              kind: "normal",
              val: { kind: "enum", typeKey: ownerKey, variant: variantName, payloadKind: "record", recordFields: fields, typeExpr: ownerTyResolved },
            };
          }
        }
      }
      return sess.err("unsupported_expr", `构造表达式 \`${expr.head.kind}\` 不能作为编译期常量表达式`, expr.span, frame.inConstFnOrBlock);
    }

    case "IfExpr": {
      const bindings = new Map<string, RtVal>();
      const cv = evalCondWithBindings(sess, expr.cond, frame, bindings);
      if (cv.kind !== "normal") return cv;
      if (cv.val.kind !== "bool") {
        return sess.err("type_mismatch", "`if` 条件必须为 `bool`", expr.cond.span, frame.inConstFnOrBlock);
      }
      if (cv.val.v) {
        const bindScope: Scope = new Map();
        for (const [k, bv] of bindings) bindScope.set(k, { val: bv });
        frame.scopes.push(bindScope);
        try {
          return evalBlockRt(sess, expr.then, expResolved, frame);
        } finally {
          frame.scopes.pop();
        }
      }
      if (expr.elseBranch === null) return { kind: "normal", val: { kind: "void" } };
      if (expr.elseBranch.kind === "Block") return evalBlockRt(sess, expr.elseBranch, expResolved, frame);
      return evalExprRt(sess, expr.elseBranch, expResolved, frame);
    }

    case "MatchExpr": {
      const sv = evalExprRt(sess, expr.scrutinee, null, frame);
      if (sv.kind !== "normal") return sv;
      for (const arm of expr.arms) {
        const res = tryEvalMatchArm(sess, arm, sv.val, expResolved, frame);
        if (res !== null) return res;
      }
      return sess.err("unsupported_expr", "编译期 `match` 未命中任何分支", expr.span, frame.inConstFnOrBlock);
    }

    case "ConstBlockExpr": {
      // 嵌套 const { ... } 在隔离作用域内求值（不得捕获外层局部变量，禁止 return 穿透）
      const isoFrame: EvalFrame = {
        scopes: [],
        typeSubst: frame.typeSubst,
        retType: null,
        inConstFnOrBlock: true,
      };
      const r = evalBlockRt(sess, expr.body, expResolved, isoFrame);
      if (r.kind === "return") {
        return sess.err("return_in_const_block", "`const { ... }` 块内不允许使用 `return` 穿透外层函数（R19 §3.2）", r.span, true);
      }
      if (r.kind !== "normal") return r;
      const frozen = freezeToConstVal(r.val, expr.span, true);
      if (frozen.kind === "err") return { kind: "err", err: frozen };
      return { kind: "normal", val: unfreezeConstVal(frozen.val) };
    }

    case "OwnExpr": {
      // 可提升值在编译期按值语义直接求值内部表达式（R19 §3.2；含泛型 const fn 中的 `own x`）
      return evalExprRt(sess, expr.inner, expResolved, frame);
    }

    case "CallExpr": {
      return evalCallExprRt(sess, expr, expResolved, frame);
    }

    default:
      return sess.err(
        "unsupported_expr",
        `表达式 \`${expr.kind}\` 不是合法的编译期常量表达式`,
        expr.span,
        frame.inConstFnOrBlock,
      );
  }
}

function tryEvalMatchArm(
  sess: ConstEvalSession,
  arm: MatchArm,
  scrutinee: RtVal,
  expected: TypeExpr | null,
  frame: EvalFrame,
): FlowSignal | null {
  const bindings = new Map<string, RtVal>();
  if (!matchPattern(arm.pattern, scrutinee, bindings)) return null;
  const armScope: Scope = new Map();
  for (const [k, bv] of bindings) armScope.set(k, { val: bv });
  frame.scopes.push(armScope);
  try {
    if (arm.guard !== null) {
      const gv = evalExprRt(sess, arm.guard, null, frame);
      if (gv.kind !== "normal") return gv;
      if (gv.val.kind !== "bool" || !gv.val.v) return null;
    }
    if (arm.body.kind === "Block") return evalBlockRt(sess, arm.body, expected, frame);
    return evalExprRt(sess, arm.body, expected, frame);
  } finally {
    frame.scopes.pop();
  }
}

function evalCallArgs(
  sess: ConstEvalSession,
  expr: CallExpr,
  frame: EvalFrame,
): ({ readonly cell: Cell } | { readonly val: RtVal })[] | FlowSignal {
  const out: ({ readonly cell: Cell } | { readonly val: RtVal })[] = [];
  for (const a of expr.args) {
    if (a.mode === "mut") {
      const c = evalLValueCell(sess, a.value, frame, true);
      if (c.kind === "err") return { kind: "err", err: c.err };
      if (c.kind === "ok") {
        out.push({ cell: c.cell });
        continue;
      }
    }
    const v = evalExprRt(sess, a.value, null, frame);
    if (v.kind !== "normal") return v;
    out.push({ val: v.val });
  }
  return out;
}

function evalCallExprRt(
  sess: ConstEvalSession,
  expr: CallExpr,
  expected: TypeExpr | null,
  frame: EvalFrame,
): FlowSignal {
  const callee = expr.callee;

  // 情况 A：具名自由函数调用 / 模块限定调用 `f(...)` 或 `mod.f(...)`
  if (callee.kind === "IdentExpr" || (callee.kind === "FieldExpr" && callee.declKey !== undefined)) {
    const bareName = callee.kind === "IdentExpr" ? callee.name : callee.name;
    const hitFn = sess.env.lookupConstFn?.(callee.declKey, bareName) ?? null;
    if (hitFn !== null) {
      const args = evalCallArgs(sess, expr, frame);
      if (!Array.isArray(args)) return args;
      return invokeConstFn(sess, hitFn.decl, null, args, expr, expected, expr.span, frame);
    }
    // 检查裸枚举元组变体构造器 `SomeVariant(a, b)`
    if (callee.kind === "IdentExpr" && expected !== null && expected.kind === "TypeName" && sess.env.lookupEnum !== undefined) {
      const enumKey = nomName(expected);
      const ed = sess.env.lookupEnum(enumKey);
      const vd = ed?.variants.find((v) => v.name === bareName && v.tuplePayload !== null);
      if (ed !== null && vd !== undefined) {
        const items: RtVal[] = [];
        for (let i = 0; i < expr.args.length; i++) {
          const pTy = vd.tuplePayload![i] ?? null;
          const v = evalExprRt(sess, expr.args[i]!.value, pTy, frame);
          if (v.kind !== "normal") return v;
          const coerced = coerceToExpected(sess, v.val, pTy, expr.args[i]!.span, frame);
          if (coerced.kind !== "normal") return coerced;
          items.push(coerced.val);
        }
        return { kind: "normal", val: { kind: "enum", typeKey: enumKey, variant: bareName, payloadKind: "tuple", tupleItems: items } };
      }
    }
    return sess.err(
      "not_const_fn",
      `函数 \`${bareName}\` 未声明为 \`const fn\` 或不可在编译期调用（R19 §3.2）`,
      expr.span,
      frame.inConstFnOrBlock,
    );
  }

  // 情况 B：成员/关联调用 `target.method(args...)`
  if (callee.kind === "FieldExpr") {
    const methodName = callee.name;
    const targetExpr = callee.target;

    // 先判断 target 是否是类型宿主名（非局部绑定，且为内建标量/结构体/枚举/泛型形参）
    const targetIsLocal =
      (targetExpr.kind === "IdentExpr" && lookupLocal(frame, targetExpr.name) !== null) ||
      targetExpr.kind === "SelfExpr";

    const resolveStaticHost = (): { readonly host: string; readonly hostType: TypeExpr | null } | null => {
      if (targetIsLocal) return null;
      const expandAliasTarget = (rawKey: string, bareName?: string): TypeExpr | null => {
        const uKey = unameOfKey(rawKey);
        const alias =
          sess.env.typeAliases.get(uKey) ??
          sess.env.typeAliases.get(rawKey) ??
          (bareName !== undefined ? sess.env.typeAliases.get(bareName) : undefined);
        if (alias === undefined || alias.typeParams.length !== 0 || alias.targets.length !== 1) return null;
        return expandAliasWithMap(alias.targets[0]!, sess.env.typeAliases, new Set([uKey, rawKey, ...(bareName !== undefined ? [bareName] : [])]));
      };
      if (targetExpr.kind === "IdentExpr") {
        // 泛型形参替换（如 T.from_le_bytes）
        const sub = frame.typeSubst.get(targetExpr.name);
        if (sub !== undefined) {
          const rs = resolveType(sub, sess.env, new Map());
          if (rs !== null && rs.kind === "TypeName") return { host: nomName(rs), hostType: rs };
        }
        const raw = targetExpr.declKey !== undefined ? unameOfKey(targetExpr.declKey) : targetExpr.name;
        const aliasTy = expandAliasTarget(targetExpr.declKey ?? targetExpr.name, targetExpr.name);
        const eff = aliasTy !== null && aliasTy.kind === "TypeName"
          ? nomName(aliasTy)
          : resolveConstHostAlias(raw, sess.env.typeAliases);
        const hostTy = aliasTy ?? (targetExpr.ty !== undefined ? (resolveType(targetExpr.ty, sess.env, frame.typeSubst) ?? targetExpr.ty) : null);
        if (
          isConstIntType(eff) ||
          eff === "f32" ||
          eff === "f64" ||
          eff === "char" ||
          sess.env.lookupStruct?.(eff) !== null ||
          sess.env.lookupEnum?.(eff) !== null ||
          sess.env.lookupConstMethod?.(eff, methodName, hostTy) !== null
        ) {
          return { host: eff, hostType: hostTy };
        }
      }
      if (sess.env.resolveHostName !== undefined) {
        const raw = extractRawHostKey(targetExpr);
        const aliasTy = raw !== null ? expandAliasTarget(raw.key) : null;
        if (aliasTy !== null) {
          const eff = aliasTy.kind === "TypeName" ? nomName(aliasTy) : resolveConstHostAlias(unameOfKey(raw!.key), sess.env.typeAliases);
          return { host: eff, hostType: aliasTy };
        }
        const h = sess.env.resolveHostName(targetExpr);
        if (h !== null) {
          const hostTy = targetExpr.ty !== undefined ? (resolveType(targetExpr.ty, sess.env, frame.typeSubst) ?? targetExpr.ty) : null;
          return { host: resolveConstHostAlias(h, sess.env.typeAliases), hostType: hostTy };
        }
      }
      return null;
    };

    const staticHostInfo = resolveStaticHost();
    if (staticHostInfo !== null) {
      const staticHost = staticHostInfo.host;
      const staticHostType = staticHostInfo.hostType;
      // B1. 枚举元组变体构造器 `Enum.Variant(a, b)`
      const ed = sess.env.lookupEnum?.(staticHost) ?? null;
      const vd = ed?.variants.find((v) => v.name === methodName && v.tuplePayload !== null);
      if (ed !== null && vd !== undefined) {
        const items: RtVal[] = [];
        for (let i = 0; i < expr.args.length; i++) {
          const pTy = vd.tuplePayload![i] ?? null;
          const v = evalExprRt(sess, expr.args[i]!.value, pTy, frame);
          if (v.kind !== "normal") return v;
          const coerced = coerceToExpected(sess, v.val, pTy, expr.args[i]!.span, frame);
          if (coerced.kind !== "normal") return coerced;
          items.push(coerced.val);
        }
        return {
          kind: "normal",
          val: staticHostType !== null
            ? { kind: "enum", typeKey: staticHost, variant: methodName, payloadKind: "tuple", tupleItems: items, typeExpr: staticHostType }
            : { kind: "enum", typeKey: staticHost, variant: methodName, payloadKind: "tuple", tupleItems: items },
        };
      }

      // B2. 固有 impl 静态关联 const fn（如 Duration.from_millis(500) / Wr<i64>.make(41) / BB.cf()）
      const hitMethod = sess.env.lookupConstMethod?.(staticHost, methodName, staticHostType) ?? null;
      if (hitMethod !== null) {
        const args = evalCallArgs(sess, expr, frame);
        if (!Array.isArray(args)) return args;
        return invokeConstFn(
          sess,
          hitMethod.decl,
          null,
          args,
          expr,
          expected,
          expr.span,
          frame,
          hitMethod.implTypeParams,
          staticHostType ?? targetExpr.ty ?? null,
        );
      }

      // B3. 内建标量静态 const 方法（u32.from_le_bytes / f64.from_bits / char.from_u32）
      const rawArgs: ConstVal[] = [];
      for (const a of expr.args) {
        const av = evalExprRt(sess, a.value, null, frame);
        if (av.kind !== "normal") return av;
        const fr = freezeToConstVal(av.val, a.span, true);
        if (fr.kind === "err") return { kind: "err", err: fr };
        rawArgs.push(fr.val);
      }
      const biRes = evalBuiltinStaticConstMethod(staticHost, methodName, rawArgs, sess.env.targetPtrBytes, expr.span);
      if (biRes.kind === "ok") return { kind: "normal", val: unfreezeConstVal(biRes.val) };
      return sess.err(
        biRes.errKind === "not_const_builtin" ? "not_const_fn" : biRes.errKind === "contract_violation" ? "contract_violation" : "unsupported_expr",
        biRes.message,
        biRes.span,
        true,
      );
    }

    // B4. 实例方法调用 `recv.method(args...)`
    const recvSlot = evalLValueCell(sess, targetExpr, frame, false);
    if (recvSlot.kind === "err") return { kind: "err", err: recvSlot.err };
    const recvCell: Cell | null = recvSlot.kind === "ok" ? recvSlot.cell : null;
    let recvVal: RtVal;
    if (recvCell !== null) {
      recvVal = recvCell.val;
    } else {
      const rv = evalExprRt(sess, targetExpr, null, frame);
      if (rv.kind !== "normal") return rv;
      recvVal = rv.val;
    }
    const recvHost = hostOfRtVal(recvVal);
    if (recvHost === null) {
      return sess.err("unsupported_expr", `编译期无法解析方法调用 \`.${methodName}\` 的接收者类型`, expr.span, true);
    }

    // 优先检查 Array / Slice / MutSlice 内建 const 方法（可操作 backing cell / slice_ref）
    if (recvVal.kind === "arr" || recvVal.kind === "arr_fill" || recvVal.kind === "slice_ref") {
      const argVals: RtVal[] = [];
      for (const a of expr.args) {
        const av = evalExprRt(sess, a.value, null, frame);
        if (av.kind !== "normal") return av;
        argVals.push(av.val);
      }
      const arrRes = evalSliceOrArrMethod(sess, targetExpr, recvCell, recvVal, methodName, argVals, expr.span, frame);
      if (arrRes !== null) return arrRes;
    }

    // 用户固有 impl const fn 实例方法（支持 mut self 回写与泛型 impl<T> 代入）
    const recvType: TypeExpr | null =
      (recvVal.kind === "struct" || recvVal.kind === "enum") && recvVal.typeExpr !== undefined
        ? resolveType(recvVal.typeExpr, sess.env, frame.typeSubst) ?? recvVal.typeExpr
        : targetExpr.ty !== undefined
          ? resolveType(targetExpr.ty, sess.env, frame.typeSubst) ?? targetExpr.ty
          : null;
    const hitInstMethod = sess.env.lookupConstMethod?.(recvHost, methodName, recvType) ?? null;
    if (hitInstMethod !== null) {
      const args = evalCallArgs(sess, expr, frame);
      if (!Array.isArray(args)) return args;
      const cellToPass = recvCell ?? { val: recvVal };
      return invokeConstFn(
        sess,
        hitInstMethod.decl,
        cellToPass,
        args,
        expr,
        expected,
        expr.span,
        frame,
        hitInstMethod.implTypeParams,
        recvType ?? targetExpr.ty ?? null,
      );
    }

    // 内建标量 / char / Range / RangeInclusive 实例 const 方法
    const frozenRecv = freezeToConstVal(recvVal, targetExpr.span, true);
    if (frozenRecv.kind === "err") return { kind: "err", err: frozenRecv };
    const frozenArgs: ConstVal[] = [];
    for (const a of expr.args) {
      const av = evalExprRt(sess, a.value, null, frame);
      if (av.kind !== "normal") return av;
      const fr = freezeToConstVal(av.val, a.span, true);
      if (fr.kind === "err") return { kind: "err", err: fr };
      frozenArgs.push(fr.val);
    }
    const biInst = evalBuiltinInstanceConstMethod(recvHost, frozenRecv.val, methodName, frozenArgs, sess.env.targetPtrBytes, expr.span);
    if (biInst.kind === "ok") return { kind: "normal", val: unfreezeConstVal(biInst.val) };
    return sess.err(
      biInst.errKind === "not_const_builtin" ? "not_const_fn" : biInst.errKind === "contract_violation" ? "contract_violation" : "unsupported_expr",
      biInst.message,
      biInst.span,
      true,
    );
  }

  return sess.err("unsupported_expr", "编译期常量求值不支持间接函数值/闭包调用（R19 §3.2）", expr.span, true);
}

// ============================================================================
// 公开统一求值入口（零模块级状态，每次调用创建独立 ConstEvalSession）
// ============================================================================

export function evalConstExpr(
  expr: Expr,
  env: ConstEvalEnv,
  expected: TypeExpr | null = null,
): ConstEvalResult {
  const sess = new ConstEvalSession(env);
  const frame: EvalFrame = {
    scopes: [],
    typeSubst: env.typeSubst ?? new Map(),
    retType: expected,
    inConstFnOrBlock: env.inConstFnOrBlock === true,
  };
  const sig = evalExprRt(sess, expr, expected, frame);
  if (sig.kind === "err") return sig.err;
  if (sig.kind !== "normal") {
    return {
      kind: "err",
      errKind: "return_in_const_block",
      span: sig.span,
      message: "编译期常量表达式中出现非法控制流跳转",
      isInsideConstFnOrBlock: true,
    };
  }
  const coerced = coerceToExpected(sess, sig.val, expected, expr.span, frame);
  if (coerced.kind === "err") return coerced.err;
  if (coerced.kind !== "normal") {
    return {
      kind: "err",
      errKind: "unsupported_expr",
      span: expr.span,
      message: "编译期常量求值返回异常信号",
      isInsideConstFnOrBlock: true,
    };
  }
  return freezeToConstVal(coerced.val, expr.span, env.inConstFnOrBlock === true);
}

export function evalConstBlock(
  block: Block,
  env: ConstEvalEnv,
  expected: TypeExpr | null = null,
): ConstEvalResult {
  const sess = new ConstEvalSession({ ...env, inConstFnOrBlock: true });
  const frame: EvalFrame = {
    scopes: [],
    typeSubst: env.typeSubst ?? new Map(),
    retType: null,
    inConstFnOrBlock: true,
  };
  const sig = evalBlockRt(sess, block, expected, frame);
  if (sig.kind === "err") return sig.err;
  if (sig.kind === "return") {
    return {
      kind: "err",
      errKind: "return_in_const_block",
      span: sig.span,
      message: "`const { ... }` 块内不允许使用 `return` 穿透外层函数（R19 §3.2）",
      isInsideConstFnOrBlock: true,
    };
  }
  if (sig.kind !== "normal") {
    return {
      kind: "err",
      errKind: "unsupported_expr",
      span: sig.span,
      message: "`const { ... }` 块内出现未捕获的 `break` / `continue`",
      isInsideConstFnOrBlock: true,
    };
  }
  const coerced = coerceToExpected(sess, sig.val, expected, block.span, frame);
  if (coerced.kind === "err") return coerced.err;
  if (coerced.kind !== "normal") {
    return {
      kind: "err",
      errKind: "unsupported_expr",
      span: block.span,
      message: "`const { ... }` 块求值返回异常信号",
      isInsideConstFnOrBlock: true,
    };
  }
  return freezeToConstVal(coerced.val, block.span, true);
}

export function evalConstCall(
  fnDecl: FnDecl,
  args: readonly ConstVal[],
  env: ConstEvalEnv,
  callSpan: SourceSpan,
  expectedRet: TypeExpr | null = null,
): ConstEvalResult {
  const sess = new ConstEvalSession({ ...env, inConstFnOrBlock: true });
  const callerFrame: EvalFrame = {
    scopes: [],
    typeSubst: env.typeSubst ?? new Map(),
    retType: expectedRet,
    inConstFnOrBlock: true,
  };
  const sig = invokeConstFn(
    sess,
    fnDecl,
    null,
    args.map((a) => ({ val: unfreezeConstVal(a) })),
    null,
    expectedRet,
    callSpan,
    callerFrame,
  );
  if (sig.kind === "err") return sig.err;
  if (sig.kind !== "normal") {
    return {
      kind: "err",
      errKind: "unsupported_expr",
      span: callSpan,
      message: `编译期调用 \`${fnDecl.name}\` 返回异常信号`,
      isInsideConstFnOrBlock: true,
    };
  }
  return freezeToConstVal(sig.val, callSpan, true);
}
