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
  type VirAdtDef,
  type VirExpr,
  type VirIntType,
  type VirType,
  intTypeBounds,
  virExprTy,
} from "./vir.ts";
import type { PassiveVcProgram, VcGoalQuery } from "./vcgen.ts";

/** BitVec 模式下用于数学溢出检查与停机度量的无溢出有符号位宽（覆盖任意 i64/u64 乘积） */
const MATH_BV_WIDTH = 130;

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

function sortOfType(ty: VirType, mode: SmtEncodingMode): string {
  switch (ty.kind) {
    case "bool":
    case "unit":
      return "Bool";
    case "int":
      return mode === "bitvec" ? `(_ BitVec ${ty.bits})` : "Int";
    case "char":
      return mode === "bitvec" ? "(_ BitVec 32)" : "Int";
    case "struct":
    case "enum":
      return ty.id;
    case "option":
      if (ty.id !== undefined) return ty.id;
      throw new Error("内部错误：VirOptionType 缺少规范 ADT id");
    case "tuple":
      if (ty.id !== undefined) return ty.id;
      throw new Error("内部错误：VirTupleType 缺少规范 ADT id");
    default:
      throw new Error(`内部错误：smt_emit 遇到未支持类型 ${ty.kind}`);
  }
}

function isIntType(ty: VirType): ty is VirIntType {
  return ty.kind === "int";
}

