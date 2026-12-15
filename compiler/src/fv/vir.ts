// ============================================================================
// fv/vir —— 验证中间表示（VIR）不可变数据结构定义（FVM-2/3a；设计文档 §3.2 + MC1/MC3）
//
// 仅依赖 frontend/span.ts 与 fv/types.ts（纯类型导入），零模块级可变状态（E37 / E43 第 9 条）。
// 提前保留 RootId / VirRootStorage / VirViewDesc，供 FVM-3b 视图别名描述符无缝扩展。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { GoalKind, InlineRecord, TcbEntry, VerifyLevel } from "./types.ts";

export type IntWidth = 8 | 16 | 32 | 64;

/** 底层唯一序列根标识（切片形参 / [N]T 局部数组，FVM-3b 视图别名描述符） */
export type RootId = string;

export const VIEW_SLICE_ADT_ID = "ViewSlice";
export const VIEW_SLICE_CTOR = "mk_ViewSlice";
export const VIEW_SLICE_OFF_SEL = "view_off";
export const VIEW_SLICE_LEN_SEL = "view_len";

export interface VirRootStorage {
  readonly root: RootId;
  readonly elem: VirType;
  readonly lenVar: string;
  readonly elemsVar: string;
  /** 定长数组 [N]T 的编译期常量长度；动态切片为 undefined */
  readonly fixedLen?: number;
  /** 是否为函数入参的底层根存储（仅入参根长度允许作为顶层静态边界约束，严守 F3） */
  readonly isParam?: boolean;
  /** 入参源码名（供反例解码渲染 `s.len()`） */
  readonly paramSourceName?: string;
}

export interface VirViewDesc {
  readonly root: RootId;
  readonly off: VirExpr;
  readonly len: VirExpr;
}

/** 静态视图根溯源树（与运行时 ViewSlice(off, len) 正交，保证跨根合并失败关闭） */
export type ViewRootTree =
  | { readonly kind: "none" }
  | { readonly kind: "slice"; readonly root: RootId }
  | { readonly kind: "tuple"; readonly items: readonly ViewRootTree[] }
  | { readonly kind: "option"; readonly inner: ViewRootTree }
  | { readonly kind: "option_none" };

/** 零公理未解释函数声明（供 Elem_T 上 Eq/Clone/Ord/Hash 协议 Trait 方法使用） */
export interface VirUfDecl {
  readonly name: string;
  readonly argTys: readonly VirType[];
  readonly retTy: VirType;
}

export type VirBitOpKind =
  | "rotl"
  | "rotr"
  | "clz"
  | "ctz"
  | "clo"
  | "cto"
  | "popcnt"
  | "widening_mul_lo"
  | "widening_mul_hi";

export interface VirIntType {
  readonly kind: "int";
  readonly signed: boolean;
  readonly bits: IntWidth;
  readonly isPlatform?: boolean;
}

export interface VirCharType {
  readonly kind: "char";
}

/** 内部数学整数快照类型（仅用于 loop_cut d0_i 与函数 $fn_dec0_i，不暴露给用户语法） */
export interface VirMathIntType {
  readonly kind: "math_int";
  /** BitVec 档精确有符号补码位宽（由 inferMathBitWidth 推导，<= MATH_BV_MAX_WIDTH） */
  readonly bvBits: number;
}

export interface VirStructType {
  readonly kind: "struct";
  readonly id: string;
  readonly declKey?: string;
  readonly displayName?: string;
  readonly fields: readonly { readonly name: string; readonly ty: VirType }[];
}

export interface VirEnumVariantType {
  readonly name: string;
  readonly fieldNames?: readonly string[];
  readonly payload: readonly VirType[];
}

export interface VirEnumType {
  readonly kind: "enum";
  readonly id: string;
  readonly declKey?: string;
  readonly displayName?: string;
  readonly variants: readonly VirEnumVariantType[];
}

export interface VirOptionType {
  readonly kind: "option";
  readonly id?: string;
  readonly inner: VirType;
}

export interface VirTupleType {
  readonly kind: "tuple";
  readonly id?: string;
  readonly items: readonly VirType[];
}

