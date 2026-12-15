// ============================================================================
// verify/ownership/flow —— Layer 7：函数/分支/循环/语句/表达式控制流主干与循环不动点回滚
// DAG 拓扑：Layer 7 → context, origin, freeze, move, call, bind
// 唯一写 ctx.fn 的模块；私有持有 FlowState（flow / stmtHookMarks），向 move/call/bind 注入 evalExpr。
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import type { CoreType } from "../../core/types.ts";
import { type BcExpr, type BcFn, type BcStmt, armTailExpr } from "../borrow_cfg/ir.ts";
import { exactGatedOwnerOfTypeExpr, skip, skipMark, skipRollback } from "../skip_audit.ts";
import { BUILTIN_TYPE_SET_ALIASES } from "../../sema/builtins.gen.ts";
import { boundsExcludeView } from "../../sema/predicates.ts";
import { autoDeref, containsGuard, hasUnknown, isExclusiveViewCore, isView, peelNullable, placeCanEscape, selectOperator } from "../borrow_cfg/types.ts";
import { collectMovedOutLocalArenas, emitArenaTrivialBorrowForbidden, emitLocalArenaEscapeIfUnmoved, parseArenaGuardBind } from "../arena/index.ts";
import { E0201, E0202, E0203, E0211, E0221, E0225, E0226, type FlowImpl, type FnDropFacts, type LoopExits, type BranchDest, type Binding, type GuardSrc, guardSrcKey, dedupGuardSrc, unionGuardSrc, type OwnershipFlowCtx, arenaEmit, bindingStorage, deferredIn, err, errGcView, gcCrossesEdge, gcInvolves, concreteViewScope, isViewTy, isDynTy, toDyn, classify, lookup, bindLabel, rootPath, paramBinding, cloneOf, dropFrame, dropAll, noteDrop, noteBindingDrop, noteExitTemps, noteForOwnExits, noteExitEdge, notePlaceFailEdges, noteErasure, noteTemp, claimTemp, settleTemps, bindingAt, tyOf, indexOpCall, isNeverCall, tokInfo, tokRootForm, warnGuard } from "./context.ts";
import { calleeKey, r4LocalsOf, isFromArenaTrivialObj, originSet, loanSet, guardSources, mayCarryGuard, noteAwaitWithGuards, tailGuards, guardFlowOut, hostLockTokens } from "./origin.ts";
import { noteStmtHook, checkFrozen, exclusivePlace, withCallReserve, withoutTopCallReserve, reserveConflict } from "./freeze.ts";
import { consumeInit, evalProducedValue, checkReturnArmTail, checkReturn, checkYield, noteMoved, copyPlace, ownPlace, alreadyMoved, checkPlaceWritable } from "./move.ts";
import { checkArg, evalSiblings, checkCall } from "./call.ts";
import { checkBind, checkAssign } from "./bind.ts";

type Flow = "fall" | "return" | "break" | "continue";

/** 循环回边不动点每层的趟数上限（结构设计卡 §2.5 第 5 条、FC-9） */
const LOOP_GUARD_PASS_CAP = 8;

/** flow.ts 私有控制流状态（不进入 OwnershipCtx，对其余 6 个模块完全不可见） */
interface FlowState {
  flow: Flow;
  readonly stmtHookMarks: number[];
}



export interface RunOwnershipOptions {
  /** 测试注入用：SCC 不动点迭代上限（缺省按有限格高自动计算并封顶 256） */
  readonly maxSccIters?: number;
}

function fnFlowKey(fn: BcFn): string {
  return fn.implKey ?? (fn.owner !== null ? `${fn.owner}.${fn.name}` : fn.name);
}

function botFlowImpl(): FlowImpl {
  return { ret: new Set(), dests: new Map() };
}

function unionSet(a: ReadonlySet<string> | undefined, b: ReadonlySet<string> | undefined): Set<string> {
  const out = new Set<string>();
  if (a !== undefined) for (const x of a) out.add(x);
  if (b !== undefined) for (const x of b) out.add(x);
  return out;
}

function unionMapOfSets(
  a: ReadonlyMap<string, ReadonlySet<string>> | undefined,
  b: ReadonlyMap<string, ReadonlySet<string>> | undefined,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const addFrom = (m: ReadonlyMap<string, ReadonlySet<string>> | undefined): void => {
    if (m === undefined) return;
    for (const [k, s] of m) {
      let dst = out.get(k);
      if (dst === undefined) {
        dst = new Set<string>();
        out.set(k, dst);
      }
      for (const x of s) dst.add(x);
    }
  };
  addFrom(a);
  addFrom(b);
  return out;
}

/** 有限幂集格上的显式单调并集（覆盖 FlowImpl 全部 4 项边集，设计卡 FC-6） */
function unionFlowImpl(prev: FlowImpl, next: FlowImpl): FlowImpl {
  const ret = unionSet(prev.ret, next.ret);
  const dests = unionMapOfSets(prev.dests, next.dests);
  const reborrowRet = unionSet(prev.reborrowRet, next.reborrowRet);
  const reborrowDests = unionMapOfSets(prev.reborrowDests, next.reborrowDests);
  return {
    ret,
    dests,
    ...(reborrowRet.size > 0 ? { reborrowRet } : {}),
    ...(reborrowDests.size > 0 ? { reborrowDests } : {}),
  };
}

function setEq(a: ReadonlySet<string> | undefined, b: ReadonlySet<string> | undefined): boolean {
  const sa = a?.size ?? 0;
  const sb = b?.size ?? 0;
  if (sa !== sb) return false;
  if (a === undefined || b === undefined) return true;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function mapOfSetsEq(
  a: ReadonlyMap<string, ReadonlySet<string>> | undefined,
  b: ReadonlyMap<string, ReadonlySet<string>> | undefined,
): boolean {
  const ma = a?.size ?? 0;
  const mb = b?.size ?? 0;
  if (ma !== mb) return false;
  if (a === undefined || b === undefined) return true;
  for (const [k, s] of a) {
    if (!setEq(s, b.get(k))) return false;
  }
  return true;
}

function flowImplEquals(a: FlowImpl, b: FlowImpl): boolean {
  return (
    setEq(a.ret, b.ret) &&
    mapOfSetsEq(a.dests, b.dests) &&
    setEq(a.reborrowRet, b.reborrowRet) &&
    mapOfSetsEq(a.reborrowDests, b.reborrowDests)
  );
}

/**
 * 构造模块内调用图并经 Tarjan 算法按逆拓扑序产出全部 SCC（R09 §4.1 / D460，设计卡 FC-5）。
 * 覆盖全部 BcStmt / BcExpr 消费点（含闭包体、分支/循环、以及经 indexOpCall 解析的 @operator("[]")）。
 */
function buildIntraModuleCallGraph(ctx: OwnershipFlowCtx, fns: readonly BcFn[]): {
  readonly adj: number[][];
  readonly selfLoop: boolean[];
} {
  const n = fns.length;
  const keyToIndices = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = fnFlowKey(fns[i]!);
    let list = keyToIndices.get(k);
    if (list === undefined) {
      list = [];
      keyToIndices.set(k, list);
    }
    list.push(i);
  }
  const adj: number[][] = Array.from({ length: n }, () => []);
  const selfLoop: boolean[] = Array.from({ length: n }, () => false);

  for (let i = 0; i < n; i++) {
    const fn = fns[i]!;
    const seen = new Set<number>();
    ctx.fn.curFn = fn;
    ctx.fn.selfType = fn.owner;
    ctx.fn.curRet = fn.ret;
    ctx.fn.curTypeParams = new Set(fn.typeParams);
    ctx.state.stack = [fn.params.map((p, idx) => paramBinding(ctx, p, idx))];

    const recordKey = (k: string | null): void => {
      if (k === null) return;
      const targets = keyToIndices.get(k);
      if (targets === undefined) return;
      for (const j of targets) {
        if (j === i) {
          selfLoop[i] = true;
        } else if (!seen.has(j)) {
          seen.add(j);
          adj[i]!.push(j);
        }
      }
    };

    const walkExpr = (e: BcExpr): void => {
      switch (e.kind) {
        case "call":
          recordKey(calleeKey(ctx, e));
          walkExpr(e.callee);
          for (const a of e.args) walkExpr(a.expr);
          return;
        case "index": {
          const opCall = indexOpCall(ctx, e);
          if (opCall !== null) recordKey(calleeKey(ctx, opCall));
          walkExpr(e.target);
          walkExpr(e.index);
          return;
        }
        case "own":
        case "deref":
        case "unscopedOwn":
        case "unwrap":
          walkExpr(e.inner);
          return;
        case "field":
          walkExpr(e.target);
          return;
        case "closure":
          for (const cap of e.captures) if (cap.init !== null) walkExpr(cap.init);
          for (const s of e.body) walkStmt(s);
          return;
        case "seq":
          for (const x of e.exprs) walkExpr(x);
          return;
        case "interp":
          for (const s of e.slots) walkExpr(s);
          return;
        case "struct":
        case "alloc":
          for (const f of e.fields) walkExpr(f);
          return;
        case "stackalloc":
          walkExpr(e.len);
          walkExpr(e.fill);
          return;
        case "branch":
          walkExpr(e.cond);
          for (const arm of e.arms) for (const s of arm) walkStmt(s);
          return;
        case "loop":
          if (e.cond !== null) walkExpr(e.cond);
          if (e.iter !== null) walkExpr(e.iter);
          if (e.iterArgs !== undefined) for (const a of e.iterArgs) walkExpr(a);
          if (e.iterFlowKey !== undefined) recordKey(e.iterFlowKey);
          for (const s of e.body) walkStmt(s);
          return;
        case "coalesce":
          walkExpr(e.left);
          if (e.value !== null) walkExpr(e.value);
          return;
        case "arrlit":
          if (e.len !== null) walkExpr(e.len);
          if (e.fill !== null) walkExpr(e.fill);
          for (const it of e.items) walkExpr(it);
          return;
        case "ident":
        case "self":
        case "literal":
        case "opaque":
          return;
      }
    };

    const walkStmt = (st: BcStmt): void => {
      switch (st.kind) {
        case "bind":
          walkExpr(st.init);
          return;
        case "assign":
          if (st.placeCall !== undefined) walkExpr(st.placeCall.recv);
          for (const ix of st.indexes) walkExpr(ix);
          walkExpr(st.value);
          return;
        case "return":
        case "raise":
          if (st.value !== null) walkExpr(st.value);
          return;
        case "yield":
          walkExpr(st.value);
          return;
        case "expr":
          walkExpr(st.expr);
          return;
        case "block":
          for (const s of st.stmts) walkStmt(s);
          return;
        case "fence":
          for (const s of st.body) walkStmt(s);
          return;
        case "break":
        case "continue":
          return;
      }
    };

    walkStmt(fn.body);
    ctx.state.stack = [];
    ctx.fn.curFn = null;
    ctx.fn.selfType = null;
    ctx.fn.curRet = null;
    ctx.fn.curTypeParams = new Set();
  }

  return { adj, selfLoop };
}

