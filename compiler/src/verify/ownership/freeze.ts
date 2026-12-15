// ============================================================================
// verify/ownership/freeze —— Layer 3：视图冻结锁（E0202）、独占切片锁、语句析构锁与调用预约冲突
// DAG 拓扑：Layer 3 → context, origin
// 唯一读写 ctx.state.callReserve 的模块（通过 withCallReserve 对外提供作用域封装）。
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import type { CoreType } from "../../core/types.ts";
import { coreTypeToDropQuery, hasStructuralUserDrop } from "../../sema/drop_eff.ts";
import { type BcExpr, type BcStmt, armTailExpr } from "../borrow_cfg/ir.ts";
import { isStrongGcCore } from "../gc/gc_ownership.ts";
import { isExclusiveViewCore, peelNullable } from "../borrow_cfg/types.ts";
import { parseArenaGuardBind } from "../arena/index.ts";
import { E0106, E0201, E0202, type ReserveEntry, type Binding, type OwnershipCtx, err, bindingLoanSelf, isExclusiveBinding, bindingMatchesLoan, isViewTy, toDyn, fieldType, placeType, lookup, rootPath, tyOf, tokInfo, pureViewTy, lookupTokenBinding } from "./context.ts";
import { originSet, loanSet, originIsViewHandoff } from "./origin.ts";

/** 调用/赋值实参预约作用域的唯一入出口（封装 ctx.state.callReserve 成对保存与恢复，收窄写面至 freeze.ts 单模块） */
export function withCallReserve<T>(ctx: OwnershipCtx, fn: () => T): T {
  const saved = ctx.state.callReserve;
  ctx.state.callReserve = { entries: [], parent: saved };
  const res = fn();
  ctx.state.callReserve = saved;
  return res;
}



/** S2.3-1a：查找栈上是否仍有存活的派生借用锁定该 `BumpArena` 路径（`fields` 是锁路径的前缀含相等即命中，覆盖 `h.a = …`、`h = …`、`drop h`、`own h`） */
export function arenaDomainLockHit(ctx: OwnershipCtx, b: Binding, fields: readonly string[]): string | null {
  for (const frame of ctx.state.stack) {
    for (const cand of frame) {
      if (cand.state !== "alive" || cand.arenaDomainLocks === undefined) continue;
      for (const lock of cand.arenaDomainLocks) {
        if (lock.name !== b.name || lock.seq !== b.seq) continue;
        if (fields.every((f, i) => lock.fields[i] === f)) return cand.name;
      }
    }
  }
  return null;
}


/**
 * 冻结命中（P-38 规则 0 唯一入口）：对绑定 b 的 path 处写 / mut / 独占重借 / own，
 * 若任一存活绑定的 origin / lockSrc 存储命中，或其 loan 含 `loan:<b.name>@<b.seq>#<activeGen>`，返回该冻结绑定名。
 */
export function frozenHit(ctx: OwnershipCtx, b: Binding, path: readonly string[], indexed = false, ignoreHost?: BcExpr): string | null {
  const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
  for (const frame of ctx.state.stack) {
    for (const cand of frame) {
      if (ignoreHost !== undefined && cand.destructHost === ignoreHost) continue;
      // 借链轨（Loan）命中：仅其他存活绑定持 `loan:b@seq#activeGen` 冻结 b（规则 3 #5 转移置 Moved 后立即解锁）
      if (cand !== b && cand.state === "alive") {
        for (const lt of cand.loan) {
          if (bindingMatchesLoan(ctx, b, lt)) return cand.name;
        }
      }
      for (const set of [cand.origin, cand.lockSrc]) {
        for (const t of set) {
          // 设计卡 D304：单对象 arena 守卫宿主（非独占切片）在非下标覆写/销毁时冻结；
          // P-38 Q13=A：一等 `mut []T` arena 切片的绑定锁全部走 Loan 轨，不经 `arena_tok` 互锁
          const ab = parseArenaGuardBind(t);
          if (ab !== null) {
            if (cand !== b && cand.state === "alive" && !indexed && !isExclusiveViewCore(b.ty) && ab.name === b.name && ab.seq === b.seq) return cand.name;
            continue;
          }
          const inf = tokInfo(ctx, t);
          if (inf === null) continue;
          if (inf.kind !== "local" && inf.kind !== "place") continue;
          if (inf.name !== b.name) continue;
          if ((inf.kind === "local" || inf.seq >= 0) && inf.seq !== b.seq) continue;
          const fp = inf.path;
          const wp = path;
          if (pre(fp, wp) || pre(wp, fp)) {
            // S2.4-1 Q1：可空窄化锁定的是 `opt` 槽本身（防 `opt = null` 推翻窄化），经 `gc? T` 穿过共享边写对象字段/下标不改写窄化槽，允许穿透
            if (cand.name.startsWith("__narrow_") && pre(fp, wp) && (wp.length > fp.length || indexed)) {
              const narrowTy = fp.length === 0 ? b.ty : placeType(ctx, b, fp);
              if (narrowTy !== null && isStrongGcCore(peelNullable(narrowTy))) continue;
            }
            return cand.name;
          }
        }
      }
    }
  }
  return null;
}