export type VirType =
  | VirIntType
  | VirMathIntType
  | { readonly kind: "bool" }
  | VirCharType
  | { readonly kind: "unit" }
  | { readonly kind: "never" }
  | { readonly kind: "slice"; readonly elem: VirType; readonly mutable: boolean }
  | { readonly kind: "array"; readonly elem: VirType; readonly len: number }
  | { readonly kind: "array_storage"; readonly elem: VirType }
  | VirTupleType
  | VirOptionType
  | VirStructType
  | VirEnumType
  | { readonly kind: "opaque_param"; readonly name: string };

// ============================================================================
// SMT-LIB2 `declare-datatype` 聚合体定义描述（由 adt.ts 收集、smt_emit.ts 拓扑发射）
// ============================================================================

export interface VirAdtField {
  readonly selectorName: string;
  readonly fieldName: string;
  readonly ty: VirType;
}

export interface VirAdtCtor {
  readonly ctorName: string;
  readonly variantName: string;
  readonly fields: readonly VirAdtField[];
}

export interface VirAdtDef {
  readonly id: string;
  readonly kind: "struct" | "enum" | "option" | "tuple";
  readonly displayName: string;
  readonly ctors: readonly VirAdtCtor[];
  readonly deps: readonly string[];
}

/** 整型最小/最大值精确边界（bigint） */
export function intTypeBounds(ty: VirIntType): readonly [bigint, bigint] {
  const bits = BigInt(ty.bits);
  if (ty.signed) {
    const hi = (1n << (bits - 1n)) - 1n;
    return [-(hi + 1n), hi];
  }
  return [0n, (1n << bits) - 1n];
}

export function intTypeLabel(ty: VirIntType): string {
  if (ty.isPlatform) return ty.signed ? "isize" : "usize";
  return `${ty.signed ? "i" : "u"}${ty.bits}`;
}

export type VirUnaryOp = "!" | "-" | "~";

export type VirBinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "<<"
  | ">>"
  | "&"
  | "|"
  | "^"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "&&"
  | "||";

/**
 * 无副作用纯 VIR 表达式（短路求值与隐式检查目标在降级/循环剪切阶段拆成显式语句/分支）。
 */
export type VirExpr =
  | { readonly kind: "int_lit"; readonly value: bigint; readonly ty: VirIntType }
  | { readonly kind: "math_int"; readonly value: bigint }
  | { readonly kind: "bool_lit"; readonly value: boolean }
  | { readonly kind: "char_lit"; readonly value: number }
  | { readonly kind: "var"; readonly name: string; readonly ty: VirType }
  | { readonly kind: "unary"; readonly op: VirUnaryOp; readonly operand: VirExpr; readonly ty: VirType; readonly mathOnly?: boolean }
  | { readonly kind: "binary"; readonly op: VirBinaryOp; readonly left: VirExpr; readonly right: VirExpr; readonly ty: VirType; readonly mathOnly?: boolean }
  | { readonly kind: "cast"; readonly operand: VirExpr; readonly fromTy: VirIntType | VirCharType; readonly toTy: VirIntType | VirCharType; readonly ty: VirIntType | VirCharType }
  | { readonly kind: "ite"; readonly cond: VirExpr; readonly thenExpr: VirExpr; readonly elseExpr: VirExpr; readonly ty: VirType }
  | { readonly kind: "adt_ctor"; readonly adtId: string; readonly ctorName: string; readonly args: readonly VirExpr[]; readonly ty: VirType }
  | { readonly kind: "adt_field"; readonly adtId: string; readonly selectorName: string; readonly target: VirExpr; readonly ty: VirType }
  | { readonly kind: "adt_is"; readonly adtId: string; readonly ctorName: string; readonly target: VirExpr }
  | { readonly kind: "array_select"; readonly array: VirExpr; readonly index: VirExpr; readonly ty: VirType }
  | { readonly kind: "array_store"; readonly array: VirExpr; readonly index: VirExpr; readonly value: VirExpr; readonly ty: VirType }
  | { readonly kind: "array_const"; readonly value: VirExpr; readonly elemTy: VirType; readonly ty: VirType }
  | { readonly kind: "int_wrap"; readonly operand: VirExpr; readonly ty: VirIntType }
  | { readonly kind: "uf_call"; readonly fnName: string; readonly argTys: readonly VirType[]; readonly args: readonly VirExpr[]; readonly ty: VirType }
  | { readonly kind: "opaque_dummy"; readonly name: string; readonly ty: VirType }
  | { readonly kind: "bit_op"; readonly op: VirBitOpKind; readonly args: readonly VirExpr[]; readonly ty: VirType };

