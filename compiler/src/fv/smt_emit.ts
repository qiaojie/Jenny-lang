// ============================================================================
// fv/smt_emit —— Passive-SSA → SMT-LIB2 编码器（FVM-2/3a；设计文档 §5.1–§5.2）
//
// 双档编码（MVP-Q2 = A）：
//   1. 默认 Int 档：头部发射 (set-logic ALL)，拓扑有序 declare-datatype，定义精确无量词
//      向零截断除法/取余 jn_tdiv / jn_trem，窄化 .as<U>() 用常量模 2^W 精确截断；
//   2. BitVec 档（函数含 & | ^ ~ << >> 时整函数自动切换）：
//      整型按真实位宽 (_ BitVec W)、char 按 (_ BitVec 32) 编码，聚合体字段同样按位宽生成
//      declare-datatype（绝不混用 Int 与 BitVec）；
//   3. S6 递归范围约束：对所有 enforceRange 变量（入参、havoc、调用返回值/mut 实参），
//      递归对整型（Int 档）与 char（Int/BitVec 双档 Unicode 标量域 0..=0xD7FF ∪ 0xE000..=0x10FFFF）
//      及其嵌套 struct/enum/T?/元组字段注入精确值域断言。
//
// 仅依赖 fv/{types,vir,vcgen}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { SmtEncodingMode } from "./types.ts";
import {
  MATH_BV_MAX_WIDTH,
  VIEW_SLICE_ADT_ID,
  type VirAdtDef,
  type VirExpr,
  type VirIntType,
  type VirType,
  inferMathBitWidth,
  intTypeBounds,
  isMathExpr,
  virExprTy,
} from "./vir.ts";
import type { PassiveVcProgram, VcGoalQuery } from "./vcgen.ts";

export interface EmittedSmtGoal {
  readonly goal: VcGoalQuery;
  /** (assert (and reach_g (not <g.expr>))) */
  readonly assertionLine: string;
}

export interface EmittedSmtScript {
  readonly encoding: SmtEncodingMode;
  readonly preambleLines: readonly string[];
  readonly goals: readonly EmittedSmtGoal[];
}

function intLitSmt(v: bigint): string {
  return v < 0n ? `(- ${(-v).toString(10)})` : v.toString(10);
}

function bvConstSmt(v: bigint, width: number): string {
  const mask = (1n << BigInt(width)) - 1n;
  const u = v & mask;
  return `(_ bv${u.toString(10)} ${width})`;
}

function sanitizeSortSuffix(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, "_");
}

function sortOfType(ty: VirType, mode: SmtEncodingMode, targetBits: 32 | 64): string {
  switch (ty.kind) {
    case "bool":
    case "unit":
      return "Bool";
    case "never":
      throw new Error("内部错误：never 仅允许作为顶层函数返回类型，不应声明 SMT 变量");
    case "int":
      return mode === "bitvec" ? `(_ BitVec ${ty.bits})` : "Int";
    case "math_int":
      return mode === "bitvec" ? `(_ BitVec ${ty.bvBits})` : "Int";
    case "char":
      return mode === "bitvec" ? "(_ BitVec 32)" : "Int";
    case "slice":
      return VIEW_SLICE_ADT_ID;
    case "array":
    case "array_storage": {
      const idxSort = mode === "bitvec" ? `(_ BitVec ${targetBits})` : "Int";
      return `(Array ${idxSort} ${sortOfType(ty.elem, mode, targetBits)})`;
    }
    case "opaque_param":
      return `Elem_${sanitizeSortSuffix(ty.name)}`;
    case "struct":
    case "enum":
      return ty.id;
    case "option":
      if (ty.id !== undefined) return ty.id;
      throw new Error("内部错误：VirOptionType 缺少规范 ADT id");
    case "tuple":
      if (ty.id !== undefined) return ty.id;
      throw new Error("内部错误：VirTupleType 缺少规范 ADT id");
  }
}

function isIntType(ty: VirType): ty is VirIntType {
  return ty.kind === "int";
}

