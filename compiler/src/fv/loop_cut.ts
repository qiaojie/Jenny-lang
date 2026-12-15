// ============================================================================
// fv/loop_cut —— 四步循环剪切、for 确定性去糖与无环 CFG 构建（FVM-2；设计文档 §4.1）
//
// 核心健全性防线：
//   1. for lo..hi / lo..=hi 入口单次求值 lo_v := lo; hi_v := hi（与 jrt 实测 100% 一致）；
//   2. for lo..=hi 采用独立完成标志 done: bool，步进不发射伪溢出（对齐 x6）；
//   3. for 内 continue 强制先跳步进块再进迭代收尾检验块（封堵 S10 / x12）；
//   4. 递归写入集 Modifies(body) 涵盖赋值、语句级 @trusted havoc 与全部嵌套内层循环并集（封堵 S3）；
//   5. while cond 隐式目标在 Havoc + assume(I) 后、分叉前仅检查一次（MM3）；
//   6. break 绕过 !cond 直接汇入 L_exit（封堵 S5）；while continue 必走收尾检验块（封堵 S4）；
//   7. 输出严格拓扑有序的无环 CFG（VirCfg），供 vcgen.ts 做线性被动化 SSA。
//
// 仅依赖 frontend/span.ts 与 fv/{types,vir}.ts，零模块级可变状态（E37 / E43 第 9 条合规）。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";
import type { GoalKind } from "./types.ts";
import {
  type RootId,
  type VirCfg,
  type VirCfgBlock,
  type VirCfgOp,
  type VirCfgTerm,
  type VirExpr,
  type VirFn,
  type VirGoal,
  type VirIntType,
  type VirLoopMeta,
  type VirRootStorage,
  type VirStmt,
  type VirType,
  buildViewBoundsExpr,
  inferMathBitWidth,
  isMathExpr,
  virExprTy,
} from "./vir.ts";

// ============================================================================
// 可变基本块构造器（局部实例，无模块级状态）
// ============================================================================

interface MutableBlock {
  readonly id: string;
  readonly ops: VirCfgOp[];
  term: VirCfgTerm | null;
}

interface LoopTargets {
  readonly breakTarget: string;
  readonly continueTarget: string;
}

interface InlineRetTarget {
  readonly exitBlock: string;
  readonly retVar: string | null;
  readonly retTy: VirType | null;
}

interface CutCtx {
  readonly fn: VirFn;
  readonly rootMap: ReadonlyMap<RootId, VirRootStorage>;
  readonly blocks: MutableBlock[];
  readonly blockMap: Map<string, MutableBlock>;
  readonly varTypes: Map<string, VirType>;
  blockSeq: number;
  goalSeq: number;
  tmpSeq: number;
  curBlock: MutableBlock;
  readonly loopStack: LoopTargets[];
  readonly inlineRetStack: InlineRetTarget[];
  readonly loops: VirLoopMeta[];
}

function newBlock(ctx: CutCtx, prefix: string): MutableBlock {
  ctx.blockSeq += 1;
  const id = `${prefix}_${ctx.blockSeq}`;
  const b: MutableBlock = { id, ops: [], term: null };
  ctx.blocks.push(b);
  ctx.blockMap.set(id, b);
  return b;
}

function isTerminated(b: MutableBlock): boolean {
  return b.term !== null;
}

function terminate(b: MutableBlock, term: VirCfgTerm): void {
  if (b.term === null) {
    b.term = term;
  }
}

function emitOp(ctx: CutCtx, op: VirCfgOp): void {
  if (!isTerminated(ctx.curBlock)) {
    ctx.curBlock.ops.push(op);
  }
}

function freshTmp(ctx: CutCtx, prefix: string): string {
  ctx.tmpSeq += 1;
  return `$lc_${prefix}_${ctx.tmpSeq}`;
}

function makeLoopGoal(
  ctx: CutCtx,
  kind: GoalKind,
  span: SourceSpan,
  label: string,
  expr: VirExpr,
  assumeAfter = true,
): VirGoal {
  ctx.goalSeq += 1;
  return {
    id: `${ctx.fn.fnKey}#LC${ctx.goalSeq}`,
    kind,
    span,
    label,
    expr,
    assumeAfter,
  };
}

// ============================================================================
// 精确写入集 Modifies(stmts)：包含嵌套内层循环与语句级 @trusted 写入集并集（S3）
// ============================================================================

