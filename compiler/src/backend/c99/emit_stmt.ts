// ============================================================================
// backend/c99/emit_stmt —— C99 语句、控制流、清理帧、契约与入口/测试驱动代码生成
//
// 覆盖：全部 17 类 Core Stmt、jn_cleanup_frame_t 同步清理帧、3 步覆盖赋值、
//       requires/ensures/old 契约、main/fn/all_fns/.jni jenny_test 入口生成。
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7；纯 ISO C11。
// ============================================================================

import {
  lastTypeArgs,
  parseTupleFieldIndex,
  type AssignStmt,
  type Block,
  type BlueprintAssert,
  type BlueprintTestBlock,
  type ContractClause,
  type Expr,
  type FnDecl,
  type ForStmt,
  type GuardStmt,
  type LValue,
  type OldExpr,
  type Stmt,
  type TypeExpr,
  type TypeName,
  type ValStmt,
  type VarStmt,
  type WhileStmt,
} from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { nomName } from "../../sema/type_names.ts";
import {
  lowerReturnAbi,
  sanitizeCIdent,
  type CReturnAbi,
  type MonoFnInst,
} from "../lower/index.ts";
import {
  C99CodegenCtx,
  cStringLiteral,
  unquoteJennyString,
  type ActiveFnState,
  type ClosureRecord,
} from "./context.ts";
import {
  ensureSlotBufHelperPrefix,
  isIntTypeName,
} from "./emit_builtin.ts";
import {
  emitResultErrExpr,
  emitResultExtractErrExpr,
  emitResultExtractOkExpr,
  emitResultIsOkExpr,
  emitResultOkExpr,
  ensureCloneFn,
  ensureDropFn,
  ensureEqFn,
} from "./emit_decl.ts";
import {
  consumeValOwnership,
  emitCheckedBinaryOp,
  emitExpr,
  exprFinalTypeOf,
  exprTypeOf,
  makeVoidVal,
  materializePtr,
  ownTempVal,
  type EmittedVal,
} from "./emit_expr.ts";
import {
  bindPatternLocal,
  emitIrrefutablePatternBind,
  emitPatternTestAndBind,
} from "./emit_pat.ts";
import { C99CodegenError, C99UnsupportedError } from "./types.ts";

/** 按 LIFO 逆序清理当前函数中所有 `scopeDepth >= minDepth` 的仍存活帧槽 */
export function emitScopeExitDrops(ctx: C99CodegenCtx, minDepth: number): void {
  const fn = ctx.activeFn!;
  for (let i = fn.frameSlots.length - 1; i >= 0; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (slot.scopeDepth < minDepth) continue;
    const dropFn = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
    if (dropFn === null) continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${dropFn}(&__fr.${slot.fieldName}); }`);
  }
}

/** 语句末尾清理该语句期间新分配的且未被消费的临时帧槽（按 LIFO 逆序） */
export function emitTempDropsSince(ctx: C99CodegenCtx, startIdx: number): void {
  const fn = ctx.activeFn!;
  for (let i = fn.frameSlots.length - 1; i >= startIdx; i -= 1) {
    const slot = fn.frameSlots[i]!;
    if (!slot.isTemp) continue;
    const dropFn = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
    if (dropFn === null) continue;
    ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${dropFn}(&__fr.${slot.fieldName}); }`);
  }
}

/** 发射代码块（建立词法作用域、逐句求值、尾表达式求值与作用域出口 LIFO 析构） */
export function emitBlock(ctx: C99CodegenCtx, blk: Block, expectedTy?: TypeExpr): EmittedVal {
  ctx.pushScope();
  const depth = ctx.currentScopeDepth();
  for (const s of blk.stmts) {
    emitStmt(ctx, s);
  }
  let res: EmittedVal = makeVoidVal();
  if (blk.tail !== null) {
    const tailMark = ctx.activeFn!.frameSlots.length;
    const tv = emitExpr(ctx, blk.tail, expectedTy);
    if (!ctx.isVoidOrNever(tv.ty)) {
      // 若尾值需析构且将跨出本块作用域，先消费并托管到外层深度（depth - 1）的临时槽，
      // 严禁让随后的 emitTempDropsSince 误释放刚写入的 outerSlot！
      const owned = consumeValOwnership(ctx, tv);
      const dropAct = ctx.classifyDrop(tv.ty);
      const beforeOuterIdx = ctx.activeFn!.frameSlots.length;
      if (dropAct !== "none") {
        const curScope = ctx.popScope();
        const outerSlot = ctx.allocFrameSlot("blk", tv.ty, dropAct, true);
        ctx.activeFn!.scopeStack.push(curScope);
        ctx.emitLine(`${outerSlot.accessExpr} = ${owned};`);
        ctx.emitLine(`${outerSlot.aliveFlagExpr} = true;`);
        res = {
          expr: outerSlot.accessExpr,
          ty: tv.ty,
          tempAliveFlag: outerSlot.aliveFlagExpr,
          addrExpr: `&(${outerSlot.accessExpr})`,
          sourceLocalAliveFlag: null,
        };
      } else {
        const d = ctx.lowerLayout(tv.ty);
        const tmp = ctx.nextTmp("__blk_");
        ctx.emitLine(`${d.cTypeName} ${tmp} = ${owned};`);
        res = { expr: tmp, ty: tv.ty, tempAliveFlag: null, addrExpr: `&${tmp}`, sourceLocalAliveFlag: null };
      }
      // 只清理尾表达式求值期间产生的旧临时槽，绝不碰 outerSlot
      for (let i = beforeOuterIdx - 1; i >= tailMark; i -= 1) {
        const slot = ctx.activeFn!.frameSlots[i]!;
        if (!slot.isTemp) continue;
        const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
        if (df !== null) {
          ctx.emitLine(`if (__fr.${slot.fieldName}_alive) { __fr.${slot.fieldName}_alive = false; ${df}(&__fr.${slot.fieldName}); }`);
        }
      }
    } else {
      emitTempDropsSince(ctx, tailMark);
    }
  }
  emitScopeExitDrops(ctx, depth);
  ctx.popScope();
  return res;
}

/** 发射单条语句（覆盖全部 17 类 Stmt；FC-1/FC-3/FC-11 失败关闭） */
export function emitStmt(ctx: C99CodegenCtx, s: Stmt): void {
  ctx.emitLineDirective(s.span);
  const stmtMark = ctx.activeFn!.frameSlots.length;

  switch (s.kind) {
    case "AnnotatedStmt":
      emitStmt(ctx, s.stmt);
      return;

    case "ValStmt":
      emitValStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "VarStmt":
      emitVarStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "AssignStmt":
      emitAssignStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "GuardStmt":
      emitGuardStmt(ctx, s);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "WhileStmt":
      emitWhileStmt(ctx, s);
      return;

    case "ForStmt":
      emitForStmt(ctx, s);
      return;

    case "ReturnStmt":
      emitReturnStmt(ctx, s.value, s.span);
      return;

    case "RaiseStmt":
      emitRaiseStmt(ctx, s.value, s.span);
      return;

    case "BreakStmt":
      emitDivergeJump(ctx, "break", null, s.label, s.span);
      return;

    case "ContinueStmt":
      emitDivergeJump(ctx, "continue", null, s.label, s.span);
      return;

    case "DropStmt": {
      if (s.target.kind === "IdentExpr" || s.target.kind === "SelfExpr") {
        const name = s.target.kind === "SelfExpr" ? "self" : s.target.name;
        const loc = ctx.lookupLocal(name);
        if (loc !== null && loc.aliveFlagExpr !== null) {
          const dropFn = ensureDropFn(ctx, loc.ty);
          if (dropFn !== null) {
            ctx.emitLine(`if (${loc.aliveFlagExpr}) { ${loc.aliveFlagExpr} = false; ${dropFn}(&${loc.accessExpr}); }`);
          } else {
            ctx.emitLine(`${loc.aliveFlagExpr} = false;`);
          }
        }
      }
      return;
    }

    case "UncheckStmt": {
      const added: string[] = [];
      for (const n of s.names) {
        if (!ctx.activeFn!.uncheckSeqs.has(n)) {
          ctx.activeFn!.uncheckSeqs.add(n);
          added.push(n);
        }
      }
      try {
        emitBlock(ctx, s.body);
      } finally {
        for (const n of added) ctx.activeFn!.uncheckSeqs.delete(n);
      }
      return;
    }

    case "MaskStmt":
      emitBlock(ctx, s.body);
      return;

    case "ExprStmt":
      emitExpr(ctx, s.expr);
      emitTempDropsSince(ctx, stmtMark);
      return;

    case "RcheckStmt":
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_C99_2B", "rcheck", "C99-2b", "运行期借用围栏 rcheck 留待 C99-2b 实现", s.span);

    case "YieldStmt":
      throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", "yield", "v0.3", "生成器 yield 留待 v0.3 实现", s.span);
  }
}

