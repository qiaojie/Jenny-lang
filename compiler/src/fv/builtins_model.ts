// ============================================================================
// fv/builtins_model —— 单一封闭（规范 R17）内建与 P-42 原语建模表（FVM-3b；闭环 MM6）
//
// 严格从 library/builtin/*.jni -> sema/builtins.gen.ts#BUILTIN_METHODS_RAW 校对：
//   - 共 373 个已核验键（单测反向核验 100% 存在于 BUILTIN_METHODS_RAW，且禁止不存在的
//     saturating_neg 等手写误拼键）；
//   - 序列/视图原语（17 键）：[]T / mut []T / [N]T 的 len/is_empty/slice/slice_mut/
//     split_at_mut/swap/as_slice/as_mut_slice/get_opt；
//   - char 标量原语（6 键）：from_u32 / len_utf8 / is_ascii*（自 vir_call.ts 迁入）；
//   - P-42 整数算术与位原语（350 键）：算术类默认保持 Int 档（同时兼容 BitVec 档），
//     位移/循环移位/位计数自动置 ctx.usesBitwise = true 切入整函数 BitVec 档（MVP-Q2）；
//   - 任何未入表内建调用一律失败关闭报 FV_UNSUPPORTED_CONSTRUCT。
//
// 仅依赖 core/ast.ts、frontend/span.ts 与 fv/{types,vir,adt,vir_ctx,views}.ts，
// 零模块级可变状态（全部表均为只读常量，E37 / E43 第 9 条合规）。
// ============================================================================

import type { CallExpr } from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  FvLowerError,
  isVirIntType,
  optionAdtIds,
  registerOptionAdt,
  registerTupleAdt,
  tupleAdtIds,
} from "./adt.ts";
import {
  type FnLowerCtx,
  coerceExprToType,
  isizeType,
  rejectMathExprForFixedWidth,
} from "./vir_ctx.ts";
import {
  lowerAsSliceOp,
  lowerViewGetOpt,
  lowerViewSliceOp,
  lowerViewSplitAtMut,
  lowerViewSwap,
  resolveSeqTarget,
} from "./views.ts";
import {
  type IntWidth,
  type VirBitOpKind,
  type VirExpr,
  type VirIntType,
  type VirStmt,
  type VirType,
  intTypeBounds,
  virExprTy,
} from "./vir.ts";

// ============================================================================
// 1. 封闭建模表清单（单一常量表，供单测反向校对 sema/builtins.gen.ts）
// ============================================================================

const INT_ALL_HOSTS = ["i8", "i16", "i32", "i64", "isize", "u8", "u16", "u32", "u64", "usize"] as const;
const INT_SIGNED_HOSTS = ["i8", "i16", "i32", "i64", "isize"] as const;
const INT_UNSIGNED_HOSTS = ["u8", "u16", "u32", "u64", "usize"] as const;

const P42_ALL_INT_OPS = [
  "checked_add",
  "checked_sub",
  "checked_mul",
  "checked_div",
  "checked_rem",
  "checked_neg",
  "checked_shl",
  "checked_shr",
  "wrapping_add",
  "wrapping_sub",
  "wrapping_mul",
  "wrapping_neg",
  "wrapping_shl",
  "wrapping_shr",
  "saturating_add",
  "saturating_sub",
  "saturating_mul",
  "overflowing_add",
  "overflowing_sub",
  "overflowing_mul",
  "overflowing_neg",
  "overflowing_shl",
  "overflowing_shr",
  "rotate_left",
  "rotate_right",
  "count_ones",
  "count_zeros",
  "leading_zeros",
  "trailing_zeros",
  "leading_ones",
  "trailing_ones",
] as const;

const P42_SIGNED_OPS = [
  "checked_abs",
  "wrapping_abs",
  "saturating_abs",
  "overflowing_abs",
  "unsigned_abs",
] as const;

const P42_UNSIGNED_OPS = [
  "widening_mul",
  "carrying_add",
  "borrowing_sub",
] as const;

