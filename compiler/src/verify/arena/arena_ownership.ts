// ============================================================================
// verify/arena/arena_ownership —— Arena 族所有权与借用规则
//
// 规范依据：next/04 §4.1、§4.2、§4.7、§6.6；P-07 §3.3.2；P-35（2026-11-24 拍板，S2.3-1d 落地）。
// 承载规则：
//   - E0325：平凡 arena 对象内联数组视图/for 借用；整段可写切片 `arena(mut) []T` / `Origin={m}` 禁以 `mut` 交出；
//   - E0328：`get()` / `get_mut()` / `*s` 局部借用令牌 `Origin={b}` 派生视图逃出所在函数；
//   - E0202：同一函数内派生借用存活时对所属 `BumpArena` 重绑定 / `drop` / 覆写；
//   - W0306：局部可写切片绑定 `m = s.get_mut()?` 借出只读 `[]T` 视图（可由 `@safe` 消除）。
// ============================================================================

import type { CoreType } from "../../core/types.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { BcModule } from "../borrow_cfg/ir.ts";
import {
  ARENA_MUT,
  ARENA_MUT_SLICE,
  ARENA_READ,
  ARENA_SLICE,
  ARENA_STR,
  isArenaSentinel,
} from "../borrow_cfg/types.ts";

export const E0325 = "E0325_ARENA_BORROW_OF_TRIVIAL";
export const E0328 = "E0328_ARENA_VIEW_ESCAPES_CALL";
export const W0306 = "W0306_ARENA_MUT_SLICE_NARROWING";

/** 局部 arena 借用令牌前缀（Origin = {b}，逃出函数报 E0328 而非通用 E0207） */
export const ARENA_TOK_PREFIX = "arena_tok:";
/** 局部可写 arena 切片绑定 `val m = s.get_mut()?` 派生来源前缀（Origin = {m}，禁整段 `mut` 交出报 E0325） */
export const ARENA_MSLICE_PREFIX = "arena_mslice:";

const ARENA_FRESH_TAG = "fresh:";
const ARENA_BIND_TAG = "bind:";

/** 构造新鲜产出的局部 arena 借用令牌（尚未归属到具体绑定前，供 checkBind / checkAssign 盖戳） */
export function makeFreshArenaTok(tag: string): string {
  return `${ARENA_TOK_PREFIX}${ARENA_FRESH_TAG}${tag}`;
}

/** 构造新鲜产出的局部可写 arena 切片令牌（与 makeFreshArenaTok 逐源配对） */
export function makeFreshArenaMutSliceTok(tag: string): string {
  return `${ARENA_MSLICE_PREFIX}${ARENA_FRESH_TAG}${tag}`;
}

/** 拆出 arena 令牌尾部标志（规范顺序 `[!ro][!ef]`） */
function splitArenaTokSuffix(tok: string): {
  readonly bare: string;
  readonly ro: boolean;
  readonly ef: boolean;
  readonly suffix: string;
} {
  let bare = tok;
  let ro = false;
  let ef = false;
  for (;;) {
    if (bare.endsWith("!ef")) { ef = true; bare = bare.slice(0, -3); }
    else if (bare.endsWith("!ro")) { ro = true; bare = bare.slice(0, -3); }
    else break;
  }
  const suffix = `${ro ? "!ro" : ""}${ef ? "!ef" : ""}`;
  return { bare, ro, ef, suffix };
}

/**
 * 将新鲜 arena 守卫令牌盖戳为归属局部绑定 `ownerName@ownerSeq`（保留 `|<tag>` 供多 Arena 合流 S5 逐源配对，保留尾部 `[!ro][!ef]`）；
 * 已经带 `bind:` 前缀的令牌（从外层已有守卫派生）保持原宿主不变（设计卡 D304 / Q1 选 A）。
 */
export function stampArenaGuardOrigin(origin: Set<string>, ownerName: string, ownerSeq: number): void {
  const rewrites: [string, string][] = [];
  for (const tok of origin) {
    const { bare, suffix } = splitArenaTokSuffix(tok);
    if (bare.startsWith(`${ARENA_TOK_PREFIX}${ARENA_FRESH_TAG}`)) {
      const tag = bare.slice(ARENA_TOK_PREFIX.length + ARENA_FRESH_TAG.length);
      rewrites.push([tok, `${ARENA_TOK_PREFIX}${ARENA_BIND_TAG}${ownerName}@${ownerSeq}|${tag}${suffix}`]);
    } else if (bare.startsWith(`${ARENA_MSLICE_PREFIX}${ARENA_FRESH_TAG}`)) {
      const tag = bare.slice(ARENA_MSLICE_PREFIX.length + ARENA_FRESH_TAG.length);
      rewrites.push([tok, `${ARENA_MSLICE_PREFIX}${ARENA_BIND_TAG}${ownerName}@${ownerSeq}|${tag}${suffix}`]);
    }
  }
  for (const [oldTok, newTok] of rewrites) {
    origin.delete(oldTok);
    origin.add(newTok);
  }
}

