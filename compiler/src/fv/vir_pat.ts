// ============================================================================
// fv/vir_pat —— 模式匹配、解构、is 绑定传递、guard is、match 与 ?? 空合并（FVM-3a）
//
// 仅依赖 core/ast.ts、frontend/span.ts、sema/type_names.ts、fv/{vir,adt,vir_ctx}.ts，
// 零循环依赖与零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import {
  type BinaryExpr,
  type Expr,
  type GuardStmt,
  type IfExpr,
  type IsTestExpr,
  type MatchExpr,
  type Pattern,
  type PatternVariant,
  type ValStmt,
} from "../core/ast.ts";
import type { SourceSpan } from "../frontend/span.ts";
import { variantPathOf } from "../sema/type_names.ts";
import {
  FvLowerError,
  defaultDummyExpr,
  enumVariantAdtIds,
  isVirIntType,
  lowerTypeToVir,
  optionAdtIds,
  parseJennyCharLiteral,
  parseJennyIntLiteral,
  structAdtIds,
  tupleAdtIds,
  virTypeContainsView,
} from "./adt.ts";
import {
  type FnLowerCtx,
  ROOT_TREE_NONE,
  coerceExprToType,
  declareLocal,
  effectiveSelfType,
  exprResultType,
  freshTmp,
  getExprRoot,
  isInSpec,
  makeImpliesVir,
  pushSpecWfCond,
  setExprRoot,
  withSpecWfScope,
} from "./vir_ctx.ts";
import {
  type ViewRootTree,
  type VirEnumType,
  type VirExpr,
  type VirStmt,
  type VirStructType,
  type VirType,
  virExprTy,
} from "./vir.ts";
import {
  allocRootStorage,
  unifyViewRootTrees,
} from "./views.ts";

// ============================================================================
// 模式分解：生成纯布尔匹配条件 + 绑定表（name -> 提取表达式）
// ============================================================================

export interface PatternMatchPlan {
  readonly cond: VirExpr;
  readonly bindings: readonly {
    readonly name: string;
    readonly expr: VirExpr;
    readonly ty: VirType;
    readonly rootTree: ViewRootTree;
  }[];
}

function andExpr(a: VirExpr, b: VirExpr): VirExpr {
  if (a.kind === "bool_lit" && a.value) return b;
  if (b.kind === "bool_lit" && b.value) return a;
  return { kind: "binary", op: "&&", left: a, right: b, ty: { kind: "bool" } };
}

function resolveEnumVariantFromPattern(
  pat: PatternVariant,
  enumTy: VirEnumType,
): { readonly variantIdx: number; readonly variantName: string } {
  const vp = variantPathOf(pat.type);
  const vName = vp.member;
  const idx = enumTy.variants.findIndex((v) => v.name === vName);
  if (idx < 0) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      `枚举 \`${enumTy.displayName ?? enumTy.id}\` 不存在变体 \`${vName}\``,
      pat.span,
    );
  }
  return { variantIdx: idx, variantName: vName };
}