/** 对位置路径的冻结断言：命中即在 span 处报 E0202 */
export function frozenPlace(ctx: OwnershipCtx, 
  name: string,
  fields: readonly string[],
  span: SourceSpan,
  what: string,
  indexed = false,
  ignoreHost?: BcExpr,
): boolean {
  const b = lookup(ctx, name);
  if (b === null) return false;
  const hit = frozenHit(ctx, b, fields, indexed, ignoreHost);
  if (hit !== null) {
    err(ctx, 
      E0202,
      span,
      `位置 ${name}${fields.length > 0 ? "." + fields.join(".") : ""} 被绑定 ${hit} 冻结，冻结期禁 ${what}（如需提前解锁请改为行内临时值传参或将涉及 ${hit} 的逻辑抽成小函数）`,
    );
    return true;
  }
  if (stmtHookBlocks(ctx, b)) {
    err(ctx, E0202, span, `位置 ${name} 被本语句仍存活的带 drop 钩子的临时值借用，语句结束前禁 ${what}`);
    return true;
  }
  return false;
}


/**
 * 变异点 (a)：带用户 drop 且 Origin 非空的临时值活到当前语句结束。
 * 这期间移走、mut 借出或覆写它的源报 E0202。清空函数体则这条规则放行。
 */
export function noteStmtHook(ctx: OwnershipCtx, e: BcExpr): void {
  const ty = tyOf(ctx, e);
  if (!containsUserDrop(ctx, ty)) return;
  for (const t of originSet(ctx, e, true).org) {
    const inf = tokInfo(ctx, t);
    if (inf === null) continue;
    const b = lookupTokenBinding(ctx, inf);
    if (b !== null && inf.path.length === 0 && !nonViewBorrowOf(ctx, e, b.name)) continue;
    if (b !== null && inf.path.length > 0 && originIsViewHandoff(ctx, t, b)) continue;
    if (inf.kind === "local") ctx.state.stmtHooks.push({ name: inf.name, seq: inf.seq, param: false });
    else if (inf.kind === "place" || inf.kind === "in") ctx.state.stmtHooks.push({ name: inf.name, seq: inf.seq, param: true });
  }
}


/**
 * 表达式是否经过非视图路径读到 name。
 * 视图字段、视图绑定本身是转手，不算。
 */
