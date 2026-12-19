// ============================================================================
// fv/vir_lower —— Core AST → VIR 聚合体/不变式/调用摘要降级编排器（FVM-3a）
//
// 职责（瘦身编排层，与 adt / call_graph / vir_ctx / vir_pat / vir_call 组成无环 DAG）：
//   1. 表达式与语句主分派（全 30 种 Expr、全 17 种 Stmt 穷尽失败关闭，设计卡 FC-1～FC-13）；
//   2. 聚合体构造（含结构体默认值补齐与构造点 struct_invariant）、字段读与嵌套字段纯函数式写回；
//   3. struct invariant 精确四边界（仅 pub fn 入口 assume、私有方法绝不假设 x13、构造点、
//      pub fn 全 S 型输出出口、模块内 pub 调用点）；
//   4. 保留 D474 返回点遮蔽形参失败关闭防线与语句级 @trusted 写集副作用拦截；
//   5. 暴露 analyzeProgramForVerify + lowerPlannedTarget 供 index.ts 按被调优先拓扑序逐函数求解，
//      同时保持 lowerProgramToVir 向后兼容。
//
// 仅依赖 core/ast.ts、frontend/span.ts、sema/{const_eval,type_names}.ts 与 fv/*，
// 零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type Block,
  type ConstDecl,
  type Expr,
  type ForStmt,
  type IfExpr,
  type ModuleFile,
  type StaticDecl,
  type Stmt,
  type TypeExpr,
  type WhileStmt,
  declKeyOf,
  moduleKeyOf,
  parseTupleFieldIndex,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { type ImplProviderTable } from "../sema/impl_providers.ts";
import {
  type ConstIntEvalEnv,
  type ConstIntIndex,
  buildConstIntIndex,
  evalBuiltinIntConst,
  evalConstIntExpr,
  intScalarOfType,
} from "../sema/const_eval.ts";
import { unameOfKey, variantPathOf } from "../sema/type_names.ts";
import { expandAliasWithMap } from "../sema/type_subst.ts";
import {
  FvLowerError,
  type ProgramTypeIndex,
  buildProgramTypeIndex,
  createAdtLoweringState,
  defaultDummyExpr,
  enumVariantAdtIds,
  isVirIntType,
  lowerTypeToVir,
  optionAdtIds,
  parseJennyCharLiteral,
  parseJennyIntLiteral,
  parseTrustedReason,
  registerOrderingAdt,
  registerTupleAdt,
  registerViewSliceAdt,
  sameIntType,
  sanitizeSmtIdent,
  structAdtIds,
  topoSortAdtDefs,
  tupleAdtIds,
  typeHasConservativeUserEq,
  virTypeContainsArray,
  virTypeContainsOpaqueParam,
  virTypeContainsView,
} from "./adt.ts";
import {
  type ModuleCallGraphPlan,
  type PlannedVerifyTarget,
  buildModuleCallGraphPlan,
} from "./call_graph.ts";
import type {
  FvDiagnostic,
  TcbEntry,
  VerifyLevel,
} from "./types.ts";
import {
  type CalleeVerifyOutcome,
  type FnLowerCtx,
  type LocalVarEntry,
  type LowerOps,
  type LoweredSpecExpr,
  ROOT_TREE_NONE,
  applyCoercions,
  buildSignatureParamSubst,
  coerceExprToType,
  collectShadowedParamsAtReturn,
  declareLocal,
  effectiveSelfType,
  exprResultType,
  freshTmp,
  getExprRoot,
  isInSpec,
  isMathSpec,
  isizeType,
  lookupLocal,
  makeGoal,
  makeImpliesVir,
  makeRangeGoalExpr,
  pushSpecWfCond,
  registerUfDecl,
  rejectMathExprForFixedWidth,
  setExprRoot,
  withSpecWfScope,
} from "./vir_ctx.ts";
import {
  buildNestedStructUpdate,
  lowerCallExpr,
} from "./vir_call.ts";
import {
  hasIsTestInAndChain,
  lowerGuardStmtPat,
  lowerIfWithIsBindings,
  lowerMatchExpr,
  lowerNullCoalesce,
  lowerStandaloneIsTest,
  lowerValStmtPat,
} from "./vir_pat.ts";
import {
  type IntWidth,
  type RootId,
  type ViewRootTree,
  type VirContractItem,
  type VirEnumType,
  type VirExpr,
  type VirFn,
  type VirIntType,
  type VirParam,
  type VirRootStorage,
  type VirStmt,
  type VirStructType,
  type VirType,
  inferMathBitWidth,
  intTypeBounds,
  intTypeLabel,
  isMathExpr,
  validateMathExprTree,
  virExprTy,
} from "./vir.ts";
import {
  allocRootStorage,
  buildRootTreeForSingleRoot,
  extractMutSliceRoots,
  lowerIndexAssign,
  lowerIndexExpr,
  makeViewSliceExpr,
  rootTreeSlice,
  rootTreeTuple,
  unifyViewRootTrees,
} from "./views.ts";

export { parseJennyIntLiteral };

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
  readonly providerTable?: ImplProviderTable;
}