function emitAdtDeclaration(def: VirAdtDef, mode: SmtEncodingMode, targetBits: 32 | 64): string {
  const ctors = def.ctors.map((c) => {
    if (c.fields.length === 0) return `(${c.ctorName})`;
    const fields = c.fields.map((f) => `(${f.selectorName} ${sortOfType(f.ty, mode, targetBits)})`).join(" ");
    return `(${c.ctorName} ${fields})`;
  });
  return `(declare-datatype ${def.id} (${ctors.join(" ")}))`;
}

/** 递归合成整型（Int 档）与 char（Int/BitVec 双档 Unicode 标量值域）及嵌套 ADT 字段的范围约束（封堵 S6） */
function emitTypeRangeConstraint(
  smtExpr: string,
  ty: VirType,
  mode: SmtEncodingMode,
  adtDefMap: ReadonlyMap<string, VirAdtDef>,
): string | null {
  switch (ty.kind) {
    case "int": {
      if (mode !== "int") return null;
      const [minV, maxV] = intTypeBounds(ty);
      return `(and (<= ${intLitSmt(minV)} ${smtExpr}) (<= ${smtExpr} ${intLitSmt(maxV)}))`;
    }
    case "char": {
      // Unicode 标量值域：0x0000..=0xD7FF (55295) ∪ 0xE000 (57344)..=0x10FFFF (1114111)
      if (mode === "bitvec") {
        return `(or (bvule ${smtExpr} (_ bv55295 32)) (and (bvule (_ bv57344 32) ${smtExpr}) (bvule ${smtExpr} (_ bv1114111 32))))`;
      }
      return `(or (and (<= 0 ${smtExpr}) (<= ${smtExpr} 55295)) (and (<= 57344 ${smtExpr}) (<= ${smtExpr} 1114111)))`;
    }
    case "struct":
    case "tuple": {
      const id = ty.kind === "struct" ? ty.id : ty.id;
      const def = id !== undefined ? adtDefMap.get(id) : undefined;
      const ctor = def?.ctors[0];
      if (ctor === undefined) return null;
      const parts: string[] = [];
      for (const f of ctor.fields) {
        const sub = emitTypeRangeConstraint(`(${f.selectorName} ${smtExpr})`, f.ty, mode, adtDefMap);
        if (sub !== null) parts.push(sub);
      }
      if (parts.length === 0) return null;
      return parts.length === 1 ? parts[0]! : `(and ${parts.join(" ")})`;
    }
    case "option":
    case "enum": {
      const id = ty.kind === "enum" ? ty.id : ty.id;
      const def = id !== undefined ? adtDefMap.get(id) : undefined;
      if (def === undefined) return null;
      const parts: string[] = [];
      for (const ctor of def.ctors) {
        if (ctor.fields.length === 0) continue;
        const fParts: string[] = [];
        for (const f of ctor.fields) {
          const sub = emitTypeRangeConstraint(`(${f.selectorName} ${smtExpr})`, f.ty, mode, adtDefMap);
          if (sub !== null) fParts.push(sub);
        }
        if (fParts.length === 0) continue;
        const body = fParts.length === 1 ? fParts[0]! : `(and ${fParts.join(" ")})`;
        parts.push(`(=> ((_ is ${ctor.ctorName}) ${smtExpr}) ${body})`);
      }
      if (parts.length === 0) return null;
      return parts.length === 1 ? parts[0]! : `(and ${parts.join(" ")})`;
    }
    default:
      return null;
  }
}

// ============================================================================
// Int 模式表达式发射
// ============================================================================

