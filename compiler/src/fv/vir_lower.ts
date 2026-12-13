// ============================================================================
// fv/vir_lower —— Core AST → VIR 标量与控制流降级 + 严格失败关闭（FVM-2）
//
// 职责：
//   1. 从 CheckedCoreProgram 提取目标模块函数，合并配对 .jni 声明属性/契约与 .jn 实现体；
//   2. 覆盖 FVM-2 标量与控制流子集：全部定宽/平台整数（按 targetBits 精确映射）、bool/void、
//      局部 val/var、赋值/复合赋值、算术/比较/逻辑/位运算/移位、.as<U>()、if/guard/while/
//      for lo..hi / for lo..=hi、无标签 break/continue/return、短路 &&/||、mut 标量形参与
//      old(...)、自递归 requires/decreases、三档 @verify、函数级与语句级 @trusted("理由")；
//   3. 对全部未纳入 FVM-2 子集的 AST 消费点（设计卡 FC-1～FC-15）一律失败关闭，
//      返回 FV_UNSUPPORTED_CONSTRUCT，绝不静默跳过或假定为真。
//
// 仅依赖 core/ast.ts、frontend/span.ts、sema/{const_eval,type_subst}.ts、fv/{types,vir}.ts，
// 零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type Attribute,
  type Block,
  type CallExpr,
  type Coercion,
  type ConstDecl,
  type ContractClause,
  type Expr,
  type FnDecl,
  type ForStmt,
  type IfExpr,
  type ModuleFile,
  type StaticDecl,
  type Stmt,
  type TypeExpr,
  type WhileStmt,
  declKeyOf,
  moduleKeyOf,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import {
  type ConstIntEvalEnv,
  type ConstIntIndex,
  buildConstIntIndex,
  evalBuiltinIntConst,
  evalConstIntExpr,
  intScalarOfType,
} from "../sema/const_eval.ts";
import { unameOfKey } from "../sema/type_names.ts";
import type {
  FvDiagnostic,
  FvErrorCode,
  GoalKind,
  TcbEntry,
  VerifyLevel,
} from "./types.ts";
import {
  type IntWidth,
  type VirBinaryOp,
  type VirContractItem,
  type VirExpr,
  type VirFn,
  type VirGoal,
  type VirIntType,
  type VirParam,
  type VirStmt,
  type VirType,
  intTypeBounds,
  intTypeLabel,
  virExprTy,
} from "./vir.ts";

// ============================================================================
// 失败关闭异常类型（内部控制流，不对外泄漏未捕获异常）
// ============================================================================

class FvLowerError extends Error {
  readonly code: FvErrorCode;
  readonly span: SourceSpan;

  constructor(code: FvErrorCode, message: string, span: SourceSpan) {
    super(message);
    this.code = code;
    this.span = span;
  }
}

// ============================================================================
// 目标函数收集与配对（.jni + .jn）
// ============================================================================

export interface LoweredFnItem {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly name: string;
  readonly span: SourceSpan;
  readonly level: VerifyLevel;
  readonly outcome:
    | { readonly kind: "vir"; readonly vir: VirFn }
    | { readonly kind: "trusted"; readonly tcb: TcbEntry }
    | { readonly kind: "error"; readonly diag: FvDiagnostic };
}

export interface LowerProgramResult {
  readonly items: readonly LoweredFnItem[];
  readonly topErrors: readonly FvDiagnostic[];
}

export interface LowerProgramInput {
  readonly coreFiles: readonly ModuleFile[];
  readonly blueprintFiles: readonly ModuleFile[];
  readonly entryBlueprintFiles: readonly ModuleFile[];
  readonly targetBits: 32 | 64;
  readonly levelOverride?: VerifyLevel;
  readonly verifyAll: boolean;
  readonly filterFn?: string;
}

const VALID_LEVELS: ReadonlySet<string> = new Set(["panic_free", "contracts", "full"]);

function unquoteStringLiteral(raw: string): string {
  if (raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\"")) {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

function findAttr(attrs: readonly Attribute[] | undefined, name: string): Attribute | undefined {
  return attrs?.find((a) => a.name === name);
}

function parseVerifyLevelAttr(attr: Attribute): VerifyLevel | null {
  if (attr.args.length === 0) return "contracts";
  const arg0 = attr.args[0]!;
  if (arg0.kind !== "string") return null;
  const v = unquoteStringLiteral(arg0.text);
  return VALID_LEVELS.has(v) ? (v as VerifyLevel) : null;
}

function parseTrustedReason(attr: Attribute): string | null {
  if (attr.args.length !== 1) return null;
  const arg0 = attr.args[0]!;
  if (arg0.kind !== "string") return null;
  const reason = unquoteStringLiteral(arg0.text).trim();
  return reason.length > 0 ? reason : null;
}

/** 整型字面量解析（支持下划线与标量后缀如 100i8 / 15u32 / 0xff_u64） */
export function parseJennyIntLiteral(raw: string): bigint | null {
  const noSuffix = raw.replace(/(?:i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize)$/, "");
  const clean = noSuffix.replace(/_/g, "");
  if (clean.length === 0) return null;
  try {
    return BigInt(clean);
  } catch {
    return null;
  }
}

const FIXED_INT_SPECS: Readonly<Record<string, { readonly signed: boolean; readonly bits: IntWidth }>> = {
  i8: { signed: true, bits: 8 },
  i16: { signed: true, bits: 16 },
  i32: { signed: true, bits: 32 },
  i64: { signed: true, bits: 64 },
  u8: { signed: false, bits: 8 },
  u16: { signed: false, bits: 16 },
  u32: { signed: false, bits: 32 },
  u64: { signed: false, bits: 64 },
};

/** 设计卡 FC-1：10 种 TypeExpr 全覆盖分派，仅放行定宽/平台整型、bool、void */
export function lowerVirType(t: TypeExpr, targetBits: 32 | 64, span: SourceSpan): VirType {
  switch (t.kind) {
    case "TypeName": {
      if (t.declKey !== undefined || t.path.length !== 1 || t.segArgs.some((a) => a.length > 0)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `FVM-2 暂不支持具名/泛型/用户类型 \`${t.path.join(".")}\`（仅支持定宽与平台标量整数、bool、void）`,
          span,
        );
      }
      const name = t.path[0]!;
      if (name === "bool") return { kind: "bool" };
      if (name === "void") return { kind: "unit" };
      if (name === "isize") return { kind: "int", signed: true, bits: targetBits, isPlatform: true };
      if (name === "usize") return { kind: "int", signed: false, bits: targetBits, isPlatform: true };
      const fixed = FIXED_INT_SPECS[name];
      if (fixed !== undefined) {
        return { kind: "int", signed: fixed.signed, bits: fixed.bits };
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持标量/内建类型 \`${name}\`（浮点/char/i128/u128/str/String 等留待后续切片或 Phase 2）`,
        span,
      );
    }
    case "TypeNullable":
    case "TypeRef":
    case "TypeConstArg":
    case "TypeArray":
    case "TypeSlice":
    case "TypeDyn":
    case "TypeTuple":
    case "TypeFn":
    case "TypeResult":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持类型构造 \`${t.kind}\`（仅支持标量整数、bool、void）`,
        span,
      );
  }
}

function isVirIntType(t: VirType): t is VirIntType {
  return t.kind === "int";
}

function sameIntType(a: VirIntType, b: VirIntType): boolean {
  return a.signed === b.signed && a.bits === b.bits;
}

// ============================================================================
// 函数级降级上下文（无模块级状态）
// ============================================================================

interface LocalVarEntry {
  readonly virName: string;
  readonly sourceName: string;
  readonly ty: VirType;
  readonly mutable: boolean;
}

interface FnLowerCtx {
  readonly fnKey: string;
  readonly moduleKey: string;
  readonly fnName: string;
  readonly currentFnDecl: FnDecl;
  readonly pairedBpDecl: FnDecl | null;
  readonly level: VerifyLevel;
  readonly targetBits: 32 | 64;
  readonly ptrBytes: 4 | 8;
  readonly constIndex: ConstIntIndex;
  readonly evalConstBigInt: (e: Expr) => bigint | null;
  readonly staticKeys: ReadonlySet<string>;
  readonly constKeys: ReadonlySet<string>;
  readonly scopes: Map<string, LocalVarEntry>[];
  readonly nameCounter: Map<string, number>;
  readonly sourceNames: Map<string, string>;
  readonly oldParamNames: Map<string, string>;
  readonly paramEntries: readonly VirParam[];
  readonly retTy: VirType;
  readonly rawRequires: readonly { readonly expr: Expr; readonly span: SourceSpan }[];
  readonly rawEnsures: readonly { readonly expr: Expr; readonly span: SourceSpan }[];
  readonly rawDecreases: readonly Expr[] | null;
  readonly fnDecEntryVars: readonly string[];
  readonly tcbEntries: TcbEntry[];
  goalSeq: number;
  tmpSeq: number;
  usesBitwise: boolean;
  inSpecExpr: boolean;
  inEnsures: boolean;
  allowResult: boolean;
  resultVarName: string | null;
  /** 正在降级自递归实参代入时的绑定覆盖表 */
  substMap: ReadonlyMap<string, VirExpr> | null;
  oldSubstMap: ReadonlyMap<string, VirExpr> | null;
  /** 返回点处被内层块遮蔽的函数形参名集合（D474 口径裁定前对 ensures 引用此类形参失败关闭） */
  shadowedParamsAtReturn: ReadonlySet<string> | null;
}

function nextGoalId(ctx: FnLowerCtx): string {
  ctx.goalSeq += 1;
  return `${ctx.fnKey}#G${ctx.goalSeq}`;
}

function freshTmp(ctx: FnLowerCtx, prefix: string): string {
  ctx.tmpSeq += 1;
  return `$${prefix}_${ctx.tmpSeq}`;
}

