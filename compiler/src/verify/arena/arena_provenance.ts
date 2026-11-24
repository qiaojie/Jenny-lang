// ============================================================================
// verify/arena/arena_provenance —— P-35 R4 局部 BumpArena 溯源与 E0322 纯函数模块
//
// 设计卡方案 (a)（零平行状态表、零模块级可变状态，E37 安全）：
//   - 直接复用 `ownership_checker.ts` 现有 `Binding.arenaDomainSrc`（附 `r4Locals`）；
//   - R4 来源封闭：仅限当前函数局部 `val`/`var` 绑定的 `BumpArena`（非形参，`own` 形参与宿主字段不纳入）；
//   - R4 传播封闭：仅经直接产物（`new arena(a)` / `a.alloc_str` / `a.alloc_slice*` / `a.empty_slice`）、
//     局部绑定复制/重赋值与局部 struct/元组/数组字面量字段传播（不跨 `at()` / 子切片 / 用户调用 / `Vec.push`）；
//   - 移出豁免：按“局部 `BumpArena` 在函数出口是否必然析构”判定——函数体内存在任意对该绑定的
//     `own` 移出（含外存之后的 `return Doc { arena: own a, ... }`、`own a` 实参、存入外部字段等）即豁免 `E0322`。
// ============================================================================

import type { CoreType } from "../../core/types.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { armTailExpr, type BcExpr, type BcFn, type BcStmt } from "../borrow_cfg/ir.ts";
import type { ArenaDiagEmit } from "./arena_ownership.ts";

export const E0322 = "E0322_ARENA_REF_OUTLIVES_DOMAIN";

export interface R4LocalArena {
  readonly name: string;
  readonly seq: number;
}

export interface ArenaDomainSource {
  readonly name: string;
  readonly seq: number;
  readonly fields: readonly string[];
  /** R4 封闭局部 `val`/`var` `BumpArena` 来源集合（仅经直接产物 + 局部绑定 + 局部复合字面量字段传播） */
  readonly r4Locals?: readonly R4LocalArena[];
}

export interface R4LookupBinding {
  readonly name: string;
  readonly seq: number;
  readonly isParam: boolean;
  readonly ty: CoreType | null;
  readonly arenaDomainSrc?: ArenaDomainSource;
}

const BUMP_ARENA_ALLOC_METHODS: ReadonlySet<string> = new Set([
  "alloc_str",
  "alloc_slice",
  "alloc_slice_fill",
  "alloc_slice_mut",
  "empty_slice",
]);

function dedupLocals(list: readonly R4LocalArena[]): readonly R4LocalArena[] {
  if (list.length <= 1) return list;
  const seen = new Set<number>();
  const out: R4LocalArena[] = [];
  for (const x of list) {
    if (!seen.has(x.seq)) {
      seen.add(x.seq);
      out.push(x);
    }
  }
  return out;
}

/**
 * R4 整函数移出豁免扫描：收集函数体内存在任意 `own` 移出当前函数的 `BumpArena` 绑定名。
 * - `drop a` 在 IR 中是 `{ kind: "own", drop: true }`，销毁而非移出，不计入移出豁免；
 * - 若移入另一个局部绑定（如 `val d = Doc { arena: own a, root: p }`），仅当该局部绑定最终也移出函数时才豁免，
 *   避免 `val a2 = own a` 仍在函数出口析构时漏报 `E0322`。
 */