/** 解析已归属到具体局部守卫绑定的 arena 令牌 `arena_tok:bind:<name>@<seq>|<tag>[!ro][!ef]`；新鲜或非 arena 令牌返回 null */
export function parseArenaGuardBind(
  tok: string,
): { readonly name: string; readonly seq: number; readonly ro: boolean; readonly ef: boolean } | null {
  const { bare, ro, ef } = splitArenaTokSuffix(tok);
  const prefix = `${ARENA_TOK_PREFIX}${ARENA_BIND_TAG}`;
  if (!bare.startsWith(prefix)) return null;
  const rest = bare.slice(prefix.length);
  const bar = rest.indexOf("|");
  const head = bar < 0 ? rest : rest.slice(0, bar);
  const at = head.lastIndexOf("@");
  if (at < 0) return null;
  const seq = Number(head.slice(at + 1));
  if (!Number.isFinite(seq)) return null;
  return { name: head.slice(0, at), seq, ro, ef };
}

export function isArenaTokOrigin(tok: string): boolean {
  return splitArenaTokSuffix(tok).bare.startsWith(ARENA_TOK_PREFIX);
}

export function isArenaMutSliceOrigin(tok: string): boolean {
  return splitArenaTokSuffix(tok).bare.startsWith(ARENA_MSLICE_PREFIX);
}

export function isArenaPtrType(ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && isArenaSentinel(ty.name);
}

export function isArenaMutSliceType(ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && ty.name === ARENA_MUT_SLICE;
}

export function isArenaMutRefType(ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && ty.name === ARENA_MUT;
}

export function isArenaReadRefType(ty: CoreType | null): boolean {
  return ty !== null && ty.kind === "name" && (ty.name === ARENA_READ || ty.name === ARENA_SLICE || ty.name === ARENA_STR);
}

/**
 * 类型是否本身是或传递包含 arena 胖指针：
 * 覆盖直接 `arena ...`、结构体字段、枚举载荷、元组、数组、可空、容器实参等。
 */
export function containsArenaPtr(
  model: BcModule,
  ty: CoreType | null,
  seen: Set<string> = new Set(),
): boolean {
  if (ty === null) return false;
  switch (ty.kind) {
    case "unknown":
    case "slice":
    case "closure":
      return false;
    case "star":
    case "nullable":
      return containsArenaPtr(model, ty.inner, seen);
    case "array":
      return containsArenaPtr(model, ty.elem, seen);
    case "tuple":
      return ty.items.some((t) => containsArenaPtr(model, t, seen));
    case "name": {
      if (isArenaSentinel(ty.name)) return true;
      if (ty.args.some((a) => containsArenaPtr(model, a, seen))) return true;
      if (seen.has(ty.name)) return false;
      const st = model.structs.get(ty.name);
      if (st !== undefined) {
        seen.add(ty.name);
        const r = st.fields.some((f) => containsArenaPtr(model, f.ty, seen));
        seen.delete(ty.name);
        return r;
      }
      const en = model.enums.get(ty.name);
      if (en !== undefined) {
        seen.add(ty.name);
        const r = en.variants.some((v) => v.payload.some((t) => containsArenaPtr(model, t, seen)));
        seen.delete(ty.name);
        return r;
      }
      return false;
    }
  }
}

export type ArenaDiagEmit = (code: string, span: SourceSpan, message: string) => void;

/** `E0328`：从 arena 派生的视图经返回或 `mut` 去向逃出所在函数 */
export function emitArenaViewEscape(
  emit: ArenaDiagEmit,
  span: SourceSpan,
  way: "return" | "mut_dest",
): void {
  const detail = way === "return" ? "经 `return` 返回" : "写入比当前函数更长寿的 `mut` 位置";
  emit(
    E0328,
    span,
    `从 arena 借用绑定（\`get()\` / \`get_mut()\`）派生的视图是局部令牌，不能${detail}逃出所在函数（next/04 §4.2）；请返回 \`arena T\` / \`arena str\` / \`arena []T\` 胖指针或复制为拥有值`,
  );
}

/** `E0325`（整段可写切片 `mut` 禁令，next/04 §6.6） */
export function emitArenaMutSlicePassForbidden(
  emit: ArenaDiagEmit,
  span: SourceSpan,
  way: "mut_arg" | "mut_self" | "mut_capture",
): void {
  const detail =
    way === "mut_arg"
      ? "作为 `mut` 实参交出"
      : way === "mut_self"
        ? "调用整段 `mut self` 方法"
        : "被闭包以 `mut` 捕获";
  emit(
    E0325,
    span,
    `整段可写 arena 切片（\`s.get_mut()?\` 及其派生 \`[]T\` 位置）严禁${detail}（next/04 §4.2、§6.6）；请改传 \`arena(mut) []T\` 胖指针，或对单元素 \`m[i]\` / \`s.at(i)\` 做 \`mut\` 借用`,
  );
}

/** `E0325`（平凡 arena 对象禁取视图/借用，next/04 §4.2） */
export function emitArenaTrivialBorrowForbidden(
  emit: ArenaDiagEmit,
  span: SourceSpan,
  detail: string,
): void {
  emit(
    E0325,
    span,
    `不能从平凡 arena 对象${detail}（平凡 arena 对象只支持按位复制读与单次写，禁止取内联数组视图或借用，next/04 §4.2）`,
  );
}

/** `W0306`（局部可写切片绑定 `m = s.get_mut()?` 借出只读 `[]T` 视图） */
export function emitArenaMutSliceReadonlyView(
  emit: ArenaDiagEmit,
  span: SourceSpan,
  where: string,
): void {
  emit(
    W0306,
    span,
    `从可写 arena 切片借用绑定${where}借出只读 \`[]T\` 视图（不排除其他可写副本并发写入；确认安全请加 \`@safe("...")\`，next/04 §6.6）`,
  );
}