export interface AnalyzedProgramForVerify {
  readonly targetBits: 32 | 64;
  readonly ptrBytes: 4 | 8;
  readonly constIndex: ConstIntIndex;
  readonly evalConstBigInt: (e: Expr) => bigint | null;
  readonly staticKeys: ReadonlySet<string>;
  readonly constKeys: ReadonlySet<string>;
  readonly typeIndex: ProgramTypeIndex;
  readonly callPlan: ModuleCallGraphPlan;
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

// ============================================================================
// 递归 struct invariant 谓词收集与发射（单一真值源，覆盖 S / 元组 / T? / enum / 嵌套）
// ============================================================================

interface CollectedStructInv {
  readonly structName: string;
  readonly expr: VirExpr;
  readonly wf: VirExpr | null;
  readonly span: SourceSpan;
}

function makeImpliesExpr(cond: VirExpr, body: VirExpr): VirExpr {
  return makeImpliesVir(cond, body);
}

function collectStructInvariantPreds(
  val: VirExpr,
  ty: VirType,
  ctx: FnLowerCtx,
): readonly CollectedStructInv[] {
  switch (ty.kind) {
    case "struct": {
      const out: CollectedStructInv[] = [];
      const inst = ctx.adtState.structInstances.get(ty.id);
      if (inst !== undefined && inst.info.invariants.length > 0) {
        const selfSubst = new Map<string, VirExpr>([["self", val]]);
        for (const inv of inst.info.invariants) {
          const lowered = lowerSpecExprWithSubst(inv.expr, selfSubst, null, false, null, ctx, "runtime_contract", null, null);
          out.push({ structName: inst.info.name, expr: lowered.expr, wf: lowered.wf, span: inv.span });
        }
      }
      const ids = structAdtIds(ty.id);
      for (const f of ty.fields) {
        const fVal: VirExpr = {
          kind: "adt_field",
          adtId: ty.id,
          selectorName: ids.fieldSel(f.name),
          target: val,
          ty: f.ty,
        };
        out.push(...collectStructInvariantPreds(fVal, f.ty, ctx));
      }
      return out;
    }
    case "tuple": {
      const out: CollectedStructInv[] = [];
      const ids = tupleAdtIds(ty.items);
      for (let i = 0; i < ty.items.length; i += 1) {
        const elemTy = ty.items[i]!;
        const elemVal: VirExpr = {
          kind: "adt_field",
          adtId: ids.adtId,
          selectorName: ids.selName(i),
          target: val,
          ty: elemTy,
        };
        out.push(...collectStructInvariantPreds(elemVal, elemTy, ctx));
      }
      return out;
    }
    case "option": {
      const ids = optionAdtIds(ty.inner);
      const isSome: VirExpr = { kind: "adt_is", adtId: ids.adtId, ctorName: ids.someCtor, target: val };
      const innerVal: VirExpr = {
        kind: "adt_field",
        adtId: ids.adtId,
        selectorName: ids.valSel,
        target: val,
        ty: ty.inner,
      };
      return collectStructInvariantPreds(innerVal, ty.inner, ctx).map((p) => ({
        structName: p.structName,
        expr: makeImpliesExpr(isSome, p.expr),
        wf: p.wf !== null ? makeImpliesExpr(isSome, p.wf) : null,
        span: p.span,
      }));
    }
    case "enum": {
      const out: CollectedStructInv[] = [];
      for (const v of ty.variants) {
        if (v.payload.length === 0) continue;
        const vids = enumVariantAdtIds(ty.id, v.name);
        const isV: VirExpr = { kind: "adt_is", adtId: ty.id, ctorName: vids.ctorName, target: val };
        for (let i = 0; i < v.payload.length; i += 1) {
          const pTy = v.payload[i]!;
          const fieldKey = v.fieldNames?.[i] ?? i;
          const pVal: VirExpr = {
            kind: "adt_field",
            adtId: ty.id,
            selectorName: vids.payloadSel(fieldKey),
            target: val,
            ty: pTy,
          };
          for (const inv of collectStructInvariantPreds(pVal, pTy, ctx)) {
            out.push({
              structName: inv.structName,
              expr: makeImpliesExpr(isV, inv.expr),
              wf: inv.wf !== null ? makeImpliesExpr(isV, inv.wf) : null,
              span: inv.span,
            });
          }
        }
      }
      return out;
    }
    default:
      return [];
  }
}

function emitStructInvariantsForValue(
  val: VirExpr,
  ty: VirType,
  span: SourceSpan,
  labelPrefix: string,
  mode: "assert" | "assume",
  assumeAfter: boolean,
  out: VirStmt[],
  ctx: FnLowerCtx,
  specWfOnly = false,
): void {
  const preds = collectStructInvariantPreds(val, ty, ctx);
  for (let i = 0; i < preds.length; i += 1) {
    const p = preds[i]!;
    if (mode === "assume") {
      const guarded: VirExpr =
        p.wf !== null
          ? { kind: "binary", op: "&&", left: p.wf, right: p.expr, ty: { kind: "bool" } }
          : p.expr;
      out.push({ kind: "assume", expr: guarded, span });
    } else {
      if (p.wf !== null) {
        out.push({
          kind: "assert",
          goal: makeGoal(
            ctx,
            "spec_wf",
            span,
            `${labelPrefix} 良构性 spec_wf [${p.structName} invariant #${i + 1}]`,
            p.wf,
            true,
          ),
        });
      }
      if (!specWfOnly) {
        out.push({
          kind: "assert",
          goal: makeGoal(
            ctx,
            "struct_invariant",
            span,
            `${labelPrefix} [${p.structName} invariant #${i + 1}]`,
            p.expr,
            assumeAfter,
          ),
        });
      }
    }
  }
}

// ============================================================================
// 表达式降级（设计卡 FC-3～FC-7：全 30 种 Expr 穷尽分派）
// ============================================================================

function lowerExpr(e: Expr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  if (e.kind === "NullExpr") {
    if (e.coerce !== undefined && e.coerce.length > 0) {
      return applyCoercions({ kind: "bool_lit", value: false }, e.coerce, ctx, e.span, true);
    }
    if (e.ty !== undefined && e.ty.kind === "TypeNullable") {
      const optTy = lowerTypeToVir(e.ty, ctx.adtState, e.span, effectiveSelfType(ctx));
      if (optTy.kind === "option") {
        const ids = optionAdtIds(optTy.inner);
        return setExprRoot(
          ctx,
          { kind: "adt_ctor", adtId: ids.adtId, ctorName: ids.noneCtor, args: [], ty: optTy },
          { kind: "option_none" },
        );
      }
    }
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "无法确定 null 字面量的目标可空类型", e.span);
  }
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
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "整型字面量定型为非支持类型", e.span);
        }
        const v = parseJennyIntLiteral(e.value);
        if (v === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法解析整型字面量 \`${e.value}\``, e.span);
        }
        return { kind: "int_lit", value: v, ty };
      }
      if (e.litKind === "char") {
        const cp = parseJennyCharLiteral(e.value);
        if (cp === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法解析字符字面量 \`${e.value}\``, e.span);
        }
        return { kind: "char_lit", value: cp };
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-3a 暂不支持 \`${e.litKind}\` 字面量（仅支持整数、bool、char）`,
        e.span,
      );
    }

    case "SelfExpr": {
      if (ctx.substMap !== null) {
        const sub = ctx.substMap.get("self");
        if (sub !== undefined) return sub;
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "契约代入上下文中缺少 `self` 绑定", e.span);
      }
      const loc = lookupLocal(ctx, "self");
      if (loc === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "当前作用域不存在 `self` 绑定", e.span);
      }
      return setExprRoot(ctx, { kind: "var", name: loc.virName, ty: loc.ty }, loc.rootTree);
    }

    case "IdentExpr": {
      if (e.declKey === undefined && ctx.opaqueFnParams.has(e.name)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `函数回调形参 \`${e.name}\` 仅允许作为顶层 @trusted 语句的直接调用目标（设计卡 FC-11 失败关闭）`,
          e.span,
        );
      }
      // 签名层契约代入模式（保留 D474 返回点形参遮蔽失败关闭防线！）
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
      if (e.declKey === undefined) {
        const loc = lookupLocal(ctx, e.name);
        if (loc !== null) {
          return setExprRoot(ctx, { kind: "var", name: loc.virName, ty: loc.ty }, loc.rootTree);
        }
      }
      if (e.declKey !== undefined && ctx.staticKeys.has(e.declKey)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 禁止在 @verify 函数中访问全局 static 变量 \`${e.name}\``,
          e.span,
        );
      }
      if (e.declKey !== undefined && ctx.constKeys.has(e.declKey)) {
        const ty = exprResultType(e, ctx);
        if (!isVirIntType(ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持非整型 const \`${e.name}\``, e.span);
        }
        const cv = ctx.evalConstBigInt(e);
        if (cv === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法在编译期求值常量 \`${e.name}\``, e.span);
        }
        return { kind: "int_lit", value: cv, ty };
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `Phase 1 无法解析标识符 \`${e.name}\`（可能是全局 static、外部模块项或未支持绑定）`,
        e.span,
      );
    }

    case "ResultExpr": {
      if (!ctx.allowResult || ctx.resultVarName === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "`result` 仅允许在函数 ensures 契约中使用", e.span);
      }
      const resExpr: VirExpr = { kind: "var", name: ctx.resultVarName, ty: ctx.resultVarTy ?? ctx.retTy };
      const resRoot = ctx.viewVarRoots.get(ctx.resultVarName);
      return resRoot !== undefined ? setExprRoot(ctx, resExpr, resRoot) : resExpr;
    }

    case "OldExpr": {
      if (!ctx.inEnsures) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "`old(...)` 仅允许在函数 ensures 契约中使用", e.span);
      }
      const savedSubst = ctx.substMap;
      const savedInOld = ctx.inOldExpr;
      ctx.inOldExpr = true;
      if (ctx.oldSubstMap !== null) {
        ctx.substMap = ctx.oldSubstMap;
      } else {
        const oldMap = new Map<string, VirExpr>();
        for (const p of ctx.paramEntries) {
          const snapName = p.oldName ?? p.name;
          const v: VirExpr = { kind: "var", name: snapName, ty: p.ty };
          const rt = ctx.viewVarRoots.get(p.name);
          if (rt !== undefined && rt.kind !== "none") setExprRoot(ctx, v, rt);
          oldMap.set(p.name, v);
        }
        ctx.substMap = oldMap;
      }
      try {
        return lowerExpr(e.inner, out, ctx);
      } finally {
        ctx.inOldExpr = savedInOld;
        ctx.substMap = savedSubst;
      }
    }

    case "OwnExpr": {
      return lowerExpr(e.inner, out, ctx);
    }

    case "FieldExpr": {
      // 1. 内建 char 关联常量
      if (e.target.kind === "IdentExpr" && e.target.declKey === undefined && e.target.name === "char") {
        if (e.name === "MIN") return { kind: "char_lit", value: 0x0000 };
        if (e.name === "MAX") return { kind: "char_lit", value: 0x10ffff };
        if (e.name === "REPLACEMENT_CHAR") return { kind: "char_lit", value: 0xfffd };
        if (e.name === "BITS") return { kind: "int_lit", value: 32n, ty: { kind: "int", signed: false, bits: 32 } };
      }
      // 2. 内建整型关联常量 <IntType>.MIN / .MAX / .BITS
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
      // 2b. 内建 Ordering 枚举变体（Ordering.Less / Ordering.Equal / Ordering.Greater）
      if (
        e.target.kind === "IdentExpr" &&
        e.target.name === "Ordering" &&
        (e.target.declKey === undefined || !ctx.typeIndex.enumsByKey.has(e.target.declKey)) &&
        (e.name === "Less" || e.name === "Equal" || e.name === "Greater")
      ) {
        const ordTy = registerOrderingAdt(ctx.adtState);
        const vids = enumVariantAdtIds(ordTy.id, e.name);
        return { kind: "adt_ctor", adtId: ordTy.id, ctorName: vids.ctorName, args: [], ty: ordTy };
      }
      // 3. 枚举单元变体（如 Shape.Unit，e.target 为枚举类型名，e.ty 为该枚举类型）
      if (
        e.target.kind === "IdentExpr" &&
        e.target.declKey !== undefined &&
        ctx.typeIndex.enumsByKey.has(e.target.declKey)
      ) {
        const resTy = exprResultType(e, ctx);
        if (resTy.kind === "enum") {
          const v = resTy.variants.find((x) => x.name === e.name);
          if (v !== undefined && v.payload.length === 0) {
            const vids = enumVariantAdtIds(resTy.id, v.name);
            return { kind: "adt_ctor", adtId: resTy.id, ctorName: vids.ctorName, args: [], ty: resTy };
          }
        }
      }
      // 4. 纯值结构体字段读 / 元组下标 .pN
      const targetVal = lowerExpr(e.target, out, ctx);
      const targetTy = virExprTy(targetVal);
      if (targetTy.kind === "struct") {
        const fld = targetTy.fields.find((f) => f.name === e.name);
        if (fld === undefined) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `结构体 \`${targetTy.displayName ?? targetTy.id}\` 不存在字段 \`${e.name}\``, e.span);
        }
        const ids = structAdtIds(targetTy.id);
        return {
          kind: "adt_field",
          adtId: targetTy.id,
          selectorName: ids.fieldSel(fld.name),
          target: targetVal,
          ty: fld.ty,
        };
      }
      if (targetTy.kind === "tuple") {
        const idx = parseTupleFieldIndex(e.name);
        if (idx === null || idx >= targetTy.items.length) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `非法元组下标 \`.${e.name}\``, e.span);
        }
        const ids = tupleAdtIds(targetTy.items);
        const targetRoot = getExprRoot(ctx, targetVal);
        const elemRoot: ViewRootTree =
          targetRoot.kind === "tuple" ? (targetRoot.items[idx] ?? ROOT_TREE_NONE) : ROOT_TREE_NONE;
        return setExprRoot(
          ctx,
          {
            kind: "adt_field",
            adtId: ids.adtId,
            selectorName: ids.selName(idx),
            target: targetVal,
            ty: targetTy.items[idx]!,
          },
          elemRoot,
        );
      }
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持在类型 ${targetTy.kind} 上访问 \`.${e.name}\``, e.span);
    }

    case "TupleExpr": {
      if (e.items.length === 0) return { kind: "bool_lit", value: true };
      const vals = e.items.map((it) => {
        const v = lowerExpr(it, out, ctx);
        rejectMathExprForFixedWidth(v, "元组元素", it.span);
        return v;
      });
      const itemTys = vals.map(virExprTy);
      const tupTy = registerTupleAdt(itemTys, ctx.adtState);
      const ids = tupleAdtIds(itemTys);
      const tupRoot = rootTreeTuple(vals.map((v) => getExprRoot(ctx, v)));
      return setExprRoot(
        ctx,
        {
          kind: "adt_ctor",
          adtId: ids.adtId,
          ctorName: ids.ctorName,
          args: vals,
          ty: tupTy,
        },
        tupRoot,
      );
    }

    case "ConstructExpr": {
      if (e.head.kind === "ArrayHead") {
        const resTy = exprResultType(e, ctx);
        if (resTy.kind !== "array") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `数组构造结果非定长数组类型 (${resTy.kind})`, e.span);
        }
        if (e.init.kind === "FillInit") {
          const fillRaw = lowerExpr(e.init.value, out, ctx);
          rejectMathExprForFixedWidth(fillRaw, "数组填充初始化值", e.init.value.span);
          const fillVal = coerceExprToType(fillRaw, resTy.elem, e.init.value.span, ctx);
          return { kind: "array_const", value: fillVal, elemTy: resTy.elem, ty: resTy };
        }
        if (e.init.kind === "PosInits") {
          const isizeTy = isizeType(ctx);
          let cur: VirExpr = {
            kind: "array_const",
            value: defaultDummyExpr(resTy.elem, ctx.adtState.defs),
            elemTy: resTy.elem,
            ty: resTy,
          };
          for (let i = 0; i < e.init.items.length; i += 1) {
            const it = e.init.items[i]!;
            const elemRaw = lowerExpr(it, out, ctx);
            rejectMathExprForFixedWidth(elemRaw, "数组初始化元素", it.span);
            const elemVal = coerceExprToType(elemRaw, resTy.elem, it.span, ctx);
            cur = {
              kind: "array_store",
              array: cur,
              index: { kind: "int_lit", value: BigInt(i), ty: isizeTy },
              value: elemVal,
              ty: resTy,
            };
          }
          return cur;
        }
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持数组构造形态 \`${e.init.kind}\``, e.span);
      }
      if (e.head.kind !== "RecordHead") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持 \`${e.head.kind}\` 构造表达式`, e.span);
      }
      if (e.init.kind !== "FieldInits") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 记录构造仅支持 FieldInits`, e.span);
      }
      const resTy = exprResultType(e, ctx);

      // 1. 纯值结构体构造（支持省略默认字段 + 构造点 struct_invariant 校验）
      if (resTy.kind === "struct") {
        const sTy: VirStructType = resTy;
        const inst = ctx.adtState.structInstances.get(sTy.id);
        const provided = new Map<string, VirExpr>();
        // 按源码字段书写顺序求值（R01 §2.4）
        for (const fi of e.init.items) {
          const fSpec = sTy.fields.find((f) => f.name === fi.name);
          if (fSpec === undefined) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `结构体 \`${sTy.displayName ?? sTy.id}\` 不存在字段 \`${fi.name}\``, fi.span);
          }
          const v = lowerExpr(fi.value, out, ctx);
          rejectMathExprForFixedWidth(v, `结构体字段 ${fi.name}`, fi.span);
          provided.set(fi.name, coerceExprToType(v, fSpec.ty, fi.span));
        }

        const args: VirExpr[] = [];
        for (const fSpec of sTy.fields) {
          const pv = provided.get(fSpec.name);
          if (pv !== undefined) {
            args.push(pv);
          } else {
            const mergedField = inst?.info.fields.find((mf) => mf.name === fSpec.name);
            if (mergedField === undefined || mergedField.defaultExpr === null) {
              throw new FvLowerError(
                "FV_UNSUPPORTED_CONSTRUCT",
                `结构体 \`${sTy.displayName ?? sTy.id}\` 缺少字段 \`${fSpec.name}\` 初始化式且无默认值`,
                e.span,
              );
            }
            const dv = lowerExpr(mergedField.defaultExpr, out, ctx);
            rejectMathExprForFixedWidth(dv, `结构体默认字段 ${fSpec.name}`, mergedField.span);
            args.push(coerceExprToType(dv, fSpec.ty, mergedField.span));
          }
        }

        const ids = structAdtIds(sTy.id);
        const ctorExpr: VirExpr = {
          kind: "adt_ctor",
          adtId: sTy.id,
          ctorName: ids.ctorName,
          args,
          ty: sTy,
        };

        // 构造位点发射不变式校验：非规约上下文全三档均检 spec_wf，contracts/full 续检 struct_invariant；
        // Class I（runtime_contract）规约内构造同步将 wf(inv) ∧ inv 汇入当前短路 wf 帧（Class II 擦除规约不并入）
        if (inst !== undefined && inst.info.invariants.length > 0) {
          if (!isInSpec(ctx)) {
            const tmp = freshTmp(ctx, `ctor_${inst.info.name}`);
            out.push({ kind: "decl", name: tmp, ty: sTy, init: ctorExpr, span: e.span });
            const tmpRef: VirExpr = { kind: "var", name: tmp, ty: sTy };
            const selfSubst = new Map<string, VirExpr>([["self", tmpRef]]);
            for (let i = 0; i < inst.info.invariants.length; i += 1) {
              const inv = inst.info.invariants[i]!;
              const loweredInv = lowerSpecExprWithSubst(inv.expr, selfSubst, null, false, null, ctx, "runtime_contract", null, null);
              if (loweredInv.wf !== null) {
                out.push({
                  kind: "assert",
                  goal: makeGoal(
                    ctx,
                    "spec_wf",
                    e.span,
                    `结构体构造不变式良构性 spec_wf (${inst.info.name} #${i + 1})`,
                    loweredInv.wf,
                    true,
                  ),
                });
              }
              if (ctx.level !== "panic_free") {
                out.push({
                  kind: "assert",
                  goal: makeGoal(
                    ctx,
                    "struct_invariant",
                    e.span,
                    `结构体构造不变式 (${inst.info.name} #${i + 1})`,
                    loweredInv.expr,
                    true,
                  ),
                });
              }
            }
            return tmpRef;
          }
          if (ctx.specMode === "runtime_contract") {
            const selfSubst = new Map<string, VirExpr>([["self", ctorExpr]]);
            for (const inv of inst.info.invariants) {
              const loweredInv = lowerSpecExprWithSubst(inv.expr, selfSubst, null, false, null, ctx, "runtime_contract", null, null);
              if (loweredInv.wf !== null) pushSpecWfCond(ctx, loweredInv.wf);
              pushSpecWfCond(ctx, loweredInv.expr);
            }
          }
        }
        return ctorExpr;
      }

      // 2. 纯值枚举记录变体构造（如 Shape.Rect { w: 3, h: 4 }）
      if (resTy.kind === "enum") {
        const eTy: VirEnumType = resTy;
        const vp = variantPathOf(e.head.type);
        const vName = vp.member;
        const variant = eTy.variants.find((v) => v.name === vName);
        if (variant === undefined || variant.fieldNames === undefined) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `枚举 \`${eTy.displayName ?? eTy.id}\` 不存在记录变体 \`${vName}\``, e.span);
        }
        const provided = new Map<string, VirExpr>();
        for (const fi of e.init.items) {
          const fIdx = variant.fieldNames.indexOf(fi.name);
          if (fIdx < 0) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `枚举记录变体 \`${vName}\` 不存在字段 \`${fi.name}\``, fi.span);
          }
          const v = lowerExpr(fi.value, out, ctx);
          rejectMathExprForFixedWidth(v, `枚举变体 ${vName} 字段 ${fi.name}`, fi.span);
          provided.set(fi.name, coerceExprToType(v, variant.payload[fIdx]!, fi.span));
        }
        const args: VirExpr[] = [];
        for (let i = 0; i < variant.fieldNames.length; i += 1) {
          const fn = variant.fieldNames[i]!;
          const pv = provided.get(fn);
          if (pv === undefined) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `枚举记录变体 \`${vName}\` 缺少字段 \`${fn}\``, e.span);
          }
          args.push(pv);
        }
        const vids = enumVariantAdtIds(eTy.id, vName);
        return { kind: "adt_ctor", adtId: eTy.id, ctorName: vids.ctorName, args, ty: eTy };
      }

      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `ConstructExpr 结果类型不受支持 (${resTy.kind})`, e.span);
    }

    case "UnaryExpr": {
      if (e.op === "*") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持解引用运算符 `*`", e.span);
      }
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
        rejectMathExprForFixedWidth(operand, "按位取反 `~`", e.operand.span);
        ctx.usesBitwise = true;
        if (!isVirIntType(ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "按位取反 `~` 仅支持整数类型", e.span);
        }
        return { kind: "unary", op: "~", operand: coerceExprToType(operand, ty, e.span), ty };
      }
      if (!isVirIntType(ty) || !ty.signed) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "一元负 `-` 仅支持有符号整数", e.span);
      }
      const typedOp = coerceExprToType(operand, ty, e.span, ctx);
      if (isMathSpec(ctx)) {
        return { kind: "unary", op: "-", operand: typedOp, ty, mathOnly: true };
      }
      const [minV] = intTypeBounds(ty);
      const notMin: VirExpr = {
        kind: "binary",
        op: "!=",
        left: typedOp,
        right: { kind: "int_lit", value: minV, ty },
        ty: { kind: "bool" },
      };
      if (ctx.specMode === "runtime_contract") {
        pushSpecWfCond(ctx, notMin);
      } else {
        out.push({
          kind: "assert",
          goal: makeGoal(ctx, "arith_overflow", e.span, `一元负溢出: -x != ${intTypeLabel(ty)}.MIN`, notMin),
        });
      }
      return { kind: "unary", op: "-", operand: typedOp, ty };
    }

    case "BinaryExpr": {
      // 设计卡 FC-4：拦截 inst.opCall 与非 builtin/非 Elem_T Eq|Ord 的 inst.callee（封堵具体类型自定义 impl Eq 误当结构相等！）
      const resolvedCallee = e.inst?.callee;
      const isOpaqueTraitCmp =
        resolvedCallee !== undefined &&
        resolvedCallee.kind === "trait_method" &&
        !resolvedCallee.isDyn &&
        (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") &&
        (() => {
          const tn = resolvedCallee.traitKey.split(/::|\./).pop() ?? resolvedCallee.traitKey;
          return tn === "Eq" || tn === "Ord";
        })();
      if (
        e.inst?.opCall !== undefined ||
        (resolvedCallee !== undefined && resolvedCallee.kind !== "builtin" && !isOpaqueTraitCmp)
      ) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持用户运算符重载 \`${e.op}\``, e.span);
      }
      if (e.op === "??") {
        return lowerNullCoalesce(e, out, ctx);
      }
      if (e.op === ".." || e.op === "..=") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持独立区间运算符 \`${e.op}\``, e.span);
      }
      if (e.op === "&&" || e.op === "||") {
        if (isInSpec(ctx)) {
          const l = lowerExpr(e.left, out, ctx);
          const rScoped = withSpecWfScope(ctx, () => lowerExpr(e.right, out, ctx));
          if (rScoped.wf !== null) {
            const guard: VirExpr =
              e.op === "&&" ? l : { kind: "unary", op: "!", operand: l, ty: { kind: "bool" } };
            pushSpecWfCond(ctx, makeImpliesVir(guard, rScoped.wf));
          }
          return { kind: "binary", op: e.op, left: l, right: rScoped.value, ty: { kind: "bool" } };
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

      // 特殊处理 `opt == null` / `null == opt`（NullExpr 可能未挂 NullLift 转换）
      if ((e.op === "==" || e.op === "!=") && (e.left.kind === "NullExpr" || e.right.kind === "NullExpr")) {
        const nonNullSide = e.left.kind === "NullExpr" ? e.right : e.left;
        const val = lowerExpr(nonNullSide, out, ctx);
        const vTy = virExprTy(val);
        if (vTy.kind !== "option") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "与 null 比较的操作数必须为可空类型 T?", e.span);
        }
        const ids = optionAdtIds(vTy.inner);
        const isNone: VirExpr = { kind: "adt_is", adtId: ids.adtId, ctorName: ids.noneCtor, target: val };
        return e.op === "==" ? isNone : { kind: "unary", op: "!", operand: isNone, ty: { kind: "bool" } };
      }

      const lRaw = lowerExpr(e.left, out, ctx);
      const rRaw = lowerExpr(e.right, out, ctx);

      // 比较运算（标量整型、bool、char、Elem_T 零公理 UF、自动派生纯值聚合体 ==/!=）
      if (e.op === "==" || e.op === "!=" || e.op === "<" || e.op === "<=" || e.op === ">" || e.op === ">=") {
        const lTy = virExprTy(lRaw);
        const rTy = virExprTy(rRaw);
        let l = lRaw;
        let r = rRaw;

        // 泛型元素 Elem_T 上的 == / != 与 < / <= / > / >=：零公理未解释函数建模（绝不注入反射/传递公理）
        if (lTy.kind === "opaque_param" && rTy.kind === "opaque_param" && lTy.name === rTy.name) {
          const tClean = sanitizeSmtIdent(lTy.name);
          if (e.op === "==" || e.op === "!=") {
            const ufName = `uf_eq_Elem_${tClean}`;
            const argTys = [lTy, lTy] as const;
            registerUfDecl(ctx, { name: ufName, argTys, retTy: { kind: "bool" } });
            if (ctx.level === "full") {
              ctx.tcbEntries.push({
                kind: "assumes_termination",
                fnKey: ctx.fnKey,
                calleeFnKey: `Eq.eq<${lTy.name}>`,
                span: e.span,
                reason: `full 档假设泛型约束协议比较 Eq.eq<${lTy.name}> 必然停机（零公理未解释函数建模）`,
              });
            }
            const eqCall: VirExpr = { kind: "uf_call", fnName: ufName, argTys, args: [l, r], ty: { kind: "bool" } };
            return e.op === "==" ? eqCall : { kind: "unary", op: "!", operand: eqCall, ty: { kind: "bool" } };
          }
          const ordTy = registerOrderingAdt(ctx.adtState);
          const ufName = `uf_cmp_Elem_${tClean}`;
          const argTys = [lTy, lTy] as const;
          registerUfDecl(ctx, { name: ufName, argTys, retTy: ordTy });
          if (ctx.level === "full") {
            ctx.tcbEntries.push({
              kind: "assumes_termination",
              fnKey: ctx.fnKey,
              calleeFnKey: `Ord.cmp<${lTy.name}>`,
              span: e.span,
              reason: `full 档假设泛型约束协议比较 Ord.cmp<${lTy.name}> 必然停机（零公理未解释函数建模）`,
            });
          }
          const cmpCall: VirExpr = { kind: "uf_call", fnName: ufName, argTys, args: [l, r], ty: ordTy };
          const isLess: VirExpr = {
            kind: "adt_is",
            adtId: ordTy.id,
            ctorName: enumVariantAdtIds(ordTy.id, "Less").ctorName,
            target: cmpCall,
          };
          const isEqual: VirExpr = {
            kind: "adt_is",
            adtId: ordTy.id,
            ctorName: enumVariantAdtIds(ordTy.id, "Equal").ctorName,
            target: cmpCall,
          };
          const isGreater: VirExpr = {
            kind: "adt_is",
            adtId: ordTy.id,
            ctorName: enumVariantAdtIds(ordTy.id, "Greater").ctorName,
            target: cmpCall,
          };
          if (e.op === "<") return isLess;
          if (e.op === "<=") return { kind: "binary", op: "||", left: isLess, right: isEqual, ty: { kind: "bool" } };
          if (e.op === ">") return isGreater;
          return { kind: "binary", op: "||", left: isGreater, right: isEqual, ty: { kind: "bool" } };
        }
        if (isOpaqueTraitCmp) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `Phase 1 暂不支持具体类型的 Trait 比较运算 \`${e.op}\``,
            e.span,
          );
        }

        if (lTy.kind === "char" && rTy.kind === "char") {
          return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" } };
        }
        // 数学整数通道比较：任一侧为 mathOnly 时保留精确无截断数学语义（不套固定位宽 cast）
        if (isMathExpr(l) || isMathExpr(r)) {
          const isMathNum = (t: VirType): boolean => isVirIntType(t) || t.kind === "math_int" || t.kind === "char";
          if (!isMathNum(lTy) || !isMathNum(rTy)) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `数学整数比较 \`${e.op}\` 仅支持整数类型`, e.span);
          }
          return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" }, mathOnly: true };
        }
        if (e.op === "==" || e.op === "!=") {
          if (
            virTypeContainsView(lTy) ||
            virTypeContainsArray(lTy) ||
            virTypeContainsOpaqueParam(lTy) ||
            virTypeContainsView(rTy) ||
            virTypeContainsArray(rTy) ||
            virTypeContainsOpaqueParam(rTy)
          ) {
            throw new FvLowerError(
              "FV_UNSUPPORTED_CONSTRUCT",
              `Phase 1 暂不支持对含视图/定长数组/不透明泛型分量的值执行 \`${e.op}\` 比较（设计卡 FC-9 失败关闭）`,
              e.span,
            );
          }
          if (isVirIntType(lTy) && isVirIntType(rTy)) {
            if (e.inst?.binop !== undefined && e.inst.binop !== "bool") {
              const opTy = scalarNameToVirInt(e.inst.binop, ctx.targetBits, e.span);
              l = coerceExprToType(l, opTy, e.span);
              r = coerceExprToType(r, opTy, e.span);
            } else if (!sameIntType(lTy, rTy)) {
              const wider = lTy.bits >= rTy.bits ? lTy : rTy;
              l = coerceExprToType(l, wider, e.span);
              r = coerceExprToType(r, wider, e.span);
            }
          } else {
            // 规范 R03 §1.2 第 2 条 + 设计卡 §14.5 FC-Q1-1：外层自动合成 Eq 递归使用分量 Eq，
            // 复用中立单源 sema/user_eq.ts 保守视图检查，操作数缺 .ty 或任一分量含用户 Eq 即失败关闭
            if (lTy.kind !== "bool" && lTy.kind !== "char") {
              if (e.left.ty === undefined || e.right.ty === undefined) {
                throw new FvLowerError(
                  "FV_UNSUPPORTED_CONSTRUCT",
                  `聚合体相等运算 \`${e.op}\` 缺少操作数前端类型标注，无法排除用户自定义 Eq`,
                  e.span,
                );
              }
              const effSelf = effectiveSelfType(ctx);
              if (
                typeHasConservativeUserEq(e.left.ty, ctx.typeIndex, effSelf) ||
                typeHasConservativeUserEq(e.right.ty, ctx.typeIndex, effSelf)
              ) {
                throw new FvLowerError(
                  "FV_UNSUPPORTED_CONSTRUCT",
                  `Phase 1 暂不支持对包含用户自定义 Eq（impl Eq / @operator("==") / trait 默认体织入）分量的聚合体执行 \`${e.op}\``,
                  e.span,
                );
              }
            }
            r = coerceExprToType(r, lTy, e.span, ctx);
          }
          return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" } };
        }
        // < <= > >= 仅支持整数或 char（char 已在上方返回）
        if (!isVirIntType(lTy) || !isVirIntType(rTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `顺序比较 \`${e.op}\` 仅支持整数与 char`, e.span);
        }
        if (e.inst?.binop !== undefined && e.inst.binop !== "bool") {
          const opTy = scalarNameToVirInt(e.inst.binop, ctx.targetBits, e.span);
          l = coerceExprToType(l, opTy, e.span);
          r = coerceExprToType(r, opTy, e.span);
        } else if (!sameIntType(lTy, rTy)) {
          const wider = lTy.bits >= rTy.bits ? lTy : rTy;
          l = coerceExprToType(l, wider, e.span);
          r = coerceExprToType(r, wider, e.span);
        }
        return { kind: "binary", op: e.op, left: l, right: r, ty: { kind: "bool" } };
      }

      if (e.op === "<<" || e.op === ">>") {
        rejectMathExprForFixedWidth(lRaw, `移位运算 \`${e.op}\` 左操作数`, e.left.span);
        rejectMathExprForFixedWidth(rRaw, `移位运算 \`${e.op}\` 右操作数`, e.right.span);
        ctx.usesBitwise = true;
        const resTy = exprResultType(e, ctx);
        if (!isVirIntType(resTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `移位运算 \`${e.op}\` 仅支持整数类型`, e.span);
        }
        const l = coerceExprToType(lRaw, resTy, e.span);
        const rTy = virExprTy(rRaw);
        if (!isVirIntType(rTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "移位量必须为整数类型", e.span);
        }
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
        if (isInSpec(ctx)) {
          pushSpecWfCond(ctx, boundsExpr);
        } else {
          out.push({
            kind: "assert",
            goal: makeGoal(ctx, "shift_bounds", e.span, `移位越界检查: 0 <= rhs < ${resTy.bits}`, boundsExpr),
          });
        }
        return { kind: "binary", op: e.op, left: l, right: rRaw, ty: resTy };
      }

      if (e.op === "&" || e.op === "|" || e.op === "^") {
        rejectMathExprForFixedWidth(lRaw, `位运算 \`${e.op}\` 左操作数`, e.left.span);
        rejectMathExprForFixedWidth(rRaw, `位运算 \`${e.op}\` 右操作数`, e.right.span);
        ctx.usesBitwise = true;
        const resTy = resolveIntBinopType(e, ctx);
        const l = coerceExprToType(lRaw, resTy, e.span);
        const r = coerceExprToType(rRaw, resTy, e.span);
        return { kind: "binary", op: e.op, left: l, right: r, ty: resTy };
      }

      if (e.op === "+" || e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%") {
        const resTy = resolveIntBinopType(e, ctx);
        const l = coerceExprToType(lRaw, resTy, e.span, ctx);
        const r = coerceExprToType(rRaw, resTy, e.span, ctx);
        // Class II（math_erased）：无界数学整数通道，仅保留除零/模零非溢出 spec_wf
        if (isMathSpec(ctx)) {
          if (e.op === "/" || e.op === "%") {
            const nonZero: VirExpr = {
              kind: "binary",
              op: "!=",
              left: r,
              right: { kind: "math_int", value: 0n },
              ty: { kind: "bool" },
              mathOnly: true,
            };
            pushSpecWfCond(ctx, nonZero);
          }
          return { kind: "binary", op: e.op, left: l, right: r, ty: resTy, mathOnly: true };
        }
        // Class I（runtime_contract）：运行期跨边界契约，收集完整有界算术溢出与除零/MIN 溢出至 spec_wf
        if (ctx.specMode === "runtime_contract") {
          if (e.op === "+" || e.op === "-" || e.op === "*") {
            pushSpecWfCond(ctx, makeRangeGoalExpr(e.op, l, r, resTy));
          } else {
            const nonZero: VirExpr = {
              kind: "binary",
              op: "!=",
              left: r,
              right: { kind: "int_lit", value: 0n, ty: resTy },
              ty: { kind: "bool" },
            };
            pushSpecWfCond(ctx, nonZero);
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
              pushSpecWfCond(ctx, notMinNeg1);
            }
          }
          return { kind: "binary", op: e.op, left: l, right: r, ty: resTy };
        }
        // 普通函数体（specMode === "none"）：按既有路径发射故障目标
        if (e.op === "+" || e.op === "-" || e.op === "*") {
          const labelOp = e.op === "+" ? "加法溢出" : e.op === "-" ? "减法溢出" : "乘法溢出";
          out.push({
            kind: "assert",
            goal: makeGoal(ctx, "arith_overflow", e.span, `${labelOp} (${intTypeLabel(resTy)})`, makeRangeGoalExpr(e.op, l, r, resTy)),
          });
        } else {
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
        return { kind: "binary", op: e.op, left: l, right: r, ty: resTy };
      }

      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持二元运算符 \`${e.op}\``, e.span);
    }

    case "CastExpr": {
      if (e.checked) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 暂不支持可空转型 `.try_as<T>()`", e.span);
      }
      const operand = lowerExpr(e.target, out, ctx);
      const fromTy = virExprTy(operand);
      const toTy = lowerTypeToVir(e.toType, ctx.adtState, e.span, effectiveSelfType(ctx));
      if (isMathExpr(operand)) {
        if (!isVirIntType(toTy)) {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            `规约数学整数表达式的 \`.as<U>()\` 仅支持转至固定位宽整数类型（不支持 ${toTy.kind}）`,
            e.span,
          );
        }
        return { kind: "int_wrap", operand, ty: toTy };
      }
      if ((!isVirIntType(fromTy) && fromTy.kind !== "char") || !isVirIntType(toTy)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 的 `.as<U>()` 仅支持整数/char 至整数的显式转型", e.span);
      }
      return { kind: "cast", operand, fromTy, toTy, ty: toTy };
    }

    case "IsTestExpr":
      return lowerStandaloneIsTest(e, out, ctx);

    case "MatchExpr":
      return lowerMatchExpr(e, out, ctx);

    case "IfExpr": {
      const ty = exprResultType(e, ctx);
      if (isInSpec(ctx)) {
        if (e.elseBranch === null || e.then.stmts.length > 0 || e.then.tail === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式中的 if 必须含完整纯表达式分支", e.span);
        }
        const cond = lowerExpr(e.cond, out, ctx);
        const thenScoped = withSpecWfScope(ctx, () => lowerExpr(e.then.tail!, out, ctx));
        const thenVal = coerceExprToType(thenScoped.value, ty, e.then.span, ctx);
        if (thenScoped.wf !== null) {
          pushSpecWfCond(ctx, makeImpliesVir(cond, thenScoped.wf));
        }
        const elseBranch = e.elseBranch;
        const elseScoped = withSpecWfScope(ctx, () => {
          if (elseBranch.kind === "Block") {
            if (elseBranch.stmts.length > 0 || elseBranch.tail === null) {
              throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式中的 if else 块必须为纯表达式", elseBranch.span);
            }
            return lowerExpr(elseBranch.tail, out, ctx);
          }
          return lowerExpr(elseBranch, out, ctx);
        });
        const elseVal = coerceExprToType(elseScoped.value, ty, elseBranch.span, ctx);
        if (elseScoped.wf !== null) {
          pushSpecWfCond(ctx, makeImpliesVir({ kind: "unary", op: "!", operand: cond, ty: { kind: "bool" } }, elseScoped.wf));
        }
        const iteExpr: VirExpr = { kind: "ite", cond, thenExpr: thenVal, elseExpr: elseVal, ty };
        if (virTypeContainsView(ty)) {
          const unified = unifyViewRootTrees(getExprRoot(ctx, thenVal), getExprRoot(ctx, elseVal), e.span);
          return setExprRoot(ctx, iteExpr, unified);
        }
        return iteExpr;
      }

      if (ty.kind === "unit") {
        lowerIfStmt(e, out, ctx);
        return { kind: "bool_lit", value: true };
      }
      const resName = freshTmp(ctx, "ifv");
      out.push({ kind: "decl", name: resName, ty, init: defaultDummyExpr(ty, ctx.adtState.defs), span: e.span });
      const branchRoots: ViewRootTree[] = [];
      if (hasIsTestInAndChain(e.cond)) {
        lowerIfWithIsBindings(e, resName, ty, out, ctx, branchRoots);
      } else {
        lowerIfValueInto(e, resName, ty, out, ctx, branchRoots);
      }
      const resExpr: VirExpr = { kind: "var", name: resName, ty };
      if (virTypeContainsView(ty)) {
        if (branchRoots.length === 0) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "if 视图表达式缺少可静态溯源的返回分支", e.span);
        }
        let unified = branchRoots[0]!;
        for (let i = 1; i < branchRoots.length; i += 1) {
          unified = unifyViewRootTrees(unified, branchRoots[i]!, e.span);
        }
        if (unified.kind !== "none") {
          ctx.viewVarRoots.set(resName, unified);
          setExprRoot(ctx, resExpr, unified);
        }
      }
      return resExpr;
    }

    case "CallExpr":
      return lowerCallExpr(e, out, ctx);

    case "IndexExpr":
      return lowerIndexExpr(e, out, ctx);

    case "ArrayLitExpr": {
      const resTy = exprResultType(e, ctx);
      if (resTy.kind !== "array") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `数组字面量结果非定长数组类型 (${resTy.kind})`, e.span);
      }
      const isizeTy = isizeType(ctx);
      let cur: VirExpr = {
        kind: "array_const",
        value: defaultDummyExpr(resTy.elem, ctx.adtState.defs),
        elemTy: resTy.elem,
        ty: resTy,
      };
      for (let i = 0; i < e.items.length; i += 1) {
        const it = e.items[i]!;
        const elemRaw = lowerExpr(it, out, ctx);
        rejectMathExprForFixedWidth(elemRaw, "数组字面量元素", it.span);
        const elemVal = coerceExprToType(elemRaw, resTy.elem, it.span, ctx);
        cur = {
          kind: "array_store",
          array: cur,
          index: { kind: "int_lit", value: BigInt(i), ty: isizeTy },
          value: elemVal,
          ty: resTy,
        };
      }
      return cur;
    }

    case "NullExpr":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "独立 null 字面量缺少目标可空类型", e.span);

    // 设计卡 FC-6：其余 11 种 Expr 在 Phase 1 严格失败关闭
    case "DivergeExpr":
    case "OptChainExpr":
    case "PropagateExpr":
    case "AwaitExpr":
    case "TypeQueryExpr":
    case "CatchExpr":
    case "ClosureExpr":
    case "NewExpr":
    case "SpinExpr":
    case "ConstBlockExpr":
    case "InterpStringExpr":
    case "ErrorExpr":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `Phase 1 暂不支持表达式 \`${e.kind}\``,
        e.span,
      );
  }
}

