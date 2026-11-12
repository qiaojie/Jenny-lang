// ============================================================================
// verify/handle_builtins —— 句柄内建方法闭集（S2.2-1，next/05 §1.4、§2.2、§2.3）
//
// 真值源是 next/10 表 4 的阶段 2 行（`handle(own) T` / `handle T`），由 `builtin-sync` 导出为生成物 `STAGE2_HANDLE_METHODS`
// （S2.2-1 返工 m1）；本模块只按宿主分桶，不手写任何方法名。句柄不自动脱壳（P-20 裁定 4）：除这两张表之外，句柄上没有任何成员。
// ============================================================================

import { STAGE2_HANDLE_METHODS } from "../sema/builtins.gen.ts";

/** 返回形态：`weak` = 弱柄 `handle T`；`guard` / `guard_mut` = `borrow T` / `borrow(mut) T` 加错误通道 `! HandleError`；`bool` */
export type HandleRet = "weak" | "guard" | "guard_mut" | "bool";

export interface HandleMethod {
  readonly name: string;
  readonly ret: HandleRet;
  /** 额外实参（只有弱柄 `eq(self, other: handle T)` 带一个同型实参） */
  readonly otherArg: boolean;
}

const bucket = (host: "handle(own) T" | "handle T"): readonly HandleMethod[] =>
  STAGE2_HANDLE_METHODS.filter((m) => m.host === host).map((m) => ({ name: m.name, ret: m.ret, otherArg: m.otherArg }));

/** `handle(own) T`（主柄）的内建方法 */
export const OWNER_HANDLE_METHODS: readonly HandleMethod[] = bucket("handle(own) T");

/** `handle T`（弱柄）的内建方法 */
export const WEAK_HANDLE_METHODS: readonly HandleMethod[] = bucket("handle T");