function collectModifies(
  stmts: readonly VirStmt[],
  outerVars: ReadonlyMap<string, VirType>,
  out: Map<string, VirType>,
  localShadow: Set<string>,
): void {
  for (const st of stmts) {
    switch (st.kind) {
      case "decl": {
        localShadow.add(st.name);
        break;
      }
      case "assign": {
        if (!localShadow.has(st.target)) {
          const ty = outerVars.get(st.target);
          if (ty !== undefined) out.set(st.target, ty);
        }
        break;
      }
      case "havoc": {
        for (const t of st.targets) {
          if (!localShadow.has(t.name)) {
            const ty = outerVars.get(t.name) ?? t.ty;
            out.set(t.name, ty);
          }
        }
        break;
      }
      case "if": {
        collectModifies(st.thenStmts, outerVars, out, new Set(localShadow));
        collectModifies(st.elseStmts, outerVars, out, new Set(localShadow));
        break;
      }
      case "block": {
        collectModifies(st.stmts, outerVars, out, new Set(localShadow));
        break;
      }
      case "inline_scope": {
        collectModifies(st.body, outerVars, out, new Set(localShadow));
        break;
      }
      case "while": {
        // 嵌套内层循环的 condStmts 与 body 写入集全部并入外层写入集（封堵 S3）
        collectModifies(st.condStmts, outerVars, out, new Set(localShadow));
        collectModifies(st.body, outerVars, out, new Set(localShadow));
        break;
      }
      case "for_range": {
        collectModifies(st.loStmts, outerVars, out, new Set(localShadow));
        collectModifies(st.hiStmts, outerVars, out, new Set(localShadow));
        const innerShadow = new Set(localShadow);
        innerShadow.add(st.itemName);
        collectModifies(st.body, outerVars, out, innerShadow);
        break;
      }
      case "assert":
      case "assume":
      case "break":
      case "continue":
      case "return":
        break;
    }
  }
}

function makeLexLt(dCur: readonly VirExpr[], dOld: readonly VirExpr[]): VirExpr {
  if (dCur.length === 0) return { kind: "bool_lit", value: false };
  let acc: VirExpr = { kind: "bool_lit", value: false };
  for (let i = dCur.length - 1; i >= 0; i -= 1) {
    const lt: VirExpr = {
      kind: "binary",
      op: "<",
      left: dCur[i]!,
      right: dOld[i]!,
      ty: { kind: "bool" },
      mathOnly: true,
    };
    if (i === dCur.length - 1) {
      acc = lt;
    } else {
      const eq: VirExpr = {
        kind: "binary",
        op: "==",
        left: dCur[i]!,
        right: dOld[i]!,
        ty: { kind: "bool" },
        mathOnly: true,
      };
      acc = {
        kind: "binary",
        op: "||",
        left: lt,
        right: { kind: "binary", op: "&&", left: eq, right: acc, ty: { kind: "bool" } },
        ty: { kind: "bool" },
      };
    }
  }
  return acc;
}

function makeImplies(a: VirExpr, b: VirExpr): VirExpr {
  return {
    kind: "binary",
    op: "||",
    left: { kind: "unary", op: "!", operand: a, ty: { kind: "bool" } },
    right: b,
    ty: { kind: "bool" },
  };
}

// ============================================================================
// 通用四步循环剪切核心（供 while 与去糖后 for 共用）
// ============================================================================

/** 判断语句列表是否无状态/控制流副作用（仅允许纯 assert，供编译期常量循环界判定使用） */
function isSideEffectFreeStmts(stmts: readonly VirStmt[]): boolean {
  for (const st of stmts) {
    if (st.kind !== "assert") return false;
  }
  return true;
}

/** 判断 VIR 表达式是否完全由编译期字面量与纯算子构成（不含 var / array / uf_call / opaque_dummy） */
function isPureConstVirExpr(e: VirExpr): boolean {
  switch (e.kind) {
    case "int_lit":
    case "math_int":
    case "bool_lit":
    case "char_lit":
      return true;
    case "var":
    case "array_select":
    case "array_store":
    case "array_const":
    case "uf_call":
    case "opaque_dummy":
      return false;
    case "unary":
    case "cast":
    case "int_wrap":
      return isPureConstVirExpr(e.operand);
    case "binary":
      return isPureConstVirExpr(e.left) && isPureConstVirExpr(e.right);
    case "ite":
      return isPureConstVirExpr(e.cond) && isPureConstVirExpr(e.thenExpr) && isPureConstVirExpr(e.elseExpr);
    case "adt_ctor":
    case "bit_op":
      return e.args.every(isPureConstVirExpr);
    case "adt_field":
    case "adt_is":
      return isPureConstVirExpr(e.target);
  }
}

interface CutLoopSpec {
  readonly span: SourceSpan;
  readonly condStmts: readonly VirStmt[];
  readonly cond: VirExpr;
  /** 自动隐含不变式（如 for 区间范围，入口 Base / Havoc assume / Latch 归纳步均自检，闭环 Fm6） */
  readonly implicitInvariants: readonly VirExpr[];
  /** 用户显式 invariant（分别在 Base / Havoc / Latch 发射 spec_wf 与 loop_inv_base / loop_inv_inductive） */
  readonly userInvariants: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[];
  /** 停机度量列表（full 档在 bodyBlock 门控 wf0_i + 0 <= d0_i，latchBlock 检 wf(D_next) + strict，Fm2 删冗余 0 <= D_next） */
  readonly decreases: readonly { readonly expr: VirExpr; readonly wf?: VirExpr | null; readonly span: SourceSpan; readonly label: string }[] | null;
  /** 强制纳入 Havoc 的额外变量（如 for 的循环变量 i 与闭区间完成标志 done） */
  readonly extraModifies: ReadonlyMap<string, VirType>;
  readonly body: readonly VirStmt[];
  /** 可选步进语句（仅 for 循环存在：continue 与 body 末尾均先执行步进，再进收尾检验块，封堵 S10） */
  readonly stepStmts: readonly VirStmt[];
  /** 循环界/条件是否为编译期常量（供 FVM-5 FV_VACUOUS_LOOP_BODY 跳过 0..0 / while false 噪音） */
  readonly isConstBound: boolean;
}