function allocVarName(ctx: FnLowerCtx, sourceName: string): string {
  const prev = ctx.nameCounter.get(sourceName) ?? 0;
  ctx.nameCounter.set(sourceName, prev + 1);
  const virName = prev === 0 ? sourceName : `${sourceName}$${prev + 1}`;
  ctx.sourceNames.set(virName, sourceName);
  return virName;
}

function lookupLocal(ctx: FnLowerCtx, name: string): LocalVarEntry | null {
  for (let i = ctx.scopes.length - 1; i >= 0; i -= 1) {
    const found = ctx.scopes[i]!.get(name);
    if (found !== undefined) return found;
  }
  return null;
}

function declareLocal(ctx: FnLowerCtx, sourceName: string, ty: VirType, mutable: boolean): LocalVarEntry {
  const virName = allocVarName(ctx, sourceName);
  const entry: LocalVarEntry = { virName, sourceName, ty, mutable };
  ctx.scopes[ctx.scopes.length - 1]!.set(sourceName, entry);
  return entry;
}

function makeGoal(
  ctx: FnLowerCtx,
  kind: GoalKind,
  span: SourceSpan,
  label: string,
  expr: VirExpr,
  assumeAfter = true,
): VirGoal {
  return {
    id: nextGoalId(ctx),
    kind,
    span,
    label,
    expr,
    assumeAfter,
  };
}

function makeRangeGoalExpr(op: "+" | "-" | "*", left: VirExpr, right: VirExpr, ty: VirIntType): VirExpr {
  const [minV, maxV] = intTypeBounds(ty);
  const mathExpr: VirExpr = {
    kind: "binary",
    op,
    left,
    right,
    ty,
    mathOnly: true,
  };
  const loCheck: VirExpr = {
    kind: "binary",
    op: "<=",
    left: { kind: "math_int", value: minV },
    right: mathExpr,
    ty: { kind: "bool" },
    mathOnly: true,
  };
  const hiCheck: VirExpr = {
    kind: "binary",
    op: "<=",
    left: mathExpr,
    right: { kind: "math_int", value: maxV },
    ty: { kind: "bool" },
    mathOnly: true,
  };
  return {
    kind: "binary",
    op: "&&",
    left: loCheck,
    right: hiCheck,
    ty: { kind: "bool" },
  };
}

function coerceExprToType(expr: VirExpr, toTy: VirType, span: SourceSpan): VirExpr {
  const fromTy = virExprTy(expr);
  if (fromTy.kind === "bool" && toTy.kind === "bool") return expr;
  if (fromTy.kind === "unit" && toTy.kind === "unit") return expr;
  if (isVirIntType(fromTy) && isVirIntType(toTy)) {
    if (sameIntType(fromTy, toTy)) return expr;
    if (expr.kind === "int_lit") {
      return { kind: "int_lit", value: expr.value, ty: toTy };
    }
    return { kind: "cast", operand: expr, fromTy, toTy, ty: toTy };
  }
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法将类型 ${fromTy.kind} 隐式转换至 ${toTy.kind}`, span);
}

/** 设计卡 FC-6：仅放行 NumWiden / LitWiden，其余 6 类 Coercion 失败关闭 */
function applyCoercions(
  expr: VirExpr,
  coercions: readonly Coercion[] | undefined,
  ctx: FnLowerCtx,
  span: SourceSpan,
): VirExpr {
  if (coercions === undefined || coercions.length === 0) return expr;
  let cur = expr;
  for (const c of coercions) {
    switch (c.kind) {
      case "NumWiden":
      case "LitWiden": {
        const toTy = lowerVirType(c.to, ctx.targetBits, span);
        cur = coerceExprToType(cur, toTy, span);
        break;
      }
      case "NullLift":
      case "ResultLift":
      case "ToDyn":
      case "ToHeapDyn":
      case "HeapUnbox":
      case "RcheckGuard":
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `FVM-2 暂不支持隐式转换 \`${c.kind}\``,
          span,
        );
    }
  }
  return cur;
}

function exprResultType(e: Expr, ctx: FnLowerCtx): VirType {
  if (e.ty === undefined) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `表达式节点 \`${e.kind}\` 缺少前端类型标注`, e.span);
  }
  return lowerVirType(e.ty, ctx.targetBits, e.span);
}