/** 设计卡 FC-8：全 8 种 Pattern 穷尽分派（透传 ViewRootTree 支持元组与 T? 解构视图） */
export function buildPatternPlan(
  scrut: VirExpr,
  scrutTy: VirType,
  pat: Pattern,
  ctx: FnLowerCtx,
  scrutRootTree: ViewRootTree = ROOT_TREE_NONE,
): PatternMatchPlan {
  switch (pat.kind) {
    case "PatternWildcard":
      return { cond: { kind: "bool_lit", value: true }, bindings: [] };

    case "PatternBinding":
      return {
        cond: { kind: "bool_lit", value: true },
        bindings: [{ name: pat.name, expr: setExprRoot(ctx, scrut, scrutRootTree), ty: scrutTy, rootTree: scrutRootTree }],
      };

    case "PatternLiteral": {
      if (pat.litKind === "null") {
        if (scrutTy.kind !== "option") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "`null` 模式仅支持可空类型 T?", pat.span);
        }
        const ids = optionAdtIds(scrutTy.inner);
        return {
          cond: { kind: "adt_is", adtId: ids.adtId, ctorName: ids.noneCtor, target: scrut },
          bindings: [],
        };
      }
      if (pat.litKind === "bool") {
        return {
          cond: {
            kind: "binary",
            op: "==",
            left: scrut,
            right: { kind: "bool_lit", value: pat.value === "true" },
            ty: { kind: "bool" },
          },
          bindings: [],
        };
      }
      if (pat.litKind === "int") {
        if (!isVirIntType(scrutTy)) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "整型字面量模式要求被匹配值为支持整数类型", pat.span);
        }
        const v = parseJennyIntLiteral(pat.value);
        if (v === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法解析模式整型字面量 \`${pat.value}\``, pat.span);
        }
        return {
          cond: {
            kind: "binary",
            op: "==",
            left: scrut,
            right: { kind: "int_lit", value: v, ty: scrutTy },
            ty: { kind: "bool" },
          },
          bindings: [],
        };
      }
      if (pat.litKind === "char") {
        if (scrutTy.kind !== "char") {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "字符字面量模式要求被匹配值为 char", pat.span);
        }
        const cp = parseJennyCharLiteral(pat.value);
        if (cp === null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `无法解析模式字符字面量 \`${pat.value}\``, pat.span);
        }
        return {
          cond: {
            kind: "binary",
            op: "==",
            left: scrut,
            right: { kind: "char_lit", value: cp },
            ty: { kind: "bool" },
          },
          bindings: [],
        };
      }
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-3a 暂不支持 \`${pat.litKind}\` 字面量模式`,
        pat.span,
      );
    }

    case "PatternSome": {
      if (scrutTy.kind !== "option") {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "`some(...)` 模式仅支持可空类型 T?", pat.span);
      }
      const ids = optionAdtIds(scrutTy.inner);
      const isSome: VirExpr = {
        kind: "adt_is",
        adtId: ids.adtId,
        ctorName: ids.someCtor,
        target: scrut,
      };
      const innerRoot: ViewRootTree = scrutRootTree.kind === "option" ? scrutRootTree.inner : ROOT_TREE_NONE;
      const innerExpr: VirExpr = setExprRoot(
        ctx,
        {
          kind: "adt_field",
          adtId: ids.adtId,
          selectorName: ids.valSel,
          target: scrut,
          ty: scrutTy.inner,
        },
        innerRoot,
      );
      const innerPlan = buildPatternPlan(innerExpr, scrutTy.inner, pat.inner, ctx, innerRoot);
      return {
        cond: andExpr(isSome, innerPlan.cond),
        bindings: innerPlan.bindings,
      };
    }

    case "PatternTuple": {
      if (scrutTy.kind !== "tuple" || scrutTy.items.length !== pat.items.length) {
        throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "元组模式与被匹配值元组维度不匹配", pat.span);
      }
      const ids = tupleAdtIds(scrutTy.items);
      let cond: VirExpr = { kind: "bool_lit", value: true };
      const bindings: {
        readonly name: string;
        readonly expr: VirExpr;
        readonly ty: VirType;
        readonly rootTree: ViewRootTree;
      }[] = [];
      for (let i = 0; i < pat.items.length; i += 1) {
        const elemTy = scrutTy.items[i]!;
        const elemRoot: ViewRootTree =
          scrutRootTree.kind === "tuple" ? (scrutRootTree.items[i] ?? ROOT_TREE_NONE) : ROOT_TREE_NONE;
        const elemExpr: VirExpr = setExprRoot(
          ctx,
          {
            kind: "adt_field",
            adtId: ids.adtId,
            selectorName: ids.selName(i),
            target: scrut,
            ty: elemTy,
          },
          elemRoot,
        );
        const sub = buildPatternPlan(elemExpr, elemTy, pat.items[i]!, ctx, elemRoot);
        cond = andExpr(cond, sub.cond);
        bindings.push(...sub.bindings);
      }
      return { cond, bindings };
    }

    case "PatternVariant": {
      // 1. 结构体记录解构模式：S { x, y: p }
      if (scrutTy.kind === "struct") {
        const sTy: VirStructType = scrutTy;
        const ids = structAdtIds(sTy.id);
        if (pat.tuple !== null) {
          throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "结构体模式不支持元组位置解构", pat.span);
        }
        let cond: VirExpr = { kind: "bool_lit", value: true };
        const bindings: {
          readonly name: string;
          readonly expr: VirExpr;
          readonly ty: VirType;
          readonly rootTree: ViewRootTree;
        }[] = [];
        for (const fp of pat.record ?? []) {
          const fld = sTy.fields.find((f) => f.name === fp.name);
          if (fld === undefined) {
            throw new FvLowerError(
              "FV_UNSUPPORTED_CONSTRUCT",
              `结构体 \`${sTy.displayName ?? sTy.id}\` 不存在字段 \`${fp.name}\``,
              fp.span,
            );
          }
          const fldExpr: VirExpr = {
            kind: "adt_field",
            adtId: sTy.id,
            selectorName: ids.fieldSel(fld.name),
            target: scrut,
            ty: fld.ty,
          };
          if (fp.pattern === null) {
            bindings.push({ name: fp.name, expr: fldExpr, ty: fld.ty, rootTree: ROOT_TREE_NONE });
          } else {
            const sub = buildPatternPlan(fldExpr, fld.ty, fp.pattern, ctx, ROOT_TREE_NONE);
            cond = andExpr(cond, sub.cond);
            bindings.push(...sub.bindings);
          }
        }
        return { cond, bindings };
      }

      // 2. 枚举变体模式（单元 / 元组 / 记录）
      if (scrutTy.kind === "enum") {
        const eTy: VirEnumType = scrutTy;
        const { variantIdx, variantName } = resolveEnumVariantFromPattern(pat, eTy);
        const variant = eTy.variants[variantIdx]!;
        const vids = enumVariantAdtIds(eTy.id, variantName);
        let cond: VirExpr = {
          kind: "adt_is",
          adtId: eTy.id,
          ctorName: vids.ctorName,
          target: scrut,
        };
        const bindings: {
          readonly name: string;
          readonly expr: VirExpr;
          readonly ty: VirType;
          readonly rootTree: ViewRootTree;
        }[] = [];

        if (pat.tuple !== null) {
          if (pat.tuple.length !== variant.payload.length) {
            throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", `枚举变体 \`${variantName}\` 载荷数量不匹配`, pat.span);
          }
          for (let i = 0; i < pat.tuple.length; i += 1) {
            const pTy = variant.payload[i]!;
            const pExpr: VirExpr = {
              kind: "adt_field",
              adtId: eTy.id,
              selectorName: vids.payloadSel(i),
              target: scrut,
              ty: pTy,
            };
            const sub = buildPatternPlan(pExpr, pTy, pat.tuple[i]!, ctx, ROOT_TREE_NONE);
            cond = andExpr(cond, sub.cond);
            bindings.push(...sub.bindings);
          }
        } else if (pat.record !== null) {
          const fNames = variant.fieldNames ?? [];
          for (const fp of pat.record) {
            const fIdx = fNames.indexOf(fp.name);
            if (fIdx < 0) {
              throw new FvLowerError(
                "FV_UNSUPPORTED_CONSTRUCT",
                `枚举记录变体 \`${variantName}\` 不存在字段 \`${fp.name}\``,
                fp.span,
              );
            }
            const pTy = variant.payload[fIdx]!;
            const pExpr: VirExpr = {
              kind: "adt_field",
              adtId: eTy.id,
              selectorName: vids.payloadSel(fp.name),
              target: scrut,
              ty: pTy,
            };
            if (fp.pattern === null) {
              bindings.push({ name: fp.name, expr: pExpr, ty: pTy, rootTree: ROOT_TREE_NONE });
            } else {
              const sub = buildPatternPlan(pExpr, pTy, fp.pattern, ctx, ROOT_TREE_NONE);
              cond = andExpr(cond, sub.cond);
              bindings.push(...sub.bindings);
            }
          }
        }
        return { cond, bindings };
      }

      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `模式 \`PatternVariant\` 仅支持纯值 struct / enum（收到 ${scrutTy.kind}）`,
        pat.span,
      );
    }

    case "PatternOk":
    case "PatternErr":
      throw new FvLowerError(
        "FV_UNSUPPORTED_CONSTRUCT",
        `FVM-3a 暂不支持结果通道模式 \`${pat.kind}\``,
        pat.span,
      );
  }
}

