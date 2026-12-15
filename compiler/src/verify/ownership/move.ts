// ============================================================================
// verify/ownership/move —— Layer 4：位置移交（ownPlace）、复制、可写性校验与返回值消费
// DAG 拓扑：Layer 4 → context, origin, freeze（向下求值经显式形参 evalExpr，零回边）
// 预留扩展 Seam：M0.3.1 P39-2（yield own）消费移交与残余析构集中落于本模块。
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { CoreType } from "../../core/types.ts";
import { type BcExpr, type BcStmt, armTailExpr } from "../borrow_cfg/ir.ts";
import { isStrongGcCore, pathCrossesGcEdge } from "../gc/gc_ownership.ts";
import { exactGatedOwnerOfTypeExpr, skip } from "../skip_audit.ts";
import { autoDeref, ARENA_MUT, ARENA_MUT_SLICE, ARENA_READ, ARENA_SLICE, ARENA_STR, GUARD_MUT, GUARD_READ, HANDLE_OWN, HANDLE_WEAK, elemType, hasCustomDrop, isExclusiveViewCore, named, peelNullable, selectOperator } from "../borrow_cfg/types.ts";
import { emitLocalArenaEscapeIfUnmoved, isArenaPtrType } from "../arena/index.ts";
import { E0106, E0201, E0202, E0205, E0208, E0211, E0214, E0219, W0203, type Binding, type Place, isWhole, type EvalExpr, type OwnershipCtx, arenaEmit, bindingStorage, deferredIn, err, gcCrossesEdge, isViewTy, isDynTy, toDyn, heapUnbox, isPlaceExpr, classify, fieldType, lookup, bindLabel, isBuiltinAsSliceCall, hasSingleSliceIndexInChain, rootPath, hasProjection, peelOwn, ownMoves, markMoved, notePlaceFailEdges, noteErasure, claimTemp, tyOf, isRangeIndex, indexOpCall, pureViewTy } from "./context.ts";
import { r4LocalsOf, noteFenceReturn, checkRetView, guardFlowOut, originSet } from "./origin.ts";
import { arenaDomainLockHit, frozenHit, noteStmtHook, stmtHookBlocks, checkFrozen, exclusivePlace, guardLockHit } from "./freeze.ts";

/**
 * 显式写出的 `own` 落在不会移交的对象上（TrivialCopy / 视图 / 临时值）：空操作，报 W0203，调用方改走“不带 own”的路径——
 * 值照常复制或原地构造，具名位置仍是 Alive，不记 Moved。返回 true 表示已按空操作处理。
 */
export function redundantOwn(ctx: OwnershipCtx, cur: BcExpr, span: SourceSpan): boolean {
  if (ownMoves(ctx, cur)) return false;
  // S2.4-1 Q2 / E0208：显式写出 `own *g` 或经 `gc` 路径的 `own g.f` 属于禁止的共享拆盒/移出，
  // 须交由 ownPlace 报 E0208，不能降级成 W0203 空操作（core/02 §2.3.1 第 3 条、next/03 §9 第 5 条）
  if (cur.kind === "deref" && isStrongGcCore(tyOf(ctx, cur.inner))) return false;
  if (hasProjection(ctx, cur) && gcCrossesEdge(ctx, cur)) return false;
  // P-30 F.6 #2：`.spun` 展开体中依赖模板类型形参 T 的 `own` 实例化为 TrivialCopy 时豁免 W0203（仍按空操作放行）
  const exempt = ctx.in.w0203ExemptSpans;
  if (exempt !== undefined && exempt.size > 0) {
    const sk = `${span.file}:${span.startLine}:${span.startCol}`;
    const fnName = ctx.fn.curFn?.name ?? "";
    if (exempt.has(sk) || (cur.kind === "ident" && exempt.has(`local:${fnName}:${cur.name}`))) {
      return true;
    }
  }
  err(ctx, W0203, span, `多写的 own：${isPlaceExpr(ctx, cur) ? "可平凡复制的值或视图" : "临时值"}按值传递，不需要 own（空操作，位置之后照常可用）`);
  return true;
}


/**
 * 绑定初始化或赋值右值：own 移交；擦除为栈 dyn / mut dyn 的值按借用求值（叶子上的 `ToDyn`，或去向已是 `dyn` 的按值转发），
 * 纯路径按复制规则，其余只检查内部调用。
 */
export function consumeInit(ctx: OwnershipCtx, evalExpr: EvalExpr, expr: BcExpr, consuming: boolean, destTy: CoreType | null = null): void {
  noteErasure(ctx, expr);
  consumeInitBody(ctx, evalExpr, expr, consuming, destTy);
  // D133：绑定初值、赋值右值、字面量字段 / 元素 / 载荷都是移交位，认领临时值
  claimTemp(ctx, expr);
}


/** P28-R3（含 D363 壳臂尾，设计卡 FC-9）：存储位（含控制流壳臂尾）不得存入 `*p`（p: heap fn）借出的栈闭包视图（E0205） */
function checkStoredHeapFnDeref(ctx: OwnershipCtx, expr: BcExpr): void {
  let x = expr;
  while (x.kind === "own") x = x.inner;
  if (x.kind === "deref") {
    const ot = tyOf(ctx, x.inner);
    if (ot !== null && ot.kind === "star" && ot.inner.kind === "closure") {
      err(ctx, E0205, x.span, "`*p`（p: heap fn）借出的是栈闭包视图，不得绑定存储或赋给更长寿的位置（只能直接作实参，如 call_it(*p)）");
    }
    return;
  }
  if (x.kind === "branch") {
    if (x.valueFromCond === true) checkStoredHeapFnDeref(ctx, x.cond);
    for (const arm of x.arms) {
      const t = armTailExpr(arm);
      if (t !== null) checkStoredHeapFnDeref(ctx, t);
    }
    return;
  }
  if (x.kind === "seq" && x.op === "??") {
    for (const item of x.exprs) checkStoredHeapFnDeref(ctx, item);
    return;
  }
  if (x.kind === "coalesce") {
    checkStoredHeapFnDeref(ctx, x.left);
  }
}


