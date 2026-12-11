// ============================================================================
// verify/ffi/ffi_safe —— FfiSafe 独立 FFI 签名形态检查入口（FFI-1）
//
// 规范依据：P-02 v3.2 §6.1（R-4 = A，用户决策 Q1(3)）：
//   - `FfiSafe` 作为纯类型谓词归 `sema/predicates.ts#ffiSafeType`（含 `[N]U ⇔ FfiSafe(U)`）；
//   - FFI 函数（`import c` / `@export_c` / `extern("C") fn`）参数/返回位禁止按值出现 `[N]U`，
//     以及禁止非 `FfiSafe` 类型（含 `bool`/`char`/`enum`/`Phantom<T>`），由本独立入口统一检查并报 `E0601_NOT_FFI_SAFE`；
//   - `FFI-1` 阶段提供独立入口并由单元测试覆盖；`FFI-3`/`FFI-4` 接入 `extern("C") fn` / `@export_c` / `.c.jni`。
// ============================================================================

import type { TypeExpr } from "../../core/ast.ts";
import { isVoidType } from "../../core/raw_type.ts";
import type { SemaDiagnostic } from "../../diagnostics/sema_diag.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import { ffiSafeType, type PredIndex } from "../../sema/predicates.ts";
import { nomName } from "../../sema/type_names.ts";
import { E0601 } from "../decl_check/codes.ts";

function expandSingleAliasForFfi(ix: PredIndex, t: TypeExpr): TypeExpr {
  let cur = t;
  const seen = new Set<string>();
  while (cur.kind === "TypeName") {
    const n = nomName(cur);
    if (seen.has(n)) break;
    const ta = ix.typeAlias?.(n);
    if (ta === undefined || ta.targets.length !== 1) break;
    seen.add(n);
    cur = ta.targets[0]!;
  }
  return cur;
}

/**
 * 检查单个 FFI 签名位置（参数或返回类型）的 `FfiSafe` 与顶层数组禁令。
 * - `allowVoid = true` 用于返回位（`-> void` 合法）；
 * - 顶层定长数组 `[N]U` 一律报 `E0601`（纯类型谓词 `FfiSafe([N]U)` 仍按 `FfiSafe(U)` 为真，供 `@repr(C)` 字段使用）；
 * - 其余不满足 `FfiSafe` 的类型报 `E0601`。
 */
export function checkFfiSignatureType(
  ix: PredIndex,
  ty: TypeExpr,
  allowVoid: boolean,
  roleLabel: string,
  span: SourceSpan = ty.span,
): SemaDiagnostic | null {
  const exp = expandSingleAliasForFfi(ix, ty);
  if (allowVoid && isVoidType(exp)) return null;
  if (exp.kind === "TypeArray") {
    return {
      code: E0601,
      message: `FFI ${roleLabel}禁止按值传返定长数组类型（C ABI 数组退化破坏 Jenny 只读值语义）`,
      fixRecipe: "请改用 `raw U` / `raw(mut) U` 加长度参数，或将定长数组放入 `@repr(C) struct` 字段后传指针。",
      span,
    };
  }
  if (ffiSafeType(ix, exp) === "no") {
    return {
      code: E0601,
      message: `FFI ${roleLabel}的类型不满足 \`FfiSafe\` 约束（仅允许 12 数值标量+isize/usize、\`raw\`/\`raw(mut)\`/\`raw?\`/\`raw(mut)?\`〔内层 \`FfiSafe ∨ void\`〕及 \`@repr(C)\` 结构体；\`bool\`/\`char\`/\`enum\`/\`Phantom<T>\` 均不满足）`,
      fixRecipe: "跨 C ABI 边界请改用定宽整数（如 `u8` / `i32` 替代 `bool`）或 `raw` 指针。",
      span,
    };
  }
  return null;
}

/** 检查整条 FFI 函数签名的所有形参与返回类型，收集全部 `E0601_NOT_FFI_SAFE` 诊断。 */
export function checkFfiSignatureTypes(
  ix: PredIndex,
  paramTypes: readonly TypeExpr[],
  retType: TypeExpr | null,
): SemaDiagnostic[] {
  const diags: SemaDiagnostic[] = [];
  for (let i = 0; i < paramTypes.length; i++) {
    const d = checkFfiSignatureType(ix, paramTypes[i]!, false, `第 ${i + 1} 个参数`);
    if (d !== null) diags.push(d);
  }
  if (retType !== null) {
    const d = checkFfiSignatureType(ix, retType, true, "返回类型");
    if (d !== null) diags.push(d);
  }
  return diags;
}