export function collectMovedOutLocalArenas(fn: BcFn): ReadonlySet<string> {
  const paramNames = new Set(fn.params.map((p) => p.name));
  const directlyMovedOut = new Set<string>();
  const holds = new Map<string, Set<string>>();

  const recordMove = (name: string, localDest: string | null): void => {
    if (localDest === null) {
      directlyMovedOut.add(name);
    } else {
      let s = holds.get(localDest);
      if (s === undefined) {
        s = new Set<string>();
        holds.set(localDest, s);
      }
      s.add(name);
    }
  };

  const walkExpr = (e: BcExpr | null | undefined, localDest: string | null): void => {
    if (e === null || e === undefined) return;
    switch (e.kind) {
      case "own": {
        if (e.drop === true) return;
        let cur: BcExpr = e.inner;
        while (cur.kind === "own" && cur.drop !== true) cur = cur.inner;
        if (cur.kind === "ident") recordMove(cur.name, localDest);
        walkExpr(e.inner, localDest);
        return;
      }
      case "unwrap":
      case "deref":
      case "unscopedOwn":
        walkExpr(e.inner, localDest);
        return;
      case "coalesce":
        walkExpr(e.left, localDest);
        if (e.value !== null) walkExpr(e.value, e.form === "return" ? null : localDest);
        return;
      case "field":
        walkExpr(e.target, localDest);
        return;
      case "index":
        walkExpr(e.target, localDest);
        walkExpr(e.index, null);
        return;
      case "call":
        walkExpr(e.callee, null);
        for (const a of e.args) {
          if (a.mode === "own" && a.expr.kind === "ident") recordMove(a.expr.name, null);
          walkExpr(a.expr, null);
        }
        return;
      case "struct":
      case "alloc":
        for (const f of e.fields) walkExpr(f, localDest);
        return;
      case "arrlit":
        for (const it of e.items) walkExpr(it, localDest);
        walkExpr(e.fill, localDest);
        walkExpr(e.len, null);
        return;
      case "seq":
        for (const x of e.exprs) walkExpr(x, localDest);
        return;
      case "branch":
        walkExpr(e.cond, null);
        for (const arm of e.arms) {
          for (let i = 0; i < arm.length; i++) {
            const st = arm[i]!;
            const isTail = i === arm.length - 1 && st.kind === "expr";
            if (isTail) walkExpr(st.expr, localDest);
            else walkStmt(st);
          }
        }
        return;
      case "loop":
        walkExpr(e.cond, null);
        walkExpr(e.iter, null);
        for (const st of e.body) walkStmt(st);
        return;
      case "closure":
        for (const c of e.captures) {
          if (c.mode === "own" && c.init === null) recordMove(c.name, localDest);
          walkExpr(c.init, localDest);
        }
        for (const st of e.body) walkStmt(st);
        return;
      case "stackalloc":
        walkExpr(e.len, null);
        walkExpr(e.fill, localDest);
        return;
      default:
        return;
    }
  };

  const walkStmt = (st: BcStmt): void => {
    switch (st.kind) {
      case "bind":
        if (st.consuming && st.init.kind === "ident") recordMove(st.init.name, st.name);
        walkExpr(st.init, st.name);
        return;
      case "assign": {
        if (st.placeCall !== undefined) walkExpr(st.placeCall.recv, null);
        for (const ix of st.indexes) walkExpr(ix, null);
        const dest =
          st.placeCall !== undefined || st.deref === true || paramNames.has(st.base)
            ? null
            : st.base;
        walkExpr(st.value, dest);
        return;
      }
      case "return":
      case "raise":
        walkExpr(st.value, null);
        return;
      case "expr":
        walkExpr(st.expr, null);
        return;
      case "block":
        for (const sub of st.stmts) walkStmt(sub);
        return;
      case "fence":
        for (const sub of st.body) walkStmt(sub);
        return;
      default:
        return;
    }
  };

  walkStmt(fn.body);

  // 传递闭包：若局部变量持有某局部 BumpArena 且该局部变量最终移出函数，则该 BumpArena 也豁免
  const moved = new Set<string>(directlyMovedOut);
  const queue = [...directlyMovedOut];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    const children = holds.get(cur);
    if (children === undefined) continue;
    for (const ch of children) {
      if (!moved.has(ch)) {
        moved.add(ch);
        queue.push(ch);
      }
    }
  }
  return moved;
}

/**
 * R4 严格封闭局部溯源：仅追踪当前函数局部 `val`/`var` 绑定 `BumpArena`（非形参、非宿主字段）
 * 的直接产物，且仅经局部绑定复制/重赋值与局部 struct/元组/数组字面量字段传播。
 * 不经 `at()`、子切片、用户函数调用或容器元素传播。
 */