function consumeInitBody(ctx: OwnershipCtx, evalExpr: EvalExpr, expr: BcExpr, consuming: boolean, destTy: CoreType | null): void {
  checkStoredHeapFnDeref(ctx, expr);
  let peeled = peelOwn(ctx, expr);
  // D114：`val y = own x` / `val own y = x` 里多写的 own 是空操作（W0203），按复制处理
  if ((consuming || peeled.owned) && redundantOwn(ctx, peeled.expr, expr.span)) {
    expr = peeled.expr;
    peeled = { owned: false, expr };
    consuming = false;
  }
  if (consuming || peeled.owned) ownPlace(ctx, evalExpr, peeled.expr);
  else if (toDyn(ctx, expr) !== null || (destTy !== null && isDynTy(ctx, peelNullable(destTy)))) {
    // P-38 规则 3 #14：已有 `mut dyn` 转发（无 ToDyn，DO-2）要求源绑定 Alive（堵死 D369 Q01/Q01c/Q01d）
    if (toDyn(ctx, expr) === null && isExclusiveViewCore(destTy ?? tyOf(ctx, expr)) && rootPath(ctx, expr) !== null) {
      checkFrozen(ctx, expr, expr.span, "独占视图重借");
    }
    evalExpr(expr);
  }
  // 用户下标算符与区间切片都不是普通元素位置复制，转 checkExpr 处理调用实参 / 区间切片视图检查
  else if (expr.kind === "index" && (indexOpCall(ctx, expr) !== null || isRangeIndex(ctx, expr))) evalExpr(expr);
  else if (rootPath(ctx, expr) !== null) {
    // P-38 规则 3 #1 / #5：独占视图重借或后代回写（`val m2: mut []T = m`、`cur = t`）要求源绑定 Alive（含 C-B1）
    if (isExclusiveViewCore(destTy ?? tyOf(ctx, expr))) {
      checkFrozen(ctx, expr, expr.span, "独占视图重借");
    }
    copyPlace(ctx, evalExpr, expr);
  }
  else if (hasSingleSliceIndexInChain(ctx, expr)) copyTempSliceIndex(ctx, evalExpr, expr);
  else evalExpr(expr, "value", destTy);
}


/** 设计卡 FC-6（D335 验收确认 #1）：内联切片单元素下标 `outer.as_slice()[0]` 按值读取非 Copy 元素时与 `r[0]` / `outer[0]` 一致报 E0211 */
function copyTempSliceIndex(ctx: OwnershipCtx, evalExpr: EvalExpr, e: BcExpr): void {
  evalExpr(e);
  const ty = tyOf(ctx, e);
  if (ty === null || heapUnbox(ctx, e)) return;
  if (classify(ctx, ty) === "unique") {
    err(ctx, E0211, e.span, "不能从切片下标隐式复制 UniqueMove 元素（请先借用使用或显式 clone）");
  }
}


/**
 * 产值消费位统一求值入口（台账 D342，设计卡 FC-1 / FC-3 / FC-4 / FC-5 / FC-7 / FC-8）：
 * 覆盖非返回控制流壳臂尾、`catch` 成功边、`??` 两侧与 `coalesce` 左侧。
 * 对 `own` 走 `checkExpr` 保留 `noteTemp` 供外层 `fwd` 认领（借用位语句末析构、移交位认领）；
 * 对未写 `own` 的具名位置走 `copyPlace`（UniqueMove 报 E0211 / `gc` 报 E0208；TrivialCopy / SharedValue / 视图 / `dyn` 放行）。
 */
export function evalProducedValue(ctx: OwnershipCtx, evalExpr: EvalExpr, expr: BcExpr, expectedTy: CoreType | null = null): void {
  if (expr.kind === "branch") {
    evalExpr(expr, "value", expectedTy);
    return;
  }
  let peeled = peelOwn(ctx, expr);
  if (peeled.owned && redundantOwn(ctx, peeled.expr, expr.span)) {
    expr = peeled.expr;
    peeled = { owned: false, expr };
  }
  if (peeled.owned) {
    evalExpr(expr, "value", expectedTy);
    return;
  }
  if (toDyn(ctx, expr) !== null) {
    evalExpr(expr, "value", expectedTy);
    return;
  }
  if (expr.kind === "index" && (indexOpCall(ctx, expr) !== null || isRangeIndex(ctx, expr))) {
    evalExpr(expr, "value", expectedTy);
    return;
  }
  if (rootPath(ctx, expr) !== null) {
    const effTy = expectedTy !== null ? peelNullable(expectedTy) : tyOf(ctx, expr);
    if (isExclusiveViewCore(effTy)) {
      checkFrozen(ctx, expr, expr.span, "独占视图重借");
    }
    copyPlace(ctx, evalExpr, expr);
    noteStmtHook(ctx, expr);
    noteErasure(ctx, expr);
    return;
  }
  if (hasSingleSliceIndexInChain(ctx, expr)) {
    copyTempSliceIndex(ctx, evalExpr, expr);
    noteStmtHook(ctx, expr);
    noteErasure(ctx, expr);
    return;
  }
  evalExpr(expr, "value", expectedTy);
}