const SEQ_AND_CHAR_KEYS = [
  "[]T.len",
  "[]T.is_empty",
  "[]T.slice",
  "[]T.get_opt",
  "mut []T.len",
  "mut []T.is_empty",
  "mut []T.as_slice",
  "mut []T.slice",
  "mut []T.slice_mut",
  "mut []T.split_at_mut",
  "mut []T.get_opt",
  "mut []T.swap",
  "[N]T.len",
  "[N]T.as_slice",
  "[N]T.as_mut_slice",
  "[N]T.get_opt",
  "[N]T.swap",
  "char.from_u32",
  "char.len_utf8",
  "char.is_ascii",
  "char.is_ascii_digit",
  "char.is_ascii_alphabetic",
  "char.is_ascii_whitespace",
] as const;

export const CLOSED_BUILTIN_MODEL_KEYS: readonly string[] = [
  ...SEQ_AND_CHAR_KEYS,
  ...INT_ALL_HOSTS.flatMap((h) => P42_ALL_INT_OPS.map((op) => `${h}.${op}`)),
  ...INT_SIGNED_HOSTS.flatMap((h) => P42_SIGNED_OPS.map((op) => `${h}.${op}`)),
  ...INT_UNSIGNED_HOSTS.flatMap((h) => P42_UNSIGNED_OPS.map((op) => `${h}.${op}`)),
];

export const CLOSED_BUILTIN_MODEL_SET: ReadonlySet<string> = new Set(CLOSED_BUILTIN_MODEL_KEYS);

const INT_HOST_SPECS: Readonly<Record<string, { readonly signed: boolean; readonly bits: IntWidth | "ptr" }>> = {
  i8: { signed: true, bits: 8 },
  i16: { signed: true, bits: 16 },
  i32: { signed: true, bits: 32 },
  i64: { signed: true, bits: 64 },
  isize: { signed: true, bits: "ptr" },
  u8: { signed: false, bits: 8 },
  u16: { signed: false, bits: 16 },
  u32: { signed: false, bits: 32 },
  u64: { signed: false, bits: 64 },
  usize: { signed: false, bits: "ptr" },
};

// ============================================================================
// 2. 纯表达式构建辅助（char 与 P-42 整数公式）
// ============================================================================

function charToU32Expr(ch: VirExpr): VirExpr {
  const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };
  return { kind: "cast", operand: ch, fromTy: { kind: "char" }, toTy: u32Ty, ty: u32Ty };
}

function u32Const(n: number): VirExpr {
  return { kind: "int_lit", value: BigInt(n), ty: { kind: "int", signed: false, bits: 32 } };
}

function u32Bin(op: "==" | "<=" | "<" | ">=" | ">", l: VirExpr, r: VirExpr): VirExpr {
  return { kind: "binary", op, left: l, right: r, ty: { kind: "bool" } };
}

function makeSomeNone(cond: VirExpr, val: VirExpr, innerTy: VirType, ctx: FnLowerCtx): VirExpr {
  const optTy = registerOptionAdt(innerTy, ctx.adtState);
  const ids = optionAdtIds(innerTy);
  return {
    kind: "ite",
    cond,
    thenExpr: { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.someCtor, args: [val], ty: optTy },
    elseExpr: { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy },
    ty: optTy,
  };
}

function makePairTuple(a: VirExpr, b: VirExpr, ctx: FnLowerCtx): VirExpr {
  const aTy = virExprTy(a);
  const bTy = virExprTy(b);
  const tupTy = registerTupleAdt([aTy, bTy], ctx.adtState);
  const ids = tupleAdtIds([aTy, bTy]);
  return {
    kind: "adt_ctor",
    adtId: ids.adtId,
    ctorName: ids.ctorName,
    args: [a, b],
    ty: tupTy,
  };
}

function mathBin(op: "+" | "-" | "*", l: VirExpr, r: VirExpr, ty: VirIntType): VirExpr {
  return { kind: "binary", op, left: l, right: r, ty, mathOnly: true };
}

function mathCmp(op: "<" | "<=" | ">" | ">=" | "==" | "!=", l: VirExpr, r: VirExpr): VirExpr {
  return { kind: "binary", op, left: l, right: r, ty: { kind: "bool" }, mathOnly: true };
}

function inIntRangePred(mathVal: VirExpr, ty: VirIntType): VirExpr {
  const [minV, maxV] = intTypeBounds(ty);
  return {
    kind: "binary",
    op: "&&",
    left: mathCmp("<=", { kind: "math_int", value: minV }, mathVal),
    right: mathCmp("<=", mathVal, { kind: "math_int", value: maxV }),
    ty: { kind: "bool" },
  };
}