export function virExprTy(e: VirExpr): VirType {
  switch (e.kind) {
    case "int_lit":
      return e.ty;
    case "math_int":
      return { kind: "int", signed: true, bits: 64 };
    case "bool_lit":
    case "adt_is":
      return { kind: "bool" };
    case "char_lit":
      return { kind: "char" };
    case "var":
    case "unary":
    case "binary":
    case "cast":
    case "ite":
    case "adt_ctor":
    case "adt_field":
    case "array_select":
    case "array_store":
    case "array_const":
    case "int_wrap":
    case "uf_call":
    case "opaque_dummy":
    case "bit_op":
      return e.ty;
  }
}

// ============================================================================
// RC2 数学整数通道动态位宽推导（单一真值源，供 vir_lower / loop_cut / smt_emit 共用）
// ============================================================================

/** BitVec 档 mathOnly 有符号补码安全位宽上限（超限一律报 FV_UNSUPPORTED_CONSTRUCT 失败关闭） */
export const MATH_BV_MAX_WIDTH = 512;

export type MathBitWidthResult =
  | { readonly ok: true; readonly bits: number }
  | { readonly ok: false; readonly reason: string };

/** 判断表达式是否为数学整数值表达式（int_wrap / bool 比较均返回 false） */
export function isMathExpr(e: VirExpr): boolean {
  switch (e.kind) {
    case "math_int":
      return true;
    case "var":
      return e.ty.kind === "math_int";
    case "unary":
      return e.mathOnly === true;
    case "binary":
      return e.mathOnly === true && e.ty.kind !== "bool";
    case "ite":
      return e.ty.kind !== "bool" && (isMathExpr(e.thenExpr) || isMathExpr(e.elseExpr));
    case "int_wrap":
      return false;
    default:
      return false;
  }
}

function signedBitsForBigInt(v: bigint): number {
  if (v === 0n || v === -1n) return 2;
  if (v > 0n) return v.toString(2).length + 1;
  return (-v - 1n).toString(2).length + 1;
}