export function emitPatternBindings(
  plan: PatternMatchPlan,
  span: SourceSpan,
  out: VirStmt[],
  ctx: FnLowerCtx,
): void {
  for (const b of plan.bindings) {
    const loc = declareLocal(ctx, b.name, b.ty, false, b.rootTree);
    out.push({
      kind: "decl",
      name: loc.virName,
      ty: b.ty,
      init: b.expr,
      span,
      sourceName: loc.sourceName,
    });
  }
}

// ============================================================================
// ValStmt 解构（val (a, b) = p / val S { x, y } = s / val arr: [N]T = ...）
// ============================================================================

export function lowerValStmtPat(st: ValStmt, out: VirStmt[], ctx: FnLowerCtx): void {
  const val = ctx.ops.lowerExpr(st.value, out, ctx);
  const valTy =
    st.typeAnn !== null
      ? lowerTypeToVir(st.typeAnn, ctx.adtState, st.span, effectiveSelfType(ctx))
      : virExprTy(val);
  const typedVal = coerceExprToType(val, valTy, st.span, ctx);
  const valRoot = getExprRoot(ctx, typedVal);

  if (st.pattern.kind === "PatternWildcard") return;
  if (st.pattern.kind === "PatternBinding") {
    if (valTy.kind === "array") {
      // 定长数组值语义局部绑定：分配独立 RootId，值拷贝天然隔离别名
      const baseLoc = declareLocal(ctx, st.pattern.name, valTy, false, ROOT_TREE_NONE);
      const storage = allocRootStorage(ctx, st.pattern.name, valTy.elem, {
        fixedLen: valTy.len,
        elemsVarOverride: baseLoc.virName,
      });
      ctx.scopes[ctx.scopes.length - 1]!.set(st.pattern.name, { ...baseLoc, arrayRoot: storage.root });
      out.push({
        kind: "decl",
        name: baseLoc.virName,
        ty: valTy,
        init: typedVal,
        span: st.span,
        sourceName: baseLoc.sourceName,
      });
      return;
    }
    const loc = declareLocal(ctx, st.pattern.name, valTy, false, valRoot);
    out.push({
      kind: "decl",
      name: loc.virName,
      ty: valTy,
      init: typedVal,
      span: st.span,
      sourceName: loc.sourceName,
    });
    return;
  }
  const tmp = freshTmp(ctx, "destr");
  out.push({ kind: "decl", name: tmp, ty: valTy, init: typedVal, span: st.span });
  if (valRoot.kind !== "none") {
    ctx.viewVarRoots.set(tmp, valRoot);
  }
  const plan = buildPatternPlan({ kind: "var", name: tmp, ty: valTy }, valTy, st.pattern, ctx, valRoot);
  emitPatternBindings(plan, st.span, out, ctx);
}

