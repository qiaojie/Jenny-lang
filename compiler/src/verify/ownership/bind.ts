// ============================================================================
// verify/ownership/bind —— Layer 6：绑定初始化（checkBind）与赋值语句（checkAssign）
// DAG 拓扑：Layer 6 → context, origin, freeze, move, call（向下求值经显式形参 evalExpr，零回边）
// ============================================================================

import { classifyArenaGetRole, type ArenaGetParent } from "../../core/arena_access.ts";
import type { CoreType } from "../../core/types.ts";
import type { BcExpr, BcStmt } from "../borrow_cfg/ir.ts";
import { exactGatedOwnerOfTypeExpr, skip } from "../skip_audit.ts";
import { autoDeref, ARENA_MUT, HANDLE_OWN, HANDLE_WEAK, containsGuard, elemType, isExclusiveViewCore, peelNullable, selectOperator, selType } from "../borrow_cfg/types.ts";
import { emitArenaTrivialBorrowForbidden, emitLocalArenaEscapeIfUnmoved, parseArenaGuardBind, stampArenaGuardOrigin } from "../arena/index.ts";
import { E0201, E0202, E0207, E0219, type DropStep, dedupGuardSrc, type EvalExpr, type OwnershipCtx, arenaEmit, bindingStorage, expandAliasOf, resolveCoreExprTy, err, errGcView, gcCrossesEdge, gcInvolves, bindingLoanSelf, bindingMatchesLoan, isViewTy, isDynTy, isMutDynTy, classify, placeType, lookup, rootPath, peelOwn, markMoved, noteDrop, reachTy, tyOf, warnGuard } from "./context.ts";
import { arenaBorrowCall, r4LocalsOf, arenaDomainOfExpr, arenaDomainLocksOfExpr, isFromArenaTrivialObj, noteFenceStore, noteAssignGuard, absorbAssign, originSet, loanSet, exprHoldsExclusiveLoan, originOf, placeRootsOrTemp, hostLockTokens, guardSources, mayCarryGuard } from "./origin.ts";
import { arenaDomainLockHit, frozenPlace, rejectSameRootValue, checkFrozen, reserveAdd, reserveConflict, guardLockHit, withCallReserve } from "./freeze.ts";
import { consumeInit, checkPlaceWritable } from "./move.ts";
import { checkArg, checkReceiver } from "./call.ts";

/** 借用绑定的类型：选择路径从宿主类型下钻（host 已在条件处求过值，不重复检查） */
function borrowTy(ctx: OwnershipCtx, st: Extract<BcStmt, { kind: "bind" }>): CoreType | null {
  if (st.ty !== null) return st.ty;
  if (st.itemTy !== undefined && st.itemTy !== null && st.sel !== null && st.sel.length > 0 && st.sel[0]?.kind === "elem") {
    const sub = selType(ctx.in.model, st.itemTy, st.sel.slice(1));
    if (sub !== null) return sub;
  }
  if (st.host === null || st.sel === null) return null;
  const hostTy = tyOf(ctx, st.host);
  if (hostTy === null) return null;
  return selType(ctx.in.model, hostTy, st.sel);
}