/** Tarjan SCC：返回逆拓扑序（被调 SCC 严格先于调用方 SCC）；零全局状态（E37 洁净） */
function tarjanSccs(n: number, adj: readonly (readonly number[])[]): number[][] {
  let index = 0;
  const indices = new Int32Array(n).fill(-1);
  const lowlink = new Int32Array(n).fill(0);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  const sccs: number[][] = [];

  const strongConnect = (v: number): void => {
    indices[v] = index;
    lowlink[v] = index;
    index += 1;
    stack.push(v);
    onStack[v] = 1;

    for (const w of adj[v]!) {
      if (indices[w] === -1) {
        strongConnect(w);
        if (lowlink[w]! < lowlink[v]!) lowlink[v] = lowlink[w]!;
      } else if (onStack[w] === 1) {
        if (indices[w]! < lowlink[v]!) lowlink[v] = indices[w]!;
      }
    }

    if (lowlink[v] === indices[v]) {
      const comp: number[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack[w] = 0;
        comp.push(w);
        if (w === v) break;
      }
      sccs.push(comp);
    }
  };

  for (let i = 0; i < n; i++) {
    if (indices[i] === -1) strongConnect(i);
  }
  return sccs;
}

/** 干跑单函数并完整回滚全部诊断、账本、gcViewReported 与 skip_audit 副作用（设计卡 FC-6） */
function dryCheckFnForFlowImpl(ctx: OwnershipFlowCtx, fs: FlowState, fn: BcFn): FlowImpl {
  const nDiag = ctx.ledger.diagnostics.length;
  const nUnknown = ctx.ledger.unknownSites;
  const nDropFacts = ctx.ledger.dropFacts.length;
  const savedGcView = new Set(ctx.ledger.gcViewReported);
  const sm = skipMark();
  try {
    return checkFn(ctx, fs, fn, false);
  } finally {
    ctx.ledger.diagnostics.length = nDiag;
    ctx.ledger.unknownSites = nUnknown;
    ctx.ledger.dropFacts.length = nDropFacts;
    ctx.ledger.gcViewReported.clear();
    for (const k of savedGcView) ctx.ledger.gcViewReported.add(k);
    skipRollback(sm);
  }
}

export function runOwnership(ctx: OwnershipFlowCtx, opts?: RunOwnershipOptions): void {
  const fs: FlowState = { flow: "fall", stmtHookMarks: [] };
  const fns = ctx.in.model.fns;
  const n = fns.length;
  if (n === 0) return;

  const { adj, selfLoop } = buildIntraModuleCallGraph(ctx, fns);
  const sccs = tarjanSccs(n, adj);

  const perFnDiags: SemaDiagnostic[][] = Array.from({ length: n }, () => []);
  const perFnDropFacts: (FnDropFacts | null)[] = Array.from({ length: n }, () => null);

  const runRealFn = (u: number, writeImpl: boolean): void => {
    const d0 = ctx.ledger.diagnostics.length;
    const f0 = ctx.ledger.dropFacts.length;
    checkFn(ctx, fs, fns[u]!, writeImpl);
    perFnDiags[u] = ctx.ledger.diagnostics.splice(d0);
    const addedFacts = ctx.ledger.dropFacts.splice(f0);
    perFnDropFacts[u] = addedFacts.length > 0 ? addedFacts[addedFacts.length - 1]! : null;
  };

  for (const scc of sccs) {
    if (scc.length === 1 && !selfLoop[scc[0]!]!) {
      runRealFn(scc[0]!, true);
      continue;
    }

    // 含环 SCC（直接递归或互递归）：按 R09 §4.1 从格底 ⊥ 单调迭代至最小不动点
    const sorted = [...scc].sort((a, b) => a - b);
    let totalHeight = 0;
    for (const u of sorted) {
      const fn = fns[u]!;
      const p = fn.params.length;
      totalHeight += (1 + p) * (3 * p + 2);
      ctx.ledger.impls.set(fnFlowKey(fn), botFlowImpl());
    }

    const cap = opts?.maxSccIters !== undefined ? opts.maxSccIters : Math.min(256, Math.max(32, totalHeight + 2));
    let converged = false;
    for (let iter = 0; iter < cap; iter++) {
      let changed = false;
      for (const u of sorted) {
        const fn = fns[u]!;
        const key = fnFlowKey(fn);
        const prev = ctx.ledger.impls.get(key) ?? botFlowImpl();
        const next = dryCheckFnForFlowImpl(ctx, fs, fn);
        const merged = unionFlowImpl(prev, next);
        if (!flowImplEquals(prev, merged)) {
          ctx.ledger.impls.set(key, merged);
          changed = true;
        }
      }
      if (!changed) {
        converged = true;
        break;
      }
    }

    if (!converged) {
      // 失败关闭（设计卡 FC-6）：触顶未收敛时清除本 SCC 的 FlowImpl，按定理 K1-T1 回退保守 FlowContract
      for (const u of sorted) {
        ctx.ledger.impls.delete(fnFlowKey(fns[u]!));
      }
    }

    for (const u of sorted) {
      runRealFn(u, false);
    }
  }

  // 设计卡 FC-7：按原始 model.fns 声明序归集最终诊断与析构事实，保证顺序稳定
  for (let i = 0; i < n; i++) {
    if (perFnDiags[i]!.length > 0) ctx.ledger.diagnostics.push(...perFnDiags[i]!);
    if (perFnDropFacts[i] !== null) ctx.ledger.dropFacts.push(perFnDropFacts[i]!);
  }
}


function checkFn(ctx: OwnershipFlowCtx, fs: FlowState, fn: BcFn, writeImpl = true): FlowImpl {
  ctx.fn.inDrop = fn.isDrop;
  ctx.fn.selfType = fn.owner;
  fs.flow = "fall";
  fs.stmtHookMarks.length = 0;
  ctx.state.loops = [];
  ctx.state.armOrg.clear();
  ctx.state.stmtHooks.length = 0;
  ctx.state.fences.length = 0;
  ctx.state.refinedBoundsStack.length = 0;
  ctx.state.closureBoundary = null;
  ctx.state.callReserve = null;
  ctx.fn.curFn = fn;
  ctx.fn.movedOutLocalArenas = collectMovedOutLocalArenas(fn);
  ctx.fn.curRet = fn.ret;
  ctx.fn.curTypeParams = new Set(fn.typeParams);
  ctx.fn.viewParams = new Set(
    fn.typeParams.filter((n) => {
      const bs = fn.typeParamBounds?.[n] ?? [];
      return !boundsExcludeView(bs) && !bs.some((b) => b in BUILTIN_TYPE_SET_ALIASES);
    }),
  );
  ctx.state.curImpl = { ret: new Set(), dests: new Map() };
  ctx.ledger.dropLog.length = 0;
  ctx.ledger.tmps.length = 0;
  ctx.state.seqCounter = fn.params.length;
  ctx.state.frameScopeSeqs = [0];
  // E0226：视图类型不得定义用户 drop 钩子（core/02 §3.4 第 9 条）。
  // self 的 impl 形参由被销毁值绑定，不按未约束形参判视（与 512 行同口径）——
  // `impl<T> W<T>` 的 drop 合法（P-24 §5 全异参数），`impl<T> W<[]T>` 仍按结构含视图而拒
  const dropSelfTy = fn.params.find((p) => p.isSelf)?.ty ?? null;
  if (fn.isDrop && fn.owner !== null && dropSelfTy !== null && isView(ctx.in.model, dropSelfTy, concreteViewScope(ctx))) {
    err(ctx, E0226, fn.span, `视图类型 ${fn.owner} 不得定义 drop 钩子`);
  }
  const tp = ctx.fn.curTypeParams;
  const legalRet = new Set<string>(["static"]);
  // Q4 选 A（结构修复，设计卡 FC-7）：将本模块与已装载模块的顶层 static / @tls static 统一登记为只读、非拥有绑定，
  // 让赋值、own、drop、隐式复制、整体 return、闭包捕获等全部 lookup 入口复用同一套规则，无需逐处特判
  const staticBindings: Binding[] = [];
  if (ctx.in.model.statics !== undefined && ctx.in.model.statics.size > 0) {
    for (const [key, ty] of ctx.in.model.statics) {
      staticBindings.push({
        name: key,
        mutable: false,
        owned: false,
        storage: classify(ctx, ty),
        state: "alive",
        mayLive: false,
        dropSrc: { ty: null, path: [], span: fn.span },
        ty,
        origin: new Set(["static"]),
        loan: new Set(),
        loanGen: 0,
        activeGens: new Set([0]),
        lockSrc: new Set(),
        isParam: false,
        isStatic: true,
        mode: null,
        seq: ctx.state.seqCounter++,
      });
    }
  }
  const bindings = [
    ...staticBindings,
    ...fn.params.map((p, i): Binding => {
      if (isViewTy(ctx, p.ty)) legalRet.add(`in:${p.name}`);
      if (placeCanEscape(ctx.in.model, p, tp)) legalRet.add(`place:${p.name}`);
      return paramBinding(ctx, p, i);
    }),
  ];
  ctx.fn.legalRet = legalRet;
  ctx.state.stack = [bindings];
  checkStmt(ctx, fs, fn.body);
  // checkStmt 经 this 改写 flow；TS 不跟踪方法副作用，显式取当前值
  const endFlow: Flow = fs.flow as Flow;
  if (endFlow !== "return") dropFrame(ctx, 0);
  if (fn.srcBody !== undefined) ctx.ledger.dropFacts.push({ body: fn.srcBody, facts: [...ctx.ledger.dropLog] });
  const resultImpl = ctx.state.curImpl;
  const key = fnFlowKey(fn);
  if (writeImpl) ctx.ledger.impls.set(key, resultImpl);
  ctx.state.stack = [];
  ctx.state.loops = [];
  ctx.state.armOrg.clear();
  ctx.state.stmtHooks.length = 0;
  ctx.state.fences.length = 0;
  ctx.state.refinedBoundsStack.length = 0;
  ctx.state.closureBoundary = null;
  ctx.state.callReserve = null;
  fs.flow = "fall";
  fs.stmtHookMarks.length = 0;
  ctx.fn.inDrop = false;
  ctx.fn.selfType = null;
  ctx.fn.curFn = null;
  ctx.fn.curRet = null;
  ctx.state.curImpl = null;
  ctx.fn.legalRet = new Set();
  return resultImpl;
}