function emitValStmt(ctx: C99CodegenCtx, s: ValStmt): void {
  const annTy = s.typeAnn !== null ? ctx.substType(s.typeAnn) : undefined;
  const val = emitExpr(ctx, s.value, annTy);
  const ty = annTy ?? val.ty;
  const owned = consumeValOwnership(ctx, val);
  emitIrrefutablePatternBind(ctx, s.pattern, owned, ty, true);
}

function emitVarStmt(ctx: C99CodegenCtx, s: VarStmt): void {
  const annTy = s.typeAnn !== null ? ctx.substType(s.typeAnn) : undefined;
  const val = emitExpr(ctx, s.value, annTy);
  const ty = annTy ?? val.ty;
  const owned = consumeValOwnership(ctx, val);
  bindPatternLocal(ctx, s.name, owned, ty, true);
}

/** 3 步覆盖赋值与复合赋值（FC-11：遇到 PlaceCall 立即拒绝） */
function emitAssignStmt(ctx: C99CodegenCtx, s: AssignStmt): void {
  const site = ctx.siteLit(s.span);
  // FC-11：检查 LValue 中是否含 PlaceCall
  for (const seg of s.target.path) {
    if (seg.kind === "PlaceCall") {
      throw new C99UnsupportedError("LVALUE_PLACE_CALL", `.${seg.name}()`, "C99-2b", "左值 PlaceCall 留待 C99-2b 实现", seg.span);
    }
  }

  // 解析左值地址与类型
  const lv = resolveLValue(ctx, s.target);

  if (s.op === "=") {
    // 3 步覆盖：1. 求值右值 2. 保存旧值 3. 写入新值并析构旧值
    const rhs = emitExpr(ctx, s.value, lv.ty);
    const ownedR = consumeValOwnership(ctx, rhs);
    const dropFn = ensureDropFn(ctx, lv.ty);
    if (dropFn !== null) {
      const desc = ctx.lowerLayout(lv.ty);
      const oldVar = ctx.nextTmp("__old_");
      if (lv.rootAliveFlag !== null && s.target.path.length === 0) {
        ctx.emitLine(`${desc.cTypeName} ${oldVar} = *(${lv.ptrExpr});`);
        ctx.emitLine(`bool __was_${oldVar} = ${lv.rootAliveFlag};`);
        ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
        ctx.emitLine(`${lv.rootAliveFlag} = true;`);
        ctx.emitLine(`if (__was_${oldVar}) { ${dropFn}(&${oldVar}); }`);
      } else {
        ctx.emitLine(`${desc.cTypeName} ${oldVar} = *(${lv.ptrExpr});`);
        ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
        ctx.emitLine(`${dropFn}(&${oldVar});`);
      }
    } else {
      ctx.emitLine(`*(${lv.ptrExpr}) = ${ownedR};`);
      if (lv.rootAliveFlag !== null && s.target.path.length === 0) {
        ctx.emitLine(`${lv.rootAliveFlag} = true;`);
      }
    }
    return;
  }

  // 复合赋值 += -= *= /= %= &= |= ^= <<= >>=
  const baseOp = s.op.slice(0, -1);
  const rhs = emitExpr(ctx, s.value, lv.ty);
  const lvName = lv.ty.kind === "TypeName" ? nomName(lv.ty) : "";
  if (baseOp === "+" && lvName === "String") {
    const oldS = ctx.nextTmp("__sc_old_");
    const newS = ctx.nextTmp("__sc_new_");
    ctx.emitLine(`jn_str_t ${oldS} = *(${lv.ptrExpr});`);
    ctx.emitLine(`jn_str_t ${newS} = __jn_str_concat(${oldS}, ${rhs.expr});`);
    ctx.emitLine(`*(${lv.ptrExpr}) = ${newS};`);
    ctx.emitLine(`__jn_str_release(${oldS});`);
    return;
  }
  const newVal = emitCheckedBinaryOp(ctx, baseOp, `(*(${lv.ptrExpr}))`, rhs.expr, lvName, site);
  ctx.emitLine(`*(${lv.ptrExpr}) = ${newVal};`);
}