function wrapMathExpr(mathVal: VirExpr, ty: VirIntType): VirExpr {
  return { kind: "int_wrap", operand: mathVal, ty };
}

// ============================================================================
// 3. char 纯标量内建降级
// ============================================================================

function lowerCharBuiltin(e: CallExpr, methodName: string, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };

  if (methodName === "from_u32") {
    if (e.args.length !== 1) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "char.from_u32 期望 1 个 u32 实参", e.span);
    }
    const rawArg = ctx.ops.lowerExpr(e.args[0]!.value, out, ctx);
    rejectMathExprForFixedWidth(rawArg, "char.from_u32 实参", e.args[0]!.span);
    const v = coerceExprToType(rawArg, u32Ty, e.args[0]!.span, ctx);
    const loRange = u32Bin("<=", v, u32Const(0xd7ff));
    const hiRange: VirExpr = {
      kind: "binary",
      op: "&&",
      left: u32Bin("<=", u32Const(0xe000), v),
      right: u32Bin("<=", v, u32Const(0x10ffff)),
      ty: { kind: "bool" },
    };
    const valid: VirExpr = { kind: "binary", op: "||", left: loRange, right: hiRange, ty: { kind: "bool" } };
    const asChar: VirExpr = { kind: "cast", operand: v, fromTy: u32Ty, toTy: { kind: "char" }, ty: { kind: "char" } };
    return makeSomeNone(valid, asChar, { kind: "char" }, ctx);
  }

  if (e.callee.kind !== "FieldExpr") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内建方法 \`char.${methodName}\` 缺少接收者`, e.span);
  }
  const recvVal = ctx.ops.lowerExpr(e.callee.target, out, ctx);
  if (virExprTy(recvVal).kind !== "char") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内建方法 \`char.${methodName}\` 接收者非 char`, e.span);
  }
  const u = charToU32Expr(recvVal);

  if (methodName === "len_utf8" && e.args.length === 0) {
    const isizeTy = isizeType(ctx);
    const lit = (n: bigint): VirExpr => ({ kind: "int_lit", value: n, ty: isizeTy });
    return {
      kind: "ite",
      cond: u32Bin("<=", u, u32Const(0x7f)),
      thenExpr: lit(1n),
      elseExpr: {
        kind: "ite",
        cond: u32Bin("<=", u, u32Const(0x7ff)),
        thenExpr: lit(2n),
        elseExpr: {
          kind: "ite",
          cond: u32Bin("<=", u, u32Const(0xffff)),
          thenExpr: lit(3n),
          elseExpr: lit(4n),
          ty: isizeTy,
        },
        ty: isizeTy,
      },
      ty: isizeTy,
    };
  }
  if (methodName === "is_ascii" && e.args.length === 0) {
    return u32Bin("<=", u, u32Const(0x7f));
  }
  if (methodName === "is_ascii_digit" && e.args.length === 0) {
    return {
      kind: "binary",
      op: "&&",
      left: u32Bin("<=", u32Const(0x30), u),
      right: u32Bin("<=", u, u32Const(0x39)),
      ty: { kind: "bool" },
    };
  }
  if (methodName === "is_ascii_alphabetic" && e.args.length === 0) {
    const upper: VirExpr = {
      kind: "binary",
      op: "&&",
      left: u32Bin("<=", u32Const(0x41), u),
      right: u32Bin("<=", u, u32Const(0x5a)),
      ty: { kind: "bool" },
    };
    const lower: VirExpr = {
      kind: "binary",
      op: "&&",
      left: u32Bin("<=", u32Const(0x61), u),
      right: u32Bin("<=", u, u32Const(0x7a)),
      ty: { kind: "bool" },
    };
    return { kind: "binary", op: "||", left: upper, right: lower, ty: { kind: "bool" } };
  }
  if (methodName === "is_ascii_whitespace" && e.args.length === 0) {
    const codes = [0x09, 0x0a, 0x0c, 0x0d, 0x20];
    let acc: VirExpr = u32Bin("==", u, u32Const(codes[0]!));
    for (let i = 1; i < codes.length; i += 1) {
      acc = { kind: "binary", op: "||", left: acc, right: u32Bin("==", u, u32Const(codes[i]!)), ty: { kind: "bool" } };
    }
    return acc;
  }

  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `不支持的 char 内建调用 \`char.${methodName}\``, e.span);
}

