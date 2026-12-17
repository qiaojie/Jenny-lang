// ============================================================================
// verify/ownership/call —— Layer 5：调用实参/接收者校验、模态分发与调用后 mut 去向吸收
// DAG 拓扑：Layer 5 → context, origin, freeze, move（向下求值经显式形参 evalExpr，零回边）
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { CoreType, FnSig, ParamMode } from "../../core/types.ts";
import type { BcArg, BcExpr } from "../borrow_cfg/ir.ts";
import { isStrongGcCore } from "../gc/gc_ownership.ts";
import { skip } from "../skip_audit.ts";
import { autoDeref, GUARD_MUT, GUARD_READ, containsGuard, builtinSig, calleeClosureSig, hasCustomDrop, isExclusiveViewCore, peelNullable, resolveBcAssocOwner } from "../borrow_cfg/types.ts";
import { emitArenaTrivialBorrowForbidden, emitLocalArenaEscapeIfUnmoved } from "../arena/index.ts";
import { E0106, E0201, E0211, E0220, E0227, E0348, isWhole, type EvalExpr, type OwnershipCtx, arenaEmit, err, errGcView, gcInvolves, bindingMatchesLoan, isMutSliceExclusiveBuiltin, isViewTy, isMutDynTy, toDyn, fieldType, placeType, lookup, rootPath, ownMoves, notePlaceFailEdges, noteErasure, claimTemp, noteBuiltinDrops, tyOf, effTyOf, warnGuard, variantPayload } from "./context.ts";
import { r4LocalsOf, arenaDomainLocksOfExpr, isFromArenaTrivialObj, absorbDest, callApply, guardSources } from "./origin.ts";
import { provenNonViewExpr, rejectSameRootValue, checkFrozen, exclusivePlace, ownHitsMutReserve, reserveOriginRoots, ownHitsReserve, reserveConflict, reserveAdd, withCallReserve } from "./freeze.ts";
import { redundantOwn, consumeInit, ownPlace, alreadyMoved, checkPlaceWritable } from "./move.ts";

/** 调用签名推不出时，显式写出的 own 实参（含管道降出的 own）照样判围栏 / 句柄 guard 交出（FC-6） */
function noteUnknownSigOwnArgs(ctx: OwnershipCtx, args: readonly BcArg[]): void {
  for (const a of args) if (a.mode === "own" || a.expr.kind === "own") noteGuardOwnArg(ctx, a.expr, a.span);
}


/** 调用后 mut 去向吸收（§3.7 + P-38 规则 3 #8）：同步吸收 Origin、Loan，并在 `mut` 独占视图形参上递增 loanGen */
function applyCallAbsorb(ctx: OwnershipCtx, call: Extract<BcExpr, { kind: "call" }>): void {
  const { dests, destLoans, sig, selfInSig, viaContract } = callApply(ctx, call);
  if (sig === null) return;
  const recv = call.callee.kind === "field" ? call.callee.target : null;
  // P-38 规则 3 #8：传给 `mut s: mut []T` / `mut d: mut dyn` 的实参可能被被调方重绑，先递增其 loanGen
  for (let pIdx = 0; pIdx < sig.params.length; pIdx++) {
    const p = sig.params[pIdx]!;
    if (p.mode !== "mut") continue;
    const argExpr = pIdx === 0 && selfInSig ? recv : call.args[pIdx - (selfInSig ? 1 : 0)]?.expr ?? null;
    if (argExpr === null) continue;
    const path = rootPath(ctx, argExpr);
    if (path === null || !isWhole(path)) continue;
    const b = lookup(ctx, path.name);
    if (b !== null && isExclusiveViewCore(b.ty)) {
      b.loanGen++;
      b.activeGens = new Set([b.loanGen]);
    }
  }
  const allDestNames = new Set<string>([...dests.keys(), ...destLoans.keys()]);
  for (const pname of allDestNames) {
    const pIdx = sig.params.findIndex((p) => p.name === pname);
    if (pIdx < 0) continue;
    const argExpr = pIdx === 0 && selfInSig ? recv : call.args[pIdx - (selfInSig ? 1 : 0)]?.expr ?? null;
    if (argExpr === null) continue;
    const path = rootPath(ctx, argExpr);
    if (path === null) continue;
    const b = lookup(ctx, path.name);
    if (b === null) continue;
    const destTy = path.fields.length > 0 ? placeType(ctx, b, path.fields) : b.ty;
    if (!isViewTy(ctx, destTy)) continue;
    const toks = dests.get(pname) ?? new Set<string>();
    const ltoks = destLoans.get(pname);
    if (toks.size > 0) absorbDest(ctx, b, toks, call.span, viaContract, null, false, ltoks);
    if (ltoks !== undefined) {
      for (const lt of ltoks) {
        if (!bindingMatchesLoan(ctx, b, lt)) b.loan.add(lt);
      }
    }
  }
}