function emitIntExpr(e: VirExpr, targetBits: 32 | 64): string {
  switch (e.kind) {
    case "int_lit":
      return intLitSmt(e.value);
    case "math_int":
      return intLitSmt(e.value);
    case "bool_lit":
      return e.value ? "true" : "false";
    case "char_lit":
      return e.value.toString(10);
    case "var":
      return e.name;
    case "opaque_dummy":
      return `__jn_dummy_Elem_${sanitizeSortSuffix(e.name)}`;
    case "unary": {
      const op = emitIntExpr(e.operand, targetBits);
      if (e.op === "!") return `(not ${op})`;
      if (e.op === "-") return `(- ${op})`;
      throw new Error(`内部错误：Int 模式不应出现位运算一元符 ${e.op}`);
    }
    case "binary": {
      const l = emitIntExpr(e.left, targetBits);
      const r = emitIntExpr(e.right, targetBits);
      switch (e.op) {
        case "+": return `(+ ${l} ${r})`;
        case "-": return `(- ${l} ${r})`;
        case "*": return `(* ${l} ${r})`;
        case "/": {
          const ty = e.ty;
          if (!e.mathOnly && isIntType(ty) && !ty.signed) return `(div ${l} ${r})`;
          return `(jn_tdiv ${l} ${r})`;
        }
        case "%": {
          const ty = e.ty;
          if (!e.mathOnly && isIntType(ty) && !ty.signed) return `(mod ${l} ${r})`;
          return `(jn_trem ${l} ${r})`;
        }
        case "==": return `(= ${l} ${r})`;
        case "!=": return `(not (= ${l} ${r}))`;
        case "<": return `(< ${l} ${r})`;
        case "<=": return `(<= ${l} ${r})`;
        case ">": return `(> ${l} ${r})`;
        case ">=": return `(>= ${l} ${r})`;
        case "&&": return `(and ${l} ${r})`;
        case "||": return `(or ${l} ${r})`;
        case "<<":
        case ">>":
        case "&":
        case "|":
        case "^":
          throw new Error(`内部错误：Int 模式不应出现位运算符 ${e.op}`);
      }
    }
    case "cast": {
      const op = emitIntExpr(e.operand, targetBits);
      if (e.toTy.kind === "char") return op;
      const bits = BigInt(e.toTy.bits);
      const mod = 1n << bits;
      if (!e.toTy.signed) {
        return `(mod ${op} ${mod.toString(10)})`;
      }
      const half = 1n << (bits - 1n);
      return `(let ((_jn_r (mod ${op} ${mod.toString(10)}))) (ite (>= _jn_r ${half.toString(10)}) (- _jn_r ${mod.toString(10)}) _jn_r))`;
    }
    case "int_wrap": {
      const op = emitIntExpr(e.operand, targetBits);
      const bits = BigInt(e.ty.bits);
      const mod = 1n << bits;
      if (!e.ty.signed) {
        return `(mod ${op} ${mod.toString(10)})`;
      }
      const half = 1n << (bits - 1n);
      return `(let ((_jn_w (mod ${op} ${mod.toString(10)}))) (ite (>= _jn_w ${half.toString(10)}) (- _jn_w ${mod.toString(10)}) _jn_w))`;
    }
    case "ite":
      return `(ite ${emitIntExpr(e.cond, targetBits)} ${emitIntExpr(e.thenExpr, targetBits)} ${emitIntExpr(e.elseExpr, targetBits)})`;
    case "adt_ctor":
      return e.args.length === 0 ? e.ctorName : `(${e.ctorName} ${e.args.map((a) => emitIntExpr(a, targetBits)).join(" ")})`;
    case "adt_field":
      return `(${e.selectorName} ${emitIntExpr(e.target, targetBits)})`;
    case "adt_is":
      return `((_ is ${e.ctorName}) ${emitIntExpr(e.target, targetBits)})`;
    case "array_select":
      return `(select ${emitIntExpr(e.array, targetBits)} ${emitIntExpr(e.index, targetBits)})`;
    case "array_store":
      return `(store ${emitIntExpr(e.array, targetBits)} ${emitIntExpr(e.index, targetBits)} ${emitIntExpr(e.value, targetBits)})`;
    case "array_const":
      return `((as const ${sortOfType(e.ty, "int", targetBits)}) ${emitIntExpr(e.value, targetBits)})`;
    case "uf_call":
      return e.args.length === 0 ? e.fnName : `(${e.fnName} ${e.args.map((a) => emitIntExpr(a, targetBits)).join(" ")})`;
    case "bit_op": {
      if ((e.op === "widening_mul_lo" || e.op === "widening_mul_hi") && isIntType(e.ty)) {
        const a = emitIntExpr(e.args[0]!, targetBits);
        const b = emitIntExpr(e.args[1]!, targetBits);
        const mod = (1n << BigInt(e.ty.bits)).toString(10);
        return e.op === "widening_mul_lo" ? `(mod (* ${a} ${b}) ${mod})` : `(div (* ${a} ${b}) ${mod})`;
      }
      throw new Error(`内部错误：Int 模式不应出现位级原语 ${e.op}`);
    }
  }
}