export function r4LocalSourcesOfExpr(
  e: BcExpr,
  lookup: (name: string) => R4LookupBinding | null,
  tyOf: (e: BcExpr) => CoreType | null,
): readonly R4LocalArena[] {
  switch (e.kind) {
    case "ident":
    case "self": {
      const b = lookup(e.kind === "self" ? "self" : e.name);
      return b?.arenaDomainSrc?.r4Locals ?? [];
    }
    case "own":
    case "unwrap":
      return r4LocalSourcesOfExpr(e.inner, lookup, tyOf);
    case "seq": {
      if (e.src?.kind === "NewExpr" && e.src.head.ctor === "arena" && e.src.head.arena !== null) {
        const b = lookup(e.src.head.arena);
        if (b !== null && !b.isParam) return [{ name: b.name, seq: b.seq }];
      }
      if (e.src?.kind === "TupleExpr") {
        const out: R4LocalArena[] = [];
        for (const item of e.exprs) out.push(...r4LocalSourcesOfExpr(item, lookup, tyOf));
        return dedupLocals(out);
      }
      if (e.exprs.length === 1) return r4LocalSourcesOfExpr(e.exprs[0]!, lookup, tyOf);
      return [];
    }
    case "call": {
      if (e.callee.kind !== "field") return [];
      const recv = e.callee.target;
      if (recv.kind !== "ident") return [];
      const rt = tyOf(recv);
      if (rt !== null && rt.kind === "name" && rt.name === "BumpArena" && BUMP_ARENA_ALLOC_METHODS.has(e.callee.name)) {
        const b = lookup(recv.name);
        if (b !== null && !b.isParam) return [{ name: b.name, seq: b.seq }];
      }
      return [];
    }
    case "struct":
    case "alloc": {
      const out: R4LocalArena[] = [];
      for (const f of e.fields) out.push(...r4LocalSourcesOfExpr(f, lookup, tyOf));
      return dedupLocals(out);
    }
    case "arrlit": {
      const out: R4LocalArena[] = [];
      for (const it of e.items) out.push(...r4LocalSourcesOfExpr(it, lookup, tyOf));
      if (e.fill !== null) out.push(...r4LocalSourcesOfExpr(e.fill, lookup, tyOf));
      return dedupLocals(out);
    }
    case "branch": {
      const out: R4LocalArena[] = [];
      for (const arm of e.arms) {
        const tail = armTailExpr(arm);
        if (tail !== null) out.push(...r4LocalSourcesOfExpr(tail, lookup, tyOf));
      }
      return dedupLocals(out);
    }
    default:
      return [];
  }
}

/**
 * 若表达式携带来自当前函数局部 `val`/`var` `BumpArena` 且全程未被 `own` 移出的产物，则报 `E0322`（`@safe` 不可豁免）。
 */
export function emitLocalArenaEscapeIfUnmoved(
  emit: ArenaDiagEmit,
  span: SourceSpan,
  way: "return" | "store" | "closure",
  locals: readonly R4LocalArena[],
  movedOutNames: ReadonlySet<string>,
): boolean {
  const doomed = locals.filter((loc) => !movedOutNames.has(loc.name));
  if (doomed.length === 0) return false;
  const names = doomed.map((d) => `\`${d.name}\``).join("、");
  const detail =
    way === "return"
      ? "经 `return` 离开当前函数"
      : way === "store"
        ? "存入比当前函数更长寿的位置"
        : "被逃逸闭包捕获";
  emit(
    E0322,
    span,
    `局部 \`BumpArena\` ${names} 在当前函数出口必然销毁，其分配的 \`arena\` 指针（或含它的复合值）不能${detail}（\`@safe\` 不可豁免，next/04 §4.7）；请将 \`own ${doomed[0]!.name}\` 一并打包返回或移交`,
  );
  return true;
}