function effective(ctx: OwnershipCtx, arg: BcArg): { mode: ParamMode; expr: BcExpr } {
  let mode = arg.mode;
  let expr = arg.expr;
  if (expr.kind === "own" && mode !== "mut") {
    mode = "own";
    while (expr.kind === "own") expr = expr.inner;
  }
  return { mode, expr };
}


/**
 * P-38 规则 3 #7 / #8 实参检查：
 * - `needCallsiteMut`：仅当形参带 `mut` 模式，或形参为 `mut dyn` 且实参是非独占位置（隐式擦除 `ToDyn(mut: true)`）时要求调用点写 `mut`；
 * - `needExclusive`：形参带 `mut` 模式，或形参类型为 `IsExclusiveView`（`mut []T` / `mut dyn` / 含它们的元组或可空）时须做独占预约与冻结检查。
 */
export function checkArg(
  ctx: OwnershipCtx,
  evalExpr: EvalExpr,
  arg: BcArg,
  param: FnSig["params"][number],
  twoPhaseMut = false,
): void {
  noteErasure(ctx, arg.expr);
  if (arg.mode === "mut" && arg.expr.kind === "own") {
    err(ctx, E0211, arg.span, "同一个实参不能既写 mut 又写 own");
    return;
  }
  const eff = effective(ctx, arg);
  const nested = (): void => {
    if (rootPath(ctx, eff.expr) === null) evalExpr(eff.expr);
  };
  const readArg = (): void => {
    if (reserveConflict(ctx, eff.expr, "read", arg.span)) return;
    evalExpr(eff.expr, "value", param.ty);
    reserveOriginRoots(ctx, eff.expr);
    reserveAdd(ctx, eff.expr, "read");
  };
  const exclusiveViewArg = (): void => {
    const isNullLit = eff.expr.kind === "literal" && eff.expr.lit === "null";
    if (isNullLit) {
      evalExpr(eff.expr);
      return;
    }
    if (alreadyMoved(ctx, eff.expr)) {
      err(ctx, E0201, arg.span, "实参已移交");
      return;
    }
    if (reserveConflict(ctx, eff.expr, "mut", arg.span)) return;
    if (rootPath(ctx, eff.expr) !== null) {
      notePlaceFailEdges(ctx, eff.expr);
      if (checkFrozen(ctx, eff.expr, arg.span, "独占视图传参")) return;
    } else {
      evalExpr(eff.expr, "value", param.ty);
    }
    reserveAdd(ctx, eff.expr, twoPhaseMut ? "reservedMut" : "mut");
  };
  if (param.mode === "own") {
    if (eff.mode !== "mut" && !ownMoves(ctx, eff.expr)) {
      if (eff.mode === "own") redundantOwn(ctx, eff.expr, arg.span);
      noteGuardOwnArg(ctx, eff.expr, arg.span);
      if (isExclusiveViewCore(param.ty)) exclusiveViewArg();
      else readArg();
      claimTemp(ctx, eff.expr);
      return;
    }
    if (eff.mode !== "own") {
      if (alreadyMoved(ctx, eff.expr)) err(ctx, E0201, arg.span, "实参已移交");
      else err(ctx, E0211, arg.span, `调用 own 形参 ${param.name} 必须写 own`);
      nested();
      return;
    }
    ownHitsReserve(ctx, eff.expr, arg.span);
    noteGuardOwnArg(ctx, eff.expr, arg.span);
    ownPlace(ctx, evalExpr, eff.expr);
    claimTemp(ctx, eff.expr);
    reserveOriginRoots(ctx, eff.expr);
    return;
  }
  if (eff.mode === "own") {
    if (alreadyMoved(ctx, eff.expr)) err(ctx, E0201, arg.span, "实参已移交");
    else err(ctx, E0211, arg.span, "own 实参不能传给非 own 形参");
    nested();
    return;
  }
  const argTy = tyOf(ctx, eff.expr);
  const isNullLit = eff.expr.kind === "literal" && eff.expr.lit === "null";
  const paramIsExcl = isExclusiveViewCore(param.ty);
  const argIsExcl = isExclusiveViewCore(argTy);
  const paramIsMutDyn = param.ty !== null && isMutDynTy(ctx, peelNullable(param.ty));
  const needCallsiteMut = param.mode === "mut" || (paramIsMutDyn && !argIsExcl && !isNullLit);
  if (needCallsiteMut) {
    if (toDyn(ctx, eff.expr) !== null && gcInvolves(ctx, eff.expr)) {
      errGcView(ctx, arg.span, "禁止将 `gc` 托管对象或经 `gc` 路径到达的位置擦除为栈 `dyn` / `mut dyn`（请改用 `gc dyn Trait`，next/01 §2.1、G-43）");
      return;
    }
    if (alreadyMoved(ctx, eff.expr)) {
      err(ctx, E0201, arg.span, "实参已移交");
      return;
    }
    if (eff.mode !== "mut") {
      err(ctx, E0106, arg.span, `调用 mut 形参 ${param.name} 必须写 mut`);
      nested();
      return;
    }
    if (!checkPlaceWritable(ctx, { kind: "mut_use", expr: eff.expr, fallback: "mut 实参必须是 var 或 mut 形参" }, arg.span)) {
      return;
    }
    if (reserveConflict(ctx, eff.expr, "mut", arg.span)) return;
    if (checkFrozen(ctx, eff.expr, arg.span, "mut 出借")) return;
    reserveAdd(ctx, eff.expr, twoPhaseMut ? "reservedMut" : "mut");
    return;
  }
  if (paramIsExcl) {
    if (eff.mode === "mut") {
      if (alreadyMoved(ctx, eff.expr)) err(ctx, E0201, arg.span, "实参已移交");
      else {
        err(ctx, 
          E0106,
          arg.span,
          `形参 ${param.name} 接收独占视图值（${paramIsMutDyn ? "mut dyn" : "mut []T"}），调用处请直接传值，不要加 \`mut\`（需要被调方重绑切片头时才将形参改为 \`mut ${param.name}\`）`,
        );
      }
      return;
    }
    exclusiveViewArg();
    return;
  }
  if (eff.mode === "mut") {
    if (alreadyMoved(ctx, eff.expr)) err(ctx, E0201, arg.span, "实参已移交");
    else err(ctx, E0106, arg.span, "只读形参不能传 mut");
    return;
  }
  readArg();
}