/** 构造字典序严格递减谓词：dCall <_lex dEntry */
function makeLexLtExpr(dCall: readonly VirExpr[], dEntry: readonly VirExpr[]): VirExpr {
  if (dCall.length === 0) return { kind: "bool_lit", value: false };
  let acc: VirExpr = { kind: "bool_lit", value: false };
  for (let i = dCall.length - 1; i >= 0; i -= 1) {
    const lt: VirExpr = {
      kind: "binary",
      op: "<",
      left: dCall[i]!,
      right: dEntry[i]!,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    if (i === dCall.length - 1) {
      acc = lt;
    } else {
      const eq: VirExpr = {
        kind: "binary",
        op: "==",
        left: dCall[i]!,
        right: dEntry[i]!,
        ty: { kind: "bool" },
        mathOnly: true,
      };
      acc = {
        kind: "binary",
        op: "||",
        left: lt,
        right: {
          kind: "binary",
          op: "&&",
          left: eq,
          right: acc,
          ty: { kind: "bool" },
        },
        ty: { kind: "bool" },
      };
    }
  }
  return acc;
}

// ============================================================================
// 表达式降级（设计卡 FC-2～FC-8：全 30 种 Expr 穷尽分派）
// ============================================================================

function lowerExpr(e: Expr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const raw = lowerExprRaw(e, out, ctx);
  return applyCoercions(raw, e.coerce, ctx, e.span);
}

function lowerExprRaw(e: Expr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  switch (e.kind) {
    case "LiteralExpr": {
      if (e.litKind === "bool") {
        return { kind: "bool_lit", value: e.value === "true" };
      }
      if (e.litKind === "int") {
        const ty = exprResultType(e, ctx);
        if (!isVirIntType(ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `整型字面量定型为非支持类型`, e.span);
        }
        const v = parseJennyIntLiteral(e.value);
        if (v === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法解析整型字面量 \`${e.value}\``, e.span);
        }
        return { kind: "int_lit", value: v, ty };
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持 \`${e.litKind}\` 字面量（仅支持整数与 bool）`,
        e.span,
      );
    }

    case "IdentExpr": {
      // 函数签名级契约（ensures / old / 自递归实参代入）模式：
      // 裸标识符（e.declKey === undefined）必须严格从签名形参/实参代入表解析，绝不穿透到当前块 lookupLocal
      // 防止返回点内层同名局部变量劫持形参名（缺陷 A 根本修复；模块级 const 带 declKey 不受影响）
      if (ctx.substMap !== null && e.declKey === undefined) {
        if (ctx.shadowedParamsAtReturn !== null && ctx.shadowedParamsAtReturn.has(e.name)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `返回点内层局部变量遮蔽了 ensures 引用的形参 \`${e.name}\`（D474 口径裁定前失败关闭）`,
            e.span,
          );
        }
        const sub = ctx.substMap.get(e.name);
        if (sub !== undefined) return sub;
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `契约表达式引用了非函数形参的局部绑定 \`${e.name}\``,
          e.span,
        );
      }
      // 1. 局部绑定 / 形参
      if (e.declKey === undefined) {
        const loc = lookupLocal(ctx, e.name);
        if (loc !== null) {
          return { kind: "var", name: loc.virName, ty: loc.ty };
        }
      }
      // 2. 全局 static（设计卡 FC-3 / S8 必须拒绝）
      if (e.declKey !== undefined && ctx.staticKeys.has(e.declKey)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `FVM-2 禁止在 @verify 函数中访问全局 static 变量 \`${e.name}\``,
          e.span,
        );
      }
      // 3. 模块级 const（复用 sema/const_eval.ts 单源求值）
      if (e.declKey !== undefined && ctx.constKeys.has(e.declKey)) {
        const ty = exprResultType(e, ctx);
        if (!isVirIntType(ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持非整型 const \`${e.name}\``, e.span);
        }
        const cv = ctx.evalConstBigInt(e);
        if (cv === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法在编译期求值常量 \`${e.name}\``, e.span);
        }
        return { kind: "int_lit", value: cv, ty };
      }
      // 兜底：若存在未挂 declKey 的局部常量或未识别标识符，严格失败关闭
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 无法解析标识符 \`${e.name}\`（可能是全局 static、外部模块项或未支持绑定）`,
        e.span,
      );
    }

    case "ResultExpr": {
      if (!ctx.allowResult || ctx.resultVarName === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `\`result\` 仅允许在函数 ensures 契约中使用`, e.span);
      }
      return { kind: "var", name: ctx.resultVarName, ty: ctx.retTy };
    }

    case "OldExpr": {
      if (!ctx.inEnsures) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `\`old(...)\` 仅允许在函数 ensures 契约中使用`, e.span);
      }
      // 在 old(...) 内部将可变参数映射到其入口快照名（或自递归调用前实参）
      const savedSubst = ctx.substMap;
      if (ctx.oldSubstMap !== null) {
        ctx.substMap = ctx.oldSubstMap;
      } else {
        const oldMap = new Map<string, VirExpr>();
        for (const p of ctx.paramEntries) {
          const snapName = p.oldName ?? p.name;
          oldMap.set(p.name, { kind: "var", name: snapName, ty: p.ty });
        }
        ctx.substMap = oldMap;
      }
      try {
        return lowerExpr(e.inner, out, ctx);
      } finally {
        ctx.substMap = savedSubst;
      }
    }

    case "FieldExpr": {
      // 设计卡 FC-3：仅放行标量内建常量 <IntType>.MIN / .MAX / .BITS
      if (e.target.kind === "IdentExpr" && e.target.declKey === undefined) {
        const bi = evalBuiltinIntConst(e.target.name, e.name, ctx.ptrBytes);
        if (bi !== null) {
          const ty = exprResultType(e, ctx);
          if (!isVirIntType(ty)) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `内建常量 \`${e.target.name}.${e.name}\` 类型不受支持`, e.span);
          }
          return { kind: "int_lit", value: bi.v, ty };
        }
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持成员/字段访问 \`.${e.name}\`（聚合体与切片留待 FVM-3a/3b）`,
        e.span,
      );
    }

    case "UnaryExpr": {
      if (e.op === "*") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持解引用运算符 `*`", e.span);
      }
      // 负字面量优化：未加括号的 `-128i8` / `-9223372036854775808` 应直接折为合法有符号字面量，避免伪溢出
      if (e.op === "-" && e.operand.kind === "LiteralExpr" && e.operand.litKind === "int" && !e.operand.grouped) {
        const ty = exprResultType(e, ctx);
        if (isVirIntType(ty) && ty.signed) {
          const mag = parseJennyIntLiteral(e.operand.value);
          if (mag !== null) {
            const negVal = -mag;
            const [minV, maxV] = intTypeBounds(ty);
            if (negVal >= minV && negVal <= maxV) {
              return { kind: "int_lit", value: negVal, ty };
            }
          }
        }
      }
      const operand = lowerExpr(e.operand, out, ctx);
      const ty = exprResultType(e, ctx);
      if (e.op === "!") {
        return { kind: "unary", op: "!", operand, ty: { kind: "bool" } };
      }
      if (e.op === "~") {
        ctx.usesBitwise = true;
        if (!isVirIntType(ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "按位取反 `~` 仅支持整数类型", e.span);
        }
        return { kind: "unary", op: "~", operand: coerceExprToType(operand, ty, e.span), ty };
      }
      // e.op === "-"
      if (!isVirIntType(ty) || !ty.signed) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "一元负 `-` 仅支持有符号整数", e.span);
      }
      const typedOp = coerceExprToType(operand, ty, e.span);
      if (!ctx.inSpecExpr) {
        const [minV] = intTypeBounds(ty);
        const notMin: VirExpr = {
          kind: "binary",
          op: "!=",
          left: typedOp,
          right: { kind: "int_lit", value: minV, ty },
          ty: { kind: "bool" },
        };
        out.push({
          kind: "assert",
          goal: makeGoal(ctx, "arith_overflow", e.span, `一元负溢出: -x != ${intTypeLabel(ty)}.MIN`, notMin),
        });
      }
      return { kind: "unary", op: "-", operand: typedOp, ty };
    }

    case "BinaryExpr": {
      if (e.inst?.opCall !== undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持用户运算符重载 \`${e.op}\``, e.span);
      }
      if (e.op === "??" || e.op === ".." || e.op === "..=") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持独立二元运算符 \`${e.op}\``, e.span);
      }
      // 短路逻辑运算符：非规约上下文显式降为结构化 if（由 loop_cut 降 CFG，确保右侧隐式目标携带左侧路径条件）
      if (e.op === "&&" || e.op === "||") {
        if (ctx.inSpecExpr) {
          const l = lowerExpr(e.left, out, ctx);
          const r = lowerExpr(e.right, out, ctx);
          return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" } };
        }
        const lv = lowerExpr(e.left, out, ctx);
        const rhsStmts: VirStmt[] = [];
        const rv = lowerExpr(e.right, rhsStmts, ctx);
        if (rhsStmts.length === 0) {
          return { kind: "binary", op: e.op, left: lv, right: rv, ty: { kind: "bool" } };
        }
        const tmp = freshTmp(ctx, "sc");
        out.push({ kind: "decl", name: tmp, ty: { kind: "bool" }, init: lv, span: e.span });
        const cond: VirExpr = e.op === "&&" ? lv : { kind: "unary", op: "!", operand: lv, ty: { kind: "bool" } };
        out.push({
          kind: "if",
          cond,
          thenStmts: [...rhsStmts, { kind: "assign", target: tmp, value: rv, span: e.span }],
          elseStmts: [],
          span: e.span,
        });
        return { kind: "var", name: tmp, ty: { kind: "bool" } };
      }

      const lRaw = lowerExpr(e.left, out, ctx);
      const rRaw = lowerExpr(e.right, out, ctx);

      // 比较运算
      if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
        const lTy = virExprTy(lRaw);
        const rTy = virExprTy(rRaw);
        let l = lRaw;
        let r = rRaw;
        if (e.inst?.binop !== undefined && e.inst.binop !== "bool") {
          const opTy = scalarNameToVirInt(e.inst.binop, ctx.targetBits, e.span);
          l = coerceExprToType(l, opTy, e.span);
          r = coerceExprToType(r, opTy, e.span);
        } else if (isVirIntType(lTy) && isVirIntType(rTy) && !sameIntType(lTy, rTy)) {
          const wider = lTy.bits >= rTy.bits ? lTy : rTy;
          l = coerceExprToType(l, wider, e.span);
          r = coerceExprToType(r, wider, e.span);
        }
        return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" } };
      }

      // 移位运算（规范参考卷 02 §1.4 允许移位量类型与被移位值不同；<< 不设值溢出目标，对齐 x7）
      if (e.op === "<<" || e.op === ">>") {
        ctx.usesBitwise = true;
        const resTy = exprResultType(e, ctx);
        if (!isVirIntType(resTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `移位运算 \`${e.op}\` 仅支持整数类型`, e.span);
        }
        const l = coerceExprToType(lRaw, resTy, e.span);
        const rTy = virExprTy(rRaw);
        if (!isVirIntType(rTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `移位量必须为整数类型`, e.span);
        }
        if (!ctx.inSpecExpr) {
          const geZero: VirExpr = {
            kind: "binary",
            op: "<=",
            left: { kind: "int_lit", value: 0n, ty: rTy },
            right: rRaw,
            ty: { kind: "bool" },
          };
          const ltBits: VirExpr = {
            kind: "binary",
            op: "<",
            left: rRaw,
            right: { kind: "int_lit", value: BigInt(resTy.bits), ty: rTy },
            ty: { kind: "bool" },
          };
          const boundsExpr: VirExpr = rTy.signed
            ? { kind: "binary", op: "&&", left: geZero, right: ltBits, ty: { kind: "bool" } }
            : ltBits;
          out.push({
            kind: "assert",
            goal: makeGoal(ctx, "shift_bounds", e.span, `移位越界检查: 0 <= rhs < ${resTy.bits}`, boundsExpr),
          });
        }
        return { kind: "binary", op: e.op, left: l, right: rRaw, ty: resTy };
      }

      // 按位逻辑运算
      if (e.op === "&" || e.op === "|" || e.op === "^") {
        ctx.usesBitwise = true;
        const resTy = resolveIntBinopType(e, ctx);
        const l = coerceExprToType(lRaw, resTy, e.span);
        const r = coerceExprToType(rRaw, resTy, e.span);
        return { kind: "binary", op: e.op, left: l, right: r, ty: resTy };
      }

      // 算术运算 + - * / %
      if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%") {
        const resTy = resolveIntBinopType(e, ctx);
        const l = coerceExprToType(lRaw, resTy, e.span);
        const r = coerceExprToType(rRaw, resTy, e.span);
        if (!ctx.inSpecExpr) {
          if (e.op === "+" || e.op === "-" || e.op === "*") {
            const labelOp = e.op === "+" ? "加法溢出" : e.op === "-" ? "减法溢出" : "乘法溢出";
            out.push({
              kind: "assert",
              goal: makeGoal(ctx, "arith_overflow", e.span, `${labelOp} (${intTypeLabel(resTy)})`, makeRangeGoalExpr(e.op, l, r, resTy)),
            });
          } else {
            // / 或 %
            const nonZero: VirExpr = {
              kind: "binary",
              op: "!=",
              left: r,
              right: { kind: "int_lit", value: 0n, ty: resTy },
              ty: { kind: "bool" },
            };
            out.push({
              kind: "assert",
              goal: makeGoal(ctx, "div_by_zero", e.span, `除零检查 (${e.op})`, nonZero),
            });
            if (resTy.signed) {
              const [minV] = intTypeBounds(resTy);
              const notMinNeg1: VirExpr = {
                kind: "unary",
                op: "!",
                operand: {
                  kind: "binary",
                  op: "&&",
                  left: { kind: "binary", op: "==", left: l, right: { kind: "int_lit", value: minV, ty: resTy }, ty: { kind: "bool" } },
                  right: { kind: "binary", op: "==", left: r, right: { kind: "int_lit", value: -1n, ty: resTy }, ty: { kind: "bool" } },
                  ty: { kind: "bool" },
                },
                ty: { kind: "bool" },
              };
              out.push({
                kind: "assert",
                goal: makeGoal(
                  ctx,
                  "arith_overflow",
                  e.span,
                  `有符号${e.op === "/" ? "除法" : "取余"}溢出 (${intTypeLabel(resTy)}.MIN ${e.op} -1)`,
                  notMinNeg1,
                ),
              });
            }
          }
        }
        return { kind: "binary", op: e.op, left: l, right: r, ty: resTy };
      }

      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持二元运算符 \`${e.op}\``, e.span);
    }

    case "CastExpr": {
      if (e.checked) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持可空转型 `.try_as<T>()`（留待 FVM-3a）", e.span);
      }
      const operand = lowerExpr(e.target, out, ctx);
      const fromTy = virExprTy(operand);
      const toTy = lowerVirType(e.toType, ctx.targetBits, e.span);
      if (!isVirIntType(fromTy) || !isVirIntType(toTy)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 的 `.as<U>()` 仅支持整数间显式转型", e.span);
      }
      // 规范参考卷 02 §1.3 第 7 条 & x9：零溢出目标，低位模截断
      return { kind: "cast", operand, fromTy, toTy, ty: toTy };
    }

    case "IfExpr": {
      const ty = exprResultType(e, ctx);
      if (ty.kind === "unit") {
        lowerIfStmt(e, out, ctx);
        return { kind: "bool_lit", value: true };
      }
      const resName = freshTmp(ctx, "ifv");
      // 声明未定初值占位（随后两个分支各自赋值，保证全路径赋值）
      const zeroInit = defaultDummyExpr(ty);
      out.push({ kind: "decl", name: resName, ty, init: zeroInit, span: e.span });
      lowerIfValueInto(e, resName, ty, out, ctx);
      return { kind: "var", name: resName, ty };
    }

    case "CallExpr": {
      return lowerSelfRecursiveCall(e, out, ctx);
    }

    // 设计卡 FC-2：以下全部 20 种 Expr 在 FVM-2 严格失败关闭
    case "SelfExpr":
    case "NullExpr":
    case "OwnExpr":
    case "IsTestExpr":
    case "DivergeExpr":
    case "IndexExpr":
    case "OptChainExpr":
    case "PropagateExpr":
    case "AwaitExpr":
    case "TypeQueryExpr":
    case "CatchExpr":
    case "MatchExpr":
    case "ClosureExpr":
    case "ConstructExpr":
    case "NewExpr":
    case "ArrayLitExpr":
    case "TupleExpr":
    case "SpinExpr":
    case "ConstBlockExpr":
    case "ErrorExpr":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持表达式 \`${e.kind}\`（仅支持标量算术/逻辑/位运算、转型、控制流与自递归）`,
        e.span,
      );
  }
}