export function checkBind(ctx: OwnershipCtx, evalExpr: EvalExpr, st: Extract<BcStmt, { kind: "bind" }>): void {
  const frame = ctx.state.stack[ctx.state.stack.length - 1];
  if (st.borrow === "borrow" || st.borrow === "consume") {
    // 借用绑定产生点（core/02 §4.3）：host 已在 cond / 前置 own 语句处求值，
    // init 是 opaque 占位；borrow 建非拥有绑定，consume 建拥有绑定。
    const ty = borrowTy(ctx, st);
    if (ty === null && st.ty === null) { ctx.ledger.unknownSites++; skip("borrow-bind", "capability", `${st.name}@${st.span.startLine}`); }
    // 视图载荷的借用绑定经宿主溯源：形参宿主记 In，局部视图宿主并入其 Origin；
    // P-38：元组字面量解构取对应分量溯源，并同步提取 Loan 轨（不再使用 !ro / !ef）
    const subHost =
      st.host !== null &&
      st.host.kind === "struct" &&
      st.sel !== null &&
      st.sel.length === 1 &&
      st.sel[0]?.kind === "tupleIndex" &&
      st.host.fields[st.sel[0].index] !== undefined
        ? st.host.fields[st.sel[0].index]!
        : st.host;
    const origin = new Set<string>();
    const loan = new Set<string>();
    if (isViewTy(ctx, ty) && subHost !== null) {
      originOf(ctx, subHost, origin, true);
      for (const lt of loanSet(ctx, subHost)) loan.add(lt);
    }
    // 宿主锁（core/02 §4.1–§4.4）：借用绑定存活期宿主锁定。
    // for 元素（含 for (a, b) in v 的 [elem, tupleIndex]）/ 窄化（sel whole）锁全宿主；模式载荷仅 UniqueMove 锁（§4.1 表）；
    // consume 绑定消费宿主（Moved），不加锁。
    const firstSel = st.sel !== null && st.sel.length > 0 ? st.sel[0]?.kind : null;
    const seg0 = st.sel !== null && st.sel.length === 1 ? st.sel[0]?.kind : null;
    const storage = classify(ctx, ty);
    if (st.borrow === "borrow" && firstSel === "elem" && st.host !== null) {
      for (const lt of loanSet(ctx, st.host)) loan.add(lt);
      if (st.host.kind === "call" && st.host.callee.kind === "field") {
        for (const lt of loanSet(ctx, st.host.callee.target)) loan.add(lt);
      }
    }
    // P-38 规则 3 #16：从存活宿主窄化/解构出独占视图绑定（如 `if opt is some(m)` / `val (l, r) = t`）要求宿主 Alive（跳过同次解构的兄弟绑定）
    if (st.borrow === "borrow" && isExclusiveViewCore(ty) && subHost !== null && rootPath(ctx, subHost) !== null) {
      checkFrozen(ctx, subHost, st.span, "独占视图解构", st.host ?? undefined);
    }
    // P-29 / Q1=B（core/02 §4.3）：同一解构模式中已有 own 绑定将宿主整体置 Moved，非 own 的 UniqueMove 兄弟分量统一报 E0201
    if (st.borrow === "borrow" && st.hostConsumed === true && storage === "unique") {
      err(ctx, 
        E0201,
        st.span,
        `同一解构模式中已有 \`own\` 绑定将宿主整体置为已移交，非 \`own\` 的 \`UniqueMove\` 兄弟分量 \`${st.name}\` 不能再作借用绑定（请同时写 \`own ${st.name}\` 或用 \`_\` 丢弃）`,
      );
    }
    const needLock =
      st.borrow === "borrow" &&
      (firstSel === "elem" || seg0 === "whole" || storage === "unique");
    // 拥有关系同样按 §4.1 表分流：只有 UniqueMove 载荷是借用绑定（三禁忌）；
    // TrivialCopy 为按位复制、SharedValue 为 retain 出的独立值，可 own；
    // 类型未知（含 vnext 构造器）按 Q4 不报，同按独立值处理。
    if (ty === null) skip("borrow-classify", "capability", `${st.name}@${st.span.startLine}`);
    // 模式 / for 绑定的 guard 来源取自宿主（结构设计卡 §2.5 第 2 条）；标量分量不挂来源
    if (st.host === null) {
      // FC-4：这类绑定只由 bindStmt（borrow_cfg/build.ts）产出，总带宿主
      throw new Error(`内部错误：模式绑定 ${st.name} 没有宿主（${st.span.file}:${st.span.startLine}）`);
    }
    const hostSrcs = mayCarryGuard(ctx, ty) ? guardSources(ctx, st.host) : [];
    // S2.3-1a：平凡 arena 对象内联数组 `for x in b.get_mut()?.ids` 禁借用迭代（E0325，next/04 §4.2）
    if (st.borrow === "borrow" && firstSel === "elem" && isFromArenaTrivialObj(ctx, st.host)) {
      emitArenaTrivialBorrowForbidden(arenaEmit(ctx), st.span, "的内联数组做 `for` 借用迭代");
    }
    const borrowArenaLocks = arenaDomainLocksOfExpr(ctx, st.host);
    // S2.4-1（G-43 方案 A、core/02 §2.3.1 第 4 条、next/03 §8.4）：经 gc 路径的借用绑定保留 fromGc 标记
    const bindFromGc = st.borrow === "borrow" && (storage === "unique" || seg0 === "whole") && gcCrossesEdge(ctx, st.host);
    const seq = ctx.state.seqCounter++;
    if (st.iterYield !== undefined && (isViewTy(ctx, ty) || isDynTy(ctx, ty))) {
      // P-23b v1.2 §3.4（R09 §4.3 / R13 §8.1）：按目标 iter fn 的 YieldOrigin 映射来源与 gc E0215
      origin.clear();
      const iy = st.iterYield;
      const yImpl = iy.flowKey !== undefined ? ctx.ledger.impls.get(iy.flowKey) : undefined;
      const mapSourceExpr = (srcExpr: BcExpr): void => {
        if (gcInvolves(ctx, srcExpr)) {
          errGcView(ctx, st.span, "禁止经 `gc` 托管路径调用返回视图的 `iter fn`（视图不得溯源于 `gc` 托管对象，R09 §4.3 / R13 §8.1）");
        }
        originOf(ctx, srcExpr, origin, true);
      };
      if (yImpl !== undefined && yImpl.ret.size > 0) {
        for (const tok of yImpl.ret) {
          if (tok === "static") {
            origin.add("static");
          } else if (tok === "iter_local") {
            origin.add(`local:__iter_frame@${seq}`);
          } else if (tok.startsWith("in:") || tok.startsWith("place:")) {
            const rest = tok.slice(tok.indexOf(":") + 1);
            const pName = rest.split(":")[0]!.split("@")[0]!;
            if (pName === "self") {
              if (iy.recv !== null) mapSourceExpr(iy.recv);
            } else {
              const pIdx = iy.paramNames.indexOf(pName);
              const argExpr = pIdx >= 0 ? iy.args[pIdx] : undefined;
              if (argExpr !== undefined) mapSourceExpr(argExpr);
            }
          }
        }
      } else {
        // 保守回退（跨模块未加载实现体等场景）：并入接收者（借用）与全部附加实参来源
        if (!iy.consuming && iy.recv !== null) mapSourceExpr(iy.recv);
        for (const argExpr of iy.args) mapSourceExpr(argExpr);
      }
    }
    stampArenaGuardOrigin(origin, st.name, seq);
    // D361（core/02 §4.2 第 3 条、§4.7、core/03 §3.4，设计卡 FC-7）：val 解构与 guard is 绑定存活超当前语句，禁止从 Temp_stmt 借用或派生视图
    if (st.borrow === "borrow" && st.outlivesStmt === true) {
      if (storage === "unique" && placeRootsOrTemp(ctx, st.host).some((t) => t === "temp")) {
        err(ctx, 
          E0207,
          st.span,
          `借用绑定 ${st.name} 来自语句级临时对象，分号处即销毁；改用 own ${st.name} 移交所有权（如 val (own ${st.name}, ...) = ...），或先将宿主绑定到局部变量（val tmp = ...）再解构`,
        );
      } else if (isViewTy(ctx, ty) && origin.has("temp")) {
        err(ctx, 
          E0207,
          st.span,
          `绑定 ${st.name} 的视图来自语句级临时对象，分号处即销毁；先将宿主绑定到局部变量（val tmp = ...）再解构`,
        );
      }
    }
    const lockSrc = needLock ? hostLockTokens(ctx, st.host) : new Set<string>();
    frame.push({
      name: st.name,
      mutable: st.borrow === "consume",
      owned: st.borrow === "consume" || storage !== "unique",
      storage,
      state: "alive",
      mayLive: true,
      dropSrc: st.dropSrc !== undefined
        ? { ty: st.dropSrc.ty, path: st.dropSrc.sel, span: st.span }
        : { ty: reachTy(ctx, st.host), path: st.sel ?? [], span: st.span },
      ty,
      origin,
      loan,
      loanGen: 0,
      activeGens: new Set([0]),
      lockSrc,
      destructHost: st.host,
      isParam: false,
      mode: null,
      seq,
      ...(st.deferredOwn === true ? { deferredOwn: true } : {}),
      ...(bindFromGc ? { fromGc: true } : {}),
      ...(hostSrcs.length > 0 || containsGuard(ctx.in.model, ty) ? { guardSrc: dedupGuardSrc(hostSrcs) } : {}),
      ...(borrowArenaLocks.length > 0 ? { arenaDomainLocks: borrowArenaLocks } : {}),
    });
    return;
  }
  const peeled = peelOwn(ctx, st.init);
  const ty = st.ty ?? tyOf(ctx, st.consuming || peeled.owned ? peeled.expr : st.init);
  // 初值的 guard 来源在消费初值之前取（`own g` 把 g 标成已移交，但它的来源还要传给新绑定，结构设计卡 §2.5 第 1 条）
  const initSrcs = guardSources(ctx, st.init);
  const initArenaDom = arenaDomainOfExpr(ctx, peeled.expr);
  // P-35 Q12 + S2.3-2 R3 方案 (a)：统一经 `core/arena_access.ts` `classifyArenaGetRole` 判定绑定角色；
  // 失败关闭：若 `st.srcStmt` 或 `peeled.expr.src` 缺失但命中 arena `get()`，保留旧挂锁判定并经 `skip()` 记账；
  // 台账 D261（core/02 §2.3.1 第 4 条、37 号设计卡条款十二）：`var r = p.get()?` 经 `classifyArenaGetRole` 判为复制位 `copy_slot`，不持域读锁。
  let allowSingleObjGetLock = false;
  if (st.srcStmt !== undefined && peeled.expr.src !== undefined) {
    const parent: ArenaGetParent =
      st.srcStmt.kind === "ValStmt"
        ? { kind: "ValStmt", stmt: st.srcStmt }
        : { kind: "VarStmt", stmt: st.srcStmt };
    const cls = classifyArenaGetRole(parent, st.srcStmt.value, (x) => resolveCoreExprTy(ctx, x), expandAliasOf(ctx));
    if (cls !== null) {
      allowSingleObjGetLock =
        cls.role === "local_bind_read" ||
        cls.role === "local_bind_mut" ||
        cls.role === "view_borrow";
    } else {
      // 如 `val r = p.get()?` 经多层 unwrap/deref 等复合路径，交由 arenaDomainLockOfExpr 按既定路径下钻
      allowSingleObjGetLock = true;
    }
  } else {
    if (arenaBorrowCall(ctx, peeled.expr) !== null) {
      skip("arena-bind-no-src", "capability", `${st.name}@${st.span.file}:${st.span.startLine}`);
    }
    allowSingleObjGetLock = true;
  }
  const initArenaLocks = arenaDomainLocksOfExpr(ctx, peeled.expr, allowSingleObjGetLock);
  const initAb = arenaBorrowCall(ctx, peeled.expr);
  const initArenaMutObj = initAb !== null && initAb.method === "get_mut" && initAb.recvTy.name === ARENA_MUT;
  if (ty !== null && ty.kind === "unknown") {
    // 声明注解解析为 unknown（gc / shared / raw 等未放开存储域）按未知类型口径免归类，
    // 只查初始化式内部（Q4 未知不报；登记 unknownSites）
    ctx.ledger.unknownSites++;
    const owner = exactGatedOwnerOfTypeExpr(st.srcStmt?.typeAnn) ?? "S2.4–S4.1";
    skip("bind-ann", "gated", `${st.name}@${st.span.startLine} [${owner}：存储域构造器注解，随对应切片放开补类型]`);
    evalExpr(st.init);
  } else {
    consumeInit(ctx, evalExpr, st.init, st.consuming, ty);
  }
  if (ty === null && st.ty === null) { ctx.ledger.unknownSites++; skip("bind-type", "capability", `${st.name}@${st.span.startLine}`); }
  const origin = new Set<string>();
  const loan = new Set<string>();
  const seq = ctx.state.seqCounter++;
  const holdsExclLoan = exprHoldsExclusiveLoan(ctx, st.init);
  if (isViewTy(ctx, ty)) {
    const { org, via } = originSet(ctx, st.init, false);
    for (const t of org) origin.add(t);
    for (const lt of loanSet(ctx, st.init)) loan.add(lt);
    stampArenaGuardOrigin(origin, st.name, seq);
    // 语句级临时值不得越过本语句进入绑定（core/03 §3.4）
    if (origin.has("temp")) {
      const note = via.has("temp") ? "；此处使用签名契约" : "";
      err(ctx, E0207, st.span, `绑定 ${st.name} 的视图来自语句级临时对象，分号处即销毁；先把宿主绑定到局部再取视图${note}`);
    }
  }
  frame.push({
    name: st.name,
    mutable: st.mutable || isMutDynTy(ctx, ty),
    owned: true,
    storage: classify(ctx, ty),
    state: "alive",
    mayLive: true,
    dropSrc: { ty: st.dropSrc?.ty ?? st.srcStmt?.typeAnn ?? reachTy(ctx, st.init), path: st.dropSrc?.sel ?? [], span: st.span },
    ty,
    origin,
    loan,
    loanGen: 0,
    activeGens: new Set([0]),
    lockSrc: new Set(),
    ...(holdsExclLoan ? { holdsExclusiveLoan: true } : {}),
    isParam: false,
    mode: null,
    seq,
    ...(initSrcs.length > 0 || containsGuard(ctx.in.model, ty) ? { guardSrc: dedupGuardSrc(initSrcs) } : {}),
    ...(initArenaDom !== null ? { arenaDomainSrc: initArenaDom } : {}),
    ...(initArenaLocks.length > 0 ? { arenaDomainLocks: initArenaLocks } : {}),
    ...(initArenaMutObj ? { arenaMutObj: true } : {}),
  });
}