// ============================================================================
// 独立 IsTestExpr（x is Pat）
// ============================================================================

export function lowerStandaloneIsTest(e: IsTestExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const targetVal = ctx.ops.lowerExpr(e.target, out, ctx);
  const targetTy = virExprTy(targetVal);
  const targetRoot = getExprRoot(ctx, targetVal);
  if (isInSpec(ctx)) {
    return buildPatternPlan(targetVal, targetTy, e.pattern, ctx, targetRoot).cond;
  }
  const tmp = freshTmp(ctx, "is_scrut");
  out.push({ kind: "decl", name: tmp, ty: targetTy, init: targetVal, span: e.span });
  return buildPatternPlan({ kind: "var", name: tmp, ty: targetTy }, targetTy, e.pattern, ctx, targetRoot).cond;
}

// ============================================================================
// 条件链展开：`if e is Pat(v) && rhs { ... }` 与 `guard e is Pat(v) && rhs else { ... }`
// ============================================================================

function flattenAndConjuncts(e: Expr, acc: Expr[]): void {
  if (e.kind === "BinaryExpr" && e.op === "&&" && e.inst?.opCall === undefined) {
    flattenAndConjuncts(e.left, acc);
    flattenAndConjuncts(e.right, acc);
    return;
  }
  acc.push(e);
}

export function hasIsTestInAndChain(e: Expr): boolean {
  const parts: Expr[] = [];
  flattenAndConjuncts(e, parts);
  return parts.some((p) => p.kind === "IsTestExpr");
}