function scalarNameToVirInt(name: string, targetBits: 32 | 64, span: SourceSpan): VirIntType {
  if (name === "isize") return { kind: "int", signed: true, bits: targetBits, isPlatform: true };
  if (name === "usize") return { kind: "int", signed: false, bits: targetBits, isPlatform: true };
  const fixed = FIXED_INT_SPECS[name];
  if (fixed !== undefined) return { kind: "int", signed: fixed.signed, bits: fixed.bits };
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `不支持的二元运算宽类型 \`${name}\``, span);
}

function resolveIntBinopType(e: Extract<Expr, { kind: "BinaryExpr" }>, ctx: FnLowerCtx): VirIntType {
  if (e.inst?.binop !== undefined) {
    return scalarNameToVirInt(e.inst.binop, ctx.targetBits, e.span);
  }
  const ty = exprResultType(e, ctx);
  if (!isVirIntType(ty)) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `运算符 \`${e.op}\` 仅支持整数类型`, e.span);
  }
  return ty;
}

function defaultDummyExpr(ty: VirType): VirExpr {
  if (ty.kind === "bool") return { kind: "bool_lit", value: false };
  if (ty.kind === "int") return { kind: "int_lit", value: 0n, ty };
  return { kind: "bool_lit", value: false };
}

/** 设计卡 FC-7：仅放行直接自递归调用（requires + full 档 decreases + 归纳假设） */
function lowerSelfRecursiveCall(e: CallExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  if (ctx.inSpecExpr) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持在规约表达式中调用函数", e.span);
  }
  if (e.typeArgs !== undefined && e.typeArgs.length > 0) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持泛型函数调用", e.span);
  }
  const callee = e.inst?.callee;
  const isSelfCall =
    callee !== undefined &&
    callee.kind === "fn" &&
    (callee.fn === ctx.currentFnDecl ||
      (ctx.pairedBpDecl !== null && callee.fn === ctx.pairedBpDecl) ||
      (callee.fn.name === ctx.fnName &&
        e.callee.kind === "IdentExpr" &&
        (e.callee.declKey === ctx.fnKey || e.callee.declKey === declKeyOf(ctx.moduleKey, ctx.fnName))));
  if (!isSelfCall) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `FVM-2 暂不支持跨函数/方法/内建/间接调用（仅支持直接自递归调用；跨函数摘要留待 FVM-3a）`,
      e.span,
    );
  }
  if (e.args.length !== ctx.paramEntries.length) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "自递归调用实参数量与形参不匹配（不支持默认实参）", e.span);
  }

  // 1. 按左到右求值所有实参，并记录 mut 实参的源变量名
  const argExprs: VirExpr[] = [];
  const mutArgTargets: { readonly param: VirParam; readonly targetVar: string; readonly preVal: VirExpr }[] = [];
  for (let i = 0; i < e.args.length; i += 1) {
    const arg = e.args[i]!;
    const param = ctx.paramEntries[i]!;
    if (arg.name !== null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 自递归暂不支持具名实参重排", arg.span);
    }
    if (arg.mode === "own") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持 own 实参", arg.span);
    }
    const val = lowerExpr(arg.value, out, ctx);
    const typedVal = coerceExprToType(val, param.ty, arg.span);
    argExprs.push(typedVal);
    if (param.mutable) {
      if (arg.value.kind !== "IdentExpr") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 自递归 mut 实参仅支持局部标量变量", arg.span);
      }
      const loc = lookupLocal(ctx, arg.value.name);
      if (loc === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `找不到 mut 实参 \`${arg.value.name}\``, arg.span);
      }
      const preTmp = freshTmp(ctx, `pre_${param.name}`);
      out.push({ kind: "decl", name: preTmp, ty: param.ty, init: typedVal, span: arg.span });
      mutArgTargets.push({ param, targetVar: loc.virName, preVal: { kind: "var", name: preTmp, ty: param.ty } });
    }
  }

  const preSubst = new Map<string, VirExpr>();
  for (let i = 0; i < ctx.paramEntries.length; i += 1) {
    preSubst.set(ctx.paramEntries[i]!.name, argExprs[i]!);
  }

  // 2. 校验被调方前置 requires
  for (const req of ctx.rawRequires) {
    const reqExpr = lowerSpecExprWithSubst(req.expr, preSubst, null, false, null, ctx);
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "callee_requires", e.span, `自递归前置 requires (${ctx.fnName})`, reqExpr),
    });
  }

  // 3. full 档校验自递归停机度量 decreases_nonneg + decreases_strict
  if (ctx.level === "full") {
    if (ctx.rawDecreases === null || ctx.rawDecreases.length === 0) {
      throw new FvLowerError(
        "FV_MISSING_DECREASES",
        `full 档自递归函数 \`${ctx.fnName}\` 必须声明 decreases 停机度量`,
        e.span,
      );
    }
    const callDecs: VirExpr[] = [];
    for (let i = 0; i < ctx.rawDecreases.length; i += 1) {
      const decExpr = lowerSpecExprWithSubst(ctx.rawDecreases[i]!, preSubst, null, false, null, ctx);
      callDecs.push(decExpr);
      const nonneg: VirExpr = {
        kind: "binary",
        op: "<=",
        left: { kind: "math_int", value: 0n },
        right: decExpr,
        ty: { kind: "bool" },
        mathOnly: true,
      };
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "decreases_nonneg", e.span, `自递归停机度量非负 #${i + 1}`, nonneg),
      });
    }
    const entryDecs: VirExpr[] = ctx.fnDecEntryVars.map((v, i) => ({
      kind: "var",
      name: v,
      ty: virExprTy(callDecs[i]!),
    }));
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "decreases_strict", e.span, `自递归停机度量严格递减 (${ctx.fnName})`, makeLexLtExpr(callDecs, entryDecs)),
    });
  }

  // 4. Havoc 返回值与 mut 实参
  const havocTargets: { readonly name: string; readonly ty: VirType }[] = [];
  let retTmp: string | null = null;
  if (ctx.retTy.kind !== "unit") {
    retTmp = freshTmp(ctx, "callret");
    out.push({ kind: "decl", name: retTmp, ty: ctx.retTy, init: defaultDummyExpr(ctx.retTy), span: e.span });
    havocTargets.push({ name: retTmp, ty: ctx.retTy });
  }
  for (const m of mutArgTargets) {
    havocTargets.push({ name: m.targetVar, ty: m.param.ty });
  }
  if (havocTargets.length > 0) {
    out.push({ kind: "havoc", targets: havocTargets, span: e.span });
  }

  // 5. 仅在 contracts / full 档（同次验证正在证自身 ensures）注入归纳假设 assume(ensures)
  if ((ctx.level === "contracts" || ctx.level === "full") && ctx.rawEnsures.length > 0) {
    const postSubst = new Map<string, VirExpr>(preSubst);
    const oldSubst = new Map<string, VirExpr>(preSubst);
    for (const m of mutArgTargets) {
      postSubst.set(m.param.name, { kind: "var", name: m.targetVar, ty: m.param.ty });
      oldSubst.set(m.param.name, m.preVal);
    }
    for (const ens of ctx.rawEnsures) {
      const ensExpr = lowerSpecExprWithSubst(ens.expr, postSubst, oldSubst, true, retTmp, ctx);
      out.push({ kind: "assume", expr: ensExpr, span: e.span });
    }
  }

  return retTmp !== null ? { kind: "var", name: retTmp, ty: ctx.retTy } : { kind: "bool_lit", value: true };
}