function resolveLValue(ctx: C99CodegenCtx, lv: LValue): {
  readonly ptrExpr: string;
  readonly ty: TypeExpr;
  readonly rootAliveFlag: string | null;
} {
  const loc = ctx.lookupLocal(lv.base);
  if (loc === null) {
    throw new C99CodegenError("LVALUE_UNKNOWN_BASE", `未找到左值基础绑定 \`${lv.base}\``, lv.span);
  }
  let curPtr = loc.passKind === "mut_ptr" || loc.passKind === "const_ptr" ? loc.accessExpr : `&(${loc.accessExpr})`;
  let curTy = ctx.substType(loc.ty);
  const rootAliveFlag = loc.aliveFlagExpr;

  for (const seg of lv.path) {
    if (seg.kind === "PlaceCall") {
      throw new C99UnsupportedError("LVALUE_PLACE_CALL", `.${seg.name}()`, "C99-2b", "左值 PlaceCall 留待 C99-2b 实现", seg.span);
    }
    if (seg.kind === "deref") {
      if (curTy.kind !== "TypeRef" || curTy.ctor !== "heap") {
        throw new C99UnsupportedError("LVALUE_DEREF_NON_HEAP", `*${lv.base}`, "C99-2b", "C99-2a 左值解引用仅支持 heap T", seg.span);
      }
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvp_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)(*(${curPtr}));`);
      curPtr = p;
      continue;
    }
    // 自动穿透 heap T 字段访问
    if (curTy.kind === "TypeRef" && curTy.ctor === "heap" && seg.kind === "field") {
      curTy = ctx.substType(curTy.inner);
      const id = ctx.lowerLayout(curTy);
      const p = ctx.nextTmp("__lvp_");
      ctx.emitLine(`${id.cTypeName}* ${p} = (${id.cTypeName}*)(*(${curPtr}));`);
      curPtr = p;
    }

    if (seg.kind === "field") {
      const desc = ctx.lowerLayout(curTy);
      if (curTy.kind === "TypeTuple") {
        const idx = parseTupleFieldIndex(seg.name);
        if (idx === null) throw new C99CodegenError("LVALUE_BAD_TUPLE", `非法左值元组字段 .${seg.name}`, seg.span);
        const cf = desc.fields?.find((f) => f.declIndex === idx);
        curTy = ctx.substType(curTy.items[idx]!);
        if (cf !== undefined && !cf.omittedInC) curPtr = `(&((${curPtr})->${cf.cFieldName}))`;
      } else if (curTy.kind === "TypeName" && ctx.structs.has(nomName(curTy))) {
        const st = ctx.structs.get(nomName(curTy))!;
        const df = st.members.find((m) => m.kind === "FieldDecl" && m.name === seg.name);
        const cf = desc.fields?.find((f) => f.name === seg.name);
        const env = new Map<string, TypeExpr>();
        const args = lastTypeArgs(curTy);
        st.typeParams.forEach((tp, i) => { if (args[i] !== undefined) env.set(tp.name, args[i]!); });
        if (df !== undefined && df.kind === "FieldDecl") curTy = ctx.substType(df.type, env, null);
        if (cf !== undefined && !cf.omittedInC) curPtr = `(&((${curPtr})->${cf.cFieldName}))`;
      } else {
        throw new C99CodegenError("LVALUE_BAD_FIELD", `无法解析左值字段 .${seg.name}`, seg.span);
      }
      continue;
    }

    // seg.kind === "index"
    const idxVal = emitExpr(ctx, seg.index);
    const site = ctx.siteLit(seg.span);
    if (curTy.kind === "TypeArray") {
      const ad = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)${ad.arrayLen ?? 0}, ${site});`);
      curTy = ctx.substType(curTy.elem);
      curPtr = `(&((${curPtr})->items[${iVar}]))`;
    } else if (curTy.kind === "TypeSlice") {
      curTy = ctx.substType(curTy.elem);
      const ed = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)((${curPtr})->meta), ${site});`);
      curPtr = `(&((${ed.cTypeName}*)((${curPtr})->data))[${iVar}])`;
    } else if (curTy.kind === "TypeName" && nomName(curTy) === "Vec") {
      curTy = ctx.substType(lastTypeArgs(curTy)[0]!);
      const ed = ctx.lowerLayout(curTy);
      const iVar = ctx.nextTmp("__lvi_");
      ctx.emitLine(`jn_isize_t ${iVar} = __jn_check_idx((int64_t)(${idxVal.expr}), (int64_t)((${curPtr})->len), ${site});`);
      curPtr = `(&((${ed.cTypeName}*)((${curPtr})->data))[${iVar}])`;
    } else if (curTy.kind === "TypeName" && nomName(curTy) === "SlotBuf") {
      curTy = ctx.substType(lastTypeArgs(curTy)[0]!);
      const ed = ctx.lowerLayout(curTy);
      const prefix = ensureSlotBufHelperPrefix(ctx, curTy);
      const p = ctx.nextTmp("__lvsbp_");
      ctx.emitLine(`${ed.cTypeName}* ${p} = ${prefix}_index_ptr((${curPtr}), (int64_t)(${idxVal.expr}), ${site});`);
      curPtr = p;
    } else {
      throw new C99CodegenError("LVALUE_BAD_INDEX", `不支持的左值索引类型`, seg.span);
    }
  }
  return { ptrExpr: curPtr, ty: curTy, rootAliveFlag };
}

/** `guard cond else { ... }`（`guard x is Pattern` 模式绑定留在当前作用域！） */
function emitGuardStmt(ctx: C99CodegenCtx, s: GuardStmt): void {
  if (s.cond.kind === "IsTestExpr") {
    const scrut = emitExpr(ctx, s.cond.target);
    const mVar = ctx.nextTmp("__grd_");
    ctx.emitLine(`bool ${mVar} = true;`);
    // 在当前作用域注册模式绑定（供 guard 后续语句使用！）
    emitPatternTestAndBind(ctx, s.cond.pattern, scrut.expr, scrut.ty, mVar, { owning: false });
    ctx.emitLine(`if (!${mVar}) {`);
    ctx.activeFn!.indent += 1;
    emitBlock(ctx, s.elseBlock);
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
    return;
  }
  const cond = emitExpr(ctx, s.cond);
  ctx.emitLine(`if (!(${cond.expr})) {`);
  ctx.activeFn!.indent += 1;
  emitBlock(ctx, s.elseBlock);
  ctx.activeFn!.indent -= 1;
  ctx.emitLine(`}`);
}

function emitWhileStmt(ctx: C99CodegenCtx, s: WhileStmt): void {
  const contLbl = ctx.nextLabel("__wcont");
  const brkLbl = ctx.nextLabel("__wbrk");
  const baseDepth = ctx.currentScopeDepth();
  ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

  ctx.emitLine(`${contLbl}: ;`);
  const condMark = ctx.activeFn!.frameSlots.length;
  const cond = emitExpr(ctx, s.cond);
  const condVar = ctx.nextTmp("__wc_");
  ctx.emitLine(`bool ${condVar} = (${cond.expr});`);
  emitTempDropsSince(ctx, condMark);
  ctx.emitLine(`if (!${condVar}) goto ${brkLbl};`);
  emitBlock(ctx, s.body);
  ctx.emitLine(`goto ${contLbl};`);
  ctx.emitLine(`${brkLbl}: ;`);

  ctx.activeFn!.loopStack.pop();
}

/** 同步 `for` 循环（Range / RangeInclusive / []T / [N]T / Vec<T> / String / str / literal，含双绑定与元组模式） */
function emitForStmt(ctx: C99CodegenCtx, s: ForStmt): void {
  if (s.iterFn !== undefined) {
    throw new C99UnsupportedError("DOMAIN_DEFERRED_TO_V0_3", "iter fn", "v0.3", "用户 iter fn 迭代源留待 v0.3 实现", s.span);
  }
  const iterMark = ctx.activeFn!.frameSlots.length;
  // 支持 `for i, x in seq.enumerate()`：剥离 .enumerate() 直接迭代底层序列
  const actualIterExpr: Expr =
    s.iter.kind === "CallExpr" &&
    s.iter.args.length === 0 &&
    s.iter.callee.kind === "FieldExpr" &&
    s.iter.callee.name === "enumerate"
      ? s.iter.callee.target
      : s.iter;
  const iterVal = emitExpr(ctx, actualIterExpr);
  const iterTy = ctx.substType(iterVal.ty);
  const contLbl = ctx.nextLabel("__fcont");
  const brkLbl = ctx.nextLabel("__fbrk");
  const baseDepth = ctx.currentScopeDepth();

  const bindLoopVars = (idxExpr: string | null, itemExpr: string, itemTy: TypeExpr, owningItem: boolean): void => {
    const idxTy: TypeName = { kind: "TypeName", path: ["isize"], segArgs: [[]], span: s.span };
    if (s.itemPattern !== null) {
      emitIrrefutablePatternBind(ctx, s.itemPattern, itemExpr, itemTy, owningItem);
    } else if (s.second !== null) {
      if (s.item !== null && idxExpr !== null) bindPatternLocal(ctx, s.item, idxExpr, s.itemTy ?? idxTy, false);
      bindPatternLocal(ctx, s.second, itemExpr, s.secondTy ?? itemTy, owningItem);
    } else if (s.item !== null) {
      bindPatternLocal(ctx, s.item, itemExpr, s.itemTy ?? itemTy, owningItem);
    }
  };

  // 1. Range / RangeInclusive
  if (iterTy.kind === "TypeName" && (nomName(iterTy) === "Range" || nomName(iterTy) === "RangeInclusive")) {
    const isInc = nomName(iterTy) === "RangeInclusive";
    const elemTy = lastTypeArgs(iterTy)[0] ?? s.itemTy ?? { kind: "TypeName", path: ["isize"], segArgs: [[]], span: s.span };
    const eDesc = ctx.lowerLayout(elemTy);
    const rDesc = ctx.lowerLayout(iterTy);
    const rVar = ctx.nextTmp("__frng_");
    const curVar = ctx.nextTmp("__fcur_");
    const stepIdx = ctx.nextTmp("__fidx_");
    const doneFlag = ctx.nextTmp("__fdone_");
    ctx.emitLine(`${rDesc.cTypeName} ${rVar} = ${iterVal.expr};`);
    ctx.emitLine(`${eDesc.cTypeName} ${curVar} = ${rVar}.start;`);
    ctx.emitLine(`jn_isize_t ${stepIdx} = 0;`);
    ctx.emitLine(`bool ${doneFlag} = (${isInc ? `${rVar}.start > ${rVar}.end` : `${rVar}.start >= ${rVar}.end`});`);
    ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

    const loopHead = ctx.nextLabel("__fh");
    ctx.emitLine(`${loopHead}: ;`);
    ctx.emitLine(`if (${doneFlag}) goto ${brkLbl};`);
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    bindLoopVars(stepIdx, curVar, elemTy, false);
    emitBlock(ctx, s.body);
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();

    ctx.emitLine(`${contLbl}: ;`);
    if (isInc) {
      ctx.emitLine(`if (${curVar} == ${rVar}.end) { ${doneFlag} = true; } else { ${curVar} += 1; ${stepIdx} += 1; }`);
    } else {
      ctx.emitLine(`${curVar} += 1; ${stepIdx} += 1; if (${curVar} >= ${rVar}.end) ${doneFlag} = true;`);
    }
    ctx.emitLine(`goto ${loopHead};`);
    ctx.emitLine(`${brkLbl}: ;`);
    ctx.activeFn!.loopStack.pop();
    emitTempDropsSince(ctx, iterMark);
    return;
  }

  // 2. String / str / literal（按 UTF-8 码点 char 迭代）
  if (iterTy.kind === "TypeName" && (nomName(iterTy) === "String" || nomName(iterTy) === "str" || nomName(iterTy) === "literal")) {
    const sVar = ctx.nextTmp("__fstr_");
    const posVar = ctx.nextTmp("__fpos_");
    const lenVar = ctx.nextTmp("__flen_");
    const idxVar = ctx.nextTmp("__fci_");
    const chVar = ctx.nextTmp("__fch_");
    const charTy: TypeName = { kind: "TypeName", path: ["char"], segArgs: [[]], span: s.span };
    ctx.emitLine(`jn_str_t ${sVar} = ${iterVal.expr};`);
    ctx.emitLine(`size_t ${posVar} = 0u, ${lenVar} = jn_str_len(${sVar}); jn_isize_t ${idxVar} = 0;`);
    ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

    const loopHead = ctx.nextLabel("__fsh");
    ctx.emitLine(`${loopHead}: ;`);
    ctx.emitLine(`if (${posVar} >= ${lenVar}) goto ${brkLbl};`);
    ctx.emitLine(`uint32_t ${chVar} = __jn_utf8_next_char(${sVar}.ptr, ${lenVar}, &${posVar});`);
    ctx.pushScope();
    const iterDepth = ctx.currentScopeDepth();
    bindLoopVars(idxVar, chVar, charTy, false);
    emitBlock(ctx, s.body);
    emitScopeExitDrops(ctx, iterDepth);
    ctx.popScope();

    ctx.emitLine(`${contLbl}: ;`);
    ctx.emitLine(`${idxVar} += 1; goto ${loopHead};`);
    ctx.emitLine(`${brkLbl}: ;`);
    ctx.activeFn!.loopStack.pop();
    emitTempDropsSince(ctx, iterMark);
    return;
  }

  // 3. 切片 []T / 数组 [N]T / Vec<T>
  let elemTy: TypeExpr;
  let dataPtrExpr = "";
  let lenExpr = "";
  let ownVecCleanup: { vecVar: string; elemDesc: ReturnType<C99CodegenCtx["lowerLayout"]>; elemDrop: string | null } | null = null;

  if (iterTy.kind === "TypeSlice") {
    elemTy = ctx.substType(iterTy.elem);
    const slVar = ctx.nextTmp("__fsl_");
    ctx.emitLine(`jn_slice_t ${slVar} = ${iterVal.expr};`);
    dataPtrExpr = `${slVar}.data`;
    lenExpr = `(intptr_t)${slVar}.meta`;
  } else if (iterTy.kind === "TypeArray") {
    elemTy = ctx.substType(iterTy.elem);
    const ad = ctx.lowerLayout(iterTy);
    const ptr = materializePtr(ctx, iterVal, false);
    dataPtrExpr = ad.isZst || (ad.arrayLen ?? 0) === 0 ? "NULL" : `(void*)((${ptr})->items)`;
    lenExpr = `(intptr_t)${ad.arrayLen ?? 0}`;
  } else if (iterTy.kind === "TypeName" && nomName(iterTy) === "Vec") {
    elemTy = ctx.substType(lastTypeArgs(iterTy)[0]!);
    const vVar = ctx.nextTmp("__fvc_");
    const isOwnIter = s.iterMode === "own" || s.itemMode === "own";
    if (isOwnIter) {
      const ownedV = consumeValOwnership(ctx, iterVal);
      if (iterVal.sourceLocalAliveFlag !== null) ctx.emitLine(`${iterVal.sourceLocalAliveFlag} = false;`);
      ctx.emitLine(`jn_vec_t ${vVar} = ${ownedV};`);
      ownVecCleanup = { vecVar: vVar, elemDesc: ctx.lowerLayout(elemTy), elemDrop: ensureDropFn(ctx, elemTy) };
    } else {
      ctx.emitLine(`jn_vec_t ${vVar} = ${iterVal.expr};`);
    }
    dataPtrExpr = `${vVar}.data`;
    lenExpr = `${vVar}.len`;
  } else {
    throw new C99UnsupportedError("FOR_ITER_UNSUPPORTED", `for in ${ctx.serializeTypeKey(iterTy)}`, "C99-2a", "不支持的 for 迭代源类型", s.span);
  }

  const eDesc = ctx.lowerLayout(elemTy);
  const idxVar = ctx.nextTmp("__fi_");
  const lenVar = ctx.nextTmp("__fl_");
  ctx.emitLine(`intptr_t ${idxVar} = 0, ${lenVar} = ${lenExpr};`);
  ctx.activeFn!.loopStack.push({ label: s.label, breakLabel: brkLbl, continueLabel: contLbl, scopeDepth: baseDepth });

  const loopHead = ctx.nextLabel("__flh");
  ctx.emitLine(`${loopHead}: ;`);
  ctx.emitLine(`if (${idxVar} >= ${lenVar}) goto ${brkLbl};`);
  ctx.pushScope();
  const iterDepth = ctx.currentScopeDepth();
  const itemExpr = eDesc.isZst ? `((${eDesc.cTypeName}){ 0u })` : `((const ${eDesc.cTypeName}*)${dataPtrExpr})[${idxVar}]`;
  bindLoopVars(`((jn_isize_t)${idxVar})`, itemExpr, elemTy, ownVecCleanup !== null);
  emitBlock(ctx, s.body);
  emitScopeExitDrops(ctx, iterDepth);
  ctx.popScope();

  ctx.emitLine(`${contLbl}: ;`);
  ctx.emitLine(`${idxVar} += 1; goto ${loopHead};`);
  ctx.emitLine(`${brkLbl}: ;`);
  ctx.activeFn!.loopStack.pop();

  if (ownVecCleanup !== null) {
    // 若循环提前 break，清理剩余未消费元素并释放 Vec 缓冲区
    const { vecVar, elemDesc, elemDrop } = ownVecCleanup;
    if (elemDrop !== null && !elemDesc.isZst) {
      ctx.emitLine(`for (intptr_t __rem = ${lenVar} - 1; __rem > ${idxVar}; __rem--) { ${elemDrop}(&((${elemDesc.cTypeName}*)${vecVar}.data)[__rem]); }`);
    }
    const stride = elemDesc.isZst ? 0 : elemDesc.cSize;
    if (stride > 0) {
      ctx.emitLine(`if (${vecVar}.data != NULL && ${vecVar}.cap > 0) __jn_free(${vecVar}.data, (size_t)${vecVar}.cap * (size_t)${stride}u, (size_t)${Math.max(elemDesc.align, 1)}u);`);
    }
  }
  emitTempDropsSince(ctx, iterMark);
}

/** 发射 return 语句（含 ensures 契约检查、清理帧卸载与 LIFO 清理） */
function emitReturnStmt(ctx: C99CodegenCtx, value: Expr | null, span: SourceSpan): void {
  const fn = ctx.activeFn!;
  const retAbi = fn.retAbi;
  if (retAbi.isVoid) {
    if (value !== null) emitExpr(ctx, value);
    emitEnsuresChecks(ctx, null);
    emitScopeExitDrops(ctx, 0);
    ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    ctx.emitLine(`return;`);
    return;
  }

  let retExpr: string;
  if (value !== null) {
    const expectedRetTy = fn.retSpec !== null
      ? fn.retSpec.error !== null
        ? { kind: "TypeResult" as const, ok: ctx.substType(fn.retSpec.type), error: fn.retSpec.error, span: fn.retSpec.span }
        : ctx.substType(fn.retSpec.type)
      : undefined;
    const v = emitExpr(ctx, value, expectedRetTy);
    const owned = consumeValOwnership(ctx, v);
    if (retAbi.isResult && v.ty.kind !== "TypeResult") {
      retExpr = emitResultOkExpr(ctx.isVoidOrNever(v.ty) ? null : owned, retAbi.layout!);
    } else {
      retExpr = owned;
    }
  } else if (retAbi.isResult) {
    retExpr = emitResultOkExpr(null, retAbi.layout!);
  } else {
    throw new C99CodegenError("RETURN_MISSING_VALUE", `非 void 函数 \`${fn.fnName}\` 缺少返回值`, span);
  }

  const resVar = ctx.nextTmp("__ret_");
  ctx.emitLine(`${retAbi.cReturnType} ${resVar} = ${retExpr};`);
  emitEnsuresChecks(ctx, resVar);
  emitScopeExitDrops(ctx, 0);
  ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
  ctx.emitLine(`return ${resVar};`);
}