/** 降低含 `is` 绑定传递的 `if` 语句或值表达式（零 else 块复制，线性 CFG） */
export function lowerIfWithIsBindings(
  e: IfExpr,
  targetVar: string | null,
  targetTy: VirType | null,
  out: VirStmt[],
  ctx: FnLowerCtx,
  collectedRoots?: ViewRootTree[],
): void {
  const parts: Expr[] = [];
  flattenAndConjuncts(e.cond, parts);

  const hasElse = e.elseBranch !== null;
  const okFlag = hasElse ? freshTmp(ctx, "if_ok") : null;
  if (okFlag !== null) {
    out.push({ kind: "decl", name: okFlag, ty: { kind: "bool" }, init: { kind: "bool_lit", value: false }, span: e.span });
  }

  const lowerChainStep = (idx: number, curOut: VirStmt[]): void => {
    if (idx >= parts.length) {
      if (okFlag !== null) {
        curOut.push({ kind: "assign", target: okFlag, value: { kind: "bool_lit", value: true }, span: e.span });
      }
      const thenVal = ctx.ops.lowerBlock(e.then, curOut, ctx);
      if (targetVar !== null && targetTy !== null && thenVal !== null) {
        const coerced = coerceExprToType(thenVal, targetTy, e.span, ctx);
        if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
        curOut.push({
          kind: "assign",
          target: targetVar,
          value: coerced,
          span: e.span,
        });
      }
      return;
    }

    const part = parts[idx]!;
    if (part.kind === "IsTestExpr") {
      const targetVal = ctx.ops.lowerExpr(part.target, curOut, ctx);
      const targetTyV = virExprTy(targetVal);
      const targetRoot = getExprRoot(ctx, targetVal);
      const scrutVar = freshTmp(ctx, "is_s");
      curOut.push({ kind: "decl", name: scrutVar, ty: targetTyV, init: targetVal, span: part.span });
      const plan = buildPatternPlan({ kind: "var", name: scrutVar, ty: targetTyV }, targetTyV, part.pattern, ctx, targetRoot);

      const innerThen: VirStmt[] = [];
      ctx.scopes.push(new Map());
      try {
        emitPatternBindings(plan, part.span, innerThen, ctx);
        lowerChainStep(idx + 1, innerThen);
      } finally {
        ctx.scopes.pop();
      }
      curOut.push({ kind: "if", cond: plan.cond, thenStmts: innerThen, elseStmts: [], span: part.span });
      return;
    }

    const condVal = ctx.ops.lowerExpr(part, curOut, ctx);
    const innerThen: VirStmt[] = [];
    lowerChainStep(idx + 1, innerThen);
    curOut.push({ kind: "if", cond: condVal, thenStmts: innerThen, elseStmts: [], span: part.span });
  };

  lowerChainStep(0, out);

  if (hasElse && okFlag !== null && e.elseBranch !== null) {
    const elseStmts: VirStmt[] = [];
    if (e.elseBranch.kind === "Block") {
      const elseVal = ctx.ops.lowerBlock(e.elseBranch, elseStmts, ctx);
      if (targetVar !== null && targetTy !== null && elseVal !== null) {
        const coerced = coerceExprToType(elseVal, targetTy, e.span, ctx);
        if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
        elseStmts.push({
          kind: "assign",
          target: targetVar,
          value: coerced,
          span: e.span,
        });
      }
    } else if (targetVar !== null && targetTy !== null) {
      if (hasIsTestInAndChain(e.elseBranch.cond)) {
        lowerIfWithIsBindings(e.elseBranch, targetVar, targetTy, elseStmts, ctx, collectedRoots);
      } else {
        const subCond = ctx.ops.lowerExpr(e.elseBranch.cond, elseStmts, ctx);
        const subThen: VirStmt[] = [];
        const subThenVal = ctx.ops.lowerBlock(e.elseBranch.then, subThen, ctx);
        if (subThenVal !== null) {
          const coerced = coerceExprToType(subThenVal, targetTy, e.elseBranch.span, ctx);
          if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
          subThen.push({
            kind: "assign",
            target: targetVar,
            value: coerced,
            span: e.elseBranch.span,
          });
        }
        const subElse: VirStmt[] = [];
        if (e.elseBranch.elseBranch !== null) {
          if (e.elseBranch.elseBranch.kind === "Block") {
            const v = ctx.ops.lowerBlock(e.elseBranch.elseBranch, subElse, ctx);
            if (v !== null) {
              const coerced = coerceExprToType(v, targetTy, e.elseBranch.span, ctx);
              if (collectedRoots !== undefined) collectedRoots.push(getExprRoot(ctx, coerced));
              subElse.push({
                kind: "assign",
                target: targetVar,
                value: coerced,
                span: e.elseBranch.span,
              });
            }
          } else {
            lowerIfWithIsBindings(e.elseBranch.elseBranch, targetVar, targetTy, subElse, ctx, collectedRoots);
          }
        }
        elseStmts.push({ kind: "if", cond: subCond, thenStmts: subThen, elseStmts: subElse, span: e.elseBranch.span });
      }
    } else {
      lowerIfWithIsBindings(e.elseBranch, null, null, elseStmts, ctx);
    }

    out.push({
      kind: "if",
      cond: { kind: "unary", op: "!", operand: { kind: "var", name: okFlag, ty: { kind: "bool" } }, ty: { kind: "bool" } },
      thenStmts: elseStmts,
      elseStmts: [],
      span: e.span,
    });
  }
}

/** 降低 `guard cond else { diverge }`（支持 `guard x is Pat(v) && ... else { ... }` 并向外层块暴露绑定） */
export function lowerGuardStmtPat(st: GuardStmt, out: VirStmt[], ctx: FnLowerCtx): void {
  const parts: Expr[] = [];
  flattenAndConjuncts(st.cond, parts);

  for (const part of parts) {
    if (part.kind === "IsTestExpr") {
      const targetVal = ctx.ops.lowerExpr(part.target, out, ctx);
      const targetTy = virExprTy(targetVal);
      const targetRoot = getExprRoot(ctx, targetVal);
      const scrutVar = freshTmp(ctx, "guard_s");
      out.push({ kind: "decl", name: scrutVar, ty: targetTy, init: targetVal, span: part.span });
      const plan = buildPatternPlan({ kind: "var", name: scrutVar, ty: targetTy }, targetTy, part.pattern, ctx, targetRoot);

      const elseStmts: VirStmt[] = [];
      ctx.ops.lowerBlock(st.elseBlock, elseStmts, ctx);
      out.push({
        kind: "if",
        cond: { kind: "unary", op: "!", operand: plan.cond, ty: { kind: "bool" } },
        thenStmts: elseStmts,
        elseStmts: [],
        span: st.span,
      });
      // elseBlock 静态发散，到达此处必满足 plan.cond，绑定暴露给外层块
      emitPatternBindings(plan, part.span, out, ctx);
    } else {
      const cond = ctx.ops.lowerExpr(part, out, ctx);
      const elseStmts: VirStmt[] = [];
      ctx.ops.lowerBlock(st.elseBlock, elseStmts, ctx);
      out.push({
        kind: "if",
        cond: { kind: "unary", op: "!", operand: cond, ty: { kind: "bool" } },
        thenStmts: elseStmts,
        elseStmts: [],
        span: st.span,
      });
    }
  }
}