// ============================================================================
// BitVec 模式表达式发射（含 RC2 动态有符号补码位宽数学扩展与 P-42 位级原语）
// ============================================================================

function requireMathWidth(e: VirExpr): number {
  const res = inferMathBitWidth(e);
  if (!res.ok) {
    throw new Error(`内部错误：${res.reason}`);
  }
  return res.bits;
}

function emitMathBv(e: VirExpr, width: number, targetBits: 32 | 64): string {
  if (width > MATH_BV_MAX_WIDTH) {
    throw new Error(`内部错误：emitMathBv 目标位宽 ${width} 超过上限 ${MATH_BV_MAX_WIDTH}`);
  }
  if (e.kind === "math_int" || e.kind === "int_lit") return bvConstSmt(e.value, width);
  if (e.kind === "char_lit") return bvConstSmt(BigInt(e.value), width);
  if (e.kind === "unary" && e.mathOnly) {
    if (e.op === "-") {
      return `(bvneg ${emitMathBv(e.operand, width, targetBits)})`;
    }
    throw new Error(`内部错误：emitMathBv 不支持一元运算符 ${e.op}`);
  }
  if (e.kind === "binary" && e.mathOnly) {
    if (e.op === "+") {
      return `(bvadd ${emitMathBv(e.left, width, targetBits)} ${emitMathBv(e.right, width, targetBits)})`;
    }
    if (e.op === "-") {
      return `(bvsub ${emitMathBv(e.left, width, targetBits)} ${emitMathBv(e.right, width, targetBits)})`;
    }
    if (e.op === "*") {
      return `(bvmul ${emitMathBv(e.left, width, targetBits)} ${emitMathBv(e.right, width, targetBits)})`;
    }
    if (e.op === "/" || e.op === "%") {
      const wL = requireMathWidth(e.left);
      const wR = requireMathWidth(e.right);
      const opW = Math.max(width, wL + 1, wR);
      if (opW > MATH_BV_MAX_WIDTH) {
        throw new Error(`内部错误：mathOnly ${e.op} 运算位宽 ${opW} 超过上限 ${MATH_BV_MAX_WIDTH}`);
      }
      const l = emitMathBv(e.left, opW, targetBits);
      const r = emitMathBv(e.right, opW, targetBits);
      const smtOp = e.op === "/" ? "bvsdiv" : "bvsrem";
      const res = `(${smtOp} ${l} ${r})`;
      return opW === width ? res : `((_ extract ${width - 1} 0) ${res})`;
    }
    throw new Error(`内部错误：emitMathBv 不支持二元运算符 ${e.op}`);
  }
  if (e.kind === "ite" && isMathExpr(e)) {
    return `(ite ${emitBvExpr(e.cond, targetBits)} ${emitMathBv(e.thenExpr, width, targetBits)} ${emitMathBv(e.elseExpr, width, targetBits)})`;
  }
  const ty = virExprTy(e);
  if (ty.kind === "math_int") {
    const inner = emitBvExpr(e, targetBits);
    const diff = width - ty.bvBits;
    if (diff < 0) {
      throw new Error(`内部错误：emitMathBv 目标位宽 ${width} 小于 math_int 变量位宽 ${ty.bvBits}`);
    }
    return diff === 0 ? inner : `((_ sign_extend ${diff}) ${inner})`;
  }
  if (ty.kind === "char") {
    const inner = emitBvExpr(e, targetBits);
    const diff = width - 32;
    if (diff < 0) {
      throw new Error(`内部错误：emitMathBv 目标位宽 ${width} 小于 char 位宽 32`);
    }
    return diff === 0 ? inner : `((_ zero_extend ${diff}) ${inner})`;
  }
  if (!isIntType(ty)) {
    throw new Error(`内部错误：emitMathBv 收到非整型表达式 ${e.kind}`);
  }
  const inner = emitBvExpr(e, targetBits);
  const diff = width - ty.bits;
  if (diff < 0) {
    throw new Error(`内部错误：emitMathBv 目标位宽 ${width} 小于操作数位宽 ${ty.bits}`);
  }
  if (diff === 0) return inner;
  return ty.signed ? `((_ sign_extend ${diff}) ${inner})` : `((_ zero_extend ${diff}) ${inner})`;
}