function nonViewBorrowOf(ctx: OwnershipCtx, e: BcExpr, name: string, viaNonView = false): boolean {
  switch (e.kind) {
    case "ident":
    case "self": {
      const n = e.kind === "self" ? "self" : e.name;
      if (n !== name) return false;
      if (!viaNonView) {
        const b = lookup(ctx, n);
        // 只有切片 / str / dyn 本身是转手。宿主带视图字段时 isView 为真，整值仍是在借这个绑定。
        if (b !== null && pureViewTy(ctx, b.ty)) return false;
      }
      return true;
    }
    case "field": {
      const hostTy = tyOf(ctx, e.target);
      if (pureViewTy(ctx, hostTy)) return false;
      const ft = hostTy !== null ? fieldType(ctx, hostTy, e.name) : null;
      if (ft !== null && pureViewTy(ctx, ft)) return false;
      return nonViewBorrowOf(ctx, e.target, name, true);
    }
    case "own":
    case "unwrap":
    case "deref":
      return nonViewBorrowOf(ctx, e.inner, name, viaNonView);
    case "index":
      if (pureViewTy(ctx, tyOf(ctx, e.target))) return nonViewBorrowOf(ctx, e.index, name, false);
      return nonViewBorrowOf(ctx, e.target, name, viaNonView) || nonViewBorrowOf(ctx, e.index, name, viaNonView);
    case "call": {
      const ret = tyOf(ctx, e);
      const retView = ret !== null && (isViewTy(ctx, ret) || pureViewTy(ctx, ret));
      if (e.callee.kind === "field") {
        const recv = e.callee.target;
        if (retView && recv.kind === "field") {
          const hostTy = tyOf(ctx, recv.target);
          const ft = hostTy !== null ? fieldType(ctx, hostTy, recv.name) : null;
          if (ft !== null && isViewTy(ctx, ft)) return false;
        }
        if (retView && pureViewTy(ctx, tyOf(ctx, recv))) return false;
        if (retView && nonViewBorrowOf(ctx, recv, name, viaNonView)) return true;
        if (!retView && nonViewBorrowOf(ctx, e.callee, name, viaNonView)) return true;
      } else if (nonViewBorrowOf(ctx, e.callee, name, viaNonView)) return true;
      return e.args.some((a) => nonViewBorrowOf(ctx, a.expr, name, viaNonView));
    }
    case "struct":
    case "alloc":
      return e.fields.some((f) => nonViewBorrowOf(ctx, f, name, viaNonView));
    case "seq":
      return e.exprs.some((x) => nonViewBorrowOf(ctx, x, name, viaNonView));
    case "arrlit":
      return e.items.some((x) => nonViewBorrowOf(ctx, x, name, viaNonView))
        || (e.fill !== null && nonViewBorrowOf(ctx, e.fill, name, viaNonView));
    case "branch": {
      if (nonViewBorrowOf(ctx, e.cond, name, viaNonView)) return true;
      const walkSt = (st: BcStmt): boolean => {
        switch (st.kind) {
          case "expr":
            return nonViewBorrowOf(ctx, st.expr, name, viaNonView);
          case "return":
            return st.value !== null && nonViewBorrowOf(ctx, st.value, name, viaNonView);
          case "block":
            return st.stmts.some(walkSt);
          case "assign":
            return nonViewBorrowOf(ctx, st.value, name, viaNonView);
          default:
            return true;
        }
      };
      return e.arms.some((arm) => arm.some(walkSt));
    }
    case "literal":
    case "interp":
    case "opaque":
      return false;
    default:
      // 没有单独建模的表达式种类算借用。字面量和不透明路径没有名字，上面单独返回假；
      // 若把它们放进这里，下标里的字面量会让 `s[1..]` 被当成借到了根。
      return true;
  }
}


export function stmtHookBlocks(ctx: OwnershipCtx, b: Binding): boolean {
  return ctx.state.stmtHooks.some((h) => h.name === b.name && h.param === b.isParam && (h.seq < 0 || h.seq === b.seq));
}


function tokenHitsBinding(ctx: OwnershipCtx, t: string, b: Binding): boolean {
  const inf = tokInfo(ctx, t);
  if (inf === null) return false;
  if (inf.kind === "local") return !b.isParam && inf.name === b.name && inf.seq === b.seq;
  if (inf.kind === "place" || inf.kind === "in") return b.isParam && inf.name === b.name && (inf.seq < 0 || inf.seq === b.seq);
  return false;
}


/** 类型能证明不含视图才算。算不出、泛型实参没补齐，都不算证明。 */
function provenNonViewTy(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null || ty.kind === "unknown") return false;
  if (openGeneric(ctx, ty)) return false;
  return !isViewTy(ctx, ty);
}


function openGeneric(ctx: OwnershipCtx, ty: CoreType): boolean {
  switch (ty.kind) {
    case "name": {
      const st = ctx.in.model.structs.get(ty.name);
      if (st !== undefined && ty.args.length < st.typeParams.length) return true;
      const en = ctx.in.model.enums.get(ty.name);
      if (en !== undefined && ty.args.length < en.typeParams.length) return true;
      return ty.args.some((a) => openGeneric(ctx, a));
    }
    case "nullable":
    case "star":
      return openGeneric(ctx, ty.inner);
    case "slice":
    case "array":
      return openGeneric(ctx, ty.elem);
    case "tuple":
      return ty.items.some((a) => openGeneric(ctx, a));
    case "closure":
      return ty.params.some((a) => openGeneric(ctx, a)) || (ty.ret !== null && openGeneric(ctx, ty.ret));
    default:
      return false;
  }
}


