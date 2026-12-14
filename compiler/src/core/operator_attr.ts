// ============================================================================
// core/operator_attr —— “这个方法是不是算符、是哪个算符”的唯一定义处（next/01 §1.2 第 3 条；台账 D192，用户 2026-11-18 裁定取 A）
//
// 规则：impl 方法自身带 `@operator("op")` 的，取自身；自身没有 `@operator`、而它实现的 trait 成员带 `@operator("op")` 的，
// 取 trait 成员的——属性随 trait 声明，impl 不必重写。impl 写了与 trait 声明不同的算符，是签名形态违例（声明处 E0112，在 decl_check 判）。
//
// 检查器的提供者登记与声明检查、借用检查的算符表（`borrow_cfg/build.ts`）、后端的 `defineOperator`（`backend/js/gen.ts`）、
// 效果推导（`verify/effect_inferencer.ts`）都调这里，不再各自读 `fn.attrs`（起点上四处各读一份，都只看 impl 方法自身的属性，
// trait 里的声明在约束路径被认、在具体类型路径与运行期不被认，同一个实现得出两种结论）。
// ============================================================================

import type { FnDecl, TraitDecl } from "./ast.ts";
import { decodeJennyStringLit } from "./string_lit.ts";

/** 方法自身是否写了 `@operator`（不管形态对不对） */
export function hasOperatorAttr(fn: FnDecl): boolean {
  return fn.attrs.some((a) => a.name === "operator");
}

/** 方法自身的 `@operator("op")` 算符串；没有该属性、或形态不是“恰好一个字符串字面量”返回 null（形态违例由声明检查报 E0112） */
export function ownOperatorOf(fn: FnDecl): string | null {
  const a = fn.attrs.find((x) => x.name === "operator" && x.args.length === 1 && x.args[0]?.kind === "string");
  if (a === undefined || a.args[0]?.kind !== "string") return null;
  return decodeJennyStringLit(a.args[0].text);
}

/** 在 trait 声明里按名字找 impl 方法实现的那个成员；没有（含 trait 未知）返回 null */
export function traitMemberOf(trait: TraitDecl | null | undefined, fn: FnDecl): FnDecl | null {
  if (trait === null || trait === undefined) return null;
  return trait.members.find((m): m is FnDecl => m.kind === "FnDecl" && m.name === fn.name) ?? null;
}

/**
 * 方法的算符串。`traitMember` 是它实现的 trait 成员（固有 impl 方法、trait 成员本身传 null）：
 * 自身写了 `@operator`（哪怕形态非法）就只看自身；没写才取 trait 成员自己的 `@operator`。
 */
export function operatorOf(fn: FnDecl, traitMember: FnDecl | null): string | null {
  if (hasOperatorAttr(fn)) return ownOperatorOf(fn);
  return traitMember === null ? null : ownOperatorOf(traitMember);
}