function emitFm6ImplicitChecks(
  spec: CutLoopSpec,
  sortedModKeys: readonly string[],
  modifies: ReadonlyMap<string, VirType>,
  phase: "base" | "inductive",
  ctx: CutCtx,
): void {
  const kind: GoalKind = phase === "base" ? "loop_inv_base" : "loop_inv_inductive";
  const prefix = phase === "base" ? "隐式循环不变式基例 (Fm6)" : "隐式循环不变式归纳步 (Fm6)";
  for (let i = 0; i < spec.implicitInvariants.length; i += 1) {
    emitOp(ctx, {
      kind: "assert",
      goal: makeLoopGoal(ctx, kind, spec.span, `${prefix}: 区间不变式 #${i + 1}`, spec.implicitInvariants[i]!, true),
    });
  }
  for (const name of sortedModKeys) {
    const vTree = ctx.fn.viewVarRoots.get(name);
    if (vTree !== undefined && vTree.kind !== "none") {
      const ty = modifies.get(name)!;
      const bounds = buildViewBoundsExpr({ kind: "var", name, ty }, ty, vTree, ctx.rootMap, ctx.fn.targetBits);
      if (bounds !== null) {
        emitOp(ctx, {
          kind: "assert",
          goal: makeLoopGoal(ctx, kind, spec.span, `${prefix}: 视图边界 (${name})`, bounds, true),
        });
      }
    }
  }
}