function lowerSpecExprWithSubst(
  expr: Expr,
  subst: ReadonlyMap<string, VirExpr> | null,
  oldSubst: ReadonlyMap<string, VirExpr> | null,
  inEnsures: boolean,
  resultVarName: string | null,
  ctx: FnLowerCtx,
  specMode: "runtime_contract" | "math_erased",
  shadowedParamsAtReturn: ReadonlySet<string> | null = null,
  specSelfType: TypeExpr | null = null,
  resultVarTy: VirType | null = null,
  assumeOut?: VirStmt[],
): LoweredSpecExpr {
  const prevSpecMode = ctx.specMode;
  const prevSpecWfStack = ctx.specWfStack;
  const prevEns = ctx.inEnsures;
  const prevAllowRes = ctx.allowResult;
  const prevResVar = ctx.resultVarName;
  const prevResTy = ctx.resultVarTy;
  const prevSubst = ctx.substMap;
  const prevOldSubst = ctx.oldSubstMap;
  const prevShadowed = ctx.shadowedParamsAtReturn;
  const prevSpecSelf = ctx.specSelfTypeOverride;
  const prevSpecAssumes = ctx.specElemAssumes;

  const localAssumes: VirExpr[] = [];
  ctx.specMode = specMode;
  ctx.specWfStack = [];
  ctx.inEnsures = inEnsures;
  ctx.allowResult = inEnsures && resultVarName !== null;
  ctx.resultVarName = resultVarName;
  ctx.resultVarTy = resultVarTy;
  ctx.substMap = subst;
  ctx.oldSubstMap = oldSubst;
  ctx.shadowedParamsAtReturn = shadowedParamsAtReturn;
  ctx.specElemAssumes = localAssumes;
  if (specSelfType !== null) ctx.specSelfTypeOverride = specSelfType;

  try {
    const dummyOut: VirStmt[] = [];
    const scoped = withSpecWfScope(ctx, () => lowerExpr(expr, dummyOut, ctx));
    if (dummyOut.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式中不允许包含控制流或副作用", expr.span);
    }
    const forbidBitwise = specMode === "math_erased";
    const checkRes = validateMathExprTree(scoped.value, forbidBitwise);
    if (!checkRes.ok) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", checkRes.reason, expr.span);
    }
    if (scoped.wf !== null) {
      const checkWf = validateMathExprTree(scoped.wf, forbidBitwise);
      if (!checkWf.ok) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", checkWf.reason, expr.span);
      }
    }
    if (assumeOut !== undefined) {
      for (const a of localAssumes) {
        assumeOut.push({ kind: "assume", expr: a, span: expr.span });
      }
    }
    return { expr: scoped.value, wf: scoped.wf };
  } finally {
    ctx.specMode = prevSpecMode;
    ctx.specWfStack = prevSpecWfStack;
    ctx.inEnsures = prevEns;
    ctx.allowResult = prevAllowRes;
    ctx.resultVarName = prevResVar;
    ctx.resultVarTy = prevResTy;
    ctx.substMap = prevSubst;
    ctx.oldSubstMap = prevOldSubst;
    ctx.shadowedParamsAtReturn = prevShadowed;
    ctx.specSelfTypeOverride = prevSpecSelf;
    ctx.specElemAssumes = prevSpecAssumes;
  }
}

