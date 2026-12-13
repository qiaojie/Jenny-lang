// ============================================================================
// fv/smt_emit —— Passive-SSA → SMT-LIB2 编码器（FVM-2；设计文档 §5.1–§5.2）
//
// 双档编码（MVP-Q2 = A）：
//   1. 默认 Int 档：头部发射 (set-logic ALL)，定义精确无量词向零截断除法/取余
//      jn_tdiv / jn_trem（15,500 点 0 偏差），窄化 .as<U>() 用常量模 2^W 精确截断；
//   2. BitVec 档（函数含 & | ^ ~ << >> 时整函数自动切换）：
//      整型按真实位宽 (_ BitVec W) 编码，bvsdiv/bvsrem/bvudiv/bvurem 天然向零截断，
//      溢出检查与数学停机度量统一扩宽至 130 位有符号位向量精确判定，移位量按位宽对齐。
//
// 仅依赖 fv/{types,vir,vcgen}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { SmtEncodingMode } from "./types.ts";
import {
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
  if (ty.kind === "bool") return "Bool";
  if (ty.kind === "int") {
    return mode === "bitvec" ? `(_ BitVec ${ty.bits})` : "Int";
  }
  throw new Error(`内部错误：smt_emit 遇到未支持类型 ${ty.kind}`);
}

function isIntType(ty: VirType): ty is VirIntType {
  return ty.kind === "int";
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
      // 规范参考卷 02 §1.3 第 7 条 & x9：整数显式转型按模 2^W 截断
      const bits = BigInt(e.toTy.bits);
      const mod = 1n << bits;
      if (!e.toTy.signed) {
        return `(mod ${op} ${mod.toString(10)})`;
      }
      const half = 1n << (bits - 1n);
      return `(let ((_jn_r (mod ${op} ${mod.toString(10)}))) (ite (>= _jn_r ${half.toString(10)}) (- _jn_r ${mod.toString(10)}) _jn_r))`;
    }
    case "ite": {
      return `(ite ${emitIntExpr(e.cond)} ${emitIntExpr(e.thenExpr)} ${emitIntExpr(e.elseExpr)})`;
    }
  }
}

// ============================================================================
// BitVec 模式表达式发射（含 130 位有符号数学溢出/停机扩展）
// ============================================================================

function extendToMathBv(e: VirExpr): string {
  if (e.kind === "math_int") return bvConstSmt(e.value, MATH_BV_WIDTH);
  if (e.kind === "int_lit") return bvConstSmt(e.value, MATH_BV_WIDTH);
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
    // 移位目标已保证 0 <= rhs < targetBits，故无损零扩展即可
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

      // 数学无溢出算术或比较（溢出目标 / decreases 度量）统一走 130 位有符号扩展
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
      if (e.toTy.bits === e.fromTy.bits) return inner;
      if (e.toTy.bits < e.fromTy.bits) {
        return `((_ extract ${e.toTy.bits - 1} 0) ${inner})`;
      }
      const diff = e.toTy.bits - e.fromTy.bits;
      return e.fromTy.signed
        ? `((_ sign_extend ${diff}) ${inner})`
        : `((_ zero_extend ${diff}) ${inner})`;
    }
    case "ite": {
      if (isMathExpr(e)) {
        return `(ite ${emitBvExpr(e.cond)} ${extendToMathBv(e.thenExpr)} ${extendToMathBv(e.elseExpr)})`;
      }
      return `(ite ${emitBvExpr(e.cond)} ${emitBvExpr(e.thenExpr)} ${emitBvExpr(e.elseExpr)})`;
    }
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
    "; Jenny Formal Verifier (FVM-2) SMT-LIB2 Script",
    `; fn: ${vc.fn.fnKey} | targetBits: ${vc.fn.targetBits} | encoding: ${encoding}`,
    "(set-logic ALL)",
  ];

  if (encoding === "int") {
    preambleLines.push(...JN_TDIV_TREM_DEFS);
  }

  // 1. 声明全部 SSA 变量
  for (const v of vc.vars) {
    preambleLines.push(`(declare-const ${v.ssaName} ${sortOfType(v.ty, encoding)})`);
  }

  // 2. Int 模式下对所有入参与 havoc 整型变量注入精确值域约束（封堵 S6）
  if (encoding === "int") {
    for (const v of vc.vars) {
      if (!v.enforceRange || !isIntType(v.ty)) continue;
      const [minV, maxV] = intTypeBounds(v.ty);
      preambleLines.push(`(assert (and (<= ${intLitSmt(minV)} ${v.ssaName}) (<= ${v.ssaName} ${intLitSmt(maxV)})))`);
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