function emitAdtDeclaration(def: VirAdtDef, mode: SmtEncodingMode): string {
  const ctors = def.ctors.map((c) => {
    if (c.fields.length === 0) return `(${c.ctorName})`;
    const fields = c.fields.map((f) => `(${f.selectorName} ${sortOfType(f.ty, mode)})`).join(" ");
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

function emitIntExpr(e: VirExpr): string {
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
    case "unary": {
      const op = emitIntExpr(e.operand);
      if (e.op === "!") return `(not ${op})`;
      if (e.op === "-") return `(- ${op})`;
      throw new Error(`内部错误：Int 模式不应出现位运算一元符 ${e.op}`);
    }
    case "binary": {
      const l = emitIntExpr(e.left);
      const r = emitIntExpr(e.right);
      switch (e.op) {
        case "+": return `(+ ${l} ${r})`;
        case "-": return `(- ${l} ${r})`;
        case "*": return `(* ${l} ${r})`;
        case "/": {
          const ty = e.ty;
          if (isIntType(ty) && !ty.signed) return `(div ${l} ${r})`;
          return `(jn_tdiv ${l} ${r})`;
        }
        case "%": {
          const ty = e.ty;
          if (isIntType(ty) && !ty.signed) return `(mod ${l} ${r})`;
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
      const op = emitIntExpr(e.operand);
      if (e.toTy.kind === "char") return op;
      const bits = BigInt(e.toTy.bits);
      const mod = 1n << bits;
      if (!e.toTy.signed) {
        return `(mod ${op} ${mod.toString(10)})`;
      }
      const half = 1n << (bits - 1n);
      return `(let ((_jn_r (mod ${op} ${mod.toString(10)}))) (ite (>= _jn_r ${half.toString(10)}) (- _jn_r ${mod.toString(10)}) _jn_r))`;
    }
    case "ite":
      return `(ite ${emitIntExpr(e.cond)} ${emitIntExpr(e.thenExpr)} ${emitIntExpr(e.elseExpr)})`;
    case "adt_ctor":
      return e.args.length === 0 ? e.ctorName : `(${e.ctorName} ${e.args.map(emitIntExpr).join(" ")})`;
    case "adt_field":
      return `(${e.selectorName} ${emitIntExpr(e.target)})`;
    case "adt_is":
      return `((_ is ${e.ctorName}) ${emitIntExpr(e.target)})`;
  }
}

// ============================================================================
// BitVec 模式表达式发射（含 130 位有符号数学溢出/停机扩展）
// ============================================================================

function extendToMathBv(e: VirExpr): string {
  if (e.kind === "math_int") return bvConstSmt(e.value, MATH_BV_WIDTH);
  if (e.kind === "int_lit") return bvConstSmt(e.value, MATH_BV_WIDTH);
  if (e.kind === "char_lit") return bvConstSmt(BigInt(e.value), MATH_BV_WIDTH);
  if (e.kind === "binary" && e.mathOnly) {
    const l = extendToMathBv(e.left);
    const r = extendToMathBv(e.right);
    if (e.op === "+") return `(bvadd ${l} ${r})`;
    if (e.op === "-") return `(bvsub ${l} ${r})`;
    if (e.op === "*") return `(bvmul ${l} ${r})`;
  }
  if (e.kind === "ite" && isMathExpr(e)) {
    return `(ite ${emitBvExpr(e.cond)} ${extendToMathBv(e.thenExpr)} ${extendToMathBv(e.elseExpr)})`;
  }
  const ty = virExprTy(e);
  if (ty.kind === "char") {
    return `((_ zero_extend ${MATH_BV_WIDTH - 32}) ${emitBvExpr(e)})`;
  }
  if (!isIntType(ty)) {
    throw new Error(`内部错误：extendToMathBv 收到非整型表达式 ${e.kind}`);
  }
  const inner = emitBvExpr(e);
  const diff = MATH_BV_WIDTH - ty.bits;
  if (diff === 0) return inner;
  return ty.signed ? `((_ sign_extend ${diff}) ${inner})` : `((_ zero_extend ${diff}) ${inner})`;
}

function isMathExpr(e: VirExpr): boolean {
  if (e.kind === "math_int") return true;
  if (e.kind === "binary" && e.mathOnly === true) return true;
  if (e.kind === "ite") return isMathExpr(e.thenExpr) || isMathExpr(e.elseExpr);
  return false;
}

function alignShiftAmount(rhs: VirExpr, rhsTy: VirIntType, targetBits: number): string {
  const r = emitBvExpr(rhs);
  if (rhsTy.bits === targetBits) return r;
  if (rhsTy.bits < targetBits) {
    return `((_ zero_extend ${targetBits - rhsTy.bits}) ${r})`;
  }
  return `((_ extract ${targetBits - 1} 0) ${r})`;
}

function emitBvExpr(e: VirExpr): string {
  switch (e.kind) {
    case "int_lit":
      return bvConstSmt(e.value, e.ty.bits);
    case "math_int":
      return bvConstSmt(e.value, MATH_BV_WIDTH);
    case "bool_lit":
      return e.value ? "true" : "false";
    case "char_lit":
      return bvConstSmt(BigInt(e.value), 32);
    case "var":
      return e.name;
    case "unary": {
      const op = emitBvExpr(e.operand);
      if (e.op === "!") return `(not ${op})`;
      if (e.op === "-") return `(bvneg ${op})`;
      if (e.op === "~") return `(bvnot ${op})`;
      throw new Error(`未知一元符 ${e.op}`);
    }
    case "binary": {
      if (e.op === "&&") return `(and ${emitBvExpr(e.left)} ${emitBvExpr(e.right)})`;
      if (e.op === "||") return `(or ${emitBvExpr(e.left)} ${emitBvExpr(e.right)})`;

      if (e.mathOnly || isMathExpr(e.left) || isMathExpr(e.right)) {
        const l = extendToMathBv(e.left);
        const r = extendToMathBv(e.right);
        switch (e.op) {
          case "+": return `(bvadd ${l} ${r})`;
          case "-": return `(bvsub ${l} ${r})`;
          case "*": return `(bvmul ${l} ${r})`;
          case "==": return `(= ${l} ${r})`;
          case "!=": return `(not (= ${l} ${r}))`;
          case "<": return `(bvslt ${l} ${r})`;
          case "<=": return `(bvsle ${l} ${r})`;
          case ">": return `(bvsgt ${l} ${r})`;
          case ">=": return `(bvsge ${l} ${r})`;
          default:
            throw new Error(`内部错误：mathOnly 不支持运算符 ${e.op}`);
        }
      }

      if (e.op === "<<" || e.op === ">>") {
        const resTy = e.ty;
        const rTy = virExprTy(e.right);
        if (!isIntType(resTy) || !isIntType(rTy)) {
          throw new Error("内部错误：移位运算操作数非整型");
        }
        const l = emitBvExpr(e.left);
        const rAligned = alignShiftAmount(e.right, rTy, resTy.bits);
        if (e.op === "<<") return `(bvshl ${l} ${rAligned})`;
        return resTy.signed ? `(bvashr ${l} ${rAligned})` : `(bvlshr ${l} ${rAligned})`;
      }

      const l = emitBvExpr(e.left);
      const r = emitBvExpr(e.right);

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
      const inner = emitBvExpr(e.operand);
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
    case "ite": {
      if (isMathExpr(e)) {
        return `(ite ${emitBvExpr(e.cond)} ${extendToMathBv(e.thenExpr)} ${extendToMathBv(e.elseExpr)})`;
      }
      return `(ite ${emitBvExpr(e.cond)} ${emitBvExpr(e.thenExpr)} ${emitBvExpr(e.elseExpr)})`;
    }
    case "adt_ctor":
      return e.args.length === 0 ? e.ctorName : `(${e.ctorName} ${e.args.map(emitBvExpr).join(" ")})`;
    case "adt_field":
      return `(${e.selectorName} ${emitBvExpr(e.target)})`;
    case "adt_is":
      return `((_ is ${e.ctorName}) ${emitBvExpr(e.target)})`;
  }
}

export function emitSmtExpr(e: VirExpr, mode: SmtEncodingMode): string {
  return mode === "bitvec" ? emitBvExpr(e) : emitIntExpr(e);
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
  const preambleLines: string[] = [
    "; Jenny Formal Verifier (FVM-3a) SMT-LIB2 Script",
    `; fn: ${vc.fn.fnKey} | targetBits: ${vc.fn.targetBits} | encoding: ${encoding}`,
    "(set-logic ALL)",
  ];

  if (encoding === "int") {
    preambleLines.push(...JN_TDIV_TREM_DEFS);
  }

  // 0. 拓扑有序发射全部聚合体 declare-datatype（Int / BitVec 双档一致）
  const adtDefMap = new Map<string, VirAdtDef>();
  for (const def of vc.fn.adtDefs) {
    adtDefMap.set(def.id, def);
    preambleLines.push(emitAdtDeclaration(def, encoding));
  }

  // 1. 声明全部 SSA 变量
  for (const v of vc.vars) {
    preambleLines.push(`(declare-const ${v.ssaName} ${sortOfType(v.ty, encoding)})`);
  }

  // 2. 注入递归类型值域与 char Unicode 标量值域约束（Int/BitVec 双档均执行，封堵 S6）
  for (const v of vc.vars) {
    if (!v.enforceRange) continue;
    const rangeClause = emitTypeRangeConstraint(v.ssaName, v.ty, encoding, adtDefMap);
    if (rangeClause !== null) {
      preambleLines.push(`(assert ${rangeClause})`);
    }
  }

  // 3. 发射全部顶层路径/赋值/phi 守卫公理
  for (const ax of vc.axioms) {
    preambleLines.push(`(assert ${emitSmtExpr(ax, encoding)})`);
  }

  // 4. 发射逐目标否定断言
  const goals: EmittedSmtGoal[] = vc.goals.map((g) => ({
    goal: g,
    assertionLine: `(assert (and ${g.reachVar} (not ${emitSmtExpr(g.expr, encoding)})))`,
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
