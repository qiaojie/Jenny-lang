// ============================================================================
// core/lower —— Surface → Core 去糖（S4 设计 §4.2、§4.4）
//
// 只看语法，不推类型、不查名字。规则：
//   - `GroupExpr(e)` → `e`，并在剥出来的节点上记 `grouped: true`（多层括号同样只记一次）；
//   - `PipeExpr x |> f(a, _)` → `CallExpr`：`x` 放进 `_` 的位置，没有 `_` 时放首位，其余实参的
//     顺序、名字不变；左端实参 `name`、`mode` 为 null、span 取 `x` 的 span；调用的 span 取整个管道；
//     记 `pipe: { leftIndex }`；
//   - 字段简写 `{ x }` → `{ x: x }`，新 `IdentExpr` 的 span 取该字段初始化项的 span；
//   - 其余节点一一对应，所有字段（含类型里内嵌的表达式）递归降低，span 原样共用。
//
// 节点身份：每个 Surface 节点只降低一次（按节点对象记忆）。同一 Surface 节点经不同模块
// （如 .jni/.jn 合并后的模块与原文件）到达时得到同一个 Core 节点，检查器按节点挂的注解
// （sema_notes、resolver 的 opaque）在各方之间对得上。
// ============================================================================

import type * as S from "../frontend/surface_ast.ts";
import type * as C from "./ast.ts";
import { NON_CHILD_KEYS } from "./ast.ts";

const memo = new WeakMap<object, unknown>();

type Rec = Record<string, unknown>;

function lowerAny(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  const hit = memo.get(v);
  if (hit !== undefined) return hit;
  let out: unknown;
  if (Array.isArray(v)) {
    out = v.map(lowerAny);
  } else {
    const o = v as Rec;
    switch (o.kind) {
      case "GroupExpr": {
        const inner = lowerAny((o as unknown as S.GroupExpr).inner) as { grouped?: true };
        inner.grouped = true;
        out = inner;
        break;
      }
      case "PipeExpr":
        out = lowerPipe(o as unknown as S.PipeExpr);
        break;
      case "FieldInit": {
        const f = o as unknown as S.FieldInit;
        const value = f.value !== null ? lowerAny(f.value) : ({ kind: "IdentExpr", name: f.name, span: f.span } satisfies C.IdentExpr);
        out = { ...copyFields(o), value };
        break;
      }
      default:
        out = copyFields(o);
    }
  }
  memo.set(v, out);
  return out;
}

/** 逐字段降低；span 原样共用（NON_CHILD_KEYS 都不是语法子树，原样保留） */
function copyFields(o: Rec): Rec {
  const r: Rec = {};
  for (const [k, val] of Object.entries(o)) r[k] = NON_CHILD_KEYS.has(k) ? val : lowerAny(val);
  return r;
}

function lowerPipe(p: S.PipeExpr): C.CallExpr {
  const holes = p.args.filter((a) => a.value === null).length;
  if (holes > 1) throw new Error(`core/lower：管道实参里有 ${holes} 个占位 \`_\`（至多一个，next/00 §8.1）`);
  const at = p.args.findIndex((a) => a.value === null);
  const leftIndex = at < 0 ? 0 : at;
  const rest: C.CallArg[] = p.args
    .filter((a) => a.value !== null)
    .map((a) => ({ kind: "CallArg", name: a.name, mode: null, value: lowerAny(a.value) as C.Expr, span: a.span }));
  const left: C.CallArg = { kind: "CallArg", name: null, mode: null, value: lowerAny(p.left) as C.Expr, span: p.left.span };
  return {
    kind: "CallExpr",
    callee: lowerAny(p.callee) as C.Expr,
    args: [...rest.slice(0, leftIndex), left, ...rest.slice(leftIndex)],
    span: p.span,
    pipe: { leftIndex },
  };
}

/** Surface 表达式降为 Core（单元测试与零散调用用；同一节点重复调用返回同一结果） */
export function lowerExpr(e: S.Expr): C.Expr {
  return lowerAny(e) as C.Expr;
}

/** Surface 类型降为 Core（内嵌表达式一并降低） */
export function lowerType(t: S.TypeExpr): C.TypeExpr {
  return lowerAny(t) as C.TypeExpr;
}

/** Surface 节点对应的 Core 节点（按节点记忆；Surface 侧工具用它查以 Core 节点为键的结果，如 resolver 的 chains） */
export function coreNodeOf(n: object): unknown {
  return lowerAny(n);
}

/** 模块的 Core 形态：同一个 `ModuleFile` 对象只降低一次 */
export function coreOf(file: S.ModuleFile): C.ModuleFile {
  return lowerAny(file) as C.ModuleFile;
}

/**
 * R2a：将权威合并产出的 `CanonicalModule.core` 注册为自身映射（复用既有 `memo` WeakMap，零新增模块级可变状态），
 * 确保下游调用 `coreOf(canonical.core)` 时返回完全相同的对象身份（`===`），绝不二次降级或丢失 `declKey`/`ty`。
 */
export function registerCanonicalCore(core: C.ModuleFile): C.ModuleFile {
  memo.set(core, core);
  return core;
}