function emitRaiseStmt(ctx: C99CodegenCtx, value: Expr, _span: SourceSpan): void {
  const fn = ctx.activeFn!;
  const ev = emitExpr(ctx, value);
  const owned = consumeValOwnership(ctx, ev);
  const errVar = ctx.nextTmp("__rerr_");
  ctx.emitLine(`jn_error_t ${errVar} = ${owned};`);
  emitScopeExitDrops(ctx, 0);
  ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
  ctx.emitLine(`return ${emitResultErrExpr(errVar, fn.retAbi.layout!)};`);
}

export function emitDivergeJump(
  ctx: C99CodegenCtx,
  form: "return" | "break" | "continue",
  value: Expr | null,
  label: string | null,
  span: SourceSpan,
): void {
  if (form === "return") {
    emitReturnStmt(ctx, value, span);
    return;
  }
  const loops = ctx.activeFn!.loopStack;
  let target: (typeof loops)[number] | undefined = loops[loops.length - 1];
  if (label !== null) {
    target = [...loops].reverse().find((l) => l.label === label);
  }
  if (target === undefined) {
    throw new C99CodegenError("DIVERGE_NO_LOOP", `找不到 ${form} 目标循环`, span);
  }
  emitScopeExitDrops(ctx, target.scopeDepth + 1);
  ctx.emitLine(`goto ${form === "break" ? target.breakLabel : target.continueLabel};`);
}

/** 收集函数（含配对 .jni 蓝图）上的全部契约子句 */
function collectFnContracts(ctx: C99CodegenCtx, decl: FnDecl, ownerKey: string | null): readonly ContractClause[] {
  const out: ContractClause[] = [...decl.contracts];
  const bp = (ownerKey !== null ? ctx.blueprintContracts.get(`${ownerKey}.${decl.name}`) : undefined)
    ?? ctx.blueprintContracts.get(decl.name);
  if (bp !== undefined && bp !== decl) {
    for (const c of bp.contracts) out.push(c);
  }
  return out;
}