function lowerSpecExprWithSubst(
  expr: Expr,
  subst: ReadonlyMap<string, VirExpr> | null,
  oldSubst: ReadonlyMap<string, VirExpr> | null,
  inEnsures: boolean,
  resultVarName: string | null,
  ctx: FnLowerCtx,
  shadowedParamsAtReturn: ReadonlySet<string> | null = null,
): VirExpr {
  const prevSpec = ctx.inSpecExpr;
  const prevEns = ctx.inEnsures;
  const prevAllowRes = ctx.allowResult;
  const prevResVar = ctx.resultVarName;
  const prevSubst = ctx.substMap;
  const prevOldSubst = ctx.oldSubstMap;
  const prevShadowed = ctx.shadowedParamsAtReturn;

  ctx.inSpecExpr = true;
  ctx.inEnsures = inEnsures;
  ctx.allowResult = inEnsures && resultVarName !== null;
  ctx.resultVarName = resultVarName;
  ctx.substMap = subst;
  ctx.oldSubstMap = oldSubst;
  ctx.shadowedParamsAtReturn = shadowedParamsAtReturn;
  try {
    const dummyOut: VirStmt[] = [];
    const res = lowerExpr(expr, dummyOut, ctx);
    if (dummyOut.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式中不允许包含控制流或副作用", expr.span);
    }
    return res;
  } finally {
    ctx.inSpecExpr = prevSpec;
    ctx.inEnsures = prevEns;
    ctx.allowResult = prevAllowRes;
    ctx.resultVarName = prevResVar;
    ctx.substMap = prevSubst;
    ctx.oldSubstMap = prevOldSubst;
    ctx.shadowedParamsAtReturn = prevShadowed;
  }
}

// ============================================================================
// 语句与块降级（设计卡 FC-8～FC-14：全 17 种 Stmt 穷尽分派）
// ============================================================================

function lowerBlock(block: Block, out: VirStmt[], ctx: FnLowerCtx): VirExpr | null {
  ctx.scopes.push(new Map());
  try {
    for (const st of block.stmts) {
      lowerStmt(st, out, ctx);
    }
    if (block.tail !== null) {
      return lowerExpr(block.tail, out, ctx);
    }
    return null;
  } finally {
    ctx.scopes.pop();
  }
}

function lowerIfStmt(e: IfExpr, out: VirStmt[], ctx: FnLowerCtx): void {
  const cond = lowerExpr(e.cond, out, ctx);
  const thenStmts: VirStmt[] = [];
  lowerBlock(e.then, thenStmts, ctx);
  const elseStmts: VirStmt[] = [];
  if (e.elseBranch !== null) {
    if (e.elseBranch.kind === "Block") {
      lowerBlock(e.elseBranch, elseStmts, ctx);
    } else {
      lowerIfStmt(e.elseBranch, elseStmts, ctx);
    }
  }
  out.push({ kind: "if", cond, thenStmts, elseStmts, span: e.span });
}

function lowerIfValueInto(e: IfExpr, targetVar: string, targetTy: VirType, out: VirStmt[], ctx: FnLowerCtx): void {
  const cond = lowerExpr(e.cond, out, ctx);
  const thenStmts: VirStmt[] = [];
  const thenVal = lowerBlock(e.then, thenStmts, ctx);
  if (thenVal !== null) {
    thenStmts.push({ kind: "assign", target: targetVar, value: coerceExprToType(thenVal, targetTy, e.span), span: e.span });
  }
  const elseStmts: VirStmt[] = [];
  if (e.elseBranch !== null) {
    if (e.elseBranch.kind === "Block") {
      const elseVal = lowerBlock(e.elseBranch, elseStmts, ctx);
      if (elseVal !== null) {
        elseStmts.push({ kind: "assign", target: targetVar, value: coerceExprToType(elseVal, targetTy, e.span), span: e.span });
      }
    } else {
      lowerIfValueInto(e.elseBranch, targetVar, targetTy, elseStmts, ctx);
    }
  }
  out.push({ kind: "if", cond, thenStmts, elseStmts, span: e.span });
}

/** 递归收集语句级 `@trusted` 的外层写入集并封闭全部子表达式副作用（设计卡 FC-13 / S8 / 缺陷 B 根本修复） */
function collectTrustedWrites(
  stmt: Stmt,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
): void {
  switch (stmt.kind) {
    case "ValStmt": {
      checkTrustedExpr(stmt.value, localDeclared, written, ctx, false);
      if (stmt.pattern.kind === "PatternBinding") {
        localDeclared.add(stmt.pattern.name);
      } else if (stmt.pattern.kind !== "PatternWildcard") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持模式 \`${stmt.pattern.kind}\``, stmt.span);
      }
      return;
    }
    case "VarStmt": {
      checkTrustedExpr(stmt.value, localDeclared, written, ctx, false);
      localDeclared.add(stmt.name);
      return;
    }
    case "AssignStmt": {
      if (stmt.target.path.length > 0) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持字段/索引/解引用左值写入", stmt.span);
      }
      if (stmt.inst?.opCall !== undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持用户复合赋值重载 \`${stmt.op}\``, stmt.span);
      }
      checkTrustedExpr(stmt.value, localDeclared, written, ctx, false);
      if (!localDeclared.has(stmt.target.base)) {
        const loc = lookupLocal(ctx, stmt.target.base);
        if (loc === null) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `@trusted 语句写入了非局部标量目标 \`${stmt.target.base}\`（可能是全局 static）`,
            stmt.span,
          );
        }
        written.set(loc.virName, loc.ty);
      }
      return;
    }
    case "ExprStmt": {
      checkTrustedExpr(stmt.expr, localDeclared, written, ctx, false);
      return;
    }
    case "WhileStmt": {
      checkTrustedExpr(stmt.cond, localDeclared, written, ctx, false);
      collectTrustedBlockWrites(stmt.body, new Set(localDeclared), written, ctx);
      return;
    }
    case "ForStmt": {
      checkTrustedExpr(stmt.iter, localDeclared, written, ctx, true);
      const inner = new Set(localDeclared);
      if (stmt.item !== null) inner.add(stmt.item);
      collectTrustedBlockWrites(stmt.body, inner, written, ctx);
      return;
    }
    case "AnnotatedStmt": {
      collectTrustedWrites(stmt.stmt, localDeclared, written, ctx);
      return;
    }
    case "ReturnStmt":
    case "BreakStmt":
    case "ContinueStmt":
    case "GuardStmt":
    case "RaiseStmt":
    case "YieldStmt":
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
    case "DropStmt":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-2 暂不支持在语句级 @trusted 中包含控制流或域语句 \`${stmt.kind}\``,
        stmt.span,
      );
  }
}

function collectTrustedBlockWrites(
  block: Block,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
): void {
  for (const st of block.stmts) {
    collectTrustedWrites(st, localDeclared, written, ctx);
  }
  if (block.tail !== null) {
    checkTrustedExpr(block.tail, localDeclared, written, ctx, false);
  }
}

/** 穷尽检查语句级 `@trusted` 内任意子表达式，拦截全部调用/重载/未知副作用（缺陷 B 根本修复） */
function checkTrustedExpr(
  e: Expr,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
  allowRangeOp: boolean,
): void {
  switch (e.kind) {
    case "LiteralExpr": {
      if (e.litKind === "int" || e.litKind === "bool") return;
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持 \`${e.litKind}\` 字面量`, e.span);
    }
    case "IdentExpr": {
      if (e.declKey !== undefined && ctx.staticKeys.has(e.declKey)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内禁止访问全局 static \`${e.name}\``, e.span);
      }
      return;
    }
    case "FieldExpr": {
      if (e.target.kind === "IdentExpr" && e.target.declKey === undefined && evalBuiltinIntConst(e.target.name, e.name, ctx.ptrBytes) !== null) {
        return;
      }
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持字段/成员访问 \`.${e.name}\``, e.span);
    }
    case "UnaryExpr": {
      if (e.op === "*") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持解引用 `*`", e.span);
      }
      checkTrustedExpr(e.operand, localDeclared, written, ctx, false);
      return;
    }
    case "BinaryExpr": {
      if (e.inst?.opCall !== undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持用户运算符重载 \`${e.op}\``, e.span);
      }
      if ((e.op === ".." || e.op === "..=") && !allowRangeOp) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持独立区间运算符 \`${e.op}\``, e.span);
      }
      if (e.op === "??") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持空合并运算符 `??`", e.span);
      }
      checkTrustedExpr(e.left, localDeclared, written, ctx, false);
      checkTrustedExpr(e.right, localDeclared, written, ctx, false);
      return;
    }
    case "CastExpr": {
      if (e.checked) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持 `.try_as<T>()`", e.span);
      }
      checkTrustedExpr(e.target, localDeclared, written, ctx, false);
      return;
    }
    case "IfExpr": {
      checkTrustedExpr(e.cond, localDeclared, written, ctx, false);
      collectTrustedBlockWrites(e.then, new Set(localDeclared), written, ctx);
      if (e.elseBranch !== null) {
        if (e.elseBranch.kind === "Block") {
          collectTrustedBlockWrites(e.elseBranch, new Set(localDeclared), written, ctx);
        } else {
          checkTrustedExpr(e.elseBranch, localDeclared, written, ctx, false);
        }
      }
      return;
    }
    case "CallExpr":
    case "NewExpr":
    case "ClosureExpr":
    case "AwaitExpr":
    case "SelfExpr":
    case "ResultExpr":
    case "NullExpr":
    case "OldExpr":
    case "OwnExpr":
    case "IsTestExpr":
    case "DivergeExpr":
    case "IndexExpr":
    case "OptChainExpr":
    case "PropagateExpr":
    case "TypeQueryExpr":
    case "CatchExpr":
    case "MatchExpr":
    case "ConstructExpr":
    case "ArrayLitExpr":
    case "TupleExpr":
    case "SpinExpr":
    case "ConstBlockExpr":
    case "ErrorExpr":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `@trusted 语句内含调用或未支持表达式 \`${e.kind}\`，无法静态封闭写入集`,
        e.span,
      );
  }
}