// ============================================================================
// 语句与块降级（设计卡 FC-9 / FC-10：全 17 种 Stmt 穷尽分派）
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
  if (hasIsTestInAndChain(e.cond)) {
    lowerIfWithIsBindings(e, null, null, out, ctx);
    return;
  }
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

function lowerIfValueInto(
  e: IfExpr,
  targetVar: string,
  targetTy: VirType,
  out: VirStmt[],
  ctx: FnLowerCtx,
  collectedRoots?: ViewRootTree[],
): void {
  if (hasIsTestInAndChain(e.cond)) {
    lowerIfWithIsBindings(e, targetVar, targetTy, out, ctx, collectedRoots);
    return;
  }
  const cond = lowerExpr(e.cond, out, ctx);
  const thenStmts: VirStmt[] = [];
  const thenVal = lowerBlock(e.then, thenStmts, ctx);
  if (thenVal !== null) {
    const coerced = coerceExprToType(thenVal, targetTy, e.span, ctx);
    if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
    thenStmts.push({ kind: "assign", target: targetVar, value: coerced, span: e.span });
  }
  const elseStmts: VirStmt[] = [];
  if (e.elseBranch !== null) {
    if (e.elseBranch.kind === "Block") {
      const elseVal = lowerBlock(e.elseBranch, elseStmts, ctx);
      if (elseVal !== null) {
        const coerced = coerceExprToType(elseVal, targetTy, e.span, ctx);
        if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
        elseStmts.push({ kind: "assign", target: targetVar, value: coerced, span: e.span });
      }
    } else {
      lowerIfValueInto(e.elseBranch, targetVar, targetTy, elseStmts, ctx, collectedRoots);
    }
  }
  out.push({ kind: "if", cond, thenStmts, elseStmts, span: e.span });
}