/** 递归收集表达式树中的全部 OldExpr 节点 */
function collectOldExprs(node: unknown, out: OldExpr[]): void {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectOldExprs(item, out);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (rec.kind === "OldExpr") {
    out.push(rec as unknown as OldExpr);
    return;
  }
  for (const [k, v] of Object.entries(rec)) {
    if (k === "span" || k === "ty" || k === "coerce" || k === "inst") continue;
    collectOldExprs(v, out);
  }
}

/** 在 return 前执行全部 ensures 契约检查（Result 函数仅在 ok 时检查 ensures） */
function emitEnsuresChecks(ctx: C99CodegenCtx, retVar: string | null): void {
  const fn = ctx.activeFn!;
  if (fn.decl === null) return;
  const contracts = collectFnContracts(ctx, fn.decl, fn.selfType !== null && fn.selfType.kind === "TypeName" ? nomName(fn.selfType) : null);
  const ensures = contracts.filter((c) => c.kind === "EnsuresClause");
  if (ensures.length === 0) return;

  const isResult = fn.retAbi.isResult;
  if (isResult && retVar !== null) {
    ctx.emitLine(`if (${emitResultIsOkExpr(retVar)}) {`);
    ctx.activeFn!.indent += 1;
  }
  if (retVar !== null && fn.retSpec !== null && !ctx.isVoidOrNever(fn.retSpec.type)) {
    const okTy = ctx.substType(fn.retSpec.type);
    const okDesc = ctx.lowerLayout(okTy);
    const okVal = isResult ? emitResultExtractOkExpr(retVar, fn.retAbi.layout!) : retVar;
    ctx.emitLine(`${okDesc.cTypeName} __result = ${okVal};`);
  }
  for (const ens of ensures) {
    const mark = ctx.activeFn!.frameSlots.length;
    const cond = emitExpr(ctx, ens.expr);
    ctx.emitLine(`if (!(${cond.expr})) __jn_contract_fail("ensures", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(fn.fnName)}, "ensures", ${ctx.siteLit(ens.span)}, "ensure postcondition holds");`);
    emitTempDropsSince(ctx, mark);
  }
  if (isResult && retVar !== null) {
    ctx.activeFn!.indent -= 1;
    ctx.emitLine(`}`);
  }
}

/** 组装函数完整定义（自动前置 __fr 结构体与清理回调） */
function finalizeFunctionDef(
  ctx: C99CodegenCtx,
  headerSig: string,
  fnState: ActiveFnState,
): void {
  const out: string[] = [];
  if (fnState.usesCleanupFrame) {
    const frLines: string[] = [`typedef struct ${fnState.frameStructName} {`];
    for (const slot of fnState.frameSlots) {
      frLines.push(`  ${slot.cTypeName} ${slot.fieldName};`);
      frLines.push(`  bool ${slot.fieldName}_alive;`);
    }
    frLines.push(`} ${fnState.frameStructName};`);
    ctx.bufTypedefs.push(frLines.join("\n"));

    const clnLines: string[] = [
      `static void ${fnState.frameCleanupFnName}(void* __raw_fr) {`,
      `  ${fnState.frameStructName}* __fr = (${fnState.frameStructName}*)__raw_fr;`,
    ];
    for (let i = fnState.frameSlots.length - 1; i >= 0; i -= 1) {
      const slot = fnState.frameSlots[i]!;
      const df = slot.customDropFn ?? (slot.ty !== null ? ensureDropFn(ctx, slot.ty) : null);
      if (df !== null) {
        clnLines.push(`  if (__fr->${slot.fieldName}_alive) { __fr->${slot.fieldName}_alive = false; ${df}(&__fr->${slot.fieldName}); }`);
      }
    }
    clnLines.push(`}`);
    ctx.bufHelpers.push(clnLines.join("\n"));
  }

  out.push(`${headerSig} {`);
  if (fnState.usesCleanupFrame) {
    out.push(`  ${fnState.frameStructName} __fr;`);
    out.push(`  memset(&__fr, 0, sizeof(__fr));`);
    out.push(`  jn_cleanup_frame_t __cframe = { NULL, ${fnState.frameCleanupFnName}, &__fr };`);
    out.push(`  __jn_cleanup_push(&__cframe);`);
  }
  const popReplacement = fnState.usesCleanupFrame ? `__jn_cleanup_pop(&__cframe);` : ``;
  for (const line of fnState.bodyLines) {
    out.push(line.replaceAll(`/*__JN_CLEANUP_POP__*/`, popReplacement));
  }
  out.push(`}`);
  ctx.bufDefs.push(out.join("\n"));
}

/** 发射全部单态化用户函数与方法体 */
export function emitAllMonoFnDefs(ctx: C99CodegenCtx): void {
  for (const inst of ctx.mono.fns) {
    if (inst.decl.name === "__jn_bp_test_seed__") continue;
    emitMonoFnDef(ctx, inst);
  }
}

