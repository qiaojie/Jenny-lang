// ============================================================================
// verify/ownership/origin —— Layer 2：Origin/Loan 溯源、callApply 跨调用传播、E0207 视图逃逸、Arena/Guard 溯源
// DAG 拓扑：Layer 2 → context
// 注：callApply / calleeKey 与 originOfCore / loanOf 构成 8 方法互递归 SCC，故按无环要求归入本模块而非 call.ts。
// 预留扩展 Seam：M0.3.1 FFI-2（FfiLoan / ffiLoanRet / Temp_ffi）溯源与返回逃逸均集中落于本模块。
// ============================================================================

import type { SourceSpan } from "../../frontend/span.ts";
import { classifyArenaGetRole, matchArenaBorrowCall } from "../../core/arena_access.ts";
import type { CoreType, FnSig } from "../../core/types.ts";
import { type BcExpr, type BcStmt, armTailExpr } from "../borrow_cfg/ir.ts";
import { skip } from "../skip_audit.ts";
import { declKeyOfDecl, unameOfKey } from "../../sema/type_names.ts";
import { assocFnCandidate, autoDeref, ARENA_MUT, ARENA_MUT_SLICE, ARENA_READ, ARENA_SLICE, ARENA_STR, HANDLE_OWN, containsGuard, builtinSig, elemType, isRefSentinel, flowContractEdges, hasUnknown, resolveBcAssocOwner, resolveBoundMethodSig, isExclusiveViewCore, peelNullable, selectMethodSig, subst } from "../borrow_cfg/types.ts";
import { emitArenaViewEscape, isArenaPtrType, isArenaTokOrigin, makeFreshArenaTok, parseArenaGuardBind, r4LocalSourcesOfExpr, stampArenaGuardOrigin, type ArenaDomainSource, type R4LocalArena } from "../arena/index.ts";
import { E0202, E0203, E0205, E0207, E0227, type Binding, type GuardSrc, dedupGuardSrc, unionGuardSrc, GUARD_OTHER, type OwnershipCtx, arenaEmit, expandAliasOf, resolveCoreExprTy, err, errGcView, gcInvolves, parseLoanTok, bindingLoanSelf, isViewTy, isDynTy, toDyn, isPlaceExpr, fieldType, placeType, lookup, captureGuard, hasSingleSliceIndexInChain, rootPath, ownMoves, bindingAt, tyOf, isRangeIndex, indexOpCall, tokInfo, tokRootForm, pureViewTy, lookupTokenBinding, plainPath, effTyOf, warnGuard, variantPayload } from "./context.ts";

/** originSet / erasedOrigin 递归溯源期的只读透传上下文（彻底消除原 Checker.erasing 与 Checker.contractAccum 可变字段） */
interface OriginWalk {
  readonly erasing: BcExpr | null;
  readonly via: Set<string> | null;
}



/**
 * S2.3-1a/1d + S2.3-2 R3 方案 (a)：经 `BcExpr.src` 强制调用中立层 `core/arena_access.ts` 的 `matchArenaBorrowCall`
 * 检测 `recv.get()?` / `recv.get_opt()` / `recv.get_mut()?`。
 * 失败关闭：若存在 arena `get/get_opt/get_mut` 调用却缺失 `e.src`，绝不静默降级为非借用位，而是经 `skip()` 记账并保留结构兜底判定。
 */
export function arenaBorrowCall(ctx: OwnershipCtx, 
  e: BcExpr,
): { readonly method: "get" | "get_opt" | "get_mut"; readonly recv: BcExpr; readonly recvTy: Extract<CoreType, { kind: "name" }> } | null {
  const inner = e.kind === "unwrap" && e.await !== true ? e.inner : e;
  if (inner.kind !== "call" || inner.callee.kind !== "field" || inner.args.length !== 0) return null;
  const m = inner.callee.name;
  if (m !== "get" && m !== "get_opt" && m !== "get_mut") return null;
  if (e.src !== undefined) {
    const matched = matchArenaBorrowCall(e.src, (x) => resolveCoreExprTy(ctx, x));
    if (matched === null) return null;
    const rt = tyOf(ctx, inner.callee.target);
    if (!isArenaPtrType(rt) || rt === null || rt.kind !== "name") return null;
    return { method: matched.method, recv: inner.callee.target, recvTy: rt };
  }
  const rt = tyOf(ctx, inner.callee.target);
  if (!isArenaPtrType(rt) || rt === null || rt.kind !== "name") return null;
  skip("arena-get-no-src", "capability", `${m}@${e.span.file}:${e.span.startLine}`);
  return { method: m, recv: inner.callee.target, recvTy: rt };
}


export function r4LocalsOf(ctx: OwnershipCtx, e: BcExpr): readonly R4LocalArena[] {
  return r4LocalSourcesOfExpr(e, (n) => lookup(ctx, n), (x) => tyOf(ctx, x));
}


/** S2.3-1a/1d：求 arena 指针表达式在当前函数内词法溯源到的 `BumpArena` 路径（E0202 范围完整不变；附 R4 封闭局部来源） */
export function arenaDomainOfExpr(ctx: OwnershipCtx, e: BcExpr): ArenaDomainSource | null {
  const r4 = r4LocalsOf(ctx, e);
  const attach = (base: { readonly name: string; readonly seq: number; readonly fields: readonly string[] } | null): ArenaDomainSource | null => {
    if (base !== null) return r4.length > 0 ? { ...base, r4Locals: r4 } : base;
    if (r4.length > 0) return { name: "", seq: -1, fields: [], r4Locals: r4 };
    return null;
  };
  switch (e.kind) {
    case "ident":
    case "self": {
      const b = lookup(ctx, e.kind === "self" ? "self" : e.name);
      return b?.arenaDomainSrc ?? null;
    }
    case "own":
    case "unwrap":
    case "deref":
      return attach(arenaDomainOfExpr(ctx, e.inner));
    case "seq": {
      if (e.src?.kind === "NewExpr" && e.src.head.ctor === "arena" && e.src.head.arena !== null) {
        const b = lookup(ctx, e.src.head.arena);
        if (b !== null) return attach({ name: b.name, seq: b.seq, fields: [] });
      }
      return attach(null);
    }
    case "call": {
      if (e.callee.kind !== "field") return attach(null);
      const recv = e.callee.target;
      const rt = tyOf(ctx, recv);
      if (rt !== null && rt.kind === "name" && rt.name === "BumpArena") {
        const path = plainPath(ctx, recv);
        if (path !== null) {
          const b = lookup(ctx, path.name);
          if (b !== null) return attach({ name: b.name, seq: b.seq, fields: path.fields });
        }
        return attach(null);
      }
      if (isArenaPtrType(rt) && (e.callee.name === "at" || e.callee.name === "clone")) {
        // E0202 溯源保留 at()/clone()；R4 封闭定义不跨 at()/clone()，r4 此处为空
        const sub = arenaDomainOfExpr(ctx, recv);
        return sub !== null && sub.seq >= 0 ? { name: sub.name, seq: sub.seq, fields: sub.fields } : null;
      }
      return attach(null);
    }
    case "index": {
      // E0202 溯源保留子切片 s[i..j]；R4 封闭定义不跨子切片
      if (isArenaPtrType(tyOf(ctx, e.target))) {
        const sub = arenaDomainOfExpr(ctx, e.target);
        return sub !== null && sub.seq >= 0 ? { name: sub.name, seq: sub.seq, fields: sub.fields } : null;
      }
      return attach(null);
    }
    default:
      return attach(null);
  }
}