export function evalSiblings(ctx: OwnershipCtx, evalExpr: EvalExpr, 
  slots: readonly { expr: BcExpr; mode?: ParamMode; span?: SourceSpan; destTy?: CoreType | null }[],
): void {
  withCallReserve(ctx, () => {
    for (const slot of slots) {
      let cur = slot.expr;
      let owned = slot.mode === "own";
      while (cur.kind === "own") {
        owned = true;
        cur = cur.inner;
      }
      const span = slot.span ?? cur.span;
      const destTy = slot.destTy ?? null;
      const isExcl = isExclusiveViewCore(destTy ?? tyOf(ctx, cur));
      if (owned && redundantOwn(ctx, cur, slot.span ?? slot.expr.span)) {
        if (isExcl) {
          if (!reserveConflict(ctx, cur, "mut", span)) {
            consumeInit(ctx, evalExpr, cur, false, destTy);
            reserveAdd(ctx, cur, "mut");
          }
        } else {
          if (!reserveConflict(ctx, cur, "read", span)) {
            consumeInit(ctx, evalExpr, cur, false, destTy);
            reserveOriginRoots(ctx, cur);
          }
        }
        continue;
      }
      if (owned) {
        if (!reserveConflict(ctx, cur, "own", span)) ownHitsMutReserve(ctx, cur, span);
        ownPlace(ctx, evalExpr, cur);
        reserveOriginRoots(ctx, cur);
        continue;
      }
      // P-38 规则 3 #6：元组/构造同级分量中，独占视图分量按 `"mut"` 预约，其余视图分量按 `"read"` 预约（规则 0 统一祖先冲突原则）
      if (isExcl) {
        if (!reserveConflict(ctx, slot.expr, "mut", span)) {
          consumeInit(ctx, evalExpr, slot.expr, false, destTy);
          reserveAdd(ctx, slot.expr, "mut");
        }
        continue;
      }
      if (!provenNonViewExpr(ctx, slot.expr) && reserveConflict(ctx, slot.expr, "read", span)) continue;
      consumeInit(ctx, evalExpr, slot.expr, false, destTy);
      reserveOriginRoots(ctx, slot.expr);
    }
  });
}