function emitMonoFnDef(ctx: C99CodegenCtx, inst: MonoFnInst): void {
  const sig = ctx.lowerFnSignature(inst);
  const env = inst.typeEnv ?? new Map<string, TypeExpr>();
  const paramStr = sig.params.length === 0
    ? "void"
    : sig.params.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`).join(", ");
  const headerSig = `static ${sig.ret.cReturnType} ${inst.mangledName}(${paramStr})`;

  const subRet = inst.decl.ret !== null
    ? { ...inst.decl.ret, type: ctx.substType(inst.decl.ret.type, env, inst.selfType) }
    : null;

  const fnState: ActiveFnState = {
    fnName: inst.decl.name,
    mangledName: inst.mangledName,
    decl: inst.decl,
    selfType: inst.selfType,
    typeEnv: env,
    retAbi: sig.ret,
    retSpec: subRet,
    isTestFn: false,
    cleanupPlan: ctx.cleanup.plans.get(inst.decl) ?? null,
    frameStructName: `__jn_fr_${inst.mangledName}_t`,
    frameCleanupFnName: `__jn_cln_${inst.mangledName}`,
    frameSlots: [],
    scopeStack: [new Map()],
    loopStack: [],
    catchStack: [],
    oldSnapshots: new Map(),
    uncheckSeqs: new Set(),
    bodyLines: [],
    indent: 1,
    usesCleanupFrame: false,
  };

  const prevFn = ctx.activeFn;
  ctx.activeFn = fnState;
  try {
    // 1. 注册形参到第 0 层作用域（own 形参进入清理帧接管所有权，但用户 drop(own self) 钩子本体的 self 由外层 ensureDropFn 负责析构字段，防无限递归！）
    const isUserDropHookFn = inst.decl.name === "drop" && inst.traitKey === null && inst.selfType !== null && inst.decl.params.length === 1 && inst.decl.params[0]?.isSelf === true;
    sig.params.forEach((p, i) => {
      const argName = `__arg_${i}_${sanitizeCIdent(p.name)}`;
      const isOwnDrop = !(isUserDropHookFn && p.name === "self") && p.mode === "own" && p.passKind === "by_value" && ctx.classifyDrop(p.concreteType) !== "none";
      if (isOwnDrop) {
        const slot = ctx.allocFrameSlot(p.name, p.concreteType, ctx.classifyDrop(p.concreteType), false);
        ctx.emitLine(`${slot.accessExpr} = ${argName};`);
        ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
        ctx.registerLocal({
          name: p.name,
          cName: slot.fieldName,
          accessExpr: slot.accessExpr,
          aliveFlagExpr: slot.aliveFlagExpr,
          ty: p.concreteType,
          layout: slot.layout,
          passKind: "value",
          dropAction: ctx.classifyDrop(p.concreteType),
          isBorrowBinding: false,
          scopeDepth: 0,
        });
      } else {
        ctx.registerLocal({
          name: p.name,
          cName: argName,
          accessExpr: argName,
          aliveFlagExpr: null,
          ty: p.concreteType,
          layout: p.layout,
          passKind: p.passKind === "by_mut_ptr" ? "mut_ptr" : p.passKind === "by_const_ptr" ? "const_ptr" : "value",
          dropAction: "none",
          isBorrowBinding: p.mode !== "own",
          scopeDepth: 0,
        });
      }
    });

    // 2. 函数入口 requires 契约检查 + old(...) 快照采集
    const ownerKey = inst.selfType !== null && inst.selfType.kind === "TypeName" ? nomName(inst.selfType) : null;
    const contracts = collectFnContracts(ctx, inst.decl, ownerKey);
    for (const c of contracts) {
      if (c.kind !== "RequiresClause") continue;
      const mark = fnState.frameSlots.length;
      const cond = emitExpr(ctx, c.expr);
      ctx.emitLine(`if (!(${cond.expr})) {`);
      fnState.indent += 1;
      if (c.elseExpr !== null && sig.ret.isResult) {
        const ev = emitExpr(ctx, c.elseExpr);
        const owned = consumeValOwnership(ctx, ev);
        const evar = ctx.nextTmp("__reqe_");
        ctx.emitLine(`jn_error_t ${evar} = ${owned};`);
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
        ctx.emitLine(`return ${emitResultErrExpr(evar, sig.ret.layout!)};`);
      } else {
        ctx.emitLine(`__jn_contract_fail("requires", ${cStringLiteral(ctx.headKey)}, ${cStringLiteral(inst.decl.name)}, "requires", ${ctx.siteLit(c.span)}, "satisfy precondition");`);
      }
      fnState.indent -= 1;
      ctx.emitLine(`}`);
      emitTempDropsSince(ctx, mark);
    }

    const oldNodes: OldExpr[] = [];
    for (const c of contracts) {
      if (c.kind === "EnsuresClause") collectOldExprs(c.expr, oldNodes);
    }
    for (const oldE of oldNodes) {
      const ov = emitExpr(ctx, oldE.inner);
      const oDesc = ctx.lowerLayout(ov.ty);
      const snapName = ctx.nextTmp("__oldsnap_");
      const clFn = ctx.classifyDrop(ov.ty) !== "none" ? ensureCloneFn(ctx, ov.ty) : null;
      if (clFn !== null) {
        const slot = ctx.allocFrameSlot("oldsnap", ov.ty, ctx.classifyDrop(ov.ty), false);
        const ptr = materializePtr(ctx, ov, false);
        ctx.emitLine(`${slot.accessExpr} = ${clFn}(${ptr});`);
        ctx.emitLine(`${slot.aliveFlagExpr} = true;`);
        fnState.oldSnapshots.set(oldE, { varName: slot.accessExpr, ty: ov.ty });
      } else {
        ctx.emitLine(`${oDesc.cTypeName} ${snapName} = ${ov.expr};`);
        fnState.oldSnapshots.set(oldE, { varName: snapName, ty: ov.ty });
      }
    }

    // 3. 发射函数体
    const body = inst.decl.body!;
    for (const st of body.stmts) {
      emitStmt(ctx, st);
    }
    if (body.tail !== null) {
      emitReturnStmt(ctx, body.tail, body.tail.span);
    } else if (sig.ret.isVoid) {
      emitEnsuresChecks(ctx, null);
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
    } else if (sig.ret.isResult && (subRet === null || ctx.isVoidOrNever(subRet.type))) {
      const okVar = ctx.nextTmp("__okv_");
      ctx.emitLine(`${sig.ret.cReturnType} ${okVar} = ${emitResultOkExpr(null, sig.ret.layout!)};`);
      emitEnsuresChecks(ctx, okVar);
      emitScopeExitDrops(ctx, 0);
      ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      ctx.emitLine(`return ${okVar};`);
    } else {
      // 发散函数结尾防编译器无返回警告
      ctx.emitLine(`__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, "reached end of non-void function", ${ctx.siteLit(inst.decl.span)});`);
    }
  } finally {
    ctx.activeFn = prevFn;
  }

  finalizeFunctionDef(ctx, headerSig, fnState);
}

/** 发射栈/堆闭包函数体定义 */
export function emitClosureBodyDef(ctx: C99CodegenCtx, rec: ClosureRecord): void {
  const cParams = ["void* __env_raw", ...rec.paramAbis.map((p, i) => `${p.cParamType} __arg_${i}_${sanitizeCIdent(p.name)}`)];
  const headerSig = `static ${rec.retAbi.cReturnType} ${rec.fnName}(${cParams.join(", ")})`;

  const fnState: ActiveFnState = {
    fnName: rec.fnName,
    mangledName: rec.fnName,
    decl: null,
    selfType: rec.selfType,
    typeEnv: rec.typeEnv,
    retAbi: rec.retAbi,
    retSpec: rec.expr.ret,
    isTestFn: false,
    cleanupPlan: null,
    frameStructName: `__jn_fr_${rec.fnName}_t`,
    frameCleanupFnName: `__jn_cln_${rec.fnName}`,
    frameSlots: [],
    scopeStack: [new Map()],
    loopStack: [],
    catchStack: [],
    oldSnapshots: new Map(),
    uncheckSeqs: new Set(),
    bodyLines: [],
    indent: 1,
    usesCleanupFrame: false,
  };

  const prevFn = ctx.activeFn;
  ctx.activeFn = fnState;
  try {
    ctx.emitLine(`${rec.envStructName}* __env = (${rec.envStructName}*)__env_raw; (void)__env;`);
    // 注册捕获变量
    for (const c of rec.captures) {
      const isPtrField = c.cFieldType.endsWith("*");
      ctx.registerLocal({
        name: c.name,
        cName: c.fieldName,
        accessExpr: `__env->${c.fieldName}`,
        aliveFlagExpr: null,
        ty: c.ty,
        layout: ctx.lowerLayout(c.ty),
        passKind: isPtrField ? (c.mode === "mut" ? "mut_ptr" : "const_ptr") : "value",
        dropAction: "none",
        isBorrowBinding: true,
        scopeDepth: 0,
      });
    }
    // 注册闭包形参
    rec.paramAbis.forEach((p, i) => {
      const argName = `__arg_${i}_${sanitizeCIdent(p.name)}`;
      const isOwnDrop = p.mode === "own" && p.passKind === "by_value" && ctx.classifyDrop(p.concreteType) !== "none";
      if (isOwnDrop) {
        const slot = ctx.allocFrameSlot(p.name, p.concreteType, ctx.classifyDrop(p.concreteType), false);
        ctx.emitLine(`${slot.accessExpr} = ${argName}; ${slot.aliveFlagExpr} = true;`);
        ctx.registerLocal({
          name: p.name,
          cName: slot.fieldName,
          accessExpr: slot.accessExpr,
          aliveFlagExpr: slot.aliveFlagExpr,
          ty: p.concreteType,
          layout: slot.layout,
          passKind: "value",
          dropAction: ctx.classifyDrop(p.concreteType),
          isBorrowBinding: false,
          scopeDepth: 0,
        });
      } else {
        ctx.registerLocal({
          name: p.name,
          cName: argName,
          accessExpr: argName,
          aliveFlagExpr: null,
          ty: p.concreteType,
          layout: p.layout,
          passKind: p.passKind === "by_mut_ptr" ? "mut_ptr" : p.passKind === "by_const_ptr" ? "const_ptr" : "value",
          dropAction: "none",
          isBorrowBinding: p.mode !== "own",
          scopeDepth: 0,
        });
      }
    });

    if (rec.expr.body.kind === "Block") {
      for (const st of rec.expr.body.stmts) emitStmt(ctx, st);
      if (rec.expr.body.tail !== null) {
        emitReturnStmt(ctx, rec.expr.body.tail, rec.expr.body.tail.span);
      } else if (rec.retAbi.isVoid) {
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
      }
    } else {
      emitReturnStmt(ctx, rec.expr.body, rec.expr.body.span);
    }
  } finally {
    ctx.activeFn = prevFn;
  }

  finalizeFunctionDef(ctx, headerSig, fnState);
}

/** 发射 C 入口函数 `int main(void)`（支持 main / fn / all_fns / tests 四模式） */
export function emitEntryPoint(ctx: C99CodegenCtx): void {
  if (ctx.entryMode.kind === "tests") {
    emitBlueprintTestsEntry(ctx);
    return;
  }
  if (ctx.entryMode.kind === "fn") {
    emitSingleFnEntry(ctx, ctx.entryMode.fnName);
    return;
  }
  if (ctx.entryMode.kind === "all_fns") {
    emitAllFnsEntry(ctx);
    return;
  }
  emitMainEntry(ctx);
}

function emitAuditCheckSnippet(label: string): string[] {
  return [
    `#if JENNY_RT_AUDIT_ALLOC`,
    `  {`,
    `    const char* __aud = getenv("JENNY_RT_AUDIT_ALLOC");`,
    `    if (__aud != NULL && __aud[0] == '1') {`,
    `      size_t __live = __jn_audit_live_allocs();`,
    `      fprintf(stderr, "JENNY_AUDIT_LIVE_ALLOCS(${label})=%zu\\n", __live);`,
    `      if (__live > 0u) { __jn_audit_dump_leaks(); return 99; }`,
    `    }`,
    `  }`,
    `#endif`,
  ];
}