export function provenNonViewExpr(ctx: OwnershipCtx, e: BcExpr): boolean {
  let cur = e;
  if (toDyn(ctx, cur) !== null) return false;
  while (cur.kind === "own" || cur.kind === "unwrap" || cur.kind === "deref") {
    cur = cur.inner;
    if (toDyn(ctx, cur) !== null) return false;
  }
  return provenNonViewTy(ctx, tyOf(ctx, cur));
}


/**
 * 变异点 (b)：写入位置的根与值的 Origin 根相同就拒绝（E0202）。
 * 只有类型能证明不含视图才放行。清空函数体则同根写入放行。
 */
export function rejectSameRootValue(ctx: OwnershipCtx, dest: Binding, value: BcExpr, span: SourceSpan): boolean {
  if (provenNonViewExpr(ctx, value)) return false;
  for (const t of originSet(ctx, value, true).org) {
    const ab = parseArenaGuardBind(t);
    if (ab !== null && ab.name === dest.name && ab.seq === dest.seq) {
      err(ctx, E0202, span, `不能把根 \`${dest.name}\` 的视图写回同一绑定（core/02 §3.4 第 9 条）`);
      return true;
    }
    if (!tokenHitsBinding(ctx, t, dest)) continue;
    const inf = tokInfo(ctx, t);
    if (inf !== null && inf.path.length > 0 && originIsViewHandoff(ctx, t, dest)) continue;
    if (inf !== null && inf.path.length === 0 && !nonViewBorrowOf(ctx, value, dest.name)) continue;
    err(ctx, E0202, span, `不能把根 \`${dest.name}\` 的视图写回同一绑定（core/02 §3.4 第 9 条）`);
    return true;
  }
  return false;
}


/** 类型结构里是否含用户 drop（委托 sema/drop_eff.ts 单一入口的 structuralUserDrop 投影，关闭 D343 并保持 E0202 触发集不变）。 */
function containsUserDrop(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null) return false;
  return hasStructuralUserDrop(coreTypeToDropQuery(ty), ctx.in.dropEffEnv);
}


export function checkFrozen(ctx: OwnershipCtx, e: BcExpr, span: SourceSpan, what: string, ignoreHost?: BcExpr): boolean {
  const path = rootPath(ctx, e);
  if (path === null) return false;
  if (frozenPlace(ctx, path.name, path.fields, span, what, path.indexed, ignoreHost)) return true;
  // 围栏 guard 存活期内对清单根对象的 `mut` 出借（含 `mut self` 方法，如 `v.clear()`、`v.push(…)`）：E0202
  const b = lookup(ctx, path.name);
  const lockedBy = b === null ? null : guardLockHit(ctx, b, path.fields, true);
  if (lockedBy !== null) {
    err(ctx, E0202, span, `位置 ${path.name}${path.fields.length > 0 ? "." + path.fields.join(".") : ""} 被 \`rcheck\` 围栏 guard ${lockedBy} 锁定，guard 存活期间禁 ${what}（next/05 §4.2、§6 A-12）`);
    return true;
  }
  return false;
}


/**
 * MutBorrowed 命中（P-38 规则 0 唯一入口）：
 * 存活的独占视图绑定（`mut []T` / `mut dyn` 及含独占借链捕获的闭包）对以下目标施加独占锁（借用期禁只读访问）：
 * ① 存储宿主命中：`cand.origin` 含 `local`/`place` 指向 `b`（排除 `arena_tok`）且路径互为前缀；
 * ② 借链命中：`cand.loan` 含 `loan:<b.name>@<b.seq>#<activeGen>`。
 */