function lowerStmt(st: Stmt, out: VirStmt[], ctx: FnLowerCtx): void {
  switch (st.kind) {
    case "ValStmt": {
      const val = lowerExpr(st.value, out, ctx);
      const valTy = st.typeAnn !== null ? lowerVirType(st.typeAnn, ctx.targetBits, st.span) : virExprTy(val);
      const typedVal = coerceExprToType(val, valTy, st.span);
      if (st.pattern.kind === "PatternWildcard") {
        // 丢弃值但已保留所有副作用与隐式目标
        return;
      }
      if (st.pattern.kind === "PatternBinding") {
        if (st.pattern.mode === "own") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持 own 模式绑定", st.span);
        }
        const loc = declareLocal(ctx, st.pattern.name, valTy, false);
        out.push({ kind: "decl", name: loc.virName, ty: valTy, init: typedVal, span: st.span, sourceName: loc.sourceName });
        return;
      }
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持解构模式 \`${st.pattern.kind}\``, st.span);
    }

    case "VarStmt": {
      const val = lowerExpr(st.value, out, ctx);
      const varTy = st.typeAnn !== null ? lowerVirType(st.typeAnn, ctx.targetBits, st.span) : virExprTy(val);
      const typedVal = coerceExprToType(val, varTy, st.span);
      const loc = declareLocal(ctx, st.name, varTy, true);
      out.push({ kind: "decl", name: loc.virName, ty: varTy, init: typedVal, span: st.span, sourceName: loc.sourceName });
      return;
    }

    case "AssignStmt": {
      // 设计卡 FC-10：仅支持局部标量左值与内建标量复合赋值
      if (st.target.path.length > 0) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持字段/索引/解引用左值赋值", st.span);
      }
      if (st.inst?.opCall !== undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持用户复合赋值重载 \`${st.op}\``, st.span);
      }
      const loc = lookupLocal(ctx, st.target.base);
      if (loc === null) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `FVM-2 禁止赋值非局部标量目标 \`${st.target.base}\`（可能是全局 static）`,
          st.span,
        );
      }
      const rhsRaw = lowerExpr(st.value, out, ctx);
      if (st.op === "=") {
        out.push({ kind: "assign", target: loc.virName, value: coerceExprToType(rhsRaw, loc.ty, st.span), span: st.span });
        return;
      }
      // 复合赋值 op= 展开为等价二元运算并保留全部隐式故障目标
      const binOp = st.op.slice(0, -1);
      if (!isVirIntType(loc.ty)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `复合赋值 \`${st.op}\` 仅支持整数变量`, st.span);
      }
      const lhsExpr: VirExpr = { kind: "var", name: loc.virName, ty: loc.ty };
      const computed = lowerCompoundArith(binOp, lhsExpr, rhsRaw, loc.ty, st.span, out, ctx);
      out.push({ kind: "assign", target: loc.virName, value: computed, span: st.span });
      return;
    }

    case "GuardStmt": {
      const cond = lowerExpr(st.cond, out, ctx);
      const elseStmts: VirStmt[] = [];
      lowerBlock(st.elseBlock, elseStmts, ctx);
      out.push({
        kind: "if",
        cond: { kind: "unary", op: "!", operand: cond, ty: { kind: "bool" } },
        thenStmts: elseStmts,
        elseStmts: [],
        span: st.span,
      });
      return;
    }

    case "WhileStmt": {
      lowerWhileStmt(st, out, ctx);
      return;
    }

    case "ForStmt": {
      lowerForStmt(st, out, ctx);
      return;
    }

    case "BreakStmt": {
      if (st.label !== null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持带标签 \`break ${st.label}\`（MVP-Q7）`, st.span);
      }
      out.push({ kind: "break", span: st.span });
      return;
    }

    case "ContinueStmt": {
      if (st.label !== null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持带标签 \`continue ${st.label}\`（MVP-Q7）`, st.span);
      }
      out.push({ kind: "continue", span: st.span });
      return;
    }

    case "ReturnStmt": {
      let retVal: VirExpr | null = null;
      if (st.value !== null) {
        const raw = lowerExpr(st.value, out, ctx);
        retVal = coerceExprToType(raw, ctx.retTy, st.span);
      }
      emitReturnEnsures(retVal, st.span, out, ctx);
      out.push({ kind: "return", value: retVal, span: st.span });
      return;
    }

    case "AnnotatedStmt": {
      // 设计卡 FC-13 / S8：仅放行 @trusted("非空理由")，跳过内部目标检查但保留写集 havoc + TCB
      if (st.attr.name !== "trusted") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持语句属性 \`@${st.attr.name}\``, st.span);
      }
      const reason = parseTrustedReason(st.attr);
      if (reason === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 必须提供非空字符串理由", st.span);
      }
      ctx.tcbEntries.push({
        kind: "trusted_stmt",
        fnKey: ctx.fnKey,
        span: st.span,
        reason,
      });
      const written = new Map<string, VirType>();
      collectTrustedWrites(st.stmt, new Set(), written, ctx);
      if (written.size > 0) {
        const targets = [...written.entries()].map(([name, ty]) => ({ name, ty }));
        out.push({ kind: "havoc", targets, span: st.span });
      }
      return;
    }

    case "ExprStmt": {
      if (st.expr.kind === "IfExpr") {
        lowerIfStmt(st.expr, out, ctx);
      } else {
        lowerExpr(st.expr, out, ctx);
      }
      return;
    }

    // 设计卡 FC-14：以下 6 类语句在 FVM-2 严格失败关闭
    case "RaiseStmt":
    case "YieldStmt":
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
    case "DropStmt":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持语句 \`${st.kind}\``, st.span);
  }
}

function lowerCompoundArith(
  binOp: string,
  lhs: VirExpr,
  rhsRaw: VirExpr,
  ty: VirIntType,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): VirExpr {
  if (binOp === "<<" || binOp === ">>") {
    ctx.usesBitwise = true;
    const rTy = virExprTy(rhsRaw);
    if (!isVirIntType(rTy)) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "移位复合赋值右操作数必须为整数", span);
    }
    const geZero: VirExpr = {
      kind: "binary",
      op: "<=",
      left: { kind: "int_lit", value: 0n, ty: rTy },
      right: rhsRaw,
      ty: { kind: "bool" },
    };
    const ltBits: VirExpr = {
      kind: "binary",
      op: "<",
      left: rhsRaw,
      right: { kind: "int_lit", value: BigInt(ty.bits), ty: rTy },
      ty: { kind: "bool" },
    };
    const bounds = rTy.signed
      ? ({ kind: "binary", op: "&&", left: geZero, right: ltBits, ty: { kind: "bool" } } as const)
      : ltBits;
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "shift_bounds", span, `移位复合赋值越界检查: 0 <= rhs < ${ty.bits}`, bounds),
    });
    return { kind: "binary", op: binOp, left: lhs, right: rhsRaw, ty };
  }
  const rhs = coerceExprToType(rhsRaw, ty, span);
  if (binOp === "&" || binOp === "|" || binOp === "^") {
    ctx.usesBitwise = true;
    return { kind: "binary", op: binOp, left: lhs, right: rhs, ty };
  }
  if (binOp === "+" || binOp === "-" || binOp === "*") {
    const labelOp = binOp === "+" ? "加法溢出" : binOp === "-" ? "减法溢出" : "乘法溢出";
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "arith_overflow", span, `复合赋值${labelOp} (${intTypeLabel(ty)})`, makeRangeGoalExpr(binOp, lhs, rhs, ty)),
    });
    return { kind: "binary", op: binOp, left: lhs, right: rhs, ty };
  }
  if (binOp === "/" || binOp === "%") {
    const nonZero: VirExpr = {
      kind: "binary",
      op: "!=",
      left: rhs,
      right: { kind: "int_lit", value: 0n, ty },
      ty: { kind: "bool" },
    };
    out.push({ kind: "assert", goal: makeGoal(ctx, "div_by_zero", span, `复合赋值除零检查 (${binOp}=)`, nonZero) });
    if (ty.signed) {
      const [minV] = intTypeBounds(ty);
      const notMinNeg1: VirExpr = {
        kind: "unary",
        op: "!",
        operand: {
          kind: "binary",
          op: "&&",
          left: { kind: "binary", op: "==", left: lhs, right: { kind: "int_lit", value: minV, ty }, ty: { kind: "bool" } },
          right: { kind: "binary", op: "==", left: rhs, right: { kind: "int_lit", value: -1n, ty }, ty: { kind: "bool" } },
          ty: { kind: "bool" },
        },
        ty: { kind: "bool" },
      };
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "arith_overflow", span, `复合赋值有符号除余溢出 (${intTypeLabel(ty)}.MIN ${binOp} -1)`, notMinNeg1),
      });
    }
    return { kind: "binary", op: binOp, left: lhs, right: rhs, ty };
  }
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持复合赋值运算符 \`${binOp}=\``, span);
}

function lowerWhileStmt(st: WhileStmt, out: VirStmt[], ctx: FnLowerCtx): void {
  if (ctx.level === "full" && (st.decreases === undefined || st.decreases.length === 0)) {
    throw new FvLowerError("FV_MISSING_DECREASES", "full 档下 while 循环必须声明 decreases 停机度量", st.span);
  }
  const condStmts: VirStmt[] = [];
  const cond = lowerExpr(st.cond, condStmts, ctx);

  const invariants = (st.invariants ?? []).map((inv, idx) => ({
    expr: lowerSpecExprWithSubst(inv, null, null, false, null, ctx),
    span: inv.span,
    label: `循环不变式 #${idx + 1}`,
  }));

  const decreases =
    st.decreases !== undefined && st.decreases.length > 0
      ? st.decreases.map((dec, idx) => ({
          expr: lowerSpecExprWithSubst(dec, null, null, false, null, ctx),
          span: dec.span,
          label: `循环停机度量 #${idx + 1}`,
        }))
      : null;

  const body: VirStmt[] = [];
  lowerBlock(st.body, body, ctx);

  out.push({
    kind: "while",
    condStmts,
    cond,
    invariants,
    decreases,
    body,
    span: st.span,
  });
}