// ============================================================================
// MatchExpr（支持常规语句/值位置与规约上下文纯 ite 编码）
// ============================================================================

export function lowerMatchExpr(e: MatchExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  const resTy = exprResultType(e, ctx);

  // 1. 规约上下文（ensures / requires / invariant）：降为纯嵌套 ite 表达式，零语句发射，按臂可达前件守卫回并 wf
  if (isInSpec(ctx)) {
    const scrutVal = ctx.ops.lowerExpr(e.scrutinee, out, ctx);
    const scrutTy = virExprTy(scrutVal);
    const scrutRoot = getExprRoot(ctx, scrutVal);

    const lowerSpecArms = (idx: number, priorFailed: VirExpr): VirExpr => {
      if (idx >= e.arms.length) {
        return defaultDummyExpr(resTy, ctx.adtState.defs);
      }
      const arm = e.arms[idx]!;
      const plan = buildPatternPlan(scrutVal, scrutTy, arm.pattern, ctx, scrutRoot);
      const savedSubst = ctx.substMap;
      const mergedSubst = new Map<string, VirExpr>(savedSubst ?? []);
      // 若不在 substMap 模式下（如循环 invariant），同步把当前局部映射合并到 substMap
      if (savedSubst === null) {
        for (const scope of ctx.scopes) {
          for (const [k, loc] of scope.entries()) {
            mergedSubst.set(k, setExprRoot(ctx, { kind: "var", name: loc.virName, ty: loc.ty }, loc.rootTree));
          }
        }
      }
      for (const b of plan.bindings) {
        mergedSubst.set(b.name, b.expr);
      }

      ctx.substMap = mergedSubst;
      let guardCond: VirExpr = { kind: "bool_lit", value: true };
      let bodyVal: VirExpr;
      let armCond: VirExpr;
      try {
        const matchPrefix = andExpr(priorFailed, plan.cond);
        if (arm.guard !== null) {
          const gScoped = withSpecWfScope(ctx, () => ctx.ops.lowerExpr(arm.guard!, out, ctx));
          guardCond = gScoped.value;
          if (gScoped.wf !== null) {
            pushSpecWfCond(ctx, makeImpliesVir(matchPrefix, gScoped.wf));
          }
        }
        armCond = andExpr(plan.cond, guardCond);
        const armReach = andExpr(priorFailed, armCond);
        const bScoped = withSpecWfScope(ctx, () => {
          if (arm.body.kind === "Block") {
            if (arm.body.stmts.length > 0 || arm.body.tail === null) {
              throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "规约表达式中的 match 分支块仅支持纯尾表达式", arm.body.span);
            }
            return ctx.ops.lowerExpr(arm.body.tail, out, ctx);
          }
          return ctx.ops.lowerExpr(arm.body, out, ctx);
        });
        bodyVal = bScoped.value;
        if (bScoped.wf !== null) {
          pushSpecWfCond(ctx, makeImpliesVir(armReach, bScoped.wf));
        }
      } finally {
        ctx.substMap = savedSubst;
      }

      const typedBody = coerceExprToType(bodyVal, resTy, arm.span, ctx);

      if (idx === e.arms.length - 1 && arm.guard === null) {
        return typedBody;
      }
      const nextPriorFailed = andExpr(priorFailed, { kind: "unary", op: "!", operand: armCond, ty: { kind: "bool" } });
      const elseVal = lowerSpecArms(idx + 1, nextPriorFailed);
      const iteRes: VirExpr = {
        kind: "ite",
        cond: armCond,
        thenExpr: typedBody,
        elseExpr: elseVal,
        ty: resTy,
      };
      if (virTypeContainsView(resTy)) {
        const mergedRoot = unifyViewRootTrees(getExprRoot(ctx, typedBody), getExprRoot(ctx, elseVal), arm.span);
        return setExprRoot(ctx, iteRes, mergedRoot);
      }
      return iteRes;
    };

    return lowerSpecArms(0, { kind: "bool_lit", value: true });
  }

  // 2. 常规函数体：降为结构化 if/else 链（不注入盲目 assume(false)）
  const scrutVal = ctx.ops.lowerExpr(e.scrutinee, out, ctx);
  const scrutTy = virExprTy(scrutVal);
  const scrutRoot = getExprRoot(ctx, scrutVal);
  const scrutVar = freshTmp(ctx, "match_s");
  out.push({ kind: "decl", name: scrutVar, ty: scrutTy, init: scrutVal, span: e.scrutinee.span });
  const scrutRef: VirExpr = { kind: "var", name: scrutVar, ty: scrutTy };

  const resVar = resTy.kind !== "unit" ? freshTmp(ctx, "match_r") : null;
  if (resVar !== null) {
    out.push({ kind: "decl", name: resVar, ty: resTy, init: defaultDummyExpr(resTy, ctx.adtState.defs), span: e.span });
  }
  const armRoots: ViewRootTree[] = [];

  const lowerArmBody = (armBody: Expr | import("../core/ast.ts").Block, armSpan: SourceSpan, armOut: VirStmt[]): void => {
    if (armBody.kind === "Block") {
      const tail = ctx.ops.lowerBlock(armBody, armOut, ctx);
      if (resVar !== null && tail !== null) {
        const coerced = coerceExprToType(tail, resTy, armSpan, ctx);
        armRoots.push(getExprRoot(ctx, coerced));
        armOut.push({ kind: "assign", target: resVar, value: coerced, span: armSpan });
      }
    } else {
      const v = ctx.ops.lowerExpr(armBody, armOut, ctx);
      if (resVar !== null) {
        const coerced = coerceExprToType(v, resTy, armSpan, ctx);
        armRoots.push(getExprRoot(ctx, coerced));
        armOut.push({ kind: "assign", target: resVar, value: coerced, span: armSpan });
      }
    }
  };

  const lowerArms = (idx: number, curOut: VirStmt[]): void => {
    if (idx >= e.arms.length) return;
    const arm = e.arms[idx]!;
    const plan = buildPatternPlan(scrutRef, scrutTy, arm.pattern, ctx, scrutRoot);

    // 末臂且无守卫、模式恒真（通配符/纯绑定）：直接执行，免额外分支
    if (idx === e.arms.length - 1 && arm.guard === null && plan.cond.kind === "bool_lit" && plan.cond.value) {
      ctx.scopes.push(new Map());
      try {
        emitPatternBindings(plan, arm.span, curOut, ctx);
        lowerArmBody(arm.body, arm.span, curOut);
      } finally {
        ctx.scopes.pop();
      }
      return;
    }

    const thenStmts: VirStmt[] = [];
    const elseStmts: VirStmt[] = [];

    if (arm.guard !== null) {
      ctx.scopes.push(new Map());
      try {
        emitPatternBindings(plan, arm.span, thenStmts, ctx);
        const guardVal = ctx.ops.lowerExpr(arm.guard, thenStmts, ctx);
        const guardThen: VirStmt[] = [];
        lowerArmBody(arm.body, arm.span, guardThen);
        const guardElse: VirStmt[] = [];
        // 守卫为假时落入后续臂（注意：先退出本臂作用域再降后续臂）
        ctx.scopes.pop();
        lowerArms(idx + 1, guardElse);
        ctx.scopes.push(new Map());
        thenStmts.push({ kind: "if", cond: guardVal, thenStmts: guardThen, elseStmts: guardElse, span: arm.guard.span });
      } finally {
        ctx.scopes.pop();
      }
      lowerArms(idx + 1, elseStmts);
    } else {
      ctx.scopes.push(new Map());
      try {
        emitPatternBindings(plan, arm.span, thenStmts, ctx);
        lowerArmBody(arm.body, arm.span, thenStmts);
      } finally {
        ctx.scopes.pop();
      }
      lowerArms(idx + 1, elseStmts);
    }

    curOut.push({ kind: "if", cond: plan.cond, thenStmts, elseStmts, span: arm.span });
  };

  lowerArms(0, out);

  if (resVar === null) {
    return { kind: "bool_lit", value: true };
  }
  const resExpr: VirExpr = { kind: "var", name: resVar, ty: resTy };
  if (virTypeContainsView(resTy)) {
    if (armRoots.length === 0) {
      throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "match 视图表达式缺少可静态溯源的返回分支", e.span);
    }
    let unified = armRoots[0]!;
    for (let i = 1; i < armRoots.length; i += 1) {
      unified = unifyViewRootTrees(unified, armRoots[i]!, e.span);
    }
    if (unified.kind !== "none") {
      ctx.viewVarRoots.set(resVar, unified);
      setExprRoot(ctx, resExpr, unified);
    }
  }
  return resExpr;
}