function cutLoop(spec: CutLoopSpec, ctx: CutCtx): void {
  if (isTerminated(ctx.curBlock)) return;

  // 1. 计算完整写入集 W = Modifies(condStmts ∪ body ∪ stepStmts) ∪ extraModifies
  const modifies = new Map<string, VirType>(spec.extraModifies);
  const outerSnapshot = new Map<string, VirType>(ctx.varTypes);
  collectModifies(spec.condStmts, outerSnapshot, modifies, new Set());
  collectModifies(spec.body, outerSnapshot, modifies, new Set());
  collectModifies(spec.stepStmts, outerSnapshot, modifies, new Set());
  const sortedModKeys = [...modifies.keys()].sort();

  // 2. Step 1 (Base)：Fm6 隐式不变式自检 + 按序发射用户 invariant 的 spec_wf 与 loop_inv_base
  emitFm6ImplicitChecks(spec, sortedModKeys, modifies, "base", ctx);
  for (let i = 0; i < spec.userInvariants.length; i += 1) {
    const inv = spec.userInvariants[i]!;
    if (inv.wf !== undefined && inv.wf !== null) {
      emitOp(ctx, {
        kind: "assert",
        goal: makeLoopGoal(ctx, "spec_wf", inv.span, `循环不变式基例良构性 spec_wf: ${inv.label}`, inv.wf, true),
      });
    }
    emitOp(ctx, {
      kind: "assert",
      goal: makeLoopGoal(ctx, "loop_inv_base", inv.span, `循环不变式基例: ${inv.label}`, inv.expr, true),
    });
  }

  // 3. Step 2 (Havoc)：对 W 中全部变量赋予新符号值（vcgen/smt_emit 重注入整型值域，封堵 S6）
  for (const name of sortedModKeys) {
    const ty = modifies.get(name)!;
    emitOp(ctx, { kind: "havoc", target: name, ty, span: spec.span });
  }
  // F3 路径局部视图区间不变式重注入：对循环体内被重绑的含视图变量在 Havoc 后立即重注入区间不变式
  for (const name of sortedModKeys) {
    const vTree = ctx.fn.viewVarRoots.get(name);
    if (vTree !== undefined && vTree.kind !== "none") {
      const ty = modifies.get(name)!;
      const bounds = buildViewBoundsExpr({ kind: "var", name, ty }, ty, vTree, ctx.rootMap, ctx.fn.targetBits);
      if (bounds !== null) {
        emitOp(ctx, { kind: "assume", expr: bounds, span: spec.span });
      }
    }
  }
  // 重注入全部隐含不变式
  for (const imp of spec.implicitInvariants) {
    emitOp(ctx, { kind: "assume", expr: imp, span: spec.span });
  }
  // D479 / FB1 #2：Havoc 切面按序先在前序 I_1..I_{k-1} 下检 spec_wf(I_k)，再 assume(I_k)
  for (const inv of spec.userInvariants) {
    if (inv.wf !== undefined && inv.wf !== null) {
      emitOp(ctx, {
        kind: "assert",
        goal: makeLoopGoal(ctx, "spec_wf", inv.span, `循环不变式 Havoc 切面良构性 spec_wf: ${inv.label}`, inv.wf, true),
      });
    }
    emitOp(ctx, { kind: "assume", expr: inv.expr, span: inv.span });
  }

  // Step 2b（F1 + FB1 #2）：在 Step 2 假设注入后、Step 3a condStmts 求值前同步采样 wf0_i 与 d0_i，
  // 防止循环条件内带 mut 副作用调用偷改度量变量；wf0_i 与非负断言均严格留在 bodyBlock 内门控执行
  const checkDecreases = ctx.fn.level === "full" && spec.decreases !== null && spec.decreases.length > 0;
  const decOldVars: {
    readonly name: string;
    readonly ty: VirType;
    readonly wfVar: string | null;
    readonly span: SourceSpan;
    readonly label: string;
  }[] = [];
  if (checkDecreases && spec.decreases !== null) {
    for (let i = 0; i < spec.decreases.length; i += 1) {
      const dec = spec.decreases[i]!;
      let wfVar: string | null = null;
      if (dec.wf !== undefined && dec.wf !== null) {
        wfVar = freshTmp(ctx, `wf0_${i}`);
        ctx.varTypes.set(wfVar, { kind: "bool" });
        emitOp(ctx, { kind: "assign", target: wfVar, ty: { kind: "bool" }, value: dec.wf, span: dec.span });
      }
      let dTy: VirType;
      if (isMathExpr(dec.expr)) {
        const wRes = inferMathBitWidth(dec.expr);
        if (!wRes.ok) {
          throw new Error(`内部错误：${wRes.reason}`);
        }
        dTy = { kind: "math_int", bvBits: wRes.bits };
      } else {
        dTy = virExprTy(dec.expr);
      }
      const dVar = freshTmp(ctx, `d0_${i}`);
      ctx.varTypes.set(dVar, dTy);
      emitOp(ctx, { kind: "assign", target: dVar, ty: dTy, value: dec.expr, span: dec.span });
      decOldVars.push({ name: dVar, ty: dTy, wfVar, span: dec.span, label: dec.label });
    }
  }

  // 4. Step 3a (Cond)：在 Havoc + assume(I) 后、分叉前仅检查一次 cond 的隐式目标（MM3）
  cutStmts(spec.condStmts, ctx);
  if (isTerminated(ctx.curBlock)) return;

  const bodyBlock = newBlock(ctx, "loop_body");
  const exitEdgeBlock = newBlock(ctx, "loop_exit_cond");
  const exitMergeBlock = newBlock(ctx, "loop_exit");

  ctx.loops.push({
    span: spec.span,
    bodyBlockId: bodyBlock.id,
    exitMergeBlockId: exitMergeBlock.id,
    hasUserInvariant: spec.userInvariants.length > 0,
    isConstBound: spec.isConstBound,
  });

  terminate(ctx.curBlock, {
    kind: "branch",
    cond: spec.cond,
    thenTarget: bodyBlock.id,
    elseTarget: exitEdgeBlock.id,
  });

  // 5. Step 3b (Inductive Step)：进入循环体分支（仅在此处门控断言 wf0_i 与 0 <= d0_i）
  ctx.curBlock = bodyBlock;

  if (checkDecreases) {
    for (const d of decOldVars) {
      if (d.wfVar !== null) {
        emitOp(ctx, {
          kind: "assert",
          goal: makeLoopGoal(
            ctx,
            "spec_wf",
            d.span,
            `循环入口停机度量良构性 spec_wf: ${d.label}`,
            { kind: "var", name: d.wfVar, ty: { kind: "bool" } },
            true,
          ),
        });
      }
      const nonneg: VirExpr = {
        kind: "binary",
        op: "<=",
        left: { kind: "math_int", value: 0n },
        right: { kind: "var", name: d.name, ty: d.ty },
        ty: { kind: "bool" },
        mathOnly: true,
      };
      emitOp(ctx, {
        kind: "assert",
        goal: makeLoopGoal(ctx, "decreases_nonneg", d.span, `循环入口停机度量非负: ${d.label}`, nonneg, true),
      });
    }
  }

  // 构造步进块（如有）与收尾检验块
  const latchBlock = newBlock(ctx, "loop_latch");
  const stepBlock = spec.stepStmts.length > 0 ? newBlock(ctx, "loop_step") : latchBlock;

  // 循环体执行：continue 指向 stepBlock（for 先步进再进 latch，封堵 S10；while 直进 latch，封堵 S4）
  // break 绕过 !cond 直接汇入 exitMergeBlock（封堵 S5）
  ctx.loopStack.push({ breakTarget: exitMergeBlock.id, continueTarget: stepBlock.id });
  cutStmts(spec.body, ctx);
  ctx.loopStack.pop();

  if (!isTerminated(ctx.curBlock)) {
    terminate(ctx.curBlock, { kind: "goto", target: stepBlock.id });
  }

  // 步进块（仅 for 循环）
  if (spec.stepStmts.length > 0) {
    ctx.curBlock = stepBlock;
    cutStmts(spec.stepStmts, ctx);
    if (!isTerminated(ctx.curBlock)) {
      terminate(ctx.curBlock, { kind: "goto", target: latchBlock.id });
    }
  }

  // 收尾检验块：Fm6 隐式自检 + 用户不变式 spec_wf/归纳步 + Fm2（删冗余 0 <= D_next，保留 wf(D_next) 与严格递减），然后 halt
  ctx.curBlock = latchBlock;
  emitFm6ImplicitChecks(spec, sortedModKeys, modifies, "inductive", ctx);
  for (const inv of spec.userInvariants) {
    if (inv.wf !== undefined && inv.wf !== null) {
      emitOp(ctx, {
        kind: "assert",
        goal: makeLoopGoal(ctx, "spec_wf", inv.span, `循环不变式归纳步良构性 spec_wf: ${inv.label}`, inv.wf, true),
      });
    }
    emitOp(ctx, {
      kind: "assert",
      goal: makeLoopGoal(ctx, "loop_inv_inductive", inv.span, `循环不变式归纳步: ${inv.label}`, inv.expr, true),
    });
  }
  if (checkDecreases && spec.decreases !== null) {
    const dCurExprs: VirExpr[] = [];
    for (let i = 0; i < spec.decreases.length; i += 1) {
      const dec = spec.decreases[i]!;
      if (dec.wf !== undefined && dec.wf !== null) {
        emitOp(ctx, {
          kind: "assert",
          goal: makeLoopGoal(ctx, "spec_wf", dec.span, `循环收尾停机度量良构性 spec_wf: ${dec.label}`, dec.wf, true),
        });
      }
      dCurExprs.push(dec.expr);
    }
    const dOldExprs: VirExpr[] = decOldVars.map((v) => ({ kind: "var", name: v.name, ty: v.ty }));
    emitOp(ctx, {
      kind: "assert",
      goal: makeLoopGoal(
        ctx,
        "decreases_strict",
        spec.decreases[0]!.span,
        "循环停机度量严格递减",
        makeLexLt(dCurExprs, dOldExprs),
        false,
      ),
    });
  }
  terminate(ctx.curBlock, { kind: "halt" });

  // 6. Step 4 (Exit)：正常退出边经 branch 的 false 边汇入 exitMergeBlock（与 break 边汇合）
  ctx.curBlock = exitEdgeBlock;
  terminate(exitEdgeBlock, { kind: "goto", target: exitMergeBlock.id });

  ctx.curBlock = exitMergeBlock;
}