function lowerForStmt(st: ForStmt, out: VirStmt[], ctx: FnLowerCtx): void {
  // 设计卡 FC-12：仅放行单绑定整型区间 for i in lo..hi / lo..=hi
  if (
    st.item === null ||
    st.itemPattern !== null ||
    st.second !== null ||
    st.itemMode !== null ||
    st.iterMode !== null ||
    st.iterFn !== undefined
  ) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 的 for 循环仅支持单绑定整型区间 `for i in lo..hi` / `lo..=hi`", st.span);
  }
  if (st.iter.kind !== "BinaryExpr" || (st.iter.op !== ".." && st.iter.op !== "..=")) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 的 for 循环仅支持整型区间迭代源 `lo..hi` / `lo..=hi`", st.span);
  }
  const inclusive = st.iter.op === "..=";

  const loStmts: VirStmt[] = [];
  const loRaw = lowerExpr(st.iter.left, loStmts, ctx);
  const hiStmts: VirStmt[] = [];
  const hiRaw = lowerExpr(st.iter.right, hiStmts, ctx);

  const itemTyRaw =
    st.itemType !== null
      ? lowerVirType(st.itemType, ctx.targetBits, st.span)
      : st.itemTy !== undefined
        ? lowerVirType(st.itemTy, ctx.targetBits, st.span)
        : virExprTy(loRaw);
  if (!isVirIntType(itemTyRaw)) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "for 区间循环变量必须为支持整数类型", st.span);
  }
  const lo = coerceExprToType(loRaw, itemTyRaw, st.iter.left.span);
  const hi = coerceExprToType(hiRaw, itemTyRaw, st.iter.right.span);

  // 为循环变量建新作用域（invariants / decreases / body 均可访问循环变量）
  ctx.scopes.push(new Map());
  let itemLoc: LocalVarEntry;
  let invariants: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[];
  let decreases: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[] | null;
  const body: VirStmt[] = [];
  try {
    itemLoc = declareLocal(ctx, st.item, itemTyRaw, false);
    invariants = (st.invariants ?? []).map((inv, idx) => ({
      expr: lowerSpecExprWithSubst(inv, null, null, false, null, ctx),
      span: inv.span,
      label: `循环不变式 #${idx + 1}`,
    }));
    decreases =
      st.decreases !== undefined && st.decreases.length > 0
        ? st.decreases.map((dec, idx) => ({
            expr: lowerSpecExprWithSubst(dec, null, null, false, null, ctx),
            span: dec.span,
            label: `循环停机度量 #${idx + 1}`,
          }))
        : null;
    lowerBlock(st.body, body, ctx);
  } finally {
    ctx.scopes.pop();
  }

  out.push({
    kind: "for_range",
    itemName: itemLoc.virName,
    itemTy: itemTyRaw,
    inclusive,
    loStmts,
    lo,
    hiStmts,
    hi,
    invariants,
    decreases,
    body,
    span: st.span,
  });
}

/** 构造仅包含函数签名层形参的代入表，确保 ensures 绝不被返回点内层同名局部变量遮蔽劫持（缺陷 A 根本修复） */
function buildSignatureParamSubst(ctx: FnLowerCtx): ReadonlyMap<string, VirExpr> {
  const m = new Map<string, VirExpr>();
  for (const p of ctx.paramEntries) {
    m.set(p.name, { kind: "var", name: p.name, ty: p.ty });
  }
  return m;
}

function emitReturnEnsures(retVal: VirExpr | null, span: SourceSpan, out: VirStmt[], ctx: FnLowerCtx): void {
  if (ctx.level !== "contracts" && ctx.level !== "full") return;
  if (ctx.rawEnsures.length === 0) return;

  let resVar: string | null = null;
  if (retVal !== null && ctx.retTy.kind !== "unit") {
    resVar = freshTmp(ctx, "result");
    out.push({ kind: "decl", name: resVar, ty: ctx.retTy, init: retVal, span });
  }
  const paramSubst = buildSignatureParamSubst(ctx);
  // 检测在返回点当前词法作用域中被内层块遮蔽的函数形参（D474 口径裁定前对 ensures 引用此类形参失败关闭）
  const shadowed = new Set<string>();
  for (const p of ctx.paramEntries) {
    const active = lookupLocal(ctx, p.name);
    if (active !== null && active.virName !== p.name) {
      shadowed.add(p.name);
    }
  }
  const shadowedSet = shadowed.size > 0 ? shadowed : null;
  for (let i = 0; i < ctx.rawEnsures.length; i += 1) {
    const ens = ctx.rawEnsures[i]!;
    const ensExpr = lowerSpecExprWithSubst(ens.expr, paramSubst, null, true, resVar, ctx, shadowedSet);
    out.push({
      kind: "assert",
      goal: makeGoal(ctx, "fn_ensures", ens.span, `函数后置条件 ensures #${i + 1} (${ctx.fnName})`, ensExpr, false),
    });
  }
}

// ============================================================================
// 单函数降级入口
// ============================================================================

function lowerSingleFn(
  implFn: FnDecl,
  bpFn: FnDecl | null,
  moduleKey: string,
  level: VerifyLevel,
  targetBits: 32 | 64,
  constIndex: ConstIntIndex,
  evalConstBigInt: (e: Expr) => bigint | null,
  staticKeys: ReadonlySet<string>,
  constKeys: ReadonlySet<string>,
): LoweredFnItem {
  const fnKey = declKeyOf(moduleKey, implFn.name);
  const span = implFn.span;

  // 1. 函数级 @trusted("理由")：跳过函数体并记入 TCB
  const trustedAttr = findAttr(implFn.attrs, "trusted");
  if (trustedAttr !== undefined) {
    const reason = parseTrustedReason(trustedAttr);
    if (reason === null) {
      return {
        fnKey,
        moduleKey,
        name: implFn.name,
        span,
        level,
        outcome: {
          kind: "error",
          diag: { code: "FV_UNSUPPORTED_CONSTRUCT", message: "@trusted 必须提供非空字符串理由", span: trustedAttr.span, fnKey },
        },
      };
    }
    return {
      fnKey,
      moduleKey,
      name: implFn.name,
      span,
      level,
      outcome: {
        kind: "trusted",
        tcb: { kind: "trusted_fn", fnKey, span: trustedAttr.span, reason },
      },
    };
  }

  try {
    // 设计卡 FC-15：签名边界严格失败关闭
    if (implFn.body === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `函数 \`${implFn.name}\` 缺少实现体，无法验证`, span);
    }
    if (implFn.typeParams.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持泛型函数 \`${implFn.name}\`（留待 FVM-3b）`, span);
    }
    if (implFn.variadic !== null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持变参函数 \`${implFn.name}\``, span);
    }
    if (implFn.isAsync || implFn.isIter) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持 async/iter 函数 \`${implFn.name}\``, span);
    }
    if (implFn.mask !== null && implFn.mask.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持带 mask 能力围栏的函数 \`${implFn.name}\``, span);
    }
    if (implFn.ret !== null && implFn.ret.error !== null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持错误返回类型 \`T ! E\``, implFn.ret.span);
    }

    const retTy: VirType =
      implFn.ret !== null ? lowerVirType(implFn.ret.type, targetBits, implFn.ret.span) : { kind: "unit" };

    // 合并契约（有配对 .jni 则取 .jni 契约，否则取 .jn 契约）
    const contracts: readonly ContractClause[] =
      bpFn !== null && bpFn.contracts.length > 0 ? bpFn.contracts : implFn.contracts;
    const rawRequires: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    const rawEnsures: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    for (const c of contracts) {
      if (c.kind === "RequiresClause") {
        if (c.elseExpr !== null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持带 else 错误映射的 requires", c.span);
        }
        rawRequires.push({ expr: c.expr, span: c.span });
      } else {
        rawEnsures.push({ expr: c.expr, span: c.span });
      }
    }

    const paramEntries: VirParam[] = [];
    const oldParamNames = new Map<string, string>();
    const rootScope = new Map<string, LocalVarEntry>();
    const nameCounter = new Map<string, number>();
    const sourceNames = new Map<string, string>();

    for (const p of implFn.params) {
      if (p.isSelf || p.type === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-2 暂不支持 self 方法（聚合体留待 FVM-3a）", p.span);
      }
      if (p.mode === "own") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-2 暂不支持 own 形参 \`${p.name}\``, p.span);
      }
      const pTy = lowerVirType(p.type, targetBits, p.span);
      const mutable = p.mode === "mut";
      const oldName = mutable ? `old$${p.name}` : null;
      if (oldName !== null) oldParamNames.set(p.name, oldName);
      nameCounter.set(p.name, 1);
      sourceNames.set(p.name, p.name);
      rootScope.set(p.name, { virName: p.name, sourceName: p.name, ty: pTy, mutable });
      paramEntries.push({ name: p.name, ty: pTy, mutable, oldName, span: p.span });
    }

    const rawDecreases = implFn.decreases !== undefined && implFn.decreases.length > 0 ? implFn.decreases : null;
    const fnDecEntryVars: string[] = [];

    const ctx: FnLowerCtx = {
      fnKey,
      moduleKey,
      fnName: implFn.name,
      currentFnDecl: implFn,
      pairedBpDecl: bpFn,
      level,
      targetBits,
      ptrBytes: targetBits === 32 ? 4 : 8,
      constIndex,
      evalConstBigInt,
      staticKeys,
      constKeys,
      scopes: [rootScope],
      nameCounter,
      sourceNames,
      oldParamNames,
      paramEntries,
      retTy,
      rawRequires,
      rawEnsures,
      rawDecreases,
      fnDecEntryVars,
      tcbEntries: [],
      goalSeq: 0,
      tmpSeq: 0,
      usesBitwise: false,
      inSpecExpr: false,
      inEnsures: false,
      allowResult: false,
      resultVarName: null,
      substMap: null,
      oldSubstMap: null,
      shadowedParamsAtReturn: null,
    };

    const bodyOut: VirStmt[] = [];

    // 1. 入口快照 mut 参数 old$p
    for (const p of paramEntries) {
      if (p.oldName !== null) {
        bodyOut.push({
          kind: "decl",
          name: p.oldName,
          ty: p.ty,
          init: { kind: "var", name: p.name, ty: p.ty },
          span: p.span,
        });
      }
    }

    // 2. 降级并注入入口 requires 假设
    const loweredRequires: VirContractItem[] = [];
    for (let i = 0; i < rawRequires.length; i += 1) {
      const req = rawRequires[i]!;
      const expr = lowerSpecExprWithSubst(req.expr, null, null, false, null, ctx);
      loweredRequires.push({ expr, span: req.span, label: `requires #${i + 1}` });
      bodyOut.push({ kind: "assume", expr, span: req.span });
    }

    // 3. 若声明了函数 decreases，入口快照 d0 并在 full 档检查非负
    let loweredDecreases: VirContractItem[] | null = null;
    if (rawDecreases !== null) {
      const decItems: VirContractItem[] = [];
      for (let i = 0; i < rawDecreases.length; i += 1) {
        const dRaw = rawDecreases[i]!;
        const expr = lowerSpecExprWithSubst(dRaw, null, null, false, null, ctx);
        const dTy = virExprTy(expr);
        if (!isVirIntType(dTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "函数 decreases 度量必须为整数类型", dRaw.span);
        }
        const entryVar = `$fn_dec0_${i}`;
        fnDecEntryVars.push(entryVar);
        bodyOut.push({ kind: "decl", name: entryVar, ty: dTy, init: expr, span: dRaw.span });
        if (level === "full") {
          const nonneg: VirExpr = {
            kind: "binary",
            op: "<=",
            left: { kind: "math_int", value: 0n },
            right: { kind: "var", name: entryVar, ty: dTy },
            ty: { kind: "bool" },
            mathOnly: true,
          };
          bodyOut.push({
            kind: "assert",
            goal: makeGoal(ctx, "decreases_nonneg", dRaw.span, `函数入口停机度量非负 #${i + 1}`, nonneg),
          });
        }
        decItems.push({ expr, span: dRaw.span, label: `decreases #${i + 1}` });
      }
      loweredDecreases = decItems;
    }

    // 4. 预先降级 ensures 检查是否存在不支持语法（统一按函数签名层形参表解析）
    const loweredEnsures: VirContractItem[] = [];
    const sigParamSubst = buildSignatureParamSubst(ctx);
    for (let i = 0; i < rawEnsures.length; i += 1) {
      const ens = rawEnsures[i]!;
      const expr = lowerSpecExprWithSubst(ens.expr, sigParamSubst, null, true, retTy.kind === "unit" ? null : "$result_proto", ctx);
      loweredEnsures.push({ expr, span: ens.span, label: `ensures #${i + 1}` });
    }

    // 5. 降级函数体
    const tailVal = lowerBlock(implFn.body, bodyOut, ctx);
    if (tailVal !== null && retTy.kind !== "unit") {
      const typedTail = coerceExprToType(tailVal, retTy, implFn.body.span);
      emitReturnEnsures(typedTail, implFn.body.span, bodyOut, ctx);
      bodyOut.push({ kind: "return", value: typedTail, span: implFn.body.span });
    } else if (retTy.kind === "unit") {
      emitReturnEnsures(null, implFn.body.span, bodyOut, ctx);
      bodyOut.push({ kind: "return", value: null, span: implFn.body.span });
    }

    const vir: VirFn = {
      fnKey,
      moduleKey,
      name: implFn.name,
      span,
      level,
      targetBits,
      params: paramEntries,
      retTy,
      requires: loweredRequires,
      ensures: loweredEnsures,
      decreases: loweredDecreases,
      body: bodyOut,
      tcbEntries: ctx.tcbEntries,
      usesBitwise: ctx.usesBitwise,
      sourceNames,
    };

    return {
      fnKey,
      moduleKey,
      name: implFn.name,
      span,
      level,
      outcome: { kind: "vir", vir },
    };
  } catch (err) {
    if (err instanceof FvLowerError) {
      return {
        fnKey,
        moduleKey,
        name: implFn.name,
        span,
        level,
        outcome: {
          kind: "error",
          diag: { code: err.code, message: err.message, span: err.span, fnKey },
        },
      };
    }
    throw err;
  }
}

