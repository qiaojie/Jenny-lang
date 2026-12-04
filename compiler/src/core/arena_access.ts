// ============================================================================
// core/arena_access —— Arena 胖指针类型谓词、`get()?` 借用/复制位分类与间接路径查找
//
// 规范依据：next/04 §4.1、§4.2、§6.5、§6.6；P-35 Q8 / Q11 / Q12 / Q14 / 附录 F E-m1。
// 依赖边界：只依赖 `core/ast.ts`（严禁 import `verify/` 或 `sema/`）；类型查询与别名展开均通过回调注入。
// 消费方：`verify/arena/arena_typing.ts`、`verify/ownership_checker.ts`、`backend/js/gen.ts`、`backend/js/arena_emit.ts`。
// ============================================================================

import type { CallExpr, Expr, TypeExpr, ValStmt, VarStmt } from "./ast.ts";

export type ArenaRefType = Extract<TypeExpr, { kind: "TypeRef" }> & {
  readonly ctor: "arena";
};

/** 7 类规范 Arena 运行期访问原语（与设计卡 §2.9 对齐） */
export type ArenaOpKind =
  | "read_field"
  | "read_copy"
  | "borrow_read_obj"
  | "borrow_read_slice"
  | "borrow_mut_obj"
  | "borrow_mut_slice"
  | "write_single";

export type ArenaGetMethod = "get" | "get_opt" | "get_mut";

/**
 * `get()` / `get_opt()` / `get_mut()` 调用在父语境下的精确角色（R3 方案 (a) 单一真值源）：
 * - `local_bind_read`：单对象直接 `val` 局部只读借用绑定 `val r = p.get()?` / `val r: T = p.get()?`（登记 `active_reads` + `KR`）
 * - `local_bind_mut`：局部可写借用绑定 `val/var g = p.get_mut()?` 或 `val/var m = s.get_mut()?`（或 `PlaceCall` 临时可写守卫）
 * - `ro_arg`：只读实参 `foo(p.get()?)`（调用期登记 `active_reads` + `KR`，返回即释）
 * - `method_recv`：方法接收者 `p.get()?.m(...)` / `p.get_mut()?.m(...)`（调用期登记侧表 + `KR`，返回即释）
 * - `view_borrow`：切片/字符串视图借用 `s.get()?` / `s.get_opt()`（登记 `active_slice_reads` + `KR`）
 * - `copy_slot`：单对象整值复制槽位（`return p.get()?`、`S { f: p.get()? }`、`var r = p.get()?`、`opt ?? p.get()?`、`p.get_opt()` 等；过域校验与 `active_muts` 冲突检查后按位复制立即结束临时借用，不留存 `active_reads`）
 */
export type ArenaGetRole =
  | "local_bind_read"
  | "local_bind_mut"
  | "ro_arg"
  | "method_recv"
  | "view_borrow"
  | "copy_slot";

export type ArenaGetParent =
  | { readonly kind: "ValStmt"; readonly stmt: ValStmt }
  | { readonly kind: "VarStmt"; readonly stmt: VarStmt }
  | { readonly kind: "CallArg"; readonly mode: "mut" | "own" | null }
  | { readonly kind: "MethodRecv" }
  | { readonly kind: "Other" };

export interface MatchedArenaBorrowCall {
  readonly method: ArenaGetMethod;
  readonly recv: Expr;
  readonly recvTy: ArenaRefType;
  readonly unwrapped: boolean;
  readonly callExpr: CallExpr;
}

export interface ClassifiedArenaGet {
  readonly call: MatchedArenaBorrowCall;
  readonly role: ArenaGetRole;
}

/** 是否为 `arena` 引用构造器（P-35 已移除品牌） */
export function isArenaRef(t: TypeExpr | null | undefined): t is ArenaRefType {
  return t !== null && t !== undefined && t.kind === "TypeRef" && t.ctor === "arena";
}

export function isArenaMut(t: ArenaRefType): boolean {
  return t.params.includes("mut");
}

function defaultExpand(t: TypeExpr | null): TypeExpr | null {
  return t;
}

export function isArenaStrType(
  t: ArenaRefType,
  expandAlias: (x: TypeExpr | null) => TypeExpr | null = defaultExpand,
): boolean {
  const inn = expandAlias(t.inner) ?? t.inner;
  return inn.kind === "TypeName" && inn.path.length === 1 && inn.path[0] === "str";
}

export function isArenaSliceType(
  t: ArenaRefType,
  expandAlias: (x: TypeExpr | null) => TypeExpr | null = defaultExpand,
): boolean {
  const inn = expandAlias(t.inner) ?? t.inner;
  return inn.kind === "TypeSlice" && !inn.mutable;
}

export function isArenaViewPtrType(
  t: ArenaRefType,
  expandAlias: (x: TypeExpr | null) => TypeExpr | null = defaultExpand,
): boolean {
  return isArenaStrType(t, expandAlias) || isArenaSliceType(t, expandAlias);
}

/**
 * 识别 `recv.get()?` / `recv.get_opt()` / `recv.get_mut()?`（及其未解包形式 `recv.get()` / `recv.get_mut()`）。
 * 注：Core AST 去糖时 `GroupExpr` 已剥除并仅留透明标记 `grouped?: true`（台账 D12），本函数自然对括号透明。
 */