// ============================================================================
// for_range 确定性去糖（对齐 jrt 实测 + x6 + S10）
// ============================================================================

function cutForRange(st: Extract<VirStmt, { kind: "for_range" }>, ctx: CutCtx): void {
  if (isTerminated(ctx.curBlock)) return;

  const ty: VirIntType = st.itemTy;
  // 1. 入口单次求值 lo 与 hi（先左后右，固化到不可变临时量 lo_v / hi_v）
  cutStmts(st.loStmts, ctx);
  const loVar = freshTmp(ctx, "for_lo");
  ctx.varTypes.set(loVar, ty);
  emitOp(ctx, { kind: "assign", target: loVar, ty, value: st.lo, span: st.span });

  cutStmts(st.hiStmts, ctx);
  const hiVar = freshTmp(ctx, "for_hi");
  ctx.varTypes.set(hiVar, ty);
  emitOp(ctx, { kind: "assign", target: hiVar, ty, value: st.hi, span: st.span });

  const loRef: VirExpr = { kind: "var", name: loVar, ty };
  const hiRef: VirExpr = { kind: "var", name: hiVar, ty };

  ctx.varTypes.set(st.itemName, ty);
  const iRef: VirExpr = { kind: "var", name: st.itemName, ty };
  emitOp(ctx, { kind: "assign", target: st.itemName, ty, value: loRef, span: st.span });

  const loLeHi: VirExpr = { kind: "binary", op: "<=", left: loRef, right: hiRef, ty: { kind: "bool" } };
  const loGtHi: VirExpr = { kind: "binary", op: ">", left: loRef, right: hiRef, ty: { kind: "bool" } };
  const iInRange: VirExpr = {
    kind: "binary",
    op: "&&",
    left: { kind: "binary", op: "<=", left: loRef, right: iRef, ty: { kind: "bool" } },
    right: { kind: "binary", op: "<=", left: iRef, right: hiRef, ty: { kind: "bool" } },
    ty: { kind: "bool" },
  };

  if (!st.inclusive) {
    // 半开区间 lo..hi
    const implicitInvs: VirExpr[] = [
      makeImplies(loLeHi, iInRange),
      makeImplies(loGtHi, { kind: "binary", op: "==", left: iRef, right: loRef, ty: { kind: "bool" } }),
    ];
    const cond: VirExpr = { kind: "binary", op: "<", left: iRef, right: hiRef, ty: { kind: "bool" } };
    const defaultDec: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[] = [
      {
        expr: { kind: "binary", op: "-", left: hiRef, right: iRef, ty, mathOnly: true },
        span: st.span,
        label: "for 半开区间自动度量 (hi - i)",
      },
    ];
    const stepStmts: readonly VirStmt[] = [
      {
        kind: "assign",
        target: st.itemName,
        value: { kind: "binary", op: "+", left: iRef, right: { kind: "int_lit", value: 1n, ty }, ty },
        span: st.span,
      },
    ];
    const isConstBound =
      isSideEffectFreeStmts(st.loStmts) &&
      isSideEffectFreeStmts(st.hiStmts) &&
      isPureConstVirExpr(st.lo) &&
      isPureConstVirExpr(st.hi);
    const extraMod = new Map<string, VirType>([[st.itemName, ty]]);
    cutLoop(
      {
        span: st.span,
        condStmts: [],
        cond,
        implicitInvariants: implicitInvs,
        userInvariants: st.invariants,
        decreases: st.decreases ?? defaultDec,
        extraModifies: extraMod,
        body: st.body,
        stepStmts,
        isConstBound,
      },
      ctx,
    );
    return;
  }

  // 闭区间 lo..=hi：使用独立完成标志 done: bool，不在 i == hi_v（例如 i64.MAX）处自增，零伪溢出（x6）
  const doneVar = freshTmp(ctx, "for_done");
  const boolTy: VirType = { kind: "bool" };
  ctx.varTypes.set(doneVar, boolTy);
  emitOp(ctx, { kind: "assign", target: doneVar, ty: boolTy, value: loGtHi, span: st.span });

  const doneRef: VirExpr = { kind: "var", name: doneVar, ty: boolTy };
  const notDone: VirExpr = { kind: "unary", op: "!", operand: doneRef, ty: boolTy };

  const implicitInvs: VirExpr[] = [makeImplies(notDone, iInRange)];
  const defaultDec: readonly { readonly expr: VirExpr; readonly span: SourceSpan; readonly label: string }[] = [
    {
      expr: {
        kind: "ite",
        cond: doneRef,
        thenExpr: { kind: "math_int", value: 0n },
        elseExpr: {
          kind: "binary",
          op: "+",
          left: { kind: "binary", op: "-", left: hiRef, right: iRef, ty, mathOnly: true },
          right: { kind: "math_int", value: 1n },
          ty,
          mathOnly: true,
        },
        ty,
      },
      span: st.span,
      label: "for 闭区间自动度量 (done ? 0 : hi - i + 1)",
    },
  ];
  // 步进块：if (i == hi_v) { done = true } else { i = i + 1 }
  const stepStmts: readonly VirStmt[] = [
    {
      kind: "if",
      cond: { kind: "binary", op: "==", left: iRef, right: hiRef, ty: boolTy },
      thenStmts: [{ kind: "assign", target: doneVar, value: { kind: "bool_lit", value: true }, span: st.span }],
      elseStmts: [
        {
          kind: "assign",
          target: st.itemName,
          value: { kind: "binary", op: "+", left: iRef, right: { kind: "int_lit", value: 1n, ty }, ty },
          span: st.span,
        },
      ],
      span: st.span,
    },
  ];
  const isConstBound =
    isSideEffectFreeStmts(st.loStmts) &&
    isSideEffectFreeStmts(st.hiStmts) &&
    isPureConstVirExpr(st.lo) &&
    isPureConstVirExpr(st.hi);
  const extraMod = new Map<string, VirType>([
    [st.itemName, ty],
    [doneVar, boolTy],
  ]);

  cutLoop(
    {
      span: st.span,
      condStmts: [],
      cond: notDone,
      implicitInvariants: implicitInvs,
      userInvariants: st.invariants,
      decreases: st.decreases ?? defaultDec,
      extraModifies: extraMod,
      body: st.body,
      stepStmts,
      isConstBound,
    },
    ctx,
  );
}