function typeExprContainsMutSlice(
  t: TypeExpr | undefined,
  aliases: ProgramTypeIndex["typeAliases"],
): boolean {
  if (t === undefined) return false;
  const ex = expandAliasWithMap(t, aliases);
  switch (ex.kind) {
    case "TypeSlice":
      return ex.mutable === true;
    case "TypeNullable":
      return typeExprContainsMutSlice(ex.inner, aliases);
    case "TypeTuple":
      return ex.items.some((it) => typeExprContainsMutSlice(it, aliases));
    default:
      return false;
  }
}

/** 收集顶层 @trusted ExprStmt(CallExpr) 的写入集（仅 havoc mut 实参与 mut []T 底层 elemsVar；绝不放宽缺陷 B 赋值右值调用） */
function collectTrustedTopLevelCallWrites(
  call: Extract<Expr, { kind: "CallExpr" }>,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
): void {
  const collectArgMutSliceOrLocal = (
    argExpr: Expr,
    isMutMode: boolean,
    span: SourceSpan,
  ): void => {
    checkTrustedExpr(argExpr, localDeclared, written, ctx, false);
    if (isMutMode) {
      let cur: Expr = argExpr;
      while (cur.kind === "FieldExpr") cur = cur.target;
      if (cur.kind === "SelfExpr") {
        const loc = lookupLocal(ctx, "self");
        if (loc === null) throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 顶层调用找不到 mut 接收者 self", span);
        written.set(loc.virName, loc.ty);
      } else if (cur.kind === "IdentExpr" && cur.declKey === undefined) {
        if (!localDeclared.has(cur.name)) {
          const loc = lookupLocal(ctx, cur.name);
          if (loc === null) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 顶层调用 mut 实参 \`${cur.name}\` 非局部目标`, span);
          }
          written.set(loc.virName, loc.ty);
        }
      } else {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 顶层调用 mut 实参无法静态确定局部目标", span);
      }
    }
    if (argExpr.kind === "IdentExpr" && argExpr.declKey === undefined) {
      if (!localDeclared.has(argExpr.name)) {
        const loc = lookupLocal(ctx, argExpr.name);
        if (loc !== null && virTypeContainsView(loc.ty)) {
          const mutRoots = new Set<RootId>();
          try {
            extractMutSliceRoots(loc.ty, loc.rootTree, mutRoots);
          } catch {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 顶层调用可变切片实参 \`${argExpr.name}\` 缺少底层根`, span);
          }
          for (const r of mutRoots) {
            const st = ctx.roots.get(r);
            if (st === undefined) {
              throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 顶层调用找不到根存储 ${r}`, span);
            }
            written.set(st.elemsVar, { kind: "array_storage", elem: st.elem });
          }
        }
      }
    } else if (typeExprContainsMutSlice(argExpr.ty, ctx.typeIndex.typeAliases)) {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        "@trusted 顶层调用含非具名局部可变切片表达式，无法静态封闭底层 elemsVar 写入集",
        span,
      );
    }
  };

  if (call.callee.kind === "IdentExpr") {
    if (call.callee.declKey !== undefined && ctx.staticKeys.has(call.callee.declKey)) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 顶层调用禁止经由全局 static", call.span);
    }
  } else if (call.callee.kind === "FieldExpr") {
    collectArgMutSliceOrLocal(call.callee.target, false, call.callee.target.span);
  } else {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 顶层调用仅支持直接函数/回调标识或方法接收者调用", call.span);
  }

  for (const a of call.args) {
    collectArgMutSliceOrLocal(a.value, a.mode === "mut", a.span);
  }
}

/** 递归收集语句级 `@trusted` 的外层写入集并封闭全部子表达式副作用（设计卡 FC-10 / 缺陷 B 根治 / 确认 2 顶层回调调用） */
function collectTrustedWrites(
  stmt: Stmt,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
  isTopLevelStmt = false,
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
      for (const seg of stmt.target.path) {
        if (seg.kind !== "field") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持 \`${seg.kind}\` 左值写入`, stmt.span);
        }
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
            `@trusted 语句写入了非局部目标 \`${stmt.target.base}\`（可能是全局 static）`,
            stmt.span,
          );
        }
        written.set(loc.virName, loc.ty);
      }
      return;
    }
    case "ExprStmt":
      if (isTopLevelStmt && stmt.expr.kind === "CallExpr") {
        collectTrustedTopLevelCallWrites(stmt.expr, localDeclared, written, ctx);
        return;
      }
      checkTrustedExpr(stmt.expr, localDeclared, written, ctx, false);
      return;
    case "WhileStmt":
      checkTrustedExpr(stmt.cond, localDeclared, written, ctx, false);
      collectTrustedBlockWrites(stmt.body, new Set(localDeclared), written, ctx);
      return;
    case "ForStmt": {
      checkTrustedExpr(stmt.iter, localDeclared, written, ctx, true);
      const inner = new Set(localDeclared);
      if (stmt.item !== null) inner.add(stmt.item);
      collectTrustedBlockWrites(stmt.body, inner, written, ctx);
      return;
    }
    case "AnnotatedStmt":
      collectTrustedWrites(stmt.stmt, localDeclared, written, ctx);
      return;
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
        `FVM-3a 暂不支持在语句级 @trusted 中包含控制流或域语句 \`${stmt.kind}\``,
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