function emitMainEntry(ctx: C99CodegenCtx): void {
  const mainInst = ctx.mono.fns.find((f) => f.decl.name === "main" && f.ownerTypeKey === null && f.typeArgs.length === 0);
  if (mainInst === undefined) {
    throw new C99CodegenError("NO_MAIN_FN", `程序缺少顶层 \`fn main()\``);
  }
  const sig = ctx.lowerFnSignature(mainInst);
  const lines: string[] = [
    `int main(void) {`,
    `  __jn_error_registry_set(__jn_error_registry, __jn_error_registry_count);`,
    `  int __exit_code = 0;`,
  ];
  if (sig.ret.isVoid) {
    lines.push(`  ${mainInst.mangledName}();`);
  } else if (sig.ret.isResult) {
    lines.push(`  ${sig.ret.cReturnType} __mr = ${mainInst.mangledName}();`);
    lines.push(`  if (!${emitResultIsOkExpr("__mr")}) {`);
    lines.push(`    jn_error_t __me = ${emitResultExtractErrExpr("__mr", sig.ret.layout!)};`);
    lines.push(`    jn_str_t __mf = __jn_err_format(__me);`);
    lines.push(`    fprintf(stderr, "error: %.*s\\n", (int)jn_str_len(__mf), (const char*)__mf.ptr);`);
    lines.push(`    __jn_str_release(__mf);`);
    lines.push(`    __jn_err_drop(__me);`);
    lines.push(`    __exit_code = 1;`);
    lines.push(`  } else {`);
    if (mainInst.decl.ret !== null && !ctx.isVoidOrNever(mainInst.decl.ret.type)) {
      const okTy = ctx.substType(mainInst.decl.ret.type);
      const okDrop = ensureDropFn(ctx, okTy);
      if (okDrop !== null && !sig.ret.layout!.resultOkIsVoidOrZst) {
        lines.push(`    ${okDrop}(&__mr.u.ok);`);
      }
    }
    lines.push(`  }`);
  } else {
    const retTy = mainInst.decl.ret !== null ? ctx.substType(mainInst.decl.ret.type) : null;
    lines.push(`  ${sig.ret.cReturnType} __mv = ${mainInst.mangledName}();`);
    if (retTy !== null && retTy.kind === "TypeName" && isIntTypeName(nomName(retTy))) {
      lines.push(`  __exit_code = (int)__mv;`);
    } else if (retTy !== null) {
      const df = ensureDropFn(ctx, retTy);
      if (df !== null) lines.push(`  ${df}(&__mv);`);
    }
  }
  lines.push(...emitAuditCheckSnippet("main"));
  lines.push(`  return __exit_code;`, `}`);
  ctx.bufEntry.push(lines.join("\n"));
}

function emitPrintValueLines(ctx: C99CodegenCtx, varName: string, rawTy: TypeExpr): string[] {
  const ty = ctx.substType(rawTy);
  if (ctx.isVoidOrNever(ty)) return [`  printf("void\\n");`];
  if (ty.kind === "TypeName") {
    const n = nomName(ty);
    if (n === "bool") return [`  printf("%s\\n", (${varName}) ? "true" : "false");`];
    if (n === "char") return [`  printf("'%u'\\n", (unsigned)(${varName}));`];
    if (["i8", "i16", "i32", "i64", "isize"].includes(n)) return [`  printf("%lld\\n", (long long)(${varName}));`];
    if (["u8", "u16", "u32", "u64", "usize"].includes(n)) return [`  printf("%llu\\n", (unsigned long long)(${varName}));`];
    if (n === "f32" || n === "f64") return [`  { jn_str_t __fs = __jn_str_to_string_f64((double)(${varName})); __jn_print_str(__fs, true); __jn_str_release(__fs); }`];
    if (n === "String" || n === "str" || n === "literal") {
      return [`  __jn_print_str(${varName}, true);`];
    }
  }
  return [`  printf("<value>\\n");`];
}