function zipArgs(
  ctx: OwnershipCtx,
  evalExpr: EvalExpr,
  args: readonly BcArg[],
  params: readonly FnSig["params"][number][],
  twoPhaseFirstArg = false,
): void {
  for (let i = 0; i < args.length; i++) {
    const param = params[i];
    if (param === undefined) evalExpr(args[i].expr);
    else checkArg(ctx, evalExpr, args[i], param, twoPhaseFirstArg && i === 0);
  }
}


/**
 * 经 guard 访问的写权限判定（next/05 §4.1，S2.2-1 返工 M1）——字段写入与方法接收者共用这一处：沿位置路径找 guard，
 * 路径上任何一个只读 guard `borrow T` 都不许写（"read"）；只有写 guard `borrow(mut) T` 时写权限随绑定（"mut"，调用方再查绑定可变性）；
 * 路径上没有 guard 返回 null。`includeTail`：位置自身的类型也算（方法接收者本身是 guard：方法作用在它指向的对象上）；字段写入的位置自身是字段，不算
 */
function guardAccess(ctx: OwnershipCtx, e: BcExpr, includeTail: boolean): "read" | "mut" | null {
  let kind: "read" | "mut" | null = null;
  const note = (ty: CoreType | null): void => {
    if (ty === null || ty.kind !== "name") return;
    if (ty.name === GUARD_READ) kind = "read";
    else if (ty.name === GUARD_MUT && kind === null) kind = "mut";
  };
  const path = rootPath(ctx, e);
  if (path === null) {
    let cur: BcExpr = e;
    if (includeTail) note(tyOf(ctx, cur));
    for (;;) {
      if (cur.kind === "field" || cur.kind === "index") {
        cur = cur.target;
        note(tyOf(ctx, cur));
      } else if (cur.kind === "unwrap" || cur.kind === "deref") {
        cur = cur.inner;
        note(tyOf(ctx, cur));
      } else break;
    }
    return kind;
  }
  const b = lookup(ctx, path.name);
  let ty: CoreType | null = b?.ty ?? null;
  for (const f of path.fields) {
    note(ty);
    ty = ty === null ? null : fieldType(ctx, ty, f);
  }
  if (includeTail) note(ty);
  return kind;
}