/** `return` / `raise` 壳臂尾统一入口（台账 D342，设计卡 FC-2 / FC-9）：复用 `checkReturnConsume`，避免与外层叠报 */
export function checkReturnArmTail(ctx: OwnershipCtx, evalExpr: EvalExpr, value: BcExpr, isRaise: boolean): void {
  if (value.kind === "branch") {
    evalExpr(value, isRaise ? "raise" : "ret", isRaise ? null : ctx.fn.curRet);
    return;
  }
  noteErasure(ctx, value);
  if (!isRaise && ctx.fn.curFn !== null) {
    emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), value.span, "return", r4LocalsOf(ctx, value), ctx.fn.movedOutLocalArenas);
  }
  if (!isRaise && value.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) {
    evalExpr(value);
    return;
  }
  checkReturnConsume(ctx, evalExpr, value, value.span, isRaise);
}


export function checkReturn(ctx: OwnershipCtx, evalExpr: EvalExpr, value: BcExpr | null, span: SourceSpan, skipView = false, isRaise = false): void {
  if (value === null) return;
  noteErasure(ctx, value);
  // P35-R4：局部必死 BumpArena 产物经 return 离开当前函数 → E0322（分支壳由各臂尾与 catch 成功边各查一次，防叠报，设计卡 FC-9）
  if (value.kind !== "branch" && !isRaise && ctx.fn.curFn !== null) {
    emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), span, "return", r4LocalsOf(ctx, value), ctx.fn.movedOutLocalArenas);
  }
  if (value.kind !== "branch") guardFlowOut(ctx, value, span, true, 0);
  // S2.1b-2 O2：branch 值先求值（去向 ret / raise）——臂内绑定的来源在臂作用域内算好再溯源；求值只此一次
  if (value.kind === "branch") {
    evalExpr(value, isRaise ? "raise" : "ret", isRaise ? null : ctx.fn.curRet);
    if (!isRaise) noteFenceReturn(ctx, value, span);
    if (!skipView) checkRetView(ctx, value, span);
    return;
  }
  // 围栏 guard 经 return 带出（next/05 §5.2，结构设计卡 §2.6 第 1 行）报 E0227；返回值的其余检查照常（如栈闭包离开本次调用的 E0205）。
  // 只有围栏取值叶子 `return v[i]` 不再按拥有值移交判：那是取 guard，不是把元素移出容器，不叠 E0211
  // `raise` 不是流出点：错误载荷只能是平凡值，装 guard 的错误类型在声明处已报 E0217（core/04，设计卡 §6.1）
  if (!isRaise && noteFenceReturn(ctx, value, span) && value.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) {
    evalExpr(value);
    return;
  }
  if (!skipView) checkRetView(ctx, value, span);
  checkReturnConsume(ctx, evalExpr, value, span, skipView);
}


/** 顶层 `return`/`raise` 与返回壳臂尾共用的所有权消费判定唯一入口（core/02 §3.1 第 4 条，设计卡 FC-2） */
function checkReturnConsume(ctx: OwnershipCtx, evalExpr: EvalExpr, value: BcExpr, span: SourceSpan, skipView: boolean): void {
  const peeled = peelOwn(ctx, value);
  if (peeled.owned) {
    if (!redundantOwn(ctx, peeled.expr, value.span)) {
      ownPlace(ctx, evalExpr, peeled.expr);
      return;
    }
    value = peeled.expr; // D114：多写的 own 是空操作（W0203），按不带 own 的 return 处理
  }
  // S1.3 B1：视图返回（含 `T → dyn` 隐式擦除）是借用/视图转发，不是拥有值移交；
  // 无约束泛型 `T?` / `T ! E` 亦使 `isViewTy(rt)` 为真，对直接解包整绑定（非 `await`、非 `ToDyn` 擦除）
  // 复用下方整绑定返回判定（拥有 unique/shared 移交、非拥有报 E0211、保留 D133 失败边）
  const rt = ctx.fn.curRet;
  if (!skipView && isViewTy(ctx, rt)) {
    if (
      value.kind === "unwrap" &&
      value.await !== true &&
      toDyn(ctx, value) === null &&
      (value.inner.kind === "ident" || value.inner.kind === "self")
    ) {
      const upath = rootPath(ctx, value);
      if (upath !== null && isWhole(upath)) {
        returnWholeBinding(ctx, value, upath, span);
        return;
      }
    }
    evalExpr(value, "value", rt);
    return;
  }
  // 用户下标算符与区间切片：返回的是调用/视图结果，不是容器。先走 checkExpr，避免 rootPath 把 `p[own v]` 或 `d.xs[0..1]` 当成容器位置。
  if (value.kind === "index" && (indexOpCall(ctx, value) !== null || isRangeIndex(ctx, value))) {
    evalExpr(value, "value", rt);
    return;
  }
  // D97：`return p`（`p: heap T`，返回类型 `T`）是隐式脱壳，叶子上已报 E0216；不再按“返回借用的拥有值”追加 E0211
  if (heapUnbox(ctx, value)) {
    evalExpr(value, "value", rt);
    return;
  }
  const path = rootPath(ctx, value);
  // `return *p` 是按值读取解引用结果（TrivialCopy 按位复制、SharedValue retain、UniqueMove 需 own / 经 gc 报 E0208），
  // 不应按整绑定 `p` 走“移交/返回借用绑定”分支
  if (path !== null && isWhole(path) && value.kind !== "deref") {
    returnWholeBinding(ctx, value, path, span);
    return;
  }
  // S1.6 B1：return 字段 / 下标位置 / 显式解引用按 copyPlace 判（TrivialCopy/SharedValue 合法复制，UniqueMove 走 E0211/E0208）
  if (path !== null && (hasProjection(ctx, value) || value.kind === "deref")) {
    copyPlace(ctx, evalExpr, value);
    return;
  }
  if (path === null && hasSingleSliceIndexInChain(ctx, value)) {
    copyTempSliceIndex(ctx, evalExpr, value);
    return;
  }
  evalExpr(value);
}