/**
 * S5e 块出口（P-25 BE-1/BE-2）：分支值的去向，向 `checkBranch` 传参（原先用按节点记的侧信道表）。`discard`：值被丢弃（表达式
 * 语句）；`value`：值被使用（绑定、实参、作为外层分支的臂尾等，不因自己处在表达式语句位而算丢弃）；`ret`：值经 return 流出
 * （块出口命中由返回视图溯源报 E0207，core/03 §3.3）。臂尾是分支时随外层传递（`tailDest`）。
 */
function checkStmts(ctx: OwnershipFlowCtx, fs: FlowState, stmts: readonly BcStmt[], tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
  for (let i = 0; i < stmts.length; i++) {
    if (fs.flow !== "fall") return;
    const isLast = i === stmts.length - 1;
    checkStmt(ctx, fs, stmts[i]!, isLast ? tailDest : undefined, isLast ? tailExpectedTy : null);
  }
}


function checkBlock(ctx: OwnershipFlowCtx, fs: FlowState, stmts: readonly BcStmt[], tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
  ctx.state.stack.push([]);
  checkStmts(ctx, fs, stmts, tailDest, tailExpectedTy);
  if (fs.flow !== "return") dropFrame(ctx, ctx.state.stack.length - 1);
  // S2.1b-2 O2（验收 B1）：块尾表达式的来源在块作用域弹出前算出并记忆——
  // 臂内 `val t` 绑定在本帧内可查，否则溯源只看到 {unknown}（误报）
  const last = stmts[stmts.length - 1];
  if (last !== undefined && last.kind === "expr") {
    const le = last.expr;
    ctx.state.armOrg.set(le, { org: originSet(ctx, le, true).org, loan: loanSet(ctx, le), guards: tailGuards(ctx, le) });
  }
  ctx.state.stack.pop();
}


/** 无标号投最内层；有标号从内向外找匹配循环，找不到就忽略（解析器已拦）。 */
function jumpLoop(ctx: OwnershipFlowCtx, fs: FlowState, kind: "break" | "continue", label: string | null, span: SourceSpan, tmpEnd: number = ctx.ledger.tmps.length): void {
  let loop: LoopExits | undefined;
  let at = ctx.state.loops.length - 1;
  if (label === null) {
    loop = ctx.state.loops[at];
  } else {
    for (let i = ctx.state.loops.length - 1; i >= 0; i--) {
      const candidate = ctx.state.loops[i];
      if (candidate !== undefined && candidate.label === label) {
        loop = candidate;
        at = i;
        break;
      }
    }
  }
  if (loop === undefined) return;
  const shot = cloneOf(ctx, ctx.state.stack);
  if (kind === "break") loop.breaks.push(shot);
  else loop.continues.push(shot);
  // D133：离开的循环体帧（含分支臂里的跳转，臂栈不回卷到循环体帧）、本循环体内登记未认领的临时值、越过的 for own 剩余元素在这条边析构；
  // 记过的置 mayLive = false，回卷时不再重记（快照已先取，汇合只看循环外的帧）
  for (let i = ctx.state.stack.length - 1; i >= loop.depth; i--) {
    const frame = ctx.state.stack[i]!;
    for (let j = frame.length - 1; j >= 0; j--) {
      noteBindingDrop(ctx, frame[j]!, "exit", span);
      frame[j]!.mayLive = false;
    }
  }
  noteExitTemps(ctx, span, loop.tmpBase, tmpEnd);
  noteForOwnExits(ctx, span, kind === "break" ? at : at + 1);
  fs.flow = kind;
}


/** 任一路径 Moved 则目标 Moved；全部 Alive 才回到 Alive。 */
function phiMoved(ctx: OwnershipFlowCtx, dest: Binding[][], alts: readonly Binding[][][]): void {
  if (alts.length === 0) return;
  for (let i = 0; i < dest.length; i++) {
    const frame = dest[i];
    if (frame === undefined) continue;
    for (let j = 0; j < frame.length; j++) {
      const slot = frame[j];
      if (slot === undefined) continue;
      const states = alts.map((alt) => alt[i]?.[j]?.state ?? "moved");
      if (states.some((s) => s === "moved")) slot.state = "moved";
      else if (states.every((s) => s === "alive")) slot.state = "alive";
      // D133：may-alive 按“任一路径仍持有”汇合（一边移走另一边没有的绑定，出口仍要记析构点）
      slot.mayLive = alts.some((alt) => alt[i]?.[j]?.mayLive === true);
      const movedFields = new Set<string>();
      for (const alt of alts) for (const f of alt[i]?.[j]?.movedFields ?? []) movedFields.add(f);
      if (movedFields.size > 0) slot.movedFields = movedFields;
      // 视图源与借链按 may 并集汇合（任一路径写入都计入；activeGens 取并集保声音性）
      const u = new Set<string>();
      const ul = new Set<string>();
      const ug = new Set<number>();
      let maxGen = slot.loanGen;
      for (const alt of alts) {
        const ab = alt[i]?.[j];
        if (ab === undefined) continue;
        for (const t of ab.origin) u.add(t);
        for (const lt of ab.loan) ul.add(lt);
        for (const g of ab.activeGens) ug.add(g);
        if (ab.loanGen > maxGen) maxGen = ab.loanGen;
      }
      slot.origin = u;
      slot.loan = ul;
      slot.loanGen = maxGen;
      if (ug.size > 0) slot.activeGens = ug;
      // guard 来源按 may 并集汇合（任一路径装进去的 guard 都可能还活着，结构设计卡 §2.5 第 4 条）
      const gs = alts.map((alt) => alt[i]?.[j]?.guardSrc).filter((g): g is readonly GuardSrc[] => g !== undefined);
      if (gs.length > 0) slot.guardSrc = dedupGuardSrc(gs.flat());
    }
  }
}


function checkBranch(ctx: OwnershipFlowCtx, fs: FlowState, e: Extract<BcExpr, { kind: "branch" }>, dest: BranchDest, expectedTy: CoreType | null = null): void {
  // 逻辑短路 `&&` / `||` 的右臂不是产值槽（`&&` 链含 `is own` 降出的被测宿主），强制按 discard 核对且不记 D133 临时透传（设计卡 FC-6）
  const isLogicBin = e.src?.kind === "BinaryExpr" && (e.src.op === "&&" || e.src.op === "||");
  const effDest: BranchDest = isLogicBin ? "discard" : (e.valueFromCond === true && dest === "discard" ? "value" : dest);
  if (e.valueFromCond === true) {
    // `catch` 成功边解包 `T ! E`（决策 Q1 选 A，设计卡 FC-3）：无论是否位于 return，具名 UniqueMove 均须显式 own
    evalProducedValue(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.cond, expectedTy);
    if (effDest === "ret" && ctx.fn.curFn !== null) {
      emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), e.cond.span, "return", r4LocalsOf(ctx, e.cond), ctx.fn.movedOutLocalArenas);
    }
  } else {
    checkExpr(ctx, fs, e.cond);
  }
  if (fs.flow !== "fall") return;
  // D133：取值的分支是透传别名——认领分支即认领各臂尾（catch 的成功值即 cond）；先于各臂登记，臂尾语句结算时据此留给外层
  if (effDest !== "discard") {
    const tails = e.arms.map((a) => armTailExpr(a)).filter((t): t is BcExpr => t !== null);
    ctx.ledger.tmps.push({ e, ty: null, claimed: false, fwd: e.valueFromCond === true ? [e.cond, ...tails] : tails });
  }
  const parent = ctx.state.stack;
  const saved = fs.flow;
  const normal: Binding[][][] = [];
  let returned = false;
  const discarded = effDest === "discard";
  const toRet = effDest === "ret" || effDest === "raise";
  for (let armIdx = 0; armIdx < e.arms.length; armIdx++) {
    const arm = e.arms[armIdx]!;
    const spinRef = e.spinRefinements?.[armIdx] ?? null;
    ctx.state.stack = cloneOf(ctx, parent);
    fs.flow = "fall";
    const tail = armTailExpr(arm);
    // 非丢弃去向统一沿块/臂下传至末条臂尾表达式，由单一入口按 value / ret / raise 消费（设计卡 FC-1 / FC-2）
    const armStart = ctx.state.seqCounter;
    if (spinRef !== null) ctx.state.refinedBoundsStack.push(spinRef);
    try {
      checkStmts(ctx, fs, arm, discarded ? undefined : effDest, discarded ? null : expectedTy);
      // S2.1b-2 O2：臂尾来源在臂作用域存活时计算并记忆（臂内绑定、模式绑定）；
      // 块形态臂在 checkBlock 内已记过（作用域更深），不覆盖
      if (tail !== null && !ctx.state.armOrg.has(tail)) {
        ctx.state.armOrg.set(tail, { org: originSet(ctx, tail, true).org, loan: loanSet(ctx, tail), guards: tailGuards(ctx, tail) });
      }
      if (tail !== null && !discarded && fs.flow === "fall") blockExit(ctx, tail, armStart, toRet);
    } finally {
      if (spinRef !== null) ctx.state.refinedBoundsStack.pop();
    }
    if (fs.flow === "fall") normal.push(ctx.state.stack);
    else if (fs.flow === "return") returned = true;
  }
  ctx.state.stack = parent;
  fs.flow = saved;
  if (e.fallthrough) normal.push(parent);
  if (normal.length === 0 && returned) {
    fs.flow = "return";
    return;
  }
  phiMoved(ctx, parent, normal);
}