/** 带着句柄 guard 的值经 `own` 实参交给被调函数（next/05 §5.2）：被调方把它存到哪里调用方看不到，W0201（`@safe` 消警）；围栏 guard 归 E0227（decl_check） */
function noteGuardOwnArg(ctx: OwnershipCtx, e: BcExpr, span: SourceSpan): void {
  // 围栏 guard（含装着它的值）经 own 交给被调方：E0227，`@safe` 不豁免（next/05 §5.2，结构设计卡 §2.6 第 3 行）
  if (guardSources(ctx, e).some((s) => s.kind === "fence")) {
    err(ctx, E0227, span, "`rcheck` 围栏内取出的 guard 不能经 `own` 实参交给被调函数（被调方把它存到哪里调用方看不到，等于带出围栏；`@safe` 不豁免；只读传参不受影响，next/05 §5.2）");
    return;
  }
  if (!containsGuard(ctx.in.model, effTyOf(ctx, e))) return;
  warnGuard(ctx, span, "guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe(\"申明寿命为什么安全\")");
}


export function checkReceiver(ctx: OwnershipCtx, evalExpr: EvalExpr, expr: BcExpr, mode: ParamMode, exclusiveSelf = false): void {
  if (alreadyMoved(ctx, expr)) {
    err(ctx, E0201, expr.span, "接收者已移交");
    return;
  }
  // guard 作接收者（经 guard 的透明投射）：`own self` 一律 E0211（guard 只持有表项的借用锁，不能把对象移出句柄表）；
  // `mut self` 的写权限（含只读 guard `borrow T`、复合值视图字段、顶层视图 Origin 根）全部经唯一入口 checkPlaceWritable 判（FC-8）
  if (mode === "own" && guardAccess(ctx, expr, true) !== null) {
    err(ctx, E0211, expr.span, "经 guard 调用 own self 方法会把对象移出句柄表（guard 只持有借用锁，next/05 §4.1）");
    return;
  }
  // S2.4-1 Q6（core/02 §2.5、next/01 §2.2）：经 `gc T` / `gc dyn` 调用 `own self` 方法一律报 E0211
  if (mode === "own" && isStrongGcCore(tyOf(ctx, expr))) {
    err(ctx, E0211, expr.span, "经 `gc` 引用调用 `own self` 方法会把托管对象移出共享堆（core/02 §2.5、next/01 §2.2）");
    return;
  }
  if (mode === "own") {
    // 装着 guard 的载体经 `own self` 交给被调方法（结构设计卡 §2.6 第 3 行）：与 own 实参同一判定（围栏 E0227 / 句柄 W0201）
    noteGuardOwnArg(ctx, expr, expr.span);
    // 非位置接收者（调用结果等）在调用处已经求过值（checkCallModes 先于预约域求），这里只处理位置；再求一次会把里面的
    // `own` 实参算成二次移交
    let cur = expr;
    while (cur.kind === "own") cur = cur.inner;
    // D102：与 `own` 实参同判——先查本次与外层调用的预约（`n.set_x(n.eat())`、`n.peek(n.eat())`、`two(n, n.eat())` 都报 E0201）
    if (rootPath(ctx, cur) !== null) {
      ownHitsReserve(ctx, cur, expr.span);
      ownPlace(ctx, evalExpr, expr);
    } else claimTemp(ctx, cur); // D133：临时值接收者交给 own self 方法
    return;
  }
  if (rootPath(ctx, expr) !== null) notePlaceFailEdges(ctx, expr);
  if (mode === "mut") {
    // D98（core/02 §2.5 第 6 条）：`heap T` 接收者与栈值同判——预约冲突与冻结（视图冻结、窄化冻结）都查，不因脱壳整段跳过。
    // D99（P-28 Q2 = A，core/02 §2.5 第 3 条矩阵）：`heap T` 的 `mut self` 同样要求可变绑定（`var` / `mut` / `own` 形参）
    if (!checkPlaceWritable(ctx, { kind: "mut_use", expr, fallback: "mut self 方法需要 var 或 mut 绑定", mutSelfRecv: true }, expr.span)) {
      // 保持与原流程一致：仍登记预订以免同一调用内后续实参漏检
    } else if (reserveConflict(ctx, expr, "mut", expr.span)) return; // C3.3：撞外层预约
    else checkFrozen(ctx, expr, expr.span, "mut self 借用"); // C3.3：冻结位置禁 mut 出借
    reserveAdd(ctx, expr, "reservedMut"); // C3.3：接收者预订（两阶段，A3-N6/N7）
    return;
  }
  if (exclusiveSelf) {
    // P-38：`mut []T` 的写入/独占方法（`swap`/`slice_mut`/`split_at_mut` 及 `impl Ext for mut []T` 的 `self` 方法）
    // 不要求 `var m`，但要求 `m` 处于 Alive（非冻结/非独占借用）并进入两阶段 `reservedMut`（支持 `m.swap(0, m.len() - 1)` / `m.split_at_mut(m.len() / 2)`）
    if (reserveConflict(ctx, expr, "mut", expr.span)) return;
    if (rootPath(ctx, expr) !== null) checkFrozen(ctx, expr, expr.span, "独占视图方法借用");
    reserveAdd(ctx, expr, "reservedMut");
    return;
  }
  // 只读接收者是瞬时借用（预订语义）：不查冲突，只登记占位挡 own/mut（A3-N5/P2）
  // M5 + P-38：独占视图（`mut []T` / `mut dyn`）借用期禁只读接收者（E0106）
  exclusivePlace(ctx, expr, expr.span);
  reserveAdd(ctx, expr, "read");
}