export function checkYield(ctx: OwnershipCtx, evalExpr: EvalExpr, value: BcExpr, span: SourceSpan): void {
  const fn = ctx.fn.curFn;
  const isConsuming = fn?.iterConsuming === true;
  const isBinary = fn?.iterBinary === true;
  const recordYieldOrigin = (expr: BcExpr, expectedTy: CoreType | null): void => {
    if (ctx.state.curImpl === null) return;
    const t = expectedTy ?? tyOf(ctx, expr);
    if (!isViewTy(ctx, t) && !isDynTy(ctx, t) && toDyn(ctx, expr) === null) return;
    const org = originSet(ctx, expr, true).org;
    for (const tok of org) {
      if (tok === "static" || tok.startsWith("in:") || tok.startsWith("place:")) {
        ctx.state.curImpl.ret.add(tok);
      } else {
        ctx.state.curImpl.ret.add("iter_local");
      }
    }
  };

  if (!isConsuming) {
    // 借用 iter fn：禁止 yield own；借出元素不消费宿主
    const checkBorrowElem = (e: BcExpr, elemTy: CoreType | null): void => {
      if (e.kind === "own") {
        err(ctx, E0211, e.span, "借用 `iter fn` 体内禁止写 `yield own`（请去掉 `own` 直接借出元素，或改写为消费式 `iter fn (own self)`）");
        evalExpr(e.inner);
        recordYieldOrigin(e.inner, elemTy);
        return;
      }
      const path = rootPath(ctx, e);
      if (path !== null) {
        notePlaceFailEdges(ctx, e);
        noteMoved(ctx, path, e.span);
        exclusivePlace(ctx, e, e.span);
        const walkIdx = (x: BcExpr): void => {
          if (x.kind === "index") {
            walkIdx(x.target);
            evalExpr(x.index);
          } else if (x.kind === "field") {
            walkIdx(x.target);
          } else if (x.kind === "deref" || x.kind === "unwrap") {
            walkIdx(x.inner);
          }
        };
        walkIdx(e);
      } else {
        evalExpr(e);
      }
      recordYieldOrigin(e, elemTy);
    };
    if (isBinary && value.kind === "seq" && value.op === undefined && value.exprs.length === 2) {
      const retItems = ctx.fn.curRet?.kind === "tuple" ? ctx.fn.curRet.items : [];
      checkBorrowElem(value.exprs[0]!, retItems[0] ?? null);
      checkBorrowElem(value.exprs[1]!, retItems[1] ?? null);
    } else {
      checkBorrowElem(value, ctx.fn.curRet);
    }
    claimTemp(ctx, value);
    return;
  }

  // 消费式 iter fn (own self)（P-23b §3.2.2 #2）：
  // 具名 UniqueMove / SharedValue / 无约束泛型位置须写 yield own（漏写报 E0211）；
  // 具体 TrivialCopy / 视图 / 右值临时值（含 (own a, own b)）写 yield expr（多写外层 own 报 W0203）
  const peeled = peelOwn(ctx, value);
  if (peeled.owned) {
    if (redundantOwn(ctx, peeled.expr, value.span)) {
      consumeInit(ctx, evalExpr, peeled.expr, false, ctx.fn.curRet);
    } else {
      ownPlace(ctx, evalExpr, peeled.expr);
    }
    recordYieldOrigin(peeled.expr, ctx.fn.curRet);
  } else if (isPlaceExpr(ctx, value) && ownMoves(ctx, value)) {
    const path = rootPath(ctx, value);
    if (path !== null) noteMoved(ctx, path, value.span);
    err(ctx, E0211, span, "消费式 `iter fn` 中产出具名 `UniqueMove` / `SharedValue` 或未约束泛型位置须显式写 `yield own <place>`");
    recordYieldOrigin(value, ctx.fn.curRet);
  } else {
    consumeInit(ctx, evalExpr, value, false, ctx.fn.curRet);
    recordYieldOrigin(value, ctx.fn.curRet);
  }
  claimTemp(ctx, value);
}


/** `return o` / `return o?` 共用整绑定返回消费逻辑：拥有 unique/shared 移交、非拥有报 E0211，并保留 D133 失败边 */
function returnWholeBinding(ctx: OwnershipCtx, value: BcExpr, path: Place, span: SourceSpan): void {
  const b = lookup(ctx, path.name);
  if (b === null) return;
  if (b.state === "moved") {
    err(ctx, E0201, span, `绑定 ${path.name} 已移交，不能返回`);
    return;
  }
  const st = bindingStorage(ctx, b);
  if (st === "unique" || st === "shared") {
    if (!b.owned) {
      err(ctx, E0211, span, `不能把借用的 ${bindLabel(ctx, path.name, b.isStatic)} 当作拥有值返回`);
      return;
    }
    markMoved(ctx, b);
  }
  notePlaceFailEdges(ctx, value);
}


export function noteMoved(ctx: OwnershipCtx, path: Place, span: SourceSpan): void {
  const b = lookup(ctx, path.name);
  if (b !== null && b.state === "moved") {
    err(ctx, E0201, span, `绑定 ${path.name} 已移交，不能再使用`);
  } else if (b !== null && partialMoved(ctx, b, path.fields)) {
    err(ctx, E0201, span, `${path.name} 的字段已移出，不能再整体使用该路径（部分移出，core/02 §3.4 第 5 条）`);
  }
}


/** 路径与已移出字段相交：路径本身或其前缀已移出，或路径是已移出字段的宿主（整体使用）。 */
function partialMoved(ctx: OwnershipCtx, b: Binding, fields: readonly string[]): boolean {
  if (b.movedFields === undefined || b.movedFields.size === 0) return false;
  const key = fields.join(".");
  for (const m of b.movedFields) {
    if (key === "" || key === m || key.startsWith(`${m}.`) || m.startsWith(`${key}.`)) return true;
  }
  return false;
}