/** 递归推导数学整数表达式在 BitVec 档零回绕所需的精确有符号补码位宽 */
export function inferMathBitWidth(e: VirExpr): MathBitWidthResult {
  const checkCap = (bits: number, label: string): MathBitWidthResult => {
    if (bits > MATH_BV_MAX_WIDTH) {
      return {
        ok: false,
        reason: `规约数学整数通道动态位宽 ${bits} 位（${label}）超过安全上限 ${MATH_BV_MAX_WIDTH} 位，失败关闭`,
      };
    }
    return { ok: true, bits };
  };

  switch (e.kind) {
    case "math_int":
    case "int_lit":
      return checkCap(signedBitsForBigInt(e.value), "整型常量");
    case "char_lit":
      return { ok: true, bits: 33 };
    case "unary": {
      if (e.mathOnly) {
        if (e.op !== "-") {
          return { ok: false, reason: `规约数学整数通道不支持一元运算符 \`${e.op}\`` };
        }
        const sub = inferMathBitWidth(e.operand);
        if (!sub.ok) return sub;
        return checkCap(sub.bits + 1, "一元取负");
      }
      break;
    }
    case "binary": {
      if (e.mathOnly) {
        if (e.op === "+" || e.op === "-") {
          const l = inferMathBitWidth(e.left);
          if (!l.ok) return l;
          const r = inferMathBitWidth(e.right);
          if (!r.ok) return r;
          return checkCap(Math.max(l.bits, r.bits) + 1, `二元 \`${e.op}\``);
        }
        if (e.op === "*") {
          const l = inferMathBitWidth(e.left);
          if (!l.ok) return l;
          const r = inferMathBitWidth(e.right);
          if (!r.ok) return r;
          return checkCap(l.bits + r.bits, "二元乘法 `*`");
        }
        if (e.op === "/") {
          const l = inferMathBitWidth(e.left);
          if (!l.ok) return l;
          const r = inferMathBitWidth(e.right);
          if (!r.ok) return r;
          const resBits = l.bits + 1;
          const opW = Math.max(resBits, r.bits);
          const cap = checkCap(opW, "二元除法 `/`");
          if (!cap.ok) return cap;
          return { ok: true, bits: resBits };
        }
        if (e.op === "%") {
          const l = inferMathBitWidth(e.left);
          if (!l.ok) return l;
          const r = inferMathBitWidth(e.right);
          if (!r.ok) return r;
          const resBits = Math.max(l.bits, r.bits);
          const opW = Math.max(l.bits + 1, r.bits);
          const cap = checkCap(opW, "二元取余 `%`");
          if (!cap.ok) return cap;
          return { ok: true, bits: resBits };
        }
        return { ok: false, reason: `规约数学整数通道不支持运算符 \`${e.op}\`` };
      }
      break;
    }
    case "ite": {
      if (isMathExpr(e)) {
        const t = inferMathBitWidth(e.thenExpr);
        if (!t.ok) return t;
        const f = inferMathBitWidth(e.elseExpr);
        if (!f.ok) return f;
        return checkCap(Math.max(t.bits, f.bits), "条件分支 ite");
      }
      break;
    }
    case "int_wrap": {
      const inner = inferMathBitWidth(e.operand);
      if (!inner.ok) return inner;
      const cap = checkCap(Math.max(e.ty.bits, inner.bits), "显式窄化 int_wrap");
      if (!cap.ok) return cap;
      break;
    }
  }

  // 固定位宽叶子或 math_int 快照变量
  const ty = virExprTy(e);
  if (ty.kind === "math_int") {
    return checkCap(ty.bvBits, "math_int 快照变量");
  }
  if (ty.kind === "int") {
    return { ok: true, bits: ty.signed ? ty.bits : ty.bits + 1 };
  }
  if (ty.kind === "char") {
    return { ok: true, bits: 33 };
  }
  return { ok: false, reason: `规约数学整数通道遇到非整型节点 ${e.kind} (${ty.kind})` };
}