function alignShiftAmount(rhs: VirExpr, rhsTy: VirIntType, shiftWidth: number, targetBits: 32 | 64): string {
  const r = emitBvExpr(rhs, targetBits);
  if (rhsTy.bits === shiftWidth) return r;
  if (rhsTy.bits < shiftWidth) {
    return `((_ zero_extend ${shiftWidth - rhsTy.bits}) ${r})`;
  }
  return `((_ extract ${shiftWidth - 1} 0) ${r})`;
}

function emitBvClz(bvSym: string, inW: number, outW: number): string {
  let acc = bvConstSmt(BigInt(inW), outW);
  for (let i = 0; i < inW; i += 1) {
    acc = `(ite (= ((_ extract ${i} ${i}) ${bvSym}) #b1) ${bvConstSmt(BigInt(inW - 1 - i), outW)} ${acc})`;
  }
  return acc;
}

function emitBvCtz(bvSym: string, inW: number, outW: number): string {
  let acc = bvConstSmt(BigInt(inW), outW);
  for (let i = inW - 1; i >= 0; i -= 1) {
    acc = `(ite (= ((_ extract ${i} ${i}) ${bvSym}) #b1) ${bvConstSmt(BigInt(i), outW)} ${acc})`;
  }
  return acc;
}

function emitBvPopcnt(bvSym: string, inW: number, outW: number): string {
  const ext = outW - 1;
  let terms: string[] = [];
  for (let i = 0; i < inW; i += 1) {
    terms.push(`((_ zero_extend ${ext}) ((_ extract ${i} ${i}) ${bvSym}))`);
  }
  while (terms.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < terms.length; i += 2) {
      if (i + 1 < terms.length) next.push(`(bvadd ${terms[i]!} ${terms[i + 1]!})`);
      else next.push(terms[i]!);
    }
    terms = next;
  }
  return terms[0]!;
}