export function matchArenaBorrowCall(
  e: Expr,
  resolveType: (x: Expr) => TypeExpr | null,
): MatchedArenaBorrowCall | null {
  const unwrapped = e.kind === "PropagateExpr";
  const inner = unwrapped ? e.inner : e;
  if (inner.kind !== "CallExpr" || inner.callee.kind !== "FieldExpr" || inner.args.length !== 0) {
    return null;
  }
  const m = inner.callee.name;
  if (m !== "get" && m !== "get_opt" && m !== "get_mut") return null;
  const rt = resolveType(inner.callee.target);
  if (!isArenaRef(rt)) return null;
  return {
    method: m,
    recv: inner.callee.target,
    recvTy: rt,
    unwrapped,
    callExpr: inner,
  };
}

/** 剥除单层或多层 `OwnExpr`（对齐 core/02 §2.1 / D114：平凡临时值多写的 `own` 为空操作） */
export function peelOwnExpr(e: Expr): Expr {
  let cur = e;
  while (cur.kind === "OwnExpr") cur = cur.inner;
  return cur;
}

/**
 * 按“父 Core 节点 + 子表达式”唯一判定 `get()` / `get_opt()` / `get_mut()` 的角色（R3 方案 (a)）。
 *
 * 五种边界形态（设计卡 §2.5）：
 * 1. `val r: T = p.get()?` → `local_bind_read`（借用位）
 * 2. `var r = p.get()?` → `copy_slot`（复制位；可变局部槽禁存只读借用守卫）
 * 3. `val r = own p.get()?` → `local_bind_read`（D114 空操作 `own` 剥除后同 `val r = p.get()?`）
 * 4. 带括号写法 `(p.get()?)` → 与无括号等价（D12 括号透明，`core/lower.ts` 已剥除 `GroupExpr`）
 * 5. `??` 右侧 `opt ?? p.get()?` → 父节点为 `Other`，单对象归 `copy_slot`（切片/串归 `view_borrow`）
 */
export function classifyArenaGetRole(
  parent: ArenaGetParent,
  e: Expr,
  resolveType: (x: Expr) => TypeExpr | null,
  expandAlias: (x: TypeExpr | null) => TypeExpr | null = defaultExpand,
): ClassifiedArenaGet | null {
  const target =
    parent.kind === "ValStmt" || parent.kind === "VarStmt" || parent.kind === "CallArg"
      ? peelOwnExpr(e)
      : e;
  const call = matchArenaBorrowCall(target, resolveType);
  if (call === null) return null;

  const isViewPtr = isArenaViewPtrType(call.recvTy, expandAlias);

  // 切片/字符串接收者（arena str / arena []T / arena(mut) []T）：
  // get_mut() 产出可写切片局部绑定，get()/get_opt() 恒产出视图借用（登记 active_slice_reads + KR）。
  if (isViewPtr) {
    if (call.method === "get_mut") {
      return { call, role: "local_bind_mut" };
    }
    return { call, role: "view_borrow" };
  }

  // 单对象接收者（arena T / arena(mut) T）：
  if (call.method === "get_opt") {
    return { call, role: "copy_slot" };
  }
  if (call.method === "get_mut") {
    if (parent.kind === "MethodRecv") return { call, role: "method_recv" };
    return { call, role: "local_bind_mut" };
  }

  // 单对象 `p.get()`：未带 `?` 时返回 `T ! ArenaError` 结果值，按结果值/复制位处理；
  // 带 `?` 时按封闭借用位置（Q12 / Q14 / 附录 F E-m1）分流：
  if (!call.unwrapped) {
    return { call, role: "copy_slot" };
  }
  switch (parent.kind) {
    case "ValStmt":
      return parent.stmt.pattern.kind === "PatternBinding"
        ? { call, role: "local_bind_read" }
        : { call, role: "copy_slot" };
    case "VarStmt":
      return { call, role: "copy_slot" };
    case "CallArg":
      return parent.mode === null
        ? { call, role: "ro_arg" }
        : { call, role: "copy_slot" };
    case "MethodRecv":
      return { call, role: "method_recv" };
    case "Other":
      return { call, role: "copy_slot" };
  }
}

/**
 * 沿表达式位置路径（`FieldExpr` / `IndexExpr` / `UnaryExpr("*")`）查找距叶最近的 `arena` 间接。
 * 仅当路径实际穿过某层 `arena` 解引用/字段/下标时返回该 `ArenaRefType`；裸变量 `p` 本身返回 `null`。
 * 类型查询与别名展开由调用方经 `resolveType` 回调注入，保持 `core/` 零 `verify/` 依赖。
 */
export function lastArenaIndirectionInExpr(
  e: Expr,
  resolveType: (x: Expr) => TypeExpr | null,
): ArenaRefType | null {
  let cur: Expr = e;
  for (;;) {
    if (cur.kind === "UnaryExpr" && cur.op === "*") {
      const ot = resolveType(cur.operand);
      if (isArenaRef(ot)) return ot;
      cur = cur.operand;
      continue;
    }
    if (cur.kind === "FieldExpr") {
      const tt = resolveType(cur.target);
      if (isArenaRef(tt)) return tt;
      cur = cur.target;
      continue;
    }
    if (cur.kind === "IndexExpr") {
      const tt = resolveType(cur.target);
      if (isArenaRef(tt)) return tt;
      cur = cur.target;
      continue;
    }
    return null;
  }
}