function checkTrustedExpr(
  e: Expr,
  localDeclared: Set<string>,
  written: Map<string, VirType>,
  ctx: FnLowerCtx,
  allowRangeOp: boolean,
): void {
  switch (e.kind) {
    case "LiteralExpr":
      if (e.litKind === "int" || e.litKind === "bool" || e.litKind === "char") return;
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持 \`${e.litKind}\` 字面量`, e.span);
    case "SelfExpr":
    case "NullExpr":
      return;
    case "IdentExpr":
      if (e.declKey !== undefined && ctx.staticKeys.has(e.declKey)) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内禁止访问全局 static \`${e.name}\``, e.span);
      }
      return;
    case "OwnExpr":
      checkTrustedExpr(e.inner, localDeclared, written, ctx, false);
      return;
    case "FieldExpr":
      if (e.target.kind === "IdentExpr" && e.target.declKey === undefined) {
        if (e.target.name === "char" || evalBuiltinIntConst(e.target.name, e.name, ctx.ptrBytes) !== null) return;
      }
      checkTrustedExpr(e.target, localDeclared, written, ctx, false);
      return;
    case "UnaryExpr":
      if (e.op === "*") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持解引用 `*`", e.span);
      }
      checkTrustedExpr(e.operand, localDeclared, written, ctx, false);
      return;
    case "BinaryExpr":
      if (e.inst?.opCall !== undefined || (e.inst?.callee !== undefined && e.inst.callee.kind !== "builtin")) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持用户运算符重载 \`${e.op}\``, e.span);
      }
      if ((e.op === ".." || e.op === "..=") && !allowRangeOp) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持独立区间运算符 \`${e.op}\``, e.span);
      }
      checkTrustedExpr(e.left, localDeclared, written, ctx, false);
      checkTrustedExpr(e.right, localDeclared, written, ctx, false);
      return;
    case "CastExpr":
      if (e.checked) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "@trusted 语句内暂不支持 `.try_as<T>()`", e.span);
      }
      checkTrustedExpr(e.target, localDeclared, written, ctx, false);
      return;
    case "TupleExpr":
      for (const it of e.items) checkTrustedExpr(it, localDeclared, written, ctx, false);
      return;
    case "ConstructExpr":
      if (e.head.kind !== "RecordHead" || e.init.kind !== "FieldInits") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `@trusted 语句内暂不支持构造形态 \`${e.head.kind}\``, e.span);
      }
      for (const fi of e.init.items) checkTrustedExpr(fi.value, localDeclared, written, ctx, false);
      return;
    case "IfExpr":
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
    case "CallExpr":
    case "NewExpr":
    case "ClosureExpr":
    case "AwaitExpr":
    case "ResultExpr":
    case "OldExpr":
    case "IsTestExpr":
    case "DivergeExpr":
    case "IndexExpr":
    case "OptChainExpr":
    case "PropagateExpr":
    case "TypeQueryExpr":
    case "CatchExpr":
    case "MatchExpr":
    case "ArrayLitExpr":
    case "SpinExpr":
    case "ConstBlockExpr":
    case "InterpStringExpr":
    case "ErrorExpr":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `@trusted 语句内含调用或未支持表达式 \`${e.kind}\`，无法静态封闭写入集`,
        e.span,
      );
  }
}

function readNestedStructField(
  rootExpr: VirExpr,
  rootTy: VirType,
  fieldPath: readonly string[],
  span: SourceSpan,
): { readonly expr: VirExpr; readonly ty: VirType } {
  let curExpr = rootExpr;
  let curTy = rootTy;
  for (const fn of fieldPath) {
    if (curTy.kind !== "struct") {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `嵌套字段赋值仅支持纯值 struct（遇到 ${curTy.kind}）`, span);
    }
    const fld = curTy.fields.find((f) => f.name === fn);
    if (fld === undefined) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `结构体 \`${curTy.displayName ?? curTy.id}\` 不存在字段 \`${fn}\``, span);
    }
    const ids = structAdtIds(curTy.id);
    curExpr = {
      kind: "adt_field",
      adtId: curTy.id,
      selectorName: ids.fieldSel(fn),
      target: curExpr,
      ty: fld.ty,
    };
    curTy = fld.ty;
  }
  return { expr: curExpr, ty: curTy };
}

function lowerStmt(st: Stmt, out: VirStmt[], ctx: FnLowerCtx): void {
  switch (st.kind) {
    case "ValStmt":
      lowerValStmtPat(st, out, ctx);
      return;

    case "VarStmt": {
      const val = lowerExpr(st.value, out, ctx);
      const varTy =
        st.typeAnn !== null
          ? lowerTypeToVir(st.typeAnn, ctx.adtState, st.span, effectiveSelfType(ctx))
          : virExprTy(val);
      const typedVal = coerceExprToType(val, varTy, st.span, ctx);
      const valRoot = getExprRoot(ctx, typedVal);
      if (varTy.kind === "array") {
        const baseLoc = declareLocal(ctx, st.name, varTy, true, ROOT_TREE_NONE);
        const storage = allocRootStorage(ctx, st.name, varTy.elem, {
          fixedLen: varTy.len,
          elemsVarOverride: baseLoc.virName,
        });
        ctx.scopes[ctx.scopes.length - 1]!.set(st.name, { ...baseLoc, arrayRoot: storage.root });
        out.push({ kind: "decl", name: baseLoc.virName, ty: varTy, init: typedVal, span: st.span, sourceName: baseLoc.sourceName });
        return;
      }
      const loc = declareLocal(ctx, st.name, varTy, true, valRoot);
      out.push({ kind: "decl", name: loc.virName, ty: varTy, init: typedVal, span: st.span, sourceName: loc.sourceName });
      return;
    }

    case "AssignStmt": {
      if (st.inst?.opCall !== undefined) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持用户复合赋值重载 \`${st.op}\``, st.span);
      }
      // 1. 单层下标写 s[i] = v / s[i] op= v（设计卡补充 FC：s[i].f = v / a.b[i] = v 等多段路径一律失败关闭）
      if (st.target.path.some((seg) => seg.kind === "index")) {
        if (st.target.path.length !== 1 || st.target.path[0]!.kind !== "index") {
          throw new FvLowerError(
            "FV_UNSUPPORTED_CONSTRUCT",
            "Phase 1 暂不支持嵌套下标/字段混合左值写（如 s[i].f = v 或 a.b[i] = v，设计卡补充 FC 失败关闭）",
            st.span,
          );
        }
        const rhsRaw = lowerExpr(st.value, out, ctx);
        lowerIndexAssign(st.target.base, st.target.path[0]!.index, st.op, rhsRaw, st.span, out, ctx, lowerCompoundArith);
        return;
      }
      const fieldPath: string[] = [];
      for (const seg of st.target.path) {
        if (seg.kind !== "field") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持 \`${seg.kind}\` 左值赋值`, st.span);
        }
        fieldPath.push(seg.name);
      }
      const loc = lookupLocal(ctx, st.target.base);
      if (loc === null) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 禁止赋值非局部目标 \`${st.target.base}\`（可能是全局 static）`,
          st.span,
        );
      }
      const rhsRaw = lowerExpr(st.value, out, ctx);

      if (fieldPath.length === 0) {
        if (st.op === "=") {
          const coerced = coerceExprToType(rhsRaw, loc.ty, st.span, ctx);
          if (virTypeContainsView(loc.ty)) {
            unifyViewRootTrees(loc.rootTree, getExprRoot(ctx, coerced), st.span);
          }
          out.push({ kind: "assign", target: loc.virName, value: coerced, span: st.span });
          return;
        }
        const binOp = st.op.slice(0, -1);
        if (!isVirIntType(loc.ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `复合赋值 \`${st.op}\` 仅支持整数变量`, st.span);
        }
        const computed = lowerCompoundArith(binOp, { kind: "var", name: loc.virName, ty: loc.ty }, rhsRaw, loc.ty, st.span, out, ctx);
        out.push({ kind: "assign", target: loc.virName, value: computed, span: st.span });
        return;
      }

      // 嵌套结构体字段写 s.a.b = v 或 s.a.b += v（纯函数式构造器重建 + 赋值根变量）
      const rootRef: VirExpr = { kind: "var", name: loc.virName, ty: loc.ty };
      const leaf = readNestedStructField(rootRef, loc.ty, fieldPath, st.span);
      let newLeafVal: VirExpr;
      if (st.op === "=") {
        newLeafVal = coerceExprToType(rhsRaw, leaf.ty, st.span);
      } else {
        const binOp = st.op.slice(0, -1);
        if (!isVirIntType(leaf.ty)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `字段复合赋值 \`${st.op}\` 仅支持整数字段`, st.span);
        }
        newLeafVal = lowerCompoundArith(binOp, leaf.expr, rhsRaw, leaf.ty, st.span, out, ctx);
      }
      const updatedRoot = buildNestedStructUpdate(rootRef, loc.ty, fieldPath, newLeafVal, st.span);
      out.push({ kind: "assign", target: loc.virName, value: updatedRoot, span: st.span });
      return;
    }

    case "GuardStmt":
      lowerGuardStmtPat(st, out, ctx);
      return;

    case "WhileStmt":
      lowerWhileStmt(st, out, ctx);
      return;

    case "ForStmt":
      lowerForStmt(st, out, ctx);
      return;

    case "BreakStmt":
      if (st.label !== null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持带标签 \`break ${st.label}\`（MVP-Q7）`, st.span);
      }
      out.push({ kind: "break", span: st.span });
      return;

    case "ContinueStmt":
      if (st.label !== null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持带标签 \`continue ${st.label}\`（MVP-Q7）`, st.span);
      }
      out.push({ kind: "continue", span: st.span });
      return;

    case "ReturnStmt": {
      // 若处于有界内联私有助手体内：不触发外层函数出口 ensures/invariant，直接路由至 inline_scope 出口
      if (ctx.inlineRetTyStack.length > 0) {
        const inlRetTy = ctx.inlineRetTyStack[ctx.inlineRetTyStack.length - 1]!;
        let retVal: VirExpr | null = null;
        if (st.value !== null) {
          retVal = coerceExprToType(lowerExpr(st.value, out, ctx), inlRetTy, st.span, ctx);
          if (virTypeContainsView(inlRetTy) && ctx.inlineRetRootsStack.length > 0) {
            ctx.inlineRetRootsStack[ctx.inlineRetRootsStack.length - 1]!.push(getExprRoot(ctx, retVal));
          }
        }
        out.push({ kind: "return", value: retVal, span: st.span });
        return;
      }
      let retVal: VirExpr | null = null;
      if (st.value !== null) {
        const raw = lowerExpr(st.value, out, ctx);
        retVal = coerceExprToType(raw, ctx.retTy, st.span, ctx);
      }
      emitFnExitChecks(retVal, st.span, out, ctx);
      out.push({ kind: "return", value: retVal, span: st.span });
      return;
    }

    case "AnnotatedStmt": {
      if (st.attr.name !== "trusted") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持语句属性 \`@${st.attr.name}\``, st.span);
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
      collectTrustedWrites(st.stmt, new Set(), written, ctx, true);
      if (written.size > 0) {
        const targets = [...written.entries()].map(([name, ty]) => ({ name, ty }));
        out.push({ kind: "havoc", targets, span: st.span });
      }
      return;
    }

    case "ExprStmt":
      if (st.expr.kind === "IfExpr") {
        lowerIfStmt(st.expr, out, ctx);
      } else {
        lowerExpr(st.expr, out, ctx);
      }
      return;

    case "RaiseStmt":
    case "YieldStmt":
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
    case "DropStmt":
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持语句 \`${st.kind}\``, st.span);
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
  throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `FVM-3a 暂不支持复合赋值运算符 \`${binOp}=\``, span);
}

