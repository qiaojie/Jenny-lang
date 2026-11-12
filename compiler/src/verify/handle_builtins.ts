// ============================================================================
// verify/handle_builtins —— 句柄内建方法闭集（S2.2-1，next/05 §1.4、§2.2、§2.3）
//
// 真值源是 next/10 表 4 的阶段 2 行（`handle(own) T` / `handle T`）。`builtin-sync` 只导出阶段 1 条目，所以检查器在这里持一张闭集表，
// 由 `tests/builtins/run_tests.ts` 对照 next/10 的阶段 2 行逐项校验（名字、主柄 / 弱柄归属、返回形态），表与登记不一致时测试变红。
// 句柄不自动脱壳（P20-R4）：除这张表之外，句柄上没有任何成员。
// ============================================================================

/** 返回形态：`weak` = 弱柄 `handle T`；`guard` / `guard_mut` = `borrow T` / `borrow(mut) T` 加错误通道 `! HandleError`；`bool` */
export type HandleRet = "weak" | "guard" | "guard_mut" | "bool";

export interface HandleMethod {
  readonly name: string;
  readonly ret: HandleRet;
  /** 额外实参（只有弱柄 `eq(self, other: handle T)` 带一个同型实参） */
  readonly otherArg: boolean;
}

/** `handle(own) T`（主柄）的内建方法：next/10 表 4 的 `weak` / `get` / `get_mut` / `is_borrowed` */
export const OWNER_HANDLE_METHODS: readonly HandleMethod[] = [
  { name: "weak", ret: "weak", otherArg: false },
  { name: "get", ret: "guard", otherArg: false },
  { name: "get_mut", ret: "guard_mut", otherArg: false },
  { name: "is_borrowed", ret: "bool", otherArg: false },
];

/** `handle T`（弱柄）的内建方法：`get` / `get_mut` / `is_borrowed` / `eq`（C15 规范化判等，`==` 的方法形态） */
export const WEAK_HANDLE_METHODS: readonly HandleMethod[] = [
  { name: "get", ret: "guard", otherArg: false },
  { name: "get_mut", ret: "guard_mut", otherArg: false },
  { name: "is_borrowed", ret: "bool", otherArg: false },
  { name: "eq", ret: "bool", otherArg: true },
];