/**
 * S5e 块出口拦截（P-25 BE-1、BE-2；core/03 §3.2 块出口局部令牌款）：臂尾值是视图、其 Origin 含本臂内声明的
 * 局部绑定令牌时，块内宿主在块出口先于块外消费者死亡。值经 return 流出时由返回视图溯源报 E0207；
 * 流入外层绑定、赋值、字段、元素或调用实参时在这里报 E0202，并把这些令牌从臂尾来源里去掉，去向不再重复报。
 */
function blockExit(ctx: OwnershipFlowCtx, tail: BcExpr, armStart: number, toRet: boolean): void {
  guardFlowOut(ctx, tail, tail.span, toRet, armStart, ctx.state.armOrg.get(tail)?.guards);
  if (toRet) return;
  if (toDyn(ctx, tail) === null && !isViewTy(ctx, tyOf(ctx, tail))) return;
  const org = ctx.state.armOrg.get(tail)?.org;
  if (org === undefined) return;
  const dead = [...org].filter((t) => {
    const ab = parseArenaGuardBind(t);
    if (ab !== null) return ab.seq >= armStart;
    const inf = tokInfo(ctx, t);
    // core/03 §3.2 块出口款（台账 D39，2026-11-09 用户裁定）：Locals(B) 只计入块内拥有存储的局部绑定（val / var、
    // own 与值拷贝模式绑定）；只借宿主载荷的借用模式绑定（core/02 §4.3，`owned = false`）不拥有存储，来源归属被匹配
    // 的外层宿主，不算。模式绑定在臂这一层声明，块出口时仍在臂的栈上可查；臂内块里的绑定已弹栈，都是 val / var。
    // 宿主是位置时，借用模式绑定派生的视图令牌在 `placeRoots` 里已换成宿主的令牌（台账 D40），这里见到的只剩宿主是
    // 语句级临时值的情形（`lockSrc` 为空）：临时值在整个 match 语句结束时死亡，比臂外的消费者先死，所以这样的借用绑定
    // 仍算臂内局部——视图流出臂进外层绑定同样报 E0202（core/03 §3.4：语句级临时值不得越过本语句进入绑定）
    if (inf === null || inf.kind !== "local" || inf.seq < armStart) return false;
    const b = bindingAt(ctx, inf.name, inf.seq);
    return b === null || b.owned || b.lockSrc.size === 0;
  });
  if (dead.length === 0) return;
  const names = [...new Set(dead.map((t) => parseArenaGuardBind(t)?.name ?? tokInfo(ctx, t)!.name))];
  err(ctx, E0202, tail.span, `块尾视图的来源 ${names.join("、")} 是块内局部，块出口即死亡，视图不能流出块（core/03 §3.2）`);
  for (const t of dead) org.delete(t);
}


function checkLoop(ctx: OwnershipFlowCtx, fs: FlowState, e: Extract<BcExpr, { kind: "loop" }>): void {
  // S2.1：while 的 cond 每次迭代求值，属迭代级折叠域（next/07 §4 措辞“迭代入口”）；
  // for 的 iter 只求值一次，留在循环外作用域。
  const iterOnce = e.iter !== null;
  if (!iterOnce) ctx.state.frameScopeSeqs.push(ctx.state.seqCounter);
  if (e.cond !== null) {
    const mark = ctx.state.stmtHooks.length;
    checkExpr(ctx, fs, e.cond);
    // while 条件里的钩子临时值在本轮条件求值后析构；for 的迭代源不在这里。
    if (!iterOnce) ctx.state.stmtHooks.length = mark;
    // D133：`for own x in own e` 的源由循环接管（逐个移交给循环变量）
    if (iterOnce && e.cond.kind === "own") claimTemp(ctx, e.cond);
  }
  if (e.iterArgs !== undefined && fs.flow === "fall") {
    for (const arg of e.iterArgs) {
      checkExpr(ctx, fs, arg);
      if (fs.flow !== "fall") break;
    }
  }
  const ownIter = iterOnce && e.cond !== null && e.cond.kind === "own" ? { ty: e.cond.inner.src?.ty ?? null } : null;
  if (fs.flow !== "fall") {
    if (!iterOnce) ctx.state.frameScopeSeqs.pop();
    return;
  }
  // P-23b v1.2：用户 iter fn 冻结锁——全量冻结借用接收者与全部只读附加实参；
  // 若经 gc 共享路径到达，同步挂整对象静态冻结锁（拦同根 `g.total += x` 等循环体内写入 → E0202，N7）
  const userIterLockTokens = new Set<string>();
  if (e.isUserIter === true) {
    const lockExprs: BcExpr[] = [];
    if (e.iter !== null && e.iterConsuming !== true) lockExprs.push(e.iter);
    if (e.iterArgs !== undefined) lockExprs.push(...e.iterArgs);
    for (const lx of lockExprs) {
      for (const t of hostLockTokens(ctx, lx)) userIterLockTokens.add(t);
      if (e.iterConsuming !== true && gcInvolves(ctx, lx)) {
        const rp = rootPath(ctx, lx);
        if (rp !== null) {
          const rb = lookup(ctx, rp.name);
          if (rb !== null) userIterLockTokens.add(`local:${rb.name}@${rb.seq}`);
        }
      }
    }
  }
  const parent = ctx.state.stack;
  const entry = cloneOf(ctx, parent);
  // 回边不动点（结构设计卡 §2.5 第 5 条）：循环体跑完，回边上循环前已存在的绑定若多了 guard 来源，下一轮迭代一进来就带着它，
  // 循环体里在重新赋值之前的锁操作 / 交出都要按它判。于是回滚这一趟的全部结论、把增量并进入口再跑；没有增量的循环只跑一趟
  const aug = cloneOf(ctx, parent);
  const rollback = loopRollbackPoint(ctx, fs);
  let bucket: LoopExits;
  let bodyFlow: Flow;
  let bodyStack: Binding[][];
  let backEdges: Binding[][][];
  for (let pass = 1; ; pass++) {
    bucket = { label: e.label, breaks: [], continues: [], depth: parent.length, tmpBase: ctx.ledger.tmps.length, ownIter };
    ctx.state.loops.push(bucket);
    const saved: Flow = fs.flow;
    ctx.state.stack = cloneOf(ctx, aug);
    fs.flow = "fall";
    if (iterOnce) ctx.state.frameScopeSeqs.push(ctx.state.seqCounter);
    if (userIterLockTokens.size > 0) {
      ctx.state.stack.push([{
        name: "__iter_lock",
        mutable: false,
        owned: false,
        storage: "trivial",
        state: "alive",
        mayLive: false,
        dropSrc: { ty: null, path: [], span: e.span },
        ty: null,
        origin: new Set(),
        loan: new Set(),
        loanGen: 0,
        activeGens: new Set([0]),
        lockSrc: new Set(userIterLockTokens),
        isParam: false,
        mode: null,
        seq: ctx.state.seqCounter++,
      }]);
    }
    checkStmts(ctx, fs, e.body);
    if (userIterLockTokens.size > 0) ctx.state.stack.pop();
    ctx.state.frameScopeSeqs.pop();
    bodyFlow = fs.flow;
    bodyStack = ctx.state.stack;
    ctx.state.loops.pop();
    ctx.state.stack = parent;
    fs.flow = saved;
    backEdges = [...bucket.continues];
    if (bodyFlow === "fall") backEdges.push(bodyStack);
    if (!mergeGuardDelta(ctx, aug, backEdges) || pass > LOOP_GUARD_PASS_CAP) break;
    if (pass === LOOP_GUARD_PASS_CAP) {
      // FC-9：到上限仍有增量——把出现过的全部围栏来源并进所有可携带 guard 的循环前绑定，再跑最后一趟（宁可多报不少报），并记能力缺口
      skip("guard-loop-cap", "capability", `${e.span.file}:${e.span.startLine}`);
      saturateFenceSrc(ctx, aug, backEdges);
    }
    rollback();
  }
  noteBackEdges(ctx, parent, entry, backEdges, e.span);
  // S2.1b-2 O1：出环汇合 = 父栈 ∪ 体尾 ∪ 各 break / continue 边——
  // 循环体内对外层绑定的视图源吸收（克隆栈上）必须写回父栈，否则 `return o` 漏查
  const alts: Binding[][][] = [parent, ...bucket.breaks, ...bucket.continues];
  if (bodyFlow === "fall") alts.push(bodyStack);
  phiMoved(ctx, parent, alts);
}