/** S2.3-1a/1d + 设计卡 D304：求派生借用表达式所持有的同函数 `BumpArena` 域锁路径集（含直接入结构体/元组/数组/分支的新铸守卫） */
export function arenaDomainLocksOfExpr(ctx: OwnershipCtx, 
  e: BcExpr,
  allowSingleObjGet = false,
): readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] {
  const ab = arenaBorrowCall(ctx, e);
  if (ab !== null) {
    const holdsLock =
      ab.method === "get_mut" ||
      ab.recvTy.name === ARENA_STR ||
      ab.recvTy.name === ARENA_SLICE ||
      ab.recvTy.name === ARENA_MUT_SLICE ||
      (allowSingleObjGet && ab.method === "get" && (ab.recvTy.name === ARENA_READ || ab.recvTy.name === ARENA_MUT));
    if (holdsLock) {
      const dom = arenaDomainOfExpr(ctx, ab.recv);
      return dom !== null && dom.seq >= 0 ? [{ name: dom.name, seq: dom.seq, fields: dom.fields }] : [];
    }
    return [];
  }
  const dedup = (
    items: readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[],
  ): readonly { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] => {
    if (items.length <= 1) return items;
    const seen = new Set<string>();
    const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
    for (const it of items) {
      const k = `${it.name}@${it.seq}:${it.fields.join(".")}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(it);
    }
    return out;
  };
  switch (e.kind) {
    case "ident":
    case "self": {
      const b = lookup(ctx, e.kind === "self" ? "self" : e.name);
      return b?.arenaDomainLocks ?? [];
    }
    case "own":
    case "unwrap":
      return arenaDomainLocksOfExpr(ctx, e.inner, allowSingleObjGet);
    case "coalesce":
      return arenaDomainLocksOfExpr(ctx, e.left, false);
    case "deref": {
      const it = tyOf(ctx, e.inner);
      if (it !== null && it.kind === "name" && (it.name === ARENA_STR || it.name === ARENA_SLICE || it.name === ARENA_MUT_SLICE)) {
        const dom = arenaDomainOfExpr(ctx, e.inner);
        return dom !== null && dom.seq >= 0 ? [{ name: dom.name, seq: dom.seq, fields: dom.fields }] : [];
      }
      return arenaDomainLocksOfExpr(ctx, e.inner, allowSingleObjGet);
    }
    case "field":
    case "index":
      return arenaDomainLocksOfExpr(ctx, e.target);
    case "call":
      return e.callee.kind === "field" && isViewTy(ctx, tyOf(ctx, e)) ? arenaDomainLocksOfExpr(ctx, e.callee.target, true) : [];
    case "struct": {
      const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
      for (const f of e.fields) out.push(...arenaDomainLocksOfExpr(ctx, f, false));
      return dedup(out);
    }
    case "seq": {
      if (e.op !== undefined && e.op !== "??") return [];
      const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
      for (const it of e.exprs) out.push(...arenaDomainLocksOfExpr(ctx, it, false));
      return dedup(out);
    }
    case "branch": {
      const out: { readonly name: string; readonly seq: number; readonly fields: readonly string[] }[] = [];
      for (const arm of e.arms) {
        const tail = armTailExpr(arm);
        if (tail !== null) {
          out.push(...arenaDomainLocksOfExpr(ctx, tail, false));
        }
      }
      if (e.fallthrough) {
        out.push(...arenaDomainLocksOfExpr(ctx, e.cond, false));
      }
      return dedup(out);
    }
    default:
      return [];
  }
}


/** S2.3-1a：表达式是否落在平凡 arena 对象（`b.get_mut()?` / `b.get()?` 及其局部借用）的字段或值上（E0325 内联数组借用禁令） */
export function isFromArenaTrivialObj(ctx: OwnershipCtx, e: BcExpr): boolean {
  let cur: BcExpr = e;
  for (;;) {
    const ab = arenaBorrowCall(ctx, cur);
    if (ab !== null && (ab.recvTy.name === ARENA_MUT || ab.recvTy.name === ARENA_READ)) return true;
    if (cur.kind === "field") { cur = cur.target; continue; }
    if (cur.kind === "unwrap" || cur.kind === "deref") { cur = cur.inner; continue; }
    if (cur.kind === "ident" || cur.kind === "self") {
      const b = lookup(ctx, cur.kind === "self" ? "self" : cur.name);
      return b?.arenaMutObj === true;
    }
    return false;
  }
}


/**
 * P-25 DO-1：Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)。PlaceRoot：字符串字面量取 Static（.rodata 静态头），
 * 左值位置取其位置根，其余右值（含 own 移出的值）取 Temp_stmt。`mut dyn` 要求可变且未冻结的位置（DO-3）。
 * e 不带 `ToDyn` 时返回 false，由调用方按路径规则溯源。
 */
function erasedOrigin(ctx: OwnershipCtx, e: BcExpr, out: Set<string>, owned = false, walk?: OriginWalk): boolean {
  const td = toDyn(ctx, e);
  if (td === null) return false;
  if (owned) out.add("temp");
  else if (e.kind === "literal" && e.lit === "string") out.add("static");
  else if (isPlaceExpr(ctx, e) || hasSingleSliceIndexInChain(ctx, e)) for (const t of placeRootsOrTemp(ctx, e, walk)) out.add(t);
  else out.add("temp");
  const ty = tyOf(ctx, e);
  if (isViewTy(ctx, ty)) {
    originOf(ctx, e, out, false, { erasing: e, via: walk?.via ?? null });
  }
  return true;
}


/**
 * 赋值对目标绑定 guard 来源的更新（结构设计卡 §2.5 第 3 条）：整变量覆写旧值已析构，强更新；字段 / 下标写其余槽位的 guard 可能还活着，
 * 弱更新（并集）。来源数组都是新的
 */
/** 围栏 guard 经 return 带出：报 E0227，返回是否报了（结构设计卡 §2.6 第 1 行；函数与闭包体的 return 同判） */
export function noteFenceReturn(ctx: OwnershipCtx, value: BcExpr, span: SourceSpan): boolean {
  if (!guardSources(ctx, value).some((s) => s.kind === "fence")) return false;
  err(ctx, E0227, span, "`rcheck` 围栏内取出的 guard 不能经 `return` 带出围栏（普通对象的计数槽是函数内的编译期槽位，离开围栏后调用方的析构、`own`、`mut` 看不到它；`@safe` 不豁免。需要跨函数持有时改用 `handle T`，next/05 §5.2）");
  return true;
}


/** 围栏 guard 存入围栏外的位置：报 E0227（结构设计卡 §2.6 第 2 行；赋值目标查不到或经位置调用前缀时一律算围栏外，FC-5） */
export function noteFenceStore(ctx: OwnershipCtx, st: Extract<BcStmt, { kind: "assign" }>, b: Binding | null): void {
  const src = guardSources(ctx, st.value).find((g) => g.kind === "fence");
  if (src === undefined || fenceLocalOwner(ctx, st, b, src)) return;
  err(ctx, E0227, st.span, `\`rcheck\` 围栏内取出的 guard 不能存入围栏外的位置 \`${st.base}\`（离开围栏后它的计数槽已无人负责；\`@safe\` 不豁免，next/05 §5.2）`);
}


/**
 * 写入是否留在来源所属围栏之内（结构设计卡 §2.6 第 2 行，五条全成立才算）：① 不经位置调用前缀、目标绑定在栈上；② 不是形参；
 * ③ 整体覆写不看类型；字段 / 下标写要求目标拥有存储，且从根到最后一段之前的每个前缀类型已知、不是引用（每段先判再下钻，推不出算围栏外，FC-12）；
 * ④ 目标在该围栏入口之后声明；⑤ 闭包体里只认闭包体内新建的绑定
 */
function fenceLocalOwner(ctx: OwnershipCtx, st: Extract<BcStmt, { kind: "assign" }>, b: Binding | null, src: GuardSrc): boolean {
  if (st.placeCall !== undefined || b === null) return false;
  if (b.isParam) return false;
  if (st.fields.length > 0 || st.indexed || st.deref === true) {
    if (!b.owned) return false;
    let ty: CoreType | null = b.ty;
    for (let k = 0; k < st.path.length - 1; k++) {
      if (!ownedPrefix(ctx, ty)) return false;
      const seg = st.path[k]!;
      ty = seg.kind === "field" ? fieldType(ctx, ty!, seg.name) : elemType(ty!);
    }
    if (!ownedPrefix(ctx, ty)) return false;
  }
  if (b.seq < (src.fenceSeq ?? Number.MAX_SAFE_INTEGER)) return false;
  const entry = ctx.state.closureBoundary?.entrySeq;
  if (entry !== undefined && b.seq < entry) return false;
  return true;
}


/** 写入路径上的前缀：类型已知（不含未知类型与泛型形参——它们可能被实例化成引用）且本身不是引用（borrow / borrow(mut) / handle / handle(own)）；否则 FC-12 */
function ownedPrefix(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null || hasUnknown(ctx.in.model, ty, ctx.fn.curTypeParams)) return false;
  return !(ty.kind === "name" && isRefSentinel(ty.name));
}


export function noteAssignGuard(ctx: OwnershipCtx, b: Binding, st: Extract<BcStmt, { kind: "assign" }>): void {
  const rhs = guardSources(ctx, st.value);
  if (st.fields.length === 0 && !st.indexed && st.deref !== true && (st.op === undefined || st.op === "=")) {
    b.guardSrc = rhs.length > 0 || containsGuard(ctx.in.model, b.ty) ? dedupGuardSrc(rhs) : undefined;
  } else if (rhs.length > 0) {
    b.guardSrc = unionGuardSrc(b.guardSrc, rhs);
  }
}


/**
 * 变异点：清空函数体（return false）则形参声明序不查。
 * 写入形参的视图，Origin 指向后声明的形参，且不是从视图转手，报 E0203。
 */
function paramOutlivesSource(ctx: OwnershipCtx, dest: Binding, token: string, value: BcExpr | null): boolean {
  if (!dest.isParam) return false;
  const inf = tokInfo(ctx, token);
  if (inf === null || (inf.kind !== "place" && inf.kind !== "in" && inf.kind !== "local")) return false;
  const src = lookupTokenBinding(ctx, inf);
  if (src === null || !src.isParam || src.seq <= dest.seq) return false;
  if (originIsViewHandoff(ctx, token, src)) return false;
  // 整值 own、以及只读纯视图字段，都不让视图依赖后声明形参的槽。mk(v) 这种借用仍报。
  if (value !== null && !borrowsParamStorage(ctx, value, src.name)) return false;
  return true;
}