// ============================================================================
// 程序级入口：提取目标模块函数并批量降级为 VIR
// ============================================================================

export function lowerProgramToVir(input: LowerProgramInput): LowerProgramResult {
  const ptrBytes: 4 | 8 = input.targetBits === 32 ? 4 : 8;
  const bpSet = new Set<ModuleFile>(input.blueprintFiles);

  // 收集全程序 const / static 声明键
  const constIndex = buildConstIntIndex(input.coreFiles);
  const constEvalEnv: ConstIntEvalEnv = {
    targetPtrBytes: ptrBytes,
    lookupTopConst: (declKey, bareName) => {
      if (declKey !== undefined) {
        const ukey = unameOfKey(declKey);
        const decl = constIndex.topConstsByKey.get(declKey) ?? constIndex.topConstsByKey.get(ukey);
        return decl !== undefined ? { cycleKey: `const:${declKey}`, decl } : null;
      }
      const decl = constIndex.topConstsByBare.get(bareName);
      return decl !== undefined && decl !== null ? { cycleKey: `const:${bareName}`, decl } : null;
    },
    resolveIntType: (t) => intScalarOfType(t, constIndex.typeAliases),
  };
  const evalConstBigInt = (e: Expr): bigint | null => {
    const res = evalConstIntExpr(e, constEvalEnv, null);
    return res.kind === "int" ? res.v : null;
  };
  const staticKeys = new Set<string>();
  const constKeys = new Set<string>();
  for (const f of input.coreFiles) {
    const mk = moduleKeyOf(f);
    for (const it of f.items) {
      if (it.kind === "StaticDecl") staticKeys.add(declKeyOf(mk, (it as StaticDecl).name));
      else if (it.kind === "ConstDecl") constKeys.add(declKeyOf(mk, (it as ConstDecl).name));
    }
  }

  // 入口模块：coreFiles[0]（若为 .jn）及其配对 entryBlueprintFiles
  const entryImplFiles: ModuleFile[] = [];
  if (input.coreFiles.length > 0 && !bpSet.has(input.coreFiles[0]!)) {
    entryImplFiles.push(input.coreFiles[0]!);
  }
  const entryModKey =
    entryImplFiles.length > 0
      ? moduleKeyOf(entryImplFiles[0]!)
      : input.entryBlueprintFiles.length > 0
        ? moduleKeyOf(input.entryBlueprintFiles[0]!)
        : "<main>";

  const bpFns = new Map<string, FnDecl>();
  const topErrors: FvDiagnostic[] = [];

  for (const bp of input.entryBlueprintFiles) {
    for (const it of bp.items) {
      if (it.kind === "FnDecl") {
        bpFns.set(it.name, it);
      } else if (it.kind === "StructDecl" && findAttr(it.attrs, "verify") !== undefined && input.filterFn === undefined) {
        topErrors.push({
          code: "FV_UNSUPPORTED_CONSTRUCT",
          message: `FVM-2 暂不支持 @verify struct \`${it.name}\`（聚合体与结构体不变式留待 FVM-3a）`,
          span: it.span,
        });
      }
    }
  }

  const items: LoweredFnItem[] = [];
  for (const implFile of entryImplFiles) {
    const mk = moduleKeyOf(implFile);
    for (const it of implFile.items) {
      if (it.kind === "StructDecl" && findAttr(it.attrs, "verify") !== undefined && input.filterFn === undefined) {
        topErrors.push({
          code: "FV_UNSUPPORTED_CONSTRUCT",
          message: `FVM-2 暂不支持 @verify struct \`${it.name}\`（聚合体与结构体不变式留待 FVM-3a）`,
          span: it.span,
        });
        continue;
      }
      if (it.kind === "ImplDecl") {
        for (const m of it.members) {
          if (m.kind === "FnDecl" && findAttr(m.attrs, "verify") !== undefined && input.filterFn === undefined) {
            topErrors.push({
              code: "FV_UNSUPPORTED_CONSTRUCT",
              message: `FVM-2 暂不支持 impl 方法 \`${m.name}\`（聚合体与方法留待 FVM-3a）`,
              span: m.span,
            });
          }
        }
        continue;
      }
      if (it.kind !== "FnDecl") continue;

      const bpDecl = bpFns.get(it.name) ?? null;
      const verifyAttr = findAttr(bpDecl?.attrs, "verify") ?? findAttr(it.attrs, "verify");
      const trustedAttr = findAttr(it.attrs, "trusted");

      if (input.filterFn !== undefined) {
        if (it.name !== input.filterFn) continue;
      } else if (!input.verifyAll) {
        if (verifyAttr === undefined && trustedAttr === undefined) continue;
      }

      const attrLevel = verifyAttr !== undefined ? parseVerifyLevelAttr(verifyAttr) : "contracts";
      const level: VerifyLevel = input.levelOverride ?? attrLevel ?? "contracts";

      items.push(
        lowerSingleFn(
          it,
          bpDecl,
          mk,
          level,
          input.targetBits,
          constIndex,
          evalConstBigInt,
          staticKeys,
          constKeys,
        ),
      );
    }
  }

  if (input.filterFn !== undefined && items.length === 0) {
    topErrors.push({
      code: "FV_TARGET_NOT_FOUND",
      message: `在模块 \`${entryModKey}\` 中找不到指定函数 \`${input.filterFn}\``,
    });
  }

  return { items, topErrors };
}