// ============================================================================
// 语句序列降 CFG
// ============================================================================

function cutStmts(stmts: readonly VirStmt[], ctx: CutCtx): void {
  for (const st of stmts) {
    if (isTerminated(ctx.curBlock)) break;
    switch (st.kind) {
      case "decl": {
        ctx.varTypes.set(st.name, st.ty);
        emitOp(ctx, { kind: "assign", target: st.name, ty: st.ty, value: st.init, span: st.span });
        break;
      }
      case "assign": {
        const ty = ctx.varTypes.get(st.target) ?? virExprTy(st.value);
        emitOp(ctx, { kind: "assign", target: st.target, ty, value: st.value, span: st.span });
        break;
      }
      case "assert": {
        emitOp(ctx, { kind: "assert", goal: st.goal });
        break;
      }
      case "assume": {
        emitOp(ctx, { kind: "assume", expr: st.expr, span: st.span });
        break;
      }
      case "havoc": {
        for (const t of st.targets) {
          ctx.varTypes.set(t.name, t.ty);
          emitOp(ctx, { kind: "havoc", target: t.name, ty: t.ty, span: st.span });
        }
        break;
      }
      case "block": {
        cutStmts(st.stmts, ctx);
        break;
      }
      case "inline_scope": {
        const exitBlock = newBlock(ctx, "inline_exit");
        ctx.inlineRetStack.push({ exitBlock: exitBlock.id, retVar: st.retVar, retTy: st.retTy });
        cutStmts(st.body, ctx);
        ctx.inlineRetStack.pop();
        if (!isTerminated(ctx.curBlock)) {
          terminate(ctx.curBlock, { kind: "goto", target: exitBlock.id });
        }
        ctx.curBlock = exitBlock;
        break;
      }
      case "if": {
        const thenBlock = newBlock(ctx, "if_then");
        const elseBlock = newBlock(ctx, "if_else");
        const mergeBlock = newBlock(ctx, "if_merge");

        terminate(ctx.curBlock, {
          kind: "branch",
          cond: st.cond,
          thenTarget: thenBlock.id,
          elseTarget: elseBlock.id,
        });

        ctx.curBlock = thenBlock;
        cutStmts(st.thenStmts, ctx);
        if (!isTerminated(ctx.curBlock)) {
          terminate(ctx.curBlock, { kind: "goto", target: mergeBlock.id });
        }

        ctx.curBlock = elseBlock;
        cutStmts(st.elseStmts, ctx);
        if (!isTerminated(ctx.curBlock)) {
          terminate(ctx.curBlock, { kind: "goto", target: mergeBlock.id });
        }

        ctx.curBlock = mergeBlock;
        break;
      }
      case "while": {
        cutLoop(
          {
            span: st.span,
            condStmts: st.condStmts,
            cond: st.cond,
            implicitInvariants: [],
            userInvariants: st.invariants,
            decreases: st.decreases,
            extraModifies: new Map(),
            body: st.body,
            stepStmts: [],
            isConstBound: isSideEffectFreeStmts(st.condStmts) && isPureConstVirExpr(st.cond),
          },
          ctx,
        );
        break;
      }
      case "for_range": {
        cutForRange(st, ctx);
        break;
      }
      case "break": {
        const top = ctx.loopStack[ctx.loopStack.length - 1];
        if (top !== undefined) {
          terminate(ctx.curBlock, { kind: "goto", target: top.breakTarget });
        } else {
          terminate(ctx.curBlock, { kind: "halt" });
        }
        break;
      }
      case "continue": {
        const top = ctx.loopStack[ctx.loopStack.length - 1];
        if (top !== undefined) {
          terminate(ctx.curBlock, { kind: "goto", target: top.continueTarget });
        } else {
          terminate(ctx.curBlock, { kind: "halt" });
        }
        break;
      }
      case "return": {
        const topInline = ctx.inlineRetStack[ctx.inlineRetStack.length - 1];
        if (topInline !== undefined) {
          if (topInline.retVar !== null && st.value !== null) {
            const ty = topInline.retTy ?? ctx.varTypes.get(topInline.retVar) ?? virExprTy(st.value);
            emitOp(ctx, { kind: "assign", target: topInline.retVar, ty, value: st.value, span: st.span });
          }
          terminate(ctx.curBlock, { kind: "goto", target: topInline.exitBlock });
        } else {
          terminate(ctx.curBlock, { kind: "halt", isFnNormalReturn: true });
        }
        break;
      }
    }
  }
}