/** 表达式是否借用 name 的存储。整值 own 和纯视图字段转手不算。 */
function borrowsParamStorage(ctx: OwnershipCtx, e: BcExpr, name: string, moved = false): boolean {
  if (e.kind === "own") return borrowsParamStorage(ctx, e.inner, name, true);
  if (e.kind === "unwrap" || e.kind === "deref") return borrowsParamStorage(ctx, e.inner, name, moved);
  switch (e.kind) {
    case "ident":
    case "self": {
      const n = e.kind === "self" ? "self" : e.name;
      if (n !== name) return false;
      return !moved;
    }
    case "field": {
      let host: BcExpr = e.target;
      while (host.kind === "own" || host.kind === "unwrap" || host.kind === "deref") host = host.inner;
      if (host.kind === "ident" || host.kind === "self") {
        const n = host.kind === "self" ? "self" : host.name;
        if (n === name) {
          const ht = tyOf(ctx, host);
          const ft = ht !== null ? fieldType(ctx, ht, e.name) : null;
          if (ft !== null && pureViewTy(ctx, ft)) return false;
          return true;
        }
      }
      return borrowsParamStorage(ctx, e.target, name, false);
    }
    case "struct":
    case "alloc":
      return e.fields.some((f) => borrowsParamStorage(ctx, f, name, false));
    case "seq":
      return e.exprs.some((x) => borrowsParamStorage(ctx, x, name, false));
    case "arrlit":
      return e.items.some((x) => borrowsParamStorage(ctx, x, name, false))
        || (e.fill !== null && borrowsParamStorage(ctx, e.fill, name, false));
    case "call": {
      if (e.callee.kind === "field" && borrowsParamStorage(ctx, e.callee.target, name, false)) return true;
      if (e.callee.kind !== "field" && e.callee.kind !== "opaque" && borrowsParamStorage(ctx, e.callee, name, false)) return true;
      return e.args.some((a) => borrowsParamStorage(ctx, a.expr, name, false));
    }
    case "branch":
      return borrowsParamStorage(ctx, e.cond, name, false)
        || e.arms.some((arm) => arm.some((st) =>
          st.kind === "expr" ? borrowsParamStorage(ctx, st.expr, name, false)
          : st.kind === "return" && st.value !== null ? borrowsParamStorage(ctx, st.value, name, false)
          : st.kind === "assign" ? borrowsParamStorage(ctx, st.value, name, false)
          : false));
    case "interp":
      return false;
    default:
      return true;
  }
}


/** C3.2 + P-38：写入视图去向时按两档合法性吸收右值 Origin 与 Loan（core/03 §3.3a K1-I0 / §3.7） */
export function absorbAssign(ctx: OwnershipCtx, b: Binding, st: Extract<BcStmt, { kind: "assign" }>, replaceOrigin = false): void {
  const destTy =
    st.fields.length > 0 ? placeType(ctx, b, st.fields)
    : st.indexed ? (b.ty !== null ? elemType(b.ty) : null)
    : b.ty;
  if (!isViewTy(ctx, destTy)) return;
  const { org, via } = originSet(ctx, st.value, false);
  const valLoan = loanSet(ctx, st.value);
  absorbDest(ctx, b, org, st.span, via, st.value, replaceOrigin, valLoan);
}


/**
 * 去向合法性：mut / 独占视图形参去向只收 Static / In / env（§3.3a 两档）；
 * 局部去向拒 Temp（§3.4）与比目标短命的 local 令牌（声明序比较）。
 * via 为契约路径产出的令牌——命中时在诊断末尾注明“此处使用签名契约”（K1 §5.4）。
 */
