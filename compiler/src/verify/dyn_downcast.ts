// dyn 向下转型模式的唯一定义处（next/01 §2.3，台账 D85）。
//
// 被匹配值的静态类型是 `dyn Tr` / `heap dyn Tr` / `gc dyn Tr` 时，`Concrete(v)` 不是变体或结构体的位置模式，
// 而是类型指纹比较 + 向下还原：命中时 `v` 绑定还原后的值。检查器（E0319 形状、绑定类型）与借用检查（绑定的宿主与类型）
// 都从这里判，不各写一套。纯函数，只看模式与被匹配值的类型。

import type { Pattern, PatternVariant, TypeExpr, TypeName } from "../core/ast.ts";

/** 被匹配 dyn 值的存储形态：栈借用胖指针 / 堆 / 托管 */
export type DynForm = "dyn" | "heap" | "gc";

export interface Downcast {
  /** 模式头：还原后的具体类型（模式里写的 `Concrete`） */
  readonly concrete: TypeName;
  readonly form: DynForm;
  /** 唯一的位置子模式（`v` / `own v` / `_`） */
  readonly inner: Pattern;
}

/** 被匹配值类型的 dyn 形态；不是 dyn 返回 null */
export function dynFormOf(ty: TypeExpr | null): DynForm | null {
  if (ty === null) return null;
  if (ty.kind === "TypeDyn") return "dyn";
  if (ty.kind === "TypeRef" && ty.inner.kind === "TypeDyn") {
    if (ty.ctor === "heap") return "heap";
    if (ty.ctor === "gc") return "gc";
  }
  return null;
}

/**
 * `p` 是不是 `scrutTy`（已展开别名）上的向下转型模式：被匹配值是 dyn 形态，模式是只带一个位置子模式的类型头 `Concrete(v)`。
 * dyn 值里装的永远不是枚举变体，所以在 dyn 被匹配值上，任何这种形态的头都按向下转型处理。
 */
export function dynDowncast(p: Pattern, scrutTy: TypeExpr | null): Downcast | null {
  if (p.kind !== "PatternVariant") return null;
  const pv: PatternVariant = p;
  if (pv.tuple === null || pv.tuple.length !== 1 || pv.record !== null) return null;
  // 台账 D242（用户 2026-11-26 Q2 拍板）：限定枚举/错误变体（如 E.B(k) / mod.E.B(k)，declSegs < path.length）不是 Concrete(v) 向下转型
  if (pv.type.declSegs !== undefined && pv.type.declSegs < pv.type.path.length) return null;
  const form = dynFormOf(scrutTy);
  if (form === null) return null;
  return { concrete: pv.type, form, inner: pv.tuple[0]! };
}

/**
 * 向下转型绑定的类型（next/01 §2.3 第 2 条）：
 * - `dyn` / `heap dyn` 的借用绑定：`Concrete`；`heap dyn` 上 `own v`：`heap Concrete`（复用原堆壳）；
 * - `gc dyn`：`gc Concrete`（retain 出的独立强引用，不是借用绑定）。
 */
export function downcastBindingType(d: Downcast, own: boolean): TypeExpr {
  const concrete = d.concrete as TypeExpr;
  if (d.form === "gc") {
    return { kind: "TypeRef", ctor: "gc", params: [], inner: concrete, span: d.concrete.span } as unknown as TypeExpr;
  }
  if (d.form === "heap" && own) {
    return { kind: "TypeRef", ctor: "heap", params: [], inner: concrete, span: d.concrete.span } as unknown as TypeExpr;
  }
  return concrete;
}