export function checkAssign(ctx: OwnershipCtx, evalExpr: EvalExpr, st: Extract<BcStmt, { kind: "assign" }>): void {
  const b = lookup(ctx, st.base);
  // 位置调用前缀（core/02 §3.5，`h.get_mut()?.f = v`）：写入落在 guard 临时根覆盖的位置上，不写接收者所在的绑定；
  // 接收者是 `get_mut()` 的默认只读接收者形式（next/05 §2.3：只读宿主不传递到句柄对象），所以不要求绑定可变。
  // 右值照常求值并按赋值消费（`own x` / 移交），调用之后路径上的下标求值；后置路径经唯一入口校验视图字段（FC-6）
  if (st.placeCall !== undefined) {
    withCallReserve(ctx, () => {
      checkReceiver(ctx, evalExpr, st.placeCall!.recv, null);
      for (const ix of st.indexes) evalExpr(ix);
      consumeInit(ctx, evalExpr, st.value, false, null);
    });
    // D133 计入点 3：guard 覆盖位置里的旧值被覆写析构（类型 = 接收者穿过句柄壳 + 调用之后的路径）
    // 写入值的类型平凡时旧值也平凡（同一位置类型），不记；接收者无类型注记（形参 / 局部标识符）时取其绑定的析构来源，再不行退到右值类型
    if ((st.op === undefined || st.op === "=") && classify(ctx, tyOf(ctx, st.value)) !== "trivial") {
      const after: DropStep[] = st.placeCall.afterPath.map((s): DropStep => (s.kind === "field" ? { kind: "variantField", variant: "", field: s.name } : { kind: "elem" }));
      const recv = st.placeCall.recv;
      const recvTy = reachTy(ctx, recv);
      const rb = recvTy === null && recv.kind === "ident" ? lookup(ctx, recv.name) : null;
      if (recvTy !== null) noteDrop(ctx, 3, "overwrite", st.span, recvTy, [{ kind: "deref" }, ...after]);
      else if (rb != null && rb.dropSrc.ty !== null) noteDrop(ctx, 3, "overwrite", st.span, rb.dropSrc.ty, [...rb.dropSrc.path, { kind: "deref" }, ...after]);
      else noteDrop(ctx, 3, "overwrite", st.span, reachTy(ctx, st.value), []);
    }
    noteFenceStore(ctx, st, b);
    // P-35 R4：经句柄 `h.get_mut()?.f = p` 存入当前函数局部必死 BumpArena 产物 → E0322（W0204 已退役）
    const pcRecvTy = tyOf(ctx, st.placeCall.recv);
    const pcPeeled = pcRecvTy !== null ? peelNullable(pcRecvTy) : null;
    if (
      pcPeeled !== null &&
      pcPeeled.kind === "name" &&
      (pcPeeled.name === HANDLE_OWN || pcPeeled.name === HANDLE_WEAK)
    ) {
      emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), st.span, "store", r4LocalsOf(ctx, st.value), ctx.fn.movedOutLocalArenas);
    }
    checkPlaceWritable(ctx, { kind: "placeCall", placeCall: st.placeCall }, st.span);
    return;
  }
  // c[i] = v 且容器实现了 @operator("[]=")：按 (mut self, idx, val) 方法调用检查
  if ((st.op === undefined || st.op === "=") && st.indexed && b !== null && st.indexes.length > 0) {
    const containerTy = st.fields.length > 0 ? placeType(ctx, b, st.fields) : b.ty;
    const cBase = containerTy !== null ? autoDeref(containerTy) : null;
    const sig = cBase !== null ? selectOperator(ctx.in.model, cBase, "[]=", 3)?.ms.sig : undefined;
    if (sig !== undefined && sig.params.length === 3) {
      let lvExpr: BcExpr =
        st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
      for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
      for (const ix of st.indexes.slice(0, -1)) evalExpr(ix);
      const idxExpr = st.indexes[st.indexes.length - 1]!;
      withCallReserve(ctx, () => {
        checkReceiver(ctx, evalExpr, lvExpr, "mut");
        checkArg(ctx, evalExpr, { mode: null, expr: idxExpr, span: idxExpr.span }, sig.params[1]!);
        checkArg(ctx, evalExpr, { mode: null, expr: st.value, span: st.value.span }, sig.params[2]!);
      });
      noteFenceStore(ctx, st, b);
      noteAssignGuard(ctx, b, st);
      return;
    }
  }
  for (const ix of st.indexes) evalExpr(ix);
  const before = b?.state;
  const n0 = ctx.ledger.diagnostics.length;
  const destTy0 =
    b === null ? null
    : st.fields.length > 0 ? placeType(ctx, b, st.fields)
    : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
    : b.ty;
  // P-28：写穿 `*`——目标位置是壳里的内层 T（`*p = v`；`*p.next = v` 是字段 `next` 这个盒里的内层）
  const destTy = st.deref === true && destTy0 !== null ? autoDeref(destTy0) : destTy0;
  if (st.op !== undefined && st.op !== "=") {
    if (b !== null && b.state === "moved") {
      err(ctx, E0201, st.span, `绑定 ${st.base} 已移交，不能参与复合赋值 ${st.op}`);
      return;
    }
    const dBase = destTy !== null ? autoDeref(destTy) : null;
    const sig =
      dBase !== null ? selectOperator(ctx.in.model, dBase, st.op.slice(0, -1), 2)?.ms.sig : undefined;
    if (sig !== undefined && sig.params.length === 2) {
      let lvExpr: BcExpr =
        st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
      for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
      withCallReserve(ctx, () => {
        reserveAdd(ctx, lvExpr, "read");
        checkArg(ctx, evalExpr, { mode: null, expr: st.value, span: st.value.span }, sig.params[1]!);
      });
    } else {
      consumeInit(ctx, evalExpr, st.value, false, destTy);
    }
  } else {
    consumeInit(ctx, evalExpr, st.value, false, destTy);
  }
  // P-38 规则 3 #4 / #5：独占视图整绑定重赋（常规重赋与借链后代回写转移）
  const isWholeReassign =
    st.fields.length === 0 && !st.indexed && st.deref !== true && (st.op === undefined || st.op === "=");
  const isExclReassign = b !== null && isWholeReassign && isExclusiveViewCore(b.ty);
  const rhsLoan = isExclReassign || (b !== null && isViewTy(ctx, destTy)) ? loanSet(ctx, st.value) : new Set<string>();
  const isDescendantWriteBack =
    isExclReassign && b !== null && [...rhsLoan].some((lt) => bindingMatchesLoan(ctx, b, lt));
  noteFenceStore(ctx, st, b);
  if (b !== null && !isDescendantWriteBack && rejectSameRootValue(ctx, b, st.value, st.span)) return;
  if (b === null) return;
  // E0219：drop 钩子里禁整体覆写 self（字段级写放开，core/02 §3.4 第 5 条）
  if (ctx.fn.inDrop && st.base === "self" && st.fields.length === 0 && !st.indexed && st.deref !== true) {
    err(ctx, E0219, st.span, "drop 钩子里不能整体覆写 self");
    return;
  }
  // 位置可写性唯一入口（core/02 §3.5、next/05 §4.1、P-38）：统一查根绑定可变性、只读 guard 与只读切片 `[]T`
  if (!checkPlaceWritable(ctx, { kind: "assign", stmt: st }, st.span)) return;
  if (ctx.state.callReserve !== null) {
    let lvExpr: BcExpr =
      st.base === "self" ? { kind: "self", span: st.span } : { kind: "ident", name: st.base, span: st.span };
    for (const f of st.fields) lvExpr = { kind: "field", target: lvExpr, name: f, optional: false, span: st.span };
    if (reserveConflict(ctx, lvExpr, "mut", st.span)) return;
  }
  // C3.3 + P-38 规则 3 #4/#5：独占视图整绑定重赋（`cur = new_m` 或后代回写 `cur = t`）豁免目标自身冻结（借链代际随后递增）；
  // 但若目标绑定本身持有 arena 守卫且仍有派生视图存活（D304 / E0202-N106），覆写将提前释放 KR，须报 E0202
  const hasArenaGuardDerived =
    isExclReassign &&
    ctx.state.stack.some((frame) =>
      frame.some(
        (cand) =>
          cand !== b &&
          cand.state === "alive" &&
          [...cand.origin].some((t) => {
            const ab = parseArenaGuardBind(t);
            return ab !== null && ab.name === b.name && ab.seq === b.seq;
          }),
      ),
    );
  if ((!isExclReassign || hasArenaGuardDerived) && frozenPlace(ctx, st.base, st.fields, st.span, "赋值", st.indexed)) return;
  // 主柄位置锁（next/05 §3.5 第 3 条）：覆写被 guard 锁着的路径或它的持有前缀
  {
    const lockedBy = guardLockHit(ctx, b, st.fields, false, st.indexed);
    if (lockedBy !== null) {
      err(ctx, E0202, st.span, `位置 ${st.base}${st.fields.length > 0 ? "." + st.fields.join(".") : ""} 被存活的 guard ${lockedBy} 锁定（主柄位置锁 / rcheck 围栏锁），guard 存活期间禁覆写（next/05 §3.5、§4.2）`);
      return;
    }
  }
  // S2.3-1a：同一函数内派生借用存活期间重绑定 / 覆写 `BumpArena` 或其任意持有前缀（如 `h.a = …`、`h = …`）→ E0202（next/04 §4.2）
  {
    const arenaLock = arenaDomainLockHit(ctx, b, st.fields);
    if (arenaLock !== null) {
      err(ctx, E0202, st.span, `位置 ${st.base}${st.fields.length > 0 ? "." + st.fields.join(".") : ""} 仍有存活的 arena 派生借用 ${arenaLock}，派生借用存活期间禁重绑定或覆写所属 BumpArena（next/04 §4.2）`);
      return;
    }
  }
  // P-35 R4：局部必死 BumpArena 产物存入比当前函数长寿的位置（mut 形参 / 堆对象字段） → E0322（W0204 已退役）
  if (destTy?.kind !== "unknown") {
    const destIsHeap = st.deref === true || (b.ty !== null && peelNullable(b.ty).kind === "star");
    if (b.isParam || destIsHeap) {
      emitLocalArenaEscapeIfUnmoved(arenaEmit(ctx), st.span, "store", r4LocalsOf(ctx, st.value), ctx.fn.movedOutLocalArenas);
    }
  }
  // guard 槽与主柄的声明次序（next/05 §3.5 第 4 条）/ 存入更长寿的位置（§5.2）：值里的 guard 取自比目标槽声明得更晚的主柄，
  // 或来源是别的 guard 绑定、目标槽比它声明得更早，目标比 guard 长寿
  if (containsGuard(ctx.in.model, tyOf(ctx, st.value))) {
    const srcs = guardSources(ctx, st.value);
    const outlived = srcs.find((src) => src.kind === "owner" && src.seq > b.seq);
    if (outlived !== undefined) {
      err(ctx, E0202, st.span, `位置 ${st.base} 声明在主柄 ${outlived.name} 之前，比主柄长寿，不能把取自该主柄的 guard 存进它（next/05 §3.5 第 4 条）`);
      return;
    }
    if (!srcs.some((src) => src.kind === "fence")) {
      const valueBinding = (() => {
        let cur: BcExpr = st.value;
        while (cur.kind === "own") cur = cur.inner;
        return cur.kind === "ident" ? lookup(ctx, cur.name) : null;
      })();
      const longer = valueBinding !== null ? b.seq < valueBinding.seq : b.isParam;
      if (longer) warnGuard(ctx, st.span, `guard 被存入比它更长寿的位置 ${st.base}：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
    }
  }
  if (st.fields.length === 0 && !st.indexed && st.deref !== true) {
    // 覆写三步：右值已经求过。仍 Alive 的旧值在此静默析构，然后标回 Alive。
    // 右值用 own 消费了左值时，状态已是 Moved，不再析构旧值，直接标回 Alive。
    // 进入前已 Moved、右值又撞上它并新报了错的，不复活。
    if (before === "moved" && b.state === "moved" && ctx.ledger.diagnostics.length > n0) return;
    // D133 计入点 3：旧值可能仍持有（含一边移走的 MaybeMoved、mut 形参里调用方的值）就在覆写处析构
    if ((st.op === undefined || st.op === "=") && b.mayLive && (b.owned || b.mode === "mut") && bindingStorage(ctx, b) !== "trivial") {
      noteDrop(ctx, 3, "overwrite", st.span, b.dropSrc.ty, b.dropSrc.path);
    }
    b.state = "alive";
    b.mayLive = true;
    // P-35 R4：局部 var 绑定重赋值同步传播 R4 局部来源与 Arena 域锁
    const newDom = arenaDomainOfExpr(ctx, peelOwn(ctx, st.value).expr);
    if (newDom !== null) b.arenaDomainSrc = newDom;
    else delete b.arenaDomainSrc;
    const newLocks = arenaDomainLocksOfExpr(ctx, peelOwn(ctx, st.value).expr, false);
    if (newLocks.length > 0) b.arenaDomainLocks = newLocks;
    else delete b.arenaDomainLocks;
    // P-38 规则 3 #5：借链后代回写转移（`cur = t`），将具名后代绑定 `t` 置为 Moved，并剥离旧 `loan:cur@seq#old`
    if (isDescendantWriteBack) {
      let rhsCore: BcExpr = st.value;
      while (rhsCore.kind === "unwrap" || rhsCore.kind === "own") rhsCore = rhsCore.inner;
      if (rhsCore.kind === "ident" || rhsCore.kind === "self") {
        const tb = lookup(ctx, rhsCore.kind === "self" ? "self" : rhsCore.name);
        if (tb !== null && tb !== b) {
          markMoved(ctx, tb);
        }
      }
    }
    if (isExclReassign) {
      const oldSelfLoans = new Set(bindingLoanSelf(ctx, b));
      b.loanGen++;
      b.activeGens = new Set([b.loanGen]);
      const nextLoan = new Set<string>();
      for (const lt of rhsLoan) {
        if (!oldSelfLoans.has(lt)) nextLoan.add(lt);
      }
      b.loan = nextLoan;
    } else if (isViewTy(ctx, b.ty)) {
      b.loan = new Set(rhsLoan);
      if (exprHoldsExclusiveLoan(ctx, st.value)) b.holdsExclusiveLoan = true;
      else delete b.holdsExclusiveLoan;
    }
    absorbAssign(ctx, b, st, isExclReassign && !b.isParam);
    noteAssignGuard(ctx, b, st);
    return;
  }
  if (b.state === "moved") {
    err(ctx, E0201, st.span, `绑定 ${st.base} 已移交，不能再写它的字段`);
    return;
  }
  // D133 计入点 3：字段 / 元素 / 写穿壳的旧值在覆写处析构（基绑定类型 + 写入路径；基绑定是否拥有不影响，写穿的是壳里或调用方的值）
  if ((st.op === undefined || st.op === "=") && destTy !== null && classify(ctx, destTy) !== "trivial") {
    const steps: DropStep[] = st.path.map((s): DropStep => (s.kind === "field" ? { kind: "variantField", variant: "", field: s.name } : { kind: "elem" }));
    noteDrop(ctx, 3, "overwrite", st.span, b.dropSrc.ty, [...b.dropSrc.path, ...steps, ...(st.deref === true ? [{ kind: "deref" as const }] : [])]);
  }
  const fieldLocks = arenaDomainLocksOfExpr(ctx, peelOwn(ctx, st.value).expr, false);
  if (fieldLocks.length > 0) {
    b.arenaDomainLocks = [...(b.arenaDomainLocks ?? []), ...fieldLocks];
  }
  absorbAssign(ctx, b, st);
  noteAssignGuard(ctx, b, st);
}
