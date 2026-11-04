// ============================================================================
// sema/sema_notes —— B-α 检查器注解表
// decl_check 查全模块时把调用点/构造点/循环/运算的定型结果记入此表（按 ModuleFile
// 对象挂账，同一份 AST 贯穿检查→desugar→gen）；下游只消费不推导，杜绝「检查器证了
// 一种、生成器猜成另一种」的 wrong-code 通道。
// ============================================================================

import type { Expr, ModuleFile, Stmt, TypeExpr } from "../frontend/surface_ast.ts";

/** 调用点泛型实例化注解（检查器唯一真值；__td 序 = impl 层在前、声明层在后） */
export interface CallInstNote {
  /** 接收者静态类型（检查器定型，heap 已剥一层）；null = 自由函数/闭包/关联调用 */
  readonly recvTy: TypeExpr | null;
  /** impl 层实参（`impl<T> W<T>` 的 T := 实参）；recvDicts=true 时为空，运行期取自接收者值 */
  readonly implArgs: readonly TypeExpr[];
  /** 方法/函数/关联函数声明层实参（含常量位实参——TypeConstArg 或裸常量形参 TypeName） */
  readonly dictArgs: readonly TypeExpr[];
  /** true = impl 层字典运行期取自接收者值上的实例字典（dyn / 类型形参 bound / 类型集分派） */
  readonly recvDicts: boolean;
  /** P-24/R8：静态可解时定位到具体 impl 实体的结构性标识（`${trait}|${serpat}`）；动态路径缺省 */
  readonly implId?: string;
}

/** 优先级写入的注解槽：显式实参/期望类型推导=2，无期望推导=1；同级实解冲突是内部错误 */
export interface Noted<T> {
  readonly v: T;
  readonly prio: number;
  /**
   * 占位掩码（与注解实参槽对齐）：true 表示该槽落入实例化回退（裸形参名占位、
   * 非实解）。同优先级归并时占位槽让位给实解槽；两侧同为实解而不同才报内部错误。
   */
  readonly ph?: readonly boolean[];
}

export interface SemaNotes {
  /** `iter fn` 调用作 for 迭代源：记录即代表「已证是 iter 调用」；binary=声明二元负载（双绑定） */
  readonly forIter: ReadonlyMap<Stmt, { readonly binary: boolean }>;
  /** 二元运算的检查器定型宽（如 "i16"）：gen 据此发 rt.binopForType，不按操作数值标签猜宽 */
  readonly binopTy: ReadonlyMap<Expr, string>;
  /** 泛型调用点实例化结果（CallExpr 键；PipeExpr 以真实管道节点为键） */
  readonly callInst: ReadonlyMap<Expr, Noted<CallInstNote>>;
  /** 构造点属主实参（struct `T{…}` / 变体 `E.V(…)`/`E.V{…}`/内建 `Vec.new`）→ 值的实例字典 */
  readonly ctorInst: ReadonlyMap<Expr, Noted<readonly TypeExpr[]>>;
  /** R10-M1：dyn 擦除点实参 → 擦除源类型（`Expr` 为被擦除的实参表达式；`at` 为检查器
   *  在擦除点定型的具体类型——TypeDyn 时表示按位续传另一个 dyn 值） */
  readonly dynBind: ReadonlyMap<Expr, { readonly trait: string; readonly at: TypeExpr }>;
}

export function emptySemaNotes(): {
  forIter: Map<Stmt, { binary: boolean }>;
  binopTy: Map<Expr, string>;
  callInst: Map<Expr, Noted<CallInstNote>>;
  ctorInst: Map<Expr, Noted<readonly TypeExpr[]>>;
  dynBind: Map<Expr, { trait: string; at: TypeExpr }>;
} {
  return { forIter: new Map(), binopTy: new Map(), callInst: new Map(), ctorInst: new Map(), dynBind: new Map() };
}

const table = new WeakMap<ModuleFile, SemaNotes>();

export function recordSemaNotes(file: ModuleFile, notes: SemaNotes): void {
  table.set(file, notes);
}

export function semaNotesOf(file: ModuleFile): SemaNotes | null {
  return table.get(file) ?? null;
}
