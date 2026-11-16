// ============================================================================
// core/drop_hook —— 析构钩子的认定（core/02 §3.4 第 4 条，R5-A；台账 D115，用户 2026-11-15 裁定）
//
// 只有**固有 `impl` 上的 `fn drop(own self) -> void`** 算钩子（`pub` 不强制，返回类型可省略）。
// 其余名为 `drop` 的成员一律非法，报 `E0228_DROP_HOOK_ILLEGAL`：
//   · 固有 `impl` 里形状不对：只读 / `mut self`、带额外参数、返回非 `void`（或带错误通道）、没有 `self`、自己带类型形参（`fn drop<U>`，台账 D121 ②）；
//   · `trait` 里的 `drop`（声明与带默认体都算）；
//   · `impl Trait for X` 里的 `drop`。
// 自由函数 `drop` 不是成员，按条文是普通调用，不在这里判。
//
// 这是“什么算钩子”的唯一定义处：借用检查的签名登记（`borrow_cfg/build.ts`）、声明检查的 impl 索引与 E0228（`decl_check.ts`）、
// 后端的钩子装配与形参所有权（`backend/js/gen.ts`）都调它，不再各自按名字或按首参形状判（起点上三处三套判据，后端按名字认，
// `fn drop(self)` 检查器说“可复制”、运行时却当钩子执行）。
// ============================================================================

import type { FnDecl } from "./ast.ts";

/** `drop` 成员所在的宿主：固有 impl、`impl Trait for X`、`trait` 声明 */
export type DropHost = "inherent" | "traitImpl" | "trait";

/** `ImplDecl` 的宿主种类：`impl Trait for X` 有 `forType`，固有 impl 没有 */
export function hostOfImpl(d: { readonly forType: unknown }): DropHost {
  return d.forType !== null ? "traitImpl" : "inherent";
}

/** 形状：`fn drop(own self) -> void`——恰好一个形参且是 `own self`，没有可变参数，返回类型省略或是不带错误通道的 `void` */
export function hasDropHookShape(fn: FnDecl): boolean {
  if (fn.params.length !== 1 || fn.variadic !== null) return false;
  // 台账 D121 ②：钩子没有自己的类型形参（`fn drop<U>(own self)` 非法）；宿主 `impl<T> Box<T>` 的类型形参不算
  if (fn.typeParams.length > 0) return false;
  const p = fn.params[0]!;
  if (!p.isSelf || p.mode !== "own") return false;
  // `async fn drop(own self)` 仍按钩子认定：它违反的是 E0222（异步析构禁止，core/02 §3.4 第 7 条，vnext），不是位置或形状问题
  if (fn.isAsync) return true;
  if (fn.ret === null) return true;
  if (fn.ret.error !== null) return false;
  const t = fn.ret.type;
  return t.kind === "TypeName" && t.path.length === 1 && t.path[0] === "void" && (t.segArgs[0]?.length ?? 0) === 0;
}

/** 成员 `fn` 的认定：`"hook"` 是钩子，`"illegal"` 是名为 `drop` 却位置或形状非法（`E0228`），`null` 是别的成员 */
export function dropMemberKind(fn: FnDecl, host: DropHost): "hook" | "illegal" | null {
  if (fn.name !== "drop") return null;
  return host === "inherent" && hasDropHookShape(fn) ? "hook" : "illegal";
}

/** 方便处：是不是钩子（`host` 为 `null` 表示不是成员——自由函数——一律不是钩子） */
export function isDropHook(fn: FnDecl, host: DropHost | null): boolean {
  return host !== null && dropMemberKind(fn, host) === "hook";
}

/** E0228 的原因文案（诊断用）：先判位置，再判形状 */
export function dropIllegalReason(fn: FnDecl, host: DropHost): string {
  if (host === "trait") return "trait 里不能写 `drop`（析构钩子只能在固有 impl 上）";
  if (host === "traitImpl") return "`impl Trait for X` 里不能写 `drop`（析构钩子只能在固有 impl 上）";
  void fn;
  return "固有 impl 上的钩子必须是 `fn drop(own self) -> void`（恰好一个 `own self` 形参，没有自己的类型形参，返回 `void` 或省略）";
}