/**
 * 循环不动点的回滚点（结构设计卡 §2.5 第 5 条）：记下循环体会改写的检查器状态，返回恢复函数。栈本身由 checkLoop 每趟从入口克隆，不在这里。
 * 不需要回滚的成员字段及理由见设计卡同条（`curImpl` 只增并集；`inDrop` 等函数级；`erasing` / `callReserve` 进出成对），
 * `tests/sema/run_tests.ts` 的 FC-10 用例按这两张清单核对 Checker 的可变成员字段
 */
function loopRollbackPoint(ctx: OwnershipFlowCtx, fs: FlowState): () => void {
  const nDiag = ctx.ledger.diagnostics.length;
  const nUnknown = ctx.ledger.unknownSites;
  const skips = skipMark();
  const arm = new Map(ctx.state.armOrg);
  const seq = ctx.state.seqCounter;
  const nHooks = ctx.state.stmtHooks.length;
  const nHookMarks = fs.stmtHookMarks.length;
  const frames = [...ctx.state.frameScopeSeqs];
  const reported = ctx.state.closureBoundary !== null ? [...ctx.state.closureBoundary.reported] : null;
  // D133：析构点事实与语句级临时值只增（结算把本语句的项换成保留项，长度不低于进循环时）；按长度回滚
  const nDrops = ctx.ledger.dropLog.length;
  const nTmps = ctx.ledger.tmps.length;
  return () => {
    ctx.ledger.dropLog.length = nDrops;
    ctx.ledger.tmps.length = nTmps;
    ctx.ledger.diagnostics.length = nDiag;
    ctx.ledger.unknownSites = nUnknown;
    skipRollback(skips);
    ctx.state.armOrg = new Map(arm);
    ctx.state.seqCounter = seq;
    ctx.state.stmtHooks.length = nHooks;
    fs.stmtHookMarks.length = nHookMarks;
    ctx.state.frameScopeSeqs = [...frames];
    if (reported !== null && ctx.state.closureBoundary !== null) {
      ctx.state.closureBoundary.reported.clear();
      for (const r of reported) ctx.state.closureBoundary.reported.add(r);
    }
  };
}


/** 回边上循环前已存在的绑定新增的 guard 来源并进循环入口栈 `aug`（新数组）；有新增返回 true */
function mergeGuardDelta(ctx: OwnershipFlowCtx, aug: Binding[][], edges: readonly Binding[][][]): boolean {
  let grew = false;
  for (let i = 0; i < aug.length; i++) {
    const frame = aug[i];
    if (frame === undefined) continue;
    for (let j = 0; j < frame.length; j++) {
      const slot = frame[j];
      if (slot === undefined) continue;
      for (const edge of edges) {
        const now = edge[i]?.[j];
        if (now === undefined || now.name !== slot.name || now.seq !== slot.seq || now.guardSrc === undefined) continue;
        const have = new Set((slot.guardSrc ?? []).map(guardSrcKey));
        if (now.guardSrc.some((g) => !have.has(guardSrcKey(g)))) {
          slot.guardSrc = unionGuardSrc(slot.guardSrc, now.guardSrc);
          grew = true;
        }
      }
    }
  }
  return grew;
}


/** FC-9：回边上出现过的全部 `fence` 来源并进入口栈里每个可携带 guard 的绑定 */
function saturateFenceSrc(ctx: OwnershipFlowCtx, aug: Binding[][], edges: readonly Binding[][][]): void {
  const all: GuardSrc[] = [];
  for (const st of [aug, ...edges]) for (const fr of st) for (const b of fr) for (const g of b.guardSrc ?? []) if (g.kind === "fence") all.push(g);
  for (const fr of aug) for (const b of fr) if (mayCarryGuard(ctx, b.ty)) b.guardSrc = unionGuardSrc(b.guardSrc, all);
}


function noteBackEdges(ctx: OwnershipFlowCtx, 
  parent: Binding[][],
  entry: Binding[][],
  edges: readonly Binding[][][],
  span: SourceSpan,
): void {
  const reported = new Set<string>();
  for (const edge of edges) {
    for (let i = 0; i < entry.length; i++) {
      const frame = entry[i];
      if (frame === undefined) continue;
      for (let j = 0; j < frame.length; j++) {
        const was = frame[j];
        const now = edge[i]?.[j];
        if (was === undefined || now === undefined) continue;
        if (was.state !== "alive" || now.state !== "moved") continue;
        if ((!was.owned || bindingStorage(ctx, was) === "trivial") && !isExclusiveViewCore(was.ty)) continue;
        if (!reported.has(was.name)) {
          reported.add(was.name);
          err(ctx, E0201, span, `循环回边上看见 ${was.name} 已移交。下一次迭代还会用到它`);
        }
        const live = parent[i]?.[j];
        if (live !== undefined) live.state = "moved";
      }
    }
  }
}


/** 闭包体：独立执行帧，栈、控制流和 break 都不外溢到定义处（闭包体在调用时才执行）。
 *  extraBinds：闭包环境盒绑定（own / copy 捕获）压栈顶，体内解析到捕获值而非外层已移交位。
 *  压新的 LocalFrame 水位（闭包的 new stack 分配死于闭包返回）。
 *  `mask` / `uncheck` / `rcheck` 块不走这里：它们是词法块，在当前栈上按块检查（台账 D111） */
function checkClosureBody(ctx: OwnershipFlowCtx, fs: FlowState, body: readonly BcStmt[], extraBinds: Binding[]): void {
  const savedStack = ctx.state.stack;
  const savedFlow = fs.flow;
  const savedLoops = ctx.state.loops;
  ctx.state.stack = cloneOf(ctx, savedStack);
  if (extraBinds.length > 0) ctx.state.stack.push(extraBinds);
  fs.flow = "fall";
  ctx.state.loops = [];
  ctx.state.frameScopeSeqs.push(ctx.state.seqCounter);
  checkStmts(ctx, fs, body);
  // D133：闭包体正常走完（没有 return），岛边界以上的帧（形参、体内局部；环境盒绑定不可能仍持有：own 捕获已在构造点计入）在体末析构
  if (fs.flow === "fall") for (let i = ctx.state.stack.length - 1; i >= savedStack.length; i--) dropFrame(ctx, i);
  ctx.state.frameScopeSeqs.pop();
  ctx.state.stack = savedStack;
  fs.flow = savedFlow;
  ctx.state.loops = savedLoops;
}


function checkStmt(ctx: OwnershipFlowCtx, fs: FlowState, st: BcStmt, tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
  fs.stmtHookMarks.push(ctx.state.stmtHooks.length);
  const tmpMark = ctx.ledger.tmps.length;
  checkStmtBody(ctx, fs, st, tailDest, tailExpectedTy);
  settleTemps(ctx, tmpMark);
  const mark = fs.stmtHookMarks.pop();
  if (mark !== undefined) ctx.state.stmtHooks.length = mark;
}


function checkStmtBody(ctx: OwnershipFlowCtx, fs: FlowState, st: BcStmt, tailDest?: BranchDest, tailExpectedTy: CoreType | null = null): void {
  switch (st.kind) {
    case "block":
      checkBlock(ctx, fs, st.stmts, tailDest, tailExpectedTy);
      break;
    case "fence":
      // `rcheck` 围栏是词法块（next/00 §2.2 第 5 条）：在当前栈上压一层普通块帧，块内对外层绑定的移交、drop、
      // break / continue、return 都对外层生效（台账 D111）。入口记下水位与清单根的声明序，供围栏 guard 的来源定位所属围栏
      {
        const rootSeqs = new Map<string, number>();
        for (const n of st.names) { const r = lookup(ctx, n); if (r !== null) rootSeqs.set(n, r.seq); }
        ctx.state.fences.push({ startSeq: ctx.state.seqCounter, rootSeqs });
        try { checkBlock(ctx, fs, st.body, tailDest, tailExpectedTy); } finally { ctx.state.fences.pop(); }
      }
      break;
    case "bind":
      checkBind(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st);
      break;
    case "assign":
      checkAssign(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st);
      break;
    case "return":
      checkReturn(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st.value, st.span);
      if (st.value !== null) claimTemp(ctx, st.value);
      dropAll(ctx, st.span);
      fs.flow = "return";
      break;
    case "yield":
      checkYield(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st.value, st.span);
      // P-23b v1.2 §3.2.1 #1：yield 在 CFG 上显式分叉出调用方提前退出边，记录当前活跃局部及残余 self 的析构事实
      noteExitEdge(ctx, st.span, ctx.ledger.tmps.length);
      break;
    case "raise":
      // C3.2：错误载荷是比一切栈源长寿的去向，视图不得进入（core/03 §3.1）
      if (st.value !== null && isViewTy(ctx, tyOf(ctx, st.value))) {
        err(ctx, E0203, st.span, "视图不得进入错误载荷：错误去向比一切栈源长寿");
      }
      // 与 return 同构：投递值按返回规则消费，随后全量析构并发散。
      checkReturn(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st.value, st.span, true, true);
      if (st.value !== null) claimTemp(ctx, st.value);
      dropAll(ctx, st.span);
      fs.flow = "return";
      break;
    case "break":
      jumpLoop(ctx, fs, "break", st.label, st.span);
      break;
    case "continue":
      jumpLoop(ctx, fs, "continue", st.label, st.span);
      break;
    case "expr":
      if (tailDest === "value") evalProducedValue(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st.expr, tailExpectedTy);
      else if (tailDest === "ret" || tailDest === "raise") checkReturnArmTail(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), st.expr, tailDest === "raise");
      else if (st.produced === true) checkExpr(ctx, fs, st.expr, "value", tailExpectedTy);
      else checkExpr(ctx, fs, st.expr, "discard");
      // 返回 `never` 的调用是原子终止语句（next/00 §2.2 第 1 条）：含非丢弃壳臂尾在内的全部去向均生效，
      // 避免产值/返回壳臂尾的发散调用丢失不可达判定
      if (fs.flow === "fall" && isNeverCall(ctx, st.expr)) {
        dropAll(ctx, st.span);
        fs.flow = "return";
      }
      break;
    default: {
      // FC-8（结构设计卡 §5）：新增的 BcStmt 变体必须在这里显式处理，不能静默跳过
      const _exhaustive: never = st;
      return _exhaustive;
    }
  }
}