function emitSingleFnEntry(ctx: C99CodegenCtx, fnName: string): void {
  const inst = ctx.mono.fns.find((f) => f.decl.name === fnName && f.ownerTypeKey === null && f.typeArgs.length === 0);
  if (inst === undefined) {
    throw new C99CodegenError("ENTRY_FN_NOT_FOUND", `未找到目标入口函数 \`${fnName}\``);
  }
  const sig = ctx.lowerFnSignature(inst);
  const lines: string[] = [
    `int main(void) {`,
    `  __jn_error_registry_set(__jn_error_registry, __jn_error_registry_count);`,
  ];
  if (sig.ret.isVoid) {
    lines.push(`  ${inst.mangledName}();`);
  } else if (sig.ret.isResult) {
    lines.push(`  ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
    lines.push(`  if (${emitResultIsOkExpr("__rv")}) {`);
    if (inst.decl.ret !== null && !ctx.isVoidOrNever(inst.decl.ret.type)) {
      const okTy = ctx.substType(inst.decl.ret.type);
      const okDesc = ctx.lowerLayout(okTy);
      lines.push(`    ${okDesc.cTypeName} __ok = ${emitResultExtractOkExpr("__rv", sig.ret.layout!)};`);
      lines.push(...emitPrintValueLines(ctx, "__ok", okTy).map((l) => `  ${l}`));
      const df = ensureDropFn(ctx, okTy);
      if (df !== null) lines.push(`    ${df}(&__ok);`);
    } else {
      lines.push(`    printf("ok\\n");`);
    }
    lines.push(`  } else {`);
    lines.push(`    jn_error_t __er = ${emitResultExtractErrExpr("__rv", sig.ret.layout!)};`);
    lines.push(`    jn_str_t __ef = __jn_err_format(__er);`);
    lines.push(`    printf("err(%.*s)\\n", (int)jn_str_len(__ef), (const char*)__ef.ptr);`);
    lines.push(`    __jn_str_release(__ef); __jn_err_drop(__er);`);
    lines.push(`  }`);
  } else {
    const retTy = ctx.substType(inst.decl.ret!.type);
    lines.push(`  ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
    lines.push(...emitPrintValueLines(ctx, "__rv", retTy));
    const df = ensureDropFn(ctx, retTy);
    if (df !== null) lines.push(`  ${df}(&__rv);`);
  }
  lines.push(...emitAuditCheckSnippet(fnName));
  lines.push(`  return 0;`, `}`);
  ctx.bufEntry.push(lines.join("\n"));
}

function emitAllFnsEntry(ctx: C99CodegenCtx): void {
  const fns = ctx.mono.fns.filter((f) => f.ownerTypeKey === null && f.typeArgs.length === 0 && f.decl.params.length === 0);
  const lines: string[] = [
    `int main(void) {`,
    `  __jn_error_registry_set(__jn_error_registry, __jn_error_registry_count);`,
    `  int __pass = 0, __fail = 0;`,
  ];
  for (const inst of fns) {
    const sig = ctx.lowerFnSignature(inst);
    lines.push(
      `  {`,
      `    jmp_buf __tbuf;`,
      `    printf("${inst.decl.name} => ");`,
      `    fflush(stdout);`,
      `    __jn_test_trap_begin(&__tbuf);`,
      `    if (setjmp(__tbuf) == 0) {`,
    );
    if (sig.ret.isVoid) {
      lines.push(`      ${inst.mangledName}(); printf("void\\n");`);
    } else if (sig.ret.isResult) {
      lines.push(`      ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
      lines.push(`      if (${emitResultIsOkExpr("__rv")}) {`);
      if (inst.decl.ret !== null && !ctx.isVoidOrNever(inst.decl.ret.type)) {
        const okTy = ctx.substType(inst.decl.ret.type);
        const okDesc = ctx.lowerLayout(okTy);
        lines.push(`        ${okDesc.cTypeName} __ok = ${emitResultExtractOkExpr("__rv", sig.ret.layout!)};`);
        lines.push(...emitPrintValueLines(ctx, "__ok", okTy).map((l) => `      ${l}`));
        const df = ensureDropFn(ctx, okTy);
        if (df !== null) lines.push(`        ${df}(&__ok);`);
      } else {
        lines.push(`        printf("ok\\n");`);
      }
      lines.push(`      } else { jn_error_t __er = ${emitResultExtractErrExpr("__rv", sig.ret.layout!)}; jn_str_t __ef = __jn_err_format(__er); printf("err(%.*s)\\n", (int)jn_str_len(__ef), (const char*)__ef.ptr); __jn_str_release(__ef); __jn_err_drop(__er); }`);
    } else {
      const retTy = ctx.substType(inst.decl.ret!.type);
      lines.push(`      ${sig.ret.cReturnType} __rv = ${inst.mangledName}();`);
      lines.push(...emitPrintValueLines(ctx, "__rv", retTy).map((l) => `    ${l}`));
      const df = ensureDropFn(ctx, retTy);
      if (df !== null) lines.push(`      ${df}(&__rv);`);
    }
    lines.push(
      `      __jn_test_trap_end();`,
      `      __pass += 1;`,
      `    } else {`,
      `      __jn_test_trap_end();`,
      `      const char* __fc = __jn_fault_code_name(__jn_current_domain()->last_fault.code);`,
      `      printf("fault(%s)\\n", __fc);`,
      `      __fail += 1;`,
      `    }`,
      `  }`,
    );
  }
  lines.push(`  printf("SUMMARY pass=%d fail=%d total=%d\\n", __pass, __fail, __pass + __fail);`);
  lines.push(...emitAuditCheckSnippet("all_fns"));
  lines.push(`  return __fail == 0 ? 0 : 1;`, `}`);
  ctx.bufEntry.push(lines.join("\n"));
}

/** 发射 `.jni` 蓝图 `jenny_test` 驱动（严格对齐确认项 1：仅支持 => expected / => err(E[.V]) / test "..." { }） */
function emitBlueprintTestsEntry(ctx: C99CodegenCtx): void {
  const cases: { readonly kind: "assert"; readonly node: BlueprintAssert; readonly name: string }[] = [];
  const blocks: { readonly kind: "block"; readonly node: BlueprintTestBlock; readonly name: string }[] = [];

  for (const bp of ctx.input.blueprintFiles ?? []) {
    for (const it of bp.items) {
      if (it.kind === "BlueprintAssert") {
        const idx = cases.length + blocks.length;
        cases.push({ kind: "assert", node: it, name: `assert#${idx + 1}@L${it.span.startLine}` });
      } else if (it.kind === "BlueprintTestBlock") {
        blocks.push({ kind: "block", node: it, name: unquoteJennyString(it.desc) });
      }
    }
  }

  const allCases: ({ readonly kind: "assert"; readonly node: BlueprintAssert; readonly name: string } | { readonly kind: "block"; readonly node: BlueprintTestBlock; readonly name: string })[] = [
    ...cases,
    ...blocks,
  ];

  const runnerCalls: string[] = [];
  allCases.forEach((tc, idx) => {
    const fnName = `__jn_test_case_${idx}`;
    ctx.generatedTests.push({
      index: idx,
      name: tc.name,
      kind: tc.kind === "block" ? "test_block" : "assert",
      cFnName: fnName,
      site: `${tc.node.span.file}:${tc.node.span.startLine}`,
    });
    ctx.bufFwdDecls.push(`static bool ${fnName}(const char** out_fail);`);

    const voidRetAbi: CReturnAbi = {
      isVoid: false,
      isResult: false,
      cReturnType: "bool",
      layout: ctx.lowerLayout({ kind: "TypeName", path: ["bool"], segArgs: [[]], span: tc.node.span }),
    };
    const fnState: ActiveFnState = {
      fnName,
      mangledName: fnName,
      decl: null,
      selfType: null,
      typeEnv: new Map(),
      retAbi: voidRetAbi,
      retSpec: null,
      isTestFn: true,
      cleanupPlan: null,
      frameStructName: `__jn_fr_${fnName}_t`,
      frameCleanupFnName: `__jn_cln_${fnName}`,
      frameSlots: [],
      scopeStack: [new Map()],
      loopStack: [],
      catchStack: [],
      oldSnapshots: new Map(),
      uncheckSeqs: new Set(),
      bodyLines: [],
      indent: 1,
      usesCleanupFrame: false,
    };

    const prevFn = ctx.activeFn;
    ctx.activeFn = fnState;
    try {
      ctx.emitLine(`*out_fail = NULL;`);
      if (tc.kind === "block") {
        emitBlock(ctx, tc.node.body);
        emitScopeExitDrops(ctx, 0);
        ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
        ctx.emitLine(`return true;`);
      } else {
        const a = tc.node;
        if (a.errorType !== null) {
          // expr => err(E) 或 expr => err(E.V)
          const got = emitExpr(ctx, a.expr);
          const gDesc = ctx.lowerLayout(got.ty);
          ctx.emitLine(`if (${emitResultIsOkExpr(got.expr)}) {`);
          fnState.indent += 1;
          ctx.emitLine(`*out_fail = "expected err, got ok";`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return false;`);
          fnState.indent -= 1;
          ctx.emitLine(`}`);
          const errV = ctx.nextTmp("__terr_");
          ctx.emitLine(`jn_error_t ${errV} = ${emitResultExtractErrExpr(got.expr, gDesc)};`);
          const p = a.errorType.path;
          let cond = "true";
          if (p.length >= 2) {
            const vName = p[p.length - 1]!;
            const oShort = p[p.length - 2]!;
            const meta = ctx.errorMetaByName.get(`${oShort}.${vName}`);
            if (meta !== undefined) cond = `(${errV}.code == 0x${meta.code.toString(16).padStart(16, "0")}ULL)`;
          } else if (p.length === 1) {
            const codes = ctx.errorCodeSetByOwner.get(p[0]!);
            if (codes !== undefined && codes.length > 0) {
              cond = codes.map((c) => `(${errV}.code == 0x${c.toString(16).padStart(16, "0")}ULL)`).join(" || ");
            }
          }
          ctx.emitLine(`bool __matched = (${cond});`);
          ctx.emitLine(`if (!__matched) { *out_fail = "error variant mismatch"; }`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return __matched;`);
        } else if (a.expected !== null) {
          // expr => expected（若 expr 返回 T ! E，先断言 is_ok 再比 ok 载荷）
          const got = emitExpr(ctx, a.expr);
          let actualExpr = got.expr;
          let actualTy = got.ty;
          if (got.ty.kind === "TypeResult") {
            const gDesc = ctx.lowerLayout(got.ty);
            ctx.emitLine(`if (!${emitResultIsOkExpr(got.expr)}) {`);
            fnState.indent += 1;
            ctx.emitLine(`*out_fail = "expected ok, got err";`);
            emitScopeExitDrops(ctx, 0);
            ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
            ctx.emitLine(`return false;`);
            fnState.indent -= 1;
            ctx.emitLine(`}`);
            actualTy = ctx.substType(got.ty.ok);
            const okD = ctx.lowerLayout(actualTy);
            const okTmp = ctx.nextTmp("__tok_");
            ctx.emitLine(`${okD.cTypeName} ${okTmp} = ${emitResultExtractOkExpr(got.expr, gDesc)};`);
            actualExpr = okTmp;
          }
          const exp = emitExpr(ctx, a.expected, actualTy);
          const eqFn = ensureEqFn(ctx, actualTy);
          const d = ctx.lowerLayout(actualTy);
          const lv = ctx.nextTmp("__tl_");
          const rv = ctx.nextTmp("__tr_");
          ctx.emitLine(`${d.cTypeName} ${lv} = ${actualExpr}; ${d.cTypeName} ${rv} = ${exp.expr};`);
          ctx.emitLine(`bool __eq = ${eqFn}(&${lv}, &${rv});`);
          ctx.emitLine(`if (!__eq) { *out_fail = "assertion value mismatch"; }`);
          emitScopeExitDrops(ctx, 0);
          ctx.emitLine(`/*__JN_CLEANUP_POP__*/`);
          ctx.emitLine(`return __eq;`);
        }
      }
    } finally {
      ctx.activeFn = prevFn;
    }

    finalizeFunctionDef(ctx, `static bool ${fnName}(const char** out_fail)`, fnState);

    const nameLit = cStringLiteral(tc.name);
    runnerCalls.push(
      `  {`,
      `    jmp_buf __tbuf;`,
      `    const char* __fail_msg = NULL;`,
      `#if JENNY_RT_AUDIT_ALLOC`,
      `    size_t __before_allocs = __jn_audit_live_allocs();`,
      `#endif`,
      `    __jn_test_trap_begin(&__tbuf);`,
      `    if (setjmp(__tbuf) == 0) {`,
      `      bool __ok = ${fnName}(&__fail_msg);`,
      `      __jn_test_trap_end();`,
      `#if JENNY_RT_AUDIT_ALLOC`,
      `      size_t __after_allocs = __jn_audit_live_allocs();`,
      `      if (__ok && __after_allocs != __before_allocs) {`,
      `        __ok = false; __fail_msg = "memory leak detected"; __jn_audit_dump_leaks();`,
      `      }`,
      `#endif`,
      `      if (__ok) { __pass += 1; printf("PASS %s\\n", ${nameLit}); }`,
      `      else { __fail += 1; printf("FAIL %s %s\\n", ${nameLit}, __fail_msg != NULL ? __fail_msg : "failed"); }`,
      `    } else {`,
      `      __jn_test_trap_end();`,
      `      const char* __fc = __jn_fault_code_name(__jn_current_domain()->last_fault.code);`,
      `      __fail += 1;`,
      `      printf("FAIL %s fault(%s)\\n", ${nameLit}, __fc);`,
      `    }`,
      `  }`,
    );
  });

  const mainLines: string[] = [
    `int main(void) {`,
    `  __jn_error_registry_set(__jn_error_registry, __jn_error_registry_count);`,
    `  int __pass = 0, __fail = 0;`,
    ...runnerCalls,
    `  printf("SUMMARY pass=%d fail=%d total=%d\\n", __pass, __fail, __pass + __fail);`,
    ...emitAuditCheckSnippet("tests"),
    `  return __fail == 0 ? 0 : 1;`,
    `}`,
  ];
  ctx.bufEntry.push(mainLines.join("\n"));
}