/** 调用签名：用户函数优先，内建方法 / 关联函数查 builtins 表（模态检查用） */
function callSig(ctx: OwnershipCtx, call: Extract<BcExpr, { kind: "call" }>): FnSig | null {
  return builtinSig(ctx.in.model, call, ctx.in.env)?.sig ?? null;
}


export function checkCall(ctx: OwnershipCtx, evalExpr: EvalExpr, call0: Extract<BcExpr, { kind: "call" }>): void {
  const call = pipeMut(ctx, call0);
  checkCallModes(ctx, evalExpr, call);
  applyCallAbsorb(ctx, call);
}


/**
 * S5d（台账 D11）：管道去糖后与直接调用走同一条路径（含来源吸收 applyCallAbsorb）。next/00 §8.1：`own` 不合成；
 * `mut` 写不出在管道左端，形参是 `mut` 时由检查器合成 `mut`（唯一例外）。
 */
function pipeMut(ctx: OwnershipCtx, call: Extract<BcExpr, { kind: "call" }>): Extract<BcExpr, { kind: "call" }> {
  const at = call.pipeAt;
  if (at === undefined) return call;
  const left = call.args[at];
  if (left === undefined || left.mode !== null || left.expr.kind === "own") return call;
  const sig = callSig(ctx, call);
  if (sig === null) return call;
  const params = call.callee.kind === "field" && sig.params[0]?.isSelf === true ? sig.params.slice(1) : sig.params;
  if (params[at]?.mode !== "mut") return call;
  const args = call.args.map((a, i) => (i === at ? { ...a, mode: "mut" as const } : a));
  return { ...call, args };
}


