// ============================================================================
// verify/ty_coverage —— 覆盖不变式断言（R15 S5 设计 §3.3，S5e 打开）
// decl_check 结束时，只要它（以及名字解析）没有报错，每个产出值的 Core 表达式都必须带有 `ty`，且不含 OPAQUE 哨兵。
// 不适用的节点（非值语法位置）：被调者位置的标识符 / 字段（静态被调者）、类型 / 枚举 / 错误 / 模块名作字段访问的宿主、
// `for` 的 iter fn 调用（next/00 §7.2：不是值）、解析错误恢复占位 `ErrorExpr`（该处已报解析诊断）。
// 命中产生式门禁的模块（未放开的特性，core/01 §1.4 第 5 条例外）不断言，由调用方判定。违反即内部错误——下游（ownership_checker、gen）只读 `ty`，不再自己推。
// tools/ty_audit.ts 用同一口径统计。
// ============================================================================

import { NON_CHILD_KEYS, type Expr, type ModuleFile } from "../core/ast.ts";

export class TyCoverageError extends Error {}

/** 类型里含 OPAQUE 哨兵 */
function hasOpaque(t: unknown): boolean {
  if (t === null || typeof t !== "object") return false;
  if (Array.isArray(t)) return t.some(hasOpaque);
  const o = t as Record<string, unknown>;
  if (o.kind === "TypeName" && Array.isArray(o.path) && o.path[o.path.length - 1] === "<opaque>") return true;
  for (const [k, v] of Object.entries(o)) if (k !== "span" && hasOpaque(v)) return true;
  return false;
}

/**
 * S3-Spin-2（设计卡 FC-3 / step0_notes #3）：精确收集从 `SpinExpr(form === "if").cond` 仅沿 `!` / `&&` / `||` / `GroupExpr`
 * 链直接到达的 `IsTestExpr.target` 节点。该目标为泛型类型形参占位（非值位置），仅它豁免 `ty`；
 * 条件中的逻辑运算符、`IsTestExpr` 本身以及两分支均保持 100% `ty` 覆盖。
 */
function collectSpinPredTargets(node: unknown, out: Set<object>): void {
  if (node === null || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  switch (o.kind) {
    case "GroupExpr":
      collectSpinPredTargets(o.inner, out);
      return;
    case "UnaryExpr":
      if (o.op === "!") collectSpinPredTargets(o.operand, out);
      return;
    case "BinaryExpr":
      if (o.op === "&&" || o.op === "||") {
        collectSpinPredTargets(o.left, out);
        collectSpinPredTargets(o.right, out);
      }
      return;
    case "IsTestExpr":
      if (o.target !== null && typeof o.target === "object") out.add(o.target as object);
      return;
  }
}

/**
 * 缺 `ty`（或含 OPAQUE）的值位置节点。`opaque` 是解析器判定为模块成员 / 变体 / 关联成员路径的 FieldExpr 集合；
 * `typeNames` 是可见的类型声明名（解析器的分类在蓝图测试块等处不全，作宿主时同样不是值）。
 */
export function tyCoverageGaps(file: ModuleFile, opaque: ReadonlySet<object>, typeNames: ReadonlySet<string>): Expr[] {
  const iterCalls = new Set<object>();
  const spinPredTargets = new Set<object>();
  const gaps: Expr[] = [];
  const seen = new Set<object>();
  const walk = (v: unknown, parentKind: string | null, key: string | null, parent: object | null): void => {
    if (v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x, parentKind, key, parent); return; }
    const o = v as Record<string, unknown>;
    // `@spin fn` 模板原体按签名参调，其未展开体不走全量定型，跳过覆盖断言（R19 §5.1）
    if (o.kind === "FnDecl" && o.isSpin === true) return;
    if (o.kind === "ForStmt" && o.iterFn !== undefined && (o.iterFn as { implicit?: boolean }).implicit !== true) iterCalls.add(o.iter as object);
    if (o.kind === "SpinExpr" && o.form === "if" && o.cond !== null) collectSpinPredTargets(o.cond, spinPredTargets);
    const k = o.kind;
    if (typeof k === "string" && k.endsWith("Expr") && o.span !== undefined) {
      const isCallee = parentKind === "CallExpr" && key === "callee" && (k === "IdentExpr" || k === "FieldExpr");
      // 宿主：类型 / 枚举 / 错误名，或模块路径的前缀段（`std.io.println` 里的 `std`、`std.io`，解析器判为 opaque）
      const isHost = parentKind === "FieldExpr" && key === "target" && parent !== null &&
        ((k === "IdentExpr" && (opaque.has(parent) || typeNames.has(o.name as string))) || (k === "FieldExpr" && opaque.has(parent)));
      if (!isCallee && !isHost && k !== "ErrorExpr" && !iterCalls.has(o) && !spinPredTargets.has(o) && (o.ty === undefined || hasOpaque(o.ty))) gaps.push(o as unknown as Expr);
    }
    for (const kk of Object.keys(o)) {
      if (NON_CHILD_KEYS.has(kk)) continue;
      walk(o[kk], typeof k === "string" ? k : parentKind, kk, o);
    }
  };
  walk(file.items, null, null, null);
  return gaps;
}

export function assertTyCoverage(file: ModuleFile, opaque: ReadonlySet<object>, typeNames: ReadonlySet<string>): void {
  const gaps = tyCoverageGaps(file, opaque, typeNames);
  if (gaps.length === 0) return;
  const at = gaps.slice(0, 5).map((e) => `${e.kind}@${e.span.file}:${e.span.startLine}:${e.span.startCol}`).join("、");
  throw new TyCoverageError(`内部错误：覆盖不变式不成立——decl_check 未报错，但 ${gaps.length} 个值位置的表达式没有类型（${at}）`);
}