function lowerWhileStmt(st: WhileStmt, out: VirStmt[], ctx: FnLowerCtx): void {
  if (ctx.level === "full" && (st.decreases === undefined || st.decreases.length === 0)) {
    throw new FvLowerError("FV_MISSING_DECREASES", "full 档下 while 循环必须声明 decreases 停机度量", st.span);
  }
  const condStmts: VirStmt[] = [];
  const cond = lowerExpr(st.cond, condStmts, ctx);

  const invariants = (st.invariants ?? []).map((inv, idx) => {
    const lowered = lowerSpecExprWithSubst(inv, null, null, false, null, ctx, "math_erased");
    return {
      expr: lowered.expr,
      wf: lowered.wf,
      span: inv.span,
      label: `循环不变式 #${idx + 1}`,
    };
  });

  const decreases =
    st.decreases !== undefined && st.decreases.length > 0
      ? st.decreases.map((dec, idx) => {
          const lowered = lowerSpecExprWithSubst(dec, null, null, false, null, ctx, "math_erased");
          return {
            expr: lowered.expr,
            wf: lowered.wf,
            span: dec.span,
            label: `循环停机度量 #${idx + 1}`,
          };
        })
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
  if (
    st.item === null ||
    st.itemPattern !== null ||
    st.second !== null ||
    st.itemMode !== null ||
    st.iterMode !== null ||
    st.iterFn !== undefined
  ) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 的 for 循环仅支持单绑定整型区间 `for i in lo..hi` / `lo..=hi`", st.span);
  }
  if (st.iter.kind !== "BinaryExpr" || (st.iter.op !== ".." && st.iter.op !== "..=")) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "FVM-3a 的 for 循环仅支持整型区间迭代源 `lo..hi` / `lo..=hi`", st.span);
  }
  const inclusive = st.iter.op === "..=";

  const loStmts: VirStmt[] = [];
  const loRaw = lowerExpr(st.iter.left, loStmts, ctx);
  const hiStmts: VirStmt[] = [];
  const hiRaw = lowerExpr(st.iter.right, hiStmts, ctx);

  const itemTyRaw =
    st.itemType !== null
      ? lowerTypeToVir(st.itemType, ctx.adtState, st.span, effectiveSelfType(ctx))
      : st.itemTy !== undefined
        ? lowerTypeToVir(st.itemTy, ctx.adtState, st.span, effectiveSelfType(ctx))
        : virExprTy(loRaw);
  if (!isVirIntType(itemTyRaw)) {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "for 区间循环变量必须为支持整数类型", st.span);
  }
  const lo = coerceExprToType(loRaw, itemTyRaw, st.iter.left.span);
  const hi = coerceExprToType(hiRaw, itemTyRaw, st.iter.right.span);

  ctx.scopes.push(new Map());
  let itemLoc: LocalVarEntry;
  let invariants: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[];
  let decreases: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[] | null;
  const body: VirStmt[] = [];
  try {
    itemLoc = declareLocal(ctx, st.item, itemTyRaw, false);
    invariants = (st.invariants ?? []).map((inv, idx) => {
      const lowered = lowerSpecExprWithSubst(inv, null, null, false, null, ctx, "math_erased");
      return {
        expr: lowered.expr,
        wf: lowered.wf,
        span: inv.span,
        label: `循环不变式 #${idx + 1}`,
      };
    });
    decreases =
      st.decreases !== undefined && st.decreases.length > 0
        ? st.decreases.map((dec, idx) => {
            const lowered = lowerSpecExprWithSubst(dec, null, null, false, null, ctx, "math_erased");
            return {
              expr: lowered.expr,
              wf: lowered.wf,
              span: dec.span,
              label: `循环停机度量 #${idx + 1}`,
            };
          })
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

/** 出口检验：全三档均发射 pub 输出不变式与 ensures 的 spec_wf，contracts/full 续检 struct_invariant 与 ensures（保留 D474 防线） */
function emitFnExitChecks(retVal: VirExpr | null, span: SourceSpan, out: VirStmt[], ctx: FnLowerCtx): void {
  const specWfOnly = ctx.level === "panic_free";
  if (!ctx.fnEntry.isPubInvariantBoundary && ctx.rawEnsures.length === 0) return;

  let resVar: string | null = null;
  if (retVal !== null && ctx.retTy.kind !== "unit") {
    resVar = freshTmp(ctx, "result");
    out.push({ kind: "decl", name: resVar, ty: ctx.retTy, init: retVal, span });
    const retRoot = getExprRoot(ctx, retVal);
    if (retRoot.kind === "option_none" && virTypeContainsView(ctx.retTy)) {
      const paramRoot = [...ctx.roots.values()].find((r) => r.isParam === true);
      if (paramRoot !== undefined) {
        ctx.viewVarRoots.set(resVar, buildRootTreeForSingleRoot(ctx.retTy, paramRoot.root));
      }
    } else if (retRoot.kind !== "none") {
      ctx.viewVarRoots.set(resVar, retRoot);
    }
  }

  // 1. pub fn 全 S 型输出（mut self、非接收者 mut s: S、返回值 -> S / (S, ...) / S?）spec_wf + struct_invariant
  if (ctx.fnEntry.isPubInvariantBoundary) {
    for (const p of ctx.paramEntries) {
      if (!p.mutable) continue;
      emitStructInvariantsForValue(
        { kind: "var", name: p.name, ty: p.ty },
        p.ty,
        span,
        `pub fn 出口可变参数不变式 (${ctx.fnEntry.displayName}.${p.name})`,
        "assert",
        false,
        out,
        ctx,
        specWfOnly,
      );
    }
    if (resVar !== null) {
      emitStructInvariantsForValue(
        { kind: "var", name: resVar, ty: ctx.retTy },
        ctx.retTy,
        span,
        `pub fn 出口返回值不变式 (${ctx.fnEntry.displayName})`,
        "assert",
        false,
        out,
        ctx,
        specWfOnly,
      );
    }
  }

  // 2. 函数 ensures（保留 D474 遮蔽失败关闭防线，三档检 spec_wf，contracts/full 续检 fn_ensures）
  if (ctx.rawEnsures.length === 0) return;
  const paramSubst = buildSignatureParamSubst(ctx);
  const shadowedSet = collectShadowedParamsAtReturn(ctx);
  for (let i = 0; i < ctx.rawEnsures.length; i += 1) {
    const ens = ctx.rawEnsures[i]!;
    const lowered = lowerSpecExprWithSubst(
      ens.expr,
      paramSubst,
      null,
      true,
      resVar,
      ctx,
      "runtime_contract",
      shadowedSet,
      null,
      null,
      out,
    );
    if (lowered.wf !== null) {
      out.push({
        kind: "assert",
        goal: makeGoal(
          ctx,
          "spec_wf",
          ens.span,
          `后置条件良构性 spec_wf: ensures #${i + 1} (${ctx.fnEntry.displayName})`,
          lowered.wf,
          true,
        ),
      });
    }
    if (!specWfOnly) {
      out.push({
        kind: "assert",
        goal: makeGoal(ctx, "fn_ensures", ens.span, `函数后置条件 ensures #${i + 1} (${ctx.fnEntry.displayName})`, lowered.expr, true),
      });
    }
  }
}

// ============================================================================
// 单函数降级入口（支持按拓扑序逐函数调用）
// ============================================================================

export function lowerPlannedTarget(
  target: PlannedVerifyTarget,
  analysis: AnalyzedProgramForVerify,
  calleeOutcomes: ReadonlyMap<string, CalleeVerifyOutcome>,
): LoweredFnItem {
  const entry = target.entry;
  const level = target.level;
  const fnKey = entry.fnKey;
  const span = entry.span;

  // 1. 互递归 SCC 直接失败关闭
  if (entry.isInMutualRecursionScc) {
    return {
      fnKey,
      moduleKey: entry.moduleKey,
      name: entry.displayName,
      span,
      level,
      outcome: {
        kind: "error",
        diag: {
          code: "FV_UNSUPPORTED_CONSTRUCT",
          message: `Phase 1 不支持互递归 SCC [${entry.sccMembers.join(", ")}]`,
          span,
          fnKey,
        },
      },
    };
  }

  // 2. 函数级 @trusted("理由")：跳过函数体并记入 TCB
  if (entry.trustedAttr !== undefined) {
    const reason = parseTrustedReason(entry.trustedAttr);
    if (reason === null) {
      return {
        fnKey,
        moduleKey: entry.moduleKey,
        name: entry.displayName,
        span,
        level,
        outcome: {
          kind: "error",
          diag: { code: "FV_UNSUPPORTED_CONSTRUCT", message: "@trusted 必须提供非空字符串理由", span: entry.trustedAttr.span, fnKey },
        },
      };
    }
    return {
      fnKey,
      moduleKey: entry.moduleKey,
      name: entry.displayName,
      span,
      level,
      outcome: {
        kind: "trusted",
        tcb: { kind: "trusted_fn", fnKey, span: entry.trustedAttr.span, reason },
      },
    };
  }

  const implFn = entry.implFn;
  try {
    if (implFn === null || implFn.body === null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `函数 \`${entry.displayName}\` 缺少实现体，无法验证`, span);
    }
    if (entry.implDecl !== null && entry.implDecl.typeParams.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持泛型 impl 块方法 \`${entry.displayName}\``, span);
    }
    const opaqueTypeParams = new Set<string>();
    for (const tp of implFn.typeParams) {
      if (tp.isConst || tp.isPack) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持 const/pack 泛型形参 \`${tp.name}\``, tp.span);
      }
      opaqueTypeParams.add(tp.name);
    }
    if (implFn.variadic !== null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持变参函数 \`${entry.displayName}\``, span);
    }
    if (implFn.isAsync || implFn.isIter) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持 async/iter 函数 \`${entry.displayName}\``, span);
    }
    if (implFn.mask !== null && implFn.mask.length > 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持带 mask 能力围栏的函数 \`${entry.displayName}\``, span);
    }
    if (implFn.ret !== null && implFn.ret.error !== null) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `Phase 1 暂不支持错误返回类型 \`T ! E\``, implFn.ret.span);
    }

    const adtState = createAdtLoweringState(analysis.targetBits, analysis.typeIndex, {
      opaqueTypeParams,
      evalConstBigInt: analysis.evalConstBigInt,
    });
    const retTy: VirType =
      implFn.ret !== null
        ? lowerTypeToVir(implFn.ret.type, adtState, implFn.ret.span, entry.selfType)
        : { kind: "unit" };
    if (retTy.kind === "array") {
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `Phase 1 暂不支持返回定长数组 [N]T（设计卡补充 FC 失败关闭）`,
        implFn.ret!.span,
      );
    }

    // 有效契约来自单一真值源 resolveEffectiveFnContracts（含 .jni/.jn 与 Trait 继承契约）
    const rawRequires: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    const rawEnsures: { readonly expr: Expr; readonly span: SourceSpan }[] = [];
    for (const c of entry.effectiveContracts) {
      if (c.kind === "RequiresClause") {
        if (c.elseExpr !== null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "Phase 1 暂不支持带 else 错误映射的 requires", c.span);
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
    const roots = new Map<RootId, VirRootStorage>();
    const viewVarRoots = new Map<string, ViewRootTree>();
    const opaqueFnParams = new Set<string>();
    const oldRootElems = new Map<RootId, string>();
    const sliceParamInits: {
      readonly paramName: string;
      readonly ty: Extract<VirType, { kind: "slice" }>;
      readonly storage: VirRootStorage;
      readonly span: SourceSpan;
      readonly snapElems: boolean;
    }[] = [];

    const rawDecreases = implFn.decreases !== undefined && implFn.decreases.length > 0 ? implFn.decreases : null;
    const fnDecEntryVars: { readonly name: string; readonly ty: VirType }[] = [];

    const ops: LowerOps = {
      lowerExpr,
      lowerBlock,
      lowerStmt,
      lowerSpecExprWithSubst,
      emitStructInvariantsForValue,
    };

    const ctx: FnLowerCtx = {
      fnKey,
      moduleKey: entry.moduleKey,
      fnName: entry.name,
      fnEntry: entry,
      currentFnDecl: implFn,
      pairedBpDecl: entry.bpFn,
      selfType: entry.selfType,
      level,
      targetBits: analysis.targetBits,
      ptrBytes: analysis.ptrBytes,
      constIndex: analysis.constIndex,
      evalConstBigInt: analysis.evalConstBigInt,
      staticKeys: analysis.staticKeys,
      constKeys: analysis.constKeys,
      typeIndex: analysis.typeIndex,
      adtState,
      callPlan: analysis.callPlan,
      calleeOutcomes,
      ops,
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
      inlineRecords: [],
      inlineStack: [fnKey],
      roots,
      viewVarRoots,
      exprRoots: new Map(),
      ufDecls: new Map(),
      opaqueFnParams,
      oldRootElems,
      specRootSubst: null,
      specElemAssumes: null,
      inOldExpr: false,
      inlineRetRootsStack: [],
      rootSeq: 0,
      goalSeq: 0,
      tmpSeq: 0,
      usesBitwise: false,
      specMode: "none",
      specWfStack: [],
      inEnsures: false,
      allowResult: false,
      resultVarName: null,
      resultVarTy: null,
      substMap: null,
      oldSubstMap: null,
      shadowedParamsAtReturn: null,
      activeSelfType: entry.selfType,
      specSelfTypeOverride: null,
      inlineRetTyStack: [],
    };

    for (const p of implFn.params) {
      const rawPTy: TypeExpr | null = p.isSelf ? entry.selfType : p.type;
      if (rawPTy === null) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法确定形参 \`${p.name}\` 的类型`, p.span);
      }
      const expandedRaw = expandAliasWithMap(rawPTy, analysis.typeIndex.typeAliases);
      if (expandedRaw.kind === "TypeFn") {
        // 确认 2：TypeFn 仅记入 opaqueFnParams，不建值变量，任何非顶层 @trusted 直接调用均失败关闭
        opaqueFnParams.add(p.name);
        continue;
      }
      const pTy = lowerTypeToVir(rawPTy, adtState, p.span, entry.selfType);
      const mutable = p.mode === "mut";
      const oldName = mutable ? `old$${p.name}` : null;
      if (oldName !== null) oldParamNames.set(p.name, oldName);
      nameCounter.set(p.name, 1);
      sourceNames.set(p.name, p.name);

      if (pTy.kind === "slice") {
        registerViewSliceAdt(adtState);
        const storage = allocRootStorage(ctx, p.name, pTy.elem, {
          isParam: true,
          paramSourceName: p.name,
        });
        const rt = rootTreeSlice(storage.root);
        viewVarRoots.set(p.name, rt);
        rootScope.set(p.name, { virName: p.name, sourceName: p.name, ty: pTy, mutable, rootTree: rt });
        paramEntries.push({ name: p.name, ty: pTy, mutable, oldName, span: p.span });
        sliceParamInits.push({
          paramName: p.name,
          ty: pTy,
          storage,
          span: p.span,
          snapElems: pTy.mutable || mutable,
        });
      } else if (pTy.kind === "array") {
        const storage = allocRootStorage(ctx, p.name, pTy.elem, {
          fixedLen: pTy.len,
          isParam: true,
          paramSourceName: p.name,
          elemsVarOverride: p.name,
        });
        if (oldName !== null) {
          oldRootElems.set(storage.root, oldName);
        }
        rootScope.set(p.name, {
          virName: p.name,
          sourceName: p.name,
          ty: pTy,
          mutable,
          rootTree: ROOT_TREE_NONE,
          arrayRoot: storage.root,
        });
        paramEntries.push({ name: p.name, ty: pTy, mutable, oldName, span: p.span });
      } else if (virTypeContainsView(pTy)) {
        throw new FvLowerError(
          "FV_UNSUPPORTED_CONSTRUCT",
          `Phase 1 形参 \`${p.name}\` 暂不支持在元组/可空容器内直接传入切片视图（仅支持顶层 []T / mut []T 形参）`,
          p.span,
        );
      } else {
        rootScope.set(p.name, { virName: p.name, sourceName: p.name, ty: pTy, mutable, rootTree: ROOT_TREE_NONE });
        paramEntries.push({ name: p.name, ty: pTy, mutable, oldName, span: p.span });
      }
    }

    const bodyOut: VirStmt[] = [];

    // 0. 初始化视图形参描述符 s := mk_ViewSlice(0, lenVar) 并在可变切片入口快照 old$elems
    const isizeTy = isizeType(ctx);
    for (const sp of sliceParamInits) {
      const initView = makeViewSliceExpr(
        { kind: "int_lit", value: 0n, ty: isizeTy },
        { kind: "var", name: sp.storage.lenVar, ty: isizeTy },
        sp.ty,
        sp.storage.root,
        ctx,
      );
      bodyOut.push({
        kind: "decl",
        name: sp.paramName,
        ty: sp.ty,
        init: initView,
        span: sp.span,
        sourceName: sp.paramName,
      });
      if (sp.snapElems) {
        const oldElemsName = `$old_elems_${sp.paramName}`;
        const arrTy: VirType = { kind: "array_storage", elem: sp.storage.elem };
        bodyOut.push({
          kind: "decl",
          name: oldElemsName,
          ty: arrTy,
          init: { kind: "var", name: sp.storage.elemsVar, ty: arrTy },
          span: sp.span,
        });
        oldRootElems.set(sp.storage.root, oldElemsName);
      }
    }

    // 1. 入口快照 mut 参数 old$p（含 mut self）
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

    // 2. 入口 struct_invariant 假设（仅 pub fn 在 contracts/full 档自动注入；私有方法绝不假设，封堵 x13！）
    if (entry.isPubInvariantBoundary && level !== "panic_free") {
      for (const p of paramEntries) {
        emitStructInvariantsForValue(
          { kind: "var", name: p.name, ty: p.ty },
          p.ty,
          p.span,
          `pub fn 入口参数不变式假设 (${entry.displayName}.${p.name})`,
          "assume",
          true,
          bodyOut,
          ctx,
        );
      }
    }

    // 3. 降级并按声明序检查入口 requires 良构性 spec_wf 后再 assume(wf(R_k) ∧ R_k)（根治 D479）
    const loweredRequires: VirContractItem[] = [];
    for (let i = 0; i < rawRequires.length; i += 1) {
      const req = rawRequires[i]!;
      const lowered = lowerSpecExprWithSubst(
        req.expr,
        null,
        null,
        false,
        null,
        ctx,
        "runtime_contract",
        null,
        null,
        null,
        bodyOut,
      );
      if (lowered.wf !== null) {
        bodyOut.push({
          kind: "assert",
          goal: makeGoal(ctx, "spec_wf", req.span, `入口前置良构性 spec_wf: requires #${i + 1}`, lowered.wf, true),
        });
      }
      loweredRequires.push({ expr: lowered.expr, span: req.span, label: `requires #${i + 1}` });
      bodyOut.push({ kind: "assume", expr: lowered.expr, span: req.span });
    }

    // 4. 函数 decreases 入口快照与 full 档 spec_wf / 非负检查（Class II math_erased + math_int 快照）
    let loweredDecreases: VirContractItem[] | null = null;
    if (rawDecreases !== null) {
      const decItems: VirContractItem[] = [];
      for (let i = 0; i < rawDecreases.length; i += 1) {
        const dRaw = rawDecreases[i]!;
        const lowered = lowerSpecExprWithSubst(
          dRaw,
          null,
          null,
          false,
          null,
          ctx,
          "math_erased",
          null,
          null,
          null,
          bodyOut,
        );
        const dTy = virExprTy(lowered.expr);
        if (!isVirIntType(dTy) && dTy.kind !== "math_int") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "函数 decreases 度量必须为整数类型", dRaw.span);
        }
        let entryTy: VirType = dTy;
        if (isMathExpr(lowered.expr)) {
          const wRes = inferMathBitWidth(lowered.expr);
          if (!wRes.ok) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", wRes.reason, dRaw.span);
          }
          entryTy = { kind: "math_int", bvBits: wRes.bits };
        }
        if (level === "full" && lowered.wf !== null) {
          bodyOut.push({
            kind: "assert",
            goal: makeGoal(ctx, "spec_wf", dRaw.span, `函数入口停机度量良构性 spec_wf #${i + 1}`, lowered.wf, true),
          });
        }
        const entryVar = `$fn_dec0_${i}`;
        fnDecEntryVars.push({ name: entryVar, ty: entryTy });
        bodyOut.push({ kind: "decl", name: entryVar, ty: entryTy, init: lowered.expr, span: dRaw.span });
        if (level === "full") {
          const nonneg: VirExpr = {
            kind: "binary",
            op: "<=",
            left: { kind: "math_int", value: 0n },
            right: { kind: "var", name: entryVar, ty: entryTy },
            ty: { kind: "bool" },
            mathOnly: true,
          };
          bodyOut.push({
            kind: "assert",
            goal: makeGoal(ctx, "decreases_nonneg", dRaw.span, `函数入口停机度量非负 #${i + 1}`, nonneg),
          });
        }
        decItems.push({ expr: lowered.expr, span: dRaw.span, label: `decreases #${i + 1}` });
      }
      loweredDecreases = decItems;
    }

    // 5. 预先降级 ensures 校验规约合法性（按函数签名层形参表解析）
    const loweredEnsures: VirContractItem[] = [];
    const sigParamSubst = buildSignatureParamSubst(ctx);
    const paramRootList = [...roots.values()].filter((r) => r.isParam === true);
    let addedProtoRoot = false;
    if (retTy.kind !== "unit" && virTypeContainsView(retTy) && paramRootList.length > 0) {
      viewVarRoots.set("$result_proto", buildRootTreeForSingleRoot(retTy, paramRootList[0]!.root));
      addedProtoRoot = true;
    }
    try {
      for (let i = 0; i < rawEnsures.length; i += 1) {
        const ens = rawEnsures[i]!;
        const lowered = lowerSpecExprWithSubst(
          ens.expr,
          sigParamSubst,
          null,
          true,
          retTy.kind === "unit" ? null : "$result_proto",
          ctx,
          "runtime_contract",
        );
        loweredEnsures.push({ expr: lowered.expr, span: ens.span, label: `ensures #${i + 1}` });
      }
    } finally {
      if (addedProtoRoot) viewVarRoots.delete("$result_proto");
    }

    // 6. 降级函数体与自然落尾出口检验
    const tailVal = lowerBlock(implFn.body, bodyOut, ctx);
    if (tailVal !== null && retTy.kind !== "unit") {
      const typedTail = coerceExprToType(tailVal, retTy, implFn.body.span, ctx);
      emitFnExitChecks(typedTail, implFn.body.span, bodyOut, ctx);
      bodyOut.push({ kind: "return", value: typedTail, span: implFn.body.span });
    } else if (retTy.kind === "unit") {
      emitFnExitChecks(null, implFn.body.span, bodyOut, ctx);
      bodyOut.push({ kind: "return", value: null, span: implFn.body.span });
    }

    const vir: VirFn = {
      fnKey,
      moduleKey: entry.moduleKey,
      name: entry.displayName,
      span,
      level,
      targetBits: analysis.targetBits,
      params: paramEntries,
      retTy,
      requires: loweredRequires,
      ensures: loweredEnsures,
      decreases: loweredDecreases,
      body: bodyOut,
      tcbEntries: ctx.tcbEntries,
      inlineRecords: ctx.inlineRecords,
      adtDefs: topoSortAdtDefs(adtState.defs),
      usesBitwise: ctx.usesBitwise,
      sourceNames,
      roots: [...roots.values()],
      viewVarRoots,
      opaqueParams: [...adtState.usedOpaqueParams].sort(),
      ufDecls: [...ctx.ufDecls.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };

    return {
      fnKey,
      moduleKey: entry.moduleKey,
      name: entry.displayName,
      span,
      level,
      outcome: { kind: "vir", vir },
    };
  } catch (err) {
    if (err instanceof FvLowerError) {
      return {
        fnKey,
        moduleKey: entry.moduleKey,
        name: entry.displayName,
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
// 程序级分析与向后兼容批量降级入口
// ============================================================================

export function analyzeProgramForVerify(input: LowerProgramInput): AnalyzedProgramForVerify {
  const ptrBytes: 4 | 8 = input.targetBits === 32 ? 4 : 8;
  const typeIndex = buildProgramTypeIndex(input.coreFiles, input.blueprintFiles, input.providerTable, ptrBytes);
  const constIndex = buildConstIntIndex(input.coreFiles, undefined, undefined, [], {
    providerTable: typeIndex.providerTable,
    targetPtrBytes: ptrBytes,
  });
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

  const callPlan = buildModuleCallGraphPlan({
    coreFiles: input.coreFiles,
    blueprintFiles: input.blueprintFiles,
    entryBlueprintFiles: input.entryBlueprintFiles,
    typeIndex,
    ...(input.levelOverride !== undefined ? { levelOverride: input.levelOverride } : {}),
    verifyAll: input.verifyAll,
    ...(input.filterFn !== undefined ? { filterFn: input.filterFn } : {}),
  });

  return {
    targetBits: input.targetBits,
    ptrBytes,
    constIndex,
    evalConstBigInt,
    staticKeys,
    constKeys,
    typeIndex,
    callPlan,
  };
}

/** 向后兼容单测入口：一次性分析并按拓扑序降级全部目标函数 */
export function lowerProgramToVir(input: LowerProgramInput): LowerProgramResult {
  const analysis = analyzeProgramForVerify(input);
  const outcomes = new Map<string, CalleeVerifyOutcome>();
  const items: LoweredFnItem[] = [];
  for (const t of analysis.callPlan.orderedTargets) {
    const item = lowerPlannedTarget(t, analysis, outcomes);
    items.push(item);
    outcomes.set(item.fnKey, {
      status: item.outcome.kind === "trusted" ? "trusted" : item.outcome.kind === "error" ? "unsupported" : "verified",
      level: item.level,
    });
  }
  return { items, topErrors: analysis.callPlan.topErrors };
}