function emitBvExpr(e: VirExpr, targetBits: 32 | 64): string {
  switch (e.kind) {
    case "int_lit":
      return bvConstSmt(e.value, e.ty.bits);
    case "math_int":
      return bvConstSmt(e.value, requireMathWidth(e));
    case "bool_lit":
      return e.value ? "true" : "false";
    case "char_lit":
      return bvConstSmt(BigInt(e.value), 32);
    case "var":
      return e.name;
    case "opaque_dummy":
      return `__jn_dummy_Elem_${sanitizeSortSuffix(e.name)}`;
    case "unary": {
      if (e.mathOnly) {
        return emitMathBv(e, requireMathWidth(e), targetBits);
      }
      const op = emitBvExpr(e.operand, targetBits);
      if (e.op === "!") return `(not ${op})`;
      if (e.op === "-") return `(bvneg ${op})`;
      if (e.op === "~") return `(bvnot ${op})`;
      throw new Error(`未知一元符 ${e.op}`);
    }
    case "binary": {
      if (e.op === "&&") return `(and ${emitBvExpr(e.left, targetBits)} ${emitBvExpr(e.right, targetBits)})`;
      if (e.op === "||") return `(or ${emitBvExpr(e.left, targetBits)} ${emitBvExpr(e.right, targetBits)})`;

      if (e.mathOnly || isMathExpr(e.left) || isMathExpr(e.right)) {
        if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%") {
          return emitMathBv(e, requireMathWidth(e), targetBits);
        }
        if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
          const commonW = Math.max(requireMathWidth(e.left), requireMathWidth(e.right));
          const l = emitMathBv(e.left, commonW, targetBits);
          const r = emitMathBv(e.right, commonW, targetBits);
          switch (e.op) {
            case "==": return `(= ${l} ${r})`;
            case "!=": return `(not (= ${l} ${r}))`;
            case "<": return `(bvslt ${l} ${r})`;
            case "<=": return `(bvsle ${l} ${r})`;
            case ">": return `(bvsgt ${l} ${r})`;
            case ">=": return `(bvsge ${l} ${r})`;
          }
        }
        throw new Error(`内部错误：mathOnly 不支持运算符 ${e.op}`);
      }

      if (e.op === "<<" || e.op === ">>") {
        const resTy = e.ty;
        const rTy = virExprTy(e.right);
        if (!isIntType(resTy) || !isIntType(rTy)) {
          throw new Error("内部错误：移位运算操作数非整型");
        }
        const l = emitBvExpr(e.left, targetBits);
        const rAligned = alignShiftAmount(e.right, rTy, resTy.bits, targetBits);
        if (e.op === "<<") return `(bvshl ${l} ${rAligned})`;
        return resTy.signed ? `(bvashr ${l} ${rAligned})` : `(bvlshr ${l} ${rAligned})`;
      }

      const l = emitBvExpr(e.left, targetBits);
      const r = emitBvExpr(e.right, targetBits);

      if (e.op === "==" || e.op === "!=") {
        return e.op === "==" ? `(= ${l} ${r})` : `(not (= ${l} ${r}))`;
      }

      if (e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
        const opTy = virExprTy(e.left);
        const signed = isIntType(opTy) && opTy.signed;
        if (e.op === "<") return signed ? `(bvslt ${l} ${r})` : `(bvult ${l} ${r})`;
        if (e.op === "<=") return signed ? `(bvsle ${l} ${r})` : `(bvule ${l} ${r})`;
        if (e.op === ">") return signed ? `(bvsgt ${l} ${r})` : `(bvugt ${l} ${r})`;
        return signed ? `(bvsge ${l} ${r})` : `(bvuge ${l} ${r})`;
      }

      switch (e.op) {
        case "+": return `(bvadd ${l} ${r})`;
        case "-": return `(bvsub ${l} ${r})`;
        case "*": return `(bvmul ${l} ${r})`;
        case "/": {
          const signed = isIntType(e.ty) && e.ty.signed;
          return signed ? `(bvsdiv ${l} ${r})` : `(bvudiv ${l} ${r})`;
        }
        case "%": {
          const signed = isIntType(e.ty) && e.ty.signed;
          return signed ? `(bvsrem ${l} ${r})` : `(bvurem ${l} ${r})`;
        }
        case "&": return `(bvand ${l} ${r})`;
        case "|": return `(bvor ${l} ${r})`;
        case "^": return `(bvxor ${l} ${r})`;
      }
    }
    case "cast": {
      const inner = emitBvExpr(e.operand, targetBits);
      const fromBits = e.fromTy.kind === "char" ? 32 : e.fromTy.bits;
      const fromSigned = e.fromTy.kind === "char" ? false : e.fromTy.signed;
      const toBits = e.toTy.kind === "char" ? 32 : e.toTy.bits;
      if (toBits === fromBits) return inner;
      if (toBits < fromBits) {
        return `((_ extract ${toBits - 1} 0) ${inner})`;
      }
      const diff = toBits - fromBits;
      return fromSigned
        ? `((_ sign_extend ${diff}) ${inner})`
        : `((_ zero_extend ${diff}) ${inner})`;
    }
    case "int_wrap": {
      const w = e.ty.bits;
      const opW = Math.max(w, requireMathWidth(e.operand));
      const mathVal = emitMathBv(e.operand, opW, targetBits);
      return opW === w ? mathVal : `((_ extract ${w - 1} 0) ${mathVal})`;
    }
    case "ite": {
      if (isMathExpr(e)) {
        return emitMathBv(e, requireMathWidth(e), targetBits);
      }
      return `(ite ${emitBvExpr(e.cond, targetBits)} ${emitBvExpr(e.thenExpr, targetBits)} ${emitBvExpr(e.elseExpr, targetBits)})`;
    }
    case "adt_ctor":
      return e.args.length === 0 ? e.ctorName : `(${e.ctorName} ${e.args.map((a) => emitBvExpr(a, targetBits)).join(" ")})`;
    case "adt_field":
      return `(${e.selectorName} ${emitBvExpr(e.target, targetBits)})`;
    case "adt_is":
      return `((_ is ${e.ctorName}) ${emitBvExpr(e.target, targetBits)})`;
    case "array_select":
      return `(select ${emitBvExpr(e.array, targetBits)} ${emitBvExpr(e.index, targetBits)})`;
    case "array_store":
      return `(store ${emitBvExpr(e.array, targetBits)} ${emitBvExpr(e.index, targetBits)} ${emitBvExpr(e.value, targetBits)})`;
    case "array_const":
      return `((as const ${sortOfType(e.ty, "bitvec", targetBits)}) ${emitBvExpr(e.value, targetBits)})`;
    case "uf_call":
      return e.args.length === 0 ? e.fnName : `(${e.fnName} ${e.args.map((a) => emitBvExpr(a, targetBits)).join(" ")})`;
    case "bit_op": {
      if (!isIntType(e.ty)) throw new Error(`内部错误：bit_op ${e.op} 结果类型非整型`);
      if (e.op === "widening_mul_lo" || e.op === "widening_mul_hi") {
        const w = e.ty.bits;
        const a = emitBvExpr(e.args[0]!, targetBits);
        const b = emitBvExpr(e.args[1]!, targetBits);
        if (e.op === "widening_mul_lo") return `(bvmul ${a} ${b})`;
        return `((_ extract ${2 * w - 1} ${w}) (bvmul ((_ zero_extend ${w}) ${a}) ((_ zero_extend ${w}) ${b})))`;
      }
      if (e.op === "rotl" || e.op === "rotr") {
        const w = e.ty.bits;
        const x = emitBvExpr(e.args[0]!, targetBits);
        const nTy = virExprTy(e.args[1]!);
        if (!isIntType(nTy)) throw new Error("内部错误：rotate 移位量非整型");
        const nAligned = alignShiftAmount(e.args[1]!, nTy, w, targetBits);
        const mask = bvConstSmt(BigInt(w - 1), w);
        const wConst = bvConstSmt(BigInt(w), w);
        const zero = bvConstSmt(0n, w);
        const body =
          e.op === "rotl"
            ? `(bvor (bvshl _jn_x _jn_k) (bvlshr _jn_x (bvsub ${wConst} _jn_k)))`
            : `(bvor (bvlshr _jn_x _jn_k) (bvshl _jn_x (bvsub ${wConst} _jn_k)))`;
        return `(let ((_jn_x ${x}) (_jn_k (bvand ${nAligned} ${mask}))) (ite (= _jn_k ${zero}) _jn_x ${body}))`;
      }
      const xExpr = e.args[0]!;
      const xTy = virExprTy(xExpr);
      if (!isIntType(xTy)) throw new Error(`内部错误：位计数 ${e.op} 操作数非整型`);
      const inW = xTy.bits;
      const outW = e.ty.bits;
      const xSmt = emitBvExpr(xExpr, targetBits);
      if (e.op === "clz") return `(let ((_jn_b ${xSmt})) ${emitBvClz("_jn_b", inW, outW)})`;
      if (e.op === "ctz") return `(let ((_jn_b ${xSmt})) ${emitBvCtz("_jn_b", inW, outW)})`;
      if (e.op === "clo") return `(let ((_jn_b (bvnot ${xSmt}))) ${emitBvClz("_jn_b", inW, outW)})`;
      if (e.op === "cto") return `(let ((_jn_b (bvnot ${xSmt}))) ${emitBvCtz("_jn_b", inW, outW)})`;
      return `(let ((_jn_b ${xSmt})) ${emitBvPopcnt("_jn_b", inW, outW)})`;
    }
  }
}