function exclusiveHit(ctx: OwnershipCtx, b: Binding, path: readonly string[], ignoreHost?: BcExpr): string | null {
  const pre = (a: readonly string[], c: readonly string[]) => a.every((x, i) => c[i] === x);
  for (const frame of ctx.state.stack) {
    for (const cand of frame) {
      if (cand === b || cand.state !== "alive") continue;
      if (ignoreHost !== undefined && cand.destructHost === ignoreHost) continue;
      if (!isExclusiveBinding(ctx, cand)) continue;
      for (const lt of cand.loan) {
        if (bindingMatchesLoan(ctx, b, lt)) return cand.name;
      }
      for (const t of cand.origin) {
        const inf = tokInfo(ctx, t);
        if (inf === null || (inf.kind !== "local" && inf.kind !== "place")) continue;
        if (inf.name !== b.name) continue;
        if ((inf.kind === "local" || inf.seq >= 0) && inf.seq !== b.seq) continue;
        const fp = inf.path;
        const wp = path;
        if (pre(fp, wp) || pre(wp, fp)) return cand.name;
      }
    }
  }
  return null;
}


/** 只读访问命中 MutBorrowed → E0106（P-38 Q14=A 区分只读切片不可写与独占视图借用期禁读） */
export function exclusivePlace(ctx: OwnershipCtx, e: BcExpr, span: SourceSpan, ignoreHost?: BcExpr): boolean {
  const path = rootPath(ctx, e);
  if (path === null) return false;
  const b = lookup(ctx, path.name);
  if (b === null) return false;
  const hit = exclusiveHit(ctx, b, path.fields, ignoreHost);
  if (hit === null) return false;
  err(ctx, 
    E0106,
    span,
    `位置 ${path.name} 正被独占视图 ${hit} 借用，借用期禁只读访问（如需在之后访问，请改为行内临时值传参或将涉及 ${hit} 的逻辑抽成小函数）`,
  );
  return true;
}


/** Origin 令牌对应的预约键：局部、位置、形参令牌按身份取其绑定；`temp`、`static` 等不对应绑定 */
function tokKey(ctx: OwnershipCtx, t: string): string | null {
  const inf = tokInfo(ctx, t);
  if (inf === null || (inf.kind !== "local" && inf.kind !== "place" && inf.kind !== "in")) return null;
  const b = lookupTokenBinding(ctx, inf);
  return b === null ? null : `${b.name}@${b.seq}`;
}


/** 构造 P-38 规则 0 的结构化预约条目 */
function buildReserveEntry(ctx: OwnershipCtx, e: BcExpr, mode: "mut" | "read" | "reservedMut"): ReserveEntry {
  const path = rootPath(ctx, e);
  const b = path !== null ? lookup(ctx, path.name) : null;
  const bindKey = b !== null ? `${b.name}@${b.seq}` : null;
  const loanSelf = new Set<string>();
  const loans = new Set<string>();
  const tempOrigins = new Set<string>();
  const originKeys = new Set<string>();
  if (!provenNonViewExpr(ctx, e)) {
    for (const t of originSet(ctx, e, false).org) {
      const k = tokKey(ctx, t);
      if (k !== null) originKeys.add(k);
    }
  }
  if (b !== null) {
    if (isExclusiveViewCore(b.ty)) {
      for (const s of bindingLoanSelf(ctx, b)) loanSelf.add(s);
    }
    if (isViewTy(ctx, b.ty)) {
      for (const lt of b.loan) loans.add(lt);
    }
  } else {
    // 无绑定临时表达式（如 `v.as_mut_slice()`、`v.as_slice()`、`m.slice_mut(0, 1)`、`f(m)`）；
    // 返回非视图标量/拥有值的调用（如 `v.len()`、`n.eat()`、`at0(a.as_slice())`）是瞬时借用，返回时已释放，绝不入 tempOrigins
    for (const lt of loanSet(ctx, e)) loans.add(lt);
    const collectImmediate = (cur: BcExpr): void => {
      const rp = rootPath(ctx, cur);
      if (rp !== null) {
        const rb = lookup(ctx, rp.name);
        if (rb !== null) tempOrigins.add(`${rb.name}@${rb.seq}`);
        return;
      }
      if (cur.kind === "own" || cur.kind === "unwrap" || cur.kind === "deref") {
        collectImmediate(cur.inner);
        return;
      }
      if (cur.kind === "coalesce") {
        collectImmediate(cur.left);
        return;
      }
      if (cur.kind === "field" || cur.kind === "index") {
        collectImmediate(cur.target);
        return;
      }
      if (cur.kind === "call") {
        if (cur.callee.kind === "field") collectImmediate(cur.callee.target);
        for (const a of cur.args) {
          const at = tyOf(ctx, a.expr);
          if (at === null || isViewTy(ctx, at) || a.mode === "mut" || toDyn(ctx, a.expr) !== null) collectImmediate(a.expr);
        }
        return;
      }
      if (cur.kind === "branch") {
        for (const arm of cur.arms) {
          const tail = armTailExpr(arm);
          if (tail !== null) collectImmediate(tail);
        }
        if (cur.fallthrough) collectImmediate(cur.cond);
        return;
      }
      if (cur.kind === "seq") {
        for (const x of cur.exprs) collectImmediate(x);
        return;
      }
      if (cur.kind === "interp") {
        for (const s of cur.slots) {
          if (rootPath(ctx, s) !== null || !provenNonViewExpr(ctx, s)) {
            collectImmediate(s);
          }
        }
        return;
      }
      if (!provenNonViewExpr(ctx, cur)) {
        for (const t of originSet(ctx, cur, false).org) {
          const k = tokKey(ctx, t);
          if (k !== null) tempOrigins.add(k);
        }
      }
    };
    if (!provenNonViewExpr(ctx, e)) collectImmediate(e);
  }
  return { mode, bindKey, loanSelf, loans, tempOrigins, originKeys };
}