/** `left ?? return/break/continue`：失败边克隆现场走一遍，随后还原。 */
function checkCoalesce(ctx: OwnershipFlowCtx, fs: FlowState, e: Extract<BcExpr, { kind: "coalesce" }>, expectedTy: CoreType | null = null): void {
  // D133：失败边上左侧为空，不析构左侧求值登记的临时值（只记它之前登记的）
  const tmpMark = ctx.ledger.tmps.length;
  evalProducedValue(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.left, expectedTy);
  const savedStack = ctx.state.stack;
  const savedFlow = fs.flow;
  ctx.state.stack = cloneOf(ctx, savedStack);
  fs.flow = "fall";
  if (e.form === "return") {
    checkReturn(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.value, e.span);
    if (e.value !== null) claimTemp(ctx, e.value);
    dropAll(ctx, e.span, tmpMark);
  } else {
    jumpLoop(ctx, fs, e.form, e.label, e.span, tmpMark);
  }
  ctx.state.stack = savedStack;
  fs.flow = savedFlow;
  // 成功边的值就是左侧的值：透传别名
  ctx.ledger.tmps.push({ e, ty: null, claimed: false, fwd: [e.left] });
}


export function checkExpr(ctx: OwnershipFlowCtx, fs: FlowState, e: BcExpr, dest: BranchDest = "value", expectedTy: CoreType | null = null): void {
  // P-25 DO-3 + S2.4-1 Q3 / G-43：擦除为栈 `dyn` / `mut dyn` 禁止源自 `gc` 对象或经 `gc` 路径到达的位置（E0215）；
  // 合法位置的 `mut dyn` 要求可变且未冻结的位置
  const td = toDyn(ctx, e);
  if (td !== null && gcInvolves(ctx, e)) {
    errGcView(ctx, e.span, "禁止将 `gc` 托管对象或经 `gc` 路径到达的位置擦除为栈 `dyn` / `mut dyn`（请改用 `gc dyn Trait`，next/01 §2.1、G-43）");
  } else if (td !== null && td.mut) {
    if (checkPlaceWritable(ctx, { kind: "mut_use", expr: e, fallback: `mut dyn 借用需要可变位置（var 或 mut 形参）` }, e.span)) {
      checkFrozen(ctx, e, e.span, "mut dyn 借用");
    }
  }
  switch (e.kind) {
    case "literal":
    case "opaque":
      break;
    case "interp":
      // P-06 v2.2 §3.1.2 #3 / #5：插值槽从左到右按只读借用求值（永不隐式移交 UniqueMove）；
      // 先对外层调用预约做槽结果（PlaceRoot / Origin）冲突检验，拦截 fmt.write(mut sb, f"{sb}" / f"{sb.as_str()}" / f"{fmt.debug(sb)}") 报 E0106；
      // 随后按两阶段语义剥离本层预约检查槽内表达式，使 fmt.write(mut sb, f"len={sb.len()}") 合法通过
      for (const slot of e.slots) {
        if (reserveConflict(ctx, slot, "read", slot.span)) continue;
        withoutTopCallReserve(ctx, () => {
          checkExpr(ctx, fs, slot, "value");
        });
      }
      break;
    case "ident":
    case "self": {
      const path = rootPath(ctx, e);
      if (path !== null) {
        noteMoved(ctx, path, e.span);
        exclusivePlace(ctx, e, e.span); // C3.3 M5：mut dyn 独占借用期禁只读访问（E0106）
      }
      break;
    }
    case "field": {
      const path = rootPath(ctx, e);
      if (path !== null) {
        notePlaceFailEdges(ctx, e);
        noteMoved(ctx, path, e.span);
        exclusivePlace(ctx, e, e.span);
      } else {
        // D374a（Q1 方案 A2）：连续 `?.` 链由最外层统一判定结果是否为 UniqueMove，向下跳过中间 optional 段直检根宿主
        let cur: BcExpr = e.target;
        while (cur.kind === "field" && cur.optional) cur = cur.target;
        checkExpr(ctx, fs, cur);
        // D133 设计卡 §10.5 第 3 条：`T ! E` 上的 `?.` 失败边由 D96 改写后的 unwrap 分支记（见 notePlaceFailEdges 注释）；`T?` 只在表达式内短路
      }
      if (e.optional) {
        const ft = tyOf(ctx, e);
        if (ft !== null && classify(ctx, ft) === "unique") {
          err(ctx, 
            E0211,
            e.span,
            "可选链 `?.` 不能从可空宿主按值读出 UniqueMove 字段（须构造新的可选值）；请改用 `if ... is some(x)` / `match` 窄化借用",
          );
        }
      }
      break;
    }
    case "index": {
      const opCall = indexOpCall(ctx, e);
      if (opCall !== null) {
        checkCall(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), opCall);
        break;
      }
      // S2.3-1a：平凡 arena 对象内联数组区间切片借用（`b.get_mut()?.ids[0..2]`）禁借用 → E0325（next/04 §4.2）
      const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
      const isRangeIdx = idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
      if (isRangeIdx && isFromArenaTrivialObj(ctx, e.target)) {
        emitArenaTrivialBorrowForbidden(arenaEmit(ctx), e.span, "的内联数组做区间切片借用");
      }
      // S2.4-1 E0215 第 ① 检查点（next/03 §8.1）：经 `gc` 路径的容器/字符串区间切片产出 `[]T` / `str` 视图，报 E0215
      if (isRangeIdx && gcInvolves(ctx, e.target)) {
        errGcView(ctx, e.span, "禁止对经 `gc` 路径到达的容器或字符串做区间切片创建视图（next/03 §8.1）");
      }
      // 下标位置：目标为路径（含 r?[0]）按位置只读，不误触发 unwrap 消费（设计卡 FC-4）；否则正常求值
      const tpath = rootPath(ctx, e.target);
      if (!isRangeIdx && tpath !== null) {
        notePlaceFailEdges(ctx, e.target);
        noteMoved(ctx, tpath, e.target.span);
        exclusivePlace(ctx, e.target, e.target.span);
      } else {
        checkExpr(ctx, fs, e.target);
      }
      checkExpr(ctx, fs, e.index);
      break;
    }
    case "unwrap": {
      const tmpMark = ctx.ledger.tmps.length;
      // D359（core/01 §6 第 4 条，设计卡 FC-1）：直接对具名位置解包产值（非 await、非栈 dyn 借用擦除）按消费位校验
      if (e.await !== true && toDyn(ctx, e) === null && rootPath(ctx, e.inner) !== null) {
        copyPlace(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e);
      } else {
        checkExpr(ctx, fs, e.inner);
        if (e.await === true) noteAwaitWithGuards(ctx, e.span);
        // D133：`?` 失败边是函数出口——不改 σ，在当前状态上记析构点（可失败的内层本身不在失败边析构）
        else noteExitEdge(ctx, e.span, tmpMark);
      }
      ctx.ledger.tmps.push({ e, ty: null, claimed: false, fwd: [e.inner] });
      break;
    }
    case "deref": {
      // P-28 + D359（设计卡 FC-4）：`*e` 路径目标（如 *(r?)）按位置只读，不误触发 unwrap 消费；noteMoved 保持 e.inner.span
      const dpath = rootPath(ctx, e);
      if (dpath !== null) {
        notePlaceFailEdges(ctx, e);
        noteMoved(ctx, dpath, e.inner.span);
        exclusivePlace(ctx, e, e.span);
      } else {
        checkExpr(ctx, fs, e.inner);
      }
      break;
    }
    case "unscopedOwn":
      // 台账 D159（core/02 §4.3）：这个位置没有 is 绑定的作用域，own 只会消费被测值
      err(ctx, E0211, e.span, "这里的 own 绑定没有作用域：own 只会消费被测值。own 绑定只能写在 match 臂的模式里，或 if / while / guard 条件的顶层、&& 链里；写在 ||、! 之内、值位置、match 臂守卫里时，改成不带 own 的借用绑定，或把 is 挪到有作用域的条件里");
      checkExpr(ctx, fs, e.inner);
      break;
    case "own":
      // E0221：drop 语句只收 NeedsDrop 值——TrivialCopy 与视图没有要释放的所有权。
      // S2.3-3：仅真正含延期存储域（gc / shared / raw）的类型记 gated（尽量取精确切片归属）；
      // heap dyn（UniqueMove ∧ NeedsDrop）与含类型形参的非具体类型（core/02 §3.4 第 6 条经 drop_fn 合法）在现场局部识别，不改动共享 hasUnknown；
      // 其余未知片段不得静默放行，记入 capability 跳过点接受门禁审计。
      if (e.drop === true) {
        const t = tyOf(ctx, e.inner);
        const containsTypeParamLocal = (ct: CoreType | null, seen = new Set<string>()): boolean => {
          if (ct === null) return false;
          switch (ct.kind) {
            case "const":
            case "unknown": return false;
            case "slice":
            case "array": return containsTypeParamLocal(ct.elem, seen);
            case "star":
            case "nullable": return containsTypeParamLocal(ct.inner, seen);
            case "tuple": return ct.items.some((x) => containsTypeParamLocal(x, seen));
            case "closure": return [ct.ret, ...ct.params].some((x) => containsTypeParamLocal(x, seen));
            case "name": {
              if (ctx.fn.curTypeParams.has(ct.name)) return true;
              if (ct.args.some((a) => containsTypeParamLocal(a, seen))) return true;
              if (seen.has(ct.name)) return false;
              const st = ctx.in.model.structs.get(ct.name);
              if (st !== undefined) {
                seen.add(ct.name);
                const r = st.fields.some((f) => containsTypeParamLocal(f.ty, seen));
                seen.delete(ct.name);
                return r;
              }
              const en = ctx.in.model.enums.get(ct.name);
              if (en !== undefined) {
                seen.add(ct.name);
                const r = en.variants.some((v) => v.payload.some((p) => containsTypeParamLocal(p, seen)));
                seen.delete(ct.name);
                return r;
              }
              return false;
            }
          }
        };
        const isHeapDyn = t !== null && t.kind === "star" && isDynTy(ctx, t.inner);
        const hasGenericParam = t !== null && containsTypeParamLocal(t);
        if (t !== null && deferredIn(t)) {
          const owner = exactGatedOwnerOfTypeExpr(e.inner.src?.ty) ?? "S2.4–S4.1";
          skip("E0221", "gated", `${e.span.file}:${e.span.startLine} [${owner}：含延期存储域类型，随对应切片放开补类型]`);
        } else if (t !== null && hasUnknown(ctx.in.model, t, ctx.fn.curTypeParams) && !isDynTy(ctx, t) && !isHeapDyn && !hasGenericParam) {
          skip("E0221", "capability", `${e.span.file}:${e.span.startLine} [E0221 目标类型含未解析片段]`);
        }
        // S1.3 验收 B4：栈 dyn / mut dyn 是借用视图——trait 名实参不在类型表里，
        // hasUnknown 的 Q4 豁免不得盖过"视图无可释放内容"判定
        if (
          t !== null &&
          (isDynTy(ctx, t) ||
            (!hasUnknown(ctx.in.model, t, ctx.fn.curTypeParams) &&
              (classify(ctx, t) === "trivial" || isViewTy(ctx, t))))
        ) {
          err(ctx, E0221, e.span, "drop 的对象必须是 NeedsDrop 值，TrivialCopy 与视图没有要释放的所有权");
          break;
        }
        // D133 计入点 2：`drop x` 在此析构
        noteDrop(ctx, 2, "drop", e.span, e.inner.src?.ty ?? null);
      }
      ownPlace(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.inner);
      // D133：消费型模式的宿主——`own` 绑定拿走的部分之外，其余在此析构（设计卡 §10.6）
      if (e.keep !== undefined) noteDrop(ctx, 1, "residual", e.span, e.inner.src?.ty ?? null, [], e.keep);
      if (e.drop === true || e.keep !== undefined) claimTemp(ctx, e.inner);
      break;
    case "call":
      checkCall(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e);
      break;
    case "coalesce":
      checkCoalesce(ctx, fs, e, expectedTy);
      break;
    case "closure": {
      // 捕获表先行求值：own 移交、mut 需可变位置、copy / 默认按读
      // guard 被闭包捕获（next/05 §5.2）：闭包可能活得比 guard 的词法区间长，W0201
      for (const c of e.captures) {
        const capSrc = c.srcName ?? c.name;
        const cb = c.init === null ? lookup(ctx, capSrc) : null;
        const ct = c.init !== null ? tyOf(ctx, c.init) : (cb?.ty ?? null);
        // `rcheck` 围栏的 guard 逃逸归 E0227（decl_check），不叠 W0201
        if (containsGuard(ctx.in.model, ct) && cb?.guardSrc?.some((g) => g.kind === "fence") !== true) warnGuard(ctx, c.span, `guard ${c.name} 被闭包捕获：闭包的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
      }
      for (const c of e.captures) {
        if (c.init !== null) {
          // E0225：copy 捕获只收 TrivialCopy / SharedValue（core/02 §4.6；视图不算）
          if (c.mode === "copy") {
            const ct = tyOf(ctx, c.init);
            if (ct !== null && (isViewTy(ctx, ct) || classify(ctx, ct) === "unique")) {
              err(ctx, E0225, c.span, `copy 捕获的值不是 TrivialCopy / SharedValue 类型`);
            }
          }
          if (c.mode === "own") {
            // D133 计入点 6（Q1-A）：闭包构造点并入 own 捕获值的 DropEff
            ownPlace(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), c.init);
            noteDrop(ctx, 6, "construct", c.span, c.init.src?.ty ?? null);
            claimTemp(ctx, c.init);
          } else checkExpr(ctx, fs, c.init);
          continue;
        }
        const capSrc = c.srcName ?? c.name;
        const ident: BcExpr = { kind: "ident", name: capSrc, span: c.span };
        if (c.mode === "own") {
          const cb = lookup(ctx, capSrc);
          if (cb !== null) noteDrop(ctx, 6, "construct", c.span, cb.dropSrc.ty, cb.dropSrc.path);
          ownPlace(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), ident);
        }
        else if (c.mode === "mut") {
          if (alreadyMoved(ctx, ident)) err(ctx, E0201, c.span, "捕获目标已移交");
          else if (checkPlaceWritable(ctx, { kind: "mut_use", expr: ident, fallback: "mut 捕获需要 var 或 mut 绑定" }, c.span)) {
            checkFrozen(ctx, ident, c.span, "mut 捕获");
          }
        } else if (c.mode === "copy") {
          // E0225：同上，按被借绑定类型判定
          const b = lookup(ctx, capSrc);
          const ct = b?.ty ?? null;
          if (ct !== null && (isViewTy(ctx, ct) || classify(ctx, ct) === "unique")) {
            err(ctx, E0225, c.span, `copy 捕获的 ${bindLabel(ctx, capSrc, b?.isStatic)} 不是 TrivialCopy / SharedValue 类型`);
          }
          checkExpr(ctx, fs, ident);
        } else {
          // P-38 规则 3 #13：默认捕获独占视图（`mut []T` / `mut dyn`）要求绑定处于 Alive（防止冻结期再捕获）
          const b = lookup(ctx, capSrc);
          if (b !== null && isExclusiveViewCore(b.ty)) {
            checkFrozen(ctx, ident, c.span, "独占视图闭包捕获");
          }
          checkExpr(ctx, fs, ident);
        }
      }
      // 闭包体是内岛：return 与 FlowImpl 归属闭包自身，不外溢到外层函数。
      // E0212：设捕获边界——体内解析到边界以下的外层绑定即隐式捕获。
      const sFn = ctx.fn.curFn;
      const sRet = ctx.fn.curRet;
      const sImpl = ctx.state.curImpl;
      const sLegal = ctx.fn.legalRet;
      const sTp = ctx.fn.curTypeParams;
      const sBound = ctx.state.closureBoundary;
      ctx.fn.curFn = null;
      // S2.1b-2：未标注 ret 的闭包按体尾 return 值定型——产出视图同样过逃逸检查
      let inferredRet = e.ret;
      if (inferredRet === null) {
        // 体尾 return（O3 脱糖产物：箭头 / 块尾值）的定型，取不到则保持未知
        let stmts: readonly BcStmt[] = e.body;
        for (let s = stmts[stmts.length - 1]; s !== undefined && s.kind === "block"; s = stmts[stmts.length - 1]) {
          stmts = s.stmts;
        }
        const tailStmt = stmts[stmts.length - 1];
        if (tailStmt !== undefined && tailStmt.kind === "return" && tailStmt.value !== null) {
          inferredRet = tyOf(ctx, tailStmt.value);
        }
      }
      ctx.fn.curRet = inferredRet;
      ctx.state.curImpl = null;
      // 验收 B3：闭包体内 return 按闭包自身 ret 检查——Legal(ret) 同形参规则重建
      const clLegal = new Set<string>(["static"]);
      for (const p of e.params) {
        if (isViewTy(ctx, p.ty)) clLegal.add(`in:${p.name}`);
        if (placeCanEscape(ctx.in.model, p, ctx.fn.curTypeParams)) clLegal.add(`place:${p.name}`);
      }
      // S2.1b-2 O4（验收 B2）：In(env) 补位——捕获的全部来源令牌对闭包体内合法
      // （core/03 §2：捕获的视图可流出闭包，拦截点在调用结果 g() 的 Origin 继承）。
      // unknown / temp 不合法：证不出的照旧拦。
      for (const c of e.captures) {
        const capSrc = c.srcName ?? c.name;
        const org =
          c.init !== null ? originSet(ctx, c.init, true).org : (lookup(ctx, capSrc)?.origin ?? new Set<string>());
        for (const t of org) {
          const r = tokRootForm(ctx, t);
          if (r !== "unknown" && r !== "temp") clLegal.add(r);
        }
      }
      ctx.fn.legalRet = clLegal;
      ctx.state.closureBoundary = {
        depth: ctx.state.stack.length,
        allowed: new Set(e.captures.map((c) => c.name)),
        reported: new Set(),
        tmpBase: ctx.ledger.tmps.length,
      };
      // own / copy 捕获在体内是闭包环境盒中的独立绑定（m-2 修复）：
      // 外层位已移交 / 复制，体内名重新绑定为 Alive 的闭包自有值；
      // mut / 默认借用捕获仍解析到外层位置（借用共享同一位；简写捕获静态时按 c.name 映射只读非拥有视图）。
      const capBinds: Binding[] = [];
      for (const c of e.captures) {
        const capSrc = c.srcName ?? c.name;
        const b = lookup(ctx, capSrc);
        if (c.mode !== "own" && c.mode !== "copy") {
          if (c.srcName !== undefined && c.srcName !== c.name && b !== null) {
            capBinds.push({
              ...b,
              name: c.name,
              origin: new Set(b.origin),
              loan: new Set(b.loan),
              loanGen: b.loanGen,
              activeGens: new Set(b.activeGens),
              lockSrc: new Set(),
              seq: ctx.state.seqCounter++,
            });
          }
          continue;
        }
        const ty = c.init !== null ? tyOf(ctx, c.init) : (b?.ty ?? null);
        capBinds.push({
          name: c.name,
          mutable: true,
          owned: c.mode === "own",
          storage: b?.storage ?? (ty !== null ? classify(ctx, ty) : "shared"),
          state: "alive",
          // D133（Q1-A）：环境盒里的 own 捕获值已在构造点计入，闭包岛出口不再记
          mayLive: false,
          dropSrc: { ty: null, path: [], span: c.span },
          ty,
          origin: b !== null ? new Set(b.origin) : new Set(),
          loan: b !== null ? new Set(b.loan) : new Set(),
          loanGen: 0,
          activeGens: new Set([0]),
          lockSrc: new Set(),
          isParam: false,
          mode: null,
          seq: ctx.state.seqCounter++,
          // 环境盒绑定继承捕获前外层绑定的 guard 来源（结构设计卡 §2.5 第 6 条）
          ...(c.init !== null ? (() => { const g = guardSources(ctx, c.init); return g.length > 0 ? { guardSrc: g } : {}; })()
            : b?.guardSrc !== undefined ? { guardSrc: b.guardSrc } : {}),
        });
      }
      // 闭包形参是体内的局部绑定（台账 D53）：与外层同名时遮蔽外层，不是隐式捕获
      const paramBinds = e.params.map((p) => paramBinding(ctx, p, ctx.state.seqCounter++));
      // 闭包体的入口水位取在环境盒绑定与形参之后：闭包体里写进不是闭包体内新建的绑定，按围栏外判（结构设计卡 §2.6 第 2 行条件 ⑤）
      ctx.state.closureBoundary.entrySeq = ctx.state.seqCounter;
      checkClosureBody(ctx, fs, e.body, [...capBinds, ...paramBinds]);
      ctx.fn.curFn = sFn;
      ctx.fn.curRet = sRet;
      ctx.state.curImpl = sImpl;
      ctx.fn.legalRet = sLegal;
      ctx.fn.curTypeParams = sTp;
      ctx.state.closureBoundary = sBound;
      break;
    }
    case "const_block": {
      // S3-Spin-3：const { ... } 在完全隔离的空作用域栈中检查内部借用/可变性，绝不污染外层流状态
      const sStack = ctx.state.stack;
      const sFn = ctx.fn.curFn;
      const sRet = ctx.fn.curRet;
      const sImpl = ctx.state.curImpl;
      const sLegal = ctx.fn.legalRet;
      const sBound = ctx.state.closureBoundary;
      const sFlow = fs.flow;
      ctx.state.stack = [[]];
      ctx.fn.curFn = null;
      ctx.fn.curRet = null;
      ctx.state.curImpl = null;
      ctx.fn.legalRet = new Set(["static"]);
      ctx.state.closureBoundary = null;
      fs.flow = "fall";
      try {
        for (const st of e.body) {
          if (fs.flow !== "fall") break;
          checkStmt(ctx, fs, st);
        }
      } finally {
        ctx.state.stack = sStack;
        ctx.fn.curFn = sFn;
        ctx.fn.curRet = sRet;
        ctx.state.curImpl = sImpl;
        ctx.fn.legalRet = sLegal;
        ctx.state.closureBoundary = sBound;
        fs.flow = sFlow;
      }
      break;
    }
    case "seq": {
      // 台账 D342（设计卡 FC-4）：`a ?? b` 两侧均产值消费且右侧短路（克隆栈 + phiMoved 守恒 mayLive）；右侧发散调用不并入汇合
      if (e.op === "??" && e.exprs.length === 2) {
        const tmpMark = ctx.ledger.tmps.length;
        ctx.ledger.tmps.push({ e, ty: null, claimed: false, fwd: [...e.exprs] });
        evalProducedValue(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.exprs[0]!, expectedTy);
        if (fs.flow !== "fall") break;
        const parent = ctx.state.stack;
        const saved = fs.flow;
        ctx.state.stack = cloneOf(ctx, parent);
        fs.flow = "fall";
        evalProducedValue(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.exprs[1]!, expectedTy);
        if (fs.flow === "fall" && isNeverCall(ctx, e.exprs[1]!)) {
          dropAll(ctx, e.exprs[1]!.span, tmpMark);
          fs.flow = "return";
        }
        const alts: Binding[][][] = [parent];
        if (fs.flow === "fall") alts.push(ctx.state.stack);
        ctx.state.stack = parent;
        fs.flow = saved;
        phiMoved(ctx, parent, alts);
        break;
      }
      // D133 计入点 6：`new gc` / `new shared` 在构造点计入操作数的 DropEff（`gc U` / `shared U` 自身为空）
      if (e.src?.kind === "NewExpr" && (e.src.head.ctor === "gc" || e.src.head.ctor === "shared")) noteDrop(ctx, 6, "construct", e.span, e.src.operand.ty ?? null);
      if (e.op !== undefined && e.exprs.length === 1) {
        const opnd = e.exprs[0]!;
        const ot = tyOf(ctx, opnd.kind === "own" ? opnd.inner : opnd);
        const base = ot !== null ? autoDeref(ot) : null;
        const sig = base !== null ? selectOperator(ctx.in.model, base, e.op, 1)?.ms.sig : undefined;
        if (sig !== undefined && sig.params.length === 1) {
          checkArg(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), { mode: null, expr: opnd, span: opnd.span }, sig.params[0]!);
          break;
        }
      }
      if (e.op !== undefined && e.exprs.length === 2) {
        const left = e.exprs[0]!;
        const right = e.exprs[1]!;
        const lt = tyOf(ctx, left.kind === "own" ? left.inner : left);
        const base = lt !== null ? autoDeref(lt) : null;
        const opKey = e.op === "==" || e.op === "!=" ? "==" : e.op;
        const sig = base !== null ? selectOperator(ctx.in.model, base, opKey, 2)?.ms.sig : undefined;
        if (sig !== undefined && sig.params.length === 2) {
          withCallReserve(ctx, () => {
            checkArg(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), { mode: null, expr: left, span: left.span }, sig.params[0]!);
            checkArg(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), { mode: null, expr: right, span: right.span }, sig.params[1]!);
          });
          break;
        }
      }
      // S1.6 B1（F6）：元组 / 数组字面量元素同为消费位置；带 op 的 seq 是算符操作数，只读求值
      if (e.op === undefined) {
        // S2.3-1a：`new arena(a) T { ... }` 的首项 `a` 是只读借用（不消费 BumpArena），其余按消费位检查
        if (e.src?.kind === "NewExpr" && e.src.head.ctor === "arena" && e.src.head.arena !== null && e.exprs.length >= 1) {
          checkExpr(ctx, fs, e.exprs[0]!);
          evalSiblings(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.exprs.slice(1).map((x) => ({ expr: x })));
        } else {
          // P-35 R4：`new heap` / `new handle` 装箱局部必死 BumpArena 产物或含其捕获的堆闭包 → E0322（W0204 已退役）
          if (e.src?.kind === "NewExpr" && (e.src.head.ctor === "heap" || e.src.head.ctor === "handle")) {
            for (const x of e.exprs) {
              if (x.kind === "closure") {
                for (const c of x.captures) {
                  const locals = c.init !== null
                    ? r4LocalsOf(ctx, c.init)
                    : (lookup(ctx, c.srcName ?? c.name)?.arenaDomainSrc?.r4Locals ?? []);
                  emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), c.span, "closure", locals, ctx.fn.movedOutLocalArenas);
                }
              } else {
                emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), e.span, "store", r4LocalsOf(ctx, x), ctx.fn.movedOutLocalArenas);
              }
            }
          }
          const tupTarget = expectedTy !== null ? peelNullable(expectedTy) : null;
          const tupItems = tupTarget !== null && tupTarget.kind === "tuple" ? tupTarget.items : null;
          evalSiblings(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.exprs.map((x, i) => ({ expr: x, destTy: tupItems?.[i] ?? null })));
        }
      } else for (const x of e.exprs) checkExpr(ctx, fs, x);
      break;
    }
    case "struct":
    case "alloc": {
      // S1.6 B1（core/02 §3.1 第 4 条 F6）：字面量字段是消费位置，UniqueMove 须写 own；结构体/枚举字段禁放独占视图（E0203），按只读重借位消费
      const nonExclFieldTy: CoreType = { kind: "name", name: "void", args: [] };
      evalSiblings(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.fields.map((f) => ({ expr: f, destTy: nonExclFieldTy })));
      if (e.kind === "struct") break;
      // P-35 R4：`new heap Holder { ptr: p }` 把局部必死 BumpArena 产物存入堆对象 → E0322（W0204 已退役）
      emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), e.span, "store", r4LocalsOf(ctx, e), ctx.fn.movedOutLocalArenas);
      break;
    }
    case "branch":
      checkBranch(ctx, fs, e, dest, expectedTy);
      break;
    case "loop":
      checkLoop(ctx, fs, e);
      break;
    case "stackalloc":
      // S2.1：len / fill 只读求值，其内部 own / 调用照常检查（§2.5 求值次序 n → v）
      checkExpr(ctx, fs, e.len);
      checkExpr(ctx, fs, e.fill);
      break;
    case "arrlit":
      // S2.1b-2 N1：数组元素同字面量字段是消费位置（F6），数组元素禁放独占视图（E0203）；len / fill 只读求值
      {
        const nonExclElemTy: CoreType = e.elem ?? { kind: "name", name: "void", args: [] };
        evalSiblings(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.items.map((x) => ({ expr: x, destTy: nonExclElemTy })));
      }
      if (e.len !== null) checkExpr(ctx, fs, e.len);
      if (e.fill !== null) consumeInit(ctx, (e, d, t) => checkExpr(ctx, fs, e, d, t), e.fill, false, e.elem);
      break;
  }
  // 表达式求值出口：带用户 drop 且 Origin 非空的值活到当前语句结束，与语法形态无关。
  noteStmtHook(ctx, e);
  // D133：擦除构造点与语句级临时值登记
  noteErasure(ctx, e);
  noteTemp(ctx, e);
}
