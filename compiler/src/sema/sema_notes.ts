// ============================================================================
// sema/sema_notes —— B-α 检查器注解表
// decl_check 查全模块时把调用点/循环/运算的定型结果记入此表（按 ModuleFile 对象
// 挂账，同一份 AST 贯穿检查→desugar→gen）；下游只消费不推导，杜绝「检查器证了
// 一种、生成器猜成另一种」的 wrong-code 通道。
// ============================================================================

import type { Expr, ModuleFile, Stmt } from "../frontend/surface_ast.ts";

export interface SemaNotes {
  /** `iter fn` 调用作 for 迭代源：记录即代表「已证是 iter 调用」；binary=声明二元负载（双绑定） */
  readonly forIter: ReadonlyMap<Stmt, { readonly binary: boolean }>;
  /** 二元运算的检查器定型宽（如 "i16"）：gen 据此发 rt.binopForType，不按操作数值标签猜宽 */
  readonly binopTy: ReadonlyMap<Expr, string>;
}

export function emptySemaNotes(): {
  forIter: Map<Stmt, { binary: boolean }>;
  binopTy: Map<Expr, string>;
} {
  return { forIter: new Map(), binopTy: new Map() };
}

const table = new WeakMap<ModuleFile, SemaNotes>();

export function recordSemaNotes(file: ModuleFile, notes: SemaNotes): void {
  table.set(file, notes);
}

export function semaNotesOf(file: ModuleFile): SemaNotes | null {
  return table.get(file) ?? null;
}