// ============================================================================
// ?? 空合并运算符（短路求值 + MVP-Q7 DivergeExpr 失败关闭）
// ============================================================================

function containsDivergeExpr(e: Expr): boolean {
  switch (e.kind) {
    case "DivergeExpr":
      return true;
    case "UnaryExpr":
      return containsDivergeExpr(e.operand);
    case "BinaryExpr":
      return containsDivergeExpr(e.left) || containsDivergeExpr(e.right);
    case "CastExpr":
    case "FieldExpr":
    case "OptChainExpr":
      return containsDivergeExpr(e.target);
    case "OldExpr":
    case "OwnExpr":
    case "PropagateExpr":
    case "AwaitExpr":
      return containsDivergeExpr(e.inner);
    case "TupleExpr":
    case "ArrayLitExpr":
      return e.items.some(containsDivergeExpr);
    case "CallExpr":
      return containsDivergeExpr(e.callee) || e.args.some((a) => containsDivergeExpr(a.value));
    case "IfExpr":
      return containsDivergeExpr(e.cond);
    default:
      return false;
  }
}

export function lowerNullCoalesce(e: BinaryExpr, out: VirStmt[], ctx: FnLowerCtx): VirExpr {
  if (containsDivergeExpr(e.right)) {
    throw new FvLowerError(
      "FV_UNSUPPORTED_CONSTRUCT",
      "Phase 1 暂不支持 `??` 右操作数内含 return/break/continue 提前控制流（MVP-Q7）",
      e.right.span,
    );
  }

  const lhs = ctx.ops.lowerExpr(e.left, out, ctx);
  const lhsTy = virExprTy(lhs);
  if (lhsTy.kind !== "option") {
    throw new FvLowerError("FV_UNSUPPORTED_CONSTRUCT", "`??` 左操作数必须为可空类型 T?", e.left.span);
  }
  const lhsRoot = getExprRoot(ctx, lhs);
  const someRoot: ViewRootTree = lhsRoot.kind === "option" ? lhsRoot.inner : ROOT_TREE_NONE;
  const ids = optionAdtIds(lhsTy.inner);
  const resTy = exprResultType(e, ctx);

  if (isInSpec(ctx)) {
    const rhsScoped = withSpecWfScope(ctx, () => ctx.ops.lowerExpr(e.right, out, ctx));
    const rhs = coerceExprToType(rhsScoped.value, resTy, e.right.span, ctx);
    if (rhsScoped.wf !== null) {
      const isNone: VirExpr = { kind: "adt_is", adtId: ids.adtId, ctorName: ids.noneCtor, target: lhs };
      pushSpecWfCond(ctx, makeImpliesVir(isNone, rhsScoped.wf));
    }
    const rawSome: VirExpr = setExprRoot(
      ctx,
      { kind: "adt_field", adtId: ids.adtId, selectorName: ids.valSel, target: lhs, ty: lhsTy.inner },
      someRoot,
    );
    const someVal = coerceExprToType(rawSome, resTy, e.span, ctx);
    const res: VirExpr = {
      kind: "ite",
      cond: { kind: "adt_is", adtId: ids.adtId, ctorName: ids.someCtor, target: lhs },
      thenExpr: someVal,
      elseExpr: rhs,
      ty: resTy,
    };
    if (virTypeContainsView(resTy)) {
      const unified = unifyViewRootTrees(getExprRoot(ctx, someVal), getExprRoot(ctx, rhs), e.span);
      return setExprRoot(ctx, res, unified);
    }
    return res;
  }

  const optVar = freshTmp(ctx, "nc_opt");
  out.push({ kind: "decl", name: optVar, ty: lhsTy, init: lhs, span: e.left.span });
  const optRef: VirExpr = { kind: "var", name: optVar, ty: lhsTy };

  const resVar = freshTmp(ctx, "nc_res");
  out.push({ kind: "decl", name: resVar, ty: resTy, init: defaultDummyExpr(resTy, ctx.adtState.defs), span: e.span });

  const rawSomeVal: VirExpr = setExprRoot(
    ctx,
    { kind: "adt_field", adtId: ids.adtId, selectorName: ids.valSel, target: optRef, ty: lhsTy.inner },
    someRoot,
  );
  const coercedSome = coerceExprToType(rawSomeVal, resTy, e.span, ctx);
  const thenStmts: VirStmt[] = [
    {
      kind: "assign",
      target: resVar,
      value: coercedSome,
      span: e.span,
    },
  ];
  const elseStmts: VirStmt[] = [];
  const rhs = ctx.ops.lowerExpr(e.right, elseStmts, ctx);
  const coercedRhs = coerceExprToType(rhs, resTy, e.right.span, ctx);
  elseStmts.push({
    kind: "assign",
    target: resVar,
    value: coercedRhs,
    span: e.right.span,
  });

  out.push({
    kind: "if",
    cond: { kind: "adt_is", adtId: ids.adtId, ctorName: ids.someCtor, target: optRef },
    thenStmts,
    elseStmts,
    span: e.span,
  });
  const resExpr: VirExpr = { kind: "var", name: resVar, ty: resTy };
  if (virTypeContainsView(resTy)) {
    const unified = unifyViewRootTrees(getExprRoot(ctx, coercedSome), getExprRoot(ctx, coercedRhs), e.span);
    if (unified.kind !== "none") {
      ctx.viewVarRoots.set(resVar, unified);
      setExprRoot(ctx, resExpr, unified);
    }
  }
  return resExpr;
}