/** 递归校验整棵规约表达式树内所有数学整数子树的动态位宽与合法性（forbidBitwiseInMath 为真时拒绝 mathOnly 子树内嵌套位运算） */
export function validateMathExprTree(
  e: VirExpr,
  forbidBitwiseInMath = false,
  inMath = false,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const curInMath = inMath || isMathExpr(e);
  if (isMathExpr(e)) {
    const r = inferMathBitWidth(e);
    if (!r.ok) return r;
  }
  switch (e.kind) {
    case "int_lit":
    case "math_int":
    case "bool_lit":
    case "char_lit":
    case "var":
    case "opaque_dummy":
      return { ok: true };
    case "unary":
      if (forbidBitwiseInMath && curInMath && e.op === "~") {
        return { ok: false, reason: "规约数学整数子树内不支持按位取反 `~`，失败关闭" };
      }
      return validateMathExprTree(e.operand, forbidBitwiseInMath, curInMath);
    case "binary": {
      if (
        forbidBitwiseInMath &&
        curInMath &&
        (e.op === "&" || e.op === "|" || e.op === "^" || e.op === "<<" || e.op === ">>")
      ) {
        return { ok: false, reason: `规约数学整数子树内不支持位运算符 \`${e.op}\`，失败关闭` };
      }
      if (
        (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
        (e.mathOnly || isMathExpr(e.left) || isMathExpr(e.right))
      ) {
        const l = inferMathBitWidth(e.left);
        if (!l.ok) return l;
        const r = inferMathBitWidth(e.right);
        if (!r.ok) return r;
        const commonW = Math.max(l.bits, r.bits);
        if (commonW > MATH_BV_MAX_WIDTH) {
          return {
            ok: false,
            reason: `规约数学整数比较公共位宽 ${commonW} 位超过安全上限 ${MATH_BV_MAX_WIDTH} 位，失败关闭`,
          };
        }
      }
      const childInMath = e.ty.kind === "bool" ? false : curInMath;
      const lv = validateMathExprTree(e.left, forbidBitwiseInMath, childInMath);
      if (!lv.ok) return lv;
      return validateMathExprTree(e.right, forbidBitwiseInMath, childInMath);
    }
    case "cast":
      return validateMathExprTree(e.operand, forbidBitwiseInMath, curInMath);
    case "int_wrap": {
      const inner = inferMathBitWidth(e.operand);
      if (!inner.ok) return inner;
      if (Math.max(e.ty.bits, inner.bits) > MATH_BV_MAX_WIDTH) {
        return {
          ok: false,
          reason: `规约数学整数显式窄化位宽 ${Math.max(e.ty.bits, inner.bits)} 位超过安全上限 ${MATH_BV_MAX_WIDTH} 位`,
        };
      }
      return validateMathExprTree(e.operand, forbidBitwiseInMath, true);
    }
    case "ite": {
      const c = validateMathExprTree(e.cond, forbidBitwiseInMath, false);
      if (!c.ok) return c;
      const t = validateMathExprTree(e.thenExpr, forbidBitwiseInMath, curInMath);
      if (!t.ok) return t;
      return validateMathExprTree(e.elseExpr, forbidBitwiseInMath, curInMath);
    }
    case "bit_op": {
      if (forbidBitwiseInMath && curInMath) {
        return { ok: false, reason: `规约数学整数子树内不支持位级原语 \`${e.op}\`，失败关闭` };
      }
      for (const a of e.args) {
        const r = validateMathExprTree(a, forbidBitwiseInMath, false);
        if (!r.ok) return r;
      }
      return { ok: true };
    }
    case "adt_ctor":
    case "uf_call": {
      for (const a of e.args) {
        const r = validateMathExprTree(a, forbidBitwiseInMath, false);
        if (!r.ok) return r;
      }
      return { ok: true };
    }
    case "adt_field":
    case "adt_is":
      return validateMathExprTree(e.target, forbidBitwiseInMath, false);
    case "array_select": {
      const a = validateMathExprTree(e.array, forbidBitwiseInMath, false);
      if (!a.ok) return a;
      return validateMathExprTree(e.index, forbidBitwiseInMath, false);
    }
    case "array_store": {
      const a = validateMathExprTree(e.array, forbidBitwiseInMath, false);
      if (!a.ok) return a;
      const i = validateMathExprTree(e.index, forbidBitwiseInMath, false);
      if (!i.ok) return i;
      return validateMathExprTree(e.value, forbidBitwiseInMath, false);
    }
    case "array_const":
      return validateMathExprTree(e.value, forbidBitwiseInMath, false);
  }
}

/** 构造路径局部视图合法区间不变式：0 <= off && 0 <= len && off + len <= rootLen（支持 slice / tuple / option，闭环 F3） */
export function buildViewBoundsExpr(
  valExpr: VirExpr,
  ty: VirType,
  tree: ViewRootTree,
  roots: ReadonlyMap<RootId, VirRootStorage>,
  targetBits: 32 | 64,
): VirExpr | null {
  const isizeTy: VirIntType = { kind: "int", signed: true, bits: targetBits, isPlatform: true };
  const andPair = (a: VirExpr | null, b: VirExpr | null): VirExpr | null => {
    if (a === null) return b;
    if (b === null) return a;
    return { kind: "binary", op: "&&", left: a, right: b, ty: { kind: "bool" } };
  };

  if (ty.kind === "slice" && tree.kind === "slice") {
    const storage = roots.get(tree.root);
    if (storage === undefined) return null;
    const offExpr: VirExpr = {
      kind: "adt_field",
      adtId: VIEW_SLICE_ADT_ID,
      selectorName: VIEW_SLICE_OFF_SEL,
      target: valExpr,
      ty: isizeTy,
    };
    const lenExpr: VirExpr = {
      kind: "adt_field",
      adtId: VIEW_SLICE_ADT_ID,
      selectorName: VIEW_SLICE_LEN_SEL,
      target: valExpr,
      ty: isizeTy,
    };
    const rootLenExpr: VirExpr =
      storage.fixedLen !== undefined
        ? { kind: "int_lit", value: BigInt(storage.fixedLen), ty: isizeTy }
        : { kind: "var", name: storage.lenVar, ty: isizeTy };
    const cOff: VirExpr = {
      kind: "binary",
      op: "<=",
      left: { kind: "math_int", value: 0n },
      right: offExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    const cLen: VirExpr = {
      kind: "binary",
      op: "<=",
      left: { kind: "math_int", value: 0n },
      right: lenExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    const sumOffLen: VirExpr = {
      kind: "binary",
      op: "+",
      left: offExpr,
      right: lenExpr,
      ty: isizeTy,
      mathOnly: true,
    };
    const cSum: VirExpr = {
      kind: "binary",
      op: "<=",
      left: sumOffLen,
      right: rootLenExpr,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    return andPair(andPair(cOff, cLen), cSum);
  }

  if (ty.kind === "tuple" && tree.kind === "tuple" && ty.id !== undefined) {
    let acc: VirExpr | null = null;
    for (let i = 0; i < ty.items.length && i < tree.items.length; i += 1) {
      const elemTy = ty.items[i]!;
      const elemTree = tree.items[i]!;
      const elemExpr: VirExpr = {
        kind: "adt_field",
        adtId: ty.id,
        selectorName: `p${i}_${ty.id}`,
        target: valExpr,
        ty: elemTy,
      };
      acc = andPair(acc, buildViewBoundsExpr(elemExpr, elemTy, elemTree, roots, targetBits));
    }
    return acc;
  }

  if (ty.kind === "option" && tree.kind === "option" && ty.id !== undefined) {
    const innerExpr: VirExpr = {
      kind: "adt_field",
      adtId: ty.id,
      selectorName: `val_${ty.id}`,
      target: valExpr,
      ty: ty.inner,
    };
    const innerBounds = buildViewBoundsExpr(innerExpr, ty.inner, tree.inner, roots, targetBits);
    if (innerBounds === null) return null;
    const isSome: VirExpr = {
      kind: "adt_is",
      adtId: ty.id,
      ctorName: `some_${ty.id}`,
      target: valExpr,
    };
    return {
      kind: "binary",
      op: "||",
      left: { kind: "unary", op: "!", operand: isSome, ty: { kind: "bool" } },
      right: innerBounds,
      ty: { kind: "bool" },
    };
  }

  return null;
}

export interface VirGoal {
  readonly id: string;
  readonly kind: GoalKind;
  readonly span: SourceSpan;
  readonly label: string;
  readonly expr: VirExpr;
  /** 是否在检查后对后续路径追加 assume（设计文档 §4.2：故障目标与归纳/前提检验为 true） */
  readonly assumeAfter: boolean;
}

/** 结构化 VIR 语句（`vir_lower.ts` 产出，`loop_cut.ts` 消解循环与短路为无环 CFG） */
export type VirStmt =
  | { readonly kind: "decl"; readonly name: string; readonly ty: VirType; readonly init: VirExpr; readonly span: SourceSpan; readonly sourceName?: string }
  | { readonly kind: "assign"; readonly target: string; readonly value: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "assert"; readonly goal: VirGoal }
  | { readonly kind: "assume"; readonly expr: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "havoc"; readonly targets: readonly { readonly name: string; readonly ty: VirType }[]; readonly span: SourceSpan }
  | { readonly kind: "if"; readonly cond: VirExpr; readonly thenStmts: readonly VirStmt[]; readonly elseStmts: readonly VirStmt[]; readonly span: SourceSpan }
  | { readonly kind: "block"; readonly stmts: readonly VirStmt[]; readonly span: SourceSpan }
  | {
      readonly kind: "inline_scope";
      readonly retVar: string | null;
      readonly retTy: VirType | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "while";
      readonly condStmts: readonly VirStmt[];
      readonly cond: VirExpr;
      readonly invariants: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[];
      readonly decreases: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[] | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "for_range";
      readonly itemName: string;
      readonly itemTy: VirIntType;
      readonly inclusive: boolean;
      readonly loStmts: readonly VirStmt[];
      readonly lo: VirExpr;
      readonly hiStmts: readonly VirStmt[];
      readonly hi: VirExpr;
      readonly invariants: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[];
      readonly decreases: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[] | null;
      readonly body: readonly VirStmt[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "break"; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly span: SourceSpan }
  | { readonly kind: "return"; readonly value: VirExpr | null; readonly span: SourceSpan };

export interface VirParam {
  readonly name: string;
  readonly ty: VirType;
  readonly mutable: boolean;
  readonly oldName: string | null;
  readonly span: SourceSpan;
}

export interface VirContractItem {
  readonly expr: VirExpr;
  readonly span: SourceSpan;
  readonly label: string;
}

export interface VirFn {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly span: SourceSpan;
  readonly level: VerifyLevel;
  readonly targetBits: 32 | 64;
  readonly params: readonly VirParam[];
  readonly retTy: VirType;
  readonly requires: readonly VirContractItem[];
  readonly ensures: readonly VirContractItem[];
  readonly decreases: readonly VirContractItem[] | null;
  readonly body: readonly VirStmt[];
  readonly tcbEntries: readonly TcbEntry[];
  readonly inlineRecords: readonly InlineRecord[];
  /** 按依赖拓扑序排列的聚合体 ADT 定义表 */
  readonly adtDefs: readonly VirAdtDef[];
  /** 底层序列根存储表（切片形参 / 定长数组 [N]T） */
  readonly roots: readonly VirRootStorage[];
  /** 含视图变量的静态根溯源映射（供 loop_cut 在 Havoc 后重注入路径局部区间不变式） */
  readonly viewVarRoots: ReadonlyMap<string, ViewRootTree>;
  /** 透明元素泛型不透明排序名列表（发射 declare-sort Elem_<name> 0） */
  readonly opaqueParams: readonly string[];
  /** 零公理未解释函数声明表（Elem_T 协议 Trait 方法） */
  readonly ufDecls: readonly VirUfDecl[];
  /** 是否含任何位运算（& | ^ ~ << >> 或位级 P-42 原语），决定整函数是否切换 BitVec（MVP-Q2 = A） */
  readonly usesBitwise: boolean;
  /** 变量名 -> 源码变量名映射（供反例解码还原） */
  readonly sourceNames: ReadonlyMap<string, string>;
}

// ============================================================================
// 无环 CFG 表示（`loop_cut.ts` 产出，`vcgen.ts` 消费）
// ============================================================================

export type VirCfgOp =
  | { readonly kind: "assign"; readonly target: string; readonly ty: VirType; readonly value: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "havoc"; readonly target: string; readonly ty: VirType; readonly span: SourceSpan }
  | { readonly kind: "assume"; readonly expr: VirExpr; readonly span: SourceSpan }
  | { readonly kind: "assert"; readonly goal: VirGoal };

export type VirCfgTerm =
  | { readonly kind: "goto"; readonly target: string }
  | { readonly kind: "branch"; readonly cond: VirExpr; readonly thenTarget: string; readonly elseTarget: string }
  | { readonly kind: "halt"; readonly isFnNormalReturn?: boolean };

export interface VirCfgBlock {
  readonly id: string;
  readonly ops: readonly VirCfgOp[];
  readonly term: VirCfgTerm;
}

/** 循环剪切元数据（供 FVM-5 RC5 发散豁免判定与 FV_VACUOUS_LOOP_BODY 循环体空洞检测使用） */
export interface VirLoopMeta {
  readonly span: SourceSpan;
  readonly bodyBlockId: string;
  readonly exitMergeBlockId: string;
  readonly hasUserInvariant: boolean;
  readonly isConstBound: boolean;
}

export interface VirCfg {
  readonly fn: VirFn;
  readonly entry: string;
  /** 拓扑有序（每个块的所有前驱均排在其前）的无环基本块列表 */
  readonly blocks: readonly VirCfgBlock[];
  /** entry_0 中属于入口初始化/pub struct_invariant/requires 前缀的 op 数量 */
  readonly entryAfterRequiresOpCount: number;
  /** 入口前缀切分是否严格落在单一 entry 块且完整匹配全部 requires（失败关闭标记） */
  readonly entryPrefixValid: boolean;
  /** 剪切后各循环的关键块 ID 与属性元数据 */
  readonly loops: readonly VirLoopMeta[];
}
