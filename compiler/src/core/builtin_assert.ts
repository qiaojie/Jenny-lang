// ============================================================================
// core/builtin_assert —— 内建 `assert(c)` 的单一中立判定入口（台账 D268）
//
// 规范依据：surface/02 §2 测试区补充规则（2026-11-26 用户裁定 + 决策 Q1 选 A）。
// 依赖边界：只依赖 `core/ast.ts`（严禁 import `verify/` 或 `sema/`）。
// 消费方：`verify/decl_check/call_sig.ts`、`verify/decl_check/check.ts`、
//         `backend/js/gen.ts`、`backend/js/arena_elide.ts`。
// ============================================================================

import type { CallExpr, Expr } from "./ast.ts";

/**
 * 判定调用 `call` 是否指向内建 `assert(c)`（测试区内建，暂保留 `.jn` 未遮蔽时的驱动测试兼容，见台账 D269）。
 *
 * 只有当被调者为裸标识符 `"assert"`、不指向局部绑定（`!isLocal`）、且名字解析未将其决议到任何
 * 用户声明（本模块 / 配对蓝图声明或成员导入，即 `declKey === undefined`）时返回 `true`。
 */
export function isBuiltinAssertCall(call: CallExpr, isLocal: boolean): boolean {
  const callee: Expr = call.callee;
  return callee.kind === "IdentExpr" && callee.name === "assert" && !isLocal && callee.declKey === undefined;
}