// ============================================================================
// Kahn 拓扑排序：保证输出严格无环且全部前驱排在后继之前
// ============================================================================

function topoSortBlocks(entryId: string, blocks: readonly MutableBlock[]): readonly VirCfgBlock[] {
  const byId = new Map<string, VirCfgBlock>();
  const succs = new Map<string, string[]>();
  const indeg = new Map<string, number>();

  for (const b of blocks) {
    const term: VirCfgTerm = b.term ?? { kind: "halt" };
    byId.set(b.id, { id: b.id, ops: b.ops, term });
    succs.set(b.id, []);
    indeg.set(b.id, 0);
  }

  for (const b of byId.values()) {
    const targets: string[] = [];
    if (b.term.kind === "goto") targets.push(b.term.target);
    else if (b.term.kind === "branch") targets.push(b.term.thenTarget, b.term.elseTarget);
    for (const t of targets) {
      succs.get(b.id)!.push(t);
      indeg.set(t, (indeg.get(t) ?? 0) + 1);
    }
  }

  // 仅保留从 entry 可达的基本块，自动消除不可达死块
  const reachable = new Set<string>();
  const dfsStack: string[] = [entryId];
  while (dfsStack.length > 0) {
    const u = dfsStack.pop()!;
    if (reachable.has(u)) continue;
    reachable.add(u);
    for (const v of succs.get(u) ?? []) {
      if (!reachable.has(v)) dfsStack.push(v);
    }
  }

  const subIndeg = new Map<string, number>();
  for (const id of reachable) subIndeg.set(id, 0);
  for (const id of reachable) {
    for (const v of succs.get(id) ?? []) {
      if (reachable.has(v)) subIndeg.set(v, (subIndeg.get(v) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const b of blocks) {
    if (reachable.has(b.id) && (subIndeg.get(b.id) ?? 0) === 0) {
      queue.push(b.id);
    }
  }

  const ordered: VirCfgBlock[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    ordered.push(byId.get(u)!);
    for (const v of succs.get(u) ?? []) {
      if (!reachable.has(v)) continue;
      const d = (subIndeg.get(v) ?? 1) - 1;
      subIndeg.set(v, d);
      if (d === 0) queue.push(v);
    }
  }

  if (ordered.length !== reachable.size) {
    throw new Error(`内部错误：loop_cut 产出的 CFG 包含未消解环路（函数 ${entryId}）`);
  }
  return ordered;
}

// ============================================================================
// 公共入口：VirFn -> 无环 VirCfg
// ============================================================================

/**
 * 精确切分 VirFn.body 开头属于“入口初始化 + pub fn 入口 struct_invariant 假设 + requires 前置”的直线前缀长度
 * （对应 vir_lower.ts:2656–2743 四段顺序发射；绝不吞入函数体首句 @trusted/被调方 assume）。
 */
function computeEntryPrefixLen(fn: VirFn): { readonly ok: boolean; readonly count: number } {
  const initDeclNames = new Set<string>();
  const paramSpans = new Set<SourceSpan>();
  for (const p of fn.params) {
    paramSpans.add(p.span);
    if (p.ty.kind === "slice") {
      initDeclNames.add(p.name);
      initDeclNames.add(`$old_elems_${p.name}`);
    }
    if (p.oldName !== null) {
      initDeclNames.add(p.oldName);
    }
  }

  let idx = 0;
  // Phase 0 & 1：切片描述符初始化与 mut 参数 old$ 快照 decl
  while (idx < fn.body.length) {
    const st = fn.body[idx]!;
    if (st.kind === "decl" && initDeclNames.has(st.name)) {
      idx += 1;
      continue;
    }
    break;
  }

  // Phase 2：pub fn 入口 struct_invariant assume（span 严格与某入参 p.span 引用同一）
  while (idx < fn.body.length) {
    const st = fn.body[idx]!;
    if (st.kind === "assume" && paramSpans.has(st.span)) {
      idx += 1;
      continue;
    }
    break;
  }

  // Phase 3：按声明序匹配全部入口 requires（允许中间夹杂同条 requires 的 localAssumes 与 spec_wf assert）
  if (fn.requires.length > 0) {
    let reqIdx = 0;
    while (idx < fn.body.length && reqIdx < fn.requires.length) {
      const st = fn.body[idx]!;
      if (st.kind === "assume") {
        idx += 1;
        if (st.expr === fn.requires[reqIdx]!.expr) {
          reqIdx += 1;
        }
        continue;
      }
      if (st.kind === "assert" && st.goal.kind === "spec_wf") {
        idx += 1;
        continue;
      }
      // 未匹配完全部 requires 即遇其他语句：失败关闭（不在残缺前缀上运行查询 ①）
      return { ok: false, count: 0 };
    }
    if (reqIdx !== fn.requires.length) {
      return { ok: false, count: 0 };
    }
  }

  return { ok: true, count: idx };
}

export function cutLoopsToCfg(fn: VirFn): VirCfg {
  const varTypes = new Map<string, VirType>();
  for (const p of fn.params) {
    varTypes.set(p.name, p.ty);
    if (p.oldName !== null) varTypes.set(p.oldName, p.ty);
  }
  const rootMap = new Map<RootId, VirRootStorage>();
  const lenTy: VirIntType = { kind: "int", signed: true, bits: fn.targetBits, isPlatform: true };
  for (const r of fn.roots) {
    rootMap.set(r.root, r);
    varTypes.set(r.lenVar, lenTy);
    if (!varTypes.has(r.elemsVar)) {
      varTypes.set(r.elemsVar, { kind: "array_storage", elem: r.elem });
    }
  }

  const entry: MutableBlock = { id: "entry_0", ops: [], term: null };
  const ctx: CutCtx = {
    fn,
    rootMap,
    blocks: [entry],
    blockMap: new Map([[entry.id, entry]]),
    varTypes,
    blockSeq: 0,
    goalSeq: 0,
    tmpSeq: 0,
    curBlock: entry,
    loopStack: [],
    inlineRetStack: [],
    loops: [],
  };

  const prefixRes = computeEntryPrefixLen(fn);
  let entryPrefixValid = false;
  let entryAfterRequiresOpCount = 0;
  if (prefixRes.ok) {
    cutStmts(fn.body.slice(0, prefixRes.count), ctx);
    // 入口前缀切分防线：断言切完前缀后仍处于单一未终结 entry 块且未新建基本块
    if (ctx.curBlock.id === entry.id && ctx.blocks.length === 1 && !isTerminated(entry)) {
      entryPrefixValid = true;
      entryAfterRequiresOpCount = entry.ops.length;
    }
    cutStmts(fn.body.slice(prefixRes.count), ctx);
  } else {
    cutStmts(fn.body, ctx);
  }

  if (!isTerminated(ctx.curBlock)) {
    terminate(
      ctx.curBlock,
      fn.retTy.kind === "never" ? { kind: "halt" } : { kind: "halt", isFnNormalReturn: true },
    );
  }

  const sorted = topoSortBlocks(entry.id, ctx.blocks);
  return {
    fn,
    entry: entry.id,
    blocks: sorted,
    entryAfterRequiresOpCount,
    entryPrefixValid,
    loops: ctx.loops,
  };
}