// ============================================================================
// 4. P-42 整数原语降级（严格对齐规范 R02 §1.3 第 4 条与 jrt.ts:10713-10931）
// ============================================================================

function lowerIntP42Builtin(
  e: CallExpr,
  host: string,
  op: string,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  if (e.callee.kind !== "FieldExpr") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内建方法 \`${host}.${op}\` 缺少接收者`, e.span);
  }
  const spec = INT_HOST_SPECS[host]!;
  const ty: VirIntType =
    spec.bits === "ptr"
      ? { kind: "int", signed: spec.signed, bits: ctx.targetBits, isPlatform: true }
      : { kind: "int", signed: spec.signed, bits: spec.bits };
  const [minV, maxV] = intTypeBounds(ty);
  const bitsBig = BigInt(ty.bits);
  const u32Ty: VirIntType = { kind: "int", signed: false, bits: 32 };

  const rawA = ctx.ops.lowerExpr(e.callee.target, out, ctx);
  rejectMathExprForFixedWidth(rawA, `${host}.${op} 接收者`, e.callee.target.span);
  const a = coerceExprToType(rawA, ty, e.callee.target.span, ctx);
  const arg0Int = (): VirExpr => {
    if (e.args.length !== 1) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.${op} 期望 1 个实参`, e.span);
    const raw = ctx.ops.lowerExpr(e.args[0]!.value, out, ctx);
    rejectMathExprForFixedWidth(raw, `${host}.${op} 实参`, e.args[0]!.span);
    return coerceExprToType(raw, ty, e.args[0]!.span, ctx);
  };
  const arg0U32 = (): VirExpr => {
    if (e.args.length !== 1) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.${op} 期望 1 个 u32 移位实参`, e.span);
    const raw = ctx.ops.lowerExpr(e.args[0]!.value, out, ctx);
    rejectMathExprForFixedWidth(raw, `${host}.${op} 移位实参`, e.args[0]!.span);
    return coerceExprToType(raw, u32Ty, e.args[0]!.span, ctx);
  };

  // --- 4a. 算术类（保持 Int 档，同时兼容 BitVec 档）---
  if (op === "checked_add" || op === "checked_sub" || op === "checked_mul") {
    const bin = op === "checked_add" ? "+" : op === "checked_sub" ? "-" : "*";
    const b = arg0Int();
    const m = mathBin(bin, a, b, ty);
    const res: VirExpr = { kind: "binary", op: bin, left: a, right: b, ty };
    return makeSomeNone(inIntRangePred(m, ty), res, ty, ctx);
  }

  if (op === "checked_div" || op === "checked_rem") {
    const bin = op === "checked_div" ? "/" : "%";
    const b = arg0Int();
    const nonZero: VirExpr = { kind: "binary", op: "!=", left: b, right: { kind: "int_lit", value: 0n, ty }, ty: { kind: "bool" } };
    let ok: VirExpr = nonZero;
    if (ty.signed) {
      const isMinNeg1: VirExpr = {
        kind: "binary",
        op: "&&",
        left: { kind: "binary", op: "==", left: a, right: { kind: "int_lit", value: minV, ty }, ty: { kind: "bool" } },
        right: { kind: "binary", op: "==", left: b, right: { kind: "int_lit", value: -1n, ty }, ty: { kind: "bool" } },
        ty: { kind: "bool" },
      };
      ok = { kind: "binary", op: "&&", left: nonZero, right: { kind: "unary", op: "!", operand: isMinNeg1, ty: { kind: "bool" } }, ty: { kind: "bool" } };
    }
    const res: VirExpr = { kind: "binary", op: bin, left: a, right: b, ty };
    return makeSomeNone(ok, res, ty, ctx);
  }

  if (op === "checked_neg") {
    if (e.args.length !== 0) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.checked_neg 不接受实参`, e.span);
    if (ty.signed) {
      const ok: VirExpr = { kind: "binary", op: "!=", left: a, right: { kind: "int_lit", value: minV, ty }, ty: { kind: "bool" } };
      return makeSomeNone(ok, { kind: "unary", op: "-", operand: a, ty }, ty, ctx);
    }
    // 无符号 checked_neg：仅 0 不溢出（规范 R02 §1.3 / jrt.ts:10765）
    const isZero: VirExpr = { kind: "binary", op: "==", left: a, right: { kind: "int_lit", value: 0n, ty }, ty: { kind: "bool" } };
    return makeSomeNone(isZero, { kind: "int_lit", value: 0n, ty }, ty, ctx);
  }

  if (op === "wrapping_add" || op === "wrapping_sub" || op === "wrapping_mul") {
    const bin = op === "wrapping_add" ? "+" : op === "wrapping_sub" ? "-" : "*";
    const b = arg0Int();
    return wrapMathExpr(mathBin(bin, a, b, ty), ty);
  }

  if (op === "wrapping_neg") {
    if (e.args.length !== 0) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.wrapping_neg 不接受实参`, e.span);
    return wrapMathExpr(mathBin("-", { kind: "math_int", value: 0n }, a, ty), ty);
  }

  if (op === "saturating_add" || op === "saturating_sub" || op === "saturating_mul") {
    const bin = op === "saturating_add" ? "+" : op === "saturating_sub" ? "-" : "*";
    const b = arg0Int();
    const m = mathBin(bin, a, b, ty);
    const wrapped: VirExpr = { kind: "binary", op: bin, left: a, right: b, ty };
    return {
      kind: "ite",
      cond: mathCmp("<", m, { kind: "math_int", value: minV }),
      thenExpr: { kind: "int_lit", value: minV, ty },
      elseExpr: {
        kind: "ite",
        cond: mathCmp(">", m, { kind: "math_int", value: maxV }),
        thenExpr: { kind: "int_lit", value: maxV, ty },
        elseExpr: wrapped,
        ty,
      },
      ty,
    };
  }

  if (op === "overflowing_add" || op === "overflowing_sub" || op === "overflowing_mul") {
    const bin = op === "overflowing_add" ? "+" : op === "overflowing_sub" ? "-" : "*";
    const b = arg0Int();
    const m = mathBin(bin, a, b, ty);
    const wrapped = wrapMathExpr(m, ty);
    const ov: VirExpr = { kind: "unary", op: "!", operand: inIntRangePred(m, ty), ty: { kind: "bool" } };
    return makePairTuple(wrapped, ov, ctx);
  }

  if (op === "overflowing_neg") {
    if (e.args.length !== 0) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.overflowing_neg 不接受实参`, e.span);
    const wrapped = wrapMathExpr(mathBin("-", { kind: "math_int", value: 0n }, a, ty), ty);
    const ov: VirExpr = ty.signed
      ? { kind: "binary", op: "==", left: a, right: { kind: "int_lit", value: minV, ty }, ty: { kind: "bool" } }
      : { kind: "binary", op: "!=", left: a, right: { kind: "int_lit", value: 0n, ty }, ty: { kind: "bool" } };
    return makePairTuple(wrapped, ov, ctx);
  }

  if (op === "checked_abs" || op === "wrapping_abs" || op === "saturating_abs" || op === "overflowing_abs" || op === "unsigned_abs") {
    if (!ty.signed || e.args.length !== 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.${op} 仅支持无参有符号整数`, e.span);
    }
    const isMin: VirExpr = { kind: "binary", op: "==", left: a, right: { kind: "int_lit", value: minV, ty }, ty: { kind: "bool" } };
    const isNeg: VirExpr = { kind: "binary", op: "<", left: a, right: { kind: "int_lit", value: 0n, ty }, ty: { kind: "bool" } };
    const negA: VirExpr = { kind: "unary", op: "-", operand: a, ty };
    const absNormal: VirExpr = { kind: "ite", cond: isNeg, thenExpr: negA, elseExpr: a, ty };
    if (op === "checked_abs") {
      return makeSomeNone({ kind: "unary", op: "!", operand: isMin, ty: { kind: "bool" } }, absNormal, ty, ctx);
    }
    if (op === "wrapping_abs") {
      return { kind: "ite", cond: isMin, thenExpr: { kind: "int_lit", value: minV, ty }, elseExpr: absNormal, ty };
    }
    if (op === "saturating_abs") {
      return { kind: "ite", cond: isMin, thenExpr: { kind: "int_lit", value: maxV, ty }, elseExpr: absNormal, ty };
    }
    if (op === "overflowing_abs") {
      const wrapped: VirExpr = { kind: "ite", cond: isMin, thenExpr: { kind: "int_lit", value: minV, ty }, elseExpr: absNormal, ty };
      return makePairTuple(wrapped, isMin, ctx);
    }
    // unsigned_abs -> UnsignedSelf（isize -> usize）
    const uTy: VirIntType = {
      kind: "int",
      signed: false,
      bits: ty.bits,
      ...(ty.isPlatform ? { isPlatform: true } : {}),
    };
    const mathAbs: VirExpr = {
      kind: "ite",
      cond: isNeg,
      thenExpr: mathBin("-", { kind: "math_int", value: 0n }, a, ty),
      elseExpr: a,
      ty,
    };
    return wrapMathExpr(mathAbs, uTy);
  }

  if (op === "widening_mul") {
    if (ty.signed) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.widening_mul 仅支持无符号整数`, e.span);
    const b = arg0Int();
    const lo: VirExpr = { kind: "bit_op", op: "widening_mul_lo", args: [a, b], ty };
    const hi: VirExpr = { kind: "bit_op", op: "widening_mul_hi", args: [a, b], ty };
    return makePairTuple(lo, hi, ctx);
  }

  if (op === "carrying_add" || op === "borrowing_sub") {
    if (ty.signed || e.args.length !== 2) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.${op} 期望无符号整数与 2 个实参`, e.span);
    }
    const rawB = ctx.ops.lowerExpr(e.args[0]!.value, out, ctx);
    rejectMathExprForFixedWidth(rawB, `${host}.${op} 实参`, e.args[0]!.span);
    const b = coerceExprToType(rawB, ty, e.args[0]!.span, ctx);
    const cFlag = ctx.ops.lowerExpr(e.args[1]!.value, out, ctx);
    const cInt: VirExpr = {
      kind: "ite",
      cond: cFlag,
      thenExpr: { kind: "math_int", value: 1n },
      elseExpr: { kind: "math_int", value: 0n },
      ty,
    };
    if (op === "carrying_add") {
      const sum = mathBin("+", mathBin("+", a, b, ty), cInt, ty);
      return makePairTuple(wrapMathExpr(sum, ty), mathCmp(">", sum, { kind: "math_int", value: maxV }), ctx);
    }
    const diff = mathBin("-", mathBin("-", a, b, ty), cInt, ty);
    return makePairTuple(wrapMathExpr(diff, ty), mathCmp("<", diff, { kind: "math_int", value: 0n }), ctx);
  }

  // --- 4b. 位级原语（自动置 ctx.usesBitwise = true 切入整函数 BitVec 档，MVP-Q2 = A）---
  if (
    op === "checked_shl" ||
    op === "checked_shr" ||
    op === "wrapping_shl" ||
    op === "wrapping_shr" ||
    op === "overflowing_shl" ||
    op === "overflowing_shr"
  ) {
    ctx.usesBitwise = true;
    const rhs = arg0U32();
    const shOp = op.endsWith("_shl") ? "<<" : ">>";
    const inRange: VirExpr = { kind: "binary", op: "<", left: rhs, right: { kind: "int_lit", value: bitsBig, ty: u32Ty }, ty: { kind: "bool" } };
    const maskedRhs: VirExpr = { kind: "binary", op: "&", left: rhs, right: { kind: "int_lit", value: bitsBig - 1n, ty: u32Ty }, ty: u32Ty };
    if (op === "checked_shl" || op === "checked_shr") {
      const shifted: VirExpr = { kind: "binary", op: shOp, left: a, right: rhs, ty };
      return makeSomeNone(inRange, shifted, ty, ctx);
    }
    const wrappedShift: VirExpr = { kind: "binary", op: shOp, left: a, right: maskedRhs, ty };
    if (op === "wrapping_shl" || op === "wrapping_shr") {
      return wrappedShift;
    }
    const ov: VirExpr = { kind: "unary", op: "!", operand: inRange, ty: { kind: "bool" } };
    return makePairTuple(wrappedShift, ov, ctx);
  }

  if (op === "rotate_left" || op === "rotate_right") {
    ctx.usesBitwise = true;
    const n = arg0U32();
    const bitOp: VirBitOpKind = op === "rotate_left" ? "rotl" : "rotr";
    return { kind: "bit_op", op: bitOp, args: [a, n], ty };
  }

  if (
    op === "leading_zeros" ||
    op === "trailing_zeros" ||
    op === "leading_ones" ||
    op === "trailing_ones" ||
    op === "count_ones" ||
    op === "count_zeros"
  ) {
    if (e.args.length !== 0) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `${host}.${op} 不接受实参`, e.span);
    ctx.usesBitwise = true;
    const opMap: Readonly<Record<string, VirBitOpKind>> = {
      leading_zeros: "clz",
      trailing_zeros: "ctz",
      leading_ones: "clo",
      trailing_ones: "cto",
      count_ones: "popcnt",
    };
    const isizeTy = isizeType(ctx);
    if (op === "count_zeros") {
      const ones: VirExpr = { kind: "bit_op", op: "popcnt", args: [a], ty: isizeTy };
      return { kind: "binary", op: "-", left: { kind: "int_lit", value: bitsBig, ty: isizeTy }, right: ones, ty: isizeTy };
    }
    return { kind: "bit_op", op: opMap[op]!, args: [a], ty: isizeTy };
  }

  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `未建模的整数内建 \`${host}.${op}\``, e.span);
}