/** P-38 规则 0 三条件判断两条预约条目是否冲突（至少一方为 mut / reservedMut，或查询 own） */
function entriesOverlap(ctx: OwnershipCtx, a: ReserveEntry, b: ReserveEntry): boolean {
  // 条件 1：身份重合
  if (a.bindKey !== null && a.bindKey === b.bindKey) return true;
  // 条件 2：直接祖先借链关系（A.loanSelf ∩ B.loans ≠ ∅ 或 B.loanSelf ∩ A.loans ≠ ∅）
  for (const s of a.loanSelf) if (b.loans.has(s)) return true;
  for (const s of b.loanSelf) if (a.loans.has(s)) return true;
  // 条件 3：无绑定临时视图直接根重叠
  if (a.bindKey !== null && b.tempOrigins.has(a.bindKey)) return true;
  if (b.bindKey !== null && a.tempOrigins.has(b.bindKey)) return true;
  for (const k of a.tempOrigins) if (b.tempOrigins.has(k)) return true;
  // 条件 4：仅当写/移交方（mut/own）的目标绑定命中另一方视图的底层存储 Origin 根时冲突（挡 `{ w: own w, o: own a / mut a }` 与 `f(mut a, w)`，
  // 不误伤 `setv(mut d, p)` / `setf(mut h, p)`——后者只改 d/h 视图头槽位、不动 p 底层存储，亦不对 `originKeys ∩ originKeys` 求交不误伤 `g(l, r)`）
  if (a.mode !== "read" && a.bindKey !== null && b.originKeys.has(a.bindKey)) return true;
  if (b.mode !== "read" && b.bindKey !== null && a.originKeys.has(b.bindKey)) return true;
  return false;
}


/** own 一个视图时，来源若已在本次调用里被 mut 借用，报 E0201。只读借用不挡另一份视图。 */
export function ownHitsMutReserve(ctx: OwnershipCtx, e: BcExpr, span: SourceSpan): boolean {
  const res = ctx.state.callReserve;
  if (res === null || provenNonViewExpr(ctx, e)) return false;
  for (const t of originSet(ctx, e, true).org) {
    const inf = tokInfo(ctx, t);
    if (inf === null) continue;
    const b = lookupTokenBinding(ctx, inf);
    if (b === null) continue;
    if (inf.path.length > 0 && originIsViewHandoff(ctx, t, b)) continue;
    if (inf.path.length === 0 && !nonViewBorrowOf(ctx, e, b.name)) continue;
    const key = `${b.name}@${b.seq}`;
    const hit = res.entries.some(
      (ent) => (ent.mode === "mut" || ent.mode === "reservedMut") && (ent.bindKey === key || ent.tempOrigins.has(key)),
    );
    if (hit) {
      err(ctx, E0201, span, "实参所借根在本次调用中已被 mut 借用，不能同时移交");
      return true;
    }
  }
  return false;
}


/**
 * 变异点：清空函数体则实参 Origin 不进预约。
 * 求值后的视图实参，其来源在本次调用剩余实参里保持借用。
 */
export function reserveOriginRoots(ctx: OwnershipCtx, e: BcExpr): void {
  const res = ctx.state.callReserve;
  if (res === null || provenNonViewExpr(ctx, e)) return;
  res.entries.push(buildReserveEntry(ctx, e, "read"));
}