function checkCallModes(ctx: OwnershipCtx, evalExpr: EvalExpr, call: Extract<BcExpr, { kind: "call" }>): void {
  if (call.callee.kind === "closure") {
    const callee = call.callee;
    // 立即调用的闭包：体是内岛，实参模态跟这次调用的形参走，同一次预约。
    withCallReserve(ctx, () => {
      evalExpr(callee);
      zipArgs(ctx, evalExpr, 
        call.args,
        callee.params.map((p) => ({ name: p.name, isSelf: false, mode: p.mode, ty: p.ty })),
      );
    });
    return;
  }
  if (call.callee.kind === "field" || call.callee.kind === "opaque") {
    const target = call.callee.kind === "field" ? call.callee.target : null;
    const biHit = builtinSig(ctx.in.model, call, ctx.in.env);
    const sig = biHit?.sig ?? calleeClosureSig(ctx.in.model, call.callee, ctx.in.env)?.sig ?? null;
    if (sig === null) {
      // S1.6 B1（F6）：枚举变体构造的载荷位是消费位置，UniqueMove 须写 own
      const payload = variantPayload(ctx, call.callee);
      if (payload !== null) {
        evalSiblings(ctx, evalExpr, call.args.map((a) => ({ expr: a.expr, mode: a.mode, span: a.span })));
        return;
      }
      // 接收者经 guard 而方法签名解析不出：接收者权限（mut self / own self）判不了，不能静默放行——记能力缺口（E34 门禁在被接受单元里要求为 0）
      if (target !== null && call.callee.kind === "field" && guardAccess(ctx, target, true) !== null) {
        skip("E0106-guard", "capability", `${call.span.file}:${call.span.startLine} [guard 接收者的方法签名解析不出，接收者权限未判]`);
      }
      // F1 / D502 / D506 失败关闭防线：检查器已写入 implId 却找不到对应签名时必须报诊断，绝不静默放行；
      // 未写 implId 但静态宿主已解析为结构体/枚举时记能力缺口供 E34 审计
      if (call.callee.kind === "opaque" && call.implId !== undefined) {
        const label = call.callee.path !== null ? call.callee.path.join(".") : "<assoc>";
        err(
          ctx,
          E0348,
          call.span,
          `静态关联调用 \`${label}\` 已选定 impl（${call.implId}）但所有权检查器无法找到对应签名，证明义务无法满足，拒绝静默放行`,
        );
      } else if (call.callee.kind === "opaque" && call.callee.path !== null && call.callee.path.length >= 2) {
        const rawOwner = call.callee.path[call.callee.path.length - 2]!;
        const resolvedOwner = resolveBcAssocOwner(ctx.in.model, rawOwner);
        if (
          ctx.in.model.structs.has(resolvedOwner) ||
          ctx.in.model.enums.has(resolvedOwner)
        ) {
          skip(
            "ownership/assoc-sig",
            "capability",
            `${call.span.file}:${call.span.startLine} [静态类型头 ${rawOwner}.${call.callee.path[call.callee.path.length - 1]!} 的关联函数签名解析不出，模态与视图流未判]`,
          );
        }
      }
      if (target !== null) evalExpr(target);
      noteUnknownSigOwnArgs(ctx, call.args);
      for (const a of call.args) evalExpr(a.expr);
      return;
    }
    // S2.3-1a：平凡 arena 对象内联数组取视图（`b.get_mut()?.ids.as_slice()` 等）禁借用 → E0325（next/04 §4.2）
    if (
      call.callee.kind === "field" &&
      target !== null &&
      (call.callee.name === "as_slice" || call.callee.name === "as_mut_slice" || call.callee.name === "as_str") &&
      isFromArenaTrivialObj(ctx, target)
    ) {
      emitArenaTrivialBorrowForbidden(arenaEmit(ctx), call.span, `的内联数组调用 \`.${call.callee.name}()\` 取视图`);
    }
    // E0220：用户 drop 钩子只能由析构路径调用（core/02 §3.4 第 4 条）
    if (call.callee.kind === "field" && call.callee.name === "drop" && target !== null) {
      const rt = tyOf(ctx, target);
      const t = rt !== null ? autoDeref(rt) : null;
      if (t !== null && hasCustomDrop(ctx.in.model, t)) {
        err(ctx, E0220, call.span, `不得直接调用 ${t.kind === "name" ? t.name : "?"}.drop 钩子；写 drop x 提前析构`);
      }
    }
    if (call.callee.kind === "field" && target !== null) noteBuiltinDrops(ctx, call.callee.name, target, call.span);
    const selfParam = sig.params[0]?.isSelf === true ? sig.params[0] : null;
    if (target !== null && rootPath(ctx, target) === null) evalExpr(target);
    // C3.3 + P-38：本次调用的同根借用预约域——接收者先入，实参按序判定
    withCallReserve(ctx, () => {
      if (selfParam !== null && target !== null) {
        // P-38：`mut []T` 的写入/独占内建方法或用户 `impl Ext for mut []T` 的 `self` 方法（非 `impl Ext for []T` 只读回退）均需独占接收者判定
        const exclusiveSelf =
          selfParam.mode === null &&
          (biHit?.builtin !== null && biHit !== null
            ? isMutSliceExclusiveBuiltin(ctx, call, biHit)
            : selfParam.ty !== null && selfParam.ty.kind === "slice" && selfParam.ty.mutable === true);
        checkReceiver(ctx, evalExpr, target, selfParam.mode, exclusiveSelf);
      } else if (target !== null) {
        if (rootPath(ctx, target) !== null) evalExpr(target);
        reserveAdd(ctx, target, "read");
      }
      let pushedTempRecvLock = false;
      if (selfParam !== null && target !== null && rootPath(ctx, target) === null) {
        const tempArenaLocks = arenaDomainLocksOfExpr(ctx, target, true);
        if (tempArenaLocks.length > 0) {
          ctx.state.stack.push([
            {
              name: "<temp_recv>",
              seq: -1,
              ty: tyOf(ctx, target),
              mutable: false,
              owned: false,
              storage: "trivial",
              isParam: false,
              mode: null,
              state: "alive",
              mayLive: false,
              dropSrc: { ty: null, path: [], span: call.span },
              origin: new Set(),
              loan: new Set(),
              loanGen: 0,
              activeGens: new Set([0]),
              lockSrc: new Set(),
              arenaDomainLocks: tempArenaLocks,
            },
          ]);
          pushedTempRecvLock = true;
        }
      }
      const params = selfParam !== null ? sig.params.slice(1) : sig.params;
      if (selfParam?.mode === "mut" && target !== null) {
        const path = rootPath(ctx, target);
        const dest = path === null ? null : lookup(ctx, path.name);
        if (dest !== null) {
          for (const a of call.args) {
            if (dest.isParam) {
              emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), a.span, "store", r4LocalsOf(ctx, a.expr), ctx.fn.movedOutLocalArenas);
            }
            const owned = a.mode === "own" || a.expr.kind === "own";
            if (!owned) continue;
            let ex: BcExpr = a.expr;
            while (ex.kind === "own") ex = ex.inner;
            rejectSameRootValue(ctx, dest, ex, a.span);
          }
        }
      }
      const isStdFmtSinkInterp = sig.stdFmtSink !== undefined && call.args.length === 2 && call.args[1]!.expr.kind === "interp";
      zipArgs(ctx, evalExpr, call.args, params, isStdFmtSinkInterp);
      if (pushedTempRecvLock) ctx.state.stack.pop();
    });
    return;
  }
  // D453（设计卡 FC-9）：统一经 callSig 按声明身份键解析，彻底删除裸名回退
  const sig = callSig(ctx, call);
  if (sig !== null) {
    evalExpr(call.callee);
    withCallReserve(ctx, () => {
      reserveAdd(ctx, call.callee, "read");
      const isStdFmtSinkInterp = sig.stdFmtSink !== undefined && call.args.length === 2 && call.args[1]!.expr.kind === "interp";
      zipArgs(ctx, evalExpr, call.args, sig.params, isStdFmtSinkInterp);
    });
    return;
  }
  evalExpr(call.callee);
  withCallReserve(ctx, () => {
    reserveAdd(ctx, call.callee, "read");
    noteUnknownSigOwnArgs(ctx, call.args);
    for (const a of call.args) evalExpr(a.expr);
  });
}