export function copyPlace(ctx: OwnershipCtx, evalExpr: EvalExpr, e: BcExpr): void {
  const path = rootPath(ctx, e);
  if (path === null) {
    evalExpr(e);
    return;
  }
  notePlaceFailEdges(ctx, e);
  const b = lookup(ctx, path.name);
  if (b === null) return;
  if (b.state === "moved") {
    err(ctx, E0201, e.span, `绑定 ${bindLabel(ctx, path.name, b.isStatic)} 已移交，不能再复制`);
    return;
  }
  if (partialMoved(ctx, b, path.fields)) {
    err(ctx, E0201, e.span, `${bindLabel(ctx, path.name, b.isStatic)} 的字段已移出，不能再读取该路径（部分移出）`);
    return;
  }
  exclusivePlace(ctx, e, e.span); // C3.3 M5：mut dyn 独占借用期禁只读复制（E0106）
  const ty = tyOf(ctx, e);
  // 位置类型解析不到就判不了 unique 移动（E0211）：经 skip() 记能力缺口，不静默返回（docs/tests/2026-11-10_s2_1b_stage_recheck.md §4，S2.1c T2）
  if (ty === null) { skip("E0211-copy", "capability", `${e.span.file}:${e.span.startLine}`); return; }
  if (heapUnbox(ctx, e)) return; // D97：隐式脱壳已在叶子上报 E0216
  if (classify(ctx, ty) === "unique") {
    const label = bindLabel(ctx, path.name, b.isStatic);
    const where0 = path.fields.length > 0 ? `${label}.${path.fields.join(".")}` : label;
    const where = e.kind === "deref" ? `*${where0}` : where0; // P-28：显式解引用的整值读取
    if (gcCrossesEdge(ctx, e)) {
      err(ctx, E0208, e.span, `不能经共享托管路径按值读出 UniqueMove 值 ${where}（core/02 §2.3.1 第 4 条）`);
    } else {
      err(ctx, E0211, e.span, `不能隐式复制 ${where}。UniqueMove 需要 own${e.kind === "deref" ? "（拆盒写 own *p；只读借用直接传 foo(*p)）" : ""}`);
    }
  }
}


/** 被拆字段的那个结构体。`b.ptr` 看 b，`b.inner.ptr` 看 inner。 */
function tornTypeName(ctx: OwnershipCtx, b: Binding, fields: readonly string[]): string | null {
  if (fields.length === 0 || b.ty === null) return null;
  let ty: CoreType | null = b.ty;
  for (const f of fields.slice(0, -1)) {
    if (ty === null) return null;
    ty = fieldType(ctx, ty, f);
  }
  if (ty === null) return null;
  return named(autoDeref(ty));
}