/**
 * 移交（`own` 实参、`own self` 接收者）进入本次调用前的预约判定，两处共用（台账 D102，core/02 §2.1 第 2 条“求值即进入”）：
 * 同根已被本次或外层调用预约（只读、`mut`、接收者预订）报 E0201；视图来源已被 `mut` 借用同样报 E0201
 */
export function ownHitsReserve(ctx: OwnershipCtx, e: BcExpr, span: SourceSpan): boolean {
  return reserveConflict(ctx, e, "own", span) || ownHitsMutReserve(ctx, e, span);
}


/** 实参与既有预约的冲突判定（含外层调用预约链）；无冲突返回 false。 */
export function reserveConflict(ctx: OwnershipCtx, e: BcExpr, want: "mut" | "read" | "own", span: SourceSpan): boolean {
  const cand = buildReserveEntry(ctx, e, want === "read" ? "read" : "mut");
  if (cand.bindKey === null && cand.loanSelf.size === 0 && cand.loans.size === 0 && cand.tempOrigins.size === 0) {
    return false;
  }
  for (let res = ctx.state.callReserve; res !== null; res = res.parent) {
    const isOwnScope = res === ctx.state.callReserve;
    for (const ent of res.entries) {
      if (!entriesOverlap(ctx, cand, ent)) continue;
      if (want === "own") {
        err(ctx, E0201, span, "实参所借根在本次调用中已被借用，不能同时移交");
        return true;
      }
      if (want === "mut") {
        err(ctx, E0106, span, "同一调用中该位置已另有借用，mut / 独占视图形参需要独占");
        return true;
      }
      // want === "read"：存活借用撞全借用与本次调用的接收者预订；嵌套调用内的瞬时读不撞预订（两阶段语义，A3-P2 / Q10）
      if (ent.mode === "mut" || (isOwnScope && ent.mode === "reservedMut")) {
        err(ctx, E0106, span, "同一调用中该位置已被 mut / 独占借用，不能再只读借用");
        return true;
      }
    }
  }
  return false;
}


export function reserveAdd(ctx: OwnershipCtx, e: BcExpr, want: "mut" | "read" | "reservedMut"): void {
  const res = ctx.state.callReserve;
  if (res === null) return;
  res.entries.push(buildReserveEntry(ctx, e, want));
}

/** P-06 v2.2 §3.1.2 #5：插值槽在 Phase 1 求值（已完成槽结果与外层预约的别名核查后），临时剥离本层调用预约以放行 sb.len() 等瞬时只读调用 */
export function withoutTopCallReserve<T>(ctx: OwnershipCtx, fn: () => T): T {
  const prev = ctx.state.callReserve;
  if (prev === null) return fn();
  ctx.state.callReserve = prev.parent;
  try {
    return fn();
  } finally {
    ctx.state.callReserve = prev;
  }
}


/** 位置 `(b, fields)` 上的主柄位置锁：存活的 guard 绑定若经 `owner` 来源取自该路径，且 `fields` 是锁路径的前缀（含相等），返回 guard 名 */
export function guardLockHit(ctx: OwnershipCtx, b: Binding, fields: readonly string[], forMut = false, viaIndex = false): string | null {
  for (const frame of ctx.state.stack) {
    for (const cand of frame) {
      if (cand.state !== "alive" || cand.guardSrc === undefined) continue;
      for (const src of cand.guardSrc) {
        // 主柄位置锁（`owner`）只拦 own / drop / 覆写（§3.5 第 6 条：`mut` 传递不拦）；围栏锁（`fence`，普通对象通道）连 `mut` 也拦
        // （`mut` 可能搬移缓冲区使 guard 悬垂，next/05 §3.5 第 6 条、§4.2、§6 A-12）
        if (src.kind === "owner" ? forMut || viaIndex : src.kind !== "fence") continue;
        if (src.name !== b.name || src.seq !== b.seq) continue;
        // 围栏锁的粒度是根对象（next/05 §6 条件 4；台账 D110，用户 2026-11-14 裁定按条件 4 取 A）：对根上任何路径的冲突操作都拦
        if (src.kind === "fence") return cand.name;
        if (fields.every((f, i) => src.fields[i] === f)) return cand.name;
      }
    }
  }
  return null;
}