// ============================================================================
// 5. 公共单一入口：封闭（规范 R17）内建调用分派
// ============================================================================

export function lowerClosedBuiltinCall(
  e: CallExpr,
  label: string,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  if (!CLOSED_BUILTIN_MODEL_SET.has(label)) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `内建方法 \`${label}\` 未纳入 Phase 1 封闭 R17 建模表（设计卡 FC-10 失败关闭）`,
      e.span,
    );
  }

  // 1. char 标量内建
  if (label.startsWith("char.")) {
    return lowerCharBuiltin(e, label.slice("char.".length), out, ctx);
  }

  // 2. 序列与视图内建（[]T / mut []T / [N]T）
  if (label.startsWith("[]T.") || label.startsWith("mut []T.") || label.startsWith("[N]T.")) {
    if (e.callee.kind !== "FieldExpr") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `序列内建 \`${label}\` 缺少接收者`, e.span);
    }
    const dot = label.lastIndexOf(".");
    const method = label.slice(dot + 1);
    const recv = e.callee.target;

    if (method === "len" && e.args.length === 0) {
      return resolveSeqTarget(recv, out, ctx).len;
    }
    if (method === "is_empty" && e.args.length === 0) {
      const seq = resolveSeqTarget(recv, out, ctx);
      const isizeTy = isizeType(ctx);
      return {
        kind: "binary",
        op: "==",
        left: seq.len,
        right: { kind: "int_lit", value: 0n, ty: isizeTy },
        ty: { kind: "bool" },
      };
    }
    if (method === "as_slice" && e.args.length === 0) {
      return lowerAsSliceOp(recv, false, e.span, out, ctx);
    }
    if (method === "as_mut_slice" && e.args.length === 0) {
      return lowerAsSliceOp(recv, true, e.span, out, ctx);
    }
    if (method === "slice" && e.args.length === 2) {
      return lowerViewSliceOp(recv, e.args[0]!.value, e.args[1]!.value, false, e.span, out, ctx);
    }
    if (method === "slice_mut" && e.args.length === 2) {
      return lowerViewSliceOp(recv, e.args[0]!.value, e.args[1]!.value, true, e.span, out, ctx);
    }
    if (method === "split_at_mut" && e.args.length === 1) {
      return lowerViewSplitAtMut(recv, e.args[0]!.value, e.span, out, ctx);
    }
    if (method === "swap" && e.args.length === 2) {
      return lowerViewSwap(recv, e.args[0]!.value, e.args[1]!.value, e.span, out, ctx);
    }
    if (method === "get_opt" && e.args.length === 1) {
      return lowerViewGetOpt(recv, e.args[0]!.value, e.span, out, ctx);
    }
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `序列内建 \`${label}\` 实参数量不匹配`, e.span);
  }

  // 3. P-42 整数原语
  const dot = label.indexOf(".");
  if (dot > 0) {
    const host = label.slice(0, dot);
    const op = label.slice(dot + 1);
    if (INT_HOST_SPECS[host] !== undefined) {
      return lowerIntP42Builtin(e, host, op, out, ctx);
    }
  }

  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `未处理的内建键 \`${label}\``, e.span);
}