export function ownPlace(ctx: OwnershipCtx, evalExpr: EvalExpr, e: BcExpr): void {
  let cur = e;
  while (cur.kind === "own") cur = cur.inner;
  // P-28：`own *e`——guard（`borrow T` / `borrow(mut) T`）只持表项的借用锁，不拥有表内对象，`own *g` 会把对象移出句柄表：E0211
  // （与经 guard 调 own self 方法同口径，core/02 §2.5 第 7 条）；更新整值请写 `*g = rhs`。`heap T` 才是消费式拆盒，走下面的拥有绑定判定
  if (cur.kind === "deref") {
    const ot = tyOf(ctx, cur.inner);
    if (ot !== null && ot.kind === "name" && (ot.name === GUARD_READ || ot.name === GUARD_MUT)) {
      err(ctx, E0211, cur.span, "guard 不拥有表项对象（只持借用锁），own *g 会把对象移出句柄表；更新整值请写 *g = rhs（core/02 §2.5 第 7 条）");
      return;
    }
    // S2.4-1 Q2（core/02 §2.3.1 第 3 条）：`own *g`（含 `for own x in own *g`、模式载荷标 `own`）报 E0208
    if (isStrongGcCore(ot)) {
      err(ctx, E0208, cur.span, "不能对共享托管引用 `*g` 执行 `own` 拆盒移出（共享宿主不可拆盒，core/02 §2.3.1）");
      return;
    }
  }
  // S2.4-1 E0208（next/03 §9 第 5 条）：`own` 的操作数路径经过 `gc` 引用且为字段/下标投影，在 !b.owned 之前优先报 E0208
  if (hasProjection(ctx, cur) && gcCrossesEdge(ctx, cur)) {
    err(ctx, E0208, cur.span, "不能从经 `gc` 路径到达的共享宿主单独 `own` 移出字段或元素（next/03 §9 第 5 条）");
    return;
  }
  const path = rootPath(ctx, cur);
  if (path === null) {
    evalExpr(cur);
    return;
  }
  notePlaceFailEdges(ctx, cur);
  const b = lookup(ctx, path.name);
  if (b === null) return;
  if (b.state === "moved") {
    err(ctx, E0201, cur.span, `绑定 ${bindLabel(ctx, path.name, b.isStatic)} 已移交，不能再 own`);
    return;
  }
  if (!b.owned) {
    const label = bindLabel(ctx, path.name, b.isStatic);
    err(ctx, E0211, cur.span, b.deferredOwn === true
      ? `绑定 ${label} 在守卫 / && 右侧里只是借用，没有可移交的所有权：own 绑定要等该臂被选中（整个条件为真）之后才移出（core/02 §4.3）`
      : `绑定 ${label} 只是借用，没有可移交的所有权`);
    return;
  }
  // E0219：drop 钩子里禁整体消费 self（core/02 §3.4 第 5 条；字段级拆出属 E0214 豁免）
  if (ctx.fn.inDrop && path.name === "self" && isWhole(path)) {
    err(ctx, E0219, cur.span, "drop 钩子里不能整体消费 self");
    return;
  }
  // C3.3：冻结位置禁 own（core/03 §3.2、core/02 §4.1）
  if (frozenHit(ctx, b, path.fields, path.indexed) !== null || stmtHookBlocks(ctx, b)) {
    err(ctx, E0202, cur.span, `位置 ${path.name} 被冻结，冻结期禁 own`);
    return;
  }
  // 主柄位置锁（next/05 §3.5 第 3 条）：存活的 guard 锁着该路径或它的持有前缀时，`own` 移交与 `drop` 必然销毁或移走主柄
  const lockedBy = guardLockHit(ctx, b, path.fields);
  if (lockedBy !== null) {
    err(ctx, E0202, cur.span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 被存活的 guard ${lockedBy} 锁定（主柄位置锁 / rcheck 围栏锁），guard 存活期间禁 own 移交 / drop（next/05 §3.5、§4.2）`);
    return;
  }
  // S2.3-1a：同一函数内派生借用存活期间 drop / own 域所有者 `BumpArena` 或其任意持有前缀（如 `drop h`、`own h`）→ E0202（next/04 §4.2）
  if (!path.indexed) {
    const arenaLockedBy = arenaDomainLockHit(ctx, b, path.fields);
    if (arenaLockedBy !== null) {
      err(ctx, E0202, cur.span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 仍有存活的 arena 派生借用 ${arenaLockedBy}，派生借用存活期间禁 drop / own 销毁所属 BumpArena（next/04 §4.2）`);
      return;
    }
  }
  if (hasProjection(ctx, cur)) {
    // 宿主类型含 deferred 构造器（gc / shared / raw，CoreType 记 unknown）：字段移出的规则归各域（如 next/03 §9 第 5 条
    // 的 E0208），未放开前按 gated 免报（core/01 §1.4 第 5 条例外；与 E0221 的未知片段同口径）
    if (deferredIn(b.ty)) {
      const owner = exactGatedOwnerOfTypeExpr(cur.src?.ty) ?? "S2.4–S4.1";
      skip("E0214", "gated", `${cur.span.file}:${cur.span.startLine} [${owner}：延期存储域宿主的字段移出，随对应切片放开补类型]`);
      return;
    }
    const dropName = tornTypeName(ctx, b, path.fields);
    const inside = ctx.fn.inDrop && dropName === ctx.fn.selfType;
    const tornTy = tyOf(ctx, cur);
    if (tornTy !== null && hasCustomDrop(ctx.in.model, tornTy) && !inside) {
      err(ctx, E0214, cur.span, `不能从 ${path.name} 拆出字段。该类型有自定义 drop`);
    } else if (!inside && classify(ctx, tyOf(ctx, cur)) === "unique") {
      // S1.6 B1（core/02 §3.2–§3.3 F1）：结构性活位置禁止单独 own，全类型生效；只约束 UniqueMove 位置
      err(ctx, E0214, cur.span, `不能单独移出 ${path.name} 的结构性位置：移出后留下类型层面不可表示的空洞。请整体 own 宿主，或改用 T? 字段配合 .take()`);
    }
    // 字段级 own 不把根标成 Moved：合法形态只剩 drop 钩子内拆字段与非 UniqueMove 位置。
    if (inside) {
      if (partialMoved(ctx, b, path.fields)) {
        err(ctx, E0201, cur.span, `${path.name}.${path.fields.join(".")} 已移出，不能再 own`);
      } else if (classify(ctx, tyOf(ctx, cur)) !== "trivial") {
        (b.movedFields ??= new Set()).add(path.fields.join("."));
      }
    }
    return;
  }
  if (bindingStorage(ctx, b) === "trivial") return;
  markMoved(ctx, b);
}


export function alreadyMoved(ctx: OwnershipCtx, e: BcExpr): boolean {
  const path = rootPath(ctx, e);
  if (path === null) return false;
  const b = lookup(ctx, path.name);
  return b !== null && (b.state === "moved" || partialMoved(ctx, b, path.fields));
}


function isReadGuardTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null) return false;
  const t = peelNullable(ty);
  return t.kind === "name" && t.name === GUARD_READ;
}


/**
 * 位置可写性的唯一判定入口（core/02 §3.5、next/05 §4.1、P-38）：
 * 统一承接赋值、PlaceCall 后置路径、`mut` 实参、`mut self` 接收者（含 `@operator("[]=")`）、`mut dyn` 擦除与 `mut` 闭包捕获。
 * P-38：`[]T` 恒只读禁写元素；`mut []T` 允许经 `val`/`var` 绑定直接写元素或取单元素 `mut`（整绑定重绑/整体 `mut` 交出仍需 `var`/`mut`）。
 * 返回 null 表示可写，否则返回 E0106 诊断文案。
 */