export function absorbDest(ctx: OwnershipCtx, 
  b: Binding,
  org: ReadonlySet<string>,
  span: SourceSpan,
  via?: ReadonlySet<string>,
  value: BcExpr | null = null,
  replaceOrigin = false,
  valLoan?: ReadonlySet<string>,
): void {
  const isParamDest = b.isParam && (b.mode === "mut" || isExclusiveViewCore(b.ty));
  if (isParamDest && ctx.state.curImpl !== null) {
    recordReborrowDest(ctx, b.name, org, valLoan);
  }
  if (org.size === 0) {
    if (replaceOrigin) b.origin.clear();
    return;
  }
  const contractNote = (bad: readonly string[]): string =>
    via !== undefined && bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
  const unknownNote = (bad: readonly string[]): string =>
    bad.includes("unknown")
      ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
      : "";
  if (isParamDest) {
    // core/03 §3.3a：Legal(d) = {Static} ∪ {In(p)} ∪ {In(env)}。外部不透明令牌 `ext` 不在其中，写进 mut 去向报 E0203（台账 D30）
    const bad = [...org].filter((t) => {
      const r = tokRootForm(ctx, t);
      return r !== "static" && r !== "env" && !r.startsWith("in:");
    });
    if (bad.length > 0) {
      if (bad.some(isArenaTokOrigin)) {
        emitArenaViewEscape(arenaEmit(ctx), span, "mut_dest");
      } else {
        const usedContract = via !== undefined && bad.some((t) => via.has(t));
        const contractFix = usedContract
          ? "经 dyn / 函数值 / 泛型约束或无体外部声明调用时按签名契约保守合并视图来源。若被调方不存储该视图，请改为直接具名调用，或避免将局部视图与更长寿 mut 去向经抽象接口混传（或改用拥有值）。"
          : undefined;
        err(ctx, E0203, span, `写入 mut 去向 ${b.name} 的视图含非法令牌 ${bad.map((t) => tokRootForm(ctx, t)).join("、")}；mut 去向只收 In / Static${contractNote(bad)}${unknownNote(bad)}`, contractFix);
      }
    }
    if (ctx.state.curImpl !== null) {
      for (const t of org) recordFlowImplEdge(ctx, b.name, t);
    }
  } else {
    if (org.has("temp")) {
      err(ctx, E0207, span, `写入 ${b.name} 的视图来自语句级临时对象，分号处即销毁${contractNote(["temp"])}`);
    }
    for (const t of org) {
      if (paramOutlivesSource(ctx, b, t, value)) {
        err(ctx, E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
        continue;
      }
      const ab = parseArenaGuardBind(t);
      if (ab !== null) {
        if (ab.seq > b.seq) {
          err(ctx, E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
        }
        continue;
      }
      const inf = tokInfo(ctx, t);
      if (inf === null || inf.kind !== "local") continue;
      if (inf.seq > b.seq) {
        err(ctx, E0203, span, `视图来源 ${b.name} 先于其源绑定死亡：目标比来源更长寿${contractNote([t])}`);
      }
    }
  }
  const stamped = new Set<string>(org);
  if (!b.isParam) stampArenaGuardOrigin(stamped, b.name, b.seq);
  if (replaceOrigin) {
    b.origin = stamped;
  } else {
    for (const t of stamped) b.origin.add(t);
  }
}


/**
 * C3.2 返回视图溯源（core/03 §3.3）：Origin(e) ⊆ Legal(ret)，
 * Legal(ret) = {Static} ∪ {In(p)} ∪ {Place(p) | p 落点为调用方位置}。
 * 返回类型为闭包时按栈闭包逃逸报 E0205；零捕获字面量在构造点豁免（F5）。
 */
export function checkRetView(ctx: OwnershipCtx, value: BcExpr, span: SourceSpan): void {
  const rt = ctx.fn.curRet;
  if (!isViewTy(ctx, rt)) return;
  // 栈闭包逃逸（core/03 §1.1 两分 (b) / §3.5）：fn 类型值不得离开本次调用，
  // 唯一豁免是构造点的零捕获字面量（F5）——包括直接返回 fn 形参（E0205-N2）
  if (rt !== null && rt.kind === "closure") {
    if (value.kind === "closure" && value.captures.length === 0) return;
    err(ctx, E0205, span, "fn 类型值不得离开本次调用（可能含借用捕获的栈闭包）");
    return;
  }
  const { org, via } = originSet(ctx, value, false);
  const bad = [...org].filter((t) => !ctx.fn.legalRet.has(tokRootForm(ctx, t)));
  if (bad.length > 0) {
    if (bad.some(isArenaTokOrigin)) {
      emitArenaViewEscape(arenaEmit(ctx), span, "return");
    } else {
      const note = bad.some((t) => via.has(t)) ? "；此处使用签名契约" : "";
      const unk = bad.some((t) => t === "unknown")
        ? "；unknown = 检查器证不出该表达式的来源（未建模形态或解析失败的名字），按默认拒绝处理——改用具名绑定或规范已覆盖的写法"
        : "";
      err(ctx, E0207, span, `返回视图的来源 ${bad.map((t) => tokRootForm(ctx, t)).join("、")} 不在 Legal(ret) 中（局部 / own 形参 / 临时值不得作源）${note}${unk}`);
    }
  }
  if (ctx.state.curImpl !== null) {
    for (const t of org) recordFlowImplEdge(ctx, "ret", t);
    recordReborrowRet(ctx, org, loanSet(ctx, value));
  }
}


/** P-38：记录返回值的视图形参重借边（涵盖所有视图形参 `[]T`/`str`/`dyn`/`mut []T`/`mut dyn`） */
function recordReborrowRet(ctx: OwnershipCtx, org: ReadonlySet<string>, loan: ReadonlySet<string>): void {
  if (ctx.state.curImpl === null) return;
  const add = (pname: string): void => {
    if (ctx.state.curImpl!.reborrowRet === undefined) ctx.state.curImpl!.reborrowRet = new Set();
    ctx.state.curImpl!.reborrowRet.add(pname);
  };
  for (const t of org) {
    const inf = tokInfo(ctx, t);
    if (inf !== null && inf.kind === "in") add(inf.name);
  }
  for (const lt of loan) {
    const li = parseLoanTok(ctx, lt);
    if (li === null) continue;
    const lb = bindingAt(ctx, li.name, li.seq);
    if (lb !== null && lb.isParam) add(lb.name);
  }
}


/** P-38：记录 mut / 独占视图形参去向的重借边 */
function recordReborrowDest(ctx: OwnershipCtx, dest: string, org: ReadonlySet<string>, loan?: ReadonlySet<string>): void {
  if (ctx.state.curImpl === null) return;
  const add = (pname: string): void => {
    if (ctx.state.curImpl!.reborrowDests === undefined) ctx.state.curImpl!.reborrowDests = new Map();
    const s = ctx.state.curImpl!.reborrowDests.get(dest) ?? new Set<string>();
    s.add(pname);
    ctx.state.curImpl!.reborrowDests.set(dest, s);
  };
  for (const t of org) {
    const inf = tokInfo(ctx, t);
    if (inf !== null && inf.kind === "in") add(inf.name);
  }
  if (loan !== undefined) {
    for (const lt of loan) {
      const li = parseLoanTok(ctx, lt);
      if (li === null) continue;
      const lb = bindingAt(ctx, li.name, li.seq);
      if (lb !== null && lb.isParam) add(lb.name);
    }
  }
}


/** 统一写入 FlowImpl.ret / dests（唯一写入处；P-38 已彻底移除 !ro / !ef 边集） */
function recordFlowImplEdge(ctx: OwnershipCtx, dest: "ret" | string, rawTok: string): void {
  if (ctx.state.curImpl === null) return;
  const r = tokRootForm(ctx, rawTok);
  if (dest === "ret") {
    if (r !== "static" && r !== "env" && !r.startsWith("in:") && !r.startsWith("place:")) return;
    ctx.state.curImpl.ret.add(r);
    return;
  }
  if (r !== "static" && r !== "env" && !r.startsWith("in:")) return;
  const d = ctx.state.curImpl.dests.get(dest) ?? new Set<string>();
  d.add(r);
  ctx.state.curImpl.dests.set(dest, d);
}


// -------------------------------------------------------------------------
// C3.2 来源令牌演算（core/03 §2 路径规则 / §3.6–§3.7 摘要应用）
// -------------------------------------------------------------------------

/**
 * S5e（S5 设计 §5.1）：来源计算的唯一入口。`org` 为来源令牌；`via` 为本次求值内经 FlowContract 回退路径产出的令牌——
 * 诊断用它注明“此处使用签名契约”（K1 §5.4）。
 * `unknownIfEmpty`：值本身的来源在类型算不出、或算得出是视图但来源为空时记 {unknown}（P-22“证不出”，
 * 去向一律拒，S2.1b-2 O5）；写入去向的来源不补 unknown，空集即“没有来源”。
 */
export function originSet(ctx: OwnershipCtx, e: BcExpr, unknownIfEmpty: boolean, outerWalk?: OriginWalk): { org: Set<string>; via: Set<string> } {
  const out = new Set<string>();
  const via = new Set<string>();
  originOf(ctx, e, out, false, { erasing: outerWalk?.erasing ?? null, via });
  if (unknownIfEmpty && out.size === 0) {
    const ty = tyOf(ctx, e);
    if (ty === null || isViewTy(ctx, ty)) out.add("unknown");
  }
  if (outerWalk !== undefined && outerWalk.via !== null) {
    for (const t of via) outerWalk.via.add(t);
  }
  return { org: out, via };
}




/**
 * P-38 借链轨（Loan）求值唯一入口：追踪从具名独占视图绑定（`mut []T` / `mut dyn` 及含它们的元组/可空）派生的一切重借链。
 * Loan 仅用于规则 0 锁判定与同语句祖先冲突判定，绝不参与 `E0203`/`E0207` 逃逸判定。
 */
export function loanSet(ctx: OwnershipCtx, e: BcExpr): Set<string> {
  const out = new Set<string>();
  loanOf(ctx, e, out);
  return out;
}


function loanOf(ctx: OwnershipCtx, e: BcExpr, out: Set<string>, walk?: OriginWalk): void {
  switch (e.kind) {
    case "ident":
    case "self": {
      const b = lookup(ctx, e.kind === "self" ? "self" : e.name);
      if (b === null) return;
      if (isExclusiveViewCore(b.ty)) {
        for (const st of bindingLoanSelf(ctx, b)) out.add(st);
        for (const lt of b.loan) out.add(lt);
      } else if (isViewTy(ctx, b.ty)) {
        for (const lt of b.loan) out.add(lt);
      }
      return;
    }
    case "own":
    case "unwrap":
    case "deref":
      loanOf(ctx, e.inner, out, walk);
      return;
    case "coalesce":
      loanOf(ctx, e.left, out, walk);
      return;
    case "field":
      loanOf(ctx, e.target, out, walk);
      return;
    case "index": {
      const opCall = indexOpCall(ctx, e);
      if (opCall !== null) {
        for (const lt of callApply(ctx, opCall, walk).resultLoan) out.add(lt);
        return;
      }
      loanOf(ctx, e.target, out, walk);
      return;
    }
    case "call": {
      const hit = builtinSig(ctx.in.model, e, ctx.in.env);
      if (hit !== null && hit.builtin !== null) {
        if (e.callee.kind === "field" && (hit.builtin.retView === "selfIn" || isViewTy(ctx, tyOf(ctx, e)))) {
          loanOf(ctx, e.callee.target, out, walk);
        }
        return;
      }
      const ca = callApply(ctx, e, walk);
      for (const lt of ca.resultLoan) out.add(lt);
      if (e.callee.kind === "opaque" && e.callee.path !== null) {
        const path = e.callee.path;
        const rawOwner = path.length >= 2 ? (path[path.length - 2] ?? "") : "";
        const en =
          rawOwner !== ""
            ? (ctx.in.model.enums.get(resolveBcAssocOwner(ctx.in.model, rawOwner)) ?? ctx.in.model.enums.get(rawOwner))
            : undefined;
        const v = en?.variants.find((x) => x.name === path[path.length - 1]);
        if (v !== undefined) for (const a of e.args) loanOf(ctx, a.expr, out, walk);
      }
      return;
    }
    case "struct":
    case "alloc":
      for (const f of e.fields) loanOf(ctx, f, out, walk);
      return;
    case "arrlit":
      for (const x of e.items) loanOf(ctx, x, out, walk);
      if (e.fill !== null) loanOf(ctx, e.fill, out, walk);
      return;
    case "branch":
      for (const arm of e.arms) {
        const tail = armTailExpr(arm);
        if (tail === null) continue;
        const s = ctx.state.armOrg.get(tail)?.loan;
        if (s !== undefined) for (const lt of s) out.add(lt);
        else loanOf(ctx, tail, out, walk);
      }
      if (e.fallthrough) loanOf(ctx, e.cond, out, walk);
      return;
    case "seq":
      for (const x of e.exprs) loanOf(ctx, x, out, walk);
      return;
    case "closure":
      for (const c of e.captures) {
        if (c.init !== null) loanOf(ctx, c.init, out, walk);
        else loanOf(ctx, { kind: "ident", name: c.srcName ?? c.name, span: c.span }, out, walk);
      }
      return;
    default:
      return;
  }
}


/** 表达式产出的闭包/值是否持有独占借链捕获（闭包存活期对被捕获绑定施加 MutBorrowed，堵死 D369 Q05） */
export function exprHoldsExclusiveLoan(ctx: OwnershipCtx, e: BcExpr): boolean {
  switch (e.kind) {
    case "closure":
      return e.captures.some((c) => {
        if (c.init !== null) {
          return isExclusiveViewCore(tyOf(ctx, c.init)) || exprHoldsExclusiveLoan(ctx, c.init);
        }
        const b = lookup(ctx, c.srcName ?? c.name);
        return b !== null && (isExclusiveViewCore(b.ty) || b.holdsExclusiveLoan === true);
      });
    case "ident":
    case "self": {
      const b = lookup(ctx, e.kind === "self" ? "self" : e.name);
      return b?.holdsExclusiveLoan === true;
    }
    case "own":
    case "unwrap":
    case "deref":
      return exprHoldsExclusiveLoan(ctx, e.inner);
    case "coalesce":
      return exprHoldsExclusiveLoan(ctx, e.left);
    case "branch":
      return (
        (e.fallthrough && exprHoldsExclusiveLoan(ctx, e.cond)) ||
        e.arms.some((arm) => {
          const t = armTailExpr(arm);
          return t !== null && exprHoldsExclusiveLoan(ctx, t);
        })
      );
    case "seq":
      return e.exprs.some((x) => exprHoldsExclusiveLoan(ctx, x));
    default:
      return false;
  }
}


export function originOf(ctx: OwnershipCtx, e: BcExpr, out: Set<string>, host = false, walk?: OriginWalk): void {
  originOfCore(ctx, e, out, host, walk);
}


function originOfCore(ctx: OwnershipCtx, e: BcExpr, out: Set<string>, host: boolean, walk?: OriginWalk): void {
  if (host) {
    const path = rootPath(ctx, e);
    if (path !== null) {
      const b = lookup(ctx, path.name);
      if (b === null) return;
      if (b.isParam) {
        out.add(`in:${b.name}@${b.seq}`);
      } else {
        for (const t of b.origin) out.add(t);
      }
      return;
    }
  }
  if (e !== (walk?.erasing ?? null) && erasedOrigin(ctx, e, out, false, walk)) return;
  if (e.src?.ext !== undefined) {
    const t = tyOf(ctx, e);
    if ((t !== null && t.kind === "name" && t.name === "<ext_opaque>") || isViewTy(ctx, t)) out.add("ext");
  }
  switch (e.kind) {
    case "literal":
      if (e.lit === "string") out.add("static");
      return;
    case "interp":
      if (e.slots.length === 0) out.add("static");
      else if (e.isTempStr) out.add("temp");
      return;
    case "ident":
    case "self": {
      const nm = e.kind === "self" ? "self" : e.name;
      captureGuard(ctx, nm, e.span);
      const b = lookup(ctx, nm);
      if (b !== null) for (const t of b.origin) out.add(t);
      return;
    }
    case "own":
      // 擦除位置上的 own：移交 NeedsDrop 的值得到语句级临时（来源 Temp）；平凡值多写的 own 是空操作（台账 D118），来源与不写 own 相同
      if (e.inner !== (walk?.erasing ?? null) && erasedOrigin(ctx, e.inner, out, ownMoves(ctx, e.inner), walk)) return;
      originOf(ctx, e.inner, out, false, walk);
      return;
    case "unwrap":
      originOf(ctx, e.inner, out, false, walk);
      return;
    case "deref": {
      // P-35 R3 / FC-4：`*s`（s: arena str / arena []T / arena(mut) []T）产出局部令牌 Origin={b}（逃出报 E0328 而非 E0207）
      const it = tyOf(ctx, e.inner);
      if (it !== null && it.kind === "name" && (it.name === ARENA_STR || it.name === ARENA_SLICE || it.name === ARENA_MUT_SLICE)) {
        const rp = rootPath(ctx, e.inner);
        const rb = rp !== null ? lookup(ctx, rp.name) : null;
        const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
        out.add(makeFreshArenaTok(tag));
        return;
      }
      // P-28：`*e` 的来源就是 `e` 的来源（PlaceRoot(*e) = PlaceRoot(e)，提案 §3.4）
      originOf(ctx, e.inner, out, false, walk);
      return;
    }
    case "coalesce":
      originOf(ctx, e.left, out, false, walk);
      return;
    case "field": {
      originOf(ctx, e.target, out, true, walk);
      return;
    }
    case "index": {
      const opCall = indexOpCall(ctx, e);
      if (opCall !== null) {
        for (const t of callApply(ctx, opCall, walk).result) out.add(t);
        return;
      }
      const targetTy = tyOf(ctx, e.target);
      // 复验 Q1：区间下标产出指向容器存储的切片——目标是 owning 数组时
      // 无论元素类型，视图源 = 容器位置根（不是元素内存储值）。
      // 判定须先于 isViewTy(targetTy)：array<view> 本身也是视图类型
      const idx0 = e.index.kind === "seq" && e.index.exprs.length === 1 ? e.index.exprs[0]! : e.index;
      const isRangeIdx = idx0.kind === "struct" && (idx0.typeName === "Range" || idx0.typeName === "RangeInclusive");
      if (isRangeIdx && targetTy !== null && targetTy.kind === "array") {
        for (const t of placeRootsOrTemp(ctx, e.target, walk)) out.add(t);
        return;
      }
      if (!isViewTy(ctx, targetTy) && isViewTy(ctx, tyOf(ctx, e))) {
        const elemTy = targetTy !== null && targetTy.kind === "array" ? targetTy.elem : null;
        if (elemTy !== null && isViewTy(ctx, elemTy)) {
          originOf(ctx, e.target, out, true, walk);
        } else {
          for (const t of placeRootsOrTemp(ctx, e.target, walk)) out.add(t);
        }
        return;
      }
      if (targetTy !== null && targetTy.kind === "array" && isViewTy(ctx, targetTy.elem)) {
        originOf(ctx, e.target, out, true, walk);
        return;
      }
      // 下标穿过 []T / mut []T 视图边或容器所有权边，元素内的视图随宿主 Origin
      originOf(ctx, e.target, out, false, walk);
      return;
    }
    case "call": {
      // S2.3-1a + P-38 Q13：arena 借用调用（`s.get()?` / `s.get_opt()` / `s.get_mut()?`）产出局部令牌 `Origin = {b}`（E0328 + E0203 块寿命）
      const ab = arenaBorrowCall(ctx, e);
      if (
        ab !== null &&
        (ab.recvTy.name === ARENA_STR || ab.recvTy.name === ARENA_SLICE || ab.recvTy.name === ARENA_MUT_SLICE)
      ) {
        const rp = rootPath(ctx, ab.recv);
        const rb = rp !== null ? lookup(ctx, rp.name) : null;
        const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
        out.add(makeFreshArenaTok(tag));
        return;
      }
      // P-35 Q14 + S2.3-2 R3 方案 (a)：`p.get()?.m(...)` / `p.get_mut()?.m(...)` 返回视图时携带局部令牌（逃出报 E0328）
      if (e.callee.kind === "field" && isViewTy(ctx, tyOf(ctx, e))) {
        let isMethodRecvBorrow = false;
        if (e.callee.target.src !== undefined) {
          const cls = classifyArenaGetRole(
            { kind: "MethodRecv" },
            e.callee.target.src,
            (x) => resolveCoreExprTy(ctx, x),
            expandAliasOf(ctx),
          );
          isMethodRecvBorrow = cls !== null && cls.role !== "copy_slot";
        } else if (arenaBorrowCall(ctx, e.callee.target) !== null) {
          skip("arena-recv-no-src", "capability", `${e.callee.name}@${e.span.file}:${e.span.startLine}`);
          isMethodRecvBorrow = true;
        }
        const recvAb = isMethodRecvBorrow ? arenaBorrowCall(ctx, e.callee.target) : null;
        if (recvAb !== null) {
          const rp = rootPath(ctx, recvAb.recv);
          const rb = rp !== null ? lookup(ctx, rp.name) : null;
          const tag = rb !== null ? `${rb.name}@${rb.seq}` : "tmp";
          out.add(makeFreshArenaTok(tag));
          return;
        }
      }
      const r = callApply(ctx, e, walk).result;
      if (r.size > 0) {
        for (const t of r) out.add(t);
        return;
      }
      // opaque 变体构造等非签名调用：载荷位按载荷类型溯源（dyn 载荷 = 擦除边，B3）
      if (e.callee.kind === "opaque" && e.callee.path !== null) {
        const path = e.callee.path;
        const rawOwner = path.length >= 2 ? (path[path.length - 2] ?? "") : "";
        const en =
          rawOwner !== ""
            ? (ctx.in.model.enums.get(resolveBcAssocOwner(ctx.in.model, rawOwner)) ?? ctx.in.model.enums.get(rawOwner))
            : undefined;
        const v = en?.variants.find((x) => x.name === path[path.length - 1]);
        if (v !== undefined) for (const a of e.args) originOf(ctx, a.expr, out, false, walk);
      }
      return;
    }
    case "struct":
    case "alloc": {
      // 构造字段位：擦除边在字段叶子的 `ToDyn` 上
      for (const f of e.fields) originOf(ctx, f, out, false, walk);
      return;
    }
    case "stackalloc":
      // S2.1：`new stack` 视图的 Origin = {LocalFrame}（next/07 §2 第 2 条）。
      // 记法复用 local: 令牌——seq 取当前帧/迭代水位，序比较即寿命比较。
      out.add(`local:<stack>@${ctx.state.frameScopeSeqs[ctx.state.frameScopeSeqs.length - 1] ?? 0}`);
      return;
    case "branch":
      // 验收 B2：块形态臂（`{ … }`）的产出在块尾 expr，经 armTailExpr 下钻取源
      // S2.1b-2 O2：优先取臂作用域内记忆的来源（臂内 / 模式绑定在其环境中算出）
      for (const arm of e.arms) {
        const tail = armTailExpr(arm);
        if (tail === null) continue;
        const s = ctx.state.armOrg.get(tail)?.org;
        if (s !== undefined) for (const t of s) out.add(t);
        else originOf(ctx, tail, out, false, walk);
      }
      // fallthrough 臂 = 条件值直通（`catch` 的成功边、`&&`/`||` 左值、match 未中臂）
      if (e.fallthrough) originOf(ctx, e.cond, out, false, walk);
      return;
    case "seq":
      // `x ?? y` 与非分支 seq：结果来源为各操作数来源之并（非视图操作数恒空集）
      for (const x of e.exprs) originOf(ctx, x, out, false, walk);
      return;
    case "arrlit":
      for (const x of e.items) originOf(ctx, x, out, false, walk);
      if (e.fill !== null) originOf(ctx, e.fill, out, false, walk);
      if (e.len !== null) originOf(ctx, e.len, out, false, walk);
      return;
    case "closure":
      // 借用捕获（默认 / mut）记被借位置；own / copy 捕获的视图值带入其 Origin
      for (const c of e.captures) {
        if (c.mode === "own" || c.mode === "copy") {
          if (c.init !== null) originOf(ctx, c.init, out, false, walk);
          else {
            const b = lookup(ctx, c.name);
            if (b !== null) for (const t of b.origin) out.add(t);
          }
        } else if (c.init !== null) {
          // S1.6：`fn[k = expr]` 初始化器为右值时按语句级临时封锁（core/03 §3.4，E0207）；为位置时借该位置。
          // S2.1b-2 O4：视图类型初始化器按视图值 Origin 溯源（指针经借用读出），非视图才借位置。
          const it = tyOf(ctx, c.init);
          if (isViewTy(ctx, it)) originOf(ctx, c.init, out, false, walk);
          else for (const t of placeRootsOrTemp(ctx, c.init, walk)) out.add(t);
        } else {
          // 借用捕获绑定本身：视图绑定借出的是指针，来源 = 绑定 Origin；非视图位置借位置
          const b = lookup(ctx, c.name);
          if (b !== null && isViewTy(ctx, b.ty)) for (const t of b.origin) out.add(t);
          else {
            for (const t of placeRoots(ctx, { kind: "ident", name: c.name, span: c.span }, walk) ?? []) out.add(t);
          }
        }
      }
      return;
    case "loop":
    case "opaque":
      // P-22 §2.2 / 验收 M2：这几类表达式的视图来源不可证 ——
      // 一律记 unknown（fail-closed），非视图位从不被消费故无害
      // R8：无载荷的枚举单元变体（`O.N`）是全新拥有值——Origin 为空，不吃 unknown 兜底
      if (e.kind === "opaque" && e.path !== null && e.path.length >= 2) {
        const rawOwner = e.path[e.path.length - 2] ?? "";
        const en =
          ctx.in.model.enums.get(resolveBcAssocOwner(ctx.in.model, rawOwner)) ?? ctx.in.model.enums.get(rawOwner);
        const v = en?.variants.find((x) => x.name === e.path![e.path!.length - 1]);
        if (v !== undefined && v.payload.length === 0) return;
      }
      out.add("unknown");
      return;
  }
}


/**
 * 位置根令牌（selfPlace 内建与 Place(p) 映射用）：
 * 形参根 → place:p[:路径]，局部根 → local:x@seq[:路径]，
 * 非位置（调用 / 字面量结果）→ temp（Temp_stmt，§3.4）。
 * 下标折回根级（元素级精度属 R3，保守冻结整根）。
 *
 * 根是借用模式绑定 / 窄化绑定（不拥有存储，`owned = false`，core/02 §4.3）时，位置是被匹配宿主的位置——绑定自己不是
 * 来源根：取建立绑定时算好的宿主令牌 `lockSrc`（台账 D40），字段路径不接（载荷在宿主里的路径未建模，整根保守）。
 * 宿主是语句级临时值时 `lockSrc` 为空，宿主的 Live 覆盖整个模式语句，仍按绑定自己的令牌。
 */
function placeRoots(ctx: OwnershipCtx, e: BcExpr, walk?: OriginWalk): string[] | null {
  let cur = e;
  const path: string[] = [];
  for (;;) {
    if (cur.kind === "field") {
      path.unshift(cur.name);
      cur = cur.target;
    } else if (cur.kind === "index") {
      if (!isRangeIndex(ctx, cur) && indexOpCall(ctx, cur) === null) {
        const tt = tyOf(ctx, cur.target);
        if (tt !== null && peelNullable(autoDeref(tt)).kind === "slice") {
          const sub = new Set<string>();
          originOf(ctx, cur.target, sub, false, walk);
          if (sub.size === 0) return ["temp"];
          return [...sub];
        }
      }
      path.length = 0;
      cur = cur.target;
    } else if (cur.kind === "own") {
      // D376：移交 NeedsDrop 的 own 产生语句级临时（Temp_stmt）；TrivialCopy / 视图多写的 own 属 W0203 空操作（对齐 D118）
      if (ownMoves(ctx, cur.inner)) return ["temp"];
      cur = cur.inner;
    } else if (cur.kind === "unwrap" || cur.kind === "deref") {
      cur = cur.inner;
    } else break;
  }
  if (cur.kind === "ident" || cur.kind === "self") {
    const nm = cur.kind === "self" ? "self" : cur.name;
    captureGuard(ctx, nm, cur.span);
    const b = lookup(ctx, nm);
    if (b === null) return null;
    if (!b.owned && b.lockSrc.size > 0) return [...b.lockSrc];
    if (b.isStatic === true) return ["static"];
    const suffix = path.length > 0 ? `:${path.join(".")}` : "";
    return [b.isParam ? `place:${b.name}@${b.seq}${suffix}` : `local:${b.name}@${b.seq}${suffix}`];
  }
  return ["temp"];
}


/** `placeRoots` 的出口形：绑定查不到按语句级临时值（`temp`） */
export function placeRootsOrTemp(ctx: OwnershipCtx, e: BcExpr, walk?: OriginWalk): string[] {
  return placeRoots(ctx, e, walk) ?? ["temp"];
}


// -------------------------------------------------------------------------
// C3.3 + P-38 规则 0 统一锁判定：
//   - FrozenByView（frozenHit）：任一存活绑定的 origin / lockSrc 存储命中，或 loan 命中 `loan:<b.name>@<b.seq>#<gen>`；
//   - MutBorrowed（exclusiveHit）：任一存活独占绑定（IsExclusiveView 或持独占捕获的闭包）的 origin 存储命中或 loan 命中。
// -------------------------------------------------------------------------

export function hostLockTokens(ctx: OwnershipCtx, host: BcExpr | null): Set<string> {
  const out = new Set<string>();
  if (host === null) return out;
  for (const t of placeRoots(ctx, host) ?? []) if (t !== "temp") out.add(t);
  if (isViewTy(ctx, tyOf(ctx, host))) {
    for (const t of originSet(ctx, host, true).org) out.add(t);
  }
  if (host.kind === "call" && host.callee.kind === "field") {
    for (const t of placeRoots(ctx, host.callee.target) ?? []) if (t !== "temp") out.add(t);
    if (isViewTy(ctx, tyOf(ctx, host.callee.target))) {
      for (const t of originSet(ctx, host.callee.target, true).org) out.add(t);
    }
  }
  return out;
}


export function originIsViewHandoff(ctx: OwnershipCtx, t: string, b: Binding): boolean {
  const inf = tokInfo(ctx, t);
  if (inf === null) return false;
  if (inf.path.length === 0) return pureViewTy(ctx, b.ty);
  let ty = b.ty;
  let sawPure = false;
  for (const seg of inf.path) {
    if (ty === null) return false;
    const ft = fieldType(ctx, ty, seg);
    if (ft === null) return false;
    if (pureViewTy(ctx, ft)) sawPure = true;
    else if (sawPure) return false;
    ty = ft;
  }
  return sawPure || pureViewTy(ctx, ty);
}


/** FlowImpl 查找键：按声明唯一身份键（unameOfKey(declKey) / implId#m / Owner.m / joined）；闭包值与局部绑定无具名目标（设计卡 FC-10） */
export function calleeKey(ctx: OwnershipCtx, call: Extract<BcExpr, { kind: "call" }>): string | null {
  const c = call.callee;
  if (c.kind === "ident") {
    if (c.src?.kind === "IdentExpr" && c.src.declKey !== undefined) {
      return unameOfKey(c.src.declKey);
    }
    const b = lookup(ctx, c.name);
    if (b !== null) return null;
    if (ctx.in.model.headKey !== undefined) {
      return unameOfKey(declKeyOfDecl(ctx.in.model.headKey, c.name));
    }
    return c.name;
  }
  if (c.kind === "field") {
    const rt = tyOf(ctx, c.target);
    if (rt === null) return null;
    const t = autoDeref(rt);
    // FC-D247-2（核对补充 #2）：与 builtinSig 共用 resolveBoundMethodSig——经 trait 约束解析到的抽象调用走 FlowContract 键，
    // 防止同名 blanket/固有 impl 劫持；仅由 blanket impl 提供（约束 trait 未声明）的方法照常落入 selectMethodSig
    if (resolveBoundMethodSig(ctx.in.model, rt, c.name, ctx.in.env.typeParamBounds) !== null) {
      return t.kind === "name" ? `${t.name}.${c.name}` : null;
    }
    const ms = selectMethodSig(ctx.in.model, rt, c.name);
    if (ms !== null) {
      const overrideKey = `${ms.ms.implId}#${c.name}`;
      if (ms.ms.viaDefault) {
        // 设计卡 FC-R2-7：已收获该 impl 覆写摘要时绝不落回默认体；所属模块未洁净收获（无法证实 .jn 未覆写）时返回 null 回退保守 FlowContract
        if (ctx.ledger.impls.has(overrideKey)) return overrideKey;
        if (ms.ms.modKey !== undefined && ctx.in.unharvestedModKeys?.has(ms.ms.modKey) === true) {
          return null;
        }
        const bar = ms.ms.implId.indexOf("|");
        if (bar > 0) return `${ms.ms.implId.slice(0, bar)}.${c.name}`;
      }
      return overrideKey;
    }
    if (t.kind === "name") return `${t.name}.${c.name}`;
  }
  if (c.kind === "opaque" && c.path !== null) {
    const joined = c.path.join(".");
    if (ctx.ledger.impls.has(joined) || ctx.in.model.sigs.has(joined)) return joined;
    if (c.path.length >= 2) {
      const owner = c.path[c.path.length - 2]!;
      const member = c.path[c.path.length - 1]!;
      const hit = assocFnCandidate(ctx.in.model, owner, member, call.implId);
      if (hit !== null) return `${hit.implId}#${member}`;
    }
  }
  return null;
}


/**
 * 调用点视图流应用（§3.7）：返回值 Origin 与 mut 去向吸收。
 * 直接调用用已分析的 FlowImpl，拿不到用 FlowContract；闭包值被调加 env 边。
 * 内建方法按 retView 标记：selfPlace → Place 边，selfIn → In 边。
 */
export function callApply(ctx: OwnershipCtx, call: Extract<BcExpr, { kind: "call" }>, walk?: OriginWalk): {
  result: Set<string>;
  resultLoan: Set<string>;
  dests: Map<string, Set<string>>;
  destLoans: Map<string, Set<string>>;
  sig: FnSig | null;
  selfInSig: boolean;
  /** 经 FlowContract 回退产出的令牌（无回退为空集，K1 §5.4 契约注明） */
  viaContract: Set<string>;
} {
  const result = new Set<string>();
  const resultLoan = new Set<string>();
  const dests = new Map<string, Set<string>>();
  const destLoans = new Map<string, Set<string>>();
  const viaContract = new Set<string>();
  const recv = call.callee.kind === "field" ? call.callee.target : null;
  const hit = builtinSig(ctx.in.model, call, ctx.in.env);
  let sig = hit?.sig ?? null;
  let closureTy: CoreType | null = null;
  // 函数值的签名现在能从绑定类型取出。捕获来源仍要记 env 边，否则 g() 把局部视图送出去时查不到。
  if (call.callee.kind === "ident") {
    const b = lookup(ctx, call.callee.name);
    if (b?.ty?.kind === "closure") closureTy = b.ty;
  }
  if (sig === null) {
    if (closureTy === null) closureTy = tyOf(ctx, call.callee);
    if (closureTy !== null && closureTy.kind === "closure") {
      const ct = closureTy;
      sig = {
        typeParams: [],
        params: ct.params.map((ty, i) => ({
          name: `p${i}`,
          isSelf: false,
          mode: ct.modes[i] ?? null,
          ty,
        })),
        ret: ct.ret,
      };
    }
  }
  const selfInSig = sig !== null && sig.params[0]?.isSelf === true;
  const argOf = (i: number): BcExpr | null => {
    if (i === 0 && selfInSig) return recv;
    const a = call.args[i - (selfInSig ? 1 : 0)];
    return a !== undefined ? a.expr : null;
  };
  const addArgLoan = (i: number, into: Set<string>): void => {
    const a = argOf(i);
    if (a === null) return;
    loanOf(ctx, a, into, walk);
  };
  const addDestLoan = (dname: string, i: number): void => {
    const s = destLoans.get(dname) ?? new Set<string>();
    addArgLoan(i, s);
    if (s.size > 0) destLoans.set(dname, s);
  };
  const mapTok = (t: "in" | "place" | "env" | "static", i: number): string[] => {
    if (t === "static") return ["static"];
    if (t === "env") {
      const c = call.callee;
      const isClo = c.kind === "closure" || ((c.kind === "ident" || c.kind === "self") && lookup(ctx, c.kind === "self" ? "self" : c.name)?.ty?.kind === "closure");
      const out = new Set<string>();
      if (isClo) originOf(ctx, c, out, false, walk);
      return [...out];
    }
    const a = argOf(i);
    if (a === null) return [];
    if (t === "in") {
      const p = sig !== null ? sig.params[i] : undefined;
      const pTy =
        p !== undefined && p.ty !== null && hit !== null && hit.substEnv.size > 0 ? subst(p.ty, hit.substEnv) : (p?.ty ?? null);
      const aTy = tyOf(ctx, a);
      if (pTy !== null && (toDyn(ctx, a) !== null || isViewTy(ctx, aTy))) {
        const out = new Set<string>();
        originOf(ctx, a, out, false, walk);
        return [...out];
      }
      if (
        aTy !== null &&
        !hasUnknown(ctx.in.model, aTy, ctx.fn.curTypeParams) &&
        !isViewTy(ctx, aTy) &&
        toDyn(ctx, a) === null &&
        !isDynTy(ctx, pTy)
      ) {
        return [];
      }
      return [...originSet(ctx, a, true, walk).org];
    }
    return placeRoots(ctx, a, walk) ?? [];
  };
  const apply = (t: "in" | "place" | "env" | "static", i: number, d: string): void => {
    if (t === "place" && sig?.isAsync !== true) {
      const argExpr = i === 0 && selfInSig ? recv : (call.args[i - (selfInSig ? 1 : 0)]?.expr ?? null);
      if (argExpr !== null && gcInvolves(ctx, argExpr)) {
        errGcView(ctx, 
          call.span,
          "禁止从 `gc` 托管对象或经 `gc` 路径的同步调用参数派生视图（next/03 §8.1、core/03 §3.7）",
        );
      }
    }
    const toks = mapTok(t, i);
    if (toks.length === 0) return;
    if (d === "ret") {
      for (const x of toks) result.add(x);
    } else {
      const s = dests.get(d) ?? new Set<string>();
      for (const x of toks) s.add(x);
      dests.set(d, s);
    }
  };
  if (hit !== null && hit.builtin !== null) {
    const rv = hit.builtin.retView;
    if (rv === "selfPlace") apply("place", 0, "ret");
    else if (rv === "selfIn") {
      apply("in", 0, "ret");
      addArgLoan(0, resultLoan);
    } else if (rv === "static") apply("static", -1, "ret");
    return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
  }
  if (sig === null) return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
  const key = calleeKey(ctx, call);
  const impl = key !== null ? ctx.ledger.impls.get(key) : undefined;
  if (impl !== undefined) {
    const applyTok = (t: string, d: string): void => {
      const inf = tokInfo(ctx, t);
      if (inf === null) return;
      if (inf.kind === "static") apply("static", -1, d);
      else if (inf.kind === "env") apply("env", -1, d);
      else if (inf.kind === "in" || inf.kind === "place") {
        const i = sig.params.findIndex((p) => p.name === inf.name);
        if (i >= 0) apply(inf.kind, i, d);
      }
    };
    const callRetTy = tyOf(ctx, call);
    if (callRetTy === null || isViewTy(ctx, callRetTy)) {
      for (const t of impl.ret) applyTok(t, "ret");
      for (const pname of impl.reborrowRet ?? []) {
        const i = sig.params.findIndex((p) => p.name === pname);
        if (i >= 0) addArgLoan(i, resultLoan);
      }
    }
    for (const [dname, toks] of impl.dests) {
      for (const t of toks) applyTok(t, dname);
    }
    for (const [dname, pnames] of impl.reborrowDests ?? []) {
      for (const pname of pnames) {
        const i = sig.params.findIndex((p) => p.name === pname);
        if (i >= 0) addDestLoan(dname, i);
      }
    }
    return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
  }
  // FlowContract：无 FlowImpl 的调用（函数值 / dyn / 泛型约束 / 无体外部声明 / SCC 兜底回退）——
  // 除 Origin 边外，按 P-38 保守规则将全部视图形参实参的 Loan（独占实参另含自身 loan）并入返回值与 mut 去向
  const recvTy = recv !== null ? tyOf(ctx, recv) : null;
  for (const edge of flowContractEdges(ctx.in.model, sig, {
    substEnv: hit?.substEnv,
    recvTy,
    callerTypeParams: ctx.fn.curTypeParams,
    callerViewParams: ctx.fn.viewParams,
    typeParamBounds: ctx.in.env.typeParamBounds,
    traitKey: hit?.traitKey,
    hasEnv: closureTy !== null,
  })) {
    apply(edge.kind, edge.paramIndex, edge.dest);
    if (edge.kind === "in") {
      if (edge.dest === "ret") addArgLoan(edge.paramIndex, resultLoan);
      else addDestLoan(edge.dest, edge.paramIndex);
    } else if (edge.kind === "env") {
      if (edge.dest === "ret") loanOf(ctx, call.callee, resultLoan, walk);
      else {
        const s = destLoans.get(edge.dest) ?? new Set<string>();
        loanOf(ctx, call.callee, s, walk);
        if (s.size > 0) destLoans.set(edge.dest, s);
      }
    }
  }
  for (const t of result) viaContract.add(t);
  for (const s of dests.values()) for (const t of s) viaContract.add(t);
  if (walk !== undefined && walk.via !== null) for (const t of viaContract) walk.via.add(t);
  return { result, resultLoan, dests, destLoans, sig, selfInSig, viaContract };
}


/**
 * 值 `e` 里的 guard 是从哪里取出来的（`Binding.guardSrc` 的求值）：`P.get()?` / `P.get_mut()?` 的 `P` 是词法可命名的主柄路径 → `owner`；
 * `P.weak().get()?` → `owner-weak`；`rcheck` 围栏取值（转换链有 `RcheckGuard`）→ `fence`；标识符取它绑定时记下的来源；
 * `own x` 透明；结构体 / 分配构造取各字段的并集；其余（弱柄、形参、容器元素、函数返回的 guard）→ `other`
 */
export function guardSources(ctx: OwnershipCtx, e: BcExpr): GuardSrc[] {
  const rg = e.src?.coerce?.find((c) => c.kind === "RcheckGuard");
  if (rg !== undefined && rg.kind === "RcheckGuard") {
    // `rcheck` 围栏取出的读 guard：锁住被借的清单根对象（根名由兼容判定记在转换上），存活期内对它的 own / drop / 覆写 / mut 静态报 E0202
    const root = lookup(ctx, rg.root);
    if (root === null) {
      // FC-1（锁侧）：根名在 decl_check 里已确认是当前作用域的绑定，这里查不到说明两边作用域不一致，是实现缺陷
      throw new Error(`内部错误：围栏 guard 的根 ${rg.root} 在所有权检查器里查不到（${e.span.file}:${e.span.startLine}）`);
    }
    // 所属围栏：由内向外第一个把这个根（同一声明序）列在清单里的围栏；找不到按最严水位处理（FC-1：一切外存 / 交出都判围栏外）
    let fenceSeq = Number.MAX_SAFE_INTEGER;
    for (let k = ctx.state.fences.length - 1; k >= 0; k--) {
      if (ctx.state.fences[k]!.rootSeqs.get(rg.root) === root.seq) { fenceSeq = ctx.state.fences[k]!.startSeq; break; }
    }
    return [{ kind: "fence", name: root.name, seq: root.seq, fields: rg.fields, fenceSeq }];
  }
  const typed = (): GuardSrc[] => (containsGuard(ctx.in.model, effTyOf(ctx, e)) ? [GUARD_OTHER] : []);
  switch (e.kind) {
    case "literal":
    case "interp":
    case "opaque":
    case "loop":
      return typed();
    case "own":
      return guardSources(ctx, e.inner);
    case "ident":
    case "self": {
      const b = lookup(ctx, e.kind === "self" ? "self" : e.name);
      if (b === null) return [];
      // 绑定上记着的来源优先（闭包变量的类型不含 guard，但值可以装着）
      if (b.guardSrc !== undefined) return [...b.guardSrc];
      return containsGuard(ctx.in.model, b.ty) ? [GUARD_OTHER] : [];
    }
    case "field":
      return mayCarryGuard(ctx, effTyOf(ctx, e)) ? guardSources(ctx, e.target) : [];
    case "index":
      if (indexOpCall(ctx, e) !== null) return typed();
      return mayCarryGuard(ctx, effTyOf(ctx, e)) ? guardSources(ctx, e.target) : [];
    case "struct":
    case "alloc":
      return e.fields.flatMap((f) => guardSources(ctx, f));
    case "arrlit":
      return [...e.items.flatMap((x) => guardSources(ctx, x)), ...(e.fill !== null ? guardSources(ctx, e.fill) : [])];
    case "stackalloc":
      return e.fill !== null && mayCarryGuard(ctx, effTyOf(ctx, e)) ? guardSources(ctx, e.fill) : [];
    case "seq":
      // 元组字面量（没有 `op`）与 `a ?? b` 的值是某个分量；其余算符的结果是新算出的普通值，不是 guard 的来源
      // （返工 m3，语料 E0345-N206：返回值已有类型错误时也不叠 W0201）
      return e.op === undefined || e.op === "??" ? e.exprs.flatMap((x) => guardSources(ctx, x)) : [];
    case "coalesce":
      // `left ?? return / break / continue`：结果是解包后的 left
      return guardSources(ctx, e.left);
    case "branch": {
      // 分支值是各臂尾值之一；臂内绑定可能已弹栈，优先取臂作用域内记下的来源。`catch` 成功直落时值是被尝试的表达式
      const arms = e.arms.flatMap((arm) => {
        const t = armTailExpr(arm);
        return t === null ? [] : (ctx.state.armOrg.get(t)?.guards ?? guardSources(ctx, t));
      });
      return e.fallthrough && mayCarryGuard(ctx, effTyOf(ctx, e)) ? [...arms, ...guardSources(ctx, e.cond)] : arms;
    }
    case "closure":
      // 闭包是一等载体：装着它捕获的 guard（结构设计卡 §2.4）
      return e.captures.flatMap((c) => {
        if (c.init !== null) return guardSources(ctx, c.init);
        return [...(lookup(ctx, c.name)?.guardSrc ?? [])];
      });
    case "call":
      // 枚举变体构造装着载荷里的 guard；其余调用的结果来源不可词法判定，但经 `own` 交给被调方的围栏 guard 可能被原样返回，
      // 一并算进结果的来源（比设计卡 §2.4 的“只按类型”更保守：`s.slot = idg(own g)`、`return pass(own v[i])` 的存出 / 返回处仍是 E0227）
      if (variantPayload(ctx, e.callee) !== null) return e.args.flatMap((a) => guardSources(ctx, a.expr));
      {
        const t = typed();
        if (t.length === 0) return t;
        const ownFence = e.args.filter((a) => a.mode === "own" || a.expr.kind === "own")
          .flatMap((a) => guardSources(ctx, a.expr)).filter((g) => g.kind === "fence");
        return ownFence.length > 0 ? [...t, ...ownFence] : t;
      }
    case "unwrap": {
      const call = e.inner;
      if (e.await !== true && call.kind === "call" && call.callee.kind === "field" && call.args.length === 0 &&
          (call.callee.name === "get" || call.callee.name === "get_mut")) {
        let recv = call.callee.target;
        let weak = false;
        if (recv.kind === "call" && recv.callee.kind === "field" && recv.callee.name === "weak" && recv.args.length === 0) {
          weak = true;
          recv = recv.callee.target;
        }
        const rt = tyOf(ctx, recv);
        const path = plainPath(ctx, recv);
        if (rt !== null && rt.kind === "name" && rt.name === HANDLE_OWN && path !== null) {
          const b = lookup(ctx, path.name);
          if (b !== null) return [{ kind: weak ? "owner-weak" : "owner", name: b.name, seq: b.seq, fields: path.fields }];
        }
        return [GUARD_OTHER];
      }
      return guardSources(ctx, e.inner);
    }
    case "unscopedOwn":
    case "const_block":
      // 值是 bool（is 的结果）或已折叠编译期常量，不携带 guard
      return [];
    case "deref":
      // P-28：`*g` 取出的是 guard 指向的 T，不是 guard 本身；T 里装着 guard 时才随 e 传递
      return mayCarryGuard(ctx, effTyOf(ctx, e)) ? guardSources(ctx, e.inner) : [];
    default: {
      // FC-2：新增的 BcExpr 变体必须在这里写明来源规则
      const _exhaustive: never = e;
      return _exhaustive;
    }
  }
}


/** 类型能不能装 guard：未知类型保守为能（FC-3）；闭包类型不写捕获清单，值可以装着 guard；其余按类型判 */
export function mayCarryGuard(ctx: OwnershipCtx, ty: CoreType | null): boolean {
  if (ty === null || hasUnknown(ctx.in.model, ty, ctx.fn.curTypeParams)) return true;
  if (ty.kind === "closure") return true;
  return containsGuard(ctx.in.model, ty);
}


/** `.await` 处仍存活的 guard 跨越挂起点留在续体帧里（next/05 §5.2）：W0201（每个 await 点一条，列出名字） */
export function noteAwaitWithGuards(ctx: OwnershipCtx, span: SourceSpan): void {
  const alive: string[] = [];
  for (const frame of ctx.state.stack) for (const b of frame) {
    if (b.state === "alive" && containsGuard(ctx.in.model, b.ty) && b.guardSrc?.some((g) => g.kind === "fence") !== true) alive.push(b.name);
  }
  if (alive.length === 0) return;
  warnGuard(ctx, span, `guard ${[...new Set(alive)].join("、")} 跨越 .await 存活于续体帧：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")`);
}


/** 臂 / 块尾值的 guard 来源，在臂内绑定还没弹栈时算好（与 `armOrg` 的来源令牌同一时机、同一张表） */
export function tailGuards(ctx: OwnershipCtx, e: BcExpr): GuardSrc[] {
  return guardSources(ctx, e);
}


/**
 * 值 `value` 离开当前位置：`toRet` = 经 `return`；否则是块尾值，`scopeStart` 是该块入口的声明序水位（块内局部的 `seq` ≥ 它）。
 * 含 guard 的值，按来源判：
 * - 来自局部主柄（`owner` / `owner-weak`，根是本函数的非形参局部，块尾时还要根声明在这个块内）→ **E0202**（P20-R5：主柄在出口先于 guard 死亡）；
 * - 经 `return` 带出、且来源不是 `rcheck`（那是 E0227）→ **W0201**（`@safe("…")` 消警）
 */
export function guardFlowOut(ctx: OwnershipCtx, value: BcExpr, span: SourceSpan, toRet: boolean, scopeStart: number, known?: readonly GuardSrc[]): void {
  if (!containsGuard(ctx.in.model, tyOf(ctx, value))) return;
  const srcs = known ?? guardSources(ctx, value);
  for (const src of srcs) {
    if (src.kind !== "owner" && src.kind !== "owner-weak") continue;
    // 根已不在栈上 = 声明在已弹栈的内层块里，此刻已析构；仍在栈上时：形参不算（走 §2.2 Deferred，W0201），块尾时根还得声明在这个块内
    const root = bindingAt(ctx, src.name, src.seq);
    if (root !== null && root.isParam) continue;
    if (root !== null && !toRet && src.seq < scopeStart) continue;
    const path = src.fields.length > 0 ? `${src.name}.${src.fields.join(".")}` : src.name;
    err(ctx, 
      E0202,
      span,
      `guard 取自局部主柄 ${path}，经${toRet ? " return " : "块尾"}带出后主柄在${toRet ? "函数" : "块"}出口先于 guard 析构（next/05 §3.5 第 5 条）；让 guard 在主柄之前用完，或改用形参 / 容器里的主柄`,
    );
    return;
  }
  if (toRet && srcs.length > 0 && !srcs.some((s) => s.kind === "fence")) {
    warnGuard(ctx, span, "guard 经 return 逃出函数：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe(\"申明寿命为什么安全\")");
  }
}