export function emitSmtExpr(e: VirExpr, mode: SmtEncodingMode, targetBits: 32 | 64 = 64): string {
  return mode === "bitvec" ? emitBvExpr(e, targetBits) : emitIntExpr(e, targetBits);
}

// ============================================================================
// 公共入口：PassiveVcProgram -> EmittedSmtScript
// ============================================================================

const JN_TDIV_TREM_DEFS: readonly string[] = [
  "(define-fun jn_tdiv ((a Int) (b Int)) Int",
  "  (ite (>= a 0)",
  "       (div a b)",
  "       (ite (= (mod a b) 0)",
  "            (div a b)",
  "            (ite (> b 0) (+ (div a b) 1) (- (div a b) 1)))))",
  "(define-fun jn_trem ((a Int) (b Int)) Int",
  "  (- a (* (jn_tdiv a b) b)))",
];

export function emitSmtScript(vc: PassiveVcProgram): EmittedSmtScript {
  const encoding: SmtEncodingMode = vc.fn.usesBitwise ? "bitvec" : "int";
  const targetBits = vc.fn.targetBits;
  const preambleLines: string[] = [
    "; Jenny Formal Verifier (FVM-3b) SMT-LIB2 Script",
    `; fn: ${vc.fn.fnKey} | targetBits: ${targetBits} | encoding: ${encoding}`,
    "(set-logic ALL)",
  ];

  if (encoding === "int") {
    preambleLines.push(...JN_TDIV_TREM_DEFS);
  }

  // 0a. 声明透明泛型元素未解释 Sort Elem_<T> 与占位哑元（须早于引用它们的 declare-datatype）
  for (const tp of vc.fn.opaqueParams) {
    const clean = sanitizeSortSuffix(tp);
    preambleLines.push(`(declare-sort Elem_${clean} 0)`);
    preambleLines.push(`(declare-const __jn_dummy_Elem_${clean} Elem_${clean})`);
  }

  // 0b. 拓扑有序发射全部聚合体 declare-datatype（含 ViewSlice / Ordering / Opt_* / Tup_* / struct / enum）
  const adtDefMap = new Map<string, VirAdtDef>();
  for (const def of vc.fn.adtDefs) {
    adtDefMap.set(def.id, def);
    preambleLines.push(emitAdtDeclaration(def, encoding, targetBits));
  }

  // 0c. 声明 Elem_T 协议 Trait 零公理未解释函数（须晚于 Ordering 等 ADT 声明）
  for (const uf of vc.fn.ufDecls) {
    const argSorts = uf.argTys.map((t) => sortOfType(t, encoding, targetBits)).join(" ");
    const retSort = sortOfType(uf.retTy, encoding, targetBits);
    preambleLines.push(`(declare-fun ${uf.name} (${argSorts}) ${retSort})`);
  }

  // 1. 声明全部 SSA 变量
  for (const v of vc.vars) {
    preambleLines.push(`(declare-const ${v.ssaName} ${sortOfType(v.ty, encoding, targetBits)})`);
  }

  // 2. 注入递归类型值域、char Unicode 标量值域与切片根长度非负约束（Int/BitVec 双档均执行，封堵 S6）
  for (const v of vc.vars) {
    if (!v.enforceRange) continue;
    if (v.nonNegInt === true && v.ty.kind === "int") {
      const [, maxV] = intTypeBounds(v.ty);
      if (encoding === "bitvec") {
        preambleLines.push(
          `(assert (and (bvsle (_ bv0 ${v.ty.bits}) ${v.ssaName}) (bvsle ${v.ssaName} ${bvConstSmt(maxV, v.ty.bits)})))`,
        );
      } else {
        preambleLines.push(`(assert (and (<= 0 ${v.ssaName}) (<= ${v.ssaName} ${intLitSmt(maxV)})))`);
      }
      continue;
    }
    const rangeClause = emitTypeRangeConstraint(v.ssaName, v.ty, encoding, adtDefMap);
    if (rangeClause !== null) {
      preambleLines.push(`(assert ${rangeClause})`);
    }
  }

  // 3. 发射全部顶层路径/赋值/phi 守卫公理
  for (const ax of vc.axioms) {
    preambleLines.push(`(assert ${emitSmtExpr(ax, encoding, targetBits)})`);
  }

  // 4. 发射逐目标否定断言
  const goals: EmittedSmtGoal[] = vc.goals.map((g) => ({
    goal: g,
    assertionLine: `(assert (and ${g.reachVar} (not ${emitSmtExpr(g.expr, encoding, targetBits)})))`,
  }));

  return { encoding, preambleLines, goals };
}

/** 渲染单目标完整独立 SMT-LIB2 文本（供快照测试与离线复现） */
export function renderStandaloneGoalSmt(script: EmittedSmtScript, goalIndex: number): string {
  const g = script.goals[goalIndex];
  if (g === undefined) throw new Error(`目标下标越界: ${goalIndex}`);
  return [
    ...script.preambleLines,
    "(push 1)",
    g.assertionLine,
    "(check-sat)",
    "(pop 1)",
    "(exit)",
    "",
  ].join("\n");
}