function placeWriteError(ctx: OwnershipCtx, 
  target:
    | { readonly kind: "assign"; readonly stmt: Extract<BcStmt, { kind: "assign" }> }
    | { readonly kind: "placeCall"; readonly placeCall: NonNullable<Extract<BcStmt, { kind: "assign" }>["placeCall"]> }
    | { readonly kind: "mut_use"; readonly expr: BcExpr; readonly fallback: string; readonly mutSelfRecv?: boolean },
): string | null {
  if (target.kind === "placeCall") {
    // FC-6：检查 `h.get_mut()?.s[0] = v` / `s.get_mut()?[0] = v` 经写 guard 之后的后置路径是否穿透只读切片/只读视图或只读 guard
    const rt = tyOf(ctx, target.placeCall.recv);
    const peeled = rt !== null ? peelNullable(rt) : null;
    let ty: CoreType | null =
      peeled !== null && peeled.kind === "name" && (peeled.name === HANDLE_OWN || peeled.name === HANDLE_WEAK || peeled.name === ARENA_MUT)
        ? (peeled.args[0] ?? null)
        : peeled !== null && peeled.kind === "name" && peeled.name === ARENA_MUT_SLICE
          ? { kind: "slice", mutable: true, elem: peeled.args[0] ?? { kind: "unknown" } }
          : null;
    const after = target.placeCall.afterPath;
    for (let i = 0; i < after.length; i++) {
      if (isReadGuardTy(ctx, ty)) return "不能经只读 guard 写入（写要 borrow(mut) T，next/05 §4.1）";
      if (ty !== null) {
        const pk = peelNullable(ty);
        if (pk.kind === "slice" && pk.mutable !== true) {
          return "只读切片 `[]T` 不可写元素；请改用 `mut []T`（或 `.as_mut_slice()`）";
        }
        if (i > 0 && pureViewTy(ctx, ty) && !isExclusiveViewCore(ty)) {
          return "不能经只读视图字段写入（视图类型默认只读，core/02 §3.5）";
        }
      }
      const seg = after[i]!;
      ty = ty === null ? null : seg.kind === "field" ? fieldType(ctx, ty, seg.name) : elemType(ty);
    }
    return null;
  }

  let base: string;
  let steps: readonly ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[];
  let indexed: boolean;
  let deref: boolean;
  if (target.kind === "assign") {
    base = target.stmt.base;
    steps = target.stmt.path;
    indexed = target.stmt.indexed;
    deref = target.stmt.deref === true;
  } else {
    const collected: ({ readonly kind: "field"; readonly name: string } | { readonly kind: "index" })[] = [];
    let idxSeen = false;
    let derefSeen = false;
    let cur = target.expr;
    for (;;) {
      if (cur.kind === "field") {
        collected.unshift({ kind: "field", name: cur.name });
        cur = cur.target;
      } else if (cur.kind === "index") {
        const ix = cur.index.kind === "seq" && cur.index.exprs.length === 1 ? cur.index.exprs[0]! : cur.index;
        const isRange = ix.kind === "struct" && (ix.typeName === "Range" || ix.typeName === "RangeInclusive");
        if (!isRange) {
          collected.unshift({ kind: "index" });
          idxSeen = true;
        }
        cur = cur.target;
      } else if (cur.kind === "unwrap") {
        cur = cur.inner;
      } else if (cur.kind === "deref") {
        derefSeen = true;
        cur = cur.inner;
      } else break;
    }
    if (
      target.mutSelfRecv === true &&
      cur.kind === "call" &&
      cur.callee.kind === "field" &&
      cur.callee.name === "get_mut" &&
      cur.args.length === 0
    ) {
      const rt = tyOf(ctx, cur.callee.target);
      const peeled = rt !== null ? peelNullable(rt) : null;
      if (peeled !== null && peeled.kind === "name") {
        if (peeled.name === ARENA_READ || peeled.name === ARENA_SLICE || peeled.name === ARENA_STR) {
          return null;
        }
        let ty: CoreType | null = null;
        let startIdx = 0;
        if (peeled.name === HANDLE_OWN || peeled.name === HANDLE_WEAK || peeled.name === ARENA_MUT) {
          ty = peeled.args[0] ?? null;
        } else if (peeled.name === ARENA_MUT_SLICE && collected.length > 0 && collected[0]!.kind === "index") {
          ty = peeled.args[0] ?? null;
          startIdx = 1;
        } else {
          return target.fallback;
        }
        for (let i = startIdx; i < collected.length; i++) {
          if (isReadGuardTy(ctx, ty)) {
            return "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
          }
          if (i > startIdx && ty === null) {
            return "临时 get_mut()? 投影路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝";
          }
          if (ty !== null) {
            const pk = peelNullable(ty);
            if (pk.kind === "slice" && pk.mutable !== true) {
              return "只读切片 `[]T` 不可写元素；请改用 `mut []T`（或 `.as_mut_slice()`）";
            }
            if (i > startIdx && pureViewTy(ctx, ty) && !isExclusiveViewCore(ty)) {
              return "不能经只读视图字段写入（视图类型默认只读，core/02 §3.5）";
            }
          }
          const seg = collected[i]!;
          if (ty === null) {
            return "临时 get_mut()? 接收者类型推不出，无法确认投影路径是否可写，按保守只读拒绝";
          }
          if (seg.kind === "field") {
            ty = fieldType(ctx, ty, seg.name);
          } else {
            const et = elemType(ty);
            if (et !== null) {
              ty = et;
            } else {
              const baseTy = autoDeref(ty);
              const opGet = selectOperator(ctx.in.model, baseTy, "[]", 2);
              if (opGet !== null) {
                if (selectOperator(ctx.in.model, baseTy, "[]=", 3) === null) return null;
                ty = opGet.ms.sig.ret;
              } else {
                ty = null;
              }
            }
          }
        }
        if (isReadGuardTy(ctx, ty)) {
          return "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
        }
        return null;
      }
    }
    if (cur.kind !== "ident" && cur.kind !== "self") return target.fallback;
    base = cur.kind === "self" ? "self" : cur.name;
    steps = collected;
    indexed = idxSeen;
    deref = derefSeen;
  }

  const b = lookup(ctx, base);
  // FC-1：未解析到当前作用域绑定时失败关闭，不静默放行
  if (b === null) {
    return target.kind === "assign" ? `不能给未知或只读绑定 ${base} 赋值` : target.fallback;
  }
  // 整绑定重绑（`l = other`、`g = other`、`m = other`）只改局部槽本身，不经视图写底层数据
  const isWholeAssign = target.kind === "assign" && steps.length === 0 && !indexed && !deref;
  // 路径是否穿过 `arena` 胖指针间接或穿过 `mut []T` 写元素（`val m: mut []T` 写 `m[i] = v`、`val t: (mut []T, ...)` 写 `t.p0[i] = v` 均合法，但整绑定重绑 `m = ...` 与整体传 `mut m` 仍要求 `var`/`mut`）
  let pathThroughArena = !isWholeAssign && isArenaPtrType(b.ty);
  let pathThroughMutSlice = false;
  if (!isWholeAssign && steps.length > 0) {
    let probeTy: CoreType | null = b.ty;
    for (let i = 0; i < steps.length; i++) {
      if (probeTy === null) break;
      if (isArenaPtrType(probeTy)) pathThroughArena = true;
      const pk = peelNullable(probeTy);
      const seg = steps[i]!;
      if (pk.kind === "slice" && pk.mutable === true && seg.kind === "index") {
        pathThroughMutSlice = true;
      }
      probeTy = seg.kind === "field" ? fieldType(ctx, probeTy, seg.name) : elemType(probeTy);
    }
    if (!pathThroughArena && (deref || (target.kind === "mut_use" && target.mutSelfRecv === true)) && isArenaPtrType(probeTy)) {
      pathThroughArena = true;
    }
  }
  const arenaMutWritable = !isWholeAssign && (b.arenaMutObj === true || pathThroughArena);
  const pathThroughGc = pathCrossesGcEdge(
    b.ty,
    steps,
    deref,
    target.kind === "mut_use" && target.mutSelfRecv === true,
    isWholeAssign,
    (t, f) => fieldType(ctx, t, f),
    elemType,
  );
  // P-38 Q2=A：优先给出只读切片 `[]T` 不可写元素的精准诊断（即便绑定本身是 `val r: []T`）
  if (!isWholeAssign && steps.length > 0 && b.ty !== null) {
    const bPeeled = peelNullable(b.ty);
    if (bPeeled.kind === "slice" && bPeeled.mutable !== true && steps[0]!.kind === "index") {
      return `只读切片 \`[]T\` 不可写元素（绑定 ${base} 是只读视图 \`[]T\`）；请改用 \`mut []T\`（或对数组/Vec 调用 \`.as_mut_slice()\`）`;
    }
  }
  if (!b.mutable && !arenaMutWritable && !pathThroughGc && !pathThroughMutSlice) {
    return target.kind === "assign" ? `不能给只读绑定 ${bindLabel(ctx, base, b.isStatic)} 赋值` : target.fallback;
  }
  if (isWholeAssign) return null;

  if (isReadGuardTy(ctx, b.ty)) {
    return target.kind === "assign"
      ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
      : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
  }

  // 逐段扫描投影路径：检查只读 guard、只读切片 `[]T` 与只读视图字段
  let ty: CoreType | null = b.ty;
  for (let i = 0; i < steps.length; i++) {
    if (isReadGuardTy(ctx, ty)) {
      return target.kind === "assign"
        ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
        : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
    }
    if (ty === null) {
      return i > 0
        ? `位置 ${base} 的路径中间段类型推不出，无法确认是否经过只读视图，按保守只读拒绝`
        : `位置 ${base} 的类型推不出，无法确认投影路径是否可写，按保守只读拒绝`;
    }
    const pk = peelNullable(ty);
    const seg = steps[i]!;
    if (pk.kind === "slice" && pk.mutable !== true && seg.kind === "index") {
      return `只读切片 \`[]T\` 不可写元素（经 ${base} 到达只读视图 \`[]T\`）；请改用 \`mut []T\`（或对数组/Vec 调用 \`.as_mut_slice()\`）`;
    }
    if (i > 0 && pureViewTy(ctx, ty) && !isExclusiveViewCore(ty)) {
      return `不能经复合值 ${base} 中的只读视图字段写入（视图类型默认只读，core/02 §3.5）`;
    }
    if (seg.kind === "field") {
      ty = fieldType(ctx, ty, seg.name);
    } else {
      const et = elemType(ty);
      if (et !== null) {
        ty = et;
      } else {
        const baseTy = autoDeref(ty);
        const opGet = selectOperator(ctx.in.model, baseTy, "[]", 2);
        if (opGet !== null) {
          if (selectOperator(ctx.in.model, baseTy, "[]=", 3) === null) return null;
          ty = opGet.ms.sig.ret;
        } else {
          ty = null;
        }
      }
    }
  }
  if (isReadGuardTy(ctx, ty) && (target.kind === "mut_use" || deref)) {
    return target.kind === "assign"
      ? `不能经只读 guard ${base} 写字段（写要 borrow(mut) T，next/05 §4.1）`
      : "只读 guard `borrow T` 不能作为可写位置（写权限随 borrow(mut) T 的绑定，next/05 §4.1）";
  }
  if (target.kind === "mut_use" && steps.length > 0 && ty !== null && pureViewTy(ctx, ty) && !isExclusiveViewCore(ty)) {
    return `不能把复合值 ${base} 中的只读视图字段作为 mut 交出（视图路径默认只读，core/02 §3.5、S4 选项 a）`;
  }
  return null;
}


/** 位置可写性检查薄包装：不可写即发 E0106 并返回 false */
export function checkPlaceWritable(ctx: OwnershipCtx, 
  target:
    | { readonly kind: "assign"; readonly stmt: Extract<BcStmt, { kind: "assign" }> }
    | { readonly kind: "placeCall"; readonly placeCall: NonNullable<Extract<BcStmt, { kind: "assign" }>["placeCall"]> }
    | { readonly kind: "mut_use"; readonly expr: BcExpr; readonly fallback: string; readonly mutSelfRecv?: boolean },
  span: SourceSpan,
): boolean {
  const writeErr = placeWriteError(ctx, target);
  if (writeErr === null) return true;
  // AF1（P-38）：对 `Vec` / `[N]T` 的 `.as_slice()` 直接作 `mut` 实参或 `mut self` 接收者时，给出改用 `.as_mut_slice()` 的定向建议
  const recipe =
    target.kind === "mut_use" && isBuiltinAsSliceCall(ctx, target.expr)
      ? "as_slice() 返回只读切片 `[]T`；如需可写切片请改用 `.as_mut_slice()`（产出 `mut []T`），并把形参改为 `mut []T`。"
      : undefined;
  err(ctx, E0106, span, writeErr, recipe);
  return false;
}
